'use client'

import { holidayCancellationRequested } from '@/lib/canonical'
import { useEffect, useMemo, useState } from 'react'
import { format, isSameDay, startOfDay } from 'date-fns'
import { useAuthStore } from '@/lib/stores/authStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { useLeaveDecision } from '@/lib/annualLeave/useLeaveDecision'
import { bookingMatchesPerson, type AnnualLeavePerson } from '@/lib/annualLeave/annualLeavePerson'
import {
  getBookingForDay,
  getDayKindForBookings,
  isDayLocked,
  type AnnualLeaveDayKind,
} from '@/lib/annualLeave/dayStatus'
import { formatLeaveDate, formatLeaveDayKey, formatLeaveRange, leaveBookingYears } from '@/lib/annualLeave/formatLeaveDays'
import { holidayBookingDayKeys } from '@/lib/annualLeave/holidayDayKeys'
import { calendarDateOfKey, calendarDayKey, organizationTodayCalendarDate } from '@/lib/orgTime/organizationWeek'
import { leaveDayBlockedReason } from '@/lib/annualLeave/leaveRequestDecision'
import { canDecideHoliday, leaveSaveStatus } from '@/lib/annualLeave/holidayApprovalUtils'
import {
  holidayDecisionActorName,
  notifyHolidayRequestDecisionToUser,
  notifyLeaveChangedForPerson,
} from '@/lib/annualLeave/notifyHolidayRequestDecision'
import { leaveBalanceShowsEmploymentType, userLeaveBalance, userLeaveBankHolidayRange, userLeaveReportYearMonths } from '@/lib/annualLeave/leaveBalance'
import { leaveSettingsRead, useLeaveEmployment } from '@/lib/annualLeave/useLeaveEmployment'
import { addAnnualLeaveAdjustment, useAnnualLeaveAdjustments, type AnnualLeaveAdjustmentSave } from '@/lib/annualLeave/leaveAdjustments'
import { LEAVE_NOTE_HINT, annualLeaveBalanceNotes, canAdjustAnnualLeave, canViewAnnualLeaveAdjustments, normalizeDocumentId } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { DEFAULT_ANNUAL_LEAVE, loadOrganizationDetails, type OrgAnnualLeaveDefaults } from '@/lib/settings/organizationSettings'
import { useLiveOrganizationDetails } from '@/lib/settings/useLiveOrganizationDetails'
import { LeaveSummary } from './PersonalLeave'
import { LeaveAdjustmentForm, LeaveAdjustmentsList } from './LeaveAdjustments'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import type { HolidayBooking, HolidayTimeSlot } from '@/types'
import { AnnualLeaveLegend, LeaveDayCalendar } from './LeaveDayCalendar'
import { useOrgBankHolidays } from './useOrgBankHolidays'
import { AnnualLeaveReportButton } from './AnnualLeaveReport'
import { annualLeaveReportLeaveState } from '@/lib/annualLeave/annualLeaveReport'
import { feedback } from '@/lib/feedbackSounds/feedback'
import { afterPrimaryWrite } from '@/lib/client/afterPrimaryWrite'

function dayFromKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

function fmtDate(d: Date) {
  return formatLeaveDate(d)
}

function monthOfNextBooking(person: AnnualLeavePerson, bookings: HolidayBooking[]): Date {
  // Company days throughout (`holidayBookingDayKeys`), whatever zone the computer is in.
  const today = organizationTodayCalendarDate()
  const next = bookings
    .filter((booking) => bookingMatchesPerson(booking, person) && booking.status !== 'rejected')
    .map((booking) => holidayBookingDayKeys(booking).startDayKey)
    .filter((key) => key >= calendarDayKey(today))
    .sort()[0]
  return next ? calendarDateOfKey(next) : today
}

function DeleteAnnualLeaveButton({
  onClick,
  disabled,
  label = 'Delete annual leave',
}: {
  onClick: () => void
  disabled?: boolean
  label?: string
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 py-3.5 text-sm font-bold text-red-700 hover:bg-red-100 disabled:opacity-60"
    >
      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
      {label}
    </button>
  )
}

function DurationButtons({
  value,
  onChange,
}: {
  value: HolidayTimeSlot
  onChange: (v: HolidayTimeSlot) => void
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {(['FULL DAY', 'AM', 'PM'] as HolidayTimeSlot[]).map((slot) => (
        <button
          key={slot}
          type="button"
          onClick={() => onChange(slot)}
          className={`rounded-xl border py-2.5 text-sm font-semibold transition-all ${
            value === slot
              ? 'border-blue-500 bg-blue-50 text-blue-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          {slot === 'FULL DAY' ? 'Full day' : slot}
        </button>
      ))}
    </div>
  )
}

export function OperativeAnnualLeaveCalendar({
  person,
  bookings,
  onBack,
}: {
  person: AnnualLeavePerson
  bookings: HolidayBooking[]
  onBack: () => void
}) {
  const { organization, user } = useAuthStore()
  const users = useOrgUserStore((state) => state.users)
  const operatives = useOperativeStore((state) => state.operatives)
  const { saveBooking, deleteBooking, decideBooking, createRequests } = useHolidayStore()

  const [month, setMonth] = useState(() => monthOfNextBooking(person, bookings))
  const bankYear = month.getFullYear()
  const personBookings = useMemo(
    () => bookings.filter((booking) => bookingMatchesPerson(booking, person)),
    [bookings, person]
  )
  // The month shown and every year this person's leave touches (a card's day count leaves its bank holidays out).
  const bankYears = useMemo(() => [...new Set([bankYear, ...leaveBookingYears(personBookings)])], [bankYear, personBookings])
  const bank = useOrgBankHolidays(new Date(bankYear, 0, 1), new Date(bankYear, 11, 31), { years: bankYears })
  // Rulebook 1.53.0 (B7): the region's bank holidays — a bank holiday inside a multi-day record is not a leave day.
  const bankDayKeys = bank.holidays.map((holiday) => holiday.date)
  const [holidayNote, setHolidayNote] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<HolidayBooking | null>(null)
  const [selectedDay, setSelectedDay] = useState<Date | null>(null)
  const [bookSlot, setBookSlot] = useState<HolidayTimeSlot>('FULL DAY')
  const [changeSlot, setChangeSlot] = useState<HolidayTimeSlot>('FULL DAY')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const { decisionError, decide, clearDecisionError } = useLeaveDecision()

  // Rulebook 1.40.0: this person's balance (PAYE days only), their adjustments, and who may adjust them.
  const timeZone = useOrganizationTimeZone()
  // The report waits for the person's leave records (never "0 days" while loading or after a failed load).
  const holidayLoading = useHolidayStore((state) => state.loading)
  const holidayError = useHolidayStore((state) => state.error)
  const holidayLoadedOrgId = useHolidayStore((state) => state.loadedOrgId)
  const reportLeaveState = annualLeaveReportLeaveState({
    organizationId: organization?.id,
    loading: holidayLoading,
    error: holidayError,
    loadedOrgId: holidayLoadedOrgId,
  })
  const subject = useMemo(() => (person.userId ? users.find((row) => row.id === person.userId) ?? null : null), [person.userId, users])
  const [readLeaveDefaults, setReadLeaveDefaults] = useState<OrgAnnualLeaveDefaults>(DEFAULT_ANNUAL_LEAVE)
  // The live settings, so a leave year or allowance changed elsewhere counts here at once.
  const liveLeaveDefaults = useLiveOrganizationDetails(organization?.id)?.annualLeaveDefaults
  const orgLeaveDefaults = liveLeaveDefaults ?? readLeaveDefaults
  // Rulebook 1.53.0 (B13): no balance until this organisation's leave-year settings are read (or the read failed) —
  // never a figure on the default leave year first.
  const [leaveDefaultsOrgId, setLeaveDefaultsOrgId] = useState<string | null>(null)
  useEffect(() => {
    if (!organization?.id) return
    const orgId = organization.id
    loadOrganizationDetails(orgId)
      .then((details) => {
        if (details?.annualLeaveDefaults) setReadLeaveDefaults(details.annualLeaveDefaults)
      })
      .catch(() => undefined)
      .finally(() => setLeaveDefaultsOrgId(orgId))
  }, [organization?.id])
  const leaveDefaultsLoaded = Boolean(organization?.id) && (Boolean(liveLeaveDefaults) || leaveDefaultsOrgId === organization?.id)
  // Every id this person's leave may be filed under — the same set `bookingMatchesPerson` matched `personBookings` on.
  const reportPersonIds = useMemo(
    () => Array.from(new Set([...(person.leaveIds ?? []), normalizeDocumentId(person.userId), normalizeDocumentId(person.operativeId)].filter(Boolean))),
    [person.leaveIds, person.userId, person.operativeId]
  )
  const viewerMayAdjust = Boolean(user && subject && canAdjustAnnualLeave(rulebookPerson(user, users), rulebookPerson(subject, users), rulebookRoster(users)))
  const viewerMaySeeAdjustments = Boolean(
    user && subject && canViewAnnualLeaveAdjustments(rulebookPerson(user, users), rulebookPerson(subject, users), rulebookRoster(users))
  )
  const adjustmentsRead = useAnnualLeaveAdjustments(organization?.id, viewerMaySeeAdjustments ? subject?.id : null)
  const adjustments = adjustmentsRead.adjustments
  // Rulebook 1.40.0 (review r306 #2): the employment type from the person's pay record.
  const leaveEmployment = useLeaveEmployment(organization?.id, subject)
  const balanceRange = userLeaveBankHolidayRange({ user: subject, employment: leaveEmployment.employment, orgDefaults: orgLeaveDefaults, timeZone })
  const balanceBank = useOrgBankHolidays(dayFromKey(balanceRange.startDayKey), dayFromKey(balanceRange.endDayKey), {
    years: balanceRange.years,
  })
  // Rulebook 1.54.0 §9: the report counts the leave year this balance counts (`annualLeaveReportYearMonths`).
  const reportYearMonths = userLeaveReportYearMonths({ user: subject, employment: leaveEmployment.employment, orgDefaults: orgLeaveDefaults, timeZone })
  const balance = subject
    ? userLeaveBalance({
        user: subject,
        employment: leaveEmployment.employment,
        bookings: personBookings,
        orgDefaults: orgLeaveDefaults,
        bankHolidayDayKeys: balanceBank.holidays.map((holiday) => holiday.date),
        timeZone,
        adjustments,
      })
    : null
  // The same leave year the figures above count, as on the person's own page; the year shown when there are none.
  const leaveSentence = balance
    ? balanceBank.sentenceFor(dayFromKey(balance.startDayKey), dayFromKey(balance.endDayKey))
    : bank.sentenceFor(new Date(bankYear, 0, 1), new Date(bankYear, 11, 31), String(bankYear))

  // `canDecideLeave`: approve, decline, change and remove only for someone who may decide this person's leave
  // (never your own; admins decide any; otherwise `leaveApproverIds`).
  const canDecide = useMemo(
    () =>
      canDecideHoliday(
        user,
        { userId: person.userId ?? undefined, operativeId: person.operativeId ?? undefined } as HolidayBooking,
        users,
        operatives
      ),
    [user, person.userId, person.operativeId, users, operatives]
  )

  const futureBookings = useMemo(
    () =>
      personBookings
        .filter(
          (booking) =>
            booking.status !== 'rejected' && holidayBookingDayKeys(booking).endDayKey >= calendarDayKey(organizationTodayCalendarDate())
        )
        .sort((a, b) => a.startDate.getTime() - b.startDate.getTime()),
    [personBookings]
  )

  const selectedKind: AnnualLeaveDayKind | null = selectedDay
    ? getDayKindForBookings(selectedDay, personBookings, bankDayKeys)
    : null

  const pendingBooking =
    selectedDay && (selectedKind === 'pendingFull' || selectedKind === 'pendingHalf')
      ? getBookingForDay(selectedDay, personBookings, 'pending', bankDayKeys)
      : null

  const approvedBooking =
    selectedDay && (selectedKind === 'approvedFull' || selectedKind === 'approvedHalf')
      ? getBookingForDay(selectedDay, personBookings, 'approved', bankDayKeys)
      : null

  const handleDayClick = (day: Date) => {
    // Words about the day before are not about this one.
    clearDecisionError()
    const sod = startOfDay(day)
    if (selectedDay && isSameDay(selectedDay, sod)) {
      setSelectedDay(null)
      return
    }
    setSelectedDay(sod)
    const kind = getDayKindForBookings(sod, personBookings, bankDayKeys)
    if (kind === 'approvedFull' || kind === 'approvedHalf') {
      const b = getBookingForDay(sod, personBookings, 'approved', bankDayKeys)
      if (b) setChangeSlot(b.timeSlot)
    } else {
      setBookSlot('FULL DAY')
    }
  }

  const bookLeave = async () => {
    if (!organization?.id || !user || !selectedDay) return
    const blocked = leaveDayBlockedReason(selectedDay, Boolean(bank.nameOn(selectedDay)))
    if (blocked) {
      setMessage(blocked)
      return
    }
    // Approved only when the viewer may decide this person's leave, or self-books their own (`leaveSaveStatus`).
    const status = leaveSaveStatus(user, { userId: person.userId, operativeId: person.operativeId }, users, operatives)
    setSaving(true)
    let stored = false
    try {
      const day = format(selectedDay, 'yyyy-MM-dd')
      const saved = await createRequests(organization.id, [
        {
          userId: person.userId,
          operativeId: person.operativeId,
          startDayKey: day,
          endDayKey: day,
          status,
          timeSlot: bookSlot,
          approvedByUserId: status === 'approved' ? user.id : null,
        },
      ], timeZone)
      stored = true
      // Owner decision 5: approved leave booked here is leaveBooked; a pending request is leaveRequested. Played once
      // the leave is saved, before the notice, so a failed notice never turns it into the error sound.
      feedback(status === 'approved' ? 'leaveBooked' : 'leaveRequested')
      // Rulebook §13 (web from 1.40.0): the person hears that leave was booked for them (`holidayDecisionRecipients`).
      if (status === 'approved') {
        for (const booking of saved ?? []) {
          afterPrimaryWrite('notifyLeaveChangedForPerson', notifyLeaveChangedForPerson({
            organizationId: organization.id,
            booking,
            kind: 'booked',
            actor: user,
            actorUserId: user.id,
            users,
            operatives,
          }))
        }
      }
      setMessage(`Annual leave booked for ${person.displayName}.`)
      setSelectedDay(null)
      setTimeout(() => setMessage(null), 3000)
    } catch (error) {
      // Owner decision 8: the refusal sound, then the error goes where it went before. Once the leave is saved a
      // failed notice plays nothing more (one sound per action).
      if (!stored) feedback('actionRefused')
      throw error
    } finally {
      setSaving(false)
    }
  }

  const confirmChange = async () => {
    if (!organization?.id || !approvedBooking) return
    if (
      !window.confirm(
        `Change annual leave booking for ${person.displayName} on ${formatLeaveDayKey(holidayBookingDayKeys(approvedBooking).startDayKey)} to ${changeSlot}?`
      )
    ) {
      return
    }
    setSaving(true)
    try {
      const changed = { ...approvedBooking, timeSlot: changeSlot, updatedAt: new Date() }
      await saveBooking(organization.id, changed, approvedBooking)
      // §13: the person hears that their leave was changed, as when it is booked for them.
      afterPrimaryWrite('notifyLeaveChangedForPerson', notifyLeaveChangedForPerson({
        organizationId: organization.id,
        booking: changed,
        kind: 'changed',
        actor: user,
        actorUserId: user?.id ?? null,
        users,
        operatives,
      }))
      setMessage('Annual leave booking updated.')
      setSelectedDay(null)
      setTimeout(() => setMessage(null), 3000)
      feedback('leaveEdited')
    } catch (error) {
      // Owner decision 8: the refusal sound, then the error goes where it went before.
      feedback('actionRefused')
      throw error
    } finally {
      setSaving(false)
    }
  }

  const approveRequest = async () => {
    if (!organization?.id || !user || !pendingBooking) return
    setSaving(true)
    let saved = false
    try {
      await decideBooking(organization.id, pendingBooking, { status: 'approved', approverUid: user.id })
      saved = true
      feedback('leaveApproved')
      afterPrimaryWrite('notifyHolidayRequestDecisionToUser', notifyHolidayRequestDecisionToUser({
        organizationId: organization.id,
        booking: pendingBooking,
        approved: true,
        decidedByName: holidayDecisionActorName(user),
        decidedByUserId: user?.id ?? null,
        users,
        operatives,
      }))
      setMessage('Request approved.')
      setSelectedDay(null)
      setTimeout(() => setMessage(null), 3000)
    } catch (error) {
      // Owner decision 8: the refusal sound, then the error goes where it went before. Once the leave is saved a
      // failed notice plays nothing more (one sound per action).
      if (!saved) feedback('actionRefused')
      throw error
    } finally {
      setSaving(false)
    }
  }

  /** The question stays open until the leave is removed, and says so itself when it was not. */
  const askRemove = (booking: HolidayBooking) => {
    clearDecisionError()
    setPendingDelete(booking)
  }

  const deleteAnnualLeave = async (booking: HolidayBooking) => {
    if (!organization?.id) return
    setSaving(true)
    let saved = false
    try {
      await deleteBooking(organization.id, booking.id)
      saved = true
      feedback('leaveRemoved')
      // Rulebook §13 (web from 1.40.0): the person hears that their leave was removed (`holiday_cancelled_by_manager`).
      if (user) {
        afterPrimaryWrite('notifyLeaveChangedForPerson', notifyLeaveChangedForPerson({
          organizationId: organization.id,
          booking,
          kind: 'removed',
          actor: user,
          actorUserId: user.id,
          users,
          operatives,
        }))
      }
      setPendingDelete(null)
      setMessage('Annual leave removed.')
      if (approvedBooking?.id === booking.id) setSelectedDay(null)
      setTimeout(() => setMessage(null), 3000)
    } catch (error) {
      // Owner decision 8: the refusal sound, then the error goes where it went before. Once the leave is saved a
      // failed notice plays nothing more (one sound per action).
      if (!saved) feedback('actionRefused')
      throw error
    } finally {
      setSaving(false)
    }
  }

  const declineRequest = async () => {
    if (!organization?.id || !user || !pendingBooking) return
    const note = window.prompt(
      `Decline this annual leave request for ${person.displayName}? Add a note for them (optional).\n${LEAVE_NOTE_HINT}`,
      ''
    )
    if (note === null) return
    setSaving(true)
    let saved = false
    try {
      await decideBooking(organization.id, pendingBooking, { status: 'rejected', approverUid: user.id, decisionNote: note })
      saved = true
      feedback('leaveDeclined')
      afterPrimaryWrite('notifyHolidayRequestDecisionToUser', notifyHolidayRequestDecisionToUser({
        organizationId: organization.id,
        booking: pendingBooking,
        approved: false,
        decidedByName: holidayDecisionActorName(user),
        decidedByUserId: user?.id ?? null,
        reason: note,
        users,
        operatives,
      }))
      setMessage('Request declined.')
      setSelectedDay(null)
      setTimeout(() => setMessage(null), 3000)
    } catch (error) {
      // Owner decision 8: the refusal sound, then the error goes where it went before. Once the leave is saved a
      // failed notice plays nothing more (one sound per action).
      if (!saved) feedback('actionRefused')
      throw error
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-sm font-semibold text-blue-600 hover:text-blue-700"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
        Back to team list
      </button>

      <div className="card pad">
        <p className="text-lg font-bold text-slate-900">{person.displayName}</p>
        <p className="text-sm text-slate-500">{person.subtitle}</p>
        {person.tradeLabel && (
          <span className="mt-2 inline-block rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
            {person.tradeLabel}
          </span>
        )}
      </div>

      {/* Annual leave report (rulebook §9 `leaveReportRows`): for a person with an account, whoever may see their leave
          history (`canViewAnnualLeaveAdjustments`: admins and their line managers); a catalogue row with no account is
          only on an admin's Team list (`annualLeaveTeamPeople`). */}
      {(subject ? viewerMaySeeAdjustments : !person.userId) ? (
        <AnnualLeaveReportButton
          personName={person.displayName}
          personSubtitle={person.subtitle}
          bookings={personBookings}
          personIds={reportPersonIds}
          startMonth={reportYearMonths.startMonth}
          leaveState={reportLeaveState}
          employmentStartDayKey={subject?.employmentStartDate ?? null}
          ready={leaveDefaultsLoaded && (!subject || leaveEmployment.ready)}
        />
      ) : null}

      {balance ? (
        <>
          <LeaveSummary
            hasAllowance={balance.hasAllowance}
            allowance={balance.allowance}
            remaining={balance.remaining}
            taken={balance.shownTaken}
            pending={balance.shownPending}
            carriedForward={balance.carriedForward}
            adjustmentDays={balance.adjustmentDays}
            notes={annualLeaveBalanceNotes(balance, { showsEmploymentType: leaveBalanceShowsEmploymentType(user, subject, users) })}
            leaveYearStart={leaveSettingsRead(subject) ? dayFromKey(balance.startDayKey) : null}
            leaveYearEnd={leaveSettingsRead(subject) ? dayFromKey(balance.endDayKey) : null}
            loading={
              !leaveDefaultsLoaded || !balanceBank.loaded || !leaveEmployment.ready || (viewerMaySeeAdjustments && !adjustmentsRead.loaded && !adjustmentsRead.error)
            }
            error={leaveEmployment.error ?? (viewerMaySeeAdjustments ? adjustmentsRead.error : null)}
          />
          {viewerMayAdjust && balance.hasAllowance && subject && leaveSettingsRead(subject) && organization?.id && user ? (
            <LeaveAdjustmentForm
              // Another person or leave year is another form: a late answer never shows in it.
              key={`${subject.id}|${balance.yearKey}`}
              personName={person.displayName}
              remaining={balance.remaining}
              onSave={async (days, reason, onLater) => {
                const told = (save: AnnualLeaveAdjustmentSave) => {
                  // A kept answer added nothing now: the form says that in its own words.
                  if (save.outcome === 'saved' && !save.kept) {
                    setMessage(`Annual leave adjusted for ${person.displayName}.`)
                    setTimeout(() => setMessage(null), 3000)
                  }
                  return save
                }
                return told(await addAnnualLeaveAdjustment({
                  organizationId: organization.id,
                  subject,
                  actor: user,
                  users,
                  days,
                  reason,
                  yearKey: balance.yearKey,
                  onLater: (save) => {
                    const shown = onLater(save)
                    if (shown) told(save)
                    return shown
                  },
                }))
              }}
            />
          ) : null}
          {viewerMaySeeAdjustments && leaveSettingsRead(subject) ? (
            <LeaveAdjustmentsList adjustments={adjustments} yearKey={balance.yearKey} showAuthor hasAllowance={balance.hasAllowance} roster={users} />
          ) : null}
        </>
      ) : null}

      <AnnualLeaveLegend />
      <p className="text-xs leading-relaxed text-slate-500">{leaveSentence}</p>
      {holidayNote ? <p className="rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-900">{holidayNote}</p> : null}

      <div className="card pad">
        <LeaveDayCalendar
          month={month}
          onMonthChange={setMonth}
          getDayKind={(day) => getDayKindForBookings(day, personBookings, bankDayKeys)}
          bankHolidayName={bank.nameOn}
          onBankHoliday={(name) =>
            setHolidayNote(
              `${name} is a bank holiday. It cannot be booked as annual leave, and it does not come out of ${person.displayName}'s allowance.`
            )
          }
          selectedDay={selectedDay}
          onDayClick={handleDayClick}
          disableLocked={false}
        />
      </div>

      {selectedDay && selectedKind === 'none' && (
        <div className="card pad">
          <p className="text-sm font-bold text-slate-900">
            Book annual leave for {person.displayName}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">{fmtDate(selectedDay)}</p>
          <div className="mt-3">
            <DurationButtons value={bookSlot} onChange={setBookSlot} />
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => decide(bookLeave())}
            className="mt-4 flex w-full items-center justify-center rounded-2xl bg-blue-600 py-3.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? 'Booking…' : 'Confirm annual leave booking'}
          </button>
        </div>
      )}

      {selectedDay && approvedBooking && (
        <div className="card pad">
          <p className="text-sm font-bold text-slate-900">Change approved booking</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {fmtDate(selectedDay)} · currently {approvedBooking.timeSlot}
          </p>
          <div className="mt-3">
            <DurationButtons value={changeSlot} onChange={setChangeSlot} />
          </div>
          {canDecide ? (
            <>
              <button
                type="button"
                disabled={saving || changeSlot === approvedBooking.timeSlot}
                onClick={() => decide(confirmChange())}
                className="mt-4 flex w-full items-center justify-center rounded-2xl bg-blue-600 py-3.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Confirm annual leave booking change'}
              </button>
              <div className="mt-3">
                <DeleteAnnualLeaveButton disabled={saving} onClick={() => askRemove(approvedBooking)} />
              </div>
            </>
          ) : (
            <p className="mt-3 text-xs text-slate-500">Only this person&apos;s line manager or an admin can change this leave.</p>
          )}
        </div>
      )}

      {selectedDay && pendingBooking && (
        <div className="rounded-2xl border border-red-200 bg-red-50/40 p-4 shadow-xs">
          <p className="text-sm font-bold text-slate-900">Pending request</p>
          <p className="mt-0.5 text-xs text-slate-600">
            {fmtDate(selectedDay)} · {pendingBooking.timeSlot}
          </p>
          {canDecide ? (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => decide(approveRequest())}
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              Approve
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => decide(declineRequest())}
              className="flex items-center justify-center gap-2 rounded-xl bg-red-600 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
              Decline
            </button>
          </div>
          ) : (
            <p className="mt-3 text-xs text-slate-600">Waiting for this person&apos;s line manager or an admin to decide.</p>
          )}
        </div>
      )}

      {selectedDay && selectedKind && isDayLocked(selectedKind) && !approvedBooking && !pendingBooking && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          This day is fully booked ({selectedKind === 'approvedFull' ? 'approved' : 'pending'}).
        </div>
      )}

      {decisionError && !pendingDelete ? (
        <p role="alert" className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-950">{decisionError}</p>
      ) : null}

      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
          Future annual leave · {futureBookings.length}
        </p>
        {futureBookings.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">
            No future annual leave booked.
          </p>
        ) : (
          futureBookings.map((booking) => (
            <div key={booking.id} className="card pad">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{formatLeaveRange(booking, bank.loaded ? bankDayKeys : null)}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{booking.timeSlot}</p>
                  <p className={`mt-0.5 text-xs font-semibold ${booking.status === 'pending' || holidayCancellationRequested(booking) ? 'text-amber-700' : 'text-emerald-600'}`}>
                    {holidayCancellationRequested(booking)
                      ? 'Cancellation pending'
                      : booking.status === 'pending'
                        ? 'Awaiting approval'
                        : 'Approved'}
                  </p>
                </div>
                {canDecide ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => askRemove(booking)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-60"
                  aria-label="Delete annual leave"
                  title="Delete annual leave"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
                ) : null}
              </div>
              {canDecide ? (
                <div className="mt-3">
                  <DeleteAnnualLeaveButton disabled={saving} onClick={() => askRemove(booking)} />
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>

      {message && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          {message}
        </div>
      )}

      {pendingDelete ? (
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/40 p-4 sm:place-items-center">
          <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl">
            <p className="text-base font-bold text-slate-900">Remove annual leave?</p>
            <p className="mt-1 text-sm text-slate-600">
              {person.displayName} · {formatLeaveRange(pendingDelete, bank.loaded ? bankDayKeys : null)}
            </p>
            {decisionError ? (
              <p role="alert" className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-950">{decisionError}</p>
            ) : null}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="rounded-xl border border-slate-200 py-2.5 text-sm font-semibold"
                onClick={() => {
                  clearDecisionError()
                  setPendingDelete(null)
                }}
              >
                Keep it
              </button>
              <button
                type="button"
                disabled={saving}
                className="rounded-xl bg-(--red) py-2.5 text-sm font-bold text-white disabled:opacity-60"
                onClick={() => decide(deleteAnnualLeave(pendingDelete))}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
