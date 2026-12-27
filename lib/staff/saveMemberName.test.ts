/** The one document a manager with Operatives whose own company is another one writes for a person's name. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { memberNameSave, memberNameToSave } from './saveMemberName.ts'

const input = { organizationId: 'ORG', userId: 'person-1', firstName: ' Sam ', surname: 'Taylor', writerUserId: 'manager-1' }

test("only this company's name is written, with the fields the security rules take", () => {
  const { path, fields } = memberNameSave(input)
  assert.equal(path, 'organizations/ORG/memberNames/person-1')
  assert.deepEqual(fields, { firstName: 'Sam', surname: 'Taylor', updatedBy: 'manager-1', updatedFrom: 'web' })
})

test('a name the rulebook refuses is not written', () => {
  assert.throws(() => memberNameSave({ ...input, firstName: ' ', surname: '' }), /name/i)
  assert.throws(() => memberNameSave({ ...input, firstName: 'x'.repeat(500) }))
})

test('only the changed part of a name is saved; the other stays as the company holds it now', () => {
  const opened = { firstName: 'Sam', surname: 'Lee' }
  // A colleague changed the surname meanwhile.
  assert.deepEqual(memberNameToSave({ firstName: 'Samuel', surname: 'Lee' }, opened, { firstName: 'Sam', surname: 'Leeson' }), { firstName: 'Samuel', surname: 'Leeson' })
  assert.deepEqual(memberNameToSave({ firstName: 'Sam ', surname: 'Li' }, opened, { firstName: 'Sammy', surname: 'Lee' }), { firstName: 'Sammy', surname: 'Li' })
  // The company has no name of its own yet: both parts, as the page shows them.
  assert.deepEqual(memberNameToSave({ firstName: 'Samuel', surname: 'Lee' }, opened, null), { firstName: 'Samuel', surname: 'Lee' })
})
