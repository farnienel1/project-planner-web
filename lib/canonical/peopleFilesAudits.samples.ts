/**
 * Contract fixtures for the owner's list of 26 December, people, files and site audits (89, 91, 92, 152, 153, 156, 157, 159,
 * 162, 164, 165). Plain JSON in; the expected answers are the rulebook's.
 */
import { onlineReplaceFailureMessage } from './bookingSaveText'
import { orgComplianceShareLinksHeading } from './orgComplianceShareLinks'
import { superAdminTransferWrites } from './peopleAccess'
import { qualificationShownCode } from './peopleDocuments'
import { sensitiveProfileBoxesShown } from './sensitiveProfile'
import { siteAuditPdfPhotosNotice, siteAuditPhotoAnswer } from './siteAuditPhotos'
import { superAdminChangedText } from './superAdminChange'
import { editUserAccess } from './userForms'
import { variationLabourTwinWarning } from './variations'

const ENTRY = '6B04F81D-A55E-41D2-8676-ECD116AD8450'

const admin = (id: string, over: object = {}) => ({ id, email: `${id.toLowerCase()}@x.test`, role: 'admin', adminAccess: true, organizationId: 'B', ...over })
/** SAM is the Super Admin of B; his own company is A. ANN is an admin of B, her own company. */
export const PASSED_ON = {
  organizationId: 'B',
  fromUserId: 'SAM',
  toUserId: 'ANN',
  previousCreatorUserId: 'SAM',
  roster: [admin('SAM', { organizationId: 'A', isSuperAdmin: true }), admin('ANN'), admin('BEN')],
}

type Replace = Parameters<typeof onlineReplaceFailureMessage>[0]
export const REPLACES: Record<string, Replace> = {
  'refused': { code: 'permission-denied' },
  'refused, the job is no longer theirs': { code: 'firestore/permission-denied', mayWrite: false, changesBookings: true },
  'refused, now an operative': { code: 'permission-denied', mayWrite: false, changesBookings: false },
  'the booking is gone': { code: 'not-found' },
  'the signal dropped': { code: 'unavailable' },
  'a time limit': { code: 'deadline-exceeded', mayWrite: false },
  'no code': {},
}

export const CODES: Record<string, [documentId: string, storedCode: unknown]> = {
  'its own id': [ENTRY, ENTRY.toLowerCase()],
  'a starter entry': ['GAS-CCN1', 'GAS-CCN1'],
  'a code somebody typed': [ENTRY, ' JIB-1 '],
  'none': [ENTRY, null],
  'blank': [ENTRY, '  '],
}

const viewer = { isSuperAdmin: false, isAdmin: true, isManager: false, isOperativeMode: false }
type View = Parameters<typeof sensitiveProfileBoxesShown>[0]
export const TAX_VIEWS: Record<string, View> = {
  'an admin, a person of another company': { viewerRole: viewer, viewerUserId: 'ANN', subjectUserId: 'SAM', organizationId: 'B', homeOrganizationId: 'A' },
  'the person themselves, in another company': { viewerRole: viewer, viewerUserId: 'SAM', subjectUserId: 'SAM', organizationId: 'B', homeOrganizationId: 'A' },
  'an admin, in their own company': { viewerRole: viewer, viewerUserId: 'ANN', subjectUserId: 'SAM', organizationId: 'a', homeOrganizationId: 'organizations/A' },
  'an admin, an account that names no company': { viewerRole: viewer, viewerUserId: 'ANN', subjectUserId: 'SAM', organizationId: 'B', homeOrganizationId: null },
  'a manager, in their own company': { viewerRole: { ...viewer, isAdmin: false, isManager: true }, viewerUserId: 'MIA', subjectUserId: 'SAM', organizationId: 'A', homeOrganizationId: 'A' },
}

type Access = Parameters<typeof editUserAccess>
export const EDIT_USER: Record<string, Access> = {
  'an admin, a person of another company': [admin('ANN'), admin('SAM', { organizationId: 'A', role: 'manager', adminAccess: false, manager: true }), { organizationId: 'B' }],
  'an admin, somebody of their own company': [admin('ANN'), admin('BEN'), { organizationId: 'b' }],
  'their own page in another company': [admin('SAM', { organizationId: 'A' }), admin('SAM', { organizationId: 'A' }), { organizationId: 'B' }],
}

export const PHOTO_ANSWERS: ReadonlyArray<Parameters<typeof siteAuditPhotoAnswer>[0]> = [
  { status: 200 },
  { status: 200, drawable: false },
  ...[400, 401, 403, 404, 408, 410, 413, 429, 500, 503].map((status) => ({ status })),
  { status: null },
]

export const PDF_NOTICES: Record<string, Parameters<typeof siteAuditPdfPhotosNotice>[0]> = {
  'every photo is in it': { photos: 3, photosNotDrawn: 0 },
  'two are gone, a phone': { photos: 3, photosNotDrawn: 2, photosUnreadable: 2, device: 'phone' },
  'all are gone, a browser': { photos: 3, photosNotDrawn: 3, photosUnreadable: 3 },
  'the only one is gone, a phone': { photos: 1, photosNotDrawn: 1, photosUnreadable: 1, device: 'phone' },
  'one is gone, one can still load': { photos: 3, photosNotDrawn: 2, photosUnreadable: 1, device: 'phone' },
}

export function peopleFilesAuditsCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  push('superAdminTransferWrites', 'the outgoing Super Admin’s own company is another one', [PASSED_ON], superAdminTransferWrites as never)
  for (const [name, input] of Object.entries(REPLACES)) push('onlineReplaceFailureMessage', name, [input], onlineReplaceFailureMessage as never)
  for (const [name, args] of Object.entries(CODES)) push('qualificationShownCode', name, args, qualificationShownCode as never)
  for (const [name, input] of Object.entries(TAX_VIEWS)) push('sensitiveProfileBoxesShown', name, [input], sensitiveProfileBoxesShown as never)
  for (const [name, args] of Object.entries(EDIT_USER)) push('editUserAccess', name, args as unknown[], editUserAccess as never)
  push('superAdminChangedText', 'a name', [{ firstName: 'Ann ', surname: 'Lee', email: 'ann@x.test' }], superAdminChangedText as never)
  push('superAdminChangedText', 'no name', [{ firstName: '', email: 'ann@x.test' }], superAdminChangedText as never)
  push('orgComplianceShareLinksHeading', 'two links', [2], orgComplianceShareLinksHeading as never)
  for (const hours of [8, 7.5, null]) push('variationLabourTwinWarning', `${hours} hours each`, ['Electrician', hours], variationLabourTwinWarning as never)
  for (const input of PHOTO_ANSWERS) push('siteAuditPhotoAnswer', JSON.stringify(input), [input], siteAuditPhotoAnswer as never)
  for (const [name, input] of Object.entries(PDF_NOTICES)) push('siteAuditPdfPhotosNotice', name, [input], siteAuditPdfPhotosNotice as never)
  return out
}
