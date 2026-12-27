/**
 * Android P243 (rulebook §13): the reminders a phone schedules on itself — nobody writes them ahead of time for others
 * except the deadline inbox rows (`SCHEDULED_NOTIFICATION_TYPES`). Moved from the iPhone (`MaterialCutOffReminderPlan`,
 * `NotificationService.qualificationReminderSchedule`, `DeadlineLocalNotifications` / `DeadlineNotificationCopy`), so
 * every phone reminds the same people, on the same days, in the same words. Web sends no local reminders (§13).
 *
 * Which phone notifications are allowed is the caller's (`notificationPreferenceAllowsDelivery`), as are the operating
 * system's identifiers and permission. Plain JSON in and out; every day and clock time is the organisation's.
 *
 * `endsAtMs` beside a `fireAtMs` (Android P681): a phone that was off then may still show the reminder before this
 * moment, never from it on.
 */

import { dateFromDayKeyInZone, dayKeyInZone, wallTimeInZone } from '@/lib/orgTime/zoneTime'
import { isoWeekdayOfDayKey, zoneOrLondon } from './dayKeys'
import { addCalendarDayKeys, dueDayKey } from './dueDates'
import { englishDayKeyText } from './englishText'
import { lineManagerIds, type LeaveRequester } from './leaveRequests'
import {
  operativeRowsByPerson,
  operativeRowsForPerson,
  personQualifications,
  type QualificationOperativeRow,
} from './operativeQualifications'
import type { CompanyEmailClaims } from './operativeRowGiven'
import { noticePersonName } from './notificationRecipients'
import { orgComplianceReminderDayKey } from './orgComplianceReminders'
import { resolveMaterialCutOffClock } from './organizationSettings'
import { permissionLevelOf } from './permissionLevels'
import { idKey, personIdSet, type PersonRosterRow } from './personIds'

/** The end of an organisation day: the next midnight there. */
function dayEndMs(dayKey: string, zone: string): number {
  return dateFromDayKeyInZone(addCalendarDayKeys(dayKey, 1), zone).getTime()
}

// ── Material order cut-off ──────────────────────────────────────────────────────────────────────────────────────

/** Title and text of the daily cut-off reminder. */
export const MATERIAL_CUT_OFF_REMINDER_TEXT = 'Material order cut off'

export type MaterialCutOffReminderPlan = {
  title: string
  body: string
  /** The organisation clock it repeats at. */
  hour: number
  minute: number
  /** Repeats on these days, 1 = Monday … 7 = Sunday, in order. */
  isoWeekdays: number[]
}

/**
 * The daily reminder at the organisation's cut-off (`settings.materialCutOff`, §4.7): Monday to Friday, and Saturday or
 * Sunday when that day's flag is on. Null for an operative, while the cut-off is switched off, and while the organisation's
 * settings are not loaded (`materialCutOff` null or missing), so no reminder is set at a time nobody chose.
 */
export function materialCutOffReminderPlan(input: {
  /** The signed-in person as stored (or a roster row): level by `permissionLevelOf`. */
  user: unknown
  /**
   * `organizations/{orgId}.settings.materialCutOff` as stored. Null or missing means not loaded yet. For a company whose
   * loaded settings hold none, pass `{}`: the defaults of `parseMaterialCutOff` apply (on, 16:00, Monday to Friday).
   */
  materialCutOff?: Record<string, unknown> | null
}): MaterialCutOffReminderPlan | null {
  if (!input.user || input.materialCutOff == null || permissionLevelOf(input.user) === 'operative') return null
  const clock = resolveMaterialCutOffClock({ organizationMaterialCutOff: input.materialCutOff })
  if (!clock.materialOrderCutOff) return null
  const isoWeekdays = [1, 2, 3, 4, 5]
  if (clock.materialCutOffOnSaturday) isoWeekdays.push(6)
  if (clock.materialCutOffOnSunday) isoWeekdays.push(7)
  return {
    title: MATERIAL_CUT_OFF_REMINDER_TEXT,
    body: MATERIAL_CUT_OFF_REMINDER_TEXT,
    hour: clock.materialCutOffHour,
    minute: clock.materialCutOffMinute,
    isoWeekdays,
  }
}

export type MaterialCutOffReminderMoment = {
  fireAtMs: number
  /** The end of that day. */
  endsAtMs: number
}

/**
 * Android P680: the next `count` moments the plan rings after `nowMs`, in order, for a phone with no alarm that repeats
 * on the organisation's clock. A moment that is `nowMs` itself is left out. No plan or no weekday gives none.
 */
export function materialCutOffReminderInstants(input: {
  plan: Pick<MaterialCutOffReminderPlan, 'hour' | 'minute' | 'isoWeekdays'> | null | undefined
  nowMs: number
  timeZone?: string | null
  count: number
}): MaterialCutOffReminderMoment[] {
  const { plan, nowMs, count } = input
  if (!plan || !Number.isFinite(nowMs) || !Number.isFinite(count)) return []
  const zone = zoneOrLondon(input.timeZone)
  const today = dayKeyInZone(new Date(nowMs), zone)
  const out: MaterialCutOffReminderMoment[] = []
  // Each weekday comes round once in seven days, so `count` moments are at most `count` weeks away.
  for (let day = 0; day <= count * 7 && out.length < count; day += 1) {
    const dayKey = addCalendarDayKeys(today, day)
    if (!plan.isoWeekdays.includes(isoWeekdayOfDayKey(dayKey, zone))) continue
    const fireAtMs = wallTimeInZone(dayKey, plan.hour, plan.minute, zone).getTime()
    if (fireAtMs > nowMs) out.push({ fireAtMs, endsAtMs: dayEndMs(dayKey, zone) })
  }
  return out
}

// ── Qualification expiry ────────────────────────────────────────────────────────────────────────────────────────

/** How long before the expiry day each reminder fires, at `QUALIFICATION_REMINDER_HOUR` organisation time. */
export const QUALIFICATION_REMINDER_WINDOWS = [
  { key: '3m', label: '3 months', months: 3, days: 0 },
  { key: '1m', label: '1 month', months: 1, days: 0 },
  { key: '1w', label: '1 week', months: 0, days: 7 },
  { key: '1d', label: '1 day', months: 0, days: 1 },
] as const
export const QUALIFICATION_REMINDER_HOUR = 9

export type QualificationExpiryReminder = {
  /** `{person's rows}-{qualification id}-{window}-{op|lm}`: one per qualification, window and audience. */
  key: string
  audience: 'own' | 'lineManager'
  personId: string
  qualificationId: string
  window: (typeof QUALIFICATION_REMINDER_WINDOWS)[number]['key']
  expiryDayKey: string
  title: string
  body: string
  fireAtMs: number
  /** When the next window's reminder fires; for the last one, the end of the expiry day. */
  endsAtMs: number
}

export type QualificationReminderPerson = LeaveRequester & {
  id: string
  email?: string | null
  firstName?: string | null
  surname?: string | null
  lastName?: string | null
  displayName?: string | null
  name?: string | null
  isActive?: boolean | null
}

type ReminderOperativeRow = QualificationOperativeRow & { email?: string | null; linkedUserId?: string | null }

/**
 * The qualification reminders the signed-in person's phone holds: an operative their own qualifications; everyone else
 * those of the active people they line-manage (`lineManagerIds`), each person once. Read from the person's active
 * `operatives` rows (`operativeRowsForPerson`, `personQualifications`). Reminders already due are left out. 1.200.0: with
 * `emailClaims` also the rows on an email this company gave the person, as the qualifications page shows them.
 */
export function qualificationExpiryReminders(input: {
  viewer: QualificationReminderPerson
  people: ReadonlyArray<QualificationReminderPerson>
  operatives: ReadonlyArray<ReminderOperativeRow>
  nowMs: number
  timeZone?: string | null
  /** The company's `userEmails` (email → users id), as `operativeRowsForPerson` takes them. */
  emailClaims?: CompanyEmailClaims | null
}): QualificationExpiryReminder[] {
  const zone = zoneOrLondon(input.timeZone)
  const viewer = input.viewer
  if (!viewer?.id) return []
  const people = (input.people || []).filter((person) => person && person.id)
  const roster = people as ReadonlyArray<PersonRosterRow>

  const operatives = input.operatives || []
  const emailClaims = input.emailClaims

  const forPerson = (
    person: QualificationReminderPerson,
    audience: QualificationExpiryReminder['audience'],
    personRows: ReminderOperativeRow[]
  ) => {
    const rows = personRows.filter((row) => row.isActive !== false)
    if (rows.length === 0) return null
    const rowsKey = rows.map((row) => String(row.id).trim().toLowerCase()).sort().join('+')
    const personName = noticePersonName(person)
    const reminders: QualificationExpiryReminder[] = []
    for (const qualification of personQualifications({ rows })) {
      if (!qualification.expiry) continue
      const expiryDayKey = dayKeyInZone(qualification.expiry, zone)
      const name = qualification.name || 'Qualification'
      const dateText = englishDayKeyText(expiryDayKey, 'dayShortMonthYear')
      const moments = QUALIFICATION_REMINDER_WINDOWS.flatMap((window) => {
        const dayKey = orgComplianceReminderDayKey(expiryDayKey, window)
        return dayKey ? [{ window, fireAtMs: wallTimeInZone(dayKey, QUALIFICATION_REMINDER_HOUR, 0, zone).getTime() }] : []
      })
      for (const [index, { window, fireAtMs }] of moments.entries()) {
        if (!(fireAtMs > input.nowMs)) continue
        reminders.push({
          key: `${rowsKey}-${qualification.id.toLowerCase()}-${window.key}-${audience === 'own' ? 'op' : 'lm'}`,
          audience,
          personId: person.id,
          qualificationId: qualification.id,
          window: window.key,
          expiryDayKey,
          title: `Qualification expiring in ${window.label}`,
          body:
            audience === 'own'
              ? `${name} expires on ${dateText}. Please renew before the expiry date.`
              : `${personName}: ${name} expires on ${dateText}.`,
          fireAtMs,
          endsAtMs: moments[index + 1]?.fireAtMs ?? dayEndMs(expiryDayKey, zone),
        })
      }
    }
    return { rowsKey, reminders }
  }

  if (permissionLevelOf(viewer) === 'operative') {
    return forPerson(viewer, 'own', operativeRowsForPerson({ person: viewer, operatives, roster, emailClaims }))?.reminders ?? []
  }

  const viewerIds = new Set(personIdSet(viewer, roster).map(idKey))
  // Every report is on `people`, so the people are folded once for all of them.
  const rowsOf = operativeRowsByPerson({ operatives, roster, emailClaims })
  const seen = new Set<string>()
  const out: QualificationExpiryReminder[] = []
  for (const person of people) {
    if (person.isActive === false) continue
    if (!lineManagerIds(person, roster).some((id) => viewerIds.has(idKey(id)))) continue
    const report = forPerson(person, 'lineManager', rowsOf(person.id))
    if (!report || seen.has(report.rowsKey)) continue
    seen.add(report.rowsKey)
    out.push(...report.reminders)
  }
  return out
}

// ── Deadlines ───────────────────────────────────────────────────────────────────────────────────────────────────

export const DEADLINE_REMINDER_TITLE = 'Deadline reminder'
export const DEADLINE_DUE_TITLE = 'Deadline due today'
export const DEADLINE_REMINDER_HOUR = 8

export type DeadlineReminderNotice = {
  type: 'deadline_reminder' | 'deadline_due'
  title: string
  message: string
  /** When it fires; also the inbox row's `createdAt` (rulebook §13, scheduled types). */
  fireAtMs: number
  /**
   * The due morning's notice ends with that day; the reminder before it ends when the due morning's notice fires, or,
   * set for the due day itself, with its own day.
   */
  endsAtMs: number
}

/**
 * One deadline's two notices, for each of its assignees: `reminderDaysBefore` days before the due day (none when it is
 * not set) and on the due morning, both at 08:00 organisation time. None for a completed deadline or one with no due
 * date. Past ones are still returned: the inbox row is written with its own time, a phone alert is only set for a
 * later one. The words name the due day, never "tomorrow", because they are written ahead of time.
 */
export function deadlineReminderNotices(input: {
  /** A deadline as `parseDeadlineItem` returns it. */
  deadline: {
    title?: string | null
    location?: string | null
    status?: string | null
    dueMs?: number | null
    dueDayKey?: string | null
    reminderDaysBefore?: number | null
  }
  /** The project or small works name. */
  jobName?: string | null
  timeZone?: string | null
}): DeadlineReminderNotice[] {
  const deadline = input.deadline
  if (!deadline || deadline.status === 'complete') return []
  const zone = zoneOrLondon(input.timeZone)
  const due = dueDayKey(deadline.dueDayKey || deadline.dueMs, zone)
  if (!due) return []
  const fireAt = (key: string) => wallTimeInZone(key, DEADLINE_REMINDER_HOUR, 0, zone).getTime()
  const place = [input.jobName, deadline.location].map((part) => String(part ?? '').trim()).filter(Boolean).join(' · ')
  const title = String(deadline.title ?? '')
  const dueFireAtMs = fireAt(due)
  const headline = place ? `${place}: ${title}` : title
  const out: DeadlineReminderNotice[] = []
  if (typeof deadline.reminderDaysBefore === 'number' && Number.isFinite(deadline.reminderDaysBefore)) {
    const dayKey = addCalendarDayKeys(due, -Math.round(deadline.reminderDaysBefore))
    const fireAtMs = fireAt(dayKey)
    out.push({
      type: 'deadline_reminder',
      title: DEADLINE_REMINDER_TITLE,
      message: `${headline} is due ${englishDayKeyText(due, 'dayShortMonthYear').replace(/ \d{4}$/, '')}`,
      fireAtMs,
      endsAtMs: fireAtMs < dueFireAtMs ? dueFireAtMs : dayEndMs(dayKey, zone),
    })
  }
  out.push({ type: 'deadline_due', title: DEADLINE_DUE_TITLE, message: headline, fireAtMs: dueFireAtMs, endsAtMs: dayEndMs(due, zone) })
  return out
}
