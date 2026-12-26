/**
 * Who may hide a job's site audit from operatives (P701), who may change a saved one and what such a change writes
 * (P702), its photos included (P836). Moved from the iPhone (`canManageSiteAuditOperativeVisibility`,
 * `canEditSiteAudit`). Nobody deletes a site audit: no app offers it.
 */
import { changedSinceOpened, rowsOverStored } from './editMerge'
import { permissionLevelOf } from './permissionLevels'
import { derivedRowId } from './derivedIds'
import { ownCompanyIsAnother } from './orgLineManagers'
import { documentInstantMs } from './peopleDocuments'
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
/** As a new audit is refused without one. */
export const SITE_AUDIT_EDIT_NO_ITEMS_MESSAGE = 'Add at least one photo.'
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

/** Why the change cannot be saved, or null. The last item is never taken off (as on the iPhone). A text nobody changed is never refused: not for its length, nor a photo stored without a title. */
export function siteAuditEditError(input: { opened: SiteAuditEdit; next: SiteAuditEdit }): string | null {
  const { opened, next } = input
  const day = new Date(`${next.dateKey}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next.dateKey) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== next.dateKey) return SITE_AUDIT_EDIT_DATE_MESSAGE
  if (next.items.length === 0 && opened.items.length > 0) return SITE_AUDIT_EDIT_NO_ITEMS_MESSAGE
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

/** One item with its photo, as an app that also changes the photos holds it (`itemsOpened`, `itemsNow`). */
export type SiteAuditEditPhotoItem = SiteAuditEditItem & {
  /** The photo's address, once it is uploaded. Without one the stored photo stays: a photo is replaced, never taken off its item. */
  imageURL?: string | null
  /** When the photo was taken and when the item was made, in the form the app stores times in. Given back unchanged. */
  imageCapturedAt?: unknown
  createdAt?: unknown
}

export type SiteAuditEditInput = {
  auditId: string
  stored: Row
  opened: SiteAuditEdit
  next: SiteAuditEdit
  user: unknown
  /**
   * 1.184.0 (P836): for an app that adds items, takes them off or takes a photo again. Every item as the form opened
   * with it, and as it stands now. Given together they answer for the items in place of `opened.items` and
   * `next.items`; one without the other is not read.
   */
  itemsOpened?: ReadonlyArray<SiteAuditEditPhotoItem> | null
  itemsNow?: ReadonlyArray<SiteAuditEditPhotoItem> | null
}

/** `droppedItemIds` only with `itemsOpened` and `itemsNow`: the items this person changed that somebody else took off meanwhile. */
export type SiteAuditEditFields = {
  fields: Row
  dateKey: string | null
  droppedItemIds?: string[]
  /** Why nothing may be written: together with what others took off meanwhile, the audit would be left without a photo. */
  error?: string
}

const sameId = (a: unknown, b: unknown): boolean => normalizeDocumentId(a as string) === normalizeDocumentId(b as string)
/** The texts of one item this person changed. An emptied text is '' (the reader's and the older builds' empty), never removed. */
const changedTexts = (was: SiteAuditEditItem, item: SiteAuditEditItem): Row =>
  Object.fromEntries(Object.entries(changedSinceOpened(itemTexts(was), itemTexts(item))).map(([key, value]) => [key, value ?? '']))
/** The photo of one item when this person took it again: another file, or the same address with another time. */
function changedPhoto(was: SiteAuditEditPhotoItem | null, item: SiteAuditEditPhotoItem): Row {
  if (!text(item.imageURL)) return {}
  const sameTime = item.imageCapturedAt == null || documentInstantMs(item.imageCapturedAt) === documentInstantMs(was?.imageCapturedAt)
  if (was && text(item.imageURL) === text(was.imageURL) && sameTime) return {}
  return { imageURL: text(item.imageURL), imageCapturedAt: item.imageCapturedAt ?? null }
}

/**
 * The fields of a change to a saved audit, for `siteAuditWriteFields(stored, fields)`: only what this person changed
 * since they opened it, over the audit as it is stored now (§1, as `taskEditFields`), so a colleague's change and
 * every field the form does not show (photos, their times, the author) stay. `dateKey` is given only when the date was
 * changed; the app writes it as `date`. An item deleted meanwhile does not come back.
 *
 * With `itemsOpened` and `itemsNow` (P836) `fields.items` is the whole list to store: an item this person added is
 * added, one they took off comes off, a photo they took again wins over the stored one, and everything else stays as it
 * is stored now. The items they changed that a colleague deleted are named in `droppedItemIds`. With `error` nothing is
 * written: two people who each take off a different one of the last photos never leave an audit with none.
 */
export function siteAuditEditFields(input: SiteAuditEditInput): SiteAuditEditFields {
  const { opened, next } = input
  const stored = input.stored ?? {}
  const fields: Row = {}
  if (text(next.type) && next.type !== opened.type) fields.type = next.type
  if (text(next.customTitle) !== text(opened.customTitle)) fields.customTitle = text(next.customTitle)
  if (canSetSiteAuditVisibility(input.user) && next.visibleToOperatives !== opened.visibleToOperatives) fields.visibleToOperatives = next.visibleToOperatives
  const dateKey = next.dateKey !== opened.dateKey ? next.dateKey : null
  const whole = Array.isArray(input.itemsOpened) && Array.isArray(input.itemsNow)
  const before: ReadonlyArray<SiteAuditEditPhotoItem> = whole ? input.itemsOpened! : opened.items
  const after: ReadonlyArray<SiteAuditEditPhotoItem> = whole ? input.itemsNow! : next.items
  const openedItem = (item: SiteAuditEditItem) => before.find((row) => sameId(row.id, item.id)) ?? null
  const changesOf = (item: SiteAuditEditPhotoItem, was: SiteAuditEditPhotoItem): Row => ({ ...changedTexts(was, item), ...(whole ? changedPhoto(was, item) : {}) })
  const changed = (item: SiteAuditEditPhotoItem, was: SiteAuditEditPhotoItem | null) => (was ? Object.keys(changesOf(item, was)).length > 0 : whole)
  const takenOff = whole && before.some((was) => !after.some((item) => sameId(item.id, was.id)))
  const droppedItemIds: string[] = []
  if (takenOff || after.some((item) => changed(item, openedItem(item)))) {
    const held = Array.isArray(stored.items) ? (stored.items as Row[]) : []
    const idsOf = (row: Row, index: number) => (text(row.id) ? [text(row.id)] : [derivedRowId(input.auditId, 'items', index, [text(row.title), text(row.location)])])
    const storedIds = new Set(held.flatMap((row, index) => (row && typeof row === 'object' ? idsOf(row, index) : [])).map(normalizeDocumentId))
    const saved = after.filter((item) => {
      if (storedIds.has(normalizeDocumentId(item.id))) return true
      const was = openedItem(item)
      if (!was) return whole
      // Deleted by a colleague since the form opened: it stays deleted, and the answer says whose change was lost.
      if (changed(item, was)) droppedItemIds.push(text(item.id))
      return false
    })
    fields.items = rowsOverStored<SiteAuditEditPhotoItem>({
      stored: held,
      opened: before,
      saved,
      idsOf,
      changed,
      write: (item, was, row) => {
        if (was) return { ...row, ...changesOf(item, was) }
        // Added by this person; the row is there already when an earlier try of the same save was stored.
        const { id, createdAt } = item
        return whole ? { imageURL: null, imageCapturedAt: null, ...(createdAt == null ? {} : { createdAt }), ...row, id: text(row?.id) || id, ...itemTexts(item), ...changedPhoto(null, item) } : { ...row }
      },
    })
  }
  const emptied = Array.isArray(fields.items) && fields.items.length === 0 && Array.isArray(stored.items) && stored.items.length > 0
  return { fields, dateKey, ...(whole ? { droppedItemIds } : {}), ...(emptied ? { error: SITE_AUDIT_EDIT_NO_ITEMS_MESSAGE } : {}) }
}

/** What a page says after the save when a colleague took off items this person changed (`droppedItemIds`); null when none. */
export function siteAuditDroppedItemsText(droppedItemIds: ReadonlyArray<unknown> | null | undefined): string | null {
  const count = (droppedItemIds ?? []).length
  if (count === 0) return null
  return count === 1
    ? 'Somebody else took off an item you changed, so your change to it was not saved. The rest was saved.'
    : `Somebody else took off ${count} items you changed, so your changes to them were not saved. The rest was saved.`
}
