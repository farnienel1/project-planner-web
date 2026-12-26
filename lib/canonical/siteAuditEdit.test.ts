/** Android P701, P702: who hides and changes a job's site audit, and what a change writes. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canEditSiteAudit, siteAuditDroppedItemsText, siteAuditEditError, siteAuditEditFields, siteAuditVisibilityToSave } from './siteAuditEdit.ts'
import { AUDIT_EDITS, LEVELS, OPENED_AUDIT, OPENED_ITEMS, OPENED_UNTITLED, PHOTO_EDITS, STORED_AUDIT, STORED_WITH_PHOTOS, VIEWERS } from './siteAuditEdit.samples.ts'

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
  assert.equal(error('every item taken off'), 'Add at least one photo.')
  assert.equal(siteAuditEditError({ opened: { ...OPENED_AUDIT, items: [] }, next: { ...OPENED_AUDIT, customTitle: 'South stairs', items: [] } }), null)
  assert.equal(siteAuditEditError({ opened: OPENED_UNTITLED, next: { ...OPENED_UNTITLED, customTitle: 'South stairs' } }), null)
  assert.equal(siteAuditEditError({ opened: OPENED_UNTITLED, next: { ...OPENED_UNTITLED, items: [OPENED_UNTITLED.items[0], { ...OPENED_UNTITLED.items[1], title: '' }] } }), 'Each photo needs a title before the audit can be saved.')
})

test('P836: with the items as opened and as they stand now, the whole list to store is given', () => {
  const answer = (name: keyof typeof PHOTO_EDITS) => {
    const { itemsNow, stored = STORED_WITH_PHOTOS } = PHOTO_EDITS[name]
    return siteAuditEditFields({ auditId: 'audit-1', stored, opened: OPENED_AUDIT, next: OPENED_AUDIT, user: manager, itemsOpened: OPENED_ITEMS, itemsNow })
  }
  const items = (name: keyof typeof PHOTO_EDITS) => answer(name).fields.items as Array<Record<string, unknown>>
  const [first, second, third] = STORED_WITH_PHOTOS.items
  const again = { imageURL: 'https://photos.test/1-again.jpg', imageCapturedAt: '2026-12-22T10:30:00.000Z' }
  assert.deepEqual(answer('nothing changed'), { fields: {}, dateKey: null, droppedItemIds: [] })
  assert.deepEqual(items('one item added'), [first, second, third, { ...PHOTO_EDITS['one item added'].itemsNow[2], title: 'Missing sign' }], 'what a colleague added and wrote stays')
  assert.deepEqual(items('one item added, and the save tried again after it was stored'), items('one item added'), 'a retry adds nothing twice')
  assert.deepEqual(items('one item taken off'), [second, third])
  assert.deepEqual(items('one photo taken again'), [{ ...first, ...again }, second, third], 'fields no form shows stay')
  assert.deepEqual(items('one photo taken again, and a colleague did too')[0], { ...first, ...again }, 'this person\'s photo wins')
  assert.deepEqual(items('one photo not uploaded yet')[0], { ...first, comments: 'Tightened today' }, 'a photo is never emptied')
  const deleted = answer('one photo taken again, its item deleted by a colleague')
  assert.deepEqual([deleted.fields.items, deleted.droppedItemIds], [[second, third], ['i-1']], 'it stays deleted, and is named')
  assert.deepEqual(answer('an item nobody here changed, deleted by a colleague').droppedItemIds, [], 'no change of this person is lost')
})

test('174: a change that would leave the stored audit without a photo is refused; an audit stored without one is not', () => {
  const input = { auditId: 'audit-1', opened: OPENED_AUDIT, next: OPENED_AUDIT, user: manager, itemsOpened: OPENED_ITEMS, itemsNow: [OPENED_ITEMS[1]] }
  const colleagueTookTheOther = { ...STORED_WITH_PHOTOS, items: STORED_WITH_PHOTOS.items.slice(0, 1) }
  assert.equal(siteAuditEditFields({ ...input, stored: colleagueTookTheOther }).error, 'Add at least one photo.')
  assert.equal('error' in siteAuditEditFields({ ...input, stored: STORED_WITH_PHOTOS }), false)
  assert.equal('error' in siteAuditEditFields({ ...input, stored: { ...STORED_WITH_PHOTOS, items: [] } }), false)
})

test('P836: without both new inputs the answer is as before, with no new field', () => {
  const input = { auditId: 'audit-1', stored: STORED_WITH_PHOTOS, opened: OPENED_AUDIT, next: AUDIT_EDITS['the text of one photo'], user: manager }
  const before = siteAuditEditFields(input)
  assert.deepEqual(Object.keys(before), ['fields', 'dateKey'])
  assert.deepEqual(siteAuditEditFields({ ...input, itemsNow: [] }), before, 'one without the other is not read')
  assert.deepEqual(siteAuditEditFields({ ...input, itemsOpened: OPENED_ITEMS }), before)
})

test('P836: the words for an item somebody else took off', () => {
  assert.equal(siteAuditDroppedItemsText([]), null)
  assert.match(siteAuditDroppedItemsText(['i-1'])!, /^Somebody else took off an item you changed/)
  assert.match(siteAuditDroppedItemsText(['i-1', 'i-2'])!, /2 items/)
})
