/**
 * iOS parity source: Views/MaterialsSendListSheet.swift
 * Spec: docs/ios-parity/sections/16-job-tiles.md
 */

import {
  MATERIAL_ORDER_ONE_WHOLESALER_MESSAGE,
  materialOrderWholesalerCheck,
  materialOneOffRecipient,
  materialRecipientEmailKey,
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

/** A typed one-off row (rulebook `materialOneOffRecipient`) with web's row id and the mobile number for WhatsApp. */
export function parseOneOffRecipient(name: string, email: string, phone?: string): OneOffRecipient | null {
  const recipient = materialOneOffRecipient(name, email)
  if (!recipient) return null
  const trimmedPhone = (phone || '').trim()
  return {
    id: `oneoff-${materialRecipientEmailKey(recipient.email)}`,
    ...recipient,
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
 * The ticks of an open send sheet when its list of lines comes in anew. What the person ticked and unticked stays, and a
 * line that arrived meanwhile is not ticked for them (as on the iPhone, which sets the ticks once). Lines that were still
 * loading when it opened get the opening ticks.
 */
export function sendListTicks(input: {
  before: ReadonlyArray<{ id: string }>
  now: ReadonlyArray<{ id: string }>
  chosen: ReadonlySet<string>
  opening: Set<string>
}): Set<string> {
  if (input.before.length === 0) return input.opening
  return new Set(input.now.map((line) => line.id).filter((id) => input.chosen.has(id)))
}
