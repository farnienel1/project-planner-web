/**
 * The overtime rate the Daily Overview booking sheet shows when the stored one changes while the sheet is open: somebody
 * else's new rate, unless a rate was chosen here. Every save sends the rate on screen (`overtimeMultiplierMoveFields`,
 * §25), so a sheet that went on showing the old rate would put it back. `seen` is the stored rate the field was last
 * filled from.
 */
export function rateOnScreen(input: { shown: number | null; seen: number | null; now: number | null }): number | null {
  return input.shown === input.seen ? input.now : input.shown
}
