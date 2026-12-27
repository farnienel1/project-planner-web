import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  formatMembershipCreatedLabel,
  isSetupIncomplete,
  pickPendingOrganizationToReuse,
  pickReusablePendingOrganization,
  shouldSwitchUserToNewOrganization,
  shortOrganizationId,
  subscriptionStatusFromOrgData,
  madeCompanyIsRunning,
  unconfirmedFounderHasPaid,
  unfinishedOrganizationUpdateFields,
} from './pendingOrganizationReuse.ts'
import { createDefaultOrgSetupSettings, orgSetupSettingsToFirestoreFields } from './orgSetupSettings.ts'
import { organizationCreateFields } from '../canonical/createDocuments.ts'

test('isSetupIncomplete reads nested subscription.status pending', () => {
  assert.equal(isSetupIncomplete({ subscription: { status: 'pending' } }), true)
  assert.equal(isSetupIncomplete({ subscription: { status: 'active' } }), false)
  assert.equal(isSetupIncomplete({ subscriptionStatus: 'pending' }), true)
  assert.equal(isSetupIncomplete({ name: 'Acme' }), false)
})

test('subscriptionStatusFromOrgData prefers nested subscription.status', () => {
  assert.equal(
    subscriptionStatusFromOrgData({
      subscription: { status: 'active' },
      subscriptionStatus: 'pending',
    }),
    'active'
  )
})

test('pickReusablePendingOrganization returns newest same-name pending for the creator', () => {
  const picked = pickReusablePendingOrganization(
    [
      {
        id: 'OLD',
        name: 'Acme Ltd',
        creatorUserId: 'u1',
        subscriptionStatus: 'pending',
        createdAt: new Date('2026-01-01'),
      },
      {
        id: 'NEW',
        name: 'acme ltd',
        creatorUserId: 'u1',
        subscriptionStatus: 'pending',
        createdAt: new Date('2026-09-01'),
      },
      {
        id: 'OTHER',
        name: 'Acme Ltd',
        creatorUserId: 'u2',
        subscriptionStatus: 'pending',
        createdAt: new Date('2026-10-01'),
      },
      {
        id: 'PAID',
        name: 'Acme Ltd',
        creatorUserId: 'u1',
        subscriptionStatus: 'active',
        createdAt: new Date('2025-01-01'),
      },
    ],
    'u1',
    'Acme Ltd'
  )
  assert.equal(picked?.id, 'NEW')
})

test('pickPendingOrganizationToReuse prefers the resume id when that org is still pending', () => {
  const orgs = [
    {
      id: 'OLD',
      name: 'Acme Ltd',
      creatorUserId: 'u1',
      subscriptionStatus: 'pending',
      createdAt: new Date('2026-01-01'),
    },
    {
      id: 'RESUME',
      name: 'Other Ltd',
      creatorUserId: 'u1',
      subscriptionStatus: 'pending',
      createdAt: new Date('2026-02-01'),
    },
  ]
  assert.equal(pickPendingOrganizationToReuse(orgs, 'u1', 'Acme Ltd', 'RESUME')?.id, 'RESUME')
  assert.equal(pickPendingOrganizationToReuse(orgs, 'u1', 'Acme Ltd')?.id, 'OLD')
})

test('shouldSwitchUserToNewOrganization is false when the user already has a complete org', () => {
  assert.equal(
    shouldSwitchUserToNewOrganization({
      existingUser: { organizationId: 'LIVE' },
      currentOrgSubscriptionStatus: 'active',
    }),
    false
  )
  assert.equal(
    shouldSwitchUserToNewOrganization({
      existingUser: { organizationId: 'LIVE' },
      currentOrgSubscriptionStatus: 'trialing',
    }),
    false
  )
})

test('shouldSwitchUserToNewOrganization is true for first setup or a pending current org', () => {
  assert.equal(
    shouldSwitchUserToNewOrganization({
      existingUser: null,
      currentOrgSubscriptionStatus: null,
    }),
    true
  )
  assert.equal(
    shouldSwitchUserToNewOrganization({
      existingUser: { organizationId: '' },
      currentOrgSubscriptionStatus: null,
    }),
    true
  )
  assert.equal(
    shouldSwitchUserToNewOrganization({
      existingUser: { organizationId: 'PENDING' },
      currentOrgSubscriptionStatus: 'pending',
    }),
    true
  )
})

test('shortOrganizationId and created label distinguish same-name rows', () => {
  const formatted = formatMembershipCreatedLabel(new Date('2026-09-20T12:00:00Z'))
  assert.ok(formatted && /20 Sep/.test(formatted))
  assert.equal(shortOrganizationId('a1b2c3d4-e5f6-7890-abcd-ef1234567890'), 'A1B2C3D4')
})

test('a second try updates the name and the answers given, never what is written when the company is made', () => {
  const settings = createDefaultOrgSetupSettings()
  settings.identity.officeAddress = { addressLine1: '99 Low Road', addressLine2: '', town: 'York', county: '', postcode: 'YO1 1AA' }
  const { settings: nested, ...setupFields } = orgSetupSettingsToFirestoreFields(settings, 'ann')
  const now = new Date('2026-12-27T10:00:00Z')
  const created = organizationCreateFields({
    name: 'New company',
    creatorUserId: 'ann',
    planKey: 'year',
    createdAt: now,
    updatedAt: now,
    settings: nested as Record<string, unknown>,
    setupFields,
  })!
  const both = unfinishedOrganizationUpdateFields(created, { companyDetails: true, features: true })
  for (const field of ['members', 'creatorUserId', 'subscription', 'billing', 'teamOnboarding', 'createdAt', 'settings']) {
    assert.ok(field in created, field)
    assert.equal(field in both.set, false, field)
  }
  // Every other field of the company is there, the settings one by one.
  const others = Object.keys(created).filter((field) => !['members', 'creatorUserId', 'subscription', 'billing', 'teamOnboarding', 'createdAt', 'settings'].includes(field))
  assert.deepEqual(
    Object.keys(both.set).sort(),
    [...others, ...Object.keys(nested as Record<string, unknown>).map((name) => `settings.${name}`)].sort()
  )
  // An address typed again never keeps a line of the one before.
  assert.deepEqual(both.remove, ['officeAddressLine2', 'officeCounty'])

  // Back from the payment page with empty forms: only the name goes.
  assert.deepEqual(unfinishedOrganizationUpdateFields(created, { companyDetails: false, features: false }), {
    set: { name: 'New company', updatedAt: now },
    remove: [],
  })
  const details = unfinishedOrganizationUpdateFields(created, { companyDetails: true, features: false }).set
  const features = unfinishedOrganizationUpdateFields(created, { companyDetails: false, features: true }).set
  assert.deepEqual(Object.keys(features).sort(), [
    'annualLeaveDefaults', 'invoicing', 'name', 'payrollTimePolicy', 'settings.materialCutOff', 'settings.myScheduleOptions', 'updatedAt', 'warningDetection',
  ])
  assert.deepEqual({ ...details, ...features }, both.set)
})

test('a company this set-up made and that was paid for is gone on with, never made a second time', () => {
  const company = { creatorUserId: 'ANN', subscription: { status: 'pending' }, billing: { status: 'trialing' } }
  assert.equal(madeCompanyIsRunning(company, 'ANN'), true)
  assert.equal(madeCompanyIsRunning({ creatorUserId: 'ANN', subscription: { status: 'active' } }, 'ANN'), true)
  for (const status of ['pending', 'none', 'canceled', 'incomplete_expired', undefined]) {
    assert.equal(madeCompanyIsRunning({ creatorUserId: 'ANN', subscription: { status }, billing: { status } }, 'ANN'), false, String(status))
  }
  // Not theirs, or gone.
  assert.equal(madeCompanyIsRunning(company, 'BOB'), false)
  assert.equal(madeCompanyIsRunning(null, 'ANN'), false)

  // Not paid yet: of two unfinished ones with the same name, the one this set-up made. Another name is another company.
  const orgs = ['OLD', 'NEW'].map((id, at) => ({ id, name: 'Lee Ltd', creatorUserId: 'ANN', subscriptionStatus: 'pending', createdAt: new Date(2026, 1, 1 + at) }))
  assert.equal(pickPendingOrganizationToReuse(orgs, 'ANN', 'lee ltd', undefined, 'OLD')?.id, 'OLD')
  assert.equal(pickPendingOrganizationToReuse(orgs, 'ANN', 'lee ltd')?.id, 'NEW')
  assert.equal(pickPendingOrganizationToReuse(orgs, 'ANN', 'Lee Two Ltd', undefined, 'OLD'), null)

  const source = readFileSync(new URL('./createOrganization.ts', import.meta.url), 'utf8')
  const create = source.slice(source.indexOf('export async function createPendingOrganization'))
  const asked = create.indexOf('madeCompanyIsRunning(await companyMadeBefore(input.madeOrganizationId), userId)')
  for (const later of ['setDoc(', 'updateDoc(', 'snapshotCurrentMembership(', 'crypto.randomUUID()']) assert.ok(asked > 0 && asked < create.indexOf(later), later)
  // "Continue setup" of a company that is not theirs to finish stops, before anything is made.
  const stopped = create.indexOf('if (input.resumeOrganizationId && organizationId !== input.resumeOrganizationId) {')
  assert.ok(stopped > create.indexOf('pickPendingOrganizationToReuse(') && stopped < create.indexOf('setDoc('))
  // An unanswered read stops the set-up; it is no reason for another company.
  assert.match(create, /catch \(error\) \{[^}]*if \(existingUser\?\.accountConfirmed === false\) throw error/)
  assert.match(source, /=== 'permission-denied'\) return null\s+throw error/)
})

test('a founder who paid and has not confirmed the email yet never gets a second company', () => {
  const founder = { accountConfirmed: false, organizationId: 'ORG-1' }
  for (const status of ['trialing', 'active', 'past_due', 'incomplete', 'Trialing']) assert.equal(unconfirmedFounderHasPaid(founder, status), true, status)
  // Not paid yet, or ended, or not known: the set-up goes on as before.
  for (const status of ['pending', 'none', 'canceled', 'incomplete_expired', '', null, undefined]) assert.equal(unconfirmedFounderHasPaid(founder, status), false, String(status))
  // Somebody inside the app adds another company with a subscription of its own.
  for (const accountConfirmed of [true, undefined]) assert.equal(unconfirmedFounderHasPaid({ ...founder, accountConfirmed }, 'active'), false)
  assert.equal(unconfirmedFounderHasPaid(null, 'active'), false)
  assert.equal(unconfirmedFounderHasPaid({ accountConfirmed: false, organizationId: ' ' }, 'active'), false)
  // Asked before anything is written.
  const source = readFileSync(new URL('./createOrganization.ts', import.meta.url), 'utf8')
  const create = source.slice(source.indexOf('export async function createPendingOrganization'))
  const asked = create.indexOf('if (unconfirmedFounderHasPaid(existingUser, currentOrgSubscriptionStatus)) {')
  for (const later of ['setDoc(', 'updateDoc(', 'throw new ExistingProjectPlannerLoginError', 'crypto.randomUUID()']) assert.ok(asked > 0 && asked < create.indexOf(later), later)
})
