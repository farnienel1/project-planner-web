/**
 * Rulebook 1.144.0 §1, §37 (P75, P218): the people named on a sub contractor booking, as a save writes them.
 *
 * `bookedContactIds` are the firm's contacts picked (none = general attendance) and `bookedOperativeNames` their
 * names, written together (`subcontractorBookingWriteFields`, `subcontractorBookingCreateFields`). Before 1.144.0 each
 * form on each app worked the names out itself. `resolveSubcontractorBookingPeople` is the same people for display.
 */
import { idsMatch, type SubcontractorFirmContacts } from './dailyOverviewPeople'

export type SubcontractorBookingPeopleFields = {
  bookedContactIds: string[]
  /** Left out when the firm is not loaded: the names already stored stay as they are. */
  bookedOperativeNames?: string[]
}

/**
 * The two fields for the picked contact ids. The ids keep the order and letter case given (blanks left out); the names
 * are the firm's contacts with those ids, matched without case (§1), in the firm's own order, a contact with no name
 * left out. Nobody picked → both lists empty. A firm that is not loaded (null) with people picked gives the ids only.
 */
export function subcontractorBookingPeopleWriteFields(
  contactIds: ReadonlyArray<string | null | undefined> | null | undefined,
  subcontractor: Pick<SubcontractorFirmContacts, 'contacts'> | null | undefined
): SubcontractorBookingPeopleFields {
  const bookedContactIds = (contactIds ?? []).filter((id): id is string => typeof id === 'string' && id.trim() !== '')
  if (bookedContactIds.length === 0) return { bookedContactIds, bookedOperativeNames: [] }
  if (!subcontractor) return { bookedContactIds }
  const bookedOperativeNames = (subcontractor.contacts ?? [])
    .filter((contact) => contact && bookedContactIds.some((id) => idsMatch(id, contact.id)))
    .map((contact) => String(contact.name ?? ''))
    .filter((name) => name.trim() !== '')
  return { bookedContactIds, bookedOperativeNames }
}
