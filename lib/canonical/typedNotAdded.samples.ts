/**
 * Contract cases of 1.201.0, from the walk through every page: a variation line typed but not added, the figure after the
 * leave days a person picks by the days' own leave year, and the first day of a new line on an earlier timesheet.
 */
import { holidayRequestNotice } from './bookingLeaveNotices'
import { partialSaveMessage } from './bookingSaveText'
import { leavePicksAfter, leavePicksSummary } from './leaveRequestCheck'
import { timesheetEntryStartDayKey } from './timesheetEntryDraft'
import { variationOpenLineMessage } from './variations'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

const full = (dayKey: string) => ({ dayKey, timeSlot: 'FULL DAY' })
/** 25 days a calendar year; 23.5 used up in 2026 and one day booked in 2027. */
export const LEAVE = {
  records: [
    { startDayKey: '2026-02-02', endDayKey: '2026-03-04', timeSlot: 'FULL DAY', status: 'approved' },
    { startDayKey: '2026-04-01', endDayKey: '2026-04-01', timeSlot: 'AM', status: 'approved' },
    { startDayKey: '2027-01-04', endDayKey: '2027-01-04', timeSlot: 'FULL DAY', status: 'pending' },
  ],
  balance: { annualLeaveEnabled: true, daysPerYear: 25, startMonth: 1, endMonth: 12, nonWorkingDayKeys: [], timeZone: 'Europe/London' },
  todayKey: '2026-12-27',
}

export function typedNotAddedCases(): Case[] {
  const out: Case[] = []
  const call = (fn: string, name: string, input: unknown, rule: (input: never) => unknown) =>
    out.push({ function: fn, name, input, expected: rule(input as never) })
  const list = (name: string, lines: unknown[]) =>
    out.push({ function: 'variationOpenLineMessage', name, input: null, args: [lines], expected: variationOpenLineMessage(lines as never) })

  list('a trade with its hours', [{ kind: 'labour', name: 'Electrician', hours: 8 }])
  list('a trade without hours yet', [{ kind: 'labour', name: 'Welder', hours: 0 }])
  list('a material', [{ kind: 'labour', name: '' }, { kind: 'material', name: ' Cable tray ' }])
  list('a custom item, then a sub contractor: the first', [{ kind: 'custom', name: 'Skip hire' }, { kind: 'subcontractor', name: 'Ace Ltd' }])
  list('a line that is there is being changed', [{ kind: 'labour', name: 'Electrician', hours: 12, editing: true }])
  list('a cost without a name yet', [{ kind: 'custom', name: '', typed: true }])
  list('nothing typed', [{ kind: 'labour', name: '', hours: 8 }, { kind: 'material', name: '  ' }])
  list('no lines', [])

  const picks = (name: string, days: unknown[], extra: object = {}) => call('leavePicksAfter', name, { ...LEAVE, picks: days, ...extra }, leavePicksAfter as never)
  picks('this year', [full('2026-12-29')])
  picks('next year: that year is named', [full('2027-02-01'), full('2027-02-02')])
  picks('both years', [full('2026-12-31'), full('2027-02-01')])
  picks('more than this year holds', [full('2026-12-29'), full('2026-12-30')])
  picks('no allowance: what is taken after', [full('2026-12-29')], { balance: { ...LEAVE.balance, annualLeaveEnabled: false } })
  picks('nothing picked', [])
  call('leavePicksSummary', 'the days picked alone', { picks: [full('2027-02-01'), { dayKey: '2027-02-02', timeSlot: 'PM' }] }, leavePicksSummary as never)

  const notice = { approverUserId: 'BOSS', holidayId: 'H1', requesterName: 'Ann Lee', startDayKey: '2026-12-29' }
  call('holidayRequestNotice', 'one day', { ...notice, endDayKey: '2026-12-29' }, holidayRequestNotice as never)
  call('holidayRequestNotice', 'two days', { ...notice, endDayKey: '2026-12-30' }, holidayRequestNotice as never)

  const dayKeys = Array.from({ length: 15 }, (_, index) => `2026-12-${String(index + 1).padStart(2, '0')}`)
  const start = (name: string, input: unknown) => call('timesheetEntryStartDayKey', name, input, timesheetEntryStartDayKey as never)
  start('today is on the sheet', { dayKeys, todayKey: '2026-12-12' })
  start('an earlier sheet: its last day', { dayKeys, todayKey: '2026-12-27' })
  start('a sheet that has not begun: its first day', { dayKeys, todayKey: '2026-11-30' })
  start('PAYE since the 10th: the last day that counts', { dayKeys: dayKeys.slice(0, 9), todayKey: '2026-12-12' })
  start('self-employed from the 10th, today before it: the first day that counts', { dayKeys: dayKeys.slice(9), todayKey: '2026-12-05' })
  start('no day counts: today', { dayKeys: [], todayKey: '2026-12-12' })
  out.push({
    function: 'partialSaveMessage',
    name: 'two reasons, one saved: never "nothing was saved"',
    input: null,
    args: ['Ben: Not replaced. Nothing was saved. Cy: Not read — nothing was saved.', ['Ann']],
    expected: partialSaveMessage('Ben: Not replaced. Nothing was saved. Cy: Not read — nothing was saved.', ['Ann']),
  })
  return out
}
