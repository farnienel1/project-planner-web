'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { create } from 'zustand'
import {
  arrayUnion,
  deleteField,
  doc,
  FieldPath,
  getDoc,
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
import {
  emptyHealthSafetyData,
  healthSafetyAsStored,
  issueIn,
  MOVED_TO_PHONES_COPY,
  NothingToSave,
  OTHERS_WRITING,
  pageFullError,
  planHealthSafetySave,
  planTakeBack,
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
import { listenToDocument } from '@/lib/firebase/firstAnswer'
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
  TOOLBOX_TAKE_BACK_COPY,
  type HealthSafetySignatureWrite,
  type ToolboxIssueNotice,
} from '@/lib/canonical'
import { firestoreUpdateFields } from '@/lib/firebase/partialWrite'
import { rulebookRoster } from '@/lib/staff/rulebookPeople'
import { keyedSingleFlight } from '@/lib/healthSafety/singleFlight'

/** The website's second copy, no longer written: read until everything only it holds is moved to the phones' copy. */
function hsDocRef(organizationId: string, projectId: string, isSmallWorks: boolean) {
  const { segments } = healthSafetyDocPath(organizationId, projectId, isSmallWorks)
  return doc(db, ...(segments as [string, string, string, string, string, string]))
}

/** The one copy, as on the phones: `healthSafetyDocumentId` (job id upper-cased, rulebook 1.8.0). */
function phonesHsDocRef(organizationId: string, projectId: string, isSmallWorks: boolean) {
  return doc(db, 'organizations', organizationId, 'settings', healthSafetyDocumentId(projectId, isSmallWorks))
}

/** Every document that may hold the job's data: the second copy, the phones' copy, then a settings id older builds wrote. */
function hsReadRefs(organizationId: string, projectId: string, isSmallWorks: boolean) {
  const [, ...olderIds] = healthSafetyDocumentIds(projectId, isSmallWorks)
  return [
    hsDocRef(organizationId, projectId, isSmallWorks),
    phonesHsDocRef(organizationId, projectId, isSmallWorks),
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
  /**
   * Takes a talk back, or (`userId`) one person off a scheduled one (rulebook §39 `toolboxTalkTakeBackRefusal`).
   * Resolves to why it stays, or null once it is gone. Without a connection it fails: it is never made later.
   */
  takeBackToolboxTalk: (
    organizationId: string,
    projectId: string,
    isSmallWorks: boolean,
    issueId: string,
    userId?: string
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

  // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): the open job's health & safety documents are live, so an issue or signature
  // from iOS appears without reopening the screen. What is shown is `healthSafetyAsStored`: the phones' copy, and until
  // it is moved, what only the website's second copy holds.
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
    const latest: Array<Record<string, unknown> | null | undefined> = refs.map(() => undefined)
    let moving = false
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
        const [second, phones, ...older] = latest as Array<Record<string, unknown> | null>
        set({ data: healthSafetyAsStored([second, phones, ...older], projectId), projectKey, loading: false, error: null })
        finish()
        // Moved over once per job, with no word to the person: what is shown does not change. When it cannot be written
        // now, the next save on the job or the next opening does it.
        if (second && second[MOVED_TO_PHONES_COPY] !== true && !moving) {
          moving = true
          void get()
            .save(organizationId, projectId, isSmallWorks, (data) => data)
            .catch((error) => console.warn('health and safety not moved to the phones\' copy', projectId, error))
        }
      }
      refs.forEach((ref, index) => {
        hsUnsubs.push(
          listenToDocument(
            ref,
            (snap) => {
              latest[index] = snap.exists() ? (snap.data() as Record<string, unknown>) : null
              publish()
            },
            (error) => {
              if (hsListeningKey === projectKey) {
                if (index === 0) {
                  // The website's old copy counts as empty when it cannot be read; the phones' copy still publishes.
                  latest[0] = null
                  publish()
                } else {
                  // Without the phones' copy nothing can be said about the job: what was shown stays, never an empty
                  // page, and the error is shown. It listens no more, so opening the job again reads it again.
                  get().stopListening()
                  set({ error: plainErrorMessage(error, 'Could not load health & safety'), loading: false })
                }
              }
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
    const [second, phones, ...older] = hsReadRefs(organizationId, projectId, isSmallWorks)
    // Rulebook §1 (`healthSafetyDocumentWriteFields`, `keepStoredRows`): read and written in one transaction, so a row a
    // colleague saved meanwhile stays, and one they removed is not put back.
    let shown = get().data
    let moved = false
    const saveNow = (move: boolean) =>
      untilSaved(() =>
        runTransaction(db, async (transaction) => {
          shown = get().data
          const stored = async (ref: DocumentReference) => ((await transaction.get(ref)).data() as Record<string, unknown> | undefined) ?? null
          const [secondDoc, phonesDoc, ...olderDocs] = await Promise.all([stored(second), stored(phones), ...older.map(stored)])
          const plan = planHealthSafetySave([secondDoc, phonesDoc, ...olderDocs], projectId, change, move)
          moved = plan.moved
          const changes = Object.keys(plan.write.set).length > 0 || plan.write.remove.length > 0
          if (!changes && !plan.moved) throw new NothingToSave(plan.data)
          if (changes) {
            const fields = { ...firestoreUpdateFields(plan.write), updatedAt: serverTimestamp() }
            if (phonesDoc) transaction.update(phones, fields)
            else transaction.set(phones, fields, { merge: true })
          }
          if (plan.moved) transaction.update(second, { [MOVED_TO_PHONES_COPY]: true })
          return plan.data
        })
      )
    // Firestore refuses a document over 1 MiB ("invalid-argument"). No room for the move never stops what the person did.
    const data = await saveNow(true)
      .catch((error) => {
        if (!moved || (error as { code?: unknown } | null)?.code !== 'invalid-argument') throw error
        return saveNow(false)
      })
      .catch((error) => {
        throw pageFullError(error)
      })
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
    await get().save(organizationId, projectId, isSmallWorks, (stored) => {
      // Rulebook §39 (`toolboxTalkIssueWrite`): tried again after a save whose answer was lost, the talk is already
      // stored, so nothing is written and what colleagues did with it since stays. The first try says who is told:
      // somebody a colleague has added since was told by that colleague.
      const write = toolboxTalkIssueWrite({ ...input, stored: { ...stored } })
      notices ??= write.notices
      if (write.action === 'none') return stored
      return dataWithIssuedTalk(stored, { ...toolboxTalkIssueRows({ ...input, storedTalks: stored.talks }), issue }, talk)
    })
    await saveToolboxTalkNotices([organizationId, projectId, isSmallWorks], notices ?? [], { scheduled: options.scheduled })
    return null
  },

  takeBackToolboxTalk: async (organizationId, projectId, isSmallWorks, issueId, userId) => {
    const refs = hsReadRefs(organizationId, projectId, isSmallWorks)
    let shown = get().data
    let refusal: string | null = null
    const data = await untilSaved(
      () =>
        runTransaction(db, async (transaction) => {
          shown = get().data
          const [second, phones, ...older] = await Promise.all(
            refs.map(async (ref) => ((await transaction.get(ref)).data() as Record<string, unknown> | undefined) ?? null)
          )
          const plan = planTakeBack([second, phones, ...older], projectId, { issueId, userId, nowMs: Date.now() })
          refusal = plan.refusal && TOOLBOX_TAKE_BACK_COPY[plan.refusal]
          if (plan.writes.every((write) => !write)) throw new NothingToSave(plan.data)
          plan.writes.forEach((write, index) => {
            if (!write) return
            transaction.update(
              refs[index],
              new FieldPath('updatedAt'),
              serverTimestamp(),
              ...Object.entries(write.set).flatMap(([field, value]) => [new FieldPath(field), value]),
              ...write.removeFieldPaths.flatMap((path) => [new FieldPath(...path), deleteField()])
            )
          })
          for (const path of new Set(plan.writes.flatMap((write) => write?.deletePaths ?? []))) {
            transaction.delete(doc(db, 'organizations', organizationId, ...path.split('/')))
          }
          return plan.data
        }),
      undefined,
      OTHERS_WRITING
    ).catch((error) => {
      throw (error as { code?: unknown } | null)?.code === 'unavailable' ? new Error(TOOLBOX_TAKE_BACK_COPY.notSaved) : error
    })
    if (get().data === shown && get().projectKey === hsProjectKey(organizationId, projectId, isSmallWorks)) {
      set({ data: { ...data, updatedAt: new Date() } })
    }
    return refusal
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
    await writeSignatures(phonesHsDocRef(organizationId, projectId, isSmallWorks), writes).catch((error) => {
      throw pageFullError(error)
    })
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
    await get().save(organizationId, projectId, isSmallWorks, (stored) => {
      const reminder = reminderFor(stored)
      notices = reminder.notices
      return remindedRows(stored, new Set(reminder.fieldWrites.map((write) => write.fieldPath[1])), now)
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
      await get().save(organizationId, projectId, isSmallWorks, (stored) => {
        const rows = rowsFor(stored)
        // Tried again after a save whose answer was lost, nobody is left to add: those people are still told. Not when
        // the talk is gone by now: then nothing is sent, and the person is told why.
        if (!saved || rows.addedUserIds.length > 0 || rows.refusal) saved = rows
        return change(stored)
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
        await get().save(organizationId, projectId, isSmallWorks, (stored) => {
          const write = ramsSignatureWrite({ ...press, earlierTry, stored: { ...stored } })
          if (!told || write.action !== 'none') told = write
          for (const id of write.addedUserIds ?? []) asked.add(id)
          return change(stored)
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
