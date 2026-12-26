/**
 * User-level notification toggles, inbox destinations, and device-push rules.
 *
 * Screens stay in each app. Both apps read and write
 * `users/{uid}.notificationPreferences` with these keys, and both call
 * `notificationDestination` then map the kind to a native route. Do not keep a
 * second toggle list, a second deep-link map, or a second unread counter in a
 * screen. Device-push allow-list and the in-app / APNs badge number live here.
 *
 * Who is on the fan-out for a job or booking stays `receivesJobNotification`.
 * A toggle that is on does not add recipients.
 *
 * Web never sends a browser or OS notification. A closed iPhone is reached by
 * one FCM send on create of `organizations/{orgId}/notifications/{id}`.
 */

import type { AccountKind } from './userProfile'
import {
  canReviewUserTimesheets,
  canSeeVariations,
  isStaffAccount,
  type StaffAccountRole,
  type WorkCatalogueToggles,
} from './staffAccess'
import { TIMESHEET_SUBMISSION_NOTICE_TYPE } from './timesheetSubmission'
import { calendarInstantMs } from './storedInstants'

export const NOTIFICATION_PREFERENCE_KEYS = [
  'materialOrderCutOff',
  'annualLeaveRequested',
  'annualLeaveDecision',
  'projectCreated',
  'smallWorksCreated',
  'bookingClashes',
  'materialOrderPlaced',
  'bookedOntoJob',
  'operativeCreated',
  'managerCreated',
  'clientCreated',
  'warningDismissed',
  'tasksAssignedOrCompleted',
  'toolboxTalkIssued',
  'timesheetSignOff',
  'qualificationExpiry',
  'lineManagerPeerUpdates',
  'timesheetSubmissionReminder',
  'variations',
  'companyActivity',
  'overtime',
  'bookingCancelled',
] as const

export type NotificationPreferenceKey = (typeof NOTIFICATION_PREFERENCE_KEYS)[number]

export type UserNotificationPreferences = Record<NotificationPreferenceKey, boolean>

/** Every toggle defaults on. A missing key is on; only an explicit false is off. */
export const DEFAULT_USER_NOTIFICATION_PREFERENCES: UserNotificationPreferences = {
  materialOrderCutOff: true,
  annualLeaveRequested: true,
  annualLeaveDecision: true,
  projectCreated: true,
  smallWorksCreated: true,
  bookingClashes: true,
  materialOrderPlaced: true,
  bookedOntoJob: true,
  operativeCreated: true,
  managerCreated: true,
  clientCreated: true,
  warningDismissed: true,
  tasksAssignedOrCompleted: true,
  toolboxTalkIssued: true,
  timesheetSignOff: true,
  qualificationExpiry: true,
  lineManagerPeerUpdates: true,
  timesheetSubmissionReminder: true,
  variations: true,
  companyActivity: true,
  overtime: true,
  bookingCancelled: true,
}

/**
 * Older iOS keys on the same map. Read them when the current key is absent.
 * A save must not delete these keys.
 */
export const LEGACY_NOTIFICATION_PREFERENCE_ALIASES: Readonly<
  Record<string, NotificationPreferenceKey>
> = {
  bookingConflicts: 'bookingClashes',
}

const TYPE_TO_PREFERENCE: Record<string, NotificationPreferenceKey> = {
  material_order_cut_off: 'materialOrderCutOff',
  holiday_request_submitted: 'annualLeaveRequested',
  holiday_request_approved: 'annualLeaveDecision',
  holiday_request_declined: 'annualLeaveDecision',
  holiday_cancelled_by_manager: 'annualLeaveDecision',
  holiday_booked_for_you: 'annualLeaveDecision',
  project_created: 'companyActivity',
  small_works_created: 'companyActivity',
  booking_clash: 'bookingClashes',
  material_order_placed: 'materialOrderPlaced',
  material_order_created: 'materialOrderPlaced',
  booking_created: 'bookedOntoJob',
  booked_onto_job: 'bookedOntoJob',
  // 1.138.0 (§13, owner request 22 Dec): a booking the person made, or on a job they manage, was deleted.
  booking_cancelled: 'bookingCancelled',
  operative_created: 'companyActivity',
  manager_created: 'companyActivity',
  client_created: 'companyActivity',
  warning_removed: 'companyActivity',
  // 1.31.0 (§11, owner decisions): operative deleted, manager taken off jobs.
  operative_deleted: 'companyActivity',
  job_manager_removed: 'companyActivity',
  // 1.40.0 (§4.4, owner decision 11 Nov): a manual annual-leave adjustment tells every admin.
  annual_leave_adjusted: 'companyActivity',
  task_created: 'tasksAssignedOrCompleted',
  task_completed: 'tasksAssignedOrCompleted',
  deadline_assigned: 'tasksAssignedOrCompleted',
  deadline_reminder: 'tasksAssignedOrCompleted',
  deadline_due: 'tasksAssignedOrCompleted',
  toolbox_talk_issued: 'toolboxTalkIssued',
  hs_toolbox_reminder: 'toolboxTalkIssued',
  timesheet_pending_manager_signoff: 'timesheetSignOff',
  timesheet_signed_by_manager: 'timesheetSignOff',
  // 1.54.0 (§8, §13, owner decision 16 Nov): written by the server when a booking on the person's signed sheet changes.
  timesheet_bookings_changed: 'timesheetSignOff',
  // 1.55.0 (§8, §13, owner decision 16 Nov): a revision of the person's exported timesheet to sign.
  timesheet_revision_to_sign: 'timesheetSignOff',
  // 1.78.0 (§8, §13, owner decision 23 Nov): reminder to line managers before payday (written by a Cloud Function).
  timesheet_signoff_reminder: 'timesheetSignOff',
  qualification_expiry: 'qualificationExpiry',
  line_manager_peer_update: 'lineManagerPeerUpdates',
  [TIMESHEET_SUBMISSION_NOTICE_TYPE]: 'timesheetSubmissionReminder',
  // Web writes `variation` / `variation_renumbered`; iOS writes the three `variation_*` kinds below.
  variation: 'variations',
  variation_renumbered: 'variations',
  variation_added: 'variations',
  variation_from_tracker: 'variations',
  variation_numbers_updated: 'variations',
  // 1.29.0: PAYE overtime (§25).
  overtime_request_submitted: 'overtime',
  overtime_request_reviewed: 'overtime',
  booking_hours_changed_by_owner: 'overtime',
}

export type NotificationWorkCatalogue = 'projects' | 'smallWorks'

export type NotificationDestinationKind =
  | 'dailyOverviewDay'
  | 'projectScheduling'
  | 'smallWorksScheduling'
  | 'mySchedule'
  | 'annualLeave'
  | 'annualLeavePending'
  | 'projectDetail'
  | 'projectsList'
  | 'smallWorksDetail'
  | 'smallWorksList'
  | 'warnings'
  | 'materialOrders'
  | 'clients'
  | 'manageUsers'
  | 'userEdit'
  | 'tasks'
  | 'healthSafety'
  | 'variationDetail'
  | 'variations'
  | 'timesheetMine'
  | 'timesheetTeamAwaiting'
  | 'timesheetTeamSigned'
  | 'qualifications'
  | 'notifications'
  | 'home'
  | 'overtimeMine'
  | 'overtimeUser'
  /** 1.40.0: one person's annual leave page (Annual leave → Team → that person); `userId` is the person. */
  | 'annualLeavePerson'
  /** 1.79.0: one job's Materials (`relatedId` the job id; `catalogue` the job's collection when the row names it). */
  | 'jobMaterials'

export type NotificationDestination = {
  kind: NotificationDestinationKind
  relatedId?: string
  dayKey?: string
  userId?: string
  /**
   * 1.79.0: the job's collection (`projects` | `smallWorks`) for a destination that opens a job section (Health &
   * safety, Materials, Variations), when the row names it. Missing: the app looks the job up in the jobs it has loaded.
   */
  catalogue?: NotificationWorkCatalogue
}

export type NotificationDestinationInput = {
  type: string
  relatedId?: string | null
  dayKey?: string | null
  catalogue?: NotificationWorkCatalogue | string | null
  role: AccountKind
  deepLinkUserId?: string | null
}

function trimmed(value: string | null | undefined): string {
  return String(value ?? '').trim()
}

function asDayKey(value: string | null | undefined): string | undefined {
  const key = trimmed(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : undefined
}

function asCatalogue(value: string | null | undefined): NotificationWorkCatalogue | undefined {
  if (value === 'projects' || value === 'smallWorks') return value
  return undefined
}

function flagOn(raw: unknown): boolean {
  return raw !== false
}

/**
 * Read `users/{uid}.notificationPreferences`. Missing keys default on.
 * `bookingConflicts` fills `bookingClashes` when the new key is absent.
 */
export function parseUserNotificationPreferences(
  raw: Record<string, unknown> | undefined | null
): UserNotificationPreferences {
  const source = raw && typeof raw === 'object' ? raw : {}
  const prefs = { ...DEFAULT_USER_NOTIFICATION_PREFERENCES }
  for (const [legacy, current] of Object.entries(LEGACY_NOTIFICATION_PREFERENCE_ALIASES)) {
    if (!(current in source) && legacy in source) {
      prefs[current] = flagOn(source[legacy])
    }
  }
  for (const key of NOTIFICATION_PREFERENCE_KEYS) {
    if (key in source) prefs[key] = flagOn(source[key])
  }
  return prefs
}

/**
 * Nested map values only. Do not `set` this object over the Firestore map —
 * that would drop legacy keys and any field this list does not name.
 */
export function userNotificationPreferencesToFirestore(
  prefs: UserNotificationPreferences
): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const key of NOTIFICATION_PREFERENCE_KEYS) {
    out[key] = prefs[key] !== false
  }
  return out
}

/**
 * Dotted updates for `updateDoc`. Only the keys in `prefs` are written.
 * A full replace of `notificationPreferences` is never returned.
 */
export function userNotificationPreferenceFieldPatch(
  prefs: Partial<UserNotificationPreferences>
): Record<string, boolean> {
  const patch: Record<string, boolean> = {}
  for (const key of NOTIFICATION_PREFERENCE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(prefs, key)) {
      patch[`notificationPreferences.${key}`] = prefs[key] !== false
    }
  }
  return patch
}

export function notificationPreferenceKeyForType(type: string): NotificationPreferenceKey | null {
  return TYPE_TO_PREFERENCE[trimmed(type)] ?? null
}

/**
 * Who may see a My notifications toggle. Fan-out stays
 * `receivesJobNotification` — hiding a toggle does not add recipients.
 */
export type NotificationPreferenceAudience = {
  role: StaffAccountRole
  catalogue: WorkCatalogueToggles
  canManagePeople?: boolean
  canManageClients?: boolean
  canManageMaterials?: boolean
}

export type NotificationPreferenceCopy = {
  label: string
  description: string
}

const PREFERENCE_LABELS: Record<NotificationPreferenceKey, string> = {
  materialOrderCutOff: 'Material order cut-off',
  annualLeaveRequested: 'Annual leave requested',
  annualLeaveDecision: 'Annual leave approved or declined',
  projectCreated: 'New project created',
  smallWorksCreated: 'New small works',
  bookingClashes: 'Booking clashes',
  materialOrderPlaced: 'New material order',
  bookedOntoJob: "You've been booked",
  operativeCreated: 'New operative created',
  managerCreated: 'New manager created',
  clientCreated: 'New client created',
  warningDismissed: 'Warning dismissed',
  tasksAssignedOrCompleted: 'Tasks assigned or completed',
  toolboxTalkIssued: 'Toolbox talk issued',
  timesheetSignOff: 'Timesheet sign-off',
  qualificationExpiry: 'Qualification expiry',
  lineManagerPeerUpdates: 'Line manager peer updates',
  timesheetSubmissionReminder: 'Timesheet submission reminder',
  variations: 'Variations',
  companyActivity: 'Company activity',
  overtime: 'Overtime',
  bookingCancelled: 'Booking cancelled',
}

/**
 * User-level copy. Operatives do not see manager/admin rows, so they never
 * get “someone you manage” text. Annual leave decision is always the
 * person’s own request.
 */
export function notificationPreferenceCopy(
  key: NotificationPreferenceKey,
  audience?: NotificationPreferenceAudience | null
): NotificationPreferenceCopy {
  const descriptions: Record<NotificationPreferenceKey, string> = {
    materialOrderCutOff: 'Daily reminder at the time set in organisation settings.',
    annualLeaveRequested: 'When someone you manage requests annual leave.',
    annualLeaveDecision: 'When your annual leave is approved or declined.',
    projectCreated: 'When a project is added.',
    smallWorksCreated: 'When new small works is added.',
    bookingClashes: 'When two bookings overlap.',
    materialOrderPlaced: 'When a material order is placed.',
    bookedOntoJob: 'When you are booked onto a job.',
    operativeCreated: 'When a new operative is added.',
    managerCreated: 'When a new manager is added.',
    clientCreated: 'When a new client is added.',
    warningDismissed: 'When someone dismisses a warning.',
    tasksAssignedOrCompleted: 'When a task is assigned to you or marked complete.',
    toolboxTalkIssued: 'When a toolbox talk is issued to you.',
    timesheetSignOff: 'When a timesheet needs your sign-off or has been signed.',
    qualificationExpiry: 'Reminders before qualifications expire.',
    lineManagerPeerUpdates: 'When another line manager actions a shared request.',
    timesheetSubmissionReminder: 'Reminder to submit before the payment-run deadline.',
    variations: 'When a variation is added to a job you manage, or variation numbers are updated.',
    companyActivity: 'People, clients, jobs added, warnings removed and annual leave adjusted.',
    overtime: 'Overtime requests and updates, and hours changed on bookings you manage.',
    bookingCancelled: 'When a booking you made, or one on a job you manage, is cancelled.',
  }
  return { label: PREFERENCE_LABELS[key], description: descriptions[key] }
}

export function notificationPreferenceIsVisible(
  key: NotificationPreferenceKey,
  audience: NotificationPreferenceAudience
): boolean {
  const role = audience.role
  const staff = isStaffAccount(role)
  switch (key) {
    case 'annualLeaveRequested':
    case 'bookingClashes':
    case 'lineManagerPeerUpdates':
    case 'bookingCancelled':
      return staff
    case 'materialOrderPlaced':
      return staff && audience.canManageMaterials !== false
    case 'timesheetSignOff':
      return canReviewUserTimesheets(role)
    case 'variations':
      return canSeeVariations(role)
    case 'companyActivity':
      return Boolean(role.isAdmin || role.isSuperAdmin)
    // Retired in 1.4.0: their six types are `companyActivity` now. Kept in the map so a saved value still parses.
    case 'projectCreated':
    case 'smallWorksCreated':
    case 'operativeCreated':
    case 'managerCreated':
    case 'clientCreated':
    case 'warningDismissed':
      return false
    default:
      return true
  }
}

export function visibleNotificationPreferenceKeys(
  audience: NotificationPreferenceAudience
): NotificationPreferenceKey[] {
  return NOTIFICATION_PREFERENCE_KEYS.filter((key) => notificationPreferenceIsVisible(key, audience))
}

/**
 * Whether this account should get the device push for a notice of `type`.
 * A toggle switched off stops the push only — the inbox row and the unread count still show it
 * (`notificationShowsInInbox`). Types with no toggle (ideas, anything unmapped) stay allowed.
 * Variation types follow `variations`. A toggle that is on does not add the user to a fan-out
 * they are not already on.
 */
export function notificationPreferenceAllowsDelivery(
  prefs: UserNotificationPreferences,
  type: string
): boolean {
  if (String(type || '').trim() === PUSH_TEST_NOTICE_TYPE) return true
  const key = notificationPreferenceKeyForType(type)
  if (!key) return true
  return prefs[key] !== false
}

/** Settings "send a test notification": one row to the signed-in user, pushed to their own devices. */
export const PUSH_TEST_NOTICE_TYPE = 'push_test'
/** Android P270 (§13): the title and message of the "send a test notification" row, the same on every app. */
export const PUSH_TEST_NOTICE_TITLE = 'Test notification'
export const PUSH_TEST_NOTICE_MESSAGE = 'If you can read this on your phone, notifications are working.'

/**
 * Types whose push reaches the actor (the person who wrote the row). Only `push_test`: every other type is
 * never pushed to its actor (the push function's actor guard).
 */
export function notificationPushesToActor(type: string): boolean {
  return String(type || '').trim() === PUSH_TEST_NOTICE_TYPE
}

/** My notifications toggles never hide an inbox row; they only stop the device push. */
export const NOTIFICATION_TOGGLE_HIDES_INBOX_ROW = false

/** Every notice addressed to the signed-in user is listed in the inbox, whatever their toggles say. */
export function notificationShowsInInbox(
  _prefs: UserNotificationPreferences | null | undefined,
  _type: string
): boolean {
  return true
}

/** Device push for this notice: the type sends a push and the user's toggle for it is on. */
export function devicePushAllowed(prefs: UserNotificationPreferences, type: string): boolean {
  return notificationDeliversDevicePush(type) && notificationPreferenceAllowsDelivery(prefs, type)
}

/**
 * Inbox types that send one FCM / APNs alert when the row is first created.
 * On-device clocks stay local and must not get a second server push:
 * `material_order_cut_off`, `qualification_expiry`, `deadline_reminder`,
 * `deadline_due`.
 */
export const DEVICE_PUSH_NOTIFICATION_TYPES = [
  'booking_created',
  'booking_cancelled',
  'booked_onto_job',
  'booking_clash',
  'task_created',
  'task_completed',
  'deadline_assigned',
  'holiday_request_submitted',
  'holiday_request_approved',
  'holiday_request_declined',
  'holiday_cancelled_by_manager',
  'holiday_booked_for_you',
  'timesheet_pending_manager_signoff',
  'timesheet_signed_by_manager',
  // 1.54.0: "Your signed timesheet has changed" (written by the timesheetBookingsChangedNotice Cloud Function).
  'timesheet_bookings_changed',
  // 1.55.0: "Your timesheet has a revision to sign".
  'timesheet_revision_to_sign',
  // 1.78.0: "Timesheets waiting for your sign-off" before payday (timesheetSignOffReminders Cloud Function).
  'timesheet_signoff_reminder',
  'toolbox_talk_issued',
  'hs_toolbox_reminder',
  'material_order_placed',
  'material_order_created',
  'variation',
  'variation_renumbered',
  'variation_added',
  'variation_from_tracker',
  'variation_numbers_updated',
  'warning_removed',
  'operative_deleted',
  'job_manager_removed',
  'annual_leave_adjusted',
  'operative_created',
  'manager_created',
  'client_created',
  'project_created',
  'small_works_created',
  TIMESHEET_SUBMISSION_NOTICE_TYPE,
  'push_test',
  // 1.29.0 (§25): booking_hours_changed_by_owner is inbox only.
  'overtime_request_submitted',
  'overtime_request_reviewed',
] as const

export type DevicePushNotificationType = (typeof DEVICE_PUSH_NOTIFICATION_TYPES)[number]

const DEVICE_PUSH_TYPE_SET = new Set<string>(DEVICE_PUSH_NOTIFICATION_TYPES)

/**
 * 1.79.0 (owner decision 24 Nov): the iPhone app-icon number is the unread inbox count, always. Opening the app never
 * clears it; it goes down only when rows are read (`unreadNotificationBadgeCount`). Before 1.79.0 opening the app set
 * it to 0 and a force-close brought the count back.
 */
export const NOTIFICATION_ICON_BADGE_CLEARS_ON_FOREGROUND = false

export function devicePushNotificationTypes(): readonly string[] {
  return DEVICE_PUSH_NOTIFICATION_TYPES
}

export function notificationDeliversDevicePush(type: string): boolean {
  return DEVICE_PUSH_TYPE_SET.has(trimmed(type))
}

export type UnreadNotificationBadgeRow = {
  userId?: string | null
  type?: string | null
  isRead?: boolean | null
  createdAt?: Date | { getTime?: () => number } | { seconds?: number; nanoseconds?: number } | number | string | null
}

/** One id, or every id of the person (`personIdSet`). */
export type InboxOwnerIds = string | ReadonlyArray<string> | null | undefined

function ownerKeys(userId: InboxOwnerIds): Set<string> {
  const list = Array.isArray(userId) ? userId : [userId as string | null | undefined]
  return new Set(list.map((id) => trimmed(id).toLowerCase()).filter(Boolean))
}

/** The instant a check runs at: ms, a Date, an ISO string; missing → the current time. */
export type InboxNow = number | Date | string | null | undefined

function nowMs(now: InboxNow): number {
  if (typeof now === 'number' && Number.isFinite(now)) return now
  if (now instanceof Date && !Number.isNaN(now.getTime())) return now.getTime()
  if (typeof now === 'string') {
    const ms = Date.parse(now)
    if (!Number.isNaN(ms)) return ms
  }
  return Date.now()
}

/**
 * Types written ahead of time with the instant they become due as `createdAt` (1.10.0): only these are hidden until
 * their `createdAt` (1.16.0). Every other row is written with the server time (`notificationCreatedAtIsServerTime`).
 */
export const SCHEDULED_NOTIFICATION_TYPES = ['deadline_reminder', 'deadline_due', 'timesheet_submission_reminder'] as const

/** How far a due-now row's `createdAt` may be ahead of the reader's clock and still be listed (clock skew). */
export const INBOX_CREATED_AT_SKEW_MS = 5 * 60 * 1000

/** True for a type written ahead of time (`SCHEDULED_NOTIFICATION_TYPES`). */
export function isScheduledNotificationType(type: unknown): boolean {
  return (SCHEDULED_NOTIFICATION_TYPES as readonly string[]).includes(typeof type === "string" ? type.trim() : "")
}

/**
 * True when a new row's `createdAt` is the server time (1.16.0): every type except a scheduled one written with its
 * own due instant. Apps pass their SDK server timestamp (`serverTimestamp()` / `FieldValue.serverTimestamp()`) to
 * `notificationCreateFields` as `serverTimestamp`; the client clock is never written for a due-now row.
 */
export function notificationCreatedAtIsServerTime(type: unknown, scheduledAt?: unknown): boolean {
  return !(isScheduledNotificationType(type) && scheduledAt != null)
}

/**
 * The notification centre lists a row for this signed-in user only when the stored `userId` is one of their ids
 * (`userId` may be one id or every id of the person, compared without case). A row with no owner (a legacy
 * broadcast) is not an inbox row and is never listed or counted; a row addressed to someone else is never listed.
 * A scheduled row (`SCHEDULED_NOTIFICATION_TYPES`: `deadline_reminder`, `deadline_due`,
 * `timesheet_submission_reminder`) whose `createdAt` is after `now` is not listed until that instant (1.10.0). Any
 * other row is hidden only while its `createdAt` is more than `INBOX_CREATED_AT_SKEW_MS` (5 minutes) after `now`
 * (1.16.0: a writer's clock ahead of the reader's no longer hides a due-now row). A row with no `createdAt` yet (a
 * pending server timestamp) is listed. Who was written onto the row is the recipient rule at create time
 * (`notificationRecipients.ts`).
 */
export function inboxNotificationVisibleToUser(
  row: (Pick<UnreadNotificationBadgeRow, 'userId' | 'createdAt'> & { type?: string | null }) | null | undefined,
  userId: InboxOwnerIds,
  now?: InboxNow
): boolean {
  const ids = ownerKeys(userId)
  if (ids.size === 0 || !row || typeof row !== 'object') return false
  const owner = trimmed(row.userId).toLowerCase()
  if (owner === '' || !ids.has(owner)) return false
  const created = createdAtInstantMs(row.createdAt)
  if (created == null) return true
  const at = nowMs(now)
  return isScheduledNotificationType(row.type) ? created <= at : created <= at + INBOX_CREATED_AT_SKEW_MS
}

function createdAtInstantMs(value: unknown): number | null {
  return calendarInstantMs(readCreatedAtInstantMs(value))
}

function readCreatedAtInstantMs(value: unknown): number | null {
  if (value == null) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const ms = Date.parse(value)
    return Number.isNaN(ms) ? null : ms
  }
  if (typeof value === 'object') {
    const row = value as Record<string, unknown>
    if (typeof row.toMillis === 'function') {
      const ms = (row.toMillis as () => number)()
      return Number.isFinite(ms) ? ms : null
    }
    if (typeof row.getTime === 'function') {
      const ms = (row.getTime as () => number)()
      return Number.isFinite(ms) ? ms : null
    }
    const seconds = Number(row.seconds ?? row._seconds)
    if (Number.isFinite(seconds)) {
      const nanos = Number(row.nanoseconds ?? row._nanoseconds ?? 0)
      return seconds * 1000 + Math.floor((Number.isFinite(nanos) ? nanos : 0) / 1e6)
    }
  }
  return null
}

/**
 * The notification inbox's download (rulebook §1 "Bounded downloads"): the newest `NOTIFICATION_INBOX_LIMIT` rows stored
 * for the signed-in uid. The security rules allow `userId ==` that uid only, never the person's other ids; which of the
 * rows are listed and counted stays `inboxNotificationVisibleToUser` / `unreadNotificationBadgeCount`. While the
 * (userId, createdAt) index is missing an app may listen to the same rows unordered and without the limit. No uid: no
 * query.
 */
export type NotificationInboxQuery = {
  collection: 'notifications'
  kind: 'own'
  field: 'userId'
  op: '=='
  values: [string]
  orderBy: 'createdAt'
  direction: 'desc'
  limit: number
}

export const NOTIFICATION_INBOX_LIMIT = 150

export function notificationInboxQueryPlan(uid: string | null | undefined): { queries: NotificationInboxQuery[] } {
  const value = trimmed(uid)
  if (!value) return { queries: [] }
  return {
    queries: [
      { collection: 'notifications', kind: 'own', field: 'userId', op: '==', values: [value], orderBy: 'createdAt', direction: 'desc', limit: NOTIFICATION_INBOX_LIMIT },
    ],
  }
}

/** Newest createdAt first. Both apps sort the centre this way. */
export function compareInboxNotificationsByCreatedAt(
  left: Pick<UnreadNotificationBadgeRow, 'createdAt'> | null | undefined,
  right: Pick<UnreadNotificationBadgeRow, 'createdAt'> | null | undefined
): number {
  return inboxCreatedAtMs(right) - inboxCreatedAtMs(left)
}

function inboxCreatedAtMs(row: Pick<UnreadNotificationBadgeRow, 'createdAt'> | null | undefined): number {
  return createdAtInstantMs(row?.createdAt) ?? 0
}

/**
 * Unread rows the notification centre lists for `userId` (one id, or every id of the person): rows addressed to
 * them only (`inboxNotificationVisibleToUser`, so not before their `createdAt`); ownerless rows never count. Explicit
 * `isRead: true` is read; missing or false is unread. The push Cloud Function's app-icon badge uses the same rule.
 */
export function unreadNotificationBadgeCount(
  notifications: ReadonlyArray<UnreadNotificationBadgeRow> | null | undefined,
  userId: InboxOwnerIds,
  now?: InboxNow
): number {
  if (ownerKeys(userId).size === 0) return 0
  const rows = Array.isArray(notifications) ? notifications : []
  let count = 0
  for (const row of rows) {
    if (!inboxNotificationVisibleToUser(row, userId, now)) continue
    if (row.isRead === true) continue
    count += 1
  }
  return count
}

function bookingDestination(
  role: AccountKind,
  relatedId: string | undefined,
  dayKey: string | undefined,
  catalogue: NotificationWorkCatalogue | undefined
): NotificationDestination {
  if (role === 'operative') return { kind: 'mySchedule', dayKey }
  if (role === 'manager' && relatedId) {
    if (catalogue === 'smallWorks') return { kind: 'smallWorksScheduling', relatedId, dayKey }
    if (catalogue === 'projects') return { kind: 'projectScheduling', relatedId, dayKey }
  }
  return { kind: 'dailyOverviewDay', dayKey }
}

/**
 * Shared inbox destination. Each app maps `kind` to its own route.
 * Booking: admin → Daily Overview on that day; manager → that job’s scheduling
 * page when the record names a catalogue; operative → My Schedule.
 * Missing record id falls back to the section hub or Daily Overview.
 * Unknown type → the notifications list.
 */
export function notificationDestination(input: NotificationDestinationInput): NotificationDestination {
  const type = trimmed(input.type)
  const relatedId = trimmed(input.relatedId) || undefined
  const dayKey = asDayKey(input.dayKey) || asDayKey(relatedId)
  const catalogue = asCatalogue(input.catalogue)
  const role: AccountKind =
    input.role === 'admin' || input.role === 'operative' || input.role === 'manager' ? input.role : 'manager'
  const userId = trimmed(input.deepLinkUserId) || undefined
  const withCatalogue: { catalogue?: NotificationWorkCatalogue } = catalogue ? { catalogue } : {}

  switch (type) {
    case 'booking_created':
    case 'booking_cancelled':
    case 'booked_onto_job':
      return bookingDestination(role, relatedId, dayKey, catalogue)
    case 'booking_clash':
      if (role === 'admin') return { kind: 'dailyOverviewDay', dayKey }
      if (role === 'manager' && relatedId && catalogue === 'smallWorks') {
        return { kind: 'smallWorksScheduling', relatedId, dayKey }
      }
      if (role === 'manager' && relatedId && catalogue === 'projects') {
        return { kind: 'projectScheduling', relatedId, dayKey }
      }
      return { kind: 'warnings', dayKey }
    case 'holiday_request_submitted':
      return { kind: 'annualLeavePending', relatedId }
    case 'holiday_request_approved':
    case 'holiday_request_declined':
    case 'holiday_cancelled_by_manager':
    case 'holiday_booked_for_you':
      return { kind: 'annualLeave', relatedId }
    case 'project_created':
      return relatedId ? { kind: 'projectDetail', relatedId } : { kind: 'projectsList' }
    case 'small_works_created':
      return relatedId ? { kind: 'smallWorksDetail', relatedId } : { kind: 'smallWorksList' }
    case 'material_order_cut_off':
      return { kind: 'warnings' }
    // 1.79.0 (owner decision 24 Nov): relatedId is the job id (`notificationRelatedId`: job) — open that job's
    // Materials. With no job id, Wholesalers (`materialOrders`) as before.
    case 'material_order_placed':
    case 'material_order_created':
      return relatedId ? { kind: 'jobMaterials', relatedId, ...withCatalogue } : { kind: 'materialOrders' }
    case 'operative_created':
    case 'manager_created':
    case 'job_manager_removed':
      return relatedId ? { kind: 'userEdit', relatedId } : { kind: 'manageUsers' }
    case 'operative_deleted':
      return { kind: 'manageUsers' }
    // 1.40.0: relatedId is the person whose leave was adjusted; admins open that person's annual leave page.
    case 'annual_leave_adjusted':
      return relatedId ? { kind: 'annualLeavePerson', relatedId, userId: relatedId } : { kind: 'annualLeave' }
    case 'client_created':
      return { kind: 'clients', relatedId }
    case 'warning_removed':
    case 'qualification_expiry':
      return { kind: 'warnings', relatedId, dayKey }
    case 'task_created':
    case 'task_completed':
    case 'deadline_assigned':
    case 'deadline_reminder':
    case 'deadline_due':
      return { kind: 'tasks', relatedId }
    case 'toolbox_talk_issued':
    case 'hs_toolbox_reminder':
      // 1.79.0 (owner decision 24 Nov): relatedId is the job id (`notificationRelatedId`: job) and `catalogue` its
      // collection — open that job's Health & safety. A row written 1.10.0–1.78.0 carries the talk's issue id; the app
      // opens the job when the id names a job it has loaded, else the job list.
      return { kind: 'healthSafety', relatedId, ...withCatalogue }
    // Variations (1.10.0). relatedId follows `notificationRelatedId`: the variation id for a new or added variation,
    // the job id when a job's variations were renumbered. Operatives never see variations (`canSeeVariations`).
    case 'variation':
    case 'variation_added':
    case 'variation_from_tracker':
      // 1.79.0: the variation itself (both apps read its job from the variation they load).
      if (role === 'operative') return { kind: 'notifications' }
      return relatedId ? { kind: 'variationDetail', relatedId, ...withCatalogue } : { kind: 'variations', ...withCatalogue }
    case 'variation_renumbered':
    case 'variation_numbers_updated':
      if (role === 'operative') return { kind: 'notifications' }
      return { kind: 'variations', relatedId, ...withCatalogue }
    case 'timesheet_pending_manager_signoff':
      return { kind: 'timesheetTeamAwaiting', userId, dayKey }
    case 'timesheet_signed_by_manager':
      return { kind: 'timesheetMine', userId, dayKey }
    // 1.54.0: the person's own changed sheet — My Timesheets on that pay run (dayKey = its first day).
    case 'timesheet_bookings_changed':
      return { kind: 'timesheetMine', userId, dayKey }
    // 1.55.0: a revision to sign — My Timesheets on that pay run, which opens its latest version (the revision).
    case 'timesheet_revision_to_sign':
      return { kind: 'timesheetMine', userId, dayKey }
    // 1.78.0: User Timesheets → Awaiting sign-off on that pay run (dayKey = its first day; no one person).
    case 'timesheet_signoff_reminder':
      return { kind: 'timesheetTeamAwaiting', dayKey }
    // 1.182.0 (P830): about leave when it carries the holiday booking's id (`NOTIFICATION_RELATED_ID`), about a signed
    // timesheet when it carries none. An iPhone row names no person and no day: the Signed off list.
    case 'line_manager_peer_update':
      return relatedId ? { kind: 'annualLeave' } : { kind: 'timesheetTeamSigned', userId, dayKey }
    case TIMESHEET_SUBMISSION_NOTICE_TYPE:
      return { kind: 'timesheetMine', dayKey }
    // 1.29.0 (§25): a request opens Users' → that person → Overtime (deepLinkUserId = the requester); the update opens
    // the person's own Overtime page; hours changed by the person open the booking day. 1.33.0: relatedId is the request
    // id (or the booking id of a reopened line) and dayKey the request's first day (or the booking's day); the screen
    // opens that payrun with `overtimeNotificationRange`.
    case 'overtime_request_submitted':
      return userId ? { kind: 'overtimeUser', userId, relatedId, ...(dayKey ? { dayKey } : {}) } : { kind: 'notifications' }
    case 'overtime_request_reviewed':
      return { kind: 'overtimeMine', relatedId, ...(dayKey ? { dayKey } : {}) }
    case 'booking_hours_changed_by_owner':
      return dayKey ? { kind: 'dailyOverviewDay', dayKey, relatedId } : { kind: 'notifications' }
    default:
      return { kind: 'notifications' }
  }
}
