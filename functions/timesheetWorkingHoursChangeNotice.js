'use strict'

/**
 * Rulebook 1.99.0 §8 / §13 (owner decision 1 Dec, B): a working-hours change (the organisation document's payroll
 * policy — Apply from today, Schedule, Cancel, a history change) that alters pay on signed, not-exported timesheets
 * marks those sheets and tells people, as a pay-rate change does (`timesheetPayChangeNotice.js`, decision A).
 *
 * On each organisation write the rulebook finds the first day whose working hours changed
 * (`payrollTimePolicyChangedFrom`; most organisation writes change none and stop there, with no reads). Then it reads,
 * bounded: the organisation's timesheets whose stored `weekEnd` (a Timestamp or text) or `weekEndKey` is on or after
 * that day (at most `SHEET_LIMIT` per stored shape, every merged row decided; a log line when one shape has more),
 * only the signed, not-exported ones with a 1.97.0+ record go on; the roster and `operatives` rows; per pay run the labour and manager site bookings (at most `BOOKING_LIMIT` each — a run over the
 * limit is skipped with a log line, never decided on part of its bookings); per person their rate history. For each
 * sheet the rulebook decides (`timesheetWorkingHoursChangeNotice`, every booking priced under the old and the new
 * working hours) and, when pay changed, the sheet gets the server's marker (`markSheetPayChange`, a transaction) and the
 * same rows as a rate change: the person before the counter-signature (`timesheet_bookings_changed`), the line managers
 * (else admins) after it (`timesheet_pending_manager_signoff`) — never the person who saved the working hours; one row
 * per sheet per signature pair per recipient (`timesheetPayChangedNoticeId`, shared with the rate notice). The roster holds
 * this company's visitors too, as this company sees them (`organizationRoster.js`).
 *
 * Every decision is the packed rulebook's; this file only reads documents and writes the marker and the rows.
 */

const { bookingDocument } = require('./timesheetBookingNotice')
const { organizationRoster } = require('./organizationRoster')
const { markSheetPayChange, plainSheet, millis, personName, plainHistoryRow, personWithPay, historyIds } = require('./timesheetPayChangeNotice')

const SHEET_LIMIT = 400
const BOOKING_LIMIT = 5000
const DAY_MS = 24 * 60 * 60 * 1000
/** How far before the first changed day a sheet's stored `weekEnd` may sit (zone offsets, end-of-day instants). */
const WEEK_END_SLACK_MS = 2 * DAY_MS

function trimmed(value) {
  return String(value ?? '').trim()
}

/** A day stored as plain text (`2026-11-30`) is that day as it stands, never moved through a time zone. */
function storedDayKey(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : ''
}

/** Whether a stored sheet is worth deciding: signed by the person, not exported, with a 1.97.0+ record. */
function candidate(canonical, sheet) {
  if (canonical.resolveTimesheetExportedAtMs(sheet) != null) return false
  if (millis(sheet.operativeSignedAt) == null) return false
  return Array.isArray(sheet.operativeSignedBookings) && sheet.operativeSignedBookings.some((row) => row && typeof row.amountPence === 'number')
}

/**
 * `store`:
 *   usersOfOrganization(orgId), usersByIds?(ids), memberships?(orgId, ids), memberLineManagers?(orgId, ids)
 *     (`organizationRoster.js`); memberName?(orgId, uid) → data | null
 *   platformConfig?() → data | null; payProfile?(orgId, ids) → { id, data } | null  (pay as the apps read it)
 *   operatives?(orgId) → [{ id, data }]
 *   sheetsEndingFrom(orgId, fromMs, limit) → { rows: [{ id, data }], limitReached }
 *     (settings whose weekEnd — a Timestamp or text — or weekEndKey is on or after fromMs; at most `limit` rows per
 *     stored shape, merged by id, so at most 3 × `limit`; `limitReached` when one shape had more than `limit`)
 *   bookingsBetween(orgId, startMs, endExclusiveMs, limit) → { rows: [{ collection, id, data }], complete }
 *   historyForUserIds(orgId, userIds) → [{ id, data }]         (operativeDayRateHistory where userId in userIds, ≤10)
 *   markPayChange(orgId, sheetId, build) → 'marked' | 'skipped' | 'missing'
 *   createNotification(orgId, id, fields) → 'created' | 'exists'
 */
function createTimesheetWorkingHoursChangeNotice({ store, canonical, logger = console, serverTimestamp = () => new Date() }) {
  const warn = (...args) => (typeof logger.warn === 'function' ? logger.warn(...args) : logger.info(...args))
  async function handle({ orgId, before, after }) {
    if (!before || !after) return { written: 0, reason: 'no document' }
    const timeZone = canonical.organizationTimeZone(after.countryCode)
    const fromDay = canonical.payrollTimePolicyChangedFrom(before, after, timeZone)
    if (!fromDay) return { written: 0, reason: 'no working-hours change' }
    const fromMs = Date.parse(`${fromDay}T00:00:00Z`) - WEEK_END_SLACK_MS
    // Each stored shape is read with its own bound (`SHEET_LIMIT` rows); the warning fires only when one of them had more.
    // Every row of the merged results is decided (at most `SHEET_LIMIT` per shape).
    const read = await store.sheetsEndingFrom(orgId, fromMs, SHEET_LIMIT)
    const rows = Array.isArray(read) ? read : read.rows
    if (!Array.isArray(read) && read.limitReached) warn('timesheet working hours notice: sheet limit reached', { orgId, fromDay, limit: SHEET_LIMIT })
    const sheets = rows
      .filter((row) => row.id.startsWith('timesheet_'))
      .map((row) => ({ id: row.id, raw: row.data || {}, sheet: plainSheet(row.data || {}) }))
      .filter((row) => candidate(canonical, row.sheet))
    if (sheets.length === 0) return { written: 0, reason: 'no signed sheets' }
    const ownerOf = (id, sheet) => trimmed(sheet.userId) || trimmed(canonical.timesheetDocumentSubjectId(id))
    const roster = await organizationRoster({ store, canonical, orgId, org: after, alsoIds: sheets.map(({ id, sheet }) => ownerOf(id, sheet)) })
    const operatives = typeof store.operatives === 'function' ? (await store.operatives(orgId)).map((row) => ({ id: row.id, email: trimmed((row.data || {}).email) || null })) : []
    // Review of #483: `updatedBy` names this write's saver only when this write stamped it (its `updatedAt` changed);
    // otherwise it may be an earlier saver, so nobody is left out (the safe side: the saver may get their own notice).
    const stamped = millis(after.updatedAt) != null && millis(after.updatedAt) !== millis(before.updatedAt)
    const actor = stamped ? trimmed(after.updatedBy) || null : null
    const bookingsByRun = new Map()
    const historyByUser = new Map()
    const personByUser = new Map()
    let written = 0
    for (const { id, raw, sheet } of sheets) {
      const uid = ownerOf(id, sheet)
      const user = roster.find((row) => row.id === uid)
      if (!user) continue
      const startMs = millis(raw.weekStart)
      const endMs = millis(raw.weekEnd)
      const start = trimmed(sheet.weekStartKey) || storedDayKey(raw.weekStart) || (startMs == null ? '' : canonical.dayKeyInOrganizationZone(new Date(startMs).toISOString(), timeZone))
      const end = trimmed(sheet.weekEndKey) || storedDayKey(raw.weekEnd) || (endMs == null ? '' : canonical.dayKeyInOrganizationZone(new Date(endMs).toISOString(), timeZone))
      if (!start || !end || end < fromDay) continue
      const runKey = `${start}|${end}`
      if (!bookingsByRun.has(runKey)) {
        const runStart = Date.parse(`${start}T00:00:00Z`) - DAY_MS
        const runEnd = Date.parse(`${end}T00:00:00Z`) + 2 * DAY_MS
        const read = await store.bookingsBetween(orgId, runStart, runEnd, BOOKING_LIMIT)
        if (!read.complete) warn('timesheet working hours notice: bookings limit reached, run skipped', { orgId, run: runKey, limit: BOOKING_LIMIT })
        bookingsByRun.set(
          runKey,
          read.complete ? read.rows.map((row) => bookingDocument(canonical, row.collection, row.id, row.data || {}, timeZone)).filter(Boolean) : null
        )
      }
      const bookings = bookingsByRun.get(runKey)
      if (!bookings) continue
      // Review of #483: priced as the apps price them (pay profile while privatePay is on; history under every id).
      if (!personByUser.has(uid)) personByUser.set(uid, await personWithPay({ store, canonical, orgId, uid, user }))
      const person = personByUser.get(uid)
      if (!historyByUser.has(uid)) {
        historyByUser.set(uid, (await store.historyForUserIds(orgId, historyIds(canonical, person, roster))).map((entry) => plainHistoryRow(entry.id, entry.data)))
      }
      const ownIds = [uid, ...(Array.isArray(user.formerUserIds) ? user.formerUserIds : []), ...(Array.isArray(user.sameEmailUserIds) ? user.sameEmailUserIds : [])].map(trimmed).filter(Boolean)
      const email = trimmed(user.email).toLowerCase()
      const aliasIds = [...ownIds.slice(1), ...roster.filter((row) => row.id !== uid && email && trimmed(row.email).toLowerCase() === email).map((row) => row.id)]
      const personIds = canonical.bookingIdsForAccount({ id: uid, email: user.email || null, formerIds: user.formerUserIds || [], aliasIds }, operatives)
      const selfSigned = canonical.timesheetSelfSigned(person, roster)
      const decision = canonical.timesheetWorkingHoursChangeNotice({
        sheet,
        periodStartDayKey: start,
        periodEndDayKey: end,
        person,
        roster,
        history: historyByUser.get(uid),
        bookings,
        personIds,
        before,
        after,
        timeZone,
        selfSigned,
      })
      if (!decision.notify) continue
      // Review of #483: the notices only once the marker is on the sheet.
      const marked = await markSheetPayChange({ store, canonical, orgId, sheetId: id, decidedSheet: sheet, dayKeys: decision.dayKeys, source: 'workingHours', sourceId: fromDay, logger })
      if (marked !== 'marked') {
        logger.info('timesheet working hours changed notice: not sent, sheet not marked', { orgId, sheetId: id, fromDay, marked })
        continue
      }
      const toPerson = decision.waitingFor === 'person'
      const recipients = toPerson
        ? canonical.timesheetBookingsChangedRecipients(uid, actor, roster)
        : canonical.excludeActor(canonical.timesheetSubmittedRecipients(person, roster), actor, roster)
      for (const recipient of recipients) {
        const noticeId = canonical.timesheetPayChangedNoticeId(id, sheet, recipient)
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
        if (raw.weekStart) fields.deepLinkWeekStart = raw.weekStart
        const result = await store.createNotification(orgId, noticeId, fields)
        if (result === 'created') written += 1
        logger.info('timesheet working hours changed notice', { orgId, sheetId: id, fromDay, waitingFor: decision.waitingFor, result })
      }
    }
    return { written }
  }
  return { handle }
}

/** The admin-SDK store, on top of the pay-rate notice store. */
function createAdminTimesheetWorkingHoursStore(db, Timestamp, payStore) {
  return {
    usersOfOrganization: payStore.usersOfOrganization,
    usersByIds: payStore.usersByIds,
    memberships: payStore.memberships,
    memberLineManagers: payStore.memberLineManagers,
    memberName: payStore.memberName,
    platformConfig: payStore.platformConfig,
    payProfile: payStore.payProfile,
    historyForUserIds: payStore.historyForUserIds,
    markPayChange: payStore.markPayChange,
    createNotification: payStore.createNotification,
    operatives: async (orgId) => {
      const snap = await db.collection(`organizations/${orgId}/operatives`).select('email').limit(BOOKING_LIMIT).get()
      return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() }))
    },
    sheetsEndingFrom: async (orgId, fromMs, limit) => {
      const settings = db.collection(`organizations/${orgId}/settings`)
      // A sheet's end is stored as a Timestamp, as text (an ISO instant or a day key, older builds) or only as
      // `weekEndKey`. Three bounded queries, one per shape; a text bound on the day alone, so a day key and an ISO
      // instant on that day both match ("2026-11-28" <= "2026-11-28T…"). Firestore range filters only return values
      // of the bound's type, so the queries never overlap by type; documents are merged by id.
      const fromDayKey = new Date(fromMs).toISOString().slice(0, 10)
      // One row more than `limit` per query tells whether that shape has more than `limit`; the extra row is not kept.
      const snaps = await Promise.all([
        settings.where('weekEnd', '>=', Timestamp.fromMillis(fromMs)).orderBy('weekEnd').limit(limit + 1).get(),
        settings.where('weekEnd', '>=', fromDayKey).orderBy('weekEnd').limit(limit + 1).get(),
        settings.where('weekEndKey', '>=', fromDayKey).orderBy('weekEndKey').limit(limit + 1).get(),
      ])
      const byId = new Map()
      let limitReached = false
      for (const snap of snaps) {
        if (snap.docs.length > limit) limitReached = true
        for (const doc of snap.docs.slice(0, limit)) if (!byId.has(doc.id)) byId.set(doc.id, { id: doc.id, data: doc.data() })
      }
      return { rows: [...byId.values()], limitReached }
    },
    bookingsBetween: async (orgId, startMs, endExclusiveMs, limit) => {
      const rows = []
      let complete = true
      for (const collection of ['bookings', 'managerSiteBookings']) {
        const snap = await db
          .collection(`organizations/${orgId}/${collection}`)
          .where('date', '>=', Timestamp.fromMillis(startMs))
          .where('date', '<', Timestamp.fromMillis(endExclusiveMs))
          .limit(limit)
          .get()
        if (snap.size >= limit) complete = false
        for (const doc of snap.docs) rows.push({ collection, id: doc.id, data: doc.data() })
      }
      return { rows, complete }
    },
  }
}

module.exports = { createTimesheetWorkingHoursChangeNotice, createAdminTimesheetWorkingHoursStore }
