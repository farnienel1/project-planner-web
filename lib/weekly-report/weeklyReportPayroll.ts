/**
 * The Weekly report's person words. Rulebook 1.143.0 (P236): the rules are `weeklyReportPersonTrade`,
 * `weeklyReportPersonRole`, `weeklyReportPersonName` and `weeklyReportUserAndOperative`; this file keeps web's types.
 */
import {
  formatMoney,
  weeklyReportPersonName,
  weeklyReportPersonRole,
  weeklyReportPersonTrade,
  weeklyReportUserAndOperative,
} from '@/lib/canonical'
import { currentOrganizationCurrency } from '@/lib/stores/organizationDocumentStore'
import type { Operative, User } from '@/types'

export function resolvePersonTrade(user: User | undefined, operative: Operative | undefined): string {
  return weeklyReportPersonTrade(user, operative)
}

export function resolvePersonRole(user: User | undefined, operative: Operative | undefined): string {
  return weeklyReportPersonRole(user, operative)
}

export function resolveDisplayName(user: User | undefined, operative: Operative | undefined, fallback = 'Unknown'): string {
  return weeklyReportPersonName(user, operative, fallback)
}

export function findUserAndOperative(
  users: User[],
  operatives: Operative[],
  opts: { userId?: string; operativeId?: string; aliases?: Readonly<Record<string, string>> }
): { user?: User; operative?: Operative } {
  return weeklyReportUserAndOperative(users, operatives, opts)
}

/** Organisation money (`formatMoney`). The open company's currency unless a code is passed. */
export function formatCurrency(amount: number, currencyCode: string = currentOrganizationCurrency()): string {
  return formatMoney(amount, currencyCode)
}

/** Rulebook 1.142.0 (P235): moved into `lib/canonical/timesheetPayLineText.ts`. */
export { signedLabourSlice, type LabourPaySlice } from '@/lib/canonical/timesheetPayLineText'
