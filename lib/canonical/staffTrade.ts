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

/**
 * 1.147.0 (P285): whether Add user needs a trade: an operative or a manager, never an admin (no level yet: yes).
 * 1.160.0 (owner answer, 23 Dec): false also means none is shown and none is saved (`inviteTradeFields`).
 */
export function inviteNeedsTrade(level: 'admin' | 'manager' | 'operative' | string | null | undefined): boolean {
  return level !== 'admin'
}

/**
 * 1.160.0: the trade Add user saves for the level picked, both fields left out for an admin. The typed trade goes only
 * with "Other". The form keeps what was picked, so a level changed to admin and back loses nothing.
 */
export function inviteTradeFields(
  level: 'admin' | 'manager' | 'operative' | string | null | undefined,
  trade: { tradeTypePreset?: unknown; tradeTypeCustom?: unknown } | null | undefined
): { tradeTypePreset?: string; tradeTypeCustom?: string } {
  if (!inviteNeedsTrade(level)) return {}
  const preset = typeof trade?.tradeTypePreset === 'string' ? trade.tradeTypePreset.trim() : ''
  const custom = typeof trade?.tradeTypeCustom === 'string' ? trade.tradeTypeCustom.trim() : ''
  return { ...(preset ? { tradeTypePreset: preset } : {}), ...(preset === STAFF_TRADE_OTHER && custom ? { tradeTypeCustom: custom } : {}) }
}
