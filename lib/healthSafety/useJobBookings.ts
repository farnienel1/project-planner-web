'use client'

import { useEffect, useMemo } from 'react'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'

/**
 * The job's bookings of all days, for who is booked on it (rulebook `ramsRecipientChoices`), or null until the server has
 * answered, so "nobody is booked" is never said while they load. They are read only once `open`.
 */
export function useJobBookings(organizationId: string | undefined, jobId: string, open: boolean) {
  const { bookings, coverage, loadBookings } = useBookingStore()
  const { managerSiteBookings, coverage: managerCoverage, loadManagerSiteBookings } = useManagerScheduleStore()
  const { operatives, managers, operativesLoadedOrgId, managersLoadedOrgId, loadOperatives, loadManagers } = useOperativeStore()

  useEffect(() => {
    if (!open || !organizationId) return
    void Promise.allSettled([
      loadBookings(organizationId, { fullHistory: true }),
      loadManagerSiteBookings(organizationId, { fullHistory: true }),
      loadOperatives(organizationId),
      loadManagers(organizationId),
    ])
  }, [open, organizationId, loadBookings, loadManagerSiteBookings, loadOperatives, loadManagers])

  const isWhole = (read: typeof coverage) => read?.organizationId === organizationId && read?.fullHistory === true
  const ready =
    Boolean(organizationId) &&
    isWhole(coverage) &&
    isWhole(managerCoverage) &&
    operativesLoadedOrgId === organizationId &&
    managersLoadedOrgId === organizationId
  return useMemo(
    () => (ready ? { operatives, managers, jobId, bookings, managerSiteBookings } : null),
    [ready, operatives, managers, jobId, bookings, managerSiteBookings]
  )
}
