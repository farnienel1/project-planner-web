import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, beforeEach, test } from 'node:test'

/**
 * Sign out leaves a mark in the browser (`pp.signedOut`), and the watcher in the sign-in store signs out every login
 * that appears while it is there. An invitation accepted, or a company set up, in that browser makes a login away from
 * the sign-in page, and was signed out again at once. The real store with its watcher, the real Firebase login library
 * and the real functions run here; only the login server is a stand-in on a local port.
 */
const MARK = 'pp.signedOut'

function storage() {
  const kept = new Map<string, string>()
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, String(value)),
    removeItem: (key: string) => void kept.delete(key),
    clear: () => kept.clear(),
  }
}
const localStorage = storage()

const PASSWORDS: Record<string, string> = { 'has-login@test.com': 'their-password' }
const loginServer = createServer((request, response) => {
  let raw = ''
  request.on('data', (chunk) => (raw += chunk))
  request.on('end', async () => {
    const url = String(request.url)
    const body = JSON.parse(raw || '{}') as Record<string, string>
    const answer = (status: number, content: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(content))
    }
    const refuse = (message: string) => answer(400, { error: { code: 400, message } })
    if (url.includes('accounts:lookup')) return answer(200, { users: [{ localId: 'uid', email: 'x@test.com', providerUserInfo: [] }] })
    const existing = PASSWORDS[body.email]
    if (url.includes('accounts:signUp') && existing) return refuse('EMAIL_EXISTS')
    if (url.includes('accounts:signInWithPassword') && (!existing || existing !== body.password)) return refuse('INVALID_LOGIN_CREDENTIALS')
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const now = Math.floor(Date.now() / 1000)
    const idToken = `${part({ alg: 'none' })}.${part({ sub: 'uid', user_id: 'uid', iat: now, exp: now + 3600 })}.`
    answer(200, { localId: 'uid', email: body.email, idToken, refreshToken: 'r', expiresIn: '3600' })
  })
})

let auth: import('firebase/auth').Auth
let endFirestore: () => Promise<void>
let logInFor: { invitation: (email: string, password: string) => Promise<unknown>; company: (email: string, password: string) => Promise<unknown> }
let lift: typeof import('./mfa/mfaClient').withSignedOutFlagLifted

before(async () => {
  // The store and the database library report over and over that there is no database here.
  console.error = console.warn = () => undefined
  // The store keeps trying to load a profile that is not there; its long waits must not keep this file running.
  const realSetTimeout = globalThis.setTimeout
  globalThis.setTimeout = ((run: () => void, ms?: number) => {
    const timer = realSetTimeout(run, ms)
    return (ms ?? 0) >= 1000 ? timer.unref() : timer
  }) as typeof setTimeout
  await new Promise<void>((resolve) => loginServer.listen(0, '127.0.0.1', resolve))
  Object.assign(process.env, {
    NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-api-key-for-this-test',
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'localhost',
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-signed-out-mark',
    NEXT_PUBLIC_FIREBASE_APP_ID: 'demo',
    NEXT_PUBLIC_USE_EMULATORS: '1',
    NEXT_PUBLIC_AUTH_EMULATOR_URL: `http://127.0.0.1:${(loginServer.address() as AddressInfo).port}`,
    // Nothing listens there: only the login is tested.
    NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: '127.0.0.1:1',
  })
  Object.assign(globalThis, {
    window: { localStorage, sessionStorage: storage(), addEventListener: () => undefined, dispatchEvent: () => true, setTimeout: () => 0, clearTimeout: () => undefined },
  })
  await import('../stores/authStore')
  const { getFirebaseAuth, getFirebaseDb } = await import('../firebase/ensureFirebase')
  const { logInForInvitation } = await import('../invites/completeInviteSetup')
  const { resolveAuthUserIdForOrgSetup } = await import('../orgSetup/resolveAuthForOrgSetup')
  const { terminate } = await import('firebase/firestore')
  auth = getFirebaseAuth()
  endFirestore = () => terminate(getFirebaseDb())
  logInFor = { invitation: logInForInvitation, company: resolveAuthUserIdForOrgSetup }
  lift = (await import('./mfa/mfaClient')).withSignedOutFlagLifted
})

after(async () => {
  await endFirestore()
  loginServer.closeAllConnections()
  loginServer.close()
})

beforeEach(async () => {
  localStorage.removeItem(MARK)
  await auth.signOut()
})

/** The watcher signs out on its own time: give it more than it needs. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 200))

for (const [what, email, password] of [
  ['somebody new', 'new-person@test.com', 'a-new-password'],
  ['somebody who has an account already', 'has-login@test.com', 'their-password'],
] as const) {
  for (const way of ['invitation', 'company'] as const) {
    test(`signed out in this browser, then ${way === 'company' ? 'a new company' : 'an invitation'} for ${what}: they stay signed in`, async () => {
      localStorage.setItem(MARK, '1')
      await logInFor[way](email, password)
      await settle()
      assert.equal(auth.currentUser?.uid, 'uid')
      assert.equal(localStorage.getItem(MARK), null)
    })
  }
}

test('a tab nobody touched for longer than half an hour does not sign the new login out', async () => {
  const { clearWebIdleActivity, noteWebIdleActivity, readWebIdleLastActivity, webIdleSignOutDue } = await import('./webIdleSession')
  const due = () => webIdleSignOutDue({ now: Date.now(), lastActivityAt: readWebIdleLastActivity(), signedIn: true, mfaPending: false })
  clearWebIdleActivity()
  noteWebIdleActivity(Date.now() - 40 * 60 * 1000)
  assert.equal(due(), true)
  localStorage.setItem(MARK, '1')
  await logInFor.company('has-login@test.com', 'their-password')
  await settle()
  assert.equal(auth.currentUser?.uid, 'uid')
  assert.equal(due(), false)
})

test('an attempt that makes no login leaves the browser signed out', async () => {
  localStorage.setItem(MARK, '1')
  await assert.rejects(logInFor.invitation('has-login@test.com', 'not-their-password'))
  await assert.rejects(logInFor.company('has-login@test.com', 'not-their-password'))
  await settle()
  assert.equal(auth.currentUser, null)
  assert.equal(localStorage.getItem(MARK), '1')
})

test('a browser nobody signed out in gets no mark from an attempt that fails', async () => {
  await assert.rejects(logInFor.invitation('has-login@test.com', 'not-their-password'))
  assert.equal(localStorage.getItem(MARK), null)
})

test('a login that takes too long may still arrive, so the mark does not come back', async () => {
  const { TimeoutError } = await import('../client/withTimeout')
  localStorage.setItem(MARK, '1')
  await assert.rejects(lift(async () => Promise.reject(new TimeoutError('too long'))))
  assert.equal(localStorage.getItem(MARK), null)
})
