import assert from 'node:assert/strict'
import test from 'node:test'
import { failureMessage, serverErrorReason } from '.'

test('1.200.0 a code of the server in any app\'s spelling gives the same plain reason', () => {
  for (const code of ['permission-denied', 'PERMISSION_DENIED', 'functions/permission-denied', 'storage/unauthorized']) assert.equal(serverErrorReason(code), 'The server refused it.', code)
  for (const code of ['unavailable', 'DEADLINE_EXCEEDED', 'storage/retry-limit-exceeded', 'ERROR_NETWORK_REQUEST_FAILED']) assert.equal(serverErrorReason(code), 'Check your connection and try again.', code)
  for (const code of ['auth/wrong-password', 'ERROR_WRONG_PASSWORD', 'ERROR_INVALID_CREDENTIAL']) assert.equal(serverErrorReason(code), 'The password is not right.', code)
  for (const code of ['UNAUTHENTICATED', 'auth/user-token-expired', 'ERROR_REQUIRES_RECENT_LOGIN']) assert.equal(serverErrorReason(code), 'Sign in again, then try once more.', code)
  for (const code of ['internal', 'auth/unauthorized-domain', 'constructor', '', null, undefined]) assert.equal(serverErrorReason(code), null, String(code))
})

test('1.200.0 the reason stands after the screen\'s sentence, once', () => {
  assert.equal(failureMessage('Could not save this client', 'The server refused it.'), 'Could not save this client. The server refused it.')
  assert.equal(failureMessage('Could not save this client. Please try again.', 'Check your connection and try again.'), 'Could not save this client. Check your connection and try again.')
  assert.equal(failureMessage('The save was refused.', 'The server refused it.'), 'The save was refused.')
  assert.equal(failureMessage('unknown error', 'The server refused it.'), 'The server refused it')
  assert.equal(failureMessage('Could not save. Try again.', null), 'Could not save. Try again.')
  assert.equal(failureMessage('', 'The server refused it.'), '')
})
