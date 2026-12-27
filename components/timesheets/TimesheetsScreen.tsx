'use client'

import { plainErrorMessage, plainErrorReason } from '@/lib/errors/plainError'
import { formatMoney } from '@/lib/canonical/money'
import { useOrganizationCurrency, useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { auth } from '@/lib/firebase/config'
import { hasAdminAccess } from '@/lib/navigation/menuPermissions'
import {
  forgetExportedTimesheetHistory,
  isUnresolvedTimesheetPerson,
  isFormerTimesheetPerson,
  loadExportedTimesheetHistory,
  loadTimesheetDraft,
  loadTimesheetDraftAt,
  loadTimesheetQueueSheets,
  type TimesheetQueueStoredSheet,
  stampTimesheetExport,
  timesheetDocId,
  timesheetSourceDocumentId,
  type ExportedTimesheetHistoryRow,
  timesheetVersionChain,
  timesheetVersionChainFor,
  draftToFirestoreMap,
} from '@/lib/timesheets/timesheetStorage'
import { exportedVersionRows, timesheetRevisionCopy } from '@/lib/timesheets/timesheetRevisionCopy'
import { timesheetListHoursText, timesheetRevisionLabel, personSignatureName,
  payRunListStartDayKey,
  TIMESHEET_EXPORT_TOO_LARGE_REASON,
} from '@/lib/canonical'
import { emptyTimesheetDraft, type TimesheetDraft } from '@/lib/timesheets/timesheetDraft'
import { draftTimesheetTotals } from '@/lib/timesheets/timesheetAdjustments'
import { SIGNED_OFF_EDIT_NOTE, userTimesheetSelfSigned } from '@/lib/timesheets/timesheetApprovalPolicy'
import {
  SENSITIVE_EXPORT_OPTION_LABEL,
  canViewSensitiveProfile,
  exportIncludesSensitiveFields,
  resolveTimesheetPeriod,
  weekdayPaidHours,
  timesheetExportOwnSheetNotice,
  TIMESHEET_EXPORT_PAY_LOADING_MESSAGE,
  TIMESHEET_DOCUMENT_EMPTY_MESSAGE,
  TIMESHEET_DOCUMENT_PAYMENT_RUN_LABEL,
  TIMESHEET_DOCUMENT_TITLE,
  TIMESHEET_DOCUMENT_TOTAL_LABEL,
  timesheetExportEmailData,
  timesheetExportRunGroups,
  timesheetExportPayWait,
  timesheetExportTaxNumbersUnreadText,
} from '@/lib/canonical'
import { isOperativeMode, staffAccountRole } from '@/lib/permissions'
import { loadTaxIds } from '@/lib/sensitiveProfile/taxIdsService'
import { useLiveTimesheetList } from '@/components/timesheets/useLiveTimesheetList'
import { useSnapshotAutoRepair } from '@/lib/timesheets/useSnapshotAutoRepair'
import type { RepairSheet } from '@/lib/timesheets/snapshotAutoRepair'
import {
  RECENT_PAY_RUN_COUNT,
  TIMESHEETS_LOAD_FAILED_MESSAGE,
  payRunKey,
  payRunsStartDayKey,
  recentPayRuns,
  timesheetMemberIds,
  userTimesheetQueueRows,
  type PayRun,
  type TimesheetQueueBucketRow,
  type TimesheetQueueRow,
} from '@/lib/timesheets/timesheetQueue'
import { exportLeftOutAs, exportReadySheet } from '@/lib/timesheets/exportReadySheet'
import { exportedTimesheetRosterGroups, subjectForUser, timesheetRosterGroups, userIdsSharingEmail } from '@/lib/timesheets/timesheetWeekUtils'
import { formatPaymentPeriodLine, listSelectablePayPeriods, organizationCreatedAt, periodStartKey } from '@/lib/timesheets/paymentRunCopy'
import { collectTimesheetPayroll } from '@/lib/timesheets/timesheetPayrollCollector'
import { payrollAsSigned, periodBookingChanges, type BookingChangeCatalogue } from '@/lib/timesheets/timesheetBookingChanges'
import {
  invoiceLinesForTimesheet,
  invoiceLinesTotal,
  paymentRunDateStamp,
  pdfBytesToBase64,
  signatureNotes,
  timesheetExportFileName,
} from '@/lib/timesheets/timesheetExport'
import { buildTimesheetInvoicePdfAllLetters, timesheetPdfBlob } from '@/lib/timesheets/invoicePdf'
import { downloadPdf } from '@/lib/pdf/downloadPdf'
import { timesheetDayKeysForPeriod } from '@/lib/timesheets/timesheetPayrollPolicy'
import { jsonAuthHeaders } from '@/lib/security/clientAuthHeaders'
import { timesheetExportPath, uploadFile } from '@/lib/firebase/storageUtils'
import { emptyDayRateHistory, type OperativeDayRateHistoryCollection } from '@/lib/timesheets/dayRateHistoryStorage'
import {
  DEFAULT_MY_SCHEDULE,
  orgPayrollPolicyForDay,
  type MyScheduleOptions,
  type OrgInvoicingSettings,
  type OrgPayrollTimePolicy,
} from '@/lib/settings/organizationSettings'
import type { Booking, Operative, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { LoadingSpinner } from '@/components/dashboard/PageShell'
import { dateFromDayKey, dayKey } from '@/lib/ios-parity/londonTime'
import { timesheetsTeamHref } from '@/lib/timesheets/timesheetRoutes'
import { computeInvoicingPeriod } from '@/lib/warnings/warningLookahead'
import { formatStampInZone } from '@/lib/orgTime/zoneTime'
import { PayInputsBanner } from '@/components/timesheets/PayInputsBanner'
import { ArrowDownTrayIcon, ChevronRightIcon, ClockIcon, MagnifyingGlassIcon } from '@heroicons/react/24/solid'
import { expandedVersionRowsForSession, formatCompactPayRun, formatExportedStamp, toggleVersionRow } from '@/lib/timesheets/exportedListFormat'
import { lineManagerLabelResolver, lineManagerRosterRows } from '@/lib/timesheets/memberLineManagerLabel'
import {
  Card,
  Chip,
  DataTable,
  EmptyState,
  IconTile,
  Note,
  PuButton,
  SegmentedTabs,
  WarnIcon,
  type DataColumn,
} from '@/components/ui/page'
import { EXPORT_STOPPED_MESSAGE, sheetPayStatus, type TimesheetInputsState } from '@/lib/timesheets/timesheetInputs'
import type { PayProfilesStatus } from '@/lib/pay/payProfileOverlay'
import { PAY_DETAILS_NOT_LOADED_LABEL } from '@/components/pay/PayStatusNotice'
import { EXPORT_PAY_UNKNOWN_SKIPPED_MESSAGE, exportedPdfPayRefusal } from '@/lib/timesheets/exportPayGate'
import {
  EXPORT_REBUILT_CONFIRM,
  EXPORT_RECOVER_HINT,
  exportRebuiltPdfNote,
  exportSummaryMessage,
  type ExportEmailRunResult,
  exportedPdfIsRebuilt,
  mapWithConcurrency,
  runTimesheetExport,
} from '@/lib/timesheets/timesheetExportRun'
import { EXPORT_EMAIL_ATTACH_LIMITS, sendExportEmailWithRetry } from '@/lib/timesheets/exportEmailSend'
import { EXPORT_DELIVERY_TAB_ID, exportDeliveryLiveElsewhere, exportDeliveryNotice, exportDeliveryPending, useExportDeliveryStore } from '@/lib/timesheets/exportDelivery'

/** Review of #363: PDFs built and backed up at once during an export's delivery. */
const EXPORT_DELIVERY_CONCURRENCY = 3
import type { PayrollTimePolicyState } from '@/lib/canonical'
import { FORMER_PERSON_CHIP, UNRESOLVED_BOOKING_PERSON_CHIP } from '@/lib/canonical'
import { loadFormerPeople } from '@/lib/people/formerPeople'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import type { FormerPerson } from '@/lib/canonical'
import { exportSkipSummaryLines, type ExportSkipReason } from '@/lib/timesheets/exportSkipReasons'

/** Third review #325: Export left a sheet out because the bookings or pay inputs were still loading. */
/**
 * Re-check of #386: shown on Exported to admins while the roster read has failed (former people not checked). The
 * note reads "Some former people's timesheets could not be checked — try again.", "try again" being the retry link.
 */
const EXPORTED_FORMER_PEOPLE_UNCHECKED_NOTE = "Some former people's timesheets could not be checked — "
const EXPORT_INPUTS_LOADING_SKIPPED_MESSAGE = 'Not exported — the bookings or pay settings were still loading; export again.'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export type TeamTimesheetTab = 'awaiting' | 'signed' | 'exported'

/**
 * Review of #368 (S4): Download PDF for an exported sheet of nobody in the organisation is drawn from its stored signed
 * snapshot; an older sheet exported without one cannot be rebuilt (there is no person, rate or booking list to price it).
 */
const UNRESOLVED_PDF_NO_SNAPSHOT_MESSAGE =
  "This sheet was exported before signed copies were kept and its person is no longer in the organisation, so its PDF can't be rebuilt."

/** 17 Nov follow-up: beside an exported sheet whose stored person is nobody in the organisation (as Data health's chip). */
const UNKNOWN_TIMESHEET_PERSON_CHIP = UNRESOLVED_BOOKING_PERSON_CHIP

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

export function TimesheetsScreen({
  bookings,
  managerSiteBookings,
  operatives,
  users,
  projects = [],
  smallWorks = [],
  periodStart,
  periodEnd,
  queuePeriods,
  payrollPolicy,
  payrollPolicyPrior = null,
  payrollPolicyEffectiveFrom = null,
  payrollPolicyState = null,
  invoicing,
  loading,
  teamTab,
  timeZone = organizationZoneOr(),
  history = emptyDayRateHistory(),
  scheduleOptions = DEFAULT_MY_SCHEDULE,
  payInputs,
  payStatusOf,
}: {
  payInputs: TimesheetInputsState
  /**
   * Review #342 items 1, 5 and re-review 1–2: each person's pay status. Not `ready` (loading or failed): no figures on
   * their row, skipped by Export, Download PDF refused. Missing: everyone ready (privatePay off, as before).
   */
  payStatusOf?: (member: User) => PayProfilesStatus
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  operatives: Operative[]
  users: User[]
  projects?: Project[]
  smallWorks?: Project[]
  periodStart: Date
  periodEnd: Date
  /**
   * The recent pay runs (newest first, the current one included) whose frozen-empty snapshots are repaired in the
   * background. Rulebook 1.66.0 §8 (owner decision 17 Nov): Awaiting / Signed off list every stored sheet, however old,
   * whatever this holds. Missing: the current run only.
   */
  queuePeriods?: ReadonlyArray<PayRun>
  payrollPolicy: OrgPayrollTimePolicy
  payrollPolicyPrior?: OrgPayrollTimePolicy | null
  payrollPolicyEffectiveFrom?: string | null
  /** Rulebook 1.19.0: the whole working-hours state; each day is priced under the rules in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  invoicing: OrgInvoicingSettings
  loading?: boolean
  teamTab: TeamTimesheetTab
  timeZone?: string
  history?: OperativeDayRateHistoryCollection
  scheduleOptions?: MyScheduleOptions
}) {
  const currency = useOrganizationCurrency()
  const router = useRouter()
  const { user, organization } = useAuthStore()
  // Review of #386: the roster counts as loaded only once the server has answered this organisation's roster read in
  // full (`rosterServerOrgId`) — never the stored copy or a timed-out read.
  const { loading: rosterReading, rosterServerOrgId, error: rosterError, loadUsers: reloadRoster } = useOrgUserStore()
  const rosterLoadedHere = Boolean(organization?.id) && rosterServerOrgId === organization?.id && !rosterReading
  // Rulebook 1.66.0 §8: every stored sheet of the listed people (under every id they go by), however old.
  const [queueSheets, setQueueSheets] = useState<TimesheetQueueStoredSheet[]>([])
  const [exportedRows, setExportedRows] = useState<ExportedTimesheetHistoryRow[]>([])
  const [recordsLoading, setRecordsLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  // Review of #363: an export's background delivery for this organisation (survives navigation and a reload).
  const deliveryEntry = useExportDeliveryStore((state) => (organization?.id ? state.entries[organization.id] ?? null : null))
  const deliveryPending = useExportDeliveryStore((state) => exportDeliveryPending(state, organization?.id))
  const loadDelivery = useExportDeliveryStore((state) => state.load)
  const dismissDelivery = useExportDeliveryStore((state) => state.dismiss)
  useEffect(() => {
    if (organization?.id) loadDelivery(organization.id)
  }, [organization?.id, loadDelivery])
  // 23 Nov (owner, issue 20 web part): admins' "Unknown person" Exported rows of a deleted person read "Former: <name>"
  // (`formerPersonForId` over `deletedPeople`); a refused or failed read gives none and the rows keep their label.
  // Review of #414: read once per organisation, before the first Exported load (a failed read gives []), so the list
  // loads once. `formerPeopleFor` is the organisation it was read for; the records are read through a ref.
  const wantsFormerPeople = hasAdminAccess(user) && teamTab === 'exported'
  const formerPeopleRef = useRef<FormerPerson[]>([])
  const [formerPeopleFor, setFormerPeopleFor] = useState<string | null>(null)
  useEffect(() => {
    const org = organization?.id
    if (!org || !wantsFormerPeople || formerPeopleFor === org) return
    let live = true
    // Review of #414: never wait more than 5 s for the names; without them rows keep "Unknown person".
    void Promise.race([
      loadFormerPeople(getFirebaseDb(), org),
      new Promise<Awaited<ReturnType<typeof loadFormerPeople>>>((resolve) => setTimeout(() => resolve([]), 5000)),
    ]).then((rows) => {
      if (!live) return
      formerPeopleRef.current = rows
      setFormerPeopleFor(org)
    })
    return () => {
      live = false
    }
  }, [organization?.id, wantsFormerPeople, formerPeopleFor])
  const formerPeopleReady = !wantsFormerPeople || (organization?.id != null && formerPeopleFor === organization.id)
  const deliveryHere = useExportDeliveryStore((state) => Boolean(organization?.id && state.live[organization.id]))
  const deliveryNowMs = useExportDeliveryStore((state) => state.nowMs)
  const deliveryElsewhere = exportDeliveryLiveElsewhere(deliveryEntry, EXPORT_DELIVERY_TAB_ID, deliveryNowMs)
  const deliveryNotice = exportDeliveryNotice(deliveryEntry, deliveryHere, deliveryElsewhere)
  // Exports leave UTR and VAT out unless an admin ticks the box (rulebook).
  const [exportTaxIds, setExportTaxIds] = useState(false)
  const [exportMessage, setExportMessage] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [exportedSearch, setExportedSearch] = useState('')
  const [exportedSort, setExportedSort] = useState<'firstName' | 'lastName' | 'dateNewest' | 'dateOldest'>('dateNewest')
  const [exportedRunKey, setExportedRunKey] = useState('all')
  const paintedListKey = useRef('')
  const paintedRoster = useRef('')
  const reloadGeneration = useRef(0)

  // The recent pay runs the background snapshot repair covers, newest first (the current run when none are given).
  const runs = useMemo<PayRun[]>(() => {
    const list = queuePeriods && queuePeriods.length > 0 ? [...queuePeriods] : [{ start: periodStart, end: periodEnd }]
    return list.sort((a, b) => b.start.getTime() - a.start.getTime())
  }, [queuePeriods, periodStart, periodEnd])

  const groups = useMemo(() => {
    if (!user) return [] as User[][]
    // Rulebook 1.31.0: the Exported list is `exportedTimesheetHistorySubjects` (own sheets read-only, inactive people
    // in scope); the other tabs stay `userTimesheetSubjects`.
    return teamTab === 'exported' ? exportedTimesheetRosterGroups(user, users) : timesheetRosterGroups(user, users)
  }, [user, users, teamTab])

  const roster = useMemo(() => groups.flat(), [groups])

  // Review of #451: the line-manager labels (rulebook `lineManagerSummary` over every users document of this
  // organisation) are built once per roster, never per row per render. Admins only (the column is admin-only).
  const rosterDocuments = useOrgUserStore((state) => state.rosterDocuments)
  const rosterDocumentsOrgId = useOrgUserStore((state) => state.rosterDocumentsOrgId)
  const openOrganizationId = organization?.id
  const lineManagerLabelOf = useMemo(() => {
    if (!hasAdminAccess(user)) return undefined
    const documents = openOrganizationId && rosterDocumentsOrgId === openOrganizationId ? rosterDocuments : []
    return lineManagerLabelResolver(lineManagerRosterRows(documents, users))
  }, [user, openOrganizationId, rosterDocuments, rosterDocumentsOrgId, users])

  const reloadOrganizationId = organization?.id
  // The list follows what other people sign, sign off and export while it is open (RULEBOOK §2); not during an export here.
  const { changes, load: loadLive } = useLiveTimesheetList(reloadOrganizationId, exporting)
  const reload = useCallback(async () => {
    if (!reloadOrganizationId) return
    const generation = ++reloadGeneration.current
    const stale = () => generation !== reloadGeneration.current
    const { read, shown } = loadLive()
    const userIds = roster.map((row) => row.id)
    // The loading sign is for a list that is not on screen yet; a change elsewhere never puts it back.
    const listKey = `${reloadOrganizationId}|${teamTab}`
    const first = paintedListKey.current !== listKey
    paintedListKey.current = listKey
    // Read for fewer people than there are now: an empty list is not "none" until it is read for all of them.
    const rosterKey = userIds.join(',')
    const newPeople = paintedRoster.current !== rosterKey
    paintedRoster.current = rosterKey
    const failed = () => {
      paintedListKey.current = ''
      setLoadError(TIMESHEETS_LOAD_FAILED_MESSAGE)
    }
    if (teamTab === 'exported') {
      if (userIds.length === 0 && !hasAdminAccess(user)) {
        paintedListKey.current = ''
        setExportedRows([])
        setRecordsLoading(false)
        return
      }
      if (first || newPeople) setRecordsLoading(true)
      setLoadError(null)
      // Wait for the former-person records (admins) so the rows load once with their names.
      if (!formerPeopleReady) return
      try {
        // 17 Nov follow-up (guardrail 3): sheets under any id a listed person goes by; admins also see a sheet whose
        // person is nobody in the organisation, as "Unknown person · …", never dropped.
        const loaded = await loadExportedTimesheetHistory({
          organizationId: reloadOrganizationId,
          users: roster,
          roster: users,
          includeUnresolved: hasAdminAccess(user),
          // Review of #386 (S5): "Unknown person" rows only once the roster has loaded.
          rosterLoaded: rosterLoadedHere && users.length > 0,
          viewerIsOperative: isOperativeMode(user),
          viewerIsAdmin: hasAdminAccess(user),
          formerPeople: hasAdminAccess(user) ? formerPeopleRef.current : [],
          read,
        })
        if (stale()) return
        setExportedRows(loaded)
        shown()
      } catch {
        if (!stale()) failed()
      } finally {
        if (!stale()) setRecordsLoading(false)
      }
      return
    }

    if (first) setQueueSheets([])
    if (first || newPeople) setRecordsLoading(true)
    setLoadError(null)
    try {
      // 17 Nov follow-up (guardrail 1): every id each listed person goes by (`personIdSet`), so a sheet filed under a
      // former invite id or a second users document is found and listed under the person.
      const aliasIds = roster.flatMap((member) => timesheetMemberIds(member, users))
      // Rulebook 1.66.0 §8 (owner decision 17 Nov): every stored sheet, however old — never a window of recent runs.
      const loaded = await loadTimesheetQueueSheets({
        organizationId: reloadOrganizationId,
        userIds: aliasIds,
        timeZone,
        // Admins: the recent runs are also read by `weekStartKey`, so a sheet stored under another spelling of an id (or
        // with no `userId`) stays listed for them (guardrail 3).
        recentRunStartDayKeys: hasAdminAccess(user)
          ? recentPayRuns(invoicing, new Date(), timeZone, RECENT_PAY_RUN_COUNT).map((run) => periodStartKey(run.start, timeZone))
          : undefined,
        read,
      })
      if (stale()) return
      setQueueSheets(loaded)
      shown()
    } catch {
      if (!stale()) failed()
    } finally {
      if (!stale()) setRecordsLoading(false)
    }
  }, [reloadOrganizationId, roster, user, users, timeZone, teamTab, invoicing, rosterLoadedHere, formerPeopleReady, loadLive])

  // Reloads when its inputs change and when the roster's `loading` flag flips (as before, when `loading` sat in the
  // callback's list).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- `reload` is the shared list fetch (also Retry and auto-repair); it marks the list loading before its first await
    void reload()
  }, [reload, loading, changes])

  // Rulebook 1.32.0 §8: the export never includes the exporter's own sheet; say so when theirs is signed and waiting.
  const [ownSheet, setOwnSheet] = useState<{ signed: boolean; exported: boolean; draft: TimesheetDraft } | null>(null)
  // Leaving the Signed off tab (or losing the organisation or user) clears it (render-time reset, not an effect).
  const ownSheetWanted = teamTab === 'signed' && Boolean(organization?.id) && Boolean(user?.id)
  const [prevOwnSheetWanted, setPrevOwnSheetWanted] = useState(ownSheetWanted)
  if (prevOwnSheetWanted !== ownSheetWanted) {
    setPrevOwnSheetWanted(ownSheetWanted)
    if (!ownSheetWanted) setOwnSheet(null)
  }
  useEffect(() => {
    if (teamTab !== 'signed' || !organization?.id || !user?.id) return
    let live = true
    loadTimesheetDraft(organization.id, user.id, periodStart, timeZone, periodEnd)
      .then((draft) => live && setOwnSheet({ signed: Boolean(draft.operativeSignedAt), exported: Boolean(draft.exportedAt), draft }))
      .catch(() => live && setOwnSheet(null))
    return () => {
      live = false
    }
  }, [teamTab, organization?.id, user?.id, periodStart, periodEnd, timeZone])

  // Rulebook 1.47.0 §8 (`signedTimesheetBookingChanges`): a signed, unexported sheet whose bookings changed is back
  // with the person (not Awaiting or Signed off) until they sign again; then it is Awaiting the counter-signature again.
  const bookingsReady = payInputs.ready
  const changeCatalogue: BookingChangeCatalogue = {
    users,
    liveLoaded: bookingsReady,
    bookings,
    managerSiteBookings,
    operatives,
    projects,
    smallWorks,
    payrollPolicy,
    payrollPolicyPrior,
    payrollPolicyEffectiveFrom,
    payrollPolicyState,
    timeZone,
    history,
    scheduleOptions,
  }
  const changeCatalogueRef = useRef(changeCatalogue)
  // Review #325 nit: the people Export left out because their sheet changed since it was signed, each with the reason
  // (bookings, pay, late extras, signed price work / expenses — `exportReadySheet`).
  const changeSkippedRef = useRef<Array<{ name: string; reason: ExportSkipReason }>>([])
  // Third review #325: the people Export left out because the bookings or pay inputs were still loading.
  const inputsSkippedRef = useRef<string[]>([])
  // Kept current after each render for Export (refs are not written during render; render reads `changeCatalogue`).
  useEffect(() => {
    changeCatalogueRef.current = changeCatalogue
  })
  // Rulebook 1.66.0 §8: the list checks booking changes over the same window as the hub tile (the last
  // RECENT_PAY_RUN_COUNT pay runs, `recentPayRuns`), so both count the same rows. Older runs read their bookings as not
  // changed (their waiting late extras still count). Export keeps its own full check before it stamps a sheet.
  const queueChangeFromDayKey = useMemo(
    () => payRunsStartDayKey(recentPayRuns(invoicing, new Date(), timeZone, RECENT_PAY_RUN_COUNT), timeZone),
    [invoicing, timeZone]
  )
  // Rulebook 1.66.0 §8 (owner decision 17 Nov): one row per person and pay run over every stored sheet, however old
  // (`userTimesheetQueue`; the bucket is `timesheetListBucket` with that sheet's booking change — a run outside the
  // window above reads as not changed).
  const queueRows = useMemo<TimesheetQueueBucketRow[]>(
    () =>
      teamTab === 'exported' || !user
        ? []
        : userTimesheetQueueRows({
            viewer: user,
            users,
            sheets: queueSheets,
            invoicing,
            timeZone,
            bookingChange: (member, draft, run) =>
              periodBookingChanges(
                { ...changeCatalogue, coversPeriod: (period) => periodStartKey(period.start, timeZone) >= queueChangeFromDayKey },
                member,
                draft,
                run
              ),
          }),
    // The catalogue is read as it is when this runs; re-run when the bookings or pay inputs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queueSheets, teamTab, user, users, invoicing, timeZone, bookings, managerSiteBookings, bookingsReady, history, payrollPolicyState, queueChangeFromDayKey]
  )
  const visible = useMemo<TimesheetQueueRow[]>(
    () => queueRows.filter((row) => row.bucket === teamTab),
    [queueRows, teamTab]
  )

  // Each listed person's own pay status (review #342 item 1). Declared before `useSnapshotAutoRepair`, which calls it
  // while rendering (its `payKey`): declared after it, the first render with a loaded sheet threw "Cannot access
  // 'payStatusFor' before initialization" and took the whole User Timesheets screen into the error boundary (17 Nov).
  const payStatusFor = (member: User): PayProfilesStatus => (payStatusOf ? payStatusOf(member) : 'ready')
  const rowPayStatus = (row: TimesheetQueueRow): PayProfilesStatus => sheetPayStatus(row.draft, payStatusFor(row.member))

  // Owner item 5 (17 Nov follow-up): every sheet of the loaded pay runs whose snapshot was frozen with no labour lines is
  // rebuilt in the background (`useSnapshotAutoRepair`; signatures kept, never an exported sheet), once the bookings and
  // pay inputs have loaded — never waiting for someone to open that one sheet.
  const repairSheets = useMemo<RepairSheet[]>(() => {
    if (teamTab === 'exported') return []
    // The recent pay runs only (as before 1.66.0); an exported sheet is never repaired.
    const recent = new Set(runs.map((run) => payRunKey(run, timeZone)))
    return queueRows
      .filter((row) => row.bucket !== 'exported' && recent.has(payRunKey(row.period, timeZone)))
      .map((row) => ({ member: row.member, period: row.period, draft: row.draft, documentId: timesheetSourceDocumentId(row.draft) }))
  }, [teamTab, runs, queueRows, timeZone])
  useSnapshotAutoRepair({
    organizationId: organization?.id,
    viewer: user,
    catalogue: changeCatalogue,
    sheets: repairSheets,
    ready: payInputs.ready,
    payStatusOf: payStatusFor,
    onRepaired: () => void reload(),
  })

  // Review #325 nit: the viewer's own sheet is not "signed" while its bookings changed since they signed (1.47.0).
  const ownSheetChange = ownSheet && user ? periodBookingChanges(changeCatalogue, user, ownSheet.draft, { start: periodStart, end: periodEnd }) : null
  const ownSheetNotice = ownSheet
    ? timesheetExportOwnSheetNotice({ ownSheetSigned: ownSheet.signed && ownSheetChange?.waitingFor !== 'person', ownSheetExported: ownSheet.exported })
    : null

  const summaryFor = (member: User, draft: TimesheetDraft | undefined, start: Date, end: Date) => {
    const payroll = collectTimesheetPayroll({
      user: member,
      bookings,
      managerSiteBookings,
      operatives,
      projects,
      smallWorks,
      periodStart: start,
      periodEnd: end,
      payrollPolicy,
      payrollPolicyPrior,
      payrollPolicyEffectiveFrom,
      payrollPolicyState,
      timeZone,
      history,
      scheduleOptions,
      aliasUserIds: userIdsSharingEmail(member, users),
    })
    // Rulebook 1.22.0 (§8): `timesheetTotals` — the export invoice's figures (declined entries 0, revised at the
    // revision, a stale review at its own amount, PAYE days left out), never a raw sum of entries.
    const totals = draftTimesheetTotals({
      lines: payroll.lineItems,
      draft: draft ?? emptyTimesheetDraft(),
      decided: true,
      timesheetDays: timesheetDayKeysForPeriod(member, start, end, timeZone),
      timeZone,
    })
    return { hours: totals.hours, overtimeHours: totals.overtimeHours, priceWork: totals.priceWork, expenses: totals.expenses }
  }

  // Rulebook 1.43.0 (review r318): the bookings gate as it is NOW (not as it was when Export was pressed), re-checked
  // before each person — `coverage` can drop mid-export (a re-plan, a network blip).
  const payInputsRef = useRef(payInputs)
  // Kept current after each render (refs are not written during render); read mid-export.
  useEffect(() => {
    payInputsRef.current = payInputs
  })
  const payUnknownFor = (member: User): boolean => payStatusFor(member) !== 'ready'
  // Rulebook 1.134.0 (row 11): Export waits while anyone listed still has pay details loading.
  const exportPayWait = timesheetExportPayWait(visible.map((row) => payStatusFor(row.member)))

  /**
   * Rulebook 1.43.0 (review r318): one sheet of an export, prepared without writing anything — re-read fresh; a sheet
   * already exported is left exactly as it is; a fresh copy the person has not signed is left out; the snapshot is built
   * (rebuilt if frozen empty, `timesheetSnapshotNeedsRebuild`) BEFORE `exportedAt` is set, because an exported snapshot is
   * never rebuilt. `stampExport` asks the same of the sheet as it stands when it is marked exported.
   */
  type PreparedSheet = { draft: TimesheetDraft; documentId: string | null; member: User; period: PayRun }
  const readyToExport = (stored: TimesheetDraft, member: User, period: PayRun, viewer: User) =>
    exportReadySheet({
      stored,
      member,
      viewer,
      period: { start: period.start, end: period.end },
      catalogue: changeCatalogueRef.current,
      inputsReady: payInputsRef.current.ready && changeCatalogueRef.current.liveLoaded,
      payLoaded: payInputsRef.current.ready && !payUnknownFor(member),
    })
  /** Names who was left out, and why, for the message after the export (never silently); a sheet already exported is named by the run. */
  const nameLeftOut = (member: User, stamp: Parameters<typeof exportLeftOutAs>[0]): { skip: 'exported' } | null => {
    const as = exportLeftOutAs(stamp)
    if (as === 'exported') return { skip: 'exported' }
    if (as === 'inputsLoading') inputsSkippedRef.current.push(personSignatureName(member))
    else changeSkippedRef.current.push({ name: personSignatureName(member), reason: as.reason })
    return null
  }
  const prepareExport = async (row: TimesheetQueueRow, exportedAt: Date): Promise<PreparedSheet | { skip: 'exported' } | null> => {
    if (!organization?.id || !user) return null
    const { member, period } = row
    // 17 Nov follow-up: re-read exactly the document the row listed (its own pay run and stored id — a sheet filed under
    // a former invite id or a second users document included); the person's own id only when the row has none.
    const ownerIds = timesheetMemberIds(member, users)
    const listedId = timesheetSourceDocumentId(row.draft)
    const full =
      (listedId ? await loadTimesheetDraftAt(organization.id, listedId, timeZone, ownerIds) : null) ??
      (await loadTimesheetDraft(organization.id, member.id, period.start, timeZone, period.end, ownerIds))
    const ready = readyToExport(full, member, period, user)
    if (ready.leftOut) return nameLeftOut(member, { result: 'left-out', leftOut: ready.leftOut })
    return { draft: { ...ready.draft, exportedAt }, documentId: timesheetSourceDocumentId(full) ?? listedId, member, period }
  }

  /** Marks one sheet exported and answers with it as it was marked: the PDF is drawn from that copy. */
  const stampExport = async (sheet: PreparedSheet, exportedAt: Date): Promise<{ sheet: PreparedSheet } | { skip: 'exported' } | false> => {
    if (!organization?.id || !user) return false
    // Rulebook 1.54.0 (third review of #337): only the export fields, in a transaction that re-reads the sheet — what
    // changed since it was prepared is exported as it stands, or the sheet is left out; it is never written back over.
    const stamp = await stampTimesheetExport({
      organizationId: organization.id,
      userId: sheet.member.id,
      // 17 Nov follow-up: the row's own pay run and stored document, never the screen's current run.
      weekStart: sheet.period.start,
      timeZone,
      documentId: sheet.documentId,
      ownerUserIds: timesheetMemberIds(sheet.member, users),
      exportedAt,
      build: (stored) => readyToExport(stored, sheet.member, sheet.period, user),
    })
    if (stamp.result === 'stamped') return { sheet: { ...sheet, draft: stamp.draft } }
    return nameLeftOut(sheet.member, stamp) ?? false
  }

  /**
   * One exported sheet's PDF, from its saved snapshot (`weeklyReportOverride`) — the same builder for Export and for
   * the Exported tab's Download (rulebook 1.43.0, review r318: an undelivered sheet is always recoverable; nothing is
   * re-stamped or re-priced).
   */
  const buildExportPdf = async (
    member: User,
    agreed: TimesheetDraft,
    start: Date,
    end: Date,
    extraNotes: string[] = [],
    /** Rulebook 1.55.0: the version's stored document id (its REV number, invoice number and difference). */
    documentId?: string | null
  ) => {
    const live = collectTimesheetPayroll({
      user: member,
      bookings,
      managerSiteBookings,
      operatives,
      projects,
      smallWorks,
      periodStart: start,
      periodEnd: end,
      payrollPolicy,
      payrollPolicyPrior,
      payrollPolicyEffectiveFrom,
      payrollPolicyState,
      timeZone,
      history,
      scheduleOptions,
      aliasUserIds: userIdsSharingEmail(member, users),
    })
    // An older export with no signed copy keeps what was signed too.
    const payroll = payrollAsSigned(live, agreed, null)
    const lines = invoiceLinesForTimesheet({
      payroll,
      draft: agreed,
      timeZone,
      extrasMode: 'export',
      standardDayHours: weekdayPaidHours(payrollPolicy),
      // Rulebook 1.19.0: a signed line's day units against the standard day in effect on its own day.
      standardDayHoursOn: (date: Date) =>
        weekdayPaidHours(
          orgPayrollPolicyForDay(date, payrollPolicy, payrollPolicyPrior, payrollPolicyEffectiveFrom, timeZone, null, payrollPolicyState)
        ),
      // Rulebook 1.70.0 §8 (`timesheetLineDisplay`): a Full day / AM / PM line reads its window, as on the screen.
      dayPolicyOn: (date: Date) =>
        orgPayrollPolicyForDay(date, payrollPolicy, payrollPolicyPrior, payrollPolicyEffectiveFrom, timeZone, null, payrollPolicyState),
      currencyCode: currency,
      // Rulebook 1.11.0: only the self-employed days of the period reach the invoice.
      timesheetDays: timesheetDayKeysForPeriod(member, start, end, timeZone),
    })
    const includeTaxIds = exportIncludesSensitiveFields({
      requested: exportTaxIds,
      canView: Boolean(
        user &&
          canViewSensitiveProfile({
            viewerRole: staffAccountRole(user),
            viewerUserId: user.id,
            subjectUserId: member.id,
          })
      ),
    })
    const taxIds = includeTaxIds ? await loadTaxIds(member.id, member).catch(() => null) : null
    const taxIdsUnread = includeTaxIds && taxIds == null
    const pdf = await buildTimesheetInvoicePdfAllLetters({
      organizationName: organization?.name || 'Organisation',
      subject: subjectForUser(member, operatives),
      weekStart: start,
      weekEnd: end,
      amount: invoiceLinesTotal(lines),
      vatNumber: taxIds?.vatNumber || undefined,
      utrNumber: taxIds?.utrNumber || undefined,
      timeZone,
      lines,
      notes: [...signatureNotes(agreed, timeZone), ...extraNotes],
      documentTitle: TIMESHEET_DOCUMENT_TITLE,
      periodMetaLabel: TIMESHEET_DOCUMENT_PAYMENT_RUN_LABEL,
      totalLabel: TIMESHEET_DOCUMENT_TOTAL_LABEL,
      emptyStateMessage: TIMESHEET_DOCUMENT_EMPTY_MESSAGE,
      currencyCode: currency,
      // Rulebook 1.55.0: "TS-…-REV1" and "REV 1 · +£44.12 from the previous version".
      ...(() => {
        const chain = timesheetVersionChain(agreed).length > 0 ? timesheetVersionChain(agreed) : timesheetVersionChainFor(documentId)
        // Review of #344: the invoice number comes from the stored sheet of this version, never the current users id.
        const copy = timesheetRevisionCopy({
          documentId:
            documentId ||
            timesheetSourceDocumentId(agreed) ||
            chain.find((version) => version.revision === (agreed.revision ?? 0))?.documentId ||
            timesheetDocId(member.id, start, timeZone),
          chain,
          total: invoiceLinesTotal(lines),
          currency,
        })
        return { invoiceNumber: copy.invoiceNumber, revisionNote: copy.note }
      })(),
    })
    return { pdf, fileName: timesheetExportFileName(personSignatureName(member), paymentRunDateStamp(start, end, timeZone)), taxIdsUnread }
  }

  /** Exported tab → Download PDF: rebuilds the PDF from the stored, exported sheet (never re-stamps it). */
  const downloadExportedPdf = async (row: ExportedTimesheetHistoryRow, period: { start: Date; end: Date }) => {
    if (!organization?.id) return
    if (!payInputs.ready) {
      setExportMessage(payInputs.message)
      return
    }
    // Re-review #342 item 1: a PDF is never rebuilt from a record whose pay is not known (it would be the stripped one).
    // Review of #368 (S4): a sheet whose person is nobody in the organisation has no pay record to read; its PDF is
    // drawn only from the stored signed snapshot (below), which needs no pay read.
    const unresolved = isUnresolvedTimesheetPerson(row.user)
    const refusal = unresolved ? null : exportedPdfPayRefusal(payStatusFor(row.user), personSignatureName(row.user))
    if (refusal) {
      setExportMessage(refusal)
      return
    }
    try {
      // 17 Nov follow-up: the stored document the row came from (a sheet under a former id or an unknown person too).
      const full =
        (row.documentId ? await loadTimesheetDraftAt(organization.id, row.documentId, timeZone, timesheetMemberIds(row.user, users)) : null) ??
        (await loadTimesheetDraft(organization.id, row.user.id, period.start, timeZone, period.end))
      // Rulebook 1.55.0: an earlier version (or a later open revision) is built from the listed copy of this version.
      const sheet = full.exportedAt && (full.revision ?? 0) === (row.draft.revision ?? 0) ? full : row.draft
      // Review r318: a sheet exported before signed copies were kept has no snapshot — its PDF is rebuilt from today's
      // bookings, rates and working hours, so say so before downloading and on the PDF.
      const rebuilt = exportedPdfIsRebuilt(sheet)
      if (rebuilt && unresolved) {
        setExportMessage(UNRESOLVED_PDF_NO_SNAPSHOT_MESSAGE)
        return
      }
      if (rebuilt && typeof window !== 'undefined' && !window.confirm(EXPORT_REBUILT_CONFIRM)) return
      const extraNotes = rebuilt ? [exportRebuiltPdfNote(formatStampInZone(new Date(), timeZone))] : []
      const { pdf, fileName, taxIdsUnread } = await buildExportPdf(row.user, sheet, period.start, period.end, extraNotes, sheet === full ? null : row.documentId)
      // Download PDF saves the file (no share sheet): the PDF is built after an await, so a share sheet could not open.
      downloadPdf(pdf, fileName)
      if (taxIdsUnread) setExportMessage(timesheetExportTaxNumbersUnreadText([personSignatureName(row.user)]))
    } catch (error) {
      setExportMessage(`Couldn't build the PDF for ${personSignatureName(row.user)}${plainErrorReason(error) ? ` (${plainErrorReason(error)})` : ''}.`)
    }
  }

  const exportSigned = async () => {
    if (!organization?.id || !user || visible.length === 0) return
    // Never export or freeze `weeklyReportOverride` from default settings / an empty pay history.
    if (!payInputs.ready) {
      setExportMessage(payInputs.message)
      return
    }
    // Rulebook 1.134.0 (row 11, the iPhone's way): while anyone's pay details are still loading, nobody is exported.
    const payWait = timesheetExportPayWait(visible.map((row) => payStatusFor(row.member)))
    if (payWait.wait) {
      setExportMessage(payWait.message)
      return
    }
    // Rulebook 1.54.1 (§16): the export email goes to the signed-in sign-in (Firebase Auth) address — the one the
    // route sends to — never the profile copy, which can differ while an email change waits for verification.
    const recipientEmail = (auth?.currentUser?.email || user.email)?.trim()
    setExporting(true)
    setExportMessage(null)
    // 1.134.0 (row 10): the export can hold several pay runs; one email goes for each run.
    const exportRuns = Array.from(new Map(visible.map((row) => [payRunKey(row.period, timeZone), row.period])).values())
    const downloadLinks: Array<{ fileName: string; url: string }> = []
    const pdfAttachments: Array<{ fileName: string; content: string }> = []
    const backupSkipped: string[] = []
    const notSent: string[] = []
    const taxNumbersUnread: string[] = []
    let emailProblem: string | null = null
    // Review of #576: one result per pay run's email, so the message lists what was sent and what failed apart.
    const emailRuns: ExportEmailRunResult[] = []
    let stampedCount = 0
    const exportedAt = new Date()
    const runKey = `${exportedAt.getTime()}|${exportRuns.map((run) => payRunKey(run, timeZone)).join(',')}`
    const emptyProblemOf = () => emailProblem
    changeSkippedRef.current = []
    inputsSkippedRef.current = []
    // Review #342 item 1: a person whose pay could not be read is never exported on a stripped record; named below.
    const payUnknownSkipped = visible
      .filter((row) => rowPayStatus(row) === 'failed')
      .map((row) => personSignatureName(row.member))
    const reasonOf = (error: unknown) => (plainErrorMessage(error, 'unknown error'))
    // 17 Nov (owner: "Sending timesheets…" stayed on long after the export was done): the button finishes as soon as
    // the sheets are stamped exported; the PDFs, backups and the email go on in the background, each PDF built and
    // backed up at the same time, and the message says what is still being sent, then what was sent.
    const summaryNow = (run: { stamped: Array<{ name: string }>; skipped: string[]; stopped: { reason: string; error?: unknown } | null }, sending: boolean) =>
      [
        sending
          ? `${run.stamped.length} exported. Sending the PDF${run.stamped.length === 1 ? '' : 's'}${recipientEmail ? ` to ${recipientEmail}` : ''}…`
          : exportSummaryMessage({
              stamped: run.stamped.map((row) => row.name),
              notSent,
              emailProblem,
              recipientEmail: recipientEmail || null,
              sentCount: pdfAttachments.length,
              emailRuns,
              backupSkipped,
              skipped: run.skipped,
              stampError: run.stopped?.reason === 'stamp' ? reasonOf(run.stopped.error) : null,
              taxNumbersUnread,
            }),
        sending && run.skipped.length > 0 ? `Already exported, left as it was: ${run.skipped.join(', ')}.` : '',
        ...exportSkipSummaryLines(changeSkippedRef.current),
        inputsSkippedRef.current.length > 0 ? `${EXPORT_INPUTS_LOADING_SKIPPED_MESSAGE} (${inputsSkippedRef.current.join(', ')})` : '',
        payUnknownSkipped.length > 0 ? `${EXPORT_PAY_UNKNOWN_SKIPPED_MESSAGE} (${payUnknownSkipped.join(', ')})` : '',
      ]
        .filter(Boolean)
        .join(' ')
    try {
      const run = await runTimesheetExport({
        members: visible.filter((row) => rowPayStatus(row) === 'ready'),
        memberId: (row) => row.key,
        memberName: (row) => (exportRuns.length > 1 ? `${personSignatureName(row.member)} (${formatPaymentPeriodLine(row.period.start, row.period.end, timeZone)})` : personSignatureName(row.member)),
        // Rulebook 1.43.0 (review r318): every person is prepared (and the gate checked) before anyone is stamped.
        gateReady: () => payInputsRef.current.ready,
        prepare: (row) => prepareExport(row, exportedAt),
        stamp: (row) => stampExport(row.sheet, exportedAt),
        forgetHistory: forgetExportedTimesheetHistory,
        deliverInBackground: true,
        // Every sheet that was stamped gets its PDF, backup and email — also when a later stamp failed. Each person is
        // delivered on their own: one failure never skips the people after them.
        deliver: async (rows) => {
          stampedCount = rows.length
          // Review of #363: at most EXPORT_DELIVERY_CONCURRENCY PDFs built and backed up at once; every list below
          // follows the order of the people exported, never the order the uploads finished.
          const built = await mapWithConcurrency(rows, EXPORT_DELIVERY_CONCURRENCY, async (row, index) => {
            try {
              const { pdf, fileName, taxIdsUnread } = await buildExportPdf(row.sheet.member, row.sheet.draft, row.sheet.period.start, row.sheet.period.end, [], row.sheet.documentId)
              let link: { fileName: string; url: string } | null = null
              try {
                // The place in the list is part of the stored name: two people can have the same name.
                const url = await uploadFile(timesheetExportPath(organization.id, `${index + 1}_${fileName}`), timesheetPdfBlob(pdf), 'application/pdf')
                link = { fileName, url }
              } catch {
                link = null
              }
              return { name: row.name, link, attachment: { fileName, content: pdfBytesToBase64(pdf) }, byteLength: pdf.byteLength, taxIdsUnread, error: null as string | null }
            } catch (error) {
              return { name: row.name, link: null, attachment: null, byteLength: 0, taxIdsUnread: false, error: reasonOf(error) }
            }
          })
          for (const result of built) {
            if (result.error != null) notSent.push(`${result.name} (${result.error})`)
            else if (!result.link) backupSkipped.push(result.name)
            if (result.link) downloadLinks.push(result.link)
            if (result.attachment) pdfAttachments.push(result.attachment)
            if (result.taxIdsUnread) taxNumbersUnread.push(result.name)
          }
          if (!recipientEmail) {
            emailProblem = 'no email address on your account'
            return
          }
          if (pdfAttachments.length === 0) return
          // Rulebook 1.134.0 (row 10, the iPhone's way): ONE email per pay run, oldest run first, each naming only its
          // own run and carrying only its own PDFs (review of #368: only runs whose sheets were actually exported).
          const groups = timesheetExportRunGroups(
            rows.map((row) => ({ startDayKey: dayKey(row.sheet.period.start, timeZone), endDayKey: dayKey(row.sheet.period.end, timeZone) }))
          )
          for (const group of groups) {
            // Rulebook 1.142.0 (P235): a run whose PDFs could not be built sends no email.
            const runBuilt = group.indexes.map((index) => built[index])
            const email = timesheetExportEmailData({
              run: group,
              files: runBuilt.map((result) => (result.attachment ? { fileName: result.attachment.fileName, downloadUrl: result.link?.url, byteLength: result.byteLength } : null)),
              limits: EXPORT_EMAIL_ATTACH_LIMITS,
            })
            if (!email) continue
            if (email.delivery === 'tooLarge') {
              emailRuns.push({ run: email.weekTitle, sent: false, count: email.timesheetCount, reason: TIMESHEET_EXPORT_TOO_LARGE_REASON })
              continue
            }
            const body = JSON.stringify({
              organizationId: organization.id,
              recipientEmail,
              recipientName: personSignatureName(user),
              organizationName: organization.name || 'Organisation',
              weekTitle: email.weekTitle,
              paymentRunStamp: email.paymentRunStamp,
              timesheetCount: email.timesheetCount,
              attachmentNames: email.attachmentNames,
              downloadLinks: email.downloadLinks,
              // Over the limit the email has the download links only, as on the iPhone.
              pdfAttachments: email.delivery === 'attach' ? email.fileIndexes.map((index) => runBuilt[index].attachment) : [],
            })
            try {
              // Review of #576: a 429 (too many requests) is waited out once — the sheets are already exported.
              const response = await sendExportEmailWithRetry(async () =>
                fetch('/api/timesheets/export-email', { method: 'POST', headers: await jsonAuthHeaders(), body })
              )
              if (response.ok) {
                emailRuns.push({ run: email.weekTitle, sent: true, count: email.timesheetCount })
              } else {
                const payload = (await response.json().catch(() => ({}))) as { error?: string }
                emailRuns.push({ run: email.weekTitle, sent: false, count: email.timesheetCount, reason: payload.error || 'email delivery failed' })
              }
            } catch (error) {
              emailRuns.push({ run: email.weekTitle, sent: false, count: email.timesheetCount, reason: reasonOf(error) })
            }
          }
        },
      })
      if (run.stopped?.reason === 'gate') {
        setExportMessage(EXPORT_STOPPED_MESSAGE)
        return
      }
      setExportMessage(summaryNow(run, Boolean(run.delivery)))
      if (run.delivery) {
        // Review of #363: the result is kept per organisation (survives navigation and a reload) and Export stays off
        // until this delivery finishes; the browser asks before the tab is closed while it is sending.
        const deliveries = useExportDeliveryStore.getState()
        const orgId = organization.id
        const shared = deliveries.start(orgId, runKey, summaryNow(run, true))
        // The shared notice says how it goes from here; this tab's own line would stay on "Sending…".
        if (shared) setExportMessage(null)
        void run.delivery
          .then(() => {
            // Another tab owned the shared notice when this run started: its result is shown in this tab only.
            if (!shared) setExportMessage(summaryNow(run, false))
            const failed = notSent.length > 0 || Boolean(emptyProblemOf()) || emailRuns.some((emailRun) => !emailRun.sent)
            useExportDeliveryStore.getState().finish(orgId, runKey, failed ? 'failed' : 'done', summaryNow(run, false))
          })
          .catch((error: unknown) => {
            const failure = `${run.stamped.length} exported. Something went wrong while sending (${reasonOf(error)}). ${EXPORT_RECOVER_HINT}`
            if (!shared) setExportMessage(failure)
            useExportDeliveryStore.getState().finish(orgId, runKey, 'failed', failure)
          })
      }
      if (run.stamped.length > 0) router.replace(timesheetsTeamHref({ tab: 'exported' }))
    } catch (error) {
      // After anything was stamped the summary above is the answer; only a failure before any stamp is "Export failed".
      if (stampedCount > 0) {
        setExportMessage(`${stampedCount} exported. Something went wrong afterwards (${reasonOf(error)}). ${EXPORT_RECOVER_HINT}`)
        router.replace(timesheetsTeamHref({ tab: 'exported' }))
      } else {
        setExportMessage(plainErrorMessage(error, 'Export failed.'))
      }
    } finally {
      setExporting(false)
    }
  }

  // The list of people is still being read for the first time: nobody can be missing from the list yet.
  const peopleStillRead = rosterReading && rosterServerOrgId !== organization?.id
  if ((loading && users.length === 0) || ((recordsLoading || peopleStillRead) && visible.length === 0)) return <LoadingSpinner />

  if (loadError) {
    return (
      <Card>
        <EmptyState
          tile={<IconTile tone="red" size="lg"><WarnIcon /></IconTile>}
          title="Timesheets did not load"
          description={loadError}
        >
          <PuButton size="sm" onClick={() => void reload()}>
            Try again
          </PuButton>
        </EmptyState>
      </Card>
    )
  }

  const emptyTitle =
    teamTab === 'exported'
      ? 'No exported timesheets'
      : teamTab === 'signed'
        ? 'No signed-off timesheets'
        : 'No timesheets awaiting sign-off'
  const emptyDescription =
    teamTab === 'exported'
      ? 'Exported timesheets stay here for years. Open a row to edit agreed days, price work or expenses; those changes feed the weekly report.'
      : teamTab === 'signed'
        ? `Counter-signed and ready. Email and export sends timesheet PDFs to your email for filing. ${SIGNED_OFF_EDIT_NOTE}`
        : 'People appear here only after they have signed their own timesheet. Unsigned booked hours stay on My Timesheets until they sign.'

  if (teamTab === 'exported') {
    return (
      <>
      {deliveryNotice ? (
        <Note tone={deliveryEntry?.status === 'done' ? 'info' : deliveryEntry?.status === 'failed' || !deliveryPending ? 'amber' : 'info'} role="status">
          {deliveryNotice}{' '}
          {!deliveryPending && organization?.id ? (
            <button type="button" className="pu-link" onClick={() => dismissDelivery(organization.id)}>
              Dismiss
            </button>
          ) : null}
        </Note>
      ) : null}
      {exportMessage && exportMessage !== deliveryNotice ? <Note tone="info" role="status">{exportMessage}</Note> : null}
      {/* Re-check of #386: a failed roster read means deleted people's sheets cannot be told apart, so they are left out —
          say so instead of silence (admins, who are the only ones shown them). */}
      {organization?.id && hasAdminAccess(user) && !rosterReading && rosterError && rosterServerOrgId !== organization.id ? (
        <Note tone="amber" role="status">
          {EXPORTED_FORMER_PEOPLE_UNCHECKED_NOTE}
          <button type="button" className="pu-link" onClick={() => void reloadRoster(organization.id, { force: true })}>
            try again
          </button>
          .
        </Note>
      ) : null}
      <ExportedTimesheetsList
        rows={exportedRows}
        invoicing={invoicing}
        timeZone={timeZone}
        search={exportedSearch}
        sort={exportedSort}
        runKey={exportedRunKey}
        onSearch={setExportedSearch}
        onSort={setExportedSort}
        onRunKey={setExportedRunKey}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        lineManagerLabelOf={lineManagerLabelOf}
        summaryFor={summaryFor}
        users={users}
        viewer={user}
        onDownload={(row, period) => void downloadExportedPdf(row, period)}
        payStatusOf={payStatusFor}
        onOpen={(row, period) =>
          router.push(
            timesheetsTeamHref({
              tab: 'exported',
              user: row.user.id,
              period: periodStartKey(period.start, timeZone),
              periodEnd: dayKey(period.end, timeZone),
            })
          )
        }
      />
      </>
    )
  }

  if (visible.length === 0) {
    return (
      <Card>
        <EmptyState
          tile={<IconTile tone={teamTab === 'signed' ? 'green' : 'amber'} size="lg"><ClockIcon /></IconTile>}
          title={emptyTitle}
          description={emptyDescription}
        >
        </EmptyState>
      </Card>
    )
  }

  return (
    <>
      <Card>
      <MemberTable viewer={user} payRun>
        {visible.map((row) => {
          const { member, draft, period } = row
          const summary = summaryFor(member, draft, period.start, period.end)
          return (
            <MemberRow
              key={row.key}
              payRunLine={formatPaymentPeriodLine(period.start, period.end, timeZone)}
              member={member}
              users={users}
              viewer={user}
              lineManagerLabelOf={lineManagerLabelOf}
              pill={teamTab === 'signed' ? 'Signed off' : 'Pending'}
              pillHue={teamTab === 'signed' ? 'green' : 'warn'}
              revisionLabel={timesheetRevisionLabel(draft?.revision ?? 0)}
              summary={summary}
              payStatus={rowPayStatus(row)}
              onClick={() =>
                router.push(
                  timesheetsTeamHref({
                    tab: teamTab,
                    user: member.id,
                    period: periodStartKey(period.start, timeZone),
                    periodEnd: dayKey(period.end, timeZone),
                  })
                )
              }
            />
          )
        })}
      </MemberTable>
      </Card>
      {teamTab === 'signed' ? (
        <Card>
        <div className="pu-card-b">
          <Note tone="green">{SIGNED_OFF_EDIT_NOTE}</Note>
          {user && canViewSensitiveProfile({ viewerRole: staffAccountRole(user), viewerUserId: user.id, subjectUserId: '' }) ? (
            <label className="pu-form-label" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={exportTaxIds} onChange={(e) => setExportTaxIds(e.target.checked)} />
              {SENSITIVE_EXPORT_OPTION_LABEL}
            </label>
          ) : null}
          <PayInputsBanner inputs={payInputs} />
          <PuButton variant="primary" block disabled={exporting || deliveryPending || !payInputs.ready || exportPayWait.wait} onClick={() => void exportSigned()}>
            {exporting
              ? 'Exporting timesheets…'
              : deliveryPending
                ? 'Sending the last export…'
                : exportPayWait.wait
                  ? TIMESHEET_EXPORT_PAY_LOADING_MESSAGE
                  : `Email and export ${visible.length} timesheet${visible.length === 1 ? '' : 's'}`}
          </PuButton>
          {ownSheetNotice ? <Note tone="amber">{ownSheetNotice}</Note> : null}
          {exportMessage ?? (deliveryEntry?.status === 'failed' ? deliveryNotice : null) ? <span className="pu-sub">{exportMessage ?? deliveryNotice}</span> : null}
        </div>
        </Card>
      ) : null}
    </>
  )
}

/** Table shell for User Timesheets rows: the Line manager column only when the rows show it (admins). */
function MemberTable({
  viewer,
  exported,
  payRun,
  revisionsInView = true,
  children,
}: {
  viewer: User | null
  exported?: boolean
  payRun?: boolean
  /** Exported: whether any row in view has a REV chip. When none does, the empty Rev column's header is for screen
   *  readers only, so the column takes no width and the list still fits at 1280px (owner, 24 Nov). */
  revisionsInView?: boolean
  children: ReactNode
}) {
  const columns: DataColumn[] = [
    { key: 'person', label: 'Person' },
    // 17 Nov follow-up: Awaiting / Signed off list several pay runs; each row shows its own.
    ...(payRun && !exported ? [{ key: 'run', label: 'Pay run' }] : []),
    ...(exported
      ? [
          { key: 'run', label: 'Pay run' },
          { key: 'exported', label: 'Exported' },
        ]
      : []),
    { key: 'hrs', label: 'Hrs', align: 'right' as const },
    { key: 'ot', label: 'OT', align: 'right' as const },
    { key: 'pw', label: 'PW', align: 'right' as const },
    { key: 'exp', label: 'Exp', align: 'right' as const },
    { key: 'role', label: 'Role' },
    ...(hasAdminAccess(viewer) ? [{ key: 'lm', label: 'Line manager' }] : []),
    // 7 Dec (owner): on Exported the status chip, the REV chip and the PDF link are three fixed-width columns, so every
    // row lines up (a sheet with no revision leaves its REV cell blank).
    ...(exported
      ? [
          { key: 'status', label: 'Status', className: 'pu-x-col-status' },
          { key: 'rev', label: 'Rev', className: 'pu-x-col-rev', srOnly: !revisionsInView },
          { key: 'pdf', label: 'PDF', className: 'pu-x-col-pdf' },
        ]
      : [{ key: 'status', label: 'Status' }]),
  ]
  return <DataTable columns={columns}>{children}</DataTable>
}

function MemberRow({
  member,
  viewer,
  pill,
  pillHue,
  summary,
  periodLine,
  exportedAt,
  timeZone,
  onClick,
  onDownload,
  revisionLabel = '',
  payStatus = 'ready',
  payRunLine,
  unresolved = false,
  versionsToggle,
  lineManagerLabelOf,
}: {
  /** 24 Nov (owner): the exported row's "Versions · N" toggle, shown under the name. */
  versionsToggle?: ReactNode
  /** Review of #451: the line-manager label, built once per roster by the parent (admins only). */
  lineManagerLabelOf?: (member: User) => string
  /** 17 Nov follow-up: the row's own pay run (Awaiting / Signed off). */
  payRunLine?: string
  /** 17 Nov follow-up: an exported sheet whose person is nobody in the organisation — no profile to open. */
  unresolved?: boolean
  member: User
  users: User[]
  viewer: User | null
  pill: string
  pillHue: 'warn' | 'green' | 'lib'
  summary: { hours: number; overtimeHours: number; priceWork: number; expenses: number }
  periodLine?: string
  exportedAt?: Date | null
  timeZone?: string
  onClick: () => void
  onDownload?: () => void
  /** Rulebook 1.55.0: "REV N" beside the status of a revision. */
  revisionLabel?: string
  /** Review #342 items 1, 5 and 7: this person's pay — not `ready`: no figures; `failed`: a red chip too. */
  payStatus?: PayProfilesStatus
}) {
  const currency = useOrganizationCurrency()
  const payUnknown = payStatus !== 'ready'
  const role = unresolved ? '—' : member.permissions?.operativeMode ? 'Operative' : hasAdminAccess(member) ? 'Admin' : 'Manager'
  // 24 Nov: the rulebook's `lineManagerSummary` over every users document of the organisation (the unfolded roster),
  // so an id stored under a same-email document, a former invite id or another letter case is named. Display only.
  // The labels are built once in the parent (`lineManagerLabelOf`, review of #451).
  const lineManager = (() => {
    if (!hasAdminAccess(viewer)) return null
    if (unresolved) return '—'
    return lineManagerLabelOf ? lineManagerLabelOf(member) : '—'
  })()
  const name = personSignatureName(member)
  const exportedColumns = periodLine !== undefined
  const downloadButton = onDownload ? (
    <button
      type="button"
      className="pu-x-pdf"
      aria-label={`Download PDF of ${[personSignatureName(member), periodLine, revisionLabel].filter(Boolean).join(', ')}`}
      title="Download PDF"
      onClick={(event) => {
        event.stopPropagation()
        onDownload()
      }}
    >
      <ArrowDownTrayIcon width={14} height={14} aria-hidden="true" />
      PDF
    </button>
  ) : null
  return (
    <tr className={unresolved ? undefined : 'click'} onClick={unresolved ? undefined : onClick}>
      <td>
        <span className="pu-who">
          <IconTile tone={unresolved ? 'amber' : role === 'Operative' ? 'green' : role === 'Admin' ? 'purple' : 'blue'} size="sm" round>
            {unresolved ? '?' : initials(name)}
          </IconTile>
          <span>
            {unresolved ? (
              <>
                <b>{name}</b> <Chip tone="amber">{isFormerTimesheetPerson(member) ? FORMER_PERSON_CHIP : UNKNOWN_TIMESHEET_PERSON_CHIP}</Chip>
              </>
            ) : (
              <button
                type="button"
                className="pu-rowbtn"
                onClick={(event) => {
                  event.stopPropagation()
                  onClick()
                }}
              >
                <b>{name}</b>
              </button>
            )}
            {versionsToggle}
          </span>
        </span>
      </td>
      {payRunLine !== undefined && !exportedColumns ? (
        <td style={{ color: 'var(--pu-blue)', fontWeight: 600, whiteSpace: 'nowrap' }}>{payRunLine}</td>
      ) : null}
      {exportedColumns ? (
        <>
          <td className="pu-x-run">{periodLine}</td>
          <td className="pu-x-nowrap">{exportedAt && timeZone ? formatExportedStamp(exportedAt, timeZone) : ''}</td>
        </>
      ) : null}
      <td className="num">{payUnknown ? '—' : timesheetListHoursText(summary.hours)}</td>
      <td className="num">{payUnknown ? '—' : timesheetListHoursText(summary.overtimeHours)}</td>
      <td className="num">{payUnknown ? '—' : formatMoney(summary.priceWork, currency)}</td>
      <td className="num">{payUnknown ? '—' : formatMoney(summary.expenses, currency)}</td>
      <td>{role}</td>
      {lineManager != null ? <td>{lineManager}</td> : null}
      {exportedColumns ? (
        <>
          <td className="pu-x-col-status">
            <span className="pu-x-status">
              <Chip tone={pillHue === 'warn' ? 'amber' : pillHue === 'green' ? 'green' : 'slate'}>{pill}</Chip>
              {payStatus === 'failed' ? <Chip tone="red">{PAY_DETAILS_NOT_LOADED_LABEL}</Chip> : null}
            </span>
          </td>
          <td className="pu-x-col-rev">{revisionLabel ? <span className="pu-x-status"><Chip tone="slate">{revisionLabel}</Chip></span> : null}</td>
          <td className="pu-x-col-pdf">{downloadButton}</td>
        </>
      ) : (
        <td>
          <span>
            <Chip tone={pillHue === 'warn' ? 'amber' : pillHue === 'green' ? 'green' : 'slate'}>{pill}</Chip>
            {revisionLabel ? (
              <span style={{ marginLeft: 8 }}>
                <Chip tone="slate">{revisionLabel}</Chip>
              </span>
            ) : null}
            {payStatus === 'failed' ? (
              <span style={{ marginLeft: 8 }}>
                <Chip tone="red">{PAY_DETAILS_NOT_LOADED_LABEL}</Chip>
              </span>
            ) : null}
            {downloadButton}
          </span>
        </td>
      )}
    </tr>
  )
}

function exportedRowPeriod(
  row: ExportedTimesheetHistoryRow,
  invoicing: OrgInvoicingSettings,
  timeZone: string
): { start: Date; end: Date } {
  const live = computeInvoicingPeriod(row.weekStart, invoicing, timeZone)
  const resolved = resolveTimesheetPeriod({
    storedStartDayKey: dayKey(row.weekStart, timeZone),
    storedEndDayKey: row.endDayKey,
    currentPeriod: { startDayKey: dayKey(live.start, timeZone), endDayKey: dayKey(live.end, timeZone) },
  })
  return {
    start: dateFromDayKey(resolved.startDayKey, timeZone),
    end: dateFromDayKey(resolved.endDayKey, timeZone),
  }
}

function ExportedTimesheetsList({
  rows,
  invoicing,
  timeZone,
  search,
  sort,
  runKey,
  onSearch,
  onSort,
  onRunKey,
  emptyTitle,
  emptyDescription,
  summaryFor,
  users,
  viewer,
  onOpen,
  onDownload,
  payStatusOf,
  lineManagerLabelOf,
}: {
  /** Review of #451: the line-manager label, built once per roster by the parent. */
  lineManagerLabelOf?: (member: User) => string
  rows: ExportedTimesheetHistoryRow[]
  invoicing: OrgInvoicingSettings
  timeZone: string
  search: string
  sort: 'firstName' | 'lastName' | 'dateNewest' | 'dateOldest'
  runKey: string
  onSearch: (value: string) => void
  onSort: (value: 'firstName' | 'lastName' | 'dateNewest' | 'dateOldest') => void
  onRunKey: (value: string) => void
  emptyTitle: string
  emptyDescription: string
  summaryFor: (member: User, draft: TimesheetDraft | undefined, start: Date, end: Date) => {
    hours: number
    overtimeHours: number
    priceWork: number
    expenses: number
  }
  users: User[]
  viewer: User | null
  onOpen: (row: ExportedTimesheetHistoryRow, period: { start: Date; end: Date }) => void
  /** Rebuild and download the PDF of an exported sheet from its stored snapshot (rulebook 1.43.0, review r318). */
  onDownload?: (row: ExportedTimesheetHistoryRow, period: { start: Date; end: Date }) => void
  /** Re-review #342 item 1: a person whose pay is not known shows no figures (Download PDF refuses too). */
  payStatusOf?: (member: User) => PayProfilesStatus
}) {
  const currency = useOrganizationCurrency()
  // 24 Nov (owner): each row's "Versions of this pay run" list starts collapsed; opened rows are kept for the session.
  const [openVersionRows, setOpenVersionRows] = useState<ReadonlySet<string>>(() => expandedVersionRowsForSession())
  const observed = rows.map((row) => exportedRowPeriod(row, invoicing, timeZone))
  // Owner item 6 (17 Nov follow-up): the picker starts at the organisation's creation day (else the earliest exported
  // sheet); every run with an exported sheet is still listed.
  // The stored `createdAt` of the live organisation document (the session copy reads a missing one as "now").
  const createdAt = organizationCreatedAt(useOrganizationDocument().data)
  const fromDayKey = payRunListStartDayKey({
    createdAt,
    storedDayKeys: observed.map((period) => dayKey(period.start, timeZone)),
    timeZone,
  })
  const runs = listSelectablePayPeriods(invoicing, new Date(), 120, timeZone, observed, fromDayKey)
  const needle = search.trim().toLowerCase()
  const filtered = rows
    .map((row) => ({ row, period: exportedRowPeriod(row, invoicing, timeZone) }))
    .filter(({ row, period }) => {
      if (runKey !== 'all') {
        const key = `${periodStartKey(period.start, timeZone)}|${dayKey(period.end, timeZone)}`
        if (key !== runKey) return false
      }
      if (!needle) return true
      const name = `${row.user.firstName} ${row.user.surname} ${row.user.email}`.toLowerCase()
      const periodLine = formatPaymentPeriodLine(period.start, period.end, timeZone).toLowerCase()
      // 24 Nov: the row shows the short form ("16–30 Nov 2026"); either form finds it.
      const shortLine = formatCompactPayRun(period.start, period.end, timeZone).toLowerCase()
      return name.includes(needle) || periodLine.includes(needle) || shortLine.includes(needle)
    })
    .sort((left, right) => {
      if (sort === 'firstName') return left.row.user.firstName.localeCompare(right.row.user.firstName)
      if (sort === 'lastName') return left.row.user.surname.localeCompare(right.row.user.surname)
      const leftAt = left.row.draft.exportedAt?.getTime() || 0
      const rightAt = right.row.draft.exportedAt?.getTime() || 0
      return sort === 'dateOldest' ? leftAt - rightAt : rightAt - leftAt
    })

  return (
    <Card>
      <div className="pu-toolbar" style={{ alignItems: 'flex-end' }}>
        <div className="pu-toolbar-group">
          <label className="pu-form-label" htmlFor="exported-search">
            Search
          </label>
          <span className="pu-field">
            <MagnifyingGlassIcon width={16} height={16} aria-hidden="true" />
            <input
              id="exported-search"
              type="search"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder="Name or payment run"
            />
          </span>
        </div>
        <div className="pu-toolbar-group">
          <p className="pu-form-label">Filter</p>
          <SegmentedTabs
            ariaLabel="Sort exported timesheets"
            items={[
              { id: 'firstName', label: 'First name' },
              { id: 'lastName', label: 'Last name' },
              { id: 'dateNewest', label: 'Date newest' },
              { id: 'dateOldest', label: 'Date oldest' },
            ]}
            value={sort}
            onChange={onSort}
          />
        </div>
        <div className="pu-toolbar-group">
          <label htmlFor="exported-run" className="pu-form-label">
            Payment run
          </label>
          <select id="exported-run" value={runKey} onChange={(event) => onRunKey(event.target.value)} className="pu-sel">
            <option value="all">All payment runs</option>
            {runs.map((period) => {
              const key = `${periodStartKey(period.start, timeZone)}|${dayKey(period.end, timeZone)}`
              return (
                <option key={key} value={key}>
                  {formatPaymentPeriodLine(period.start, period.end, timeZone)}
                </option>
              )
            })}
          </select>
        </div>
      </div>
      {filtered.length === 0 ? (
        <EmptyState
          tile={<IconTile tone="slate" size="lg"><ClockIcon /></IconTile>}
          title={rows.length === 0 ? emptyTitle : 'No matching exported timesheets'}
          description={rows.length === 0 ? emptyDescription : 'Try another name, sort, or payment run.'}
        />
      ) : (
        <div className="pu-x-list">
        <MemberTable
          viewer={viewer}
          exported
          revisionsInView={filtered.some(({ row }) => timesheetRevisionLabel(row.draft.revision ?? 0) !== '')}
        >
          {filtered.map(({ row, period }) => {
            const summary = summaryFor(row.user, row.draft, period.start, period.end)
            const earlier = row.earlierVersions ?? []
            const listId = `exported-versions-${row.id}`
            const versionsOpen = openVersionRows.has(row.id)
            const versionsToggle =
              earlier.length > 0 ? (
                <button
                  type="button"
                  className="pu-x-versions"
                  aria-expanded={versionsOpen}
                  aria-controls={listId}
                  onClick={(event) => {
                    event.stopPropagation()
                    setOpenVersionRows((current) => toggleVersionRow(current, row.id))
                  }}
                >
                  Versions · {earlier.length + 1}
                  <ChevronRightIcon width={12} height={12} aria-hidden="true" data-open={versionsOpen ? 'true' : undefined} />
                </button>
              ) : null
            const main = (
              <MemberRow
                key={row.id}
                member={row.user}
                users={users}
                viewer={viewer}
                lineManagerLabelOf={lineManagerLabelOf}
                pill="Exported"
                pillHue="lib"
                summary={summary}
                periodLine={formatCompactPayRun(period.start, period.end, timeZone)}
                exportedAt={row.draft.exportedAt}
                versionsToggle={versionsToggle}
                timeZone={timeZone}
                onClick={() => onOpen(row, period)}
                onDownload={onDownload ? () => onDownload(row, period) : undefined}
                revisionLabel={timesheetRevisionLabel(row.draft.revision ?? 0)}
                payStatus={sheetPayStatus(row.draft, payStatusOf ? payStatusOf(row.user) : 'ready')}
                unresolved={isUnresolvedTimesheetPerson(row.user)}
              />
            )
            if (earlier.length === 0) return main
            // Rulebook 1.55.0 §8, owner item 23 (23 Nov): every exported version of this pay run, oldest first — Original,
            // REV 1, REV 2 — each with its invoice number, signed date, total and the difference from the version before,
            // and its own Download PDF (drawn from that version's stored signed copy, never re-priced).
            const versions = exportedVersionRows({
              versions: [
                ...earlier.map((version) => ({
                  documentId: version.documentId,
                  revision: version.revision,
                  data: draftToFirestoreMap(version.draft),
                })),
                { documentId: row.documentId ?? '', revision: row.draft.revision ?? 0, data: draftToFirestoreMap(row.draft) },
              ],
              shownDocumentId: row.documentId ?? '',
              currency,
            })
            // 1.193.0 (Android, 26 Dec): these totals come from each version's own signed copy, so they wait for nobody's
            // pay; somebody who left has none to wait for. Only a day that is on no calendar leaves them out.
            const totalsKnown = [row.draft, ...earlier.map((version) => version.draft)].every((draft) => !draft.datesUnread)
            const downloadVersion = (documentId: string, revision: number) => {
              if (!onDownload) return
              if (documentId === (row.documentId ?? '') && revision === (row.draft.revision ?? 0)) return onDownload(row, period)
              const version = earlier.find((entry) => entry.documentId === documentId && entry.revision === revision)
              if (version) onDownload({ ...row, draft: version.draft, documentId: version.documentId, earlierVersions: [] }, period)
            }
            return (
              <Fragment key={row.id}>
                {main}
                <tr id={listId} hidden={!versionsOpen} className="pu-x-versions-row">
                  {/* 24 Nov: the cell spans the whole row (`.pu-sub` is display: block, which dropped the colSpan). */}
                  <td colSpan={12}>
                    <div className="pu-sub">
                    <h3 id={`${listId}-title`} style={{ margin: '0 0 6px', fontWeight: 600, fontSize: 'inherit' }}>
                      Versions of this pay run · {versions.length}
                    </h3>
                    <ul aria-labelledby={`${listId}-title`} style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
                      {versions.map((version) => (
                        <li
                          key={`${version.documentId}|${version.revision}`}
                          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
                        >
                          <Chip tone={version.latest ? 'green' : 'slate'}>{version.label}</Chip>
                          {version.latest ? <span>Latest</span> : null}
                          {version.invoiceNumber ? <span>{version.invoiceNumber}</span> : null}
                          {version.signedAtMs != null ? (
                            <span>Signed {formatExportedStamp(new Date(version.signedAtMs), timeZone)}</span>
                          ) : null}
                          <b>{totalsKnown ? version.totalText : '—'}</b>
                          {totalsKnown && version.differenceText ? <span>{version.differenceText}</span> : null}
                          {onDownload ? (
                            <button
                              type="button"
                              className="pu-x-pdf"
                              aria-label={`Download PDF of ${personSignatureName(row.user)}, ${formatCompactPayRun(period.start, period.end, timeZone)}, ${version.label}`}
                              title="Download PDF"
                              onClick={() => downloadVersion(version.documentId, version.revision)}
                            >
                              <ArrowDownTrayIcon width={14} height={14} aria-hidden="true" />
                              PDF
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    </div>
                  </td>
                </tr>
              </Fragment>
            )
          })}
        </MemberTable>
        </div>
      )}
    </Card>
  )
}
