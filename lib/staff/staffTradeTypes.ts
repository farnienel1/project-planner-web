import { staffTradeLabel } from '@/lib/canonical/staffTrade'

export const STAFF_TRADE_TYPES = [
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

/** Preset trades shown in user setup / manage users (excludes the "Other" meta-option). */
export const STAFF_TRADE_PRESETS = STAFF_TRADE_TYPES.filter((trade) => trade !== 'Other')

/** Rulebook 1.125.0 §11 `staffTradeLabel`. */
export function displayTradeType(preset?: string, custom?: string): string {
  return staffTradeLabel(preset, custom)
}
