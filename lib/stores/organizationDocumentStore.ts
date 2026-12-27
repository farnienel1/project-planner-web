'use client'

/**
 * Live `organizations/{orgId}` document for the open company.
 *
 * Every settings panel and every money display reads this store, so a save on iOS or in another
 * browser tab appears without a reload. Panels keep their own unsaved draft and only replace it from
 * this store while the draft is clean.
 */
import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect } from 'react'
import { create } from 'zustand'
import { doc, onSnapshot, type DocumentData, type Unsubscribe } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { keepListening } from '@/lib/firebase/keepListening'
import { coalesceOrganizationName, organizationTimeZone, parseOrganizationName, resolveOrganizationCurrency } from '@/lib/canonical'
import { organizationIdsMatch, withSuperAdminHere } from '@/lib/orgMembership/webActiveOrg'
import { useAuthStore } from '@/lib/stores/authStore'
import { organizationAccessFields } from '@/lib/stripe/billing'
import type { Organization } from '@/types'
import { setActiveOrganizationTimeZone } from '@/lib/orgTime/activeOrganizationZone'
import { setActiveOrganizationIdentity } from '@/lib/staff/activeOrganizationIdentity'

type OrganizationDocumentState = {
  organizationId: string
  data: DocumentData | null
  loaded: boolean
  error: string | null
}

export const useOrganizationDocumentStore = create<OrganizationDocumentState>(() => ({
  organizationId: '',
  data: null,
  loaded: false,
  error: null,
}))

/**
 * The open company with the name, the logo, the subscription and the deletion of its document; the same object when none
 * of them changed. A blank name never replaces the one on screen (`coalesceOrganizationName`).
 */
export function withLiveDetailsOf(organization: Organization, data: Record<string, unknown>): Organization {
  const next = {
    name: coalesceOrganizationName(parseOrganizationName(data), organization.name),
    companyLogoURL: typeof data.companyLogoURL === 'string' && data.companyLogoURL ? data.companyLogoURL : undefined,
    ...organizationAccessFields(data),
  }
  const { name, companyLogoURL, billing } = organization
  const same = JSON.stringify(next) === JSON.stringify({ name, companyLogoURL, billing, deletion: organization.deletion ?? null })
  return same ? organization : { ...organization, ...next }
}

let unsubscribe: Unsubscribe | null = null
let listeningTo = ''
let listeners = 0

function startListening(organizationId: string) {
  if (listeningTo === organizationId && unsubscribe) return
  unsubscribe?.()
  unsubscribe = null
  listeningTo = organizationId
  useOrganizationDocumentStore.setState({ organizationId, data: null, loaded: false, error: null })
  if (!organizationId) return
  // A failed read is asked again, so the time zone, the currency and the subscription keep following the company.
  unsubscribe = keepListening((heard, failed) => onSnapshot(
    doc(getFirebaseDb(), 'organizations', organizationId),
    (snap) => {
      if (listeningTo !== organizationId) return
      // Asked again without a signal: this browser may answer "nothing here" for a company that is on screen.
      if (!snap.exists() && snap.metadata.fromCache && useOrganizationDocumentStore.getState().data) return
      heard()
      const data = snap.exists() ? snap.data() : null
      setActiveOrganizationTimeZone(organizationTimeZone(data && typeof data.countryCode === 'string' ? data.countryCode : null))
      // 1.28.0: a live creator change (Change Super Admin) reaches `rulebookPerson` too.
      const creatorUserId = data && typeof data.creatorUserId === 'string' ? data.creatorUserId : null
      setActiveOrganizationIdentity({ organizationId, creatorUserId })
      // 1.191.0: who is Super Admin here, asked again now the creator is known (or has changed).
      useAuthStore.setState((state) => {
        if (!state.user || !organizationIdsMatch(state.user.organizationId, organizationId)) return state
        const user = withSuperAdminHere(state.user, creatorUserId)
        return user === state.user ? state : { user }
      })
      // §19, §20: the lock of a lapsed or deleted company follows the live document, and so do the name and the logo in the
      // menu and on what is made here. This browser's own copy may be from
      // before the last renewal, so only the server's answer counts.
      if (data && !snap.metadata.fromCache) {
        useAuthStore.setState((state) => {
          if (!state.organization || !organizationIdsMatch(state.organization.id, organizationId)) return state
          const organization = withLiveDetailsOf(state.organization, data)
          return organization === state.organization ? state : { organization }
        })
      }
      useOrganizationDocumentStore.setState({
        organizationId,
        data,
        loaded: true,
        error: null,
      })
    },
    (error) => {
      if (listeningTo !== organizationId) return
      useOrganizationDocumentStore.setState({ loaded: true, error: plainErrorMessage(error, 'Could not load the organisation') })
      failed()
    }
  ))
}

/** Asks at once, instead of at the next try, for a document that never came (Retry on a page that needs it). */
export function retryOrganizationDocument(): void {
  const { data, error } = useOrganizationDocumentStore.getState()
  if (!listeningTo || data || !error) return
  unsubscribe?.()
  unsubscribe = null
  startListening(listeningTo)
}

function stopListening() {
  unsubscribe?.()
  unsubscribe = null
  listeningTo = ''
}

/** Subscribe while mounted. Several components share one listener. */
export function useOrganizationDocument(): OrganizationDocumentState {
  const organizationId = useAuthStore((state) => state.organization?.id || '')
  useEffect(() => {
    listeners += 1
    startListening(organizationId)
    return () => {
      listeners -= 1
      if (listeners <= 0) {
        listeners = 0
        stopListening()
      }
    }
  }, [organizationId])
  const state = useOrganizationDocumentStore()
  if (state.organizationId !== organizationId) {
    return { organizationId, data: null, loaded: false, error: null }
  }
  return state
}

/** The organisation currency code (live). */
export function useOrganizationCurrency(): string {
  const { data } = useOrganizationDocument()
  return resolveOrganizationCurrency(data)
}

/** The organisation business time zone (live). */
export function useOrganizationTimeZone(): string {
  const { data } = useOrganizationDocument()
  const country = data && typeof data.countryCode === 'string' ? data.countryCode : null
  return organizationTimeZone(country)
}

/** Non-hook read of the organisation business time zone (RULEBOOK §1) for code outside React. */
export function currentOrganizationTimeZone(): string {
  const data = useOrganizationDocumentStore.getState().data
  const country = data && typeof data.countryCode === 'string' ? data.countryCode : null
  return organizationTimeZone(country)
}

/** Non-hook read for code outside React (exports, PDFs). Falls back to the country default. */
export function currentOrganizationCurrency(): string {
  return resolveOrganizationCurrency(useOrganizationDocumentStore.getState().data)
}
