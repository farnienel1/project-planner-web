/**
 * iOS parity source: Views/MaterialsSendListSheet.swift
 * Spec: docs/ios-parity/sections/16-job-tiles.md
 */

import {
  MATERIAL_ORDER_ONE_WHOLESALER_MESSAGE,
  materialOrderWholesalerCheck,
  materialQuantityWriteFields,
  partitionMaterialsForResend as rulebookPartitionMaterialsForResend,
  resendHeadline,
  resendSubheadline,
} from '@/lib/canonical'
import type { ProjectMaterialLine, Wholesaler } from '@/types'

export type MaterialSendRequestType = 'quote' | 'order'

export type OneOffRecipient = {
  id: string
  name: string
  email: string
  phone?: string
}

export type SendListContact = {
  id?: string
  name: string
  email: string
  phone?: string
  wholesalerId?: string
  wholesalerName?: string
}

export function wholesalerIdsForSelectedContacts(
  wholesalers: Pick<Wholesaler, 'id' | 'contacts'>[],
  selectedContactIds: Set<string> | string[]
): string[] {
  const selected = selectedContactIds instanceof Set ? selectedContactIds : new Set(selectedContactIds)
  const ids: string[] = []
  for (const wholesaler of wholesalers) {
    if (wholesaler.contacts.some((contact) => selected.has(contact.id))) {
      ids.push(wholesaler.id)
    }
  }
  return ids
}

/** Rulebook 1.135.0 P400 `materialOrderWholesalerCheck`: an order goes to one wholesaler; a quote may go to several. */
export function orderBlockedForMultipleWholesalers(
  requestType: MaterialSendRequestType,
  wholesalers: Pick<Wholesaler, 'id' | 'contacts'>[],
  selectedContactIds: Set<string> | string[]
): boolean {
  return !materialOrderWholesalerCheck({
    requestType,
    wholesalerIds: wholesalerIdsForSelectedContacts(wholesalers, selectedContactIds),
  }).ok
}

/**
 * Rulebook 1.135.0 P401 `partitionMaterialsForResend`, returning the lines themselves (the rulebook returns their ids)
 * in the order given.
 */
export function partitionMaterialsForResend<T extends Pick<ProjectMaterialLine, 'id' | 'status'>>(
  materials: T[],
  requestType: MaterialSendRequestType
) {
  const split = rulebookPartitionMaterialsForResend(materials, requestType)
  const byId = (ids: string[]) => {
    const wanted = new Set(ids)
    return materials.filter((item) => wanted.has(String(item.id)))
  }
  return {
    alreadyQuoted: byId(split.alreadyQuoted),
    alreadyOrdered: byId(split.alreadyOrdered),
    fresh: byId(split.fresh),
    needsDialog: split.needsDialog,
  }
}

export { resendHeadline, resendSubheadline }

export function parseOneOffRecipient(name: string, email: string, phone?: string): OneOffRecipient | null {
  const trimmedName = name.trim()
  const trimmedEmail = email.trim()
  if (!trimmedName || !trimmedEmail.includes('@')) return null
  const trimmedPhone = (phone || '').trim()
  return {
    id: `oneoff-${trimmedEmail.toLowerCase()}`,
    name: trimmedName,
    email: trimmedEmail,
    ...(trimmedPhone ? { phone: trimmedPhone } : {}),
  }
}

export function buildRecipientSnapshots(
  wholesalers: Pick<Wholesaler, 'id' | 'name' | 'contacts'>[],
  selectedContactIds: Set<string> | string[],
  oneOffRecipients: OneOffRecipient[]
): SendListContact[] {
  const selected = selectedContactIds instanceof Set ? selectedContactIds : new Set(selectedContactIds)
  const contacts: SendListContact[] = []
  for (const wholesaler of wholesalers) {
    for (const contact of wholesaler.contacts) {
      if (!selected.has(contact.id)) continue
      contacts.push({
        id: contact.id,
        name: contact.name,
        email: contact.email,
        phone: contact.phone,
        wholesalerId: wholesaler.id,
        wholesalerName: wholesaler.name,
      })
    }
  }
  for (const recipient of oneOffRecipients) {
    contacts.push({
      id: recipient.id,
      name: recipient.name,
      email: recipient.email,
      phone: recipient.phone,
    })
  }
  return contacts
}

export function supplierGreeting(contactName: string, sendAsPlainText: boolean): string {
  const trimmed = contactName.trim()
  if (!trimmed) return 'there'
  if (sendAsPlainText) return trimmed
  return trimmed.split(/\s+/)[0] || trimmed
}

/** Rulebook 1.135.0 P400 words. */
export const MULTIPLE_WHOLESALER_ORDER_MESSAGE = MATERIAL_ORDER_ONE_WHOLESALER_MESSAGE

/**
 * Rulebook 1.48.0 §28: the quantity fields a send carries for one line — the order unit and what is in one (for
 * `materialLineText` in the email, WhatsApp and the send record), plus the old unit and length text for older
 * readers of the payload.
 */
export function materialSendQuantityFields(
  item: Pick<ProjectMaterialLine, 'quantity' | 'unit' | 'orderUnit' | 'contentAmount' | 'contentMeasure' | 'quantityText'>
) {
  // The old unit and length text with the nearest old meaning (`materialQuantityWriteFields`), so an older iPhone's
  // history still shows "100 Lengths · 1 m" for a Metre line and an older email function still prints the length.
  const legacy = materialQuantityWriteFields(item)
  const length = typeof legacy.length === 'string' ? legacy.length : ''
  const lengthUnit = typeof legacy.lengthUnit === 'string' ? legacy.lengthUnit.toLowerCase() : 'm'
  return {
    quantity: item.quantity,
    unit: String(legacy.unit ?? item.unit),
    lengthDisplay: length ? `${length} ${lengthUnit}` : undefined,
    orderUnit: item.orderUnit,
    contentAmount: item.contentAmount,
    contentMeasure: item.contentMeasure,
    quantityText: item.quantityText,
  }
}
