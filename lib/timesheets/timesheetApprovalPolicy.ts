/**
 * iOS parity: Views/InvoicingView.swift TimesheetApprovalPolicy,
 * Core/LineManagerSupport.swift
 *
 * Status math lives in `lib/canonical/timesheetPeriod.ts`. This file only
 * adapts the web User / TimesheetDraft shapes.
 */
import type { User } from '@/types'
import type { TimesheetDraft } from '@/lib/timesheets/timesheetDraft'
import {
  TIMESHEET_CORRECTION_LABEL,
  isTimesheetAwaitingSignOff,
  lineManagerIds,
  isTimesheetFullySigned,
  isTimesheetOperativeSigned,
  timesheetRequiresManagerCounterSign,
  timesheetSelfApproved,
  timesheetSelfSigned,
  timesheetTimestampMs,
} from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'

/** The organisation roster (`users` on `organizationId`); the rules read active managers and aliases from it. */
type Roster = ReadonlyArray<User>

/**
 * `lineManagerIds(user, roster)` (rulebook §8): `assignedManagerUserIds`, else the legacy single id; none when
 * `hasNoLineManager`; only active roster members, never the person under any of their ids.
 */
export function lineManagerUserIds(user: User, users: Roster = []): string[] {
  return lineManagerIds(rulebookPerson(user, users), rulebookRoster(users))
}

export function userHasLineManager(user: User, users: Roster = []): boolean {
  return lineManagerUserIds(user, users).length > 0
}

/**
 * `timesheetSelfSigned(user, roster)`: an admin with Timesheet self-sign on, or the Super Admin (rulebook 1.28.0),
 * line manager or not. Their own signature completes the sheet; no note to the manager, no "pending manager signature".
 */
export function userTimesheetSelfSigned(user: User, users: Roster = []): boolean {
  return timesheetSelfSigned(rulebookPerson(user, users), rulebookRoster(users))
}

/** Everyone except a self-signed admin waits for a counter-signature (their line manager, else the admins). */
export function requiresLineManagerCounterSign(user: User, users: Roster = []): boolean {
  return timesheetRequiresManagerCounterSign(!userTimesheetSelfSigned(user, users))
}

function statusFields(draft: TimesheetDraft) {
  return {
    operativeSignedAtMs: timesheetTimestampMs(draft.operativeSignedAt),
    operativeSignedByName: draft.operativeSignedByName || '',
    operativeSignatureImageBase64: draft.operativeSignatureImageBase64 || '',
    managerSignedAtMs: timesheetTimestampMs(draft.managerSignedAt),
    managerSignedByName: draft.managerSignedByName || '',
    managerSignedByUserId: draft.managerSignedByUserId || '',
    managerSignatureImageBase64: draft.managerSignatureImageBase64 || '',
    exportedAtMs: timesheetTimestampMs(draft.exportedAt),
  }
}

/** A real operative signature: a date after 1 Jan 2020 plus a name or a signature image. */
export function isOperativeSigned(draft: TimesheetDraft): boolean {
  return isTimesheetOperativeSigned(statusFields(draft))
}

export function isTimesheetFullyApproved(draft: TimesheetDraft, user: User, users: Roster = []): boolean {
  return isTimesheetFullySigned(statusFields(draft), requiresLineManagerCounterSign(user, users))
}

/** Awaiting sign-off = operative signed, manager not yet, and the sheet is not self-signed. */
export function awaitingManagerSignOff(draft: TimesheetDraft, user: User, users: Roster = []): boolean {
  return isTimesheetAwaitingSignOff(statusFields(draft), requiresLineManagerCounterSign(user, users))
}

/** `timesheetSelfApproved`: a line manager's signature left on a self-signed person's signed sheet is not shown beside theirs. */
export function applySelfApprovalIfNoLineManager(draft: TimesheetDraft, user: User, users: Roster = []): TimesheetDraft {
  return timesheetSelfApproved(draft as unknown as Record<string, unknown>, {
    selfSigned: userTimesheetSelfSigned(user, users),
  }) as unknown as TimesheetDraft
}

export function hoursWarningCopy(user: User, users: Roster = []): string {
  return userHasLineManager(user, users)
    ? "If you don't agree with the hours shown, contact your line manager to amend your booking schedule before signing. Agreed changes appear on a new timesheet."
    : "If you don't agree with the hours shown, amend your booking schedule before signing. Agreed changes appear on a new timesheet."
}

/** On the Signed off list. Not every sheet has the entry (`timesheetCorrectionOption`): one with PAYE days or leave only, a
 * self-signed one and one from before 1.46.0 say in its place what to do. */
export const SIGNED_OFF_LIST_NOTE = `To change a timesheet, open it. It has “${TIMESHEET_CORRECTION_LABEL}”, or says what to do instead.`

/** On a signed-off sheet that has no such entry (one signed before 1.46.0 has its own text). */
export const SIGNED_OFF_EDIT_NOTE =
  'To edit this timesheet, please go to the signed off timesheets page, export it and then edit within the exported timesheets tab.'
