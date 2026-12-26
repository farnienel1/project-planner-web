'use strict'

/**
 * Recipient rules for `sendEmail` (see templates.js for which template uses which). A caller never chooses a free
 * address:
 *   - 'invitation'          the email stored on `invitations/{data.invitationId}`, an unused invitation of this
 *                           organisation (invite set-up, password reset link).
 *   - 'member'              an active member of the organisation (`organizationMemberActive`), found by their users
 *                           document email (leave cancelled).
 *   - 'self'                the caller's own sign-in email from the ID token only, an active member of the
 *                           organisation (timesheet export; rulebook 1.54.1 §16, the web route's
 *                           `timesheetExportRecipientCheck` rule: exported invoices go to the exporter only).
 *   - 'wholesaler_or_self'  a contact email on one of the organisation's `wholesalers` documents
 *                           (`parseWholesalerDocument`), the caller's own email for their copy, and at most 3 typed
 *                           addresses not saved on a wholesaler (`materialOrderRecipientCheck`, rulebook 1.15.0)
 *                           (material request).
 *   - 'server'              web server mail only (server key): the web route already decided the address.
 *
 * `reader` is the Firestore access, injected so the rules are tested without Firebase:
 *   getInvitation(id) → data | null
 *   usersByEmail(email, orgId, memberIds) → [{ id, data }]
 *   getMembership(uid, orgId) → data | null
 *   listWholesalers(orgId) → [{ id, data }]
 */

const canonical = require('../loadCanonical')
const { clamp, isValidEmail, normalizeEmail, sanitizeHeader } = require('./text')
const { isUuid } = require('./templates')

class RecipientError extends Error {
  constructor(message, status = 403) {
    super(message)
    this.name = 'RecipientError'
    this.status = status
  }
}

function normalizedRecipientList(to, maxRecipients) {
  const list = Array.isArray(to) ? to : typeof to === 'string' ? [to] : []
  const emails = []
  for (const raw of list) {
    if (!isValidEmail(raw)) throw new RecipientError('Every recipient must be a valid email address', 400)
    const email = normalizeEmail(raw)
    if (!emails.includes(email)) emails.push(email)
  }
  if (emails.length === 0) throw new RecipientError('At least one recipient is required', 400)
  if (emails.length > maxRecipients) throw new RecipientError(`At most ${maxRecipients} recipients`, 400)
  return emails
}

async function invitationRecipients(emails, ctx) {
  const invitationId = String(ctx.data.invitationId || '').trim()
  if (!isUuid(invitationId)) throw new RecipientError('invitationId is required', 400)
  const invitation = await ctx.reader.getInvitation(invitationId)
  if (!invitation) throw new RecipientError('Invitation not found', 404)
  const invitationOrg = String(invitation.organizationId || '').trim().toLowerCase()
  if (invitationOrg !== ctx.orgId.toLowerCase()) throw new RecipientError('Invitation does not belong to this organisation')
  if (invitation.isUsed === true) throw new RecipientError('Invitation has already been used')
  const invitationEmail = normalizeEmail(invitation.email)
  if (emails.length !== 1 || emails[0] !== invitationEmail) {
    throw new RecipientError("The recipient must be the invitation's email")
  }
  return [{ email: invitationEmail, invitationId, invitation }]
}

async function memberByEmail(email, ctx) {
  // Rulebook §1 anchored people (the `members` keys and the creator) and the caller, whichever company their account names.
  const org = ctx.org || {}
  const members = org.members && typeof org.members === 'object' ? org.members : {}
  const memberIds = [...Object.keys(members), org.creatorUserId, ctx.caller && ctx.caller.uid].map((id) => String(id || '').trim())
  const rows = await ctx.reader.usersByEmail(email, ctx.orgId, memberIds)
  for (const row of rows) {
    const membership = await ctx.reader.getMembership(row.id, ctx.orgId)
    const result = canonical.organizationMemberActive({
      organizationId: ctx.orgId,
      userId: row.id,
      organization: ctx.org,
      user: row.data,
      membership,
    })
    if (result && result.member && result.active) return { id: row.id, data: row.data }
  }
  return null
}

async function memberRecipients(emails, ctx) {
  const recipients = []
  for (const email of emails) {
    const member = await memberByEmail(email, ctx)
    if (!member) throw new RecipientError(`${email} is not an active member of this organisation`)
    recipients.push({ email, userId: member.id, user: member.data })
  }
  return recipients
}

/**
 * `data.recipientNames` (optional): `{ "<address, lower case>": "<name>" }`, the name each of the request's own
 * addresses is greeted by. Null when it is not sent (older app builds). An address that is not in `to` is not read, so
 * a name never adds a recipient.
 */
function requestedNames(value, emails) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const names = new Map()
  for (const [key, name] of Object.entries(value)) {
    const email = normalizeEmail(key)
    // Well formed: a claim stores the name (`storedRecipientNames`), and half a cut emoji cannot be stored.
    const cleaned = sanitizeHeader(clamp(name, 120), 120).toWellFormed()
    if (cleaned && emails.includes(email)) names.set(email, cleaned)
  }
  return names
}

async function wholesalerOrSelfRecipients(emails, ctx) {
  const contacts = new Map()
  for (const row of await ctx.reader.listWholesalers(ctx.orgId)) {
    const firm = canonical.parseWholesalerDocument(row.id, row.data)
    if (!firm) continue
    for (const contact of firm.contacts) {
      const email = normalizeEmail(contact.email)
      if (email && !contacts.has(email)) contacts.set(email, { wholesalerId: firm.id, contactName: contact.name || '' })
    }
  }
  // Rulebook 1.15.0 `materialOrderRecipientCheck`: saved wholesaler contacts, the sender's copy, and at most
  // `MATERIAL_ORDER_TYPED_RECIPIENTS_MAX` (3) typed addresses not saved on a wholesaler.
  const check = canonical.materialOrderRecipientCheck({
    recipients: emails,
    savedContactEmails: [...contacts.keys()],
    senderEmail: ctx.caller.email,
  })
  if (!check.ok) throw new RecipientError(check.message, 400)
  const typed = new Set(check.typed)
  const self = normalizeEmail(ctx.caller.email)
  const names = requestedNames(ctx.data.recipientNames, emails)
  // With names in the request nobody is greeted by somebody else's (`greetByOwnName`).
  const greeting = (email, saved) => (names ? { contactName: names.get(email) || saved, greetByOwnName: true } : { contactName: saved })
  const recipients = []
  for (const email of emails) {
    const contact = contacts.get(email)
    if (contact) recipients.push({ email, ...contact, ...greeting(email, contact.contactName) })
    else if (typed.has(email)) recipients.push({ email, isTyped: true, ...greeting(email, '') })
    else if (self && email === self) recipients.push({ email, isSelf: true })
  }
  return recipients
}

async function selfRecipients(emails, ctx) {
  const self = normalizeEmail(ctx.caller && ctx.caller.email)
  if (!self) throw new RecipientError('Your account has no sign-in email address', 400)
  if (emails.length !== 1 || emails[0] !== self) {
    throw new RecipientError('This email is sent to your own sign-in email address only')
  }
  return memberRecipients(emails, ctx)
}

async function serverRecipients(emails) {
  return emails.map((email) => ({ email }))
}

const RULES = Object.freeze({
  invitation: invitationRecipients,
  member: memberRecipients,
  self: selfRecipients,
  wholesaler_or_self: wholesalerOrSelfRecipients,
  server: serverRecipients,
})

/** @returns {Promise<object[]>} one entry per recipient, each sent as its own message */
async function resolveRecipients(template, to, ctx) {
  const rule = RULES[template.recipients]
  if (!rule) throw new RecipientError('Unknown recipient rule', 500)
  const emails = normalizedRecipientList(to, template.maxRecipients)
  return rule(emails, ctx)
}

module.exports = { RecipientError, normalizedRecipientList, requestedNames, resolveRecipients }
