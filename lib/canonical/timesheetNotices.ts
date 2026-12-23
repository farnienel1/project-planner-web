/**
 * Rulebook 1.139.0 (§8, §13, Android launch P234): the words and ids of the timesheet notices, and the small rules of
 * the Timesheets landing and its entry forms. Moved from web unchanged (`timesheetNotifications.ts`, `overtimeData.ts`,
 * `timesheetWeekUtils.ts`), where the iPhone reads the same words.
 */
import { notificationDocumentId } from './bookingLeaveNotices'
import { zoneOrLondon } from './dayKeys'
import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { noticePersonName, TIMESHEET_PENDING_NOTICE_TYPE, timesheetNotificationDedupeKey } from './notificationRecipients'
import { BOOKING_HOURS_CHANGED_BY_OWNER_TYPE } from './payeOvertime'
import { permissionLevelOf } from './permissionLevels'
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
