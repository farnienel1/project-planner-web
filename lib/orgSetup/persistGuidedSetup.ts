import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type DocumentData,
} from 'firebase/firestore'
import type { GuidedSetupData } from '@/components/setup/GuidedOrgSetup'
import { derivedDocumentId, organizationTimeZone } from '@/lib/canonical'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { dateFromDayKeyInZone } from '@/lib/orgTime/zoneTime'
import { guidedSetupParts } from '@/lib/orgSetup/guidedSetupComplete'
import { buildProjectFirestorePayload } from '@/lib/firebase/projectPayload'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { seedStarterQualificationLibrary } from '@/lib/qualifications/starterLibrary'
import type { TeamOnboardingState } from '@/lib/orgSetup/teamOnboarding'
import { ensurePrimaryOrgMembership } from '@/lib/orgMembership/membershipService'
import type { Subcontractor, SubcontractorContact, Wholesaler, WholesalerContact } from '@/types'

export type PersistGuidedSetupInput = {
  organizationId: string
  organizationName: string
  /** Who saves it: the founder on the page after payment, or an admin who opens the dashboard later. */
  adminUserId: string
  /** The company's creator, who manages the first job. The one who saves it, when the company names nobody. */
  founderUserId?: string
  /** The company keeps where its "add your team" prompt is. */
  hasTeamOnboarding?: boolean
  guidedData: GuidedSetupData
  /** The company's own (`organizationTimeZone`): the first project's days are days there. */
  timeZone: string
}

export type PersistGuidedSetupResult = {
  teamOnboarding: TeamOnboardingState
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase()
}

/**
 * Adds one part of the answers, once. Two tabs, or a try after one that stopped halfway, give it the same id
 * (`derivedDocumentId`, a UUID like the apps' own), and a row that is there already is left as it is: also one with the
 * same name (or job number) that somebody has added by hand since. Answers the id of the row that is there now.
 */
async function addOnce(
  organizationId: string,
  collectionName: string,
  part: string,
  knownBy: 'name' | 'jobNumber',
  row: (id: string) => DocumentData
): Promise<string> {
  const db = getFirebaseDb()
  const id = derivedDocumentId(`${organizationId}|guidedSetup|${part}`)
  const data = row(id)
  const same = await getDocs(query(collection(db, 'organizations', organizationId, collectionName), where(knownBy, '==', data[knownBy])))
  if (same.docs.length > 0) return same.docs[0].id
  const ref = doc(db, 'organizations', organizationId, collectionName, id)
  await runTransaction(db, async (transaction) => {
    if (!(await transaction.get(ref)).exists()) transaction.set(ref, data)
  })
  return id
}

async function createClientRecord(
  organizationId: string,
  part: 'client' | 'projectClient',
  params: { name: string; email?: string; phone?: string }
): Promise<{ id: string; name: string; email?: string; phone?: string }> {
  const name = params.name.trim()
  const id = await addOnce(organizationId, 'clients', part, 'name', () => ({
    name,
    email: params.email?.trim() || '',
    phone: params.phone?.trim() || '',
    contactPerson: '',
    address: '',
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  }))
  return {
    id,
    name,
    email: params.email?.trim() || undefined,
    phone: params.phone?.trim() || undefined,
  }
}

function buildWholesalerFromGuided(
  id: string,
  guided: GuidedSetupData['wholesaler'],
  now: Date
): Wholesaler {
  const contactId = newUuid()
  const contacts: WholesalerContact[] = []
  if (guided.contactName.trim() && guided.contactEmail.trim()) {
    contacts.push({
      id: contactId,
      name: guided.contactName.trim(),
      email: guided.contactEmail.trim(),
      isPrimary: true,
      createdAt: now,
    })
  }
  return {
    id,
    name: guided.name.trim(),
    address: guided.address.trim() || undefined,
    trade: guided.trade.trim() || undefined,
    accountNumber: guided.accountNumber.trim() || undefined,
    primaryContactId: contacts[0]?.id,
    contacts,
    createdAt: now,
    updatedAt: now,
  }
}

function buildSubcontractorFromGuided(
  id: string,
  guided: GuidedSetupData['subcontractor'],
  now: Date
): Subcontractor {
  const contacts: SubcontractorContact[] = []
  if (guided.contactName.trim()) {
    contacts.push({
      id: newUuid(),
      name: guided.contactName.trim(),
      email: guided.contactEmail.trim() || '',
      contactNumber: guided.contactNumber.trim() || '',
      position: 'Installer',
      createdAt: now,
    })
  }
  return {
    id,
    name: guided.name.trim(),
    subcontractorType: guided.tradeType.trim(),
    website: guided.website.trim() || undefined,
    address: guided.address.trim() || undefined,
    contacts,
    createdAt: now,
    updatedAt: now,
  }
}

function wholesalerPayload(wholesaler: Wholesaler) {
  return {
    id: wholesaler.id,
    name: wholesaler.name.trim(),
    address: wholesaler.address?.trim() || null,
    trade: wholesaler.trade?.trim() || null,
    accountNumber: wholesaler.accountNumber?.trim() || null,
    primaryContactId: wholesaler.primaryContactId || null,
    contacts: wholesaler.contacts.map((contact) => ({
      id: contact.id,
      name: contact.name.trim(),
      email: contact.email.trim(),
      isPrimary: contact.isPrimary,
      phone: contact.phone?.trim() || null,
      createdAt: Timestamp.fromDate(contact.createdAt),
    })),
    createdAt: Timestamp.fromDate(wholesaler.createdAt),
    updatedAt: Timestamp.fromDate(wholesaler.updatedAt),
  }
}

function subcontractorPayload(subcontractor: Subcontractor) {
  return {
    id: subcontractor.id,
    name: subcontractor.name.trim(),
    subcontractorType: subcontractor.subcontractorType.trim(),
    website: subcontractor.website?.trim() || null,
    address: subcontractor.address?.trim() || null,
    contacts: subcontractor.contacts.map((contact) => ({
      id: contact.id,
      name: contact.name.trim(),
      email: contact.email.trim(),
      contactNumber: contact.contactNumber.trim(),
      position: contact.position,
      createdAt: Timestamp.fromDate(contact.createdAt),
    })),
    createdAt: Timestamp.fromDate(subcontractor.createdAt),
    updatedAt: Timestamp.fromDate(subcontractor.updatedAt),
  }
}

/** The first project with its client, and the client of the next step where that is another one. */
async function createFirstProject({ organizationId, guidedData, timeZone }: PersistGuidedSetupInput, founderUserId: string, now: Date) {
  const project = guidedData.project
  const projectClientName = project.clientName.trim() || guidedData.client.name.trim()
  const clientStepName = guidedData.client.name.trim()

  let projectClient: { id: string; name: string; email?: string; phone?: string }

  const namesDiffer =
    clientStepName &&
    projectClientName &&
    normalizeName(clientStepName) !== normalizeName(projectClientName)

  if (namesDiffer) {
    const fromProject = await createClientRecord(organizationId, 'projectClient', {
      name: projectClientName,
    })
    await createClientRecord(organizationId, 'client', {
      name: clientStepName,
      email: guidedData.client.email,
      phone: guidedData.client.phone,
    })
    projectClient = fromProject
  } else {
    const resolvedName = clientStepName || projectClientName
    projectClient = await createClientRecord(organizationId, 'client', {
      name: resolvedName,
      email: guidedData.client.email,
      phone: guidedData.client.phone,
    })
  }

  const clientForProject = {
    id: projectClient.id,
    name: projectClient.name,
    email: projectClient.email,
    phone: projectClient.phone,
    organizationId,
    createdAt: now,
    updatedAt: now,
  }
  const collectionName = project.jobType === 'Small Works' ? 'smallWorks' : 'projects'
  await addOnce(organizationId, collectionName, 'project', 'jobNumber', (projectId) => {
    const payload = buildProjectFirestorePayload({
      id: projectId,
      organizationId,
      jobNumber: project.jobNumber,
      siteName: project.siteName,
      addressLine1: '',
      townCity: '',
      postcode: '',
      client: clientForProject,
      startDate: dateFromDayKeyInZone(project.startDate, timeZone),
      endDate: dateFromDayKeyInZone(project.endDate, timeZone),
      jobType: project.jobType || 'CAT A',
      isLive: true,
      // Rulebook 1.31.0 (`jobManagerRequiredError`): a new job needs a manager — the founder manages the first job.
      managerId: founderUserId,
      managerIds: [founderUserId],
      managerUserIds: [founderUserId],
    })
    // A create never stores a null field (the builder's nulls are removals for an edit).
    for (const [key, value] of Object.entries(payload)) if (value === null) delete payload[key]
    return payload
  })
}

export async function persistGuidedSetup(
  input: PersistGuidedSetupInput
): Promise<PersistGuidedSetupResult> {
  const db = getFirebaseDb()
  const { organizationId, adminUserId, guidedData } = input
  const founderUserId = input.founderUserId || adminUserId
  const now = new Date()
  const teamOnboarding: TeamOnboardingState = {
    status: 'pending_add_users',
    addUsersGuideShown: false,
  }

  const parts = guidedSetupParts(guidedData)
  if (!Object.values(parts).some(Boolean)) {
    await updateDoc(doc(db, 'organizations', organizationId), {
      ...(input.hasTeamOnboarding ? {} : { teamOnboarding }),
      updatedAt: Timestamp.now(),
    })
    if (founderUserId === adminUserId) await ensurePrimaryOrgMembership(adminUserId, organizationId, 'admin', { isSuperAdmin: true })
    return { teamOnboarding }
  }

  if (parts.project) await createFirstProject(input, founderUserId, now)
  else if (parts.client) {
    await createClientRecord(organizationId, 'client', {
      name: guidedData.client.name,
      email: guidedData.client.email,
      phone: guidedData.client.phone,
    })
  }

  try {
    await seedStarterQualificationLibrary({ organizationId })
  } catch {
    // Library seed must not block guided setup. Load-on-org-tab still merges missing codes.
  }

  if (guidedData.qualification.name.trim()) {
    await addOnce(organizationId, 'qualifications', 'qualification', 'name', () => ({
      name: guidedData.qualification.name.trim(),
      hasEndDate: false,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    }))
  }

  const settingsRef = doc(db, 'organizations', organizationId, 'settings', 'jobTypes')
  const existing = await getDoc(settingsRef)
  const current = existing.exists()
    ? (existing.data().jobTypes as string[] | undefined) ?? []
    : []
  const jobTypeNames = new Set(current)
  const customJobType = guidedData.jobType.name.trim()
  if (customJobType) jobTypeNames.add(customJobType)
  if (parts.project && guidedData.project.jobType.trim()) jobTypeNames.add(guidedData.project.jobType.trim())
  if (jobTypeNames.size > current.length) {
    await setDoc(
      settingsRef,
      { jobTypes: Array.from(jobTypeNames), updatedAt: Timestamp.now() },
      { merge: true }
    )
  }

  if (parts.wholesaler) {
    await addOnce(organizationId, 'wholesalers', 'wholesaler', 'name', (id) => wholesalerPayload(buildWholesalerFromGuided(id, guidedData.wholesaler, now)))
  }
  if (parts.subcontractor) {
    await addOnce(organizationId, 'subcontractors', 'subcontractor', 'name', (id) =>
      subcontractorPayload(buildSubcontractorFromGuided(id, guidedData.subcontractor, now))
    )
  }

  await updateDoc(doc(db, 'organizations', organizationId), {
    ...(input.hasTeamOnboarding ? {} : { teamOnboarding }),
    guidedSetupPersistedAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  })

  if (founderUserId === adminUserId) await ensurePrimaryOrgMembership(adminUserId, organizationId, 'admin', { isSuperAdmin: true })

  return { teamOnboarding }
}

export async function saveGuidedSetupDraft(
  organizationId: string,
  guidedData: GuidedSetupData
): Promise<void> {
  const db = getFirebaseDb()
  await updateDoc(doc(db, 'organizations', organizationId), {
    guidedSetupDraft: guidedData,
    updatedAt: Timestamp.now(),
  })
}

/**
 * Makes what was typed at sign-up, once per company: on the page after payment, and when an admin opens the dashboard
 * while it is still waiting (`installUnfinishedGuidedSetup`). `typedInThisTab` is what the founder's tab still holds of
 * this company's set-up. It is what they typed last: the company's own copy is missing or older when it could not be
 * saved before the payment page opened. It is stored first, so the dashboard can finish a save that stops here.
 */
export async function persistGuidedSetupDraftIfNeeded(
  organizationId: string,
  adminUserId: string,
  typedInThisTab?: GuidedSetupData
): Promise<PersistGuidedSetupResult | null> {
  const db = getFirebaseDb()
  const orgSnap = await getDoc(doc(db, 'organizations', organizationId))
  if (!orgSnap.exists()) return null

  const data = orgSnap.data()
  if (data.guidedSetupPersistedAt) return null

  if (typedInThisTab) await saveGuidedSetupDraft(organizationId, typedInThisTab)
  const draft = typedInThisTab ?? (data.guidedSetupDraft as GuidedSetupData | undefined)
  if (!draft) return null

  const result = await persistGuidedSetup({
    organizationId,
    organizationName: String(data.name || 'Your organisation'),
    adminUserId,
    founderUserId: typeof data.creatorUserId === 'string' ? data.creatorUserId : '',
    hasTeamOnboarding: Boolean(data.teamOnboarding),
    guidedData: draft,
    timeZone: organizationTimeZone(typeof data.countryCode === 'string' ? data.countryCode : null),
  })
  await updateDoc(doc(db, 'organizations', organizationId), {
    guidedSetupDraft: null,
    updatedAt: Timestamp.now(),
  })
  return result
}
