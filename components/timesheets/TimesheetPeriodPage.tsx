/**
 * iOS parity source: Views/InvoicingView.swift MyTimesheetView + SignTimesheetView +
 * OperativeTimesheetReviewView (sign, extras, payment box, manager ticks).
 */
'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { mineChangedKey, useMineChangedStore } from '@/lib/timesheets/mineChangedStore'
import { periodStartKey } from '@/lib/timesheets/paymentRunCopy'
import { feedback } from '@/lib/feedbackSounds/feedback'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import { lineManagerRosterRows, soleLineManagerName } from '@/lib/timesheets/memberLineManagerLabel'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Booking, Operative, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { userCanWriteBooking } from '@/lib/access/bookingAccess'
import { webJobAccessViewer } from '@/lib/access/readPlan'
import { ownSheetManagerBookings, type StoredTimesheet } from '@/lib/timesheets/ownManagerDays'
import {
  capitalizeDay,
  DEFAULT_MY_SCHEDULE,
  type MyScheduleOptions,
  type OrgInvoicingSettings,
  orgPayrollPolicyForDay,
  type OrgPayrollTimePolicy,
} from '@/lib/settings/organizationSettings'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { formatPaymentPeriodLine, recurringRunDisplaySummary } from '@/lib/timesheets/paymentRunCopy'
import {
  applySelfApprovalIfNoLineManager,
  hoursWarningCopy,
  isTimesheetFullyApproved,
  requiresLineManagerCounterSign,
  SIGNED_OFF_EDIT_NOTE,
  lineManagerUserIds,
  userHasLineManager,
  userTimesheetSelfSigned,
} from '@/lib/timesheets/timesheetApprovalPolicy'
import { applyWeeklyReportOverride } from '@/lib/timesheets/weeklyReportOverride'
import { draftAfterEntryChange, entryChangeWarning, entryFromForm, ownerSignedDraft, savesInFlight } from '@/lib/timesheets/timesheetOwnerSave'
import {
  clearSignedBookingsPending,
  draftBookingChanges,
  storedVersionBookingsChanged,
  draftChangeDetails,
  signedTimesheetSheetFromDraft,
  draftForFigures,
  draftForFiguresWithRebuild,
  draftSignedBookingRecord,
  payrollAsSigned,
  timesheetPersonIds,
} from '@/lib/timesheets/timesheetBookingChanges'
import { BookingsChangedWarning } from '@/components/timesheets/BookingsChangedWarning'
import { TIMESHEET_ADJUSTMENTS_HEADING, timesheetAdjustmentsSummary, timesheetDecisionsApply, timesheetEntryListTitles, timesheetEntryStartDayKey, timesheetLineAmountShown, timesheetRateMissingNote, timesheetReviewerChangesForPerson, type TimesheetReviewerChanges } from '@/lib/canonical'
import { dayKeyInOrganizationZone, TIMESHEET_DOCUMENT_TITLE, TIMESHEET_DOWNLOAD_LABEL, TIMESHEET_GENERATE_LABEL, TIMESHEET_GENERATED_TITLE, TIMESHEET_SHARE_LABEL, TIMESHEET_UTR_BLANK_MESSAGE, SNAPSHOT_BEING_REBUILT_NOTE, SNAPSHOT_BEING_REBUILT_SELF_SIGNED_NOTE, timesheetGenerateButton, organizationOvertimeMultiplier, signedTimesheetActions, SIGNED_TIMESHEET_CHANGED_MESSAGE } from '@/lib/canonical'
import { moneyFieldValue, recordDatesOffCalendar, timesheetNotSavedMessage, timesheetReviewAmountTyped, typedMoney, type TimesheetNotSaved } from '@/lib/canonical'
import { staffAccountRole } from '@/lib/permissions'
import {
  SENSITIVE_EXPORT_OPTION_LABEL,
  canViewSensitiveProfile,
  exportIncludesSensitiveFields,
  seesEveryUserTimesheet,
  timesheetWriterIsReviewer,
  parseTimesheetRevisionDocId,
  timesheetRevisionDocId,
  priceWorkJobNumberText,
  PRICE_WORK_JOB_NUMBER_MAX,
} from '@/lib/canonical'
import { loadTaxIds } from '@/lib/sensitiveProfile/taxIdsService'
import {
  notifyDeclinedEntries,
  notifyTimesheetPendingManagerSignoff,
  notifyTimesheetRevisionToSign,
  notifyTimesheetSignedByManager,
} from '@/lib/timesheets/timesheetNotifications'
import {
  effectiveExpenseAmount,
  effectivePayrollAmount,
  effectivePriceWorkAmount,
  draftTimesheetTotals,
  draftTotalsShown,
  extrasPendingReview,
  isPayrollLineRemoved,
  managerAdjustmentRows,
  draftPayrollLineReview,
  draftStoredExported,
} from '@/lib/timesheets/timesheetAdjustments'
import { timesheetDayKeysForPeriod } from '@/lib/timesheets/timesheetPayrollPolicy'
import {
  collectTimesheetPayroll,
  timesheetHoursRateLine,
  type TimesheetPayrollLineItem,
} from '@/lib/timesheets/timesheetPayrollCollector'
import {
  draftFromFirestoreMap,
  draftToFirestoreMap,
  createTimesheetRevision,
  cancelTimesheetRevisionDraft,
  sendTimesheetRevisionDraft,
  lateExtrasUnreadAfter,
  loadOwnStoredTimesheets,
  loadOwnTimesheetDraft,
  loadTimesheetDraft,
  saveTimesheetDraft,
  timesheetDocId,
  timesheetSourceDocumentId,
  timesheetVersionChain,
} from '@/lib/timesheets/timesheetStorage'
import { earlierVersionCards, timesheetRevisionCopy } from '@/lib/timesheets/timesheetRevisionCopy'
import {
  lineManagerSummary,
  timesheetCorrectionOption,
  timesheetNextStep,
  timesheetRevisionCancelConfirmMessage,
  timesheetRevisionDraftState,
  timesheetRevisionCancelOutcome,
  TIMESHEET_REVIEWER_CANCEL_CHANGES_DONE_MESSAGE,
  TIMESHEET_REVIEWER_CANCEL_CHANGES_LABEL,
  timesheetReviewerCancelChangesConfirmMessage,
  timesheetReviewerCancelChangesOffered,
  timesheetReviewerSessionRecords,
  TIMESHEET_REVISION_DRAFT_REFUSED_MESSAGE,
  TIMESHEET_REVISION_DRAFT_SENT_MESSAGE,
} from '@/lib/canonical'
import { cancelTimesheetReviewerChanges, type TimesheetReviewerUndoResult } from '@/lib/timesheets/timesheetReviewerUndoWrite'
import { TimesheetChangesCard, TimesheetNoticesCard, TimesheetStatusCard, type TimesheetNotice } from '@/components/timesheets/TimesheetClarity'
import {
  TIMESHEET_MAKE_CHANGES_ACTIVE_NOTE,
  TIMESHEET_MAKE_CHANGES_CANCEL_LABEL,
  TIMESHEET_REVISION_REVIEWER_EDIT_NOTE,
  timesheetMakeChangesAction,
  timesheetMakeChangesHelp,
  timesheetRevisionReviewerMayEditBookings,
  timesheetLineReviewActionsAllowed,
  timesheetLabourLineReviewActions,
  timesheetReviewDeleteBookingWarning,
  TIMESHEET_REVIEW_BOOKING_REFUSED_MESSAGE,
  TIMESHEET_REVIEW_BOOKING_NOT_RECORDED_MESSAGE,
  TIMESHEET_ENTRY_DECLINED_WAITING_LABEL,
  TIMESHEET_SIGNATURE_REMOVED_MESSAGE,
  TIMESHEET_REVIEW_CHANGED_MESSAGE,
  TIMESHEET_SIGN_CHANGED_MESSAGE,
  timesheetEntryDeclinedWaiting,
  TIMESHEET_REVIEW_BOOKING_UPDATED_MESSAGE,
  TIMESHEET_REVIEW_EDIT_BOOKING_NOTE,
  TIMESHEET_EARLIER_VERSIONS_LABEL,
  TIMESHEET_ORIGINAL_VERSION_LABEL,
  timesheetSheetIsRevision,
  TIMESHEET_REVISION_DIFFERENCE_UNKNOWN,
  canCreateTimesheetRevision,
  timesheetEarlierVersions,
  timesheetExportedTotal,
  timesheetInvoiceRows,
  readsEveryBooking,
  timesheetLatestVersion,
  timesheetRevisionDue,
  timesheetRevisionLabel,
  type TimesheetVersion,
} from '@/lib/canonical'
import { watchOrgDocument } from '@/lib/firebase/watchOrgQuery'
import { invoiceLinesForTimesheet, invoiceLinesTotal, invoiceRateChangeNotes } from '@/lib/timesheets/timesheetExport'
import { emptyDayRateHistory, type OperativeDayRateHistoryCollection } from '@/lib/timesheets/dayRateHistoryStorage'
import {
  decisionLabel,
  draftWithReviewerRecords,
  emptyTimesheetDraft,
  reviewSelection,
  type TimesheetDraft,
  type TimesheetLateExtra,
  type TimesheetManagerDecision,
} from '@/lib/timesheets/timesheetDraft'
import { buildTimesheetInvoiceHtml, printTimesheetInvoice } from '@/lib/timesheets/invoiceGenerator'
import {
  buildTimesheetInvoicePdfAllLetters,
  timesheetInvoicePdfFileName,
} from '@/lib/timesheets/invoicePdf'
import {
  subjectForUser,
  userIdsSharingEmail,
} from '@/lib/timesheets/timesheetWeekUtils'
import { mergeProjectsAndSmallWorks } from '@/lib/projects/workStatus'
import { SignaturePad } from '@/components/timesheets/SignaturePad'
import { signaturePngSrc } from '@/lib/signature/signatureImage'
import { LoadingSpinner } from '@/components/dashboard/PageShell'
import { formatAbbreviatedDayInZone, formatStampInZone } from '@/lib/orgTime/zoneTime'
import { formatTimesheetHours, overtimeHoursBeyondPaidStandard, overtimeHoursText, paidBookedHours, shownOvertimeRate } from '@/lib/timesheets/timesheetHours'
import { dateFromDayKey, dayKey } from '@/lib/ios-parity/londonTime'
import { HoursTimelinePicker } from '@/components/scheduling/HoursTimelinePicker'
import { confirmCustomHoursBreak, hoursBreakdownForDates } from '@/lib/scheduling/bookingSlotRules'
import {
  bookingIdFromLineId,
  bookingLinesAmount,
  initialHoursChoice,
  payrollLineEdit,
  untouchedHalfDay,
  type PayrollHoursChoice,
} from '@/lib/timesheets/payrollLineBookingLookup'
import { draftAfterAmountEdit } from '@/lib/timesheets/managerReviewSave'
import {
  CLAIM_EVIDENCE_LEGACY_RECEIPT_NOTE,
  EXPENSE_AMOUNT_LABEL,
  PRICE_WORK_AMOUNT_LABEL,
  TIMESHEET_ENTRY_DELETE_CONFIRM_MESSAGE,
  TIMESHEET_ENTRY_DELETE_LABEL,
  TIMESHEET_ENTRY_EDIT_EXPENSE_TITLE,
  TIMESHEET_ENTRY_EDIT_LABEL,
  TIMESHEET_ENTRY_EDIT_PRICE_WORK_TITLE,
  TIMESHEET_ENTRY_SAVE_CHANGES_LABEL,
  canEditTimesheetEntry,
  claimEvidenceCountText,
  parseTimesheetEntries,
  timesheetEvidenceOwnerIds,
  timesheetEvidencePages,
  personIdSet,
  timesheetEntryEvidenceToDelete,
  type PayeClaimEvidence,
  overlappingBookingNote,
  timesheetLineDisplay,
  timesheetLineDisplayOrder,
  timesheetLineShownDeclined,
  timesheetSheetChangedByReviewer,
  agreedManagerSuggestions,
  jobNumberSuggestions,
  personSignatureName,
  currencySymbol,
  formatMoney,
  timesheetLeaveLines,
  timesheetOwnerCanAddExtras,
  timesheetOwnerCanAddLateExtras,
  timesheetEntryEffectiveAmount,
  timesheetLateExtraLabel,
  timesheetLateExtraSignedAmount,
  timesheetLateExtraReviewable,
  timesheetLateExtrasDecidable,
  TIMESHEET_LATE_EXTRA_ADD_CONFIRM_MESSAGE,
  TIMESHEET_LATE_EXTRAS_REVIEWER_MESSAGE,
  timesheetSnapshotNeedsRebuild,
  timesheetSnapshotReady,
  weekdayPaidHours,
} from '@/lib/canonical'
import { useOrganizationCurrency } from '@/lib/stores/organizationDocumentStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { HeldWhileSaving } from '@/components/ui/HeldWhileSaving'
import { ClaimEvidencePicker, EvidenceLinks, resolveEvidenceSlots, slotsFromEvidence, type EvidenceSlot } from '@/components/claims/ClaimEvidencePicker'
import { deleteOwnClaimFiles, discardClaimEvidence, storedFileBytes } from '@/lib/payeClaims/payeClaimsData'
import { PDF_LOAD_FAILED_MESSAGE, loadExportModule } from '@/lib/pdf/loadExportModule'

// Rulebook 1.45.0: the evidence pages after the invoice (pdf-lib loads only when an invoice has evidence).
const appendTimesheetEvidencePages: typeof import('@/lib/payeClaims/payeClaimReportPdf').appendTimesheetEvidencePages = (...args) =>
  loadExportModule(() => import('@/lib/payeClaims/payeClaimReportPdf')).then((module) => module.appendTimesheetEvidencePages(...args))
import { timesheetLeaveLinesForAccount } from '@/lib/timesheets/timesheetLeave'
import type { TimesheetLeaveLine } from '@/lib/canonical'
import { useOrgBankHolidays } from '@/components/annual-leave/useOrgBankHolidays'
import { PayInputsBanner } from '@/components/timesheets/PayInputsBanner'
import { PdfFileButtons } from '@/components/pdf/PdfFileButtons'
import { BriefcaseIcon, CheckCircleIcon, ClockIcon, ReceiptPercentIcon } from '@heroicons/react/24/solid'
import {
  Card,
  Chip,
  DataTable,
  EmptyState,
  IconTile,
  InfoIcon,
  Modal,
  Note,
  PageBand,
  PuButton,
  StatRow,
  WarnIcon,
  type StatItem,
} from '@/components/ui/page'
import {
  TIMESHEET_HISTORY_LOAD_FAILED_MESSAGE,
  TIMESHEET_INPUTS_LOADING_MESSAGE,
  TimesheetInputsNotReadyError,
  withBookingsGate,
  type TimesheetInputsState,
} from '@/lib/timesheets/timesheetInputs'
import type { PayrollTimePolicyState, TimesheetReviewOvertimeStrike } from '@/lib/canonical'
import { afterPrimaryWrite } from '@/lib/client/afterPrimaryWrite'
import { db as firestoreDb } from '@/lib/firebase/config'
import {
  applyTimesheetReviewOvertimeTrim,
  deleteTimesheetReviewBooking,
  planTimesheetReviewOvertimeStrike,
  saveTimesheetReviewBookingEdit,
  timesheetLineBooking,
  type RecordedReviewerEdit,
  type TimesheetReviewSheetRecord,
} from '@/lib/timesheets/timesheetReviewBookingWrite'

function money(value: number, currency: string): string {
  return formatMoney(value, currency)
}

function abbreviatedDate(date: Date, timeZone: string): string {
  return formatAbbreviatedDayInZone(date, timeZone)
}

function signedStamp(date: Date | null | undefined, timeZone: string): string {
  if (!date) return ''
  return formatStampInZone(date, timeZone)
}

/** Review #325 item 8: shown when Sign is pressed before the roster or the operatives catalogue has loaded. */
const TIMESHEET_SIGN_INPUTS_LOADING_MESSAGE = 'Still loading the people and bookings for this timesheet — try again in a moment.'

export function TimesheetPeriodPage({
  subjectUser,
  mode,
  periodStart,
  periodEnd,
  invoicing,
  payrollPolicy,
  payrollPolicyPrior = null,
  payrollPolicyEffectiveFrom = null,
  payrollPolicyState = null,
  bookings,
  managerSiteBookings,
  operatives,
  projects,
  smallWorks,
  timeZone,
  history = emptyDayRateHistory(),
  scheduleOptions = DEFAULT_MY_SCHEDULE,
  payInputs: payInputsProp,
  bookingsLoaded = true,
  bookingsFailed = false,
  heading = 'Timesheet',
  back,
  documentId = null,
}: {
  /**
   * Rulebook 1.79.0: the stored sheet to open first (a Payrun Snapshot cell names the version it reports, which may be
   * filed under another id the person goes by). Missing or not this person's: the usual lookup.
   */
  documentId?: string | null
  payInputs: TimesheetInputsState
  /**
   * Rulebook 1.43.0 (`timesheetSnapshotReady`): the period's bookings (labour and manager site, the whole archive) have
   * arrived. Until then nothing that builds the signed snapshot — signing, counter-signing, invoices, saves — runs.
   */
  bookingsLoaded?: boolean
  /** The bookings could not be loaded. */
  bookingsFailed?: boolean
  /** Page name shown in the band eyebrow (was the nav bar title). */
  heading?: string
  /** The nav bar's existing back control: same label and handler. */
  back?: { label: string; onClick: () => void }
  subjectUser: User
  mode: 'mine' | 'review'
  periodStart: Date
  periodEnd: Date
  invoicing: OrgInvoicingSettings
  payrollPolicy: OrgPayrollTimePolicy
  payrollPolicyPrior?: OrgPayrollTimePolicy | null
  payrollPolicyEffectiveFrom?: string | null
  /** Rulebook 1.19.0: the whole working-hours state; each day is priced under the rules in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  operatives: Operative[]
  projects: Project[]
  smallWorks: Project[]
  timeZone: string
  history?: OperativeDayRateHistoryCollection
  scheduleOptions?: MyScheduleOptions
}) {
  const currency = useOrganizationCurrency()
  const { user: viewer, organization } = useAuthStore()
  const { users, rosterDocuments, rosterDocumentsOrgId } = useOrgUserStore()
  const operativesLoadedOrgId = useOperativeStore((state) => state.operativesLoadedOrgId)
  const operativesLoaded = Boolean(organization?.id) && operativesLoadedOrgId === organization?.id
  // Rulebook 1.43.0 (`timesheetSnapshotReady`): the pay inputs AND the period's bookings. A counter-signature made before
  // the bookings arrived froze a snapshot with no labour lines (the invoice then showed only price work).
  const snapshotState = timesheetSnapshotReady({
    bookingsLoaded,
    bookingsFailed,
    payProfileLoaded: payInputsProp.ready,
    rateHistoryLoaded: payInputsProp.ready,
  })
  const payInputs: TimesheetInputsState = withBookingsGate(payInputsProp, { bookingsLoaded, bookingsFailed })
  const [draft, setDraft] = useState<TimesheetDraft>(emptyTimesheetDraft())
  /** The copy the latest save put on screen. */
  const shownBySave = useRef<TimesheetDraft | null>(null)
  const sourceDocumentId = useRef<string | null>(null)
  // Rulebook 1.55.0 §8: every stored version of this pay run (original, REV 1, …), oldest first.
  const [versionChain, setVersionChain] = useState<TimesheetVersion[]>([])
  // Rulebook 1.9.0 §1: the open sheet is live. A sign-off or edit on another device replaces the draft — unless this
  // screen holds an unsaved edit or an open editor, when it waits and says so (never overwriting what is typed).
  const localEdits = useRef(false)
  const lastPersistAt = useRef(0)
  /** This page itself starts or cancels a revision; it reads the sheet again by itself after that. */
  const ownRevisionWrite = useRef(false)
  // Rulebook 1.9.0 `timesheetChangedFields`: the sheet as loaded (or last saved / refreshed), the base a save diffs.
  // A new object each time the sheet is read from the server, so a save on its way keeps to the one it was made from.
  const sheetRead = useRef<{ base: TimesheetDraft | null }>({ base: null })
  /** The message of a save that failed, until a later save, which holds the same change, worked. */
  const saveError = useRef<string | null>(null)
  const pendingRemote = useRef<TimesheetDraft | null>(null)
  const readAgain = useRef(false)
  const [updatedElsewhere, setUpdatedElsewhere] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 1.43.0 (review r318): the sheet could not be loaded; nothing is saved until Retry loads it (never a blank new sheet).
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [signOpen, setSignOpen] = useState(false)
  const [managerSignOpen, setManagerSignOpen] = useState(false)
  const [signature, setSignature] = useState<string | null>(null)
  const [extraMode, setExtraMode] = useState<'priceWork' | 'expense' | null>(null)
  /** Counts the add / edit forms that were cancelled. */
  const extraFormRound = useRef(0)
  const [editingLineId, setEditingLineId] = useState<string | null>(null)
  const [hoursStart, setHoursStart] = useState('07:30')
  const [hoursEnd, setHoursEnd] = useState('16:00')
  const [hoursBreakRemoved, setHoursBreakRemoved] = useState(false)
  const [hoursOt, setHoursOt] = useState('')
  // Rulebook 1.72.0: the times Edit hours opened with (a Full day with no clock times keeps its slot when unchanged).
  const [hoursInitial, setHoursInitial] = useState<PayrollHoursChoice | null>(null)
  const [removingLine, setRemovingLine] = useState<TimesheetPayrollLineItem | null>(null)
  // Owner answer 23 Nov (#416 Q3): ✕ on an overtime line trims the booking to its standard part, after this confirm.
  const [trimmingOvertime, setTrimmingOvertime] = useState<Extract<TimesheetReviewOvertimeStrike, { kind: 'trim' }> | null>(null)
  // What the overtime rate box showed when Edit hours opened (review of #416: never write a rate nobody changed).
  const [hoursOtOpened, setHoursOtOpened] = useState('')
  const [reviewNotice, setReviewNotice] = useState<string | null>(null)
  // What saves of this sheet could not keep because somebody else changed it meanwhile (`timesheetNotSavedMessage`): said
  // until the person closes it, or saves that same thing after all.
  const [notSaved, setNotSaved] = useState<{ sheet: string; list: TimesheetNotSaved[] }>({ sheet: '', list: [] })
  const notSavedShown = useRef(notSaved)
  const showNotSaved = useCallback((sheet: string, list: TimesheetNotSaved[]) => {
    notSavedShown.current = { sheet, list }
    setNotSaved(notSavedShown.current)
  }, [])
  const notSavedSheet = `${subjectUser.id}|${periodStart.getTime()}`
  const notSavedMessage = notSaved.sheet === notSavedSheet ? timesheetNotSavedMessage(notSaved.list) : null
  // Rulebook 1.76.0 (A1): the reviewer pressed Make changes on a signed-off sheet (nothing is written until they edit).
  // Review of #427 (finding 2): held as the counter-signature it was pressed on, so it ends by itself once that sheet
  // reopens (first change), is signed off again, is exported or another sheet opens.
  const [makingChangesFor, setMakingChangesFor] = useState<number | null>(null)
  const [editingExtra, setEditingExtra] = useState<{
    type: 'expense' | 'priceWork'
    /** Rulebook 1.54.0: a late extra (decided in the review map with `lateExtra`). */
    late?: boolean
    id: string
    title: string
    original: number
  } | null>(null)
  const [editAmount, setEditAmount] = useState('')
  const [editAmountError, setEditAmountError] = useState<string | null>(null)
  const [pendingExtraMode, setPendingExtraMode] = useState<'priceWork' | 'expense' | null>(null)
  // Rulebook 1.45.0 §8: the entry the owner is editing (the add form opens with it).
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null)
  // Rulebook 1.54.0 §8: the add / edit form writes a late extra (`lateExtras`) instead of a signed entry.
  const [lateEditing, setLateEditing] = useState(false)
  const [extrasReviewAlert, setExtrasReviewAlert] = useState(false)
  const [utrWarningOpen, setUtrWarningOpen] = useState(false)
  // Tax ids stay off the invoice unless the person or an admin ticks the box (rulebook).
  const [includeTaxIds, setIncludeTaxIds] = useState(false)
  const [invoiceTaxIds, setInvoiceTaxIds] = useState<{ utrNumber?: string; vatNumber?: string }>({})
  const [invoiceHtml, setInvoiceHtml] = useState<string | null>(null)
  const [invoicePdf, setInvoicePdf] = useState<Uint8Array | null>(null)
  // Rulebook 1.45.0: while the evidence pages are added the invoice cannot be shared yet; the note says what happened.
  const [invoiceEvidenceBusy, setInvoiceEvidenceBusy] = useState(false)
  const [invoiceEvidenceNote, setInvoiceEvidenceNote] = useState<string | null>(null)

  const periodTitle = formatPaymentPeriodLine(periodStart, periodEnd, timeZone)
  const payrollOf = useCallback(
    (managerRows: ManagerSiteBooking[]) =>
      collectTimesheetPayroll({
        user: subjectUser,
        bookings,
        managerSiteBookings: managerRows,
        operatives,
        projects,
        smallWorks,
        periodStart,
        periodEnd,
        payrollPolicy,
        payrollPolicyPrior,
        payrollPolicyEffectiveFrom,
        payrollPolicyState,
        timeZone,
        history,
        scheduleOptions,
        aliasUserIds: userIdsSharingEmail(subjectUser, users),
      }),
    [
      subjectUser,
      users,
      bookings,
      operatives,
      projects,
      smallWorks,
      periodStart,
      periodEnd,
      payrollPolicy,
      payrollPolicyPrior,
      payrollPolicyEffectiveFrom,
      payrollPolicyState,
      timeZone,
      history,
      scheduleOptions,
    ]
  )
  // Every booking there is: what a signed sheet is compared with (1.47.0).
  const livePayroll = useMemo(() => payrollOf(managerSiteBookings), [payrollOf, managerSiteBookings])

  // Rulebook 1.47.0 §8 (`signedTimesheetBookingChanges`): a signed, unexported sheet whose bookings changed is back for
  // signing — the person signs the live bookings again, then the line manager counter-signs again. Exported: frozen.
  const sheetSelfSigned = userTimesheetSelfSigned(subjectUser, users)
  const bookingChange = draftBookingChanges({
    draft,
    lines: livePayroll.lineItems,
    // Review #325: removals are judged from the booking documents themselves, never from the collector's filters.
    bookings,
    managerSiteBookings,
    timeZone,
    personIds: timesheetPersonIds(subjectUser, users, operatives),
    // Third review #325: the person's ids come from the operatives list too, so wait for it (a booking under their
    // operatives row id must never briefly read as removed).
    liveLoaded: bookingsLoaded && !bookingsFailed && operativesLoaded,
    selfSigned: sheetSelfSigned,
    // Rulebook 1.97.0 (owner 29 Nov, (b)): a rate or working-hours change before the counter-signature sends the sheet
    // back to the person — read only once the pay inputs have loaded (the line amounts are then the real pay).
    payLoaded: payInputsProp.ready,
  })
  // Rulebook 1.183.0 §8 (`ownSheetManagerBookings`): on their own timesheet somebody at operative level sees and signs
  // the days booked while they were a manager, and a sheet they have signed keeps the days it was signed with. Everyone
  // who reads every booking, and anyone with no such day in this pay run, has the lines above.
  const ownManagerDays =
    mode === 'mine' && !readsEveryBooking(webJobAccessViewer(viewer)) && livePayroll.lineItems.some((line) => line.id.startsWith('mgr-'))
  const ownSheetsKey = `${organization?.id ?? ''}|${subjectUser.id}|${loadAttempt}`
  const [ownSheets, setOwnSheets] = useState<{ key: string; rows: StoredTimesheet[] | null } | null>(null)
  useEffect(() => {
    if (!ownManagerDays || !organization?.id) return
    let cancelled = false
    loadOwnStoredTimesheets(organization.id, subjectUser.id)
      .catch((err: unknown) => {
        console.warn('[timesheets] own timesheets could not be read; manager days stay off the sheet', err)
        return null
      })
      .then((rows) => {
        if (!cancelled) setOwnSheets({ key: ownSheetsKey, rows })
      })
    return () => {
      cancelled = true
    }
  }, [ownManagerDays, organization?.id, subjectUser.id, ownSheetsKey])
  const ownSheetsAnswered = !ownManagerDays || ownSheets?.key === ownSheetsKey
  const openSheetId = timesheetLatestVersion(versionChain)?.baseDocumentId ?? null
  const waitingForPerson = bookingChange.waitingFor === 'person'
  const sheetManagerBookings = useMemo(
    () =>
      ownManagerDays
        ? ownSheetManagerBookings({
            personId: subjectUser.id,
            draft,
            waitingForPerson,
            stored: ownSheets?.key === ownSheetsKey ? ownSheets.rows : null,
            openSheetId,
            managerSiteBookings,
          })
        : managerSiteBookings,
    [ownManagerDays, ownSheets, ownSheetsKey, openSheetId, subjectUser.id, draft, waitingForPerson, managerSiteBookings]
  )
  /** The lines on this sheet: shown, totalled, signed and invoiced (what was signed stands: `payrollAsSigned`). */
  const payroll = useMemo(
    () =>
      payrollAsSigned(sheetManagerBookings === managerSiteBookings ? livePayroll : payrollOf(sheetManagerBookings), draft, {
        waitingFor: waitingForPerson ? 'person' : null,
      }),
    [sheetManagerBookings, managerSiteBookings, livePayroll, payrollOf, draft, waitingForPerson]
  )

  // Approved annual leave in this period: information rows, no hours or pay, never invoiced.
  const { bookings: holidayBookings, loadBookings: loadHolidayBookings, loadedOrgId: holidaysLoadedOrgId } = useHolidayStore()
  useEffect(() => {
    if (organization?.id && holidaysLoadedOrgId !== organization.id) void loadHolidayBookings(organization.id)
  }, [organization?.id, holidaysLoadedOrgId, loadHolidayBookings])
  const bankHolidays = useOrgBankHolidays(periodStart, periodEnd).holidays
  const leaveLines = useMemo(
    () =>
      timesheetLeaveLinesForAccount({
        user: subjectUser,
        holidays: holidaysLoadedOrgId === organization?.id ? holidayBookings : [],
        operatives,
        aliasUserIds: userIdsSharingEmail(subjectUser, users),
        periodStart,
        periodEnd,
        timeZone,
        bankHolidayDayKeys: bankHolidays.map((holiday) => holiday.date),
        // Rulebook 1.20.0 §9: each leave half shows its clock range under the working day in effect that day.
        dayPolicy: (key: string) =>
          orgPayrollPolicyForDay(dateFromDayKey(key, timeZone), payrollPolicy, payrollPolicyPrior, payrollPolicyEffectiveFrom, timeZone, null, payrollPolicyState),
      }),
    [subjectUser, holidayBookings, holidaysLoadedOrgId, organization?.id, operatives, users, periodStart, periodEnd, timeZone, bankHolidays, payrollPolicy, payrollPolicyPrior, payrollPolicyEffectiveFrom, payrollPolicyState]
  )
  const sheetRows = useMemo(() => {
    const rows: Array<{ kind: 'pay'; key: string; dayKey: string; line: TimesheetPayrollLineItem } | { kind: 'leave'; key: string; dayKey: string; leave: TimesheetLeaveLine }> = [
      // Rulebook 1.74.0 §8 (`timesheetLineDisplayOrder`): booking by booking within a day (start, finish, id), each
      // booking's standard line then its overtime line; the 0h / £0 standard line of a booking with no standard part is
      // not shown (a line any review would pay is never hidden). Display only — every figure still reads every line.
      ...timesheetLineDisplayOrder(
        payroll.lineItems.map((line) => ({ ...line, dayKey: line.dayKey || dayKey(line.date, timeZone) })),
        {
          effectiveAmount: (line) => {
            const review = draftPayrollLineReview(draft, line.id, line)
            return Math.max(line.amount, review?.decision === 'edited' && typeof review.revisedAmount === 'number' ? review.revisedAmount : 0)
          },
          // Owner answer 23 Nov (choice 6): with the booking's overtime line declined, its £0 standard line stays.
          isDeclined: (line) => draftPayrollLineReview(draft, line.id, line)?.decision === 'declined',
          day: (key) => orgPayrollPolicyForDay(dateFromDayKey(key, timeZone), payrollPolicy, payrollPolicyPrior, payrollPolicyEffectiveFrom, timeZone, null, payrollPolicyState),
        }
      ).map((line) => ({ kind: 'pay' as const, key: line.id, dayKey: line.dayKey, line })),
      ...leaveLines.map((leave) => ({ kind: 'leave' as const, key: leave.id, dayKey: leave.dayKey, leave })),
    ]
    return rows.sort((a, b) => (a.dayKey < b.dayKey ? -1 : a.dayKey > b.dayKey ? 1 : 0))
  }, [payroll.lineItems, leaveLines, timeZone, draft, payrollPolicy, payrollPolicyPrior, payrollPolicyEffectiveFrom, payrollPolicyState])

  // `timesheetSelfSigned(user, roster)`: only a self-signed admin skips the counter-signature.
  const needsCounterSign = requiresLineManagerCounterSign(subjectUser, users)
  // Rulebook 1.30.2 (`timesheetWriterIsReviewer`): the viewer reviews this sheet only as its line manager or an
  // admin, and never their own under any of their ids (admins and the Super Admin included). Their own sheet is the
  // owner flow; a self-signed owner's signature completes it.
  const viewerIsReviewer = timesheetWriterIsReviewer({
    writerUserId: viewer?.id,
    subjectUserId: subjectUser.id,
    writerIsAdmin: Boolean(viewer && seesEveryUserTimesheet(staffAccountRole(viewer))),
    writerFormerIds: viewer?.formerUserIds ?? [],
    writerAliasIds: viewer ? userIdsSharingEmail(viewer, users) : [],
    subjectLineManagerIds: lineManagerUserIds(subjectUser, users),
    roster: rulebookRoster(users),
  })
  const changeActions = signedTimesheetActions(bookingChange)
  // Rulebook 1.55.0: this page shows a revision (REV N) — its entries are frozen and it is priced as `decided`.
  const isRevision = timesheetSheetIsRevision(draft)
  // Rulebook 1.55.0 §8: after export a booking change never reopens the frozen sheet — a revision becomes due
  // (derived from the latest exported version and the live bookings; nobody writes it).
  const revisionDue = timesheetRevisionDue({ chain: versionChain, change: bookingChange })
  const latestVersion = timesheetLatestVersion(versionChain)
  const revisionCheck = canCreateTimesheetRevision({
    reviewer: {
      writerUserId: viewer?.id,
      subjectUserId: subjectUser.id,
      writerIsAdmin: Boolean(viewer && seesEveryUserTimesheet(staffAccountRole(viewer))),
      writerFormerIds: viewer?.formerUserIds ?? [],
      writerAliasIds: viewer ? userIdsSharingEmail(viewer, users) : [],
      subjectLineManagerIds: lineManagerUserIds(subjectUser, users),
      roster: rulebookRoster(users),
    },
    chain: versionChain,
    writerIsSubject: mode === 'mine',
  })
  // Review #325 item 8: everything the sheet (and the record of what is signed) is built from has loaded.
  const signInputsLoaded = payInputs.ready && users.length > 0 && operativesLoaded && ownSheetsAnswered
  // Rulebook 1.54.0: only late extras wait (no booking changed) — the signatures and the snapshot's labour stand.
  const lateOnlyWaiting = bookingChange.reopened && bookingChange.bookingsChanged === false
  const bookingsReopened = bookingChange.reopened && !lateOnlyWaiting
  // Timesheet flow review (28 Nov), as iOS `lateExtrasOnly`: when only late extras wait (no booking change, no signed
  // price work / expense changed), the signed lines are not reviewed again and there is no sign-off — the late extras
  // keep their own ✓ ✕ ⚙ (rulebook §8, 1.54.0: no counter-signature is needed).
  const lateExtrasOnlyWaiting = lateOnlyWaiting && bookingChange.signedEntriesChanged !== true
  const canCounterSignAgain = bookingChange.waitingFor === 'lineManager' && !lateExtrasOnlyWaiting
  const canManagerReview = (() => {
    if (mode !== 'review' || !viewer || !viewerIsReviewer) return false
    if (waitingForPerson) return false
    // Rulebook 1.71.0 (issue 22A): an exported sheet is frozen (1.54.1 lock-all) — no ✓ ✕ ⚙ on any line; a
    // correction is a revision (Create revision to adjust this timesheet).
    if (!timesheetLineReviewActionsAllowed({ exportedAt: draft.exportedAt ?? null })) return false
    return needsCounterSign && (!draft.managerSignedAt || canCounterSignAgain) && Boolean(draft.operativeSignedAt)
  })()
  const canReviewLateExtras =
    canManagerReview ||
    timesheetLateExtrasDecidable(
      { managerSignedAt: draft.managerSignedAt ?? null, exportedAt: draft.exportedAt ?? null },
      { viewerIsReviewer: mode === 'review' && Boolean(viewer) && viewerIsReviewer, waitingFor: bookingChange.waitingFor }
    )
  const managerHasSigned = Boolean(draft.managerSignedAt)
  // Rulebook 1.76.0 (owner decisions 23 Nov, A1 / B1): what "Make changes" does on this sheet for this viewer.
  const makeChangesSheet = {
    operativeSignedAt: draft.operativeSignedAt ?? null,
    operativeSignedByName: draft.operativeSignedByName ?? '',
    operativeSignatureImageBase64: draft.operativeSignatureImageBase64 ?? '',
    managerSignedAt: draft.managerSignedAt ?? null,
    managerSignedByName: draft.managerSignedByName ?? '',
    exportedAt: draft.exportedAt ?? null,
    revision: draft.revision ?? null,
    // Rulebook 1.90.0: a reviewer's draft revision (with the reviewer until they send it).
    revisionDraft: draft.revisionDraft === true,
    // Review of #427 (finding 9): a revision is also known by the original it corrects.
    revisionOf: latestVersion && latestVersion.revision > 0 ? latestVersion.baseDocumentId : null,
    // Review of #427 (finding 1): the signed copy's lines — one signed before 1.46.0 cannot tell a changed booking.
    weeklyReportOverride: draft.weeklyReportOverride ?? null,
  }
  const makeChangesInput = {
    viewerIsReviewer: mode === 'review' && Boolean(viewer) && viewerIsReviewer,
    viewerIsSubject: mode === 'mine',
    selfSigned: sheetSelfSigned,
    change: bookingChange,
    revisionAllowed: mode === 'review' && revisionCheck.allowed,
  }
  const makeChangesAction = timesheetMakeChangesAction(makeChangesSheet, makeChangesInput)
  const makeChangesHelp = timesheetMakeChangesHelp(makeChangesAction, makeChangesSheet, makeChangesInput)
  const signedOffMs = draft.managerSignedAt ? new Date(draft.managerSignedAt).getTime() : null
  const makingChanges = makeChangesAction === 'reopenReview' && makingChangesFor != null && makingChangesFor === signedOffMs
  const setMakingChanges = (on: boolean) => setMakingChangesFor(on ? signedOffMs : null)
  // A1: after Make changes, ⚙ / ✕ edit the bookings until the first change reopens the review (then the normal review
  // applies). B1: on an open revision the person has not signed yet, the reviewer may change its bookings.
  const reviewerBookingEditsOpen =
    (makingChanges && makeChangesAction === 'reopenReview') ||
    timesheetRevisionReviewerMayEditBookings(makeChangesSheet, {
      viewerIsReviewer: mode === 'review' && Boolean(viewer) && viewerIsReviewer,
      viewerIsSubject: mode === 'mine',
    })
  // 1.47.0: a reopened sheet is not signed off until it is signed (and counter-signed) again.
  const fullyApproved = isTimesheetFullyApproved(draft, subjectUser, users) && !bookingChange.reopened
  // 1.47.0: a reopened sheet's figures are the live bookings — its stale signed snapshot is never shown or invoiced.
  // 17 Nov follow-up: a snapshot the rulebook already treats as broken (`timesheetSnapshotNeedsRebuild`) shows the live
  // bookings' figures too, never its empty total, until a reviewer's visit saves the rebuild below.
  const figures = draftForFiguresWithRebuild(draft, bookingChange, payroll.lineItems)
  const figuresDraft = figures.draft
  const snapshotBeingRebuilt = figures.beingRebuilt
  const snapshotRebuiltNote = userTimesheetSelfSigned(subjectUser, users) ? SNAPSHOT_BEING_REBUILT_SELF_SIGNED_NOTE : SNAPSHOT_BEING_REBUILT_NOTE
  // `timesheetGenerateButton`: whether Generate Timesheet can be pressed, else the line that says why it is grey.
  const loadingText = payInputs.ready ? null : `${payInputs.message ?? TIMESHEET_INPUTS_LOADING_MESSAGE}`
  const generateButton = timesheetGenerateButton({
    signed: Boolean(draft.operativeSignedAt),
    lineManagerSigns: needsCounterSign,
    signedOff: fullyApproved,
    loadingText,
    beingRebuilt: snapshotBeingRebuilt,
    change: bookingChange,
  })
  // Rulebook 1.43.0 §8: the person adds price work or expenses only until their line manager signs (a self-signed
  // sheet stays open, and adding asks them to sign again, until it is exported: 1.197.0).
  const extrasAllowed = timesheetOwnerCanAddExtras(draft, { selfSigned: userTimesheetSelfSigned(subjectUser, users) })
  // Rulebook 1.54.0 §8: after the line manager signed, until exported, the person adds late extras instead; they pay
  // only once the line manager approves them. The signed entries never change.
  const lateAllowed = timesheetOwnerCanAddLateExtras(draft, { selfSigned: userTimesheetSelfSigned(subjectUser, users) })
  const lateExtras = draft.lateExtras ?? []
  // Rulebook 1.45.0 §8 (`canEditTimesheetEntry`): the owner edits or deletes their own entries until the line manager signs
  // (a self-signed sheet: until it is exported).
  const entryAccess = canEditTimesheetEntry(draft, { viewerIsOwner: mode === 'mine', selfSigned: userTimesheetSelfSigned(subjectUser, users) })
  // Rulebook 1.22.0 (§8): every figure below is `timesheetTotals` — the invoice rows summed — never an app sum.
  const sheetDays = subjectUser ? timesheetDayKeysForPeriod(subjectUser, periodStart, periodEnd, timeZone) : null
  // `timesheetDecisionsApply`: the line manager's decisions count before anyone signs too (1.167.0, P601).
  const shownSheet = { ...draft, weeklyReportOverride: figuresDraft.weeklyReportOverride }
  const decisions = timesheetDecisionsApply(shownSheet)
  const decisionsApply = decisions.onLines
  const shownTotals = draftTotalsShown({
    managerHasSigned,
    lines: payroll.lineItems,
    draft: figuresDraft,
    // Review of #344: a revision is priced in `decided` mode for everyone (its copied entries carry their decisions).
    // Review of #413: a reviewer viewing an exported sheet keeps the decided totals they saw before 1.71.0 hid the
    // line actions (an older self-signed export with review decisions and no snapshot).
    decided: timesheetDecisionsApply(shownSheet, { viewerIsReviewer: mode === 'review' && viewerIsReviewer }).inTotals,
    reviewing: canManagerReview,
    timesheetDays: sheetDays,
    timeZone,
  })
  const { totals } = shownTotals
  const entryTitles = timesheetEntryListTitles(managerHasSigned)
  const extrasTotal = totals.priceWork
  const expensesAmount = totals.expenses
  const total = totals.total
  // Rulebook 1.55.0: REV label, invoice number ("…-REV1") and the difference from the previous exported version.
  // Review of #344: the invoice number comes from the stored sheet (the version this page shows), never the viewer.
  const revisionCopy = timesheetRevisionCopy({
    documentId: latestVersion?.documentId ?? timesheetDocId(subjectUser.id, periodStart, timeZone),
    chain: versionChain,
    total,
    currency,
  })
  const overtimeAmount = totals.overtimeLabour
  const hoursSubtotal = totals.standardLabour

  // Rulebook 1.77.0 §8 (owner 23 Nov, points 1, 2, 3, 5): whose turn, what changed since signing, one correction entry.
  // Every word is the rulebook's; the page only passes what it already holds.
  const subjectName = `${subjectUser.firstName ?? ''} ${subjectUser.surname ?? ''}`.trim() || null
  // `lineManagerSummary` (one rule with iOS): named only when there is exactly one known line manager.
  // 24 Nov (#451): over every users document of this organisation, with names (before: the folded roster without
  // names, so the line manager read as their email, or not at all when stored under a folded-away document).
  const lineManagerName = soleLineManagerName(
    subjectUser,
    lineManagerRosterRows(rosterDocumentsOrgId === organization?.id ? rosterDocuments : [], users)
  )
  const viewerIsAdmin = Boolean(viewer && seesEveryUserTimesheet(staffAccountRole(viewer)))
  // Same inputs as `draftBookingChanges` above (computed every render like it).
  const changeDetails = draftChangeDetails({
    draft,
    lines: livePayroll.lineItems,
    bookings,
    managerSiteBookings,
    timeZone,
    personIds: timesheetPersonIds(subjectUser, users, operatives),
    liveLoaded: bookingsLoaded && !bookingsFailed && operativesLoaded,
    selfSigned: sheetSelfSigned,
    jobs: mergeProjectsAndSmallWorks(projects, smallWorks),
    currency,
    viewerIsReviewer: mode === 'review',
    payLoaded: payInputsProp.ready,
  })
  const nextStep = timesheetNextStep({
    sheet: makeChangesSheet,
    viewerRole: mode === 'mine' ? 'person' : viewerIsAdmin ? 'admin' : 'reviewer',
    selfSigned: sheetSelfSigned,
    change: bookingChange,
    revision: { due: revisionDue.due, label: revisionDue.label },
    revisionLabel: isRevision ? revisionCopy.label : null,
    personName: subjectName,
    lineManagerName,
    changedDayLabel: changeDetails.firstDayLabel,
    changedBookingCount: changeDetails.bookingRows,
    hasInvoiceDays: sheetDays ? sheetDays.length > 0 : true,
    // Review of 1.77.0 (fix 4): with no active line manager the other admins sign off ("Waiting for an admin to sign off").
    hasLineManager: userHasLineManager(subjectUser, users),
  })
  // Point 3: the person sees it while they must sign again (or an update is due); the reviewer while it waits for them.
  const showChangeDetails =
    changeDetails.rows.length > 0 &&
    (revisionDue.due || (bookingChange.reopened && (mode === 'mine' ? bookingChange.waitingFor === 'person' : bookingChange.waitingFor === 'lineManager')))
  const correction = timesheetCorrectionOption({
    sheet: makeChangesSheet,
    viewerIsSubject: mode === 'mine',
    viewerIsReviewer: mode === 'review' && Boolean(viewer) && viewerIsReviewer,
    selfSigned: sheetSelfSigned,
    change: bookingChange,
    revisionAllowed: revisionCheck.allowed,
    nextRevisionLabel: revisionCheck.nextRevision != null ? timesheetRevisionLabel(revisionCheck.nextRevision) : null,
    revisionDue: revisionDue.due,
    lateExtrasAllowed: lateAllowed.allowed,
    personName: subjectName,
    lineManagerName,
    hasLineManager: userHasLineManager(subjectUser, users),
    // Rulebook 1.90.0: web creates the reviewer's revision as a draft.
    revisionDraft: true,
  })
  // Rulebook 1.90.0 (owner 24 Nov, point 4): a reviewer's revision is a draft until they send it — Send is grey until the
  // draft holds a change (derived from the stored draft and the version it corrects), Cancel revision deletes it, and
  // the person is never offered signing while it is a draft.
  const previousVersionData = versionChain.length > 1 ? versionChain[versionChain.length - 2]?.data ?? null : null
  const revisionDraftState = timesheetRevisionDraftState({
    sheet: {
      ...makeChangesSheet,
      reviewerBookingEdits: draft.reviewerBookingEdits ?? null,
      payrollLineReviews: draft.payrollLineReviews,
      extraEntryReviews: draft.extraEntryReviews ?? null,
    },
    previous: previousVersionData,
    viewerIsReviewer: mode === 'review' && Boolean(viewer) && viewerIsReviewer,
    viewerIsSubject: mode === 'mine',
    personName: subjectName,
    revisionLabel: revisionCopy.label,
    // Review of #457 (finding 3): bookings changed in scheduling first (no record on the draft) still let it be sent.
    liveDiffersFromPrevious:
      draft.revisionDraft === true &&
      storedVersionBookingsChanged({
        data: previousVersionData,
        lines: livePayroll.lineItems,
        bookings,
        managerSiteBookings,
        timeZone,
        personIds: timesheetPersonIds(subjectUser, users, operatives),
        liveLoaded: bookingsLoaded && !bookingsFailed && operativesLoaded,
        selfSigned: sheetSelfSigned,
      }),
  })
  // Rulebook 1.90.0 (owner 24 Nov): Cancel changes undoes the reviewer's making-changes session (not on a draft
  // revision, whose Cancel revision does the same restore and then deletes the draft).
  const undoSheet = { ...makeChangesSheet, reviewerBookingEdits: draft.reviewerBookingEdits ?? null }
  const undoRecordCount = timesheetReviewerSessionRecords(undoSheet).length
  // Rulebook 1.100.0 (owner bug 1 Dec): the person sees what the line manager changed or removed on their bookings from
  // the review (`reviewerBookingEdits` of their current signature), as price work and expense decisions already show.
  const reviewerChanges =
    mode === 'mine'
      ? timesheetReviewerChangesForPerson({
          sheet: undoSheet,
          jobs: mergeProjectsAndSmallWorks(projects, smallWorks).map((job) => ({ id: job.id, jobNumber: job.jobNumber ?? '', name: job.siteName ?? '' })),
          roster: lineManagerRosterRows(rosterDocumentsOrgId === organization?.id ? rosterDocuments : [], users),
          timeZone,
        })
      : null
  const cancelChangesOffered =
    !revisionDraftState.draft &&
    timesheetReviewerCancelChangesOffered({
      sheet: undoSheet,
      viewerIsReviewer: mode === 'review' && Boolean(viewer) && viewerIsReviewer,
      viewerIsSubject: mode === 'mine',
    })
  const addExtrasRef = useRef<HTMLDivElement | null>(null)

  const persistOrganizationId = organization?.id
  const [saves] = useState(savesInFlight)
  // One more after each save has its answer: a change from another device waits for that (below).
  const [savesAnswered, setSavesAnswered] = useState(0)
  const persist = useCallback(
    async (
      next: TimesheetDraft,
      signing: Parameters<typeof applyWeeklyReportOverride>[0]['signing'] = null,
      /** 1.167.0: the bookings on the sheet when the person opened it to sign (`timesheetSavePlan`, `bookingsShown`). */
      bookingsShown: Parameters<typeof saveTimesheetDraft>[0]['bookingsShown'] = null
    ) => {
      if (!persistOrganizationId) return
      // 1.43.0: never save over a sheet that could not be loaded (a second copy under another id).
      if (loadFailed) throw new Error(TIMESHEET_HISTORY_LOAD_FAILED_MESSAGE)
      // Never build `weeklyReportOverride` or save pay figures from defaults / an empty history (failed load).
      if (!payInputs.ready) throw new TimesheetInputsNotReadyError(payInputs.message ?? undefined)
      localEdits.current = false
      lastPersistAt.current = Date.now()
      const withOverride = applyWeeklyReportOverride({
        draft: next,
        // `timesheetSnapshotStep`: what this signature (or a plain save, null) does to the signed copy.
        signing,
        user: subjectUser,
        users,
        viewer,
        weekStart: periodStart,
        weekEnd: periodEnd,
        bookings,
        managerSiteBookings: sheetManagerBookings,
        operatives,
        projects,
        smallWorks,
        history,
        payrollPolicy,
        payrollPolicyPrior,
        payrollPolicyEffectiveFrom,
        payrollPolicyState,
        scheduleOptions,
        timeZone,
      })
      shownBySave.current = withOverride
      setDraft(withOverride)
      // Line manager or admin (`timesheetWriterIsReviewer`, the rules' isTimesheetReviewer). The
      // owner's save leaves the reviewer-only parts alone.
      const reviewer = timesheetWriterIsReviewer({
        writerUserId: viewer?.id,
        subjectUserId: subjectUser.id,
        writerIsAdmin: Boolean(viewer && seesEveryUserTimesheet(staffAccountRole(viewer))),
        writerFormerIds: viewer?.formerUserIds ?? [],
        writerAliasIds: viewer ? userIdsSharingEmail(viewer, users) : [],
        subjectLineManagerIds: lineManagerUserIds(subjectUser, users),
        roster: rulebookRoster(users),
      })
      const signedHere = Boolean(sheetRead.current.base?.operativeSignedAt || sheetRead.current.base?.managerSignedAt)
      let changedElsewhere = false
      const cancelRecords: { written: Record<string, unknown> | null } = { written: null }
      const [opened, storedId] = [sheetRead.current, sourceDocumentId.current]
      // 1.47.0: the record's server time was written once with this save; later saves never re-stamp it.
      // Third review #325: cleared on the draft as it is now, also when it changed during this save.
      const signedInstant = withOverride.operativeSignedBookingsAtPending ? withOverride.operativeSignedBookingsSignedAt ?? null : null
      const saved = clearSignedBookingsPending(withOverride, signedInstant)
      const reviews = await saves.inTurn(async () => {
        lastPersistAt.current = Date.now()
        const stored = await saveTimesheetDraft({
          organizationId: persistOrganizationId,
          userId: subjectUser.id,
          weekStart: periodStart,
          weekEnd: periodEnd,
          draft: withOverride,
          timeZone,
          documentId: storedId,
          // The sheet this change was made on, with this page's own saves since.
          base: opened.base,
          ownerUserIds: subjectEvidenceOwnerIds(subjectUser, users),
          bookingsShown,
          // Rulebook 1.90.0 (review of #457 finding 2): decisions are recorded for Cancel changes only while making changes.
          access: { reviewer, subjectHasLineManager: !userTimesheetSelfSigned(subjectUser, users), makingChanges },
          // They were told before the change unless they signed on another device since this screen loaded.
          onSignatureRemoved: () => setReviewNotice(signedHere ? null : TIMESHEET_SIGNATURE_REMOVED_MESSAGE),
          onChangedElsewhere: () => { changedElsewhere = true },
          onRecorded: (records) => { cancelRecords.written = records },
          notSavedShown: notSavedShown.current.sheet === notSavedSheet ? notSavedShown.current.list : [],
          onNotSaved: (list) => showNotSaved(notSavedSheet, list),
        })
        opened.base = saved
        if (cancelRecords.written) opened.base = draftWithReviewerRecords(saved, cancelRecords.written)
        if (sheetRead.current !== opened) changedElsewhere = true
        const failed = saveError.current
        saveError.current = null
        if (failed) setError((shown) => (shown === failed ? null : shown))
        return stored
      }).finally(() => setSavesAnswered((count) => count + 1))
      if (signedInstant || reviews !== (withOverride.extraEntryReviews ?? null)) {
        setDraft((current) =>
          clearSignedBookingsPending(current === withOverride ? { ...saved, extraEntryReviews: reviews } : current, signedInstant)
        )
      }
      // Cancel changes at once: the save recorded what it undoes, and the listener takes the server's echo as this page's own.
      const written = cancelRecords.written
      if (written) setDraft((current) => draftWithReviewerRecords(current, written))
      // 1.171.0: another device's entry was kept in this save, or its change arrived while this one was being made. The copy
      // waiting here does not have this save in it, so the sheet is read again once nothing is open on the page.
      if (changedElsewhere || pendingRemote.current) {
        pendingRemote.current = null
        readAgain.current = true
        setUpdatedElsewhere(true)
      }
    },
    [
      persistOrganizationId,
      loadFailed,
      payInputs.ready,
      payInputs.message,
      subjectUser,
      viewer,
      periodStart,
      periodEnd,
      bookings,
      sheetManagerBookings,
      operatives,
      projects,
      smallWorks,
      history,
      payrollPolicy,
      payrollPolicyPrior,
      payrollPolicyEffectiveFrom,
      payrollPolicyState,
      scheduleOptions,
      timeZone,
      users,
      makingChanges,
      saves,
      notSavedSheet,
      showNotSaved,
    ]
  )

  const readSheetAgain = useCallback(() => {
    pendingRemote.current = null
    setUpdatedElsewhere(false)
    setLoadAttempt((attempt) => attempt + 1)
  }, [])

  const persistOrReport = useCallback(
    (next: TimesheetDraft) =>
      persist(next).catch((err: unknown) => {
        // What they typed is still only here: a change from another device never replaces it. A save waiting its turn has it too.
        if (!saves.waiting()) localEdits.current = true
        saveError.current = plainErrorMessage(err, 'Could not save the timesheet')
        setError(saveError.current)
        // 1.171.0: decided on figures that are no longer the sheet's. Loaded again, so the next press is for the new ones.
        if (err instanceof Error && err.message === TIMESHEET_REVIEW_CHANGED_MESSAGE) readSheetAgain()
      }),
    [persist, readSheetAgain, saves]
  )

  // The roster at load time, without reloading the sheet each time the roster listener republishes.
  const usersRef = useRef(users)
  // 1.43.0: the subject as a ref, so a roster refresh (a new object for the same person) neither reloads the sheet nor
  // re-subscribes its listener; both depend on the subject's id only.
  const subjectRef = useRef(subjectUser)
  // Kept current after each render (refs are not written during render); declared before the effects that read them.
  useEffect(() => {
    usersRef.current = users
    subjectRef.current = subjectUser
  })

  // A new sheet to load starts loading (render-time reset, not an effect); the initial state already covers the first.
  const loadKey = { organizationId: organization?.id, subjectId: subjectUser.id, periodStart, periodEnd, timeZone, loadAttempt, documentId }
  const [prevLoadKey, setPrevLoadKey] = useState(loadKey)
  if (
    prevLoadKey.organizationId !== loadKey.organizationId ||
    prevLoadKey.subjectId !== loadKey.subjectId ||
    prevLoadKey.periodStart !== loadKey.periodStart ||
    prevLoadKey.periodEnd !== loadKey.periodEnd ||
    prevLoadKey.timeZone !== loadKey.timeZone ||
    prevLoadKey.loadAttempt !== loadKey.loadAttempt ||
    prevLoadKey.documentId !== loadKey.documentId
  ) {
    setPrevLoadKey(loadKey)
    if (loadKey.organizationId) {
      setLoading(true)
      setLoadFailed(false)
    }
  }

  useEffect(() => {
    if (!organization?.id) return
    let cancelled = false
    // Rulebook 1.45.0: every id the person goes by (`personIdSet`), so evidence on a sheet filed under an older id is kept.
    const load = mode === 'mine' ? loadOwnTimesheetDraft : loadTimesheetDraft
    load(organization.id, subjectUser.id, periodStart, timeZone, periodEnd, subjectEvidenceOwnerIds(subjectRef.current, usersRef.current), documentId)
      .then((loaded) => {
        if (cancelled) return
        ownRevisionWrite.current = false
        sourceDocumentId.current = timesheetSourceDocumentId(loaded)
        setVersionChain(timesheetVersionChain(loaded))
        sheetRead.current = { base: sourceDocumentId.current ? loaded : null }
        localEdits.current = false
        setDraft(applySelfApprovalIfNoLineManager(loaded, subjectRef.current, usersRef.current))
      })
      .catch((err: unknown) => {
        if (cancelled) return
        console.warn('[timesheets] period load failed', err)
        setLoadFailed(true)
        setError(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [organization?.id, subjectUser.id, periodStart, periodEnd, timeZone, loadAttempt, documentId, mode])

  // Listen to the open sheet document once it has loaded (its stored id, else the id a new sheet is created at).
  useEffect(() => {
    const orgId = organization?.id
    if (!orgId || loading || loadFailed) return
    const docId = sourceDocumentId.current || timesheetDocId(subjectUser.id, periodStart, timeZone)
    return watchOrgDocument(orgId, ['settings', docId], (data, meta) => {
      // This device's own unsent write is not news.
      if (meta.hasPendingWrites) return
      if (!data) {
        // The revision this page shows was taken back by somebody else: read which version is the latest now.
        if (!sheetRead.current.base || meta.fromCache !== false || ownRevisionWrite.current) return
        readAgain.current = true
        return setUpdatedElsewhere(true)
      }
      // The server's echo of this screen's own save (same user, from web, just now) is not a remote change.
      const ownEcho =
        data.updatedBy === viewer?.id && data.updatedFrom === 'web' && Date.now() - lastPersistAt.current < 10_000
      if (ownEcho) return
      sourceDocumentId.current = docId
      if (recordDatesOffCalendar('settings', data)) return setLoadFailed(true)
      const parsed = draftFromFirestoreMap(data, { sheetDocId: docId, timeZone, ownerUserIds: subjectEvidenceOwnerIds(subjectRef.current, usersRef.current) })
      // 1.43.0: the first snapshot is no longer skipped (a change saved between the load and the listener starting
      // was lost); a snapshot that equals the sheet as loaded or last saved is simply not news.
      if (sheetRead.current.base && JSON.stringify(parsed) === JSON.stringify(sheetRead.current.base)) return
      const remote = applySelfApprovalIfNoLineManager(parsed, subjectRef.current, usersRef.current)
      pendingRemote.current = remote
      setUpdatedElsewhere(true)
    })
  }, [organization?.id, loading, loadFailed, subjectUser.id, periodStart, timeZone, viewer?.id])

  // A revision of an exported sheet is a document of its own: a page left open reads again when the next one appears.
  const exportedHere = Boolean(draft.exportedAt)
  /** The revision this page was read again for: one the read then does not show (damaged) is not read for ever. */
  const revisionReadFor = useRef<string | null>(null)
  useEffect(() => {
    const orgId = organization?.id
    const shown = parseTimesheetRevisionDocId(sourceDocumentId.current)
    const next = exportedHere && shown ? timesheetRevisionDocId(shown.baseDocumentId, shown.revision + 1) : null
    if (!orgId || loading || loadFailed || !next) return
    return watchOrgDocument(orgId, ['settings', next], (data, meta) => {
      if (!data) return void (revisionReadFor.current = null)
      if (meta.hasPendingWrites || revisionReadFor.current === next || ownRevisionWrite.current) return
      revisionReadFor.current = next
      readAgain.current = true
      setUpdatedElsewhere(true)
    })
  }, [organization?.id, loading, loadFailed, exportedHere, subjectUser.id, periodStart])

  // Rulebook 1.43.0 (`timesheetSnapshotNeedsRebuild`): a signed snapshot frozen with no labour lines (signed before the
  // bookings loaded) is rebuilt from the live bookings once they have, by someone who may write it (the line manager
  // or an admin; a self-signed owner) — signatures unchanged. Once per sheet per visit; never an exported sheet, never
  // a snapshot that has labour lines (those are never re-priced).
  const rebuildTried = useRef<string | null>(null)
  useEffect(() => {
    if (loading || busy || !payInputs.ready || localEdits.current || updatedElsewhere) return
    if (!timesheetSnapshotNeedsRebuild(draft, payroll.lineItems)) return
    const selfSigned = userTimesheetSelfSigned(subjectUser, users)
    if (!(viewerIsReviewer || (mode === 'mine' && selfSigned))) return
    const key = `${sourceDocumentId.current ?? ''}|${periodStart.getTime()}`
    if (rebuildTried.current === key) return
    rebuildTried.current = key
    void persistOrReport(draft)
  }, [loading, busy, payInputs.ready, updatedElsewhere, draft, payroll.lineItems, subjectUser, users, viewerIsReviewer, mode, periodStart, persistOrReport])

  // Apply a remote change when nothing local is in progress: nothing open, nothing typed, and no save without its answer
  // (the copy waiting here does not have that save in it; once it is answered the sheet is read again).
  useEffect(() => {
    if (!updatedElsewhere || (!pendingRemote.current && !readAgain.current)) return
    if (busy || saves.waiting() || localEdits.current || editingLineId || extraMode || signOpen || managerSignOpen) return
    if (readAgain.current) {
      readAgain.current = false
      setLoadAttempt((attempt) => attempt + 1)
    } else {
      setDraft(pendingRemote.current!)
      sheetRead.current = { base: pendingRemote.current }
    }
    pendingRemote.current = null
    setUpdatedElsewhere(false)
  }, [updatedElsewhere, busy, saves, savesAnswered, editingLineId, extraMode, signOpen, managerSignOpen, draft])

  /** Said before a price work or expense change that takes a signature off this sheet, else null. */
  const changeWarning = entryChangeWarning(draft, subjectUser, users)

  const beginExtra = (kind: 'priceWork' | 'expense') => {
    // Rulebook 1.43.0 (`timesheetOwnerCanAddExtras`): never once the line manager has signed — and never clear only
    // the person's signature (that left the sheet half signed).
    if (!extrasAllowed.allowed) {
      // Rulebook 1.54.0: then a late extra, sent to the line manager to approve (until the sheet is exported).
      if (lateAllowed.allowed) {
        if (!window.confirm(TIMESHEET_LATE_EXTRA_ADD_CONFIRM_MESSAGE)) return
        setEditingEntryId(null)
        setLateEditing(true)
        setExtraMode(kind)
        return
      }
      setError(lateAllowed.message ?? extrasAllowed.message)
      return
    }
    setLateEditing(false)
    if (changeWarning) {
      setPendingExtraMode(kind)
      return
    }
    setExtraMode(kind)
  }

  const showSaveError = (err: unknown) => setError(plainErrorMessage(err, 'Could not save the timesheet'))

  /**
   * Rulebook §8: save the owner's change to their entries (add, edit or delete). On a signed sheet it takes the signature
   * off (`timesheetOwnerEntriesNext`) and they sign again. A failed save puts the sheet back as it was, so the change is
   * not still on screen (and saved twice) when they try again. Evidence the change removed is deleted only within the §24 undo window
   * (`timesheetEntryEvidenceToDelete`); the rest is kept. A failed save is thrown for the caller to show.
   */
  const saveEntryChange = async (next: TimesheetDraft): Promise<void> => {
    const before = draft
    const changed = draftAfterEntryChange(before, next, subjectUser, users)
    const saving = persist(changed)
    const shown = shownBySave.current
    try {
      await saving
    } catch (err: unknown) {
      // Only while it is still what the person sees: a newer copy (from the server, or a later edit) stays.
      setDraft((current) => (current === shown ? before : current))
      throw err
    }
    if (organization?.id) {
      afterPrimaryWrite('notifyDeclinedEntries', notifyDeclinedEntries({
        organizationId: organization.id, subjectUser, users, before, after: changed, weekStart: periodStart, timeZone, currency,
      }))
    }
    if (organization?.id && viewer?.id) {
      await deleteOwnClaimFiles(
        timesheetEntryEvidenceToDelete({ before, after: changed, organizationId: organization.id, viewerUserId: viewer.id, nowMs: Date.now() })
      )
    }
  }

  const beginEditEntry = (kind: 'priceWork' | 'expense', id: string) => {
    if (!entryAccess.allowed) {
      setError(entryAccess.message)
      return
    }
    if (changeWarning && !window.confirm(changeWarning)) return
    setLateEditing(false)
    setEditingEntryId(id)
    setExtraMode(kind)
  }

  const deleteEntry = (kind: 'priceWork' | 'expense', id: string) => {
    if (!entryAccess.allowed) {
      setError(entryAccess.message)
      return
    }
    const prompt = changeWarning
      ? `${TIMESHEET_ENTRY_DELETE_CONFIRM_MESSAGE}\n\n${changeWarning}`
      : TIMESHEET_ENTRY_DELETE_CONFIRM_MESSAGE
    if (!window.confirm(prompt)) return
    const next =
      kind === 'priceWork'
        ? { ...draft, priceWorkEntries: draft.priceWorkEntries.filter((entry) => entry.id !== id) }
        : { ...draft, expenseEntries: draft.expenseEntries.filter((entry) => entry.id !== id) }
    saveEntryChange(next).catch(showSaveError)
  }

  /** Rulebook 1.54.0: save a change to the person's late extras (no signature is cleared; the signed entries stay). */
  const saveLateChange = async (nextLate: TimesheetLateExtra[]): Promise<boolean> => {
    const before = draft
    // Review of #347: a kept stored row (`lateExtrasUnread`) with the id of a late extra deleted here goes with it.
    const next = {
      ...draft,
      lateExtras: nextLate,
      lateExtrasUnread: lateExtrasUnreadAfter(draft.lateExtrasUnread, draft.lateExtras, nextLate),
    }
    try {
      await persist(next)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Could not save the timesheet'))
      return false
    }
    if (organization?.id && viewer?.id) {
      const asEntries = (list: TimesheetLateExtra[]) => ({
        ...before,
        priceWorkEntries: list.flatMap((row) => (row.kind === 'priceWork' ? [row] : [])),
        expenseEntries: list.flatMap((row) => (row.kind === 'expense' ? [row] : [])),
      })
      await deleteOwnClaimFiles(
        timesheetEntryEvidenceToDelete({
          before: asEntries(before.lateExtras ?? []),
          after: asEntries(nextLate),
          organizationId: organization.id,
          viewerUserId: viewer.id,
          nowMs: Date.now(),
        })
      )
    }
    return true
  }

  const beginEditLate = (kind: 'priceWork' | 'expense', id: string) => {
    if (!lateAllowed.allowed) {
      setError(lateAllowed.message)
      return
    }
    setEditingEntryId(id)
    setLateEditing(true)
    setExtraMode(kind)
  }

  const deleteLate = (id: string) => {
    if (!lateAllowed.allowed) {
      setError(lateAllowed.message)
      return
    }
    if (!window.confirm(TIMESHEET_ENTRY_DELETE_CONFIRM_MESSAGE)) return
    void saveLateChange(lateExtras.filter((entry) => entry.id !== id))
  }

  /**
   * The add / edit form's save (price work or an expense, signed entries or a late extra). Feedback sounds (guide §4
   * `timesheetSaved`, 16 Nov scan): success after the sheet saved, the refusal when the save failed — late extras get the
   * same sounds as every other expense or price-work line.
   */
  const saveExtraForm = async (entry: {
    priceWork?: TimesheetDraft['priceWorkEntries'][number]
    expense?: TimesheetDraft['expenseEntries'][number]
  }): Promise<boolean> => {
    // Cancelled while it saved: another form may be open by the time it is done.
    const round = extraFormRound.current
    // Nothing is saved without an organisation (`persist` returns early), so no sound and the form stays open.
    if (!organization?.id) return false
    // Review of #347: still loading the pay inputs is not a refusal — the message `persist` would give, no sound.
    if (!loadFailed && !payInputs.ready) {
      setError(new TimesheetInputsNotReadyError(payInputs.message ?? undefined).message)
      return false
    }
    // Rulebook 1.45.0 §8: an edit replaces the entry (same id); an add appends it.
    const replace = <T extends { id: string }>(list: T[], row: T) =>
      editingEntryId ? list.map((existing) => (existing.id === editingEntryId ? row : existing)) : [...list, row]
    if (lateEditing) {
      // Rulebook 1.54.0: a late extra — pending until the line manager decides it (never an inline decision).
      const row: TimesheetLateExtra =
        extraMode === 'priceWork'
          ? { ...entry.priceWork!, kind: 'priceWork', managerDecision: 'pending', managerRevisedAmount: null }
          : { ...entry.expense!, kind: 'expense', managerDecision: 'pending', managerRevisedAmount: null }
      const ok = await saveLateChange(replace<TimesheetLateExtra>(lateExtras, row))
      if (!ok) {
        feedback('actionRefused')
        return false
      }
      feedback('timesheetSaved')
      if (extraFormRound.current === round) {
        setExtraMode(null)
        setEditingEntryId(null)
        setLateEditing(false)
      }
      return true
    }
    const next =
      extraMode === 'priceWork'
        ? { ...draft, priceWorkEntries: replace(draft.priceWorkEntries, entry.priceWork!) }
        : { ...draft, expenseEntries: replace(draft.expenseEntries, entry.expense!) }
    try {
      await saveEntryChange(next)
    } catch (err: unknown) {
      showSaveError(err)
      feedback('actionRefused')
      return false
    }
    feedback('timesheetSaved')
    if (extraFormRound.current === round) {
      setExtraMode(null)
      setEditingEntryId(null)
    }
    return true
  }

  /** The form opens; nothing is saved, and no signature is taken off, until the entry itself is saved. */
  const acceptPostSignExtra = () => {
    setPendingExtraMode(null)
    if (extrasAllowed.allowed) setExtraMode(pendingExtraMode)
    else setError(extrasAllowed.message)
  }

  // Rulebook 1.19.0: a line is reviewed under the working hours in effect on its own day, never today's.
  const policyOnDay = (date: Date): OrgPayrollTimePolicy =>
    orgPayrollPolicyForDay(date, payrollPolicy, payrollPolicyPrior, payrollPolicyEffectiveFrom, timeZone, null, payrollPolicyState)

  // Review of #416: the organisation's overtime rate for the line's own day (a weekend day's own rate, the working
  // hours in effect that day, organisation zone) — the rate a reviewer's change is compared with.
  const organizationRateOn = (date: Date): number =>
    organizationOvertimeMultiplier(
      payrollPolicyState ?? { current: payrollPolicy, prior: payrollPolicyPrior, effectiveFrom: payrollPolicyEffectiveFrom, scheduled: null },
      dayKeyInOrganizationZone(date.toISOString(), timeZone),
      timeZone,
    )

  const openPayrollHoursEditor = (line: TimesheetPayrollLineItem) => {
    const linePolicy = policyOnDay(line.date)
    const bookingId = bookingIdFromLineId(line.id)
    const operativeBooking = bookingId ? bookings.find((row) => row.id === bookingId) : undefined
    const managerBooking = bookingId ? managerSiteBookings.find((row) => row.id === bookingId) : undefined
    const choice =
      initialHoursChoice({
        row: line,
        operativeBooking,
        managerBooking,
        policy: linePolicy,
      }) || {
        startTime: linePolicy.standardDayStart,
        endTime: linePolicy.standardDayEnd,
        breakRemoved: false,
      }
    setHoursStart(choice.startTime)
    setHoursEnd(choice.endTime)
    setHoursInitial(choice)
    setHoursBreakRemoved(choice.breakRemoved)
    // 1.46.0: the line's own multiplier (the booking's overtime rate, else the organisation's for that day).
    const openedOt = line.isOvertimeLine ? String(line.otMultiplier ?? organizationRateOn(line.date)) : ''
    setHoursOt(openedOt)
    setHoursOtOpened(openedOt)
    setEditingLineId(line.id)
  }

  // Rulebook 1.74.0 §8 (owner decision 23 Nov): the reviewer's ⚙ / ✕ is recorded on this sheet in the same batch as
  // the booking write (`timesheetReviewerBookingEditRecord`), so the sheet stays with the reviewer — as many changes as
  // they like before counter-signing. Without a stored sheet nothing can be recorded (the 1.47.0 rule then applies).
  const reviewSheetRecord = (): TimesheetReviewSheetRecord | null =>
    sourceDocumentId.current ? { documentId: sourceDocumentId.current, sheet: signedTimesheetSheetFromDraft(draft) } : null
  const afterReviewBookingWrite = (recorded: RecordedReviewerEdit) => {
    if (!recorded) {
      // Review of #425: "gone back to the person" only when the sheet really reopens — the person has signed, the sheet
      // is stored and not exported, yet no record could be made. Otherwise nothing goes back to anyone.
      const reopens = Boolean(sourceDocumentId.current) && draft.operativeSignedAt != null && !draft.exportedAt
      setReviewNotice(reopens ? TIMESHEET_REVIEW_BOOKING_NOT_RECORDED_MESSAGE : TIMESHEET_REVIEW_BOOKING_UPDATED_MESSAGE)
      return
    }
    // The page's copy carries the record at once (the listener may treat the server's echo as this screen's own write).
    const apply = (current: TimesheetDraft): TimesheetDraft => draftWithReviewerRecords(current, { [recorded.key]: { ...recorded.value } })
    setDraft((current) => apply(current))
    if (sheetRead.current.base) sheetRead.current.base = apply(sheetRead.current.base)
    setReviewNotice(TIMESHEET_REVIEW_BOOKING_UPDATED_MESSAGE)
  }

  const savePayrollHours = () => {
    if (!editingLineId) return
    const row = payroll.lineItems.find((item) => item.id === editingLineId)
    if (!row) return
    const rowPolicy = policyOnDay(row.date)
    // 1.13.0 lunch warning (`customHoursBreakWarning`): the reviewed hours cover the unpaid break with it on.
    if (
      !confirmCustomHoursBreak(rowPolicy, row.date, {
        timeSlot: 'CUSTOM_HOURS',
        workStartTime: hoursStart,
        workEndTime: hoursEnd,
        isBreakRemoved: hoursBreakRemoved,
      })
    ) {
      return
    }
    // Rulebook 1.46.0 (`revisedPayrollLineAmounts`): the booking priced at the edited times, only to refuse times that
    // cannot be priced (blank, or start equal to finish) — the sheet's Save is off and says why.
    const edit = payrollLineEdit({
      row,
      lines: payroll.lineItems,
      startTime: hoursStart,
      endTime: hoursEnd,
      breakRemoved: hoursBreakRemoved,
      otMultiplierOverride: typedOvertimeRate(row, hoursOt),
      policy: rowPolicy,
      timeZone,
      employment: subjectUser,
    })
    if (edit.error || !edit.amounts) return
    // Rulebook 1.72.0 (owner decision 23 Nov, A): the line manager's edit changes the BOOKING
    // (`timesheetReviewBookingEditWrites`), never a `payrollLineReviews` entry. The 1.47.0 rule then sends the signed
    // sheet back to the person to sign again; scheduling, Daily Overview and the weekly report follow the booking.
    const booking = timesheetLineBooking(row)
    if (!organization?.id || !viewer?.id || !booking) return
    setBusy(true)
    setError(null)
    void saveTimesheetReviewBookingEdit(firestoreDb, {
      organizationId: organization.id,
      userId: viewer.id,
      booking,
      startTime: hoursStart,
      endTime: hoursEnd,
      isBreakRemoved: hoursBreakRemoved,
      // Review of #416: only a rate the reviewer changed is written; back to the organisation's removes a stored one.
      overtimeRate: row.isOvertimeLine
        ? { typed: typedOvertimeRate(row, hoursOt), opened: hoursOtOpened, organizationMultiplier: organizationRateOn(row.date) }
        : null,
      slotWindow: hoursInitial && { start: hoursInitial.startTime, end: hoursInitial.endTime },
      timeZone,
      sheetRecord: reviewSheetRecord(),
    })
      .then(({ changed, recorded }) => {
        setEditingLineId(null)
        if (changed) afterReviewBookingWrite(recorded)
      })
      .catch((err: unknown) => setError(reviewBookingErrorMessage(err)))
      .finally(() => setBusy(false))
  }

  // Owner answer 23 Nov (#416 Q3): ✕ on an OVERTIME line removes the overtime only (`timesheetReviewOvertimeStrike`):
  // the booking is trimmed to its standard part after a confirm; a booking with no standard part falls back to the
  // delete warning below. ✕ on a standard line is always the delete.
  const startRemoveLine = (line: TimesheetPayrollLineItem) => {
    if (!line.isOvertimeLine) {
      setRemovingLine(line)
      return
    }
    const booking = timesheetLineBooking(line)
    if (!booking || !organization?.id) return
    setBusy(true)
    setError(null)
    const display = timesheetLineDisplay(line)
    void planTimesheetReviewOvertimeStrike(firestoreDb, {
      organizationId: organization.id,
      booking,
      dayKey: dayKeyInOrganizationZone(line.date.toISOString(), timeZone),
      organization: payrollPolicyState ?? {
        current: payrollPolicy,
        prior: payrollPolicyPrior,
        effectiveFrom: payrollPolicyEffectiveFrom,
        scheduled: null,
      },
      timeZone,
      summary: [abbreviatedDate(line.date, timeZone), display.title].filter(Boolean).join(' · '),
    })
      .then((strike) => {
        if (strike.kind === 'trim') setTrimmingOvertime(strike)
        else if (strike.kind === 'delete') setRemovingLine(line)
        else setError(strike.error)
      })
      .catch((err: unknown) => setError(reviewBookingErrorMessage(err)))
      .finally(() => setBusy(false))
  }

  const confirmTrimOvertime = () => {
    const strike = trimmingOvertime
    if (!strike || !organization?.id || !viewer?.id) return
    setBusy(true)
    setError(null)
    void applyTimesheetReviewOvertimeTrim(firestoreDb, {
      organizationId: organization.id,
      userId: viewer.id,
      strike,
      sheetRecord: reviewSheetRecord(),
      timeZone,
    })
      .then(({ recorded }) => {
        setTrimmingOvertime(null)
        afterReviewBookingWrite(recorded)
      })
      .catch((err: unknown) => {
        setTrimmingOvertime(null)
        setError(reviewBookingErrorMessage(err))
      })
      .finally(() => setBusy(false))
  }

  // Rulebook 1.96.0: may the viewer book this line's booking again (`canWriteBooking`: admins, the job's managers)? A
  // person's line manager may delete it from the review (§16) but not re-create it, so "Cancel changes" cannot undo it.
  const viewerCanRebookLine = (line: TimesheetPayrollLineItem): boolean => {
    const ref = timesheetLineBooking(line)
    if (!ref || !viewer) return false
    const key = ref.bookingId.trim().toLowerCase()
    const jobs = mergeProjectsAndSmallWorks(projects, smallWorks)
    const findJob = (id: string | null | undefined) => {
      const want = (id ?? '').trim().toLowerCase()
      return want ? jobs.find((job) => job.id.trim().toLowerCase() === want) ?? null : null
    }
    if (ref.collection === 'managerSiteBookings') {
      const doc = managerSiteBookings.find((row) => row.id.trim().toLowerCase() === key)
      if (!doc) return userCanWriteBooking(viewer, { collection: 'bookings', projectId: null }, null, [])
      return userCanWriteBooking(
        viewer,
        { collection: 'managerSiteBookings', userId: doc.userId, locationType: doc.locationType, locationId: doc.locationId ?? null },
        doc.locationId ? findJob(doc.locationId) : null,
        [],
      )
    }
    const doc = bookings.find((row) => row.id.trim().toLowerCase() === key)
    const projectId = doc?.projectId ?? null
    return userCanWriteBooking(viewer, { collection: 'bookings', projectId }, findJob(projectId), [])
  }

  // Rulebook 1.72.0 (owner decision 23 Nov, B): ✕ deletes the booking with its tombstone (after the confirm).
  const confirmRemoveBooking = () => {
    const row = removingLine
    const booking = row ? timesheetLineBooking(row) : null
    if (!row || !booking || !organization?.id || !viewer?.id) return
    setBusy(true)
    setError(null)
    void deleteTimesheetReviewBooking(firestoreDb, {
      organizationId: organization.id,
      userId: viewer.id,
      booking,
      sheetRecord: reviewSheetRecord(),
    })
      .then(({ result, recorded }) => {
        setRemovingLine(null)
        // Already deleted on another device: not this reviewer's change, nothing to record.
        if (result === 'deleted') afterReviewBookingWrite(recorded)
      })
      .catch((err: unknown) => {
        setRemovingLine(null)
        setError(reviewBookingErrorMessage(err))
      })
      .finally(() => setBusy(false))
  }

  const saveExtraAmount = () => {
    if (!editingExtra) return
    const { amount, error } = timesheetReviewAmountTyped(editAmount)
    setEditAmountError(error)
    if (amount == null) return
    const edited = draftAfterAmountEdit(draft, editingExtra, amount, { userId: viewer?.id ?? '', isReviewer: viewerIsReviewer })
    if (edited.refusal) setError(edited.refusal)
    else void persistOrReport(edited.draft)
    setEditingExtra(null)
  }

  // Rulebook 1.74.0 §13 (owner report 23 Nov: two "needs sign-off" pushes): one signature per press — a second click
  // before the first save finished would write a second signature (its own notice id, 1.60.1) and a second push.
  const signingRef = useRef(false)
  // 1.167.0 (P601): the bookings on the sheet as they were when they opened it to sign, once everything they are read
  // from has loaded. The rulebook compares them with the ones the signature records.
  const signBookingsShown = useRef<Parameters<typeof saveTimesheetDraft>[0]['bookingsShown']>(null)
  useEffect(() => {
    if (!signOpen) signBookingsShown.current = null
    else if (signInputsLoaded && !signBookingsShown.current) {
      signBookingsShown.current = draftSignedBookingRecord({ lines: payroll.lineItems, bookings, managerSiteBookings: sheetManagerBookings, timeZone })
    }
  }, [signOpen, signInputsLoaded, payroll.lineItems, bookings, sheetManagerBookings, timeZone])
  const handleOperativeSign = async () => {
    if (!viewer || !signature) return
    if (signingRef.current) return
    // Rulebook 1.90.0: a draft revision is with the reviewer — never signed by the person.
    if (!revisionDraftState.personMaySign) {
      setError(TIMESHEET_REVISION_DRAFT_REFUSED_MESSAGE)
      return
    }
    if (!payInputs.ready) {
      setError(payInputs.message)
      return
    }
    // Review #325 item 8: the record of what the person signs is built from every input the sheet is built from — the
    // bookings and pay inputs (`payInputs.ready`: bookings gate, organisation details incl. schedule options, rate
    // history), the operatives catalogue and the roster. Never store a record from a half-loaded screen.
    if (!signInputsLoaded) {
      setError(TIMESHEET_SIGN_INPUTS_LOADING_MESSAGE)
      return
    }
    signingRef.current = true
    setBusy(true)
    setError(null)
    try {
      const name = personSignatureName(viewer)
      const signedAt = new Date()
      const next = ownerSignedDraft({
        draft,
        name,
        signature,
        signedAt,
        lines: payroll.lineItems,
        bookings,
        managerSiteBookings: sheetManagerBookings,
        timeZone,
        subject: subjectUser,
        users,
      })
      // An edit made a moment ago is saved first, so the signature is judged against it and not refused for it.
      await saves.answered()
      await persist(next, { action: 'ownerSign', bookingsReopened }, signBookingsShown.current)
      // Owner decision 17 Nov (review of #363): this pay run no longer waits for the person — the sidebar triangle drops it
      // (the hub's own answer, `useMineChangedStore`; the hub replaces it the next time it works it out).
      useMineChangedStore.getState().resolvePeriod(mineChangedKey(organization?.id, subjectUser.id), periodStartKey(periodStart, timeZone))
      if (organization?.id && requiresLineManagerCounterSign(subjectUser, users)) {
        // Signature is already saved; inbox delivery is best-effort like iOS Task {}.
        afterPrimaryWrite('notifyTimesheetPendingManagerSignoff', notifyTimesheetPendingManagerSignoff({
          organizationId: organization.id,
          signedByUser: subjectUser,
          users,
          weekStart: periodStart,
          timeZone,
          revision: draft.revision ?? null,
          // Rulebook 1.60.1: one notice (and push) per signature, so a re-sign reaches the line manager.
          signedAt,
        }))
      }
      setSignOpen(false)
      setSignature(null)
    } catch (err: unknown) {
      // Not saved, so the signature does not stay on the screen.
      setDraft(draft)
      // Nor was a change made before it, when its own save failed: it is still only here.
      if (saveError.current) localEdits.current = true
      setError(plainErrorMessage(err, 'Failed to sign timesheet'))
      // 1.167.0 (P601): they would have signed figures this page had not shown. Back to the sheet, loaded again, so the
      // next Sign is for the new ones.
      if (err instanceof Error && err.message === TIMESHEET_SIGN_CHANGED_MESSAGE) {
        setSignOpen(false)
        setSignature(null)
        readSheetAgain()
      }
    } finally {
      signingRef.current = false
      setBusy(false)
    }
  }

  const handleManagerSign = async () => {
    // Rulebook 1.30.2: never a counter-signature on one's own sheet. 1.47.0: never while the person must sign again.
    if (!viewer || !signature || !viewerIsReviewer || waitingForPerson) return
    if (!payInputs.ready) {
      setError(payInputs.message)
      return
    }
    if (extrasPendingReview(draft) && (draft.expenseEntries.length > 0 || draft.priceWorkEntries.length > 0)) {
      setManagerSignOpen(false)
      setSignature(null)
      setExtrasReviewAlert(true)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const name = personSignatureName(viewer)
      // Rulebook 1.60.1: the counter-sign instant also keys its notices, so a counter-sign again is its own row and push.
      const managerSignedAt = new Date()
      await persist(
        {
        ...draft,
        managerSignedAt,
        managerSignedByName: name,
        managerSignedByUserId: viewer.id,
        managerSignatureImageBase64: signature,
        },
        // Rulebook 1.47.0: counter-signing a reopened sheet rebuilds the snapshot from the live bookings.
        // 1.54.0: late extras alone never rebuild the snapshot's labour (the approving save already added them).
        { action: 'counterSign', bookingsReopened }
      )
      if (organization?.id) {
        // Counter-sign is already saved; inbox delivery is best-effort.
        afterPrimaryWrite('notifyTimesheetSignedByManager', notifyTimesheetSignedByManager({
          organizationId: organization.id,
          subjectUser,
          signedByName: name,
          signedByUserId: viewer.id,
          users,
          weekStart: periodStart,
          weekEnd: periodEnd,
          timeZone,
          revision: draft.revision ?? null,
          signedAt: managerSignedAt,
          // Rulebook 1.74.0 (owner answer 23 Nov): the person is told their timesheet was updated when this line
          // manager changed bookings from the review under the person's current signature.
          changedByReviewer:
            timesheetSheetChangedByReviewer(signedTimesheetSheetFromDraft(draft)) ||
            // 1.76.0 (owner answer 23 Nov, b): signed price work or expenses changed in Make changes count too.
            bookingChange.signedEntriesChanged === true,
          // Rulebook 1.98.0 (owner 1 Dec, item 1): signed off again after a pay change — "changed and signed off".
          payChanged: bookingChange.waitingFor === 'lineManager' && (bookingChange.payChangedBookingIds?.length ?? 0) > 0,
        }))
      }
      setManagerSignOpen(false)
      setSignature(null)
      // Review of #427 (finding 2): signed off again — Make changes starts closed.
      setMakingChanges(false)
    } catch (err: unknown) {
      // Not saved (the person's signature changed meanwhile, say), so the sign-off does not stay on the screen.
      setDraft(draft)
      if (saveError.current) localEdits.current = true
      setError(plainErrorMessage(err, 'Failed to counter-sign'))
      // 1.171.0: they would have signed off figures this page had not shown. Back to the sheet, as for the person's own Sign.
      if (err instanceof Error && err.message === TIMESHEET_SIGN_CHANGED_MESSAGE) {
        setManagerSignOpen(false)
        setSignature(null)
        readSheetAgain()
      }
    } finally {
      setBusy(false)
    }
  }

  // Rulebook 1.55.0 §8: create the next revision — the person's own write ("Review and sign again", when a booking
  // change made it due) or a reviewer's ("Create revision"). One transaction creates only the new document; the page then
  // opens it like any open sheet. A reviewer's revision tells the person (`timesheet_revision_to_sign`).
  const handleCreateRevision = async () => {
    // The live lines must be complete (bookings and pay inputs loaded) before decisions are compared with them.
    if (!organization?.id || !latestVersion || !revisionCheck.allowed || busy || !payInputs.ready || !snapshotState.ready) return
    setBusy(true)
    setError(null)
    try {
      ownRevisionWrite.current = true
      // Finding 6 (a): the live lines decide which labour decisions the revision keeps (unchanged bookings only).
      const result = await createTimesheetRevision({
        organizationId: organization.id,
        previousDocumentId: latestVersion.documentId,
        // Review of #344 (M1): the person's own revision copies every labour decision exactly.
        writerIsSubject: mode === 'mine',
        liveLines: payroll.lineItems.map((line) => ({ id: line.id, bookingFingerprint: line.bookingFingerprint ?? null, amount: line.amount, paidHours: line.paidHours })),
        // Rulebook 1.90.0 (owner 24 Nov, point 4): a reviewer's revision starts as a draft; the person is told only when
        // the reviewer sends it (`handleSendRevision`), never at create.
        draft: mode !== 'mine',
      })
      if (result.status === 'not-exported' || result.status === 'missing') setError(revisionCheck.message || 'This timesheet could not be revised.')
      setLoadAttempt((attempt) => attempt + 1)
    } catch (err: unknown) {
      ownRevisionWrite.current = false
      setError(plainErrorMessage(err, 'Failed to create the revision'))
    } finally {
      setBusy(false)
    }
  }

  /** Rulebook 1.90.0: Save changes and send — end the draft, then tell the person (`timesheet_revision_to_sign`). */
  const handleSendRevision = async () => {
    const documentId = sourceDocumentId.current
    if (!organization?.id || !documentId || !revisionDraftState.canSend || busy) return
    setBusy(true)
    setError(null)
    try {
      const sent = await sendTimesheetRevisionDraft({ organizationId: organization.id, documentId })
      if (sent && viewer && viewer.id !== subjectUser.id) {
        afterPrimaryWrite('notifyTimesheetRevisionToSign', notifyTimesheetRevisionToSign({
          organizationId: organization.id,
          subjectUser,
          actorUserId: viewer.id,
          users,
          revisionDocumentId: documentId,
          weekStart: periodStart,
          timeZone,
        }))
      }
      setReviewNotice(sent ? TIMESHEET_REVISION_DRAFT_SENT_MESSAGE : null)
      setLoadAttempt((attempt) => attempt + 1)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'The revision could not be sent.'))
    } finally {
      setBusy(false)
    }
  }

  /** The undo's result as one line: done, or which bookings were left as they are and why. */
  const undoResultText = (result: TimesheetReviewerUndoResult, done: string): string =>
    result.refused.length === 0 ? done : [done, ...result.refused.map((row) => row.message)].join(' ')

  /** Rulebook 1.90.0 (owner 24 Nov): Cancel changes — undo this making-changes session after a confirm. */
  const handleCancelChanges = async () => {
    const documentId = sourceDocumentId.current
    if (!organization?.id || !documentId || !viewer || !cancelChangesOffered || busy) return
    if (!window.confirm(timesheetReviewerCancelChangesConfirmMessage(undoRecordCount))) return
    setBusy(true)
    setError(null)
    try {
      const result = await cancelTimesheetReviewerChanges(firestoreDb, { organizationId: organization.id, userId: viewer.id, documentId, timeZone })
      setMakingChanges(false)
      setReviewNotice(undoResultText(result, TIMESHEET_REVIEWER_CANCEL_CHANGES_DONE_MESSAGE))
      setLoadAttempt((attempt) => attempt + 1)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'The changes could not be cancelled.'))
    } finally {
      setBusy(false)
    }
  }

  /** Rulebook 1.90.0: Cancel revision — after a confirm, undo the draft's changes, then delete the draft. */
  const handleCancelRevision = async () => {
    const documentId = sourceDocumentId.current
    if (!organization?.id || !documentId || !viewer || !revisionDraftState.canCancel || busy) return
    const removedCount = Object.values((draft.reviewerBookingEdits ?? {}) as Record<string, { deleted?: unknown; restoredAs?: unknown }>).filter(
      (row) => row && row.deleted === true && !row.restoredAs
    ).length
    if (!window.confirm(timesheetRevisionCancelConfirmMessage(revisionCopy.label, revisionDraftState.changes.bookingEdits, removedCount))) return
    setBusy(true)
    setError(null)
    try {
      // Owner 24 Nov: the same restore as Cancel changes first. Rulebook 1.98.0 (owner 1 Dec, item 6): when any change
      // could not be undone the draft is KEPT and the refusals are shown (`timesheetRevisionCancelOutcome`), as on iOS.
      const undo = await cancelTimesheetReviewerChanges(firestoreDb, { organizationId: organization.id, userId: viewer.id, documentId, timeZone })
      const outcome = timesheetRevisionCancelOutcome({ refusedCount: undo.refused.length })
      if (!outcome.deleteDraft) {
        setReviewNotice(undoResultText(undo, outcome.message))
      } else {
        ownRevisionWrite.current = true
        const cancelled = await cancelTimesheetRevisionDraft({ organizationId: organization.id, documentId })
        setReviewNotice(cancelled ? undoResultText(undo, outcome.message) : null)
      }
      setLoadAttempt((attempt) => attempt + 1)
    } catch (err: unknown) {
      ownRevisionWrite.current = false
      setError(plainErrorMessage(err, 'The revision could not be cancelled.'))
    } finally {
      setBusy(false)
    }
  }

  // Download only — iOS Generate Invoice does not set exportedAt. Email and export does.
  const runInvoiceGeneration = async (taxIds: { utrNumber?: string; vatNumber?: string } = invoiceTaxIds) => {
    if (!organization || !fullyApproved || !payInputs.ready || snapshotBeingRebuilt) return
    const subject = subjectForUser(subjectUser, operatives)
    const lines = invoiceLinesForTimesheet({
      payroll,
      // 17 Nov: the invoice is built from exactly the figures the screen shows (`draftForFigures`), never a stale copy.
      draft: figuresDraft,
      timeZone,
      // Rulebook 1.53.0 (B12): the invoice applies the decisions (`decided`) even before a signed snapshot is written:
      // the same invoice the summary shows. 1.167.0: on a self-signed sheet too, unless it is exported already.
      extrasMode: decisions.inTotals ? 'export' : 'raw',
      standardDayHours: weekdayPaidHours(payrollPolicy),
      standardDayHoursOn: (date: Date) => weekdayPaidHours(policyOnDay(date)),
      dayPolicyOn: policyOnDay,
      currencyCode: currency,
      // Rulebook 1.11.0: only the self-employed days of the period reach the invoice.
      timesheetDays: subjectUser ? timesheetDayKeysForPeriod(subjectUser, periodStart, periodEnd, timeZone) : [],
    })
    const invoiceHours = draftTimesheetTotals({
      lines: payroll.lineItems,
      draft: figuresDraft,
      decided: decisions.inTotals,
      timesheetDays: subjectUser ? timesheetDayKeysForPeriod(subjectUser, periodStart, periodEnd, timeZone) : [],
      timeZone,
    }).hours
    const notes = invoiceRateChangeNotes({
      history,
      user: subjectUser,
      operatives,
      periodStart,
      periodEnd,
      timeZone,
      currencyCode: currency,
    })
    const html = buildTimesheetInvoiceHtml({
      organizationName: organization.name || 'Organisation',
      subject,
      weekStart: periodStart,
      weekEnd: periodEnd,
      // Rulebook 1.53.0 (B15, review of #331): the invoice's hours are the same `timesheetTotals.hours` as the screen,
      // for the same rows.
      totalHours: invoiceHours,
      totalDays: invoiceHours / Math.max(weekdayPaidHours(payrollPolicy), 0.01),
      amount: invoiceLinesTotal(lines),
      vatNumber: taxIds.vatNumber,
      utrNumber: taxIds.utrNumber,
      timeZone,
      standardDayHours: weekdayPaidHours(payrollPolicy),
      lines,
      notes,
      currencyCode: currency,
      invoiceNumber: revisionCopy.invoiceNumber,
      revisionNote: revisionCopy.note,
    })
    const pdf = await buildTimesheetInvoicePdfAllLetters({
      organizationName: organization.name || 'Organisation',
      subject,
      weekStart: periodStart,
      weekEnd: periodEnd,
      amount: invoiceLinesTotal(lines),
      vatNumber: taxIds.vatNumber,
      utrNumber: taxIds.utrNumber,
      timeZone,
      lines,
      notes,
      currencyCode: currency,
      invoiceNumber: revisionCopy.invoiceNumber,
      revisionNote: revisionCopy.note,
    }).catch(() => null)
    setError((shown) => (!pdf ? PDF_LOAD_FAILED_MESSAGE : shown === PDF_LOAD_FAILED_MESSAGE ? null : shown))
    if (!pdf) return
    setInvoiceHtml(html)
    setInvoicePdf(pdf)
    setInvoiceEvidenceNote(null)
    // Rulebook 1.45.0 §8 (`timesheetEvidencePages`): one page per piece of evidence on the invoice's price work and
    // expense rows, after the invoice.
    const sheetId = sourceDocumentId.current || timesheetDocId(subjectUser.id, periodStart, timeZone)
    const pages = timesheetEvidencePages({
      rows: lines
        .filter((line) => (line.kind === 'priceWork' || line.kind === 'expense') && line.entryId)
        .map((line) => ({ kind: line.kind as string, id: line.entryId as string, amount: line.amount })),
      entries: parseTimesheetEntries(sheetId, draftToFirestoreMap(draft), {
        timeZone,
        organizationId: organization.id,
        ownerUserIds: timesheetEvidenceOwnerIds(sheetId, { userId: subjectUser.id }, subjectEvidenceOwnerIds(subjectUser, users)),
      }),
      currency,
    })
    if (pages.length > 0) {
      setInvoiceEvidenceBusy(true)
      void appendTimesheetEvidencePages(pdf, pages, {
        readFile: storedFileBytes,
        currencyCode: currency,
        footer: [organization.name || 'Organisation', TIMESHEET_DOCUMENT_TITLE, subject.name].filter(Boolean).join(' · '),
      })
        .then(({ bytes, notDrawn }) => {
          setInvoicePdf(bytes)
          setInvoiceEvidenceNote(
            notDrawn > 0 ? `${notDrawn} piece(s) of evidence could not be shown in the PDF and are listed instead.` : `${pages.length} evidence page${pages.length === 1 ? '' : 's'} added after the timesheet.`
          )
        })
        .catch(() => setInvoiceEvidenceNote('The evidence pages could not be added. The timesheet is ready without them.'))
        .finally(() => setInvoiceEvidenceBusy(false))
    }
  }

  const canViewSubjectTaxIds = Boolean(
    viewer &&
      canViewSensitiveProfile({
        viewerRole: staffAccountRole(viewer),
        viewerUserId: viewer.id,
        subjectUserId: subjectUser.id,
      })
  )

  const handleInvoice = async () => {
    if (!organization || !fullyApproved) return
    if (!payInputs.ready) {
      setError(payInputs.message)
      return
    }
    let taxIds: { utrNumber?: string; vatNumber?: string } = {}
    if (exportIncludesSensitiveFields({ requested: includeTaxIds, canView: canViewSubjectTaxIds })) {
      try {
        const loaded = await loadTaxIds(subjectUser.id, subjectUser)
        taxIds = { utrNumber: loaded.utrNumber || undefined, vatNumber: loaded.vatNumber || undefined }
      } catch {
        taxIds = {}
      }
      setInvoiceTaxIds(taxIds)
      if (!taxIds.utrNumber) {
        setUtrWarningOpen(true)
        return
      }
    } else {
      setInvoiceTaxIds({})
    }
    await runInvoiceGeneration(taxIds)
  }

  const setLineDecision = (lineId: string, decision: TimesheetManagerDecision, revisedAmount?: number | null) => {
    void persistOrReport({
      ...draft,
      payrollLineReviews: {
        ...draft.payrollLineReviews,
        [lineId]: { decision, revisedAmount: revisedAmount ?? null },
      },
    })
  }

  if (loading)
    return (
      <>
        <PageBand back={back} title={heading} />
        <LoadingSpinner />
      </>
    )

  // 1.43.0 (review r318): the sheet could not be loaded. No blank sheet is shown to edit, sign or add to — only the
  // message and Retry, until it loads.
  if (loadFailed)
    return (
      <>
        <PageBand back={back} title={heading} />
        <Note tone="red" role="alert">
          {TIMESHEET_HISTORY_LOAD_FAILED_MESSAGE}{' '}
          <button
            type="button"
            className="pu-link"
            style={{ fontWeight: 600, textDecoration: 'underline' }}
            onClick={() => setLoadAttempt((value) => value + 1)}
          >
            Retry
          </button>
        </Note>
      </>
    )

  if (signOpen || managerSignOpen) {
    const signTotals = draftTimesheetTotals({
      lines: payroll.lineItems,
      // 1.167.0 (P601): the same figures as the sheet behind it, the line manager's decisions included.
      draft: figuresDraft,
      decided: true,
      reviewing: managerSignOpen,
      timesheetDays: sheetDays,
      timeZone,
    })
    const hoursAmount = signTotals.labour
    const priceWorkAmount = signTotals.priceWork
    const expenses = signTotals.expenses
    const signerName = personSignatureName(viewer) || 'User'
    return (
      <SignSheet
        periodTitle={periodTitle}
        hoursAmount={hoursAmount}
        priceWorkAmount={priceWorkAmount}
        expensesAmount={expenses}
        rateNote={timesheetRateMissingNote(payroll.lineItems)}
        signerName={signerName}
        signature={signature}
        onSignature={setSignature}
        confirmTitle={
          managerSignOpen
            ? 'Sign off & finalise'
            : needsCounterSign
              ? 'Confirm and send to line managers'
              : 'Confirm Signature and Approve'
        }
        managerMode={managerSignOpen}
        busy={busy}
        heading={heading}
        outerBack={back}
        reviewerChanges={managerSignOpen ? null : reviewerChanges}
        summaryRows={sheetRows.length === 0 ? undefined : sheetRows.map((row) =>
          row.kind === 'leave' ? (
            <LeaveInfoLine key={row.key} leave={row.leave} timeZone={timeZone} />
          ) : (
            <PayrollLine
              key={row.key}
              line={row.line}
              allLines={payroll.lineItems}
              draft={draft}
              managerHasSigned={decisionsApply}
              canReview={false}
              reviewing={mode === 'review'}
              dayPolicy={policyOnDay(row.line.date)}
              timeZone={timeZone}
              actions={{ approve: false, removeBooking: false, editBooking: false }}
              onApprove={() => undefined}
              onDecline={() => undefined}
              onEdit={() => undefined}
            />
          )
        )}
        onCancel={() => {
          setSignOpen(false)
          setManagerSignOpen(false)
          setSignature(null)
        }}
        onConfirm={() => void (managerSignOpen ? handleManagerSign() : handleOperativeSign())}
      />
    )
  }

  const reviewName = personSignatureName(subjectUser)
  const bandStats: StatItem[] =
    mode === 'review'
      ? [
          {
            value: money(hoursSubtotal, currency),
            label: `Hours · ${payroll.shiftCount} shifts (${formatTimesheetHours(totals.hours)}h)`,
          },
          { value: money(overtimeAmount, currency), label: 'Overtime', tone: 'amber' },
          { value: money(extrasTotal, currency), label: `Price work · ${draft.priceWorkEntries.length}` },
          { value: money(expensesAmount, currency), label: `Expenses · ${draft.expenseEntries.length}` },
        ]
      : [
          { value: money(hoursSubtotal, currency), label: 'Hours subtotal' },
          ...(overtimeAmount > 0 ? [{ value: money(overtimeAmount, currency), label: 'Overtime', tone: 'amber' as const }] : []),
          ...(shownTotals.extrasShown
            ? [{ value: money(shownTotals.extras, currency), label: shownTotals.extrasLabel }]
            : []),
        ]
  const totalLabel = mode === 'review' && managerHasSigned ? 'Approved total' : 'Total'
  const adjustmentRows = managerHasSigned ? managerAdjustmentRows(draft, currency, payroll.lineItems, timeZone) : []

  return (
    <>
      <PageBand
        back={back}
        eyebrow={`${heading} · ${mode === 'review' ? 'Breakdown' : 'This period'}${revisionCopy.label ? ` · ${revisionCopy.label}` : ''}`}
        title={mode === 'review' ? reviewName : periodTitle}
        subtitle={mode === 'review' ? periodTitle : undefined}
        actions={mode === 'review' ? <ReviewStatusCapsule signed={Boolean(draft.operativeSignedAt) && !waitingForPerson} /> : undefined}
        aside={
          <>
            <span>{totalLabel}</span>
            <b>{money(total, currency)}</b>
          </>
        }
      >
        <StatRow items={bandStats} />
      </PageBand>
      <PayInputsBanner inputs={payInputs} />
      {/*
        Rulebook 1.90.0 (owner 24 Nov, point 5): one calm layout under the band — ONE status card (whose turn, any error,
        this state's actions and one help line), the "Changed since you signed" card when it applies, then ONE notes
        card (every notice, one row each; Earlier versions at its foot). The handlers and words are unchanged.
      */}
      <TimesheetStatusCard
        step={nextStep}
        error={error}
        invoiceButton={
          mode === 'mine' && fullyApproved ? (
            <>
              <PuButton variant="green" disabled={busy || !generateButton.enabled} onClick={() => void handleInvoice()}>
                {TIMESHEET_GENERATE_LABEL}
              </PuButton>
              {generateButton.reason ? <p className="pu-sub" style={{ margin: '4px 0 0', maxWidth: 260 }}>{generateButton.reason}</p> : null}
            </>
          ) : null
        }
        actions={
          revisionDraftState.reviewerActs ? (
            <>
              {/* Grey until the draft holds a change, then blue (owner 24 Nov). */}
              <PuButton variant="primary" disabled={busy || !revisionDraftState.canSend} onClick={() => void handleSendRevision()}>
                {revisionDraftState.sendLabel}
              </PuButton>
              <PuButton variant="danger" disabled={busy || !revisionDraftState.canCancel} onClick={() => void handleCancelRevision()}>
                {revisionDraftState.cancelLabel}
              </PuButton>
            </>
          ) : correction.action === 'makeChanges' && makingChanges ? (
            <>
              <PuButton onClick={() => setMakingChanges(false)}>{TIMESHEET_MAKE_CHANGES_CANCEL_LABEL}</PuButton>
              {cancelChangesOffered ? (
                <PuButton variant="danger" disabled={busy} onClick={() => void handleCancelChanges()}>
                  {TIMESHEET_REVIEWER_CANCEL_CHANGES_LABEL}
                </PuButton>
              ) : null}
            </>
          ) : correction.action && correction.hasButton ? (
            <>
            {/* Point 1 (1.77.0): one "Correct this timesheet" entry over the existing paths. */}
            <PuButton
              variant="primary"
              disabled={
                correction.action === 'makeChanges'
                  ? busy || !payInputs.ready || !bookingsLoaded || bookingsFailed || !operativesLoaded
                  : correction.action === 'createRevision' || correction.action === 'reviewAndSignAgain'
                  ? busy || !signInputsLoaded || !payInputs.ready || !snapshotState.ready
                  : false
              }
              onClick={() => {
                if (correction.action === 'makeChanges') setMakingChanges(true)
                else if (correction.action === 'createRevision' || correction.action === 'reviewAndSignAgain') void handleCreateRevision()
                else if (correction.action === 'addLateExtras') {
                  addExtrasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                  addExtrasRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true })
                }
              }}
            >
              {correction.label}
            </PuButton>
              {cancelChangesOffered ? (
                <PuButton variant="danger" disabled={busy} onClick={() => void handleCancelChanges()}>
                  {TIMESHEET_REVIEWER_CANCEL_CHANGES_LABEL}
                </PuButton>
              ) : null}
            </>
          ) : cancelChangesOffered ? (
            <PuButton variant="danger" disabled={busy} onClick={() => void handleCancelChanges()}>
              {TIMESHEET_REVIEWER_CANCEL_CHANGES_LABEL}
            </PuButton>
          ) : null
        }
        help={
          revisionDraftState.reviewerActs
            ? revisionDraftState.help
            : revisionDraftState.personMessage ?? (correction.action ? (correction.hasButton ? correction.help : [correction.label, correction.help].filter(Boolean).join(' — ')) : null)
        }
      >
        {/* Owner 24 Nov: what changed since it was signed, then every notice, in this same card above the buttons. */}
        {showChangeDetails ? <TimesheetChangesCard details={changeDetails} embedded /> : null}
        {reviewerChanges && reviewerChanges.rows.length > 0 ? <TimesheetChangesCard details={reviewerChanges} embedded /> : null}
        <TimesheetNoticesCard
          embedded
          notices={(() => {
          const notices: TimesheetNotice[] = []
          if (snapshotBeingRebuilt) notices.push({ key: 'rebuilt', tone: 'info', content: snapshotRebuiltNote })
          // "Keep reviewing" has nothing to say once the sheet is signed off; a sheet its change reopened is not. "Ready to
          // sign" has nothing to say once the person has signed it.
          const reviewNoticeOver =
            (reviewNotice === TIMESHEET_REVIEW_BOOKING_UPDATED_MESSAGE && fullyApproved) ||
            (reviewNotice === TIMESHEET_REVISION_DRAFT_SENT_MESSAGE && Boolean(draft?.operativeSignedAt))
          if (reviewNotice && !reviewNoticeOver) {
            notices.push({ key: 'review', tone: reviewNotice === TIMESHEET_REVIEW_BOOKING_NOT_RECORDED_MESSAGE || reviewNotice === TIMESHEET_SIGNATURE_REMOVED_MESSAGE ? 'amber' : 'green', content: reviewNotice })
          }
          if (notSavedMessage) {
            notices.push({
              key: 'not-saved',
              tone: 'amber',
              content: (
                <>
                  {notSavedMessage}{' '}
                  <button type="button" className="pu-linkbtn" onClick={() => showNotSaved(notSavedSheet, [])}>
                    Close
                  </button>
                </>
              ),
            })
          }
          // Review of #427 (finding 7): while only ⚙ / ✕ are open on a signed-off sheet, say what they do.
          if (makingChanges && makeChangesAction === 'reopenReview') notices.push({ key: 'making', tone: 'amber', content: TIMESHEET_MAKE_CHANGES_ACTIVE_NOTE })
          // 1.76.0 (B1): the reviewer may change an open revision's bookings before the person signs it.
          if (reviewerBookingEditsOpen && !canManagerReview && makeChangesAction !== 'reopenReview') {
            notices.push({ key: 'revedit', tone: 'info', content: TIMESHEET_REVISION_REVIEWER_EDIT_NOTE })
          }
          if (updatedElsewhere) {
            notices.push({ key: 'elsewhere', tone: 'amber', content: 'This timesheet was updated on another device. It will refresh when you finish this change.' })
          }
          if (revisionCopy.label) {
            notices.push({
              key: 'revision',
              tone: 'info',
              content: (
                <>
                  <b>{revisionCopy.label}</b>
                  {revisionCopy.differenceText ? ` · ${revisionCopy.differenceText} from the previous version` : ''}
                </>
              ),
            })
          }
          if (revisionDue.due) {
            notices.push({ key: 'due', tone: 'amber', content: mode === 'mine' ? revisionDue.message : revisionDue.reviewerMessage })
          }
          // Point 3 (owner 24 Nov): overlapping bookings are one row here, not a coloured tile on every line.
          const overlapDays = Array.from(
            new Set(payroll.lineItems.filter((line) => line.isOverlapping === true).map((line) => abbreviatedDate(line.date, timeZone)))
          )
          if (overlapDays.length > 0) {
            notices.push({
              key: 'overlap',
              tone: 'amber',
              content: (
                <>
                  {overlappingBookingNote({ reviewing: mode === 'review' })} <span className="pu-sub">({overlapDays.join(', ')})</span>
                </>
              ),
            })
          }
          return notices
        })()}
        />
      </TimesheetStatusCard>
      {/* Rulebook 1.90.0 (owner 24 Nov): Earlier versions stays its own section, below the one top card. */}
      {(() => {
        const earlier = timesheetEarlierVersions(versionChain).length > 0 ? (
            <TimesheetRevisionPanel
              mode={mode}
              revisionLabel=""
              differenceText={null}
              due={{ ...revisionDue, due: false }}
              earlier={timesheetEarlierVersions(versionChain)}
              chain={versionChain}
              latestTotal={total}
              timeZone={timeZone}
              currency={currency}
            />
          ) : null
        return earlier ? <section className="pu-card pu-versions" aria-label="Earlier versions">{earlier}</section> : null
      })()}

      {adjustmentRows.length > 0 ? (
        <AdjustmentSummaryCard managerName={draft.managerSignedByName} rows={adjustmentRows} />
      ) : null}

      <div className="pu-grid2">
        <div className="pu-col">
          <Card
            title={mode === 'review' ? 'Breakdown' : 'This period'}
            subtitle={
              canManagerReview
                ? 'Review each day, expense and price-work line. On a day, ✓ approves it, ✕ removes the booking and ⚙ changes the booking — make as many changes as you need; the person sees them when you counter-sign. On price work and expenses, ✓ approve, ✕ decline, or edit.'
                : undefined
            }
          >
            {sheetRows.length === 0 ? (
              <EmptyState
                title={
                  mode === 'review'
                    ? 'No bookings found for this period.'
                    : 'No bookings found for this payment period yet. Hours from site, office, site survey and other schedule entries will appear here automatically.'
                }
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'day', label: 'Day' },
                  { key: 'booking', label: 'Booking' },
                  { key: 'calc', label: 'Calculation' },
                  { key: 'amount', label: 'Amount', align: 'right' },
                ]}
              >
                {sheetRows.map((row) =>
                  row.kind === 'leave' ? (
                    <LeaveInfoLine key={row.key} leave={row.leave} timeZone={timeZone} />
                  ) : (
                    <PayrollLine
                      key={row.key}
                      line={row.line}
                      allLines={payroll.lineItems}
                      draft={draft}
                      managerHasSigned={decisionsApply}
                      canReview={canManagerReview}
                      bookingEditsOnly={!canManagerReview && reviewerBookingEditsOpen}
                      reviewing={mode === 'review'}
                      dayPolicy={policyOnDay(row.line.date)}
                      timeZone={timeZone}
                      actions={timesheetLabourLineReviewActions({
                        sheet: { exportedAt: draft.exportedAt ?? null },
                        line: { ...row.line, isLeave: false },
                      })}
                      onApprove={() => setLineDecision(row.line.id, 'approved')}
                      onDecline={() => startRemoveLine(row.line)}
                      onEdit={() => openPayrollHoursEditor(row.line)}
                    />
                  )
                )}
              </DataTable>
            )}
            <div className="pu-totals">
              {mode === 'review' ? (
                <>
                  <Row
                    label={`Hours · ${payroll.shiftCount} shifts (${formatTimesheetHours(totals.hours)}h)`}
                    value={money(hoursSubtotal, currency)}
                  />
                  <Row label="Overtime" value={money(overtimeAmount, currency)} />
                  <Row label={`Price work · ${draft.priceWorkEntries.length}`} value={money(extrasTotal, currency)} />
                  <Row label={`Expenses · ${draft.expenseEntries.length}`} value={money(expensesAmount, currency)} />
                </>
              ) : (
                <>
                  <Row label="Hours subtotal" value={money(hoursSubtotal, currency)} strong />
                  {overtimeAmount > 0 ? <Row label="Overtime" value={money(overtimeAmount, currency)} /> : null}
                  {shownTotals.extrasShown ? (
                    <div className="r">
                      <span>{shownTotals.extrasLabel}</span>
                      {shownTotals.extrasWas != null ? (
                        <span style={{ textAlign: 'right' }}>
                          <span className="pu-sub" style={{ textDecoration: 'line-through' }}>
                            {money(shownTotals.extrasWas, currency)}
                          </span>
                          <b style={{ color: 'var(--pu-c-green-ink)' }}>{money(shownTotals.extras, currency)}</b>
                        </span>
                      ) : (
                        <b>{money(shownTotals.extras, currency)}</b>
                      )}
                    </div>
                  ) : null}
                </>
              )}
              <div className="r big">
                <span>{totalLabel}</span>
                <span>{money(total, currency)}</span>
              </div>
              {mode === 'review' && draft.managerNote.trim() ? (
                <div style={{ paddingTop: 8 }}>
                  <b>Note to manager</b>
                  <p className="pu-sub" style={{ fontSize: 13.5, marginTop: 2 }}>{draft.managerNote}</p>
                </div>
              ) : null}
              {shownTotals.note ? <span className="pu-sub">{shownTotals.note}</span> : null}
            </div>
          </Card>

          {mode === 'mine' && draft.priceWorkEntries.length > 0 ? (
            <ExtraList
              title={entryTitles.priceWork}
              items={draft.priceWorkEntries.map((item) => ({
                id: item.id,
                title: item.title,
                jobNumber: priceWorkJobNumberText(item.jobNumber),
                details: item.details,
                amount: effectivePriceWorkAmount(item, decisionsApply || timesheetEntryDeclinedWaiting(item)),
                original: item.amount,
                decision: item.managerDecision,
                removed: decisionsApply && item.managerDecision === 'declined',
                statusLabel: timesheetEntryDeclinedWaiting(item) ? TIMESHEET_ENTRY_DECLINED_WAITING_LABEL : null,
                evidence: item.evidence ?? [],
                legacyReceipt: null,
              }))}
              managerHasSigned={managerHasSigned}
              decisionsApply={decisionsApply}
              canEdit={entryAccess.allowed}
              onEdit={(id) => beginEditEntry('priceWork', id)}
              onDelete={(id) => deleteEntry('priceWork', id)}
            />
          ) : null}
          {mode === 'mine' && draft.expenseEntries.length > 0 ? (
            <ExtraList
              title={entryTitles.expenses}
              items={draft.expenseEntries.map((item) => ({
                id: item.id,
                title: item.title,
                jobNumber: item.jobNumber.trim(),
                details: item.details,
                amount: effectiveExpenseAmount(item, decisionsApply || timesheetEntryDeclinedWaiting(item)),
                original: item.amount,
                decision: item.managerDecision,
                removed: decisionsApply && item.managerDecision === 'declined',
                statusLabel: timesheetEntryDeclinedWaiting(item) ? TIMESHEET_ENTRY_DECLINED_WAITING_LABEL : null,
                evidence: item.evidence ?? [],
                legacyReceipt: item.receiptName || null,
              }))}
              managerHasSigned={managerHasSigned}
              decisionsApply={decisionsApply}
              canEdit={entryAccess.allowed}
              onEdit={(id) => beginEditEntry('expense', id)}
              onDelete={(id) => deleteEntry('expense', id)}
            />
          ) : null}
          {mode === 'mine' && lateExtras.length > 0 ? (
            <ExtraList
              title="Added after sign-off"
              items={lateExtras.map((item) => ({
                id: item.id,
                title: item.kind === 'priceWork' ? `Price work · ${item.title}` : `Expense · ${item.title}`,
                jobNumber: item.kind === 'priceWork' ? priceWorkJobNumberText(item.jobNumber) : item.jobNumber.trim(),
                details: item.details,
                amount:
                  item.managerDecision === 'approved' || item.managerDecision === 'edited'
                    ? timesheetEntryEffectiveAmount(item.managerDecision, item.managerRevisedAmount, item.amount)
                    : // Rulebook 1.98.0 (owner 1 Dec, item 7): edited after its approval — the amount last approved
                      // (still on the signed copy) is shown, beside "Changed, waiting for approval".
                      item.lateReason === 'stale-review'
                      ? (draftLateExtraSignedAmount(draft, item.id) ?? 0)
                      : 0,
                original: item.amount,
                decision: item.managerDecision,
                removed: item.managerDecision === 'declined',
                evidence: item.evidence ?? [],
                legacyReceipt: null,
                statusLabel: timesheetLateExtraLabel({
                  state:
                    item.lateState ??
                    (item.managerDecision === 'pending' ? 'pending' : item.managerDecision === 'declined' ? 'declined' : 'approved'),
                  reason: item.lateReason,
                }),
              }))}
              managerHasSigned
              decisionsApply
              canEdit={lateAllowed.allowed}
              onEdit={(id) => {
                const found = lateExtras.find((entry) => entry.id === id)
                if (found) beginEditLate(found.kind, id)
              }}
              onDelete={(id) => deleteLate(id)}
            />
          ) : null}
          {mode === 'review' ? (
            <ReviewExtras
              draft={draft}
              canReview={canManagerReview}
              canReviewLate={canReviewLateExtras}
              // 1.167.0: nobody counter-signs a self-signed sheet, so a declined entry the person changed is decided here.
              canReviewDeclined={mode === 'review' && viewerIsReviewer && sheetSelfSigned && !draftStoredExported(draft)}
              // Rulebook 1.76.0 (owner answer 23 Nov, b): in Make changes mode the line manager may also remove (✕) or
              // change (⚙) the signed price work and expenses; there is nothing to approve (✓).
              canChangeSigned={makingChanges && !canManagerReview}
              timeZone={timeZone}
              onSave={(next) => void persistOrReport(next)}
              onEditExtra={(type, id, title, original, current, late) => {
                // The amount the person entered, also after a line manager changed it.
                setEditingExtra({ type, id, title, original, late: late === true })
                setEditAmount(current.toFixed(2))
                setEditAmountError(null)
              }}
            />
          ) : null}
        </div>

        <div className="pu-col">
          {mode === 'mine' ? (
            <>
              <PaymentRunsBox invoicing={invoicing} />

              <div ref={addExtrasRef}>
              <Card title="Add to this timesheet">
                {!extrasAllowed.allowed ? (
                  <div className="pu-card-b" style={{ paddingBottom: 0 }}>
                    <Note tone="amber">{lateAllowed.allowed ? TIMESHEET_LATE_EXTRA_ADD_CONFIRM_MESSAGE : lateAllowed.message ?? extrasAllowed.message}</Note>
                  </div>
                ) : null}
                <div className="pu-card-b pu-tiles">
                  <button
                    type="button"
                    onClick={() => beginExtra('priceWork')}
                    className="pu-tilebtn"
                    disabled={!extrasAllowed.allowed && !lateAllowed.allowed}
                    aria-disabled={!extrasAllowed.allowed && !lateAllowed.allowed}
                    style={extrasAllowed.allowed || lateAllowed.allowed ? undefined : { opacity: 0.5, cursor: 'not-allowed' }}
                  >
                    <IconTile tone="purple" size="sm"><BriefcaseIcon /></IconTile>
                    <span className="pu-tilebtn-t">
                      <b>Price Work</b>
                      <small>Agreed extras</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => beginExtra('expense')}
                    className="pu-tilebtn"
                    disabled={!extrasAllowed.allowed && !lateAllowed.allowed}
                    aria-disabled={!extrasAllowed.allowed && !lateAllowed.allowed}
                    style={extrasAllowed.allowed || lateAllowed.allowed ? undefined : { opacity: 0.5, cursor: 'not-allowed' }}
                  >
                    <IconTile tone="green" size="sm"><ReceiptPercentIcon /></IconTile>
                    <span className="pu-tilebtn-t">
                      <b>Expenses</b>
                      <small>+ receipts</small>
                    </span>
                  </button>
                </div>
              </Card>
              </div>

              {needsCounterSign && revisionDraftState.personMaySign ? (
                <Card title="Note to manager">
                  <div className="pu-card-b">
                    <textarea
                      aria-label="Note to manager"
                      value={draft.managerNote}
                      onChange={(event) => {
                        localEdits.current = true
                        setDraft({ ...draft, managerNote: event.target.value })
                      }}
                      onBlur={(event) => void persistOrReport({ ...draft, managerNote: event.currentTarget.value })}
                      className="pu-inp"
                    />
                  </div>
                </Card>
              ) : null}

              <Note tone="red">{hoursWarningCopy(subjectUser, users)}</Note>

              {waitingForPerson ? (
                <Note tone="amber" icon={<BookingsChangedWarning />}>
                  {SIGNED_TIMESHEET_CHANGED_MESSAGE}
                </Note>
              ) : canCounterSignAgain ? (
                <Note tone="amber">Signed again — waiting for your line manager to counter-sign the new figures.</Note>
              ) : bookingChange.exported && bookingChange.changed && !revisionDue.due ? (
                <Note tone="info">{bookingChange.reviewerMessage}</Note>
              ) : null}

              {!revisionDraftState.personMaySign ? (
                // Rulebook 1.90.0: never offer signing on a draft revision (the rules refuse it too).
                <Note tone="info">{TIMESHEET_REVISION_DRAFT_REFUSED_MESSAGE}</Note>
              ) : !draft.operativeSignedAt || changeActions.personMaySignAgain ? (
                <PuButton variant="primary" block disabled={!payInputs.ready} onClick={() => setSignOpen(true)}>
                  {!payInputs.ready && snapshotState.message && !snapshotState.ready
                    ? snapshotState.message
                    : changeActions.personMaySignAgain
                      ? 'Review and sign again'
                      : 'Continue to sign'}
                </PuButton>
              ) : (
                <SignedBlock
                  base64={draft.operativeSignatureImageBase64}
                  caption={`Signed by ${draft.operativeSignedByName || 'Operative'} on ${signedStamp(draft.operativeSignedAt, timeZone)}`}
                />
              )}

              {needsCounterSign && draft.managerSignedAt && !bookingsReopened ? (
                <SignedBlock
                  base64={draft.managerSignatureImageBase64}
                  caption={`Manager: ${draft.managerSignedByName || 'Line manager'} · ${signedStamp(draft.managerSignedAt, timeZone)}`}
                />
              ) : null}

              {fullyApproved ? (
                <>
                  {canViewSubjectTaxIds ? (
                    <label className="pu-form-label" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <input type="checkbox" checked={includeTaxIds} onChange={(e) => setIncludeTaxIds(e.target.checked)} />
                      {SENSITIVE_EXPORT_OPTION_LABEL}
                    </label>
                  ) : null}
                  {/* 17 Nov follow-up: never an invoice from a snapshot frozen empty — the rebuild saves it first. */}
                  <PuButton variant="green" block disabled={busy || !generateButton.enabled} onClick={() => void handleInvoice()}>
                    {TIMESHEET_GENERATE_LABEL}
                  </PuButton>
                  {generateButton.reason ? <p className="pu-sub" style={{ textAlign: 'center' }}>{generateButton.reason}</p> : null}
                </>
              ) : (
                <>
                  <PuButton block disabled aria-disabled="true">
                    {TIMESHEET_GENERATE_LABEL}
                  </PuButton>
                  <p className="pu-sub" style={{ textAlign: 'center' }}>
                    {generateButton.reason}
                  </p>
                </>
              )}
            </>
          ) : (
            <>
              <Card title="Signatures">
                <div className="pu-card-b">
                  {draft.operativeSignedAt ? (
                    <SignedBlock
                      base64={draft.operativeSignatureImageBase64}
                      caption={`Operative: ${draft.operativeSignedByName || `${subjectUser.firstName} ${subjectUser.surname}`.trim()} · ${signedStamp(draft.operativeSignedAt, timeZone)}`}
                    />
                  ) : (
                    <Note tone="amber">Operative has not signed this week yet.</Note>
                  )}
                  {bookingChange.reviewerMessage && !revisionDue.due ? (
                    <Note tone={bookingChange.exported ? 'info' : 'amber'}>{bookingChange.reviewerMessage}</Note>
                  ) : null}
                  {needsCounterSign ? (
                    draft.managerSignedAt && !bookingsReopened ? (
                      <SignedBlock
                        base64={draft.managerSignatureImageBase64}
                        caption={`Manager approved: ${draft.managerSignedByName || 'Manager'} · ${signedStamp(draft.managerSignedAt, timeZone)}`}
                      />
                    ) : (
                      <div className="pu-dashed" style={{ height: 82, justifyContent: 'center', fontStyle: 'italic', cursor: 'default', color: 'var(--pu-muted)' }}>
                        Manager signature
                      </div>
                    )
                  ) : null}
                </div>
              </Card>
              {fullyApproved ? (
                <>
                  <Note tone="green" icon={<CheckCircleIcon />}>
                    <b>Signed off</b>
                  </Note>
                  {/* Rulebook 1.77.0 (point 1): Make changes is the "Correct this timesheet" entry at the top. */}
                  {makeChangesAction === 'reopenReview' ? null : makeChangesHelp ? (
                    // Review of #427 (finding 1): a sheet signed before 1.46.0 — corrected after export, in a revision.
                    <p className="pu-sub">{makeChangesHelp}</p>
                  ) : (
                    <p className="pu-sub">{SIGNED_OFF_EDIT_NOTE}</p>
                  )}
                </>
              ) : needsCounterSign && (!draft.managerSignedAt || canCounterSignAgain) && !waitingForPerson ? (
                <>
                  {extrasPendingReview(draft) && (draft.expenseEntries.length > 0 || draft.priceWorkEntries.length > 0) ? (
                    <Note tone="amber">Approve, decline or edit every expense and price-work line before signing off.</Note>
                  ) : null}
                  <PuButton
                    variant="green"
                    block
                    disabled={!draft.operativeSignedAt || !payInputs.ready}
                    onClick={() => {
                      if (extrasPendingReview(draft) && (draft.expenseEntries.length > 0 || draft.priceWorkEntries.length > 0)) {
                        setExtrasReviewAlert(true)
                        return
                      }
                      setManagerSignOpen(true)
                    }}
                  >
                    {!payInputs.ready && snapshotState.message && !snapshotState.ready ? snapshotState.message : 'Sign off & finalise'}
                  </PuButton>
                </>
              ) : null}
            </>
          )}
        </div>
      </div>

      {extraMode ? (
        <ExtraForm
          key={`${extraMode}-${editingEntryId ?? 'new'}`}
          mode={extraMode}
          initial={
            editingEntryId && lateEditing
              ? lateExtras.find((entry) => entry.id === editingEntryId && entry.kind === extraMode) ?? null
              : editingEntryId
              ? extraMode === 'priceWork'
                ? draft.priceWorkEntries.find((entry) => entry.id === editingEntryId) ?? null
                : draft.expenseEntries.find((entry) => entry.id === editingEntryId) ?? null
              : null
          }
          organizationId={organization?.id ?? ''}
          ownerId={viewer?.id ?? ''}
          jobs={mergeProjectsAndSmallWorks(projects, smallWorks).filter((row) => row.jobNumber.trim())}
          // Rulebook 1.43.0 (`agreedManagerSuggestions`): the price work approvers' rule, never a role check here. The
          // approver's users document must name this organisation (as the rules check), so read each home company.
          suggestManagers={(query) =>
            agreedManagerSuggestions(
              query,
              subjectUser as never,
              users.map((row) => ({ ...row, organizationId: row.homeOrganizationId || row.organizationId })) as never,
              { organizationId: organization?.id ?? null }
            )
          }
          timeZone={timeZone}
          sheetDays={sheetDays}
          onCancel={() => {
            extraFormRound.current += 1
            setExtraMode(null)
            setEditingEntryId(null)
            setLateEditing(false)
          }}
          onSave={saveExtraForm}
        />
      ) : null}

      {editingLineId ? (
        <EditHoursSheet
          line={payroll.lineItems.find((item) => item.id === editingLineId) || null}
          lines={payroll.lineItems}
          employment={subjectUser}
          start={hoursStart}
          end={hoursEnd}
          breakRemoved={hoursBreakRemoved}
          otText={hoursOt}
          halfDay={untouchedHalfDay(hoursInitial, { startTime: hoursStart, endTime: hoursEnd })}
          policy={(() => {
            const editing = payroll.lineItems.find((item) => item.id === editingLineId)
            return editing ? policyOnDay(editing.date) : payrollPolicy
          })()}
          timeZone={timeZone}
          onStart={setHoursStart}
          onEnd={setHoursEnd}
          onBreak={setHoursBreakRemoved}
          onOt={setHoursOt}
          onCancel={() => setEditingLineId(null)}
          onSave={savePayrollHours}
        />
      ) : null}

      {editingExtra ? (
        <AmountEditSheet
          title={editingExtra.type === 'expense' ? 'Edit expense' : 'Edit price work'}
          subtitle={editingExtra.title}
          originalAmount={editingExtra.original}
          amountText={editAmount}
          error={editAmountError}
          onAmount={(value) => {
            setEditAmountError(null)
            setEditAmount(value)
          }}
          onCancel={() => setEditingExtra(null)}
          onSave={saveExtraAmount}
        />
      ) : null}

      {trimmingOvertime ? (
        <Modal
          size="sm"
          labelledBy="ts-remove-overtime-title"
          title={trimmingOvertime.title}
          tile={<IconTile tone="amber" size="sm"><WarnIcon /></IconTile>}
          footer={
            <>
              <PuButton onClick={() => setTrimmingOvertime(null)} disabled={busy}>{trimmingOvertime.cancelLabel}</PuButton>
              <PuButton variant="primary" onClick={confirmTrimOvertime} disabled={busy}>
                {trimmingOvertime.confirmLabel}
              </PuButton>
            </>
          }
        >
          {trimmingOvertime.summary ? <p style={{ fontWeight: 600 }}>{trimmingOvertime.summary}</p> : null}
          <p className="pu-sub" style={{ fontSize: 14 }}>{trimmingOvertime.message}</p>
        </Modal>
      ) : null}

      {removingLine ? (() => {
        // Rulebook 1.72.0 (owner decision 23 Nov, B): ✕ deletes the booking itself, after this warning.
        const warning = timesheetReviewDeleteBookingWarning({
          summary: [abbreviatedDate(removingLine.date, timeZone), timesheetLineDisplay(removingLine).title, timesheetLineDisplay(removingLine).times]
            .filter(Boolean)
            .join(' · '),
          overtimeLine: removingLine.isOvertimeLine,
          viewerCanRebook: viewerCanRebookLine(removingLine),
        })
        return (
          <Modal
            size="sm"
            labelledBy="ts-remove-booking-title"
            title={warning.title}
            tile={<IconTile tone="amber" size="sm"><WarnIcon /></IconTile>}
            footer={
              <>
                <PuButton onClick={() => setRemovingLine(null)} disabled={busy}>{warning.cancelLabel}</PuButton>
                <PuButton variant="primary" onClick={confirmRemoveBooking} disabled={busy}>
                  {warning.confirmLabel}
                </PuButton>
              </>
            }
          >
            {warning.summary ? <p style={{ fontWeight: 600 }}>{warning.summary}</p> : null}
            <p className="pu-sub" style={{ fontSize: 14 }}>{warning.message}</p>
            {warning.overtimeNote ? <Note tone="amber">{warning.overtimeNote}</Note> : null}
            <p className="pu-sub" style={{ fontSize: 14 }}>{warning.undoNote}</p>
            {warning.rebookNote ? <Note tone="amber">{warning.rebookNote}</Note> : null}
          </Modal>
        )
      })() : null}

      {pendingExtraMode ? (
        <Modal
          size="sm"
          labelledBy="ts-resign-title"
          title="Re-sign required"
          tile={<IconTile tone="amber" size="sm"><WarnIcon /></IconTile>}
          footer={
            <>
              <PuButton onClick={() => setPendingExtraMode(null)}>Decline</PuButton>
              <PuButton variant="primary" onClick={acceptPostSignExtra}>
                Accept — add anyway
              </PuButton>
            </>
          }
        >
          <p className="pu-sub" style={{ fontSize: 14 }}>{changeWarning}</p>
        </Modal>
      ) : null}

      {extrasReviewAlert ? (
        <Modal
          size="sm"
          labelledBy="ts-review-required-title"
          title="Review required"
          tile={<IconTile tone="amber" size="sm"><WarnIcon /></IconTile>}
          footer={
            <PuButton variant="primary" onClick={() => setExtrasReviewAlert(false)}>
              OK
            </PuButton>
          }
        >
          <p className="pu-sub" style={{ fontSize: 14 }}>
            Please approve, decline or edit each expense and price-work item using the buttons provided.
          </p>
        </Modal>
      ) : null}

      {utrWarningOpen ? (
        <Modal
          size="sm"
          labelledBy="ts-utr-title"
          title="Before you generate your timesheet"
          tile={<IconTile tone="amber" size="sm"><WarnIcon /></IconTile>}
          footer={
            <>
              <PuButton onClick={() => setUtrWarningOpen(false)}>Back</PuButton>
              <PuButton
                variant="green"
                onClick={() => {
                  setUtrWarningOpen(false)
                  void runInvoiceGeneration()
                }}
              >
                Accept
              </PuButton>
            </>
          }
        >
          <p className="pu-sub" style={{ fontSize: 14 }}>
            {viewer?.id === subjectUser.id
              ? TIMESHEET_UTR_BLANK_MESSAGE
              : 'The UTR number is blank. Ask an admin to add it on Edit user so invoices are paid promptly.'}
          </p>
        </Modal>
      ) : null}

      {invoiceHtml ? (
        <Modal
          size="sm"
          labelledBy="ts-invoice-done-title"
          title={TIMESHEET_GENERATED_TITLE}
          tile={<IconTile tone="green" size="sm"><CheckCircleIcon /></IconTile>}
          headerEnd={
            <PuButton
              size="sm"
              onClick={() => {
                setInvoiceHtml(null)
                setInvoicePdf(null)
              }}
            >
              Done
            </PuButton>
          }
          footer={
            invoicePdf ? (
              <PdfFileButtons
                bytes={invoicePdf}
                fileName={timesheetInvoicePdfFileName(subjectForUser(subjectUser, operatives).name)}
                downloadLabel={TIMESHEET_DOWNLOAD_LABEL}
                shareLabel={TIMESHEET_SHARE_LABEL}
                busyLabel="Adding evidence…"
                disabled={invoiceEvidenceBusy}
              />
            ) : (
              <PuButton
                variant="green"
                block
                disabled={invoiceEvidenceBusy}
                onClick={() => printTimesheetInvoice(invoiceHtml)}
              >
                {invoiceEvidenceBusy ? 'Adding evidence…' : TIMESHEET_SHARE_LABEL}
              </PuButton>
            )
          }
        >
          {invoiceEvidenceNote ? <p className="pu-sub" style={{ fontSize: 13 }}>{invoiceEvidenceNote}</p> : null}
        </Modal>
      ) : null}
    </>
  )
}

function ReviewStatusCapsule({ signed }: { signed: boolean }) {
  return signed ? <Chip tone="green">Operative signed</Chip> : <Chip tone="amber">Awaiting operative signature</Chip>
}

/** Chip colour for a review decision (display only; the label is `decisionLabel`). */
function decisionTone(decision: TimesheetManagerDecision): 'green' | 'red' | 'blue' | 'amber' {
  if (decision === 'approved') return 'green'
  if (decision === 'declined') return 'red'
  if (decision === 'edited') return 'blue'
  return 'amber'
}

function AdjustmentSummaryCard({
  managerName,
  rows,
}: {
  managerName: string | null | undefined
  rows: ReturnType<typeof managerAdjustmentRows>
}) {
  return (
    <Card
      title={TIMESHEET_ADJUSTMENTS_HEADING}
      subtitle={timesheetAdjustmentsSummary(managerName)}
      icon={<IconTile tone="blue" size="sm"><InfoIcon /></IconTile>}
    >
      <div className="pu-list">
        {rows.map((row, index) => (
          <div key={`${index}-${row.title}`} className="pu-item">
            <Chip tone={decisionTone(row.decision)}>{decisionLabel(row.decision)}</Chip>
            <span className="grow">
              <b>{row.title}</b>
              {row.detail ? <span className="pu-sub">{row.detail}</span> : null}
            </span>
          </div>
        ))}
      </div>
    </Card>
  )
}

const DECISION_INK: Record<string, string> = {
  approved: 'var(--pu-c-green-ink)',
  declined: 'var(--pu-c-red-ink)',
  edited: 'var(--pu-blue)',
  pending: 'var(--pu-c-amber-ink)',
}

function AdjustedAmountText({
  original,
  effective,
  decision,
  managerHasSigned,
  applyLiveReview = false,
}: {
  original: number
  effective: number
  decision: TimesheetManagerDecision
  managerHasSigned: boolean
  applyLiveReview?: boolean
}) {
  const currency = useOrganizationCurrency()
  const shown = timesheetLineAmountShown({
    amount: original,
    paidAmount: effective,
    decision,
    decisionsApply: managerHasSigned || applyLiveReview,
  })
  if (shown.was == null) return <b>{money(shown.amount, currency)}</b>
  return (
    <span style={{ display: 'block', textAlign: 'right' }}>
      <span className="pu-sub" style={{ textDecoration: 'line-through' }}>
        {money(shown.was, currency)}
      </span>
      <b style={{ color: DECISION_INK[decision] ?? 'inherit' }}>{money(shown.amount, currency)}</b>
    </span>
  )
}

/** iOS managerExtraRow while canReview: declined is strikethrough original only, no £0. */
function LiveReviewExtraAmount({
  amount,
  decision,
  revisedAmount,
}: {
  amount: number
  decision: TimesheetManagerDecision
  revisedAmount?: number | null
}) {
  const currency = useOrganizationCurrency()
  const edited = decision === 'edited' ? timesheetLineAmountShown({ amount, paidAmount: timesheetEntryEffectiveAmount(decision, revisedAmount, amount), decision, decisionsApply: true }) : null
  if (edited?.was != null) {
    return (
      <span style={{ display: 'block' }}>
        <span className="pu-sub" style={{ textDecoration: 'line-through' }}>{money(edited.was, currency)}</span>
        <b style={{ color: 'var(--pu-blue)' }}>{money(edited.amount, currency)}</b>
      </span>
    )
  }
  if (decision === 'declined' || timesheetEntryDeclinedWaiting({ managerDecision: decision, managerRevisedAmount: revisedAmount })) {
    return <b style={{ color: 'var(--pu-muted)', textDecoration: 'line-through' }}>{money(amount, currency)}</b>
  }
  return <b>{money(amount, currency)}</b>
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="r" style={strong ? { fontWeight: 600 } : undefined}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}

function PayrollLine({
  line,
  allLines,
  draft,
  managerHasSigned,
  canReview,
  bookingEditsOnly = false,
  reviewing,
  dayPolicy,
  timeZone,
  actions,
  onApprove,
  onDecline,
  onEdit,
}: {
  line: TimesheetPayrollLineItem
  draft: TimesheetDraft
  /** The sheet's lines (choice 6: a £0 standard line beside a declined overtime line is drawn declined). */
  allLines?: ReadonlyArray<TimesheetPayrollLineItem>
  managerHasSigned: boolean
  canReview: boolean
  /**
   * Rulebook 1.76.0: ⚙ and ✕ only (no ✓) — Make changes on a signed-off sheet before its first change, or an open
   * revision the person has not signed yet. The figures stay as without review.
   */
  bookingEditsOnly?: boolean
  /** Rulebook 1.72.0 `timesheetLabourLineReviewActions`: ✕ and ⚙ only on a line that names a booking. */
  actions: { approve: boolean; removeBooking: boolean; editBooking: boolean }
  /** The viewer is reviewing someone else's sheet (line manager or admin), not their own. */
  reviewing: boolean
  /** The working hours in effect on the line's day, for a Full day / AM / PM line's times. */
  dayPolicy: OrgPayrollTimePolicy
  timeZone: string
  onApprove: () => void
  onDecline: () => void
  onEdit: () => void
}) {
  const currency = useOrganizationCurrency()
  // Owner answer 23 Nov (choice 6, `timesheetLineShownDeclined`): the £0 standard line of a booking whose overtime line
  // is declined is drawn declined too.
  const removed =
    isPayrollLineRemoved(line, draft, managerHasSigned, canReview) ||
    (allLines != null &&
      timesheetLineShownDeclined(line, allLines, (other) =>
        isPayrollLineRemoved(other as TimesheetPayrollLineItem, draft, managerHasSigned, canReview)
      ))
  const effective = effectivePayrollAmount(line, draft, managerHasSigned, canReview)
  const decision = draftPayrollLineReview(draft, line.id, line)?.decision || 'approved'
  const orange = line.isPayeDay || (line.dayRate <= 0 && !line.hourlyRate)
  // `overlappingBookingIds`: still paid, shown amber for the person and their line manager.
  const overlapping = line.isOverlapping === true
  const strike = removed ? { textDecoration: 'line-through' as const } : undefined
  // Rulebook 1.70.0 §8 (`timesheetLineDisplay`): the job number and name (or the place), and times on every line.
  const display = timesheetLineDisplay({ ...line, dayKey: line.dayKey || dayKey(line.date, timeZone) }, dayPolicy)
  return (
    <tr className={[overlapping ? 'overlap' : '', removed ? 'removed' : ''].join(' ').trim() || undefined}>
      <td style={{ whiteSpace: 'nowrap' }}>
        <b style={strike}>{abbreviatedDate(line.date, timeZone)}</b>
      </td>
      <td>
        <div style={strike}>{display.title}</div>
        {display.times ? (
          <div className="pu-sub" style={strike}>{display.times}</div>
        ) : null}
        {overlapping ? (
          <div style={{ marginTop: 6 }}>
            {/*
              Rulebook 1.70.0 §8 (`overlappingBookingNote`): a reviewer reads the schedule wording. 1.90.0 (owner 24 Nov,
              point 3): a small chip on the line; the sentence is one row in the notes card at the top.
            */}
            <Chip tone="amber" title={overlappingBookingNote({ reviewing })}>
              Overlaps another booking
            </Chip>
          </div>
        ) : null}
      </td>
      <td>
        <span
          className="pu-sub"
          style={{ ...strike, color: orange ? 'var(--pu-c-amber-ink)' : undefined, fontWeight: orange ? 600 : undefined }}
        >
          {timesheetHoursRateLine(line, currency)}
        </span>
      </td>
      <td className="num">
        <AdjustedAmountText
          original={line.amount}
          effective={effective}
          decision={decision}
          managerHasSigned={managerHasSigned}
          applyLiveReview={canReview}
        />
        {(canReview || bookingEditsOnly) && actions.approve ? (
          <TickCross
            decision={decision}
            onApprove={bookingEditsOnly && !canReview ? undefined : onApprove}
            onDecline={actions.removeBooking ? onDecline : undefined}
            onEdit={actions.editBooking ? onEdit : undefined}
            declineLabel="Remove booking"
            editLabel="Edit booking"
          />
        ) : null}
      </td>
    </tr>
  )
}

/** Approved annual leave on this period: no hours, no pay, no edit, never on the invoice. */
function LeaveInfoLine({ leave, timeZone }: { leave: TimesheetLeaveLine; timeZone: string }) {
  return (
    <tr className="leave">
      <td style={{ whiteSpace: 'nowrap' }}>
        <b>{abbreviatedDate(dateFromDayKey(leave.dayKey, timeZone), timeZone)}</b>
      </td>
      <td>
        <div>
          {leave.label}
          {leave.timeRange ? ` · ${leave.timeRange}` : ''}
        </div>
      </td>
      <td>
        <span className="pu-sub">No hours or pay</span>
      </td>
      <td className="num" />
    </tr>
  )
}

function TickCross({
  decision,
  undecided = false,
  onApprove,
  onDecline,
  onEdit,
  declineLabel = 'Decline',
  editLabel = 'Edit',
}: {
  decision: TimesheetManagerDecision
  /** Rulebook 1.54.0: a late extra not decided yet shows neither ✓ nor ✕ selected (it is not approved by default). */
  undecided?: boolean
  /** Rulebook 1.76.0: hidden while only booking edits are open (Make changes before its first change). */
  onApprove?: () => void
  /** Rulebook 1.72.0: hidden when the line names no booking (a labour line's ✕ removes the booking). */
  onDecline?: () => void
  onEdit?: () => void
  declineLabel?: string
  editLabel?: string
}) {
  const selected = undecided ? 'pending' : reviewSelection(decision)
  const approved = selected === 'approved' || selected === 'edited'
  const declined = selected === 'declined'
  const base = { width: 34, height: 34, borderRadius: 9, border: 0, fontWeight: 700, fontSize: 13, cursor: 'pointer' }
  return (
    <span style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 8 }}>
      {onApprove ? (
      <button
        type="button"
        onClick={onApprove}
        style={{
          ...base,
          background: approved ? '#12825A' : declined ? 'var(--pu-line-2)' : 'var(--pu-c-green-bg)',
          color: approved ? '#fff' : declined ? 'var(--pu-muted)' : 'var(--pu-c-green-ink)',
        }}
        aria-label="Approve"
        aria-pressed={approved}
      >
        ✓
      </button>
      ) : null}
      {onDecline ? (
      <button
        type="button"
        onClick={onDecline}
        style={{
          ...base,
          background: declined ? '#C4242C' : approved ? 'var(--pu-line-2)' : 'var(--pu-c-red-bg)',
          color: declined ? '#fff' : approved ? 'var(--pu-muted)' : 'var(--pu-c-red-ink)',
        }}
        aria-label={declineLabel}
        aria-pressed={declined}
      >
        ✕
      </button>
      ) : null}
      {onEdit ? (
      <button
        type="button"
        onClick={onEdit}
        style={{ ...base, background: 'var(--pu-c-blue-bg)', color: 'var(--pu-c-blue-ink)' }}
        aria-label={editLabel}
      >
        ⚙
      </button>
      ) : null}
    </span>
  )
}

/** Rulebook 1.98.0 (item 7): the amount a late extra was last approved at, from the signed copy. */
function draftLateExtraSignedAmount(draft: TimesheetDraft, id: string): number | null {
  const override = draft.weeklyReportOverride
  if (!override) return null
  return timesheetLateExtraSignedAmount({ weeklyReportOverride: { priceWork: override.priceWork ?? [], expenses: override.expenses ?? [] } }, id)
}

function ExtraList({
  title,
  items,
  managerHasSigned,
  decisionsApply,
  canEdit,
  onEdit,
  onDelete,
}: {
  title: string
  items: Array<{
    id: string
    title: string
    /** Job number as shown (price work: "—" when an older entry has none). */
    jobNumber?: string
    details: string
    amount: number
    original: number
    decision: TimesheetManagerDecision
    removed: boolean
    /** Rulebook 1.45.0: the entry's evidence, and an older entry's receipt name (no file was stored). */
    evidence: PayeClaimEvidence[]
    legacyReceipt: string | null
    /** Rulebook 1.54.0: a late extra's own status (`timesheetLateExtraLabel`), shown instead of the decision chip. */
    statusLabel?: string | null
  }>
  managerHasSigned: boolean
  /** 1.167.0: the amounts are the decided ones (always, but on an exported sheet no line manager signed). */
  decisionsApply: boolean
  /** Rulebook 1.45.0 (`canEditTimesheetEntry`): the owner may edit or delete until the line manager signs. */
  canEdit: boolean
  onEdit: (id: string) => void
  onDelete: (id: string) => void
}) {
  return (
    <Card title={title}>
      <div className="pu-list">
        {items.map((item) => (
          <div key={item.id} className="pu-item" style={item.removed ? { opacity: 0.55 } : undefined}>
            <span className="grow">
              <b style={item.removed ? { textDecoration: 'line-through' } : undefined}>{item.title}</b>
              {item.jobNumber ? <span className="pu-sub">Job {item.jobNumber}</span> : null}
              <span className="pu-sub">{item.details}</span>
              <EvidenceLinks evidence={item.evidence} />
              {item.evidence.length === 0 && item.legacyReceipt ? (
                <span className="pu-sub">
                  {item.legacyReceipt} · {CLAIM_EVIDENCE_LEGACY_RECEIPT_NOTE}
                </span>
              ) : null}
              {canEdit ? (
                <span style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                  <PuButton size="sm" onClick={() => onEdit(item.id)}>
                    {TIMESHEET_ENTRY_EDIT_LABEL}
                  </PuButton>
                  <PuButton size="sm" onClick={() => onDelete(item.id)}>
                    {TIMESHEET_ENTRY_DELETE_LABEL}
                  </PuButton>
                </span>
              ) : null}
              {item.statusLabel ? (
                <span style={{ display: 'inline-block', marginTop: 4 }}>
                  <Chip tone={item.decision === 'pending' ? 'amber' : decisionTone(item.decision)}>{item.statusLabel}</Chip>
                </span>
              ) : decisionsApply && item.decision !== 'pending' && (managerHasSigned || item.decision !== 'approved') ? (
                <span style={{ display: 'inline-block', marginTop: 4 }}>
                  <Chip tone={decisionTone(item.decision)}>{decisionLabel(item.decision)}</Chip>
                </span>
              ) : null}
            </span>
            <AdjustedAmountText
              original={item.original}
              effective={item.amount}
              decision={item.decision}
              managerHasSigned={decisionsApply || Boolean(item.statusLabel)}
            />
          </div>
        ))}
      </div>
    </Card>
  )
}

function ReviewExtras({
  draft,
  canReview,
  canReviewLate,
  canReviewDeclined = false,
  canChangeSigned = false,
  timeZone,
  onSave,
  onEditExtra,
}: {
  draft: TimesheetDraft
  canReview: boolean
  /** Late extras' own ✓ ✕ ⚙, decided ones too, until the export (`timesheetLateExtrasDecidable`). */
  canReviewLate?: boolean
  /** 1.167.0: ✓ ✕ ⚙ on a declined entry the person changed since, on a self-signed person's sheet (an admin decides it). */
  canReviewDeclined?: boolean
  /** 1.76.0: Make changes on a signed-off sheet — ✕ / ⚙ on the signed entries, no ✓ (late extras unchanged). */
  canChangeSigned?: boolean
  timeZone: string
  onSave: (next: TimesheetDraft) => void
  onEditExtra: (
    type: 'expense' | 'priceWork',
    id: string,
    title: string,
    original: number,
    current: number,
    late?: boolean
  ) => void
}) {
  const lateExtras = draft.lateExtras ?? []
  // Rulebook 1.54.0 (third review of #337): an exported sheet's late extras are frozen, and an ignored one (its id is a
  // signed entry's) is never decided (`timesheetLateExtraReviewable`).
  const lateExported = draftStoredExported(draft)
  const lateCanReview = canReviewLate ?? canReview
  const lateWaits = !lateExported && lateExtras.some((entry) => entry.managerDecision === 'pending' && entry.lateState !== 'ignored')
  if (draft.expenseEntries.length === 0 && draft.priceWorkEntries.length === 0 && lateExtras.length === 0) return null
  return (
    <>
      {lateExtras.length > 0 ? (
        <Card title={lateCanReview && lateWaits ? 'Added after sign-off — your decision' : 'Added after sign-off'}>
          {!lateExported ? (
            <div className="pu-card-b" style={{ paddingBottom: 0 }}>
              <Note tone="amber">{TIMESHEET_LATE_EXTRAS_REVIEWER_MESSAGE}</Note>
            </div>
          ) : null}
          <div className="pu-list">
            {lateExtras.map((entry, index) => {
              const reviewable = timesheetLateExtraReviewable({ state: entry.lateState ?? 'pending' }, { exported: lateExported })
              const ignoredLabel =
                entry.lateState === 'ignored' ? timesheetLateExtraLabel({ state: 'ignored', reason: entry.lateReason }) : null
              const removed = entry.managerDecision === 'declined'
              const when = entry.kind === 'priceWork' ? entry.startDate : entry.date
              return (
                <div key={entry.id} className="pu-item" style={{ alignItems: 'flex-start', opacity: removed ? 0.55 : undefined }}>
                  <span className="grow">
                    <b style={removed ? { textDecoration: 'line-through' } : undefined}>
                      {entry.kind === 'priceWork' ? 'Price work' : 'Expense'} · {entry.title}
                    </b>
                    <span className="pu-sub">
                      {[abbreviatedDate(when, timeZone), entry.kind === 'priceWork' ? priceWorkJobNumberText(entry.jobNumber) : entry.jobNumber, claimEvidenceCountText(entry.evidence?.length ?? 0)].filter(Boolean).join(' · ')}
                    </span>
                    <EvidenceLinks evidence={entry.evidence} />
                    {ignoredLabel ? (
                      <span style={{ display: 'inline-block', marginTop: 4 }}>
                        <Chip tone="amber">{ignoredLabel}</Chip>
                      </span>
                    ) : entry.managerDecision === 'pending' && reviewable ? (
                      <span style={{ display: 'inline-block', marginTop: 4 }}>
                        <Chip tone="amber">Waiting for your decision</Chip>
                      </span>
                    ) : null}
                    {ignoredLabel ? null : (
                      <LiveReviewExtraAmount amount={entry.amount} decision={entry.managerDecision} revisedAmount={entry.managerRevisedAmount} />
                    )}
                  </span>
                  {lateCanReview && reviewable ? (
                    <TickCross
                      decision={entry.managerDecision}
                      undecided={entry.managerDecision === 'pending'}
                      onApprove={() => {
                        const next = [...lateExtras]
                        next[index] = { ...entry, managerDecision: 'approved', managerRevisedAmount: null }
                        onSave({ ...draft, lateExtras: next })
                      }}
                      onDecline={() => {
                        const next = [...lateExtras]
                        next[index] = { ...entry, managerDecision: 'declined', managerRevisedAmount: null }
                        onSave({ ...draft, lateExtras: next })
                      }}
                      onEdit={() =>
                        onEditExtra(entry.kind, entry.id, entry.title, entry.amount, entry.managerRevisedAmount ?? entry.amount, true)
                      }
                    />
                  ) : null}
                </div>
              )
            })}
          </div>
        </Card>
      ) : null}
      {draft.expenseEntries.length > 0 ? (
        <Card title={canReview ? 'Expenses — review required' : 'Expenses'}>
          <div className="pu-list">
            {draft.expenseEntries.map((entry, index) => {
              const effective = effectiveExpenseAmount(entry, !canReview, canReview)
              const removed = entry.managerDecision === 'declined'
              const waiting = timesheetEntryDeclinedWaiting(entry)
              const canDecide = canReview || (canReviewDeclined && waiting)
              return (
                <div key={entry.id} className="pu-item" style={{ alignItems: 'flex-start', opacity: removed ? 0.55 : undefined }}>
                  <span className="grow">
                    <b style={removed ? { textDecoration: 'line-through' } : undefined}>{entry.title}</b>
                    <span className="pu-sub" style={removed ? { textDecoration: 'line-through' } : undefined}>
                      {[abbreviatedDate(entry.date, timeZone), entry.jobNumber, claimEvidenceCountText(entry.evidence?.length ?? 0)].filter(Boolean).join(' · ')}
                    </span>
                    <EvidenceLinks evidence={entry.evidence} />
                    {!entry.evidence?.length && entry.receiptName ? (
                      <span className="pu-sub">
                        {entry.receiptName} · {CLAIM_EVIDENCE_LEGACY_RECEIPT_NOTE}
                      </span>
                    ) : null}
                    {waiting ? (
                      <span style={{ display: 'inline-block', marginTop: 4 }}>
                        <Chip tone="amber">{TIMESHEET_ENTRY_DECLINED_WAITING_LABEL}</Chip>
                      </span>
                    ) : null}
                    {canReview ? (
                      <LiveReviewExtraAmount
                        amount={entry.amount}
                        decision={entry.managerDecision}
                        revisedAmount={entry.managerRevisedAmount}
                      />
                    ) : (
                      <AdjustedAmountText
                        original={entry.amount}
                        effective={effective}
                        decision={entry.managerDecision}
                        managerHasSigned
                      />
                    )}
                  </span>
                  {canDecide || canChangeSigned ? (
                    <TickCross
                      decision={entry.managerDecision}
                      undecided={waiting}
                      onApprove={!canDecide ? undefined : () => {
                        const next = [...draft.expenseEntries]
                        next[index] = { ...entry, managerDecision: 'approved', managerRevisedAmount: null }
                        onSave({ ...draft, expenseEntries: next })
                      }}
                      onDecline={() => {
                        const next = [...draft.expenseEntries]
                        next[index] = { ...entry, managerDecision: 'declined', managerRevisedAmount: null }
                        onSave({ ...draft, expenseEntries: next })
                      }}
                      onEdit={() =>
                        onEditExtra(
                          'expense',
                          entry.id,
                          entry.title,
                          entry.amount,
                          waiting ? entry.amount : entry.managerRevisedAmount ?? entry.amount
                        )
                      }
                    />
                  ) : null}
                </div>
              )
            })}
          </div>
        </Card>
      ) : null}
      {draft.priceWorkEntries.length > 0 ? (
        <Card title={canReview ? 'Price work — review required' : 'Price work'}>
          <div className="pu-list">
            {draft.priceWorkEntries.map((entry, index) => {
              const effective = effectivePriceWorkAmount(entry, !canReview, canReview)
              const removed = entry.managerDecision === 'declined'
              const waiting = timesheetEntryDeclinedWaiting(entry)
              const canDecide = canReview || (canReviewDeclined && waiting)
              return (
                <div key={entry.id} className="pu-item" style={{ alignItems: 'flex-start', opacity: removed ? 0.55 : undefined }}>
                  <span className="grow">
                    <b style={removed ? { textDecoration: 'line-through' } : undefined}>{entry.title}</b>
                    <span className="pu-sub" style={removed ? { textDecoration: 'line-through' } : undefined}>
                      Agreed with: {entry.agreedManagerName} · {abbreviatedDate(entry.startDate, timeZone)} · {priceWorkJobNumberText(entry.jobNumber)}
                      {entry.evidence?.length ? ` · ${claimEvidenceCountText(entry.evidence.length)}` : ''}
                    </span>
                    <EvidenceLinks evidence={entry.evidence} />
                    {waiting ? (
                      <span style={{ display: 'inline-block', marginTop: 4 }}>
                        <Chip tone="amber">{TIMESHEET_ENTRY_DECLINED_WAITING_LABEL}</Chip>
                      </span>
                    ) : null}
                    {canReview ? (
                      <LiveReviewExtraAmount
                        amount={entry.amount}
                        decision={entry.managerDecision}
                        revisedAmount={entry.managerRevisedAmount}
                      />
                    ) : (
                      <AdjustedAmountText
                        original={entry.amount}
                        effective={effective}
                        decision={entry.managerDecision}
                        managerHasSigned
                      />
                    )}
                  </span>
                  {canDecide || canChangeSigned ? (
                    <TickCross
                      decision={entry.managerDecision}
                      undecided={waiting}
                      onApprove={!canDecide ? undefined : () => {
                        const next = [...draft.priceWorkEntries]
                        next[index] = { ...entry, managerDecision: 'approved', managerRevisedAmount: null }
                        onSave({ ...draft, priceWorkEntries: next })
                      }}
                      onDecline={() => {
                        const next = [...draft.priceWorkEntries]
                        next[index] = { ...entry, managerDecision: 'declined', managerRevisedAmount: null }
                        onSave({ ...draft, priceWorkEntries: next })
                      }}
                      onEdit={() =>
                        onEditExtra(
                          'priceWork',
                          entry.id,
                          entry.title,
                          entry.amount,
                          waiting ? entry.amount : entry.managerRevisedAmount ?? entry.amount
                        )
                      }
                    />
                  ) : null}
                </div>
              )
            })}
          </div>
        </Card>
      ) : null}
    </>
  )
}

function PaymentRunsBox({ invoicing }: { invoicing: OrgInvoicingSettings }) {
  const payout = (index: number) => {
    if (invoicing.paymentDateMode === 'specific_dates') {
      const dates = invoicing.paymentDates || []
      if (index >= dates.length) return null
      return `• Payout day ${dates[index]}`
    }
    return `• Payout every ${capitalizeDay(invoicing.recurringPaymentDay)}`
  }
  return (
    <Card title="Payment runs & timesheets">
      <div className="pu-card-b pu-list-text">
        {invoicing.paymentRunMode === 'date_ranges' ? (
          invoicing.paymentRunDateRanges.map((range, index) => (
            <div key={`${range.startDay}-${range.endDay}`}>
              <p>
                • Run: {range.startDay} - {range.endDay}
              </p>
              {payout(index) ? <p>{payout(index)}</p> : null}
            </div>
          ))
        ) : (
          <div>
            <p>• {recurringRunDisplaySummary(invoicing)}</p>
            {payout(0) ? <p>{payout(0)}</p> : null}
          </div>
        )}
        {invoicing.noteToUsers.trim() ? (
          <Note tone="info">
            <b>Note</b>
            <br />
            {invoicing.noteToUsers}
          </Note>
        ) : null}
      </div>
    </Card>
  )
}

function SignedBlock({ base64, caption }: { base64?: string | null; caption: string }) {
  const src = signaturePngSrc(base64)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="Signature" className="pu-sigimg" />
      ) : null}
      <Note tone="green" icon={<CheckCircleIcon />}>{caption}</Note>
    </div>
  )
}

function SignSheet({
  periodTitle,
  hoursAmount,
  priceWorkAmount,
  expensesAmount,
  rateNote,
  signerName,
  signature,
  onSignature,
  confirmTitle,
  managerMode,
  busy,
  summaryRows,
  heading,
  outerBack,
  onCancel,
  onConfirm,
  reviewerChanges,
}: {
  /** Rulebook 1.100.0: what the line manager changed on the person's bookings (the person's screen only). */
  reviewerChanges?: TimesheetReviewerChanges | null
  /** The timesheet's own booking and leave rows, read-only (spec §4.6); undefined when there are none. */
  summaryRows?: ReactNode
  /** The page heading and the way back to the list, kept visible as on the screen before (Timesheet / Review Timesheet). */
  heading: string
  outerBack?: { label: string; onClick: () => void }
  periodTitle: string
  hoursAmount: number
  priceWorkAmount: number
  expensesAmount: number
  /** Read before either signature (`timesheetRateMissingNote`): days without a rate here; null for anybody whose own company is this one. */
  rateNote: string | null
  signerName: string
  signature: string | null
  onSignature: (value: string | null) => void
  confirmTitle: string
  managerMode: boolean
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const currency = useOrganizationCurrency()
  const total = hoursAmount + priceWorkAmount + expensesAmount
  const signatureCard = (
    <Card title="Your signature" subtitle={`Signing as ${signerName}`}>
      <div className="pu-card-b">
        <SignaturePad value={signature} onChange={onSignature} />
      </div>
    </Card>
  )
  const confirm = (
    <PuButton variant="green" block disabled={!signature || busy} onClick={onConfirm}>
      {confirmTitle}
    </PuButton>
  )
  const cancel = { label: managerMode ? 'Cancel' : 'Back', onClick: onCancel }
  // The list link stays the band's back link; the sheet's own Back / Cancel sits beside it, as before.
  const bandBack = outerBack ?? cancel
  const bandActions = outerBack ? (
    <PuButton variant="ghost-dark" size="sm" onClick={onCancel}>
      {cancel.label}
    </PuButton>
  ) : undefined
  if (managerMode) {
    return (
      <>
        <PageBand back={bandBack} eyebrow={heading} title="Sign Off" subtitle={periodTitle} actions={bandActions} />
        <Note tone="info">Sign as {signerName} to finalise this timesheet.</Note>
        {rateNote ? <Note tone="amber">{rateNote}</Note> : null}
        {signatureCard}
        {confirm}
      </>
    )
  }
  return (
    <>
      <PageBand
        back={bandBack}
        eyebrow={heading}
        title="Sign Timesheet"
        actions={bandActions}
        aside={
          <>
            <span>Timesheet total</span>
            <b>{money(total, currency)}</b>
          </>
        }
      >
        <StatRow
          items={[
            { value: money(hoursAmount, currency), label: 'Hours' },
            { value: money(priceWorkAmount, currency), label: 'Price work' },
            { value: money(expensesAmount, currency), label: 'Expenses' },
          ]}
        />
      </PageBand>
      {reviewerChanges && reviewerChanges.rows.length > 0 ? <TimesheetChangesCard details={reviewerChanges} /> : null}
      <div className="pu-grid2">
        <Card title="You're approving">
          {summaryRows ? (
            <>
            <p className="pu-label pu-pad" style={{ paddingBottom: 0 }}>Bookings and leave</p>
            <DataTable
              columns={[
                { key: 'day', label: 'Day' },
                { key: 'booking', label: 'Booking' },
                { key: 'calc', label: 'Calculation' },
                { key: 'amount', label: 'Amount', align: 'right' },
              ]}
            >
              {summaryRows}
            </DataTable>
            </>
          ) : null}
          <div className="pu-totals">
            <Row label="Period" value={periodTitle} />
            <Row label="Hours" value={money(hoursAmount, currency)} />
            <Row label="Price work" value={money(priceWorkAmount, currency)} />
            <Row label="Expenses" value={money(expensesAmount, currency)} />
            <div className="r big">
              <span>Timesheet total</span>
              <span>{money(total, currency)}</span>
            </div>
          </div>
        </Card>
        <div className="pu-col">
          {rateNote ? <Note tone="amber">{rateNote}</Note> : null}
          {signatureCard}
          <Note tone="red">By signing you confirm these hours match the work you carried out.</Note>
          {confirm}
        </div>
      </div>
    </>
  )
}

/** Rulebook 1.72.0: a refused or failed booking write from the review, in the rulebook's words. */
function reviewBookingErrorMessage(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code
  if (code === 'permission-denied') return TIMESHEET_REVIEW_BOOKING_REFUSED_MESSAGE
  return plainErrorMessage(err, 'Could not change the booking')
}

/** The overtime rate typed on an overtime line's Edit hours (1–3), else null (the booking's own rate). */
function typedOvertimeRate(line: TimesheetPayrollLineItem, text: string): number | null {
  if (!line.isOvertimeLine) return null
  const value = Number(String(text).trim())
  return Number.isFinite(value) && value >= 1 && value <= 3 ? value : null
}

function EditHoursSheet({
  line,
  lines,
  employment,
  start,
  end,
  breakRemoved,
  otText,
  halfDay,
  policy,
  timeZone,
  onStart,
  onEnd,
  onBreak,
  onOt,
  onCancel,
  onSave,
}: {
  line: TimesheetPayrollLineItem | null
  lines: TimesheetPayrollLineItem[]
  employment: User
  start: string
  end: string
  breakRemoved: boolean
  otText: string
  /** A stored AM or PM whose times nobody has changed: shown as it is paid, by its slot. */
  halfDay: 'AM' | 'PM' | null
  policy: OrgPayrollTimePolicy
  timeZone: string
  onStart: (value: string) => void
  onEnd: (value: string) => void
  onBreak: (value: boolean) => void
  onOt: (value: string) => void
  onCancel: () => void
  onSave: () => void
}) {
  const currency = useOrganizationCurrency()
  if (!line) return null
  const typedRate = typedOvertimeRate(line, otText)
  // The hours shown are priced as the amount is (`payrollLineEdit`): the typed rate, else the booking's own.
  const shownRate = shownOvertimeRate(line, typedRate)
  const slot = halfDay ?? 'customHours'
  const paid = paidBookedHours(slot, start, end, policy, breakRemoved, line.date, shownRate)
  const ot = overtimeHoursBeyondPaidStandard(line.date, slot, start, end, policy, breakRemoved, shownRate)
  const otHoursText = overtimeHoursText(line.date, slot, start, end, policy, breakRemoved, shownRate)
  // 1.46.0: the booking as edited, priced by the rulebook (`revisedPayrollLineAmounts`), standard and overtime together.
  const edit = payrollLineEdit({
    row: line,
    lines,
    startTime: start,
    endTime: end,
    breakRemoved,
    otMultiplierOverride: typedRate,
    policy,
    timeZone,
    employment,
  })
  const amount = halfDay ? bookingLinesAmount(line, lines) : (edit.amounts?.total ?? null)
  return (
    <Modal
      labelledBy="ts-edit-hours-title"
      title="Edit Hours"
      tile={<IconTile tone="blue" size="sm"><ClockIcon /></IconTile>}
      headerStart={
        <PuButton size="sm" onClick={onCancel}>
          Cancel
        </PuButton>
      }
      footer={
        <PuButton variant="primary" onClick={onSave} disabled={edit.error != null}>
          Save to booking
        </PuButton>
      }
    >
      <p className="pu-sub" style={{ textAlign: 'center' }}>
        {abbreviatedDate(line.date, timeZone)} · {line.jobNumber} {line.projectName}
      </p>
      {edit.error ? <Note tone="red">{edit.error}</Note> : null}
      {/* Rulebook 1.72.0 (owner decision 23 Nov, A): the edit changes the booking itself. */}
      <Note tone="amber">{TIMESHEET_REVIEW_EDIT_BOOKING_NOTE}</Note>
      <div>
        <HoursTimelinePicker
          start={start}
          end={end}
          breakRemoved={breakRemoved}
          policy={policy}
          date={line.date}
          onStart={onStart}
          onEnd={onEnd}
          onBreak={onBreak}
          showBreak={!line.isOvertimeLine}
          otMultiplierOverride={shownRate}
          shownHours={halfDay ? hoursBreakdownForDates([line.date], { timeSlot: halfDay }, policy) : null}
        />
      </div>
      {line.isOvertimeLine ? (
        <label className="pu-form-label">
          Overtime multiplier
          <input value={otText} onChange={(event) => onOt(event.target.value)} className="pu-inp" inputMode="decimal" />
        </label>
      ) : null}
      <div className="pu-totals" style={{ border: '1px solid var(--pu-line-2)', borderRadius: 12 }}>
        <div className="r">
          <span>Paid hours</span>
          <b>{formatTimesheetHours(paid)}h</b>
        </div>
        <div className="r">
          <span>Overtime</span>
          <b>{otHoursText ?? `${formatTimesheetHours(ot)}h`}</b>
        </div>
        <div className="r big">
          <span>Revised amount (this booking)</span>
          <span>{amount == null ? '—' : money(amount, currency)}</span>
        </div>
      </div>
    </Modal>
  )
}

function AmountEditSheet({
  title,
  subtitle,
  originalAmount,
  amountText,
  error,
  onAmount,
  onCancel,
  onSave,
}: {
  title: string
  subtitle: string
  originalAmount: number
  amountText: string
  error: string | null
  onAmount: (value: string) => void
  onCancel: () => void
  onSave: () => void
}) {
  const currency = useOrganizationCurrency()
  return (
    <Modal
      size="sm"
      labelledBy="ts-amount-edit-title"
      title={title}
      tile={<IconTile tone="blue" size="sm"><ReceiptPercentIcon /></IconTile>}
      headerStart={
        <PuButton size="sm" onClick={onCancel}>
          Cancel
        </PuButton>
      }
      footer={
        <PuButton variant="primary" onClick={onSave}>
          Save
        </PuButton>
      }
    >
      <p className="pu-sub" style={{ fontSize: 14 }}>{subtitle}</p>
      <label className="pu-field" style={{ minWidth: 0 }}>
        {currencySymbol(currency)}
        <input value={amountText} onChange={(event) => onAmount(event.target.value)} inputMode="decimal" aria-label="Revised amount" />
      </label>
      {error ? <span role="alert" className="pu-err">{error}</span> : null}
      <span className="pu-sub">Original: {money(originalAmount, currency)}</span>
    </Modal>
  )
}

function ExtraForm({
  mode,
  initial,
  jobs,
  suggestManagers,
  timeZone,
  sheetDays,
  organizationId,
  ownerId,
  onCancel,
  onSave,
}: {
  mode: 'priceWork' | 'expense'
  /** Rulebook 1.45.0: the entry being edited (Save changes), or null to add one. */
  initial: TimesheetDraft['priceWorkEntries'][number] | TimesheetDraft['expenseEntries'][number] | null
  jobs: Array<{ jobNumber: string; siteName: string }>
  /** Names to offer for "Manager who agreed this" as the person types (`agreedManagerSuggestions`). */
  suggestManagers: (query: string) => string[]
  timeZone: string
  /** The days that count on this person's timesheet: a new line starts on one of them (`timesheetEntryStartDayKey`). */
  sheetDays: string[] | null
  organizationId: string
  /** The signed-in owner: evidence goes to their own claim folder; their personal site audits are offered. */
  ownerId: string
  onCancel: () => void
  /** Resolves true once the sheet saved; false leaves the form open (its new uploads are then discarded). */
  onSave: (entry: {
    priceWork?: TimesheetDraft['priceWorkEntries'][number]
    expense?: TimesheetDraft['expenseEntries'][number]
  }) => Promise<boolean>
}) {
  const currency = useOrganizationCurrency()
  const priceWork = mode === 'priceWork'
  const startPriceWork = priceWork ? (initial as TimesheetDraft['priceWorkEntries'][number] | null) : null
  const startExpense = !priceWork ? (initial as TimesheetDraft['expenseEntries'][number] | null) : null
  const [title, setTitle] = useState(initial?.title ?? '')
  const [details, setDetails] = useState(initial?.details ?? '')
  const [jobNumber, setJobNumber] = useState(initial?.jobNumber ?? '')
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '')
  const [agreedManagerName, setAgreedManagerName] = useState(startPriceWork?.agreedManagerName ?? '')
  const [date, setDate] = useState(() => {
    const stored = startPriceWork?.startDate ?? startExpense?.date
    return stored ? dayKey(stored, timeZone) : timesheetEntryStartDayKey({ todayKey: dayKey(new Date(), timeZone), dayKeys: sheetDays })
  })
  const [includeEndDate, setIncludeEndDate] = useState(Boolean(startPriceWork?.endDate))
  const [endDate, setEndDate] = useState(startPriceWork?.endDate ? dayKey(startPriceWork.endDate, timeZone) : '')
  const [evidence, setEvidence] = useState<EvidenceSlot[]>(() => slotsFromEvidence(initial?.evidence))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  /** Cancel was pressed: an entry whose files are still going up is not saved behind the closed form. */
  const cancelled = useRef(false)
  const [entryId] = useState(() => initial?.id ?? newUuid())
  /** The rulebook's entry (`timesheetEntryDraft`) from what is typed so far, or what is still missing. */
  const entryWith = (list: ReadonlyArray<unknown>) =>
    entryFromForm({
      kind: mode,
      id: entryId,
      title,
      details,
      jobNumber,
      amount: moneyFieldValue(amount, initial?.amount),
      dateKey: date,
      endDateKey: endDate,
      includeEndDate,
      agreedManagerName,
      evidence: list,
      // An older entry's receipt name stays as stored (read-only); new entries store none.
      receiptName: startExpense?.receiptName ?? null,
      timeZone,
    })
  const { errors, ready } = entryWith(evidence)
  const jobNumberError = errors.jobNumber
  const evidenceError = errors.evidence
  const amountError = typedMoney(moneyFieldValue(amount, initial?.amount)).error
  const canSave = ready && !saving
  const jobSuggestions = jobNumberSuggestions(jobs, jobNumber)
  const managerSuggestions = suggestManagers(agreedManagerName)
  const editing = Boolean(initial)

  const submit = async () => {
    if (!canSave) return
    setSaving(true)
    setError(null)
    const uploaded: PayeClaimEvidence[] = []
    let saved = false
    try {
      const list = await resolveEvidenceSlots(evidence, uploaded, () => cancelled.current)
      const { priceWork: priceWorkEntry, expense } = entryWith(list)
      saved = await onSave(priceWork ? { priceWork: priceWorkEntry } : { expense })
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'The evidence could not be uploaded.'))
    } finally {
      if (!saved) {
        // 1.30.0 review / §24: a refused or failed save leaves no new copy behind.
        await discardClaimEvidence(organizationId, uploaded)
        setSaving(false)
      }
    }
  }

  const heading = editing
    ? priceWork
      ? TIMESHEET_ENTRY_EDIT_PRICE_WORK_TITLE
      : TIMESHEET_ENTRY_EDIT_EXPENSE_TITLE
    : priceWork
      ? 'Add Price Work'
      : 'Add Expense'
  return (
    <div className="pu-modal-wrap">
      <form
        className="pu-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ts-extra-form-title"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="pu-modal-h">
          <IconTile tone={priceWork ? 'purple' : 'green'} size="sm">
            {priceWork ? <BriefcaseIcon /> : <ReceiptPercentIcon />}
          </IconTile>
          <h2 id="ts-extra-form-title">{heading}</h2>
          <PuButton
            size="sm"
            onClick={() => {
              cancelled.current = true
              onCancel()
            }}
          >
            Cancel
          </PuButton>
        </div>
        <div className="pu-modal-b">
          <HeldWhileSaving saving={saving}>
          <label className="pu-form-label">
            {mode === 'expense' ? 'Expense name' : 'Price work name'}
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="pu-inp" />
          </label>
          <label className="pu-form-label">
            Description
            <textarea value={details} onChange={(e) => setDetails(e.target.value)} className="pu-inp" />
          </label>
          <div className="pu-form-row">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
              <label className="pu-form-label">
                <span>
                  Job number{priceWork ? <span className="req"> (required)</span> : null}
                </span>
                <input
                  value={jobNumber}
                  onChange={(e) => setJobNumber(e.target.value)}
                  maxLength={mode === 'priceWork' ? PRICE_WORK_JOB_NUMBER_MAX : undefined}
                  required={mode === 'priceWork'}
                  className={`pu-inp${jobNumberError && (title.trim() || amount.trim()) ? ' invalid' : ''}`}
                />
              </label>
              {jobNumberError && (title.trim() || amount.trim()) ? <span className="pu-err">{jobNumberError}</span> : null}
              {jobSuggestions.length > 0 ? (
                <div className="pu-sugg">
                  {jobSuggestions.map((job) => (
                    <button key={`${job.jobNumber}-${job.siteName}`} type="button" onClick={() => setJobNumber(job.jobNumber)}>
                      {job.jobNumber}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <label className="pu-form-label">
              {priceWork ? PRICE_WORK_AMOUNT_LABEL : EXPENSE_AMOUNT_LABEL}
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={formatMoney(0, currency)}
                inputMode="decimal"
                className="pu-inp"
                required
              />
              {amountError ? <span className="pu-err">{amountError}</span> : null}
            </label>
          </div>
          <div className="pu-form-row">
            <label className="pu-form-label">
              {mode === 'expense' ? 'Date' : 'Start date'}
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`pu-inp${errors.date ? ' invalid' : ''}`} required />
              {errors.date ? <span className="pu-err">{errors.date}</span> : null}
            </label>
            {priceWork ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <label className="pu-form-label" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 18 }}>
                  Add end date
                  <input type="checkbox" checked={includeEndDate} onChange={(e) => setIncludeEndDate(e.target.checked)} />
                </label>
                {includeEndDate ? (
                  <>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className={`pu-inp${errors.endDate ? ' invalid' : ''}`}
                      aria-label="End date"
                      required
                    />
                    {errors.endDate ? <span className="pu-err">{errors.endDate}</span> : null}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
          {priceWork ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label className="pu-form-label">
                Manager who agreed this
                <input value={agreedManagerName} onChange={(e) => setAgreedManagerName(e.target.value)} className="pu-inp" autoComplete="off" />
              </label>
              {managerSuggestions.length > 0 ? (
                <div className="pu-sugg">
                  {managerSuggestions.map((name) => (
                    <button key={name} type="button" onClick={() => setAgreedManagerName(name)}>
                      {name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          </HeldWhileSaving>
          {startExpense?.receiptName && (startExpense.evidence?.length ?? 0) === 0 ? (
            <span className="pu-sub">
              {startExpense.receiptName} · {CLAIM_EVIDENCE_LEGACY_RECEIPT_NOTE}
            </span>
          ) : null}
          <ClaimEvidencePicker
            organizationId={organizationId}
            ownerId={ownerId}
            timeZone={timeZone}
            slots={evidence}
            onChange={setEvidence}
            required={!priceWork}
            disabled={saving}
            onError={setError}
          />
          {error ? <span className="pu-err">{error}</span> : null}
        </div>
        <div className="pu-modal-f">
          <PuButton type="submit" variant="primary" disabled={!canSave}>
            {saving ? 'Saving…' : editing ? TIMESHEET_ENTRY_SAVE_CHANGES_LABEL : mode === 'expense' ? 'Add expense' : 'Add price work'}
          </PuButton>
        </div>
      </form>
    </div>
  )
}

/**
 * Rulebook 1.45.0 §8: whose claim folders count as the sheet owner's — every id the person goes by (`personIdSet`:
 * their own id, `formerUserIds`, `sameEmailUserIds`, roster rows on their email).
 */
function subjectEvidenceOwnerIds(subject: User, users: ReadonlyArray<User>): string[] {
  return personIdSet(rulebookPerson(subject, users) as never, rulebookRoster(users as User[]) as never)
}

/**
 * Rulebook 1.55.0 §8: the revision state of a pay run — the REV label and difference of an open or exported revision,
 * "an update to your already exported timesheet" (the yellow triangle) with "Review and sign again" for the person, the
 * reviewer's note and "Create revision", and the earlier versions read-only.
 */
function TimesheetRevisionPanel({
  mode,
  revisionLabel,
  differenceText,
  due,
  earlier,
  chain,
  latestTotal,
  timeZone,
  currency,
}: {
  /** The pay run's stored versions, oldest first (the cards compare each with the next). */
  chain: TimesheetVersion[]
  /** The total the page shows for the latest version. */
  latestTotal: number
  mode: 'mine' | 'review'
  revisionLabel: string
  differenceText: string | null
  due: ReturnType<typeof timesheetRevisionDue>
  earlier: TimesheetVersion[]
  timeZone: string
  currency: string
}) {
  if (!revisionLabel && !due.due && earlier.length === 0) return null
  return (
    <>
      {revisionLabel ? (
        <Note tone="info">
          <b>{revisionLabel}</b>
          {differenceText ? ` · ${differenceText} from the previous version` : ''}
        </Note>
      ) : null}
      {due.due ? (
        <Note tone="amber" icon={<BookingsChangedWarning message={due.message ?? undefined} />}>
          {mode === 'mine' ? due.message : due.reviewerMessage}
        </Note>
      ) : null}
      {/* Rulebook 1.77.0 (point 1): creating the revision is the "Correct this timesheet" entry at the top. */}
      {earlier.length > 0 ? (
        // 17 Nov follow-up (display only): each earlier version as a small card — label, signed (organisation zone) and
        // by whom, total, and what the next version changed (`earlierVersionCards`).
        <details style={{ paddingTop: 8 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            {TIMESHEET_EARLIER_VERSIONS_LABEL} ({earlier.length})
          </summary>
          <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'grid', gap: 8 }}>
            {earlierVersionCards({ chain, latestTotal, currency }).map((card) => (
              <li
                key={card.documentId}
                aria-label={`${card.label}, ${card.totalText}`}
                style={{
                  border: '1px solid var(--pu-line, var(--line, rgba(127,127,127,.35)))',
                  borderRadius: 10,
                  padding: '10px 12px',
                  background: 'var(--pu-card2, transparent)',
                  minWidth: 0,
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Chip tone="slate">{card.label}</Chip>
                    {card.signedAtMs != null ? (
                      <span className="pu-sub">Signed {formatStampInZone(new Date(card.signedAtMs), timeZone)}</span>
                    ) : null}
                    {card.exportedAtMs != null && card.exportedAtMs > 0 ? (
                      <span className="pu-sub">exported {formatStampInZone(new Date(card.exportedAtMs), timeZone)}</span>
                    ) : null}
                  </span>
                  <b style={{ fontVariantNumeric: 'tabular-nums' }}>{card.totalText}</b>
                </div>
                {card.personName || card.lineManagerName ? (
                  <p className="pu-sub" style={{ margin: '4px 0 0', overflowWrap: 'anywhere' }}>
                    {[card.personName ? `Signed by ${card.personName}` : '', card.lineManagerName ? `counter-signed by ${card.lineManagerName}` : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                ) : null}
                {card.rows.length > 0 ? (
                  <ul className="pu-sub" style={{ margin: '6px 0 0 16px', padding: 0 }}>
                    {card.rows.map((row) => (
                      <li key={row.key} style={{ overflowWrap: 'anywhere' }}>
                        {row.title} — {row.amountText}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="pu-sub" style={{ margin: '4px 0 0', overflowWrap: 'anywhere' }}>
                  <span>Changed in {card.nextLabel}: </span>
                  <b>{card.changeText}</b>
                </p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  )
}
