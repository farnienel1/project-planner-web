/**
 * Saves changes to one job's deadlines, one after another (rulebook §23 `deadlineListSavePlan`).
 *
 * A save is given the change, not the finished deadline, and makes it on the copy the person had open or, when this
 * screen has saved the deadline since, on that newer copy of its own. So two quick presses are both kept, and a try
 * whose answer was lost can be made again. Only a copy this screen wrote itself is ever used that way, and only while
 * it is exactly what is stored: a change by somebody else is still refused.
 */

import { deadlineListSavePlan, deadlineNotAppliedMessage } from '@/lib/canonical'
import type { DeadlineListSavePlan } from '@/lib/canonical'
import { withTimeout } from '@/lib/client/withTimeout'
import { deadlineForSave, deadlineRowWithTimestamps, deadlineStoredRow, parseDeadline, serializeDeadline } from '@/lib/deadlines/codec'
import type { Deadline } from '@/lib/deadlines/types'

export const DEADLINE_SAVE_LIMIT_MS = 20_000
export const DEADLINE_SAVE_TIMEOUT_MESSAGE = 'Could not save the deadline. Check your connection and try again.'

/** Not saved: somebody else changed the deadline (`current` is theirs) or deleted it (`current` is null). */
export class DeadlineChangedError extends Error {
  constructor(
    message: string,
    readonly current: Deadline | null
  ) {
    super(message)
    this.name = 'DeadlineChangedError'
  }
}

/** One change to one deadline. `opened` is the copy the person had open, null for a new deadline. */
export type DeadlineEdit = {
  id: string
  opened: Deadline | null
  /** The deadline with the change made on `from`; null only for a new one. Returning `from` itself changes nothing. */
  change: (from: Deadline | null) => Deadline
}

export type DeadlineListWrite = { items: unknown[]; set: DeadlineListSavePlan['set'] }

/**
 * Runs `decide` on the list as stored now and writes what it returns (null: nothing), in one transaction. It may call
 * `decide` again when the list changed meanwhile.
 */
export type DeadlineTransaction = (decide: (stored: unknown[]) => DeadlineListWrite | null) => Promise<unknown>

export type DeadlineSaveResult = {
  /** The whole list as it is now stored. */
  items: Deadline[]
  saved: Deadline | null
  assignments: DeadlineListSavePlan['assignments']
  /** Why it was not saved, with the deadline as somebody else left it (null: deleted). */
  refused: { message: string; current: Deadline | null } | null
}

/** The stored `items`, soonest due first and no due date last. The list's own order is the rulebook's `deadlineList`. */
export function deadlinesFromRows(rows: unknown[], projectId: string): Deadline[] {
  return rows
    .map((row) => (row && typeof row === 'object' ? parseDeadline(row as Record<string, unknown>, projectId) : null))
    .filter((row): row is Deadline => row !== null)
    .sort((a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity) || 0)
}

const sameId = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const rowOf = (copy: Deadline) => deadlineStoredRow(copy) ?? serializeDeadline(copy)

/** Whether the list holds this copy exactly as it is: the rulebook would let a delete of it through. */
function holds(projectId: string, stored: unknown[], copy: Deadline): boolean {
  return deadlineListSavePlan({ projectId, stored, base: [deadlineForSave(copy)], next: [], loaded: [rowOf(copy)] }).changed
}

/** A write this screen made (or tried to make), from one copy to the next. */
type Step = { from: Deadline | null; to: Deadline }
const STEPS_KEPT = 20

/** The copy to change: this screen's own newest copy of what was opened, while it is what is stored; else `opened`. */
function copyToChange(projectId: string, stored: unknown[], opened: Deadline | null, steps: Step[]): Deadline | null {
  const copies: (Deadline | null)[] = [opened]
  for (const { from, to } of steps) {
    if (copies.some((copy) => copy === from || (copy && from && holds(projectId, [rowOf(from)], copy)))) copies.push(to)
  }
  return copies.reverse().find((copy) => copy && holds(projectId, stored, copy)) ?? opened
}

export function createDeadlineSaver(limitMs: number = DEADLINE_SAVE_LIMIT_MS) {
  const queues = new Map<string, Promise<unknown>>()
  const steps = new Map<string, Step[]>()

  async function run(job: string, projectId: string, edit: DeadlineEdit, transact: DeadlineTransaction): Promise<DeadlineSaveResult> {
    const key = `${job}:${edit.id.trim().toLowerCase()}`
    const made = new Map<Deadline | null, Deadline>()
    const answer: { result: DeadlineSaveResult | null } = { result: null }
    let over = false
    const decide = (stored: unknown[]): DeadlineListWrite | null => {
      // Nothing is written once the person has been told it did not save.
      if (over) throw new Error(DEADLINE_SAVE_TIMEOUT_MESSAGE)
      const from = copyToChange(projectId, stored, edit.opened, steps.get(key) ?? [])
      const next = made.get(from) ?? edit.change(from)
      made.set(from, next)
      const plan = deadlineListSavePlan({
        projectId,
        stored,
        base: from ? [deadlineForSave(from)] : [],
        next: [deadlineForSave(next)],
        loaded: from ? [rowOf(from)] : null,
      })
      const rows = plan.rows.map((row) => (row.source === 'stored' ? stored[row.index] : deadlineRowWithTimestamps(row)))
      const items = deadlinesFromRows(rows, projectId)
      const saved = items.find((item) => sameId(item.id, edit.id)) ?? null
      // Nothing to change on a deadline that is gone is still news.
      const message = plan.message ?? (from && !saved ? deadlineNotAppliedMessage([from]) : null)
      answer.result = {
        items,
        saved,
        // Also when the save already went through without an answer: the people's list is written after it.
        assignments: message ? null : plan.assignments,
        refused: message ? { message, current: saved } : null,
      }
      if (!plan.changed) return null
      // Kept before the answer comes back, so a save that went through without one is known next time.
      if (saved) steps.set(key, [...(steps.get(key) ?? []), { from, to: saved }].slice(-STEPS_KEPT))
      return { items: rows, set: plan.set }
    }
    try {
      await withTimeout(transact(decide), limitMs, DEADLINE_SAVE_TIMEOUT_MESSAGE)
    } finally {
      over = true
    }
    if (!answer.result) throw new Error(DEADLINE_SAVE_TIMEOUT_MESSAGE)
    return answer.result
  }

  return {
    /** Saves one change after the saves already waiting for this job. */
    save(job: string, projectId: string, edit: DeadlineEdit, transact: DeadlineTransaction): Promise<DeadlineSaveResult> {
      const work = (queues.get(job) ?? Promise.resolve()).then(() => run(job, projectId, edit, transact))
      const settled = work.then(
        () => undefined,
        () => undefined
      )
      queues.set(job, settled)
      void settled.then(() => {
        if (queues.get(job) === settled) queues.delete(job)
      })
      return work
    },
  }
}
