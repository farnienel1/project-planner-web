/**
 * iOS parity source: Views/HomeView.swift, HomeQuickActionRegistry.swift, HomeUpNextSupport.swift
 * Spec: docs/ios-parity/IOS_APP_BLUEPRINT.md §3.4, §6.18
 */

'use client'

import { webJobAccessViewer } from '@/lib/access/readPlan'
import { enforcedReadsFor } from '@/lib/access/securitySwitches'
import { orgDailyOverviewScope } from '@/lib/warnings/warningScopeRoster'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { useOrganizationDayKey, useWarningClockKey } from '@/lib/warnings/useOrganizationDayKey'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { ExclamationTriangleIcon, PlusIcon } from '@heroicons/react/24/solid'
import { QuickActionIcon } from '@/components/home/QuickActionIcon'
import { HomeHeader } from '@/components/home/dashboard/HomeHeader'
import { HomeStatStrip, type HomeStatTile } from '@/components/home/dashboard/HomeStatStrip'
import { LabourSummaryCard } from '@/components/home/dashboard/LabourSummaryCard'
import { UnbookedBanner } from '@/components/home/dashboard/UnbookedBanner'
import { WhosOnTodayCard } from '@/components/home/dashboard/WhosOnTodayCard'
import { whosOnRows } from '@/components/home/dashboard/whosOnRows'
import { TASKS_SHOWN, TasksToDoCard } from '@/components/home/dashboard/TasksToDoCard'
import { WaitingForYouCard, type WaitingItem } from '@/components/home/dashboard/WaitingForYouCard'
import { canManageOrganizationCompliance, orgComplianceCounts, orgComplianceReminder } from '@/lib/canonical/orgCompliance'
import { useComplianceTodayKey, useOrgComplianceDocuments } from '@/components/settings/panels/InsuranceAccreditationsPanel'
import { QuickActionsCard } from '@/components/home/dashboard/QuickActionsCard'
import { GettingStartedCard } from '@/components/home/dashboard/GettingStartedCard'
import { homeQuickActionHintStorageKey } from '@/lib/canonical/homeQuickActions'
import { onboardingCardVisible, onboardingChecklist, onboardingTeamCount } from '@/lib/canonical/onboardingChecklist'
import { orMapNotLoaded } from '@/components/home/dashboard/MapNotLoaded'
import { UpNextCard } from '@/components/home/dashboard/UpNextCard'
import { useJobAccessAnswered, useJobListsAnswered } from '@/lib/stores/listsAnswered'
import { canViewSiteMap } from '@/lib/navigation/menuPermissions'

// Owner 24 Nov: a small site map card for admins, loaded on its own so Leaflet never slows Home's first paint.
const SiteMapHomeCard = dynamic(() => orMapNotLoaded(import('@/components/home/dashboard/SiteMapHomeCard')), {
  ssr: false,
  loading: () => (
    <section className="dash-card" aria-label="Site map">
      <p className="dash-empty">Loading map…</p>
    </section>
  ),
})
import { useAuthStore } from '@/lib/stores/authStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useTaskStore } from '@/lib/stores/taskStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { useMaterialProjectStore } from '@/lib/stores/materialProjectStore'
import {
  canBookWork,
  peopleManagementHref,
  canManageUsers,
  canViewDailyOverview,
  canViewWarnings,
  canViewWeeklyReports,
  hasAdminAccess,
  isAnnualLeaveFeatureEnabled,
  isOperativeMode,
} from '@/lib/permissions'
import {
  activeJobsCount,
  homePendingTasks,
  homeQuickActionChoices,
  homeQuickActionRemovable,
  homeTaskLimitBanner,
} from '@/lib/canonical'
import { jobAccessViewer } from '@/lib/access/bookingAccess'
import { worksListContext } from '@/lib/access/workAccess'
import { useDeadlineAssignedProjectIds } from '@/lib/deadlines/useDeadlineAssignedProjectIds'
import {
  activeProjectSubtitle,
  homeCountStorage,
  readRememberedHomeCount,
  shownHomeCount,
  writeRememberedHomeCount,
  type HomeCountKind,
} from '@/lib/home/homeLoadDisplay'
import { formatHomeDateLine } from '@/lib/ios-parity/londonTime'
import {
  computeHomeOverviewMetrics,
  DEFAULT_ADMIN_OVERVIEW_METRICS,
  HOME_OVERVIEW_CATALOG_TITLES,
  HOME_OVERVIEW_METRIC_IDS,
  HOME_OVERVIEW_PILL_TITLES,
  loadSavedOverviewMetrics,
  metricValue,
  saveOverviewMetrics,
  type HomeOverviewMetricID,
} from '@/lib/home/overviewMetrics'
import { upcomingDaySections } from '@/lib/home/upNext'
import { useOrgBankHolidays } from '@/components/annual-leave/useOrgBankHolidays'
import {
  loadSavedQuickActionOrder,
  quickActionMeta,
  saveQuickActionOrder,
} from '@/lib/home/quickActions'
import { withOrganizationSuperAdmin } from '@/lib/staff/activeOrganizationIdentity'
import { IosModal } from '@/components/ios/primitives'
import { activeOrgWarnings, generateOrgWarnings, qualificationExpiryOperatives, type WarningDecisionInputs } from '@/lib/warnings/generateOrgWarnings'
import { watchAcceptedBookingClashes, type AcceptedBookingClash } from '@/lib/warnings/acceptedClashStorage'
import { watchDismissedWarnings, type DismissedWarning } from '@/lib/warnings/dismissedWarningStorage'
import { watchResolvedWarningKeys } from '@/lib/warnings/warningResolutionStorage'
import { ORG_DATA_REFRESHED_EVENT } from '@/lib/stores/refreshOrgData'
import { warningScanLanes } from '@/lib/warnings/warningsScan'
import { loadOrganizationDetails, type OrganizationDetails } from '@/lib/settings/organizationSettings'
import { useLiveOrganizationDetails } from '@/lib/settings/useLiveOrganizationDetails'
import { mergeProjectsAndSmallWorks } from '@/lib/projects/workStatus'
import { shouldShowTeamOnboardingPrompt } from '@/lib/orgSetup/teamOnboarding'
import { useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { useSubcontractorStore } from '@/lib/stores/subcontractorStore'
import { watchSubcontractorBookings } from '@/lib/weekly-report/loadSubcontractorBookings'
import { plainErrorMessage } from '@/lib/errors/plainError'
import type { SubcontractorBookingRow } from '@/lib/weekly-report/weeklyReportData'
import { useDailyOverviewModel } from '@/lib/daily-overview/useDailyOverviewModel'
import { overviewFormatHours } from '@/lib/daily-overview/buildDailyOverview'
import { bookLabourList } from '@/lib/book-labour/bookLabourList'
import { dateFromDayKey } from '@/lib/ios-parity/londonTime'
import { warningBankHolidayRange } from '@/lib/warnings/warningLookahead'
import { filterTasksForView, getTaskDetailHref, resolveProjectName } from '@/lib/tasks/taskUtils'
import { useVisibleTasksState } from '@/lib/tasks/useVisibleTasks'
import { TASK_VISIBILITY_FAILED_MESSAGE } from '@/lib/tasks/taskVisibilityReady'
import { teamLeaveTab } from '@/lib/annualLeave/teamLeaveQueue'
import { getPendingHolidayApprovalsForUser, leaveDecisionInput, usersWithoutRequiredLineManager } from '@/lib/annualLeave/holidayApprovalUtils'
import { getOperativeModeUsers, matchesRosterSegment } from '@/lib/staff/userRosterUtils'
import { countUsersForTab, type ManageUsersTab } from '@/lib/staff/manageUsersUtils'
import { dailyOverviewMayPublish, payePaydayBanner } from '@/lib/canonical'

/** The stat-strip icon for a hero metric (the tile's look only; values and links are the hero's). */
function metricTileKind(id: HomeOverviewMetricID): HomeStatTile['kind'] {
  if (id === 'warnings') return 'warnings'
  if (id === 'tasksDueWeekPersonal') return 'tasksWeek'
  if (id === 'operativesOnSite' || id === 'managersOnSite') return 'people'
  if (id === 'operativesOnAL' || id === 'managersOnAL') return 'leave'
  return 'tasks'
}

function greetingName(firstName: string, email: string): string {
  const name = firstName.trim()
  if (name) return name
  return email.split('@')[0] || 'there'
}

export function HomeScreen() {
  const router = useRouter()
  const { user, organization } = useAuthStore()
  const { projects, smallWorks, loadProjects, loadSmallWorks, projectsLoadedOrgId, smallWorksLoadedOrgId } =
    useProjectStore()
  const { operatives, managers, loadOperatives, loadManagers, operativesLoadedOrgId, managersLoadedOrgId, error: operativesError } = useOperativeStore()
  const { users, userIdAliases, loadUsers, rosterLoadedOrgId, claimedEmails, error: usersError } = useOrgUserStore()
  const { bookings, loadBookings, loading: bookingsLoading, ready: bookingsReady, error: bookingsError } = useBookingStore()
  const {
    managerSiteBookings,
    loadManagerSiteBookings,
    loading: managerBookingsLoading,
    error: managerBookingsError,
  } = useManagerScheduleStore()
  const { tasks, loadTasks, tasksLoadedOrgId } = useTaskStore()
  // Rulebook 1.91.0 §34 decision A: the task figures and list count the tasks this person may see (as the Tasks page).
  const { tasks: visibleTasks, ready: visibleTasksReady, phase: visibleTasksPhase, retry: retryVisibleTasks } = useVisibleTasksState(null, {
    load: false,
  })
  const {
    bookings: holidays,
    loadBookings: loadHolidays,
    loadedOrgId: holidaysLoadedOrgId,
    loading: holidaysLoading,
    error: holidaysError,
  } = useHolidayStore()
  const { subcontractors, loadSubcontractors, loading: subcontractorsLoading } = useSubcontractorStore()
  const { materials, sendRecords, loadAllMaterials, loadSendRecords } = useMaterialProjectStore()
  const [customise, setCustomise] = useState(false)
  const [metricsOpen, setMetricsOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [hint, setHint] = useState(false)
  const [metricIds, setMetricIds] = useState<HomeOverviewMetricID[]>(DEFAULT_ADMIN_OVERVIEW_METRICS)
  const [actionIds, setActionIds] = useState<string[]>([])
  // Moves on at the organisation's midnight and on tab focus, so a tab left open overnight counts today.
  const homeTimeZone = useOrganizationTimeZone()
  const homeDayKey = useOrganizationDayKey(homeTimeZone)
  const deadlineAssignedProjectIds = useDeadlineAssignedProjectIds()
  // The live settings: a cut-off, warning setting or payment run changed elsewhere counts here at once, as on Warnings.
  // What is read once stands in until the live document is here.
  const liveDetails = useLiveOrganizationDetails(organization?.id)
  const [readDetails, setReadDetails] = useState<OrganizationDetails | null>(null)
  const orgDetails = liveDetails ?? readDetails
  // Also at the material order cut-off, when "Material order not placed" begins (as Warnings).
  const homeClockKey = useWarningClockKey(homeTimeZone, orgDetails?.materialCutOff)
  const now = useMemo(() => new Date(), [homeDayKey, homeClockKey]) // eslint-disable-line react-hooks/exhaustive-deps -- new instant per organisation day and at the cut-off
  const [managerBookingsSettled, setManagerBookingsSettled] = useState(false)
  const [materialsSettled, setMaterialsSettled] = useState(false)
  const [sendRecordsSettled, setSendRecordsSettled] = useState(false)
  // Approvals and removals from any device, so the tile counts what the Warnings page lists.
  const [warningDecisions, setWarningDecisions] = useState<(WarningDecisionInputs & { orgId: string }) | null>(null)
  const managerSawLoad = useRef(false)

  const displayUser = user
  const pauseHomeLoads = shouldShowTeamOnboardingPrompt(
    organization?.teamOnboarding,
    Boolean(displayUser?.permissions.adminAccess || displayUser?.isSuperAdmin),
    organization?.id
  )

  const seeWarningsTile = canViewWarnings(displayUser)
  // Owner decisions 3 and 4 (5 Nov 2026): the team panels (ring, Who's on today, today's hours) are for admins only,
  // and only admins load subcontractor bookings on Home. Paused with the other Home loads during team onboarding.
  const teamPanels = hasAdminAccess(displayUser) && !isOperativeMode(displayUser) && !pauseHomeLoads
  const [subcontractorBookings, setSubcontractorBookings] = useState<SubcontractorBookingRow[]>([])
  const [subcontractorBookingsOrgId, setSubcontractorBookingsOrgId] = useState('')
  const [subcontractorBookingsError, setSubcontractorBookingsError] = useState<string | null>(null)

  // First paint: the collections the tiles and quick actions read.
  useEffect(() => {
    const orgId = organization?.id
    if (!orgId || pauseHomeLoads) return
    let cancelled = false
    loadProjects(orgId)
    loadSmallWorks(orgId)
    loadOperatives(orgId)
    loadManagers(orgId)
    loadUsers(orgId)
    loadBookings(orgId)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- "settled" follows the manager store's in-flight flag, read right after the load starts
    setManagerBookingsSettled(false)
    managerSawLoad.current = false
    loadManagerSiteBookings(orgId)
    const managerInFlight = useManagerScheduleStore.getState().loading
    managerSawLoad.current = managerInFlight
    if (!managerInFlight) setManagerBookingsSettled(true)
    loadTasks(orgId)
    loadOrganizationDetails(orgId).then(setReadDetails).catch(() => setReadDetails(null))
    const t = window.setTimeout(() => loadHolidays(orgId), 400)
    const onRefreshed = () => {
      loadOrganizationDetails(orgId, { fromServer: true, allowCacheFallback: true })
        .then((details) => {
          if (!cancelled && details) setReadDetails(details)
        })
        .catch(() => {})
    }
    window.addEventListener(ORG_DATA_REFRESHED_EVENT, onRefreshed)
    return () => {
      cancelled = true
      window.clearTimeout(t)
      window.removeEventListener(ORG_DATA_REFRESHED_EVENT, onRefreshed)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- zustand loaders are stable
  }, [organization?.id, pauseHomeLoads])

  // The warnings tile only: materials, send records and warning decisions. Someone who cannot
  // see warnings never downloads them; everyone else gets them after first paint.
  useEffect(() => {
    const orgId = organization?.id
    if (!orgId || pauseHomeLoads || !seeWarningsTile) return
    let cancelled = false
    // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): the warning count listens to resolutions, accepted clashes and dismissed
    // warnings, so an approval or dismissal on any platform updates the tile without reopening Home.
    let resolvedKeys: string[] | null = null
    let acceptedClashes: AcceptedBookingClash[] | null = null
    let dismissed: DismissedWarning[] | null = null
    const publish = () => {
      if (cancelled || !resolvedKeys || !acceptedClashes || !dismissed) return
      setWarningDecisions({
        orgId,
        resolvedKeys,
        acceptedClashes,
        dismissedQualificationKeys: new Set(dismissed.map((warning) => warning.dismissKey)),
      })
    }
    const stops: Array<() => void> = []
    const deferred = window.setTimeout(() => {
      if (cancelled) return
      // The stores keep the reason of a read that failed; nothing here waits for it.
      void loadAllMaterials(orgId).catch(() => undefined).finally(() => {
        if (!cancelled) setMaterialsSettled(true)
      })
      void loadSendRecords(orgId).catch(() => undefined).finally(() => {
        if (!cancelled) setSendRecordsSettled(true)
      })
      stops.push(
        watchResolvedWarningKeys(orgId, (keys) => {
          resolvedKeys = keys
          publish()
        }),
        watchAcceptedBookingClashes(orgId, (rows) => {
          acceptedClashes = rows
          publish()
        }),
        watchDismissedWarnings(orgId, (rows) => {
          dismissed = rows
          publish()
        })
      )
    }, 600)
    return () => {
      cancelled = true
      window.clearTimeout(deferred)
      for (const stop of stops) stop()
      // Not settled again until the next run's reads finish (reset here, not in the next run's body).
      setMaterialsSettled(false)
      setSendRecordsSettled(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- zustand loaders are stable
  }, [organization?.id, pauseHomeLoads, seeWarningsTile])

  // Admins only (owner decision 4): the existing subcontractor listeners Daily Overview uses (rulebook 1.9.0 §1), so
  // "Who's on today" and today's hours include subcontractors exactly as Daily Overview does.
  useEffect(() => {
    const orgId = organization?.id
    if (!orgId || !teamPanels) return
    void loadSubcontractors(orgId).catch(() => undefined)
    const stop = watchSubcontractorBookings(
      orgId,
      (rows) => {
        setSubcontractorBookings(rows)
        setSubcontractorBookingsError(null)
        setSubcontractorBookingsOrgId(orgId)
      },
      // The rows shown stay: a list that could not be read is not "none booked".
      (error) => {
        setSubcontractorBookingsError(plainErrorMessage(error, 'Failed to load bookings'))
        setSubcontractorBookingsOrgId(orgId)
      }
    )
    return () => {
      stop()
      // The rows belong to this listener: clear them when it stops (not in the next run's body).
      setSubcontractorBookings([])
      setSubcontractorBookingsError(null)
      setSubcontractorBookingsOrgId('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- zustand loaders are stable
  }, [organization?.id, teamPanels])

  useEffect(() => {
    if (managerBookingsLoading) {
      managerSawLoad.current = true
      return
    }
    if (managerSawLoad.current) setManagerBookingsSettled(true)
  }, [managerBookingsLoading])

  useEffect(() => {
    if (!user) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this person's saved Home layout from localStorage
    setMetricIds(loadSavedOverviewMetrics(user.id))
    setActionIds(loadSavedQuickActionOrder(user.id, displayUser || user))
    try {
      setHint(!localStorage.getItem(homeQuickActionHintStorageKey(user.id)))
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- displayUser is derived from user.id
  }, [user?.id, users])

  const merged = useMemo(() => mergeProjectsAndSmallWorks(projects, smallWorks), [projects, smallWorks])
  // Rulebook 1.21.0 §21 (`activeJobsCount`): the jobs the Projects and Small works lists show under Active for this
  // viewer (`visibleJobs`, hide lists applied; operatives: bookings, tasks and deadlines), on the organisation's day.
  const liveCount = activeJobsCount(
    merged,
    jobAccessViewer(displayUser),
    worksListContext({
      operatives,
      managers: managers ?? [],
      bookings,
      managerBookings: managerSiteBookings,
      tasks,
      deadlineAssignedProjectIds,
    }),
    homeDayKey,
    homeTimeZone
  )
  const operative = isOperativeMode(displayUser)
  const admin = hasAdminAccess(displayUser)
  const seeWarnings = canViewWarnings(displayUser)

  // Rulebook 1.53.0 (B7): today's bank holidays, so "on annual leave" never counts a bank holiday inside a leave record.
  // Review of #551 (item 3): the range is the warning scan's (`warningBankHolidayRange`, as the Warnings page), so the
  // badge and Warnings agree around New Year (a Full week from Monday 28 December); it always includes today.
  const homeBankRange = useMemo(() => {
    const details = orgDetails && orgDetails.id === organization?.id ? orgDetails : null
    return warningBankHolidayRange(now, details?.warningDetection ?? null, details?.invoicing ?? null, homeTimeZone)
  }, [now, orgDetails, organization?.id, homeTimeZone])
  const homeBank = useOrgBankHolidays(homeBankRange.start, homeBankRange.end)
  const homeBankDayKeys = useMemo(() => homeBank.holidays.map((holiday) => holiday.date), [homeBank.holidays])
  const metrics = useMemo(
    () =>
      computeHomeOverviewMetrics({
        tasks: visibleTasks,
        userId: displayUser?.id,
        userEmail: displayUser?.email,
        operatives,
        managers: managers ?? [],
        bookings,
        managerBookings: managerSiteBookings,
        holidays,
        organizationUsers: users,
        userIdAliases,
        liveProjectCount: liveCount,
        timeZone: homeTimeZone,
        now,
        // Rulebook 1.33.0 §6: on site / on leave are the viewer's Daily Overview people (a manager's own team).
        scope: orgDailyOverviewScope({
          viewer: jobAccessViewer(displayUser),
          users,
          userIdAliases,
          operatives,
          enforcedReads: enforcedReadsFor(),
        }),
        bankHolidayDayKeys: homeBankDayKeys,
      }),
    [visibleTasks, displayUser, operatives, managers, bookings, managerSiteBookings, holidays, users, userIdAliases, liveCount, homeTimeZone, now, homeBankDayKeys]
  )

  const orgId = organization?.id || ''
  const jobsAnswered = useJobListsAnswered(orgId, 'projects', 'smallWorks')
  const projectsReady = Boolean(orgId) && projectsLoadedOrgId === orgId && smallWorksLoadedOrgId === orgId
  // Which jobs count is decided by the lists and the bookings too: before them an operative's figure would be 0.
  const jobAccessAnswered = useJobAccessAnswered(orgId)
  const projectCountReady = projectsReady && jobAccessAnswered
  // Review of #458: a manager's task figures wait until the visible list can be trusted (jobs, rows, server roster).
  const tasksReady = Boolean(orgId) && tasksLoadedOrgId === orgId && visibleTasksReady
  const warningLanes = warningScanLanes({
    detectionReady: Boolean(orgId) && orgDetails?.id === orgId,
    bookingsReady: bookingsReady && !bookingsLoading,
    managerReady: managerBookingsSettled && !managerBookingsLoading,
    rosterReady: Boolean(orgId) && rosterLoadedOrgId === orgId,
    operativesReady: Boolean(orgId) && operativesLoadedOrgId === orgId,
    projectsReady,
    holidaysReady: Boolean(orgId) && holidaysLoadedOrgId === orgId,
    materialsReady: materialsSettled,
    sendRecordsReady: sendRecordsSettled,
  })
  const warningInputsReady = warningLanes.unbooked
  const materialWarningsReady = warningLanes.materials
  const countStorage = homeCountStorage()
  const remembered = (kind: HomeCountKind) => readRememberedHomeCount(countStorage, kind, orgId)

  const decisions = warningDecisions?.orgId === orgId ? warningDecisions : null
  const liveWarningCount = useMemo(() => {
    // Review of #551 (item 1): the badge waits for the bank holidays too (a failed fetch is loaded with none).
    if (!seeWarnings || !warningInputsReady || !decisions || !homeBank.loaded) return null
    try {
      const generated = generateOrgWarnings({
        // Rulebook 1.10.0 §17: restricted managers see only their jobs and people (`warningScopeFor`).
        viewer: webJobAccessViewer(useAuthStore.getState().user),
        enforcedReads: enforcedReadsFor(),
        bookings,
        managerSiteBookings,
        operatives,
        // Rulebook 1.53.0 (B5): `managers` rows, so the Home badge counts the same warnings as the Warnings page.
        managers: managers ?? [],
        users,
        userIdAliases,
        projects: merged,
        holidays,
        materials: materialWarningsReady ? materials : [],
        sendRecords: materialWarningsReady ? sendRecords : [],
        orgDetails,
        referenceDate: now,
        // Rulebook 1.120.0 §5 (item 6): the region's bank holidays (this year and next), as on the Warnings page.
        bankHolidayDayKeys: homeBankDayKeys,
      })
      return activeOrgWarnings(generated, decisions).coreCount
    } catch {
      return null
    }
  }, [
    seeWarnings,
    warningInputsReady,
    homeBank.loaded,
    decisions,
    userIdAliases,
    materialWarningsReady,
    bookings,
    managerSiteBookings,
    operatives,
    managers,
    users,
    merged,
    holidays,
    materials,
    sendRecords,
    orgDetails,
    now,
    homeBankDayKeys,
  ])

  const shownMetrics: HomeOverviewMetricID[] = operative
    ? ['tasksDueTodayPersonal', 'tasksDueWeekPersonal']
    : admin
      ? metricIds
      : ['tasksDueTodayPersonal', 'tasksDueWeekPersonal', 'outstandingTasksAllUsers']

  // Rulebook 1.126.0 §23 (owner 16 Dec, the iPhone's count): own open tasks, plus an operative's expiring qualifications
  // or the leave requests an admin or manager may decide.
  const pendingTasks = useMemo(
    () =>
      homePendingTasks({
        user: displayUser,
        viewer: { id: displayUser?.id, email: displayUser?.email },
        roster: (displayUser && !users.some((row) => row.id === displayUser.id) ? [displayUser, ...users] : users).map((row) => ({
          id: row.id,
          email: row.email,
          formerUserIds: row.formerUserIds ?? [],
        })),
        operatives,
        managers: managers ?? [],
        tasks,
        leave: displayUser ? leaveDecisionInput(holidays, displayUser, users) : null,
        qualifications: {
          referenceIso: now.toISOString(),
          timeZone: homeTimeZone,
          operatives: qualificationExpiryOperatives(operatives),
        },
      }).count,
    [displayUser, users, operatives, managers, tasks, holidays, now, homeTimeZone]
  )
  const pendingReady =
    tasksReady &&
    operativesLoadedOrgId === orgId &&
    managersLoadedOrgId === orgId &&
    rosterLoadedOrgId === orgId &&
    (operative || holidaysLoadedOrgId === orgId)
  // Rulebook 1.126.0 §34 (owner 16 Dec): admins are told when a job holds 500 tasks.
  const taskLimitBanner = useMemo(
    () => (tasksReady && projectsReady ? homeTaskLimitBanner({ user: displayUser, jobs: merged, tasks }) : null),
    [tasksReady, projectsReady, displayUser, merged, tasks]
  )
  const warningCount = shownHomeCount(liveWarningCount, remembered('warnings'))
  const projectCount = shownHomeCount(projectCountReady ? liveCount : null, remembered('projects'))
  const tasksToday = shownHomeCount(tasksReady ? metrics.tasksDueToday : null, remembered('tasksToday'))
  const tasksWeek = shownHomeCount(tasksReady ? metrics.tasksDueThisWeek : null, remembered('tasksWeek'))
  const tasksPending = shownHomeCount(pendingReady ? pendingTasks : null, remembered('tasksPending'))

  useEffect(() => {
    if (!orgId || liveWarningCount == null) return
    writeRememberedHomeCount(countStorage, 'warnings', orgId, liveWarningCount)
  }, [orgId, liveWarningCount, countStorage])

  useEffect(() => {
    if (!orgId || !projectCountReady) return
    writeRememberedHomeCount(countStorage, 'projects', orgId, liveCount)
  }, [orgId, projectCountReady, liveCount, countStorage])

  useEffect(() => {
    if (!orgId || !tasksReady) return
    writeRememberedHomeCount(countStorage, 'tasksToday', orgId, metrics.tasksDueToday)
    writeRememberedHomeCount(countStorage, 'tasksWeek', orgId, metrics.tasksDueThisWeek)
  }, [orgId, tasksReady, metrics.tasksDueToday, metrics.tasksDueThisWeek, countStorage])

  useEffect(() => {
    if (!orgId || !pendingReady) return
    writeRememberedHomeCount(countStorage, 'tasksPending', orgId, pendingTasks)
  }, [orgId, pendingReady, pendingTasks, countStorage])

  const metricDisplay = (id: HomeOverviewMetricID) => {
    if (id === 'warnings') return warningCount == null ? '…' : warningCount
    if (id === 'tasksDueTodayPersonal') return tasksToday == null ? '…' : tasksToday
    if (id === 'tasksDueWeekPersonal') return tasksWeek == null ? '…' : tasksWeek
    if (id === 'outstandingTasksAllUsers') return tasksReady ? metrics.outstandingTasksAllUsers : '…'
    if (!bookingsReady || bookingsLoading) return '…'
    return metricValue(id, metrics, warningCount ?? 0)
  }
  const upNext = useMemo(
    () =>
      // Rulebook 1.53.0 §23: which bookings and in which order is `homeUpNextRows` (every id the viewer goes by,
      // organisation-zone days, today's bookings kept all day); each start is read under that day's working hours.
      upcomingDaySections({
        now,
        timeZone: homeTimeZone,
        viewer: displayUser,
        userIdAliases,
        operatives,
        bookings,
        managerBookings: managerSiteBookings,
        allProjects: merged,
        organizationUsers: users,
        policyState: orgDetails?.id === orgId ? orgDetails.payrollTimePolicyState : null,
      }),
    [now, homeTimeZone, displayUser, userIdAliases, operatives, bookings, managerSiteBookings, merged, users, orgDetails, orgId]
  )

  // ---- Team panels (admins): Daily Overview's own model for today (owner decisions 3, 5, 7, 10). ----
  const todayStart = useMemo(() => dateFromDayKey(homeDayKey, homeTimeZone), [homeDayKey, homeTimeZone])
  const {
    model: todayModel,
    settingsLoaded,
    companyLeave: todayCompanyLeave,
    bankHolidaysLoaded: todayBankHolidaysLoaded,
  } = useDailyOverviewModel({
    day: todayStart,
    today: now,
    timeZone: homeTimeZone,
    subcontractorBookings,
    subcontractors,
    enabled: teamPanels,
  })
  const holidaysReady = Boolean(orgId) && holidaysLoadedOrgId === orgId && !holidaysLoading
  const rosterReady = Boolean(orgId) && rosterLoadedOrgId === orgId
  const operativesReady = Boolean(orgId) && operativesLoadedOrgId === orgId
  const bookingsSettled = bookingsReady && !bookingsLoading
  const managerSettled = managerBookingsSettled && !managerBookingsLoading
  const upNextAnswered = (Boolean(bookingsError) || (bookingsReady && !bookingsLoading)) && managerSettled && jobsAnswered
  // Like Daily Overview's first paint: nothing is shown until every source it reads has loaded for this organisation,
  // so the ring and table never flash a half-loaded day (subcontractors included for admins).
  const teamReady =
    teamPanels &&
    settingsLoaded &&
    bookingsSettled &&
    managerSettled &&
    holidaysReady &&
    rosterReady &&
    operativesReady &&
    projectsReady &&
    subcontractorBookingsOrgId === orgId &&
    !subcontractorsLoading
  const unbookedReady =
    teamReady &&
    todayBankHolidaysLoaded &&
    dailyOverviewMayPublish({
      bookingsLoading,
      bookingCount: bookings.length,
      managerLoading: managerBookingsLoading,
      managerBookingCount: managerSiteBookings.length,
    })
  const shownToday = teamReady && todayModel ? todayModel : null
  const whosOn = useMemo(
    () =>
      shownToday
        ? whosOnRows({
            model: shownToday,
            unbookedReady,
            users,
            userIdAliases,
          })
        : null,
    [shownToday, unbookedReady, users, userIdAliases]
  )

  // ---- Unbooked banner (admins and managers): the Book labour list itself (owner decision 3). ----
  const liveOrganization = useOrganizationDocument()
  const bannerViewer = canBookWork(displayUser) && !pauseHomeLoads
  const bookLabour = useMemo(
    () =>
      bannerViewer
        ? bookLabourList({
            organizationId: orgId,
            viewer: useAuthStore.getState().user,
            enforcedReads: enforcedReadsFor(),
            dayKey: homeDayKey,
            timeZone: homeTimeZone,
            users,
            rosterLoadedOrgId,
            usersError,
            userIdAliases,
            operatives,
            bookings,
            managerSiteBookings,
            holidays,
            projects,
            smallWorks,
            liveDetails,
            // Rulebook 1.120.0 §5 (item 6): nobody is unbooked on a bank holiday, as Book labour and Warnings.
            bankHolidayDayKeys: homeBankDayKeys,
            sources: {
              organization: {
                ready: Boolean(liveDetails) && liveOrganization.loaded,
                error: liveOrganization.organizationId === orgId ? liveOrganization.error : null,
              },
              operatives: { ready: operativesReady, error: operativesError },
              bookings: { ready: bookingsSettled, error: bookingsError },
              managerBookings: { ready: managerSettled, error: managerBookingsError },
              // Review of #551 (item 1): leave and the region's bank holidays together.
              holidays: { ready: holidaysReady && homeBank.loaded, error: holidaysError },
              jobs: { ready: projectsReady },
            },
          })
        : null,
    [
      bannerViewer,
      orgId,
      homeDayKey,
      homeTimeZone,
      homeBankDayKeys,
      homeBank.loaded,
      users,
      rosterLoadedOrgId,
      usersError,
      userIdAliases,
      operatives,
      bookings,
      managerSiteBookings,
      holidays,
      projects,
      smallWorks,
      liveDetails,
      liveOrganization.loaded,
      liveOrganization.organizationId,
      liveOrganization.error,
      operativesReady,
      operativesError,
      bookingsSettled,
      bookingsError,
      managerSettled,
      managerBookingsError,
      holidaysReady,
      holidaysError,
      projectsReady,
    ]
  )
  // "N people have nothing booked": the Book labour people with nothing booked (a half-day leave row is partly booked).
  const unbookedCount =
    bookLabour && bookLabour.phase === 'ready' ? bookLabour.candidates.filter((person) => !person.leaveCover).length : 0

  // ---- Tasks: the Tasks page's "To do" list (owner decision 9). ----
  const taskRows = useMemo(() => {
    if (!tasksReady) return null
    const list = filterTasksForView(visibleTasks, 'todo', displayUser, operatives, managers ?? [], !operative)
    // Only the rows the card shows are resolved; `total` is the whole "To do" list.
    const rows = list.slice(0, TASKS_SHOWN).map((task) => {
      const projectName = resolveProjectName(task, projects, smallWorks)
      return {
        id: task.id,
        title: task.title,
        subtitle: `${projectName}${task.details ? ` · ${task.details}` : ''}`,
        status: task.status,
        href: getTaskDetailHref(task, projects, smallWorks),
      }
    })
    return { rows, total: list.length }
  }, [tasksReady, visibleTasks, displayUser, operatives, managers, operative, projects, smallWorks])

  // Rulebook 1.83.0 §31: one listener on the compliance document, admins only (the rules refuse everyone else).
  const complianceAllowed = Boolean(displayUser) && canManageOrganizationCompliance(displayUser) && !pauseHomeLoads
  const { documents: complianceDocuments } = useOrgComplianceDocuments(complianceAllowed)
  const complianceTodayKey = useComplianceTodayKey()
  const complianceReminder = useMemo(
    () => (complianceAllowed ? orgComplianceReminder(orgComplianceCounts(complianceDocuments, complianceTodayKey)) : null),
    [complianceAllowed, complianceDocuments, complianceTodayKey]
  )

  // Rulebook 1.85.0 §33: the Getting started card (admins; `onboardingChecklist` over what Home already loads).
  const onboarding = useMemo(() => {
    if (!displayUser || pauseHomeLoads || !orgId) return null
    // The same admin rule as iOS (`canManageOrganizationCompliance`: admin level, a stray operative flag ignored).
    const viewerIsAdmin = canManageOrganizationCompliance(displayUser)
    if (!viewerIsAdmin) return null
    const orgData = liveOrganization.organizationId === orgId && liveOrganization.loaded && !liveOrganization.error ? liveOrganization.data : null
    if (!orgData) return null
    const checklist = onboardingChecklist(orgData, {
      people: onboardingTeamCount({
        roster: rosterReady ? users : null,
        creatorUserId: (orgData as Record<string, unknown>).creatorUserId,
        userIdAliases,
      }),
      pendingInvites: rosterReady ? 0 : null,
      jobs: projectsReady ? projects.length + smallWorks.length : null,
      complianceDocuments: complianceAllowed && complianceDocuments ? orgComplianceCounts(complianceDocuments, complianceTodayKey).total : null,
    })
    return onboardingCardVisible({ checklist, viewerIsAdmin, org: orgData }) ? checklist : null
  }, [
    displayUser,
    pauseHomeLoads,
    orgId,
    liveOrganization.organizationId,
    liveOrganization.loaded,
    liveOrganization.error,
    liveOrganization.data,
    rosterReady,
    users,
    userIdAliases,
    projectsReady,
    projects,
    smallWorks,
    complianceAllowed,
    complianceDocuments,
    complianceTodayKey,
  ])

  // ---- Waiting for you (owner decision 12): only items whose data Home already has. ----
  const waitingItems = useMemo<WaitingItem[]>(() => {
    if (!displayUser || pauseHomeLoads) return []
    const items: WaitingItem[] = []
    const adminViewer = hasAdminAccess(displayUser) && !isOperativeMode(displayUser)
    if (!isOperativeMode(displayUser) && isAnnualLeaveFeatureEnabled(displayUser) && holidaysReady && rosterReady && operativesReady) {
      // `leaveDecisionQueue`: the list on Annual leave → Team for viewers who have that tab, else the approvals list on
      // the Tasks page, so a line manager without the Team tab still gets a link that shows exactly these requests.
      // Rulebook 1.40.0 `annualLeaveTeamTabVisible`: every line manager has the Team tab now (not the Operatives toggle).
      const teamTab = teamLeaveTab(displayUser, users, operatives)
      const queue = getPendingHolidayApprovalsForUser(holidays, displayUser, users, operatives)
      if (queue.length > 0) {
        items.push({
          key: 'leave',
          label: queue.length === 1 ? 'Leave request to decide' : 'Leave requests to decide',
          detail: teamTab ? 'Annual leave → Team' : 'Tasks → Approvals',
          count: queue.length,
          href: teamTab ? '/dashboard/annual-leave?tab=team' : '/dashboard/tasks',
        })
      }
    }
    if (adminViewer && rosterReady) {
      const missing = usersWithoutRequiredLineManager(users, claimedEmails)
      if (missing.length > 0) {
        items.push({
          key: 'line-manager',
          label: missing.length === 1 ? 'Person missing a line manager' : 'People missing a line manager',
          detail: 'Manage users',
          count: missing.length,
          href: '/dashboard/settings/users',
        })
      }
    }
    if (adminViewer) {
      const payday = payePaydayBanner({
        organization: liveOrganization.organizationId === orgId ? liveOrganization.data : null,
        loaded: liveOrganization.organizationId === orgId && liveOrganization.loaded && !liveOrganization.error,
        viewerIsAdmin: true,
      })
      if (payday) {
        items.push({ key: 'paye-payday', label: 'PAYE payday not set', detail: payday, count: null, href: '/dashboard/settings/payment-runs' })
      }
    }
    // Rulebook 1.83.0 §31: insurance & accreditation certificates expired or expiring within 30 days (admins only;
    // `orgComplianceReminder` over the one status rule).
    if (complianceReminder) {
      items.push({
        key: 'compliance',
        label: complianceReminder.title,
        detail: `${complianceReminder.detail} · Settings → Insurance & accreditations`,
        count: complianceReminder.count,
        href: '/dashboard/settings/insurance-accreditations',
      })
    }
    const peopleHref = peopleManagementHref(displayUser)
    if (peopleHref && rosterReady) {
      // The Pending rows of the page this viewer manages people on: admins Manage users (every tab); an Operatives
      // manager the Operatives page (owner 17 Nov: one page), whose rows are `getOperativeModeUsers`.
      const admin = canManageUsers(displayUser)
      const tabs: ManageUsersTab[] = ['admins', 'managers', 'operatives']
      const pending = admin
        ? tabs.reduce((sum, tab) => sum + countUsersForTab(users, tab, 'pending', claimedEmails), 0)
        : getOperativeModeUsers(users, claimedEmails).filter((member) => matchesRosterSegment(member, 'pending')).length
      if (pending > 0) {
        items.push({
          key: 'invites',
          label: pending === 1 ? 'Pending invite' : 'Pending invites',
          detail: admin ? 'Not signed up yet · Manage users → Pending' : 'Not signed up yet · Manage operatives → Pending',
          count: pending,
          href: peopleHref,
        })
      }
    }
    return items
  }, [
    displayUser,
    pauseHomeLoads,
    holidaysReady,
    rosterReady,
    operativesReady,
    users,
    operatives,
    holidays,
    liveOrganization.organizationId,
    liveOrganization.data,
    liveOrganization.loaded,
    liveOrganization.error,
    orgId,
    claimedEmails,
    complianceReminder,
  ])

  if (!displayUser || !user) return null

  // Rulebook 1.126.0 §38: the tiles this person may add.
  const eligibleAdd = homeQuickActionChoices(withOrganizationSuperAdmin(displayUser)).filter((id) => !actionIds.includes(id))

  const persistActions = (ids: string[]) => {
    setActionIds(ids)
    saveQuickActionOrder(user.id, ids)
  }

  const showBook = canBookWork(displayUser)
  const showDaily = canViewDailyOverview(displayUser)
  const showWeekly = canViewWeeklyReports(displayUser)

  // The stat strip is the old hero's tiles (same metrics, values and links per role), plus the old Warnings card when
  // the viewer sees warnings and it is not already one of their metrics.
  const metricRoute = (id: HomeOverviewMetricID) => {
    const title = HOME_OVERVIEW_PILL_TITLES[id]
    if (title.startsWith('Tasks') || title.startsWith('Open')) router.push('/dashboard/tasks')
    else if (title === 'Warnings') router.push('/dashboard/warnings')
    else if (title.includes('AL')) router.push('/dashboard/annual-leave')
    else router.push('/dashboard/daily-overview')
  }
  const statTiles: HomeStatTile[] = operative
    ? [
        { id: 'today', label: 'Tasks Due Today', value: tasksToday == null ? '…' : tasksToday, kind: 'tasks', onClick: () => router.push('/dashboard/tasks') },
        { id: 'week', label: 'Tasks Due This Week', value: tasksWeek == null ? '…' : tasksWeek, kind: 'tasksWeek', onClick: () => router.push('/dashboard/tasks') },
        { id: 'overdue', label: 'My Tasks Overdue', value: tasksReady ? metrics.tasksOverdue : '…', kind: 'tasks', onClick: () => router.push('/dashboard/tasks') },
      ]
    : shownMetrics.map((id) => ({
        id,
        label: HOME_OVERVIEW_PILL_TITLES[id],
        value: metricDisplay(id),
        kind: metricTileKind(id),
        onClick: () => metricRoute(id),
      }))
  if (seeWarnings && !(!operative && shownMetrics.includes('warnings'))) {
    statTiles.push({
      id: 'warnings-card',
      label: warningCount == null ? 'Warnings' : 'Active warnings',
      value: warningCount == null ? 'Scanning…' : warningCount === 0 ? 'All clear' : warningCount,
      kind: 'warnings',
      onClick: () => router.push('/dashboard/warnings'),
    })
  }

  const quickActions = actionIds
    .map((id) => quickActionMeta(id, displayUser, organization?.settings))
    .filter((m): m is NonNullable<typeof m> => Boolean(m))
    .map((meta) => ({ id: meta.id, title: meta.title.replace(/\n/g, ' '), href: meta.href, icon: meta.icon, removable: homeQuickActionRemovable(meta.id, displayUser) }))

  const banner = bannerViewer ? <UnbookedBanner count={unbookedCount} standalone={!teamPanels} /> : null
  const hoursLabel = shownToday
    ? `Overtime ${shownToday.overtimeMultiplier}×${
        shownToday.overtimeBreakHours > 0 ? ` − ${overviewFormatHours(shownToday.overtimeBreakHours)}h break` : ''
      }`
    : 'Overtime'

  return (
    <div className="dash-home">
      <HomeHeader
        greeting={`Hi, ${greetingName(displayUser.firstName, displayUser.email)}`}
        dateLine={formatHomeDateLine(now)}
        subtitle={activeProjectSubtitle(projectCount)}
        onCustomise={admin ? () => setMetricsOpen(true) : undefined}
        onDailyOverview={showDaily ? () => router.push('/dashboard/daily-overview') : undefined}
        onWeeklyReport={showWeekly ? () => router.push('/dashboard/weekly-report') : undefined}
        onBookLabour={showBook ? () => router.push('/dashboard/book-labour') : undefined}
      />

      {onboarding ? (
        <div className="dash-row single">
          <GettingStartedCard checklist={onboarding} organizationId={orgId} userId={user.id} />
        </div>
      ) : null}

      {taskLimitBanner ? (
        <div className="dash-alert" role="alert">
          <ExclamationTriangleIcon aria-hidden />
          <div>
            <b>{taskLimitBanner.title}</b>
            {taskLimitBanner.rows.map((row) => (
              <p key={row.jobId}>{row.text}</p>
            ))}
            {taskLimitBanner.moreText ? <p>{taskLimitBanner.moreText}</p> : null}
          </div>
        </div>
      ) : null}

      {teamPanels ? (
        <div className="dash-row">
          <LabourSummaryCard
            activeProjects={projectCount == null ? '…' : String(projectCount)}
            hoursBooked={shownToday ? `${shownToday.labourHoursText}h` : '…'}
            overtimeHours={shownToday ? `${shownToday.overtimeWorkedHoursText}h` : '…'}
            overtimeLabel={hoursLabel}
            counts={
              shownToday && unbookedReady
                ? { booked: shownToday.bookedPeopleCount, unbooked: shownToday.unbookedCount, onLeave: shownToday.holidays.length }
                : null
            }
            banner={banner}
          />
          <div className="dash-col">
            <HomeStatStrip tiles={statTiles} />
            <WhosOnTodayCard rows={whosOn} failed={subcontractorBookingsError} />
          </div>
        </div>
      ) : (
        <div className="dash-col">
          <HomeStatStrip tiles={statTiles} />
          {banner}
        </div>
      )}

      {teamPanels && canViewSiteMap(displayUser) ? (
        <div className="dash-row single">
          <SiteMapHomeCard model={shownToday} companyLeave={shownToday ? todayCompanyLeave : null} dayKey={homeDayKey} timeZone={homeTimeZone} />
        </div>
      ) : null}

      <div className={waitingItems.length > 0 ? 'dash-row' : 'dash-row single'}>
        <TasksToDoCard
          pending={tasksPending == null ? '…' : String(tasksPending)}
          rows={taskRows?.rows ?? null}
          total={taskRows?.total ?? 0}
          failed={visibleTasksPhase === 'failed' ? { message: TASK_VISIBILITY_FAILED_MESSAGE, onRetry: retryVisibleTasks } : null}
        />
        <WaitingForYouCard items={waitingItems} />
      </div>

      <div className="dash-row bottom">
        <QuickActionsCard
          actions={quickActions}
          customise={customise}
          showHint={hint}
          onToggleCustomise={() => setCustomise((v) => !v)}
          onDismissHint={() => {
            setHint(false)
            try {
              localStorage.setItem(homeQuickActionHintStorageKey(user.id), '1')
            } catch {
              /* storage is full or blocked: the hint is back at the next visit */
            }
          }}
          onRemove={(id) => persistActions(actionIds.filter((x) => x !== id))}
          onAdd={() => setAddOpen(true)}
        />
        <UpNextCard sections={upNext} showMaintenance={!operative} loading={!upNextAnswered} />
      </div>

      {metricsOpen ? (
        <IosModal title="Dashboard metrics" onDone={() => setMetricsOpen(false)}>
          <p className="mb-3 text-[13px] font-semibold">Shown on home (up to 3)</p>
          <div className="chips" style={{ marginBottom: 18 }}>
            {metricIds.map((id) => (
              <button
                key={id}
                type="button"
                className="chip on"
                data-hue="blue"
                onClick={() => {
                  if (metricIds.length <= 1) return
                  const next = metricIds.filter((x) => x !== id)
                  setMetricIds(next)
                  saveOverviewMetrics(user.id, next)
                }}
              >
                {HOME_OVERVIEW_PILL_TITLES[id]} ×
              </button>
            ))}
          </div>
          <p className="eyebrow" style={{ marginBottom: 8 }}>
            Add metrics
          </p>
          <p className="muted small mb-3">These are organisation metrics.</p>
          <div className="rows">
            {HOME_OVERVIEW_METRIC_IDS.filter((id) => !metricIds.includes(id)).map((id) => (
              <button
                key={id}
                type="button"
                disabled={metricIds.length >= 3}
                className="ritem"
                style={metricIds.length >= 3 ? { opacity: 0.5 } : undefined}
                onClick={() => {
                  const next = [...metricIds, id].slice(0, 3)
                  setMetricIds(next)
                  saveOverviewMetrics(user.id, next)
                }}
              >
                <span className="grow">
                  <span className="t">{HOME_OVERVIEW_CATALOG_TITLES[id]}</span>
                  <span className="s">Current: {metricDisplay(id)}</span>
                </span>
                <PlusIcon className="h-5 w-5 text-(--blue)" />
              </button>
            ))}
          </div>
        </IosModal>
      ) : null}

      {addOpen ? (
        <IosModal title="Add quick action" onDone={() => setAddOpen(false)}>
          {eligibleAdd.length === 0 ? (
            <p className="muted small">
              No more actions. All available quick actions are already on your home screen.
            </p>
          ) : (
            <div className="rows">
              {eligibleAdd.map((id) => {
                const meta = quickActionMeta(id, displayUser, organization?.settings)
                if (!meta) return null
                return (
                  <button
                    key={id}
                    type="button"
                    className="ritem"
                    data-hue="blue"
                    onClick={() => {
                      persistActions([...actionIds, id])
                      setAddOpen(false)
                    }}
                  >
                    <span className="ico-chip">
                      <QuickActionIcon name={meta.icon} className="h-4 w-4" />
                    </span>
                    <span className="grow">
                      <span className="t">{meta.title.replace(/\n/g, ' ')}</span>
                    </span>
                    <PlusIcon className="h-5 w-5 text-(--blue)" />
                  </button>
                )
              })}
            </div>
          )}
        </IosModal>
      ) : null}
    </div>
  )
}
