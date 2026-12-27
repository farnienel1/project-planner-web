'use client'

import { webJobAccessViewer } from '@/lib/access/readPlan'
import { enforcedReadsFor } from '@/lib/access/securitySwitches'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/lib/stores/authStore'
import { canViewWarnings } from '@/lib/permissions'
import type { ClashTimelineEntry } from '@/lib/warnings/clashTimeline'
import { userBookingRemoveAction } from '@/lib/access/bookingAccess'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useMaterialProjectStore } from '@/lib/stores/materialProjectStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { mergeProjectsAndSmallWorks } from '@/lib/projects/workStatus'
import { getActiveOperativesForScheduling } from '@/lib/operatives/operativeRosterUtils'
import {
  approveBookingClash,
  approveBookingClashPairs,
  loadAcceptedBookingClashes,
  unapproveBookingClash,
  unapproveBookingClashPairs,
  watchAcceptedBookingClashes,
  type AcceptedBookingClash,
} from '@/lib/warnings/acceptedClashStorage'
import { loadClashUndoDocs } from '@/lib/warnings/clashUndoDocs'
import {
  dismissQualificationWarning,
  loadDismissedWarnings,
  watchDismissedWarnings,
  type DismissedWarning,
} from '@/lib/warnings/dismissedWarningStorage'
import {
  DEFAULT_WARNING_DETECTION,
  loadOrganizationDetails,
  type OrganizationDetails,
} from '@/lib/settings/organizationSettings'
import { organizationTimeZone } from '@/lib/canonical'
import { activePaymentRunSummary } from '@/lib/canonical'
import { useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { useWarningClockKey } from '@/lib/warnings/useOrganizationDayKey'
import { warningBankHolidayRange, warningLookaheadFallbackNotice } from '@/lib/warnings/warningLookahead'
import {
  NO_WARNING_DECISION_FAILURES,
  WARNING_DECISIONS_FAILED_MESSAGE,
  warningDecisionsFailed,
  type WarningDecisionFailures,
} from '@/lib/warnings/warningDecisionsLoad'
import { activeOrgWarnings, approvedOrgClashes, generateOrgWarnings, type WarningDecisionInputs } from '@/lib/warnings/generateOrgWarnings'
import { withResolvedKey } from '@/lib/warnings/warningDismiss'
import {
  dismissWarningResolutions,
  loadWarningResolutionKeys,
  loadWarningResolutions,
  watchWarningResolutionKeys,
} from '@/lib/warnings/warningResolutionStorage'
import {
  partitionRowsByOrganization,
  publishReadyWarningLanes,
  warningDetectionForScan,
  warningScanInvoicingReady,
  warningScanLanes,
  warningScanUsers,
} from '@/lib/warnings/warningsScan'
import type { OrgWarningsResult } from '@/lib/warnings/generateOrgWarnings'
import { WarningsScreen } from '@/components/warnings/WarningsScreen'
import { useOrgBankHolidays } from '@/components/annual-leave/useOrgBankHolidays'
import { useWarningsSortDirection } from '@/lib/warnings/useWarningsSortDirection'
import { ORG_DATA_REFRESHED_EVENT } from '@/lib/stores/refreshOrgData'
import { feedback, warningResolvedEvent, type FeedbackEvent } from '@/lib/feedbackSounds/feedback'

/**
 * Feedback sounds (owner decision 11, 16 Nov): after the person's own approve / dismiss, `allWarningsClear` when their
 * own scoped list (`activeOrgWarnings`, the count this page shows) reached zero, else `warningResolved`. Never throws.
 */
function resolvedFeedbackEvent(listed: OrgWarningsResult | null, decisions: WarningDecisionInputs): FeedbackEvent {
  try {
    return listed ? warningResolvedEvent(activeOrgWarnings(listed, decisions).coreCount) : 'warningResolved'
  } catch {
    return 'warningResolved'
  }
}

export default function WarningsPage() {
  const router = useRouter()
  const { user, organization, loading } = useAuthStore()
  const { sortDirection, setSortDirection } = useWarningsSortDirection(user?.id || '')

  useEffect(() => {
    if (user && !canViewWarnings(user)) router.replace('/dashboard')
  }, [user, router])
  const { projects, smallWorks, loadProjects, loadSmallWorks } = useProjectStore()
  const { operatives, managers, loadOperatives, loadManagers } = useOperativeStore()
  const { users, userIdAliases, loadUsers, rosterLoadedOrgId } = useOrgUserStore()
  const { bookings, loadBookings, deleteBooking, loading: bookingsLoading, ready: bookingsReady } = useBookingStore()
  const { managerSiteBookings, loadManagerSiteBookings, deleteManagerSiteBooking, loading: managerLoading } =
    useManagerScheduleStore()
  const { materials, sendRecords, loadAllMaterials, loadSendRecords } =
    useMaterialProjectStore()
  const { bookings: holidayBookings, loadBookings: loadHolidayBookings } = useHolidayStore()
  const [acceptedClashes, setAcceptedClashes] = useState<AcceptedBookingClash[]>([])
  const [dismissedWarnings, setDismissedWarnings] = useState<DismissedWarning[]>([])
  const [resolvedKeys, setResolvedKeys] = useState<string[]>([])
  // Approvals only (`approvedWarningKeys`), for "Approved clashes": a dismissed clash is in `resolvedKeys` alone.
  const [approvedKeys, setApprovedKeys] = useState<string[]>([])
  const applyResolutionKeys = useCallback((keys: { resolvedKeys: string[]; approvedKeys: string[] }) => {
    setResolvedKeys(keys.resolvedKeys)
    setApprovedKeys(keys.approvedKeys)
  }, [])
  // The latest lists, for the feedback after an awaited write (review of #372): the copies a handler closed over at
  // the click can miss keys the live listener delivered while the write was running.
  const latestResolvedKeys = useRef<string[]>([])
  const latestAcceptedClashes = useRef<AcceptedBookingClash[]>([])
  useEffect(() => {
    latestResolvedKeys.current = resolvedKeys
    latestAcceptedClashes.current = acceptedClashes
  }, [resolvedKeys, acceptedClashes])
  // Approvals and removals from any device: the list waits for them so the total never shows rows they hide.
  const [decisionsOrgId, setDecisionsOrgId] = useState<string | null>(null)
  // Which approval sources failed to load. While any has, approved and dismissed warnings are never shown as open.
  const [decisionFailures, setDecisionFailures] = useState<WarningDecisionFailures>(NO_WARNING_DECISION_FAILURES)
  const [decisionsAttempt, setDecisionsAttempt] = useState(0)
  const markDecision = useCallback((source: keyof WarningDecisionFailures, failed: boolean) => {
    setDecisionFailures((current) => (current[source] === failed ? current : { ...current, [source]: failed }))
  }, [])
  // Which decision lists have had a live snapshot for which organisation (scan 16 Nov): a one-shot read that resolves
  // after a live snapshot never overwrites it, and a read for the previous organisation is dropped after a switch.
  const liveDecisions = useRef<{ orgId: string | null; kinds: Set<keyof WarningDecisionFailures> }>({ orgId: null, kinds: new Set() })
  const currentOrgId = useRef<string | null>(organization?.id ?? null)
  useEffect(() => {
    currentOrgId.current = organization?.id ?? null
  }, [organization?.id])
  const noteLiveDecision = useCallback((orgId: string, kind: keyof WarningDecisionFailures) => {
    if (liveDecisions.current.orgId !== orgId) liveDecisions.current = { orgId, kinds: new Set() }
    liveDecisions.current.kinds.add(kind)
  }, [])
  /** True when a one-shot result for `orgId` may still be applied: the organisation is open and no live snapshot came. */
  const oneShotApplies = useCallback((orgId: string, kind: keyof WarningDecisionFailures) => {
    if (currentOrgId.current !== orgId) return false
    return !(liveDecisions.current.orgId === orgId && liveDecisions.current.kinds.has(kind))
  }, [])
  const [orgDetails, setOrgDetails] = useState<OrganizationDetails | null>(null)
  const [detectionSettled, setDetectionSettled] = useState(false)
  const [liveOrgReadSettled, setLiveOrgReadSettled] = useState(false)
  const [rosterReady, setRosterReady] = useState(false)
  const [operativesReady, setOperativesReady] = useState(false)
  const [projectsReady, setProjectsReady] = useState(false)
  const [holidaysReady, setHolidaysReady] = useState(false)
  const [materialsReady, setMaterialsReady] = useState(false)
  const [sendRecordsReady, setSendRecordsReady] = useState(false)
  const [managerSettled, setManagerSettled] = useState(false)
  const [bookingsSettled, setBookingsSettled] = useState(false)
  const managerSawLoad = useRef(false)
  const bookingsSawLoad = useRef(false)
  // The warnings last published for an organisation, with the scan and lanes they came from (state, not a ref, so it is
  // never read during render). Cleared when the organisation changes.
  const [lastPublished, setLastPublished] = useState<{
    orgId: string
    generated: OrgWarningsResult
    lanes: ReturnType<typeof warningScanLanes>
    result: OrgWarningsResult
  } | null>(null)
  // Live `organizations/{orgId}`: a save on iOS or in Settings re-reads the details. Firebase always wins.
  const { data: liveOrgData, loaded: liveOrgLoaded } = useOrganizationDocument()

  useEffect(() => {
    if (!loading && !user) router.push('/login')
  }, [loading, user, router])

  // A newly opened organisation starts with nothing loaded or published: reset during render, before its loads start.
  const [loadsResetForOrgId, setLoadsResetForOrgId] = useState(organization?.id)
  if (loadsResetForOrgId !== organization?.id) {
    setLoadsResetForOrgId(organization?.id)
    if (organization?.id) {
      setLastPublished(null)
      setDetectionSettled(false)
      setLiveOrgReadSettled(false)
      setRosterReady(false)
      setOperativesReady(false)
      setProjectsReady(false)
      setHolidaysReady(false)
      setMaterialsReady(false)
      setSendRecordsReady(false)
      setManagerSettled(false)
      setBookingsSettled(false)
    }
  }

  useEffect(() => {
    if (organization?.id) {
      const orgId = organization.id
      let cancelled = false
      void loadUsers(orgId).finally(() => {
        if (!cancelled) setRosterReady(true)
      })
      // Rulebook 1.53.0 (B5): the `managers` rows too — a job may name one, and `warningScopeFor` reads them.
      void Promise.all([loadOperatives(orgId), loadManagers(orgId)]).finally(() => {
        if (!cancelled) setOperativesReady(true)
      })
      void Promise.all([loadProjects(orgId), loadSmallWorks(orgId)]).finally(() => {
        if (!cancelled) setProjectsReady(true)
      })
      bookingsSawLoad.current = false
      loadBookings(orgId)
      const bookingState = useBookingStore.getState()
      bookingsSawLoad.current = bookingState.loading
      // Reads the booking store right after starting its load: an already-loaded store is settled at once.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs with the outside booking store just loaded
      if (bookingState.ready || !bookingState.loading) setBookingsSettled(true)
      managerSawLoad.current = false
      loadManagerSiteBookings(orgId)
      const managerInFlight = useManagerScheduleStore.getState().loading
      managerSawLoad.current = managerInFlight
      if (!managerInFlight) setManagerSettled(true)
      void loadAllMaterials(orgId).finally(() => {
        if (!cancelled) setMaterialsReady(true)
      })
      void loadSendRecords(orgId).finally(() => {
        if (!cancelled) setSendRecordsReady(true)
      })
      void loadHolidayBookings(orgId).finally(() => {
        if (!cancelled) setHolidaysReady(true)
      })
      let settled = false
      const settle = () => {
        if (cancelled || settled) return
        settled = true
        setDetectionSettled(true)
      }
      const applyDetails = (details: OrganizationDetails | null) => {
        if (cancelled || !details || details.id !== orgId) return
        setOrgDetails(details)
      }
      const timer = window.setTimeout(settle, 2500)
      void loadOrganizationDetails(orgId)
        .then((details) => {
          applyDetails(details)
        })
        .catch(() => {
          /* The server read can still fill detection. */
        })
      void loadOrganizationDetails(orgId, { fromServer: true, allowCacheFallback: true })
        .then((details) => {
          applyDetails(details)
        })
        .catch(() => {
          /* A failed refresh must not clear warnings already computed. */
        })
        .finally(() => {
          window.clearTimeout(timer)
          if (!cancelled) setLiveOrgReadSettled(true)
          settle()
        })
      return () => {
        cancelled = true
        window.clearTimeout(timer)
      }
    }
  }, [
    organization?.id,
    loadProjects,
    loadSmallWorks,
    loadOperatives,
    loadManagers,
    loadUsers,
    loadBookings,
    loadManagerSiteBookings,
    loadAllMaterials,
    loadSendRecords,
    loadHolidayBookings,
  ])

  // Approvals and removals (accepted clashes, dismissed warnings, resolutions). Retry re-runs only this load.
  // A retry (or a new organisation) starts with the decisions not loaded and no failures: reset during render.
  const decisionsLoadKey = organization?.id ? `${organization.id}#${decisionsAttempt}` : null
  const [decisionsResetKey, setDecisionsResetKey] = useState(decisionsLoadKey)
  if (decisionsResetKey !== decisionsLoadKey) {
    setDecisionsResetKey(decisionsLoadKey)
    if (decisionsLoadKey) {
      setDecisionsOrgId(null)
      setDecisionFailures(NO_WARNING_DECISION_FAILURES)
    }
  }
  useEffect(() => {
    const orgId = organization?.id
    if (!orgId) return
    let cancelled = false
    // Review L5: a retry (or a new organisation) starts again with no live snapshot recorded; the listeners below
    // re-subscribe in the same commit and record theirs as they arrive.
    liveDecisions.current = { orgId, kinds: new Set() }
    void Promise.all([
      loadAcceptedBookingClashes(orgId)
        .then((rows) => {
          if (cancelled) return
          if (oneShotApplies(orgId, 'accepted')) setAcceptedClashes(rows)
          markDecision('accepted', false)
        })
        .catch(() => {
          if (!cancelled && oneShotApplies(orgId, 'accepted')) markDecision('accepted', true)
        }),
      loadDismissedWarnings(orgId)
        .then((rows) => {
          if (cancelled) return
          if (oneShotApplies(orgId, 'dismissed')) setDismissedWarnings(rows)
          markDecision('dismissed', false)
        })
        .catch(() => {
          if (!cancelled && oneShotApplies(orgId, 'dismissed')) markDecision('dismissed', true)
        }),
      loadWarningResolutionKeys(orgId)
        .then((keys) => {
          if (cancelled) return
          if (oneShotApplies(orgId, 'resolved')) applyResolutionKeys(keys)
          markDecision('resolved', false)
        })
        .catch(() => {
          if (!cancelled && oneShotApplies(orgId, 'resolved')) markDecision('resolved', true)
        }),
    ]).finally(() => {
      if (!cancelled) setDecisionsOrgId(orgId)
    })
    return () => {
      cancelled = true
    }
  }, [organization?.id, decisionsAttempt, markDecision, oneShotApplies, applyResolutionKeys])

  // Rulebook 1.8.0 §5: an approval or removal on any device updates this page live.
  useEffect(() => {
    const orgId = organization?.id
    if (!orgId) return
    return watchWarningResolutionKeys(
      orgId,
      (keys) => {
        noteLiveDecision(orgId, 'resolved')
        applyResolutionKeys(keys)
        markDecision('resolved', false)
      },
      () => markDecision('resolved', true)
    )
  }, [organization?.id, decisionsAttempt, markDecision, noteLiveDecision, applyResolutionKeys])

  // Rulebook 1.9.0 §1 (`LIVE_COLLECTIONS`): accepted clashes and dismissed warnings are live too, so an approval or a
  // dismissal on iOS clears the row here without reopening the page.
  useEffect(() => {
    const orgId = organization?.id
    if (!orgId) return
    const stopAccepted = watchAcceptedBookingClashes(
      orgId,
      (rows) => {
        noteLiveDecision(orgId, 'accepted')
        setAcceptedClashes(rows)
        markDecision('accepted', false)
      },
      () => markDecision('accepted', true)
    )
    const stopDismissed = watchDismissedWarnings(
      orgId,
      (rows) => {
        noteLiveDecision(orgId, 'dismissed')
        setDismissedWarnings(rows)
        markDecision('dismissed', false)
      },
      () => markDecision('dismissed', true)
    )
    return () => {
      stopAccepted()
      stopDismissed()
    }
  }, [organization?.id, decisionsAttempt, markDecision, noteLiveDecision])

  // Global Refresh: stores reload themselves; this page also re-reads what it keeps locally.
  useEffect(() => {
    const orgId = organization?.id
    if (!orgId) return
    const onRefreshed = () => {
      // The live listeners keep these current; a refresh read only fills a list no snapshot has reached yet, and is
      // dropped when the organisation has changed meanwhile.
      loadAcceptedBookingClashes(orgId)
        .then((rows) => {
          if (oneShotApplies(orgId, 'accepted')) setAcceptedClashes(rows)
        })
        .catch(() => {})
      loadDismissedWarnings(orgId)
        .then((rows) => {
          if (oneShotApplies(orgId, 'dismissed')) setDismissedWarnings(rows)
        })
        .catch(() => {})
      loadWarningResolutionKeys(orgId)
        .then((keys) => {
          if (oneShotApplies(orgId, 'resolved')) applyResolutionKeys(keys)
        })
        .catch(() => {})
      void loadOrganizationDetails(orgId, { fromServer: true, allowCacheFallback: true })
        .then((details) => {
          if (!details || details.id !== orgId) return
          setOrgDetails(details)
        })
        .catch(() => {})
    }
    window.addEventListener(ORG_DATA_REFRESHED_EVENT, onRefreshed)
    return () => window.removeEventListener(ORG_DATA_REFRESHED_EVENT, onRefreshed)
  }, [organization?.id, oneShotApplies, applyResolutionKeys])

  // Each snapshot of the organisation document (any device) re-reads the parsed details from it.
  useEffect(() => {
    const orgId = organization?.id
    if (!orgId || !liveOrgLoaded || !liveOrgData) return
    let cancelled = false
    void loadOrganizationDetails(orgId)
      .then((details) => {
        if (!cancelled && details && details.id === orgId) setOrgDetails(details)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [organization?.id, liveOrgLoaded, liveOrgData])

  useEffect(() => {
    const inFlight = useManagerScheduleStore.getState().loading
    if (inFlight) {
      managerSawLoad.current = true
      return
    }
    if (managerSawLoad.current) setManagerSettled(true)
  }, [managerLoading])

  useEffect(() => {
    const state = useBookingStore.getState()
    if (state.loading) {
      bookingsSawLoad.current = true
      return
    }
    if (state.ready || bookingsSawLoad.current) setBookingsSettled(true)
  }, [bookingsLoading, bookingsReady])

  const rosterOperatives = useMemo(() => getActiveOperativesForScheduling(operatives), [operatives])
  const smallWorkIds = useMemo(() => new Set(smallWorks.map((w) => w.id)), [smallWorks])

  const mergedWorks = useMemo(
    () => mergeProjectsAndSmallWorks(projects, smallWorks),
    [projects, smallWorks]
  )

  const orgId = organization?.id || ''
  const detailsForScan = orgDetails?.id === orgId ? orgDetails : null
  const warningDetection = warningDetectionForScan(detailsForScan?.warningDetection, null, detectionSettled)
  // "Now" moves on at the organisation's midnight and when the tab is focused again, so a tab left open
  // overnight scans today's window, not yesterday's; and at the material order cut-off, when those warnings begin.
  const timeZone = organizationTimeZone(detailsForScan?.countryCode)
  const clockKey = useWarningClockKey(timeZone, detailsForScan?.materialCutOff)
  const referenceDate = useMemo(() => new Date(), [clockKey]) // eslint-disable-line react-hooks/exhaustive-deps -- new instant per organisation day and at the cut-off
  // Rulebook 1.120.0 §5 (owner decision 8 Dec, item 6): nobody is unbooked on a bank holiday. The range is the scan's own
  // windows (`warningBankHolidayRange`, the same as Home's badge), and the unbooked lane waits for the holidays
  // (`bank.loaded`; a failed fetch is loaded with none, so the scan still runs).
  const bankRange = useMemo(
    () => warningBankHolidayRange(referenceDate, warningDetection, detailsForScan?.invoicing, timeZone),
    [referenceDate, warningDetection, detailsForScan?.invoicing, timeZone]
  )
  const bank = useOrgBankHolidays(bankRange.start, bankRange.end)
  const bankHolidayDayKeys = useMemo(() => bank.holidays.map((holiday) => holiday.date), [bank.holidays])
  const invoicingReady =
    warningScanInvoicingReady(warningDetection, detailsForScan?.invoicing) &&
    (warningDetection?.clashLookaheadMode !== 'endOfInvoicingPeriod' || liveOrgReadSettled)
  const bookingScope = useMemo(() => partitionRowsByOrganization(bookings, orgId), [bookings, orgId])
  const managerScope = useMemo(
    () => partitionRowsByOrganization(managerSiteBookings, orgId),
    [managerSiteBookings, orgId]
  )
  const userScope = useMemo(
    () => warningScanUsers(users, orgId, Boolean(orgId) && rosterLoadedOrgId === orgId),
    [users, orgId, rosterLoadedOrgId]
  )
  const operativeScope = useMemo(() => partitionRowsByOrganization(operatives, orgId), [operatives, orgId])
  const projectScope = useMemo(() => partitionRowsByOrganization(mergedWorks, orgId), [mergedWorks, orgId])
  const detectionReady = Boolean(warningDetection) && invoicingReady
  const bookingsSourceReady =
    !bookingScope.foreign && !bookingsLoading && (bookingsReady || bookingsSettled)
  const managerSourceReady = !managerScope.foreign && !managerLoading && managerSettled
  const rosterSourceReady = !userScope.foreign && rosterReady
  const operativesSourceReady = !operativeScope.foreign && operativesReady
  const projectsSourceReady = !projectScope.foreign && projectsReady
  const lanes = useMemo(
    () =>
      warningScanLanes({
        detectionReady,
        bookingsReady: bookingsSourceReady,
        managerReady: managerSourceReady,
        rosterReady: rosterSourceReady,
        operativesReady: operativesSourceReady,
        projectsReady: projectsSourceReady,
        holidaysReady: holidaysReady && bank.loaded,
        materialsReady,
        sendRecordsReady,
      }),
    [
      detectionReady,
      bookingsSourceReady,
      managerSourceReady,
      rosterSourceReady,
      operativesSourceReady,
      projectsSourceReady,
      holidaysReady,
      bank.loaded,
      materialsReady,
      sendRecordsReady,
    ]
  )

  const scheduleReady = lanes.clashes && lanes.unbooked && lanes.qualifications && lanes.unverified
  // Nothing computed before the schedule lanes are ready is ever shown, so
  // skip the scan instead of re-running it as each source arrives.
  const generated = useMemo(
    () =>
      !scheduleReady
        ? null
        : generateOrgWarnings({
        // Rulebook 1.10.0 §17: restricted managers see only their jobs and people (`warningScopeFor`).
        viewer: webJobAccessViewer(useAuthStore.getState().user),
        enforcedReads: enforcedReadsFor(),
        bookings: bookingScope.foreign ? [] : bookingScope.rows,
        managerSiteBookings: managerScope.foreign ? [] : managerScope.rows,
        operatives: operativeScope.foreign ? [] : operativeScope.rows,
        managers: operativeScope.foreign ? [] : managers,
        users: userScope.foreign ? [] : userScope.rows,
        userIdAliases: userScope.foreign ? {} : userIdAliases,
        projects: projectScope.foreign ? [] : projectScope.rows,
        holidays: holidayBookings,
        materials,
        sendRecords,
        orgDetails: detailsForScan,
        warningDetection: warningDetection ?? DEFAULT_WARNING_DETECTION,
        referenceDate,
        bankHolidayDayKeys,
      }),
    [
      scheduleReady,
      referenceDate,
      bankHolidayDayKeys,
      warningDetection,
      bookingScope,
      managerScope,
      operativeScope,
      userScope,
      userIdAliases,
      projectScope,
      holidayBookings,
      materials,
      sendRecords,
      detailsForScan,
      managers,
    ]
  )

  // Publish once per new scan or lane change (render-time update of `lastPublished`, as the memo did with a ref).
  const previousPublished = lastPublished && lastPublished.orgId === orgId ? lastPublished.result : null
  let visible: OrgWarningsResult | null = previousPublished
  if (scheduleReady && generated) {
    if (lastPublished && lastPublished.orgId === orgId && lastPublished.generated === generated && lastPublished.lanes === lanes) {
      visible = lastPublished.result
    } else {
      const kept = publishReadyWarningLanes({
        previous: previousPublished,
        computed: generated,
        lanes,
        sameOrganization: !previousPublished || lastPublished?.orgId === orgId,
      })
      if (orgId) setLastPublished({ orgId, generated, lanes, result: kept })
      visible = kept
    }
  }

  const decisionsReady = Boolean(orgId) && decisionsOrgId === orgId
  const decisionsFailed = warningDecisionsFailed(decisionFailures)
  const dismissedKeys = useMemo(
    () => new Set(dismissedWarnings.map((warning) => warning.dismissKey)),
    [dismissedWarnings]
  )
  const active = useMemo(
    () =>
      visible && decisionsReady && !decisionsFailed
        ? activeOrgWarnings(visible, { resolvedKeys, acceptedClashes, dismissedQualificationKeys: dismissedKeys })
        : null,
    [visible, decisionsReady, decisionsFailed, resolvedKeys, acceptedClashes, dismissedKeys]
  )
  // The scan is the viewer's own already (`warningScopeFor`), so these are only the approved clashes they see.
  const approvedClashes = useMemo(
    () => (visible && decisionsReady && !decisionsFailed ? approvedOrgClashes(visible, { approvedKeys, acceptedClashes }) : null),
    [visible, decisionsReady, decisionsFailed, approvedKeys, acceptedClashes]
  )

  const shown = active ?? {
    clashWarnings: [],
    managerClashWarnings: [],
    unbookedWarnings: [],
    leaveWarnings: [],
    materialWarnings: [],
    qualificationWarnings: [],
    unverifiedWarnings: [],
    coreCount: 0,
    highCount: 0,
    mediumCount: 0,
    lowCount: 0,
  }
  const scanning = !active || (!scheduleReady && shown.coreCount === 0)

  // Plain ids for the handlers below, so their dependency lists match what they read.
  const openOrgId = organization?.id
  const viewerId = user?.id

  const handleDismissQualification = useCallback(
    async (warning: { dismissKey: string; operativeId: string; qualificationId: string; dayKey: string }) => {
      if (!openOrgId || !viewerId) return
      try {
        await dismissQualificationWarning({
          organizationId: openOrgId,
          operativeId: warning.operativeId,
          qualificationId: warning.qualificationId,
          expiryDayKey: warning.dayKey,
          dismissedByUserId: viewerId,
        })
      } catch (error) {
        // Owner decision 8: the refusal sound, then the error goes where it went before.
        feedback('actionRefused')
        throw error
      }
      setDismissedWarnings((current) => [
        ...current.filter((entry) => entry.dismissKey !== warning.dismissKey),
        { dismissKey: warning.dismissKey, kind: 'qualification_expired', dismissedAt: new Date(), dismissedByUserId: viewerId },
      ])
      feedback(
        resolvedFeedbackEvent(visible, {
          resolvedKeys,
          acceptedClashes,
          dismissedQualificationKeys: new Set([...dismissedKeys, warning.dismissKey]),
        })
      )
    },
    [openOrgId, viewerId, visible, resolvedKeys, acceptedClashes, dismissedKeys]
  )

  // Owner bug 17 Nov: a permanent dismissal is `warningResolutions/{resolutionKey}` with status `dismissed`
  // (`warningResolutionWriteFields`, what iOS writes), read back through `resolvedWarningKeys` / `isWarningActive`,
  // so the count, the Home badge and iOS all drop it. Owner request 17 Nov: every type iOS can dismiss — the keys of one
  // card (a grouped unbooked day, an operative clash cluster's pairs) go in one batch. Added here at once; the live
  // listener confirms them.
  const handleDismissWarning = useCallback(
    async (resolutionKeys: string[]) => {
      if (!openOrgId || !viewerId) throw new Error('Sign in again to dismiss this warning.')
      let written: string[]
      try {
        written = await dismissWarningResolutions(openOrgId, resolutionKeys, viewerId, latestResolvedKeys.current)
      } catch (error) {
        feedback('actionRefused')
        throw error
      }
      const withAll = (keys: readonly string[]) => written.reduce<string[]>((acc, key) => withResolvedKey(acc, key), [...keys])
      setResolvedKeys((prev) => withAll(prev))
      feedback(
        resolvedFeedbackEvent(visible, {
          resolvedKeys: withAll(latestResolvedKeys.current),
          acceptedClashes: latestAcceptedClashes.current,
          dismissedQualificationKeys: dismissedKeys,
        })
      )
    },
    [openOrgId, viewerId, visible, dismissedKeys]
  )

  const handleAcceptClash = useCallback(
    async (clash: {
      bookingAId: string
      bookingBId: string
      resolutionKey?: string
      pairs?: Array<{ bookingAId: string; bookingBId: string }>
    }) => {
      if (!openOrgId || !viewerId) return
      const pairs = clash.pairs && clash.pairs.length > 0 ? clash.pairs : null
      try {
        // Both `acceptedBookingClashes` and `warningResolutions` (`clashApprovalWrites`), so iOS sees it too.
        if (pairs) {
          // Operative cluster (`operativeClashGroups`): approve every overlapping pair.
          await approveBookingClashPairs(openOrgId, pairs, viewerId)
        } else {
          await approveBookingClash(
            openOrgId,
            { bookingAId: clash.bookingAId, bookingBId: clash.bookingBId, resolutionKey: clash.resolutionKey },
            viewerId
          )
        }
      } catch (error) {
        // Owner decision 8: the refusal sound, then the error goes where it went before.
        feedback('actionRefused')
        throw error
      }
      // 16 Nov scan: the approval is written, so the success sound plays now — a failed reload below never turns it
      // into the error sound. The list it judges "all clear" by is the current one with this approval added.
      const approvedNow = (pairs ?? [{ bookingAId: clash.bookingAId, bookingBId: clash.bookingBId }]).map((pair) => ({
        id: '',
        bookingAId: pair.bookingAId,
        bookingBId: pair.bookingBId,
        acceptedAt: new Date(),
        acceptedByUserId: viewerId,
      }))
      feedback(
        resolvedFeedbackEvent(visible, {
          resolvedKeys: clash.resolutionKey
            ? withResolvedKey(latestResolvedKeys.current, clash.resolutionKey)
            : latestResolvedKeys.current,
          acceptedClashes: [...latestAcceptedClashes.current, ...approvedNow],
          dismissedQualificationKeys: dismissedKeys,
        })
      )
      // The approval is saved, and the live listeners show it: a failed read here is never told as a refused approval.
      const lists = await Promise.all([
        loadAcceptedBookingClashes(openOrgId),
        loadWarningResolutionKeys(openOrgId),
      ]).catch(() => null)
      if (!lists) return
      setAcceptedClashes(lists[0])
      applyResolutionKeys(lists[1])
    },
    [openOrgId, viewerId, visible, dismissedKeys, applyResolutionKeys]
  )

  // Owner decision (audit answers, point 14): an approval is taken back here too, as in the weekly report — every
  // pair's documents as stored, so the other app's copies go with them (`loadClashUndoDocs`, `clashDocumentsToRemove`).
  const handleUnapproveClash = useCallback(
    async (clash: {
      bookingAId: string
      bookingBId: string
      resolutionKey?: string
      pairs?: Array<{ bookingAId: string; bookingBId: string }>
    }) => {
      if (!openOrgId) return
      try {
        const docs = await loadClashUndoDocs({
          acceptedClashes: () => loadAcceptedBookingClashes(openOrgId),
          resolutions: () => loadWarningResolutions(openOrgId),
        })
        if (clash.pairs && clash.pairs.length > 0) {
          await unapproveBookingClashPairs(openOrgId, clash.pairs, docs)
        } else {
          await unapproveBookingClash(
            openOrgId,
            { bookingAId: clash.bookingAId, bookingBId: clash.bookingBId, resolutionKey: clash.resolutionKey },
            docs
          )
        }
      } catch (error) {
        // Owner decision 8: the refusal sound, then the error goes to the list, which shows it.
        feedback('actionRefused')
        throw error
      }
      // The live listeners list the clash as a warning again; this read only backs them up, and is dropped after a switch.
      const lists = await Promise.all([loadAcceptedBookingClashes(openOrgId), loadWarningResolutionKeys(openOrgId)]).catch(() => null)
      if (!lists || currentOrgId.current !== openOrgId) return
      setAcceptedClashes(lists[0])
      applyResolutionKeys(lists[1])
    },
    [openOrgId, applyResolutionKeys]
  )

  const handleDeleteBooking = useCallback(
    async (bookingId: string) => {
      if (!openOrgId) return
      // Rulebook §2 (1.33.0): a labour booking is deleted with its tombstone; there is no cancel. The ⌫ is shown only
      // when `bookingRemoveAction` is `delete` (`canRemoveClashEntry`).
      await deleteBooking(bookingId, openOrgId)
    },
    [deleteBooking, openOrgId]
  )

  // Rulebook §2 (1.33.0): the clash row's remove button per booking — `bookingRemoveAction` on the stored booking and
  // its job (admins every booking, managers the jobs they manage and their own non-job bookings; nobody else).
  const canRemoveClashEntry = useCallback(
    (entry: ClashTimelineEntry): boolean => {
      const jobFor = (id: string | null | undefined) =>
        id ? mergedWorks.find((job) => job.id.toLowerCase() === String(id).toLowerCase()) : undefined
      if (entry.managerBookingId) {
        const row = managerSiteBookings.find((booking) => booking.id === entry.managerBookingId)
        if (!row) return false
        return (
          userBookingRemoveAction(
            user,
            { collection: 'managerSiteBookings', userId: row.userId, locationType: row.locationType, locationId: row.locationId ?? null },
            jobFor(row.locationId),
            managers
          ) === 'delete'
        )
      }
      const row = bookings.find((booking) => booking.id === entry.bookingId)
      if (!row) return false
      return userBookingRemoveAction(user, { collection: 'bookings', projectId: row.projectId }, jobFor(row.projectId), managers) === 'delete'
    },
    [bookings, managerSiteBookings, mergedWorks, managers, user]
  )

  const handleDeleteManagerBooking = useCallback(
    async (bookingId: string) => {
      if (!openOrgId) return
      await deleteManagerSiteBooking(openOrgId, bookingId)
    },
    [deleteManagerSiteBooking, openOrgId]
  )

  if (loading || !user || !canViewWarnings(user)) return null

  const invoicingNotConfigured =
    warningDetection?.clashLookaheadMode === 'endOfInvoicingPeriod' &&
    liveOrgLoaded &&
    activePaymentRunSummary(
      liveOrgData?.invoicing && typeof liveOrgData.invoicing === 'object' ? (liveOrgData.invoicing as Record<string, unknown>) : null,
      referenceDate,
      timeZone
    ).notConfigured
  const scanNotice =
    warningLookaheadFallbackNotice(generated?.coverageFallbackReason) ??
    (invoicingNotConfigured
      ? 'Warnings are set to the invoicing period, but no payment runs are set up, so the scan uses the 1st–15th and 16th–end of the month. Set up payment runs in Settings.'
      : null)

  return (
    <>
    {scanNotice ? (
      <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" role="status">
        {scanNotice}
      </div>
    ) : null}
    {decisionsFailed ? (
      <div className="mb-3 flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
        <p className="grow">{WARNING_DECISIONS_FAILED_MESSAGE}</p>
        <button type="button" className="btn" onClick={() => setDecisionsAttempt((value) => value + 1)}>
          Retry
        </button>
      </div>
    ) : null}
    {decisionsFailed ? null : (
    <WarningsScreen
      organizationName={organization?.name || 'your organisation'}
      clashWarnings={shown.clashWarnings}
      managerClashWarnings={shown.managerClashWarnings}
      unbookedWarnings={shown.unbookedWarnings}
      leaveWarnings={shown.leaveWarnings}
      materialWarnings={shown.materialWarnings}
      qualificationWarnings={shown.qualificationWarnings}
      unverifiedWarnings={shown.unverifiedWarnings}
      loading={scanning}
      user={user}
      operatives={rosterOperatives}
      users={userScope.foreign ? [] : userScope.rows}
      smallWorkIds={smallWorkIds}
      onAcceptClash={handleAcceptClash}
      approvedClashes={approvedClashes}
      onUnapproveClash={handleUnapproveClash}
      onDismissQualification={handleDismissQualification}
      onDismissWarning={handleDismissWarning}
      onDeleteBooking={handleDeleteBooking}
      onDeleteManagerBooking={handleDeleteManagerBooking}
      canRemoveClashEntry={canRemoveClashEntry}
      sortDirection={sortDirection}
      onSortDirectionChange={setSortDirection}
    />
    )}
    </>
  )
}
