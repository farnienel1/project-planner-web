import { findTalkForIssue, normalizeDocumentId, type ToolboxTalkIssueRows, type ToolboxTalkSender } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { HSProjectSafetyData, HSToolboxIssue, HSToolboxTalk, User } from '@/types'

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

/** The job's data with a newly issued talk on it (rows from the rulebook's `toolboxTalkIssueRows`). */
export function dataWithIssuedTalk(
  current: HSProjectSafetyData,
  rows: ToolboxTalkIssueRows & { issue: NonNullable<ToolboxTalkIssueRows['issue']> },
  talk: HSToolboxTalk | undefined
): HSProjectSafetyData {
  const { publishAt, ...issue } = rows.issue
  return {
    ...current,
    // The issued talk goes onto the job in the same save, never the whole library.
    talks: rows.talkToCopy && talk ? [{ ...talk, updatedAt: new Date(issue.issuedAt) }, ...current.talks] : current.talks,
    issues: [
      {
        ...issue,
        weekCommencing: new Date(issue.weekCommencing),
        issuedAt: new Date(issue.issuedAt),
        publishAt: publishAt == null ? undefined : new Date(publishAt),
      },
      ...current.issues,
    ],
    signatures: [...rows.signatures, ...current.signatures],
  }
}

/** The RAMS an issue asks people to sign, as the talk screens show one: its title, and its own file to read. */
export function ramsForIssue(issue: HSToolboxIssue, ramsDocuments: HSProjectSafetyData['ramsDocuments']): HSToolboxTalk | undefined {
  const id = normalizeDocumentId(issue.ramsDocumentId)
  const rams = id ? ramsDocuments.find((row) => normalizeDocumentId(row.id) === id) : undefined
  return (
    rams && {
      id: rams.id,
      title: rams.title,
      category: rams.trade,
      isGeneral: true,
      trades: [],
      purpose: '',
      keyPoints: [],
      source: 'uploaded',
      status: 'approved',
      version: rams.version,
      updatedAt: rams.uploadedAt,
      fileURL: rams.fileURL,
    }
  )
}

/** What an issue is about: the RAMS sent for signatures, else the talk. */
export function talkOrRamsForIssue(issue: HSToolboxIssue, libraryTalks: HSToolboxTalk[], data: HSProjectSafetyData): HSToolboxTalk | undefined {
  return ramsForIssue(issue, data.ramsDocuments) ?? findTalkForIssue(issue, libraryTalks, data.talks)
}
