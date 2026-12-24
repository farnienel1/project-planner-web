/**
 * Rulebook §2 "Offline rules" as one table, so iOS and Android read the same answer for every control.
 *
 * Web is online only. On iOS and Android each action is one of:
 *   - `allowedOffline`: queued on the device and pushed when the connection returns; the item shows
 *     `OFFLINE_PENDING_SYNC_LABEL` ("Pending sync") until the server confirms it.
 *   - `onlineOnly`: the control is disabled offline with `OFFLINE_ONLINE_ONLY_MESSAGE`
 *     ("Connect to the internet to change this").
 *   - `readOnlyOffline`: shows the last synced data labelled `offlineLastUpdatedLabel` ("Last updated …") and is
 *     never recalculated from unsynced local changes.
 *
 * Action ids are stable strings (iOS `OfflineAction` raw values). Create, edit and delete a labour or manager schedule
 * booking are queued (1.33.0, owner decision 4 Nov "Offline delete on iOS"): the delete is queued with its tombstone
 * (`bookingTombstoneWriteFields`) and replayed through `offlineDeleteReplayDecision`. Deleting a subcontractor
 * booking stays online only (`booking.delete_subcontractor`; `bookingDeleteOfflineAction` picks the id). There is no
 * 1.86.0: Replace (`booking.replace`) is queued too (`offlineReplaceReplayDecision`). There is no
 * cancel action (1.33.0, owner decision 4 Nov "Cancel is removed as a user action"): an old build asking for
 * `booking.cancel` gets `onlineOnly`, the answer for an unknown id.
 */

import { partsInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'

export const OFFLINE_AVAILABILITIES = ['allowedOffline', 'onlineOnly', 'readOnlyOffline'] as const
export type OfflineAvailability = (typeof OFFLINE_AVAILABILITIES)[number]

/** Every action §2 names, by stable id, with its availability. */
export const OFFLINE_ACTIONS = {
  // Allowed offline
  'booking.create': 'allowedOffline',
  'booking.edit': 'allowedOffline',
  // 1.33.0: labour (`bookings`) and manager schedule (`managerSiteBookings`) deletes, iOS and Android.
  'booking.delete': 'allowedOffline',
  // 1.86.0 (owner decision 24 Nov): Replace on a double-booking row (create + delete + tombstone in one batch) is
  // queued as one item and replayed through `offlineReplaceReplayDecision`. Online only from 1.41.0 to 1.85.
  'booking.replace': 'allowedOffline',
  'annual_leave.request': 'allowedOffline',
  // 1.133.0 (P300, owner decision 20 Dec): a self-booker removing their own leave on iOS / Android is queued; the row
  // shows `OFFLINE_PENDING_SYNC_LABEL`, never "removed", until the server confirms (`ownLeaveRemoveOutcomeText`).
  'annual_leave.remove_own': 'allowedOffline',
  'profile.own_fields': 'allowedOffline',
  'notifications.own_toggles': 'allowedOffline',
  // 1.96.0 (owner 26 Nov): signing a toolbox talk or RAMS on iOS / Android is queued (`healthSafetySignatureWriteFields`
  // is a field-path update plus arrayUnion, safe to replay); shows `HEALTH_SAFETY_SIGNED_OFFLINE_LABEL` until confirmed.
  'health_safety.sign_toolbox_talk': 'allowedOffline',
  // P10 (§29): submitting a site audit (project or personal) is kept on the device with its photos and sent when the
  // connection returns; it reads "Not sent" until the audit document is saved.
  'site_audit.submit': 'allowedOffline',
  // 1.124.0 (Android P59, owner decision 9 Dec): the person's My Projects / My Small works picks (`worksListPicks/{uid}`).
  'works.my_list': 'allowedOffline',
  // 1.124.0 (Android P39, owner decision 14 Dec): marking one of your own notifications read (`notificationReadWriteFields`).
  'notifications.mark_read': 'allowedOffline',
  // 1.124.0 (Android P57, owner decision 14 Dec): asking to cancel your own approved leave, and changing your own
  // leave between full day and half day, stay online only (the allowance check needs fresh figures).
  'annual_leave.cancel_request': 'onlineOnly',
  'annual_leave.change_slot': 'onlineOnly',
  // 1.131.0 (Android P280): adding or taking off annual leave days (`annualLeaveAdjustments`) is online only (§4.4).
  'annual_leave.adjust': 'onlineOnly',
  // Online only: bookings (1.33.0: subcontractor bookings are deleted online only)
  'booking.delete_subcontractor': 'onlineOnly',
  // 1.125.0 (Android P188): named, not changed — an unlisted id was already online only, and iOS already refuses
  // leave for someone else offline. Creating (or editing) a subcontractor booking; booking leave for another person.
  'booking.create_subcontractor': 'onlineOnly',
  'annual_leave.book_for_other': 'onlineOnly',
  // Online only: jobs and wholesalers (1.128.0, Android P225, P71, P255; as the iPhone)
  'works.create': 'onlineOnly',
  'works.edit': 'onlineOnly',
  'wholesalers.save': 'onlineOnly',
  'wholesalers.delete': 'onlineOnly',
  // Named so every app greys out the same controls (Android P113, P240). An unlisted id was already online only, so
  // nothing changes: no app saves any of these offline.
  'tasks.save': 'onlineOnly',
  'tasks.delete': 'onlineOnly',
  'deadlines.save': 'onlineOnly',
  'jobs.visibility': 'onlineOnly',
  'settings.job_types': 'onlineOnly',
  'clients.save': 'onlineOnly',
  'clients.delete': 'onlineOnly', // 1.158.0 (Android P567)
  'subcontractors.save': 'onlineOnly',
  'subcontractors.documents': 'onlineOnly',
  'qualifications.save': 'onlineOnly',
  'qualifications.library': 'onlineOnly',
  'compliance.save': 'onlineOnly',
  'compliance.share': 'onlineOnly',
  'compliance.zip': 'onlineOnly',
  // Online only: organisation settings
  'settings.company_details': 'onlineOnly',
  'settings.currency': 'onlineOnly',
  'settings.working_hours_overtime': 'onlineOnly',
  'settings.warnings': 'onlineOnly',
  'settings.payment_runs': 'onlineOnly',
  'settings.material_order_cut_off': 'onlineOnly',
  'settings.schedule_options': 'onlineOnly',
  'settings.annual_leave': 'onlineOnly',
  // Online only: Manage Users
  'users.role': 'onlineOnly',
  'users.line_manager': 'onlineOnly',
  'users.employment_status': 'onlineOnly',
  'users.pay_rate': 'onlineOnly',
  'users.exclusions': 'onlineOnly',
  'users.inactive': 'onlineOnly',
  'users.invites': 'onlineOnly',
  'users.edit_profile': 'onlineOnly',
  'users.ghost_create': 'onlineOnly',
  'users.delete': 'onlineOnly',
  'users.super_admin': 'onlineOnly',
  // Online only: approvals
  'approvals.annual_leave': 'onlineOnly',
  // 1.137.0 (Android P411): a manager or admin removing someone else's approved leave (`OTHER_LEAVE_REMOVE_COPY`).
  'annual_leave.remove_for_other': 'onlineOnly',
  'approvals.timesheet_signing': 'onlineOnly',
  'approvals.clash': 'onlineOnly',
  // Online only: overtime, PAYE claims, timesheets and the weekly report (Android P91). Named, not changed: an unlisted
  // id was already online only. The iPhone greys the overtime actions and timesheet signing offline; its claim screens,
  // adding timesheet price work or expenses, and weekly report Generate have no offline check today.
  'overtime.send': 'onlineOnly',
  'overtime.withdraw': 'onlineOnly',
  'overtime.decide': 'onlineOnly',
  'overtime.report': 'onlineOnly',
  'paye_claims.save': 'onlineOnly',
  'paye_claims.review': 'onlineOnly',
  'paye_claims.report': 'onlineOnly',
  'timesheets.save': 'onlineOnly',
  'timesheets.export': 'onlineOnly',
  'timesheets.revision': 'onlineOnly',
  'weekly_report.generate': 'onlineOnly',
  // Online only: account actions
  'account.sign_in': 'onlineOnly',
  'account.password': 'onlineOnly',
  'account.switch_organization': 'onlineOnly',
  // Read-only offline
  'view.daily_overview': 'readOnlyOffline',
  'view.warnings': 'readOnlyOffline',
  'view.weekly_report': 'readOnlyOffline',
  'view.my_schedule': 'readOnlyOffline',
} as const satisfies Record<string, OfflineAvailability>

/** 1.96.0: shown on a toolbox talk / RAMS signature queued offline until the server confirms it. */
export const HEALTH_SAFETY_SIGNED_OFFLINE_LABEL = 'Signed — will sync when online'

export type OfflineActionId = keyof typeof OFFLINE_ACTIONS

export const OFFLINE_ONLINE_ONLY_MESSAGE = 'Connect to the internet to change this'
export const OFFLINE_PENDING_SYNC_LABEL = 'Pending sync'
export const OFFLINE_LAST_UPDATED_PREFIX = 'Last updated'

/**
 * The availability of an action id. An unknown id is `onlineOnly`, so a control nobody listed is never queued
 * offline by accident.
 */
export function offlineAvailability(actionId: unknown): OfflineAvailability {
  const id = typeof actionId === 'string' ? actionId.trim() : ''
  return Object.prototype.hasOwnProperty.call(OFFLINE_ACTIONS, id)
    ? OFFLINE_ACTIONS[id as OfflineActionId]
    : 'onlineOnly'
}

/**
 * 1.33.0: the offline action id for deleting a booking in `collection` — `booking.delete` for labour (`bookings`) and
 * manager schedule (`managerSiteBookings`) bookings, `booking.delete_subcontractor` (online only) for
 * `subcontractorBookings` and anything else, so an unlisted collection is never deleted offline.
 */
export function bookingDeleteOfflineAction(collection: unknown): 'booking.delete' | 'booking.delete_subcontractor' {
  const value = typeof collection === 'string' ? collection.trim() : ''
  return value === 'bookings' || value === 'managerSiteBookings' ? 'booking.delete' : 'booking.delete_subcontractor'
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/**
 * "Last updated 31 Oct 2026, 14:05": the last sync instant in the organisation zone, 24-hour clock, English
 * month abbreviations (fixed, not the device locale). Null when there has been no sync or the instant is invalid.
 */
export function offlineLastUpdatedLabel(iso: unknown, timeZone?: string | null): string | null {
  if (iso == null || iso === '') return null
  const date = iso instanceof Date ? iso : new Date(iso as string | number)
  if (Number.isNaN(date.getTime())) return null
  const parts = partsInZone(date, zoneOrLondon(timeZone))
  return `${OFFLINE_LAST_UPDATED_PREFIX} ${parts.d} ${MONTHS[parts.m - 1]} ${parts.y}, ${pad(parts.h)}:${pad(parts.min)}`
}
