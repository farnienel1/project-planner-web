/**
 * What a new upload on a job's Health & Safety page stores (rulebook §1, Android P709): a RAMS, another H&S document or a
 * company's own toolbox talk. Each builder gives one row, to put in front of the stored ones in the save
 * (`healthSafetyDocumentWriteFields` with `keepStoredRows`), or null when a row with that id is stored already: a save
 * pressed again writes nothing. Uploading the file stays in each app. Pure.
 */
import { documentNumber } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { canonicalTalkCategory } from './toolboxTalkLibrary'

/** The words an upload stores: the status of a RAMS, and the category of a document that is for the trade. */
export const HS_UPLOAD_WORDS = { ramsStatus: 'Active', tradeDocumentCategory: 'Trade' } as const

export type NewHealthSafetyRow = {
  /** Without the fields that were not given. Instants are epoch milliseconds. */
  row: { id: string } & Record<string, unknown>
  /** The fields of `row` that hold an instant: the app writes each as its SDK Timestamp. */
  timestampFields: string[]
}

type Upload = {
  /** A new id made by the app. The same one again when the save is tried again. */
  id: string
  title: string
  nowMs: number
  fileURL?: string | null
  fileName?: string | null
}

type StoredRow = { id?: unknown; title?: unknown; version?: unknown }

/** The version of a new RAMS: one more than the highest stored one with the same title (whatever the letter case), else 1. */
export function nextRamsVersion(existing: ReadonlyArray<StoredRow>, title: string): number {
  const key = text(title).toLowerCase()
  const same = existing.filter((row) => text(row.title).toLowerCase() === key)
  if (same.length === 0) return 1
  return Math.max(...same.map((row) => documentNumber(row.version) ?? 1)) + 1
}

/**
 * A new RAMS. It asks nobody to sign: that is "Send for signatures" (`ramsSignatureWrite`, P710). `stored`: the job's
 * `ramsDocuments`, both stored copies read as one, as they are at the save.
 */
export function newRamsDocument(
  input: Upload & {
    stored: ReadonlyArray<StoredRow>
    trade: string
    reviewDateMs?: number | null
    attachedDocTitles?: ReadonlyArray<string> | null
  }
): NewHealthSafetyRow | null {
  if (isStored(input.stored, input.id)) return null
  return newRow(
    {
      id: input.id,
      title: text(input.title),
      trade: input.trade,
      version: nextRamsVersion(input.stored, input.title),
      status: HS_UPLOAD_WORDS.ramsStatus,
      uploadedAt: input.nowMs,
      reviewDate: input.reviewDateMs,
      attachedDocTitles: input.attachedDocTitles && [...input.attachedDocTitles],
      ...file(input),
    },
    ['uploadedAt', 'reviewDate']
  )
}

/** The switch on another H&S document, and the label on one it is set for. */
export const HEALTH_SAFETY_ISSUABLE_TEXT = 'Issuable to client'

/** What the page of an H&S document says of `category`: "site_wide" reads "Site Wide", "trade" reads "Trade". */
export function healthSafetyCategoryText(category: unknown): string {
  return text(category)
    .split(/[_\s]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
}

/** Another H&S document: for the trade, or for the whole site (`siteWide`). `stored`: the job's `otherDocuments`. */
export function newOtherHealthSafetyDocument(
  input: Upload & {
    stored: ReadonlyArray<StoredRow>
    trade?: string | null
    siteWide?: boolean
    /** Left out: it cannot be issued to the client. */
    issuableToClient?: boolean
  }
): NewHealthSafetyRow | null {
  if (isStored(input.stored, input.id)) return null
  return newRow(
    {
      id: input.id,
      title: text(input.title),
      trade: input.trade,
      category: input.siteWide ? 'site_wide' : HS_UPLOAD_WORDS.tradeDocumentCategory,
      uploadedAt: input.nowMs,
      ...file(input),
      issuableToClient: input.issuableToClient === true,
    },
    ['uploadedAt']
  )
}

/** A company's own toolbox talk, approved at once. `stored`: the job's `talks`. A talk with no trade is a general one. */
export function newCompanyToolboxTalk(
  input: Omit<Upload, 'fileName'> & {
    stored: ReadonlyArray<StoredRow>
    category?: string | null
    general?: boolean
    trades?: ReadonlyArray<string> | null
    purpose?: string | null
    keyPoints?: ReadonlyArray<string> | null
    /** The iPhone stores the company's id, the website ''. */
    ownerOrganizationId?: string | null
  }
): NewHealthSafetyRow | null {
  if (isStored(input.stored, input.id)) return null
  const trades = input.general ? [] : [...(input.trades ?? [])]
  return newRow(
    {
      id: input.id,
      title: text(input.title),
      category: canonicalTalkCategory(input.category ?? ''),
      isGeneral: trades.length === 0,
      trades,
      purpose: text(input.purpose),
      keyPoints: (input.keyPoints ?? []).map(text).filter(Boolean),
      source: 'uploaded',
      ownerOrganizationId: text(input.ownerOrganizationId),
      status: 'approved',
      version: 1,
      updatedAt: input.nowMs,
      fileURL: given(input.fileURL),
    },
    ['updatedAt']
  )
}

/** The status of a stored RAMS as shown: "Active" and "live" are the same status and read as the word every app stores. */
export function ramsDocumentStatus(status: string | null | undefined): { text: string; active: boolean } {
  const active = ['active', 'live'].includes(text(status).toLowerCase())
  const word = active ? HS_UPLOAD_WORDS.ramsStatus : text(status)
  return { text: word.charAt(0).toUpperCase() + word.slice(1), active }
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** As it is, or null when blank. */
const given = (value: string | null | undefined) => (text(value) ? value : null)

const isStored = (rows: ReadonlyArray<StoredRow>, id: string) =>
  rows.some((row) => normalizeDocumentId(row.id) === normalizeDocumentId(id))

const file = (input: Upload) => ({ fileURL: given(input.fileURL), fileName: given(input.fileName) })

function newRow(fields: { id: string } & Record<string, unknown>, instants: string[]): NewHealthSafetyRow {
  const row = Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null)) as NewHealthSafetyRow['row']
  return { row, timestampFields: instants.filter((field) => field in row) }
}
