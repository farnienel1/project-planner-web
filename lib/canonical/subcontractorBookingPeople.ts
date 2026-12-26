/**
 * Rulebook 1.144.0 §1, §37 (P75, P218): the people named on a sub contractor booking, as a save writes them.
 *
 * `bookedContactIds` are the firm's contacts picked (none = general attendance) and `bookedOperativeNames` their
 * names, written together (`subcontractorBookingWriteFields`, `subcontractorBookingCreateFields`). Before 1.144.0 each
 * form on each app worked the names out itself. `resolveSubcontractorBookingPeople` is the same people for display.
 */
import { idsMatch, normalizeRecordId, resolveSubcontractorBookingPeople, type SubcontractorFirmContacts } from './dailyOverviewPeople'

const samePeople = (picked: ReadonlyArray<string>, stored: ReadonlyArray<string | null | undefined>): boolean => {
  const known = stored.filter((id): id is string => typeof id === 'string' && id.trim() !== '')
  return picked.every((id) => known.some((other) => idsMatch(id, other))) && known.every((id) => picked.some((other) => idsMatch(id, other)))
}

/** Both fields together, or neither when an edit left the people as they are. */
export type SubcontractorBookingPeopleFields = { bookedContactIds?: string[]; bookedOperativeNames?: string[] }

type FirmContact = NonNullable<Pick<SubcontractorFirmContacts, 'contacts'>['contacts']>[number]
const contactName = (contact: FirmContact): string => String(contact.name ?? '')
const nameKey = (name: string): string => name.trim().toLowerCase()

/**
 * The stored names of booked people no longer among the firm's contacts, while all of them stay picked. The ids and
 * names are not stored in pairs, so they are told only when what is left over after the firm's own contacts counts
 * the same on both sides; otherwise none, never a guess.
 */
function namesOfRemovedContacts(
  picked: ReadonlyArray<string>,
  contacts: ReadonlyArray<FirmContact>,
  stored: SubcontractorBookingStoredPeople | null | undefined
): string[] {
  const known = (id: string) => contacts.find((contact) => contact && idsMatch(id, contact.id))
  const ids = (stored?.bookedContactIds ?? []).filter((id): id is string => typeof id === 'string' && id.trim() !== '')
  const gone = ids.filter((id) => !known(id))
  if (gone.length === 0 || !gone.every((id) => picked.some((other) => idsMatch(id, other)))) return []
  const names = (stored?.bookedOperativeNames ?? []).filter((name): name is string => typeof name === 'string' && name.trim() !== '')
  for (const id of ids) {
    const contact = known(id)
    const at = contact ? names.findIndex((name) => nameKey(name) === nameKey(contactName(contact))) : -1
    if (at >= 0) names.splice(at, 1)
  }
  return names.length === gone.length ? names : []
}

/** The people a booking stores, as an edit loaded it. */
export type SubcontractorBookingStoredPeople = {
  bookedContactIds?: ReadonlyArray<string | null | undefined> | null
  bookedOperativeNames?: ReadonlyArray<string | null | undefined> | null
}

/**
 * The two fields for the picked contact ids. The ids keep the order and letter case given (blanks and repeats left out); the names
 * are the firm's contacts with those ids, matched without case (§1), in the firm's own order, a contact with no name
 * left out. Nobody picked → both lists empty.
 *
 * 1.160.0 (owner answer, 23 Dec): saving a booking never loses the names on it. An edit passes the booking's `stored`
 * people: the same people picked → `{}`, whether or not the firm is loaded, so neither field is written and both stay
 * exactly as stored — a contact since taken off the firm, and names stored with no ids, included. Other people picked
 * → both fields, and a booked person no longer on the firm keeps their stored name after the firm's own
 * (`namesOfRemovedContacts`). With the firm not loaded (null) the names of the people now picked are not known: the
 * list is written empty, so the ids and names never disagree, and screens read the names from the ids once the firm
 * loads. A screen should not offer the choice until then.
 */
export function subcontractorBookingPeopleWriteFields(
  contactIds: ReadonlyArray<string | null | undefined> | null | undefined,
  subcontractor: Pick<SubcontractorFirmContacts, 'contacts'> | null | undefined,
  stored?: SubcontractorBookingStoredPeople | null
): SubcontractorBookingPeopleFields {
  const bookedContactIds = (contactIds ?? [])
    .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
    .filter((id, index, all) => all.findIndex((other) => idsMatch(other, id)) === index)
  if (stored && samePeople(bookedContactIds, stored.bookedContactIds ?? [])) return {}
  if (bookedContactIds.length === 0 || !subcontractor) return { bookedContactIds, bookedOperativeNames: [] }
  const contacts = subcontractor.contacts ?? []
  const names = contacts.filter((contact) => contact && bookedContactIds.some((id) => idsMatch(id, contact.id))).map(contactName)
  const bookedOperativeNames = [...names, ...namesOfRemovedContacts(bookedContactIds, contacts, stored)].filter((name) => name.trim() !== '')
  return { bookedContactIds, bookedOperativeNames }
}

/**
 * Rulebook 1.187.0 §21: the row a firm's booking stands on in a job's week. A firm has one row (`personKey`) whoever it
 * sends (owner, 26 Dec; as on the phones), headed with its name; `people` are those named on the booking.
 */
export function subcontractorWeekRow(
  booking: SubcontractorBookingStoredPeople & { subcontractorId: string },
  firm: SubcontractorFirmContacts | null | undefined
): { personKey: string; name: string; people: string[] } {
  return {
    personKey: `sub:${normalizeRecordId(booking.subcontractorId)}`,
    name: firm?.name?.trim() || 'Sub contractor',
    people: resolveSubcontractorBookingPeople(booking as Parameters<typeof resolveSubcontractorBookingPeople>[0], firm),
  }
}

/** The people a firm sends on one day, each once, from its rows of that day: "Dave, Steve"; the firm's name when nobody is named. */
export function subcontractorDayPeopleText(rows: ReadonlyArray<{ name: string; people?: ReadonlyArray<string> | null }>): string {
  const named = new Map<string, string>()
  for (const row of rows) for (const person of row.people ?? []) if (!named.has(nameKey(person))) named.set(nameKey(person), person)
  return [...named.values()].join(', ') || rows[0]?.name || ''
}
