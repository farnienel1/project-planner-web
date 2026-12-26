import { detailsKeptHere, isAnonymisedDeletedProfile } from '@/lib/canonical'
import { homeOf } from '@/lib/pay/organizationPayUser'
import type { User } from '@/types'

/**
 * Settings → Data health "People whose own company is another one" (rulebook §11, `detailsKeptHere`): whoever this company
 * keeps its own details of, because their account names another company. A few older accounts name the company that was
 * opened last, so somebody who only works here can be among them; nothing else shows an admin why their details are empty.
 */
export function peopleOfAnotherCompany(organizationId: string, users: ReadonlyArray<User>): User[] {
  return users.filter((user) => detailsKeptHere({ organizationId, homeOrganizationId: homeOf(user) }) && !isAnonymisedDeletedProfile(user))
}

export const PEOPLE_OF_ANOTHER_COMPANY_TITLE = 'People whose own company is another one'

export function peopleOfAnotherCompanyText(count: number): string {
  const who = count === 1 ? '1 person here has another company on their account.' : `${count} people here have another company on their account.`
  return `${who} Their pay, mobile number, photo, trade, start date, annual leave settings and Timesheets switch are kept for this company alone: what nobody has filled in here says "Not set", and their leave goes by this company's own settings. Open a person to fill in what is missing. If somebody on this list works only for this company, email info@projectplanner.us so that their account can be corrected. Nothing is changed by itself.`
}
