import { derivedDocumentId } from './derivedIds'
import { isGhostUser } from './ghostOperatives'
import { operativeRowGiver, type CompanyEmailClaims } from './operativeRowGiven'
import { permissionLevelOf } from './permissionLevels'
import { qualificationRowCreateDocument, type QualificationRowPerson } from './qualificationLibrary'
import { taskPersonKeys } from './taskPeople'
import { taskAssigneeCandidates, type TaskCandidateRosterRow, type TaskCandidateRow } from './taskViewing'
import { isAnonymisedDeletedProfile, rosterSegment } from './userRosterSegment'

/**
 * Everybody who works in a company has an entry on its staff lists (`operatives` or `managers`), from the day they join
 * (1.202.0). The lists were filled only by a person's first qualification, or by picking a manager for a job, so in a
 * new company the task pickers offered nobody (`taskAssigneeCandidates` reads these entries) and an operative's own
 * page said the account was not matched.
 */

export type StaffEntryList = 'operatives' | 'managers'
export type StaffEntryNeeded = { list: StaffEntryList; userId: string }

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const LEVEL_ORDER = { admin: 0, manager: 1, operative: 2 } as const

/**
 * Who needs an entry, and on which list: an operative on Operatives, a manager or an admin on Managers. Only somebody
 * Active with an email who has a login, whom no task picker offers and who has no entry on that list yet, whatever its
 * state: nobody gets a second one, and an entry that was switched off is left as it is. `roster` is every users document
 * of the company with the level the person has here. `emailClaims` are the company's own emails (`userEmails`): somebody of
 * another company can have an entry on the email this company gave them (`operativeRowGiver`), and that is their entry.
 * The lists and the emails must have loaded, or people seem to need one who have one.
 */
export function staffEntriesNeeded(input: {
  roster: ReadonlyArray<TaskCandidateRosterRow> | null | undefined
  operatives: ReadonlyArray<TaskCandidateRow> | null | undefined
  managers: ReadonlyArray<TaskCandidateRow> | null | undefined
  emailClaims?: CompanyEmailClaims | null
}): StaffEntryNeeded[] {
  const lists = {
    operatives: (input?.operatives ?? []).filter((row) => row && text(row.id)),
    managers: (input?.managers ?? []).filter((row) => row && text(row.id)),
  }
  const roster = (input?.roster ?? []).filter((row) => row && text(row.id))
  const { keys } = taskPersonKeys({ ...lists, roster })
  const personOf = (id: unknown) => keys[text(id).toLowerCase()] ?? `id:${text(id).toLowerCase()}`
  const candidates = taskAssigneeCandidates({ ...lists, roster })
  const offered = new Set([...candidates.managerIds, ...candidates.operativeIds].map(personOf))
  const giver = operativeRowGiver(input?.emailClaims, roster)
  const peopleOn = (list: StaffEntryList) => new Set(lists[list].flatMap((row) => [row.id, giver(row)].filter((id) => text(id)).map(personOf)))
  const listed = { operatives: peopleOn('operatives'), managers: peopleOn('managers') }

  const accounts = new Map<string, { id: string; level: keyof typeof LEVEL_ORDER }>()
  for (const row of roster) {
    if (!text(row.email) || isGhostUser(row) || isAnonymisedDeletedProfile(row as never) || rosterSegment(row as never) !== 'active') continue
    const person = personOf(row.id)
    const account = { id: text(row.id), level: permissionLevelOf(row) }
    const known = accounts.get(person)
    const order = known ? LEVEL_ORDER[account.level] - LEVEL_ORDER[known.level] || account.id.localeCompare(known.id) : -1
    if (order < 0) accounts.set(person, account)
  }
  const needed: StaffEntryNeeded[] = []
  for (const [person, account] of accounts) {
    const list: StaffEntryList = account.level === 'operative' ? 'operatives' : 'managers'
    if (!offered.has(person) && !listed[list].has(person)) needed.push({ list, userId: account.id })
  }
  return needed
}

type StaffEntryDocument =
  | { ok: true; documentId: string; set: Record<string, unknown>; timestampFields: string[] }
  | { ok: false; errors: Array<'missing_id' | 'missing_email' | 'missing_organization' | 'missing_now'> }

/**
 * The entry itself, written only when no document has its id yet. On Operatives it is the row a first qualification makes
 * (`qualificationRowCreateDocument`: document id = users id). On Managers it is the row the apps save, without pay, linked
 * to the account; its id is a UUID made from the company and the person, because the iPhone keeps a manager's id as one,
 * and so two devices at once make the same row. `person` is the person as this company sees them
 * (`organizationDetailsPerson`, `applyMemberNames`), so nothing of another company is taken.
 */
export function staffEntryCreateDocument(input: {
  list: StaffEntryList
  person: QualificationRowPerson
  organizationId: string
  currencyCode?: string | null
  privatePay: boolean
  nowMs: number
}): StaffEntryDocument {
  const organizationId = text(input?.organizationId)
  const row = qualificationRowCreateDocument({ ...input, organizationId })
  if (!row.ok) return { ok: false, errors: row.errors as Array<'missing_id' | 'missing_email' | 'missing_organization' | 'missing_now'> }
  if (input.list === 'operatives') return { ok: true, documentId: row.documentId, set: row.set, timestampFields: [...row.timestampFields] }
  const { firstName, lastName, email, isActive, phone, tradeTypePreset, tradeTypeCustom, createdAt, updatedAt } = row.set
  const documentId = derivedDocumentId(`staffEntry|managers|${organizationId.toLowerCase()}|${row.documentId.toLowerCase()}`)
  return {
    ok: true,
    documentId,
    set: {
      id: documentId,
      firstName,
      lastName,
      email,
      mobileNumber: phone,
      department: '',
      isActive,
      notes: '',
      tradeTypePreset,
      tradeTypeCustom,
      organizationId,
      linkedUserId: row.documentId,
      createdAt,
      updatedAt,
    },
    timestampFields: ['createdAt', 'updatedAt'],
  }
}
