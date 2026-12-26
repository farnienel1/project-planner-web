/** Owner decision (audit answers, point 14): an accepted clash is taken back on the Warnings page too. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ApprovedClashes, type ApprovedClashLists } from '@/components/warnings/ApprovedClashes'
import { webJobAccessViewer } from '@/lib/access/readPlan'
import { applyDeviceOrgMembership } from '@/lib/orgMembership/webActiveOrg'
import { canViewWarnings } from '@/lib/permissions'
import { DEFAULT_PAYROLL_POLICY, DEFAULT_WARNING_DETECTION } from '@/lib/settings/organizationSettings'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { UserRole, type Booking, type Operative, type Project, type User } from '@/types'
import { activeOrgWarnings, approvedOrgClashes, generateOrgWarnings } from './generateOrgWarnings.ts'

const WED = new Date('2026-09-16T12:00:00+01:00')
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

const account = (id: string, partial: Record<string, unknown> = {}, permissions: Record<string, boolean> = {}) =>
  ({
    id, email: `${id.toLowerCase()}@site.test`, firstName: id, surname: 'Test', organizationId: 'org', role: UserRole.MANAGER, isActive: true, passwordSet: true, isSuperAdmin: false,
    permissions: { manager: true, projects: true, smallWorks: true, ...permissions }, createdAt: WED, updatedAt: WED, ...partial,
  }) as unknown as User
const operative = (id: string) =>
  ({ id, email: `${id.toLowerCase()}@site.test`, firstName: id, lastName: 'Op', isActive: true, skills: [], qualifications: [], organizationId: 'org', createdAt: WED, updatedAt: WED }) as unknown as Operative
const project = (id: string, managerId: string) =>
  ({ id, jobNumber: id, siteName: 'Site', organizationId: 'org', managerId, manager: { name: 'Custom', email: `${managerId.toLowerCase()}@site.test` }, isLive: true, startDate: WED, endDate: WED, createdAt: WED, updatedAt: WED }) as unknown as Project
const booking = (id: string, operativeId: string, projectId: string, workStartTime: string, workEndTime: string) =>
  ({ id, operativeId, projectId, workStartTime, workEndTime, timeSlot: 'CUSTOM_HOURS', date: WED, bookedBy: 'admin', status: 'Confirmed', createdAt: WED, updatedAt: WED }) as unknown as Booking
const siteBooking = (id: string, userId: string, projectId: string) =>
  ({ id, userId, locationType: 'project', locationId: projectId, projectId, organizationId: 'org', date: WED, timeSlot: 'FULL DAY', createdAt: WED, updatedAt: WED }) as unknown as ManagerSiteBooking

const MIA = account('MIA')
const NED = account('NED')

/** OP1 clashes on Mia's job (three bookings, two overlapping pairs), OP2 on Ned's; Ned is double booked himself. */
const scan = (viewer: User | null) =>
  generateOrgWarnings({
    viewer: webJobAccessViewer(viewer),
    bookings: [
      booking('A', 'OP1', 'P1', '08:00', '12:00'), booking('B', 'OP1', 'P1', '10:00', '14:00'), booking('C', 'OP1', 'P1', '13:00', '16:00'),
      booking('D', 'OP2', 'P2', '08:00', '12:00'), booking('E', 'OP2', 'P2', '10:00', '14:00'),
    ],
    managerSiteBookings: [siteBooking('X', 'NED', 'P2'), siteBooking('Y', 'NED', 'P2')],
    operatives: [operative('OP1'), operative('OP2')],
    users: [MIA, NED],
    projects: [project('P1', 'MIA'), project('P2', 'NED')],
    holidays: [],
    payrollPolicy: DEFAULT_PAYROLL_POLICY,
    warningDetection: DEFAULT_WARNING_DETECTION,
    referenceDate: WED,
  })

const names = (lists: ApprovedClashLists) => [...lists.clashWarnings.map((w) => w.operativeId), ...lists.managerClashWarnings.map((w) => w.userId)]
const ADMIN = account('ANN', { role: UserRole.ADMIN }, { adminAccess: true })
const ALL = [{ id: 'A|B' }, { id: 'B|C' }, { id: 'D|E' }, { id: 'X|Y' }].map((row) => ({ ...row, bookingAId: row.id[0], bookingBId: row.id[2] }))

test('approved clashes are the ones hidden by an approval; a dismissed or half approved clash is not listed', () => {
  const rows = scan(ADMIN)
  assert.deepEqual(names(rows).sort(), ['NED', 'OP1', 'OP2'])
  assert.deepEqual(names(approvedOrgClashes(rows, { approvedKeys: [], acceptedClashes: ALL })).sort(), ['NED', 'OP1', 'OP2'])
  assert.deepEqual(names(approvedOrgClashes(rows, { approvedKeys: [], acceptedClashes: [] })), [])
  // A cluster only when every pair is approved, from either collection, whatever the letter case.
  assert.deepEqual(names(approvedOrgClashes(rows, { approvedKeys: [], acceptedClashes: ALL.slice(0, 1) })), [])
  assert.deepEqual(names(approvedOrgClashes(rows, { approvedKeys: ['b|c'], acceptedClashes: ALL.slice(0, 1) })), ['OP1'])
  // Dismissed only (`resolvedKeys`): hidden from the warnings, never an approval.
  const dismissed = rows.managerClashWarnings[0].resolutionKey
  const active = activeOrgWarnings(rows, { resolvedKeys: [dismissed, 'D|E'], acceptedClashes: [], dismissedQualificationKeys: new Set() })
  assert.deepEqual(names(active), ['OP1'])
  assert.deepEqual(names(approvedOrgClashes(rows, { approvedKeys: [], acceptedClashes: [] })), [])
  // Every pair stays on the row, so all of them are undone; without them the clash is a warning again.
  const [cluster] = approvedOrgClashes(rows, { approvedKeys: [], acceptedClashes: ALL }).clashWarnings.filter((w) => w.operativeId === 'OP1')
  assert.deepEqual(cluster.pairs, [{ bookingAId: 'A', bookingBId: 'B' }, { bookingAId: 'B', bookingBId: 'C' }])
  const after = activeOrgWarnings(rows, { resolvedKeys: [], acceptedClashes: ALL.slice(2), dismissedQualificationKeys: new Set() })
  assert.deepEqual(names(after), ['OP1'])
})

test('a manager gets only the approved clashes of their own jobs and people', () => {
  assert.deepEqual(names(approvedOrgClashes(scan(MIA), { approvedKeys: [], acceptedClashes: ALL })), ['OP1'])
  assert.deepEqual(names(approvedOrgClashes(scan(NED), { approvedKeys: [], acceptedClashes: ALL })).sort(), ['NED', 'OP2'])
})

test('who may take an approval back is who sees warnings in the open company, not at home', () => {
  const at = (home: User, role: string) => applyDeviceOrgMembership(home, 'org', 'other', { role, status: 'active' }, role)
  assert.equal(canViewWarnings(at(ADMIN, 'operative')), false)
  assert.equal(canViewWarnings(at(account('OLA', { role: UserRole.OPERATIVE }, { manager: false, operativeMode: true }), 'manager')), true)
  const screen = read('components/warnings/WarningsScreen.tsx')
  assert.match(screen, /\{onUnapproveClash && canViewWarnings\(user\) \? \(\s*<ApprovedClashes/)
  assert.doesNotMatch(screen, /hasAdminAccess\(/)
})

test('the list: one row per clash with the site\'s own words, nothing when none is approved', () => {
  const html = (clashes: ApprovedClashLists | null, hidden = false) =>
    renderToStaticMarkup(createElement(ApprovedClashes, { clashes, sortDirection: 'oldest', hidden, onUnapprove: async () => {} }))
  const shown = html(approvedOrgClashes(scan(ADMIN), { approvedKeys: [], acceptedClashes: ALL }))
  assert.equal(shown.match(/>Remove approval</g)?.length, 3)
  assert.match(shown, /Approved clashes/)
  assert.match(shown, /OP1 Op/)
  assert.match(shown, /Wed 16 Sep/)
  assert.equal(html(null), '')
  assert.equal(html({ clashWarnings: [], managerClashWarnings: [] }), '')
  assert.equal(html(scan(ADMIN), true), '')
})

test('taking back reads the stored approvals first and undoes every pair; a refusal reaches the list', () => {
  const page = read('app/dashboard/warnings/page.tsx')
  const handler = page.slice(page.indexOf('const handleUnapproveClash'), page.indexOf('const handleDeleteBooking'))
  assert.ok(handler.indexOf('await loadClashUndoDocs(') > 0)
  assert.ok(handler.indexOf('await loadClashUndoDocs(') < handler.indexOf('await unapproveBookingClashPairs(openOrgId, clash.pairs, docs)'))
  assert.match(handler, /await unapproveBookingClash\(\s*openOrgId,[\s\S]*?docs\s*\)/)
  assert.match(handler, /throw error/)
  assert.match(handler, /currentOrgId\.current !== openOrgId\) return/)
  // The approvals shown are the approved keys, never the dismissed ones.
  assert.match(page, /approvedOrgClashes\(visible, \{ approvedKeys, acceptedClashes \}\)/)
  assert.match(page, /setApprovedKeys\(keys\.approvedKeys\)/)
})
