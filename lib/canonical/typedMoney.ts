/**
 * Money as a person types it (P778, P497): one reading for every pay rate and every amount, on every app.
 *
 * "1250", "1,250", "1,250.50", "£1,250" and "18.5" are read; a comma is only ever a thousands comma. A text that could
 * mean two amounts ("1,25", "1.250,50", "1.250") or that has parts of a penny ("18.555") is never guessed or rounded:
 * `error` says how to type it and nothing is saved.
 */
import { CURRENCY_OPTIONS } from './money'

export const TYPED_MONEY_UNCLEAR_MESSAGE = 'Type the amount like 1250, 1,250 or 1,250.50.'

export type TypedMoney = {
  /** The amount, or null for an empty field and for a text that cannot be read. Not rounded, never negative. */
  amount: number | null
  /** What to show when the text cannot be read. Null for an empty field: each form keeps its own rule for that. */
  error: string | null
}

const PLAIN = /^(\d+(\.\d{0,2})?|\.\d{1,2})$/
const WITH_THOUSANDS = /^[1-9]\d{0,2}(,\d{3})+(\.\d{0,2})?$/

/** The currency symbols the company settings offer, the longest first ("CA$" before "$"). */
const SYMBOLS = [...new Set(CURRENCY_OPTIONS.map((row) => row.symbol))].sort((a, b) => b.length - a.length)

function withoutSymbol(text: string): string {
  const typed = text.toLowerCase()
  const front = SYMBOLS.find((row) => typed.startsWith(row.toLowerCase()))
  if (front) return text.slice(front.length).trim()
  const end = SYMBOLS.find((row) => typed.endsWith(row.toLowerCase()))
  return end ? text.slice(0, -end.length).trim() : text
}

/**
 * What a form passes on from a money field it opened with a stored amount: that amount itself while the field still shows
 * it, so 18.375 from before is saved as it is when nobody edited it; else what was typed.
 */
export function moneyFieldValue(typed: string, stored: number | null | undefined): string | number {
  return typeof stored === 'number' && typed.trim() === String(stored) ? stored : typed
}

/** What was typed in a money field. One currency symbol, in front or behind, is left out; a number passes through (`moneyFieldValue`). */
export function typedMoney(typed: unknown): TypedMoney {
  if (typeof typed === 'number') return Number.isFinite(typed) && typed >= 0 ? { amount: typed, error: null } : { amount: null, error: TYPED_MONEY_UNCLEAR_MESSAGE }
  const text = typeof typed === 'string' ? typed.trim() : ''
  if (!text) return { amount: null, error: null }
  const digits = withoutSymbol(text)
  if (!PLAIN.test(digits) && !WITH_THOUSANDS.test(digits)) return { amount: null, error: TYPED_MONEY_UNCLEAR_MESSAGE }
  const amount = Number(digits.replace(/,/g, ''))
  return Number.isFinite(amount) ? { amount, error: null } : { amount: null, error: TYPED_MONEY_UNCLEAR_MESSAGE }
}
