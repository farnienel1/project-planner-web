'use client'

import { useMemo, useState } from 'react'
import { format, isSameDay, startOfDay } from 'date-fns'
import type { HolidayRequestCreate } from '@/lib/stores/holidayStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { annualLeaveBalanceNotes, holidayCancellationRequested, holidayRequestRanges, leaveDecisionNoteText, OWN_LEAVE_REMOVE_COPY, ownLeaveRemoveOutcomeText, ownLeaveRowAction, leavePicksSummary, type AnnualLeaveBalanceNotes } from '@/lib/canonical'
import { useLeaveEmployment } from '@/lib/annualLeave/useLeaveEmployment'
import { leaveNoticeRequesterName, notifyHolidayRequestSubmitted } from '@/lib/annualLeave/notifyHolidayRequestSubmitted'
import { userCanSelfBookAnnualLeave, userLeaveSubmitLabel } from '@/lib/annualLeave/holidayApprovalUtils'
import { getBookingForDay, getDayKindForBookings } from '@/lib/annualLeave/dayStatus'
import { userLeaveBalance, userLeaveBankHolidayRange, userLeaveRequestCheck } from '@/lib/annualLeave/leaveBalance'
import { DEFAULT_ANNUAL_LEAVE, type OrgAnnualLeaveDefaults } from '@/lib/settings/organizationSettings'
import {
  bookingDayCount,
  daysLabel,
  formatLeaveDate,
  formatLeaveRange,
} from '@/lib/annualLeave/formatLeaveDays'
import { useOrgBankHolidays } from '@/components/annual-leave/useOrgBankHolidays'
import type { HolidayBooking, HolidayTimeSlot, User } from '@/types'
import { AnnualLeaveLegend, LeaveDayCalendar } from './LeaveDayCalendar'
import { LeaveAdjustmentsList } from './LeaveAdjustments'
import { useAnnualLeaveAdjustments } from '@/lib/annualLeave/leaveAdjustments'
import { afterPrimaryWrite } from '@/lib/client/afterPrimaryWrite'

type DayPick = { day: Date; slot: HolidayTimeSlot }

export function LeaveSummary({
  hasAllowance,
  allowance,
  remaining,
  taken,
  pending,
  carriedForward,
  adjustmentDays = 0,
  notes = null,
  leaveYearStart,
  leaveYearEnd,
  loading = false,
  error = null,
}: {
  /** Rulebook 1.40.0: a read the figures need was refused — shown instead of the figures, never a zero. */
  error?: string | null
  /** True until the bank holidays have loaded: the figures are not shown yet (they could still count one as leave). */
  loading?: boolean
  hasAllowance: boolean
  /** This leave year's allowance before carry-over and adjustments (`allowanceBeforeAdjustments` − `carriedForward`). */
  allowance: number
  remaining: number | null
  taken: number
  pending: number
  carriedForward?: number
  /** Rulebook 1.40.0: this year's manual adjustments (`annualLeaveBalance.adjustmentDays`). */
  adjustmentDays?: number
  /**
   * Rulebook 1.40.0: the notes under the figures (`annualLeaveBalanceNotes`): they name the employment type only when
   * the viewer may see the person's pay (`canViewPersonPay`).
   */
  notes?: AnnualLeaveBalanceNotes | null
  leaveYearStart: Date
  leaveYearEnd: Date
}) {
  const totalAllowance = allowance + (carriedForward ?? 0) + adjustmentDays
  const used = Math.max(0, taken + pending)
  const ratio = hasAllowance && totalAllowance > 0 ? Math.min(1, used / totalAllowance) : taken > 0 ? 1 : 0
  const circumference = 2 * Math.PI * 28
  const over = hasAllowance && remaining != null && remaining < 0

  if (error) {
    return (
      <div role="alert" className="rounded-2xl border border-(--red) bg-(--card) p-4 text-sm text-(--red) shadow-xs">
        {error}
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-(--card) p-4 shadow-xs">
      <p className="text-sm font-semibold text-slate-700">
        {format(leaveYearStart, 'MMM yyyy')} – {format(leaveYearEnd, 'MMM yyyy')}
      </p>
      <div className="mt-3 flex items-center gap-4">
        <svg viewBox="0 0 72 72" className="h-16 w-16 shrink-0" aria-hidden>
          <circle cx="36" cy="36" r="28" fill="none" stroke="currentColor" className="text-slate-200" strokeWidth="8" />
          <circle
            cx="36"
            cy="36"
            r="28"
            fill="none"
            stroke="currentColor"
            className="text-emerald-500"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={circumference * (1 - ratio)}
            transform="rotate(-90 36 36)"
          />
        </svg>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
            {hasAllowance ? 'Days remaining' : 'Days taken this leave year'}
          </p>
          <p className={`text-3xl font-bold leading-none ${over ? 'text-(--red)' : 'text-slate-900'}`}>
            {loading
              ? '…'
              : over
                ? `${formatLeaveCount(remaining ?? 0)} ${Math.abs(remaining ?? 0) === 1 ? 'day' : 'days'} over`
                : formatLeaveCount(hasAllowance ? remaining ?? 0 : taken)}
          </p>
        </div>
      </div>
      <div className={`mt-4 grid gap-2 text-center ${hasAllowance ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <Tile label="Taken" value={loading ? '…' : formatLeaveCount(taken)} />
        <Tile label="Awaiting approval" value={loading ? '…' : formatLeaveCount(pending)} />
        {hasAllowance ? <Tile label="Allowance" value={loading ? '…' : formatLeaveCount(totalAllowance)} /> : null}
      </div>
      {loading ? <p className="mt-2 text-[11px] text-slate-500">Counting leave…</p> : null}
      {!loading && hasAllowance && carriedForward ? (
        <p className="mt-2 text-[11px] text-slate-500">Includes {formatLeaveCount(carriedForward)} carried forward</p>
      ) : null}
      {!loading && hasAllowance && adjustmentDays ? (
        <p className="mt-2 text-[11px] text-slate-500">
          Includes {adjustmentDays > 0 ? '+' : '−'}{formatLeaveCount(Math.abs(adjustmentDays))} adjusted this leave year
        </p>
      ) : null}
      {!loading && notes?.proRata ? <p className="mt-2 text-[11px] text-slate-500">{notes.proRata}</p> : null}
      {!loading && notes?.notCounted ? <p className="mt-2 text-[11px] text-slate-500">{notes.notCounted}</p> : null}
      {!loading && notes?.noAllowance ? <p className="mt-2 text-[11px] text-slate-500">{notes.noAllowance}</p> : null}
    </div>
  )
}

function formatLeaveCount(days: number): string {
  const negative = days < 0
  const text = daysLabel(Math.abs(days)).replace(/ days?$/, '')
  return negative ? `−${text}` : text
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-2 py-2">
      <p className="text-lg font-bold text-slate-900">{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    </div>
  )
}

function dateFromDayKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

export function PersonalLeave({
  mode,
  myBookings,
  organization,
  user,
  orgLeaveDefaults,
  saveBooking,
  createRequests,
  deleteBooking,
  requestCancellation,
}: {
  mode: 'operative' | 'manager'
  myBookings: HolidayBooking[]
  organization: { id: string } | null
  user: User | null
  orgLeaveDefaults?: OrgAnnualLeaveDefaults | null
  saveBooking: (orgId: string, booking: HolidayBooking) => Promise<void>
  /** One document per request range (`holidayRequestRanges` → `holidayRequestWriteFields`). */
  createRequests: (orgId: string, requests: HolidayRequestCreate[], timeZone?: string) => Promise<HolidayBooking[]>
  deleteBooking?: (orgId: string, id: string) => Promise<void>
  requestCancellation?: (orgId: string, booking: HolidayBooking, userId: string) => Promise<void>
}) {
  const timeZone = useOrganizationTimeZone()
  const rosterUsers = useOrgUserStore((state) => state.users)
  // `leaveSubmitLabel(user, roster)`: "Submit" when the leave saves approved, else "Submit request".
  const submitLabel = userLeaveSubmitLabel(user, rosterUsers)
  const [month, setMonth] = useState(() => new Date())
  const [picks, setPicks] = useState<DayPick[]>([])
  const [editDay, setEditDay] = useState<Date | null>(null)
  const [changeSlot, setChangeSlot] = useState<HolidayTimeSlot>('FULL DAY')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{
    title: string
    body: string
    confirmLabel: string
    run: () => Promise<void>
  } | null>(null)

  // Rulebook 1.35.0 §12: `myBookings` are already this person's records under every id they go by
  // (`leaveRecordsForAccount`, AnnualLeaveScreen); count them all, with the region's bank holidays, so the figure
  // equals My Profile and iOS. (Before 1.35.0 this re-filtered to the one users id and passed no bank holidays.)
  // Rulebook 1.40.0 (review r306 #2): the employment type from the person's pay record, never the users document alone.
  const leaveEmployment = useLeaveEmployment(organization?.id, user)
  const yearProbe = userLeaveBalance({
    user,
    employment: leaveEmployment.employment,
    bookings: myBookings,
    orgDefaults: orgLeaveDefaults ?? DEFAULT_ANNUAL_LEAVE,
    timeZone,
  })
  const leaveYear = {
    start: dateFromDayKey(yearProbe.startDayKey),
    end: dateFromDayKey(yearProbe.endDayKey),
  }
  // Rulebook 1.35.0 `annualLeaveBankHolidayRange`: the previous leave year's bank holidays too (carry-over), the same
  // range My Profile and Edit User load.
  const bankRange = userLeaveBankHolidayRange({ user, employment: leaveEmployment.employment, orgDefaults: orgLeaveDefaults ?? DEFAULT_ANNUAL_LEAVE, timeZone })
  const bank = useOrgBankHolidays(dateFromDayKey(bankRange.startDayKey), dateFromDayKey(bankRange.endDayKey), {
    years: bankRange.years,
  })
  // Rulebook 1.53.0 (B7): the region's bank holidays — a bank holiday inside a multi-day record is not a leave day.
  const bankDayKeys = bank.holidays.map((holiday) => holiday.date)
  // Rulebook 1.40.0: the person's manual adjustments (shown below with their reason and date).
  const adjustmentsRead = useAnnualLeaveAdjustments(organization?.id, user?.id)
  const adjustments = adjustmentsRead.adjustments
  const balance = userLeaveBalance({
    user,
    employment: leaveEmployment.employment,
    bookings: myBookings,
    orgDefaults: orgLeaveDefaults ?? DEFAULT_ANNUAL_LEAVE,
    bankHolidayDayKeys: bank.holidays.map((holiday) => holiday.date),
    timeZone,
    adjustments,
  })
  const allowance = balance.allowanceBeforeAdjustments - balance.carriedForward
  const awaiting = myBookings.filter((booking) => booking.status === 'pending' || holidayCancellationRequested(booking))
  // 1.40.0: with an allowance, the leave that comes out of it (PAYE days only) — the rulebook's shown sums.
  const taken = balance.shownTaken
  const pending = balance.shownPending
  // The person's own balance: they may see their own employment type (`canViewPersonPay`).
  const notes = annualLeaveBalanceNotes(balance, { showsEmploymentType: true })
  const figuresLoading = !bank.loaded || !leaveEmployment.ready || !adjustmentsRead.loaded
  const carriedForward = balance.carriedForward
  const remaining = balance.remaining ?? 0
  const hasAllowance = balance.hasAllowance
  // Rulebook 1.125.0 §9 (`leavePicksSummary`): the days picked, what is left after them, and whether that is over.
  const picksSummary = leavePicksSummary({
    picks: picks.map((pick) => ({ dayKey: '', timeSlot: pick.slot })),
    remaining: hasAllowance ? remaining : null,
  })
  const selectedUnits = picksSummary.total
  // Rulebook 1.123.0 §9 (owner decision 14 Dec): the same check and words as every app — a picked day already on
  // leave is refused; over the days left in a leave year gives the warning (the request can still be sent).
  const requestCheck = userLeaveRequestCheck({
    user,
    employment: leaveEmployment.employment,
    bookings: myBookings,
    orgDefaults: orgLeaveDefaults ?? DEFAULT_ANNUAL_LEAVE,
    bankHolidayDayKeys: bankDayKeys,
    timeZone,
    adjustments,
    picks: picks.map((pick) => ({ dayKey: format(pick.day, 'yyyy-MM-dd'), timeSlot: pick.slot })),
  })
  const editBooking = editDay ? getBookingForDay(editDay, myBookings, 'approved', bankDayKeys) : null
  const declined = useMemo(() => {
    const today = startOfDay(new Date())
    return myBookings
      .filter((booking) => booking.status === 'rejected' && startOfDay(booking.endDate) >= today)
      .sort((a, b) => a.startDate.getTime() - b.startDate.getTime())
  }, [myBookings])

  const upcoming = useMemo(() => {
    const today = startOfDay(new Date())
    return myBookings
      .filter((booking) => booking.status !== 'rejected' && startOfDay(booking.endDate) >= today)
      .sort((a, b) => a.startDate.getTime() - b.startDate.getTime())
  }, [myBookings])

  const grouped = useMemo(() => {
    const groups = new Map<string, HolidayBooking[]>()
    for (const booking of upcoming) {
      const key = format(booking.startDate, 'MMMM yyyy')
      groups.set(key, [...(groups.get(key) || []), booking])
    }
    return Array.from(groups.entries())
  }, [upcoming])

  const flash = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(null), 3500)
  }

  const toggleDay = (day: Date) => {
    const holiday = bank.nameOn(day)
    if (holiday) {
      setNotice(`${holiday} is a bank holiday. It cannot be booked as annual leave, and it does not come out of your allowance.`)
      return
    }
    const kind = getDayKindForBookings(day, myBookings, bankDayKeys)
    if (kind !== 'none') {
      if (mode === 'manager' && (kind === 'approvedFull' || kind === 'approvedHalf')) {
        setEditDay(day)
        const approvedBooking = getBookingForDay(day, myBookings, 'approved', bankDayKeys)
        if (approvedBooking) setChangeSlot(approvedBooking.timeSlot)
        setNotice(null)
        return
      }
      setNotice('This day is already booked.')
      return
    }
    setEditDay(null)
    setNotice(null)
    setPicks((current) => {
      if (current.some((pick) => isSameDay(pick.day, day))) {
        return current.filter((pick) => !isSameDay(pick.day, day))
      }
      const added: DayPick = { day, slot: 'FULL DAY' }
      return [...current, added].sort((a, b) => a.day.getTime() - b.day.getTime())
    })
  }

  const submit = async () => {
    if (!organization?.id || !user || picks.length === 0) return
    if (requestCheck.refusal) {
      setNotice(requestCheck.refusal)
      return
    }
    setSaving(true)
    try {
      // One document per run of consecutive days with the same slot (`holidayRequestRanges`).
      const ranges = holidayRequestRanges(
        picks.map((pick) => ({ dayKey: format(pick.day, 'yyyy-MM-dd'), timeSlot: pick.slot })),
        timeZone
      )
      // The full roster first: `canSelfBookAnnualLeave(user, roster)` and `holidayRequestRecipients` read the
      // person's aliases and line managers from it.
      const store = useOrgUserStore.getState()
      if (store.users.length === 0) await store.loadUsers(organization.id).catch(() => undefined)
      const users = useOrgUserStore.getState().users
      // Approved for a self-booker (the permission, or the Super Admin; rulebook 1.28.0); everyone else sends
      // a pending request.
      const status = userCanSelfBookAnnualLeave(user, users) ? 'approved' : 'pending'
      const saved = await createRequests(
        organization.id,
        ranges.map((range) => ({
          userId: user.id,
          startDayKey: range.startDayKey,
          endDayKey: range.endDayKey,
          timeSlot: range.timeSlot,
          status,
          approvedByUserId: status === 'approved' ? user.id : null,
        })),
        timeZone
      )
      if (status === 'pending' && saved.length > 0) {
        // Never holds the screen: the name is looked up after the request has saved.
        const requesterName = leaveNoticeRequesterName(organization.id, user, users)
        for (const booking of saved) {
          afterPrimaryWrite('notifyHolidayRequestSubmitted', requesterName.then((name) => notifyHolidayRequestSubmitted({
            organizationId: organization.id,
            booking,
            requester: user,
            requesterName: name,
            users,
            timeZone,
          })))
        }
      }
      flash(
        status === 'approved'
          ? `${daysLabel(selectedUnits)} booked.`
          : `Annual leave request submitted for ${daysLabel(selectedUnits)}.`
      )
      setPicks([])
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Could not save that leave.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <LeaveSummary
        hasAllowance={hasAllowance}
        allowance={allowance}
        remaining={balance.remaining}
        taken={taken}
        pending={pending}
        carriedForward={carriedForward}
        adjustmentDays={balance.adjustmentDays}
        notes={notes}
        leaveYearStart={leaveYear.start}
        leaveYearEnd={leaveYear.end}
        loading={figuresLoading}
        error={adjustmentsRead.error}
      />
      <LeaveAdjustmentsList adjustments={adjustments} yearKey={balance.yearKey} showAuthor={false} hasAllowance={balance.hasAllowance} />

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Book time off</h2>
          <p className="text-sm text-slate-500">
            Tap a day to add it. Set each day to a full day, morning, or afternoon.
          </p>
        </div>
        <div className="card pad">
          <LeaveDayCalendar
            month={month}
            onMonthChange={setMonth}
            getDayKind={(day) => getDayKindForBookings(day, myBookings, bankDayKeys)}
            selectedDays={picks.map((pick) => pick.day)}
            onDayClick={toggleDay}
            bankHolidayName={bank.nameOn}
            onBankHoliday={(name) =>
              setNotice(`${name} is a bank holiday. It cannot be booked as annual leave, and it does not come out of your allowance.`)
            }
          />
          <div className="mt-3">
            <AnnualLeaveLegend />
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">{bank.sentence}</p>
        </div>

        {picks.length > 0 ? (
          <div className={`rounded-2xl border p-3 ${picksSummary.over ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="font-semibold text-slate-800">{picksSummary.totalText} {picksSummary.unit} selected</span>
              {hasAllowance ? (
                <span className={picksSummary.over ? 'font-semibold text-(--red)' : 'text-slate-600'}>
                  Remaining after {picksSummary.remainingAfterText}
                </span>
              ) : (
                <span className="text-slate-600">Taken after {formatLeaveCount(taken + pending + selectedUnits)}</span>
              )}
            </div>
            {requestCheck.warning ? <p className="mb-2 text-xs text-(--red)">{requestCheck.warning}</p> : null}
            <div className="space-y-2">
              {picks.map((pick) => (
                <div key={pick.day.toISOString()} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-2 py-2">
                  <p className="text-sm font-semibold text-slate-800">{formatLeaveDate(pick.day)}</p>
                  <div className="flex items-center gap-1">
                    {(['FULL DAY', 'AM', 'PM'] as HolidayTimeSlot[]).map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() =>
                          setPicks((current) =>
                            current.map((row) => (isSameDay(row.day, pick.day) ? { ...row, slot } : row))
                          )
                        }
                        className={`rounded-lg px-2 py-1 text-xs font-semibold ${
                          pick.slot === slot ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {slot === 'FULL DAY' ? 'Full' : slot}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="px-2 text-xs font-semibold text-slate-500"
                      onClick={() => setPicks((current) => current.filter((row) => !isSameDay(row.day, pick.day)))}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void submit()}
              className="mt-3 w-full rounded-2xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {saving ? 'Saving…' : submitLabel}
            </button>
          </div>
        ) : null}

        {notice ? <p className="rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-900">{notice}</p> : null}
        {editBooking && mode === 'manager' ? (
          <div className="card pad">
            <p className="text-sm font-bold text-slate-900">Change approved booking</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {formatLeaveRange(editBooking)} · currently {editBooking.timeSlot}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {(['FULL DAY', 'AM', 'PM'] as HolidayTimeSlot[]).map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setChangeSlot(slot)}
                  className={`rounded-xl border py-2 text-sm font-semibold ${
                    changeSlot === slot ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {slot === 'FULL DAY' ? 'Full day' : slot}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={saving || changeSlot === editBooking.timeSlot}
              onClick={() =>
                setConfirm({
                  title: 'Change this booking?',
                  body: `${formatLeaveRange(editBooking)} becomes ${changeSlot}.`,
                  confirmLabel: 'Save change',
                  run: async () => {
                    if (!organization?.id) return
                    await saveBooking(organization.id, { ...editBooking, timeSlot: changeSlot, updatedAt: new Date() })
                    setEditDay(null)
                    flash('Annual leave booking updated.')
                  },
                })
              }
              className="mt-3 w-full rounded-2xl bg-blue-600 py-3 text-sm font-bold text-white disabled:opacity-60"
            >
              Save change
            </button>
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">Upcoming leave</h2>
        {grouped.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
            Approved and pending leave from today onward shows here, grouped by month.
          </p>
        ) : (
          grouped.map(([label, rows]) => (
            <div key={label} className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                {label} · {daysLabel(rows.reduce((sum, booking) => sum + bookingDayCount(booking), 0))}
              </p>
              {rows.map((booking) => (
                <BookingCard
                  key={booking.id}
                  booking={booking}
                  onCancel={
                    mode === 'operative' && ownLeaveRowAction(booking, { selfBooks: false }) === 'requestCancellation' && requestCancellation
                      ? () =>
                          setConfirm({
                            title: 'Request cancellation?',
                            body: 'Your manager needs to approve before this leave is removed.',
                            confirmLabel: 'Request cancellation',
                            run: async () => {
                              if (!organization?.id || !user) return
                              await requestCancellation(organization.id, booking, user.id)
                              // `holiday_request_submitted` (cancellation) to `holidayRequestRecipients`.
                              const store = useOrgUserStore.getState()
                              if (store.users.length === 0) await store.loadUsers(organization.id).catch(() => undefined)
                              const users = useOrgUserStore.getState().users
                              afterPrimaryWrite('notifyHolidayRequestSubmitted', leaveNoticeRequesterName(organization.id, user, users).then((requesterName) => notifyHolidayRequestSubmitted({
                                organizationId: organization.id,
                                booking,
                                requester: user,
                                requesterName,
                                users,
                                timeZone,
                                kind: 'cancellation',
                              })))
                              flash('Cancellation request sent to your manager.')
                            },
                          })
                      : undefined
                  }
                  onDelete={
                    ownLeaveRowAction(booking, { selfBooks: mode === 'manager' }) === 'remove' && deleteBooking
                      ? () =>
                          setConfirm({
                            title: OWN_LEAVE_REMOVE_COPY.confirmTitle,
                            body: formatLeaveRange(booking),
                            confirmLabel: OWN_LEAVE_REMOVE_COPY.confirmLabel,
                            run: async () => {
                              if (!organization?.id) return
                              setRemoveError(null)
                              // Review of #575: "removed" only after it worked; a refusal says so (rulebook 1.133.0).
                              try {
                                await deleteBooking(organization.id, booking.id)
                              } catch {
                                setRemoveError(ownLeaveRemoveOutcomeText('failed'))
                                return
                              }
                              flash(ownLeaveRemoveOutcomeText('removed'))
                            },
                          })
                      : undefined
                  }
                />
              ))}
            </div>
          ))
        )}
      </section>

      {mode === 'operative' ? (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900">Your requests</h2>
          <p className="text-sm text-slate-500">These are your own requests waiting on a manager, including cancellations.</p>
          {awaiting.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
              Nothing is waiting. A request you send, or a cancellation you ask for, will show here until it is decided.
            </p>
          ) : (
            awaiting.map((booking) => <BookingCard key={booking.id} booking={booking} />)
          )}
          {declined.length > 0 ? (
            <>
              <h3 className="pt-2 text-sm font-bold text-slate-900">Declined</h3>
              {declined.map((booking) => (
                <BookingCard key={booking.id} booking={booking} />
              ))}
            </>
          ) : null}
        </section>
      ) : null}

      {removeError ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
          {removeError}
        </div>
      ) : null}

      {toast ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          {toast}
        </div>
      ) : null}

      {confirm ? (
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/40 p-4 sm:place-items-center">
          <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl">
            <p className="text-base font-bold text-slate-900">{confirm.title}</p>
            <p className="mt-1 text-sm text-slate-600">{confirm.body}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" className="rounded-xl border border-slate-200 py-2.5 text-sm font-semibold" onClick={() => setConfirm(null)}>
                Keep it
              </button>
              <button
                type="button"
                className="rounded-xl bg-(--red) py-2.5 text-sm font-bold text-white"
                onClick={() => {
                  const job = confirm.run
                  setConfirm(null)
                  setSaving(true)
                  void job().finally(() => setSaving(false))
                }}
              >
                {confirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function BookingCard({
  booking,
  onCancel,
  onDelete,
}: {
  booking: HolidayBooking
  onCancel?: () => void
  onDelete?: () => void
}) {
  const cancelling = holidayCancellationRequested(booking)
  const label = cancelling ? 'Cancellation pending' : booking.status === 'approved' ? 'Approved' : booking.status === 'pending' ? 'Awaiting approval' : 'Declined'
  return (
    <div className="card pad">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-slate-900">{formatLeaveRange(booking)}</p>
          <p className="mt-0.5 text-xs text-slate-500">{booking.timeSlot}</p>
          <p
            className={`mt-0.5 text-xs font-semibold ${
              cancelling || booking.status === 'pending'
                ? 'text-amber-700'
                : booking.status === 'rejected'
                  ? 'text-(--red)'
                  : 'text-emerald-700'
            }`}
          >
            {label}
          </p>
          {leaveDecisionNoteText(booking.decisionNote) ? (
            <p className="mt-1 text-xs text-slate-600">{leaveDecisionNoteText(booking.decisionNote)}</p>
          ) : null}
        </div>
        {onCancel ? (
          <button type="button" onClick={onCancel} className="text-xs font-semibold text-slate-600">
            Request cancellation
          </button>
        ) : null}
        {onDelete ? (
          <button type="button" onClick={onDelete} className="text-xs font-semibold text-(--red)">
            Remove
          </button>
        ) : null}
      </div>
    </div>
  )
}
