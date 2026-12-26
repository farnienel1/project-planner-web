/** Accounts for the rules tests with all the fields a real one has, so that a request is as large as in the apps. */
import { Timestamp } from 'firebase/firestore'
import { USER_PERMISSION_FIELDS } from '../lib/canonical'

export type Data = Record<string, unknown>
export type Level = 'admin' | 'manager' | 'operative'
const DAY = Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z'))
const KEYS = [...USER_PERMISSION_FIELDS].filter((key) => key !== ('isSuperAdmin' as string)) as string[]

/** The switches of a level, as Manage Users stores them. */
export const permissionFlags = (level: Level): Data =>
  Object.fromEntries(KEYS.map((key) => [key, level === 'operative' ? ['operativeMode', 'materials', 'siteAudit'].includes(key) : key !== 'operativeMode' && (key !== 'adminAccess' || level === 'admin')]))
/** `users/{id}` with every field a real account has. */
export const fullAccount = (id: string, home: string, level: Level, change: Data = {}): Data => ({
  email: `${id}@ro.test`, organizationId: home, role: level, firstName: id, surname: 'Longname', lastName: 'Longname', name: `${id} Longname`, displayName: `${id} Longname`,
  mobileNumber: '07700 900001', phone: '07700 900001', status: 'active', isActive: true, passwordSet: true, isSuperAdmin: false, accountConfirmed: true, accountConfirmedAt: DAY,
  ageConfirmed: true, ageConfirmedYears: 18, ageConfirmedAt: DAY, policyAccepted: true, policyAcceptedAt: DAY, legalPackVersion: '3', legalAcceptances: { terms: '3', privacy: '3' },
  ...permissionFlags(level), skills: false, permissions: { ...permissionFlags(level), skills: false, isSuperAdmin: false }, assignedManagerUserId: 'boss', assignedManagerUserIds: ['boss'], hasNoLineManager: false,
  payBasis: 'day_rate', tradeTypePreset: 'Electrician', tradeTypeCustom: 'Alarms', employmentType: 'paye', employmentStartDate: '2024-02-01',
  annualLeaveEnabled: true, annualLeaveDaysPerYear: 28, annualLeaveYearStartMonth: 4, annualLeaveYearEndMonth: 3, annualLeaveCarriesOver: true, annualLeaveYearAllowance: 30, annualLeaveYearAllowanceKey: '2026-04', timesheetsEnabled: true,
  lastSeenAt: DAY, profilePhotoURL: 'https://x.test/a.jpg', profilePhotoUpdatedAt: DAY, pushTokens: ['a', 'b', 'c'], pushTokenUpdatedAt: DAY, notificationPreferences: Object.fromEntries(Array.from({ length: 30 }, (_, at) => [`n${at}`, true])),
  formerUserIds: Array.from({ length: 8 }, (_, at) => `${id}-old-${at}`), sameEmailUserIds: [`${id}-two`], invitationId: `inv-${id}`, webDashboardLayout: { a: [1, 2] },
  createdAt: DAY, updatedAt: DAY, updatedBy: 'boss', updatedFrom: 'ios', ...change,
})
