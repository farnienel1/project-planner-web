/**
 * The company's map centre on a Company details save (rulebook §4.1, Android P111 e): which address to look up on the map
 * and what `defaultLatitude` / `defaultLongitude` become. The lookup itself stays in each app. Pure.
 */
import { normalizeCompanyCountryCode, type CompanyDetailsInput } from './companyDetails'
import type { SiteMapPoint } from './siteMapPlacement'

/** The capitals, by country. A country that is not listed uses London. */
export const COUNTRY_CAPITAL_POINTS: Readonly<Record<string, SiteMapPoint>> = {
  GB: { latitude: 51.5074, longitude: -0.1278 },
  IE: { latitude: 53.3498, longitude: -6.2603 },
  US: { latitude: 38.9072, longitude: -77.0369 },
  CA: { latitude: 45.4215, longitude: -75.6972 },
  AU: { latitude: -35.2809, longitude: 149.13 },
  NZ: { latitude: -41.2865, longitude: 174.7762 },
  FR: { latitude: 48.8566, longitude: 2.3522 },
  DE: { latitude: 52.52, longitude: 13.405 },
  ES: { latitude: 40.4168, longitude: -3.7038 },
  IT: { latitude: 41.9028, longitude: 12.4964 },
  NL: { latitude: 52.3676, longitude: 4.9041 },
  SE: { latitude: 59.3293, longitude: 18.0686 },
  NO: { latitude: 59.9139, longitude: 10.7522 },
  DK: { latitude: 55.6761, longitude: 12.5683 },
  PL: { latitude: 52.2297, longitude: 21.0122 },
  AE: { latitude: 24.4539, longitude: 54.3773 },
}

/** The capital and the country of each of them, as "Map default: …" names them. */
const COUNTRY_CAPITAL_NAMES: Readonly<Record<string, string>> = {
  GB: 'London, UK',
  IE: 'Dublin, Ireland',
  US: 'Washington, DC, United States',
  CA: 'Ottawa, Canada',
  AU: 'Canberra, Australia',
  NZ: 'Wellington, New Zealand',
  FR: 'Paris, France',
  DE: 'Berlin, Germany',
  ES: 'Madrid, Spain',
  IT: 'Rome, Italy',
  NL: 'Amsterdam, Netherlands',
  SE: 'Stockholm, Sweden',
  NO: 'Oslo, Norway',
  DK: 'Copenhagen, Denmark',
  PL: 'Warsaw, Poland',
  AE: 'Abu Dhabi, United Arab Emirates',
}

/**
 * The line under Country on Company details that says where the map opens without an office address (Android P837), as the
 * iPhone writes it: "Map default: Dublin, Ireland"; "Map default: country capital" for a country that is not listed.
 */
export function companyMapDefaultText(countryCode: unknown): string {
  return `Map default: ${COUNTRY_CAPITAL_NAMES[normalizeCompanyCountryCode(countryCode)] ?? 'country capital'}`
}

const ADDRESS_LINES = ['officeAddressLine1', 'officeAddressLine2', 'officeCity', 'officeCounty', 'officePostcode'] as const

type CompanyAddress = Pick<CompanyDetailsInput, 'hasOfficeAddress' | (typeof ADDRESS_LINES)[number]>

/** The address to look up on the map on a save of Company details: the whole office address, or null without one. */
export function companyMapCentreQuery(details: CompanyAddress): string | null {
  if (!details.hasOfficeAddress) return null
  return ADDRESS_LINES.map((line) => (details[line] ?? '').trim()).filter(Boolean).join(', ') || null
}

/** What is stored now: the address as `parseCompanyDetails` reads it, with its centre. */
export type CompanyMapCentreStored = CompanyAddress & { countryCode: string; defaultLatitude: number | null; defaultLongitude: number | null }

/**
 * Whether this save leaves the stored centre alone, with nothing looked up and nothing written: the address and the
 * country are the ones stored, and there is a centre. A new logo never moves the map. The capital of the country under an
 * office address was a lookup that found nothing, so that one is looked up again.
 */
export function companyMapCentreStays(details: CompanyAddress & { countryCode: string }, stored: CompanyMapCentreStored | null | undefined): boolean {
  if (!stored || stored.defaultLatitude == null || stored.defaultLongitude == null) return false
  const centre = { latitude: stored.defaultLatitude, longitude: stored.defaultLongitude }
  if (!isPlace(centre)) return false
  if (normalizeCompanyCountryCode(details.countryCode) !== normalizeCompanyCountryCode(stored.countryCode)) return false
  const lines = (address: CompanyAddress) => (address.hasOfficeAddress ? ADDRESS_LINES.map((line) => (address[line] ?? '').trim()) : [])
  if (JSON.stringify(lines(details)) !== JSON.stringify(lines(stored))) return false
  if (!companyMapCentreQuery(details)) return true
  const capital = companyMapCentre({ geocoded: null, countryCode: stored.countryCode })
  return centre.latitude !== capital.latitude || centre.longitude !== capital.longitude
}

/**
 * The centre to store when it does not stay (the iPhone's rule): what the map found for `companyMapCentreQuery` (`geocoded`; null when it found
 * nothing or there is no address), else the capital of the company's country, London for one that is not listed.
 */
export function companyMapCentre(input: { geocoded: SiteMapPoint | null; countryCode: string }): SiteMapPoint {
  if (isPlace(input.geocoded)) return { latitude: input.geocoded.latitude, longitude: input.geocoded.longitude }
  return COUNTRY_CAPITAL_POINTS[normalizeCompanyCountryCode(input.countryCode)] ?? COUNTRY_CAPITAL_POINTS.GB
}

/** A point on earth. 0, 0 is never one, as on the site map (`siteMapPlacement`). */
function isPlace(point: SiteMapPoint | null): point is SiteMapPoint {
  if (!point || !(Math.abs(point.latitude) <= 90) || !(Math.abs(point.longitude) <= 180)) return false
  return point.latitude !== 0 || point.longitude !== 0
}
