import { organizationAccessBlocked, organizationIsTrial } from '../canonical/orgSession'
import { TRIAL_BLOCKED_LOGIN_MESSAGE, trialAccessBlocked, trialLoginBlockMessage } from '../canonical/trialAccess'
/**
 * iOS parity source: Core/OrganizationMembershipSupport.swift
 * Spec: docs/ios-parity/sections/26-switch-organisation.md
 */

import { parseOrganizationName } from '@/lib/canonical'

export type OrgMembershipSummary = {
  id: string
  name: string
  roleInOrg: string
  isTrial: boolean
  trialAccessBlocked: boolean
  createdAt?: Date | null
}

export { TRIAL_BLOCKED_LOGIN_MESSAGE }

export function roleDisplayName(roleInOrg: string): string {
  switch (roleInOrg.toLowerCase()) {
    case 'admin':
      return 'Admin'
    case 'manager':
      return 'Manager'
    case 'member':
      return 'Member'
    default: {
      const trimmed = roleInOrg.trim()
      if (!trimmed) return 'Member'
      return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
    }
  }
}

/** Rulebook 1.132.0 `organizationIsTrial` (trimmed, without case). */
export function isTrialOrganization(data: Record<string, unknown>): boolean {
  return organizationIsTrial(data)
}

/** Rulebook 1.132.0 `organizationAccessBlocked`. */
export function isAccessBlocked(data: Record<string, unknown>): boolean {
  return organizationAccessBlocked(data)
}

/** The message for a company the platform has locked (rulebook §36 `trialAccessBlocked`). */
export function blockedMessage(data: Record<string, unknown>): string {
  return trialAccessBlocked({ ...data, accessBlocked: true }).message ?? TRIAL_BLOCKED_LOGIN_MESSAGE
}

export function membershipSummary(
  organizationId: string,
  orgData: Record<string, unknown>,
  roleInOrg: string
): OrgMembershipSummary {
  const name = parseOrganizationName(orgData)
  return {
    id: organizationId,
    name: name || 'Organisation',
    roleInOrg,
    isTrial: isTrialOrganization(orgData),
    trialAccessBlocked: isAccessBlocked(orgData),
    createdAt: orgData.createdAt instanceof Date ? orgData.createdAt : null,
  }
}

/** Rulebook §36 `trialLoginBlockMessage`: a locked company, or a trial that is not the person's first. */
export function loginBlockMessage(input: {
  organizationId: string
  orgData: Record<string, unknown>
  memberships: OrgMembershipSummary[]
  membershipsComplete?: boolean
}): string | null {
  return trialLoginBlockMessage({
    organizationId: input.organizationId,
    orgData: input.orgData,
    memberships: input.memberships.map((row) => ({ organizationId: row.id, isTrial: row.isTrial, createdAt: row.createdAt ?? null })),
    membershipsComplete: input.membershipsComplete,
  })
}

export function sortMemberships<T extends {
  id: string
  name: string
  setupIncomplete?: boolean
  createdAt?: Date | null
}>(rows: T[], activeOrgId?: string | null): T[] {
  return [...rows].sort((lhs, rhs) => {
    if (activeOrgId) {
      if (lhs.id === activeOrgId) return -1
      if (rhs.id === activeOrgId) return 1
    }
    const leftIncomplete = lhs.setupIncomplete === true
    const rightIncomplete = rhs.setupIncomplete === true
    if (leftIncomplete !== rightIncomplete) return leftIncomplete ? 1 : -1
    const byName = lhs.name.localeCompare(rhs.name, undefined, { sensitivity: 'base' })
    if (byName !== 0) return byName
    const l = lhs.createdAt?.getTime() ?? 0
    const r = rhs.createdAt?.getTime() ?? 0
    return l - r
  })
}
