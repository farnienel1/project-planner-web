/**
 * Rulebook 1.134.0 (row 10, review of #576): Export sends ONE email per pay run, so one Export can make many requests to
 * `/api/timesheets/export-email`. The route's limit fits a large backlog, and a refusal for too many requests (429) is
 * waited out (its Retry-After) and tried once more, because by then the sheets are already stamped exported.
 */

/** Export emails allowed per address in `EXPORT_EMAIL_RATE_WINDOW_MS` (was 12; one Export may send one per pay run). */
export const EXPORT_EMAIL_RATE_LIMIT = 120
export const EXPORT_EMAIL_RATE_WINDOW_MS = 10 * 60 * 1000

/** The longest a refused email waits before its one retry; a longer Retry-After is reported as not sent. */
export const EXPORT_EMAIL_RETRY_MAX_WAIT_MS = 120_000
/** Used when a 429 carries no usable Retry-After. */
export const EXPORT_EMAIL_RETRY_DEFAULT_WAIT_MS = 5_000

/** Milliseconds to wait from a Retry-After header (seconds, or an HTTP date); null when unreadable. */
export function retryAfterMs(header: string | null | undefined, nowMs: number): number | null {
  const text = (header ?? '').trim()
  if (!text) return null
  if (/^\d+(\.\d+)?$/.test(text)) return Math.max(0, Math.round(Number(text) * 1000))
  const at = Date.parse(text)
  if (Number.isNaN(at)) return null
  return Math.max(0, at - nowMs)
}

/**
 * Sends one export email request; on a 429 waits for its Retry-After (at most `EXPORT_EMAIL_RETRY_MAX_WAIT_MS`) and
 * sends it once more. Returns the last response. Other answers and errors are returned or thrown as they are.
 */
export async function sendExportEmailWithRetry(
  send: () => Promise<Response>,
  options: { sleep?: (ms: number) => Promise<void>; now?: () => number } = {}
): Promise<Response> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const now = options.now ?? Date.now
  const first = await send()
  if (first.status !== 429) return first
  const wait = retryAfterMs(first.headers.get('Retry-After'), now()) ?? EXPORT_EMAIL_RETRY_DEFAULT_WAIT_MS
  if (wait > EXPORT_EMAIL_RETRY_MAX_WAIT_MS) return first
  await sleep(wait)
  return send()
}
