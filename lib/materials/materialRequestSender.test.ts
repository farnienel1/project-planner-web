import { test } from 'node:test'
import assert from 'node:assert/strict'
import { materialRequestSender } from './materialRequestSender'

test('the sender comes from the caller\'s own users document, token email and stored organisation only', () => {
  const sender = materialRequestSender({
    tokenEmail: ' Ann@Example.com ',
    callerDoc: { firstName: 'Ann', surname: 'Smith', mobileNumber: '07700 900000', role: 'admin' },
    orgDoc: { name: 'Acme Electrical', companyLogoURL: 'https://cdn.example/logo.png' },
  })
  assert.deepEqual(sender, {
    name: 'Ann Smith',
    email: 'ann@example.com',
    phone: '07700 900000',
    company: 'Acme Electrical',
    logoURL: 'https://cdn.example/logo.png',
  })
})

test('a caller with no name falls back to their email; no stored organisation gives no company', () => {
  const sender = materialRequestSender({ tokenEmail: 'b@x.com', callerDoc: null, orgDoc: null })
  assert.equal(sender.name, 'b@x.com')
  assert.equal(sender.company, '')
  assert.equal(sender.phone, '')
})

test('review of #391: the stored logo is used only when it is an https link', () => {
  for (const url of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'http://cdn.example/logo.png', 'cdn.example/logo.png']) {
    assert.equal(materialRequestSender({ tokenEmail: 'a@x.com', callerDoc: null, orgDoc: { name: 'Acme', companyLogoURL: url } }).logoURL, '')
  }
  assert.equal(
    materialRequestSender({ tokenEmail: 'a@x.com', callerDoc: null, orgDoc: { name: 'Acme', companyLogoURL: ' https://cdn.example/l.png ' } }).logoURL,
    'https://cdn.example/l.png'
  )
})

test('1.82.0: the sender\'s name is their name in this organisation when it has one', () => {
  const callerDoc = { firstName: 'Farnie', surname: 'Nel' }
  assert.equal(materialRequestSender({ tokenEmail: 'a@x.com', callerDoc, orgDoc: { name: 'Acme' }, memberNameDoc: { firstName: 'Farns', surname: 'N' }, userId: 'u1' }).name, 'Farns N')
  assert.equal(materialRequestSender({ tokenEmail: 'a@x.com', callerDoc, orgDoc: { name: 'Acme' }, memberNameDoc: null, userId: 'u1' }).name, 'Farnie Nel')
  assert.equal(materialRequestSender({ tokenEmail: 'a@x.com', callerDoc, orgDoc: { name: 'Acme' }, memberNameDoc: { firstName: '  ' } }).name, 'Farnie Nel')
})

test('somebody of another company is reached on the number this organisation has for them, never the account\'s', () => {
  const callerDoc = { firstName: 'Sam', surname: 'Lee', organizationId: 'A', mobileNumber: '07700 900001', phone: '07700 900001' }
  const phoneOf = (organizationId: string, memberDetails?: { read: 'loaded' | 'failed'; record: Record<string, unknown> | null }) =>
    materialRequestSender({ tokenEmail: 'sam@x.test', callerDoc, orgDoc: { name: 'B' }, organizationId, memberDetails }).phone
  assert.equal(phoneOf('B', { read: 'loaded', record: { mobileNumber: '07700 900002' } }), '07700 900002')
  assert.deepEqual([phoneOf('B', { read: 'loaded', record: null }), phoneOf('B', { read: 'failed', record: null }), phoneOf('B')], ['', '', ''])
  assert.equal(phoneOf('A'), '07700 900001')
})
