/**
 * Rulebook 1.40.0 §4.4 (owner decisions 11 Nov H28–H35): manual annual-leave adjustments — web reads and writes.
 * Every rule is in `@/lib/canonical` (`annualLeaveAdjustments.ts`); this file only turns its fields into Firestore
 * calls. Online only (web has no offline mode). A create, never an update or delete (the security rules allow only a
 * create, by an admin or the person's line manager, never the person).
 */
'use client'

import { useEffect, useState } from 'react'
import { collection, query, serverTimestamp, where, type Unsubscribe } from 'firebase/firestore'
import {
  ANNUAL_LEAVE_ADJUSTMENTS_COLLECTION,
  annualLeaveAdjustedNotices,
  annualLeaveAdjustmentCreateFields,
  annualLeaveAdjustmentSaveMessage,
  parseAnnualLeaveAdjustmentDocument,
  writeMetadataFields,
  type AnnualLeaveAdjustment,
  type NewRecordOutcome,
  personSignatureName,
} from '@/lib/canonical'
import { auth, db } from '@/lib/firebase/config'
import { listenToList } from '@/lib/firebase/firstAnswer'
import { saveNewRecord, type NewRecordResult } from '@/lib/firebase/newRecordWrite'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { User } from '@/types'

/** Live adjustments filed under one person's users id (the only query the rules allow a non-admin). */
export function listenAnnualLeaveAdjustments(
  organizationId: string,
  userId: string,
  onChange: (rows: AnnualLeaveAdjustment[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'organizations', organizationId, ANNUAL_LEAVE_ADJUSTMENTS_COLLECTION), where('userId', '==', userId))
  return listenToList(
    q,
    (snap) =>
      onChange(
        snap.docs
          .map((row) => parseAnnualLeaveAdjustmentDocument(row.id, row.data()))
          .filter((row): row is AnnualLeaveAdjustment => row != null)
          .sort((a, b) => (a.createdAtMs ?? Number.MAX_SAFE_INTEGER) - (b.createdAtMs ?? Number.MAX_SAFE_INTEGER))
      ),
    (error) => onError?.(error)
  )
}

/**
 * One person's adjustments, live while the screen is open. Rulebook 1.40.0 (review r306 #9): `loaded` is false until
 * the first answer, and a refused or failed read sets `error` (never an empty list read as "no adjustments"), so a
 * screen shows no balance until the adjustments it includes are known.
 */
export const LEAVE_ADJUSTMENTS_READ_ERROR = 'Could not load the leave adjustments, so the balance is not shown. Try again.'

export function useAnnualLeaveAdjustments(organizationId: string | null | undefined, userId: string | null | undefined): {
  adjustments: AnnualLeaveAdjustment[]
  loaded: boolean
  error: string | null
} {
  const [state, setState] = useState<{ key: string; adjustments: AnnualLeaveAdjustment[]; loaded: boolean; error: string | null }>({
    key: '',
    adjustments: [],
    loaded: false,
    error: null,
  })
  const key = organizationId && userId ? `${organizationId}|${userId}` : ''
  useEffect(() => {
    if (!organizationId || !userId) return undefined
    return listenAnnualLeaveAdjustments(
      organizationId,
      userId,
      (rows) => setState({ key: `${organizationId}|${userId}`, adjustments: rows, loaded: true, error: null }),
      () => setState({ key: `${organizationId}|${userId}`, adjustments: [], loaded: false, error: LEAVE_ADJUSTMENTS_READ_ERROR })
    )
  }, [organizationId, userId])
  return state.key === key
    ? { adjustments: state.adjustments, loaded: state.loaded, error: state.error }
    : { adjustments: [], loaded: false, error: null }
}

/**
 * What became of a press of Save adjustment (`annualLeaveAdjustmentSaveMessage` words it), and the days the server has.
 * `kept`: this press added nothing, it got the late answer to an earlier one.
 */
export type AnnualLeaveAdjustmentSave = { outcome: NewRecordOutcome; storedDays?: unknown; kept?: true }

/** What the adjustment form holds. `saving`: a press is waiting for its answer. */
export type LeaveAdjustmentFormState = { open: boolean; saving: boolean; days: number; reason: string }

/**
 * What the form does with an answer about `sent`, given what it holds `now`: the words, and whether it closes. A form that
 * has something else typed in it by now stays open with that. Null: a late answer the form does not show, because the next
 * press is under way and brings its own.
 */
export function leaveAdjustmentAnswer(input: {
  save: AnnualLeaveAdjustmentSave
  sent: { days: number; reason: string }
  now: LeaveAdjustmentFormState
  late?: boolean
}): { closes: boolean; error: string | null; note: string | null } | null {
  const { save, sent, now } = input
  if (input.late && now.saving) return null
  const saved = save.outcome === 'saved' || save.outcome === 'otherSaved'
  const typedSince = saved && now.open && (now.days !== sent.days || now.reason !== sent.reason)
  const message = annualLeaveAdjustmentSaveMessage({ ...save, typedSince })
  const failed = save.outcome === 'notSaved'
  return { closes: saved && !typedSince, error: failed ? message : null, note: failed ? null : message }
}

/**
 * Adds one adjustment for `subject` in the leave year `yearKey` and tells every admin (`annual_leave_adjusted`).
 * One document for each form: pressing again before the answer was shown is the same one (`saveNewRecord`), so the days
 * are never added twice. `onLater`: the answer came after the wait; true when the form showed it, else the next press gets
 * it (`kept`) and adds nothing. The screen shows `annualLeaveAdjustmentValidationError` first; input the rulebook refuses
 * all the same is `notSaved`.
 */
export async function addAnnualLeaveAdjustment(input: {
  organizationId: string
  subject: User
  actor: User
  users: ReadonlyArray<User>
  days: number | string
  reason: string
  yearKey: string
  onLater?: (save: AnnualLeaveAdjustmentSave) => boolean
}): Promise<AnnualLeaveAdjustmentSave> {
  const actorName = personSignatureName(input.actor)
  const fields = annualLeaveAdjustmentCreateFields({
    userId: input.subject.id,
    days: input.days,
    reason: input.reason,
    yearKey: input.yearKey,
    createdBy: auth.currentUser?.uid ?? input.actor.id,
    // The screen's current leave year (`annualLeaveBalance.yearKey`) is the only year offered (review r306 #6).
    allowedYearKeys: [input.yearKey],
  })
  if (!fields) return { outcome: 'notSaved' }
  // Once it is known to be saved, by this press or an earlier one of the same form: the admins hear of what was saved.
  // They heard already when the answer is a kept one.
  const known = ({ outcome, id: adjustmentId, stored, kept }: NewRecordResult): AnnualLeaveAdjustmentSave => {
    if ((outcome === 'saved' || outcome === 'otherSaved') && !kept) {
      const saved = (outcome === 'otherSaved' && parseAnnualLeaveAdjustmentDocument(adjustmentId, stored ?? {})) || fields
      // Rulebook 1.131.0 `annualLeaveAdjustedNotices`: one row per admin with a fixed id, so a retry never writes two.
      const rows = annualLeaveAdjustedNotices({
        adjustmentId,
        personId: input.subject.id,
        days: saved.days,
        reason: saved.reason,
        personName: personSignatureName(input.subject),
        actorName,
        organizationId: input.organizationId,
        actorUserId: input.actor.id,
        actorEmail: input.actor.email,
        roster: rulebookRoster(input.users),
      })
      // The adjustment is saved: the form never waits for a notice, and one that fails to write never undoes it.
      void Promise.all(
        rows.map(({ id, type, title, message, detail, userId, relatedId, organizationId }) =>
          saveInboxNotification({ id, organizationId, type, title, message, detail, userId, relatedId })
        )
      ).catch(() => undefined)
    }
    return { outcome, storedDays: outcome === 'saved' ? fields.days : stored?.days, ...(kept ? { kept } : {}) }
  }
  return known(
    await saveNewRecord({
      form: `${fields.userId}|${fields.yearKey}`,
      collectionPath: `organizations/${input.organizationId}/${ANNUAL_LEAVE_ADJUSTMENTS_COLLECTION}`,
      sent: fields,
      extra: {
        createdAt: serverTimestamp(),
        ...(writeMetadataFields(fields.createdBy, 'web') ?? {}),
        updatedAt: serverTimestamp(),
      },
      readBy: { field: 'userId', value: fields.userId },
      onLater: (result) => {
        const save = known(result)
        return input.onLater?.(save) === true
      },
    })
  )
}
