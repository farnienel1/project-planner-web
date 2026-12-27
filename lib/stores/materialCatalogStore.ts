'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { create } from 'zustand'
import {
  collection,
  deleteDoc,
  doc,
  getDocsFromServer,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore'
import {
  MATERIAL_UNITS as CANONICAL_MATERIAL_UNITS,
  materialCatalogueItemFields,
  materialCatalogueItemFromLine,
  materialCatalogueItemWriteFields,
  materialCatalogueImportPlan,
  parseMaterialCatalogueDocument,
  type MaterialCatalogueCsvRow,
} from '@/lib/canonical'
import { documentAfterWrite, firestoreUpdateFields, savePartialDocument } from '@/lib/firebase/partialWrite'
import { writeMetadataFields } from '@/lib/canonical/writeMetadata'
import { useAuthStore } from '@/lib/stores/authStore'
import { db } from '@/lib/firebase/config'
import type { MaterialCatalogItem, MaterialLengthUnit, MaterialUnit } from '@/types'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { forgetOrgCollectionDoc, subscribeOrgCollectionLoaded } from '@/lib/firebase/subscribeOrgCollection'
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { markRowsRemoved, retainScopedRows } from '@/lib/staff/rosterRetain'

const MATERIAL_UNITS: MaterialUnit[] = [...CANONICAL_MATERIAL_UNITS] as MaterialUnit[]

/** `materialCatalogue/{id}` through the rulebook reader `parseMaterialCatalogueDocument` (rulebook 1.8.0). */
function mapMaterialCatalogItem(docId: string, data: Record<string, unknown>): MaterialCatalogItem | null {
  const parsed = parseMaterialCatalogueDocument(docId, data)
  if (!parsed) return null
  return {
    id: parsed.id,
    name: parsed.name,
    brand: parsed.brand,
    productCode: parsed.productCode ?? undefined,
    defaultUnit: parsed.defaultUnit as MaterialUnit,
    orderUnit: parsed.orderUnit,
    contentAmount: parsed.contentAmount ?? undefined,
    contentMeasure: parsed.contentMeasure ?? undefined,
    size: parsed.size ?? undefined,
    length: parsed.length ?? undefined,
    lengthUnit: (parsed.lengthUnit ?? undefined) as MaterialLengthUnit | undefined,
    category: parsed.category,
    createdAt: parsed.createdAtMs != null ? new Date(parsed.createdAtMs) : new Date(),
    createdByUserId: parsed.createdByUserId || 'unknown',
    createdByName: parsed.createdByName || 'Unknown',
  }
}

type CatalogueItemInput = Omit<MaterialCatalogItem, 'createdAt'> & { createdAt?: Date }

/**
 * The stored shape (`materialCatalogueItemFields`); creator fields and `createdAt` are only written on create.
 * Rulebook 1.48.0: the order unit and what is in one are written with the old unit and length for older builds.
 */
function materialPayload(item: CatalogueItemInput): Record<string, unknown> {
  return materialCatalogueItemFields({
    ...item,
    contentAmount: item.contentAmount ?? null,
    contentMeasure: item.contentMeasure ?? null,
    createdAt: Timestamp.fromDate(item.createdAt || new Date()),
  })
}

type LineForCatalogue = Parameters<typeof materialCatalogueItemFromLine>[0]['line']
type CataloguePerson = { id: string; name: string; role: Parameters<typeof materialCatalogueItemFromLine>[0]['viewer'] }

interface MaterialCatalogState {
  items: MaterialCatalogItem[]
  loading: boolean
  error: string | null
  loadItems: (organizationId: string) => Promise<void>
  /** `opened`: the item as the form opened it; only what differs from it is saved. Null for a new item. */
  saveItem: (organizationId: string, item: CatalogueItemInput, opened?: CatalogueItemInput | null) => Promise<void>
  /** A material typed on a job joins the catalogue when the rulebook says so (`materialCatalogueItemFromLine`). */
  addItemFromLine: (organizationId: string, line: LineForCatalogue, person: CataloguePerson) => Promise<void>
  deleteItem: (organizationId: string, id: string) => Promise<void>
  /** Make the catalogue equal an uploaded file. Returns the message when nothing could be changed, else null. */
  importCsvRows: (
    organizationId: string,
    rows: MaterialCatalogueCsvRow[],
    details: { createdByUserId: string; createdByName: string; unreadRows: number }
  ) => Promise<string | null>
}

let materialCatalogOrgId = ''

export const useMaterialCatalogStore = create<MaterialCatalogState>((set, get) => ({
  items: [],
  loading: false,
  error: null,

  loadItems: async (organizationId) => {
    if (!organizationId) return
    if (materialCatalogOrgId !== organizationId || get().items.length === 0) set({ loading: true, error: null })
    try {
      // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): a live listener; the load resolves on its first snapshot.
      await subscribeOrgCollectionLoaded('materialCatalogStore:items', organizationId, 'materialCatalogue', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        const mapped = docs
          .map((entry) => mapMaterialCatalogItem(entry.id, entry.data))
          .filter((item): item is MaterialCatalogItem => item !== null)
          .sort((a, b) => a.name.localeCompare(b.name))
        const previous = materialCatalogOrgId === organizationId ? get().items : []
        const kept = retainScopedRows(`materialCatalogue:${organizationId}`, previous, mapped, meta)
        materialCatalogOrgId = organizationId
        set({ items: kept, loading: false })
      })
      set({ loading: false })
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load material catalogue'), loading: false })
    }
  },

  saveItem: async (organizationId, item, opened) => {
    const id = item.id || newUuid()
    const docRef = doc(db, 'organizations', organizationId, 'materialCatalogue', id)
    const openedPayload = opened ? materialPayload({ ...opened, id }) : null
    let saved: Record<string, unknown> = {}
    // Rulebook 1.8.0 §1: a partial update of the fields that changed (`materialCatalogueItemWriteFields`).
    const writeFields = (before: Record<string, unknown> | null, next: Record<string, unknown>) => {
      const write = materialCatalogueItemWriteFields(before && openedPayload ? openedPayload : before, next)
      saved = documentAfterWrite(before, write)
      return write
    }
    await savePartialDocument(docRef, materialPayload({ ...item, id }), writeFields, {
      userId: useAuthStore.getState().user?.id,
      // Rulebook 1.9.0: an edit of an item deleted elsewhere is refused, never re-created. The live list may have
      // dropped it already.
      missing: opened || get().items.some((row) => row.id === id) ? 'refuse' : 'create',
      atomic: true,
    })
    const mapped = mapMaterialCatalogItem(id, saved)
    if (!mapped) return
    const next = [...get().items.filter((entry) => entry.id !== id), mapped].sort((a, b) => a.name.localeCompare(b.name))
    set({ items: next })
  },

  addItemFromLine: async (organizationId, line, person) => {
    // The people who may not keep the catalogue, and a line picked from it, cost no read.
    const input = { line, viewer: person.role, newId: newUuid(), nowMs: Date.now(), createdByUserId: person.id, createdByName: person.name }
    if (!materialCatalogueItemFromLine({ ...input, catalogue: [] })) return
    // A catalogue that cannot be read throws here, so the same item is never added twice.
    const snapshot = await getDocsFromServer(collection(db, 'organizations', organizationId, 'materialCatalogue'))
    const catalogue = snapshot.docs
      .map((entry) => mapMaterialCatalogItem(entry.id, entry.data() as Record<string, unknown>))
      .filter((item): item is MaterialCatalogItem => item !== null)
    const item = materialCatalogueItemFromLine({ ...input, catalogue })
    if (!item) return
    const payload = { ...item.set }
    for (const field of item.timestampFields) payload[field] = Timestamp.fromMillis(payload[field] as number)
    // The open catalogue is live, so the new item appears there by itself.
    await savePartialDocument(
      doc(db, 'organizations', organizationId, 'materialCatalogue', item.documentId),
      payload,
      materialCatalogueItemWriteFields,
      { userId: person.id }
    )
  },

  deleteItem: async (organizationId, id) => {
    await deleteDoc(doc(db, 'organizations', organizationId, 'materialCatalogue', id))
    markRowsRemoved(`materialCatalogue:${organizationId}`, [id])
    forgetOrgCollectionDoc('materialCatalogStore:items', organizationId, id)
    set({ items: get().items.filter((item) => item.id !== id) })
  },

  importCsvRows: async (organizationId, rows, details) => {
    // Rulebook 1.127.0 §28 (`materialCatalogueImportPlan`, over `materialCatalogueWrites`): never delete-all and
    // rewrite, and nothing is written unless this fresh read of the whole catalogue succeeds.
    const collectionRef = collection(db, 'organizations', organizationId, 'materialCatalogue')
    let stored: Array<{ id: string; data: Record<string, unknown> }> = []
    let loaded = false
    try {
      const snapshot = await getDocsFromServer(collectionRef)
      stored = snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() as Record<string, unknown> }))
      loaded = true
    } catch {
      loaded = false
    }
    const plan = materialCatalogueImportPlan({
      rows,
      stored,
      loaded,
      newIds: rows.map(() => newUuid()),
      createdAt: Timestamp.now(),
      ...details,
    })
    if (plan.error) return plan.error
    const metadata = writeMetadataFields(useAuthStore.getState().user?.id, 'web') ?? {}
    const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = []
    for (const entry of plan.write) {
      const ref = doc(collectionRef, entry.id)
      if (entry.create) {
        operations.push((batch) => batch.set(ref, { ...entry.set, updatedAt: serverTimestamp(), ...metadata }))
      } else {
        operations.push((batch) =>
          batch.update(ref, { ...firestoreUpdateFields(entry), updatedAt: serverTimestamp(), ...metadata })
        )
      }
    }
    for (const id of plan.remove) operations.push((batch) => batch.delete(doc(collectionRef, id)))
    for (let index = 0; index < operations.length; index += 400) {
      const batch = writeBatch(db)
      for (const apply of operations.slice(index, index + 400)) apply(batch)
      await batch.commit()
    }
    if (plan.remove.length > 0) markRowsRemoved(`materialCatalogue:${organizationId}`, plan.remove)
    for (const removedId of plan.remove) forgetOrgCollectionDoc('materialCatalogStore:items', organizationId, removedId)
    await get().loadItems(organizationId)
    return null
  },
}))

export { MATERIAL_UNITS }
