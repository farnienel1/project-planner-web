/**
 * Edit user holds a person twice: `form`, what the page shows and the admin types on, and `stored`, the last copy that was
 * read or saved, which Save is compared with. An action with a save of its own (Deactivate, Reactivate, Make admin) saves
 * `stored` and changes both: what was typed, or filled in from the invitation, is no part of it and waits for Save.
 */
import type { User } from '@/types'

export type EditUserCopies = { form: User; stored: User }

/** `change` on both copies. */
export function onBothCopies(copies: EditUserCopies, change: (user: User) => User): EditUserCopies {
  return { form: change(copies.form), stored: change(copies.stored) }
}

/** What an Operatives entry holds of the person (`linkedRosterRowProfileFields`); fields on one line go together. */
const ENTRY_FIELDS: ReadonlyArray<ReadonlyArray<keyof User>> = [
  ['firstName'],
  ['surname'],
  ['email'],
  ['mobileNumber'],
  ['tradeTypePreset', 'tradeTypeCustom'],
  ['isActive'],
  ['payBasis', 'dayRate', 'hourlyRate'],
]

/**
 * The person whose Operatives entry follows a save on Edit user: of `page` what differs from the copy it was opened with, of
 * the rest what is stored `now`. The page's copy may be older than what a colleague saved, and the entry had that already.
 */
export function savedOverStored(page: User, opened: User, now: User): User {
  const next = { ...page } as Record<string, unknown>
  const differs = (field: keyof User) => (page[field] ?? '') !== (opened[field] ?? '')
  for (const fields of ENTRY_FIELDS) if (!fields.some(differs)) for (const field of fields) next[field] = now[field]
  return next as unknown as User
}

/**
 * Of the details filled in from the invitation and not saved yet (`invitationDetailsHere`), those still on the form as they
 * were filled in. The note shows while there are any.
 */
export function untouchedFromInvitation(filledIn: Partial<User> | null, form: User): Partial<User> {
  const onForm = form as unknown as Record<string, unknown>
  return Object.fromEntries(Object.entries(filledIn ?? {}).filter(([field, value]) => onForm[field] === value)) as Partial<User>
}
