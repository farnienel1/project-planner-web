import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BOOK_YOURSELF_PAGE,
  LIBRARY_HELD,
  MONTH_STRIPS,
  PAYDAY_ORGANISATIONS,
  PAYDAY_TODAY,
  PEOPLE,
  androidWaitingScreenCases,
} from './androidWaitingScreens.samples'
import {
  PEOPLE_FILTER_SHEETS,
  SELF_BOOKING_NO_OWN_JOBS_MESSAGE,
  SELF_BOOKING_SEARCH_PLACEHOLDER,
  normalizePaymentRunRange,
  parsePaymentRunDateRanges,
  payePaydayHistory,
  payePaydayPendingChange,
  payePaydayShortMonthNote,
  paymentRunMonthCoverage,
  peopleFilter,
  peopleFilterLine,
  peopleSearch,
  selfBookingPlaceSearch,
  type PeopleFilterField,
} from './index'
import { STARTER_QUALIFICATION_LIBRARY, STARTER_QUALIFICATION_LIBRARY_VERSION, starterQualificationWrites } from './starterQualificationLibrary'

let seed = 11
const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
const pick = <T>(rows: ReadonlyArray<T>): T => rows[next(rows.length)]

type Range = { startDay: number; endDay: number }

test('P788: the month strip says which run each day is in, and the words below it', () => {
  const answer = (name: keyof typeof MONTH_STRIPS) => paymentRunMonthCoverage(MONTH_STRIPS[name])
  const text = (name: keyof typeof MONTH_STRIPS) => [answer(name)?.text, answer(name)?.complete]
  assert.deepEqual(text('every day once'), ['✓ Every day covered once', true])
  assert.deepEqual(text('the runs the other way round'), ['✓ Every day covered once', true])
  assert.deepEqual(text('the 15th in no run'), ['1 day not covered', false])
  assert.deepEqual(text('the 16th in both runs'), ['1 day in both runs', false])
  assert.deepEqual(text('days missing and days twice'), ['11 days not covered · 2 days in both runs', false])
  for (const name of ['run 1 with no days set', 'run 1 with no start day'] as const) assert.deepEqual(text(name), ['15 days not covered', false])
  for (const name of ['run 2 with its end before its start', 'one run only'] as const) assert.deepEqual(text(name), ['16 days not covered', false])
  assert.equal(answer('weekly runs'), null)
  assert.equal(paymentRunMonthCoverage(null), null)
  const states = answer('days missing and days twice')?.days
  assert.deepEqual(states?.map((row) => row.day), Array.from({ length: 31 }, (_, index) => index + 1))
  assert.deepEqual([1, 8, 9, 10, 11, 20, 21, 31].map((day) => states?.[day - 1].state), ['one', 'one', 'both', 'both', 'two', 'two', 'none', 'none'])
})

test('P788: the strip is what the website and the iPhone each worked out before, for every day that can be chosen', () => {
  const words = (one: (day: number) => boolean, two: (day: number) => boolean) => {
    const days = Array.from({ length: 31 }, (_, index) => {
      const day = index + 1
      return { day, state: one(day) && two(day) ? 'both' : one(day) ? 'one' : two(day) ? 'two' : 'none' }
    })
    const gaps = days.filter((row) => row.state === 'none').length
    const overlaps = days.filter((row) => row.state === 'both').length
    const parts: string[] = []
    if (gaps > 0) parts.push(`${gaps} day${gaps === 1 ? '' : 's'} not covered`)
    if (overlaps > 0) parts.push(`${overlaps} day${overlaps === 1 ? '' : 's'} in both runs`)
    return { days, text: parts.length === 0 ? '✓ Every day covered once' : parts.join(' · '), complete: parts.length === 0 }
  }
  // The website compared the days as they are; the iPhone after `normalizePaymentRunRange`.
  const web = (range?: Range) => (day: number) => !!range && range.startDay > 0 && range.endDay > 0 && day >= range.startDay && day <= range.endDay
  const iPhone = (range?: Range) => {
    const normal = range ? normalizePaymentRunRange(range) : null
    return (day: number) => !!normal && day >= normal.startDay && day <= normal.endDay
  }
  const check = (ranges: Range[]) => {
    const now = paymentRunMonthCoverage({ paymentRunMode: 'date_ranges', paymentRunDateRanges: ranges })
    assert.deepEqual(now, words(web(ranges[0]), web(ranges[1])), JSON.stringify(ranges))
    assert.deepEqual(now, words(iPhone(ranges[0]), iPhone(ranges[1])), JSON.stringify(ranges))
  }
  // The day lists on the page offer "Select" (0) and 1 to 31.
  for (let i = 0; i < 10_000; i++) check([{ startDay: next(32), endDay: next(32) }, { startDay: next(32), endDay: next(32) }])
  // Whatever is stored, the settings the page opens with hold 0 to 31 only.
  const stored = [undefined, null, 0, 1, 15, 16, 31, 32, -1, 1.5, '1', '16', '31', 'x', '']
  for (let i = 0; i < 10_000; i++) {
    const row = () => pick([{ startDay: pick(stored), endDay: pick(stored) }, { startDate: pick(stored), endDate: pick(stored) }, { startDay: pick(stored), endDay: pick(stored), startDate: pick(stored), endDate: pick(stored) }, null])
    check(parsePaymentRunDateRanges({ paymentRunDateRanges: Array.from({ length: next(4) }, row) }))
  }
})

test('P788: the payday change still to come, without words', () => {
  const answer = (name: keyof typeof PAYDAY_ORGANISATIONS) => payePaydayPendingChange(PAYDAY_ORGANISATIONS[name], PAYDAY_TODAY)
  for (const name of ['no payday', 'a payday saved without history', 'no change waiting', 'a change from today'] as const) assert.equal(answer(name), null, name)
  assert.deepEqual(answer('a change from tomorrow'), { day: 25, effectiveFromDayKey: '2026-11-26' })
  assert.deepEqual(answer('two changes waiting'), { day: 31, effectiveFromDayKey: '2026-12-26' })
  assert.equal(payePaydayPendingChange(null, PAYDAY_TODAY), null)
  // The website's own line until now.
  for (let i = 0; i < 5_000; i++) {
    const rows = Array.from({ length: next(5) }, () => ({ day: pick([1, 16, 25, 29, 31, 0, 40, '12', null]), effectiveFrom: pick(['2026-10-26', '2026-11-25', '2026-11-26', '2026-11-26', '2027-01-01', 'soon', '']) }))
    const organization = pick([{ invoicing: { payePayday: pick([undefined, 25, 0]), payePaydayHistory: rows } }, { payePayday: 25, payePaydayHistory: rows }, null])
    const before = payePaydayHistory(organization).filter((row) => row.effectiveFrom > PAYDAY_TODAY).pop() ?? null
    assert.deepEqual(payePaydayPendingChange(organization, PAYDAY_TODAY), before && { day: before.day, effectiveFromDayKey: before.effectiveFrom })
  }
})

test('P788: a payday not every month has says so from the 29th', () => {
  for (const day of [null, undefined, 1, 28]) assert.equal(payePaydayShortMonthNote(day), null)
  for (const day of [29, 30, 31]) assert.equal(payePaydayShortMonthNote(day), 'In shorter months the payday is the last day of the month.')
})

test('P774: the search on the first page of "Book yourself in" looks at the titles only', () => {
  const found = (query: string | null) => {
    const page = selfBookingPlaceSearch({ ...BOOK_YOURSELF_PAGE, query })
    return [page.locations.map((place) => place.title), page.ownProjects.map((job) => job.id), page.ownSmallWorks.map((job) => job.id), page.projectsCountText, page.smallWorksCountText, page.ownJobsMessage]
  }
  const everything = [['Office', 'Site survey', 'High Street depot', 'Café store'], ['p1', 'p2'], ['s1'], '3 active', '2 active', null]
  for (const nothing of [null, '', '   ']) assert.deepEqual(found(nothing), everything)
  assert.deepEqual(found('  HIGH Street '), [['High Street depot'], ['p1'], [], '2 active', '0 active', null])
  assert.deepEqual(found('j-1 high'), [[], ['p1'], [], '1 active', '0 active', null])
  assert.deepEqual(found('café'), [['Café store'], [], ['s1'], '0 active', '1 active', null])
  // The same sentence with jobs of their own that do not match, as the iPhone has it today.
  assert.deepEqual(found('office'), [['Office'], [], [], '0 active', '1 active', SELF_BOOKING_NO_OWN_JOBS_MESSAGE])
  // Words in another order, no accent, a place that is off, a client, the line under a place: none is found.
  for (const typed of ['street high', 'cafe', 'van', 'home', 'northgate', 'custom location'])
    assert.deepEqual(found(typed), [[], [], [], '0 active', '0 active', SELF_BOOKING_NO_OWN_JOBS_MESSAGE], typed)
  // An accent stored as its own character is the same letter.
  const store = [{ title: 'Cafe\u0301 store' }]
  assert.deepEqual(['caf\u00e9', 'cafe\u0301', 'cafe'].map((query) => selfBookingPlaceSearch({ locations: store, query }).locations.length), [1, 1, 0])
  assert.equal(SELF_BOOKING_NO_OWN_JOBS_MESSAGE, 'No projects or small works assigned to you.')
  assert.equal(SELF_BOOKING_SEARCH_PLACEHOLDER, 'Search office, project, small works...')
  assert.deepEqual(selfBookingPlaceSearch({}).locations, [])
})

test('P774: the same rows, in the same order, as the iPhone page keeps', () => {
  const words = ['High', 'Street', 'MILL', 'Café', 'J-1', 'SW-7', 'office', ' ', '  ']
  const phrase = () => Array.from({ length: next(4) }, () => pick(words)).join(pick([' ', '']))
  const jobs = () => Array.from({ length: next(5) }, (_, id) => ({ id, jobNumber: phrase(), siteName: phrase(), client: { name: phrase() } }))
  for (let i = 0; i < 5_000; i++) {
    const page = { locations: Array.from({ length: next(5) }, () => ({ title: phrase() })), ownProjects: jobs(), ownSmallWorks: jobs(), projects: jobs(), smallWorks: jobs() }
    const typed = pick([phrase(), phrase().slice(0, 3), ` ${phrase().toUpperCase()} `])
    const search = typed.trim().toLowerCase()
    const target = (job: { jobNumber: string; siteName: string }) => `${job.jobNumber} ${job.siteName}`
    const filter = <T>(rows: T[], title: (row: T) => string) => (search === '' ? rows : rows.filter((row) => title(row).toLowerCase().includes(search)))
    const got = selfBookingPlaceSearch({ ...page, query: typed })
    const own = filter([...page.ownProjects, ...page.ownSmallWorks], target)
    assert.deepEqual(got.locations, filter(page.locations, (place) => place.title))
    assert.deepEqual([...got.ownProjects, ...got.ownSmallWorks], own)
    assert.equal(got.ownJobsMessage, own.length === 0 ? 'No projects or small works assigned to you.' : null)
    assert.deepEqual([got.projects, got.projectsCountText], [filter(page.projects, target), `${filter(page.projects, target).length} active`])
    assert.deepEqual([got.smallWorks, got.smallWorksCountText], [filter(page.smallWorks, target), `${filter(page.smallWorks, target).length} active`])
  }
})

test('P751: the ready-made library is written for the missing rows only, each as one library entry', () => {
  const nowMs = 1_798_000_000_000
  const all = starterQualificationWrites({ existingDocumentIds: [], nowMs })
  assert.equal(all.length, 272)
  assert.deepEqual(all.map((write) => write.documentId), STARTER_QUALIFICATION_LIBRARY.map((row) => row.code))
  for (const [index, write] of all.entries()) {
    // Every detail the row has, and no field for one it does not have.
    const known = Object.fromEntries(Object.entries(STARTER_QUALIFICATION_LIBRARY[index]).filter(([, value]) => value !== null && value !== ''))
    assert.deepEqual(write.set, { ...known, hasEndDate: false, createdAt: nowMs, updatedAt: nowMs }, write.documentId)
    assert.deepEqual([write.timestampFields, write.serverTimeFields, write.withWriteMetadata], [['createdAt', 'updatedAt'], [], false])
  }
  const some = starterQualificationWrites({ existingDocumentIds: LIBRARY_HELD['all but the first, one that lasts half a year and the last'], nowMs })
  assert.deepEqual(some.map((write) => write.documentId), ['EL-ECS-IE', 'CSCS-RED-PROV', 'PRO-IOSH'])
  assert.deepEqual(starterQualificationWrites({ existingDocumentIds: LIBRARY_HELD['every row, and one the company added'], nowMs }), [])
  assert.equal(STARTER_QUALIFICATION_LIBRARY_VERSION, 1)
})

test('P350: the people search finds every word typed, in any order, and puts the best match first', () => {
  const found = (query: string | null) => peopleSearch({ people: PEOPLE, query }).map((row) => row.id)
  // Nothing typed: everybody by name, one without a name by the email.
  const byName = ['ann', 'invited', 'dan', 'ipek', 'joann', 'weiss', 'smith', 'zoe']
  for (const nothing of [null, '', '  ']) assert.deepEqual(found(nothing), byName)
  // The name starts with it, then the surname, then the name holds it, then the email starts with it (Dan's surname holds it).
  assert.deepEqual(found(' ANN '), ['ann', 'invited', 'joann', 'smith', 'dan'])
  assert.deepEqual(found('ann smith'), ['ann', 'smith'])
  assert.deepEqual(found('smith ann'), ['smith', 'ann'])
  // A number: word by word, so without its space it is not found.
  assert.deepEqual([found('900123'), found('07700 900'), found('7700900123')], [['ann'], ['ann'], []])
  // Accents count; "ß" is not "ss" here; "İ" is one letter.
  assert.deepEqual([found('zoë'), found('ÉLAN'), found('elan')], [['zoe'], ['zoe'], []])
  assert.deepEqual([found('weiß'), found('weiss')], [['weiss'], []])
  assert.deepEqual(peopleSearch({ people: [{ firstName: 'İpek', surname: 'Kaya', email: 'k@a.example' }], query: 'i' }), [])
  assert.deepEqual([found('İpek'), found('ipek')], [['ipek'], []])
  assert.deepEqual(peopleSearch({ people: null, query: 'ann' }), [])
})

test('P350: the filter sheets, their words and what each field finds', () => {
  const found = (field: PeopleFilterField, text: string | null, pending = false) => peopleFilter({ people: PEOPLE, field, text, pending }).map((row) => row.id)
  const everybody = PEOPLE.map((row) => row.id)
  assert.deepEqual(PEOPLE_FILTER_SHEETS.operatives.fields.map((row) => row.label), ['First Name', 'Surname', 'Email', 'Start Date', 'Qualifications', 'Day Rate'])
  assert.deepEqual(PEOPLE_FILTER_SHEETS.managers.fields.map((row) => row.label), ['First Name', 'Surname', 'Email', 'Mobile Number'])
  assert.deepEqual([PEOPLE_FILTER_SHEETS.operatives.fields[3].placeholder, PEOPLE_FILTER_SHEETS.managers.fields[3].placeholder], ['Filter by Start Date', 'Enter search term'])
  assert.deepEqual([found('firstName', null), found('firstName', '')], [everybody, everybody])
  assert.deepEqual([found('firstName', ' '), found('mobileNumber', ' ')], [[], ['ann', 'zoe']])
  assert.deepEqual([found('firstName', 'AN'), found('firstName', 'zoe'), found('firstName', 'i')], [['ann', 'dan'], [], ['smith']])
  assert.deepEqual([found('surname', 'WEISS'), found('surname', 'weiß'), found('surname', 'élan')], [['weiss'], ['weiss'], ['zoe']])
  assert.deepEqual([found('startDate', 'JAN 2026'), found('qualifications', 'gold')], [['ann'], ['ann']])
  // Point 116: exactly the amount typed; the hourly rate only where there is no day rate.
  const rated = [['a', 150, 12], ['b', 1500, null], ['c', 150.25, null], ['d', null, 22.5], ['e', 22, 22.5]].map(([id, dayRate, hourlyRate]) => ({ id, dayRate, hourlyRate })) as Array<{ id: string; dayRate: number | null; hourlyRate: number | null }>
  const rate = (text: string) => peopleFilter({ people: rated, field: 'dayRate', text }).map((row) => row.id).join('')
  assert.deepEqual(['150', '£150.00', '1,500', '150.25', '22.5', '22.', '12', '1', 'x', ' '].map(rate), ['a', 'a', 'b', 'c', 'd', 'e', '', '', '', ''])
  // Point 116: on Pending the fields of the staff record are not offered.
  assert.deepEqual(PEOPLE_FILTER_SHEETS.operatives.pendingFields.map((row) => row.field), ['firstName', 'surname', 'email'])
  assert.deepEqual(PEOPLE_FILTER_SHEETS.managers.pendingFields, PEOPLE_FILTER_SHEETS.managers.fields)
  // Somebody whose rate the viewer was not given is not found by it.
  assert.deepEqual(peopleFilter({ people: [{ firstName: 'Ann', dayRate: null, hourlyRate: null }], field: 'dayRate', text: '1' }), [])
  // Pending: the three fields of the staff record leave everybody in.
  for (const field of ['startDate', 'qualifications', 'dayRate'] as const) assert.deepEqual(found(field, 'zzz', true), everybody)
  assert.deepEqual(found('surname', 'zzz', true), [])
  assert.deepEqual([peopleFilterLine('startDate', 'jan'), peopleFilterLine('firstName', '')], ['Filter: Start Date - jan', null])
})

test('P350: the same people, in the same order, as the iPhone pages keep', () => {
  const words = ['Ann', 'ann', 'Smith', 'JO', 'O’Neil', 'Élan', 'de', 'la', 'Weiß', '07700', '900']
  const some = (most: number, glue = ' ') => Array.from({ length: next(most + 1) }, () => pick(words)).join(glue)
  for (let i = 0; i < 5_000; i++) {
    const people = Array.from({ length: next(7) }, (_, id) => ({ id, firstName: some(2), surname: some(2), email: `${some(2, '.')}@site.example`, mobileNumber: pick([null, undefined, some(2)]) }))
    const query = pick([some(3), some(2).slice(0, 4), ` ${some(2).toUpperCase()} `])
    // `ManageOperativesSearch.swift`, line by line.
    const typed = query.trim().toLowerCase()
    const fullName = (row: (typeof people)[number]) => (row.firstName === '' && row.surname === '' ? row.email : `${row.firstName} ${row.surname}`.trim())
    const fields = (row: (typeof people)[number]) => [row.firstName, row.surname, fullName(row), row.email, ...(row.mobileNumber ? [row.mobileNumber] : [])].map((text) => text.trim().toLowerCase()).filter(Boolean)
    const matches = (row: (typeof people)[number]) => typed === '' || typed.split(/\s+/).every((token) => fields(row).some((text) => text.includes(token)))
    const rank = (row: (typeof people)[number]) => {
      if (typed === '') return 100
      const [first, last, full, email] = [row.firstName, row.surname, fullName(row), row.email].map((text) => text.toLowerCase())
      if (full.startsWith(typed) || first.startsWith(typed)) return 0
      if (last.startsWith(typed)) return 1
      if (full.includes(typed)) return 2
      if (email.startsWith(typed)) return 3
      return email.includes(typed) ? 4 : 5
    }
    const phone = people.filter(matches).sort((a, b) => rank(a) - rank(b) || fullName(a).localeCompare(fullName(b), 'en-GB', { sensitivity: 'accent' }))
    assert.deepEqual(peopleSearch({ people, query }), phone, `${query} ${JSON.stringify(people)}`)
  }
})

test('every sample is plain JSON', () => {
  for (const sample of androidWaitingScreenCases()) assert.deepEqual(JSON.parse(JSON.stringify(sample)), sample)
})
