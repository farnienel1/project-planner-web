import { STAFF_TRADE_VALUES, staffTradeLabel } from '@/lib/canonical/staffTrade'

export const STAFF_TRADE_TYPES = STAFF_TRADE_VALUES

/** Preset trades shown in user setup / manage users (excludes the "Other" meta-option). */
export const STAFF_TRADE_PRESETS = STAFF_TRADE_TYPES.filter((trade) => trade !== 'Other')

/** Rulebook 1.125.0 §11 `staffTradeLabel`. */
export function displayTradeType(preset?: string, custom?: string): string {
  return staffTradeLabel(preset, custom)
}
