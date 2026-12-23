/**
 * Rulebook §36 (Android P13): why a person cannot open a company that is on a trial or that the platform has locked,
 * and the words shown. Moved from web `lib/orgMembership/organizationTrialPolicy.ts`; the iPhone held the same rule in
 * `OrganizationTrialPolicy`. Whether a company is on a trial or locked stays `organizationIsTrial` /
 * `organizationAccessBlocked` (1.132.0). A lapsed subscription is a different test (`subscriptionAccess`, §19).
 *
 * Each app keeps WHEN it asks: the website asks on switching company, the iPhone on switching and at sign-in.
 */

import { organizationAccessBlocked, organizationIsTrial } from './orgSession'
import { documentInstantMs } from './peopleDocuments'

export const TRIAL_BLOCKED_LOGIN_MESSAGE = 'Email info@projectplanner.us to unlock this organisation.'

function trimmed(value: unknown): string {
  return value == null ? '' : String(value).trim()
}

/**
 * Whether the platform has locked the company, and the message for the person: the company's own
 * `trialAccessBlockedMessage`, else its `accessBlockedMessage`, else `TRIAL_BLOCKED_LOGIN_MESSAGE`. `message` is null
 * when the company is not locked.
 */
export function trialAccessBlocked(orgData: Record<string, unknown> | null | undefined): { blocked: boolean; message: string | null } {
  if (!organizationAccessBlocked(orgData)) return { blocked: false, message: null }
  return {
    blocked: true,
    message: trimmed(orgData?.trialAccessBlockedMessage) || trimmed(orgData?.accessBlockedMessage) || TRIAL_BLOCKED_LOGIN_MESSAGE,
  }
}

export type TrialMembershipRow = {
  /** The organisation id. */
  organizationId: string
  isTrial?: boolean | null
  /** When the organisation was created (epoch ms, ISO text or a stored timestamp). Missing sorts last. */
  createdAt?: unknown
}

/**
 * Why this company cannot be opened, or null. A locked company gives its own message (`trialAccessBlocked`). A trial
 * company is refused when the person belongs to more than one trial company and this is not the first of them (the
 * earliest created; no date sorts last; ties by id), so one person cannot run one trial after another.
 *
 * `memberships` is every company the person belongs to. `membershipsComplete: false` says that list could not be read
 * in full: then only a lock refuses, never the one-trial rule.
 */
export function trialLoginBlockMessage(input: {
  organizationId: string
  orgData: Record<string, unknown> | null | undefined
  memberships?: ReadonlyArray<TrialMembershipRow> | null
  membershipsComplete?: boolean | null
}): string | null {
  const locked = trialAccessBlocked(input?.orgData)
  if (locked.blocked) return locked.message
  if (input?.membershipsComplete === false || !organizationIsTrial(input?.orgData)) return null
  const trials = (input?.memberships ?? []).filter((row) => row?.isTrial === true)
  if (trials.length <= 1) return null
  const rows = trials.map((row) => ({
    id: String(row.organizationId ?? ''),
    at: documentInstantMs(row.createdAt) ?? Number.POSITIVE_INFINITY,
  }))
  rows.sort((a, b) => (a.at !== b.at ? (a.at < b.at ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return rows[0].id === input.organizationId ? null : TRIAL_BLOCKED_LOGIN_MESSAGE
}
