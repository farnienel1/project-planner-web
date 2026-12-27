import { waitForSignedInUser } from '@/lib/firebase/waitForAuthToken'
import { jsonAuthHeaders } from '@/lib/security/clientAuthHeaders'

async function signedInHeaders() {
  await waitForSignedInUser()
  return jsonAuthHeaders()
}

/**
 * Settings → Billing, back from the payment page: the server asks Stripe about that page (`verify-session`, as after
 * set-up) and saves the subscription, which opens the app. True when the page was not paid, is somebody else's, or its
 * subscription is over since (an old address opened again): then there is nothing to wait for. A payment the bank is
 * still working on (409) is waited for.
 */
export async function paidPageRefused(sessionId: string, headers = signedInHeaders): Promise<boolean> {
  try {
    const response = await fetch(`/api/stripe/verify-session?session_id=${encodeURIComponent(sessionId)}`, { headers: await headers() })
    return response.status === 400 || response.status === 403
  } catch {
    return false
  }
}
