/**
 * Issuing a toolbox talk (rulebook §39, 1.162.0, Android P470; moved from web): who can
 * be sent one, the time a scheduled talk goes live, what the health & safety document gets when a talk is issued or sent
 * to more people, and the notices. Signing, reminders and progress stay in `toolboxTalkSigning.ts`.
 *
 * Every instant goes in as epoch milliseconds or an ISO text, and comes out as epoch milliseconds.
 */
import { addDaysInZone, dateFromDayKeyInZone, dayKeyInZone, wallTimeInZone } from '../orgTime/zoneTime'
import { notificationDocumentId } from './bookingLeaveNotices'
import { bookingPersonResolver, type BookingPersonInput } from './bookingPerson'
import { organizationWeekDayKeys, zoneOrLondon } from './dayKeys'
import { englishDayKeyText, englishInstantStampText } from './englishText'
import { isSiteLocationType } from './homeOverview'
import { rosterPersonGroups } from './lineManagers'
import { EDIT_OF_MISSING_DOCUMENT_MESSAGE } from './liveSources'
import {
  NOTICE_PERSON_UNKNOWN_NAME,
  noticePersonName,
  toolboxTalkAddedRecipients,
  toolboxTalkRecipients,
  type NotificationPerson,
} from './notificationRecipients'
import { effectivePermissions } from './permissionLevels'
import { documentInstantMs } from './peopleDocuments'
import { personIdSet } from './personIds'
import {
  healthSafetyDocumentWriteFields,
  healthSafetySignatureKey,
  normalizeHSIssueStatus,
  notificationRelatedIdFor,
} from './recordsDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { staffTradeLabel } from './staffTrade'
import { storedInstantPaths } from './storedInstants'
import { personSignatureName } from './timesheetNotices'
import { displayTalkTitle, toolboxIssueTitle } from './toolboxTalkSigning'
import { talkMatchesId, type ToolboxLibraryTalk } from './toolboxTalkLibrary'
import { isBookablePerson, isGhostUser } from './userRosterSegment'
import { bookingOccupiesDay } from './warningRows'
import { builderWritesMetadata } from './writeRules'

export const TOOLBOX_ISSUE_COPY = {
  issueTitle: 'Issue toolbox talk',
  scheduleTitle: 'Schedule toolbox talk',
  issueNow: 'Issue now',
  scheduleTalk: 'Schedule talk',
  /** The Schedule button while the chosen time has already passed: the talk is issued straight away, never refused. */
  issueNowPast: 'Issue now (time is in the past)',
  addTitle: 'Send to further operatives',
  addHeading: 'People who have not received this talk yet',
  addRecipients: 'Add recipients',
  signAsIssuer: 'Sign as issuer',
  searchPeople: 'Search people or trade',
  noPeople: 'No people match this search.',
  selectAll: 'Select all',
  clearGroup: 'Clear',
  // What a repeated Issue came to (1.166.0, `toolboxTalkIssueWrite` action `none`). PROPOSED WORDS, waiting for the owner:
  // neither the website nor the iPhone has any, so these are the ones the Android app already shows.
  alreadySent: 'This talk had already been sent, so it was not sent again. The page shows who has it.',
  alreadySentAdded: 'This talk had already been sent. The people you picked since then now have it too.',
  alreadyScheduled: 'This talk had already been scheduled, so it was not saved again. The page shows who will get it.',
  alreadyScheduledAdded: 'This talk had already been scheduled. The people you picked since then will get it too.',
  nobodyNew: 'Everyone you picked already has this talk, so nothing was sent.',
  otherTalkSent: 'The talk you picked first was saved. The one picked now was not sent. Press the button again to send it too.',
  notConfirmed:
    'We could not confirm that the talk was saved. Check your connection, then press the button again. It will not be sent to anybody twice.',
} as const

/**
 * The talk is saved, but the notice of `count` people could not be written ('' for none); `rams`: a RAMS sent for
 * signatures or to more people (1.191.0). PROPOSED WORDS, waiting for the
 * owner, as the ones in `TOOLBOX_ISSUE_COPY`.
 */
export function toolboxTalkNotNotifiedText(count: number, options?: { scheduled?: boolean; rams?: boolean } | null): string {
  if (!(count > 0)) return ''
  const people = `${count} ${count === 1 ? 'person' : 'people'}`
  if (options?.rams) return `The RAMS is saved, but ${people} could not be notified. They will still see it to sign in the app.`
  return options?.scheduled
    ? `The talk is scheduled, but ${people} could not be notified. They will see it to sign in the app once it goes out.`
    : `The talk is saved, but ${people} could not be notified. They will still see it to sign in the app.`
}

/** Why a talk is not issued, in the words to show. A time in the past is not one of them (`issueNowPast`). */
export const TOOLBOX_ISSUE_REFUSALS = {
  noTalk: 'Choose a toolbox talk.',
  noRecipients: 'Select at least one recipient.',
  noPublishTime: 'Choose the date and time this talk goes live.',
  missingIssue: EDIT_OF_MISSING_DOCUMENT_MESSAGE,
} as const

export type ToolboxIssueRefusal = keyof typeof TOOLBOX_ISSUE_REFUSALS

/** The chip that lists only the people booked on the job (the phones). */
export const TOOLBOX_LIVE_CHIP = 'Live'

const TOOLBOX_GENERAL_TRADE = 'General'
const TOOLBOX_ALL_CHIP = 'All'

const text = (value: unknown): string => (value == null ? '' : String(value).trim())
const idKey = (value: unknown): string => normalizeDocumentId(value)

// MARK: - Who can be sent a talk

type RecipientUser = {
  id: string
  email?: string | null
  firstName?: string | null
  surname?: string | null
  tradeTypePreset?: string | null
  tradeTypeCustom?: string | null
  role?: unknown
}

/** The trade a person is listed under when choosing who gets a talk; no trade is "General". */
export function toolboxRecipientTrade(
  user: { tradeTypePreset?: string | null; tradeTypeCustom?: string | null } | null | undefined
): string {
  const trade = staffTradeLabel(user?.tradeTypePreset, user?.tradeTypeCustom)
  return trade === '—' ? TOOLBOX_GENERAL_TRADE : trade
}

/**
 * Whether a person can be sent a toolbox talk: a current person who has finished sign-up, with a login to sign it (never
 * a ghost operative, §11), who is an operative, a manager or an admin.
 */
export function toolboxTalkRecipientEligible(user: unknown): boolean {
  if (!user || typeof user !== 'object') return false
  if (!isBookablePerson(user as never) || isGhostUser(user as never)) return false
  const flags = effectivePermissions(user)
  const role = (user as RecipientUser).role
  return Boolean(flags.operativeMode || flags.operatives || flags.manager || role === 'operative' || role === 'manager')
}

export type ToolboxRecipientChoice = { userId: string; name: string; email: string; trade: string; live: boolean }

export type ToolboxRecipientChoicesInput = {
  /** Every users document of the organisation, anchored people included (never one per email). */
  users: ReadonlyArray<object>
  operatives?: BookingPersonInput['operatives'] | null
  managers?: BookingPersonInput['managers'] | null
  /** With `jobId`: this job's labour and manager site bookings, for `live`. */
  jobId?: string | null
  bookings?: ReadonlyArray<object> | null
  managerSiteBookings?: ReadonlyArray<object> | null
  /** Sending to further people: the ids the talk already went to. Those people are left out under any of their ids. */
  alreadySentUserIds?: ReadonlyArray<string> | null
  search?: string | null
  /** A trade chip: "All", a trade, or `TOOLBOX_LIVE_CHIP`. */
  trade?: string | null
}

export type ToolboxRecipientChoices = {
  /** "All", "General" when somebody has no trade, then the other trades A to Z. */
  trades: string[]
  /** The people the search and chip leave, by trade: trades A to Z with "General" last, names A to Z. */
  groups: { trade: string; people: ToolboxRecipientChoice[] }[]
  eligibleUserIds: string[]
  /** The people booked on the job, on any day, as labour or on the manager schedule. */
  liveUserIds: string[]
  emptyText: string
}

/** People who can be chosen for a talk: one entry per person, whichever of their records is found. */
export function toolboxTalkRecipientChoices(input: ToolboxRecipientChoicesInput): ToolboxRecipientChoices {
  const users = (input.users || []).filter((user) => idKey((user as RecipientUser)?.id)) as RecipientUser[]
  const sent = new Set((input.alreadySentUserIds || []).map(idKey).filter(Boolean))
  const liveKeys = liveOnJobKeys(input, users)
  const people: ToolboxRecipientChoice[] = []
  for (const group of rosterPersonGroups(users as never)) {
    if ([...group.keys].some((key) => sent.has(key))) continue
    const primary = group.primary as unknown as RecipientUser
    const chosen = [primary, ...(group.rows as unknown as RecipientUser[])].find(toolboxTalkRecipientEligible)
    if (!chosen) continue
    people.push({
      userId: chosen.id,
      name: personSignatureName(chosen as never),
      email: text(chosen.email),
      trade: toolboxRecipientTrade(chosen),
      live: [...group.keys].some((key) => liveKeys.has(key)),
    })
  }
  const query = text(input.search).toLowerCase()
  const chip = text(input.trade)
  const visible = people.filter((person) => {
    if (chip === TOOLBOX_LIVE_CHIP) {
      if (!person.live) return false
    } else if (chip && chip !== TOOLBOX_ALL_CHIP && person.trade !== chip) return false
    if (!query) return true
    return [person.name, person.email, person.trade].some((value) => value.toLowerCase().includes(query))
  })
  return {
    trades: recipientTradeChips(people),
    groups: recipientGroups(visible),
    eligibleUserIds: people.map((person) => person.userId),
    liveUserIds: people.filter((person) => person.live).map((person) => person.userId),
    emptyText: TOOLBOX_ISSUE_COPY.noPeople,
  }
}

/** The line under the list: the prompt while nobody is chosen, then "3 selected". */
export function toolboxRecipientsSelectedText(count: number): string {
  return count > 0 ? `${count} selected` : TOOLBOX_ISSUE_REFUSALS.noRecipients
}

function liveOnJobKeys(input: ToolboxRecipientChoicesInput, users: RecipientUser[]): Set<string> {
  const job = idKey(input.jobId)
  const live = new Set<string>()
  if (!job) return live
  const resolve = bookingPersonResolver({
    accounts: users as never,
    operatives: input.operatives ?? [],
    managers: input.managers ?? [],
  } as BookingPersonInput)
  const add = (id: unknown) => {
    if (!idKey(id)) return
    live.add(idKey(id))
    const account = resolve(id).accountId
    if (account) live.add(idKey(account))
  }
  for (const row of rowsOf(input.bookings)) {
    if (idKey(row.projectId) !== job) continue
    // A booking stored with no status occupies the day (§5), as the manager site bookings below.
    if (text(row.status) && !bookingOccupiesDay(row.status as never)) continue
    add(idKey(row.personId) ? row.personId : row.operativeId)
  }
  for (const row of rowsOf(input.managerSiteBookings)) {
    if (idKey(row.locationId) !== job || !isSiteLocationType(row.locationType as never)) continue
    // Manager site bookings are stored with no status, which occupies the day (§8).
    if (!text(row.status) || bookingOccupiesDay(row.status as never)) add(row.userId)
  }
  return live
}

function recipientTradeChips(people: ReadonlyArray<ToolboxRecipientChoice>): string[] {
  const trades = new Set(people.map((person) => person.trade))
  const rest = [...trades]
    .filter((trade) => trade !== TOOLBOX_GENERAL_TRADE)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  return [TOOLBOX_ALL_CHIP, ...(trades.has(TOOLBOX_GENERAL_TRADE) ? [TOOLBOX_GENERAL_TRADE] : []), ...rest]
}

function recipientGroups(people: ReadonlyArray<ToolboxRecipientChoice>): ToolboxRecipientChoices['groups'] {
  const byTrade = new Map<string, ToolboxRecipientChoice[]>()
  for (const person of people) byTrade.set(person.trade, [...(byTrade.get(person.trade) ?? []), person])
  return [...byTrade.entries()]
    .map(([trade, rows]) => ({ trade, people: rows.sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => {
      if (a.trade === TOOLBOX_GENERAL_TRADE) return 1
      if (b.trade === TOOLBOX_GENERAL_TRADE) return -1
      return a.trade.localeCompare(b.trade)
    })
}

// MARK: - When a scheduled talk goes live

/** What the Schedule screen opens on: tomorrow at 08:00 in the organisation's time zone. */
export function toolboxScheduleDefaults(nowMs: number, timeZone: string): { dayKey: string; time: string } {
  const zone = zoneOrLondon(timeZone)
  return { dayKey: dayKeyInZone(addDaysInZone(new Date(nowMs), 1, zone), zone), time: '08:00' }
}

export type ToolboxScheduleTime = {
  /** Null while the date or time is missing or is not a real one. */
  publishAtMs: number | null
  /** True when the chosen time has passed: the talk is issued straight away. */
  isPast: boolean
  buttonText: string
  /** "Goes live Friday 25 Dec 2026 at 08:00"; empty when there is no time yet or it has passed. */
  goesLiveText: string
}

/** The chosen date and time on the organisation's clock, never the phone's or the browser's. */
export function toolboxScheduleTime(input: {
  dayKey: string | null | undefined
  time: string | null | undefined
  nowMs: number
  timeZone: string
}): ToolboxScheduleTime {
  const dayKey = text(input.dayKey)
  const zone = zoneOrLondon(input.timeZone)
  // "2026-02-30" is no day: it would read as another one.
  const day = englishDayKeyText(dayKey, 'dayShortMonthYear') !== '' && dayKeyInZone(dateFromDayKeyInZone(dayKey, zone), zone) === dayKey
  const clock = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text(input.time))
  if (!day || !clock) return { publishAtMs: null, isPast: false, buttonText: TOOLBOX_ISSUE_COPY.scheduleTalk, goesLiveText: '' }
  const publishAt = wallTimeInZone(dayKey, Number(clock[1]), Number(clock[2]), zone)
  const isPast = publishAt.getTime() <= input.nowMs
  return {
    publishAtMs: publishAt.getTime(),
    isPast,
    buttonText: isPast ? TOOLBOX_ISSUE_COPY.issueNowPast : TOOLBOX_ISSUE_COPY.scheduleTalk,
    goesLiveText: isPast ? '' : `Goes live ${toolboxPublishTimeText(publishAt.getTime(), zone)}`,
  }
}

/** "Friday 25 Dec 2026 at 08:00", on the organisation's clock; `shortDay` for a card: "Fri 25 Dec 2026 at 08:00". */
export function toolboxPublishTimeText(publishAtMs: number, timeZone: string, options: { shortDay?: boolean } = {}): string {
  const at = new Date(publishAtMs)
  const zone = zoneOrLondon(timeZone)
  const dayKey = dayKeyInZone(at, zone)
  const clock = englishInstantStampText(at, zone).slice(-5)
  const day = englishDayKeyText(dayKey, options.shortDay ? 'shortWeekdayDayShortMonth' : 'weekdayDayShortMonth')
  return `${day} ${dayKey.slice(0, 4)} at ${clock}`
}

// MARK: - Issuing a talk

export type ToolboxIssueNotice = {
  /** The inbox row's document id: the same for a retry, so nobody is told twice. */
  id: string
  type: 'toolbox_talk_issued'
  title: string
  message: string
  userId: string
  relatedId: string | null
  catalogue: 'projects' | 'smallWorks'
}

export type ToolboxNewIssue = {
  id: string
  projectId: string
  talkId: string
  weekCommencing: number
  issuedByUserId: string
  issuedAt: number
  publishAt?: number
  recipientUserIds: string[]
  status: 'scheduled' | 'awaiting'
  /** A RAMS to be signed (`ramsSignatureWrite`), with no `talkId`. */
  ramsDocumentId?: string
}

export type ToolboxPendingSignature = {
  id: string
  issueId: string
  userId: string
  status: 'pending'
  readConfirmed: false
}

/** The person sending a talk. The notices name them, so pass the name when the app has it (else the roster's is used). */
export type ToolboxTalkSender = {
  id: string
  firstName?: string | null
  surname?: string | null
  displayName?: string | null
  name?: string | null
  email?: string | null
}

type ToolboxJob = {
  jobId: string
  jobCollection: 'projects' | 'smallWorks'
  siteName?: string | null
  /** The organisation's users documents (and any `operatives` rows as `NotificationPerson`), so ids resolve to people. */
  roster?: ReadonlyArray<object> | null
  nowMs: number
}

export type ToolboxTalkIssueInput = ToolboxJob & {
  /** A new id made by the app. Send the same one again on a retry. */
  issueId: string
  /** The whole chosen talk (`toolboxTalkById`), or null when none is chosen. */
  talk: ToolboxLibraryTalk | null | undefined
  /** The job's stored talks: the issued talk is added to them only when it is not there yet. */
  storedTalks?: ReadonlyArray<{ id?: unknown; referenceCode?: unknown } | null> | null
  recipientUserIds: ReadonlyArray<string>
  /** "Sign as issuer": the issuer signs too. */
  includeIssuer?: boolean
  issuer: ToolboxTalkSender | null | undefined
  /** Set only on the Schedule screen (`toolboxScheduleTime`). */
  scheduled?: boolean
  publishAt?: unknown
  /** Left out: the Monday of the week the talk goes live in. */
  weekCommencing?: unknown
  timeZone: string
}

export type ToolboxTalkIssueRows = {
  refusal: ToolboxIssueRefusal | null
  message: string | null
  issue: ToolboxNewIssue | null
  signatures: ToolboxPendingSignature[]
  /** The issued talk when the job does not hold it yet; it is saved with the issue. Never the whole library. */
  talkToCopy: ToolboxLibraryTalk | null
  notices: ToolboxIssueNotice[]
}

/** The issue, one pending signature per person and the notices for a talk being issued or scheduled. */
export function toolboxTalkIssueRows(input: ToolboxTalkIssueInput): ToolboxTalkIssueRows {
  const refused = (refusal: ToolboxIssueRefusal): ToolboxTalkIssueRows => ({
    refusal,
    message: TOOLBOX_ISSUE_REFUSALS[refusal],
    issue: null,
    signatures: [],
    talkToCopy: null,
    notices: [],
  })
  const talk = input.talk
  if (!talk || !text(talk.id)) return refused('noTalk')
  const publishAtMs = documentInstantMs(input.publishAt)
  if (input.scheduled && publishAtMs == null) return refused('noPublishTime')
  const issuerId = text(input.issuer?.id)
  const asked = [...(input.recipientUserIds || []), ...(input.includeIssuer ? [issuerId] : [])]
  const recipientUserIds = onePerPerson(asked, [], input.roster)
  if (recipientUserIds.length === 0) return refused('noRecipients')

  const issue: ToolboxNewIssue = {
    id: input.issueId,
    projectId: input.jobId,
    talkId: talk.id,
    weekCommencing: documentInstantMs(input.weekCommencing) ?? weekStartMs(publishAtMs ?? input.nowMs, input.timeZone),
    issuedByUserId: issuerId,
    issuedAt: input.nowMs,
    recipientUserIds,
    status: publishAtMs != null && publishAtMs > input.nowMs ? 'scheduled' : 'awaiting',
  }
  if (publishAtMs != null) issue.publishAt = publishAtMs
  const roster = [...(input.roster || [])]
  return {
    refusal: null,
    message: null,
    issue,
    signatures: pendingSignatures(input.issueId, recipientUserIds),
    talkToCopy: (input.storedTalks || []).some((row) => talkMatchesId({ id: text(row?.id) }, talk.id)) ? null : talk,
    notices: issuedNotices(
      input,
      input.issuer,
      talk.title,
      toolboxTalkRecipients(recipientUserIds, (input.issuer ?? null) as NotificationPerson, roster as never),
      (userId) => `toolboxIssued|${input.issueId.toUpperCase()}|${userId}`
    ),
  }
}

export type ToolboxTalkWrite = {
  /** `create`: no document yet (a merge write). `update`: a partial update. `none`: nothing to write. */
  action: 'create' | 'update' | 'none' | 'refused'
  update: Record<string, unknown>
  deleteKeys: string[]
  /** Where `update` holds an instant ("issues.0.issuedAt"): the app writes each as its SDK Timestamp. */
  timestampFields: string[]
  /** Set to the SDK server time; never in `update`. */
  serverTimestampFields: string[]
  withWriteMetadata: boolean
  refusal: ToolboxIssueRefusal | null
  message: string | null
  /** Written after the save is confirmed, each with `notificationCreateFields` under its own `id`. */
  notices: ToolboxIssueNotice[]
  /** 1.166.0, issuing, only with `none`: the talk picked now is the one on the stored issue (id or reference, any case). */
  sameTalk?: boolean
  /** 1.166.0, issuing, only with `none`: the people picked now (the issuer too when ticked) the stored issue does not hold. */
  notOnIssueUserIds?: string[]
  /** 1.166.0, adding people: who this write puts on the talk. Kept until the save is answered (`earlierTry`). */
  addedUserIds?: string[]
}

/**
 * The write that issues or schedules a talk on `settings/healthSafety_…` (`healthSafetyDocumentWriteFields`). `stored` is
 * that document as read straight before the write, best inside the same transaction, or null when there is none: the
 * lists are written whole, so rows another device added since would be lost. An issue already stored writes nothing and
 * gives the notices for the people it was sent to, and says how this press differs from it: `sameTalk` and
 * `notOnIssueUserIds` (1.166.0). Those people can be sent the stored talk with `toolboxTalkAddRecipientsWrite`.
 */
export function toolboxTalkIssueWrite(
  input: Omit<ToolboxTalkIssueInput, 'storedTalks'> & { stored: Record<string, unknown> | null | undefined }
): ToolboxTalkWrite {
  const stored = input.stored ?? null
  const rows = toolboxTalkIssueRows({ ...input, storedTalks: storedRows(stored, 'talks') })
  if (rows.refusal || !rows.issue) return refusedWrite(rows.refusal ?? 'noTalk')
  const issue = rows.issue
  const already = storedRows(stored, 'issues').find((row) => idKey(row.id) === idKey(issue.id))
  if (already) {
    // The people on the stored talk are told, not whoever was chosen this time: only they have been sent it.
    const sentTo = recipientIdsOf(already)
    // Nor does the notice name a talk chosen since: it names the one that was sent.
    const talk =
      !input.talk || talkMatchesId(input.talk, text(already.talkId))
        ? input.talk
        : { ...input.talk, title: toolboxIssueTitle({ issue: already as never, talks: storedRows(stored, 'talks') as never }) }
    return {
      ...emptyWrite('none'),
      notices: toolboxTalkIssueRows({ ...input, talk, recipientUserIds: sentTo, includeIssuer: false }).notices,
      sameTalk: talkMatchesId(input.talk as ToolboxLibraryTalk, text(already.talkId)),
      notOnIssueUserIds: onePerPerson(issue.recipientUserIds, sentTo, input.roster),
    }
  }
  return healthSafetyWrite(
    stored,
    {
      issues: [issue, ...storedRows(stored, 'issues')],
      signatures: [...rows.signatures, ...storedRows(stored, 'signatures')],
      ...(rows.talkToCopy ? { talks: [talkRow(rows.talkToCopy, input.nowMs), ...storedRows(stored, 'talks')] } : {}),
    },
    [
      'issues.0.weekCommencing',
      'issues.0.issuedAt',
      ...(issue.publishAt != null ? ['issues.0.publishAt'] : []),
      ...(rows.talkToCopy ? ['talks.0.updatedAt'] : []),
    ],
    rows.notices
  )
}

// MARK: - Send to further operatives

export type ToolboxAddRecipientsInput = ToolboxJob & {
  issue: { id: string; recipientUserIds: ReadonlyArray<string>; status: unknown; ramsDocumentId?: unknown } | null | undefined
  /** This issue's stored signatures: a signature somebody already has is kept, never replaced. */
  signatures?: ReadonlyArray<{ issueId?: unknown; userId?: unknown }> | null
  addedUserIds: ReadonlyArray<string>
  /** Who is sending it; they get no notice. */
  sender: object | string | null | undefined
  /** The title of the talk, or of the RAMS when the issue is one (`issue.ramsDocumentId`), as shown (`toolboxIssueTitle`). */
  talkTitle?: string | null
  /**
   * 1.166.0: only when an earlier try of this same press got no answer (it may be stored): `nowMs` of its first try and
   * every `addedUserIds` its tries gave. Whoever of them is on the talk now is told, also when nobody is left to add.
   */
  earlierTry?: { nowMs: number; addedUserIds: ReadonlyArray<string> } | null
}

export type ToolboxAddRecipientsRows = {
  refusal: ToolboxIssueRefusal | null
  message: string | null
  /** The people added, without anyone the talk already went to. Empty: nothing to save. */
  addedUserIds: string[]
  recipientUserIds: string[]
  /** `awaiting` when a finished talk opens again; null when the status stays as stored. */
  status: 'awaiting' | null
  signatures: ToolboxPendingSignature[]
  notices: ToolboxIssueNotice[]
}

/**
 * Who is added to a talk already issued, their pending signatures and notices (1.111.0). A notice id holds the time of
 * the press, because somebody taken off a talk and added again is told again. A try again after a lost answer
 * (`earlierTry`, 1.166.0) gives the ids of its first try, so a notice written then is never written twice.
 */
export function toolboxTalkAddRecipientsRows(input: ToolboxAddRecipientsInput): ToolboxAddRecipientsRows {
  const none = (
    refusal: ToolboxIssueRefusal | null,
    current: ReadonlyArray<string>,
    notices: ToolboxIssueNotice[] = []
  ): ToolboxAddRecipientsRows => ({
    refusal,
    message: refusal ? TOOLBOX_ISSUE_REFUSALS[refusal] : null,
    addedUserIds: [],
    recipientUserIds: [...current],
    status: null,
    signatures: [],
    notices,
  })
  const issue = input.issue
  if (!issue || !text(issue.id)) return none('missingIssue', [])
  const current = [...(issue.recipientUserIds || [])]
  if (!(input.addedUserIds || []).some(text)) return none('noRecipients', current)
  const added = onePerPerson(input.addedUserIds, current, input.roster)
  const roster = [...(input.roster || [])]
  const pressedAtMs = input.earlierTry?.nowMs ?? input.nowMs
  const noticesOf = idKey(issue.ramsDocumentId) ? ramsNotices : issuedNotices
  const told = (userIds: ReadonlyArray<string>) =>
    noticesOf(input, input.sender, text(input.talkTitle), userIds, (userId) => `toolboxIssued|${issue.id.toUpperCase()}|${userId}|${pressedAtMs}`)
  // Put on the talk by an earlier try whose answer was lost, so nobody has told them yet.
  const tried = onePerPerson(input.earlierTry?.addedUserIds ?? [], [], input.roster)
  const notOnTalk = onePerPerson(tried, current, input.roster)
  const landed = told(
    toolboxTalkRecipients(tried.filter((id) => !notOnTalk.includes(id)), (input.sender ?? null) as NotificationPerson, roster as never)
  )
  if (added.length === 0) return none(null, current, landed)
  const issueKey = idKey(issue.id)
  const signed = new Set(
    (input.signatures || []).filter((row) => idKey(row?.issueId) === issueKey).map((row) => idKey(row.userId))
  )
  return {
    refusal: null,
    message: null,
    addedUserIds: added,
    recipientUserIds: [...current, ...added],
    status: normalizeHSIssueStatus(issue.status) === 'complete' ? 'awaiting' : null,
    signatures: pendingSignatures(issue.id, added.filter((id) => !signed.has(idKey(id)))),
    notices: [
      ...told(toolboxTalkAddedRecipients(current, added, (input.sender ?? null) as NotificationPerson, roster as never)),
      ...landed,
    ],
  }
}

/** The write for "Send to further operatives"; read `stored` straight before the write, as `toolboxTalkIssueWrite`. */
export function toolboxTalkAddRecipientsWrite(
  input: Omit<ToolboxAddRecipientsInput, 'issue' | 'signatures'> & {
    stored: Record<string, unknown> | null | undefined
    issueId: string
  }
): ToolboxTalkWrite {
  const stored = input.stored ?? null
  const issues = storedRows(stored, 'issues')
  const index = issues.findIndex((row) => idKey(row.id) === idKey(input.issueId))
  const issue = index >= 0 ? issues[index] : null
  const rows = toolboxTalkAddRecipientsRows({
    ...input,
    talkTitle: ramsTitle(stored, issue?.ramsDocumentId) || input.talkTitle,
    issue: issue && {
      id: text(issue.id),
      recipientUserIds: recipientIdsOf(issue),
      status: issue.status,
      ramsDocumentId: issue.ramsDocumentId,
    },
    signatures: storedSignatures(stored),
  })
  if (rows.refusal) return refusedWrite(rows.refusal)
  if (rows.addedUserIds.length === 0) return { ...emptyWrite('none'), notices: rows.notices, addedUserIds: [] }
  const write = healthSafetyWrite(
    stored,
    {
      issues: issues.map((row, at) =>
        at === index
          ? { ...row, recipientUserIds: rows.recipientUserIds, ...(rows.status ? { status: rows.status } : {}) }
          : row
      ),
      ...(rows.signatures.length > 0
        ? { signatures: [...rows.signatures, ...storedRows(stored, 'signatures')] }
        : {}),
    },
    [],
    rows.notices
  )
  return { ...write, addedUserIds: rows.addedUserIds }
}

// MARK: - A RAMS to be signed

/** The words around "Send for signatures" on a RAMS. The first three are the iPhone's. */
export const RAMS_SIGNATURE_COPY = {
  button: 'Send for signatures',
  heading: 'Send RAMS for signatures',
  intro: 'Choose everyone who must sign this RAMS. Tracking uses signed signatures out of everyone it was sent to.',
  nobodyBooked: 'Nobody who can sign is booked on this job. Choose the people under "All".',
  bookedAlreadyAsked: 'Everybody booked on this job who can sign has been asked already.',
} as const

export type RamsRecipientChoices = ToolboxRecipientChoices & {
  /** Said above the list when nobody booked on the job can sign; else null. */
  bookedText: string | null
}

/**
 * Who can be asked to sign a RAMS (P710): the people a talk can be sent to (`toolboxTalkRecipientChoices`), so never
 * somebody who cannot sign, with the "Live" chip after "All". Nobody is chosen beforehand. `alreadySentUserIds`: the
 * people on the RAMS's request (`ramsSignatureRequest`).
 */
export function ramsRecipientChoices(input: ToolboxRecipientChoicesInput): RamsRecipientChoices {
  const choices = toolboxTalkRecipientChoices(input)
  const { liveUserIds: booked } = toolboxTalkRecipientChoices({ ...input, alreadySentUserIds: null, search: null, trade: null })
  const [all, ...trades] = choices.trades
  const bookedText = booked.length === 0 ? RAMS_SIGNATURE_COPY.nobodyBooked : null
  const live = text(input.trade) === TOOLBOX_LIVE_CHIP && choices.liveUserIds.length === 0
  return {
    ...choices,
    trades: [all, TOOLBOX_LIVE_CHIP, ...trades],
    emptyText: live ? (bookedText ?? RAMS_SIGNATURE_COPY.bookedAlreadyAsked) : choices.emptyText,
    bookedText,
  }
}

/** The request a RAMS has already: the issue stored with its id. */
export function ramsSignatureRequest<T extends { ramsDocumentId?: unknown }>(issues: ReadonlyArray<T> | null | undefined, ramsDocumentId: string): T | null {
  const key = idKey(ramsDocumentId)
  return (key && (issues || []).find((row) => idKey(row?.ramsDocumentId) === key)) || null
}

type RamsSignaturePress = ToolboxJob & {
  /** The id of the request if the RAMS has none yet: made by the app, the same one again on a retry. */
  issueId: string
  /** `title`: named in the notices. `ramsSignatureWrite` reads it from the stored RAMS. */
  ramsDocument: { id: string; title?: string | null }
  recipientUserIds: ReadonlyArray<string>
  sender: ToolboxTalkSender | null | undefined
}

/**
 * The first request of a RAMS and its pending signatures, one a person (P710). Only for a press of "Send for
 * signatures": an upload saves the RAMS and asks nobody. Refused with nobody chosen, so an empty request is never
 * stored. A RAMS that has a request gets more people on it instead (`ramsSignatureRequest`). One notice for each person
 * asked, never for the sender (point 69, owner 26 Dec); its id is the same on a retry.
 */
export function ramsSignatureRows(input: RamsSignaturePress): Omit<ToolboxTalkIssueRows, 'talkToCopy'> {
  const asked = onePerPerson(input.recipientUserIds, [], input.roster)
  if (asked.length === 0) return { refusal: 'noRecipients', message: TOOLBOX_ISSUE_REFUSALS.noRecipients, issue: null, signatures: [], notices: [] }
  return {
    refusal: null,
    message: null,
    issue: {
      id: input.issueId,
      projectId: input.jobId,
      talkId: '',
      weekCommencing: input.nowMs,
      issuedByUserId: text(input.sender?.id),
      issuedAt: input.nowMs,
      recipientUserIds: asked,
      status: 'awaiting',
      ramsDocumentId: input.ramsDocument.id,
    },
    signatures: pendingSignatures(input.issueId, asked),
    notices: ramsNotices(
      input,
      input.sender,
      input.ramsDocument.title,
      toolboxTalkRecipients(asked, (input.sender ?? null) as NotificationPerson, [...(input.roster || [])] as never),
      (userId) => `toolboxIssued|${input.issueId.toUpperCase()}|${userId}`
    ),
  }
}

/**
 * The write of "Send for signatures" (P710). A RAMS has one request: the first press makes it, and a later one adds the
 * people it does not hold yet, so nobody is asked twice. Whoever is newly asked gets a notice (point 69, owner 26 Dec).
 * A press tried again after a lost answer gives the notices of its first try, with the same ids: always for the first
 * request (`issueId` is the one stored), and for people added later when `earlierTry` is given. `stored`: the health &
 * safety document as read straight before the write, as for `toolboxTalkIssueWrite`.
 */
export function ramsSignatureWrite(
  input: RamsSignaturePress & Pick<ToolboxAddRecipientsInput, 'earlierTry'> & { stored: Record<string, unknown> | null | undefined }
): ToolboxTalkWrite {
  const stored = input.stored ?? null
  const press = { ...input, ramsDocument: { id: input.ramsDocument.id, title: ramsTitle(stored, input.ramsDocument.id) || input.ramsDocument.title } }
  const request = ramsSignatureRequest(storedRows(stored, 'issues'), input.ramsDocument.id)
  if (request) {
    const own = idKey(request.id) === idKey(input.issueId)
    const added = toolboxTalkAddRecipientsWrite({
      ...input,
      talkTitle: press.ramsDocument.title,
      earlierTry: own ? null : input.earlierTry,
      issueId: text(request.id),
      addedUserIds: input.recipientUserIds,
    })
    if (!own) return added
    const sentTo = new Set(recipientIdsOf(request).map(idKey))
    const landed = ramsSignatureRows(press).notices.filter((notice) => sentTo.has(idKey(notice.userId)))
    return { ...added, notices: [...landed, ...added.notices] }
  }
  const ramsKey = idKey(input.ramsDocument.id)
  if (!storedRows(stored, 'ramsDocuments').some((row) => idKey(row.id) === ramsKey)) return refusedWrite('missingIssue')
  const rows = ramsSignatureRows(press)
  if (!rows.issue) return refusedWrite(rows.refusal ?? 'noRecipients')
  return healthSafetyWrite(
    stored,
    { issues: [rows.issue, ...storedRows(stored, 'issues')], signatures: [...rows.signatures, ...storedRows(stored, 'signatures')] },
    ['issues.0.weekCommencing', 'issues.0.issuedAt'],
    rows.notices
  )
}

// MARK: - Shared parts

/** The ids once each and once per person: anyone already in `current`, under any id they go by, is left out. */
function onePerPerson(
  ids: ReadonlyArray<string>,
  current: ReadonlyArray<string>,
  roster: ReadonlyArray<object> | null | undefined
): string[] {
  const people = [...(roster || [])] as { id?: unknown }[]
  const idsOf = (id: string) => {
    const row = people.find((person) => idKey(person?.id) === idKey(id)) ?? { id }
    return [idKey(id), ...personIdSet(row as never, people as never).map(idKey)]
  }
  const taken = new Set(current.map(text).filter(Boolean).flatMap(idsOf))
  const out: string[] = []
  for (const raw of ids || []) {
    const id = text(raw)
    if (!id) continue
    const keys = idsOf(id)
    if (keys.some((key) => taken.has(key))) continue
    keys.forEach((key) => taken.add(key))
    out.push(id)
  }
  return out
}

/** One pending signature per person; its id is the same however often it is worked out. */
function pendingSignatures(issueId: string, userIds: ReadonlyArray<string>): ToolboxPendingSignature[] {
  return userIds.map((userId) => ({
    id: notificationDocumentId(`toolboxSignature|${issueId}|${userId}`),
    issueId,
    userId,
    status: 'pending',
    readConfirmed: false,
  }))
}

/** The sender's name: theirs, else the one on the roster, else an email, else "Your manager" (never "Someone"). */
function senderName(sender: object | string | null | undefined, roster: ReadonlyArray<object> | null | undefined): string {
  const own = sender && typeof sender === 'object' ? (sender as Record<string, unknown>) : null
  const id = idKey(own ? own.id : sender)
  const row = id ? rowsOf(roster).find((entry) => idKey(entry.id) === id) : undefined
  const people = [own, row].filter((person): person is Record<string, unknown> => person != null)
  const names = [...people.map((person) => ({ ...person, email: '' })), ...people].map(noticePersonName)
  return names.find((name) => name !== NOTICE_PERSON_UNKNOWN_NAME) ?? 'Your manager'
}

function issuedNotices(
  job: ToolboxJob,
  sender: object | string | null | undefined,
  talkTitle: string | null | undefined,
  userIds: ReadonlyArray<string>,
  dedupeKey: (userId: string) => string
): ToolboxIssueNotice[] {
  const detail = displayTalkTitle(text(talkTitle)) || 'a toolbox talk'
  const place = text(job.siteName) || 'a job'
  const by = senderName(sender, job.roster)
  return userIds.map((userId) => ({
    id: notificationDocumentId(dedupeKey(userId)),
    type: 'toolbox_talk_issued',
    title: 'Toolbox talk issued',
    message: `${by} issued ${detail} on ${place}.`,
    userId,
    relatedId: notificationRelatedIdFor('toolbox_talk_issued', job.jobId),
    catalogue: job.jobCollection,
  }))
}

/**
 * The notice of somebody asked to sign a RAMS (point 69, owner 26 Dec). It has the type of an issued talk, so an app
 * that is not updated shows it, opens the job's Health & safety and follows the same switch in My notifications.
 */
const ramsNotices: typeof issuedNotices = (job, sender, title, userIds, dedupeKey) => {
  const by = senderName(sender, job.roster)
  const place = text(job.siteName) || 'a job'
  return issuedNotices(job, sender, null, userIds, dedupeKey).map((notice) => ({
    ...notice,
    title: 'RAMS to sign',
    message: `${by} asked you to sign ${text(title) || 'a RAMS'} on ${place}.`,
  }))
}

function ramsTitle(stored: Record<string, unknown> | null, ramsDocumentId: unknown): string {
  const key = idKey(ramsDocumentId)
  return key ? text(storedRows(stored, 'ramsDocuments').find((row) => idKey(row.id) === key)?.title) : ''
}

function recipientIdsOf(issue: Record<string, unknown>): string[] {
  return Array.isArray(issue.recipientUserIds) ? issue.recipientUserIds.map(text).filter(Boolean) : []
}

function weekStartMs(instantMs: number, timeZone: string): number {
  const zone = zoneOrLondon(timeZone)
  const monday = organizationWeekDayKeys(dayKeyInZone(new Date(instantMs), zone), zone).startDayKey
  return dateFromDayKeyInZone(monday, zone).getTime()
}

function storedRows(stored: Record<string, unknown> | null, field: string): Record<string, unknown>[] {
  return rowsOf(stored?.[field])
}

/** The rows of a list, without anything that is not a row. */
function rowsOf(list: unknown): Record<string, unknown>[] {
  return Array.isArray(list) ? list.filter((row) => row && typeof row === 'object') : []
}

/** Both places a signature is stored: the list, and one entry per person in `signatureRecords`. */
function storedSignatures(stored: Record<string, unknown> | null): { issueId?: unknown; userId?: unknown }[] {
  const records = stored?.signatureRecords
  const own = records && typeof records === 'object' ? Object.values(records as Record<string, object>) : []
  return [...storedRows(stored, 'signatures'), ...own.filter((row) => row && typeof row === 'object')]
}

/** The talk as a job stores it. */
function talkRow(talk: ToolboxLibraryTalk, nowMs: number): Record<string, unknown> {
  const { updatedAtMs: _reader, ...fields } = talk as ToolboxLibraryTalk & { updatedAtMs?: unknown }
  const row: Record<string, unknown> = { ...fields, updatedAt: nowMs }
  for (const key of Object.keys(row)) if (row[key] == null) delete row[key]
  return row
}

function healthSafetyWrite(
  stored: Record<string, unknown> | null,
  next: Parameters<typeof healthSafetyDocumentWriteFields>[1],
  newInstants: string[],
  notices: ToolboxIssueNotice[]
): ToolboxTalkWrite {
  const fields = healthSafetyDocumentWriteFields(stored, next)
  return {
    ...emptyWrite(stored ? 'update' : 'create'),
    update: fields.set,
    deleteKeys: fields.remove,
    timestampFields: [...newInstants, ...storedInstantPaths(fields.set)],
    notices,
  }
}

function emptyWrite(action: ToolboxTalkWrite['action']): ToolboxTalkWrite {
  const writes = action === 'create' || action === 'update'
  return {
    action,
    update: {},
    deleteKeys: [],
    timestampFields: [],
    serverTimestampFields: writes ? ['updatedAt'] : [],
    withWriteMetadata: writes && builderWritesMetadata('healthSafetyDocumentWriteFields'),
    refusal: null,
    message: null,
    notices: [],
  }
}

function refusedWrite(refusal: ToolboxIssueRefusal): ToolboxTalkWrite {
  return { ...emptyWrite('refused'), refusal, message: TOOLBOX_ISSUE_REFUSALS[refusal] }
}
