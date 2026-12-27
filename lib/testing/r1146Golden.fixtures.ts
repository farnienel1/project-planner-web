/**
 * Rulebook 1.146.0: what web did at 1.144.0, run through web's own functions (P214, P216, P72, P132, P133, P247, P248,
 * P303, P116). `r1146Golden.json` was recorded before any call site moved; `r1146Golden.test.ts` runs the same cases
 * again and compares.
 *
 * Recorded again at 1.168.0 (P658), these variation cases only: the job's log is written inside each save's transaction,
 * so a refused log refuses the whole add ("create, item copy refused"), and a renumber writes the log once, before the
 * item copies. Recorded before that, "order moved" had lost VO-005's log entry: three writers of one log at once.
 *
 * Two more at 1.198.0, when an edit became one transaction: the item copy missing from "status v5 submitted" is made
 * from the variation as stored (so with its empty `closedAt`), and "edit without base" writes its log entry the changed
 * fields only, as every other edit does.
 *
 * The overtime cases were recorded again when the rulebook began to name a reopened line's notices, as on the phones:
 * only the ids of those notices changed.
 */
import { createRequire } from 'node:module'
import { mock } from 'node:test'
import { UserRole, type Booking, type HolidayBooking, type Operative, type User } from '../../types/index'
import { DEFAULT_PAYROLL_POLICY, DEFAULT_WARNING_DETECTION } from '../settings/organizationSettings'
import { bookLabourListPhase, buildBookLabourCandidates } from '../book-labour/candidates'
import { orgWarningScope } from '../warnings/warningScopeRoster'
import { jobAccessViewer } from '../access/bookingAccess'
import type { ManagerSiteBooking } from '../scheduling/managerSiteBookingUtils'
import { newVariationNumberChoice } from '../variations/variationNumbering'
import { DEFAULT_INVOICING, parseInvoicing, paymentRunModeChange, type OrgInvoicingSettings } from '../canonical/organizationSettings'
import { syncedTimesheetSubmission } from '../settings/timesheetSubmissionDraft'
import { organizationTimeZone, effectivePermissions, linkedRosterRowProfileFields, overtimeBookingFingerprint, userProfileWriteFields } from '../canonical/index'
import { FakeTimestamp, loadWithFakeFirestore, refused, resetFirestore, signInAs, store, writes } from './firestoreFake'

const NOW = Date.parse('2026-12-23T09:30:00Z')
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null))
const at = (iso: string) => new Date(iso)
const stamp = (iso: string) => new FakeTimestamp(Date.parse(iso))

async function atNow<T>(work: () => Promise<T>): Promise<T> {
  mock.timers.enable({ apis: ['Date'], now: NOW })
  try {
    return await work()
  } finally {
    mock.timers.reset()
  }
}
/** Lets a notice web sends without waiting finish. */
const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
}

// MARK: - People

const PERMS = {
  adminAccess: false, manager: false, operatives: false, skills: false, qualifications: false, materials: true, projects: true,
  smallWorks: true, operativeMode: false, annualLeaveSelfBook: false, weeklyReports: false, dailyOverview: true,
  subContractors: false, siteAudit: true, wholesalersOrderHistory: true,
}
function user(id: string, firstName: string, surname: string, permissions: Partial<User['permissions']>, extra: Partial<User> = {}): User {
  return {
    id, firstName, surname, email: `${id.toLowerCase()}@site.test`, organizationId: 'org', role: UserRole.OPERATIVE,
    isActive: true, passwordSet: true, isSuperAdmin: false, policyAccepted: true,
    createdAt: at('2026-01-01T00:00:00Z'), updatedAt: at('2026-01-01T00:00:00Z'), ...extra,
    // As `parseUserDocument` gives every loaded user.
    permissions: effectivePermissions({ role: UserRole.OPERATIVE, ...extra, permissions: { ...PERMS, ...permissions } }),
  } as unknown as User
}
function row(id: string, email: string, extra: Partial<Operative> = {}): Operative {
  return {
    id, email, firstName: 'Row', lastName: id, phone: '', startDate: at('2026-01-01T00:00:00Z'), hourlyRate: 20, skills: [],
    qualifications: [], isActive: true, createdAt: at('2026-01-01T00:00:00Z'), updatedAt: at('2026-01-01T00:00:00Z'), organizationId: 'org', ...extra,
  } as Operative
}

export const PEOPLE: User[] = [
  user('U-ADM', 'Ann', 'Admin', { adminAccess: true }, { role: UserRole.ADMIN, tradeTypePreset: 'Other', tradeTypeCustom: 'Estimator' }),
  user('U-MGR', 'max', 'Manager', { manager: true }, { role: UserRole.MANAGER, assignedManagerUserIds: ['U-ADM'] }),
  user('U-OPS', 'Ola', 'Both', { operativeMode: true, manager: true }, { assignedManagerUserIds: ['U-MGR'], tradeTypePreset: 'Plumber' }),
  user('U-R1', 'Rae', 'One', { operativeMode: true }, { assignedManagerUserIds: ['U-MGR'], formerUserIds: ['invite-rae'] }),
  user('U-R2', 'Rob', 'Two', { operativeMode: true }, { assignedManagerUserIds: ['U-MGR'], sameEmailUserIds: ['U-R2B'] } as Partial<User>),
  user('U-NONE', 'Nia', 'Nolevel', {}, { role: UserRole.MANAGER }),
  user('U-PEND', 'Pen', 'Ding', { operativeMode: true }, { passwordSet: false }),
  user('U-GHOST', 'Gus', 'Ghost', { operativeMode: true }, { passwordSet: false, email: '', ghost: true } as Partial<User>),
  user('U-GONE', 'Deleted', 'user', { operativeMode: true }, { email: '' }),
  user('U-OFF', 'Ina', 'Active', { operativeMode: true }, { isActive: false }),
  user('U-ZED', 'Åsa', 'Zed', { adminAccess: true, manager: true }, { role: UserRole.ADMIN, isSuperAdmin: true }),
]
export const ROWS: Operative[] = [
  row('op-r1', 'U-R1@site.test', { tradeTypePreset: 'Electrician' }),
  row('OP-R2', 'u-r2@site.test', { tradeTypePreset: 'Other', tradeTypeCustom: 'Hoist driver' }),
  row('op-ops', 'u-ops@site.test', { tradeTypePreset: 'Roofer' }),
  row('op-only', 'nobody@site.test'),
]

// MARK: - Book labour (P214, P216)

const LONDON = organizationTimeZone('GB')
const AUCKLAND = 'Pacific/Auckland'
const day = (key: string) => at(`${key}T12:00:00Z`)
const book = (id: string, operativeId: string, key: string, start: string, end: string, extra: Partial<Booking> = {}): Booking =>
  ({
    id, operativeId, projectId: 'P1', organizationId: 'org', date: day(key), timeSlot: 'CUSTOM_HOURS', status: 'Confirmed',
    workStartTime: start, workEndTime: end, createdAt: day(key), updatedAt: day(key), ...extra,
  }) as unknown as Booking
const leave = (id: string, userId: string, from: string, to: string, timeSlot: string, status = 'approved', extra: Partial<HolidayBooking> = {}): HolidayBooking =>
  ({
    id, organizationId: 'org', userId, startDate: day(from), endDate: day(to), startDayKey: from, endDayKey: to, dayKeyTimeZone: LONDON,
    timeSlot, status, createdAt: day(from), updatedAt: day(from), ...extra,
  }) as unknown as HolidayBooking

const BOOKINGS: Booking[] = [
  book('B1', 'op-r1', '2026-12-21', '07:30', '12:00'),
  book('B2', 'invite-rae', '2026-12-22', '07:30', '16:00'),
  book('B3', 'U-R2B', '2026-12-22', '13:00', '14:00'),
  book('B4', 'U-ADM', '2026-12-21', '07:30', '16:00'),
  book('B5', 'U-GHOST', '2026-12-23', '07:30', '16:00', { status: 'Cancelled' } as unknown as Partial<Booking>),
]
const MANAGER_BOOKINGS = [
  { id: 'M1', organizationId: 'org', userId: 'U-MGR', date: day('2026-12-22'), timeSlot: 'FULL_DAY', locationType: 'office' },
  { id: 'M2', organizationId: 'org', userId: 'U-ZED', date: day('2026-12-21'), timeSlot: 'AM', locationType: 'office' },
] as unknown as ManagerSiteBooking[]
const LEAVE: HolidayBooking[] = [
  leave('H1', 'U-R2', '2026-12-22', '2026-12-22', 'AM'),
  leave('H2', 'U-MGR', '2026-12-21', '2026-12-21', 'PM'),
  leave('H3', 'U-NONE', '2026-12-21', '2026-12-23', 'FULL DAY'),
  leave('H4', 'u-ops', '2026-12-21', '2026-12-21', 'PM'),
  leave('H5', 'U-ZED', '2026-12-22', '2026-12-22', 'AM', 'pending'),
  leave('H6', '', '2026-12-23', '2026-12-23', 'AM', 'approved', { operativeId: 'op-r1' } as Partial<HolidayBooking>),
]
const LATER = {
  policy: { ...DEFAULT_PAYROLL_POLICY, standardDayStart: '07:00', standardDayEnd: '17:00' },
  prior: DEFAULT_PAYROLL_POLICY,
  effectiveFrom: '2026-12-22',
  scheduled: null,
}

export function bookLabourInputs() {
  const scopeOf = (viewer: User | null) =>
    viewer ? orgWarningScope({ viewer: jobAccessViewer(viewer), projects: [], users: PEOPLE, operatives: ROWS }) : null
  const out: Array<{ name: string; input: Parameters<typeof buildBookLabourCandidates>[0] }> = []
  for (const dayKey of ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-25']) {
    for (const viewer of [null, PEOPLE[0], PEOPLE[1], PEOPLE[3]]) {
      for (const variant of ['plain', 'weekends', 'state'] as const) {
        out.push({
          name: `${dayKey}|${viewer?.id ?? 'everyone'}|${variant}`,
          input: {
            dayKey, timeZone: variant === 'weekends' ? AUCKLAND : LONDON, users: PEOPLE, operatives: ROWS, bookings: BOOKINGS,
            managerSiteBookings: MANAGER_BOOKINGS, holidays: LEAVE,
            warningDetection: {
              ...DEFAULT_WARNING_DETECTION,
              includeWeekendsForUnbookedLabour: variant === 'weekends',
              excludedUserIdsFromUnbookedWarnings: variant === 'state' ? ['u-r1'] : [],
            },
            payrollPolicy: variant === 'state' ? undefined : DEFAULT_PAYROLL_POLICY,
            payrollPolicyState: variant === 'state' ? (LATER as never) : null,
            userIdAliases: { 'U-R2B': 'U-R2' },
            scope: scopeOf(viewer),
            focusedUserIds: variant === 'plain' ? ['OP-R2', 'u-mgr'] : [],
            bankHolidayDayKeys: ['2026-12-25'],
          },
        })
      }
    }
  }
  return out
}

export function bookLabourRecord() {
  return plain(
    Object.fromEntries(
      bookLabourInputs().map(({ name, input }) => [
        name,
        {
          phase: bookLabourListPhase({ users: { ready: true } }, input.scope),
          rows: buildBookLabourCandidates(input).map((person) => {
            // The line and the chips were worked out in the screen when this was recorded; they are on the row now.
            const { line, ...leaveCover } = person.leaveCover ?? { line: null }
            return {
              ...person,
              ...(person.leaveCover ? { leaveCover } : {}),
              user: person.user.id,
              linkedOperative: person.linkedOperative?.id ?? null,
              shownChips: person.roleChips,
              line,
            }
          }),
        },
      ])
    )
  )
}

// MARK: - Overtime reopened (P72)

const OT_ORG = {
  countryCode: 'GB',
  payrollTimePolicy: {
    standardDayStart: '07:30', standardDayEnd: '16:00', unpaidBreakMinutes: 30, breakWindowStart: '12:00', breakWindowEnd: '12:30',
    weekdayOutsideStandardMultiplier: 1.5,
    saturday: { allHoursAtMultiplierMode: false, definedWindowStart: '07:30', definedWindowEnd: '14:00', countsAsStandardHours: 8, outsideWindowMultiplier: 1.5 },
    sunday: { allHoursAtMultiplierMode: true, allHoursMultiplier: 2, sameAsSaturday: false },
  },
}
export const OT_PEOPLE: User[] = [
  user('sam', 'Sam', 'Paye', { operativeMode: true }, { assignedManagerUserIds: ['lm', 'lm2'], employmentType: 'paye', formerUserIds: ['invite-sam'] } as Partial<User>),
  user('noname', '', '', { operativeMode: true }, { assignedManagerUserIds: ['lm'], employmentType: 'paye' } as Partial<User>),
  user('pat', 'Pat', 'Self', { operativeMode: true }, { assignedManagerUserIds: ['lm'], employmentType: 'self_employed' } as Partial<User>),
  user('lm', 'Lee', 'Manager', { manager: true }, { role: UserRole.MANAGER }),
  user('lm2', 'Lou', 'Off', { manager: true }, { role: UserRole.MANAGER, isActive: false }),
  user('adm', 'Ada', 'Admin', { adminAccess: true }, { role: UserRole.ADMIN }),
]
export const OT_ROWS = [{ id: 'row-sam', email: 'SAM@site.test' }]
const otBooking = (personId: string, extra: object = {}) => ({
  id: 'B1', collection: 'bookings', personId, dayKey: '2026-12-09', timeSlot: 'CUSTOM_HOURS', workStartTime: '06:30', workEndTime: '14:00',
  status: 'Confirmed', jobId: 'job-1', jobNumber: 'J-1042', jobName: 'Riverside Flats', ...extra,
})
export function overtimeCases() {
  const out: Array<{ name: string; before: ReturnType<typeof otBooking>; after: object | null; actor: string; review: string; pending: boolean }> = []
  for (const personId of ['sam', 'SAM', 'row-sam', 'invite-sam', 'noname', 'pat', 'stranger']) {
    for (const actor of ['adm', 'lm', 'sam', 'outside']) {
      for (const [change, after] of [['moved', { workEndTime: '15:00' }], ['deleted', null], ['same', {}]] as const) {
        for (const review of ['returned', 'none']) {
          const before = otBooking(personId, actor === 'lm' ? { jobNumber: null } : {})
          out.push({
            name: `${personId}|${actor}|${change}|${review}`, before, after: after && { ...before, ...after }, actor, review,
            pending: review === 'none' && change === 'deleted',
          })
        }
      }
    }
  }
  return out
}
/** The stored overtime documents of one case. */
export function overtimeDocs(item: ReturnType<typeof overtimeCases>[number]) {
  const accountId = ['sam', 'SAM', 'row-sam', 'invite-sam'].includes(item.before.personId) ? 'sam' : item.before.personId
  const docs: Record<string, Record<string, unknown>> = {}
  if (item.review === 'returned') {
    docs['organizations/org/overtimeReviews/R1'] = {
      userId: accountId, bookingId: 'B1', decision: 'approved', requestId: 'Q1',
      fingerprint: overtimeBookingFingerprint(item.before as never),
    }
  }
  return docs
}
export const OT_ORGANIZATION = OT_ORG
export const OT_ZONE = LONDON

export async function overtimeRecord() {
  const { notifyOvertimeLineReopened } = loadWithFakeFirestore<typeof import('../overtime/overtimeReopenNotice.ts')>('../overtime/overtimeReopenNotice.ts')
  const out: Record<string, unknown> = {}
  for (const item of overtimeCases()) {
    resetFirestore(overtimeDocs(item))
    signInAs(item.actor)
    await atNow(() =>
      notifyOvertimeLineReopened({
        organizationId: 'org', before: item.before as never, after: item.after as never, organization: OT_ORG as never, timeZone: LONDON,
        users: OT_PEOPLE, operatives: OT_ROWS,
      })
    )
    out[item.name] = writes.map((write) => write)
  }
  return plain(out)
}

// MARK: - Variations (P132, P133, P247, P248)

const VO = 'organizations/org/variations/'
const SETTINGS = 'organizations/org/settings/'
const TRACKER = 'organizations/org/variationTrackers/JOB-1'
const evidence = {
  id: 'E1', fileName: 'wall.jpg', contentType: 'image/jpeg', sizeBytes: 1200, storagePath: 'organizations/org/healthSafety/JOB-1/variations/u_1.jpg',
  downloadURL: 'https://x.test/1', uploadedByUid: 'u-actor', uploadedAt: at('2026-12-01T10:00:00Z'),
}
const LINES = {
  labour: [
    { id: 'L1', trade: 'Electrician', hours: 8, operatives: 2, hoursEach: 4 },
    { id: 'L2', trade: ' Plumber ', hours: 3.5 },
  ],
  materials: [
    { id: 'M1', name: 'Cable', quantity: '100m', quantityValue: 100, unit: 'm' },
    { id: 'M2', name: 'Sundries', quantity: '1-' },
  ],
  customLines: [{ id: 'C1', name: 'Hire', description: 'Tower', quantity: 2, cost: 45.5 }],
  subcontractorLines: [{ id: 'S1', subcontractorId: 'SUB1', name: 'Steele Roofing', quoteNumber: 'Q9', quantity: 1, cost: 900 }],
  evidence: [evidence],
}
const actor = { uid: 'U-MGR', name: 'max Manager' }
/** A stored variation as Firestore holds it. */
export function storedVariation(id: string, voNumber: string, sequence: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id, orgId: 'org', parentType: 'project', parentId: 'JOB-1', parentName: 'Riverside Flats', origin: 'app', voNumber, sequence,
    voNumberLocked: false, numberHistory: [], heading: `Heading ${id}`, description: '', status: 'open',
    labour: [{ id: 'L1', trade: 'Electrician', hours: 8, operatives: 2, hoursEach: 4 }, { id: 'L2', trade: 'Labourer', hours: 2 }],
    materials: [{ id: 'M1', name: 'Cable', quantity: '100m' }], customLines: [], subcontractorLines: [],
    evidence: [{ ...evidence, uploadedAt: stamp('2026-12-01T10:00:00Z') }],
    totalLabourHours: 10, materialLineCount: 1, evidenceCount: 1, createdByUid: 'U-ADM', createdByName: 'Ann Admin',
    createdAt: stamp('2026-11-02T09:00:00Z'), updatedByUid: 'U-ADM', updatedAt: stamp('2026-11-02T09:00:00Z'),
    statusHistory: [{ status: 'open', byUid: 'U-ADM', byName: 'Ann Admin', at: stamp('2026-11-02T09:00:00Z') }],
    submittedAt: null, closedAt: null, isDeleted: false, ...extra,
  }
}
const jobDocs = (): Record<string, Record<string, unknown>> => {
  const rows = [
    storedVariation('v1', 'VO-001', 1),
    storedVariation('v2', 'VO-002', 2, {
      status: 'submitted', voNumberLocked: true, submittedAt: stamp('2026-11-20T09:00:00Z'),
      statusHistory: [{ status: 'submitted', byUid: 'U-ADM', byName: 'Ann Admin', at: stamp('2026-11-20T09:00:00Z') }],
    }),
    storedVariation('v3', 'VO-003', 3, { voNumberLocked: true, numberHistory: [{ from: 'VO-009', to: 'VO-003', at: stamp('2026-11-05T09:00:00Z'), byUid: 'U-ADM' }] }),
    storedVariation('v4', 'VO-004', 4, { isDeleted: true }),
    storedVariation('v5', 'VO-005', 5),
  ]
  const docs: Record<string, Record<string, unknown>> = {}
  for (const data of rows) {
    docs[VO + data.id] = data
    if (data.id !== 'v5') docs[`${SETTINGS}variationItem_${data.id}`] = { ...data, recordType: 'variationItem', organizationId: 'org' }
  }
  docs[`${SETTINGS}variations_JOB-1`] = { parentId: 'JOB-1', parentType: 'project', organizationId: 'org', items: rows.slice(0, 3), updatedAt: stamp('2026-11-02T09:00:00Z') }
  docs[TRACKER] = { parentId: 'JOB-1', parentType: 'project', enabled: true, prefix: 'VO-', padding: 3, version: 4, numberingMode: 'lockSubmitted' }
  return docs
}

export async function variationsRecord() {
  // Every case is a page of its own: the ids start again with each, and a page tells the managers once of one new variation.
  const freshPage = () => {
    const { cache } = createRequire(import.meta.url)
    for (const path of Object.keys(cache)) if (path.includes('/lib/variations/variationStorage')) delete cache[path]
    return loadWithFakeFirestore<typeof import('../variations/variationStorage.ts')>('../variations/variationStorage.ts')
  }
  let storage = freshPage()
  const out: Record<string, unknown> = {}
  const record = async (name: string, docs: Record<string, Record<string, unknown>>, work: () => Promise<unknown>) => {
    storage = freshPage()
    resetFirestore(docs)
    signInAs(actor.uid)
    const result = await atNow(async () => {
      try {
        const value = await work()
        await settle()
        return value
      } catch (error) {
        return { error: (error as Error).message }
      }
    })
    out[name] = plain({ result, writes })
  }
  const all = () => [...store.entries()].filter(([path]) => path.startsWith(VO)).map(([path, data]) => storage.variationFromFirestore(path.slice(VO.length), data))
  const one = (id: string) => storage.variationFromFirestore(id, store.get(VO + id) as Record<string, unknown>)
  const silent = console.error
  console.error = () => undefined
  try {
    const create = (extra: object) =>
      storage.createVariation({
        organizationId: 'org', parentType: 'project', parentId: 'JOB-1', parentName: 'Riverside Flats', origin: 'app', voNumber: ' VO-010 ',
        heading: ' New wall ', description: 'Text', ...LINES, actor, users: PEOPLE, managerIds: ['U-MGR', 'U-NONE'], ...extra,
      } as never)
    await record('create app', jobDocs(), () => create({}))
    await record('create tracker', jobDocs(), () => create({ origin: 'tracker', voNumber: '', description: '', labour: [], materials: [], customLines: undefined, subcontractorLines: undefined, evidence: [] }))
    await record('create small works, first, submitted', {}, () => create({ parentType: 'smallWork', status: 'submitted', users: undefined }))
    await record('create taken', jobDocs(), () => create({ voNumber: 'vo-009' }))
    await record('create, item copy refused', jobDocs(), () => {
      refused.add(`${SETTINGS}variations_JOB-1`)
      return create({})
    })
    await record('edit', jobDocs(), () => {
      const base = one('v1')
      return storage.updateVariation({
        organizationId: 'org', actorUid: actor.uid, base,
        variation: { ...base, heading: 'Changed', labour: [...base.labour, { id: 'L9', trade: 'Roofer', hours: 6, operatives: 3, hoursEach: 2 }], customLines: LINES.customLines },
      })
    })
    await record('edit without base', jobDocs(), () =>
      storage.updateVariation({ organizationId: 'org', actorUid: actor.uid, base: null, variation: { ...one('v1'), description: 'Only this' } }))
    for (const [id, status] of [['v1', 'submitted'], ['v1', 'closed'], ['v2', 'open'], ['v2', 'closed'], ['v1', 'open'], ['v5', 'submitted']] as const) {
      await record(`status ${id} ${status}`, jobDocs(), () => storage.setVariationStatus({ organizationId: 'org', variation: one(id), status, actor }))
    }
    await record('remove', jobDocs(), () => storage.softDeleteVariation('org', one('v1'), actor.uid))
    const tracker = storage.trackerFromFirestore('JOB-1', jobDocs()[TRACKER])
    const order = (ids: string[], extra: object = {}) => () =>
      storage.applyVariationOrder({
        organizationId: 'org', parentId: 'JOB-1', order: ids, baseRows: all(), tracker, actor,
        notifyUserIds: storage.variationRecipientIds(PEOPLE, actor.uid, ['U-MGR', 'U-NONE']), ...extra,
      })
    await record('order moved', jobDocs(), order(['v3', 'v2', 'v1', 'v5']))
    await record('order moved, copy refused, no job name', jobDocs(), () => {
      refused.add(`${SETTINGS}variationItem_v3`)
      return order(['v5', 'v2', 'v3', 'v1'], { baseRows: all().map((item) => ({ ...item, parentName: '' })) })()
    })
    await record('order same', jobDocs(), order(['v1', 'v2', 'v3', 'v5']))
    const change = (variationId: string, typed: string, confirmedReuse = false) => () =>
      storage.changeVariationNumber({
        organizationId: 'org', parentId: 'JOB-1', parentType: 'project', variationId, typed, confirmedReuse, screenRows: all(),
        role: { isAdmin: true, isSuperAdmin: false, isManager: false, isOperativeMode: false } as never, managesJob: false, actor,
        notifyUserIds: ['U-ADM', 'U-MGR'],
      })
    await record('change number v1 to 11', jobDocs(), change('v1', '11'))
    await record('change number V3 to 12', jobDocs(), change('V3', 'vo 12'))
    await record('change number v5 to 0 (refused)', jobDocs(), change('v5', '0'))
    await record('change number v5 to 4 (asks)', jobDocs(), change('v5', '4'))
    await record('change number v5 to 4 (confirmed)', jobDocs(), change('v5', '4', true))
  } finally {
    console.error = silent
  }
  out.recipients = plain(
    [null, 'U-MGR', 'u-adm', 'U-ZED', 'stranger'].map((id) => [id, storage.variationRecipientIds(PEOPLE, id, ['U-MGR', 'U-R1', 'U-OPS', ' U-NONE '])])
  )
  const rows = [{ id: 'a', voNumber: 'VO-001' }, { id: 'b', voNumber: 'VO-002', numberHistory: [{ from: 'VO-007', to: 'VO-002' }] }]
  out.numbers = plain([null, '', '  ', 'VO-001', ' vo-001 ', 'VO-007', 'VO-7', 'VO-003', 'Anything'].map((typed) => [typed, newVariationNumberChoice(typed, rows as never)]))
  return out
}

// MARK: - Trade on Edit user (P303)

export function tradeRecord() {
  const trades = [[null, null], ['Electrician', null], ['Other', null], ['Other', 'Estimator'], ['Electrician', 'Estimator']] as const
  const person = (trade: (typeof trades)[number]) => ({
    id: 'U1', firstName: 'Rae', surname: 'One', email: 'rae@x.test', isActive: true, role: 'operative', permissions: { operativeMode: true },
    tradeTypePreset: trade[0], tradeTypeCustom: trade[1],
  })
  const row = (trade: (typeof trades)[number]) => ({
    id: 'op1', firstName: 'Rae', lastName: 'One', name: 'Rae One', email: 'rae@x.test', isActive: true, tradeTypePreset: trade[0], tradeTypeCustom: trade[1],
  })
  const out: Record<string, unknown> = {}
  for (const before of trades) {
    for (const next of trades) {
      out[`${before.join('/')} -> ${next.join('/')}`] = {
        user: userProfileWriteFields(person(before) as never, person(next) as never),
        row: linkedRosterRowProfileFields({ user: person(next) as never, row: row(before) as never, actor: 'staff', privatePay: true }),
      }
    }
  }
  return plain(out)
}

// MARK: - Payment runs (P116)

export function paymentRunSettings(): Record<string, OrgInvoicingSettings> {
  return {
    defaults: DEFAULT_INVOICING,
    'two runs, second reminder customised': parseInvoicing({
        paymentRunMode: 'date_ranges', paymentDateMode: 'specific_dates', paymentDates: [20, 5],
        paymentRunDateRanges: [{ startDay: 1, endDay: 10 }, { startDay: 11, endDay: 31 }], recurringPaymentDay: 'thursday',
        timesheetSubmission: [{}, { timesheetDeadlineDay: 2, timesheetDeadlineHour: 12, notifyDay: 1, notifyHour: 7, notifyCustomised: true }],
    }),
    recurring: parseInvoicing({
      paymentRunMode: 'recurring_timeframe', paymentDateMode: 'recurring_date', recurringPaymentDay: 'wednesday', recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday',
    }),
    unpaired: { ...DEFAULT_INVOICING, paymentRunMode: 'recurring_timeframe', paymentDateMode: 'specific_dates', paymentDates: ['', '5'], paymentRunDateRanges: [] },
  }
}
export function paymentRunRecord() {
  const out: Record<string, unknown> = {}
  for (const [name, settings] of Object.entries(paymentRunSettings())) {
    for (const mode of ['date_ranges', 'recurring_timeframe'] as const) {
      const change = paymentRunModeChange(settings, mode)
      const draft = { ...settings, ...change }
      // What Save writes after the change (`PaymentRunsPanel`).
      out[`${name} -> ${mode}`] = { change, saved: { ...draft, timesheetSubmission: syncedTimesheetSubmission(draft) } }
    }
  }
  return plain(out)
}

export async function goldenRecord() {
  return {
    bookLabour: bookLabourRecord(),
    overtime: await overtimeRecord(),
    variations: await variationsRecord(),
    trade: tradeRecord(),
    paymentRuns: paymentRunRecord(),
  }
}
