/**
 * Rulebook §1 health & safety signing (P360, P472): which toolbox talks and RAMS a person is asked to sign on a job,
 * the lists the phones show them in, the scheduled talks a manager still has waiting, and who is reminded.
 *
 * An issue is **scheduled** while its publish time is ahead: nobody is asked to sign it, it is in no signer's list and
 * nobody is reminded. Everything else is **issued**. A person's issues are the issued ones with a signature row under
 * any id they go by (`personIdSet`), without case. Rows are read with `parseHealthSafetyDocument`; signing itself is
 * `healthSafetySignatureWriteFields`. The lists are the iPhone's (`ProjectHealthSafetyView`); web lists one row per
 * signature and has no overdue mark or week chips (owner questions of 23 Dec), and calls the scheduled test, the
 * waiting count and the reminder here.
 */
import { addDaysInZone, dateFromDayKeyInZone, dayKeyInZone } from '../orgTime/zoneTime'
import { organizationWeekDayKeys, zoneOrLondon } from './dayKeys'
import { englishDayKeyText, englishInstantStampText } from './englishText'
import { normalizeDocumentId } from './scheduleSources'
import { toolboxTalkRecipients } from './notificationRecipients'
import { personIdSet, type PersonRosterRow } from './personIds'
import {
  healthSafetySignatureWriteFields,
  normalizeHSIssueStatus,
  normalizeHSSignatureStatus,
  notificationRelatedIdFor,
} from './recordsDocuments'

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const instant = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

// MARK: - Issued or scheduled

export type ToolboxIssueRow = {
  id: string
  talkId?: string | null
  ramsDocumentId?: string | null
  status?: string | null
  weekCommencingMs?: number | null
  issuedAtMs?: number | null
  publishAtMs?: number | null
  recipientUserIds?: ReadonlyArray<string> | null
}
export type ToolboxSignatureRow = { id?: string | null; issueId: string; userId: string; status?: string | null }
export type ToolboxTalkRow = {
  id: string
  title?: string | null
  isGeneral?: boolean | null
  trades?: ReadonlyArray<string> | null
  fileURL?: string | null
}
export type ToolboxRamsRow = { id: string; title?: string | null; trade?: string | null }

/** True while the issue's publish time is still ahead (`publishAtMs > nowMs`; an issue with none is issued already). */
export function toolboxIssueIsScheduled(issue: { publishAtMs?: number | null }, nowMs: number): boolean {
  const publishAt = instant(issue?.publishAtMs)
  return publishAt != null && publishAt > nowMs
}

// MARK: - Taking a talk back

/**
 * 1.198.0: taking a talk back, or one person off a scheduled one. The first four are the iPhone's words; the rest, the
 * question before it and why it is refused, are PROPOSED WORDS, waiting for the owner.
 */
export const TOOLBOX_TAKE_BACK_COPY = {
  scheduledTitle: 'Scheduled Talk',
  recipients: 'Recipients',
  remove: 'Remove',
  cancelTalk: 'Cancel Toolbox Talk',
  removeDetail: 'Take this talk back. Nobody has signed it yet',
  removeQuestion: 'Remove this toolbox talk?',
  removeText: 'Nobody it was sent to is asked to sign it any more. This cannot be undone.',
  cancelQuestion: 'Cancel this toolbox talk?',
  cancelText: 'It does not go out, and nobody is asked to sign it. This cannot be undone.',
  personQuestion: 'Remove from this talk?',
  /** After the person's name. */
  personText: 'will not be asked to sign it.',
  keep: 'Keep',
  signed: 'Somebody has signed this talk, so it stays.',
  sent: 'This talk has been sent, so nobody can be taken off it.',
  notSaved: 'This was not saved. Check your connection, then try again.',
} as const

/**
 * Why a talk may not be taken back (`userId` left out), or one person may not be taken off it: null when they may.
 * `signed`: somebody has signed it, so the record stays whole. `sent`: a person comes off a scheduled talk only, while it
 * has not gone out. The words are `TOOLBOX_TAKE_BACK_COPY[refusal]`. Asked again on the talk as it is stored, in the
 * transaction that removes it.
 */
export function toolboxTalkTakeBackRefusal(input: {
  issue: { id: string; publishAtMs?: number | null }
  signatures: ReadonlyArray<ToolboxSignatureRow>
  nowMs: number
  userId?: string | null
}): 'signed' | 'sent' | null {
  const issueId = normalizeDocumentId(input.issue?.id)
  const signed = (input.signatures || []).some(
    (row) => normalizeDocumentId(row.issueId) === issueId && normalizeHSSignatureStatus(row.status) === 'signed'
  )
  if (signed) return 'signed'
  return text(input.userId) && !toolboxIssueIsScheduled(input.issue, input.nowMs) ? 'sent' : null
}

/**
 * The rows still to sign: unsigned, and the person has not signed that issue under another id they go by (§1
 * `personIdSet` over the roster: a former invite id, a second account on their email). Someone sent a talk under two ids
 * signs it once. Without a roster only the id itself is known.
 */
export function toolboxRowsStillToSign<T extends ToolboxSignatureRow>(
  signatures: ReadonlyArray<T>,
  roster?: ReadonlyArray<PersonRosterRow> | null
): T[] {
  const rows = signatures || []
  const isSigned = (row: T) => normalizeHSSignatureStatus(row.status) === 'signed'
  const signedByIssue = new Map<string, Set<string>>()
  for (const row of rows) {
    if (!isSigned(row)) continue
    const issue = normalizeDocumentId(row.issueId)
    const people = signedByIssue.get(issue) ?? new Set<string>()
    signedByIssue.set(issue, people.add(normalizeDocumentId(row.userId)))
  }
  // The same people are on many talks: each person's ids are worked out once per call.
  const idsByUser = new Map<string, string[]>()
  const idsOf = (userId: string) => {
    const user = normalizeDocumentId(userId)
    const known = idsByUser.get(user)
    if (known) return known
    const ids = personIdSet({ id: userId }, roster).map(normalizeDocumentId)
    idsByUser.set(user, ids)
    return ids
  }
  return rows.filter((row) => {
    if (isSigned(row)) return false
    const people = signedByIssue.get(normalizeDocumentId(row.issueId))
    return !people || !idsOf(row.userId).some((id) => people.has(id))
  })
}

/** The signatures still waited for on the job: the rows still to sign on issued (not scheduled) issues. */
export function toolboxTalkAwaitingCount(input: {
  issues: ReadonlyArray<Pick<ToolboxIssueRow, 'id' | 'publishAtMs'>>
  signatures: ReadonlyArray<ToolboxSignatureRow>
  nowMs: number
  /** The organisation's people, so someone who signed under another of their ids is not waited for. */
  roster?: ReadonlyArray<PersonRosterRow> | null
}): number {
  const issued = new Set(
    (input.issues || []).filter((issue) => !toolboxIssueIsScheduled(issue, input.nowMs)).map((issue) => normalizeDocumentId(issue.id))
  )
  return toolboxRowsStillToSign(
    (input.signatures || []).filter((row) => issued.has(normalizeDocumentId(row.issueId))),
    input.roster
  ).length
}

/** Signed out of everyone the job's issued talks and RAMS were sent to. */
export function toolboxTalkSignOffTotals(input: {
  issues: ReadonlyArray<Pick<ToolboxIssueRow, 'id' | 'publishAtMs'>>
  signatures: ReadonlyArray<ToolboxSignatureRow>
  nowMs: number
}): { signed: number; total: number } {
  const issued = new Set(
    (input.issues || []).filter((issue) => !toolboxIssueIsScheduled(issue, input.nowMs)).map((issue) => normalizeDocumentId(issue.id))
  )
  const rows = (input.signatures || []).filter((row) => issued.has(normalizeDocumentId(row.issueId)))
  return { signed: rows.filter((row) => normalizeHSSignatureStatus(row.status) === 'signed').length, total: rows.length }
}

// MARK: - A talk's name

/** Filler titles an app or an upload left behind: a talk is never shown by one. */
const PLACEHOLDER_TITLES = new Set([
  'tbt',
  'custom',
  'toolbox talk',
  'untitled talk',
  'untitled',
  'uploaded toolbox talk',
  'custom toolbox talk',
  'uploaded talk',
])

export function isPlaceholderTalkTitle(title: string): boolean {
  const trimmed = String(title ?? '').trim()
  if (!trimmed) return true
  const lower = trimmed.toLowerCase()
  if (PLACEHOLDER_TITLES.has(lower)) return true
  return lower.startsWith('tbt-') && !lower.includes(' ')
}

/** A title without the `{uploader id} {time} ` a stored file name starts with; the title itself when nothing is left. */
export function displayTalkTitle(title: string): string {
  const trimmed = String(title ?? '').trim()
  const stripped = trimmed.replace(/^[A-Za-z0-9]{20,36}\s+\d{9,13}\s+/, '').trim()
  return stripped || trimmed
}

/** The name in an uploaded file's link, without its extension; null when the link has none. */
export function talkFileNameHint(fileURL?: string | null): string | null {
  const raw = String(fileURL ?? '').trim()
  if (!raw) return null
  const path = raw.split('?')[0].split('#')[0].replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '')
  let decoded = path
  try {
    decoded = decodeURIComponent(path)
  } catch {
    decoded = path
  }
  const last = decoded.split('/').filter(Boolean).pop() || ''
  const name = last
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/\+/g, ' ')
    .replace(/_/g, ' ')
    .replace(/%20/g, ' ')
    .trim()
  return name ? displayTalkTitle(name) : null
}

export const TOOLBOX_TALK_DEFAULT_TITLE = 'Toolbox talk'

/**
 * The name an issue is listed under: the RAMS document's title for RAMS sent for signature, else the talk's — the
 * built-in library's title first (a stored copy may hold only its code), then the job's stored title, then the
 * uploaded file's name, then "Toolbox talk".
 */
export function toolboxIssueTitle(input: {
  issue: Pick<ToolboxIssueRow, 'talkId' | 'ramsDocumentId'>
  talks?: ReadonlyArray<ToolboxTalkRow> | null
  libraryTalks?: ReadonlyArray<ToolboxTalkRow> | null
  ramsDocuments?: ReadonlyArray<ToolboxRamsRow> | null
}): string {
  const rams = rowById(input.ramsDocuments, input.issue?.ramsDocumentId)
  if (rams) return String(rams.title ?? '')
  const library = rowById(input.libraryTalks, input.issue?.talkId)
  if (library) return String(library.title ?? '')
  const stored = rowById(input.talks, input.issue?.talkId)
  if (stored) {
    const title = displayTalkTitle(String(stored.title ?? ''))
    if (!isPlaceholderTalkTitle(String(stored.title ?? '')) && !isPlaceholderTalkTitle(title)) return title
    const file = talkFileNameHint(stored.fileURL)
    if (file && !isPlaceholderTalkTitle(file)) return file
  }
  return TOOLBOX_TALK_DEFAULT_TITLE
}

function rowById<T extends { id: string }>(rows: ReadonlyArray<T> | null | undefined, id: unknown): T | null {
  const key = normalizeDocumentId(id)
  if (!key) return null
  return (rows || []).find((row) => normalizeDocumentId(row.id) === key) ?? null
}

/** "General", or the talk's trades joined with ", ". */
export function toolboxTalkTradeText(talk: Pick<ToolboxTalkRow, 'isGeneral' | 'trades'>): string {
  if (talk?.isGeneral) return 'General'
  const joined = (talk?.trades || []).map((trade) => String(trade ?? '').trim()).filter(Boolean).join(', ')
  return joined || 'General'
}

// MARK: - What a person is asked to sign

export type ToolboxSignState = 'signed' | 'overdue' | 'awaiting'

export const TOOLBOX_SIGN_STATE_LABELS: Readonly<Record<ToolboxSignState, string>> = {
  signed: 'Signed',
  overdue: 'Overdue',
  awaiting: 'Awaiting',
}

export const TOOLBOX_SIGNER_COPY = {
  listTitle: 'Your talks',
  emptyTitle: 'No talks this week',
  emptyMessage: 'When a toolbox talk is issued to you, it will show here to preview, download and sign.',
  openToSign: 'Open to sign',
  viewSigned: 'View signed',
  assignedTitle: 'Assigned to me',
  signNow: 'Sign now',
} as const

/**
 * Whether an unfinished issue's week is over: the organisation day its week starts on, plus seven days, is behind
 * `nowMs`. A finished issue, or one with no stored week, never is.
 */
export function toolboxIssueIsOverdue(
  issue: Pick<ToolboxIssueRow, 'status' | 'weekCommencingMs'>,
  nowMs: number,
  timeZone?: string | null
): boolean {
  if (normalizeHSIssueStatus(issue?.status) === 'complete') return false
  const week = instant(issue?.weekCommencingMs)
  if (week == null) return false
  const zone = zoneOrLondon(timeZone)
  const start = dateFromDayKeyInZone(dayKeyInZone(new Date(week), zone), zone)
  return addDaysInZone(start, 7, zone).getTime() < nowMs
}

export type ToolboxSignerRow = {
  issueId: string
  /** The stored signature row, for `healthSafetySignatureWriteFields` (`signatureId`, `userId`). */
  signatureId: string
  signatureUserId: string
  title: string
  /** The talk's or RAMS document's id, shown as its reference; '' when neither is stored any more. */
  reference: string
  trade: string
  /** "W/C 7 Dec 2026", or "Sent 7 Dec 2026" for RAMS; '' with no stored date. */
  whenText: string
  state: ToolboxSignState
  stateText: string
  canSign: boolean
  /** "Open to sign" / "View signed". */
  actionText: string
  signedCount: number
  recipientCount: number
}

export type ToolboxSignerLists = {
  /** One chip per organisation week the person has an issued talk in, newest first. */
  weeks: { dayKey: string; label: string }[]
  /** The week shown: the one asked for, else the newest; null when the person has none. */
  weekDayKey: string | null
  title: string
  emptyTitle: string
  emptyMessage: string
  /** The shown week's issues, in stored order (newest issued is stored first). */
  rows: ToolboxSignerRow[]
  /** Every issued talk the person is on, newest issued first: a manager's "Assigned to me". */
  assigned: ToolboxSignerRow[]
  /** What the person can sign now. */
  openCount: number
  /** The banner and tab badge: `openCount` (1.188.0: a talk that is not published yet is left out). */
  bannerCount: number
  bannerText: string
}

/**
 * The toolbox talks and RAMS one person is asked to sign on a job. `personIds` is every id they go by. One row per
 * issue: a row they signed, under any of those ids, else their first row. `libraryTalks` is the built-in library, for titles only.
 */
export function toolboxTalksToSign(input: {
  issues: ReadonlyArray<ToolboxIssueRow>
  signatures: ReadonlyArray<ToolboxSignatureRow>
  talks?: ReadonlyArray<ToolboxTalkRow> | null
  libraryTalks?: ReadonlyArray<ToolboxTalkRow> | null
  ramsDocuments?: ReadonlyArray<ToolboxRamsRow> | null
  personIds: ReadonlyArray<string>
  weekDayKey?: string | null
  nowMs: number
  timeZone?: string | null
}): ToolboxSignerLists {
  const zone = zoneOrLondon(input.timeZone)
  const mine = new Set((input.personIds || []).map(normalizeDocumentId).filter(Boolean))
  const byIssue = new Map<string, ToolboxSignatureRow[]>()
  for (const row of input.signatures || []) {
    const key = normalizeDocumentId(row.issueId)
    if (!key) continue
    const list = byIssue.get(key)
    if (list) list.push(row)
    else byIssue.set(key, [row])
  }
  const isMine = (row: ToolboxSignatureRow) => mine.has(normalizeDocumentId(row.userId))
  const isSigned = (row: ToolboxSignatureRow) => normalizeHSSignatureStatus(row.status) === 'signed'
  const entries: { row: ToolboxSignerRow; week: string; issuedAt: number }[] = []
  for (const issue of input.issues || []) {
    if (toolboxIssueIsScheduled(issue, input.nowMs)) continue
    const signatures = byIssue.get(normalizeDocumentId(issue.id)) || []
    const own = signatures.find((row) => isMine(row) && isSigned(row)) ?? signatures.find(isMine)
    if (!own) continue
    const signed = isSigned(own)
    const state: ToolboxSignState = signed ? 'signed' : toolboxIssueIsOverdue(issue, input.nowMs, zone) ? 'overdue' : 'awaiting'
    const talk = rowById(input.talks, issue.talkId) ?? rowById(input.libraryTalks, issue.talkId)
    const rams = rowById(input.ramsDocuments, issue.ramsDocumentId)
    const isRams = Boolean(text(issue.ramsDocumentId))
    const shownAt = isRams ? instant(issue.issuedAtMs) : instant(issue.weekCommencingMs)
    const day = shownAt == null ? '' : englishDayKeyText(dayKeyInZone(new Date(shownAt), zone), 'dayShortMonthYear')
    const week = instant(issue.weekCommencingMs)
    entries.push({
      week: week == null ? '' : organizationWeekDayKeys(dayKeyInZone(new Date(week), zone), zone).startDayKey,
      issuedAt: instant(issue.issuedAtMs) ?? 0,
      row: {
        issueId: issue.id,
        signatureId: text(own.id),
        signatureUserId: own.userId,
        title: toolboxIssueTitle({ issue, talks: input.talks, libraryTalks: input.libraryTalks, ramsDocuments: input.ramsDocuments }),
        reference: talk?.id ?? text(issue.ramsDocumentId),
        trade: talk ? toolboxTalkTradeText(talk) : text(rams?.trade),
        whenText: day ? `${isRams ? 'Sent' : 'W/C'} ${day}` : '',
        state,
        stateText: TOOLBOX_SIGN_STATE_LABELS[state],
        canSign: !signed,
        actionText: signed ? TOOLBOX_SIGNER_COPY.viewSigned : TOOLBOX_SIGNER_COPY.openToSign,
        signedCount: signatures.filter(isSigned).length,
        recipientCount: signatures.length,
      },
    })
  }
  const weekKeys = [...new Set(entries.map((entry) => entry.week).filter(Boolean))].sort().reverse()
  const weekDayKey = text(input.weekDayKey) || weekKeys[0] || null
  const openCount = entries.filter((entry) => entry.row.canSign).length
  return {
    weeks: weekKeys.map((dayKey) => ({ dayKey, label: englishDayKeyText(dayKey, 'dayShortMonthYear') })),
    weekDayKey,
    title: TOOLBOX_SIGNER_COPY.listTitle,
    emptyTitle: TOOLBOX_SIGNER_COPY.emptyTitle,
    emptyMessage: TOOLBOX_SIGNER_COPY.emptyMessage,
    // An issue with no stored week is never hidden by a chosen week.
    rows: entries.filter((entry) => !weekDayKey || !entry.week || entry.week === weekDayKey).map((entry) => entry.row),
    assigned: entries
      .map((entry, index) => ({ ...entry, index }))
      .sort((a, b) => b.issuedAt - a.issuedAt || a.index - b.index)
      .map((entry) => entry.row),
    openCount,
    bannerCount: openCount,
    bannerText: openCount > 0 ? `${openCount} toolbox talk${openCount === 1 ? '' : 's'} to sign` : '',
  }
}

// MARK: - Scheduled talks

export const TOOLBOX_SCHEDULED_COPY = { title: 'Scheduled Toolbox Talks', emptyText: 'No scheduled toolbox talks.' } as const

/** The talks waiting for their publish time, the soonest first, as the phones list them. */
export function toolboxScheduledTalks(input: {
  issues: ReadonlyArray<ToolboxIssueRow>
  talks?: ReadonlyArray<ToolboxTalkRow> | null
  libraryTalks?: ReadonlyArray<ToolboxTalkRow> | null
  ramsDocuments?: ReadonlyArray<ToolboxRamsRow> | null
  nowMs: number
  timeZone?: string | null
}): {
  title: string
  emptyText: string
  rows: { issueId: string; title: string; whenText: string; recipientsText: string; recipientUserIds: string[] }[]
} {
  const zone = zoneOrLondon(input.timeZone)
  const rows = (input.issues || [])
    .map((issue, index) => ({ issue, index, at: instant(issue.publishAtMs) ?? 0 }))
    .filter((entry) => toolboxIssueIsScheduled(entry.issue, input.nowMs))
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map(({ issue, at }) => {
      const recipients = [...(issue.recipientUserIds || [])]
      return {
        issueId: issue.id,
        title: toolboxIssueTitle({ issue, talks: input.talks, libraryTalks: input.libraryTalks, ramsDocuments: input.ramsDocuments }),
        whenText: `Scheduled for ${englishInstantStampText(new Date(at), zone)}`,
        recipientsText: `${recipients.length} recipient${recipients.length === 1 ? '' : 's'}`,
        recipientUserIds: recipients,
      }
    })
  return { ...TOOLBOX_SCHEDULED_COPY, rows }
}

// MARK: - Reminding people who have not signed

/** The two apps word the reminder differently today; one text for both is an owner question (23 Dec). */
export const TOOLBOX_REMINDER_COPY = {
  phone: { title: 'Toolbox Talk Reminder', message: '{title} is still awaiting your signature.' },
  web: { title: 'Toolbox talk reminder', message: 'Please sign “{title}”.' },
} as const

export const TOOLBOX_REMINDER_DEFAULT_TITLE = 'H&S sign-off'

/** The name a reminder uses: the talk's stored title, else the RAMS document's, else "H&S sign-off". */
export function toolboxReminderTalkTitle(input: {
  issue: Pick<ToolboxIssueRow, 'talkId' | 'ramsDocumentId'>
  talks?: ReadonlyArray<ToolboxTalkRow> | null
  ramsDocuments?: ReadonlyArray<ToolboxRamsRow> | null
}): string {
  return (
    text(rowById(input.talks, input.issue?.talkId)?.title) ||
    text(rowById(input.ramsDocuments, input.issue?.ramsDocumentId)?.title) ||
    TOOLBOX_REMINDER_DEFAULT_TITLE
  )
}

export type ToolboxReminder = {
  /** The people asked again, as stored on their signature rows (the sender's own unsigned row is stamped too). */
  pendingUserIds: string[]
  /**
   * Field-path updates inside each person's own `signatureRecords` entry, all in one `update`: its `id`, `issueId`,
   * `userId` and `reminderSentAt`, one path each. Never the whole entry, its status, read mark, signature or time.
   */
  fieldWrites: { fieldPath: [string, string, string]; value: unknown }[]
  /** The same rows for one `arrayUnion` onto `signatures` in that `update`, for builds that read only the list. */
  arrayRows: Record<string, unknown>[]
  /** Written as SDK Timestamps: a `fieldWrites` value whose path ends in one of these, and that field of each array row. */
  timestampFields: ['reminderSentAt']
  /** One inbox row per person still to sign, never the sender (`toolboxTalkRecipients`): the "reminded N" count. */
  notices: {
    type: 'hs_toolbox_reminder'
    title: string
    message: string
    userId: string
    relatedId: string | null
    catalogue: 'projects' | 'smallWorks'
  }[]
}

/** What a reminder writes in the signer's own entry; everything else there belongs to their signature. */
const REMINDER_ENTRY_FIELDS = ['id', 'issueId', 'userId', 'reminderSentAt'] as const

/**
 * "Remind pending" on one issue: who is asked again, the stamp on each of their rows and their notices (§13
 * `hs_toolbox_reminder`; they open the job's Health & safety). Never someone who signed it under another of their ids
 * (`toolboxRowsStillToSign`). Nothing for a scheduled issue, or when everyone signed.
 *
 * Someone who signs after the rows given here were read keeps their signature: their entry's status, image and time are
 * never written, and a later whole-list save does not touch the entry (`healthSafetyDocumentWriteFields`). No
 * transaction is needed; at worst they get one reminder too many.
 */
export function toolboxTalkReminder(input: {
  issue: Pick<ToolboxIssueRow, 'id' | 'publishAtMs'>
  signatures: ReadonlyArray<ToolboxSignatureRow>
  talkTitle: string
  sender: Parameters<typeof toolboxTalkRecipients>[1]
  roster: Parameters<typeof toolboxTalkRecipients>[2]
  jobId: string
  jobCollection: 'projects' | 'smallWorks'
  nowMs: number
  words?: keyof typeof TOOLBOX_REMINDER_COPY | null
}): ToolboxReminder {
  const issueKey = normalizeDocumentId(input.issue?.id)
  const pending =
    !issueKey || toolboxIssueIsScheduled(input.issue, input.nowMs)
      ? []
      : toolboxRowsStillToSign((input.signatures || []).filter((row) => normalizeDocumentId(row.issueId) === issueKey), input.roster)
  const copy = TOOLBOX_REMINDER_COPY[input.words === 'web' ? 'web' : 'phone']
  const pendingUserIds = pending.map((row) => row.userId)
  const stamps = pending.flatMap(
    (row) =>
      healthSafetySignatureWriteFields({
        issueId: row.issueId,
        userId: row.userId,
        signatureId: row.id,
        status: 'pending',
        readConfirmed: false,
        reminderSentAt: input.nowMs,
      }) ?? []
  )
  return {
    pendingUserIds,
    fieldWrites: stamps.flatMap(({ fieldPath: [field, key], value }) =>
      REMINDER_ENTRY_FIELDS.map((name) => ({ fieldPath: [field, key, name] as [string, string, string], value: value[name] }))
    ),
    arrayRows: stamps.map((stamp) => stamp.arrayRow),
    timestampFields: ['reminderSentAt'],
    notices: toolboxTalkRecipients(pendingUserIds, input.sender, input.roster).map((userId) => ({
      type: 'hs_toolbox_reminder',
      title: copy.title,
      message: copy.message.split('{title}').join(input.talkTitle),
      userId,
      relatedId: notificationRelatedIdFor('hs_toolbox_reminder', input.jobId),
      catalogue: input.jobCollection,
    })),
  }
}
