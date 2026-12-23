/**
 * Rulebook §21 (P28): the figures on a job's Health & safety hub. The issues are that job's
 * (`parseHealthSafetyDocument`). Moved from web (`ProjectHealthSafetySection.tsx`); the iPhone's
 * `ProjectHealthSafetyView` shows the same figures. Whether a talk is still scheduled and who is waited for are the
 * toolbox talk rules (`toolboxTalkSigning.ts`), never a second copy here.
 */
import type { PersonRosterRow } from './personIds'
import {
  toolboxIssueIsScheduled,
  toolboxTalkAwaitingCount,
  toolboxTalkSignOffTotals,
  type ToolboxIssueRow,
  type ToolboxSignatureRow,
} from './toolboxTalkSigning'

/** An issued or scheduled talk: `publishAtMs` ahead of now is still scheduled; none, or a time already past, is issued. */
export type HealthSafetyHubIssue = Pick<ToolboxIssueRow, 'id' | 'publishAtMs'>

export type HealthSafetyHubStats = {
  /** Talks people can see now (never a scheduled one). */
  talksIssued: number
  scheduledTalks: number
  ramsDocuments: number
  /** Signature rows of the issued talks: every one, and the signed ones. */
  signatureCount: number
  signedCount: number
  /** Still waited for (`toolboxTalkAwaitingCount`): someone who signed under another of their ids is not. */
  awaitingSignatures: number
}

export function healthSafetyHubStats(input: {
  issues: ReadonlyArray<HealthSafetyHubIssue> | null | undefined
  signatures: ReadonlyArray<ToolboxSignatureRow> | null | undefined
  ramsDocuments?: ReadonlyArray<unknown> | null
  nowMs: number
  /** The organisation's people, for the ids one person goes by. */
  roster?: ReadonlyArray<PersonRosterRow> | null
}): HealthSafetyHubStats {
  const issues = input.issues ?? []
  const signatures = input.signatures ?? []
  const nowMs = input.nowMs
  const scheduledTalks = issues.filter((issue) => toolboxIssueIsScheduled(issue, nowMs)).length
  const totals = toolboxTalkSignOffTotals({ issues, signatures, nowMs })
  return {
    talksIssued: issues.length - scheduledTalks,
    scheduledTalks,
    ramsDocuments: input.ramsDocuments?.length ?? 0,
    signatureCount: totals.total,
    signedCount: totals.signed,
    awaitingSignatures: toolboxTalkAwaitingCount({ issues, signatures, nowMs, roster: input.roster }),
  }
}
