/**
 * Rulebook 1.196.0 §5 (Android P465): what the Warnings page says while its scan has not finished.
 *
 * `WARNINGS_SCANNING_COPY` is the website's. The website keeps no saved list. The rest is for the phones, which keep the
 * last complete scan on the device: the iPhone's words and times (`WarningsWeakSignal`), moved unchanged. Plain data in
 * and out.
 */
import { offlineLastUpdatedLabel } from './offlinePolicy'

/** The website, while the scan runs and nothing was found yet. */
export const WARNINGS_SCANNING_COPY = {
  title: 'Scanning for warnings…',
  body: 'Keep this screen open until results appear.',
} as const

/** The phones, with no saved list to show: `loading` on opening the page, `refreshing` after a tap on Refresh. */
export const WARNINGS_LOADING_COPY = {
  loading: 'Loading warnings…',
  refreshing: 'Scanning for warnings…',
  body: 'Warnings appear once bookings, people, annual leave and settings have loaded.',
} as const

/** How long the first scan may wait for the server before the note says "Weak signal". */
export const WARNINGS_WEAK_SIGNAL_SECONDS = 10

/** After that wait the note is asked for again every this many seconds, until the scan is done. */
export const WARNINGS_WAIT_RECHECK_SECONDS = 1

export type WarningsWaitNote = { kind: 'none' | 'updating' | 'weakSignal'; text: string }

/**
 * The note on the phones' Warnings page until the first live scan is done.
 *
 * - `none`: offline (the page has its `offlineLastUpdatedLabel`), or a live scan is done. No text.
 * - `weakSignal`: `waitingForServer` (something the scan needs has not been answered by the server) for
 *   `WARNINGS_WEAK_SIGNAL_SECONDS` or longer. Never while a Refresh the person tapped is running.
 * - `updating`: anything else.
 *
 * `savedAt` is when the list on screen was saved; null when none is shown. A saved scan without a warning is never
 * shown as "No active warnings": the page waits as if nothing was saved. `updating` without a saved list has no text:
 * the page shows `WARNINGS_LOADING_COPY` alone.
 */
export function warningsWaitNote(input: {
  online: boolean
  liveScanDone: boolean
  waitingForServer: boolean
  waitedSeconds: number
  refreshing?: boolean | null
  savedAt?: unknown
  timeZone?: string | null
}): WarningsWaitNote {
  const refreshing = input.refreshing === true
  if (input.online !== true || (input.liveScanDone === true && !refreshing)) return { kind: 'none', text: '' }
  const saved = input.savedAt != null && input.savedAt !== ''
  const when = saved ? offlineLastUpdatedLabel(input.savedAt, input.timeZone) : null
  const withTime = (words: string) => (when ? `${words} ${when}` : words)
  if (!refreshing && input.waitingForServer === true && input.waitedSeconds >= WARNINGS_WEAK_SIGNAL_SECONDS) {
    return {
      kind: 'weakSignal',
      text: saved
        ? withTime('Weak signal — showing saved warnings.')
        : 'Weak signal — still loading. Warnings appear when the connection catches up.',
    }
  }
  return { kind: 'updating', text: saved ? withTime('Updating warnings…') : '' }
}
