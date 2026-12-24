/**
 * The New / Edit deadline form's values, and what happens to them when somebody else changed the deadline meanwhile.
 * The checks, the stored fields and the history lines are the rulebook's (§23 `deadlineFormSave`).
 */

import { deadlineFloors, deadlineFormSave, deadlineSiteAuditTitle } from '@/lib/canonical'
import { deadlineFromDocument, deadlineToDocument } from '@/lib/deadlines/document'
import type { Deadline } from '@/lib/deadlines/types'
import { dayKey } from '@/lib/ios-parity/londonTime'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export type DeadlineFormValues = {
  title: string
  detail: string
  locations: string[]
  trade: string
  /** Day key, null when the start date is off. */
  start: string | null
  /** '' when the deadline has no due date yet; the form then asks for one. */
  due: string
  /** User ids. */
  people: string[]
  critical: boolean
  reminder: boolean
  /** The site audit's id, or ''. */
  auditId: string
}

const FIELD_NAMES: Record<keyof DeadlineFormValues, string> = {
  title: 'title',
  detail: 'details',
  locations: 'floors',
  trade: 'trade',
  start: 'start date',
  due: 'due date',
  people: 'people',
  critical: 'critical path',
  reminder: 'reminder',
  auditId: 'site audit',
}

/** What the form opens with. */
export function deadlineFormValues(item: Deadline | null): DeadlineFormValues {
  const today = dayKey(new Date())
  if (!item) {
    return { title: '', detail: '', locations: [], trade: 'General', start: today, due: today, people: [], critical: false, reminder: true, auditId: '' }
  }
  return {
    title: item.title || '',
    detail: item.detail || '',
    locations: deadlineFloors(item),
    trade: item.trade || 'General',
    start: item.start ? dayKey(item.start) : null,
    due: item.due ? dayKey(item.due) : '',
    people: item.assigneeUserIds || [],
    critical: item.isCritical || false,
    reminder: item.reminderDaysBefore != null,
    auditId: item.siteAuditId || '',
  }
}

/** The order of the people means nothing; the first floor is the one older apps show, so the floors' order counts. */
const sameValue = (field: string, a: unknown, b: unknown) => {
  const text = (value: unknown) => JSON.stringify(field === 'people' && Array.isArray(value) ? [...value].sort() : value)
  return text(a) === text(b)
}

/**
 * Lays what the person typed over a newer copy of the deadline: a field they did not touch takes the newer value, a
 * field they changed stays theirs. `both` names the fields each side changed to something different.
 */
export function deadlineFormOverNewer(
  opened: Deadline | null,
  typed: DeadlineFormValues,
  newer: Deadline
): { values: DeadlineFormValues; both: string[] } {
  const before = opened ? deadlineFormValues(opened) : null
  const now = deadlineFormValues(newer)
  const values: Record<string, unknown> = { ...typed }
  const both: string[] = []
  for (const field of Object.keys(FIELD_NAMES) as (keyof DeadlineFormValues)[]) {
    if (before && sameValue(field, typed[field], before[field])) values[field] = now[field]
    else if (!sameValue(field, typed[field], now[field]) && (!before || !sameValue(field, before[field], now[field]))) both.push(FIELD_NAMES[field])
  }
  return { values: values as DeadlineFormValues, both }
}

export const DEADLINE_FORM_DELETED_MESSAGE =
  'This deadline was deleted on another device, so your changes cannot be saved. Copy anything you need, then close this.'

/** What the form says after a refusal, once it shows the newer values. */
export function deadlineFormChangedMessage(both: string[]): string {
  const clash = both.length > 0 ? ` You both changed: ${both.join(', ')}. Yours is shown, and saving again replaces theirs.` : ''
  return `Not saved yet: somebody else changed this deadline while you had it open. The form now shows their changes and keeps yours.${clash} Check it, then save again.`
}

/** The change the form makes, for the save to make on the copy it is given. Throws the reason when it cannot be saved. */
export function deadlineFormChange(input: {
  id: string
  opened: Deadline | null
  values: DeadlineFormValues
  people: { id: string; name: string }[]
  audits: { id: string; customTitle?: string | null; type?: string | null }[]
  contextKind: string
  pickedFileName: string | null
  by: { author: string; atMs: number; newIds: string[] }
}): (from: Deadline | null) => Deadline {
  return (from) => {
    const values = input.opened && from ? deadlineFormOverNewer(input.opened, input.values, from).values : input.values
    const audit = input.audits.find((row) => row.id === values.auditId)
    const result = deadlineFormSave({
      existing: from ? deadlineToDocument(from) : null,
      form: {
        title: values.title,
        locations: values.locations,
        trade: values.trade,
        detail: values.detail,
        dueDayKey: values.due,
        startDayKey: values.start,
        isCritical: values.critical,
        reminder: values.reminder,
        assignees: input.people.filter((person) => values.people.includes(person.id)).map((person) => ({ id: person.id, name: person.name })),
        siteAudit: audit ? { id: audit.id, title: deadlineSiteAuditTitle(audit) } : null,
        pickedFileName: input.pickedFileName,
      },
      // The page fills in the job and who created it.
      context: { id: input.id, projectId: from?.projectId ?? '', contextKind: input.contextKind, userId: '' },
      by: input.by,
      timeZone: organizationZoneOr(),
    })
    if (!result.ok) throw new Error(result.message)
    return deadlineFromDocument(result.item)
  }
}
