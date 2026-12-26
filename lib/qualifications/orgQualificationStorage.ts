/**
 * iOS parity source: FirebaseBackend.swift qualifications save (~3168) and load (~3221)
 * Spec: docs/ios-parity/sections/05-qualifications.md
 *
 * iOS loadQualifications requires name + hasEndDate + createdAt + updatedAt as exact types.
 * Docs missing hasEndDate as Bool are skipped, so Organisation Qualifications looks empty
 * while assignments on operative profiles still have names. iOS saveQualifications then
 * deletes the whole collection and rewrites the in-memory list — an empty load followed
 * by any save wipes templates. Expiry dates live on operative assignment maps, not templates.
 */
import { collection, deleteDoc, doc, getDocs, getDocsFromServer, setDoc, Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { parseQualificationDocument, qualificationLibraryWrite, qualificationShownCode } from '@/lib/canonical'
import type { Operative, Qualification } from '@/types'

/** Rulebook 1.156.0 §1 `parseQualificationDocument`; web's own fallbacks: no code reads as the id of a starter entry (never a made-up id), no created time as 1970. */
export function parseQualificationDoc(id: string, data: Record<string, unknown>): Qualification | null {
  const row = parseQualificationDocument(id, data)
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    hasEndDate: row.hasEndDate,
    endDate: row.endDateMs === null ? undefined : new Date(row.endDateMs),
    createdAt: new Date(row.createdAtMs ?? 0),
    updatedAt: new Date(row.updatedAtMs ?? 0),
    code: row.code ?? qualificationShownCode(row.id, row.id) ?? undefined,
    section: row.section ?? undefined,
    subsection: row.subsection ?? undefined,
    awardingBody: row.awardingBody ?? undefined,
    level: row.level,
    renewYears: row.renewYears,
    renewalType: row.renewalType ?? undefined,
    status: row.status ?? undefined,
    notes: row.notes ?? undefined,
  }
}

export function assignedQualificationTemplates(operatives: Operative[]): Qualification[] {
  const byName = new Map<string, Qualification>()
  for (const operative of operatives) {
    for (const row of operative.qualifications || []) {
      const name = String(row?.name || '').trim()
      if (!name) continue
      const key = name.toLowerCase()
      if (byName.has(key)) continue
      const id = String(row.id || '').trim() || newUuid()
      byName.set(key, {
        id,
        name,
        hasEndDate: false,
        createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(),
        updatedAt: new Date(),
      })
    }
  }
  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export function mergeQualificationTemplates(existing: Qualification[], assigned: Qualification[]): Qualification[] {
  const byName = new Map<string, Qualification>()
  for (const row of [...existing, ...assigned]) {
    const key = row.name.trim().toLowerCase()
    if (!key) continue
    if (!byName.has(key)) byName.set(key, row)
  }
  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export async function loadOrganisationQualifications(
  organizationId: string,
  options?: { fromServer?: boolean }
): Promise<Qualification[]> {
  const ref = collection(db, 'organizations', organizationId, 'qualifications')
  const snapshot = options?.fromServer
    ? await getDocsFromServer(ref).catch(() => getDocs(ref))
    : await getDocs(ref)
  return snapshot.docs
    .map((entry) => parseQualificationDoc(entry.id, entry.data() as Record<string, unknown>))
    .filter((row): row is Qualification => row !== null)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/** Re-create org templates from names still assigned on staff. Does not delete anything. */
export async function restoreOrganisationQualificationsFromAssignments(
  organizationId: string,
  operatives: Operative[],
  alreadyLoaded?: Qualification[]
): Promise<Qualification[]> {
  const existing = alreadyLoaded ?? (await loadOrganisationQualifications(organizationId))
  const assigned = assignedQualificationTemplates(operatives)
  const merged = mergeQualificationTemplates(existing, assigned)
  const existingNames = new Set(existing.map((row) => row.name.trim().toLowerCase()))
  const missing = merged.filter((row) => !existingNames.has(row.name.trim().toLowerCase()))
  if (missing.length === 0) return merged
  await Promise.all(
    missing.map((row) =>
      saveOrganisationQualification(organizationId, {
        id: row.id,
        name: row.name,
        createdAt: row.createdAt,
      })
    )
  )
  return loadOrganisationQualifications(organizationId)
}

/** What adding or renaming a library entry stores: the rulebook's `qualificationLibraryWrite` (P673), as Timestamps. */
export function qualificationTemplateFirestoreFields(input: {
  id: string
  name: string
  hasEndDate?: boolean
  createdAt?: Date
  updatedAt?: Date
  endDate?: Date | null
  code?: string
  section?: string
  subsection?: string
  awardingBody?: string
  level?: number | null
  renewYears?: number | null
  renewalType?: string
  status?: string
  notes?: string
}): Record<string, unknown> {
  const write = qualificationLibraryWrite({
    documentId: input.id,
    name: input.name,
    stored: { ...input, createdAtMs: input.createdAt?.getTime(), endDateMs: input.endDate?.getTime() },
    nowMs: (input.updatedAt ?? new Date()).getTime(),
  })
  if (!write.ok) throw new Error('Could not save qualifications. Try again.')
  return qualificationLibraryFirestoreFields(write)
}

/** A rulebook library write as stored: its moments as Timestamps. */
export function qualificationLibraryFirestoreFields(write: { set: Record<string, unknown>; timestampFields: readonly string[] }): Record<string, unknown> {
  const fields: Record<string, unknown> = { ...write.set }
  for (const field of write.timestampFields) fields[field] = Timestamp.fromMillis(fields[field] as number)
  return fields
}

export async function saveOrganisationQualification(
  organizationId: string,
  input: {
    id?: string
    name: string
    createdAt?: Date
    hasEndDate?: boolean
    endDate?: Date | null
    code?: string
    section?: string
    subsection?: string
    awardingBody?: string
    level?: number | null
    renewYears?: number | null
    renewalType?: string
    status?: string
    notes?: string
  }
): Promise<Qualification> {
  const now = new Date()
  const id = input.id || input.code?.trim() || newUuid()
  const payload: Qualification = {
    id,
    name: input.name.trim(),
    hasEndDate: input.hasEndDate === true,
    endDate: input.endDate || undefined,
    createdAt: input.createdAt || now,
    updatedAt: now,
    code: input.code?.trim() || undefined,
    section: input.section?.trim() || undefined,
    subsection: input.subsection?.trim() || undefined,
    awardingBody: input.awardingBody?.trim() || undefined,
    level: input.level,
    renewYears: input.renewYears,
    renewalType: input.renewalType?.trim() || undefined,
    status: input.status?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
  }
  const fields = qualificationTemplateFirestoreFields(payload)
  await setDoc(doc(db, 'organizations', organizationId, 'qualifications', id), fields, { merge: true })
  return payload
}

export async function deleteOrganisationQualification(organizationId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, 'organizations', organizationId, 'qualifications', id))
}
