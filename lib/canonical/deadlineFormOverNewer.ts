/**
 * Rulebook §23 (Android P636): the New / Edit deadline form when somebody else saved the deadline while it was open.
 * Moved from web `lib/deadlines/editForm.ts` unchanged. The save refuses such a form (`deadlineListSavePlan`); this says
 * what the form then shows, so nothing typed is lost and nothing of theirs is overwritten without a word. The checks and
 * the stored fields stay `deadlineFormSave`.
 */

import { dayKeyInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { deadlineFloors } from './deadlineList'
import type { DeadlineItemDocument } from './workDocumentReaders'

export type DeadlineFormValues = {
  title: string
  detail: string
  locations: string[]
  trade: string
  /** Day key, null when the start date is off. */
  start: string | null
  /** '' when the deadline has no due date yet; the form then asks for one. */
  due: string
  /** Users ids. */
  people: string[]
  critical: boolean
  reminder: boolean
  /** The site audit's id, or ''. */
  auditId: string
}

/** The fields in the order they are named when both changed them, and what each is called. */
const FIELD_NAMES: ReadonlyArray<readonly [keyof DeadlineFormValues, string]> = [
  ['title', 'title'],
  ['detail', 'details'],
  ['locations', 'floors'],
  ['trade', 'trade'],
  ['start', 'start date'],
  ['due', 'due date'],
  ['people', 'people'],
  ['critical', 'critical path'],
  ['reminder', 'reminder'],
  ['auditId', 'site audit'],
]

/** What the form opens with: the deadline as read (`parseDeadlineItem`), or a new one from today with the reminder on. */
export function deadlineFormValues(
  item: DeadlineItemDocument | null | undefined,
  options: { nowMs: number; timeZone?: string | null }
): DeadlineFormValues {
  const key = (ms: number) => dayKeyInZone(new Date(ms), zoneOrLondon(options.timeZone))
  if (!item) {
    const today = key(options.nowMs)
    return { title: '', detail: '', locations: [], trade: 'General', start: today, due: today, people: [], critical: false, reminder: true, auditId: '' }
  }
  return {
    title: item.title || '',
    detail: item.detail || '',
    locations: deadlineFloors(item),
    trade: item.trade || 'General',
    start: item.startMs != null ? key(item.startMs) : null,
    due: item.dueMs != null ? key(item.dueMs) : '',
    people: [...(item.assigneeUserIds ?? [])],
    critical: item.isCritical || false,
    reminder: item.reminderDaysBefore != null,
    auditId: item.siteAuditId || '',
  }
}

/** The order of the people means nothing; the first floor is the one older apps show, so the floors' order counts. */
function sameValue(field: string, a: unknown, b: unknown): boolean {
  // A field an app leaves out of its JSON is an empty one (null).
  const text = (value: unknown) => JSON.stringify(field === 'people' && Array.isArray(value) ? [...value].sort() : (value ?? null))
  return text(a) === text(b)
}

export const DEADLINE_FORM_DELETED_MESSAGE =
  'This deadline was deleted on another device, so your changes cannot be saved. Copy anything you need, then close this.'

function changedMessage(both: string[]): string {
  const clash = both.length > 0 ? ` You both changed: ${both.join(', ')}. Yours is shown, and saving again replaces theirs.` : ''
  return `Not saved yet: somebody else changed this deadline while you had it open. The form now shows their changes and keeps yours.${clash} Check it, then save again.`
}

/**
 * What was typed, laid over the newer copy: a field not touched since the form opened takes the newer value, a field
 * typed in stays, and `both` names the fields each side changed to something different. `message` is what the form says.
 * The next save is made on `newer`. `newer` null: the deadline was deleted; the form keeps what was typed and cannot save.
 */
export function deadlineFormOverNewer(input: {
  /** The deadline as the form opened it; null for a new one (its first save went through without an answer). */
  opened: DeadlineItemDocument | null
  typed: DeadlineFormValues
  newer: DeadlineItemDocument | null
  timeZone?: string | null
}): { form: DeadlineFormValues; both: string[]; message: string } {
  const { opened, typed, newer } = input
  if (!newer) return { form: { ...typed }, both: [], message: DEADLINE_FORM_DELETED_MESSAGE }
  // An existing deadline never asks for today.
  const options = { nowMs: 0, timeZone: input.timeZone }
  const before = opened ? deadlineFormValues(opened, options) : null
  const now = deadlineFormValues(newer, options)
  const form: Record<string, unknown> = { ...typed }
  const both: string[] = []
  for (const [field, name] of FIELD_NAMES) {
    if (before && sameValue(field, typed[field], before[field])) form[field] = now[field]
    else if (!sameValue(field, typed[field], now[field]) && (!before || !sameValue(field, before[field], now[field]))) both.push(name)
  }
  return { form: form as DeadlineFormValues, both, message: changedMessage(both) }
}
