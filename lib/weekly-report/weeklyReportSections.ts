/**
 * Rulebook 1.143.0 §7 (P236): the weekly report's sections and words are `lib/canonical/weeklyReportSections.ts`. This
 * file keeps web's shape (`headers`, no `totalRows`) for the screen, the PDF, the print page and the Excel file.
 */
import {
  weeklyReportGeneratedLabel as canonicalGeneratedLabel,
  weeklyReportSections as canonicalSections,
  type WeeklyReportSection as CanonicalSection,
} from '@/lib/canonical'
import type { WeeklyReportData } from '@/lib/weekly-report/weeklyReportData'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

export { APPROVED_CLASH_HEADERS, WEEKLY_REPORT_BRAND, WEEKLY_REPORT_SECTION_ICONS, type WeeklyReportSectionKey } from '@/lib/canonical'

export type WeeklyReportSection = Omit<CanonicalSection, 'columns' | 'totalRows'> & { headers: string[] }

/** Rulebook 1.53.0 (B9): "Generated 16 Nov 2026 at 09:05" in the organisation zone (never the browser's). */
export function weeklyReportGeneratedLabel(data: Pick<WeeklyReportData, 'generatedAt' | 'timeZone'>): string {
  return canonicalGeneratedLabel({ atMs: data.generatedAt.getTime(), timeZone: organizationZoneOr(data.timeZone) })
}

export function weeklyReportSections(data: WeeklyReportData): WeeklyReportSection[] {
  return canonicalSections(data).map(({ columns, totalRows: _totalRows, ...section }) => ({ ...section, headers: columns }))
}
