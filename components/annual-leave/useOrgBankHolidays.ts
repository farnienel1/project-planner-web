'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuthStore } from '@/lib/stores/authStore'
import { loadOrganizationDetails } from '@/lib/settings/organizationSettings'
import { useLiveOrganizationDetails } from '@/lib/settings/useLiveOrganizationDetails'
import {
  BANK_HOLIDAY_DEFAULT_REGION,
  BankHolidayYearsError,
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
 * (rulebook 1.35.0, the previous leave year too, for carry-over). `options.onlyYears`: these years and no others, for
 * the Weekly report, which another year's failed list must not stop. `loaded` is true once the region is known and the
 * holidays for exactly these years have been fetched (or the fetch failed) — a screen that counts leave waits for it.
 * `sentenceFor(start, end)`: the sentence under a calendar, counting those days only (the range may hold other years).
 */
export function useOrgBankHolidays(rangeStart: Date, rangeEnd: Date, options?: { years?: ReadonlyArray<number>; onlyYears?: ReadonlyArray<number> }) {
  const organizationId = useAuthStore((state) => state.organization?.id)
  const [readRegion, setRegion] = useState(BANK_HOLIDAY_DEFAULT_REGION)
  const [regionRead, setRegionResolved] = useState(false)
  const [regionReadFailed, setRegionFailed] = useState(false)
  // The live settings, so a region changed elsewhere counts here at once; what is read once stands in until then.
  const live = useLiveOrganizationDetails(organizationId)
  const region = live ? live.bankHolidayRegionId || live.countryCode || BANK_HOLIDAY_DEFAULT_REGION : readRegion
  const regionResolved = Boolean(live) || regionRead
  const regionFailed = !live && regionReadFailed
  const [holidays, setHolidays] = useState<BankHoliday[]>(NO_BANK_HOLIDAYS)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)

  const startMs = rangeStart.getTime()
  const endMs = rangeEnd.getTime()
  const extraYears = (options?.years ?? []).join(',')
  const onlyYears = (options?.onlyYears ?? []).join(',')
  const years = useMemo(() => {
    const listed = (list: string) => list.split(',').filter(Boolean).map(Number)
    const values = (
      onlyYears
        ? listed(onlyYears)
        : [new Date(startMs).getFullYear(), new Date(endMs).getFullYear(), new Date().getFullYear(), new Date().getFullYear() + 1, ...listed(extraYears)]
    ).filter((value) => Number.isFinite(value))
    return Array.from(new Set(values)).sort((a, b) => a - b)
  }, [startMs, endMs, extraYears, onlyYears])

  // Review of #551 (AGENTS rule 2): a new organisation starts from nothing — the default region, no holidays, not
  // loaded — until its own details and holidays load (render-time reset, not an effect). A company with no
  // `bankHolidayRegionId` / `countryCode` never keeps the previous company's region or dates.
  const [prevOrganizationId, setPrevOrganizationId] = useState(organizationId)
  if (prevOrganizationId !== organizationId) {
    setPrevOrganizationId(organizationId)
    setRegionResolved(false)
    setRegionFailed(false)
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
      .catch(() => {
        if (!cancelled) setRegionFailed(true)
      })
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
      .catch((error: unknown) => {
        // A failed fetch is known: loaded, with the years that did load (`failed` says so), so screens do not wait forever.
        if (!cancelled) {
          const loadedYears = error instanceof BankHolidayYearsError ? error.holidays : NO_BANK_HOLIDAYS
          setHolidays(loadedYears.length > 0 ? loadedYears : NO_BANK_HOLIDAYS)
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
  const failed = loaded && (regionFailed || failedKey === requestKey)

  const requestKeyRef = useRef(requestKey)
  useEffect(() => {
    requestKeyRef.current = requestKey
  }, [requestKey])
  /** Reads again what failed (the company's region, then its holidays). False when it failed again, or something else is asked for by now. */
  const retry = async (): Promise<boolean> => {
    try {
      let nextRegion = region
      if (regionFailed && organizationId) {
        const details = await loadOrganizationDetails(organizationId)
        nextRegion = details?.bankHolidayRegionId || details?.countryCode || region
      }
      const rows = await loadBankHolidays(nextRegion, years)
      if (requestKeyRef.current !== requestKey) return false
      setRegion(nextRegion)
      setRegionFailed(false)
      setHolidays(rows)
      setFailedKey(null)
      setLoadedKey(bankHolidayRequestKey(organizationId, nextRegion, years))
      return true
    } catch {
      return false
    }
  }

  return {
    region,
    loaded,
    /** True when the region or this request's fetch failed: `loaded`, but these are not all the company's bank holidays. */
    failed,
    retry,
    holidays: loaded ? holidays : NO_BANK_HOLIDAYS,
    sentenceFor: (start: Date, end: Date, period?: string) => bankHolidaySentence(region, countHolidaysInRange(holidays, start, end), period),
    nameOn: (day: Date) => holidayNameOn(holidays, day),
  }
}
