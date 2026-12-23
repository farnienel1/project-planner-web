/**
 * Which Generate answer the Weekly report shows. The reads take time, and the period can change before they end: an
 * answer, a stop or an error for a period that is no longer chosen is ignored.
 */

export type ReportRequests = {
  /** A new Generate: later than every one before it. The answer says whether it is still the one to show. */
  start: () => () => boolean
  /** The same for other work on the report now open, without starting a new Generate. */
  watch: () => () => boolean
  /** The period changed: nothing asked for before now is shown. */
  cancel: () => void
}

export function createReportRequests(): ReportRequests {
  let latest = 0
  const watch = () => {
    const mine = latest
    return () => mine === latest
  }
  return {
    start: () => {
      latest += 1
      return watch()
    },
    watch,
    cancel: () => {
      latest += 1
    },
  }
}

/** Loads a report and hands the answer to the screen only while it is still the one asked for. */
export async function runReportRequest<T extends { message: string | null }>(
  requests: ReportRequests,
  load: () => Promise<T>,
  show: {
    ready: (loaded: Extract<T, { message: null }>) => void
    /** Something could not be read (`reportReadsCheck`). */
    stopped: (message: string) => void
    failed: (error: unknown) => void
    settled: () => void
  }
): Promise<void> {
  const current = requests.start()
  try {
    const loaded = await load()
    if (!current()) return
    if (loaded.message !== null) show.stopped(loaded.message)
    else show.ready(loaded as Extract<T, { message: null }>)
  } catch (error) {
    if (current()) show.failed(error)
  } finally {
    if (current()) show.settled()
  }
}
