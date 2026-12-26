/**
 * Cross-platform contract cases for P718 (the inbox read), P727 (a person's own ids in another company) and P676 (the
 * whole leave allowance). `ruleCallCases` adds them; iOS and Android run each through the packed script.
 */
import { annualLeaveBalance, bookingQueryPlan, formerLoginReadIds, leaveQueryPlan, notificationInboxQueryPlan, ownReadIdsForAccount, ownTimesheetManagerBookings } from '.'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

/** Jo's home company is A; she also works in B. */
export const P727_JO = { id: 'U-JO', email: 'jo@x.test', formerIds: ['U-JO-OLD', 'G-JO'], aliasIds: ['U-JO-2'], homeOrganizationId: 'ORG-A' }
/** B's own rows: one on Jo's email, one on it filed under a former id of hers, one of somebody else. */
export const P727_ROWS_B = [{ id: 'ROW-JO', email: 'Jo@x.test' }, { id: 'g-jo', email: 'jo@x.test' }, { id: 'ROW-AL', email: 'al@x.test' }]

export function readsAndSettingsCases(): Case[] {
  const out: Case[] = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const call = (fn: string, name: string, args: unknown[], rule: (...args: never[]) => unknown) => {
    const plain = json(args) as unknown[]
    out.push({ function: fn, name, ...(plain.length === 1 ? { input: plain[0] } : { input: null, args: plain }), expected: json(rule(...(plain as never[])) ?? null) })
  }

  for (const uid of ['U-JO', ' U-JO ', '', null]) call('notificationInboxQueryPlan', `uid ${JSON.stringify(uid)}`, [uid], notificationInboxQueryPlan)

  const viewer = { role: { isOperativeMode: true }, uid: 'U-JO', ids: ['U-JO', ...P727_JO.formerIds], email: 'jo@x.test' }
  for (const [name, account, organizationId] of [
    ['her home company', P727_JO, 'org-a'],
    ['another company', P727_JO, 'ORG-B'],
    ['a home company stored as a path', { ...P727_JO, homeOrganizationId: '/organizations/ORG-B' }, 'ORG-B'],
    ['no home company stored', { ...P727_JO, homeOrganizationId: null }, 'ORG-B'],
  ] as const)
    for (const ownReadsOnly of [true, false]) {
      const options = { organizationId, ownReadsOnly }
      call('ownReadIdsForAccount', `${name}, switch ${ownReadsOnly ? 'on' : 'off'}`, [account, P727_ROWS_B, options], ownReadIdsForAccount)
      const ids = ownReadIdsForAccount(account, P727_ROWS_B, options)
      call('bookingQueryPlan', `${name}, switch ${ownReadsOnly ? 'on' : 'off'}`, [viewer, [], { ownBookingIds: ids, enforced: ownReadsOnly }], bookingQueryPlan)
      // 1.183.0: with their own manager bookings (no email and no rows: the rules answer none through those).
      const managerIds = ownReadIdsForAccount({ ...account, email: '' }, [], options)
      call('bookingQueryPlan', `${name}, switch ${ownReadsOnly ? 'on' : 'off'}, own manager bookings too`, [viewer, [], { ownBookingIds: ids, ownManagerBookingIds: managerIds, enforced: ownReadsOnly }], bookingQueryPlan)
      // 1.194.0: logins from before in another company, one query each.
      call('formerLoginReadIds', `${name}, switch ${ownReadsOnly ? 'on' : 'off'}`, [account, P727_ROWS_B, options], formerLoginReadIds)
      const formerLoginIds = formerLoginReadIds(account, P727_ROWS_B, options)
      call('bookingQueryPlan', `${name}, switch ${ownReadsOnly ? 'on' : 'off'}, logins from before too`, [viewer, [], { ownBookingIds: ids, ownManagerBookingIds: managerIds, formerLoginIds, enforced: ownReadsOnly }], bookingQueryPlan)
      call('leaveQueryPlan', `${name}, switch ${ownReadsOnly ? 'on' : 'off'}`, [viewer, { ownIds: ids, email: 'jo@x.test', operativeOwnLeave: ownReadsOnly }], leaveQueryPlan)
    }

  // 1.183.0 (fault 94): the days booked while Jo was a manager, on the timesheet she signs now.
  const [signedAt, inCopy] = [Date.parse('2026-12-20T18:00:00Z'), (id: string) => ({ lines: [{ id: `mgr-${id}-normal`, bookingId: id, bookingCollection: 'managerSiteBookings' }] })]
  const record = (bookingId: string) => [{ bookingId, collection: 'managerSiteBookings', fingerprint: 'f' }]
  const managerSiteBookings = [{ id: 'D1', userId: 'U-JO' }, { id: 'D2', userId: 'u-jo' }, { id: 'OLD', userId: 'U-JO-OLD' }]
  for (const [name, sheet, change, otherSheets] of [
    ['nothing stored yet', null, null, []],
    ['signed without them', { operativeSignedAt: signedAt, operativeSignedBookings: [] }, { waitingFor: null }, []],
    ['signed with one', { operativeSignedAt: signedAt, operativeSignedBookings: record('d1') }, { waitingFor: null }, []],
    ['signed off with one under an id from before', { operativeSignedAt: signedAt, managerSignedAt: signedAt, weeklyReportOverride: inCopy('OLD') }, { waitingFor: null }, []],
    ['back to sign again', { operativeSignedAt: signedAt, operativeSignedBookings: record('OLD') }, { waitingFor: 'person' }, []],
    ['one is on another exported sheet', null, null, [{ operativeSignedAt: signedAt, exportedAt: signedAt, weeklyReportOverride: inCopy('D2') }]],
    ['the other sheets could not be read', null, null, null],
  ] as const) call('ownTimesheetManagerBookings', name, [{ personId: 'U-JO', sheet, change, otherSheets, managerSiteBookings }], ownTimesheetManagerBookings)

  const leave = { annualLeaveEnabled: true, daysPerYear: 25, orgDaysPerYear: 28, startMonth: 1, endMonth: 12, orgStartMonth: 1, orgEndMonth: 12, onDayKey: '2026-12-24', timeZone: 'Europe/London', bookings: [], nonWorkingDayKeys: [] }
  for (const [name, over] of [
    ['no adjustment: the days per year', {}],
    ['two days added and half a day taken off this year, one last year', { adjustments: [{ days: 2, yearKey: '2026-01-01' }, { days: -0.5, yearKey: '2026-01-01' }, { days: 5, yearKey: '2025-01-01' }] }],
    ['this year’s own allowance, adjusted', { yearAllowance: 10, yearAllowanceKey: '2026-01-01', adjustments: [{ days: 1, yearKey: '2026-01-01' }] }],
    ['leave carried over', { carriesOver: true, maxCarryOverDays: 5, adjustments: [{ days: 1, yearKey: '2026-01-01' }] }],
    ['no allowance', { annualLeaveEnabled: false, adjustments: [{ days: 2, yearKey: '2026-01-01' }] }],
  ] as const) call('annualLeaveBalance', `allowance: ${name}`, [{ ...leave, ...over }], annualLeaveBalance)
  return out
}
