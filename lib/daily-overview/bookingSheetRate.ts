/**
 * The overtime rate the Daily Overview booking sheet shows when the stored one changes while the sheet is open: the new
 * stored rate, unless one was picked in the sheet. Every save sends the rate on screen (`overtimeMultiplierMoveFields`,
 * §25), so a sheet that went on showing the old rate would put it back.
 */
export function rateOnScreen(input: { shown: number | null; picked: boolean; now: number | null }): number | null {
  return input.picked ? input.shown : input.now
}
