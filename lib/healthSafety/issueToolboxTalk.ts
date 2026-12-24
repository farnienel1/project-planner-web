import {
  normalizeDocumentId,
  normalizeHSSignatureStatus,
  type ToolboxTalkIssueRows,
  type ToolboxTalkSender,
} from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { HSProjectSafetyData, HSToolboxTalk, User } from '@/types'

/** The people a talk is sent to and who sends it. */
export type ToolboxTalkAudience = { users: User[]; actor: User | null; talkTitle?: string; siteName?: string }

/** `rulebookPerson` carries no names, and the notices name the sender (rulebook §39). */
const named = (user: User) => ({ firstName: user.firstName, surname: user.surname })

/** Who sends the talk, by name; with no person loaded, the signed-in id. */
export function toolboxTalkSender(audience: ToolboxTalkAudience, signedInUserId: string | null): ToolboxTalkSender {
  return audience.actor
    ? { ...rulebookPerson(audience.actor, audience.users), ...named(audience.actor) }
    : { id: signedInUserId || '' }
}

/** The roster the issuing rules take, with names, so a sender known only by id is still named. */
export function toolboxTalkRoster(users: User[]) {
  const byId = new Map(users.map((user) => [user.id, user]))
  return rulebookRoster(users).map((person) => {
    const user = byId.get(person.id)
    return user ? { ...person, ...named(user) } : person
  })
}

/**
 * The job's data with an issued talk on it (rows from the rulebook's `toolboxTalkIssueRows`). A retry of a save that
 * only partly worked has the same issue id, so it takes the place of that issue and its unsigned rows; a signature
 * somebody has made since stays, and that person gets no second row.
 */
export function dataWithIssuedTalk(
  current: HSProjectSafetyData,
  rows: ToolboxTalkIssueRows & { issue: NonNullable<ToolboxTalkIssueRows['issue']> },
  talk: HSToolboxTalk | undefined
): HSProjectSafetyData {
  const { publishAt, ...issue } = rows.issue
  const issueKey = normalizeDocumentId(issue.id)
  const signatures = current.signatures.filter(
    (row) => normalizeDocumentId(row.issueId) !== issueKey || normalizeHSSignatureStatus(row.status) === 'signed'
  )
  const signed = new Set(
    signatures.filter((row) => normalizeDocumentId(row.issueId) === issueKey).map((row) => normalizeDocumentId(row.userId))
  )
  return {
    ...current,
    // The issued talk goes onto the job in the same save, never the whole library.
    talks: rows.talkToCopy && talk ? [{ ...talk, updatedAt: new Date() }, ...current.talks] : current.talks,
    issues: [
      {
        ...issue,
        weekCommencing: new Date(issue.weekCommencing),
        issuedAt: new Date(issue.issuedAt),
        publishAt: publishAt == null ? undefined : new Date(publishAt),
      },
      ...current.issues.filter((row) => normalizeDocumentId(row.id) !== issueKey),
    ],
    signatures: [...rows.signatures.filter((row) => !signed.has(normalizeDocumentId(row.userId))), ...signatures],
  }
}
