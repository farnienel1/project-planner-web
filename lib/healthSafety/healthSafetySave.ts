/**
 * Every Health & Safety save of the website (rulebook §1 `healthSafetyDocumentWriteFields`, `keepStoredRows`).
 *
 * A save is given the change, not the finished lists, and makes it on the documents as stored at that moment, so what
 * a colleague saved since the page last showed the job stays, and what they removed is not put back. The website keeps
 * two copies of a job's data (the job's own document, and the settings document the apps read): the change is made on
 * each copy as that copy is, because an app may have changed the settings copy alone.
 */

import {
  HEALTH_SAFETY_ARRAY_FIELDS,
  healthSafetyDocumentWriteFields,
  healthSafetyIssueStatus,
  healthSafetySignatureKey,
  normalizeDocumentId,
  normalizeHSIssueStatus,
  normalizeHSSignatureStatus,
  type ToolboxAddRecipientsRows,
} from '@/lib/canonical'
import type { DocumentWriteFields } from '@/lib/canonical/peopleDocuments'
import { sanitizeForFirestore } from '@/lib/firebase/firestoreUtils'
import { nextRamsVersion } from '@/lib/healthSafety/hsTalks'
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

/** What a save changes: `copy` is one stored copy as it is now, `all` both copies read as one, as the page shows them. */
export type HealthSafetyChange = (copy: HSProjectSafetyData, all: HSProjectSafetyData) => HSProjectSafetyData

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

/**
 * The write for each copy, and the data as the page then shows it. `stored` is every document of the job as read in
 * the same transaction (null when missing): the job's own, the settings one, then any settings one under an older id,
 * which is read but never written.
 */
export function planHealthSafetySave(
  stored: readonly [StoredDocument, StoredDocument, ...StoredDocument[]],
  projectId: string,
  change: HealthSafetyChange
): { writes: [DocumentWriteFields, DocumentWriteFields]; data: HSProjectSafetyData } {
  const [own, settings, ...older] = stored
  const read = (data: StoredDocument) => (data ? parseHealthSafetyPayload(data, projectId) : emptyHealthSafetyData())
  const ownCopy = read(own)
  const settingsCopy = [settings, ...older].map(read).reduce((merged, next) => mergeHealthSafetyPayload(merged, next))
  const all = mergeHealthSafetyPayload(ownCopy, settingsCopy)
  const changed = [change(ownCopy, all), change(settingsCopy, all)] as const
  const { signatures } = mergeHealthSafetyPayload(...changed)
  const ownNext = signedTalksComplete(own, changed[0], signatures)
  // By its own signatures: the website's copy can still say "signed" of somebody a phone took off or asked again.
  const settingsNext = signedTalksComplete(settings, changed[1], changed[1].signatures)
  return {
    writes: [copyWrite(own, ownCopy, ownNext), copyWrite(settings, settingsCopy, settingsNext)],
    data: mergeHealthSafetyPayload(ownNext, settingsNext),
  }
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
function signedTalksComplete(stored: StoredDocument, next: HSProjectSafetyData, signatures: readonly HSToolboxSignature[]): HSProjectSafetyData {
  const rows = (Array.isArray(stored?.issues) ? stored.issues : []) as (Row | null)[]
  const late = next.issues.filter(
    (issue) =>
      normalizeHSIssueStatus(issue.status) !== 'complete' &&
      rows.filter((row) => sameId(row?.id, issue.id)).length === 1 &&
      statusFrom(issue, signatures) === 'complete'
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
const TRY_AGAIN = new Set(['unavailable', 'aborted', 'failed-precondition'])

/**
 * Runs the transaction of a save until it is answered. A plain write waited for the connection to come back, and a
 * transaction fails at once, so this waits. Any other failure is given to the caller.
 */
export async function untilSaved(transaction: () => Promise<HSProjectSafetyData>, pauseMs = 2000): Promise<HSProjectSafetyData> {
  for (;;) {
    try {
      return await transaction()
    } catch (error) {
      if (error instanceof NothingToSave) return error.data
      if (!TRY_AGAIN.has(String((error as { code?: unknown } | null)?.code))) throw error
      await new Promise((resolve) => setTimeout(resolve, pauseMs))
    }
  }
}

// MARK: - The changes

/** After somebody signed: nothing but the status, which every save puts right (`signedTalksComplete`). */
export const statusAfterSigning: HealthSafetyChange = (copy) => copy

/**
 * The reminder's stamp on the rows it is for (`toolboxTalkReminder`, keys of `healthSafetySignatureKey`). A colleague's
 * later reminder keeps its own time.
 */
export function remindedRows(copy: HSProjectSafetyData, keys: ReadonlySet<string>, reminderSentAt: Date): HSProjectSafetyData {
  const isFor = (row: HSToolboxSignature) =>
    keys.has(healthSafetySignatureKey(row.issueId, row.userId)) && !(row.reminderSentAt && row.reminderSentAt >= reminderSentAt)
  return { ...copy, signatures: copy.signatures.map((row) => (isFor(row) ? { ...row, reminderSentAt } : row)) }
}

/**
 * More people on a talk already issued: `rowsFor` is `toolboxTalkAddRecipientsRows` on the data it is given, so each
 * copy keeps the people it has. A copy without the talk gets it first, with its signatures, as the page shows it.
 */
export function withAddedPeople(
  issueId: string,
  rowsFor: (data: HSProjectSafetyData) => ToolboxAddRecipientsRows
): HealthSafetyChange {
  return (copy, all) => {
    const issue = issueIn(all, issueId)
    if (!issue || rowsFor(all).addedUserIds.length === 0) return copy
    const held = issueIn(copy, issueId)
      ? copy
      : {
          ...copy,
          talks: [...all.talks.filter((talk) => sameId(talk.id, issue.talkId) && !copy.talks.some((row) => sameId(row.id, talk.id))), ...copy.talks],
          issues: [issue, ...copy.issues],
          signatures: [
            ...all.signatures.filter((row) => sameId(row.issueId, issueId) && !copy.signatures.some((own) => sameId(own.id, row.id))),
            ...copy.signatures,
          ],
        }
    const rows = rowsFor(held)
    return {
      ...held,
      issues: held.issues.map((row) =>
        sameId(row.id, issueId) ? { ...row, recipientUserIds: rows.recipientUserIds, status: rows.status ?? row.status } : row
      ),
      signatures: [...rows.signatures, ...held.signatures],
    }
  }
}

/**
 * An upload is a new row. Tried again after a save whose answer was lost, it is already stored, and what was done with
 * it since stays as it is.
 */
const isStored = (rows: readonly { id: string }[], id: string) => rows.some((row) => sameId(row.id, id))

export function withUploadedTalk(talk: HSToolboxTalk): HealthSafetyChange {
  return (copy, all) => (isStored(all.talks, talk.id) ? copy : { ...copy, talks: [talk, ...copy.talks] })
}

/** An uploaded RAMS document, its version counted from the ones stored by now. */
export function withRamsDocument(document: Omit<HSRamsDocument, 'version'>): HealthSafetyChange {
  return (copy, all) =>
    isStored(all.ramsDocuments, document.id)
      ? copy
      : { ...copy, ramsDocuments: [{ ...document, version: nextRamsVersion(all.ramsDocuments, document.title) }, ...copy.ramsDocuments] }
}

export function withOtherDocument(document: HSOtherDocument): HealthSafetyChange {
  return (copy, all) => (isStored(all.otherDocuments, document.id) ? copy : { ...copy, otherDocuments: [document, ...copy.otherDocuments] })
}
