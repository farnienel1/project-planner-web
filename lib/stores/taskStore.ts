'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { create } from 'zustand'
import { deleteDoc, doc, Timestamp } from 'firebase/firestore'
import { jobTaskLimitError, normalizeProjectTaskStatus, parseTaskDocument, taskEditFields, taskFields, taskWriteFields } from '@/lib/canonical'
import { documentAfterWrite, savePartialDocument } from '@/lib/firebase/partialWrite'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { db } from '@/lib/firebase/config'
import type { ProjectTask, ProjectTaskPriority, ProjectTaskStatus } from '@/types'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { trackEvent } from '@/lib/analytics/trackEvent'
import { useAuthStore } from '@/lib/stores/authStore'
import { forgetOrgCollectionDoc, subscribeOrgCollectionLoaded } from '@/lib/firebase/subscribeOrgCollection'
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { markRowsRemoved, retainScopedRows } from '@/lib/staff/rosterRetain'
import { completionFileUrls } from '@/lib/tasks/completionFiles'

/** `tasks/{id}` through the rulebook reader `parseTaskDocument` (rulebook 1.8.0): status synonyms, ids in stored case,
 * a derived id for an item stored without one. */
function mapTask(docId: string, data: Record<string, unknown>, organizationId: string): ProjectTask | null {
  const parsed = parseTaskDocument(docId, data, { timeZone: organizationZoneOr() })
  if (!parsed) return null
  const when = (ms: number | null) => (ms != null ? new Date(ms) : undefined)
  return {
    id: parsed.id,
    organizationId,
    projectId: parsed.projectId,
    title: parsed.title,
    details: parsed.details ?? undefined,
    createdBy: parsed.createdBy,
    createdByUserId: parsed.createdByUserId || undefined,
    status: parsed.status as ProjectTaskStatus,
    priority: parsed.priority as ProjectTaskPriority,
    assignedOperativeId: parsed.assignedOperativeId ?? undefined,
    assignedManagerId: parsed.assignedManagerId ?? undefined,
    assignedOperativeIds: parsed.assignedOperativeIds,
    assignedManagerIds: parsed.assignedManagerIds,
    dueDate: when(parsed.dueDateMs),
    completedBy: parsed.completedBy ?? undefined,
    completedAt: when(parsed.completedAtMs),
    completionNotes: parsed.completionNotes ?? undefined,
    completionImages: parsed.completionImages,
    completionFiles: completionFileUrls(data.completionFiles),
    attachedImageURLs: parsed.attachedImageURLs,
    attachedFileURL: parsed.attachedFileURL ?? undefined,
    attachedFileName: parsed.attachedFileName ?? undefined,
    attachedSiteAuditId: parsed.attachedSiteAuditId ?? undefined,
    attachedSiteAuditTitle: parsed.attachedSiteAuditTitle ?? undefined,
    items: parsed.items.map((item) => ({ id: item.id, title: item.title, description: item.description ?? undefined })),
    completedItemIds: parsed.completedItemIds,
    createdAt: when(parsed.createdAtMs) ?? new Date(),
    updatedAt: when(parsed.updatedAtMs) ?? new Date(),
  }
}

/** The stored shape (`taskFields`): blank optionals are null so a partial save removes them. */
function taskPayload(task: ProjectTask): Record<string, unknown> {
  const stamp = (date: Date | undefined) => (date ? Timestamp.fromDate(date) : null)
  return taskFields({
    id: task.id,
    projectId: task.projectId,
    title: task.title,
    details: task.details ?? null,
    createdBy: task.createdBy,
    createdByUserId: task.createdByUserId ?? null,
    status: task.status,
    priority: task.priority,
    assignedOperativeId: task.assignedOperativeId ?? null,
    assignedManagerId: task.assignedManagerId ?? null,
    assignedOperativeIds: task.assignedOperativeIds ?? null,
    assignedManagerIds: task.assignedManagerIds ?? null,
    dueDate: stamp(task.dueDate),
    completedBy: task.completedBy ?? null,
    completedAt: stamp(task.completedAt),
    completionNotes: task.completionNotes ?? null,
    completionImages: task.completionImages ?? null,
    completionFiles: task.completionFiles?.length ? completionFileUrls(task.completionFiles) : null,
    attachedImageURLs: task.attachedImageURLs ?? null,
    attachedFileURL: task.attachedFileURL ?? null,
    attachedFileName: task.attachedFileName ?? null,
    attachedSiteAuditId: task.attachedSiteAuditId ?? null,
    attachedSiteAuditTitle: task.attachedSiteAuditTitle ?? null,
    items: task.items ?? null,
    completedItemIds: task.completedItemIds ?? null,
    createdAt: Timestamp.fromDate(task.createdAt),
    organizationId: task.organizationId,
  })
}

interface TaskState {
  tasks: ProjectTask[]
  loading: boolean
  error: string | null
  tasksLoadedOrgId: string | null
  loadTasks: (organizationId: string) => Promise<void>
  /**
   * `opened` is the task as this person's screen opened it (null for a new task): only what they changed since is
   * written (`taskEditFields`). Resolves with a message to show in place of "Changes saved", or null.
   */
  saveTask: (task: ProjectTask, opened: ProjectTask | null) => Promise<string | null>
  deleteTask: (organizationId: string, taskId: string) => Promise<void>
}

let tasksOrgId = ''
const TASKS_KEY = 'taskStore:tasks'

export const useTaskStore = create<TaskState>((set, get) => ({
  tasks: [],
  loading: false,
  error: null,
  tasksLoadedOrgId: null,

  // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): tasks are a live listener; the load resolves on its first snapshot.
  loadTasks: async (organizationId) => {
    if (!organizationId) return
    if (tasksOrgId !== organizationId || get().tasks.length === 0) set({ loading: true, error: null })
    try {
      await subscribeOrgCollectionLoaded(TASKS_KEY, organizationId, 'tasks', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        const mapped = docs
          .map((entry) => mapTask(entry.id, entry.data, organizationId))
          .filter((task): task is ProjectTask => task !== null)
        const previous = tasksOrgId === organizationId ? get().tasks : []
        const tasks = retainScopedRows(`tasks:${organizationId}`, previous, mapped, meta)
        tasksOrgId = organizationId
        set({ tasks, loading: false, tasksLoadedOrgId: organizationId })
      })
      set({ loading: false })
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load tasks'), loading: false })
      throw error
    }
  },

  saveTask: async (task, opened) => {
    const id = task.id || newUuid()
    // An edit stays an edit when the live list has already dropped a task deleted elsewhere.
    const isNew = !opened && !get().tasks.some((row) => row.id === id)
    // Rulebook 1.126.0 §34 (owner 16 Dec): a job holds at most 500 tasks; an edit is never refused.
    const limitError = isNew ? jobTaskLimitError(task.projectId, get().tasks) : null
    if (limitError) throw new Error(limitError)
    const payload = taskPayload({ ...task, id })
    const openedFields = opened ? taskPayload({ ...opened, id }) : null
    let stored: Record<string, unknown> | null = null
    let after: Record<string, unknown> = {}
    let message: string | null = null
    let sent: Record<string, unknown> | null = null
    const writeFields = (before: Record<string, unknown> | null, next: Record<string, unknown>) => {
      if (before && sent) {
        // Tried again: when the first try is what is stored, it landed and only its answer was lost. What it changed stands.
        const left = taskWriteFields(before, sent)
        if (Object.keys(left.set).length === 0 && left.remove.length === 0) {
          after = before
          return left
        }
      }
      const edit = before && openedFields ? taskEditFields({ stored: before, opened: openedFields, next }) : { fields: next, message: null }
      if ('refusal' in edit && edit.refusal) throw new Error(edit.refusal)
      const write = taskWriteFields(before, edit.fields)
      sent = edit.fields
      stored = before
      after = documentAfterWrite(before, write)
      message = edit.message
      return write
    }
    // Rulebook 1.8.0 §1: a partial update of the changed fields (`taskWriteFields`), never a whole-task setDoc.
    await savePartialDocument(doc(db, 'organizations', task.organizationId, 'tasks', id), payload, writeFields, {
      userId: useAuthStore.getState().user?.id,
      // Rulebook 1.9.0: an edit of a task deleted elsewhere is refused, never re-created.
      missing: isNew ? 'create' : 'refuse',
      atomic: true,
    })
    const saved = mapTask(id, { ...after, updatedAt: Timestamp.now() }, task.organizationId)
    if (!saved) return message
    const { tasks } = get()
    set({ tasks: [...tasks.filter((t) => t.id !== id), saved] })
    const eventName =
      saved.status === 'Completed' && normalizeProjectTaskStatus((stored as Record<string, unknown> | null)?.status) !== 'Completed'
        ? 'task_completed'
        : isNew
          ? 'task_created'
          : 'task_updated'
    // Rulebook 1.10.0 §13: web writes task_created / task_completed (recipients by the §13 rules).
    if (eventName === 'task_created' || eventName === 'task_completed') {
      void (async () => {
        const [{ notifyTaskCompleted, notifyTaskCreated }, { useOrgUserStore }, { useOperativeStore }] = await Promise.all([
          import('@/lib/notifications/taskNotices'),
          import('@/lib/stores/siteAuditStore'),
          import('@/lib/stores/operativeStore'),
        ])
        const users = useOrgUserStore.getState().users
        const actor = useAuthStore.getState().user
        if (eventName === 'task_created') {
          const { operatives, managers } = useOperativeStore.getState()
          await notifyTaskCreated({ task: saved, actor, users, operatives, managers })
        } else {
          await notifyTaskCompleted({ task: saved, actor, users })
        }
      })().catch(() => undefined)
    }
    void trackEvent(eventName, {
      userId: useAuthStore.getState().user?.id || task.createdBy,
      organizationId: task.organizationId,
      metadata: { taskId: id, projectId: task.projectId },
    })
    return message
  },

  deleteTask: async (organizationId, taskId) => {
    const existing = get().tasks.find((row) => row.id === taskId)
    await deleteDoc(doc(db, 'organizations', organizationId, 'tasks', taskId))
    markRowsRemoved(`tasks:${organizationId}`, [taskId])
    forgetOrgCollectionDoc(TASKS_KEY, organizationId, taskId)
    set({ tasks: get().tasks.filter((t) => t.id !== taskId) })
    void trackEvent('task_deleted', {
      userId: useAuthStore.getState().user?.id || existing?.createdBy,
      organizationId,
      metadata: { taskId },
    })
  },
}))
