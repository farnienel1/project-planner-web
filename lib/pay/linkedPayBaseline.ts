import { isOfAnotherCompany } from './organizationPayUser'
import { withPayFieldsFrom } from './payEditorSwitchReload'
import { maySetPayOf } from '@/lib/staff/payRateRequired'
import type { User } from '@/types'

/**
 * The account behind an Operatives or Managers entry, as the save of its pay is compared (1.181.0, §8). For somebody
 * whose own company is another one the rate this company pays them is read again as Edit user reads it
 * (`payEditorStartingValues`), because the list may not hold it yet; anybody else is returned as they are, and nothing is
 * read.
 */
export async function linkedPayBaseline(
  linked: User,
  organizationId: string,
  getUser: (userId: string, options?: { payEditor?: boolean }) => Promise<User | null>
): Promise<User> {
  if (!isOfAnotherCompany(organizationId, linked)) return linked
  const here = await getUser(linked.id, { payEditor: true })
  if (!here) return linked
  return { ...withPayFieldsFrom(linked, here, ['payBasis', 'dayRate', 'hourlyRate']), ...(here.payRefused ? { payRefused: here.payRefused } : {}) }
}

/** The pay fields of an entry are locked: the account behind it is of another company, and `viewer` may not set its pay here. */
export function linkedPayLocked(viewer: User | null | undefined, organizationId: string | null | undefined, linked: User | null | undefined): boolean {
  if (!linked || !isOfAnotherCompany(organizationId, linked)) return false
  return !maySetPayOf(viewer, { id: linked.id, isOperative: true, otherCompanyPerson: true })
}

/**
 * That account with the pay typed on the entry, as it is saved. Only when the pay on the form was changed: an entry whose
 * own rate differs from the account's, or is empty, never changes the account by being opened and saved. An entry that is
 * linked to the account by this save (its email was changed) also gives its rate to an account that has none.
 * `payLocked` (`linkedPayLocked`): the entry's rate never reaches the account.
 */
export function linkedAccountToSave(
  baseline: User,
  rates: Pick<User, 'payBasis' | 'dayRate' | 'hourlyRate'>,
  save: { payChanged: boolean; emailBefore: string | null | undefined; payLocked?: boolean }
): User {
  if (save.payLocked) return baseline
  const email = (value: string | null | undefined) => (value || '').trim().toLowerCase()
  const firstRate = email(save.emailBefore) !== email(baseline.email) && !baseline.dayRate && !baseline.hourlyRate && Boolean(rates.dayRate || rates.hourlyRate)
  return save.payChanged || firstRate
    ? { ...baseline, payBasis: rates.payBasis, dayRate: rates.dayRate, hourlyRate: rates.hourlyRate }
    : baseline
}
