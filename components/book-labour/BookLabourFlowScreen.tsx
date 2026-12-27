/**
 * iOS parity source: Views/BookLabourFlowView.swift
 */

'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { projectLocalityText as projectLocality } from '@/lib/maps/siteAddress'
import { jobKind } from '@/lib/canonical/staffAccess'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuthStore } from '@/lib/stores/authStore'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useBookingHistoryFrom } from '@/lib/stores/useBookingHistory'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { bookableWorks } from '@/lib/access/workAccess'
import { canBookWork } from '@/lib/permissions'
import { useDeadlineAssignedProjectIds } from '@/lib/deadlines/useDeadlineAssignedProjectIds'
import {
  DEFAULT_MY_SCHEDULE,
  DEFAULT_PAYROLL_POLICY,
  enabledScheduleLocationPicks,
  loadOrganizationDetails,
  organizationDetailsFromData,
  oneOffCustomLocationPick,
  type MyScheduleOptions,
  type OrgPayrollTimePolicy,
  type ScheduleLocationPick,
} from '@/lib/settings/organizationSettings'
import {
  useBookingConflictGate,
  type BookingConflictRow,
} from '@/components/scheduling/BookingConflictRows'
import { useLeaveConflictCheck } from '@/components/scheduling/useLeaveConflictCheck'
import { dayKey as orgDayKey } from '@/lib/ios-parity/londonTime'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { bookingRequestIdentity, isSameBookingRequest } from '@/lib/canonical/bookingSlots'
import { managerBookingIdentity, operativeBookingIdentityInput } from '@/lib/scheduling/bookingRequestIdentity'
import { bookingGroups } from '@/lib/bookings/bookingGroup'
import { bookingBookedByText, bookingOccupiesDay, customHoursTimesError } from '@/lib/canonical'
import { type BookingReplaceRef, type PayrollTimePolicyState } from '@/lib/canonical'
import { samePersonBookingIds } from '@/lib/bookings/bookingPeople'
import { dateFromDayKey, dayKey, parseHhMm } from '@/lib/ios-parity/londonTime'
import { IosWriteValidationError } from '@/lib/ios-parity/firestoreCodec'
import { initialsFrom } from '@/lib/daily-overview/buildDailyOverview'
import {
  type ManagerLocationType,
  type ManagerSiteBooking,
} from '@/lib/scheduling/managerSiteBookingUtils'
import type { Booking, Project } from '@/types'
import {
  bookLabourDayLine,
  type BookLabourCandidate,
  type BookLabourListPhase,
} from '@/lib/book-labour/candidates'
import { bookLabourList } from '@/lib/book-labour/bookLabourList'
import { useOrgBankHolidays } from '@/components/annual-leave/useOrgBankHolidays'
import { HoursTimelinePicker } from '@/components/scheduling/HoursTimelinePicker'
import { confirmCustomHoursBreak, slotOfferedOnDate, weekendNotesForDates } from '@/lib/scheduling/bookingSlotRules'
import { useCustomHoursPrefillOnKindChange } from '@/lib/scheduling/useOrganizationPayrollPolicy'
import { CustomOtherLocationField } from '@/components/scheduling/CustomOtherLocationField'
import {
  Card,
  CardBody,
  Chip,
  EmptyState,
  IconTile,
  Note,
  PageBand,
  PageShell,
  PuButton,
  StatRow,
  type StatItem,
} from '@/components/ui/page'
import { canBookOtherLocationsFor } from '@/lib/canonical'
import { CreateOvertimeRateField, useCreateOvertimeRateFields } from '@/components/overtime/OvertimeRateField'
import { useOrganizationDocument, useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { webJobAccessViewer } from '@/lib/access/readPlan'
import { enforcedReadsFor } from '@/lib/access/securitySwitches'
import { feedback } from '@/lib/feedbackSounds/feedback'
import { MultiPersonBookingBlocks } from '@/components/scheduling/MultiPersonBookingBlocks'
import { multiPersonBlockDaysText, webMultiPersonBookingBlocks } from '@/lib/scheduling/multiPersonBookingCheck'
import { partialSaveMessage } from '@/lib/scheduling/draftProjectBooking'

type BookToTab = 'other' | 'projects' | 'smallWorks'
type ManagerSlot = 'FULL_DAY' | 'AM' | 'PM' | 'CUSTOM_HOURS'
type OperativeSlot = 'FULL DAY' | 'AM' | 'PM' | 'CUSTOM_HOURS'
type ReturnRoute = 'other' | { projectList: boolean }

type Phase =
  | { kind: 'pickPerson' }
  | { kind: 'pickDestination' }
  | { kind: 'pickOtherLocation' }
  | { kind: 'pickProject'; smallWorks: boolean }
  | {
      kind: 'pickSlotManager'
      locationType: ManagerLocationType
      locationId?: string
      customLocationName?: string
      returnRoute: ReturnRoute
    }
  | { kind: 'pickSlotOperative'; project: Project }
  | {
      kind: 'pickCustomManager'
      locationType: ManagerLocationType
      locationId?: string
      customLocationName?: string
      returnRoute: ReturnRoute
    }
  | { kind: 'pickCustomOperative'; project: Project }

function operativeSlotFromManager(slot: ManagerSlot): OperativeSlot {
  if (slot === 'FULL_DAY') return 'FULL DAY'
  if (slot === 'CUSTOM_HOURS') return 'CUSTOM_HOURS'
  return slot
}


type BookLabourFlowScreenProps = {
  date?: string
  from?: string
  onClose?: () => void
}

export function BookLabourFlowScreen({
  date: dateProp,
  from: fromProp,
  onClose,
}: BookLabourFlowScreenProps = {}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, organization } = useAuthStore()
  const deadlineAssignedProjectIds = useDeadlineAssignedProjectIds()
  const { bookings, loadBookings, createBooking, loading: bookingsLoading, error: bookingsError } = useBookingStore()
  const [groups] = useState(bookingGroups)
  const [savedHere] = useState(() => new Set<string>())
  const {
    managerSiteBookings,
    loadManagerSiteBookings,
    saveManagerSiteBooking,
    loading: managerLoading,
    error: managerError,
  } = useManagerScheduleStore()
  const { operatives, loadOperatives, managers, loadManagers, error: operativesError } = useOperativeStore()
  const { users, userIdAliases, loadUsers, rosterLoadedOrgId, error: usersError } = useOrgUserStore()
  const { projects, smallWorks, loadProjects, loadSmallWorks } = useProjectStore()
  const {
    bookings: holidays,
    loadBookings: loadHolidays,
    loading: holidaysLoading,
    error: holidaysError,
    loadedOrgId: holidaysLoadedOrgId,
  } = useHolidayStore()
  const mayBook = canBookWork(user)

  useEffect(() => {
    if (user && !mayBook) router.replace('/dashboard')
  }, [mayBook, router, user])

  // With no day in the address it is the day the page was opened on, also after midnight: people are ticked for that day.
  const [openedAt] = useState(() => new Date())
  const dateParam = dateProp || searchParams.get('date') || dayKey(openedAt)
  const from = fromProp || searchParams.get('from')
  const focusedUserIds = useMemo(() => {
    const raw = searchParams.get('focus') || ''
    return raw
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
  }, [searchParams])
  const day = useMemo(
    () => (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateFromDayKey(dateParam) : dateFromDayKey(dayKey(openedAt))),
    [dateParam, openedAt]
  )
  // A past day in the address reaches before the launch booking download: nobody is unbooked before its bookings are here.
  const bookingsWaiting = useBookingHistoryFrom(organization?.id, day)

  const [phase, setPhase] = useState<Phase>({ kind: 'pickPerson' })
  const [multiSelect, setMultiSelect] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [party, setParty] = useState<BookLabourCandidate[]>([])
  const [projectSearch, setProjectSearch] = useState('')
  const [errorBanner, setErrorBanner] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Rulebook 1.16.0 §5: double bookings (orange) and annual leave (purple) in one list; tick or ✕ each.
  const conflictGate = useBookingConflictGate()
  // Rulebook 1.17.0 §4.3: the live organisation document, so the weekend note, prefill and break check read the
  // working hours in effect on the booking day (`effectivePayrollTimePolicy` in bookingSlotRules).
  const liveOrganization = useOrganizationDocument()
  const orgTimeZone = useOrganizationTimeZone()
  // The day heading in the organisation zone: the chosen day key's first instant there (rulebook §1).
  const dayLine = bookLabourDayLine(dateFromDayKey(dayKey(day), orgTimeZone), orgTimeZone)
  // Rulebook §5 / §6: the live warning settings and working hours, so Book labour lists the same unbooked people as
  // Warnings. Null until the listener has this organisation's document.
  const liveDetails = useMemo(
    () =>
      organization?.id && liveOrganization.organizationId === organization.id && liveOrganization.data
        ? organizationDetailsFromData(organization.id, liveOrganization.data)
        : null,
    [organization?.id, liveOrganization.organizationId, liveOrganization.data]
  )
  const [customStart, setCustomStart] = useState('07:30')
  const [customEnd, setCustomEnd] = useState('16:00')
  const [breakRemoved, setBreakRemoved] = useState(false)
  // Rulebook 1.32.0 §25 (decision A): the custom-hours rate, null = left at the organisation's pre-filled rate.
  const [customRate, setCustomRate] = useState<number | null>(null)
  const createRateFields = useCreateOvertimeRateFields(dayKey(day), customRate)
  const [scheduleOpts, setScheduleOpts] = useState<MyScheduleOptions>({
    ...DEFAULT_MY_SCHEDULE,
    customItemEnabled: {},
  })
  const [payroll, setPayroll] = useState<OrgPayrollTimePolicy>(DEFAULT_PAYROLL_POLICY)
  // Rulebook 1.23.1 §5: clashes on the booked day use the hours in effect on that day (the working-hours state).
  const [payrollState, setPayrollState] = useState<PayrollTimePolicyState | null>(null)
  const leaveCheck = useLeaveConflictCheck(payrollState ?? payroll)
  // Rulebook 1.18.0 (`customHoursPrefillForDays`): custom hours open with the day's default — a set-window weekend
  // day's window, else the standard day in effect on it — and reset when the day changes kind or the hours load.
  const bookingDays = useMemo(() => [day], [day])
  // Owner report (17 Nov 2026): a person listed for "Half-day unbooked" is booked for the uncovered time the
  // rule names (`leaveCoverBookingHours`); the whole party must share it, else the usual custom-hours prefill applies.
  const leaveCoverHours = useMemo(() => {
    if (party.length === 0) return null
    const first = party[0].leaveCover?.hours
    if (!first) return null
    return party.every((person) => person.leaveCover?.hours?.start === first.start && person.leaveCover?.hours?.end === first.end)
      ? first
      : null
  }, [party])
  useCustomHoursPrefillOnKindChange(bookingDays, payroll, (hours) => {
    if (leaveCoverHours) return
    setCustomStart(hours.start)
    setCustomEnd(hours.end)
  })

  // Taken from the live organisation document whenever it changes (render-time, not an effect); kept when it goes away.
  const [prevLiveDetails, setPrevLiveDetails] = useState<typeof liveDetails>(null)
  if (prevLiveDetails !== liveDetails) {
    setPrevLiveDetails(liveDetails)
    if (liveDetails) {
      setPayroll(liveDetails.payrollTimePolicy)
      setPayrollState(liveDetails.payrollTimePolicyState)
    }
  }

  // Like the Warnings scan (`warningScanLanes`): each source counts as loaded only once its load for this
  // organisation has finished, so the list never shows "Everyone is booked" from half-loaded data.
  const [loadsSettled, setLoadsSettled] = useState<{
    orgId: string
    bookings: boolean
    manager: boolean
    operatives: boolean
    projects: boolean
  }>(() => ({
    orgId: organization?.id ?? '',
    bookings: false,
    manager: false,
    operatives: false,
    projects: false,
  }))
  // A new organisation starts with nothing settled (render-time reset, not an effect).
  const [prevSettleOrgId, setPrevSettleOrgId] = useState(organization?.id)
  if (prevSettleOrgId !== organization?.id) {
    setPrevSettleOrgId(organization?.id)
    if (organization?.id) {
      setLoadsSettled({ orgId: organization.id, bookings: false, manager: false, operatives: false, projects: false })
    }
  }

  useEffect(() => {
    if (!organization?.id) return
    const orgId = organization.id
    let cancelled = false
    const settle = (key: 'bookings' | 'manager' | 'operatives' | 'projects') => () => {
      if (!cancelled) setLoadsSettled((current) => (current.orgId === orgId ? { ...current, [key]: true } : current))
    }
    void loadBookings(orgId).finally(settle('bookings'))
    void loadManagerSiteBookings(orgId).finally(settle('manager'))
    void loadOperatives(orgId).finally(settle('operatives'))
    // Rulebook 1.10.0: a manager's job list is `canSeeJob`, which reads the managers list.
    void loadManagers(orgId)
    void loadUsers(orgId)
    // The viewer's warning scope reads every job's managers (`warningScopeFor`).
    void Promise.all([loadProjects(orgId), loadSmallWorks(orgId)]).finally(settle('projects'))
    void loadHolidays(orgId)
    loadOrganizationDetails(orgId)
      .then((details) => {
        if (cancelled) return
        if (details?.myScheduleOptions) setScheduleOpts(details.myScheduleOptions)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [
    organization?.id,
    loadBookings,
    loadManagerSiteBookings,
    loadOperatives,
    loadManagers,
    loadUsers,
    loadProjects,
    loadSmallWorks,
    loadHolidays,
  ])

  const orgId = organization?.id || ''
  const settledHere = loadsSettled.orgId === orgId
  // Rulebook 1.120.0 §5 (owner decision 8 Dec, item 6): nobody is unbooked on a bank holiday (the region's).
  const bank = useOrgBankHolidays(day, day)
  const bankHolidayDayKeys = useMemo(() => bank.holidays.map((holiday) => holiday.date), [bank.holidays])
  // Owner decision 3 (5 Nov 2026): the list (phase, people, the viewer's Warnings scope) is `bookLabourList`, the one
  // Home's unbooked banner also counts, so the banner always matches this screen for the same viewer.
  const { phase: listPhase, candidates } = useMemo(
    () =>
      bookLabourList({
        organizationId: orgId,
        viewer: user,
        enforcedReads: enforcedReadsFor(),
        dayKey: dayKey(day),
        timeZone: orgTimeZone,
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
        sources: {
          organization: {
            ready: Boolean(liveDetails) && liveOrganization.loaded,
            error: liveOrganization.organizationId === orgId ? liveOrganization.error : null,
          },
          operatives: { ready: settledHere && loadsSettled.operatives, error: operativesError },
          bookings: { ready: settledHere && loadsSettled.bookings && !bookingsLoading && !bookingsWaiting, error: bookingsError },
          managerBookings: { ready: settledHere && loadsSettled.manager && !managerLoading && !bookingsWaiting, error: managerError },
          // Review of #551 (item 1): leave and the region's bank holidays together (a failed fetch is loaded with none).
          holidays: { ready: holidaysLoadedOrgId === orgId && !holidaysLoading && bank.loaded, error: holidaysError },
          jobs: { ready: settledHere && loadsSettled.projects },
        },
        focusedUserIds,
        bankHolidayDayKeys,
      }),
    [
      orgId,
      user,
      day,
      bankHolidayDayKeys,
      orgTimeZone,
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
      settledHere,
      loadsSettled,
      operativesError,
      bookingsLoading,
      bookingsWaiting,
      bookingsError,
      managerLoading,
      managerError,
      holidaysLoadedOrgId,
      holidaysLoading,
      bank.loaded,
      holidaysError,
      focusedUserIds,
    ]
  )

  // Rulebook 1.60.0 §5 (owner request 17 Nov 2026): with more than one person selected, anyone who already has hours
  // booked on this day is named (`multiPersonBookingBlocks`) and must be removed before the booking continues.
  const multiPersonBlocksFor = (people: BookLabourCandidate[]) =>
    webMultiPersonBookingBlocks({
      people: people.map((person) => ({
        personKey: person.id,
        name: person.displayName,
        id: person.user.id,
        email: person.user.email,
        extraIds: [person.bookingOperativeId],
      })),
      dayKeys: [orgDayKey(day, orgTimeZone)],
      bookings,
      managerSiteBookings,
      users,
      operatives,
      timeZone: orgTimeZone,
    })
  const selectedBlocks = useMemo(
    () => (multiSelect ? multiPersonBlocksFor(candidates.filter((person) => selectedIds.has(person.id))) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [multiSelect, candidates, selectedIds, bookings, managerSiteBookings, users, operatives, day, orgTimeZone]
  )
  const blockDaysText = (keys: string[]) => multiPersonBlockDaysText(keys, orgTimeZone, (key) => dateFromDayKey(key, orgTimeZone))

  const allWorks = useMemo(() => [...projects, ...smallWorks], [projects, smallWorks])
  // Rulebook 1.21.0 §21 (`bookableJobs`): the jobs this user may book onto — visible, not inactive and writable
  // (`canWriteBooking`; before 1.21.0 web skipped it). The job's dates are never checked.
  const liveProjects = useMemo(
    () =>
      bookableWorks({
        projects: allWorks,
        catalogue: 'projects',
        user,
        operatives,
        managers,
        bookings,
        managerBookings: managerSiteBookings,
        deadlineAssignedProjectIds,
      }),
    [allWorks, user, operatives, managers, bookings, managerSiteBookings, deadlineAssignedProjectIds]
  )
  const liveSmallWorks = useMemo(
    () =>
      bookableWorks({
        projects: allWorks,
        catalogue: 'smallWorks',
        user,
        operatives,
        managers,
        bookings,
        managerBookings: managerSiteBookings,
        deadlineAssignedProjectIds,
      }),
    [allWorks, user, operatives, managers, bookings, managerSiteBookings, deadlineAssignedProjectIds]
  )

  const otherPicks = enabledScheduleLocationPicks(scheduleOpts)
  const activeParty = party.length > 0 ? party : []
  const fallbackPerson = activeParty[0]
  // Rulebook 1.32.0 §2 (`canBookOtherLocationsFor`): Office / WFH / Site survey / custom items only when the viewer may
  // book every person in the party there — admins anyone, a manager only themself. Jobs stay `bookableWorks`.
  const otherEnabled = canBookOtherLocationsFor(webJobAccessViewer(user), activeParty.map((person) => person.user.id))

  function closeFlow() {
    if (onClose) {
      onClose()
      return
    }
    if (from === 'warnings') {
      router.push('/dashboard/warnings')
      return
    }
    // iOS dismisses the sheet back to the screen that opened it.
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back()
      return
    }
    router.push(`/dashboard/daily-overview?date=${dateParam}`)
  }

  function goBack() {
    switch (phase.kind) {
      case 'pickPerson':
        closeFlow()
        break
      case 'pickDestination':
        setPhase({ kind: 'pickPerson' })
        break
      case 'pickOtherLocation':
        setPhase({ kind: 'pickDestination' })
        break
      case 'pickProject':
        setProjectSearch('')
        setPhase({ kind: 'pickDestination' })
        break
      case 'pickSlotManager':
        if (phase.returnRoute === 'other') setPhase({ kind: 'pickOtherLocation' })
        else setPhase({ kind: 'pickProject', smallWorks: phase.returnRoute.projectList })
        break
      case 'pickSlotOperative':
        setPhase({ kind: 'pickProject', smallWorks: jobKind(phase.project, phase.project.collection) === 'smallWorks' })
        break
      case 'pickCustomManager':
        setPhase({
          kind: 'pickSlotManager',
          locationType: phase.locationType,
          locationId: phase.locationId,
          customLocationName: phase.customLocationName,
          returnRoute: phase.returnRoute,
        })
        break
      case 'pickCustomOperative':
        setPhase({ kind: 'pickSlotOperative', project: phase.project })
        break
    }
  }

  function beginBooking(people: BookLabourCandidate[]) {
    if (people.length === 0) return
    setParty(people)
    setPhase({ kind: 'pickDestination' })
  }

  /** A leave-cover party goes straight to custom hours, prefilled with the uncovered time; everyone else picks a slot. */
  function toSlotManager(next: Omit<Extract<Phase, { kind: 'pickSlotManager' }>, 'kind'>) {
    if (leaveCoverHours) {
      setCustomStart(leaveCoverHours.start)
      setCustomEnd(leaveCoverHours.end)
      setPhase({ kind: 'pickCustomManager', ...next })
      return
    }
    setPhase({ kind: 'pickSlotManager', ...next })
  }

  function projectForLocation(locationType: ManagerLocationType, locationId?: string): Project | undefined {
    if ((locationType !== 'project' && locationType !== 'small_work') || !locationId) return undefined
    return allWorks.find((project) => project.id === locationId)
  }

  function usesOperativePath(person: BookLabourCandidate, locationType: ManagerLocationType, project?: Project) {
    return person.usesOperativeProjectBookings && Boolean(project) && (locationType === 'project' || locationType === 'small_work')
  }

  // Rulebook 1.20.2 (`bookingRequestIdentity`): "already booked" only when the place AND the custom times match —
  // a second weekend booking at the same place with other times is a new booking, never silently skipped.
  function duplicateManager(
    userId: string,
    slot: ManagerSlot,
    locationType: ManagerLocationType,
    locationId?: string,
    custom?: string,
    workStart?: string,
    workEnd?: string,
    breakOff?: boolean,
    /** Rulebook 1.125.0 (P185): the rate this booking would store (`createRateFields`); missing = the organisation's. */
    otMultiplierOverride?: number
  ) {
    const zone = organizationZoneOr()
    const wanted = bookingRequestIdentity({
      personId: userId,
      dayKey: orgDayKey(day, zone),
      timeSlot: slot,
      locationType,
      locationId: locationId ?? null,
      customLocationName: custom ?? null,
      workStartTime: workStart ?? null,
      workEndTime: workEnd ?? null,
      isBreakRemoved: breakOff === true,
      otMultiplierOverride: otMultiplierOverride ?? null,
    })
    return managerSiteBookings.some((existing) => managerBookingIdentity(existing, zone) === wanted)
  }

  function duplicateOperative(
    operativeId: string,
    projectId: string,
    slot: OperativeSlot,
    workStart?: string,
    workEnd?: string,
    breakOff?: boolean,
    /** Rulebook 1.125.0 (P185): the rate this booking would store (`createRateFields`); missing = the organisation's. */
    otMultiplierOverride?: number
  ) {
    // A booking under any id this person has had counts (`bookingIdsForPerson`). Rulebook 1.53.0: "the same booking"
    // is `isSameBookingRequest` (organisation day, canonical slot, clock minutes), never a raw text compare.
    const personIds = samePersonBookingIds(operativeId, users, operatives)
    const zone = organizationZoneOr()
    const wanted = {
      personId: operativeId,
      dayKey: orgDayKey(day, zone),
      timeSlot: slot,
      locationId: projectId,
      workStartTime: workStart ?? null,
      workEndTime: workEnd ?? null,
      isBreakRemoved: breakOff === true,
      otMultiplierOverride: otMultiplierOverride ?? null,
    }
    return bookings.some(
      (existing) =>
        personIds.has(String(existing.operativeId || '').toLowerCase()) &&
        bookingOccupiesDay(existing.status) &&
        isSameBookingRequest({ ...operativeBookingIdentityInput(existing, zone), personId: operativeId }, wanted)
    )
  }

  async function savePartyBookings(args: {
    slot: ManagerSlot
    locationType: ManagerLocationType
    locationId?: string
    customLocationName?: string
    workStart?: string
    workEnd?: string
    breakRemoved?: boolean
    /** Rulebook 1.32.0: `overtimeMultiplierCreateFields` for custom hours. */
    rateFields?: { otMultiplierOverride?: number }
    allowOperativeOverlap?: boolean
    /** Users ids the booker dropped from this day in the conflict list. */
    droppedUserIds?: ReadonlySet<string>
    /** Rulebook 1.41.0 §5: per users id, the overlapping bookings Replace removes with this booking (one batch). */
    replacedByUserId?: ReadonlyMap<string, BookingReplaceRef[]>
  }) {
    // Rulebook §37 (1.199.0): who this page saved before a refusal stopped the same booking is done, not asked about again.
    const request = JSON.stringify([
      orgDayKey(day, organizationZoneOr()), args.slot, args.locationType, args.locationId, args.customLocationName,
      args.workStart, args.workEnd, args.breakRemoved === true, args.rateFields,
    ])
    const savedKey = (person: BookLabourCandidate) => `${request}|${person.user.id}`
    const people = activeParty.filter((person) => !args.droppedUserIds?.has(person.user.id) && !savedHere.has(savedKey(person)))
    if (people.length === 0 || !organization?.id || !user?.id) return
    // Rulebook 1.60.0 §5: re-checked at save (a booking may have arrived since the selection).
    const lateBlocks = multiPersonBlocksFor(people)
    if (lateBlocks.length > 0) {
      setErrorBanner(
        `${lateBlocks.map((block) => block.name).join(', ')}: ${lateBlocks[0].message}`
      )
      return
    }
    const resolvedProject = projectForLocation(args.locationType, args.locationId)
    const operativeSlot = operativeSlotFromManager(args.slot)

    if (!args.allowOperativeOverlap) {
      const zone = organizationZoneOr()
      const key = orgDayKey(day, zone)
      const rows: BookingConflictRow[] = []
      for (const person of people) {
        // Rulebook 1.16.0 §5 (owner: clashes as orange rows everywhere): a manager's overlapping booking is an orange
        // row to tick or drop, like an operative's — never a blocking banner.
        if (
          !usesOperativePath(person, args.locationType, resolvedProject) &&
          duplicateManager(
            person.user.id,
            args.slot,
            args.locationType,
            args.locationId,
            args.customLocationName,
            args.workStart,
            args.workEnd,
            args.breakRemoved,
            args.rateFields?.otMultiplierOverride
          )
        ) {
          continue
        }
        const operativePath = usesOperativePath(person, args.locationType, resolvedProject)
        if (operativePath && !resolvedProject) continue
        // Rulebook §5 (`bookingRequestClashIds`; 1.53.0 overnight): the person's labour AND manager schedule bookings,
        // under every id they go by, the day before, the day and the day after are checked — the same check every
        // other booking sheet uses (`useLeaveConflictCheck.clashRowsFor`), whichever path this booking is written by.
        rows.push(
          ...leaveCheck
            .clashRowsFor(
              {
                id: person.user.id,
                userId: person.user.id,
                operativeIds: Array.from(new Set([person.bookingOperativeId, ...(leaveCheck.personForBooking(person.bookingOperativeId, person.displayName).operativeIds ?? [])])),
                email: person.user.email ?? null,
                name: person.displayName,
              },
              key,
              { timeSlot: operativePath ? operativeSlot : args.slot, workStartTime: args.workStart, workEndTime: args.workEnd }
            )
            .map((row) => ({ ...row, dayLabel: dayLine }))
        )
      }
      // Annual leave on this day (`bookingLeaveConflicts`), for every person in the party.
      rows.push(
        ...leaveCheck.rowsFor(
          people.map((person) => ({
            id: person.user.id,
            userId: person.user.id,
            // Rulebook 1.133.0 `leaveCheckPersonForBooking` (row 6 / P76): a row linked to the account counts too.
            operativeIds: Array.from(new Set([person.bookingOperativeId, ...(leaveCheck.personForBooking(person.bookingOperativeId, person.displayName).operativeIds ?? [])])),
            email: person.user.email ?? null,
            name: person.displayName,
          })),
          [key],
          { timeSlot: args.slot, workStartTime: args.workStart, workEndTime: args.workEnd }
        ).map((row) => ({ ...row, dayLabel: dayLine }))
      )
      if (rows.length > 0) {
        const choices = await conflictGate.choose(rows)
        if (choices === null) return
        const droppedUserIds = new Set([...choices.dropped].map((pair) => pair.split('|')[0]))
        if (people.every((person) => droppedUserIds.has(person.user.id))) return
        // Rulebook 1.41.0 §5: Replace — keyed `${usersId}|${dayKey}`; one day here.
        const replacedByUserId = new Map([...choices.replaced].map(([pair, refs]) => [pair.split('|')[0], refs]))
        void savePartyBookings({ ...args, allowOperativeOverlap: true, droppedUserIds, replacedByUserId })
        return
      }
    }

    setSaving(true)
    setErrorBanner(null)
    // Feedback sounds (guide §4): one sound for the whole party; nothing new written plays nothing (owner decision 4).
    let wrote = 0
    // Rulebook §37 (1.199.0): with several people the banner names whose booking was refused.
    let booking: (typeof people)[number] | null = null
    const savedNames: string[] = []
    const labourBooking = (person: (typeof people)[number]) => usesOperativePath(person, args.locationType, resolvedProject) && resolvedProject != null
    const alreadyBooked = (person: (typeof people)[number]) =>
      resolvedProject != null &&
      duplicateOperative(
        person.bookingOperativeId,
        resolvedProject.id,
        operativeSlot,
        args.workStart,
        args.workEnd,
        args.breakRemoved,
        args.rateFields?.otMultiplierOverride
      )
    // Several people booked together stay one group (rulebook §5), as on the phones.
    const bookingGroupId = groups.groupFor(
      [orgDayKey(day, organizationZoneOr()), resolvedProject?.id].join('|'),
      activeParty.map((person) => person.user.id),
      people.filter((person) => labourBooking(person) && !alreadyBooked(person)).map((person) => person.bookingOperativeId)
    )
    try {
      for (const person of people) {
        booking = person
        if (labourBooking(person) && resolvedProject) {
          if (alreadyBooked(person)) continue
          await createBooking({
            // The rulebook row's id: the catalogue row, or the users id when the person has none.
            operativeId: person.bookingOperativeId,
            projectId: resolvedProject.id,
            date: day,
            timeSlot: operativeSlot,
            bookedBy: bookingBookedByText(user),
            status: 'Confirmed',
            notes: '',
            workStartTime: args.workStart,
            workEndTime: args.workEnd,
            isBreakRemoved: args.breakRemoved === true,
            ...(args.rateFields ?? {}),
            bookingGroupId,
            organizationId: organization.id,
          }, { replaces: args.replacedByUserId?.get(person.user.id) })
          groups.saved(person.bookingOperativeId)
          savedHere.add(savedKey(person))
          savedNames.push(person.displayName)
          wrote += 1
        } else {
          if (duplicateManager(
            person.user.id,
            args.slot,
            args.locationType,
            args.locationId,
            args.customLocationName,
            args.workStart,
            args.workEnd,
            args.breakRemoved,
            args.rateFields?.otMultiplierOverride
          )) {
            continue
          }
          await saveManagerSiteBooking(organization.id, {
            userId: person.user.id,
            date: day,
            timeSlot: args.slot,
            locationType: args.locationType,
            locationId: args.locationId,
            customLocationName: args.customLocationName,
            workStartTime: args.workStart,
            workEndTime: args.workEnd,
            isBreakRemoved: args.breakRemoved === true,
            ...(args.rateFields ?? {}),
          }, { replaces: args.replacedByUserId?.get(person.user.id) })
          savedHere.add(savedKey(person))
          savedNames.push(person.displayName)
          wrote += 1
        }
      }
      groups.done()
      closeFlow()
      if (wrote > 0) feedback('bookingSaved')
    } catch (error) {
      const extra =
        error instanceof IosWriteValidationError && error.issues.length > 0 ? ` ${error.issues.join('; ')}` : ''
      const who = activeParty.length > 1 && booking ? `${booking.displayName}: ` : ''
      setErrorBanner(partialSaveMessage(`${who}${plainErrorMessage(error, 'Could not book')}${extra}`, savedNames))
      // Owner decision 3: a party only partly saved plays the error sound.
      feedback('actionRefused')
    } finally {
      setSaving(false)
    }
  }

  function onSelectProject(project: Project, smallWorksList: boolean) {
    const people = activeParty
    if (people.length === 1 && people[0].usesOperativeProjectBookings) {
      if (leaveCoverHours) {
        setCustomStart(leaveCoverHours.start)
        setCustomEnd(leaveCoverHours.end)
        setPhase({ kind: 'pickCustomOperative', project })
        return
      }
      setPhase({ kind: 'pickSlotOperative', project })
      return
    }
    toSlotManager({
      locationType: smallWorksList ? 'small_work' : 'project',
      locationId: project.id,
      returnRoute: { projectList: smallWorksList },
    })
  }

  function validateCustomAndSave(
    locationType: ManagerLocationType,
    locationId?: string,
    customLocationName?: string
  ) {
    const timesError = customHoursTimesError(customStart, customEnd)
    if (timesError) {
      setErrorBanner(timesError)
      return
    }
    // 1.13.0 lunch warning (`customHoursBreakWarning`).
    if (!confirmCustomHoursBreak(payroll, day, { timeSlot: 'CUSTOM_HOURS', workStartTime: customStart, workEndTime: customEnd, isBreakRemoved: breakRemoved })) {
      return
    }
    void savePartyBookings({
      slot: 'CUSTOM_HOURS',
      locationType,
      locationId,
      customLocationName,
      workStart: customStart,
      workEnd: customEnd,
      breakRemoved,
      rateFields: createRateFields,
    })
  }

  const isCustom = phase.kind === 'pickCustomManager' || phase.kind === 'pickCustomOperative'
  const title = isCustom ? 'Custom hours' : 'Book labour'
  if (user && !mayBook) return null

  // Display only (UI pack, owner request 2 Dec): figures counted from the list the page already has.
  const leaveCoverCount = candidates.filter((person) => person.leaveCover).length
  const bandStats: StatItem[] =
    phase.kind === 'pickPerson' && listPhase === 'ready' && candidates.length > 0
      ? [
          { value: candidates.length, label: 'unbooked', tone: 'red' },
          ...(leaveCoverCount > 0 ? [{ value: leaveCoverCount, label: 'half-day unbooked', tone: 'amber' as const }] : []),
        ]
      : []

  return (
    <PageShell className="bl-page">
      <PageBand
        back={{ label: 'Back', onClick: phase.kind === 'pickPerson' ? closeFlow : goBack }}
        title={title}
        subtitle={dayLine}
      >
        <StatRow items={bandStats} />
      </PageBand>

      {errorBanner ? (
        <div className="stay-in-view">
          <Note tone="red" role="alert">
            {errorBanner}
          </Note>
        </div>
      ) : null}

      {phase.kind === 'pickPerson' && (
        <PickPerson
          dayLine={dayLine}
          candidates={candidates}
          phase={listPhase}
          multiSelect={multiSelect}
          selectedIds={selectedIds}
          onToggleMulti={() => {
            setMultiSelect((value) => !value)
            setSelectedIds(new Set())
          }}
          onToggleId={(id) => {
            setSelectedIds((prev) => {
              const next = new Set(prev)
              if (next.has(id)) next.delete(id)
              else next.add(id)
              return next
            })
          }}
          onSelectAll={(ids) => setSelectedIds(new Set(ids))}
          onPick={(person) => beginBooking([person])}
          onContinue={() => {
            if (selectedBlocks.length > 0) return
            beginBooking(candidates.filter((c) => selectedIds.has(c.id)))
          }}
          blocked={
            <MultiPersonBookingBlocks
              blocks={selectedBlocks}
              daysText={blockDaysText}
              onRemove={(personKey) =>
                setSelectedIds((prev) => {
                  const next = new Set(prev)
                  next.delete(personKey)
                  return next
                })
              }
            />
          }
          continueBlocked={selectedBlocks.length > 0}
        />
      )}

      {phase.kind !== 'pickPerson' && fallbackPerson ? (
        <PersonSummary people={activeParty} dayLine={dayLine} />
      ) : null}

      {(phase.kind === 'pickDestination' ||
        phase.kind === 'pickOtherLocation' ||
        phase.kind === 'pickProject') && (
        <BookToSelector
          otherEnabled={otherEnabled}
          selected={
            phase.kind === 'pickOtherLocation'
              ? 'other'
              : phase.kind === 'pickProject'
                ? phase.smallWorks
                  ? 'smallWorks'
                  : 'projects'
                : undefined
          }
          onOther={() => {
            if (!otherEnabled) return
            setPhase({ kind: 'pickOtherLocation' })
          }}
          onProjects={() => {
            setProjectSearch('')
            setPhase({ kind: 'pickProject', smallWorks: false })
          }}
          onSmallWorks={() => {
            setProjectSearch('')
            setPhase({ kind: 'pickProject', smallWorks: true })
          }}
        />
      )}

      {phase.kind === 'pickOtherLocation' && (
        <LocationList
          picks={otherPicks}
          onPick={(pick) =>
            toSlotManager({
              locationType: pick.locationType,
              customLocationName: pick.customLocationName,
              returnRoute: 'other',
            })
          }
        />
      )}

      {phase.kind === 'pickProject' && (
        <ProjectList
          smallWorks={phase.smallWorks}
          search={projectSearch}
          onSearch={setProjectSearch}
          list={phase.smallWorks ? liveSmallWorks : liveProjects}
          onPick={(project) => onSelectProject(project, phase.smallWorks)}
        />
      )}

      {phase.kind === 'pickSlotManager' && (
        <SlotPicker
          label={slotLocationLabel(phase, allWorks)}
          dayLine={dayLine}
          day={day}
          policy={payroll}
          disabled={saving}
          onSlot={(slot) =>
            void savePartyBookings({
              slot,
              locationType: phase.locationType,
              locationId: phase.locationId,
              customLocationName: phase.customLocationName,
            })
          }
          onCustom={() =>
            setPhase({
              kind: 'pickCustomManager',
              locationType: phase.locationType,
              locationId: phase.locationId,
              customLocationName: phase.customLocationName,
              returnRoute: phase.returnRoute,
            })
          }
        />
      )}

      {phase.kind === 'pickSlotOperative' && (
        <SlotPicker
          label={`${phase.project.jobNumber} ${phase.project.siteName}`}
          dayLine={dayLine}
          day={day}
          policy={payroll}
          disabled={saving}
          onSlot={(slot) =>
            void savePartyBookings({
              slot,
              locationType: jobKind(phase.project, phase.project.collection) === 'smallWorks' ? 'small_work' : 'project',
              locationId: phase.project.id,
            })
          }
          onCustom={() => setPhase({ kind: 'pickCustomOperative', project: phase.project })}
        />
      )}

      {(phase.kind === 'pickCustomManager' || phase.kind === 'pickCustomOperative') && (
        <CustomHoursForm
          start={customStart}
          end={customEnd}
          breakRemoved={breakRemoved}
          policy={payroll}
          date={day}
          saving={saving}
          onStart={setCustomStart}
          onEnd={setCustomEnd}
          onBreak={setBreakRemoved}
          rateField={<CreateOvertimeRateField dayKey={dayKey(day)} value={customRate} onChange={setCustomRate} />}
          otMultiplierOverride={customRate}
          onSave={() => {
            if (phase.kind === 'pickCustomManager') {
              validateCustomAndSave(phase.locationType, phase.locationId, phase.customLocationName)
            } else {
              validateCustomAndSave(
                jobKind(phase.project, phase.project.collection) === 'smallWorks' ? 'small_work' : 'project',
                phase.project.id
              )
            }
          }}
        />
      )}

      {conflictGate.dialog}
    </PageShell>
  )
}

function slotLocationLabel(
  phase: Extract<Phase, { kind: 'pickSlotManager' }>,
  projects: Project[]
): string {
  if (phase.locationType === 'office') return 'Office'
  if (phase.locationType === 'working_from_home') return 'Working from home'
  if (phase.locationType === 'site_survey') return 'Site survey'
  if (phase.locationType === 'custom') return phase.customLocationName || 'Custom'
  const project = projects.find((p) => p.id === phase.locationId)
  return project ? `${project.jobNumber} ${project.siteName}` : 'Site'
}

/*
 * Everything below is presentational (UI pack, owner request 2 Dec 2026): each part renders what it is given and calls
 * the handler it is given.
 */

export function PersonSummary({ people, dayLine }: { people: BookLabourCandidate[]; dayLine: string }) {
  const first = people[0]
  let title = 'No one selected'
  let subtitle = dayLine
  if (people.length === 1) title = people[0].displayName
  else if (people.length <= 3) {
    title = people.map((p) => p.displayName).join(', ')
    subtitle = `${people.length} people · ${dayLine}`
  } else if (people.length > 3) {
    title = `${people.length} people`
    subtitle = `${people
      .slice(0, 2)
      .map((p) => p.displayName)
      .join(', ')} +${people.length - 2} · ${dayLine}`
  }
  return (
    <section className="pu-card">
      <div className="pu-item">
        <Avatar name={first?.displayName || 'P'} operative={first?.user.permissions.operativeMode} />
        <span className="grow">
          <b className="bl-ellipsis">{title}</b>
          <small className="pu-sub">{subtitle}</small>
        </span>
      </div>
    </section>
  )
}

function Avatar({ name, operative }: { name: string; operative?: boolean }) {
  return (
    <IconTile tone={operative ? 'blue' : 'purple'} round>
      {initialsFrom(name)}
    </IconTile>
  )
}

function RoleChips({ person }: { person: BookLabourCandidate }) {
  return (
    <span className="bl-chips">
      {person.roleChips.map((chip) => (
        <Chip key={chip} tone={chip === 'Operative' ? 'blue' : 'purple'}>
          {chip}
        </Chip>
      ))}
      {person.tradeDisplay ? <Chip tone="outline">{person.tradeDisplay}</Chip> : null}
    </span>
  )
}

function StateCard({ title, children, busy }: { title?: ReactNode; children?: ReactNode; busy?: boolean }) {
  return (
    <section className="pu-card" aria-busy={busy || undefined} role={busy ? 'status' : undefined}>
      <EmptyState
        tile={busy ? <span className="bl-spinner" aria-hidden="true" /> : undefined}
        title={title}
        description={children}
      />
    </section>
  )
}

export function PickPerson({
  dayLine,
  candidates,
  phase,
  multiSelect,
  selectedIds,
  onToggleMulti,
  onToggleId,
  onSelectAll,
  onPick,
  onContinue,
  blocked,
  continueBlocked,
}: {
  blocked?: ReactNode
  continueBlocked?: boolean
  dayLine: string
  candidates: BookLabourCandidate[]
  phase: BookLabourListPhase
  multiSelect: boolean
  selectedIds: Set<string>
  onToggleMulti: () => void
  onToggleId: (id: string) => void
  /** Ticks every listed person (multi-select only); an empty list clears the ticks. */
  onSelectAll?: (ids: string[]) => void
  onPick: (person: BookLabourCandidate) => void
  onContinue: () => void
}) {
  if (phase === 'error') {
    return (
      <StateCard title="Unbooked labour did not load">
        Check your connection and open Book labour again.
      </StateCard>
    )
  }
  if (phase === 'noAccess') {
    return (
      <StateCard title={<>You can&apos;t see unbooked labour for the whole company</>}>
        Unbooked labour is listed for people who can see every booking. Ask an admin to book this day.
      </StateCard>
    )
  }
  if (phase === 'loading') {
    return <StateCard busy title="Loading unbooked labour…" />
  }
  if (candidates.length === 0) {
    return (
      <StateCard title="Everyone is booked">No unbooked team members for this day.</StateCard>
    )
  }
  const allSelected = candidates.every((person) => selectedIds.has(person.id))
  return (
    <div className="bl-pick">
      <Card
        title={multiSelect ? 'Select people' : 'Select a person'}
        subtitle={`${dayLine} · ${candidates.length} unbooked`}
        actions={
          <span className="bl-actions">
            {multiSelect && onSelectAll ? (
              <PuButton
                size="sm"
                onClick={() => onSelectAll(allSelected ? [] : candidates.map((person) => person.id))}
              >
                {allSelected ? 'Clear' : 'Select all'}
              </PuButton>
            ) : null}
            <PuButton
              size="sm"
              variant={multiSelect ? 'primary' : undefined}
              aria-pressed={multiSelect}
              onClick={onToggleMulti}
            >
              {multiSelect ? 'Multi-select on' : 'Multi-select'}
            </PuButton>
          </span>
        }
      >
        <div className="pu-list">
          {candidates.map((person) => {
            const selected = selectedIds.has(person.id)
            return (
              <button
                key={person.id}
                type="button"
                onClick={() => (multiSelect ? onToggleId(person.id) : onPick(person))}
                aria-pressed={multiSelect ? selected : undefined}
                className={`pu-item bl-person${multiSelect && selected ? ' on' : ''}`}
              >
                {multiSelect ? (
                  <span className={`bl-check${selected ? ' on' : ''}`} aria-hidden="true">
                    {selected ? '✓' : ''}
                  </span>
                ) : null}
                <Avatar name={person.displayName} operative={person.user.permissions.operativeMode} />
                <span className="grow">
                  <b className="bl-ellipsis">{person.displayName}</b>
                  <RoleChips person={person} />
                  {person.leaveCover ? (
                    <small className="bl-cover">{person.leaveCover.line}</small>
                  ) : null}
                </span>
                {person.leaveCover ? (
                  <Chip tone="amber">Half-day unbooked</Chip>
                ) : (
                  <Chip tone="red">Unbooked</Chip>
                )}
                {!multiSelect ? (
                  <span className="bl-chev" aria-hidden="true">
                    ›
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </Card>
      {multiSelect ? blocked : null}
      {multiSelect ? (
        <div className="bl-sticky">
          <span className="bl-sticky-count">
            {selectedIds.size === 0 ? 'No one selected' : `${selectedIds.size} selected`}
          </span>
          <button
            type="button"
            disabled={selectedIds.size === 0 || continueBlocked}
            onClick={onContinue}
            className="pu-btn primary bl-continue"
          >
            {selectedIds.size === 0 ? 'Continue' : `Continue · ${selectedIds.size}`}
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function BookToSelector({
  otherEnabled,
  selected,
  onOther,
  onProjects,
  onSmallWorks,
}: {
  otherEnabled: boolean
  selected?: BookToTab
  onOther: () => void
  onProjects: () => void
  onSmallWorks: () => void
}) {
  const cells: { id: BookToTab; label: string; enabled: boolean; onClick: () => void }[] = [
    { id: 'other', label: 'Other', enabled: otherEnabled, onClick: onOther },
    { id: 'projects', label: 'Projects', enabled: true, onClick: onProjects },
    { id: 'smallWorks', label: 'Small works', enabled: true, onClick: onSmallWorks },
  ]
  return (
    <Card title="Book to">
      <div className="bl-dest" role="group" aria-label="Book to">
        {cells.map((cell) => (
          <button
            key={cell.id}
            type="button"
            disabled={!cell.enabled}
            onClick={cell.onClick}
            aria-pressed={selected === cell.id}
            className={`bl-dest-btn bl-dest-${cell.id}${selected === cell.id ? ' on' : ''}`}
          >
            {cell.label}
          </button>
        ))}
      </div>
    </Card>
  )
}

export function LocationList({
  picks,
  onPick,
}: {
  picks: ScheduleLocationPick[]
  onPick: (pick: ScheduleLocationPick) => void
}) {
  return (
    <Card title="Select location">
      {picks.length === 0 ? (
        <CardBody>
          <p className="pu-muted bl-small">No saved Other locations. Add a custom one for this booking.</p>
        </CardBody>
      ) : (
        <div className="pu-list">
          {picks.map((pick) => (
            <button key={pick.id} type="button" onClick={() => onPick(pick)} className="pu-item">
              <span className="grow">
                <b>{pick.title}</b>
              </span>
              <span className="bl-chev" aria-hidden="true">
                ›
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="bl-custom-loc">
        <CustomOtherLocationField
          onUse={(name) => {
            const pick = oneOffCustomLocationPick(name)
            if (pick) onPick(pick)
          }}
        />
      </div>
    </Card>
  )
}

export function ProjectList({
  smallWorks,
  search,
  onSearch,
  list,
  onPick,
}: {
  smallWorks: boolean
  search: string
  onSearch: (value: string) => void
  list: Project[]
  onPick: (project: Project) => void
}) {
  const q = search.trim().toLowerCase()
  const filtered = q
    ? list.filter((project) =>
        [project.jobNumber, project.siteName, project.siteAddress, project.townCity, project.postcode]
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
    : list
  if (list.length === 0) {
    return (
      <StateCard title={`No live ${smallWorks ? 'small works' : 'projects'}`}>Create or activate work to book here.</StateCard>
    )
  }
  return (
    <Card title={smallWorks ? 'Active small works' : 'Active projects'} count={filtered.length}>
      <div className="pu-toolbar">
        <label className="pu-field">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={smallWorks ? 'Search small works…' : 'Search projects…'}
            aria-label={smallWorks ? 'Search small works' : 'Search projects'}
          />
        </label>
      </div>
      <div className="pu-list">
        {filtered.length === 0 ? (
          <EmptyState title="No matches" />
        ) : (
          filtered.map((project) => (
            <button key={project.id} type="button" onClick={() => onPick(project)} className="pu-item">
              <IconTile tone={smallWorks ? 'amber' : 'green'} size="sm">
                {smallWorks ? 'SW' : 'P'}
              </IconTile>
              <span className="grow">
                <b className="bl-ellipsis">
                  <span className={smallWorks ? 'bl-job-sw' : 'bl-job-p'}>{project.jobNumber}</span> {project.siteName}
                </b>
                <small className="pu-sub bl-ellipsis">{projectLocality(project)}</small>
              </span>
              <span className="bl-chev" aria-hidden="true">
                ›
              </span>
            </button>
          ))
        )}
      </div>
    </Card>
  )
}

export function SlotPicker({
  label,
  dayLine,
  day,
  policy,
  disabled,
  onSlot,
  onCustom,
}: {
  label: string
  dayLine: string
  day: Date
  policy: OrgPayrollTimePolicy
  disabled: boolean
  onSlot: (slot: ManagerSlot) => void
  onCustom: () => void
}) {
  return (
    <Card title={label} subtitle={dayLine}>
      <CardBody>
        <span className="pu-label">Select slot</span>
        <div className="bl-slots">
          {(
            [
              ['FULL_DAY', 'FULL DAY'],
              ['AM', 'AM'],
              ['PM', 'PM'],
            ] as const
          )
            // Rulebook 1.13.0 (Q2, `allowedTimeSlotsOnDay`): Saturday and Sunday are Custom hours only.
            .filter(([slot]) => slotOfferedOnDate(slot, day, policy))
            .map(([slot, title]) => (
              <button
                key={slot}
                type="button"
                disabled={disabled}
                onClick={() => onSlot(slot)}
                className="bl-slot"
              >
                {title}
              </button>
            ))}
        </div>
        {/* Rulebook 1.17.0 (`weekendBookingNotes`). */}
        {weekendNotesForDates([day], policy).map((note) => (
          <p key={note} className="pu-muted bl-small">
            {note}
          </p>
        ))}
        <button type="button" disabled={disabled} onClick={onCustom} className="bl-slot bl-slot-wide">
          Custom
        </button>
      </CardBody>
    </Card>
  )
}

export function CustomHoursForm({
  start,
  end,
  breakRemoved,
  policy,
  date,
  saving,
  onStart,
  onEnd,
  onBreak,
  onSave,
  rateField,
  otMultiplierOverride = null,
}: {
  start: string
  end: string
  breakRemoved: boolean
  policy: OrgPayrollTimePolicy
  /** The booking day: its own rule prices the hours (1.18.0 per-day rows on a weekend). */
  date: Date
  saving: boolean
  onStart: (value: string) => void
  onEnd: (value: string) => void
  onBreak: (value: boolean) => void
  onSave: () => void
  rateField?: ReactNode
  /** Rulebook 1.43.0: the overtime rate chosen in `rateField` (null = the organisation's), priced in the preview. */
  otMultiplierOverride?: number | null
}) {
  return (
    <Card>
      <CardBody>
        <HoursTimelinePicker
          start={start}
          end={end}
          breakRemoved={breakRemoved}
          policy={policy}
          date={date}
          otMultiplierOverride={otMultiplierOverride}
          onStart={onStart}
          onEnd={onEnd}
          onBreak={onBreak}
        />
        {rateField}
      </CardBody>
      <div className="bl-sticky bl-sticky-in-card">
        <button type="button" disabled={saving} onClick={onSave} className="pu-btn primary block">
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Card>
  )
}
