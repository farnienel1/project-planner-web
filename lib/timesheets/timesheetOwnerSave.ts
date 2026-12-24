/**
 * The person's own saves on web: the rulebook's `timesheetOwnerSign` and `timesheetEntryDraft` with web's `TimesheetDraft`
 * (Dates for the instants). No rule here.
 */
import type { Booking, User } from '@/types'
import {
  timesheetEntryChangeWarning,
  timesheetEntryDraft,
  timesheetOwnerEntriesNext,
  timesheetOwnerSignNext,
  type TimesheetEntryDraftInput,
} from '@/lib/canonical'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { userTimesheetSelfSigned } from '@/lib/timesheets/timesheetApprovalPolicy'
import { signedTimesheetBookingDocuments, signedTimesheetLiveLines } from '@/lib/timesheets/timesheetBookingChanges'
import type { TimesheetDraft } from '@/lib/timesheets/timesheetDraft'
import type { TimesheetPayrollLineItem } from '@/lib/timesheets/timesheetPayrollCollector'

type Roster = ReadonlyArray<User>
type RuleSheet = Record<string, unknown>

/** `timesheetOwnerSignNext`: the draft the person's signature saves. */
export function ownerSignedDraft(input: {
  draft: TimesheetDraft
  name: string
  signature: string
  signedAt: Date
  lines: ReadonlyArray<TimesheetPayrollLineItem>
  bookings: ReadonlyArray<Booking>
  managerSiteBookings: ReadonlyArray<ManagerSiteBooking>
  timeZone: string | undefined
  subject: User
  users: Roster
}): TimesheetDraft {
  const next = timesheetOwnerSignNext({
    sheet: input.draft as unknown as RuleSheet,
    signedAtMs: input.signedAt.getTime(),
    signedByName: input.name,
    signatureImageBase64: input.signature,
    liveLines: signedTimesheetLiveLines(input.lines),
    liveBookings: signedTimesheetBookingDocuments(input.bookings, input.managerSiteBookings, input.timeZone),
    selfSigned: userTimesheetSelfSigned(input.subject, input.users),
  })
  return { ...next, operativeSignedAt: input.signedAt, operativeSignedBookingsSignedAt: input.signedAt } as unknown as TimesheetDraft
}

/** `timesheetOwnerEntriesNext`: the draft after the person's price work or expense change, its signature off when signed. */
export function draftAfterEntryChange(before: TimesheetDraft, next: TimesheetDraft, subject: User, users: Roster): TimesheetDraft {
  return timesheetOwnerEntriesNext({
    before: before as unknown as RuleSheet,
    sheet: next as unknown as RuleSheet,
    selfSigned: userTimesheetSelfSigned(subject, users),
  }).sheet as unknown as TimesheetDraft
}

/** `timesheetEntryChangeWarning`: what to say before such a change, or null when nothing would be taken off. */
export function entryChangeWarning(draft: TimesheetDraft, subject: User, users: Roster): string | null {
  return timesheetEntryChangeWarning(draft as unknown as RuleSheet, { selfSigned: userTimesheetSelfSigned(subject, users) })
}

/**
 * The page's saves that have no answer yet. A signature waits for them (1.167.0): the rulebook compares the stored sheet
 * with what this page loaded and what it signs, and an earlier edit of their own still on its way is neither.
 */
export function savesInFlight() {
  const open = new Set<Promise<unknown>>()
  /** The save itself, given back; a failed one counts as answered. */
  const track = <T>(save: Promise<T>): Promise<T> => {
    open.add(save)
    const answered = () => void open.delete(save)
    save.then(answered, answered)
    return save
  }
  return {
    track,
    /**
     * 1.171.0: `save` once every save made before it has its answer, so it is compared with the sheet as those left it. A
     * line manager who approves something and declines it straight away was otherwise refused for their own first press.
     */
    inTurn: <T>(save: () => Promise<T>): Promise<T> => track(Promise.allSettled([...open]).then(save)),
    /** Whether one has no answer yet. */
    waiting: (): boolean => open.size > 0,
    async answered(): Promise<void> {
      while (open.size > 0) await Promise.allSettled([...open])
    },
  }
}

type DraftPriceWork = TimesheetDraft['priceWorkEntries'][number]
type DraftExpense = TimesheetDraft['expenseEntries'][number]

/** `timesheetEntryDraft` as web's entry, or null while something on the form is missing (`errors` says what). */
export function entryFromForm(form: TimesheetEntryDraftInput): {
  priceWork?: DraftPriceWork
  expense?: DraftExpense
  errors: ReturnType<typeof timesheetEntryDraft>['errors']
  ready: boolean
} {
  const { entry, errors } = timesheetEntryDraft(form)
  if (!entry) return { errors, ready: false }
  const dates = Object.fromEntries(
    ['startDate', 'endDate', 'date'].filter((key) => typeof entry[key] === 'number').map((key) => [key, new Date(entry[key] as number)])
  )
  const row = { ...entry, ...dates }
  return form.kind === 'priceWork'
    ? { priceWork: row as unknown as DraftPriceWork, errors, ready: true }
    : { expense: row as unknown as DraftExpense, errors, ready: true }
}
