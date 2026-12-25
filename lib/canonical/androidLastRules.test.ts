import assert from 'node:assert/strict'
import test from 'node:test'
import { siteAuditPdfPhotosNotice } from '@/lib/siteAudit/siteAuditPdfNotice'
import { managerAdjustmentRows } from '@/lib/timesheets/timesheetAdjustments'
import { emptyTimesheetDraft, type TimesheetDraft, type TimesheetManagerDecision } from '@/lib/timesheets/timesheetDraft'
import { LABOUR, OLD_LINE, REVIEWED_SHEET, androidLastRuleCases } from './androidLastRules.samples'
import {
  SITE_AUDIT_PHOTO_SPEC,
  TIMESHEET_ADJUSTMENTS_HEADING,
  VARIATION_STANDARD_TRADES,
  formatMoney,
  payrollLineReview,
  siteAuditPhotosNotLoadedText,
  timesheetAdjustmentsSummary,
  timesheetEntryAdjustmentRows,
  timesheetEntryEffectiveAmount,
  timesheetGenerateLockedText,
  timesheetLineDisplay,
  variationLabourCrew,
  variationLabourLineFields,
  variationLabourMergedLine,
  variationLabourTwin,
  variationMaterialLineFields,
  variationMaterialQuantityError,
  variationMaterialQuantityTyped,
  variationMaterialUnitFor,
  variationTotals,
  variationTradeOptions,
} from './index'

let seed = 23
/** A repeatable 0 to n - 1 (the high digits of the generator: its low ones go round in circles). */
const next = (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return Math.floor((seed / 2147483648) * n)
}
const pick = <T>(rows: ReadonlyArray<T>): T => rows[next(rows.length)]
const list = <T>(most: number, one: (index: number) => T): T[] => Array.from({ length: next(most + 1) }, (_, index) => one(index))

test('P590: the standard trades, then the company’s own', () => {
  assert.equal(VARIATION_STANDARD_TRADES.length, 20)
  assert.deepEqual(variationTradeOptions(null), [...VARIATION_STANDARD_TRADES])
  assert.deepEqual(variationTradeOptions([' rigger ', 'WELDER', '', 'Rigger', 'alpha mate']).slice(20), ['alpha mate', 'rigger'])
})

test('P590: the same options as the website and the iPhone had', () => {
  // The website's `mergedVariationTradeOptions` before 1.178.0.
  const website = (custom: string[]) => {
    const seen = new Set<string>(VARIATION_STANDARD_TRADES.map((trade) => trade.toLowerCase()))
    const extras: string[] = []
    for (const trade of custom) {
      const trimmed = trade.trim()
      if (!trimmed) continue
      const key = trimmed.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      extras.push(trimmed)
    }
    extras.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    return [...VARIATION_STANDARD_TRADES, ...extras]
  }
  // `VariationTrades.mergedPickerOptions`: the same, sorted with `localizedCaseInsensitiveCompare`, which counts accents.
  const accents = new Intl.Collator('en-GB', { sensitivity: 'accent' })
  const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const words = ['Rigger', 'rigger', 'Slinger', 'Mast climber', 'mast', 'Façade fitter', 'Facade fitter', 'Élagueur', 'Welder', 'electrician', 'Banksman 2', 'Banksman 10', 'A', 'b', '']
  for (let i = 0; i < 20_000; i++) {
    const custom = list(8, () => `${pick(['', '', ' ', '\n'])}${pick(words)}${pick(['', '', '  ', ' mate'])}`)
    const now = variationTradeOptions(custom)
    assert.deepEqual(now, website(custom), JSON.stringify(custom))
    const own = now.slice(20)
    if (new Set(own.map(plain)).size === own.length) assert.deepEqual(own, [...own].reverse().sort(accents.compare), JSON.stringify(custom))
  }
})

test('P596 a: the line a new one would repeat', () => {
  assert.deepEqual([variationLabourTwin(LABOUR, 'Electrician'), variationLabourTwin(LABOUR, 'electrician'), variationLabourTwin([], 'Welder'), variationLabourTwin(null, 'Welder')], ['L1', null, null, null])
  for (let i = 0; i < 5_000; i++) {
    const lines = list(6, (index) => ({ id: `L${index}`, trade: pick(['Electrician', 'electrician', 'Electrician ', 'Welder']) }))
    const trade = pick(['Electrician', 'electrician', 'Electrician ', 'Welder', 'Rigger'])
    // Both apps: the first line of the same trade, letter for letter.
    assert.equal(variationLabourTwin(lines, trade), lines.find((line) => line.trade === trade)?.id ?? null)
  }
})

// "Merge" as the website adds it up (`commitLabour`, then `variationLabourLineFields` on Save) and as the iPhone does
// (`VariationCrewHours.total` of `LabourDraft.lineHours` and the composer's total).
type Crew = { operatives: number; hoursEach: number }
const websiteMerge = (existing: Crew, added: Crew) => {
  const lineHours = (line: Crew) => (line.operatives || 1) * (line.hoursEach || 0)
  return variationLabourLineFields({ id: 'L1', trade: 'Welder', operatives: 1, hoursEach: lineHours(existing) + added.operatives * added.hoursEach })
}
const iPhoneMerge = (existing: Crew, added: Crew) => {
  const hours = ({ operatives, hoursEach }: Crew) => variationLabourLineFields({ id: '', trade: '', operatives, hoursEach }).hours
  return variationLabourLineFields({ id: 'L1', trade: 'Welder', operatives: 1, hoursEach: variationTotals({ labour: [{ hours: hours(existing) }, { hours: hours(added) }] }).labourHours })
}

test('P594: "Merge" makes one line of both, as the website and the iPhone do', () => {
  assert.deepEqual(variationLabourMergedLine(LABOUR[0], { operatives: 3, hoursEach: 2.5 }), { id: 'L1', trade: 'Electrician', hours: 15.5, operatives: 1, hoursEach: 15.5 })
  assert.equal(variationLabourMergedLine(OLD_LINE, { operatives: 2, hoursEach: 1 }).hours, 8.5)
  assert.deepEqual(variationLabourMergedLine({ ...OLD_LINE, ...variationLabourCrew(OLD_LINE) }, { operatives: 2, hoursEach: 1 }), variationLabourMergedLine(OLD_LINE, { operatives: 2, hoursEach: 1 }))
  const crew = (parts: number) => ({ operatives: 1 + next(6), hoursEach: (1 + next(12 * parts)) / parts })
  for (let i = 0; i < 50_000; i++) {
    // Whole hours, halves, quarters and any hundredth of an hour.
    const [existing, added] = [crew(pick([1, 2, 4, 100])), crew(pick([1, 2, 4, 100]))]
    const [now, web, phone] = [variationLabourMergedLine({ id: 'L1', trade: 'Welder', ...existing }, added), websiteMerge(existing, added), iPhoneMerge(existing, added)]
    assert.deepEqual(now, phone)
    // The website keeps the sum as the computer adds it (8.299999999999999 for 8.3) in `hoursEach`; `hours` is the same.
    assert.deepEqual({ ...now, hoursEach: 0 }, { ...web, hoursEach: 0 }, JSON.stringify([existing, added]))
    assert.ok(Math.abs(now.hoursEach - web.hoursEach) < 1e-9)
  }
})

test('P594: with three decimals the website and the iPhone differ, so the website keeps its own (with the owner)', () => {
  const [existing, added] = [{ operatives: 3, hoursEach: 0.335 }, { operatives: 3, hoursEach: 0.335 }]
  assert.deepEqual([websiteMerge(existing, added).hours, iPhoneMerge(existing, added).hours], [2.01, 2.02])
})

test('P595: a blank quantity is 1, on every platform', () => {
  assert.deepEqual([null, '', '  ', ' 2,5 ', '4', '1-'].map(variationMaterialQuantityTyped), ['1', '1', '1', '2.5', '4', '1-'])
  for (const typed of ['', ' ', '4', '2,5', ' 2.5 ', '0', '0,0004', '1-', '100m', '1,2,3', '100001', 'x']) {
    const now = variationMaterialQuantityTyped(typed)
    assert.equal(now, (typed.trim() || '1').replace(',', '.'))
    // The iPhone keeps the comma until the line is stored; the refusal and the stored line are the same.
    const phone = typed.trim() === '' ? '1' : typed.trim()
    assert.equal(variationMaterialQuantityError(now), variationMaterialQuantityError(phone), typed)
    const line = (quantity: string) => variationMaterialLineFields({ id: 'M1', name: 'Cable', quantity, unit: 'm' })
    if (!variationMaterialQuantityError(now)) assert.deepEqual(line(now), line(phone), typed)
  }
})

test('P593: the unit a material from the list starts with, as the iPhone has it', () => {
  assert.deepEqual(['Box', 'box', 'Length', 'Number', 'Drum', 'Pallet', '', null].map(variationMaterialUnitFor), ['box', 'box', 'm', 'no', 'no', 'no', 'no', 'no'])
})

test('P131 b, P130 f: the size and quality of a site audit photo, and the photos that did not load', () => {
  assert.deepEqual(SITE_AUDIT_PHOTO_SPEC, { maxLongEdge: 1280, quality: 0.72 })
  for (let photos = 0; photos <= 12; photos++) {
    for (let notDrawn = 0; notDrawn <= photos; notDrawn++) {
      // `SiteAuditPDFBuilder.photosNotDrawnNotice`, line by line; the website had the same words.
      const what = notDrawn === photos ? (photos === 1 ? 'The photo' : `All ${photos} photos`) : `${notDrawn} of ${photos} photos`
      const phone = notDrawn > 0 ? `The PDF was made, but ${what} could not be loaded and ${notDrawn === 1 ? 'is' : 'are'} shown as grey boxes. Check the connection and try again.` : null
      assert.equal(siteAuditPhotosNotLoadedText({ photos, notLoaded: notDrawn }), phone)
      for (let unreadable = 0; unreadable <= notDrawn; unreadable++) {
        const website = siteAuditPdfPhotosNotice({ photos, photosNotDrawn: notDrawn, photosUnreadable: unreadable })
        // The website alone says it when none of them can ever load (with the owner).
        if (notDrawn > 0 && unreadable === notDrawn) assert.match(website ?? '', /could not be read \(the file is missing, too large, or not a picture this browser can show\)/)
        else assert.equal(website, phone)
      }
    }
  }
})

const DECISIONS: ReadonlyArray<TimesheetManagerDecision> = ['pending', 'approved', 'declined', 'edited']
type Line = { id: string; date: Date; amount: number; jobNumber: string; projectName: string; bookingFingerprint: string }

/** `TimesheetManagerAdjustmentSummaryCard.adjustments`, line by line. */
function iPhoneAdjustments(draft: TimesheetDraft, lines: Line[]) {
  const money = (amount: number) => formatMoney(amount, 'GBP')
  const entries = [...draft.expenseEntries.map((entry) => ['Expense', entry] as const), ...draft.priceWorkEntries.map((entry) => ['Price work', entry] as const)]
    .filter(([, entry]) => entry.managerDecision !== 'approved' && entry.managerDecision !== 'pending')
    .map(([kind, entry]) => ({
      title: `${kind}: ${entry.title}`,
      decision: entry.managerDecision,
      detail: entry.managerDecision === 'edited' ? `${money(entry.amount)} → ${money(entry.managerRevisedAmount ?? entry.amount)}` : null,
    }))
  const days = lines.flatMap((line) => {
    const review = payrollLineReview({ payrollLineReviews: draft.payrollLineReviews }, line.id, { bookingFingerprint: line.bookingFingerprint })
    if (review?.decision !== 'declined' && review?.decision !== 'edited') return []
    const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short' }).format(line.date)
    const title = timesheetLineDisplay({ jobNumber: line.jobNumber, projectName: line.projectName }).title
    return [{
      title: `${review.decision === 'declined' ? 'Day removed' : 'Day adjusted'} · ${[day, title].filter(Boolean).join(' · ')}`,
      decision: review.decision,
      detail: review.decision === 'edited' ? `${money(line.amount)} → ${money(timesheetEntryEffectiveAmount(review.decision, review.revisedAmount, line.amount))}` : null,
    }]
  })
  return { entries, days }
}

function randomSheet() {
  const lines: Line[] = Array.from({ length: next(5) }, (_, index) => ({
    id: `op-b${index}-normal`,
    date: new Date(Date.UTC(2026, pick([8, 11]), 1 + index, 9)),
    amount: 100 + next(20_000) / 100,
    jobNumber: pick(['J-1042', '']),
    projectName: pick(['Station Road', 'High Street']),
    bookingFingerprint: 'as reviewed',
  }))
  const amounts = () => ({ amount: next(20_000) / 100, managerDecision: pick(DECISIONS), managerRevisedAmount: pick([null, undefined, 0, next(9_000) / 100]) })
  const about = (id: string) => ({ id, title: pick(['Parking', 'Fuel', 'Extra first fix', '']), details: '', jobNumber: 'J-1', ...amounts() })
  const [stale, gone] = [next(3) === 0, next(3) === 0]
  const reviews: TimesheetDraft['payrollLineReviews'] = {}
  // Stored in any order, not the sheet's.
  for (const line of next(2) === 0 ? lines : [...lines].reverse()) {
    if (next(2) === 0) continue
    const decision = pick(DECISIONS)
    reviews[pick([line.id, line.id.toUpperCase()])] = { decision, revisedAmount: decision === 'edited' ? next(9_000) / 100 : null, reviewedBookingFingerprint: stale && next(2) === 0 ? 'before it changed' : 'as reviewed' }
  }
  if (gone) reviews['op-gone-normal'] = { decision: pick(['declined', 'edited'] as const), revisedAmount: 50 }
  const draft: TimesheetDraft = {
    ...emptyTimesheetDraft(),
    expenseEntries: list(4, (index) => ({ ...about(`e${index}`), date: new Date('2026-09-21T08:00:00Z') })),
    priceWorkEntries: list(4, (index) => ({ ...about(`p${index}`), agreedManagerName: 'Al', startDate: new Date('2026-09-21T08:00:00Z') })),
    payrollLineReviews: reviews,
  }
  return { draft, lines, upToDate: !stale && !gone }
}

test('P759: the rows for price work and expenses are the website’s and the iPhone’s; the rows for days are not the same', () => {
  const found = { same: 0, 'other days listed': 0, 'other order': 0, 'other amounts': 0 }
  for (let i = 0; i < 20_000; i++) {
    const { draft, lines, upToDate } = randomSheet()
    const now = timesheetEntryAdjustmentRows({ ...draft, currency: 'GBP' })
    const website = managerAdjustmentRows(draft, 'GBP', lines, 'Europe/London')
    const phone = iPhoneAdjustments(draft, lines)
    assert.deepEqual(now, phone.entries)
    assert.deepEqual(website.slice(0, now.length), now)
    const days = website.slice(now.length)
    assert.ok(days.every((row) => row.title.startsWith('Day ')))
    if (days.length === 0 && phone.days.length === 0) continue
    const [webTitles, phoneTitles] = [days, phone.days].map((rows) => rows.map((row) => row.title))
    if (JSON.stringify([...webTitles].sort()) !== JSON.stringify([...phoneTitles].sort())) {
      // The website also lists a day whose booking changed since the review, or that is no longer on the sheet.
      assert.ok(!upToDate && days.length > phone.days.length)
      found['other days listed']++
    }
    else if (JSON.stringify(webTitles) !== JSON.stringify(phoneTitles)) found['other order']++
    else if (JSON.stringify(days) !== JSON.stringify(phone.days)) found['other amounts']++
    else found.same++
  }
  assert.ok(Object.values(found).every((count) => count > 100), JSON.stringify(found))
})

test('P759: the rows and the sentence', () => {
  assert.deepEqual(timesheetEntryAdjustmentRows({ ...REVIEWED_SHEET, currency: 'GBP' } as never), [
    { title: 'Expense: Parking', decision: 'declined', detail: null },
    { title: 'Expense: Hotel', decision: 'edited', detail: '£1,200.00 → £1,000.00' },
    { title: 'Price work: Extra first fix', decision: 'edited', detail: '£80.00 → £60.00' },
    { title: 'Price work: Second fix', decision: 'edited', detail: '£55.00 → £55.00' },
  ])
  assert.deepEqual(timesheetEntryAdjustmentRows({}), [])
  assert.equal(TIMESHEET_ADJUSTMENTS_HEADING, 'Line manager adjustments')
  assert.match(timesheetAdjustmentsSummary('Al Reed'), /^Al Reed reviewed your timesheet\. /)
  for (const blank of [null, undefined, '']) assert.match(timesheetAdjustmentsSummary(blank), /^Line manager reviewed your timesheet\. /)
})

test('P765: the line under a grey "Generate Timesheet" on a sheet that has not changed since it was signed', () => {
  const flags = [false, true]
  for (const signed of flags) for (const lineManagerSigns of flags) for (const managerSigned of flags) for (const reopened of flags) for (const waitingForPerson of flags) for (const lateOnly of flags) {
    if (reopened && !signed) continue
    // The website, `TimesheetPeriodPage` before 1.178.0 (its lines for a changed sheet stay on the page).
    const website = reopened
      ? lateOnly ? 'late extras wait' : waitingForPerson ? 'bookings changed, sign again' : 'bookings changed, the line manager signs again'
      : !signed
        ? lineManagerSigns
          ? 'Add any expenses or price work, then sign your timesheet. Your line manager will counter-sign before you can generate it.'
          : 'Add any expenses or price work, then confirm and approve your timesheet to unlock Generate Timesheet.'
        : lineManagerSigns
          ? 'Timesheet pending manager signature — Generate Timesheet unlocks after your line manager counter-signs.'
          : 'Re-sign your timesheet to generate it.'
    // The iPhone, `MyTimesheetView`: the same four, whether it changed or not.
    const phone = !signed
      ? lineManagerSigns
        ? 'Add any expenses or price work, then sign your timesheet. Your line manager will counter-sign before you can generate it.'
        : 'Add any expenses or price work, then confirm and approve your timesheet to unlock Generate Timesheet.'
      : lineManagerSigns
        ? 'Timesheet pending manager signature — Generate Timesheet unlocks after your line manager counter-signs.'
        : 'Re-sign your timesheet to generate it.'
    const grey = !(signed && (!lineManagerSigns || managerSigned)) || reopened
    if (!grey) continue
    const now = timesheetGenerateLockedText({ signed, lineManagerSigns })
    assert.equal(now, phone)
    assert.equal(now === website, !reopened)
  }
})

test('every sample is plain JSON', () => {
  for (const sample of androidLastRuleCases()) assert.deepEqual(JSON.parse(JSON.stringify(sample)), sample)
})
