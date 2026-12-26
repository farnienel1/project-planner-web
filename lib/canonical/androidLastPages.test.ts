/** P688, P23 item 24, P679, P748, P61, P263, P78, P80, P775, P769. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createContext, runInContext } from 'node:vm'
import {
  FILE_REPORT_SURFACES,
  HEALTH_SAFETY_DOCUMENT_SEARCH_COPY,
  PROFILE_PHOTO_PHONE_REDRAW,
  dayOvertimeIncludedText,
  deadlineReminderNotices,
  deadlineReminderRowPlan,
  fileReportAllowed,
  healthSafetyDocumentSearch,
  organisationRoleCounts,
  overtimeIncludedText,
  overtimeLineDetailText,
  overtimeRequestLineFields,
  overtimeRequestLineText,
  parseOvertimeRequestDocument,
  parseUserDocument,
  parseUserEmailClaim,
  payrollMultipliedHours,
  stableManagerId,
  staffAccountRoleOf,
  userEmailClaimPath,
  workedHoursSplit,
} from './index.ts'
import { androidLastPagesCases, DEADLINE_ROW_INPUT, HS_OTHER, HS_RAMS, payFor, STAFF_ROLE_USERS } from './androidLastPages.samples.ts'

test('P688: a day’s overtime reads as the iPhone’s My Schedule writes it', () => {
  // MyScheduleView.swift `mergedDaySegments` and `overtimeIncludedLine`.
  const iPhone = (results: ReturnType<typeof payFor>[]) => {
    let [clock, brk, reported] = [0, 0, 0]
    const rates = new Set<number>()
    for (const result of results) {
      reported += workedHoursSplit(result).outsideWorkedHours
      const multiplied = payrollMultipliedHours(result)
      if (!multiplied || !(multiplied.clockHours > 0)) continue
      clock += multiplied.clockHours
      brk += multiplied.breakHours
      rates.add(multiplied.multiplier)
    }
    // Its card asks `ot > 0.05` first.
    if (!(reported > 0.05) || !(clock > 0.05)) return ''
    if (rates.size === 1) return overtimeIncludedText({ clockHours: clock, multiplier: [...rates][0], breakHours: brk })
    return `incl. ${Math.round(clock * 100) / 100}h OT`
  }
  const [early, late, double, inside, saturday, pause] = [
    payFor('mon', '05:00', '07:00'), payFor('mon', '16:00', '18:15'), payFor('mon', '18:15', '20:00', 2), payFor('mon', '08:00', '10:00'), payFor('sat', '08:00', '14:30'), payFor('sat', '11:30', '12:00'),
  ]
  for (const day of [[], [inside], [early], [early, late], [early, inside, late], [early, double], [early, late, double], [saturday], [pause], [pause, saturday]]) {
    assert.equal(dayOvertimeIncludedText(day), iPhone(day))
  }
  assert.equal(dayOvertimeIncludedText([early, late]), 'incl. 4.25h OT × 1.5 = 6.38h')
  assert.equal(dayOvertimeIncludedText([early, double]), 'incl. 3.75h OT')
  assert.equal(dayOvertimeIncludedText([saturday]), 'incl. 6.5h OT × 2 − 0.5h break = 12.5h')
  assert.equal(dayOvertimeIncludedText([inside, null]), '')
  assert.equal(payrollMultipliedHours(pause)?.clockHours, 0.5)
  assert.equal(dayOvertimeIncludedText([pause]), '')
  assert.equal(dayOvertimeIncludedText(null), '')
})

test('P23 item 24: the counts are the iPhone’s, from the stored people or as read', () => {
  const stored: Record<string, unknown>[] = []
  for (const role of [undefined, 'admin', 'manager', 'operative', 'super_admin'])
    for (const adminAccess of [undefined, true, false])
      for (const manager of [undefined, true, false])
        for (const operativeMode of [undefined, true, false])
          for (const isActive of [undefined, true, false])
            stored.push({ id: `u${stored.length}`, email: 'a@x.test', role, isActive, permissions: { adminAccess, manager }, operativeMode, isSuperAdmin: stored.length % 40 === 0 })
  const read = stored.map((row) => parseUserDocument(String(row.id), row)!)
  // OrganisationSettingsHubView.swift `roleCountsSubtitle`.
  const users = read.filter((user) => user.isActive)
  const admins = users.filter((user) => user.isSuperAdmin || user.permissions.adminAccess).length
  const managers = users.filter((user) => !user.permissions.adminAccess && user.permissions.manager && !user.permissions.operativeMode).length
  const ops = users.filter((user) => user.permissions.operativeMode).length
  assert.ok(admins && managers && ops)
  const expected = { admins, managers, operatives: ops, text: `${admins} admins · ${managers} managers · ${ops} ops` }
  assert.deepEqual(organisationRoleCounts(stored), expected)
  assert.deepEqual(organisationRoleCounts(read), expected)
  assert.equal(organisationRoleCounts(null).text, '0 admins · 0 managers · 0 ops')
  // Point 140: one is not "1 managers".
  assert.equal(organisationRoleCounts([{ id: 'a', role: 'admin' }, { id: 'm', manager: true }, { id: 'o', operativeMode: true }, { id: 'x', role: 'admin', isActive: false }]).text, '1 admin · 1 manager · 1 op')
})

test('P679: the ids are the iPhone’s, worked out here from the Swift line by line', () => {
  const uuid = (bytes: Buffer, version: number) => {
    bytes[6] = (bytes[6] & 0x0f) | version
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5').toUpperCase()
  }
  // PeopleModels.swift `Manager.stableId(forFirestoreDocumentId:)`.
  const stableId = (documentId: string) => {
    const trimmed = documentId.trim()
    if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(trimmed)) return trimmed.toUpperCase()
    const u64 = (value: bigint) => BigInt.asUintN(64, value)
    let h1 = BigInt('14695981039346656037')
    let h2 = BigInt('1099511628211')
    for (const byte of Buffer.from(trimmed, 'utf8')) {
      h1 = u64((h1 ^ BigInt(byte)) * BigInt('1099511628211'))
      h2 = u64((h2 ^ BigInt(byte)) * BigInt('14695981039346656037'))
    }
    const bytes = Buffer.alloc(16)
    bytes.writeBigUInt64LE(h1, 0)
    bytes.writeBigUInt64LE(h2, 8)
    return uuid(bytes, 0x50)
  }
  // NotificationService.swift `syntheticNotificationId(fromKey:)`.
  const syntheticId = (key: string) => uuid(Buffer.from(createHash('sha256').update(key, 'utf8').digest().subarray(0, 16)), 0x40)

  for (const id of [DEADLINE_ROW_INPUT.deadline.id, 'DL-1 é', ' DL-2 ', 'a']) {
    assert.equal(stableManagerId(id), stableId(id))
    const rows = deadlineReminderRowPlan({ ...DEADLINE_ROW_INPUT, deadline: { ...DEADLINE_ROW_INPUT.deadline, id } })
    assert.deepEqual(
      rows.map((row) => row.id),
      ['u-Jo', 'AbC123xyz'].flatMap((account) => ['deadlineReminder', 'deadlineDue'].map((kind) => syntheticId(`${kind}|${stableId(id)}|${account}`)))
    )
  }
  // Two worked examples, computed outside this code base.
  const ids = (id: string) => deadlineReminderRowPlan({ ...DEADLINE_ROW_INPUT, deadline: { ...DEADLINE_ROW_INPUT.deadline, id } }).map((row) => row.id)
  assert.deepEqual(ids('6f1c2a34-9b7d-4e21-8c55-0a1b2c3d4e5f'), [
    'B0C6DB5E-A040-401E-8D3C-06EC2002D4CD', '2C7393AB-B0A0-4FC6-A14B-E9DF1C06413B',
    '01B27E50-67D8-4464-B848-1920139F4178', '5D25DD69-7956-49EA-A8AC-008DD7168C25',
  ])
  assert.equal(stableManagerId('DL-1 é'), '055F90A7-4892-5F64-91E6-DF11C690186D')
  assert.deepEqual(ids('DL-1 é').slice(0, 2), ['384ECA0F-F02C-4C9B-A31E-7146B37A4CB5', '53834FFB-6CDA-44F5-8C2C-954B360ECDAF'])
})

test('P679: the fields are the iPhone’s, one row per notice and account', () => {
  const rows = deadlineReminderRowPlan(DEADLINE_ROW_INPUT)
  const [reminder, due] = deadlineReminderNotices(DEADLINE_ROW_INPUT)
  assert.equal(rows.length, 4)
  assert.deepEqual(rows[0], {
    id: rows[0].id,
    path: `organizations/ORG-1/notifications/${rows[0].id}`,
    set: {
      organizationId: 'ORG-1', type: 'deadline_reminder', title: reminder.title, message: reminder.message, userId: 'u-Jo',
      relatedId: '6F1C2A34-9B7D-4E21-8C55-0A1B2C3D4E5F', requiresPermission: null, deepLinkUserId: null, isRead: false, createdAt: reminder.fireAtMs,
    },
    timestampFields: ['createdAt'],
    createOnly: true,
    ifTaken: null,
  })
  assert.deepEqual([rows[1].set.type, rows[1].set.title, rows[1].set.createdAt], ['deadline_due', due.title, due.fireAtMs])
  // Nobody caused it: never an `actorUserId`.
  assert.ok(rows.every((row) => !('actorUserId' in row.set)))
  // No company, no deadline id or no roster: nothing to write.
  assert.deepEqual(deadlineReminderRowPlan({ ...DEADLINE_ROW_INPUT, organizationId: '' }), [])
  assert.deepEqual(deadlineReminderRowPlan({ ...DEADLINE_ROW_INPUT, deadline: { ...DEADLINE_ROW_INPUT.deadline, id: '' } }), [])
  assert.deepEqual(deadlineReminderRowPlan({ ...DEADLINE_ROW_INPUT, roster: null }), [])
})

test('P748: the iPhone’s two filters, and the category as the row reads it', () => {
  const has = (value: string | null | undefined, search: string) => (value ?? '').toLowerCase().includes(search.toLowerCase())
  for (const text of ['', ' ', 'hot', 'HEIGHT ', 'general', 'active', 'weld.pdf', 'coshh', 'electrical', 'site_wide', 'TRADE', 'glue', 'nothing']) {
    const search = text.trim()
    assert.deepEqual(
      healthSafetyDocumentSearch({ kind: 'rams', documents: HS_RAMS, search: text }),
      HS_RAMS.filter((doc) => !search || has(doc.title, search) || has(doc.trade, search) || has(doc.status, search) || has(doc.fileName, search)).map((doc) => doc.id)
    )
    assert.deepEqual(
      healthSafetyDocumentSearch({ kind: 'other', documents: HS_OTHER, search: text }),
      HS_OTHER.filter((doc) => !search || has(doc.title, search) || has(doc.trade, search) || has(doc.category, search) || has(doc.fileName, search)).map((doc) => doc.id)
    )
  }
  assert.deepEqual(healthSafetyDocumentSearch({ kind: 'other', documents: HS_OTHER, search: 'site wide' }), [])
  assert.deepEqual(healthSafetyDocumentSearch({ kind: 'rams', documents: null, search: 'x' }), [])
  assert.equal(HEALTH_SAFETY_DOCUMENT_SEARCH_COPY.rams.placeholder, 'Search RAMS…')
  assert.equal(HEALTH_SAFETY_DOCUMENT_SEARCH_COPY.other.emptyTitle, 'No matching documents')
})

test('P61: a claim reads as the website’s own readers did', () => {
  for (const data of [undefined, null, {}, { userId: '' }, { userId: ' ' }, { userId: ' abc ' }, { userId: 'U-1', extra: 1 }, { userId: null }]) {
    const old = String((data as Record<string, unknown> | undefined)?.userId || '').trim()
    assert.equal(parseUserEmailClaim(data) ?? '', old, JSON.stringify(data))
  }
  assert.equal(userEmailClaimPath(' ORG-1 ', ' Jo@X.test '), 'organizations/ORG-1/userEmails/jo@x.test')
})

test('P263: the iPhone’s numbers, aiming at the 2 MB a profile photo may be', () => {
  assert.deepEqual(PROFILE_PHOTO_PHONE_REDRAW, {
    maxLongEdge: 512, targetBytes: 2 * 1024 * 1024, firstQuality: 0.82, lowerQualities: [0.6, 0.45, 0.3, 0.2, 0.12],
    firstShrinkFactor: 0.75, shrinkFactor: 0.7, shrinkSteps: 6, minLongEdge: 480,
  })
})

test('P80: not on evidence the viewer uploaded; on every certificate, their own included (the list, 163)', () => {
  for (const viewer of ['u-1', 'u-2'])
    for (const other of ['u-1', 'u-2', 'U-1', '']) {
      assert.equal(fileReportAllowed({ surface: 'variation_evidence', viewerUserId: viewer, uploadedByUserId: other }), other !== viewer)
      const target = other ? { id: other } : null
      assert.equal(fileReportAllowed({ surface: 'qualification_certificate', viewerUserId: viewer, ownerUserId: target?.id }), Boolean(target))
    }
  assert.equal(fileReportAllowed({ surface: 'qualification_certificate', ownerUserId: 'u-1' }), false)
  for (const surface of FILE_REPORT_SURFACES) {
    assert.equal(fileReportAllowed({ surface, viewerUserId: 'u-1', uploadedByUserId: 'u-2', ownerUserId: 'u-1', uploading: true }), false, `${surface}, still uploading`)
  }
  for (const surface of FILE_REPORT_SURFACES.filter((name) => name !== 'variation_evidence' && name !== 'qualification_certificate')) {
    assert.equal(fileReportAllowed({ surface, viewerUserId: 'u-1', uploadedByUserId: 'u-1', ownerUserId: 'u-1' }), true, surface)
  }
})

test('P775: the account flags of each kind of person', () => {
  const flags = (isSuperAdmin: boolean, isAdmin: boolean, isManager: boolean, isOperativeMode: boolean) => ({ isSuperAdmin, isAdmin, isManager, isOperativeMode })
  assert.deepEqual(STAFF_ROLE_USERS.map(([, user]) => staffAccountRoleOf(user)), [
    flags(true, true, true, false),
    flags(false, true, true, false),
    flags(false, false, true, false),
    flags(false, false, true, false),
    flags(false, false, false, true),
    flags(false, false, false, false),
  ])
})

test('P769: the overtime words are the website’s, and the iPhone’s for every line an app can write', () => {
  type Line = Parameters<typeof overtimeRequestLineText>[0]
  type Row = Parameters<typeof overtimeLineDetailText>[0]
  // OvertimeScreen.tsx before 1.172.0.
  const webRequest = (line: Line) =>
    line.cancel
      ? 'Not worked — asks to remove the booking'
      : line.action === 'edit'
        ? `Changed to ${line.proposedStart}–${line.proposedEnd}${line.proposedMultiplier ? ` at ×${line.proposedMultiplier}` : ''}: ${line.overtimeHoursBefore}h → ${line.overtimeHoursAfter}h`
        : line.action === 'strike'
          ? `Not worked — trim to ${line.proposedStart}–${line.proposedEnd}: ${line.overtimeHoursBefore}h → ${line.overtimeHoursAfter}h`
          : `Confirmed as booked: ${line.overtimeHoursBefore}h`
  const webDetail = (line: Row, slot: string) =>
    [
      `${line.dayLabel} · ${line.start && line.end ? `${line.start}–${line.end}` : slot}`,
      line.requestLine && line.requestLine.action === 'edit' && line.requestLine.proposedStart ? ` (asked ${line.requestLine.proposedStart}–${line.requestLine.proposedEnd})` : '',
      line.figures?.dayWindow ? ` · day ${line.figures.dayWindow}` : '',
    ].join('')
  // OvertimeViews.swift `describe` (without its day) and `lineDetail`.
  const hours = (value: number) => (Math.round(value * 100) / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
  const phoneRequest = (line: Line) => {
    const [before, after] = [`${hours(line.overtimeHoursBefore)}h`, `${hours(line.overtimeHoursAfter)}h`]
    if (line.cancel) return 'Not worked — asks to remove the booking'
    if (line.action === 'edit') return `Changed to ${line.proposedStart ?? ''}–${line.proposedEnd ?? ''}${line.proposedMultiplier == null ? '' : ` at ×${hours(line.proposedMultiplier)}`}: ${before} → ${after}`
    if (line.action === 'strike') return `Not worked — trim to ${line.proposedStart ?? ''}–${line.proposedEnd ?? ''}: ${before} → ${after}`
    return `Confirmed as booked: ${before}`
  }
  const phoneDetail = (line: Row, slot: string) => {
    let text = `${line.dayLabel} · ${!line.start || !line.end ? slot : `${line.start}–${line.end}`}`
    const asked = line.requestLine
    if (asked && asked.action === 'edit' && asked.proposedStart != null && asked.proposedEnd != null) text += ` (asked ${asked.proposedStart}–${asked.proposedEnd})`
    if (line.figures?.dayWindow != null) text += ` · day ${line.figures.dayWindow}`
    return text
  }
  let compared = 0
  for (const action of ['keep', 'edit', 'strike', 'odd'])
    for (const cancel of [false, true])
      for (const [proposedStart, proposedEnd] of [['07:30', '17:00'], ['7:30', '24:00'], [null, null], ['09:00', null]])
        for (const proposedMultiplier of [null, 0, 1, 1.25, 1.5, 2, 3])
          for (const quarter of [0, 1, 2, 3, 4, 10, 33]) {
            const stored = { bookingId: 'B-1', action, cancel, proposedStart, proposedEnd, proposedMultiplier, overtimeHoursBefore: quarter / 4 + 0.004, overtimeHoursAfter: quarter / 3 }
            const line = parseOvertimeRequestDocument('R-1', { lines: [stored] }).lines[0]
            assert.equal(overtimeRequestLineText(line), webRequest(line))
            // An edit or a trim always has both times: `overtimeRequestLineFields` writes them, or no line at all.
            const writable = line.action === 'keep' || (line.action === 'strike' && line.cancel) || Boolean(line.proposedStart && line.proposedEnd)
            if (writable) assert.equal(overtimeRequestLineText(line), phoneRequest(line))
            for (const [start, end] of [['07:30', '18:00'], ['', ''], ['07:30', '']])
              for (const figures of [null, { dayWindow: null }, { dayWindow: '07:30–16:00' }])
                for (const requestLine of [null, line]) {
                  const row = { dayLabel: 'Tue 4 Nov', start, end, figures, requestLine }
                  for (const slot of ['Full day', 'FULL DAY']) {
                    assert.equal(overtimeLineDetailText(row, slot), webDetail(row, slot))
                    if (writable) assert.equal(overtimeLineDetailText(row, slot), phoneDetail(row, slot))
                  }
                  compared += 1
                }
          }
  assert.ok(compared > 5000)
  const booking = { id: 'B-1', collection: 'bookings' as const, personId: 'u-1', dayKey: '2026-11-04', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: false, otMultiplierOverride: null, status: 'Confirmed', jobId: null, jobNumber: '', jobName: '' }
  for (const [start, end] of [['', ''], ['07:30', ''], ['', '17:00']]) {
    assert.equal(overtimeRequestLineFields({ booking, organization: {} as never, proposal: { action: 'edit', start, end, multiplier: null } }), null)
  }
})

test('the packed script answers every sample the same', () => {
  const sandbox: { ProjectPlannerCanonical?: Record<string, unknown> } = {}
  runInContext(readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8'), createContext(sandbox))
  const bundle = sandbox.ProjectPlannerCanonical as Record<string, unknown>
  const cases = androidLastPagesCases()
  assert.equal(new Set(cases.map((entry) => entry.function)).size, 12)
  for (const entry of cases) {
    const result = (bundle[entry.function] as (...args: unknown[]) => unknown)(...(entry.args ?? [entry.input]))
    assert.deepEqual(JSON.parse(JSON.stringify(result ?? null)), entry.expected, `${entry.function}: ${entry.name}`)
  }
  assert.deepEqual(JSON.parse(JSON.stringify(bundle.PROFILE_PHOTO_PHONE_REDRAW)), PROFILE_PHOTO_PHONE_REDRAW)
  assert.deepEqual(JSON.parse(JSON.stringify(bundle.HEALTH_SAFETY_DOCUMENT_SEARCH_COPY)), HEALTH_SAFETY_DOCUMENT_SEARCH_COPY)
})
