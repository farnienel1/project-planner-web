/**
 * What a person reads when a read, save, upload or sign-in step fails: the app's own sentence, never Firebase's
 * ("Missing or insufficient permissions.", "Firebase: Error (auth/invalid-credential).").
 *
 * An error the app throws itself (rulebook messages, `MissingDocumentError`, a refused file) keeps its words. An error
 * from the Firebase SDK gives the screen's `fallback`, and the reason where the person can act on it.
 */

const SDK_WORDS =
  /^\[?(Firebase|FirebaseError)\b|^Missing or insufficient permissions|^PERMISSION[_ -]DENIED|^Failed to get documents? (from|because)|^Function \w+\(\) called with/i

const REFUSED = 'The server refused it.'
const NO_CONNECTION = 'Check your connection and try again.'

const REASONS: Readonly<Record<string, string>> = {
  'permission-denied': REFUSED,
  'storage/unauthorized': REFUSED,
  'functions/permission-denied': REFUSED,
  unavailable: NO_CONNECTION,
  'deadline-exceeded': NO_CONNECTION,
  'functions/unavailable': NO_CONNECTION,
  'storage/retry-limit-exceeded': NO_CONNECTION,
  'auth/network-request-failed': NO_CONNECTION,
  unauthenticated: 'Sign in again, then try once more.',
  'storage/unauthenticated': 'Sign in again, then try once more.',
  'auth/user-token-expired': 'Sign in again, then try once more.',
  'auth/requires-recent-login': 'Sign in again, then try once more.',
  'auth/wrong-password': 'The password is not right.',
  'auth/invalid-credential': 'The password is not right.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
  'auth/user-disabled': 'This login is switched off.',
}

function codeOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code ?? '') : ''
}

/** True for an error whose words were written by the Firebase SDK, for developers. */
export function isSdkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'FirebaseError' || SDK_WORDS.test(error.message)
}

/** The reason alone, for a place inside another sentence: the app's own words or a plain one; '' when there is none. */
export function plainErrorReason(error: unknown): string {
  if (error instanceof Error && error.message && !isSdkError(error)) return error.message
  const known = REASONS[codeOf(error)]
  if (known) return known
  const words = error instanceof Error ? error.message : ''
  if (/client is offline/i.test(words)) return NO_CONNECTION
  return /insufficient permissions|permission[_ -]denied/i.test(words) ? REFUSED : ''
}

/**
 * The words for a screen: the error's own when the app wrote them, else `fallback` with the reason after it. A fallback
 * in small letters stands inside another sentence ("unknown error"), so the reason takes its place and its full stop.
 */
export function plainErrorMessage(error: unknown, fallback: string): string {
  const reason = plainErrorReason(error)
  const own = error instanceof Error && reason !== '' && reason === error.message
  if (!reason || (!fallback && !own)) return fallback
  if (!fallback) return reason
  if (!/^[A-Z]/.test(fallback)) return fallback.endsWith('.') ? reason : reason.replace(/\.$/, '')
  if (own) return reason
  if (reason === REFUSED && /refused/i.test(fallback)) return fallback
  // "Could not save this client. Try again. Check your connection and try again." says it twice.
  const said = fallback.replace(/([.!?])\s+(Please )?try again\.?$/i, '$1')
  return `${/[.!?]$/.test(said) ? said : `${said}.`} ${reason}`
}

/**
 * A page of one record that did not get it. A read the server refuses is a record of another company, or one that is not
 * this person's to see: it is "not found" here. Any other failure says it could not be read, never that it is not there.
 */
export function notShownMessage(error: unknown, notFound: string, couldNotLoad: string): string {
  return plainErrorReason(error) === REFUSED ? notFound : plainErrorMessage(error, couldNotLoad)
}
