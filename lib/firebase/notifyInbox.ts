/**
 * iOS parity source: Core/NotificationService.swift saveNotification
 * Spec: docs/ios-parity/sections/09-clients.md
 */

import { collection, doc, getDoc, getDocsFromServer, query, runTransaction, serverTimestamp, setDoc, where } from 'firebase/firestore'
import { notificationCreateFields, notificationRelatedIdFor, type NotificationCreateInput } from '@/lib/canonical'
import { auth, db } from '@/lib/firebase/config'
import { parseFirestoreDate } from '@/lib/firebase/firestoreUtils'
import { serializeNotification } from '@/lib/ios-parity/converters'
import { newUppercaseUuid } from '@/lib/ios-parity/uuid'

/** True when the row was made now, false when one stood under the given id already. */
export async function saveInboxNotification(input: {
  organizationId: string
  type: string
  title: string
  message: string
  userId?: string | null
  relatedId?: string | null
  requiresPermission?: string | null
  deepLinkUserId?: string | null
  deepLinkWeekStart?: Date | null
  dayKey?: string | null
  catalogue?: 'projects' | 'smallWorks' | null
  /** Rulebook 1.40.0 `notificationCreateFields`: inbox-only text under the message, never pushed. */
  detail?: string | null
  id?: string
  /**
   * Rulebook §13: who caused the row. Defaults to the signed-in user (security rules require exactly that uid when
   * present). Pass null only for a scheduled notice nobody caused (the submission reminder), so the push function's
   * "never push to the actor" guard does not silence the signed-in user's own reminder.
   */
  actorUserId?: string | null
  /**
   * Rulebook 1.16.0 §13: only a scheduled type (`SCHEDULED_NOTIFICATION_TYPES`) written ahead of time passes its due
   * instant. Every other row is written with the server time (`notificationCreatedAtIsServerTime`), never this
   * browser's clock.
   */
  scheduledAt?: Date | null
}): Promise<boolean> {
  if (!db) return false
  const id = input.id || newUppercaseUuid()
  const validated = serializeNotification({
    organizationId: input.organizationId,
    type: input.type,
    title: input.title,
    message: input.message,
    userId: input.userId ?? null,
    // Rulebook 1.10.0: the relatedId kind per type is `notificationRelatedIdFor` (one source for both apps).
    relatedId: notificationRelatedIdFor(input.type, input.relatedId ?? null),
    requiresPermission: input.requiresPermission ?? null,
    deepLinkUserId: input.deepLinkUserId ?? null,
    deepLinkWeekStart: input.deepLinkWeekStart ?? null,
    isRead: false,
    createdAt: new Date(),
  })
  const ref = doc(db, 'organizations', input.organizationId, 'notifications', id)
  // Rulebook 1.9.0 §13 `notificationCreateFields`: a row is created once. A deterministic (dedupe) id that already
  // exists is left alone, so its read state is never reset. A row this account may not read is not checked here:
  // the security rules refuse a non-admin update of someone else's row.
  let stored: Record<string, unknown> | null = null
  if (input.id) {
    stored = await getDoc(ref)
      .then((snap) => (snap.exists() ? (snap.data() as Record<string, unknown>) : null))
      .catch(() => null)
  }
  const create = notificationCreateFields(
    {
      ...validated,
      actorUserId: inboxActorUserId(input.actorUserId) || null,
      dayKey: input.dayKey ?? null,
      catalogue: input.catalogue ?? null,
      detail: input.detail ?? null,
      createdAt: input.scheduledAt ?? null,
      serverTimestamp: serverTimestamp(),
    } as NotificationCreateInput,
    stored
  )
  if (!create) return false
  await setDoc(ref, create.set)
  return true
}

/** The notices about one record, as the server has them. Admins only (§16). */
export async function readInboxNotificationsAbout(organizationId: string, relatedId: string) {
  const found = await getDocsFromServer(query(collection(db, 'organizations', organizationId, 'notifications'), where('relatedId', '==', relatedId)))
  return found.docs.map((row) => {
    const { type, userId, createdAt } = row.data()
    return { id: row.id, type: String(type ?? ''), userId: String(userId ?? ''), createdAtMs: parseFirestoreDate(createdAt)?.getTime() ?? null }
  })
}

/**
 * Takes back a notice written ahead of its time (a deadline's reminder) that has not been shown yet. Admins only (§16).
 * True once the server says it is gone; it fails when there is no answer.
 */
export function deleteInboxNotificationToCome(organizationId: string, id: string): Promise<boolean> {
  const ref = doc(db, 'organizations', organizationId, 'notifications', id)
  return runTransaction(db, async (transaction) => {
    const stored = await transaction.get(ref)
    if (!stored.exists()) return true
    const showsAt = parseFirestoreDate(stored.data().createdAt)
    if (!showsAt || showsAt.getTime() <= Date.now()) return false
    transaction.delete(ref)
    return true
  })
}

/** The signed-in uid (`actorUserId` on every inbox row), unless the caller passes null for a scheduled notice. */
export function inboxActorUserId(explicit?: string | null): string {
  if (explicit === null) return ''
  // Security rules accept only the signed-in uid, so any other value is never written.
  return String(auth?.currentUser?.uid ?? '').trim()
}
