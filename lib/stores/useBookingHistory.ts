'use client'

import { useEffect } from 'react'
import type { BookingCoverage } from '@/lib/firebase/orgCollectionMerge'
import { dayKey } from '@/lib/ios-parity/londonTime'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'

/**
 * A screen showing a day or week before the launch download (an earlier week on My Schedule,
 * a past day on Daily Overview) asks the booking listeners to start from that day.
 * "Show past" lists every earlier booking, so it asks for full history.
 * Canonical `bookingLoadStart` decides whether that moves the start earlier; it never moves later.
 *
 * Answers whether a past `from` is still on its way: a booking form then calls nobody free yet. Never after a failed read.
 */
export function useBookingHistoryFrom(
  organizationId: string | null | undefined,
  from: Date | null | undefined,
  options?: { fullHistory?: boolean }
): boolean {
  const fromDayKey = from && !Number.isNaN(from.getTime()) ? dayKey(from) : ''
  const fullHistory = options?.fullHistory === true
  useEffect(() => {
    if (!organizationId || (!fromDayKey && !fullHistory)) return
    const request = fullHistory ? { fullHistory: true } : { fromDayKey }
    void useBookingStore.getState().loadBookings(organizationId, request)
    void useManagerScheduleStore.getState().loadManagerSiteBookings(organizationId, request)
  }, [organizationId, fromDayKey, fullHistory])
  const labour = useBookingStore((state) => bookingHistoryWaits(state, organizationId, fromDayKey))
  const manager = useManagerScheduleStore((state) => bookingHistoryWaits(state, organizationId, fromDayKey))
  return (labour || manager) && fromDayKey < dayKey(new Date())
}

/** A booking list that does not hold every booking from that day on yet, and has not failed. */
export function bookingHistoryWaits(
  list: { coverage: BookingCoverage | null; error: string | null },
  organizationId: string | null | undefined,
  fromDayKey: string
): boolean {
  if (!organizationId || !fromDayKey || list.error) return false
  const held = list.coverage?.organizationId === organizationId ? list.coverage : null
  return !held || !(held.fullHistory || (held.fromDayKey && held.fromDayKey <= fromDayKey))
}
