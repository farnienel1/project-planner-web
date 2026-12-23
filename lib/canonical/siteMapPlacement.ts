/**
 * Rulebook §21: where a job sits on the site map, whether it is on the map on a day, and the words for a job that
 * could not be placed (P28; moved from web `lib/maps/siteMapPlacement.ts` unchanged, with plain objects in place of a
 * Map and a Set). Display only: nothing here is written to Firestore. A stored pin always wins; otherwise an address
 * that is itself "lat, lng" text is the pin; otherwise the job's UK postcode, looked up by the app on postcodes.io
 * (only the postcode is sent, never a name or the rest of the address) and passed back in. A job with no postcode, or
 * one postcodes.io does not know, is not placed: it is listed for a pin set by hand. The request itself and where the
 * answers are remembered stay in each app.
 */

import {
  extractUkPostcode,
  formatSiteAddress,
  formatUkPostcode,
  isMappableSiteAddress,
  resolveStoredCoordinates,
} from './jobLocation'
import { jobWorkStatus, worksTab, type WorksListJob } from './worksLists'

export type SiteMapPoint = { latitude: number; longitude: number }

export type SiteMapPlacementSite = {
  latitude?: number | null
  longitude?: number | null
  addressLine1?: string | null
  addressLine2?: string | null
  townCity?: string | null
  postcode?: string | null
  siteAddress?: string | null
  usesMapPinForLocation?: boolean | null
}

/** How a job got (or did not get) its place on the map. */
export type SiteMapPlacement =
  | { kind: 'stored'; coordinates: SiteMapPoint }
  | { kind: 'addressCoordinates'; coordinates: SiteMapPoint }
  | { kind: 'postcode'; coordinates: SiteMapPoint; postcode: string }
  | { kind: 'pending'; postcode: string }
  | { kind: 'postcodeNotFound'; postcode: string }
  /** The lookup could not be reached (network): not placed for now, never remembered as unknown. */
  | { kind: 'lookupFailed'; postcode: string }
  | { kind: 'noPostcode' }
  | { kind: 'noAddress' }

/** Placements that are not on the map and are listed for a manual pin. */
export function siteMapPlacementUnplaced(placement: SiteMapPlacement): boolean {
  return (
    placement.kind === 'postcodeNotFound' ||
    placement.kind === 'lookupFailed' ||
    placement.kind === 'noPostcode' ||
    placement.kind === 'noAddress'
  )
}

const COORDINATE_TEXT = /^\s*\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?\s*$/

/** An address typed or saved as "51.51278, -0.13805": those coordinates (latitude first), else null. */
export function coordinatesFromAddressText(text: string | null | undefined): SiteMapPoint | null {
  const match = COORDINATE_TEXT.exec(String(text ?? ''))
  if (!match) return null
  const latitude = Number(match[1])
  const longitude = Number(match[2])
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  if (latitude === 0 && longitude === 0) return null
  // Without a decimal point it is not a coordinate pair (e.g. "12 14").
  if (!match[1].includes('.') || !match[2].includes('.')) return null
  return { latitude, longitude }
}

/** The job's UK postcode in its stored form ("SW1X 9HR"), from the postcode field first, any case or spacing. */
export function siteMapPostcode(site: SiteMapPlacementSite): string | null {
  const sources = [site.postcode, site.siteAddress, formatSiteAddress(siteAddressInput(site))]
  // The postcode field alone may be typed with odd spacing ("SW1 X9HR"): read it with its spaces taken out.
  const field = String(site.postcode ?? '').replace(/\s+/g, '')
  const fromField = field ? extractUkPostcode(field) : null
  if (fromField) return formatUkPostcode(fromField)
  for (const source of sources) {
    const raw = String(source ?? '').trim()
    if (!raw) continue
    const found = extractUkPostcode(raw)
    if (found) return formatUkPostcode(found)
  }
  return null
}

function siteAddressInput(site: SiteMapPlacementSite) {
  return {
    addressLine1: site.addressLine1 ?? undefined,
    addressLine2: site.addressLine2 ?? undefined,
    townCity: site.townCity ?? undefined,
    postcode: site.postcode ?? undefined,
    siteAddress: site.siteAddress ?? undefined,
  }
}

/**
 * Where one job goes. `postcodes` holds the lookups done so far, by postcode as `siteMapPostcode` writes it: a point,
 * null for a postcode postcodes.io does not know, no entry for one not looked up yet (`pending`). `failedPostcodes`
 * are the ones whose lookup could not be reached.
 */
export function siteMapPlacement(
  site: SiteMapPlacementSite,
  postcodes: Readonly<Record<string, SiteMapPoint | null>> | null | undefined,
  failedPostcodes: ReadonlyArray<string> | null | undefined = []
): SiteMapPlacement {
  const stored = resolveStoredCoordinates({
    latitude: site.latitude ?? undefined,
    longitude: site.longitude ?? undefined,
  })
  if (stored) return { kind: 'stored', coordinates: stored }
  const input = siteAddressInput(site)
  for (const text of [site.siteAddress, site.addressLine1, formatSiteAddress(input)]) {
    const fromText = coordinatesFromAddressText(text)
    if (fromText) return { kind: 'addressCoordinates', coordinates: fromText }
  }
  const postcode = siteMapPostcode(site)
  if (postcode) {
    const lookups = postcodes ?? {}
    if (!Object.prototype.hasOwnProperty.call(lookups, postcode)) {
      return (failedPostcodes ?? []).includes(postcode) ? { kind: 'lookupFailed', postcode } : { kind: 'pending', postcode }
    }
    const point = lookups[postcode]
    return point ? { kind: 'postcode', coordinates: point, postcode } : { kind: 'postcodeNotFound', postcode }
  }
  return isMappableSiteAddress(formatSiteAddress(input)) ? { kind: 'noPostcode' } : { kind: 'noAddress' }
}

export const SITE_MAP_LOOKUP_FAILED_TEXT = 'Couldn’t reach the postcode lookup — retry'

/** The reason shown beside a job that could not be placed. */
export function siteMapUnplacedReason(placement: SiteMapPlacement): string {
  if (placement.kind === 'noAddress') return 'No address'
  if (placement.kind === 'noPostcode') return 'No postcode in the address'
  if (placement.kind === 'postcodeNotFound') return `Postcode ${placement.postcode} not found`
  if (placement.kind === 'lookupFailed') return SITE_MAP_LOOKUP_FAILED_TEXT
  return ''
}

/**
 * Whether a job is on the map on `dayKey`: Active and Upcoming always, Completed only with `includeCompleted` or when
 * someone is booked on it that day (`bookedThatDay`, from `siteMapPins`: a job past its end date still being worked
 * on is never hidden), inactive never. Status is the rulebook's (`jobWorkStatus`, `worksTab`) in the organisation zone.
 */
export function siteMapJobShown(
  job: WorksListJob,
  options: { includeCompleted: boolean; dayKey: string; timeZone: string; bookedThatDay?: boolean }
): boolean {
  if (job.isLive === false) return false
  if (options.bookedThatDay) return true
  const tab = worksTab(jobWorkStatus(job, options.dayKey, options.timeZone))
  return tab === 'completed' ? options.includeCompleted : true
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many.replace('{n}', String(count))
}

/**
 * The Home card line for jobs that are not on the map, or null when every job is placed. Jobs whose postcode lookup
 * could not be reached are counted apart (they are placed once the lookup answers).
 */
export function siteMapUnplacedText(count: number, lookupFailedCount = 0): string | null {
  const unplaced = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
  const failed = Number.isFinite(lookupFailedCount) && lookupFailedCount > 0 ? Math.floor(lookupFailedCount) : 0
  const parts: string[] = []
  if (unplaced > 0) parts.push(plural(unplaced, '1 job could not be placed on the map.', '{n} jobs could not be placed on the map.'))
  if (failed > 0) {
    parts.push(
      plural(failed, '1 job is waiting for the postcode lookup — retry.', '{n} jobs are waiting for the postcode lookup — retry.')
    )
  }
  return parts.length > 0 ? parts.join(' ') : null
}

export const POSTCODES_IO_BULK_URL = 'https://api.postcodes.io/postcodes'
/** postcodes.io takes at most 100 postcodes per bulk request. */
export const POSTCODES_IO_BULK_LIMIT = 100

type PostcodesIoBulkResponse = {
  result?: Array<{ query?: string; result?: { latitude?: number; longitude?: number } | null }>
}

/** Reads a postcodes.io bulk answer: each queried postcode to its point, or null when unknown. */
export function parsePostcodesIoBulk(data: unknown): Record<string, SiteMapPoint | null> {
  const out: Record<string, SiteMapPoint | null> = {}
  const rows = (data as PostcodesIoBulkResponse | null)?.result
  if (!Array.isArray(rows)) return out
  for (const row of rows) {
    if (!row || typeof row.query !== 'string') continue
    const key = formatUkPostcode(row.query)
    const lat = row.result?.latitude
    const lng = row.result?.longitude
    out[key] =
      typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
        ? { latitude: lat, longitude: lng }
        : null
  }
  return out
}
