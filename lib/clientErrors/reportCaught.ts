/** An error that was shown to the person in plain words still goes to the error reports. Loaded only then; never throws. */
export function reportCaught(error: unknown): void {
  void import('./reportClientError')
    .then(({ reportClientError }) => reportClientError('caught', error))
    .catch(() => undefined)
}
