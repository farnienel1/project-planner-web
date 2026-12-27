import { withTimeout } from '@/lib/client/withTimeout'

/** How long the variation sheet waits for its save: it holds its fields and its Cancel until then (as a deadline does). */
export const VARIATION_SAVE_LIMIT_MS = 20_000
export const VARIATION_SAVE_TIMEOUT_MESSAGE =
  'The variation may not be saved yet. Check your connection and press Save again. It is never added twice.'
export const VARIATION_EDIT_TIMEOUT_MESSAGE =
  'The changes may not be saved yet. Check your connection and press Save again.'

/** Asked by a save just before it writes: throws once nobody waits for it any more. */
export type StillWanted = () => void

/**
 * Gives the sheet back when the answer does not come in time. The request itself cannot be taken back, but the database
 * client tries it again on its own, and its old words would then lie over a newer save: from here on it writes nothing
 * (`stillWanted`, asked inside the transaction). One already on its way is kept by a second press of a new variation
 * (`createVariation` knows the id).
 */
export function variationSaveInTime<T>(
  save: (stillWanted: StillWanted) => Promise<T>,
  message: string = VARIATION_SAVE_TIMEOUT_MESSAGE,
  ms: number = VARIATION_SAVE_LIMIT_MS
): Promise<T> {
  let over = false
  const stillWanted = () => {
    if (over) throw new Error(message)
  }
  return withTimeout(save(stillWanted), ms, message).finally(() => {
    over = true
  })
}
