/**
 * Rulebook 1.139.0 (§8, §13, Android launch P234): the words and ids of the timesheet notices, and the small rules of
 * the Timesheets landing and its entry forms. Moved from web unchanged (`timesheetNotifications.ts`, `overtimeData.ts`,
 * `timesheetWeekUtils.ts`), where the iPhone reads the same words.
 */
import { notificationDocumentId } from './bookingLeaveNotices'
import { zoneOrLondon } from './dayKeys'
import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { LINE_MANAGER_PEER_NOTICE_TITLE, LINE_MANAGER_PEER_NOTICE_TYPE } from './leaveDecisions'
import { timesheetSelfSigned } from './leaveRequests'
import { formatMoney } from './money'
import {
  companyActivityRecipients,
  lineManagerPeerNoticeKey,
  lineManagerPeerRecipients,
  noticePersonName,
  TIMESHEET_PENDING_NOTICE_TYPE,
  TIMESHEET_SIGNED_NOTICE_TYPE,
  timesheetNotificationDedupeKey,
  timesheetSignedRecipients,
  timesheetSubmittedRecipients,
  type NotificationPerson,
} from './notificationRecipients'
import { BOOKING_HOURS_CHANGED_BY_OWNER_TYPE } from './payeOvertime'
import { roundPennies } from './payRate'
import { permissionLevelOf } from './permissionLevels'
import { normalizeDocumentId } from './scheduleSources'
import { timesheetSignedNoticeText } from './timesheetBookingChanges'
import { parseTimesheetEntryReviews, timesheetEntryDeclinedWaiting, type TimesheetFingerprintKind } from './timesheetEntryReviews'
import { paymentRunPeriodText } from './timesheetExportDelivery'

type NoticePerson = {
  id?: string | null
  firstName?: string | null
  surname?: string | null
  lastName?: string | null
  displayName?: string | null
  name?: string | null
  email?: string | null
}

export const TIMESHEET_SUBMITTED_NOTICE_TITLE = 'Timesheet needs sign-off'
export const BOOKING_HOURS_CHANGED_NOTICE_TITLE = 'Hours changed'

/** How many earlier pay runs the Timesheets screens look back over, beside the current one. */
export const TIMESHEET_LOOKBACK_PERIODS = 24

export type TimesheetSubmittedNotice = {
  id: string
  type: string
  title: string
  message: string
  userId: string
  deepLinkUserId: string
  /** The pay run's first instant in the organisation zone (epoch ms); stored as a Timestamp. */
  deepLinkWeekStartMs: number
}

/**
 * The inbox row for one reviewer when a person signs (`timesheetSubmittedRecipients` names them). The id is the
 * synthetic UUID of `timesheetNotificationDedupeKey`, so a retry of one signature is one row, and a new signature (or a
 * revision) is its own row and push. Null without a recipient, a person or a day key.
 */
export function timesheetSubmittedNotice(input: {
  subject: NoticePerson
  recipientId: string
  periodStartDayKey: string
  timeZone?: string | null
  revision?: number | null
  signedAtMs?: number | null
}): TimesheetSubmittedNotice | null {
  const subjectId = input?.subject?.id ?? ''
  const key = timesheetNotificationDedupeKey({ ...input, type: TIMESHEET_PENDING_NOTICE_TYPE, subjectId })
  if (!key) return null
  return {
    id: notificationDocumentId(key),
    type: TIMESHEET_PENDING_NOTICE_TYPE,
    title: TIMESHEET_SUBMITTED_NOTICE_TITLE,
    message: `${noticePersonName(input.subject)} submitted a timesheet that needs your signature.`,
    userId: input.recipientId,
    deepLinkUserId: subjectId,
    deepLinkWeekStartMs: dateFromDayKeyInZone(input.periodStartDayKey, zoneOrLondon(input.timeZone)).getTime(),
  }
}

/** Owner 26 Dec, points 14 and 15: both rows are of `TIMESHEET_PENDING_NOTICE_TYPE`, so its switch, push and link are theirs. */
export const TIMESHEET_DECLINED_ENTRY_AGAIN_NOTICE_TITLE = 'Check a new timesheet item'
export const TIMESHEET_DECLINED_ENTRY_CHANGED_NOTICE_TITLE = 'Timesheet item to approve'

type NoticeEntry = { kind: TimesheetFingerprintKind; id: string; title: string; amount: number; row: Record<string, unknown> }

function noticeEntries(sheet: Record<string, unknown> | null | undefined): NoticeEntry[] {
  return ([['expenseEntries', 'expense'], ['priceWorkEntries', 'priceWork']] as const).flatMap(([field, kind]) =>
    (Array.isArray(sheet?.[field]) ? (sheet[field] as unknown[]) : []).flatMap((raw) => {
      if (!raw || typeof raw !== 'object') return []
      const row = raw as Record<string, unknown>
      return [{ kind, id: normalizeDocumentId(row.id), title: String(row.title ?? '').trim(), amount: Number(row.amount) || 0, row }]
    })
  )
}

/** The same kind, name (capitals and spaces aside) and amount to the penny. */
const likeness = (entry: Pick<NoticeEntry, 'kind' | 'title' | 'amount'>) =>
  `${entry.kind}|${entry.title.toLowerCase().replace(/\s+/g, ' ')}|${roundPennies(entry.amount)}`

/** What a declined review was made on, read back from its fingerprint (`timesheetEntryFingerprint`); null on an older one. */
function declinedReviewLikeness(fingerprint: string | null): string | null {
  try {
    const [kind, title, , , , , , , amount] = JSON.parse(fingerprint ?? '') as unknown[]
    if (kind !== 'expense' && kind !== 'priceWork') return null
    return likeness({ kind, title: String(title ?? ''), amount: Number(amount) || 0 })
  } catch {
    return null
  }
}

/**
 * Owner 26 Dec, points 14 and 15: the inbox rows after the person saved a change to their price work or expenses. `before`
 * is the sheet as they had it (`timesheetLoadedSheet`, its decisions and `extraEntryReviews`), `after` the one they saved.
 * - Something declined was deleted, in this save or an earlier one, and the same added again as a new item: it pays like
 *   any new item, and those who sign the timesheet are told (`timesheetSubmittedRecipients`: nobody on a self-signed one).
 *   The other way round too: the same added first, and the declined one deleted in this save while the new one is undecided.
 * - A self-signed person changed something declined, which then waits at 0: every admin is told. (With a line manager, the
 *   notice of the signature is enough.)
 * One row for each item and recipient; its id is the same however often the app tries. Send them once the sheet is saved.
 */
export function timesheetDeclinedEntryNotices(input: {
  /** Whose timesheet it is: their roster person, with the name fields `noticePersonName` reads. */
  subject: Exclude<NotificationPerson, string | null | undefined> & NoticePerson
  before: Record<string, unknown> | null | undefined
  after: Record<string, unknown> | null | undefined
  periodStartDayKey: string
  timeZone?: string | null
  revision?: number | null
  currency?: unknown
  roster: Parameters<typeof timesheetSubmittedRecipients>[1]
}): TimesheetSubmittedNotice[] {
  const { subject, before, after, roster } = input
  const subjectId = subject?.id ?? ''
  const [had, has] = [noticeEntries(before), noticeEntries(after)]
  const [hadIds, hasIds] = [had, has].map((entries) => new Set(entries.map((entry) => entry.id)))
  const allReviews = Object.entries(parseTimesheetEntryReviews(before) ?? {})
  const reviews = allReviews.filter(([, review]) => review.decision === 'declined' && !review.lateExtra)
  const deletedNow = had.filter(({ id, row }) => !hasIds.has(id) && (row.managerDecision === 'declined' || timesheetEntryDeclinedWaiting(row))).map(likeness)
  const gone = new Set<string | null>([
    ...deletedNow,
    ...reviews.filter(([id]) => !hasIds.has(normalizeDocumentId(id))).map(([, review]) => declinedReviewLikeness(review.reviewedFingerprint)),
  ])
  // An item nobody looked at yet reads `approved`, so the review is what tells whether somebody decided on it.
  const reviewed = new Set(allReviews.map(([id]) => normalizeDocumentId(id)))
  const undecided = ({ id, row }: NoticeEntry) => !reviewed.has(id) && row.managerDecision !== 'declined' && !timesheetEntryDeclinedWaiting(row)
  const again = has.filter((entry) => (hadIds.has(entry.id) ? undecided(entry) && deletedNow.includes(likeness(entry)) : gone.has(likeness(entry))))
  const declined = new Set(had.filter(({ row }) => row.managerDecision === 'declined').map(({ id }) => id))
  const changed = timesheetSelfSigned(subject) ? has.filter(({ id, row }) => declined.has(id) && timesheetEntryDeclinedWaiting(row)) : []

  const sheet = {
    type: TIMESHEET_PENDING_NOTICE_TYPE,
    deepLinkUserId: subjectId,
    deepLinkWeekStartMs: dateFromDayKeyInZone(input.periodStartDayKey, zoneOrLondon(input.timeZone)).getTime(),
  }
  const rows = (entries: NoticeEntry[], recipients: string[], title: string, message: (did: string, what: string) => string) =>
    entries.flatMap((entry) => {
      const declinedAtMs = reviews.find(([id]) => normalizeDocumentId(id) === entry.id)?.[1].reviewedAtMs ?? 0
      const words = message(entry.kind === 'expense' ? 'an expense' : 'price work', `${entry.title}, ${formatMoney(entry.amount, input.currency)}`)
      return recipients.flatMap((userId) => {
        const key = timesheetNotificationDedupeKey({ ...input, type: sheet.type, subjectId, recipientId: userId })
        const id = key && notificationDocumentId(`${key}|declined|${entry.id}|${declinedAtMs}`)
        return id ? [{ id, title, message: `${noticePersonName(subject)} ${words}`, userId, ...sheet }] : []
      })
    })
  return [
    ...rows(again, timesheetSubmittedRecipients(subject, roster), TIMESHEET_DECLINED_ENTRY_AGAIN_NOTICE_TITLE, (kind, what) =>
      `added ${kind} like one that was declined and deleted: ${what}. Check it before you sign.`),
    ...rows(changed, companyActivityRecipients(subject, roster), TIMESHEET_DECLINED_ENTRY_CHANGED_NOTICE_TITLE, (kind, what) =>
      `changed ${kind} that was declined: ${what}. It pays nothing until an admin approves it.`),
  ]
}

/**
 * The inbox row when someone changes, or removes, the hours of their own booking (§25): one text for every recipient
 * (`bookingHoursChangedRecipients`). The app adds the recipient and its own row id.
 */
export function bookingHoursChangedNotice(input: {
  owner: NoticePerson | null | undefined
  booking: { id: string; dayKey: string; jobNumber?: string | null }
  removed: boolean
}): { type: string; title: string; message: string; relatedId: string; dayKey: string } {
  const { id, dayKey, jobNumber } = input.booking
  const name = noticePersonName(input.owner)
  const job = jobNumber ? ` (${jobNumber})` : ''
  return {
    type: BOOKING_HOURS_CHANGED_BY_OWNER_TYPE,
    title: BOOKING_HOURS_CHANGED_NOTICE_TITLE,
    message: input.removed
      ? `${name} removed their booking on ${dayKey}${job} (overtime not worked).`
      : `${name} changed the hours of their booking on ${dayKey}${job}.`,
    relatedId: id,
    dayKey,
  }
}

/**
 * What a line manager's notice to the other line managers says was signed: "Sam Lee's timesheet (1 – 15 December 2026)".
 * Also part of that notice's id (`lineManagerPeerNoticeKey` `actionSummary`), so every app must use this text.
 */
export function timesheetPeerSummaryText(input: {
  subject: NoticePerson
  periodStartDayKey: string
  periodEndDayKey: string
  /** Accepted, not used: the day keys are already the organisation's days. */
  timeZone?: string | null
}): string {
  return `${noticePersonName(input.subject)}'s timesheet (${paymentRunPeriodText(input.periodStartDayKey, input.periodEndDayKey)})`
}

export type TimesheetSignedNotice = Omit<TimesheetSubmittedNotice, 'deepLinkUserId' | 'deepLinkWeekStartMs'> & {
  /** Whose timesheet it is, and its pay run as on `TimesheetSubmittedNotice`; both null on a row that names no sheet. */
  deepLinkUserId: string | null
  deepLinkWeekStartMs: number | null
}

/**
 * P671: every inbox row a line manager's (or an admin's) signature on a timesheet writes, in this order: one to the person
 * (`timesheetSignedRecipients`, none when they signed it themself; words `timesheetSignedNoticeText`), then one to each of
 * the person's other line managers (`lineManagerPeerRecipients`): "{signer} signed: Sam Lee's timesheet (1 – 15 December
 * 2026)" (`timesheetPeerSummaryText`, also part of that row's id). Every row names the sheet, so it opens the signed
 * timesheet: the person's own, and for a line manager that person's in User Timesheets. The ids follow the signature (`signedAtMs`, and
 * the revision on the person's), so a retry is the same rows and a new signature is new ones. Send them once the signature
 * is saved. None without a person or a day key.
 */
export function timesheetSignedNotices(input: {
  /** Whose timesheet it is: their roster person, with the name fields `noticePersonName` reads. */
  subject: Exclude<NotificationPerson, string | null | undefined> & NoticePerson
  signer: NotificationPerson
  /** The signer's `personSignatureName`. Part of the other line managers' ids. */
  signedByName: string
  periodStartDayKey: string
  periodEndDayKey: string
  timeZone?: string | null
  revision?: number | null
  /** The signature's own instant (`managerSignedAt`). */
  signedAtMs?: number | null
  /** `timesheetSheetChangedByReviewer`, or signed price work or expenses changed in Make changes. */
  changedByReviewer?: boolean | null
  /** Signed off again after a pay change (`payChangedBookingIds` before the signature). */
  payChanged?: boolean | null
  roster: Parameters<typeof lineManagerPeerRecipients>[2]
}): TimesheetSignedNotice[] {
  const subjectId = input?.subject?.id ?? ''
  const key = timesheetNotificationDedupeKey({ ...input, type: TIMESHEET_SIGNED_NOTICE_TYPE, subjectId })
  if (!key) return []
  const sheet = {
    deepLinkUserId: subjectId,
    deepLinkWeekStartMs: dateFromDayKeyInZone(input.periodStartDayKey, zoneOrLondon(input.timeZone)).getTime(),
  }
  const text = timesheetSignedNoticeText(input)
  const actionSummary = timesheetPeerSummaryText(input)
  const actorName = input.signedByName ?? ''
  return [
    ...timesheetSignedRecipients(input.subject, input.signer, input.roster).map((userId) => ({
      id: notificationDocumentId(key),
      type: TIMESHEET_SIGNED_NOTICE_TYPE,
      title: text.title,
      message: text.message,
      userId,
      ...sheet,
    })),
    ...lineManagerPeerRecipients(input.subject, input.signer, input.roster).map((peerId) => ({
      id: notificationDocumentId(
        lineManagerPeerNoticeKey({ actorName, actionSummary, peerId, actionVerb: 'signed', signedAtMs: input.signedAtMs }) ?? ''
      ),
      type: LINE_MANAGER_PEER_NOTICE_TYPE,
      title: LINE_MANAGER_PEER_NOTICE_TITLE,
      message: `${actorName} signed: ${actionSummary}`,
      userId: peerId,
      ...sheet,
    })),
  ]
}

/** The name stored beside a signature: first name and surname, else the email. */
export function personSignatureName(user: NoticePerson | null | undefined): string {
  return `${user?.firstName ?? ''} ${user?.surname ?? ''}`.trim() || (user?.email ?? '')
}

/** Whether the Timesheets landing reads "User Timesheets" (admin level) rather than "Operative Timesheets". */
export function timesheetsLandingIsAdmin(user: unknown): boolean {
  return Boolean(user) && permissionLevelOf(user) === 'admin'
}

export const JOB_NUMBER_SUGGESTIONS_MAX = 6

/**
 * The jobs offered while a job number is typed: the text appears in "{number} {site name}" without case, one job per
 * number, in the order given, at most six. Nothing for a blank text, and never the number already typed in full.
 */
export function jobNumberSuggestions<T extends { jobNumber?: string | null; siteName?: string | null }>(
  jobs: ReadonlyArray<T> | null | undefined,
  query: string | null | undefined
): T[] {
  const needle = (query ?? '').trim().toLowerCase()
  if (!needle) return []
  const seen = new Set<string>()
  const matches: T[] = []
  for (const job of jobs ?? []) {
    const number = (job.jobNumber ?? '').trim()
    const key = number.toLowerCase()
    if (!number || key === needle || seen.has(key) || !`${number} ${job.siteName ?? ''}`.toLowerCase().includes(needle)) continue
    seen.add(key)
    matches.push(job)
    if (matches.length >= JOB_NUMBER_SUGGESTIONS_MAX) break
  }
  return matches
}
