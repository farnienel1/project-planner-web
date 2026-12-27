'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { create } from 'zustand'
import {
  collection,
  getDocs,
  getDoc,
  setDoc,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { auth, db } from '@/lib/firebase/config'
import { savePartialDocument } from '@/lib/firebase/partialWrite'
import { managerRowWriteFields, operativeRowWriteFields, parseSkillDocument } from '@/lib/canonical/peopleDocuments'
import { sharedDocumentPayWrite } from '@/lib/canonical/payProfile'
import type { Operative, Manager, Skill, Qualification } from '@/types'
import { emailClaimsHere } from '@/lib/staff/statusHere'
import { filterRealManagers, isPlaceholderManager } from '@/lib/staff/managerRosterUtils'
import { forgetOrgCollection, forgetOrgCollectionDoc, isOrgCollectionSubscribed, subscribeOrgCollectionLoaded } from '@/lib/firebase/subscribeOrgCollection'
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { applyExclusiveRateFields } from '@/lib/firebase/userPayload'
import { parseManager, parseOperative, serializeManager, serializeOperative } from '@/lib/ios-parity/converters'
import { currentOrganizationCurrency } from '@/lib/stores/organizationDocumentStore'
import { readStoredRates } from '@/lib/timesheets/payBasis'
import { markRowsRemoved, retainScopedRows } from '@/lib/staff/rosterRetain'
import { removeFutureBookingsForPerson } from '@/lib/bookings/removeBookingsOnDelete'
import { formerPersonNeededFor, isPermissionDenied } from '@/lib/people/formerPeople'
import { DELETED_PEOPLE_COLLECTION, formerPersonRecordFields } from '@/lib/canonical/formerPeople'

/** 1 when any labour booking (any date) is filed under the id, else 0; null when it could not be read. */
async function countBookingsUnder(organizationId: string, id: string): Promise<number | null> {
  try {
    const spellings = Array.from(new Set([id, id.toUpperCase(), id.toLowerCase()]))
    const snap = await getDocs(query(collection(db, 'organizations', organizationId, 'bookings'), where('operativeId', 'in', spellings), limit(1)))
    return snap.empty ? 0 : 1
  } catch {
    return null
  }
}
import { privatePayFor, securitySwitchesReady } from '@/lib/access/securitySwitches'
import { confirmQualificationWrite } from '@/lib/qualifications/certificateUpload'
import { newQualificationRow } from '@/lib/qualifications/newQualificationRow'
import { isVisitingOperativesManager } from '@/lib/permissions'
import { operativeQualificationPatch } from '@/lib/qualifications/qualificationPatch'
import { EDIT_OF_MISSING_DOCUMENT_MESSAGE, OPERATIVE_ROWS_NOT_LOADED_MESSAGE, OPERATIVE_ROW_DUPLICATE_MESSAGE, operativeRowDuplicateOf, parseRemovedQualification, personSignatureName } from '@/lib/canonical'
import { asTimestamp } from '@/lib/ios-parity/firestoreCodec'
import {
  noteOperativeRows,
  notePayOperativesOverlaid,
  onPayProfileCacheChange,
  onPayProfilesForgotten,
  overlayRosterPay,
  payEditorRecord,
  payProfileCacheVersion,
} from '@/lib/pay/payProfileOverlay'

const OPERATIVES_KEY = 'operativeStore:operatives'
const MANAGERS_KEY = 'operativeStore:managers'
let operativesOrgId = ''
let managersOrgId = ''
let skillsOrgId = ''
let qualificationsOrgId = ''

/** Bumped around each operative write so an older roster fetch cannot put the previous certificate back. */
let operativeMutationEpoch = 0

interface OperativeState {
  operatives: Operative[]
  managers: Manager[]
  placeholderManagerCount: number
  skills: Skill[]
  qualifications: Qualification[]
  loading: boolean
  error: string | null
  operativesLoadedOrgId: string | null
  managersLoadedOrgId: string | null
  /** Every managers row as stored, placeholders included (names on tasks assigned to one; never offered in pickers). */
  allManagerRows: Manager[]
  loadOperatives: (organizationId: string, options?: { force?: boolean }) => Promise<void>
  loadManagers: (organizationId: string) => Promise<void>
  loadSkills: (organizationId: string) => Promise<void>
  loadQualifications: (organizationId: string) => Promise<void>
  getOperative: (organizationId: string, id: string) => Promise<Operative | null>
  getManager: (organizationId: string, id: string) => Promise<Manager | null>
  /** `opened`: the entry as the editor opened it (null for a new one): only what differs from it is written. */
  saveOperative: (organizationId: string, operative: Operative, opened?: Operative | null) => Promise<string>
  /** `baseline`: the row as the editor loaded it (review of #415: only the person's changes against it are written). */
  patchOperativeQualifications: (organizationId: string, operative: Operative, baseline?: Operative) => Promise<string>
  saveManager: (organizationId: string, manager: Manager) => Promise<string>
  /** `formerRecordSkipped` true when the former-person record (rulebook 1.59.0) was refused; the row was deleted. */
  deleteOperative: (id: string, organizationId: string) => Promise<{ formerRecordSkipped: boolean }>
  /** Data health "Remove row": drop a row another path already deleted from this screen's lists (no write). */
  forgetRemovedRow: (kind: 'manager' | 'operative', id: string, organizationId: string) => void
  cleanupLegacyPlaceholderManagers: (organizationId: string) => Promise<number>
}

/** Re-reads the pay profiles (1.27.0 catalogue operatives); a change re-reads the operatives rows (listener below). */
async function refreshCatalogueOperativePay(organizationId: string): Promise<void> {
  try {
    const [{ refreshPayProfiles }, { useAuthStore }, { useOrgUserStore }] = await Promise.all([
      import('@/lib/pay/payProfileOverlay'),
      import('@/lib/stores/authStore'),
      import('@/lib/stores/siteAuditStore'),
    ])
    // A change re-reads the rows through the cache-change listener below.
    await refreshPayProfiles(organizationId, () => useAuthStore.getState().user as never, () => useOrgUserStore.getState().users as never)
  } catch {
    // A refused or failed read keeps the rows as read (rulebook 1.26.0).
  }
}

// Pay strip: the pay-profile cache changed after the operatives rows were parsed — read them again through it (once
// per cache version), so a catalogue operative's rate is never the stripped row's.
let operativesRereadForVersion = -1
onPayProfileCacheChange((organizationId) => {
  if (operativesOrgId !== organizationId) return
  const version = payProfileCacheVersion()
  if (operativesRereadForVersion === version) return
  operativesRereadForVersion = version
  void import('@/lib/firebase/subscribeOrgCollection')
    .then(({ unsubscribeOrgCollection }) => {
      if (!liveResultStillCurrent(organizationId)) return undefined
      unsubscribeOrgCollection(OPERATIVES_KEY)
      return useOperativeStore.getState().loadOperatives(organizationId, { force: true })
    })
    .catch(() => undefined)
})

// The Operatives and Managers rows hold pay too: they go with the person who could read it. Somebody else who has the
// same company open now (from another tab: the screens stay) gets them read again.
let operativesAskedOrgId = ''
let managersAskedOrgId = ''
onPayProfilesForgotten((openOrganizationId) => {
  const operativesAsked = operativesAskedOrgId === openOrganizationId
  const managersAsked = managersAskedOrgId === openOrganizationId
  operativesAskedOrgId = ''
  managersAskedOrgId = ''
  forgetOrgCollection(OPERATIVES_KEY)
  forgetOrgCollection(MANAGERS_KEY)
  operativesOrgId = ''
  managersOrgId = ''
  useOperativeStore.setState({
    operatives: [],
    managers: [],
    placeholderManagerCount: 0,
    allManagerRows: [],
    operativesLoadedOrgId: null,
    managersLoadedOrgId: null,
  })
  if (!openOrganizationId) return
  if (operativesAsked) void useOperativeStore.getState().loadOperatives(openOrganizationId).catch(() => undefined)
  if (managersAsked) void useOperativeStore.getState().loadManagers(openOrganizationId).catch(() => undefined)
})

/**
 * Rulebook 1.101.0 (`operativeRowDuplicateOf`): never a second Operatives row for the same person. An edit that keeps
 * its email (reactivate, rename, pay) and a row with no email are never refused.
 * Review of #485: the check fails open — an unexpected error here never blocks a pay or rename save.
 */
async function refuseDuplicateOperativeRow(organizationId: string, operative: Operative, rows: ReadonlyArray<Operative>): Promise<void> {
  let duplicate: ReturnType<typeof operativeRowDuplicateOf> = null
  try {
    const { storeBookingPersonContext } = await import('@/lib/bookings/bookingPersonWrite')
    const context = await storeBookingPersonContext(organizationId)
    duplicate = operativeRowDuplicateOf({
      ...context,
      draft: { id: operative.id || null, email: operative.email },
      companyEmailClaims: emailClaimsHere(organizationId),
    })
  } catch (error) {
    console.warn('Operatives row duplicate check skipped:', error)
  }
  if (!duplicate) return
  const existing = rows.find((row) => row.id === duplicate.existingRowId)
  const name = existing ? personSignatureName({ firstName: existing.firstName, surname: existing.lastName, email: existing.email }) : ''
  throw new Error(name ? `${OPERATIVE_ROW_DUPLICATE_MESSAGE} Existing record: ${name}.` : OPERATIVE_ROW_DUPLICATE_MESSAGE)
}

export const useOperativeStore = create<OperativeState>((set, get) => ({
  operatives: [],
  managers: [],
  placeholderManagerCount: 0,
  skills: [],
  qualifications: [],
  loading: false,
  error: null,
  operativesLoadedOrgId: null,
  managersLoadedOrgId: null,
  allManagerRows: [],
  
  // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): operatives, managers, skills and qualifications are live listeners. The
  // load resolves on the first snapshot; edits on any platform arrive through it, so there is no time-to-live cache.
  loadOperatives: async (organizationId: string, _options?: { force?: boolean }) => {
    void _options
    if (!organizationId) return
    operativesAskedOrgId = organizationId
    if (get().operatives.length === 0 || operativesOrgId !== organizationId) set({ loading: true, error: null })
    else set({ error: null })
    try {
      await subscribeOrgCollectionLoaded(OPERATIVES_KEY, organizationId, 'operatives', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        // Rulebook 1.27.0 §8 (`catalogueOperativePaySubjects`): the pay-profile plan includes the catalogue operatives.
        // When the rows that could be catalogue operatives change while `privatePay` is on, the pay profiles are read
        // again and the rows re-read through the overlay (a non-admin with the Operatives toggle now reads them).
        if (noteOperativeRows(organizationId, docs.map((entry) => ({ ...entry.data, id: entry.id }))) && privatePayFor(organizationId)) {
          void refreshCatalogueOperativePay(organizationId)
        }
        // Pay strip: the pay-profile cache version these rows are parsed with.
        const payVersion = payProfileCacheVersion()
        const mapped = docs.flatMap((entry) => {
          // Rulebook 1.26.0 §8: a catalogue operative's pay is read from its pay profile first (`overlayPayProfile`).
          const parsed = parseOperative(entry.id, overlayRosterPay(organizationId, entry.id, entry.data), organizationId)
          return parsed.ok ? [parsed.value] : []
        })
        const previous = operativesOrgId === organizationId ? get().operatives : []
        const operatives = retainScopedRows(`operatives:${organizationId}`, previous, mapped, meta)
        operativesOrgId = organizationId
        set({ operatives, loading: false, operativesLoadedOrgId: organizationId })
        notePayOperativesOverlaid(organizationId, payVersion)
      })
      set({ loading: false })
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load operatives'), loading: false })
      throw error
    }
  },

  loadManagers: async (organizationId: string) => {
    if (!organizationId) return
    managersAskedOrgId = organizationId
    try {
      await subscribeOrgCollectionLoaded(MANAGERS_KEY, organizationId, 'managers', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        const allManagers = docs.flatMap((entry) => {
          const parsed = parseManager(entry.id, entry.data, organizationId)
          return parsed.ok ? [parsed.value] : []
        })
        const realManagers = filterRealManagers(allManagers)
        const previous = managersOrgId === organizationId ? get().managers : []
        const managers = retainScopedRows(`managers:${organizationId}`, previous, realManagers, meta)
        managersOrgId = organizationId
        set({
          managers,
          placeholderManagerCount: allManagers.filter(isPlaceholderManager).length,
          managersLoadedOrgId: organizationId,
          allManagerRows: allManagers,
        })
      })
    } catch (error: unknown) {
      set({ error: plainErrorMessage(error, 'Failed to load managers') })
      throw error
    }
  },

  loadSkills: async (organizationId: string) => {
    if (!organizationId) return
    try {
      await subscribeOrgCollectionLoaded('operativeStore:skills', organizationId, 'skills', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        // `parseSkillDocument` (rulebook 1.6.0): id as stored, a row without a name is skipped.
        const skills: Skill[] = docs.flatMap((entry) => {
          const parsed = parseSkillDocument(entry.id, entry.data)
          if (!parsed) return []
          return [
            {
              id: parsed.id,
              name: parsed.name,
              trade: parsed.trade,
              createdAt: parsed.createdAtMs != null ? new Date(parsed.createdAtMs) : new Date(),
              updatedAt: parsed.updatedAtMs != null ? new Date(parsed.updatedAtMs) : new Date(),
            } as Skill,
          ]
        })
        const previous = skillsOrgId === organizationId ? get().skills : []
        const kept = retainScopedRows(`skills:${organizationId}`, previous, skills, meta)
        skillsOrgId = organizationId
        set({ skills: kept })
      })
    } catch (error: any) {
      set({ error: plainErrorMessage(error, 'Failed to load skills') })
    }
  },

  loadQualifications: async (organizationId: string) => {
    if (!organizationId) return
    try {
      await subscribeOrgCollectionLoaded('operativeStore:qualifications', organizationId, 'qualifications', (docs, meta) => {
        if (!liveResultStillCurrent(organizationId)) return
        // 1.188.0: the mark of a deleted ready-made entry is no entry.
        const qualifications = docs.filter((entry) => !parseRemovedQualification(entry.id, entry.data as Record<string, unknown>)).map((entry) => {
          const data = entry.data as Record<string, any>
          return {
            id: entry.id,
            ...data,
            endDate: data.endDate?.toDate?.(),
            createdAt: data.createdAt?.toDate?.() || new Date(),
            updatedAt: data.updatedAt?.toDate?.() || new Date(),
          } as Qualification
        })
        const previous = qualificationsOrgId === organizationId ? get().qualifications : []
        const kept = retainScopedRows(`qualifications:${organizationId}`, previous, qualifications, meta)
        qualificationsOrgId = organizationId
        set({ qualifications: kept })
      })
    } catch (error: any) {
      set({ error: plainErrorMessage(error, 'Failed to load qualifications') })
    }
  },

  getOperative: async (organizationId, id) => {
    const snap = await getDoc(doc(db, 'organizations', organizationId, 'operatives', id))
    if (!snap.exists()) return null
    // Rulebook 1.26.1 §8 (`payEditorStartingValues`): the catalogue operative form starts from (and its save and
    // rate history diff against) the row's pay profile `payProfiles/{rowId}` while `privatePay` is on; while it is
    // off, the row as stored: it is this company's, so its rate is never another company's.
    const data: ReturnType<typeof snap.data> = await payEditorRecord(organizationId, snap.id, { ...snap.data(), organizationId })
    const parsed = parseOperative(snap.id, data, organizationId)
    if (parsed.ok) return parsed.value
    const stored = readStoredRates(data)
    return {
      id: snap.id,
      firstName: data.firstName || '',
      lastName: data.lastName || '',
      email: data.email || '',
      phone: data.phone,
      startDate: data.startDate?.toDate() || new Date(),
      payBasis: stored.payBasis ?? undefined,
      dayRate: stored.payBasis === 'day' && stored.dayRate != null ? stored.dayRate : undefined,
      hourlyRate: stored.payBasis === 'hourly' && stored.hourlyRate != null ? stored.hourlyRate : 0,
      skills: data.skills || [],
      qualifications: data.qualifications || [],
      isActive: data.isActive !== false,
      organizationId,
      createdAt: data.createdAt?.toDate() || new Date(),
      updatedAt: data.updatedAt?.toDate() || new Date(),
    } as Operative
  },

  getManager: async (organizationId, id) => {
    const snap = await getDoc(doc(db, 'organizations', organizationId, 'managers', id))
    if (!snap.exists()) return null
    const data = snap.data()
    const parsed = parseManager(snap.id, data, organizationId)
    if (parsed.ok) return parsed.value
    const stored = readStoredRates(data)
    return {
      id: snap.id,
      firstName: data.firstName || '',
      lastName: data.lastName || '',
      email: data.email || '',
      phone: data.phone,
      mobile: data.mobileNumber || data.mobile,
      department: data.department,
      isActive: data.isActive !== false,
      payBasis: stored.payBasis ?? undefined,
      dayRate: stored.payBasis === 'day' && stored.dayRate != null ? stored.dayRate : undefined,
      hourlyRate: stored.payBasis === 'hourly' && stored.hourlyRate != null ? stored.hourlyRate : undefined,
      organizationId,
      createdAt: data.createdAt?.toDate() || new Date(),
      updatedAt: data.updatedAt?.toDate() || new Date(),
    } as Manager
  },

  saveOperative: async (organizationId, operative, opened) => {
    await refuseDuplicateOperativeRow(organizationId, operative, get().operatives)
    const id = operative.id || newUuid()
    await securitySwitchesReady()
    // Rulebook 1.26.0 (`sharedDocumentPayWrite`): with `privatePay` on, pay goes only to the pay profile.
    const privatePay = privatePayFor(organizationId)
    const currencyCode = currentOrganizationCurrency()
    const stored = (row: Operative) => sharedDocumentPayWrite(serializeOperative({ ...row, id, organizationId }, { currencyCode }), { privatePay })
    operativeMutationEpoch += 1
    // Partial update of the changed fields only (rulebook §1, `operativeRowWriteFields`).
    await savePartialDocument(
      doc(db, 'organizations', organizationId, 'operatives', id),
      stored(operative),
      operativeRowWriteFields,
      {
        userId: auth?.currentUser?.uid,
        // Rulebook 1.9.0: an edit of an operative deleted elsewhere is refused, never re-created.
        missing: opened || get().operatives.some((row) => row.id === id) ? 'refuse' : 'create',
        base: opened ? stored(opened) : null,
      }
    )
    operativeMutationEpoch += 1
    // On screen the change goes over the row as it is now, never over the older copy the form opened.
    const live = opened && get().operatives.find((row) => row.id === id)
    const changed = Object.entries(operative).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(opened?.[key as keyof Operative]))
    const saved = { ...(live || operative), ...Object.fromEntries(changed), id, organizationId, updatedAt: new Date() }
    set({ operatives: [...get().operatives.filter((o) => o.id !== id), saved] })
    return id
  },

  /**
   * Qualification edits merge into the operative document.
   * A full rewrite would drop fields iOS stores on the same record.
   * The certificate map stays qualification UUID → download URL, which is what iOS reads.
   * Assignment write shape and map merge are lib/canonical/operativeQualifications.
   */
  patchOperativeQualifications: async (organizationId, operative, baseline) => {
    const id = operative.id
    if (!id) throw new Error('Operative profile is missing.')
    const existing = get().operatives.find((row) => row.id === id)
    if (!existing) {
      // This save would create the person's row (they have none yet), so the duplicate check runs here as in saveOperative.
      if (get().operativesLoadedOrgId !== organizationId) throw new Error(OPERATIVE_ROWS_NOT_LOADED_MESSAGE)
      await refuseDuplicateOperativeRow(organizationId, operative, get().operatives)
    }
    // The person's own changes, over the row as it is in `live`.
    const mergeOver = (live: Operative | undefined) => {
      const patch = operativeQualificationPatch({ baseline: baseline ?? existing, draft: operative, live })
      const merged: Operative = {
        ...existing,
        ...operative,
        id,
        organizationId,
        qualifications: patch.qualifications,
        qualificationExpiryDates: patch.qualificationExpiryDates,
        qualificationCertificateURLs: patch.qualificationCertificateURLs,
        updatedAt: new Date(),
      }
      return { patch, merged, payload: serializeOperative({ ...merged, organizationId }, { currencyCode: currentOrganizationCurrency() }) }
    }
    const ref = doc(db, 'organizations', organizationId, 'operatives', id)
    let saved = mergeOver(existing)
    operativeMutationEpoch += 1
    try {
      // Owner issue 16: never wait for ever — a write the server does not confirm in time is reported, not hung on.
      if (existing) {
        if (!saved.patch.qualificationsChanged && saved.patch.mapWrites.length === 0) return id
        // The list goes as a whole, so it is made again from the row as the server has it now: a save that waited for the
        // connection never puts back what somebody else changed in the meantime.
        await confirmQualificationWrite(runTransaction(db, async (transaction) => {
          const snap = await transaction.get(ref)
          // §1: an edit of a row deleted on another device is refused, never re-created.
          if (!snap.exists()) throw new Error(EDIT_OF_MISSING_DOCUMENT_MESSAGE)
          const stored = parseOperative(id, snap.data(), organizationId)
          saved = mergeOver(stored.ok ? stored.value : existing)
          // Review of #415: the maps are written key by key (field paths), so a superseded spelling of an id, a cleared
          // expiry and a removed certificate are deleted on the server too; keys this save did not change are not sent.
          const more: unknown[] = []
          for (const write of saved.patch.mapWrites) {
            more.push(
              new FieldPath(write.field, write.key),
              'delete' in write ? deleteField() : write.value instanceof Date ? asTimestamp(write.value) : write.value
            )
          }
          if (saved.patch.qualificationsChanged) more.push('qualifications', saved.payload.qualifications)
          if (more.length === 0) return
          more.push('updatedAt', saved.payload.updatedAt)
          const [firstField, firstValue, ...rest] = more as [string | FieldPath, unknown, ...unknown[]]
          transaction.update(ref, firstField, firstValue, ...rest)
        }))
      } else {
        const { useAuthStore } = await import('@/lib/stores/authStore')
        const created = newQualificationRow(saved.merged, saved.payload, {
          organizationId,
          currencyCode: currentOrganizationCurrency(),
          // A manager with Operatives whose own company is another one may make the row, but the security rules refuse
          // any pay on it from them: it is left out, as it is for everybody while pay is private.
          privatePay: privatePayFor(organizationId) || isVisitingOperativesManager(useAuthStore.getState().user),
        })
        await confirmQualificationWrite(setDoc(ref, created, { merge: true }))
      }
    } finally {
      operativeMutationEpoch += 1
    }
    const { merged } = saved
    set({ operatives: [...get().operatives.filter((row) => row.id !== id), merged] })
    return id
  },

  saveManager: async (organizationId, manager) => {
    const id = manager.id || newUuid()
    const serialized = serializeManager({ ...manager, id, organizationId })
    applyExclusiveRateFields(serialized, manager)
    await securitySwitchesReady()
    // Rulebook 1.26.0 (`sharedDocumentPayWrite`): with `privatePay` on, a manager's pay goes only to the pay profile.
    const payload = sharedDocumentPayWrite(serialized, { privatePay: privatePayFor(organizationId) })
    // Partial update of the changed fields only (rulebook §1, `managerRowWriteFields`).
    await savePartialDocument(
      doc(db, 'organizations', organizationId, 'managers', id),
      payload,
      managerRowWriteFields,
      { userId: auth?.currentUser?.uid, missing: get().managers.some((row) => row.id === id) ? 'refuse' : 'create' }
    )
    const saved = { ...manager, id, organizationId, updatedAt: new Date() }
    set({ managers: [...get().managers.filter((m) => m.id !== id), saved] })
    return id
  },

  deleteOperative: async (id, organizationId) => {
    const { operatives } = get()
    try {
      await removeFutureBookingsForPerson(db, { organizationId, operativeIds: [id] })
      const operativeRef = doc(db, 'organizations', organizationId, 'operatives', id)
      // Rulebook 1.59.0 §11: a catalogue operative with past bookings, leave or pay history keeps a former-person
      // record (written in the batch that deletes the row — the only place the rules accept it), so old bookings read
      // "Former: <name>". Older rules refuse it; the row is then deleted on its own.
      // Review of #370 (M1): the record holds only what the row itself carries (the rules check it against the row).
      const rowSnap = await getDoc(operativeRef).catch(() => null)
      const rowData = (rowSnap?.exists() ? rowSnap.data() : {}) as Record<string, unknown>
      const str = (value: unknown) => (typeof value === 'string' ? value : '')
      const bookingsLeft = await countBookingsUnder(organizationId, id)
      const keep = await formerPersonNeededFor(db, organizationId, [id], { bookings: bookingsLeft, managerSiteBookings: 0 })
      const record = keep
        ? formerPersonRecordFields({
            person: {
              id,
              firstName: str(rowData.firstName),
              lastName: str(rowData.lastName),
              surname: str(rowData.surname),
              displayName: str(rowData.displayName) || null,
              name: str(rowData.name) || null,
              email: str(rowData.email),
              linkedIds: [rowData.linkedUserId, rowData.userId, rowData.uid],
            },
            deletedBy: auth?.currentUser?.uid || '',
          })
        : null
      let formerRecordSkipped = false
      if (record) {
        const batch = writeBatch(db)
        batch.delete(operativeRef)
        batch.set(doc(db, 'organizations', organizationId, DELETED_PEOPLE_COLLECTION, id), { ...record.fields, deletedAt: serverTimestamp() })
        try {
          await batch.commit()
        } catch (error) {
          if (!isPermissionDenied(error)) throw error
          console.warn('[operativeStore] former-person record skipped', error)
          formerRecordSkipped = true
          await deleteDoc(operativeRef)
        }
      } else {
        await deleteDoc(operativeRef)
      }
      markRowsRemoved(`operatives:${organizationId}`, [id])
      forgetOrgCollectionDoc(OPERATIVES_KEY, organizationId, id)
      set({ operatives: operatives.filter(o => o.id !== id) })
      return { formerRecordSkipped }
    } catch (error: any) {
      set({ error: plainErrorMessage(error, 'Failed to delete operative') })
      throw error
    }
  },
  
  forgetRemovedRow: (kind, id, organizationId) => {
    if (kind === 'manager') {
      markRowsRemoved(`managers:${organizationId}`, [id])
      forgetOrgCollectionDoc(MANAGERS_KEY, organizationId, id)
      set({
        managers: get().managers.filter((row) => row.id !== id),
        allManagerRows: get().allManagerRows.filter((row) => row.id !== id),
      })
    } else {
      markRowsRemoved(`operatives:${organizationId}`, [id])
      forgetOrgCollectionDoc(OPERATIVES_KEY, organizationId, id)
      set({ operatives: get().operatives.filter((row) => row.id !== id) })
    }
  },

  cleanupLegacyPlaceholderManagers: async (organizationId) => {
    const snapshot = await getDocs(collection(db, 'organizations', organizationId, 'managers'))
    const placeholderIds = snapshot.docs
      .map((entry) => {
        const data = entry.data()
        const manager = {
          id: entry.id,
          firstName: String(data.firstName || ''),
          lastName: String(data.lastName || ''),
          email: String(data.email || ''),
        } as Manager
        return isPlaceholderManager(manager) ? entry.id : null
      })
      .filter((id): id is string => Boolean(id))

    for (const id of placeholderIds) {
      await deleteDoc(doc(db, 'organizations', organizationId, 'managers', id))
    }
    markRowsRemoved(`managers:${organizationId}`, placeholderIds)
    for (const placeholderId of placeholderIds) forgetOrgCollectionDoc(MANAGERS_KEY, organizationId, placeholderId)

    await get().loadManagers(organizationId)
    return placeholderIds.length
  },
}))




