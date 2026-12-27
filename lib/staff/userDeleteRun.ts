/**
 * Runs the plan of `userDeleteWrites` (rulebook §11), one batch for each step. A refused step is looked at on the server
 * first: when only its answer was lost it is done, although the second sending was refused (`userDeleteStepOutcome`), and
 * the plan carries on. A plan that stopped once the person was gone is kept, and pressing Delete again finishes that same
 * plan, never a new one. Kept in memory: a page that is loaded again has no plan to finish.
 */
import { plainErrorReason } from '@/lib/errors/plainError'
import {
  collection,
  deleteField,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentSnapshot,
} from 'firebase/firestore'
import {
  userDeleteLookBack,
  userDeleteStepOutcome,
  type ServerCopy,
  type UserDeleteStep,
  type UserDeleteStepOutcome,
  type UserDeleteWrite,
} from '@/lib/canonical'
import { withTimeout } from '@/lib/client/withTimeout'
import { auth, db } from '@/lib/firebase/config'
import { serverCopyOf } from '@/lib/firebase/newRecordWrite'
import { isPermissionDenied } from '@/lib/people/formerPeople'
import type { AccountsOnEmail } from '@/lib/stores/userStore'
import { WRITE_CONFIRM_TIMEOUT_MS } from '@/lib/works/watchWrite'

export type UserDeleteResult = {
  /** A former-person record (rulebook 1.59.0) was refused and the delete went ahead without it. Said once. */
  formerRecordSkipped: boolean
  /** The account is known to be deleted. */
  gone: boolean
  /** The same, and this is the first answer that says so: what follows a delete is done once, not at each press. */
  goneNow: boolean
  /** Null: nothing is left. Else what stopped, for `userDeleteLeftMessage`; pressing Delete again carries on. */
  left: { steps: UserDeleteStep['step'][]; outcome: Exclude<UserDeleteStepOutcome, 'done'>; reason: string } | null
  /** Who else in the company has the person's email, as read for the plan (`removeFromManagedJobs`). */
  onEmail?: AccountsOnEmail
}

export type UserDeletePlan = {
  organizationId: string
  userId: string
  /** The company the person's users document names. */
  accountOrganizationId: unknown
  steps: UserDeleteStep[]
  formerRecordSkipped: boolean
  onEmail?: AccountsOnEmail
  /** Called once, when the account is known to be deleted. */
  onGone: () => void
}

type Run = UserDeletePlan & { next: number; gone: boolean; goneTold: boolean; skippedTold: boolean; running: Promise<UserDeleteResult> | null }

const unfinished = new Map<string, Run>()
const keyOf = (organizationId: string, userId: string) => `${auth?.currentUser?.uid ?? ''}|${organizationId}|${userId}`

const isOptional = (write: UserDeleteWrite) => write.op !== 'update' && write.optional === true
const onServer = (read: () => Promise<DocumentSnapshot | undefined>) => serverCopyOf(() => withTimeout(read(), WRITE_CONFIRM_TIMEOUT_MS, 'look-back'))

/** The person's account as the server has it. The rules refuse a look at one that is gone; the company's list shows it is. */
async function accountOnServer(run: Pick<Run, 'organizationId' | 'userId' | 'accountOrganizationId'>): Promise<ServerCopy> {
  const read = await onServer(() => getDocFromServer(doc(db, 'users', run.userId)))
  if (read.state !== 'refused' || run.accountOrganizationId !== run.organizationId) return read
  return onServer(async () => {
    const listed = query(collection(db, 'users'), where('organizationId', '==', run.organizationId), where(documentId(), '==', run.userId))
    return (await getDocsFromServer(listed)).docs[0]
  })
}

const deletesAccount = (run: Run, writes: ReadonlyArray<UserDeleteWrite>) => writes.some((write) => write.op === 'delete' && write.path === `users/${run.userId}`)

async function lookBack(run: Run, writes: ReadonlyArray<UserDeleteWrite>): Promise<UserDeleteStepOutcome> {
  return userDeleteStepOutcome(
    await Promise.all(
      userDeleteLookBack(writes).map(async (write) => ({
        write,
        read: write.path === `users/${run.userId}` ? await accountOnServer(run) : await onServer(() => getDocFromServer(doc(db, write.path))),
      }))
    )
  )
}

/** Null once the server has it, else the refusal. */
async function commit(writes: ReadonlyArray<UserDeleteWrite>): Promise<unknown> {
  const batch = writeBatch(db)
  for (const write of writes) {
    const ref = doc(db, write.path)
    if (write.op === 'delete') batch.delete(ref)
    else if (write.op === 'update') batch.update(ref, Object.fromEntries(write.deleteFields.map((field) => [field, deleteField()])))
    else batch.set(ref, { ...write.fields, ...Object.fromEntries(write.serverTimestampFields.map((field) => [field, serverTimestamp()])) })
  }
  try {
    await batch.commit()
    return null
  } catch (error) {
    return error ?? new Error('The server refused it.')
  }
}

async function runStep(run: Run, writes: UserDeleteWrite[]): Promise<{ outcome: UserDeleteStepOutcome; error: unknown }> {
  const error = await commit(writes)
  if (!error) return { outcome: 'done', error: null }
  const outcome = await lookBack(run, writes)
  const optional = writes.filter(isOptional)
  if (outcome === 'done' || optional.length === 0 || !isPermissionDenied(error)) return { outcome, error }
  // Rulebook 1.59.0, 1.82.0: older security rules refuse the optional writes (the former-person record, an Operatives
  // manager's delete of the `memberNames` entry), and the delete must still happen: the same batch again without them.
  console.warn('[userDeleteRun] optional writes left out', error)
  const rest = writes.filter((write) => !isOptional(write))
  const again = rest.length > 0 ? await commit(rest) : null
  const second = again ? await lookBack(run, rest) : 'done'
  if (second !== 'done') return { outcome: second, error: again }
  const record = optional.find((write) => write.op === 'set')
  // Refused twice and done all the same: the first batch was the one saved when its record is there.
  if (record && !(again && (await onServer(() => getDocFromServer(doc(db, record.path)))).state === 'found')) run.formerRecordSkipped = true
  return { outcome: 'done', error: null }
}

async function carryOn(key: string, run: Run): Promise<UserDeleteResult> {
  const result = (left: UserDeleteResult['left']): UserDeleteResult => {
    const goneNow = run.gone && !run.goneTold
    const formerRecordSkipped = run.gone && run.formerRecordSkipped && !run.skippedTold
    run.goneTold ||= goneNow
    run.skippedTold ||= formerRecordSkipped
    return { formerRecordSkipped, gone: run.gone, goneNow, left, onEmail: run.onEmail }
  }
  while (run.next < run.steps.length) {
    const { writes } = run.steps[run.next]
    const { outcome, error } = await runStep(run, writes)
    if (outcome === 'done') {
      run.next += 1
      if (!run.gone && deletesAccount(run, writes)) {
        run.gone = true
        run.onGone()
      }
      continue
    }
    // The person is still there: a refusal is said as it is, and the next press reads everything again.
    if (!run.gone && (outcome === 'notDone' || !deletesAccount(run, writes))) {
      unfinished.delete(key)
      throw error
    }
    const reason = plainErrorReason(error)
    return result({ steps: run.steps.slice(run.next).map((step) => step.step), outcome, reason })
  }
  unfinished.delete(key)
  return result(null)
}

function start(key: string, run: Run, onQueued?: () => void): Promise<UserDeleteResult> {
  onQueued?.()
  run.running ??= carryOn(key, run).finally(() => {
    run.running = null
  })
  return run.running
}

/** Runs a new plan. Rejects only when the person is still there. */
export function runUserDelete(plan: UserDeletePlan, onQueued?: () => void): Promise<UserDeleteResult> {
  const key = keyOf(plan.organizationId, plan.userId)
  const run: Run = { ...plan, next: 0, gone: false, goneTold: false, skippedTold: false, running: null }
  unfinished.set(key, run)
  return start(key, run, onQueued)
}

/**
 * Pressed again: the plan that did not get to its end, carried on from where it stopped. Null when there is none, or when
 * the server shows the person there: nothing was deleted, or they came back under the same id, so the app plans anew.
 */
export async function resumeUserDelete(organizationId: string | undefined, userId: string, onQueued?: () => void): Promise<UserDeleteResult | null> {
  const key = keyOf((organizationId ?? '').trim(), userId)
  const run = unfinished.get(key)
  if (!run) return null
  if (!run.running && (await accountOnServer(run)).state === 'found') {
    unfinished.delete(key)
    return null
  }
  return start(key, run, onQueued)
}
