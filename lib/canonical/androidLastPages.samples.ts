/**
 * Cross-platform contract cases for P688, P23 item 24, P679, P748, P61, P78, P80, P775 and
 * P769. `ruleCallCases` adds them; iOS and
 * Android run each through the packed script.
 */
import {
  dayOvertimeIncludedText,
  deadlineReminderRowPlan,
  deadlineReminderRowsToDelete,
  fileReportAllowed,
  healthSafetyDocumentSearch,
  notificationDocumentId,
  organisationRoleCounts,
  overtimeLineDetailText,
  overtimeRequestLineText,
  parseUserEmailClaim,
  payrollHoursResult,
  staffAccountRoleOf,
  storedFileTarget,
  userEmailClaimPath,
} from '.'
import type { OrgPayrollTimePolicy } from './organizationSettings'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

const POLICY = {
  standardDayStart: '07:00',
  standardDayEnd: '16:00',
  unpaidBreakMinutes: 30,
  standardPaidHours: 8.5,
  breakWindowStart: '11:30',
  breakWindowEnd: '12:00',
  weekdayOutsideStandardMultiplier: 1.5,
  saturday: { allHoursAtMultiplierMode: true, allHoursMultiplier: 2, sameAsSaturday: false, breakPaid: false },
  sunday: { allHoursAtMultiplierMode: true, allHoursMultiplier: 2, sameAsSaturday: false },
} as unknown as OrgPayrollTimePolicy

/** What the pay rule answers for a booking on Monday 16 or Saturday 14 November 2026. */
export const payFor = (day: 'mon' | 'sat', workStartTime: string, workEndTime: string, otMultiplierOverride?: number) =>
  payrollHoursResult({
    booking: { timeSlot: 'CUSTOM_HOURS', workStartTime, workEndTime, otMultiplierOverride },
    dayKey: day === 'mon' ? '2026-11-16' : '2026-11-14',
    policy: POLICY,
    timeZone: 'Europe/London',
  })

export const DEADLINE_ROW_INPUT = {
  organizationId: 'ORG-1',
  deadline: {
    id: '6f1c2a34-9b7d-4e21-8c55-0a1b2c3d4e5f',
    title: 'First fix',
    location: 'Level 2',
    status: 'inProgress',
    dueDayKey: '2026-12-18',
    reminderDaysBefore: 1,
    assigneeUserIds: ['u-Jo', 'OP-JO', 'AbC123xyz', 'nobody'],
  },
  jobName: 'Station Rd · C123',
  timeZone: 'Europe/London',
  roster: [
    { id: 'u-Jo', email: 'jo@x.test', isActive: true, passwordSet: true },
    { id: 'AbC123xyz', email: 'al@x.test', isActive: true, passwordSet: true },
    { id: 'u-gone', email: 'gone@x.test', isActive: false, passwordSet: true },
  ],
  catalogue: [{ id: 'OP-JO', email: 'jo@x.test' }],
}

/** The day it was due before: 15 December, as `created` in its history says. */
const WAS_DUE = { dueDayKey: '2026-12-15', dueMs: Date.UTC(2026, 11, 15) }
const MOVED = { ...DEADLINE_ROW_INPUT.deadline, history: [{ type: 'created', dueMs: WAS_DUE.dueMs }] }
const BEFORE = { ...DEADLINE_ROW_INPUT.deadline, ...WAS_DUE }
const DEADLINE_MOVES = [
  ['a new deadline', { previous: null }],
  ['saved, not moved', { previous: DEADLINE_ROW_INPUT.deadline }],
  ['this save moved it', { deadline: MOVED, previous: BEFORE }],
  ['this save moved it, and nothing says when it was first due', { previous: BEFORE }],
  ['moved before, not by this save', { deadline: MOVED, previous: MOVED }],
  ['moved before, and somebody joins it', { deadline: MOVED, previous: { ...MOVED, assigneeUserIds: ['u-Jo'] } }],
  ['moved back to its first day', { deadline: { ...DEADLINE_ROW_INPUT.deadline, originalDueMs: Date.UTC(2026, 11, 18) }, previous: BEFORE }],
] as const

const standing = (type: 'deadline_reminder' | 'deadline_due', day: number, dated?: number, userId = 'u-Jo') => ({
  id: notificationDocumentId(`${type === 'deadline_due' ? 'deadlineDue' : 'deadlineReminder'}|${DEADLINE_ROW_INPUT.deadline.id.toUpperCase()}|${userId}${dated ? `|2026-12-${dated}` : ''}`),
  type,
  userId,
  createdAtMs: Date.UTC(2026, 11, day, 8),
})
/** The rows that stand when an admin saves the deadline, due on 18 December now, at noon on 10 December. */
const DEADLINE_ROWS_STANDING = [
  ['none', { stored: [] }],
  ['the right ones', { stored: [standing('deadline_reminder', 17), standing('deadline_due', 18)] }],
  ['those of the day it was due before', { deadline: MOVED, stored: [standing('deadline_due', 15), standing('deadline_due', 15, undefined, 'AbC123xyz')] }],
  ['that one, and the new day’s by somebody else', { deadline: MOVED, stored: [standing('deadline_due', 15), standing('deadline_due', 18, 18)] }],
  ['one that was shown', { deadline: MOVED, stored: [standing('deadline_due', 9)] }],
  ['one that was shown, and the new day’s', { deadline: MOVED, stored: [standing('deadline_due', 9), standing('deadline_due', 18, 18)] }],
  ['the reminder is switched off', { deadline: { ...DEADLINE_ROW_INPUT.deadline, reminderDaysBefore: null }, stored: [standing('deadline_reminder', 17), standing('deadline_due', 18)] }],
  ['finished', { deadline: { ...MOVED, status: 'complete' }, stored: [standing('deadline_due', 9), standing('deadline_due', 18, 18)] }],
  ['one of somebody who is not on it, and another notice', { stored: [standing('deadline_due', 15, undefined, 'u-other'), { ...standing('deadline_due', 15), type: 'deadline_assigned' }] }],
] as const

export const HS_RAMS = [
  { id: 'R-1', title: 'Hot works', trade: 'Plumbing', version: 1, status: 'active', fileName: 'weld.pdf' },
  { id: 'R-2', title: 'Working at height', trade: 'General', version: 2, status: 'superseded', fileName: null },
]
export const HS_OTHER = [
  { id: 'O-1', title: 'COSHH sheet', trade: null, category: 'site_wide', fileName: 'Glue.PDF' },
  { id: 'O-2', title: 'Permit', trade: 'Electrical', category: 'trade', fileName: null },
]

const FIREBASE = 'https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/organizations%2FORG-1%2Fx%20y.pdf?alt=media'
export const STORED_FILE_REFS: ReadonlyArray<string | null> = [
  `${FIREBASE}&token=abc`,
  FIREBASE,
  ` ${FIREBASE} `,
  'gs://demo.appspot.com/organizations/ORG-1/a.pdf',
  'organizations/ORG-1/a.pdf',
  'https://example.test/a.pdf',
  'file:///var/mobile/a.pdf',
  'javascript:alert(1)',
  '/private/a.pdf',
  '',
  null,
]

/** P775: one person of each kind, as stored. */
export const STAFF_ROLE_USERS: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  ['the super admin', { id: 'u-1', isSuperAdmin: true, role: 'admin' }],
  ['an admin', { id: 'u-2', permissions: { adminAccess: true } }],
  ['a manager by permission', { id: 'u-3', permissions: { manager: true } }],
  ['a manager by role only', { id: 'u-4', role: 'Manager', manager: false }],
  ['operative mode', { id: 'u-5', operativeMode: true, manager: true }],
  ['a row with no role', { id: 'u-6' }],
]

/** P769: request lines as `parseOvertimeRequestDocument` returns them (the fields the words need). */
const requestLine = (over: Record<string, unknown>) => ({
  action: 'keep', cancel: false, proposedStart: null, proposedEnd: null, proposedMultiplier: null, overtimeHoursBefore: 2, overtimeHoursAfter: 2, ...over,
}) as Parameters<typeof overtimeRequestLineText>[0]
export const OVERTIME_REQUEST_LINES = [
  ['as booked', requestLine({ overtimeHoursBefore: 1.5, overtimeHoursAfter: 1.5 })],
  ['new times, no rate asked for', requestLine({ action: 'edit', proposedStart: '07:30', proposedEnd: '17:00', overtimeHoursAfter: 0.5 })],
  ['new times and a rate', requestLine({ action: 'edit', proposedStart: '07:30', proposedEnd: '18:00', proposedMultiplier: 1.75, overtimeHoursBefore: 2.25 })],
  ['trimmed', requestLine({ action: 'strike', proposedStart: '07:30', proposedEnd: '16:00', overtimeHoursAfter: 0 })],
  ['the booking removed', requestLine({ action: 'strike', cancel: true, overtimeHoursAfter: 0 })],
] as const

const overtimeLine = { dayLabel: 'Tue 4 Nov', start: '07:30', end: '18:00', figures: { dayWindow: '07:30–16:00' }, requestLine: null }
export const OVERTIME_LINES = [
  ['its times and the working day', overtimeLine, 'Custom hours'],
  ['a change waiting', { ...overtimeLine, requestLine: OVERTIME_REQUEST_LINES[1][1] }, 'Custom hours'],
  ['a trim waiting', { ...overtimeLine, requestLine: OVERTIME_REQUEST_LINES[3][1] }, 'Custom hours'],
  ['cancelled, no figures', { ...overtimeLine, figures: null }, 'Custom hours'],
  ['no working day', { ...overtimeLine, figures: { dayWindow: null } }, 'Custom hours'],
  ['no times, the slot in the website’s words', { ...overtimeLine, start: '', end: '' }, 'Full day'],
  ['no times, the slot as stored', { ...overtimeLine, start: '', end: '' }, 'FULL DAY'],
] as const

export function androidLastPagesCases(): Case[] {
  const out: Case[] = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const call = (fn: string, name: string, args: unknown[], rule: (...args: never[]) => unknown) => {
    const plain = json(args) as unknown[]
    out.push({ function: fn, name, ...(plain.length === 1 ? { input: plain[0] } : { input: null, args: plain }), expected: json(rule(...(plain as never[])) ?? null) })
  }

  for (const [name, results] of [
    ['one booking', [payFor('mon', '16:00', '20:00')]],
    ['two at one rate, one without overtime', [payFor('mon', '05:00', '07:00'), payFor('mon', '08:00', '10:00'), payFor('mon', '16:00', '18:30')]],
    ['a break worked in it', [payFor('sat', '08:00', '14:30'), payFor('sat', '15:00', '16:00')]],
    ['two rates', [payFor('mon', '05:00', '07:00'), payFor('mon', '16:00', '18:00', 2)]],
    ['none', [payFor('mon', '08:00', '10:00'), null]],
    ['three minutes', [payFor('mon', '16:00', '16:03')]],
    ['only the unpaid break', [payFor('sat', '11:30', '12:00')]],
    ['no bookings', []],
  ] as const) call('dayOvertimeIncludedText', name, [results], dayOvertimeIncludedText)

  call('organisationRoleCounts', 'every kind of person', [[
    { id: 's', isSuperAdmin: true }, { id: 'a', permissions: { adminAccess: true } }, { id: 'a2', adminAccess: true, operativeMode: true },
    { id: 'm', role: 'manager', manager: true }, { id: 'm2', permissions: { manager: true } }, { id: 'none', manager: false, role: '' },
    { id: 'o', operativeMode: true, manager: true }, { id: 'o2', role: 'operative' }, { id: 'off', adminAccess: true, isActive: false },
  ]], organisationRoleCounts)
  call('organisationRoleCounts', 'one manager', [[{ id: 'm', manager: true }]], organisationRoleCounts)
  call('organisationRoleCounts', 'nobody', [[]], organisationRoleCounts)

  const { deadline } = DEADLINE_ROW_INPUT
  for (const [name, over] of [
    ['two people, one of them by two ids', {}],
    ['a deadline id that is no UUID', { deadline: { ...deadline, id: 'DL-1 é' } }],
    ['no reminder set', { deadline: { ...deadline, reminderDaysBefore: null } }],
    ['completed', { deadline: { ...deadline, status: 'complete' } }],
    ['nobody assigned', { deadline: { ...deadline, assigneeUserIds: [] } }],
    ['only somebody who has left', { deadline: { ...deadline, assigneeUserIds: ['u-gone'] } }],
    ['no job name, another zone', { jobName: '', timeZone: 'America/New_York' }],
    ['on the due day: the reminder’s day is over', { nowMs: Date.UTC(2026, 11, 18, 12) }],
    ['the day after', { nowMs: Date.UTC(2026, 11, 19, 12) }],
    ...DEADLINE_MOVES,
  ] as const) call('deadlineReminderRowPlan', name, [{ ...DEADLINE_ROW_INPUT, ...over }], deadlineReminderRowPlan)
  for (const [name, over] of DEADLINE_ROWS_STANDING) {
    const input = { ...DEADLINE_ROW_INPUT, nowMs: Date.UTC(2026, 11, 10, 12), ...over }
    call('deadlineReminderRowsToDelete', name, [input], deadlineReminderRowsToDelete)
    call('deadlineReminderRowPlan', `an admin, ${name}`, [input], deadlineReminderRowPlan)
  }

  for (const search of ['', '  ', ' HOT ', 'plumb', 'SUPERSEDED', 'weld', 'site wide', 'zzz']) call('healthSafetyDocumentSearch', `RAMS: "${search}"`, [{ kind: 'rams', documents: HS_RAMS, search }], healthSafetyDocumentSearch)
  for (const search of ['', 'coshh', 'electrical', 'site_wide', ' Site Wide', 'glue.pdf', 'zzz']) call('healthSafetyDocumentSearch', `other: "${search}"`, [{ kind: 'other', documents: HS_OTHER, search }], healthSafetyDocumentSearch)

  for (const [name, data] of [['a claim', { userId: ' u-Jo ' }], ['no id', {}], ['a blank id', { userId: ' ' }], ['no document', null]] as const) call('parseUserEmailClaim', name, [data], parseUserEmailClaim)
  for (const [org, email] of [['ORG-1', ' Jo@X.test '], ['ORG-1', ''], ['', 'jo@x.test'], ['ORG-1', 'a/b@x.test']]) call('userEmailClaimPath', `${org || 'no company'}, "${email}"`, [org, email], userEmailClaimPath)

  STORED_FILE_REFS.forEach((fileRef, index) => call('storedFileTarget', `link ${index + 1}`, [fileRef], storedFileTarget))

  for (const surface of ['site_audit', 'task_attachment', 'health_safety', 'deadline', 'nowhere']) call('fileReportAllowed', `${surface}, the viewer's own`, [{ surface, viewerUserId: 'u-1', uploadedByUserId: 'u-1', ownerUserId: 'u-1' }], fileReportAllowed)
  for (const uploadedByUserId of ['u-1', 'u-2', null]) call('fileReportAllowed', `evidence uploaded by ${uploadedByUserId}`, [{ surface: 'variation_evidence', viewerUserId: 'u-1', uploadedByUserId }], fileReportAllowed)
  call('fileReportAllowed', 'evidence still uploading', [{ surface: 'variation_evidence', viewerUserId: 'u-1', uploadedByUserId: 'u-2', uploading: true }], fileReportAllowed)
  for (const ownerUserId of ['u-1', 'u-2', null]) call('fileReportAllowed', `certificate of ${ownerUserId}`, [{ surface: 'qualification_certificate', viewerUserId: 'u-1', ownerUserId }], fileReportAllowed)

  for (const [name, user] of STAFF_ROLE_USERS) call('staffAccountRoleOf', name, [user], staffAccountRoleOf)

  for (const [name, line] of OVERTIME_REQUEST_LINES) call('overtimeRequestLineText', name, [line], overtimeRequestLineText)
  for (const [name, line, slotText] of OVERTIME_LINES) call('overtimeLineDetailText', name, [line, slotText], overtimeLineDetailText)
  return out
}
