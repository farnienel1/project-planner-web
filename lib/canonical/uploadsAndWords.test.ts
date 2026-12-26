/** The line of an insurance share link, the map centre, uploads on the Health & Safety page, RAMS signatures. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { SHARE_LINK } from './accountsLinksNotices.samples'
import {
  COMPANY,
  DOCUMENT_UPLOADS,
  JOB_WITH_REQUEST,
  RAMS_PEOPLE,
  RAMS_SIGNATURES,
  RAMS_UPLOADS,
  TALK_UPLOADS,
  uploadsAndWordsCases,
} from './uploadsAndWords.samples'
import {
  APP_CHECK_HEADER,
  APP_CHECK_PHONE_ROUTES,
  APP_UPDATE_REQUIRED_MESSAGE,
  APP_UPDATE_REQUIRED_TITLE,
  COUNTRY_CAPITAL_POINTS,
  ORG_COMPLIANCE_SHARE_CREATED_CARD,
  companyMapCentre,
  companyMapCentreQuery,
  companyMapCentreStays,
  companyMapDefaultText,
  dailyOverviewMayPublish,
  healthSafetyDocumentWriteFields,
  newCompanyToolboxTalk,
  healthSafetyCategoryText,
  newOtherHealthSafetyDocument,
  newRamsDocument,
  orgComplianceShareLinkRowText,
  parseHealthSafetyDocument,
  ramsDocumentStatus,
  ramsRecipientChoices,
  ramsSignatureWrite,
} from './index'

type Row = Record<string, unknown>

test('the contract samples have a name of their own each', () => {
  const names = uploadsAndWordsCases().map((sample) => `${sample.function}: ${sample.name}`)
  assert.equal(new Set(names).size, names.length)
})

// MARK: - P110

test("P110: a link's line is in the company's time zone, and the card after making one", () => {
  const line = (link: Partial<typeof SHARE_LINK>, zone = 'Europe/London') => orgComplianceShareLinkRowText({ ...SHARE_LINK, ...link }, zone).text
  assert.equal(line({}), '3 documents · Expires 18 Dec 2026, 14:05 · Opened 2 times')
  assert.equal(line({}, 'Australia/Sydney'), '3 documents · Expires 19 Dec 2026, 01:05 · Opened 2 times')
  assert.equal(line({ documents: ['insurance:doc-1'], openCount: 1, expiresAtMs: null }), '1 document · Opened 1 time')
  const stopped = orgComplianceShareLinkRowText({ ...SHARE_LINK, state: 'active', creatorStopped: true }, 'Europe/London')
  assert.equal(stopped.text, `${line({})} · ${stopped.warning}`)
  assert.equal(stopped.warning, 'Stopped — creator is no longer an admin')
  assert.equal(`${stopped.title} · ${stopped.detail}`, line({}), 'the pieces are the same words')
  assert.equal(ORG_COMPLIANCE_SHARE_CREATED_CARD.heading, 'Share link (works for 7 days, read only)')
  assert.equal(ORG_COMPLIANCE_SHARE_CREATED_CARD.copied, 'Link copied.')
})

// MARK: - P111 (e)

test('P111 e: the whole address is looked up', () => {
  assert.equal(companyMapCentreQuery(COMPANY), '1 High Street, Unit 4, Leeds, LS1 1AA')
  assert.equal(companyMapCentreQuery({ ...COMPANY, hasOfficeAddress: false }), null)
  assert.equal(companyMapCentreQuery({ hasOfficeAddress: true, officeAddressLine1: ' ', officeAddressLine2: '', officeCity: '', officeCounty: '', officePostcode: '' }), null)
})

test("P111 e: an address that is not found shows the capital of the company's country, as on the iPhone", () => {
  const london = { latitude: 51.5074, longitude: -0.1278 }
  const at = (countryCode: string, geocoded: { latitude: number; longitude: number } | null = null) => companyMapCentre({ geocoded, countryCode })
  assert.deepEqual(at('GB', { latitude: 0, longitude: 1 }), { latitude: 0, longitude: 1 })
  assert.deepEqual(at('ie'), { latitude: 53.3498, longitude: -6.2603 })
  for (const countryCode of ['GB', 'ZA', '']) assert.deepEqual(at(countryCode), london, countryCode)
  assert.deepEqual(at('GB', { latitude: 0, longitude: 0 }), london, '0, 0 is no place')
})

test('P111 e: a save that leaves the address alone leaves the centre alone; a capital under an address is looked up again', () => {
  const stored = { ...COMPANY, countryCode: 'GB', defaultLatitude: 53.79, defaultLongitude: -1.54 }
  const stays = (details: object, over: object | null = {}) => companyMapCentreStays({ ...COMPANY, countryCode: 'GB', ...details }, over && { ...stored, ...over })
  assert.equal(stays({}), true)
  assert.equal(stays({ officeCity: ` ${COMPANY.officeCity} `, countryCode: 'gb' }), true)
  for (const line of ['officeAddressLine1', 'officeAddressLine2', 'officeCity', 'officeCounty', 'officePostcode']) assert.equal(stays({ [line]: 'New' }), false, line)
  assert.equal(stays({ countryCode: 'IE' }), false)
  assert.equal(stays({ hasOfficeAddress: false }), false, 'the office was taken off')
  assert.equal(stays({}, null), false, 'nothing stored')
  assert.equal(stays({}, { defaultLatitude: null }), false)
  assert.equal(stays({}, { defaultLatitude: 0, defaultLongitude: 0 }), false)
  const london = { defaultLatitude: 51.5074, defaultLongitude: -0.1278 }
  assert.equal(stays({}, london), false, 'not found last time')
  assert.equal(stays({ hasOfficeAddress: false }, { ...london, hasOfficeAddress: false }), true, 'no address, nothing to look up')
})

// MARK: - P709

test('P709: a new RAMS counts its version up from the same title, and is not stored twice', () => {
  const used = newRamsDocument(RAMS_UPLOADS['the title was used before'])!
  assert.deepEqual([used.row.title, used.row.version, used.row.status], ['roof rams', 4, 'Active'])
  assert.deepEqual(used.timestampFields, ['uploadedAt', 'reviewDate'])
  const first = newRamsDocument(RAMS_UPLOADS['a new title, no file'])!
  assert.deepEqual(first, {
    row: { id: 'new-1', title: 'Scaffold', trade: 'General', version: 1, status: 'Active', uploadedAt: Date.UTC(2026, 11, 21, 14, 5) },
    timestampFields: ['uploadedAt'],
  })
  assert.equal(newRamsDocument(RAMS_UPLOADS['stored already']), null, 'whatever the letter case of the id')
})

test('P709: an H&S document and a company talk, and how each reads back', () => {
  const trade = newOtherHealthSafetyDocument(DOCUMENT_UPLOADS['for the trade'])!.row
  const site = newOtherHealthSafetyDocument(DOCUMENT_UPLOADS['for the whole site, for the client too'])!.row
  assert.deepEqual([trade.category, trade.issuableToClient, site.category, site.issuableToClient], ['Trade', false, 'site_wide', true])
  assert.equal(newOtherHealthSafetyDocument(DOCUMENT_UPLOADS['stored already']), null)
  assert.deepEqual(['site_wide', 'Trade', 'trade', null].map(healthSafetyCategoryText), ['Site Wide', 'Trade', 'Trade', ''])

  const talk = newCompanyToolboxTalk(TALK_UPLOADS['for two trades'])!.row
  assert.deepEqual([talk.category, talk.isGeneral, talk.trades, talk.purpose, talk.keyPoints], ['Working at height', false, ['Roofing', 'Electrician'], 'Why', ['One']])
  const general = newCompanyToolboxTalk(TALK_UPLOADS['a general one'])!.row
  assert.deepEqual([general.category, general.isGeneral, general.trades], ['General', true, []])
  assert.equal(newCompanyToolboxTalk(TALK_UPLOADS['stored already']), null)

  const rams = newRamsDocument(RAMS_UPLOADS['the title was used before'])!.row
  const write = healthSafetyDocumentWriteFields(null, { ramsDocuments: [rams], otherDocuments: [site], talks: [talk] }, { keepStoredRows: true })
  const read = parseHealthSafetyDocument(write.set)
  assert.deepEqual([read.ramsDocuments[0].version, read.ramsDocuments[0].attachedDocTitles, read.otherDocuments[0].issuableToClient, read.talks[0].title], [4, ['Method'], true, 'roof rams'])
})

test('P709: "Active" and "live" are shown as the same status', () => {
  for (const status of ['Active', 'live', ' LIVE ']) assert.deepEqual(ramsDocumentStatus(status), { text: 'Active', active: true })
  assert.deepEqual(ramsDocumentStatus('draft'), { text: 'Draft', active: false })
})

// MARK: - P710

test('P710: an upload asks nobody: the row it stores is the RAMS alone', () => {
  const { row } = newRamsDocument(RAMS_UPLOADS['the title was used before'])!
  assert.ok(!Object.keys(row).some((key) => /issue|recipient|signature/i.test(key)))
})

test('P710: only people who can sign are offered, the ones booked on the job under "Live"', () => {
  const all = ramsRecipientChoices(RAMS_PEOPLE)
  assert.deepEqual(all.eligibleUserIds.sort(), ['u-ann', 'u-bob', 'u-cat'], 'not Dee, who has not joined')
  assert.deepEqual([all.liveUserIds.sort(), all.trades.slice(0, 2), all.bookedText], [['u-ann', 'u-bob'], ['All', 'Live'], null], 'Cat is on another job')
  const none = ramsRecipientChoices({ ...RAMS_PEOPLE, bookings: [], managerSiteBookings: [], trade: 'Live' })
  assert.deepEqual([none.groups, none.emptyText, none.bookedText], [[], 'Nobody who can sign is booked on this job. Choose the people under "All".', 'Nobody who can sign is booked on this job. Choose the people under "All".'])
  const asked = ramsRecipientChoices({ ...RAMS_PEOPLE, alreadySentUserIds: ['u-ann', 'old-bob'], trade: 'Live' })
  assert.deepEqual([asked.groups, asked.emptyText, asked.bookedText], [[], 'Everybody booked on this job who can sign has been asked already.', null])
})

const signatures = (update: Row) => (update.signatures as Row[]).filter((row) => row.status === 'pending').map((row) => [row.issueId, row.userId])

test('P710: the first press makes one request with one signature a person; pressed again after a lost answer it writes nothing', () => {
  const press = RAMS_SIGNATURES['the first request, somebody chosen under two ids']
  const write = ramsSignatureWrite(press)
  const { issues } = write.update as { issues: Row[] }
  assert.deepEqual([write.action, issues.length, write.update.ramsDocuments], ['update', 2, undefined], 'what was stored stays')
  assert.deepEqual([issues[0].ramsDocumentId, issues[0].talkId, issues[0].status, issues[0].recipientUserIds], ['RAMS-2', '', 'awaiting', ['u-ann', 'u-bob']])
  assert.deepEqual(signatures(write.update), [['issue-9', 'u-ann'], ['issue-9', 'u-bob']])
  assert.deepEqual(write.timestampFields.filter((path) => path.includes('.0.')), ['issues.0.weekCommencing', 'issues.0.issuedAt'])
  // Point 69 (owner, 25 Dec): the people asked are told, never the sender, with a type an older app knows.
  assert.deepEqual(write.notices.map(({ type, title, message, userId, relatedId }) => [type, title, message, userId, relatedId]), [
    ['toolbox_talk_issued', 'RAMS to sign', 'Ann Roe asked you to sign Roof RAMS on Station Road.', 'u-bob', 'job-1'],
  ])
  const again = ramsSignatureWrite({ ...press, nowMs: press.nowMs + 9000, stored: { ...JOB_WITH_REQUEST, ...write.update } })
  assert.deepEqual([again.action, again.notices], ['none', write.notices], 'the same notice, so nobody is told twice')
})

test('P710: a RAMS has one request, and later people are added to it', () => {
  const more = ramsSignatureWrite(RAMS_SIGNATURES['one more person on the same request'])
  const issues = more.update.issues as Row[]
  assert.deepEqual(issues.map((row) => [row.id, row.recipientUserIds, row.status]), [['issue-1', ['u-bob', 'u-cat', 'u-ann'], 'awaiting']])
  assert.deepEqual([signatures(more.update), more.addedUserIds, more.notices], [[['issue-1', 'u-ann']], ['u-ann'], []], 'Ann sent it to herself')
  const none = ramsSignatureWrite(RAMS_SIGNATURES['nobody new'])
  assert.deepEqual([none.action, none.notices], ['none', []], 'Bob has it, under his old id too')
  // Only the new person is told, and again by the same press after a lost answer: the same id.
  const press = { ...RAMS_SIGNATURES['one more person, sent by somebody else'], earlierTry: null }
  const told = ramsSignatureWrite(press)
  assert.deepEqual(told.notices.map((row) => [row.userId, row.title]), [['u-ann', 'RAMS to sign']])
  const again = ramsSignatureWrite({ ...press, nowMs: press.nowMs + 9000, stored: { ...JOB_WITH_REQUEST, ...told.update }, earlierTry: { nowMs: press.nowMs, addedUserIds: ['u-ann'] } })
  assert.deepEqual([again.action, again.notices], ['none', told.notices])
})

test('P710: an empty request is never stored, nor one for a RAMS that is gone', () => {
  const refusal = (name: string) => [ramsSignatureWrite(RAMS_SIGNATURES[name]).refusal, ramsSignatureWrite(RAMS_SIGNATURES[name]).update]
  assert.deepEqual(refusal('nobody chosen'), ['noRecipients', {}])
  assert.deepEqual(refusal('a RAMS that is not there'), ['missingIssue', {}])
  assert.deepEqual(refusal('a job with nothing stored'), ['missingIssue', {}])
})

// MARK: - 1.185.0

test('P837: where the map opens without an address, in the iPhone\'s words, for every capital in the list', () => {
  assert.equal(companyMapDefaultText('GB'), 'Map default: London, UK')
  assert.equal(companyMapDefaultText('ie'), 'Map default: Dublin, Ireland')
  assert.equal(companyMapDefaultText('US'), 'Map default: Washington, DC, United States')
  for (const unknown of ['ZA', '', null, undefined]) assert.equal(companyMapDefaultText(unknown), 'Map default: country capital')
  for (const code of Object.keys(COUNTRY_CAPITAL_POINTS)) assert.notEqual(companyMapDefaultText(code), 'Map default: country capital', code)
})

test('P817 b: nobody is unbooked while a booking list is still loading and empty', () => {
  const may = (bookingsLoading: boolean, bookingCount: number, managerLoading: boolean, managerBookingCount: number) =>
    dailyOverviewMayPublish({ bookingsLoading, bookingCount, managerLoading, managerBookingCount })
  assert.equal(may(true, 0, true, 0), false)
  assert.equal(may(false, 4, true, 0), false)
  assert.equal(may(true, 0, false, 3), false)
  assert.equal(may(true, 2, true, 1), true, 'rows of both are on screen')
  assert.equal(may(false, 0, false, 0), true, 'both have come and are empty')
})

test('P148, P149: the update screen\'s words and the App Check header', () => {
  assert.equal(APP_UPDATE_REQUIRED_TITLE, 'Update required')
  assert.equal(APP_UPDATE_REQUIRED_MESSAGE, 'This version of Project Planner is no longer supported. Update the app to keep using it.')
  assert.equal(APP_CHECK_HEADER, 'X-Firebase-AppCheck')
  assert.deepEqual(APP_CHECK_PHONE_ROUTES, ['sendEmail', '/api/account/delete'])
})
