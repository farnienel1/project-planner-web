/**
 * Owner 7 Dec (Weekly report crash): the Weekly report and its Payrun Snapshot are worked out while the page draws. A
 * throw there used to replace the whole page with the dashboard error screen. The screen now runs the build through
 * `guardedReportBuild` and shows the message below on the page; the error itself still goes to the owner's Errors page
 * (`reportClientError('caught', …)`). Nothing is hidden: no figures are shown from a report that failed to build.
 */
export const WEEKLY_REPORT_BUILD_FAILED_MESSAGE =
  'The report could not be worked out for this period. Nothing has been changed. Try another period, or reload the page.'
export const WEEKLY_REPORT_GENERATE_FAILED_MESSAGE =
  'The report could not be generated. Nothing has been changed. Check your connection and try again.'
export const WEEKLY_REPORT_PRINT_FAILED_MESSAGE = 'The report could not be printed. Try the PDF or Excel download instead.'

/** Runs `build`; a throw comes back as `error` (with `value` null) instead of escaping into the page. */
export function guardedReportBuild<T>(build: () => T): { value: T | null; error: unknown } {
  try {
    return { value: build(), error: null }
  } catch (error) {
    return { value: null, error: error ?? new Error('Report build failed') }
  }
}
