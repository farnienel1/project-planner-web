import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { useLeaveDecision } from './useLeaveDecision.ts'

const calendar = readFileSync('components/annual-leave/OperativeAnnualLeaveCalendar.tsx', 'utf8')
const hook = readFileSync('lib/annualLeave/useLeaveDecision.ts', 'utf8')

/** The hook's `decide`, taken out of a drawn screen. */
function decideOf(): (decision: Promise<void>) => Promise<void> {
  let decide: ((decision: Promise<void>) => Promise<void>) | null = null
  renderToStaticMarkup(
    createElement(function Screen() {
      decide = useLeaveDecision().decide
      return null
    })
  )
  assert.ok(decide)
  return decide
}

test('a leave step the database refuses is kept as words, never an error nobody catches', async () => {
  const decide = decideOf()
  await decide(Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })))
  await decide(Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' })))
  await decide(Promise.resolve())
  assert.match(hook, /const known = leaveDecisionErrorText\(error\)\s+setDecisionError\(known \?\? LEAVE_NOT_SAVED_MESSAGE\)\s+if \(known === null\) reportCaught\(error\)/)
})

test('booking, changing, approving, declining and removing leave for somebody all go through it', () => {
  for (const step of ['bookLeave()', 'confirmChange()', 'approveRequest()', 'declineRequest()', 'deleteAnnualLeave(pendingDelete)']) {
    assert.ok(calendar.includes(`onClick={() => decide(${step})}`), step)
  }
  for (const other of ['onClick={bookLeave}', 'onClick={confirmChange}', 'void deleteAnnualLeave(']) assert.ok(!calendar.includes(other), other)
})

test('the Remove question closes once the leave is removed, else stays and says why in its own window only', () => {
  const remove = calendar.slice(calendar.indexOf('const deleteAnnualLeave = async'), calendar.indexOf('const declineRequest = async'))
  const [saved, refused] = remove.split('} catch (error) {')
  assert.match(saved, /setPendingDelete\(null\)/)
  assert.doesNotMatch(refused, /setPendingDelete\(/)
  // One place at a time: the page when no question is open, the question's own window when it is.
  assert.equal(calendar.split('>{decisionError}<').length - 1, 2)
  assert.match(calendar, /\{decisionError && !pendingDelete \? \(/)
  const window = calendar.slice(calendar.indexOf('Remove annual leave?'))
  assert.match(window, /\{decisionError \? \(/)
  assert.match(window, /disabled=\{saving\}[^]{0,160}decide\(deleteAnnualLeave\(pendingDelete\)\)/)
  // Words about an earlier step are gone before the question opens.
  assert.match(calendar, /const askRemove = \(booking: HolidayBooking\) => \{\s+clearDecisionError\(\)\s+setPendingDelete\(booking\)/)
  assert.equal(calendar.match(/setPendingDelete\((?!null)/g)?.length, 1)
})
