/**
 * Rulebook 1.124.0 §21 (Android P49, owner decision 14 Dec: the website's rule): a job's location text, its UK
 * postcode shown as "SW1X 9HR", and its map links. Moved from web `lib/maps/siteAddress.ts` and `lib/maps/ukPostcode.ts`
 * unchanged (web re-exports these). Display only: nothing here writes to Firestore.
 */

/** The job fields the location reads (as `parseJobDocument` returns them). */
export type JobLocationInput = {
  addressLine1?: string | null
  addressLine2?: string | null
  townCity?: string | null
  postcode?: string | null
  latitude?: number | null
  longitude?: number | null
  usesMapPinForLocation?: boolean | null
  siteAddress?: string | null
}

/** Characters that look like the letter x: ×, ✕, ✖, ⨯ and the Cyrillic х / Х. */
const X_LOOKALIKES = /[×✕✖⨯хХ]/g

const UK_POSTCODE =
  /\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i

/** A whole postcode and nothing else (spaces taken out first). */
const UK_POSTCODE_WHOLE = /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/i

/** The text with every look-alike of x read as the letter x (upper case for Х). */
export function postcodeLookalikesToX(value: string): string {
  return value.replace(X_LOOKALIKES, (ch) => (ch === 'Х' ? 'X' : 'x'))
}

export function extractUkPostcode(value: string): string | null {
  const match = postcodeLookalikesToX(value).match(UK_POSTCODE)
  if (!match?.[1]) return null
  return match[1].replace(/\s+/g, ' ').toUpperCase()
}

export function normalizeUkPostcode(value: string): string {
  return postcodeLookalikesToX(value).trim().replace(/\s+/g, ' ').toUpperCase()
}

/** "sw1x9hr" / "Sw1x 9Hr" → "SW1X 9HR" (the inward code is always the last three characters). */
export function formatUkPostcode(value: string): string {
  const compact = postcodeLookalikesToX(value).replace(/\s+/g, '').toUpperCase()
  if (compact.length < 5) return compact
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`
}

/** Whether the text (any case or spacing, look-alikes read as x) is one whole UK postcode. */
export function isUkPostcode(value: string): boolean {
  return UK_POSTCODE_WHOLE.test(postcodeLookalikesToX(value).replace(/\s+/g, ''))
}

/**
 * How a stored postcode field is shown: a UK postcode in upper case with one space ("Sw1× 9Hr" → "SW1X 9HR");
 * anything else (a non-UK postcode) trimmed as stored, with x look-alikes read as x.
 */
export function formatPostcodeForDisplay(value: string | null | undefined): string {
  const text = postcodeLookalikesToX(String(value ?? '')).trim()
  if (!text) return ''
  return isUkPostcode(text) ? formatUkPostcode(text) : text
}

/** What a person's own save writes for the postcode field: the display form. */
export function formatPostcodeForSave(value: string | null | undefined): string {
  return formatPostcodeForDisplay(value)
}

/** The postcode field while typing: look-alikes become x and letters upper case; spaces kept as typed. */
export function postcodeInputValue(value: string): string {
  return postcodeLookalikesToX(value).toUpperCase()
}

/** UK postcodes inside free text (a stored site address), each with x look-alikes allowed in its letter places. */
const UK_POSTCODE_IN_TEXT =
  /(^|[^A-Za-z0-9×✕✖⨯хХ])([A-Za-z×✕✖⨯хХ]{1,2}\d[A-Za-z\d×✕✖⨯хХ]?\s*\d[A-Za-z×✕✖⨯хХ]{2})(?=$|[^A-Za-z0-9×✕✖⨯хХ])/g

/** A stored address with every UK postcode in it shown as "SW1X 9HR". Other text is left as stored. */
export function tidyUkPostcodesInText(text: string): string {
  return text.replace(UK_POSTCODE_IN_TEXT, (_m, before: string, code: string) => `${before}${formatUkPostcode(code)}`)
}

const UNMAPPABLE = ['site location not available', 'n/a', 'tbc', 'tba']

/** iOS schedule booking card: client, then the site line, with no dangling separator. */
export function scheduleBookingClientLine(
  project: JobLocationInput & { client?: { name?: string } | null }
): string {
  const client = project.client?.name?.trim() || ''
  const address = formatSiteAddress(project)
  return [client, address].filter(Boolean).join(' · ')
}

export function formatSiteAddress(
  project: JobLocationInput
): string {
  // Display only: a UK postcode reads "SW1X 9HR" (an x look-alike such as "×" read as x); stored data is never rewritten.
  const structured = [project.addressLine1, project.addressLine2, project.townCity, formatPostcodeForDisplay(project.postcode)]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)

  const legacyRaw = project.siteAddress?.trim()
  const legacy = legacyRaw ? tidyUkPostcodesInText(legacyRaw) : legacyRaw

  if (structured.length > 0) {
    const structuredAddress = structured.join(', ')
    // Prefer stored siteAddress when structured fields are incomplete but Firestore has a fuller string.
    if (legacy && legacy.length > structuredAddress.length + 8) {
      return legacy
    }
    return structuredAddress
  }

  if (legacy) return legacy

  if (project.usesMapPinForLocation && project.latitude != null && project.longitude != null) {
    return `${project.latitude}, ${project.longitude}`
  }

  return ''
}

export function isMappableSiteAddress(address: string): boolean {
  const trimmed = address.trim()
  if (trimmed.length < 4) return false
  const lower = trimmed.toLowerCase()
  return !UNMAPPABLE.some((phrase) => lower === phrase || lower.includes(phrase))
}

export function googleMapsSearchUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
}

export function googleMapsCoordinateUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps?q=${latitude},${longitude}`
}

export function resolveStoredCoordinates(
  project: Pick<JobLocationInput, 'latitude' | 'longitude'>
): { latitude: number; longitude: number } | null {
  const { latitude, longitude } = project
  if (latitude == null || longitude == null) return null
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude === 0 && longitude === 0) return null
  return { latitude, longitude }
}

export function openMapsForProject(project: JobLocationInput): string | null {
  if (project.usesMapPinForLocation !== false) {
    const coords = resolveStoredCoordinates(project)
    if (coords) return googleMapsCoordinateUrl(coords.latitude, coords.longitude)
  }
  const address = formatSiteAddress(project)
  if (!isMappableSiteAddress(address)) return null
  return googleMapsSearchUrl(address)
}

/**
 * Town and postcode under a job in Book labour (iOS `projectLocalitySubtitle`). Display only: a UK postcode reads
 * "SW1X 9HR" (an x look-alike read as x); stored text is never rewritten. Falls back to the stored address, tidied.
 */
export function projectLocalityText(
  project: Pick<JobLocationInput, 'townCity' | 'postcode' | 'addressLine1' | 'siteAddress'>
): string {
  const line = [project.townCity?.trim(), formatPostcodeForDisplay(project.postcode)].filter(Boolean).join(' ')
  if (line) return line
  const fallback = project.siteAddress?.trim() || project.addressLine1?.trim()
  return fallback ? tidyUkPostcodesInText(fallback) : ' '
}

/** Apple Maps for the same place `openMapsForProject` picks: the stored pin, else the address; null when neither. */
export function appleMapsUrlForProject(project: JobLocationInput, siteName?: string | null): string | null {
  if (project.usesMapPinForLocation !== false) {
    const coords = resolveStoredCoordinates(project)
    if (coords) {
      const name = (siteName || '').trim()
      return `https://maps.apple.com/?ll=${coords.latitude},${coords.longitude}${name ? `&q=${encodeURIComponent(name)}` : ''}`
    }
  }
  const address = formatSiteAddress(project)
  if (!isMappableSiteAddress(address)) return null
  return `https://maps.apple.com/?q=${encodeURIComponent(address)}`
}
