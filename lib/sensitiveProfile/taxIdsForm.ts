import type { SensitiveProfile } from '@/lib/canonical'

/** In place of the VAT and UTR fields when the stored numbers could not be read (My Profile, Edit user). */
export const TAX_IDS_NOT_LOADED_MESSAGE = 'Billing details could not be loaded. Try again later.'

/** What a page holds of a person's stored tax ids. No document stored is an answer: `ready`, both numbers blank. */
export type TaxIdsRead = { state: 'loading' | 'failed'; saved: null } | { state: 'ready'; saved: SensitiveProfile }

export const TAX_IDS_LOADING: TaxIdsRead = { state: 'loading', saved: null }

export async function readTaxIds(load: () => Promise<SensitiveProfile>): Promise<TaxIdsRead> {
  try {
    return { state: 'ready', saved: await load() }
  } catch {
    return { state: 'failed', saved: null }
  }
}

/**
 * What Edit user's save sends: only the number that was typed (null = not touched, '' = remove), so the other one stays
 * as it is stored when the save is made. Null, so nothing is written, when neither was touched or the stored ones could
 * not be read.
 */
export function taxIdsToSave(
  read: TaxIdsRead,
  typed: { utrNumber: string | null; vatNumber: string | null }
): { utrNumber?: string; vatNumber?: string } | null {
  if (read.state !== 'ready' || (typed.utrNumber === null && typed.vatNumber === null)) return null
  return {
    ...(typed.utrNumber === null ? {} : { utrNumber: typed.utrNumber }),
    ...(typed.vatNumber === null ? {} : { vatNumber: typed.vatNumber }),
  }
}
