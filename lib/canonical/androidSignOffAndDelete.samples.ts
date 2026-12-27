/**
 * Contract fixtures for the rules Android's last screens waited for (P671, P480, P481, P483, P694): the inbox rows of a line
 * manager's signature, the rows, the notice and the question of deleting a person, and which invitation is sent again.
 * Plain JSON in; the expected answers are the rulebook's.
 */
import { pickOpenInvitation } from './inviteAccept'
import { timesheetSignedNotices } from './timesheetNotices'
import {
  deleteUserQuestion,
  operativeDeletedNotice,
  personEmailQueryValues,
  personRosterRowBelongs,
  personRosterRowLink,
  personRosterRowsReadPlan,
} from './userDelete'

const LEVELS = {
  admin: { isSuperAdmin: false, isAdmin: true, isManager: false, isOperativeMode: false },
  manager: { isSuperAdmin: false, isAdmin: false, isManager: true, isOperativeMode: false },
  operative: { isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: true },
}
const person = (id: string, firstName: string, surname: string, level: keyof typeof LEVELS, more: Record<string, unknown> = {}) => ({
  id, firstName, surname, email: `${id.toLowerCase()}@site.example`, isActive: true, passwordSet: true, role: LEVELS[level], ...more,
})

/** Made-up people. Sam has three line managers, Kim one. */
export const SIGN_OFF_PEOPLE = {
  sam: person('U-SAM', 'Sam', 'Lee', 'operative', { assignedManagerUserIds: ['U-ANN', 'U-BEN', 'U-CAT'] }),
  kim: person('U-KIM', 'Kim', 'Ray', 'operative', { assignedManagerUserIds: ['U-ANN'] }),
  ann: person('U-ANN', 'Ann', 'Smith', 'manager'),
  ben: person('U-BEN', 'Ben', 'Hall', 'manager'),
  cat: person('U-CAT', 'Cat', 'Moss', 'manager'),
  office: person('U-OFFICE', 'Alex', 'Dean', 'admin'),
  owner: person('U-OWNER', 'Jo', 'Park', 'admin', { role: { ...LEVELS.admin, isSuperAdmin: true } }),
}
export const SIGN_OFF_ROSTER = Object.values(SIGN_OFF_PEOPLE)

const { sam, kim, ann, office } = SIGN_OFF_PEOPLE
export const FIRST_SIGN_OFF = {
  subject: sam, signer: ann, signedByName: 'Ann Smith', periodStartDayKey: '2026-12-01', periodEndDayKey: '2026-12-15', timeZone: 'Europe/London',
  revision: 0, signedAtMs: 1_797_500_000_000, changedByReviewer: false, payChanged: false, roster: SIGN_OFF_ROSTER,
}
const oneManager = { ...FIRST_SIGN_OFF, subject: kim }
export const SIGN_OFFS: Record<string, Parameters<typeof timesheetSignedNotices>[0]> = {
  'the first signature, with two other line managers': FIRST_SIGN_OFF,
  'signed again after a reopen': { ...FIRST_SIGN_OFF, signedAtMs: 1_797_600_000_000 },
  'a revision': { ...FIRST_SIGN_OFF, revision: 1 },
  'one line manager': oneManager,
  'changed by the line manager': { ...oneManager, changedByReviewer: true },
  'pay changed after the sign-off': { ...oneManager, payChanged: true },
  'an admin signs: every line manager is told': { ...FIRST_SIGN_OFF, signer: office, signedByName: 'Alex Dean' },
  'the signer is not on the list': { ...FIRST_SIGN_OFF, signer: 'U-GONE', signedByName: 'A former manager' },
  'the person signs it themself': { ...FIRST_SIGN_OFF, signer: sam, signedByName: 'Sam Lee' },
  'a person with no name and no email': { ...FIRST_SIGN_OFF, subject: { ...sam, firstName: '', surname: '', email: '' } },
  'a pay run over two months, in summer time': { ...FIRST_SIGN_OFF, periodStartDayKey: '2026-06-16', periodEndDayKey: '2026-07-15' },
  'a company in Sydney': { ...FIRST_SIGN_OFF, timeZone: 'Australia/Sydney' },
  'no day': { ...FIRST_SIGN_OFF, periodStartDayKey: '' },
}

const deleted = { person: { id: sam.id, firstName: 'Sam', surname: 'Lee', email: sam.email, role: LEVELS.operative }, actor: office, roster: SIGN_OFF_ROSTER }
export const DELETIONS: Record<string, Parameters<typeof operativeDeletedNotice>[0]> = {
  'an operative: a new row for every admin': deleted,
  'an app that still asks for the old fixed id: a new row all the same': { ...deleted, newRowEachTime: false } as never,
  'no name: the email': { ...deleted, person: { ...deleted.person, firstName: '', surname: null } },
  'no name and no email': { ...deleted, person: { ...deleted.person, firstName: '', surname: '', email: '' } },
  'deleted by a manager: every admin is told': { ...deleted, actor: ann },
  'the only admin deleted them: nobody to tell': { ...deleted, roster: [office, ann, sam] },
  'a manager is deleted: no notice': { ...deleted, person: { ...deleted.person, role: LEVELS.manager } },
  'an admin is deleted: no notice': { ...deleted, person: { ...deleted.person, role: LEVELS.admin } },
}

export const DELETED_PERSON = { ids: ['U-Sam', 'invite-a'], email: 'Sam@site.example' }
export const ROSTER_ROWS = {
  'their email in other letters': { id: 'r1', data: { email: ' sam@SITE.example ' } },
  'their id, no email': { id: 'u-sam', data: { email: '' } },
  'linked to a former id': { id: 'r2', data: { linkedUserId: 'INVITE-A' } },
  'linked, on their email': { id: 'r3', data: { userId: 'U-Sam', email: 'sam@site.example' } },
  'linked by uid': { id: 'r4', data: { linkedUserId: '', userId: null, uid: 'u-sam' } },
  "linked, on somebody else's email": { id: 'r5', data: { linkedUserId: 'U-Sam', email: 'other@site.example' } },
  "their id, somebody else's email": { id: 'U-Sam', data: { email: 'other@site.example' } },
  'somebody else': { id: 'r6', data: { email: 'other@site.example', userId: 'U-9' } },
  'an empty row': { id: 'r7', data: {} },
}
export const ROSTER_READS = {
  'a person with a former id, their email stored with capitals': { ids: ['U-Sam', 'invite-a'], emails: ['sam@site.example', 'Sam@Site.example'] },
  'no email': { ids: ['u1'], emails: ['', null] },
  'more ids than one query takes': { ids: Array.from({ length: 12 }, (_, index) => `Id-${index + 1}`), emails: ['a@site.example'] },
  'an id twice, a blank one and one that is no document id': { ids: ['A1', '', 'A1', 'a/b'], emails: [] },
}

const invitation = (id: string, data: Record<string, unknown>) => ({ id, data })
export const INVITATIONS = {
  none: [],
  'the newest that is not used': [
    invitation('used', { isUsed: true, role: 'admin', firstName: 'Sam', createdAt: 1_797_900_000_000 }),
    invitation('older', { isUsed: false, role: 'operative', firstName: 'Sam', createdAt: 1_797_000_000_000 }),
    invitation('newer', { isUsed: false, role: 'manager', firstName: 'Sam', createdAt: 1_797_500_000_000 }),
  ],
  'all used': [invitation('used', { isUsed: true, role: 'operative', createdAt: 1_797_000_000_000 })],
  'no stored level: its permissions': [invitation('p', { permissions: { operativeMode: true }, createdAt: 1_797_000_000_000 })],
  'a member is sent as manager': [invitation('m', { role: 'member', firstName: 7 })],
  'the same moment: the first': [invitation('a', { role: 'operative', createdAt: 5 }), invitation('b', { role: 'operative', createdAt: 5 })],
  'the moment as text, as seconds and missing': [
    invitation('none', { role: 'operative' }),
    invitation('text', { role: 'operative', createdAt: '2026-12-01T09:00:00Z' }),
    invitation('seconds', { role: 'admin', createdAt: { seconds: 1_797_000_000 } }),
  ],
}

export function androidSignOffAndDeleteCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  for (const [name, input] of Object.entries(SIGN_OFFS)) push('timesheetSignedNotices', name, [input], timesheetSignedNotices as never)
  for (const [name, input] of Object.entries(DELETIONS)) push('operativeDeletedNotice', name, [input], operativeDeletedNotice as never)
  for (const [name, row] of Object.entries(ROSTER_ROWS)) {
    push('personRosterRowBelongs', name, [row, DELETED_PERSON], personRosterRowBelongs as never)
    push('personRosterRowLink', name, [row], personRosterRowLink as never)
  }
  push('personRosterRowBelongs', 'a person with no email', [ROSTER_ROWS['an empty row'], { ids: ['U-1'], email: '' }], personRosterRowBelongs as never)
  for (const [name, input] of Object.entries(ROSTER_READS)) push('personRosterRowsReadPlan', name, [input], personRosterRowsReadPlan as never)
  push('personEmailQueryValues', 'two spellings, one twice', [' Sam@Site.example ', 'sam@site.example', '', null], personEmailQueryValues as never)
  for (const [name, input] of Object.entries({ 'both names': sam, 'no surname': { firstName: 'Sam', surname: '' }, 'no first name': { firstName: '', surname: 'Lee' }, 'no name': {} }))
    push('deleteUserQuestion', name, [input], deleteUserQuestion as never)
  push('deleteUserQuestion', 'no name, an email', [{ email: 'sam@site.example' }], deleteUserQuestion as never)
  push('deleteUserQuestion', 'asked by a manager with the Operatives permission', [sam, { actorManagesOperatives: true }], deleteUserQuestion as never)
  push('deleteUserQuestion', 'somebody whose own company is another one', [sam, { ownCompanyIsAnother: true }], deleteUserQuestion as never)
  for (const [name, rows] of Object.entries(INVITATIONS)) push('pickOpenInvitation', name, [rows], pickOpenInvitation as never)
  return out
}
