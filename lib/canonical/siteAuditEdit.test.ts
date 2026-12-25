/** Android P701, P702: who hides and changes a job's site audit, and what a change writes. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canEditSiteAudit, siteAuditEditError, siteAuditEditFields, siteAuditVisibilityToSave } from './siteAuditEdit.ts'
import { AUDIT_EDITS, LEVELS, OPENED_AUDIT, OPENED_UNTITLED, STORED_AUDIT, VIEWERS } from './siteAuditEdit.samples.ts'

const { admin, manager, operative } = LEVELS

test('P701: only admins and managers hide an audit; an operative\'s new one is visible, a saved one keeps its setting', () => {
  for (const user of [admin, manager]) for (const chosen of [true, false]) assert.equal(siteAuditVisibilityToSave({ user, chosen }), chosen)
  for (const user of [operative, null])
    for (const chosen of [true, false]) assert.deepEqual([null, true, false].map((stored) => siteAuditVisibilityToSave({ user, chosen, stored })), [true, true, false])
})

test('P702: admins, managers and the author change a saved audit; an earlier id counts in the person\'s own company only', () => {
  const may = (user: unknown) => Object.fromEntries(Object.entries(VIEWERS).map(([name, viewer]) => [name, canEditSiteAudit({ createdByUserId: 'u-1' }, { user, ...viewer })]))
  for (const user of [admin, manager]) assert.ok(Object.values(may(user)).every(Boolean))
  assert.deepEqual(may(operative), {
    'the author': true,
    'somebody else': false,
    'the author, under an earlier id': true,
    'the author, whose own company is another one': true,
    'an earlier id, own company another one': false,
    'an earlier id, own company not known': true,
  })
  for (const createdByUserId of ['', null]) assert.equal(canEditSiteAudit({ createdByUserId }, { user: operative, userId: '', earlierIds: ['', null] }), false)
  assert.equal(canEditSiteAudit({ createdByUserId: 'u-1' }, { user: null, userId: 'u-1' }), false)
})

test('P702: only what was changed is written, over the audit as it is stored now', () => {
  const change = (name: keyof typeof AUDIT_EDITS, stored: Record<string, unknown> = STORED_AUDIT) => siteAuditEditFields({ auditId: 'audit-1', stored, opened: OPENED_AUDIT, next: AUDIT_EDITS[name], user: manager })
  assert.deepEqual(change('nothing changed'), { fields: {}, dateKey: null })
  assert.deepEqual(change('the title and the day'), { fields: { customTitle: 'South stairs' }, dateKey: '2026-12-22' })
  const items = change('the text of one photo').fields.items as Array<Record<string, unknown>>
  assert.deepEqual(items[0], { ...STORED_AUDIT.items[0], comments: 'Tightened today' }, 'the photo and its time stay')
  assert.deepEqual(items[1], STORED_AUDIT.items[1], 'a colleague\'s change to the other photo stays')
  // The changed photo was taken off meanwhile: it does not come back.
  assert.deepEqual(change('the text of one photo', { ...STORED_AUDIT, items: [STORED_AUDIT.items[1]] }).fields.items, [STORED_AUDIT.items[1]])
})

test('P702: what cannot be saved; a photo stored without a title does not hold up another change', () => {
  const error = (name: keyof typeof AUDIT_EDITS) => siteAuditEditError({ opened: OPENED_AUDIT, next: AUDIT_EDITS[name] })
  assert.deepEqual([error('a photo with its title taken out'), error('a day that does not exist'), error('a text emptied')], ['Each photo needs a title before the audit can be saved.', 'Enter a valid audit date.', null])
  assert.equal(siteAuditEditError({ opened: OPENED_UNTITLED, next: { ...OPENED_UNTITLED, customTitle: 'South stairs' } }), null)
  assert.equal(siteAuditEditError({ opened: OPENED_UNTITLED, next: { ...OPENED_UNTITLED, items: [OPENED_UNTITLED.items[0], { ...OPENED_UNTITLED.items[1], title: '' }] } }), 'Each photo needs a title before the audit can be saved.')
})
