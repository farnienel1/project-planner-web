/**
 * When a list may say "none". An empty list before its first answer for the open company is still loading, so a screen
 * shows "Loading…" until then. A read that failed counts as answered: the store's error says so instead.
 */
import { useAuthStore } from '@/lib/stores/authStore'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useProjectStore } from '@/lib/stores/projectStore'

export function listAnswered(
  loadedOrgId: string | null | undefined,
  organizationId: string | null | undefined,
  error?: string | null
): boolean {
  return Boolean(organizationId) && (loadedOrgId === organizationId || Boolean(error))
}

/** Signed in without any company: no list will ever answer, and there is nothing to wait for. */
function useNoCompany(organizationId: string | null | undefined): boolean {
  return useAuthStore((state) => !organizationId && !state.loading && Boolean(state.user) && !state.user?.organizationId)
}

type JobStoreList = 'projects' | 'smallWorks' | 'clients'

/** Every one of these lists of the project store has answered for the open company. */
export function useJobListsAnswered(organizationId: string | null | undefined, ...lists: JobStoreList[]): boolean {
  const noCompany = useNoCompany(organizationId)
  const answered = useProjectStore((state) =>
    lists.every((list) =>
      listAnswered(
        { projects: state.projectsLoadedOrgId, smallWorks: state.smallWorksLoadedOrgId, clients: state.clientsLoadedOrgId }[list],
        organizationId,
        state.error
      )
    )
  )
  return noCompany || answered
}

/** Who a person is on the lists and what they are booked on: what decides which jobs a manager or operative sees. */
export function useJobAccessAnswered(organizationId: string | null | undefined): boolean {
  const noCompany = useNoCompany(organizationId)
  const roster = useOperativeStore(
    (state) =>
      listAnswered(state.operativesLoadedOrgId, organizationId, state.error) &&
      listAnswered(state.managersLoadedOrgId, organizationId, state.error)
  )
  const bookings = useBookingStore((state) => state.ready || Boolean(state.error))
  return noCompany || (roster && bookings)
}
