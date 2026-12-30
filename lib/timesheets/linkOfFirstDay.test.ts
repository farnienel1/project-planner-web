/**
 * Rulebook 1.201.0 §4.5: a notification about a timesheet carries the first day of its run only. Which run that is, the
 * stored sheet says: after a change of the payment run setting it opened the present setting's run around that day, an
 * empty week somebody could sign.
 */
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { readFileSync } from 'node:fs'
import Module from 'node:module'
import { paymentRunHistoryAfterChange } from '../canonical/index.ts'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone.ts'
import { dateFromDayKeyInZone } from '../orgTime/zoneTime.ts'
import { DEFAULT_INVOICING } from '../settings/organizationSettings.ts'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, unreadable } from '../testing/firestoreFake.ts'
import { listSelectablePayPeriods, payRunOfFirstDay } from './paymentRunCopy.ts'

const { storedSheetOfFirstDay } = loadWithFakeFirestore<typeof import('./timesheetStorage.ts')>('../timesheets/timesheetStorage.ts')

const ORG = 'org'
const weeks = { ...DEFAULT_INVOICING, paymentRunMode: 'recurring_timeframe' as const, recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday' }
const invoicing = {
  ...weeks,
  paymentRunHistory: paymentRunHistoryAfterChange({
    previous: { paymentRunMode: 'date_ranges', ranges: [{ startDay: 1, endDay: 15 }, { startDay: 16, endDay: 31 }] },
    next: { paymentRunMode: 'recurring_timeframe', recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday' },
    recordedAtDayKey: '2026-02-10',
  }),
} as unknown as typeof DEFAULT_INVOICING

const at = (day: string, zone: string) => dateFromDayKeyInZone(day, zone)
/** A sheet as the apps store it, under the id of `userId`; `idZone` another zone than the company's: a phone abroad. */
const sheet = (userId: string, start: string, end: string | null, zone: string, extra: object = {}, idZone = zone) => ({
  [`organizations/${ORG}/settings/timesheet_${userId}_${at(start, idZone).getTime() / 1000}`]: {
    userId,
    weekStart: FakeTimestamp.fromDate(at(start, zone)),
    ...(end ? { weekEnd: FakeTimestamp.fromDate(at(end, zone)) } : {}),
    operativeSignedAt: FakeTimestamp.fromDate(at('2026-02-16', zone)),
    operativeSignedByName: 'Jo Smith',
    ...extra,
  },
})
const dayOf = (date: Date, zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
async function opened(startDayKey: string, zone: string, own: boolean, ownerUserIds = ['jo'], endDayKey: string | null = null) {
  const stored = await storedSheetOfFirstDay({ organizationId: ORG, userId: 'jo', startDayKey, timeZone: zone, ownerUserIds, own })
  const runs = listSelectablePayPeriods(invoicing, at('2026-06-16', zone), 120, zone)
  const run = payRunOfFirstDay({ startDayKey, endDayKey, stored, runs, invoicing, timeZone: zone })
  return `${dayOf(run.start, zone)}|${dayOf(run.end, zone)}`
}

type Hooks = typeof import('../../components/timesheets/useStoredSheetOfFirstDay.ts')
type Asked = NonNullable<Parameters<Hooks['useStoredSheetOfFirstDay']>[0]>
/** What React keeps of the page the hooks run on. */
const kept = { slots: [] as unknown[], at: 0, effects: [] as Array<() => void> }
const react = {
  useState: (initial: unknown) => {
    const { slots } = kept
    const slot = kept.at++
    if (!(slot in slots)) slots[slot] = initial
    return [slots[slot], (next: unknown) => { slots[slot] = typeof next === 'function' ? next(slots[slot]) : next }]
  },
  useCallback: (run: unknown) => (kept.at++, run),
  useEffect: (run: () => (() => void) | void, deps: unknown[]) => {
    const { slots } = kept
    const slot = kept.at++
    const held = slots[slot] as { deps: unknown[]; stop: (() => void) | void } | undefined
    if (held?.deps.every((value, index) => Object.is(value, deps[index]))) return
    kept.effects.push(() => {
      held?.stop?.()
      slots[slot] = { deps, stop: run() }
    })
  },
}
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
const realLoad = loader._load
loader._load = function (request: string, ...rest: unknown[]) {
  return request === 'react' ? react : realLoad.call(this, request, ...rest)
}
const hooks = loadWithFakeFirestore<Hooks>('../../components/timesheets/useStoredSheetOfFirstDay.ts')
loader._load = realLoad
/** The page's own hooks on a page of their own, with React's played by hand: `render` is one render, `settled` waits for the answers. */
function hooksOnTheirOwn() {
  kept.slots = []
  return {
    render: <T,>(page: (from: Hooks) => T): T => {
      kept.at = 0
      kept.effects = []
      const out = page(hooks)
      for (const run of kept.effects) run()
      return out
    },
    settled: () => new Promise((done) => setTimeout(done, 30)),
  }
}

beforeEach(() => {
  resetFirestore({})
  signInAs('jo')
})
after(() => setActiveOrganizationTimeZone(null))

test('half months made weeks on 10 February: a link to the sheet of 1 to 15 February opens that sheet', async () => {
  for (const zone of ['Europe/London', 'America/New_York', 'Australia/Sydney']) {
    setActiveOrganizationTimeZone(zone)
    for (const own of [true, false]) {
      resetFirestore(sheet('jo', '2026-02-01', '2026-02-15', zone))
      assert.equal(await opened('2026-02-01', zone, own), '2026-02-01|2026-02-15', `${zone} ${own}`)
      resetFirestore(sheet('jo-old', '2026-02-01', '2026-02-15', zone))
      assert.equal(await opened('2026-02-01', zone, own, ['jo', 'jo-old']), '2026-02-01|2026-02-15', `${zone} ${own}, filed under a login from before`)
      resetFirestore(sheet('jo', '2026-02-01', '2026-02-15', zone, {}, 'Asia/Tokyo'))
      assert.equal(await opened('2026-02-01', zone, own), '2026-02-01|2026-02-15', `${zone} ${own}, filed by a phone abroad`)
    }
  }
})

test('the stored sheet also wins over a listed run with the same first day', async () => {
  setActiveOrganizationTimeZone('Europe/London')
  resetFirestore(sheet('jo', '2026-02-16', '2026-02-28', 'Europe/London'))
  assert.equal(await opened('2026-02-16', 'Europe/London', true), '2026-02-16|2026-02-28', 'not the week of 16 February')
  resetFirestore({})
  assert.equal(await opened('2026-02-16', 'Europe/London', true), '2026-02-16|2026-02-22', 'the listed week')
})

test('without a stored sheet the link opens the run of the list; a sheet without its last day keeps its first day', async () => {
  setActiveOrganizationTimeZone('Europe/London')
  assert.equal(await opened('2026-02-01', 'Europe/London', true), '2026-02-01|2026-02-01', '1.204.0: 26 to 31 January are on the run that had ended')
  resetFirestore(sheet('jo', '2026-02-04', null, 'Europe/London'))
  assert.equal(await opened('2026-02-04', 'Europe/London', true), '2026-02-04|2026-02-08')
})

test('a link with both days opens the stored sheet of its first day; without one, its own days', async () => {
  const both = (end: string) => opened('2026-02-01', 'Europe/London', false, ['jo'], end)
  setActiveOrganizationTimeZone('Europe/London')
  resetFirestore(sheet('jo', '2026-02-01', '2026-02-10', 'Europe/London'))
  assert.equal(await both('2026-02-15'), '2026-02-01|2026-02-10', 'the run of the present setting is not opened over it')
  assert.equal(await both('2026-02-10'), '2026-02-01|2026-02-10')
  for (const end of [null, '2026-02-01']) {
    resetFirestore(sheet('jo', '2026-02-01', end, 'Europe/London'))
    assert.equal(await both('2026-02-15'), '2026-02-01|2026-02-15', 'a sheet that does not say its last day')
  }
  resetFirestore({})
  assert.equal(await both('2026-02-15'), '2026-02-01|2026-02-15')
  const hub = readFileSync(new URL('../../components/timesheets/TimesheetsHub.tsx', import.meta.url), 'utf8')
  assert.match(hub, /daysUnsure = !docParam && \(invoicing\.paymentRunHistory \?\? \[\]\)\.length > 0/, 'asked for where the setting was ever changed')
  assert.match(hub, /periodParam && \(!periodEndParam \|\| daysUnsure\)/)
  assert.match(hub, /payRunOfFirstDay\(\{ startDayKey, endDayKey: periodEndParam, stored,/)
})

test('a day that no sheet begins on: the sheet stored for the first day of the run around it opens', async () => {
  const zone = 'Europe/London'
  setActiveOrganizationTimeZone(zone)
  const openedFrom = async (startDayKey: string, stored: Record<string, object>, refusedDay?: string) => {
    resetFirestore(stored as never)
    if (refusedDay) unreadable.add(`organizations/${ORG}/settings/timesheet_jo_${at(refusedDay, zone).getTime() / 1000}`)
    const { render, settled } = hooksOnTheirOwn()
    const run = (day: string, sheetOfDay: { lastDayKey: string } | null) => payRunOfFirstDay({ startDayKey: day, stored: sheetOfDay, runs: [], invoicing, timeZone: zone })
    const page = () => render((from) => from.useStoredSheetOfLink({ organizationId: ORG, userId: 'jo', startDayKey, timeZone: zone, ownerUserIds: ['jo'], own: true }, dayOf(run(startDayKey, null).start, zone)))
    // The first answer the page is given: nothing is shown between the two questions.
    for (let wait = 0; page().status === 'loading' && wait < 200; wait += 1) await settled()
    const { status, sheet: found, startDayKey: day } = page()
    const shown = run((found && day) || startDayKey, found)
    return [status, `${dayOf(shown.start, zone)}|${dayOf(shown.end, zone)}`]
  }
  // The week of 4 February began on the 2nd; a sheet of the 2nd to the 15th is stored from an earlier setting.
  assert.deepEqual(await openedFrom('2026-02-04', sheet('jo', '2026-02-02', '2026-02-15', zone)), ['ready', '2026-02-02|2026-02-15'])
  assert.deepEqual(await openedFrom('2026-02-04', {}), ['ready', '2026-02-02|2026-02-08'])
  assert.deepEqual(await openedFrom('2026-02-02', {}), ['ready', '2026-02-02|2026-02-08'])
  assert.deepEqual(await openedFrom('2026-02-04', { ...sheet('jo', '2026-02-04', '2026-02-10', zone), ...sheet('jo', '2026-02-02', '2026-02-03', zone) }), ['ready', '2026-02-04|2026-02-10'], "the link's own day first")
  assert.equal((await openedFrom('2026-02-04', {}, '2026-02-02'))[0], 'failed', 'not read is no answer')
  const hub = readFileSync(new URL('../../components/timesheets/TimesheetsHub.tsx', import.meta.url), 'utf8')
  assert.match(hub, /useStoredSheetOfLink\([\s\S]{0,600}?: null,\s+openedDay,/)
  assert.match(hub, /openedRun\(\(linkStored && linkStoredDay\) \|\| periodParam, linkStored\)/)
})

test('people who load after the answer: the sheet under their earlier id is found, and the open page stays until then', async () => {
  const zone = 'Europe/London'
  const { render, settled } = hooksOnTheirOwn()
  const hook = (asked: Asked | null) => render((from) => from.useStoredSheetOfFirstDay(asked))
  const asked = (ownerUserIds: string[]) => ({ organizationId: ORG, userId: 'jo', startDayKey: '2026-02-01', timeZone: zone, ownerUserIds, own: false })
  resetFirestore(sheet('jo-old', '2026-02-01', '2026-02-10', zone))
  assert.equal(hook(asked(['jo'])).status, 'loading')
  await settled()
  assert.deepEqual([hook(asked(['jo'])).status, hook(asked(['jo'])).sheet], ['ready', null])
  assert.equal(hook(asked(['jo', 'jo-other'])).status, 'ready')
  unreadable.add(`organizations/${ORG}/settings`)
  await settled()
  assert.equal(hook(asked(['jo', 'jo-other'])).status, 'ready')
  unreadable.clear()
  assert.equal(hook(asked(['jo', 'jo-old'])).status, 'ready', 'the page that is open stays while it asks again')
  await settled()
  const found = hook(asked(['jo', 'jo-old']))
  assert.deepEqual([found.status, found.sheet?.lastDayKey], ['ready', '2026-02-10'])
  assert.equal(hook(asked(['jo'])).sheet?.lastDayKey, '2026-02-10', 'and is kept')
})

test('a people list that never answers is said after the usual wait, with Retry', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { render } = hooksOnTheirOwn()
  const page = (waitsFor: string | null) => render((from) => from.useStoredSheetOfLink(null, null, waitsFor)).status
  assert.equal(page('org|0'), 'loading')
  t.mock.timers.tick(7_999)
  assert.equal(page('org|0'), 'loading')
  t.mock.timers.tick(1)
  assert.equal(page('org|0'), 'failed')
  assert.equal(page('org|1'), 'loading', 'Retry waits again')
  t.mock.timers.tick(8_000)
  assert.equal(page('org|1'), 'failed')
  assert.equal(page(null), 'ready', 'the list came after all')
  const hub = readFileSync(new URL('../../components/timesheets/TimesheetsHub.tsx', import.meta.url), 'utf8')
  assert.match(hub, /openedDay,\s+linkWaits \? `\$\{organization\?\.id \?\? ''\}\|\$\{inputsAttempt\}` : null\s+\)/)
  assert.match(hub, /const retryLink = \(\) => \{\s+if \(!linkWaits\) return linkSheet\.retry\(\)\s+setInputsAttempt\([\s\S]{0,200}?loadUsers\(organization\.id, \{ force: true \}\)/)
  assert.equal(hub.match(/onRetry=\{retryLink\}/g)?.length, 2)
})

test('a sheet that could not be read is no answer, and the page waits for the answer', async () => {
  setActiveOrganizationTimeZone('Europe/London')
  resetFirestore(sheet('jo', '2026-02-01', '2026-02-15', 'Europe/London'))
  unreadable.add(`organizations/${ORG}/settings/timesheet_jo_${at('2026-02-01', 'Europe/London').getTime() / 1000}`)
  await assert.rejects(opened('2026-02-01', 'Europe/London', true))
  const hub = readFileSync(new URL('../../components/timesheets/TimesheetsHub.tsx', import.meta.url), 'utf8')
  assert.equal(hub.match(/linkStatus !== 'ready' \? \(\s*<LinkSheetNotice/g)?.length, 2, 'both timesheet pages stand behind the answer')
})
