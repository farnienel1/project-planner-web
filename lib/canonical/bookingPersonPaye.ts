/**
 * §25 (Android P73): whether the person on a labour booking is PAYE on the booking's day, for the note an Edit booking
 * screen shows. The iPhone's `LabourBookingEditOptions.isPaye`, with the rulebook's own person match
 * (`resolveBookingPerson`: users id, former and same-email ids, an Operatives row through its email).
 */

import type { BookingPersonOperative } from './bookingPerson'
import { resolveBookingPerson } from './bookingPerson'
import { clashBookingPeople } from './clashRows'
import { dateFromDayKeyInZone, dayKeyInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { normalizeDocumentId } from './scheduleSources'
import { employmentTypeOnDay, type EmploymentTypeUser } from './userProfile'

/** The note under a PAYE person's booking; shown only when `bookingPersonIsPayeOnDay` is true. */
export const BOOKING_PERSON_PAYE_NOTE = 'This user is PAYE and is not paid hourly.'

export type BookingPayeUser = EmploymentTypeUser & {
  id: string
  email?: string | null
  formerUserIds?: ReadonlyArray<string> | null
}

/**
 * True or false for a person whose employment type can be read, on `dayKey` (`employmentTypeOnDay`, effective-dated).
 * Null when nobody matches, the day is not a day, or the matched account holds no employment type — the case while pay
 * is private and the viewer may not read it — so an app never guesses. `users` carry the type from the pay record the
 * app reads (`payEditorStartingValues`); a change's day may be ISO-8601 text or epoch ms.
 */
export function bookingPersonIsPayeOnDay(input: {
  booking: { operativeId?: string | null }
  operatives?: ReadonlyArray<BookingPersonOperative> | null
  users?: ReadonlyArray<BookingPayeUser> | null
  dayKey: string
  timeZone?: string | null
  /** The roster fold's same-email ids (duplicate id → the kept id). */
  userIdAliases?: Readonly<Record<string, string>> | null
}): boolean | null {
  const dayKey = String(input?.dayKey ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return null
  const zone = zoneOrLondon(input.timeZone)
  const day = dateFromDayKeyInZone(dayKey, zone)
  // "2026-02-31" is not a day: it would come back as another one.
  if (Number.isNaN(day.getTime()) || dayKeyInZone(day, zone) !== dayKey) return null
  const users = Array.isArray(input.users) ? input.users : []
  const operatives = Array.isArray(input.operatives) ? input.operatives : []
  const person = resolveBookingPerson(input.booking?.operativeId, clashBookingPeople(users, operatives, input.userIdAliases))
  const accountKey = normalizeDocumentId(person.accountId)
  const user = accountKey ? users.find((row) => normalizeDocumentId(row.id) === accountKey) : undefined
  if (!user || !String(user.employmentType ?? '').trim()) return null
  return employmentTypeOnDay(user, day, zone) === 'paye'
}
