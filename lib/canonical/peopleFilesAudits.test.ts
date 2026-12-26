import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as R from './index'
import { editUserTaxIdsSectionShown } from '../staff/editUserSections'
import type { User } from '../../types'
import { CODES, EDIT_USER, PASSED_ON, PDF_NOTICES, PHOTO_ANSWERS, REPLACES, TAX_VIEWS } from './peopleFilesAudits.samples'

const answers = <T>(cases: Record<string, T>, ask: (input: T) => unknown) =>
  Object.fromEntries(Object.entries(cases).map(([name, input]) => [name, ask(input)]))

test('89: passing company B on never writes the account of somebody whose own company is another one', () => {
  const writes = R.superAdminTransferWrites(PASSED_ON)!
  assert.deepEqual(writes.map((write) => write.path), [
    'organizations/B', 'users/ANN', 'users/ANN/orgMemberships/B', 'users/SAM/orgMemberships/B',
  ])
  assert.equal(writes[3].fields.isSuperAdmin, false)
  assert.equal(writes[3].fields['permissions.annualLeaveSelfBook'], true)
  // At home, and for an account that names no company, as before.
  for (const organizationId of ['B', 'organizations/b', null]) {
    const roster = PASSED_ON.roster.map((row) => (row.id === 'SAM' ? { ...row, organizationId } : row))
    assert.ok(R.superAdminTransferWrites({ ...PASSED_ON, roster } as never)!.some((write) => write.path === 'users/SAM'), String(organizationId))
  }
})

test('91: the VAT and UTR boxes are not shown in another company; who may have the numbers on a PDF is as before', () => {
  assert.deepEqual(answers(TAX_VIEWS, R.sensitiveProfileBoxesShown), {
    'an admin, a person of another company': false,
    'the person themselves, in another company': true,
    'an admin, in their own company': true,
    'an admin, an account that names no company': true,
    'a manager, in their own company': false,
  })
  // Timesheets, invoices and exports ask this one, which knows no companies.
  assert.equal(R.canViewSensitiveProfile(TAX_VIEWS['an admin, a person of another company']), true)
  assert.deepEqual(answers(EDIT_USER, (args) => R.editUserAccess(...args).sections.sensitive), {
    'an admin, a person of another company': false,
    'an admin, somebody of their own company': true,
    'their own page in another company': true,
  })
  const target = { id: 'SAM', email: 'sam@x.test' } as User
  assert.equal(editUserTaxIdsSectionShown({ target, viewerMaySee: false, shownBefore: true, ownCompanyElsewhere: true }), false)
  assert.equal(editUserTaxIdsSectionShown({ target, viewerMaySee: true, shownBefore: true, ownCompanyElsewhere: true }), true)
  assert.equal(editUserTaxIdsSectionShown({ target, viewerMaySee: false, shownBefore: true, ownCompanyElsewhere: false }), true)
})

test('92: an email is changed in the person’s own company only', () => {
  const save = { organizationId: 'B', homeOrganizationId: 'A', changedFields: ['email', 'updatedAt'], firstName: 'Sam' }
  assert.equal(R.homeCompanyEditRefusal(save), "Change this in Sam's own company.")
  assert.equal(R.homeCompanyEditRefusal({ ...save, isSelf: true }), null)
  assert.equal(R.homeCompanyEditRefusal({ ...save, organizationId: 'A' }), null)
  assert.equal(R.homeCompanyEditRefusal({ ...save, homeOrganizationId: null }), null)
  const identity = { firstName: 'Sam', surname: 'Lee', email: 'sam@x.test', mobileNumber: '' }
  const plan = R.personIdentityWrites({
    organizationId: 'B', person: { id: 'SAM' }, homeOrganizationId: 'A', opened: identity, stored: identity,
    next: { ...identity, email: 'new@x.test' }, writer: { userId: 'ANN', isAdmin: true, platform: 'web' },
    sameEmailAccounts: [], staffRows: [], nowMs: 1,
  } as never)
  assert.equal(plan.refusal, "Change this in Sam's own company.")
  assert.deepEqual(plan.writes, [])
})

test('152: an online Replace that did not save says it in plain words, never the server’s', () => {
  assert.deepEqual(answers(REPLACES, R.onlineReplaceFailureMessage), {
    'refused': R.BOOKING_REPLACE_REFUSED_MESSAGE,
    'refused, the job is no longer theirs': 'You can only change bookings on jobs you manage.',
    'refused, now an operative': "Only admins and the job's managers can change bookings.",
    'the booking is gone': R.BOOKING_REPLACE_ALREADY_GONE_MESSAGE,
    'the signal dropped': R.BOOKING_REPLACE_NOT_CONFIRMED_MESSAGE,
    'a time limit': R.BOOKING_REPLACE_NOT_CONFIRMED_MESSAGE,
    'no code': R.BOOKING_REPLACE_NOT_CONFIRMED_MESSAGE,
  })
})

test('153: a library entry never shows its own id as its code', () => {
  assert.deepEqual(answers(CODES, (args) => R.qualificationShownCode(...args)), {
    'its own id': null, 'a starter entry': 'GAS-CCN1', 'a code somebody typed': 'JIB-1', 'none': null, 'blank': null,
  })
  const [id, code] = CODES['its own id']
  assert.equal(R.parseQualificationDocument(id, { name: 'First aid', code })?.code, null)
})

test('156, 157, 159, 162: the words', () => {
  assert.equal(R.SUPER_ADMIN_CHANGE_SUBTITLE, 'Pick another administrator to take over.')
  assert.equal(R.superAdminChangedText({ firstName: 'Ann ', surname: 'Lee' }), 'Ownership transferred. Ann Lee is now Super Admin.')
  assert.equal(R.superAdminChangedText({ email: 'ann@x.test' }), 'Ownership transferred. ann@x.test is now Super Admin.')
  assert.equal(R.TIMESHEET_UTR_BLANK_MESSAGE, 'Your UTR number is currently blank. Please fill this in via My Profile in Settings to ensure prompt payment.')
  assert.equal(R.orgComplianceShareLinksHeading(2), 'Active share links · 2')
  const { bold, rest } = R.variationLabourTwinWarning('Electrician', 7.5)
  assert.equal(bold + rest, 'Electrician is already on this variation at 7.5 hrs each. Merge them into one line, or add a second line if this was a separate visit.')
  assert.match(R.variationLabourTwinWarning('Electrician', 8).rest, /^ at 8 hrs each\./)
})

test('163: the report link is offered on one’s own certificate, and never while a file uploads', () => {
  const own = { surface: 'qualification_certificate', viewerUserId: 'SAM', ownerUserId: 'SAM' } as const
  assert.equal(R.fileReportAllowed(own), true)
  assert.equal(R.fileReportAllowed({ ...own, uploading: true }), false)
})

test('164: which answers mean a photo is gone, and what is said', () => {
  const said = PHOTO_ANSWERS.map((input) => `${input.status}${input.drawable === false ? ' no picture' : ''} ${R.siteAuditPhotoAnswer(input)}`)
  assert.deepEqual(said, [
    '200 shown', '200 no picture never', '400 never', '401 tryAgain', '403 tryAgain', '404 never', '408 tryAgain', '410 never',
    '413 never', '429 tryAgain', '500 tryAgain', '503 tryAgain', 'null tryAgain',
  ])
  const notice = answers(PDF_NOTICES, R.siteAuditPdfPhotosNotice)
  assert.equal(notice['every photo is in it'], null)
  assert.equal(
    notice['two are gone, a phone'],
    'The PDF was made, but 2 of 3 photos could not be read (the file is missing, too large, or not a picture this phone can show) and are shown as grey boxes.'
  )
  assert.match(String(notice['all are gone, a browser']), /^The PDF was made, but all 3 photos .* this browser can show\) and are shown as grey boxes\.$/)
  assert.equal(
    notice['the only one is gone, a phone'],
    'The PDF was made, but the photo could not be read (the file is missing, too large, or not a picture this phone can show) and is shown as a grey box.'
  )
  assert.equal(
    R.siteAuditPhotosNotLoadedText({ photos: 1, notLoaded: 1 }),
    'The PDF was made, but the photo could not be loaded and is shown as a grey box. Check the connection and try again.'
  )
  assert.match(String(R.siteAuditPhotosNotLoadedText({ photos: 3, notLoaded: 1 })), /but 1 of 3 photos could not be loaded and is shown as a grey box\./)
  assert.equal(notice['one is gone, one can still load'], R.siteAuditPhotosNotLoadedText({ photos: 3, notLoaded: 2 }))
})

test('165: one size for a profile photo, an audit photo and a photo in an audit’s PDF', () => {
  assert.equal(R.PROFILE_PHOTO_SPEC.side, 512)
  assert.equal(R.PROFILE_PHOTO_PHONE_REDRAW.maxLongEdge, 512)
  assert.equal(R.SITE_AUDIT_PDF_PHOTO_SPEC.maxLongEdge, R.SITE_AUDIT_PHOTO_SPEC.maxLongEdge)
})
