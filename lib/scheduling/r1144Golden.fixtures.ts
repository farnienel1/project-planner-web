/**
 * Rulebook 1.144.0 (P20, P32, P74, P75, P218): what web did at 1.143.0, recorded before any call site moved.
 *
 * `r1144Golden.json` holds the answers of web's own functions; the `was…` functions are web's inline code copied word
 * for word from the screens at 1.143.0, so a test can compare the rulebook with it over every case. Test data only.
 */
import type { User } from '@/types'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { activeUserDayRows, buildProjectActiveUsers, canViewProjectActiveUsers } from '@/lib/projects/activeUsers'
import { sheetSlotChoiceFromRaw, sheetSlotOptions, sheetSlotWriteFields } from '@/lib/daily-overview/bookingSheetSlot'

const at = (dayKey: string, clock = '00:00') => new Date(`${dayKey}T${clock}:00Z`)

function user(id: string, email: string, name: [string, string], partial: Record<string, unknown> = {}): User {
  return {
    id, email, firstName: name[0], surname: name[1], organizationId: 'org', role: 'manager', isActive: true, passwordSet: true, isSuperAdmin: false,
    permissions: { adminAccess: false, manager: false, operativeMode: false }, policyAccepted: true, createdAt: at('2026-01-01'), updatedAt: at('2026-01-01'), ...partial,
  } as unknown as User
}

// ─── P32: a job's Active users ───────────────────────────────────────────────

export const JOB = 'JOB-1'
export function activeUsersInput(): Parameters<typeof buildProjectActiveUsers>[0] {
  const labour = (id: string, operativeId: string, dayKey: string, extra: Record<string, unknown> = {}) => ({
    id, operativeId, projectId: JOB, date: at(dayKey), timeSlot: 'FULL DAY', status: 'Confirmed', ...extra,
  })
  const site = (id: string, userId: string, dayKey: string, extra: Record<string, unknown> = {}) => ({
    id, userId, organizationId: 'org', date: at(dayKey), timeSlot: 'FULL_DAY', locationType: 'project', locationId: JOB, ...extra,
  })
  const sub = (id: string, subcontractorId: string, dayKey: string, extra: Record<string, unknown> = {}) => ({
    id, subcontractorId, projectId: JOB, date: at(dayKey), timeSlot: 'FULL DAY', status: 'Confirmed', ...extra,
  })
  return {
    projectId: 'job-1',
    payrollPolicy: { ...DEFAULT_PAYROLL_POLICY, unpaidBreakMinutes: 30 },
    operativeBookings: [
      labour('b1', 'op-ada', '2026-11-16'),
      labour('b2', 'U-ADA', '2026-11-18', { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:00' }),
      labour('b3', 'u-ada-old', '2026-11-17', { timeSlot: 'AM' }),
      labour('b4', 'u-ada', '2026-11-21', { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '13:00', isBreakRemoved: true }),
      labour('b5', 'u-ada', '2026-11-19', { status: 'Cancelled' }),
      labour('b6', 'op-solo', '2026-11-16', { status: 'Tentative', timeSlot: 'PM' }),
      labour('b7', 'nobody', '2026-11-16'),
      labour('b8', 'op-ada', '2026-11-16', { projectId: 'other' }),
      labour('b9', 'u-noname', '2026-11-20', { status: 'Declined' }),
      labour('b10', 'u-ada', '2026-11-18', { timeSlot: 'CUSTOM_HOURS', workStartTime: '18:00', workEndTime: '20:00' }),
    ],
    operatives: [
      { id: 'op-ada', firstName: 'Ada', lastName: 'Booked', email: 'ADA@site.test' },
      { id: 'op-solo', firstName: 'Zed', lastName: '', email: null },
    ],
    managerBookings: [
      site('m1', 'u-pat', '2026-11-18'),
      site('m2', 'u-pat', '2026-11-16', { timeSlot: 'CUSTOM_HOURS', workStartTime: '09:00', workEndTime: '12:00' }),
      site('m3', 'gone', '2026-11-16', { locationType: 'small_work' }),
      site('m4', 'u-pat', '2026-11-19', { locationType: 'office', locationId: undefined }),
      site('m5', 'u-ada', '2026-11-23'),
    ] as never,
    users: [
      user('u-ada', 'ada@site.test', ['Ada', 'Booked'], { formerUserIds: ['u-ada-old'] }),
      user('u-pat', 'pat@site.test', ['Pat', 'Lee'], { permissions: { adminAccess: false, manager: true, operativeMode: false } }),
      user('u-noname', 'no.name@site.test', ['', '']),
    ],
    subcontractorBookings: [
      sub('s1', 'SUB-1', '2026-11-19', { timeSlot: 'AM' }),
      sub('s2', 'sub-1', '2026-11-19', { status: 'Cancelled' }),
      sub('s3', 'missing', '2026-11-19'),
      sub('s4', 'sub-2', '2026-11-20', { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '17:00', isBreakRemoved: true }),
    ] as never,
    subcontractors: [
      { id: 'sub-1', name: 'Steele Roofing', subcontractorType: 'Roofer' },
      { id: 'sub-2', name: 'brick & co' },
    ],
  }
}

export function activeUsersRecord() {
  const input = activeUsersInput()
  const rows = buildProjectActiveUsers(input)
  return JSON.parse(JSON.stringify(rows.map((row) => ({ ...row, dayRows: activeUserDayRows(row.id, input) }))))
}

export function canViewRecord(): Record<string, boolean> {
  const project = { managerId: 'MGR-1', managerIds: ['mgr-2', 'u-acct'] }
  const managers = [{ id: 'mgr-1', email: 'Sam@site.test' }, { id: 'mgr-2', email: 'jo@site.test' }, { id: 'mgr-9', email: 'other@site.test' }]
  const out: Record<string, boolean> = { nobody: canViewProjectActiveUsers(null, managers, project) }
  for (const [who, email] of [['assigned', 'sam@site.test'], ['assigned2', 'JO@site.test'], ['unassigned', 'other@site.test'], ['norow', 'x@site.test'], ['noemail', '']] as const) {
    for (const role of ['admin', 'manager', 'operative', ''] as const) {
      for (const superAdmin of [false, true]) {
        for (const bits of [0, 1, 2, 3, 4, 5, 6, 7]) {
          const permissions = { adminAccess: Boolean(bits & 1), manager: Boolean(bits & 2), operativeMode: Boolean(bits & 4) }
          const id = who === 'norow' ? 'u-acct' : 'u-1'
          out[`${who}|${role}|${superAdmin}|${bits}`] = canViewProjectActiveUsers(user(id, email, ['A', 'B'], { role, isSuperAdmin: superAdmin, permissions }), managers, project)
        }
      }
    }
  }
  return out
}

// ─── P74: the Edit booking slot ──────────────────────────────────────────────

export const SLOT_WORDS = ['FULL DAY', 'FULL_DAY', 'full-day', 'AM', 'Morning', 'PM', 'Afternoon', 'CUSTOM', 'CUSTOM_HOURS', 'Evening', 'OVERTIME', 'night', '', null, undefined]
export const SLOT_TIMES = [{}, { workStartTime: '18:00', workEndTime: '22:00' }, { workStartTime: '18:00' }]

export function editSlotRecord() {
  const out: unknown[] = []
  for (const word of SLOT_WORDS) {
    for (const times of SLOT_TIMES) {
      const selected = sheetSlotChoiceFromRaw(word, times)
      out.push({
        word: word ?? null, times, selected,
        weekday: sheetSlotOptions(at('2026-11-17'), selected),
        saturday: sheetSlotOptions(at('2026-11-21'), selected),
        saves: (['AM', 'PM', 'FULL DAY', 'CUSTOM'] as const).flatMap((chip) =>
          (['bookings', 'managerSiteBookings'] as const).flatMap((collection) =>
            [false, true].map((hoursTouched) =>
              sheetSlotWriteFields(chip, collection, { workStartTime: '07:00', workEndTime: '19:00', isBreakRemoved: true }, { collection: 'bookings', timeSlot: word, ...times, isBreakRemoved: true, hoursTouched })
            )
          )
        ),
      })
    }
  }
  return JSON.parse(JSON.stringify(out))
}

// ─── P75, P218: the people on a sub contractor booking (inline in both forms) ─

type Firm = { id: string; name: string; contacts: { id: string; name: string }[] }

/** `SubcontractorBookingEditSheet.tsx` `save` at 1.143.0. */
export function wasEditSheetPeople(subcontractor: Firm | null, selectedIds: string[]) {
  const names =
    subcontractor?.contacts.filter((contact) => selectedIds.includes(contact.id)).map((contact) => contact.name).filter(Boolean) ||
    []
  return { bookedContactIds: selectedIds, bookedOperativeNames: names }
}

/** `ScheduleSubcontractorForm.tsx` at 1.143.0. */
export function wasCreateFormPeople(selectedSubcontractor: Firm | null | undefined, selectedContactIds: Set<string>, useGeneralAttendance: boolean) {
  const payloadNames = useGeneralAttendance
    ? []
    : selectedSubcontractor?.contacts
        .filter((contact) => selectedContactIds.has(contact.id))
        .map((contact) => contact.name)
        .filter(Boolean) || []
  const payloadIds = useGeneralAttendance ? [] : Array.from(selectedContactIds)
  return { bookedContactIds: payloadIds, bookedOperativeNames: payloadNames }
}

export const FIRM: Firm = { id: 'sub-1', name: 'Steele Roofing', contacts: [{ id: 'C1', name: 'Sam Steele' }, { id: 'c2', name: 'Ann Steele' }, { id: 'c3', name: '' }, { id: 'c4', name: 'Sam Steele' }] }
export const CONTACT_PICKS = [[], ['C1'], ['c2', 'C1'], ['c3'], ['gone'], ['c1'], ['c4', 'C1', 'gone']]

// ─── P20: annual leave rows, the Team list and the calendar's colours ─────────

type LeaveRow = { id: string; status: string; startDate: Date; endDate: Date; timeSlot: string; cancellationRequestedAt?: unknown; cancellationRequestedByUserId?: string }

/** `PersonalLeave.tsx` `upcoming`, `awaiting`, `declined` at 1.143.0 (`today` = midnight of the browser's day). */
export function wasLeaveLists(rows: LeaveRow[], today: Date, cancellationRequested: (row: LeaveRow) => boolean) {
  const byStart = (a: LeaveRow, b: LeaveRow) => a.startDate.getTime() - b.startDate.getTime()
  return {
    upcoming: rows.filter((booking) => booking.status !== 'rejected' && booking.endDate >= today).sort(byStart).map((row) => row.id),
    awaiting: rows.filter((booking) => booking.status === 'pending' || cancellationRequested(booking)).map((row) => row.id),
    declined: rows.filter((booking) => booking.status === 'rejected' && booking.endDate >= today).sort(byStart).map((row) => row.id),
  }
}

/** `PersonalLeave.tsx` `BookingCard`'s status word at 1.143.0. */
export function wasStatusLabel(booking: { status: string }, cancelling: boolean): string {
  return cancelling ? 'Cancellation pending' : booking.status === 'approved' ? 'Approved' : booking.status === 'pending' ? 'Awaiting approval' : 'Declined'
}

type TeamRow = { id: string; displayName: string; subtitle: string; tradeLabel: string; firstNameSort: string; surnameSort: string }

/** `OperativeAnnualLeaveManagement.tsx` `filteredPeople` and `sortAnnualLeavePeople` at 1.143.0. */
export function wasTeamRows(people: TeamRow[], tradeFilter: string, search: string, sortMode: 'firstName' | 'surname' | 'trade'): string[] {
  let rows = people
  if (tradeFilter) rows = rows.filter((p) => p.tradeLabel === tradeFilter)
  const q = search.trim().toLowerCase()
  if (q) {
    rows = rows.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        p.tradeLabel.toLowerCase().includes(q)
    )
  }
  rows = [...rows]
  switch (sortMode) {
    case 'firstName':
      rows.sort((a, b) => a.firstNameSort.localeCompare(b.firstNameSort, undefined, { sensitivity: 'base' }))
      break
    case 'surname':
      rows.sort((a, b) => a.surnameSort.localeCompare(b.surnameSort, undefined, { sensitivity: 'base' }))
      break
    case 'trade':
      rows.sort((a, b) => {
        const tradeCmp = a.tradeLabel.localeCompare(b.tradeLabel, undefined, { sensitivity: 'base' })
        if (tradeCmp !== 0) return tradeCmp
        return a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' })
      })
      break
  }
  return rows.map((row) => row.id)
}

export function wasTradeChoices(people: TeamRow[]): string[] {
  return Array.from(new Set(people.map((p) => p.tradeLabel).filter(Boolean))).sort()
}

const TEAM_MANY_AWAY_FILL = 'bg-blue-600'
const WEEKEND_FILL = 'bg-slate-100 text-slate-600'

/** `LeaveDayCalendar.tsx` `dayStyles` at 1.143.0. */
export function wasDayStyles(
  kind: string,
  opts: { inMonth: boolean; isSelected: boolean; isMultiSelected: boolean; todayDay: boolean; weekend: boolean; bankHoliday: boolean; teamCount?: number; teamPending?: boolean; teamSelected?: boolean }
): string {
  const { inMonth, isSelected, isMultiSelected, todayDay, weekend, bankHoliday, teamCount, teamPending, teamSelected } = opts
  const teamTone = teamCount === undefined ? undefined : teamCount >= 2 ? 'many' : teamCount === 1 ? 'one' : 'none'
  let cls =
    'relative flex h-12 w-full flex-col items-center justify-center rounded-lg text-base font-medium transition-all '
  if (!inMonth) return cls + 'cursor-default text-slate-300'
  if (todayDay) cls += 'ring-2 ring-slate-900 ring-offset-1 '
  if (teamSelected) cls += 'outline outline-2 outline-offset-2 outline-blue-600 '
  if (isSelected || isMultiSelected) {
    return cls + 'bg-blue-600 font-bold text-white shadow-xs'
  }
  const pendingRing = teamPending ? ' ring-2 ring-amber-400 ring-inset' : ''
  if (teamTone === 'one') {
    return teamPending
      ? cls + 'bg-amber-100 font-semibold text-amber-950 ring-2 ring-amber-400 ring-inset'
      : cls + 'bg-emerald-500 font-semibold text-emerald-950'
  }
  if (teamTone === 'many') return cls + `${TEAM_MANY_AWAY_FILL} font-semibold text-white${pendingRing}`
  if (bankHoliday) return cls + 'bg-violet-100 font-semibold text-violet-800'
  switch (kind) {
    case 'approvedFull':
      cls += 'bg-emerald-500 font-semibold text-white '
      break
    case 'approvedHalf':
      cls += 'bg-[linear-gradient(135deg,#10b981_50%,#a7f3d0_50%)] font-semibold text-slate-900 '
      break
    case 'pendingFull':
    case 'pendingHalf':
      cls += 'bg-amber-100 font-semibold text-amber-950 ring-2 ring-amber-400 ring-inset '
      break
    default:
      cls += weekend
        ? `${WEEKEND_FILL} `
        : 'cursor-pointer text-slate-700 hover:bg-slate-100 '
  }
  return cls
}
