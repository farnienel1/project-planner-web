/**
 * iOS parity source: FirebaseBackend.swift saveDeadlines / deadlineAssignments (~L8674).
 * A failed load must not be written back as an empty programme.
 */

'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { create } from 'zustand'
import { doc, FieldPath, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, type Unsubscribe } from 'firebase/firestore'
import { deadlineAssignedProjectIds, type DeadlineAssignmentWriteFields } from '@/lib/canonical/workDocumentReaders'
import { db } from '@/lib/firebase/config'
import { listenToDocument } from '@/lib/firebase/firstAnswer'
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { watchOrgDocument } from '@/lib/firebase/watchOrgQuery'
import { parseFirestoreDate } from '@/lib/firebase/firestoreUtils'
import { deadlinesSettingsDocId } from '@/lib/deadlines/codec'
import { createDeadlineSaver, DeadlineChangedError, deadlinesFromRows, type DeadlineEdit } from '@/lib/deadlines/deadlineSaver'
import type { Deadline } from '@/lib/deadlines/types'

let deadlineUnsub: Unsubscribe | null = null
let deadlineListeningKey = ''

/** The one listener on `settings/deadlineAssignments`: whose, and the first answer callers wait for. */
let assignments: { key: string; stop: () => void; first: Promise<void>; settle: () => void } | null = null
/** Whose jobs `assignedProjectIds` holds: the company, then every id of the person. */
let assignedFor: string[] = []

const saver = createDeadlineSaver()
/** Saves still running or waiting per job, and that job's newest list that arrived meanwhile: shown only if they do not succeed. */
const savesFor = new Map<string, number>()
let listWhileSaving: { projectKey: string; items: Deadline[]; updatedAt: Date | null } | null = null

function deadlinesRef(organizationId: string, projectId: string, isSmallWorks: boolean) {
  return doc(db, 'organizations', organizationId, 'settings', deadlinesSettingsDocId(projectId, isSmallWorks))
}

function assignmentsRef(organizationId: string) {
  return doc(db, 'organizations', organizationId, 'settings', 'deadlineAssignments')
}

function isMissingDoc(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === 'not-found'
}

/**
 * One job's assignees in `settings/deadlineAssignments` (rulebook `deadlineAssignmentWriteFields`, §1): a partial
 * update of the one map entry through a field path; the document is created only when it is missing. Never a
 * merge-set with a dotted key (that stores a literal `projects.{KEY}` field).
 */
async function writeAssignments(organizationId: string, write: DeadlineAssignmentWriteFields): Promise<void> {
  const ref = assignmentsRef(organizationId)
  try {
    await updateDoc(ref, new FieldPath(...write.fieldPath), write.value, 'updatedAt', Timestamp.now())
  } catch (error) {
    if (!isMissingDoc(error)) throw error
    await setDoc(ref, { ...write.createFields, updatedAt: Timestamp.now() })
  }
}

interface DeadlineState {
  items: Deadline[]
  updatedAt: Date | null
  loaded: boolean
  loading: boolean
  saving: boolean
  error: string | null
  projectKey: string | null
  assignedProjectIds: string[]
  /** The company whose deadline jobs have answered for this person (a refused read counts: there are none). */
  assignedLoadedOrgId: string | null
  load: (organizationId: string, projectId: string, isSmallWorks: boolean) => Promise<void>
  /**
   * Saves one change to one deadline over the list as stored now, in a transaction (rulebook §23
   * `deadlineListSavePlan`), after any save already running for the job. Refused with a `DeadlineChangedError` when
   * somebody else changed or deleted it since. Every other deadline stays exactly as stored.
   */
  save: (organizationId: string, projectId: string, isSmallWorks: boolean, edit: DeadlineEdit) => Promise<Deadline>
  /** Stop listening (the screen closed). */
  stopListening: () => void
  /** `personIds`: every id the person goes by (rulebook `personIdSet`), or one id. */
  loadAssignedProjectIds: (organizationId: string, personIds: string | ReadonlyArray<string>) => Promise<void>
}

export const useDeadlineStore = create<DeadlineState>((set, get) => ({
  items: [],
  updatedAt: null,
  loaded: false,
  loading: false,
  saving: false,
  error: null,
  projectKey: null,
  assignedProjectIds: [],
  assignedLoadedOrgId: null,

  // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): the open job's deadline programme is live while its screen is open. The
  // load resolves on the first snapshot; later snapshots replace the list unless this screen is saving.
  load: async (organizationId, projectId, isSmallWorks) => {
    const projectKey = `${organizationId}:${deadlinesSettingsDocId(projectId, isSmallWorks)}`
    if (get().projectKey !== projectKey) {
      set({ items: [], updatedAt: null, loaded: false, error: null, projectKey })
    }
    if (deadlineListeningKey === projectKey && deadlineUnsub) return
    deadlineUnsub?.()
    deadlineUnsub = null
    deadlineListeningKey = projectKey
    set({ loading: true, error: null, projectKey })
    await new Promise<void>((resolve) => {
      let first = true
      deadlineUnsub = listenToDocument(
        deadlinesRef(organizationId, projectId, isSmallWorks),
        (snap) => {
          const done = () => {
            if (first) {
              first = false
              resolve()
            }
          }
          if (deadlineListeningKey !== projectKey || !liveResultStillCurrent(organizationId)) return done()
          if (snap.metadata.hasPendingWrites) return done()
          const data = snap.exists() ? (snap.data() as Record<string, unknown>) : {}
          const list = {
            items: deadlinesFromRows(Array.isArray(data.items) ? data.items : [], projectId),
            updatedAt: parseFirestoreDate(data.updatedAt) ?? null,
          }
          // A save in progress owns its own job's list: its echo and a load started before it never replace it.
          if (savesFor.has(projectKey)) {
            listWhileSaving = { projectKey, ...list }
            return done()
          }
          set({ ...list, loaded: true, loading: false })
          done()
        },
        (error) => {
          if (deadlineListeningKey === projectKey) {
            // This listener is over: "Try again" starts a new one.
            deadlineUnsub = null
            deadlineListeningKey = ''
            set({ loading: false, loaded: false, error: plainErrorMessage(error, 'Could not load deadlines.') })
          }
          if (first) {
            first = false
            resolve()
          }
        }
      )
    })
  },

  stopListening: () => {
    deadlineUnsub?.()
    deadlineUnsub = null
    deadlineListeningKey = ''
  },

  save: async (organizationId, projectId, isSmallWorks, edit) => {
    const projectKey = `${organizationId}:${deadlinesSettingsDocId(projectId, isSmallWorks)}`
    if (!get().loaded || get().projectKey !== projectKey) {
      throw new Error('Deadlines are still loading.')
    }
    savesFor.set(projectKey, (savesFor.get(projectKey) ?? 0) + 1)
    set({ saving: true, error: null })
    try {
      const ref = deadlinesRef(organizationId, projectId, isSmallWorks)
      const result = await saver.save(projectKey, projectId, edit, (decide) =>
        runTransaction(db, async (transaction) => {
          const data = (await transaction.get(ref)).data() as Record<string, unknown> | undefined
          const write = decide(Array.isArray(data?.items) ? (data.items as unknown[]) : [])
          if (write) transaction.set(ref, { items: write.items, ...write.set, updatedAt: serverTimestamp() }, { merge: true })
        })
      )
      if (result.assignments) void writeAssignments(organizationId, result.assignments).catch(() => {})
      if (listWhileSaving?.projectKey === projectKey) listWhileSaving = null
      if (get().projectKey === projectKey) set({ items: result.items, updatedAt: new Date(), loaded: true, loading: false })
      if (result.refused) throw new DeadlineChangedError(result.refused.message, result.refused.current)
      if (!result.saved) throw new Error('The deadline did not stay on the list. Try saving it again.')
      return result.saved
    } catch (error: unknown) {
      const message = plainErrorMessage(error, 'Could not save deadlines.')
      // The person may have opened another job meanwhile: its screen never shows this job's error.
      if (get().projectKey === projectKey) set({ error: message })
      throw error instanceof Error ? error : new Error(message)
    } finally {
      const running = (savesFor.get(projectKey) ?? 1) - 1
      if (running > 0) savesFor.set(projectKey, running)
      else {
        savesFor.delete(projectKey)
        if (listWhileSaving?.projectKey === projectKey) {
          const { projectKey: listKey, ...list } = listWhileSaving
          listWhileSaving = null
          if (listKey === get().projectKey) set({ ...list, loaded: true, loading: false })
        }
      }
      if (savesFor.size === 0) set({ saving: false })
    }
  },

  // Rulebook §1 (`LIVE_COLLECTIONS` `deadlines`): live, so a job whose deadline a person was just put on shows without a
  // reload. Resolves on the first answer; asked again for the same person it keeps the listener that runs.
  loadAssignedProjectIds: (organizationId, personIds) => {
    const trimmed = (typeof personIds === 'string' ? [personIds] : [...personIds]).map((id) => id.trim()).filter(Boolean)
    const key = trimmed.length > 0 ? `${organizationId}|${trimmed.join('|')}` : ''
    if (key && assignments?.key === key) return assignments.first
    assignments?.stop()
    assignments?.settle()
    assignments = null
    // Somebody else, or another company: nothing of the one before is shown while the answer is on its way. The same
    // person with one more id keeps their jobs meanwhile.
    const sameId = assignedFor.slice(1).some((id) => trimmed.some((next) => next.toLowerCase() === id.toLowerCase()))
    if (assignedFor[0] !== organizationId || !sameId) set({ assignedProjectIds: [], assignedLoadedOrgId: null })
    assignedFor = [organizationId, ...trimmed]
    // Written only when it changed: the read plan starts its job listeners again on every new list.
    const show = (ids: string[]) => {
      if (ids.join('|') !== get().assignedProjectIds.join('|')) set({ assignedProjectIds: ids })
      if (get().assignedLoadedOrgId !== organizationId) set({ assignedLoadedOrgId: organizationId })
    }
    if (!key) {
      show([])
      return Promise.resolve()
    }
    let settle: () => void = () => undefined
    const first = new Promise<void>((resolve) => (settle = resolve))
    const current = { key, stop: () => undefined as void, first, settle }
    assignments = current
    current.stop = watchOrgDocument(
      organizationId,
      ['settings', 'deadlineAssignments'],
      (data) => {
        if (assignments !== current) return
        // Rulebook `deadlineAssignedProjectIds`: ids compare without case; a legacy literal `projects.{KEY}` field reads too.
        show(deadlineAssignedProjectIds(data, trimmed))
        settle()
      },
      {
        onError: () => {
          if (assignments !== current) return
          assignments = null
          show([])
          settle()
        },
      }
    )
    return first
  },
}))
