/**
 * One run at a time per key: a second call while the first is still running gets the first call's promise and does
 * not run again. Used by "Send to further operatives" so a double click never writes the added people's
 * `toolbox_talk_issued` twice (rulebook 1.111.0).
 */
export function keyedSingleFlight() {
  const running = new Map<string, Promise<void>>()
  return function run(key: string, task: () => Promise<void>): Promise<void> {
    const existing = running.get(key)
    if (existing) return existing
    const promise = (async () => {
      try {
        await task()
      } finally {
        running.delete(key)
      }
    })()
    running.set(key, promise)
    return promise
  }
}
