'use client'

import { create } from 'zustand'
import {
  arrayUnion,
  doc,
  FieldPath,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { healthSafetyDocPath } from '@/lib/healthSafety/healthSafetyPaths'
import { parseHealthSafetyPayload, mergeHealthSafetyPayload } from '@/lib/healthSafety/parseHealthSafety'
import {
  emptyHealthSafetyData,
  issueIn,
  NothingToSave,
  planHealthSafetySave,
  remindedRows,
  statusAfterSigning,
  untilSaved,
  withAddedPeople,
  withRamsSentForSignatures,
  withUploadedTalk,
  type HealthSafetyChange,
} from '@/lib/healthSafety/healthSafetySave'
import type { HSProjectSafetyData, HSToolboxTalk, User } from '@/types'
import {
  dataWithIssuedTalk,
  toolboxTalkRoster,
  toolboxTalkSender,
  type ToolboxTalkAudience,
} from '@/lib/healthSafety/issueToolboxTalk'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { inboxActorUserId, saveInboxNotification } from '@/lib/firebase/notifyInbox'
import {
  healthSafetyDocumentId,
  healthSafetyDocumentIds,
  healthSafetySignatureWriteFields,
  ramsSignatureRequest,
  ramsSignatureRows,
  ramsSignatureWrite,
  toolboxTalkAddRecipientsRows,
  toolboxTalkIssueRows,
  toolboxTalkIssueWrite,
  toolboxTalkNotNotifiedText,
  toolboxTalkReminder,
  type HealthSafetySignatureWrite,
  type ToolboxIssueNotice,
} from '@/lib/canonical'
import { firestoreUpdateFields } from '@/lib/firebase/partialWrite'
import { rulebookRoster } from '@/lib/staff/rulebookPeople'
import { keyedSingleFlight } from '@/lib/healthSafety/singleFlight'

function hsDocRef(organizationId: string, projectId: string, isSmallWorks: boolean) {
  const { segments } = healthSafetyDocPath(organizationId, projectId, isSmallWorks)
  return doc(db, ...(segments as [string, string, string, string, string, string]))
}

/** The settings copy iOS reads: `healthSafetyDocumentId` (job id upper-cased, rulebook 1.8.0). */
function legacyHsDocRef(organizationId: string, projectId: string, isSmallWorks: boolean) {
  return doc(db, 'organizations', organizationId, 'settings', healthSafetyDocumentId(projectId, isSmallWorks))
}

/** Every document that may hold the job's data: the two copies a save writes, then a settings id older builds wrote. */
function hsReadRefs(organizationId: string, projectId: string, isSmallWorks: boolean) {
  const [, ...olderIds] = healthSafetyDocumentIds(projectId, isSmallWorks)
  return [
    hsDocRef(organizationId, projectId, isSmallWorks),
    legacyHsDocRef(organizationId, projectId, isSmallWorks),
    ...olderIds.map((id) => doc(db, 'organizations', organizationId, 'settings', id)),
  ] as const
}

function hsProjectKey(organizationId: string, projectId: string, isSmallWorks: boolean) {
  return `${organizationId}:${projectId}:${isSmallWorks ? 'sw' : 'p'}`
}

/** The live listeners for the job whose health & safety screen is open (rulebook 1.9.0 §1). */
let hsUnsubs: Unsubscribe[] = []
let hsListeningKey = ''

/** Per-signer field-path updates (`signatureRecords.{key}`) plus an arrayUnion of each row onto `signatures`. */
async function writeSignatures(ref: DocumentReference, writes: HealthSafetySignatureWrite[]): Promise<void> {
  if (writes.length === 0) return
  const snap = await getDoc(ref)
  if (!snap.exists()) {
    const records: Record<string, unknown> = {}
    for (const write of writes) records[write.fieldPath[1]] = write.value
    await setDoc(
      ref,
      { signatureRecords: records, signatures: arrayUnion(...writes.map((write) => write.arrayRow)), updatedAt: serverTimestamp() },
      { merge: true }
    )
    return
  }
  const pairs: unknown[] = []
  for (const write of writes) pairs.push(new FieldPath(...write.fieldPath), write.value)
  await updateDoc(
    ref,
    new FieldPath('signatures'),
    arrayUnion(...writes.map((write) => write.arrayRow)),
    new FieldPath('updatedAt'),
    serverTimestamp(),
    ...pairs
  )
}

const addRecipientsOnce = keyedSingleFlight<string | null>()

/**
 * A "Send for signatures" whose save gave no answer, by its press id: when it was first tried and who it was to add.
 * The same press tried again tells whoever of them did get on (rulebook §39, `earlierTry`).
 */
const unansweredRamsPresses = new Map<string, { nowMs: number; addedUserIds: string[] }>()

/**
 * `toolbox_talk_issued` rows (rulebook §13, from `toolboxTalkIssueRows`). One failed row does not stop the others; the
 * people it was for are counted in the sentence the page of that job shows (`toolboxTalkNotNotifiedText`).
 */
async function saveToolboxTalkNotices(
  [organizationId, ...job]: Parameters<typeof hsProjectKey>,
  notices: ToolboxIssueNotice[],
  what?: { scheduled?: boolean; rams?: boolean }
): Promise<void> {
  const failed = await Promise.all(
    notices.map((notice) =>
      saveInboxNotification({ organizationId, ...notice }).then(
        () => false,
        (error) => {
          console.warn('toolbox talk notice not saved', notice.userId, error)
          return true
        }
      )
    )
  )
  const notNotified = toolboxTalkNotNotifiedText(failed.filter(Boolean).length, what)
  // Not when the person has opened another job meanwhile.
  if (useHealthSafetyStore.getState().projectKey === hsProjectKey(organizationId, ...job)) useHealthSafetyStore.setState({ notNotified })
}

/** The job, roster and sender the rulebook's issuing rules take. */
function toolboxTalkContext(projectId: string, isSmallWorks: boolean, audience: ToolboxTalkAudience) {
  return {
    jobId: projectId,
    jobCollection: isSmallWorks ? ('smallWorks' as const) : ('projects' as const),
    siteName: audience.siteName,
    roster: toolboxTalkRoster(audience.users),
    nowMs: Date.now(),
  }
}

interface HealthSafetyState {
  data: HSProjectSafetyData | null
  projectKey: string | null
  loading: boolean
  error: string | null
  /** The last send was saved, but these people could not be told ('' = everybody was). */
  notNotified: string
  load: (organizationId: string, projectId: string, isSmallWorks: boolean) => Promise<void>
  save: (
    organizationId: string,
    projectId: string,
    isSmallWorks: boolean,
    /** Made on the documents as stored when the save runs, never on the copy the page shows. */
    change: HealthSafetyChange
  ) => Promise<void>
  /** Stop listening (the screen closed). */
  stopListening: () => void
  /**
   * Issues or schedules a talk (rulebook `toolboxTalkIssueRows`). Resolves to why it was refused, or null once saved.
   * Send the same `issueId` again on a retry, so a save that partly worked is not issued twice.
   */
  issueToolboxTalk: (
    organizationId: string,
    projectId: string,
    isSmallWorks: boolean,
    talk: HSToolboxTalk | undefined,
    recipientUserIds: string[],
    audience: ToolboxTalkAudience,
    options: { issueId: string; includeIssuer: boolean; scheduled?: boolean; publishAtMs?: number | null }
  ) => Promise<string | null>
  signToolboxTalk: (
    organizationId: string,
    projectId: string,
    isSmallWorks: boolean,
    issueId: string,
    userId: string,
    signatureImageBase64: string,
    aliasUserIds?: string[]
  ) => Promise<void>
  addToolboxTalk: (
    organizationId: string,
    projectId: string,
    isSmallWorks: boolean,
    talk: Omit<Parameters<typeof withUploadedTalk>[0], 'id' | 'nowMs'> & { id?: string }
  ) => Promise<void>
  remindPending: (
    organizationId: string,
    projectId: string,
    isSmallWorks: boolean,
    issueId: string,
    talkTitle: string,
    /** Who sends the reminder (the signed-in user) and the organisation roster, for `toolboxTalkRecipients`. */
    audience?: { actor?: User | null; users?: ReadonlyArray<User> }
  ) => Promise<void>
  addRecipients: (
    organizationId: string,
    projectId: string,
    isSmallWorks: boolean,
    issueId: string,
    userIds: string[],
    /** Rulebook 1.111.0 §13: only the newly added people are told. */
    audience: ToolboxTalkAudience
  ) => Promise<string | null>
  /**
   * "Send for signatures" on a RAMS (rulebook §39, `ramsSignatureWrite`): its request, or more people on the
   * one it has, and a notice to each person newly asked.
   * Resolves to why nothing was sent, or null once saved. Send the same `issueId` again on a retry.
   */
  sendRamsForSignatures: (
    organizationId: string,
    projectId: string,
    isSmallWorks: boolean,
    ramsDocumentId: string,
    recipientUserIds: string[],
    audience: ToolboxTalkAudience,
    issueId: string
  ) => Promise<string | null>
}

export const useHealthSafetyStore = create<HealthSafetyState>((set, get) => ({
  data: null,
  projectKey: null,
  loading: false,
  error: null,
  notNotified: '',

  // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): the open job's health & safety documents are live. Every copy (the nested
  // web document and each settings id, `healthSafetyDocumentIds`) has a listener; the merged result is published on
  // each change, so an issue or signature from iOS appears without reopening the screen.
  load: async (organizationId, projectId, isSmallWorks) => {
    const projectKey = hsProjectKey(organizationId, projectId, isSmallWorks)
    const stale = get().projectKey !== projectKey
    // What was said about people who were not told is about the job it was sent on.
    if (stale) set({ notNotified: '' })
    if (stale || !get().data) set({ loading: true, error: null, data: stale ? null : get().data, projectKey })
    else set({ error: null })
    if (hsListeningKey === projectKey && hsUnsubs.length > 0) {
      set({ loading: false })
      return
    }
    for (const stop of hsUnsubs) stop()
    hsUnsubs = []
    hsListeningKey = projectKey
    const refs = hsReadRefs(organizationId, projectId, isSmallWorks)
    const latest: Array<HSProjectSafetyData | undefined> = refs.map(() => undefined)
    await new Promise<void>((resolve) => {
      let resolved = false
      const finish = () => {
        if (!resolved) {
          resolved = true
          resolve()
        }
      }
      const publish = () => {
        if (hsListeningKey !== projectKey || !liveResultStillCurrent(organizationId)) return
        if (latest.some((entry) => entry === undefined)) return
        const data = (latest as HSProjectSafetyData[]).reduce((merged, next) => mergeHealthSafetyPayload(merged, next))
        set({ data, projectKey, loading: false, error: null })
        finish()
      }
      refs.forEach((ref, index) => {
        hsUnsubs.push(
          onSnapshot(
            ref,
            (snap) => {
              latest[index] = snap.exists()
                ? parseHealthSafetyPayload(snap.data() as Record<string, unknown>, projectId)
                : emptyHealthSafetyData()
              publish()
            },
            (error) => {
              // A copy this account cannot read counts as empty; the others still publish.
              latest[index] = emptyHealthSafetyData()
              if (latest.every((entry) => entry !== undefined)) publish()
              else if (index === 0) set({ error: error.message })
              finish()
            }
          )
        )
      })
    })
    if (get().loading && hsListeningKey === projectKey) set({ loading: false })
  },

  stopListening: () => {
    for (const stop of hsUnsubs) stop()
    hsUnsubs = []
    hsListeningKey = ''
  },

  save: async (organizationId, projectId, isSmallWorks, change) => {
    const [own, settings, ...older] = hsReadRefs(organizationId, projectId, isSmallWorks)
    // Rulebook §1 (`healthSafetyDocumentWriteFields`, `keepStoredRows`): both copies are read and written in one
    // transaction, so a row a colleague saved meanwhile stays, and one they removed is not put back.
    let shown = get().data
    const data = await untilSaved(() =>
      runTransaction(db, async (transaction) => {
        shown = get().data
        const stored = async (ref: DocumentReference) => ((await transaction.get(ref)).data() as Record<string, unknown> | undefined) ?? null
        const [ownDoc, settingsDoc, ...olderDocs] = await Promise.all([stored(own), stored(settings), ...older.map(stored)])
        const plan = planHealthSafetySave([ownDoc, settingsDoc, ...olderDocs], projectId, change)
        const copies = [
          { ref: own, missing: !ownDoc, write: plan.writes[0] },
          { ref: settings, missing: !settingsDoc, write: plan.writes[1] },
        ].filter(({ write }) => Object.keys(write.set).length > 0 || write.remove.length > 0)
        if (copies.length === 0) throw new NothingToSave(plan.data)
        for (const { ref, missing, write } of copies) {
          const fields = { ...firestoreUpdateFields(write), updatedAt: serverTimestamp() }
          if (missing) transaction.set(ref, fields, { merge: true })
          else transaction.update(ref, fields)
        }
        return plan.data
      })
    )
    // Not when the listener has shown something newer meanwhile, or the person has opened another job.
    if (get().data === shown && get().projectKey === hsProjectKey(organizationId, projectId, isSmallWorks)) {
      set({ data: { ...data, updatedAt: new Date() } })
    }
  },

  issueToolboxTalk: async (organizationId, projectId, isSmallWorks, talk, recipientUserIds, audience, options) => {
    const input = {
      ...toolboxTalkContext(projectId, isSmallWorks, audience),
      issueId: options.issueId,
      talk,
      recipientUserIds,
      includeIssuer: options.includeIssuer,
      issuer: toolboxTalkSender(audience, inboxActorUserId()),
      scheduled: options.scheduled,
      publishAt: options.publishAtMs,
      timeZone: organizationZoneOr(),
    }
    const rows = toolboxTalkIssueRows(input)
    const { issue } = rows
    if (!issue) return rows.message
    let notices: ToolboxIssueNotice[] | null = null
    await get().save(organizationId, projectId, isSmallWorks, (copy, all) => {
      // Rulebook §39 (`toolboxTalkIssueWrite`): tried again after a save whose answer was lost, the talk is already
      // stored, so nothing is written and what colleagues did with it since stays. The first try says who is told:
      // somebody a colleague has added since was told by that colleague.
      const write = toolboxTalkIssueWrite({ ...input, stored: { ...all } })
      notices ??= write.notices
      if (write.action === 'none') return copy
      return dataWithIssuedTalk(copy, { ...toolboxTalkIssueRows({ ...input, storedTalks: copy.talks }), issue }, talk)
    })
    await saveToolboxTalkNotices([organizationId, projectId, isSmallWorks], notices ?? [], { scheduled: options.scheduled })
    return null
  },

  signToolboxTalk: async (organizationId, projectId, isSmallWorks, issueId, userId, signatureImageBase64, aliasUserIds) => {
    const current = get().data ?? emptyHealthSafetyData()
    const now = new Date()
    const ids = new Set([userId, ...(aliasUserIds || [])].filter(Boolean).map((id) => id.toLowerCase()))
    const own = current.signatures.filter((sig) => sig.issueId === issueId && ids.has(sig.userId.toLowerCase()))
    const signers = own.length > 0 ? own : [{ id: '', issueId, userId }]
    // Rulebook 1.8.0 (`healthSafetySignatureWriteFields`): each signature is its own map entry
    // (`signatureRecords.{issue}__{user}`, plus an arrayUnion onto `signatures` for older builds), so two people
    // signing at once never overwrite each other. The `signatures` array is never rewritten here.
    const writes = signers
      .map((sig) =>
        healthSafetySignatureWriteFields({
          issueId,
          userId: sig.userId,
          signatureId: sig.id,
          status: 'signed',
          readConfirmed: true,
          signatureImageBase64,
          signedAt: Timestamp.fromDate(now),
        })
      )
      .filter((write): write is NonNullable<typeof write> => write !== null)
    await Promise.all(
      [hsDocRef(organizationId, projectId, isSmallWorks), legacyHsDocRef(organizationId, projectId, isSmallWorks)].map(
        (ref) => writeSignatures(ref, writes)
      )
    )
    // Read after the signature is stored, so the last two people to sign at once still complete the talk. The person has
    // signed also when this fails: the next save on the job puts the status right (`planHealthSafetySave`).
    await get()
      .save(organizationId, projectId, isSmallWorks, statusAfterSigning)
      .catch((error) => console.warn('toolbox talk status not saved', issueId, error))
  },

  addToolboxTalk: async (organizationId, projectId, isSmallWorks, talk) => {
    await get().save(organizationId, projectId, isSmallWorks, withUploadedTalk({ ...talk, id: talk.id || newUuid(), nowMs: Date.now() }))
  },

  remindPending: async (organizationId, projectId, isSmallWorks, issueId, talkTitle, audience) => {
    const now = new Date()
    const users = audience?.users ?? []
    // Rulebook §1 / §13 (P472, `toolboxTalkReminder`): who is asked again, the stamp on their rows and one notice each,
    // never the sender. Web keeps its own words until both apps use one text (owner question, 23 Dec). Web stamps the
    // `signatures` list only (`save`), never a signer's own `signatureRecords` entry, so a signature made meanwhile that has one stays.
    const reminderFor = (data: HSProjectSafetyData) =>
      toolboxTalkReminder({
        issue: { id: issueId, publishAtMs: issueIn(data, issueId)?.publishAt?.getTime() ?? null },
        signatures: data.signatures,
        talkTitle,
        sender: audience?.actor ? toolboxTalkSender({ actor: audience.actor, users: [...users] }, null) : inboxActorUserId() || null,
        roster: rulebookRoster(users),
        jobId: projectId,
        jobCollection: isSmallWorks ? 'smallWorks' : 'projects',
        nowMs: now.getTime(),
        words: 'web',
      })
    let notices: ReturnType<typeof toolboxTalkReminder>['notices'] = []
    await get().save(organizationId, projectId, isSmallWorks, (copy, all) => {
      const reminder = reminderFor(all)
      notices = reminder.notices
      return remindedRows(copy, new Set(reminder.fieldWrites.map((write) => write.fieldPath[1])), now)
    })
    await Promise.all(
      notices.map((notice) =>
        saveInboxNotification({ organizationId, ...notice, relatedId: notice.relatedId ?? projectId })
      )
    )
  },

  addRecipients: async (organizationId, projectId, isSmallWorks, issueId, userIds, audience) => {
    // A second call for the same issue while the first is saving joins it (double click), so the added people
    // get one notice each.
    return addRecipientsOnce(`${organizationId}:${issueId}`, async () => {
      const context = toolboxTalkContext(projectId, isSmallWorks, audience)
      const rowsFor = (data: HSProjectSafetyData) =>
        toolboxTalkAddRecipientsRows({
          ...context,
          issue: issueIn(data, issueId),
          signatures: data.signatures,
          addedUserIds: userIds,
          sender: toolboxTalkSender(audience, inboxActorUserId()),
          talkTitle: audience.talkTitle,
        })
      const shown = rowsFor(get().data ?? emptyHealthSafetyData())
      if (shown.addedUserIds.length === 0) return shown.message
      const change = withAddedPeople(issueId, rowsFor)
      let saved: typeof shown | null = null
      await get().save(organizationId, projectId, isSmallWorks, (copy, all) => {
        const rows = rowsFor(all)
        // Tried again after a save whose answer was lost, nobody is left to add: those people are still told. Not when
        // the talk is gone by now: then nothing is sent, and the person is told why.
        if (!saved || rows.addedUserIds.length > 0 || rows.refusal) saved = rows
        return change(copy, all)
      })
      const { message, notices } = saved ?? shown
      const rams = Boolean(issueIn(get().data ?? emptyHealthSafetyData(), issueId)?.ramsDocumentId)
      await saveToolboxTalkNotices([organizationId, projectId, isSmallWorks], notices, { rams })
      return message
    })
  },

  sendRamsForSignatures: async (organizationId, projectId, isSmallWorks, ramsDocumentId, recipientUserIds, audience, issueId) =>
    // As `addRecipients`: a second press while the first is saving joins it.
    addRecipientsOnce(`${organizationId}:${ramsDocumentId}`, async () => {
      const press = {
        ...toolboxTalkContext(projectId, isSmallWorks, audience),
        issueId,
        ramsDocument: { id: ramsDocumentId },
        recipientUserIds,
        sender: toolboxTalkSender(audience, inboxActorUserId()),
      }
      const earlierTry = unansweredRamsPresses.get(issueId) ?? null
      const first = ramsSignatureRows(press)
      if (first.refusal) return first.message
      const change = withRamsSentForSignatures(ramsDocumentId, first, (data) =>
        toolboxTalkAddRecipientsRows({
          ...press,
          issue: ramsSignatureRequest(data.issues, ramsDocumentId),
          signatures: data.signatures,
          addedUserIds: recipientUserIds,
        })
      )
      // Rulebook §39 (`ramsSignatureWrite`): whether it is refused, and one notice for each person newly asked. Tried
      // again after a save whose answer was lost, nobody is left to ask: the people of the first try are still told.
      let told: ReturnType<typeof ramsSignatureWrite> | null = null
      const asked = new Set(earlierTry?.addedUserIds)
      try {
        await get().save(organizationId, projectId, isSmallWorks, (copy, all) => {
          const write = ramsSignatureWrite({ ...press, earlierTry, stored: { ...all } })
          if (!told || write.action !== 'none') told = write
          for (const id of write.addedUserIds ?? []) asked.add(id)
          return change(copy, all)
        })
      } catch (error) {
        if (asked.size > 0) unansweredRamsPresses.set(issueId, { nowMs: earlierTry?.nowMs ?? press.nowMs, addedUserIds: [...asked] })
        throw error
      }
      unansweredRamsPresses.delete(issueId)
      const { message, notices } = told ?? { message: null, notices: [] }
      await saveToolboxTalkNotices([organizationId, projectId, isSmallWorks], notices, { rams: true })
      return message
    }),
}))
