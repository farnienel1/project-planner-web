/** Contract cases (1.202.0 §11): who still needs an entry on Operatives or Managers, and what the entry holds. */
import * as rules from '.'

type Row = Record<string, unknown>
type Case = { function: string; name: string; input: unknown; expected: unknown }

const person = (id: string, permissions: Row, more: Row = {}): Row => ({ id, email: `${id}@site.test`, firstName: id, surname: 'Test', passwordSet: true, isActive: true, permissions, ...more })
/** Ann founded the company; Ed is an operative, Max a manager. */
export const ANN = person('ann', { adminAccess: true }, { isSuperAdmin: true })
export const ED = person('ed', { operativeMode: true })
export const MAX = person('max', { manager: true })
const row = (id: string, email: string, more: Row = {}): Row => ({ id, email, isActive: true, firstName: 'A', lastName: 'Row', ...more })

export const NEEDED: Record<string, { roster: Row[]; operatives: Row[]; managers: Row[]; emailClaims?: Record<string, string> }> = {
  'a new company: everybody, each on the list of their level': { roster: [ANN, ED, MAX], operatives: [], managers: [] },
  'everybody has one': { roster: [ANN, ED, MAX], operatives: [row('o-1', 'ed@site.test')], managers: [row('m-1', 'ANN@site.test'), row('m-2', '', { linkedUserId: 'max' })] },
  'an entry filed under the login, and one under a login from before': {
    roster: [ED, person('ben', { operativeMode: true }, { formerUserIds: ['ben-old'] })],
    operatives: [row('ed', ''), row('ben-old', 'old@site.test')],
    managers: [],
  },
  'a manager who can be picked by their entry on Operatives needs no second one': { roster: [MAX], operatives: [row('o-2', 'max@site.test')], managers: [] },
  'a manager who became an operative': { roster: [ED], operatives: [], managers: [row('m-3', 'ed@site.test')] },
  'an entry that was switched off is left': { roster: [ED], operatives: [row('o-3', 'ed@site.test', { isActive: false })], managers: [] },
  'not joined yet, switched off, deleted, a ghost, no email: nobody': {
    roster: [
      person('new', { operativeMode: true }, { passwordSet: false }),
      person('off', { operativeMode: true }, { isActive: false }),
      person('gone', { operativeMode: true }, { email: '', firstName: 'Deleted', surname: 'user' }),
      person('ghost', { operativeMode: true }, { ghost: true, passwordSet: false }),
      person('blank', { operativeMode: true }, { email: ' ' }),
    ],
    operatives: [],
    managers: [],
  },
  'two accounts on one email: one entry, for the higher level': { roster: [person('sam', { operativeMode: true }), person('sam-2', { manager: true }, { email: 'SAM@site.test' })], operatives: [], managers: [] },
  'an account that names no level is a manager': { roster: [person('lou', {})], operatives: [], managers: [] },
  'two people of another company with an entry on the email this company gave them': {
    roster: [person('kay', { operativeMode: true }, { email: 'kay@home.test' }), person('lee', { manager: true }, { email: 'lee@home.test' })],
    operatives: [row('o-4', 'Kay@site.test')],
    managers: [row('m-4', 'lee@site.test')],
    emailClaims: { 'kay@site.test': 'kay', 'lee@site.test': 'lee' },
  },
  'an entry on an email that this company gave to somebody else is not theirs': {
    roster: [ED, person('kay', { operativeMode: true }, { email: 'kay@home.test' })],
    operatives: [row('o-5', 'ed@site.test')],
    managers: [],
    emailClaims: { 'ed@site.test': 'ed' },
  },
  'nobody': { roster: [], operatives: [], managers: [] },
}

const jo = { id: 'uJo', email: ' jo@site.test', firstName: 'Jo', surname: 'Fitter', mobileNumber: '07700 900123', tradeTypePreset: 'Electrician', payBasis: 'day', dayRate: 180, isActive: true }
const at = { organizationId: 'ORG-1', currencyCode: 'GBP', nowMs: 1_798_372_800_000 }
export const ENTRIES: Record<string, Parameters<typeof rules.staffEntryCreateDocument>[0]> = {
  'on Operatives: the row a first qualification makes': { list: 'operatives', person: jo, privatePay: false, ...at },
  'on Operatives while pay is private': { list: 'operatives', person: jo, privatePay: true, ...at },
  'on Managers: linked to the account, never with pay': { list: 'managers', person: jo, privatePay: false, ...at },
  'on Managers, the company in other letters: the same document id': { list: 'managers', person: jo, privatePay: false, ...at, organizationId: 'org-1' },
  'an operative whose own company is another one: no pay of theirs': { list: 'operatives', person: { ...jo, homeOrganizationId: 'ORG-2' }, privatePay: false, ...at },
  'no email: nothing is made': { list: 'managers', person: { ...jo, email: '' }, privatePay: false, ...at },
}

export function staffEntriesCases(): Case[] {
  return [
    ...Object.entries(NEEDED).map(([name, input]) => ({ function: 'staffEntriesNeeded', name: `1.202.0 ${name}`, input, expected: rules.staffEntriesNeeded(input as never) })),
    ...Object.entries(ENTRIES).map(([name, input]) => ({ function: 'staffEntryCreateDocument', name: `1.202.0 ${name}`, input, expected: rules.staffEntryCreateDocument(input) })),
  ]
}
