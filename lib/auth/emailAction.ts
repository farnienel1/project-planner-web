import { plainErrorMessage, plainErrorReason } from '@/lib/errors/plainError'
import { isPlatformOwnerEmail } from '@/lib/platform/owner'
import { passwordMinLength } from '@/lib/canonical/passwordPolicy'

export const EMAIL_ACTION_MODES = ['resetPassword', 'verifyEmail', 'verifyAndChangeEmail', 'recoverEmail', 'signIn'] as const
export type EmailActionMode = (typeof EMAIL_ACTION_MODES)[number]

export type ParsedEmailAction = {
  mode: EmailActionMode | null
  oobCode: string
  continueUrl: string
}

export function parseEmailActionSearch(search: { get(name: string): string | null }): ParsedEmailAction {
  const modeRaw = (search.get('mode') || '').trim()
  const mode = EMAIL_ACTION_MODES.includes(modeRaw as EmailActionMode) ? (modeRaw as EmailActionMode) : null
  return {
    mode,
    oobCode: (search.get('oobCode') || search.get('oobcode') || '').trim(),
    continueUrl: (search.get('continueUrl') || search.get('continueurl') || '').trim(),
  }
}

/**
 * A verify / confirm-new-email / undo-email-change link the action page applies with `applyActionCode`
 * (17 Nov: the branded verify and change emails, and Firebase's own revert notice, land on /auth/action).
 */
export function isApplyEmailAction(action: ParsedEmailAction): boolean {
  return (
    (action.mode === 'verifyEmail' || action.mode === 'verifyAndChangeEmail' || action.mode === 'recoverEmail') &&
    action.oobCode.length > 0
  )
}

export function isPasswordResetAction(action: ParsedEmailAction): boolean {
  return action.mode === 'resetPassword' && action.oobCode.length > 0
}

export function loginPathForResetEmail(email: string): '/developer-login' | '/login' {
  return isPlatformOwnerEmail(email) ? '/developer-login' : '/login'
}

/** Canonical `passwordMinLength`: the developer (platform owner) account needs 10, everyone else 8. */
export function minPasswordLengthForEmail(email: string): number {
  return passwordMinLength({ developerAccount: loginPathForResetEmail(email) === '/developer-login' })
}

export function formatPasswordResetError(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : ''
  const message = error instanceof Error ? error.message : ''
  if (code === 'auth/expired-action-code' || /expired/i.test(message)) {
    return 'This reset link has expired. Request a new one from the sign-in page.'
  }
  if (code === 'auth/invalid-action-code' || /invalid-action-code/i.test(message)) {
    return 'This reset link is invalid or has already been used. Request a new one from the sign-in page.'
  }
  if (code === 'auth/weak-password' || /weak-password/i.test(message)) {
    return 'Choose a stronger password (at least 8 characters).'
  }
  return plainErrorReason(error)
    ? plainErrorMessage(error, 'Could not update the password.')
    : 'Could not update the password. Request a new reset link and try again.'
}

const HANDLED_EMAIL_ACTION_PATHS = new Set(['/auth/action', '/reset-password'])

export function normalizeEmailActionPathname(pathname: string): string {
  if (!pathname) return '/'
  const trimmed = pathname.replace(/\/+$/, '')
  return trimmed || '/'
}

export function emailActionRecoveryHref(pathname: string, search: string): string | null {
  const path = normalizeEmailActionPathname(pathname)
  const query = search.startsWith('?') ? search : search ? `?${search}` : ''
  const action = parseEmailActionSearch(new URLSearchParams(query.startsWith('?') ? query.slice(1) : query))
  if (!action.oobCode) return null
  if (HANDLED_EMAIL_ACTION_PATHS.has(path)) return null
  return `/auth/action${query}`
}

/** Runs in <head> before React hydrates. Firebase links keep /__/auth/action in the URL. */
export const EMAIL_ACTION_BOOT_SCRIPT =
  "(function(){try{var p=(location.pathname||'/').replace(/\\/+$/,'')||'/';var s=location.search||'';if(!/[?&]oobCode=/i.test(s))return;if(p==='/auth/action'||p==='/reset-password')return;location.replace('/auth/action'+s+location.hash)}catch(e){}})();"
