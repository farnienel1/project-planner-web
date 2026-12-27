/**
 * Variations (rulebook 1.52.0, §22, owner decisions 15 Nov).
 *
 * - **Line types.** Besides labour and materials a variation has **Custom** lines (`customLines`: name, description,
 *   quantity, cost — line total quantity × cost) and **Subcontractor** lines (`subcontractorLines`: the firm picked
 *   from the Subcontractors list or typed, its quote number, cost and quantity — line total cost × quantity). They are
 *   NEW arrays on the variation document, never extra fields inside `labour` / `materials` rows, because older builds
 *   rewrite those rows field by field. Costs are in the organisation currency (`resolveOrganizationCurrency`, shown with
 *   `formatMoney`) and are seen by the people who see variations (admins and managers, `canSeeVariations`).
 * - **Labour keeps the crew.** A labour row stores `operatives` and `hoursEach` beside `hours` (= operatives × hours
 *   each), so "2 × 4h" is not stored as just 8h. A row written by an older build (no crew, or a crew that no longer
 *   multiplies to `hours`) reads as one operative × `hours`.
 * - **Material quantity is a number.** A material row stores `quantityValue` (a number above 0) and `unit`
 *   (`VARIATION_MATERIAL_UNITS`) beside the text `quantity` older builds read ("100m", "4"). Text written by an older
 *   build is parsed when it can be ("100m" → 100 m); text that is not a quantity ("1-") is kept and shown as stored,
 *   with no number.
 * - **Totals** are `variationTotals` (one variation) and `variationListTotals` (a list, deleted rows left out); every
 *   screen and export takes its figures from them.
 * - **Export rows** for the Excel file are `variationExportRows`: one summary row per variation (lines or not) and one
 *   row per line, dates in the organisation zone. Each app draws the workbook itself.
 * - **The tracker** reorders with `variationRenumberPlan`: Submitted and Closed variations (and any whose number is
 *   locked) are pinned — they keep their numbers and do not move; the open variations share their own current numbers
 *   in the new order; a drag never hands out a number held by a deleted or pinned variation, or ever issued and moved
 *   away from, nor (1.107.0) a number that was on a variation sent to the client. 1.107.0: an Open variation's number
 *   may be changed by hand (`variationNumberChangeChoice`) to any number no live variation holds; 1.109.0: a number
 *   that was on a variation sent to the client too, after a question. `variationRenumberConflict` refuses a save when the variations changed since the screen loaded.
 *   Admins and the job's managers renumber (`canRenumberVariations`).
 *
 * Plain inputs only, so iOS calls it through JavaScriptCore.
 */

import { derivedRowId } from './derivedIds'
import { englishInstantDayText, englishInstantStampText } from './englishText'
import { zoneOrLondon } from './dayKeys'
import { normalizeMaterialUnit } from './operationsDocuments'
import { catalogueRecordFromItem, rankMaterialRecords } from './materialSearch'
import { typedMoney } from './typedMoney'
import { documentBool, documentInstantMs, documentNumber } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { stableManagerId, type StaffAccountRole } from './staffAccess'
import {
  DEFAULT_VARIATION_PADDING,
  DEFAULT_VARIATION_PREFIX,
  formatVariationNumber,
  normalizeVariationNumberInput,
  variationNumberKey,
  variationNumberValue,
} from './variationNumbers'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function text(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

/**
 * §1 "Job keys" (P28): the job ids a variation, its tracker and its settings log may be filed under. The stored job
 * document id first; then, when it differs, the id text iPhone builds before 1.8.0 wrote (`stableManagerId`: a UUID in
 * capitals, any other id as its derived UUID). A reader asks for each; a writer always writes the first.
 */
export function variationParentIdForms(parentId: string | null | undefined): string[] {
  const stored = text(parentId)
  if (!stored) return []
  const legacy = stableManagerId(stored)
  return legacy && legacy !== stored ? [stored, legacy] : [stored]
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** Quantities keep three decimals (0.001 is the smallest quantity; review of #330). */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function positive(value: unknown): number | null {
  const n = documentNumber(value)
  return n != null && n > 0 ? n : null
}

function nonNegative(value: unknown): number | null {
  const n = documentNumber(value)
  return n != null && n >= 0 ? n : null
}

// MARK: - Labour

export type VariationLabourCrew = { hours: number; operatives: number; hoursEach: number }

/**
 * The crew of a stored labour row: `operatives` (a whole number ≥ 1) × `hoursEach` (> 0) when both are stored and
 * multiply to `hours` (within 0.01); otherwise one operative × `hours` (rows from older builds).
 */
export function variationLabourCrew(row: Record<string, unknown> | null | undefined): VariationLabourCrew {
  const line = record(row)
  const hours = documentNumber(line.hours) ?? 0
  const operatives = documentNumber(line.operatives)
  const hoursEach = documentNumber(line.hoursEach)
  if (operatives != null && Number.isInteger(operatives) && operatives >= 1 && hoursEach != null && hoursEach > 0 && Math.abs(operatives * hoursEach - hours) < 0.01) {
    return { hours, operatives, hoursEach }
  }
  return { hours, operatives: 1, hoursEach: hours }
}

/** The stored labour row: `hours` = operatives × hours each (rounded to 0.01), with the crew beside it. */
export function variationLabourLineFields(input: { id: unknown; trade: unknown; operatives: unknown; hoursEach: unknown }): {
  id: string
  trade: string
  hours: number
  operatives: number
  hoursEach: number
} {
  const operatives = Math.max(1, Math.trunc(documentNumber(input?.operatives) ?? 1))
  const hoursEach = Math.max(0, documentNumber(input?.hoursEach) ?? 0)
  return { id: text(input?.id), trade: text(input?.trade), hours: round2(operatives * hoursEach), operatives, hoursEach }
}

/** Labour hours as every app shows them: two decimals at most ("7.25", "7.5", "8"; owner 26 Dec, point 26). */
export function variationHoursText(hours: unknown): string {
  return String(round2(documentNumber(hours) ?? 0))
}

/** "2 × 4h" for a crew, "8h" for one operative. */
export function variationLabourText(crew: { operatives?: unknown; hoursEach?: unknown; hours?: unknown }): string {
  const operatives = Math.trunc(documentNumber(crew?.operatives) ?? 1)
  const hours = documentNumber(crew?.hours) ?? 0
  const each = documentNumber(crew?.hoursEach) ?? hours
  const text = variationHoursText
  return operatives > 1 ? `${operatives} × ${text(each)}h = ${text(hours)}h` : `${text(hours)}h`
}

export type VariationOpenLine = {
  kind: 'labour' | 'material' | 'custom' | 'subcontractor'
  /** The trade, or the name typed. */
  name?: unknown
  /** Something else was typed in the box (a cost, a quantity, a description): open without a name too. */
  typed?: boolean | null
  /** Labour: the hours of the whole line. */
  hours?: unknown
  /** A line that is on the variation already is being changed. */
  editing?: boolean | null
}

const OPEN_LINE_WORDS: Record<VariationOpenLine['kind'], string> = {
  labour: 'labour line',
  material: 'material',
  custom: 'custom item',
  subcontractor: 'sub contractor',
}

/**
 * 1.201.0: what a variation's Save says, and it saves nothing, while a line was typed but not added: it left that line out
 * without a word. The first open one of `lines`, in the page's order; null when there is none.
 */
export function variationOpenLineMessage(lines: ReadonlyArray<VariationOpenLine> | null | undefined): string | null {
  for (const line of lines || []) {
    const what = line && OPEN_LINE_WORDS[line.kind]
    const name = text(line?.name)
    if (!what || (!name && line.typed !== true)) continue
    const hours = documentNumber(line.hours) ?? 0
    if (line.editing === true) return `The change to the ${what}${name ? ` (${name})` : ''} is not saved yet. Update it or cancel it first.`
    return `The ${what}${name ? ` (${name}${hours > 0 ? `, ${variationHoursText(hours)} hrs` : ''})` : ''} is not added yet. Add it or clear it first.`
  }
  return null
}

/** The trades every company can pick, in this order (1.178.0, Android P590; moved from web and iPhone, the same list). */
export const VARIATION_STANDARD_TRADES = [
  'Electrician',
  'Approved electrician',
  "Electrician's mate",
  'Plumber',
  'Pipefitter',
  'Ductwork fitter',
  'Ventilation fitter',
  'Sheet metal worker',
  'Gas engineer',
  'Refrigeration engineer',
  'Welder',
  'Insulation engineer',
  'BMS engineer',
  'Fire alarm engineer',
  'Sprinkler fitter',
  'Drainage operative',
  'Commissioning engineer',
  'Testing and inspection',
  'Supervisor',
  'Labourer',
] as const

/**
 * The trades to pick from: the standard ones in their own order, then the company's own (`parseVariationTrades`) A to Z.
 * An own trade that is a standard one, or is there twice, in any letter case, is listed once.
 */
export function variationTradeOptions(customTrades: ReadonlyArray<unknown> | null | undefined): string[] {
  const seen = new Set<string>(VARIATION_STANDARD_TRADES.map((trade) => trade.toLowerCase()))
  const own: string[] = []
  for (const trade of customTrades || []) {
    const name = text(trade)
    const key = name.toLowerCase()
    if (!name || seen.has(key)) continue
    seen.add(key)
    own.push(name)
  }
  own.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  return [...VARIATION_STANDARD_TRADES, ...own]
}

/**
 * 1.178.0 (Android P596 a; moved from web and iPhone): the labour line a new one would repeat, the first with exactly
 * this trade ("Electrician" and "electrician" are two), or null. Asked when "Add" is pressed on a new line, never while
 * an existing line is edited: with one there, the person chooses "Merge" or "Add separate" (a line of its own, as typed).
 */
export function variationLabourTwin(lines: ReadonlyArray<{ id: string; trade?: unknown }> | null | undefined, trade: unknown): string | null {
  return (lines || []).find((line) => line.trade === trade)?.id ?? null
}

/**
 * The question shown with `variationLabourTwin` (the owner's list, 162: the iPhone's words, because they name the hours).
 * `bold` is the first part, `rest` follows it directly. `hoursEach`: the hours each of the line that is there.
 */
export function variationLabourTwinWarning(trade: unknown, hoursEach: unknown): { bold: string; rest: string } {
  return {
    bold: `${typeof trade === 'string' ? trade : ''} is already on this variation`,
    rest: ` at ${variationHoursText(hoursEach)} hrs each. Merge them into one line, or add a second line if this was a separate visit.`,
  }
}

type LabourHoursInput = { operatives?: unknown; hoursEach?: unknown; hours?: unknown }

/** A line's own hours: its crew's (`variationLabourLineFields`), or the stored `hours` of a line without one. */
function labourLineHours(line: LabourHoursInput): number {
  if (documentNumber(line?.hoursEach) == null) return documentNumber(line?.hours) ?? 0
  return variationLabourLineFields({ id: '', trade: '', operatives: line.operatives, hoursEach: line.hoursEach }).hours
}

/**
 * 1.178.0 (Android P594; the iPhone's sum): "Merge". The line that is there keeps its id, trade and place and becomes one
 * operative with both lines' hours. Answers the stored row (`variationLabourLineFields`).
 */
export function variationLabourMergedLine(existing: { id: unknown; trade: unknown } & LabourHoursInput, added: LabourHoursInput) {
  const labour = [existing, added].map((line) => ({ hours: labourLineHours(line) }))
  return variationLabourLineFields({ id: existing.id, trade: existing.trade, operatives: 1, hoursEach: variationTotals({ labour }).labourHours })
}

// MARK: - Materials

export const VARIATION_MATERIAL_UNITS = ['no', 'm', 'box', 'kg'] as const
export type VariationMaterialUnit = (typeof VARIATION_MATERIAL_UNITS)[number]
export const VARIATION_QUANTITY_MAX = 100000
/** The smallest quantity (three decimals are kept). */
export const VARIATION_QUANTITY_MIN = 0.001
export const VARIATION_QUANTITY_MESSAGE = 'Enter the quantity as a number of at least 0.001.'

export function normalizeVariationMaterialUnit(raw: unknown): VariationMaterialUnit | null {
  const value = text(raw).toLowerCase()
  return (VARIATION_MATERIAL_UNITS as readonly string[]).includes(value) ? (value as VariationMaterialUnit) : null
}

/** "100m", "2.5kg", "4" (the text both apps have always stored in `quantity`; `no` prints no unit). */
export function variationMaterialQuantityText(value: number, unit: unknown): string {
  const amount = String(round3(value))
  const u = normalizeVariationMaterialUnit(unit) ?? 'no'
  return u === 'no' ? amount : `${amount}${u}`
}

/** Parse quantity text ("100m", "100 m", "2,5 kg", "4", "4no"): `{ value, unit }`, or null when it is not a quantity. */
export function parseVariationMaterialQuantity(raw: unknown): { value: number; unit: VariationMaterialUnit } | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(no|m|box|kg)?\s*$/i.exec(text(raw))
  if (!match) return null
  const value = Number(match[1].replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0) return null
  return { value, unit: (match[2]?.toLowerCase() as VariationMaterialUnit) || 'no' }
}

export type VariationMaterialQuantity = {
  /** The text to show and to store in `quantity` (as stored when it is not a quantity, e.g. "1-"). */
  quantity: string
  /** The number, or null when the stored text is not a quantity. */
  quantityValue: number | null
  /** The unit; '' with no number. */
  unit: VariationMaterialUnit | ''
}

/** A stored material row's quantity: `quantityValue` + `unit` when stored and agreeing with the text, else the text parsed. */
export function variationMaterialQuantity(row: Record<string, unknown> | null | undefined): VariationMaterialQuantity {
  const line = record(row)
  const stored = typeof line.quantity === 'number' ? String(line.quantity) : text(line.quantity)
  const parsed = parseVariationMaterialQuantity(stored)
  const value = positive(line.quantityValue)
  const unit = normalizeVariationMaterialUnit(line.unit)
  if (value != null && unit && (!stored || (parsed && Math.abs(parsed.value - value) < 1e-9 && parsed.unit === unit))) {
    return { quantity: stored || variationMaterialQuantityText(value, unit), quantityValue: value, unit }
  }
  if (parsed) return { quantity: stored, quantityValue: parsed.value, unit: parsed.unit }
  return { quantity: stored, quantityValue: null, unit: '' }
}

/** Refusal for a typed material quantity, or null. */
export function variationMaterialQuantityError(value: unknown): string | null {
  const n = documentNumber(typeof value === 'string' ? value.replace(',', '.') : value)
  if (n == null || round3(n) < VARIATION_QUANTITY_MIN || n > VARIATION_QUANTITY_MAX) return VARIATION_QUANTITY_MESSAGE
  return null
}

/**
 * 1.178.0 (Android P595; moved from web and iPhone): the quantity of a material as typed. Left blank it is "1"; a comma is
 * a point. Give the answer to `variationMaterialQuantityError` and `variationMaterialLineFields`.
 *
 * Owner 26 Dec, point 27: `notANumber` is the stored text of an old line whose quantity is not one ("1-": its
 * `quantityValue` is null). The box opens with that text, and blank is then not "1": the line is refused until a number is
 * typed. A line stored with a blank quantity is still 1.
 */
export function variationMaterialQuantityTyped(typed: unknown, notANumber?: string | null): string {
  const blank = typeof notANumber === 'string' && notANumber.trim() ? '' : '1'
  return (text(typed) || blank).replace(',', '.')
}

/**
 * 1.178.0 (Android P593, as the iPhone has it): the unit a material picked from the company's list starts
 * with, from the material's own `defaultUnit`: Box → `box`, Length → `m`, anything else → `no`.
 */
export function variationMaterialUnitFor(defaultUnit: unknown): VariationMaterialUnit {
  const unit = normalizeMaterialUnit(defaultUnit)
  return unit === 'Box' ? 'box' : unit === 'Length' ? 'm' : 'no'
}

/** At most this many materials are offered while a name is typed. */
export const VARIATION_MATERIAL_SUGGESTION_LIMIT = 80

/**
 * The materials to offer while the name of a variation's material is typed, best match first, each name once, with the
 * unit it starts with (`variationMaterialUnitFor`). `catalogue`: the company's list. Nothing typed offers nothing.
 */
export function variationMaterialSuggestions(input: {
  typed: unknown
  catalogue: ReadonlyArray<Parameters<typeof catalogueRecordFromItem>[0] & { defaultUnit?: unknown }>
}): { name: string; unit: VariationMaterialUnit }[] {
  const typed = text(input.typed)
  if (!typed) return []
  const byName = new Map<string, { name: string; unit: VariationMaterialUnit }>()
  for (const { index } of rankMaterialRecords(typed, input.catalogue.map(catalogueRecordFromItem), VARIATION_MATERIAL_SUGGESTION_LIMIT)) {
    const name = text(input.catalogue[index].name)
    if (name && !byName.has(name)) byName.set(name, { name, unit: variationMaterialUnitFor(input.catalogue[index].defaultUnit) })
  }
  return [...byName.values()]
}

/** The stored material row: text `quantity` (older builds) + `quantityValue` + `unit`. */
export function variationMaterialLineFields(input: { id: unknown; name: unknown; quantity: unknown; unit: unknown }): {
  id: string
  name: string
  quantity: string
  quantityValue: number
  unit: VariationMaterialUnit
} {
  const value = round3(documentNumber(typeof input?.quantity === 'string' ? input.quantity.replace(',', '.') : input?.quantity) ?? 0)
  const unit = normalizeVariationMaterialUnit(input?.unit) ?? 'no'
  return { id: text(input?.id), name: text(input?.name), quantity: variationMaterialQuantityText(value, unit), quantityValue: value, unit }
}

// MARK: - Custom and subcontractor lines

export type VariationCustomLineDocument = {
  id: string
  idStored: boolean
  name: string
  description: string
  quantity: number
  /** Cost of one, organisation currency. */
  cost: number
  lineTotal: number
}

export type VariationSubcontractorLineDocument = {
  id: string
  idStored: boolean
  /** The `subcontractors/{id}` row picked, or '' when typed. */
  subcontractorId: string
  name: string
  quoteNumber: string
  quantity: number
  cost: number
  lineTotal: number
}

export const VARIATION_COST_MAX = 10_000_000
export const VARIATION_LINE_NAME_MESSAGE = 'Add a name for this line.'
export const VARIATION_COST_MESSAGE = 'Enter the cost as a number of 0 or more.'

/** The id of a custom or subcontractor line stored without one (`derivedRowId`, never random). */
export function variationExtraLineId(
  variationId: unknown,
  kind: 'customLines' | 'subcontractorLines',
  index: number,
  row: Record<string, unknown> | null | undefined
): string {
  const line = record(row)
  return derivedRowId(variationId, kind, index, [text(line.name), text(line.quoteNumber), String(documentNumber(line.quantity) ?? ''), String(documentNumber(line.cost) ?? '')])
}

/** Read `customLines`: rows with a name or a cost; quantity defaults to 1, cost to 0. */
export function parseVariationCustomLines(variationId: unknown, value: unknown): VariationCustomLineDocument[] {
  const out: VariationCustomLineDocument[] = []
  for (const [index, entry] of (Array.isArray(value) ? value : []).entries()) {
    const line = record(entry)
    const name = text(line.name)
    const cost = nonNegative(line.cost) ?? 0
    if (!name && !cost) continue
    const quantity = positive(line.quantity) ?? 1
    out.push({
      id: text(line.id) || variationExtraLineId(variationId, 'customLines', index, line),
      idStored: Boolean(text(line.id)),
      name,
      description: typeof line.description === 'string' ? line.description : '',
      quantity,
      cost,
      lineTotal: variationLineTotal({ quantity, cost }),
    })
  }
  return out
}

/** Read `subcontractorLines`: rows with a name or a cost; quantity defaults to 1, cost to 0. */
export function parseVariationSubcontractorLines(variationId: unknown, value: unknown): VariationSubcontractorLineDocument[] {
  const out: VariationSubcontractorLineDocument[] = []
  for (const [index, entry] of (Array.isArray(value) ? value : []).entries()) {
    const line = record(entry)
    const name = text(line.name)
    const cost = nonNegative(line.cost) ?? 0
    if (!name && !cost) continue
    const quantity = positive(line.quantity) ?? 1
    out.push({
      id: text(line.id) || variationExtraLineId(variationId, 'subcontractorLines', index, line),
      idStored: Boolean(text(line.id)),
      subcontractorId: text(line.subcontractorId),
      name,
      quoteNumber: text(line.quoteNumber),
      quantity,
      cost,
      lineTotal: variationLineTotal({ quantity, cost }),
    })
  }
  return out
}

function costError(cost: unknown): string | null {
  const typed = typeof cost === 'string' ? typedMoney(cost) : null
  if (typed?.error) return typed.error
  const n = typed ? typed.amount : documentNumber(cost)
  return n == null || n < 0 || n > VARIATION_COST_MAX ? VARIATION_COST_MESSAGE : null
}

/** Refusal for a custom line, or null: a name, a quantity above 0 and a cost of 0 or more. */
export function variationCustomLineError(input: { name?: unknown; quantity?: unknown; cost?: unknown }): string | null {
  if (!text(input?.name)) return VARIATION_LINE_NAME_MESSAGE
  return variationMaterialQuantityError(input?.quantity) ?? costError(input?.cost)
}

/** Refusal for a subcontractor line, or null: a firm name, a quantity above 0 and a cost of 0 or more. */
export function variationSubcontractorLineError(input: { name?: unknown; quantity?: unknown; cost?: unknown }): string | null {
  if (!text(input?.name)) return 'Pick a subcontractor or type its name.'
  return variationMaterialQuantityError(input?.quantity) ?? costError(input?.cost)
}

/** A line's cost: a text as it was typed (`typedMoney`), a stored number as it is. */
function money(value: unknown): number {
  return round2((typeof value === 'string' ? typedMoney(value).amount : documentNumber(value)) ?? 0)
}

function amount3(value: unknown): number {
  return round3(documentNumber(typeof value === 'string' ? value.replace(',', '.') : value) ?? 0)
}

/** The stored custom line. */
export function variationCustomLineFields(input: { id: unknown; name: unknown; description?: unknown; quantity: unknown; cost: unknown }): Record<string, unknown> {
  return {
    id: text(input?.id),
    name: text(input?.name),
    description: typeof input?.description === 'string' ? input.description.trim() : '',
    quantity: amount3(input?.quantity),
    cost: money(input?.cost),
  }
}

/** The stored subcontractor line. */
export function variationSubcontractorLineFields(input: {
  id: unknown
  subcontractorId?: unknown
  name: unknown
  quoteNumber?: unknown
  quantity: unknown
  cost: unknown
}): Record<string, unknown> {
  return {
    id: text(input?.id),
    subcontractorId: text(input?.subcontractorId),
    name: text(input?.name),
    quoteNumber: text(input?.quoteNumber),
    quantity: amount3(input?.quantity),
    cost: money(input?.cost),
  }
}

// MARK: - Totals

export type VariationTotalsInput = {
  labour?: ReadonlyArray<{ hours?: unknown }> | null
  materials?: ReadonlyArray<unknown> | null
  customLines?: ReadonlyArray<{ quantity?: unknown; cost?: unknown; lineTotal?: unknown }> | null
  subcontractorLines?: ReadonlyArray<{ quantity?: unknown; cost?: unknown; lineTotal?: unknown }> | null
  evidence?: ReadonlyArray<{ storagePath?: unknown; downloadURL?: unknown }> | null
  isDeleted?: unknown
}

export type VariationTotals = {
  labourHours: number
  materialsCount: number
  customCount: number
  subcontractorCount: number
  customTotal: number
  subcontractorTotal: number
  /** Custom total + subcontractor total (labour and materials carry no price on a variation). */
  costTotal: number
  /** Evidence entries with a storage path or a download URL (the reader's rule). */
  evidenceCount: number
}

/**
 * One custom or subcontractor line's total: quantity (missing or 0 → 1) × cost (missing → 0), rounded to pennies.
 * The reader's `lineTotal`, the totals and every preview use it (a typed quantity "2,5" reads as 2.5; a typed cost is
 * `typedMoney`).
 */
export function variationLineTotal(line: { quantity?: unknown; cost?: unknown } | null | undefined): number {
  const q = documentNumber(typeof line?.quantity === 'string' ? line.quantity.replace(',', '.') : line?.quantity)
  const c = typeof line?.cost === 'string' ? typedMoney(line.cost).amount : documentNumber(line?.cost)
  const quantity = q != null && q > 0 ? q : 1
  const cost = c != null && c >= 0 ? c : 0
  return round2(quantity * cost)
}
const lineTotal = variationLineTotal

/** One variation's figures. Every screen, export and badge takes them from here. */
export function variationTotals(variation: VariationTotalsInput | null | undefined): VariationTotals {
  const v = variation || {}
  const labourHours = round2((v.labour || []).reduce((sum, line) => sum + (documentNumber(line?.hours) ?? 0), 0))
  const customTotal = round2((v.customLines || []).reduce((sum, line) => sum + lineTotal(line), 0))
  const subcontractorTotal = round2((v.subcontractorLines || []).reduce((sum, line) => sum + lineTotal(line), 0))
  const evidenceCount = (v.evidence || []).filter((item) => Boolean(text(item?.storagePath) || text(item?.downloadURL))).length
  return {
    labourHours,
    materialsCount: (v.materials || []).length,
    customCount: (v.customLines || []).length,
    subcontractorCount: (v.subcontractorLines || []).length,
    customTotal,
    subcontractorTotal,
    costTotal: round2(customTotal + subcontractorTotal),
    evidenceCount,
  }
}

/** A list's figures: the sum of `variationTotals` over the variations not deleted. */
export function variationListTotals(variations: ReadonlyArray<VariationTotalsInput> | null | undefined): VariationTotals & { count: number } {
  const out = { labourHours: 0, materialsCount: 0, customCount: 0, subcontractorCount: 0, customTotal: 0, subcontractorTotal: 0, costTotal: 0, evidenceCount: 0, count: 0 }
  for (const row of variations || []) {
    if (!row || documentBool(row.isDeleted) === true) continue
    const t = variationTotals(row)
    out.count += 1
    out.labourHours += t.labourHours
    out.materialsCount += t.materialsCount
    out.customCount += t.customCount
    out.subcontractorCount += t.subcontractorCount
    out.customTotal += t.customTotal
    out.subcontractorTotal += t.subcontractorTotal
    out.evidenceCount += t.evidenceCount
  }
  out.labourHours = round2(out.labourHours)
  out.customTotal = round2(out.customTotal)
  out.subcontractorTotal = round2(out.subcontractorTotal)
  out.costTotal = round2(out.customTotal + out.subcontractorTotal)
  return out
}

/** Who sees variation costs: the people who see variations (admins and super admins, managers; never operatives). */
export function canSeeVariationCosts(role: Partial<StaffAccountRole> | null | undefined): boolean {
  if (!role || role.isOperativeMode === true) return false
  return role.isSuperAdmin === true || role.isAdmin === true || role.isManager === true
}

// MARK: - Evidence

export const VARIATION_EVIDENCE_MAX_FILES = 10

/** The storage paths (else ids) of the evidence on a stored variation. */
export function variationEvidenceKeys(stored: Record<string, unknown> | null | undefined): string[] {
  const out: string[] = []
  for (const entry of Array.isArray(record(stored).evidence) ? (record(stored).evidence as unknown[]) : []) {
    const line = record(entry)
    const key = text(line.storagePath) || text(line.id)
    if (key) out.push(key)
  }
  return out
}

/**
 * Adding evidence to a variation (1.52.0): the stored list (exactly as stored) plus each new entry not already on it,
 * up to `VARIATION_EVIDENCE_MAX_FILES` files, built from the stored document in a transaction so a file someone else
 * added meanwhile is kept. `evidenceCount` is the reader's count (entries with a storage path or a URL).
 *   - `added`: entries this write links;
 *   - `alreadyLinked`: entries already on the variation (by storage path or id) — e.g. a first attempt that committed
 *     although the client saw an error. They ARE linked: never delete their files;
 *   - `refused`: entries left out for the 10-file limit. Only these (and files a fresh read shows are not on the
 *     variation, `variationEvidenceKeys`) may be deleted again by their uploader.
 * `set` is null when nothing is added. Keys are the storage path, else the id.
 */
export function variationEvidenceAddWriteFields(
  stored: Record<string, unknown> | null | undefined,
  entries: ReadonlyArray<Record<string, unknown>> | null | undefined
): { set: { evidence: unknown[]; evidenceCount: number } | null; added: string[]; alreadyLinked: string[]; refused: string[] } {
  const row = record(stored)
  const evidence: unknown[] = Array.isArray(row.evidence) ? [...row.evidence] : []
  const hasFile = (entry: unknown) => {
    const line = record(entry)
    return Boolean(text(line.storagePath) || text(line.downloadURL))
  }
  const paths = new Set(evidence.map((entry) => text(record(entry).storagePath)).filter(Boolean))
  const ids = new Set(evidence.map((entry) => normalizeDocumentId(record(entry).id)).filter(Boolean))
  const added: string[] = []
  const alreadyLinked: string[] = []
  const refused: string[] = []
  for (const entry of entries || []) {
    const line = record(entry)
    const path = text(line.storagePath)
    const id = text(line.id)
    const key = path || id
    if (!path && !text(line.downloadURL)) continue
    if ((path && paths.has(path)) || (id && ids.has(normalizeDocumentId(id)))) {
      alreadyLinked.push(key)
      continue
    }
    if (evidence.filter(hasFile).length >= VARIATION_EVIDENCE_MAX_FILES) {
      refused.push(key)
      continue
    }
    evidence.push({ ...line })
    if (path) paths.add(path)
    if (id) ids.add(normalizeDocumentId(id))
    added.push(key)
  }
  return {
    set: added.length > 0 ? { evidence, evidenceCount: evidence.filter(hasFile).length } : null,
    added,
    alreadyLinked,
    refused,
  }
}

// MARK: - Dates and status words

export const VARIATION_STATUS_LABELS: Readonly<Record<string, string>> = { open: 'Open', submitted: 'Submitted', closed: 'Closed' }

/** "15 Nov 2026" in the organisation zone (London when missing); '' without a time. Fixed English words (1.121.0 §1). */
export function variationDateText(ms: unknown, timeZone?: string | null): string {
  const value = documentInstantMs(ms)
  if (value == null) return ''
  try {
    return englishInstantDayText(new Date(value), timeZone || 'Europe/London', 'dayShortMonthYear')
  } catch {
    return englishInstantDayText(new Date(value), 'Europe/London', 'dayShortMonthYear')
  }
}

/** The numbers a variation had before ("VO-003, VO-005"), oldest first, without its current number. */
export function variationPreviousNumbers(row: { voNumber?: unknown; numberHistory?: ReadonlyArray<{ from?: unknown }> | null }): string[] {
  const current = text(row?.voNumber).toLowerCase()
  const out: string[] = []
  for (const entry of row?.numberHistory || []) {
    const from = text(entry?.from)
    if (!from || from.toLowerCase() === current || out.some((value) => value.toLowerCase() === from.toLowerCase())) continue
    out.push(from)
  }
  return out
}

// MARK: - Export rows

export type VariationExportInput = VariationTotalsInput & {
  id?: unknown
  voNumber?: unknown
  heading?: unknown
  description?: unknown
  status?: unknown
  createdByName?: unknown
  createdAtMs?: unknown
  numberHistory?: ReadonlyArray<{ from?: unknown }> | null
  labour?: ReadonlyArray<{ trade?: unknown; hours?: unknown; operatives?: unknown; hoursEach?: unknown }> | null
  materials?: ReadonlyArray<{ name?: unknown; quantity?: unknown; quantityValue?: unknown; unit?: unknown }> | null
  customLines?: ReadonlyArray<{ name?: unknown; description?: unknown; quantity?: unknown; cost?: unknown }> | null
  subcontractorLines?: ReadonlyArray<{ name?: unknown; quoteNumber?: unknown; quantity?: unknown; cost?: unknown }> | null
}

export type VariationExportSummaryRow = {
  voNumber: string
  heading: string
  description: string
  status: string
  raisedBy: string
  raisedOn: string
  labourHours: number
  materialLines: number
  customTotal: number | null
  subcontractorTotal: number | null
  totalCost: number | null
  evidenceCount: number
  previousNumbers: string
}

export type VariationExportLineRow = {
  voNumber: string
  type: 'Labour' | 'Material' | 'Custom' | 'Subcontractor'
  description: string
  /** A number, or the stored text when a legacy material quantity is not a number ("1-"); null when none. */
  quantity: number | string | null
  unit: string
  hours: number | null
  cost: number | null
  lineTotal: number | null
  quoteNumber: string
  subcontractor: string
}

export const VARIATION_EXPORT_SUMMARY_COLUMNS = [
  { key: 'voNumber', label: 'VO no.' },
  { key: 'heading', label: 'Heading' },
  { key: 'description', label: 'Description' },
  { key: 'status', label: 'Status' },
  { key: 'raisedBy', label: 'Raised by' },
  { key: 'raisedOn', label: 'Raised on' },
  { key: 'labourHours', label: 'Labour hours' },
  { key: 'materialLines', label: 'Material lines' },
  { key: 'customTotal', label: 'Custom total' },
  { key: 'subcontractorTotal', label: 'Subcontractor total' },
  { key: 'totalCost', label: 'Total cost' },
  { key: 'evidenceCount', label: 'Evidence' },
  { key: 'previousNumbers', label: 'Previous VO numbers' },
] as const

export const VARIATION_EXPORT_LINE_COLUMNS = [
  { key: 'voNumber', label: 'VO' },
  { key: 'type', label: 'Type' },
  { key: 'description', label: 'Description' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'unit', label: 'Unit' },
  { key: 'hours', label: 'Hours' },
  { key: 'cost', label: 'Cost' },
  { key: 'lineTotal', label: 'Line total' },
  { key: 'quoteNumber', label: 'Quote number' },
  { key: 'subcontractor', label: 'Subcontractor' },
] as const

/** Columns that hold money (drawn in the organisation currency; left out when costs are hidden). */
export const VARIATION_EXPORT_COST_KEYS = ['customTotal', 'subcontractorTotal', 'totalCost', 'cost', 'lineTotal'] as const

function byNumber(a: VariationExportInput, b: VariationExportInput): number {
  const diff = variationNumberValue(a.voNumber) - variationNumberValue(b.voNumber)
  if (diff !== 0) return diff
  return (documentInstantMs(a.createdAtMs) ?? 0) - (documentInstantMs(b.createdAtMs) ?? 0)
}

/**
 * The rows of the variations workbook (1.52.0, owner decision 15 Nov): every variation not deleted — with or without
 * lines — in VO-number order, `summaryRows` (one per variation) with `summaryTotals`, and `lineRows` (one per labour,
 * material, custom and subcontractor line). Dates are the organisation zone ("15 Nov 2026"); quantities, hours and
 * money are numbers with the unit in its own column. With `includeCost` false every money cell is null.
 */
export function variationExportRows(
  variations: ReadonlyArray<VariationExportInput> | null | undefined,
  options: { timeZone?: string | null; currency?: string | null; includeCost?: boolean } = {}
): {
  currency: string
  includeCost: boolean
  summaryColumns: typeof VARIATION_EXPORT_SUMMARY_COLUMNS
  lineColumns: typeof VARIATION_EXPORT_LINE_COLUMNS
  summaryRows: VariationExportSummaryRow[]
  summaryTotals: { count: number; labourHours: number; materialLines: number; customTotal: number | null; subcontractorTotal: number | null; totalCost: number | null; evidenceCount: number }
  lineRows: VariationExportLineRow[]
} {
  const includeCost = options.includeCost !== false
  const cost = (n: number) => (includeCost ? n : null)
  const rows = [...(variations || [])].filter((row) => row && documentBool(row.isDeleted) !== true).sort(byNumber)
  const summaryRows: VariationExportSummaryRow[] = []
  const lineRows: VariationExportLineRow[] = []
  for (const row of rows) {
    const t = variationTotals(row)
    const voNumber = text(row.voNumber)
    summaryRows.push({
      voNumber,
      heading: text(row.heading),
      description: typeof row.description === 'string' ? row.description.trim() : '',
      status: VARIATION_STATUS_LABELS[text(row.status).toLowerCase()] ?? 'Open',
      raisedBy: text(row.createdByName),
      raisedOn: variationDateText(row.createdAtMs, options.timeZone),
      labourHours: t.labourHours,
      materialLines: t.materialsCount,
      customTotal: cost(t.customTotal),
      subcontractorTotal: cost(t.subcontractorTotal),
      totalCost: cost(t.costTotal),
      evidenceCount: t.evidenceCount,
      previousNumbers: variationPreviousNumbers(row).join(', '),
    })
    for (const line of row.labour || []) {
      const crew = variationLabourCrew(line as Record<string, unknown>)
      lineRows.push({
        voNumber,
        type: 'Labour',
        description: text(line?.trade),
        quantity: crew.operatives,
        unit: crew.operatives === 1 ? 'operative' : 'operatives',
        hours: round2(crew.hours),
        cost: null,
        lineTotal: null,
        quoteNumber: '',
        subcontractor: '',
      })
    }
    for (const line of row.materials || []) {
      const q = variationMaterialQuantity(line as Record<string, unknown>)
      lineRows.push({
        voNumber,
        type: 'Material',
        description: text(line?.name),
        quantity: q.quantityValue ?? (q.quantity || null),
        unit: q.unit,
        hours: null,
        cost: null,
        lineTotal: null,
        quoteNumber: '',
        subcontractor: '',
      })
    }
    for (const line of row.customLines || []) {
      const quantity = positive(line?.quantity) ?? 1
      const each = nonNegative(line?.cost) ?? 0
      const description = [text(line?.name), typeof line?.description === 'string' ? line.description.trim() : ''].filter(Boolean).join(' — ')
      lineRows.push({ voNumber, type: 'Custom', description, quantity, unit: '', hours: null, cost: cost(each), lineTotal: cost(variationLineTotal({ quantity, cost: each })), quoteNumber: '', subcontractor: '' })
    }
    for (const line of row.subcontractorLines || []) {
      const quantity = positive(line?.quantity) ?? 1
      const each = nonNegative(line?.cost) ?? 0
      lineRows.push({
        voNumber,
        type: 'Subcontractor',
        description: text(line?.name),
        quantity,
        unit: '',
        hours: null,
        cost: cost(each),
        lineTotal: cost(variationLineTotal({ quantity, cost: each })),
        quoteNumber: text(line?.quoteNumber),
        subcontractor: text(line?.name),
      })
    }
  }
  const totals = variationListTotals(rows)
  return {
    currency: text(options.currency) || 'GBP',
    includeCost,
    summaryColumns: VARIATION_EXPORT_SUMMARY_COLUMNS,
    lineColumns: VARIATION_EXPORT_LINE_COLUMNS,
    summaryRows,
    summaryTotals: {
      count: totals.count,
      labourHours: totals.labourHours,
      materialLines: totals.materialsCount,
      customTotal: cost(totals.customTotal),
      subcontractorTotal: cost(totals.subcontractorTotal),
      totalCost: cost(totals.costTotal),
      evidenceCount: totals.evidenceCount,
    },
    lineRows,
  }
}

/** The workbook's file name: "{job number}-variations.xlsx" (letters, digits, - and _ only). */
export function variationExportFileName(jobNumber: unknown): string {
  const base = text(jobNumber).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return `${base || 'variations'}-variations.xlsx`
}

/** The words of the variations Excel file (P140): both sheets' names, the header block, the totals row, the logo. */
export const VARIATION_WORKBOOK_TEXT = {
  summarySheet: 'Variations',
  linesSheet: 'Line items',
  company: 'Company',
  job: 'Job',
  generated: 'Generated',
  logo: 'Company logo',
} as const

export type VariationWorkbookText = {
  /** The first line of sheet 1. */
  summaryTitle: string
  /** The lines under it, label then value, in order. */
  header: Array<{ label: string; value: string }>
  /** The first cell of the totals row. */
  totalsLabel: string
  /** The first and second lines of sheet 2. */
  linesTitle: string
  linesSubtitle: string
}

/**
 * The text a phone or web writes around the rows of `variationExportRows`: "Generated 15 Nov 2026, 14:05 by Sam Lee"
 * (organisation zone), the job as "C123 · Station Rd", "Totals (4)". Drawing the workbook stays in each app.
 */
export function variationWorkbookText(input: {
  companyName?: string | null
  jobNumber?: string | null
  jobName?: string | null
  generatedAtMs: number
  generatedBy?: string | null
  timeZone: string
  /** `summaryTotals.count` of `variationExportRows`. */
  count: number
}): VariationWorkbookText {
  const job = [input.jobNumber, input.jobName].filter(Boolean).join(' · ')
  const generatedAt = englishInstantStampText(new Date(input.generatedAtMs), zoneOrLondon(input.timeZone))
  return {
    summaryTitle: VARIATION_WORKBOOK_TEXT.summarySheet,
    header: [
      { label: VARIATION_WORKBOOK_TEXT.company, value: input.companyName ?? '' },
      { label: VARIATION_WORKBOOK_TEXT.job, value: job },
      { label: VARIATION_WORKBOOK_TEXT.generated, value: input.generatedBy ? `${generatedAt} by ${input.generatedBy}` : generatedAt },
    ],
    totalsLabel: `Totals (${input.count})`,
    linesTitle: VARIATION_WORKBOOK_TEXT.linesSheet,
    linesSubtitle: job,
  }
}

// MARK: - Tracker renumbering

export type VariationRenumberInputRow = {
  id?: unknown
  voNumber?: unknown
  status?: unknown
  isDeleted?: unknown
  voNumberLocked?: unknown
  sequence?: unknown
  numberHistory?: ReadonlyArray<{ from?: unknown; to?: unknown } | null | undefined> | null
  /** 1.107.0: with `submittedAt`, `closedAt` and `voNumberLocked`, whether it was ever sent (`variationWasEverSent`). */
  statusHistory?: ReadonlyArray<{ status?: unknown } | null | undefined> | null
  submittedAt?: unknown
  closedAt?: unknown
}

export const VARIATION_STATUS_TOKENS = ['open', 'submitted', 'closed'] as const
export type VariationStatusToken = (typeof VARIATION_STATUS_TOKENS)[number]

/** open / submitted / closed (any case; `sent` → submitted, `complete(d)` / `done` → closed). Unknown → open. */
export function normalizeVariationStatus(raw: unknown): VariationStatusToken {
  const value = text(raw).toLowerCase()
  if (value === 'submitted' || value === 'sent') return 'submitted'
  if (value === 'closed' || value === 'complete' || value === 'completed' || value === 'done') return 'closed'
  return 'open'
}

/**
 * Submitted and Closed variations keep their numbers and do not move (owner 15 Nov). 1.63.0 (owner decision 17 Nov,
 * B): the status decides (`normalizeVariationStatus`, so a legacy `sent` / `complete` / `done` pins too); a stored
 * `voNumberLocked` no longer pins on its own (it is written with the status, `variationStatusWriteFields`), so a
 * variation changed back to Open is unpinned and draggable again, even when an older save left the lock behind
 * (`variationStaleNumberLocks`).
 */
export function variationIsPinned(row: VariationRenumberInputRow | null | undefined): boolean {
  return normalizeVariationStatus(row?.status) !== 'open'
}

/**
 * 1.63.0 (§22, bug of 17 Nov): the status write of a variation — `{ status, voNumberLocked }`, written together in ONE
 * partial update with the app's own `statusHistory` entry and stamps. The status is read with
 * `normalizeVariationStatus` (the same reader `variationIsPinned` uses, so a legacy word never locks one way and pins
 * the other); Submitted and Closed lock the number, Open clears the lock, so a reopened variation is unpinned in the
 * same write and the security rules (which read the stored `voNumberLocked`) accept its next renumber. Before 1.63.0
 * web kept the lock on reopen.
 */
export function variationStatusWriteFields(status: unknown): { status: VariationStatusToken; voNumberLocked: boolean } {
  const next = normalizeVariationStatus(status)
  return { status: next, voNumberLocked: next !== 'open' }
}

/**
 * 1.63.0: the ids of stored variations that are Open but still carry `voNumberLocked: true` (left by a reopen before
 * 1.63.0). The rules refuse a number change while that stored lock is true, so before a renumber the app clears it
 * with its own update (`{ voNumberLocked: false }`, a user action, §1) and only then saves the new order. Deleted rows
 * are left alone.
 */
export function variationStaleNumberLocks(rows: ReadonlyArray<VariationRenumberInputRow> | null | undefined): string[] {
  return (rows || [])
    .filter((row) => row && text(row.id) && documentBool(row.isDeleted) !== true)
    .filter((row) => documentBool(row.voNumberLocked) === true && !variationIsPinned(row))
    .map((row) => text(row.id))
}

/**
 * 1.63.0 (review of #388): the one tracker order — stored `sequence` (missing = 0), then the VO number's value, then
 * the id (without case). `variationRenumberPlan` reads the stored order with it and every screen that shows the
 * tracker order (the tracker, the variations list while the tracker is on) sorts with it, so opening the tracker on a
 * job whose variations were never given positions (no `sequence`, or all the same — the tracker was never switched
 * on before 1.63.0) plans no number change until someone moves a row. Before, the screen broke ties by creation date
 * and the plan by number, so the first drop also swapped rows nobody moved.
 */
export function compareVariationTrackerOrder(
  a: Pick<VariationRenumberInputRow, 'id' | 'voNumber' | 'sequence'>,
  b: Pick<VariationRenumberInputRow, 'id' | 'voNumber' | 'sequence'>
): number {
  return (
    (documentNumber(a.sequence) ?? 0) - (documentNumber(b.sequence) ?? 0) ||
    variationNumberValue(a.voNumber) - variationNumberValue(b.voNumber) ||
    normalizeDocumentId(a.id).localeCompare(normalizeDocumentId(b.id))
  )
}

/** The ids of the live (not deleted) variations in the tracker order (`compareVariationTrackerOrder`). */
export function variationTrackerOrder(rows: ReadonlyArray<VariationRenumberInputRow> | null | undefined): string[] {
  return (rows || [])
    .filter((row) => row && text(row.id) && documentBool(row.isDeleted) !== true)
    .slice()
    .sort(compareVariationTrackerOrder)
    .map((row) => text(row.id))
}

export type VariationRenumberPlanRow = {
  id: string
  from: string
  to: string
  changed: boolean
  pinned: boolean
  /** 1-based position in the new order. */
  sequence: number
  sequenceChanged: boolean
}

/**
 * The new numbers for a tracker order (1.52.0; replaces web's `previewRenumber`). `rows` are the STORED variations of
 * the job (deleted included). The live ones keep their places in the stored order (by `sequence`, then number):
 * a pinned variation (`variationIsPinned`) stays in its place and keeps its number — it never moves; the open
 * variations fill the other places in the order given by `order` (ids; pinned ids in it are only checked, ids missing
 * from it follow in their stored order). The open variations take the pool of their own current numbers sorted lowest
 * first — leaving out any number a deleted or pinned variation holds, and duplicates — and, when the pool runs short,
 * new numbers above every number ever issued on the job (current numbers and every `numberHistory` entry), so a drag
 * never hands out a number ever issued (§22). 1.107.0: a number that was on a variation sent to the client is never
 * given to another variation — an ever-sent open variation (`variationWasEverSent`) and an open variation already
 * holding such a number keep their own numbers when they move — and a number the row's own last renumber gave it (its
 * last `numberHistory` entry's `to`; a Change number entry or a drag's, `variationNumberChangeChoice`) stays with it
 * even when a removed variation holds it too (1.109.0: sent to the client or not); any other open holder of that
 * number is repaired. Pass every variation with `status`, `statusHistory`,
 * `submittedAt`, `closedAt`, `voNumberLocked` and `numberHistory`, removed ones included. `sequence` is the 1-based place. `refused` is `VARIATION_PINNED_MESSAGE` when `order` puts a
 * pinned variation in another place than its own (the plan then keeps it in its place; a save must refuse); `locked`
 * is `VARIATION_ORDER_LOCKED_MESSAGE` when the tracker's order is locked (`orderLocked`) — nothing may be renumbered.
 * The live preview while dragging and the save use the same plan.
 */
export function variationRenumberPlan(input: {
  rows: ReadonlyArray<VariationRenumberInputRow> | null | undefined
  order?: ReadonlyArray<unknown> | null
  prefix?: string | null
  padding?: number | null
  orderLocked?: unknown
}): { rows: VariationRenumberPlanRow[]; changes: VariationRenumberPlanRow[]; refused: string | null } {
  const prefix = text(input?.prefix) || DEFAULT_VARIATION_PREFIX
  const padding = Number.isFinite(Number(input?.padding)) && Number(input?.padding) >= 1 ? Number(input?.padding) : DEFAULT_VARIATION_PADDING
  const all = (input?.rows || []).filter((row) => row && text(row.id))
  const live = all.filter((row) => documentBool(row.isDeleted) !== true)
  const stored = [...live].sort(compareVariationTrackerOrder)
  const byKey = new Map(live.map((row) => [normalizeDocumentId(row.id), row]))
  const givenOrder = (input?.order || []).map((id) => normalizeDocumentId(id)).filter((key) => byKey.has(key))
  let refused: string | null = null
  // A pinned row may appear in `order` only at its own place.
  const fullOrderGiven = givenOrder.length === live.length
  stored.forEach((row, index) => {
    if (!variationIsPinned(row)) return
    const at = givenOrder.indexOf(normalizeDocumentId(row.id))
    if (at >= 0 && fullOrderGiven && at !== index) refused = VARIATION_PINNED_MESSAGE
  })
  const openSeen = new Set<string>()
  const openOrder: VariationRenumberInputRow[] = []
  for (const key of givenOrder) {
    const row = byKey.get(key)!
    if (variationIsPinned(row) || openSeen.has(key)) continue
    openSeen.add(key)
    openOrder.push(row)
  }
  for (const row of stored) {
    const key = normalizeDocumentId(row.id)
    if (!variationIsPinned(row) && !openSeen.has(key)) {
      openSeen.add(key)
      openOrder.push(row)
    }
  }
  let next = 0
  const ordered = stored.map((row) => (variationIsPinned(row) ? row : openOrder[next++]))

  // 1.107.0: an open variation whose OWN last renumber gave it its current number (its LAST `numberHistory` entry's
  // `to` is that number — a Change number entry, or a drag's; both write the same shape) keeps it, even when a removed
  // variation also holds it: that reuse was allowed and confirmed (`variationNumberChangeChoice`). 1.109.0 (owner
  // decision 7 Dec): also when the removed variation was sent to the client (`variationNumberReuseSentConfirm`). Only
  // that row skips the reserved check; any other open holder of the same number (a duplicate from older data with no
  // such entry) is still repaired (moved to a free number), as before 1.107.0. A plan never hands such a number out.
  const lastTo = (row: VariationRenumberInputRow) => {
    const history = row.numberHistory || []
    return history.length > 0 ? text(history[history.length - 1]?.to).toLowerCase() : ''
  }
  const ownRenumberGave = (row: VariationRenumberInputRow, n: string) => !!n && lastTo(row) === n
  // Numbers held by a removed variation (read as removed first, whatever its status — 1.109.0) and by a live pinned one.
  const reservedRemoved = new Set<string>()
  const reservedPinned = new Set<string>()
  for (const row of all) {
    const n = text(row.voNumber).toLowerCase()
    if (!n) continue
    if (documentBool(row.isDeleted) === true) reservedRemoved.add(n)
    else if (variationIsPinned(row)) reservedPinned.add(n)
  }
  const reservedFor = (row: VariationRenumberInputRow, n: string) =>
    reservedPinned.has(n) || (reservedRemoved.has(n) && !ownRenumberGave(row, n))
  // 1.107.0 (owner 7 Dec): a number that was on a variation sent to the client (`variationWasEverSent`: current number
  // or any `numberHistory` entry, live or removed) is never handed to another variation. An open variation that was
  // ever sent (submitted, then reopened) may still move, but keeps its own number; an open variation that already holds
  // such a number (given before the other one was sent) keeps it too. Neither number enters the shared pool.
  const sentKeys = new Set<string>()
  for (const row of all) {
    if (!variationWasEverSent(row)) continue
    for (const value of [row.voNumber, ...(row.numberHistory || []).flatMap((entry) => [entry?.from, entry?.to])]) {
      const key = variationNumberKey(text(value))
      if (key) sentKeys.add(key)
    }
  }
  const keepsOwnNumber = (row: VariationRenumberInputRow) => {
    const n = text(row.voNumber)
    if (!n || variationIsPinned(row)) return false
    if (variationWasEverSent(row)) return true
    return sentKeys.has(variationNumberKey(n)) && !reservedFor(row, n.toLowerCase())
  }
  let highest = 0
  for (const row of all) {
    highest = Math.max(highest, variationNumberValue(row.voNumber))
    for (const entry of row.numberHistory || []) highest = Math.max(highest, variationNumberValue(entry?.from), variationNumberValue(entry?.to))
  }
  const poolSeen = new Set<string>()
  for (const row of openOrder) if (keepsOwnNumber(row)) poolSeen.add(text(row.voNumber).toLowerCase())
  const free = openOrder.filter((row) => !keepsOwnNumber(row))
  const pool: string[] = []
  for (const row of free) {
    const n = text(row.voNumber)
    const key = n.toLowerCase()
    if (!n || reservedFor(row, key) || poolSeen.has(key) || sentKeys.has(variationNumberKey(n))) continue
    poolSeen.add(key)
    pool.push(n)
  }
  pool.sort((a, b) => variationNumberValue(a) - variationNumberValue(b))
  while (pool.length < free.length) {
    highest += 1
    pool.push(formatVariationNumber(highest, prefix, padding))
  }
  let cursor = 0
  const out: VariationRenumberPlanRow[] = ordered.map((row, index) => {
    const from = text(row.voNumber)
    const pinned = variationIsPinned(row)
    const to = pinned || keepsOwnNumber(row) ? from : pool[cursor++]
    const sequence = index + 1
    return {
      id: text(row.id),
      from,
      to,
      changed: to !== from,
      pinned,
      sequence,
      sequenceChanged: Math.trunc(documentNumber(row.sequence) ?? NaN) !== sequence,
    }
  })
  if (documentBool(input?.orderLocked) === true) refused = VARIATION_ORDER_LOCKED_MESSAGE
  return { rows: out, changes: out.filter((row) => row.changed || row.sequenceChanged), refused }
}

/**
 * 1.108.0 (§22, bug of 7 Dec in 1.107.0; session-lead choice, owner to confirm): the tracker place (`sequence`) a
 * variation takes when its number is changed to `number` — the place its new number belongs, so the next
 * `variationRenumberPlan` sees the open variations already in number order and proposes nothing. Before 1.108.0 the
 * change kept the old place, so a number that broke the order (VO-003 → VO-011 above VO-004 and VO-005) showed at once
 * as a pending renumber (VO-011 → VO-004, …) that the next drag saved, undoing the change.
 *
 * Only the changed variation moves: it takes the stored `sequence` of another live variation (`variations`: the
 * STORED variations of the job, removed included, plus any variation shown that is stored only in its settings
 * copies — the same list `variationNumberChangeChoice` gets), and the tie is broken by
 * the number (`compareVariationTrackerOrder`), so it sits right before or after that variation. Integer places only,
 * nothing else is written; a later drag writes 1…n again as always. Of the places tried (its own, then every other
 * live variation's), in order: one where `variationRenumberPlan` leaves the changed variation its new number; then
 * the fewest numbers the plan would change; then the fewest live variations (Submitted / Closed included) on the
 * wrong side of it by number, so it sits in number order where it can; then its own place (null: nothing to write —
 * e.g. a job never given places, which sorts by number); then the place nearest where it stood; then the lowest.
 * A pending renumber among OTHER open variations that was there before the change (out-of-order older data) may
 * remain; the changed variation is never part of it when any place avoids that. Submitted and Closed variations are
 * never written and keep their order among the others. Null as well when the variation is not live and Open, or
 * `number` is blank.
 */
export function variationNumberChangeSequence(input: {
  variations: ReadonlyArray<VariationRenumberInputRow | null | undefined> | null | undefined
  variationId: unknown
  number: unknown
  tracker?: { prefix?: unknown; padding?: unknown } | null
}): number | null {
  const rows = (input?.variations || []).filter((row): row is VariationRenumberInputRow => !!row && !!text(row.id))
  const key = normalizeDocumentId(input?.variationId)
  const at = key ? rows.findIndex((row) => normalizeDocumentId(row.id) === key) : -1
  const to = text(input?.number)
  if (at < 0 || !to) return null
  const target = rows[at]
  if (documentBool(target.isDeleted) === true || variationIsPinned(target)) return null
  const prefix = text(input?.tracker?.prefix) || null
  const padding = Number.isFinite(Number(input?.tracker?.padding)) ? Number(input?.tracker?.padding) : null
  const from = text(target.voNumber)
  const renamed: VariationRenumberInputRow = {
    ...target,
    voNumber: to,
    numberHistory: [...(target.numberHistory || []), { from, to }],
  }
  const own = documentNumber(target.sequence) ?? 0
  const before = variationTrackerOrder(rows).indexOf(text(target.id))
  const candidates = new Set<number>([own])
  rows.forEach((row, index) => {
    if (index !== at && documentBool(row.isDeleted) !== true) candidates.add(documentNumber(row.sequence) ?? 0)
  })
  const wanted = variationNumberValue(to)
  type Score = { sequence: number; keeps: number; changes: number; outOfOrder: number; distance: number }
  let best: Score | null = null
  const better = (a: Score, b: Score) =>
    a.keeps - b.keeps || a.changes - b.changes || a.outOfOrder - b.outOfOrder || a.distance - b.distance || a.sequence - b.sequence
  for (const sequence of candidates) {
    const trial = rows.map((row, index) => (index === at ? { ...renamed, sequence } : row))
    const plan = variationRenumberPlan({ rows: trial, prefix, padding })
    const place = plan.rows.findIndex((row) => normalizeDocumentId(row.id) === key)
    const score: Score = {
      sequence,
      // 0 when the plan leaves the changed variation its new number, 1 when a drag would hand it another.
      keeps: plan.rows[place]?.to === to ? 0 : 1,
      changes: plan.rows.filter((row) => row.changed).length,
      // Live variations (pinned included) on the wrong side of it by number.
      outOfOrder: plan.rows.filter((row, index) => {
        const value = variationNumberValue(row.from)
        return index < place ? value > wanted : index > place ? value < wanted : false
      }).length,
      distance: sequence === own ? -1 : Math.abs(place - before),
    }
    if (!best || better(score, best) < 0) best = score
  }
  return best && best.sequence !== own ? best.sequence : null
}

export const VARIATION_ORDER_LOCKED_MESSAGE = 'The order is locked. Unlock it in the tracker to move or renumber variations.'

/**
 * A save of a tracker order must not leave a renumbered row with only its settings copies: an older iPhone build can
 * save a variation to `settings/variationItem_{id}` / the settings log without `variations/{id}`. When a changed row
 * (`changes`) has no `variations/{id}` document (`storedIds`, without case), the save is refused with this message,
 * naming the variations, so no duplicate number is left behind. Null when every changed row has its document.
 */
export function variationRenumberMissingRefusal(
  changes: ReadonlyArray<{ id: string; from: string }> | null | undefined,
  storedIds: ReadonlyArray<unknown> | null | undefined
): string | null {
  const have = new Set((storedIds || []).map((id) => normalizeDocumentId(id)))
  const missing = (changes || []).filter((row) => !have.has(normalizeDocumentId(row.id))).map((row) => row.from || 'a variation')
  if (missing.length === 0) return null
  return `${missing.join(', ')} ${missing.length === 1 ? 'was' : 'were'} saved by an older iPhone and ${missing.length === 1 ? 'has' : 'have'} no main record yet. Open ${missing.length === 1 ? 'it' : 'each one'} on the Variations page and press Save, then reorder again. Nothing was renumbered.`
}

export const VARIATION_RENUMBER_STALE_MESSAGE = 'Someone else changed the variations — reload'
export const VARIATION_PINNED_MESSAGE = 'Submitted and closed variations keep their numbers. They cannot be moved.'

/**
 * VO tracker wording shared by every app (1.105.0, §22; owner answers 23 Nov on iOS #273). The words only: who may
 * reopen is the status control's rule, who may unlock is `canRenumberVariations`, and the write is
 * `variationStatusWriteFields('open')` / `variationTrackerWriteFields(stored, { kind: 'unlockOrder' })`.
 */
export const VARIATION_REOPEN_TO_MOVE_TEXT = 'To move it, reopen it: change its status back to Open.'
export const VARIATION_REOPEN_ASK_TEXT = 'An admin or a manager can reopen it.'
export const VARIATION_REOPEN_BUTTON_LABEL = 'Reopen'
export const VARIATION_UNLOCK_ORDER_BUTTON_LABEL = 'Unlock order'
export const VARIATION_ORDER_UNLOCKED_MESSAGE = 'Order unlocked. You can drag open variations again.'
export const VARIATION_ORDER_SAVED_NO_CHANGE_MESSAGE = 'Order saved. No numbers changed.'
export const VARIATION_RENUMBER_COPIES_FAILED_TEXT = 'The copy older iPhone builds read did not all update — save again.'

/**
 * What the tracker says when someone tries to move a Submitted or Closed variation: "VO-003 is submitted and locked."
 * then `VARIATION_PINNED_MESSAGE` (only the message for an unknown or Open status). `mayReopen` adds how to unpin it:
 * true (the viewer may change its status) → `VARIATION_REOPEN_TO_MOVE_TEXT`, false → `VARIATION_REOPEN_ASK_TEXT`,
 * left out → nothing more.
 */
export function variationPinnedMoveText(
  row: { voNumber?: unknown; status?: unknown } | null | undefined,
  options?: { mayReopen?: boolean | null } | null
): string {
  const label = VARIATION_STATUS_LABELS[text(row?.status).toLowerCase()]
  const name = text(row?.voNumber) || 'This variation'
  const base = label && label !== 'Open' ? `${name} is ${label.toLowerCase()} and locked. ${VARIATION_PINNED_MESSAGE}` : VARIATION_PINNED_MESSAGE
  const mayReopen = options?.mayReopen
  if (mayReopen === true) return `${base} ${VARIATION_REOPEN_TO_MOVE_TEXT}`
  if (mayReopen === false) return `${base} ${VARIATION_REOPEN_ASK_TEXT}`
  return base
}

/** After Reopen on a pinned variation: "VO-003 is open again. Drag it to its new place." */
export function variationReopenedMessage(voNumber: unknown): string {
  return `${text(voNumber) || 'The variation'} is open again. Drag it to its new place.`
}

/**
 * After a tracker save: `VARIATION_ORDER_SAVED_NO_CHANGE_MESSAGE` when no number changed, else
 * "Saved: VO-004 → VO-003, VO-003 → VO-004."; either way followed by `VARIATION_RENUMBER_COPIES_FAILED_TEXT` when a
 * settings copy failed (a save that only writes positions writes the copies too; review of #498).
 */
export function variationRenumberSavedMessage(
  changed: ReadonlyArray<{ from?: unknown; to?: unknown }> | null | undefined,
  copiesFailed?: boolean | null
): string {
  const rows = (changed || []).filter((row) => row && text(row.from) !== text(row.to))
  const saved = rows.length === 0 ? VARIATION_ORDER_SAVED_NO_CHANGE_MESSAGE : `Saved: ${rows.map((row) => `${text(row.from)} → ${text(row.to)}`).join(', ')}.`
  return copiesFailed ? `${saved} ${VARIATION_RENUMBER_COPIES_FAILED_TEXT}` : saved
}

/**
 * A tracker save that failed for another reason than the stale or pinned refusal (those are shown alone):
 * "Nothing was renumbered: {reason}", or "Nothing was renumbered." with no reason.
 */
export function variationRenumberFailedMessage(reason: unknown): string {
  const why = text(reason)
  return why ? `Nothing was renumbered: ${why}` : 'Nothing was renumbered.'
}

function renumberFingerprint(rows: ReadonlyArray<VariationRenumberInputRow> | null | undefined): string {
  return (rows || [])
    .filter((row) => row && text(row.id))
    .map((row) => [normalizeDocumentId(row.id), text(row.voNumber).toLowerCase(), Math.trunc(documentNumber(row.sequence) ?? 0), text(row.status).toLowerCase(), documentBool(row.isDeleted) === true ? 1 : 0].join('|'))
    .sort()
    .join('\n')
}

/**
 * Whether the variations changed since the tracker screen loaded them (`base`) — another number, position, status,
 * a removal or a new variation in the stored copy (`live`, read in the save's transaction). A save is refused then
 * with `VARIATION_RENUMBER_STALE_MESSAGE`.
 */
export function variationRenumberConflict(
  base: ReadonlyArray<VariationRenumberInputRow> | null | undefined,
  live: ReadonlyArray<VariationRenumberInputRow> | null | undefined
): boolean {
  return renumberFingerprint(base) !== renumberFingerprint(live)
}

/**
 * Who reorders and renumbers variations in the tracker (1.52.0): admins and super admins outside operative mode, and
 * a manager who is one of the job's managers (`isJobManager`, passed as `managesJob`). Operatives never.
 */
export function canRenumberVariations(role: Partial<StaffAccountRole> | null | undefined, options: { managesJob?: boolean } = {}): boolean {
  if (!role || role.isOperativeMode === true) return false
  if (role.isSuperAdmin === true || role.isAdmin === true) return true
  return role.isManager === true && options.managesJob === true
}

// MARK: - Changing the number of an open variation (1.107.0, owner decision 7 Dec "Build it now")

/** A stored variation as the number change reads it: the renumber row plus what shows it was ever sent. */
export type VariationNumberChangeRow = VariationRenumberInputRow

/**
 * 1.107.0: whether a variation was ever sent to the client — Submitted or Closed now (`variationIsPinned`), a stored
 * `voNumberLocked` (left by a reopen before 1.63.0), a `submittedAt` / `closedAt` stamp, or any `statusHistory` entry
 * that is not Open. A removed variation's numbers may be reused only when this is false.
 */
export function variationWasEverSent(row: VariationNumberChangeRow | null | undefined): boolean {
  if (!row) return false
  if (variationIsPinned(row)) return true
  if (documentBool(row.voNumberLocked) === true) return true
  if (documentInstantMs(row.submittedAt) != null || documentInstantMs(row.closedAt) != null) return true
  return (row.statusHistory || []).some((entry) => entry != null && normalizeVariationStatus(entry.status) !== 'open')
}

export const VARIATION_NUMBER_CHANGE_NOT_ALLOWED_MESSAGE = "Only an admin or one of the job's managers can change a VO number."
export const VARIATION_NUMBER_CHANGE_NOT_FOUND_MESSAGE = 'This variation was removed or has not loaded yet. Reload and try again.'
export const VARIATION_NUMBER_CHANGE_PINNED_MESSAGE = 'Submitted and closed variations keep their numbers. To change it, reopen it first.'
export const VARIATION_NUMBER_CHANGE_BLANK_MESSAGE = 'Enter a VO number.'
export const VARIATION_NUMBER_CHANGE_UNCHANGED_MESSAGE = 'That is already its number.'
export const VARIATION_NUMBER_CHANGE_BUTTON_LABEL = 'Change number'
export const VARIATION_NUMBER_REUSE_CONFIRM_BUTTON_LABEL = 'Use it again'

/** "Enter the number like VO-004 (or just 4)." in the tracker's format. */
export function variationNumberFormatMessage(prefix?: unknown, padding?: unknown): string {
  const p = text(prefix) || DEFAULT_VARIATION_PREFIX
  const width = Number.isFinite(Number(padding)) && Number(padding) >= 1 ? Number(padding) : DEFAULT_VARIATION_PADDING
  return `Enter the number like ${formatVariationNumber(4, p, width)} (or just 4).`
}

/**
 * "VO-003 was on a variation sent to the client, so it can never be used again. Pick another number." 1.109.0 (owner
 * decision 7 Dec): no longer returned by `variationNumberChangeChoice` — a number sent to the client may be used again
 * after `variationNumberReuseSentConfirm`. Kept for older script callers (iOS 1.107.0 / 1.108.0 tests); do not show it.
 */
export function variationNumberRetiredMessage(voNumber: unknown): string {
  return `${text(voNumber)} was on a variation sent to the client, so it can never be used again. Pick another number.`
}

/** "VO-003 is already used on this job. Pick another number." (the new-variation wording). */
export function variationNumberTakenMessage(voNumber: unknown): string {
  return `${text(voNumber)} is already used on this job. Pick another number.`
}

/** The question before reusing a removed variation's number (never sent to the client). */
export function variationNumberReuseRemovedConfirm(voNumber: unknown): string {
  const n = text(voNumber)
  return `${n} belonged to a removed variation that was never sent to the client. Use ${n} again for this variation?`
}

/**
 * 1.109.0 (owner decision 7 Dec): the question before reusing a number that was on a variation sent to the client —
 * one since removed ("VO-002 was on a variation sent to the client that has since been removed. …") or one since
 * renumbered, named by its number now ("… that is now VO-006. …"). Both say the client may already have that number.
 */
export function variationNumberReuseSentConfirm(voNumber: unknown, nowNumber?: unknown): string {
  const n = text(voNumber)
  const now = text(nowNumber)
  const which = now ? `that is now ${now}` : 'that has since been removed'
  return `${n} was on a variation sent to the client ${which}. The client may already have a ${n}. Use ${n} again for this variation?`
}

/** The question before reusing a number another open variation had before a renumber (never sent to the client). */
export function variationNumberReuseRenumberedConfirm(voNumber: unknown, nowNumber: unknown): string {
  const n = text(voNumber)
  return `${n} was used before by ${text(nowNumber) || 'another variation'}, which was never sent to the client. Use ${n} again for this variation?`
}

export type VariationNumberChangeChoice =
  | { ok: true; number: string; needsConfirm: string | null }
  | { ok: false; message: string }

/**
 * 1.107.0 (§22, owner decision 7 Dec, supersedes 15 Nov for open variations): whether `typed` may become the number
 * of the variation `variationId`, from the tracker. `variations` are the STORED variations of the job, removed
 * included, plus any variation shown that is stored only in its settings copies (no `variations/{id}` document; its
 * numbers still count) — each with `numberHistory`, `status`, `statusHistory`, `submittedAt`, `closedAt`,
 * `voNumberLocked`; `tracker` gives `prefix`, `padding` and `orderLocked`. In order:
 * - only `canRenumberVariations(role, { managesJob })` — `VARIATION_NUMBER_CHANGE_NOT_ALLOWED_MESSAGE`;
 * - the variation must be live — `VARIATION_NUMBER_CHANGE_NOT_FOUND_MESSAGE`; and Open (`variationIsPinned`) —
 *   `VARIATION_NUMBER_CHANGE_PINNED_MESSAGE`; and the order not locked — `VARIATION_ORDER_LOCKED_MESSAGE`;
 * - the typed text is read with `normalizeVariationNumberInput` ("4" / "vo4" → "VO-004") — blank
 *   `VARIATION_NUMBER_CHANGE_BLANK_MESSAGE`, otherwise `variationNumberFormatMessage`; its own number →
 *   `VARIATION_NUMBER_CHANGE_UNCHANGED_MESSAGE`;
 * - numbers compare by `variationNumberKey` ("VO-4" = "VO-004"). A number another live (not removed) variation holds
 *   now, whatever its status — `variationNumberTakenMessage`;
 * - 1.109.0 (owner decision 7 Dec): any other number may be used, after a question when it was on another variation
 *   that was ever sent to the client (`variationWasEverSent`; its current number or any `numberHistory` entry, live or
 *   removed) — `needsConfirm` = `variationNumberReuseSentConfirm(number, nowNumber)`, naming the live variation's number
 *   now, or none when every such variation was removed. Before 1.109.0 that number was retired and refused
 *   (`variationNumberRetiredMessage`, no longer returned);
 * - otherwise a number a removed, never-sent variation holds or held is allowed after a question
 *   (`variationNumberReuseRemovedConfirm`), and so is one another open, never-sent variation had before a renumber
 *   (`variationNumberReuseRenumberedConfirm`). The sent question wins over these. The variation's own earlier numbers
 *   need no question.
 * `number` is what is written (`variationNumberChangeWriteFields`). The write re-runs this on the stored copies.
 */
export function variationNumberChangeChoice(input: {
  typed: unknown
  variationId: unknown
  variations: ReadonlyArray<VariationNumberChangeRow | null | undefined> | null | undefined
  tracker?: { prefix?: unknown; padding?: unknown; orderLocked?: unknown } | null
  role: Partial<StaffAccountRole> | null | undefined
  managesJob?: boolean | null
}): VariationNumberChangeChoice {
  if (!canRenumberVariations(input?.role, { managesJob: input?.managesJob === true })) {
    return { ok: false, message: VARIATION_NUMBER_CHANGE_NOT_ALLOWED_MESSAGE }
  }
  const rows = (input?.variations || []).filter((row): row is VariationNumberChangeRow => !!row && !!text(row.id))
  const key = normalizeDocumentId(input?.variationId)
  const target = key ? rows.find((row) => normalizeDocumentId(row.id) === key) : undefined
  if (!target || documentBool(target.isDeleted) === true) return { ok: false, message: VARIATION_NUMBER_CHANGE_NOT_FOUND_MESSAGE }
  if (variationIsPinned(target)) return { ok: false, message: VARIATION_NUMBER_CHANGE_PINNED_MESSAGE }
  if (documentBool(input?.tracker?.orderLocked) === true) return { ok: false, message: VARIATION_ORDER_LOCKED_MESSAGE }
  const prefix = text(input?.tracker?.prefix) || DEFAULT_VARIATION_PREFIX
  const rawPadding = Number(input?.tracker?.padding)
  const padding = Number.isFinite(rawPadding) && rawPadding >= 1 ? rawPadding : DEFAULT_VARIATION_PADDING
  const read = normalizeVariationNumberInput(input?.typed, prefix, padding)
  if (read.error === 'blank') return { ok: false, message: VARIATION_NUMBER_CHANGE_BLANK_MESSAGE }
  if (read.error) return { ok: false, message: variationNumberFormatMessage(prefix, padding) }
  const number = read.number
  const wanted = variationNumberKey(number)
  if (wanted === variationNumberKey(target.voNumber)) return { ok: false, message: VARIATION_NUMBER_CHANGE_UNCHANGED_MESSAGE }
  const issued = (row: VariationNumberChangeRow) => {
    const out = [text(row.voNumber)]
    for (const entry of row.numberHistory || []) {
      if (!entry) continue
      out.push(text(entry.from), text(entry.to))
    }
    return out.filter(Boolean).map(variationNumberKey)
  }
  const others = rows.filter((row) => row !== target && normalizeDocumentId(row.id) !== key)
  if (others.some((row) => documentBool(row.isDeleted) !== true && variationNumberKey(row.voNumber) === wanted)) {
    return { ok: false, message: variationNumberTakenMessage(number) }
  }
  // 1.109.0 (owner decision 7 Dec): a number that was on a variation sent to the client may be used again, after a
  // question. A live (renumbered) one is named by its number now; otherwise it was removed.
  const sent = others.filter((row) => variationWasEverSent(row) && issued(row).includes(wanted))
  if (sent.length > 0) {
    const live = sent.find((row) => documentBool(row.isDeleted) !== true)
    return { ok: true, number, needsConfirm: variationNumberReuseSentConfirm(number, live ? live.voNumber : null) }
  }
  if (others.some((row) => documentBool(row.isDeleted) === true && issued(row).includes(wanted))) {
    return { ok: true, number, needsConfirm: variationNumberReuseRemovedConfirm(number) }
  }
  const renumbered = others.find((row) => issued(row).includes(wanted))
  if (renumbered) return { ok: true, number, needsConfirm: variationNumberReuseRenumberedConfirm(number, renumbered.voNumber) }
  return { ok: true, number, needsConfirm: null }
}

/**
 * 1.107.0: what the screens say about a removed variation's number, one text for both apps (replaces the hard-coded
 * "Its number is retired and never reused"). 1.109.0 (owner decision 7 Dec): a number sent to the client is no longer
 * retired — new variations never get it, but it may be given to an open variation after a question.
 */
export const VARIATION_REMOVE_NUMBER_TEXT =
  "New variations will not get its number. An admin or the job's manager can still give it to an open variation, but is asked first."

/** The Remove question: "Remove VO-003? If it was never sent … The other numbers stay as they are." */
export function variationRemoveConfirmText(voNumber: unknown): string {
  return `Remove ${text(voNumber) || 'this variation'}? ${VARIATION_REMOVE_NUMBER_TEXT} The other numbers stay as they are.`
}

/** The tracker's "How the tracker works" note on numbers (1.107.0; 1.109.0 wording). */
export const VARIATION_TRACKER_NUMBER_NOTE =
  "New variations and drags never reuse a number, and the others do not close a gap. An admin or the job's manager can give an open variation any number no live variation has, and is asked first if another variation had that number before."

/** The help page's sentence on VO numbers (1.107.0; 1.109.0 wording). */
export const VARIATION_NUMBER_HELP_TEXT =
  "New variations always get a new number, and dragging never reuses one. In the tracker, an admin or the job's manager can give an open variation any number no live variation has, and is asked first if another variation had that number before."
