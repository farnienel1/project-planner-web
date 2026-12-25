/**
 * Data health → "People with more than one Operatives row": the admin's **Keep one row** (owner 23 Dec). Every decision
 * is the rulebook's (`duplicateOperativeRowsTidyPlan`); this file only reads and writes. The rows are read fresh from
 * the server for the question, and again inside one transaction for the save: any change in between refuses it whole.
 * Partial updates with write metadata; nothing is deleted and no pay field is sent.
 */
import { doc, getDocFromServer, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore'
import {
  duplicateOperativeRowsTidyPlan,
  OPERATIVE_ROWS_TIDY_CHANGED_MESSAGE,
  OPERATIVE_ROWS_TIDY_REFUSAL_MESSAGES,
  parsePayProfileDocument,
  PAY_PROFILES_COLLECTION,
  PAY_PROFILE_FIELDS,
  payEditorStartingValues,
  writeMetadataFields,
  type BookingPersonDocument,
  type OperativeRowsTidyPlan,
} from '@/lib/canonical'
import { readsPersonPayProfile } from '@/lib/pay/payProfileOverlay'
import { securitySwitchesReady } from '@/lib/access/securitySwitches'
import { withTimeout } from '@/lib/client/withTimeout'

/** Every pay field blank, so only what the login holds now is read. */
const NO_PAY = Object.fromEntries(PAY_PROFILE_FIELDS.map((field) => [field, null]))

/** How long the save waits for the server (the transaction may still land afterwards). */
export const OPERATIVE_ROWS_TIDY_WAIT_MS = 20_000

export const OPERATIVE_ROWS_TIDY_UNCONFIRMED_MESSAGE =
  'The server has not answered yet. Check your connection — the change may still arrive. Reload the page before trying again.'

export type OperativeRowsTidyScope = {
  organizationId: string
  rowIds: ReadonlyArray<string>
  /** Every users document of the organisation (the open roster). */
  users: ReadonlyArray<BookingPersonDocument>
  timeZone: string
  currency: string
}

export type OperativeRowsTidyQuestion = {
  plan: OperativeRowsTidyPlan
  /** `operativeRowFingerprint` per row id, as the admin was asked about them. */
  fingerprints: Record<string, string>
}

/**
 * A stored row as one string: field order never matters, timestamps compare as instants and a document reference by its
 * path (its inside points back at the whole app). Anything that points back at itself is cut, never followed.
 */
export function operativeRowFingerprint(data: unknown): string {
  const open = new Set<object>()
  const plain = (value: unknown): unknown => {
    if (value == null || typeof value !== 'object') return value === undefined ? null : value
    const reference = value as { path?: unknown; firestore?: unknown }
    if (reference.firestore && typeof reference.path === 'string') return { ref: reference.path }
    if (open.has(value)) return { cycle: true }
    open.add(value)
    try {
      return inside(value)
    } finally {
      open.delete(value)
    }
  }
  const inside = (value: object): unknown => {
    const withMillis = value as { toMillis?: () => number }
    if (typeof withMillis.toMillis === 'function') return { ms: withMillis.toMillis() }
    if (value instanceof Date) return { ms: value.getTime() }
    if (Array.isArray(value)) return value.map(plain)
    const map = value as Record<string, unknown>
    return Object.keys(map).sort().map((key) => [key, plain(map[key])])
  }
  return JSON.stringify(plain(data))
}

const rowRef = (db: Firestore, organizationId: string, id: string) => doc(db, 'organizations', organizationId, 'operatives', id)

/** The ids a person's pay profile may be stored under: their own, then a former one (`payEditorRecord`). */
const payProfileIds = (user: BookingPersonDocument): string[] => [
  user.id,
  ...(Array.isArray(user.data.formerUserIds) ? user.data.formerUserIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '') : []),
]

/**
 * The users documents, those on the rows' email with their pay as pay screens read it: their pay profile laid over while
 * private pay is on (`payEditorStartingValues`). The plan refuses rows with different pay when the person has no rate of their own.
 */
async function usersWithPay(
  organizationId: string,
  users: ReadonlyArray<BookingPersonDocument>,
  rows: ReadonlyArray<BookingPersonDocument>,
  loadProfile: (id: string) => Promise<Record<string, unknown> | null>
): Promise<BookingPersonDocument[]> {
  await securitySwitchesReady()
  if (!readsPersonPayProfile(organizationId)) return [...users]
  const emailOf = (row: BookingPersonDocument) => String(row.data.email ?? '').trim().toLowerCase()
  const emails = new Set(rows.map(emailOf).filter(Boolean))
  const out: BookingPersonDocument[] = []
  for (const user of users) {
    if (!emails.has(emailOf(user))) {
      out.push(user)
      continue
    }
    let profile: ReturnType<typeof parsePayProfileDocument> | null = null
    for (const id of payProfileIds(user)) {
      const stored = await loadProfile(id)
      if (stored) {
        profile = parsePayProfileDocument(id, stored)
        break
      }
    }
    // Not a page: the plan compares the pay this company's timesheets are worked out with, so nothing is left out here.
    out.push({ id: user.id, data: payEditorStartingValues(user.data, profile, { privatePay: true }).record })
  }
  return out
}

const payProfileRef = (db: Firestore, organizationId: string, id: string) => doc(db, 'organizations', organizationId, PAY_PROFILES_COLLECTION, id)

function planFor(scope: OperativeRowsTidyScope, rows: BookingPersonDocument[], users = scope.users) {
  return duplicateOperativeRowsTidyPlan({
    organizationId: scope.organizationId,
    rows,
    rowIds: scope.rowIds,
    users,
    timeZone: scope.timeZone,
    currency: scope.currency,
  })
}

/** The question: the rows as the server has them now, and what would be done. */
export async function askOperativeRowsTidy(
  db: Firestore,
  scope: OperativeRowsTidyScope
): Promise<{ refused: string } | OperativeRowsTidyQuestion> {
  const snaps = await withTimeout(
    Promise.all(scope.rowIds.map((id) => getDocFromServer(rowRef(db, scope.organizationId, id)))),
    OPERATIVE_ROWS_TIDY_WAIT_MS,
    'The rows could not be read. Check your connection and try again.'
  )
  const rows = snaps.filter((snap) => snap.exists()).map((snap) => ({ id: snap.id, data: snap.data() as Record<string, unknown> }))
  const users = await withTimeout(
    usersWithPay(scope.organizationId, scope.users, rows, async (id) => {
      const snap = await getDocFromServer(payProfileRef(db, scope.organizationId, id))
      return snap.exists() ? (snap.data() as Record<string, unknown>) : null
    }),
    OPERATIVE_ROWS_TIDY_WAIT_MS,
    'This person’s pay could not be read. Check your connection and try again.'
  )
  const plan = planFor(scope, rows, users)
  if (!plan.ok) return { refused: plan.message }
  return { plan, fingerprints: Object.fromEntries(rows.map((row) => [row.id, operativeRowFingerprint(row.data)])) }
}

/** The save the admin agreed to: one transaction over every row and the person's account. */
export async function applyOperativeRowsTidy(
  db: Firestore,
  input: OperativeRowsTidyScope & { question: OperativeRowsTidyQuestion; actorUserId: string }
): Promise<{ refused: string } | { plan: OperativeRowsTidyPlan }> {
  const { question } = input
  return withTimeout(
    runTransaction(db, async (tx) => {
      const rows: BookingPersonDocument[] = []
      for (const id of input.rowIds) {
        const snap = await tx.get(rowRef(db, input.organizationId, id))
        if (!snap.exists()) return { refused: OPERATIVE_ROWS_TIDY_REFUSAL_MESSAGES.gone }
        const data = snap.data() as Record<string, unknown>
        if (operativeRowFingerprint(data) !== question.fingerprints[id]) return { refused: OPERATIVE_ROWS_TIDY_CHANGED_MESSAGE }
        rows.push({ id: snap.id, data })
      }
      const account = await tx.get(doc(db, 'users', question.plan.userId))
      const users = input.users.flatMap((user) =>
        user.id !== question.plan.userId
          ? [user]
          : account.exists()
            ? // A rate taken off the login since the question was asked must not count.
              [{ id: account.id, data: { ...user.data, ...NO_PAY, ...(account.data() as Record<string, unknown>) } }]
            : []
      )
      const paid = await usersWithPay(input.organizationId, users, rows, async (id) => {
        const snap = await tx.get(payProfileRef(db, input.organizationId, id))
        return snap.exists() ? (snap.data() as Record<string, unknown>) : null
      })
      const plan = planFor(input, rows, paid)
      if (!plan.ok) return { refused: plan.message }
      const stamp = { ...writeMetadataFields(input.actorUserId, 'web'), updatedAt: serverTimestamp() }
      if (Object.keys(plan.keepSet).length > 0) {
        tx.update(rowRef(db, input.organizationId, plan.keepRowId), { ...plan.keepSet, ...stamp } as never)
      }
      for (const row of plan.retire) tx.update(rowRef(db, input.organizationId, row.id), { ...row.set, ...stamp } as never)
      return { plan }
    }),
    OPERATIVE_ROWS_TIDY_WAIT_MS,
    OPERATIVE_ROWS_TIDY_UNCONFIRMED_MESSAGE
  )
}
