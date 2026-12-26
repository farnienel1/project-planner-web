/**
 * Insurance share links as an app uses them (rulebook §31, Android P110): the three requests to the website's server, what
 * each answer means, and the words of the list of links and of the card shown after a link is made. Making, listing and
 * turning off a link stay the server's (`/api/compliance/share-links`); nothing here decides who may do it. Pure.
 */
import { englishInstantStampText } from './englishText'
import { ORG_COMPLIANCE_SHARE_LINK_DAYS } from './orgCompliance'

/**
 * On `https://projectplanner.us`, never `www`: its redirect drops the sign-in. Each request carries
 * `Authorization: Bearer <the signed-in person's ID token>`, and POST a JSON body (`orgComplianceShareRequest`).
 */
export const ORG_COMPLIANCE_SHARE_ROUTES = {
  create: { method: 'POST', path: '/api/compliance/share-links' },
  list: { method: 'GET', path: '/api/compliance/share-links' },
  revoke: { method: 'POST', path: '/api/compliance/share-links/revoke' },
} as const

export type OrgComplianceShareRoute = keyof typeof ORG_COMPLIANCE_SHARE_ROUTES

export type OrgComplianceShareRequest =
  /** `documents`: 1 to `ORG_COMPLIANCE_SHARE_MAX_DOCUMENTS` references "section:id" (`orgComplianceDocumentRefKey`). */
  | { route: 'create'; organizationId: string; documents: ReadonlyArray<string> }
  | { route: 'list'; organizationId: string }
  /** `id`: a listed link's own `id`. */
  | { route: 'revoke'; organizationId: string; id: string }

export function orgComplianceShareRequest(input: OrgComplianceShareRequest): {
  method: 'GET' | 'POST'
  /** From the first "/" on, the question mark included. */
  path: string
  body: Record<string, unknown> | null
} {
  const { method, path } = ORG_COMPLIANCE_SHARE_ROUTES[input.route]
  const { organizationId } = input
  if (input.route === 'create') return { method, path, body: { organizationId, documents: [...input.documents] } }
  if (input.route === 'revoke') return { method, path, body: { organizationId, id: input.id } }
  return { method, path: `${path}?organizationId=${encodeURIComponent(organizationId)}`, body: null }
}

/** One link of the list. */
export type OrgComplianceShareLinkRow = {
  id: string
  /** The shared documents, "section:id" each. */
  documents: string[]
  createdAtMs: number | null
  expiresAtMs: number | null
  openCount: number
  lastOpenedAtMs: number | null
  /** The server's `orgComplianceShareLinkState`. The lists show the active ones. */
  state: 'active' | 'expired' | 'revoked'
  /** Active, but its creator is no longer an active admin here, so the share page refuses it (`orgComplianceShareCreatorActive`). */
  creatorStopped?: boolean
}

export type OrgComplianceCreatedShareLink = { id: string; url: string; expiresAtMs: number; documentCount: number }

/** Said when the server gave no words of its own, or no answer. */
export const ORG_COMPLIANCE_SHARE_FAILED_MESSAGE = 'That did not work. Try again.'

export type OrgComplianceShareOutcome = {
  kind:
    | 'ok'
    /** 401: sign in again. */
    | 'signIn'
    /** 403: not an admin of the company (any more). */
    | 'notAllowed'
    /** 400, 404: asking again gives the same answer. */
    | 'refused'
    /** 429: the limit on links or requests. */
    | 'tooMany'
    /** No answer, or the server could not do it now. */
    | 'tryAgain'
  /** What to show; null when it went through. The server's own words when it gave some. */
  message: string | null
  /** `create`: the new link. Its `url` is given this once and cannot be read again. */
  link: OrgComplianceCreatedShareLink | null
  /** `list`: every link, as the server orders them. */
  links: OrgComplianceShareLinkRow[] | null
}

/** What an answer means. `status`: the HTTP status, 0 for no answer; `body`: its JSON, null when it is not JSON. */
export function orgComplianceShareOutcome(route: OrgComplianceShareRoute, status: number, body: unknown): OrgComplianceShareOutcome {
  const answer = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const none = { link: null, links: null }
  // A new link without its address is no link: the address is given once.
  const missing = route === 'create' && typeof answer.url !== 'string'
  if (status >= 200 && status < 300 && !missing) {
    const link = route === 'create' ? (answer as OrgComplianceCreatedShareLink) : null
    const links = route === 'list' ? ((answer.links as OrgComplianceShareLinkRow[] | null | undefined) ?? []) : null
    return { kind: 'ok', message: null, link, links }
  }
  const said = typeof answer.error === 'string' ? answer.error : ''
  return { kind: missing && status < 300 ? 'tryAgain' : failureKind(status), message: said || ORG_COMPLIANCE_SHARE_FAILED_MESSAGE, ...none }
}

function failureKind(status: number): OrgComplianceShareOutcome['kind'] {
  if (status === 401) return 'signIn'
  if (status === 403) return 'notAllowed'
  if (status === 429) return 'tooMany'
  return status >= 400 && status < 500 ? 'refused' : 'tryAgain'
}

/** Above the links that still work (the owner's list, 159: the iPhone's heading). */
export function orgComplianceShareLinksHeading(active: number): string {
  return `Active share links · ${active}`
}

/** The card shown after a link is made. */
export const ORG_COMPLIANCE_SHARE_CREATED_CARD = {
  heading: `Share link (works for ${ORG_COMPLIANCE_SHARE_LINK_DAYS} days, read only)`,
  copy: 'Copy link',
  copied: 'Link copied.',
  /** When the device does not let the app copy. */
  copyFailed: 'Copy the link from the box.',
  /** The phones: the share sheet. */
  share: 'Share',
} as const

/** Shown on an active link whose creator is no longer an active admin of the organisation. */
export const COMPLIANCE_SHARE_CREATOR_STOPPED_TEXT = 'Stopped — creator is no longer an admin'

/** Why a listed link no longer works, or null when it works. */
export function complianceShareLinkStatusText(link: { state?: string; creatorStopped?: boolean }): string | null {
  return link.state === 'active' && link.creatorStopped ? COMPLIANCE_SHARE_CREATOR_STOPPED_TEXT : null
}

/** When a link stops, "18 Dec 2026, 14:05" in the company's time zone, for its line and for the page the link opens; null without an end. */
export function orgComplianceShareExpiryText(expiresAtMs: number | null | undefined, timeZone: string): string | null {
  return expiresAtMs ? englishInstantStampText(new Date(expiresAtMs), timeZone) : null
}

/**
 * The whole line of a link in the list, in the company's time zone (P110): `text` is
 * "3 documents · Expires 18 Dec 2026, 14:05 · Opened 2 times", with " · Stopped — creator is no longer an admin" when it
 * no longer works. The same words in pieces, for an app that sets them on lines of their own or colours the last one:
 * `title` "3 documents", `detail` "Expires … · Opened …", `warning` the stopped text or null.
 */
export function orgComplianceShareLinkRowText(
  link: Pick<OrgComplianceShareLinkRow, 'documents' | 'expiresAtMs' | 'openCount' | 'state' | 'creatorStopped'>,
  timeZone: string
): { text: string; title: string; detail: string; warning: string | null } {
  const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
  const joined = (...parts: Array<string | null>) => parts.filter(Boolean).join(' · ')
  const title = counted(link.documents.length, 'document')
  const until = orgComplianceShareExpiryText(link.expiresAtMs, timeZone)
  const expires = until ? `Expires ${until}` : null
  const detail = joined(expires, `Opened ${counted(link.openCount, 'time')}`)
  const warning = complianceShareLinkStatusText(link)
  return { text: joined(title, detail, warning), title, detail, warning }
}
