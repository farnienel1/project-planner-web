'use client'

/**
 * Rulebook §1: a page chooses its day and its week when it opens, so the pages behind the sign-in are drawn in the
 * company's own time zone from the start (`organizationTimeZone` of the live company document). Without this a company
 * outside the UK opened on the day, or the week, before or after its own.
 */
import { useEffect, useState } from 'react'
import { organizationTimeZone, WRITE_TIMINGS } from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

/** The zone every page uses until the company has said its own. */
const ZONE_UNTIL_KNOWN = organizationTimeZone(null)

export type PagesDrawn = {
  organizationId: string
  /** The zone the pages were drawn in; null while they wait. */
  zone: string | null
  /** The company has said its zone. A country changed later on moves no open page. */
  known: boolean
}

/**
 * The pages wait for the zone of the company that is open, and are drawn on London time, as before, when they need not
 * or cannot (`wait` false). When the zone comes after that and is another, they are drawn anew in it.
 */
export function pagesDrawnNext(drawn: PagesDrawn, now: { organizationId: string; zone: string | null; wait: () => boolean }): PagesDrawn {
  const here = drawn.organizationId === now.organizationId ? drawn : { organizationId: now.organizationId, zone: null, known: false }
  if (here.known) return here
  if (now.zone) return { ...here, zone: now.zone, known: true }
  return here.zone || now.wait() ? here : { ...here, zone: ZONE_UNTIL_KNOWN }
}

const keptZoneKey = (organizationId: string) => `pp.companyTimeZone:${organizationId}`

/** This browser saw last time that the company is on London time, which is what a page uses until the company answers. */
export function companyKnownOnLondonTime(organizationId: string): boolean {
  if (organizationZoneOr() !== ZONE_UNTIL_KNOWN) return false
  try {
    return localStorage.getItem(keptZoneKey(organizationId)) === ZONE_UNTIL_KNOWN
  } catch {
    return false
  }
}

export function keepCompanyZone(organizationId: string, zone: string): void {
  try {
    localStorage.setItem(keptZoneKey(organizationId), zone)
  } catch {
    /* Private mode: the pages wait for the company each time. */
  }
}

/** The zone the pages are drawn in, null while they wait: never longer than for a company that is being opened (§14). */
export function usePagesDrawnInZone(company: { organizationId: string; data: { countryCode?: unknown } | null; error: string | null }): string | null {
  const { organizationId, data, error } = company
  const zone = data ? organizationTimeZone(typeof data.countryCode === 'string' ? data.countryCode : null) : null
  const [waitedFor, setWaitedFor] = useState('')
  const [drawn, setDrawn] = useState<PagesDrawn>({ organizationId, zone: null, known: false })
  const next = pagesDrawnNext(drawn, {
    organizationId,
    zone,
    wait: () => Boolean(organizationId) && !error && waitedFor !== organizationId && !companyKnownOnLondonTime(organizationId),
  })
  if (next !== drawn) setDrawn(next)
  const waiting = next.zone === null
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setWaitedFor(organizationId), WRITE_TIMINGS.membershipReadSeconds * 1000)
    return () => clearTimeout(timer)
  }, [waiting, organizationId])
  // Each opening of a company has its own wait, also of one that was open before.
  useEffect(() => () => setWaitedFor(''), [organizationId])
  useEffect(() => {
    if (organizationId && zone) keepCompanyZone(organizationId, zone)
  }, [organizationId, zone])
  return next.zone
}
