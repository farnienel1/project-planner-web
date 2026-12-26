/**
 * A save whose answer was lost (owner's list, points 35 and 36).
 *
 * Firestore sends a write again when only its answer was lost (a weak signal). Where the security rules let a document be
 * added but never changed (`annualLeaveAdjustments`, the saved reports), or let a delete run only while the account is
 * there, the second one is refused although the first was saved. So an app never says "failed" from the refusal alone: it
 * looks at the server's copy, and these functions say what that copy means. An app only reads and passes on what it read.
 *
 *  - A NEW document has an id the app makes once for that form and keeps until the server's answer is known and was shown,
 *    so a second press writes the same document and never a second one: `newRecordSaveOutcome`. An answer that came too
 *    late to be shown is kept with the id and given to the next press, which then writes nothing.
 *  - A step of `userDeleteWrites` is one batch, saved whole or not at all: `userDeleteLookBack`, `userDeleteStepOutcome`.
 *    What is left goes into words with `userDeleteLeftMessage`.
 */

import { annualLeaveAdjustmentLabel } from './annualLeaveAdjustments'
import { ANNUAL_LEAVE_ADJUSTMENT_COPY } from './leaveDecisions'
import type { UserDeleteStep, UserDeleteWrite } from './userDelete'

/**
 * One document as the SERVER has it, never the device's own copy.
 *  - `found` / `missing`: the server's answer. `unsent`: this device still holds a write of its own to it, so what was read
 *    may be that write and not the server's copy.
 *  - `refused`: the server does not show it to this person. The rules often answer so for a document that is not there.
 *  - `unreached`: no answer (no signal, a time-out).
 */
export type ServerCopy = {
  state: 'found' | 'missing' | 'refused' | 'unreached'
  /** The stored fields, with `found`. */
  fields?: Record<string, unknown> | null
  unsent?: boolean | null
}

/**
 *  - `saved`: it is there with what was sent.
 *  - `otherSaved`: it is there with other values: an earlier press was saved, with what the form held then.
 *  - `notSaved`: the server says it is not there.
 *  - `unknown`: nobody can say yet. Never worded as a failure; pressing again writes the same document.
 */
export type NewRecordOutcome = 'saved' | 'otherSaved' | 'notSaved' | 'unknown'

/** Whether `stored` has every text, number and yes/no of `sent`. Times (the server's own), lists and maps are not compared. */
function holdsWhatWasSent(stored: Record<string, unknown>, sent: Record<string, unknown>): boolean {
  return Object.entries(sent).every(
    ([field, value]) => !['string', 'number', 'boolean'].includes(typeof value) || stored[field] === value
  )
}

/** What became of a new document, from the server's copy read after its write was refused or got no answer. */
export function newRecordSaveOutcome(input: { sent: Record<string, unknown>; read: ServerCopy }): NewRecordOutcome {
  const read = input?.read
  if (!read || read.unsent || read.state === 'refused' || read.state === 'unreached') return 'unknown'
  if (read.state === 'missing') return 'notSaved'
  return holdsWhatWasSent(read.fields ?? {}, input.sent ?? {}) ? 'saved' : 'otherSaved'
}

export const ANNUAL_LEAVE_ADJUSTMENT_UNKNOWN_MESSAGE =
  'It is not known yet whether this adjustment was saved. Check your connection, then press Save adjustment again: it is never added twice.'

/**
 * What the leave adjustment form says: null once it is saved (`annualLeaveAdjustmentSuccessMessage`). `storedDays`: the
 * days that were saved. With `otherSaved` the form closes, so the days in it are not sent by mistake. `kept`: this press
 * got the late answer to an earlier one and wrote nothing, so it says so, also for the same days: they may be meant a
 * second time. `typedSince`: the form no longer holds what this answer is about; it stays open with what was typed, and
 * the words say what was saved.
 */
export function annualLeaveAdjustmentSaveMessage(input: {
  outcome: NewRecordOutcome
  storedDays?: unknown
  kept?: boolean | null
  typedSince?: boolean | null
}): string | null {
  switch (input?.outcome) {
    case 'saved':
    case 'otherSaved': {
      if (input.outcome === 'saved' && !input.typedSince && !input.kept) return null
      const days = Number(input.storedDays)
      const earlier = Number.isFinite(days) && days !== 0 ? ` (${annualLeaveAdjustmentLabel(days)})` : ''
      const next = input.typedSince
        ? 'What is in the form now is not added yet: press Save adjustment to add it too.'
        : input.outcome === 'saved'
          ? 'Nothing was added now. To add more, make a new adjustment.'
          : 'What you entered now was not added. To change it, make a new adjustment.'
      return `Your earlier try was saved${earlier}. ${next}`
    }
    case 'notSaved':
      return ANNUAL_LEAVE_ADJUSTMENT_COPY.failed
    default:
      return ANNUAL_LEAVE_ADJUSTMENT_UNKNOWN_MESSAGE
  }
}

/** A price work, expenses or overtime report the server says was not saved, and one whose save got no answer. */
export const CLAIM_REPORT_NOT_SAVED_MESSAGE = 'The report could not be made.'
export const CLAIM_REPORT_UNKNOWN_MESSAGE =
  'It is not known yet whether this report was saved. Check your connection, then generate it again: the same report is never saved twice.'

export const FILE_REPORT_NOT_SENT_MESSAGE = 'The report could not be sent. Try again.'

/**
 * "Report a problem with this file" that got no answer, or was refused: only admins may read these reports, so for anybody
 * else a refusal does not say whether an earlier sending was saved. The words are true in both cases and let them stop.
 */
export const FILE_REPORT_UNKNOWN_MESSAGE = 'It is not known whether your report was sent. You can send it again: the same report is never made twice.'

// MARK: - Deleting a person

/** How many documents of one step are looked at: a step is one batch, so the first ones answer for the rest. */
export const USER_DELETE_LOOK_BACK_LIMIT = 20

/**
 * The writes of a step to look at after it was refused: the ones that must be there (all of them when every one is
 * `optional`), the first `USER_DELETE_LOOK_BACK_LIMIT`.
 */
export function userDeleteLookBack(writes: ReadonlyArray<UserDeleteWrite>): UserDeleteWrite[] {
  const required = (writes ?? []).filter((write) => !(write.op !== 'update' && write.optional === true))
  return (required.length > 0 ? required : [...(writes ?? [])]).slice(0, USER_DELETE_LOOK_BACK_LIMIT)
}

/** Whether `fields` has a value at a path with dots (`members.{uid}`). */
function holdsField(fields: Record<string, unknown> | null | undefined, path: string): boolean {
  let at: unknown = fields
  for (const name of path.split('.')) {
    if (!at || typeof at !== 'object' || !Object.prototype.hasOwnProperty.call(at, name)) return false
    at = (at as Record<string, unknown>)[name]
  }
  return true
}

export type UserDeleteStepOutcome = 'done' | 'notDone' | 'unknown'

/**
 * What became of a step of `userDeleteWrites` that was refused, from the server's copies of `userDeleteLookBack(writes)`:
 * what it deletes is gone, what it writes is there, the fields it takes off are off. `done`: carry on with the next step.
 * `notDone`: it was refused. A document the server does not show says nothing (the rules show nothing of an account that
 * is gone), so another must be seen done; with none, or with no answer to one of them, it is `unknown`.
 */
export function userDeleteStepOutcome(looked: ReadonlyArray<{ write: UserDeleteWrite; read: ServerCopy }>): UserDeleteStepOutcome {
  let seen = false
  let unanswered = false
  for (const { write, read } of looked ?? []) {
    if (read.unsent || read.state === 'unreached') unanswered = true
    else if (read.state !== 'refused') {
      const there = read.state === 'found'
      const done =
        write.op === 'delete' ? !there : write.op === 'set' ? there : there && !write.deleteFields.some((field) => holdsField(read.fields, field))
      if (!done) return 'notDone'
      seen = true
    }
  }
  return seen && !unanswered ? 'done' : 'unknown'
}

const USER_DELETE_LEFT_WORDS: Readonly<Record<UserDeleteStep['step'], string>> = {
  account: "their entry in the company's member list",
  bookings: 'their future bookings',
  rosterRows: 'their row in the Operatives and Managers lists',
  invitations: 'their invitation',
}

function sentence(reason: unknown): string {
  const words = typeof reason === 'string' ? reason.trim() : ''
  return !words ? 'the server refused it.' : /[.!?]$/.test(words) ? words : `${words}.`
}

/**
 * What the person who pressed Delete is told when the plan did not get to its end. `left`: the step that stopped and
 * those after it. `gone`: whether the account is known to be deleted. `outcome`: `notDone` (refused, with `reason`) or
 * `unknown`. `canPressAgain`: the page still has the Delete button for them; pressing it carries on with the same plan.
 * Null when the account is gone and nothing is left. A refusal before the account is gone is the app's own error, not this.
 */
export function userDeleteLeftMessage(input: {
  name: string
  gone: boolean
  left: ReadonlyArray<UserDeleteStep['step']>
  outcome: Exclude<UserDeleteStepOutcome, 'done'>
  reason?: string | null
  canPressAgain: boolean
}): string | null {
  const name = String(input?.name ?? '').trim() || (input.gone ? 'This person' : 'this person')
  if (!input.gone) {
    const next = input.canPressAgain
      ? 'Check your connection, then press Delete again: it carries on where it stopped.'
      : 'Check your connection, then look for them in Manage Users.'
    return `It is not known yet whether ${name} was deleted. ${next}`
  }
  const words = [...new Set((input.left ?? []).map((step) => USER_DELETE_LEFT_WORDS[step]).filter(Boolean))]
  if (words.length === 0) return null
  const what = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
  const said =
    input.outcome === 'notDone'
      ? `${name} was deleted, but removing ${what} failed: ${sentence(input.reason)}`
      : `${name} was deleted. It is not known yet whether ${what} went too.`
  const next = input.canPressAgain ? ' Press Delete again to finish.' : words.includes(USER_DELETE_LEFT_WORDS.bookings) ? ' Check the schedule.' : ''
  return said + next
}
