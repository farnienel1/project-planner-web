/** Cross-platform contract cases for the reasons a person reads when a read, save, upload or sign-in step fails. */
import { failureMessage, serverErrorReason } from './serverErrorReason'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

const CODES = [
  'permission-denied', 'PERMISSION_DENIED', 'storage/unauthorized', 'unavailable', 'DEADLINE_EXCEEDED', 'auth/network-request-failed',
  'unauthenticated', 'ERROR_USER_TOKEN_EXPIRED', 'auth/requires-recent-login', 'auth/wrong-password', 'ERROR_WRONG_PASSWORD',
  'ERROR_INVALID_CREDENTIAL', 'auth/too-many-requests', 'ERROR_USER_DISABLED', 'internal', 'resource-exhausted', '', null,
]
const SENTENCES: [sentence: string, code: string][] = [
  ['Could not save this client', 'permission-denied'],
  ['Could not save this client. Try again.', 'unavailable'],
  ['The save was refused.', 'permission-denied'],
  ['unknown error', 'permission-denied'],
  ['Could not save this client. Try again.', 'internal'],
]

export function serverErrorReasonCases(): Case[] {
  return [
    ...CODES.map((code) => ({ function: 'serverErrorReason', name: String(code || (code === null ? 'none' : 'empty')), input: code, expected: serverErrorReason(code) })),
    ...SENTENCES.map(([sentence, code]) => ({
      function: 'failureMessage', name: `${sentence} (${code})`, input: null, args: [sentence, serverErrorReason(code)], expected: failureMessage(sentence, serverErrorReason(code)),
    })),
  ]
}
