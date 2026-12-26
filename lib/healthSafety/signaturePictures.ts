import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { useAuthStore } from '@/lib/stores/authStore'

/**
 * A signature's picture that is a document of its own in the open company (`healthSafetySignaturePicture`, its `path`).
 * Null when there is none: signed without a picture. A read that fails is thrown, so nothing is drawn as if it had none.
 */
export async function readSignaturePicture(path: string): Promise<string | null> {
  const organizationId = useAuthStore.getState().organization?.id
  if (!organizationId) throw new Error('No company is open.')
  const picture = (await getDoc(doc(db, 'organizations', organizationId, ...path.split('/')))).data()?.signatureImageBase64
  return typeof picture === 'string' && picture ? picture : null
}
