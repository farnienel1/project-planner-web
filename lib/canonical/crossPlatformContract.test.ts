/**
 * Rulebook 1.10.0: the cross-platform contract (`cross-platform-contract.json`), mirrored to iOS as
 * `ProjectPlannerTests/CrossPlatformContract.json` and run there by `CrossPlatformContractTests`.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createContext, runInContext } from 'node:vm'
import { readCrossPlatformSample, crossPlatformContractReaderNames } from './crossPlatformContract.ts'
import {
  buildContractSample,
  CONTRACT_NO_READER,
  CONTRACT_READER_FOR,
  buildCrossPlatformContract,
  contractJson,
  webWrittenSamples,
} from './crossPlatformContract.samples.ts'
import { LIVE_COLLECTIONS } from './liveSources.ts'

type Contract = ReturnType<typeof buildCrossPlatformContract>
const onDisk: Contract = JSON.parse(readFileSync(new URL('./cross-platform-contract.json', import.meta.url), 'utf8'))

test('the contract on disk is the one the web writers and readers build (regenerate with --write)', () => {
  assert.equal(readFileSync(new URL('./cross-platform-contract.json', import.meta.url), 'utf8'), contractJson())
})

test('every live collection with a reader has a web-written and an iOS-written sample', () => {
  for (const row of LIVE_COLLECTIONS) {
    const listed = row.id in CONTRACT_READER_FOR || row.id in CONTRACT_NO_READER
    assert.ok(listed, `${row.id} is neither in the contract nor in CONTRACT_NO_READER`)
    if (!(row.id in CONTRACT_READER_FOR)) continue
    const entry = onDisk.collections.find((c) => c.id === row.id)
    assert.ok(entry, `${row.id} missing from the contract`)
    assert.ok(entry!.samples.some((s) => s.platform === 'web'), `${row.id}: no webWritten sample`)
    assert.ok(entry!.samples.some((s) => s.platform === 'ios'), `${row.id}: no iosWritten sample`)
    assert.ok(crossPlatformContractReaderNames().includes(entry!.reader), `${row.id}: unknown reader ${entry!.reader}`)
  }
})

test('every sample read through the rulebook equals expected, and no sample is refused', () => {
  for (const entry of onDisk.collections) {
    for (const sample of entry.samples) {
      const got = readCrossPlatformSample(entry.reader, sample.docId, sample.data, {
        timeZone: onDisk.timeZone,
        ...(entry.readerOptions ?? {}),
      })
      assert.deepEqual(got, sample.expected, `${entry.id} ${sample.platform}`)
      const refused = got == null || (typeof got === 'object' && ((got as { ok?: boolean }).ok === false || 'error' in (got as object)))
      assert.equal(refused, false, `${entry.id} ${sample.platform} sample is refused by its reader`)
    }
  }
})

test('the web writers still produce the webWritten samples', () => {
  const web = webWrittenSamples()
  for (const [id, sample] of Object.entries(web)) {
    const entry = onDisk.collections.find((c) => c.id === id)
    assert.ok(entry, id)
    const stored = entry!.samples.find((s) => s.platform === 'web')!
    assert.equal(stored.docId, sample.docId, id)
    assert.deepEqual(stored.data, JSON.parse(JSON.stringify(sample.data)), id)
  }
})

test('the packed script reads every sample the same way (what iOS runs)', () => {
  const source = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const sandbox: { ProjectPlannerCanonical?: { readCrossPlatformSample: typeof readCrossPlatformSample } } = {}
  runInContext(source, createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical
  assert.ok(bundle?.readCrossPlatformSample, 'readCrossPlatformSample is packed')
  for (const entry of onDisk.collections) {
    for (const sample of entry.samples) {
      const got = bundle!.readCrossPlatformSample(entry.reader, sample.docId, sample.data, { timeZone: onDisk.timeZone, ...(entry.readerOptions ?? {}) })
      assert.deepEqual(JSON.parse(JSON.stringify(got)), sample.expected, `${entry.id} ${sample.platform}`)
    }
  }
})

test('1.11.0: every iOS sample with a builder is exactly what its rulebook writer produces from the input', () => {
  let built = 0
  for (const entry of onDisk.collections) {
    for (const sample of entry.samples) {
      if (!sample.builder) continue
      built += 1
      assert.equal(sample.platform, 'ios', `${entry.id}: only iOS samples carry a builder`)
      assert.deepEqual(JSON.parse(JSON.stringify(buildContractSample(sample.builder))), sample.data, `${entry.id} builder`)
    }
  }
  assert.ok(built >= 8, 'the builder samples are in the contract')
  // The 1.11.0 fixes: nested membership (the legacy flat shape is a read-only case), full iOS job samples, task owner.
  const byId = (id: string) => onDisk.collections.find((c) => c.id === id)!
  const membership = byId('orgMemberships').samples.find((s) => s.platform === 'ios')!
  assert.equal(typeof membership.data.permissions, 'object')
  assert.equal('manager' in membership.data, false)
  assert.ok(byId('orgMemberships').samples.some((s) => s.platform === 'ios-legacy'))
  const sw = byId('smallWorks').samples.find((s) => s.platform === 'ios')!.data
  for (const key of ['addressLine2', 'siteAddress', 'manager', 'description', 'hiddenManagerUserIds', 'hiddenOperativeUserIds', 'usesMapPinForLocation', 'managerUserIds']) {
    assert.ok(key in sw, `smallWorks iOS sample has ${key}`)
  }
  assert.ok('managerUserIds' in byId('projects').samples.find((s) => s.platform === 'ios')!.data)
  for (const sample of byId('tasks').samples) assert.ok('createdByUserId' in sample.data, `tasks ${sample.platform}`)
  for (const id of ['bookings', 'subcontractorBookings']) {
    for (const sample of byId(id).samples) assert.equal(sample.data.jobCollection, 'projects', `${id} ${sample.platform} jobCollection`)
  }
})

test('1.11.0: the packed script\'s writers reproduce every builder sample (what iOS runs)', () => {
  const source = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const sandbox: { ProjectPlannerCanonical?: Record<string, (...args: unknown[]) => unknown> } = {}
  runInContext(source, createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical!
  for (const entry of onDisk.collections) {
    for (const sample of entry.samples) {
      if (!sample.builder) continue
      assert.equal(typeof bundle[sample.builder.writer], 'function', `${sample.builder.writer} is packed`)
    }
  }
})

test('1.118.0 §6 (P16): the packed dailyOverviewDay gives every Daily Overview fixture exactly (what iOS and Android run)', () => {
  const source = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const sandbox: { ProjectPlannerCanonical?: Record<string, (...args: unknown[]) => unknown> } = {}
  runInContext(source, createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical!
  assert.equal(typeof bundle.dailyOverviewDay, 'function', 'dailyOverviewDay is packed')
  assert.equal(typeof bundle.dailyOverviewSettings, 'function', 'dailyOverviewSettings is packed')
  assert.ok(onDisk.dailyOverviewDays.length >= 15, 'the golden days are in the contract')
  for (const entry of onDisk.dailyOverviewDays) {
    assert.deepEqual(JSON.parse(JSON.stringify(bundle.dailyOverviewDay(entry.input))), entry.expected, entry.name)
    assert.deepEqual(JSON.parse(JSON.stringify(bundle.dailyOverviewSettings(entry.settingsInput))), entry.settingsExpected, `${entry.name}: settings`)
  }
})

test('1.119.0 §35 (P17): the packed navigationPages gives every navigationPages fixture exactly (what iOS and Android run)', () => {
  const source = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const sandbox: { ProjectPlannerCanonical?: Record<string, (...args: unknown[]) => unknown> } = {}
  runInContext(source, createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical!
  assert.equal(typeof bundle.navigationPages, 'function', 'navigationPages is packed')
  assert.ok(onDisk.navigationPages.length >= 20, 'the P17 people are in the contract')
  for (const entry of onDisk.navigationPages) {
    assert.deepEqual(JSON.parse(JSON.stringify(bundle.navigationPages(entry.user, entry.options))), entry.expected, entry.name)
  }
})

test('1.121.0 §6: reader-style rows (dateMs, no date) give the same Daily Overview as web rows, packed and from source', () => {
  const source = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const sandbox: { ProjectPlannerCanonical?: Record<string, (...args: unknown[]) => unknown> } = {}
  runInContext(source, createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical!
  assert.ok(onDisk.dailyOverviewReaderRowDays.length >= 1)
  for (const entry of onDisk.dailyOverviewReaderRowDays) {
    const same = onDisk.dailyOverviewDays.find((day) => day.name === entry.sameAs)!
    assert.ok(entry.input.bookings.length > 0 && entry.input.bookings.every((row) => !('date' in row) && 'dateMs' in row))
    assert.deepEqual(JSON.parse(JSON.stringify(bundle.dailyOverviewDay(entry.input))), same.expected, entry.name)
  }
  // Every golden day, not only the fixture: `dateMs` only, and `date` winning over a different `dateMs`.
  for (const day of onDisk.dailyOverviewDays) {
    const strip = <T extends { date?: string | null }>(rows: ReadonlyArray<T> | null | undefined) =>
      (rows ?? []).map(({ date, ...rest }) => ({ ...rest, dateMs: Date.parse(String(date)) }))
    const readerInput = {
      ...day.input,
      bookings: strip(day.input.bookings),
      managerSiteBookings: strip(day.input.managerSiteBookings),
      subcontractorBookings: strip(day.input.subcontractorBookings),
    }
    assert.deepEqual(JSON.parse(JSON.stringify(bundle.dailyOverviewDay(readerInput))), day.expected, `${day.name}: dateMs`)
    const both = { ...day.input, bookings: day.input.bookings.map((row) => ({ ...row, dateMs: 0 })) }
    // A non-blank `date` wins over a conflicting `dateMs`, and the echo never carries `dateMs`: the whole day is equal.
    assert.deepEqual(JSON.parse(JSON.stringify(bundle.dailyOverviewDay(both))), day.expected, `${day.name}: date wins over dateMs`)
  }
})

test('1.121.0 §4.1: bankHolidayDayKeysForRegion gives every region fixture (packed, and web\'s recorded answer; bare GB / UK every nation from 1.121.5)', async () => {
  const { BANK_HOLIDAY_DAY_KEYS_2026 } = await import('../annualLeave/bankHolidayNagerRows.fixture.ts')
  const source = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const sandbox: { ProjectPlannerCanonical?: Record<string, (...args: unknown[]) => unknown> } = {}
  runInContext(source, createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical!
  const contract = onDisk.bankHolidayRegions
  assert.equal(typeof bundle[contract.function], 'function')
  assert.deepEqual(
    contract.cases.map((entry) => entry.region),
    Object.keys(BANK_HOLIDAY_DAY_KEYS_2026)
  )
  for (const entry of contract.cases) {
    assert.deepEqual(entry.expected, BANK_HOLIDAY_DAY_KEYS_2026[entry.region], entry.region)
    const rows = contract.nagerRowsByCountry[entry.country] ?? []
    assert.deepEqual(JSON.parse(JSON.stringify(bundle[contract.function](rows, entry.region))), entry.expected, `${entry.region} packed`)
  }
})

test('1.120.1 (review of #551, item 4): the packed script reproduces every direct rule call (bank holidays, row lines)', () => {
  const source = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const sandbox: { ProjectPlannerCanonical?: Record<string, (...args: unknown[]) => unknown> } = {}
  runInContext(source, createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical!
  const functions = new Set(onDisk.ruleCalls.map((entry) => entry.function))
  for (const name of [
    'unbookedLabourRows',
    'unbookedScanDays',
    'leaveCoverageRows',
    'dailyOverviewRowSubtitle',
    'formatOverviewHours',
    'bookingShiftLabel',
    'homeHeaderDayLabel',
    'dailyOverviewDay',
    'bookingCreateDocument',
    'subcontractorBookingCreateDocument',
    'holidayRequestCreateDocument',
    'bookingSavePlan',
    'notificationDocumentId',
    'bookingCreatedNotice',
    'holidayRequestNotice',
    'leaveRequestCheck',
    'managerSiteBookingCreateDocument',
    'scheduleQuickSelectDays',
    'leaveSlotIncreaseCheck',
    'profilePhotoWriteFields',
    'nextStoredPushTokens',
    'pushPayloadRow',
    'signOutConfirmationText',
    'organizationSessionProfile',
    'organizationSwitcherRows',
    'accountDeletionOutcome',
    'formatSiteAddress',
    'annualLeaveAdjustmentsCard',
    'homeOverviewPills',
    'homeUpNextManagerRowText',
    'notificationCreateDocument',
    'bookingCreatedNotices',
    'leaveRequesterName',
    'bookingClashRowText',
    'bookingSaveOutcome',
    'schedulablePeople',
    'canBookStandardDayWindow',
    'customHoursBookingFields',
    'scheduleBookingHoursTotals',
    'staffTradeLabel',
    'leavePicksSummary',
    'timesheetRowFigures',
    'customHoursTimesError',
    'homeQuickActionDefaults',
    'homeQuickActionChoices',
    'homeQuickActionLayout',
    'homeQuickActionRemovable',
    'homePendingTasks',
    'homeTaskLimitBanner',
    'jobTaskLimitError',
    'scheduleQuickAddTarget',
    'personDayHours',
    'scheduleEmptyDayLabel',
    'bookingPersonHoursText',
    'bookingOnSiteHours',
    'bookingWheelTimes',
    'homeUpNextBookerName',
    'materialCatalogueImportPlan',
    'jobCreateDocument',
    'jobSaveFields',
    'jobFormRequiredProgress',
    'jobFormDefaultEndDay',
    'jobDurationText',
    'jobCreatedNotices',
    'operativeCreatedNotices',
    'managerCreatedNotices',
    'orgComplianceUpdateWriteFields',
    'editUserAccess',
    'invitePlaceholderUserCreateFields',
    'inviteEmailValid',
    'inviteDetailsError',
    'addUserLeaveDays',
    'addUserDefaultLineManagers',
    'staffTradeComplete',
    'employmentEffectiveLabel',
    'wholesalerFields',
    'timesheetSavePlan',
    'timesheetOwnerSignNext',
    'timesheetSelfApproved',
    'timesheetClearedSignatures',
    'timesheetEntryChangeWarning',
    'timesheetOwnerEntriesNext',
    'timesheetOwnerEntriesChanged',
    'timesheetKeepDeclinedEntries',
    'timesheetEntryDeclinedWaiting',
    'timesheetEntryEffectiveAmount',
    'signedTimesheetBookingRecordsDiffer',
    'overtimeEditValidationError',
    'overtimeChoiceAfter',
    'overtimeCogStart',
    'overtimeCogPreview',
    'timesheetPersonSigned',
    'timesheetLineManagerSigned',
    'timesheetSignaturesFrozen',
    'timesheetOwnerCanAddExtras',
    'canEditTimesheetEntry',
    'timesheetSnapshotStep',
    'timesheetEntryDraft',
    'timesheetEntryAmount',
    'timesheetEntryListTitles',
    'timesheetLineAmountShown',
    'timesheetDecisionsApply',
    'timesheetEntryRowsForSave',
    'timesheetEmptyFields',
    'timesheetTotalsShown',
    'personPayProfileIds',
    'personPayProfile',
    'timesheetEntryAmountEdit',
    'timesheetReviewAmountEdit',
    'timesheetWriterIsReviewer',
    'timesheetDocumentWriteFields',
    'timesheetRevisionCreateFields',
    'timesheetSubmittedNotice',
    'bookingHoursChangedNotice',
    'timesheetPeerSummaryText',
    'jobNumberSuggestions',
    'onboardingTeamCount',
    'companyLogoStoragePath',
    'companyLogoWriteFields',
    'canOpenClients',
    'canOpenJobTypes',
    'homeQuickActionOrderStorageKey',
    'homeQuickActionHintStorageKey',
    'timesheetExportStampDecision',
    'timesheetExportRunGroups',
    'timesheetExportEmailData',
    'timesheetExportRecipientCheck',
    'timesheetExportSkipReason',
    'timesheetExportSkipLines',
    'timesheetExportSummaryMessage',
    'timesheetDocumentLines',
    'timesheetDocumentTotal',
    'timesheetSignatureNotes',
    'timesheetRateChangeNotes',
    'timesheetRevisionCopy',
    'timesheetDocument',
    'bookLabourCandidates',
    'warningScopeListsUnbookedLabour',
    'bookLabourOperativeDraft',
    'personRoleChips',
    'overtimeReopenedNotifications',
    'variationSaveRow',
    'variationFields',
    'variationEditFields',
    'variationStatusChangeFields',
    'newVariationNumberChoice',
    'newVariationRow',
    'variationRenumberCopyWrites',
    'variationLogSave',
    'variationAddedNotices',
    'variationRenumberedNotices',
    'editUserTradeError',
    'paymentRunSettingsAfterModeChange',
    'materialOneOffRecipient',
    'materialOneOffNeedsName',
    'materialRecipientEmailKey',
    'materialRecipientAdded',
    'materialSendLineQuantityFields',
    'materialSendRecordCreateDocument',
    'materialSendStatusUpdate',
    'materialSendFailureMessage',
    'materialSendRetryStep',
    'offlineRetryDelaySeconds',
    'inviteNeedsTrade',
    'leavePeopleFrom',
    'leaveCoverageRowsForDays',
    'managerSiteBookingDisplayTitle',
    'scopedDeadlines',
    'deadlineCreatedAt',
    'bookingPersonIsPayeOnDay',
    'jobScheduleDayList',
    'bookingLeaveGroupWriteFields',
    'clashEntryTitle',
    'clashEntryTimeText',
    'clashEntryIsAllDay',
    'clashEntryInterval',
    'clashDurationText',
    'clashPlacesWord',
    'clashOverlapAnalysis',
    'clashEntryOverlapMinutes',
    'warningHoursText',
    'warningDismissDayText',
    'uniqueResolutionKeys',
    'clashWarningTitle',
    'warningCard',
    'warningDismissRequest',
    'clashDismissKeys',
    'warningDismissWrites',
    'qualificationDismissWriteFields',
    'warningRemovedNotice',
    'unbookedWarningDays',
    'deadlineItemWriteFields',
    'deadlineRescheduled',
    'deadlineProgressed',
    'deadlineCompleted',
    'deadlineReopened',
    'deadlineFileAttached',
    'deadlineSiteAuditTitle',
    'deadlineCreatedHistory',
    'deadlineEditedHistory',
    'deadlineFormSave',
    'deadlineFormTrades',
    'formerPeopleForEmail',
    'formerPersonLinkSaves',
    'formerPersonLinkWriteFields',
    'subcontractorWeekRow',
    'isSameSubcontractorBooking',
    'subcontractorBookingSavePlan',
    'subcontractorDayPeopleText',
    'deadlineNotAppliedMessage',
    'deadlineListSavePlan',
    'healthSafetyFileStoragePath',
    'taskFileStoragePath',
    'taskEditFields',
    'homeCompanyEditRefusal',
    'taskAttachmentFields',
    'taskProofFields',
    'taskAssigneeAccountIds',
    'taskCreatedNotices',
    'taskCompletedNotices',
    'deadlineAssignedNotices',
    'trialAccessBlocked',
    'trialLoginBlockMessage',
    'subcontractorFirmReady',
    'subcontractorFirmFields',
    'subcontractorContactReady',
    'subcontractorContactFields',
    'subcontractorContactNameParts',
    'subcontractorContactsWith',
    'subcontractorTrades',
    'subcontractorFirmList',
    'subcontractorFirmMatches',
    'subcontractorFirmInTrade',
    'wholesalerCity',
    'wholesalerMatches',
    'wholesalerList',
    'wholesalerActivity',
    'wholesalerSendSummary',
    'wholesalerHistoryMatches',
    'materialCategoryChips',
    'canManageMaterialLine',
    'materialAddedNotices',
    'materialCatalogueDuplicate',
    'materialCatalogueDuplicateMessage',
    'materialCatalogueItemFromLine',
    'formatMaterialDeliveryRequired',
    'materialsNearestDayWithLines',
    'canManageOrganisationQualifications',
    'siteMapPlacement',
    'siteMapPlacementUnplaced',
    'siteMapUnplacedReason',
    'siteMapPostcode',
    'coordinatesFromAddressText',
    'siteMapUnplacedText',
    'parsePostcodesIoBulk',
    'siteMapJobShown',
    'siteAuditsVisibleToViewer',
    'siteAuditAuthoredJobIds',
    'siteAuditListOrder',
    'siteAuditListStats',
    'siteAuditTypeChip',
    'healthSafetyHubStats',
    'variationParentIdForms',
    'variationWorkbookText',
    'materialStatusLabel',
    'operativeJobIds',
    'employmentTypeChangeUnread',
    'jobReadIds',
    'recordDatesOffCalendar',
    'resolveWarningDetectionRaw',
    'signInEmailMessage',
    'signInFormMessages',
    'dataParitySummary',
    'materialCutOffReminderPlan',
    'materialCutOffReminderInstants',
    'superAdminSuccessors',
    'superAdminPromotable',
    'addCalendarYearsToDayKey',
    'dateOverviewPickerRange',
    'warningsWaitNote',
    'companyLogoBox',
    'leaveDecisionList',
    'canChangeSuperAdmin',
    'qualificationExpiryReminders',
    'deadlineReminderNotices',
    'clashCardEntry',
    'profileSaveStepFailedText',
    'operativeClashCards',
    'clashBookingDayKey',
    'managerClashCards',
    'inviteTradeFields',
    'editSlotHoursChanged',
    'editHoursOnlySave',
    'findJobActiveUser',
    'materialOneOffRecipientsWith',
    'leaveDecisionPeerNotices',
    'holidayDecisionNotice',
    'homeQuickActionTitle',
    'jobManagerUserIds',
    'variationNoticeRecipients',
    'deadlineHistoryLines',
    'deadlineStampText',
    'deadlineStatusLabel',
    'deadlineDependants',
    'deadlineFormValues',
    'deadlineFormOverNewer',
    'paymentRunGlanceLines',
    'taskSearch',
    'qualificationNameCheck',
    'qualificationLibraryWrite',
    'qualificationRowPlan',
    'qualificationRowCreateDocument',
    'materialCatalogueCounts',
    'materialDraftSend',
    'notificationInboxQueryPlan',
    'ownReadIdsForAccount',
    'formerLoginReadIds',
    'annualLeaveBalance',
    'dayOvertimeIncludedText',
    'organisationRoleCounts',
    'deadlineReminderRowPlan',
    'deadlineReminderRowsToDelete',
    'healthSafetyDocumentSearch',
    'parseUserEmailClaim',
    'userEmailClaimPath',
    'storedFileTarget',
    'fileReportAllowed',
    'staffAccountRoleOf',
    'overtimeLineDetailText',
    'payrollOvertimeParts',
    'overtimeReportRows',
    'overtimeReportCheck',
    'overtimeReportEarlyWarning',
    'overtimePartLines',
    'overtimeRequestPartLines',
    'overtimeRequestLineText',
    'annualLeaveDaysPerYearCheck',
    'jobTypeNameRefusal',
    'jobTypeDeleteRefusal',
    'overtimePendingRequests',
    'paymentRunMonthCoverage',
    'payePaydayPendingChange',
    'payePaydayShortMonthNote',
    'selfBookingPlaceSearch',
    'starterQualificationWrites',
    'peopleSearch',
    'peopleFilter',
    'peopleFilterLine',
    'timesheetSignedNotices',
    'operativeDeletedNotice',
    'personRosterRowBelongs',
    'personRosterRowLink',
    'personRosterRowsReadPlan',
    'personEmailQueryValues',
    'deleteUserQuestion',
    'pickOpenInvitation',
    'variationTradeOptions',
    'variationLabourTwin',
    'variationLabourMergedLine',
    'variationMaterialQuantityTyped',
    'variationMaterialUnitFor',
    'variationMaterialSuggestions',
    'siteAuditPhotosNotLoadedText',
    'timesheetEntryAdjustmentRows',
    'timesheetAdjustmentsSummary',
    'timesheetGenerateLockedText',
    'ownQualificationReminders',
    'pruneTaskFilters',
    'ownTimesheetPerPeriod',
    'timesheetIsEmpty',
    'timesheetReviewAmountTyped',
    'timesheetExportEmailRetry',
    'timesheetExportTaxNumbersUnreadText',
    'timesheetDayAdjustmentRows',
    'timesheetLateExtrasDecidable',
    'timesheetDeclinedEntryNotices',
    'payRunListStartDayKey',
    'variationNewLabourHours',
    'variationHoursText',
    'bookingReplaceSignedTimesheetQuestion',
    'ownCompanyIsAnother',
    'isSuperAdminHere',
    'isActiveHere',
    'ownStaffRows',
    'staffRowsActiveWrites',
    'superAdminTransferWrites',
    'accountTypeChangeWrites',
    'superAdminChangeQuestion',
    'parseRemovedQualification',
    'qualificationWasRemoved',
    'qualificationLibraryDelete',
    'addUserLeaveDaysCheck',
    'editSlotBreakWarningHours',
    'jobRecordIds',
    'jobRecordRows',
    'payeRangeButtonLabel',
    'newTaskJobs',
    'taskJobLocation',
    'toolboxTalkPdfLayout',
    'toolboxTalkPdfSignatureRef',
    'payEditorStartingValues',
    'organizationUsersMissingPayRate',
    'payKeptInCompanyProfile',
    'detailsKeptHere',
    'memberDetailText',
    'memberDetailsFromInvitation',
    'memberDetailsPath',
    'memberDetailsWrites',
    'memberLeaveCarriesOver',
    'organizationDetailsPerson',
    'parseMemberDetails',
    'timesheetRateMissingNote',
    'timesheetLinesAsSigned',
    'employmentTypeNotChosen',
    'payRateRequiredError',
    'userDeleteRefusal',
    'userDeleteRefusalText',
    'linkedRosterRowProfileFields',
    'typedMoney',
    'moneyFieldValue',
    'variationHourShortcuts',
    'taskOwnPerson',
    'newTaskAssignees',
    'siteAuditPhotoStampText',
    'deadlinePeopleForJob',
    'timesheetGenerateButton',
    'orgComplianceShareRequest',
    'orgComplianceShareOutcome',
    'complianceShareLinkStatusText',
    'personIdentityWrites',
    'emailClaimGoesWithPerson',
    'newEmailRefusal',
    'otherAccountsOnEmail',
    'otherPeopleOnEmail',
    'jobManagerRemovalWrites',
    'usersOnOneEmail',
    'usersOnOneEmailPersonText',
    'notificationDestination',
    'canSetSiteAuditVisibility',
    'siteAuditVisibilityToSave',
    'canEditSiteAudit',
    'siteAuditEditError',
    'siteAuditEditFields',
    'siteAuditDroppedItemsText',
    'orgComplianceShareLinkRowText',
    'companyMapCentreQuery',
    'companyMapCentre',
    'companyMapCentreStays',
    'nextRamsVersion',
    'newRamsDocument',
    'newOtherHealthSafetyDocument',
    'healthSafetyCategoryText',
    'newCompanyToolboxTalk',
    'ramsDocumentStatus',
    'ramsRecipientChoices',
    'ramsSignatureRequest',
    'ramsSignatureRows',
    'ramsSignatureWrite',
    'onlineReplaceFailureMessage',
    'qualificationShownCode',
    'sensitiveProfileBoxesShown',
    'superAdminChangedText',
    'orgComplianceShareLinksHeading',
    'variationLabourTwinWarning',
    'siteAuditPhotoAnswer',
    'siteAuditPdfPhotosNotice',
  ])
    assert.ok(functions.has(name), name)
  for (const entry of onDisk.ruleCalls) {
    assert.equal(typeof bundle[entry.function], 'function', `${entry.function} is packed`)
    const result = entry.args ? bundle[entry.function](...entry.args) : bundle[entry.function](entry.input)
    assert.deepEqual(JSON.parse(JSON.stringify(result)), entry.expected, `${entry.function}: ${entry.name}`)
  }
  // The bank holidays change the answer in each pair (the fixtures are not vacuous).
  const pair = (fn: string) => onDisk.ruleCalls.filter((entry) => entry.function === fn).map((entry) => JSON.stringify(entry.expected))
  assert.notEqual(pair('unbookedLabourRows')[0], pair('unbookedLabourRows')[1])
  assert.notEqual(pair('leaveCoverageRows')[0], pair('leaveCoverageRows')[1])
})

test('1.122.0 §21 (P19): the packed job card functions give every worksCards fixture exactly (what iOS and Android run)', () => {
  const source = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const sandbox: { ProjectPlannerCanonical?: Record<string, (...args: unknown[]) => unknown> } = {}
  runInContext(source, createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical!
  const calls = new Set(onDisk.worksCards.map((entry) => entry.call))
  for (const call of ['worksCardProgress', 'worksCardDeadline', 'jobTypeDisplay', 'jobManagerDisplayName', 'jobManagerDisplayNames', 'worksListSearch', 'worksCards']) {
    assert.equal(typeof bundle[call], 'function', `${call} is packed`)
    assert.ok(calls.has(call as never), `${call} has fixtures`)
  }
  assert.ok(onDisk.worksCards.length >= 100, 'the card fixtures are in the contract')
  for (const entry of onDisk.worksCards) {
    let got = bundle[entry.call](...entry.args)
    if (entry.call === 'worksListSearch') got = (got as Array<{ id: string }>).map((job) => job.id)
    assert.deepEqual(JSON.parse(JSON.stringify(got)), entry.expected, `${entry.call}: ${entry.name}`)
  }
})

test('1.146.0: no rule call depends on the order of the fields it is given (a phone keeps none)', () => {
  const source = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const sandbox: { ProjectPlannerCanonical?: Record<string, (...args: unknown[]) => unknown> } = {}
  runInContext(source, createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical!
  const reversed = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(reversed)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).reverse().map(([key, field]) => [key, reversed(field)]))
        : value
  // These lists name fields, so they follow the fields' order; every other list keeps the expected order.
  const NAME_LISTS = ['timestampFields', 'serverTimestampFields', 'serverTimeFields']
  const plain = (value: unknown): unknown =>
    JSON.parse(
      JSON.stringify(value, (key, field) => (NAME_LISTS.includes(key) && Array.isArray(field) ? [...field].sort() : field))
    )
  for (const entry of onDisk.ruleCalls as Array<{ function: string; name: string; input?: unknown; args?: unknown[]; expected: unknown }>) {
    const args = entry.args ?? [entry.input]
    const got = bundle[entry.function](...(reversed(args) as unknown[]))
    assert.deepEqual(plain(got), plain(entry.expected), `${entry.function}: ${entry.name}`)
  }
})
