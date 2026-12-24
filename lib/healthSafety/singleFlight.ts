/**
 * One run at a time per key: a second call while the first is still running gets the first call's promise and does
 * not run again. Used by "Send to further operatives" so a double click never writes the added people's
 * `toolbox_talk_issued` twice (rulebook 1.111.0).
 */
export function keyedSingleFlight<T>() {
  const running = new Map<string, Promise<T>>()
  return function run(key: string, task: () => Promise<T>): Promise<T> {
    const existing = running.get(key)
    if (existing) return existing
    const promise = (async () => {
      try {
        return await task()
      } finally {
        running.delete(key)
      }
    })()
    running.set(key, promise)
    return promise
  }
}
