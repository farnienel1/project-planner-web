/**
 * Rulebook 1.156.0 §30 (Android P106, P107): the sub contractor firm and operative editors, moved from web
 * `components/subcontractors/SubcontractorsScreen.tsx` and `lib/stores/subcontractorStore.ts`; an edit now keeps what is
 * stored of the operatives (`subcontractorFirmFields`). Who may open them is `canManageSubcontractors`; the stored
 * document is read with `parseSubcontractorDocument` and an edit is written with `subcontractorWriteFields`.
 */
import { documentIdSpellings } from './derivedIds'
import { documentInstantMs, subcontractorContactId, subcontractorStoredContactId } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'

const text = (value: unknown): string => (value == null ? '' : String(value).trim())
const lower = (value: unknown): string => (typeof value === 'string' ? value : '').toLowerCase()

/** The positions a sub contractor's operative can have, in the order the editor lists them. */
export const SUBCONTRACTOR_CONTACT_POSITIONS = ['Finance', 'Contract Manager', 'Project Manager', 'Site Manager', 'Supervisor', 'Installer'] as const
/** The position a new operative starts on (and `parseSubcontractorDocument` reads when none is stored). */
export const SUBCONTRACTOR_DEFAULT_POSITION = 'Installer'

export type SubcontractorContactInput = {
  id: string
  name?: unknown
  email?: unknown
  contactNumber?: unknown
  position?: unknown
  tradeType?: unknown
  /** Epoch milliseconds, as `parseSubcontractorDocument` gives it; none → `nowMs`. */
  createdAtMs?: number | null
}

export type SubcontractorFirmInput = {
  id: string
  name?: unknown
  subcontractorType?: unknown
  website?: unknown
  address?: unknown
  contacts?: ReadonlyArray<SubcontractorContactInput> | null
  createdAtMs?: number | null
}

/** Whether the firm editor can save: a name and a trade. */
export function subcontractorFirmReady(firm: { name?: unknown; subcontractorType?: unknown } | null | undefined): boolean {
  return Boolean(text(firm?.name) && text(firm?.subcontractorType))
}

/** Whether the operative editor can save: a first name and a last name. */
export function subcontractorContactReady(contact: { firstName?: unknown; lastName?: unknown } | null | undefined): boolean {
  return Boolean(text(contact?.firstName) && text(contact?.lastName))
}

/** The first word of a stored name, and the rest: the operative editor's two boxes. */
export function subcontractorContactNameParts(name: unknown): { firstName: string; lastName: string } {
  const [firstName = '', ...rest] = (typeof name === 'string' ? name : '').split(' ')
  return { firstName, lastName: rest.join(' ') }
}

/**
 * An operative as the editor saves them: "First Last", every text trimmed, a blank trade null, the position the
 * default when none is chosen. Null until there is a first and a last name. The app makes the id of a new operative;
 * an existing one keeps its id and `createdAtMs`.
 */
export function subcontractorContactFields(
  input: {
    id: string
    firstName?: unknown
    lastName?: unknown
    email?: unknown
    contactNumber?: unknown
    position?: unknown
    tradeType?: unknown
    createdAtMs?: number | null
  },
  context: { nowMs: number }
): { id: string; name: string; email: string; contactNumber: string; position: string; tradeType: string | null; createdAtMs: number } | null {
  if (!subcontractorContactReady(input)) return null
  return {
    id: input.id,
    name: `${text(input.firstName)} ${text(input.lastName)}`,
    email: text(input.email),
    contactNumber: text(input.contactNumber),
    position: text(input.position) || SUBCONTRACTOR_DEFAULT_POSITION,
    tradeType: text(input.tradeType) || null,
    createdAtMs: input.createdAtMs ?? context.nowMs,
  }
}

/** The firm's operatives with one saved: in its place when it is already there, else at the end. */
export function subcontractorContactsWith<T extends { id: string }>(contacts: ReadonlyArray<T> | null | undefined, contact: T): T[] {
  const list = [...(contacts ?? [])]
  return list.some((row) => row.id === contact.id) ? list.map((row) => (row.id === contact.id ? contact : row)) : [...list, contact]
}

const contactFields = (contact: SubcontractorContactInput) => ({
  name: text(contact.name),
  email: text(contact.email),
  contactNumber: text(contact.contactNumber),
  position: contact.position ?? SUBCONTRACTOR_DEFAULT_POSITION,
  tradeType: text(contact.tradeType) || null,
})

/** The first of `list` with one of `ids` (without case), taken off it, so two rows with one id keep their own values. */
function takeById<T extends { id: string }>(list: T[], ids: ReadonlyArray<string>): T | null {
  const at = list.findIndex((row) => ids.some((id) => normalizeDocumentId(id) === normalizeDocumentId(row.id)))
  return at < 0 ? null : list.splice(at, 1)[0]
}

/** The operatives list of a save laid over the stored one. See `subcontractorFirmFields`. */
function contactsOverStored(
  firm: SubcontractorFirmInput,
  context: { nowMs: number; storedContacts?: ReadonlyArray<unknown> | null; openedContacts?: ReadonlyArray<SubcontractorContactInput> | null }
): unknown[] {
  const saved = [...(firm.contacts ?? [])]
  const opened = [...(context.openedContacts ?? [])]
  const write = (contact: SubcontractorContactInput, stored?: Record<string, unknown>) => ({
    ...stored,
    id: text(stored?.id) || contact.id,
    ...contactFields(contact),
    createdAt: stored && documentInstantMs(stored.createdAt) !== null ? stored.createdAt : contact.createdAtMs ?? context.nowMs,
  })
  const untouched = (contact: SubcontractorContactInput, was: SubcontractorContactInput | null) =>
    was !== null && JSON.stringify(Object.values(contactFields(contact))) === JSON.stringify(Object.values(contactFields(was)))
  const out: unknown[] = []
  for (const [index, entry] of (Array.isArray(context.storedContacts) ? context.storedContacts : []).entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      out.push(entry)
      continue
    }
    const stored = entry as Record<string, unknown>
    const storedId = subcontractorStoredContactId(stored)
    const ids = storedId ? [storedId] : documentIdSpellings(firm.id).map((id) => subcontractorContactId(id, index, stored))
    const contact = takeById(saved, ids)
    const was = takeById(opened, ids)
    if (contact) out.push(untouched(contact, was) ? { ...stored, id: text(stored.id) || contact.id } : write(contact, stored))
    // Added on another device since the editor opened, or a row no reader shows: kept as it is.
    else if (!was) out.push(stored)
  }
  for (const contact of saved) {
    // Unchanged here and gone from the stored list: removed on another device, never brought back.
    if (!untouched(contact, takeById(opened, [contact.id]))) out.push(write(contact))
  }
  return out
}

/**
 * The whole stored firm, for a create and as the `next` of `subcontractorWriteFields` on an edit. Text is trimmed; a
 * blank website, address or trade type is null (removed on an edit). Instants are epoch milliseconds: the app writes
 * each field in `timestampFields`, and `contactTimestampFields` of every contact, as its SDK Timestamp. `null` without a
 * name or a trade.
 *
 * On an edit, give `storedContacts`: the stored `contacts` list as it is, read with the save, never the list a reader
 * returned. Each operative is laid over their stored row, so their created time and any field the app does not know
 * stay; an operative added on another device, and a row no app shows, stay too. Give `openedContacts` as well: the
 * operatives as the editor opened them. Then an operative the person did not change keeps what is stored now, one they
 * took off is removed, and one removed on another device does not come back unless the person changed them. Without
 * `openedContacts` nothing stored is ever removed. A kept row's `createdAt` is returned as it was stored: only a number is turned into a Timestamp.
 * Without `storedContacts` the list is written as given: for a new firm only.
 */
export function subcontractorFirmFields(
  firm: SubcontractorFirmInput,
  context: {
    nowMs: number
    storedContacts?: ReadonlyArray<unknown> | null
    openedContacts?: ReadonlyArray<SubcontractorContactInput> | null
  }
): { fields: Record<string, unknown>; timestampFields: string[]; contactTimestampFields: string[] } | null {
  if (!subcontractorFirmReady(firm)) return null
  const nowMs = context.nowMs
  return {
    fields: {
      id: firm.id,
      name: text(firm.name),
      subcontractorType: text(firm.subcontractorType),
      website: text(firm.website) || null,
      address: text(firm.address) || null,
      contacts: contactsOverStored(firm, Array.isArray(context.storedContacts) ? context : { nowMs }),
      createdAt: firm.createdAtMs ?? nowMs,
      updatedAt: nowMs,
    },
    timestampFields: ['createdAt', 'updatedAt'],
    contactTimestampFields: ['createdAt'],
  }
}

// MARK: - The firms list

type FirmRow = { name: string; subcontractorType: string }

/** The trade chip that shows every firm. */
export const SUBCONTRACTOR_ALL_TRADES = 'All'

/** The trades of the company's own firms, each once, A to Z: the trade chips, and what the firm's Trade box suggests. */
export function subcontractorTrades(firms: ReadonlyArray<{ subcontractorType?: string | null }> | null | undefined): string[] {
  return [...new Set((firms ?? []).map((row) => row.subcontractorType ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

/** Whether a firm shows for the search text: its name or its trade contains it, without case. Blank shows every firm. */
export function subcontractorFirmMatches(firm: FirmRow, query: unknown): boolean {
  const needle = text(query).toLowerCase()
  return !needle || lower(firm.name).includes(needle) || lower(firm.subcontractorType).includes(needle)
}

/** Whether a firm is under a trade chip (without case); a blank chip and "All" show every firm. */
export function subcontractorFirmInTrade(firm: FirmRow, trade: unknown): boolean {
  const chip = typeof trade === 'string' ? trade : ''
  return !chip || chip === SUBCONTRACTOR_ALL_TRADES || lower(firm.subcontractorType) === chip.toLowerCase()
}

/** The firms list: by name without case, under the trade chip, matching the search text. */
export function subcontractorFirmList<T extends FirmRow>(
  firms: ReadonlyArray<T> | null | undefined,
  filter?: { trade?: string | null; query?: string | null } | null
): T[] {
  return [...(firms ?? [])]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    .filter((row) => subcontractorFirmInTrade(row, filter?.trade) && subcontractorFirmMatches(row, filter?.query))
}
