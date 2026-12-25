import { ownCompanyIsAnother } from '@/lib/canonical'
import { withPayFieldsFrom } from './payEditorSwitchReload'
import { readsPersonPayProfile } from './payProfileOverlay'
import type { User } from '@/types'

/**
 * The account behind an Operatives or Managers entry, as the save of its pay is compared (1.181.0, §8). The roster shows
 * somebody whose own company is another one with that company's rate, so the same amount typed here looked unchanged and
 * was not saved. For them the rate is read as Edit user reads it (`payEditorStartingValues`); anybody else is returned
 * as they are, and nothing is read. With private pay off the rate cannot be changed here at all, so nothing is read then
 * either: a rate missing here would count as one this save gives the account, and the save would be refused.
 */
export async function linkedPayBaseline(
  linked: User,
  organizationId: string,
  getUser: (userId: string, options?: { payEditor?: boolean }) => Promise<User | null>
): Promise<User> {
  if (!readsPersonPayProfile(organizationId)) return linked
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

/**
 * The person as the roster holds them after a save on Edit user (1.184.0). Edit user leaves another company's rate out;
 * the roster keeps the pay it had unless this save changed it, so no timesheet on screen is priced again by a save about
 * something else.
 */
export function savedUserForRoster(saved: User, opened: User | null, listed: User | undefined, organizationId: string | null | undefined): User {
  if (!opened || !listed || !ownCompanyIsAnother({ organizationId, homeOrganizationId: opened.homeOrganizationId || opened.organizationId })) return saved
  const fields = ['payBasis', 'dayRate', 'hourlyRate'] as const
  return fields.some((field) => (saved[field] ?? null) !== (opened[field] ?? null)) ? saved : withPayFieldsFrom(saved, listed, [...fields])
}
