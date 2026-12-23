/**
 * Rulebook 1.156.0 §28 (Android P27): the Wholesalers page, moved from web `components/wholesalers/WholesalersScreen.tsx`
 * unchanged — the search, the town in an address, which quotes and orders were sent to a wholesaler, and its figures.
 * An address is shown with `tidyUkPostcodesInText`; a sent line's quantity in the history is `materialSendLineText`.
 */
import { dayKeyInOrganizationZone } from './engine'
import { materialRecordMatches } from './materialSearch'

const lower = (value: unknown): string => (typeof value === 'string' ? value : '').toLowerCase()

type WholesalerRow = {
  name: string
  trade?: string | null
  address?: string | null
  contacts: ReadonlyArray<{ name: string; email: string; phone?: string | null }>
}

/** The town in a one-line address: the part before the last comma, or the whole text when it has only one part. */
export function wholesalerCity(address: string | null | undefined): string {
  if (!address) return ''
  const parts = address
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.length > 1 ? parts[parts.length - 2] : address
}

/** Whether a wholesaler shows for the search text: name, trade, town, or a contact's name, email or phone, without case. */
export function wholesalerMatches(row: WholesalerRow, query: unknown): boolean {
  const needle = (typeof query === 'string' ? query : '').trim().toLowerCase()
  if (!needle) return true
  const has = (value: unknown) => lower(value).includes(needle)
  return (
    has(row.name) ||
    has(row.trade) ||
    has(wholesalerCity(row.address)) ||
    (row.contacts ?? []).some((contact) => has(contact.name) || has(contact.email) || has(contact.phone))
  )
}

/** The wholesalers list: by name without case, matching the search text. */
export function wholesalerList<T extends WholesalerRow>(rows: ReadonlyArray<T> | null | undefined, query?: string | null): T[] {
  return [...(rows ?? [])]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    .filter((row) => wholesalerMatches(row, query))
}

/** A send record as `parseMaterialSendRecordDocument` gives it. */
type SendRow = {
  id: string
  requestType: string
  sentAtMs: number
  recipients: ReadonlyArray<{ email?: string | null; wholesalerName?: string | null }>
}

/** How many sends "Recent activity" shows. */
export const WHOLESALER_RECENT_SENDS = 5

/**
 * What was sent to one wholesaler: every quote or order with a recipient on one of its contacts' emails, or stored
 * under its name (both without case). `recordIds` is newest first and `recentRecordIds` its first five. `totalOrders`
 * counts orders only. `lastSendMs` is the newest send of either kind and `lastOrderMs` the newest order.
 */
export function wholesalerActivity(
  wholesaler: Pick<WholesalerRow, 'name' | 'contacts'>,
  records: ReadonlyArray<SendRow> | null | undefined
): { recordIds: string[]; recentRecordIds: string[]; totalOrders: number; lastSendMs: number | null; lastOrderMs: number | null } {
  const emails = new Set((wholesaler.contacts ?? []).map((contact) => lower(contact.email)).filter(Boolean))
  const name = lower(wholesaler.name)
  const sent = (records ?? [])
    .filter((record) =>
      (record.recipients ?? []).some((recipient) => emails.has(lower(recipient.email)) || (name !== '' && lower(recipient.wholesalerName) === name))
    )
    .sort((a, b) => b.sentAtMs - a.sentAtMs)
  const orders = sent.filter((record) => record.requestType === 'order')
  const recordIds = sent.map((record) => record.id)
  return {
    recordIds,
    recentRecordIds: recordIds.slice(0, WHOLESALER_RECENT_SENDS),
    totalOrders: orders.length,
    lastSendMs: sent[0]?.sentAtMs ?? null,
    lastOrderMs: orders[0]?.sentAtMs ?? null,
  }
}

const SUMMARY_LINES = 3

/** One "Recent activity" row: "Order · 2 items" over "Cable × 2 · Pipe × 1", three lines then "+N more". */
export function wholesalerSendSummary(record: {
  requestType: string
  lines: ReadonlyArray<{ name: string; quantity: number }>
}): { title: string; lines: string } {
  const lines = record.lines ?? []
  const shown = lines
    .slice(0, SUMMARY_LINES)
    .map((line) => `${line.name} × ${line.quantity}`)
    .join(' · ')
  return {
    title: `${record.requestType === 'order' ? 'Order' : 'Quote'} · ${lines.length} item${lines.length === 1 ? '' : 's'}`,
    lines: `${shown || 'No line items'}${lines.length > SUMMARY_LINES ? ` · +${lines.length - SUMMARY_LINES} more` : ''}`,
  }
}

/**
 * Whether a send shows in the quote and order history: the chosen kind, the materials day (the organisation's day of
 * the materials list, else of the send) when one is picked, and a sent line that matches the material search.
 */
export function wholesalerHistoryMatches(
  record: {
    requestType: string
    sentAtMs: number
    materialsDateMs?: number | null
    lines: ReadonlyArray<{ name?: string | null; brand?: string | null; productCode?: string | null; lengthDisplay?: string | null }>
  },
  filter: { requestType: string; dayKey?: string | null; query?: string | null; timeZone: string | null | undefined }
): boolean {
  if (record.requestType !== filter.requestType) return false
  if (filter.dayKey && dayKeyInOrganizationZone(new Date(record.materialsDateMs ?? record.sentAtMs).toISOString(), filter.timeZone) !== filter.dayKey) {
    return false
  }
  if (!(filter.query ?? '').trim()) return true
  return (record.lines ?? []).some((line) =>
    materialRecordMatches(filter.query, {
      name: line.name ?? undefined,
      brand: line.brand ?? undefined,
      productCode: line.productCode ?? undefined,
      length: line.lengthDisplay ?? undefined,
    })
  )
}
