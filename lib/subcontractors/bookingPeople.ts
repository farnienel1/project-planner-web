/**
 * Resolve named operatives on a sub contractor booking for tiles, daily overview, and reports.
 *
 * Rulebook 1.118.0 (P16): moved into the rulebook (`lib/canonical/dailyOverviewPeople.ts`) for `dailyOverviewDay`;
 * every web caller keeps importing them from here.
 */
import { subcontractorBookingPeopleWriteFields, type SubcontractorFirmContacts } from '@/lib/canonical'

export {
  findSubcontractorFirm,
  formatSubcontractorBookingLabel,
  idsMatch,
  normalizeRecordId,
  parseBookedPeopleFields,
  resolveSubcontractorBookingPeople,
} from '@/lib/canonical'
export type { SubcontractorFirmContacts } from '@/lib/canonical'

/**
 * The people fields a web save writes (rulebook 1.144.0 `subcontractorBookingPeopleWriteFields`). As before 1.144.0 a
 * picked id names a contact only in the same letter case, and a firm that is not loaded saves no names (owner question).
 */
export function pickedPeopleFields(contactIds: string[], firm: SubcontractorFirmContacts | null | undefined) {
  const contacts = (firm?.contacts ?? []).filter((contact) => contactIds.includes(contact.id))
  const fields = subcontractorBookingPeopleWriteFields(contactIds, { contacts })
  return { bookedContactIds: fields.bookedContactIds, bookedOperativeNames: fields.bookedOperativeNames ?? [] }
}
