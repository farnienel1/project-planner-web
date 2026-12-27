/**
 * Rulebook 1.200.0 §36: why a read, a save, an upload or a sign-in step failed, in the app's own sentence. What the server
 * or the sign-in service says itself ("Missing or insufficient permissions.") is written for developers and is never shown.
 */
export const SERVER_REFUSED_REASON = 'The server refused it.'
export const NO_CONNECTION_REASON = 'Check your connection and try again.'
export const SIGN_IN_AGAIN_REASON = 'Sign in again, then try once more.'
export const WRONG_PASSWORD_REASON = 'The password is not right.'
export const TOO_MANY_TRIES_REASON = 'Too many tries. Wait a few minutes, then try again.'
export const LOGIN_OFF_REASON = 'This login is switched off.'

const REASONS: Readonly<Record<string, string>> = {
  'permission-denied': SERVER_REFUSED_REASON,
  unauthorized: SERVER_REFUSED_REASON,
  unavailable: NO_CONNECTION_REASON,
  'deadline-exceeded': NO_CONNECTION_REASON,
  'retry-limit-exceeded': NO_CONNECTION_REASON,
  'network-request-failed': NO_CONNECTION_REASON,
  unauthenticated: SIGN_IN_AGAIN_REASON,
  'user-token-expired': SIGN_IN_AGAIN_REASON,
  'requires-recent-login': SIGN_IN_AGAIN_REASON,
  'wrong-password': WRONG_PASSWORD_REASON,
  'invalid-credential': WRONG_PASSWORD_REASON,
  'too-many-requests': TOO_MANY_TRIES_REASON,
  'user-disabled': LOGIN_OFF_REASON,
}

/**
 * The reason for a code of Firestore, Storage, Functions or Authentication, or null for one a person can do nothing with
 * (the screen's own sentence then stands alone). Any app's spelling: "permission-denied", "PERMISSION_DENIED",
 * "auth/wrong-password", "ERROR_WRONG_PASSWORD".
 */
export function serverErrorReason(code: string | null | undefined): string | null {
  if (typeof code !== 'string') return null
  const key = code.trim().toLowerCase().replace(/_/g, '-').replace(/^[a-z]+\//, '').replace(/^error-/, '')
  return Object.prototype.hasOwnProperty.call(REASONS, key) ? REASONS[key] : null
}

/**
 * The screen's sentence with the reason after it: "Could not save this client. The server refused it." A sentence that
 * says "refused" already, or ends in "Try again.", does not say it twice. One in small letters stands inside another
 * sentence ("unknown error"): the reason takes its place and its full stop.
 */
export function failureMessage(sentence: string | null | undefined, reason: string | null | undefined): string {
  const said = sentence ?? ''
  if (!reason || !said) return said
  if (!/^[A-Z]/.test(said)) return said.endsWith('.') ? reason : reason.replace(/\.$/, '')
  if (reason === SERVER_REFUSED_REASON && /refused/i.test(said)) return said
  // "Could not save this client. Try again. Check your connection and try again." says it twice.
  const once = said.replace(/([.!?])\s+(Please )?try again\.?$/i, '$1')
  return `${/[.!?]$/.test(once) ? once : `${once}.`} ${reason}`
}
