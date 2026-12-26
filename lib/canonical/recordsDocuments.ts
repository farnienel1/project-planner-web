/**
 * Reading and writing the record collections (rulebook §1, §5, §13, 1.8.0): health & safety (toolbox talks, issues,
 * signatures, RAMS, other documents), variations and their tracker, inbox notifications, and `warningResolutions`.
 *
 * Before 1.8.0:
 *   - Health & safety: web stored an issue as `complete` / `scheduled`, iOS only knew `awaiting` / `completed`, so a
 *     finished web issue read as awaiting on iOS. Both apps saved the whole document's arrays, so two people signing
 *     at once lost one signature (last write wins), and a web save dropped iOS-only fields (`ramsDocumentId`,
 *     `reviewDate`, `attachedDocTitles`, `issuableToClient`, `ownerOrganizationId`).
 *   - Variations: both apps minted a random id for a labour, material or evidence line stored without one on every
 *     read; web dropped lines iOS kept; renumbering rewrote whole rows.
 *   - Notifications: the iOS enum lacked `variation` / `variation_renumbered` (and drops any type it does not know),
 *     and read `relatedId` only when it was a UUID.
 *   - `warningResolutions`: older iOS builds stored manager-clash keys with the day as epoch seconds and material
 *     cut-off keys with an epoch; only iOS knew how to read and migrate them.
 *
 * Readers are pure, JSON in / JSON out, never throw; ids keep their stored case.
 */

import { dayKeyInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { derivedRowId } from './derivedIds'
import { rowsOverStored } from './editMerge'
import {
  DEVICE_PUSH_NOTIFICATION_TYPES,
  notificationDestination,
  type NotificationDestination,
} from './notificationPreferences'
import { NOTIFICATION_CATALOG } from './notificationRecipients'
import { notificationCreatedAtIsServerTime } from './notificationPreferences'
import {
  documentBool,
  typedDayKey,
  documentInstantMs,
  documentNumber,
  documentOrganizationId,
  documentWriteFields,
  type DocumentWriteFields,
} from './peopleDocuments'
import {
  normalizeDocumentId,
  warningResolutionWriteFields,
  type WarningResolutionStatus,
  type WarningResolutionWrite,
} from './scheduleSources'
import type { AccountKind } from './userProfile'
import { deadlineProjectKey } from './workDocumentReaders'
import { writeMetadataFields } from './writeMetadata'
import {
  normalizeVariationStatus,
  variationIsPinned,
  variationNumberChangeSequence,
  type VariationRenumberInputRow,
  type VariationStatusToken,
  variationExtraLineId,
  parseVariationCustomLines,
  parseVariationSubcontractorLines,
  variationLabourCrew,
  variationMaterialQuantity,
  type VariationCustomLineDocument,
  type VariationMaterialUnit,
  type VariationSubcontractorLineDocument,
} from './variations'

// MARK: - Value readers

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function optionalText(value: unknown): string | null {
  return text(value) || null
}

const isRow = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return []
  return value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) as Record<string, unknown>[]
}

function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
}

function idList(value: unknown): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of textList(value)) {
    const key = normalizeDocumentId(id)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(id)
  }
  return out
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/

// MARK: - Health & safety

export const HS_ISSUE_STATUSES = ['awaiting', 'scheduled', 'complete'] as const
export type HSIssueStatus = (typeof HS_ISSUE_STATUSES)[number]
export const HS_SIGNATURE_STATUSES = ['pending', 'signed'] as const
export type HSSignatureStatus = (typeof HS_SIGNATURE_STATUSES)[number]

/**
 * The value written for an issue status. A finished issue is stored `completed` — the word every iOS build reads
 * (older web builds read it too) — never `complete`. `awaiting` and `scheduled` are stored as they are (an older iOS
 * build reads `scheduled` as awaiting).
 */
export const HS_ISSUE_STATUS_STORED: Readonly<Record<HSIssueStatus, string>> = {
  awaiting: 'awaiting',
  scheduled: 'scheduled',
  complete: 'completed',
}

/** complete / completed / signed / done → complete; scheduled → scheduled; anything else → awaiting. */
export function normalizeHSIssueStatus(raw: unknown): HSIssueStatus {
  const value = text(raw).toLowerCase()
  if (value === 'complete' || value === 'completed' || value === 'signed' || value === 'done') return 'complete'
  if (value === 'scheduled' || value === 'schedule') return 'scheduled'
  return 'awaiting'
}

/** signed / complete / completed → signed; anything else → pending. */
export function normalizeHSSignatureStatus(raw: unknown): HSSignatureStatus {
  const value = text(raw).toLowerCase()
  return value === 'signed' || value === 'complete' || value === 'completed' ? 'signed' : 'pending'
}

export type HSTalkDocument = {
  id: string
  referenceCode: string | null
  title: string
  category: string
  isGeneral: boolean
  trades: string[]
  purpose: string
  keyPoints: string[]
  source: string
  status: 'draft' | 'approved'
  version: number
  ownerOrganizationId: string | null
  fileURL: string | null
  updatedAtMs: number | null
}

export type HSIssueDocument = {
  id: string
  projectId: string
  talkId: string
  weekCommencingMs: number | null
  weekCommencingDayKey: string | null
  issuedByUserId: string
  issuedAtMs: number | null
  publishAtMs: number | null
  recipientUserIds: string[]
  status: HSIssueStatus
  ramsDocumentId: string | null
}

export type HSSignatureDocument = {
  id: string
  issueId: string
  userId: string
  status: HSSignatureStatus
  readConfirmed: boolean
  signatureImageBase64: string | null
  /** 1.198.0: the document holding the picture when it is not in the record itself (`healthSafetySignaturePicture`). */
  signatureImageId: string | null
  signedAtMs: number | null
  reminderSentAtMs: number | null
}

export type HSRamsDocumentRow = {
  id: string
  title: string
  trade: string
  version: number
  status: string
  uploadedAtMs: number | null
  fileURL: string | null
  fileName: string | null
  reviewDateMs: number | null
  attachedDocTitles: string[]
}

export type HSOtherDocumentRow = {
  id: string
  title: string
  trade: string | null
  category: string
  uploadedAtMs: number | null
  fileURL: string | null
  fileName: string | null
  issuableToClient: boolean
}

export type HealthSafetyDocument = {
  talks: HSTalkDocument[]
  issues: HSIssueDocument[]
  /** One per issue and person (`healthSafetySignatureKey`), from the `signatures` array and `signatureRecords`. */
  signatures: HSSignatureDocument[]
  ramsDocuments: HSRamsDocumentRow[]
  otherDocuments: HSOtherDocumentRow[]
  updatedAtMs: number | null
}

/**
 * The settings document of a job's health & safety data: `healthSafety_{projects|smallWorks}_{KEY}`, KEY the job's
 * stored document id upper-cased (`deadlineProjectKey`, the same key rule as `deadlinesDocumentId`; what iOS has
 * always written). Never built by parsing the id as a UUID, so a non-UUID job id works.
 */
export function healthSafetyDocumentId(jobId: unknown, isSmallWorks: boolean): string {
  return `healthSafety_${isSmallWorks ? 'smallWorks' : 'projects'}_${deadlineProjectKey(jobId)}`
}

/**
 * Settings document ids to read for a job's health & safety data, written first: `healthSafetyDocumentId`, then the
 * stored-case id older web builds wrote when it differs. Readers merge them (`foldHealthSafetySignatures` keeps every
 * signature); writers write `healthSafetyDocumentId`.
 */
export function healthSafetyDocumentIds(jobId: unknown, isSmallWorks: boolean): string[] {
  const shared = healthSafetyDocumentId(jobId, isSmallWorks)
  const stored = `healthSafety_${isSmallWorks ? 'smallWorks' : 'projects'}_${text(jobId)}`
  return stored === shared || !text(jobId) ? [shared] : [shared, stored]
}

/**
 * 1.198.0: what every app says when a save on a job's Health & Safety page is refused because the document would be over
 * Firestore's 1 MiB (`invalid-argument`, and the message names the bytes), instead of Firestore's own words. Nothing of
 * that save is stored, and trying again gives the same answer.
 */
export const HEALTH_SAFETY_PAGE_FULL_MESSAGE = "This job's Health & Safety page is full. Nothing was saved. Please contact support."

/** Field holding one map entry per signer (1.8.0): `signatureRecords.{healthSafetySignatureKey}`. */
export const HS_SIGNATURE_RECORDS_FIELD = 'signatureRecords'

/**
 * The key of one person's signature on one issue: `{issueId}__{userId}`, both lower case, with any character a
 * Firestore field name segment should not carry replaced by `_`. Two signers never share a key, so concurrent
 * signatures never overwrite each other.
 */
export function healthSafetySignatureKey(issueId: unknown, userId: unknown): string {
  const clean = (value: unknown) => normalizeDocumentId(value).replace(/[^a-z0-9\-]/g, '_')
  const issue = clean(issueId)
  const user = clean(userId)
  return issue && user ? `${issue}__${user}` : ''
}

/** One stored toolbox talk (a job's own, or one in a platform library document). */
export function parseHealthSafetyTalk(row: Record<string, unknown>): HSTalkDocument | null {
  const id = text(row.id) || text(row.referenceCode) || text(row.ref)
  if (!id) return null
  const trades = textList(row.trades)
  return {
    id,
    referenceCode: optionalText(row.referenceCode) ?? optionalText(row.ref),
    title: text(row.title),
    category: text(row.category) || 'general',
    isGeneral: documentBool(row.isGeneral) ?? trades.length === 0,
    trades,
    purpose: text(row.purpose),
    keyPoints: textList(row.keyPoints),
    source: text(row.source) || 'library',
    status: text(row.status).toLowerCase() === 'draft' ? 'draft' : 'approved',
    version: documentNumber(row.version) ?? 1,
    ownerOrganizationId: optionalText(row.ownerOrganizationId),
    fileURL: optionalText(row.fileURL),
    updatedAtMs: documentInstantMs(row.updatedAt),
  }
}

function parseIssue(row: Record<string, unknown>, projectId: string, zone: string): HSIssueDocument | null {
  const id = text(row.id)
  if (!id) return null
  const weekCommencingMs = documentInstantMs(row.weekCommencing)
  return {
    id,
    projectId: text(row.projectId) || projectId,
    talkId: text(row.talkId),
    weekCommencingMs,
    weekCommencingDayKey: typedDayKey(row.weekCommencing, zone),
    issuedByUserId: text(row.issuedByUserId),
    issuedAtMs: documentInstantMs(row.issuedAt),
    publishAtMs: documentInstantMs(row.publishAt),
    recipientUserIds: idList(row.recipientUserIds),
    status: normalizeHSIssueStatus(row.status),
    ramsDocumentId: optionalText(row.ramsDocumentId),
  }
}

function parseSignature(row: Record<string, unknown>): HSSignatureDocument | null {
  const issueId = text(row.issueId)
  const userId = text(row.userId)
  if (!issueId || !userId) return null
  return {
    id: text(row.id) || healthSafetySignatureKey(issueId, userId),
    issueId,
    userId,
    status: normalizeHSSignatureStatus(row.status),
    readConfirmed: documentBool(row.readConfirmed) === true,
    signatureImageBase64: optionalText(row.signatureImageBase64),
    signatureImageId: optionalText(row.signatureImageId),
    signedAtMs: documentInstantMs(row.signedAt),
    reminderSentAtMs: documentInstantMs(row.reminderSentAt),
  }
}

/**
 * Two copies of one person's signature: a signed copy wins; otherwise the later one. A winner without a picture takes the
 * other copy's; one whose picture is in its own document never takes another signing's.
 */
function richerSignature(a: HSSignatureDocument, b: HSSignatureDocument): HSSignatureDocument {
  let winner: HSSignatureDocument
  if (a.status === 'signed' && b.status !== 'signed') winner = a
  else if (b.status === 'signed' && a.status !== 'signed') winner = b
  else {
    const at = a.signedAtMs ?? a.reminderSentAtMs ?? 0
    const bt = b.signedAtMs ?? b.reminderSentAtMs ?? 0
    winner = bt >= at ? b : a
  }
  const other = winner === a ? b : a
  return {
    ...winner,
    id: a.id || b.id,
    readConfirmed: winner.readConfirmed || (winner.status === 'signed' && other.readConfirmed),
    ...(winner.signatureImageBase64 || winner.signatureImageId
      ? {}
      : { signatureImageBase64: other.signatureImageBase64, signatureImageId: other.signatureImageId }),
    signedAtMs: winner.signedAtMs ?? other.signedAtMs,
    reminderSentAtMs: Math.max(winner.reminderSentAtMs ?? 0, other.reminderSentAtMs ?? 0) || null,
  }
}

/**
 * Fold signature rows (from any number of copies) to one per issue and person, `richerSignature` deciding. The id
 * of the first row seen is kept.
 */
export function foldHealthSafetySignatures(
  signatures: ReadonlyArray<HSSignatureDocument>
): HSSignatureDocument[] {
  const byKey = new Map<string, HSSignatureDocument>()
  for (const signature of signatures || []) {
    const key = healthSafetySignatureKey(signature.issueId, signature.userId)
    if (!key) continue
    const existing = byKey.get(key)
    byKey.set(key, existing ? { ...richerSignature(existing, signature), id: existing.id } : signature)
  }
  return [...byKey.values()].sort((a, b) => (b.signedAtMs ?? 0) - (a.signedAtMs ?? 0))
}

export type HealthSafetySignaturePicture = {
  /** `here`: in the record; `elsewhere`: in the document at `path`, to be loaded; `none`: not signed, or signed without one. */
  state: 'here' | 'elsewhere' | 'none'
  /** The picture (PNG, base64), only when `here`. */
  base64: string | null
  /** The picture's document under `organizations/{orgId}/`, only when `elsewhere`; its field is `signatureImageBase64`. */
  path: string | null
}

/**
 * `settings/{signatureImageId}` when that is a picture of this very issue, else null, so no record can make an app open or
 * delete any other document. The id is `healthSafetyDocumentId` + `_signature_{issue}__{signer}_{signedAtMs}`.
 */
function signaturePicturePath(issueId: unknown, signatureImageId: unknown): string | null {
  const id = text(signatureImageId)
  const issue = healthSafetySignatureKey(issueId, 'x').slice(0, -1)
  const known = /^healthSafety_(projects|smallWorks)_[^/]+$/.test(id) && issue !== '' && id.includes(`_signature_${issue}`)
  return known ? `settings/${id}` : null
}

/**
 * 1.198.0: where the picture of one signature is. An app that shows it, or puts it in a PDF or a zip, loads an `elsewhere`
 * picture first, shows it as not loaded yet until then, and never as a signature without a picture. A document that is
 * not there is a signature without one.
 */
export function healthSafetySignaturePicture(
  signature: Partial<Pick<HSSignatureDocument, 'issueId' | 'signatureImageBase64' | 'signatureImageId'>> & { status?: unknown } | null | undefined
): HealthSafetySignaturePicture {
  const none: HealthSafetySignaturePicture = { state: 'none', base64: null, path: null }
  if (normalizeHSSignatureStatus(signature?.status) !== 'signed') return none
  const base64 = optionalText(signature?.signatureImageBase64)
  if (base64) return { state: 'here', base64, path: null }
  const path = signaturePicturePath(signature?.issueId, signature?.signatureImageId)
  return path ? { state: 'elsewhere', base64: null, path } : none
}

/**
 * 1.198.0: the picture of a signature on a toolbox talk or RAMS (timesheet signatures have no such limits). A job's
 * signatures are in one document of at most 1 MiB, so every app sends: the ink alone, cut to it, its shape kept, at most
 * `maxWidth` x `maxHeight` pixels and never made larger; the app's own ink colour on a clear background; each pixel's
 * strength one of `levels` even steps from clear to full; a PNG of either kind (32-bit or palette). When its base64 is
 * still longer than `maxBase64Length`, the same with fewer pixels.
 */
export function healthSafetySignatureImageSpec(): { maxWidth: number; maxHeight: number; levels: number; maxBase64Length: number } {
  return { maxWidth: 280, maxHeight: 90, levels: 4, maxBase64Length: 6000 }
}

/**
 * Read one health & safety document (`settings/healthSafety_{projects|smallWorks}_{jobId}`, and the web copy at
 * `{projects|smallWorks}/{jobId}/healthSafety/data`). Rows keep their stored ids; an issue keeps an unknown status as
 * awaiting; signatures come from the `signatures` array and the per-signer `signatureRecords` map, folded to one per
 * issue and person (a signed copy always wins). Never throws.
 */
export function parseHealthSafetyDocument(
  data: Record<string, unknown> | null | undefined,
  options?: { projectId?: string | null; timeZone?: string | null } | null
): HealthSafetyDocument {
  const row = record(data)
  const zone = zoneOrLondon(options?.timeZone)
  const projectId = text(options?.projectId)
  const signatures: HSSignatureDocument[] = []
  for (const entry of rows(row.signatures)) {
    const parsed = parseSignature(entry)
    if (parsed) signatures.push(parsed)
  }
  for (const entry of Object.values(record(row[HS_SIGNATURE_RECORDS_FIELD]))) {
    const parsed = parseSignature(record(entry))
    if (parsed) signatures.push(parsed)
  }
  const byUploaded = <T extends { uploadedAtMs: number | null }>(list: T[]) =>
    list.sort((a, b) => (b.uploadedAtMs ?? 0) - (a.uploadedAtMs ?? 0))
  return {
    talks: rows(row.talks).map(parseHealthSafetyTalk).filter((talk): talk is HSTalkDocument => talk !== null),
    issues: rows(row.issues)
      .map((entry) => parseIssue(entry, projectId, zone))
      .filter((issue): issue is HSIssueDocument => issue !== null)
      .sort((a, b) => (b.issuedAtMs ?? 0) - (a.issuedAtMs ?? 0)),
    signatures: foldHealthSafetySignatures(signatures),
    ramsDocuments: byUploaded(
      rows(row.ramsDocuments)
        .filter((entry) => text(entry.id))
        .map((entry) => ({
          id: text(entry.id),
          title: text(entry.title) || 'Untitled RAMS',
          trade: text(entry.trade) || 'General',
          version: documentNumber(entry.version) ?? 1,
          status: text(entry.status) || 'live',
          uploadedAtMs: documentInstantMs(entry.uploadedAt),
          fileURL: optionalText(entry.fileURL),
          fileName: optionalText(entry.fileName),
          reviewDateMs: documentInstantMs(entry.reviewDate),
          attachedDocTitles: textList(entry.attachedDocTitles),
        }))
    ),
    otherDocuments: byUploaded(
      rows(row.otherDocuments)
        .filter((entry) => text(entry.id))
        .map((entry) => ({
          id: text(entry.id),
          title: text(entry.title) || 'Untitled H&S doc',
          trade: optionalText(entry.trade),
          category: text(entry.category) || 'trade',
          uploadedAtMs: documentInstantMs(entry.uploadedAt),
          fileURL: optionalText(entry.fileURL),
          fileName: optionalText(entry.fileName),
          issuableToClient: documentBool(entry.issuableToClient) === true,
        }))
    ),
    updatedAtMs: documentInstantMs(row.updatedAt),
  }
}

/** The status an issue takes from its signatures: complete when every recipient signed; a complete issue with an unsigned row is awaiting again. Scheduled stays scheduled. */
export function healthSafetyIssueStatus(
  issue: Pick<HSIssueDocument, 'id' | 'status' | 'recipientUserIds'>,
  signatures: ReadonlyArray<Pick<HSSignatureDocument, 'issueId' | 'userId' | 'status'>>
): HSIssueStatus {
  const own = (signatures || []).filter((row) => normalizeDocumentId(row.issueId) === normalizeDocumentId(issue.id))
  const signed = new Set(own.filter((row) => row.status === 'signed').map((row) => normalizeDocumentId(row.userId)))
  const wanted = new Set([
    ...(issue.recipientUserIds || []).map(normalizeDocumentId),
    ...own.map((row) => normalizeDocumentId(row.userId)),
  ])
  wanted.delete('')
  if (wanted.size > 0 && [...wanted].every((id) => signed.has(id))) return 'complete'
  return issue.status === 'scheduled' ? 'scheduled' : 'awaiting'
}

export type HealthSafetySignatureWrite = {
  /** Field path segments of the per-signer entry: `['signatureRecords', key]` (a field-path update, never a merge-set). */
  fieldPath: [string, string]
  /** The signature row stored at that path (instants pass through as given). */
  value: Record<string, unknown>
  /** The same row without its picture (1.198.0), for an `arrayUnion` onto `signatures` so builds that read only the array see it. */
  arrayRow: Record<string, unknown>
}

/**
 * One person signing one issue (§1, 1.8.0; a reminder is `toolboxTalkReminder`, §39, which never writes the whole
 * entry). Written as a field-path update of
 * `signatureRecords.{key}` (plus an `arrayUnion` of the row onto `signatures` for older builds) in one `update` — never
 * by rewriting the `signatures` array. Concurrent signers write different keys, and a whole-document merge-save from
 * an older build never names `signatureRecords`, so it cannot remove a signature. Null without an issue or user id.
 */
export function healthSafetySignatureWriteFields(input: {
  issueId: unknown
  userId: unknown
  /** Stored id of the pending row, when there is one (kept so tracking screens match it). */
  signatureId?: unknown
  status?: unknown
  readConfirmed?: boolean
  signatureImageBase64?: string | null
  signedAt?: unknown
  reminderSentAt?: unknown
}): HealthSafetySignatureWrite | null {
  const issueId = text(input?.issueId)
  const userId = text(input?.userId)
  const key = healthSafetySignatureKey(issueId, userId)
  if (!key) return null
  const status = normalizeHSSignatureStatus(input?.status ?? 'signed')
  const value: Record<string, unknown> = {
    id: text(input?.signatureId) || key,
    issueId,
    userId,
    status,
    readConfirmed: input?.readConfirmed ?? status === 'signed',
  }
  if (input?.signedAt != null) value.signedAt = input.signedAt
  if (input?.reminderSentAt != null) value.reminderSentAt = input.reminderSentAt
  const arrayRow = { ...value }
  if (text(input?.signatureImageBase64)) value.signatureImageBase64 = text(input?.signatureImageBase64)
  return { fieldPath: [HS_SIGNATURE_RECORDS_FIELD, key], value, arrayRow }
}

export const HEALTH_SAFETY_ARRAY_FIELDS = ['talks', 'issues', 'signatures', 'ramsDocuments', 'otherDocuments'] as const

/**
 * A whole-list health & safety save (issuing a talk, adding a document): `{ set, remove }` for the five arrays only.
 * Each next row is laid over its stored row by id, so fields the other app writes are kept; an issue status is
 * written as `HS_ISSUE_STATUS_STORED`; an empty list never replaces a stored non-empty one (an empty or failed load);
 * an unchanged array is not written; `signatureRecords` is never touched (signing uses
 * `healthSafetySignatureWriteFields`). The app adds `updatedAt`. A stored row the caller does not send is dropped,
 * unless it asks for `keepStoredRows` (1.165.0).
 */
export type HealthSafetyArrayField = (typeof HEALTH_SAFETY_ARRAY_FIELDS)[number]

/** File link fields on health & safety rows that a blank value never clears (1.16.1). */
export const HEALTH_SAFETY_FILE_FIELDS = ['fileURL', 'fileName'] as const

/**
 * 1.16.1: one list of health & safety rows read from two copies of the same data (the job's nested copy and the
 * `settings/healthSafety_*` document, or the two settings ids of `healthSafetyDocumentIds`): one row per id, the
 * `primary` copy first; when only one copy of a row has a non-blank `fileURL`, that copy is kept (with `fileName`
 * from the same copy), so a copy that lost its link never hides the download.
 */
export function mergeHealthSafetyRowCopies(
  primary: ReadonlyArray<Record<string, unknown>> | null | undefined,
  secondary: ReadonlyArray<Record<string, unknown>> | null | undefined
): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  const index = new Map<string, number>()
  for (const row of [...rows(primary), ...rows(secondary)]) {
    const key = normalizeDocumentId(row.id)
    if (!key) continue
    const at = index.get(key)
    if (at === undefined) {
      index.set(key, out.length)
      out.push(row)
      continue
    }
    if (!text(out[at].fileURL) && text(row.fileURL)) out[at] = row
  }
  return out
}

export function healthSafetyDocumentWriteFields(
  stored: Record<string, unknown> | null | undefined,
  next: Partial<Record<HealthSafetyArrayField, ReadonlyArray<Record<string, unknown>>>>,
  options?: {
    /**
     * 1.9.0: the row ids the user deliberately removed in this save, per array. An empty list replaces a stored
     * non-empty one only when every stored row's id is listed here (deleting the last issue or document); otherwise
     * an empty list is still treated as an empty or failed load and is not written.
     */
    removedIds?: Partial<Record<HealthSafetyArrayField, ReadonlyArray<string>>> | null
    /**
     * 1.165.0: a stored row that is not in `next` stays exactly as it is stored, also one without an id, unless its
     * id is in `removedIds`: a row somebody else saved since is never dropped for not being in the caller's copy.
     * `next` is then only the rows this save adds or changes, never the whole copy: every row sent is written, so an
     * old copy sent whole would put back what others changed or removed. New rows go first, in the order sent; a row
     * already stored keeps its place. Left out: as before, `next` is the whole list.
     */
    keepStoredRows?: boolean | null
  } | null
): DocumentWriteFields {
  const before = record(stored)
  const out: Record<string, unknown> = {}
  for (const field of HEALTH_SAFETY_ARRAY_FIELDS) {
    const list = next?.[field]
    if (!Array.isArray(list)) continue
    const storedRows = rows(before[field])
    const removed = new Set((options?.removedIds?.[field] || []).map(normalizeDocumentId))
    removed.delete('')
    if (list.length === 0 && storedRows.length > 0 && !options?.keepStoredRows) {
      const everyRowRemoved = storedRows.every((row) => removed.has(normalizeDocumentId(row.id)))
      if (!everyRowRemoved) continue
      out[field] = []
      continue
    }
    const byId = new Map<string, Record<string, unknown>>()
    for (const row of storedRows) {
      const key = normalizeDocumentId(row.id)
      if (key) byId.set(key, row)
    }
    const written = list.map((row) => {
      const merged: Record<string, unknown> = { ...(byId.get(normalizeDocumentId(row?.id)) ?? {}) }
      for (const [key, value] of Object.entries(row || {})) {
        if (value === undefined) continue
        // 1.16.1: a blank or missing file link never overwrites a stored one (a web serializer wrote `fileURL: ''`
        // over stored download URLs, so RAMS lost their View link). Replacing a file sends the new non-blank value.
        if (HEALTH_SAFETY_FILE_FIELDS.includes(key as never) && !text(value) && text(merged[key])) continue
        merged[key] = value
      }
      if (field === 'issues') merged.status = HS_ISSUE_STATUS_STORED[normalizeHSIssueStatus(merged.status)]
      if (field === 'signatures') merged.status = normalizeHSSignatureStatus(merged.status)
      return merged
    })
    out[field] = options?.keepStoredRows ? withStoredRows(written, storedRows, removed) : written
  }
  return documentWriteFields(stored ? before : null, out)
}

/** `keepStoredRows`: the stored rows in their order, each sent row in its own place, and the new ones before them. */
function withStoredRows(
  written: ReadonlyArray<Record<string, unknown>>,
  storedRows: ReadonlyArray<Record<string, unknown>>,
  removed: ReadonlySet<string>
): Record<string, unknown>[] {
  const sent = new Map(written.map((row) => [normalizeDocumentId(row.id), row]))
  sent.delete('')
  const placed = new Set<string>()
  const kept: Record<string, unknown>[] = []
  for (const row of storedRows) {
    const id = normalizeDocumentId(row.id)
    if (removed.has(id) || placed.has(id)) continue
    const change = sent.get(id)
    if (change) placed.add(id)
    kept.push(change ?? row)
  }
  const added = written.filter((row) => {
    const id = normalizeDocumentId(row.id)
    return !removed.has(id) && !placed.has(id)
  })
  return [...added, ...kept]
}

/** One removal for `healthSafetySignatureRemovalWrites`: a whole issue, or one recipient of it. */
export type HealthSafetySignatureRemoval = { issueId: unknown; userId?: unknown }

export type HealthSafetySignatureRemovalWrite = {
  /** Field paths to delete (`deleteField()` / `FieldValue.delete()`), one per `signatureRecords` entry, key as stored. */
  removeFieldPaths: Array<[string, string]>
  /** The legacy `signatures` array without the removed rows; null when no array row matched (do not write it). */
  signatures: Record<string, unknown>[] | null
  /**
   * 1.198.0: the pictures of the removed signatures that are documents of their own (`healthSafetySignaturePicture`), as
   * paths under `organizations/{orgId}/`, deleted with this write. A picture a kept row still names is not among them.
   */
  deletePaths: string[]
}

/**
 * 1.9.0: removing a recipient from an issue, or the issue itself, removes that person's (or every) signature for it:
 * a field-path delete of each matching `signatureRecords.{key}` entry (matched by the entry's own `issueId` /
 * `userId`, or by its key, without case) and the `signatures` array without the matching rows. Written in the same
 * `update` as the issue change. Any other signature is never touched. Null when nothing matches.
 */
export function healthSafetySignatureRemovalWrites(
  stored: Record<string, unknown> | null | undefined,
  removals: ReadonlyArray<HealthSafetySignatureRemoval>
): HealthSafetySignatureRemovalWrite | null {
  const row = record(stored)
  const wanted = (removals || [])
    .map((entry) => ({ issue: normalizeDocumentId(entry?.issueId), user: normalizeDocumentId(entry?.userId) }))
    .filter((entry) => entry.issue)
  if (wanted.length === 0) return null
  const matches = (issueId: unknown, userId: unknown) => {
    const issue = normalizeDocumentId(issueId)
    const user = normalizeDocumentId(userId)
    return wanted.some((entry) => entry.issue === issue && (!entry.user || entry.user === user))
  }
  const removeFieldPaths: Array<[string, string]> = []
  const removedPictures = new Set<string>()
  const keptPictures = new Set<string>()
  const picture = (removed: boolean, issueId: unknown, entry: Record<string, unknown>) => {
    const path = signaturePicturePath(issueId, entry.signatureImageId)
    if (path) (removed ? removedPictures : keptPictures).add(path)
  }
  for (const [key, value] of Object.entries(record(row[HS_SIGNATURE_RECORDS_FIELD]))) {
    const entry = record(value)
    let issueId: unknown = entry.issueId
    let userId: unknown = entry.userId
    if (!text(issueId) || !text(userId)) {
      const split = key.split('__')
      if (split.length === 2) {
        issueId = issueId || split[0]
        userId = userId || split[1]
      }
    }
    const removed = matches(issueId, userId)
    if (removed) removeFieldPaths.push([HS_SIGNATURE_RECORDS_FIELD, key])
    picture(removed, issueId, entry)
  }
  const storedSignatures = rows(row.signatures)
  for (const entry of storedSignatures) picture(matches(entry.issueId, entry.userId), entry.issueId, entry)
  const keptSignatures = storedSignatures.filter((entry) => !matches(entry.issueId, entry.userId))
  const signatures = keptSignatures.length === storedSignatures.length ? null : keptSignatures
  if (removeFieldPaths.length === 0 && !signatures) return null
  return { removeFieldPaths, signatures, deletePaths: [...removedPictures].filter((path) => !keptPictures.has(path)) }
}

// MARK: - Variations

export { VARIATION_STATUS_TOKENS, normalizeVariationStatus, type VariationStatusToken } from './variations'

/** 1.52.0: `operatives` × `hoursEach` = `hours` (`variationLabourCrew`; one operative for rows from older builds). */
export type VariationLabourLineDocument = { id: string; idStored: boolean; trade: string; hours: number; operatives: number; hoursEach: number }
/** 1.52.0: `quantityValue` + `unit` beside the text `quantity` (`variationMaterialQuantity`; null / '' when the text is not a quantity). */
export type VariationMaterialLineDocument = {
  id: string
  idStored: boolean
  name: string
  quantity: string
  quantityValue: number | null
  unit: VariationMaterialUnit | ''
}
export type VariationEvidenceDocument = {
  id: string
  idStored: boolean
  fileName: string
  contentType: string
  sizeBytes: number
  storagePath: string
  downloadURL: string
  uploadedByUid: string
  uploadedAtMs: number | null
}

/** One evidence file unlinked from a variation (rulebook §24, 1.27.0): kept so an admin can find and restore it. */
export type VariationRemovedEvidenceDocument = {
  /** The Storage path (`storagePath`), else the stored download URL. */
  path: string
  name: string
  /** The uid of whoever unlinked it. */
  removedBy: string
  removedAtMs: number | null
}

export type VariationDocument = {
  /** The document id (or, in a settings log, the item's `id`), stored case. */
  id: string
  orgId: string
  parentType: 'project' | 'smallWork'
  parentId: string
  parentName: string
  origin: 'app' | 'tracker'
  voNumber: string
  sequence: number
  voNumberLocked: boolean
  numberHistory: Array<{ from: string; to: string; atMs: number | null; byUid: string }>
  heading: string
  description: string
  status: VariationStatusToken
  labour: VariationLabourLineDocument[]
  materials: VariationMaterialLineDocument[]
  /** 1.52.0: custom lines (name, description, quantity × cost). */
  customLines: VariationCustomLineDocument[]
  /** 1.52.0: subcontractor lines (firm, quote number, quantity × cost). */
  subcontractorLines: VariationSubcontractorLineDocument[]
  evidence: VariationEvidenceDocument[]
  /** Recomputed from the lines (the stored counters are ignored when they disagree). */
  totalLabourHours: number
  materialLineCount: number
  evidenceCount: number
  createdByUid: string
  createdByName: string
  createdAtMs: number | null
  updatedByUid: string
  updatedAtMs: number | null
  statusHistory: Array<{ status: string; byUid: string; byName: string; atMs: number | null }>
  submittedAtMs: number | null
  closedAtMs: number | null
  isDeleted: boolean
  /** 1.27.0: evidence unlinked from this variation, oldest first (`variationEvidenceRemovalWriteFields`). */
  removedEvidence: VariationRemovedEvidenceDocument[]
}

/** The id of a variation line stored without one: `derivedRowId(variation id, array, index, content)`. */
export function variationLineId(
  variationId: unknown,
  kind: 'labour' | 'materials' | 'evidence' | 'customLines' | 'subcontractorLines',
  index: number,
  row: Record<string, unknown> | null | undefined
): string {
  const line = record(row)
  if (kind === 'customLines' || kind === 'subcontractorLines') return variationExtraLineId(variationId, kind, index, line)
  const content =
    kind === 'labour'
      ? [text(line.trade), String(documentNumber(line.hours) ?? 0)]
      : kind === 'materials'
        ? [text(line.name), text(line.quantity)]
        : [text(line.storagePath), text(line.downloadURL), text(line.fileName)]
  return derivedRowId(variationId, kind, index, content)
}

/**
 * Read one variation (`variations/{id}`, a `settings/variationItem_{id}` document, or one entry of a settings log's
 * `items`). Null without an id. Lines with any content are kept (a labour line with a trade or hours, a material with
 * a name or quantity, evidence with a storage path or URL); a line without an id gets `variationLineId`. Counters
 * are recomputed from the lines.
 */
export function parseVariationDocument(
  docId: string,
  data: Record<string, unknown> | null | undefined
): VariationDocument | null {
  const row = record(data)
  const id = text(docId) || text(row.id)
  if (!id) return null
  const labour: VariationLabourLineDocument[] = []
  for (const [index, entry] of (Array.isArray(row.labour) ? row.labour : []).entries()) {
    const line = record(entry)
    const trade = text(line.trade)
    const hours = documentNumber(line.hours) ?? 0
    if (!trade && !hours) continue
    const crew = variationLabourCrew(line)
    labour.push({ id: text(line.id) || variationLineId(id, 'labour', index, line), idStored: Boolean(text(line.id)), trade, hours, operatives: crew.operatives, hoursEach: crew.hoursEach })
  }
  const materials: VariationMaterialLineDocument[] = []
  for (const [index, entry] of (Array.isArray(row.materials) ? row.materials : []).entries()) {
    const line = record(entry)
    const name = text(line.name)
    const q = variationMaterialQuantity(line)
    if (!name && !q.quantity) continue
    materials.push({ id: text(line.id) || variationLineId(id, 'materials', index, line), idStored: Boolean(text(line.id)), name, quantity: q.quantity, quantityValue: q.quantityValue, unit: q.unit })
  }
  const evidence: VariationEvidenceDocument[] = []
  for (const [index, entry] of (Array.isArray(row.evidence) ? row.evidence : []).entries()) {
    const line = record(entry)
    const storagePath = text(line.storagePath)
    const downloadURL = text(line.downloadURL)
    if (!storagePath && !downloadURL) continue
    evidence.push({
      id: text(line.id) || variationLineId(id, 'evidence', index, line),
      idStored: Boolean(text(line.id)),
      fileName: text(line.fileName) || 'file',
      contentType: text(line.contentType),
      sizeBytes: documentNumber(line.sizeBytes) ?? 0,
      storagePath,
      downloadURL,
      uploadedByUid: text(line.uploadedByUid),
      uploadedAtMs: documentInstantMs(line.uploadedAt),
    })
  }
  const totalLabourHours = Math.round(labour.reduce((sum, line) => sum + (Number.isFinite(line.hours) ? line.hours : 0), 0) * 100) / 100
  return {
    id,
    orgId: documentOrganizationId(row.orgId) ?? documentOrganizationId(row.organizationId) ?? '',
    parentType: text(row.parentType) === 'smallWork' ? 'smallWork' : 'project',
    parentId: text(row.parentId),
    parentName: text(row.parentName),
    origin: text(row.origin) === 'tracker' ? 'tracker' : 'app',
    voNumber: text(row.voNumber),
    sequence: Math.trunc(documentNumber(row.sequence) ?? 0),
    voNumberLocked: documentBool(row.voNumberLocked) === true,
    numberHistory: rows(row.numberHistory).map((entry) => ({
      from: text(entry.from),
      to: text(entry.to),
      atMs: documentInstantMs(entry.at),
      byUid: text(entry.byUid),
    })),
    heading: text(row.heading),
    description: typeof row.description === 'string' ? row.description : '',
    status: normalizeVariationStatus(row.status),
    labour,
    materials,
    customLines: parseVariationCustomLines(id, row.customLines),
    subcontractorLines: parseVariationSubcontractorLines(id, row.subcontractorLines),
    evidence,
    totalLabourHours,
    materialLineCount: materials.length,
    evidenceCount: evidence.length,
    createdByUid: text(row.createdByUid),
    createdByName: text(row.createdByName),
    createdAtMs: documentInstantMs(row.createdAt),
    updatedByUid: text(row.updatedByUid),
    updatedAtMs: documentInstantMs(row.updatedAt),
    statusHistory: rows(row.statusHistory).map((entry) => ({
      status: text(entry.status),
      byUid: text(entry.byUid),
      byName: text(entry.byName),
      atMs: documentInstantMs(entry.at),
    })),
    submittedAtMs: documentInstantMs(row.submittedAt),
    closedAtMs: documentInstantMs(row.closedAt),
    isDeleted: documentBool(row.isDeleted) === true,
    removedEvidence: parseRemovedEvidence(row.removedEvidence),
  }
}

function parseRemovedEvidence(value: unknown): VariationRemovedEvidenceDocument[] {
  const out: VariationRemovedEvidenceDocument[] = []
  for (const entry of rows(value)) {
    const path = text(entry.path)
    if (!path) continue
    out.push({ path, name: text(entry.name) || 'file', removedBy: text(entry.removedBy), removedAtMs: documentInstantMs(entry.removedAt) })
  }
  return out
}

/**
 * Unlinking one evidence file from a variation (rulebook §24, 1.27.0, owner decision 4). A partial update of the
 * variation (`variations/{id}` and its `settings/variationItem_{id}` copy):
 *   - `evidence`: the stored list without the entry whose id (`parseVariationDocument`, so an entry stored without an
 *     id is matched by its `variationLineId`) is `evidenceId`; every other entry exactly as stored;
 *   - `evidenceCount`: the new length (written with the list, `VARIATION_EVIDENCE_WRITE_GROUP`);
 *   - `removedEvidence`: the stored list plus `{ path, name, removedBy, removedAt }` — `path` the entry's Storage path
 *     (else its download URL), `removedAt` passed through as given (each app's timestamp). Nothing is ever taken off
 *     this list, so an admin can find the file in Storage and restore it (the object is kept unless
 *     `fileDeletePermission` allowed deleting it; a deleted object is kept by the bucket's soft delete for
 *     `FILE_RECOVERY_RETENTION_DAYS`).
 * Null when `evidenceId` is not on the variation. Never rewrites any other field.
 */
export function variationEvidenceRemovalWriteFields(
  stored: Record<string, unknown> | null | undefined,
  input: { evidenceId: unknown; removedBy: unknown; removedAt: unknown; variationId?: unknown }
): { set: { evidence: unknown[]; evidenceCount: number; removedEvidence: Record<string, unknown>[] } } | null {
  const row = record(stored)
  const evidenceId = text(input?.evidenceId)
  if (!evidenceId) return null
  const variationId = text(input?.variationId) || text(row.id)
  const raw = Array.isArray(row.evidence) ? row.evidence : []
  let removed: Record<string, unknown> | null = null
  const kept: unknown[] = []
  for (const [index, entry] of raw.entries()) {
    const line = record(entry)
    const hasFile = Boolean(text(line.storagePath) || text(line.downloadURL))
    const id = text(line.id) || variationLineId(variationId, 'evidence', index, line)
    if (!removed && hasFile && id === evidenceId) {
      removed = line
      continue
    }
    kept.push(entry)
  }
  if (!removed) return null
  const removedEvidence = rows(row.removedEvidence).map((entry) => ({ ...entry }))
  removedEvidence.push({
    path: text(removed.storagePath) || text(removed.downloadURL),
    name: text(removed.fileName) || 'file',
    removedBy: text(input?.removedBy),
    removedAt: input?.removedAt ?? null,
  })
  const evidenceCount = kept.filter((entry) => {
    const line = record(entry)
    return Boolean(text(line.storagePath) || text(line.downloadURL))
  }).length
  return { set: { evidence: kept, evidenceCount, removedEvidence } }
}

/**
 * Who sees a variation's removed evidence (rulebook §24, 1.27.0): admins and super admins of the organisation outside
 * operative mode — the people who can restore a file. Managers and operatives never see the list.
 */
export function canViewRemovedEvidence(role: { isSuperAdmin?: boolean | null; isAdmin?: boolean | null; isOperativeMode?: boolean | null } | null | undefined): boolean {
  if (!role || role.isOperativeMode === true) return false
  return role.isSuperAdmin === true || role.isAdmin === true
}

/** The heading over that list: "Removed evidence (n)". */
export function removedEvidenceHeading(count: unknown): string {
  const n = typeof count === 'number' && Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0
  return `Removed evidence (${n})`
}

export const VARIATION_LABOUR_WRITE_GROUP = ['labour', 'totalLabourHours'] as const
export const VARIATION_MATERIALS_WRITE_GROUP = ['materials', 'materialLineCount'] as const
export const VARIATION_EVIDENCE_WRITE_GROUP = ['evidence', 'evidenceCount'] as const
export const VARIATION_STATUS_WRITE_GROUP = ['status', 'statusHistory', 'voNumberLocked', 'submittedAt', 'closedAt'] as const
export const VARIATION_NUMBER_WRITE_GROUP = ['voNumber', 'sequence', 'numberHistory'] as const
/** 1.52.0: the two new line lists are written whole, each on its own (no stored counter). */
export const VARIATION_CUSTOM_LINES_WRITE_GROUP = ['customLines'] as const
export const VARIATION_SUBCONTRACTOR_LINES_WRITE_GROUP = ['subcontractorLines'] as const

/**
 * Partial update of a variation (`variations/{id}` and its `settings/variationItem_{id}` copy) (§1): only changed
 * fields; each line list with its counter, the status with its history, lock and stamps, and the number with its
 * sequence and history are written together. `id`, `orgId`, `organizationId`, `createdAt`, `createdByUid`,
 * `createdByName`, `origin`, `parentId` and `parentType` are never rewritten.
 *
 * `stored` (1.198.0): the document as it is stored now, read in the transaction that writes the answer. A changed line
 * list is then laid over the stored one (`variationLinesOverStored`), so a line somebody else added since `before` was
 * opened stays. Without it a changed list replaces the stored one whole.
 */
export function variationWriteFields(
  before: Record<string, unknown> | null | undefined,
  next: Record<string, unknown>,
  stored?: Record<string, unknown> | null
): DocumentWriteFields {
  const write = documentWriteFields(before, next, {
    together: [
      VARIATION_LABOUR_WRITE_GROUP,
      VARIATION_MATERIALS_WRITE_GROUP,
      VARIATION_EVIDENCE_WRITE_GROUP,
      VARIATION_STATUS_WRITE_GROUP,
      VARIATION_NUMBER_WRITE_GROUP,
      VARIATION_CUSTOM_LINES_WRITE_GROUP,
      VARIATION_SUBCONTRACTOR_LINES_WRITE_GROUP,
    ],
    createOnly: ['id', 'orgId', 'organizationId', 'createdAt', 'createdByUid', 'createdByName', 'origin', 'parentId', 'parentType'],
  })
  return stored ? { ...write, set: variationLinesOverStored(write.set, before, next, stored) } : write
}

/** A line's own fields, always taken together from one person, so hours never stand beside another person's crew. */
const VARIATION_LINE_FIELDS = {
  labour: ['trade', 'hours', 'operatives', 'hoursEach'],
  materials: ['name', 'quantity', 'quantityValue', 'unit'],
  customLines: ['name', 'description', 'quantity', 'cost'],
  subcontractorLines: ['subcontractorId', 'name', 'quoteNumber', 'quantity', 'cost'],
} as const

/**
 * The line lists of an edit (`set`) laid over the stored ones (`rowsOverStored`): a line this person added is added, one
 * they changed is changed by its id, one they took off goes; every other line stays as it is stored now. A line two
 * people changed is the last one's. A stored line without an id is known by its `variationLineId` and gets it, because
 * its place in the list may be another one after this save. The stored counters follow the lists as they are written.
 */
function variationLinesOverStored(
  set: Record<string, unknown>,
  before: Record<string, unknown> | null | undefined,
  next: Record<string, unknown>,
  stored: Record<string, unknown>
): Record<string, unknown> {
  const id = text(next.id) || text(before?.id) || text(stored.id)
  const out = { ...set }
  for (const kind of Object.keys(VARIATION_LINE_FIELDS) as Array<keyof typeof VARIATION_LINE_FIELDS>) {
    if (!(kind in set)) continue
    const list = (value: unknown) =>
      (Array.isArray(value) ? value : []).map((entry, index) =>
        isRow(entry) ? { ...entry, id: text(entry.id) || variationLineId(id, kind, index, entry) } : entry
      )
    const lines = (value: unknown) => list(value).filter(isRow) as Array<Record<string, unknown> & { id: string }>
    const changed = (line: Record<string, unknown>, opened: Record<string, unknown> | null) =>
      !opened || VARIATION_LINE_FIELDS[kind].some((field) => (line[field] ?? null) !== (opened[field] ?? null))
    out[kind] = rowsOverStored({
      stored: list(stored[kind]),
      opened: lines(before?.[kind]),
      saved: lines(next[kind]),
      idsOf: (line) => [text(line.id)],
      changed,
      write: (line, opened, now) => {
        if (!now) return line
        if (!changed(line, opened)) return now
        const kept = Object.fromEntries(Object.entries(now).filter(([field]) => !(VARIATION_LINE_FIELDS[kind] as readonly string[]).includes(field)))
        return { ...kept, ...line, id: now.id }
      },
    })
  }
  const counters = parseVariationDocument(id || 'variation', out)!
  if ('labour' in set) out.totalLabourHours = counters.totalLabourHours
  if ('materials' in set) out.materialLineCount = counters.materialLineCount
  return out
}

/**
 * One row of a renumbering (the tracker's `applyNumbering`): the fields to update on that variation. `sequence` only
 * when it changes; `voNumber` with `numberHistory` (stored history plus one `{ from, to, at, byUid }` entry) only when
 * the number changes. A locked number (submitted / closed under `lockSubmitted`) is never changed. Null when nothing
 * changes. `at` passes through as given.
 */
export function variationRenumberWriteFields(input: {
  stored: Record<string, unknown> | null | undefined
  to: unknown
  sequence: unknown
  at: unknown
  byUid: unknown
  /** `resequenceAll` may change a locked number; `lockSubmitted` (default) may not. */
  numberingMode?: unknown
}): { set: Record<string, unknown> } | null {
  const row = record(input?.stored)
  const from = text(row.voNumber)
  const to = text(input?.to)
  const sequence = Math.trunc(documentNumber(input?.sequence) ?? NaN)
  // 1.63.0: the status pins the number (`variationIsPinned`); a lock left on a reopened (Open) variation does not.
  const locked = variationIsPinned(row) && text(input?.numberingMode) !== 'resequenceAll'
  const set: Record<string, unknown> = {}
  if (Number.isFinite(sequence) && sequence !== Math.trunc(documentNumber(row.sequence) ?? NaN)) set.sequence = sequence
  if (to && to !== from && !locked) {
    set.voNumber = to
    set.numberHistory = [
      ...(Array.isArray(row.numberHistory) ? row.numberHistory : []),
      { from, to, at: input?.at, byUid: text(input?.byUid) },
    ]
  }
  return Object.keys(set).length > 0 ? { set } : null
}

/**
 * 1.107.0 (§22, owner decision 7 Dec): the update that changes the number of an open variation to `number` (the
 * `number` of an ok `variationNumberChangeChoice`). `set` is `voNumber`, `numberHistory` (the stored history plus one
 * `{ from, to, at, byUid }` entry, so "was VO-004" and the Excel's previous numbers keep working) and the stamps every
 * variation write carries (`updatedAt` = `at`, `updatedByUid`, and `writeMetadataFields(byUid, platform)`'s
 * `updatedBy` / `updatedFrom`). 1.108.0: and `sequence` when the variation must move to the place its new number
 * belongs (`variationNumberChangeSequence` over `variations` — the STORED variations of the job, removed included, plus
 * any variation shown that is stored only in its settings copies; the same list `variationNumberChangeChoice` gets —
 * and `tracker` `{ prefix, padding }`), so the tracker shows no pending renumber after the change; only this variation's
 * place is written. Without `variations` no `sequence` is written (the 1.107.0 behaviour, which left the bug). Null
 * when the stored variation is Submitted or Closed (`variationIsPinned`) or `number` is blank or already its number.
 * `clearStaleLockFirst` is true when the stored copy still has `voNumberLocked: true` (an Open variation reopened
 * before 1.63.0): the security rules read the STORED lock, so the app first writes `{ voNumberLocked: false }` on its
 * own (as `applyVariationOrder` does for `variationStaleNumberLocks`) and only then this update.
 */
export function variationNumberChangeWriteFields(input: {
  stored: Record<string, unknown> | null | undefined
  number: unknown
  at: unknown
  byUid: unknown
  platform: unknown
  /** 1.108.0: the variation's id (default `stored.id`), to find it in `variations`, without case. */
  variationId?: unknown
  /**
   * 1.108.0: every stored variation of the job, removed included, plus any variation shown that is stored only in its
   * settings copies (1.109.0 wording; the same list `variationNumberChangeChoice` gets).
   */
  variations: ReadonlyArray<VariationRenumberInputRow | null | undefined> | null | undefined
  /** 1.108.0: the tracker's `prefix` and `padding`. */
  tracker?: { prefix?: unknown; padding?: unknown } | null
}): { set: Record<string, unknown>; clearStaleLockFirst: boolean } | null {
  const row = record(input?.stored)
  const to = text(input?.number)
  if (!to || to === text(row.voNumber) || variationIsPinned(row)) return null
  const place = variationNumberChangeSequence({ variations: input?.variations, variationId: input?.variationId ?? row.id, number: to, tracker: input?.tracker })
  const renumber = variationRenumberWriteFields({ stored: row, to, sequence: place ?? row.sequence, at: input?.at, byUid: input?.byUid })
  if (!renumber || renumber.set.voNumber == null) return null
  const set: Record<string, unknown> = {
    voNumber: renumber.set.voNumber,
    ...(renumber.set.sequence != null ? { sequence: renumber.set.sequence } : {}),
    numberHistory: renumber.set.numberHistory,
    updatedAt: input?.at,
    updatedByUid: text(input?.byUid),
    ...(writeMetadataFields(input?.byUid, input?.platform) ?? {}),
  }
  return { set, clearStaleLockFirst: documentBool(row.voNumberLocked) === true }
}

/**
 * 1.107.0 (§22): the tracker write that goes in the SAME transaction as a number change, ALWAYS, so two changes (or a
 * change and a drag) on one job serialise on `variationTrackers/{parentId}`: on a stored tracker the `renumbered`
 * write (`version` + 1, the old editing lock removed); on a job with no tracker document the `enable` create (it reads
 * as on already, 1.63.0; `VO-`, padding 3, version 1, `parentId` / `parentType`). `create` says which: write `set`
 * with a create (transaction `set`) when true, else a partial update with `set` and `remove`.
 */
export function variationNumberChangeTrackerWriteFields(
  stored: Record<string, unknown> | null | undefined,
  input: { parentId: unknown; parentType: unknown; actorUid: unknown; at: unknown }
): DocumentWriteFields & { create: boolean } {
  if (stored) {
    const write = variationTrackerWriteFields(stored, { kind: 'renumbered' })
    return { set: write?.set ?? {}, remove: write?.remove ?? [], create: false }
  }
  const write = variationTrackerWriteFields(null, { kind: 'enable', parentId: input?.parentId, parentType: input?.parentType, actorUid: input?.actorUid, at: input?.at })
  return { set: write?.set ?? {}, remove: [], create: true }
}

export type VariationTrackerDocument = {
  parentId: string
  parentType: 'project' | 'smallWork'
  enabled: boolean
  enabledAtMs: number | null
  enabledByUid: string | null
  numberingMode: 'lockSubmitted' | 'resequenceAll'
  prefix: string
  padding: number
  version: number
  lockedByUid: string | null
  lockedByName: string | null
  lockedAtMs: number | null
  /** 1.52.0: the order is locked — nobody moves or renumbers a variation of the job until it is unlocked. */
  orderLocked: boolean
  orderLockedByUid: string | null
  orderLockedByName: string | null
  orderLockedAtMs: number | null
}

/** Read `variationTrackers/{parentId}`. A missing document is an enabled tracker (1.63.0; `VO-`, padding 3, version 0). */
export function parseVariationTrackerDocument(
  parentId: string,
  data: Record<string, unknown> | null | undefined
): VariationTrackerDocument {
  const row = record(data)
  const padding = Math.trunc(documentNumber(row.padding) ?? 3)
  return {
    parentId: text(parentId) || text(row.parentId),
    parentType: text(row.parentType) === 'smallWork' ? 'smallWork' : 'project',
    // 1.63.0 (owner decision 17 Nov, A): the tracker is on by default — a job with no tracker document, or a document
    // that never stored `enabled`, reads as on. Only a stored `enabled: false` (turned off) is off. Nothing is written.
    enabled: documentBool(row.enabled) !== false,
    enabledAtMs: documentInstantMs(row.enabledAt),
    enabledByUid: optionalText(row.enabledByUid),
    numberingMode: text(row.numberingMode) === 'resequenceAll' ? 'resequenceAll' : 'lockSubmitted',
    prefix: text(row.prefix) || 'VO-',
    padding: padding >= 1 && padding <= 6 ? padding : 3,
    version: Math.trunc(documentNumber(row.version) ?? 0),
    lockedByUid: optionalText(row.lockedByUid),
    lockedByName: optionalText(row.lockedByName),
    lockedAtMs: documentInstantMs(row.lockedAt),
    orderLocked: documentBool(row.orderLocked) === true,
    orderLockedByUid: optionalText(row.orderLockedByUid),
    orderLockedByName: optionalText(row.orderLockedByName),
    orderLockedAtMs: documentInstantMs(row.orderLockedAt),
  }
}

export const VARIATION_TRACKER_LOCK_FIELDS = ['lockedByUid', 'lockedByName', 'lockedAt'] as const
/** 1.52.0: the stored order lock (`lockOrder` / `unlockOrder`). */
export const VARIATION_TRACKER_ORDER_LOCK_FIELDS = ['orderLocked', 'orderLockedByUid', 'orderLockedByName', 'orderLockedAt'] as const

/** One change to `variationTrackers/{parentId}` (1.9.0). */
export type VariationTrackerAction =
  | { kind: 'enable'; parentId: unknown; parentType: unknown; actorUid: unknown; at: unknown }
  | { kind: 'disable'; parentId?: unknown; parentType?: unknown }
  | { kind: 'lock'; parentId: unknown; parentType: unknown; actorUid: unknown; actorName: unknown; at: unknown }
  | { kind: 'unlock' }
  | { kind: 'mode'; numberingMode: unknown }
  | { kind: 'renumbered' }
  | { kind: 'lockOrder'; parentId: unknown; parentType: unknown; actorUid: unknown; actorName: unknown; at: unknown }
  | { kind: 'unlockOrder' }

/**
 * Writes to `variationTrackers/{parentId}` (1.9.0): `{ set, remove }` of the fields that action changes, written as a
 * partial update (a merge only when `stored` is null, i.e. the document is created). Never a whole-document rewrite
 * from a local copy. `enable` creates the tracker (`lockSubmitted`, `VO-`, padding 3, version 1) or, on an existing
 * one, sets only `enabled` / `enabledAt` / `enabledByUid` and keeps the stored mode, prefix, padding and version
 * (version 0 becomes 1). `lock` sets the three lock fields (and `parentId` / `parentType` on create); `unlock`
 * removes them; `disable` sets `enabled: false` and removes the lock; `mode` sets `numberingMode`; `renumbered`
 * sets `version` to the stored version + 1 and removes the lock (the same transaction as the renumbering). Null when
 * nothing changes. Instants pass through as given; checking who holds the lock stays with the caller.
 */
export function variationTrackerWriteFields(
  stored: Record<string, unknown> | null | undefined,
  action: VariationTrackerAction
): DocumentWriteFields | null {
  const row = stored ? record(stored) : null
  const set: Record<string, unknown> = {}
  const remove: string[] = []
  const removeLock = () => {
    for (const key of VARIATION_TRACKER_LOCK_FIELDS) if (row && row[key] != null) remove.push(key)
  }
  const parentFields = (parentId: unknown, parentType: unknown) => {
    if (row) return
    set.parentId = text(parentId)
    set.parentType = text(parentType) === 'smallWork' ? 'smallWork' : 'project'
  }
  switch (action?.kind) {
    case 'enable': {
      parentFields(action.parentId, action.parentType)
      set.enabled = true
      set.enabledAt = action.at
      set.enabledByUid = text(action.actorUid)
      if (!row) {
        set.numberingMode = 'lockSubmitted'
        set.prefix = 'VO-'
        set.padding = 3
        set.version = 1
      } else if (Math.trunc(documentNumber(row.version) ?? 0) < 1) {
        set.version = 1
      }
      break
    }
    case 'disable':
      // 1.63.0: the tracker is on when nothing is stored, so turning it off on a job with no tracker document creates
      // one with `enabled: false` (and its parent fields).
      if (!row) {
        parentFields(action.parentId, action.parentType)
        set.enabled = false
        break
      }
      if (documentBool(row.enabled) !== false) set.enabled = false
      removeLock()
      break
    case 'lock':
      parentFields(action.parentId, action.parentType)
      set.lockedByUid = text(action.actorUid)
      set.lockedByName = text(action.actorName)
      set.lockedAt = action.at
      break
    case 'unlock':
      removeLock()
      break
    case 'mode': {
      const mode = text(action.numberingMode) === 'resequenceAll' ? 'resequenceAll' : 'lockSubmitted'
      if (!row || text(row.numberingMode) !== mode) set.numberingMode = mode
      break
    }
    case 'renumbered':
      if (!row) return null
      set.version = Math.trunc(documentNumber(row.version) ?? 0) + 1
      removeLock()
      break
    case 'lockOrder':
      // 1.52.0: the stored order lock — the tracker's Lock switch; the security rules refuse every number or
      // sequence change while it is set.
      parentFields(action.parentId, action.parentType)
      set.orderLocked = true
      set.orderLockedByUid = text(action.actorUid)
      set.orderLockedByName = text(action.actorName)
      set.orderLockedAt = action.at
      break
    case 'unlockOrder':
      if (!row) return null
      if (documentBool(row.orderLocked) === true) set.orderLocked = false
      for (const key of VARIATION_TRACKER_ORDER_LOCK_FIELDS) if (key !== 'orderLocked' && row[key] != null) remove.push(key)
      break
    default:
      return null
  }
  return Object.keys(set).length > 0 || remove.length > 0 ? { set, remove } : null
}

export const VARIATION_TRADES_DOCUMENT_ID = 'variationTrades'

/** Read `settings/variationTrades.customTrades`: trimmed, de-duplicated without case, in stored order. */
export function parseVariationTrades(data: Record<string, unknown> | null | undefined): { customTrades: string[] } {
  const seen = new Set<string>()
  const customTrades: string[] = []
  for (const trade of textList(record(data).customTrades)) {
    if (seen.has(trade.toLowerCase())) continue
    seen.add(trade.toLowerCase())
    customTrades.push(trade)
  }
  return { customTrades }
}

/**
 * Saving `settings/variationTrades` (1.9.0): the stored list plus each `add` trade not already there (ignoring
 * case), minus each `remove` trade (ignoring case) — only what the user added or deleted in this action, so a stale
 * list never drops another device's trade. `{ set: { customTrades } }` as a field update (a merge when the document
 * is missing). Null when nothing changes.
 */
export function variationTradesWriteFields(
  stored: Record<string, unknown> | null | undefined,
  change: { add?: ReadonlyArray<string> | null; remove?: ReadonlyArray<string> | null }
): { set: { customTrades: string[] } } | null {
  const before = parseVariationTrades(stored).customTrades
  const removed = new Set((change?.remove || []).map((trade) => text(trade).toLowerCase()).filter(Boolean))
  const next = before.filter((trade) => !removed.has(trade.toLowerCase()))
  const seen = new Set(next.map((trade) => trade.toLowerCase()))
  for (const trade of change?.add || []) {
    const name = text(trade)
    if (!name || seen.has(name.toLowerCase()) || removed.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    next.push(name)
  }
  if (next.length === before.length && next.every((trade, index) => trade === before[index])) return null
  return { set: { customTrades: next } }
}

/** The id of a settings-log variation stored without one: `derivedRowId(parentId, 'items', index, content)`. */
export function variationLogItemId(parentId: unknown, index: number, row: Record<string, unknown> | null | undefined): string {
  const item = record(row)
  return derivedRowId(parentId, 'items', index, [
    text(item.voNumber),
    text(item.heading),
    text(item.parentId),
    String(documentInstantMs(item.createdAt) ?? ''),
  ])
}

/**
 * The entries of a settings log (`settings/variations_{parentId}.items`, an array or a map keyed by id), each with an
 * id: the stored `id`, else the map key, else `variationLogItemId` (1.9.0 — never random).
 */
export function variationLogItems(
  parentId: unknown,
  data: Record<string, unknown> | null | undefined
): Array<{ id: string; idStored: boolean; row: Record<string, unknown> }> {
  const items = record(data).items
  const out: Array<{ id: string; idStored: boolean; row: Record<string, unknown> }> = []
  if (Array.isArray(items)) {
    items.forEach((entry, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return
      const row = entry as Record<string, unknown>
      const stored = text(row.id)
      out.push({ id: stored || variationLogItemId(parentId, index, row), idStored: Boolean(stored), row })
    })
  } else if (items && typeof items === 'object') {
    for (const [key, entry] of Object.entries(items as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
      const row = entry as Record<string, unknown>
      const stored = text(row.id) || text(key)
      out.push({ id: stored, idStored: Boolean(text(row.id)), row })
    }
  }
  return out
}

/** Read every variation in a settings log with `parseVariationDocument`, ids from `variationLogItems`. */
export function parseVariationLogDocument(
  parentId: unknown,
  data: Record<string, unknown> | null | undefined
): VariationDocument[] {
  return variationLogItems(parentId, data)
    .map((item) => parseVariationDocument(item.id, { ...item.row, id: item.id }))
    .filter((row): row is VariationDocument => row !== null)
}

/**
 * Saving one variation into its settings log (1.9.0): `{ set: { items } }` — the stored entries (each given its id
 * from `variationLogItems`, so the derived id is written once), with `entry` laid over the entry of the same id
 * (without case; fields another app wrote are kept) or appended. Never removes another entry and never rewrites the
 * log from a local copy. With no stored document, `set` also carries `parentId`, `parentType`, `organizationId` and
 * `recordType: 'variationLog'` (the app writes it as a merge then). The app adds `updatedAt`.
 */
export function variationLogWriteFields(
  stored: Record<string, unknown> | null | undefined,
  entry: Record<string, unknown>,
  context: { parentId: unknown; parentType?: unknown; organizationId?: unknown }
): { set: Record<string, unknown> } | null {
  const entryId = text(entry?.id)
  if (!entryId) return null
  const items: Record<string, unknown>[] = variationLogItems(context?.parentId, stored).map((item) => ({ ...item.row, id: item.id }))
  const index = items.findIndex((row) => normalizeDocumentId(row.id) === normalizeDocumentId(entryId))
  if (index >= 0) {
    const merged: Record<string, unknown> = { ...items[index] }
    for (const [key, value] of Object.entries(entry)) if (value !== undefined) merged[key] = value
    merged.id = items[index].id
    items[index] = merged
  } else {
    const row: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(entry)) if (value !== undefined) row[key] = value
    items.push(row)
  }
  const set: Record<string, unknown> = { items }
  if (!stored) {
    set.parentId = text(context?.parentId)
    set.parentType = text(context?.parentType) === 'smallWork' ? 'smallWork' : 'project'
    if (text(context?.organizationId)) set.organizationId = text(context?.organizationId)
    set.recordType = 'variationLog'
  }
  return { set }
}

// MARK: - Notifications

/** Legacy types still stored by older iOS builds (no push, no toggle). */
export const LEGACY_NOTIFICATION_TYPES = ['material_added'] as const

/**
 * Every notification type the rulebook knows: the §13 catalogue, the device-push allow-list and the legacy types.
 * An app's type list (the iOS enum) must accept every one of these; a type outside it is still kept as text.
 */
export const KNOWN_NOTIFICATION_TYPES: ReadonlyArray<string> = Array.from(
  new Set<string>([
    ...NOTIFICATION_CATALOG.map((row) => row.type),
    ...DEVICE_PUSH_NOTIFICATION_TYPES,
    ...LEGACY_NOTIFICATION_TYPES,
  ])
).sort()

export function isKnownNotificationType(type: unknown): boolean {
  const key = text(type)
  return Boolean(key) && KNOWN_NOTIFICATION_TYPES.includes(key)
}

export type NotificationDocument = {
  /** Document id, stored case (a non-UUID id is kept). */
  id: string
  organizationId: string | null
  /** As stored (trimmed). An unknown type is kept, never dropped. */
  type: string
  /** In `KNOWN_NOTIFICATION_TYPES`. */
  known: boolean
  title: string
  /** 1.40.0: inbox-only text under the message (never pushed); null when none. */
  detail: string | null
  message: string
  userId: string | null
  actorUserId: string | null
  /** As stored, any shape (a UUID, a day key, a Firebase uid, a job id). */
  relatedId: string | null
  isRead: boolean
  readAtMs: number | null
  createdAtMs: number | null
  requiresPermission: string | null
  deepLinkUserId: string | null
  deepLinkWeekStartMs: number | null
  /** Stored `dayKey`, else `relatedId` when it is a day key. */
  dayKey: string | null
  catalogue: 'projects' | 'smallWorks' | null
  /** `notificationDestination` for `options.role`; null when no role was passed. */
  destination: NotificationDestination | null
}

/**
 * Read one inbox row `organizations/{orgId}/notifications/{id}` (§13). Null only without a document id or a type.
 * Title, message, read state and `createdAt` default (empty, unread, null) instead of dropping the row.
 */
export function parseNotificationDocument(
  docId: string,
  data: Record<string, unknown> | null | undefined,
  options?: { timeZone?: string | null; role?: AccountKind | null; organizationId?: string | null } | null
): NotificationDocument | null {
  const id = text(docId)
  if (!id) return null
  const row = record(data)
  const type = text(row.type)
  if (!type) return null
  const relatedId = optionalText(row.relatedId) ?? (typeof row.relatedId === 'number' ? String(row.relatedId) : null)
  const storedDay = text(row.dayKey)
  const dayKey = DAY_KEY.test(storedDay) ? storedDay : relatedId && DAY_KEY.test(relatedId) ? relatedId : null
  const catalogue = text(row.catalogue) === 'projects' || text(row.catalogue) === 'smallWorks' ? (text(row.catalogue) as 'projects' | 'smallWorks') : null
  const deepLinkUserId = optionalText(row.deepLinkUserId)
  return {
    id,
    organizationId: documentOrganizationId(row.organizationId) ?? optionalText(options?.organizationId),
    type,
    known: isKnownNotificationType(type),
    title: text(row.title),
    message: text(row.message),
    detail: optionalText(row.detail),
    userId: optionalText(row.userId),
    actorUserId: optionalText(row.actorUserId),
    relatedId,
    isRead: documentBool(row.isRead) === true,
    readAtMs: documentInstantMs(row.readAt),
    createdAtMs: documentInstantMs(row.createdAt),
    requiresPermission: optionalText(row.requiresPermission),
    deepLinkUserId,
    deepLinkWeekStartMs: documentInstantMs(row.deepLinkWeekStart),
    dayKey,
    catalogue,
    destination: options?.role
      ? notificationDestination({ type, relatedId, dayKey, catalogue, role: options.role, deepLinkUserId })
      : null,
  }
}

/** Marking a row read: `{ isRead: true }` only (never rewrites the row). Null when it is already read. */
export function notificationReadWriteFields(stored: Record<string, unknown> | null | undefined): { set: { isRead: true } } | null {
  return documentBool(record(stored).isRead) === true ? null : { set: { isRead: true } }
}

/** What a notification's `relatedId` holds (1.9.0, §13). `none`: the row carries no `relatedId` (null). */
export type NotificationRelatedIdKind =
  | 'holidayBooking'
  | 'job'
  | 'variation'
  | 'client'
  | 'user'
  | 'task'
  | 'deadline'
  | 'healthSafetyIssue'
  | 'warningKey'
  | 'paymentDayKey'
  | 'feedbackIdea'
  | 'holidayBookingOrNone'
  | 'overtimeRequest'
  | 'booking'
  | 'none'

/**
 * `relatedId` per notification type (§13). The value is the stored id of that record in its stored case (the two notices
 * of leave booked or removed for someone carry the leave id in upper case, as the iPhone) — never a random id. Timesheet notices identify the sheet with `deepLinkUserId` + `deepLinkWeekStart` (and the dedupe
 * document id), not `relatedId`; a `line_manager_peer_update` about leave carries the holiday booking id.
 */
export const NOTIFICATION_RELATED_ID: Readonly<Record<string, NotificationRelatedIdKind>> = {
  holiday_request_submitted: 'holidayBooking',
  holiday_request_approved: 'holidayBooking',
  holiday_request_declined: 'holidayBooking',
  holiday_cancelled_by_manager: 'holidayBooking',
  holiday_booked_for_you: 'holidayBooking',
  timesheet_pending_manager_signoff: 'none',
  timesheet_signed_by_manager: 'none',
  // 1.54.0: identified by deepLinkUserId + dayKey (the pay run's first day), like the other timesheet notices.
  timesheet_bookings_changed: 'none',
  // 1.55.0: identified by deepLinkUserId + dayKey (the pay run's first day); the period page opens the latest version.
  timesheet_revision_to_sign: 'none',
  // 1.78.0: the payday of the pay run the reminder is about.
  timesheet_signoff_reminder: 'paymentDayKey',
  line_manager_peer_update: 'holidayBookingOrNone',
  timesheet_submission_reminder: 'paymentDayKey',
  material_order_placed: 'job',
  material_order_created: 'job',
  material_order_cut_off: 'none',
  variation: 'variation',
  variation_renumbered: 'job',
  variation_added: 'variation',
  variation_from_tracker: 'variation',
  variation_numbers_updated: 'job',
  // 1.79.0 (owner decision 24 Nov): the job the talk is on, so the notice opens that job's Health & safety (was the
  // talk's issue id, 1.10.0–1.78.0, which no screen could open). Written with the job's `catalogue`.
  toolbox_talk_issued: 'job',
  hs_toolbox_reminder: 'job',
  booking_created: 'job',
  booking_cancelled: 'job',
  booked_onto_job: 'job',
  booking_clash: 'job',
  task_created: 'task',
  task_completed: 'task',
  push_test: 'none',
  deadline_assigned: 'deadline',
  deadline_reminder: 'deadline',
  deadline_due: 'deadline',
  operative_created: 'user',
  manager_created: 'user',
  client_created: 'client',
  project_created: 'job',
  small_works_created: 'job',
  warning_removed: 'warningKey',
  operative_deleted: 'user',
  job_manager_removed: 'user',
  annual_leave_adjusted: 'user',
  qualification_expiry: 'none',
  idea_status: 'feedbackIdea',
  idea_shipped: 'feedbackIdea',
  idea_comment: 'feedbackIdea',
  idea_merged: 'feedbackIdea',
  material_added: 'job',
  // 1.29.0 (§25)
  overtime_request_submitted: 'overtimeRequest',
  overtime_request_reviewed: 'overtimeRequest',
  booking_hours_changed_by_owner: 'booking',
}

/** The ids a caller may have for `notificationRelatedId`. */
export type NotificationRelatedIdInput = {
  holidayBookingId?: unknown
  jobId?: unknown
  variationId?: unknown
  clientId?: unknown
  userId?: unknown
  taskId?: unknown
  deadlineId?: unknown
  issueId?: unknown
  warningKey?: unknown
  paymentDayKey?: unknown
  ideaId?: unknown
  overtimeRequestId?: unknown
  bookingId?: unknown
}

/**
 * The `relatedId` to write for a notification (1.9.0): the id `NOTIFICATION_RELATED_ID[type]` names, from `input`,
 * trimmed and in its stored case. Null when the type carries none, the id is missing, or the type is unknown — never
 * a random id (an app must not mint `UUID()` here).
 */
export function notificationRelatedId(type: unknown, input?: NotificationRelatedIdInput | null): string | null {
  const kind = NOTIFICATION_RELATED_ID[text(type)]
  const pick = (value: unknown) => optionalText(value)
  switch (kind) {
    case 'holidayBooking':
    case 'holidayBookingOrNone':
      return pick(input?.holidayBookingId)
    case 'job':
      return pick(input?.jobId)
    case 'variation':
      return pick(input?.variationId)
    case 'client':
      return pick(input?.clientId)
    case 'user':
      return pick(input?.userId)
    case 'task':
      return pick(input?.taskId)
    case 'deadline':
      return pick(input?.deadlineId)
    case 'healthSafetyIssue':
      return pick(input?.issueId)
    case 'warningKey':
      return pick(input?.warningKey)
    case 'paymentDayKey': {
      const day = text(input?.paymentDayKey)
      return DAY_KEY.test(day) ? day : null
    }
    case 'feedbackIdea':
      return pick(input?.ideaId)
    case 'overtimeRequest':
      return pick(input?.overtimeRequestId)
    case 'booking':
      return pick(input?.bookingId)
    default:
      return null
  }
}

const RELATED_ID_INPUT_KEY: Readonly<Record<NotificationRelatedIdKind, keyof NotificationRelatedIdInput | null>> = {
  holidayBooking: 'holidayBookingId',
  holidayBookingOrNone: 'holidayBookingId',
  job: 'jobId',
  variation: 'variationId',
  client: 'clientId',
  user: 'userId',
  task: 'taskId',
  deadline: 'deadlineId',
  healthSafetyIssue: 'issueId',
  warningKey: 'warningKey',
  paymentDayKey: 'paymentDayKey',
  feedbackIdea: 'ideaId',
  overtimeRequest: 'overtimeRequestId',
  booking: 'bookingId',
  none: null,
}

/**
 * 1.10.0: the one `relatedId` rule for a caller that holds the id the type names (`NOTIFICATION_RELATED_ID`): the
 * id itself, trimmed, when the type carries one; null for a type that carries none or an unknown type. Every web
 * and iOS notification write passes its `relatedId` through this (or `notificationRelatedId`).
 */
export function notificationRelatedIdFor(type: unknown, id: unknown): string | null {
  const kind = NOTIFICATION_RELATED_ID[text(type)]
  if (!kind) return null
  const key = RELATED_ID_INPUT_KEY[kind]
  if (!key) return null
  return notificationRelatedId(type, { [key]: id } as NotificationRelatedIdInput)
}

/** Input for `notificationCreateFields`. Instants (`createdAt`, `deepLinkWeekStart`) pass through as given. */
export type NotificationCreateInput = {
  organizationId: unknown
  type: unknown
  title: unknown
  message: unknown
  userId: unknown
  /** The signed-in user who caused it; null for a scheduled notice nobody caused (§13). */
  actorUserId?: unknown
  relatedId?: unknown
  requiresPermission?: unknown
  deepLinkUserId?: unknown
  deepLinkWeekStart?: unknown
  dayKey?: unknown
  catalogue?: unknown
  /**
   * 1.40.0: extra text shown on the inbox row under `message` and never pushed (the push sends `title` and `message`
   * only), e.g. the reason for an annual-leave adjustment. Written only when non-blank, at most 300 characters.
   */
  detail?: unknown
  /**
   * The row's due instant. 1.16.0: kept only for a scheduled type written ahead of time
   * (`SCHEDULED_NOTIFICATION_TYPES`); for every other type `serverTimestamp` is written instead when given.
   */
  createdAt: unknown
  /** The app's SDK server-time sentinel (`serverTimestamp()` / `FieldValue.serverTimestamp()`), 1.16.0. */
  serverTimestamp?: unknown
}

/**
 * A new inbox row `organizations/{orgId}/notifications/{id}` (1.9.0, §13): `{ set }` with `organizationId`, `type`,
 * `title`, `message`, `userId`, `relatedId` (null when absent), `requiresPermission`, `deepLinkUserId`,
 * `isRead: false`, `createdAt`, and `actorUserId` / `deepLinkWeekStart` / `dayKey` / `catalogue` when given. A row is
 * created once and never rewritten: null when `stored` exists (a notice whose deterministic id is already written —
 * a dedupe hit — is left alone, so its read state is never reset), when there is no `userId` (not an inbox row) or
 * no type. Marking read is `notificationReadWriteFields`.
 */
export function notificationCreateFields(
  input: NotificationCreateInput,
  stored?: Record<string, unknown> | null
): { set: Record<string, unknown> } | null {
  if (stored) return null
  const type = text(input?.type)
  const userId = text(input?.userId)
  if (!type || !userId) return null
  const set: Record<string, unknown> = {
    organizationId: text(input?.organizationId),
    type,
    title: text(input?.title),
    message: typeof input?.message === 'string' ? input.message : text(input?.message),
    userId,
    relatedId: optionalText(input?.relatedId),
    requiresPermission: optionalText(input?.requiresPermission),
    deepLinkUserId: optionalText(input?.deepLinkUserId),
    isRead: false,
    // 1.16.0: a due-now row carries the server time; only a scheduled type keeps its own due instant.
    createdAt:
      input?.serverTimestamp !== undefined && notificationCreatedAtIsServerTime(type, input?.createdAt)
        ? input.serverTimestamp
        : input?.createdAt,
  }
  const actor = optionalText(input?.actorUserId)
  if (actor) set.actorUserId = actor
  if (input?.deepLinkWeekStart != null) set.deepLinkWeekStart = input.deepLinkWeekStart
  const day = text(input?.dayKey)
  if (DAY_KEY.test(day)) set.dayKey = day
  const catalogue = text(input?.catalogue)
  if (catalogue === 'projects' || catalogue === 'smallWorks') set.catalogue = catalogue
  const detail = text(input?.detail)
  if (detail) set.detail = detail.slice(0, 300)
  return { set }
}

// MARK: - warningResolutions

export type WarningResolutionDocument = {
  /** Document id, stored case. */
  id: string
  /** The shared key (`sharedWarningResolutionKey` of the stored `resolutionKey`, else the id). */
  resolutionKey: string
  /** The key as stored. */
  storedKey: string
  /** True when the stored key is an older form that `sharedWarningResolutionKey` rewrote. */
  isLegacyKey: boolean
  status: WarningResolutionStatus | null
  resolvedByUserId: string | null
  resolvedAtMs: number | null
}

/**
 * The shared form of a stored resolution key. Older iOS builds wrote the day as epoch seconds:
 * `mgr-clash-{user}-{seconds}-{i}` → `mgr-clash-{user}-{YYYY-MM-DD}-{i}` (`managerClashGroups`), and
 * `materials-{projectId}-{seconds}` → `materials-{projectId}-{YYYY-MM-DD}` (`materialCutOffWarningRows`), the day in
 * the organisation zone. Every other key is returned as stored. `op-clash-…` keys cannot be rewritten from the key
 * alone (they need the booking pair); `warningResolutionMigrationWrites` takes them from the warning rows.
 */
export function sharedWarningResolutionKey(key: unknown, timeZone?: string | null): string {
  const raw = text(key)
  const zone = zoneOrLondon(timeZone)
  const toDay = (seconds: string) => {
    const value = Number(seconds)
    if (!Number.isFinite(value) || value <= 0) return null
    return dayKeyInZone(new Date(value > 10_000_000_000 ? value : value * 1000), zone)
  }
  const manager = /^(mgr-clash-.+)-(\d{9,}(?:\.\d+)?)-(\d+)$/.exec(raw)
  if (manager) {
    const day = toDay(manager[2])
    return day ? `${manager[1]}-${day}-${manager[3]}` : raw
  }
  const materials = /^(materials-.+)-(\d{9,}(?:\.\d+)?)$/.exec(raw)
  if (materials) {
    const day = toDay(materials[2])
    return day ? `${materials[1]}-${day}` : raw
  }
  return raw
}

/** Read one `warningResolutions/{key}` document. Null without a document id. */
export function parseWarningResolutionDocument(
  docId: string,
  data: Record<string, unknown> | null | undefined,
  options?: { timeZone?: string | null } | null
): WarningResolutionDocument | null {
  const id = text(docId)
  if (!id) return null
  const row = record(data)
  const storedKey = text(row.resolutionKey) || id
  const resolutionKey = sharedWarningResolutionKey(storedKey, options?.timeZone)
  const status = text(row.status).toLowerCase()
  return {
    id,
    resolutionKey,
    storedKey,
    isLegacyKey: resolutionKey !== storedKey,
    status: status === 'approved' || status === 'dismissed' ? status : null,
    resolvedByUserId: optionalText(row.resolvedByUserId),
    resolvedAtMs: documentInstantMs(row.resolvedAt),
  }
}

/**
 * Records for `resolvedWarningKeys` / `approvedWarningKeys` with every key in its shared form, so a legacy key hides
 * the same warning on every platform before it is migrated.
 */
export function warningResolutionRecords(
  docs: ReadonlyArray<{ id: string; data: Record<string, unknown> | null | undefined }>,
  timeZone?: string | null
): Array<{ id: string; resolutionKey: string; status: string }> {
  const out: Array<{ id: string; resolutionKey: string; status: string }> = []
  for (const entry of docs || []) {
    const parsed = parseWarningResolutionDocument(entry?.id, entry?.data, { timeZone })
    if (parsed?.status) out.push({ id: parsed.id, resolutionKey: parsed.resolutionKey, status: parsed.status })
  }
  return out
}

/**
 * D3 legacy key migration as writes (§5): for each stored record whose key is a legacy form, and for each shared key
 * whose older forms (`legacyKeyForms[sharedKey]`, from the warning rows — e.g. `op-clash-{uuid}-{epoch}-{i}`) are
 * resolved, the `warningResolutions` document to write under the shared key — unless the shared key is already
 * resolved. Approved beats dismissed. Old documents are left as they are (harmless; readers map them). Staff only
 * (the security rules check); idempotent; never deletes. A clash row's approval should also write its
 * `acceptedBookingClashes` pair (`clashApprovalWrites`) when the caller has the booking ids.
 */
export function warningResolutionMigrationWrites(input: {
  docs: ReadonlyArray<{ id: string; data: Record<string, unknown> | null | undefined }>
  legacyKeyForms?: Readonly<Record<string, ReadonlyArray<string>>> | null
  resolvedByUserId: unknown
  timeZone?: string | null
}): WarningResolutionWrite[] {
  const parsed = (input?.docs || [])
    .map((entry) => parseWarningResolutionDocument(entry?.id, entry?.data, { timeZone: input?.timeZone }))
    .filter((row): row is WarningResolutionDocument => Boolean(row?.status))
  const sharedResolved = new Set(parsed.filter((row) => !row.isLegacyKey).map((row) => normalizeDocumentId(row.resolutionKey)))
  const storedStatus = new Map<string, WarningResolutionStatus>()
  for (const row of parsed) {
    const key = normalizeDocumentId(row.storedKey)
    if (storedStatus.get(key) !== 'approved') storedStatus.set(key, row.status as WarningResolutionStatus)
  }
  const wanted = new Map<string, { key: string; status: WarningResolutionStatus }>()
  const want = (key: string, status: WarningResolutionStatus) => {
    const norm = normalizeDocumentId(key)
    if (!norm || sharedResolved.has(norm)) return
    const existing = wanted.get(norm)
    if (!existing || (existing.status === 'dismissed' && status === 'approved')) wanted.set(norm, { key, status })
  }
  for (const row of parsed) if (row.isLegacyKey) want(row.resolutionKey, row.status as WarningResolutionStatus)
  for (const [sharedKey, forms] of Object.entries(input?.legacyKeyForms || {})) {
    let status: WarningResolutionStatus | null = null
    for (const form of forms || []) {
      const found = storedStatus.get(normalizeDocumentId(form))
      if (found === 'approved') status = 'approved'
      else if (found === 'dismissed' && !status) status = 'dismissed'
    }
    if (status) want(sharedKey, status)
  }
  const writes: WarningResolutionWrite[] = []
  for (const { key, status } of wanted.values()) {
    const write = warningResolutionWriteFields({ resolutionKey: key, status, resolvedByUserId: input?.resolvedByUserId })
    if (write) writes.push(write)
  }
  return writes.sort((a, b) => a.documentId.localeCompare(b.documentId))
}

/**
 * Rulebook 1.82.0 §13 (owner 24 Nov, item 4): the job an older toolbox talk notice belongs to. Rows written before
 * 1.79.0 (`toolbox_talk_issued`, `hs_toolbox_reminder`) carry the talk's issue id as `relatedId`, not the job id, so
 * the job could not be found. The app passes the jobs it already holds, each with its health & safety documents as
 * stored (`healthSafetyDocumentIds` settings copies and the web nested copy, any of them null when missing or not
 * readable); the first job one of whose documents has an issue with that id (without case) is returned. Never
 * written back: the notice row is not changed. Null when no job holds the issue. Pure.
 */
export function healthSafetyIssueJob<C extends string>(input: {
  issueId: unknown
  candidates: ReadonlyArray<{
    jobId: string
    collection: C
    documents: ReadonlyArray<Record<string, unknown> | null | undefined>
  }> | null | undefined
}): { jobId: string; collection: C } | null {
  const wanted = normalizeDocumentId(input.issueId)
  if (!wanted) return null
  for (const candidate of input.candidates || []) {
    if (!candidate || !text(candidate.jobId)) continue
    for (const data of candidate.documents || []) {
      const issues = rows(record(data).issues)
      if (issues.some((issue) => normalizeDocumentId(issue.id) === wanted)) {
        return { jobId: candidate.jobId, collection: candidate.collection }
      }
    }
  }
  return null
}
