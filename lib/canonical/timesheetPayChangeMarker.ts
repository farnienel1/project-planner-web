/**
 * Rulebook 1.99.0 §8 (owner decisions 1 Dec, A and B): the server's pay-change marker on a signed, not-exported
 * timesheet.
 *
 * Lists (User Timesheets Awaiting / Signed off, the hub tile and band, the triangle, Export from the list, the iOS
 * landing cards) never load rate history or price bookings, so they cannot see that a rate or working-hours change
 * altered a signed sheet's pay (1.97.0 / 1.98.0 compare amounts on the opened sheet only). The server (Cloud Functions,
 * Admin SDK) detects it — a new `operativeDayRateHistory` row (`timesheetPayRateChangeNotice`) or a working-hours change
 * on the organisation document (`timesheetWorkingHoursChangeNotice`) — and writes this small map on the timesheet
 * document. It is the ONE exception to "the changed state is derived, never written" (§8 1.47.0): only the server
 * writes it (the security rules refuse every app write of the field), and it is tied to the signatures it was written
 * under, so a new signature supersedes it with nothing deleted.
 *
 * Shape (`payChangeMarker`): `{ forSignedAtMs, forManagerSignedAtMs, waitingFor, dayKeys, source, sourceId }` plus the
 * server's `markedAt`. Current only while the sheet's person signature (`operativeSignedAt`) and line-manager signature
 * (`managerSignedAt`, else `approvedAt`; 0 when none) are the ones it names, within a second, and the sheet is not
 * exported. Old sheets have no marker and read exactly as before.
 */
import { resolveTimesheetExportedAtMs, timesheetTimestampMs, TIMESHEET_SIGNED_AFTER_MS } from './timesheetPeriod'

/** The field the server writes on `settings/timesheet_*` (never an app). */
export const TIMESHEET_PAY_CHANGE_MARKER_FIELD = 'payChangeMarker'

export type TimesheetPayChangeMarkerSource = 'payRate' | 'workingHours'

export type TimesheetPayChangeMarker = {
  /** The person's signature (`operativeSignedAt`, epoch ms) the marker belongs to. */
  forSignedAtMs: number
  /** The line manager's counter-signature (epoch ms) it belongs to; 0 when the sheet was not counter-signed. */
  forManagerSignedAtMs: number
  /** Who must act: the person (signed, not counter-signed) or the line manager (signed off). */
  waitingFor: 'person' | 'lineManager'
  /** Signed days whose pay the change(s) altered, sorted. */
  dayKeys: string[]
  /** What changed last: a pay-rate history row or the organisation's working hours. */
  source: TimesheetPayChangeMarkerSource
  /** The rate history row id, or the working-hours revision / first changed day. */
  sourceId: string
}

const SIGNATURE_MATCH_MS = 1000
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/

function realMs(value: unknown): number | null {
  const ms = timesheetTimestampMs(value)
  return ms != null && ms > TIMESHEET_SIGNED_AFTER_MS ? ms : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

type MarkerSheet = Record<string, unknown> | null | undefined

function signatures(sheet: Record<string, unknown>): { signedMs: number | null; managerMs: number | null } {
  const signedMs = realMs(sheet.operativeSignedAt) ?? realMs(sheet.operativeSignedAtMs)
  const managerMs = realMs(sheet.managerSignedAt) ?? realMs(sheet.managerSignedAtMs) ?? realMs(sheet.approvedAt)
  return { signedMs, managerMs }
}

function exportedSheet(sheet: Record<string, unknown>): boolean {
  return resolveTimesheetExportedAtMs(sheet) != null || realMs(sheet.exportedAtMs) != null
}

/**
 * The sheet's marker while it is current: signed by the person, not exported, not self-signed, and both signatures
 * still the ones the marker names (a new signature by the person or the line manager supersedes it). Null otherwise.
 * `waitingFor` follows the signatures: the line manager once counter-signed after the person's signature, else the
 * person.
 */
export function timesheetPayChangeMarker(
  sheet: MarkerSheet,
  options: { selfSigned?: boolean | null } = {}
): TimesheetPayChangeMarker | null {
  if (!sheet || typeof sheet !== 'object') return null
  if (options.selfSigned === true) return null
  const raw = sheet[TIMESHEET_PAY_CHANGE_MARKER_FIELD]
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const marker = raw as Record<string, unknown>
  if (exportedSheet(sheet)) return null
  const { signedMs, managerMs } = signatures(sheet)
  if (signedMs == null) return null
  const forSigned = timesheetTimestampMs(marker.forSignedAtMs)
  if (forSigned == null || Math.abs(forSigned - signedMs) > SIGNATURE_MATCH_MS) return null
  const forManager = timesheetTimestampMs(marker.forManagerSignedAtMs) ?? 0
  const counterSigned = managerMs != null && managerMs >= signedMs
  if (counterSigned ? Math.abs(forManager - managerMs) > SIGNATURE_MATCH_MS : forManager > TIMESHEET_SIGNED_AFTER_MS) return null
  const dayKeys = Array.isArray(marker.dayKeys) ? [...new Set(marker.dayKeys.map(text).filter((day) => DAY_KEY.test(day)))].sort() : []
  return {
    forSignedAtMs: signedMs,
    forManagerSignedAtMs: counterSigned ? (managerMs as number) : 0,
    waitingFor: counterSigned ? 'lineManager' : 'person',
    dayKeys,
    source: marker.source === 'workingHours' ? 'workingHours' : 'payRate',
    sourceId: text(marker.sourceId),
  }
}

/**
 * The marker the server writes (the map under `payChangeMarker`; the server adds its own `markedAt`), tied to the
 * sheet's current signatures. A still-current marker's days are kept (two changes accumulate). Null when the sheet is
 * not signed by the person, is exported, or no day is given — nothing is written then.
 */
export function timesheetPayChangeMarkerFields(input: {
  sheet: MarkerSheet
  dayKeys: ReadonlyArray<string>
  source: TimesheetPayChangeMarkerSource
  sourceId?: string | null
}): { payChangeMarker: TimesheetPayChangeMarker } | null {
  const sheet = input.sheet
  if (!sheet || typeof sheet !== 'object' || exportedSheet(sheet)) return null
  const { signedMs, managerMs } = signatures(sheet)
  if (signedMs == null) return null
  const days = (input.dayKeys ?? []).map(text).filter((day) => DAY_KEY.test(day))
  if (days.length === 0) return null
  const held = timesheetPayChangeMarker(sheet)
  const counterSigned = managerMs != null && managerMs >= signedMs
  return {
    payChangeMarker: {
      forSignedAtMs: signedMs,
      forManagerSignedAtMs: counterSigned ? (managerMs as number) : 0,
      waitingFor: counterSigned ? 'lineManager' : 'person',
      dayKeys: [...new Set([...(held?.dayKeys ?? []), ...days])].sort(),
      source: input.source,
      sourceId: text(input.sourceId),
    },
  }
}
