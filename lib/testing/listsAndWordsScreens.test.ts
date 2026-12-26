/** Points 129 to 151 (26 December): the screens read the shared answer, not one of their own. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

test('point 137: "Photos" on a job’s site audits counts the items with a photo', () => {
  const page = source('components/projects/features/ProjectSiteAuditSection.tsx')
  assert.match(page, /const photoCount = stats\.photoCount\n/)
  assert.doesNotMatch(page, /stats\.itemCount/)
})

test('point 130: neither page passes Super Admin on at one press', () => {
  assert.match(source('components/users/EditUserProfile.tsx'), /onClick=\{\(\) => setTransferChoiceId\(person\.id\)\}/)
  assert.doesNotMatch(source('components/settings/DeleteAccountDialog.tsx'), /handOver\(row/)
})

test('point 142: Sign in shows every problem at once, so the button can be pressed with something missing', () => {
  const text = source('components/auth/LoginBrandScreen.tsx')
  assert.match(text, /signInFormMessages\(\{ email, password \}\)/)
  assert.match(text, /<form noValidate/)
  assert.match(text, /disabled=\{submitting\}/)
})
