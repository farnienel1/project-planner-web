import { withTimeout } from '@/lib/client/withTimeout'

/** How long the variation sheet waits for its save: it holds its fields and its Cancel until then (as a deadline does). */
export const VARIATION_SAVE_LIMIT_MS = 20_000
export const VARIATION_SAVE_TIMEOUT_MESSAGE =
  'The variation may not be saved yet. Check your connection and press Save again. It is never added twice.'

/** The save goes on; the sheet can be used again. A second press keeps what the first one saved after all. */
export function variationSaveInTime<T>(save: Promise<T>, ms: number = VARIATION_SAVE_LIMIT_MS): Promise<T> {
  return withTimeout(save, ms, VARIATION_SAVE_TIMEOUT_MESSAGE)
}
