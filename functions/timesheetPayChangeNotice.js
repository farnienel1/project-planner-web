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
 * Somebody whose own company is another one is judged as this company sees them (`organizationRoster.js`): a member by the
 * rulebook (`organizationMemberActive`), with the level, line manager and pay they have here; visiting line managers and
 * admins are told as any other.
 *
 * Every decision is the packed rulebook's; this file only reads documents and writes the rows.
 */

const { organizationPerson, organizationRoster } = require('./organizationRoster')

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

/** The person's name in this company (§11 `displayNameInOrganization`: its own entry for them, else the account's). */
async function personName({ store, canonical, orgId, uid, account }) {
  const entry = typeof store.memberName === 'function' ? await store.memberName(orgId, uid).catch(() => null) : null
  return canonical.displayNameInOrganization({ person: { ...account, id: uid }, memberName: canonical.parseMemberNameDocument(uid, entry) }).displayName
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

/**
 * Review of #483: the person as the apps price them — while `privatePay` is on for the organisation, and always for
 * somebody whose own company is another one (`payKeptInCompanyProfile`), their pay profile (`payProfiles/{id}`, own id
 * then former ids) laid over the users document (`payEditorStartingValues`, the apps' own rule); else the users document
 * as stored. A store without these reads keeps the users document (never the pay of another company). The day an
 * employment type changes is given as epoch ms: the rulebook reads no Firestore Timestamp there, and somebody who becomes
 * PAYE next month would count as PAYE on every day they have already signed.
 */
async function personWithPay(input) {
  const person = await personPay(input)
  return { ...person, employmentTypeEffectiveAt: millis(person.employmentTypeEffectiveAt) }
}

async function personPay({ store, canonical, orgId, uid, user }) {
  const person = { ...user, id: uid }
  if (typeof store.platformConfig !== 'function' || typeof store.payProfile !== 'function') return canonical.organizationPayPerson({ organizationId: orgId, person })
  const privatePay = canonical.securitySwitchOn((await store.platformConfig()) || {}, orgId, 'privatePay') === true
  if (!canonical.payKeptInCompanyProfile({ organizationId: orgId, homeOrganizationId: user.organizationId, privatePay })) return person
  const ids = [uid, ...(Array.isArray(user.formerUserIds) ? user.formerUserIds : [])].map(trimmed).filter(Boolean)
  const found = await store.payProfile(orgId, ids)
  const profile = found ? canonical.parsePayProfileDocument(found.id, plainSheet(found.data || {})) : null
  return { ...canonical.payEditorStartingValues(person, profile, { privatePay, organizationId: orgId }).record, id: uid }
}

/** Every id the person's rate history may be filed under (`personIdSet`: own, former, same-email and roster rows), ≤10. */
function historyIds(canonical, person, roster) {
  return [...new Set(canonical.personIdSet(person, roster).map(trimmed).filter(Boolean))].slice(0, 10)
}

/** How far before the effective day a sheet's stored `weekEnd` may sit (zone offsets, end-of-day instants). */
const WEEK_END_SLACK_MS = 2 * 24 * 60 * 60 * 1000

/**
 * `store`:
 *   organization(orgId) → data | null
 *   user(uid) → data | null
 *   usersOfOrganization(orgId), usersByIds?(ids), memberships?(orgId, ids), memberLineManagers?(orgId, ids)
 *                                                              (`organizationRoster.js`)
 *   memberName?(orgId, uid) → data | null                      (memberNames/{uid}: their name in this company)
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
    const user = await organizationPerson({ store, canonical, orgId, org, id: uid, data: await store.user(uid) })
    if (!user) return { written: 0, reason: 'not this organisation' }
    const effectiveMs = millis(row.effectiveAt)
    if (effectiveMs == null) return { written: 0, reason: 'no effective day' }
    const timeZone = canonical.organizationTimeZone(org.countryCode)
    const person = await personWithPay({ store, canonical, orgId, uid, user })
    const roster = await organizationRoster({ store, canonical, orgId, org, alsoIds: [uid] })
    const history = (await store.historyForUserIds(orgId, historyIds(canonical, person, roster))).map((entry) => plainHistoryRow(entry.id, entry.data))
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
      // Review of #483: the notices only once the marker is on the sheet (the lists then agree with the notice).
      const marked = await markSheetPayChange({ store, canonical, orgId, sheetId: sheetRow.id, decidedSheet: sheet, dayKeys: decision.dayKeys, source: 'payRate', sourceId: rowId, logger })
      if (marked !== 'marked') {
        logger.info('timesheet pay changed notice: not sent, sheet not marked', { orgId, sheetId: sheetRow.id, rowId, marked })
        continue
      }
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
          message: toPerson ? canonical.SIGNED_TIMESHEET_PAY_CHANGED_MESSAGE : canonical.timesheetPayChangedReviewerNoticeText(await personName({ store, canonical, orgId, uid, account: user })),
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

/** The admin-SDK store, on top of the booking notice store; `people` is the sign-off reminder store (its people reads). */
function createAdminTimesheetPayChangeStore(db, Timestamp, base, FieldValue, people) {
  return {
    platformConfig: base.platformConfig,
    payProfile: base.payProfile,
    memberships: base.memberships,
    usersByIds: people.usersByIds,
    memberLineManagers: people.memberLineManagers,
    memberName: async (orgId, uid) => {
      const snap = await db.doc(`organizations/${orgId}/memberNames/${uid}`).get()
      return snap.exists ? snap.data() : null
    },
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

module.exports = { createTimesheetPayChangeNotice, createAdminTimesheetPayChangeStore, markSheetPayChange, personWithPay, historyIds, adminMarkPayChange, plainSheet, millis, personName, plainHistoryRow }
