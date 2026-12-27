import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { subscriptionHasEnded } from '@/lib/stripe/billing'
/**
 * iOS parity source: Core/FirebaseBackend+OrganizationMembership.swift
 * Spec: docs/ios-parity/sections/26-switch-organisation.md
 *
 * Web-only: Activate used to mint a new pending org UUID on every retry and immediately
 * switch users.organizationId onto it. Same-name empties then crowded Switch organisation.
 */

export type PendingOrgCandidate = {
  id: string
  name: string
  creatorUserId?: string
  subscriptionStatus?: string
  createdAt?: Date | null
}

export function subscriptionStatusFromOrgData(orgData: Record<string, unknown>): string {
  const nested = orgData.subscription
  if (nested && typeof nested === 'object' && nested !== null && 'status' in nested) {
    return String((nested as { status?: unknown }).status || '').trim()
  }
  return String(orgData.subscriptionStatus || '').trim()
}

export function isSetupIncomplete(orgData: Record<string, unknown>): boolean {
  return subscriptionStatusFromOrgData(orgData).toLowerCase() === 'pending'
}

export function namesMatchOrganization(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase()
}

/** Reuse the newest pending org this user already created under the same name. */
export function pickReusablePendingOrganization(
  orgs: PendingOrgCandidate[],
  userId: string,
  organizationName: string
): PendingOrgCandidate | null {
  const matches = orgs.filter(
    (org) =>
      org.creatorUserId === userId &&
      org.subscriptionStatus?.toLowerCase() === 'pending' &&
      namesMatchOrganization(org.name, organizationName)
  )
  matches.sort((lhs, rhs) => (rhs.createdAt?.getTime() ?? 0) - (lhs.createdAt?.getTime() ?? 0))
  return matches[0] ?? null
}

/** Prefer a specific pending org (Continue setup), else the newest same-name pending. */
export function pickPendingOrganizationToReuse(
  orgs: PendingOrgCandidate[],
  userId: string,
  organizationName: string,
  resumeOrganizationId?: string,
  madeOrganizationId?: string
): PendingOrgCandidate | null {
  const resumeId = String(resumeOrganizationId || '').trim()
  if (resumeId) {
    const exact = orgs.find(
      (org) =>
        org.id === resumeId &&
        org.creatorUserId === userId &&
        org.subscriptionStatus?.toLowerCase() === 'pending'
    )
    if (exact) return exact
  }
  // The one this set-up made on an earlier try, before another unfinished one of the same name.
  const made = orgs.filter((org) => org.id === String(madeOrganizationId || '').trim())
  return pickReusablePendingOrganization(made, userId, organizationName) ?? pickReusablePendingOrganization(orgs, userId, organizationName)
}

/** The set-up steps the person filled in on this visit. The other step only holds what an empty form starts with. */
export type SetupAnswersGiven = { companyDetails: boolean; features: boolean }

/** Written once, when the company is made (`organizationCreateFields`, rulebook §14, §16). */
const WRITTEN_AT_CREATE_ONLY = new Set(['members', 'creatorUserId', 'subscription', 'billing', 'teamOnboarding', 'createdAt'])
const FEATURE_FIELDS = new Set(['payrollTimePolicy', 'annualLeaveDefaults', 'warningDetection', 'invoicing'])
const FEATURE_SETTINGS = new Set(['myScheduleOptions', 'materialCutOff'])
const OPTIONAL_ADDRESS_LINES = ['officeAddressLine2', 'officeCounty', 'officePostcode']

/**
 * What a second try writes on the company the first try made: a partial update of its name, settings and set-up
 * answers (`created` is the `organizationCreateFields` shape of this try). The fields written at create only are left
 * alone; the security rules refuse the whole save when `billing` is sent again. A step the person did not touch on this
 * visit is left as saved: after the payment page the forms are empty again, and would replace the first answers.
 */
export function unfinishedOrganizationUpdateFields(
  created: Record<string, unknown>,
  given: SetupAnswersGiven
): { set: Record<string, unknown>; remove: string[] } {
  const set: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(created)) {
    if (WRITTEN_AT_CREATE_ONLY.has(key)) continue
    if (key === 'settings') {
      for (const [name, setting] of Object.entries((value || {}) as Record<string, unknown>)) {
        if (FEATURE_SETTINGS.has(name) ? given.features : given.companyDetails) set[`settings.${name}`] = setting
      }
    } else if (key === 'name' || key === 'updatedAt' || (FEATURE_FIELDS.has(key) ? given.features : given.companyDetails)) {
      set[key] = value
    }
  }
  // A new address never keeps a line of the address before it.
  const remove = 'officeAddressLine1' in set ? OPTIONAL_ADDRESS_LINES.filter((line) => !(line in set)) : []
  return { set, remove }
}

/**
 * Switch the signed-in user onto a newly created pending org only when they do not
 * already have a paid/complete organisation. Additional-org setup must not yank them
 * off the workspace that has their data.
 */
export function shouldSwitchUserToNewOrganization(input: {
  existingUser: { organizationId?: string } | null
  currentOrgSubscriptionStatus?: string | null
}): boolean {
  if (!input.existingUser) return true
  const currentId = String(input.existingUser.organizationId || '').trim()
  if (!currentId) return true
  return String(input.currentOrgSubscriptionStatus || '').toLowerCase() === 'pending'
}

/**
 * A founder who paid, but has not confirmed the email yet, presses "Start trial" again (the page after the payment
 * could not confirm it, or another tab was still open). Their company is running already: a new one would be a second
 * subscription. The payment step then finds the first payment (`clearWayToStartAgain`) and goes on from there.
 */
export function unconfirmedFounderHasPaid(
  founder: { accountConfirmed?: unknown; organizationId?: unknown } | null,
  subscriptionStatus: string | null | undefined
): boolean {
  if (founder?.accountConfirmed !== false || !String(founder.organizationId || '').trim()) return false
  return isRunningSubscription(subscriptionStatus)
}

/**
 * The same for somebody who adds a company to the ones they have: the company this set-up made on an earlier try
 * (kept in the draft) was paid for, and the page after the payment could not say so. `company` is its document.
 */
export function madeCompanyIsRunning(company: Record<string, unknown> | null, userId: string): boolean {
  if (!company || !userId || company.creatorUserId !== userId) return false
  return isRunningSubscription(subscriptionStatusFromOrgData(company)) || isRunningSubscription((company.billing as { status?: unknown } | undefined)?.status)
}

/** Paid for or on trial, and not ended. Not known counts as no. */
function isRunningSubscription(value: unknown): boolean {
  const status = String(value || '').toLowerCase()
  return status !== '' && status !== 'pending' && status !== 'none' && !subscriptionHasEnded(status)
}

export function shortOrganizationId(organizationId: string): string {
  const compact = organizationId.replace(/-/g, '')
  return compact.slice(0, 8).toUpperCase()
}

export function formatMembershipCreatedLabel(createdAt?: Date | null): string | null {
  if (!createdAt || Number.isNaN(createdAt.getTime())) return null
  return createdAt.toLocaleDateString('en-GB', {
    timeZone: organizationZoneOr(),
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
