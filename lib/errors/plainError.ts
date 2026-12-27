/**
 * What a person reads when a read, save, upload or sign-in step fails: the app's own sentence, never Firebase's
 * ("Missing or insufficient permissions.", "Firebase: Error (auth/invalid-credential).").
 *
 * An error the app throws itself (rulebook messages, `MissingDocumentError`, a refused file) keeps its words. An error
 * from the Firebase SDK gives the screen's `fallback`, and the reason where the person can act on it.
 */

import { failureMessage, NO_CONNECTION_REASON, serverErrorReason, SERVER_REFUSED_REASON } from '@/lib/canonical/serverErrorReason'

const SDK_WORDS =
  /^\[?(Firebase|FirebaseError)\b|^Missing or insufficient permissions|^PERMISSION[_ -]DENIED|^Failed to get documents? (from|because)|^Function \w+\(\) called with/i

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
  const known = serverErrorReason(codeOf(error))
  if (known) return known
  const words = error instanceof Error ? error.message : ''
  if (/client is offline/i.test(words)) return NO_CONNECTION_REASON
  return /insufficient permissions|permission[_ -]denied/i.test(words) ? SERVER_REFUSED_REASON : ''
}

/**
 * The words for a screen: the error's own when the app wrote them, else `fallback` with the reason after it. A fallback
 * in small letters stands inside another sentence ("unknown error"), so the reason takes its place and its full stop.
 */
export function plainErrorMessage(error: unknown, fallback: string): string {
  const reason = plainErrorReason(error)
  const own = error instanceof Error && reason !== '' && reason === error.message
  if (!reason || (!fallback && !own)) return fallback
  // Words the app threw itself are a whole sentence of their own.
  if (own && (!fallback || /^[A-Z]/.test(fallback))) return reason
  return failureMessage(fallback, reason)
}

/**
 * A page of one record that did not get it. A read the server refuses is a record of another company, or one that is not
 * this person's to see: it is "not found" here. Any other failure says it could not be read, never that it is not there.
 */
export function notShownMessage(error: unknown, notFound: string, couldNotLoad: string): string {
  return plainErrorReason(error) === SERVER_REFUSED_REASON ? notFound : plainErrorMessage(error, couldNotLoad)
}
