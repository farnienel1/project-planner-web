'use client'

/**
 * Rulebook §11, §14: ONE listener on the open company's `memberDetails`, laid over the people list and the signed-in
 * person (`withDetailsHere`), as `memberLineManagersLive` does for line managers. Only people whose own company is another
 * one change. A refused read leaves their details out and says so (`detailsHere: 'failed'`), and is asked again.
 */
import { useSyncExternalStore } from 'react'
import { collection, onSnapshot, type Unsubscribe } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { MEMBER_DETAILS_COLLECTION } from '@/lib/canonical/memberDetails'
import { holdDetailsHere, withDetailsHere } from '@/lib/staff/memberDetailsHere'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import type { User } from '@/types'

let organizationId = ''
let installed = false
let unsubscribe: Unsubscribe | null = null
/** A refused or failed listener is started again after 2 seconds, then after twice as long each time, at most a minute. */
const RETRY_FIRST_MS = 2_000
const RETRY_MAX_MS = 60_000
let retryDelayMs = RETRY_FIRST_MS
let retryTimer: ReturnType<typeof setTimeout> | undefined
/** Bumped on every answer, for `useMemberDetailsVersion`. */
let version = 0
const subscribers = new Set<() => void>()

function overlaid(users: User[], org: string): User[] {
  let changed = false
  const next = users.map((user) => {
    const row = withDetailsHere(user, org)
    if (row !== user) changed = true
    return row
  })
  return changed ? next : users
}

function applyToRoster() {
  const state = useOrgUserStore.getState()
  const users = state.rosterLoadedOrgId ? overlaid(state.users, state.rosterLoadedOrgId) : state.users
  const rosterDocuments = state.rosterDocumentsOrgId ? overlaid(state.rosterDocuments, state.rosterDocumentsOrgId) : state.rosterDocuments
  if (users !== state.users || rosterDocuments !== state.rosterDocuments) useOrgUserStore.setState({ users, rosterDocuments })
}

function applyToSignedInUser() {
  const { user, organization } = useAuthStore.getState()
  const next = user && organization?.id ? withDetailsHere(user, organization.id) : user
  if (next !== user) useAuthStore.setState({ user: next })
}

function answered() {
  applyToRoster()
  applyToSignedInUser()
  version += 1
  for (const subscriber of subscribers) subscriber()
}

function listen(next: string) {
  if (next === organizationId && unsubscribe) return
  unsubscribe?.()
  unsubscribe = null
  clearTimeout(retryTimer)
  retryDelayMs = RETRY_FIRST_MS
  organizationId = next
  holdDetailsHere(next, 'loading')
  answered()
  if (next) start(next)
}

function start(next: string) {
  let read = false
  unsubscribe = onSnapshot(
    collection(getFirebaseDb(), 'organizations', next, MEMBER_DETAILS_COLLECTION),
    // Told apart: this browser's own copy, which can hold one record only, and the server's answer.
    { includeMetadataChanges: true },
    (snap) => {
      if (organizationId !== next || (!read && snap.metadata.fromCache)) return
      if (read && snap.docChanges().length === 0) return
      read = true
      retryDelayMs = RETRY_FIRST_MS
      holdDetailsHere(next, 'loaded', new Map(snap.docs.map((row) => [row.id.toLowerCase(), row.data() as Record<string, unknown>])))
      answered()
    },
    (error) => {
      console.warn('[memberDetails] listener failed', error instanceof Error ? error.message : 'unknown')
      if (organizationId !== next) return
      holdDetailsHere(next, 'failed')
      answered()
      retryTimer = setTimeout(() => start(next), retryDelayMs)
      retryDelayMs = Math.min(retryDelayMs * 2, RETRY_MAX_MS)
    }
  )
}

/** Starts the open company's listener. Idempotent; called by the dashboard layout. */
export function installMemberDetails(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  useAuthStore.subscribe((state) => {
    const org = state.user ? state.organization?.id || '' : ''
    if (org !== organizationId) listen(org)
    else applyToSignedInUser()
  })
  useOrgUserStore.subscribe(() => applyToRoster())
  const initial = useAuthStore.getState()
  listen(initial.user ? initial.organization?.id || '' : '')
}

function subscribe(listener: () => void) {
  subscribers.add(listener)
  return () => {
    subscribers.delete(listener)
  }
}

/** React: changes with every answer, for a page that keeps its own copy of a person and lays the details over again. */
export function useMemberDetailsVersion(): number {
  return useSyncExternalStore(subscribe, () => version, () => 0)
}
