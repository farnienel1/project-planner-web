/**
 * iOS parity: NotificationService.notifyTimesheetPendingManagerSignoff /
 * notifyTimesheetSignedByManager / notifyLineManagerPeerAction
 */
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import {
  dayKeyInOrganizationZone,
  TIMESHEET_REVISION_NOTICE_MESSAGE,
  TIMESHEET_REVISION_NOTICE_TITLE,
  TIMESHEET_REVISION_NOTICE_TYPE,
  timesheetRevisionNoticeKey,
  timesheetRevisionToSignRecipients,
  notificationDestination,
  timesheetSubmittedRecipients,
  timesheetDeclinedEntryNotices,
  timesheetSignedNotices,
  timesheetSubmittedNotice,
  personSignatureName,
} from '@/lib/canonical'
import { syntheticUuidFromKey } from '@/lib/ios-parity/uuid'
import { dayKey } from '@/lib/ios-parity/londonTime'
import { timesheetsMineHref, timesheetsTeamHref } from '@/lib/timesheets/timesheetRoutes'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { TimesheetDraft } from '@/lib/timesheets/timesheetDraft'
import type { User } from '@/types'

/** The inbox writer (tests pass a stub; the app always uses `saveInboxNotification`). */
export type InboxSave = (input: Parameters<typeof saveInboxNotification>[0]) => Promise<unknown>

/**
 * `timesheet_pending_manager_signoff` when the owner signs: one row per `timesheetSubmittedRecipients(subject,
 * roster)` (active line managers, else the active admins; never the subject; none when self-signed).
 */
export async function notifyTimesheetPendingManagerSignoff({
  organizationId,
  signedByUser,
  users,
  weekStart,
  timeZone,
  revision,
  signedAt,
  save = saveInboxNotification,
}: {
  organizationId: string
  signedByUser: User
  /** The organisation roster (`users` on `organizationId`). */
  users: ReadonlyArray<User>
  weekStart: Date
  timeZone: string
  /** Rulebook 1.55.0: the sheet's revision number (REV N), so its notice is not swallowed by the original's. */
  revision?: number | null
  /**
   * Rulebook 1.60.1: the person's signature instant (`operativeSignedAt`). Each signature is its own row, so a re-sign
   * of the same pay run reaches the line manager (before, it hit the first signature's row and nothing was written).
   * Required, so a caller that drops it does not compile.
   */
  signedAt: Date | null
  save?: InboxSave
}): Promise<void> {
  const roster = rulebookRoster(users)
  const recipients = timesheetSubmittedRecipients(rulebookPerson(signedByUser, users), roster)
  for (const managerId of recipients) {
    // Rulebook 1.139.0 (`timesheetSubmittedNotice`): the row's words and its id, the same on every app.
    const notice = timesheetSubmittedNotice({
      subject: { id: signedByUser.id, displayName: personSignatureName(signedByUser) },
      recipientId: managerId,
      periodStartDayKey: dayKey(weekStart, timeZone),
      timeZone,
      revision,
      signedAtMs: signedAt ? signedAt.getTime() : null,
    })
    if (!notice) continue
    await save({
      id: notice.id,
      organizationId,
      type: notice.type,
      title: notice.title,
      message: notice.message,
      userId: notice.userId,
      deepLinkUserId: notice.deepLinkUserId,
      deepLinkWeekStart: weekStart,
    })
  }
}

/** `timesheetDeclinedEntryNotices` (owner 26 Dec, points 14 and 15), once the person's change is saved. */
export async function notifyDeclinedEntries({
  organizationId,
  subjectUser,
  users,
  before,
  after,
  weekStart,
  timeZone,
  currency,
  save = saveInboxNotification,
}: {
  organizationId: string
  subjectUser: User
  users: ReadonlyArray<User>
  before: TimesheetDraft
  after: TimesheetDraft
  weekStart: Date
  timeZone: string
  currency: string | undefined
  save?: InboxSave
}): Promise<void> {
  const notices = timesheetDeclinedEntryNotices({
    subject: { ...rulebookPerson(subjectUser, users), displayName: personSignatureName(subjectUser) },
    before: before as unknown as Record<string, unknown>,
    after: after as unknown as Record<string, unknown>,
    periodStartDayKey: dayKey(weekStart, timeZone),
    timeZone,
    revision: after.revision ?? null,
    currency,
    roster: rulebookRoster(users),
  })
  for (const { deepLinkWeekStartMs, ...notice } of notices) {
    await save({ ...notice, organizationId, deepLinkWeekStart: new Date(deepLinkWeekStartMs) })
  }
}

/**
 * The rows of a line manager's counter-signature, `timesheetSignedNotices` (rulebook 1.178.0): `timesheet_signed_by_manager`
 * to the person (unless they signed), then `line_manager_peer_update` to their other line managers.
 */
export async function notifyTimesheetSignedByManager({
  organizationId,
  subjectUser,
  signedByName,
  signedByUserId,
  users,
  weekStart,
  weekEnd,
  timeZone,
  revision,
  signedAt,
  changedByReviewer,
  payChanged,
  save = saveInboxNotification,
}: {
  organizationId: string
  subjectUser: User
  signedByName: string
  signedByUserId: string
  /** The organisation roster (`users` on `organizationId`). */
  users: ReadonlyArray<User>
  weekStart: Date
  weekEnd: Date
  timeZone: string
  /** Rulebook 1.55.0: the sheet's revision number (REV N), so its notice is not swallowed by the original's. */
  revision?: number | null
  /**
   * Rulebook 1.60.1: the line manager's counter-sign instant (`managerSignedAt`). Each counter-signature is its own
   * row (and push, and peer row), so a counter-sign again after a 1.47 reopen reaches the person. Required, so a caller
   * that drops it does not compile.
   */
  signedAt: Date | null
  /**
   * Rulebook 1.74.0 (owner answer 23 Nov): the line manager changed bookings from this sheet's review
   * (`timesheetSheetChangedByReviewer`) — the person is told their timesheet was updated (`timesheetSignedNoticeText`).
   */
  changedByReviewer?: boolean
  /** Rulebook 1.98.0 (owner 1 Dec, item 1): this counter-signature follows a pay change after sign-off. */
  payChanged?: boolean
  save?: InboxSave
}): Promise<void> {
  const signerUser = users.find((member) => member.id === signedByUserId)
  const notices = timesheetSignedNotices({
    subject: { ...rulebookPerson(subjectUser, users), displayName: personSignatureName(subjectUser) },
    signer: signerUser ? rulebookPerson(signerUser, users) : signedByUserId,
    signedByName,
    periodStartDayKey: dayKey(weekStart, timeZone),
    periodEndDayKey: dayKey(weekEnd, timeZone),
    timeZone,
    revision,
    signedAtMs: signedAt ? signedAt.getTime() : null,
    changedByReviewer,
    payChanged,
    roster: rulebookRoster(users),
  })
  for (const notice of notices) {
    await save({
      id: notice.id,
      organizationId,
      type: notice.type,
      title: notice.title,
      message: notice.message,
      userId: notice.userId,
      deepLinkUserId: notice.deepLinkUserId,
      deepLinkWeekStart: weekStart,
    })
  }
}

export function timesheetNotificationHref(
  row: { type: string; relatedId?: string | null; deepLinkUserId?: string; deepLinkWeekStart?: Date },
  timeZone?: string
): string | null {
  const dest = notificationDestination({
    type: row.type,
    relatedId: row.relatedId,
    dayKey: row.deepLinkWeekStart ? dayKey(row.deepLinkWeekStart, timeZone) : null,
    role: 'manager',
    deepLinkUserId: row.deepLinkUserId,
  })
  if (dest.kind === 'timesheetTeamAwaiting') {
    return timesheetsTeamHref({ tab: 'awaiting', user: dest.userId || null, period: dest.dayKey || null })
  }
  if (dest.kind === 'timesheetMine') {
    return timesheetsMineHref(dest.dayKey || null)
  }
  if (dest.kind === 'timesheetTeamSigned') {
    return timesheetsTeamHref({ tab: 'signed', user: dest.userId || null, period: dest.dayKey || null })
  }
  return null
}

/**
 * Rulebook 1.55.0 §8 / §13: `timesheet_revision_to_sign` when an admin or line manager creates a revision of the
 * person's exported timesheet ("Your timesheet has a revision to sign"). One row per revision
 * (`timesheetRevisionNoticeKey`); never the person who created it (`timesheetRevisionToSignRecipients`). When a
 * booking change made the revision due, the server already told the person, and a revision they create themself
 * notifies nobody.
 */
/**
 * The link fields of a `timesheet_revision_to_sign` row (review of iOS #243, L5): the person, the pay run's start
 * instant, and `dayKey` — the pay run's first day in the organisation zone, as §13 and the booking-change notice
 * (`functions/timesheetBookingNotice.js`) carry it — so `parseNotificationDocument` / `notificationDestination` open
 * My Timesheets on that pay run without deriving it from the instant.
 */
export function timesheetRevisionToSignLinkFields(subjectUserId: string, weekStart: Date, timeZone: string | null | undefined) {
  return {
    deepLinkUserId: subjectUserId,
    deepLinkWeekStart: weekStart,
    dayKey: dayKeyInOrganizationZone(weekStart.toISOString(), timeZone),
  }
}

export async function notifyTimesheetRevisionToSign({
  organizationId,
  subjectUser,
  actorUserId,
  users,
  revisionDocumentId,
  weekStart,
  timeZone,
}: {
  organizationId: string
  subjectUser: User
  actorUserId: string
  users: ReadonlyArray<User>
  revisionDocumentId: string
  weekStart: Date
  timeZone: string | null | undefined
}): Promise<void> {
  const key = timesheetRevisionNoticeKey(revisionDocumentId)
  if (!key) return
  const roster = rulebookRoster(users)
  const actorUser = users.find((member) => member.id === actorUserId)
  const actor = actorUser ? rulebookPerson(actorUser, users) : actorUserId
  for (const recipientId of timesheetRevisionToSignRecipients(rulebookPerson(subjectUser, users), actor, roster)) {
    await saveInboxNotification({
      id: await syntheticUuidFromKey(`${key}|${recipientId}`),
      organizationId,
      type: TIMESHEET_REVISION_NOTICE_TYPE,
      title: TIMESHEET_REVISION_NOTICE_TITLE,
      message: TIMESHEET_REVISION_NOTICE_MESSAGE,
      userId: recipientId,
      ...timesheetRevisionToSignLinkFields(subjectUser.id, weekStart, timeZone),
    })
  }
}
