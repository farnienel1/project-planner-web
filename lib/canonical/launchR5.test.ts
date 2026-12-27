// Rulebook 1.147.0 (Android launch P79, P402–P405, P150, P165, P282, P285).
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import * as R from './index.ts'

const AT = Date.parse('2026-12-23T09:00:00Z')

test('P402: a one-off recipient needs an address with an @; with no name the app asks for one', () => {
  assert.deepEqual(R.materialOneOffRecipient(' Pat Hall ', ' Pat@Site.test '), { name: 'Pat Hall', email: 'Pat@Site.test' })
  assert.equal(R.materialOneOffRecipient('', 'pat@site.test'), null)
  assert.equal(R.materialOneOffRecipient('Pat', 'pat.site.test'), null)
  assert.equal(R.materialOneOffNeedsName('', 'pat@site.test'), true)
  assert.equal(R.materialOneOffNeedsName('Pat', 'pat@site.test'), false)
  assert.equal(R.materialOneOffNeedsName('', 'pat'), false)
})

test('P403: one email key for the recipient check, the contact key and "already added"', () => {
  assert.equal(R.materialRecipientEmailKey(' Pat@Site.TEST '), 'pat@site.test')
  assert.equal(R.materialRecipientEmailKey(undefined), '')
  assert.equal(R.materialRecipientAdded([{ email: 'pat@site.test' }], 'PAT@SITE.TEST'), true)
  assert.equal(R.materialRecipientAdded([{ email: '' }], ''), false)
})

test('P404: the send record and the status write name their instants, and agree with the builders the iPhone calls', () => {
  const input = {
    id: 'S1', projectId: 'P1', requestType: 'order' as const, sentAt: AT, sentBy: 'Pat Hall', materialsDate: AT + 1, deliveryRequiredAt: AT + 2,
    recipients: [{ name: 'Sam', email: 'sam@w.test', wholesalerName: 'W' }],
    lines: [{ materialId: 'M1', name: 'Cable', quantity: 2, unit: 'Drum' }],
  }
  const order = R.materialSendRecordCreateDocument(input as never)!
  assert.equal(order.documentId, 'S1')
  assert.deepEqual([...order.timestampFields].sort(), ['deliveryRequiredAt', 'materialsDate', 'sentAt'])
  for (const field of order.timestampFields) assert.equal(typeof order.set[field], 'number')
  assert.deepEqual(order.set, R.materialSendRecordCreateFields(input as never))
  const quote = R.materialSendRecordCreateDocument({ ...input, requestType: 'quote' } as never)!
  assert.equal(quote.timestampFields.includes('deliveryRequiredAt'), false)
  assert.equal(R.materialSendRecordCreateDocument({ ...input, sentAt: Number.NaN } as never), null)

  const update = R.materialSendStatusUpdate('draft', 'quote', AT)!
  assert.deepEqual(update.set, { ...R.materialSendStatusWriteFields('draft', 'quote'), lastSentAt: AT })
  assert.deepEqual(update.timestampFields, ['lastSentAt'])
  assert.equal(R.materialSendStatusUpdate('ordered', 'quote', AT)!.set.status, 'ordered')
})

test('P405: a dropped line is tried again twice, an unconfirmed send once, and never without the request id', () => {
  const step = (failure: string, retriesSoFar = 0, extra: object = {}) =>
    R.materialSendRetryStep({ failure, isOnline: true, retriesSoFar, hasRequestId: true, ...extra } as never)
  assert.deepEqual(step('connection', 0), { action: 'retry', afterSeconds: 0.5 })
  assert.deepEqual(step('connection', 1), { action: 'retry', afterSeconds: 1.5 })
  assert.equal(step('connection', 2).action, 'stop')
  assert.equal(step('unconfirmed', 0).action, 'retry')
  assert.equal(step('unconfirmed', 1).action, 'stop')
  for (const failure of ['stillSending', 'refused']) assert.equal(step(failure).action, 'stop')
  for (const failure of ['connection', 'unconfirmed']) {
    assert.equal(step(failure, 0, { hasRequestId: false }).action, 'stop')
    assert.equal(step(failure, 0, { isOnline: false }).action, 'stop')
  }
  assert.equal(R.materialSendFailureMessage('Missing or insufficient permissions.'), R.MATERIAL_SEND_NOT_ALLOWED_MESSAGE)
  assert.equal(R.materialSendFailureMessage('Job not found.'), 'Job not found.')
})

test('P150: a queued item waits 1, 2, 5 then 10 minutes, and never less for a bad count', () => {
  assert.deepEqual([...R.OFFLINE_RETRY_DELAYS_SECONDS], [60, 120, 300, 600])
  assert.equal(R.offlineRetryDelaySeconds(50), 600)
  assert.ok(R.offlineRetryDelaySeconds(Number.NaN) >= 60)
})

test('P282 and P285: the creator is the Super Admin on Edit user; only operatives and managers need a trade', () => {
  const target = (person: object, options: object = {}) => R.editUserAccess(null, person as never, options as never).targetIsSuperAdmin
  assert.equal(target({ id: 'f', role: 'manager' }, { creatorUserId: 'f' }), true)
  assert.equal(target({ id: 's', isSuperAdmin: true }), true)
  assert.equal(target({ id: 'a', role: 'admin', adminAccess: true }, { creatorUserId: 'f' }), false)
  assert.deepEqual(['operative', 'manager', 'admin'].map((level) => R.inviteNeedsTrade(level as never)), [true, true, false])
})

test('P165, 1.200.0: a company with no members map flags nobody, nor does a map without the person', () => {
  const state = (members: unknown, person: object = {}) =>
    R.accountTypeSyncState({ person: { id: 'u1', role: 'admin', adminAccess: true, organizationId: 'o1', ...person }, organizationId: 'o1', members } as never).inSync
  assert.equal(state(undefined), true)
  assert.equal(state({}), true)
  assert.equal(state({ u1: 'admin' }), true)
  assert.equal(state({ u1: 'operative' }), false)
  assert.equal(state({ 'second-id': 'admin' }, { sameEmailUserIds: ['second-id'] }), true)
})

test('one rulebook: the website keeps no copy of these rules', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  const sheet = read('components/projects/materials/MaterialsSendListSheet.tsx')
  assert.doesNotMatch(sheet, /permission-denied|insufficient permissions|firstName\s*\|\|/i)
  assert.doesNotMatch(read('lib/email/resendClient.ts'), /'The email may not have been sent/)
  assert.doesNotMatch(read('lib/materials/sendListLogic.ts'), /lengthDisplay|includes\('@'\)/)
  assert.doesNotMatch(read('lib/staff/rulebookPeople.ts'), /subjectIsSuperAdmin/)
})

test('one rulebook: "first name and surname, else the email" is written once, as personSignatureName', () => {
  const inline = /\$\{[\w.?]+\.firstName(?:\s*(?:\|\||\?\?)\s*'')?\} \$\{[\w.?]+\.(?:surname|lastName)(?:\s*(?:\|\||\?\?)\s*'')?\}`\.trim\(\)\s*\|\|\s*[\w.?]*[eE]mail/
  // `[first, surname].filter(Boolean).join(' ') || email`, however the two names are written or trimmed.
  const joined = /\[[^\][]{0,160}first[Nn]ame[^\][]{0,160}(?:sur|last)[nN]ame[^\][]{0,80}\][^;{}]{0,160}?\.join\(\s*' '\s*\)(?:\s*\.trim\(\))?\s*(?:\|\||\?\?)\s*[\w.?(]*[eE]mail/
  assert.match("const name = [person.firstName, person.surname].filter(Boolean).join(' ') || person.email", joined)
  assert.match("[user.firstName?.trim(), user.lastName?.trim()]\n    .filter(Boolean)\n    .join(' ')\n    .trim() || user?.email", joined)
  assert.doesNotMatch("[user.firstName, user.surname].filter(Boolean).join(' ') || null", joined)
  const found: string[] = []
  for (const root of ['lib', 'components', 'app']) {
    for (const entry of readdirSync(join(process.cwd(), root), { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(entry) || /\.test\.|canonical|Golden/.test(entry)) continue
      const source = readFileSync(join(process.cwd(), root, entry), 'utf8')
      if (inline.test(source) || joined.test(source)) found.push(`${root}/${entry}`)
    }
  }
  assert.deepEqual(found, [])
})
