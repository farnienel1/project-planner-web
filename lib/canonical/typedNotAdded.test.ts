import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as rules from '.'
import { LEAVE, typedNotAddedCases } from './typedNotAdded.samples'

const answer = (fn: string, name: string) => typedNotAddedCases().find((row) => row.function === fn && row.name.startsWith(name))?.expected

test('1.201.0 §22: Save of a variation names the line that was typed but not added', () => {
  assert.equal(answer('variationOpenLineMessage', 'a trade with'), 'The labour line (Electrician, 8 hrs) is not added yet. Add it or clear it first.')
  assert.equal(answer('variationOpenLineMessage', 'a material'), 'The material (Cable tray) is not added yet. Add it or clear it first.')
  assert.equal(answer('variationOpenLineMessage', 'a line that'), 'The change to the labour line (Electrician) is not saved yet. Update it or cancel it first.')
  assert.equal(answer('variationOpenLineMessage', 'a cost'), 'The custom item is not added yet. Add it or clear it first.')
  assert.equal(answer('variationOpenLineMessage', 'nothing'), null)
  for (const bad of [null, undefined, [null], [{ kind: 'other', name: 'x' }]]) assert.equal(rules.variationOpenLineMessage(bad as never), null)
})

test('1.201.0 §9: days picked for next year are taken from next year, never from this year', () => {
  assert.deepEqual(answer('leavePicksAfter', 'next year'), { hasAllowance: true, text: '22 in Jan 2027 – Dec 2027', over: false })
  assert.deepEqual(answer('leavePicksAfter', 'both'), { hasAllowance: true, text: '0.5 in Jan 2026 – Dec 2026, 23 in Jan 2027 – Dec 2027', over: false })
  assert.deepEqual(answer('leavePicksAfter', 'more than'), { hasAllowance: true, text: '-0.5', over: true })
  assert.deepEqual(answer('leavePicksAfter', 'no allowance'), { hasAllowance: false, text: '24.5', over: false })
})

test('1.201.0 §9: the figure and the warning are the same sum: red exactly where the warning stands', () => {
  const day = (dayKey: string) => ({ dayKey, timeSlot: 'FULL DAY' })
  const all = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-02-01', '2027-02-02', '2027-02-03']
  for (let mask = 1; mask < 2 ** all.length; mask += 1) {
    const picks = all.filter((_, index) => mask & (2 ** index)).map(day)
    for (const daysPerYear of [0, 24.5, 25, 26.5]) {
      const input = { ...LEAVE, picks, balance: { ...LEAVE.balance, daysPerYear } } as never
      assert.equal(rules.leavePicksAfter(input).over, rules.leaveRequestCheck(input).warning !== null, `${daysPerYear} ${picks.map((pick) => pick.dayKey)}`)
    }
  }
})

test('1.201.0 §12: a leave request for one day names the day once, its row id is unchanged', () => {
  const one = answer('holidayRequestNotice', 'one day') as { message: string }
  assert.equal(one.message, 'Ann Lee requested annual leave for 29 Dec 2026. Tap to review.')
  assert.equal((answer('holidayRequestNotice', 'two days') as { message: string }).message, 'Ann Lee requested annual leave 29 Dec 2026 – 30 Dec 2026. Tap to review.')
})

test('1.201.0 §8: a new line on an earlier timesheet starts on a day of that sheet', () => {
  assert.equal(answer('timesheetEntryStartDayKey', 'today'), '2026-12-12')
  assert.equal(answer('timesheetEntryStartDayKey', 'an earlier'), '2026-12-15')
  assert.equal(answer('timesheetEntryStartDayKey', 'a sheet that'), '2026-12-01')
  // A PAYE day pays nothing on a timesheet: only the days that count for the person are offered.
  assert.equal(answer('timesheetEntryStartDayKey', 'PAYE since'), '2026-12-09')
  assert.equal(answer('timesheetEntryStartDayKey', 'self-employed from'), '2026-12-10')
  assert.equal(answer('timesheetEntryStartDayKey', 'no day'), '2026-12-12')
  assert.equal(rules.timesheetEntryStartDayKey({ todayKey: '2026-12-12', dayKeys: null }), '2026-12-12')
})

test('1.201.0: the words the pages show are the rulebook\'s, and the old ones are gone', () => {
  const page = (path: string) => readFileSync(path, 'utf8')
  assert.equal(rules.TIMESHEET_DOCUMENT_NOTES_TITLE, 'Notes')
  assert.equal(rules.NO_PROJECT_HOURS_TEXT, "No project hours to list. PAYE people's normal days are not listed.")
  // The person's own signed-off sheet says whom to ask once, at the top (`timesheetCorrectionOption`): the sentence about
  // the manager's page is on the manager's side only.
  const sheet = page('components/timesheets/TimesheetPeriodPage.tsx')
  assert.equal(sheet.split('{SIGNED_OFF_EDIT_NOTE}').length, 2)
  assert.ok(sheet.indexOf('{SIGNED_OFF_EDIT_NOTE}') > sheet.indexOf("mode === 'review'", sheet.indexOf('{fullyApproved ? (')))
  assert.match(sheet, /timesheetEntryStartDayKey\(\{ todayKey: [^}]+, dayKeys: sheetDays \}\)/)
  assert.match(page('components/variations/NewVariationSheet.tsx'), /if \(openLineMessage\) return;/)
  assert.match(page('components/variations/NewVariationSheet.tsx'), /if \(saveStopped && !openLineMessage\) setSaveStopped\(false\);/)
  assert.equal(answer('partialSaveMessage', 'two reasons'), 'Ben: Not replaced. Cy: Not read. Already saved: Ann. The rest were not saved.')
  assert.match(page('components/annual-leave/PersonalLeave.tsx'), /userLeavePicksAfter\(/)
  assert.doesNotMatch(page('lib/timesheets/timesheetExport.ts'), /exported from Operative Timesheets/)
})
