import { isSdkError, plainErrorMessage } from '@/lib/errors/plainError'
import { getFirebaseConfigError } from '@/lib/firebase/env'
import { isChunkLoadError } from '@/lib/client/chunkLoadError'
import { isTimeoutError } from '@/lib/client/withTimeout'
import { authErrorCode, errorMessageOf, isExistingAccountSignInError } from '@/lib/orgSetup/authSetupErrors'
import { isExistingProjectPlannerLoginError } from '@/lib/orgSetup/existingLogin'
import {
  LEFTOVER_LOGIN_SETUP_COPY,
  LIVE_ORG_SETUP_BODY,
  LIVE_ORG_SETUP_TITLE,
  isLiveOrgAlreadyMemberError,
} from '@/lib/orgSetup/liveOrgLookup'

export function formatSetupError(err: unknown): string {
  const code = authErrorCode(err)
  const message = errorMessageOf(err) || 'Setup failed'

  if (isChunkLoadError(err)) {
    return 'The site was just updated. Refresh this page, then press Start trial again.'
  }

  if (isTimeoutError(err) || /taking too long/i.test(message)) {
    return (
      message && message !== 'Setup failed' && !/^timeout$/i.test(message)
        ? message
        : 'Setting up your organisation is taking too long. Refresh this page, then press Start trial again. If it still sticks, try a private window so you are not on an old copy of the site.'
    )
  }

  if (isLiveOrgAlreadyMemberError(err)) {
    return `${LIVE_ORG_SETUP_TITLE}. ${LIVE_ORG_SETUP_BODY}`
  }

  if (isExistingProjectPlannerLoginError(err)) {
    return (
      'This email already has a Project Planner login. Sign in, then open Switch organisation and choose ' +
      'Set up a new organisation to pay for another firm. You stay in whichever organisation you last switched to.'
    )
  }

  if (isExistingAccountSignInError(err)) {
    return LEFTOVER_LOGIN_SETUP_COPY
  }

  if (
    code === 'auth/invalid-api-key' ||
    code === 'auth/api-key-not-valid' ||
    message.includes('api-key-not-valid') ||
    message.includes('invalid-api-key')
  ) {
    // For a developer: the NEXT_PUBLIC_FIREBASE_* values are wrong.
    return getFirebaseConfigError() || 'Signing up does not work at the moment. Please try again later, or contact info@projectplanner.us.'
  }

  // For a developer: a leftover login without a profile must write ageConfirmed, ageConfirmedAt and ageConfirmedYears on
  // users/{uid}; if it does, the published security rules are older than this website.
  if (code === 'permission-denied' || message.includes('Missing or insufficient permissions')) {
    return (
      'The server refused this step of the setup. Refresh this page, sign in with the same email and try again. ' +
      'If it still stops here, contact support.'
    )
  }

  if (
    message.includes('RESEND_API_KEY') ||
    (/resend/i.test(message) && /not configured/i.test(message))
  ) {
    return (
      'The organisation was created, but the confirmation email could not be sent. ' +
      'Tap Resend on the Check your email page.'
    )
  }

  if (message.includes('Firebase is not configured')) {
    return getFirebaseConfigError() || message
  }

  return isSdkError(err) ? plainErrorMessage(err, 'Setup failed.') : message
}
