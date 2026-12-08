'use client'

import { useEffect, useMemo, useState } from 'react'
import { useAuthStore } from '@/lib/stores/authStore'
import { loadOrganizationDetails } from '@/lib/settings/organizationSettings'
import {
  BANK_HOLIDAY_DEFAULT_REGION,
  NO_BANK_HOLIDAYS,
  bankHolidayRequestKey,
  orgBankHolidaysLoaded,
  bankHolidaySentence,
  countHolidaysInRange,
  holidayNameOn,
  loadBankHolidays,
  type BankHoliday,
} from '@/lib/annualLeave/bankHolidays'

/**
 * The organisation region's bank holidays for the calendar years of `rangeStart`–`rangeEnd`, this year and next.
 * `options.years` adds more calendar years: a leave balance passes `annualLeaveBankHolidayRange(...).years`
 * (rulebook 1.35.0, the previous leave year too, for carry-over). `loaded` is true once the region is known and the
 * holidays for exactly these years have been fetched (or the fetch failed) — a screen that counts leave waits for it.
 */
export function useOrgBankHolidays(rangeStart: Date, rangeEnd: Date, options?: { years?: ReadonlyArray<number> }) {
  const organizationId = useAuthStore((state) => state.organization?.id)
  const [region, setRegion] = useState(BANK_HOLIDAY_DEFAULT_REGION)
  const [regionResolved, setRegionResolved] = useState(false)
  const [holidays, setHolidays] = useState<BankHoliday[]>(NO_BANK_HOLIDAYS)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)

  const startMs = rangeStart.getTime()
  const endMs = rangeEnd.getTime()
  const extraYears = (options?.years ?? []).join(',')
  const years = useMemo(() => {
    const values = [
      new Date(startMs).getFullYear(),
      new Date(endMs).getFullYear(),
      new Date().getFullYear(),
      new Date().getFullYear() + 1,
      ...extraYears.split(',').filter(Boolean).map(Number),
    ].filter((value) => Number.isFinite(value))
    return Array.from(new Set(values)).sort((a, b) => a - b)
  }, [startMs, endMs, extraYears])

  // Review of #551 (AGENTS rule 2): a new organisation starts from nothing — the default region, no holidays, not
  // loaded — until its own details and holidays load (render-time reset, not an effect). A company with no
  // `bankHolidayRegionId` / `countryCode` never keeps the previous company's region or dates.
  const [prevOrganizationId, setPrevOrganizationId] = useState(organizationId)
  if (prevOrganizationId !== organizationId) {
    setPrevOrganizationId(organizationId)
    setRegionResolved(false)
    setRegion(BANK_HOLIDAY_DEFAULT_REGION)
    setHolidays(NO_BANK_HOLIDAYS)
    setLoadedKey(null)
    setFailedKey(null)
  }

  useEffect(() => {
    if (!organizationId) return
    let cancelled = false
    loadOrganizationDetails(organizationId)
      .then((details) => {
        if (cancelled) return
        const region = details?.bankHolidayRegionId || details?.countryCode
        if (region) setRegion(region)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRegionResolved(true)
      })
    return () => {
      cancelled = true
    }
  }, [organizationId])

  // The organisation is part of the key, so a switch between two companies with the same region still waits for a fresh
  // load instead of reading the previous answer as loaded.
  const requestKey = bankHolidayRequestKey(organizationId, region, years)
  useEffect(() => {
    let cancelled = false
    const key = bankHolidayRequestKey(organizationId, region, years)
    loadBankHolidays(region, years)
      .then((rows) => {
        if (!cancelled) {
          setHolidays(rows)
          setFailedKey(null)
        }
      })
      .catch(() => {
        // A failed fetch is known: loaded, with no holidays (`failed` says so), so screens do not wait forever.
        if (!cancelled) {
          setHolidays(NO_BANK_HOLIDAYS)
          setFailedKey(key)
        }
      })
      .finally(() => {
        if (!cancelled) setLoadedKey(key)
      })
    return () => {
      cancelled = true
    }
  }, [organizationId, region, years])

  const loaded = orgBankHolidaysLoaded({ organizationId, regionResolved, loadedKey, requestKey })
  const failed = loaded && failedKey === requestKey

  const yearCount = countHolidaysInRange(holidays, rangeStart, rangeEnd)
  return {
    region,
    loaded,
    /** True when this request's fetch failed: `loaded` with no holidays (screens then count every day as a working day). */
    failed,
    holidays: loaded ? holidays : NO_BANK_HOLIDAYS,
    sentence: bankHolidaySentence(region, yearCount),
    nameOn: (day: Date) => holidayNameOn(holidays, day),
  }
}
