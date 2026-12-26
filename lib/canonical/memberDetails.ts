/**
 * A person's details in a company that is not their own (rulebook §11, §14; owner decision 26 Dec: "Other than their
 * email every single item for that user is specific to the organisation").
 *
 * `users/{uid}` belongs to the person's OWN company. Any other company they are in keeps what it says about them on its
 * own record, `organizations/{orgId}/memberDetails/{uid}`: mobile number, photo, trade, employment start, annual leave and
 * the Timesheets switch, under the names those have on the account. Their name, line manager, pay, level, permissions and
 * status there were already the company's own (`memberNames`, `memberLineManagers`, `payProfiles`, `orgMemberships`).
 *   - `detailsKeptHere`: the one decision, record or account. In their own company, and for an account that names no
 *     company, everything is the account's, read and written, as before.
 *   - `organizationDetailsPerson`: the person as this company sees them. Never a value of the account of somebody whose own
 *     company is another one, also not while the record is on its way or could not be read (`memberDetailText` says so).
 *     What the record does not hold is not set here: the leave figures are then this company's `annualLeaveDefaults`, and
 *     Timesheets follows the employment type here (`defaultTimesheetsEnabled`), as for an account that stores none.
 *   - `memberDetailsFromInvitation`: what an admin typed about them when they were invited, to be looked over and saved.
 *   - `memberDetailsWrites`: what a save of `users/{uid}` writes, split in the account's part and the record's.
 * An app that does not know the record goes on showing and writing the account, and never touches the record. Pure.
 */
import { ownCompanyIsAnother } from './orgLineManagers'
import { USER_DOCUMENT_KEYS, type DocumentWriteFields } from './peopleDocuments'

export const MEMBER_DETAILS_COLLECTION = 'memberDetails' as const

type Row = Record<string, unknown>
const FIELD_KINDS = {
  mobileNumber: 'text',
  profilePhotoURL: 'text',
  profilePhotoUpdatedAt: 'time',
  tradeTypePreset: 'text',
  tradeTypeCustom: 'text',
  employmentStartDate: 'text',
  annualLeaveEnabled: 'flag',
  annualLeaveDaysPerYear: 'number',
  annualLeaveYearStartMonth: 'number',
  annualLeaveYearEndMonth: 'number',
  annualLeaveCarriesOver: 'flag',
  annualLeaveYearAllowance: 'number',
  annualLeaveYearAllowanceKey: 'text',
  timesheetsEnabled: 'flag',
} as const

export type MemberDetailField = keyof typeof FIELD_KINDS

/** Every field of a record, beside `updatedAt` / `updatedBy` / `updatedFrom`. */
export const MEMBER_DETAIL_FIELDS = Object.keys(FIELD_KINDS) as MemberDetailField[]

/** The ones the person writes on their own record; the others are the company's admins' alone. */
export const MEMBER_DETAIL_OWN_FIELDS: readonly MemberDetailField[] = ['mobileNumber', 'profilePhotoURL', 'profilePhotoUpdatedAt']

const METADATA = ['updatedAt', 'updatedBy', 'updatedFrom']

/** Each name a detail has on the account, older ones too, by its name on the record. */
const FIELD_OF = new Map<string, MemberDetailField>([
  ...MEMBER_DETAIL_FIELDS.map((field) => [field, field] as const),
  ...USER_DOCUMENT_KEYS.mobileNumber.map((name) => [name, 'mobileNumber'] as const),
  ...USER_DOCUMENT_KEYS.profilePhotoURL.map((name) => [name, 'profilePhotoURL'] as const),
])

/** `loading`: not answered yet. `failed`: refused or not reached. `loaded`: read, also when there is no record. */
export type MemberDetailsRead = 'loading' | 'loaded' | 'failed'

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** `organizations/{orgId}/memberDetails/{uid}`; null when either id is blank or holds a slash. */
export function memberDetailsPath(organizationId: unknown, userId: unknown): string | null {
  const [org, uid] = [text(organizationId), text(userId)]
  return !org || !uid || org.includes('/') || uid.includes('/') ? null : `organizations/${org}/${MEMBER_DETAILS_COLLECTION}/${uid}`
}

/**
 * Whether the open company keeps this person's details on its own record: only of somebody whose own company
 * (`homeOrganizationId`, the one their account names) is another one (`ownCompanyIsAnother`).
 */
export function detailsKeptHere(input: { organizationId: unknown; homeOrganizationId: unknown }): boolean {
  return ownCompanyIsAnother(input)
}

/** What a record holds: the known fields in their own type, nothing else. {} without a record. */
export function parseMemberDetails(data: unknown): Partial<Record<MemberDetailField, unknown>> {
  const row = data && typeof data === 'object' && !Array.isArray(data) ? (data as Row) : {}
  const out: Partial<Record<MemberDetailField, unknown>> = {}
  for (const field of MEMBER_DETAIL_FIELDS) {
    const value = row[field]
    const kind = FIELD_KINDS[field]
    if (kind === 'text' ? text(value) : kind === 'number' ? Number.isFinite(value) : kind === 'flag' ? typeof value === 'boolean' : value != null)
      out[field] = kind === 'text' ? text(value) : value
  }
  return out
}

/**
 * The person as `organizationId` sees them: a `users/{uid}` document (or a person with its field names) in, the same out,
 * to be read as any account is (`parseUserDocument`). When the details are not kept here the very same object. Otherwise
 * without a single detail of the account, and with those of `record` once it is `loaded`. `homeOrganizationId` overrides
 * the person's `organizationId`, for a session person whose `organizationId` is the open company.
 */
export function organizationDetailsPerson<T extends object>(input: {
  organizationId: unknown
  person: T
  homeOrganizationId?: unknown
  /** The data of `organizations/{organizationId}/memberDetails/{uid}`, of no other company; null when there is none. */
  record?: unknown
  read: MemberDetailsRead
}): T {
  const person = input.person as Row
  const homeOrganizationId = input.homeOrganizationId === undefined ? person.organizationId : input.homeOrganizationId
  if (!detailsKeptHere({ organizationId: input.organizationId, homeOrganizationId })) return input.person
  const out: Row = {}
  for (const [key, value] of Object.entries(person)) if (!FIELD_OF.has(key)) out[key] = value
  return (input.read === 'loaded' ? Object.assign(out, parseMemberDetails(input.record)) : out) as T
}

/** What a page shows for one detail of somebody whose details are kept here: the value, or why there is none. */
export function memberDetailText(value: unknown, read: MemberDetailsRead): string {
  if (read === 'loading') return '…'
  if (read !== 'loaded') return 'Not loaded'
  return typeof value === 'number' ? String(value) : text(value) || 'Not set'
}

/** Shown where the details of somebody kept here are needed and could not be read; nothing of them can be changed then. */
export const MEMBER_DETAILS_NOT_LOADED_MESSAGE = "This person's details here could not be loaded. Check your connection and try again."

/** Shown on Edit user while what `memberDetailsFromInvitation` filled in is not saved. */
export const MEMBER_DETAILS_FROM_INVITATION_MESSAGE = 'The details typed when this person was invited are filled in below. Check them and save to keep them for this company.'

/**
 * Whether unused leave goes into the next leave year (`carriesOver` of `annualLeaveBalance`): what is stored. Nothing
 * stored: this company's `annualLeaveDefaults.carriesOver` for somebody whose details are kept here, as with the days and
 * the months; off for anybody else, as before.
 */
export function memberLeaveCarriesOver(input: { keptHere: boolean; stored: unknown; companyDefault: unknown }): boolean {
  if (typeof input.stored === 'boolean') return input.stored
  return input.keptHere && input.companyDefault === true
}

/**
 * What this company's invitation says of the details of somebody kept here, for an admin to look over and save: as long
 * as no admin has set a detail on `record`. What the person wrote there themselves stays theirs. {} for the invitation of
 * another company. Nothing is written by itself.
 */
export function memberDetailsFromInvitation(input: { organizationId: unknown; invitation: unknown; record?: unknown }): Partial<Record<MemberDetailField, unknown>> {
  const invitation = (input.invitation && typeof input.invitation === 'object' ? input.invitation : {}) as Row
  const organizationId = text(input.organizationId).toLowerCase()
  const held = parseMemberDetails(input.record)
  const setByAdmin = Object.keys(held).some((field) => !MEMBER_DETAIL_OWN_FIELDS.includes(field as MemberDetailField))
  if (!organizationId || text(invitation.organizationId).toLowerCase() !== organizationId || setByAdmin) return {}
  return { ...parseMemberDetails(invitation), ...held }
}

type PartialWrite = DocumentWriteFields & { serverTimeFields: string[] }

export type MemberDetailsWrites = {
  /** What is left for `users/{uid}`; with nothing in it that document is not written, its metadata neither. */
  account: PartialWrite
  /** A merge into the record (it is made when there is none); null when no detail changes here. */
  record: (PartialWrite & { path: string }) | null
  /** Details this writer may not change here: the save is refused, nothing of it is written. */
  refused: MemberDetailField[]
}

/**
 * What a partial update of `users/{uid}` writes when it is made in `organizationId`. When the details are not kept here it
 * comes back as it was given. Otherwise every detail in it goes on this company's record and none on the account.
 * An admin of the open company may write each, the person themselves `MEMBER_DETAIL_OWN_FIELDS`, nobody else any.
 * `homeOrganizationId` is the company the account names, read now.
 */
export function memberDetailsWrites(input: {
  organizationId: unknown
  homeOrganizationId: unknown
  userId: unknown
  set?: Row | null
  remove?: ReadonlyArray<string> | null
  serverTimeFields?: ReadonlyArray<string> | null
  writer: { userId: unknown; isAdmin?: boolean | null; platform?: unknown }
}): MemberDetailsWrites {
  const account: PartialWrite = { set: { ...input.set }, remove: [...(input.remove ?? [])], serverTimeFields: [...(input.serverTimeFields ?? [])] }
  if (!detailsKeptHere(input)) return { account, record: null, refused: [] }
  const path = memberDetailsPath(input.organizationId, input.userId)
  const writer = text(input.writer?.userId)
  const mine = writer !== '' && writer === text(input.userId)
  const allowed = (field: MemberDetailField) => path != null && (input.writer?.isAdmin === true || (mine && MEMBER_DETAIL_OWN_FIELDS.includes(field)))

  const set: Row = {}
  for (const [key, value] of Object.entries(account.set)) {
    const field = FIELD_OF.get(key)
    if (!field) continue
    delete account.set[key]
    // The account's own name for it wins over an older one.
    if (key === field || !(field in set)) set[field] = value
  }
  const taken = (keys: string[]) => {
    const fields = keys.flatMap((key) => FIELD_OF.get(key) ?? [])
    return [...new Set(fields)].filter((field) => !(field in set))
  }
  const remove = taken(account.remove)
  const times = taken(account.serverTimeFields)
  account.remove = account.remove.filter((key) => !FIELD_OF.has(key))
  account.serverTimeFields = account.serverTimeFields.filter((key) => !FIELD_OF.has(key))
  const left = [...Object.keys(account.set), ...account.remove, ...account.serverTimeFields]
  if (left.every((key) => METADATA.includes(key))) Object.assign(account, { set: {}, remove: [], serverTimeFields: [] })

  const changed = [...(Object.keys(set) as MemberDetailField[]), ...remove, ...times]
  const refused = changed.filter((field) => !allowed(field))
  if (changed.length === 0 || refused.length > 0 || !path) return { account, record: null, refused }
  if (writer) set.updatedBy = writer
  const platform = text(input.writer.platform)
  if (platform === 'web' || platform === 'ios' || platform === 'android') set.updatedFrom = platform
  return { account, record: { path, set, remove, serverTimeFields: [...times, 'updatedAt'] }, refused: [] }
}
