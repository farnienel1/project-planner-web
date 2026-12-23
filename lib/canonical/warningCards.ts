/**
 * §5 Warnings (Android P63, P64): what each Warnings card says, the one unbooked card per day, what Dismiss writes and
 * what the admins are told. Moved from web (`lib/warnings/warningDismissRequest.ts`, `unbookedLabourWarnings.ts`,
 * `dismissedWarningStorage.ts` and the card markup) with web's words. Colours, icons and links stay in each app.
 *
 * Dismiss never approves and never deletes a booking, and deleting one booking of a clash never dismisses the clash
 * (owner decision 20 Dec, row 16).
 */

import {
  CLASH_FULL_DAY_WINDOW,
  clashDurationText,
  clashEntryOverlapMinutes,
  clashEntryTimeText,
  clashEntryTitle,
  clashOverlapAnalysis,
  clashPlacesWord,
  type ClashCardEntry,
} from './clashTimeline'
import { englishDayKeyText } from './englishText'
import { formatClockMinutes } from './engine'
import { LEAVE_CLASH_WARNING_TITLE, LEAVE_COVER_WARNING_TITLE, type LeaveCoverageRow } from './leaveCoverage'
import type { MaterialCutOffWarningRow } from './materialCutOffWarnings'
import { notificationRelatedIdFor } from './recordsDocuments'
import { clashResolutionKey, isWarningActive, normalizeDocumentId, warningResolutionWriteFields } from './scheduleSources'
import { qualificationDismissKey, type QualificationExpiryRow, type UnverifiedOperativeRow } from './warningRows'
import type { WarningSeverity } from './warningSeverity'
import { writeMetadataFields } from './writeMetadata'

// MARK: - Titles, labels and small words

export type WarningCardKind = 'operativeClash' | 'managerClash' | 'unbooked' | 'leave' | 'materials' | 'qualification' | 'unverified'
/** Every card Dismiss asks about first. An expired qualification has its own Dismiss (`qualificationDismissWriteFields`). */
export type WarningDismissKind = Exclude<WarningCardKind, 'qualification'>

export const OPERATIVE_CLASH_WARNING_TITLE = 'Operative booking clash'
export const MANAGER_CLASH_WARNING_TITLE = 'Manager booking clash'
/** Owner decision 23 Dec: an admin's own clash says so, on the card, in the question and in the notice. */
export const ADMIN_CLASH_WARNING_TITLE = 'Admin booking clash'
export const UNBOOKED_LABOUR_WARNING_TITLE = 'Unbooked labour'
export const UNVERIFIED_OPERATIVE_WARNING_TITLE = 'Unverified operative'

/** The Dismiss question, word for word on every app. */
export const WARNING_DISMISS_COPY = {
  title: 'Dismiss this warning?',
  body: 'Are you sure you would like to dismiss this warning? Any warnings that are dismissed will not reappear again.',
  notice:
    'All admins will get a notification with who dismissed it and what was dismissed. It also appears in the notification centre on Home.',
  confirm: 'Dismiss permanently',
  confirming: 'Dismissing…',
  cancel: 'Keep warning',
  button: 'Dismiss',
  failed: 'Could not dismiss this warning. Try again.',
} as const

/** The kind of warning named in the admins' notice. */
export const WARNING_DISMISS_TYPE_LABELS: Record<WarningDismissKind, string> = {
  operativeClash: OPERATIVE_CLASH_WARNING_TITLE,
  managerClash: MANAGER_CLASH_WARNING_TITLE,
  unbooked: UNBOOKED_LABOUR_WARNING_TITLE,
  leave: 'Annual leave',
  materials: 'Materials cut-off',
  unverified: 'Operative not verified',
}

export const WARNING_CARD_ACTION_LABELS = {
  bookDay: 'Book labour for this day',
  openDailyOverview: 'Open daily overview',
  annualLeave: 'Annual leave',
  approveClash: 'Approve for weekly report',
  showTimeline: 'Show full timeline',
  hideTimeline: 'Hide full timeline',
  openMaterials: 'Open materials',
  openOperative: 'Open operative',
} as const

/** Hours on a Warnings card, to the nearest half hour: "8", "3.5". */
export function warningHoursText(hours: number): string {
  const rounded = Math.round(hours * 2) / 2
  if (Math.abs(rounded - Math.trunc(rounded)) < 0.01) return String(Math.trunc(rounded))
  return rounded.toFixed(1)
}

/** "Tue 17 Nov 2026" for the Dismiss question and the notice; '' for a blank or broken day. */
export function warningDismissDayText(dayKey: unknown): string {
  const key = typeof dayKey === 'string' ? dayKey.trim() : ''
  const day = englishDayKeyText(key, 'shortWeekdayDayShortMonth')
  return day ? `${day} ${englishDayKeyText(key, 'dayShortMonthYear').split(' ').pop()}` : ''
}

const rangeText = (range: { start: number; end: number }) => `${formatClockMinutes(range.start)}–${formatClockMinutes(range.end)}`
const missingBadge = (hours: number) => `−${warningHoursText(hours)}h`

/** Each key once, compared without case; blanks dropped; the first spelling kept. */
export function uniqueResolutionKeys(keys: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of Array.isArray(keys) ? keys : []) {
    const key = String(raw ?? '').trim()
    if (!key || seen.has(normalizeDocumentId(key))) continue
    seen.add(normalizeDocumentId(key))
    out.push(key)
  }
  return out
}

// MARK: - The cards

export type UnbookedCardPerson = { id: string; operativeName: string; missingHours: number }

export type WarningCardInput =
  | { kind: 'operativeClash'; personName: string; dayKey: string; entries: ReadonlyArray<ClashCardEntry> }
  | {
      kind: 'managerClash'
      /** A manager clash only: the person's level (`managerClashRows` `personLevel`, `permissionLevelOf`). */
      personLevel?: string | null
      personName: string
      dayKey: string
      entries: ReadonlyArray<ClashCardEntry>
    }
  | { kind: 'unbooked'; dayKey: string; people: ReadonlyArray<UnbookedCardPerson> }
  | {
      kind: 'leave'
      row: Pick<
        LeaveCoverageRow,
        'kind' | 'title' | 'personName' | 'dayKey' | 'leaveLabel' | 'leaveSlot' | 'message' | 'clashes' | 'workingWindow' | 'missing' | 'missingHours'
      >
    }
  | { kind: 'materials'; row: Pick<MaterialCutOffWarningRow, 'title' | 'projectLabel' | 'message'> }
  | { kind: 'qualification'; row: Pick<QualificationExpiryRow, 'title' | 'message' | 'daysUntilExpiry'> }
  | { kind: 'unverified'; row: Pick<UnverifiedOperativeRow, 'message'> }

/** A run of words; `strong` is shown bold. */
export type WarningCardText = { text: string; strong: boolean }

export type WarningCard = {
  kind: WarningCardKind
  title: string
  severity: WarningSeverity
  /** "HIGH", "MEDIUM", "LOW". */
  severityLabel: string
  /** The card's sentence, in runs; `sentenceText` is the same words in one piece. */
  sentence: WarningCardText[]
  sentenceText: string
  /** The day on the card; null on a card with no day of its own. */
  dayText: string | null
  /** The person or people the card is about. */
  people: Array<{ id: string | null; name: string; subtitle: string; badge: string | null }>
  /** A clash's overlap: "2.5h overlap", "07:30–10:00", "up to 3 at once" (only above two). */
  overlap: { text: string; window: string | null; peak: string | null } | null
  /** A clash's bookings, in the order given. */
  entries: Array<{ bookingId: string; jobNumber: string | null; title: string; time: string; clashing: string }>
  /** A booking during leave: one line per booking that overlaps it. */
  lines: WarningCardText[][]
  /** The quiet line at the foot of the words. */
  note: string | null
  /** The main button, for a viewer who may schedule: "Book labour for this day", "Book the PM". */
  bookLabel: string | null
  /** False only for a qualification that has not expired yet. */
  dismissible: boolean
}

const plainText = (text: string): WarningCardText => ({ text, strong: false })
const strongText = (text: string): WarningCardText => ({ text, strong: true })

function card(
  kind: WarningCardKind,
  title: string,
  severity: WarningSeverity,
  sentence: WarningCardText[],
  rest: Partial<WarningCard> = {}
): WarningCard {
  return {
    kind,
    title,
    severity,
    severityLabel: severity.toUpperCase(),
    sentence,
    sentenceText: sentence.map((run) => run.text).join(''),
    dayText: null,
    people: [],
    overlap: null,
    entries: [],
    lines: [],
    note: null,
    bookLabel: null,
    dismissible: true,
    ...rest,
  }
}

/** "Operative booking clash", "Manager booking clash", or "Admin booking clash" for a manager clash of an admin. */
export function clashWarningTitle(kind: 'operativeClash' | 'managerClash', personLevel?: string | null): string {
  return kind === 'managerClash' && personLevel === 'admin' ? ADMIN_CLASH_WARNING_TITLE : WARNING_DISMISS_TYPE_LABELS[kind]
}

/** P64 (a): one Warnings card's title, priority and words. */
export function warningCard(input: WarningCardInput): WarningCard {
  switch (input.kind) {
    case 'operativeClash':
    case 'managerClash': {
      const analysis = clashOverlapAnalysis(input.entries)
      const dayText = englishDayKeyText(input.dayKey, 'shortWeekdayDayShortMonth')
      const timed = analysis.startMinutes != null && analysis.endMinutes != null
      return card(
        input.kind,
        clashWarningTitle(input.kind, input.kind === 'managerClash' ? input.personLevel : null),
        input.kind === 'operativeClash' ? 'high' : 'medium',
        [strongText(input.personName), plainText(` is booked in ${clashPlacesWord(input.entries.length)} places on ${dayText}.`)],
        {
          dayText,
          people: [{ id: null, name: input.personName, subtitle: dayText, badge: null }],
          overlap: {
            text: `${clashDurationText(analysis.minutes)} overlap`,
            window: timed ? rangeText({ start: analysis.startMinutes!, end: analysis.endMinutes! }) : null,
            peak: analysis.peak > 2 ? `up to ${analysis.peak} at once` : null,
          },
          entries: input.entries.map((entry) => ({
            bookingId: entry.managerBookingId || entry.bookingId,
            jobNumber: entry.jobNumber || null,
            title: clashEntryTitle(entry),
            time: clashEntryTimeText(entry),
            clashing: `${clashDurationText(clashEntryOverlapMinutes(entry, CLASH_FULL_DAY_WINDOW, analysis))} clashing`,
          })),
          note: "Approve if it's intentional and it'll be noted on the weekly report.",
        }
      )
    }
    case 'unbooked': {
      const dayText = englishDayKeyText(input.dayKey, 'dayMonthYear')
      const count = input.people.length
      return card(
        'unbooked',
        UNBOOKED_LABOUR_WARNING_TITLE,
        'high',
        [plainText(`${count} ${count === 1 ? 'person is' : 'people are'} not booked on `), strongText(dayText), plainText('.')],
        {
          dayText,
          people: input.people.map((person) => ({
            id: person.id,
            name: person.operativeName,
            subtitle: UNBOOKED_LABOUR_WARNING_TITLE,
            badge: missingBadge(person.missingHours),
          })),
          bookLabel: WARNING_CARD_ACTION_LABELS.bookDay,
        }
      )
    }
    case 'leave': {
      const { row } = input
      const during = row.kind === 'leave_clash'
      const dayText = englishDayKeyText(row.dayKey, 'dayMonthYear')
      return card(
        'leave',
        row.title || (during ? LEAVE_CLASH_WARNING_TITLE : LEAVE_COVER_WARNING_TITLE),
        during ? 'high' : 'medium',
        [plainText(row.message)],
        {
          dayText,
          people: [
            {
              id: null,
              name: row.personName,
              subtitle: `${row.leaveLabel} annual leave · ${dayText}`,
              badge: during ? null : missingBadge(row.missingHours),
            },
          ],
          lines: during
            ? (row.clashes ?? []).map((clash) => [
                strongText(clash.label),
                plainText(` ${rangeText(clash)} overlaps leave ${rangeText({ start: clash.overlapStart, end: clash.overlapEnd })}`),
              ])
            : [],
          note:
            !during && row.workingWindow
              ? `Working half: ${rangeText(row.workingWindow)} · Not booked: ${(row.missing ?? []).map(rangeText).join(', ')}`
              : null,
          bookLabel: during ? null : `Book the ${row.leaveSlot === 'PM' ? 'AM' : 'PM'}`,
        }
      )
    }
    case 'materials':
      return card('materials', input.row.title, 'low', [plainText(input.row.message)], {
        lines: [[strongText(input.row.projectLabel)]],
        note: 'Managers should confirm material lists with site teams.',
      })
    case 'qualification': {
      const expired = input.row.daysUntilExpiry < 0
      return card('qualification', input.row.title, 'low', [plainText(input.row.message)], {
        note: expired ? 'Dismissing hides this on web and iOS until a new expiry date is saved.' : null,
        dismissible: expired,
      })
    }
    case 'unverified':
      return card('unverified', UNVERIFIED_OPERATIVE_WARNING_TITLE, 'low', [plainText(input.row.message)])
  }
}

// MARK: - Dismiss

export type WarningDismissInput =
  | {
      kind: 'operativeClash'
      /** The group's own key (`operativeClashGroups`). */
      resolutionKey: string
      /** Every overlapping pair of the group. */
      pairs?: ReadonlyArray<{ bookingAId: string; bookingBId: string }> | null
      personName: string
      dayKey: string
      entries: ReadonlyArray<ClashCardEntry>
    }
  | {
      kind: 'managerClash'
      /** As on the card. */
      personLevel?: string | null
      resolutionKey: string
      personName: string
      dayKey: string
      entries: ReadonlyArray<ClashCardEntry>
    }
  | { kind: 'unbooked'; dayKey: string; people: ReadonlyArray<{ id: string; operativeName: string }> }
  | { kind: 'leave'; row: Pick<LeaveCoverageRow, 'id' | 'title' | 'personName' | 'dayKey' | 'message' | 'missing' | 'missingHours'> }
  | { kind: 'materials'; row: Pick<MaterialCutOffWarningRow, 'id' | 'title' | 'projectLabel' | 'message'> }
  | { kind: 'unverified'; row: Pick<UnverifiedOperativeRow, 'id' | 'message'> }

export type WarningDismissRequest = {
  kind: WarningDismissKind
  /** The warning's own name in the notice; the kind's label (`WARNING_DISMISS_TYPE_LABELS`), a clash's title. */
  label: string
  /** `warningResolutions` keys, each once without case, stored case kept. The first is the notice's related id. */
  keys: string[]
  /** Heading of the question's summary box. */
  title: string
  /** The summary, and the notice's detail. */
  detail: string
}

/**
 * P64 (d): the keys that dismiss one clash. An operative cluster needs every overlapping pair's key as well as its own,
 * because `isClashGroupApproved` hides it only once every pair is resolved; two bookings give one key.
 */
export function clashDismissKeys(clash: {
  resolutionKey: string
  pairs?: ReadonlyArray<{ bookingAId: string; bookingBId: string }> | null
}): string[] {
  return uniqueResolutionKeys([
    clash.resolutionKey,
    ...(clash.pairs ?? []).map((pair) => clashResolutionKey({ bookingAId: pair.bookingAId, bookingBId: pair.bookingBId })),
  ])
}

function clashPlacesText(entries: ReadonlyArray<ClashCardEntry>): string {
  return entries
    .map((entry) => (entry.jobNumber ? (entry.siteName ? `${entry.jobNumber} (${entry.siteName})` : entry.jobNumber) : clashEntryTitle(entry)))
    .join(' · ')
}

/** P64 (b), (d): what dismissing one card writes, and the words of the question and the notice. */
export function warningDismissRequest(input: WarningDismissInput): WarningDismissRequest {
  switch (input.kind) {
    case 'operativeClash':
    case 'managerClash': {
      const title = clashWarningTitle(input.kind, input.kind === 'managerClash' ? input.personLevel : null)
      const overlap = clashDurationText(clashOverlapAnalysis(input.entries).minutes)
      return {
        kind: input.kind,
        label: title,
        keys: clashDismissKeys(input),
        title,
        detail: `${input.personName} on ${warningDismissDayText(input.dayKey)}: ${title}. ${clashPlacesText(input.entries)}. ${overlap} overlap.`,
      }
    }
    case 'unbooked': {
      const title = UNBOOKED_LABOUR_WARNING_TITLE
      const names = input.people.map((person) => person.operativeName).filter(Boolean).join(', ')
      const count = input.people.length
      return {
        kind: 'unbooked',
        label: WARNING_DISMISS_TYPE_LABELS.unbooked,
        keys: uniqueResolutionKeys(input.people.map((person) => person.id)),
        title,
        detail: `${title} on ${warningDismissDayText(input.dayKey)}: ${names}. ${count} ${count === 1 ? 'person is' : 'people are'} not booked.`,
      }
    }
    case 'leave': {
      const { row } = input
      const gap = (row.missing ?? []).map(rangeText).join(', ')
      const missing = gap ? `Missing ${gap} (${warningHoursText(row.missingHours)}h). ` : ''
      return {
        kind: 'leave',
        label: WARNING_DISMISS_TYPE_LABELS.leave,
        keys: uniqueResolutionKeys([row.id]),
        title: row.title,
        detail: `${row.personName} on ${warningDismissDayText(row.dayKey)}: ${row.title}. ${missing}${row.message}`,
      }
    }
    case 'materials':
      return {
        kind: 'materials',
        label: WARNING_DISMISS_TYPE_LABELS.materials,
        keys: uniqueResolutionKeys([input.row.id]),
        title: input.row.title,
        detail: `${input.row.title}: ${input.row.projectLabel}. ${input.row.message}`,
      }
    case 'unverified':
      return {
        kind: 'unverified',
        label: WARNING_DISMISS_TYPE_LABELS.unverified,
        keys: uniqueResolutionKeys([input.row.id]),
        title: UNVERIFIED_OPERATIVE_WARNING_TITLE,
        detail: `${UNVERIFIED_OPERATIVE_WARNING_TITLE}. ${input.row.message}`,
      }
  }
}

export type WarningWrite = {
  /** `warningResolutions` or `dismissedWarnings`, under the organisation. */
  collection: 'warningResolutions' | 'dismissedWarnings'
  documentId: string
  set: Record<string, unknown>
  /** Set to the SDK server time by the app; never in `set`. */
  serverTimeFields: string[]
  merge: boolean
}

/**
 * The `warningResolutions` documents one Dismiss writes, together or not at all (one batch): one per key, keys that
 * differ only in case once, blanks dropped. A key somebody already resolved (`resolvedWarningKeys`) is left as stored, so
 * a dismissal never turns an approval into a dismissal; it is matched as every reader matches it (`isWarningActive`:
 * without case, and a booking pair in either order, as pair keys were written before 1.53.0).
 * Empty: every key is resolved already, nothing to write. Null: it cannot be dismissed (no key, a key still to write
 * that cannot be a document id, or nobody signed in).
 */
export function warningDismissWrites(input: {
  keys: ReadonlyArray<string>
  resolvedKeys?: ReadonlyArray<string> | null
  dismissedByUserId: string
  platform: string
}): WarningWrite[] | null {
  const keys = uniqueResolutionKeys(input?.keys)
  if (keys.length === 0 || !String(input.dismissedByUserId ?? '').trim()) return null
  const out: WarningWrite[] = []
  for (const key of keys) {
    if (!isWarningActive({ resolutionKey: key }, { resolvedKeys: [...(input.resolvedKeys ?? [])] })) continue
    const write = warningResolutionWriteFields({ resolutionKey: key, status: 'dismissed', resolvedByUserId: input.dismissedByUserId })
    if (!write) return null
    out.push({
      collection: 'warningResolutions',
      documentId: write.documentId,
      set: { ...write.fields, ...(writeMetadataFields(input.dismissedByUserId, input.platform) ?? {}) },
      serverTimeFields: ['resolvedAt', 'updatedAt'],
      merge: false,
    })
  }
  return out
}

/**
 * P64 (c): dismissing an expired qualification, straight away and with no notice. The document id is
 * `qualificationDismissKey`, which holds the expiry day, so a renewed certificate warns again. Null without an operative,
 * a qualification, an expiry day or a signed-in person.
 */
export function qualificationDismissWriteFields(input: {
  operativeId: string
  qualificationId: string
  expiryDayKey: string
  dismissedByUserId: string
  platform: string
}): WarningWrite | null {
  const operativeId = String(input?.operativeId ?? '').trim()
  const qualificationId = String(input?.qualificationId ?? '').trim()
  const expiryDayKey = String(input?.expiryDayKey ?? '').trim()
  const dismissedByUserId = String(input?.dismissedByUserId ?? '').trim()
  if (!operativeId || !qualificationId || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDayKey) || !dismissedByUserId) return null
  const dismissKey = qualificationDismissKey(operativeId, qualificationId, expiryDayKey)
  if (dismissKey.includes('/')) return null
  return {
    collection: 'dismissedWarnings',
    documentId: dismissKey,
    set: {
      kind: 'qualification_expired',
      dismissKey,
      operativeId,
      qualificationId,
      expiryDayKey,
      dismissedByUserId,
      ...(writeMetadataFields(dismissedByUserId, input.platform) ?? {}),
    },
    serverTimeFields: ['dismissedAt', 'updatedAt'],
    merge: true,
  }
}

export const WARNING_REMOVED_NOTICE_TYPE = 'warning_removed'

export type WarningRemovedNotice = {
  type: typeof WARNING_REMOVED_NOTICE_TYPE
  title: string
  message: string
  /** §13: the warning's key — the card's first. */
  relatedId: string | null
  /**
   * Every key of the request, sorted, without case: the same for a retry of this dismissal, another for a clash that has
   * grown since. A row id is `notificationDocumentId(`{dedupeKey}|{recipient}`)`. Null when the request has no key: the
   * app then gives the row a new id of its own, so two such notices never share one.
   */
  dedupeKey: string | null
}

/** P64 (e): the admins' "Warning dismissed" row (`companyActivityRecipients`), written only once the dismissal is saved. */
export function warningRemovedNotice(input: {
  actorName: string
  request: Pick<WarningDismissRequest, 'kind' | 'detail'> & Partial<Pick<WarningDismissRequest, 'keys' | 'label'>>
}): WarningRemovedNotice {
  const name = String(input.actorName ?? '').trim() || 'Someone'
  const label = (input.request.label || WARNING_DISMISS_TYPE_LABELS[input.request.kind]).toLowerCase()
  const article = /^[aeiou]/.test(label) ? 'an' : 'a'
  const keys = uniqueResolutionKeys(input.request.keys ?? [])
  return {
    type: WARNING_REMOVED_NOTICE_TYPE,
    title: `Warning dismissed by ${name}`,
    message: `${name} dismissed ${article} ${label} warning. Dismissed warnings do not reappear.\n\n${input.request.detail}`,
    relatedId: notificationRelatedIdFor(WARNING_REMOVED_NOTICE_TYPE, keys[0] ?? ''),
    dedupeKey: keys.length > 0 ? `warningRemoved|${keys.map((key) => normalizeDocumentId(key)).sort().join(',')}` : null,
  }
}

// MARK: - One unbooked card per day

/**
 * P64 (b): the unbooked rows (`unbookedLabourRows`) as one card per organisation day, earliest first, people by name.
 * Dismissing the card (`dismiss`) clears every row of that day and no other.
 */
export function unbookedWarningDays<T extends UnbookedCardPerson & { dayKey: string }>(
  rows: ReadonlyArray<T>
): Array<{ dayKey: string; people: T[]; card: WarningCard; dismiss: WarningDismissRequest }> {
  const byDay = new Map<string, T[]>()
  for (const row of Array.isArray(rows) ? rows : []) {
    const people = byDay.get(row.dayKey)
    if (people) people.push(row)
    else byDay.set(row.dayKey, [row])
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dayKey, unsorted]) => {
      const people = [...unsorted].sort((a, b) => a.operativeName.localeCompare(b.operativeName))
      return {
        dayKey,
        people,
        card: warningCard({ kind: 'unbooked', dayKey, people }),
        dismiss: warningDismissRequest({ kind: 'unbooked', dayKey, people }),
      }
    })
}
