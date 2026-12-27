/** The sign-in code page: a refused code never goes out again by itself. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { extractMfaCode } from './mfaCode'

test('a refused code, or one replaced by a new email, leaves an empty box', () => {
  // Typed behind a code still in the box, every digit reads as that old code, which is sent on its sixth digit.
  assert.equal(extractMfaCode('1234567'), '123456')
  const screen = readFileSync('components/auth/MfaVerifyScreen.tsx', 'utf8')
  const submit = screen.slice(screen.indexOf('const submit = async'), screen.indexOf('const applyCode'))
  assert.match(submit, /catch \(err\) \{[\s\S]*if \(!\(err instanceof TypeError\)\) setCode\(\(now\) => \(now === digits \? '' : now\)\)/)
  assert.match(screen, /await resendEmailMfa\(\)[^=]*setCode\(\(now\) => \(now === code \? '' : now\)\)/)
})
