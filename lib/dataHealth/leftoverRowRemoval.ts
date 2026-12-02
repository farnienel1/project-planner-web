/**
 * Data health → "Managers and Operatives list rows with no person": the admin's **Remove row** action (owner report
 * 2 Dec). Pure plan; `removeLeftoverRosterRow` (`./removeLeftoverRosterRow.ts`) reads Firestore and runs it.
 *
 * Safety (rulebook 1.59.0 §11 former people, guardrail 3 "never hide old data"): a row whose id still has bookings,
 * leave, pay history or timesheets filed under it is removed only together with a `deletedPeople` record of that row
 * (`formerPersonRecordFields`, written in the same batch — the only place the security rules accept it), so those
 * records keep the row's name ("Former: P N"); if that record cannot be written, nothing is removed. A row that is
 * still in use (a booking from today on) or that a current person now goes by is never removed.
 */
export type LeftoverRowRemovalInput = {
  /** The row still exists. */
  rowExists: boolean
  /** A current (not anonymised) users document now names this row's person (by id, link or email). */
  personFound: boolean
  /** Labour or manager site bookings under the row id dated today or later; null when they could not be read. */
  futureBookings: number | null
  /** A `deletedPeople/{rowId}` record already exists (e.g. written by the person's own account delete). */
  recordExists: boolean
  /** Bookings, leave, pay history or timesheets are filed under the row id (`formerPersonRecordNeeded`). */
  recordNeeded: boolean
  /** `users/{rowId}` exists (the security rules then check the record against that users document, not the row). */
  usersDocumentWithRowId: boolean
  /** The record could be built (`formerPersonRecordFields` returned one). */
  recordBuilt: boolean
}

export type LeftoverRowRemovalRefusal = 'gone' | 'personFound' | 'inUse' | 'unknownBookings' | 'cannotKeepName'

export type LeftoverRowRemovalPlan =
  | { action: 'delete' }
  | { action: 'deleteWithRecord' }
  | { action: 'refuse'; reason: LeftoverRowRemovalRefusal }

export const LEFTOVER_ROW_REFUSAL_MESSAGES: Record<LeftoverRowRemovalRefusal, string> = {
  gone: 'This row was already removed.',
  personFound: 'Someone in the company now uses this row, so it was not removed. Reload the page.',
  inUse: 'This row still has bookings from today on, so it was not removed. Delete or move those bookings first.',
  unknownBookings: 'Could not check this row’s bookings, so it was not removed. Try again.',
  cannotKeepName:
    'Bookings, leave or timesheets are filed under this row, and their name could not be kept, so it was not removed.',
}

export function leftoverRowRemovalPlan(input: LeftoverRowRemovalInput): LeftoverRowRemovalPlan {
  if (!input.rowExists) return { action: 'refuse', reason: 'gone' }
  if (input.personFound) return { action: 'refuse', reason: 'personFound' }
  if (input.futureBookings == null) return { action: 'refuse', reason: 'unknownBookings' }
  if (input.futureBookings > 0) return { action: 'refuse', reason: 'inUse' }
  // An existing record already names everything filed under this id (its document id is the row id).
  if (input.recordExists || !input.recordNeeded) return { action: 'delete' }
  if (input.usersDocumentWithRowId || !input.recordBuilt) return { action: 'refuse', reason: 'cannotKeepName' }
  return { action: 'deleteWithRecord' }
}

/** Confirm text before removing a row. */
export function leftoverRowRemovalConfirm(row: { kind: 'manager' | 'operative'; name: string }): string {
  const list = row.kind === 'manager' ? 'Managers' : 'Operatives'
  return `Remove "${row.name}" from the ${list} list? Past bookings, leave and timesheets filed under it keep this name. This cannot be undone.`
}
