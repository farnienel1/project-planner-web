'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { create } from 'zustand'
import {
  deleteDoc,
  doc,
  Timestamp,
} from 'firebase/firestore'
import { auth, db } from '@/lib/firebase/config'
import { documentAfterWrite, savePartialDocument } from '@/lib/firebase/partialWrite'
import { parseSubcontractorDocument, subcontractorWriteFields } from '@/lib/canonical/peopleDocuments'
import { subcontractorFirmFields } from '@/lib/canonical/subcontractorForms'
import { parseSubcontractorDocuments } from '@/lib/canonical/subcontractorDocuments'
import type { Subcontractor, SubcontractorContact } from '@/types'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { markRowsRemoved, retainScopedRows } from '@/lib/staff/rosterRetain'
import { forgetOrgCollectionDoc, subscribeOrgCollectionLoaded } from '@/lib/firebase/subscribeOrgCollection'
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'

const SUBCONTRACTOR_LOAD_KEY = 'subcontractorStore:subcontractors'

/** `subcontractors/{id}` through the rulebook reader `parseSubcontractorDocument` (rulebook 1.6.0). */
function mapSubcontractor(docId: string, data: Record<string, unknown>, organizationId?: string): Subcontractor | null {
  const parsed = parseSubcontractorDocument(docId, data)
  if (!parsed) return null
  const createdAt = parsed.createdAtMs != null ? new Date(parsed.createdAtMs) : new Date()
  return {
    id: parsed.id,
    name: parsed.name,
    subcontractorType: parsed.subcontractorType,
    website: parsed.website ?? undefined,
    address: parsed.address ?? undefined,
    contacts: parsed.contacts.map((contact) => {
      const row: SubcontractorContact = {
        id: contact.id,
        name: contact.name,
        email: contact.email,
        contactNumber: contact.contactNumber,
        position: contact.position,
        createdAt: contact.createdAtMs != null ? new Date(contact.createdAtMs) : new Date(),
      }
      if (contact.tradeType) row.tradeType = contact.tradeType
      return row
    }),
    // Rulebook 1.80.0: insurance and RAMS documents, only files in this firm's own folder.
    documents: parseSubcontractorDocuments(parsed.id, data, { organizationId }),
    createdAt,
    updatedAt: parsed.updatedAtMs != null ? new Date(parsed.updatedAtMs) : createdAt,
  }
}

/**
 * Rulebook 1.156.0 `subcontractorFirmFields`: the whole firm, with its instants as Firestore Timestamps. On an edit
 * `storedContacts` is the operatives list as it is stored and `opened` the firm as the editor opened it, so nothing
 * stored is lost (a kept operative's created time stays the stored Timestamp) and only what this person changed is
 * written: what a colleague saved on the firm meanwhile stays.
 */
export function subcontractorPayload(
  subcontractor: Subcontractor,
  stored?: { storedContacts: unknown; opened: Subcontractor | null }
): Record<string, unknown> {
  const write = subcontractorFirmFields(
    {
      ...subcontractor,
      createdAtMs: subcontractor.createdAt.getTime(),
      contacts: subcontractor.contacts.map((contact) => ({ ...contact, createdAtMs: contact.createdAt.getTime() })),
    },
    {
      nowMs: subcontractor.updatedAt.getTime(),
      storedContacts: Array.isArray(stored?.storedContacts) ? stored.storedContacts : null,
      opened: stored?.opened ?? null,
    }
  )
  if (!write) throw new Error('Add the sub contractor’s name and trade.')
  const withTimestamps = <T,>(row: T, keys: string[]): T => {
    if (!row || typeof row !== 'object') return row
    const instants = Object.entries(row).filter(([key, value]) => keys.includes(key) && typeof value === 'number')
    return { ...row, ...Object.fromEntries(instants.map(([key, value]) => [key, Timestamp.fromMillis(value as number)])) }
  }
  return withTimestamps(
    { ...write.fields, contacts: (write.fields.contacts as unknown[]).map((row) => withTimestamps(row, write.contactTimestampFields)) } as Record<string, unknown>,
    write.timestampFields
  )
}

interface SubcontractorState {
  subcontractors: Subcontractor[]
  loading: boolean
  error: string | null
  loadSubcontractors: (organizationId: string) => Promise<void>
  /** `opened` is the firm as the editor opened it (null for a new one). */
  saveSubcontractor: (organizationId: string, subcontractor: Subcontractor, opened: Subcontractor | null) => Promise<void>
  deleteSubcontractor: (organizationId: string, id: string) => Promise<void>
}

let subcontractorOrgId = ''

export const useSubcontractorStore = create<SubcontractorState>((set, get) => ({
  subcontractors: [],
  loading: false,
  error: null,

  // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): subcontractors are a live listener; the load resolves on its first snapshot.
  loadSubcontractors: async (organizationId) => {
    if (!organizationId) return
    if (get().subcontractors.length === 0 || subcontractorOrgId !== organizationId) set({ loading: true, error: null })
    else set({ error: null })
    try {
      await subscribeOrgCollectionLoaded(SUBCONTRACTOR_LOAD_KEY, organizationId, 'subcontractors', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        const subcontractors = docs
          .map((entry) => mapSubcontractor(entry.id, entry.data, organizationId))
          .filter((item): item is Subcontractor => item !== null)
          .sort((a, b) => a.name.localeCompare(b.name))
        const previous = subcontractorOrgId === organizationId ? get().subcontractors : []
        const kept = retainScopedRows(`subcontractors:${organizationId}`, previous, subcontractors, meta)
        subcontractorOrgId = organizationId
        set({ subcontractors: kept, loading: false })
      })
      set({ loading: false })
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load subcontractors'), loading: false })
      throw error
    }
  },

  saveSubcontractor: async (organizationId, subcontractor, opened) => {
    const id = subcontractor.id || newUuid()
    const firm = { ...subcontractor, id, updatedAt: new Date() }
    const payload = subcontractorPayload(firm)
    let saved: Record<string, unknown> = {}
    // Partial update of the changed fields only (rulebook §1, `subcontractorWriteFields`).
    await savePartialDocument(
      doc(db, 'organizations', organizationId, 'subcontractors', id),
      payload,
      (before) => {
        // Laid over the stored firm, so what was saved on another device since the editor opened stays.
        const { updatedAt: _updatedAt, ...next } = before ? subcontractorPayload(firm, { storedContacts: before.contacts, opened }) : payload
        const write = subcontractorWriteFields(before, next)
        saved = { ...documentAfterWrite(before, write), updatedAt: payload.updatedAt }
        return write
      },
      // Rulebook 1.9.0: an edit of a subcontractor deleted elsewhere is refused, never re-created. The live list may have
      // dropped it already; the blank form of a new one has no name.
      { userId: auth?.currentUser?.uid, missing: opened?.name?.trim() || get().subcontractors.some((row) => row.id === id) ? 'refuse' : 'create', atomic: true }
    )
    const mapped = mapSubcontractor(id, saved, organizationId)
    if (!mapped) return
    const { subcontractors } = get()
    // A firm save never carries its documents (1.80.0); keep the ones on screen until the listener sends them.
    mapped.documents = subcontractors.find((s) => s.id === id)?.documents ?? mapped.documents
    set({
      subcontractors: [...subcontractors.filter((s) => s.id !== id), mapped].sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
    })
  },

  deleteSubcontractor: async (organizationId, id) => {
    await deleteDoc(doc(db, 'organizations', organizationId, 'subcontractors', id))
    markRowsRemoved(`subcontractors:${organizationId}`, [id])
    forgetOrgCollectionDoc(SUBCONTRACTOR_LOAD_KEY, organizationId, id)
    set({ subcontractors: get().subcontractors.filter((s) => s.id !== id) })
  },
}))
