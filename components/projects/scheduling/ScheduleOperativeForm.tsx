'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { useAuthStore } from '@/lib/stores/authStore'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useBookingHistoryFrom } from '@/lib/stores/useBookingHistory'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { DEFAULT_PAYROLL_POLICY, loadOrganizationDetails, type OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import { bookingGroups } from '@/lib/bookings/bookingGroup'
import { bookingBookedByText, organizationOvertimeMultiplier, overtimeMultiplierCreateFields, type PayrollTimePolicyState } from '@/lib/canonical'
import { CreateOvertimeRateField } from '@/components/overtime/OvertimeRateField'
import { useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { dateFromDayKeyInZone } from '@/lib/orgTime/zoneTime'
import { MultiPersonBookingBlocks } from '@/components/scheduling/MultiPersonBookingBlocks'
import { multiPersonBlockDaysText, webMultiPersonBookingBlocks } from '@/lib/scheduling/multiPersonBookingCheck'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { bookableWorks } from '@/lib/access/workAccess'
import { mergeProjectsAndSmallWorks } from '@/lib/projects/workStatus'
import { isExactDuplicateBooking } from '@/lib/scheduling/bookingClashUtils'
import { confirmCustomHoursBreakForDates } from '@/lib/scheduling/bookingSlotRules'
import {
  allDraftPeopleResolved,
  buildDraftPersonDayStates,
  carryDayDecisions,
  carryDayDecisionsOverNewBookings,
  draftPersonStillListed,
  isExactDuplicateManagerBooking,
  personHasBookableDays,
  personHasPendingClashes,
  dayStateBooks,
  type DraftBookingPerson,
  type WizardStep,
  replacesNotYetTaken,
  markReplaced,
  partialSaveMessage,
  savedDaysAreDone,
} from '@/lib/scheduling/draftProjectBooking'
import type { ManagerLocationType } from '@/lib/scheduling/managerSiteBookingUtils'
import type { SchedulablePerson } from '@/lib/scheduling/scheduleRosterUtils'
import {
  slotKey,
  slotToFirestore,
  slotsTimesError,
  sortedDateSlots,
  type ScheduleDateSlot,
} from '@/lib/scheduling/scheduleUtils'
import { scheduleWorkKindLabel } from '@/lib/jobTypes/jobTypesStorage'
import { scheduleBookingClientLine } from '@/lib/maps/siteAddress'
import { ErrorBanner } from '@/components/dashboard/PageShell'
import { ScheduleBookingReviewStep } from '@/components/projects/scheduling/ScheduleBookingReviewStep'
import { ScheduleDatesStep } from '@/components/projects/scheduling/ScheduleDatesStep'
import { SchedulePersonPickerStep } from '@/components/projects/scheduling/SchedulePersonPickerStep'
import type { Project } from '@/types'
import { feedback } from '@/lib/feedbackSounds/feedback'
import { scheduleReturnHref } from '@/lib/scheduling/scheduleReturnWeek'
import { calendarDayKey, organizationMidnightOfCalendarDate } from '@/lib/orgTime/organizationWeek'

const STEP_LABELS: Record<WizardStep, string> = {
  dates: 'Dates',
  'pick-person': 'Add person',
  review: 'Review',
}

export function ScheduleOperativeForm({
  project,
  scheduleBasePath,
  managerLocationType = 'project',
}: {
  project: Project
  scheduleBasePath: string
  managerLocationType?: ManagerLocationType
}) {
  const router = useRouter()
  const { organization, user } = useAuthStore()
  const { operatives, loadOperatives, managers } = useOperativeStore()
  const { users, loadUsers } = useOrgUserStore()
  const { projects, smallWorks, loadProjects, loadSmallWorks } = useProjectStore()
  const { bookings, createBooking, loadBookings } = useBookingStore()
  const { managerSiteBookings, loadManagerSiteBookings, saveManagerSiteBooking } =
    useManagerScheduleStore()

  const [step, setStep] = useState<WizardStep>('dates')
  const [month, setMonth] = useState(new Date())
  const [quickDays, setQuickDays] = useState<number | null>(null)
  const [dateSlots, setDateSlots] = useState<Map<string, ScheduleDateSlot>>(new Map())
  const [draftPeople, setDraftPeople] = useState<DraftBookingPerson[]>([])
  const [expandedReviewPersonId, setExpandedReviewPersonId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Rulebook 1.16.0: annual leave on the chosen days is listed beside double bookings (`bookingLeaveConflicts`).
  const { bookings: holidays, loadBookings: loadHolidays } = useHolidayStore()
  // Rulebook 1.23.0: the whole working-hours state, so clashes and leave on each booked day use that day's hours.
  const [payrollPolicy, setPayrollPolicy] = useState<OrgPayrollTimePolicy | PayrollTimePolicyState>(DEFAULT_PAYROLL_POLICY)
  const timeZone = organizationZoneOr()
  // A picked day is a calendar date (midnight on this computer); it is saved as the organisation's midnight of that day.
  const companyDay = (date: Date) => organizationMidnightOfCalendarDate(date, timeZone)

  useEffect(() => {
    if (!organization?.id) return
    void loadHolidays(organization.id)
    loadOrganizationDetails(organization.id)
      .then((details) => {
        const next = details?.payrollTimePolicyState ?? details?.payrollTimePolicy
        if (next) setPayrollPolicy(next)
      })
      .catch(() => {})
  }, [organization?.id, loadHolidays])

  useEffect(() => {
    if (organization?.id) {
      loadOperatives(organization.id)
      loadUsers(organization.id)
      loadBookings(organization.id)
      loadManagerSiteBookings(organization.id)
      loadProjects(organization.id)
      loadSmallWorks(organization.id)
    }
  }, [
    organization?.id,
    loadOperatives,
    loadUsers,
    loadBookings,
    loadManagerSiteBookings,
    loadProjects,
    loadSmallWorks,
  ])

  const allProjects = useMemo(() => {
    const merged = mergeProjectsAndSmallWorks(projects, smallWorks)
    if (!merged.some((p) => p.id === project.id)) merged.push(project)
    return merged
  }, [projects, smallWorks, project])

  const slotsList = useMemo(() => sortedDateSlots(dateSlots), [dateSlots])
  // A picked past day reaches before the launch booking download: nobody on it is free before its bookings are here.
  const bookingsWaiting = useBookingHistoryFrom(organization?.id, slotsList[0] ? companyDay(slotsList[0].date) : null)
  // Rulebook 1.21.0 §21 (`bookableJobs`): this job must be bookable — not inactive and writable by this user
  // (`canWriteBooking`). The job's dates are never checked.
  const jobBookable = useMemo(
    () =>
      bookableWorks({
        projects: [project],
        user,
        operatives,
        managers,
        bookings: [],
        managerBookings: [],
      }).length > 0,
    [project, user, operatives, managers]
  )
  // Rulebook 1.32.0 §25 (decision A): one overtime rate for the custom-hours days, pre-filled with the organisation's;
  // stored per booking only when changed from that day's organisation rate (`overtimeMultiplierCreateFields`).
  const { data: orgDocument } = useOrganizationDocument()
  const [customRate, setCustomRate] = useState<number | null>(null)
  const firstCustomSlot = slotsList.find((slot) => slot.slot === 'CUSTOM') ?? null
  const rateFieldsFor = (slot: (typeof slotsList)[number]) => {
    if (slot.slot !== 'CUSTOM') return {}
    const key = calendarDayKey(slot.date)
    const organizationMultiplier = organizationOvertimeMultiplier(orgDocument ?? {}, key, timeZone)
    return overtimeMultiplierCreateFields({ chosen: customRate ?? organizationMultiplier, organizationMultiplier })
  }

  // What this page saved before a refusal stopped it (rulebook §37, 1.199.0): that booking, with these hours, this break
  // and this rate, stops no second press. Anything else on the day does, so a changed request asks about the person again.
  const [savedHere, setSavedHere] = useState<ReadonlySet<string>>(() => new Set())
  const savedKey = (personId: string, slot: (typeof slotsList)[number]) => {
    const { timeSlot, workStartTime, workEndTime } = slotToFirestore(slot)
    const isBreakRemoved = slot.slot === 'CUSTOM' && slot.isBreakRemoved === true
    return JSON.stringify([personId, calendarDayKey(slot.date), timeSlot, workStartTime, workEndTime, isBreakRemoved, rateFieldsFor(slot)])
  }
  const noteSaved = (person: DraftBookingPerson, slot: (typeof slotsList)[number]) =>
    setSavedHere((held) => new Set(held).add(savedKey(person.personId, slot)))
  const savedDaysHere = new Set(
    draftPeople.flatMap((person) =>
      slotsList.filter((slot) => savedHere.has(savedKey(person.personId, slot))).map((slot) => `${person.personId}|${calendarDayKey(slot.date)}`)
    )
  )
  const savedDaysKey = [...savedDaysHere].sort().join(',')
  const savedPeople = new Set([...savedHere].map((key) => String((JSON.parse(key) as unknown[])[0])))
  // Rulebook 1.60.0 §5 (owner request 17 Nov 2026): with more than one person, anyone already booked on a selected
  // day is named and must be removed; they are booked separately (one person keeps the ✓ / ✕ / Replace rows).
  const multiBlocks = useMemo(
    () =>
      webMultiPersonBookingBlocks({
        people: draftPeople.map((person) => ({
          personKey: person.personId,
          name: person.name,
          id: person.personId,
          email: person.email,
        })),
        dayKeys: slotsList.map((slot) => calendarDayKey(slot.date)),
        bookings,
        managerSiteBookings,
        users,
        operatives,
        timeZone,
        savedHere: savedDaysHere,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `savedDaysKey` is what `savedDaysHere` holds
    [draftPeople, slotsList, bookings, managerSiteBookings, users, operatives, timeZone, savedDaysKey]
  )
  const multiBlocked = multiBlocks.length > 0
  const canConfirm = allDraftPeopleResolved(draftPeople) && slotsList.length > 0 && jobBookable && !multiBlocked && !bookingsWaiting

  const handleSlotChange = (date: Date, patch: Partial<ScheduleDateSlot>) => {
    const key = slotKey(date)
    setDateSlots((prev) => {
      const next = new Map(prev)
      const current = next.get(key)
      if (!current) return prev
      next.set(key, { ...current, ...patch })
      return next
    })
  }

  const handleRemoveDate = (date: Date) => {
    setDateSlots((prev) => {
      const next = new Map(prev)
      next.delete(slotKey(date))
      return next
    })
  }

  const rebuildDraftPerson = (draft: DraftBookingPerson, slots: ScheduleDateSlot[]): DraftBookingPerson => {
    const person: SchedulablePerson = {
      id: draft.personId,
      kind: draft.kind,
      name: draft.name,
      email: draft.email,
      badge: draft.badge,
    }
    const rebuilt = buildDraftPersonDayStates({
      person,
      slots,
      bookings,
      managerSiteBookings,
      operatives,
      users,
      projects: allProjects,
      currentProjectId: project.id,
      holidays,
      payrollPolicy,
      timeZone,
    })
    return savedDaysAreDone(rebuilt, slots.filter((slot) => savedHere.has(savedKey(draft.personId, slot))).map((slot) => slotKey(slot.date)))
  }

  const rebuildDraftPeopleForNewSlots = (slots: ScheduleDateSlot[]) => {
    if (draftPeople.length > 0) {
      setDraftPeople((prev) =>
        prev
          .map((draft) => {
            const rebuilt = rebuildDraftPerson(draft, slots)
            return savedPeople.has(draft.personId) ? rebuilt : carryDayDecisions(draft, rebuilt)
          })
          .filter(draftPersonStillListed)
      )
    }
  }

  // New dates (or times), leave arriving after people were picked (1.16.0) or new working hours re-list the
  // picked people's days; no dates left sends the wizard back to the dates step. So do bookings that change while the
  // form is open (a colleague's, or an earlier day's coming in), except the ones this page is saving itself.
  // The break and the rate count too: with another one, whoever this page has saved already is asked about again.
  const slotsKey = slotsList
    .map((s) => [slotKey(s.date), s.slot, s.workStartTime, s.workEndTime, s.isBreakRemoved === true, JSON.stringify(rateFieldsFor(s))].join(':'))
    .join('|')
  const holidaysKey = holidays.map((h) => `${h.id}:${h.status}`).join('|')
  const [draftsBuiltFor, setDraftsBuiltFor] = useState<{
    slotsKey: string
    holidaysKey: string
    payrollPolicy: typeof payrollPolicy
    bookings: typeof bookings
    managerSiteBookings: typeof managerSiteBookings
  } | null>(null)
  if (
    !draftsBuiltFor ||
    draftsBuiltFor.slotsKey !== slotsKey ||
    draftsBuiltFor.holidaysKey !== holidaysKey ||
    draftsBuiltFor.payrollPolicy !== payrollPolicy
  ) {
    setDraftsBuiltFor({ slotsKey, holidaysKey, payrollPolicy, bookings, managerSiteBookings })
    if (slotsList.length === 0) {
      setDraftPeople([])
      if (step !== 'dates') setStep('dates')
    } else {
      rebuildDraftPeopleForNewSlots(slotsList)
    }
  } else if (!saving && (draftsBuiltFor.bookings !== bookings || draftsBuiltFor.managerSiteBookings !== managerSiteBookings)) {
    setDraftsBuiltFor({ ...draftsBuiltFor, bookings, managerSiteBookings })
    setDraftPeople((prev) => prev.map((draft) => carryDayDecisionsOverNewBookings(draft, rebuildDraftPerson(draft, slotsList))))
  }

  const handleTogglePerson = (person: SchedulablePerson) => {
    setError(null)
    setDraftPeople((prev) => {
      if (prev.some((row) => row.personId === person.id)) {
        return prev.filter((row) => row.personId !== person.id)
      }
      return [
        ...prev,
        buildDraftPersonDayStates({
          person,
          slots: slotsList,
          bookings,
          managerSiteBookings,
          operatives,
          users,
          projects: allProjects,
          currentProjectId: project.id,
          holidays,
          payrollPolicy,
          timeZone,
        }),
      ]
    })
  }

  const handlePersonChange = (updated: DraftBookingPerson) => {
    setDraftPeople((prev) => {
      if (!personHasBookableDays(updated) && !personHasPendingClashes(updated)) {
        return prev.filter((row) => row.personId !== updated.personId)
      }
      return prev.map((row) => (row.personId === updated.personId ? updated : row))
    })
  }

  const [groups] = useState(bookingGroups)

  const confirmBooking = async () => {
    if (!organization?.id || !user || !canConfirm) return
    const timesError = slotsTimesError(slotsList)
    if (timesError) {
      setError(timesError)
      return
    }
    // Rulebook 1.13.0 / 1.53.0 (B4): before saving custom hours that cover the unpaid lunch break with the break on,
    // the lunch warning (`customHoursBreakWarning`) — the same confirm step Book labour shows.
    // One question for the whole request, listing the affected dates (review of #331), read under the screen's
    // working hours when the live document is not loaded yet.
    const bookedSlots = slotsList.filter((slot) => draftPeople.some((person) => dayStateBooks(person.dayStates[slotKey(slot.date)])))
    const breakEntries = bookedSlots
      .filter((slot) => slot.slot === 'CUSTOM')
      .map((slot) => {
        const firestoreSlot = slotToFirestore(slot)
        return {
          date: companyDay(slot.date),
          booking: {
            timeSlot: 'CUSTOM_HOURS',
            workStartTime: firestoreSlot.workStartTime,
            workEndTime: firestoreSlot.workEndTime,
            isBreakRemoved: slot.isBreakRemoved === true,
          },
        }
      })
    if (!confirmCustomHoursBreakForDates(payrollPolicy, breakEntries)) return
    const breakFieldsFor = (slot: (typeof slotsList)[number]) =>
      slot.slot === 'CUSTOM' && slot.isBreakRemoved === true ? { isBreakRemoved: true } : {}

    setSaving(true)
    setError(null)
    // Re-review 1.41 #6: the days already saved, named if a later day stops the save.
    const savedDays: string[] = []
    const dayLabel = (date: Date) =>
      new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone }).format(date)
    const slotsOf = (person: DraftBookingPerson) =>
      slotsList.filter((slot) => dayStateBooks(person.dayStates[slotKey(slot.date)])).sort((a, b) => a.date.getTime() - b.date.getTime())
    const alreadyBooked = (person: DraftBookingPerson, slot: (typeof slotsList)[number]) =>
      isExactDuplicateBooking(bookings, project.id, person.personId, slot, { isBreakRemoved: slot.slot === 'CUSTOM' && slot.isBreakRemoved === true, ...rateFieldsFor(slot), timeZone, users, operatives })
    // Several people booked together stay one group (rulebook §5), as on the phones.
    const bookingGroupId = groups.groupFor(
      project.id,
      draftPeople.map((person) => person.personId),
      draftPeople
        .filter((person) => person.kind === 'operative' && slotsOf(person).some((slot) => !alreadyBooked(person, slot)))
        .map((person) => person.personId)
    )
    let booking: DraftBookingPerson | null = null
    try {
      for (const person of draftPeople) {
        booking = person
        const personSlots = slotsOf(person)
        // Review 1.41 #10: a booking overlapping two selected days is replaced once, on the first day that saves it.
        const alreadyReplaced = new Set<string>()

        for (const slot of personSlots) {
          const firestoreSlot = slotToFirestore(slot)
          // Rulebook 1.41.0 §5: Replace — the overlapping bookings go in the same batch as this create.
          const replaces = replacesNotYetTaken(person.replaceByDay?.[slotKey(slot.date)], alreadyReplaced)
          if (person.kind === 'operative') {
            if (alreadyBooked(person, slot)) continue
            await createBooking({
              operativeId: person.personId,
              projectId: project.id,
              date: companyDay(slot.date),
              timeSlot: firestoreSlot.timeSlot,
              workStartTime: firestoreSlot.workStartTime,
              workEndTime: firestoreSlot.workEndTime,
              ...rateFieldsFor(slot),
              ...breakFieldsFor(slot),
              bookedBy: bookingBookedByText(user),
              status: 'confirmed',
              bookingGroupId,
              organizationId: organization.id,
            }, { replaces })
            groups.saved(person.personId)
            noteSaved(person, slot)
            markReplaced(replaces, alreadyReplaced)
            savedDays.push(`${person.name} — ${dayLabel(companyDay(slot.date))}`)
          } else {
            if (
              isExactDuplicateManagerBooking(
                managerSiteBookings,
                project.id,
                person.personId,
                slot,
                { isBreakRemoved: slot.slot === 'CUSTOM' && slot.isBreakRemoved === true, ...rateFieldsFor(slot), timeZone }
              )
            ) {
              continue
            }
            await saveManagerSiteBooking(organization.id, {
              userId: person.personId,
              date: companyDay(slot.date),
              timeSlot: firestoreSlot.timeSlot,
              locationType: managerLocationType,
              locationId: project.id,
              workStartTime: firestoreSlot.workStartTime,
              workEndTime: firestoreSlot.workEndTime,
              ...rateFieldsFor(slot),
              ...breakFieldsFor(slot),
            }, { replaces })
            noteSaved(person, slot)
            markReplaced(replaces, alreadyReplaced)
            savedDays.push(`${person.name} — ${dayLabel(companyDay(slot.date))}`)
          }
        }
      }
      // Owner decision 25 Nov: back to the week holding the first booked day (several weeks: the earliest).
      router.push(scheduleReturnHref(scheduleBasePath, bookedSlots.map((slot) => calendarDayKey(slot.date)), timeZone))
      // Feedback sounds: one sound for the whole request; every day already booked plays nothing (owner decision 4).
      if (savedDays.length > 0) feedback('bookingSaved')
    } catch (e: unknown) {
      const who = draftPeople.length > 1 && booking ? `${booking.name}: ` : ''
      setError(partialSaveMessage(`${who}${plainErrorMessage(e, 'Failed to create bookings')}`, savedDays))
      // Owner decision 3: partly saved plays the error sound.
      feedback('actionRefused')
    } finally {
      setSaving(false)
    }
  }

  const goToDates = () => {
    setError(null)
    setStep('dates')
  }

  const goToPickPerson = () => {
    setError(null)
    setStep('pick-person')
  }

  const primaryAction = () => {
    setError(null)
    if (step === 'dates') {
      if (slotsList.length === 0) {
        setError('Select at least one date.')
        return
      }
      const timesError = slotsTimesError(slotsList)
      if (timesError) {
        setError(timesError)
        return
      }
      setStep(draftPeople.length > 0 ? 'review' : 'pick-person')
      return
    }
    if (step === 'pick-person') {
      if (draftPeople.length === 0) {
        setError('Select at least one person.')
        return
      }
      if (multiBlocked) return
      if (!allDraftPeopleResolved(draftPeople)) {
        setError('Already booked people need ✓ to double-book that day, or ✕ to remove them.')
        return
      }
      setStep('review')
      return
    }
    void confirmBooking()
  }

  const primaryLabel = () => {
    if (saving) return 'Booking…'
    if (step === 'dates') return draftPeople.length > 0 ? 'Continue to review' : 'Add operative or manager'
    if (bookingsWaiting) return 'Loading bookings…'
    if (step === 'pick-person') return 'Review'
    return 'Confirm booking'
  }

  const primaryEnabled = () => {
    if (saving) return false
    if (step === 'dates') return slotsList.length > 0
    if (step === 'pick-person') return draftPeople.length > 0 && allDraftPeopleResolved(draftPeople) && !multiBlocked && !bookingsWaiting
    if (step === 'review') return canConfirm
    return true
  }

  const showBack =
    step === 'pick-person' || (step === 'review' && draftPeople.length > 0)

  const backAction = () => {
    if (step === 'pick-person') goToDates()
    else if (step === 'review') goToDates()
  }

  return (
    <div className="space-y-5 pb-32">
      <div className="card pad">
        <p className="text-xs font-semibold text-(--blue)">{project.jobNumber}</p>
        <p className="text-lg font-semibold text-(--ink)">{project.siteName}</p>
        <p className="mt-1 text-sm text-(--ink2)">{scheduleBookingClientLine(project)}</p>
        <p className="text-xs text-(--ink3)">{scheduleWorkKindLabel(project)}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(['dates', 'pick-person', 'review'] as WizardStep[]).map((wizardStep) => {
          const active = step === wizardStep
          const reached =
            wizardStep === 'dates' ||
            (wizardStep === 'pick-person' && slotsList.length > 0) ||
            (wizardStep === 'review' && draftPeople.length > 0)
          // Owner (3 Nov): a reached step is a button — Dates goes back to change the dates; the people already
          // chosen stay (their ✓ / ✕ kept where still valid, `carryDayDecisions`).
          const enabled =
            !saving &&
            !active &&
            (wizardStep === 'dates' ||
              (wizardStep === 'pick-person' && slotsList.length > 0) ||
              (wizardStep === 'review' && draftPeople.length > 0 && allDraftPeopleResolved(draftPeople)))
          const go = () => {
            setError(null)
            setStep(wizardStep)
          }
          return (
            <button
              type="button"
              key={wizardStep}
              onClick={go}
              disabled={!enabled}
              aria-current={active ? 'step' : undefined}
              title={wizardStep === 'dates' && !active ? 'Change the dates' : undefined}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                active
                  ? 'bg-blue-600 text-white'
                  : reached
                    ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                    : 'bg-slate-100 text-slate-400'
              } disabled:cursor-default`}
            >
              {STEP_LABELS[wizardStep]}
            </button>
          )
        })}
      </div>

      {step === 'dates' && (
        <ScheduleDatesStep
          month={month}
          onMonthChange={setMonth}
          quickDays={quickDays}
          onQuickDaysChange={setQuickDays}
          dateSlots={dateSlots}
          onDateSlotsChange={setDateSlots}
          onSlotChange={handleSlotChange}
          onRemoveDate={handleRemoveDate}
          otMultiplierOverride={customRate}
        />
      )}
      {step === 'dates' && firstCustomSlot ? (
        <div className="card p-4">
          <CreateOvertimeRateField dayKey={calendarDayKey(firstCustomSlot.date)} value={customRate} onChange={setCustomRate} />
        </div>
      ) : null}

      {step === 'pick-person' && (
        <SchedulePersonPickerStep
          operatives={operatives}
          users={users}
          draftPeople={draftPeople}
          slots={slotsList}
          onTogglePerson={handleTogglePerson}
          onPersonChange={handlePersonChange}
        />
      )}

      {step === 'review' && (
        <ScheduleBookingReviewStep
          people={draftPeople}
          slots={slotsList}
          expandedPersonId={expandedReviewPersonId}
          onToggleExpand={(personId) =>
            setExpandedReviewPersonId((prev) => (prev === personId ? null : personId))
          }
          onRemovePerson={(personId) =>
            setDraftPeople((prev) => prev.filter((p) => p.personId !== personId))
          }
          onAddAnother={goToPickPerson}
          onChangeDates={goToDates}
          otMultiplierOverride={customRate}
        />
      )}

      {step === 'pick-person' || step === 'review' ? (
        <MultiPersonBookingBlocks
          blocks={multiBlocks}
          daysText={(keys) => multiPersonBlockDaysText(keys, timeZone, (key) => dateFromDayKeyInZone(key, timeZone))}
          onRemove={(personId) => setDraftPeople((prev) => prev.filter((p) => p.personId !== personId))}
        />
      ) : null}
      {error && <ErrorBanner message={error} />}
      {!jobBookable ? (
        <ErrorBanner message="This job can't be booked: it is inactive, or you don't manage it." />
      ) : null}

      <div className="fixed bottom-0 left-0 right-0 border-t border-(--line) bg-(--card)/95 p-4 backdrop-blur-sm lg:left-[244px]">
        <div className="mx-auto flex max-w-3xl gap-2">
          {showBack && (
            <button
              type="button"
              onClick={backAction}
              disabled={saving}
              className="btn ghost disabled:opacity-60!"
            >
              Back
            </button>
          )}
          <button
            type="button"
            disabled={!primaryEnabled()}
            onClick={primaryAction}
            className={`btn primary flex-1 disabled:cursor-not-allowed disabled:opacity-60! ${
              step === 'review' && canConfirm ? '' : ''
            }`}
          >
            {primaryLabel()}
          </button>
        </div>
        {step === 'pick-person' || step === 'review' ? (
          <p className="mx-auto mt-2 max-w-3xl text-center text-xs text-(--ink3)">
            {draftPeople.length} person{draftPeople.length !== 1 ? 's' : ''} · {slotsList.length} date
            {slotsList.length !== 1 ? 's' : ''}
            {allDraftPeopleResolved(draftPeople) || draftPeople.length === 0
              ? null
              : step === 'review'
                ? ` · Resolve clashes with ✓ or ✕ under “${STEP_LABELS['pick-person']}”`
                : ' · Resolve clashes with ✓ or ✕'}
          </p>
        ) : null}
      </div>
    </div>
  )
}
