import { ownCompanyIsAnother } from '@/lib/canonical'
import { withPayFieldsFrom } from './payEditorSwitchReload'
import type { User } from '@/types'

/**
 * The account behind an Operatives or Managers entry, as the save of its pay is compared (1.181.0, §8). The roster shows
 * somebody whose own company is another one with that company's rate, so the same amount typed here looked unchanged and
 * was not saved. For them the rate is read as Edit user reads it (`payEditorStartingValues`); anybody else is returned
 * as they are, and nothing is read.
 */
export async function linkedPayBaseline(
  linked: User,
  organizationId: string,
  getUser: (userId: string, options?: { payEditor?: boolean }) => Promise<User | null>
): Promise<User> {
  if (!ownCompanyIsAnother({ organizationId, homeOrganizationId: linked.homeOrganizationId || linked.organizationId })) return linked
  const here = await getUser(linked.id, { payEditor: true })
  return here ? withPayFieldsFrom(linked, here, ['payBasis', 'dayRate', 'hourlyRate']) : linked
}

/**
 * That account with the pay typed on the entry, as it is saved. Only when the pay on the form was changed: an entry whose
 * own rate differs from the account's, or is empty, never changes the account by being opened and saved. An entry that is
 * linked to the account by this save (its email was changed) also gives its rate to an account that has none.
 */
export function linkedAccountToSave(
  baseline: User,
  rates: Pick<User, 'payBasis' | 'dayRate' | 'hourlyRate'>,
  save: { payChanged: boolean; emailBefore: string | null | undefined }
): User {
  const email = (value: string | null | undefined) => (value || '').trim().toLowerCase()
  const firstRate = email(save.emailBefore) !== email(baseline.email) && !baseline.dayRate && !baseline.hourlyRate && Boolean(rates.dayRate || rates.hourlyRate)
  return save.payChanged || firstRate
    ? { ...baseline, payBasis: rates.payBasis, dayRate: rates.dayRate, hourlyRate: rates.hourlyRate }
    : baseline
}
