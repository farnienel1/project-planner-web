/**
 * P350: finding a person on the people lists, moved from the iPhone unchanged.
 *
 * - `peopleSearch`: the search box on Operatives, Managers and Manage Users, on every app (owner, 26 Dec; the website
 *   had its own until 1.187.0).
 * - `PEOPLE_FILTER_SHEETS`, `peopleFilter`, `peopleFilterLine`: the filter sheets of Operatives and of Managers. Phones only.
 */
import { phoneText, phoneTextHolds, phoneTextStarts } from './phoneText'
import { personSignatureName } from './timesheetNotices'

export type PeopleSearchPerson = {
  firstName?: string | null
  surname?: string | null
  email?: string | null
  /** The number on the person's own profile. */
  mobileNumber?: string | null
}

/** How well a person fits: 0 the best. The whole of what is typed counts here, not word by word. */
function searchRank(person: PeopleSearchPerson, typed: string): number {
  const full = phoneText(personSignatureName(person))
  const email = phoneText(person.email)
  if (phoneTextStarts(full, typed) || phoneTextStarts(phoneText(person.firstName), typed)) return 0
  if (phoneTextStarts(phoneText(person.surname), typed)) return 1
  if (phoneTextHolds(full, typed)) return 2
  if (phoneTextStarts(email, typed)) return 3
  if (phoneTextHolds(email, typed)) return 4
  return 5
}

/**
 * The people a search finds, best first. Every word typed must stand somewhere in the first name, the surname, the email
 * or the mobile number, in any order. Then: the name starts with what is typed, the surname does, the name holds it, the
 * email starts with it, the email holds it, and the rest; people alike by name (the email without one), where accents
 * count and capitals do not. Nothing typed: everybody, by name. `people` are the ones the page lists (`rosterListFor`,
 * the tab); two of the same name keep their order.
 */
export function peopleSearch<T extends PeopleSearchPerson>(input: { people: ReadonlyArray<T> | null | undefined; query?: string | null }): T[] {
  const typed = phoneText(input?.query?.trim())
  const words = typed.split(/\s+/).filter(Boolean)
  return (input?.people ?? [])
    .filter((person) => {
      const texts = [person.firstName, person.surname, person.email, person.mobileNumber].map(phoneText)
      return words.every((word) => texts.some((text) => phoneTextHolds(text, word)))
    })
    .map((person) => ({ person, rank: typed ? searchRank(person, typed) : 0, name: personSignatureName(person) }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, undefined, { sensitivity: 'accent' }))
    .map((row) => row.person)
}

export type PeopleFilterField = 'firstName' | 'surname' | 'email' | 'mobileNumber' | 'startDate' | 'qualifications' | 'dayRate'

const FILTER_LABELS: Record<PeopleFilterField, string> = {
  firstName: 'First Name',
  surname: 'Surname',
  email: 'Email',
  mobileNumber: 'Mobile Number',
  startDate: 'Start Date',
  qualifications: 'Qualifications',
  dayRate: 'Day Rate',
}
const filterFields = (fields: PeopleFilterField[], placeholder?: string) =>
  fields.map((field) => ({ field, label: FILTER_LABELS[field], placeholder: placeholder ?? `Filter by ${FILTER_LABELS[field]}` }))

/** The filter sheet of each page: its words, and its fields in order. Both open on the first name; "Done" closes them,
 * and on Operatives choosing a field does too. `pendingFields` (1.188.0, point 116): the fields to offer on the Pending
 * tab, without the three of the staff record, which nobody there has. */
export const PEOPLE_FILTER_SHEETS = {
  operatives: {
    title: 'Filter',
    fieldHeading: null,
    textHeading: 'Search text',
    fields: filterFields(['firstName', 'surname', 'email', 'startDate', 'qualifications', 'dayRate']),
    pendingFields: filterFields(['firstName', 'surname', 'email']),
  },
  managers: {
    title: 'Filter Managers',
    fieldHeading: 'Filter By',
    textHeading: 'Search',
    fields: filterFields(['firstName', 'surname', 'email', 'mobileNumber'], 'Enter search term'),
    pendingFields: filterFields(['firstName', 'surname', 'email', 'mobileNumber'], 'Enter search term'),
  },
}

export type PeopleFilterPerson = PeopleSearchPerson & {
  /** The start date on the staff record as the phone writes it, "12 Jan 2026"; null without a record. */
  startDateText?: string | null
  qualificationNames?: ReadonlyArray<string> | null
  /**
   * As `readStoredRates` gives them, and only when this viewer may see them on this page (`canViewPersonPay` without
   * `timesheetReview`); null otherwise.
   */
  dayRate?: number | null
  hourlyRate?: number | null
}

/** The rate typed, in pence: "150", "£150", "22.5", "1,500"; null when it is not an amount. */
function typedPence(text: string): number | null {
  const plain = text.replace(/[£$€,\s]/g, '')
  return /^\d+(\.\d*)?$|^\.\d+$/.test(plain) ? Math.round(Number(plain) * 100) : null
}

/**
 * The people whose chosen field holds the text of the filter sheet, in the order given. Capitals do not count, accents do,
 * "ss" finds "ß", and the text is used as typed, spaces too; no text keeps everybody. `dayRate` looks at the day rate, or
 * the hourly rate without one, for exactly the amount typed (1.188.0, point 116): "150" finds 150.00, never 1500 or
 * 150.25; "22.5" finds 22.50. A person with no value is not found, except
 * on the Pending tab (`pending`), where the start date, the qualifications and the rate leave everybody in (they are not
 * offered there: `pendingFields`).
 *
 * It shows nobody's pay to anybody new: a rate goes in only when the viewer was given it, and nothing about it comes out.
 */
export function peopleFilter<T extends PeopleFilterPerson>(input: {
  people: ReadonlyArray<T> | null | undefined
  field: PeopleFilterField
  text?: string | null
  pending?: boolean | null
}): T[] {
  const people = [...(input?.people ?? [])]
  const typed = input?.text ?? ''
  if (typed === '') return people
  const { field } = input
  const plain = (value: string | null | undefined) => phoneText(value).replace(/ß/g, 'ss')
  const holds = (value: string | null | undefined) => phoneTextHolds(plain(value), plain(typed))
  const pence = field === 'dayRate' ? typedPence(typed) : null
  if (field === 'startDate' || field === 'qualifications' || field === 'dayRate') {
    if (input.pending) return people
    return people.filter((person) => {
      if (field === 'startDate') return holds(person.startDateText)
      if (field === 'qualifications') return (person.qualificationNames ?? []).some(holds)
      const rate = person.dayRate ?? person.hourlyRate
      return typeof rate === 'number' && Number.isFinite(rate) && Math.round(rate * 100) === pence
    })
  }
  return people.filter((person) => holds(person[field]))
}

/** The line over a filtered list, beside "Clear"; null with no filter. */
export function peopleFilterLine(field: PeopleFilterField, text: string | null | undefined): string | null {
  return text ? `Filter: ${FILTER_LABELS[field]} - ${text}` : null
}
