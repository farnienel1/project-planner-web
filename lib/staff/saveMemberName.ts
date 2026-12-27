import { doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import {
  MEMBER_NAME_REFUSED_MESSAGE,
  memberNamePath,
  memberNameValidationError,
  memberNameWriteFields,
  parseMemberNameDocument,
} from '@/lib/canonical/memberNames'
import { confirmQualificationWrite } from '@/lib/qualifications/certificateUpload'

export type MemberNameSave = { path: string; fields: Record<string, unknown> }

type NameParts = { firstName: string; surname: string }

/** The company's own name for a person as the server holds it; null when it has none or it cannot be read now. */
export async function readMemberName(organizationId: string, userId: string): Promise<NameParts | null> {
  const row = await getDoc(doc(getFirebaseDb(), memberNamePath(organizationId, userId))).catch(() => null)
  return row ? nameParts(row.id, row.data()) : null
}

function nameParts(id: string, data: Record<string, unknown> | undefined): NameParts | null {
  const entry = parseMemberNameDocument(id, data)
  return entry && { firstName: entry.firstName, surname: entry.surname }
}

/** The name to save: only the part that was changed on the page; the other one as the company's record holds it now. */
export function memberNameToSave(typed: NameParts, opened: NameParts, stored: NameParts | null): NameParts {
  const part = (key: keyof NameParts) => (stored && typed[key].trim() === opened[key].trim() ? stored[key] : typed[key])
  return { firstName: part('firstName'), surname: part('surname') }
}

/** The one document a company's own name for a person is, and what it holds. Throws the rulebook's words for a name it refuses. */
export function memberNameSave(input: {
  organizationId: string
  userId: string
  firstName: string
  surname: string
  writerUserId: string
}): MemberNameSave {
  const error = memberNameValidationError(input)
  if (error) throw new Error(error)
  return {
    path: memberNamePath(input.organizationId, input.userId),
    fields: memberNameWriteFields({ ...input, platform: 'web' })!,
  }
}

/**
 * Saves only this company's own name for a person (`organizations/{orgId}/memberNames/{uid}`), for somebody the security
 * rules let write nothing else about them (`canEditNameAndQualifications`): never their account, their pay or the claim
 * on their email. Everybody else saves a name through `saveUser` (`personIdentityWrites`). `opened`: the name the page
 * showed before typing. Answers the name as it is saved.
 */
export async function saveMemberName(input: Parameters<typeof memberNameSave>[0] & { opened: NameParts }): Promise<NameParts> {
  const { path } = memberNameSave(input)
  const db = getFirebaseDb()
  try {
    return await confirmQualificationWrite(
      runTransaction(db, async (transaction) => {
        const ref = doc(db, path)
        const now = await transaction.get(ref)
        const next = memberNameToSave(input, input.opened, nameParts(now.id, now.data()))
        transaction.set(ref, { ...memberNameSave({ ...input, ...next }).fields, updatedAt: serverTimestamp() })
        return next
      })
    )
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'permission-denied') throw new Error(MEMBER_NAME_REFUSED_MESSAGE)
    throw error
  }
}
