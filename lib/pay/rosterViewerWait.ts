/**
 * Pay strip (review #342 item 4): the roster can load before the signed-in person is known, and the pay-profile read
 * needs them (`refreshPayProfiles` returns without reading). This waits, once per organisation, for a signed-in person
 * and then reloads the roster so the overlay runs. Until then the pay gate stays `loading` — never `ready` on a
 * stripped roster.
 */
type ViewerStore = {
  getState: () => { user: unknown }
  subscribe: (listener: (state: { user: unknown }) => void) => () => void
}

const waiting = new Set<string>()

export function rerunWhenViewerArrives(input: {
  organizationId: string
  authStore: ViewerStore
  /** Whether the roster of this organisation is still the one listed (a company switch cancels the re-run). */
  stillListed: () => boolean
  reload: () => void
}): void {
  const { organizationId, authStore } = input
  if (!organizationId || authStore.getState().user || waiting.has(organizationId)) return
  waiting.add(organizationId)
  const stop = authStore.subscribe((state) => {
    if (!state.user) return
    stop()
    waiting.delete(organizationId)
    if (input.stillListed()) input.reload()
  })
}

let following = false

/**
 * Calls `changed` whenever the signed-in person changes, once for the whole browser tab: their level in the open company
 * can answer after the people list, and an admin here reads everybody's pay (`refreshPayProfilesForViewer`). Calls `left`
 * instead when they signed out, or somebody else is signed in now.
 */
export function followViewer(authStore: ViewerStore, changed: () => void, left: () => void): void {
  if (following) return
  following = true
  const idOf = (user: unknown) => (user as { id?: unknown } | null)?.id
  let viewer = authStore.getState().user
  authStore.subscribe((state) => {
    if (state.user === viewer) return
    const before = viewer
    viewer = state.user
    if (before && idOf(before) !== idOf(viewer)) left()
    else if (viewer) changed()
  })
}

/** Tests only. */
export function resetViewerWaitsForTests(): void {
  waiting.clear()
}
