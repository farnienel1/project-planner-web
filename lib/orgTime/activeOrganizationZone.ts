/**
 * The open organisation's business zone (rulebook §1, `organizationTimeZone(countryCode)`), for helpers that are
 * called without one. Set by the live organisation listener (`lib/stores/organizationDocumentStore.ts`); London
 * until the organisation document has loaded. No Firebase import, so pure modules and tests can use it.
 */
import { LONDON_TIME_ZONE } from '@/lib/orgTime/zoneTime'

let activeZone = LONDON_TIME_ZONE
const zoneListeners = new Set<() => void>()

export function setActiveOrganizationTimeZone(timeZone: string | null | undefined): void {
  const zone = typeof timeZone === 'string' ? timeZone.trim() : ''
  const next = zone || LONDON_TIME_ZONE
  if (next === activeZone) return
  activeZone = next
  for (const listener of [...zoneListeners]) listener()
}

/** For rows whose days were read in the zone: they are read again when the open organisation's zone turns out another. */
export function onActiveOrganizationTimeZoneChange(listener: () => void): () => void {
  zoneListeners.add(listener)
  return () => zoneListeners.delete(listener)
}

/** `timeZone` when given, else the open organisation's zone. */
export function organizationZoneOr(timeZone?: string | null): string {
  const zone = typeof timeZone === 'string' ? timeZone.trim() : ''
  return zone || activeZone
}
