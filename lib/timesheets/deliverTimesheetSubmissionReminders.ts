import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { syntheticUuidFromKey } from '@/lib/ios-parity/uuid'
import {
  captureOrganizationContext,
  dueTimesheetSubmissionNotices,
  organizationContextStillCurrent,
  payProfileReadPlan,
  TIMESHEET_SUBMISSION_NOTICE_TYPE,
  timesheetParticipant,
  timesheetSubmissionNoticeDedupKey,
} from '@/lib/canonical'
import { withTimeoutFallback } from '@/lib/client/withTimeout'
import { loadOrganizationDetails } from '@/lib/settings/organizationSettings'
import { organizationTimeZone } from '@/lib/canonical'
import { isOfAnotherCompany } from '@/lib/pay/organizationPayUser'
import { timesheetReminderAudience } from '@/lib/timesheets/timesheetReminderAudience'
import { isPermissionDenied } from '@/lib/timesheets/timesheetQueue'
import type { User } from '@/types'

const deliveredThisSession = new Set<string>()

/**
 * Pay strip: sends the due reminders for the people this viewer may judge (`timesheetReminderAudience`). `roster` is
 * the listed roster; while `privatePay` is off an admin uses it as given. While it is on, an admin waits for the pay laid
 * over the roster and uses the store's roster then. Anyone else sends only their own, from their own pay.
 */
export async function deliverTimesheetRemindersForViewer(organizationId: string, roster: User[], payWaitMs = 20_000): Promise<number> {
  const orgId = String(organizationId || '').trim()
  if (!orgId) return 0
  const [{ privatePayFor, whenSecuritySwitchesLoaded }, overlay, { resolveOwnPayUser }, { useAuthStore }, { useOrgUserStore }] =
    await Promise.all([
      import('@/lib/access/securitySwitches'),
      import('@/lib/pay/payProfileOverlay'),
      import('@/lib/pay/useOwnPayUser'),
      import('@/lib/stores/authStore'),
      import('@/lib/stores/siteAuditStore'),
    ])
  // Pay strip: until `platformConfig/app` has been read, `privatePay` is unknown — not off — so nothing is sent before
  // then (the stripped roster would read everyone as self-employed). Review #342 item 6: wait for the read rather than
  // giving up for the session, so a slow config read still sends what is due once it arrives (also with privatePay off).
  await whenSecuritySwitchesLoaded()
  // The company may have been switched while waiting: its own session run sends its reminders.
  const openOrganizationId = useAuthStore.getState().organization?.id
  if (openOrganizationId && openOrganizationId !== orgId) return 0
  const privatePay = privatePayFor(orgId)
  const viewer = useAuthStore.getState().user
  const viewerReadsEveryPay = payProfileReadPlan(viewer as never, []).kind === 'all'
  if (viewerReadsEveryPay && !privatePay && !roster.some((row) => isOfAnotherCompany(orgId, row))) {
    return deliverDueTimesheetSubmissionReminders(orgId, roster)
  }
  // A read under way (they were just made an admin) is waited for: the status still speaks of the read before it. One
  // that does not answer in time leaves only their own reminder, as when the status does not.
  const readAnswered = viewerReadsEveryPay && (await withTimeoutFallback(overlay.payProfilesSettled().then(() => true), payWaitMs, false))
  const payProfiles = readAnswered ? await overlay.whenPayProfilesSettled(orgId, payWaitMs) : 'loading'
  const own = await resolveOwnPayUser()
  const audience = timesheetReminderAudience({
    organizationId: orgId,
    privatePay,
    viewerReadsEveryPay,
    payProfiles,
    roster: viewerReadsEveryPay ? useOrgUserStore.getState().users : roster,
    own,
  })
  return deliverDueTimesheetSubmissionReminders(orgId, audience)
}

/** Rulebook 1.10.0 (M12): `timesheetParticipant` — the same people as the Weekly Report feed. */
export function receivesTimesheetSubmissionReminder(user: User, now: Date, timeZone: string): boolean {
  return timesheetParticipant(
    { ...user, name: `${user.firstName ?? ''} ${user.surname ?? ''}`.trim(), operativeMode: user.permissions?.operativeMode === true },
    now,
    timeZone
  )
}

export async function deliverDueTimesheetSubmissionReminders(
  organizationId: string,
  users: User[],
  now: Date = new Date()
): Promise<number> {
  const orgId = String(organizationId || '').trim()
  if (!orgId || !db) return 0
  const captured = captureOrganizationContext()
  const details = await loadOrganizationDetails(orgId)
  if (!organizationContextStillCurrent(orgId, captured) || !details) return 0
  const timeZone = organizationTimeZone(details.countryCode)
  const notices = dueTimesheetSubmissionNotices({
    referenceIso: now.toISOString(),
    timeZone,
    paymentRunMode: details.invoicing.paymentRunMode,
    paymentDateMode: details.invoicing.paymentDateMode,
    paymentRunDateRanges: details.invoicing.paymentRunDateRanges,
    paymentDates: details.invoicing.paymentDates,
    recurringRunStartDay: details.invoicing.recurringRunStartDay,
    recurringRunEndDay: details.invoicing.recurringRunEndDay,
    recurringPaymentDay: details.invoicing.recurringPaymentDay,
    timesheetSubmission: details.invoicing.timesheetSubmission,
  })
  if (notices.length === 0) return 0
  const recipients = users.filter((user) => receivesTimesheetSubmissionReminder(user, now, timeZone))
  if (recipients.length === 0) return 0
  if (!organizationContextStillCurrent(orgId, captured)) return 0

  // One existence read per due notice and recipient, all in parallel (they used to run one by one).
  const pending: { key: string; id: string; notice: (typeof notices)[number]; user: User }[] = []
  for (const notice of notices) {
    for (const user of recipients) {
      const key = timesheetSubmissionNoticeDedupKey({
        organizationId: orgId,
        paymentDayKey: notice.paymentDayKey,
        runIndex: notice.runIndex,
        userId: user.id,
      })
      if (deliveredThisSession.has(key)) continue
      deliveredThisSession.add(key)
      pending.push({ key, id: '', notice, user })
    }
  }
  if (pending.length === 0) return 0
  const checked = await Promise.all(
    pending.map(async (row) => {
      const entry = { ...row, id: await syntheticUuidFromKey(row.key).catch(() => '') }
      try {
        const existing = await getDoc(doc(db, 'organizations', orgId, 'notifications', entry.id))
        return { ...entry, exists: existing.exists() }
      } catch (error) {
        // The rules let nobody but an admin ask about a row that is not there yet, so a refusal means "not there", as on
        // the iPhone. A row that does stand is never written over: the rules refuse that too.
        if (entry.id && isPermissionDenied(error)) return { ...entry, exists: false }
        // Not read: let a later run try again.
        deliveredThisSession.delete(entry.key)
        return { ...entry, exists: true }
      }
    })
  )
  if (!organizationContextStillCurrent(orgId, captured)) return 0

  let written = 0
  await Promise.all(
    checked
      .filter((entry) => !entry.exists && entry.id)
      .map(async ({ id, notice, user, key }) => {
        try {
          await saveInboxNotification({
            id,
            organizationId: orgId,
            type: TIMESHEET_SUBMISSION_NOTICE_TYPE,
            title: notice.title,
            message: notice.message,
            userId: user.id,
            relatedId: notice.paymentDayKey,
            deepLinkWeekStart: new Date(`${notice.paymentDayKey}T12:00:00Z`),
            // A scheduled notice nobody caused: no `actorUserId`, so the signed-in user's own reminder still pushes.
            actorUserId: null,
          })
          written += 1
        } catch (error) {
          // A refusal is an answer, and stays the same; without one a later run tries again.
          if (!isPermissionDenied(error)) deliveredThisSession.delete(key)
        }
      })
  )
  return written
}
