/**
 * Cross-platform contract cases for the rules moved for Android's last screens (P28, P26, P12, P117, P140, P243, P270,
 * P510, P680, P681, P695). `ruleCallCases` adds them; iOS and Android run each through the packed script.
 */
import {
  canChangeSuperAdmin,
  coordinatesFromAddressText,
  dataParitySummary,
  deadlineReminderNotices,
  healthSafetyHubStats,
  materialCutOffReminderInstants,
  materialCutOffReminderPlan,
  materialStatusLabel,
  operativeJobIds,
  parsePostcodesIoBulk,
  qualificationExpiryReminders,
  resolveWarningDetectionRaw,
  signInEmailMessage,
  signInFormMessages,
  siteAuditAuthoredJobIds,
  siteAuditListOrder,
  siteAuditListStats,
  siteAuditTypeChip,
  siteAuditsVisibleToViewer,
  siteMapJobShown,
  siteMapPlacement,
  siteMapPlacementUnplaced,
  siteMapPostcode,
  siteMapUnplacedReason,
  siteMapUnplacedText,
  superAdminSuccessors,
  variationParentIdForms,
  variationWorkbookText,
} from '.'

export type LaunchJCase = { function: string; name: string; args: unknown[]; expected: unknown }

export function launchJCases(): LaunchJCase[] {
  const out: LaunchJCase[] = []
  const add = (fn: string, name: string, args: unknown[], rule: (...args: never[]) => unknown) =>
    out.push({ function: fn, name, args, expected: JSON.parse(JSON.stringify(rule(...(args as never[])) ?? null)) })

  // P28: the site map.
  const zone = 'Europe/London'
  const postcodes = { 'SW1X 9HR': { latitude: 51.4978, longitude: -0.1611 }, 'ZZ9 9ZZ': null }
  const placements: Array<[string, unknown[]]> = [
    ['the stored pin wins', [{ usesMapPinForLocation: true, latitude: 51.5, longitude: -0.12, postcode: 'SW1X 9HR' }, postcodes]],
    ['"lat, lng" typed as the address', [{ addressLine1: '51.5074, -0.1278' }, {}]],
    ['a postcode already looked up', [{ addressLine1: '1 High St', townCity: 'London', postcode: 'sw1x9hr' }, postcodes]],
    ['a postcode still to look up', [{ addressLine1: '1 High St', townCity: 'London', postcode: 'EC1A 1BB' }, postcodes]],
    ['a lookup that failed', [{ addressLine1: '1 High St', townCity: 'London', postcode: 'EC1A 1BB' }, {}, ['EC1A 1BB']]],
    ['a postcode nobody knows', [{ addressLine1: '1 High St', townCity: 'London', postcode: 'ZZ9 9ZZ' }, postcodes]],
    ['an address with no postcode', [{ addressLine1: '1 High St', townCity: 'London' }, {}]],
    ['no address', [{}, {}]],
  ]
  for (const [name, args] of placements) {
    add('siteMapPlacement', name, args, siteMapPlacement as never)
    const placed = siteMapPlacement(...(args as Parameters<typeof siteMapPlacement>))
    add('siteMapPlacementUnplaced', name, [placed], siteMapPlacementUnplaced as never)
    add('siteMapUnplacedReason', name, [placed], siteMapUnplacedReason as never)
  }
  add('siteMapPostcode', 'read out of the address lines', [{ addressLine1: '1 High St, London sw1x 9hr' }], siteMapPostcode as never)
  add('coordinatesFromAddressText', 'out of range', ['151.5, -0.1'], coordinatesFromAddressText)
  add('siteMapUnplacedText', 'nothing to say', [0, 0], siteMapUnplacedText)
  add('siteMapUnplacedText', 'one', [1, 0], siteMapUnplacedText)
  add('siteMapUnplacedText', 'some lookups failed', [3, 2], siteMapUnplacedText)
  add('parsePostcodesIoBulk', 'a found and an unknown postcode', [
    { result: [{ query: 'SW1X 9HR', result: { latitude: 51.4978, longitude: -0.1611 } }, { query: 'ZZ9 9ZZ', result: null }] },
  ], parsePostcodesIoBulk)
  const mapJob = { id: 'J1', collection: 'projects', isLive: true, startDayKey: '2026-01-01', endDayKey: '2026-11-30' }
  const shown = { includeCompleted: false, dayKey: '2026-12-16', timeZone: zone }
  add('siteMapJobShown', 'completed, toggle off', [mapJob, shown], siteMapJobShown as never)
  add('siteMapJobShown', 'completed, toggle on', [mapJob, { ...shown, includeCompleted: true }], siteMapJobShown as never)
  add('siteMapJobShown', 'completed but booked that day', [mapJob, { ...shown, bookedThatDay: true }], siteMapJobShown as never)
  add('siteMapJobShown', 'inactive never', [{ ...mapJob, isLive: false }, { ...shown, includeCompleted: true, bookedThatDay: true }], siteMapJobShown as never)

  // P28: site audits.
  const audits = [
    { id: 'A1', projectId: 'J1', createdByUserId: 'u-op', visibleToOperatives: false, type: 'Snags', authorName: 'Pat Lee', dateMs: 1766000000000, createdAtMs: 1766000500000, items: [{ imageURL: 'https://x.test/1.jpg' }, { imageURL: '' }] },
    { id: 'A2', projectId: 'J1', createdByUserId: 'u-mg', visibleToOperatives: true, type: 'pre-start check', authorName: 'Sam Boss', dateMs: 1766500000000, createdAtMs: 1765900000000, items: [{ imageURL: 'https://x.test/2.jpg' }] },
    { id: 'A3', projectId: 'J2', createdByUserId: 'u-mg', visibleToOperatives: false, type: '', authorName: '', dateMs: null, createdAtMs: null, items: [] },
  ]
  add('siteAuditsVisibleToViewer', 'an operative: their own (under a former id) and the shared ones', [audits, { operativeMode: true, viewerIds: ['u-new', 'u-op'] }], siteAuditsVisibleToViewer as never)
  add('siteAuditsVisibleToViewer', 'a manager sees them all', [audits, { operativeMode: false, viewerIds: ['u-mg'] }], siteAuditsVisibleToViewer as never)
  add('siteAuditAuthoredJobIds', 'jobs holding an audit they wrote', [audits, ['u-new', 'u-op']], siteAuditAuthoredJobIds)
  for (const typeReading of ['stored', 'grouped', 'general'] as const) {
    add('siteAuditListStats', `types read as ${typeReading}`, [audits, { typeReading }], siteAuditListStats)
    add('siteAuditTypeChip', `an unknown type read as ${typeReading}`, ['Damp survey', typeReading], siteAuditTypeChip)
  }
  add('siteAuditListStats', 'no audits', [[], { typeReading: 'general' }], siteAuditListStats)
  // By the audit date's day in the company's zone, then the one made last. `midday` and `midnight` are one day in London.
  const listed = [
    { id: 'B-BACKDATED', dateMs: Date.UTC(2026, 10, 2), createdAtMs: Date.UTC(2026, 11, 20, 9) },
    { id: 'a-midday', dateMs: Date.UTC(2026, 11, 10, 12), createdAtMs: Date.UTC(2026, 11, 10, 12) },
    { id: 'A-MIDNIGHT', dateMs: Date.UTC(2026, 11, 10), createdAtMs: Date.UTC(2026, 11, 11, 8) },
    { id: 'no-date', dateMs: null, createdAtMs: Date.UTC(2026, 11, 5, 9) },
    { id: 'late', dateMs: Date.UTC(2026, 11, 9, 23, 30), createdAtMs: Date.UTC(2026, 11, 12, 8) },
    { id: 'z-same', dateMs: Date.UTC(2026, 10, 2), createdAtMs: Date.UTC(2026, 11, 20, 9) },
    { id: 'nothing', dateMs: null, createdAtMs: null },
  ]
  add('siteAuditListOrder', 'by audit date, the same day the one made last first', [listed, 'Europe/London'], siteAuditListOrder as never)
  add('siteAuditListOrder', 'the day is the company\'s own', [listed, 'Europe/Paris'], siteAuditListOrder as never)
  add('siteAuditListOrder', 'no audits', [null, null], siteAuditListOrder as never)

  // P28: health & safety hub.
  const nowMs = Date.UTC(2026, 11, 16, 10, 0)
  const issues = [
    { id: 'T1', status: 'awaiting', issuedAtMs: nowMs - 86_400_000 },
    { id: 'T2', status: 'complete', issuedAtMs: nowMs - 2 * 86_400_000 },
    { id: 'T3', status: 'scheduled', publishAtMs: nowMs + 86_400_000 },
  ]
  const signatures = [
    { id: 'S1', issueId: 'T1', userId: 'u1', status: 'signed' },
    { id: 'S2', issueId: 'T1', userId: 'u2', status: 'pending' },
    { id: 'S3', issueId: 'T3', userId: 'u1', status: 'pending' },
    { id: 'S4', issueId: 'T2', userId: 'U1', status: 'signed' },
  ]
  add('healthSafetyHubStats', 'issued, scheduled and signed', [{ issues, signatures, ramsDocuments: [{ id: 'R1' }], nowMs }], healthSafetyHubStats as never)
  add('healthSafetyHubStats', 'signed under a former id: not waited for', [{
    issues: [{ id: 'T1' }],
    signatures: [
      { id: 'S1', issueId: 't1', userId: 'OLD-1', status: 'signed' },
      { id: 'S2', issueId: 'T1', userId: 'U1', status: 'pending' },
      { id: 'S3', issueId: 'T1', userId: 'U2', status: 'pending' },
    ],
    roster: [{ id: 'U1', formerUserIds: ['old-1'] }, { id: 'U2' }],
    nowMs,
  }], healthSafetyHubStats as never)
  add('healthSafetyHubStats', 'an empty job', [{ issues: [], signatures: [], nowMs }], healthSafetyHubStats as never)

  // P28 / P140: variations.
  add('variationParentIdForms', 'a lower-case job id also under its capitals', ['3f2504e0-4f89-41d3-9a0c-0305e82c3301'], variationParentIdForms)
  add('variationParentIdForms', 'an id that is not a UUID also under its derived one', ['job_42'], variationParentIdForms)
  add('variationParentIdForms', 'capitals only once', ['3F2504E0-4F89-41D3-9A0C-0305E82C3301'], variationParentIdForms)
  const workbook = { companyName: 'Acme Ltd', jobNumber: 'C646', jobName: 'Lancelot Place', generatedAtMs: Date.UTC(2026, 6, 1, 13, 5), generatedBy: 'Sam Boss', timeZone: zone, count: 4 }
  add('variationWorkbookText', 'summer time', [workbook], variationWorkbookText)
  add('variationWorkbookText', 'nobody named, no job number', [{ ...workbook, jobNumber: '', generatedBy: null, count: 0 }], variationWorkbookText)

  // P510: material statuses.
  for (const raw of ['draft', 'sentForQuote', 'quoted', 'order_placed', 'something else'])
    add('materialStatusLabel', raw, [raw], materialStatusLabel)

  // P26: an operative's jobs, and the stored warning settings.
  add('operativeJobIds', 'a task and no booking still gives the job', [
    { ids: ['U1', 'OLD-1'], email: 'op@x.test', role: { isAdmin: false, isManager: false, isOperativeMode: true } },
    { bookings: [{ operativeId: 'u1', projectId: 'J-BOOKED', status: 'Confirmed' }], tasks: [{ projectId: 'J-TASK', assignedOperativeIds: ['old-1'] }], deadlineJobIds: ['J-DEADLINE', 'j-task'] },
  ], operativeJobIds as never)
  const nested = { excludedUserIdsFromUnbookedWarnings: ['u9'], clashLookaheadDays: 3 }
  add('resolveWarningDetectionRaw', 'top level wins, excluded people from the older place', [{ detectClashes: true }, nested], resolveWarningDetectionRaw)
  add('resolveWarningDetectionRaw', 'a stored empty list stays empty', [{ excludedUserIdsFromUnbookedWarnings: [] }, nested], resolveWarningDetectionRaw)
  add('resolveWarningDetectionRaw', 'only the older place', [null, nested], resolveWarningDetectionRaw)

  // P12: the signed-out forms.
  for (const email of ['', ' sam@x.test ', 'sam@x', 'sam x@x.test', `${'a'.repeat(250)}@x.test`]) add('signInEmailMessage', email.slice(0, 20) || 'blank', [email], signInEmailMessage)
  add('signInFormMessages', 'both missing', [{ email: ' ', password: ' ' }], signInFormMessages)
  add('signInFormMessages', 'ready to send', [{ email: 'sam@x.test', password: 'secret' }], signInFormMessages)

  // P117: a data check that compared nothing.
  const entry = { atMs: Date.UTC(2026, 10, 11, 14, 5), trigger: 'open', ok: true, mismatches: [] }
  add('dataParitySummary', 'nothing compared', [{ entry: { ...entry, checked: [], skipped: [{ key: 'projects', reason: 'serverCountUnavailable' }, { key: 'tasks', reason: 'notListening' }, { key: 'clients', reason: 'serverCountUnavailable' }] }, timeZone: zone }], dataParitySummary as never)
  add('dataParitySummary', 'everything matched', [{ entry: { ...entry, checked: ['projects'], skipped: [] }, timeZone: zone }], dataParitySummary as never)

  // P243: reminders a phone sets on itself.
  const cutOff = { materialOrderCutOff: true, materialCutOffHour: 15, materialCutOffMinute: 30, materialCutOffOnSaturday: true, materialCutOffOnSunday: false }
  add('materialCutOffReminderPlan', 'a manager, Saturday on', [{ user: { role: 'manager' }, materialCutOff: cutOff }], materialCutOffReminderPlan)
  add('materialCutOffReminderPlan', 'an operative gets none', [{ user: { role: 'operative', operativeMode: true }, materialCutOff: cutOff }], materialCutOffReminderPlan)
  add('materialCutOffReminderPlan', 'switched off', [{ user: { role: 'admin' }, materialCutOff: { ...cutOff, materialOrderCutOff: false } }], materialCutOffReminderPlan)
  add('materialCutOffReminderPlan', 'settings not loaded yet', [{ user: { role: 'admin' }, materialCutOff: null }], materialCutOffReminderPlan)
  add('materialCutOffReminderPlan', 'loaded, nothing stored: the defaults', [{ user: { role: 'admin' }, materialCutOff: {} }], materialCutOffReminderPlan)
  add('materialCutOffReminderPlan', 'an admin with a stray operative-mode flag', [{ user: { role: 'admin', adminAccess: true, operativeMode: true }, materialCutOff: cutOff }], materialCutOffReminderPlan)
  add('materialCutOffReminderPlan', 'an operative with a manager flag gets none', [{ user: { role: 'operative', manager: true }, materialCutOff: cutOff }], materialCutOffReminderPlan)
  const people = [
    { id: 'U-OP', email: 'pat@x.test', displayName: 'Pat Lee', isActive: true, role: 'operative', operativeMode: true, assignedManagerUserIds: ['u-lm'] },
    { id: 'U-OFF', email: 'off@x.test', displayName: 'Gone Away', isActive: false, role: 'operative', operativeMode: true, assignedManagerUserIds: ['U-LM'] },
    { id: 'U-LM', email: 'lm@x.test', displayName: 'Lou Manager', isActive: true, role: 'manager' },
  ]
  const operatives = [
    { id: 'R-OP', email: 'PAT@x.test', isActive: true, qualifications: [{ id: 'Q1', name: 'IPAF' }, { id: 'Q2', name: '' }], qualificationExpiryDates: { q1: '2026-05-31T09:00:00.000Z', Q2: '2026-03-02T00:00:00.000Z' } },
    { id: 'R-OFF', email: 'off@x.test', isActive: true, qualifications: [{ id: 'Q1', name: 'IPAF' }], qualificationExpiryDates: { Q1: '2026-05-31T09:00:00.000Z' } },
  ]
  const expiry = { people, operatives, nowMs: Date.UTC(2026, 1, 25, 12, 0), timeZone: zone }
  add('qualificationExpiryReminders', 'an operative: their own, a month back clamps, 09:00 across the clock change', [{ viewer: people[0], ...expiry }], qualificationExpiryReminders as never)
  add('qualificationExpiryReminders', 'a line manager: active reports only', [{ viewer: people[2], ...expiry }], qualificationExpiryReminders as never)
  const named = [
    { id: 'U-A', email: 'pat@x.test', firstName: 'Pat', surname: 'Lee', isActive: true, role: 'operative', operativeMode: true, assignedManagerUserIds: ['U-LM'] },
    { id: 'U-B', isActive: true, role: 'operative', operativeMode: true, assignedManagerUserIds: ['U-LM'] },
    people[2],
  ]
  const namedRows = [
    { id: 'R-A', email: 'pat@x.test', isActive: true, qualifications: [{ id: 'Q1', name: 'IPAF' }], qualificationExpiryDates: { Q1: '2026-10-26T00:00:00.000Z' } },
    { id: 'R-B', linkedUserId: 'U-B', isActive: true, qualifications: [{ id: 'Q1', name: 'IPAF' }], qualificationExpiryDates: { Q1: '2026-10-26T00:00:00.000Z' } },
  ]
  const october = Date.UTC(2026, 9, 10, 12, 0)
  add('qualificationExpiryReminders', 'names: first name and surname, nobody known is Someone; 25 October at 09:00 GMT', [{ viewer: people[2], people: named, operatives: namedRows, nowMs: october, timeZone: zone }], qualificationExpiryReminders as never)
  add('qualificationExpiryReminders', '1.200.0 a visitor on the address this company gave them', [{ viewer: people[2], people: [{ ...named[0], email: 'pat@home-company.test' }, people[2]], operatives: [namedRows[0]], nowMs: october, timeZone: zone, emailClaims: { 'pat@x.test': 'U-A' } }], qualificationExpiryReminders as never)
  const newYork = 'America/New_York'
  const newYorkRow = { ...namedRows[0], qualificationExpiryDates: { Q1: '2026-11-02T04:30:00.000Z' } }
  add('qualificationExpiryReminders', 'New York: the expiry day and 09:00 are New York days', [{ viewer: named[0], people: named, operatives: [newYorkRow], nowMs: october, timeZone: newYork }], qualificationExpiryReminders as never)
  const deadline = { title: 'First fix', location: 'Level 2', status: 'inProgress', dueDayKey: '2026-03-30', dueMs: null, reminderDaysBefore: 2 }
  add('deadlineReminderNotices', 'two days before and the due morning, across the clock change', [{ deadline, jobName: 'Lancelot Place', timeZone: zone }], deadlineReminderNotices)
  add('deadlineReminderNotices', 'no reminder asked, no place', [{ deadline: { ...deadline, reminderDaysBefore: null, location: '' }, jobName: '', timeZone: zone }], deadlineReminderNotices)
  add('deadlineReminderNotices', 'completed', [{ deadline: { ...deadline, status: 'complete' }, jobName: 'X', timeZone: zone }], deadlineReminderNotices)
  add('deadlineReminderNotices', 'the reminder on 25 October, 08:00 GMT', [{ deadline: { ...deadline, dueDayKey: '2026-10-26', reminderDaysBefore: 1 }, jobName: 'Lancelot Place', timeZone: zone }], deadlineReminderNotices)
  add('deadlineReminderNotices', 'New York, either side of its clock change', [{ deadline: { ...deadline, dueDayKey: null, dueMs: Date.UTC(2026, 10, 3, 4, 30) }, jobName: 'Lancelot Place', timeZone: newYork }], deadlineReminderNotices)
  add('deadlineReminderNotices', 'the reminder on the due day itself ends with that day', [{ deadline: { ...deadline, dueDayKey: '2026-10-25', reminderDaysBefore: 0 }, jobName: 'Lancelot Place', timeZone: zone }], deadlineReminderNotices)

  // P680: the moments of the cut-off reminder, for a phone with no repeating alarm.
  const weekdays = { title: 'Material order cut off', body: 'Material order cut off', hour: 16, minute: 0, isoWeekdays: [1, 2, 3, 4, 5] }
  const instants = (name: string, input: object) => add('materialCutOffReminderInstants', name, [{ plan: weekdays, timeZone: zone, count: 6, ...input }], materialCutOffReminderInstants)
  instants('a week across the clocks going forward', { nowMs: Date.UTC(2026, 2, 26, 12, 0) })
  instants('Sunday 29 March itself, at 09:30', { plan: { ...weekdays, hour: 9, minute: 30, isoWeekdays: [1, 2, 3, 4, 5, 7] }, nowMs: Date.UTC(2026, 2, 28, 12, 0), count: 2 })
  instants('a week across the clocks going back, Sunday on', { plan: { ...weekdays, isoWeekdays: [1, 2, 3, 4, 5, 7] }, nowMs: Date.UTC(2026, 9, 22, 12, 0) })
  instants('Saturday on', { plan: { ...weekdays, isoWeekdays: [1, 2, 3, 4, 5, 6] }, nowMs: Date.UTC(2026, 11, 11, 12, 0) })
  instants('Saturday only', { plan: { ...weekdays, isoWeekdays: [6] }, nowMs: Date.UTC(2026, 11, 12, 18, 0), count: 2 })
  instants('New York, either side of its clock change', { nowMs: Date.UTC(2026, 9, 30, 12, 0), timeZone: newYork, count: 3 })
  instants('exactly on a moment: that one is left out', { nowMs: Date.UTC(2026, 11, 14, 16, 0), count: 2 })
  instants('no plan', { plan: null, nowMs: Date.UTC(2026, 11, 14, 16, 0) })

  // P695: Change Super Admin.
  const staff = (id: string, email: string, over: object = {}) => ({ id, email, role: 'admin', isActive: true, passwordSet: true, isSuperAdmin: false, permissions: { adminAccess: true, operativeMode: false }, ...over })
  const roster = [
    staff('u-me', 'me@x.test', { isSuperAdmin: true }),
    staff('u-zed', 'Zed@x.test'),
    staff('u-ann', 'ann@x.test'),
    staff('u-new', 'new@x.test', { passwordSet: false }),
    staff('u-off', 'off@x.test', { isActive: false }),
    staff('u-man', 'man@x.test', { role: 'manager', permissions: { adminAccess: false, operativeMode: false } }),
    staff('u-op', 'op@x.test', { role: 'operative', permissions: { adminAccess: false, operativeMode: true } }),
  ]
  add('superAdminSuccessors', 'other administrators, without a name by email', [roster, 'u-me'], superAdminSuccessors)
  add('superAdminSuccessors', 'nobody', [[roster[0], roster[5]], 'u-me'], superAdminSuccessors)
  const change = (name: string, args: unknown[]) => add('canChangeSuperAdmin', name, args, canChangeSuperAdmin)
  change('the Super Admin on their own page', [roster[0], roster[0], { creatorUserId: 'u-me' }])
  change('the creator, with no flag stored', [roster[2], roster[2], { creatorUserId: 'u-ann' }])
  change('the Super Admin on somebody else’s page', [roster[0], roster[2], { creatorUserId: 'u-me' }])
  change('another administrator', [roster[2], roster[2], { creatorUserId: 'u-me' }])
  return out
}
