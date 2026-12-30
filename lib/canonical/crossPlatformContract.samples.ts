/**
 * Builds `lib/canonical/cross-platform-contract.json` (rulebook 1.10.0). Not packed for iOS.
 *
 *   npx tsx lib/canonical/crossPlatformContract.samples.ts --write
 *
 * `webWritten` samples are produced here by the rulebook writers web calls (and the Timestamp conversion each web
 * store applies); `iosWritten` samples are copied from the iOS payload builders named in `iosWriter`. `expected` is
 * what `readCrossPlatformSample` returns. `crossPlatformContract.test.ts` fails when the file on disk differs from
 * what this module builds, so a write-shape or reader change regenerates the contract in the same change.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import * as rule1124 from './index'
import { BANK_HOLIDAY_DAY_KEYS_2026, NAGER_ROWS_2026 } from '../annualLeave/bankHolidayNagerRows.fixture'
import { annualLeaveAdjustmentCreateFields } from './annualLeaveAdjustments'
import { bankHolidayDayKeysForRegion, bankHolidayNagerCountry } from './bankHolidayRegions'
import { bookingWriteFields } from './bookings'
import { bookingCreateDocument, holidayRequestCreateDocument, isNewDocumentIdForm, subcontractorBookingCreateDocument } from './createWrites'
import { bookingBookedByText, bookingSavePlan } from './bookingSavePlan'
import { bookingConflictAnswerHolds } from './bookingReplace'
import { bookingCreatedNotice, holidayRequestNotice, notificationDocumentId } from './bookingLeaveNotices'
import { leaveRequestCheck } from './leaveRequestCheck'
import { notificationCreateDocument } from './createWrites'
import { bookingCreatedNotices, leaveRequesterName } from './bookingLeaveNotices'
import { bookingClashRowText, bookingSaveOutcome } from './bookingSaveText'
import { homePendingTasks, homeTaskLimitBanner, jobTaskLimitError } from './homeTasks'
import { homeQuickActionChoices, homeQuickActionDefaults, homeQuickActionLayout, homeQuickActionRemovable } from './homeQuickActions'
import { materialCatalogueImportPlan } from './materialCatalogueImport'
import { materialCatalogueItemFields, wholesalerFields } from './operationsDocuments'
import { jobCreateDocument, jobCreatedNotices, jobDurationText, jobFormDefaultEndDay, jobFormRequiredProgress, jobSaveFields } from './jobForm'
import { orgComplianceUpdateWriteFields } from './orgCompliance'
import { addUserDefaultLineManagers, addUserLeaveDays, editUserAccess, inviteDetailsError, inviteEmailValid, invitePlaceholderUserCreateFields, managerCreatedNotices, operativeCreatedNotices } from './userForms'
import { personDayHours, scheduleEmptyDayLabel, scheduleQuickAddTarget } from './scheduleQuickAdd'
import { homeUpNextBookerName } from './homeCards'
import { bookingOnSiteHours, bookingPersonHoursText, bookingWheelTimes, canBookStandardDayWindow, customHoursBookingFields, customHoursTimesError, scheduleBookingHoursTotals, schedulablePeople } from './bookingWizard'
import { employmentEffectiveLabel } from './userProfile'
import { staffTradeComplete, staffTradeLabel } from './staffTrade'
import { leavePicksSummary } from './leaveRequestCheck'
import { timesheetRowFigures } from './timesheetTotals'
import { bookingPayrollHours, bookingShiftLabel, formatOverviewHours } from './bookingTimes'
import { unbookedScanDays } from './engine'
import { homeHeaderDayLabel } from './englishText'
import { leaveCoverageRows } from './leaveCoverage'
import { DEFAULT_PAYROLL_POLICY } from './organizationSettings'
import { unbookedLabourRows } from './warningRows'
import { readCrossPlatformSample } from './crossPlatformContract'
import { navigationPages, type NavigationPageKey, type NavigationPagesOptions } from './navigationPages'
import { dailyOverviewDay, dailyOverviewRowSubtitle, dailyOverviewSettings, type DailyOverviewDayInput } from './dailyOverview'
import { holidayRequestWriteFields } from './leaveRequests'
import { LIVE_COLLECTIONS } from './liveSources'
import { orgMembershipWriteFields } from './orgMembership'
import { materialSendRecordCreateFields, jobTypesWriteFields, tradeTypeInventoryWriteFields } from './operationsDocuments'
import { payRateHistoryWriteFields } from './payRate'
import { notificationCreateFields, variationTradesWriteFields } from './recordsDocuments'
import { warningResolutionWriteFields } from './scheduleSources'
import { sensitiveProfileWriteFields } from './sensitiveProfile'
import { subcontractorDocumentAddWriteFields, subcontractorDocumentStoragePath } from './subcontractorDocuments'
import { subcontractorBookingCreateFields } from './workDocumentReaders'
import { deadlinesAndTasksCases } from './deadlinesAndTasks.samples'
import { clientCases } from './clients.samples'
import { twoPeopleSaveCases } from './twoPeopleSave.samples'
import { toolboxTalkCases } from './toolboxTalks.samples'
import { deadlineListCases } from './deadlineList.samples'
import { leaveRowsAndDeadlineCases } from './leaveRowsAndDeadlines.samples'
import { worksCardContractCases, type WorksCardContractCase } from './worksCards.samples'
import { launchJCases } from './launchJ.samples'
import { leaveDeadlineTaskWordsCases } from './leaveDeadlineTaskWords.samples'
import { qualificationLibraryCases } from './qualificationLibrary.samples'
import { readsAndSettingsCases } from './readsAndSettings.samples'
import { pendingBookingCases } from './offlinePendingBookings.samples'
import { offlineLookCases } from './offlineLook.samples'
import { timesheetEntryRowsCases } from './timesheetEntryRows.samples'
import { androidLastPagesCases } from './androidLastPages.samples'
import { overtimeReportTimesCases } from './overtimeReportTimes.samples'
import { androidAnswerCases } from './androidAnswers.samples'
import { androidScreenCheckCases } from './androidScreenChecks.samples'
import { androidLastRuleCases } from './androidLastRules.samples'
import { formsAuditsDeadlinesCases } from './formsAuditsDeadlines.samples'
import { accountsLinksNoticesCases } from './accountsLinksNotices.samples'
import { listsAndWordsCases } from './listsAndWords.samples'
import { lostAnswerCases } from './lostAnswer.samples'
import { subcontractorBookingRepeatCases } from './subcontractorBookingRepeat.samples'
import { noticesAndAccessCases } from './noticesAndAccess.samples'
import { keepingWorkCases } from './keepingWork.samples'
import { serverErrorReasonCases } from './serverErrorReason.samples'
import { shortWeeklyRunCases } from './shortWeeklyRun.samples'
import { uploadsAndWordsCases } from './uploadsAndWords.samples'
import { jobSpellingAndOwnSheetCases } from './jobSpellingsAndOwnSheet.samples'
import { formerPersonLinkCases } from './formerPersonLink.samples'
import { androidWaitingScreenCases } from './androidWaitingScreens.samples'
import { androidSignOffAndDeleteCases } from './androidSignOffAndDelete.samples'
import { ownReminderAndFilterCases } from './ownRemindersAndFilters.samples'
import { memberDetailsCases } from './memberDetails.samples'
import { ownCompanyCases } from './ownCompany.samples'
import { timesheetSmallFaultCases } from './timesheetSmallFaults.samples'
import { siteAuditEditCases } from './siteAuditEdit.samples'
import { peopleFilesAuditsCases } from './peopleFilesAudits.samples'
import { tidyUpCases } from './tidyUps.samples'
import { employmentChangeBackCases } from './employmentChangeBack.samples'
import { typedNotAddedCases } from './typedNotAdded.samples'
import { paymentRunTimesCases } from './paymentRunTimes.samples'
import { visitingOperativesManagerCases } from './visitingOperativesManager.samples'
import { staffEntriesCases } from './staffEntries.samples'

export const CONTRACT_TIME_ZONE = 'Europe/London'

type Doc = Record<string, unknown>
/**
 * 1.11.0: an iOS sample built by a rulebook writer carries `builder` — the writer, its exact input, the keys the app
 * turns from epoch ms into Timestamps, and the fields the app adds itself (server timestamps) — so iOS tests can
 * assert the exact document its builder writes, not a key subset. `iosWritten` is then exactly `data`.
 * `ios-legacy` samples are documents older iOS builds wrote: read-only cases the readers must still accept.
 */
export type ContractBuilder = { writer: string; input: Doc; timestampKeys?: string[]; appAdds?: Doc }
export type ContractSample = {
  platform: 'web' | 'ios' | 'ios-legacy'
  docId: string
  data: Doc
  builder?: ContractBuilder
  expected?: unknown
}
export type ContractCollection = {
  /** `LIVE_COLLECTIONS` id. */
  id: string
  reader: string
  readerOptions?: { projectId?: string }
  /** The web function that produces `webWritten` (rulebook writer or store). */
  webWriter: string
  /** The iOS builder that must produce `iosWritten`. */
  iosWriter: string
  samples: ContractSample[]
}

/** A Firestore Timestamp as both apps hand it to the rulebook. */
export function ts(iso: string): { seconds: number; nanoseconds: number } {
  const ms = Date.parse(iso)
  return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6 }
}
function tsMs(ms: number) {
  return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6 }
}

const CREATED = '2026-10-01T09:00:00.000Z'
const UPDATED = '2026-10-02T10:30:00.000Z'
const DAY = '2026-11-04T00:00:00.000Z'
const ORG = 'ORG-1'
const WEB_JOB = 'a1b2c3d4-0000-4000-8000-00000000000a'
const IOS_JOB = 'A1B2C3D4-0000-4000-8000-00000000000B'

function must<T>(value: T | null | undefined | { ok: false }): T {
  if (value == null || (typeof value === 'object' && 'ok' in (value as object) && (value as { ok: boolean }).ok === false)) {
    throw new Error('contract writer refused its sample')
  }
  return value as T
}

/**
 * 1.80.0: a firm's `documents` map with one insurance entry, as both apps write it — through the rulebook writer
 * `subcontractorDocumentAddWriteFields` (web `lib/subcontractors/subcontractorDocumentsWrites.ts`, iOS
 * `FirebaseBackend.uploadSubcontractorDocument`) — so the contract carries the 1.80.0 shape too.
 */
function subcontractorDocumentsSample(subcontractorId: string, uid: string, expiresOn: string | null): Doc {
  const uploadedAtMs = Date.parse(UPDATED)
  const path = must(subcontractorDocumentStoragePath({ organizationId: ORG, subcontractorId, uid, unixMs: uploadedAtMs, extension: 'pdf' }))
  const { set } = subcontractorDocumentAddWriteFields({}, {
    kind: 'insurance',
    subcontractorId,
    organizationId: ORG,
    entry: { path, name: 'Public liability.pdf', contentType: 'application/pdf', sizeBytes: 120000, uploadedAtMs, uploadedBy: uid, expiresOn },
  })
  return { insurance: must(set).value, rams: [] }
}

/** Web writes each `…Ms` / instant number as a Timestamp. */
function withTimestamps(fields: Doc, keys: string[]): Doc {
  const out: Doc = { ...fields }
  for (const key of keys) if (typeof out[key] === 'number') out[key] = tsMs(out[key] as number)
  return out
}

/** The web-written documents, from the writers web calls. Keyed by collection id. */
export function webWrittenSamples(): Record<string, { docId: string; data: Doc }> {
  const booking = must(bookingWriteFields({
    id: 'B0000000-0000-4000-8000-000000000001',
    operativeId: 'op-web-1',
    projectId: WEB_JOB,
    dateMs: Date.parse(DAY),
    timeSlot: 'FULL DAY',
    status: 'Confirmed',
    bookedBy: 'Ada Admin',
    notes: 'Bring keys',
    workStartTime: null,
    jobCollection: 'projects',
    createdAtMs: Date.parse(CREATED),
    updatedAtMs: Date.parse(UPDATED),
  })) as { ok: true; fields: Doc }
  const sub = must(subcontractorBookingCreateFields({
    id: 'S0000000-0000-4000-8000-000000000001',
    subcontractorId: 'SUB-1',
    projectId: WEB_JOB,
    dateMs: Date.parse(DAY),
    timeSlot: 'AM',
    bookedBy: 'Ada Admin',
    bookedContactIds: ['c-1'],
    bookedOperativeNames: ['Sam Sub'],
    jobCollection: 'projects',
    createdAtMs: Date.parse(CREATED),
  })) as { ok: true; fields: Doc }
  const leave = must(holidayRequestWriteFields({
    id: 'H0000000-0000-4000-8000-000000000001',
    organizationId: ORG,
    userId: 'user-web-1',
    startDayKey: '2026-11-04',
    endDayKey: '2026-11-06',
    timeSlot: 'FULL DAY',
    status: 'pending',
    timeZone: CONTRACT_TIME_ZONE,
  }))
  const { startDateMs, endDateMs, startDayKey: _s, endDayKey: _e, ...leaveRest } = leave
  const rate = must(payRateHistoryWriteFields({ userId: 'user-web-1', operativeId: 'op-web-1', rate: 180, payBasis: 'day', effective: '2026-11-04', timeZone: CONTRACT_TIME_ZONE }))
  const resolution = must(warningResolutionWriteFields({ resolutionKey: 'op-clash-b1-b2', status: 'approved', resolvedByUserId: 'user-web-1' }))
  const send = materialSendRecordCreateFields({
    id: 'R0000000-0000-4000-8000-000000000001',
    projectId: WEB_JOB,
    requestType: 'Order',
    sentAt: ts(UPDATED),
    sentBy: 'Ada Admin',
    recipients: [{ name: 'Builders Ltd', email: 'orders@builders.test', wholesalerName: 'Builders Ltd' }],
    lines: [{ materialId: 'M-1', name: 'Plasterboard', quantity: 10, unit: 'Number' }],
  })
  const notification = must(notificationCreateFields({
    organizationId: ORG,
    // 1.40.0: an adjustment notice, with the inbox-only `detail` (the reason; never pushed).
    type: 'annual_leave_adjusted',
    title: 'Annual leave adjusted',
    message: "Ada Admin adjusted Olly Op's annual leave by +2 days this leave year.",
    detail: 'Reason: Long service',
    userId: 'mgr-web-1',
    actorUserId: 'user-web-1',
    relatedId: 'user-web-3',
    createdAt: ts(UPDATED),
  })).set
  const membership = must(orgMembershipWriteFields({
    organizationId: ORG,
    stored: null,
    next: { role: 'manager', status: 'active', permissions: { manager: true, projects: true } },
    writer: 'admin',
    now: ts(UPDATED),
  })).fields
  const taxIds = (must(sensitiveProfileWriteFields({ utrNumber: '1234567890', vatNumber: 'GB123456789', updatedByUserId: 'user-web-1' })) as { ok: true; fields: Doc }).fields
  return {
    bookings: { docId: booking.fields.id as string, data: withTimestamps(booking.fields, ['date', 'createdAt', 'updatedAt']) },
    subcontractorBookings: { docId: sub.fields.id as string, data: withTimestamps(sub.fields, ['date', 'createdAt', 'updatedAt']) },
    holidayBookings: {
      docId: leave.id,
      data: { ...leaveRest, startDate: tsMs(startDateMs), endDate: tsMs(endDateMs), cancellationRequestedAt: null, createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
    },
    operativeDayRateHistory: {
      docId: 'P0000000-0000-4000-8000-000000000001',
      data: { dayRate: rate.dayRate, payBasis: rate.payBasis, effectiveAt: tsMs(rate.effectiveAtMs), userId: rate.userId, operativeId: rate.operativeId, createdAt: ts(CREATED) },
    },
    warningResolutions: { docId: resolution.documentId, data: { ...resolution.fields, resolvedAt: ts(UPDATED) } },
    materialSendRecords: { docId: send.id as string, data: send },
    notifications: { docId: 'N0000000-0000-4000-8000-000000000001', data: notification },
    orgMemberships: { docId: ORG, data: membership },
    taxIds: { docId: 'taxIds', data: { ...taxIds, updatedAt: ts(UPDATED) } },
    jobTypes: { docId: 'jobTypes', data: must(jobTypesWriteFields([], ['CAT A', 'Small Works', 'Fit out'])).set },
    variationTrades: { docId: 'variationTrades', data: must(variationTradesWriteFields(null, { add: ['Electrical', 'Joinery'] })).set },
    tradeTypeInventory: { docId: 'tradeTypeInventory', data: must(tradeTypeInventoryWriteFields(null, ['Plumber', 'Bricklayer'])).set },
    // 1.40.0: a manual annual-leave adjustment (web store adds createdAt and the write metadata).
    annualLeaveAdjustments: {
      docId: 'adj-web-1',
      data: {
        ...must(annualLeaveAdjustmentCreateFields({ userId: 'user-web-1', days: 2, reason: 'Long service', yearKey: '2026-01-01', createdBy: 'user-web-2' })),
        createdAt: ts(UPDATED),
        updatedAt: ts(UPDATED),
        updatedBy: 'user-web-2',
        updatedFrom: 'web',
      },
    },
  }
}

/** Web documents for collections whose web writer passes the store payload through `documentWriteFields`. */
const WEB_STORE_SAMPLES: Record<string, { docId: string; data: Doc; webWriter: string }> = {
  organization: {
    docId: ORG,
    webWriter: 'organizationCreateFields + companyDetailsWriteFields + organizationCurrencyWriteFields (web settings)',
    data: { name: 'Acme Build', countryCode: 'GB', currencyCode: 'GBP', currency: 'GBP', settings: { currencyCode: 'GBP' }, officeAddressLine1: '1 High St', officeCity: 'Leeds', officePostcode: 'LS1 1AA', documentAbbreviation: 'ACM', warningDetection: { detectClashes: true, clashLookaheadMode: 'days', clashLookaheadDays: 7, includeWeekendsForUnbookedLabour: false, excludedUserIdsFromUnbookedWarnings: [] }, members: { 'user-web-1': 'admin' }, creatorUserId: 'user-web-1' },
  },
  users: {
    docId: 'user-web-1',
    webWriter: 'buildSaveUserPayload → userProfileWriteFields (lib/stores/userStore.ts)',
    data: { email: 'ada@acme.test', firstName: 'Ada', surname: 'Admin', lastName: 'Admin', organizationId: ORG, role: 'admin', isActive: true, passwordSet: true, isSuperAdmin: false, adminAccess: true, permissions: { adminAccess: true, manager: false, operatives: true, operativeMode: false, projects: true, smallWorks: true }, payBasis: 'day', dayRate: 200, employmentType: 'self_employed', assignedManagerUserIds: [], hasNoLineManager: true, notificationPreferences: { variations: true, companyActivity: false }, createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  managerSiteBookings: {
    docId: 'MS000000-0000-4000-8000-000000000001',
    webWriter: 'managerSiteBookingStore create payload (lib/stores/managerScheduleStore.ts)',
    data: { id: 'MS000000-0000-4000-8000-000000000001', userId: 'mgr-web-1', date: ts(DAY), timeSlot: 'FULL_DAY', locationType: 'project', locationId: WEB_JOB, jobCollection: 'projects', isBreakRemoved: false, createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  projects: {
    docId: WEB_JOB,
    webWriter: 'projectStore save → jobWriteFields (lib/stores/projectStore.ts)',
    data: { id: WEB_JOB, jobNumber: 'J-100', siteName: 'High St Fit Out', addressLine1: '1 High St', addressLine2: '', townCity: 'Leeds', postcode: 'LS1 1AA', siteAddress: '1 High St, Leeds, LS1 1AA', client: { id: 'client-web-1', name: 'Client Co', email: '', phone: '' }, startDate: ts('2026-11-02T00:00:00.000Z'), endDate: ts('2026-12-18T00:00:00.000Z'), jobType: 'CAT A', managerId: 'user:mgr-web-1', managerIds: ['user:mgr-web-1'], managerUserIds: ['mgr-web-1'], isLive: true, organizationId: ORG, createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  smallWorks: {
    docId: 'sw-web-1',
    webWriter: 'projectStore save (smallWorks) → jobWriteFields',
    data: { id: 'sw-web-1', jobNumber: 'SW-7', siteName: 'Boiler swap', addressLine1: '2 Low Rd', townCity: 'York', postcode: 'YO1 1AA', client: { id: 'client-web-1', name: 'Client Co' }, startDate: ts('2026-11-04T00:00:00.000Z'), endDate: ts('2026-11-04T00:00:00.000Z'), jobType: 'Small Works', managerIds: ['user:mgr-web-1'], managerUserIds: ['mgr-web-1'], isLive: true, organizationId: ORG, createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  operatives: {
    docId: 'op-web-1',
    webWriter: 'operativeStore save → operativeRowWriteFields',
    data: { id: 'op-web-1', firstName: 'Ollie', lastName: 'Operative', name: 'Ollie Operative', email: 'ollie@acme.test', phone: '', isActive: true, skills: [], qualifications: [], payBasis: 'day', dayRate: 180, organizationId: ORG, startDate: ts(CREATED), createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  managers: {
    docId: 'mgr-row-web-1',
    webWriter: 'operativeStore saveManager → managerRowWriteFields',
    data: { id: 'mgr-row-web-1', firstName: 'Mia', lastName: 'Manager', email: 'mia@acme.test', mobileNumber: '07000 000000', isActive: true, organizationId: ORG, createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  clients: {
    docId: 'client-web-1',
    webWriter: 'clientStore save → clientWriteFields',
    data: { id: 'client-web-1', name: 'Client Co', contactPerson: 'Cara', email: 'cara@client.test', phone: '', address: '', organizationId: ORG, createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  subcontractors: {
    docId: 'SUB-1',
    webWriter: 'subcontractorStore save → subcontractorWriteFields',
    data: { id: 'SUB-1', name: 'Sparks Ltd', subcontractorType: 'Electrical', website: '', address: '', contacts: [{ id: 'c-1', name: 'Sam Sub', email: 'sam@sparks.test', contactNumber: '', position: 'Installer' }], organizationId: ORG, documents: subcontractorDocumentsSample('SUB-1', 'user-web-1', '2027-03-31'), createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  materials: {
    docId: 'M-1',
    webWriter: 'materialProjectStore add → materialLineWriteFields',
    data: { id: 'M-1', projectId: WEB_JOB, material: 'Plasterboard', quantity: 10, unit: 'Number', orderUnit: 'Each', contentAmount: null, contentMeasure: null, status: 'not_ordered', date: ts(DAY), addedBy: 'Ada Admin', addedByUserId: 'user-web-1', addedAt: ts(CREATED), organizationId: ORG, createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  materialCatalogue: {
    docId: 'CAT-1',
    webWriter: 'materialCatalogStore save → materialCatalogueItemWriteFields',
    data: { id: 'CAT-1', name: 'Plasterboard 12.5mm', defaultUnit: 'Box', orderUnit: 'Pack', contentAmount: 10, contentMeasure: 'pcs', brand: 'Gyproc', productCode: 'PB125', organizationId: ORG, createdByUserId: 'user-web-1', createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  wholesalers: {
    docId: 'W-1',
    webWriter: 'wholesalerStore save → wholesalerWriteFields',
    data: { id: 'W-1', name: 'Builders Ltd', contacts: [{ id: 'wc-1', name: 'Orders', email: 'orders@builders.test', phone: '' }], organizationId: ORG, createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  siteAudits: {
    docId: 'AUD-1',
    webWriter: 'siteAuditStore save → siteAuditWriteFields',
    // 1.68.0: a full item as web writes it (rulebook §29) — every item field, and `imageCapturedAt` like iOS.
    data: { id: 'AUD-1', organizationId: ORG, projectId: WEB_JOB, projectJobNumber: 'J-100', projectName: 'Shop fit', type: 'General', customTitle: 'Plant room snags', authorName: 'Ada Admin', date: ts(DAY), createdByUserId: 'user-web-1', visibleToOperatives: true, items: [{ id: 'web-item-1', title: 'Leak', location: 'Plant room', assignee: 'Bob', comments: 'Drip under the valve', annotations: 'Circled in red', imageURL: 'https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg', imageCapturedAt: ts(CREATED), createdAt: ts(CREATED) }], createdAt: ts(CREATED), updatedAt: ts(UPDATED) },
  },
  tasks: {
    docId: 'T-1',
    webWriter: 'taskStore save → taskWriteFields',
    data: { id: 'T-1', projectId: WEB_JOB, title: 'Order skip', details: null, createdBy: 'Ada Admin', createdByUserId: 'user-web-1', status: 'To Do', priority: 'Medium', assignedOperativeId: null, assignedOperativeIds: [], assignedManagerId: 'mgr-row-web-1', assignedManagerIds: ['mgr-row-web-1'], dueDate: ts(DAY), items: [], completedItemIds: [], organizationId: ORG, createdAt: ts(CREATED) },
  },
  healthSafety: {
    docId: `healthSafety_projects_${WEB_JOB.toUpperCase()}`,
    webWriter: 'healthSafetyStore save → healthSafetyDocumentWriteFields',
    data: { talks: [], issues: [{ id: 'ISS-1', projectId: WEB_JOB, talkId: 'TALK-1', issuedByUserId: 'user-web-1', issuedAt: ts(UPDATED), recipientUserIds: ['op-user-1'] }], signatures: [], ramsDocuments: [], otherDocuments: [] },
  },
  variations: {
    docId: 'V-1',
    webWriter: 'variationStorage save → variationWriteFields',
    // 1.52.0: labour with its crew, materials with the number and unit beside the text, the new custom and
    // subcontractor line lists.
    data: {
      id: 'V-1',
      orgId: ORG,
      parentId: WEB_JOB,
      parentType: 'project',
      parentName: 'J-1 · Site',
      origin: 'app',
      voNumber: 'VO-001',
      sequence: 1,
      voNumberLocked: false,
      numberHistory: [],
      heading: 'Extra socket',
      description: 'Client asked for one more',
      status: 'open',
      labour: [{ id: 'L-1', trade: 'Electrician', hours: 8, operatives: 2, hoursEach: 4 }],
      materials: [{ id: 'M-1', name: 'Double socket', quantity: '4', quantityValue: 4, unit: 'no' }],
      customLines: [{ id: 'C-1', name: 'Skip hire', description: '6 yard', quantity: 1, cost: 180 }],
      subcontractorLines: [{ id: 'S-1', subcontractorId: 'SUB-1', name: 'Acme Scaffolding', quoteNumber: 'Q-77', quantity: 1, cost: 1200 }],
      evidence: [],
      totalLabourHours: 8,
      materialLineCount: 1,
      evidenceCount: 0,
      createdByUid: 'user-web-1',
      createdByName: 'Ada Admin',
      isDeleted: false,
      createdAt: ts(CREATED),
      updatedAt: ts(UPDATED),
    },
  },
  variationTrackers: {
    docId: WEB_JOB,
    webWriter: 'variationStorage tracker → variationTrackerWriteFields',
    data: { parentId: WEB_JOB, order: ['V-1'], updatedAt: ts(UPDATED) },
  },
  deadlines: {
    docId: `deadlines_projects_${WEB_JOB.toUpperCase()}`,
    webWriter: 'deadlineStore save (lib/stores/deadlineStore.ts)',
    data: { projectId: WEB_JOB, items: [{ id: 'D-1', title: 'Handover', location: 'Ground Floor', locations: ['Ground Floor', '1st Floor'], dueDate: ts('2026-12-18T00:00:00.000Z'), assigneeUserIds: ['mgr-web-1'], completed: false }] },
  },
  skills: {
    docId: 'SK-1',
    webWriter: 'skills screen save',
    data: { id: 'SK-1', name: 'IPAF', organizationId: ORG, createdAt: ts(CREATED) },
  },
  qualifications: {
    docId: 'IPAF-3A',
    webWriter: 'qualificationTemplateFirestoreFields (lib/qualifications/orgQualificationStorage.ts)',
    data: { name: 'IPAF 3a', hasEndDate: true, endDate: ts('2027-03-01T00:00:00.000Z'), createdAt: ts(CREATED), updatedAt: ts(UPDATED), code: 'IPAF-3A', section: 'Plant', subsection: 'Access', awardingBody: 'IPAF', level: 2, renewYears: 5, renewalType: 'Renew', status: 'Active', notes: 'Mobile vertical' },
  },
  timesheets: {
    docId: 'timesheet_user-web-1_1793750400',
    webWriter: 'timesheetOwnerWriteFields / timesheetSignOffWriteFields (timesheet period page)',
    data: { userId: 'user-web-1', startDayKey: '2026-11-01', endDayKey: '2026-11-15', ownerSignedAt: ts(UPDATED), managerSignedAt: null, exportedAt: null },
  },
}

/** The rulebook writers an iOS `builder` may name (1.11.0). Each returns the stored fields, maybe wrapped. */
export const CONTRACT_BUILDER_WRITERS: Readonly<Record<string, (input: never) => unknown>> = {
  bookingWriteFields: bookingWriteFields as never,
  subcontractorBookingCreateFields: subcontractorBookingCreateFields as never,
  orgMembershipWriteFields: orgMembershipWriteFields as never,
  warningResolutionWriteFields: warningResolutionWriteFields as never,
  notificationCreateFields: notificationCreateFields as never,
  jobTypesWriteFields: ((input: { stored: string[]; next: string[] }) => jobTypesWriteFields(input.stored, input.next)) as never,
  variationTradesWriteFields: ((input: { stored: unknown; change: { add?: string[]; remove?: string[] } }) =>
    variationTradesWriteFields(input.stored as never, input.change)) as never,
  tradeTypeInventoryWriteFields: ((input: { stored: unknown; trades: string[] }) => tradeTypeInventoryWriteFields(input.stored as never, input.trades)) as never,
  annualLeaveAdjustmentCreateFields: annualLeaveAdjustmentCreateFields as never,
}

/** Runs a `builder`: the writer, unwrapped (`fields`, `set`, else the result), epoch ms → Timestamp, then `appAdds`. */
export function buildContractSample(builder: ContractBuilder): Doc {
  const writer = CONTRACT_BUILDER_WRITERS[builder.writer]
  if (!writer) throw new Error(`contract: unknown builder ${builder.writer}`)
  const result = writer(builder.input as never) as Doc | null
  if (!result || result.ok === false) throw new Error(`contract: ${builder.writer} refused its sample`)
  const fields = ((result.fields ?? result.set ?? result) as Doc)
  return { ...withTimestamps(fields, builder.timestampKeys ?? []), ...(builder.appAdds ?? {}) }
}

/** iOS samples built by the rulebook writers the iOS builders call (1.11.0): exact input → exact `iosWritten`. */
const IOS_BUILT_SAMPLES: Record<string, { docId: string; iosWriter: string; builder: ContractBuilder }> = {
  bookings: {
    docId: 'B1000000-0000-4000-8000-000000000002',
    iosWriter: 'BookingWritePatch.labourValues (bookingWriteFields)',
    builder: {
      writer: 'bookingWriteFields',
      input: { id: 'B1000000-0000-4000-8000-000000000002', operativeId: 'OP-IOS-1', projectId: IOS_JOB, dateMs: Date.parse('2026-11-04T00:00:00.000Z'), timeSlot: 'AM', status: 'Confirmed', bookedBy: 'Ian Ios', notes: '', workStartTime: '07:30', bookingGroupId: 'G-1', jobCollection: 'projects', createdAtMs: Date.parse(CREATED), updatedAtMs: Date.parse(UPDATED) },
      timestampKeys: ['date', 'createdAt', 'updatedAt'],
    },
  },
  subcontractorBookings: {
    docId: 'S1000000-0000-4000-8000-000000000002',
    iosWriter: 'Rulebook+WorkDocuments subcontractorBookingCreateFields',
    builder: {
      writer: 'subcontractorBookingCreateFields',
      input: { id: 'S1000000-0000-4000-8000-000000000002', subcontractorId: 'SUB-1', projectId: IOS_JOB, dateMs: Date.parse('2026-11-04T00:00:00.000Z'), timeSlot: 'FULL DAY', bookedBy: 'Ian Ios', bookedContactIds: [], bookedOperativeNames: [], jobCollection: 'projects', createdAtMs: Date.parse(CREATED) },
      timestampKeys: ['date', 'createdAt', 'updatedAt'],
    },
  },
  orgMemberships: {
    docId: ORG,
    iosWriter: 'OrganizationMembership write (orgMembershipWriteFields, nested permissions)',
    builder: {
      writer: 'orgMembershipWriteFields',
      input: { organizationId: ORG, stored: null, next: { role: 'manager', status: 'active', permissions: { manager: true, projects: true, smallWorks: false } }, writer: 'admin', now: ts(UPDATED) },
    },
  },
  warningResolutions: {
    docId: 'mgr-clash-USER-IOS-1-1793750400-0',
    iosWriter: 'FirebaseBackend warning resolution (warningResolutionWriteFields)',
    builder: {
      writer: 'warningResolutionWriteFields',
      input: { resolutionKey: 'mgr-clash-USER-IOS-1-1793750400-0', status: 'dismissed', resolvedByUserId: 'USER-IOS-2' },
      appAdds: { resolvedAt: ts(UPDATED) },
    },
  },
  notifications: {
    docId: 'N1000000-0000-4000-8000-000000000002',
    iosWriter: 'NotificationService create (notificationCreateFields)',
    builder: {
      writer: 'notificationCreateFields',
      input: { organizationId: ORG, type: 'variation_added', title: 'Variation added', message: 'Move door', detail: 'Door moved 300mm left', userId: 'USER-IOS-2', actorUserId: 'USER-IOS-1', relatedId: 'V1000-IOS', createdAt: ts(UPDATED) },
    },
  },
  jobTypes: {
    docId: 'jobTypes',
    iosWriter: 'JobTypeStore save (jobTypesWriteFields)',
    builder: { writer: 'jobTypesWriteFields', input: { stored: [], next: ['CAT A', 'CAT B', 'Small Works'] } },
  },
  variationTrades: {
    docId: 'variationTrades',
    iosWriter: 'Variation trades save (variationTradesWriteFields)',
    builder: { writer: 'variationTradesWriteFields', input: { stored: null, change: { add: ['Electrical', 'Decorating'] } } },
  },
  tradeTypeInventory: {
    docId: 'tradeTypeInventory',
    iosWriter: 'Trade type inventory save (tradeTypeInventoryWriteFields)',
    builder: { writer: 'tradeTypeInventoryWriteFields', input: { stored: null, trades: ['Labourer'] } },
  },
  annualLeaveAdjustments: {
    docId: 'ADJ10000-0000-4000-8000-000000000002',
    iosWriter: 'AnnualLeaveAdjustment save (annualLeaveAdjustmentCreateFields)',
    builder: {
      writer: 'annualLeaveAdjustmentCreateFields',
      input: { userId: 'USER-IOS-1', days: -0.5, reason: 'Half day unpaid', yearKey: '2026-04-01', createdBy: 'USER-IOS-2' },
      appAdds: { createdAt: ts(UPDATED), updatedAt: ts(UPDATED), updatedBy: 'USER-IOS-2', updatedFrom: 'ios' },
    },
  },
}

/** Documents older iOS builds wrote that the readers must still read (1.11.0: read-only cases). */
const IOS_LEGACY_SAMPLES: Record<string, { docId: string; data: Doc }> = {
  orgMemberships: { docId: ORG, data: { email: 'ian@acme.test', organizationId: ORG, role: 'manager', isActive: true, adminAccess: false, manager: true, operatives: false, skills: false, materials: true, projects: true, smallWorks: false, operativeMode: false, siteAudit: true, isSuperAdmin: false, accountActive: true } },
}

/** iOS-written documents, copied from the iOS payload builders (`iosWriter`). Upper-case UUIDs as iOS stores them. */
const IOS_SAMPLES: Record<string, { docId: string; data: Doc; iosWriter: string }> = {
  organization: { docId: ORG, iosWriter: 'FirebaseBackend organisation settings saves (companyDetailsWriteFields, organizationCurrencyWriteFields)', data: { name: 'Acme Build', countryCode: 'GB', currencyCode: 'GBP', currency: 'GBP', 'settings.currencyCode': 'GBP', settings: { currencyCode: 'GBP', bankHolidayRegionId: 'GB-ENG-WLS' }, bankHolidayRegionId: 'GB-ENG-WLS', officeAddressLine1: '1 High St', officeCity: 'Leeds', officePostcode: 'LS1 1AA', warningDetection: { detectClashes: true, clashLookaheadMode: 'days', clashLookaheadDays: '7', includeWeekendsForUnbookedLabour: true, excludedUserIdsFromUnbookedWarnings: ['USER-IOS-9'] }, members: { 'USER-IOS-1': 'admin' } } },
  users: { docId: 'USER-IOS-1', iosWriter: 'FirebaseBackend.userDocumentPayload', data: { email: 'ian@acme.test', firstName: 'Ian', surname: 'Ios', organizationId: ORG, role: 'manager', isActive: true, passwordSet: true, isSuperAdmin: false, adminAccess: false, manager: true, operatives: false, operativeMode: false, permissions: { manager: true, projects: true }, payBasis: 'hourly', hourlyRate: 25, employmentType: 'paye', assignedManagerUserId: 'USER-IOS-2', assignedManagerUserIds: ['USER-IOS-2'], formerUserIds: ['6F1C2D3E-0000-4000-8000-000000000001'], notificationPreferences: { variations: false }, createdAt: ts(CREATED), updatedAt: ts(UPDATED) } },
  managerSiteBookings: { docId: 'MS100000-0000-4000-8000-000000000002', iosWriter: 'BookingWritePatch.managerValues', data: { userId: 'USER-IOS-1', date: ts('2026-11-04T08:00:00.000Z'), timeSlot: 'CUSTOM_HOURS', locationType: 'office', isBreakRemoved: true, workStartTime: '09:00', workEndTime: '13:00', createdAt: ts(CREATED), updatedAt: ts(UPDATED) } },
  projects: { docId: IOS_JOB, iosWriter: 'FirebaseBackend.jobDocumentPayload', data: { jobNumber: 'J-200', siteName: 'Office refit', addressLine1: '5 Park Row', addressLine2: '', townCity: 'Leeds', postcode: 'LS1 5AA', siteAddress: '5 Park Row, Leeds', client: { id: 'CLIENT-IOS-1', name: 'Client Co', email: '', phone: '' }, startDate: ts('2026-11-02T00:00:00.000Z'), endDate: ts('2026-12-18T00:00:00.000Z'), jobType: 'CAT B', manager: 'Custom', managerId: 'MGR-ROW-IOS-1', managerIds: ['MGR-ROW-IOS-1'], managerUserIds: ['USER-IOS-3'], isLive: true, description: '', hiddenManagerUserIds: [], hiddenOperativeUserIds: [], usesMapPinForLocation: false, organizationId: ORG, createdAt: ts(CREATED), updatedAt: ts(UPDATED) } },
  smallWorks: { docId: 'SW100000-0000-4000-8000-000000000002', iosWriter: 'FirebaseBackend.jobDocumentPayload (smallWorks)', data: { jobNumber: 'SW-8', siteName: 'Leak fix', addressLine1: '9 Side St', addressLine2: '', townCity: 'York', postcode: 'YO1 9AA', siteAddress: '9 Side St, York', client: { id: 'CLIENT-IOS-1', name: 'Client Co' }, startDate: ts('2026-11-04T00:00:00.000Z'), endDate: ts('2026-11-04T00:00:00.000Z'), jobType: 'Small Works', manager: 'Max Manager', managerIds: ['MGR-ROW-IOS-1'], managerId: 'MGR-ROW-IOS-1', managerUserIds: ['USER-IOS-3'], isLive: true, description: '', hiddenManagerUserIds: [], hiddenOperativeUserIds: [], usesMapPinForLocation: false, organizationId: ORG, createdAt: ts(CREATED), updatedAt: ts(UPDATED) } },
  holidayBookings: { docId: 'H1000000-0000-4000-8000-000000000002', iosWriter: 'Rulebook holidayRequestWriteFields (iOS AnnualLeave save)', data: { id: 'H1000000-0000-4000-8000-000000000002', organizationId: ORG, userId: 'USER-IOS-1', operativeId: 'OP-IOS-1', startDate: ts('2026-11-09T00:00:00.000Z'), endDate: ts('2026-11-09T00:00:00.000Z'), status: 'approved', timeSlot: 'AM', approvedByUserId: 'USER-IOS-2', approvedAt: ts(UPDATED), cancellationRequestedAt: null, cancellationRequestedByUserId: null, decisionNote: null, createdAt: ts(CREATED), updatedAt: ts(UPDATED) } },
  operatives: { docId: 'OP-IOS-1', iosWriter: 'FirebaseBackend.operativeDocumentPayload', data: { firstName: 'Olga', lastName: 'Op', name: 'Olga Op', email: 'olga@acme.test', phone: '', startDate: ts(CREATED), skills: ['IPAF'], qualifications: [], isActive: true, currencySymbol: '£', notes: '', tradeTypePreset: 'Labourer', tradeTypeCustom: '', qualificationExpiryDates: {}, qualificationCertificateURLs: {}, payBasis: 'hourly', hourlyRate: 18.5, organizationId: ORG, createdAt: ts(CREATED) } },
  managers: { docId: 'MGR-ROW-IOS-1', iosWriter: 'FirebaseBackend.managerDocumentPayload', data: { firstName: 'Max', lastName: 'Manager', email: 'max@acme.test', mobileNumber: '07000 111111', department: '', isActive: true, notes: '', tradeTypePreset: '', tradeTypeCustom: '', organizationId: ORG, createdAt: ts(CREATED) } },
  clients: { docId: 'CLIENT-IOS-1', iosWriter: 'FirebaseBackend.clientDocumentPayload', data: { id: 'CLIENT-IOS-1', name: 'Client Co', contactPerson: '', email: '', phone: '', address: '', organizationId: ORG, createdAt: ts(CREATED) } },
  subcontractors: { docId: 'SUB-IOS-1', iosWriter: 'FirebaseBackend subcontractor save (documents: FirebaseBackend.uploadSubcontractorDocument → subcontractorDocumentAddWriteFields)', data: { name: 'Pipes Ltd', subcontractorType: 'Plumbing', contacts: [{ name: 'Pat Pipe', email: '', contactNumber: '07000 222222', position: 'Supervisor', createdAt: ts(CREATED) }], organizationId: ORG, documents: subcontractorDocumentsSample('SUB-IOS-1', 'USER-IOS-1', null), createdAt: ts(CREATED) } },
  operativeDayRateHistory: { docId: 'P1000000-0000-4000-8000-000000000002', iosWriter: 'FirebaseBackend.recordOperativeDayRateChange (payRateHistoryWriteFields)', data: { userId: 'USER-IOS-1', operativeId: 'OP-IOS-1', dayRate: null, payBasis: null, effectiveAt: ts('2026-11-04T00:00:00.000Z'), createdAt: ts(CREATED) } },
  materials: { docId: 'M1000000-0000-4000-8000-000000000002', iosWriter: 'FirebaseBackend.materialLinePayload', data: { projectId: IOS_JOB, material: 'Screws', quantity: 2, unit: 'Box', status: 'ordered', date: ts('2026-11-04T00:00:00.000Z'), addedBy: 'Ian Ios', addedByUserId: 'USER-IOS-1', addedAt: ts(CREATED), organizationId: ORG, createdAt: ts(CREATED) } },
  materialSendRecords: { docId: 'R1000000-0000-4000-8000-000000000002', iosWriter: 'FirebaseBackend.materialSendRecordPayload', data: { id: 'R1000000-0000-4000-8000-000000000002', projectId: IOS_JOB, requestType: 'Quote', sentAt: ts(UPDATED), sentBy: 'Ian Ios', recipients: [{ name: 'Pipes', email: 'quotes@pipes.test' }], lines: [{ materialId: 'M1000000-0000-4000-8000-000000000002', name: 'Screws', quantity: 2, unit: 'Box' }] } },
  materialCatalogue: { docId: 'CAT1000-IOS', iosWriter: 'FirebaseBackend.materialCatalogueItemPayload', data: { name: 'Screws 4x40', defaultUnit: 'Box', brand: '', productCode: '', organizationId: ORG, createdByUserId: 'USER-IOS-1', createdAt: ts(CREATED) } },
  wholesalers: { docId: 'W1000-IOS', iosWriter: 'FirebaseBackend.wholesalerPayload', data: { name: 'Pipes', email: 'quotes@pipes.test', phone: '0113 000000', contacts: [], organizationId: ORG, createdAt: ts(CREATED) } },
  siteAudits: { docId: 'AUD1000-IOS', iosWriter: 'FirebaseBackend.siteAuditPayload', data: { id: 'AUD1000-IOS', organizationId: ORG, projectId: IOS_JOB, projectJobNumber: 'J-200', projectName: 'Office refit', type: 'Snagging', customTitle: '', authorName: 'Ian Ios', date: ts(DAY), createdByUserId: 'user-ios-1', visibleToOperatives: false, items: [{ id: 'I-1', title: 'Paint', location: 'Hall', assignee: '', comments: '', annotations: [], createdAt: ts(CREATED), imageURL: null, imageCapturedAt: null }, { id: 'I-2', title: 'Socket loose', location: 'Kitchen', assignee: 'Sam', comments: 'Second fix', annotations: 'Arrow on photo', createdAt: ts(CREATED), imageURL: 'https://firebasestorage.googleapis.com/v0/b/x/o/b.jpg', imageCapturedAt: ts(UPDATED) }], createdAt: ts(CREATED) } },
  tasks: { docId: 'T1000000-0000-4000-8000-000000000002', iosWriter: 'FirebaseBackend.projectTaskFields', data: { id: 'T1000000-0000-4000-8000-000000000002', projectId: IOS_JOB, title: 'Check boards', details: null, createdBy: 'Ian Ios', createdByUserId: 'USER-IOS-1', status: 'Completed', priority: 'High', assignedOperativeId: 'OP-IOS-1', assignedOperativeIds: ['OP-IOS-1'], assignedManagerId: null, assignedManagerIds: [], dueDate: null, completedBy: 'Olga Op', completedAt: ts(UPDATED), completionNotes: 'Done', completionImages: [], completionFiles: [], attachedImageURLs: [], items: [], completedItemIds: [], organizationId: ORG, createdAt: ts(CREATED) } },
  healthSafety: { docId: `healthSafety_projects_${IOS_JOB}`, iosWriter: 'HealthSafety store (healthSafetyDocumentWriteFields)', data: { talks: [], issues: [], signatures: [], ramsDocuments: [{ id: 'DOC-1', name: 'RAMS.pdf', url: 'https://example.test/rams.pdf', uploadedAt: ts(CREATED) }], otherDocuments: [] } },
  variations: { docId: 'V1000-IOS', iosWriter: 'VariationStore save (variationWriteFields)', data: { parentId: IOS_JOB, parentType: 'projects', number: 3, title: 'Move door', status: 'submitted', isDeleted: false, createdByUserId: 'USER-IOS-1', createdAt: ts(CREATED) } },
  variationTrackers: { docId: IOS_JOB, iosWriter: 'VariationStore tracker (variationTrackerWriteFields)', data: { parentId: IOS_JOB, order: ['V1000-IOS'] } },
  deadlines: { docId: `deadlines_smallWorks_${'SW100000-0000-4000-8000-000000000002'}`, iosWriter: 'DeadlineStore save', data: { items: [{ id: 'D1000-IOS', title: 'Inspection', dueDate: ts('2026-11-05T00:00:00.000Z'), assigneeUserIds: ['USER-IOS-1'], completed: true }] } },
  skills: { docId: 'SK1000-IOS', iosWriter: 'SkillStore save', data: { name: 'CSCS', organizationId: ORG } },
  qualifications: { docId: 'Q1000000-0000-4000-8000-000000000002', iosWriter: 'FirebaseBackend.qualificationTemplateFirestoreFields', data: { name: 'First aid', hasEndDate: false, createdAt: ts(CREATED), updatedAt: ts(CREATED) } },
  timesheets: { docId: 'timesheet_USER-IOS-1_1793750400', iosWriter: 'TimesheetStore.statusPayload', data: { userId: 'USER-IOS-1', ownerSignedAt: ts(UPDATED), managerSignedAt: ts(UPDATED), managerSignedByUserId: 'USER-IOS-2', exportedAt: null } },
  taxIds: { docId: 'taxIds', iosWriter: 'Profile tax ids save (sensitiveProfileWriteFields)', data: { utrNumber: '', vatNumber: 'GB999999999', updatedByUserId: 'USER-IOS-1', updatedAt: ts(UPDATED) } },
}

/** `LIVE_COLLECTIONS` id → the rulebook reader for it. Rows not listed have no reader (`CONTRACT_NO_READER`). */
export const CONTRACT_READER_FOR: Readonly<Record<string, { reader: string; readerOptions?: { projectId?: string } }>> = {
  organization: { reader: 'organizationDocument' },
  users: { reader: 'parseUserDocument' },
  bookings: { reader: 'parseBookingDocument' },
  managerSiteBookings: { reader: 'parseManagerSiteBookingDocument' },
  subcontractorBookings: { reader: 'parseSubcontractorBookingDocument' },
  projects: { reader: 'parseProjectDocument' },
  smallWorks: { reader: 'parseSmallWorkDocument' },
  holidayBookings: { reader: 'parseHolidayDocument' },
  timesheets: { reader: 'parseTimesheetStatusFields' },
  operatives: { reader: 'parseOperativeDocument' },
  managers: { reader: 'parseManagerDocument' },
  clients: { reader: 'parseClientDocument' },
  subcontractors: { reader: 'subcontractorDocument' },
  operativeDayRateHistory: { reader: 'parsePayRateHistoryDocument' },
  warningResolutions: { reader: 'parseWarningResolutionDocument' },
  materials: { reader: 'parseMaterialLineDocument' },
  materialSendRecords: { reader: 'parseMaterialSendRecordDocument' },
  materialCatalogue: { reader: 'parseMaterialCatalogueDocument' },
  wholesalers: { reader: 'parseWholesalerDocument' },
  siteAudits: { reader: 'parseSiteAuditDocument' },
  tasks: { reader: 'parseTaskDocument' },
  healthSafety: { reader: 'parseHealthSafetyDocument' },
  variations: { reader: 'parseVariationDocument' },
  variationTrackers: { reader: 'parseVariationTrackerDocument' },
  deadlines: { reader: 'parseDeadlineDocument' },
  notifications: { reader: 'parseNotificationDocument' },
  jobTypes: { reader: 'parseJobTypesDocument' },
  skills: { reader: 'parseSkillDocument' },
  qualifications: { reader: 'parseQualificationDocument' },
  variationTrades: { reader: 'parseVariationTrades' },
  tradeTypeInventory: { reader: 'parseTradeTypeInventory' },
  taxIds: { reader: 'resolveSensitiveProfile' },
  orgMemberships: { reader: 'parseOrgMembershipDocument' },
  annualLeaveAdjustments: { reader: 'parseAnnualLeaveAdjustmentDocument' },
}

/** Live collections without a shared reader yet, with the reason (the test checks this list is complete). */
export const CONTRACT_NO_READER: Readonly<Record<string, string>> = {
  materialContacts: '1.59.0: written by servers only (safe-sender box); no reader.',
  orgCompliance: '1.83.0: parseOrgComplianceDocuments; samples follow once both apps have written it on a device.',
  reportChecks: '1.65.0: parseReportCheckDocument; written by the server only (report checks), never by an app.',
  deletedPeople: '1.59.0: parseFormerPersonDocument; web writes it on delete, samples follow once iOS writes it.',
  memberNames: '1.81.0: parseMemberNameDocument; web writes it (Edit user, My profile), samples follow once iOS writes it.',
  memberDetails: 'parseMemberDetails; web writes it (Edit user and My profile in a company that is not the person\'s own), samples follow once iOS writes it.',
  memberLineManagers: '1.88.0: parseOrgLineManager; web writes it (Edit user in a company that is not the person\'s home, invite accept), samples follow once iOS writes it.',
  acceptedBookingClashes: 'Pair keys only (clashPairKey / isClashAccepted read the id); no document reader.',
  dismissedWarnings: 'Dismiss key is the document id; no document reader.',
  toolboxLibrary: 'Platform content, not organisation data.',
  payProfiles: '1.13.0: parsePayProfileDocument keeps only PAY_PROFILE_FIELDS; samples follow once iOS writes it.',
  overtimeRequests: '1.29.0: parseOvertimeRequestDocument (overtimeRequestWriteFields); samples follow once iOS writes it.',
  overtimeReviews: '1.29.0: parseOvertimeReviewDocument (1.33.0 overtimeReturnWrites / overtimeDirectWrites); samples follow once iOS writes it.',
  overtimeReports: '1.29.0: parseOvertimeReportDocument (overtimeReportSnapshot); samples follow once iOS writes it.',
  priceWorkItems: '1.30.0: parsePriceWorkDocument (priceWorkWriteFields); samples follow once iOS writes it.',
  expenseItems: '1.30.0: parseExpenseDocument (expenseWriteFields); samples follow once iOS writes it.',
  payeClaimReports: '1.30.0: parsePayeClaimReportDocument (payeClaimReportSnapshot); samples follow once iOS writes it.',
  personalSiteAudits: '1.30.0: parsePersonalSiteAuditDocument (personalSiteAuditWriteFields); samples follow once iOS writes it.',
  deletedBookings: 'Write-only tombstones (bookingTombstoneWriteFields); never read by a screen.',
  clientErrors: '1.84.0: parseClientErrorDocument; anonymous error reports, read only by the platform owner console.',
}

/**
 * Rulebook 1.118.0 §6 (P16): the golden Daily Overview days as plain `dailyOverviewDay` input and the output every
 * platform must produce from it. The inputs are `daily-overview-day-samples.json`, built from web
 * `lib/daily-overview/dailyOverviewGolden.fixtures.ts` exactly as web `buildDailyOverview` passes them.
 */
export type DailyOverviewDayContractCase = {
  name: string
  /** `dailyOverviewSettings` input (the organisation document, day, zone and today) and its output. */
  settingsInput: Parameters<typeof dailyOverviewSettings>[0]
  settingsExpected: unknown
  input: DailyOverviewDayInput
  expected: unknown
}

export function dailyOverviewDayContractCases(): DailyOverviewDayContractCase[] {
  const samples = JSON.parse(readFileSync(new URL('./daily-overview-day-samples.json', import.meta.url), 'utf8')) as Array<{
    name: string
    settingsInput: Parameters<typeof dailyOverviewSettings>[0]
    input: DailyOverviewDayInput
  }>
  return samples.map((sample) => ({
    name: sample.name,
    settingsInput: sample.settingsInput,
    settingsExpected: JSON.parse(JSON.stringify(dailyOverviewSettings(sample.settingsInput))),
    input: sample.input,
    expected: JSON.parse(JSON.stringify(dailyOverviewDay(sample.input))),
  }))
}

/**
 * Rulebook 1.119.0 §35 (P17): which main pages a person gets. `navigation-pages-samples.json` holds each person (a
 * users document as stored, or null), the options and the owner-approved pages; the contract carries
 * `navigationPages`' answer, and `canonical.test.ts` proves the two agree.
 */
export type NavigationPagesContractCase = {
  name: string
  user: Record<string, unknown> | null
  options?: NavigationPagesOptions
  expected: NavigationPageKey[]
}

export function navigationPagesContractCases(): NavigationPagesContractCase[] {
  const samples = JSON.parse(
    readFileSync(new URL('./navigation-pages-samples.json', import.meta.url), 'utf8')
  ) as NavigationPagesContractCase[]
  return samples.map((sample) => ({
    name: sample.name,
    user: sample.user,
    ...(sample.options ? { options: sample.options } : {}),
    expected: navigationPages(sample.user, sample.options),
  }))
}

/**
 * Rulebook 1.121.0 §6: a golden day with every booking as the readers return it (`dateMs`, no `date`). Its output is
 * the `dailyOverviewDays` case named in `sameAs`, unchanged.
 */
export type DailyOverviewReaderRowCase = { name: string; sameAs: string; input: DailyOverviewDayInput }

function readerStyleRows<T extends { date?: string | null }>(rows: ReadonlyArray<T> | null | undefined): Array<Omit<T, 'date'> & { dateMs: number }> {
  return (rows ?? []).map((row) => {
    const { date, ...rest } = row
    return { ...rest, dateMs: Date.parse(String(date)) }
  })
}

export function dailyOverviewReaderRowCases(days: ReadonlyArray<DailyOverviewDayContractCase>): DailyOverviewReaderRowCase[] {
  const picked = days.find((day) => day.name.startsWith('admin day')) ?? days[0]
  if (!picked) return []
  const input = picked.input
  return [
    {
      name: `${picked.name}, bookings as reader rows (dateMs)`,
      sameAs: picked.name,
      input: {
        ...input,
        bookings: readerStyleRows(input.bookings),
        managerSiteBookings: readerStyleRows(input.managerSiteBookings),
        ...(input.subcontractorBookings ? { subcontractorBookings: readerStyleRows(input.subcontractorBookings) } : {}),
      } as DailyOverviewDayInput,
    },
  ]
}

/**
 * Rulebook 1.121.0 §4.1: raw Nager rows (by country, as `/api/bank-holidays` or Nager return them) in, each stored
 * region value's bank-holiday day keys out (`bankHolidayDayKeysForRegion(nagerRowsByCountry[country], region)`).
 */
export type BankHolidayRegionContract = {
  function: 'bankHolidayDayKeysForRegion'
  nagerRowsByCountry: typeof NAGER_ROWS_2026
  cases: Array<{ region: string; country: string; expected: string[] }>
}

export function bankHolidayRegionContract(): BankHolidayRegionContract {
  return {
    function: 'bankHolidayDayKeysForRegion',
    nagerRowsByCountry: NAGER_ROWS_2026,
    cases: Object.keys(BANK_HOLIDAY_DAY_KEYS_2026).map((region) => {
      const country = bankHolidayNagerCountry(region)
      return { region, country, expected: bankHolidayDayKeysForRegion(NAGER_ROWS_2026[country] ?? [], region) }
    }),
  }
}

/**
 * Rulebook 1.120.0 §5 / §6 (review of #551, item 4): the shared rules the 1.120.0 owner decisions changed, called
 * directly, so iOS has parity fixtures for each: `unbookedLabourRows`, `unbookedScanDays` and `leaveCoverageRows`
 * with and without `bankHolidayDayKeys`, and `dailyOverviewRowSubtitle` for every row-line case (its `priced` input is
 * `bookingPayrollHours` of the same booking, carried in the fixture). Every platform must return `expected` exactly.
 */
export type RuleCallCase = {
  function: string
  name: string
  /** The one argument. A case with `args` passes those positionally instead (1.121.3 `homeHeaderDayLabel`). */
  input: unknown
  args?: unknown[]
  expected: unknown
}

/** 1.143.0 §7 (P236): the organisation settings the Weekly report samples read. */
function weeklyReportSampleOrganization() {
  const policy = { ...POLICY_1200 }
  return { countryCode: 'GB', currencyCode: 'GBP', payrollTimePolicy: policy, payrollTimePolicyState: { current: policy, prior: null, effectiveFrom: null, scheduled: null, history: [] }, warningDetection: rule1124.parseWarningDetection({ detectClashes: true, clashLookaheadMode: 'set_days', clashLookaheadDays: 7 }) }
}

const POLICY_1200 = {
  ...DEFAULT_PAYROLL_POLICY,
  standardDayStart: '07:30',
  standardDayEnd: '16:00',
  unpaidBreakMinutes: 30,
  breakWindowStart: '12:00',
  breakWindowEnd: '12:30',
  weekdayOutsideStandardMultiplier: 1.5,
  paidHoursDerived: true,
}

function jsonOf(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value))
}

/**
 * P542 (rulebook §7): a company's timesheet documents for one report week. Pay runs are Monday to Sunday. Sam's run was
 * exported, then corrected in a signed-off REV 1 (and REV 1 is listed first); Jo signed and Jo's line manager signed off
 * with no signed copy stored; Kit is PAYE (no timesheet) and Al has none stored.
 */
export function weeklyReportTimesheetSample() {
  const person = (id: string, firstName: string, extra: Record<string, unknown> = {}) => ({
    id, firstName, surname: 'Lee', email: `${id}@site.test`, role: 'operative', operativeMode: true, passwordSet: true, isActive: true,
    employmentType: 'self_employed', payBasis: 'day', dayRate: 240, ...extra,
  })
  const booking = (id: string, operativeId: string, dayKey: string, extra: Record<string, unknown> = {}) => ({
    id, operativeId, projectId: 'job-1', date: `${dayKey}T00:00:00.000Z`, timeSlot: 'FULL DAY', status: 'Confirmed',
    createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T09:00:00.000Z', ...extra,
  })
  const signed = { operativeSignedAt: '2026-11-22T18:00:00.000Z', operativeSignedByName: 'P', operativeSignatureImageBase64: 'c2ln', managerSignedAt: '2026-11-23T09:00:00.000Z', managerSignedByName: 'Pat Hall', managerSignedByUserId: 'mgr', managerSignatureImageBase64: 'bWdy' }
  const line = (id: string, dayKey: string, amount: number) => ({
    id: `op-${id}`, bookingId: id, bookingCollection: 'bookings', date: `${dayKey}T00:00:00.000Z`, projectName: 'Station Rd', jobNumber: 'J-1', details: 'FULL DAY',
    days: 1, paidHours: 8, amount, isPayeDay: false, isLeave: false, isOvertimeLine: false, otMultiplier: 1,
  })
  const run = { weekStart: '2026-11-16T00:00:00.000Z', weekEnd: '2026-11-22T00:00:00.000Z', weekStartKey: '2026-11-16', weekEndKey: '2026-11-22' }
  const copy = (lines: unknown[], priceWork: unknown[] = []) => ({ approvedAt: '2026-11-23T09:00:00.000Z', approvedByName: 'Pat Hall', approvedByUserId: 'mgr', lines, priceWork, expenses: [] })
  const original = `timesheet_sam_${Date.UTC(2026, 10, 16) / 1000}`
  return {
    users: [
      person('sam', 'Sam'), person('jo', 'Jo', { dayRate: 200 }), person('kit', 'Kit', { employmentType: 'paye' }), person('al', 'Al'),
      person('mgr', 'Pat', { surname: 'Hall', role: 'manager', operativeMode: false, manager: true, employmentType: 'paye' }),
    ],
    operatives: [{ id: 'op-jo', firstName: 'Jo', lastName: 'Lee', email: 'JO@site.test', isActive: true, tradeTypePreset: 'Electrician' }],
    storedSheets: [
      { id: `${original}_rev1`, data: { ...run, userId: 'sam', revisionOf: original, revision: 1, ...signed, weeklyReportOverride: copy([line('b1', '2026-11-16', 240), line('b2', '2026-11-17', 240)]) } },
      { id: original, data: { ...run, userId: 'sam', ...signed, exportedAt: '2026-11-24T09:00:00.000Z', weeklyReportOverride: copy([line('b1', '2026-11-16', 240)]) } },
      { id: `timesheet_jo_${Date.UTC(2026, 10, 16) / 1000}`, data: { ...run, userId: 'jo', ...signed, expenseEntries: [{ id: 'e1', title: 'Parking', details: '', jobNumber: 'J-1', date: '2026-11-17T00:00:00.000Z', amount: 12.5 }] } },
    ],
    bookings: [
      booking('b1', 'sam', '2026-11-16'), booking('b2', 'sam', '2026-11-17'), booking('b3', 'op-jo', '2026-11-17'), booking('b4', 'al', '2026-11-18'),
      booking('b5', 'kit', '2026-11-18'),
    ],
    managerSiteBookings: [],
    jobs: [{ id: 'job-1', jobNumber: 'J-1', siteName: 'Station Rd' }],
    payRateHistory: [],
    policyState: { current: POLICY_1200, prior: null, effectiveFrom: null, scheduled: null },
    invoicing: { paymentRunMode: 'recurring_timeframe', recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday' },
    range: { startDayKey: '2026-11-16', endDayKey: '2026-11-22' },
    timeZone: 'Europe/London',
    bookingsCoverFromDayKey: '',
    nowMs: Date.UTC(2026, 10, 25, 12),
  }
}

export function ruleCallCases(): RuleCallCase[] {
  const out: RuleCallCase[] = []
  const zone = 'Europe/London'
  const people = [
    { id: 'u-pat', name: 'Pat', email: 'u-pat@site.test', isActive: true, passwordSet: true, isOperativeMode: true, isManager: false, isAdmin: false, isSuperAdmin: false },
  ]
  for (const bankHolidayDayKeys of [[], ['2026-12-25', '2026-12-28']]) {
    const input = { startDayKey: '2026-12-24', endDayKey: '2026-12-29', includeWeekends: false, timeZone: zone, people, operatives: [], bookings: [], holidays: [], bankHolidayDayKeys }
    out.push({
      function: 'unbookedLabourRows',
      name: bankHolidayDayKeys.length ? 'Christmas week, bank holidays on 25 and 28 Dec' : 'Christmas week, no bank holidays',
      input,
      expected: jsonOf(unbookedLabourRows(input as never)),
    })
  }
  for (const [name, input] of [
    ['Full week of 21 Dec, Christmas Day a bank holiday', { referenceIso: '2026-12-21T09:00:00.000Z', clashLookaheadMode: 'endOfWorkingWeek', timeZone: zone, bankHolidayDayKeys: ['2026-12-25'] }],
    ['New Year Full week with weekends, 28 Dec and 1 Jan bank holidays', { referenceIso: '2027-01-01T12:00:00.000Z', clashLookaheadMode: 'endOfWorkingWeek', includeWeekends: true, timeZone: zone, bankHolidayDayKeys: ['2026-12-28', '2027-01-01'] }],
    ['Seven days ahead, no bank holidays', { referenceIso: '2026-12-21T09:00:00.000Z', clashLookaheadMode: 'numberOfDays', clashLookaheadDays: 7, timeZone: zone, bankHolidayDayKeys: [] }],
  ] as const) {
    out.push({ function: 'unbookedScanDays', name, input, expected: jsonOf(unbookedScanDays(input as never)) })
  }
  for (const bankHolidayDayKeys of [[], ['2026-12-25']]) {
    const input = {
      startDayKey: '2026-12-25',
      endDayKey: '2026-12-25',
      day: POLICY_1200,
      includeWeekends: false,
      bankHolidayDayKeys,
      people: [{ personKey: 'u-pat', name: 'Pat', userId: 'u-pat' }],
      leave: [{ id: 'H1', userId: 'u-pat', startDayKey: '2026-12-25', endDayKey: '2026-12-25', timeSlot: 'AM', approved: true }],
      bookings: [{ id: 'B1', personId: 'u-pat', kind: 'manager', dayKey: '2026-12-25', timeSlot: 'AM' }],
    }
    out.push({
      function: 'leaveCoverageRows',
      name: bankHolidayDayKeys.length ? 'half-day leave on a bank holiday (no leave_cover row)' : 'half-day leave on a working day',
      input,
      expected: jsonOf(leaveCoverageRows(input as never)),
    })
  }
  const WED = '2026-11-18'
  const SAT = '2026-11-21'
  const SUN = '2026-11-22'
  const lines: Array<[string, Record<string, unknown>]> = [
    [WED, { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '18:00' }],
    [WED, { timeSlot: 'FULL DAY' }],
    [WED, { timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '16:00' }],
    [WED, { timeSlot: 'FULL DAY', workStartTime: '7:30', workEndTime: '16:00' }],
    [SAT, { timeSlot: 'FULL_DAY' }],
    [WED, { timeSlot: 'CUSTOM_HOURS' }],
    [WED, { timeSlot: '' }],
    [WED, { timeSlot: 'FULL DAY', workStartTime: '06:00', workEndTime: '18:00' }],
    [WED, { timeSlot: 'FULL DAY', workStartTime: '17:00', workEndTime: '19:00' }],
    [WED, { timeSlot: 'AM', workStartTime: '08:00', workEndTime: '11:00' }],
    [WED, { timeSlot: 'FULL DAY', workStartTime: '08:00', workEndTime: '13:00', isBreakRemoved: true }],
    [SAT, { timeSlot: 'FULL DAY', workStartTime: '08:00', workEndTime: '13:00' }],
    [WED, { timeSlot: 'AM' }],
    [WED, { timeSlot: 'PM' }],
    [WED, { timeSlot: 'Evening' }],
    [WED, { timeSlot: 'Overtime' }],
    [WED, { timeSlot: 'NIGHT_SHIFT' }],
    [SUN, { timeSlot: 'FULL DAY' }],
    [SUN, { timeSlot: 'AM' }],
  ]
  for (const [dayKey, booking] of lines) {
    const priced = jsonOf(bookingPayrollHours({ ...booking, policy: POLICY_1200, dayKey, timeZone: zone } as never))
    const input = { booking, priced, policy: POLICY_1200, dayKey, timeZone: zone }
    out.push({ function: 'dailyOverviewRowSubtitle', name: `${dayKey} ${JSON.stringify(booking)}`, input, expected: dailyOverviewRowSubtitle(input as never) })
  }
  // 1.121.3 §6 (A1): Daily Overview's hours as text (no unit).
  for (const hours of [0, 8, 7.5, 7.266666666666667, 66.25, 0.004, 0.005, 12.999, 1 / 3, 2.1, 59.5]) {
    out.push({ function: 'formatOverviewHours', name: `${hours}`, input: hours, expected: formatOverviewHours(hours) })
  }
  for (const slot of ['FULL DAY', 'Full Day', 'full_day', 'AM', 'PM', 'Morning', 'CUSTOM HOURS', 'EVENING', 'Night_shift', '', null]) {
    out.push({ function: 'bookingShiftLabel', name: `${slot}`, input: slot, expected: bookingShiftLabel(slot) })
  }
  // 1.121.3 §6 (A3): Home's header date in the organisation's zone, `(epoch ms, zone)`. Late evening and just after
  // midnight UTC, a clock change, September ("Sept"), and zones either side of UTC.
  for (const [iso, timeZone] of [
    ['2026-12-08T09:00:00.000Z', 'Europe/London'],
    ['2026-12-08T23:30:00.000Z', 'Europe/London'],
    ['2026-12-08T23:30:00.000Z', 'Australia/Sydney'],
    ['2026-12-08T03:00:00.000Z', 'America/New_York'],
    ['2026-09-15T23:30:00.000Z', 'Europe/London'],
    ['2026-03-29T00:30:00.000Z', 'Europe/London'],
    ['2026-10-25T00:30:00.000Z', 'Europe/London'],
    ['2028-02-29T12:00:00.000Z', 'Asia/Kolkata'],
    ['2026-12-31T11:00:00.000Z', 'Pacific/Chatham'],
  ] as const) {
    const atMs = Date.parse(iso)
    out.push({ function: 'homeHeaderDayLabel', name: `${iso} ${timeZone}`, input: null, args: [atMs, timeZone], expected: homeHeaderDayLabel(atMs, timeZone) })
  }
  out.push(dailyOverviewLeaveRowsCase())
  // 1.123.0 (Android P51, P53, P55, P56): create documents, the booking save plan, notices, the leave request check.
  const call1123 = (fn: string, name: string, input: unknown, run: (value: never) => unknown) =>
    out.push({ function: fn, name, input, expected: jsonOf(run(input as never)) })
  call1123('bookingCreateDocument', 'custom hours on a project, with a group', {
    id: 'A1B2C3D4-0000-4000-8000-000000000001', operativeId: 'U-1', projectId: 'job-1', dateMs: Date.UTC(2026, 11, 14),
    timeSlot: 'custom', status: 'Confirmed', bookedBy: 'Sam Lee', workStartTime: '7:00', workEndTime: '16:00',
    bookingGroupId: 'G-1', jobCollection: 'projects', createdAtMs: 1765700000000,
  }, bookingCreateDocument)
  call1123('bookingCreateDocument', 'missing person refused', { id: 'X', operativeId: '', projectId: 'p', dateMs: 1, timeSlot: 'FULL DAY', status: 'Confirmed', bookedBy: 'a', createdAtMs: 1 }, bookingCreateDocument)
  call1123('subcontractorBookingCreateDocument', 'full day, no contacts', {
    id: 'S-1', subcontractorId: 'firm-1', projectId: 'job-1', dateMs: 1765670400000, timeSlot: 'FULL DAY', bookedBy: 'Sam Lee', createdAtMs: 1765700000000,
  }, subcontractorBookingCreateDocument)
  call1123('holidayRequestCreateDocument', 'pending request, three days', {
    id: 'H-1', organizationId: 'org-1', userId: 'U-1', startDayKey: '2026-12-21', endDayKey: '2026-12-23', timeSlot: 'FULL DAY', timeZone: zone,
  }, holidayRequestCreateDocument)
  call1123('holidayRequestCreateDocument', 'approved self-booking, BST day', {
    id: 'H-2', organizationId: 'org-1', userId: 'U-1', startDayKey: '2026-07-06', timeSlot: 'AM', status: 'approved', approvedByUserId: 'U-1', timeZone: zone,
  }, holidayRequestCreateDocument)
  call1123('isNewDocumentIdForm', 'upper-case UUID', '3F2504E0-4F89-41D3-9A0C-0305E82C3301', isNewDocumentIdForm)
  call1123('isNewDocumentIdForm', 'lower-case UUID', '3f2504e0-4f89-41d3-9a0c-0305e82c3301', isNewDocumentIdForm)
  const planRequest = (overrides: Record<string, unknown> = {}) => ({
    requestId: 'r1', personId: 'U-1', dayKey: '2026-12-14', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '16:00', locationId: 'job-1', ...overrides,
  })
  const clash = [{ id: 'B-9', collection: 'bookings', personId: 'u-1', dayKey: '2026-12-14', timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00', locationId: 'job-2', mayDelete: true }]
  const twoDays = [planRequest(), planRequest({ requestId: 'r2', dayKey: '2026-12-15' })]
  call1123('bookingSavePlan', 'clash row not decided: cannot book', { requests: twoDays, existing: clash, booker: { firstName: 'Sam', surname: 'Lee' } }, bookingSavePlan)
  call1123('bookingSavePlan', 'clash dropped with ✕: only that day', { requests: twoDays, existing: clash, decisions: { r1: 'drop' }, booker: { email: 'sam@x.test' } }, bookingSavePlan)
  call1123('bookingSavePlan', 'clash replaced', { requests: twoDays, existing: clash, decisions: { r1: 'replace' } }, bookingSavePlan)
  // 1.200.1 (Android P964): an answer with the bookings it was given for.
  const cameIn = [...clash, { ...clash[0], id: 'came-in' }]
  const forThis = [String(clash[0].id).toUpperCase()]
  call1123('bookingSavePlan', '✓ given for the booking still there', { requests: twoDays, existing: clash, decisions: { r1: { value: 'confirm', bookingIds: forThis } } }, bookingSavePlan)
  call1123('bookingSavePlan', '✓, then another booking came in: asked again', { requests: twoDays, existing: cameIn, decisions: { r1: { value: 'confirm', bookingIds: forThis } } }, bookingSavePlan)
  call1123('bookingSavePlan', '✓ given for two, one went again', { requests: twoDays, existing: clash, decisions: { r1: { value: 'confirm', bookingIds: [...forThis, 'came-in'] } } }, bookingSavePlan)
  call1123('bookingSavePlan', 'Replace, then another booking came in: asked again, nothing removed', { requests: twoDays, existing: cameIn, decisions: { r1: { value: 'replace', bookingIds: forThis } } }, bookingSavePlan)
  call1123('bookingSavePlan', '✕ holds whatever came in', { requests: twoDays, existing: cameIn, decisions: { r1: { value: 'drop', bookingIds: forThis } } }, bookingSavePlan)
  call1123('bookingConflictAnswerHolds', 'Replace given for two, one went again', { value: 'replace', answeredFor: ['A', 'b'], clashBookingIds: ['a'] }, bookingConflictAnswerHolds)
  call1123('bookingConflictAnswerHolds', '✓ with no list of bookings', { value: 'confirm', answeredFor: null, clashBookingIds: ['a'] }, bookingConflictAnswerHolds)
  call1123('bookingSavePlan', 'exact repeat skipped, cancelled booking ignored', {
    requests: twoDays,
    existing: [
      { id: 'B-1', collection: 'bookings', personId: 'U-1', dayKey: '2026-12-14', timeSlot: 'CUSTOM_HOURS', workStartTime: '7:00', workEndTime: '16:00', locationId: 'JOB-1' },
      { id: 'B-2', collection: 'bookings', personId: 'U-1', dayKey: '2026-12-15', timeSlot: 'FULL DAY', status: 'Cancelled' },
    ],
  }, bookingSavePlan)
  call1123('bookingSavePlan', 'annual leave row confirmed', {
    requests: [planRequest()], timeZone: zone, decisions: { r1: 'confirm' },
    holidays: [{ id: 'H-1', userId: 'U-1', startDayKey: '2026-12-14', endDayKey: '2026-12-14', status: 'approved', timeSlot: 'FULL DAY' }],
  }, bookingSavePlan)
  call1123('bookingSavePlan', 'two people share the new group id', {
    requests: [planRequest(), planRequest({ requestId: 'r2', personId: 'U-2' })], newGroupId: 'NEW-G',
  }, bookingSavePlan)
  call1123('bookingSavePlan', 'two people, one already booked: blocked', {
    requests: [planRequest({ personName: 'Ann' }), planRequest({ requestId: 'r2', personId: 'U-2', personName: 'Bob' })],
    existing: [{ id: 'B-1', collection: 'bookings', personId: 'U-2', dayKey: '2026-12-14', timeSlot: 'CUSTOM_HOURS', workStartTime: '17:00', workEndTime: '19:00' }],
    decisions: { r2: 'confirm' },
  }, bookingSavePlan)
  call1123('bookingBookedByText', 'no name: the email', { firstName: ' ', surname: '', email: 'sam@x.test' }, bookingBookedByText)
  call1123('bookingBookedByText', 'nothing known', null, bookingBookedByText)
  call1123('notificationDocumentId', 'leave request key', 'holidaySubmitted|H-1|M-1', notificationDocumentId)
  call1123('notificationDocumentId', 'key with non-ASCII text', 'bookedUsers|u|o|café ✓|1 sept 2026', notificationDocumentId)
  call1123('bookingCreatedNotice', 'three days in one save', {
    recipientUserId: 'uid-1', bookedPersonId: 'OP-1', bookedBy: 'Sam Lee', job: { id: 'job-1', jobNumber: 'C123', siteName: 'Station Rd' },
    dayKeys: ['2026-12-16', '2026-12-14', '2026-12-15'],
  }, bookingCreatedNotice)
  call1123('bookingCreatedNotice', 'no booker name, no job', { recipientUserId: 'u', bookedPersonId: 'o', bookedBy: '', dayKeys: ['2026-09-01'] }, bookingCreatedNotice)
  call1123('holidayRequestNotice', 'request, September', { approverUserId: 'M-1', holidayId: 'h-1', requesterName: 'Ann Lee', startDayKey: '2026-09-01', endDayKey: '2026-09-02' }, holidayRequestNotice)
  call1123('holidayRequestNotice', 'cancellation, no name', { approverUserId: 'M-1', holidayId: 'h-1', startDayKey: '2026-09-01', cancellation: true }, holidayRequestNotice)
  const leaveBalance = { annualLeaveEnabled: true, daysPerYear: 3, startMonth: 1, endMonth: 12, timeZone: zone }
  call1123('leaveRequestCheck', 'a day already pending: refused', {
    picks: [{ dayKey: '2026-12-15', timeSlot: 'AM' }], records: [{ startDayKey: '2026-12-14', endDayKey: '2026-12-16', status: 'pending' }], balance: leaveBalance,
  }, leaveRequestCheck)
  call1123('leaveRequestCheck', 'a rejected day: not refused', {
    picks: [{ dayKey: '2026-12-15' }], records: [{ startDayKey: '2026-12-15', endDayKey: '2026-12-15', status: 'rejected' }], balance: leaveBalance,
  }, leaveRequestCheck)
  call1123('leaveRequestCheck', 'over the days left: warning, half days 0.5', {
    picks: [{ dayKey: '2026-12-14' }, { dayKey: '2026-12-15' }, { dayKey: '2026-12-16' }, { dayKey: '2026-12-17', timeSlot: 'PM' }],
    records: [{ startDayKey: '2026-03-02', endDayKey: '2026-03-02', status: 'approved', timeSlot: 'AM' }], balance: leaveBalance,
  }, leaveRequestCheck)
  call1123('leaveRequestCheck', 'picks in two leave years, the later one over', {
    picks: [{ dayKey: '2026-12-31' }, { dayKey: '2027-01-04' }, { dayKey: '2027-01-05' }, { dayKey: '2027-01-06' }, { dayKey: '2027-01-07' }],
    records: [], balance: leaveBalance,
  }, leaveRequestCheck)
  // Rulebook 1.124.0: Android writes release 2.
  const r = rule1124 as unknown as Record<string, (...args: never[]) => unknown>
  const one = (fn: string, name: string, input: unknown) => out.push({ function: fn, name, input, expected: jsonOf(r[fn](input as never)) })
  const many = (fn: string, name: string, args: unknown[]) => out.push({ function: fn, name, args, expected: jsonOf(r[fn](...(args as never[]))) } as RuleCallCase)
  one('managerSiteBookingCreateDocument', 'project full day with a rate', { id: 'M-1', organizationId: 'org', userId: 'u1', dateMs: 1765670400000, createdAtMs: 1765600000000, timeSlot: 'FULL DAY', locationType: 'project', locationId: 'job-1', otMultiplierOverride: 2 })
  one('managerSiteBookingCreateDocument', 'office custom hours', { id: 'M-2', organizationId: 'org', userId: 'u1', dateMs: 1765670400000, createdAtMs: 1765600000000, timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00', locationType: 'office', isBreakRemoved: true })
  one('managerSiteBookingCreateDocument', 'refused', { id: 'M', organizationId: 'o', userId: 'u', dateMs: 1, timeSlot: 'X', locationType: 'custom' })
  one('scheduleQuickSelectDays', 'Saturday picks Monday', { todayDayKey: '2026-12-12', count: 1 })
  one('scheduleQuickSelectDays', 'skips Christmas bank holidays', { todayDayKey: '2026-12-24', count: 3, bankHolidayDayKeys: ['2026-12-25', '2026-12-28'] })
  one('holidayCancellationRequestWriteFields', 'asked', { requestedByUserId: 'u', requestedAtMs: 1765600000000 })
  one('holidaySlotChangeWriteFields', 'AM to full day', { storedTimeSlot: 'AM', newTimeSlot: 'FULL DAY' })
  one('holidaySlotChangeWriteFields', 'no change', { storedTimeSlot: 'PM', newTimeSlot: 'PM' })
  const leaveRecord = { id: 'h1', userId: 'u', status: 'approved', timeSlot: 'AM', startDayKey: '2026-12-11', endDayKey: '2026-12-14' }
  one('leaveSlotIncreaseCheck', 'refused over a weekend (2 leave days)', { record: leaveRecord, newTimeSlot: 'FULL DAY', records: [leaveRecord], balance: { annualLeaveEnabled: true, daysPerYear: 1, startMonth: 1, endMonth: 12, timeZone: 'Europe/London' } })
  one('leaveSlotIncreaseCheck', 'allowed', { record: leaveRecord, newTimeSlot: 'FULL DAY', records: [leaveRecord], balance: { annualLeaveEnabled: true, daysPerYear: 25, startMonth: 1, endMonth: 12, timeZone: 'Europe/London' } })
  many('profilePhotoStoragePath', 'path', ['org', 'u1'])
  one('profilePhotoWriteFields', 'new photo', 'https://firebasestorage.googleapis.com/x')
  one('profilePhotoWriteFields', 'removed', '')
  many('nextStoredPushTokens', 'replaced token dropped', [['old', 'ipad'], 'new', ['old']])
  many('nextStoredPushTokens', 'eight at most', [['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'], 'now', []])
  many('pushTokensReplacedBy', 'changed', ['new', 'old'])
  many('pushTokensToRemoveOnSignOut', 'both', ['new', 'old'])
  one('pushPayloadRow', 'received push', { notificationId: 'n1', type: 'timesheet_signed_by_manager', deepLinkUserId: 'u2', deepLinkWeekStartMs: '1765152000000', extra: 'x' })
  one('bookingWriteWaitSeconds', 'late in the budget', { full: 2, elapsedSeconds: 3.5, timedOut: false })
  one('signOutConfirmationText', 'changes and drafts', { pendingCount: 3, siteAuditDraftCount: 1 })
  many('builderWritesMetadata', 'tombstone', ['bookingTombstoneWriteFields'])
  many('offlineAvailability', 'my list', ['works.my_list'])
  many('offlineAvailability', 'mark read', ['notifications.mark_read'])
  many('offlineAvailability', 'cancel request', ['annual_leave.cancel_request'])
  one('organizationSessionProfile', 'membership', { organizationId: 'other', userId: 'u', user: { organizationId: 'home', isActive: true }, membership: { role: 'manager', permissions: { manager: true }, accountActive: false } })
  one('organizationSessionProfile', 'members map only', { organizationId: 'other', userId: 'u', user: { organizationId: 'home' }, membersRole: 'member' })
  one('organizationSwitcherRows', 'three companies', { userId: 'u', openOrganizationId: 'b', nowMs: 1765600000000, organizations: [{ organizationId: 'a', data: { name: 'Alpha', members: { u: 'admin' } } }, { organizationId: 'b', data: { name: 'Beta' }, membership: { role: 'manager' } }, { organizationId: 'c', data: { name: 'aardvark', billing: { status: 'canceled', accessOpen: false } } }] })
  one('settingsHeaderText', 'email only', { email: 'jo.smith@x.com', level: 'manager' })
  one('accountDeletionOutcome', 'deleted', { status: 200, body: { ok: true } })
  one('accountDeletionOutcome', 'wrong password', { status: 401, body: { error: 'Password is incorrect.' } })
  one('accountDeletionOutcome', 'company names', { status: 409, body: { code: 'company_delete_required', orgs: [{ orgId: 'o', orgName: 'Co' }] } })
  one('formatSiteAddress', 'lines with a look-alike x', { addressLine1: '1 High St', townCity: 'London', postcode: 'sw1× 9hr' })
  one('openMapsForProject', 'pin', { latitude: 51.5, longitude: -0.1, usesMapPinForLocation: true })
  one('appleMapsUrlForProject', 'address', { addressLine1: '1 High St', postcode: 'SW1X 9HR' })
  one('annualLeaveAdjustmentsCard', 'year shown, Auckland day', { adjustments: [{ id: 'a', userId: 'U', days: -0.5, reason: '', yearKey: '2026-01-01', createdBy: 'm', createdAtMs: 1797032600000 }], personIds: ['u'], yearKey: '2026-01-01', hasAllowance: false, timeZone: 'Pacific/Auckland' })
  one('homeOverviewChosenMetrics', 'duplicates dropped', ['warnings', 'warnings', 'nope', 'managersOnAL'])
  one('homeOverviewPills', 'admin', { operative: false, admin: true, chosen: ['operativesOnSite', 'warnings'], figures: { tasksDueToday: 1, tasksDueThisWeek: 2, tasksOverdue: 0, outstandingTasksAllUsers: 4, managersOnSiteToday: 1, peopleOnSiteToday: 5, operativesOnALToday: 0, managersOnALToday: 0 }, warningsCount: 0, assignedTasksCount: 3 })
  many('homeWarningsStatusLabel', 'scanning', [null])
  many('homeUpNextDayHeading', 'ordinal', ['2026-05-22'])
  one('homeUpNextManagerRowText', 'working from home, no times', { booking: { locationType: 'working_from_home', timeSlot: 'FULL_DAY' }, siteNameByJobId: {}, startText: '07:30', timeRange: '' })
  one('homeUpNextLabourRowText', 'job and booker', { job: { siteName: 'Station Rd', jobNumber: 'C123' }, startText: '07:30', bookedByName: 'Jo Smith' })

  // Rulebook 1.125.0 (Android P184–P200). Positional arguments go through `args`.
  const call1125 = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push({ function: fn, name, input: null, args, expected: jsonOf(run(...(args as never[]))) })
  const repeat = { id: 'B-1', collection: 'bookings', personId: 'U-1', dayKey: '2026-12-14', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '16:00', locationId: 'job-1' }
  call1123('bookingSavePlan', 'same times, double overtime: asks, never skipped; notes carried', { requests: [planRequest({ otMultiplierOverride: 2, notes: 'Nights' })], existing: [repeat], decisions: { r1: 'confirm' } }, bookingSavePlan)
  call1123('bookingSavePlan', 'every clashing day dropped', { requests: [planRequest()], existing: clash, decisions: { r1: 'drop' } }, bookingSavePlan)
  const notice = { id: 'N-1', organizationId: 'ORG', type: 'booking_created', title: 'T', message: 'M', userId: 'U-1', actorUserId: 'M-1', relatedId: 'job-1', dayKey: '2026-12-14', catalogue: 'projects' }
  call1125('notificationCreateDocument', 'booking notice, stored row cannot be read', [notice, 'unreadable'], notificationCreateDocument)
  call1125('notificationCreateDocument', 'already stored: refused', [notice, 'exists'], notificationCreateDocument)
  call1125('notificationCreateDocument', 'scheduled reminder keeps its due instant', [{ ...notice, type: 'timesheet_submission_reminder', dueAtMs: 1765700000000, deepLinkWeekStartMs: 1765670400000 }, 'missing'], notificationCreateDocument)
  const noticeRoster = [
    { id: 'UID-PAT', email: 'pat@site.test', isActive: true, passwordSet: true },
    { id: 'UID-MO', email: 'mo@site.test', isActive: true, passwordSet: true },
  ]
  call1123('bookingCreatedNotices', 'two booked ids, one account: one notice', {
    booked: [{ personId: 'OP-PAT', dayKeys: ['2026-12-15'] }, { personId: 'uid-pat', dayKeys: ['2026-12-14', '2026-12-15'] }, { personId: 'UID-MO', dayKeys: ['2026-12-14'] }],
    booker: { id: 'UID-MO' }, roster: noticeRoster, operatives: [{ id: 'OP-PAT', email: 'Pat@site.test' }], bookedBy: 'Mo Lee', job: { id: 'job-1', jobNumber: 'C123', siteName: 'Station Rd' },
  }, bookingCreatedNotices)
  const requester = { id: 'UID-PAT', email: 'pat@site.test', firstName: 'Patricia', surname: 'Oldham' }
  call1123('leaveRequesterName', 'the Operatives list name first', { user: requester, operatives: [{ id: 'OP-PAT', email: 'pat@site.test', firstName: 'Pat', lastName: 'Oldham' }] }, leaveRequesterName)
  call1123('leaveRequesterName', 'no Operatives row: the account name', { user: requester, operatives: [] }, leaveRequesterName)
  call1123('bookingClashRowText', 'a job, an AM with no job loaded, an office', {
    day: POLICY_1200,
    bookings: [
      { dayKey: '2026-12-14', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '16:00', job: { jobNumber: 'C123', siteName: 'Station Rd' } },
      { dayKey: '2026-12-14', timeSlot: 'AM' },
      { dayKey: '2026-12-14', timeSlot: 'FULL DAY', locationType: 'office' },
    ],
  }, bookingClashRowText)
  call1123('bookingClashRowText', 'nothing known about the other booking', { bookings: [] }, bookingClashRowText)
  for (const [name, input] of [
    ['all confirmed', { results: [{ status: 'saved' }, { status: 'saved' }] }],
    ['one queued', { results: [{ status: 'saved' }, { status: 'queued' }] }],
    ['one refused', { results: [{ status: 'saved' }, { status: 'refused', message: 'Not allowed.' }] }],
    ['1.200.0 one refused, with names', { results: [{ status: 'saved', label: 'Ann Admin' }, { status: 'refused', message: 'Not allowed', label: 'Ben Bell' }, { status: 'queued', label: 'Cat Cole' }] }],
    ['1.200.0 one refused in an edit', { results: [{ status: 'saved' }, { status: 'refused', message: 'Not allowed.' }], edit: true }],
    ['all refused', { results: [{ status: 'refused' }] }],
    ['nothing new', { results: [] }],
    ['every clashing day dropped', { results: [], everyClashingDayDropped: true }],
    ['an edit saved', { results: [{ status: 'saved' }], edit: true }],
  ] as const) {
    call1123('bookingSaveOutcome', name, input, bookingSaveOutcome)
  }
  call1123('schedulablePeople', 'role and switches disagree; pending and placeholder rows left out; a ghost', {
    jobId: 'job-1',
    bookings: [{ operativeId: 'op-eve', projectId: 'JOB-1', status: 'Confirmed' }],
    users: [
      { id: 'U-ANN', email: 'ann@x.test', firstName: 'Ann', surname: 'Ash', role: 'operative', manager: true },
      { id: 'U-BOB', email: 'bob@x.test', firstName: 'Bob', surname: 'Bell', role: 'manager', operativeMode: true },
      { id: 'U-CAL', email: 'cal@x.test', firstName: 'Cal', surname: 'Cole' },
      { id: 'U-EVE', email: 'eve@x.test', firstName: 'Eve', surname: 'East', role: 'manager', manager: true },
      { id: 'U-FLO', email: 'flo@x.test', firstName: 'Flo', surname: 'Finn', role: 'operative', passwordSet: false },
      { id: 'U-GUS', email: '', firstName: 'Gus', surname: 'Ghost', role: 'operative', operativeMode: true, passwordSet: false, ghost: true },
    ],
    operatives: [
      { id: 'OP-EVE', email: 'Eve@x.test', firstName: 'Eve', lastName: 'East', tradeTypePreset: 'Plumber' },
      { id: 'OP-FLO', email: 'flo@x.test', firstName: 'Flo', lastName: 'Finn' },
      { id: 'OP-PH', email: 'placeholder@x.test', firstName: 'Place', lastName: 'Holder' },
    ],
  }, schedulablePeople)
  call1123('schedulablePeople', 'one entry each: a ghost who signed up, a linked row with no email, a deactivated ghost', {
    jobId: 'job-1',
    bookings: [{ operativeId: 'G-1', projectId: 'job-1', status: 'Confirmed' }],
    users: [
      { id: 'U-1', email: 'pat@x.test', firstName: 'Pat', surname: 'Old', role: 'operative', formerUserIds: ['G-1'] },
      { id: 'U-2', email: 'mo@x.test', firstName: 'Mo', surname: 'Lee', role: 'manager', manager: true },
      { id: 'G-3', email: '', firstName: 'Gus', surname: 'Gone', role: 'operative', operativeMode: true, passwordSet: false, ghost: true, isActive: false },
    ],
    operatives: [
      { id: 'G-1', email: '', firstName: 'Pat', lastName: 'Old', linkedUserId: 'G-1' },
      { id: 'R-2', email: '', firstName: 'Mo', lastName: 'Lee', linkedUserId: 'U-2' },
      { id: 'G-3', email: '', firstName: 'Gus', lastName: 'Gone', linkedUserId: 'G-3' },
    ],
  }, schedulablePeople)
  // P713 §11: "already on this job" for managers, from their own bookings as stored.
  const p713 = [
    { id: 'U-MO', email: 'mo@x.test', firstName: 'Mo', surname: 'Lee', role: 'manager', manager: true, formerUserIds: ['U-MO-OLD'] },
    { id: 'U-NAT', email: 'nat@x.test', firstName: 'Nat', surname: 'Orr', role: 'admin', adminAccess: true },
    { id: 'U-OLA', email: 'ola@x.test', firstName: 'Ola', surname: 'Pye', role: 'manager', manager: true },
    { id: 'U-PIP', email: 'pip@x.test', firstName: 'Pip', surname: 'Quin', role: 'manager', manager: true },
  ]
  for (const [name, managerSiteBookings] of [
    ['managers: on the job, on another job, in the office', [
      { userId: 'u-mo', locationType: 'project', locationId: 'JOB-1', status: 'Confirmed' },
      { userId: 'U-NAT', locationType: 'project', locationId: 'job-2' },
      { userId: 'U-OLA', locationType: 'office', locationId: 'job-1' },
    ]],
    ['managers: a former login on small works, a cancelled booking, a working-from-home day', [
      { userId: 'U-MO-OLD', locationType: 'small_work', locationId: 'job-1' },
      { userId: 'U-NAT', locationType: 'small_work', locationId: 'job-1', status: 'Cancelled' },
      { userId: 'U-OLA', locationType: 'working_from_home', locationId: null },
    ]],
  ] as const) call1123('schedulablePeople', name, { jobId: 'job-1', bookings: [{ operativeId: 'U-PIP', projectId: 'job-1' }], managerSiteBookings, users: p713, operatives: [] } as never, schedulablePeople)
  call1125('canBookStandardDayWindow', 'weekdays', [POLICY_1200, ['2026-12-14', '2026-12-15']], canBookStandardDayWindow)
  call1125('canBookStandardDayWindow', 'a Saturday: custom hours only', [POLICY_1200, ['2026-12-19']], canBookStandardDayWindow)
  call1123('customHoursBookingFields', 'Saturday hours at double', { startTime: '7:30', endTime: '13:00', chosenMultiplier: 2, organizationMultiplier: 1.5 }, customHoursBookingFields)
  call1123('customHoursBookingFields', 'finish before start', { startTime: '16:00', endTime: '07:30' }, customHoursBookingFields)
  call1123('bookingCreateDocument', 'a Saturday booked as custom hours, no break', {
    id: 'A1B2C3D4-0000-4000-8000-000000000003', operativeId: 'U-1', projectId: 'job-1', dateMs: Date.UTC(2026, 11, 19),
    timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '13:00', isBreakRemoved: true, otMultiplierOverride: 2, notes: 'Shutdown',
    status: 'Confirmed', bookedBy: 'Sam Lee', jobCollection: 'projects', createdAtMs: 1765700000000,
  }, bookingCreateDocument)
  call1123('scheduleBookingHoursTotals', 'two people, one dropped a day', {
    dayKeys: ['2026-12-14', '2026-12-15'], choice: { timeSlot: 'FULL DAY' }, people: [{ personId: 'U-1' }, { personId: 'U-2', dayKeys: ['2026-12-14'] }], policy: POLICY_1200, timeZone: zone,
  }, scheduleBookingHoursTotals)
  call1123('scheduleBookingHoursTotals', 'one person has their own hours', {
    dayKeys: ['2026-12-14'], choice: { timeSlot: 'FULL DAY' }, policy: POLICY_1200, timeZone: zone,
    people: [{ personId: 'U-1', choiceByDay: { '2026-12-14': { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:00' } } }],
  }, scheduleBookingHoursTotals)
  call1125('staffTradeLabel', 'Other with a typed trade', ['Other', ' Glazier '], staffTradeLabel)
  call1125('staffTradeLabel', 'none', [null, null], staffTradeLabel)
  call1123('leavePicksSummary', 'two and a half days, one left', { picks: [{ dayKey: '2026-12-14', timeSlot: 'FULL DAY' }, { dayKey: '2026-12-15', timeSlot: 'FULL DAY' }, { dayKey: '2026-12-16', timeSlot: 'AM' }], remaining: 1 }, leavePicksSummary)
  call1123('leavePicksSummary', 'no allowance', { picks: [{ dayKey: '2026-12-14', timeSlot: 'PM' }], remaining: null }, leavePicksSummary)
  call1125('timesheetRowFigures', 'list hours to the nearest half hour', [{ hours: 42.3, overtimeHours: 2.75, priceWork: 1250, expenses: 12.5 }, { currency: 'GBP', periodLabel: '16–30 Nov 2026' }], timesheetRowFigures)
  // 1.127.0 (P83, P201–P203, P210–P213).
  const quickUsers = [
    { id: 'U-OP', organizationId: 'ORG', email: 'op@x.test', firstName: 'Pat', surname: 'Lee', role: 'operative', operativeMode: true, passwordSet: true },
    { id: 'U-MG', organizationId: 'ORG', email: 'mg@x.test', firstName: 'Mo', surname: 'Khan', role: 'manager', manager: true, passwordSet: true },
    { id: 'U-ML', organizationId: 'ORG', email: 'ml@x.test', firstName: 'Max', surname: 'List', role: 'manager', manager: true, passwordSet: true },
    { id: 'P-OLD', organizationId: 'ORG', email: 'new@x.test', firstName: 'Ana', surname: 'New', role: 'manager', manager: true, passwordSet: false },
    { id: 'U-NEW', organizationId: 'ORG', email: 'new@x.test', firstName: 'Ana', surname: 'New', role: 'manager', manager: true, passwordSet: true },
    { id: 'U-WAIT', organizationId: 'ORG', email: 'wait@x.test', firstName: 'Wes', surname: 'Wait', role: 'manager', manager: true, passwordSet: false },
  ]
  const quickOperatives = [
    { id: 'R-OP', email: 'op@x.test', firstName: 'Pat', lastName: 'Lee', isActive: true },
    { id: 'R-ML', email: 'ml@x.test', firstName: 'Max', lastName: 'List', isActive: true },
    { id: 'R-NO', email: '', firstName: 'Cat', lastName: 'Alogue', isActive: true },
  ]
  for (const [name, id, jobCollection] of [
    ['an operative, from an old row id', 'r-op', 'projects'],
    ['a manager', 'U-MG', 'projects'],
    ['a manager on small works', 'U-MG', 'smallWorks'],
    ['a manager who is also on the Operatives list', 'U-ML', 'projects'],
    ['a catalogue row with no account', 'R-NO', 'projects'],
    ['a pending invite gives way to the live account', 'P-OLD', 'projects'],
    ['not signed up: nobody to book', 'U-WAIT', 'projects'],
    ['nobody known', 'GONE', 'projects'],
  ] as const)
    call1123('scheduleQuickAddTarget', name, { personIds: [id], jobCollection, organizationId: 'ORG', users: quickUsers, operatives: quickOperatives }, scheduleQuickAddTarget)
  const dayBooking = { id: 'B1', personId: 'R-OP', dayKey: '2026-12-16', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '12:00', status: 'Confirmed' }
  const dayHours = { personIds: ['U-OP', 'R-OP'], dayKey: '2026-12-16', policy: DEFAULT_PAYROLL_POLICY, timeZone: zone }
  call1123('personDayHours', 'half a day booked, the rest being added', { ...dayHours, bookings: [dayBooking, { ...dayBooking, id: 'B2', status: 'Cancelled' }, { ...dayBooking, id: 'B3', personId: 'R-X' }], newBooking: { timeSlot: 'CUSTOM_HOURS', workStartTime: '13:00', workEndTime: '15:00' } }, personDayHours)
  call1123('personDayHours', 'editing: the booking itself is left out', { ...dayHours, bookings: [dayBooking], ignoreBookingIds: ['b1'], newBooking: { timeSlot: 'FULL DAY' } }, personDayHours)
  call1123('scheduleEmptyDayLabel', 'can be booked', { personName: 'Pat Lee', dayKey: '2026-12-16', canQuickAdd: true }, scheduleEmptyDayLabel)
  call1123('scheduleEmptyDayLabel', 'cannot', { personName: 'Pat Lee', dayKey: '2026-12-16' }, scheduleEmptyDayLabel)
  const choice = { timeSlot: 'CUSTOM_HOURS', workStartTime: '7:00', workEndTime: '16:00', isBreakRemoved: true, otMultiplierOverride: 2 }
  for (const [name, days] of [
    ['full day', [{ dayKey: '2026-12-16', choice: { timeSlot: 'FULL DAY' } }]],
    ['own times, no break, own rate', [{ dayKey: '2026-12-16', choice }]],
    ['the same on two days', [{ dayKey: '2026-12-16', choice }, { dayKey: '2026-12-17', choice }]],
    ['different days', [{ dayKey: '2026-12-16', choice }, { dayKey: '2026-12-17', choice: { timeSlot: 'AM' } }]],
  ] as const)
    call1123('bookingPersonHoursText', name, { days, policy: DEFAULT_PAYROLL_POLICY, timeZone: zone }, bookingPersonHoursText as never)
  call1125('bookingOnSiteHours', 'finish minus start', ['07:00', '16:15'], bookingOnSiteHours)
  call1125('bookingOnSiteHours', 'finish before start', ['22:00', '06:00'], bookingOnSiteHours)
  call1125('bookingOnSiteHours', 'overnight timesheet line', ['22:00', '06:00', { allowOvernight: true }], bookingOnSiteHours)
  call1125('bookingWheelTimes', 'on a quarter hour', ['07:30', '16:00'], bookingWheelTimes)
  call1125('bookingWheelTimes', 'nearest quarter hour', ['07:20', '23:55'], bookingWheelTimes)
  call1125('bookingWheelTimes', 'missing', [null, ''], bookingWheelTimes)
  call1125('bookingWheelTimes', 'the stored finish is midnight: 24:00 is offered too', ['16:00', '24:00'], bookingWheelTimes)
  call1125('bookingWheelTimes', 'a start at midnight does not offer it', ['00:00', '23:45'], bookingWheelTimes)
  for (const [name, bookedBy] of [['an older booking: a users id', 'u-op'], ['no name: the email', 'U-X'], ['a stored name', 'Sam Boss'], ['an id nobody has', 'GONE']] as const)
    call1125('homeUpNextBookerName', name, [bookedBy, [...quickUsers, { id: 'U-X', email: 'sam.x@x.test' }]], homeUpNextBookerName as never)
  const csvRow = (id: string, name: string, productCode: string, size = '') => ({ id, name, category: 'Other', brand: '', productCode, orderUnit: 'Each', contentAmount: null, contentMeasure: null, size, rowNumber: 2 })
  const storedMaterial = (id: string, name: string, productCode: string) => ({ id, data: { ...materialCatalogueItemFields({ id, name, productCode, orderUnit: 'Each', category: 'Other' }), createdByUserId: 'U-1', createdByName: 'First Person' } })
  const catalogue = { stored: [storedMaterial('M1', 'Cable Tie', 'CT1'), storedMaterial('M2', 'Conduit', ''), storedMaterial('M3', 'Old Item', 'X')], loaded: true, newIds: ['N1', 'N2', 'N3'], createdByUserId: 'U-9', createdByName: 'Pat Lee', createdAt: 1 }
  call1123('materialCatalogueImportPlan', 'no Catalogue IDs: matched by name and code, one new, one removed', { ...catalogue, rows: [csvRow('', ' cable  TIE', 'ct1', '200mm'), csvRow('', 'Conduit', ''), csvRow('', 'New Item', 'N')] }, materialCatalogueImportPlan as never)
  call1123('materialCatalogueImportPlan', 'a Catalogue ID wins over the name', { ...catalogue, rows: [csvRow('', 'Cable Tie', 'CT1'), csvRow('m1', 'Cable Tie Long', 'CT1')] }, materialCatalogueImportPlan as never)
  call1123('materialCatalogueImportPlan', 'a row could not be read: nothing removed', { ...catalogue, unreadRows: 1, rows: [csvRow('M1', 'Cable Tie', 'CT1')] }, materialCatalogueImportPlan as never)
  call1123('materialCatalogueImportPlan', 'the catalogue could not be read: nothing written', { ...catalogue, loaded: false, stored: [], rows: [csvRow('', 'Conduit', '')] }, materialCatalogueImportPlan as never)
  // 1.128.0 (P68 a, P222–P231, P256).
  const jobForm = {
    id: 'JOB-1', jobNumber: ' C646 ', siteName: 'Lancelot Place', addressLine1: '1 High St', addressLine2: '', townCity: 'London', postcode: 'sw1x9hr',
    client: { id: 'C1', name: 'Acme' }, startDay: '2026-07-01', endDay: '2026-07-31', jobTypeName: 'CAT A', managerIds: ['M1', 'M2'], primaryManagerName: 'Jo Bloggs', description: '',
  }
  const jobPeople = { managers: [{ id: 'M1', email: 'jo@x.test' }], accounts: [{ id: 'U1', email: 'jo@x.test', isActive: true }] }
  const jobContext = { organizationId: 'ORG', collection: 'projects' as const, nowIso: '2026-06-30T09:00:00Z', timeZone: 'Europe/London', ...jobPeople }
  const jobMade = jobCreateDocument(jobForm, jobContext)
  const jobStored = jobMade.ok ? jobMade.set : {}
  call1125('jobCreateDocument', 'a project with two managers, in summer time', [jobForm, jobContext], jobCreateDocument)
  call1125('jobCreateDocument', 'small works on a map pin with its own type', [{ ...jobForm, addressLine1: '', townCity: '', postcode: '', useMapPin: true, latitude: 51.5, longitude: -0.1, jobTypeName: 'Heritage', managerIds: ['M1'] }, { ...jobContext, collection: 'smallWorks' as const }], jobCreateDocument)
  call1125('jobCreateDocument', 'no client and no managers', [{ ...jobForm, client: null, managerIds: [] }, jobContext], jobCreateDocument)
  call1125('jobSaveFields', 'nothing changed', [jobStored, { ...jobForm, jobNumber: 'C646', useMapPin: false }, { collection: 'projects', timeZone: 'Europe/London', ...jobPeople }], jobSaveFields)
  call1125('jobSaveFields', 'the name and the start day', [jobStored, { ...jobForm, siteName: 'Lancelot', startDay: '2026-07-02' }, { collection: 'projects', timeZone: 'Europe/London', ...jobPeople }], jobSaveFields)
  call1125('jobSaveFields', 'from a map pin to the address', [{ ...jobStored, latitude: 51.5, longitude: -0.1, usesMapPinForLocation: true }, { ...jobForm, useMapPin: false }, { collection: 'projects', timeZone: 'Europe/London', ...jobPeople }], jobSaveFields)
  call1125('jobSaveFields', 'a manager removed', [jobStored, { ...jobForm, managerIds: ['M2'], primaryManagerName: 'Al Smith' }, { collection: 'projects', timeZone: 'Europe/London', ...jobPeople }], jobSaveFields)
  call1125('jobSaveFields', 'a viewer who may not change managers', [jobStored, { ...jobForm, managerIds: ['M2'] }, { collection: 'projects', timeZone: 'Europe/London', mayChangeManagers: false }], jobSaveFields)
  for (const [name, form] of [['complete', jobForm], ['only the client missing', { ...jobForm, client: null }], ['only the managers missing', { ...jobForm, managerIds: [] }], ['nothing filled', {}], ['end before start', { ...jobForm, endDay: '2026-06-30' }]] as const)
    call1125('jobFormRequiredProgress', name, [form, { collection: 'projects' }], jobFormRequiredProgress as never)
  call1125('jobFormDefaultEndDay', 'a project', ['2026-12-10', 'projects'], jobFormDefaultEndDay)
  call1125('jobFormDefaultEndDay', 'small works', ['2026-12-28', 'smallWorks'], jobFormDefaultEndDay)
  for (const [from, to] of [['2026-12-10', '2027-01-09'], ['2026-01-31', '2026-02-28'], ['2026-01-31', '2026-03-01']]) call1125('jobDurationText', `${from} to ${to}`, [from, to], jobDurationText)
  const adminRole = { isSuperAdmin: false, isAdmin: true, isManager: false, isOperativeMode: false }
  const companyAdmins = [{ id: 'A1', email: 'a1@x.test', isActive: true, role: adminRole }, { id: 'A2', email: 'a2@x.test', isActive: true, role: adminRole }]
  call1125('jobCreatedNotices', 'a project, told to the other admin', [{ id: 'JOB-1', jobNumber: 'C646', siteName: 'Lancelot Place' }, { collection: 'projects', organizationId: 'ORG', actorUserId: 'A1', actorName: 'Jo Bloggs', roster: companyAdmins }], jobCreatedNotices)
  call1125('operativeCreatedNotices', 'added by an admin', [{ id: 'U5', firstName: 'Sam', surname: 'Lee' }, { organizationId: 'ORG', actorUserId: 'A1', roster: companyAdmins }], operativeCreatedNotices)
  call1125('operativeCreatedNotices', 'added by an Operatives manager', [{ id: 'U5', firstName: 'Sam', surname: 'Lee' }, { organizationId: 'ORG', actorUserId: 'OM', roster: companyAdmins }], operativeCreatedNotices)
  const complianceStored = { documents: { insurance: [{ id: 'D1', path: 'organizations/ORG/compliance/u1_10.pdf', docType: 'professional_indemnity', title: 'Professional indemnity', issuer: 'Acme', reference: 'NEW-1', coverAmount: 5000000, expiresOn: '2027-03-31', uploadedBy: 'u1' }] } }
  const complianceOpened = { docType: 'professional_indemnity', title: 'Professional indemnity', issuer: 'Acme', reference: 'OLD-1', coverAmount: 5000000, expiresOn: '2027-03-31' }
  const complianceEdit = { section: 'insurance', organizationId: 'ORG', entryId: 'D1', todayKey: '2026-12-26', details: { ...complianceOpened, coverAmount: '5000000', expiresOn: '2028-03-31' }, updatedAtMs: 1797000000000, updatedBy: 'u2' }
  for (const [name, edit] of [
    ['the entry as opened: only the changed expiry, another admin\u2019s reference stays', { ...complianceEdit, opened: complianceOpened }],
    ['without `opened`: every detail of the form', complianceEdit],
    ['nothing changed in the form', { ...complianceEdit, details: complianceOpened, opened: complianceOpened }],
  ] as const) call1125('orgComplianceUpdateWriteFields', `1.198.0 ${name}`, [complianceStored, edit], orgComplianceUpdateWriteFields as never)
  call1125('managerCreatedNotices', 'added by an admin', [{ id: 'U6', firstName: 'Max', surname: 'Lee' }, { organizationId: 'ORG', actor: { id: 'A1', firstName: 'Jo', surname: 'Bloggs' }, roster: companyAdmins }], managerCreatedNotices as never)
  call1125('managerCreatedNotices', 'a manager and an actor with no name: their emails', [{ id: 'U6', email: 'max@x.test' }, { organizationId: 'ORG', actor: { id: 'A1', email: 'a1@x.test' }, roster: companyAdmins }], managerCreatedNotices as never)
  const editAdmin = { id: 'AD', role: 'admin', adminAccess: true }
  const editManager = { id: 'MG', role: 'manager', manager: true }
  const editOperativesManager = { id: 'OM', role: 'manager', manager: true, operatives: true }
  const editOperative = { id: 'OP', role: 'operative', operativeMode: true }
  const editCreator = { id: 'CR', role: 'admin', adminAccess: true }
  for (const [name, viewer, target] of [
    ['an admin and a manager', editAdmin, editManager],
    ['an admin and the creator with no stored flag', editAdmin, editCreator],
    ['the creator and themself', editCreator, editCreator],
    ['an Operatives manager and an operative', editOperativesManager, editOperative],
    ['an Operatives manager and a manager', editOperativesManager, editManager],
    ['a viewer in operative mode', editOperative, editManager],
    ['an admin and a ghost', editAdmin, { ...editOperative, ghost: true }],
  ] as const)
    call1125('editUserAccess', name, [viewer, target, { creatorUserId: 'CR' }], editUserAccess as never)
  const inviteBase = { email: 'sam@x.test', organizationId: 'ORG', firstName: 'Sam', surname: 'Lee', employmentType: 'self_employed', timesheetsEnabled: true, annualLeaveEnabled: true, annualLeaveDaysPerYear: 25 }
  for (const [name, invitation] of [
    ['an operative on a day rate', { ...inviteBase, role: 'operative', permissions: { operativeMode: true, materials: true }, assignedManagerUserIds: ['OM'], payBasis: 'day', dayRate: 200, tradeTypePreset: 'Plumber' }],
    ['a manager on an hourly rate, leave off', { ...inviteBase, role: 'manager', permissions: { manager: true, projects: true }, assignedManagerUserId: 'AD', payBasis: 'hourly', hourlyRate: 25, annualLeaveEnabled: false }],
    ['a PAYE admin with no line manager and no rate', { email: 'ad@x.test', organizationId: 'ORG', firstName: 'Ada', surname: 'Min', role: 'admin', permissions: { adminAccess: true }, employmentType: 'paye', hasNoLineManager: true }],
    ['no level', { email: 'x@x.test', organizationId: 'ORG', permissions: {} }],
  ] as const)
    call1125('invitePlaceholderUserCreateFields', name, [invitation, { userId: 'U5' }], invitePlaceholderUserCreateFields as never)
  for (const email of ['a@b', 'a@b.co', ' sam@x.test ']) call1125('inviteEmailValid', `"${email}"`, [email], inviteEmailValid)
  call1125('inviteDetailsError', 'blank names', [{ firstName: ' ', surname: '', email: 'a@b.co', level: 'operative' }], inviteDetailsError as never)
  call1125('inviteDetailsError', '"Other" with no words', [{ firstName: 'Sam', surname: 'Lee', email: 'a@b.co', level: 'operative', tradeTypePreset: 'Other' }], inviteDetailsError as never)
  call1125('inviteDetailsError', 'an admin needs no trade', [{ firstName: 'Sam', surname: 'Lee', email: 'a@b.co', level: 'admin' }], inviteDetailsError as never)
  for (const typed of ['', '0', '40', '400']) call1125('addUserLeaveDays', `"${typed}"`, [typed, { daysPerYear: 25 }], addUserLeaveDays)
  call1125('addUserDefaultLineManagers', 'a manager adding an operative', [editOperativesManager, { level: 'operative' }], addUserDefaultLineManagers as never)
  call1125('addUserDefaultLineManagers', 'an admin adding a manager', [editAdmin, { level: 'manager' }], addUserDefaultLineManagers as never)
  call1125('staffTradeComplete', '"Other" with its own words', ['Other', 'Signwriter'], staffTradeComplete)
  call1125('staffTradeComplete', '"Other" without', ['Other', ''], staffTradeComplete)
  for (const day of ['2026-06-30', '2026-07-01', '2026-07-02'])
    call1125('employmentEffectiveLabel', day, [{ employmentType: 'paye', employmentTypeTransitionFrom: 'self_employed', employmentTypeEffectiveAt: '2026-06-30T23:00:00Z' }, day, 'Europe/London'], employmentEffectiveLabel as never)
  call1125('wholesalerFields', 'one contact dropped, the first ticked is the primary, a phone cleared', [
    { name: ' City ', trade: '', contacts: [{ id: 'K1', name: 'Al', email: 'al@x.test', phone: '' }, { id: 'K2', name: 'Bo', email: 'bo@x.test', isPrimary: true }, { id: 'K3', name: 'Cy', email: 'cy@x.test', isPrimary: true }, { id: 'K4', name: '', email: 'd@x.test' }] },
    [{ id: 'K1', name: 'Al', email: 'al@x.test', phone: '01', createdAt: 1700000000000 }], { nowIso: '2026-12-17T10:00:00Z' },
  ], wholesalerFields)
  call1125('wholesalerFields', 'no usable contact', [{ name: 'City', contacts: [{ id: 'K1', name: 'Al', email: '' }] }, [], { nowIso: '2026-12-17T10:00:00Z' }], wholesalerFields)
  // 1.126.0 (P206–P209).
  call1125('customHoursTimesError', 'a finish after the start', ['7:30', '16:00'], customHoursTimesError)
  call1125('customHoursTimesError', 'finish before start', ['16:00', '07:30'], customHoursTimesError)
  call1125('customHoursTimesError', 'equal times', ['07:30', '07:30'], customHoursTimesError)
  call1125('customHoursTimesError', 'no finish', ['07:30', null], customHoursTimesError)
  call1125('customHoursTimesError', 'overnight timesheet line', ['22:00', '06:00', { allowOvernight: true }], customHoursTimesError)
  const homeOperative = { role: 'operative', operativeMode: true, siteAudit: true, employmentType: 'self_employed', organizationId: 'ORG' }
  const homeManager = { role: 'manager', manager: true, operatives: true, projects: true, smallWorks: false, dailyOverview: true, subContractors: true, wholesalersOrderHistory: false, employmentType: 'paye', organizationId: 'ORG' }
  const homeAdmin = { role: 'admin', adminAccess: true, employmentType: 'paye', organizationId: 'ORG' }
  for (const [who, person] of [['operative', homeOperative], ['operatives manager', homeManager], ['admin', homeAdmin], ['not loaded', null]] as const) {
    call1125('homeQuickActionDefaults', who, [person], homeQuickActionDefaults)
    call1125('homeQuickActionChoices', who, [person], homeQuickActionChoices)
  }
  call1125('homeQuickActionChoices', 'operatives manager whose flags are only in the permissions map: no Add user', [{ role: 'manager', organizationId: 'ORG', permissions: { manager: true, operatives: true } }], homeQuickActionChoices)
  call1125('homeQuickActionLayout', 'operative: a missing standard tile goes back at the end', [['op-settings', 'staff-my-qualifications', 'op-projects', 'staff-general-app', 'op-settings'], homeOperative], homeQuickActionLayout)
  call1125('homeQuickActionLayout', 'admin: removed tiles stay off, unknown and barred ids dropped', [['staff-tasks', 'staff-general-app', 'nope', 'staff-map'], homeAdmin], homeQuickActionLayout)
  call1125('homeQuickActionLayout', 'nothing left: the defaults', [['op-projects'], homeManager], homeQuickActionLayout)
  call1125('homeQuickActionRemovable', 'operative standard tile', ['op-projects', homeOperative], homeQuickActionRemovable)
  call1125('homeQuickActionRemovable', 'operative extra tile', ['staff-my-qualifications', homeOperative], homeQuickActionRemovable)
  const homeTasks = [
    { status: 'To Do', assignedOperativeIds: ['r-1'] },
    { status: 'In Progress', assignedManagerIds: ['U-1'], dueDate: Date.UTC(2026, 11, 1) },
    { status: 'Completed', assignedOperativeIds: ['R-1'] },
    { status: 'To Do', assignedOperativeIds: ['R-9'] },
  ]
  const homePeople = { viewer: { id: 'U-1', email: 'pat@x.test' }, roster: [{ id: 'U-1', email: 'pat@x.test' }], operatives: [{ id: 'R-1', email: 'Pat@x.test' }], managers: [], tasks: homeTasks }
  const homeQualifications = {
    referenceIso: '2026-12-16T09:00:00.000Z', timeZone: zone,
    operatives: [
      { id: 'R-1', isActive: true, name: 'Pat Old', email: 'pat@x.test', expiries: [{ qualificationId: 'q1', name: 'IPAF', expiryIso: '2026-12-20T00:00:00.000Z' }, { qualificationId: 'q2', name: 'CSCS', expiryIso: '2027-12-20T00:00:00.000Z' }] },
      { id: 'R-9', isActive: true, name: 'Mo Lee', email: 'mo@x.test', expiries: [{ qualificationId: 'q1', name: 'IPAF', expiryIso: '2026-12-20T00:00:00.000Z' }] },
    ],
  }
  const homeLeave = {
    viewer: { id: 'U-1', role: { isSuperAdmin: false, isAdmin: true, isManager: false, isOperativeMode: false } },
    requests: [{ userId: 'U-2', status: 'pending' }, { userId: 'U-1', status: 'pending' }, { userId: 'U-2', status: 'approved' }],
    roster: [{ id: 'U-1', email: 'pat@x.test', role: 'admin' }, { id: 'U-2', email: 'mo@x.test', role: 'operative' }],
  }
  call1123('homePendingTasks', 'operative: own open tasks and own expiring qualifications', { ...homePeople, user: homeOperative, leave: homeLeave, qualifications: homeQualifications }, homePendingTasks)
  call1123('homePendingTasks', 'admin: own open tasks and leave to decide', { ...homePeople, user: homeAdmin, leave: homeLeave, qualifications: homeQualifications }, homePendingTasks)
  call1125('jobTaskLimitError', 'under the limit', ['job-1', [{ projectId: 'JOB-1' }]], jobTaskLimitError)
  // The jobs at 500 tasks are in canonical.test.ts (the rows would add 4,000 lines here).
  call1123('homeTaskLimitBanner', 'no job is full', { jobs: [{ id: 'job-1', jobNumber: 'C646' }], tasks: [{ projectId: 'job-1' }], user: homeAdmin }, homeTaskLimitBanner)
  // 1.129.0 (P1): Android's forced update, compared as iOS.
  const update = rule1124.appUpdateRequired
  call1125('appUpdateRequired', 'android below minimumAndroidBuild', [{ platform: 'android', runningBuild: 41 }, { minimumAndroidBuild: 42 }], update)
  call1125('appUpdateRequired', 'android equal to minimumAndroidBuild', [{ platform: 'android', runningBuild: 42 }, { minimumAndroidBuild: 42 }], update)
  call1125('appUpdateRequired', 'android above minimumAndroidBuild', [{ platform: 'android', runningBuild: 43 }, { minimumAndroidBuild: 42 }], update)
  call1125('appUpdateRequired', 'android with no minimumAndroidBuild (only iOS set)', [{ platform: 'android', runningBuild: 1 }, { minimumIosBuild: 500 }], update)
  call1125('appUpdateRequired', 'android minimum not a number', [{ platform: 'android', runningBuild: 1 }, { minimumAndroidBuild: 'soon' }], update)
  call1125('appUpdateRequired', 'android running build unreadable', [{ platform: 'android', runningBuild: 'x' }, { minimumAndroidBuild: 42 }], update)
  // 1.130.0 (P264, P265): opening a company that is not the person's home company.
  const homeUser = { id: 'U-1', email: 'jo@x.test', firstName: 'Jo', surname: 'Bloggs', organizationId: 'ORG-A', role: 'admin', adminAccess: true, isSuperAdmin: true, dayRate: 250, payBasis: 'day', employmentType: 'paye', annualLeaveDaysPerYear: 30, notificationPreferences: { tasks: false }, assignedManagerUserIds: ['M-A'] }
  const sessionUser = rule1124.organizationSessionUser
  call1123('organizationSessionUser', 'operative in another company: home pay, leave and admin level not carried', { organizationId: 'ORG-B', userId: 'U-1', user: homeUser, membership: { role: 'operative', permissions: { operativeMode: true, siteAudit: true }, accountActive: true }, membersRole: 'operative', creatorUserId: 'X', lineManagerRecord: { assignedManagerUserIds: ['M-B'], assignedManagerUserId: 'M-B' } }, sessionUser)
  call1123('organizationSessionUser', 'manager known only through the members map', { organizationId: 'ORG-B', userId: 'U-1', user: homeUser, membership: null, membersRole: 'manager', creatorUserId: 'X' }, sessionUser)
  call1123('organizationSessionUser', 'home company: the users document as stored', { organizationId: 'ORG-A', userId: 'U-1', user: homeUser }, sessionUser)
  const openDecision = rule1124.organizationOpenDecision
  const openBase = { organizationId: 'ORG-B', userId: 'U-1', user: homeUser }
  call1123('organizationOpenDecision', 'membership read now', { ...openBase, membershipRead: 'loaded', membership: { role: 'manager' } }, openDecision)
  call1123('organizationOpenDecision', 'cached membership, live read failed', { ...openBase, membershipRead: 'cached', membership: { role: 'manager' } }, openDecision)
  call1123('organizationOpenDecision', 'no membership, listed in the members map', { ...openBase, membershipRead: 'failed', membersRole: 'operative' }, openDecision)
  call1123('organizationOpenDecision', 'nothing yet, read pending', { ...openBase, membershipRead: 'pending' }, openDecision)
  call1123('organizationOpenDecision', 'nothing, read failed: refused', { ...openBase, membershipRead: 'failed' }, openDecision)
  call1123('organizationOpenDecision', 'read answered, not a member', { ...openBase, membershipRead: 'loaded' }, openDecision)
  call1123('organizationSessionUser', 'membership Super Admin flag is not the Super Admin', { organizationId: 'ORG-B', userId: 'U-1', user: homeUser, membership: { role: 'admin', isSuperAdmin: true, accountActive: true }, creatorUserId: 'X' }, sessionUser)
  call1123('organizationSessionUser', 'deactivated membership', { organizationId: 'ORG-B', userId: 'U-1', user: homeUser, membership: { role: 'manager', accountActive: false }, creatorUserId: 'X' }, sessionUser)
  // 1.131.0 leave (Android P272, P274, P275, P280, P281)
  const leaveRole = (r: Record<string, boolean>) => ({ isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: false, ...r })
  const leaveRoster = [
    { id: 'A', role: leaveRole({ isAdmin: true }) },
    { id: 'LM', role: leaveRole({ isManager: true }) },
    { id: 'OP', role: leaveRole({ isOperativeMode: true }), assignedManagerUserIds: ['LM'] },
  ]
  call1125('ownLeaveRowAction', 'approved, not a self-booker: request cancellation', [{ status: 'approved' }, { selfBooks: false }], rule1124.ownLeaveRowAction)
  call1125('ownLeaveRowAction', 'cancellation already asked (by user id only)', [{ status: 'approved', cancellationRequestedByUserId: 'OP' }, { selfBooks: false }], rule1124.ownLeaveRowAction)
  call1125('ownLeaveRowAction', 'self-booker: remove', [{ status: 'pending' }, { selfBooks: true }], rule1124.ownLeaveRowAction)
  call1125('leaveDecisionActions', 'line manager, pending request', [{ id: 'LM', role: leaveRoster[1].role }, { userId: 'OP', status: 'pending' }, leaveRoster], rule1124.leaveDecisionActions)
  call1125('leaveDecisionActions', 'admin, cancellation asked', [{ id: 'A', role: leaveRoster[0].role }, { userId: 'OP', status: 'approved', cancellationRequestedAt: '2026-12-01T09:00:00Z' }, leaveRoster], rule1124.leaveDecisionActions)
  call1125('leaveDecisionActions', 'the requester themself: nothing', [{ id: 'OP', role: leaveRoster[2].role }, { userId: 'OP', status: 'pending' }, leaveRoster], rule1124.leaveDecisionActions)
  call1123('holidayDecisionNotice', 'declined with a reason', { kind: 'declined', holidayId: 'H1', recipientUserId: 'OP', decidedByName: 'Pat Lee', startDayKey: '2026-12-08', endDayKey: '2026-12-10', timeSlot: 'AM', reason: 'Busy week' }, rule1124.holidayDecisionNotice)
  call1123('holidayDecisionNotice', 'cancellation approved', { kind: 'cancellationApproved', holidayId: 'H1', recipientUserId: 'OP', decidedByName: 'Pat Lee', startDayKey: '2026-12-08' }, rule1124.holidayDecisionNotice)
  call1123('holidayDecisionNotice', 'cancellation declined', { kind: 'cancellationDeclined', holidayId: 'H1', recipientUserId: 'OP', startDayKey: '2026-12-08' }, rule1124.holidayDecisionNotice)
  call1125('holidayCancellationRefusalWriteFields', 'keep booking', [], rule1124.holidayCancellationRefusalWriteFields)
  call1123('offlineAvailability', 'leave adjustment is online only', 'annual_leave.adjust', rule1124.offlineAvailability)
  call1123('annualLeaveAdjustmentPreview', 'below zero', { remaining: 1, days: -2 }, rule1124.annualLeaveAdjustmentPreview)
  call1123('annualLeaveAdjustedNotices', 'one row per other admin', { adjustmentId: 'ADJ-1', personId: 'OP', days: 1.5, reason: 'Long service', personName: 'Joe', actorName: 'Ann', organizationId: 'org1', actorUserId: 'A', roster: [...leaveRoster, { id: 'A2', role: leaveRole({ isAdmin: true }) }] }, rule1124.annualLeaveAdjustedNotices)
  // 1.132.0, alignment group 1.
  call1125('parseHolidayDocument', 'cancellation time kept', ['H9', { userId: 'OP', status: 'approved', startDate: '2026-12-08', endDate: '2026-12-08', cancellationRequestedAt: '2026-12-01T09:00:00Z' }, 'Europe/London'], rule1124.parseHolidayDocument)
  call1125('jobHiddenFromPerson', 'other case and user: prefix', [['user:OP-1'], ['op-1']], rule1124.jobHiddenFromPerson)
  call1125('hiddenOperativeIdsAfterToggle', 'unhide removes every spelling', [['OP-1', 'user:op-1', 'X'], ['op-1'], false], rule1124.hiddenOperativeIdsAfterToggle)
  call1125('hiddenOperativeIdsAfterToggle', 'hide adds the first id once', [['X'], [' OP-2 ', 'op2-old'], true], rule1124.hiddenOperativeIdsAfterToggle)
  call1125('addUserDefaultLineManagers', 'admin adding an operative', [{ id: 'A', role: 'admin', adminAccess: true }, { level: 'operative' }], rule1124.addUserDefaultLineManagers)
  call1125('accountTypeSyncState', 'no members map flags nobody', [{ person: { id: 'U', organizationId: 'org1', role: 'admin', adminAccess: true }, organizationId: 'org1' }], rule1124.accountTypeSyncState)
  call1125('accountTypeSyncState', 'same-email entry, out of sync', [{ person: { id: 'U', organizationId: 'org1', role: 'manager', manager: true, sameEmailUserIds: ['U2'] }, organizationId: 'org1', members: { U2: 'admin' } }], rule1124.accountTypeSyncState)
  // 1.200.0: joined their own company by an invitation, so there is no entry.
  call1125('accountTypeSyncState', 'an admin without an entry is not flagged', [{ person: { id: 'U', organizationId: 'org1', role: 'admin', adminAccess: true }, organizationId: 'org1', members: { A: 'admin' }, membership: { role: 'admin' } }], rule1124.accountTypeSyncState)
  call1125('accountTypeSyncState', 'no entry, the membership says another type', [{ person: { id: 'U', organizationId: 'org1', role: 'admin', adminAccess: true }, organizationId: 'org1', members: {}, membership: { role: 'operative' } }], rule1124.accountTypeSyncState)
  call1125('organizationIsTrial', 'status trimmed, any case', [{ subscriptionStatus: ' Trial ' }], rule1124.organizationIsTrial)
  // 1.133.0, alignment group 2.
  call1125('menuItemLabel', 'small works in the iPhone words', ['dashboard_small_works', 'Small Works'], rule1124.menuItemLabel)
  call1125('menuItemLabel', 'help', ['dashboard_help', 'Help'], rule1124.menuItemLabel)
  call1125('menuItemLabel', 'unknown id keeps the fallback', ['dashboard_unknown', 'Something'], rule1124.menuItemLabel)
  const linkedInput = { accounts: [{ id: 'U', email: 'u@y.com' }], operatives: [{ id: 'R', email: 'r@x.com', linkedUserId: 'u' }] }
  call1125('leaveCheckPersonForBooking', 'booking under a linked row', ['R', linkedInput], rule1124.leaveCheckPersonForBooking)
  call1125('leaveCheckPersonForBooking', 'booking under the account', ['U', linkedInput], rule1124.leaveCheckPersonForBooking)
  call1123('leaveReportFirstDayKey', 'leave before the start date', { employmentStartDayKey: '2025-03-01', records: [{ startDayKey: '2024-06-02' }], todayDayKey: '2026-12-20' }, rule1124.leaveReportFirstDayKey)
  call1123('leaveReportFirstDayKey', 'nothing: today', { employmentStartDayKey: null, records: [], todayDayKey: '2026-12-20' }, rule1124.leaveReportFirstDayKey)
  call1123('leaveDecisionNoteText', 'manager note', ' Crew covered ', rule1124.leaveDecisionNoteText)
  call1125('ownLeaveRowAction', 'self-booker, rejected: nothing', [{ status: 'rejected' }, { selfBooks: true }], rule1124.ownLeaveRowAction)
  call1125('ownLeaveRowAction', 'self-booker, past: nothing', [{ status: 'approved', endDayKey: '2026-12-19' }, { selfBooks: true, todayDayKey: '2026-12-20' }], rule1124.ownLeaveRowAction)
  const slotViewer = { id: 'U1', role: { isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: true } }
  const slotAdmin = { id: 'U1', role: { isSuperAdmin: false, isAdmin: true, isManager: false, isOperativeMode: false } }
  call1125('ownLeaveSlotChangeAllowed', 'own request still waiting', [{ status: 'pending', userId: 'U1' }, { selfBooks: false, viewer: slotViewer }], rule1124.ownLeaveSlotChangeAllowed)
  call1125('ownLeaveSlotChangeAllowed', 'approved, not a self-booker', [{ status: 'approved', userId: 'U1' }, { selfBooks: false, viewer: slotViewer }], rule1124.ownLeaveSlotChangeAllowed)
  call1125('ownLeaveSlotChangeAllowed', 'approved, a self-booker', [{ status: 'approved', userId: 'U1' }, { selfBooks: true, viewer: slotViewer }], rule1124.ownLeaveSlotChangeAllowed)
  call1125('ownLeaveSlotChangeAllowed', 'approved under an old invitation id', [{ status: 'approved', userId: 'INVITE-1' }, { selfBooks: true, viewer: slotViewer }], rule1124.ownLeaveSlotChangeAllowed)
  call1125('ownLeaveSlotChangeAllowed', 'approved under an old invitation id, an admin here', [{ status: 'approved', userId: 'INVITE-1' }, { selfBooks: false, viewer: slotAdmin }], rule1124.ownLeaveSlotChangeAllowed)
  call1123('ownLeaveRemoveOutcomeText', 'queued offline', 'pendingSync', rule1124.ownLeaveRemoveOutcomeText)
  call1123('ownLeaveRemoveOutcomeText', 'removed', 'removed', rule1124.ownLeaveRemoveOutcomeText)
  call1123('offlineAvailability', 'removing own leave is allowed offline', 'annual_leave.remove_own', rule1124.offlineAvailability)
  // 1.134.0, alignment group 3.
  call1125('paymentRunPeriodText', 'same month', ['2026-12-01', '2026-12-15'], rule1124.paymentRunPeriodText)
  call1125('paymentRunPeriodText', 'two months', ['2026-11-16', '2026-12-15'], rule1124.paymentRunPeriodText)
  call1125('paymentRunPeriodText', 'two years', ['2026-12-16', '2027-01-15'], rule1124.paymentRunPeriodText)
  call1123('timesheetExportEmailBatches', 'two runs: one email each, oldest first', [{ startDayKey: '2026-12-16', endDayKey: '2026-12-31' }, { startDayKey: '2026-12-01', endDayKey: '2026-12-15' }, { startDayKey: '2026-12-16', endDayKey: '2026-12-31' }], rule1124.timesheetExportEmailBatches)
  call1123('timesheetExportPayWait', 'one person loading: nobody exported', ['ready', 'loading'], rule1124.timesheetExportPayWait)
  call1123('timesheetExportPayWait', 'one failed read does not hold the others', ['ready', 'failed'], rule1124.timesheetExportPayWait)
  call1125('claimEvidencePhotoEncodeAttempts', '4032 x 3024 phone photo', [4032, 3024], rule1124.claimEvidencePhotoEncodeAttempts)
  call1125('claimEvidencePhotoStampText', 'London, winter', [Date.UTC(2026, 11, 21, 14, 5), 'Europe/London'], rule1124.claimEvidencePhotoStampText)
  call1125('claimEvidencePhotoStampText', 'New Zealand: next day', [Date.UTC(2026, 11, 21, 14, 5), 'Pacific/Auckland'], rule1124.claimEvidencePhotoStampText)
  call1125('claimEvidencePhotoStampText', 'the website, a proof photo of a task: when it was added', [Date.UTC(2026, 11, 21, 14, 5), 'Europe/London', { added: true }], rule1124.claimEvidencePhotoStampText)
  call1125('claimEvidencePhotoStampScale', '2560 px photo', [2560], rule1124.claimEvidencePhotoStampScale)
  call1123('noticePersonName', 'no name: the email', { firstName: '', surname: '', email: 'jo@x.com' }, rule1124.noticePersonName)
  // 1.135.0, Release 1: material order emails (P400, P401, P440).
  call1123('materialOrderWholesalerCheck', 'order to two wholesalers: refused', { requestType: 'order', wholesalerIds: ['w1', 'w2'] }, rule1124.materialOrderWholesalerCheck)
  call1123('materialOrderWholesalerCheck', 'order to one wholesaler', { requestType: 'order', wholesalerIds: ['w1', 'W1'] }, rule1124.materialOrderWholesalerCheck)
  call1123('materialOrderWholesalerCheck', 'quote to two wholesalers', { requestType: 'quote', wholesalerIds: ['w1', 'w2'] }, rule1124.materialOrderWholesalerCheck)
  call1123('materialOrderWholesalerCheck', 'order to one-off addresses only', { requestType: 'order', wholesalerIds: [] }, rule1124.materialOrderWholesalerCheck)
  const resendLines = [{ id: 'a', status: 'draft' }, { id: 'b', status: 'Sent for quote' }, { id: 'c', status: 'order_placed' }, { id: 'd', status: 'weird' }]
  call1125('partitionMaterialsForResend', 'quote with a quoted line: review', [resendLines, 'quote'], rule1124.partitionMaterialsForResend)
  call1125('partitionMaterialsForResend', 'quote with only ordered lines: no review', [[resendLines[0], resendLines[2]], 'quote'], rule1124.partitionMaterialsForResend)
  call1125('partitionMaterialsForResend', 'order with an ordered line: review', [[resendLines[0], resendLines[2]], 'order'], rule1124.partitionMaterialsForResend)
  call1125('partitionMaterialsForResend', 'all draft: no review', [[resendLines[0], resendLines[3]], 'order'], rule1124.partitionMaterialsForResend)
  call1125('resendHeadline', 'quoted and ordered', [1, 2], rule1124.resendHeadline)
  call1125('resendHeadline', 'ordered only', [0, 2], rule1124.resendHeadline)
  call1125('resendHeadline', 'quoted only', [1, 0], rule1124.resendHeadline)
  call1125('resendSubheadline', 'quote', ['quote'], rule1124.resendSubheadline)
  call1125('resendSubheadline', 'order', ['order'], rule1124.resendSubheadline)
  call1125('materialDeliveryInstant', 'London spring forward, 09:00', ['2026-03-29', 540, 'Europe/London'], rule1124.materialDeliveryInstant)
  call1125('materialDeliveryInstant', 'London spring forward, 16:00', ['2026-03-29', 960, 'Europe/London'], rule1124.materialDeliveryInstant)
  call1125('materialDeliveryInstant', 'London fall back, 09:00', ['2026-10-25', 540, 'Europe/London'], rule1124.materialDeliveryInstant)
  call1125('materialDeliveryInstant', 'London fall back, 16:00', ['2026-10-25', 960, 'Europe/London'], rule1124.materialDeliveryInstant)
  call1125('materialDeliveryInstant', 'London ordinary day, 08:00', ['2026-01-15', 480, 'Europe/London'], rule1124.materialDeliveryInstant)
  call1123('noticePersonName', 'nothing at all', {}, rule1124.noticePersonName)
  // 1.136.0 (P232): a timesheet's labour lines, its change state for one pay run, and its signed snapshot.
  const p232State = { current: POLICY_1200, prior: null, effectiveFrom: null, scheduled: null }
  const p232 = {
    person: { id: 'U-1', email: 'sam@x.com', employmentType: 'self_employed', payBasis: 'day', dayRate: 255 },
    aliasUserIds: ['U-1'],
    bookings: [
      { id: 'B-1', operativeId: 'u-1', projectId: 'job-1', date: '2026-11-02T00:00:00.000Z', timeSlot: 'FULL DAY', status: 'Confirmed', createdAt: '2026-10-30T09:00:00.000Z' },
      { id: 'B-2', operativeId: 'R-1', projectId: 'job-1', date: Date.UTC(2026, 10, 3), timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '19:00', otMultiplierOverride: 2, status: 'Confirmed' },
      { id: 'B-3', operativeId: 'U-2', projectId: 'job-1', date: '2026-11-02T00:00:00.000Z', timeSlot: 'FULL DAY', status: 'Confirmed' },
    ],
    managerSiteBookings: [{ id: 'M-1', userId: 'U-1', date: '2026-11-04T00:00:00.000Z', timeSlot: 'FULL_DAY', locationType: 'working_from_home' }],
    operatives: [{ id: 'R-1', email: 'Sam@x.com', isActive: true }],
    jobs: [{ id: 'job-1', jobNumber: 'J-1', siteName: 'Station Rd' }],
    payRateHistory: [{ id: 'h-1', userId: 'U-1', dayRate: 270, payBasis: 'day', effectiveAt: '2026-11-03T00:00:00.000Z', createdAt: '2026-11-01T00:00:00.000Z' }],
    policyState: p232State,
    period: { startDayKey: '2026-11-01', endDayKey: '2026-11-15' },
    timeZone: 'Europe/London',
  }
  call1123('timesheetPayrollLines', 'labour, a row id, own rate, rate change, working from home', p232, rule1124.timesheetPayrollLines)
  const p232Lines = rule1124.timesheetPayrollLines(p232 as never).lines
  const p232Signed = {
    operativeSignedAt: '2026-11-16T09:00:00.000Z',
    operativeSignedByName: 'Sam Lee',
    managerSignedAt: '2026-11-16T10:00:00.000Z',
    managerSignedByName: 'Pat Lee',
    managerSignedByUserId: 'M-9',
    payrollLineReviews: { 'op-B-2-ot': { decision: 'declined' } },
    extraEntryReviews: {},
    priceWorkEntries: [],
    expenseEntries: [{ id: 'E-1', title: 'Parking', details: '', jobNumber: 'J-1', date: '2026-11-03T00:00:00.000Z', amount: 12, managerDecision: 'approved' }],
  }
  const p232Snapshot = { lines: p232Lines, approver: { userId: 'M-9', name: 'Pat Lee' }, person: { id: 'U-1', name: 'Sam Lee' }, approvedAtMs: Date.UTC(2026, 10, 16, 10), selfSigned: false, policyState: p232State, timeZone: 'Europe/London' }
  call1123('timesheetSignedSnapshot', 'first sign-off, overtime declined, an expense', { ...p232Snapshot, sheet: p232Signed }, rule1124.timesheetSignedSnapshot)
  call1123('timesheetSignedSnapshot', 'not counter-signed: null', { ...p232Snapshot, sheet: { ...p232Signed, managerSignedAt: null, managerSignedByName: '', managerSignedByUserId: '' } }, rule1124.timesheetSignedSnapshot)
  const p232Copy = rule1124.timesheetSignedSnapshot({ ...p232Snapshot, sheet: p232Signed } as never)?.signedCopy
  const p232Record = rule1124.signedTimesheetBookingRecord(
    rule1124.timesheetSignedLiveLines(p232Lines),
    rule1124.timesheetBookingDocuments(p232.bookings as never, p232.managerSiteBookings as never, 'Europe/London')
  )
  const p232Sheet = { ...p232Signed, payrollLineReviews: {}, operativeSignedBookings: p232Record, operativeSignedBookingsSignedAt: p232Signed.operativeSignedAt, operativeSignedBookingsAt: p232Signed.operativeSignedAt, weeklyReportOverride: p232Copy }
  call1123('signedTimesheetChangeForPeriod', 'signed, nothing changed', { ...p232, sheet: p232Sheet, liveLoaded: true, selfSigned: false }, rule1124.signedTimesheetChangeForPeriod)
  call1123('signedTimesheetChangeForPeriod', 'a booking moved: back with the person', { ...p232, bookings: p232.bookings.map((row) => (row.id === 'B-1' ? { ...row, date: '2026-11-06T00:00:00.000Z' } : row)), sheet: p232Sheet, liveLoaded: true, selfSigned: false }, rule1124.signedTimesheetChangeForPeriod)
  call1123('signedTimesheetChangeForPeriod', 'bookings not loaded: late extras and the marker only', { ...p232, sheet: p232Sheet, liveLoaded: false, selfSigned: false }, rule1124.signedTimesheetChangeForPeriod)
  // 1.166.0 (P602): both signatures in one second, the line manager's the earlier one: signed again since, so not counter-signed.
  const at166 = (seconds: number, nanoseconds: number) => ({ seconds, nanoseconds })
  const second166 = Date.UTC(2026, 10, 16, 9) / 1000
  const marker166 = { forSignedAtMs: second166 * 1000 + 900, forManagerSignedAtMs: 0, waitingFor: 'person', dayKeys: ['2026-11-03'], source: 'payRate', sourceId: 'h-1' }
  const sheet166 = { ...p232Sheet, operativeSignedAt: at166(second166, 900_000_000), managerSignedAt: at166(second166, 100_000_000), payChangeMarker: marker166 }
  call1123('signedTimesheetChangeForPeriod', 'signed again 0.8 seconds after the counter-signature, and a pay rate changed', { ...p232, sheet: sheet166, liveLoaded: false, selfSigned: false }, rule1124.signedTimesheetChangeForPeriod)
  call1125('timesheetTimestampMs', 'the part of the second counts', [at166(second166, 900_999_999)], rule1124.timesheetTimestampMs)
  call1125('timesheetTimestampMs', 'the other spelling', [{ _seconds: second166, _nanoseconds: 100_000_000 }], rule1124.timesheetTimestampMs)
  call1125('timesheetTimestampMs', 'whole seconds only', [{ seconds: second166 }], rule1124.timesheetTimestampMs)
  // P84: a stored sheet's pay run, every sheet's booking changes in one call, and the "could not be checked" row.
  const p84Weekly = { paymentRunMode: 'recurring_timeframe', recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday', recurringPaymentDay: 'friday' }
  call1123('payrunSnapshotSheetRun', 'no stored end: the live run that starts on its start', { sheet: { startDayKey: '2026-11-02', endDayKey: '' }, invoicing: p84Weekly, todayKey: '2026-11-04', timeZone: 'Europe/London' }, rule1124.payrunSnapshotSheetRun)
  call1123('payrunSnapshotSheetRun', 'no stored end, a past run: that one day', { sheet: { startDayKey: '2026-11-02', endDayKey: '' }, invoicing: p84Weekly, todayKey: '2026-12-10', timeZone: 'Europe/London' }, rule1124.payrunSnapshotSheetRun)
  call1123('payrunSnapshotSheetRun', 'end before start: null', { sheet: { startDayKey: '2026-11-02', endDayKey: '2026-10-01' }, invoicing: p84Weekly, todayKey: '2026-11-04', timeZone: 'Europe/London' }, rule1124.payrunSnapshotSheetRun)
  const p84Sheet = (documentId: string, extra: Record<string, unknown> = {}) => ({
    ...rule1124.parsePayrunSnapshotSheet(documentId, { userId: 'U-1', weekStartKey: '2026-11-01', weekEndKey: '2026-11-15', ...p232Sheet }, 'Europe/London')!,
    sheet: p232Sheet,
    ...extra,
  })
  const p84 = {
    sheets: [p84Sheet('timesheet_U-1_1761955200')],
    roster: [p232.person, { id: 'M-9', email: 'pat@x.com', employmentType: 'paye' }],
    bookings: p232.bookings,
    managerSiteBookings: p232.managerSiteBookings,
    operatives: p232.operatives,
    jobs: p232.jobs,
    payRateHistory: p232.payRateHistory,
    policyState: p232State,
    invoicing: p84Weekly,
    todayKey: '2026-12-10',
    nowMs: Date.UTC(2026, 11, 10, 9),
    timeZone: 'Europe/London',
    bookingsLoadedFrom: 'all',
  }
  const p84Moved = p232.bookings.map((row) => (row.id === 'B-1' ? { ...row, date: '2026-11-06T00:00:00.000Z' } : row))
  call1123('payrunSnapshotBookingChanges', 'a signed sheet, nothing changed', p84, rule1124.payrunSnapshotBookingChanges)
  call1123('payrunSnapshotBookingChanges', 'a booking moved after signing: with the person', { ...p84, bookings: p84Moved }, rule1124.payrunSnapshotBookingChanges)
  const p84Leftover = { ...p232Sheet, invoiceGeneratedAt: '2026-11-17T10:00:00.000Z', exportedAt: '2026-11-17T10:00:20.000Z' }
  call1123('payrunSnapshotBookingChanges', 'the stored document, exportedAt left by Generate invoice, a booking moved: with the person, not exported', { ...p84, bookings: p84Moved, sheets: [{ ...rule1124.parsePayrunSnapshotSheet('timesheet_U-1_1761955200', { userId: 'U-1', weekStartKey: '2026-11-01', weekEndKey: '2026-11-15', ...p84Leftover }, 'Europe/London')!, sheet: p84Leftover }] }, rule1124.payrunSnapshotBookingChanges)
  call1123('payrunSnapshotBookingChanges', 'bookings not loaded far enough back: not read as changed', { ...p84, bookings: p84Moved, bookingsLoadedFrom: '2026-11-10' }, rule1124.payrunSnapshotBookingChanges)
  call1123('payrunSnapshotBookingChanges', 'a sheet with no readable pay run: its person is marked', { ...p84, sheets: [p84Sheet('timesheet_U-1_1761955200', { endDayKey: '2026-10-01' })] }, rule1124.payrunSnapshotBookingChanges)
  call1123('payrunSnapshotRowHasUnreadSheet', 'the same person under a former id', { personId: 'U-9', roster: [{ id: 'U-9', email: 'sam@x.com', formerUserIds: ['U-1'] }], unreadPersonIds: ['u-1'] }, rule1124.payrunSnapshotRowHasUnreadSheet)
  call1123('payrunSnapshotRowHasUnreadSheet', 'someone else', { personId: 'M-9', roster: [{ id: 'M-9', email: 'pat@x.com' }], unreadPersonIds: ['u-1'] }, rule1124.payrunSnapshotRowHasUnreadSheet)
  call1125('payrunSnapshotSheetWithChange', 'a draft revision keeps its draft mark', [{ userId: 'U-1', startDayKey: '2026-11-01', endDayKey: '2026-11-15', status: {}, documentId: 'timesheet_U-1_1761955200_rev1', signedOff: false, revisionDraft: true }], rule1124.payrunSnapshotSheetWithChange)
  call1125('reportChangeFields', 'only what the reports read', [{ changed: true, exported: false, reopened: true, waitingFor: 'lineManager', bookingsChanged: false, snapshotGapOnly: false, changedBookingIds: ['B-1'], message: 'not carried' }], rule1124.reportChangeFields)
  // P91: claim, overtime, export and report actions need a connection.
  for (const id of ['overtime.send', 'overtime.withdraw', 'overtime.decide', 'overtime.report', 'paye_claims.save', 'paye_claims.review', 'paye_claims.report', 'timesheets.save', 'timesheets.export', 'timesheets.revision', 'weekly_report.generate']) {
    call1125('offlineAvailability', id, [id], rule1124.offlineAvailability)
  }
  // P92, P94, P276, P277: the claim and overtime pages' words.
  call1123('claimEvidenceHeadingText', 'an expense', { kind: 'expense' }, rule1124.claimEvidenceHeadingText)
  call1123('claimEvidenceHeadingText', 'price work', { kind: 'priceWork' }, rule1124.claimEvidenceHeadingText)
  call1123('payeClaimReportNotice', 'downloaded, everything drawn', { pdfMade: true, notDrawn: 0, delivery: 'downloaded' }, rule1124.payeClaimReportNotice)
  call1123('payeClaimReportNotice', 'a phone, 2 not drawn', { pdfMade: true, notDrawn: 2, delivery: 'shared' }, rule1124.payeClaimReportNotice)
  call1123('payeClaimReportNotice', 'the PDF could not be made', { pdfMade: false, notDrawn: 0, delivery: 'shared' }, rule1124.payeClaimReportNotice)
  call1125('payeClaimEvidencePagesText', 'one page', [1], rule1124.payeClaimEvidencePagesText)
  call1125('payeClaimEvidencePagesText', 'three pages', [3], rule1124.payeClaimEvidencePagesText)
  call1125('siteAuditReportPageLabel', 'a claim report page', [2, 3], rule1124.siteAuditReportPageLabel)
  call1125('overtimeReportsNewestFirst', 'newest first, a report still saving last', [[{ id: 'a', generatedAtMs: 100 }, { id: 'b', generatedAtMs: null }, { id: 'c', generatedAtMs: 300 }, { id: 'd', generatedAtMs: 100 }]], rule1124.overtimeReportsNewestFirst)
  call1123('payeRangeText', 'a payrun', { start: '2026-10-26', end: '2026-11-25' }, rule1124.payeRangeText)
  call1125('payePayrunPaidText', 'a payday', ['2026-11-25'], rule1124.payePayrunPaidText)
  call1123('overtimeRequestTitle', 'a waiting request', { start: '2026-10-26', end: '2026-11-25' }, rule1124.overtimeRequestTitle)
  call1123('savedReportTimeText', 'the organisation zone', { generatedAtMs: Date.UTC(2026, 5, 24, 23, 5), timeZone: 'Europe/London' }, rule1124.savedReportTimeText)
  call1123('savedReportTimeText', 'the same moment in New York', { generatedAtMs: Date.UTC(2026, 5, 24, 23, 5), timeZone: 'America/New_York' }, rule1124.savedReportTimeText)
  call1123('savedReportTimeText', 'the day only', { generatedAtMs: Date.UTC(2026, 5, 24, 23, 5), timeZone: 'Europe/London', dayOnly: true }, rule1124.savedReportTimeText)
  call1123('savedReportTimeText', 'still saving', { generatedAtMs: null, timeZone: 'Europe/London' }, rule1124.savedReportTimeText)
  // 1.137.0, the Android six (P380, P381, P370, P330, P410, P411).
  call1123('warningSeverityCounts', 'one row per key (resolution key, else id), compared exactly; unknown severities skipped', [
    { severity: 'high', resolutionKey: 'b1|b2' }, { severity: 'high', resolutionKey: 'b1|b2' }, { severity: 'high', resolutionKey: 'B1|B2' },
    { severity: 'medium', id: 'w1' }, { severity: 'medium', id: 'w1' }, { severity: 'low' }, { severity: 'other' },
  ], rule1124.warningSeverityCounts)
  call1123('unverifiedOperativeRows', 'carries severity low', {
    referenceIso: '2026-09-18T11:00:00.000Z',
    operatives: [{ id: 'OP', email: 'p@x.com', name: 'Pat' }],
    people: [{ email: 'p@x.com', passwordSet: false, createdAtIso: '2026-09-16T11:00:00.000Z', isOperativeMode: true }],
  }, rule1124.unverifiedOperativeRows)
  const role137 = (over: Record<string, boolean>) => ({ isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: false, ...over })
  call1123('mainMenuRowDetails', 'an admin: counts and words', {
    clients: [{}, {}],
    jobs: [
      { id: 'P1', collection: 'projects', startDayKey: '2026-12-01', endDayKey: '2027-01-31' },
      { id: 'P2', collection: 'projects', startDayKey: '2027-02-01', endDayKey: '2027-03-01' },
      { id: 'S1', collection: 'smallWorks', startDayKey: '2026-12-20', endDayKey: '2026-12-22' },
    ],
    people: {
      operatives: [{ id: 'O1', email: 'o1@x.com', isActive: true }, { id: 'O2', email: 'o2@x.com', isActive: false }, { id: 'O3', email: 'placeholder@x.com' }, { id: 'O4', firstName: 'Initial', lastName: 'Operative', email: 'io@x.com' }],
      managers: [{ id: 'M1', email: 'm1@x.com', isActive: false }, { id: 'M2', email: 'm2@x.com' }, { id: 'M3', name: 'Placeholder', email: 'm3@x.com' }, { id: 'M4', name: 'Initial Operative', email: 'm4@x.com' }],
    },
    qualifications: [{ id: 'O1', isActive: true, name: 'Oli', expiries: [{ qualificationId: 'q1', name: 'CSCS', expiryIso: '2026-12-30T00:00:00.000Z' }] }],
    viewer: { role: role137({ isAdmin: true }), ids: ['A1'], email: 'a@x.com' },
    referenceIso: '2026-12-21T09:00:00.000Z',
    timeZone: 'Europe/London',
  }, rule1124.mainMenuRowDetails)
  call1123('mainMenuRowDetails', 'no viewer, nothing loaded', { referenceIso: '2026-12-21T09:00:00.000Z', timeZone: 'Europe/London' }, rule1124.mainMenuRowDetails)
  const am137 = { id: 'MB1', collection: 'managerSiteBookings', personId: 'u1', dayKey: '2026-12-21', timeSlot: 'AM', locationType: 'project', locationId: 'job-1' }
  const pm137 = { requestId: 'r', personId: 'U1', dayKey: '2026-12-21', timeSlot: 'PM', locationType: 'office' }
  call1123('secondBookingPrompt', 'AM at a job, adding PM: asks', { existing: [am137], request: pm137, places: [{ id: 'JOB-1', jobNumber: 'C123', siteName: 'Station Rd' }] }, rule1124.secondBookingPrompt)
  call1123('secondBookingPrompt', 'custom hours, no break, custom place, unknown job', {
    existing: [
      { id: 'MB2', collection: 'managerSiteBookings', personId: 'U1', dayKey: '2026-12-21', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '09:00', isBreakRemoved: true, locationType: 'custom', customLocationName: 'Depot' },
      { id: 'MB3', collection: 'managerSiteBookings', personId: 'U1', dayKey: '2026-12-21', timeSlot: 'CUSTOM_HOURS', workStartTime: '17:00', workEndTime: '18:00', locationType: 'project', locationId: 'gone' },
    ],
    request: { ...pm137, timeSlot: 'CUSTOM_HOURS', workStartTime: '10:00', workEndTime: '12:00', locationType: 'working_from_home' },
  }, rule1124.secondBookingPrompt)
  call1123('secondBookingPrompt', 'an overlap: the orange row instead', { existing: [{ ...am137, timeSlot: 'FULL_DAY' }], request: pm137 }, rule1124.secondBookingPrompt)
  call1123('secondBookingPrompt', 'only a labour booking that day: no question', { existing: [{ ...am137, collection: 'bookings' }], request: pm137 }, rule1124.secondBookingPrompt)
  call1123('secondBookingPrompt', 'an overlapping labour booking never stops the question', { existing: [am137, { ...am137, id: 'L1', collection: 'bookings', timeSlot: 'FULL_DAY' }], request: pm137 }, rule1124.secondBookingPrompt)
  call1123('secondBookingTimeLabel', 'stored clock text as it is', { workStartTime: '7:30 AM', workEndTime: '4:00 PM' }, rule1124.secondBookingTimeLabel)
  call1123('secondBookingTimeLabel', 'an unknown slot word', { timeSlot: 'EVENING' }, rule1124.secondBookingTimeLabel)
  const op137 = { role: role137({ isOperativeMode: true }), ids: ['U1'], email: 'Pat@X.com ' }
  call1123('worksListUnmatchedOperative', 'email matches a row in another case', { viewer: op137, operatives: [{ id: 'O1', email: 'pat@x.com' }], jobCount: 3 }, rule1124.worksListUnmatchedOperative)
  call1123('worksListUnmatchedOperative', 'no row, jobs exist', { viewer: op137, operatives: [{ id: 'O2', email: 'other@x.com' }], jobCount: 3 }, rule1124.worksListUnmatchedOperative)
  call1123('worksListUnmatchedOperative', 'no jobs of the kind', { viewer: op137, operatives: [], jobCount: 0 }, rule1124.worksListUnmatchedOperative)
  call1123('worksListUnmatchedOperative', 'a manager', { viewer: { role: role137({ isManager: true }), ids: ['M1'], email: 'm@x.com' }, operatives: [], jobCount: 3 }, rule1124.worksListUnmatchedOperative)
  call1123('worksListUnmatchedOperative', 'a row on one of their ids (converted ghost)', { viewer: { ...op137, email: '' }, operatives: [{ id: 'u1', email: '' }], jobCount: 1 }, rule1124.worksListUnmatchedOperative)
  call1123('holidayBookedForYouNotice', 'one day, full day', { holidayId: 'h-1', recipientUserId: 'U1', bookedByName: 'Pat Lee', startDayKey: '2026-12-08', endDayKey: '2026-12-08', timeSlot: 'FULL DAY' }, rule1124.holidayBookedForYouNotice)
  call1123('holidayBookedForYouNotice', '1.198.0 the leave is changed to a half day: a row of its own', { holidayId: 'h-1', recipientUserId: 'U1', bookedByName: 'Pat Lee', startDayKey: '2026-12-08', endDayKey: '2026-12-08', timeSlot: 'AM', changedAtMs: 1797000000000 }, rule1124.holidayBookedForYouNotice)
  call1123('holidayBookedForYouNotice', 'a ghost: nobody', { holidayId: 'h-1', recipientUserId: 'U1', startDayKey: '2026-12-08', person: { ghost: true } }, rule1124.holidayBookedForYouNotice)
  call1123('holidayCancelledByManagerNotice', 'a range, AM, no name', { holidayId: 'H-2', recipientUserId: 'U1', managerName: '', startDayKey: '2026-12-08', endDayKey: '2026-12-10', timeSlot: 'AM' }, rule1124.holidayCancelledByManagerNotice)
  const rows137 = [{ id: 'P', email: 'jo@x.com', name: 'Initial Operative' }, { id: 'O1', email: ' Jo@X.com' }, { id: 'O2', email: 'jo@x.com' }, { id: 'GHOST-ID', email: '' }]
  call1123('leaveOperativeRowIdForAccount', 'by email, first row', { account: { id: 'U', email: 'jo@x.com' }, operatives: rows137 }, rule1124.leaveOperativeRowIdForAccount)
  call1123('leaveOperativeRowIdForAccount', 'no email: the row on its id', { account: { id: 'ghost-id', email: '' }, operatives: rows137 }, rule1124.leaveOperativeRowIdForAccount)
  call1123('offlineAvailability', 'removing someone else\'s leave is online only', 'annual_leave.remove_for_other', rule1124.offlineAvailability)
  // Rulebook 1.138.0 §13: a deleted booking.
  const role138 = (over: Record<string, boolean>) => ({ isAdmin: false, isSuperAdmin: false, isManager: false, isOperativeMode: false, ...over })
  const roster138 = [
    { id: 'UID-PAT', email: 'pat@site.test', firstName: 'Pat', surname: 'Lee', isActive: true, passwordSet: true, role: role138({ isAdmin: true }) },
    { id: 'UID-MO', email: 'mo@site.test', firstName: 'Mo', surname: 'Khan', isActive: true, passwordSet: true, role: role138({ isManager: true }) },
    { id: 'UID-ADA', email: 'ada@site.test', firstName: 'Ada', surname: 'Boss', isActive: true, passwordSet: true, role: role138({ isAdmin: true }) },
  ]
  const cancelled138 = {
    booking: { id: 'b-1', collection: 'bookings', personId: 'OP-SAM', dayKey: '2026-12-22', status: 'Confirmed', bookedBy: 'Ada Boss' },
    job: { id: 'job-1', jobNumber: 'C123', siteName: 'Station Rd', collection: 'projects', managerIds: ['UID-MO'] },
    actor: { id: 'UID-PAT', email: 'pat@site.test', firstName: 'Pat', surname: 'Lee' },
    roster: roster138,
    operatives: [{ id: 'OP-SAM', email: '', firstName: 'Sam', lastName: 'Smith' }],
    managers: [],
    todayDayKey: '2026-12-21',
  }
  call1123('bookingCancelledNotices', 'booker by name and the job manager', cancelled138, rule1124.bookingCancelledNotices)
  call1123('bookingCancelledNotices', 'own booking; the booker also manages the job: one row', { ...cancelled138, booking: { ...cancelled138.booking, personId: 'uid-pat', bookedByUserId: 'UID-MO' } }, rule1124.bookingCancelledNotices)
  call1123('bookingCancelledNotices', 'working from home: the booker only', { ...cancelled138, job: null, booking: { id: 'M-1', collection: 'managerSiteBookings', personId: 'UID-MO', dayKey: '2026-12-22', locationType: 'working_from_home', bookedByUserId: 'UID-ADA' } }, rule1124.bookingCancelledNotices)
  call1123('bookingCancelledNotices', 'a past day: nobody', { ...cancelled138, todayDayKey: '2026-12-23' }, rule1124.bookingCancelledNotices)
  call1123('bookingCancelledNotices', 'an overtime Return already told the booker', { ...cancelled138, alreadyNotifiedUserIds: ['UID-ADA'] }, rule1124.bookingCancelledNotices)
  call1123('bookingCancelledNotices', 'a leftover document on the booker\'s email: the stored account wins', { ...cancelled138, roster: [{ ...roster138[2], id: 'UID-ADA-OLD' }, ...roster138], booking: { ...cancelled138.booking, bookedByUserId: 'UID-ADA' } }, rule1124.bookingCancelledNotices)
  call1123('bookingCancelledNotices', 'an inactive person with the booker\'s name: only the job manager', { ...cancelled138, roster: [...roster138, { ...roster138[2], id: 'UID-ADA-2', email: 'ada2@site.test', isActive: false }] }, rule1124.bookingCancelledNotices)
  call1123('managerSiteBookingCreateDocument', '1.138.0: who booked it', { id: 'M-2', organizationId: 'ORG', userId: 'U-1', dateMs: 1766361600000, createdAtMs: 1766300000000, timeSlot: 'AM', locationType: 'office', bookedByUserId: 'UID-PAT' }, rule1124.managerSiteBookingCreateDocument)
  call1123('bookingCreateDocument', '1.138.0: who booked it', { id: 'B-2', operativeId: 'U-1', projectId: 'job-1', dateMs: 1766361600000, timeSlot: 'AM', status: 'Confirmed', bookedBy: 'Pat Lee', bookedByUserId: 'UID-PAT', jobCollection: 'projects', createdAtMs: 1766300000000 }, bookingCreateDocument)
  // 1.141.0, Android launch P35, P111 b, P36, P301: the Getting started team count, the company logo, Clients and Job
  // types, and the keys a device keeps the Home quick actions under.
  const team141 = [{ id: 'UID-PAT-2', email: 'pat@site.test', formerUserIds: ['UID-PAT'] }, { id: 'UID-SAM', email: 'sam@site.test' }]
  call1123('onboardingTeamCount', 'the creator under a former id is not their own team', { roster: team141, creatorUserId: 'uid-pat' }, rule1124.onboardingTeamCount)
  call1123('onboardingTeamCount', 'the creator kept under another id by the roster fold', { roster: [{ id: 'UID-PAT-2' }], creatorUserId: 'UID-PAT', userIdAliases: { 'UID-PAT': 'UID-PAT-2' } }, rule1124.onboardingTeamCount)
  call1123('onboardingTeamCount', 'the roster has not loaded', { roster: null, creatorUserId: 'UID-PAT' }, rule1124.onboardingTeamCount)
  call1123('companyLogoStoragePath', 'a new object per upload', { organizationId: 'ORG', uid: 'UID-PAT', fileName: 'Our Logo.PNG', nowMs: 1766361600000 }, rule1124.companyLogoStoragePath)
  call1123('companyLogoWriteFields', 'a new logo', 'https://files.test/logo.png', rule1124.companyLogoWriteFields)
  call1123('companyLogoWriteFields', 'the logo removed', '', rule1124.companyLogoWriteFields)
  for (const [name, user] of [
    ['an admin', { adminAccess: true }],
    ['a manager', { manager: true, role: 'manager' }],
    ['someone with no user type', { firstName: 'Lee' }],
    ['an operative', { role: 'operative', operativeMode: true }],
    ['not known yet', null],
  ] as const) {
    call1123('canOpenClients', name, user, rule1124.canOpenClients)
    call1123('canOpenJobTypes', name, user, rule1124.canOpenJobTypes)
  }
  call1123('homeQuickActionOrderStorageKey', 'one account', 'UID-PAT', rule1124.homeQuickActionOrderStorageKey)
  call1123('homeQuickActionHintStorageKey', 'one account', 'UID-PAT', rule1124.homeQuickActionHintStorageKey)
  // 1.140.0, Android launch P233: a reviewer's new amount (⚙) on a price work, expense or late-extra line.
  const amount140 = (name: string, priorDecision: string, revisedAmount: number) =>
    call1123('timesheetEntryAmountEdit', name, { priorDecision, originalAmount: 40, revisedAmount }, rule1124.timesheetEntryAmountEdit)
  amount140('approved, another amount: edited', 'approved', 25)
  amount140('not decided yet, rounded to pennies', 'pending', 55.555)
  amount140('edited before, back to the original amount: approved', 'edited', 40)
  amount140('the same pennies are the same amount', 'approved', 40.004)
  amount140('nothing to pay', 'approved', 0)
  amount140('declined, back to the original amount: approved', 'declined', 40)
  // 1.145.0: a declined entry given another amount pays that amount.
  amount140('declined, another amount: edited to it (pays the amount typed)', 'declined', 25)
  amount140('declined, a higher amount: edited to it', 'declined', 55.5)
  amount140('declined, one penny more: still the amount typed', 'declined', 40.01)
  amount140('approved, one penny more: edited (26 Dec)', 'approved', 40.01)
  const signed140 = { operativeSignedAtMs: Date.UTC(2026, 10, 30, 17), operativeSignedByName: 'Sam Lee', managerNote: '', payrollLineReviews: {}, extraEntryReviews: {} }
  const priceWork140 = { id: 'PW-1', title: 'Boxing in', details: '', jobNumber: 'C646', agreedManagerName: 'Pat Lee', startMs: Date.UTC(2026, 10, 18), endMs: Date.UTC(2026, 10, 19), amount: 300, managerDecision: 'approved', managerRevisedAmount: null, reviewFingerprint: 'fp-pw-1' }
  const expense140 = { id: 'EXP-1', title: 'Parking', details: '', jobNumber: '', dateMs: Date.UTC(2026, 10, 17), amount: 40, receiptName: '', managerDecision: 'approved', managerRevisedAmount: null, reviewFingerprint: 'fp-exp-1' }
  const late140 = { id: 'LATE-1', kind: 'expense', title: 'Fuel', details: '', jobNumber: '', dateMs: Date.UTC(2026, 10, 21), amount: 40, managerDecision: 'pending', managerRevisedAmount: null, lateState: 'pending', reviewFingerprint: 'fp-late-1' }
  const review140 = (amount: number, decision: string, fingerprint: string) => ({ decision, revisedAmount: null, reviewedAmount: amount, reviewedByUserId: 'UID-LM', reviewedAtMs: Date.UTC(2026, 10, 30, 18), reviewedFingerprint: fingerprint, lateExtra: false })
  const sheet140 = { ...signed140, priceWorkEntries: [priceWork140], expenseEntries: [expense140] }
  const counterSigned140 = {
    ...sheet140,
    managerSignedAtMs: Date.UTC(2026, 10, 30, 18),
    managerSignedByUserId: 'UID-LM',
    extraEntryReviews: { 'PW-1': review140(300, 'approved', 'fp-pw-1'), 'EXP-1': review140(40, 'approved', 'fp-exp-1') },
    lateExtras: [late140],
    weeklyReportOverride: { approvedAtMs: Date.UTC(2026, 10, 30, 18), lines: [], priceWork: [{ id: 'PW-1', title: 'Boxing in', dateMs: Date.UTC(2026, 10, 18), amount: 300, decision: 'approved' }], expenses: [{ id: 'EXP-1', title: 'Parking', dateMs: Date.UTC(2026, 10, 17), amount: 40, decision: 'approved' }] },
  }
  const declined140 = { ...sheet140, expenseEntries: [{ ...expense140, managerDecision: 'declined' }], extraEntryReviews: { 'PW-1': review140(300, 'approved', 'fp-pw-1'), 'EXP-1': review140(40, 'declined', 'fp-exp-1') } }
  const edited140 = { ...sheet140, priceWorkEntries: [{ ...priceWork140, managerDecision: 'edited', managerRevisedAmount: 250 }], extraEntryReviews: { 'PW-1': { ...review140(300, 'edited', 'fp-pw-1'), revisedAmount: 250 }, 'EXP-1': review140(40, 'approved', 'fp-exp-1') } }
  const reviewer140 = { writerUserId: 'UID-LM', writerIsReviewer: true, reviewedAtMs: Date.UTC(2026, 11, 1, 10) }
  const edit140 = (name: string, input: Record<string, unknown>) => call1123('timesheetReviewAmountEdit', name, { ...reviewer140, ...input }, rule1124.timesheetReviewAmountEdit)
  edit140('price work before the line manager signs', { sheet: sheet140, list: 'priceWorkEntries', entryId: 'PW-1', newAmount: 250 })
  edit140('an expense after both signed: sign off again', { sheet: counterSigned140, list: 'expenseEntries', entryId: 'EXP-1', newAmount: 25 })
  edit140('back to the original amount', { sheet: edited140, list: 'priceWorkEntries', entryId: 'PW-1', newAmount: 300 })
  edit140('a late extra', { sheet: counterSigned140, list: 'lateExtras', entryId: 'LATE-1', newAmount: 35.5 })
  edit140('declined before, another amount: pays it', { sheet: declined140, list: 'expenseEntries', entryId: 'EXP-1', newAmount: 25 })
  edit140('declined before, back to the original amount: approved', { sheet: declined140, list: 'expenseEntries', entryId: 'EXP-1', newAmount: 40 })
  const declinedLate140 = { ...counterSigned140, lateExtras: [{ ...late140, managerDecision: 'declined', lateState: 'declined' }], extraEntryReviews: { ...counterSigned140.extraEntryReviews, 'LATE-1': { ...review140(40, 'declined', 'fp-late-1'), lateExtra: true } } }
  edit140('a late extra declined before, another amount: pays it', { sheet: declinedLate140, list: 'lateExtras', entryId: 'LATE-1', newAmount: 25 })
  edit140('someone who is not the line manager: refused', { sheet: sheet140, list: 'priceWorkEntries', entryId: 'PW-1', newAmount: 250, writerUserId: 'UID-OTHER', writerIsReviewer: false })
  edit140('an exported sheet: refused', { sheet: { ...counterSigned140, exportedAtMs: Date.UTC(2026, 11, 1, 8) }, list: 'expenseEntries', entryId: 'EXP-1', newAmount: 25 })
  edit140('an entry that has gone: refused', { sheet: sheet140, list: 'expenseEntries', entryId: 'EXP-9', newAmount: 25 })
  edit140('a late extra that cannot be reviewed: refused', { sheet: { ...counterSigned140, lateExtras: [{ ...late140, lateState: 'ignored' }] }, list: 'lateExtras', entryId: 'LATE-1', newAmount: 25 })
  const { lateState: _lateState140, reviewFingerprint: _lateFingerprint140, ...rawLate140 } = late140
  edit140('a late extra given as stored, not as read: refused', { sheet: { ...counterSigned140, lateExtras: [rawLate140] }, list: 'lateExtras', entryId: 'LATE-1', newAmount: 25 })
  edit140('a late extra whose id is a signed entry\'s: refused', { sheet: { ...counterSigned140, lateExtras: [{ ...rawLate140, id: 'exp-1', reviewFingerprint: 'fp-late-1' }] }, list: 'lateExtras', entryId: 'exp-1', newAmount: 25 })
  edit140('below zero: refused', { sheet: sheet140, list: 'expenseEntries', entryId: 'EXP-1', newAmount: -1 })
  const writer140 = (name: string, input: Record<string, unknown>) =>
    call1123('timesheetWriterIsReviewer', name, { subjectUserId: 'U-1', writerIsAdmin: false, subjectLineManagerIds: ['UID-LM'], ...input }, rule1124.timesheetWriterIsReviewer)
  writer140('the line manager', { writerUserId: 'UID-LM' })
  writer140('a manager who is not their line manager', { writerUserId: 'UID-OTHER' })
  writer140('the person themselves, an admin', { writerUserId: 'U-1', writerIsAdmin: true })
  // 1.139.0, Android launch P234: saving, signing, exporting and revising a timesheet. The inputs are web's own sheets
  // (`lib/timesheets/p234Contract.test.ts`, which proves each answer is the write web made before the move).
  const saveSamples = JSON.parse(readFileSync(new URL('./timesheet-save-samples.json', import.meta.url), 'utf8')) as Array<{ name: string; input: { stored: Record<string, unknown> | null; next: Record<string, unknown> } }>
  for (const sample of saveSamples) call1123('timesheetSavePlan', sample.name, sample.input, rule1124.timesheetSavePlan)
  // The same save as an app gives it with its stored times as epoch ms and the late extras it could not read left out.
  const epochMs = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(epochMs)
    if (!value || typeof value !== 'object') return value
    const row = value as Record<string, unknown>
    if (typeof row.seconds === 'number' && typeof row.nanoseconds === 'number') return row.seconds * 1000 + Math.floor(row.nanoseconds / 1e6)
    return Object.fromEntries(Object.entries(row).map(([key, entry]) => [key, epochMs(entry)]))
  }
  const hiddenSample = saveSamples.find((sample) => sample.name === 'late extras keep the rows the reader skipped')!.input as Record<string, unknown>
  const withoutHidden = (sheet: unknown) => {
    const copy = { ...(sheet as Record<string, unknown>) }
    delete copy.lateExtrasUnread
    delete copy.lateExtrasLayout
    return copy
  }
  const bareInput = { ...hiddenSample, loaded: withoutHidden(hiddenSample.loaded), next: withoutHidden(hiddenSample.next) }
  call1123('timesheetSavePlan', 'hidden late extras worked out from the stored sheet', bareInput, rule1124.timesheetSavePlan)
  call1123('timesheetSavePlan', 'stored times as epoch ms', { ...hiddenSample, stored: epochMs(hiddenSample.stored) }, rule1124.timesheetSavePlan)
  const saveInput = (name: string) => saveSamples.find((sample) => sample.name === name)!.input
  call1123('timesheetDocumentWriteFields', 'a signed sheet with entries: the whole stored map', saveInput("owner's save after signing").next, rule1124.timesheetDocumentWriteFields)
  const signedMs = Date.UTC(2026, 10, 30, 18)
  // P490, P491, P493: the person signs, a change takes the signature off again, and what the signed copy needs.
  const day490 = (day: number) => Date.UTC(2026, 11, day)
  const booking490 = { id: 'B-1', bookingId: 'B-1', bookingCollection: 'bookings', bookingFingerprint: '2026-12-01|FULL DAY|||||Confirmed', amount: 250, isPayeDay: false }
  const sheet490 = {
    id: 'timesheet_U-1_1796083200', userId: 'U-1', weekStartKey: '2026-12-01', weekEndKey: '2026-12-15',
    priceWorkEntries: [{ id: 'PW-1', title: 'First fix', details: '', jobNumber: 'J-1', agreedManagerName: 'Pat', startDate: day490(2), endDate: null, amount: 100, evidence: [], managerDecision: 'approved', managerRevisedAmount: null }],
    expenseEntries: [], managerNote: 'Two sites', extraEntryReviews: {}, payrollLineReviews: {}, weeklyReportOverride: null, exportedAt: null,
  }
  const signed490 = { ...sheet490, operativeSignedAt: day490(16), operativeSignedByName: 'Sam Lee', operativeSignatureImageBase64: 'c2ln', operativeSignedBookings: [], operativeSignedBookingsAt: day490(16), operativeSignedBookingsSignedAt: day490(16) }
  const signedOff490 = {
    ...signed490, managerSignedAt: day490(17), managerSignedByName: 'Pat Lee', managerSignedByUserId: 'M-1', managerSignatureImageBase64: 'c2ln', approvedAt: day490(17), approvedByName: 'Pat Lee',
    payrollLineReviews: { 'B-1': { decision: 'approved' } }, extraEntryReviews: { 'PW-1': { decision: 'edited', revisedAmount: 80, reviewedAmount: 100 } },
    priceWorkEntries: [{ ...sheet490.priceWorkEntries[0], managerDecision: 'edited', managerRevisedAmount: 80 }],
    weeklyReportOverride: { approvedAt: day490(17), approvedByName: 'Pat Lee', lines: [{ id: 'B-1', amount: 250 }], priceWork: [{ id: 'PW-1', amount: 80, decision: 'edited' }], expenses: [] },
  }
  const sign490 = { signedAtMs: day490(18), signedByName: 'Sam Lee', signatureImageBase64: 'bmV3', liveLines: [booking490], liveBookings: [] }
  call1123('timesheetOwnerSignNext', 'a line manager signs next: theirs is not touched', { sheet: signedOff490, ...sign490, selfSigned: false }, rule1124.timesheetOwnerSignNext)
  call1123('timesheetOwnerSignNext', "self-signed: the old line manager's signature goes", { sheet: signedOff490, ...sign490, selfSigned: true }, rule1124.timesheetOwnerSignNext)
  call1125('timesheetSelfApproved', 'self-signed and signed', [signedOff490, { selfSigned: true }], rule1124.timesheetSelfApproved)
  call1125('timesheetSelfApproved', 'someone else signs it off: as it is', [signedOff490, { selfSigned: false }], rule1124.timesheetSelfApproved)
  call1123('timesheetClearedSignatures', 'every signature and the signed copy; the decisions stay', signedOff490, rule1124.timesheetClearedSignatures)
  for (const [name, sheet, selfSigned] of [
    ['not signed', sheet490, false], ['signed by the person', signed490, false], ['signed off by the line manager', signedOff490, false],
    ['self-signed, an old line manager sign-off', signedOff490, true], ['exported', { ...signedOff490, exportedAt: day490(19) }, true],
  ] as const) {
    call1125('timesheetEntryChangeWarning', name, [sheet, { selfSigned }], rule1124.timesheetEntryChangeWarning)
    call1123('timesheetOwnerEntriesNext', `an expense added: ${name}`, {
      before: sheet, sheet: { ...sheet, expenseEntries: [{ id: 'EX-1', title: 'Parking', amount: 12, date: day490(3) }] }, selfSigned,
    }, rule1124.timesheetOwnerEntriesNext)
  }
  call1123('timesheetOwnerEntriesNext', 'nothing changed: the signature stays', { before: signed490, sheet: { ...signed490, managerNote: 'Three sites' }, selfSigned: false }, rule1124.timesheetOwnerEntriesNext)
  // 1.167.0 (T10): a declined entry the person changes stays at 0 and waits for a review, signed or not.
  const parking1166 = { id: 'EX-1', title: 'Parking', details: '', jobNumber: 'J-1', date: day490(3), amount: 160, evidence: [], managerDecision: 'declined', managerRevisedAmount: null }
  const declined1166 = { ...sheet490, expenseEntries: [parking1166] }
  const retitled1166 = { ...parking1166, title: 'Parking at the site', managerDecision: 'approved' }
  for (const [name, before] of [['not signed', declined1166], ['signed', { ...declined1166, operativeSignedAt: day490(16), operativeSignedByName: 'Sam Lee' }]] as const) {
    call1123('timesheetOwnerEntriesNext', `a declined entry's title changed: ${name}`, { before, sheet: { ...before, expenseEntries: [retitled1166] }, selfSigned: false }, rule1124.timesheetOwnerEntriesNext)
  }
  call1125('timesheetKeepDeclinedEntries', 'another entry added: the declined one stays declined', [declined1166, { ...declined1166, expenseEntries: [{ ...parking1166, managerDecision: 'approved' }, { ...parking1166, id: 'EX-2', managerDecision: 'pending' }] }], rule1124.timesheetKeepDeclinedEntries)
  for (const [name, entry] of [
    ['declined, changed since', { managerDecision: 'pending', managerRevisedAmount: 0 }], ['a changed entry nobody declined', { managerDecision: 'pending', managerRevisedAmount: null }], ['declined', { managerDecision: 'declined', managerRevisedAmount: null }],
  ] as const) {
    call1125('timesheetEntryDeclinedWaiting', name, [entry], rule1124.timesheetEntryDeclinedWaiting)
    call1125('timesheetEntryEffectiveAmount', name, [entry.managerDecision, entry.managerRevisedAmount, 160], rule1124.timesheetEntryEffectiveAmount)
  }
  // 1.167.0 (P601): signing figures the person has not seen is refused; `stored` is the document, `loaded` the copy on the page.
  const plan1166 = { writerUserId: 'U-1', writerIsReviewer: false, subjectHasLineManager: true, organizationId: 'ORG', userId: 'U-1', documentId: sheet490.id, timeZone: 'Europe/London', period: { startDayKey: '2026-12-01', endDayKey: '2026-12-15' }, nowMs: day490(16) }
  const open1166 = { ...sheet490, expenseEntries: [{ ...parking1166, managerDecision: 'approved', evidence: [{ path: 'organizations/ORG/payeClaims/U-1/U-1_1.pdf', name: 'r.pdf', kind: 'file' }] }] }
  const booked1166 = { bookingId: 'B-1', collection: 'bookings', fingerprint: '2026-12-01|FULL DAY|||||Confirmed', personId: 'U-1', place: 'job:J', amountPence: 25000 }
  const signs1166 = { ...open1166, operativeSignedAt: day490(16), operativeSignedByName: 'Sam Lee', operativeSignatureImageBase64: 'c2ln', operativeSignedBookings: [booked1166], operativeSignedBookingsSignedAt: day490(16) }
  const declinedNow1166 = { ...open1166, expenseEntries: [{ ...open1166.expenseEntries[0], managerDecision: 'declined' }] }
  for (const [name, stored, bookingsShown] of [
    ['signing the figures on the page', { ...open1166, updatedAt: day490(16) }, [booked1166]],
    ['signing after a line manager declined an expense: refused', declinedNow1166, [booked1166]],
    ['signing after a booking changed: refused', open1166, [{ ...booked1166, fingerprint: '2026-12-01|AM|||||Confirmed', amountPence: 12500 }]],
    ['the same signature sent again', { ...declinedNow1166, ...signs1166, expenseEntries: declinedNow1166.expenseEntries }, null],
  ] as const) call1123('timesheetSavePlan', name, { ...plan1166, stored, loaded: open1166, next: signs1166, bookingsShown }, rule1124.timesheetSavePlan)
  call1125('signedTimesheetBookingRecordsDiffer', 'the pay changed', [[booked1166], [{ ...booked1166, amountPence: 20000 }]], rule1124.signedTimesheetBookingRecordsDiffer)
  call1125('signedTimesheetBookingRecordsDiffer', 'the same bookings', [[booked1166], [booked1166]], rule1124.signedTimesheetBookingRecordsDiffer)
  // 1.167.0: a changed overtime start or finish goes in quarter hours; an end left as it was may stay off one.
  for (const [name, change, kept] of [
    ['07:40 typed', { start: '07:40', end: '17:00', multiplier: null }, [{ start: '07:30', end: '17:00' }]],
    ['07:45', { start: '07:45', end: '17:00', multiplier: null }, [{ start: '07:30', end: '17:00' }]],
    ['only the rate, on an old booking at 07:40', { start: '07:40', end: '17:10', multiplier: 2 }, [{ start: '07:40', end: '17:10' }]],
    ['the finish only, the old start left at 07:40', { start: '07:40', end: '17:15', multiplier: null }, [{ start: '07:40', end: '17:10' }]],
    ['no kept times given', { start: '07:40', end: '17:00', multiplier: null }, []],
  ] as const) call1125('overtimeEditValidationError', name, [change, kept], rule1124.overtimeEditValidationError as never)
  for (const [name, start] of [['the cog at 07:40: nothing changes', '07:40'], ['the cog at 07:45', '07:45']] as const) {
    call1125('overtimeChoiceAfter', name, [{ mark: 'tick', edit: null }, { kind: 'cog', start, end: '17:00', multiplier: null, booking: { workStartTime: '07:30', workEndTime: '17:00' } }], rule1124.overtimeChoiceAfter)
  }
  // 1.167.0: whoever decides a request opens the cog at what the person asked for, and may keep it off a quarter.
  const booking1166 = { id: 'B-1', collection: 'bookings', personId: 'U-1', dayKey: '2026-12-01', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '17:00', otMultiplierOverride: null, status: 'Confirmed' }
  const asked1166 = { action: 'edit', proposedStart: '07:10', proposedEnd: '18:50', proposedMultiplier: 1.5 }
  const org1166 = { countryCode: 'GB', payrollTimePolicy: { standardDayStart: '07:30', standardDayEnd: '16:00', unpaidBreakMinutes: 30, breakWindowStart: '12:00' } }
  call1123('overtimeCogStart', "the person's own: the booking", { booking: booking1166 }, rule1124.overtimeCogStart)
  call1123('overtimeCogStart', 'deciding a request: what they asked for', { booking: booking1166, requestLine: asked1166 }, rule1124.overtimeCogStart)
  call1123('overtimeCogStart', 'deciding a line kept as booked', { booking: booking1166, requestLine: { ...asked1166, action: 'keep', proposedStart: null, proposedEnd: null, proposedMultiplier: null } }, rule1124.overtimeCogStart)
  for (const [name, requestLine] of [['07:10 as the request asked, only the rate changed', asked1166], ['07:10 typed on a booking at 07:30', null]] as const) {
    call1123('overtimeCogPreview', name, { booking: booking1166, organization: org1166, timeZone: 'Europe/London', start: '07:10', end: '18:50', multiplier: 2, requestLine }, rule1124.overtimeCogPreview as never)
    call1125('overtimeChoiceAfter', name, [null, { kind: 'cog', start: '07:10', end: '18:50', multiplier: 2, booking: { workStartTime: '07:30', workEndTime: '17:00' }, requestLine }], rule1124.overtimeChoiceAfter)
  }
  call1125('timesheetOwnerEntriesChanged', 'an amount changed', [signed490, { ...signed490, priceWorkEntries: [{ ...sheet490.priceWorkEntries[0], amount: 101 }] }], rule1124.timesheetOwnerEntriesChanged)
  call1125('timesheetOwnerEntriesChanged', 'only the note', [signed490, { ...signed490, managerNote: 'Three sites' }], rule1124.timesheetOwnerEntriesChanged)
  for (const [name, sheet] of [['the person only', signed490], ['signed off', signedOff490], ['nobody', null]] as const) {
    call1125('timesheetPersonSigned', name, [sheet], rule1124.timesheetPersonSigned)
    call1125('timesheetLineManagerSigned', name, [sheet], rule1124.timesheetLineManagerSigned)
  }
  call1125('timesheetSignaturesFrozen', 'exported', [{ ...signedOff490, exportedAt: 1796200000000 }], rule1124.timesheetSignaturesFrozen)
  call1125('timesheetSignaturesFrozen', 'a time left by an invoice', [{ ...signedOff490, exportedAt: 1796200000000, invoiceGeneratedAt: 1796199980000 }], rule1124.timesheetSignaturesFrozen)
  // 1.197.0 (point 53): a self-signed sheet closes once it is exported.
  for (const [name, sheet, selfSigned] of [
    ['self-signed, not signed yet', sheet490, true],
    ['self-signed and signed', signed490, true],
    ['self-signed and exported', { ...signed490, exportedAt: 1796200000000 }, true],
    ['signed by the person and exported, a line manager since', { ...signed490, exportedAt: 1796200000000 }, false],
    ['self-signed, a time left by an invoice', { ...signed490, exportedAt: null, exportedAtStored: true }, true],
    ['self-signed, a revision', { ...signed490, exportedAt: 1796200000000, revision: 1 }, true],
    ['a line manager signed', signedOff490, false],
    ['a line manager signed, exported', { ...signedOff490, exportedAt: 1796200000000 }, false],
  ] as const) {
    call1125('timesheetOwnerCanAddExtras', name, [sheet, { selfSigned }], rule1124.timesheetOwnerCanAddExtras as never)
    call1125('canEditTimesheetEntry', name, [sheet, { viewerIsOwner: true, selfSigned }], rule1124.canEditTimesheetEntry as never)
  }
  for (const [name, input] of [
    ['a plain save of a signed-off sheet', { sheet: signedOff490, action: 'save', bookingsReopened: false, selfSigned: false }],
    ['the first counter-signature', { sheet: { ...signedOff490, weeklyReportOverride: null }, action: 'counterSign', bookingsReopened: false, selfSigned: false }],
    ['counter-signed again after a booking change', { sheet: signedOff490, action: 'counterSign', bookingsReopened: true, selfSigned: false }],
    ['the person signs, a line manager still to sign', { sheet: signed490, action: 'ownerSign', bookingsReopened: true, selfSigned: false }],
    ['a self-signed person signs', { sheet: signed490, action: 'ownerSign', bookingsReopened: false, selfSigned: true }],
    ['a self-signed person signs again after a booking change', { sheet: { ...signed490, weeklyReportOverride: signedOff490.weeklyReportOverride }, action: 'ownerSign', bookingsReopened: true, selfSigned: true }],
  ] as const) call1123('timesheetSnapshotStep', name, input, rule1124.timesheetSnapshotStep)
  // P492: the price work and expense form.
  const work490 = { kind: 'priceWork', id: 'PW-9', title: ' Second fix ', details: ' Level 2 ', jobNumber: ' J-2 ', amount: '£1,250.50', dateKey: '2026-12-02', includeEndDate: true, endDateKey: '2026-12-04', agreedManagerName: '', evidence: [], timeZone: 'Europe/London' }
  const expense490 = { kind: 'expense', id: 'EX-9', title: '', details: null, jobNumber: '', amount: '12.5', dateKey: '2026-03-29', evidence: [{ path: 'organizations/ORG/payeClaims/U-1/U-1_1.jpg', name: 'receipt.jpg', kind: 'photo' }], timeZone: 'Europe/London' }
  for (const [name, input] of [
    ['price work', work490],
    ['price work with no title and no end date', { ...work490, title: '', includeEndDate: false }],
    ['end date ticked but empty', { ...work490, endDateKey: '' }],
    ['every field missing: the job number first', { ...work490, jobNumber: '', amount: '', dateKey: '', endDateKey: '' }],
    ['an expense on a clock-change day', expense490],
    ['an expense with no evidence', { ...expense490, evidence: [] }],
    ['a late extra', { ...expense490, lateExtra: true }],
    ['no amount above zero', { ...expense490, amount: '0' }],
  ] as const) call1123('timesheetEntryDraft', name, input, rule1124.timesheetEntryDraft)
  for (const typed of ['£1,250.50', ' 12 ', '1.005', '0', '-5', 'ten', '', null, 45]) call1125('timesheetEntryAmount', String(typed), [typed], rule1124.timesheetEntryAmount)
  // P494: what the person sees of the line manager's changes.
  call1125('timesheetEntryListTitles', 'before the line manager signs', [false], rule1124.timesheetEntryListTitles)
  call1125('timesheetEntryListTitles', 'after', [true], rule1124.timesheetEntryListTitles)
  for (const [name, input] of [
    ['approved', { amount: 100, paidAmount: 100, decision: 'approved', decisionsApply: true }],
    ['edited', { amount: 100, paidAmount: 80, decision: 'edited', decisionsApply: true }],
    ['edited back to the same', { amount: 100, paidAmount: 100, decision: 'edited', decisionsApply: true }],
    ['declined', { amount: 100, paidAmount: 0, decision: 'declined', decisionsApply: true }],
    ['before the line manager signs', { amount: 100, paidAmount: 0, decision: 'declined', decisionsApply: false }],
  ] as const) call1123('timesheetLineAmountShown', name, input, rule1124.timesheetLineAmountShown)
  const lines490 = [{ ...booking490, paidHours: 8, isOvertimeLine: false }]
  const totals490 = (name: string, input: Record<string, unknown>) => call1123('timesheetTotalsShown', name, { payrollLines: lines490, ...input }, rule1124.timesheetTotalsShown)
  totals490('before the line manager signs', { sheet: signed490, extrasMode: 'raw', managerHasSigned: false })
  totals490('signed off with one price cut', { sheet: signedOff490, extrasMode: 'decided', managerHasSigned: true })
  totals490('signed off as submitted: no note', {
    sheet: { ...signedOff490, extraEntryReviews: {}, priceWorkEntries: sheet490.priceWorkEntries, weeklyReportOverride: { ...signedOff490.weeklyReportOverride, priceWork: [{ id: 'PW-1', amount: 100, decision: 'approved' }] } },
    extrasMode: 'decided', managerHasSigned: true,
  })
  // P495: which pay profile document counts.
  const person495 = { id: 'U-1', formerUserIds: ['INVITE-1', ' INVITE-2 ', 'U-1', null] }
  const profile495 = (subjectId: string, dayRate: number) => ({ ...rule1124.parsePayProfileDocument(subjectId, { payBasis: 'day', dayRate }) })
  call1125('personPayProfileIds', 'own id, then former ids, each once', [person495], rule1124.personPayProfileIds)
  call1125('personPayProfileIds', 'nobody', [null], rule1124.personPayProfileIds)
  call1125('personPayProfile', 'their own profile wins', [person495, [profile495('INVITE-1', 200), profile495('U-1', 250)]], rule1124.personPayProfile)
  call1125('personPayProfile', 'only a former id has one', [person495, [profile495('INVITE-2', 180), profile495('INVITE-1', 200)]], rule1124.personPayProfile)
  call1125('personPayProfile', 'none of theirs', [person495, [profile495('U-2', 300)]], rule1124.personPayProfile)
  call1123('timesheetSignOffWriteFields', 'the line manager signs: the …Ms keys and the stored fields', { role: 'manager', signedAtMs: signedMs, signedByName: 'Pat Lee', signedByUserId: 'M-9' }, rule1124.timesheetSignOffWriteFields)
  call1123('timesheetSignOffWriteFields', 'the person signs', { role: 'operative', signedAtMs: signedMs, signedByName: 'Sam Lee' }, rule1124.timesheetSignOffWriteFields)
  call1125('timesheetExportWriteFields', 'the export stamp', [signedMs], rule1124.timesheetExportWriteFields)
  call1123('timesheetStatusWriteFields', 'signed by the person only', { operativeSignedAtMs: signedMs, operativeSignedByName: 'Sam Lee' }, rule1124.timesheetStatusWriteFields)
  const exportedSheet = { documentId: 'timesheet_u1_1794787200', data: saveInput('an exported sheet, reviewer (the security rules refuse this write)').stored }
  call1123('timesheetRevisionCreateFields', 'the person, from an exported sheet: which fields are times', { previous: exportedSheet, writerUserId: 'u1', writerIsSubject: true, liveLines: [] }, rule1124.timesheetRevisionCreateFields)
  call1123('timesheetRevisionCreateFields', "a reviewer's draft", { previous: exportedSheet, writerUserId: 'm1', writerIsSubject: false, liveLines: [], draft: true }, rule1124.timesheetRevisionCreateFields)
  const submitted = { subject: { id: 'U-1', firstName: 'Sam', surname: 'Lee', email: 'sam@site.test' }, recipientId: 'M-9', periodStartDayKey: '2026-11-16', timeZone: 'Europe/London', signedAtMs: signedMs }
  call1123('timesheetSubmittedNotice', 'named', submitted, rule1124.timesheetSubmittedNotice)
  call1123('timesheetSubmittedNotice', 'no name: the email', { ...submitted, subject: { id: 'U-1', email: 'sam@site.test' } }, rule1124.timesheetSubmittedNotice)
  call1123('timesheetSubmittedNotice', 'no name and no email, REV 1, in summer time', { ...submitted, subject: { id: 'U-1' }, revision: 1, periodStartDayKey: '2026-07-01' }, rule1124.timesheetSubmittedNotice)
  const hours = { owner: { firstName: 'Sam', surname: 'Lee' }, booking: { id: 'B-1', dayKey: '2026-11-16', jobNumber: 'C646' }, removed: false }
  call1123('bookingHoursChangedNotice', 'changed, with a job number', hours, rule1124.bookingHoursChangedNotice)
  call1123('bookingHoursChangedNotice', 'removed, no job number', { ...hours, booking: { id: 'B-1', dayKey: '2026-11-16' }, removed: true }, rule1124.bookingHoursChangedNotice)
  call1123('bookingHoursChangedNotice', 'no name: the email', { ...hours, owner: { email: 'sam@site.test' } }, rule1124.bookingHoursChangedNotice)
  const peer = { subject: { firstName: 'Sam', surname: 'Lee' }, periodStartDayKey: '2026-11-01', periodEndDayKey: '2026-11-15', timeZone: 'Europe/London' }
  call1123('timesheetPeerSummaryText', 'within one month', peer, rule1124.timesheetPeerSummaryText)
  call1123('timesheetPeerSummaryText', 'across two months', { ...peer, periodStartDayKey: '2026-11-16', periodEndDayKey: '2026-12-15' }, rule1124.timesheetPeerSummaryText)
  call1123('timesheetPeerSummaryText', 'no name: the email', { ...peer, subject: { email: 'sam@site.test' } }, rule1124.timesheetPeerSummaryText)
  call1123('personSignatureName', 'named', { firstName: 'Sam', surname: 'Lee', email: 'sam@site.test' }, rule1124.personSignatureName)
  call1123('personSignatureName', 'no name: the email', { firstName: '', email: 'sam@site.test' }, rule1124.personSignatureName)
  call1123('timesheetsLandingIsAdmin', 'an admin', { adminAccess: true }, rule1124.timesheetsLandingIsAdmin)
  call1123('timesheetsLandingIsAdmin', 'a manager', { manager: true }, rule1124.timesheetsLandingIsAdmin)
  const suggestJobs = [{ jobNumber: 'C646', siteName: '1 Carnaby Street' }, { jobNumber: 'c646', siteName: 'A twin' }, { jobNumber: 'C123', siteName: 'Station Rd' }, { jobNumber: '', siteName: 'No number' }]
  call1125('jobNumberSuggestions', 'by site name, one job a number', [suggestJobs, 'st'], rule1124.jobNumberSuggestions)
  call1125('jobNumberSuggestions', 'the number typed in full is not offered', [suggestJobs, 'c646'], rule1124.jobNumberSuggestions)
  // 1.142.0, Android launch P235: exporting signed timesheets by email, and the timesheet PDF as rows and words.
  const signedCopy142 = {
    lines: [
      { id: 'op-1-normal', date: '2026-09-17T00:00:00Z', jobNumber: 'J-1', projectName: 'Site One', details: '07:00–16:00', paidHours: 8.5, days: 1, amount: 225, payBasis: 'day', isPayeDay: false, isLeave: false, isOvertime: false, decision: 'approved', bookingId: 'op-1' },
      { id: 'op-1-ot', date: '2026-09-17T00:00:00Z', jobNumber: 'J-1', projectName: 'Site One', details: '16:00–22:00', paidHours: 6, days: 0.71, amount: 238.24, payBasis: 'day', isOvertime: true, otMultiplier: 1.5, otBaseDayRate: 225, otDayRateHours: 8.5, decision: 'approved', bookingId: 'op-1' },
      { id: 'op-2-normal', date: '2026-09-18T00:00:00Z', jobNumber: 'J-1', projectName: 'Site One', details: 'AM', paidHours: 4, days: 0.5, amount: 112.5, payBasis: 'day', decision: 'declined', bookingId: 'op-2' },
      { id: 'op-3-normal', date: '2026-09-21T00:00:00Z', jobNumber: 'J-2', projectName: 'Office move', details: '07:00–16:00', paidHours: 8, days: 1, amount: 0, payBasis: 'day', isPayeDay: true, bookingId: 'op-3' },
    ],
    priceWork: [{ id: 'p1', title: 'Fit out', details: 'Level 2', jobNumber: '', date: '2026-09-16T00:00:00Z', amount: 150, decision: 'approved' }],
    expenses: [{ id: 'e1', title: 'Parking', details: 'Parking', jobNumber: 'J-1', date: '2026-09-17T00:00:00Z', amount: 12.5, decision: 'approved' }],
  }
  const signedSheet142 = { userId: 'u1', operativeSignedAt: '2026-10-01T09:00:00Z', operativeSignedByName: 'Ada Booked', managerSignedAt: '2026-10-02T23:30:00Z', managerSignedByName: 'Pat Lee', weeklyReportOverride: signedCopy142 }
  const waiting142 = { ...signedSheet142, lateExtras: [{ kind: 'expense', id: 'late1', title: 'Taxi', details: '', jobNumber: 'J-1', date: '2026-09-20T00:00:00Z', amount: 20 }] }
  const stamp142 = (name: string, input: Record<string, unknown>) =>
    call1123('timesheetExportStampDecision', name, { nextVersionExists: false, weeklyReportOverride: signedCopy142, sheetDocId: 'timesheet_u1_1789513200', ...input }, rule1124.timesheetExportStampDecision)
  stamp142('stamped', { stored: signedSheet142 })
  stamp142('no stored sheet', { stored: null })
  stamp142('exported on another device', { stored: { ...signedSheet142, exportedAt: '2026-10-05T08:00:00Z' } })
  stamp142('the next version exists', { stored: signedSheet142, nextVersionExists: true })
  stamp142('a late extra waits for the line manager', { stored: waiting142 })
  const run142 = (startDayKey: string, endDayKey: string) => ({ startDayKey, endDayKey })
  call1125('timesheetExportRunGroups', 'two runs, oldest first', [[run142('2026-12-16', '2027-01-15'), run142('2026-12-01', '2026-12-15'), run142('2026-12-16', '2027-01-15')]], rule1124.timesheetExportRunGroups)
  const file142 = (fileName: string, linked = true, byteLength = 40_000) => ({ fileName, downloadUrl: linked ? `https://files.test/${fileName}` : null, byteLength })
  const email142 = { periodText: '1 – 15 December 2026', paymentRunStamp: '01.12.26 15.12.26' }
  call1123('timesheetExportEmailData', 'three sheets, one not built and one with no backup', { run: email142, files: [file142('a.pdf'), null, file142('c.pdf', false)] }, rule1124.timesheetExportEmailData)
  call1123('timesheetExportEmailData', 'over 10 MB, every file has a link', { run: email142, files: [file142('a.pdf', true, 6_000_000), file142('b.pdf', true, 6_000_000)] }, rule1124.timesheetExportEmailData)
  call1123('timesheetExportEmailData', 'over 10 MB, one has no link', { run: email142, files: [file142('a.pdf', true, 6_000_000), file142('b.pdf', false, 6_000_000)] }, rule1124.timesheetExportEmailData)
  call1123('timesheetExportEmailData', 'none built: no email', { run: email142, files: [null] }, rule1124.timesheetExportEmailData)
  call1125('timesheetExportFileName', 'the export', ['Ada Booked', '16.09.26 30.09.26'], rule1124.timesheetExportFileName)
  call1125('timesheetExportFileName', 'a slash and a backslash in the name', ['A/B Fox \\ Sons', '16.09.26 30.09.26'], rule1124.timesheetExportFileName)
  call1125('timesheetExportFileName', 'a nickname in double quotes', ['Ada "Ace"  Booked', '16.09.26 30.09.26'], rule1124.timesheetExportFileName)
  call1125('timesheetExportFileName', 'a pasted line break', ['Ada\nBooked', '16.09.26 30.09.26'], rule1124.timesheetExportFileName)
  call1125('timesheetExportFileName', 'a very long name: the pay run stays', ['Ada Booked '.repeat(30), '16.09.26 30.09.26'], rule1124.timesheetExportFileName)
  call1125('fileNameSafeText', 'every character a file name cannot hold', ['a/b\\c:d?e%f*g|h<i>j"k l'], rule1124.fileNameSafeText)
  call1125('timesheetGeneratedFileName', "the person's own", [' A/B: D ', Date.UTC(2026, 9, 5, 8, 7)], rule1124.timesheetGeneratedFileName)
  call1125('timesheetGeneratedFileName', 'a very long name: the time and the ending stay', ['Ada Booked '.repeat(30), Date.UTC(2026, 9, 5, 8, 7)], rule1124.timesheetGeneratedFileName)
  call1125('fileNameWithin', 'a long name keeps its ending', [`${'Insurance '.repeat(30)}.pdf`, 200], rule1124.fileNameWithin)
  call1125('fileNameWithin', 'a long name without an ending', ['Insurance '.repeat(30), 150], rule1124.fileNameWithin)
  call1125('fileNameWithin', 'a name that fits', ['PL 2026.pdf', 200], rule1124.fileNameWithin)
  call1123('timesheetExportRecipientCheck', 'their own sign-in email', { requested: ' Ada@Site.test ', callerEmail: 'ada@site.test' }, rule1124.timesheetExportRecipientCheck)
  call1123('timesheetExportRecipientCheck', 'someone else', { requested: 'accounts@site.test', callerEmail: 'ada@site.test' }, rule1124.timesheetExportRecipientCheck)
  call1123('timesheetExportRecipientCheck', 'no sign-in email', { requested: 'ada@site.test', callerEmail: null }, rule1124.timesheetExportRecipientCheck)
  call1125('timesheetExportSkipReason', 'a change that cannot be read', [null], rule1124.timesheetExportSkipReason)
  call1125('timesheetExportSkipLines', 'named by reason, in a fixed order', [[{ name: 'Sam Lee', reason: 'lateExtras' }, { name: 'Ada Booked', reason: 'bookingsChanged' }, { name: 'Jo Fox', reason: 'lateExtras' }]], rule1124.timesheetExportSkipLines)
  call1123('timesheetExportSummaryMessage', 'two runs, one failed', {
    stamped: ['Ada Booked', 'Sam Lee', 'Jo Fox'], notSent: [], emailProblem: null, recipientEmail: 'pat@site.test', sentCount: 3, backupSkipped: ['Jo Fox'], skipped: [], stampError: null,
    emailRuns: [{ run: '1 – 15 December 2026', sent: true, count: 2 }, { run: '16 – 31 December 2026', sent: false, count: 1, reason: 'too many requests' }],
  }, rule1124.timesheetExportSummaryMessage)
  const state142 = { current: POLICY_1200, prior: null, effectiveFrom: null, scheduled: null, history: [] }
  const live142 = (partial: Record<string, unknown>) => ({
    id: 'op-9', bookingId: 'op-9', dateMs: Date.UTC(2026, 8, 16), dayKey: '2026-09-16', jobNumber: 'J-1', projectName: 'Site One', details: 'FULL DAY', paidHours: 8, payrollBasis: 'dayRate', dayRate: 240,
    standardDayHours: 8, amount: 240, isPayeDay: false, isOvertimeLine: false, hasRate: true, ...partial,
  })
  const lines142 = [
    live142({}),
    live142({ id: 'op-9-ot', details: '16:00–19:00 · OT 3h', paidHours: 3, isOvertimeLine: true, otMultiplier: 1.5, otClockHours: 3, dayRate: 360, otBaseRate: 240, amount: 135 }),
    live142({ id: 'op-10', bookingId: 'op-10', dateMs: Date.UTC(2026, 8, 17), dayKey: '2026-09-17', isPayeDay: true, amount: 0 }),
  ]
  call1123('timesheetDocumentLines', 'the signed copy: declined and PAYE rows are not on it', { sheet: signedSheet142, lines: [], timeZone: 'Europe/London', extrasMode: 'decided', currency: 'GBP', policyState: state142 }, rule1124.timesheetDocumentLines)
  call1123('timesheetDocumentLines', 'live lines, a Full day with its times', { sheet: { userId: 'u1' }, lines: lines142, timeZone: 'Europe/London', extrasMode: 'raw', currency: 'GBP', policyState: state142 }, rule1124.timesheetDocumentLines)
  for (const exportedAt of [null, Date.UTC(2026, 9, 5)]) {
    const [sheet, name] = [
      { userId: 'u1', exportedAt, payrollLineReviews: { [lines142[0].id]: { decision: 'declined', revisedAmount: null } }, expenseEntries: [{ id: 'e1', title: 'Parking', date: Date.UTC(2026, 8, 16), amount: 40, managerDecision: 'declined' }] },
      `declined with no line manager's signature${exportedAt ? ', exported: as it was exported' : ': left out'}`,
    ]
    call1123('timesheetDocumentLines', name, { sheet, lines: lines142, timeZone: 'Europe/London', extrasMode: 'decided', currency: 'GBP', policyState: state142 }, rule1124.timesheetDocumentLines)
    for (const extrasMode of ['raw', 'decided']) call1123('timesheetTotals', `${name} (${extrasMode})`, { sheet, payrollLines: lines142, extrasMode }, rule1124.timesheetTotals as never)
  }
  const rows142 = rule1124.timesheetDocumentLines({ sheet: signedSheet142, lines: [], timeZone: 'Europe/London', extrasMode: 'decided', currency: 'GBP', policyState: state142 } as never)
  call1125('timesheetDocumentTotal', 'the signed copy', [rows142], rule1124.timesheetDocumentTotal)
  call1125('timesheetSignatureNotes', 'both signatures, in summer time', [signedSheet142, 'Europe/London'], rule1124.timesheetSignatureNotes)
  call1123('timesheetRateChangeNotes', 'a new rate, and one cleared', {
    history: [
      { id: 'h1', userId: 'U1', operativeId: null, dayRate: 260, payBasis: 'day', effectiveAtMs: Date.UTC(2026, 8, 20, 23) },
      { id: 'h2', userId: null, operativeId: 'op1', dayRate: null, payBasis: null, effectiveAtMs: Date.UTC(2026, 8, 25) },
      { id: 'h3', userId: 'u2', operativeId: null, dayRate: 1, payBasis: 'day', effectiveAtMs: Date.UTC(2026, 8, 25) },
    ],
    person: { id: 'u1', email: 'ada@site.test' }, operatives: [{ id: 'op1', email: 'ada@site.test' }], startDayKey: '2026-09-16', endDayKey: '2026-09-30', timeZone: 'Europe/London', currency: 'GBP',
  }, rule1124.timesheetRateChangeNotes)
  const chain142 = [
    { documentId: 'timesheet_u1_1789513200', revision: 0, data: signedSheet142 },
    { documentId: 'timesheet_u1_1789513200_rev1', revision: 1, data: signedSheet142 },
  ]
  call1123('timesheetRevisionCopy', 'REV 1', { documentId: 'timesheet_u1_1789513200_rev1', chain: chain142, total: 669.86, currency: 'GBP' }, rule1124.timesheetRevisionCopy)
  const page142 = { organizationName: 'Raccord', personName: 'Ada Booked', startDayKey: '2026-09-16', endDayKey: '2026-09-30', timeZone: 'Europe/London', generatedAtMs: Date.UTC(2026, 9, 5, 8, 7), currency: 'GBP' }
  call1123('timesheetDocument', 'an export of REV 1', { ...page142, lines: rows142, amount: 625.74, notes: ['Line manager counter-signed by Pat Lee on 3 Oct 2026, 00:30.'], vatNumber: 'GB 123', invoiceNumber: 'TS-1789513200-U1-REV1', revisionNote: 'REV 1 · +£44.12 from the previous version', periodLabel: rule1124.TIMESHEET_DOCUMENT_PAYMENT_RUN_LABEL }, rule1124.timesheetDocument)
  call1123('timesheetDocument', 'nothing on it, no rate', { ...page142, lines: [], amount: null }, rule1124.timesheetDocument)
  // 1.143.0, Android launch P236: the Weekly report's figures, sections and words, and its generate checks.
  const organization143 = weeklyReportSampleOrganization()
  const report143 = {
    organizationName: 'Raccord', startDayKey: '2026-11-16', endDayKey: '2026-11-22', organization: organization143,
    users: [
      { id: 'u1', firstName: 'Ada', surname: 'Booked', email: 'ada@site.test', role: 'operative', operativeMode: true, passwordSet: true, isActive: true, employmentType: 'self_employed', payBasis: 'day', dayRate: 240 },
      { id: 'u2', firstName: 'Pat', surname: 'Lee', email: 'pat@site.test', role: 'admin', adminAccess: true, passwordSet: true, isActive: true, employmentType: 'self_employed', payBasis: 'hourly', hourlyRate: 30 },
    ],
    operatives: [{ id: 'op1', firstName: 'Ada', lastName: 'Booked', email: 'ada@site.test', tradeTypePreset: 'Electrician', isActive: true }],
    projects: [{ id: 'job-1', jobNumber: 'C646', siteName: 'Station Rd' }], smallWorks: [],
    bookings: [
      { id: 'b1', operativeId: 'u1', projectId: 'job-1', date: '2026-11-16T00:00:00Z', status: 'Confirmed', timeSlot: 'FULL DAY' },
      { id: 'b2', operativeId: 'op1', projectId: 'job-1', date: '2026-11-17T00:00:00Z', status: 'Confirmed', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:00' },
      { id: 'b3', operativeId: 'u1', projectId: 'job-1', date: '2026-11-17T00:00:00Z', status: 'Confirmed', timeSlot: 'CUSTOM_HOURS', workStartTime: '17:00', workEndTime: '19:00' },
    ],
    managerSiteBookings: [{ id: 'm1', userId: 'u2', date: '2026-11-18T00:00:00Z', timeSlot: 'FULL DAY', locationType: 'office' }],
    subcontractorBookings: [{ id: 's1', subcontractorId: 'sub1', projectId: 'job-1', date: '2026-11-19T00:00:00Z', timeSlot: 'AM', status: 'Confirmed', bookedContactIds: ['c1'] }],
    subcontractors: [{ id: 'sub1', name: 'Steele Roofing', subcontractorType: 'Roofer', contacts: [{ id: 'c1', name: 'Sam Steele' }] }],
    holidays: [{ id: 'h1', userId: 'u1', startDate: '2026-11-19T00:00:00Z', endDate: '2026-11-20T00:00:00Z', timeSlot: 'FULL DAY', status: 'approved' }],
  }
  const admin143 = { id: 'u2', role: 'admin', adminAccess: true }
  const figures143 = (name: string, partial: Record<string, unknown>) => {
    const input = { ...report143, ...partial }
    call1123('weeklyReportFigures', name, input, rule1124.weeklyReportFigures)
    return rule1124.weeklyReportFigures(input as never)
  }
  const open143 = figures143('an admin, nothing signed', { viewer: admin143 })
  call1123('weeklyReportSections', 'an admin, nothing signed', open143, rule1124.weeklyReportSections)
  const approved143 = figures143('the clash approved', { viewer: admin143, warningDecisions: { resolvedKeys: [], approvedKeys: [], acceptedClashes: [{ bookingAId: 'B3', bookingBId: 'b2' }] } })
  call1123('weeklyReportSections', 'the clash approved', approved143, rule1124.weeklyReportSections)
  const empty143 = figures143('nothing in the period, no viewer', { bookings: [], managerSiteBookings: [], subcontractorBookings: [], holidays: [], users: [], operatives: [] })
  call1123('weeklyReportSections', 'nothing in the period: the empty words', empty143, rule1124.weeklyReportSections)
  for (const [name, figures] of [['an admin, nothing signed', open143], ['the clash approved', approved143], ['an empty report', empty143]] as const) {
    call1123('weeklyReportWorkbookSheets', name, { figures, periodText: '16 – 22 November 2026', generatedText: '23 Nov 2026 at 09:05' }, rule1124.weeklyReportWorkbookSheets)
  }
  for (const code of ['GBP', 'USD', 'SEK']) call1123('weeklyReportWorkbookMoneyFormat', code, code, rule1124.weeklyReportWorkbookMoneyFormat)
  call1125('weeklyReportOrganization', 'the settings from the stored document', [{ name: 'Raccord', countryCode: 'GB', settings: { currencyCode: 'GBP' } }, Date.UTC(2026, 10, 23)], rule1124.weeklyReportOrganization)
  call1123('weeklyReportFileName', 'the first day', { periodStartDayKey: '2026-11-16', extension: 'xlsx' }, rule1124.weeklyReportFileName)
  // 1.166.0: a plain day is that day in every zone. Auckland and Fiji are a day ahead of midday UTC.
  for (const [name, raw, zone] of [
    ['a plain day', '2026-10-12', 'Europe/London'],
    ['a plain day in New Zealand', '2026-10-12', 'Pacific/Auckland'],
    ['a plain day in Fiji', ' 2026-10-12 ', 'Pacific/Fiji'],
    ['an instant in New Zealand', '2026-10-11T11:00:00.000Z', 'Pacific/Auckland'],
    ['a stored time in Hawaii', { seconds: Date.UTC(2026, 9, 12, 9) / 1000, nanoseconds: 0 }, 'Pacific/Honolulu'],
    ['not a real day: read as a date', '2026-02-30', 'Europe/London'],
    ['no date', 'soon', 'Europe/London'],
  ] as const) call1125('documentDayKey', name, [raw, zone], rule1124.documentDayKey)
  for (const [name, user] of [
    ['an admin', { role: 'admin' }],
    ['a manager', { role: 'manager' }],
    ['no level stored', { role: 'viewer' }],
    ['an operative', { role: 'operative' }],
    ['a manager in operative mode', { role: 'manager', permissions: { operativeMode: true } }],
    ['an admin with a stray operative mode', { role: 'viewer', permissions: { adminAccess: true, operativeMode: true } }],
  ] as const) call1125('canManageDeadlines', name, [user], rule1124.canManageDeadlines)
  const week166 = ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16']
  const feed166 = {
    weeks: [{
      userId: 'U-1', weekStart: week166[0], weekEnd: week166[4],
      override: { lines: week166.map((date) => ({ id: `L-${date}`, date, days: 1, amount: 200, decision: 'approved' })), priceWork: [], expenses: [{ id: 'E-1', date: week166[0], amount: 12, title: 'Parking', decision: 'approved' }] },
    }],
    people: [{ id: 'U-1', email: 'sam@x.com' }],
    range: { start: week166[0], end: week166[4] },
    timeZone: 'Pacific/Auckland',
  }
  call1123('weeklyReportTimesheetFeed', 'a New Zealand company, plain days: the whole week', feed166, rule1124.weeklyReportTimesheetFeed)
  // The signed copy as stored: each day at midnight in New Zealand.
  const midnight166 = (dayKey: string) => ({ seconds: Date.parse(`${dayKey}T00:00:00+13:00`) / 1000, nanoseconds: 0 })
  const signedWeek166 = {
    ...feed166.weeks[0],
    weekStart: midnight166(week166[0]),
    weekEnd: midnight166(week166[4]),
    override: { ...feed166.weeks[0].override, lines: feed166.weeks[0].override.lines.map((line) => ({ ...line, date: midnight166(line.date) })), expenses: [] },
  }
  call1123('weeklyReportPayRows', 'a New Zealand company: Monday of the signed week is paid too', {
    people: [{ id: 'U-1', name: 'Sam Lee', ids: ['U-1'], user: { id: 'U-1', payBasis: 'day', dayRate: 200, employmentType: 'self_employed' }, hasLineManager: true }],
    bookings: [], timesheetWeeks: [signedWeek166], organization: POLICY_1200, payRateHistory: [], range: feed166.range, timeZone: 'Pacific/Auckland', currency: 'NZD', showAllPay: true,
  }, rule1124.weeklyReportPayRows as never)
  call1123('weeklyReportPeriodText', 'across two years', { startDayKey: '2026-12-16', endDayKey: '2027-01-15' }, rule1124.weeklyReportPeriodText)
  call1123('weeklyReportGeneratedLabel', 'the next day in London', { atMs: Date.UTC(2026, 8, 30, 23, 7), timeZone: 'Europe/London' }, rule1124.weeklyReportGeneratedLabel)
  call1123('weeklyReportGeneratedLabel', 'the evening before in New York', { atMs: Date.UTC(2026, 8, 30, 23, 7), timeZone: 'America/New_York' }, rule1124.weeklyReportGeneratedLabel)
  const check143 = { viewer: admin143, periodChosen: true, organizationPayStatus: 'ready', bankHolidaysLoaded: true, buildFailed: false, people: [{ name: 'Ada Booked', status: 'ready' }] }
  for (const [name, partial] of [
    ['ready', {}],
    ['a manager', { viewer: { role: 'manager', manager: true, weeklyReports: true } }],
    ['no period', { periodChosen: false }],
    ['the pay could not be read', { organizationPayStatus: 'failed' }],
    ['the bank holidays are loading', { bankHolidaysLoaded: false }],
    ['the figures failed', { buildFailed: true }],
    ["one person's pay is loading", { people: [{ name: 'Ada Booked', status: 'loading' }] }],
    ["two people's pay could not be read", { people: [{ name: 'Ada Booked', status: 'failed' }, { name: 'Jo Fox', status: 'failed' }] }],
  ] as Array<[string, Record<string, unknown>]>) call1123('weeklyReportGenerateCheck', name, { ...check143, ...partial }, rule1124.weeklyReportGenerateCheck)
  const change143 = (partial: Record<string, unknown>) => ({ changed: true, exported: false, reopened: true, waitingFor: 'person', ...partial })
  call1123('weeklyReportFeedKeepsSignedWeek', 'nothing changed', { revision: 0, exported: false, change: null }, rule1124.weeklyReportFeedKeepsSignedWeek)
  call1123('weeklyReportFeedKeepsSignedWeek', 'back with the person', { revision: 0, exported: false, change: change143({}) }, rule1124.weeklyReportFeedKeepsSignedWeek)
  call1123('weeklyReportFeedKeepsSignedWeek', 'only late extras wait', { revision: 0, exported: false, change: change143({ waitingFor: 'lineManager', bookingsChanged: false }) }, rule1124.weeklyReportFeedKeepsSignedWeek)
  call1123('weeklyReportFeedKeepsSignedWeek', 'a revision is due', { revision: 0, exported: true, change: change143({ exported: true, reopened: false, waitingFor: null }) }, rule1124.weeklyReportFeedKeepsSignedWeek)
  // Android launch P542: whose timesheets the Weekly report reads, what they add to it, and when it must not be built.
  const sheets542 = weeklyReportTimesheetSample()
  const { users: users542, range: range542, invoicing: invoicing542, timeZone: zone542 } = sheets542
  call1123('weeklyReportTimesheetReads', 'self-employed people only', { users: users542, range: range542, invoicing: invoicing542, timeZone: zone542 }, rule1124.weeklyReportTimesheetReads)
  call1123('weeklyReportTimesheetInputs', 'an exported sheet with REV 1, a sheet with no signed copy, nobody signed', sheets542, rule1124.weeklyReportTimesheetInputs)
  call1123('weeklyReportTimesheetInputs', 'the bookings are not all held, no sheets stored', { ...sheets542, storedSheets: [], bookingsCoverFromDayKey: null }, rule1124.weeklyReportTimesheetInputs)
  // A stored timesheet's dates arrive as text, or as { seconds, nanoseconds } when a Timestamp came through JSON.
  const when542 = (iso: string, map: boolean) => (map ? { seconds: Date.parse(iso) / 1000, nanoseconds: 0 } : iso)
  const signedCopy542 = (map: boolean) => ({ ...(sheets542.storedSheets[0].data as { weeklyReportOverride: object }).weeklyReportOverride, approvedAt: when542('2026-11-23T09:00:00.000Z', map) })
  for (const map of [false, true]) {
    const signedAt = when542('2026-11-22T18:00:00.000Z', map)
    const name = map ? 'dates as { seconds, nanoseconds }' : 'dates as text'
    call1125('timesheetLoadedSheet', name, [
      {
        ...sheets542.storedSheets[0].data, operativeSignedAt: signedAt, operativeSignedBookingsAt: signedAt, operativeSignedBookingsSignedAt: signedAt,
        operativeSignedBookings: [{ bookingId: 'b1', collection: 'bookings', fingerprint: '2026-11-16|FULL DAY||||||Confirmed', personId: 'sam' }],
        reviewerBookingEdits: { bookings__b1: { bookingId: 'b1', collection: 'bookings', forSignedAtMs: signedAt } }, weeklyReportOverride: signedCopy542(map),
      },
      { documentId: sheets542.storedSheets[0].id, timeZone: zone542, nowMs: sheets542.nowMs },
    ], rule1124.timesheetLoadedSheet as never)
    call1125('timesheetLoadedSignedCopy', name, [signedCopy542(map), sheets542.nowMs], rule1124.timesheetLoadedSignedCopy as never)
  }
  // An export time an older web build left beside a generated invoice: `exportedAt` reads null, `exportedAtStored` true.
  for (const [name, invoiceGeneratedAt] of [['an export time left beside a generated invoice', '2026-11-22T18:00:20.000Z'], ['exported', '2026-11-22T17:00:00.000Z']] as const) {
    call1125('timesheetLoadedSheet', name, [
      { ...sheets542.storedSheets[0].data, exportedAt: '2026-11-22T18:00:00.000Z', invoiceGeneratedAt },
      { documentId: sheets542.storedSheets[0].id, timeZone: zone542, nowMs: sheets542.nowMs },
    ], rule1124.timesheetLoadedSheet as never)
  }
  call1123('reportChangeFields', 'a sheet with the line manager for changed pay', { changed: true, reopened: true, waitingFor: 'lineManager', bookingsChanged: false, payChangedBookingIds: ['bookings:b1'], message: 'left out' }, rule1124.reportChangeFields)
  for (const [name, partial] of [
    ['weekly runs over a midweek range', { range: { startDayKey: '2026-11-18', endDayKey: '2026-12-01' }, invoicing: invoicing542, timeZone: zone542 }],
    ['two date ranges a month', { range: { startDayKey: '2026-11-10', endDayKey: '2026-12-02' }, invoicing: { paymentRunMode: 'date_ranges', paymentRunDateRanges: [{ startDay: 1, endDay: 15 }, { startDay: 16, endDay: 31 }] }, timeZone: 'Pacific/Auckland' }],
  ] as Array<[string, Record<string, unknown>]>) call1123('payRunsOverlapping', name, partial, rule1124.payRunsOverlapping)
  for (const [name, partial] of [
    ['everything was read', { timesheetsFailedNames: [], payRateHistoryFailed: false, clashApprovalsFailed: false }],
    ['one person', { timesheetsFailedNames: ['Jo Lee'] }],
    ['everything', { timesheetsFailedNames: ['Jo Lee', 'Al Lee', 'Jo Lee', ' '], payRateHistoryFailed: true, clashApprovalsFailed: true }],
    ["the Snapshot's records", { payrunRecordsFailed: true }],
    ["bookings and jobs only from the phone's own copy", { bookingsFailed: true }],
    ['bookings and one person’s timesheets', { bookingsFailed: true, timesheetsFailedNames: ['Jo Lee'] }],
    ['annual leave', { leaveFailed: true }],
    ['the bank holidays', { bankHolidaysFailed: true }],
    ["one person's own record", { payFailedNames: ['Jo Lee'] }],
    ['company settings', { settingsFailed: true }],
    ['the operatives list', { operativesFailed: true }],
    ['sub contractor names', { subcontractorsFailed: true }],
    ['bookings, settings, operatives, sub contractors and leave, in that order', { bookingsFailed: true, settingsFailed: true, operativesFailed: true, subcontractorsFailed: true, leaveFailed: true }],
    ['every list, and people whose record or timesheets failed', { bookingsFailed: true, leaveFailed: true, bankHolidaysFailed: true, payRateHistoryFailed: true, clashApprovalsFailed: true, payFailedNames: ['Jo Lee', 'Al Lee'], timesheetsFailedNames: ['Jo Lee', ''] }],
  ] as Array<[string, Record<string, unknown>]>) call1123('reportReadsCheck', name, partial, rule1124.reportReadsCheck)
  for (const status of [200, 204, 404, 400, 429, 500, null]) call1123('bankHolidayServiceAnswer', `HTTP ${status}`, status, rule1124.bankHolidayServiceAnswer)
  // Faults of 24 Dec: somebody in two companies is paid by the one the report is for, and people who could not be read are named.
  const twoCompanies = { id: 'jo', firstName: 'Jo', organizationId: 'org-b', payBasis: 'day', dayRate: 250, hourlyRate: null, employmentType: 'paye' }
  const paidHere = { subjectId: 'jo', fields: { payBasis: 'day', dayRate: 200 } }
  for (const [name, input] of [
    ["the other company's document, with a pay profile here", { organizationId: 'org-a', person: twoCompanies, payProfile: paidHere }],
    ["the other company's document, with no pay profile here", { organizationId: 'org-a', person: twoCompanies, payProfile: null }],
    ["this company's document, in another letter case", { organizationId: 'ORG-B', person: twoCompanies, payProfile: paidHere }],
    ['a document that names no company', { organizationId: 'org-a', person: { ...twoCompanies, organizationId: null }, payProfile: null }],
    ['a stored path to the other company', { organizationId: 'org-a', person: { ...twoCompanies, organizationId: 'organizations/org-b' }, payProfile: null }],
  ] as Array<[string, Record<string, unknown>]>) call1123('organizationPayPerson', name, input, rule1124.organizationPayPerson)
  const unreadPerson = {
    unread: [{ id: 'jo', timesheets: [] as unknown[] }], users: [{ id: 'al', formerUserIds: ['old-al'] }], operatives: [] as unknown[], formerPeople: [] as unknown[], memberNames: {} as Record<string, unknown>,
    bookings: [] as unknown[], managerSiteBookings: [] as unknown[], leave: [] as unknown[], range: { startDayKey: '2026-12-14', endDayKey: '2026-12-20' }, timeZone: 'Europe/London',
  }
  const booked = { bookings: [{ operativeId: 'JO', status: 'Confirmed', date: '2026-12-15T00:00:00.000Z' }] }
  for (const [name, partial] of [
    ['nothing in the period', { bookings: [{ operativeId: 'jo', status: 'Confirmed', date: '2026-12-21T00:00:00.000Z' }] }],
    ['a booking, no name known', booked],
    ['a cancelled booking', { bookings: [{ operativeId: 'jo', status: 'Cancelled', date: '2026-12-15T00:00:00.000Z' }] }],
    ["a booking, named by the company's own name", { ...booked, memberNames: { jo: { userId: 'jo', firstName: 'Jo', surname: 'Lee', displayName: 'Jo Lee' } } }],
    ["a booking under their operatives row, named by it", { bookings: [{ operativeId: 'row-1', status: 'Confirmed', date: '2026-12-15T00:00:00.000Z' }], operatives: [{ id: 'row-1', linkedUserId: 'jo', firstName: 'Jo', lastName: 'Row' }] }],
    ['a manager site booking', { managerSiteBookings: [{ userId: 'jo', date: '2026-12-20T00:00:00.000Z' }] }],
    ['approved leave across the end of the period', { leave: [{ userId: 'jo', status: 'approved', startDayKey: '2026-12-20', endDayKey: '2026-12-24' }] }],
    ['leave not approved yet', { leave: [{ userId: 'jo', status: 'pending', startDayKey: '2026-12-15', endDayKey: '2026-12-16' }] }],
    ['a timesheet in the period', { unread: [{ id: 'jo', timesheets: [{ id: 'timesheet_jo_1', data: { userId: 'jo', weekStart: '2026-12-14T00:00:00.000Z', weekEnd: '2026-12-20T00:00:00.000Z' } }] }] }],
    ['their timesheets could not be read either', { unread: [{ id: 'jo', timesheets: null }] }],
    ['an id somebody on the roster used before', { ...booked, unread: [{ id: 'OLD-AL', timesheets: null }] }],
    ['a deleted person', { ...booked, formerPeople: [{ id: 'jo', displayName: 'Jo Lee' }] }],
  ] as Array<[string, Record<string, unknown>]>) call1123('weeklyReportUnreadNames', name, { ...unreadPerson, ...partial }, rule1124.weeklyReportUnreadNames)
  const refusedJo = { id: 'jo', refused: true, timesheets: [] }
  for (const [name, partial] of [
    ['the server refuses them: a line, and nobody stops the report', { ...booked, unread: [refusedJo] }],
    ['only a timesheet in the period, and that is refused too', { unread: [{ id: 'jo', refused: true, timesheets: null, timesheetsRefused: true }] }],
    ['their timesheets failed another way: the report stops', { ...booked, unread: [{ id: 'jo', refused: true, timesheets: null }] }],
    ['a booking under their own operatives row is priced from it', { bookings: [{ operativeId: 'row-1', status: 'Confirmed', date: '2026-12-15' }], operatives: [{ id: 'row-1', linkedUserId: 'jo', firstName: 'Jo', lastName: 'Row' }], unread: [refusedJo] }],
    ['two people, and nothing of a third in the period', { ...booked, unread: [refusedJo, { id: 'kim', refused: true, timesheets: null, timesheetsRefused: true }, { id: 'old', refused: true, timesheets: [] }] }],
  ] as Array<[string, Record<string, unknown>]>) {
    const input = { ...unreadPerson, ...partial }
    call1123('weeklyReportUnreadNotice', name, input, rule1124.weeklyReportUnreadNotice)
    call1123('weeklyReportUnreadNames', name, input, rule1124.weeklyReportUnreadNames)
  }
  // 1.144.0, Android launch P20, P32, P74, P75 and P218: leave display, a job's Active users, Edit booking slots, sub contractor people.
  const leave144 = (id: string, startDayKey: string, endDayKey: string, status: string, extra: Record<string, unknown> = {}) => ({ id, startDayKey, endDayKey, status, timeSlot: 'FULL DAY', ...extra })
  const holidays144 = ['2026-12-25', '2026-12-28']
  call1123('leaveRowsForPerson', 'days, months over the year end, a cancellation, a declined and a finished record', {
    records: [
      leave144('a', '2026-12-24', '2026-12-29', 'approved', { userId: 'u-1' }),
      leave144('b', '2027-01-04', '2027-01-04', 'pending', { userId: 'u-1', timeSlot: 'AM' }),
      leave144('c', '2026-12-30', '2026-12-30', 'approved', { userId: 'u-1', timeSlot: 'PM', cancellationRequested: true }),
      leave144('d', '2026-12-23', '2026-12-23', 'rejected', { userId: 'u-1' }),
      leave144('e', '2026-12-01', '2026-12-02', 'approved', { userId: 'u-1' }),
    ],
    todayDayKey: '2026-12-23', timeZone: 'Europe/London', nonWorkingDayKeys: holidays144,
  }, rule1124.leaveRowsForPerson)
  call1123('leaveRowsForPerson', 'requests latest start first, two on one day as given', {
    records: ['2027-01-04', '2027-05-04', '2027-05-04', '2026-11-02'].map((day, i) => leave144(`r${i}`, day, day, 'pending')), todayDayKey: '2026-12-23', timeZone: 'Europe/London',
  }, rule1124.leaveRowsForPerson)
  call1123('leaveRowsForPerson', 'no leave', { records: [], todayDayKey: '2026-12-23', timeZone: 'Pacific/Auckland' }, rule1124.leaveRowsForPerson)
  const team144 = [
    { id: 'U-1', name: 'Ann Lee', email: 'ann@site.test', isActive: true, assignedManagerUserId: 'boss', formerUserIds: ['old-1'] },
    { id: 'u-2', name: 'Bob Fox', email: 'bob@site.test', isActive: true, assignedManagerUserId: 'boss' },
    { id: 'u-3', name: 'Cy Orr', email: 'cy@site.test', isActive: true, assignedManagerUserId: 'other-boss' },
  ]
  const roster144 = [{ id: 'boss', name: 'Pat Hall', isActive: true, role: 'manager', manager: true }, { id: 'other-boss', name: 'Jo Hall', isActive: true, role: 'manager', manager: true }, ...team144]
  const teamRecords144 = [
    leave144('1', '2026-12-21', '2026-12-22', 'approved', { userId: 'OLD-1' }),
    leave144('2', '2027-01-04', '2027-01-05', 'approved', { userId: 'bob@site.test', cancellationRequested: true }),
    leave144('3', '2027-01-04', '2027-01-04', 'approved', { userId: 'u-3' }),
    leave144('4', '2026-12-30', '2026-12-30', 'pending', { userId: 'u-3' }),
  ]
  for (const todayDayKey of ['2026-12-21', '2026-12-28']) {
    call1123('teamLeaveSoon', `today ${todayDayKey}: former ids and email, pending never`, { records: teamRecords144, people: team144, roster: roster144, todayDayKey, timeZone: 'Europe/London', nonWorkingDayKeys: holidays144 }, rule1124.teamLeaveSoon)
  }
  const ask144 = leave144('r', '2027-01-01', '2027-01-04', 'pending', { userId: 'u-1' })
  call1123('leaveAlsoOff', 'same line manager, a cancellation waiting still counts', { record: ask144, teamRecords: teamRecords144, people: team144, roster: roster144, timeZone: 'Europe/London' }, rule1124.leaveAlsoOff)
  call1123('leaveAlsoOff', 'a request to cancel names nobody', { record: { ...ask144, status: 'approved', cancellationRequested: true }, teamRecords: teamRecords144, people: team144, roster: roster144, timeZone: 'Europe/London' }, rule1124.leaveAlsoOff)
  for (const day of [
    { inMonth: false, kind: 'approvedFull' }, { selected: true, bankHoliday: true }, { teamCount: 1 }, { teamCount: 1, teamPending: true }, { teamCount: 3 },
    { teamCount: 2, teamPending: true }, { bankHoliday: true, kind: 'approvedFull' }, { kind: 'approvedHalf' }, { kind: 'pendingFull' }, { weekend: true }, {},
  ]) call1123('leaveCalendarDayColour', JSON.stringify(day), day, rule1124.leaveCalendarDayColour)
  call1123('leaveRecordColour', 'approved half day', leave144('h', '2026-12-22', '2026-12-22', 'approved', { timeSlot: 'AM' }), rule1124.leaveRecordColour)
  const list144 = [
    { displayName: 'Zoe Adams', subtitle: 'zoe@site.test', tradeLabel: 'Plumber', firstNameSort: 'Zoe', surnameSort: 'Adams' },
    { displayName: 'ann Lee', subtitle: 'ann@site.test', tradeLabel: 'Electrician', firstNameSort: 'ann', surnameSort: 'Lee' },
    { displayName: 'Bob Fox', subtitle: 'bob@site.test', tradeLabel: 'Plumber', firstNameSort: 'Bob', surnameSort: 'Fox' },
  ]
  for (const sort of ['firstName', 'surname', 'trade'] as const) call1123('annualLeaveTeamFilter', `by ${sort}`, { people: list144, sort }, rule1124.annualLeaveTeamFilter)
  call1123('annualLeaveTeamFilter', 'search and trade', { people: list144, search: ' FOX ', trade: 'Plumber', sort: 'trade' }, rule1124.annualLeaveTeamFilter)
  call1125('annualLeaveTeamTrades', 'each once', [list144], rule1124.annualLeaveTeamTrades)

  const day144 = (standardDayEnd: string) => ({ ...POLICY_1200, standardDayEnd })
  const labour144 = (id: string, operativeId: string, dayKey: string, extra: Record<string, unknown> = {}) => ({ id, operativeId, projectId: 'JOB-1', status: 'Confirmed', date: `${dayKey}T00:00:00.000Z`, timeSlot: 'FULL DAY', ...extra })
  const users144 = {
    job: { id: 'job-1' },
    bookings: [
      labour144('a', 'OLD-1', '2026-11-16'),
      labour144('b', 'op-1', '2026-11-18'),
      labour144('c', 'u-1', '2026-11-18', { timeSlot: 'CUSTOM_HOURS', workStartTime: '17:00', workEndTime: '19:00', otMultiplierOverride: 2 }),
      labour144('d', 'u-1', '2026-11-19', { status: 'Cancelled' }),
      labour144('e', '6a9632ba-1111', '2026-11-20'),
      labour144('f', 'u-1', '2026-11-20', { projectId: 'job-2' }),
    ],
    managerSiteBookings: [{ id: 'm', userId: 'u-1', locationId: 'job-1', locationType: 'project', date: '2026-11-21T00:00:00.000Z', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '12:00' }],
    subcontractorBookings: [{ id: 's', subcontractorId: 'F-1', projectId: 'job-1', status: 'Tentative', date: '2026-11-17T00:00:00.000Z', timeSlot: 'AM' }],
    roster: {
      users: [{ id: 'u-1', firstName: 'Jo', surname: 'Hall', email: 'jo@site.test', formerUserIds: ['old-1'], sameEmailUserIds: [], permissions: { manager: true } }],
      operatives: [{ id: 'op-1', firstName: 'Jo', lastName: 'Hall', email: 'JO@site.test' }],
      managers: [],
      subcontractors: [{ id: 'f-1', name: 'Steele Roofing', subcontractorType: 'Roofer' }],
    },
    policyState: { current: day144('17:00'), prior: null, effectiveFrom: '2026-11-18', scheduled: null, history: [{ effectiveFrom: '1970-01-01', policy: day144('16:00') }, { effectiveFrom: '2026-11-18', policy: day144('17:00') }] },
    timeZone: 'Europe/London',
  }
  call1123('jobActiveUsers', 'every id of a person, two working days, a firm, somebody unknown', users144, rule1124.jobActiveUsers)
  call1123('jobActiveUsers', 'nobody booked', { ...users144, bookings: [], managerSiteBookings: [], subcontractorBookings: null }, rule1124.jobActiveUsers)
  // 1.160.0: a former person, somebody unknown, a firm that is gone, one person on both schedules under two ids.
  call1123('jobActiveUsers', 'former and unknown people, a missing firm, one row for both schedules', {
    ...users144,
    bookings: [
      { id: 'a', operativeId: 'OLD-1', projectId: 'job-1', status: 'Confirmed', date: '2026-11-17T00:00:00.000Z', timeSlot: 'FULL DAY' },
      { id: 'c', operativeId: 'left-1', projectId: 'job-1', status: 'Confirmed', date: '2026-11-17T00:00:00.000Z', timeSlot: 'FULL DAY' },
      { id: 'd', operativeId: '6a9632ba-1111', projectId: 'job-1', status: 'Confirmed', date: '2026-11-18T00:00:00.000Z', timeSlot: 'FULL DAY' },
    ],
    subcontractorBookings: [{ id: 's', subcontractorId: 'F-gone', projectId: 'job-1', status: 'Confirmed', date: '2026-11-17T00:00:00.000Z', timeSlot: 'AM' }],
    roster: { ...users144.roster, formerPeople: [{ id: 'left-0', personIds: ['left-0', 'LEFT-1'], displayName: 'Jane Smith', email: 'jane@site.test', deletedAtMs: 1 }] },
  } as never, rule1124.jobActiveUsers)
  const people149 = [{ id: 'staff-U-1', kind: 'staff', personIds: ['U-1', 'old-1'] }, { id: 'subcontractor-F-1', kind: 'subcontractor', personIds: ['F-1'] }]
  for (const rowId of ['staff-u-1', 'operative-OLD-1', 'subcontractor-f-1', 'operative-f-1', 'nobody']) call1125('findJobActiveUser', rowId, [people149, rowId], rule1124.findJobActiveUser as never)
  const managers144 = [{ id: 'M-1', email: 'jo@site.test' }]
  const manager144 = { email: 'JO@site.test', role: 'manager', permissions: { manager: true } }
  for (const [name, viewer, job] of [
    ['a manager of the job', manager144, { managerIds: ['m-1'] }],
    ['a manager of another job', manager144, { managerIds: ['m-2'], managerId: null }],
    ['an operative', { ...manager144, role: 'operative' }, { managerId: 'M-1' }],
    ['an admin', { role: 'admin' }, {}],
    ['nobody signed in yet', null, {}],
  ] as Array<[string, unknown, Record<string, unknown>]>) call1125('canViewJobActiveUsers', name, [viewer, job, managers144], rule1124.canViewJobActiveUsers)
  call1125('canViewJobActiveUsers', '1.160.0: linked by a former id only, found on the roster', [
    { ...manager144, id: 'U-1' }, { managerIds: ['old-1'] }, [], [{ id: 'U-1', email: 'jo@site.test', formerUserIds: ['old-1'], role: 'manager' }],
  ], rule1124.canViewJobActiveUsers as never)

  for (const [name, partial] of [
    ['a stored AM on a weekday', { storedTimeSlot: 'AM', dayKey: '2026-11-17' }],
    ['a stored Full day on a weekday', { storedTimeSlot: 'FULL_DAY', dayKey: '2026-11-17' }],
    ['custom hours past midnight', { storedTimeSlot: 'CUSTOM_HOURS', dayKey: '2026-11-17', workStartTime: '22:00', workEndTime: '06:00' }],
    ['a Saturday', { storedTimeSlot: 'CUSTOM_HOURS', dayKey: '2026-11-21' }],
    ['a stored Evening with times', { storedTimeSlot: 'Evening', dayKey: '2026-11-17', workStartTime: '18:00', workEndTime: '22:00' }],
    ['a stored Overtime without times', { storedTimeSlot: 'OVERTIME', dayKey: '2026-11-17' }],
  ] as Array<[string, Record<string, unknown>]>) call1123('editSlotChoices', name, { ...partial, timeZone: 'Europe/London', policyState: POLICY_1200 }, rule1124.editSlotChoices)
  const times144 = { workStartTime: '18:00', workEndTime: '22:00', isBreakRemoved: true }
  const stored144 = { collection: 'bookings', timeSlot: 'Evening', workStartTime: '18:00', workEndTime: '22:00', isBreakRemoved: false }
  const opened144 = { start: '18:00', end: '22:00' }
  for (const [name, partial] of [
    ['custom hours', { chip: 'CUSTOM' }],
    ['Full day, labour', { chip: 'FULL DAY' }],
    ['Full day, manager schedule', { chip: 'FULL DAY', collection: 'managerSiteBookings' }],
    ['Full day with the break choice on screen', { chip: 'FULL DAY', fullDayBreakRemoved: true }],
    ['AM never takes the break', { chip: 'AM', fullDayBreakRemoved: true }],
    ['an unchanged Evening is kept as stored', { chip: 'CUSTOM', stored: stored144, openedTimes: opened144 }],
    ['an Evening with new times becomes custom hours', { chip: 'CUSTOM', stored: stored144, openedTimes: opened144, times: { ...times144, workEndTime: '23:00' } }],
    ['1.160.0: an unchanged Full day keeps its times and removed break', { chip: 'FULL DAY', times: { workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true }, stored: { collection: 'bookings', timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true } }],
    ['1.160.0: a Full day booking set to AM', { chip: 'AM', stored: { collection: 'bookings', timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true } }],
    ['1.160.0: finish changed under Custom, then Full day again', { chip: 'FULL DAY', times: { workStartTime: '07:30', workEndTime: '16:00', isBreakRemoved: false }, openedTimes: { start: '07:30', end: '18:00' }, stored: { collection: 'bookings', timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00' } }],
    ['1.160.0: No unpaid break switched off under Custom, then Full day again', { chip: 'FULL DAY', times: { workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: false }, stored: { collection: 'bookings', timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true } }],
    ['1.160.0: stored with no slot word, unchanged', { chip: 'FULL DAY', stored: { collection: 'bookings', timeSlot: '', isBreakRemoved: true } }],
    ['1.160.0: an unchanged Full day moved to the manager schedule', { chip: 'FULL DAY', collection: 'managerSiteBookings', stored: { collection: 'bookings', timeSlot: 'FULL DAY', isBreakRemoved: true } }],
  ] as Array<[string, Record<string, unknown>]>) call1123('editSlotSave', name, { collection: 'bookings', times: times144, ...partial }, rule1124.editSlotSave)
  for (const [name, partial] of [
    ['the chip it opened on', { chip: 'FULL DAY', times: { ...times144, isBreakRemoved: false } }], ['other times behind the same chip', { chip: 'FULL DAY', times: { ...times144, isBreakRemoved: false }, openedTimes: { start: '07:30', end: '16:00' } }], ['another slot', { chip: 'PM' }], ['the break alone', { chip: 'FULL DAY', fullDayBreakRemoved: true }],
  ] as Array<[string, Record<string, unknown>]>) call1123('editSlotHoursChanged', name, { collection: 'bookings', times: times144, stored: { collection: 'bookings', timeSlot: 'FULL DAY' }, ...partial }, rule1124.editSlotHoursChanged)

  for (const [name, partial] of [
    ['1.160.0: a Full day left as it opened', { times: { start: '07:30', end: '16:00' } }],
    ['1.160.0: a later finish', { times: { start: '07:30', end: '18:00' } }],
  ] as Array<[string, Record<string, unknown>]>) call1123('editHoursOnlySave', name, { openedTimes: { start: '07:30', end: '16:00' }, stored: { timeSlot: 'FULL DAY', isBreakRemoved: false }, ...partial }, rule1124.editHoursOnlySave)

  const firm144 = { contacts: [{ id: 'C1', name: 'Sam Steele' }, { id: 'c2', name: 'Ann Steele' }, { id: 'c3', name: ' ' }] }
  call1125('subcontractorBookingPeopleWriteFields', 'two people and a contact with no name', [['c2', 'c1', 'c3'], firm144], rule1124.subcontractorBookingPeopleWriteFields)
  call1125('subcontractorBookingPeopleWriteFields', 'nobody picked', [[], firm144], rule1124.subcontractorBookingPeopleWriteFields)
  call1125('subcontractorBookingPeopleWriteFields', 'the firm is not loaded: no names', [['c1'], null], rule1124.subcontractorBookingPeopleWriteFields)
  const booked149 = { bookedContactIds: ['C1', 'c2'], bookedOperativeNames: ['Sam Steele', 'Ann Steele'] }
  call1125('subcontractorBookingPeopleWriteFields', '1.160.0: not loaded, nobody changed: nothing to write', [['c2', 'c1'], null, booked149], rule1124.subcontractorBookingPeopleWriteFields as never)
  call1125('subcontractorBookingPeopleWriteFields', '1.160.0: not loaded, one unticked: no names beside other ids', [['c2'], null, booked149], rule1124.subcontractorBookingPeopleWriteFields as never)
  const smaller149 = { contacts: [{ id: 'c1', name: 'Sam Steele' }, { id: 'c4', name: 'Di Steele' }] }
  call1125('subcontractorBookingPeopleWriteFields', '1.160.0: a contact taken off the firm, nobody changed', [['C1', 'c2'], smaller149, booked149], rule1124.subcontractorBookingPeopleWriteFields as never)
  call1125('subcontractorBookingPeopleWriteFields', '1.160.0: a contact taken off the firm keeps their name when another is added', [['C1', 'c2', 'c4'], smaller149, booked149], rule1124.subcontractorBookingPeopleWriteFields as never)
  call1125('subcontractorBookingPeopleWriteFields', '1.160.0: names stored with no ids', [[], smaller149, { bookedContactIds: [], bookedOperativeNames: ['Bob'] }], rule1124.subcontractorBookingPeopleWriteFields as never)
  call1125('subcontractorBookingPeopleWriteFields', '1.160.0: not loaded, everyone unticked', [[], null, booked149], rule1124.subcontractorBookingPeopleWriteFields as never)
  call1125('resolveSubcontractorBookingPeople', 'stored names win, each once', [{ bookedContactIds: ['c2'], bookedOperativeNames: [' Sam Steele ', 'Sam Steele', ' '] }, firm144], rule1124.resolveSubcontractorBookingPeople)
  call1125('resolveSubcontractorBookingPeople', 'no stored names: the contacts, ids without case', [{ bookedContactIds: ['C2', 'c1', 'gone'], bookedOperativeNames: [] }, firm144], rule1124.resolveSubcontractorBookingPeople)
  call1125('resolveSubcontractorBookingPeople', 'no stored names and no firm', [{ bookedContactIds: ['c1'] }, null], rule1124.resolveSubcontractorBookingPeople)
  // Owner, 26 Dec: a firm has one row of a job's week whoever it sends.
  const firm187 = { id: 'S1', name: ' Acme Electrical ', ...firm144 }
  call1125('subcontractorWeekRow', 'the people stored on the booking', [{ subcontractorId: 'S1', bookedOperativeNames: ['Dave'] }, firm187], rule1124.subcontractorWeekRow)
  call1125('subcontractorWeekRow', 'the firm id in another letter case, the people from its contacts', [{ subcontractorId: 's1', bookedContactIds: ['c2'] }, firm187], rule1124.subcontractorWeekRow)
  call1125('subcontractorWeekRow', 'the firm is not known', [{ subcontractorId: 'S9' }, null], rule1124.subcontractorWeekRow)
  call1123('subcontractorDayPeopleText', 'two bookings, each person once', [{ name: 'Acme', people: ['Dave', 'Steve'] }, { name: 'Acme', people: ['dave'] }], rule1124.subcontractorDayPeopleText)
  call1123('subcontractorDayPeopleText', 'nobody named: the firm', [{ name: 'Acme', people: [] }], rule1124.subcontractorDayPeopleText)
  // 1.146.0, Android launch P214–P216, P72, P132, P133, P247, P248, P303 and P116.
  const people146 = [
    { id: 'BOSS', firstName: 'Pat', surname: 'Hall', email: 'pat@site.test', isActive: true, passwordSet: true, role: 'manager', permissions: { manager: true } },
    { id: 'U-1', firstName: 'Ann', surname: 'Lee', email: 'ann@site.test', isActive: true, passwordSet: true, role: 'operative', permissions: { operativeMode: true }, assignedManagerUserIds: ['BOSS'], formerUserIds: ['old-ann'], tradeTypePreset: 'Plumber' },
    { id: 'u-2', firstName: 'Bo', surname: 'Fox', email: 'bo@site.test', isActive: true, passwordSet: true, role: 'operative', permissions: { operativeMode: true } },
    { id: 'u-3', firstName: 'Cy', surname: 'Orr', email: 'cy@site.test', isActive: true, passwordSet: false, role: 'operative', permissions: { operativeMode: true } },
  ]
  const rows146 = [{ id: 'OP-2', email: 'BO@site.test', isActive: true, firstName: 'Bo', lastName: 'Fox', tradeTypePreset: 'Other', tradeTypeCustom: 'Hoist driver' }]
  const book146 = {
    dayKey: '2026-12-22', timeZone: 'Europe/London', users: people146, operatives: rows146,
    bookings: [{ id: 'b1', operativeId: 'boss', date: '2026-12-22T12:00:00Z', timeSlot: 'FULL_DAY', status: 'Confirmed' }],
    managerSiteBookings: [],
    holidays: [{ id: 'h1', userId: 'OLD-ANN', startDayKey: '2026-12-22', endDayKey: '2026-12-22', dayKeyTimeZone: 'Europe/London', timeSlot: 'AM', status: 'approved' }],
    warningDetection: { includeWeekendsForUnbookedLabour: false, excludedUserIdsFromUnbookedWarnings: [] },
    payrollPolicy: rule1124.DEFAULT_PAYROLL_POLICY, bankHolidayDayKeys: ['2026-12-25'], scope: null,
  }
  call1123('bookLabourCandidates', 'nothing booked, a half-day row by a former id, a pending invite left out', book146, rule1124.bookLabourCandidates as never)
  call1123('bookLabourCandidates', 'the people named on the warning first', { ...book146, focusedUserIds: ['op-2'] }, rule1124.bookLabourCandidates as never)
  call1123('bookLabourCandidates', 'a bank holiday lists nobody', { ...book146, dayKey: '2026-12-25' }, rule1124.bookLabourCandidates as never)
  for (const [name, scope] of [['no scope', null], ['an operative', { kind: 'jobs', unbookedLabour: false, jobIds: [], personIds: [] }], ['a manager', { kind: 'jobs', unbookedLabour: true, jobIds: [], personIds: ['u-1'] }]] as const)
    call1125('warningScopeListsUnbookedLabour', name, [scope], rule1124.warningScopeListsUnbookedLabour as never)
  const day146 = (extra: Record<string, unknown>) => ({ personId: 'OLD-ANN', dayKey: '2026-12-22', status: 'Confirmed', timeSlot: 'CUSTOM_HOURS', ...extra })
  const draft146 = { dayKey: '2026-12-22', personIds: ['U-1', 'old-ann'], policy: rule1124.DEFAULT_PAYROLL_POLICY, timeZone: 'Europe/London' }
  for (const [name, input] of [
    ['nothing booked', draft146],
    ['booked to 11:00 under a former id', { ...draft146, bookings: [day146({ workStartTime: '07:30', workEndTime: '11:00' })] }],
    ['the whole day booked: one hour after it', { ...draft146, bookings: [day146({ workStartTime: '07:30', workEndTime: '16:00' })] }],
    ['a night shift from the day before', { ...draft146, bookings: [day146({ dayKey: '2026-12-21', workStartTime: '22:00', workEndTime: '09:00' })] }],
    ['a half-day row opens on its gap', { ...draft146, leaveCoverHours: { start: '11:45', end: '16:00' } }],
    ['a Saturday has no Full day button', { ...draft146, dayKey: '2026-12-19' }],
    ['the person set 07:00 to 18:00, no break', { ...draft146, draft: { start: '07:00', end: '18:00', isBreakRemoved: true } }],
  ] as const) call1123('bookLabourOperativeDraft', name, input, rule1124.bookLabourOperativeDraft as never)
  for (const person of [people146[0], people146[1], { id: 'a', adminAccess: true, role: 'admin' }, null]) call1125('personRoleChips', String(person?.id ?? 'nobody'), [person], rule1124.personRoleChips as never)

  const role146 = (kind: string) => ({ isSuperAdmin: false, isAdmin: kind === 'admin', isManager: kind === 'manager', isOperativeMode: kind === 'operative' })
  const roster146 = [
    { id: 'BOSS', email: 'pat@site.test', isActive: true, passwordSet: true, role: role146('manager') },
    { id: 'ADM', email: 'adm@site.test', isActive: true, passwordSet: true, role: role146('admin') },
    { id: 'U-1', email: 'ann@site.test', isActive: true, passwordSet: true, role: role146('operative'), assignedManagerUserIds: ['BOSS'], formerUserIds: ['old-ann'], firstName: 'Ann', surname: 'Lee', employmentType: 'paye' },
  ]
  const ot146 = { id: 'b9', collection: 'bookings', personId: 'old-ann', dayKey: '2026-12-22', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:00', status: 'Confirmed', jobNumber: 'C1' }
  const review146 = { userId: 'U-1', bookingId: 'b9', collection: 'bookings', decision: 'approved', fingerprint: rule1124.overtimeBookingFingerprint(ot146 as never), requestId: 'R1' }
  const reopen146 = { organizationId: 'org', before: ot146, after: { ...ot146, workEndTime: '19:00' }, organization: { countryCode: 'GB', payrollTimePolicy: rule1124.DEFAULT_PAYROLL_POLICY }, timeZone: 'Europe/London', roster: roster146, operatives: [], actorUserId: 'ADM', reviews: [review146], requests: [] }
  call1123('overtimeReopenedNotifications', 'a returned line changed: the person and their line manager', reopen146, rule1124.overtimeReopenedNotifications as never)
  call1123('overtimeReopenedNotifications', 'the line manager changed it: the person only', { ...reopen146, actorUserId: 'BOSS' }, rule1124.overtimeReopenedNotifications as never)
  call1123('overtimeReopenedNotifications', 'unchanged: nobody', { ...reopen146, after: ot146 }, rule1124.overtimeReopenedNotifications as never)

  const ms146 = 1766404800000
  const stored146 = {
    id: 'V1', orgId: 'org', parentType: 'project', parentId: 'P1', parentName: 'Dock Road', origin: 'app', voNumber: 'VO-001', sequence: 1, status: 'open', heading: 'Extra sockets', description: 'Level 2',
    labour: [{ id: 'l1', trade: 'Electrician', hours: 8 }, { id: 'l2', trade: 'Plumber', hours: 8, operatives: 2, hoursEach: 4 }],
    materials: [{ id: 'm1', name: 'Cable', quantity: '100m' }, { id: 'm2', name: 'Clips', quantity: '4no', quantityValue: 4, unit: 'no' }],
    evidence: [{ id: 'e1', fileName: 'a.jpg', contentType: 'image/jpeg', sizeBytes: 9, storagePath: 'organizations/org/x/a.jpg', downloadURL: '', uploadedByUid: 'BOSS', uploadedAt: ms146 }],
    createdByUid: 'BOSS', createdByName: 'Pat Hall', createdAt: ms146, updatedByUid: 'BOSS', updatedAt: ms146, statusHistory: [{ status: 'open', byUid: 'BOSS', byName: 'Pat Hall', at: ms146 }], numberHistory: [],
  }
  const row146 = rule1124.variationSaveRow('V1', stored146, { nowMs: ms146 })!
  const actor146 = { uid: 'ADM', name: 'Adi Min' }
  call1125('variationSaveRow', 'a stored variation, crew and quantity only where stored', ['V1', stored146, { nowMs: ms146 }], rule1124.variationSaveRow as never)
  call1125('variationFields', 'the whole document', [row146], rule1124.variationFields as never)
  call1125('variationEditFields', 'a new heading writes the heading alone', [row146, { ...row146, heading: 'More sockets' }], rule1124.variationEditFields as never)
  const now146 = {
    ...stored146,
    labour: [...stored146.labour, { trade: 'Roofer', hours: 5 }],
    materials: [{ id: 'm1', name: 'Cable', quantity: '90m' }, stored146.materials[1]],
    customLines: [{ id: 'c1', name: 'Skip', description: '', quantity: 1, cost: 200 }],
  }
  const edited146 = {
    ...row146,
    labour: [{ ...row146.labour[1], operatives: 3, hours: 12 }, { id: 'l9', trade: 'Painter', hours: 7, operatives: 1, hoursEach: 7 }],
    materials: [...row146.materials, { id: 'm9', name: 'Paint', quantity: '2no', quantityValue: 2, unit: 'no' }],
    customLines: [{ id: 'c9', name: 'Lift', description: '', quantity: 1, cost: 90 }],
  } as never
  call1125('variationEditFields', 'lines laid over the stored ones, the totals with them', [row146, edited146, now146], rule1124.variationEditFields as never)
  call1125('variationLogEntryFields', 'the log entry says the same', [row146, edited146, now146], rule1124.variationLogEntryFields as never)
  const submitted146 = rule1124.variationRowWithStatus(row146, { status: 'submitted', actor: actor146, nowMs: ms146 + 1000 })
  for (const [name, row, status] of [['submitted', row146, 'submitted'], ['closed', row146, 'closed'], ['reopened keeps the date sent', submitted146, 'open']] as const)
    call1125('variationStatusChangeFields', name, [row, { status, actor: actor146, nowMs: ms146 + 2000 }], rule1124.variationStatusChangeFields as never)
  const existing146 = [{ id: 'V1', voNumber: 'VO-001', sequence: 1 }, { id: 'V2', voNumber: 'VO-005', sequence: 4, numberHistory: [{ from: 'VO-002', to: 'VO-005' }] }]
  for (const [name, typed] of [['blank', ' '], ['free', ' VO-007 '], ['held before by another', 'vo-002']] as const) call1125('newVariationNumberChoice', name, [typed, existing146], rule1124.newVariationNumberChoice as never)
  const new146 = { id: 'V9', organizationId: 'org', parentType: 'smallWork', parentId: 'S1', parentName: 'Flat 2', origin: 'tracker', heading: ' Doors ', description: '', existing: existing146, tracker: { prefix: 'VO-', padding: 3 }, actor: actor146, nowMs: ms146 }
  call1123('newVariationRow', 'the tracker quick add: next number, after the last place', new146, rule1124.newVariationRow as never)
  call1123('newVariationRow', 'a number already used is refused', { ...new146, voNumber: 'VO-005' }, rule1124.newVariationRow as never)
  const set146 = { voNumber: 'VO-003', sequence: 2, numberHistory: [{ from: 'VO-001', to: 'VO-003', at: ms146, byUid: 'ADM' }] }
  const copies146 = { variationId: 'V1', stored: stored146, set: set146, item: { ...stored146, recordType: 'variationItem' }, actorUserId: 'ADM', atMs: ms146 }
  call1123('variationRenumberCopyWrites', 'both copies take the new number', copies146, rule1124.variationRenumberCopyWrites as never)
  call1123('variationRenumberCopyWrites', 'no item copy: the log only', { ...copies146, item: null }, rule1124.variationRenumberCopyWrites as never)
  const log146 = { items: [{ id: 'v0', voNumber: 'VO-000', createdAt: { seconds: 1766404800, nanoseconds: 0 } }, { id: 'v1', voNumber: 'VO-001', note: 'kept' }] }
  call1125('variationLogSave', 'laid over its stored entry; the other entry’s date named', [log146, rule1124.variationLogEntryFields(row146, { ...row146, heading: 'More sockets' }), { parentId: 'P1', parentType: 'project', organizationId: 'org' }], rule1124.variationLogSave as never)
  const notice146 = { organizationId: 'org', roster: roster146, jobManagerUserIds: ['BOSS'], actorUserId: 'ADM' }
  call1123('variationAddedNotices', 'the job manager, never the actor', { ...notice146, variation: row146 }, rule1124.variationAddedNotices as never)
  call1123('variationAddedNotices', 'from the tracker, on a small works job', { ...notice146, actorUserId: 'BOSS', variation: { id: 'V9', voNumber: 'VO-006', origin: 'tracker', parentName: 'Flat 2', parentType: 'smallWork' } }, rule1124.variationAddedNotices as never)
  call1123('variationRenumberedNotices', 'named job', { ...notice146, parentId: 'P1', parentName: 'Dock Road', actorName: 'Adi Min' }, rule1124.variationRenumberedNotices as never)
  call1123('variationRenumberedNotices', 'no job name', { ...notice146, parentId: 'P1', parentName: '', actorName: 'Adi Min' }, rule1124.variationRenumberedNotices as never)
  for (const [name, before, after] of [
    ['Other with no name', { tradeTypePreset: 'Plumber' }, { tradeTypePreset: 'Other', tradeTypeCustom: ' ' }],
    ['cleared', { tradeTypePreset: 'Plumber' }, { tradeTypePreset: null }],
    ['stored incomplete and untouched', { tradeTypePreset: 'Other' }, { tradeTypePreset: 'Other', tradeTypeCustom: '' }],
    ['complete', {}, { tradeTypePreset: 'Other', tradeTypeCustom: 'Hoist driver' }],
  ] as const) call1125('editUserTradeError', name, [before, after], rule1124.editUserTradeError as never)
  const runs146 = { ...rule1124.DEFAULT_INVOICING, paymentRunMode: 'recurring_timeframe', paymentDateMode: 'recurring_date', recurringPaymentDay: 'friday', paymentDates: [], paymentRunDateRanges: [], timesheetSubmission: [] } as typeof rule1124.DEFAULT_INVOICING
  for (const mode of ['date_ranges', 'recurring_timeframe'] as const) call1125('paymentRunSettingsAfterModeChange', `a set period to ${mode}`, [runs146, mode], rule1124.paymentRunSettingsAfterModeChange as never)
  call1125('paymentRunSettingsAfterModeChange', 'two date ranges to a set period', [rule1124.paymentRunSettingsAfterModeChange(runs146, 'date_ranges').saved, 'recurring_timeframe'], rule1124.paymentRunSettingsAfterModeChange as never)
  // 1.147.0 (P79, P402–P405, P150, P282, P285): the material send sheet, a phone's offline retries, Edit user, Add user.
  for (const [name, email] of [['  Pat Hall ', ' Pat@Site.test '], ['', 'pat@site.test'], ['Pat', 'pat.site.test'], ['Pat', '']] as const) {
    call1125('materialOneOffRecipient', `${name || 'no name'} / ${email || 'no email'}`, [name, email], rule1124.materialOneOffRecipient as never)
    call1125('materialOneOffNeedsName', `${name || 'no name'} / ${email || 'no email'}`, [name, email], rule1124.materialOneOffNeedsName as never)
  }
  call1125('materialRecipientEmailKey', 'spaces and case', [' Pat@Site.TEST '], rule1124.materialRecipientEmailKey as never)
  call1125('materialRecipientEmailKey', 'none', [null], rule1124.materialRecipientEmailKey as never)
  call1125('materialRecipientAdded', 'the same address in another case', [[{ email: 'pat@site.test' }], 'PAT@site.test '], rule1124.materialRecipientAdded as never)
  call1125('materialRecipientAdded', 'blank is never added', [[{ email: '' }], ' '], rule1124.materialRecipientAdded as never)
  const listed149 = [{ id: '1', name: 'Pat Hal', email: 'pat@site.test' }, { id: '2', name: 'Bo', email: 'bo@site.test' }, { id: '3', name: 'Cy', email: 'cy@site.test' }]
  call1125('materialOneOffRecipientsWith', '1.160.0: the same address typed again replaces the row', [listed149, { id: '9', name: 'Pat Hall', email: 'PAT@site.test' }], rule1124.materialOneOffRecipientsWith as never)
  call1125('materialOneOffRecipientsWith', '1.160.0: a fourth address', [listed149, { id: '4', name: 'Di', email: 'di@site.test' }], rule1124.materialOneOffRecipientsWith as never)
  call1125('materialOneOffRecipientsWith', '1.160.0: a fourth address that is a saved contact', [listed149, { id: '4', name: 'Di', email: 'DI@site.test' }, { savedContactEmails: ['di@site.test'], senderEmail: 'me@site.test' }], rule1124.materialOneOffRecipientsWith as never)
  call1125('materialOneOffRecipientsWith', '1.160.0: nothing typed', [listed149, null], rule1124.materialOneOffRecipientsWith as never)
  for (const [name, line] of [
    ['two 50 m drums', { quantity: 2, unit: 'Drum', orderUnit: 'Drum', contentAmount: 50, contentMeasure: 'm', quantityText: '2no 50m drums' }],
    ['12.5 metres', { quantity: 12.5, unit: 'Length', orderUnit: 'Metre', quantityText: '12.5m' }],
    ['150 mm lengths', { quantity: 4, unit: 'Length', orderUnit: 'Length', contentAmount: 150, contentMeasure: 'mm' }],
    ['boxes of 100: no length', { quantity: 2, unit: 'Box', orderUnit: 'Box', contentAmount: 100, contentMeasure: 'pcs' }],
  ] as const) call1125('materialSendLineQuantityFields', name, [line], rule1124.materialSendLineQuantityFields as never)
  const send147 = {
    id: 'S1', projectId: 'P1', requestType: 'order', sentAt: ms146, sentBy: 'Pat Hall', materialsDate: ms146 + 1000, deliveryRequiredAt: ms146 + 2000,
    recipients: [{ name: 'Sam', email: 'sam@w.test', wholesalerName: 'W Ltd' }],
    lines: [{ materialId: 'M1', name: 'Cable', quantity: 2, unit: 'Drum', orderUnit: 'Drum', contentAmount: 50, contentMeasure: 'm', lengthDisplay: '50 m' }],
  }
  call1123('materialSendRecordCreateDocument', 'an order', send147, rule1124.materialSendRecordCreateDocument as never)
  call1123('materialSendRecordCreateDocument', 'a quote has no delivery time', { ...send147, requestType: 'quote' }, rule1124.materialSendRecordCreateDocument as never)
  call1123('materialSendRecordCreateDocument', 'no instant: nothing to write', { ...send147, sentAt: null }, rule1124.materialSendRecordCreateDocument as never)
  for (const [name, args] of [
    ['a quote on a draft line', ['draft', 'quote', ms146]], ['a quote never moves an ordered line back', ['ordered', 'quote', ms146]], ['an order', ['sentForQuote', 'order', ms146]],
  ] as const) call1125('materialSendStatusUpdate', name, [...args], rule1124.materialSendStatusUpdate as never)
  for (const message of ['Missing or insufficient permissions.', 'PERMISSION-DENIED', 'Job not found.']) call1125('materialSendFailureMessage', message, [message], rule1124.materialSendFailureMessage as never)
  for (const [name, input] of [
    ['dropped: first retry', { failure: 'connection', isOnline: true, retriesSoFar: 0, hasRequestId: true }],
    ['dropped: second retry', { failure: 'connection', isOnline: true, retriesSoFar: 1, hasRequestId: true }],
    ['dropped: stop after two', { failure: 'connection', isOnline: true, retriesSoFar: 2, hasRequestId: true }],
    ['not confirmed: one retry', { failure: 'unconfirmed', isOnline: true, retriesSoFar: 0, hasRequestId: true }],
    ['not confirmed twice', { failure: 'unconfirmed', isOnline: true, retriesSoFar: 1, hasRequestId: true }],
    ['no request id: never sent again', { failure: 'connection', isOnline: true, retriesSoFar: 0, hasRequestId: false }],
    ['offline', { failure: 'connection', isOnline: false, retriesSoFar: 0, hasRequestId: true }],
    ['still sending', { failure: 'stillSending', isOnline: true, retriesSoFar: 0, hasRequestId: true }],
    ['refused', { failure: 'refused', isOnline: true, retriesSoFar: 0, hasRequestId: true }],
  ] as const) call1123('materialSendRetryStep', name, input, rule1124.materialSendRetryStep as never)
  for (const pass of [0, 1, 2, 3, 9]) call1125('offlineRetryDelaySeconds', `pass ${pass}`, [pass], rule1124.offlineRetryDelaySeconds as never)
  for (const level of ['admin', 'manager', 'operative', null]) call1125('inviteNeedsTrade', String(level), [level], rule1124.inviteNeedsTrade as never)
  for (const level of ['admin', 'manager', 'operative']) call1125('inviteTradeFields', `1.160.0: ${level}`, [level, { tradeTypePreset: 'Other', tradeTypeCustom: ' Tiler ' }], rule1124.inviteTradeFields as never)
  const boss147 = { id: 'boss', role: 'admin', adminAccess: true }
  for (const [name, args] of [
    ['the creator with nothing stored', [boss147, { id: 'FOUNDER', role: 'manager' }, { creatorUserId: 'founder' }]],
    ['marked Super Admin, no viewer', [null, { id: 's', role: 'admin', isSuperAdmin: true }, {}]],
    ['an ordinary admin', [boss147, { id: 'b', role: 'admin', adminAccess: true }, { creatorUserId: 'founder' }]],
  ] as const) call1125('editUserAccess', `Super Admin card: ${name}`, [...args], rule1124.editUserAccess as never)
  // P166, P21, P26 item 37: Warnings' leave rows and an operative's deadlines.
  out.push(...leaveRowsAndDeadlineCases())
  // P561 to P568, P596 (c): Clients, Job types and a variation's job name.
  out.push(...clientCases())
  // Two people saving one task, sub contractor or wholesaler; an edit of a person of another company.
  out.push(...twoPeopleSaveCases())
  // P470: the toolbox talk library and issuing a talk.
  out.push(...toolboxTalkCases())
  // A job's deadline list.
  out.push(...deadlineListCases())

  // Android P73, P157, P63, P64.
  const people52 = [
    { id: 'U-1', email: 'ann@site.test', employmentType: 'paye', formerUserIds: ['old-ann'] },
    { id: 'U-2', email: 'bo@site.test', employmentType: 'self_employed', employmentTypeTransitionFrom: 'paye', employmentTypeEffectiveAt: '2026-11-18T00:00:00Z' },
    { id: 'U-3', email: 'cy@site.test' },
  ]
  const paye52 = { users: people52, operatives: [{ id: 'OP-2', email: 'BO@site.test' }], dayKey: '2026-11-17', timeZone: 'Europe/London' }
  for (const [name, operativeId, dayKey] of [
    ['PAYE, booked under a former id', 'OLD-ANN', '2026-11-17'],
    ['an Operatives row, PAYE until tomorrow', 'op-2', '2026-11-17'],
    ['the same row on the day of the change', 'op-2', '2026-11-18'],
    ['no employment type to read', 'U-3', '2026-11-17'],
    ['nobody matches', 'gone', '2026-11-17'],
    ['a day that does not exist', 'U-1', '2026-02-31'],
  ] as const) call1123('bookingPersonIsPayeOnDay', name, { ...paye52, booking: { operativeId }, dayKey }, rule1124.bookingPersonIsPayeOnDay as never)

  const site52 = (id: string, extra: Record<string, unknown> = {}) => ({
    id, operativeId: `op-${id}`, projectId: 'JOB-1', date: '2026-11-17T00:00:00Z', status: 'Confirmed', timeSlot: 'FULL_DAY', ...extra,
  })
  const manager52 = (id: string, extra: Record<string, unknown> = {}) => ({
    id, userId: 'pat', locationType: 'project', locationId: 'JOB-1', date: '2026-11-17T00:00:00Z', timeSlot: 'AM', ...extra,
  })
  const firm52 = (id: string, extra: Record<string, unknown> = {}) => ({
    id, subcontractorId: `firm-${id}`, projectId: 'JOB-1', date: '2026-11-17T00:00:00Z', status: 'Confirmed', timeSlot: 'FULL_DAY', ...extra,
  })
  const list52 = { dayKeys: ['2026-11-17'], jobId: 'job-1', settings: { payrollPolicy: rule1124.DEFAULT_PAYROLL_POLICY }, timeZone: 'Europe/London' }
  const late52 = { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:15' }
  for (const [name, input] of [
    ['managers, a group of two, single bookings, then firms', {
      ...list52,
      bookings: [
        site52('B9'),
        site52('B2', { bookingGroupId: 'G-2', timeSlot: 'PM' }),
        site52('b1', { bookingGroupId: 'g-2', timeSlot: 'AM' }),
        site52('B0', { bookingGroupId: 'G-1' }),
        site52('B5', { timeSlot: 'CUSTOM_HOURS', workStartTime: '06:00', workEndTime: '09:00', isBreakRemoved: true }),
      ],
      managerSiteBookings: [manager52('M2', { timeSlot: 'PM' }), manager52('M1', { locationType: 'small_work' }), manager52('M3', { locationType: 'office' })],
      subcontractorBookings: [firm52('S2'), firm52('S1', { timeSlot: 'AM' })],
    }],
    ['a firm past the working day: start to finish only, not in the overtime', { ...list52, bookings: [site52('B1', late52)], subcontractorBookings: [firm52('S1', late52)] }],
    ['a week with today, a Sunday paid every hour, and nothing booked', {
      ...list52,
      dayKeys: ['2026-11-21', '2026-11-22'],
      todayKey: '2026-11-21',
      settings: { payrollPolicy: { ...rule1124.DEFAULT_PAYROLL_POLICY, sunday: { ...rule1124.DEFAULT_PAYROLL_POLICY.sunday, sameAsSaturday: false, allHoursAtMultiplierMode: true, allHoursMultiplier: 2 } } },
      bookings: [site52('B1', { ...late52, date: '2026-11-22T00:00:00Z' })],
    }],
    ['a night shift, and a booking at its own rate, by epoch ms', {
      ...list52,
      bookings: [
        site52('B1', { date: null, dateMs: 1794873600000, timeSlot: 'CUSTOM_HOURS', workStartTime: '22:00', workEndTime: '02:00' }),
        site52('B2', { ...late52, otMultiplierOverride: 2 }),
      ],
    }],
    ['another job, cancelled bookings', { ...list52, bookings: [site52('B1', { projectId: 'other' }), site52('B2', { status: 'Cancelled' })], managerSiteBookings: [manager52('M1', { status: 'Cancelled' })] }],
  ] as const) call1123('jobScheduleDayList', name, input, rule1124.jobScheduleDayList as never)
  call1123('bookingLeaveGroupWriteFields', 'in a group', { id: 'B1', bookingGroupId: 'G-1' }, rule1124.bookingLeaveGroupWriteFields as never)
  call1123('bookingLeaveGroupWriteFields', 'in no group', { id: 'B1', bookingGroupId: null }, rule1124.bookingLeaveGroupWriteFields as never)

  const entry52 = (bookingId: string, startMinutes: number, endMinutes: number, extra: Record<string, unknown> = {}) => ({
    bookingId, jobNumber: 'J-1042', siteName: 'Station Road', locationLabel: 'J-1042 Station Road', timeLabel: '', startMinutes, endMinutes, hoursLabel: '', ...extra,
  })
  const entries52 = [entry52('A', 450, 600), entry52('B', 450, 960, { jobNumber: 'J-2', siteName: '' })]
  const office52 = entry52('C', 540, 1020, { managerBookingId: 'mC', jobNumber: undefined, siteName: undefined, locationLabel: 'Office' })
  const allDay52 = entry52('D', 0, 1440, { timeLabel: 'Full day' })
  for (const [name, entry] of [['a job', entries52[0]], ['an office booking', office52], ['the whole day', allDay52]] as const) {
    call1123('clashEntryTitle', name, entry, rule1124.clashEntryTitle as never)
    call1123('clashEntryTimeText', name, entry, rule1124.clashEntryTimeText as never)
    call1123('clashEntryIsAllDay', name, entry, rule1124.clashEntryIsAllDay as never)
    call1125('clashEntryInterval', name, [entry, rule1124.CLASH_FULL_DAY_WINDOW], rule1124.clashEntryInterval as never)
  }
  for (const minutes of [0, 15, 60, 150, 510]) call1125('clashDurationText', String(minutes), [minutes], rule1124.clashDurationText as never)
  for (const count of [2, 3, 12]) call1125('clashPlacesWord', String(count), [count], rule1124.clashPlacesWord as never)
  for (const [name, entries] of [['two bookings', entries52], ['three at once', [...entries52, office52]], ['no overlap', [entries52[0], entry52('E', 600, 700)]]] as const) {
    const analysis = rule1124.clashOverlapAnalysis(entries as never)
    call1125('clashOverlapAnalysis', name, [entries], rule1124.clashOverlapAnalysis as never)
    call1125('clashEntryOverlapMinutes', name, [entries[1], rule1124.CLASH_FULL_DAY_WINDOW, analysis], rule1124.clashEntryOverlapMinutes as never)
  }
  for (const hours of [8, 3.5, 2.27]) call1125('warningHoursText', String(hours), [hours], rule1124.warningHoursText as never)
  for (const day of ['2026-11-17', '']) call1125('warningDismissDayText', day || 'blank', [day], rule1124.warningDismissDayText as never)
  call1125('uniqueResolutionKeys', 'once each without case', [['K1', ' k1 ', '', null, 'K2']], rule1124.uniqueResolutionKeys as never)
  for (const args of [['operativeClash', 'admin'], ['managerClash', 'manager'], ['managerClash', 'admin'], ['managerClash']]) call1125('clashWarningTitle', args.join(' '), args, rule1124.clashWarningTitle as never)
  const clash52 = { personName: 'Pat Lee', dayKey: '2026-11-17', entries: entries52, resolutionKey: 'booking-pair-A-B', pairs: [{ bookingAId: 'A', bookingBId: 'B' }] }
  const cards52 = [
    ['an operative clash', { ...clash52, kind: 'operativeClash' }],
    ['a manager clash, three at once', { ...clash52, kind: 'managerClash', personLevel: 'manager', entries: [...entries52, office52], pairs: null }],
    ['an admin clash', { ...clash52, kind: 'managerClash', personLevel: 'admin', pairs: null }],
    ['unbooked people', { kind: 'unbooked', dayKey: '2026-11-17', people: [{ id: 'k1', operativeName: 'Ann Lee', missingHours: 8 }, { id: 'k2', operativeName: 'Bo Fox', missingHours: 3.5 }] }],
    ['a half day unbooked', { kind: 'leave', row: { id: 'L1', kind: 'leave_cover', title: rule1124.LEAVE_COVER_WARNING_TITLE, personName: 'Ann Lee', dayKey: '2026-11-17', leaveLabel: 'AM', leaveSlot: 'AM', message: 'The PM is not booked.', clashes: [], workingWindow: { start: 705, end: 960 }, missing: [{ start: 705, end: 720 }, { start: 750, end: 960 }], missingHours: 4 } }],
    ['booked during leave', { kind: 'leave', row: { id: 'L2', kind: 'leave_clash', title: rule1124.LEAVE_CLASH_WARNING_TITLE, personName: 'Ann Lee', dayKey: '2026-11-17', leaveLabel: 'Full day', leaveSlot: 'FULL DAY', message: 'Ann Lee is booked during annual leave.', clashes: [{ label: 'J-1042', start: 450, end: 960, overlapStart: 450, overlapEnd: 960 }], workingWindow: null, missing: [], missingHours: 0 } }],
    ['materials', { kind: 'materials', row: { id: 'materials-P1-2026-11-18', title: 'Material order not placed', projectLabel: 'J-1042 Station Road', message: 'No materials ordered.' } }],
    ['an unverified operative', { kind: 'unverified', row: { id: 'unverified-1', message: 'Sam has not verified their account' } }],
  ] as const
  for (const [name, input] of cards52) {
    call1123('warningCard', name, input, rule1124.warningCard as never)
    call1123('warningDismissRequest', name, input, rule1124.warningDismissRequest as never)
  }
  for (const daysUntilExpiry of [-3, 12]) call1123('warningCard', `a qualification, ${daysUntilExpiry} days`, { kind: 'qualification', row: { title: 'Qualification', message: 'CSCS', daysUntilExpiry } }, rule1124.warningCard as never)
  call1123('clashDismissKeys', 'a cluster of three bookings', { resolutionKey: 'G', pairs: [{ bookingAId: 'A', bookingBId: 'B' }, { bookingAId: 'b', bookingBId: 'a' }, { bookingAId: 'B', bookingBId: 'C' }] }, rule1124.clashDismissKeys as never)
  const dismiss52 = { keys: ['K1', 'K2'], dismissedByUserId: 'ADM', platform: 'android' }
  for (const [name, input] of [
    ['one already approved stays approved', { ...dismiss52, resolvedKeys: ['k1'] }],
    ['one key in two letter cases', { ...dismiss52, keys: ['K1', 'k1'] }],
    ['a pair approved in the older order stays approved', { ...dismiss52, keys: ['a1|B2'], resolvedKeys: ['B2|a1'] }],
    ['a key that cannot be a document id: nothing', { ...dismiss52, keys: ['K1', 'a/b'] }],
  ] as const) call1123('warningDismissWrites', name, input, rule1124.warningDismissWrites as never)
  const expired52 = { operativeId: 'OP-1', qualificationId: 'Q-1', expiryDayKey: '2026-11-01', dismissedByUserId: 'ADM', platform: 'android' }
  call1123('qualificationDismissWriteFields', 'an expired qualification', expired52, rule1124.qualificationDismissWriteFields as never)
  call1123('qualificationDismissWriteFields', 'no expiry day', { ...expired52, expiryDayKey: '' }, rule1124.qualificationDismissWriteFields as never)
  for (const [name, input] of [cards52[2], cards52[3]] as const)
    call1123('warningRemovedNotice', name, { actorName: 'Adi Min', request: rule1124.warningDismissRequest(input as never) }, rule1124.warningRemovedNotice as never)
  for (const [name, label, keys] of [
    ['an admin clash of two bookings', 'Admin booking clash', ['A|B']],
    ['the clash has grown: another key', 'Operative booking clash', ['A|B', 'A|C', 'B|C']],
    ['no key: no dedupe key', undefined, []],
  ] as const)
    call1123('warningRemovedNotice', name, { actorName: 'Adi Min', request: { kind: 'operativeClash', detail: 'Pat Lee', label, keys } }, rule1124.warningRemovedNotice as never)
  call1125('unbookedWarningDays', 'two days', [[
    { id: 'k3', dayKey: '2026-11-18', operativeName: 'Bo Fox', missingHours: 8 },
    { id: 'k2', dayKey: '2026-11-17', operativeName: 'Bo Fox', missingHours: 8 },
    { id: 'k1', dayKey: '2026-11-17', operativeName: 'Ann Lee', missingHours: 3.5 },
  ]], rule1124.unbookedWarningDays as never)
  // 1.152.0 (P482, P20, P500): the annual leave lists as the phones lay them out, Team, and the leave notices.
  const lv = (id: string, startDayKey: string, endDayKey: string | null, status = 'approved', extra: object = {}) => ({ id, startDayKey, endDayKey, status, timeSlot: 'FULL DAY', ...extra })
  const lv148 = [
    lv('over', '2026-12-04', '2026-12-07'),
    lv('running', '2026-12-05', '2026-12-08'),
    lv('a', '2026-12-08', '2026-12-09'),
    lv('b', '2026-12-10', '2026-12-10'),
    lv('am1', '2026-12-16', '2026-12-16', 'pending', { timeSlot: 'AM' }),
    lv('am2', '2026-12-17', '2026-12-17', 'pending', { timeSlot: 'morning' }),
    lv('asked', '2026-12-23', '2026-12-29', 'approved', { cancellationRequestedAt: 1765188000000 }),
    lv('declined', '2026-12-29', '2026-12-29', 'rejected', { decisionNote: ' Too busy ' }),
    lv('new-year', '2026-12-31', '2027-01-01'),
  ]
  for (const selfBooks of [false, true]) {
    call1123('leavePhoneLists', selfBooks ? 'books their own leave, bank holidays out' : 'asks for leave', { records: lv148, todayDayKey: '2026-12-08', timeZone: zone, selfBooks, ...(selfBooks ? { nonWorkingDayKeys: ['2026-12-25', '2026-12-28', '2027-01-01'] } : {}) }, rule1124.leavePhoneLists)
  }
  call1123('leavePhoneLists', 'no leave', { records: [], todayDayKey: '2026-12-08', timeZone: zone, selfBooks: false }, rule1124.leavePhoneLists)
  call1123('leavePersonPageLists', 'booked, pending and upcoming booked', { records: lv148, todayDayKey: '2026-12-08', timeZone: zone }, rule1124.leavePersonPageLists)
  call1123('teamLeaveHero', 'a team of eight', { awayTodayCount: 2, soonCount: 3, requestsWaiting: 1, peopleCount: 8, takenDays: [10.5, null, 4], leaveYearLabel: 'Apr 2026 – Mar 2027' }, rule1124.teamLeaveHero)
  call1123('teamLeaveHero', 'nobody', { awayTodayCount: 0, soonCount: 0, requestsWaiting: 0, peopleCount: 0, takenDays: [] }, rule1124.teamLeaveHero)
  for (const [name, extra] of [['a request', {}], ['a cancellation gives the days back', { cancellationRequested: true, days: 0.5 }], ['no allowance', { hasAllowance: false }], ['not loaded', { remaining: null }]] as const) {
    call1123('leaveRemainingAfterText', name, { hasAllowance: true, remaining: 12, allowance: 25, days: 2, cancellationRequested: false, ...extra }, rule1124.leaveRemainingAfterText)
  }
  const teamUser = { firstName: 'Sam', surname: 'Lee', email: 'sam@x.test', role: 'operative', permissions: { operativeMode: true, adminAccess: false, manager: false } }
  for (const [name, input] of [
    ['an operative with a row', { user: teamUser, operative: { firstName: 'Samuel', lastName: 'Lee', email: 'sam@x.test', tradeTypePreset: 'Electrician' } }],
    ['a manager', { user: { ...teamUser, role: 'manager', permissions: { operativeMode: false, adminAccess: false, manager: true } } }],
    ['no app login', { user: { ...teamUser, email: '', ghost: true, tradeTypeCustom: 'Rigger' } }],
    ['a list row with no account', { operative: { firstName: 'Jo', lastName: 'Bell', email: '' } }],
  ] as const) call1123('annualLeaveTeamPersonRow', name, input, rule1124.annualLeaveTeamPersonRow)
  const notice148 = { holidayId: 'h-1', recipientUserId: 'u-1', startDayKey: '2026-12-08', endDayKey: '2026-12-10', timeSlot: 'AM' }
  for (const [name, person] of [['a name', { firstName: 'Pat', surname: 'Lee', email: 'pat@x.test' }], ['no name: the email', { firstName: ' ', email: 'pat@x.test' }], ['nothing saved', {}]] as const) {
    call1123('holidayBookedForYouNotice', `1.152.0 by record, ${name}`, { ...notice148, bookedBy: person }, rule1124.holidayBookedForYouNotice)
    call1123('holidayCancelledByManagerNotice', `1.152.0 by record, ${name}`, { ...notice148, manager: person }, rule1124.holidayCancelledByManagerNotice)
    call1123('holidayDecisionNotice', `1.152.0 by record, ${name}`, { ...notice148, kind: 'declined', decidedBy: person }, rule1124.holidayDecisionNotice)
  }
  const leaveRoster148 = [{ id: 'u-1', email: 'a@x.test' }, { id: 'mgr', email: 'm@x.test' }]
  call1125('holidayDecisionRecipients', '1.152.0 a list row with no account: nobody', ['op-row-9', 'mgr', leaveRoster148], rule1124.holidayDecisionRecipients as never)
  // 1.152.0 (P360, P472): the toolbox talks a person is asked to sign, scheduled talks and reminding.
  const talks148 = [
    { id: 'TBT-ELE-004', title: 'TBT-ELE-004', trades: ['Electrical'] },
    { id: 'up-1', title: 'Untitled', fileURL: 'https://x.test/o/organizations%2Fo%2FSite_induction.pdf?alt=media', isGeneral: true },
  ]
  const libraryTalks148 = [{ id: 'TBT-ELE-004', title: 'Safe Isolation', trades: ['Electrical'] }]
  const rams148 = [{ id: 'rams-1', title: 'Roof RAMS', trade: 'Roofing' }]
  const ms = (iso: string) => Date.parse(iso)
  const issue148 = (id: string, extra: object = {}) => ({ id, talkId: 'TBT-ELE-004', status: 'awaiting', weekCommencingMs: ms('2026-12-14T00:00:00Z'), issuedAtMs: ms('2026-12-14T09:00:00Z'), recipientUserIds: ['u-1', 'u-2'], ...extra })
  const sig148 = (issueId: string, userId: string, status = 'pending') => ({ id: `${issueId}-${userId}`, issueId, userId, status })
  const signing148 = {
    issues: [
      issue148('this-week'),
      issue148('rams', { talkId: '', ramsDocumentId: 'rams-1', issuedAtMs: ms('2026-12-15T23:30:00Z') }),
      issue148('last-week', { weekCommencingMs: ms('2026-12-07T00:00:00Z'), issuedAtMs: ms('2026-12-07T09:00:00Z') }),
      issue148('signed', { talkId: 'up-1', weekCommencingMs: ms('2026-10-19T00:00:00+01:00'), issuedAtMs: ms('2026-10-19T09:00:00Z') }),
      issue148('scheduled', { status: 'scheduled', publishAtMs: ms('2026-12-17T08:00:00Z') }),
      { id: 'no-week', talkId: 'gone' },
    ],
    signatures: [sig148('this-week', 'U-1'), sig148('this-week', 'u-2', 'signed'), sig148('rams', 'old-u-1'), sig148('last-week', 'u-1'), sig148('signed', 'u-1', 'signed'), sig148('scheduled', 'u-1'), sig148('no-week', 'u-1')],
    talks: talks148, libraryTalks: libraryTalks148, ramsDocuments: rams148, personIds: ['u-1', 'old-u-1'], nowMs: ms('2026-12-16T12:00:00Z'), timeZone: zone,
  }
  call1123('toolboxTalksToSign', 'newest week, a former id, RAMS, scheduled never listed', signing148, rule1124.toolboxTalksToSign)
  call1123('toolboxTalksToSign', 'an older week', { ...signing148, weekDayKey: '2026-10-19' }, rule1124.toolboxTalksToSign)
  call1123('toolboxTalksToSign', 'nothing for this person', { ...signing148, personIds: ['u-9'] }, rule1124.toolboxTalksToSign)
  call1123('toolboxScheduledTalks', 'soonest first', { ...signing148, issues: [...signing148.issues, issue148('june', { publishAtMs: ms('2027-06-02T07:00:00Z'), recipientUserIds: ['u-1'] })] }, rule1124.toolboxScheduledTalks)
  call1123('toolboxTalkAwaitingCount', 'issued talks only', signing148, rule1124.toolboxTalkAwaitingCount)
  call1123('toolboxTalkSignOffTotals', 'issued talks only', signing148, rule1124.toolboxTalkSignOffTotals)
  for (const publishAtMs of [null, signing148.nowMs, signing148.nowMs + 1]) call1125('toolboxIssueIsScheduled', `published ${publishAtMs === null ? 'at once' : publishAtMs - signing148.nowMs}`, [{ publishAtMs }, signing148.nowMs], rule1124.toolboxIssueIsScheduled as never)
  for (const nowIso of ['2026-10-25T23:30:00Z', '2026-10-26T00:00:01Z']) call1125('toolboxIssueIsOverdue', `a week that loses an hour, ${nowIso}`, [{ status: 'awaiting', weekCommencingMs: ms('2026-10-18T23:00:00Z') }, ms(nowIso), zone], rule1124.toolboxIssueIsOverdue as never)
  for (const issue of [{ talkId: 'TBT-ELE-004' }, { talkId: 'up-1' }, { talkId: '', ramsDocumentId: 'rams-1' }, { talkId: 'gone' }]) call1123('toolboxIssueTitle', JSON.stringify(issue), { issue, talks: talks148, libraryTalks: libraryTalks148, ramsDocuments: rams148 }, rule1124.toolboxIssueTitle)
  for (const title of ['TBT-ELE-004', 'Untitled', 'Safe Isolation', '']) call1125('isPlaceholderTalkTitle', title || 'blank', [title], rule1124.isPlaceholderTalkTitle as never)
  for (const title of ['dul1tDjfQfMX6ruXPHb8kJX5P7g2 1789399717 Pre-Start 2Jun26', 'Ladders']) call1125('displayTalkTitle', title, [title], rule1124.displayTalkTitle as never)
  for (const url of [talks148[1].fileURL!, 'gs://bucket/organizations/o/a_b+c.docx', null]) call1125('talkFileNameHint', url ?? 'no file', [url], rule1124.talkFileNameHint as never)
  for (const talk of [{ isGeneral: true, trades: ['Electrical'] }, { trades: ['Electrical', ' ', 'Plumbing'] }, {}]) call1125('toolboxTalkTradeText', JSON.stringify(talk), [talk], rule1124.toolboxTalkTradeText as never)
  for (const issue of [{ talkId: 'up-1' }, { talkId: '', ramsDocumentId: 'rams-1' }, { talkId: 'gone' }]) call1123('toolboxReminderTalkTitle', JSON.stringify(issue), { issue, talks: talks148, ramsDocuments: rams148 }, rule1124.toolboxReminderTalkTitle)
  const reminder148 = {
    issue: { id: 'this-week', publishAtMs: null }, signatures: [sig148('this-week', 'u-1'), sig148('this-week', 'mgr'), sig148('this-week', 'u-2', 'signed')],
    talkTitle: 'Safe Isolation', sender: 'mgr', roster: [...leaveRoster148, { id: 'u-2', email: 'b@x.test' }], jobId: 'JOB-1', jobCollection: 'projects', nowMs: signing148.nowMs,
  }
  call1123('toolboxTalkReminder', 'the phones: never the sender, never someone who signed', reminder148, rule1124.toolboxTalkReminder)
  call1123('toolboxTalkReminder', 'web’s words', { ...reminder148, words: 'web', jobCollection: 'smallWorks' }, rule1124.toolboxTalkReminder)
  const twoIds148 = {
    signatures: [sig148('this-week', 'u-1'), sig148('this-week', 'OLD-U-1', 'signed'), sig148('last-week', 'u-1'), sig148('last-week', 'old-u-1'), sig148('last-week', 'u-2')],
    roster: [{ id: 'u-1', email: 'a@x.test', formerUserIds: ['old-u-1'] }, { id: 'u-2', email: 'b@x.test' }],
  }
  call1125('toolboxRowsStillToSign', 'signed under a former id', [twoIds148.signatures, twoIds148.roster], rule1124.toolboxRowsStillToSign as never)
  call1125('toolboxRowsStillToSign', 'no roster', [twoIds148.signatures, null], rule1124.toolboxRowsStillToSign as never)
  call1123('toolboxTalkAwaitingCount', 'not someone who signed under another id', { ...signing148, ...twoIds148 }, rule1124.toolboxTalkAwaitingCount)
  call1123('toolboxTalksToSign', 'signed under a former id, and one talk sent to two ids', { ...signing148, ...twoIds148 }, rule1124.toolboxTalksToSign)
  call1123('toolboxTalkReminder', 'not someone who signed under a former id', { ...reminder148, ...twoIds148 }, rule1124.toolboxTalkReminder)
  call1123('toolboxTalkReminder', 'a scheduled talk: nobody', { ...reminder148, issue: { id: 'this-week', publishAtMs: signing148.nowMs + 1 } }, rule1124.toolboxTalkReminder)
  for (const [name, publishAtMs, userId, status] of [
    ['a talk nobody has signed', null, null, 'pending'],
    ['a signed talk', null, null, 'signed'],
    ['a person on a scheduled talk', signing148.nowMs + 1, 'u-1', 'pending'],
    ['a person on a talk that went out just now', signing148.nowMs, 'u-1', 'pending'],
  ] as const) call1123('toolboxTalkTakeBackRefusal', name, { issue: { id: 'this-week', publishAtMs }, signatures: [sig148('THIS-WEEK', 'u-1', status), sig148('last-week', 'u-1', 'signed')], nowMs: signing148.nowMs, userId }, rule1124.toolboxTalkTakeBackRefusal as never)

  // P430: My Schedule "Add this week to Calendar".
  const calendarDay = { ...rule1124.DEFAULT_PAYROLL_POLICY, standardDayStart: '07:30', standardDayEnd: '16:00', breakWindowStart: '12:00', breakWindowEnd: '12:30' }
  const calendarWeek = {
    labour: [
      { id: 'B-Full', dayKey: '2026-12-21', timeSlot: 'FULL_DAY', status: 'Confirmed', projectId: 'j-one' },
      { id: 'b-am', dayKey: '2026-12-22', timeSlot: 'AM', status: 'Tentative', projectId: 'J-ONE' },
      { id: 'b-night', dateMs: Date.parse('2026-12-24T00:00:00.000Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '22:00', workEndTime: '06:00', isBreakRemoved: true, status: 'Completed', projectId: 'not-loaded' },
      { id: 'b-cancelled', dayKey: '2026-12-23', timeSlot: 'FULL_DAY', status: 'Cancelled', projectId: 'j-one' },
      { id: 'b-next-week', dayKey: '2026-12-28', timeSlot: 'FULL_DAY', status: 'Confirmed', projectId: 'j-one' },
    ],
    managerSchedule: [
      { id: 'M-pm', dayKey: '2026-12-22', timeSlot: 'PM', locationType: 'working_from_home' },
      { id: 'm-custom', dayKey: '2026-12-23', timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '17:15', locationType: 'custom', customLocationName: 'Merchant, Unit 2' },
    ],
    places: [{ id: 'j-one', jobNumber: 'C123', siteName: 'Station Rd' }],
    policyState: calendarDay,
    timeZone: 'Europe/London',
    weekDayKey: '2026-12-24',
  }
  const calendarCustom = (dayKey: string, workStartTime: string, workEndTime: string) => ({ labour: [{ id: 'b', dayKey, timeSlot: 'CUSTOM_HOURS', workStartTime, workEndTime, status: 'Confirmed', projectId: 'j-one' }], places: calendarWeek.places, policyState: calendarDay })
  for (const [name, input] of [
    ['a week of labour and manager schedule bookings', calendarWeek],
    ['London clocks forward', { ...calendarCustom('2026-03-29', '07:30', '16:00'), timeZone: 'Europe/London' }],
    ['London clocks back, overnight', { ...calendarCustom('2026-10-24', '22:00', '06:00'), timeZone: 'Europe/London' }],
    ['New York clocks back', { ...calendarCustom('2026-11-01', '07:30', '16:00'), timeZone: 'America/New_York' }],
    ['working hours change mid-week', { labour: ['2026-12-22', '2026-12-23'].map((dayKey) => ({ id: dayKey, dayKey, timeSlot: 'FULL_DAY', projectId: 'j-one' })), places: calendarWeek.places, policyState: { current: { ...calendarDay, standardDayStart: '06:00', standardDayEnd: '14:00' }, prior: calendarDay, effectiveFrom: '2026-12-23', scheduled: null, history: [] }, timeZone: 'Europe/London' }],
    ['no usable times: left out and named', { labour: [{ id: 'b-ot', dayKey: '2026-12-22', timeSlot: 'OVERTIME', projectId: 'j-one' }], places: calendarWeek.places, policyState: { ...calendarDay, standardDayStart: '14:00', standardDayEnd: '22:00' }, timeZone: 'Europe/London' }],
    ['two clocks that make no hours, and an unreadable day: left out and named', { labour: [{ id: 'b-same', dayKey: '2026-12-22', timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '08:00', projectId: 'j-one' }, { id: 'b-day', dayKey: '2026-02-30', timeSlot: 'FULL_DAY', projectId: 'j-one' }], places: calendarWeek.places, policyState: calendarDay, timeZone: 'Europe/London', weekDayKey: '2026-12-21' }],
    ['an empty week', { labour: [], managerSchedule: [], places: [], policyState: calendarDay, timeZone: 'Europe/London', weekDayKey: '2026-12-21' }],
  ] as const) call1123('scheduleCalendarEvents', name, input, rule1124.scheduleCalendarEvents as never)
  const calendarEvents = rule1124.scheduleCalendarEvents(calendarWeek).events
  call1123('scheduleCalendarIcs', 'the week', { events: calendarEvents, calendarName: 'Acme Ltd – My Schedule', stampIso: '2026-12-20T09:15:30.123Z' }, rule1124.scheduleCalendarIcs as never)
  call1123('scheduleCalendarIcs', 'escaping and folding', { events: [{ ...calendarEvents[0], id: 'AbC', title: 'C1 Unit 2, Yard; Back\\slash\nRear gate \u{1F3D7} Caf\u00e9 with a long site name folded over lines \u2013 FULL DAY' }], calendarName: 'Smith, Jones; Co', stampIso: '2026-12-20T09:15:30.123Z' }, rule1124.scheduleCalendarIcs as never)
  call1123('scheduleCalendarIcs', 'no events', { events: [], calendarName: null, stampIso: '2026-12-20T09:15:30.123Z' }, rule1124.scheduleCalendarIcs as never)
  call1123('scheduleCalendarPackedEvent', 'several bookings', { events: calendarEvents }, rule1124.scheduleCalendarPackedEvent as never)
  call1123('scheduleCalendarPackedEvent', 'one booking', { events: calendarEvents.slice(0, 1) }, rule1124.scheduleCalendarPackedEvent as never)
  call1123('scheduleCalendarPackedEvent', 'none', { events: [] }, rule1124.scheduleCalendarPackedEvent as never)
  call1125('scheduleCalendarLeftOutMessage', 'two', [[{ dayKey: '2026-12-22', place: 'C123 Station Rd' }, { dayKey: '2026-12-23', place: 'Office' }]], rule1124.scheduleCalendarLeftOutMessage as never)
  for (const name of ['Acme Ltd', '', null]) call1125('scheduleCalendarName', String(name), [name], rule1124.scheduleCalendarName as never)
  for (const day of ['2026-12-24', '']) call1125('scheduleCalendarFileName', day || 'blank', [day], rule1124.scheduleCalendarFileName as never)
  for (const destination of ['apple', 'google', 'outlook']) {
    for (const [savedCount, opened] of [[2, true], [2, false], [0, true], [0, false]] as const) call1123('scheduleCalendarResultMessage', `${destination} ${savedCount} ${opened}`, { destination, savedCount, opened }, rule1124.scheduleCalendarResultMessage as never)
    for (const count of [0, 1, 3]) call1123('scheduleCalendarFileMessage', `${destination} ${count}`, { destination, count }, rule1124.scheduleCalendarFileMessage as never)
  }
  // P241, P242, P238, P239, P240, P113, P13: deadline changes and saves, task files, notices, online-only ids, trials.
  out.push(...deadlinesAndTasksCases())
  // 1.156.0, Android launch P106, P107, P27, P290, P82, P340–P342: the sub contractor, wholesaler and material forms.
  const nowForms = Date.UTC(2026, 11, 22, 9)
  const firmInput = { id: 'F1', name: ' Steele Roofing ', subcontractorType: 'Roofing', website: ' ', address: ' 1 High St ', createdAtMs: nowForms - 86400000, contacts: [{ id: 'C1', name: ' Sam Lee ', email: 'sam@x.test ', contactNumber: '', position: 'Finance', tradeType: '', createdAtMs: nowForms - 3600000 }, { id: 'C2', name: 'Pat', position: null }] }
  call1125('subcontractorFirmReady', 'no trade', [{ name: 'Steele', subcontractorType: ' ' }], rule1124.subcontractorFirmReady)
  call1125('subcontractorFirmFields', 'an edit: blank website null, contacts whole', [firmInput, { nowMs: nowForms }], rule1124.subcontractorFirmFields)
  const storedOperatives = [
    { name: 'Sam Lee', email: 'sam@x.test', position: 'Finance', createdAt: { seconds: 1766000000, nanoseconds: 0 }, fax: '1' },
    { id: 'C2', name: 'Pat Moor', contactNumber: '22', position: 'Supervisor' },
    { id: 'C5', name: 'Al New', email: 'al@x.test' },
    { id: 'C6', name: '', email: 'blank@x.test' },
  ]
  const openedOperatives = [
    { id: rule1124.subcontractorContactId('F1', 0, storedOperatives[0]), name: 'Sam Lee', email: 'sam@x.test', contactNumber: '', position: 'Finance', tradeType: null, createdAtMs: 1766000000000 },
    { id: 'c2', name: 'Pat Moor', email: '', contactNumber: '2', position: 'Supervisor', tradeType: null, createdAtMs: null },
    { id: 'C4', name: 'Bo Fox', email: '', contactNumber: '', position: 'Installer', tradeType: null, createdAtMs: 4 },
  ]
  const operativeEdit = { nowMs: nowForms, storedContacts: storedOperatives, openedContacts: openedOperatives }
  call1125('subcontractorFirmFields', 'an operative added to an out-of-date copy: the stored ones stay as they are, one removed elsewhere stays removed', [{ ...firmInput, contacts: [...openedOperatives, { id: 'C9', name: 'Cy Added' }] }, operativeEdit], rule1124.subcontractorFirmFields)
  call1125('subcontractorFirmFields', 'an operative changed and one taken off', [{ ...firmInput, contacts: [{ ...openedOperatives[0], email: 'new@x.test' }] }, operativeEdit], rule1124.subcontractorFirmFields)
  call1125('subcontractorFirmFields', 'a new firm', [{ id: 'F2', name: 'Zed', subcontractorType: 'M&E' }, { nowMs: nowForms }], rule1124.subcontractorFirmFields)
  call1125('subcontractorFirmFields', 'no name', [{ ...firmInput, name: '' }, { nowMs: nowForms }], rule1124.subcontractorFirmFields)
  call1125('subcontractorContactReady', 'no last name', [{ firstName: 'Sam', lastName: ' ' }], rule1124.subcontractorContactReady)
  call1125('subcontractorContactFields', 'a new operative', [{ id: 'C3', firstName: ' Sam ', lastName: 'van der Berg', email: ' s@x.test', contactNumber: ' 07 ', position: 'Supervisor', tradeType: ' Roofing ' }, { nowMs: nowForms }], rule1124.subcontractorContactFields)
  call1125('subcontractorContactFields', 'an edit keeps its created time; no position is Installer', [{ id: 'C1', firstName: 'Sam', lastName: 'Lee', createdAtMs: nowForms - 3600000 }, { nowMs: nowForms }], rule1124.subcontractorContactFields)
  call1125('subcontractorContactFields', 'no first name', [{ id: 'C1', lastName: 'Lee' }, { nowMs: nowForms }], rule1124.subcontractorContactFields)
  call1125('subcontractorContactNameParts', 'three words', ['Sam van der Berg'], rule1124.subcontractorContactNameParts)
  call1125('subcontractorContactNameParts', 'none stored', [null], rule1124.subcontractorContactNameParts)
  call1125('subcontractorContactsWith', 'in its place', [[{ id: 'C1', name: 'old' }, { id: 'C2', name: 'Pat' }], { id: 'C1', name: 'new' }], rule1124.subcontractorContactsWith)
  call1125('subcontractorContactsWith', 'at the end', [[{ id: 'C1', name: 'old' }], { id: 'C9', name: 'new' }], rule1124.subcontractorContactsWith)
  const firmRows = [{ id: '1', name: 'Zed', subcontractorType: 'Roofing' }, { id: '2', name: 'acme', subcontractorType: 'Electrical' }, { id: '3', name: 'Beta', subcontractorType: 'roofing' }]
  call1125('subcontractorTrades', 'each once', [[...firmRows, firmRows[0], { subcontractorType: '' }]], rule1124.subcontractorTrades)
  call1125('subcontractorFirmMatches', 'by trade', [firmRows[0], ' ROOF '], rule1124.subcontractorFirmMatches)
  call1125('subcontractorFirmInTrade', 'another trade', [firmRows[0], 'Electrical'], rule1124.subcontractorFirmInTrade)
  call1125('subcontractorFirmList', 'every firm, by name', [firmRows, { trade: 'All', query: '' }], rule1124.subcontractorFirmList)
  call1125('subcontractorFirmList', 'a chip and a search', [firmRows, { trade: 'Roofing', query: 'be' }], rule1124.subcontractorFirmList)
  const wholesalerRows = [
    { id: 'W1', name: 'Zed Electrical', trade: 'Electrical', address: '1 High St, London, E1 6AN', contacts: [{ name: 'Sam', email: 'sam@x.test', phone: '0113 900' }] },
    { id: 'W2', name: 'acme', trade: null, address: 'Leeds', contacts: [{ name: 'Orders', email: 'orders@y.test', phone: null }] },
  ]
  for (const [name, address] of [['the part before the postcode', '1 High St, London, E1 6AN'], ['one part', 'Leeds'], ['none', null]]) call1125('wholesalerCity', name!, [address], rule1124.wholesalerCity)
  call1125('wholesalerMatches', 'by a contact’s phone', [wholesalerRows[0], '900'], rule1124.wholesalerMatches)
  call1125('wholesalerMatches', 'not by the street', [wholesalerRows[0], 'high st'], rule1124.wholesalerMatches)
  call1125('wholesalerList', 'by name', [wholesalerRows, ' '], rule1124.wholesalerList)
  call1125('wholesalerList', 'by town', [wholesalerRows, 'LEEDS'], rule1124.wholesalerList)
  const sends = [
    { id: 'S1', requestType: 'order', sentAtMs: nowForms - 5000, recipients: [{ email: 'SAM@x.test' }] },
    { id: 'S2', requestType: 'quote', sentAtMs: nowForms, recipients: [{ email: 'gone@x.test', wholesalerName: 'ZED electrical' }] },
    { id: 'S3', requestType: 'order', sentAtMs: nowForms - 1000, recipients: [{ email: 'orders@y.test', wholesalerName: 'acme' }] },
  ]
  call1125('wholesalerActivity', 'by email or name, newest first', [wholesalerRows[0], sends], rule1124.wholesalerActivity)
  call1125('wholesalerActivity', 'nothing sent', [wholesalerRows[0], []], rule1124.wholesalerActivity)
  const sentLines = [{ name: 'Cable', quantity: 2 }, { name: 'Copper pipe', quantity: 12.5, productCode: 'CP22' }, { name: 'Tray', quantity: 1 }, { name: 'Clip', quantity: 100 }]
  call1125('wholesalerSendSummary', 'three lines then the rest', [{ requestType: 'order', lines: sentLines }], rule1124.wholesalerSendSummary)
  call1125('wholesalerSendSummary', 'one line', [{ requestType: 'quote', lines: sentLines.slice(0, 1) }], rule1124.wholesalerSendSummary)
  call1125('wholesalerSendSummary', 'no lines', [{ requestType: 'quote', lines: [] }], rule1124.wholesalerSendSummary)
  const sentLate = { requestType: 'order', sentAtMs: Date.UTC(2026, 6, 1, 23, 30), lines: sentLines }
  const historyFilter = { requestType: 'order', dayKey: '2026-07-02', query: '', timeZone: 'Europe/London' }
  call1125('wholesalerHistoryMatches', 'the organisation’s day, not the UTC day', [sentLate, historyFilter], rule1124.wholesalerHistoryMatches)
  call1125('wholesalerHistoryMatches', 'the materials day wins over the day it was sent', [{ ...sentLate, materialsDateMs: Date.UTC(2026, 6, 5) }, historyFilter], rule1124.wholesalerHistoryMatches)
  call1125('wholesalerHistoryMatches', 'by a sent line’s code', [sentLate, { ...historyFilter, dayKey: '', query: 'cp22' }], rule1124.wholesalerHistoryMatches)
  call1125('wholesalerHistoryMatches', 'the other kind', [sentLate, { ...historyFilter, requestType: 'quote' }], rule1124.wholesalerHistoryMatches)
  const idless = [{ name: 'Sam', email: 'sam@x.test', createdAt: { seconds: 1766000000, nanoseconds: 0 }, fax: '1' }, { id: 'K2', name: 'Al', email: 'al@x.test' }]
  const idlessContact = rule1124.wholesalerContactId('W1', 0, idless[0])
  call1125('wholesalerFields', '1.156.0: a contact stored without an id keeps its created time and other fields', [{ name: 'City', contacts: [{ id: idlessContact, name: 'Sam', email: 'sam@x.test', phone: '07' }] }, idless, { nowIso: '2026-12-22T09:00:00Z', wholesalerId: 'W1' }], rule1124.wholesalerFields)
  call1125('wholesalerFields', 'the wholesaler’s id in another letter case', [{ name: 'City', contacts: [{ id: idlessContact, name: 'Sam', email: 'sam@x.test' }] }, idless, { nowIso: '2026-12-22T09:00:00Z', wholesalerId: 'w1' }], rule1124.wholesalerFields)
  const usedCategories = ['Pipe', ' Cable ', 'Tray', '', null, 'Fixings', 'Lighting', 'Ducting', 'Pipe', 'Valves']
  call1125('materialCategoryChips', 'nothing typed', [usedCategories, ''], rule1124.materialCategoryChips)
  call1125('materialCategoryChips', 'typed', [usedCategories, 'IN'], rule1124.materialCategoryChips)
  call1125('materialCategoryChips', 'the typed one is not offered', [usedCategories, 'cable'], rule1124.materialCategoryChips)
  const operativeViewer = { userId: 'U-1', person: { firstName: 'Sam', surname: 'Lee', email: 'sam@x.test', operativeMode: true } }
  call1125('canManageMaterialLine', 'an operative, their own line', [operativeViewer, { addedByUserId: 'U-1', addedBy: 'Sam Lee' }], rule1124.canManageMaterialLine)
  call1125('canManageMaterialLine', 'an operative, someone else’s line', [operativeViewer, { addedByUserId: 'U-2', addedBy: 'Sam Lee' }], rule1124.canManageMaterialLine)
  call1125('canManageMaterialLine', 'an operative, an older line by name', [operativeViewer, { addedBy: 'sam lee' }], rule1124.canManageMaterialLine)
  call1125('canManageMaterialLine', 'a manager, any line', [{ userId: 'U-9', person: { manager: true } }, { addedByUserId: 'U-2' }], rule1124.canManageMaterialLine)
  const materialRoster = [
    { id: 'U-1', email: 'ada@x.test', isActive: true, passwordSet: true, manager: true },
    { id: 'U-2', email: 'pat@x.test', isActive: true, passwordSet: true, manager: true },
    { id: 'U-3', email: 'lee@x.test', isActive: true, passwordSet: true, adminAccess: true },
    { id: 'U-4', email: 'gone@x.test', isActive: false, passwordSet: true, manager: true },
  ]
  const added = { organizationId: 'org', job: { id: 'J1', siteName: 'Station Rd', managerIds: ['ROW-PAT', 'U-1', 'U-4'], collection: 'projects' }, materialName: ' Pipe ', addedByName: 'Ada Booked', adder: 'U-1', managers: [{ id: 'row-pat', email: 'Pat@x.test' }], roster: materialRoster }
  call1123('materialAddedNotices', 'the job’s managers, never the adder or an inactive one', added, rule1124.materialAddedNotices)
  call1123('materialAddedNotices', 'a job with no managers', { ...added, job: { id: 'J1', siteName: 'Station Rd' } }, rule1124.materialAddedNotices)
  const catalogueRows = [{ id: 'M1', name: 'Copper  pipe', productCode: 'CP22' }, { id: 'M2', name: 'Cable', productCode: '' }]
  call1125('materialCatalogueDuplicate', 'the same name and code', [{ id: 'new', name: 'copper pipe', productCode: 'cp22 ' }, catalogueRows], rule1124.materialCatalogueDuplicate)
  call1125('materialCatalogueDuplicate', 'itself', [{ id: 'M2', name: 'Cable' }, catalogueRows], rule1124.materialCatalogueDuplicate)
  call1125('materialCatalogueDuplicate', 'the catalogue did not load', [{ id: 'new', name: 'copper pipe', productCode: 'CP22' }, null], rule1124.materialCatalogueDuplicate)
  call1125('materialCatalogueDuplicateMessage', 'no code', [{ name: 'Cable' }], rule1124.materialCatalogueDuplicateMessage)
  const typedLine = { line: { material: ' Gate valve ', productCode: 'GV1', orderUnit: 'Reel', contentAmount: 50, contentMeasure: 'm', category: 'Valves' }, catalogue: catalogueRows, viewer: { level: 'admin' }, newId: 'M9', nowMs: nowForms, createdByUserId: 'U-3', createdByName: 'Lee Admin' }
  call1123('materialCatalogueItemFromLine', 'a new item', typedLine, rule1124.materialCatalogueItemFromLine)
  call1123('materialCatalogueItemFromLine', 'the code is already there', { ...typedLine, line: { ...typedLine.line, productCode: 'cp22' } }, rule1124.materialCatalogueItemFromLine)
  call1123('materialCatalogueItemFromLine', 'a manager does not keep the catalogue', { ...typedLine, viewer: { level: 'manager' } }, rule1124.materialCatalogueItemFromLine)
  call1123('materialCatalogueItemFromLine', 'the catalogue did not load', { ...typedLine, catalogue: null }, rule1124.materialCatalogueItemFromLine)
  // 1.156.0, P27 items 39, 40 and 44 (43 is the `qualifications` samples above).
  for (const [name, at] of [['epoch milliseconds', Date.UTC(2026, 9, 25, 9)], ['an ISO instant', '2026-06-12T07:30:00Z'], ['no instant', 'soon'], ['nothing', null]] as const) call1125('formatMaterialDeliveryRequired', name, [at, 'Europe/London'], rule1124.formatMaterialDeliveryRequired)
  const lineDays = ['2026-12-01', '2026-12-10', '2026-12-10', '2026-12-16', '']
  for (const [name, dayKeys, selectedDayKey] of [['the nearest day', lineDays, '2026-12-11'], ['the earlier of two as near', lineDays, '2026-12-13'], ['the chosen day has a line', lineDays, '2026-12-16'], ['no lines', [], '2026-12-13']] as const) call1123('materialsNearestDayWithLines', name, { dayKeys: [...dayKeys], selectedDayKey }, rule1124.materialsNearestDayWithLines)
  for (const [name, user] of [['an admin', { adminAccess: true, qualifications: false }], ['a manager with the toggle', { manager: true, qualifications: true }], ['a manager without it', { manager: true, qualifications: false }], ['an operative', { operativeMode: true, qualifications: true }], ['nobody', null]] as const) call1125('canManageOrganisationQualifications', name, [user], rule1124.canManageOrganisationQualifications)
  // Android P28, P26, P12, P117, P140, P243, P510.
  for (const sample of launchJCases()) out.push(sample as RuleCallCase)
  // Android P664, P634, P636, P586, P153.
  for (const sample of leaveDeadlineTaskWordsCases()) out.push(sample as RuleCallCase)
  // P673, P674, P691, P692.
  for (const sample of qualificationLibraryCases()) out.push(sample as RuleCallCase)
  // Android P718, P727, P676.
  for (const sample of readsAndSettingsCases()) out.push(sample as RuleCallCase)
  for (const sample of pendingBookingCases()) out.push(sample as RuleCallCase)
  // 1.203.3: P971.
  for (const sample of offlineLookCases()) out.push(sample as RuleCallCase)
  // 1.171.0: P763, P764.
  for (const sample of timesheetEntryRowsCases()) out.push(sample as RuleCallCase)
  // Android P688, P23 item 24, P679, P748, P61, P78, P80, P775, P769.
  for (const sample of androidLastPagesCases()) out.push(sample as RuleCallCase)
  // 1.194.2: the overtime's own times, a saved report's check, a report before its period has ended.
  for (const sample of overtimeReportTimesCases()) out.push(sample as RuleCallCase)
  for (const sample of androidAnswerCases()) out.push(sample as RuleCallCase)
  for (const sample of androidScreenCheckCases()) out.push(sample as RuleCallCase)
  // Android P350, P751, P774, P788.
  for (const sample of androidWaitingScreenCases()) out.push(sample as RuleCallCase)
  // Android P671, P480, P481, P483, P694.
  for (const sample of androidSignOffAndDeleteCases()) out.push(sample as RuleCallCase)
  // Android P590, P593 to P596, P130, P131, P759, P765.
  for (const sample of androidLastRuleCases()) out.push(sample as RuleCallCase)
  // Android P791, P154, P793.
  for (const sample of ownReminderAndFilterCases()) out.push(sample as RuleCallCase)
  // 1.179.0: a job's id in capitals, P782, P781.
  for (const sample of jobSpellingAndOwnSheetCases()) out.push(sample as RuleCallCase)
  // Android P778, P592, P767, P700, P631, P632, P765.
  for (const sample of formsAuditsDeadlinesCases()) out.push(sample as RuleCallCase)
  // Android P110, P776, P812, P830.
  for (const sample of accountsLinksNoticesCases()) out.push(sample as RuleCallCase)
  // Android P110 (words), P111 (e), P709, P710.
  for (const sample of uploadsAndWordsCases()) out.push(sample as RuleCallCase)
  // The owner's list of 26 December: lists and what screens say.
  for (const sample of listsAndWordsCases()) out.push(sample as RuleCallCase)
  // 1.186.0: a save whose answer was lost.
  for (const sample of lostAnswerCases()) out.push(sample as RuleCallCase)
  // The same sub contractor booking twice.
  for (const sample of subcontractorBookingRepeatCases()) out.push(sample as RuleCallCase)
  for (const sample of keepingWorkCases()) out.push(sample as RuleCallCase)
  for (const sample of serverErrorReasonCases()) out.push(sample as RuleCallCase)
  for (const sample of shortWeeklyRunCases()) out.push(sample as RuleCallCase)
  // Android P796.
  for (const sample of ownCompanyCases()) out.push(sample as RuleCallCase)
  for (const sample of memberDetailsCases()) out.push(sample as RuleCallCase)
  // The owner's list of 26 December: notices and access.
  for (const sample of noticesAndAccessCases()) out.push(sample as RuleCallCase)
  // Android P701, P702.
  for (const sample of siteAuditEditCases()) out.push(sample as RuleCallCase)
  // The owner's list of 26 December: people, files and site audits.
  for (const sample of peopleFilesAuditsCases()) out.push(sample as RuleCallCase)
  // The owner's list of smaller faults, 26 Dec.
  for (const sample of timesheetSmallFaultCases()) out.push(sample as RuleCallCase)
  // Points 183, 184 and 189.
  for (const sample of tidyUpCases()) out.push(sample as RuleCallCase)
  for (const sample of typedNotAddedCases()) out.push(sample as RuleCallCase)
  // §11: an old id that is somebody else's Operatives entry is neither offered nor linked.
  for (const sample of formerPersonLinkCases()) out.push(sample as RuleCallCase)
  // 1.201.0 §8: a change of employment type taken back before it counts.
  for (const sample of employmentChangeBackCases()) out.push(sample as RuleCallCase)
  for (const sample of paymentRunTimesCases()) out.push(sample as RuleCallCase)
  // 1.201.1 §11 (P968): a manager with Operatives whose own company is another one.
  for (const sample of visitingOperativesManagerCases()) out.push(sample as RuleCallCase)
  for (const sample of staffEntriesCases()) out.push(sample as RuleCallCase)

  // P573 §25: the reopen notice's row id, one per change and person.
  call1123('overtimeReopenedNotifications', 'with a change id: each row carries its id', { ...reopen146, changeId: 'QUEUE-1' }, rule1124.overtimeReopenedNotifications as never)
  call1123('overtimeReopenedNotifications', 'a blank change id: no id, as without one', { ...reopen146, changeId: ' ' }, rule1124.overtimeReopenedNotifications as never)

  // P585 §11: the profile was saved, a step after it failed.
  for (const [name, input] of [
    ['Edit user, their Operatives record', { step: 'operativesRecord', actor: 'staff', name: 'Sam Lee', reason: 'Missing or insufficient permissions.' }],
    ['Edit user, the active flag, no reason', { step: 'active', actor: 'staff', name: 'Sam Lee' }],
    ['My Profile', { step: 'operativesRecord', actor: 'self', reason: 'Missing or insufficient permissions.' }],
  ] as const) call1123('profileSaveStepFailedText', name, input, rule1124.profileSaveStepFailedText as never)

  // P544 §5: the organisation day a clash row counts on.
  call1125('clashBookingDayKey', 'a stored instant, late evening in New York', [{ dateMs: Date.parse('2026-11-17T04:30:00Z') }, 'America/New_York'], rule1124.clashBookingDayKey as never)
  call1125('clashBookingDayKey', 'a day key', [{ dayKey: '2026-11-17' }, 'Europe/London'], rule1124.clashBookingDayKey as never)
  call1125('clashBookingDayKey', 'a date that cannot be read: no day', [{ date: 'not a date' }, 'Europe/London'], rule1124.clashBookingDayKey as never)

  // P544 §5: a clash from the parsed bookings to its card and its Dismiss question.
  const clash544 = {
    bookings: [
      { id: 'B1', operativeId: 'OP-1', projectId: 'P1', status: 'Confirmed', dateMs: Date.parse('2026-11-17T00:00:00Z'), timeSlot: 'FULL DAY', isBreakRemoved: false },
      { id: 'B2', operativeId: 'op-1', projectId: 'S1', status: 'Confirmed', dateMs: Date.parse('2026-11-17T00:00:00Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '13:00', workEndTime: '18:00', isBreakRemoved: false, otMultiplierOverride: 2 },
      { id: 'B3', operativeId: 'U-1', projectId: 'GONE', status: 'Confirmed', dateMs: Date.parse('2026-11-16T00:00:00Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '22:00', workEndTime: '06:00', isBreakRemoved: true },
    ],
    managerBookings: [
      { id: 'M1', userId: 'U-1', dateMs: Date.parse('2026-11-17T00:00:00Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '05:00', workEndTime: '13:00', locationType: 'office', locationId: null, customLocationName: null },
      { id: 'M2', userId: 'U-1', dateMs: Date.parse('2026-11-17T00:00:00Z'), timeSlot: 'AM', locationType: 'project', locationId: 'P1', customLocationName: null },
      { id: 'M3', userId: 'U-1', dateMs: Date.parse('2026-11-21T00:00:00Z'), timeSlot: 'FULL_DAY', locationType: 'custom', locationId: null, customLocationName: 'Yard' },
      { id: 'M4', userId: 'U-1', dateMs: Date.parse('2026-11-21T00:00:00Z'), timeSlot: 'FULL_DAY', locationType: 'small_work', locationId: 'GONE', customLocationName: null },
    ],
    operatives: [],
    users: [
      { id: 'OP-1', firstName: 'Pat', surname: 'Lee', role: 'operative', isActive: true, permissions: { operativeMode: true } },
      { id: 'U-1', firstName: 'Mo', surname: 'Khan', role: 'admin', isActive: true, permissions: { adminAccess: true } },
    ],
    jobs: [
      { id: 'P1', jobNumber: 'C123', siteName: 'Station Rd', collection: 'projects' },
      { id: 'S1', jobNumber: 'S9', siteName: 'Mill Lane', collection: 'smallWorks' },
    ],
    day: { current: DEFAULT_PAYROLL_POLICY, prior: null, effectiveFrom: null, scheduled: null },
    timeZone: 'Europe/London',
  }
  const { managerBookings: _placed, ...labour544 } = clash544
  call1123('operativeClashCards', 'a project and a small works, one id in two letter cases', labour544, rule1124.operativeClashCards as never)
  call1123('managerClashCards', 'overnight into an office morning; a custom place and a job that is gone', clash544, rule1124.managerClashCards as never)
  const entry544 = { job: clash544.jobs[0], day: clash544.day, timeZone: clash544.timeZone }
  call1125('clashCardEntry', 'a labour booking', [clash544.bookings[0], { ...entry544, kind: 'operative' }], rule1124.clashCardEntry as never)
  call1125('clashCardEntry', 'a manager booking off a job', [clash544.managerBookings[0], { ...entry544, kind: 'manager' }], rule1124.clashCardEntry as never)
  // 1.161.0 §11: Keep one row for a person with several Operatives rows.
  const tidyRow = (id: string, data: Record<string, unknown>) => ({ id, data: { email: 'fin@x.test', isActive: true, firstName: 'Fin', lastName: 'Donovan', ...data } })
  const tidyInput = {
    organizationId: 'org1',
    timeZone: zone,
    currency: 'GBP',
    rowIds: ['row-a', 'row-b'],
    rows: [
      tidyRow('row-a', { phone: '07700 900111', dayRate: 180, payBasis: 'day', qualifications: [{ id: 'q-first', name: 'First aid' }], qualificationExpiryDates: { 'q-first': Date.UTC(2027, 4, 1) } }),
      tidyRow('row-b', { dayRate: 200, payBasis: 'day', qualifications: [{ id: 'q-cscs', name: 'CSCS' }, { id: 'q-ipaf', name: 'IPAF' }], qualificationExpiryDates: { 'q-cscs': Date.UTC(2027, 2, 10) } }),
    ],
    users: [{ id: 'fin', data: { organizationId: 'org1', email: 'fin@x.test', firstName: 'Fin', surname: 'Donovan', passwordSet: true, payBasis: 'day', dayRate: 210 } }],
  }
  call1123('duplicateOperativeRowsTidyPlan', 'a qualification and a phone are carried, pay is only mentioned', tidyInput, rule1124.duplicateOperativeRowsTidyPlan as never)
  call1123('duplicateOperativeRowsTidyPlan', 'one of the rows is gone', { ...tidyInput, rows: tidyInput.rows.slice(1) }, rule1124.duplicateOperativeRowsTidyPlan as never)
  call1125('preferredOperativeRow', 'the active row, whatever the other one holds', [{ id: 'a', isActive: false, qualifications: [{ id: 'q', name: 'CSCS' }] }, { id: 'b', isActive: true }], rule1124.preferredOperativeRow as never)
  call1125('preferredOperativeRow', 'of two active rows, the one with the most qualifications', [{ id: 'a', updatedAt: Date.UTC(2026, 11, 1) }, { id: 'B', qualifications: [{ id: 'q', name: 'CSCS' }], updatedAt: Date.UTC(2026, 0, 1) }], rule1124.preferredOperativeRow as never)
  call1125('preferredOperativeRow', 'level rows: the lowest id, without case', [{ id: 'b' }, { id: 'A' }], rule1124.preferredOperativeRow as never)
  // 1.198.0 §1: the picture of a talk or RAMS signature: once in the document, small, and where to read it.
  const signed1198 = { issueId: 'I1', userId: 'U1', status: 'signed', signedAt: 1798290000000 }
  const picture1198 = 'healthSafety_projects_JOB1_signature_i1__u1_1798290000000'
  call1123('healthSafetySignatureImageSpec', 'the limits of a signature picture', {}, rule1124.healthSafetySignatureImageSpec as never)
  call1123('healthSafetySignatureWriteFields', 'the picture is only in the signer’s own entry', { ...signed1198, signatureId: 'S1', readConfirmed: true, signatureImageBase64: 'INK' }, rule1124.healthSafetySignatureWriteFields as never)
  for (const [name, extra] of [
    ['in the record', { signatureImageBase64: 'INK' }],
    ['in a document of its own', { signatureImageId: picture1198 }],
    ['signed without a picture', {}],
    ['not signed', { status: 'pending', signatureImageId: picture1198 }],
    ['an id that is not a picture', { signatureImageId: 'healthSafety_projects_JOB1' }],
    ['a picture of another talk', { signatureImageId: picture1198.replace('i1__', 'i2__') }],
  ] as const) call1123('healthSafetySignaturePicture', name, { ...signed1198, ...extra }, rule1124.healthSafetySignaturePicture as never)
  call1125('healthSafetySignatureRemovalWrites', 'a removed signature takes its picture document with it', [
    { signatureRecords: { i1__u1: { ...signed1198, signatureImageId: picture1198 }, i1__u2: { ...signed1198, userId: 'U2' } } },
    [{ issueId: 'I1', userId: 'U1' }],
  ], rule1124.healthSafetySignatureRemovalWrites as never)
  call1123('operativeRowsTidyConfirmText', 'the question before the save', { name: 'Fin Donovan', retire: [{ id: 'row-a', set: { isActive: false } }], carried: ['Phone: 07700 900111'], conflicts: [] }, rule1124.operativeRowsTidyConfirmText as never)
  return out
}

/**
 * 1.121.3 §6 (A2): a weekday with only leave on it, so the expected `dailyOverviewDay` output is small and its
 * `leaveRows` show each case: AM and PM under 06:30–14:30 working hours ("AM 06:30–10:30"), a full day, a stored
 * "Morning", an operatives row with no account, an id in another letter case, an id found through the same-email ids,
 * and a record whose person is on neither list ("Team member").
 */
function dailyOverviewLeaveRowsCase(): RuleCallCase {
  const dayKey = '2026-12-08'
  const policy = { ...POLICY_1200, standardDayStart: '06:30', standardDayEnd: '14:30' }
  const leave = (id: string, person: { userId?: string; operativeId?: string }, timeSlot: string) => ({
    id,
    ...person,
    status: 'approved',
    timeSlot,
    startDayKey: dayKey,
    endDayKey: dayKey,
    dayKeyTimeZone: 'Europe/London',
    startDate: '2026-12-08T00:00:00.000Z',
    endDate: '2026-12-08T00:00:00.000Z',
  })
  const user = (id: string, firstName: string, surname: string) => ({
    id,
    firstName,
    surname,
    isActive: true,
    passwordSet: true,
    role: 'operative',
    isSuperAdmin: false,
    permissions: { operativeMode: true, manager: false, adminAccess: false },
  })
  const input = {
    dayKey,
    now: '2026-12-08T09:00:00.000Z',
    timeZone: 'Europe/London',
    jobs: [],
    bookings: [],
    managerSiteBookings: [],
    holidays: [
      leave('L-AM', { userId: 'u-ana' }, 'AM'),
      leave('L-PM', { userId: 'u-ben' }, 'PM'),
      leave('L-FULL', { userId: 'u-cal' }, 'FULL DAY'),
      leave('L-MORNING', { userId: 'U-ANA' }, 'Morning'),
      leave('L-OP', { operativeId: 'OP-DEE' }, 'FULL_DAY'),
      leave('L-ALIAS', { userId: 'u-ben-old' }, 'PM'),
      leave('L-NOBODY', { userId: 'u-gone' }, 'AM'),
    ],
    users: [user('u-ana', 'Ana', 'Able'), user('u-ben', 'Ben', 'Baker'), user('u-cal', 'Cal', 'Cole')],
    userIdAliases: { 'u-ben-old': 'u-ben' },
    operatives: [{ id: 'OP-DEE', firstName: 'Dee', lastName: 'Dunn', isActive: true, qualifications: [] }],
    subcontractorBookings: [],
    subcontractors: [],
    settings: { payrollPolicy: policy, payrollPolicyState: null, includeWeekendsForUnbookedLabour: false, weekendCoverage: null, bankHolidayDayKeys: [] },
    viewer: null,
    enforcedReads: false,
  }
  return { function: 'dailyOverviewDay', name: '1.121.3 leaveRows: names and slots under 06:30–14:30', input, expected: jsonOf(dailyOverviewDay(input as never)) }
}

export function buildCrossPlatformContract(): {
  contractVersion: number
  timeZone: string
  instantShape: string
  collections: ContractCollection[]
  dailyOverviewDays: DailyOverviewDayContractCase[]
  dailyOverviewReaderRowDays: DailyOverviewReaderRowCase[]
  navigationPages: NavigationPagesContractCase[]
  bankHolidayRegions: BankHolidayRegionContract
  ruleCalls: RuleCallCase[]
  worksCards: WorksCardContractCase[]
} {
  const web = webWrittenSamples()
  const dailyOverviewDays = dailyOverviewDayContractCases()
  const collections: ContractCollection[] = []
  for (const row of LIVE_COLLECTIONS) {
    const reader = CONTRACT_READER_FOR[row.id]
    if (!reader) continue
    const webSample = web[row.id] ?? WEB_STORE_SAMPLES[row.id]
    const built = IOS_BUILT_SAMPLES[row.id]
    const iosSample = built ? { docId: built.docId, iosWriter: built.iosWriter, data: buildContractSample(built.builder) } : IOS_SAMPLES[row.id]
    if (!webSample || !iosSample) throw new Error(`contract: missing sample for ${row.id}`)
    const webWriter = web[row.id] ? 'rulebook writer (see crossPlatformContract.samples.ts webWrittenSamples)' : WEB_STORE_SAMPLES[row.id].webWriter
    const options = { timeZone: CONTRACT_TIME_ZONE, ...(reader.readerOptions ?? {}) }
    const legacy = IOS_LEGACY_SAMPLES[row.id]
    const raw: Array<Omit<ContractSample, 'expected'>> = [
      { platform: 'web', docId: webSample.docId, data: webSample.data },
      { platform: 'ios', docId: iosSample.docId, data: iosSample.data, ...(built ? { builder: built.builder } : {}) },
      ...(legacy ? [{ platform: 'ios-legacy' as const, docId: legacy.docId, data: legacy.data }] : []),
    ]
    const samples: ContractSample[] = raw.map((sample) => ({
      ...sample,
      expected: readCrossPlatformSample(reader.reader, sample.docId, sample.data, options),
    }))
    collections.push({ id: row.id, reader: reader.reader, ...(reader.readerOptions ? { readerOptions: reader.readerOptions } : {}), webWriter, iosWriter: iosSample.iosWriter, samples })
  }
  return {
    contractVersion: 2,
    timeZone: CONTRACT_TIME_ZONE,
    instantShape: '{ "seconds": number, "nanoseconds": number } — a Firestore Timestamp as both apps pass it to the rulebook',
    collections,
    dailyOverviewDays,
    dailyOverviewReaderRowDays: dailyOverviewReaderRowCases(dailyOverviewDays),
    navigationPages: navigationPagesContractCases(),
    bankHolidayRegions: bankHolidayRegionContract(),
    ruleCalls: ruleCallCases(),
    // 1.122.0 §21 (P19): the job list cards. `worksListSearch` expected is the ids of the jobs kept, in order.
    worksCards: worksCardContractCases(),
  }
}

export function contractJson(): string {
  return `${JSON.stringify(buildCrossPlatformContract(), null, 2)}\n`
}

if (process.argv.includes('--write')) {
  writeFileSync(new URL('./cross-platform-contract.json', import.meta.url), contractJson())
  console.log('wrote lib/canonical/cross-platform-contract.json')
}
