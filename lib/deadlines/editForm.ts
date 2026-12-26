/**
 * The New / Edit deadline form's values, and what happens to them when somebody else changed the deadline meanwhile.
 * All of it is the rulebook's (§23 `deadlineFormValues`, `deadlineFormOverNewer`, `deadlineFormSave`).
 */

import {
  deadlineFormKept as formKept,
  deadlineFormOverNewer as formOverNewer,
  deadlineFormSave,
  deadlineFormValues as formValues,
  deadlineSiteAuditTitle,
  normalizeDocumentId,
  type DeadlineFormValues,
} from '@/lib/canonical'
import { deadlineFromDocument, deadlineToDocument } from '@/lib/deadlines/document'
import type { Deadline } from '@/lib/deadlines/types'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export type { DeadlineFormValues }

/** What the form opens with (rulebook `deadlineFormValues`). */
export function deadlineFormValues(item: Deadline | null): DeadlineFormValues {
  return formValues(item ? deadlineToDocument(item) : null, { nowMs: new Date().getTime(), timeZone: organizationZoneOr() })
}

/** The people and the site audit on a deadline that the form's lists do not have (rulebook `deadlineFormKept`). */
export function deadlineFormKept(item: Deadline | null, people: { id: string }[], audits: { id: string }[]) {
  return formKept({ item: item ? deadlineToDocument(item) : null, people, audits })
}

/** What was typed over a newer copy, and what the form then says (rulebook `deadlineFormOverNewer`); `newer` null: deleted. */
export function deadlineFormOverNewer(
  opened: Deadline | null,
  typed: DeadlineFormValues,
  newer: Deadline | null,
  /** The file picked on the form, and where it is stored once uploaded. */
  picked: { name: string; url: string | null } | null = null
) {
  return formOverNewer({
    opened: opened ? deadlineToDocument(opened) : null,
    typed,
    newer: newer ? deadlineToDocument(newer) : null,
    pickedFileName: picked?.name ?? null,
    pickedFileURL: picked?.url ?? null,
    timeZone: organizationZoneOr(),
  })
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
    const values = input.opened && from ? deadlineFormOverNewer(input.opened, input.values, from).form : input.values
    // `from` first: somebody a colleague has put on it meanwhile stays too.
    const kept = [from, input.opened].map((item) => deadlineFormKept(item, input.people, input.audits))
    const people = [...input.people, ...kept.flatMap((row) => row.people)]
    const picked = [...new Set(values.people)].flatMap((id) => {
      const person = people.find((row) => normalizeDocumentId(row.id) === normalizeDocumentId(id))
      return person ? { id, name: person.name } : []
    })
    const audit = input.audits.find((row) => normalizeDocumentId(row.id) === normalizeDocumentId(values.auditId))
    const keptAudit = kept.find((row) => row.audit?.id === values.auditId)?.audit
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
        assignees: picked,
        siteAudit: audit ? { id: values.auditId, title: deadlineSiteAuditTitle(audit) } : (keptAudit ?? null),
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
