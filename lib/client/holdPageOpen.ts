/** A write the server never answers must not ask for ever: by then the save's own note says it is not confirmed. */
export const HOLD_PAGE_OPEN_MAX_MS = 2 * 60_000

const running = new Set<object>()

function ask(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = ''
}

/**
 * While `work` runs, the browser asks before the page is closed or reloaded: queued writes are kept in memory only, so
 * they would be lost. Unlike `useWarnBeforeUnload` it goes on when the screen that started them has already closed.
 */
export function holdPageOpen<T>(work: Promise<T>, maxMs = HOLD_PAGE_OPEN_MAX_MS): Promise<T> {
  if (typeof window === 'undefined') return work
  const hold = {}
  running.add(hold)
  window.addEventListener('beforeunload', ask)
  const release = () => {
    clearTimeout(timer)
    running.delete(hold)
    if (running.size === 0) window.removeEventListener('beforeunload', ask)
  }
  const timer = setTimeout(release, maxMs)
  void work.then(release, release)
  return work
}
