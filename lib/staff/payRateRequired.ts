/**
 * Rulebook 1.14.0 §8, §11: a self-employed person must have a pay rate. The rule is the canonical
 * `payRateRequiredError` / `organizationUsersMissingPayRate`; this file only maps web `User` rows onto its inputs and resolves
 * who may set pay (`canChangePersonPay`) from the signed-in user.
 */
import { canChangePersonPay, homeCompanyEditRefusal, organizationUsersMissingPayRate, payRateRequiredError } from '@/lib/canonical'
import { cachedPayProfileFor, readsPersonPayProfile } from '@/lib/pay/payProfileOverlay'
import type { User } from '@/types'

/** Whether `saver` may set the pay of the subject (`canChangePersonPay`). A new person (Add User) has no id yet. */
export function maySetPayOf(
  saver: User | null | undefined,
  subject: { id?: string | null; isOperative: boolean }
): boolean {
  if (!saver?.id) return false
  const operativeMode = Boolean(saver.permissions?.operativeMode)
  return canChangePersonPay(
    {
      userId: saver.id,
      isAdmin: Boolean(saver.isSuperAdmin || saver.permissions?.adminAccess || (saver.role === 'admin' && !operativeMode)),
      isManager: Boolean(saver.permissions?.manager || saver.role === 'manager'),
      hasOperativesAccess: Boolean(saver.permissions?.operatives),
      isOperativeMode: operativeMode,
    },
    { userId: subject.id ?? '', isOperative: subject.isOperative }
  )
}

/**
 * Where the rate of somebody of another company is changed, when it is not in the open one ("Change this in Sam's own
 * company.", `homeCompanyEditRefusal`); null when it is changed here. A page with this sentence shows no rate.
 */
export function payChangedElsewhereText(
  user: Pick<User, 'firstName' | 'organizationId' | 'homeOrganizationId'>,
  organizationId: string | null | undefined
): string | null {
  return homeCompanyEditRefusal({
    organizationId: organizationId ?? '',
    homeOrganizationId: organizationId ? user.homeOrganizationId || user.organizationId : null,
    changedFields: ['payBasis', 'dayRate', 'hourlyRate'],
    firstName: user.firstName,
    privatePay: readsPersonPayProfile(organizationId),
  })
}

/** `payRateRequiredError` on a web profile as it will be saved. */
export function userPayRateRequiredError(
  user: Pick<User, 'employmentType' | 'payBasis' | 'dayRate' | 'hourlyRate'>,
  visitor?: Parameters<typeof payRateRequiredError>[1]
): string | null {
  return payRateRequiredError(
    {
      employmentType: user.employmentType,
      payBasis: user.payBasis,
      dayRate: user.dayRate,
      hourlyRate: user.hourlyRate,
    },
    visitor
  )
}

/**
 * `organizationUsersMissingPayRate` over the web roster: the admins' amber clean-up list on Manage Users. 1.184.0: with
 * the open company, somebody's rate at another company is none here.
 */
export function usersWithoutPayRate(users: ReadonlyArray<User>, organizationId = ''): User[] {
  const rows = users.filter((user) => user && user.id)
  const ids = new Set(
    organizationUsersMissingPayRate({
      organizationId,
      privatePay: readsPersonPayProfile(organizationId),
      roster: rows.map((user) => ({
        id: user.id,
        organizationId: user.organizationId,
        homeOrganizationId: user.homeOrganizationId,
        email: user.email,
        isActive: user.isActive,
        formerUserIds: user.formerUserIds ?? [],
        employmentType: user.employmentType,
        payBasis: user.payBasis,
        dayRate: user.dayRate,
        hourlyRate: user.hourlyRate,
        firstName: user.firstName,
        surname: user.surname,
      })),
      payProfiles: rows.map((user) => cachedPayProfileFor(organizationId, user)),
    })
  )
  return rows.filter((user) => ids.has(user.id))
}
