/**
 * Rulebook 1.125.0 §11 (Android P197): a person's trade as shown on every app, from `tradeTypePreset` and
 * `tradeTypeCustom`. The preset; "Other" (or no preset) shows the typed trade; "—" when there is none. The same answer
 * web (`displayTradeType`) and iOS (`StaffTradeType.displayLabel`) gave.
 */
export function staffTradeLabel(preset: unknown, custom?: unknown): string {
  const chosen = typeof preset === 'string' ? preset.trim() : ''
  const typed = typeof custom === 'string' ? custom.trim() : ''
  if (!chosen) return typed || '—'
  return chosen === 'Other' ? typed || 'Other' : chosen
}

/**
 * Rulebook 1.128.0 §11 (Android P227): the trades the picker offers, in the iPhone's order. Stored as
 * `tradeTypePreset`; with "Other", the typed trade is `tradeTypeCustom`.
 */
export const STAFF_TRADE_VALUES = [
  'Electrician',
  'Plumber',
  'AC Engineer',
  'Ventilation',
  'Gas Engineer',
  'Carpenter',
  'Roofer',
  'Bricklayer',
  'Groundworker',
  'Finance',
  'Contract Manager',
  'Project Manager',
  'Site Manager',
  'Supervisor',
  'Installer',
  'Commissioning Engineer',
  'Programmer',
  'Scaffolder',
  'Brick & Block',
  'Dryliner',
  'Painter & Decorator',
  'Demolition Operative',
  'Steel Fixer',
  'Plant Operator',
  'Other',
] as const
export const STAFF_TRADE_TYPES: ReadonlyArray<{ value: string; label: string }> = STAFF_TRADE_VALUES.map((value) => ({ value, label: value }))
export const STAFF_TRADE_OTHER = 'Other'

/** A trade is picked, and "Other" has its own words. */
export function staffTradeComplete(preset: unknown, custom?: unknown): boolean {
  const chosen = typeof preset === 'string' ? preset.trim() : ''
  if (!chosen) return false
  return chosen !== STAFF_TRADE_OTHER || (typeof custom === 'string' && custom.trim() !== '')
}
