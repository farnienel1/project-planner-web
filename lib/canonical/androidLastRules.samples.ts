/**
 * Contract fixtures for the last small rules Android waited for (P590, P593 to P596, P130, P131, P759, P765): the trades
 * and the lines of a variation, the photos of a site audit, and two parts of My Timesheets.
 * Plain JSON in; the expected answers are the rulebook's.
 */
import { siteAuditPhotosNotLoadedText } from './siteAuditPhotos'
import { timesheetGenerateLockedText } from './timesheetClarity'
import { timesheetAdjustmentsSummary, timesheetEntryAdjustmentRows } from './timesheetManagerChanges'
import {
  variationLabourMergedLine,
  variationLabourTwin,
  variationMaterialQuantityTyped,
  variationMaterialSuggestions,
  variationMaterialUnitFor,
  variationTradeOptions,
} from './variations'

export const OWN_TRADES = {
  'none of its own': [],
  'its own, out of order, twice and with spaces': ['zulu fitter', '  Alpha mate ', 'alpha MATE', '', '   ', 'Mast climber'],
  'one that is a standard trade': ['welder', 'ELECTRICIAN', 'Rigger'],
}

const labour = (id: string, trade: string, operatives: number, hoursEach: number) => ({ id, trade, hours: operatives * hoursEach, operatives, hoursEach })
export const LABOUR = [labour('L1', 'Electrician', 2, 4), labour('L2', 'Labourer', 1, 7.5), labour('L3', 'Electrician', 1, 3)]
/** A line an older build wrote has no crew. */
export const OLD_LINE = { id: 'L4', trade: 'Welder', hours: 6.5 }

export const QUANTITIES_TYPED: ReadonlyArray<string | null> = [null, '', '   ', ' 2,5 ', '4', '0.001', '1-', '0']
/** A company's material list: one name twice, and one material found by its brand. */
export const VARIATION_CATALOGUE = [
  { name: '2.5mm2 Twin & Earth Cable LSZH', brand: 'Acme', productCode: 'TE25', category: 'Cable', defaultUnit: 'Length' },
  { name: 'Cable clips', brand: '', category: 'Fixings', defaultUnit: 'Box' },
  { name: 'Cable clips', brand: 'Other', category: 'Fixings', defaultUnit: 'Number' },
  { name: 'Back box 35mm', brand: 'Acme', category: 'Boxes', defaultUnit: 'Number' },
  { name: ' ', brand: 'Acme', category: '', defaultUnit: 'Number' },
]
export const MATERIAL_UNITS_STORED: ReadonlyArray<string | null> = ['Number', 'Box', 'box', 'Length', 'Drum', 'Pallet', 'Bag', '', null]

export const PHOTOS: ReadonlyArray<[photos: number, notLoaded: number]> = [[3, 0], [0, 0], [1, 1], [6, 6], [6, 1], [6, 4]]

const entry = (title: string, amount: number, managerDecision: string, managerRevisedAmount: number | null = null) => ({ title, amount, managerDecision, managerRevisedAmount })
export const REVIEWED_SHEET = {
  expenseEntries: [entry('Parking', 12, 'declined'), entry('Fuel', 40.5, 'approved'), entry('Hotel', 1200, 'edited', 1000), entry('Taxi', 9, 'pending', 0)],
  priceWorkEntries: [entry('Extra first fix', 80, 'edited', 60), entry('Second fix', 55, 'edited'), entry('Testing', 30, 'pending')],
}

export function androidLastRuleCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  for (const [name, trades] of Object.entries(OWN_TRADES)) push('variationTradeOptions', name, [trades], variationTradeOptions as never)
  for (const trade of ['Electrician', 'electrician', 'Welder']) push('variationLabourTwin', trade, [LABOUR, trade], variationLabourTwin as never)
  push('variationLabourMergedLine', 'a crew and a crew', [LABOUR[0], { operatives: 3, hoursEach: 2.5 }], variationLabourMergedLine as never)
  push('variationLabourMergedLine', 'quarters of an hour', [LABOUR[1], { operatives: 1, hoursEach: 0.25 }], variationLabourMergedLine as never)
  push('variationLabourMergedLine', 'a line without a crew', [OLD_LINE, { operatives: 2, hoursEach: 1 }], variationLabourMergedLine as never)
  for (const typed of QUANTITIES_TYPED) push('variationMaterialQuantityTyped', `typed ${JSON.stringify(typed)}`, [typed], variationMaterialQuantityTyped as never)
  for (const unit of MATERIAL_UNITS_STORED) push('variationMaterialUnitFor', `unit ${JSON.stringify(unit)}`, [unit], variationMaterialUnitFor as never)
  for (const typed of ['cable', ' 2.5mm LS ', 'BOX', 'acme', 'zzz', '  ', ''])
    push('variationMaterialSuggestions', `typed ${JSON.stringify(typed)}`, [{ typed, catalogue: VARIATION_CATALOGUE }], variationMaterialSuggestions as never)
  for (const [photos, notLoaded] of PHOTOS) push('siteAuditPhotosNotLoadedText', `${notLoaded} of ${photos}`, [{ photos, notLoaded }], siteAuditPhotosNotLoadedText as never)
  push('timesheetEntryAdjustmentRows', 'declined, edited, approved and waiting', [{ ...REVIEWED_SHEET, currency: 'GBP' }], timesheetEntryAdjustmentRows as never)
  push('timesheetEntryAdjustmentRows', 'nothing changed', [{ expenseEntries: [entry('Fuel', 40.5, 'approved')], priceWorkEntries: [], currency: 'EUR' }], timesheetEntryAdjustmentRows as never)
  for (const name of ['Al Reed', '']) push('timesheetAdjustmentsSummary', name || 'no name', [name], timesheetAdjustmentsSummary as never)
  for (const signed of [false, true])
    for (const lineManagerSigns of [true, false])
      push('timesheetGenerateLockedText', `${signed ? 'signed' : 'not signed'}, ${lineManagerSigns ? 'a line manager signs' : 'signs for themselves'}`, [{ signed, lineManagerSigns }], timesheetGenerateLockedText as never)
  return out
}
