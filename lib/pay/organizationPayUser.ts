import { employmentTypeNotChosen, organizationPayPerson, ownCompanyIsAnother, parseUserDocument, type PayProfileDocument } from '@/lib/canonical'
import type { User } from '@/types'

type Employment = NonNullable<User['accountEmployment']>

/** The company a person's account names. The signed-in person's `organizationId` is the open one while they visit. */
export const homeOf = (user: Pick<User, 'organizationId' | 'homeOrganizationId'>): string => user.homeOrganizationId || user.organizationId

export function isOfAnotherCompany(organizationId: string | null | undefined, user: Pick<User, 'organizationId' | 'homeOrganizationId'>): boolean {
  return ownCompanyIsAnother({ organizationId, homeOrganizationId: homeOf(user) })
}

/** Whether a page shows "Not set" for the person's employment type here (rulebook §8 `employmentTypeNotChosen`). */
export function typeNotChosen(organizationId: string | null | undefined, user: Pick<User, 'organizationId' | 'homeOrganizationId' | 'employmentType'>): boolean {
  return employmentTypeNotChosen({ organizationId, homeOrganizationId: homeOf(user), employmentType: user.employmentType })
}

/**
 * A person parsed from `record`, whose type is left out when nobody has chosen one here: the reader gives a missing type
 * as self-employed. Every calculation reads the missing one the same way.
 */
export function withTypeAsStored(organizationId: string | null | undefined, user: User, record: Record<string, unknown>): User {
  return typeNotChosen(organizationId, { ...user, employmentType: record.employmentType as string | undefined }) ? { ...user, employmentType: undefined } : user
}

/** The employment type on somebody's account, for the leave balance of a person of another company (`accountEmployment`). */
export function employmentOf(user: Pick<User, keyof Employment> | null | undefined): Employment {
  return {
    employmentType: user?.employmentType,
    employmentTypeTransitionFrom: user?.employmentTypeTransitionFrom,
    employmentTypeEffectiveAt: user?.employmentTypeEffectiveAt,
  }
}

/**
 * A web person with the pay the open company gives them (rulebook §7, §8 `organizationPayPerson`): the pay on the account
 * of somebody whose own company is another one is left out and this company's pay profile laid over. Anybody else is
 * returned as they are.
 */
export function organizationPayUser(organizationId: string | null | undefined, user: User, payProfile: PayProfileDocument | null): User {
  if (!organizationId || !isOfAnotherCompany(organizationId, user)) return user
  const record = organizationPayPerson({ organizationId, person: { ...user, organizationId: homeOf(user) }, payProfile })
  const pay = parseUserDocument(user.id, record)
  const here: User = {
    ...user,
    payBasis: pay?.payBasis ?? undefined,
    dayRate: pay?.dayRate ?? undefined,
    hourlyRate: pay?.hourlyRate ?? undefined,
    employmentType: pay?.employmentType,
    employmentTypeTransitionFrom: pay?.employmentTypeTransitionFrom ?? undefined,
    employmentTypeEffectiveAt: pay?.employmentTypeEffectiveAtMs != null ? new Date(pay.employmentTypeEffectiveAtMs) : undefined,
    accountEmployment: user.accountEmployment ?? employmentOf(user),
  }
  return withTypeAsStored(organizationId, here, record)
}
