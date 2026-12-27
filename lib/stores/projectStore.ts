'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { create } from 'zustand'
import {
  collection,
  getDoc,
  setDoc,
  deleteDoc,
  doc,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import { auth, db } from '@/lib/firebase/config'
import type { Project, Client } from '@/types'
import {
  buildProjectFirestorePayload,
  newJobPayload,
  projectToSaveInput,
  projectCollectionName,
  type ProjectSaveInput,
} from '@/lib/firebase/projectPayload'
import { rowsAnswered } from '@/lib/firebase/orgCollectionMerge'
import { subscribeOrgCollectionLoaded, forgetOrgCollectionDoc, peekOrgCollectionCache, unsubscribeOrgCollection, type OrgCollectionDoc, type OrgCollectionSnapshotMeta } from '@/lib/firebase/subscribeOrgCollection'
import { forgetOrgPlanDoc, orgPlanParitySource, subscribeOrgPlan, unsubscribeOrgPlan } from '@/lib/firebase/subscribeOrgPlan'
import { jobPlanParts, webJobAccessViewer } from '@/lib/access/readPlan'
import { securitySwitchesReady } from '@/lib/access/securitySwitches'
import { userCanChangeJobManagers } from '@/lib/access/bookingAccess'
import { clientCreateDocument, clientEditFields, jobWriteWithoutManagerList, writeMetadataFields, type ClientForm } from '@/lib/canonical'
import { currentOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { markRowsRemoved, retainScopedRows } from '@/lib/staff/rosterRetain'
import { trackEvent } from '@/lib/analytics/trackEvent'
import { useAuthStore } from '@/lib/stores/authStore'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { parseClient as parseClientDoc } from '@/lib/ios-parity/converters'
import { jobsFromListenerDocs, mapProjectDoc } from '@/lib/stores/jobListMerge'
import { savePartialDocument } from '@/lib/firebase/partialWrite'
import { jobWriteFields } from '@/lib/canonical/workDocumentReaders'
import {
  isLegacyPlaceholderDocumentId,
  withoutLegacyPlaceholderDocuments,
} from '@/lib/projects/legacyPlaceholderWork'
import { removeFutureBookingsForProject } from '@/lib/bookings/removeBookingsOnDelete'

export { mapProjectDoc } from '@/lib/stores/jobListMerge'

interface ProjectState {
  projects: Project[]
  smallWorks: Project[]
  clients: Client[]
  /** Set when a load for that company has finished, including a genuine empty list. */
  projectsLoadedOrgId: string | null
  smallWorksLoadedOrgId: string | null
  clientsLoadedOrgId: string | null
  /** Why the clients could not be read; `error` is shared with the jobs, whose next load clears it. */
  clientsError: string | null
  loading: boolean
  error: string | null
  /**
   * Rulebook 1.21.0 §21: the store keeps every project document the reader accepts, live or not; lists ask
   * `worksListMembership` / `visibleJobs` and pickers `bookableJobs`. No caller can make the store drop jobs.
   */
  loadProjects: (organizationId: string, options?: { force?: boolean }) => Promise<void>
  loadSmallWorks: (organizationId: string, options?: { force?: boolean }) => Promise<void>
  loadClients: (organizationId: string, options?: { force?: boolean }) => Promise<void>
  getProject: (organizationId: string, projectId: string, collection?: 'projects' | 'smallWorks') => Promise<Project | null>
  saveProject: (
    input: ProjectSaveInput,
    collection?: 'projects' | 'smallWorks',
    /** `base`: the job as the editor opened it. */
    options?: { base?: Project | null }
  ) => Promise<string>
  deleteProject: (id: string, organizationId: string, collection?: 'projects' | 'smallWorks') => Promise<void>
  createClient: (client: ClientForm & { organizationId: string }) => Promise<Client>
  updateClient: (
    organizationId: string,
    /** The client as the form opened it, never the row as it is when Save is pressed. */
    opened: Client,
    /** The boxes as the form holds them: an emptied one is '', one the form does not have is left out. */
    form: ClientForm
  ) => Promise<Client>
  deleteClient: (organizationId: string, clientId: string) => Promise<void>
}

let projectsOrgId = ''
let smallWorksOrgId = ''
let clientsOrgId = ''
/**
 * Operatives: the jobs of their own bookings, tasks and deadlines (`jobQueryPlan` documentIds), set by readPlanSync.
 * Null until it has looked for the first time: a plan made before that asks for no job at all, and answers nothing.
 */
let jobPlanDocumentIds: string[] | null = null

export function setJobPlanDocumentIds(ids: ReadonlyArray<string>): boolean {
  const next = [...new Set(ids.filter(Boolean))].sort()
  if (jobPlanDocumentIds && next.join('|') === jobPlanDocumentIds.join('|')) return false
  jobPlanDocumentIds = next
  return true
}

/** Whether this load can say "no jobs": an operative's only once their jobs have been looked up (the next plan follows at once). */
function jobPlanKnown(planMode: boolean): boolean {
  return !planMode || jobPlanDocumentIds !== null || !webJobAccessViewer(useAuthStore.getState().user)
}

/**
 * Rulebook 1.10.0 §17: a viewer who may not read the whole collection runs `jobQueryPlan` (1.33.0: only an operative,
 * their own jobs by id); everyone else keeps the whole-collection listener. Firestore rules are not filters,
 * so the whole collection is never asked for on their behalf.
 */
function subscribeJobs(
  key: string,
  organizationId: string,
  kind: 'projects' | 'smallWorks',
  onDocs: (docs: OrgCollectionDoc[], meta?: OrgCollectionSnapshotMeta) => void
): Promise<void> {
  const parts = jobPlanParts(webJobAccessViewer(useAuthStore.getState().user), kind, jobPlanDocumentIds ?? [])
  const handle = (docs: OrgCollectionDoc[], meta?: OrgCollectionSnapshotMeta) => {
    onDocs(docs, meta)
    void import('@/lib/access/readPlanSync')
      .then((sync) => sync.jobsChanged())
      .catch(() => {
        // Nobody can look up this operative's jobs now: say so rather than "Loading…" for ever.
        if (jobPlanDocumentIds === null && parts !== null)
          useProjectStore.setState({ loading: false, error: 'Your jobs could not be looked up. Check your connection and reload this page.' })
      })
  }
  if (parts === null) {
    unsubscribeOrgPlan(key)
    return subscribeOrgCollectionLoaded(key, organizationId, kind, handle)
  }
  unsubscribeOrgCollection(key)
  return subscribeOrgPlan(key, organizationId, kind, parts, handle)
}

/**
 * The stored `projects` and `smallWorks` documents the listeners hold for this organisation, as Firestore gave them.
 * For rules that read the stored fields (`jobTypesRecoveredFromJobs`); a job row leaves the older ones out.
 */
export function loadedJobDocuments(organizationId: string): Array<{ id: string; data: Record<string, unknown> }> {
  return ['projectStore:projects', 'projectStore:smallWorks'].flatMap(
    (key) => orgPlanParitySource(key, organizationId)?.docs ?? peekOrgCollectionCache(key, organizationId) ?? []
  )
}

/** Re-run the job plans with the current viewer and inputs (role, toggles or an operative's bookings changed). */
export function replanJobs(): void {
  const state = useProjectStore.getState()
  if (projectsOrgId) void state.loadProjects(projectsOrgId).catch(() => undefined)
  if (smallWorksOrgId) void state.loadSmallWorks(smallWorksOrgId).catch(() => undefined)
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  smallWorks: [],
  clients: [],
  projectsLoadedOrgId: null,
  smallWorksLoadedOrgId: null,
  clientsLoadedOrgId: null,
  clientsError: null,
  loading: false,
  error: null,

  // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): projects, small works and clients are live while the app is open. The
  // load is the listener's first snapshot; later edits on any platform arrive through the same listener, so there is
  // no time-to-live cache. `force` (the global Refresh) re-reads through `refreshOrgCollections`.
  loadProjects: async (organizationId, _options?: { force?: boolean }) => {
    void _options
    if (!organizationId) return
    // Before the wait below: until the first answer an empty list is "loading", never "none".
    if (get().projects.length === 0 || projectsOrgId !== organizationId) set({ loading: true, error: null })
    else set({ error: null })
    // Rulebook 1.26.0: plan for the `enforcedReads` switch as the rules read it now (first read of platformConfig/app).
    await securitySwitchesReady()
    void import('@/lib/access/readPlanSync').then((sync) => sync.followSecuritySwitches()).catch(() => undefined)
    try {
      const planMode = jobPlanParts(webJobAccessViewer(useAuthStore.getState().user), 'projects', jobPlanDocumentIds ?? []) !== null
      const planKnown = jobPlanKnown(planMode)
      await subscribeJobs('projectStore:projects', organizationId, 'projects', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        const previous = projectsOrgId === organizationId ? get().projects : []
        // A plan's parts are exact queries: a job that left them (manager removed) leaves the list now.
        const projects = jobsFromListenerDocs({ organizationId, kind: 'projects', docs, meta, previous, planMode })
        projectsOrgId = organizationId
        const answered = planKnown && rowsAnswered(projects, meta)
        set({ projects, loading: !answered, projectsLoadedOrgId: answered ? organizationId : null })
      })
      set({ loading: false })
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load projects'), loading: false })
      throw error
    }
  },

  loadSmallWorks: async (organizationId, _options?: { force?: boolean }) => {
    void _options
    if (!organizationId) return
    // Before the wait below: until the first answer an empty list is "loading", never "none".
    if (get().smallWorks.length === 0 || smallWorksOrgId !== organizationId) set({ loading: true, error: null })
    else set({ error: null })
    // Rulebook 1.26.0: plan for the `enforcedReads` switch as the rules read it now (first read of platformConfig/app).
    await securitySwitchesReady()
    void import('@/lib/access/readPlanSync').then((sync) => sync.followSecuritySwitches()).catch(() => undefined)
    try {
      const planMode = jobPlanParts(webJobAccessViewer(useAuthStore.getState().user), 'smallWorks', jobPlanDocumentIds ?? []) !== null
      const planKnown = jobPlanKnown(planMode)
      await subscribeJobs('projectStore:smallWorks', organizationId, 'smallWorks', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        const previous = smallWorksOrgId === organizationId ? get().smallWorks : []
        const smallWorks = jobsFromListenerDocs({ organizationId, kind: 'smallWorks', docs, meta, previous, planMode })
        smallWorksOrgId = organizationId
        const answered = planKnown && rowsAnswered(smallWorks, meta)
        set({ smallWorks, loading: !answered, smallWorksLoadedOrgId: answered ? organizationId : null })
      })
      set({ loading: false })
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load small works'), loading: false })
      throw error
    }
  },

  loadClients: async (organizationId, _options?: { force?: boolean }) => {
    void _options
    if (!organizationId) return
    try {
      await subscribeOrgCollectionLoaded('projectStore:clients', organizationId, 'clients', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        const clients: Client[] = []
        for (const entry of docs) {
          if (isLegacyPlaceholderDocumentId(entry.id)) continue
          const parsed = parseClientDoc(entry.id, entry.data, organizationId)
          if (!parsed.ok || isLegacyPlaceholderDocumentId(parsed.value.id)) continue
          clients.push(parsed.value)
        }
        const previous = clientsOrgId === organizationId ? get().clients : []
        const kept = withoutLegacyPlaceholderDocuments(retainScopedRows(`clients:${organizationId}`, previous, clients, meta))
        clientsOrgId = organizationId
        set({ clients: kept, clientsLoadedOrgId: organizationId, clientsError: null })
      })
    } catch (error: unknown) {
      const reason = plainErrorMessage(error, 'Failed to load clients')
      set({ error: reason, clientsError: reason })
      throw error
    }
  },

  getProject: async (organizationId, projectId, collectionName = 'projects') => {
    if (isLegacyPlaceholderDocumentId(projectId)) return null
    const needle = String(projectId || '').trim().toLowerCase()
    const cachedList = collectionName === 'smallWorks' ? get().smallWorks : get().projects
    const cached = cachedList.find((row) => row.id.toLowerCase() === needle)
    if (cached) return cached
    const snap = await getDoc(doc(db, 'organizations', organizationId, collectionName, projectId))
    if (!snap.exists() || isLegacyPlaceholderDocumentId(snap.id)) {
      const other = collectionName === 'smallWorks' ? get().projects : get().smallWorks
      return other.find((row) => row.id.toLowerCase() === needle && !isLegacyPlaceholderDocumentId(row.id)) || null
    }
    return mapProjectDoc(snap.id, snap.data() as Record<string, unknown>, organizationId, collectionName)
  },

  saveProject: async (input, collectionOverride, options) => {
    if (isLegacyPlaceholderDocumentId(input.id)) {
      throw new Error('Cannot save the legacy starter placeholder. Create a project with a job number and site name.')
    }
    // Rulebook 1.11.0 `jobKind`: an existing job stays in the collection it was read from, whatever its job type.
    const existingRow = [...get().projects, ...get().smallWorks].find((row) => row.id === input.id)
    const collectionName = collectionOverride || existingRow?.collection || projectCollectionName(input.jobType)
    const id = input.id || newUuid()
    // Only the New form saves without an id. A job missing from this list (not loaded yet, refused) is still an edit:
    // read as new, it would come back live and lose its hidden list (review of 1.128.0).
    const isNew = !input.id
    const built = buildProjectFirestorePayload({ ...input, id })
    // Rulebook 1.10.0 §16 (`canChangeJobManagers`): a manager without the Projects / Small works toggle edits a job's
    // details but never its manager list — those fields are left as stored (`jobWriteWithoutManagerList`).
    const kind = collectionName === 'smallWorks' ? 'smallWorks' : 'projects'
    const mayChangeManagers = userCanChangeJobManagers(useAuthStore.getState().user, kind)
    let payload: Record<string, unknown> = mayChangeManagers ? built : jobWriteWithoutManagerList(built)
    if (!mayChangeManagers) delete payload.manager
    // Rulebook 1.128.0 §21: a new job is the shared whole document (`jobCreateDocument`).
    if (isNew) payload = newJobPayload({ ...input, id }, kind, currentOrganizationTimeZone())
    // The job as the editor opened it (else the store copy): the save writes what this editor changed, never a stale
    // field over another device's edit.
    const opened = isNew ? null : options?.base ?? existingRow ?? null
    let base: Record<string, unknown> | null = null
    if (opened) {
      const openedBuilt = buildProjectFirestorePayload(projectToSaveInput(opened, input.organizationId))
      base = mayChangeManagers ? openedBuilt : jobWriteWithoutManagerList(openedBuilt)
      if (!mayChangeManagers) delete base.manager
    }
    // Rulebook §1: a partial update of the changed fields (`jobWriteFields`), never a merge-set of the whole job.
    await savePartialDocument(doc(db, 'organizations', input.organizationId, collectionName, id), payload, jobWriteFields, {
      userId: auth.currentUser?.uid ?? null,
      // Rulebook 1.9.0: an edit of a job deleted on another device is refused, never re-created.
      missing: isNew ? 'create' : 'refuse',
      base,
    })
    const saved = mapProjectDoc(id, payload as Record<string, unknown>, input.organizationId, collectionName)
    if (collectionName === 'smallWorks') {
      const { smallWorks } = get()
      set({ smallWorks: [...smallWorks.filter((p) => p.id !== id), saved] })
    } else {
      const { projects } = get()
      set({ projects: [...projects.filter((p) => p.id !== id), saved] })
    }
    void trackEvent(isNew ? (collectionName === 'smallWorks' ? 'small_work_created' : 'project_created') : 'project_updated', {
      userId: useAuthStore.getState().user?.id,
      organizationId: input.organizationId,
      metadata: { projectId: id, collection: collectionName },
    })
    return id
  },

  deleteProject: async (id, organizationId, collectionName = 'projects') => {
    // Rulebook: bookings from today on go with the job; past ones stay as "Deleted job".
    await removeFutureBookingsForProject(db, { organizationId, projectId: id })
    await deleteDoc(doc(db, 'organizations', organizationId, collectionName, id))
    markRowsRemoved(`${collectionName === 'smallWorks' ? 'smallWorks' : 'projects'}:${organizationId}`, [id])
    forgetOrgCollectionDoc(collectionName === 'smallWorks' ? 'projectStore:smallWorks' : 'projectStore:projects', organizationId, id)
    forgetOrgPlanDoc(collectionName === 'smallWorks' ? 'projectStore:smallWorks' : 'projectStore:projects', organizationId, id)
    if (collectionName === 'smallWorks') {
      set({ smallWorks: get().smallWorks.filter((p) => p.id !== id) })
    } else {
      set({ projects: get().projects.filter((p) => p.id !== id) })
    }
  },

  // Rulebook 1.158.0 §1 `clientCreateDocument`: the whole new document, "last changed" and who added it included.
  createClient: async ({ organizationId, ...form }) => {
    const now = new Date()
    const created = clientCreateDocument(form, { id: newUuid(), organizationId, createdAtMs: now.getTime() })
    if (!created.ok) throw new Error(created.errors.includes('missing_name') ? 'Enter a client name.' : 'Could not create the client.')
    const { documentId, set: fields } = created
    await setDoc(doc(db, 'organizations', organizationId, 'clients', documentId), {
      ...fields,
      ...Object.fromEntries(created.timestampFields.map((key) => [key, Timestamp.fromMillis(Number(fields[key]))])),
      ...Object.fromEntries(created.serverTimeFields.map((key) => [key, serverTimestamp()])),
      ...writeMetadataFields(auth?.currentUser?.uid, 'web'),
    })
    const row = parseClientDoc(documentId, { ...fields, updatedAt: now }, organizationId)
    if (!row.ok) throw new Error('Could not create the client.')
    const client = row.value
    set({ clients: [...get().clients.filter((c) => c.id !== client.id), client] })
    return client
  },

  updateClient: async (organizationId, opened, form) => {
    const clientId = opened.id
    // Rulebook 1.158.0 §1 `clientEditFields`: only what this person changed from the client as the form opened it, so a
    // phone added on another device meanwhile stays; an emptied box is stored as ''. A client deleted elsewhere is refused.
    await savePartialDocument(doc(db, 'organizations', organizationId, 'clients', clientId), form, clientEditFields, {
      userId: auth?.currentUser?.uid,
      missing: 'refuse',
      base: { ...opened },
    })

    // On screen the change goes over the client as it is now, never over the older copy the form opened.
    const live = get().clients.find((c) => c.id === clientId) ?? opened
    const edit = clientEditFields({ ...opened }, form)
    const row = parseClientDoc(clientId, { ...live, ...edit.set, ...(edit.changed ? { updatedAt: new Date() } : {}) }, organizationId)
    const updated = row.ok ? row.value : live
    set({ clients: get().clients.map((c) => (c.id === clientId ? updated : c)) })
    return updated
  },

  deleteClient: async (organizationId, clientId) => {
    await deleteDoc(doc(db, 'organizations', organizationId, 'clients', clientId))
    markRowsRemoved(`clients:${organizationId}`, [clientId])
    forgetOrgCollectionDoc('projectStore:clients', organizationId, clientId)
    set({ clients: get().clients.filter((c) => c.id !== clientId) })
  },
}))
