import { plainErrorMessage } from '@/lib/errors/plainError'
import {
  WARNING_DISMISS_COPY,
  uniqueResolutionKeys,
  warningDismissRequest,
  type WarningDismissRequest,
} from '@/lib/canonical'
import { dayKey } from '@/lib/ios-parity/londonTime'
import type { OperativeBookingClashWarning } from '@/lib/scheduling/bookingClashUtils'
import type { ManagerBookingClashWarning } from '@/lib/warnings/managerClashWarnings'
import type { MissedMaterialOrderWarning } from '@/lib/warnings/materialOrderWarnings'
import type { UnbookedLabourWarning } from '@/lib/warnings/unbookedLabourWarnings'
import type { LeaveCoverageWarning } from '@/lib/warnings/leaveCoverageWarnings'
import type { UnverifiedOperativeWarning } from '@/lib/warnings/generateOrgWarnings'
import { dismissThenNotify } from '@/lib/warnings/warningDismiss'

/**
 * Dismiss on every web warning the iPhone can dismiss (owner request 17 Nov). The question's words, the keys written and
 * the admins' notice are the rulebook's (`warningDismissRequest`, `warningRemovedNotice`); these take web's warnings,
 * which hold a Date, and give the rulebook the organisation's day.
 */
export { WARNING_DISMISS_COPY, WARNING_DISMISS_TYPE_LABELS, uniqueResolutionKeys, warningRemovedNotice } from '@/lib/canonical'
export type { WarningDismissKind, WarningDismissRequest } from '@/lib/canonical'

function dayKeyOf(date: Date | null | undefined, timeZone: string): string {
  return !date || Number.isNaN(date.getTime()) ? '' : dayKey(date, timeZone)
}

export function operativeClashDismissRequest(
  warning: Pick<OperativeBookingClashWarning, 'resolutionKey' | 'pairs' | 'operativeName' | 'date' | 'entries'>,
  timeZone: string
): WarningDismissRequest {
  return warningDismissRequest({
    kind: 'operativeClash',
    resolutionKey: warning.resolutionKey,
    pairs: warning.pairs,
    personName: warning.operativeName,
    dayKey: dayKeyOf(warning.date, timeZone),
    entries: warning.entries,
  })
}

export function managerClashDismissRequest(
  warning: Pick<ManagerBookingClashWarning, 'resolutionKey' | 'personName' | 'date' | 'entries'> &
    Partial<Pick<ManagerBookingClashWarning, 'personLevel'>>,
  timeZone: string
): WarningDismissRequest {
  return warningDismissRequest({
    kind: 'managerClash',
    resolutionKey: warning.resolutionKey,
    personName: warning.personName,
    personLevel: warning.personLevel,
    dayKey: dayKeyOf(warning.date, timeZone),
    entries: warning.entries,
  })
}

/** The whole day card: every person's row on that day. */
export function unbookedDayDismissRequest(
  date: Date,
  people: ReadonlyArray<Pick<UnbookedLabourWarning, 'id' | 'operativeName'>>,
  timeZone: string
): WarningDismissRequest {
  return warningDismissRequest({ kind: 'unbooked', dayKey: dayKeyOf(date, timeZone), people })
}

export function leaveDismissRequest(
  warning: Pick<LeaveCoverageWarning, 'id' | 'title' | 'personName' | 'date' | 'message' | 'missing' | 'missingHours'>,
  timeZone: string
): WarningDismissRequest {
  return warningDismissRequest({ kind: 'leave', row: { ...warning, dayKey: dayKeyOf(warning.date, timeZone) } })
}

export function materialsDismissRequest(
  warning: Pick<MissedMaterialOrderWarning, 'id' | 'title' | 'projectLabel' | 'message'>
): WarningDismissRequest {
  return warningDismissRequest({ kind: 'materials', row: warning })
}

export function unverifiedDismissRequest(warning: Pick<UnverifiedOperativeWarning, 'id' | 'message'>): WarningDismissRequest {
  return warningDismissRequest({ kind: 'unverified', row: warning })
}

/**
 * The sheet's confirm, in order (`dismissThenNotify`, #372): write every key (one batch), then — only when the write
 * succeeded — tell the admins, with `relatedId` the card's first key (rulebook §13, `notificationRelatedIdFor`). A
 * refused or failed write returns its message and notifies nobody, so the card stays and the sheet shows the error.
 * A failed notice never undoes a saved dismissal.
 */
export async function runWarningDismiss(input: {
  request: Pick<WarningDismissRequest, 'keys'>
  write: (keys: string[]) => Promise<unknown>
  notify: (relatedId: string | null) => Promise<unknown>
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const keys = uniqueResolutionKeys(input.request.keys)
  if (keys.length === 0) return { ok: false, error: WARNING_DISMISS_COPY.failed }
  try {
    await dismissThenNotify({
      resolutionKey: keys[0],
      dismiss: async () => {
        await input.write(keys)
      },
      notify: input.notify,
    })
  } catch (caught) {
    return { ok: false, error: plainErrorMessage(caught, WARNING_DISMISS_COPY.failed) }
  }
  return { ok: true }
}
