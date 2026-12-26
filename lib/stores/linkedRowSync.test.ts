import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const store = read('./userStore.ts')
const settings = read('../../components/settings/SettingsScreen.tsx')
const editUser = read('../../components/users/EditUserProfile.tsx')
const manageUsers = read('../../components/users/ManageUsersScreen.tsx')
const payload = read('../firebase/userPayload.ts')

test('1.113.0: syncLinkedOperative finds the row and its fields through the rulebook only', () => {
  const fn = store.slice(store.indexOf('const copyProfileOntoOperativeRow'), store.indexOf('export const useUserStore'))
  assert.match(fn, /linkedRosterRowFor\(\{/)
  assert.match(fn, /linkedRosterRowProfileFields\(\{\s*user,\s*row: stored\.data\(\),\s*actor,\s*privatePay: privatePayFor\(organizationId\),\s*organizationId,\s*homeOrganizationId,\s*previousMobile: options\?\.previousMobile,\s*\}\)/)
  // 1.191.0: the status here goes on the entries through `staffRowsActiveWrites` alone.
  assert.doesNotMatch(fn, /activeHere/)
  // An edit of the row: a missing row is never created.
  assert.match(fn, /if \(!stored\.exists\(\)\) return/)
  assert.doesNotMatch(fn, /savePartialDocument|operativeRecordForUser/)
})

test('1.113.0: the local field list is gone', () => {
  assert.doesNotMatch(payload, /linkedOperativeSyncPayload/)
  assert.doesNotMatch(store, /linkedOperativeSyncPayload/)
})

test('1.179.0: an Operatives entry is saved only after the save of its account was not refused', () => {
  const form = read('../../components/operatives/OperativeForm.tsx')
  const [refusal, entry, account] = ['await prepareSaveUser(account,', 'await saveOperative(', 'await saveUser('].map((call) => form.indexOf(call))
  assert.ok(refusal > 0 && refusal < entry && entry < account)
})

test('1.113.0: Edit User copies as staff with the organisation roster', () => {
  const calls = editUser.match(/syncLinkedOperative\([^)]*\)/g) || []
  assert.equal(calls.length, 2)
  for (const call of calls) assert.match(call, /\{ actor: 'staff', roster: rosterDocs, previousEmail: (?:previous|storedBefore)\.email, (previousMobile: storedBefore\?\.mobileNumber, )?activeHere: (activeChanged \? toSave\.isActive !== false : undefined|next), opened: storedBefore(?: \?\? previous)? \}/)
})

test('1.113.0: My Profile copies the saved name and phone onto the person own row as self', () => {
  // Only the box that was changed (point 43): the other one may hold an older value than the one stored.
  const copy = settings.slice(settings.indexOf('syncLinkedOperative('), settings.indexOf("{ actor: 'self',"))
  assert.match(copy, /organization\.id,\s*\{\s*\.\.\.sessionUser,/)
  assert.match(copy, /nameChanged \? \{ firstName: firstName\.trim\(\), surname: surname\.trim\(\) \} : \{\}/)
  assert.match(copy, /mobileChanged \? \{ mobileNumber: mobile\.trim\(\) \} : \{\}/)
  assert.match(settings, /\{ actor: 'self', previousMobile: before\.mobile \}/)
  // The copy runs only when the profile changed, and a failure never undoes the saved profile.
  assert.match(settings, /if \(profileChanged && organization\?\.id\) \{/)
  assert.match(settings, /if \(rowCopyError\) setError\(rowCopyError\)/)
})

test('1.113.0: the Operatives search reads the phone with personPhone (profile first)', () => {
  assert.match(manageUsers, /phoneMap\[row\.id\] = personPhone\(\{ user: row, row: op \}\)/)
  assert.doesNotMatch(manageUsers, /op\?\.phone \|\| row\.mobileNumber/)
})

test('review of #522: a self copy matches the row on the signed-in Auth email, lower-cased', () => {
  assert.match(store, /const signedInEmail = actor === 'self' \? \(auth\?\.currentUser\?\.email \?\? ''\)\.trim\(\)\.toLowerCase\(\) : null/)
  assert.match(store, /\s+signedInEmail,\n/)
})

test('review of #530: a staff or self copy passes the organisation email claims', () => {
  const fn = store.slice(store.indexOf('const copyProfileOntoOperativeRow'), store.indexOf('export const useUserStore'))
  assert.match(fn, /const emailClaims = await linkedRowEmailClaims\(organizationId, \[signedInEmail, user\.email, options\?\.previousEmail, \.\.\.onEntries\]\)/)
  assert.match(fn, /\n\s+emailClaims,\n/)
  assert.match(store, /doc\(db, 'organizations', organizationId, 'userEmails', email\)/)
})
