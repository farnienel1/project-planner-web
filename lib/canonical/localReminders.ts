/**
 * Android P243 (rulebook §13): the reminders a phone schedules on itself — nobody writes them ahead of time for others
 * except the deadline inbox rows (`SCHEDULED_NOTIFICATION_TYPES`). Moved from the iPhone (`MaterialCutOffReminderPlan`,
 * `NotificationService.qualificationReminderSchedule`, `DeadlineLocalNotifications` / `DeadlineNotificationCopy`), so
 * every phone reminds the same people, on the same days, in the same words. Web sends no local reminders (§13).
 *
 * Which phone notifications are allowed is the caller's (`notificationPreferenceAllowsDelivery`), as are the operating
 * system's identifiers and permission. Plain JSON in and out; every day and clock time is the organisation's.
 */

import { dayKeyInZone, wallTimeInZone } from '@/lib/orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { addCalendarDayKeys, dueDayKey } from './dueDates'
import { englishDayKeyText } from './englishText'
import { lineManagerIds, type LeaveRequester } from './leaveRequests'
import {
  operativeRowsByPerson,
  operativeRowsForPerson,
  personQualifications,
  type QualificationOperativeRow,
} from './operativeQualifications'
import { noticePersonName } from './notificationRecipients'
import { orgComplianceReminderDayKey } from './orgComplianceReminders'
import { resolveMaterialCutOffClock } from './organizationSettings'
import { permissionLevelOf } from './permissionLevels'
import { idKey, personIdSet, type PersonRosterRow } from './personIds'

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
 * `operatives` rows (`operativeRowsForPerson`, `personQualifications`). Reminders already due are left out.
 */
export function qualificationExpiryReminders(input: {
  viewer: QualificationReminderPerson
  people: ReadonlyArray<QualificationReminderPerson>
  operatives: ReadonlyArray<ReminderOperativeRow>
  nowMs: number
  timeZone?: string | null
}): QualificationExpiryReminder[] {
  const zone = zoneOrLondon(input.timeZone)
  const viewer = input.viewer
  if (!viewer?.id) return []
  const people = (input.people || []).filter((person) => person && person.id)
  const roster = people as ReadonlyArray<PersonRosterRow>

  const operatives = input.operatives || []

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
      for (const window of QUALIFICATION_REMINDER_WINDOWS) {
        const dayKey = orgComplianceReminderDayKey(expiryDayKey, window)
        if (!dayKey) continue
        const fireAtMs = wallTimeInZone(dayKey, QUALIFICATION_REMINDER_HOUR, 0, zone).getTime()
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
        })
      }
    }
    return { rowsKey, reminders }
  }

  if (permissionLevelOf(viewer) === 'operative') {
    return forPerson(viewer, 'own', operativeRowsForPerson({ person: viewer, operatives, roster }))?.reminders ?? []
  }

  const viewerIds = new Set(personIdSet(viewer, roster).map(idKey))
  // Every report is on `people`, so the people are folded once for all of them.
  const rowsOf = operativeRowsByPerson({ operatives, roster })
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
  const headline = place ? `${place}: ${title}` : title
  const out: DeadlineReminderNotice[] = []
  if (typeof deadline.reminderDaysBefore === 'number' && Number.isFinite(deadline.reminderDaysBefore)) {
    out.push({
      type: 'deadline_reminder',
      title: DEADLINE_REMINDER_TITLE,
      message: `${headline} is due ${englishDayKeyText(due, 'dayShortMonthYear').replace(/ \d{4}$/, '')}`,
      fireAtMs: fireAt(addCalendarDayKeys(due, -Math.round(deadline.reminderDaysBefore))),
    })
  }
  out.push({ type: 'deadline_due', title: DEADLINE_DUE_TITLE, message: headline, fireAtMs: fireAt(due) })
  return out
}
