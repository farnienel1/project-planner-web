import { memberDetailText } from '@/lib/canonical/memberDetails'
import { STAFF_TRADE_VALUES, staffTradeLabel } from '@/lib/canonical/staffTrade'
import type { User } from '@/types'

export const STAFF_TRADE_TYPES = STAFF_TRADE_VALUES

/** Preset trades shown in user setup / manage users (excludes the "Other" meta-option). */
export const STAFF_TRADE_PRESETS = STAFF_TRADE_TYPES.filter((trade) => trade !== 'Other')

/** Rulebook 1.125.0 §11 `staffTradeLabel`. */
export function displayTradeType(preset?: string, custom?: string): string {
  return staffTradeLabel(preset, custom)
}

/** The trade a page shows for a person: of somebody whose own company is another one "Not set", or why it is not there. */
export function tradeTextOf(user: Pick<User, 'tradeTypePreset' | 'tradeTypeCustom' | 'detailsHere'>): string {
  const trade = displayTradeType(user.tradeTypePreset, user.tradeTypeCustom)
  return user.detailsHere ? memberDetailText(user.tradeTypePreset || user.tradeTypeCustom ? trade : '', user.detailsHere) : trade
}
