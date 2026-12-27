'use client'
import { plainErrorMessage } from '@/lib/errors/plainError'
import { OvertimeRateField } from '@/components/overtime/OvertimeRateField'

import { useEffect, useMemo, useState } from 'react'
import { Modal } from '@/components/ui'
import { formatAbbreviatedDayInZone } from '@/lib/orgTime/zoneTime'
import { FilterChip } from '@/components/ios/primitives'
import { HoursBreakdownCard } from '@/components/schedule/HoursBreakdownCard'
import { HoursTimelinePicker } from '@/components/scheduling/HoursTimelinePicker'
import {
  bookingDayKey,
  confirmCustomHoursBreak,
  customHoursPrefillForDate,
  hoursBreakdownForDates,
} from '@/lib/scheduling/bookingSlotRules'
import { CustomOtherLocationField } from '@/components/scheduling/CustomOtherLocationField'
import { useAuthStore } from '@/lib/stores/authStore'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { allReplacedBookings, useBookingConflictGate } from '@/components/scheduling/BookingConflictRows'
import type { BookingReplaceOptions } from '@/lib/stores/bookingStore'
import { useLeaveConflictCheck } from '@/components/scheduling/useLeaveConflictCheck'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { bookableWorks } from '@/lib/access/workAccess'
import { useDeadlineAssignedProjectIds } from '@/lib/deadlines/useDeadlineAssignedProjectIds'
import { findOperativeForUser } from '@/lib/operatives/operativeRosterUtils'
import { bookingRowUserId } from '@/lib/daily-overview/bookingRowUser'
import { rateOnScreen } from '@/lib/daily-overview/bookingSheetRate'
import { splitBookingMoveCatalogues } from '@/lib/projects/bookingMoveCatalogues'
import { bookingBookedByText, worksInTab, worksTabCounts } from '@/lib/canonical'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import {
  DEFAULT_MY_SCHEDULE,
  DEFAULT_PAYROLL_POLICY,
  enabledScheduleLocationPicks,
  loadOrganizationDetails,
  oneOffCustomLocationPick,
  type MyScheduleOptions,
  type OrgPayrollTimePolicy,
  type ScheduleLocationPick,
} from '@/lib/settings/organizationSettings'
import type { ManagerLocationType, ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { OverviewPersonRow } from '@/lib/daily-overview/buildDailyOverview'
import type { Project } from '@/types'
import { hasAdminAccess } from '@/lib/permissions'
import { userBookingRemoveAction } from '@/lib/access/bookingAccess'
import { canBookOtherLocationsFor, customHoursTimesError, editSlotBreakWarningHours, normalizeDocumentId, organizationOvertimeMultiplier, overtimeMultiplierMoveFields } from '@/lib/canonical'
import { useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { webJobAccessViewer } from '@/lib/access/readPlan'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { feedback } from '@/lib/feedbackSounds/feedback'
import {
  sheetSlotChoiceFromRaw,
  sheetSlotOptions,
  sheetSlotSave,
  type SheetBookingCollection,
} from '@/lib/daily-overview/bookingSheetSlot'
import type { ScheduleSlotChoice } from '@/lib/scheduling/scheduleUtils'

type DestTab = 'other' | 'projects' | 'smallWorks'
type StatusFilter = 'active' | 'upcoming' | 'completed'

export type OverviewBookingTarget = OverviewPersonRow | {
  id: string
  name: string
  kind: 'manager'
  bookingId: string
  userId: string
  operativeId?: string
  timeSlotRaw?: string
  workStartTime?: string
  workEndTime?: string
  locationType?: ManagerLocationType
  customLocationName?: string
  projectId?: string
}

/** Other books the person on the manager schedule, which needs their users account (never a guessed one). */
const OTHER_NEEDS_ACCOUNT_MESSAGE = 'This person needs a user account to be booked to Other.'

/**
 * Rulebook 1.41.0 §5 with the 1.39 moves: moving a booking to the other kind is one batch (create + the source's delete
 * and tombstone), and a Replace needs its own checked transaction, so the two are not combined. A move that would also
 * replace says so and writes nothing (choose ✓ to book both, or ✕).
 */
const REPLACE_ON_MOVE_MESSAGE =
  'Replace is not available when the booking moves to a different kind of booking. Nothing was saved — choose ✓ to keep both, or ✕.'

export function DailyOverviewBookingSheet({
  row,
  day,
  onClose,
}: {
  row: OverviewBookingTarget
  day: Date
  onClose: () => void
}) {
  const { user, organization } = useAuthStore()
  const deadlineAssignedProjectIds = useDeadlineAssignedProjectIds()
  const { bookings, updateBooking, moveManagerSiteBookingIntoBookings } = useBookingStore()
  const {
    managerSiteBookings,
    updateManagerSiteBooking,
    moveBookingIntoManagerSchedule,
  } = useManagerScheduleStore()
  const { projects, smallWorks, loadProjects, loadSmallWorks } = useProjectStore()
  const { operatives, managers } = useOperativeStore()
  const { users, userIdAliases } = useOrgUserStore()
  const [tab, setTab] = useState<DestTab | undefined>(undefined)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active')
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scheduleOpts, setScheduleOpts] = useState<MyScheduleOptions>({
    ...DEFAULT_MY_SCHEDULE,
    customItemEnabled: {},
  })
  const [payroll, setPayroll] = useState<OrgPayrollTimePolicy>(DEFAULT_PAYROLL_POLICY)
  const [workStartTime, setWorkStartTime] = useState(row.workStartTime || DEFAULT_PAYROLL_POLICY.standardDayStart)
  const [workEndTime, setWorkEndTime] = useState(row.workEndTime || DEFAULT_PAYROLL_POLICY.standardDayEnd)
  const [breakRemoved, setBreakRemoved] = useState(false)
  // The break as the sheet opened: a change made elsewhere while it is open is not this person's change.
  const [openedBreakRemoved, setOpenedBreakRemoved] = useState(false)
  // Full day / Custom (rulebook §4.3 `allowedTimeSlotsOnDay`; a stored AM / PM keeps its own slot). Opens on the
  // booking's stored slot, so saving a Full day booking without changes keeps it a Full day.
  const storedSlot = sheetSlotChoiceFromRaw(row.timeSlotRaw, row)
  const [slot, setSlot] = useState<ScheduleSlotChoice>(storedSlot)
  // Rulebook 1.29.0 §25: the labour booking's own overtime rate (`otMultiplierOverride`; null = the organisation's).
  const rateNow = (() => {
    const stored =
      bookings.find((entry) => entry.id === row.bookingId)?.otMultiplierOverride ??
      managerSiteBookings.find((entry) => entry.id === row.bookingId)?.otMultiplierOverride
    return typeof stored === 'number' ? stored : null
  })()
  // The stored rate the field was last filled from.
  const [rateSeen, setRateSeen] = useState<number | null>(rateNow)
  const [overtimeRate, setOvertimeRate] = useState<number | null>(rateNow)
  // A rate picked in this sheet stays, also after a save of it was refused and the stored one is back.
  const [ratePicked, setRatePicked] = useState(false)
  // Rulebook 1.32.0 (review fix r274 S4): the rate travels with every save — hours, another job, Other — and with a
  // move to the other collection (a new document); never stored when it equals the organisation's (decision A).
  const { data: rateOrgDocument } = useOrganizationDocument()
  const rateFields = (newDocument: boolean) =>
    overtimeMultiplierMoveFields({
      stored: rateNow,
      chosen: overtimeRate,
      organizationMultiplier: organizationOvertimeMultiplier(rateOrgDocument ?? {}, bookingDayKey(day), timeZone),
      newDocument,
    })
  // Whether the person touched the times on screen (only stops the prefill below from following the day).
  const [hoursEdited, setHoursEdited] = useState(false)
  const leaveCheck = useLeaveConflictCheck(payroll)
  const leaveGate = useBookingConflictGate('Save')
  // Rulebook 1.19.0 (`customHoursPrefillForDays`): a booking with no clock times opens with that day's own prefill —
  // a set-window Saturday's window, else the standard day in effect on the day — never today's weekday day.
  const prefill = customHoursPrefillForDate(day, payroll)

  useEffect(() => {
    if (!organization?.id) return
    loadProjects(organization.id)
    loadSmallWorks(organization.id)
    loadOrganizationDetails(organization.id)
      .then((details) => {
        if (details?.myScheduleOptions) setScheduleOpts(details.myScheduleOptions)
        if (details?.payrollTimePolicy) setPayroll(details.payrollTimePolicy)
      })
      .catch(() => {})
  }, [organization?.id, loadProjects, loadSmallWorks])

  // Seed once per booking (render-time, not an effect). Later store updates must not wipe slider changes.
  const [seededFor, setSeededFor] = useState<{ bookingId: string | undefined } | null>(null)
  const seedingNewBooking = !seededFor || seededFor.bookingId !== row.bookingId
  if (seedingNewBooking) {
    setSeededFor({ bookingId: row.bookingId })
    setHoursEdited(false)
    const operative = bookings.find((entry) => entry.id === row.bookingId)
    const manager = managerSiteBookings.find((entry) => entry.id === row.bookingId)
    const storedBreakRemoved = operative?.isBreakRemoved === true || manager?.isBreakRemoved === true
    setBreakRemoved(storedBreakRemoved)
    setOpenedBreakRemoved(storedBreakRemoved)
    setRateSeen(rateNow)
    setOvertimeRate(rateNow)
    setRatePicked(false)
    setSlot(sheetSlotChoiceFromRaw(row.timeSlotRaw, row))
    setWorkStartTime(row.workStartTime || prefill.start)
    setWorkEndTime(row.workEndTime || prefill.end)
  } else if (rateNow !== rateSeen) {
    setRateSeen(rateNow)
    setOvertimeRate(rateOnScreen({ shown: overtimeRate, picked: ratePicked, now: rateNow }))
  }

  // Until the hours are edited, a booking with no clock times follows the day's prefill as it loads.
  const prefillKey = [row.bookingId, row.workStartTime, row.workEndTime, prefill.start, prefill.end].join('|')
  const [prevPrefillKey, setPrevPrefillKey] = useState<string | null>(null)
  if (prevPrefillKey !== prefillKey) {
    setPrevPrefillKey(prefillKey)
    if (!seedingNewBooking && !hoursEdited && !(row.workStartTime && row.workEndTime)) {
      setWorkStartTime(row.workStartTime || prefill.start)
      setWorkEndTime(row.workEndTime || prefill.end)
    }
  }

  const catalogues = useMemo(() => splitBookingMoveCatalogues(projects, smallWorks), [projects, smallWorks])
  // Rulebook 1.21.0 §21 (`bookableJobs`): the jobs this viewer may book onto — visible, not inactive and writable
  // (`canWriteBooking`); the job's dates are never checked. The tabs below only sort that list.
  const timeZone = useOrganizationTimeZone()
  const accessInput = {
    user,
    operatives,
    managers,
    bookings,
    managerBookings: managerSiteBookings,
    deadlineAssignedProjectIds,
  }
  const visibleProjects = useMemo(
    () => bookableWorks({ ...accessInput, projects: catalogues.projects, catalogue: 'projects' }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogues.projects, user, operatives, managers, bookings, managerSiteBookings, deadlineAssignedProjectIds]
  )
  const visibleSmallWorks = useMemo(
    () => bookableWorks({ ...accessInput, projects: catalogues.smallWorks, catalogue: 'smallWorks' }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogues.smallWorks, user, operatives, managers, bookings, managerSiteBookings, deadlineAssignedProjectIds]
  )
  const otherPicks = enabledScheduleLocationPicks(scheduleOpts)
  const catalogue = tab === 'smallWorks' ? visibleSmallWorks : visibleProjects
  // `now` left out: the rulebook reads the clock itself (`now ?? Date.now()`), the same instant as before.
  const counts = worksTabCounts(catalogue, undefined, timeZone)
  const filtered = worksInTab(catalogue, statusFilter, undefined, timeZone).filter((project) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return project.siteName.toLowerCase().includes(q) || project.jobNumber.toLowerCase().includes(q)
  })

  // Guardrail 1: the booking's account comes from the rulebook (`resolveBookingPerson` via `bookingRowUserId`): the
  // operatives row's `linkedUserId`, then a users document under the stored id, then a non-blank email. A row with a
  // blank email and no link has no account here, so "Other" refuses instead of booking someone else.
  const resolvedUserId = useMemo(() => {
    if (row.userId) return row.userId
    if (!row.operativeId) return undefined
    return bookingRowUserId(row.operativeId, { operatives, users, userIdAliases })
  }, [row.userId, row.operativeId, operatives, users, userIdAliases])

  // Rulebook §2 (1.33.0): moving a labour booking to Other deletes it (there is no cancel), so it is offered only when
  // the viewer may also delete that booking (`bookingRemoveAction`), never refused half-way.
  const labourRemoveAction =
    row.kind === 'operative' && row.bookingId
      ? userBookingRemoveAction(
          user,
          { collection: 'bookings', projectId: row.projectId },
          [...projects, ...smallWorks].find((entry) => normalizeDocumentId(entry.id) === normalizeDocumentId(row.projectId)),
          managers
        )
      : 'delete'
  const otherForPerson = canBookOtherLocationsFor(webJobAccessViewer(user), resolvedUserId ? [resolvedUserId] : [])
  const otherAllowed = otherForPerson && labourRemoveAction === 'delete'

  const linkedOperative = useMemo(() => {
    if (row.operativeId) return operatives.find((entry) => normalizeDocumentId(entry.id) === normalizeDocumentId(row.operativeId))
    if (!resolvedUserId) return undefined
    const matchedUser = users.find((entry) => entry.id === resolvedUserId)
    return matchedUser ? findOperativeForUser(matchedUser, operatives) : undefined
  }, [row.operativeId, resolvedUserId, operatives, users])

  // Rulebook 1.126.0 `customHoursTimesError`. Only custom hours need it; a named slot carries no clock times.
  // A stored overnight booking whose times are not changed still saves.
  const timesChanged = !row.bookingId || workStartTime !== row.workStartTime || workEndTime !== row.workEndTime
  const timesError = slot === 'CUSTOM' && timesChanged ? customHoursTimesError(workStartTime, workEndTime) : null
  const hoursValid = timesError === null
  const slotOptions = sheetSlotOptions(day, storedSlot)

  // Rulebook 1.160.0 §4.3 (`editSlotSave`): the hours for the collection the booking is written to. A booking whose
  // hours were not changed keeps its stored slot, times and "No unpaid break": `write` is then empty, and a move to the
  // other collection carries them. Declared before the Hours breakdown below, which calls it while rendering:
  // `sourceCollection` must be initialised first (a `const` read before its line throws).
  const sourceCollection: SheetBookingCollection = row.kind === 'operative' ? 'bookings' : 'managerSiteBookings'
  function hoursSave(collection: SheetBookingCollection = sourceCollection) {
    return sheetSlotSave({
      choice: slot,
      collection,
      times: { workStartTime, workEndTime, isBreakRemoved: breakRemoved },
      openedTimes: { start: row.workStartTime || prefill.start, end: row.workEndTime || prefill.end },
      stored: {
        collection: sourceCollection,
        timeSlot: row.timeSlotRaw,
        workStartTime: row.workStartTime,
        workEndTime: row.workEndTime,
        isBreakRemoved: openedBreakRemoved,
      },
    })
  }

  // Rulebook 1.69.0 (`bookingHoursBreakdownDays`): the Hours breakdown box under the working hours in effect on the
  // day shown, with the booking's own overtime rate as chosen on screen (null = the organisation's).
  const breakdown = useMemo(
    () =>
      hoursBreakdownForDates(
        [day],
        { ...hoursSave().shown, otMultiplierOverride: overtimeRate },
        payroll
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slot, workStartTime, workEndTime, breakRemoved, overtimeRate, payroll, day, row.timeSlotRaw, row.workStartTime, row.workEndTime]
  )

  // 1.13.0 lunch warning (`customHoursBreakWarning`): the confirm step before custom hours are saved.
  const breakConfirmed = () => {
    const { shown, hoursChanged } = hoursSave()
    return confirmCustomHoursBreak(payroll, day, editSlotBreakWarningHours({ chip: slot, hoursChanged, hours: shown }))
  }

  // Rulebook 1.16.0 §5 (`bookingLeaveConflicts`): annual leave on this day is asked before the change saves; ✕ drops
  // the day, so nothing is saved. 1.41.0: Replace on the orange row gives the bookings to remove in the same batch
  // (`options.replaces`); null when nothing is to be saved.
  const leaveConfirmed = async (): Promise<BookingReplaceOptions | null> => {
    const operativeId = row.kind === 'operative' ? row.operativeId : linkedOperative?.id
    const userId = resolvedUserId || row.userId || null
    const personId = operativeId || userId
    if (!personId) return {}
    // Guardrail 1 (rulebook 1.101.0): a labour booking may be filed under the login account or an Operatives row;
    // the person is resolved under every id they go by.
    // Rulebook 1.133.0 (row 6 / P76): an account row with no Operatives row is resolved too, so a row linked to it counts.
    const resolved = leaveCheck.personForBooking(personId, row.name)
    const rows = leaveCheck.checkFor(
      {
        id: personId,
        userId: userId || resolved?.userId || null,
        operativeIds: resolved?.operativeIds ?? [],
        email:
          resolved?.email ??
          operatives.find((entry) => normalizeDocumentId(entry.id) === normalizeDocumentId(operativeId))?.email ??
          null,
        name: row.name,
      },
      day,
      row.bookingId ? [row.bookingId] : []
    )(hoursSave().shown)
    const choices = await leaveGate.choose(rows)
    if (choices === null) return null
    if (choices.dropped.size > 0) {
      onClose()
      return null
    }
    return { replaces: allReplacedBookings(choices) }
  }

  const saveToProject = async (project: Project, asSmallWork: boolean) => {
    if (!organization?.id || !row.bookingId || !user || !hoursValid) return
    if (!breakConfirmed()) return
    const replace = await leaveConfirmed()
    if (!replace) return
    setSaving(true)
    setError(null)
    try {
      if (row.kind === 'operative') {
        await updateBooking(row.bookingId, { projectId: project.id, ...hoursSave('bookings').write, ...rateFields(false) }, replace)
      } else if (linkedOperative) {
        const hours = hoursSave('bookings').shown
        if (replace.replaces?.length) throw new Error(REPLACE_ON_MOVE_MESSAGE)
        // Owner answer 11 Nov (item 4): the new labour booking and the manager site booking's delete with its
        // tombstone are one batch, so a refused write leaves both bookings as they were.
        await moveManagerSiteBookingIntoBookings({
          operativeId: linkedOperative.id,
          projectId: project.id,
          date: day,
          timeSlot: hours.timeSlot,
          bookedBy: bookingBookedByText(user),
          status: 'Confirmed',
          notes: '',
          workStartTime: hours.workStartTime,
          workEndTime: hours.workEndTime,
          isBreakRemoved: hours.isBreakRemoved,
          ...(rateFields(true) as { otMultiplierOverride?: number }),
          organizationId: organization.id,
        }, row.bookingId)
      } else {
        await updateManagerSiteBooking(organization.id, row.bookingId, {
          locationType: asSmallWork ? 'small_work' : 'project',
          locationId: project.id,
          customLocationName: undefined,
          ...hoursSave('managerSiteBookings').write,
          ...rateFields(false),
        }, replace)
      }
      onClose()
      feedback('bookingEdited')
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Could not update booking'))
      feedback('actionRefused')
    } finally {
      setSaving(false)
    }
  }

  const saveToOther = async (pick: ScheduleLocationPick) => {
    if (!organization?.id || !hoursValid) return
    // Refused before any check or write: a booking whose person has no resolved account is never moved to Other
    // under someone else (guardrail 1).
    if (!resolvedUserId) {
      setError(OTHER_NEEDS_ACCOUNT_MESSAGE)
      return
    }
    if (!breakConfirmed()) return
    const replace = await leaveConfirmed()
    if (!replace) return
    setSaving(true)
    setError(null)
    try {
      const { shown: hours, write } = hoursSave('managerSiteBookings')
      if (row.kind === 'operative' && row.bookingId) {
        if (replace.replaces?.length) throw new Error(REPLACE_ON_MOVE_MESSAGE)
        // The labour booking moves to the manager schedule: the new manager site booking and the labour booking's
        // delete with its tombstone are one batch (owner answer 11 Nov, item 4). Other is offered only when
        // `bookingRemoveAction` is `delete` (`otherAllowed`), so the delete is not refused.
        await moveBookingIntoManagerSchedule(organization.id, {
          userId: resolvedUserId,
          date: day,
          timeSlot: hours.timeSlot,
          locationType: pick.locationType,
          customLocationName: pick.customLocationName,
          workStartTime: hours.workStartTime,
          workEndTime: hours.workEndTime,
          isBreakRemoved: hours.isBreakRemoved,
          ...rateFields(true),
        }, row.bookingId)
      } else if (row.bookingId) {
        await updateManagerSiteBooking(organization.id, row.bookingId, {
          locationType: pick.locationType,
          locationId: undefined,
          customLocationName: pick.customLocationName,
          ...write,
          ...rateFields(false),
        }, replace)
      }
      onClose()
      if (row.bookingId) feedback('bookingEdited')
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Could not update booking'))
      feedback('actionRefused')
    } finally {
      setSaving(false)
    }
  }

  const saveHoursOnly = async () => {
    if (!organization?.id || !row.bookingId || !hoursValid) return
    const replace = await leaveConfirmed()
    if (!replace) return
    setSaving(true)
    setError(null)
    try {
      const hours = hoursSave().write
      if (row.kind === 'operative') {
        await updateBooking(row.bookingId, { ...hours, ...rateFields(false) }, replace)
      } else {
        await updateManagerSiteBooking(organization.id, row.bookingId, {
          ...hours,
          ...rateFields(false),
        }, replace)
      }
      onClose()
      feedback('bookingEdited')
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Could not update booking'))
      feedback('actionRefused')
    } finally {
      setSaving(false)
    }
  }

  const openTab = (next: DestTab) => {
    setTab(next)
    setSearch('')
    setStatusFilter('active')
  }

  return (
    <Modal
      open
      hue="daily"
      title={row.name}
      subtitle={`Change this booking · ${formatAbbreviatedDayInZone(day, organizationZoneOr())}`}
      onClose={onClose}
      footer={false}
    >
      {leaveGate.dialog}
      <div className="stack" style={{ gap: 14 }}>
        <div className="grid g3" style={{ gap: 8 }}>
          {/* Rulebook 1.32.0 §2: Other only when the viewer may book this person there (`canBookOtherLocationsFor`). */}
          <button
            type="button"
            className={`btn ${tab === 'other' ? 'primary' : ''}`}
            disabled={!otherAllowed}
            title={
              otherAllowed
                ? undefined
                : otherForPerson
                  ? 'Only an admin or a manager of this job can move this booking to Other.'
                  : 'Managers book Office, Working from home and Site survey for themselves only.'
            }
            onClick={() => openTab('other')}
          >
            Other
          </button>
          <button type="button" className={`btn ${tab === 'projects' ? 'primary' : ''}`} onClick={() => openTab('projects')}>
            Projects
          </button>
          <button type="button" className={`btn ${tab === 'smallWorks' ? 'primary' : ''}`} onClick={() => openTab('smallWorks')}>
            Small works
          </button>
        </div>
        {error ? <p className="banner" data-hue="red">{error}</p> : null}
        {saving ? <p className="muted small">Saving…</p> : null}
        {tab === 'other' ? (
          <div className="stack" style={{ gap: 12 }}>
            {otherPicks.length === 0 ? (
              <p className="muted small">No saved Other locations. Add a custom one for this booking.</p>
            ) : (
              <div className="rows">
                {otherPicks.map((pick) => (
                  <button
                    key={pick.id}
                    type="button"
                    className="ritem"
                    data-hue="daily"
                    disabled={saving || !hoursValid}
                    onClick={() => void saveToOther(pick)}
                  >
                    <span className="grow">
                      <span className="t">{pick.title}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            <CustomOtherLocationField
              disabled={saving || !hoursValid}
              onUse={(name) => {
                const pick = oneOffCustomLocationPick(name)
                if (pick) void saveToOther(pick)
              }}
            />
          </div>
        ) : null}
        {tab === 'projects' || tab === 'smallWorks' ? (
          <>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <FilterChip title={`Active · ${counts.active}`} selected={statusFilter === 'active'} onClick={() => setStatusFilter('active')} />
              <FilterChip title={`Upcoming · ${counts.upcoming}`} selected={statusFilter === 'upcoming'} onClick={() => setStatusFilter('upcoming')} />
              <FilterChip title={`Completed · ${counts.completed}`} selected={statusFilter === 'completed'} onClick={() => setStatusFilter('completed')} />
            </div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tab === 'smallWorks' ? 'Search small works…' : 'Search projects…'}
              className="in"
            />
            <div className="rows">
              {filtered.length === 0 ? (
                <p className="muted small">No {statusFilter} {tab === 'smallWorks' ? 'small works' : 'projects'}.</p>
              ) : (
                filtered.map((project) => (
                  <button
                    key={project.id}
                    type="button"
                    className="ritem"
                    data-hue={tab === 'smallWorks' ? 'sw' : 'proj'}
                    disabled={saving || !hoursValid}
                    onClick={() => void saveToProject(project, tab === 'smallWorks')}
                  >
                    <span className="grow">
                      <span className="t">
                        {project.jobNumber} · {project.siteName}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </>
        ) : null}
        <div className="stack" style={{ gap: 10 }}>
          <p className="eyebrow">Time slot</p>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Time slot">
            {slotOptions.map((opt) => (
              <FilterChip key={opt.value} title={opt.label} selected={slot === opt.value} onClick={() => setSlot(opt.value)} />
            ))}
          </div>
          {slot === 'CUSTOM' ? (
          <>
          <p className="eyebrow">Start and finish</p>
          <HoursTimelinePicker
            start={workStartTime}
            end={workEndTime}
            breakRemoved={breakRemoved}
            policy={payroll}
            date={day}
            showBreak
            otMultiplierOverride={overtimeRate}
            showBreakdown={false}
            onStart={(value) => {
              setHoursEdited(true)
              setWorkStartTime(value)
            }}
            onEnd={(value) => {
              setHoursEdited(true)
              setWorkEndTime(value)
            }}
            onBreak={(value) => {
              setHoursEdited(true)
              setBreakRemoved(value)
            }}
          />
          {row.kind === 'operative' || row.kind === 'manager' ? (
            <OvertimeRateField
              dayKey={bookingDayKey(day)}
              timeSlot="CUSTOM_HOURS"
              workStartTime={workStartTime}
              workEndTime={workEndTime}
              isBreakRemoved={breakRemoved}
              value={overtimeRate}
              onChange={(rate) => {
                setOvertimeRate(rate)
                setRatePicked(true)
              }}
            />
          ) : null}
          </>
          ) : null}
          <HoursBreakdownCard breakdown={breakdown} />
          <button type="button" className="btn primary" disabled={saving || !hoursValid} onClick={() => void saveHoursOnly()}>
            Save hours on this booking
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function managerBookingToTarget(booking: ManagerSiteBooking, name: string): OverviewBookingTarget {
  return {
    id: `mgr-${booking.id}`,
    name,
    kind: 'manager',
    bookingId: booking.id,
    userId: booking.userId,
    projectId: booking.locationId,
    locationType: booking.locationType,
    customLocationName: booking.customLocationName,
    timeSlotRaw: booking.timeSlot,
    workStartTime: booking.workStartTime,
    workEndTime: booking.workEndTime,
  }
}
