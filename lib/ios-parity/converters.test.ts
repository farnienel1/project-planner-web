/**
 * iOS parity source: FirebaseBackend.swift bookingFromFirestoreDocument / saveBooking
 * Spec: docs/ios-parity/01-data-model.md
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAppUserDocument, parseBooking, parseOperative, serializeBooking, serializeManager, serializeOperative, serializeProject, serializeUser } from './converters.ts'
import { IosWriteValidationError } from './firestoreCodec.ts'
import { normalizeBookingStatus, normalizeEmploymentType } from './enums.ts'

test('an anonymised Deleted user parses with an empty email', () => {
  const parsed = parseAppUserDocument('QAlPe29vLLP4spK554UtpaBLW7N2', {
    email: '',
    organizationId: '2C67391E-D1FE-4F9F-8055-7149ACDE1F96',
    firstName: 'Deleted',
    surname: 'user',
    name: 'Deleted user',
    displayName: 'Deleted user',
    passwordSet: true,
    isActive: true,
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.value.email, '')
  assert.equal(parsed.value.firstName, 'Deleted')
  assert.equal(parsed.value.surname, 'user')
  assert.equal(parsed.value.organizationId, '2C67391E-D1FE-4F9F-8055-7149ACDE1F96')

  const unnamed = parseAppUserDocument('no-email', {
    email: '',
    organizationId: 'org',
    firstName: 'Pat',
    surname: 'Stone',
  })
  assert.equal(unnamed.ok, false)
})

test('existing user documents parse without age confirmation fields', () => {
  const parsed = parseAppUserDocument('legacy-uid', {
    email: 'legacy@site.com',
    organizationId: 'org',
    firstName: 'Lee',
    surname: 'Gacy',
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.value.email, 'legacy@site.com')
  assert.equal('ageConfirmed' in parsed.value, false)
})

test('parseBooking skips lowercase status that is not aliased? wait — aliases confirmed → Confirmed', () => {
  const result = parseBooking('ID', {
    operativeId: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    projectId: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
    date: new Date('2026-09-16T00:00:00Z'),
    timeSlot: 'FULL DAY',
    bookedBy: 'Farnie',
    status: 'confirmed',
  })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.value.status, 'Confirmed')
})

test('parseBooking accepts missing bookedBy and Full Day aliases', () => {
  const result = parseBooking('ID', {
    operativeId: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    projectId: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
    date: new Date('2026-09-16T00:00:00Z'),
    timeSlot: 'Full Day',
    status: 'Confirmed',
  })
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.value.timeSlot, 'FULL DAY')
    assert.equal(result.value.bookedBy, '')
  }
})

test('serializeOperative and serializeManager write iOS empty-string fields', () => {
  const now = new Date('2026-01-01T00:00:00Z')
  const op = serializeOperative({
    id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    firstName: 'Ada',
    lastName: 'Booked',
    email: 'ada@x.com',
    startDate: now,
    hourlyRate: 12,
    dayRate: 100,
    skills: [],
    qualifications: [],
    isActive: true,
    organizationId: 'org1',
    createdAt: now,
    updatedAt: now,
  })
  assert.equal(op.name, 'Ada Booked')
  assert.equal(op.phone, '')
  assert.equal(op.currencySymbol, '£')
  assert.equal(op.dayRate, 100)
  assert.equal(op.organizationId, 'org1')
  assert.deepEqual(op.qualificationCertificateURLs, {})
  assert.ok(op.qualificationExpiryDates && typeof op.qualificationExpiryDates === 'object')

  const mgr = serializeManager({
    id: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
    firstName: 'Pat',
    lastName: 'Boss',
    email: 'pat@x.com',
    isActive: true,
    organizationId: 'org1',
    createdAt: now,
    updatedAt: now,
  })
  assert.equal(mgr.mobileNumber, '')
  assert.equal(mgr.department, '')
  assert.equal(mgr.notes, '')
})

test('serializeOperative omits undefined qualification fields so Firestore setDoc can succeed', () => {
  const now = new Date('2026-01-01T00:00:00Z')
  const op = serializeOperative({
    id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    firstName: 'Ada',
    lastName: 'Booked',
    email: 'ada@x.com',
    startDate: now,
    hourlyRate: 12,
    dayRate: 100,
    skills: [{ id: 's1', name: 'First aid', createdAt: now, updatedAt: now }],
    qualifications: [
      {
        id: 'Q1',
        name: 'CSCS',
        hasEndDate: false,
        endDate: undefined,
        createdAt: now,
        updatedAt: now,
      },
    ],
    isActive: true,
    organizationId: 'org1',
    createdAt: now,
    updatedAt: now,
    qualificationCertificateURLs: { Q1: undefined as unknown as string },
  })
  const json = JSON.stringify(op)
  assert.equal(json.includes('undefined'), false)
  const quals = op.qualifications as Array<Record<string, unknown>>
  assert.equal(quals[0].name, 'CSCS')
  assert.equal(quals[0].hasEndDate, false)
  assert.equal('endDate' in quals[0], false)
  assert.deepEqual(op.skills, ['s1'])
  assert.deepEqual(op.qualificationCertificateURLs, {})
})

test('serializeOperative writes assigned qualification fields and drops library extras', () => {
  const now = new Date('2026-01-01T00:00:00Z')
  const op = serializeOperative({
    id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    firstName: 'Ada',
    lastName: 'Booked',
    email: 'ada@x.com',
    startDate: now,
    hourlyRate: 12,
    dayRate: 100,
    skills: [],
    qualifications: [
      {
        id: 'EL-ECS-IE',
        name: 'ECS Gold Card',
        hasEndDate: false,
        createdAt: now,
        updatedAt: now,
        code: 'EL-ECS-IE',
        section: 'Electrical',
        awardingBody: 'ECS',
        level: 3,
        notes: 'library only',
      },
    ],
    isActive: true,
    organizationId: 'org1',
    createdAt: now,
    updatedAt: now,
  })
  const row = (op.qualifications as Array<Record<string, unknown>>)[0]
  assert.equal(row.id, 'EL-ECS-IE')
  assert.equal(row.name, 'ECS Gold Card')
  assert.equal(row.hasEndDate, false)
  assert.equal('code' in row, false)
  assert.equal('section' in row, false)
  assert.equal('awardingBody' in row, false)
  assert.equal('level' in row, false)
  assert.equal('notes' in row, false)
})

test('parseOperative keeps an iOS hourly rate and treats a zero pair as unset', () => {
  const hourly = parseOperative('OP-H', {
    firstName: 'Ada',
    lastName: 'Hour',
    email: 'ada@x.com',
    payBasis: 'hourly',
    hourlyRate: 18.5,
    dayRate: 200,
  })
  assert.equal(hourly.ok, true)
  if (hourly.ok) {
    assert.equal(hourly.value.payBasis, 'hourly')
    assert.equal(hourly.value.hourlyRate, 18.5)
    assert.equal(hourly.value.dayRate, undefined)
  }
  const unset = parseOperative('OP-Z', {
    firstName: 'Bo',
    lastName: 'Zero',
    email: 'bo@x.com',
    dayRate: 0,
    hourlyRate: 0,
  })
  assert.equal(unset.ok, true)
  if (unset.ok) {
    assert.equal(unset.value.payBasis, undefined)
    assert.equal(unset.value.dayRate, undefined)
  }
  const legacy = parseOperative('OP-D', {
    firstName: 'Cy',
    lastName: 'Day',
    email: 'cy@x.com',
    dayRate: 200,
    hourlyRate: 200,
  })
  assert.equal(legacy.ok, true)
  if (legacy.ok) {
    assert.equal(legacy.value.payBasis, 'day')
    assert.equal(legacy.value.dayRate, 200)
  }
  const now = new Date('2026-01-01T00:00:00Z')
  const saved = serializeOperative({
    id: 'CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC',
    firstName: 'Ada',
    lastName: 'Hour',
    email: 'ada@x.com',
    startDate: now,
    payBasis: 'hourly',
    hourlyRate: 18.5,
    dayRate: 200,
    skills: [],
    qualifications: [],
    isActive: true,
    organizationId: 'org1',
    createdAt: now,
    updatedAt: now,
  })
  assert.equal(saved.payBasis, 'hourly')
  assert.equal(saved.hourlyRate, 18.5)
  assert.equal(saved.dayRate, 0)
})

test('parseOperative reads qualification expiry and certificate maps', () => {
  const expiry = new Date('2027-03-01T00:00:00Z')
  const result = parseOperative('OP1', {
    firstName: 'Ada',
    lastName: 'Booked',
    email: 'ada@x.com',
    qualificationExpiryDates: { q1: expiry },
    qualificationCertificateURLs: { q1: 'https://example.com/cscs.pdf' },
  })
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.value.qualificationCertificateURLs?.q1, 'https://example.com/cscs.pdf')
    assert.equal(result.value.qualificationExpiryDates?.q1?.toISOString(), expiry.toISOString())
  }
})

test('parseBooking reads custom hours from Timestamp clock values (organisation zone, not the host zone)', () => {
  // 06:00 and 22:00 BST (Europe/London, the default organisation zone) on 16 Sep 2026, as fixed instants.
  const start = new Date('2026-09-16T05:00:00Z')
  const end = new Date('2026-09-16T21:00:00Z')
  const result = parseBooking('ID', {
    operativeId: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    projectId: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
    date: new Date('2026-09-16T00:00:00Z'),
    timeSlot: 'CUSTOM_HOURS',
    bookedBy: 'Farnie',
    status: 'Confirmed',
    workStartTime: start,
    workEndTime: end,
  })
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.value.workStartTime, '06:00')
    assert.equal(result.value.workEndTime, '22:00')
  }
})

test('parseBooking skips missing operativeId', () => {
  const result = parseBooking('ID', {
    projectId: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
    date: new Date(),
    timeSlot: 'AM',
    bookedBy: 'X',
    status: 'Confirmed',
  })
  assert.equal(result.ok, false)
})

test('serializeBooking writes Title-Case status and rejects empty bookedBy', () => {
  assert.equal(normalizeBookingStatus('pending'), 'Tentative')
  const payload = serializeBooking({
    id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    operativeId: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
    projectId: 'CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC',
    date: new Date(),
    timeSlot: 'FULL DAY',
    bookedBy: 'Farnie',
    status: 'confirmed',
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  assert.equal(payload.status, 'Confirmed')
  assert.equal(payload.timeSlot, 'FULL DAY')
  assert.throws(
    () =>
      serializeBooking({
        id: 'A',
        operativeId: 'B',
        projectId: 'C',
        date: new Date(),
        timeSlot: 'AM',
        bookedBy: '',
        status: 'Confirmed',
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    IosWriteValidationError
  )
})

test('employmentType writes self_employed and reads selfEmployed', () => {
  assert.equal(normalizeEmploymentType('selfEmployed'), 'self_employed')
  assert.equal(normalizeEmploymentType('paye'), 'paye')
})

test('serializeProject keeps a stored manager name and omits notes', () => {
  const payload = serializeProject({
    id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    organizationId: 'ORG',
    jobNumber: '100',
    siteName: 'Hall',
    addressLine1: '1 High St',
    townCity: 'London',
    postcode: 'SW1A 1AA',
    client: { id: 'C', name: 'Acme', createdAt: new Date(), updatedAt: new Date() },
    startDate: new Date(),
    endDate: new Date(),
    jobType: 'CAT A',
    isLive: true,
    managerName: 'Farnie',
    hiddenOperativeUserIds: ['op-1'],
  })
  assert.equal(payload.manager, 'Farnie')
  // 1.33.0: the managers' hide list is never written (a stored one is left in place); the operatives' list is.
  assert.equal('hiddenManagerUserIds' in payload, false)
  assert.deepEqual(payload.hiddenOperativeUserIds, ['op-1'])
  assert.equal('notes' in payload, false)
  assert.equal('id' in payload, false)
})

test('serializeProject does not invent Custom or write hide lists (1.33.0)', () => {
  const payload = serializeProject({
    id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    organizationId: 'ORG',
    jobNumber: '100',
    siteName: 'Hall',
    addressLine1: '1 High St',
    townCity: 'London',
    postcode: 'SW1A 1AA',
    client: { id: 'C', name: 'Acme', createdAt: new Date(), updatedAt: new Date() },
    startDate: new Date(),
    endDate: new Date(),
    jobType: 'CAT A',
    isLive: true,
  })
  assert.equal('manager' in payload, false)
  assert.equal('hiddenManagerUserIds' in payload, false)
  assert.equal('hiddenOperativeUserIds' in payload, false)
})

test('serializeBooking keeps group and overtime multiplier and does not delete them when unread', () => {
  const kept = serializeBooking({
    id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    operativeId: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
    projectId: 'CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC',
    date: new Date(),
    timeSlot: 'FULL DAY',
    bookedBy: 'Farnie',
    status: 'Confirmed',
    createdAt: new Date(),
    updatedAt: new Date(),
    bookingGroupId: 'GROUP-1',
    otMultiplierOverride: 1.5,
  })
  assert.equal(kept.bookingGroupId, 'GROUP-1')
  assert.equal(kept.otMultiplierOverride, 1.5)

  const unread = serializeBooking({
    id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',
    operativeId: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
    projectId: 'CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC',
    date: new Date(),
    timeSlot: 'AM',
    bookedBy: 'Farnie',
    status: 'Confirmed',
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  assert.equal('bookingGroupId' in unread, false)
  assert.equal('otMultiplierOverride' in unread, false)
})

test('1.190.0 the ids an account stores for others on its email are kept beside the list’s own, for linking a former person', () => {
  const read = (sameEmailUserIds: unknown) => {
    const parsed = parseAppUserDocument('u-kim', { email: 'kim@site.example', organizationId: 'org', firstName: 'Kim', surname: 'Roe', sameEmailUserIds })
    assert.ok(parsed.ok)
    return parsed.value
  }
  assert.deepEqual(read(['old-kim', ' ', 7]).storedSameEmailUserIds, ['old-kim'])
  for (const none of [undefined, null, [], 'old-kim']) assert.equal(read(none).storedSameEmailUserIds, undefined)
  assert.equal('storedSameEmailUserIds' in serializeUser(read(['old-kim'])), false)
})
