/**
 * Cross-platform contract cases for 1.196.0: the answers Android still lacked (P175, P465, P530 a, the approver's leave
 * list) and who can be made the Super Admin. `ruleCallCases` adds them; iOS and Android run each through the packed
 * script.
 */
import {
  accountTypeChangeWrites,
  addCalendarYearsToDayKey,
  companyLogoBox,
  dateOverviewPickerRange,
  leaveDecisionList,
  superAdminPromotable,
  superAdminSuccessors,
  superAdminTransferWrites,
  warningsWaitNote,
} from '.'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

const storedLogo = (name: string) =>
  `https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/organizations%2FORG%2Fbranding%2Fcompany_logo%2F${name}?alt=media&token=t`

export const LOGO_BOXES: ReadonlyArray<readonly [string, Parameters<typeof companyLogoBox>[0]]> = [
  ['no logo', { url: null }],
  ['a picture', { url: storedLogo('UID_1.png') }],
  ['a picture that did not load', { url: storedLogo('UID_1.png'), loadFailed: true }],
  ['a PDF', { url: storedLogo('UID_1.PDF') }],
  ['a PDF is never tried, so never failed', { url: storedLogo('UID_1.pdf'), loadFailed: true }],
  ['".pdf" after the "?" only', { url: 'https://files.example.test/logo.png?name=a.pdf' }],
  ['a stray "%"', { url: 'https://files.example.test/100%.pdf' }],
  ['an address that is not opened', { url: 'javascript:alert(1)' }],
]

const SAVED = '2026-11-24T14:05:00.000Z'
const scan = { online: true, liveScanDone: false, waitingForServer: true, waitedSeconds: 10, savedAt: SAVED, timeZone: 'Europe/London' }
export const WAIT_NOTES: ReadonlyArray<readonly [string, Parameters<typeof warningsWaitNote>[0]]> = [
  ['a saved list, the server silent for ten seconds', scan],
  ['a saved list, not ten seconds yet', { ...scan, waitedSeconds: 9.9 }],
  ['a saved list, the scan itself is slow', { ...scan, waitingForServer: false, waitedSeconds: 60 }],
  ['nothing saved, the server silent', { ...scan, savedAt: null }],
  ['nothing saved, just opened', { ...scan, savedAt: null, waitedSeconds: 0 }],
  ['a saved list whose time cannot be read', { ...scan, savedAt: 'soon' }],
  ['Refresh was tapped', { ...scan, refreshing: true }],
  ['Refresh was tapped after a finished scan', { ...scan, liveScanDone: true, refreshing: true, savedAt: null }],
  ['offline', { ...scan, online: false }],
  ['the live scan is done', { ...scan, liveScanDone: true }],
]

const level = (over: object) => ({ isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: false, ...over })
export const LEAVE_ROSTER = [
  { id: 'boss', role: level({ isAdmin: true }) },
  { id: 'sam', role: level({ isOperativeMode: true }), assignedManagerUserIds: ['lee'] },
  { id: 'kim', role: level({ isOperativeMode: true }), assignedManagerUserIds: ['boss'] },
  { id: 'lee', role: level({ isManager: true }), assignedManagerUserIds: ['boss'] },
]
export const LEAVE_REQUESTS = [
  { id: 'early', userId: 'sam', status: 'pending', startDayKey: '2027-01-04' },
  { id: 'late', userId: 'kim', status: 'pending', startDayKey: '2027-03-01' },
  { id: 'approved', userId: 'sam', status: 'approved', startDayKey: '2027-04-01' },
  { id: 'cancel', userId: 'sam', status: 'approved', cancellationRequestedAt: 1766361600000, startDayKey: '2027-02-01' },
  { id: 'no day', userId: 'sam', status: 'pending' },
  { id: 'late too', userId: 'sam', status: 'pending', startDayKey: '2027-03-01' },
]

const person = (id: string, firstName: string, over: object = {}) => ({
  id, firstName, surname: 'Test', email: `${id}@x.test`, role: 'operative', isActive: true, passwordSet: true, organizationId: 'ORG',
  permissions: { adminAccess: false, operativeMode: true }, ...over,
})
const adminLevel = { role: 'admin', permissions: { adminAccess: true, operativeMode: false } }
/** "me" is the Super Admin who leaves. */
export const HANDOVER_ROSTER = [
  person('me', 'Ada', adminLevel),
  person('zoe', 'Zoe'),
  person('ann', 'Ann', adminLevel),
  person('bob', 'Bob', { role: 'manager', permissions: { manager: true } }),
  person('ghost', 'Abe', { email: '', ghost: true, passwordSet: false }),
  person('invited-ghost', 'Abi', { ghost: true, passwordSet: false }),
  person('ghost-admin', 'Al', { ...adminLevel, email: '', ghost: true, passwordSet: true }),
  person('new', 'Ned', { passwordSet: false }),
  person('off', 'Oli', { isActive: false }),
  person('elsewhere', 'Eve', { organizationId: 'OTHER' }),
  person('bob-again', 'Bobby', { email: ' BOB@x.test ' }),
  person('me-again', 'Ada', { email: 'ME@x.test' }),
]
/** 1.197.0 (P950): two whose account was read and names no company, then three of whom the app only does not know it. */
export const NO_COMPANY_ROSTER = [
  person('me', 'Ada', adminLevel),
  person('ann', 'Ann', adminLevel),
  person('nia', 'Nia', { ...adminLevel, accountNamesNoCompany: true }),
  person('nat', 'Nat', { organizationId: null, accountNamesNoCompany: true }),
  person('una', 'Una', { ...adminLevel, organizationId: null }),
  person('uma', 'Uma', { organizationId: '', homeOrganizationId: null, accountNamesNoCompany: null }),
  person('uri', 'Uri', { accountNamesNoCompany: false }),
]
/** 1.197.0: the people list first, then every other account. Ann and Zoe are off on the account the list keeps. */
export const EVERY_ACCOUNT_ROSTER = [
  person('ann', 'Ann', { ...adminLevel, isActive: false }),
  person('ben', 'Ben', { ...adminLevel, accountNamesNoCompany: true }),
  person('me', 'Ada', adminLevel),
  person('zoe', 'Zoe', { isActive: false }),
  person('ann-copy', 'Ann', { ...adminLevel, email: 'Ann@x.test' }),
  person('ben-2', 'Ben', { ...adminLevel, email: 'ben@x.test' }),
  person('me-2', 'Ada', { ...adminLevel, email: 'me@x.test' }),
  person('zoe-copy', 'Zoe', { email: 'zoe@x.test' }),
  person('uma', 'Uma'),
]
/** Ann gets it from "me". Accounts that name no company: who made the company before, Ann's second one, a marked operative. */
export const NO_COMPANY_LEFT_ALONE = [
  person('me', 'Ada', { ...adminLevel, isSuperAdmin: true }),
  person('ann', 'Ann', adminLevel),
  person('ann-2', 'Ann', { ...adminLevel, email: 'ANN@x.test', accountNamesNoCompany: true }),
  person('old', 'Olga', { ...adminLevel, isSuperAdmin: true, accountNamesNoCompany: true }),
  person('mark', 'Mark', { isSuperAdmin: true, accountNamesNoCompany: true }),
]
export const HANDOVER = { organizationId: 'ORG', fromUserId: 'me', previousCreatorUserId: 'me', roster: HANDOVER_ROSTER }

export function androidAnswerCases(): Case[] {
  const out: Case[] = []
  const call = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push({ function: fn, name, input: null, args, expected: JSON.parse(JSON.stringify(run(...(args as never[])))) })

  for (const [name, dayKey, years] of [
    ['a year back', '2026-12-26', -1],
    ['a year on, over a 29 February', '2027-12-26', 1],
    ['29 February, the year after', '2028-02-29', 1],
    ['29 February, the year before', '2028-02-29', -1],
    ['29 February, four years on', '2028-02-29', 4],
    ['no day', 'today', 1],
    ['a day the calendar has not', '2026-02-30', 1],
    ['no whole year', '2026-12-26', 0.5],
  ] as const) call('addCalendarYearsToDayKey', name, [dayKey, years], addCalendarYearsToDayKey)
  for (const [name, today] of [['an ordinary day', '2026-12-26'], ['a year with a 29 February ahead', '2027-12-26'], ['on 29 February', '2028-02-29'], ['no day', '']] as const) {
    call('dateOverviewPickerRange', name, [today], dateOverviewPickerRange)
  }

  for (const [name, input] of WAIT_NOTES) call('warningsWaitNote', name, [input], warningsWaitNote)
  for (const [name, input] of LOGO_BOXES) call('companyLogoBox', name, [input], companyLogoBox)

  for (const [name, index] of [['an administrator', 0], ['a line manager', 3], ['somebody who decides none', 2]] as const) {
    call('leaveDecisionList', name, [LEAVE_ROSTER[index], LEAVE_REQUESTS, LEAVE_ROSTER], leaveDecisionList as never)
  }

  call('superAdminPromotable', 'no ghost, nobody pending, inactive or of another company, nobody twice', [HANDOVER_ROSTER, 'me', { organizationId: 'ORG' }], superAdminPromotable as never)
  call('superAdminPromotable', 'only ghosts left', [HANDOVER_ROSTER.filter((row) => row.id === 'me' || 'ghost' in row), 'me', { organizationId: 'ORG' }], superAdminPromotable as never)
  call('superAdminSuccessors', '1.196.0: never a ghost', [HANDOVER_ROSTER, 'me', { organizationId: 'ORG' }], superAdminSuccessors as never)
  call('superAdminTransferWrites', '1.196.0: refused for a ghost', [{ ...HANDOVER, toUserId: 'GHOST' }], superAdminTransferWrites as never)
  for (const [fn, run] of [['superAdminSuccessors', superAdminSuccessors], ['superAdminPromotable', superAdminPromotable]] as const) {
    call(fn, '1.197.0: nobody whose account names no company, anybody of whom that is not known', [NO_COMPANY_ROSTER, 'me', { organizationId: 'ORG' }], run as never)
    call(fn, '1.197.0: the same, no company given', [NO_COMPANY_ROSTER, 'me'], run as never)
  }
  for (const [fn, run] of [['superAdminSuccessors', superAdminSuccessors], ['superAdminPromotable', superAdminPromotable]] as const) {
    call(fn, '1.197.0: of several accounts on one email the first of this company decides', [EVERY_ACCOUNT_ROSTER, 'me', { organizationId: 'ORG' }], run as never)
  }
  for (const [name, toUserId] of [['refused for an account that names no company', 'NIA'], ['as before while that is not known', 'una']] as const) {
    call('superAdminTransferWrites', `1.197.0: ${name}`, [{ ...HANDOVER, toUserId, roster: NO_COMPANY_ROSTER }], superAdminTransferWrites as never)
  }
  const toAnn = { ...HANDOVER, toUserId: 'ann', previousCreatorUserId: 'old' }
  const mineToo = NO_COMPANY_LEFT_ALONE.map((row) => (row.id === 'me' ? { ...row, accountNamesNoCompany: true } : row))
  call('superAdminTransferWrites', '1.197.0: accounts that name no company are left alone', [{ ...toAnn, roster: NO_COMPANY_LEFT_ALONE }], superAdminTransferWrites as never)
  call('superAdminTransferWrites', '1.197.0: but the one who passes it on writes their own', [{ ...toAnn, roster: mineToo }], superAdminTransferWrites as never)
  for (const kind of ['admin', 'operative'] as const) {
    call('accountTypeChangeWrites', `1.197.0: a second account that names no company, to ${kind}`, [
      { person: NO_COMPANY_LEFT_ALONE[1], kind, organizationId: 'ORG', roster: NO_COMPANY_LEFT_ALONE, members: { ann: 'admin', 'ann-2': 'admin' } },
    ], accountTypeChangeWrites as never)
    call('accountTypeChangeWrites', `1.196.0: a ghost, to ${kind}`, [{ person: HANDOVER_ROSTER[4], kind, organizationId: 'ORG' }], accountTypeChangeWrites as never)
  }
  return out
}
