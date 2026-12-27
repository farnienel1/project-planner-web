import { normalizeCompanyCountryCode } from '@/lib/canonical'
import { formatSiteAddress, isMappableSiteAddress } from '@/lib/maps/siteAddress'
import { buildGeocodeCandidates } from '@/lib/maps/geocodingCandidates'
import { geocodeWithGoogleClient, reverseGeocodeWithGoogleClient } from '@/lib/maps/googleGeocoderClient'
import { getClientGoogleMapsApiKey } from '@/lib/maps/googleMapsKey'
import { getClientAuthHeaders } from '@/lib/security/clientAuthHeaders'

async function geocodeApiFetch(input: string, init?: RequestInit): Promise<Response> {
  const authHeaders = await getClientAuthHeaders()
  return fetch(input, {
    ...init,
    headers: {
      ...authHeaders,
      ...(init?.headers || {}),
    },
  })
}

const CACHE_KEY = 'pp.geocode.cache.v3'
const MIN_INTERVAL_MS = 100

export type GeoPoint = { latitude: number; longitude: number }
/** The service that looks an address up gave no answer (no signal, too busy), so nothing is known about the address. */
type NoAnswer = 'noAnswer'

export type ReverseGeocodeResult = {
  displayName: string
  addressLine1: string
  addressLine2?: string
  townCity: string
  postcode: string
}

let lastRequestAt = 0
let queue: Promise<void> = Promise.resolve()

function readCache(): Record<string, GeoPoint> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(CACHE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, GeoPoint>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeCache(cache: Record<string, GeoPoint>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch {
    // Ignore quota errors.
  }
}

function normalizeAddress(address: string): string {
  return address.trim().toLowerCase()
}

/** What an answer is remembered under in this browser: one address can stand in two countries. */
function cacheKeyFor(address: string, country: string): string {
  const key = normalizeAddress(address)
  return key && country !== 'GB' ? `${country}|${key}` : key
}

function scheduleGeocode<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = Math.max(0, MIN_INTERVAL_MS - (Date.now() - lastRequestAt))
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    lastRequestAt = Date.now()
    return task()
  })
  queue = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

async function fetchCoordinateFromApi(query: string, country: string): Promise<GeoPoint | null> {
  try {
    const abroad = country === 'GB' ? '' : `&country=${encodeURIComponent(country)}`
    const response = await geocodeApiFetch(`/api/geocode?q=${encodeURIComponent(query)}${abroad}`)
    if (!response.ok) return null
    const data = (await response.json()) as { latitude?: number; longitude?: number }
    if (data.latitude == null || data.longitude == null) return null
    if (!Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)) return null
    return { latitude: data.latitude, longitude: data.longitude }
  } catch {
    return null
  }
}

async function fetchSiteCoordinateFromApi(input: {
  addressLine1?: string
  addressLine2?: string
  townCity?: string
  postcode?: string
  siteName?: string
  siteAddress?: string
}, country: string): Promise<GeoPoint | NoAnswer | null> {
  try {
    const response = await geocodeApiFetch('/api/geocode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(country === 'GB' ? { site: input } : { site: input, country }),
    })
    // 404 is its "not found".
    if (!response.ok) return response.status === 404 ? null : 'noAnswer'
    const data = (await response.json()) as { latitude?: number; longitude?: number }
    if (data.latitude == null || data.longitude == null) return null
    if (!Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)) return null
    return { latitude: data.latitude, longitude: data.longitude }
  } catch {
    return 'noAnswer'
  }
}

async function geocodeWithClientFallback(input: {
  addressLine1?: string
  addressLine2?: string
  townCity?: string
  postcode?: string
  siteName?: string
  siteAddress?: string
}, country: string): Promise<GeoPoint | null> {
  if (!getClientGoogleMapsApiKey()) return null

  const candidates = buildGeocodeCandidates(input, country)
  for (const candidate of candidates) {
    const coords = await geocodeWithGoogleClient(candidate, country)
    if (coords) return coords
  }

  return null
}

async function resolveSiteCoordinateInternal(input: {
  addressLine1?: string
  addressLine2?: string
  townCity?: string
  postcode?: string
  siteName?: string
  siteAddress?: string
}, country: string): Promise<GeoPoint | NoAnswer | null> {
  const fromApi = await fetchSiteCoordinateFromApi(input, country)
  if (fromApi && fromApi !== 'noAnswer') return fromApi
  return (await geocodeWithClientFallback(input, country)) ?? fromApi
}

async function resolveQueryCoordinateInternal(query: string, country: string): Promise<GeoPoint | null> {
  const fromApi = await fetchCoordinateFromApi(query, country)
  if (fromApi) return fromApi
  return geocodeWithGoogleClient(query, country)
}

/** `countryCode`: the country the address is in, two letters; the UK without one. */
export async function geocodeAddress(address: string, countryCode = 'GB'): Promise<GeoPoint | null> {
  const trimmed = address.trim()
  if (!trimmed) return null

  const country = normalizeCompanyCountryCode(countryCode) || 'GB'
  const key = cacheKeyFor(trimmed, country)
  const cache = readCache()
  if (cache[key]) return cache[key]

  const coords = await scheduleGeocode(() => resolveQueryCoordinateInternal(trimmed, country))
  if (!coords) return null

  cache[key] = coords
  writeCache(cache)
  return coords
}

/** A job's address, looked up in the company's own country (`countryCode`); the UK without one. */
export async function geocodeSiteProject(input: {
  addressLine1?: string
  addressLine2?: string
  townCity?: string
  postcode?: string
  siteName?: string
  siteAddress?: string
}, countryCode?: string | null): Promise<GeoPoint | null> {
  const found = await lookUpSite(input, countryCode)
  return found === 'noAnswer' ? null : found
}

async function lookUpSite(input: {
  addressLine1?: string
  addressLine2?: string
  townCity?: string
  postcode?: string
  siteName?: string
  siteAddress?: string
}, countryCode?: string | null): Promise<GeoPoint | NoAnswer | null> {
  const country = normalizeCompanyCountryCode(countryCode) || 'GB'
  const full = formatSiteAddress(input)
  if (!isMappableSiteAddress(full) && !isMappableSiteAddress(input.siteAddress || '')) {
    return null
  }

  const cache = readCache()
  const cacheKey = cacheKeyFor(full || input.siteAddress || '', country)
  if (cacheKey && cache[cacheKey]) return cache[cacheKey]

  const coords = await scheduleGeocode(() => resolveSiteCoordinateInternal(input, country))
  if (!coords || coords === 'noAnswer') return coords

  if (cacheKey) {
    cache[cacheKey] = coords
    writeCache(cache)
  }

  return coords
}

/** As `geocodeSiteProject`, and tells an address that is not known (null) from a look-up without an answer. */
export async function resolveSiteCoordinate(
  input: {
    addressLine1?: string
    addressLine2?: string
    townCity?: string
    postcode?: string
    siteName?: string
    siteAddress?: string
  },
  stored?: GeoPoint | null,
  countryCode?: string | null
): Promise<GeoPoint | NoAnswer | null> {
  if (stored) return stored
  return lookUpSite(input, countryCode)
}

export async function reverseGeocode(latitude: number, longitude: number): Promise<ReverseGeocodeResult | null> {
  try {
    const params = new URLSearchParams({
      lat: String(latitude),
      lon: String(longitude),
    })

    const response = await scheduleGeocode(() => geocodeApiFetch(`/api/geocode?${params.toString()}`))
    if (response.ok) {
      return (await response.json()) as ReverseGeocodeResult
    }
  } catch {
    // Fall through to client Google geocoder.
  }

  return reverseGeocodeWithGoogleClient(latitude, longitude)
}

export function cacheGeocodeResult(address: string, point: GeoPoint, countryCode?: string | null): void {
  const key = cacheKeyFor(address, normalizeCompanyCountryCode(countryCode) || 'GB')
  if (!key) return
  const cache = readCache()
  cache[key] = point
  writeCache(cache)
}
