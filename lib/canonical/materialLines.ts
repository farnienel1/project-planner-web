/**
 * Rulebook 1.156.0 §28 (Android P82, P27 item 40, P340, P341, P342): a job's material lines and the catalogue — the
 * category chips, the day a job's list opens on, who may change a line, the "Material added" notice, the duplicate check
 * and the catalogue item a typed line becomes. The notice and the duplicate words are web's, moved unchanged; the chips,
 * the day, the line's owner test and the catalogue item are the iPhone's (`MaterialsCatalogueFlow`, `MaterialsView`,
 * `materialCanBeManagedByCurrentUser`, `upsertMaterialCatalogueFromMaterial`).
 */
import { materialCatalogueItemFields, normalizeMaterialWorkflowStatus } from './operationsDocuments'
import { materialIdentityKey } from './materialCatalogueImport'
import { calendarDaysBetween } from './dueDates'
import { dayKeyInOrganizationZone } from './engine'
import { canManageMaterialCatalogue, materialRecipientEmailKey } from './materialOrderAccess'
import { materialOrderRecipients } from './materialOrderRecipients'
import { materialBrandStored } from './materialQuantity'
import { excludeActor, type NotificationPerson, type NotificationRosterMember } from './notificationRecipients'
import { permissionLevelOf } from './permissionLevels'
import { taskViewerRole } from './taskRules'
import type { StaffAccountRole } from './staffAccess'

const text = (value: unknown): string => (value == null ? '' : String(value).trim())
const key = (value: unknown): string => text(value).toLowerCase()

// MARK: - Category chips (P82)

export const MATERIAL_CATEGORY_CHIPS_MAX = 6

/**
 * The category chips under a material's Category box: the categories already used (each once, trimmed, A to Z). The
 * first six when nothing is typed, else the first six that contain the typed text and are not it, without case.
 */
export function materialCategoryChips(used: ReadonlyArray<string | null | undefined> | null | undefined, typed?: string | null): string[] {
  const needle = key(typed)
  return [...new Set((used ?? []).map(text).filter(Boolean))]
    .sort((a, b) => key(a).localeCompare(key(b)) || (a < b ? -1 : 1))
    .filter((category) => !needle || (key(category).includes(needle) && key(category) !== needle))
    .slice(0, MATERIAL_CATEGORY_CHIPS_MAX)
}

// MARK: - The day a job's materials open on (P27 item 40)

/**
 * The day a job's Materials list shows once its lines have loaded: the chosen day when it has a line, else the nearest
 * day that has one (the earlier of two as near). Null when the job has no lines, or no day is chosen.
 */
export function materialsNearestDayWithLines(input: {
  /** Each line's `dayKey` (`parseMaterialLineDocument`), in any order. */
  dayKeys: ReadonlyArray<string | null | undefined> | null | undefined
  selectedDayKey: string | null | undefined
}): string | null {
  const selected = text(input?.selectedDayKey)
  const isDayKey = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day)
  if (!isDayKey(selected)) return null
  const distance = (day: string) => Math.abs(calendarDaysBetween(selected, day))
  return [...new Set((input.dayKeys ?? []).map(text).filter(isDayKey))].sort((a, b) => distance(a) - distance(b) || (a < b ? -1 : 1))[0] ?? null
}

/**
 * The heading of the lines with no day at all: `parseMaterialLineDocument` gives `dayKey` null when neither the day nor
 * when the line was added can be read. They are listed under it, never on today or on 1 January 1970.
 */
export const MATERIAL_NO_DATE_TEXT = 'No date'

// MARK: - "Draft ready to send" (P692)

/**
 * The "Draft ready to send" banner on a job's Materials page: shown while any line of the job is a draft, on any day.
 * Pressing it goes to `dayKey`, the nearest day with a draft (`materialsNearestDayWithLines`, so the earlier of two as
 * near; the first such day when no day is chosen), and opens its send list with only that day's drafts ticked
 * (`lineIds`). A draft without a day is in no day's list: with no other drafts the chosen day stays and nothing is
 * ticked. Who may send is `canSendMaterialOrders`.
 */
export function materialDraftSend(input: {
  /** Every line of the job (`parseMaterialLineDocument`). */
  lines: ReadonlyArray<{ id: string; dayKey?: string | null; status?: unknown }> | null | undefined
  selectedDayKey: string | null | undefined
}): { show: boolean; dayKey: string; lineIds: string[] } {
  const drafts = (input?.lines ?? []).filter((line) => normalizeMaterialWorkflowStatus(line.status) === 'draft')
  const dayKeys = drafts.map((line) => line.dayKey)
  const selected = text(input?.selectedDayKey)
  const nearest =
    materialsNearestDayWithLines({ dayKeys, selectedDayKey: selected }) ??
    // No day chosen: the first day with a draft is the one nearest to a day before them all.
    materialsNearestDayWithLines({ dayKeys, selectedDayKey: '0001-01-01' })
  return {
    show: drafts.length > 0,
    dayKey: nearest ?? selected,
    lineIds: drafts.filter((line) => nearest !== null && text(line.dayKey) === nearest).map((line) => line.id),
  }
}

// MARK: - The catalogue's three figures (P691)

/**
 * The figures at the top of the material catalogue, over all of it whatever is searched. Brands: each brand once, without capitals
 * (`materialBrandStored`; "no brand" is not one), so "Hager" and "hager" are one. Categories: as stored,
 * items with none together as "Other". Added today: today is the organisation's day (§1), never the device's.
 */
export function materialCatalogueCounts(
  items: ReadonlyArray<{ brand?: unknown; category?: string | null; createdAtMs?: number | null }> | null | undefined,
  options: { nowMs: number; timeZone: string }
): { brands: number; categories: number; addedToday: number } {
  const rows = items ?? []
  const dayOf = (ms: number) => dayKeyInOrganizationZone(new Date(ms).toISOString(), options.timeZone)
  const today = dayOf(options.nowMs)
  return {
    brands: new Set(rows.map((item) => key(materialBrandStored(item.brand))).filter(Boolean)).size,
    categories: new Set(rows.map((item) => text(item.category) || 'Other')).size,
    addedToday: rows.filter((item) => typeof item.createdAtMs === 'number' && Number.isFinite(item.createdAtMs) && dayOf(item.createdAtMs) === today).length,
  }
}

// MARK: - Who may change a line (P340)

/**
 * Whether a person may edit or delete a material line on a job. Above the operative level: any line. An operative: only
 * the lines they added — `addedByUserId`, and for an older line without one, its `addedBy` text being their name or
 * email. Nobody signed in: none. `userId` is the signed-in account; `person` their users document in this company.
 *
 * An operative claims an older line before they edit it: one update that sets `addedByUserId` to their own account id
 * and nothing else (no write metadata either), then the edit as a second write. Until the claim is stored the security
 * rules (§16) refuse the edit; a delete needs no claim. The rules accept the claim or the delete only when `addedBy` is
 * the email or the full name (first name and surname) on their users document, and the claim only in their home company,
 * so a line matched here only by `accountName` or `accountEmail` can still be refused: show the refusal.
 */
export function canManageMaterialLine(
  viewer:
    | {
        userId: string | null | undefined
        person: { firstName?: unknown; surname?: unknown; lastName?: unknown; email?: unknown } | null | undefined
        /** The signed-in account's own name and email, when they may differ from the users document's. */
        accountName?: string | null
        accountEmail?: string | null
      }
    | null
    | undefined,
  line: { addedByUserId?: unknown; addedBy?: unknown } | null | undefined
): boolean {
  const userId = text(viewer?.userId)
  const person = viewer?.person
  if (!userId || !person || !line) return false
  if (permissionLevelOf(person) !== 'operative') return true
  const owner = text(line.addedByUserId)
  if (owner) return owner === userId
  const addedBy = key(line.addedBy)
  if (!addedBy) return false
  const name = [text(person.firstName), text(person.surname) || text(person.lastName)].filter(Boolean).join(' ')
  return [name, person.email, viewer?.accountName, viewer?.accountEmail].some((value) => key(value) === addedBy)
}

// MARK: - The "Material added" notice (P341)

export type MaterialAddedNotice = {
  organizationId: string
  type: string
  title: string
  message: string
  userId: string
  relatedId: string
  catalogue: 'projects' | 'smallWorks' | null
  actorUserId: string | null
}

/**
 * "Ada added Pipe on Station Rd." to the job's managers once a NEW line is saved, never on an edit and never to the
 * person who added it (`materialOrderRecipients`, then `excludeActor`). A job with no managers tells nobody. Each row is
 * a `notificationCreateFields` input; the app makes its id.
 */
export function materialAddedNotices(input: {
  organizationId: string
  job: { id: string; siteName?: string | null; managerIds?: ReadonlyArray<string> | null; collection?: 'projects' | 'smallWorks' | null }
  materialName?: string | null
  /** The name stored on the line as `addedBy`. */
  addedByName: string
  /** The person who added the line: their roster row, or their account id. */
  adder: NotificationPerson
  /** The company's `managers` rows. */
  managers: ReadonlyArray<{ id: string; email?: string | null }>
  /** The company's people, each with its resolved role (or its users-document flags, read by level). */
  roster: ReadonlyArray<NotificationRosterMember | (Omit<NotificationRosterMember, 'role'> & { role?: unknown })>
}): MaterialAddedNotice[] {
  const roster = (input.roster ?? []).map(
    (person) =>
      ({ ...person, role: person.role && typeof person.role === 'object' ? (person.role as StaffAccountRole) : taskViewerRole(person) }) as NotificationRosterMember
  )
  const sameEmail = (person: { id?: string | null; email?: string | null }) => {
    const email = materialRecipientEmailKey(person.email)
    return email ? roster.filter((row) => row.id !== person.id && materialRecipientEmailKey(row.email) === email).map((row) => text(row.id)) : []
  }
  const adder = typeof input.adder === 'string' ? (roster.find((row) => key(row.id) === key(input.adder)) ?? { id: input.adder }) : (input.adder ?? {})
  const recipients = materialOrderRecipients({
    jobManagerIds: input.job.managerIds ?? [],
    managers: input.managers ?? [],
    accounts: roster.map((person) => ({
      id: text(person.id),
      email: person.email,
      isActive: person.isActive !== false,
      formerIds: person.formerUserIds ?? [],
      aliasIds: sameEmail(person),
      role: person.role,
    })),
    adderIds: [text(adder.id), ...(adder.formerUserIds ?? []), ...sameEmail(adder)],
  }).map((row) => row.userId)
  return excludeActor(recipients, adder as NotificationPerson, roster).map((userId) => ({
    organizationId: input.organizationId,
    type: 'material_order_placed',
    title: 'Material added',
    message: `${input.addedByName} added ${text(input.materialName) || 'a material'} on ${input.job.siteName ?? ''}.`,
    userId,
    relatedId: input.job.id,
    catalogue: input.job.collection ?? null,
    actorUserId: text(adder.id) || null,
  }))
}

// MARK: - The catalogue (P342, P68 b)

type CatalogueRow = { id: string; name?: string | null; productCode?: string | null }

/**
 * The catalogue item that is already this material: the same name and product code (`materialIdentityKey`; the brand is
 * not compared), leaving out the item being edited. Null when there is none, or no name. Null too when `catalogue` is
 * not a list (it did not load): that says nothing about a duplicate, so load the catalogue before asking.
 */
export function materialCatalogueDuplicate<T extends CatalogueRow>(
  item: { id?: string | null; name?: string | null; productCode?: string | null },
  catalogue: ReadonlyArray<T> | null | undefined
): T | null {
  if (!text(item?.name) || !Array.isArray(catalogue)) return null
  const identity = materialIdentityKey(item.name, item.productCode)
  return (catalogue as ReadonlyArray<T>).find((row) => row.id !== item.id && materialIdentityKey(row.name, row.productCode) === identity) ?? null
}

/** What the app asks before saving a duplicate anyway. */
export function materialCatalogueDuplicateMessage(item: { name?: string | null; productCode?: string | null }): string {
  return `"${item.name ?? ''}" with code "${item.productCode || ''}" is already in your catalogue. Add anyway?`
}

/**
 * The new catalogue item a typed job line becomes, or null. Only when the line was not picked from the catalogue, has a
 * name, and the person keeps the catalogue (`canManageMaterialCatalogue`; `viewer` is `{ level }` or the resolved role);
 * never when an item already has that name, or that product code — an existing item is never changed. Never when
 * `catalogue` is not a list: a catalogue that did not load would look empty and the item could be there already. `set` is
 * the whole document (`materialCatalogueItemFields`), its `timestampFields` in epoch milliseconds. Give the catalogue as
 * just read; `newId` is the app's new document id.
 */
export function materialCatalogueItemFromLine(input: {
  line: {
    material?: string | null
    catalogueItemId?: string | null
    brand?: string | null
    productCode?: string | null
    unit?: unknown
    orderUnit?: unknown
    contentAmount?: unknown
    contentMeasure?: unknown
    size?: string | null
    length?: string | null
    lengthUnit?: unknown
    category?: string | null
  }
  /** Null when it did not load. */
  catalogue: ReadonlyArray<CatalogueRow> | null | undefined
  viewer: Parameters<typeof canManageMaterialCatalogue>[0]
  newId: string
  nowMs: number
  createdByUserId: string
  createdByName: string
}): { documentId: string; set: Record<string, unknown>; timestampFields: string[] } | null {
  const { line } = input
  const name = text(line?.material)
  if (!name || text(line.catalogueItemId) || !text(input.newId) || !canManageMaterialCatalogue(input.viewer)) return null
  if (!Array.isArray(input.catalogue)) return null
  const nameKey = materialIdentityKey(name)
  const codeKey = materialIdentityKey('', line.productCode)
  const known = (input.catalogue as ReadonlyArray<CatalogueRow>).some(
    (row) => materialIdentityKey(row.name) === nameKey || (codeKey !== '|' && materialIdentityKey('', row.productCode) === codeKey)
  )
  if (known) return null
  return {
    documentId: input.newId,
    set: materialCatalogueItemFields({
      id: input.newId,
      name,
      brand: line.brand,
      productCode: line.productCode,
      defaultUnit: line.unit,
      orderUnit: line.orderUnit,
      contentAmount: line.contentAmount,
      contentMeasure: line.contentMeasure,
      size: line.size,
      length: line.length,
      lengthUnit: line.lengthUnit,
      category: line.category,
      createdAt: input.nowMs,
      createdByUserId: input.createdByUserId,
      createdByName: input.createdByName,
    }),
    timestampFields: ['createdAt'],
  }
}
