/**
 * Resolve named operatives on a sub contractor booking for tiles, daily overview, and reports.
 *
 * Rulebook 1.118.0 (P16): moved into the rulebook (`lib/canonical/dailyOverviewPeople.ts`) for `dailyOverviewDay`;
 * every web caller keeps importing them from here.
 */
export {
  findSubcontractorFirm,
  formatSubcontractorBookingLabel,
  idsMatch,
  normalizeRecordId,
  parseBookedPeopleFields,
  resolveSubcontractorBookingPeople,
  subcontractorBookingPeopleWriteFields,
  subcontractorDayPeopleText,
  subcontractorWeekRow,
} from '@/lib/canonical'
export type { SubcontractorFirmContacts } from '@/lib/canonical'
