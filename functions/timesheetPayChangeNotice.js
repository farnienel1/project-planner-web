'use strict'

/**
 * Rulebook 1.98.0 §8 / §13 (owner decision 1 Dec, item 2): tell people when a pay-rate change lands on a signed, not
 * exported timesheet.
 *
 * Every pay change writes a row to `organizations/{orgId}/operativeDayRateHistory` (`payRateChangeWrites`, both apps,
 * `privatePay` on or off). A rate save is not a booking write, so the 1.54.0 booking notice never fires for it. On each
 * new row this reads the person's signed timesheets whose pay run can hold the row's effective day and asks the
 * rulebook (`timesheetPayRateChangeNotice`) whether the row changes the rate on a day they signed and who the sheet now
 * waits for:
 * - the person (signed, not counter-signed — 1.97.0): one `timesheet_bookings_changed` row ("Your timesheet pay has
 *   changed"), never to the person who changed the rate;
 * - the line manager (signed off, not exported — 1.98.0): one `timesheet_pending_manager_signoff` row per reviewer
 *   (`timesheetSubmittedRecipients`: active line managers, else admins), never the person who changed the rate.
 * One row per sheet per signature pair per recipient (`timesheetPayChangedNoticeId`, created with `create()`).
 * Rulebook 1.99.0 (owner decision 1 Dec, A): before the rows, the sheet gets the server's pay-change marker
 * (`payChangeMarker`, `timesheetPayChangeMarkerFields`) in a transaction that re-reads it and writes only while its
 * signatures are still the ones decided on — the one timesheet write here, so every list sees the change. A
 * working-hours change is `timesheetWorkingHoursChangeNotice.js`.
 *
 * Every decision is the packed rulebook's; this file only reads documents and writes the rows.
 */


function trimmed(value) {
  return String(value ?? '').trim()
}

function millis(value) {
  if (value == null) return null
  if (typeof value.toMillis === 'function') return value.toMillis()
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? null : parsed
  }
  if (typeof value === 'object' && typeof value.seconds === 'number') return value.seconds * 1000
  if (typeof value === 'object' && typeof value._seconds === 'number') return value._seconds * 1000
  return null
}

function sameOrganization(user, orgId) {
  const stored = user && user.organizationId
  const id = typeof stored === 'string' ? stored.split('/').pop() : stored && typeof stored.id === 'string' ? stored.id : ''
  return trimmed(id) === orgId
}

function plainSheet(data) {
  const out = { ...data }
  for (const key of ['operativeSignedAt', 'operativeSignedBookingsSignedAt', 'operativeSignedBookingsAt', 'managerSignedAt', 'approvedAt', 'exportedAt', 'invoiceGeneratedAt']) {
    if (key in out) out[key] = millis(out[key])
  }
  return out
}

/** A history row with its instants as epoch ms (what `payRateOnDay` reads). */
function plainHistoryRow(id, data) {
  return { ...data, id, effectiveAt: millis(data.effectiveAt), createdAt: millis(data.createdAt) ?? millis(data.effectiveAt) }
}

function personName(user) {
  const name = [trimmed(user.firstName), trimmed(user.surname || user.lastName)].filter(Boolean).join(' ')
  return name || trimmed(user.displayName) || trimmed(user.name)
}

/**
 * Rulebook 1.99.0: write the pay-change marker on one sheet. `store.markPayChange(orgId, sheetId, build)` runs a
 * transaction: it re-reads the sheet, calls `build(freshData)` and writes the returned marker (adding the server's
 * `markedAt`) when it is not null. `build` returns null (nothing written) when the sheet was signed again since the
 * decision, was exported, or has no person signature.
 */
async function markSheetPayChange({ store, canonical, orgId, sheetId, decidedSheet, dayKeys, source, sourceId, logger = console }) {
  if (typeof store.markPayChange !== 'function') return 'unsupported'
  const expected = canonical.timesheetPayChangeMarkerFields({ sheet: decidedSheet, dayKeys, source, sourceId })
  if (!expected) return 'skipped'
  try {
    const result = await store.markPayChange(orgId, sheetId, (fresh) => {
      const next = canonical.timesheetPayChangeMarkerFields({ sheet: plainSheet(fresh || {}), dayKeys, source, sourceId })
      if (!next) return null
      const a = next.payChangeMarker
      const b = expected.payChangeMarker
      if (a.forSignedAtMs !== b.forSignedAtMs || a.forManagerSignedAtMs !== b.forManagerSignedAtMs) return null
      // Plain values of this realm (the packed rulebook runs in its own VM context).
      return JSON.parse(JSON.stringify(a))
    })
    logger.info('timesheet pay change marker', { orgId, sheetId, source, result })
    return result
  } catch (error) {
    logger.error('timesheet pay change marker failed', { orgId, sheetId, source, message: (error && error.message) || String(error) })
    return 'failed'
  }
}

/** How far before the effective day a sheet's stored `weekEnd` may sit (zone offsets, end-of-day instants). */
const WEEK_END_SLACK_MS = 2 * 24 * 60 * 60 * 1000

/**
 * `store`:
 *   organization(orgId) → data | null
 *   user(uid) → data | null
 *   usersOfOrganization(orgId) → [{ id, data }]               (users where organizationId == orgId)
 *   historyForUserIds(orgId, userIds) → [{ id, data }]         (operativeDayRateHistory where userId in userIds, ≤10)
 *   timesheetsCovering(orgId, userIds, fromMs) → [{ id, data }] (as timesheetBookingNotice.js)
 *   createNotification(orgId, id, fields) → 'created' | 'exists'
 */
function createTimesheetPayChangeNotice({ store, canonical, logger = console, serverTimestamp = () => new Date() }) {
  async function handle({ orgId, rowId, row }) {
    const uid = trimmed(row && row.userId)
    // A catalogue operative (no account) has no timesheet.
    if (!uid) return { written: 0, reason: 'no account' }
    const org = await store.organization(orgId)
    if (!org) return { written: 0, reason: 'organisation missing' }
    const user = await store.user(uid)
    if (!user || !sameOrganization(user, orgId)) return { written: 0, reason: 'not this organisation' }
    const effectiveMs = millis(row.effectiveAt)
    if (effectiveMs == null) return { written: 0, reason: 'no effective day' }
    const timeZone = canonical.organizationTimeZone(org.countryCode)
    const person = { ...user, id: uid }
    const roster = (await store.usersOfOrganization(orgId)).map((entry) => ({ ...entry.data, id: entry.id }))
    const ownIds = [uid, ...(Array.isArray(user.formerUserIds) ? user.formerUserIds : []), ...(Array.isArray(user.sameEmailUserIds) ? user.sameEmailUserIds : [])]
      .map(trimmed)
      .filter(Boolean)
    const history = (await store.historyForUserIds(orgId, [...new Set(ownIds)].slice(0, 10))).map((entry) => plainHistoryRow(entry.id, entry.data))
    if (!history.some((entry) => entry.id === rowId)) history.push(plainHistoryRow(rowId, row))
    const sheetOwners = [uid, ...(Array.isArray(user.formerUserIds) ? user.formerUserIds : [])].map(trimmed).filter(Boolean).slice(0, 10)
    const sheets = await store.timesheetsCovering(orgId, sheetOwners, effectiveMs - WEEK_END_SLACK_MS)
    const actor = trimmed(row.updatedBy) || trimmed(row.createdBy) || null
    const selfSigned = canonical.timesheetSelfSigned(person, roster)
    let written = 0
    for (const sheetRow of sheets) {
      if (!sheetRow.id.startsWith('timesheet_')) continue
      const sheet = plainSheet(sheetRow.data || {})
      const startMs = millis((sheetRow.data || {}).weekStart)
      const endMs = millis((sheetRow.data || {}).weekEnd)
      const start = trimmed(sheet.weekStartKey) || (startMs == null ? '' : canonical.dayKeyInOrganizationZone(new Date(startMs).toISOString(), timeZone))
      const end = trimmed(sheet.weekEndKey) || (endMs == null ? '' : canonical.dayKeyInOrganizationZone(new Date(endMs).toISOString(), timeZone))
      if (!start || !end) continue
      const decision = canonical.timesheetPayRateChangeNotice({
        sheet,
        periodStartDayKey: start,
        periodEndDayKey: end,
        person,
        roster,
        history,
        newRowId: rowId,
        timeZone,
        selfSigned,
      })
      if (!decision.notify) continue
      await markSheetPayChange({ store, canonical, orgId, sheetId: sheetRow.id, decidedSheet: sheet, dayKeys: decision.dayKeys, source: 'payRate', sourceId: rowId, logger })
      const toPerson = decision.waitingFor === 'person'
      const recipients = toPerson
        ? canonical.timesheetBookingsChangedRecipients(uid, actor, roster)
        : canonical.excludeActor(canonical.timesheetSubmittedRecipients(person, roster), actor, roster)
      for (const recipient of recipients) {
        const noticeId = canonical.timesheetPayChangedNoticeId(sheetRow.id, sheet, recipient)
        if (!noticeId) continue
        const created = canonical.notificationCreateFields({
          organizationId: orgId,
          type: toPerson ? canonical.TIMESHEET_BOOKINGS_CHANGED_NOTICE_TYPE : canonical.TIMESHEET_PENDING_NOTICE_TYPE,
          title: toPerson ? canonical.TIMESHEET_PAY_CHANGED_NOTICE_TITLE : canonical.TIMESHEET_PAY_CHANGED_REVIEWER_NOTICE_TITLE,
          message: toPerson ? canonical.SIGNED_TIMESHEET_PAY_CHANGED_MESSAGE : canonical.timesheetPayChangedReviewerNoticeText(personName(user)),
          userId: recipient,
          deepLinkUserId: uid,
          dayKey: start,
          actorUserId: actor,
          serverTimestamp: serverTimestamp(),
        })
        if (!created) continue
        const fields = { ...created.set }
        if (sheetRow.data && sheetRow.data.weekStart) fields.deepLinkWeekStart = sheetRow.data.weekStart
        const result = await store.createNotification(orgId, noticeId, fields)
        if (result === 'created') written += 1
        logger.info('timesheet pay changed notice', { orgId, sheetId: sheetRow.id, rowId, waitingFor: decision.waitingFor, result })
      }
    }
    return { written }
  }
  return { handle }
}

/** The admin-SDK store, on top of the booking notice store. */
function createAdminTimesheetPayChangeStore(db, Timestamp, base, FieldValue) {
  return {
    markPayChange: (orgId, sheetId, build) => adminMarkPayChange(db, FieldValue, orgId, sheetId, build),
    organization: base.organization,
    user: base.user,
    timesheetsCovering: base.timesheetsCovering,
    createNotification: base.createNotification,
    usersOfOrganization: async (orgId) => {
      const snap = await db.collection('users').where('organizationId', '==', orgId).get()
      return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() }))
    },
    historyForUserIds: async (orgId, userIds) => {
      if (!userIds.length) return []
      const snap = await db.collection(`organizations/${orgId}/operativeDayRateHistory`).where('userId', 'in', userIds).get()
      return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() }))
    },
  }
}

/** The admin-SDK marker write: a transaction that re-reads the sheet; `build` decides the marker (or null). */
async function adminMarkPayChange(db, FieldValue, orgId, sheetId, build) {
  const ref = db.doc(`organizations/${orgId}/settings/${sheetId}`)
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists) return 'missing'
    const marker = build(snap.data())
    if (!marker) return 'skipped'
    tx.update(ref, { payChangeMarker: { ...marker, markedAt: FieldValue ? FieldValue.serverTimestamp() : new Date() } })
    return 'marked'
  })
}

module.exports = { createTimesheetPayChangeNotice, createAdminTimesheetPayChangeStore, markSheetPayChange, adminMarkPayChange, plainSheet, millis, sameOrganization, personName, plainHistoryRow }
