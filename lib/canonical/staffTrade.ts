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
