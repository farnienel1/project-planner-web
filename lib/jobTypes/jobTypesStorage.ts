/**
 * iOS parity source: Views/JobTypesManagementView.swift, FirebaseBackend.swift setData jobTypes
 * Spec: docs/ios-parity/sections/04-job-types.md
 *
 * iOS overwrites settings/jobTypes with the in-memory set. An empty load plus save wipes the
 * catalogue while projects/small works still keep customJobType / jobType. Web unions those
 * names into the stored list even when the catalogue is not empty, then refuses to persist
 * an empty overwrite. Recommended iOS enum names (CAT A, CAT B, Small Works, Maintenance)
 * plus Decarbonisation (a custom type this organisation already used) are always re-seeded
 * if missing.
 */
import { collection, doc, getDoc, getDocs, getDocsFromServer, serverTimestamp, setDoc, updateDoc, type Unsubscribe } from 'firebase/firestore'
import { watchOrgDocument } from '@/lib/firebase/watchOrgQuery'
import { auth, db } from '@/lib/firebase/config'
import {
  canonicalJobTypeName as rulebookCanonicalJobTypeName,
  coerceJobTypeList as rulebookCoerceJobTypeList,
  jobTypesChangeWriteFields,
  jobTypesRecoveredFromJobs,
  mergeJobTypeCatalogues as rulebookMergeJobTypeCatalogues,
  parseJobTypesDocument,
} from '@/lib/canonical'
import { writeMetadataFields } from '@/lib/canonical/writeMetadata'
import { readOrganizationDocument } from '@/lib/firebase/orgDocumentCache'
import { ORG_SETTINGS_JOB_TYPES_DOC } from '@/lib/firebase/orgCollections'
import { DEFAULT_JOB_TYPES } from '@/types'

/** iOS enum names plus custom types this organisation already used that the empty overwrite dropped. */
export const RESTORED_JOB_TYPES = [...DEFAULT_JOB_TYPES, 'Decarbonisation'] as const

/** A stored `projects` or `smallWorks` document, as rulebook `jobTypesRecoveredFromJobs` reads it. */
export type StoredJobDocument = { id: string; data: Record<string, unknown> }

/** Rulebook 1.8.0 `canonicalJobTypeName` (`lib/canonical/operationsDocuments.ts`). */
export function canonicalJobTypeName(name: string): string {
  return rulebookCanonicalJobTypeName(name)
}

/**
 * iOS ScheduleOperativeView schedule card: custom type, otherwise "Small works" or "Project".
 * The stored enum (`CAT A`) is not the label once a custom type is set.
 */
export function scheduleWorkKindLabel(project: { jobType?: string | null; customJobType?: string | null }): string {
  if (canonicalJobTypeName(project.jobType || '') === 'Small Works') return 'Small works'
  const custom = (project.customJobType || '').trim()
  if (custom) return custom
  return 'Project'
}

/** Rulebook 1.8.0 `coerceJobTypeList`. */
export function coerceJobTypeList(raw: unknown): string[] {
  return rulebookCoerceJobTypeList(raw)
}

/** Rulebook 1.8.0 `mergeJobTypeCatalogues` (stored + recovered + the restored defaults). */
export function mergeJobTypeCatalogues(stored: string[], recovered: string[]): string[] {
  return rulebookMergeJobTypeCatalogues(stored, recovered)
}

export function jobTypeListsEqual(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false
  const other = new Set(right)
  return left.every((item) => other.has(item))
}

/** iOS CreateProjectView: catalogue display name vs collection enum. */
export function collectionJobTypeForName(
  name: string,
  collection: 'projects' | 'smallWorks'
): string {
  const canonical = canonicalJobTypeName(name)
  if (collection === 'smallWorks') return 'Small Works'
  if (canonical === 'Small Works') return 'CAT A'
  if ((DEFAULT_JOB_TYPES as readonly string[]).includes(canonical)) return canonical
  return 'CAT A'
}

export async function loadJobTypes(organizationId: string): Promise<string[]> {
  if (!db) return [...RESTORED_JOB_TYPES]
  try {
    const [snap, orgSnap] = await Promise.all([
      getDoc(doc(db, 'organizations', organizationId, 'settings', ORG_SETTINGS_JOB_TYPES_DOC)),
      readOrganizationDocument(db, organizationId),
    ])
    const orgData = orgSnap.data() as Record<string, unknown> | undefined
    companyListMemory.set(organizationId, { jobTypes: orgData?.jobTypes, settings: orgData?.settings })
    // Rulebook 1.8.0 `parseJobTypesDocument`: settings/jobTypes, then the organisation document's list.
    const names = parseJobTypesDocument(snap.data() as Record<string, unknown> | undefined, orgData ?? null).jobTypes
    if (names.length) rememberJobTypes(organizationId, shownWith(organizationId, names))
    return names
  } catch {
    return []
  }
}

async function loadStoredJobDocuments(organizationId: string): Promise<StoredJobDocument[]> {
  if (!db) return []
  try {
    // Rulebook 1.26.0 §17: with `enforcedReads` on, a manager without a job toggle may not list a job collection; a
    // refused collection only drops its own names (the other collection's still count), never both.
    const snaps = await Promise.allSettled([
      getDocs(collection(db, 'organizations', organizationId, 'projects')),
      getDocs(collection(db, 'organizations', organizationId, 'smallWorks')),
    ])
    return snaps
      .flatMap((result) => (result.status === 'fulfilled' ? result.value.docs : []))
      .map((entry) => ({ id: entry.id, data: entry.data() as Record<string, unknown> }))
  } catch {
    return []
  }
}

const jobTypesMemory = new Map<string, string[]>()

export function peekCachedJobTypes(organizationId: string): string[] | undefined {
  const names = jobTypesMemory.get(organizationId)
  return names ? [...names] : undefined
}

function rememberJobTypes(organizationId: string, names: string[]): void {
  jobTypesMemory.set(organizationId, [...names])
}

/** The older list on the company's own document, as last read: a live answer of `settings/jobTypes` does not hold it. */
const companyListMemory = new Map<string, Record<string, unknown>>()

/** The names `recoverJobTypesFromWork` found on jobs, by organisation. */
const onJobsMemory = new Map<string, string[]>()

/** `settings/jobTypes` as the open listener last gave it: newer than a read that started before a change. */
const liveDocumentMemory = new Map<string, Record<string, unknown> | null>()

/** The stored list by the open listener; null while there is none, or before its first answer. */
function liveStoredJobTypes(organizationId: string): string[] | null {
  const data = liveDocumentMemory.get(organizationId)
  if (data === undefined) return null
  return parseJobTypesDocument(data ?? undefined, companyListMemory.get(organizationId) ?? null).jobTypes
}

/** What the lists show of a stored list: a name only a job still has stays on them, and so do the standard ones. */
function shownWith(organizationId: string, stored: string[]): string[] {
  return mergeJobTypeCatalogues(stored, onJobsMemory.get(organizationId) ?? [])
}

/**
 * The job type names still on the organisation's jobs (`jobTypesRecoveredFromJobs`). `loadedWork`: the stored projects
 * and small works documents the listeners already hold for this organisation (`loadedJobDocuments`), never parsed rows.
 * When given (and not empty) they are used instead of re-downloading both collections.
 */
export async function jobTypesOnJobs(organizationId: string, loadedWork?: ReadonlyArray<StoredJobDocument>): Promise<string[]> {
  return jobTypesRecoveredFromJobs(loadedWork && loadedWork.length > 0 ? loadedWork : await loadStoredJobDocuments(organizationId))
}

/**
 * The same, before a delete: from the jobs held, else read from the server now. Throws when either collection cannot be
 * read, so a job type a job still has is never taken for one nobody has.
 */
export async function jobTypesOnJobsForDelete(organizationId: string, held: ReadonlyArray<StoredJobDocument>): Promise<string[]> {
  if (held.length > 0) return jobTypesRecoveredFromJobs(held)
  if (!db) throw new Error('no database')
  const [projects, smallWorks] = await Promise.all([
    getDocsFromServer(collection(db, 'organizations', organizationId, 'projects')),
    getDocsFromServer(collection(db, 'organizations', organizationId, 'smallWorks')),
  ])
  return jobTypesRecoveredFromJobs([...projects.docs, ...smallWorks.docs].map((entry) => ({ id: entry.id, data: entry.data() as Record<string, unknown> })))
}

const recoveredJobTypesOrgs = new Set<string>()

/** The names to show: stored, on a job (`jobTypesOnJobs`), or a default. */
export async function recoverJobTypesFromWork(
  organizationId: string,
  loadedWork?: ReadonlyArray<StoredJobDocument>
): Promise<string[]> {
  if (recoveredJobTypesOrgs.has(organizationId)) {
    const live = liveStoredJobTypes(organizationId)
    return live ? shownWith(organizationId, live) : peekCachedJobTypes(organizationId) || loadJobTypes(organizationId)
  }
  recoveredJobTypesOrgs.add(organizationId)
  const stored = await loadJobTypes(organizationId)
  onJobsMemory.set(organizationId, await jobTypesOnJobs(organizationId, loadedWork))
  const merged = shownWith(organizationId, liveStoredJobTypes(organizationId) ?? stored)
  // Rulebook 1.9.0 §1 "Never re-save what you didn't change": the recovered names are shown, never written on load.
  // They are saved when a manager saves the job type list (a user action).
  const names = merged.length > 0 ? merged : [...RESTORED_JOB_TYPES]
  rememberJobTypes(organizationId, names)
  return names
}

/**
 * Save the manager's explicit change (rulebook 1.10.0 `jobTypesChangeWriteFields`): the stored list plus `add`
 * minus `remove`. Names recovered from live jobs are shown, never saved unless added here.
 */
export async function saveJobTypes(
  organizationId: string,
  change: { add?: string[]; remove?: string[] }
): Promise<void> {
  await persistJobTypes(organizationId, change)
}

/**
 * Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): `settings/jobTypes` is live while a job-type screen is open. Gives the names to
 * show, those on jobs included, also when the last stored one was deleted.
 */
export function watchJobTypes(organizationId: string, onNames: (names: string[]) => void): Unsubscribe {
  const stop = watchOrgDocument(organizationId, ['settings', ORG_SETTINGS_JOB_TYPES_DOC], (data) => {
    liveDocumentMemory.set(organizationId, data)
    const names = shownWith(organizationId, liveStoredJobTypes(organizationId) ?? [])
    rememberJobTypes(organizationId, names)
    onNames(names)
  })
  return () => {
    liveDocumentMemory.delete(organizationId)
    stop()
  }
}

/** The names to show on an open job form: now, and again each time the stored list changes. */
export function followJobTypes(organizationId: string, onNames: (names: string[]) => void): Unsubscribe {
  let stop: Unsubscribe | null = null
  let closed = false
  void recoverJobTypesFromWork(organizationId)
    .then((names) => {
      if (!closed) onNames(names)
    })
    .catch(() => undefined)
    .finally(() => {
      if (!closed) stop = watchJobTypes(organizationId, onNames)
    })
  return () => {
    closed = true
    stop?.()
  }
}

/**
 * Rulebook 1.8.0 `jobTypesWriteFields`: an update of `jobTypes` only (canonical, de-duplicated, sorted), never a
 * whole-document overwrite and never an empty list. The document is created (with `organizationId`) only when missing.
 */
async function persistJobTypes(organizationId: string, change: { add?: string[]; remove?: string[] }): Promise<void> {
  const ref = doc(db, 'organizations', organizationId, 'settings', ORG_SETTINGS_JOB_TYPES_DOC)
  const snap = await getDoc(ref)
  const stored = snap.exists() ? coerceJobTypeList(snap.data()?.jobTypes) : []
  const write = jobTypesChangeWriteFields(stored, change)
  if (!write) {
    if (stored.length === 0 && (change.add ?? []).length === 0) {
      throw new Error('Job types cannot be empty. Add at least one type.')
    }
    rememberJobTypes(organizationId, shownWith(organizationId, stored))
    return
  }
  rememberJobTypes(organizationId, shownWith(organizationId, write.set.jobTypes))
  const metadata = writeMetadataFields(auth?.currentUser?.uid, 'web') ?? {}
  if (snap.exists()) {
    await updateDoc(ref, { ...write.set, updatedAt: serverTimestamp(), ...metadata })
  } else {
    await setDoc(ref, { ...write.set, organizationId, updatedAt: serverTimestamp(), ...metadata })
  }
  // An open listener hears it as well; until it does, its last answer is the list from before this save.
  const live = liveDocumentMemory.get(organizationId)
  if (live !== undefined) liveDocumentMemory.set(organizationId, { ...live, jobTypes: write.set.jobTypes })
}
