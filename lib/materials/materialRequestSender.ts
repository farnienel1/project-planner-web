import { materialRecipientEmailKey, organizationDetailsPerson, parseMemberNameDocument, parseOrganizationName, personSignatureName, safeExternalUrl, type MemberDetailsRead } from '@/lib/canonical'
import { clampString } from '@/lib/security/validation'

/**
 * Who a material quote / order email is from (rulebook §16, `materialRequestEmailEnvelope`; mass-assignment audit
 * 17 Nov): the signed-in caller's own users document for their name and phone, their ID-token email for the address,
 * and the stored organisation document for the company and logo. Nothing here ever comes from the request body.
 */
export type MaterialRequestSender = {
  name: string
  email: string
  phone: string
  company: string
  logoURL: string
}

export function materialRequestSender(input: {
  tokenEmail: string | null | undefined
  callerDoc: Record<string, unknown> | null | undefined
  orgDoc: Record<string, unknown> | null | undefined
  /** Rulebook 1.82.0 §11: the caller's `memberNames/{uid}` entry in this organisation — their name here wins. */
  memberNameDoc?: Record<string, unknown> | null
  userId?: string | null
  /** The organisation the request is for, and its `memberDetails/{uid}` record of the caller: their phone there. */
  organizationId?: string | null
  memberDetails?: { read: MemberDetailsRead; record: Record<string, unknown> | null } | null
}): MaterialRequestSender {
  const email = materialRecipientEmailKey(input.tokenEmail)
  const caller = input.callerDoc ?? {}
  const first = clampString(caller.firstName, 100) ?? ''
  const surname = clampString(caller.surname, 100) ?? ''
  const here = input.memberNameDoc ? parseMemberNameDocument(input.userId || 'me', input.memberNameDoc) : null
  const name = clampString(here?.displayName ?? '', 120) || clampString(personSignatureName({ firstName: first, surname }), 120) || email
  // Of a caller whose own company is another one: this organisation's number for them, never the account's.
  const reached = organizationDetailsPerson({ organizationId: input.organizationId, person: caller, read: 'loading', ...input.memberDetails })
  const phone = clampString(reached.mobileNumber, 40) || clampString(reached.phone, 40) || ''
  const company = (parseOrganizationName(input.orgDoc ?? undefined) || '').slice(0, 200)
  // https only (review of #391): a stored `javascript:`, `data:` or plain `http:` logo is never put in the email.
  const logoURL = safeExternalUrl(clampString(input.orgDoc?.companyLogoURL, 500) || '') || ''
  return { name, email, phone, company, logoURL }
}
