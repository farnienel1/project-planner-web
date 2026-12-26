/**
 * The Weekly report's and Payrun Snapshot's reads, kept apart from what they mean: a read that fails is told from one
 * that finds nothing, and `reportReadsCheck` (rulebook §7) stops the report. Failures are reported to Errors.
 */
import { collection, getDocsFromServer, query, where } from 'firebase/firestore'
import { employmentTypeChangeUnread, recordDatesOffCalendar, weeklyReportPersonName } from '@/lib/canonical'
import { reportClientError } from '@/lib/clientErrors/reportClientError'
import { db } from '@/lib/firebase/config'
import type { User } from '@/types'

/** Who has a stored change of employment type whose day is on no calendar: their pay cannot be worked out. */
export function employmentTypeUnreadNames(users: ReadonlyArray<User>): string[] {
  return users.filter(employmentTypeChangeUnread).map((user) => weeklyReportPersonName(user, null))
}

export type StoredDocument = { id: string; data: Record<string, unknown> }

/** A person's stored timesheet documents under one id. From the server: offline, the cache would answer "none". */
export async function readStoredTimesheets(organizationId: string, userId: string): Promise<StoredDocument[]> {
  const snap = await getDocsFromServer(query(collection(db, 'organizations', organizationId, 'settings'), where('userId', '==', userId)))
  return snap.docs.map((row) => ({ id: row.id, data: row.data() as Record<string, unknown> }))
}

/** The answer, or that the read failed, and whether the server refused it: asking again cannot help then. */
export async function readOrRefused<T>(read: () => Promise<T>): Promise<{ value: T; refused: false } | { value: null; refused: boolean }> {
  try {
    return { value: await read(), refused: false }
  } catch (error) {
    void reportClientError('caught', error)
    return { value: null, refused: (error as { code?: unknown } | null)?.code === 'permission-denied' }
  }
}

/** The answer, or null when the read failed. */
export async function readOrNull<T>(read: () => Promise<T>): Promise<T | null> {
  return (await readOrRefused(read)).value
}

/**
 * Every document of the given people (once each), and the names of the people whose timesheets could not all be read: a
 * sheet with a day no calendar has counts as not read.
 */
export async function readTimesheetsOf(
  people: ReadonlyArray<{ name: string; userIds: ReadonlyArray<string> }>,
  read: (userId: string) => Promise<StoredDocument[]>
): Promise<{ documents: StoredDocument[]; failedNames: string[] }> {
  const userIds = [...new Set(people.flatMap((person) => person.userIds))]
  const answers = new Map(await Promise.all(userIds.map(async (userId) => [userId, await readOrNull(() => read(userId))] as const)))
  return {
    documents: [...new Map([...answers.values()].flatMap((rows) => rows ?? []).map((row) => [row.id, row])).values()],
    failedNames: people
      .filter((person) => person.userIds.some((userId) => !answers.get(userId) || answers.get(userId)!.some((row) => recordDatesOffCalendar('settings', row.data))))
      .map((person) => person.name),
  }
}
