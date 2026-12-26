/**
 * Rulebook §11, §14 (`organizationDetailsPerson`; owner decision 26 Dec): the mobile number, photo, trade, employment
 * start, annual leave settings and Timesheets switch of somebody whose own company is another one are the open company's,
 * from `organizations/{orgId}/memberDetails/{uid}`. This module holds the open company's records as last heard
 * (`memberDetailsLive`) and lays them over a web person. Everybody else is returned as they are, the same object.
 * No store is imported here, so the people list and the sign-in code can call it.
 */
import { doc, getDoc } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { MEMBER_DETAILS_COLLECTION, detailsKeptHere, organizationDetailsPerson, type MemberDetailsRead } from '@/lib/canonical/memberDetails'
import { parseUserDocument } from '@/lib/canonical/peopleDocuments'
import type { User } from '@/types'

type Data = Record<string, unknown>
/** What a read of one record said: `record` null when there is none. */
export type DetailsAnswer = { read: MemberDetailsRead; record: Data | null }
type Held = { organizationId: string; read: MemberDetailsRead; records: ReadonlyMap<string, Data> }

const nothing: Held = { organizationId: '', read: 'loading', records: new Map() }
let held: Held = nothing

/** The records of one company as heard now, by lower-case users id; those of another company go. */
export function holdDetailsHere(organizationId: string, read: MemberDetailsRead, records: ReadonlyMap<string, Data> = new Map()): void {
  held = { organizationId, read, records }
}

function heldAnswer(organizationId: string, userId: string): DetailsAnswer {
  if (held.organizationId !== organizationId) return { read: 'loading', record: null }
  return { read: held.read, record: held.records.get(userId.toLowerCase()) ?? null }
}

/** Reads one record now. A refused or failed read is `failed`. Never throws. */
export async function readDetailsHere(organizationId: string, userId: string): Promise<DetailsAnswer> {
  try {
    const snap = await getDoc(doc(getFirebaseDb(), 'organizations', organizationId, MEMBER_DETAILS_COLLECTION, userId))
    return { read: 'loaded', record: snap.exists() ? (snap.data() as Data) : null }
  } catch {
    return { read: 'failed', record: null }
  }
}

const same = (a: unknown, b: unknown) => a === b || (a instanceof Date && b instanceof Date && a.getTime() === b.getTime())

/**
 * `user` with the open company's details. What the company has not set is left out (`undefined`): the leave figures then
 * come from its own `annualLeaveDefaults`. Timesheets not set follows the employment type here, so call it after the pay
 * and level here are on the person; calling it again changes nothing. `detailsHere` says whether the record was read;
 * until it is, none of the details is there. Without `answer` it is what was last heard.
 */
export function withDetailsHere(user: User, organizationId: string | null | undefined, answer?: DetailsAnswer): User {
  const homeOrganizationId = user.homeOrganizationId || user.organizationId
  if (!organizationId || !detailsKeptHere({ organizationId, homeOrganizationId })) return user
  const { read, record } = answer ?? heldAnswer(organizationId, user.id)
  const person = organizationDetailsPerson({
    organizationId,
    person: { organizationId: homeOrganizationId, operativeMode: user.permissions?.operativeMode === true, employmentType: user.employmentType },
    record,
    read,
  })
  const here = parseUserDocument(user.id, person as Data)
  if (!here) return user
  const loaded = read === 'loaded'
  const details: Partial<User> = {
    detailsHere: read,
    mobileNumber: here.mobileNumber ?? undefined,
    profilePhotoURL: here.profilePhotoURL ?? undefined,
    profilePhotoUpdatedAt: here.profilePhotoUpdatedAtMs != null ? new Date(here.profilePhotoUpdatedAtMs) : undefined,
    tradeTypePreset: here.tradeTypePreset ?? undefined,
    tradeTypeCustom: here.tradeTypeCustom ?? undefined,
    employmentStartDate: here.employmentStartDayKey ?? undefined,
    annualLeaveEnabled: loaded ? here.annualLeaveEnabled : undefined,
    annualLeaveDaysPerYear: here.annualLeaveStored.daysPerYear ?? undefined,
    annualLeaveYearStartMonth: here.annualLeaveStored.startMonth ?? undefined,
    annualLeaveYearEndMonth: here.annualLeaveStored.endMonth ?? undefined,
    annualLeaveCarriesOver: here.annualLeaveStored.carriesOver ?? undefined,
    annualLeaveYearAllowance: here.annualLeaveYearAllowance ?? undefined,
    annualLeaveYearAllowanceKey: here.annualLeaveYearAllowanceKey ?? undefined,
    timesheetsEnabled: loaded ? here.timesheetsEnabled : undefined,
  }
  const row = user as unknown as Data
  return Object.entries(details).every(([key, value]) => same(row[key], value)) ? user : { ...user, ...details }
}
