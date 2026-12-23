import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  LINKED_ROW_SELF_FIELDS,
  linkedRosterRowFor,
  linkedRosterRowProfileFields,
  personPhone,
  profileSaveStepFailedText,
} from './linkedRosterRow'

const ORG = 'org-1'

function luke(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    firstName: 'Luke',
    surname: 'Baldino',
    email: 'luke@example.com',
    mobileNumber: '07700 900222',
    isActive: true,
    organizationId: ORG,
    passwordSet: true,
    tradeTypePreset: 'Electrician',
    payBasis: 'day',
    dayRate: 180,
    ...extra,
  }
}

function lukeRow(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    firstName: 'Luke',
    lastName: 'Baldino',
    name: 'Luke Baldino',
    email: 'luke@example.com',
    phone: '07700 900111',
    isActive: true,
    tradeTypePreset: 'Electrician',
    payBasis: 'day',
    dayRate: 180,
    ...extra,
  }
}

test('1.113.0: a staff save copies the new phone onto the operatives row', () => {
  const write = linkedRosterRowProfileFields({ user: luke(), row: lukeRow(), actor: 'staff', privatePay: false })
  assert.deepEqual(write.set, { phone: '07700 900222' })
  assert.deepEqual(write.remove, [])
})

test('1.113.0: a self save copies the new phone, and only fields on the §16 own-row allowlist', () => {
  const write = linkedRosterRowProfileFields({
    user: luke({ firstName: 'Lucas', email: 'other@example.com', isActive: false, dayRate: 999 }),
    row: lukeRow(),
    actor: 'self',
    privatePay: false,
  })
  assert.equal(write.set.phone, '07700 900222')
  assert.equal(write.set.firstName, 'Lucas')
  assert.equal(write.set.name, 'Lucas Baldino')
  for (const key of Object.keys(write.set)) assert.ok((LINKED_ROW_SELF_FIELDS as readonly string[]).includes(key), key)
  for (const key of write.remove) assert.ok((LINKED_ROW_SELF_FIELDS as readonly string[]).includes(key), key)
  assert.equal('email' in write.set, false)
  assert.equal('isActive' in write.set, false)
  assert.equal('dayRate' in write.set, false)
})

test('1.113.0: an empty profile phone removes the row phone; a row with none is left alone', () => {
  for (const actor of ['self', 'staff'] as const) {
    const write = linkedRosterRowProfileFields({ user: luke({ mobileNumber: '  ' }), row: lukeRow(), actor, privatePay: false })
    assert.deepEqual(write.remove, ['phone'], actor)
    assert.equal('phone' in write.set, false, actor)
    const none = linkedRosterRowProfileFields({
      user: luke({ mobileNumber: '' }),
      row: lukeRow({ phone: undefined }),
      actor,
      privatePay: false,
    })
    assert.deepEqual(none, { set: {}, remove: [] }, actor)
  }
})

test('1.113.0: a profile already matching its row writes nothing', () => {
  const write = linkedRosterRowProfileFields({
    user: luke(),
    row: lukeRow({ phone: '07700 900222' }),
    actor: 'staff',
    privatePay: false,
  })
  assert.deepEqual(write, { set: {}, remove: [] })
})

test('1.113.0: with private pay on, a staff save never writes or removes pay on the row', () => {
  const write = linkedRosterRowProfileFields({
    user: luke({ payBasis: 'hourly', hourlyRate: 25, dayRate: undefined }),
    row: lukeRow(),
    actor: 'staff',
    privatePay: true,
  })
  for (const key of ['payBasis', 'dayRate', 'hourlyRate']) {
    assert.equal(key in write.set, false, key)
    assert.equal(write.remove.includes(key), false, key)
  }
  assert.equal(write.set.phone, '07700 900222')
})

test('1.113.0: with private pay off, a staff save keeps one basis and removes the other amount', () => {
  const write = linkedRosterRowProfileFields({
    user: luke({ payBasis: 'hourly', hourlyRate: 25, dayRate: undefined }),
    row: lukeRow(),
    actor: 'staff',
    privatePay: false,
  })
  assert.equal(write.set.payBasis, 'hourly')
  assert.equal(write.set.hourlyRate, 25)
  assert.deepEqual(write.remove, ['dayRate'])
})

test('1.113.0: a staff save writes email and the active flag, never on a ghost', () => {
  const staff = linkedRosterRowProfileFields({
    user: luke({ email: 'luke.b@example.com', isActive: false }),
    row: lukeRow(),
    actor: 'staff',
    privatePay: true,
  })
  assert.equal(staff.set.email, 'luke.b@example.com')
  assert.equal(staff.set.isActive, false)
  const ghost = linkedRosterRowProfileFields({
    user: luke({ ghost: true, email: '', isActive: false }),
    row: lukeRow({ email: '' }),
    actor: 'staff',
    privatePay: true,
  })
  assert.equal('email' in ghost.set, false)
  assert.equal('isActive' in ghost.set, false)
  assert.equal(ghost.remove.includes('email'), false)
  assert.equal(ghost.set.phone, '07700 900222')
})

test('1.113.0: a managers row takes the phone as mobileNumber', () => {
  const write = linkedRosterRowProfileFields({
    user: luke(),
    row: { firstName: 'Luke', lastName: 'Baldino', name: 'Luke Baldino', email: 'luke@example.com', mobileNumber: '1' },
    actor: 'staff',
    privatePay: true,
    kind: 'managers',
  })
  assert.equal(write.set.mobileNumber, '07700 900222')
  assert.equal('phone' in write.set, false)
})

test('1.113.0: no stored row writes nothing (an edit never creates the row)', () => {
  assert.deepEqual(linkedRosterRowProfileFields({ user: luke(), row: null, actor: 'staff', privatePay: false }), {
    set: {},
    remove: [],
  })
})

test('1.113.0: a profile with no name never blanks the row name', () => {
  const write = linkedRosterRowProfileFields({
    user: luke({ firstName: '', surname: '' }),
    row: lukeRow(),
    actor: 'self',
    privatePay: false,
  })
  assert.equal('firstName' in write.set, false)
  assert.equal('name' in write.set, false)
})

test('1.113.0: the row is found by operativeRowAccount (link or email claim), not a previous email', () => {
  const user = { id: 'U1', data: luke() }
  const rows = [
    { id: 'R-other', data: { email: 'someone@example.com' } },
    { id: 'R-linked', data: { email: 'old@example.com', linkedUserId: 'U1' } },
  ]
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, actor: 'staff' })?.id, 'R-linked')
  const byEmail = [{ id: 'R-email', data: { email: 'LUKE@example.com' } }]
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows: byEmail, actor: 'staff' })?.id, 'R-email')
  // A row linked to someone else is not this person's, even on their email.
  const conflict = [{ id: 'R-x', data: { email: 'luke@example.com', linkedUserId: 'U9' } }]
  assert.equal(
    linkedRosterRowFor({ organizationId: ORG, user, rows: conflict, users: [user, { id: 'U9', data: luke({ email: 'x@example.com' }) }] }),
    null
  )
  // Another company's account: no row by its account, and a self save never falls back.
  assert.equal(linkedRosterRowFor({ organizationId: 'org-2', user, rows: byEmail, actor: 'self' }), null)
})

test('review of #522: a staff save falls back to the row on the current email when the account is another company', () => {
  // Deactivating must reach the row, or the Schedule wizard keeps offering the person.
  const user = { id: 'U1', data: luke({ organizationId: 'home-org' }) }
  const rows = [
    { id: 'R-other', data: { email: 'someone@example.com' } },
    { id: 'R-email', data: { email: 'Luke@Example.com', isActive: true } },
  ]
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, actor: 'staff' })?.id, 'R-email')
  const write = linkedRosterRowProfileFields({ user: luke({ isActive: false }), row: lukeRow(), actor: 'staff', privatePay: true })
  assert.equal(write.set.isActive, false)
})

test('review of #530: two live accounts on one email — the email fallback is refused, the claim decides', () => {
  const user = { id: 'U1', data: luke() }
  const twin = { id: 'U2', data: luke({ passwordSet: true }) }
  const rows = [{ id: 'R-email', data: { email: 'luke@example.com', isActive: true } }]
  // No claim read: the row is as much the other account's, so nothing is written (no active flag, no pay).
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, users: [user, twin], actor: 'staff' }), null)
  // The organisation's claim names this person: their row.
  const mine = new Map([['luke@example.com', 'U1']])
  assert.equal(
    linkedRosterRowFor({ organizationId: ORG, user, rows, users: [user, twin], emailClaims: mine, actor: 'staff' })?.id,
    'R-email'
  )
  // The claim names the other account: never this person's.
  const theirs = new Map([['luke@example.com', 'U2']])
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, users: [user, twin], emailClaims: theirs, actor: 'staff' }), null)
  // An inactive twin does not make the email ambiguous.
  const inactiveTwin = { id: 'U2', data: luke({ isActive: false }) }
  assert.equal(
    linkedRosterRowFor({ organizationId: ORG, user, rows, users: [user, inactiveTwin], emailClaims: new Map(), actor: 'staff' })?.id,
    'R-email'
  )
  // The row whose id is the person's id is still theirs.
  const byId = [{ id: 'U1', data: { email: 'luke@example.com' } }]
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows: byId, users: [user, twin], emailClaims: new Map(), actor: 'staff' })?.id, 'U1')
})

test('review of #522 / #530: a staff save finds the row whose id is the person id, with their current, previous or no email', () => {
  const user = { id: 'U1', data: luke() }
  const rows = [
    { id: 'R-x', data: { email: 'stranger@example.com' } },
    { id: 'u1', data: { email: 'old-address@example.com' } },
  ]
  assert.equal(
    linkedRosterRowFor({ organizationId: ORG, user, rows, actor: 'staff', previousEmail: 'Old-Address@example.com' })?.id,
    'u1'
  )
  // An id match on someone else's email (not the person's current or previous one) is not theirs.
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, actor: 'staff' }), null)
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows: [{ id: 'U1', data: { email: '' } }], actor: 'staff' })?.id, 'U1')
  // Not for a self save: the rules let a person write only the row on their own email.
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, actor: 'self', previousEmail: 'old-address@example.com' }), null)
})

test('review of #530: a deleted (anonymised) profile has no row', () => {
  const user = { id: 'U1', data: { firstName: 'Deleted', surname: 'User', email: '' } }
  const rows = [{ id: 'U1', data: { email: '' } }]
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, actor: 'staff' }), null)
})

test('review of #522: the staff fallback never takes a row linked to, or claimed by, another account', () => {
  const user = { id: 'U1', data: luke({ organizationId: 'home-org' }) }
  const other = { id: 'U9', data: luke({ email: 'nine@example.com' }) }
  const linked = [{ id: 'U1', data: { email: 'luke@example.com', linkedUserId: 'U9' } }]
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows: linked, users: [user, other], actor: 'staff' }), null)
  const claimed = [{ id: 'R-claimed', data: { email: 'luke@example.com' } }]
  const claims = new Map([['luke@example.com', 'U9']])
  assert.equal(
    linkedRosterRowFor({ organizationId: ORG, user, rows: claimed, users: [user, other], emailClaims: claims, actor: 'staff' }),
    null
  )
})

test('review of #522: a self save matches the row on the signed-in email, not the profile email', () => {
  const user = { id: 'U1', data: luke({ email: ' Luke.New@example.com ' }) }
  const rows = [
    { id: 'R-auth', data: { email: 'luke@example.com' } },
    { id: 'R-profile', data: { email: 'luke.new@example.com', linkedUserId: 'U1' } },
  ]
  // Review of #530: the person's account is read under the signed-in email, so the unlinked row on it is theirs
  // (the email join), and the row on the unconfirmed profile email is never written (the rules would refuse it).
  assert.equal(
    linkedRosterRowFor({ organizationId: ORG, user, rows, users: [user], actor: 'self', signedInEmail: 'LUKE@example.com' })?.id,
    'R-auth'
  )
  const own = [{ id: 'R-auth', data: { email: 'luke@example.com', linkedUserId: 'U1' } }, ...rows.slice(1)]
  assert.equal(
    linkedRosterRowFor({ organizationId: ORG, user, rows: own, users: [user], actor: 'self', signedInEmail: 'LUKE@example.com' })?.id,
    'R-auth'
  )
})

test('1.113.0: a self save only finds a row on the person own email (the rules allow no other)', () => {
  const user = { id: 'U1', data: luke() }
  const rows = [{ id: 'R-linked', data: { email: 'old@example.com', linkedUserId: 'U1' } }]
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, actor: 'staff' })?.id, 'R-linked')
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, actor: 'self' }), null)
})

test('1.113.0: a ghost row is found by its id or stored link; an active row wins', () => {
  const ghost = { id: 'G1', data: luke({ ghost: true, email: '', passwordSet: false }) }
  const rows = [
    { id: 'R-blank', data: { email: '' } },
    { id: 'R-old', data: { email: '', linkedUserId: 'G1', isActive: false } },
    { id: 'g1', data: { email: '' } },
  ]
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user: ghost, rows })?.id, 'g1')
})

test('1.113.0: personPhone is the profile mobile first, else the row phone', () => {
  assert.equal(personPhone({ user: { mobileNumber: ' 07700 900222 ' }, row: { phone: '07700 900111' } }), '07700 900222')
  assert.equal(personPhone({ user: { mobileNumber: '' }, row: { phone: '07700 900111' } }), '07700 900111')
  assert.equal(personPhone({ user: {}, row: { mobileNumber: '0113' } }), '0113')
  assert.equal(personPhone({ user: null, row: undefined }), '')
})

test('1.113.2: the staff fallback never takes a row whose email claim names someone else, wherever they are', () => {
  const user = { id: 'U1', data: luke({ organizationId: 'home-org' }) }
  const rows = [{ id: 'R-claimed', data: { email: 'luke@example.com' } }]
  const claims = new Map([['luke@example.com', 'Q1']])
  // Q is not in users at all (left the company, or deleted).
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, users: [user], emailClaims: claims, actor: 'staff' }), null)
  // Q is homed in another company.
  const q = { id: 'Q1', data: luke({ email: 'luke@example.com', organizationId: 'org-elsewhere' }) }
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, users: [user, q], emailClaims: claims, actor: 'staff' }), null)
  // The id-matched row is refused too when its email is claimed by someone else.
  const byId = [{ id: 'U1', data: { email: 'luke@example.com' } }]
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows: byId, users: [user], emailClaims: claims, actor: 'staff' }), null)
  // A claim naming the person (any letter case) keeps the row.
  const mine = new Map([['luke@example.com', 'u1']])
  assert.equal(linkedRosterRowFor({ organizationId: ORG, user, rows, users: [user], emailClaims: mine, actor: 'staff' })?.id, 'R-claimed')
})

test('P585: what the screen says when the profile was saved but a step after it failed', () => {
  const staff = { actor: 'staff' as const, name: 'Sam Lee', reason: 'Missing or insufficient permissions.' }
  assert.equal(
    profileSaveStepFailedText({ ...staff, step: 'operativesRecord' }),
    "Sam Lee's profile was saved, but updating their Operatives record failed: Missing or insufficient permissions. Open their profile and check it."
  )
  assert.equal(
    profileSaveStepFailedText({ ...staff, step: 'active', reason: '' }),
    "Sam Lee's profile was saved, but changing whether they are active failed: the server refused it. Open their profile and check it."
  )
  assert.equal(
    profileSaveStepFailedText({ ...staff, step: 'jobs' }),
    "Sam Lee's profile was saved, but removing them from their jobs failed: Missing or insufficient permissions. Open their profile and check it."
  )
  const own = { actor: 'self' as const, step: 'operativesRecord' as const }
  assert.equal(profileSaveStepFailedText({ ...own, reason: 'Offline.' }), 'Saved. Updating your Operatives record failed: Offline.')
  assert.equal(profileSaveStepFailedText(own), 'Saved. Updating your Operatives record failed: unknown error')
})
