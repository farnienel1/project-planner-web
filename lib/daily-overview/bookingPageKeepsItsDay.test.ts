/**
 * Found in the review of the iPhone's launch version, 26 Dec: Daily Overview follows midnight, and an open booking page took
 * its day from the page behind it. Somebody who ticked people, put the screen away and pressed Confirm the next day booked
 * the next day. A booking page keeps the day it was opened for.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const source = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8')

test('Daily Overview: Book labour and a booking opened for editing keep their day while the page behind moves on', () => {
  const screen = source('components/daily-overview/DailyOverviewScreen.tsx')
  assert.match(screen, /setDay\(\(current\) => \(dayKey\(current\) === previous/, 'the page itself follows midnight')
  assert.match(screen, /<BookLabourFlowScreen date=\{bookLabourDate\}/)
  assert.match(screen, /<DailyOverviewBookingSheet row=\{editing\.row\} day=\{editing\.day\}/)
  assert.equal(screen.match(/setBookLabourDate\(dateParam\)/g)?.length, 3, 'every button opens it for the day shown at the press')
})

test('Book labour with no day in the address is for the day it was opened on', () => {
  const flow = source('components/book-labour/BookLabourFlowScreen.tsx')
  assert.match(flow, /const \[openedAt\] = useState\(\(\) => new Date\(\)\)/)
  assert.match(flow, /searchParams\.get\('date'\) \|\| dayKey\(openedAt\)/)
  assert.doesNotMatch(flow, /dayKey\(new Date\(\)\)/)
})

test('Several people booked together: a refusal keeps the page open and names the person', () => {
  const flow = source('components/book-labour/BookLabourFlowScreen.tsx')
  const save = flow.slice(flow.indexOf('async function savePartyBookings'), flow.indexOf('function onSelectProject'))
  const refused = save.slice(save.indexOf('} catch (error) {'))
  assert.match(refused, /activeParty\.length > 1 && booking \? `\$\{booking\.displayName\}: ` : ''/)
  assert.match(refused, /partialSaveMessage\(.*savedNames\)/, 'and says who was saved')
  assert.doesNotMatch(refused, /closeFlow\(\)/)
  // The next press is for the rest: who this page saved for the same request is not checked, asked about or booked again.
  assert.match(save, /const people = activeParty\.filter\(\(person\) => .*!savedHere\.has\(savedKey\(person\)\)\)/)
  assert.equal(save.match(/savedHere\.add\(savedKey\(person\)\)/g)?.length, 2, 'a labour and a manager booking')
})

test("The job's schedule form: only the very booking it saved is left out at the next press", () => {
  const form = source('components/projects/scheduling/ScheduleOperativeForm.tsx')
  // The booking, not only the day: with other hours, another break or another rate the person is asked about again.
  assert.match(form, /JSON\.stringify\(\[personId, calendarDayKey\(slot\.date\), timeSlot, workStartTime, workEndTime, isBreakRemoved, rateFieldsFor\(slot\)\]\)/)
  assert.equal(form.match(/noteSaved\(person, slot\)/g)?.length, 2, 'a labour and a manager booking')
  assert.match(form, /savedHere: savedDaysHere,/)
  const listed = form.slice(form.indexOf('const slotsKey = slotsList'), form.indexOf('const holidaysKey'))
  assert.match(listed, /s\.isBreakRemoved === true, JSON\.stringify\(rateFieldsFor\(s\)\)/, 'the break and the rate re-list the people')
  // A ✓ given before the save does not count for a changed request.
  assert.match(form, /savedPeople\.has\(draft\.personId\) \? rebuilt : carryDayDecisions\(draft, rebuilt\)/)
})
