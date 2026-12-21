/**
 * Rulebook 1.135.0 §5 (Android P380): the Warnings priorities — the High / Medium / Low counts and the words that
 * explain them — so no app decides a warning's priority in its own code. Every warning row the rulebook gives carries
 * a `severity` (`operativeClashGroups` high, `managerClashGroups` medium, `unbookedLabourRows` high,
 * `leaveCoverageRows` high for a leave clash and medium for half-day unbooked, `materialCutOffWarningRows`,
 * `qualificationExpiryRows` and `unverifiedOperativeRows` low), exactly the iPhone's `Warning.severity`
 * (`WarningsComputation.swift`). Before 1.135.0 iOS set it in Swift (`WarningsService.highCount` / `mediumCount` /
 * `lowCount`).
 */

import { LEAVE_COVER_WARNING_TITLE } from './leaveCoverage'

export type WarningSeverity = 'high' | 'medium' | 'low'

export type WarningSeverityCounts = { high: number; medium: number; low: number; total: number }

/**
 * P380 (b): the High / Medium / Low counts over the rows the screen shows as active (the caller passes the rows left
 * after approvals and dismissals: `isWarningActive`, `isClashGroupApproved`, `withoutDismissedQualificationRows`). A
 * row repeating an earlier row's key — its `resolutionKey`, else its `id`, compared exactly (letter case counts) — is
 * counted once, as the iPhone's `uniqueActive`. A row with no known severity is not counted. `total` = high + medium + low.
 */
export function warningSeverityCounts(
  rows: ReadonlyArray<{ severity?: unknown; resolutionKey?: unknown; id?: unknown } | null | undefined> | null | undefined
): WarningSeverityCounts {
  const counts: WarningSeverityCounts = { high: 0, medium: 0, low: 0, total: 0 }
  const seen = new Set<string>()
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row) continue
    const severity: string = typeof row.severity === 'string' ? row.severity.trim().toLowerCase() : ''
    if (severity !== 'high' && severity !== 'medium' && severity !== 'low') continue
    const key =
      typeof row.resolutionKey === 'string' && row.resolutionKey !== ''
        ? row.resolutionKey
        : typeof row.id === 'string' && row.id !== ''
          ? row.id
          : ''
    if (key) {
      if (seen.has(key)) continue
      seen.add(key)
    }
    counts[severity as WarningSeverity] += 1
    counts.total += 1
  }
  return counts
}

/**
 * P380 (c): the Warnings hero legend, the iPhone's words (`WarningsHeroCard`): the half-day title is
 * `LEAVE_COVER_WARNING_TITLE` in lower case; "bookings during annual leave" is plain text.
 */
export const WARNINGS_PRIORITY_LEGEND_TEXT =
  'High: operative booking clashes, unbooked labour, and bookings during annual leave (approve clashes for the weekly report)' +
  ` · Medium: manager/admin overlaps and ${LEAVE_COVER_WARNING_TITLE.toLowerCase()}` +
  ' · Low: materials and qualifications'

/** P380 (c): the line under "No active warnings", the iPhone's words (`WarningsDetailView`). */
export const WARNINGS_EMPTY_PRIORITY_TEXT =
  'High: operative booking clashes and unbooked labour. Medium: manager/admin overlaps (tick for weekly report). Low: materials and qualifications.'

/** The title of the empty state, the iPhone's words. */
export const WARNINGS_EMPTY_TITLE = 'No active warnings'
