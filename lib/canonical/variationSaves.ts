/**
 * 1.146.0 (§22, P132 a / b / e, P133, P247, P248): what a variation save writes — a new variation, an edit, a status
 * change, the settings copies of a renumber — and the notices that follow. Moved from web `lib/variations` unchanged,
 * so Android and the iPhone write the same documents.
 *
 * Plain data in and out. A save's `fields` hold epoch milliseconds for every date; `timestampFields` are the paths into
 * them (`createdAt`, `statusHistory.0.at`) the app writes as its SDK Timestamp. No write metadata here: the caller adds
 * `writeMetadataFields` on an edit or a renumber.
 */
import { normalizeDocumentId } from './scheduleSources'
import { excludeActor, type NotificationRosterMember } from './notificationRecipients'
import { personIdSet } from './personIds'
import { receivesJobNotification, type StaffAccountRole } from './staffAccess'
import { taskViewerRole } from './taskRules'
import { storedInstantPaths } from './storedInstants'
import type { DocumentWriteFields } from './peopleDocuments'
import {
  parseVariationDocument,
  variationLineId,
  variationLogWriteFields,
  variationNumberChangeWriteFields,
  variationRenumberWriteFields,
  variationWriteFields,
  type NotificationCreateInput,
  type VariationDocument,
} from './recordsDocuments'
import { nextVariationNumber, variationNumberTaken } from './variationNumbers'
import {
  VARIATION_NUMBER_CHANGE_BLANK_MESSAGE,
  variationCustomLineFields,
  variationLabourLineFields,
  variationMaterialLineFields,
  variationNumberTakenMessage,
  variationStatusWriteFields,
  variationSubcontractorLineFields,
  variationTotals,
  type VariationRenumberInputRow,
} from './variations'

type Row = Record<string, unknown>

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim()
}

function isRow(value: unknown): value is Row {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** One variation as a save reads it: `parseVariationDocument`'s names, dates in epoch milliseconds. */
export type VariationSaveRow = Omit<VariationDocument, 'labour' | 'materials' | 'customLines' | 'subcontractorLines' | 'evidence' | 'removedEvidence'> & {
  /** `operatives` and `hoursEach` only when the line has a crew; otherwise the line keeps its `hours` alone. */
  labour: Array<{ id: string; trade: string; hours: number; operatives?: number | null; hoursEach?: number | null }>
  /** `quantityValue` and `unit` only when stored as a number; otherwise the line keeps its text alone. */
  materials: Array<{ id: string; name: string; quantity: string; quantityValue?: number | null; unit?: string | null }>
  customLines: Array<{ id: string; name: string; description: string; quantity: number; cost: number }>
  subcontractorLines: Array<{ id: string; subcontractorId: string; name: string; quoteNumber: string; quantity: number; cost: number }>
  evidence: Array<{
    id: string
    fileName: string
    contentType: string
    sizeBytes: number
    storagePath: string
    downloadURL: string
    uploadedByUid: string
    uploadedAtMs: number | null
  }>
  /** Read only: no save here writes it (`variationEvidenceRemovalWriteFields` is the only writer). */
  removedEvidence?: VariationDocument['removedEvidence']
}

/** A save's fields: epoch milliseconds at every path in `timestampFields`. */
export type VariationSaveFields = { fields: Record<string, unknown>; timestampFields: string[] }

/** Whether the stored line of that id (or derived id) carries `field`. */
function storedLineHas(data: Row, kind: 'labour' | 'materials', variationId: string, lineId: string, field: string): boolean {
  const list = Array.isArray(data[kind]) ? (data[kind] as unknown[]) : []
  return list.some((entry, index) => {
    if (!isRow(entry)) return false
    const id = (typeof entry.id === 'string' && entry.id.trim()) || variationLineId(variationId, kind, index, entry)
    return id === lineId && entry[field] != null
  })
}

/**
 * A stored variation as a save reads it: `parseVariationDocument`, with a line's crew or quantity number only when the
 * stored line has them (§1: a line nobody touched is never rewritten in the new shape), and `nowMs` where a stored date
 * is missing. Null without an id.
 */
export function variationSaveRow(docId: unknown, data: Record<string, unknown> | null | undefined, options: { nowMs: number }): VariationSaveRow | null {
  const row = isRow(data) ? data : {}
  const parsed = parseVariationDocument(text(docId), row)
  if (!parsed) return null
  const now = options.nowMs
  return {
    ...parsed,
    numberHistory: parsed.numberHistory.map((item) => ({ ...item, atMs: item.atMs ?? now })),
    labour: parsed.labour.map((line) =>
      storedLineHas(row, 'labour', parsed.id, line.id, 'operatives')
        ? { id: line.id, trade: line.trade, hours: line.hours, operatives: line.operatives, hoursEach: line.hoursEach }
        : { id: line.id, trade: line.trade, hours: line.hours }
    ),
    materials: parsed.materials.map((line) =>
      storedLineHas(row, 'materials', parsed.id, line.id, 'quantityValue')
        ? { id: line.id, name: line.name, quantity: line.quantity, quantityValue: line.quantityValue, unit: line.unit }
        : { id: line.id, name: line.name, quantity: line.quantity }
    ),
    customLines: parsed.customLines.map((line) => ({ id: line.id, name: line.name, description: line.description, quantity: line.quantity, cost: line.cost })),
    subcontractorLines: parsed.subcontractorLines.map((line) => ({
      id: line.id,
      subcontractorId: line.subcontractorId,
      name: line.name,
      quoteNumber: line.quoteNumber,
      quantity: line.quantity,
      cost: line.cost,
    })),
    evidence: parsed.evidence.map((item) => ({
      id: item.id,
      fileName: item.fileName,
      contentType: item.contentType,
      sizeBytes: item.sizeBytes,
      storagePath: item.storagePath,
      downloadURL: item.downloadURL,
      uploadedByUid: item.uploadedByUid,
      uploadedAtMs: item.uploadedAtMs ?? now,
    })),
    createdAtMs: parsed.createdAtMs ?? now,
    updatedAtMs: parsed.updatedAtMs ?? now,
    statusHistory: parsed.statusHistory.map((item) => ({ ...item, atMs: item.atMs ?? now })),
  }
}

/** The row with the three counters worked out from its lines (`variationTotals`), as every save writes them. */
export function variationRowWithCounters(row: VariationSaveRow): VariationSaveRow {
  const totals = variationTotals({ labour: row.labour, materials: row.materials, evidence: row.evidence })
  return { ...row, totalLabourHours: totals.labourHours, materialLineCount: totals.materialsCount, evidenceCount: totals.evidenceCount }
}

/**
 * The whole variation as stored — `variations/{id}`, and the entry in the settings log. The same fields are written to
 * `settings/variationItem_{id}` with `recordType: 'variationItem'`, `parentId`, `parentType` and `organizationId`
 * (`variationItemCopyFields`). A date with no value is null. Counters are written as given
 * (`variationRowWithCounters` first).
 */
export function variationFields(row: VariationSaveRow): VariationSaveFields {
  const timestampFields: string[] = []
  const at = (path: string, ms: number | null | undefined): number | null => {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return null
    timestampFields.push(path)
    return ms
  }
  const fields: Record<string, unknown> = {
    id: row.id,
    orgId: row.orgId,
    parentType: row.parentType,
    parentId: row.parentId,
    parentName: row.parentName,
    origin: row.origin,
    voNumber: row.voNumber,
    sequence: row.sequence,
    voNumberLocked: row.voNumberLocked,
    numberHistory: (row.numberHistory || []).map((item, index) => ({ from: item.from, to: item.to, at: at(`numberHistory.${index}.at`, item.atMs), byUid: item.byUid })),
    heading: row.heading,
    description: row.description,
    status: row.status,
    labour: (row.labour || []).map((line) =>
      line.operatives != null && line.hoursEach != null
        ? variationLabourLineFields({ id: line.id, trade: line.trade, operatives: line.operatives, hoursEach: line.hoursEach })
        : { id: line.id, trade: line.trade, hours: line.hours }
    ),
    materials: (row.materials || []).map((line) =>
      line.quantityValue != null && line.unit
        ? variationMaterialLineFields({ id: line.id, name: line.name, quantity: line.quantityValue, unit: line.unit })
        : { id: line.id, name: line.name, quantity: line.quantity }
    ),
    customLines: (row.customLines || []).map((line) => variationCustomLineFields(line)),
    subcontractorLines: (row.subcontractorLines || []).map((line) => variationSubcontractorLineFields(line)),
    evidence: (row.evidence || []).map((item, index) => {
      const { uploadedAtMs, ...file } = item
      return { ...file, uploadedAt: at(`evidence.${index}.uploadedAt`, uploadedAtMs) }
    }),
    totalLabourHours: row.totalLabourHours,
    materialLineCount: row.materialLineCount,
    evidenceCount: row.evidenceCount,
    createdByUid: row.createdByUid,
    createdByName: row.createdByName,
    createdAt: at('createdAt', row.createdAtMs),
    updatedByUid: row.updatedByUid,
    updatedAt: at('updatedAt', row.updatedAtMs),
    statusHistory: (row.statusHistory || []).map((item, index) => ({ status: item.status, byUid: item.byUid, byName: item.byName, at: at(`statusHistory.${index}.at`, item.atMs) })),
    submittedAt: at('submittedAt', row.submittedAtMs),
    closedAt: at('closedAt', row.closedAtMs),
    isDeleted: row.isDeleted,
  }
  return { fields: withoutUndefined(fields) as Record<string, unknown>, timestampFields }
}

/** No undefined keys (Firestore refuses them). */
function withoutUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => (entry === undefined ? null : withoutUndefined(entry)))
  if (!isRow(value)) return value
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).map(([key, entry]) => [key, withoutUndefined(entry)]))
}

/** The fields `settings/variationItem_{id}` carries beside the variation's own. */
export function variationItemCopyFields(row: Pick<VariationSaveRow, 'parentId' | 'parentType'>, organizationId: string): Record<string, unknown> {
  return { recordType: 'variationItem', parentId: row.parentId, parentType: row.parentType, organizationId }
}

/** The settings document ids of a variation's two copies. */
export function variationCopyDocumentIds(input: { variationId: string; parentId: string }): { item: string; log: string } {
  return { item: `variationItem_${input.variationId}`, log: `variations_${input.parentId}` }
}

/**
 * An edit (§1, "never re-save what you didn't change"): `variationWriteFields` between the copy the editor opened
 * (`base`) and the edited copy, so a renumber, a status or a file someone else saved since is never written back from a
 * stale screen. `updatedAt` is not in it: the caller stamps the write. `stored` (1.198.0): the variation's document as it
 * is stored now, read in the transaction that writes this; a changed line list is then laid over the stored one
 * (`variationWriteFields`). The same fields go on the variation and on both its copies, so the three stay equal.
 */
export function variationEditFields(
  base: VariationSaveRow,
  next: VariationSaveRow,
  stored?: Record<string, unknown> | null
): DocumentWriteFields & { timestampFields: string[] } {
  const plain = (row: VariationSaveRow) => {
    const { fields } = variationFields(row)
    delete fields.updatedAt
    return fields
  }
  const write = variationWriteFields(plain(base), plain(next), stored)
  return { ...write, timestampFields: variationFields(next).timestampFields.filter((path) => path.split('.')[0] in write.set) }
}

/** The settings-log entry of a save: the whole variation for a new one, else its id and the fields the edit changed. */
export function variationLogEntryFields(
  base: VariationSaveRow | null | undefined,
  next: VariationSaveRow,
  stored?: Record<string, unknown> | null
): VariationSaveFields {
  if (!base) return variationFields(next)
  const write = variationEditFields(base, next, stored)
  return { fields: { id: next.id, ...write.set }, timestampFields: write.timestampFields }
}

/**
 * The settings-log write of one entry (`variationLogWriteFields`), with the paths of every date in it. `stored` is the
 * log document, null when there is none; a stored date given as `{ seconds, nanoseconds }` stays that and is named too,
 * for the app to write back as its Timestamp.
 */
export function variationLogSave(
  stored: Record<string, unknown> | null | undefined,
  entry: VariationSaveFields,
  context: { parentId: unknown; parentType?: unknown; organizationId?: unknown }
): VariationSaveFields | null {
  const write = variationLogWriteFields(stored, entry.fields, context)
  if (!write) return null
  const items = (write.set.items as Row[]) || []
  const index = items.findIndex((row) => normalizeDocumentId(row.id) === normalizeDocumentId(entry.fields.id))
  return { fields: write.set, timestampFields: [...entry.timestampFields.map((path) => `items.${index}.${path}`), ...storedInstantPaths(items, 'items')] }
}

// MARK: - A new variation

/** Shown under the number field when it is empty. */
export const VARIATION_NUMBER_REQUIRED_MESSAGE = VARIATION_NUMBER_CHANGE_BLANK_MESSAGE

/** The description of a variation added from the tracker with none typed. */
export const VARIATION_TRACKER_ADDED_DESCRIPTION = 'Added from the tracker. Site needs to confirm the scope and add hours and materials.'

type ExistingVariation = { id?: string | null; voNumber?: string | null; sequence?: number | null; numberHistory?: ReadonlyArray<{ from?: unknown; to?: unknown }> | null }

/**
 * The number a new variation is saved with: the field exactly as shown, trimmed. A blank field, or a number another
 * variation of the job holds or ever held (`variationNumberTaken`, removed ones included), is refused.
 */
export function newVariationNumberChoice(typed: string | null | undefined, existing: ReadonlyArray<ExistingVariation>): { voNumber: string; error: string | null } {
  const voNumber = text(typed)
  if (!voNumber) return { voNumber, error: VARIATION_NUMBER_REQUIRED_MESSAGE }
  const rows = existing.map((row) => ({ id: row.id ?? null, voNumber: row.voNumber ?? '', numberHistory: row.numberHistory ?? null }))
  return { voNumber, error: variationNumberTaken(rows, voNumber, null) ? variationNumberTakenMessage(voNumber) : null }
}

/**
 * 1.158.0 (P591, P596 c): the job's name kept on a variation (`parentName`), "J-1 · Station Road": the job number and the
 * site name, or the one that is there. A job with neither is "Job".
 */
export function variationParentName(job: { jobNumber?: string | null; siteName?: string | null } | null | undefined): string {
  return [text(job?.jobNumber), text(job?.siteName)].filter(Boolean).join(' · ') || 'Job'
}

export type NewVariationInput = {
  /** A new document id (`NEW_DOCUMENT_ID_FORM`). */
  id: string
  organizationId: string
  parentType: 'project' | 'smallWork'
  parentId: string
  parentName: string
  origin: 'app' | 'tracker'
  /** The number field as shown; blank takes `nextVariationNumber` (the tracker's quick add has no field). */
  voNumber?: string | null
  heading: string
  description: string
  status?: string | null
  labour?: VariationSaveRow['labour']
  materials?: VariationSaveRow['materials']
  customLines?: VariationSaveRow['customLines']
  subcontractorLines?: VariationSaveRow['subcontractorLines']
  evidence?: VariationSaveRow['evidence']
  /** Every variation of the job, removed ones included. */
  existing: ReadonlyArray<ExistingVariation>
  tracker?: { prefix?: string | null; padding?: number | null } | null
  actor: { uid: string; name: string }
  nowMs: number
}

/**
 * A new variation: its number, `sequence` one past the highest on the job (removed ones included), the first status
 * history entry and the counters. Save it whole with `variationFields`. `error` (and no row) when the number is refused.
 */
export function newVariationRow(input: NewVariationInput): { row: VariationSaveRow; error: null } | { row: null; error: string } {
  const numbers = input.existing.map((row) => ({ voNumber: row.voNumber ?? '', numberHistory: row.numberHistory ?? null }))
  const choice = newVariationNumberChoice(
    text(input.voNumber) || nextVariationNumber(numbers, input.tracker?.prefix ?? 'VO-', input.tracker?.padding ?? 3),
    input.existing
  )
  if (choice.error) return { row: null, error: choice.error }
  const status = variationStatusWriteFields(input.status || 'open').status
  const highest = input.existing.reduce((top, row) => Math.max(top, typeof row.sequence === 'number' && Number.isFinite(row.sequence) ? row.sequence : 0), 0)
  return {
    error: null,
    row: variationRowWithCounters({
      id: input.id,
      orgId: input.organizationId,
      parentType: input.parentType,
      parentId: input.parentId,
      parentName: input.parentName,
      origin: input.origin,
      voNumber: choice.voNumber,
      sequence: highest + 1,
      voNumberLocked: false,
      numberHistory: [],
      heading: text(input.heading),
      description: input.origin === 'tracker' ? input.description || VARIATION_TRACKER_ADDED_DESCRIPTION : input.description,
      status,
      labour: input.labour || [],
      materials: input.materials || [],
      customLines: input.customLines || [],
      subcontractorLines: input.subcontractorLines || [],
      evidence: input.evidence || [],
      totalLabourHours: 0,
      materialLineCount: 0,
      evidenceCount: 0,
      createdByUid: input.actor.uid,
      createdByName: input.actor.name,
      createdAtMs: input.nowMs,
      updatedByUid: input.actor.uid,
      updatedAtMs: input.nowMs,
      statusHistory: [{ status, byUid: input.actor.uid, byName: input.actor.name, atMs: input.nowMs }],
      submittedAtMs: null,
      closedAtMs: null,
      isDeleted: false,
    }),
  }
}

// MARK: - The status

type StatusChange = { status: unknown; actor: { uid: string; name: string }; nowMs: number }

/**
 * The variation with its new status: `variationStatusWriteFields` (Submitted and Closed lock the number, Open clears
 * the lock), one more status history entry, and `submittedAt` / `closedAt` set to now for that status and otherwise
 * kept, so reopening forgets neither date.
 */
export function variationRowWithStatus(row: VariationSaveRow, change: StatusChange): VariationSaveRow {
  const write = variationStatusWriteFields(change.status)
  return variationRowWithCounters({
    ...row,
    ...write,
    submittedAtMs: write.status === 'submitted' ? change.nowMs : row.submittedAtMs,
    closedAtMs: write.status === 'closed' ? change.nowMs : row.closedAtMs,
    statusHistory: [...row.statusHistory, { status: write.status, byUid: change.actor.uid, byName: change.actor.name, atMs: change.nowMs }],
    updatedByUid: change.actor.uid,
    updatedAtMs: change.nowMs,
  })
}

/**
 * The status change's partial update: `status`, `statusHistory`, `voNumberLocked`, `submittedAt` and `closedAt`
 * together, and `updatedByUid`. The same update goes on `settings/variationItem_{id}`, and with the id as the log entry
 * (`variationLogEntryFields` of the same two rows).
 */
export function variationStatusChangeFields(row: VariationSaveRow, change: StatusChange): DocumentWriteFields & { timestampFields: string[] } {
  return variationEditFields(row, variationRowWithStatus(row, change))
}

// MARK: - The copies of a renumber

/**
 * After a renumber (a drag, or Change number) is saved on `variations/{id}`, its two settings copies take the same
 * change: `item` is the partial update of `settings/variationItem_{id}` (null when there is no copy or it already
 * agrees), `log` the entry for `settings/variations_{parentId}` (`variationLogSave`). `stored` is the variation as the
 * transaction read it and `set` what it wrote. For Change number pass `numberChange` (every variation of the job and the
 * tracker, as `variationNumberChangeWriteFields` takes them). The caller adds `writeMetadataFields` to `item`.
 */
export function variationRenumberCopyWrites(input: {
  variationId: string
  stored: Record<string, unknown> | null | undefined
  set: Record<string, unknown>
  /** `settings/variationItem_{id}` as stored; null when there is none. */
  item: Record<string, unknown> | null | undefined
  actorUserId: string
  /** The renumber's own instant, epoch milliseconds. */
  atMs: number
  numberChange?: { variations: ReadonlyArray<VariationRenumberInputRow | null | undefined>; tracker?: { prefix?: unknown; padding?: unknown } | null } | null
}): { item: VariationSaveFields | null; log: VariationSaveFields | null } {
  const base = { at: input.atMs, byUid: input.actorUserId }
  let item: Row | null = null
  if (input.item) {
    const write = input.numberChange
      ? variationNumberChangeWriteFields({ ...base, stored: input.item, number: input.set.voNumber, platform: null, variationId: input.variationId, ...input.numberChange })
      : variationRenumberWriteFields({ ...base, stored: input.item, to: input.set.voNumber ?? input.item.voNumber, sequence: input.set.sequence ?? input.item.sequence })
    if (write) {
      item = { ...write.set, updatedAt: input.atMs, updatedByUid: input.actorUserId }
      // The copy takes the place the variation itself was given, never one worked out from an older copy.
      if (input.numberChange && input.set.sequence != null) item.sequence = input.set.sequence
    }
  }
  const row = variationSaveRow(input.variationId, { ...(input.stored || {}), ...input.set }, { nowMs: input.atMs })
  return { item: item ? { fields: item, timestampFields: itemPaths(item) } : null, log: row ? variationFields(row) : null }
}

function itemPaths(item: Row): string[] {
  const history = Array.isArray(item.numberHistory) ? item.numberHistory : []
  const paths = ['updatedAt', ...storedInstantPaths(history, 'numberHistory')]
  if (history.length > 0) paths.push(`numberHistory.${history.length - 1}.at`)
  return paths
}

// MARK: - Notices

type NoticePeople = {
  /** The organisation's people, each with its resolved role (or its users-document flags, read by level). */
  roster: ReadonlyArray<NotificationRosterMember | (Omit<NotificationRosterMember, 'role'> & { role?: unknown })>
  /** The job's managers' account ids (`jobManagerUserIds`). The ids as the job stores them may be passed too. */
  jobManagerUserIds: ReadonlyArray<string>
  actorUserId: string | null | undefined
}

/**
 * Who hears about a job's variations (§13): `receivesJobNotification` — admins, and the job's own managers — and never
 * the person who made the change, under any id they go by. A manager the job stores under an old id of theirs
 * (`personIdSet`), in any letter case, is its manager too.
 */
export function variationNoticeRecipients(input: NoticePeople): string[] {
  const roster = input.roster.map((person) => {
    const role = person.role && typeof person.role === 'object' ? (person.role as StaffAccountRole) : taskViewerRole(person)
    return { ...person, role: role ?? { isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: false } } as NotificationRosterMember
  })
  const jobManagers = new Set(input.jobManagerUserIds.map((id) => text(id).toLowerCase()).filter(Boolean))
  const managesJob = (person: NotificationRosterMember) => personIdSet(person, roster).some((id) => jobManagers.has(id.toLowerCase()))
  const ids = roster
    .filter((person) => receivesJobNotification({ userId: person.id, role: person.role, assignedManagerUserIds: managesJob(person) ? [person.id] : [] }))
    .map((person) => text(person.id))
  return excludeActor(ids, text(input.actorUserId) || null, roster)
}

/** The recipients as `variationNoticeRecipients` works them out, or already worked out by the screen. */
type NoticeAudience = NoticePeople | { recipientUserIds: ReadonlyArray<string>; actorUserId: string | null | undefined }

function audience(input: NoticeAudience): string[] {
  if ('recipientUserIds' in input) return excludeActor(input.recipientUserIds, text(input.actorUserId) || null)
  return variationNoticeRecipients(input)
}

/** A `notificationCreateFields` input with its recipient; the app adds `createdAt`. */
export type VariationNotice = Omit<NotificationCreateInput, 'createdAt'> & { type: string; title: string; message: string; userId: string; relatedId: string }

/**
 * "New variation added" to everyone who hears about the job, opening the variation. One added from the tracker says it
 * came from the QS and still needs hours and materials.
 */
export function variationAddedNotices(
  input: NoticeAudience & {
    organizationId: string
    variation: Pick<VariationSaveRow, 'id' | 'voNumber' | 'origin' | 'parentName' | 'parentType'>
  }
): Array<VariationNotice & { catalogue: 'projects' | 'smallWorks' }> {
  const { variation } = input
  const tracker = variation.origin === 'tracker'
  return audience(input).map((userId) => ({
    organizationId: input.organizationId,
    type: 'variation',
    title: tracker ? 'New variation from the QS' : 'New variation added',
    message: tracker ? `${variation.voNumber} added to ${variation.parentName} — hours and materials needed` : `New variation added to ${variation.parentName}`,
    userId,
    relatedId: variation.id,
    catalogue: variation.parentType === 'smallWork' ? 'smallWorks' : 'projects',
    actorUserId: text(input.actorUserId) || null,
  }))
}

/** "Variation numbers updated on {job} by {name}", opening the job's variations. Only when a number changed. */
export function variationRenumberedNotices(
  input: NoticeAudience & { organizationId: string; parentId: string; parentName: string | null | undefined; actorName: string }
): VariationNotice[] {
  return audience(input).map((userId) => ({
    organizationId: input.organizationId,
    type: 'variation_renumbered',
    title: 'Variation numbers updated',
    message: `Variation numbers updated on ${text(input.parentName) || 'this job'} by ${input.actorName}`,
    userId,
    relatedId: input.parentId,
    actorUserId: text(input.actorUserId) || null,
  }))
}
