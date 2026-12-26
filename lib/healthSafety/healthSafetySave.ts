/**
 * Every Health & Safety save of the website (rulebook §1 `healthSafetyDocumentWriteFields`, `keepStoredRows`).
 *
 * A save is given the change, not the finished lists, and makes it on the document as stored at that moment, so what
 * a colleague saved since the page last showed the job stays, and what they removed is not put back.
 *
 * There is one copy: the settings document the phones use. The website used to keep a second one under the job. What only
 * that one holds is moved over once per job (`healthSafetyAsStored`), then it is marked (`MOVED_TO_PHONES_COPY`) and no
 * longer read. It is never deleted.
 */

import {
  HEALTH_SAFETY_ARRAY_FIELDS,
  HEALTH_SAFETY_PAGE_FULL_MESSAGE,
  healthSafetyDocumentWriteFields,
  healthSafetyIssueStatus,
  healthSafetySignatureKey,
  healthSafetySignatureRemovalWrites,
  newCompanyToolboxTalk,
  newOtherHealthSafetyDocument,
  newRamsDocument,
  normalizeDocumentId,
  normalizeHSIssueStatus,
  normalizeHSSignatureStatus,
  ramsSignatureRequest,
  toolboxTalkTakeBackRefusal,
  type NewHealthSafetyRow,
  type ToolboxAddRecipientsRows,
  type ToolboxTalkIssueRows,
} from '@/lib/canonical'
import type { DocumentWriteFields } from '@/lib/canonical/peopleDocuments'
import { sanitizeForFirestore } from '@/lib/firebase/firestoreUtils'
import { dataWithIssuedTalk } from '@/lib/healthSafety/issueToolboxTalk'
import { mergeHealthSafetyPayload, parseHealthSafetyPayload } from '@/lib/healthSafety/parseHealthSafety'
import { serializeHealthSafetyPayload } from '@/lib/healthSafety/serializeHealthSafety'
import type {
  HSOtherDocument,
  HSProjectSafetyData,
  HSRamsDocument,
  HSToolboxIssue,
  HSToolboxSignature,
  HSToolboxTalk,
} from '@/types'

type Row = Record<string, unknown>
type StoredDocument = Row | null

/** What a save changes, on the job's data as it is stored now. */
export type HealthSafetyChange = (data: HSProjectSafetyData) => HSProjectSafetyData

/** On the website's second copy, once everything only it held is in the phones' copy. */
export const MOVED_TO_PHONES_COPY = 'movedToPhonesCopy'

export const emptyHealthSafetyData = (): HSProjectSafetyData => ({
  talks: [],
  issues: [],
  signatures: [],
  ramsDocuments: [],
  otherDocuments: [],
  updatedAt: new Date(),
})

const sameId = (a: unknown, b: unknown) => normalizeDocumentId(a) === normalizeDocumentId(b)

export const issueIn = (data: HSProjectSafetyData, issueId: string) => data.issues.find((row) => sameId(row.id, issueId))

/** Every document of a job as stored (null when missing): the website's second copy, the phones' copy, then any older settings id. */
export type StoredHealthSafety = readonly [StoredDocument, StoredDocument, ...StoredDocument[]]

const read = (data: StoredDocument, projectId: string) => (data ? parseHealthSafetyPayload(data, projectId) : emptyHealthSafetyData())

const leftToMove = (second: StoredDocument) => second != null && second[MOVED_TO_PHONES_COPY] !== true

function phonesCopy([, settings, ...older]: StoredHealthSafety, projectId: string): HSProjectSafetyData {
  return [settings, ...older].map((data) => read(data, projectId)).reduce((merged, next) => mergeHealthSafetyPayload(merged, next))
}

const blank = (value: unknown) => value == null || value === '' || (Array.isArray(value) && value.length === 0)

/** The phones' rows as they are, but for what they lack (a file link), then the rows only the second copy has. */
function rowsMoved<T extends { id: string }>(second: T[], phones: T[]): T[] {
  /** Null when two rows share the id: nobody can say which of them is meant. */
  const only = (rows: T[], id: string) => {
    const found = rows.filter((row) => sameId(row.id, id))
    return found.length === 1 ? found[0] : null
  }
  const filled = phones.map((row) => {
    const other = only(phones, row.id) && only(second, row.id)
    const missing = Object.entries(other ?? {}).filter(([key, value]) => !blank(value) && blank((row as Row)[key]))
    return missing.length > 0 ? { ...row, ...Object.fromEntries(missing) } : row
  })
  return [...filled, ...second.filter((row) => !phones.some((other) => sameId(other.id, row.id)))]
}

const isSigned = (row: HSToolboxSignature) => normalizeHSSignatureStatus(row.status) === 'signed'

const signatureKeyOf = (row: Pick<HSToolboxSignature, 'issueId' | 'userId'>) => healthSafetySignatureKey(row.issueId, row.userId)

/** Whose signature these documents hold in `signatureRecords`, where a signature has its own entry (since 2 November). */
export const signedEntries = (documents: readonly StoredDocument[]) =>
  new Set(
    documents.flatMap((data) =>
      Object.values((data?.signatureRecords ?? {}) as Record<string, HSToolboxSignature | null>).flatMap((row) => (row && isSigned(row) ? [signatureKeyOf(row)] : []))
    )
  )

/**
 * The phones' signatures with what only the second copy knows. A signature that was given counts, whatever the phones'
 * copy says: for a time the website stored it in its own copy alone, so the phones' copy may still ask that person, hold
 * the row without its picture or its date, or no row at all. One exception: since the website writes a signature to both
 * copies it is an entry in `signatureRecords`, so when only the second copy still has that entry, a phone took it off, or
 * asked that person again. A row that still waits comes over for somebody the phones' copy asks and has no row of.
 */
function signaturesMoved(stored: StoredHealthSafety, second: HSProjectSafetyData, phones: HSProjectSafetyData, issuesMoved: HSToolboxIssue[]): HSToolboxSignature[] {
  const [entries, phonesEntries] = [signedEntries(stored.slice(0, 1)), signedEntries(stored.slice(1))]
  const given = new Map(
    second.signatures.flatMap((row) => {
      const key = signatureKeyOf(row)
      return isSigned(row) && !(entries.has(key) && !phonesEntries.has(key)) ? [[key, row] as const] : []
    })
  )
  const filled = phones.signatures.map((row) => {
    const other = given.get(signatureKeyOf(row))
    if (!other) return row
    if (!isSigned(row)) return { ...other, id: row.id, issueId: row.issueId, userId: row.userId, reminderSentAt: row.reminderSentAt }
    const hasPicture = row.signatureImageBase64 || row.signatureImageId
    if ((hasPicture || !other.signatureImageBase64) && (row.signedAt || !other.signedAt)) return row
    return { ...row, ...(hasPicture ? {} : { signatureImageBase64: other.signatureImageBase64 }), signedAt: row.signedAt ?? other.signedAt }
  })
  const held = new Set(phones.signatures.map(signatureKeyOf))
  const comesOver = (row: HSToolboxSignature) => {
    if (issuesMoved.some((issue) => sameId(issue.id, row.issueId))) return true
    const issue = issueIn(phones, row.issueId)
    if (isSigned(row)) return Boolean(issue) && given.has(signatureKeyOf(row))
    return issue?.recipientUserIds.some((id) => sameId(id, row.userId))
  }
  return [...filled, ...second.signatures.filter((row) => !held.has(signatureKeyOf(row)) && comesOver(row))]
}

/**
 * The job's data: the phones' copy, and until it is moved what only the second copy holds. The phones' copy counts for a
 * row both hold, so somebody a phone took off a talk stays off, but a signature that was given is never lost
 * (`signaturesMoved`).
 */
export function healthSafetyAsStored(stored: StoredHealthSafety, projectId: string, phones = phonesCopy(stored, projectId)): HSProjectSafetyData {
  if (!leftToMove(stored[0])) return phones
  const second = read(stored[0], projectId)
  const issues = second.issues.filter((issue) => !issueIn(phones, issue.id))
  return {
    ...phones,
    talks: rowsMoved(second.talks, phones.talks),
    issues: [...phones.issues, ...issues],
    signatures: signaturesMoved(stored, second, phones, issues),
    ramsDocuments: rowsMoved(second.ramsDocuments, phones.ramsDocuments),
    otherDocuments: rowsMoved(second.otherDocuments, phones.otherDocuments),
  }
}

/**
 * What a change made on `shown` alone writes, for when the phones' copy has no room for the move. What the change left as
 * it was stays as the phones' copy has it. A talk or request it brings there comes with its talk, RAMS and signatures.
 */
function changeWithoutMove(phones: HSProjectSafetyData, shown: HSProjectSafetyData, after: HSProjectSafetyData): HSProjectSafetyData {
  const brought = after.issues.filter((issue) => !shown.issues.includes(issue) && !issueIn(phones, issue.id))
  // `healthSafetyAsStored` gives the phones' rows first, in their order.
  const kept = <T extends object>(field: 'talks' | 'issues' | 'signatures' | 'ramsDocuments' | 'otherDocuments', comesWith: (row: T, issue: HSToolboxIssue) => boolean = () => false): T[] => {
    const [own, before, rows] = [phones, shown, after].map((data) => data[field] as unknown as T[])
    return rows.flatMap((row) => {
      const at = before.indexOf(row)
      if (at >= 0 && at < own.length) return [own[at]]
      return at < 0 || brought.some((issue) => comesWith(row, issue)) ? [row] : []
    })
  }
  return {
    ...after,
    talks: kept<HSToolboxTalk>('talks', (row, issue) => sameId(row.id, issue.talkId)),
    issues: kept<HSToolboxIssue>('issues'),
    signatures: kept<HSToolboxSignature>('signatures', (row, issue) => sameId(row.issueId, issue.id)),
    ramsDocuments: kept<HSRamsDocument>('ramsDocuments', (row, issue) => sameId(row.id, issue.ramsDocumentId)),
    otherDocuments: kept<HSOtherDocument>('otherDocuments'),
  }
}

/**
 * The write for the phones' copy, and the data as the page then shows it. `stored` is read in the same transaction; an
 * older settings id is read but never written. `moved`: this save brings the second copy over, so it is marked with it.
 * `move` false: only the change is written, because the phones' copy has no room for the rest (1 MiB).
 */
export function planHealthSafetySave(
  stored: StoredHealthSafety,
  projectId: string,
  change: HealthSafetyChange,
  move = true
): { write: DocumentWriteFields; moved: boolean; data: HSProjectSafetyData } {
  const phones = phonesCopy(stored, projectId)
  const shown = healthSafetyAsStored(stored, projectId, phones)
  const changed = change(shown)
  const data = signedTalksComplete(stored[1], changed)
  const moved = move && leftToMove(stored[0])
  // Without the move a talk is complete by the signatures the phones' copy itself has.
  const next =
    moved || shown === phones ? data : signedTalksComplete(stored[1], changed === shown ? phones : changeWithoutMove(phones, shown, changed))
  return { write: copyWrite(stored[1], phones, next), moved, data }
}

const statusFrom = (issue: HSToolboxIssue, signatures: readonly HSToolboxSignature[]) =>
  healthSafetyIssueStatus(
    { id: issue.id, status: normalizeHSIssueStatus(issue.status), recipientUserIds: issue.recipientUserIds },
    signatures.map((row) => ({ issueId: row.issueId, userId: row.userId, status: normalizeHSSignatureStatus(row.status) }))
  )

/**
 * A talk everybody has signed is complete, also when the save after the last signature failed: the next save on the job
 * puts it right. Only an issue `stored` itself holds, once.
 */
function signedTalksComplete(stored: StoredDocument, next: HSProjectSafetyData): HSProjectSafetyData {
  const rows = (Array.isArray(stored?.issues) ? stored.issues : []) as (Row | null)[]
  const late = next.issues.filter(
    (issue) =>
      normalizeHSIssueStatus(issue.status) !== 'complete' &&
      rows.filter((row) => sameId(row?.id, issue.id)).length === 1 &&
      statusFrom(issue, next.signatures) === 'complete'
  )
  if (late.length === 0) return next
  return { ...next, issues: next.issues.map((issue) => (late.includes(issue) ? { ...issue, status: 'complete' } : issue)) }
}

/** Only the rows that changed, each with only its changed fields; everything else stays as it is stored. */
function copyWrite(stored: StoredDocument, before: HSProjectSafetyData, after: HSProjectSafetyData): DocumentWriteFields {
  if (after === before) return { set: {}, remove: [] }
  const held = serializeHealthSafetyPayload(before) as Record<string, Row[]>
  const next = sanitizeForFirestore(serializeHealthSafetyPayload(after)) as Record<string, Row[]>
  const rows: Record<string, Row[]> = {}
  const removedIds: Record<string, string[]> = {}
  for (const field of HEALTH_SAFETY_ARRAY_FIELDS) {
    const storedRows = (Array.isArray(stored?.[field]) ? stored[field] : []) as (Row | null)[]
    // By the row itself, not its id: two different stored rows can share one id.
    const untouched = new Set<unknown>(before[field])
    rows[field] = next[field].flatMap((row, at) => {
      if (untouched.has(after[field][at])) return []
      const was = held[field].find((other) => sameId(other.id, row.id))
      const changed = Object.entries(row).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(was?.[key]))
      if (was && changed.length === 0) return []
      // A row this document does not hold itself (only an older one, or a signer's own entry) is written whole.
      return [was && storedRows.some((other) => sameId(other?.id, row.id)) ? { ...Object.fromEntries(changed), id: was.id } : row]
    })
    removedIds[field] = held[field].filter((row) => !next[field].some((other) => sameId(other.id, row.id))).map((row) => String(row.id))
    if (stored && rows[field].length === 0 && removedIds[field].length === 0) delete rows[field]
  }
  return healthSafetyDocumentWriteFields(stored, rows, { removedIds, keepStoredRows: true })
}

// MARK: - Taking a talk back

export type TakeBackWrite = {
  set: Row
  /** `['signatureRecords', key]` entries to delete, each by its field path. */
  removeFieldPaths: Array<[string, string]>
  /** Picture documents of the removed signatures, under `organizations/{orgId}/`. */
  deletePaths: string[]
}

/** What one stored copy loses with a talk, or with one person of it; null when it holds nothing of it. */
function takenOutOf(stored: StoredDocument, issueId: string, userId?: string): TakeBackWrite | null {
  if (!stored) return null
  const issue = (Array.isArray(stored.issues) ? (stored.issues as (Row | null)[]) : []).find((row) => sameId(row?.id, issueId))
  const people = Array.isArray(issue?.recipientUserIds) ? issue.recipientUserIds : []
  const { set } = userId
    ? healthSafetyDocumentWriteFields(
        stored,
        { issues: issue && people.some((id) => sameId(id, userId)) ? [{ id: issue.id, recipientUserIds: people.filter((id) => !sameId(id, userId)) }] : [] },
        { keepStoredRows: true }
      )
    : healthSafetyDocumentWriteFields(stored, { issues: [] }, { removedIds: { issues: [issueId] }, keepStoredRows: true })
  const removal = healthSafetySignatureRemovalWrites(stored, [{ issueId, userId }])
  if (Object.keys(set).length === 0 && !removal) return null
  return {
    set: { ...set, ...(removal?.signatures ? { signatures: removal.signatures } : {}) },
    removeFieldPaths: removal?.removeFieldPaths ?? [],
    deletePaths: removal?.deletePaths ?? [],
  }
}

/**
 * A talk taken back, or one person off a scheduled one (rulebook §39 `toolboxTalkTakeBackRefusal`): what each of `stored`
 * loses, in the same order. Every copy that holds the talk loses it, or the next reader would bring it back.
 */
export function planTakeBack(stored: StoredHealthSafety, projectId: string, what: { issueId: string; userId?: string; nowMs: number }) {
  const { issueId, userId, nowMs } = what
  const shown = healthSafetyAsStored(stored, projectId)
  const issue = issueIn(shown, issueId)
  // Removed by somebody else meanwhile: nothing to refuse.
  const refusal =
    issue && toolboxTalkTakeBackRefusal({ issue: { id: issue.id, publishAtMs: issue.publishAt?.getTime() ?? null }, signatures: shown.signatures, nowMs, userId })
  if (refusal) return { refusal, writes: [], data: shown }
  const data: HSProjectSafetyData = {
    ...shown,
    issues: userId
      ? shown.issues.map((row) => (row === issue ? { ...row, recipientUserIds: row.recipientUserIds.filter((id) => !sameId(id, userId)) } : row))
      : shown.issues.filter((row) => row !== issue),
    signatures: shown.signatures.filter((row) => !(sameId(row.issueId, issueId) && (!userId || sameId(row.userId, userId)))),
  }
  return { refusal: null, writes: stored.map((copy) => takenOutOf(copy, issueId, userId)), data }
}

/**
 * Thrown inside a transaction that has nothing to write. Committing it would still be refused when somebody wrote
 * meanwhile, so many people signing at once would be told that a signature already stored was not saved.
 */
export class NothingToSave extends Error {
  constructor(readonly data: HSProjectSafetyData) {
    super('Nothing to save')
  }
}

/** Not saved because there is no connection, or because others kept writing the same job: tried again. */
const TRY_AGAIN: ReadonlySet<string> = new Set(['unavailable', 'aborted', 'failed-precondition'])
/** Only because others kept writing: for a removal, which is never made later than the person pressed it. */
export const OTHERS_WRITING: ReadonlySet<string> = new Set(['aborted', 'failed-precondition'])

/**
 * Runs the transaction of a save until it is answered. A plain write waited for the connection to come back, and a
 * transaction fails at once, so this waits. Any other failure is given to the caller.
 */
export async function untilSaved(
  transaction: () => Promise<HSProjectSafetyData>,
  pauseMs = 2000,
  tryAgain = TRY_AGAIN
): Promise<HSProjectSafetyData> {
  for (;;) {
    try {
      return await transaction()
    } catch (error) {
      if (error instanceof NothingToSave) return error.data
      if (!tryAgain.has(String((error as { code?: unknown } | null)?.code))) throw error
      await new Promise((resolve) => setTimeout(resolve, pauseMs))
    }
  }
}

/**
 * A refusal because the document would be over 1 MiB, in the rulebook's words (§1); any other error as it is. The code
 * alone does not say it: a field Firestore cannot store is `invalid-argument` too.
 */
export function pageFullError(error: unknown): unknown {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }
  return code === 'invalid-argument' && /\bbytes\b/.test(String(message)) ? Object.assign(new Error(HEALTH_SAFETY_PAGE_FULL_MESSAGE), { code }) : error
}

// MARK: - The changes

/** After somebody signed: nothing but the status, which every save puts right (`signedTalksComplete`). */
export const statusAfterSigning: HealthSafetyChange = (data) => data

/**
 * The reminder's stamp on the rows it is for (`toolboxTalkReminder`, keys of `healthSafetySignatureKey`). A colleague's
 * later reminder keeps its own time.
 */
export function remindedRows(data: HSProjectSafetyData, keys: ReadonlySet<string>, reminderSentAt: Date): HSProjectSafetyData {
  const isFor = (row: HSToolboxSignature) =>
    keys.has(healthSafetySignatureKey(row.issueId, row.userId)) && !(row.reminderSentAt && row.reminderSentAt >= reminderSentAt)
  return { ...data, signatures: data.signatures.map((row) => (isFor(row) ? { ...row, reminderSentAt } : row)) }
}

/** More people on a talk already issued: `rowsFor` is `toolboxTalkAddRecipientsRows` on the data it is given. */
export function withAddedPeople(
  issueId: string,
  rowsFor: (data: HSProjectSafetyData) => ToolboxAddRecipientsRows
): HealthSafetyChange {
  return (data) => {
    const rows = rowsFor(data)
    if (!issueIn(data, issueId) || rows.addedUserIds.length === 0) return data
    return {
      ...data,
      issues: data.issues.map((row) =>
        sameId(row.id, issueId) ? { ...row, recipientUserIds: rows.recipientUserIds, status: rows.status ?? row.status } : row
      ),
      signatures: [...rows.signatures, ...data.signatures],
    }
  }
}

/**
 * "Send for signatures" on a RAMS (rulebook §39): `first` is `ramsSignatureRows`, the request it gets the first time.
 * A RAMS with a request, whoever sent it, gets the people `addedTo` gives for the data. A RAMS a colleague removed
 * meanwhile is left alone.
 */
export function withRamsSentForSignatures(
  ramsDocumentId: string,
  first: Pick<ToolboxTalkIssueRows, 'refusal' | 'message' | 'issue' | 'signatures'>,
  addedTo: (data: HSProjectSafetyData) => ToolboxAddRecipientsRows
): HealthSafetyChange {
  return (data) => {
    const request = ramsSignatureRequest(data.issues, ramsDocumentId)
    if (request) return withAddedPeople(request.id, addedTo)(data)
    if (!first.issue || !data.ramsDocuments.some((row) => sameId(row.id, ramsDocumentId))) return data
    return dataWithIssuedTalk(data, { ...first, issue: first.issue, talkToCopy: null, notices: [] }, undefined)
  }
}

/** What the page gives of an upload; the rulebook's builder works out the row on the job as it is at the save. */
type UploadOf<Builder extends (input: never) => unknown> = Omit<Parameters<Builder>[0], 'stored'>

const typedRow = <Row>({ row, timestampFields }: NewHealthSafetyRow): Row =>
  ({ ...row, ...Object.fromEntries(timestampFields.map((field) => [field, new Date(row[field] as number)])) }) as unknown as Row

/**
 * An upload is a new row. Tried again after a save whose answer was lost, it is already stored (the builder gives null),
 * and what was done with it since stays as it is.
 */
export function withUploadedTalk(upload: UploadOf<typeof newCompanyToolboxTalk>): HealthSafetyChange {
  return (data) => {
    const added = newCompanyToolboxTalk({ ...upload, stored: data.talks })
    return added ? { ...data, talks: [typedRow<HSToolboxTalk>(added), ...data.talks] } : data
  }
}

export function withRamsDocument(upload: UploadOf<typeof newRamsDocument>): HealthSafetyChange {
  return (data) => {
    const added = newRamsDocument({ ...upload, stored: data.ramsDocuments })
    return added ? { ...data, ramsDocuments: [typedRow<HSRamsDocument>(added), ...data.ramsDocuments] } : data
  }
}

export function withOtherDocument(upload: UploadOf<typeof newOtherHealthSafetyDocument>): HealthSafetyChange {
  return (data) => {
    const added = newOtherHealthSafetyDocument({ ...upload, stored: data.otherDocuments })
    return added ? { ...data, otherDocuments: [typedRow<HSOtherDocument>(added), ...data.otherDocuments] } : data
  }
}
