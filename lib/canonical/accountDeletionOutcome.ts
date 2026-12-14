/**
 * Rulebook 1.124.0 §11 (Android P48, owner go-ahead 14 Dec): what an app shows for each answer of
 * `POST /api/account/delete` (web `app/api/account/delete/route.ts`). Before 1.124.0 this lived in iOS Swift
 * (`AccountDeletionClient.interpret`). The request: JSON `{ confirmation: "DELETE", password, companyNames?: { orgId:
 * typed name } }` with the signed-in Firebase ID token as a Bearer header; no redirects followed; give up after 20 s
 * (`ACCOUNT_DELETION_TIMEOUT_MESSAGE`).
 */

export const ACCOUNT_DELETION_TIMEOUT_SECONDS = 20
export const ACCOUNT_DELETION_GENERIC_MESSAGE = 'The account could not be deleted.'
export const ACCOUNT_DELETION_TIMEOUT_MESSAGE = 'The delete timed out. Try again.'
export const ACCOUNT_DELETION_PASSWORD_REJECTED_MESSAGE = 'That password was not accepted.'
export const ACCOUNT_DELETION_SIGN_IN_AGAIN_MESSAGE = 'You need to sign in again.'
export const ACCOUNT_DELETION_TRY_LATER_MESSAGE = 'Try again later.'
export const ACCOUNT_DELETION_NOT_COMPLETED_MESSAGE = 'The delete could not be completed.'
export const ACCOUNT_DELETION_NOT_ACCEPTED_MESSAGE = 'That request was not accepted.'
export const ACCOUNT_DELETION_CONFIRM_MESSAGE = 'Type DELETE and enter your current password.'

export type AccountDeletionOutcome =
  | { kind: 'deleted' }
  | { kind: 'error'; message: string; ambiguous: boolean }
  | { kind: 'handoverRequired'; message: string; organizationId: string | null; organizationName: string | null }
  | { kind: 'companyNamesRequired'; message: string; organizations: { organizationId: string; organizationName: string }[] }

const WRONG_PASSWORD_CODES = ['wrong_password', 'password_incorrect', 'incorrect_password', 'invalid_password']
const SESSION_CODES = ['sign_in_required', 'signin_required', 'unauthenticated', 'session_expired', 'auth_required']

const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/**
 * The outcome for one response (`status`, parsed JSON `body` or null). `passwordConfirmedLocally`: the app checked the
 * password with Firebase Auth before sending, so a server "wrong password" is then not the person's fault. `ambiguous`
 * outcomes (a refused password, a 502, the generic message): the app checks whether the account still exists and, if
 * it is gone, treats it as deleted and signs out.
 */
export function accountDeletionOutcome(input: {
  status: number
  body?: Record<string, unknown> | null
  passwordConfirmedLocally?: boolean
  /** False when no signed-in token could be attached (a 401 then means sign in again). Default true. */
  bearerTokenAttached?: boolean
}): AccountDeletionOutcome {
  const status = Number(input?.status)
  const body = input?.body && typeof input.body === 'object' ? input.body : {}
  const error = str(body.error)
  const code = str(body.code).toLowerCase()
  const err = (message: string, ambiguous = message === ACCOUNT_DELETION_GENERIC_MESSAGE): AccountDeletionOutcome => ({
    kind: 'error',
    message,
    ambiguous,
  })
  if (status === 200) return body.ok === true ? { kind: 'deleted' } : err(error || ACCOUNT_DELETION_GENERIC_MESSAGE)
  if (status === 400) return err(error || ACCOUNT_DELETION_NOT_ACCEPTED_MESSAGE)
  if (status === 401) {
    const lowerError = error.toLowerCase().replace(/\.$/, '')
    if (WRONG_PASSWORD_CODES.includes(code) || lowerError === 'password is incorrect') {
      return input?.passwordConfirmedLocally ? err(ACCOUNT_DELETION_GENERIC_MESSAGE) : err(ACCOUNT_DELETION_PASSWORD_REJECTED_MESSAGE, true)
    }
    if (SESSION_CODES.includes(code) || lowerError === 'sign in required' || !error) {
      return input?.bearerTokenAttached === false && !input?.passwordConfirmedLocally
        ? err(ACCOUNT_DELETION_SIGN_IN_AGAIN_MESSAGE, false)
        : err(ACCOUNT_DELETION_GENERIC_MESSAGE)
    }
    return err(error)
  }
  if (status === 403) return err(error || 'info@projectplanner.us cannot delete this account.')
  if (status === 409 && code === 'handover_required') {
    return {
      kind: 'handoverRequired',
      message: error || 'You are the super admin. Make another admin the super admin before you delete your account.',
      organizationId: str(body.orgId) || null,
      organizationName: str(body.orgName) || null,
    }
  }
  if (status === 409 && code === 'company_delete_required') {
    const orgs = Array.isArray(body.orgs) ? body.orgs : []
    return {
      kind: 'companyNamesRequired',
      message:
        error ||
        'You are the only member of this organisation. Deleting your account also deletes the organisation. Type the company name and DELETE to confirm.',
      organizations: orgs
        .map((row) => (row && typeof row === 'object' ? (row as Record<string, unknown>) : {}))
        .map((row) => ({ organizationId: str(row.orgId), organizationName: str(row.orgName) }))
        .filter((row) => row.organizationId),
    }
  }
  if (status === 409) return err(error || ACCOUNT_DELETION_GENERIC_MESSAGE)
  if (status === 429) return err(ACCOUNT_DELETION_TRY_LATER_MESSAGE)
  if (status === 501) return err(ACCOUNT_DELETION_NOT_COMPLETED_MESSAGE)
  if (status === 502) return err(error || ACCOUNT_DELETION_GENERIC_MESSAGE, true)
  return err(error || ACCOUNT_DELETION_GENERIC_MESSAGE)
}
