/** A company outside the UK opens every page on its own day and week, also after a refresh or from a link. */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createElement, Fragment, useState } from 'react'
import { renderToString } from 'react-dom/server'
import { setActiveOrganizationTimeZone } from './activeOrganizationZone.ts'
import { organizationCurrentWeekStart } from './organizationWeek.ts'
import { keepCompanyZone, pagesDrawnNext, usePagesDrawnInZone, type PagesDrawn } from './pagesDrawnInZone.ts'
import { dateFromDayKey, dayKey } from '../ios-parity/londonTime.ts'

const kept = new Map<string, string>()
;(globalThis as Record<string, unknown>).localStorage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
}
afterEach(() => {
  kept.clear()
  setActiveOrganizationTimeZone(null)
})

type Company = Parameters<typeof usePagesDrawnInZone>[0]
const company = (organizationId: string, countryCode?: string, error: string | null = null): Company => {
  setActiveOrganizationTimeZone(countryCode ? { GB: 'Europe/London', US: 'America/New_York', AU: 'Australia/Sydney' }[countryCode] : null)
  return { organizationId, data: countryCode ? { countryCode } : null, error }
}

/** As the pages do it: the day and the week are chosen when the page opens. */
function Page({ now, link }: { now: Date; link?: string }) {
  const [day] = useState(() => (link ? dateFromDayKey(link) : now))
  const [week] = useState(() => organizationCurrentWeekStart(null, now))
  return createElement('p', null, `${dayKey(day)} week ${week.getDate()}`)
}
function Gate(props: { company: Company; now: Date; link?: string }) {
  const zone = usePagesDrawnInZone(props.company)
  return zone ? createElement(Fragment, { key: zone }, createElement(Page, props)) : null
}
const drawn = (at: Company, now: string, link?: string) => renderToString(createElement(Gate, { company: at, now: new Date(now), link })).replace(/<!-- -->|<\/?p>/g, '')

test('New York in the evening: nothing is drawn before the company answers, then its own day', () => {
  const evening = '2027-01-05T03:00:00Z' // Monday 4 January, 22:00 in New York; already Tuesday in London
  assert.equal(drawn(company('ny'), evening), '')
  assert.equal(drawn(company('ny', 'US'), evening), '2027-01-04 week 4')
  assert.equal(drawn(company('ny'), evening, '2027-01-05'), '')
  assert.equal(drawn(company('ny', 'US'), evening, '2027-01-05'), '2027-01-05 week 4')
})

test('Sydney on a Monday morning: its own day and its own week', () => {
  const morning = '2027-01-03T22:00:00Z' // Monday 4 January, 09:00 in Sydney; still Sunday in London
  assert.equal(drawn(company('syd'), morning), '')
  assert.equal(drawn(company('syd', 'AU'), morning), '2027-01-04 week 4')
  assert.equal(drawn(company('syd', 'AU'), morning, '2027-01-05'), '2027-01-05 week 4')
})

test('London is drawn as before, and at once in a browser that has seen it', () => {
  const now = '2027-01-05T03:00:00Z'
  assert.equal(drawn(company('ldn'), now), '', 'the first time the page waits for the company')
  keepCompanyZone('ldn', 'Europe/London')
  assert.equal(drawn(company('ldn'), now), '2027-01-05 week 4')
  assert.equal(drawn(company('ldn', 'GB'), now), '2027-01-05 week 4')
  assert.equal(drawn(company('ny'), now), '', 'another company is not taken for this one')
  keepCompanyZone('ny', 'America/New_York')
  assert.equal(drawn(company('ny'), now), '', 'a company elsewhere waits every time')
})

test('a read that fails, or no company, holds nothing up: the pages are drawn as before', () => {
  assert.equal(drawn(company('ny', undefined, 'Missing or insufficient permissions.'), '2027-01-05T12:00:00Z'), '2027-01-05 week 4')
  assert.equal(drawn(company(''), '2027-01-05T12:00:00Z'), '2027-01-05 week 4')
})

test('the wait ends by itself; a zone that comes later draws the pages anew once, and a later change moves none', () => {
  const yes = () => true
  const no = () => false
  const start: PagesDrawn = { organizationId: 'ny', zone: null, known: false }
  assert.equal(pagesDrawnNext(start, { organizationId: 'ny', zone: null, wait: yes }), start, 'still waiting: nothing changes, so no loop')
  const late = pagesDrawnNext(start, { organizationId: 'ny', zone: null, wait: no })
  assert.deepEqual(late, { organizationId: 'ny', zone: 'Europe/London', known: false })
  assert.equal(pagesDrawnNext(late, { organizationId: 'ny', zone: null, wait: yes }), late, 'a drawn page is never taken away again')
  const answered = pagesDrawnNext(late, { organizationId: 'ny', zone: 'America/New_York', wait: no })
  assert.deepEqual(answered, { organizationId: 'ny', zone: 'America/New_York', known: true })
  assert.equal(pagesDrawnNext(answered, { organizationId: 'ny', zone: 'Europe/Paris', wait: no }), answered)
  assert.equal(pagesDrawnNext(answered, { organizationId: 'ny', zone: null, wait: no }), answered)
})

test('from a London company to a New York one and back: each on its own zone, the new one waits for its answer', () => {
  const london = pagesDrawnNext({ organizationId: 'ldn', zone: null, known: false }, { organizationId: 'ldn', zone: 'Europe/London', wait: () => false })
  const opening = pagesDrawnNext(london, { organizationId: 'ny', zone: null, wait: () => true })
  assert.deepEqual(opening, { organizationId: 'ny', zone: null, known: false })
  const ny = pagesDrawnNext(opening, { organizationId: 'ny', zone: 'America/New_York', wait: () => true })
  assert.equal(ny.zone, 'America/New_York')
  assert.equal(pagesDrawnNext(ny, { organizationId: 'ldn', zone: 'Europe/London', wait: () => true }).zone, 'Europe/London')
})

test('every page behind the sign-in is drawn through it', () => {
  const layout = readFileSync(new URL('../../app/dashboard/layout.tsx', import.meta.url), 'utf8')
  assert.match(layout, /const zone = usePagesDrawnInZone\(useOrganizationDocument\(\)\)/)
  assert.match(layout, /\{zone \? <Fragment key=\{zone\}>\{children\}<\/Fragment> : null\}/)
})
