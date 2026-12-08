/**
 * Which users document a labour booking on Daily Overview belongs to (guardrail 1). The person is resolved by the
 * rulebook (`resolveBookingPerson`, the same rule as `personIdSet` / `bookingIdsForAccount`): the operatives row's
 * stored account link (`linkedUserId`) first, then a users document whose id is the stored booking id (or one of its
 * former / same-email ids), then the row's email — never a blank email. With none of these the booking has no
 * account and the result is undefined, so a screen never books, checks or moves it under someone else.
 */

// Rulebook 1.118.0 (P16): moved into the rulebook (`lib/canonical/dailyOverviewPeople.ts`) for `dailyOverviewDay`.
export { bookingRowPeople, bookingRowUserId, bookingRowUserResolver } from '@/lib/canonical'
export type { BookingRowUserInput } from '@/lib/canonical'
