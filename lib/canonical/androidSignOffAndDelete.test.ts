import assert from 'node:assert/strict'
import test from 'node:test'
import type { User } from '../../types/index'
import { dayKey } from '../ios-parity/londonTime'
import { syntheticUuidFromKey } from '../ios-parity/uuid'
import { staffAccountRole } from '../permissions'
import { rulebookPerson, rulebookRoster } from '../staff/rulebookPeople'
import { notifyTimesheetSignedByManager, type InboxSave } from '../timesheets/timesheetNotifications'
import {
  DELETED_PERSON,
  DELETIONS,
  FIRST_SIGN_OFF,
  ROSTER_ROWS,
  SIGN_OFFS,
  androidSignOffAndDeleteCases,
} from './androidSignOffAndDelete.samples'
import {
  RESEND_NO_OPEN_INVITATION_MESSAGE,
  USER_DELETE_REFUSAL_MESSAGES,
  companyActivityRecipients,
  DELETE_USER_OTHER_COMPANIES_SENTENCE,
  deleteUserQuestion,
  invitationRole,
  lineManagerPeerNoticeKey,
  lineManagerPeerRecipients,
  notificationDestination,
  notificationDocumentId,
  operativeDeletedNotice,
  personEmailQueryValues,
  personRosterRowBelongs,
  personRosterRowLink,
  personRosterRowsReadPlan,
  personSignatureName,
  pickOpenInvitation,
  timesheetNotificationDedupeKey,
  timesheetPeerSummaryText,
  timesheetSignedNoticeText,
  timesheetSignedNotices,
  timesheetSignedRecipients,
  userDeleteRefusal,
  userDeleteWrites,
} from './index'

let seed = 13
const next = (n: number) => {
  seed = (seed + 0x6d2b79f5) | 0
  let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
  return ((mixed ^ (mixed >>> 14)) >>> 0) % n
}
const pick = <T>(rows: ReadonlyArray<T>): T => rows[next(rows.length)]

/** A company of 2 to 7 people as the website holds them: any level, two rows on one email, line managers that are gone. */
function company(): User[] {
  const ids = ['u1', 'U2', 'u3', 'U4', 'u5', 'u6', 'u7'].slice(0, 2 + next(6))
  const flag = () => next(3) === 0
  return ids.map((id) => ({
    id,
    organizationId: 'org',
    firstName: pick(['Ann', ' Sam ', 'Jo', '']),
    surname: pick(['Lee', 'Smith', '', ' ']),
    email: pick([`${id}@site.example`, `${id}@Site.example`, 'shared@site.example', '']),
    isActive: next(6) > 0,
    passwordSet: next(6) > 0,
    isSuperAdmin: next(9) === 0,
    role: pick(['admin', 'manager', 'operative', 'manager', undefined]),
    manager: flag(),
    permissions: { adminAccess: next(5) === 0, manager: flag(), operativeMode: flag(), operatives: flag() },
    formerUserIds: next(5) === 0 ? ['old-1'] : [],
    hasNoLineManager: next(9) === 0,
    assignedManagerUserIds: Array.from({ length: next(4) }, () => pick([...ids, 'gone'])),
  })) as unknown as User[]
}

test('P671: the person first, then their other line managers', () => {
  const rows = (name: keyof typeof SIGN_OFFS) => timesheetSignedNotices(SIGN_OFFS[name])
  const first = rows('the first signature, with two other line managers')
  assert.deepEqual(first.map((row) => [row.type, row.userId]), [
    ['timesheet_signed_by_manager', 'U-SAM'],
    ['line_manager_peer_update', 'U-BEN'],
    ['line_manager_peer_update', 'U-CAT'],
  ])
  assert.deepEqual([first[0].title, first[0].message], ['Timesheet signed', 'Ann Smith signed your timesheet. Next: generate your timesheet.'])
  assert.deepEqual([first[1].title, first[1].message], ['Line manager update', "Ann Smith signed: Sam Lee's timesheet (1 – 15 December 2026)"])
  assert.deepEqual(rows('one line manager').map((row) => row.userId), ['U-KIM'])
  assert.deepEqual(rows('an admin signs: every line manager is told').map((row) => row.userId), ['U-SAM', 'U-ANN', 'U-BEN', 'U-CAT'])
  assert.deepEqual(rows('no day'), [])
  assert.deepEqual(timesheetSignedNotices({ ...FIRST_SIGN_OFF, subject: null as never }), [])
  assert.equal(rows('changed by the line manager')[0].title, 'Your timesheet was updated and signed off')
  assert.match(rows('pay changed after the sign-off')[0].message, /^Your pay changed and Ann Smith signed your timesheet off again\./)
  // The same signature sent twice is the same rows; the next signature is new ones for everybody.
  assert.deepEqual(rows('the first signature, with two other line managers').map((row) => row.id), first.map((row) => row.id))
  const again = rows('signed again after a reopen').map((row) => row.id)
  assert.equal(new Set([...first.map((row) => row.id), ...again]).size, 6)
})

test('P671: where a row opens: the person gets their own sheet, the other line managers that signed sheet', () => {
  const opens = (name: keyof typeof SIGN_OFFS) =>
    timesheetSignedNotices(SIGN_OFFS[name]).map(
      (row) => notificationDestination({ type: row.type, deepLinkUserId: row.deepLinkUserId ?? undefined, deepLinkWeekStart: row.deepLinkWeekStartMs ?? undefined } as never)?.kind
    )
  assert.deepEqual(opens('the first signature, with two other line managers'), ['timesheetMine', 'timesheetTeamSigned', 'timesheetTeamSigned'])
  // An older iPhone still passes that the row names no sheet: it is named all the same.
  const older = { ...FIRST_SIGN_OFF, otherLineManagersOpenSheet: false }
  assert.deepEqual(timesheetSignedNotices(older), timesheetSignedNotices(FIRST_SIGN_OFF))
})

test('P671: the website saves the rows it saved before, in the same order', async () => {
  type Call = Parameters<typeof notifyTimesheetSignedByManager>[0]
  /** `notifyTimesheetSignedByManager` until 1.178.0. */
  async function before({ organizationId, subjectUser, signedByName, signedByUserId, users, weekStart, weekEnd, timeZone, revision, signedAt, changedByReviewer = false, payChanged = false, save }: Call & { save: InboxSave }) {
    const roster = rulebookRoster(users)
    const subject = rulebookPerson(subjectUser, users)
    const text = timesheetSignedNoticeText({ signedByName, changedByReviewer, payChanged })
    const signerUser = users.find((member) => member.id === signedByUserId)
    const signer = signerUser ? rulebookPerson(signerUser, users) : signedByUserId
    const signedAtMs = signedAt ? signedAt.getTime() : null
    for (const recipientId of timesheetSignedRecipients(subject, signer, roster)) {
      const key = timesheetNotificationDedupeKey({
        type: 'timesheet_signed_by_manager', subjectId: subjectUser.id, periodStartDayKey: dayKey(weekStart, timeZone), timeZone, recipientId: null, revision: revision ?? null, signedAtMs,
      })
      if (!key) continue
      await save({
        id: await syntheticUuidFromKey(key), organizationId, type: 'timesheet_signed_by_manager', title: text.title, message: text.message,
        userId: recipientId, deepLinkUserId: subjectUser.id, deepLinkWeekStart: weekStart,
      })
    }
    const summary = timesheetPeerSummaryText({
      subject: { displayName: personSignatureName(subjectUser) }, periodStartDayKey: dayKey(weekStart, timeZone), periodEndDayKey: dayKey(weekEnd, timeZone),
    })
    for (const peerId of lineManagerPeerRecipients(subject, signer, roster)) {
      const peerKey = lineManagerPeerNoticeKey({ actorName: signedByName, actionSummary: summary, peerId, actionVerb: 'signed', signedAtMs })
      if (!peerKey) continue
      await save({
        id: await syntheticUuidFromKey(peerKey), organizationId, type: 'line_manager_peer_update', title: 'Line manager update',
        message: `${signedByName} signed: ${summary}`, userId: peerId, deepLinkUserId: subjectUser.id, deepLinkWeekStart: weekStart,
      })
    }
  }
  let saved = 0
  let peers = 0
  for (let i = 0; i < 4_000; i++) {
    const users = company()
    const subjectUser = pick(users)
    const signerUser = pick(users)
    const start = Date.UTC(2026, next(12), pick([1, 16]), pick([0, 11, 12, 23]))
    const input = {
      organizationId: 'org', subjectUser, signedByName: pick([personSignatureName(signerUser), 'Ann Lee', '']), signedByUserId: pick([signerUser.id, signerUser.id, 'gone']),
      users: next(5) === 0 ? users.filter((user) => user !== subjectUser) : users, weekStart: new Date(start), weekEnd: new Date(start + next(31) * 86_400_000),
      timeZone: pick(['Europe/London', 'Australia/Sydney', 'America/New_York']), revision: pick([undefined, null, 0, 1, 2]),
      signedAt: pick([null, new Date(start + 20 * 86_400_000 + next(1_000_000))]), changedByReviewer: next(3) === 0, payChanged: next(3) === 0,
    } as unknown as Call
    const run = async (notify: (call: Call & { save: InboxSave }) => Promise<void>) => {
      const rows: unknown[] = []
      await notify({ ...input, save: async (row) => void rows.push(row) })
      return rows
    }
    const now = await run(notifyTimesheetSignedByManager)
    assert.deepEqual(now, await run(before))
    saved += now.length
    peers += now.filter((row) => (row as { type: string }).type === 'line_manager_peer_update').length
  }
  assert.ok(saved > 3_000 && peers > 1_000, `${saved} rows, ${peers} of them to other line managers`)
})

test('P671: but for the link on the other line managers, the rows are the ones the iPhone writes', () => {
  /** `notifyTimesheetCounterSigned`, `notifyTimesheetSignedByManager` and `notifyLineManagerPeerAction`. */
  const iPhone = (input: Parameters<typeof timesheetSignedNotices>[0]) => {
    const rows: Array<Record<string, unknown>> = []
    const target = timesheetSignedRecipients(input.subject.id, input.signer, input.roster)[0]
    if (target) {
      const text = timesheetSignedNoticeText(input)
      const key = timesheetNotificationDedupeKey({ ...input, type: 'timesheet_signed_by_manager', subjectId: target })
      rows.push({ id: notificationDocumentId(key ?? ''), type: 'timesheet_signed_by_manager', title: text.title, message: text.message, userId: target, deepLinkUserId: target })
    }
    const summary = timesheetPeerSummaryText(input)
    for (const peerId of lineManagerPeerRecipients(input.subject, input.signer, input.roster)) {
      const key = lineManagerPeerNoticeKey({ actorName: input.signedByName, actionSummary: summary, peerId, actionVerb: 'signed', signedAtMs: input.signedAtMs })
      rows.push({ id: notificationDocumentId(key ?? ''), type: 'line_manager_peer_update', title: 'Line manager update', message: `${input.signedByName} signed: ${summary}`, userId: peerId, deepLinkUserId: timesheetSignedRecipients(input.subject.id, null, input.roster)[0] ?? input.subject.id })
    }
    return rows
  }
  let twoRecords = 0
  for (let i = 0; i < 4_000; i++) {
    const users = company()
    const roster = rulebookRoster(users)
    const user = pick(users)
    const subject = { ...rulebookPerson(user, users), firstName: user.firstName, surname: user.surname }
    const input = {
      ...FIRST_SIGN_OFF, subject, signer: rulebookPerson(pick(users), users), roster, revision: next(3), signedAtMs: 1_797_000_000_000 + next(1_000_000),
      changedByReviewer: next(2) === 0, payChanged: next(2) === 0,
    }
    // Somebody with two records under one email: the iPhone names the one they sign in with, and passes that id.
    const account = timesheetSignedRecipients(subject.id, null, roster)[0]
    if (account && account !== subject.id) twoRecords += 1
    const rows = timesheetSignedNotices({ ...input, subject: { ...subject, id: account ?? subject.id } })
    assert.deepEqual(rows.map((row) => ({ ...row, deepLinkWeekStartMs: undefined })), iPhone(input).map((row) => ({ ...row, deepLinkWeekStartMs: undefined })))
  }
  assert.ok(twoRecords > 100, String(twoRecords))
})

test('P481: who is told, and in which words', () => {
  const answer = (name: keyof typeof DELETIONS) => operativeDeletedNotice(DELETIONS[name])
  const told = answer('an operative: a new row for every admin')
  assert.deepEqual(told, { type: 'operative_deleted', title: 'Operative deleted', message: 'Sam Lee was deleted.', relatedId: 'U-SAM', rows: [{ userId: 'U-OWNER', id: null }] })
  assert.equal(answer('no name and no email')?.message, 'An operative was deleted.')
  assert.deepEqual(answer('the only admin deleted them: nobody to tell')?.rows, [])
  for (const name of ['a manager is deleted: no notice', 'an admin is deleted: no notice'] as const) assert.equal(answer(name), null)
  // Point 81 (owner, 26 Dec): every app gives the row a new id, so somebody deleted a second time is told of again.
  assert.deepEqual(answer('an app that still asks for the old fixed id: a new row all the same'), told)
  assert.equal(notificationDestination({ type: 'operative_deleted' } as never)?.kind, 'manageUsers')
})

test('P481: due when the website and the iPhone each sent it; naming Super Admins changes nothing', () => {
  let due = 0
  let superAdmins = 0
  for (let i = 0; i < 20_000; i++) {
    const users = company()
    const target = pick(users)
    const actor = pick([...users, null])
    const role = staffAccountRole(target)
    const now = operativeDeletedNotice({
      person: { id: target.id, firstName: target.firstName, surname: target.surname, email: target.email, role },
      actor: actor ? rulebookPerson(actor, users) : null, roster: rulebookRoster(users),
    })
    // `deleteUser` in lib/stores/userStore.ts until 1.178.0, with `notifyCompanyActivity`.
    const website = role.isOperativeMode && !role.isAdmin
    const iPhone = role.isOperativeMode && !role.isAdmin && !role.isSuperAdmin
    if (role.isSuperAdmin) {
      // The one place the two tests could part: nobody can delete a Super Admin.
      superAdmins += 1
      assert.equal(userDeleteRefusal({ id: 'x', email: null, role: { ...role, isSuperAdmin: true, isAdmin: true, isOperativeMode: false } } as never, { id: target.id, role }, {}), 'super_admin')
      continue
    }
    assert.equal(website, iPhone)
    assert.equal(now != null, website)
    if (!now) continue
    due += 1
    assert.equal(now.message, `${personSignatureName({ firstName: target.firstName, surname: target.surname, email: target.email }) || 'An operative'} was deleted.`)
    assert.deepEqual(now.rows, companyActivityRecipients(actor ? rulebookPerson(actor, users) : null, rulebookRoster(users)).map((userId) => ({ userId, id: null })))
    assert.equal(now.relatedId, target.id)
  }
  assert.ok(due > 1_000 && superAdmins > 500, `${due} ${superAdmins}`)
})

test('P480: which Operatives and Managers rows are the person\'s, as the website and the iPhone each decided', () => {
  const theirs = Object.entries(ROSTER_ROWS).filter(([, row]) => personRosterRowBelongs(row, DELETED_PERSON)).map(([name]) => name)
  assert.deepEqual(theirs, ['their email in other letters', 'their id, no email', 'linked to a former id', 'linked, on their email', 'linked by uid'])
  /** `PersonRosterRows` in the iPhone's Rulebook+FormerPeopleWrites.swift, line by line. */
  const key = (value: unknown) => (typeof value === 'string' ? value : '').trim().toLowerCase()
  const belongs = (id: string, data: Record<string, unknown>, personIds: string[], email: string) => {
    const personEmail = key(email)
    const rowEmail = key(data.email)
    if (personEmail !== '' && rowEmail === personEmail) return true
    if (rowEmail !== '' && rowEmail !== personEmail) return false
    const ids = new Set(personIds.map(key).filter((value) => value !== ''))
    return [id, data.linkedUserId, data.userId, data.uid].some((value) => ids.has(key(value)))
  }
  const link = (data: Record<string, unknown>) => {
    for (const value of [data.linkedUserId, data.userId, data.uid]) if (typeof value === 'string' && value.trim() !== '') return value.trim()
    return ''
  }
  const unique = (values: string[]) => values.filter((value, index) => value !== '' && values.indexOf(value) === index)
  const values = ['u-1', 'U-1', ' u-1 ', 'u-2', 'old-1', '', ' ', null, undefined, 7]
  const emails = ['sam@site.example', 'Sam@Site.example', ' sam@site.example ', 'jo@site.example', '', ' ', null, undefined, 7]
  let kept = 0
  for (let i = 0; i < 20_000; i++) {
    const row = { id: pick(['u-1', 'U-1', 'row-9', 'old-1']), data: { email: pick(emails), linkedUserId: pick(values), userId: pick(values), uid: pick(values) } as Record<string, unknown> }
    const ids = Array.from({ length: 1 + next(3) }, () => pick(['u-1', 'U-1', 'u-2', 'old-1']))
    const email = String(pick(emails) ?? '')
    const now = personRosterRowBelongs(row, { ids, email })
    if (now) kept += 1
    assert.equal(now, belongs(row.id, row.data, ids, email))
    assert.equal(personRosterRowLink(row), link(row.data))
    // The reads: `deleteUser` on the website until 1.178.0, and `emailQueryValues` / `idSpellings` on the iPhone.
    const typed = String(pick(emails) ?? '')
    const plan = personRosterRowsReadPlan({ ids, emails: [typed, email, typed.trim().toLowerCase()] })
    const emailValues = personEmailQueryValues(typed, email, typed.trim().toLowerCase())
    const linkIds = Array.from(new Set(ids.flatMap((id) => [id, id.toUpperCase(), id.toLowerCase()]))).slice(0, 30)
    assert.deepEqual(plan.queries, [
      ...(emailValues.length > 0 ? [{ field: 'email', op: 'in', values: emailValues.slice(0, 30) }] : []),
      ...['linkedUserId', 'userId', 'uid'].map((field) => ({ field, op: 'in', values: linkIds })),
    ])
    assert.deepEqual(new Set(emailValues), new Set(unique([typed, email].map((value) => value.trim()).flatMap((value) => [value, value.toLowerCase()]))))
    assert.deepEqual(linkIds, unique(ids.flatMap((id) => [id, id.toUpperCase(), id.toLowerCase()])))
    assert.deepEqual(plan.documentIds, unique(ids))
  }
  assert.ok(kept > 2_000 && kept < 18_000, String(kept))
})

test('P483: the question names the person and what happens to their bookings', () => {
  assert.deepEqual(deleteUserQuestion({ firstName: 'Sam', surname: 'Lee' }), {
    title: 'Delete user?',
    message: 'Delete Sam Lee? Their bookings from today on are removed; past ones stay. If they also work for another company on Project Planner, they lose their access there too. This cannot be undone.',
    cancel: 'Cancel',
    confirm: 'Delete',
  })
  const start = (person: Parameters<typeof deleteUserQuestion>[0]) => deleteUserQuestion(person).message.split('? ')[0]
  assert.equal(start({ firstName: 'Ann  Marie', surname: ' ' }), 'Delete Ann Marie')
  assert.equal(start({ firstName: '', surname: '', email: 'sam@site.example' }), 'Delete sam@site.example')
  assert.equal(start(null), 'Delete this person')
})

test('1.201.0: the question says that other companies lose the person too, except where they only leave this one', () => {
  const sam = { firstName: 'Sam', surname: 'Lee' }
  for (const options of [undefined, null, {}, { actorManagesOperatives: true }, { ownCompanyIsAnother: false }, { ownCompanyIsAnother: null }])
    assert.ok(deleteUserQuestion(sam, options).message.includes(DELETE_USER_OTHER_COMPANIES_SENTENCE), JSON.stringify(options))
  assert.equal(
    deleteUserQuestion(sam, { ownCompanyIsAnother: true }).message,
    'Delete Sam Lee? Their bookings from today on are removed; past ones stay. This cannot be undone.'
  )
})

test('P483: what the question says is what `userDeleteWrites` removes, in the company\'s time zone', () => {
  const now = '2026-12-21T23:30:00.000Z'
  const at = (iso: string) => new Date(iso).getTime()
  const bookings = [
    { id: 'b-20', operativeId: 'u-1', dateMs: at('2026-12-20T00:00:00Z') }, { id: 'b-21', operativeId: 'u-1', dateMs: at('2026-12-21T00:00:00Z') },
    { id: 'b-22', operativeId: 'u-1', dateMs: at('2026-12-22T00:00:00Z') },
  ]
  const managerSiteBookings = [{ id: 's-20', userId: 'u-1', dateMs: at('2026-12-20T00:00:00Z') }, { id: 's-21', userId: 'u-1', dateMs: at('2026-12-21T00:00:00Z') }]
  const removed = (actorManagesOperatives: boolean) => {
    const steps = userDeleteWrites({
      orgId: 'org-1', user: { id: 'u-1', email: 'sam@site.example' }, actorUserId: 'u-2', platform: 'web', bookings, managerSiteBookings, nowIso: now, tz: 'Europe/London', actorManagesOperatives,
    })
    return steps.flatMap((step) => step.writes).filter((write) => write.op === 'delete').map((write) => write.path.split('/').at(-1) ?? '').filter((id) => /^[bs]-/.test(id))
  }
  assert.match(deleteUserQuestion(null).message, /from today on are removed; past ones stay/)
  assert.deepEqual(removed(false), ['b-21', 'b-22', 's-21'])
  assert.match(deleteUserQuestion(null, { actorManagesOperatives: true }).message, /from tomorrow on are removed; today's and past ones stay/)
  assert.deepEqual(removed(true), ['b-22'])
})

test('P694: the invitation that is sent again is the one the website sent', () => {
  /** `pickOpenInvitation` in lib/orgSetup/resendInvitation.ts until 1.178.0. */
  const instantMs = (value: unknown): number => {
    if (!value) return 0
    if (value instanceof Date) return value.getTime()
    if (typeof value === 'number') return value
    const withToDate = value as { toDate?: () => Date; seconds?: number }
    if (typeof withToDate.toDate === 'function') return withToDate.toDate().getTime()
    if (typeof withToDate.seconds === 'number') return withToDate.seconds * 1000
    if (typeof value === 'string') return Date.parse(value) || 0
    return 0
  }
  const before = (rows: Array<{ id: string; data: Record<string, unknown> }>) =>
    rows
      .filter((row) => row.data.isUsed !== true)
      .map((row) => {
        const role = invitationRole(row.data)
        return { id: row.id, role: role === 'member' ? 'manager' : role, firstName: typeof row.data.firstName === 'string' ? row.data.firstName : '', createdAtMs: instantMs(row.data.createdAt) }
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs)[0] ?? null
  for (let i = 0; i < 10_000; i++) {
    const rows = Array.from({ length: next(5) }, (_, index) => ({
      id: `inv-${index}`,
      data: {
        isUsed: pick([true, false, undefined, 'true', 1]), role: pick(['admin', 'manager', 'operative', 'member', 'Admin', '', undefined]), firstName: pick(['Sam', '', undefined, 3]),
        permissions: pick([undefined, {}, { adminAccess: true }, { operativeMode: true }, { manager: true }]),
        createdAt: pick([undefined, null, 5, 1_797_000_000_000, '2026-12-01', 'x', new Date(1_797_100_000_000), { seconds: 1_797_000_000 }, { toDate: () => new Date(1_797_200_000_000) }, {}]),
      },
    }))
    assert.deepEqual(pickOpenInvitation(rows), before(rows))
  }
  assert.match(RESEND_NO_OPEN_INVITATION_MESSAGE, /^No open invitation was found for this email\./)
})

test('the cross-platform cases have one name each', () => {
  const names = androidSignOffAndDeleteCases().map((sample) => `${sample.function}: ${sample.name}`)
  assert.equal(new Set(names).size, names.length)
})
