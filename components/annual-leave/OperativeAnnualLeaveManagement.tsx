'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useAuthStore } from '@/lib/stores/authStore'
import { useHolidayStore } from '@/lib/stores/holidayStore'
import { useLeaveDecision } from '@/lib/annualLeave/useLeaveDecision'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useSearchParams } from 'next/navigation'
import { LEAVE_NOTE_HINT, annualLeaveTeamEmptyMessage, annualLeaveTeamFilter, annualLeaveTeamTrades, normalizeDocumentId } from '@/lib/canonical'
import { rulebookPerson } from '@/lib/staff/rulebookPeople'
import {
  resolvePersonName,
  type AnnualLeavePerson,
  type AnnualLeavePersonSort,
} from '@/lib/annualLeave/annualLeavePerson'
import { getPendingHolidayApprovalsForUser, isCancellationRequest } from '@/lib/annualLeave/holidayApprovalUtils'
import { teamLeaveBookings, teamLeavePeople, teamLeaveTab } from '@/lib/annualLeave/teamLeaveQueue'
import {
  holidayDecisionActorName,
  notifyHolidayRequestDecisionToUser,
} from '@/lib/annualLeave/notifyHolidayRequestDecision'
import { format } from 'date-fns'
import { bookingDayCount, daysLabel, formatLeaveRange, leaveBookingYears } from '@/lib/annualLeave/formatLeaveDays'
import { teamAwayCaption, teamLeaveOnDay } from '@/lib/annualLeave/teamAway'
import { calendarDayKey, organizationTodayCalendarDate } from '@/lib/orgTime/organizationWeek'
import type { HolidayBooking } from '@/types'
import { OperativeAnnualLeaveCalendar } from './OperativeAnnualLeaveCalendar'
import { AnnualLeaveLegend, LeaveDayCalendar } from './LeaveDayCalendar'
import { useOrgBankHolidays } from './useOrgBankHolidays'
import { feedback } from '@/lib/feedbackSounds/feedback'
import { afterPrimaryWrite } from '@/lib/client/afterPrimaryWrite'

type HubTab = 'manage' | 'approved' | 'requests'

function BookingListRow({
  booking,
  name,
  bankDayKeys,
  showApprove,
  onApprove,
  onDecline,
}: {
  booking: HolidayBooking
  /** The region's bank holidays, which are not leave days (rulebook 1.160.0 §9); null while they load. */
  bankDayKeys: ReadonlyArray<string> | null
  name: string
  showApprove?: boolean
  onApprove?: () => void
  onDecline?: () => void
}) {
  return (
    <div className="card pad">
      <p className="text-sm font-bold text-slate-900">{name}</p>
      <p className="mt-0.5 text-sm text-slate-700">{formatLeaveRange(booking, bankDayKeys)}</p>
      <p className="text-xs text-slate-500">
        {booking.timeSlot}
        {bankDayKeys ? ` · ${daysLabel(bookingDayCount(booking, undefined, bankDayKeys))}` : ''}
        {isCancellationRequest(booking) ? ' · Cancellation request' : booking.status === 'pending' ? ' · Leave request' : ''}
      </p>
      {showApprove && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onApprove}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
          >
            Approve
          </button>
          <button
            type="button"
            onClick={onDecline}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-red-600 py-2.5 text-xs font-bold text-white hover:bg-red-700"
          >
            Decline
          </button>
        </div>
      )}
    </div>
  )
}

export function OperativeAnnualLeaveManagement({
  embedded = false,
  onQueueCount,
}: {
  embedded?: boolean
  onQueueCount?: (count: number) => void
} = {}) {
  const { user, organization } = useAuthStore()
  const { bookings, decideBooking, decideCancellation } = useHolidayStore()
  const { operatives, loadOperatives } = useOperativeStore()
  const { users, loadUsers } = useOrgUserStore()
  const userIdAliases = useOrgUserStore((state) => state.userIdAliases)

  useEffect(() => {
    if (!organization?.id) return
    void loadUsers(organization.id)
    void loadOperatives(organization.id)
  }, [organization?.id, loadUsers, loadOperatives])

  const [activeTab, setActiveTab] = useState<HubTab>('manage')
  const [sortMode, setSortMode] = useState<AnnualLeavePersonSort>('firstName')
  const [tradeFilter, setTradeFilter] = useState<string>('')
  const [search, setSearch] = useState('')
  const [selectedPerson, setSelectedPerson] = useState<AnnualLeavePerson | null>(null)

  // Rulebook 1.40.0 `annualLeaveTeamPeople`: admins every current person (self-bookers included), anyone else the people
  // they line-manage; never the viewer, a deleted profile or a pending invite.
  const people = useMemo(() => teamLeavePeople(user, users, operatives, userIdAliases), [users, operatives, user, userIdAliases])
  // A notification (`annual_leave_adjusted` → `annualLeavePerson`) opens one person: `?person=<users id>`.
  const searchParams = useSearchParams()
  const requestedPersonId = searchParams?.get('person') ?? ''
  // Re-checked whenever the requested id or the people list changes (render-time, not an effect).
  const [prevPersonRequest, setPrevPersonRequest] = useState<{ id: string; people: typeof people } | null>(null)
  if (!prevPersonRequest || prevPersonRequest.id !== requestedPersonId || prevPersonRequest.people !== people) {
    setPrevPersonRequest({ id: requestedPersonId, people })
    if (requestedPersonId) {
      // Every id the person goes by (`leaveIds`, from `leaveRecordsForAccount`), without case.
      const wanted = normalizeDocumentId(requestedPersonId)
      const match = people.find((p) => (p.leaveIds ?? []).includes(wanted))
      if (match) {
        setActiveTab('manage')
        setSelectedPerson(match)
      }
    }
  }

  // Rulebook 1.144.0 §9 (`annualLeaveTeamTrades`, `annualLeaveTeamFilter`): the trades offered, and the list for a
  // search, a trade and an order.
  const tradeChoices = useMemo(() => annualLeaveTeamTrades(people), [people])
  const filteredPeople = useMemo(
    () => annualLeaveTeamFilter({ people, search, trade: tradeFilter, sort: sortMode }),
    [people, tradeFilter, search, sortMode]
  )

  const teamBookings = useMemo(() => teamLeaveBookings(bookings, people), [bookings, people])

  const approvedBookings = useMemo(
    () =>
      teamBookings
        .filter((b) => b.status === 'approved' && !isCancellationRequest(b))
        .sort((a, b) => b.startDate.getTime() - a.startDate.getTime()),
    [teamBookings]
  )

  // `leaveDecisionQueue`: every request this viewer may decide (`canDecideLeave` — never their own), as Home and Tasks
  // count them: also one of somebody made inactive, who is not on the Team list.
  const pendingRequests = useMemo(
    () => getPendingHolidayApprovalsForUser(bookings, user, users, operatives),
    [bookings, user, users, operatives]
  )

  useEffect(() => {
    onQueueCount?.(pendingRequests.length)
  }, [onQueueCount, pendingRequests.length])

  const [awayMonth, setAwayMonth] = useState(() => organizationTodayCalendarDate())
  const [declineTarget, setDeclineTarget] = useState<HolidayBooking | null>(null)
  const [declineNote, setDeclineNote] = useState('')
  const { decisionError, decide } = useLeaveDecision()
  const [holidayNote, setHolidayNote] = useState<string | null>(null)
  // The bank holidays of the year the calendar shows (the month being viewed), not the browser's current year.
  const bankYear = awayMonth.getFullYear()
  const bank = useOrgBankHolidays(new Date(bankYear, 0, 1), new Date(bankYear, 11, 31), { years: leaveBookingYears([...teamBookings, ...pendingRequests]) })
  // Rulebook 1.53.0 (B7): the region's bank holidays — a bank holiday inside a multi-day record is not a leave day.
  const bankDayKeys = bank.holidays.map((holiday) => holiday.date)

  // Owner request 25 Nov: approved and pending leave (rejected never), via rulebook `leaveDayKind` (`teamLeaveOnDay`);
  // pending is shown in its own colour and named in the summary. Display only.
  const [summaryDay, setSummaryDay] = useState<Date | null>(null)
  const teamLeaveFor = (day: Date) => teamLeaveOnDay(day, people, teamBookings, bankDayKeys)
  const teamAwayNames = (day: Date) =>
    teamLeaveFor(day).map((entry) => ({ name: entry.name, pending: entry.status === 'Pending' }))
  const awayCaption = (day: Date) => teamAwayCaption(teamLeaveFor(day).map((entry) => entry.name))
  const summaryEntries = summaryDay ? teamLeaveFor(summaryDay) : []

  const updateStatus = async (booking: HolidayBooking, status: 'approved' | 'rejected', decisionNote?: string) => {
    if (!organization?.id || !user) return
    let saved = false
    try {
      if (isCancellationRequest(booking)) {
        const action = status === 'approved' ? 'approveCancellation' : 'keepBooking'
        await decideCancellation(organization.id, booking, { action, approverUid: user.id })
        saved = true
        // The approver's decision on a cancellation request, played once it is saved (before the notice).
        feedback(status === 'approved' ? 'leaveApproved' : 'leaveDeclined')
        // Rulebook §9 / 1.9.0: the requester hears the cancellation decision (`holidayDecisionRecipients`).
        afterPrimaryWrite('notifyHolidayRequestDecisionToUser', notifyHolidayRequestDecisionToUser({
          organizationId: organization.id,
          booking,
          approved: status === 'approved',
          cancellation: true,
          decidedByName: holidayDecisionActorName(user),
          decidedByUserId: user?.id ?? null,
          users,
          operatives,
        }))
        return
      }
      // `holidayDecisionWriteFields`: status, approver and the optional note in one partial update.
      await decideBooking(organization.id, booking, { status, approverUid: user.id, decisionNote })
      saved = true
      // The approver's decision on a request, played once it is saved (before the notice).
      feedback(status === 'approved' ? 'leaveApproved' : 'leaveDeclined')
      afterPrimaryWrite('notifyHolidayRequestDecisionToUser', notifyHolidayRequestDecisionToUser({
        organizationId: organization.id,
        booking,
        approved: status === 'approved',
        decidedByName: holidayDecisionActorName(user),
        decidedByUserId: user?.id ?? null,
        reason: decisionNote,
        users,
        operatives,
      }))
    } catch (error) {
      // Owner decision 8: the refusal sound, then the error goes where it went before. Once the decision is saved a
      // failed notice plays nothing more (one sound per action).
      if (!saved) feedback('actionRefused')
      throw error
    }
  }

  if (!teamLeaveTab(user, users, operatives)) {
    return (
      <div className="mx-auto max-w-xl pb-10">
        <p className="text-sm text-slate-600">You do not line-manage anyone, so there is no team annual leave to show.</p>
        <Link href="/dashboard/annual-leave" className="mt-4 inline-block text-sm font-semibold text-blue-600">
          Back to annual leave
        </Link>
      </div>
    )
  }

  if (selectedPerson && activeTab === 'manage') {
    return (
      <OperativeAnnualLeaveCalendar
        person={selectedPerson}
        bookings={bookings}
        onBack={() => setSelectedPerson(null)}
      />
    )
  }

  const tabs: { key: HubTab; label: string }[] = [
    { key: 'manage', label: 'Team' },
    { key: 'approved', label: 'Approved' },
    { key: 'requests', label: 'Requests' },
  ]

  return (
    <div className={embedded ? 'space-y-4' : 'mx-auto max-w-xl space-y-4 pb-10'}>
      {embedded ? null : (
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/annual-leave"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          aria-label="Back to annual leave"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">Team annual leave</h1>
      </div>
      )}

      {tabs.length > 1 && (
        <div className="flex gap-1 rounded-2xl border border-slate-200 bg-slate-100 p-1">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex-1 rounded-xl px-2 py-2 text-[11px] font-semibold leading-tight transition-all sm:text-xs sm:leading-4 ${
                activeTab === tab.key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {activeTab === 'manage' && (
        <div className="space-y-4">
          <div className="card pad">
            <label className="block text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Sort by
            </label>
            <select
              aria-label="Sort by"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as AnnualLeavePersonSort)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800"
            >
              <option value="firstName">First name</option>
              <option value="surname">Last name</option>
              <option value="trade">Trade</option>
            </select>

            {tradeChoices.length > 0 && (
              <>
                <label className="mt-3 block text-[11px] font-bold uppercase tracking-widest text-slate-400">
                  Filter by trade
                </label>
                <select
                  aria-label="Filter by trade"
                  value={tradeFilter}
                  onChange={(e) => setTradeFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800"
                >
                  <option value="">All trades</option>
                  {tradeChoices.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </>
            )}

            <label className="mt-3 block text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Search
            </label>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, email, or trade"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400"
            />
          </div>

          <div className="card pad">
            <p className="text-sm font-bold text-slate-900">Who is off</p>
            <p className="mt-0.5 text-xs text-slate-500">Initials show people on leave that day. Tap a day to see who is off.</p>
            <div className="mt-3">
              <LeaveDayCalendar
                month={awayMonth}
                onMonthChange={setAwayMonth}
                getDayKind={() => 'none'}
                onDayClick={(day) => {
                  setHolidayNote(null)
                  setSummaryDay((current) =>
                    current && calendarDayKey(current) === calendarDayKey(day) ? null : day
                  )
                }}
                teamSelectedDay={summaryDay}
                bankHolidayName={bank.nameOn}
                onBankHoliday={(name) =>
                  setHolidayNote(
                    `${name} is a bank holiday. It cannot be booked as annual leave, and it does not come out of anyone's allowance.`
                  )
                }
                dayCaption={awayCaption}
                teamAway={teamAwayNames}
              />
            </div>
            {summaryDay ? (
              <div className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5" aria-live="polite">
                <p className="text-sm font-bold text-slate-900">{format(summaryDay, 'EEEE d MMMM')}</p>
                {summaryEntries.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-600">No annual leave</p>
                ) : (
                  <ul className="mt-1.5 space-y-1">
                    {summaryEntries.map((entry) => (
                      <li key={entry.personId} className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium text-slate-800">{entry.name}</span>
                        <span className="flex shrink-0 items-center gap-2 text-xs">
                          <span className="text-slate-600">{entry.slot}</span>
                          <span
                            className={
                              entry.status === 'Pending'
                                ? 'rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-950'
                                : 'rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-900'
                            }
                          >
                            {entry.status}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
            <div className="mt-3">
              <AnnualLeaveLegend showTwoOrMoreAway />
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">{bank.sentenceFor(new Date(bankYear, 0, 1), new Date(bankYear, 11, 31), String(bankYear))}</p>
            {holidayNote ? <p className="mt-2 rounded-xl bg-violet-50 px-3 py-2 text-sm text-violet-900">{holidayNote}</p> : null}
          </div>

          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
            Your team · {filteredPeople.length}
          </p>

          {people.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
              {annualLeaveTeamEmptyMessage(user ? rulebookPerson(user, users) : null)}
            </p>
          ) : filteredPeople.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
              Nobody matches those filters. Clear the trade or search to see your team.
            </p>
          ) : (
            <div className="space-y-2">
              {filteredPeople.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => setSelectedPerson(person)}
                  className="flex w-full items-center justify-between card px-4 py-3.5 text-left shadow-xs transition-colors hover:bg-slate-50"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">{person.displayName}</p>
                    <p className="text-xs text-slate-500">{person.subtitle}</p>
                    {person.tradeLabel && (
                      <p className="mt-0.5 text-[11px] font-medium text-blue-600">{person.tradeLabel}</p>
                    )}
                  </div>
                  <svg className="h-4 w-4 shrink-0 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              ))}
            </div>
          )}

          <p className="text-xs text-slate-500">
            Select a person to view their calendar, their future annual leave, and book or delete approved leave.
          </p>
        </div>
      )}

      {activeTab === 'approved' && (
        <div className="space-y-3">
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
            Approved bookings · {approvedBookings.length}
          </p>
          {approvedBookings.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
              Approved leave for your team shows here after you approve a request or book it for them.
            </p>
          ) : (
            approvedBookings.map((b) => (
              <BookingListRow
                key={b.id}
                booking={b}
                name={resolvePersonName(b, users, operatives)}
                bankDayKeys={bank.loaded ? bankDayKeys : null}
              />
            ))
          )}
        </div>
      )}

      {activeTab === 'requests' && (
        <div className="space-y-3">
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
            Waiting for you · {pendingRequests.length}
          </p>
          {decisionError ? (
            <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">{decisionError}</p>
          ) : null}
          {pendingRequests.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
              Nothing is waiting for you. New leave requests and cancellation requests from your team show up here.
            </p>
          ) : (
            pendingRequests.map((b) => (
              <BookingListRow
                key={b.id}
                booking={b}
                name={resolvePersonName(b, users, operatives)}
                bankDayKeys={bank.loaded ? bankDayKeys : null}
                showApprove
                onApprove={() => decide(updateStatus(b, 'approved'))}
                onDecline={() => setDeclineTarget(b)}
              />
            ))
          )}
        </div>
      )}

      {declineTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/40 p-4 sm:place-items-center">
          <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl">
            <p className="text-base font-bold text-slate-900">
              {isCancellationRequest(declineTarget) ? 'Decline this cancellation?' : 'Decline this request?'}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {resolvePersonName(declineTarget, users, operatives)} · {formatLeaveRange(declineTarget, bank.loaded ? bankDayKeys : null)}
            </p>
            {isCancellationRequest(declineTarget) ? null : (
              <>
                <textarea
                  value={declineNote}
                  onChange={(event) => setDeclineNote(event.target.value)}
                  placeholder="Note for them (optional)"
                  aria-describedby="leave-decline-hint"
                  rows={2}
                  className="mt-3 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
                <p id="leave-decline-hint" className="mt-1 text-xs text-slate-500">{LEAVE_NOTE_HINT}</p>
              </>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="rounded-xl border border-slate-200 py-2.5 text-sm font-semibold"
                onClick={() => {
                  // The words were for this person: they never wait in the box for the next one.
                  setDeclineTarget(null)
                  setDeclineNote('')
                }}
              >
                Keep it
              </button>
              <button
                type="button"
                className="rounded-xl bg-(--red) py-2.5 text-sm font-bold text-white"
                onClick={() => {
                  const target = declineTarget
                  const note = declineNote
                  setDeclineTarget(null)
                  setDeclineNote('')
                  void decide(updateStatus(target, 'rejected', note))
                }}
              >
                Decline
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
