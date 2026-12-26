const FIRST_MS = 2_000
const LONGEST_MS = 60_000

/**
 * A listener that starts again after the server refused it or it failed: after 2 seconds, then after twice as long each
 * time, at most a minute, until the returned function is called. `heard` is called on every answer, so the next failure
 * waits 2 seconds again.
 */
export function keepListening(start: (heard: () => void, failed: () => void) => () => void): () => void {
  let stopped = false
  let delayMs = FIRST_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  let stop: () => void = () => undefined
  const attach = () => {
    stop = start(
      () => {
        delayMs = FIRST_MS
      },
      () => {
        if (stopped) return
        clearTimeout(timer)
        timer = setTimeout(attach, delayMs)
        delayMs = Math.min(delayMs * 2, LONGEST_MS)
      }
    )
  }
  attach()
  return () => {
    stopped = true
    clearTimeout(timer)
    stop()
  }
}
