import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { firestoreUpdateFields } from '@/lib/firebase/partialWrite'
import { memberDetailsWrites } from '@/lib/canonical/memberDetails'
import { writeMetadataFields } from '@/lib/canonical/writeMetadata'

/**
 * A person's own change on My profile (rulebook §11, §14 `memberDetailsWrites`): in their own company on `users/{uid}`, in
 * any other one their mobile number and photo go on the open company's record of them and the account stays as it is.
 * `homeOrganizationId` is the company their account names.
 */
export async function saveOwnDetails(input: {
  userId: string
  organizationId: string | null | undefined
  homeOrganizationId: unknown
  set: Record<string, unknown>
  /** Fields that get the server's time, beside `updatedAt`. */
  serverTimeFields?: string[]
}): Promise<void> {
  const db = getFirebaseDb()
  const { account, record } = memberDetailsWrites({
    organizationId: input.organizationId,
    homeOrganizationId: input.homeOrganizationId,
    userId: input.userId,
    set: { ...input.set, ...(writeMetadataFields(input.userId, 'web') ?? {}) },
    serverTimeFields: [...(input.serverTimeFields ?? []), 'updatedAt'],
    writer: { userId: input.userId, platform: 'web' },
  })
  const fields = (write: typeof account) => ({
    ...firestoreUpdateFields(write),
    ...Object.fromEntries(write.serverTimeFields.map((field) => [field, serverTimestamp()])),
  })
  if (Object.keys(account.set).length > 0) await updateDoc(doc(db, 'users', input.userId), fields(account))
  if (record) await setDoc(doc(db, record.path), fields(record), { merge: true })
}
