/**
 * Who may hide a job's site audit from operatives (P701), who may change a saved one and what such a change writes
 * (P702). Moved from the iPhone (`canManageSiteAuditOperativeVisibility`, `canEditSiteAudit`). Nobody deletes a site
 * audit: no app offers it.
 */
import { changedSinceOpened, rowsOverStored } from './editMerge'
import { permissionLevelOf } from './permissionLevels'
import { derivedRowId } from './derivedIds'
import { ownCompanyIsAnother } from './orgLineManagers'
import { normalizeDocumentId } from './scheduleSources'
import { siteAuditFieldLimitError } from './siteAuditReport'

type Row = Record<string, unknown>
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** Whether the person may choose who sees an audit: admins and managers only (`permissionLevelOf`). */
export function canSetSiteAuditVisibility(user: unknown): boolean {
  return Boolean(user) && permissionLevelOf(user) !== 'operative'
}

/**
 * "Visible to operatives" as a save writes it: what an admin or manager chose; from anybody else a new audit is
 * visible (`stored` null) and a saved one keeps what it has.
 */
export function siteAuditVisibilityToSave(input: { user: unknown; chosen: boolean; stored?: boolean | null }): boolean {
  return canSetSiteAuditVisibility(input.user) ? input.chosen : (input.stored ?? true)
}

/**
 * Whether the person may change a saved audit: admins, managers and its author, under their account (`userId`) or an id
 * they had before (`earlierIds`). Earlier ids count in the person's own company only, as the server reads them
 * (`ownCompanyIsAnother`, §11).
 */
export function canEditSiteAudit(
  audit: { createdByUserId?: string | null } | null | undefined,
  viewer: {
    user: unknown
    userId: string | null | undefined
    earlierIds?: ReadonlyArray<string | null | undefined> | null
    /** The open company and the one the person's account names. */
    organizationId?: unknown
    homeOrganizationId?: unknown
  }
): boolean {
  if (!audit || !viewer.user) return false
  if (permissionLevelOf(viewer.user) !== 'operative') return true
  const author = text(audit.createdByUserId)
  if (author === '') return false
  if (text(viewer.userId) === author) return true
  if (ownCompanyIsAnother({ organizationId: viewer.organizationId, homeOrganizationId: viewer.homeOrganizationId })) return false
  return (viewer.earlierIds ?? []).some((id) => text(id) === author)
}

export const SITE_AUDIT_EDIT_ITEM_TITLE_MESSAGE = 'Each photo needs a title before the audit can be saved.'
export const SITE_AUDIT_EDIT_DATE_MESSAGE = 'Enter a valid audit date.'

export type SiteAuditEditItem = { id: string; title: string; location: string; comments: string; assignee: string; annotations: string }
export type SiteAuditEdit = {
  type: string
  customTitle: string
  /** `yyyy-MM-dd` in the company's time zone. */
  dateKey: string
  visibleToOperatives: boolean
  items: SiteAuditEditItem[]
}

const ITEM_TEXTS = ['title', 'location', 'comments', 'assignee', 'annotations'] as const
const itemTexts = (item: SiteAuditEditItem): Row => Object.fromEntries(ITEM_TEXTS.map((key) => [key, text(item[key])]))

/** Why the change cannot be saved, or null. A text nobody changed is never refused: not for its length, nor a photo stored without a title. */
export function siteAuditEditError(input: { opened: SiteAuditEdit; next: SiteAuditEdit }): string | null {
  const { opened, next } = input
  const day = new Date(`${next.dateKey}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next.dateKey) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== next.dateKey) return SITE_AUDIT_EDIT_DATE_MESSAGE
  const openedItem = (item: SiteAuditEditItem) => opened.items.find((row) => row.id === item.id) ?? null
  if (next.items.some((item) => !text(item.title) && text(openedItem(item)?.title ?? 'new'))) return SITE_AUDIT_EDIT_ITEM_TITLE_MESSAGE
  const title = siteAuditFieldLimitError({ customTitle: next.customTitle }, { customTitle: opened.customTitle })
  if (title) return title
  for (const item of next.items) {
    const error = siteAuditFieldLimitError(item, openedItem(item))
    if (error) return error
  }
  return null
}

/**
 * The fields of a change to a saved audit, for `siteAuditWriteFields(stored, fields)`: only what this person changed
 * since they opened it, over the audit as it is stored now (§1, as `taskEditFields`), so a colleague's change and
 * every field the form does not show (photos, their times, the author) stay. `dateKey` is given only when the date was
 * changed; the app writes it as `date`. An item deleted meanwhile does not come back.
 */
export function siteAuditEditFields(input: { auditId: string; stored: Row; opened: SiteAuditEdit; next: SiteAuditEdit; user: unknown }): { fields: Row; dateKey: string | null } {
  const { opened, next } = input
  const stored = input.stored ?? {}
  const fields: Row = {}
  if (text(next.type) && next.type !== opened.type) fields.type = next.type
  if (text(next.customTitle) !== text(opened.customTitle)) fields.customTitle = text(next.customTitle)
  if (canSetSiteAuditVisibility(input.user) && next.visibleToOperatives !== opened.visibleToOperatives) fields.visibleToOperatives = next.visibleToOperatives
  const changed = (item: SiteAuditEditItem, was: SiteAuditEditItem | null) => Boolean(was) && Object.keys(changedSinceOpened(itemTexts(was!), itemTexts(item))).length > 0
  if (next.items.some((item) => changed(item, opened.items.find((row) => normalizeDocumentId(row.id) === normalizeDocumentId(item.id)) ?? null))) {
    const held = Array.isArray(stored.items) ? (stored.items as Row[]) : []
    const idsOf = (row: Row, index: number) => (text(row.id) ? [text(row.id)] : [derivedRowId(input.auditId, 'items', index, [text(row.title), text(row.location)])])
    const storedIds = new Set(held.flatMap((row, index) => (row && typeof row === 'object' ? idsOf(row, index) : [])).map(normalizeDocumentId))
    fields.items = rowsOverStored<SiteAuditEditItem>({
      stored: held,
      opened: opened.items,
      saved: next.items.filter((item) => storedIds.has(normalizeDocumentId(item.id))),
      idsOf,
      changed,
      // An emptied text is stored as '' (the reader's and the older builds' empty), never removed.
      write: (item, was, row) => ({ ...row, ...(was ? Object.fromEntries(Object.entries(changedSinceOpened(itemTexts(was), itemTexts(item))).map(([key, value]) => [key, value ?? ''])) : {}) }),
    })
  }
  return { fields, dateKey: next.dateKey !== opened.dateKey ? next.dateKey : null }
}
