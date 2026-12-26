'use strict'

/**
 * One FCM / APNs alert on create of organizations/{orgId}/notifications/{id}.
 * Allow-list, preference check, and badge count come from the packed rulebook.
 * Do not copy those lists here. Same document id must not push again on update.
 *
 * Rulebook 1.12.0 (§13, H4): a row is pushed only to an active member of its organisation (`organizationMemberActive`,
 * `pushRecipientGuard.js`), the same test the security rules apply on create.
 *
 * Rulebook §13: a row is never pushed to the person who caused it. `actorUserId` (written by the
 * app, validated by security rules) equal to the row's `userId`, or to one of the recipient's
 * `formerUserIds`, means no push — a last guard behind the recipient rules (`pushActorGuard.js`). The one
 * exception is a type whose push is for the actor (`notificationPushesToActor`: `push_test`). The badge counts the
 * recipient's own unread rows only (`userId == recipient`, `isRead == false`, bounded read), the
 * same rule as `unreadNotificationBadgeCount`.
 *
 * Email: `sendEmail` (below, `email/`) is the authenticated email function for both apps — fixed templates, recipient
 * rules, rate limit (docs/EMAIL_FUNCTION.md). The old open `sendProjectPlannerEmail` was deployed outside this repo
 * and is not in this codebase (`inbox-push`), so a deploy here neither replaces nor deletes it; the owner deletes it
 * once both apps call `sendEmail`.
 *
 * After sendEachForMulticast, pruneDeadPushTokens drops only tokens whose result is unregistered or an invalid
 * registration token. A credential failure (Invalid APNs credential, third-party-auth-error, mismatched-credential)
 * is the project's fault and is logged as an error; no token is dropped for it. Accepted tokens stay.
 * Every run logs one line: sent (with success / failure counts and error codes) or skipped (with the reason).
 */

const { initializeApp } = require('firebase-admin/app')
const { getFirestore } = require('firebase-admin/firestore')
const { getMessaging } = require('firebase-admin/messaging')
const { onDocumentCreated, onDocumentUpdated, onDocumentWritten } = require('firebase-functions/v2/firestore')
const { logger } = require('firebase-functions')
const canonical = require('./loadCanonical')
const { pruneDeadPushTokens, sendFailureSummaries } = require('./prunePushTokens')
const { skipPushForActor } = require('./pushActorGuard')
const { recipientMayReceivePush } = require('./pushRecipientGuard')
const { removeTokenFromOtherAccounts } = require('./pushTokenOwner')
const { onRequest } = require('firebase-functions/v2/https')
const { defineSecret } = require('firebase-functions/params')
const { getAuth } = require('firebase-admin/auth')
const { getAppCheck } = require('firebase-admin/app-check')
const { getStorage } = require('firebase-admin/storage')
const { onSchedule } = require('firebase-functions/v2/scheduler')
const { createAdminEraserStore, erasureSummary, eraseDueOrganizations } = require('./organizationEraser')
const { createAdminExpiredRecordsStore, deleteExpiredRecords } = require('./expiredRecords')
const { createSendEmailHandler, resendBatchSender, resendSender } = require('./email/handler')
const { createFirestoreReader } = require('./email/firestoreReader')
const { consumeRateLimit } = require('./email/rateLimit')
const { createAdminRequestDedupe } = require('./email/requestDedupe')
const { FieldPath, FieldValue, Timestamp } = require('firebase-admin/firestore')
const { createAuthClaimsSync, createAdminAuthClaimsStore } = require('./authClaims')
const { createTimesheetBookingNotice, createAdminTimesheetNoticeStore } = require('./timesheetBookingNotice')
const { createTimesheetPayChangeNotice, createAdminTimesheetPayChangeStore } = require('./timesheetPayChangeNotice')
const { createTimesheetWorkingHoursChangeNotice, createAdminTimesheetWorkingHoursStore } = require('./timesheetWorkingHoursChangeNotice')
const { createReportIntegrityCheck, createAdminReportIntegrityStore } = require('./reportIntegrity')
const { createTimesheetSignOffReminders, createAdminSignOffReminderStore } = require('./timesheetSignOffReminder')
const { createOrgComplianceReminders, createAdminOrgComplianceReminderStore } = require('./orgComplianceReminders')

initializeApp()

function trimmed(value) {
  return String(value ?? '').trim()
}

function pushTokenList(raw) {
  if (Array.isArray(raw)) {
    return raw.map((token) => trimmed(token)).filter(Boolean)
  }
  const single = trimmed(raw)
  return single ? [single] : []
}

/** Most unread rows read for the icon badge; the badge is a hint, not a ledger. */
const BADGE_READ_LIMIT = 100



function asInboxRow(id, data) {
  const row = data && typeof data === 'object' ? data : {}
  return {
    id: trimmed(id),
    userId: trimmed(row.userId) || null,
    isRead: row.isRead === true,
    type: trimmed(row.type),
    // Rulebook 1.10.0: a row counts only from its createdAt (`unreadNotificationBadgeCount` with now).
    createdAt: row.createdAt && typeof row.createdAt.toMillis === 'function' ? row.createdAt.toMillis() : row.createdAt ?? null,
  }
}

exports.sendDevicePushOnNotificationCreate = onDocumentCreated(
  {
    document: 'organizations/{orgId}/notifications/{notificationId}',
    region: 'us-central1',
  },
  async (event) => {
    const created = event.data
    if (!created) return
    const data = created.data() || {}
    const type = trimmed(data.type)
    const userId = trimmed(data.userId)
    const orgId = trimmed(event.params.orgId)
    const notificationId = trimmed(event.params.notificationId)
    // One log line per run (Cloud Functions logs), so a push that never arrives can be traced to its reason.
    const base = { notificationId, orgId, type, userId: userId || null }
    const skip = (reason, extra = {}) => {
      logger.info('device push skipped', { ...base, reason, ...extra })
    }
    if (!type || !userId || !orgId || !notificationId) return skip(!userId ? 'no userId on the row' : 'missing type or id')
    if (!canonical.notificationDeliversDevicePush(type)) return skip('type does not send a device push')
    // Never push a row to the person who caused it (cheap check before any read).
    if (skipPushForActor(canonical, type, data.actorUserId, userId, null)) return skip('recipient is the actor')
    // A row dated in the future is not in the inbox yet (1.10.0), so it is not pushed now.
    if (!canonical.inboxNotificationVisibleToUser(asInboxRow(notificationId, data), userId, Date.now())) {
      return skip('scheduled for the future (createdAt after now)')
    }

    const db = getFirestore()
    const userSnap = await db.doc(`users/${userId}`).get()
    if (!userSnap.exists) return skip('recipient users document missing')
    const user = userSnap.data() || {}
    if (skipPushForActor(canonical, type, data.actorUserId, userId, user)) return skip('recipient is the actor (former id)')
    // 1.12.0 (H4): only an active member of this organisation (`organizationMemberActive`) — never a uid from another
    // company or a person this organisation has deactivated.
    const [orgSnap, membershipSnap] = await Promise.all([
      db.doc(`organizations/${orgId}`).get(),
      db.doc(`users/${userId}/orgMemberships/${orgId}`).get(),
    ])
    if (
      !recipientMayReceivePush(canonical, {
        orgId,
        userId,
        organization: orgSnap.exists ? orgSnap.data() : null,
        user,
        membership: membershipSnap.exists ? membershipSnap.data() : null,
      })
    ) {
      return skip('recipient is not an active member of this organisation')
    }
    const prefs = canonical.parseUserNotificationPreferences(user.notificationPreferences)
    if (!canonical.notificationPreferenceAllowsDelivery(prefs, type)) return skip('recipient turned this notification off')

    // 1.16.0 (§13): never push to a token that is also on the actor's own users document — the phone in the actor's
    // hand hears nothing about what its own user did, even while an old token still sits on this document.
    let actorTokens = []
    const actorUserId = trimmed(data.actorUserId)
    if (actorUserId && actorUserId !== userId && !canonical.notificationPushesToActor(type)) {
      const actorSnap = await db.doc(`users/${actorUserId}`).get().catch(() => null)
      actorTokens = actorSnap && actorSnap.exists ? pushTokenList((actorSnap.data() || {}).pushTokens) : []
    }
    const storedTokens = pushTokenList(user.pushTokens)
    const tokens = canonical.pushTokensExcludingActor(storedTokens, actorTokens)
    if (tokens.length === 0) {
      return skip(storedTokens.length === 0 ? 'recipient has no push tokens saved' : 'every token is also on the actor', {
        storedTokenCount: storedTokens.length,
      })
    }

    // Only this recipient's unread rows, bounded (never the whole organisation's inbox).
    const unreadSnap = await db
      .collection('organizations')
      .doc(orgId)
      .collection('notifications')
      .where('userId', '==', userId)
      .where('isRead', '==', false)
      .limit(BADGE_READ_LIMIT)
      .get()
    const byId = new Map()
    for (const doc of unreadSnap.docs) {
      byId.set(doc.id, asInboxRow(doc.id, doc.data()))
    }
    byId.set(notificationId, asInboxRow(notificationId, data))
    // The icon badge matches the inbox: toggles stop pushes, never inbox rows.
    const listed = [...byId.values()].filter((row) => canonical.notificationShowsInInbox(prefs, row.type))
    const badge = canonical.unreadNotificationBadgeCount(listed, userId, Date.now())

    const title = trimmed(data.title)
    const message = trimmed(data.message)
    try {
      const batch = await getMessaging().sendEachForMulticast({
        tokens,
        notification: {
          title,
          body: message,
        },
        // 1.16.0: one payload shape for every platform (`pushPayloadFields`), so a tapped push routes like the row.
        data: canonical.pushPayloadFields({ ...data, notificationId, type, userId, organizationId: orgId }),
        apns: {
          payload: {
            aps: {
              badge,
              sound: 'default',
            },
          },
        },
      })
      const failures = sendFailureSummaries(tokens, batch.responses)
      const summary = {
        ...base,
        recipientCount: 1,
        tokensFound: tokens.length,
        successCount: batch.successCount,
        failureCount: batch.failureCount,
        errorCodes: failures.map((row) => row.code),
        failures,
      }
      if (failures.some((row) => row.credentialProblem)) {
        logger.error('device push sent with CREDENTIAL errors', summary)
      } else if (batch.failureCount > 0) {
        logger.warn('device push sent with failures', summary)
      } else {
        logger.info('device push sent', summary)
      }
      try {
        await pruneDeadPushTokens({
          db,
          userId,
          tokens,
          responses: batch.responses,
          logger,
        })
      } catch (error) {
        logger.error('push token prune failed', { ...base, code: (error && error.code) || null, error })
      }
    } catch (error) {
      logger.error('device push failed', {
        ...base,
        tokensFound: tokens.length,
        code: (error && (error.code || (error.errorInfo && error.errorInfo.code))) || null,
        message: (error && error.message) || String(error),
      })
    }
  }
)

/**
 * Rulebook 1.16.0 §13: a device token belongs to exactly one account, the last one to register it. When a users
 * document gains a token (`addedPushTokens`), remove it from every other users document (`pushTokenOwnerWrites`).
 * 1.17.0: a placeholder users document (UUID-shaped id) never owns a token; its new token is removed from it instead.
 * Only removals are written, so the writes this makes never re-trigger an add.
 */
exports.pushTokenSingleOwner = onDocumentWritten(
  { document: 'users/{uid}', region: 'us-central1' },
  async (event) => {
    const after = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null
    if (!after) return
    const before = event.data.before && event.data.before.exists ? event.data.before.data() : null
    const added = canonical.addedPushTokens(before ? before.pushTokens : [], after.pushTokens)
    if (added.length === 0) return
    const uid = trimmed(event.params.uid)
    for (const token of added) {
      try {
        await removeTokenFromOtherAccounts({ db: getFirestore(), canonical, token, ownerUid: uid, logger })
      } catch (error) {
        logger.error('push token single-owner sweep failed', { uid, error })
      }
    }
  }
)

const RESEND_API_KEY = defineSecret('RESEND_API_KEY')
const EMAIL_SERVER_KEY = defineSecret('EMAIL_SERVER_KEY')

let sendEmailHandler = null

function emailHandler() {
  if (sendEmailHandler) return sendEmailHandler
  const db = getFirestore()
  sendEmailHandler = createSendEmailHandler({
    verifyIdToken: (token) => getAuth().verifyIdToken(token, true),
    verifyAppCheck: (token) => getAppCheck().verifyToken(token),
    reader: createFirestoreReader(db),
    consumeRateLimit: (key, count, limits) => consumeRateLimit(db, key, count, limits),
    // `requestId` idempotency: `emailRequestSends/{key}` (Admin SDK only; no security rule matches it).
    requestDedupe: createAdminRequestDedupe(db),
    sendMessage: resendSender(() => RESEND_API_KEY.value()),
    // Several messages without attachments (every wholesaler of one material request) in one Resend batch call.
    sendBatch: resendBatchSender(() => RESEND_API_KEY.value()),
    // Trimmed: a secret set from a file keeps its trailing newline (handler `sameSecret` trims too).
    serverKey: () => String(EMAIL_SERVER_KEY.value() || '').trim(),
    logger,
  })
  return sendEmailHandler
}

/**
 * Authenticated email (docs/EMAIL_FUNCTION.md). Public at the IAM level (iOS calls it with a plain URLRequest);
 * every request is checked in code: a Firebase ID token (or the web server key), membership, template, recipients,
 * attachments and the per-sender rate limit. No CORS: neither app calls it from a browser.
 */
exports.sendEmail = onRequest(
  {
    region: 'us-central1',
    secrets: [RESEND_API_KEY, EMAIL_SERVER_KEY],
    invoker: 'public',
    cors: false,
    maxInstances: 10,
    // No always-on instance (owner decision 13 Nov: stay on the free setting until there are users; docs/EMAIL_FUNCTION.md "Speed").
    memory: '512MiB',
    timeoutSeconds: 60,
  },
  (req, res) => emailHandler()(req, res)
)

/**
 * Rulebook 1.15.0 §20: once a day, erase every organisation deleted more than `DELETION_RESTORE_DAYS` (30 from 1.27.0) days ago
 * (`organizationEraseDue`). See organizationEraser.js for what is removed; the audit row is
 * `erasedOrganizations/{orgId}` `{ erasedAt, name }`.
 */
exports.eraseDeletedOrganizations = onSchedule(
  { schedule: 'every day 03:17', timeZone: 'Europe/London', region: 'us-central1', timeoutSeconds: 540, memory: '512MiB' },
  async () => {
    const db = getFirestore()
    const report = await eraseDueOrganizations({
      canonical,
      store: createAdminEraserStore(db),
      deleteStoragePrefix: (prefix) => getStorage().bucket().deleteFiles({ prefix, force: true }),
      deleteAuthUser: (uid) => getAuth().deleteUser(uid),
      authEmail: async (uid) => (await getAuth().getUser(uid)).email,
      logger,
    })
    logger.info('eraseDeletedOrganizations', erasureSummary(report))
  }
)

/**
 * Owner decision 26 Dec (Privacy Policy "7. Retention"): once a day, delete usage events and sessions older than 13
 * calendar months and the record of a deleted account older than 12. See expiredRecords.js for the fixed list, what is
 * left out and the kill switch `platformConfig/app.expiredRecordDeletionEnabled` (missing or false = a dry run that
 * only logs counts).
 * Deploy: `firebase deploy --only functions:inbox-push:deleteExpiredRecords --project project-planner-f986c`
 */
exports.deleteExpiredRecords = onSchedule(
  { schedule: 'every day 04:11', timeZone: 'Europe/London', region: 'us-central1', timeoutSeconds: 540, memory: '512MiB', maxInstances: 1 },
  async () => {
    await deleteExpiredRecords({ store: createAdminExpiredRecordsStore(getFirestore()), logger })
  }
)

/**
 * Rulebook 1.32.4 §16: the security rules read a person's role and company facts from their Auth custom claims (`pp`,
 * `authClaimsForPerson`). These triggers recompute them whenever what they are made of changes — the person's users
 * document (only the fields in `AUTH_CLAIMS_USER_FIELDS`, or creation / deletion), one of their memberships, or an
 * organisation's `members` map / `creatorUserId` — set them only when they changed, revoke refresh tokens when access
 * was taken away, and write the marker `users/{uid}/private/authClaims` that the apps listen to (authClaims.js).
 * Deploy: `firebase deploy --only functions:inbox-push:authClaimsOnUserWrite,functions:inbox-push:authClaimsOnMembershipWrite,functions:inbox-push:authClaimsOnOrganizationWrite`
 * (docs/scripts/backfill-auth-claims.md).
 */
let authClaimsSync = null
function claimsSync() {
  if (authClaimsSync) return authClaimsSync
  authClaimsSync = createAuthClaimsSync({
    store: createAdminAuthClaimsStore(getFirestore(), { FieldPath, FieldValue }),
    auth: getAuth(),
    canonical,
    logger,
  })
  return authClaimsSync
}

function eventDocData(snapshot) {
  return snapshot && snapshot.exists ? snapshot.data() : null
}

exports.authClaimsOnUserWrite = onDocumentWritten(
  { document: 'users/{uid}', region: 'us-central1' },
  async (event) => {
    const before = eventDocData(event.data && event.data.before)
    const after = eventDocData(event.data && event.data.after)
    if (!canonical.authClaimsUserInputsChanged(before, after)) return
    const result = await claimsSync().syncPerson(event.params.uid)
    if (result.changed) logger.info('auth claims updated', { uid: result.uid, revoked: result.revoked, source: 'user' })
  }
)

exports.authClaimsOnMembershipWrite = onDocumentWritten(
  { document: 'users/{uid}/orgMemberships/{orgId}', region: 'us-central1' },
  async (event) => {
    const result = await claimsSync().syncPerson(event.params.uid)
    if (result.changed) logger.info('auth claims updated', { uid: result.uid, revoked: result.revoked, source: 'membership' })
  }
)

exports.authClaimsOnOrganizationWrite = onDocumentWritten(
  { document: 'organizations/{orgId}', region: 'us-central1' },
  async (event) => {
    const before = eventDocData(event.data && event.data.before)
    const after = eventDocData(event.data && event.data.after)
    const report = await claimsSync().syncOrganizationChange(before, after)
    const changed = report.filter((row) => row.changed).map((row) => row.uid)
    if (changed.length > 0) logger.info('auth claims updated', { orgId: event.params.orgId, changed, source: 'organization' })
  }
)

/**
 * Rulebook 1.54.0 §8 / §13 (owner decision 16 Nov): "Your signed timesheet has changed" — when a labour or manager site
 * booking write reopens a person's signed, not-exported timesheet (`timesheetBookingChangeNotice`), the person gets one
 * inbox row (and, through `sendDevicePushOnNotificationCreate`, a push) per sheet per signature. Written here because the
 * booking's editor may not be able to read the person's timesheet. `timesheetBookingNotice.js` holds the reads.
 */
let timesheetNotice = null
/** The store of the booking notice, and of the pay notices on top of it; both read people as the sign-off reminder does. */
function timesheetNoticeStore() {
  return createAdminTimesheetNoticeStore(getFirestore(), Timestamp, createAdminSignOffReminderStore(getFirestore(), Timestamp))
}
function timesheetPayStore() {
  const db = getFirestore()
  return createAdminTimesheetPayChangeStore(db, Timestamp, timesheetNoticeStore(), FieldValue, createAdminSignOffReminderStore(db, Timestamp))
}
function timesheetBookingNoticeHandler() {
  if (timesheetNotice) return timesheetNotice
  timesheetNotice = createTimesheetBookingNotice({
    store: timesheetNoticeStore(),
    canonical,
    logger,
    serverTimestamp: () => FieldValue.serverTimestamp(),
  })
  return timesheetNotice
}

for (const [exportName, collection] of [
  ['timesheetBookingsChangedNotice', 'bookings'],
  ['timesheetManagerBookingsChangedNotice', 'managerSiteBookings'],
]) {
  exports[exportName] = onDocumentWritten(
    { document: `organizations/{orgId}/${collection}/{bookingId}`, region: 'us-central1' },
    async (event) => {
      const before = eventDocData(event.data && event.data.before)
      const after = eventDocData(event.data && event.data.after)
      try {
        await timesheetBookingNoticeHandler().handle({
          orgId: event.params.orgId,
          collection,
          bookingId: event.params.bookingId,
          before,
          after,
        })
      } catch (error) {
        logger.error('timesheet bookings changed notice failed', {
          orgId: event.params.orgId,
          collection,
          bookingId: event.params.bookingId,
          message: (error && error.message) || String(error),
        })
      }
    }
  )
}

/**
 * Rulebook 1.98.0 §8 / §13 (owner decision 1 Dec, item 2): a new pay-rate history row (every pay change writes one) on a
 * person's signed, not-exported timesheet tells the person (before the counter-signature) or their line manager (after
 * it). `timesheetPayChangeNotice.js` holds the reads; the rule is the packed rulebook's (`timesheetPayRateChangeNotice`).
 */
let payChangeNotice = null
function timesheetPayChangeNoticeHandler() {
  if (payChangeNotice) return payChangeNotice
  payChangeNotice = createTimesheetPayChangeNotice({
    store: timesheetPayStore(),
    canonical,
    logger,
    serverTimestamp: () => FieldValue.serverTimestamp(),
  })
  return payChangeNotice
}

exports.timesheetPayRateChangedNotice = onDocumentCreated(
  { document: 'organizations/{orgId}/operativeDayRateHistory/{rowId}', region: 'us-central1' },
  async (event) => {
    const row = eventDocData(event.data)
    if (!row) return
    try {
      await timesheetPayChangeNoticeHandler().handle({ orgId: event.params.orgId, rowId: event.params.rowId, row })
    } catch (error) {
      logger.error('timesheet pay changed notice failed', {
        orgId: event.params.orgId,
        rowId: event.params.rowId,
        message: (error && error.message) || String(error),
      })
    }
  }
)

/**
 * Rulebook 1.99.0 §8 / §13 (owner decision 1 Dec, B): a working-hours change on the organisation document that alters
 * pay on signed, not-exported timesheets marks those sheets (`payChangeMarker`) and tells the person (before the
 * counter-signature) or their line managers (after it). `timesheetWorkingHoursChangeNotice.js` holds the reads; the rule
 * is the packed rulebook's (`payrollTimePolicyChangedFrom`, `timesheetWorkingHoursChangeNotice`). An organisation write
 * that changes no day's working hours stops before any read.
 */
let workingHoursNotice = null
function timesheetWorkingHoursNoticeHandler() {
  if (workingHoursNotice) return workingHoursNotice
  workingHoursNotice = createTimesheetWorkingHoursChangeNotice({
    store: createAdminTimesheetWorkingHoursStore(getFirestore(), Timestamp, timesheetPayStore()),
    canonical,
    logger,
    serverTimestamp: () => FieldValue.serverTimestamp(),
  })
  return workingHoursNotice
}

exports.timesheetWorkingHoursChangedNotice = onDocumentUpdated(
  { document: 'organizations/{orgId}', region: 'us-central1' },
  async (event) => {
    const before = eventDocData(event.data && event.data.before)
    const after = eventDocData(event.data && event.data.after)
    if (!before || !after) return
    try {
      await timesheetWorkingHoursNoticeHandler().handle({ orgId: event.params.orgId, before, after })
    } catch (error) {
      logger.error('timesheet working hours changed notice failed', { orgId: event.params.orgId, message: (error && error.message) || String(error) })
    }
  }
)

/**
 * Rulebook 1.65.0 §25 / §26 (mass-assignment audit 17 Nov, owner decision B): check every new overtime report and price
 * work / expenses report against the reviews, bookings and items it was built from, and store the result for admins at
 * `organizations/{orgId}/reportChecks/{reportId}`. Never blocks, edits or deletes the report. `reportIntegrity.js`
 * holds the reads; the rule is the packed rulebook's (`overtimeReportIntegrity`, `payeClaimReportIntegrity`).
 */
let reportCheck = null
function reportIntegrityHandler() {
  if (reportCheck) return reportCheck
  reportCheck = createReportIntegrityCheck({
    store: createAdminReportIntegrityStore(getFirestore()),
    canonical,
    logger,
    serverTimestamp: () => FieldValue.serverTimestamp(),
  })
  return reportCheck
}

for (const [exportName, collection] of [
  ['overtimeReportIntegrityCheck', 'overtimeReports'],
  ['payeClaimReportIntegrityCheck', 'payeClaimReports'],
]) {
  exports[exportName] = onDocumentCreated(
    { document: `organizations/{orgId}/${collection}/{reportId}`, region: 'us-central1' },
    async (event) => {
      await reportIntegrityHandler().handle({
        orgId: event.params.orgId,
        collection,
        reportId: event.params.reportId,
        report: eventDocData(event.data),
      })
    }
  )
}

/**
 * Rulebook 1.78.0 §8 / §13 (owner decision 23 Nov, point 4): every hour, for each organisation whose pay run's sign-off
 * reminder is due in its own time zone (`timesheetSignOffReminderDue`: 08:00 the organisation's 1–3 days — default 2 — before payday, until payday), one
 * "Timesheets waiting for your sign-off" row per line manager / reviewing admin (`timesheetSignOffReminderRecipients`),
 * created once per recipient per pay run, so running twice adds nothing. Pushed by `sendDevicePushOnNotificationCreate`.
 * `timesheetSignOffReminder.js` holds the reads; it never writes a timesheet.
 * Deploy: `firebase deploy --only functions:inbox-push:timesheetSignOffReminders --project project-planner-f986c`
 */
exports.timesheetSignOffReminders = onSchedule(
  { schedule: 'every 60 minutes', timeZone: 'UTC', region: 'us-central1', timeoutSeconds: 300, memory: '512MiB' },
  async () => {
    await createTimesheetSignOffReminders({
      store: createAdminSignOffReminderStore(getFirestore(), Timestamp),
      canonical,
      logger,
      serverTimestamp: () => FieldValue.serverTimestamp(),
      toTimestamp: (ms) => Timestamp.fromMillis(ms),
    }).run()
  }
)

/**
 * Rulebook 1.85.0 §31 (owner decision 24 Nov): once a day, email each organisation's admins about insurance &
 * accreditation documents 2 months, 1 month and 7 days before they expire (`orgComplianceRemindersDue`), only for
 * thresholds still ahead when the expiry was set, never twice (ledger `organizations/{orgId}/orgCompliance/reminders`).
 * Off until the platform owner sets `platformConfig/app.orgComplianceRemindersEnabled` true: until then a dry run that
 * logs "org compliance reminders (dry run, switch off): would send". `orgComplianceReminders.js` holds the reads.
 * Deploy: `firebase deploy --only functions:inbox-push:orgComplianceExpiryReminders --project project-planner-f986c`
 */
exports.orgComplianceExpiryReminders = onSchedule(
  {
    schedule: 'every day 07:23',
    timeZone: 'Europe/London',
    region: 'us-central1',
    timeoutSeconds: 300,
    memory: '512MiB',
    secrets: [RESEND_API_KEY],
  },
  async () => {
    const db = getFirestore()
    await createOrgComplianceReminders({
      store: createAdminOrgComplianceReminderStore(db, createAdminSignOffReminderStore(db, Timestamp)),
      canonical,
      sendEmail: resendSender(() => RESEND_API_KEY.value()),
      logger,
    }).run()
  }
)
