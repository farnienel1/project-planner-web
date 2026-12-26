/**
 * Contract fixtures for the line of an insurance share link (P110), the company's map centre (P111 e), what an upload on
 * the Health & Safety page stores (P709) and a RAMS to be signed (P710). One block each. Plain JSON in; the expected
 * answers are the rulebook's.
 */
import { SHARE_LINK } from './accountsLinksNotices.samples'
import { companyMapCentre, companyMapCentreQuery, companyMapCentreStays, companyMapDefaultText } from './companyMapCentre'
import { dailyOverviewMayPublish } from './dailyOverview'
import { healthSafetyCategoryText, newCompanyToolboxTalk, newOtherHealthSafetyDocument, newRamsDocument, nextRamsVersion, ramsDocumentStatus } from './healthSafetyUploads'
import { orgComplianceShareLinkRowText } from './orgComplianceShareLinks'
import { ramsRecipientChoices, ramsSignatureRequest, ramsSignatureRows, ramsSignatureWrite } from './toolboxTalkIssuing'

const NOW = Date.UTC(2026, 11, 21, 14, 5)

/** P111 e. */
export const COMPANY = {
  hasOfficeAddress: true, officeAddressLine1: ' 1 High Street ', officeAddressLine2: 'Unit 4', officeCity: 'Leeds', officeCounty: '', officePostcode: 'LS1 1AA',
}

const UPLOAD = { id: 'new-1', title: ' roof rams ', nowMs: NOW, fileURL: 'https://files.example/new-1', fileName: 'roof.pdf' }
const STORED_RAMS = [{ id: 'rams-1', title: 'Roof RAMS', version: 1, status: 'live' }, { id: 'rams-2', title: 'Roof RAMS', version: '3', status: 'Active' }, { id: 'rams-3', title: 'Lift plan' }]
/** P709: a full upload, and one with only what must be typed. */
export const RAMS_UPLOADS = {
  'the title was used before': { ...UPLOAD, stored: STORED_RAMS, trade: 'Roofing', reviewDateMs: NOW + 864e5, attachedDocTitles: ['Method'] },
  'a new title, no file': { id: 'new-1', title: 'Scaffold', nowMs: NOW, stored: STORED_RAMS, trade: 'General' },
  'stored already': { ...UPLOAD, id: 'RAMS-1', stored: STORED_RAMS, trade: 'Roofing' },
}
export const DOCUMENT_UPLOADS = {
  'for the trade': { ...UPLOAD, stored: [], trade: 'Roofing' },
  'for the whole site, for the client too': { ...UPLOAD, stored: [], siteWide: true, issuableToClient: true },
  'stored already': { ...UPLOAD, stored: [{ id: 'new-1' }] },
}
export const TALK_UPLOADS = {
  'for two trades': { ...UPLOAD, stored: [], category: 'working at height', trades: ['Roofing', 'Electrician'], purpose: ' Why ', keyPoints: [' One ', ''], ownerOrganizationId: 'org-1' },
  'a general one': { ...UPLOAD, stored: [], general: true, trades: ['Roofing'] },
  'stored already': { ...UPLOAD, stored: [{ id: 'new-1' }] },
}

/** P710: Ann, Bob and Cat on the roster; Bob has an old id. */
const ROSTER = [
  { id: 'u-ann', firstName: 'Ann', surname: 'Roe', email: 'ann@site.example', role: 'manager', isActive: true, passwordSet: true, permissions: { manager: true } },
  { id: 'u-bob', firstName: 'Bob', surname: 'Lee', email: 'bob@site.example', formerUserIds: ['old-bob'], role: 'operative', isActive: true, passwordSet: true, permissions: { operativeMode: true } },
  { id: 'u-cat', firstName: 'Cat', surname: 'Ray', email: 'cat@site.example', role: 'operative', isActive: true, passwordSet: true, permissions: { operativeMode: true } },
  { id: 'u-dee', firstName: 'Dee', surname: 'May', email: 'dee@site.example', role: 'operative', isActive: true, passwordSet: false, permissions: { operativeMode: true } },
]
export const RAMS_PEOPLE = {
  users: ROSTER,
  jobId: 'job-1',
  bookings: [
    { projectId: 'JOB-1', operativeId: 'old-bob', status: 'confirmed' },
    { projectId: 'job-1', operativeId: 'u-dee', status: 'confirmed' },
    { projectId: 'job-2', operativeId: 'u-cat', status: 'confirmed' },
  ],
  managerSiteBookings: [{ locationId: 'job-1', locationType: 'project', userId: 'u-ann' }],
}
const ramsJob = { jobId: 'job-1', jobCollection: 'projects' as const, siteName: 'Station Road', roster: ROSTER, nowMs: NOW, sender: { id: 'u-ann' }, issueId: 'issue-9' }
/** A job with one RAMS that Bob and Cat were asked to sign; both did. */
export const JOB_WITH_REQUEST = {
  ramsDocuments: STORED_RAMS,
  issues: [{ id: 'issue-1', projectId: 'job-1', talkId: '', ramsDocumentId: 'rams-1', recipientUserIds: ['u-bob', 'u-cat'], status: 'complete' }],
  signatures: [{ id: 's-1', issueId: 'issue-1', userId: 'u-bob', status: 'signed' }, { id: 's-2', issueId: 'issue-1', userId: 'u-cat', status: 'signed' }],
}
/** Each is one press of "Send for signatures". */
export const RAMS_SIGNATURES: Record<string, Parameters<typeof ramsSignatureWrite>[0]> = {
  'the first request, somebody chosen under two ids': { ...ramsJob, stored: JOB_WITH_REQUEST, ramsDocument: { id: 'RAMS-2' }, recipientUserIds: ['u-ann', 'u-bob', 'old-bob'] },
  'one more person on the same request': { ...ramsJob, stored: JOB_WITH_REQUEST, ramsDocument: { id: 'rams-1' }, recipientUserIds: ['u-ann', 'old-bob'] },
  'one more person, sent by somebody else': { ...ramsJob, sender: { id: 'u-cat' }, stored: JOB_WITH_REQUEST, ramsDocument: { id: 'rams-1' }, recipientUserIds: ['u-ann', 'u-bob'] },
  'nobody new': { ...ramsJob, stored: JOB_WITH_REQUEST, ramsDocument: { id: 'rams-1' }, recipientUserIds: ['old-bob'] },
  'nobody chosen': { ...ramsJob, stored: JOB_WITH_REQUEST, ramsDocument: { id: 'rams-2' }, recipientUserIds: [] },
  'a RAMS that is not there': { ...ramsJob, stored: JOB_WITH_REQUEST, ramsDocument: { id: 'rams-7' }, recipientUserIds: ['u-cat'] },
  'a job with nothing stored': { ...ramsJob, stored: null, ramsDocument: { id: 'rams-1' }, recipientUserIds: ['u-cat'] },
}

type Sample = { function: string; name: string; args: unknown[]; expected: unknown }

export function uploadsAndWordsCases(): Sample[] {
  const out: Sample[] = []
  const push = (fn: string, name: string, args: unknown[], run: (...args: never[]) => unknown) => {
    out.push({ function: fn, name, args, expected: JSON.parse(JSON.stringify(run(...(args as never[])))) })
  }
  // P110.
  for (const zone of ['Europe/London', 'Australia/Sydney']) push('orgComplianceShareLinkRowText', zone, [SHARE_LINK, zone], orgComplianceShareLinkRowText as never)
  push('orgComplianceShareLinkRowText', 'one document, opened once, no end stored', [{ ...SHARE_LINK, documents: ['insurance:doc-1'], openCount: 1, expiresAtMs: null }, 'Europe/London'], orgComplianceShareLinkRowText as never)
  push('orgComplianceShareLinkRowText', 'stopped, its creator is no longer an admin', [{ ...SHARE_LINK, state: 'active', creatorStopped: true }, 'Europe/London'], orgComplianceShareLinkRowText as never)
  // P111 e.
  push('companyMapCentreQuery', 'the whole address', [COMPANY], companyMapCentreQuery as never)
  push('companyMapCentreQuery', 'no office address', [{ ...COMPANY, hasOfficeAddress: false }], companyMapCentreQuery as never)
  const centre = (name: string, geocoded: unknown, countryCode: string) => push('companyMapCentre', name, [{ geocoded, countryCode }], companyMapCentre as never)
  centre('found', { latitude: 53.79, longitude: -1.54 }, 'GB')
  centre('the map says 0, 0', { latitude: 0, longitude: 0 }, 'GB')
  for (const countryCode of ['GB', 'ie', 'ZA']) centre(`not found, ${countryCode}`, null, countryCode)
  const storedCentre = { ...COMPANY, countryCode: 'GB', defaultLatitude: 53.79, defaultLongitude: -1.54 }
  const stays = (name: string, details: object, stored: object | null) =>
    push('companyMapCentreStays', name, [{ ...COMPANY, countryCode: 'GB', ...details }, stored], companyMapCentreStays as never)
  stays('nothing of the address changed', {}, storedCentre)
  stays('another street', { officeAddressLine1: '2 High Street' }, storedCentre)
  stays('another country', { countryCode: 'IE' }, storedCentre)
  stays('the capital, not found last time', {}, { ...storedCentre, defaultLatitude: 51.5074, defaultLongitude: -0.1278 })
  stays('no centre stored', {}, { ...storedCentre, defaultLatitude: null, defaultLongitude: null })
  stays('nothing stored', {}, null)
  // P837.
  for (const countryCode of ['GB', 'uk', 'IE', 'AU', 'ZA', '']) push('companyMapDefaultText', countryCode || 'no country', [countryCode], companyMapDefaultText as never)
  // P817 b.
  const lists = (name: string, bookingsLoading: boolean, bookingCount: number, managerLoading: boolean, managerBookingCount: number) =>
    push('dailyOverviewMayPublish', name, [{ bookingsLoading, bookingCount, managerLoading, managerBookingCount }], dailyOverviewMayPublish as never)
  lists('both still loading, both empty', true, 0, true, 0)
  lists('one has come, the other is loading and empty', false, 4, true, 0)
  lists('both loading, rows of both on screen', true, 2, true, 1)
  lists('both have come and are empty', false, 0, false, 0)
  // P709.
  for (const title of ['ROOF rams', 'Lift plan', 'Scaffold']) push('nextRamsVersion', title, [STORED_RAMS, title], nextRamsVersion as never)
  for (const [name, input] of Object.entries(RAMS_UPLOADS)) push('newRamsDocument', name, [input], newRamsDocument as never)
  for (const [name, input] of Object.entries(DOCUMENT_UPLOADS)) push('newOtherHealthSafetyDocument', name, [input], newOtherHealthSafetyDocument as never)
  for (const category of ['site_wide', 'Trade', 'trade', '']) push('healthSafetyCategoryText', category || 'no category', [category], healthSafetyCategoryText as never)
  for (const [name, input] of Object.entries(TALK_UPLOADS)) push('newCompanyToolboxTalk', name, [input], newCompanyToolboxTalk as never)
  for (const status of ['Active', 'live', 'draft']) push('ramsDocumentStatus', status, [status], ramsDocumentStatus as never)
  // P710.
  const choices = (name: string, input: unknown) => push('ramsRecipientChoices', name, [input], ramsRecipientChoices as never)
  choices('everybody who can sign', RAMS_PEOPLE)
  choices('the people booked on the job', { ...RAMS_PEOPLE, trade: 'Live' })
  choices('nobody booked', { ...RAMS_PEOPLE, bookings: [], managerSiteBookings: [], trade: 'Live' })
  choices('everybody booked was asked', { ...RAMS_PEOPLE, alreadySentUserIds: ['u-ann', 'old-bob'], trade: 'Live' })
  for (const id of ['RAMS-1', 'rams-2', '']) push('ramsSignatureRequest', id || 'no id', [JOB_WITH_REQUEST.issues, id], ramsSignatureRequest as never)
  const { stored: _stored, ...press } = RAMS_SIGNATURES['the first request, somebody chosen under two ids']
  push('ramsSignatureRows', 'two people', [press], ramsSignatureRows as never)
  push('ramsSignatureRows', 'nobody', [{ ...press, recipientUserIds: [] }], ramsSignatureRows as never)
  for (const [name, input] of Object.entries(RAMS_SIGNATURES)) push('ramsSignatureWrite', name, [input], ramsSignatureWrite as never)
  return out
}
