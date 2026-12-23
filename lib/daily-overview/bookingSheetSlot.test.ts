/**
 * Owner bug 23 Nov: the Daily Overview booking sheet offered custom hours only, so a weekday Full day could not be
 * chosen and saving a Full day booking turned it into Custom. The sheet now offers the rulebook's day slots
 * (`allowedTimeSlotsOnDay` via `slotOfferedOnDate`) and writes the slot chosen, as the scheduling Edit Booking sheet.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  sheetSlotChoiceFromRaw,
  sheetSlotOptions,
  sheetSlotSave,
  sheetTimeSlotWord,
} from './bookingSheetSlot'

// Organisation zone defaults to Europe/London. Tue 17 Nov 2026, Sat 21 Nov 2026.
const TUESDAY = new Date('2026-11-17T00:00:00Z')
const SATURDAY = new Date('2026-11-21T00:00:00Z')
const hours = { workStartTime: '07:00', workEndTime: '19:00', isBreakRemoved: true }

const values = (stored: Parameters<typeof sheetSlotOptions>[1], date: Date) =>
  sheetSlotOptions(date, stored).map((opt) => opt.value)

test('a weekday offers Full day and Custom; a stored Custom booking can be changed to Full day', () => {
  assert.deepEqual(values('CUSTOM', TUESDAY), ['FULL DAY', 'CUSTOM'])
  assert.deepEqual(values('FULL DAY', TUESDAY), ['FULL DAY', 'CUSTOM'])
})

test('Saturday and Sunday offer Custom only; a stored weekend Full day keeps its own slot', () => {
  assert.deepEqual(values('CUSTOM', SATURDAY), ['CUSTOM'])
  assert.deepEqual(values('FULL DAY', SATURDAY), ['FULL DAY', 'CUSTOM'])
})

test('a stored AM / PM keeps its own slot offered', () => {
  assert.deepEqual(values('AM', TUESDAY), ['AM', 'FULL DAY', 'CUSTOM'])
  assert.deepEqual(values('PM', TUESDAY), ['PM', 'FULL DAY', 'CUSTOM'])
})

test('the stored slot opens selected', () => {
  assert.equal(sheetSlotChoiceFromRaw('FULL DAY'), 'FULL DAY')
  assert.equal(sheetSlotChoiceFromRaw('FULL_DAY'), 'FULL DAY')
  assert.equal(sheetSlotChoiceFromRaw('CUSTOM_HOURS'), 'CUSTOM')
  assert.equal(sheetSlotChoiceFromRaw('Custom'), 'CUSTOM')
  assert.equal(sheetSlotChoiceFromRaw('AM'), 'AM')
  assert.equal(sheetSlotChoiceFromRaw('pm'), 'PM')
  assert.equal(sheetSlotChoiceFromRaw(undefined), 'FULL DAY')
  assert.equal(sheetSlotChoiceFromRaw('', { workStartTime: '08:00', workEndTime: '12:00' }), 'CUSTOM')
})

type Stored = NonNullable<Parameters<typeof sheetSlotSave>[0]['stored']>
const save = (choice: Parameters<typeof sheetSlotSave>[0]['choice'], collection: Stored['collection'], times: typeof hours, stored?: Stored, openedTimes?: { start: string; end: string }) =>
  sheetSlotSave({ choice, collection, times, stored, openedTimes })

test('Full day is written with its collection word, no clock times and no break removal', () => {
  const full = { timeSlot: 'FULL DAY', workStartTime: undefined, workEndTime: undefined, isBreakRemoved: false }
  assert.deepEqual(save('FULL DAY', 'bookings', hours), { shown: full, write: full, hoursChanged: true })
  assert.equal(save('FULL DAY', 'managerSiteBookings', hours).write.timeSlot, 'FULL_DAY')
})

test('Custom hours keep the times and the break toggle; AM / PM are written as stored', () => {
  assert.deepEqual(save('CUSTOM', 'bookings', hours).write, { timeSlot: 'CUSTOM_HOURS', ...hours })
  assert.equal(save('CUSTOM', 'managerSiteBookings', hours).write.timeSlot, 'CUSTOM_HOURS')
  assert.equal(sheetTimeSlotWord('AM', 'bookings'), 'AM')
  assert.equal(save('PM', 'managerSiteBookings', hours).write.workStartTime, undefined)
})

// Rulebook 1.160.0 (owner, 23 Dec): hours nobody changed are not written at all.
test('a Full day saved unchanged writes nothing about its hours and shows them as stored', () => {
  const stored: Stored = { collection: 'bookings', timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true }
  const opened = { workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true }
  const saved = save(sheetSlotChoiceFromRaw('FULL DAY', stored), 'bookings', opened, stored)
  assert.deepEqual(saved, { shown: { timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true }, write: {}, hoursChanged: false })
  // Moving to the manager schedule makes a new document, so the stored hours go with it.
  assert.deepEqual(save('FULL DAY', 'managerSiteBookings', opened, stored).write, { timeSlot: 'FULL_DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true })
  // The finish changed under Custom, then Full day again: a plain Full day, its times removed.
  assert.deepEqual(save('FULL DAY', 'bookings', { ...opened, workEndTime: '16:00', isBreakRemoved: false }, stored).write, { timeSlot: 'FULL DAY', workStartTime: undefined, workEndTime: undefined, isBreakRemoved: false })
})

test('every Edit booking screen on web saves the hours through sheetSlotSave, never a hard-coded slot', () => {
  const read = (path: string) => readFileSync(new URL(`../../components/${path}`, import.meta.url), 'utf8')
  for (const path of ['daily-overview/DailyOverviewBookingSheet.tsx', 'schedule/BookingEditSheet.tsx']) assert.match(read(path), /sheetSlotSave\(/, path)
  // The screens that save a manager schedule booking pass on only the hours the sheet gave (none when unchanged).
  for (const path of ['projects/scheduling/ProjectScheduleWeekOverview.tsx', 'schedule/MyScheduleSelfBookingScreen.tsx'])
    assert.match(read(path), /bookingHoursOfUpdates\(updates\)/, path)
  const sheet = readFileSync(new URL('../../components/daily-overview/DailyOverviewBookingSheet.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(sheet, /timeSlot:\s*'CUSTOM_HOURS'/)
  assert.doesNotMatch(sheet, /SlotFromRaw\('CUSTOM_HOURS'\)/)
  assert.match(sheet, /sheetSlotOptions\(/)
  // Picking a chip only picks the chip: the times and the break behind Custom stay as they were.
  assert.match(sheet, /onClick=\{\(\) => setSlot\(opt\.value\)\}/)
  assert.match(read('schedule/BookingEditSheet.tsx'), /onChange=\{\(e\) => setSlot\(e\.target\.value as ScheduleSlotChoice\)\}/)
})

// Review of w-do-fullday (1): a slot word the sheet does not offer is never read as Full day over stored times.
test('a stored Evening / Overtime booking with clock times opens as Custom and is kept exactly as stored', () => {
  const times = { workStartTime: '18:00', workEndTime: '22:00', isBreakRemoved: true }
  assert.equal(sheetSlotChoiceFromRaw('Evening', times), 'CUSTOM')
  assert.equal(sheetSlotChoiceFromRaw('OVERTIME', times), 'CUSTOM')
  const stored: Stored = { collection: 'bookings', timeSlot: 'Evening', ...times }
  assert.deepEqual(save('CUSTOM', 'bookings', times, stored), { shown: { timeSlot: 'Evening', ...times }, write: {}, hoursChanged: false })
  // Hours changed on screen: written as custom hours with the new times.
  assert.deepEqual(save('CUSTOM', 'bookings', { ...times, workStartTime: '17:00' }, stored).write, { timeSlot: 'CUSTOM_HOURS', ...times, workStartTime: '17:00' })
  // Moved to the other collection: that collection's own word.
  assert.equal(save('CUSTOM', 'managerSiteBookings', times, stored).write.timeSlot, 'CUSTOM_HOURS')
  // The person picks Full day on purpose: Full day, no clock times.
  assert.deepEqual(save('FULL DAY', 'bookings', times, stored).write, { timeSlot: 'FULL DAY', workStartTime: undefined, workEndTime: undefined, isBreakRemoved: false })
})

test('a stored slot word with no clock times saved unchanged is not written, never becomes Full day', () => {
  const opened = { start: '07:00', end: '19:00' }
  const stored: Stored = { collection: 'managerSiteBookings', timeSlot: 'Overtime', isBreakRemoved: false }
  assert.equal(sheetSlotChoiceFromRaw('Overtime'), 'FULL DAY')
  assert.deepEqual(save('FULL DAY', 'managerSiteBookings', { workStartTime: '07:00', workEndTime: '19:00', isBreakRemoved: false }, stored, opened), {
    shown: { timeSlot: 'Overtime', workStartTime: undefined, workEndTime: undefined, isBreakRemoved: false }, write: {}, hoursChanged: false,
  })
})

// Review of w-do-fullday (2): a labour row passes the stored slot through (no Full day default).
test('a labour booking stored with no slot word but with clock times opens the sheet as Custom', async () => {
  const { buildDailyOverview } = await import('./buildDailyOverview.ts')
  const { dateFromDayKey } = await import('../ios-parity/londonTime.ts')
  const day = dateFromDayKey('2026-11-17')
  const model = buildDailyOverview({
    day,
    today: day,
    projects: [{ id: 'P1', jobNumber: 'J1', siteName: 'Site', jobType: 'CAT A' } as never],
    bookings: [
      { id: 'B1', operativeId: 'op', projectId: 'P1', date: day, timeSlot: '', workStartTime: '08:00', workEndTime: '12:00', status: 'Confirmed', bookedBy: 'a', createdAt: day, updatedAt: day },
      { id: 'B2', operativeId: 'op2', projectId: 'P1', date: day, timeSlot: 'FULL DAY', status: 'Confirmed', bookedBy: 'a', createdAt: day, updatedAt: day },
    ] as never,
    managerBookings: [],
    holidays: [],
    users: [],
    operatives: [],
  })
  const rows = model.projectCards.flatMap((card) => card.people)
  const noWord = rows.find((row) => row.bookingId === 'B1')
  const fullDay = rows.find((row) => row.bookingId === 'B2')
  assert.ok(noWord && fullDay)
  assert.equal(noWord.timeSlotRaw, undefined)
  assert.equal(sheetSlotChoiceFromRaw(noWord.timeSlotRaw, noWord), 'CUSTOM')
  assert.equal(fullDay.timeSlotRaw, 'FULL DAY')
  assert.equal(sheetSlotChoiceFromRaw(fullDay.timeSlotRaw, fullDay), 'FULL DAY')
})
