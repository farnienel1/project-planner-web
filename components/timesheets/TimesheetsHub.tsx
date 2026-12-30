/**
 * iOS parity source: Views/InvoicingView.swift (hub + MyTimesheetsHubView + OperativeTimesheetsView)
 * Spec: docs/ios-parity/sections/17-timesheets.md
 */
'use client'

import { bookingCoverageIsArchive } from '@/lib/firebase/orgCollectionMerge'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { CalendarDaysIcon, ClockIcon, UserGroupIcon } from '@heroicons/react/24/solid'
import { useAuthStore } from '@/lib/stores/authStore'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import {
  canAccessOperativeTimesheets,
  canAccessTimesheetsSurface,
  hasAdminAccess,
  isOperativeMode,
  shouldShowTimesheetsDisabledMessage,
  userTimesheetSubjectIds,
  exportedTimesheetSubjectIds,
} from '@/lib/permissions'
import type { OrgInvoicingSettings } from '@/lib/settings/organizationSettings'
import {
  currentPaymentRunCopy,
  formatPaymentPeriodLine,
  listSelectablePayPeriods,
  organizationCreatedAt,
  payRunHoldingDay,
  payRunOfFirstDay,
  periodStartKey,
} from '@/lib/timesheets/paymentRunCopy'
import { retryOrganizationDocument, useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { useLiveTimesheetList } from '@/components/timesheets/useLiveTimesheetList'
import { useStoredSheetOfLink } from '@/components/timesheets/useStoredSheetOfFirstDay'
import { failedWhenSlow, useSlowKey } from '@/components/timesheets/useSlowKey'
import { useSameWhileEqual, useTimesheetOrgSettings } from '@/components/timesheets/useTimesheetOrgSettings'
import { TimesheetsScreen, type TeamTimesheetTab } from '@/components/timesheets/TimesheetsScreen'
import { TimesheetPeriodPage } from '@/components/timesheets/TimesheetPeriodPage'
import { TimesheetScreenBoundary } from '@/components/timesheets/TimesheetScreenBoundary'
import { dateFromDayKey, dayKey } from '@/lib/ios-parity/londonTime'
import { isPlainCalendarDay } from '@/lib/canonical/dayKeys'
import { ownTimesheetPerPeriod, payRunListStartDayKey, resolveTimesheetPeriod, timesheetPeriodFromInvoicing, type PayrollTimePolicyState } from '@/lib/canonical'
import { organizationTimeZone, TIMESHEET_LOOKBACK_PERIODS, timesheetsLandingIsAdmin } from '@/lib/canonical'
import {
  loadExportedTimesheetHistory,
  loadTimesheetDraftsForStarts,
  loadTimesheetQueueSheets,
  type TimesheetQueueStoredSheet,
  listPersonTimesheetStates,
  timesheetLookupPrivatePay,
  timesheetSourceDocumentId,
} from '@/lib/timesheets/timesheetStorage'
import { timesheetLookupPlan } from '@/lib/timesheets/personTimesheetDocs'
import { onPlatformConfigChange } from '@/lib/access/securitySwitches'
import { emptyTimesheetDraft, type TimesheetDraft } from '@/lib/timesheets/timesheetDraft'
import {
  awaitingManagerSignOff,
  isTimesheetFullyApproved,
} from '@/lib/timesheets/timesheetApprovalPolicy'
import { retryOwnPayRead, useOwnPayUser } from '@/lib/pay/useOwnPayUser'
import { withOwnPay } from '@/lib/pay/ownPayRecord'
import { retryPayProfiles, usePayProfilesStatus, usePayStatusOf } from '@/lib/pay/usePayProfilesStatus'
import type { PayProfilesStatus } from '@/lib/pay/payProfileOverlay'
import { OWN_PAY_FAILED_MESSAGE, OWN_PAY_LOADING_MESSAGE, PayStatusNotice } from '@/components/pay/PayStatusNotice'
import { canAccessMyTimesheetsWithPolicy, timesheetDayKeysForPeriod } from '@/lib/timesheets/timesheetPayrollPolicy'
import { exportedTimesheetRosterGroups, timesheetRosterGroups } from '@/lib/timesheets/timesheetWeekUtils'
import {
  TIMESHEETS_HUB_PATH,
  legacyTimesheetRedirect,
  timesheetSurfaceFromPath,
  timesheetNestedParentHref,
  timesheetsMineHref,
  timesheetsTeamHref,
} from '@/lib/timesheets/timesheetRoutes'
import {
  emptyDayRateHistory,
  rateHistoryPlanKey,
  watchWholeDayRateHistory,
  type OperativeDayRateHistoryCollection,
} from '@/lib/timesheets/dayRateHistoryStorage'
import {
  TIMESHEET_HISTORY_LOAD_FAILED_MESSAGE,
  payProfilesInputLoad,
  timesheetInputsStatus,
  withBookingsGate,
  type TimesheetInputLoad,
  type TimesheetInputsState,
} from '@/lib/timesheets/timesheetInputs'
import type { User } from '@/types'
import { LoadingSpinner } from '@/components/dashboard/PageShell'
import { employmentTypeChangeUnread, OVERTIME_HUB_LABEL, overtimeHubAccess } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import { OVERTIME_PATH } from '@/components/overtime/OvertimeScreen'
import { BookingsChangedWarning } from '@/components/timesheets/BookingsChangedWarning'
import { mineChangedKey, mineChangedShown, useMineChangedStore } from '@/lib/timesheets/mineChangedStore'
import { useSnapshotAutoRepair } from '@/lib/timesheets/useSnapshotAutoRepair'
import type { RepairSheet } from '@/lib/timesheets/snapshotAutoRepair'
import { revisionDueOf as revisionDueFor } from '@/lib/timesheets/mineChanged'
import {
  RECENT_PAY_RUN_COUNT,
  TIMESHEETS_LOAD_FAILED_MESSAGE,
  payRunKey,
  payRunsStartDayKey,
  recentPayRuns,
  timesheetMemberIds,
  userTimesheetQueueRows,
  type PayRun,
} from '@/lib/timesheets/timesheetQueue'
import { bookingCoverageCoversDay, periodBookingChanges, type BookingChangeCatalogue } from '@/lib/timesheets/timesheetBookingChanges'
import {
  SIGNED_TIMESHEET_CHANGED_STATUS,
  TIMESHEET_REVISION_DUE_MESSAGE,
  TIMESHEET_REVISION_DUE_STATUS,
  timesheetRevisionLabel,
} from '@/lib/canonical'
import {
  ActionCard,
  Card,
  Chip,
  DataTable,
  EmptyState,
  IconTile,
  Note,
  PageBand,
  PageShell,
  SegmentedTabs,
  StatRow,
} from '@/components/ui/page'

/** Review #325 item 7: how many pay runs (the current one included) the hub checks for changed signed sheets. */
const HUB_CHANGE_SCAN_RUNS = RECENT_PAY_RUN_COUNT

const PAYE_DISABLED_BODY =
  'My Timesheets is for self-employed pay. PAYE accounts keep the current pay run until it is paid, then schedule hours no longer fill the next timesheet. Switch the person back to self-employed if they need timesheets again.'

const TEAM_TABS: Array<{ id: TeamTimesheetTab; label: string; help: string }> = [
  {
    id: 'awaiting',
    label: 'Awaiting sign-off',
    help: 'Operative signed — yellow pending clock until you counter-sign.',
  },
  {
    id: 'signed',
    label: 'Signed off',
    help: 'Counter-signed and ready. Email and export sends timesheets to your email for filing.',
  },
  {
    id: 'exported',
    label: 'Exported',
    help: 'Exported timesheets stay here for years and remain openable.',
  },
]

export function TimesheetsHub() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const pathSurface = timesheetSurfaceFromPath(pathname)
  const surface = pathSurface === 'hub' ? null : pathSurface
  const periodParam = searchParams.get('period')
  const periodEndParam = searchParams.get('periodEnd')
  const userParam = searchParams.get('user')
  // Rulebook 1.79.0: a Payrun Snapshot cell names the stored sheet it reports.
  const docParam = searchParams.get('doc')
  const tabParam = (searchParams.get('tab') as TeamTimesheetTab | null) || 'awaiting'
  const { user, organization } = useAuthStore()
  const { bookings, loadBookings, coverage: bookingCoverage, error: bookingsError } = useBookingStore()
  const {
    managerSiteBookings,
    loadManagerSiteBookings,
    coverage: managerCoverage,
    error: managerBookingsError,
  } = useManagerScheduleStore()
  const { operatives, loadOperatives } = useOperativeStore()
  const { users, loadUsers, loading: usersLoading, rosterServerOrgId } = useOrgUserStore()
  const { projects, smallWorks, loadProjects, loadSmallWorks } = useProjectStore()
  // Pay inputs: never price from the defaults or an empty history after a failed or unfinished load.
  const [inputsAttempt, setInputsAttempt] = useState(0)
  // Rulebook §1 (`LIVE_COLLECTIONS`): working hours, payment runs and pay rates are live on every timesheet page, so a
  // change made while a page is open is in the figures shown, signed and exported.
  const {
    load: detailsLoad,
    invoicing,
    payrollPolicy,
    payrollPolicyPrior,
    payrollPolicyEffectiveFrom,
    payrollPolicyState,
    scheduleOptions,
    timeZone,
  } = useTimesheetOrgSettings(inputsAttempt)
  const [history, setHistory] = useState<OperativeDayRateHistoryCollection>(emptyDayRateHistory())
  const [historyAnswer, setHistoryAnswer] = useState<TimesheetInputLoad>('loading')

  // Pay strip: the signed-in person's employment type comes from their pay profile while `privatePay` is on
  // (`useOwnPayUser`); the session user alone reads as self-employed once the strip has run. Off: unchanged.
  const ownPay = useOwnPayUser()
  const me = ownPay.status === 'ready' ? ownPay.user : null
  const payProfilesStatus = usePayProfilesStatus(organization?.id)
  const readPayStatusOf = usePayStatusOf(organization?.id)
  // A change of employment type whose day is on no calendar: their pay is not known, whatever was read.
  const payStatusOf = useCallback((member: User) => (employmentTypeChangeUnread(member) ? 'failed' : readPayStatusOf(member)), [readPayStatusOf])
  const showMine = me ? canAccessMyTimesheetsWithPolicy(me, invoicing, new Date(), timeZone) : false
  const showTeam = canAccessOperativeTimesheets(user, usersLoading, users)
  const showDisabled = me ? shouldShowTimesheetsDisabledMessage(me, showMine) : false
  // Rulebook 1.29.0 §25: "Overtime, Expenses & Price Work" — PAYE people (My…), admins and line managers (Users'…).
  const overtimeAccess = user
    ? overtimeHubAccess({
        viewer: rulebookPerson(withOwnPay(users.find((row) => row.id === user.id) || user, ownPay), users),
        roster: rulebookRoster(users),
      })
    : { showButton: false, mine: false, users: false }
  const canOpen = canAccessTimesheetsSurface(ownPay.user ?? user, usersLoading, users) || overtimeAccess.showButton

  useEffect(() => {
    if (pathSurface !== 'hub') return
    const next = legacyTimesheetRedirect(searchParams.get('surface'), searchParams.toString())
    if (next) router.replace(next)
  }, [pathSurface, searchParams, router])

  useEffect(() => {
    if (surface !== 'team' || !user) return
    if (usersLoading || users.length === 0) return
    if (!canAccessOperativeTimesheets(user, usersLoading, users)) router.replace(TIMESHEETS_HUB_PATH)
  }, [surface, user, users, usersLoading, router])

  useEffect(() => {
    if (organization?.id) loadUsers(organization.id)
  }, [organization?.id, loadUsers, inputsAttempt])

  // Rulebook 1.47.0 §8: the hub's "My timesheets" entry shows the yellow triangle when a signed sheet's bookings changed,
  // so the hub loads the bookings too when the person has My Timesheets.
  const needsNestedCatalogue = surface === 'mine' || surface === 'team' || (surface == null && (showMine || showTeam))
  // Review #325 item 7: on the hub itself only the last HUB_CHANGE_SCAN_RUNS pay runs are checked, so the bookings are
  // loaded from the earliest of their starts — never the whole archive.
  // 17 Nov follow-up: the same recent pay runs User Timesheets → Awaiting / Signed off list (`recentPayRuns`).
  const recentRuns = useMemo(() => recentPayRuns(invoicing, new Date(), timeZone, HUB_CHANGE_SCAN_RUNS), [invoicing, timeZone])
  const hubScanFromDayKey = useMemo(() => payRunsStartDayKey(recentRuns, timeZone), [recentRuns, timeZone])

  // Whose history is read follows the people list and this company's line managers: read again when that changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const historyPlan = useMemo(() => rateHistoryPlanKey(organization?.id), [organization?.id, user, users, operatives, payProfilesStatus])
  // Other people to read (or Retry) starts the pay history again (render-time reset, not an effect).
  const historyKey = `${organization?.id ?? ''}|${needsNestedCatalogue}|${inputsAttempt}|${historyPlan}`
  const [prevHistoryKey, setPrevHistoryKey] = useState(historyKey)
  if (prevHistoryKey !== historyKey) {
    setPrevHistoryKey(historyKey)
    if (organization?.id && needsNestedCatalogue) setHistoryAnswer('loading')
  }
  // No answer after a while is said, with Retry; the page goes on listening and the answer still counts when it comes.
  const historyLoad = failedWhenSlow(historyAnswer, useSlowKey(historyAnswer === 'loading' && needsNestedCatalogue, historyKey), historyKey)

  useEffect(() => {
    if (!organization?.id || !needsNestedCatalogue) return
    const bookingWindow = surface == null ? { fromDayKey: hubScanFromDayKey } : { fullHistory: true }
    loadBookings(organization.id, bookingWindow)
    loadManagerSiteBookings(organization.id, bookingWindow)
    loadOperatives(organization.id)
    loadProjects(organization.id)
    loadSmallWorks(organization.id)
  }, [
    organization?.id,
    needsNestedCatalogue,
    surface,
    hubScanFromDayKey,
    inputsAttempt,
    loadBookings,
    loadManagerSiteBookings,
    loadOperatives,
    loadProjects,
    loadSmallWorks,
  ])

  useEffect(() => {
    if (!organization?.id || !needsNestedCatalogue) return
    return watchWholeDayRateHistory(organization.id, (rows) => {
      if (rows) setHistory(rows)
      setHistoryAnswer(rows ? 'loaded' : 'failed')
    })
  }, [organization?.id, needsNestedCatalogue, inputsAttempt, historyPlan])

  const runCopy = useMemo(() => currentPaymentRunCopy(invoicing, new Date(), timeZone), [invoicing, timeZone])
  // The User timesheets tile's own counts (loaded by the tile as before), repeated display-only in the band.
  const [hubStats, setHubStats] = useState<{ awaiting: number; signed: number; exported: number } | null>(null)
  const currentPeriod = useMemo(
    () => payRunHoldingDay(new Date(), invoicing, timeZone),
    [invoicing, timeZone]
  )
  // Owner item 6 (17 Nov follow-up): past pay runs start at the organisation's creation day; My Timesheets still adds
  // every run with a stored sheet (`MineTimesheetsList`), so no sheet is hidden.
  const orgDocument = useOrganizationDocument()
  const listFromDayKey = useMemo(
    () => payRunListStartDayKey({ createdAt: organizationCreatedAt(orgDocument.data), timeZone }),
    [orgDocument.data, timeZone]
  )
  const pastPeriods = useMemo(
    () =>
      listSelectablePayPeriods(invoicing, new Date(), 120, timeZone, [], listFromDayKey).filter(
        (period) =>
          `${periodStartKey(period.start, timeZone)}|${dayKey(period.end, timeZone)}` !==
          `${periodStartKey(currentPeriod.start, timeZone)}|${dayKey(currentPeriod.end, timeZone)}`
      ),
    [invoicing, timeZone, currentPeriod, listFromDayKey]
  )
  const teamTab = TEAM_TABS.some((item) => item.id === tabParam) ? tabParam : 'awaiting'
  // Only someone on this viewer's User Timesheets (`userTimesheetSubjects`) opens from the link.
  // 1.31.0: on the Exported tab, the people of `exportedTimesheetHistorySubjects` (the viewer's own exported sheets
  // and inactive people in scope) open too — read-only for their own (`timesheetWriterIsReviewer` is false).
  const selectedUser = useMemo(() => {
    if (surface !== 'team' || !user || !userParam) return undefined
    const openable = teamTab === 'exported' ? exportedTimesheetSubjectIds(user, users) : userTimesheetSubjectIds(user, users)
    if (!openable.includes(userParam)) return undefined
    return users.find((row) => row.id === userParam) ?? (user.id === userParam ? user : undefined)
  }, [surface, user, users, userParam, teamTab])
  // Rulebook 1.201.0 §8: which run a link means, the stored sheet of its first day says: the run may be one of an earlier
  // payment run setting. A notification's link carries the first day only. One with both days is asked about where the
  // setting was ever changed: it may name the run of the setting after (one that names its sheet has that sheet's days).
  // Nothing opens to be signed before it was read.
  const daysUnsure = !docParam && (invoicing.paymentRunHistory ?? []).length > 0
  const linkDay = useMemo(
    () => (periodParam && (!periodEndParam || daysUnsure) && isPlainCalendarDay(periodParam) ? periodParam : null),
    [periodParam, periodEndParam, daysUnsure]
  )
  const linkPerson = !linkDay || !user ? undefined : surface === 'mine' ? users.find((row) => row.id === user.id) ?? user : selectedUser
  const linkWaits = Boolean(linkPerson) && (!organization?.id || (usersLoading && users.length === 0))
  const openedRun = useCallback(
    (startDayKey: string, stored: { lastDayKey: string } | null) =>
      payRunOfFirstDay({ startDayKey, endDayKey: periodEndParam, stored, runs: [currentPeriod, ...pastPeriods], invoicing, timeZone }),
    [periodEndParam, currentPeriod, pastPeriods, invoicing, timeZone]
  )
  const openedDay = useMemo(() => {
    try {
      return linkDay && periodStartKey(openedRun(linkDay, null).start, timeZone)
    } catch {
      return null
    }
  }, [linkDay, openedRun, timeZone])
  const linkSheet = useStoredSheetOfLink(
    linkDay && linkPerson && organization?.id && !linkWaits
      ? {
          organizationId: organization.id,
          userId: linkPerson.id,
          startDayKey: linkDay,
          timeZone,
          ownerUserIds: timesheetMemberIds(linkPerson, users),
          own: surface === 'mine',
        }
      : null,
    openedDay,
    linkWaits ? `${organization?.id ?? ''}|${inputsAttempt}` : null
  )
  const linkStatus = linkSheet.status
  const retryLink = () => {
    if (!linkWaits) return linkSheet.retry()
    setInputsAttempt((value) => value + 1)
    // Asked again from the start: the list that never answered is not waited for any more.
    if (organization?.id) void loadUsers(organization.id, { force: true })
  }
  const { sheet: linkStored, startDayKey: linkStoredDay } = linkSheet
  // The same days keep the same period, so a settings save elsewhere never loads the open sheet again.
  const selectedPeriod = useSameWhileEqual(useMemo(() => {
    if (!periodParam) return currentPeriod
    try {
      return openedRun((linkStored && linkStoredDay) || periodParam, linkStored)
    } catch {
      return currentPeriod
    }
  }, [periodParam, linkStored, linkStoredDay, openedRun, currentPeriod]))

  const legacyRedirect = pathSurface === 'hub' ? legacyTimesheetRedirect(searchParams.get('surface'), searchParams.toString()) : null

  if (!user) return null
  if (legacyRedirect) return <p className="muted">Opening timesheets…</p>
  if (!canOpen) {
    return (
      <PageShell>
        <Card>
          <EmptyState
            tile={<IconTile tone="slate" size="lg"><ClockIcon /></IconTile>}
            title="Timesheets unavailable"
            description="No timesheet section is available for this account."
          />
        </Card>
      </PageShell>
    )
  }

  // Pay strip: signing, counter-signing, invoices and export also wait for the pay they are priced from (review #342
  // item 1: per person — one person's refused read never blocks anyone else's sheet):
  //   - My Timesheets: the signed-in person's own pay (`useOwnPayUser`); the roster only while it is still loading;
  //   - reviewing one person: that person's pay (`personPayStatus`);
  //   - the User Timesheets list and Export: the roster as a whole; a person whose read failed is marked and skipped.
  const payInputsFor = (payProfiles: TimesheetInputLoad): TimesheetInputsState => ({
    ...timesheetInputsStatus({ details: detailsLoad, history: historyLoad, payProfiles }),
    retry: () => {
      setInputsAttempt((value) => value + 1)
      retryOrganizationDocument()
      retryPayProfiles(organization?.id, ownPay.status)
    },
  })
  const minePayInputs = payInputsFor(
    payProfilesInputLoad(payProfilesStatus === 'loading' ? 'loading' : 'ready', ownPay.status)
  )
  const teamPayInputs = payInputsFor(payProfilesInputLoad(payProfilesStatus, 'ready'))
  const payInputs = surface === 'mine' ? minePayInputs : teamPayInputs

  // Rulebook 1.43.0 (`timesheetSnapshotReady`): the whole booking archive this screen asked for has arrived for the
  // open organisation (labour and manager site bookings) — never just the rows an earlier, narrower listener held.
  // `coverage` is set only from a server answer of the query (every part of a plan), never cached or partial rows.
  const bookingsLoaded =
    bookingCoverageIsArchive(bookingCoverage, organization?.id) && bookingCoverageIsArchive(managerCoverage, organization?.id)
  const bookingsFailed =
    !bookingsLoaded && Boolean(bookingsError || managerBookingsError || bookingCoverage?.datesUnread || managerCoverage?.datesUnread)

  const periodPageProps = {
    payInputs,
    bookingsLoaded,
    bookingsFailed,
    periodStart: selectedPeriod.start,
    periodEnd: selectedPeriod.end,
    invoicing,
    payrollPolicy,
    payrollPolicyPrior,
    payrollPolicyEffectiveFrom,
    payrollPolicyState,
    bookings,
    managerSiteBookings,
    operatives,
    projects,
    smallWorks,
    timeZone,
    history,
    scheduleOptions,
  }

  // Rulebook 1.47.0 §8: what `signedTimesheetBookingChanges` needs to price a person's live lines for any period.
  const changeCatalogue: BookingChangeCatalogue = {
    users,
    // On the hub the bookings are loaded from `hubScanFromDayKey` only (review #325 item 7); a pay run is checked only
    // when that window holds it. Elsewhere the whole archive is loaded (`bookingsLoaded`).
    liveLoaded:
      surface == null
        ? bookingCoverageCoversDay(bookingCoverage, organization?.id, hubScanFromDayKey) &&
          bookingCoverageCoversDay(managerCoverage, organization?.id, hubScanFromDayKey)
        : bookingsLoaded && !bookingsFailed,
    coversPeriod: surface == null ? (period) => periodStartKey(period.start, timeZone) >= hubScanFromDayKey : undefined,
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

  if (surface === 'mine') {
    // Review #342 item 3: My Timesheets (which periods, which days) is decided from the person's own pay — never from
    // the stripped users document while that is loading or could not be read.
    if (ownPay.status !== 'ready') {
      return (
        <PageShell className="pb-10">
          <PageBand eyebrow="Timesheets" title="My Timesheets" />
          <PayStatusNotice
            status={ownPay.status}
            loadingMessage={OWN_PAY_LOADING_MESSAGE}
            failedMessage={OWN_PAY_FAILED_MESSAGE}
            onRetry={retryOwnPayRead}
          />
        </PageShell>
      )
    }
    const subject = withOwnPay(users.find((row) => row.id === user.id) || user, ownPay)
    // Rulebook 1.11.0 `showsMyTimesheets`: no My Timesheets for a PAYE person; only periods with a self-employed day.
    const minePastPeriods = pastPeriods.filter(
      (period) => timesheetDayKeysForPeriod(subject, period.start, period.end, timeZone).length > 0
    )
    // Help links here for everyone: somebody who has no My Timesheets is told so, never shown an empty page. The payment
    // settings decide it too, so the answer waits for them.
    if (!showMine && minePastPeriods.length === 0 && !periodParam) {
      return (
        <PageShell className="pb-10">
          <PageBand eyebrow="Timesheets" title="My Timesheets" />
          {detailsLoad === 'loading' || usersLoading ? <p className="muted">Loading…</p> : <DisabledCard />}
        </PageShell>
      )
    }
    const mineBackHref = timesheetNestedParentHref({ surface: 'mine', hasDetail: Boolean(periodParam) })
    return (
      <PageShell className="pb-10">
        {periodParam && linkStatus !== 'ready' ? (
          <LinkSheetNotice
            status={linkStatus}
            heading="Timesheet"
            back={{ label: 'My Timesheets', onClick: () => router.replace(mineBackHref) }}
            onRetry={retryLink}
          />
        ) : periodParam ? (
          <TimesheetScreenBoundary resetKey={searchParams.toString()} backLabel="My Timesheets" onBack={() => router.replace(mineBackHref)}>
            <TimesheetPeriodPage
              {...periodPageProps}
              subjectUser={subject}
              mode="mine"
              heading="Timesheet"
              back={{ label: 'My Timesheets', onClick: () => router.replace(mineBackHref) }}
            />
          </TimesheetScreenBoundary>
        ) : (
          <MineTimesheetsList
            organizationId={organization?.id}
            subject={subject}
            users={users}
            currentPeriod={currentPeriod}
            pastPeriods={minePastPeriods}
            listFromDayKey={listFromDayKey}
            invoicing={invoicing}
            runCopyPeriodLine={runCopy.periodLine}
            timeZone={timeZone}
            changeCatalogue={changeCatalogue}
          />
        )}
      </PageShell>
    )
  }

  if (surface === 'team') {
    // Somebody without User Timesheets is on the way to the main page (the effect above).
    if (user && !showTeam) return <p className="muted">Opening timesheets…</p>
    const tab = teamTab
    const teamTitle = timesheetsLandingIsAdmin(user) ? 'User Timesheets' : 'Operative Timesheets'
    const teamBackHref = timesheetNestedParentHref({ surface: 'team', hasDetail: Boolean(userParam), tab })
    return (
      <PageShell className="pb-10">
        {selectedUser && linkStatus !== 'ready' ? (
          <LinkSheetNotice
            status={linkStatus}
            heading="Review Timesheet"
            back={{ label: teamTitle, onClick: () => router.replace(teamBackHref) }}
            onRetry={retryLink}
          />
        ) : selectedUser ? (
          <TimesheetScreenBoundary resetKey={searchParams.toString()} backLabel={teamTitle} onBack={() => router.replace(teamBackHref)}>
            <TimesheetPeriodPage
              {...periodPageProps}
              // Review #342 item 1: the reviewed person's own pay decides; another person's refused read never does.
              payInputs={payInputsFor(
                payProfilesInputLoad(payStatusOf(selectedUser), 'ready')
              )}
              subjectUser={selectedUser}
              documentId={docParam}
              mode="review"
              heading="Review Timesheet"
              back={{ label: teamTitle, onClick: () => router.replace(teamBackHref) }}
            />
          </TimesheetScreenBoundary>
        ) : (
          <>
            {userParam ? (
              // A `?user=` this viewer cannot open: the page shows the list with the same back control as before.
              <PageBand
                back={{ label: teamTitle, onClick: () => router.replace(teamBackHref) }}
                eyebrow={`${teamTitle} · Current pay run period`}
                title={runCopy.periodLine}
              />
            ) : (
              <PageBand eyebrow={`${teamTitle} · Current pay run period`} title={runCopy.periodLine} />
            )}
            <SegmentedTabs
              ariaLabel={teamTitle}
              items={TEAM_TABS.map((item) => ({ id: item.id, label: item.label }))}
              value={tab}
              onChange={(id) => router.replace(timesheetsTeamHref({ tab: id }))}
            />
            <Note tone={tab === 'exported' ? 'info' : 'amber'} icon={<ClockIcon />}>
              {TEAM_TABS.find((item) => item.id === tab)?.help}
            </Note>
            <TimesheetScreenBoundary resetKey={searchParams.toString()}>
              <TimesheetsScreen
                bookings={bookings}
                managerSiteBookings={managerSiteBookings}
                operatives={operatives}
                users={users}
                projects={projects}
                smallWorks={smallWorks}
                periodStart={currentPeriod.start}
                periodEnd={currentPeriod.end}
                // 17 Nov follow-up: a signed sheet of an earlier pay run that was never exported stays listed.
                queuePeriods={recentRuns}
                payrollPolicy={payrollPolicy}
                payrollPolicyPrior={payrollPolicyPrior}
                payrollPolicyEffectiveFrom={payrollPolicyEffectiveFrom}
                payrollPolicyState={payrollPolicyState}
                invoicing={invoicing}
                loading={usersLoading && users.length === 0}
                teamTab={tab}
                timeZone={timeZone}
                history={history}
                scheduleOptions={scheduleOptions}
                // Rulebook 1.43.0 (review r318): export stamps and freezes the signed snapshot, so it waits for the
                // server-confirmed bookings as signing does (`withBookingsGate` → `timesheetSnapshotReady`).
                payInputs={withBookingsGate(payInputs, { bookingsLoaded, bookingsFailed })}
                // Review #342 item 1: people whose pay is not known (loading or failed) show no figures and are skipped by
                // Export and Download PDF.
                payStatusOf={payStatusOf}
              />
            </TimesheetScreenBoundary>
          </>
        )}
      </PageShell>
    )
  }

  const hubStatItems = showTeam && hubStats
    ? [
        { value: hubStats.awaiting, label: 'Awaiting sign-off', tone: 'amber' as const },
        { value: hubStats.signed, label: 'Signed off' },
        { value: hubStats.exported, label: 'Exported' },
      ]
    : []

  return (
    <PageShell>
      {!showMine && !showTeam && (showDisabled || !canAccessTimesheetsSurface(ownPay.user ?? user, usersLoading, users)) ? (
        // iOS `hubNavyHeader`: the payment run is for self-employed hours, so somebody without either list sees the title alone.
        <PageBand title="Timesheets" />
      ) : (
        <PageBand
          eyebrow="Timesheets · Current payment run"
          title={runCopy.periodLine}
          subtitle={[
            runCopy.paidLine,
            showMine && showTeam ? 'Sign your hours and sign off your team' : showMine ? 'Sign your hours' : showTeam ? 'Sign off your team' : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          <StatRow items={hubStatItems} />
          {runCopy.note ? <Note tone="dark">{runCopy.note}</Note> : null}
        </PageBand>
      )}

      {showDisabled && !showMine && !showTeam && !overtimeAccess.showButton ? (
        <DisabledCard />
      ) : (
        <div className="pu-gridAuto">
          {showMine ? (
            <MineChangedIndicator organizationId={organization?.id} userId={user.id}>
            <ActionCard
              tile={<IconTile tone="blue"><ClockIcon /></IconTile>}
              title="My timesheets"
              description={
                showTeam
                  ? 'Your own hours, expenses and price work'
                  : 'Current pay run, pending sign-off, and past timesheets.'
              }
              onClick={() => router.push(timesheetsMineHref())}
            >
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Chip tone="blue">Current pay run</Chip>
                <Chip tone="slate">{runCopy.periodLine}</Chip>
              </span>
            </ActionCard>
            </MineChangedIndicator>
          ) : null}
          {overtimeAccess.showButton ? (
            <ActionCard
              tile={<IconTile tone="amber"><CalendarDaysIcon /></IconTile>}
              title={OVERTIME_HUB_LABEL}
              description={
                overtimeAccess.mine && overtimeAccess.users
                  ? 'Your PAYE overtime, and your team’s'
                  : overtimeAccess.mine
                    ? 'Your PAYE overtime'
                    : 'Your team’s overtime, expenses and price work'
              }
              onClick={() => router.push(OVERTIME_PATH)}
            />
          ) : null}
          {showTeam && user ? (
            <ManagerTimesheetsTile
              user={user}
              users={users}
              organizationId={organization?.id}
              runs={recentRuns}
              repairReady={teamPayInputs.ready && changeCatalogue.liveLoaded}
              payStatusOf={payStatusOf}
              invoicing={invoicing}
              timeZone={timeZone}
              changeCatalogue={changeCatalogue}
              rosterLoaded={
                !usersLoading && users.length > 0 && Boolean(organization?.id) && rosterServerOrgId === organization?.id
              }
              onStats={setHubStats}
              onClick={() => router.push(timesheetsTeamHref({ tab: 'awaiting' }))}
            />
          ) : null}
        </div>
      )}
    </PageShell>
  )
}

function pastSubtitle(draft: TimesheetDraft | undefined, user: User, users: ReadonlyArray<User>): string {
  if (!draft) return 'Previous period'
  if (draft.exportedAt) return 'Exported'
  if (isTimesheetFullyApproved(draft, user, users)) return 'Signed off'
  // Never for a self-signed admin (`timesheetSelfSigned`): their signature completes the sheet.
  if (awaitingManagerSignOff(draft, user, users)) return 'Timesheet pending manager signature'
  if (draft.operativeSignedAt) return 'Partially signed'
  return 'Saved draft'
}

/** A link's timesheet while its run is looked up (`useStoredSheetOfLink`), and when that could not be read. */
function LinkSheetNotice({
  status,
  heading,
  back,
  onRetry,
}: {
  status: 'loading' | 'failed'
  heading: string
  back: { label: string; onClick: () => void }
  onRetry: () => void
}) {
  return (
    <>
      <PageBand back={back} title={heading} />
      {status === 'loading' ? (
        <LoadingSpinner />
      ) : (
        <Note tone="red" role="alert">
          {TIMESHEET_HISTORY_LOAD_FAILED_MESSAGE}{' '}
          <button type="button" className="pu-link" style={{ fontWeight: 600, textDecoration: 'underline' }} onClick={onRetry}>
            Retry
          </button>
        </Note>
      )}
    </>
  )
}

function MineTimesheetsList({
  organizationId,
  subject,
  users,
  currentPeriod,
  pastPeriods,
  listFromDayKey,
  invoicing,
  runCopyPeriodLine,
  timeZone,
  changeCatalogue,
}: {
  /** Rulebook 1.47.0 §8: the live bookings, to show a changed signed sheet's yellow triangle. */
  changeCatalogue: BookingChangeCatalogue
  organizationId?: string
  subject: User
  /** The organisation roster (`timesheetSelfSigned(user, roster)`). */
  users: ReadonlyArray<User>
  currentPeriod: { start: Date; end: Date }
  pastPeriods: Array<{ start: Date; end: Date }>
  /** The first day the list goes back to (`payRunListStartDayKey`). */
  listFromDayKey: string | null
  invoicing: OrgInvoicingSettings
  runCopyPeriodLine: string
  timeZone: string
}) {
  const router = useRouter()
  const [drafts, setDrafts] = useState<Map<string, TimesheetDraft>>(new Map())
  // The statuses follow a sign-off or an export by somebody else while the page is open (RULEBOOK §2).
  const { changes, load: loadLive } = useLiveTimesheetList(organizationId)
  // The person's own sheets could not be read: said, with "Try again", and tried again when the connection is back.
  const [unread, setUnread] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!unread) return
    const again = () => setAttempt((value) => value + 1)
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [unread])
  const [discoveredPast, setDiscoveredPast] = useState<Array<{ start: Date; end: Date }>>(pastPeriods)

  // New past periods from the parent replace the list (render-time reset, not an effect).
  const [prevPastPeriods, setPrevPastPeriods] = useState(pastPeriods)
  // 1.204.0: the present run is not on the person's list, as a stored sheet of an earlier setting holds some of its days.
  const [currentReplaced, setCurrentReplaced] = useState(false)
  // Which run is theirs today is not known before their sheets were read, where the setting was ever changed.
  const [sheetsRead, setSheetsRead] = useState(false)
  const currentUnsure = !sheetsRead && (invoicing.paymentRunHistory ?? []).length > 0
  if (prevPastPeriods !== pastPeriods) {
    setPrevPastPeriods(pastPeriods)
    setDiscoveredPast(pastPeriods)
    setCurrentReplaced(false)
    setSheetsRead(false)
  }

  const periodKey = (period: { start: Date; end: Date }) =>
    `${periodStartKey(period.start, timeZone)}|${dayKey(period.end, timeZone)}`
  // Guardrail 1: the person's past sheets under every id they go by (`personIdSet`: a former invite id, a second users
  // document on their email) and sheets stored without `userId` whose document id names them; the own id first.
  // Final review of #386: only the queries this viewer's rules allow (`timesheetLookupPlan`); an id the rules refuse is
  // skipped (`personTimesheetDocs`).
  const subjectIsOperative = isOperativeMode(subject)
  const subjectIsAdmin = hasAdminAccess(subject)
  const subjectIds = useMemo(() => timesheetMemberIds(subject, users), [subject, users])
  const subjectIdsKey = subjectIds.join('|')
  // Re-check of #386: the switch as the lookups read it, followed live — when `platformConfig/app` arrives after the
  // first read (privatePay off), the list is planned again and widens.
  const [lookupPrivatePay, setLookupPrivatePay] = useState(() => timesheetLookupPrivatePay(organizationId ?? ''))
  useEffect(() => {
    const update = () => setLookupPrivatePay(timesheetLookupPrivatePay(organizationId ?? ''))
    update()
    return onPlatformConfigChange(update)
  }, [organizationId])

  useEffect(() => {
    if (!organizationId) return
    let cancelled = false
    const currentKey = periodKey(currentPeriod)
    const plan = timesheetLookupPlan({
      ids: subjectIds,
      viewerIsOperative: subjectIsOperative,
      viewerIsAdmin: subjectIsAdmin,
      privatePay: lookupPrivatePay,
      // Rulebook 1.194.0 (point 23): the viewer's own list, so also a login they had before that is gone.
      own: true,
    })
    const { read, shown } = loadLive()
    let ownUnread = false
    listPersonTimesheetStates(organizationId, plan.ids, 400, 'latest', plan.includeDocumentPrefix, read, () => {
      ownUnread = true
    })
      .then(async (rows) => {
      if (cancelled) return
      shown()
      setUnread(ownUnread)
      // Nothing read is not "no timesheets": what is on the screen stays.
      if (ownUnread && rows.length === 0) return
      const live = timesheetPeriodFromInvoicing({
        paymentRunMode: invoicing.paymentRunMode,
        ranges: invoicing.paymentRunDateRanges,
        recurringRunStartDay: invoicing.recurringRunStartDay,
        recurringRunEndDay: invoicing.recurringRunEndDay,
        referenceDayKey: dayKey(new Date(), timeZone),
        timeZone,
      })
      // P781: one sheet per pay run, the present login's, or the signed one when that is empty (`loadOwnTimesheetDraft` opens it).
      const listed = ownTimesheetPerPeriod(
        rows.map((row) => ({
          ...row,
          sheet: row.draft,
          ...resolveTimesheetPeriod({
            storedStartDayKey: dayKey(row.weekStart, timeZone),
            storedEndDayKey: row.endDayKey,
            currentPeriod: live,
          }),
        })),
        plan.ids[0] ?? ''
      )
      // 1.201.0 §4.5: the person's stored runs and the runs of the settings, one for each first day.
      const stored = listed.map((sheet) => ({
        start: dateFromDayKey(sheet.startDayKey, timeZone),
        end: dateFromDayKey(sheet.endDayKey, timeZone),
      }))
      const storedKeys = new Set(stored.map(periodKey))
      const runs = listSelectablePayPeriods(invoicing, new Date(), 120, timeZone, stored, listFromDayKey)
      setCurrentReplaced(!runs.some((period) => periodKey(period) === currentKey))
      setSheetsRead(!ownUnread)
      const merged = runs.filter((period) => {
        const key = periodKey(period)
        if (key === currentKey) return false
        return storedKeys.has(key) || timesheetDayKeysForPeriod(subject, period.start, period.end, timeZone).length > 0
      })
      setDiscoveredPast(merged)
      const next = new Map<string, TimesheetDraft>()
      next.set(currentKey, emptyTimesheetDraft())
      for (const period of merged) next.set(periodKey(period), emptyTimesheetDraft())
      if (rows.length === 0) {
        const loaded = await loadTimesheetDraftsForStarts(
          organizationId,
          subject.id,
          [currentPeriod.start, ...merged.slice(0, TIMESHEET_LOOKBACK_PERIODS).map((period) => period.start)],
          timeZone
        )
        if (cancelled) return
        for (const [startKey, draft] of loaded) {
          const match = [currentPeriod, ...merged].find((period) => periodStartKey(period.start, timeZone) === startKey)
          if (match) next.set(periodKey(match), draft)
        }
        setDrafts(next)
        return
      }
      for (const sheet of listed) {
        const key = `${sheet.startDayKey}|${sheet.endDayKey}`
        if (next.has(key)) next.set(key, sheet.draft)
      }
      setDrafts(next)
    })
      // Their list was read and is empty; a person without one timesheet may not look for older ones by document id.
      .catch((error) => console.warn('[timesheets] My Timesheets: no older sheet could be looked up', error))
    return () => {
      cancelled = true
    }
    // `subjectIds` is read through `subjectIdsKey` (a new roster array with the same ids does not reload); `subject` through
    // `pastPeriods`, which is worked out for them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, subject.id, subjectIdsKey, subjectIsOperative, subjectIsAdmin, lookupPrivatePay, currentPeriod, pastPeriods, invoicing, timeZone, changes, attempt, loadLive])

  // 1.204.0 §4.5: then the current run is the listed one that holds today.
  const todayKey = dayKey(new Date(), timeZone)
  const openRun =
    (currentReplaced &&
      discoveredPast.find((period) => periodStartKey(period.start, timeZone) <= todayKey && dayKey(period.end, timeZone) >= todayKey)) ||
    currentPeriod

  // Rulebook 1.47.0 §8: a signed, unexported sheet whose bookings changed is back with the person.
  const changeOf = (period: { start: Date; end: Date }) =>
    periodBookingChanges(changeCatalogue, subject, drafts.get(periodKey(period)), period)
  const needsSigningAgain = (period: { start: Date; end: Date }) => changeOf(period)?.waitingFor === 'person'
  // Rulebook 1.55.0 §8: the listed (latest) version is exported and a booking changed — an update (revision) to sign.
  const revisionDue = (period: { start: Date; end: Date }) => revisionDueOf(drafts.get(periodKey(period)), changeOf(period))
  const currentChanged = needsSigningAgain(openRun) || revisionDue(openRun)
  const pastRuns = discoveredPast.filter((period) => periodKey(period) !== periodKey(openRun))
  const pending = [openRun, ...pastRuns].filter((period) => {
    const draft = drafts.get(periodKey(period))
    if (!draft) return false
    if (needsSigningAgain(period) || revisionDue(period)) return true
    const change = changeOf(period)
    return awaitingManagerSignOff(draft, subject, users) || change?.waitingFor === 'lineManager'
  })
  const pendingKeys = new Set(pending.map((period) => periodKey(period)))
  const pastVisible = pastRuns.filter((period) => !pendingKeys.has(periodKey(period)))

  const openCurrent = () =>
    router.push(timesheetsMineHref(periodStartKey(openRun.start, timeZone), dayKey(openRun.end, timeZone)))
  const openPeriod = (period: { start: Date; end: Date }) =>
    router.push(timesheetsMineHref(periodStartKey(period.start, timeZone), dayKey(period.end, timeZone)))

  return (
    <>
      <PageBand title="My Timesheets" />
      <WithChangedTriangle show={currentChanged}>
        <ActionCard
          tile={
            <IconTile tone="blue">
              <CalendarDaysIcon />
            </IconTile>
          }
          title="Current pay run period"
          description={
            currentUnsure ? (unread ? undefined : 'Loading…') : openRun === currentPeriod ? runCopyPeriodLine : formatPaymentPeriodLine(openRun.start, openRun.end, timeZone)
          }
          onClick={openCurrent}
          disabled={currentUnsure}
        >
          <span className="pu-sub">Review bookings, add extras, and sign your timesheet.</span>
        </ActionCard>
      </WithChangedTriangle>
      {unread ? (
        <div className="stack" style={{ gap: 8, alignItems: 'flex-start' }}>
          <p className="pu-err" role="alert">
            {TIMESHEETS_LOAD_FAILED_MESSAGE}
          </p>
          <button type="button" className="pu-btn" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </button>
        </div>
      ) : null}
      {pending.length > 0 ? (
        <Card title="Pending timesheets" subtitle="You signed — waiting for your line manager to counter-sign, or bookings changed and it needs signing again.">
          <DataTable
            columns={[
              { key: 'period', label: 'Pay run period' },
              { key: 'status', label: 'Status' },
            ]}
          >
            {pending.map((period) => (
              <tr key={`pending-${periodKey(period)}`} className="click" onClick={() => openPeriod(period)}>
                <td>
                  <PeriodButton label={formatPaymentPeriodLine(period.start, period.end, timeZone)} onClick={() => openPeriod(period)} />
                </td>
                <td>
                  {revisionDue(period) ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <BookingsChangedWarning message={TIMESHEET_REVISION_DUE_MESSAGE} />
                      <Chip tone="amber">{TIMESHEET_REVISION_DUE_STATUS}</Chip>
                    </span>
                  ) : needsSigningAgain(period) ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <BookingsChangedWarning />
                      <Chip tone="amber">{SIGNED_TIMESHEET_CHANGED_STATUS}</Chip>
                      {revisionBadge(drafts.get(periodKey(period)))}
                    </span>
                  ) : (
                    <Chip tone="amber">Timesheet pending manager signature</Chip>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        </Card>
      ) : null}
      {pastVisible.length > 0 ? (
        <Card title="Past timesheets" subtitle="View breakdown, signatures, and generate the timesheet again.">
          <DataTable
            columns={[
              { key: 'period', label: 'Pay run period' },
              { key: 'status', label: 'Status' },
            ]}
          >
            {pastVisible.map((period) => {
              const status = pastSubtitle(drafts.get(periodKey(period)), subject, users)
              return (
                <tr key={periodKey(period)} className="click" onClick={() => openPeriod(period)}>
                  <td>
                    <PeriodButton label={formatPaymentPeriodLine(period.start, period.end, timeZone)} onClick={() => openPeriod(period)} />
                  </td>
                  <td>
                    <Chip tone={pastStatusTone(status)}>{status}</Chip> {revisionBadge(drafts.get(periodKey(period)))}
                  </td>
                </tr>
              )
            })}
          </DataTable>
        </Card>
      ) : null}
    </>
  )
}

/** Rulebook 1.55.0 §8 (`timesheetRevisionDue`): the shared reading (`mineChanged.revisionDueOf`) for a listed draft. */
function revisionDueOf(
  draft: TimesheetDraft | undefined,
  change: { exported?: boolean | null; changed?: boolean | null } | null | undefined
): boolean {
  return revisionDueFor(draft, draft ? timesheetSourceDocumentId(draft) : null, change)
}

/** Rulebook 1.55.0: the "REV N" badge of a listed version (nothing for an original). */
function revisionBadge(draft: TimesheetDraft | undefined): ReactNode {
  const label = timesheetRevisionLabel(draft?.revision ?? 0)
  return label ? <Chip tone="slate">{label}</Chip> : null
}

/** The period line as the row's keyboard control (the whole row opens it too, as the card did before). */
function PeriodButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="pu-link"
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      <b>{label}</b>
    </button>
  )
}

/** Chip colour for a status `pastSubtitle` already chose (display only). */
function pastStatusTone(status: string): 'green' | 'amber' | 'slate' {
  if (status === 'Signed off') return 'green'
  if (status === 'Exported' || status === 'Previous period') return 'slate'
  return 'amber'
}

/**
 * Rulebook 1.47.0 §8: the yellow triangle beside an entry card. The card itself is a button, so the triangle sits
 * beside it (never inside it) and opens its own popup.
 */
function WithChangedTriangle({ show, children }: { show: boolean; children: ReactNode }) {
  if (!show) return <>{children}</>
  return (
    <div style={{ position: 'relative', display: 'grid' }}>
      {children}
      <span style={{ position: 'absolute', top: 10, right: 10 }}>
        <BookingsChangedWarning />
      </span>
    </div>
  )
}

/**
 * Rulebook 1.47.0 §8 / owner decision G (17 Nov follow-up): the hub's "My timesheets" entry with the yellow triangle when
 * any of the person's signed sheets needs them (bookings changed, or a revision due). It only reads the app shell's
 * answer (`useMineChangedMonitor` → `useMineChangedStore`) — one computation for the sidebar and the hub.
 */
function MineChangedIndicator({
  organizationId,
  userId,
  children,
}: {
  organizationId?: string
  userId: string
  children: ReactNode
}) {
  const show = useMineChangedStore((state) => mineChangedShown(state, mineChangedKey(organizationId, userId)))
  return <WithChangedTriangle show={show}>{children}</WithChangedTriangle>
}

function ManagerTimesheetsTile({
  user,
  users,
  organizationId,
  runs,
  repairReady,
  payStatusOf,
  invoicing,
  timeZone,
  changeCatalogue,
  rosterLoaded,
  onStats,
  onClick,
}: {
  /** Rulebook 1.47.0 §8: the live bookings, so a reopened sheet is counted where it now is. */
  changeCatalogue: BookingChangeCatalogue
  /** Review of #386 (S5): the organisation roster has loaded (admins' "Unknown person" rows wait for it). */
  rosterLoaded: boolean
  user: User
  users: User[]
  organizationId?: string
  /** 17 Nov follow-up: the recent pay runs the Awaiting / Signed off lists hold (newest first). */
  runs: ReadonlyArray<PayRun>
  /** Owner item 5: the window's bookings (server-confirmed) and the pay inputs have loaded. */
  repairReady: boolean
  /** Review of #368 (B2): each person's own pay status (the background repair rebuilds only `ready`). */
  payStatusOf: (member: User) => PayProfilesStatus
  invoicing: OrgInvoicingSettings
  timeZone: string
  /** Reports the counts this tile loads so the hub band can repeat them (display only). */
  onStats?: (stats: { awaiting: number; signed: number; exported: number } | null) => void
  onClick: () => void
}) {
  const [loaded, setLoaded] = useState<{ sheets: TimesheetQueueStoredSheet[]; exportedCount: number } | 'empty' | 'failed' | null>(null)
  const [repairs, setRepairs] = useState(0)
  // The counts follow what other people sign, sign off and export while the hub is open (RULEBOOK §2).
  const { changes, load: loadLive } = useLiveTimesheetList(organizationId)
  // Final review of #381: a failed load is tried again when the browser comes back online or the window regains focus
  // (the tile is itself a button, so it cannot hold a Retry button).
  const [retries, setRetries] = useState(0)
  const reviewGroups = useMemo(() => timesheetRosterGroups(user, users), [user, users])
  const reviewIds = useMemo(() => reviewGroups.flat().flatMap((member) => timesheetMemberIds(member, users)), [reviewGroups, users])
  const runsKey = runs.map((run) => payRunKey(run, timeZone)).join(',')
  // Rulebook 1.31.0: the Exported count is `exportedTimesheetHistorySubjects` (own sheets and inactive people in scope).
  const exportedRoster = useMemo(() => exportedTimesheetRosterGroups(user, users).flat(), [user, users])

  // Review of #368: the queries reload only when the people they ask about change (their ids), never on every roster
  // snapshot; the rows are mapped onto the people from the current roster below.
  const queryKey = `${reviewIds.join(',')}#${exportedRoster.map((member) => member.id).join(',')}#${hasAdminAccess(user) ? 'admin' : ''}#${rosterLoaded ? 'roster' : ''}`
  const usersRef = useRef(users)
  const exportedRosterRef = useRef(exportedRoster)
  // Kept current after each render (refs are not written during render); runs before the load below.
  useEffect(() => {
    usersRef.current = users
    exportedRosterRef.current = exportedRoster
  })
  useEffect(() => {
    const users = usersRef.current
    const exportedRoster = exportedRosterRef.current
    if (!organizationId || users.length === 0) {
      setLoaded(null)
      return
    }
    if (reviewIds.length === 0 && exportedRoster.length === 0 && !hasAdminAccess(user)) {
      setLoaded('empty')
      return
    }
    let cancelled = false
    // A new attempt clears a previous failure (shown as '–' while it loads); every other state stays until it answers.
    setLoaded((previous) => (previous === 'failed' ? null : previous))
    const { read, shown } = loadLive()
    Promise.all([
      reviewIds.length > 0
        ? // Rulebook 1.66.0 §8 (owner decision 17 Nov): every stored sheet, however old — never only the recent runs.
          loadTimesheetQueueSheets({
            organizationId,
            userIds: reviewIds,
            timeZone,
            // Admins: the recent runs are also read by `weekStartKey`, so a sheet stored under another spelling of an id
            // (or with no `userId`) stays listed for them (guardrail 3).
            recentRunStartDayKeys: hasAdminAccess(user) ? runs.map((run) => periodStartKey(run.start, timeZone)) : undefined,
            read,
          })
        : Promise.resolve([] as TimesheetQueueStoredSheet[]),
      // 17 Nov follow-up: the same Exported list as User Timesheets → Exported (former ids matched; admins also count
      // a sheet whose person is nobody in the organisation).
      loadExportedTimesheetHistory({
        organizationId,
        users: exportedRoster,
        roster: users,
        includeUnresolved: hasAdminAccess(user),
        // Review of #386 (S5): "Unknown person" rows only once the roster has loaded.
        rosterLoaded,
        viewerIsOperative: isOperativeMode(user),
        viewerIsAdmin: hasAdminAccess(user),
        read,
      }),
    ])
      .then(([sheets, exportedRows]) => {
        if (cancelled) return
        setLoaded({ sheets, exportedCount: exportedRows.length })
        shown()
      })
      .catch(() => {
        // Rulebook 1.66.0 §8: a failed load is shown (the message User Timesheets uses), never 0 / 0 / 0.
        if (!cancelled) setLoaded('failed')
      })
    return () => {
      cancelled = true
    }
    // `runs` is read through `runsKey`, the people through `queryKey` (ids), the roster through a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, users.length === 0, queryKey, runsKey, timeZone, repairs, retries, changes, loadLive])

  useEffect(() => {
    if (loaded !== 'failed' || typeof window === 'undefined') return
    const retry = () => setRetries((value) => value + 1)
    window.addEventListener('online', retry)
    window.addEventListener('focus', retry)
    return () => {
      window.removeEventListener('online', retry)
      window.removeEventListener('focus', retry)
    }
  }, [loaded])

  // Rulebook 1.66.0 §8: the same rows User Timesheets lists — every stored sheet however old (`userTimesheetQueue`), a
  // reopened sheet where `timesheetListBucket` now puts it (an old run whose bookings are not loaded: not changed).
  const queueRows = useMemo(() => {
    if (loaded == null || loaded === 'empty' || loaded === 'failed') return []
    return userTimesheetQueueRows({
      viewer: user,
      users,
      sheets: loaded.sheets,
      invoicing,
      timeZone,
      bookingChange: (member, draft, run) => periodBookingChanges(changeCatalogue, member, draft, run),
    })
    // The catalogue is read as it is when this runs; re-run when its bookings or load state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, user, users, invoicing, timeZone, changeCatalogue.history, changeCatalogue.bookings, changeCatalogue.managerSiteBookings, changeCatalogue.liveLoaded])
  const stats = useMemo(() => {
    if (loaded == null || loaded === 'failed') return null
    if (loaded === 'empty') return { awaiting: 0, signed: 0, exported: 0 }
    return {
      awaiting: queueRows.filter((row) => row.bucket === 'awaiting').length,
      signed: queueRows.filter((row) => row.bucket === 'signed').length,
      exported: loaded.exportedCount,
    }
  }, [loaded, queueRows])

  // Owner item 5 (17 Nov follow-up): the hub repairs frozen-empty snapshots of the recent pay runs in the background
  // too (`useSnapshotAutoRepair`), once the bookings of the window and the pay inputs have loaded.
  const repairSheets = useMemo<RepairSheet[]>(() => {
    const recent = new Set(runs.map((run) => payRunKey(run, timeZone)))
    return queueRows
      .filter((row) => row.bucket !== 'exported' && recent.has(payRunKey(row.period, timeZone)))
      .map((row) => ({ member: row.member, period: row.period, draft: row.draft, documentId: timesheetSourceDocumentId(row.draft) }))
    // `runs` is read through `runsKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueRows, runsKey, timeZone])
  useSnapshotAutoRepair({
    organizationId,
    viewer: user,
    catalogue: changeCatalogue,
    sheets: repairSheets,
    ready: repairReady,
    payStatusOf,
    onRepaired: () => setRepairs((value) => value + 1),
  })

  useEffect(() => {
    onStats?.(stats)
  }, [stats, onStats])

  return (
    <ActionCard
      tile={<IconTile tone="purple"><UserGroupIcon /></IconTile>}
      title={hasAdminAccess(user) ? 'User timesheets' : 'Operative timesheets'}
      description={
        hasAdminAccess(user)
          ? 'Review, sign off and export company timesheets'
          : "Review, sign off and export your team's sheets"
      }
      onClick={onClick}
    >
      <span className="pu-mini">
        <span className="amber" style={{ display: 'flex', flexDirection: 'column' }}>
          <b>{stats?.awaiting ?? '–'}</b>
          <span>Awaiting sign-off</span>
        </span>
        <span className="green" style={{ display: 'flex', flexDirection: 'column' }}>
          <b>{stats?.signed ?? '–'}</b>
          <span>Signed off</span>
        </span>
        <span className="slate" style={{ display: 'flex', flexDirection: 'column' }}>
          <b>{stats?.exported ?? '–'}</b>
          <span>Exported</span>
        </span>
      </span>
      {loaded === 'failed' ? (
        <p className="pu-err" role="alert" style={{ marginTop: 6 }}>
          {TIMESHEETS_LOAD_FAILED_MESSAGE}
        </p>
      ) : null}
    </ActionCard>
  )
}

function DisabledCard() {
  return (
    <Card title="Timesheets follow employment type">
      <div className="pu-card-b">
        <p className="pu-sub" style={{ fontSize: 13.5 }}>{PAYE_DISABLED_BODY}</p>
      </div>
    </Card>
  )
}
