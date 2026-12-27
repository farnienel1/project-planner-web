'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { create } from 'zustand'
import { collection, deleteDoc, doc, getDocFromServer, getDocs, onSnapshot, query, serverTimestamp, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore'
import {
  captureOrganizationContext,
  jobRecordIds,
  jobRecordRows,
  materialLineFields,
  materialLineWriteFields,
  materialSendRecordCreateDocument,
  materialSendStatusUpdate,
  organizationContextStillCurrent,
  parseMaterialLineDocument,
  parseMaterialSendRecordDocument,
} from '@/lib/canonical'
import { documentAfterWrite, MissingDocumentError, savePartialDocument } from '@/lib/firebase/partialWrite'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { dateFromDayKeyInZone, dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { db } from '@/lib/firebase/config'
import { listenToList } from '@/lib/firebase/firstAnswer'
import { serverCopyOf } from '@/lib/firebase/newRecordWrite'
import { withAuthReadRetry } from '@/lib/firebase/waitForAuthToken'
import type { MaterialSendRecord, ProjectMaterialLine } from '@/types'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { markRowsRemoved, retainScopedRows } from '@/lib/staff/rosterRetain'

/** A rulebook write with the instants it names turned into SDK Timestamps. */
function withTimestamps(write: { set: Record<string, unknown>; timestampFields: readonly string[] }): Record<string, unknown> {
  const fields = { ...write.set }
  for (const field of write.timestampFields) fields[field] = Timestamp.fromMillis(fields[field] as number)
  return fields
}

/** `materials/{id}` through the rulebook reader `parseMaterialLineDocument` (rulebook 1.8.0): never dropped for an
 * odd id, quantity or unit; the day is the stored `dayKey`, else the organisation-zone day of `date`, else (1.179.0)
 * the day the line was added. */
function mapMaterialLine(docId: string, data: Record<string, unknown>): ProjectMaterialLine | null {
  const zone = organizationZoneOr()
  const parsed = parseMaterialLineDocument(docId, data, { timeZone: zone })
  if (!parsed) return null
  const day = parsed.dayKey ? dateFromDayKeyInZone(parsed.dayKey, zone) : null
  return {
    id: parsed.id,
    quantity: parsed.quantity,
    unit: parsed.unit,
    orderUnit: parsed.orderUnit,
    contentAmount: parsed.contentAmount ?? undefined,
    contentMeasure: parsed.contentMeasure ?? undefined,
    quantityText: parsed.quantityText,
    material: parsed.material,
    addedBy: parsed.addedBy,
    addedByUserId: parsed.addedByUserId ?? undefined,
    projectId: parsed.projectId,
    date: day ?? (parsed.dateMs != null ? new Date(parsed.dateMs) : new Date(0)),
    dayKey: parsed.dayKey ?? undefined,
    status: parsed.status,
    brand: parsed.brand ?? undefined,
    productCode: parsed.productCode ?? undefined,
    category: parsed.category ?? undefined,
    catalogueItemId: parsed.catalogueItemId ?? undefined,
    notes: parsed.notes ?? undefined,
    size: parsed.size ?? undefined,
    length: parsed.length ?? undefined,
    lengthUnit: parsed.lengthUnit ?? undefined,
    websiteURL: parsed.websiteURL ?? undefined,
    lastSentAt: parsed.lastSentAtMs != null ? new Date(parsed.lastSentAtMs) : undefined,
    lastSentRequestType: parsed.lastSentRequestType ?? undefined,
  }
}

function mapMaterialLines(docs: ReadonlyArray<{ id: string; data: () => unknown }>): ProjectMaterialLine[] {
  return docs
    .map((entry) => mapMaterialLine(entry.id, entry.data() as Record<string, unknown>))
    .filter((row): row is ProjectMaterialLine => row !== null)
}

/** `materialSendRecords/{id}` through `parseMaterialSendRecordDocument` (rulebook 1.8.0). */
function mapSendRecord(docId: string, data: Record<string, unknown>): MaterialSendRecord | null {
  const parsed = parseMaterialSendRecordDocument(docId, data, { timeZone: organizationZoneOr() })
  if (!parsed) return null
  return {
    id: parsed.id,
    projectId: parsed.projectId,
    requestType: parsed.requestType,
    sentAt: new Date(parsed.sentAtMs),
    materialsDate: parsed.materialsDateMs != null ? new Date(parsed.materialsDateMs) : undefined,
    sentBy: parsed.sentBy,
    deliveryRequiredAt: parsed.deliveryRequiredAtMs != null ? new Date(parsed.deliveryRequiredAtMs) : undefined,
    recipients: parsed.recipients.map((recipient) => ({
      name: recipient.name,
      email: recipient.email,
      wholesalerName: recipient.wholesalerName ?? undefined,
    })),
    lines: parsed.lines.map((line) => ({
      materialId: line.materialId,
      name: line.name,
      quantity: line.quantity,
      unit: line.unit,
      brand: line.brand ?? undefined,
      productCode: line.productCode ?? undefined,
      lengthDisplay: line.lengthDisplay ?? undefined,
      quantityText: line.quantityText ?? undefined,
    })),
  }
}

export type SaveMaterialLineInput = {
  id?: string
  quantity: number
  /** Rulebook 1.48.0: the order unit and what is in one; the old unit and length are written from them. */
  orderUnit: string
  contentAmount?: number | null
  contentMeasure?: string | null
  material: string
  addedBy: string
  addedByUserId: string
  /** An operative's own older line without an owner: it is made theirs first (§28 `canManageMaterialLine`). */
  claimFirst?: boolean
  projectId: string
  date: Date
  /** The materials day (organisation zone). When left out, the organisation-zone day of `date`. */
  dayKey?: string
  status: string
  brand?: string
  productCode?: string
  category?: string
  catalogueItemId?: string
  notes?: string
  size?: string
  websiteURL?: string
}

interface MaterialProjectState {
  materials: ProjectMaterialLine[]
  sendRecords: MaterialSendRecord[]
  loading: boolean
  error: string | null
  loadProjectMaterials: (organizationId: string, projectId: string) => Promise<void>
  loadAllMaterials: (organizationId: string) => Promise<void>
  loadSendRecords: (organizationId: string, projectId?: string) => Promise<void>
  /**
   * Keep one job's material lines and quote/order history current while its
   * Materials screen is open (lines added on iOS or another browser appear
   * without a reload). Returns the unsubscribe.
   */
  watchProjectMaterials: (
    organizationId: string,
    projectId: string,
    options?: { includeSendRecords?: boolean }
  ) => () => void
  /** `opened`: the line as the form opened it; only what differs from it is saved. Null for a new line. */
  saveMaterialLine: (organizationId: string, line: SaveMaterialLineInput, opened?: ProjectMaterialLine | null) => Promise<void>
  deleteMaterialLine: (organizationId: string, materialId: string) => Promise<void>
  saveSendRecord: (organizationId: string, record: MaterialSendRecord) => Promise<void>
  updateMaterialWorkflowStatuses: (
    organizationId: string,
    materialIds: string[],
    requestType: 'quote' | 'order'
  ) => Promise<void>
}

/**
 * §1 "Job keys": a job's lines or sends under every id they may be filed under (`jobRecordIds`), as the iPhone asks.
 * An old iPhone filed them under the id in capitals, or under one it worked out itself. A document stores one, so none
 * comes twice.
 */
function jobRowsQuery(organizationId: string, name: 'materials' | 'materialSendRecords', projectId: string) {
  const ids = jobRecordIds(projectId)
  return query(collection(db, 'organizations', organizationId, name), where('projectId', 'in', ids.length > 0 ? ids : [projectId]))
}

async function fetchProjectMaterials(organizationId: string, projectId: string): Promise<ProjectMaterialLine[]> {
  let snapshot
  try {
    snapshot = await getDocs(jobRowsQuery(organizationId, 'materials', projectId))
  } catch {
    snapshot = await getDocs(collection(db, 'organizations', organizationId, 'materials'))
  }
  return jobRecordRows(mapMaterialLines(snapshot.docs), projectId)
}

/** The rows of one job, and the rest (`jobRecordRows`). */
function splitByJob(rows: ProjectMaterialLine[], projectId: string): { own: ProjectMaterialLine[]; others: ProjectMaterialLine[] } {
  const own = jobRecordRows(rows, projectId)
  const held = new Set(own)
  return { own, others: rows.filter((row) => !held.has(row)) }
}

let materialsOrgId = ''

function isPermissionDenied(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: unknown }).code === 'permission-denied')
}

function keepMaterialRows(
  organizationId: string,
  previous: ProjectMaterialLine[],
  loaded: ProjectMaterialLine[],
  options?: { authoritative?: boolean }
): ProjectMaterialLine[] {
  const prior = materialsOrgId === organizationId ? previous : []
  return retainScopedRows(`materials:${organizationId}`, prior, loaded, options)
}

let allMaterialsUnsub: (() => void) | null = null
let allMaterialsWatchOrgId = ''
let allSendRecordsUnsub: (() => void) | null = null
let allSendRecordsWatchOrgId = ''

export const useMaterialProjectStore = create<MaterialProjectState>((set, get) => ({
  materials: [],
  sendRecords: [],
  loading: false,
  error: null,

  loadProjectMaterials: async (organizationId, projectId) => {
    if (splitByJob(get().materials, projectId).own.length > 0) {
      void fetchProjectMaterials(organizationId, projectId)
        .then((loaded) => {
          const { own: previous, others } = splitByJob(get().materials, projectId)
          const kept = keepMaterialRows(organizationId, previous, loaded)
          materialsOrgId = organizationId
          set({ materials: [...others, ...kept], loading: false })
        })
        .catch(() => {})
      return
    }
    set({ loading: true, error: null })
    try {
      const loaded = await fetchProjectMaterials(organizationId, projectId)
      const { own: previous, others } = splitByJob(get().materials, projectId)
      const kept = keepMaterialRows(organizationId, previous, loaded)
      materialsOrgId = organizationId
      set({ materials: [...others, ...kept], loading: false })
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load materials'), loading: false })
      throw error
    }
  },

  loadAllMaterials: async (organizationId) => {
    set({ loading: true, error: null })
    try {
      const snapshot = await withAuthReadRetry(() =>
        getDocs(collection(db, 'organizations', organizationId, 'materials'))
      )
      const mapped = mapMaterialLines(snapshot.docs)
      const materials = keepMaterialRows(organizationId, get().materials, mapped)
      materialsOrgId = organizationId
      set({ materials, loading: false })
      // Rulebook 1.10.0 (1.9.0 leftover, LIVE_COLLECTIONS `materials`): the org-wide list (Home, Warnings) stays
      // live after the first read; the listener is replaced when the organisation changes.
      if (allMaterialsWatchOrgId !== organizationId) {
        allMaterialsUnsub?.()
        allMaterialsWatchOrgId = organizationId
        allMaterialsUnsub = onSnapshot(
          collection(db, 'organizations', organizationId, 'materials'),
          (snap) => {
            if (allMaterialsWatchOrgId !== organizationId) return
            set({
              materials: keepMaterialRows(organizationId, get().materials, mapMaterialLines(snap.docs), {
                authoritative: !snap.metadata.fromCache,
              }),
            })
          },
          () => undefined
        )
      }
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load materials'), loading: false })
      throw error
    }
  },

  loadSendRecords: async (organizationId, projectId) => {
    try {
      let snapshot
      if (projectId) {
        try {
          snapshot = await getDocs(jobRowsQuery(organizationId, 'materialSendRecords', projectId))
        } catch {
          snapshot = await getDocs(collection(db, 'organizations', organizationId, 'materialSendRecords'))
        }
      } else {
        snapshot = await getDocs(collection(db, 'organizations', organizationId, 'materialSendRecords'))
      }
      let sendRecords = snapshot.docs
        .map((entry) => mapSendRecord(entry.id, entry.data() as Record<string, unknown>))
        .filter((r): r is MaterialSendRecord => r !== null)
      if (projectId) sendRecords = jobRecordRows(sendRecords, projectId)
      sendRecords.sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
      set({ sendRecords })
      // Rulebook 1.10.0: the org-wide send-record list (material cut-off warnings) stays live after the first read.
      if (!projectId && allSendRecordsWatchOrgId !== organizationId) {
        allSendRecordsUnsub?.()
        allSendRecordsWatchOrgId = organizationId
        allSendRecordsUnsub = onSnapshot(
          collection(db, 'organizations', organizationId, 'materialSendRecords'),
          (snap) => {
            if (allSendRecordsWatchOrgId !== organizationId) return
            const rows = snap.docs
              .map((entry) => mapSendRecord(entry.id, entry.data() as Record<string, unknown>))
              .filter((r): r is MaterialSendRecord => r !== null)
              .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
            set({ sendRecords: rows })
          },
          () => undefined
        )
      }
    } catch (error: unknown) {
      // Operatives never read history (`canViewMaterialOrderHistory` / Firestore `canReadMaterialSendHistory`).
      if (isPermissionDenied(error)) {
        set({ sendRecords: [] })
        return
      }
      set({ error: plainErrorMessage(error, 'Failed to load send history') })
    }
  },

  watchProjectMaterials: (organizationId, projectId, options) => {
    const captured = captureOrganizationContext()
    const current = () => organizationContextStillCurrent(organizationId, captured)
    if (splitByJob(get().materials, projectId).own.length === 0 || materialsOrgId !== organizationId) set({ loading: true, error: null })

    const unsubscribeMaterials = listenToList(
      jobRowsQuery(organizationId, 'materials', projectId),
      (snapshot) => {
        if (!current()) return
        const loaded = jobRecordRows(mapMaterialLines(snapshot.docs), projectId)
        const scoped = materialsOrgId === organizationId ? get().materials : []
        const { own: previous, others } = splitByJob(scoped, projectId)
        // A server snapshot is the job's list, even when another device removed the last line.
        // A cache snapshot must not blank lines already on screen.
        const rows = snapshot.metadata.fromCache
          ? retainScopedRows(`materials:${organizationId}`, previous, loaded)
          : loaded
        materialsOrgId = organizationId
        set({ materials: [...others, ...rows], loading: false, error: null })
      },
      () => {
        if (!current()) return
        // The listener was refused: fall back to the one-off read.
        void get().loadProjectMaterials(organizationId, projectId).catch(() => {})
      }
    )

    // Quote and order history only for viewers who may read it (`canViewMaterialOrderHistory`).
    if (options?.includeSendRecords === false) {
      return unsubscribeMaterials
    }

    const unsubscribeSends = listenToList(
      jobRowsQuery(organizationId, 'materialSendRecords', projectId),
      (snapshot) => {
        if (!current()) return
        const sendRecords = snapshot.docs
          .map((entry) => mapSendRecord(entry.id, entry.data() as Record<string, unknown>))
          .filter((record): record is MaterialSendRecord => record !== null)
          .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
        const shown = jobRecordRows(get().sendRecords, projectId).length > 0
        if (snapshot.metadata.fromCache && sendRecords.length === 0 && shown) return
        set({ sendRecords })
      },
      () => {
        if (!current()) return
        void get().loadSendRecords(organizationId, projectId)
      }
    )

    return () => {
      unsubscribeMaterials()
      unsubscribeSends()
    }
  },

  saveMaterialLine: async (organizationId, line, opened) => {
    const id = line.id || newUuid()
    const existing = opened ?? get().materials.find((row) => row.id === id)
    const zone = organizationZoneOr()
    const dayKey = line.dayKey || existing?.dayKey || dayKeyInZone(line.date, zone)
    // A stored line with no day (`dayKey` null, listed under "No date") is saved without one: `line.date` is no day of it.
    const noDay = Boolean(existing) && !line.dayKey && !existing?.dayKey
    // Rulebook 1.8.0 §1: the stored shape is `materialLineFields` (organisation-zone midnight `date` plus `dayKey`),
    // saved as a partial update of the changed fields (`materialLineWriteFields`); owner fields are create-only.
    const payloadOf = (values: SaveMaterialLineInput | ProjectMaterialLine): Record<string, unknown> => {
      const fields = materialLineFields(
        {
          id,
          // A stored line keeps the job id it has (§1 "Job keys").
          projectId: existing && jobRecordRows([existing], line.projectId).length > 0 ? existing.projectId : line.projectId,
          quantity: values.quantity,
          orderUnit: values.orderUnit,
          contentAmount: values.contentAmount ?? null,
          contentMeasure: values.contentMeasure ?? null,
          material: values.material,
          dayKey,
          status: values.status,
          addedBy: line.addedBy.trim(),
          addedByUserId: line.addedByUserId,
          addedAt: line.id ? undefined : Timestamp.now(),
          catalogueItemId: values.catalogueItemId ?? null,
          brand: values.brand ?? null,
          productCode: values.productCode ?? null,
          category: values.category ?? null,
          notes: values.notes ?? null,
          size: values.size ?? null,
          websiteURL: values.websiteURL ?? null,
        },
        zone
      )
      const dateMs = typeof fields.date === 'number' ? fields.date : dateFromDayKeyInZone(dayKey, zone).getTime()
      const payload: Record<string, unknown> = { ...fields, date: Timestamp.fromMillis(dateMs) }
      if (!line.id) payload.createdAt = Timestamp.now()
      if (noDay) {
        delete payload.date
        delete payload.dayKey
      }
      return payload
    }
    const openedPayload = opened ? payloadOf(opened) : null
    let saved: Record<string, unknown> = {}

    try {
      const ref = doc(db, 'organizations', organizationId, 'materials', id)
      // §28: the security rules take the claim only on its own, with nothing beside it, and then the edit.
      if (line.claimFirst) {
        await updateDoc(ref, { addedByUserId: line.addedByUserId }).catch((error: unknown) => {
          throw (error as { code?: unknown } | null)?.code === 'not-found' ? new MissingDocumentError(ref.path) : error
        })
      }
      await savePartialDocument(
        ref,
        payloadOf(line),
        (before, next) => {
          // What a colleague changed since the form opened is not in the write, and shows on the screen at once.
          const write = materialLineWriteFields(before && openedPayload ? openedPayload : before, next)
          saved = documentAfterWrite(before, write)
          return write
        },
        // A line deleted meanwhile is refused, never made again (rulebook 1.9.0).
        { userId: line.addedByUserId, missing: line.id ? 'refuse' : 'create', atomic: true }
      )
      const mapped = mapMaterialLine(id, saved)
      if (!mapped) return
      set({ materials: [...get().materials.filter((m) => m.id !== id), mapped], error: null })
    } catch (error: unknown) {
      const message = plainErrorMessage(error, 'Failed to save material')
      set({ error: message })
      throw new Error(message)
    }
  },

  saveSendRecord: async (organizationId, record) => {
    const id = record.id || newUuid()
    // Rulebook 1.8.0: one stored shape for every platform (`materialSendRecordCreateFields`).
    const document = materialSendRecordCreateDocument({
      id,
      projectId: record.projectId,
      requestType: record.requestType,
      sentAt: record.sentAt.getTime(),
      sentBy: record.sentBy,
      materialsDate: record.materialsDate?.getTime(),
      deliveryRequiredAt: record.deliveryRequiredAt?.getTime(),
      recipients: record.recipients,
      lines: record.lines,
    })
    if (!document) throw new Error('This send could not be recorded.')
    const payload = withTimestamps(document)
    const captured = captureOrganizationContext()
    const ref = doc(db, 'organizations', organizationId, 'materialSendRecords', id)
    await setDoc(ref, payload).catch(async (error: unknown) => {
      // When the answer is lost the SDK sends the record again, and the rules refuse a manager the second one: it is there.
      if ((await serverCopyOf(() => getDocFromServer(ref))).state !== 'found') throw error
    })
    const mapped = mapSendRecord(id, payload)
    // The sheet does not wait for a slow save: another company may be open by now.
    if (mapped && organizationContextStillCurrent(organizationId, captured)) {
      set({ sendRecords: [mapped, ...get().sendRecords.filter((r) => r.id !== id)] })
    }
  },

  updateMaterialWorkflowStatuses: async (organizationId, materialIds, requestType) => {
    const now = new Date()
    const sent = new Map<string, Pick<ProjectMaterialLine, 'status' | 'lastSentAt' | 'lastSentRequestType'>>()
    const writes: Promise<void>[] = []
    // Only these fields: the security rules' material update path lets staff who are not the line's owner change only
    // status, lastSentAt, lastSentRequestType and updatedAt (plus updatedBy / updatedFrom, which must name the writer
    // and the app when present; not sent here).
    for (const materialId of materialIds) {
      const line = get().materials.find((row) => row.id === materialId)
      if (!line) continue
      // `materialSendStatusUpdate`: an ordered line is never moved back to sent-for-quote.
      const update = materialSendStatusUpdate(line.status, requestType, now.getTime())
      if (!update) continue
      const ref = doc(db, 'organizations', organizationId, 'materials', materialId)
      writes.push(
        updateDoc(ref, { ...withTimestamps(update), updatedAt: serverTimestamp() }).then(
          () => void sent.set(materialId, { status: update.set.status, lastSentAt: now, lastSentRequestType: update.set.lastSentRequestType }),
          async (error: unknown) => {
            // A line a colleague has just deleted has nothing left to mark.
            if ((await serverCopyOf(() => getDocFromServer(ref))).state !== 'missing') throw error
          }
        )
      )
    }
    const results = await Promise.allSettled(writes)
    // Onto the list as it is now: it can have changed while the server had not answered.
    set({ materials: get().materials.map((row) => (sent.has(row.id) ? { ...row, ...sent.get(row.id) } : row)) })
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
  },

  deleteMaterialLine: async (organizationId, materialId) => {
    try {
      await deleteDoc(doc(db, 'organizations', organizationId, 'materials', materialId))
      markRowsRemoved(`materials:${organizationId}`, [materialId])
      set({ materials: get().materials.filter((row) => row.id !== materialId), error: null })
    } catch (error: unknown) {
      const message = plainErrorMessage(error, 'Failed to delete material')
      set({ error: message })
      throw new Error(message)
    }
  },
}))
