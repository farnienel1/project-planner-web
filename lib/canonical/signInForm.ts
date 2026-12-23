/**
 * Android P12 (rulebook §14): the checks and words of the signed-out email forms (sign in, reset password), moved from
 * the iPhone (`AuthFormValidation`). They never say whether an account exists. The password itself is only required
 * here; `passwordPolicyError` is for choosing a new one.
 */
import { EMAIL_SHAPE } from './emailChange'

export const SIGN_IN_EMAIL_REQUIRED_MESSAGE = 'Please enter your email address.'
export const SIGN_IN_EMAIL_INVALID_MESSAGE = 'Please add a valid email address.'
export const SIGN_IN_PASSWORD_REQUIRED_MESSAGE = 'Please enter your password.'

const EMAIL_MAX_LENGTH = 254

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** What is wrong with the typed email (spaces around it ignored), or null. */
export function signInEmailMessage(email: unknown): string | null {
  const value = trimmed(email)
  if (!value) return SIGN_IN_EMAIL_REQUIRED_MESSAGE
  if (value.length > EMAIL_MAX_LENGTH || !EMAIL_SHAPE.test(value)) return SIGN_IN_EMAIL_INVALID_MESSAGE
  return null
}

/** Every message the phones' sign-in form shows, the email's first; empty when it may be sent. */
export function signInFormMessages(input: { email?: unknown; password?: unknown }): string[] {
  const out: string[] = []
  const email = signInEmailMessage(input?.email)
  if (email) out.push(email)
  if (!trimmed(input?.password)) out.push(SIGN_IN_PASSWORD_REQUIRED_MESSAGE)
  return out
}
