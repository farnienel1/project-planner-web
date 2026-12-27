import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { AccountDeletionPage } from '@/components/marketing/AccountDeletionPage'
import { ACCOUNT_DELETE_COPY, commentAnonymisePatch, rosterAnonymisePatch, unusedInvitationShouldDelete } from '@/lib/account/accountDelete'
import { ACCOUNT_DELETE_SETTINGS_PATH, safePostMfaPath } from '@/lib/auth/mfa/mfaConstants'
import { DELETED_DATA_RETENTION_NOTICE, invitationCreateFields } from '@/lib/canonical'
import { ACCOUNT_DELETION_PAGE, ACCOUNT_DELETION_SIGN_IN_HREF } from './accountDeletionPage'

const html = renderToStaticMarkup(createElement(AccountDeletionPage))

test('the page names the app, its three platforms, the real labels and the retention notice', () => {
  for (const text of ['Project Planner', 'iPhone', 'Android', 'the web', 'Settings', ACCOUNT_DELETE_COPY.rowLabel]) {
    assert.ok(html.includes(text), text)
  }
  assert.ok(html.includes(DELETED_DATA_RETENTION_NOTICE))
  assert.ok(html.includes('mailto:info@projectplanner.us'))
})

test('the page deletes nothing: links only, no form, button or request', () => {
  assert.doesNotMatch(html, /<(form|input|button)\b/)
  const source = readFileSync(new URL('../../components/marketing/AccountDeletionPage.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /fetch\(|api\//)
})

test('the sign-in link lands on the delete-account row', () => {
  const next = new URL(ACCOUNT_DELETION_SIGN_IN_HREF, 'https://www.projectplanner.us').searchParams.get('next')
  assert.equal(safePostMfaPath(next), ACCOUNT_DELETE_SETTINGS_PATH)
  assert.ok(html.includes(ACCOUNT_DELETION_SIGN_IN_HREF))
})

test('what the page says is removed from people lists is what the code clears', () => {
  const row = { firstName: 'A', surname: 'B', email: 'a@b.c', phone: '1', profilePhotoURL: 'x', vatNumber: '1', utrNumber: '1' }
  assert.deepEqual(rosterAnonymisePatch(row), {
    firstName: 'Deleted', surname: 'user', email: '', phone: '', profilePhotoURL: '', vatNumber: '', utrNumber: '',
  })
  assert.match(ACCOUNT_DELETION_PAGE.removed.items.join(' '), /email address, phone number, photo, VAT number and UTR/)
})

test('the footer links to the page, and the proxy does not gate it', () => {
  const footer = readFileSync(new URL('../../components/marketing/MarketingShell.tsx', import.meta.url), 'utf8')
  assert.match(footer, /href="\/account\/delete"/)
  const proxy = readFileSync(new URL('../../proxy.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(proxy, /\/account/)
})

test('the kept list names everything deletion leaves behind', () => {
  const kept = ACCOUNT_DELETION_PAGE.kept.items.join(' ')
  for (const text of [
    'a name or email address that was written on them',
    'the invitation you accepted, which can include your name, email address, phone number and pay rate',
    'the email confirmation from setting up an organisation',
    'request made to us to change your sign-in email',
    'Feedback you posted stays',
    'usage history',
    'the IDs of the organisations you belonged to',
    'IP address',
  ]) {
    assert.ok(kept.includes(text), text)
  }
})

test('the code behind the kept list: used invitations stay with those fields, feedback loses only the name', () => {
  assert.equal(unusedInvitationShouldDelete({ isUsed: true }), false)
  const invitation = invitationCreateFields({
    email: 'a@b.c', organizationId: 'o', firstName: 'A', surname: 'B', mobileNumber: '1', payBasis: 'day', dayRate: 200,
  } as never)
  for (const key of ['email', 'firstName', 'surname', 'mobileNumber', 'dayRate']) assert.ok(invitation && key in invitation, key)
  assert.deepEqual(commentAnonymisePatch({ authorName: 'A B', body: 'text' }), { authorName: 'Deleted user' })
})

test('usage events stop after 20 rounds of 300, so the page never promises that every notification or usage row goes', () => {
  const source = readFileSync(new URL('../account/accountDeleteAdmin.ts', import.meta.url), 'utf8')
  assert.match(source, /const QUERY_PAGE = 300\n/)
  assert.match(source, /while \(guard < 20\)/)
  assert.match(ACCOUNT_DELETION_PAGE.kept.items.join(' '), /some can remain/)
  assert.doesNotMatch(ACCOUNT_DELETION_PAGE.removed.items.join(' '), /notifications|usage/i)
})
