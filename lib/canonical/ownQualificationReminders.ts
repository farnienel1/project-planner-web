/**
 * Rulebook §34 (Android P791): "Qualification reminders" above an operative's own tasks. Phones only, in the iPhone's words
 * (`TasksDetailView.swift`): the rows' own `message` is worded for a manager reading Warnings.
 */

import { qualificationExpiryRows, type QualificationExpiryInput } from './warningRows'

export const OWN_QUALIFICATION_REMINDERS_HEADING = 'Qualification reminders'

export type OwnQualificationReminder = { id: string; title: string; text: string }

function dayCount(days: number): string {
  return `${days} day${days === 1 ? '' : 's'}`
}

/**
 * The person's own qualifications that have expired or expire within a month (`qualificationExpiryRows`), the earliest
 * expiry day first, by name on one day. `operatives` holds only the person's own rows (`bookingIdsForAccount`).
 */
export function ownQualificationReminders(input: Omit<QualificationExpiryInput, 'scope'>): OwnQualificationReminder[] {
  const byDayThenName = qualificationExpiryRows(input).sort(
    (a, b) => a.daysUntilExpiry - b.daysUntilExpiry || a.qualificationName.localeCompare(b.qualificationName)
  )
  return byDayThenName.map(({ id, title, qualificationName, daysUntilExpiry: days }) => ({
    id,
    title: `${title}: ${qualificationName}`,
    text:
      days === 0
        ? 'Renew today — tell your manager when complete.'
        : `${days < 0 ? `Expired ${dayCount(-days)} ago` : `${dayCount(days)} remaining`}. Tell your manager when you have renewed it.`,
  }))
}
