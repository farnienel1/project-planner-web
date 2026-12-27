import { WHOLESALER_CONTACT_REQUIRED_MESSAGE, wholesalerFields } from '@/lib/canonical'
import type { Wholesaler } from '@/types'

/**
 * Why the editor does not save: the first contact with something typed in it that a save would leave out, and what it
 * lacks. Null when a save keeps them all; a wholly empty contact is left out without a word. `opened` is the wholesaler
 * as the editor opened it. Whether a contact is kept is the rulebook's answer (`wholesalerFields`), asked one contact at
 * a time, so one stored without an email from before still saves.
 */
export function wholesalerContactRefusal(draft: Wholesaler, opened: Wholesaler): string | null {
  // The form of a new wholesaler has no name, and its first empty contact is not a stored one.
  const stored = opened.name ? opened : null
  for (const contact of draft.contacts) {
    const name = contact.name.trim()
    const email = contact.email.trim()
    const phone = contact.phone?.trim() ?? ''
    if (!name && !email && !phone) continue
    const { error } = wholesalerFields(
      { name: draft.name, contacts: [contact] },
      stored?.contacts.map((row) => ({ ...row })),
      { nowIso: draft.updatedAt.toISOString(), wholesalerId: opened.id, opened: stored }
    )
    if (error !== WHOLESALER_CONTACT_REQUIRED_MESSAGE) continue
    const lacks = name ? `Add an email for ${name}` : email ? `Add a name for ${email}` : `Add a name and an email for ${phone}`
    // The editor has no Remove button on the only contact.
    return draft.contacts.length > 1 ? `${lacks}, or remove that contact.` : `${lacks}.`
  }
  return null
}
