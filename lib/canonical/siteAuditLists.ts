/**
 * Rulebook §29 (P28): the site audits a person sees, and the figures above a job's list of them. The first two were
 * moved from web `lib/siteAudit/siteAuditCreateDraft.ts` unchanged; the type grouping from `SiteAuditScreen.tsx`.
 * Audits are read with `parseSiteAuditDocument` first (a web screen passes its own rows with the same field names).
 */
import { dayKeyInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { normalizeDocumentId } from './scheduleSources'

/** The four audit types, in the order every chip row and picker shows them. */
export const SITE_AUDIT_TYPES = ['Pre-Start', 'General', 'Variations', 'Snags'] as const
export type SiteAuditTypeName = (typeof SITE_AUDIT_TYPES)[number]

function viewerIdSet(ids: ReadonlyArray<string | null | undefined> | null | undefined): Set<string> {
  return new Set((ids ?? []).map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean))
}

/**
 * The audits a person sees in the Site audit hub and on a job's Site audits page: an operative (`operativeMode`) sees
 * audits marked visible to operatives and the audits they wrote under any of their ids (`viewerIds`: the users id,
 * former ids and same-email ids, compared exactly as stored, as today); everyone else sees every audit.
 */
export function siteAuditsVisibleToViewer<
  T extends { visibleToOperatives?: boolean | null; createdByUserId?: string | null },
>(
  audits: ReadonlyArray<T> | null | undefined,
  viewer: { operativeMode: boolean; viewerIds: ReadonlyArray<string | null | undefined> }
): T[] {
  if (!viewer.operativeMode) return [...(audits ?? [])]
  const ids = viewerIdSet(viewer.viewerIds)
  return (audits ?? []).filter((audit) => audit.visibleToOperatives || ids.has(audit.createdByUserId ?? ''))
}

/** The job ids of the audits the person wrote under any of their ids (an operative's own jobs in the audit hub, §29). */
export function siteAuditAuthoredJobIds(
  audits: ReadonlyArray<{ projectId?: string | null; createdByUserId?: string | null }> | null | undefined,
  viewerIds: ReadonlyArray<string | null | undefined> | null | undefined
): string[] {
  const ids = viewerIdSet(viewerIds)
  if (ids.size === 0) return []
  return (audits ?? []).flatMap((audit) =>
    audit.projectId && ids.has(audit.createdByUserId ?? '') ? [audit.projectId] : []
  )
}

/**
 * The order of a job's site audits on every list of them (owner, 26 Dec, audit 3 point 13): the newest audit date first,
 * by day in the company's time zone; on the same day the one made last first; made at the same moment, by id. An audit
 * without a date stands on the day it was made, one without either at the end. "Last submitted" is not the top row: it is
 * the audit made last (`lastByCreated`).
 */
export function siteAuditListOrder<
  T extends { id?: string | null; dateMs?: number | null; createdAtMs?: number | null },
>(audits: ReadonlyArray<T> | null | undefined, timeZone?: string | null): T[] {
  const zone = zoneOrLondon(timeZone)
  const moment = (value: number | null | undefined) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
  const down = (a: string, b: string) => (a === b ? 0 : a < b ? 1 : -1)
  return (audits ?? [])
    .map((audit) => {
      const madeMs = moment(audit.createdAtMs)
      const dateMs = moment(audit.dateMs) || madeMs
      return { audit, madeMs, dayKey: dateMs ? dayKeyInZone(new Date(dateMs), zone) : '', id: normalizeDocumentId(audit.id) }
    })
    .sort((a, b) => down(a.dayKey, b.dayKey) || b.madeMs - a.madeMs || down(b.id, a.id))
    .map((row) => row.audit)
}

/**
 * How a screen reads an audit whose stored type is not one of the four, until the owner picks one (J-Q3):
 * - `stored`: web's job page. Only the exact word counts; anything else shows under All only (null).
 * - `grouped`: web's Site audit page. The nearest of the four by its words, else `Other`.
 * - `general`: the phones. An unknown word is General.
 */
export type SiteAuditTypeReading = 'stored' | 'grouped' | 'general'

export function siteAuditTypeChip(
  type: string | null | undefined,
  reading: SiteAuditTypeReading
): SiteAuditTypeName | 'Other' | null {
  const stored = typeof type === 'string' ? type : ''
  if (reading === 'grouped') {
    const lower = stored.toLowerCase()
    if (lower.includes('pre') || lower.includes('start')) return 'Pre-Start'
    if (lower.includes('snag')) return 'Snags'
    if (lower.includes('variation')) return 'Variations'
    if (lower.includes('general')) return 'General'
    return 'Other'
  }
  const exact = SITE_AUDIT_TYPES.find((name) => name === stored)
  return exact ?? (reading === 'general' ? 'General' : null)
}

export type SiteAuditStatsRow = {
  type?: string | null
  authorName?: string | null
  dateMs?: number | null
  createdAtMs?: number | null
  items?: ReadonlyArray<{ imageURL?: string | null }> | null
}

export type SiteAuditLast = { authorName: string; dateMs: number | null; createdAtMs: number | null }

export type SiteAuditListStats = {
  auditCount: number
  /** Every item of every audit. */
  itemCount: number
  /** The items that hold a photo. */
  photoCount: number
  /** One entry per chip: the four types in order, then `Other` in the `grouped` reading only. */
  chips: Array<{ type: SiteAuditTypeName | 'Other'; count: number }>
  /** The audit with the newest audit date. */
  lastByDate: SiteAuditLast | null
  /** The audit made last: the "Last submitted" line of every screen. */
  lastByCreated: SiteAuditLast | null
}

function newest(audits: ReadonlyArray<SiteAuditStatsRow>, field: 'dateMs' | 'createdAtMs'): SiteAuditLast | null {
  let best: SiteAuditStatsRow | null = null
  let bestMs = -Infinity
  for (const audit of audits) {
    const value = audit[field]
    const ms = typeof value === 'number' && Number.isFinite(value) ? value : -Infinity
    if (best === null || ms > bestMs) {
      best = audit
      bestMs = ms
    }
  }
  return best
    ? { authorName: best.authorName ?? '', dateMs: best.dateMs ?? null, createdAtMs: best.createdAtMs ?? null }
    : null
}

/**
 * The figures above a list of audits. "Photos" is `photoCount` (1.188.0) and "Last submitted" is `lastByCreated` on
 * every screen; the relative or dated wording is the app's.
 */
export function siteAuditListStats(
  audits: ReadonlyArray<SiteAuditStatsRow> | null | undefined,
  options: { typeReading: SiteAuditTypeReading }
): SiteAuditListStats {
  const list = audits ?? []
  const names: Array<SiteAuditTypeName | 'Other'> =
    options.typeReading === 'grouped' ? [...SITE_AUDIT_TYPES, 'Other'] : [...SITE_AUDIT_TYPES]
  return {
    auditCount: list.length,
    itemCount: list.reduce((sum, audit) => sum + (audit.items?.length ?? 0), 0),
    photoCount: list.reduce((sum, audit) => sum + (audit.items ?? []).filter((item) => item.imageURL).length, 0),
    chips: names.map((type) => ({
      type,
      count: list.filter((audit) => siteAuditTypeChip(audit.type, options.typeReading) === type).length,
    })),
    lastByDate: newest(list, 'dateMs'),
    lastByCreated: newest(list, 'createdAtMs'),
  }
}
