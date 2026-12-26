/**
 * A booking or leave made on a computer whose zone is not the company's (rulebook §1). The picked cell is midnight on
 * the computer; what is stored and every check must use the company's midnight of that day. Before this, a computer
 * east of the company (Madrid or Sydney for a London company) saved and checked the day before.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import type { Booking, HolidayBooking, Operative, Project } from '../../types/index.ts'
import type { ManagerSiteBooking } from './managerSiteBookingUtils.ts'
import type { useHolidayStore } from '../stores/holidayStore.ts'
import { holidayRequestWriteFields, organizationOvertimeMultiplier } from '../canonical/index.ts'
import { getBookingForDay, getDayKindForBookings } from '../annualLeave/dayStatus.ts'
import { formatLeaveRange, leaveBookingYears } from '../annualLeave/formatLeaveDays.ts'
import { leaveDayBlockedReason } from '../annualLeave/leaveRequestDecision.ts'
import { countItemsOnDay, itemsOnDay } from '../../components/projects/features/featureUi.tsx'
import { subcontractorBookingCreateFields } from '../canonical/workDocumentReaders.ts'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone.ts'
import { organizationDayText, calendarDayKey, organizationMidnightOfCalendarDate } from '../orgTime/organizationWeek.ts'
import { dateFromDayKeyInZone, dayKeyInZone } from '../orgTime/zoneTime.ts'
import { dayKey, londonMidnight } from '../ios-parity/londonTime.ts'
import { detectOperativeClashes, formatClashSummary, isExactDuplicateBooking } from './bookingClashUtils.ts'
import { buildDraftPersonDayStates, isExactDuplicateManagerBooking } from './draftProjectBooking.ts'
import { isWeekendDate } from './bookingSlotRules.ts'
import { slotKey, type ScheduleDateSlot } from './scheduleUtils.ts'

const LONDON = 'Europe/London'
const MADRID = 'Europe/Madrid'
const NEW_YORK = 'America/New_York'
const SYDNEY = 'Australia/Sydney'

/** [computer, company, the computer's midnight is still the day before for the company] */
const PAIRS: Array<[string, string, boolean]> = [
  [MADRID, LONDON, true],
  [NEW_YORK, LONDON, false],
  [SYDNEY, LONDON, true],
  [LONDON, MADRID, false],
  [LONDON, NEW_YORK, true],
  [LONDON, SYDNEY, false],
]

/** A plain Tuesday, Christmas Eve, and the days each of the four zones changes its clocks. */
const DAYS = ['2026-11-24', '2026-12-24', '2026-03-08', '2026-03-29', '2026-04-05', '2026-10-04', '2026-10-25', '2026-11-01']

function onComputer<T>(computer: string, company: string, run: () => T): T {
  const before = process.env.TZ
  process.env.TZ = computer
  setActiveOrganizationTimeZone(company)
  try {
    return run()
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
    setActiveOrganizationTimeZone(null)
  }
}

/** The grid cell a person taps for `key`: midnight on the computer. */
function cell(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

const previous = (key: string) => new Date(Date.parse(`${key}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

function eachPair(run: (input: { computer: string; company: string; east: boolean; key: string; where: string }) => void) {
  for (const [computer, company, east] of PAIRS) {
    for (const key of DAYS) {
      onComputer(computer, company, () => run({ computer, company, east, key, where: `${computer} computer, ${company} company, ${key}` }))
    }
  }
}

test('a picked day is stored as the company midnight of that day, whatever the computer', () => {
  eachPair(({ company, east, key, where }) => {
    const picked = cell(key)
    const stored = organizationMidnightOfCalendarDate(picked, company)
    assert.equal(dayKeyInZone(stored, company), key, where)
    assert.equal(stored.getTime(), dateFromDayKeyInZone(key, company).getTime(), where)
    // The two staff booking stores normalise the date they are given to a company midnight: the day must survive that.
    assert.equal(dayKeyInZone(londonMidnight(stored, company), company), key, where)
    // What was stored before: the picked cell itself, a day out for a computer east of the company.
    assert.equal(dayKeyInZone(londonMidnight(picked, company), company), east ? previous(key) : key, where)
  })
})

test('a firm booking stores the company midnight, not midnight on the computer', () => {
  eachPair(({ company, key, where }) => {
    const written = subcontractorBookingCreateFields({
      id: 'S-1',
      subcontractorId: 'F-1',
      projectId: 'P-1',
      dateMs: organizationMidnightOfCalendarDate(cell(key), company).getTime(),
      timeSlot: 'FULL DAY',
      bookedBy: 'Office',
      createdAtMs: 1,
    } as Parameters<typeof subcontractorBookingCreateFields>[0])
    assert.equal(written.ok, true, where)
    if (!written.ok) return
    assert.equal(Number(written.fields.date), dateFromDayKeyInZone(key, company).getTime(), where)
  })
})

test('the staff form checks the picked day for clashes, leave and duplicates, and names it', () => {
  const op = { id: 'op-1', firstName: 'Ada', lastName: 'Site', email: 'ada@site.test' } as Operative
  const project = { id: 'P-OTHER', siteName: 'Other', jobNumber: 'J2' } as Project
  eachPair(({ company, key, where }) => {
    const slot: ScheduleDateSlot = { date: cell(key), slot: 'FULL DAY' }
    const at = (day: string) => dateFromDayKeyInZone(day, company)
    const labour = (id: string, day: string) =>
      ({ id, operativeId: 'op-1', projectId: 'P-OTHER', date: at(day), timeSlot: 'FULL DAY', bookedBy: 'x', status: 'Confirmed' }) as Booking
    const manager = (id: string, day: string) =>
      ({ id, userId: 'u-1', locationType: 'project', locationId: 'P-OTHER', date: at(day), timeSlot: 'FULL DAY' }) as ManagerSiteBooking
    const leave = (id: string, day: string) =>
      ({ id, operativeId: 'op-1', startDate: at(day), endDate: at(day), startDayKey: day, endDayKey: day, dayKeyTimeZone: company, status: 'approved', timeSlot: 'FULL DAY' }) as HolidayBooking
    const before = previous(key)

    const clashes = detectOperativeClashes({
      operativeIds: ['op-1'], slots: [slot], bookings: [labour('B-DAY', key), labour('B-BEFORE', before)], operatives: [op], projects: [project], timeZone: company,
    })
    assert.deepEqual(clashes.map((clash) => clash.existingBookingId), ['B-DAY'], where)
    assert.match(formatClashSummary(clashes), new RegExp(`^${Number(key.slice(8))} `), where)

    const state = (extra: Partial<Parameters<typeof buildDraftPersonDayStates>[0]>, kind: 'operative' | 'manager' = 'operative') =>
      buildDraftPersonDayStates({
        person: { id: kind === 'operative' ? 'op-1' : 'u-1', kind, name: 'Ada Site', email: 'ada@site.test', badge: '' },
        slots: [slot], bookings: [], managerSiteBookings: [], operatives: [op], projects: [project], currentProjectId: 'P-1', timeZone: company, ...extra,
      })
    const cellKey = slotKey(slot.date)
    assert.equal(state({ holidays: [leave('H', key)] }).dayStates[cellKey], 'clash_pending', where)
    assert.equal(state({ holidays: [leave('H', before)] }).dayStates[cellKey], 'free', where)
    const managerDay = state({ managerSiteBookings: [manager('M-DAY', key), manager('M-BEFORE', before)] }, 'manager')
    assert.deepEqual(managerDay.clashByDay[cellKey]?.map((clash) => clash.existingBookingId), ['M-DAY'], where)
    assert.match(formatClashSummary(managerDay.clashByDay[cellKey]), new RegExp(`^${Number(key.slice(8))} `), where)

    assert.equal(isExactDuplicateBooking([labour('B', key)], 'P-OTHER', 'op-1', slot, { timeZone: company }), true, where)
    assert.equal(isExactDuplicateBooking([labour('B', before)], 'P-OTHER', 'op-1', slot, { timeZone: company }), false, where)
    assert.equal(isExactDuplicateManagerBooking([manager('M', key)], 'P-OTHER', 'u-1', slot, { timeZone: company }), true, where)
    assert.equal(isExactDuplicateManagerBooking([manager('M', before)], 'P-OTHER', 'u-1', slot, { timeZone: company }), false, where)
  })
})

test('the overtime rate and the weekend rule are read on the picked day', () => {
  eachPair(({ company, east, key, where }) => {
    // The company's rate goes up on the picked day, so asking about the day before gives the old rate.
    const organization = {
      payrollTimePolicy: { weekdayOutsideStandardMultiplier: 1.5 },
      payrollTimePolicyScheduled: { policy: { weekdayOutsideStandardMultiplier: 3 }, effectiveFrom: key },
    } as Parameters<typeof organizationOvertimeMultiplier>[0]
    const picked = cell(key)
    const rate = (day: string) => organizationOvertimeMultiplier(organization, day, company)
    if (key === '2026-11-24' || key === '2026-12-24') assert.deepEqual([rate(previous(key)), rate(key)], [1.5, 3], where)
    assert.equal(rate(calendarDayKey(picked)), rate(key), where)
    // The day the form asked about before.
    assert.equal(rate(dayKeyInZone(picked, company)), rate(east ? previous(key) : key), where)
  })
  // Monday 23 Nov on a Madrid or Sydney computer was read as Sunday; bookingSlotRules reads the open company (London).
  for (const computer of [MADRID, SYDNEY]) {
    onComputer(computer, LONDON, () => {
      assert.equal(isWeekendDate(organizationMidnightOfCalendarDate(cell('2026-11-23'))), false)
      assert.equal(isWeekendDate(cell('2026-11-23')), true)
    })
  }
})

test('company and computer in one zone: every day of the year is stored and checked exactly as before', () => {
  for (const zone of [LONDON, MADRID, NEW_YORK, SYDNEY]) {
    onComputer(zone, zone, () => {
      for (let i = 0; i < 365; i += 1) {
        const picked = new Date(2026, 0, 1 + i)
        const stored = organizationMidnightOfCalendarDate(picked)
        // Before: the firm form stored the cell itself; the staff stores stored `londonMidnight(cell)`.
        assert.equal(stored.getTime(), picked.getTime())
        assert.equal(londonMidnight(stored).getTime(), londonMidnight(picked).getTime())
        // Before: every check asked `dayKey(cell)`.
        assert.equal(calendarDayKey(picked), dayKey(picked))
      }
    })
  }
})

type CreateRequests = ReturnType<typeof useHolidayStore.getState>['createRequests']
/** Fails the type check when the zone becomes optional again (the argument count would be 2 or 3). */
const zoneIsRequired: 2 extends Parameters<CreateRequests>['length'] ? false : true = true

test('leave booked by day key is stored on that day for the company; without the zone it was London midnight', () => {
  assert.equal(zoneIsRequired, true)
  const write = (timeZone?: string) =>
    holidayRequestWriteFields({ id: 'H-1', organizationId: 'O', userId: 'U', startDayKey: '2026-12-24', endDayKey: '2026-12-24', timeSlot: 'AM', status: 'approved', approvedByUserId: 'A', timeZone })
  for (const zone of [LONDON, MADRID, NEW_YORK, SYDNEY]) {
    const fields = write(zone)
    assert.equal(fields && dayKeyInZone(new Date(fields.startDateMs), zone), '2026-12-24', zone)
    assert.equal(fields && dayKeyInZone(new Date(fields.endDateMs), zone), '2026-12-24', zone)
  }
  const forgotten = write()
  assert.equal(forgotten && dayKeyInZone(new Date(forgotten.startDateMs), NEW_YORK), '2026-12-23')
})

test('the leave calendars mark a stored day on its own square, whatever the computer', () => {
  eachPair(({ company, key, where }) => {
    const fields = holidayRequestWriteFields({ id: 'H-1', organizationId: 'O', userId: 'U', startDayKey: key, endDayKey: key, timeSlot: 'FULL DAY', status: 'approved', approvedByUserId: 'A', timeZone: company })
    assert.ok(fields, where)
    const leave = { id: 'H-1', userId: 'U', startDate: new Date(fields.startDateMs), endDate: new Date(fields.endDateMs), timeSlot: 'FULL DAY', status: 'approved' } as unknown as HolidayBooking
    const marked = [-1, 0, 1].map((step) => {
      const day = cell(key)
      day.setDate(day.getDate() + step)
      return [getDayKindForBookings(day, [leave]), getBookingForDay(day, [leave], 'approved')?.id ?? null]
    })
    assert.deepEqual(marked, [['none', null], ['approvedFull', 'H-1'], ['none', null]], where)
  })
})

test('leave can be booked on the company days Monday to Friday, whichever computer taps them', () => {
  eachPair(({ key, where }) => {
    for (let step = 0; step < 7; step += 1) {
      const day = cell(key)
      day.setDate(day.getDate() + step)
      const weekend = day.getDay() === 0 || day.getDay() === 6
      assert.equal(leaveDayBlockedReason(day, false) != null, weekend, `${where} +${step}`)
      assert.ok(leaveDayBlockedReason(day, true), 'a bank holiday is refused on any day')
    }
  })
})

test('a leave row names the days that were stored, whatever the computer', () => {
  const leave = (company: string, startDayKey: string, endDayKey: string) => {
    const fields = holidayRequestWriteFields({ id: 'H-1', organizationId: 'O', userId: 'U', startDayKey, endDayKey, timeSlot: 'FULL DAY', status: 'approved', approvedByUserId: 'A', timeZone: company })
    assert.ok(fields)
    return { id: 'H-1', userId: 'U', startDate: new Date(fields.startDateMs), endDate: new Date(fields.endDateMs), timeSlot: 'FULL DAY', status: 'approved' } as unknown as HolidayBooking
  }
  for (const [computer, company] of PAIRS) {
    onComputer(computer, company, () => {
      const where = `${computer} computer, ${company} company`
      assert.equal(formatLeaveRange(leave(company, '2026-12-07', '2026-12-07'), null), 'Mon 7 Dec', where)
      assert.equal(formatLeaveRange(leave(company, '2026-12-07', '2026-12-11'), []), 'Mon 7 Dec – Fri 11 Dec · 5 days', where)
      assert.deepEqual(leaveBookingYears([leave(company, '2027-01-01', '2027-01-01')]), [2027], where)
    })
  }
})

test('a material line is saved on the picked day and listed under it, whatever the computer', () => {
  eachPair(({ company, key, where }) => {
    const picked = cell(key)
    assert.equal(dayKeyInZone(organizationMidnightOfCalendarDate(picked), company), key, where)
    // Stored on the company's midnight of its day (`materialLineFields`), or by an older app at another time of it.
    const midnight = { id: 'M-1', date: dateFromDayKeyInZone(key, company) }
    const evening = { id: 'M-2', date: new Date(midnight.date.getTime() + 20 * 3_600_000) }
    const shown = [-1, 0, 1].map((step) => {
      const day = cell(key)
      day.setDate(day.getDate() + step)
      return itemsOnDay([midnight, evening], day).map((item) => item.id)
    })
    assert.deepEqual(shown, [[], ['M-1', 'M-2'], []], where)
    assert.equal(countItemsOnDay([midnight, evening], picked), 2, where)
    // The order history names the same day.
    for (const line of [midnight, evening]) assert.equal(organizationDayText(line.date), key.split('-').reverse().join('/'), where)
  })
})

// MARK: - The screens

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

function screenFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const file = path.join(dir, name)
    if (statSync(path.join(ROOT, file)).isDirectory()) return screenFiles(file)
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [file] : []
  })
}

/** Every call of `names` in the screens: the file and its arguments' source. */
function callsOf(names: ReadonlySet<string>): Array<{ file: string; name: string; args: ts.Expression[]; source: ts.SourceFile }> {
  const found: Array<{ file: string; name: string; args: ts.Expression[]; source: ts.SourceFile }> = []
  for (const file of [...screenFiles('components'), ...screenFiles('app')]) {
    const text = readFileSync(path.join(ROOT, file), 'utf8')
    if (![...names].some((name) => text.includes(name))) continue
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && names.has(node.expression.text)) {
        found.push({ file, name: node.expression.text, args: [...node.arguments], source })
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return found
}

test('every screen that makes a booking passes a company midnight, never the picked cell', () => {
  const dates = callsOf(
    new Set(['createBooking', 'saveManagerSiteBooking', 'saveSubcontractorBookings', 'moveManagerSiteBookingIntoBookings', 'moveBookingIntoManagerSchedule'])
  ).map(({ file, args, source }) => {
    // The booking itself, or the list of days a sub contractor is booked for.
    const dateIn = (node: ts.Node): ts.PropertyAssignment | undefined =>
      ts.isPropertyAssignment(node) && /^date(Ms)?$/.test(node.name.getText(source)) ? node : ts.forEachChild(node, dateIn)
    const date = args.map(dateIn).find(Boolean)
    return `${path.basename(file)}: ${date?.initializer.getText(source)}`
  })
  // A new entry needs a look at where its date comes from: a day key or a stored booking is right as it is, a picked
  // cell goes through `organizationMidnightOfCalendarDate`.
  assert.deepEqual([...new Set(dates)].sort(), [
    'BookLabourFlowScreen.tsx: day', // dateFromDayKey(dateParam)
    'DailyOverviewBookingSheet.tsx: day', // the day shown, a company midnight
    'MyScheduleSelfBookingScreen.tsx: day', // targetDays()
    'ProjectScheduleWeekOverview.tsx: quickAdd.date', // set below
    'ScheduleOperativeForm.tsx: companyDay(slot.date)',
    'ScheduleSubcontractorForm.tsx: organizationMidnightOfCalendarDate(slot.date, organizationZoneOr()).getTime()',
  ])
  const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8')
  assert.match(read('components/projects/scheduling/ProjectScheduleWeekOverview.tsx'), /setQuickAdd\(\{ person: target, date: organizationMidnightOfCalendarDate\(date, organizationZoneOr\(\)\) \}\)/)
  assert.match(read('components/schedule/MyScheduleSelfBookingScreen.tsx'), /return picked\.map\(\(day\) => organizationMidnightOfCalendarDate\(day\)\)/)
  // Every other use of a picked cell in the two forms is its own day key or a label.
  for (const file of ['ScheduleOperativeForm', 'ScheduleSubcontractorForm', 'ScheduleBookingReviewStep', 'ScheduleSelectedDates']) {
    assert.doesNotMatch(read(`components/projects/scheduling/${file}.tsx`), /dayKeyInZone\((slot|entry|firstCustomSlot)\.date|(slot|entry)\.date\.getTime\(\),|ForDates?\(\[?entry\.date|date=\{entry\.date\}|dates\.push\(slot\.date\)/)
  }
})

test('every screen that books leave passes the company zone', () => {
  const calls = callsOf(new Set(['createRequests']))
  assert.deepEqual(calls.map(({ file, args, source }) => `${path.basename(file)}: ${args[2]?.getText(source)}`).sort(), [
    'OperativeAnnualLeaveCalendar.tsx: timeZone',
    'PersonalLeave.tsx: timeZone',
  ])
})

test('no screen asks the computer which day is today or past', () => {
  const asked = [...screenFiles('components'), ...screenFiles('app')].filter((file) => {
    const dateFns = readFileSync(path.join(ROOT, file), 'utf8').match(/import \{([^}]*)\} from 'date-fns'/)?.[1] ?? ''
    return /\b(isToday|isPast|isFuture|isTomorrow|isYesterday|isThisWeek)\b/.test(dateFns)
  })
  assert.deepEqual(asked.map((file) => path.basename(file)), [])
  const materials = readFileSync(path.join(ROOT, 'components/projects/features/ProjectMaterialsSection.tsx'), 'utf8')
  assert.match(materials, /useState\(\(\) => organizationTodayCalendarDate\(\)\)/)
  assert.deepEqual([...materials.matchAll(/(?:selectedDate|materialsDay)=\{(\w+)\}/g)].map((match) => match[1]), [
    'selectedDate', // the strip: which cell is picked
    'selectedDay', // Add: the company midnight the line is saved on
    'selectedDay', // Edit
    'selectedDay', // the send
  ])
})
