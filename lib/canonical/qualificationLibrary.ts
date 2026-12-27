/**
 * P673, P674 (§11): the company's qualification library (`organizations/{orgId}/qualifications/{id}`): may this name be
 * saved, and what adding or renaming an entry stores; and the `operatives` row a person's own qualifications are kept
 * on: which row is theirs, whether one may be made, and what a new one stores. Plain data in and out; the website's
 * rules, moved unchanged. Who may change the library is `canManageOrganisationQualifications`.
 */
import type { CreateDocument } from './createWrites'
import { currencySymbol, DEFAULT_CURRENCY_CODE } from './money'
import type { CompanyEmailClaims } from './operativeRowGiven'
import { operativeRowOfPerson, type OperativeRowOwner, type OperativeRowOwnerAccount } from './operativeRowOfPerson'
import { ownCompanyIsAnother } from './orgLineManagers'
import { sharedDocumentPayWrite } from './payProfile'
import { readStoredRates } from './payRate'
import type { PermissionLevel } from './permissionLevels'
import type { TimesheetPayrollOperative } from './timesheetPayrollLines'

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const nameKey = (value: unknown): string => text(value).toLowerCase()
const isMoment = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

// MARK: - The library

export const QUALIFICATION_NAME_TAKEN_MESSAGE = 'A qualification with this name already exists.'

export type QualificationNameCheck = {
  /** Whether Save can be pressed: a name is typed and, when renaming, it differs from the stored one. */
  canSave: boolean
  /** Shown instead of saving when another entry has the name (spaces around it and capitals ignored). */
  message: string | null
}

/**
 * Adding (`renamingId` null) or renaming a library entry. An entry never clashes with itself, so changing only its
 * capitals is a rename. Save when `canSave` and there is no `message`.
 */
export function qualificationNameCheck(input: {
  name: string | null | undefined
  library: ReadonlyArray<{ id: string; name: string }> | null | undefined
  renamingId?: string | null
}): QualificationNameCheck {
  const name = text(input?.name)
  const library = input?.library ?? []
  const renaming = input?.renamingId ? library.find((row) => row.id === input.renamingId) : undefined
  const taken = name !== '' && library.some((row) => row.id !== input?.renamingId && nameKey(row.name) === nameKey(name))
  return {
    canSave: name !== '' && (!renaming || name !== text(renaming.name)),
    message: taken ? QUALIFICATION_NAME_TAKEN_MESSAGE : null,
  }
}

/** A library entry as stored (`parseQualificationDocument`); only what is known. */
export type QualificationLibraryStored = {
  hasEndDate?: boolean | null
  endDateMs?: number | null
  createdAtMs?: number | null
  code?: string | null
  section?: string | null
  subsection?: string | null
  awardingBody?: string | null
  level?: number | null
  renewYears?: number | null
  renewalType?: string | null
  status?: string | null
  notes?: string | null
}

const LIBRARY_TEXT_FIELDS = ['code', 'section', 'subsection', 'awardingBody', 'renewalType', 'status', 'notes'] as const
const LIBRARY_NUMBER_FIELDS = ['level', 'renewYears'] as const

/**
 * Add or rename a library entry: a merge write (never a whole-document one) of `set`, the `timestampFields` as
 * Timestamps. `documentId` is the entry's own id; a new one is made by the app (`NEW_DOCUMENT_ID_FORM`), and an entry of
 * the starter library has its code as its id. Name, `hasEndDate`, `createdAt` and `updatedAt` are always written (iOS
 * reads no entry without them); everything else only when the entry has it, so a rename never drops or empties the
 * code, section, awarding body, level or renewal details. Refused without an id, a name or the moment.
 */
export function qualificationLibraryWrite(input: {
  documentId: string | null | undefined
  name: string | null | undefined
  /** The entry as stored; null for a new one. */
  stored?: QualificationLibraryStored | null
  nowMs: number
}): CreateDocument | { ok: false; errors: Array<'missing_id' | 'missing_name' | 'missing_now'> } {
  const documentId = text(input?.documentId)
  const name = text(input?.name)
  const errors: Array<'missing_id' | 'missing_name' | 'missing_now'> = []
  if (!documentId) errors.push('missing_id')
  if (!name) errors.push('missing_name')
  if (!isMoment(input?.nowMs)) errors.push('missing_now')
  if (errors.length > 0) return { ok: false, errors }
  const stored = input.stored ?? {}
  const set: Record<string, unknown> = {
    name,
    hasEndDate: stored.hasEndDate === true,
    createdAt: isMoment(stored.createdAtMs) ? stored.createdAtMs : input.nowMs,
    updatedAt: input.nowMs,
  }
  const timestampFields = ['createdAt', 'updatedAt']
  if (isMoment(stored.endDateMs)) {
    set.endDate = stored.endDateMs
    timestampFields.push('endDate')
  }
  for (const field of LIBRARY_TEXT_FIELDS) if (text(stored[field])) set[field] = text(stored[field])
  for (const field of LIBRARY_NUMBER_FIELDS) if (isMoment(stored[field])) set[field] = stored[field]
  return { ok: true, documentId, set, timestampFields, serverTimeFields: [], withWriteMetadata: false }
}

// MARK: - A ready-made entry that was deleted (1.188.0)

export type RemovedQualification = { id: string; name: string | null }

/**
 * The mark `qualificationLibraryDelete` leaves in place of a ready-made entry, or null for anything else. It holds no
 * `name`, so every app, an older one too, lists no entry for it, and its id is still there, so none writes the row
 * again. A document with a name is an entry, whatever else it holds.
 */
export function parseRemovedQualification(docId: string, data: Record<string, unknown> | null | undefined): RemovedQualification | null {
  const id = text(docId)
  if (!id || data?.removed !== true || text(data.name)) return null
  return { id, name: text(data.removedName) || null }
}

/** Whether a qualification somebody still has is one the company deleted from its library, so it is not put back there. */
export function qualificationWasRemoved(
  assigned: { id?: string | null; name?: string | null } | null | undefined,
  removed: ReadonlyArray<RemovedQualification> | null | undefined
): boolean {
  const id = text(assigned?.id)
  const name = nameKey(assigned?.name)
  return (removed ?? []).some((row) => (id !== '' && row.id === id) || (name !== '' && nameKey(row.name) === name))
}

// MARK: - A person's own row

export const QUALIFICATION_ROW_NOT_LINKED_MESSAGE =
  'No operative record matches this email. Ask an admin to check the account email matches the operative profile.'
/** 1.184.0: the only entry on their email names a colleague's account. A second one on that email would hide the first. */
export const QUALIFICATION_ROW_OF_COLLEAGUE_MESSAGE =
  'The entry on the Operatives list with this email belongs to somebody else. Give each person their own email, then try again.'
/** 1.188.0: an operative with no row yet. Only a manager or an admin may make one, so this shows in place of the page. */
export const QUALIFICATION_ROW_ASK_ADMIN_MESSAGE =
  'Your account is not linked to an operative profile yet. Ask an admin to link it in Manage Users.'
export const OPERATIVE_ROWS_NOT_LOADED_MESSAGE = 'The Operatives list is still loading. Wait a moment, then save again.'

export type QualificationRowPlan = {
  /**
   * `existing`: use `rowId`. `create`: they have none, make `rowId` with the first save, but show `message` instead when
   * there is one. `wait`, `none`: show `message`.
   */
  decision: 'existing' | 'create' | 'wait' | 'none'
  rowId: string | null
  /** Whether the security rules accept the new row from this viewer: a manager or an admin of the company. */
  viewerMayCreate: boolean
  message: string | null
}

/**
 * The `operatives` row a person's qualifications are kept on: `operativeRowOfPerson` (1.184.0: also a row stored under an
 * old login of theirs or linked to them, and never one that names a colleague who shares their email). With none, a new
 * row takes their users id as its document id, and is made by the first save, not by opening the page. Nothing is made
 * for somebody with no email, nor before the list has loaded (`listLoaded` false), because their row could not be seen,
 * nor on an email whose only entry is a colleague's. The app checks `operativeRowDuplicateOf` before it creates.
 * 1.188.0: an operative (`viewerLevel`) cannot make one, and is told so before they fill anything in (`message`).
 * 1.199.0: with `emailClaims`, also the row on an email this company gave them, so somebody of another company never gets
 * a second one because the email of their account is another. An operative is still sent to an admin: the database takes
 * their own save only on a row with the email they sign in with.
 */
export function qualificationRowPlan(input: {
  person: OperativeRowOwner | null | undefined
  viewerLevel?: PermissionLevel | null
  operatives: ReadonlyArray<TimesheetPayrollOperative> | null | undefined
  /** 1.184.0: the company's users documents, every one. Without them the row on their email is theirs, as before. */
  users?: ReadonlyArray<OperativeRowOwnerAccount> | null
  /** 1.199.0: the company's email claims (`userEmails`) as email → users id, when read; the person's own are enough. */
  emailClaims?: CompanyEmailClaims | null
  listLoaded: boolean
}): QualificationRowPlan {
  const viewerMayCreate = input?.viewerLevel === 'admin' || input?.viewerLevel === 'manager'
  const none = (message: string): QualificationRowPlan => ({ decision: 'none', rowId: null, viewerMayCreate, message })
  const id = text(input?.person?.id)
  const emailClaims = input?.viewerLevel === 'operative' ? null : input?.emailClaims
  const own = input?.person ? operativeRowOfPerson({ person: input.person, operatives: input.operatives ?? [], users: input.users, emailClaims }) : null
  if (own?.row) return { decision: 'existing', rowId: own.row.id, viewerMayCreate, message: null }
  if (!id || !text(input?.person?.email)) return none(QUALIFICATION_ROW_NOT_LINKED_MESSAGE)
  if (!input.listLoaded) return { decision: 'wait', rowId: null, viewerMayCreate, message: OPERATIVE_ROWS_NOT_LOADED_MESSAGE }
  if (own?.colleaguesRow) return none(QUALIFICATION_ROW_OF_COLLEAGUE_MESSAGE)
  return { decision: 'create', rowId: id, viewerMayCreate, message: input.viewerLevel === 'operative' ? QUALIFICATION_ROW_ASK_ADMIN_MESSAGE : null }
}

/**
 * Pay as an `operatives` row stores it: the stored basis with its rate and 0 for the other, or 0 for both with none.
 * Both amounts are always there, because the iPhone reads a missing day rate as the hourly amount.
 */
export function operativeRowRateFields(input: { payBasis?: unknown; dayRate?: unknown; hourlyRate?: unknown }): Record<string, unknown> {
  const stored = readStoredRates(input)
  if (stored.payBasis === 'hourly' && stored.hourlyRate != null) return { payBasis: 'hourly', hourlyRate: stored.hourlyRate, dayRate: 0 }
  if (stored.payBasis === 'day' && stored.dayRate != null) return { payBasis: 'day', dayRate: stored.dayRate, hourlyRate: 0 }
  return { hourlyRate: 0, dayRate: 0 }
}

export type QualificationRowPerson = {
  id: string
  email: string
  firstName?: string | null
  surname?: string | null
  mobileNumber?: string | null
  payBasis?: unknown
  dayRate?: unknown
  hourlyRate?: unknown
  isActive?: boolean | null
  tradeTypePreset?: string | null
  tradeTypeCustom?: string | null
  createdAtMs?: number | null
  /** 1.179.0: the company the person's account names (id, path or reference). */
  homeOrganizationId?: unknown
}

/**
 * 1.179.0 §11: a person's account as a new entry of `organizationId` may take it. Of somebody whose own company is
 * another one, without its pay and its status, which are that company's; everybody else's as it is.
 */
export function accountForNewEntry<T extends { payBasis?: unknown; dayRate?: unknown; hourlyRate?: unknown; isActive?: unknown }>(
  person: T,
  company: { organizationId: unknown; homeOrganizationId: unknown }
): T {
  return ownCompanyIsAnother(company) ? { ...person, payBasis: undefined, dayRate: undefined, hourlyRate: undefined, isActive: undefined } : person
}

/**
 * The new `organizations/{orgId}/operatives/{users id}` when `qualificationRowPlan` says `create`: the person's own
 * details, with no skills. The qualifications and their two maps start empty and are filled by the save that makes the
 * row (`assignedQualificationWriteFields`). Pay is left out while `privatePay` is on (`sharedDocumentPayWrite`); while
 * it is off the security rules accept pay here from an admin, or from a manager with Operatives for somebody else.
 * 1.179.0: of a person whose own company is another one neither pay nor status is taken (`accountForNewEntry`): the
 * entry starts active and with no rate.
 */
export function qualificationRowCreateDocument(input: {
  person: QualificationRowPerson
  organizationId: string
  currencyCode?: string | null
  privatePay: boolean
  nowMs: number
}): CreateDocument | { ok: false; errors: Array<'missing_id' | 'missing_email' | 'missing_organization' | 'missing_now'> } {
  const organizationId = text(input?.organizationId)
  const person = input?.person && accountForNewEntry(input.person, { organizationId, homeOrganizationId: input.person.homeOrganizationId })
  const id = text(person?.id)
  const email = text(person?.email)
  const errors: Array<'missing_id' | 'missing_email' | 'missing_organization' | 'missing_now'> = []
  if (!id) errors.push('missing_id')
  if (!email) errors.push('missing_email')
  if (!organizationId) errors.push('missing_organization')
  if (!isMoment(input?.nowMs)) errors.push('missing_now')
  if (errors.length > 0) return { ok: false, errors }
  const firstName = text(person.firstName)
  const lastName = text(person.surname)
  const joinedMs = isMoment(person.createdAtMs) ? person.createdAtMs : input.nowMs
  return {
    ok: true,
    documentId: id,
    set: sharedDocumentPayWrite(
      {
        id,
        firstName,
        lastName,
        name: `${firstName} ${lastName}`.trim(),
        email,
        phone: text(person.mobileNumber),
        startDate: joinedMs,
        skills: [],
        qualifications: [],
        isActive: person.isActive !== false,
        currencySymbol: currencySymbol(input.currencyCode || DEFAULT_CURRENCY_CODE),
        notes: '',
        ...operativeRowRateFields(person),
        tradeTypePreset: text(person.tradeTypePreset),
        tradeTypeCustom: text(person.tradeTypeCustom),
        organizationId,
        createdAt: joinedMs,
        updatedAt: input.nowMs,
        qualificationExpiryDates: {},
        qualificationCertificateURLs: {},
      },
      { privatePay: input.privatePay }
    ),
    timestampFields: ['startDate', 'createdAt', 'updatedAt'],
    serverTimeFields: [],
    withWriteMetadata: false,
  }
}
