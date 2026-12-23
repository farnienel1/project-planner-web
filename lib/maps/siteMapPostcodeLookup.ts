/**
 * The site map's postcode lookups in the browser: postcodes.io (free, no key; only the postcode is sent) and what this
 * browser remembers of its answers. Where a job goes on the map, which jobs show and the words for one that could not
 * be placed are the rulebook's (`lib/canonical/siteMapPlacement.ts`, §21).
 */

import {
  POSTCODES_IO_BULK_LIMIT,
  POSTCODES_IO_BULK_URL,
  formatUkPostcode,
  parsePostcodesIoBulk,
  type SiteMapPoint,
} from '@/lib/canonical'

const POSTCODE_CACHE_KEY = 'pp.siteMap.postcodes.v1'
const POSTCODE_MISS_KEY = 'pp.siteMap.postcodeMisses.v1'

function readStorage(storage: 'local' | 'session', key: string): Record<string, unknown> {
  try {
    const store = storage === 'local' ? window.localStorage : window.sessionStorage
    const raw = store.getItem(key)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function writeStorage(storage: 'local' | 'session', key: string, value: Record<string, unknown>): void {
  try {
    const store = storage === 'local' ? window.localStorage : window.sessionStorage
    store.setItem(key, JSON.stringify(value))
  } catch {
    // storage blocked or full: looked up again next time
  }
}

/** This browser's remembered lookups: found postcodes (kept) and unknown ones (this tab only, so a fix is retried). */
export function readCachedPostcodes(): Map<string, SiteMapPoint | null> {
  const out = new Map<string, SiteMapPoint | null>()
  if (typeof window === 'undefined') return out
  for (const [key, value] of Object.entries(readStorage('local', POSTCODE_CACHE_KEY))) {
    const point = value as Partial<SiteMapPoint> | null
    if (point && typeof point.latitude === 'number' && typeof point.longitude === 'number') {
      out.set(key, { latitude: point.latitude, longitude: point.longitude })
    }
  }
  for (const key of Object.keys(readStorage('session', POSTCODE_MISS_KEY))) {
    if (!out.has(key)) out.set(key, null)
  }
  return out
}

function rememberPostcodes(found: Map<string, SiteMapPoint | null>): void {
  if (typeof window === 'undefined') return
  const hits = readStorage('local', POSTCODE_CACHE_KEY)
  const misses = readStorage('session', POSTCODE_MISS_KEY)
  for (const [key, point] of found) {
    if (point) hits[key] = point
    else misses[key] = true
  }
  writeStorage('local', POSTCODE_CACHE_KEY, hits)
  writeStorage('session', POSTCODE_MISS_KEY, misses)
}

/**
 * Looks up postcodes on postcodes.io (bulk, 100 at a time), remembering and handing over each batch's answers as it
 * arrives (`onBatch`). A batch that cannot be reached (network or a server error) is returned in `failed`, never
 * remembered as unknown, so it is asked again later.
 */
export async function lookupPostcodes(
  postcodes: ReadonlyArray<string>,
  options: { fetchImpl?: typeof fetch; onBatch?: (found: Map<string, SiteMapPoint | null>) => void } = {}
): Promise<{ found: Map<string, SiteMapPoint | null>; failed: string[] }> {
  const fetchImpl = options.fetchImpl ?? fetch
  const unique = [...new Set(postcodes.map(formatUkPostcode))].filter(Boolean)
  const found = new Map<string, SiteMapPoint | null>()
  const failed: string[] = []
  for (let i = 0; i < unique.length; i += POSTCODES_IO_BULK_LIMIT) {
    const batch = unique.slice(i, i + POSTCODES_IO_BULK_LIMIT)
    let answers: Map<string, SiteMapPoint | null>
    try {
      const response = await fetchImpl(POSTCODES_IO_BULK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ postcodes: batch }),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (!response.ok) throw new Error(`postcodes.io ${response.status}`)
      const parsed = parsePostcodesIoBulk(await response.json())
      answers = new Map(batch.map((postcode) => [postcode, parsed[postcode] ?? null] as const))
    } catch {
      failed.push(...batch)
      continue
    }
    rememberPostcodes(answers)
    for (const [key, value] of answers) found.set(key, value)
    options.onBatch?.(answers)
  }
  return { found, failed }
}
