/**
 * Rulebook 1.134.0 (row 10, review of #576): Export sends ONE email per pay run, so one Export can make many requests to
 * `/api/timesheets/export-email`. The route's limit fits a large backlog, and a refusal for too many requests (429) is
 * waited out and tried once more (`timesheetExportEmailRetry`), because by then the sheets are already stamped exported.
 */

import { TIMESHEET_EXPORT_MAX_ATTACHMENT_BASE64_CHARS, timesheetExportEmailRetry } from '@/lib/canonical/timesheetExport'

/** Export emails allowed per address in `EXPORT_EMAIL_RATE_WINDOW_MS` (was 12; one Export may send one per pay run). */
export const EXPORT_EMAIL_RATE_LIMIT = 120
export const EXPORT_EMAIL_RATE_WINDOW_MS = 10 * 60 * 1000

/** The longest request body the route takes. */
export const EXPORT_EMAIL_MAX_BODY_BYTES = 8_000_000
/**
 * The PDFs one request carries (`timesheetExportEmailData`, `limits`). The hosting may refuse a request of about 6 MB before
 * the route sees it, and base64 is a third longer than the files, so 4 MB of PDFs is 5.4 MB as sent. Over it every PDF of
 * the run goes as a link and the email says so; when one of them has no link, nothing is sent and the message says so.
 */
export const EXPORT_EMAIL_ATTACH_LIMITS = {
  totalBytes: 4_000_000,
  fileBytes: Math.floor((TIMESHEET_EXPORT_MAX_ATTACHMENT_BASE64_CHARS * 3) / 4),
}

/**
 * Sends one export email request, and once more when `timesheetExportEmailRetry` says so. Returns the last response. The
 * route answers a server fault only after it asked the email service twice itself, so only its 429 is asked again here.
 */
export async function sendExportEmailWithRetry(
  send: () => Promise<Response>,
  options: { sleep?: (ms: number) => Promise<void>; now?: () => number } = {}
): Promise<Response> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const now = options.now ?? Date.now
  const first = await send()
  const { askAgain, waitMs } = timesheetExportEmailRetry({
    status: first.status,
    retryAfter: first.headers.get('Retry-After'),
    sends: first.status === 429 ? 1 : 2,
    nowMs: now(),
  })
  if (!askAgain) return first
  await sleep(waitMs)
  return send()
}
