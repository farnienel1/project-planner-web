/**
 * Who receives each inbox notification (rulebook §13). One rule per notification type, the same on every
 * platform, and never the person who caused it (the actor) under any of their ids.
 *
 * Every function is pure over a roster of `PersonRosterRow` rows (`id`, `email`, `isActive`, `role`,
 * `formerUserIds`, `sameEmailUserIds`, line-manager fields). Each returns the `userId`s to write one row for,
 * in a stable order, de-duplicated without case, without inactive roster members and without the actor.
 * An app writes one row per id with `actorUserId` set to the signed-in user; the push Cloud Function never
 * pushes a row addressed to its actor.
 *
 * `NOTIFICATION_CATALOG` lists every type written today with its trigger, recipient rule, push and writers.
 * Job-level notices (`material_order_placed`, variations) keep `materialOrderRecipients` /
 * `receivesJobNotification` and then run through `excludeActor`; neither has an "all admins" fallback.
 */

import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import {
  canSelfBookAnnualLeave,
  isAdminOutsideOperativeMode,
  leaveApproverIds,
  lineManagerIds,
  timesheetSelfSigned,
  type LeaveApproverMember,
} from './leaveRequests'
import { PUSH_TEST_NOTICE_TYPE, notificationDeliversDevicePush } from './notificationPreferences'
import { idKey, idText, personIdSet, rosterMemberActive, type PersonIdsInput, type PersonRosterRow } from './personIds'
import type { StaffAccountRole } from './staffAccess'
import { isGhostUser } from './userRosterSegment'

export { personIdSet, personEmailSet } from './personIds'
export type { PersonIdsInput, PersonRosterRow } from './personIds'

/** A roster row for the recipient rules: `PersonRosterRow` with the resolved staff role. */
export type NotificationRosterMember = Omit<PersonRosterRow, 'role'> & {
  role: StaffAccountRole
  /** True once the account has signed up (`users/{uid}.passwordSet`); preferred as the person's account (1.16.0). */
  passwordSet?: boolean | null
  annualLeaveSelfBook?: boolean | null
  /** 1.28.0: admins only (`timesheetSelfSigned`). */
  timesheetSelfSign?: boolean | null
  employmentType?: string | null
  /** 1.34.0: a ghost operative has no app login and never receives a notice (`isGhostUser`). */
  ghost?: boolean | null
  permissions?: {
    annualLeaveSelfBook?: boolean | null
    timesheetSelfSign?: boolean | null
    operativeMode?: boolean | null
  } | null
}

/** The person a notice is about, or the actor: a roster row, a partial row, or a bare id. */
export type NotificationPerson = (Partial<NotificationRosterMember> & PersonIdsInput) | string | null | undefined

type Roster = ReadonlyArray<NotificationRosterMember> | null | undefined

function rosterOf(roster: Roster): NotificationRosterMember[] {
  return (roster || []).filter((member) => member && typeof member === 'object' && idText(member.id))
}

/** The person as given, filled in from their roster row (same id, without case) for any field not given. */
function resolvePerson(person: NotificationPerson, members: NotificationRosterMember[]): Partial<NotificationRosterMember> | null {
  const given: Partial<NotificationRosterMember> | null =
    typeof person === 'string' ? { id: person } : person && typeof person === 'object' ? (person as Partial<NotificationRosterMember>) : null
  if (!given || !idText(given.id)) return given
  const row = members.find((member) => idKey(member.id) === idKey(given.id))
  if (!row) return given
  const merged: Record<string, unknown> = { ...row }
  for (const [key, value] of Object.entries(given)) {
    if (value !== undefined) merged[key] = value
  }
  return merged as Partial<NotificationRosterMember>
}

/** An operatives catalogue row: a booked id that is not an account, linked to the account by email (or `userId`). */
export type NotificationCatalogueRow = {
  id: string
  email?: string | null
  userId?: string | null
  linkedUserId?: string | null
}

type Catalogue = ReadonlyArray<NotificationCatalogueRow> | null | undefined

/**
 * The signed-in account a notice for `id` is written to (1.16.0, §13): `id` may be the account id, an invite
 * placeholder or former id (`formerUserIds`), another users document on the same email (`sameEmailUserIds`), an
 * operatives catalogue row id (linked by its `userId` / `linkedUserId` or its email), in any letter case. Every
 * roster row that is the same person (`personIdSet`) is a candidate; inactive rows are not. The account is the
 * candidate that has signed up (`passwordSet` true; unknown ranks below true, false last), then one no other row
 * lists as a former id, then the first in roster order — the same answer whichever of the person's ids is given.
 * Returns that row's id in stored case, or null (unknown id, nobody active, no roster).
 */
export function notificationRecipientAccountId(
  id: unknown,
  roster: Roster,
  catalogue?: Catalogue
): string | null {
  const key = idKey(id)
  if (!key) return null
  const members = rosterOf(roster)
  if (members.length === 0) return null
  const seeds: PersonIdsInput[] = []
  const direct = members.find((member) => idKey(member.id) === key)
  if (direct) seeds.push(direct)
  else {
    const aliased = members.find((member) =>
      [...(member.formerUserIds ?? []), ...(member.sameEmailUserIds ?? []), ...(member.formerIds ?? []), ...(member.aliasIds ?? [])].some(
        (alias) => idKey(alias) === key
      )
    )
    if (aliased) seeds.push(aliased)
    else {
      const row = (catalogue || []).find((entry) => entry && idKey(entry.id) === key)
      if (!row) return null
      const linked = idText(row.userId) || idText(row.linkedUserId)
      if (linked) seeds.push({ id: linked })
      if (idText(row.email)) seeds.push({ id: idText(row.id), email: idText(row.email) })
    }
  }
  const same = new Set<string>()
  for (const seed of seeds) for (const alias of personIdSet(seed, members)) same.add(idKey(alias))
  const formerOfOther = new Set<string>()
  for (const member of members) {
    for (const alias of [...(member.formerUserIds ?? []), ...(member.formerIds ?? [])]) {
      if (idKey(alias) !== idKey(member.id)) formerOfOther.add(idKey(alias))
    }
  }
  let best: { id: string; score: number } | null = null
  for (const member of members) {
    const memberKey = idKey(member.id)
    // 1.34.0: a ghost operative has no inbox or device; it is never a recipient.
    if (!same.has(memberKey) || !rosterMemberActive(member) || isGhostUser(member)) continue
    const signedUp = member.passwordSet === true ? 2 : member.passwordSet === false ? 0 : 1
    const score = signedUp * 2 + (formerOfOther.has(memberKey) ? 0 : 1)
    if (!best || score > best.score) best = { id: idText(member.id), score }
  }
  return best ? best.id : null
}

/**
 * `ids` without any id of `actor` (`personIdSet`: id, `formerUserIds`, `sameEmailUserIds`, same-email roster rows),
 * without roster members marked inactive, de-duplicated without case. Order kept. 1.16.0: given a roster, every id
 * is first resolved to the person's account (`notificationRecipientAccountId`, with `catalogue` for operatives rows)
 * and an id the roster cannot resolve is dropped, so the result is one signed-in account id per person — never a
 * placeholder, former id, catalogue id or a second document of the same person. With no roster the ids are kept as
 * given (only the de-dupe). No actor → no actor filter.
 */
export function excludeActor(
  ids: ReadonlyArray<string> | null | undefined,
  actor: NotificationPerson,
  roster?: Roster,
  catalogue?: Catalogue
): string[] {
  const members = rosterOf(roster)
  const actorPerson = resolvePerson(actor, members)
  const actorIds = new Set(personIdSet(actorPerson as PersonIdsInput, members).map(idKey))
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of ids || []) {
    const given = idText(raw)
    if (!given) continue
    const id = members.length > 0 ? notificationRecipientAccountId(given, members, catalogue) : given
    if (!id) continue
    const key = idKey(id)
    if (seen.has(key) || actorIds.has(key) || actorIds.has(idKey(given))) continue
    seen.add(key)
    out.push(id)
  }
  return out
}

function personId(person: NotificationPerson): string {
  return typeof person === 'string' ? idText(person) : idText(person?.id)
}

/**
 * `timesheet_pending_manager_signoff`, when the owner signs their timesheet: the subject's active line managers
 * (`lineManagerIds(subject, roster)`); with none, every active admin and super admin outside operative mode
 * (`leaveApproverIds`). Never the subject. Empty when the sheet is self-signed (`timesheetSelfSigned`).
 */
export function timesheetSubmittedRecipients(subject: NotificationPerson, roster: Roster): string[] {
  const members = rosterOf(roster)
  const person = resolvePerson(subject, members)
  if (!person || !idText(person.id)) return []
  if (timesheetSelfSigned(person, members)) return []
  return excludeActor(leaveApproverIds(person, members as LeaveApproverMember[]), person, members)
}

/** `timesheet_signed_by_manager`, when a line manager or admin signs: the subject, unless they are the signer. */
export function timesheetSignedRecipients(subject: NotificationPerson, signer: NotificationPerson, roster: Roster): string[] {
  const id = personId(subject)
  return id ? excludeActor([id], signer, roster) : []
}

/**
 * `line_manager_peer_update` (inbox only, no push), when one line manager acts on a report's timesheet or leave:
 * the subject's other active line managers. Never the actor or the subject. No admin fallback.
 */
export function lineManagerPeerRecipients(subject: NotificationPerson, actor: NotificationPerson, roster: Roster): string[] {
  const members = rosterOf(roster)
  const person = resolvePerson(subject, members)
  if (!person || !idText(person.id)) return []
  return excludeActor(excludeActor(lineManagerIds(person, members), actor, members), person, members)
}

/**
 * `holiday_request_submitted`, when someone asks for leave or asks to cancel approved leave: `leaveApproverIds`
 * without the requester under any of their ids. Empty when the leave saves approved (`canSelfBookAnnualLeave`).
 */
export function holidayRequestRecipients(requester: NotificationPerson, roster: Roster): string[] {
  const members = rosterOf(roster)
  const person = resolvePerson(requester, members)
  if (!person || !idText(person.id)) return []
  if (canSelfBookAnnualLeave(person, members)) return []
  return excludeActor(leaveApproverIds(person, members as LeaveApproverMember[]), person, members)
}

/**
 * `holiday_request_approved` / `holiday_request_declined`, and from 1.10.0 `holiday_cancelled_by_manager` /
 * `holiday_booked_for_you`: the person whose leave it is, unless they are the actor. Nobody for leave filed under an
 * `operatives` row with no account (`leaveDecisionRequester` gives the row's id, which the roster does not hold), so no
 * app writes a row nobody can read (P500; needs the loaded roster — with none, the id is returned as given).
 */
export function holidayDecisionRecipients(requester: NotificationPerson, decider: NotificationPerson, roster: Roster): string[] {
  const id = personId(requester)
  return id ? excludeActor([id], decider, roster) : []
}

/**
 * `booking_created`: the people booked, without the person who booked them. 1.16.0: booked ids may be operatives
 * catalogue ids (`catalogue`), former or same-email ids in any case; each resolves to the person's account
 * (`notificationRecipientAccountId`), one row per person.
 */
export function bookingCreatedRecipients(
  bookedIds: ReadonlyArray<string> | null | undefined,
  booker: NotificationPerson,
  roster: Roster,
  catalogue?: Catalogue
): string[] {
  return excludeActor(bookedIds, booker, roster, catalogue)
}

/** `deadline_assigned`: the newly added assignees, without the person who assigned them. */
export function deadlineAssignedRecipients(
  addedIds: ReadonlyArray<string> | null | undefined,
  actor: NotificationPerson,
  roster: Roster
): string[] {
  return excludeActor(addedIds, actor, roster)
}

/** `toolbox_talk_issued` / `hs_toolbox_reminder`: the chosen (or still unsigned) people, without the issuer. */
export function toolboxTalkRecipients(
  ids: ReadonlyArray<string> | null | undefined,
  issuer: NotificationPerson,
  roster: Roster
): string[] {
  return excludeActor(ids, issuer, roster)
}

/**
 * 1.111.0 (§13, owner report 7 Dec): `toolbox_talk_issued` when people are added to a talk that was already issued
 * ("Send to further operatives"). The added people (`toolboxTalkRecipients`: accounts, without the issuer), minus
 * anyone who was already a recipient of the issue under any of their ids — they had their notice when it was issued,
 * and "Remind pending" (`hs_toolbox_reminder`) is how they are chased. Each added person gets exactly one notice.
 */
export function toolboxTalkAddedRecipients(
  currentIds: ReadonlyArray<string> | null | undefined,
  addedIds: ReadonlyArray<string> | null | undefined,
  issuer: NotificationPerson,
  roster: Roster
): string[] {
  const members = rosterOf(roster)
  const already = new Set<string>()
  for (const raw of currentIds || []) {
    const given = idText(raw)
    if (!given) continue
    already.add(idKey(given))
    const account = members.length > 0 ? notificationRecipientAccountId(given, members) : null
    if (account) already.add(idKey(account))
  }
  return toolboxTalkRecipients(
    (addedIds || []).filter((raw) => !already.has(idKey(idText(raw)))),
    issuer,
    roster
  ).filter((id) => !already.has(idKey(id)))
}

/** `idea_status` / `idea_shipped` / `idea_comment` / `idea_merged`: the idea's author and voters, without the actor. */
export function ideaRecipients(ids: ReadonlyArray<string> | null | undefined, actor: NotificationPerson, roster: Roster): string[] {
  return excludeActor(ids, actor, roster)
}

/**
 * `task_completed` (1.10.0): the task's creator, without the person who completed it. The creator is
 * `createdByUserId` when the task stores it (tasks created from 1.10.0); for an older task, the one active roster
 * member whose display name (`displayName`, else `firstName surname`) is the stored `createdBy` name, compared
 * without case — none or several such people → nobody.
 */
export function taskCompletedRecipients(
  task: { createdByUserId?: string | null; createdBy?: string | null } | null | undefined,
  completer: NotificationPerson,
  roster: ReadonlyArray<NotificationRosterMember & { displayName?: string | null; firstName?: string | null; surname?: string | null; name?: string | null }> | null | undefined
): string[] {
  const members = rosterOf(roster)
  const creatorId = idText(task?.createdByUserId)
  if (creatorId) return excludeActor([creatorId], completer, members)
  const name = String(task?.createdBy ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
  if (!name) return []
  const named = (roster || []).filter((member) => {
    if (!member || !idText(member.id) || !rosterMemberActive(member)) return false
    const display =
      String(member.displayName ?? '').trim() ||
      String(member.name ?? '').trim() ||
      `${String(member.firstName ?? '').trim()} ${String(member.surname ?? '').trim()}`.trim()
    return display.replace(/\s+/g, ' ').toLowerCase() === name
  })
  if (named.length !== 1) return []
  return excludeActor([idText(named[0].id)], completer, members)
}

/** The company activity types (rulebook 1.4.0 §13; 1.31.0 adds `operative_deleted`, `job_manager_removed`): written once per admin, never without a `userId`. */
export const COMPANY_ACTIVITY_NOTICE_TYPES = [
  'operative_created',
  'manager_created',
  'client_created',
  'project_created',
  'small_works_created',
  'warning_removed',
  // 1.31.0 (§11): an operative deleted (by an admin or an operatives manager) and a manager taken off jobs.
  'operative_deleted',
  'job_manager_removed',
  // 1.40.0 (§4.4): a manual annual-leave adjustment.
  'annual_leave_adjusted',
] as const

/**
 * `operative_created`, `manager_created`, `client_created`, `project_created`, `small_works_created`,
 * `warning_removed`: every active admin and super admin outside operative mode, without the actor. One row per
 * admin, `userId` and `actorUserId` set.
 */
export function companyActivityRecipients(actor: NotificationPerson, roster: Roster): string[] {
  const members = rosterOf(roster)
  const admins = members
    .filter((member) => rosterMemberActive(member) && isAdminOutsideOperativeMode(member as LeaveApproverMember))
    .map((member) => idText(member.id))
  return excludeActor(admins, actor, members)
}

/** `push_test` (Settings "send a test notification"): the signed-in user only. Its push reaches the actor. */
export function pushTestRecipients(actor: NotificationPerson): string[] {
  const id = personId(actor)
  return id ? [id] : []
}

/** Timesheet notice types that carry a de-dupe key. */
export const TIMESHEET_PENDING_NOTICE_TYPE = 'timesheet_pending_manager_signoff'
export const TIMESHEET_SIGNED_NOTICE_TYPE = 'timesheet_signed_by_manager'

/**
 * The de-dupe key for a timesheet notice; each app hashes it into the document id with its existing
 * synthetic-UUID helper (web `syntheticUuidFromKey`, iOS `syntheticNotificationId`). The period start is the
 * organisation-zone day key, written as unix seconds of that day's midnight in the organisation zone (web
 * `unixStartOfDay` in the organisation zone), so both apps build the same key from the same period:
 * pending `timesheetPending|{subjectId}|{recipientId}|{seconds}`, signed `timesheetSigned|{subjectId}|{seconds}`.
 * Null for another type, a missing id or a bad day key.
 *
 * Rulebook 1.60.1 (owner report 17 Nov): `signedAtMs` is the instant of the signature the notice is about (the person's
 * `operativeSignedAt` for pending, the line manager's `managerSignedAt` for signed). With it the key ends `|sig{ms}`,
 * so each signature of the same pay run (a re-sign after the line manager's signature was cleared, or after a booking
 * change reopened the sheet, 1.47.0) writes its own row — and its own push — instead of hitting the first signature's
 * row, which the create-once rule (`notificationCreateFields`) left alone. A retry of the same signature builds the
 * same key. Missing / not a positive number: the key is as before (older builds).
 */
export function timesheetNotificationDedupeKey(input: {
  type: string
  subjectId: string
  periodStartDayKey: string
  timeZone?: string | null
  /** Required for `timesheet_pending_manager_signoff` (one row per recipient). */
  recipientId?: string | null
  /**
   * Rulebook 1.55.0: the version's revision number (REV N, 1–99). A revision shares its period start with the original,
   * so its notices get their own key (`…|rev{N}`); 0 / missing is the original (the key is unchanged).
   */
  revision?: number | null
  /** Rulebook 1.60.1: the signature instant (epoch ms) — one notice per signature. */
  signedAtMs?: number | null
}): string | null {
  const type = idText(input?.type)
  const subject = idText(input?.subjectId)
  const dayKey = idText(input?.periodStartDayKey)
  if (!subject || !/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return null
  const seconds = Math.floor(dateFromDayKeyInZone(dayKey, zoneOrLondon(input.timeZone)).getTime() / 1000)
  if (!Number.isFinite(seconds)) return null
  const rev = input.revision
  const revSuffix = typeof rev === 'number' && Number.isInteger(rev) && rev >= 1 && rev <= 99 ? `|rev${rev}` : ''
  const signed = input.signedAtMs
  const sigSuffix = typeof signed === 'number' && Number.isFinite(signed) && signed > 0 ? `|sig${Math.floor(signed)}` : ''
  const suffix = `${revSuffix}${sigSuffix}`
  if (type === TIMESHEET_PENDING_NOTICE_TYPE) {
    const recipient = idText(input.recipientId)
    return recipient ? `timesheetPending|${subject}|${recipient}|${seconds}${suffix}` : null
  }
  if (type === TIMESHEET_SIGNED_NOTICE_TYPE) return `timesheetSigned|${subject}|${seconds}${suffix}`
  return null
}

/**
 * The part of a leave notice's key that says which request it is about: asking to cancel the same leave a second time
 * is a new request, so it and its answer are new notices. The instant is the record's `cancellationRequestedAt`, in
 * whole seconds as the iPhone keys its own; without one the key is as before.
 */
export function leaveCancellationRequestKeyPart(cancellationRequestedAtMs: unknown): string {
  return typeof cancellationRequestedAtMs === 'number' && Number.isFinite(cancellationRequestedAtMs) && cancellationRequestedAtMs > 0
    ? `|req${Math.floor(cancellationRequestedAtMs / 1000)}`
    : ''
}

/**
 * The de-dupe key of a `line_manager_peer_update` row (both apps hash it into the document id):
 * `lmPeer|{actorName}|{actionSummary}|{peerId}|{actionVerb}`, as both apps have always written it. Rulebook 1.60.1:
 * with `signedAtMs` (the counter-sign instant) it ends `|sig{ms}`, so a counter-sign again after a reopen (1.47.0) is
 * its own row; without it (older builds) the key is unchanged. 1.178.0: a leave decision passes `leave` and ends
 * `|{kind}|{holiday id, lower case}`: before, two people approved for the same dates, or a request and then its
 * cancellation, had one key, so the peers heard only of the first. Null when the peer id is missing.
 */
export function lineManagerPeerNoticeKey(input: {
  actorName: string
  actionSummary: string
  peerId: string
  actionVerb: string
  signedAtMs?: number | null
  /** 1.178.0: the leave decision (`HolidayDecisionNoticeKind`) and the holiday it was made on. */
  leave?: {
    kind: string
    holidayId: string
    /** A decision on a request to cancel: that request's `cancellationRequestedAt` (epoch ms), so each answer is told. */
    cancellationRequestedAtMs?: number | null
  } | null
}): string | null {
  const peer = idText(input?.peerId)
  if (!peer) return null
  const actor = typeof input?.actorName === 'string' ? input.actorName : ''
  const summary = typeof input?.actionSummary === 'string' ? input.actionSummary : ''
  const verb = typeof input?.actionVerb === 'string' ? input.actionVerb : ''
  const base = `lmPeer|${actor}|${summary}|${peer}|${verb}`
  const signed = input.signedAtMs
  if (typeof signed === 'number' && Number.isFinite(signed) && signed > 0) return `${base}|sig${Math.floor(signed)}`
  const holidayId = idText(input.leave?.holidayId).toLowerCase()
  return holidayId
    ? `${base}|${idText(input.leave?.kind)}|${holidayId}${leaveCancellationRequestKeyPart(input.leave?.cancellationRequestedAtMs)}`
    : base
}

export type NotificationWriter = 'web' | 'ios' | 'function'

export type NotificationCatalogRow = {
  type: string
  trigger: string
  /** The rulebook function that names the recipients (or why there are none). */
  recipients: string
  /** Same as `notificationDeliversDevicePush(type)`. */
  devicePush: boolean
  writtenBy: ReadonlyArray<NotificationWriter>
  /** `ok`, or the known divergence an app must fix. */
  status: string
}

function row(
  type: string,
  trigger: string,
  recipients: string,
  writtenBy: NotificationWriter[],
  status = 'ok'
): NotificationCatalogRow {
  return { type, trigger, recipients, devicePush: notificationDeliversDevicePush(type), writtenBy, status }
}

/** Every notification type written today (rulebook §13 table). */
export const NOTIFICATION_CATALOG: ReadonlyArray<NotificationCatalogRow> = [
  row('holiday_request_submitted', 'Leave request, or a request to cancel approved leave', 'holidayRequestRecipients', ['web', 'ios'],
    'web: pass a roster with aliases (PersonalLeave).'),
  row('holiday_request_approved', 'Leave request approved (or a cancellation accepted)', 'holidayDecisionRecipients', ['web', 'ios'],
    'iOS: stop writing it for a manager-booked confirmation (that is holiday_booked_for_you) and to every admin (notifyAdminAnnualLeaveApproval).'),
  row('holiday_request_declined', 'Leave request declined (or a cancellation refused)', 'holidayDecisionRecipients', ['web', 'ios'],
    'iOS: a manager cancelling approved leave writes holiday_cancelled_by_manager; switching self-book off writes no notice (1.10.0).'),
  row('holiday_cancelled_by_manager', 'A manager or admin removes someone\'s approved leave', 'holidayDecisionRecipients', ['ios'],
    '1.10.0: was holiday_request_declined on iOS. The person, never the actor.'),
  row('holiday_booked_for_you', 'A manager or admin books approved leave for someone', 'holidayDecisionRecipients', ['ios'],
    '1.10.0: was holiday_request_approved on iOS. The person, never the actor (nobody when they booked it themselves).'),
  row('timesheet_pending_manager_signoff', 'Owner signs their timesheet (not self-signed)', 'timesheetSubmittedRecipients', ['web', 'ios'],
    'both: use timesheetSubmittedRecipients and timesheetNotificationDedupeKey.'),
  row('timesheet_signed_by_manager', 'Line manager or admin signs a timesheet', 'timesheetSignedRecipients', ['web', 'ios']),
  row('timesheet_bookings_changed', 'A booking on the person\'s signed, not exported timesheet changes so the sheet reopens (1.54.0)', 'timesheetBookingsChangedRecipients', ['function'],
    'written by the timesheetBookingsChangedNotice Cloud Function (timesheetBookingChangeNotice), one row per sheet per signature (timesheetBookingsChangedNoticeId); deepLinkUserId = the person, dayKey = the pay run\'s first day; opens My Timesheets for that period. Toggle: timesheetSignOff. iOS: accept the type and route it to My Timesheets.'),
  row('timesheet_revision_to_sign', 'An admin or line manager creates a revision of the person\'s exported timesheet (1.55.0)', 'timesheetRevisionToSignRecipients', ['web', 'ios'],
    'one row per revision (timesheetRevisionNoticeKey); deepLinkUserId = the person, dayKey = the pay run\'s first day; opens My Timesheets for that period, which shows the revision. Toggle: timesheetSignOff.'),
  row('timesheet_signoff_reminder', 'The organisation\'s 1–3 days (default 2) before payday at 08:00 (organisation zone), timesheets of that pay run still waiting for the reviewer\'s sign-off (1.78.0)', 'timesheetSignOffReminderRecipients', ['function'],
    'written by the timesheetSignOffReminders scheduled Cloud Function (timesheetSignOffReminderDue, timesheetSignOffReminderNotice), one row per recipient per pay run (timesheetSignOffReminderNoticeId); relatedId = the payday, dayKey = the pay run\'s first day; opens User Timesheets → Awaiting sign-off. Names in the inbox-only detail. Toggle: timesheetSignOff. iOS: accept the type and route it to User Timesheets → Awaiting.'),
  row('line_manager_peer_update', 'One line manager signs a timesheet or decides leave for a shared report', 'lineManagerPeerRecipients', ['web', 'ios'],
    'a leave decision: leaveDecisionPeerNotices.'),
  row('timesheet_submission_reminder', 'Scheduled reminder before the submit deadline', 'dueTimesheetSubmissionNotices (schedule); recipients are each participating user', ['web', 'ios'],
    'scheduled: rows carry actorUserId: null (nobody caused them). Who participates is still decided in each app; no shared recipient rule yet.'),
  row('material_order_placed', 'A line is added to a job material list', 'materialOrderRecipients, then excludeActor', ['web', 'ios'],
    "1.79.0: opens that job's Materials (jobMaterials); both apps write the job's catalogue."),
  row('variation', 'Variation created', 'receivesJobNotification, then excludeActor', ['web', 'ios'], 'ok (iOS reads the type and passes the job managers).'),
  row('variation_renumbered', 'Variation renumbered', 'receivesJobNotification, then excludeActor', ['web', 'ios'], 'ok. relatedId is the job id.'),
  row('variation_added', 'Variation added to a job', 'receivesJobNotification, then excludeActor', ['web', 'ios'],
    "1.79.0: opens that variation on its job (web /dashboard/variations?open=, iOS reads the variation's job); iOS writes the job's catalogue."),
  row('toolbox_talk_issued', 'Toolbox talk issued, or people added to an issued talk (1.111.0)', 'toolboxTalkRecipients; toolboxTalkAddedRecipients for people added later', ['web', 'ios'],
    "1.79.0: relatedId the job id with the job's catalogue; opens that job's Health & safety. 1.111.0: Send to further operatives notifies only the newly added people, once."),
  row('hs_toolbox_reminder', 'Reminder to the people who have not signed a toolbox talk', 'toolboxTalkRecipients', ['web', 'ios'], '1.79.0: as toolbox_talk_issued.'),
  row('booking_created', 'People booked, managers included, on a job or off one', 'bookingCreatedRecipients', ['web', 'ios'],
    'web writes it from 1.10.0. iOS: the "New Booking Created" batch row has no userId (never an inbox row) — stop writing it.'),
  row('booking_cancelled', 'A booking is deleted (1.138.0)', 'bookingCancelledRecipients', ['web'],
    'words and id bookingCancelledNotices; one row per booking per recipient. relatedId is the job id (none off a job). Toggle: bookingCancelled. iOS: write it after a confirmed delete, offline replays included.'),
  row('task_created', 'Task assigned', 'excludeActor (the assignees)', ['web', 'ios'],
    'web writes it from 1.10.0. The Settings diagnostic writes push_test, not this type.'),
  row(PUSH_TEST_NOTICE_TYPE, 'Settings "send a test notification"', 'pushTestRecipients (the signed-in user)', ['web', 'ios'],
    'pushes to its actor (notificationPushesToActor); no toggle turns it off.'),
  row('task_completed', 'Task completed', 'taskCompletedRecipients (the task creator)', ['web', 'ios'],
    'tasks store createdByUserId from 1.10.0; older tasks fall back to the creator name. iOS: write createdByUserId on create and address taskCompletedRecipients (it addressed the completer).'),
  row('deadline_assigned', 'Assignees added to a deadline', 'deadlineAssignedRecipients', ['web', 'ios'],
    'both: the actor is not removed; use deadlineAssignedRecipients.'),
  row('deadline_reminder', 'Scheduled deadline reminder', 'the assignees (deadlineReminderRowPlan)', ['web', 'ios'],
    'Written when a deadline is saved; iOS also when a job\'s Deadlines open. Scheduled: no actorUserId. Listed from its createdAt (1.10.0).'),
  row('deadline_due', 'Deadline due', 'the assignees (deadlineReminderRowPlan)', ['web', 'ios'],
    'Written when a deadline is saved; iOS also when a job\'s Deadlines open. Scheduled: no actorUserId. Listed from its createdAt (1.10.0).'),
  row('operative_created', 'Operative added', 'companyActivityRecipients', ['web', 'ios'],
    'one row per admin (userId + actorUserId); never written without userId. Toggle: companyActivity.'),
  row('manager_created', 'Manager added', 'companyActivityRecipients', ['web', 'ios'],
    'one row per admin (userId + actorUserId); words and id managerCreatedNotices. Toggle: companyActivity.'),
  row('client_created', 'Client added', 'companyActivityRecipients', ['web', 'ios'],
    'one row per admin (userId + actorUserId); never written without userId. Toggle: companyActivity.'),
  row('project_created', 'Project created', 'companyActivityRecipients', ['web', 'ios'],
    'one row per admin (userId + actorUserId); words and id jobCreatedNotices. Toggle: companyActivity.'),
  row('small_works_created', 'Small works created', 'companyActivityRecipients', ['web', 'ios'],
    'one row per admin (userId + actorUserId); words and id jobCreatedNotices. Toggle: companyActivity.'),
  row('warning_removed', 'Warning dismissed', 'companyActivityRecipients', ['web', 'ios'],
    'one row per admin (userId + actorUserId); never written without userId. Toggle: companyActivity.'),
  row('operative_deleted', 'Operative deleted (1.31.0)', 'companyActivityRecipients', ['web', 'ios'],
    'one row per admin (userId + actorUserId); relatedId the deleted user id. Toggle: companyActivity. operativeDeletedNotice (1.178.0).'),
  row('job_manager_removed', 'A manager made an operative, deactivated or deleted is taken off their jobs (1.31.0)', 'companyActivityRecipients', ['web'],
    'one row per admin (userId + actorUserId); relatedId the person. Toggle: companyActivity. iOS: write it with jobManagerRemovalWrites.'),
  row('annual_leave_adjusted', 'An admin or line manager adds or takes off annual leave days for one leave year (1.40.0)', 'companyActivityRecipients', ['web', 'ios'],
    'one row per admin (userId + actorUserId); relatedId the person; opens their annual leave page. Toggle: companyActivity.'),
  row('idea_status', 'Feedback idea status changed', 'ideaRecipients', ['web'], 'web: the actor is not removed; use ideaRecipients.'),
  row('idea_shipped', 'Feedback idea shipped', 'ideaRecipients', ['web'], 'web: the actor is not removed; use ideaRecipients.'),
  row('idea_comment', 'Comment on a feedback idea', 'ideaRecipients', ['web'],
    'web: the actor is not removed; use ideaRecipients.'),
  row('idea_merged', 'Feedback idea merged into another', 'ideaRecipients', ['web'],
    'web: the actor is not removed; use ideaRecipients.'),
  row('overtime_request_submitted', 'A PAYE person sends their overtime for approval (1.29.0); 1.33.0 also a line they had returned reopens', 'overtimeRequestRecipients', ['web', 'ios'],
    'deepLinkUserId = the requester, dayKey = the first day; opens Users\' → that person → Overtime for that payrun (overtimeRequestSubmittedMessage). 1.33.0: a reopened returned line tells the line manager with this type too (overtimeReopenedRecipients). Toggle: overtime.'),
  row('overtime_request_reviewed', 'A line manager or admin returns an overtime request (1.29.0; 1.33.0 Return), or a booking change reopens a line', 'overtimeReturnedRecipients', ['web', 'ios'],
    '"Your line manager {name} has returned your overtime request" (overtimeReturnedMessage) or "Overtime line reopened" (overtimeReopenedMessage, overtimeReopenedRecipients); dayKey = the first day; opens the person\'s Overtime for that payrun. Toggle: overtime.'),
  row('booking_hours_changed_by_owner', 'A PAYE manager or admin changes their own booking\'s hours or overtime directly (1.29.0)', 'bookingHoursChangedRecipients', ['web', 'ios'],
    'inbox only (no push); opens the booking day. Toggle: overtime.'),
  row('material_order_cut_off', 'On-device clock before the organisation material cut-off', 'the signed-in user (local notification, not an inbox row)', ['ios'], 'iOS only.'),
  row('qualification_expiry', 'On-device clock before a qualification expires', 'the signed-in user (local notification, not an inbox row)', ['ios'], 'iOS only.'),
]

/** The catalog row for a type, or null. */
export function notificationCatalogRow(type: string): NotificationCatalogRow | null {
  const key = idText(type)
  return NOTIFICATION_CATALOG.find((entry) => entry.type === key) ?? null
}

/** The word a notice uses only when a person has neither a name nor an email. */
export const NOTICE_PERSON_UNKNOWN_NAME = 'Someone'

/**
 * Rulebook 1.134.0 (§13, owner decision 20 Dec, row 14): the name a notice gives a person — first name and surname
 * (else a stored `displayName` or `name`), else their email, and "Someone" only when there is no email either. Never
 * "Someone" for a person who has an email.
 */
export function noticePersonName(
  person:
    | { firstName?: unknown; surname?: unknown; lastName?: unknown; displayName?: unknown; name?: unknown; email?: unknown }
    | null
    | undefined
): string {
  const part = (value: unknown) => (value == null ? '' : String(value).trim())
  const full = [part(person?.firstName), part(person?.surname) || part(person?.lastName)].filter(Boolean).join(' ')
  return full || part(person?.displayName) || part(person?.name) || part(person?.email) || NOTICE_PERSON_UNKNOWN_NAME
}
