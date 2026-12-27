import { format, startOfDay } from 'date-fns'
import {
  bankHolidayNagerCountry,
  DEFAULT_BANK_HOLIDAY_REGION_ID,
  bankHolidayRegionLabel,
  bankHolidaysForRegion,
  nagerHolidayMatchesRegion,
} from '@/lib/canonical'

export type BankHoliday = {
  date: string
  name: string
}

type NagerHoliday = {
  date?: string
  localName?: string
  name?: string
  countryCode?: string
  global?: boolean
  counties?: string[] | null
}

const rawCache = new Map<string, NagerHoliday[]>()

/**
 * The one empty list `useOrgBankHolidays` hands out while nothing is loaded (frozen, the same reference every render), so a
 * `useMemo` keyed on the holidays does not recompute on each render (review of #551).
 */
export const NO_BANK_HOLIDAYS: BankHoliday[] = Object.freeze([]) as unknown as BankHoliday[]

/**
 * Safety fix (review of #551): a bank-holiday request that has not answered within this time fails, so screens that wait
 * for the holidays show the day as a working day instead of waiting forever. The `/api/bank-holidays` proxy uses the
 * same limit for its call to Nager.Date.
 */
export const BANK_HOLIDAY_FETCH_TIMEOUT_MS = 10_000

/**
 * The region a company with no `bankHolidayRegionId` and no `countryCode` reads: England & Wales, named explicitly
 * (rulebook 1.121.5). Before 1.121.5 this was the bare 'GB', which read as England & Wales; a bare GB now means every
 * nation, so the default names England & Wales and such companies see no change.
 */
export const BANK_HOLIDAY_DEFAULT_REGION = DEFAULT_BANK_HOLIDAY_REGION_ID

/** One bank-holiday request: the organisation, its region and the calendar years (review of #551, item 2). */
export function bankHolidayRequestKey(organizationId: string | null | undefined, region: string, years: ReadonlyArray<number>): string {
  return `${String(organizationId ?? '').trim().toLowerCase()}|${region.trim().toUpperCase()}|${[...years].join(',')}`
}

/**
 * Whether `useOrgBankHolidays` may hand its holidays to a screen: the organisation's region is known (or there is no
 * organisation) and the request answered — with holidays, or with a known failure — is exactly this one.
 */
export function orgBankHolidaysLoaded(input: {
  organizationId: string | null | undefined
  regionResolved: boolean
  loadedKey: string | null
  requestKey: string
}): boolean {
  return (!input.organizationId || input.regionResolved) && input.loadedKey === input.requestKey
}

/** Same-origin proxy. The public Nager API does not send CORS headers, so the browser cannot call it directly. */
async function browserAuthHeaders(): Promise<Record<string, string>> {
  if (typeof window === 'undefined') return {}
  const { getClientAuthHeaders } = await import('@/lib/security/clientAuthHeaders')
  return getClientAuthHeaders()
}

/** The Nager country for a stored region value (rulebook 1.121.0 `bankHolidayNagerCountry`). */
export function nagerCountryCode(regionCode: string): string {
  return bankHolidayNagerCountry(regionCode)
}

/** Rulebook 1.121.0 `nagerHolidayMatchesRegion`: England & Wales share dates; a bare GB setting is every nation (1.121.5). */
export function holidayMatchesRegion(holiday: NagerHoliday, regionCode: string): boolean {
  return nagerHolidayMatchesRegion(holiday, regionCode)
}

export function holidayNameOn(holidays: BankHoliday[], day: Date): string | null {
  const key = format(startOfDay(day), 'yyyy-MM-dd')
  return holidays.find((holiday) => holiday.date === key)?.name ?? null
}

export function countHolidaysInRange(holidays: BankHoliday[], start: Date, end: Date): number {
  const from = format(startOfDay(start), 'yyyy-MM-dd')
  const to = format(startOfDay(end), 'yyyy-MM-dd')
  return holidays.filter((holiday) => holiday.date >= from && holiday.date <= to).length
}

/** `period`: what the count covers, as the sentence names it ("this leave year", or "2026" on the team's calendar). */
export function bankHolidaySentence(regionCode: string, count: number, period = 'this leave year'): string {
  const label = bankHolidayRegionLabel(regionCode)
  if (count <= 0) {
    return `Bank holidays: ${label}. Dates for ${period} are not loaded yet. The calendar still works, and bank holidays never come out of your allowance.`
  }
  return `Bank holidays: ${label}. ${count} ${count === 1 ? 'date' : 'dates'} loaded for ${period}. They never come out of your allowance and cannot be booked.`
}

/** A year's bank holidays did not load; `holidays` are those of the years that did. */
export class BankHolidayYearsError extends Error {
  constructor(message: string, readonly holidays: BankHoliday[]) {
    super(message)
    this.name = 'BankHolidayYearsError'
  }
}

/** The region's bank holidays in these years. Rejects with `BankHolidayYearsError` when any year did not load. */
export async function loadBankHolidays(
  regionCode: string,
  years: number[],
  options?: { timeoutMs?: number }
): Promise<BankHoliday[]> {
  const timeoutMs = options?.timeoutMs ?? BANK_HOLIDAY_FETCH_TIMEOUT_MS
  const region = regionCode.trim().toUpperCase() || BANK_HOLIDAY_DEFAULT_REGION
  const uniqueYears = Array.from(new Set(years.filter((year) => year >= 2000 && year <= 2100))).sort()
  const country = nagerCountryCode(region)
  const rows: NagerHoliday[] = []
  const answers = await Promise.allSettled(
    uniqueYears.map(async (year) => {
      const cacheKey = `${country}:${year}`
      let raw = rawCache.get(cacheKey)
      if (!raw) {
        const headers = await browserAuthHeaders()
        const response = await fetch(`/api/bank-holidays?year=${year}&country=${encodeURIComponent(country)}`, {
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!response.ok) throw new Error(`Bank holidays for ${year} did not load.`)
        const payload = (await response.json()) as NagerHoliday[]
        raw = payload.filter((row) => Boolean(row.date && (row.localName || row.name)))
        rawCache.set(cacheKey, raw)
      }
      rows.push(...raw)
    })
  )
  // Rulebook 1.121.0 `bankHolidaysForRegion`: the region's rule, one entry per day, sorted (iOS runs the same function).
  const holidays = bankHolidaysForRegion(rows, region).map((holiday) => ({ date: holiday.dayKey, name: holiday.name }))
  const failure = answers.find((answer): answer is PromiseRejectedResult => answer.status === 'rejected')
  if (failure) {
    throw new BankHolidayYearsError(failure.reason instanceof Error ? failure.reason.message : 'Bank holidays did not load.', holidays)
  }
  return holidays
}
