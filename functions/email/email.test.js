'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { nextRateLimitState, USER_LIMITS } = require('./rateLimit')
const { parseAttachments, MAX_TOTAL_BYTES } = require('./attachments')
const { resolveRecipients } = require('./recipients')
const { TEMPLATES, SERVER_TEMPLATES } = require('./templates')
const { createSendEmailHandler, resendBatchSender, resendSender, sameSecret, RESEND_BATCH_MAX } = require('./handler')

const ORG = 'org-1'
const INVITE_ID = '3f2c8a51-7d1e-4b6a-9c0f-2a4b6c8d0e1f'
const pdf = (bytes = 3) => Buffer.alloc(bytes, 1).toString('base64')

// ---------------------------------------------------------------------------------------------------------------
// Fixture organisation: admin A, manager M, operative O (all active), operative X deactivated, stranger S elsewhere.

function fixture(overrides = {}) {
  const users = {
    A: { email: 'admin@example.com', firstName: 'Ada', surname: 'Admin', organizationId: ORG, adminAccess: true, role: 'admin' },
    M: { email: 'manager@example.com', firstName: 'Max', surname: 'Manager', organizationId: ORG, role: 'manager', manager: true },
    O: { email: 'op@example.com', firstName: 'Oli', surname: 'Op', organizationId: ORG, role: 'operative', operativeMode: true },
    X: { email: 'gone@example.com', firstName: 'Xena', organizationId: ORG, role: 'operative', isActive: false },
    S: { email: 'stranger@example.com', firstName: 'Sam', organizationId: 'other-org', role: 'admin', adminAccess: true },
    ...overrides.users,
  }
  const org = {
    name: 'Acme <Builders> Ltd',
    countryCode: 'GB',
    creatorUserId: 'A',
    members: { A: 'admin', M: 'manager', O: 'operative', X: 'operative' },
    ...overrides.org,
  }
  const invitations = {
    [INVITE_ID]: { email: 'new.person@example.com', organizationId: ORG, firstName: 'Nia', isUsed: false },
    ...overrides.invitations,
  }
  const wholesalers = [
    { id: 'w1', data: { name: 'Pipes R Us', contacts: [{ name: 'Wendy Holesale', email: 'Wendy@Pipes.example' }] } },
  ]
  const reader = {
    getOrganization: async (id) => (id === ORG ? org : null),
    getUser: async (uid) => users[uid] || null,
    getMembership: async () => null,
    getMemberDetails: async () => null,
    getInvitation: async (id) => invitations[id] || null,
    usersByEmail: async (email) =>
      Object.entries(users)
        .filter(([, data]) => String(data.email).toLowerCase() === email)
        .map(([id, data]) => ({ id, data })),
    listWholesalers: async () => wholesalers,
    // Jobs by organisation (rulebook 1.24.0 optional `jobId` on material_request; 1.27.0 `{ kind, data }`). Manager M
    // manages proj-1 (by id) and sw-1 (through their managers-list row `mrow-M`); nobody manages proj-free.
    getJob: async (orgId, jobId) => {
      const jobs = {
        [ORG]: {
          'proj-1': { kind: 'projects', data: { jobNumber: 'J-200', managerIds: ['M'] } },
          'sw-1': { kind: 'smallWorks', data: { jobNumber: 'SW-9', managerIds: ['mrow-M'] } },
          'proj-free': { kind: 'projects', data: { jobNumber: 'J-300', managerIds: ['someone-else'] } },
          ...((overrides.jobs && overrides.jobs[ORG]) || {}),
        },
        'other-org': { 'proj-x': { kind: 'projects', data: { jobNumber: 'J-200', managerIds: ['M'] } } },
      }
      return (jobs[orgId] && jobs[orgId][jobId]) || null
    },
    managersByEmail: async (orgId, email) =>
      orgId === ORG && email === 'manager@example.com' ? [{ id: 'mrow-M', data: { email: 'Manager@Example.com' } }] : [],
  }
  return { org, users, reader }
}

function makeHandler(options = {}) {
  const { org, users, reader } = fixture(options.fixture)
  const sent = []
  const logs = []
  const rateCalls = []
  const sendOptionsLog = []
  const handler = createSendEmailHandler({
    verifyIdToken: async (token) => {
      if (!token.startsWith('token-')) throw new Error('bad token')
      const uid = token.slice(6)
      return { uid, email: users[uid] ? users[uid].email : `${uid}@example.com` }
    },
    verifyAppCheck: async (token) => {
      if (token !== 'good-app-check') throw new Error('bad app check')
    },
    reader,
    consumeRateLimit: async (key, count, limits) => {
      rateCalls.push({ key, count, limits })
      return options.rateLimited ? { allowed: false, retryAfterSec: 120 } : { allowed: true }
    },
    sendMessage: async (message, sendOptions) => {
      if (options.providerFails) throw new Error('provider down')
      sendOptionsLog.push(sendOptions)
      sent.push(message)
      return { id: `msg-${sent.length}` }
    },
    serverKey: () => options.serverKey ?? 'server-secret',
    ...(options.requestDedupe ? { requestDedupe: options.requestDedupe } : {}),
    ...(options.sendBatch ? { sendBatch: options.sendBatch } : {}),
    ...(options.reader ? { reader: options.reader(reader) } : {}),
    logger: { info: (...a) => logs.push(['info', ...a]), warn: (...a) => logs.push(['warn', ...a]), error: (...a) => logs.push(['error', ...a]) },
    now: options.now || (() => new Date('2026-11-03T09:15:00Z')),
  })
  return { handler, sent, logs, rateCalls, org, sendOptionsLog }
}

async function call(handler, { headers = {}, body, method = 'POST' }) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  const req = { method, body, get: (name) => lower[name.toLowerCase()] || '' }
  const res = {
    code: 0,
    payload: null,
    headers: {},
    status(code) {
      this.code = code
      return this
    },
    json(payload) {
      this.payload = payload
      return this
    },
    set(name, value) {
      this.headers[name] = value
      return this
    },
  }
  await handler(req, res)
  return res
}

const auth = (uid) => ({ Authorization: `Bearer token-${uid}` })

// ---------------------------------------------------------------------------------------------------------------
// Rate limiter

test('rate limit: counts every message in fixed hour and day windows', () => {
  const t0 = Date.UTC(2026, 10, 3, 9, 0, 0)
  let state = null
  for (let i = 0; i < 60; i += 1) {
    const step = nextRateLimitState(state, t0 + i * 1000, 1, USER_LIMITS)
    assert.equal(step.allowed, true)
    state = step.next
  }
  const blocked = nextRateLimitState(state, t0 + 61_000, 1, USER_LIMITS)
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.scope, 'hour')
  assert.equal(blocked.retryAfterSec, 3600 - 61)
  // Next hour: the hour count restarts, the day count carries on.
  const nextHour = nextRateLimitState(state, t0 + 3_600_000, 1, USER_LIMITS)
  assert.equal(nextHour.allowed, true)
  assert.equal(nextHour.next.hourCount, 1)
  assert.equal(nextHour.next.dayCount, 61)
})

test('rate limit: the day cap holds across hours, and a batch larger than what is left is refused whole', () => {
  const t0 = Date.UTC(2026, 10, 3, 0, 0, 0)
  const state = { hourStart: t0 + 5 * 3_600_000, hourCount: 0, dayStart: t0, dayCount: 299 }
  const blocked = nextRateLimitState(state, t0 + 5 * 3_600_000, 2, USER_LIMITS)
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.scope, 'day')
  assert.equal(nextRateLimitState(state, t0 + 5 * 3_600_000, 1, USER_LIMITS).allowed, true)
  assert.equal(nextRateLimitState(state, t0 + 24 * 3_600_000, 2, USER_LIMITS).allowed, true, 'a new day resets')
})

// ---------------------------------------------------------------------------------------------------------------
// Attachments

test('attachments: PDF / XLSX / CSV only, content type from the extension, 10 MB total', () => {
  const parsed = parseAttachments(
    [
      { filename: 'Sheet.pdf', content: pdf(), type: 'text/html' },
      { fileName: 'pay.xlsx', content: pdf() },
      { filename: 'pay.csv', content: pdf() },
    ],
    ['pdf', 'xlsx', 'csv']
  )
  assert.deepEqual(parsed.map((row) => row.contentType), [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
  ])
  assert.throws(() => parseAttachments([{ filename: 'run.exe', content: pdf() }], ['pdf']), /Only PDF/)
  assert.throws(() => parseAttachments([{ filename: 'a.html', content: pdf() }], ['pdf']), /Only PDF/)
  assert.throws(() => parseAttachments([{ filename: '../a.pdf', content: pdf() }], ['pdf']), /plain file name/)
  assert.throws(() => parseAttachments([{ filename: 'a.pdf', content: 'not base64!' }], ['pdf']), /not base64/)
  assert.throws(() => parseAttachments([{ filename: 'a.pdf', content: pdf() }], []), /does not take attachments/)
  const half = pdf(MAX_TOTAL_BYTES / 2 + 3)
  assert.throws(
    () => parseAttachments([{ filename: 'a.pdf', content: half }, { filename: 'b.pdf', content: half }], ['pdf']),
    (error) => error.status === 413
  )
})

// ---------------------------------------------------------------------------------------------------------------
// Recipient rules

async function recipients(templateName, to, data = {}, callerEmail = 'manager@example.com') {
  const { org, reader } = fixture()
  return resolveRecipients(TEMPLATES[templateName], to, { orgId: ORG, org, data, caller: { email: callerEmail }, reader })
}

test("recipients: an invite goes only to its invitation's email, for an unused invitation of this organisation", async () => {
  const rows = await recipients('invite_setup', ['New.Person@example.com'], { invitationId: INVITE_ID })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].email, 'new.person@example.com')
  await assert.rejects(recipients('invite_setup', ['attacker@example.com'], { invitationId: INVITE_ID }), /invitation's email/)
  await assert.rejects(recipients('invite_setup', ['new.person@example.com'], { invitationId: 'nope' }), /invitationId/)
  await assert.rejects(
    recipients('invite_setup', ['new.person@example.com', 'x@example.com'], { invitationId: INVITE_ID }),
    /At most 1/
  )
  const { org, reader } = fixture({ invitations: { [INVITE_ID]: { email: 'new.person@example.com', organizationId: 'other-org' } } })
  await assert.rejects(
    resolveRecipients(TEMPLATES.invite_setup, ['new.person@example.com'], { orgId: ORG, org, data: { invitationId: INVITE_ID }, caller: {}, reader }),
    /does not belong/
  )
})

test('recipients: member templates reach active members of this organisation only', async () => {
  const rows = await recipients('leave_cancelled', ['OP@example.com'])
  assert.equal(rows[0].userId, 'O')
  await assert.rejects(recipients('leave_cancelled', ['gone@example.com']), /not an active member/)
  await assert.rejects(recipients('leave_cancelled', ['stranger@example.com']), /not an active member/)
  await assert.rejects(recipients('leave_cancelled', ['nobody@example.com']), /not an active member/)
})

test('recipients: an email stored with capitals is found for a member whose own company is another one, never for a stranger', async () => {
  const { createFirestoreReader } = require('./firestoreReader')
  const users = {
    own: { email: 'Own@Example.com', organizationId: ORG },
    visitor: { email: 'Vic@Example.com', firstName: 'Vic', organizationId: 'other-org' },
    caller: { email: 'Cal@Example.com', organizationId: 'other-org' },
    away: { email: 'Away@Example.com', organizationId: 'other-org' },
    stranger: { email: 'Stranger@Example.com', organizationId: 'other-org' },
  }
  const memberships = { visitor: { role: 'manager', accountActive: true }, caller: { role: 'manager', accountActive: true }, away: { role: 'operative', accountActive: false } }
  const snap = (id, data) => ({ id, exists: Boolean(data), data: () => data })
  const doc = (path) => ({ path, get: async () => snap(path.split('/').pop(), memberships[path.split('/')[1]]) })
  const db = {
    doc,
    getAll: async (...refs) => refs.map((ref) => snap(ref.path.split('/').pop(), users[ref.path.split('/').pop()])),
    collection: () => ({
      doc: (id) => doc(`users/${id}`),
      where: (field, op, value) => ({
        limit: () => ({ get: async () => { const docs = Object.keys(users).filter((id) => users[id][field] === value).map((id) => snap(id, users[id])); return { docs, empty: docs.length === 0 } } }),
      }),
    }),
  }
  const org = { creatorUserId: 'boss', members: { own: 'operative', visitor: 'manager', away: 'operative', 'bad/id': 'operative' } }
  const to = (template, email, caller) => resolveRecipients(TEMPLATES[template], [email], { orgId: ORG, org, data: {}, caller, reader: createFirestoreReader(db) })
  const manager = { uid: 'boss', email: 'boss@example.com' }
  assert.equal((await to('leave_cancelled', 'own@example.com', manager))[0].userId, 'own')
  const rows = await to('leave_cancelled', 'vic@example.com', manager)
  assert.deepEqual([rows[0].userId, rows[0].email, rows[0].user.firstName], ['visitor', 'vic@example.com', 'Vic'])
  await assert.rejects(to('leave_cancelled', 'away@example.com', manager), /not an active member/)
  await assert.rejects(to('leave_cancelled', 'stranger@example.com', manager), /not an active member/)
  // The signed-in person's own export, also when they are a member through their membership document alone.
  assert.equal((await to('timesheet_export', 'cal@example.com', { uid: 'caller', email: 'cal@example.com' }))[0].userId, 'caller')
})

test("1.54.1 recipients: a timesheet export goes to the caller's own sign-in email only", async () => {
  const rows = await recipients('timesheet_export', ['Manager@Example.com'])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].email, 'manager@example.com')
  // Another active member, an outsider, or the caller plus someone else: refused.
  await assert.rejects(recipients('timesheet_export', ['OP@example.com']), /own sign-in email/)
  await assert.rejects(recipients('timesheet_export', ['stranger@example.com']), /own sign-in email/)
  await assert.rejects(recipients('timesheet_export', ['manager@example.com', 'op@example.com']), /At most 1|own sign-in email/)
  // No email on the token: nothing is sent.
  await assert.rejects(recipients('timesheet_export', ['manager@example.com'], {}, ''), /no sign-in email/)
})

test("recipients: a material request reaches the organisation's wholesaler contacts and the sender's own copy", async () => {
  const rows = await recipients('material_request', ['wendy@pipes.example', 'manager@example.com'])
  assert.deepEqual(rows.map((row) => [row.email, Boolean(row.isSelf), row.contactName || '']), [
    ['wendy@pipes.example', false, 'Wendy Holesale'],
    ['manager@example.com', true, ''],
  ])
  // Rulebook 1.15.0 `materialOrderRecipientCheck`: up to 3 typed addresses not saved on a wholesaler.
  const typed = await recipients('material_request', ['one@shop.example', 'two@shop.example', 'Three@shop.example', 'manager@example.com'])
  assert.deepEqual(typed.map((row) => [row.email, Boolean(row.isTyped), Boolean(row.isSelf)]), [
    ['one@shop.example', true, false],
    ['two@shop.example', true, false],
    ['three@shop.example', true, false],
    ['manager@example.com', false, true],
  ])
  await assert.rejects(
    recipients('material_request', ['wendy@pipes.example', 'a@x.example', 'b@x.example', 'c@x.example', 'd@x.example']),
    /at most 3 email addresses/
  )
  await assert.rejects(recipients('material_request', ['manager@example.com']), /Choose a wholesaler contact or add an email address/)
})

// ---------------------------------------------------------------------------------------------------------------
// Handler: authentication, membership, roles, templates

const inviteBody = { orgId: ORG, template: 'invite_setup', to: ['new.person@example.com'], data: { invitationId: INVITE_ID } }

test('handler: no token, a bad token or a GET is refused before anything is read or sent', async () => {
  const { handler, sent } = makeHandler()
  assert.equal((await call(handler, { body: inviteBody })).code, 401)
  assert.equal((await call(handler, { headers: { Authorization: 'Bearer forged' }, body: inviteBody })).code, 401)
  assert.equal((await call(handler, { method: 'GET', headers: auth('A'), body: inviteBody })).code, 405)
  assert.equal(sent.length, 0)
})

test('handler: App Check is verified when present and only logged when absent', async () => {
  const { handler, logs, sent } = makeHandler()
  const bad = await call(handler, { headers: { ...auth('A'), 'X-Firebase-AppCheck': 'forged' }, body: inviteBody })
  assert.equal(bad.code, 401)
  const good = await call(handler, { headers: { ...auth('A'), 'X-Firebase-AppCheck': 'good-app-check' }, body: inviteBody })
  assert.equal(good.code, 200)
  const none = await call(handler, { headers: auth('A'), body: inviteBody })
  assert.equal(none.code, 200)
  assert.ok(logs.some((row) => row[0] === 'warn' && /App Check/.test(row[1])))
  assert.equal(sent.length, 2)
})

test('handler: an invite renders server-side from a fixed address with the organisation as display name', async () => {
  const { handler, sent, rateCalls } = makeHandler()
  const res = await call(handler, { headers: auth('M'), body: { ...inviteBody, data: { ...inviteBody.data, html: '<b>evil</b>' }, fromName: 'PayPal' } })
  assert.equal(res.code, 200)
  assert.equal(res.payload.sent, true)
  assert.equal(sent.length, 1)
  const message = sent[0]
  assert.equal(message.from, '"Acme Builders Ltd" <info@projectplanner.us>')
  assert.deepEqual(message.to, ['new.person@example.com'])
  assert.equal(message.reply_to, 'info@projectplanner.us')
  assert.match(message.subject, /^Welcome to Project Planner — Acme <Builders> Ltd$/)
  assert.ok(message.html.includes(`https://www.projectplanner.us/setup-password.html?token=${INVITE_ID}`))
  assert.ok(message.html.includes('Acme &lt;Builders&gt; Ltd'))
  assert.ok(!message.html.includes('<b>evil</b>'))
  assert.deepEqual(rateCalls, [{ key: 'M', count: 1, limits: USER_LIMITS }])
})

test('handler: callers outside the organisation, deactivated callers and operatives on staff templates are refused', async () => {
  const { handler, sent } = makeHandler()
  assert.equal((await call(handler, { headers: auth('S'), body: inviteBody })).code, 403, 'admin of another company')
  assert.equal((await call(handler, { headers: auth('X'), body: inviteBody })).code, 403, 'deactivated')
  assert.equal((await call(handler, { headers: auth('O'), body: inviteBody })).code, 403, 'operative')
  assert.equal((await call(handler, { headers: auth('A'), body: { ...inviteBody, orgId: 'missing' } })).code, 404)
  assert.equal(sent.length, 0)
})

test('handler: an app cannot send free HTML (web_rendered is server only) or an unknown template', async () => {
  const { handler, sent } = makeHandler()
  const free = await call(handler, {
    headers: auth('A'),
    body: { orgId: ORG, template: 'web_rendered', to: ['victim@example.com'], data: { subject: 'Hi', html: '<a href="x">Login</a>' } },
  })
  assert.equal(free.code, 400)
  assert.equal((await call(handler, { headers: auth('A'), body: { ...inviteBody, template: 'anything' } })).code, 400)
  assert.equal(sent.length, 0)
})

test('handler: material request — admins and managers only (1.15.0 canSendMaterialOrders), contacts plus own copy, reply-to the sender', async () => {
  const { handler, sent } = makeHandler()
  const materialBody = {
    orgId: ORG,
    template: 'material_request',
    to: ['wendy@pipes.example'],
    data: { requestType: 'quote', jobNumber: 'J-1', materials: [{ material: 'Pipe', quantity: 1, unit: 'Number' }] },
  }
  const refused = await call(handler, { headers: auth('O'), body: materialBody })
  assert.equal(refused.code, 403)
  assert.match(refused.payload.error || JSON.stringify(refused.payload), /Only admins and managers can send quotes and orders/)
  assert.equal(sent.length, 0)
  assert.equal((await call(handler, { headers: auth('A'), body: materialBody })).code, 200)
  sent.length = 0
  const res = await call(handler, {
    headers: auth('M'),
    body: {
      orgId: ORG,
      template: 'material_request',
      to: ['wendy@pipes.example', 'manager@example.com'],
      data: {
        requestType: 'order',
        jobNumber: 'J-100',
        siteName: 'High St',
        siteAddress: '1 High St',
        deliveryRequiredAt: '2026-11-04T08:00:00Z',
        materials: [
          { material: '22mm pipe', quantity: 4, unit: 'length' },
          { material: 'Arctic flex', quantity: 2, unit: 'Drum', orderUnit: 'Reel', contentAmount: 50, contentMeasure: 'm' },
        ],
      },
    },
  })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 2)
  assert.equal(sent[0].subject, 'Material order request — J-100 — Acme <Builders> Ltd')
  assert.equal(sent[1].subject, 'Copy: Material order request — J-100 — Acme <Builders> Ltd')
  assert.equal(sent[0].reply_to, 'manager@example.com')
  assert.ok(sent[0].html.includes('Hi Wendy,'))
  assert.ok(sent[0].html.includes('4no lengths'))
  // Rulebook 1.48.0: the new payload fields reach `materialLineText` through the sanitiser.
  assert.ok(sent[0].html.includes('2no 50m reels'))
  assert.ok(sent[0].html.includes('Wednesday 4 November at 08:00'))
  assert.ok(sent[0].html.includes('Tuesday, 3 November 2026 at 09:15'))
})

test('handler: timesheet export — staff only, a member recipient, PDF attachments, Storage-only links', async () => {
  const { handler, sent } = makeHandler()
  const body = {
    orgId: ORG,
    template: 'timesheet_export',
    to: ['manager@example.com'],
    data: { weekTitle: 'Week 44', paymentRunStamp: '26.10.26 01.11.26', timesheetCount: 1 },
    attachments: [{ filename: 'Oli Op timesheet.pdf', content: pdf(), type: 'application/pdf' }],
  }
  const ok = await call(handler, { headers: auth('M'), body })
  assert.equal(ok.code, 200, JSON.stringify(ok.payload))
  assert.equal(sent[0].attachments[0].content_type, 'application/pdf')
  assert.ok(sent[0].html.includes('Hello Max,'))
  assert.equal((await call(handler, { headers: auth('O'), body })).code, 403)
  // 1.54.1: never another member's address, only the caller's own.
  assert.equal((await call(handler, { headers: auth('M'), body: { ...body, to: ['op@example.com'] } })).code, 403)
  const phishing = await call(handler, {
    headers: auth('M'),
    body: { ...body, data: { ...body.data, downloadLinks: [{ fileName: 'x.pdf', url: 'https://evil.example/x.pdf' }] } },
  })
  assert.equal(phishing.code, 400)
  const exe = await call(handler, { headers: auth('M'), body: { ...body, attachments: [{ filename: 'x.exe', content: pdf() }] } })
  assert.equal(exe.code, 400)
  assert.equal(sent.length, 1)
})

test('handler: rate limited senders get 429 with Retry-After and nothing is sent', async () => {
  const { handler, sent } = makeHandler({ rateLimited: true })
  const res = await call(handler, { headers: auth('A'), body: inviteBody })
  assert.equal(res.code, 429)
  assert.equal(res.headers['Retry-After'], '120')
  assert.equal(sent.length, 0)
})

test('handler: provider failure is a 502 with sent false', async () => {
  const { handler } = makeHandler({ providerFails: true })
  const res = await call(handler, { headers: auth('A'), body: inviteBody })
  assert.equal(res.code, 502)
  assert.equal(res.payload.sent, false)
})

// ---------------------------------------------------------------------------------------------------------------
// Web server mode

const webBody = { template: 'web_rendered', to: ['someone@example.com'], data: { subject: 'Your code', html: '<p>123456</p>', replyTo: 'visitor@example.com' } }

test('server mode: auth_rendered counts in its own server-auth bucket, with or without a signed-in caller', async () => {
  const { AUTH_LIMITS, AUTH_RATE_KEY } = require('./rateLimit')
  const { handler, sent, rateCalls } = makeHandler()
  const body = { ...webBody, template: 'auth_rendered' }
  const anonymous = await call(handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret' }, body })
  assert.equal(anonymous.code, 200, JSON.stringify(anonymous.payload))
  const signedIn = await call(handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('A') }, body })
  assert.equal(signedIn.code, 200, JSON.stringify(signedIn.payload))
  assert.equal(sent.length, 2)
  assert.deepEqual(rateCalls.map((row) => row.key), [AUTH_RATE_KEY, AUTH_RATE_KEY])
  assert.equal(rateCalls[0].limits, AUTH_LIMITS)
  // Not an app template: an app caller cannot use it.
  const app = await call(handler, { headers: auth('A'), body: { ...body, orgId: ORG } })
  assert.equal(app.code, 400)
  assert.equal(SERVER_TEMPLATES.auth_rendered.maxRecipients, 1)
})

test('server mode: the server key is required and compared exactly; app templates are not available with it', async () => {
  const { handler, sent } = makeHandler()
  assert.equal((await call(handler, { headers: { 'X-Project-Planner-Server-Key': 'guess' }, body: webBody })).code, 401)
  const unset = makeHandler({ serverKey: '' })
  assert.equal((await call(unset.handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret' }, body: webBody })).code, 401)
  const appTemplate = await call(handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret' }, body: inviteBody })
  assert.equal(appTemplate.code, 400)
  assert.equal(sent.length, 0)
})

test('server mode: web_rendered sends the HTML the web route built, from the fixed address', async () => {
  const { handler, sent, rateCalls } = makeHandler()
  const res = await call(handler, {
    headers: { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('A') },
    body: { ...webBody, orgId: ORG, fromName: 'PayPal', data: { ...webBody.data, headers: { 'List-Unsubscribe': '<https://x>', Bcc: 'all@example.com' } } },
  })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent[0].from, '"Acme Builders Ltd" <info@projectplanner.us>')
  assert.equal(sent[0].html, '<p>123456</p>')
  assert.equal(sent[0].reply_to, 'visitor@example.com')
  assert.deepEqual(sent[0].headers, { 'List-Unsubscribe': '<https://x>' })
  assert.equal(rateCalls[0].key, 'A')
  const anonymous = await call(handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret' }, body: webBody })
  assert.equal(anonymous.code, 200)
  assert.equal(sent[1].from, '"Project Planner" <info@projectplanner.us>')
  assert.equal(rateCalls[1].key, 'server')
  assert.equal(SERVER_TEMPLATES.web_rendered.maxRecipients, 1)
})

// ---------------------------------------------------------------------------------------------------------------
// Resend call (mocked fetch)

test('resendSender posts one message to Resend with the secret key', async () => {
  const calls = []
  const send = resendSender(() => 're_test', async (url, init) => {
    calls.push({ url, init })
    return { ok: true, text: async () => JSON.stringify({ id: 'abc' }) }
  })
  const result = await send({ from: 'x', to: ['a@example.com'], subject: 's', html: 'h' })
  assert.equal(result.id, 'abc')
  assert.equal(calls[0].url, 'https://api.resend.com/emails')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer re_test')
  const failing = resendSender('re_test', async () => ({ ok: false, status: 422, text: async () => 'bad' }))
  await assert.rejects(failing({}), /Resend 422/)
  await assert.rejects(resendSender('')({}), /RESEND_API_KEY/)
})

test('server mode: a stored key or header with a trailing newline or spaces still matches (trimmed both sides)', async () => {
  assert.equal(sameSecret('server-secret', 'server-secret\n'), true)
  assert.equal(sameSecret(' server-secret\r\n', 'server-secret'), true)
  assert.equal(sameSecret('server-secret', 'server-secret2'), false)
  assert.equal(sameSecret('   ', '   '), false)
  assert.equal(sameSecret('', ''), false)
  assert.equal(sameSecret(undefined, 'server-secret'), false)
  const fromFile = makeHandler({ serverKey: 'server-secret\n' })
  const res = await call(fromFile.handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret' }, body: webBody })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  const blank = makeHandler({ serverKey: '\n' })
  assert.equal((await call(blank.handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret' }, body: webBody })).code, 401)
})

test('server mode: fromCaller sends as "<caller name> via Project Planner" from the fixed address; ccCaller copies the caller on the one message', async () => {
  const { handler, sent } = makeHandler()
  const res = await call(handler, {
    headers: { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('M') },
    body: {
      ...webBody,
      orgId: ORG,
      // A caller-chosen name or CC address is ignored: only the verified caller's own profile is used.
      data: { ...webBody.data, replyTo: 'manager@example.com', fromCaller: true, ccCaller: true, fromName: 'PayPal', cc: ['all@example.com'] },
    },
  })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].from, '"Max Manager via Project Planner" <info@projectplanner.us>')
  assert.deepEqual(sent[0].cc, ['manager@example.com'])
  assert.equal(sent[0].reply_to, 'manager@example.com')
  assert.equal(res.payload.ccSupported, true)
  assert.equal(res.payload.results[0].id, 'msg-1')
  assert.deepEqual(res.payload.results[0].cc, ['manager@example.com'])
  // Without a signed-in caller nothing changes.
  await call(handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret' }, body: { ...webBody, data: { ...webBody.data, fromCaller: true, ccCaller: true } } })
  assert.equal(sent[1].from, '"Project Planner" <info@projectplanner.us>')
  assert.equal(sent[1].cc, undefined)
})

test('server mode: a provider refusal names its reason in the 502', async () => {
  const { handler } = makeHandler({ providerFails: true })
  const res = await call(handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret' }, body: webBody })
  assert.equal(res.code, 502)
  assert.match(res.payload.error, /provider down/)
})

// ---------------------------------------------------------------------------------------------------------------
// Caller envelope for app callers (templates with `callerEnvelope: true`, e.g. iOS material_request)

const iosMaterialBody = (overrides = {}) => ({
  orgId: ORG,
  template: 'material_request',
  to: ['wendy@pipes.example'],
  data: {
    requestType: 'order',
    jobNumber: 'J-200',
    deliveryRequiredAt: '2026-11-04T08:00:00Z',
    materials: [{ material: '22mm pipe', quantity: 4, unit: 'length' }],
    fromCaller: true,
    ccCaller: true,
    ...overrides,
  },
})

test('app caller envelope: material_request opts in; other app templates do not', () => {
  assert.equal(TEMPLATES.material_request.callerEnvelope, true)
  for (const name of ['invite_setup', 'password_reset_link', 'timesheet_export', 'leave_cancelled']) {
    assert.notEqual(TEMPLATES[name].callerEnvelope, true, name)
  }
})

test('app caller envelope: From "<users doc name> via Project Planner", Reply-To and CC the verified caller, one message per wholesaler', async () => {
  const { handler, sent, rateCalls } = makeHandler()
  const res = await call(handler, { headers: { ...auth('M'), 'X-Firebase-AppCheck': 'good-app-check' }, body: iosMaterialBody() })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].from, '"Max Manager via Project Planner" <info@projectplanner.us>')
  assert.deepEqual(sent[0].to, ['wendy@pipes.example'])
  assert.deepEqual(sent[0].cc, ['manager@example.com'])
  assert.equal(sent[0].reply_to, 'manager@example.com')
  assert.equal(sent[0].subject, 'Material order request — J-200 — Acme <Builders> Ltd')
  assert.equal(res.payload.ccSupported, true)
  assert.deepEqual(res.payload.results, [{ to: 'wendy@pipes.example', id: 'msg-1', cc: ['manager@example.com'] }])
  // Existing per-user limits, one count per wholesaler message.
  assert.deepEqual(rateCalls, [{ key: 'M', count: 1, limits: USER_LIMITS }])
})

test('a caller whose own company is another one is reached on the number this organisation has for them, never the account\'s', async () => {
  const visitor = { email: 'vic@example.com', firstName: 'Vic', surname: 'Visitor', organizationId: 'other-org', role: 'admin', adminAccess: true, mobileNumber: '07700 900001', phone: '07700 900001' }
  const textFor = async (record, over = {}, body = {}) => {
    const { handler, sent } = makeHandler({
      fixture: { users: { A: { ...visitor, ...over } } },
      reader: (base) => ({ ...base, getMemberDetails: async (orgId, uid) => (record instanceof Error ? Promise.reject(record) : orgId === ORG && uid === 'A' ? record : null) }),
    })
    const res = await call(handler, { headers: { ...auth('A'), 'X-Firebase-AppCheck': 'good-app-check' }, body: iosMaterialBody(body) })
    assert.equal(res.code, 200, JSON.stringify(res.payload))
    return JSON.stringify(sent[0])
  }
  const here = await textFor({ mobileNumber: '07700 900002' })
  assert.deepEqual([here.includes('07700 900002'), here.includes('07700 900001')], [true, false])
  for (const none of [null, new Error('read failed')]) assert.equal((await textFor(none)).includes('07700 900001'), false)
  assert.equal((await textFor(null, { organizationId: ORG })).includes('07700 900001'), true, 'their own company: as before')
  // An app sends the number it holds, which is the account's.
  const sentByApp = { senderPhone: '07700 900001' }
  for (const none of [null, new Error('read failed')]) assert.equal((await textFor(none, {}, sentByApp)).includes('07700 900001'), false)
  assert.equal((await textFor(null, { organizationId: ORG, mobileNumber: '', phone: '' }, sentByApp)).includes('07700 900001'), true, 'their own company: as before')
})

test('a packed rulebook without the rule for people of another company stops the functions from loading', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'packed-'))
  try {
    fs.copyFileSync(path.join(__dirname, '../loadCanonical.js'), path.join(folder, 'loadCanonical.js'))
    const packed = fs.readFileSync(path.join(__dirname, '../canonical-business.js'), 'utf8')
    for (const name of ['detailsKeptHere', 'organizationDetailsPerson']) {
      const file = path.join(folder, 'loadCanonical.js')
      fs.writeFileSync(path.join(folder, 'canonical-business.js'), `${packed}\n;ProjectPlannerCanonical = { ...ProjectPlannerCanonical, ${name}: undefined };`)
      delete require.cache[require.resolve(file)]
      assert.throws(() => require(file), /missing member details helpers/)
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true })
  }
})

test('app caller envelope: a spoofed fromName, cc, replyTo or sender in the body is ignored', async () => {
  const { handler, sent } = makeHandler()
  const res = await call(handler, {
    headers: auth('M'),
    body: {
      ...iosMaterialBody({
        fromName: 'PayPal',
        senderName: 'PayPal Security',
        senderEmail: 'attacker@evil.example',
        cc: ['all@example.com'],
        replyTo: 'attacker@evil.example',
      }),
      fromName: 'PayPal',
      cc: ['all@example.com'],
      replyTo: 'attacker@evil.example',
    },
  })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].from, '"Max Manager via Project Planner" <info@projectplanner.us>')
  assert.deepEqual(sent[0].cc, ['manager@example.com'])
  assert.equal(sent[0].reply_to, 'manager@example.com')
  assert.equal(sent[0].bcc, undefined)
  assert.ok(!JSON.stringify(sent[0]).includes('evil.example'))
  assert.ok(!JSON.stringify(sent[0]).includes('PayPal'))
})

test('material_request: with recipientNames each address is greeted by its own name; without it exactly as before', async () => {
  const to = ['wendy@pipes.example', 'One@Shop.example', 'two@shop.example']
  const greetings = async (data, over = {}) => {
    const { handler, sent } = makeHandler()
    const res = await call(handler, { headers: auth('M'), body: { ...iosMaterialBody(data), to, ...over } })
    assert.equal(res.code, 200, JSON.stringify(res.payload))
    return { sent, hi: Object.fromEntries(sent.map((message) => [message.to[0], /Hi ([^,]*),/.exec(message.html)[1]])) }
  }
  // An app that sends no names: the first contact's name for everybody, as today.
  const today = { 'wendy@pipes.example': 'Wendy', 'one@shop.example': 'Wendy', 'two@shop.example': 'Wendy' }
  for (const none of [undefined, null, 'Bob', ['Bob']]) assert.deepEqual((await greetings({ recipientNames: none })).hi, today)
  // Its own name for each; a saved contact not named in the request keeps the stored one, a typed address "there".
  const named = await greetings({ recipientNames: { 'one@shop.example': 'Bob Brown', 'new@evil.example': 'Eve' } })
  assert.deepEqual(named.hi, { 'wendy@pipes.example': 'Wendy', 'one@shop.example': 'Bob', 'two@shop.example': 'there' })
  assert.ok(!JSON.stringify(named.sent).includes('evil.example'), 'a name never adds a recipient')
  assert.deepEqual((await greetings({ recipientNames: {} })).hi, { ...today, 'one@shop.example': 'there', 'two@shop.example': 'there' })
  // The name the sender picked wins over the stored one; the key's spaces and capitals do not matter.
  assert.equal((await greetings({ recipientNames: { ' Wendy@Pipes.example ': 'Wes' } })).hi['wendy@pipes.example'], 'Wes')
  // Cleaned and cut; anything that is not text is no name.
  const odd = await greetings({ sendAsPlainText: true, recipientNames: { 'one@shop.example': `Bob\r\n<b>${'x'.repeat(200)}`, 'two@shop.example': { name: 'Eve' } } })
  assert.equal(odd.hi['one@shop.example'], `Bob &lt;b&gt;${'x'.repeat(112)}`)
  assert.equal(odd.hi['two@shop.example'], 'there')
  // The sender's own "Copy:" keeps the first supplier's name.
  const copy = await greetings({ fromCaller: undefined, ccCaller: undefined, recipientNames: { 'one@shop.example': 'Bob' } }, { to: ['one@shop.example', 'manager@example.com'] })
  assert.deepEqual(copy.hi, { 'one@shop.example': 'Bob', 'manager@example.com': 'Bob' })
})

test("app caller envelope: the sender's own address in `to` is dropped when they are CC'd (no separate Copy: email)", async () => {
  const { handler, sent, rateCalls } = makeHandler()
  const res = await call(handler, {
    headers: auth('M'),
    body: { ...iosMaterialBody(), to: ['wendy@pipes.example', 'Manager@Example.com'] },
  })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].to, ['wendy@pipes.example'])
  assert.ok(!sent.some((message) => /^Copy: /.test(message.subject)))
  assert.equal(rateCalls[0].count, 1)
  // materialOrderRecipientCheck still runs on the full list: only the sender is still refused.
  const selfOnly = await call(handler, { headers: auth('M'), body: { ...iosMaterialBody(), to: ['manager@example.com'] } })
  assert.equal(selfOnly.code, 400)
  // canSendMaterialOrders is unchanged: an operative is refused even with the envelope flags.
  assert.equal((await call(handler, { headers: auth('O'), body: iosMaterialBody() })).code, 403)
  // A caller of another organisation is refused before anything is sent.
  assert.equal((await call(handler, { headers: auth('S'), body: iosMaterialBody() })).code, 403)
  assert.equal(sent.length, 1)
})

test('app caller envelope: without the flags, material_request keeps the organisation From, no CC and the Copy: message', async () => {
  const { handler, sent } = makeHandler()
  const res = await call(handler, {
    headers: auth('M'),
    body: { ...iosMaterialBody({ fromCaller: undefined, ccCaller: undefined }), to: ['wendy@pipes.example', 'manager@example.com'] },
  })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 2)
  assert.equal(sent[0].from, '"Acme Builders Ltd" <info@projectplanner.us>')
  assert.equal(sent[0].cc, undefined)
  assert.equal(sent[0].reply_to, 'manager@example.com')
  assert.match(sent[1].subject, /^Copy: /)
})

test('app caller envelope: with no users-document name the From falls back to the organisation, CC still the verified email', async () => {
  const { handler, sent } = makeHandler({ fixture: { users: { M: { email: 'manager@example.com', organizationId: ORG, role: 'manager', manager: true } } } })
  const res = await call(handler, { headers: auth('M'), body: iosMaterialBody() })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent[0].from, '"Acme Builders Ltd" <info@projectplanner.us>')
  assert.deepEqual(sent[0].cc, ['manager@example.com'])
})

test('app caller envelope: a template without the opt-in still ignores fromCaller / ccCaller', async () => {
  const { handler, sent } = makeHandler()
  const res = await call(handler, {
    headers: auth('M'),
    body: { ...inviteBody, data: { ...inviteBody.data, fromCaller: true, ccCaller: true } },
  })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent[0].from, '"Acme Builders Ltd" <info@projectplanner.us>')
  assert.equal(sent[0].cc, undefined)
  assert.equal(sent[0].reply_to, 'info@projectplanner.us')
})

test('server mode is unchanged by the app envelope: web_rendered keeps its caller From, CC and the route replyTo', async () => {
  const { handler, sent } = makeHandler()
  const res = await call(handler, {
    headers: { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('M') },
    body: { ...webBody, orgId: ORG, to: ['wendy@pipes.example'], data: { ...webBody.data, replyTo: 'route@example.com', fromCaller: true, ccCaller: true } },
  })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent[0].from, '"Max Manager via Project Planner" <info@projectplanner.us>')
  assert.deepEqual(sent[0].cc, ['manager@example.com'])
  assert.equal(sent[0].reply_to, 'route@example.com')
  // A server send to the caller's own address is still sent (the web route's old-deploy copy), without CC to itself.
  await call(handler, {
    headers: { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('M') },
    body: { ...webBody, orgId: ORG, to: ['manager@example.com'], data: { ...webBody.data, subject: 'Copy: x', replyTo: 'manager@example.com' } },
  })
  assert.deepEqual(sent[1].to, ['manager@example.com'])
  assert.equal(sent[1].cc, undefined)
  assert.equal(sent[1].from, '"Acme Builders Ltd" <info@projectplanner.us>')
})

// ---------------------------------------------------------------------------------------------------------------
// Rulebook 1.24.0: the shared envelope (`materialRequestEmailEnvelope`) and the optional job check

const canonical = require('../loadCanonical')

test('1.24.0 material_request: subject, From, Reply-To and CC are materialRequestEmailEnvelope', async () => {
  const { handler, sent } = makeHandler()
  const res = await call(handler, { headers: auth('M'), body: iosMaterialBody({ requestType: 'quote' }) })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  const envelope = canonical.materialRequestEmailEnvelope({
    requestType: 'quote',
    jobNumber: 'J-200',
    companyName: 'Acme <Builders> Ltd',
    caller: { name: 'Max Manager', email: 'manager@example.com' },
  })
  assert.equal(sent[0].subject, envelope.subject)
  assert.equal(sent[0].subject, 'Quote request — J-200 — Acme <Builders> Ltd')
  assert.equal(sent[0].from, `"${envelope.fromName}" <info@projectplanner.us>`)
  assert.equal(sent[0].reply_to, envelope.replyTo)
  assert.deepEqual(sent[0].cc, [...envelope.cc])
})

test('1.24.0 material_request: a jobId of this organisation (project or small works) is accepted; no jobId is accepted', async () => {
  for (const [jobId, jobNumber] of [['proj-1', 'J-200'], ['sw-1', 'SW-9'], [undefined, 'J-200'], ['', 'J-200']]) {
    const { handler, sent } = makeHandler()
    const res = await call(handler, { headers: auth('M'), body: iosMaterialBody(jobId === undefined ? { jobNumber } : { jobId, jobNumber }) })
    assert.equal(res.code, 200, `${jobId}: ${JSON.stringify(res.payload)}`)
    assert.equal(sent.length, 1)
  }
})

// Rulebook 1.27.0 (owner decision 2): with a jobId the caller must see the job (§17 `canSeeJob`) and the job number
// must be the stored one (`materialRequestJobCheck`). Without a jobId nothing changes (older builds).

test('1.27.0 / 1.33.0 material_request: every manager and admin may send for any job of the organisation; operatives never', async () => {
  // 1.33.0: every manager sees every job (`canSeeJob`), so proj-free (someone else's) is allowed for M too.
  for (const [uid, jobId, jobNumber, code] of [
    ['M', 'proj-1', 'J-200', 200],
    ['M', 'sw-1', 'SW-9', 200],
    ['M', 'proj-free', 'J-300', 200],
    ['A', 'proj-free', 'J-300', 200],
    ['O', 'proj-1', 'J-200', 403],
  ]) {
    const { handler, sent, rateCalls } = makeHandler()
    const res = await call(handler, { headers: auth(uid), body: iosMaterialBody({ jobId, jobNumber }) })
    assert.equal(res.code, code, `${uid} ${jobId}: ${JSON.stringify(res.payload)}`)
    if (code === 403) {
      assert.equal(sent.length, 0)
      assert.equal(rateCalls.length, 0)
    } else {
      assert.equal(sent.length, 1)
    }
  }
})

test('1.33.0 material_request: a manager without a toggle may send for small works they do not manage', async () => {
  const fixture = {
    jobs: { [ORG]: { 'sw-free': { kind: 'smallWorks', data: { jobNumber: 'SW-1', managerIds: ['someone-else'] } } } },
  }
  const smallWorks = makeHandler({ fixture })
  assert.equal((await call(smallWorks.handler, { headers: auth('M'), body: iosMaterialBody({ jobId: 'sw-free', jobNumber: 'SW-1' }) })).code, 200)
})

test('1.27.0 material_request: the job number must be the stored one (spaces and case aside); nothing is sent otherwise', async () => {
  for (const [jobNumber, code] of [['J-200', 200], ['  j-200 ', 200], ['J-201', 409], ['', 400]]) {
    const { handler, sent } = makeHandler()
    const res = await call(handler, { headers: auth('M'), body: iosMaterialBody({ jobId: 'proj-1', jobNumber }) })
    if (code === 400) {
      // A blank job number is refused before the job check (the template needs one).
      assert.notEqual(res.code, 200, JSON.stringify(res.payload))
      assert.equal(sent.length, 0)
      continue
    }
    assert.equal(res.code, code, `${jobNumber}: ${JSON.stringify(res.payload)}`)
    if (code === 409) {
      assert.equal(res.payload.error, canonical.MATERIAL_REQUEST_JOB_NUMBER_MISMATCH_MESSAGE)
      assert.equal(sent.length, 0)
    }
  }
})

test('1.27.0 material_request: a request without jobId is still accepted for a job number the caller may not see', async () => {
  const { handler, sent } = makeHandler()
  const res = await call(handler, { headers: auth('M'), body: iosMaterialBody({ jobNumber: 'J-300' }) })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 1)
})

test("1.24.0 material_request: a jobId outside the caller's organisation, unknown or malformed is refused before anything is sent", async () => {
  for (const [jobId, code] of [['proj-x', 404], ['nope', 404], ['../x', 400], [42, 400]]) {
    const { handler, sent, rateCalls } = makeHandler()
    const res = await call(handler, { headers: auth('M'), body: iosMaterialBody({ jobId }) })
    assert.equal(res.code, code, `${jobId}: ${JSON.stringify(res.payload)}`)
    assert.equal(res.payload.sent, false)
    assert.equal(sent.length, 0)
    assert.equal(rateCalls.length, 0)
  }
})

// ---------------------------------------------------------------------------------------------------------------
// Request id idempotency (requestDedupe.js): a replayed request is answered from the first send, never sent twice.

const {
  PENDING_STALE_MS,
  createAdminRequestDedupe,
  parseRequestId,
  pendingRecord,
  reopenedFields,
  replayResponse,
  requestContentHash,
  requestDedupeDecision,
  requestDedupeKey,
  sentRecordFields,
  storedRecipientNames,
} = require('./requestDedupe')
const { RESEND_IDEMPOTENCY_HEADER } = require('./handler')

/** In-memory store with the Admin store's semantics (claim decides with the pure step, then writes pending). */
function memoryDedupe() {
  const docs = new Map()
  const calls = []
  return {
    docs,
    calls,
    async claim(key, details, nowMs) {
      calls.push(['claim', key])
      const decision = requestDedupeDecision(docs.get(key) || null, nowMs)
      if (decision.action === 'claim') docs.set(key, pendingRecord(details, nowMs, decision.renderAtMs, decision.recipientNames))
      return decision
    },
    async complete(key, fields) {
      calls.push(['complete', key])
      docs.set(key, { ...docs.get(key), ...fields })
    },
    async release(key) {
      calls.push(['release', key])
      docs.delete(key)
    },
    async reopen(key) {
      calls.push(['reopen', key])
      docs.set(key, { ...docs.get(key), ...reopenedFields() })
    },
  }
}

const REQ = '6F1D2C3B-4A5E-4F60-8172-93A4B5C6D7E8'
const keyFor = (body, callerKey = 'M') =>
  requestDedupeKey({
    callerKey,
    orgId: body.orgId,
    template: body.template,
    requestId: body.requestId,
    recipients: body.to,
    contentHash: requestContentHash({ data: body.data, attachments: body.attachments }),
  })

test('request id: an order queued without recipientNames and replayed with it is the same request', () => {
  const body = { ...iosMaterialBody(), requestId: REQ }
  assert.equal(keyFor({ ...body, data: { ...body.data, recipientNames: { 'wendy@pipes.example': 'Wes' } } }), keyFor(body))
  assert.notEqual(keyFor({ ...body, data: { ...body.data, jobNumber: 'J-201' } }), keyFor(body))
})

test('request id: absent is "", a UUID in any case is kept, anything else is a 400', () => {
  assert.equal(parseRequestId(undefined), '')
  assert.equal(parseRequestId(null), '')
  assert.equal(parseRequestId(''), '')
  assert.equal(parseRequestId(REQ), REQ)
  assert.equal(parseRequestId(REQ.toLowerCase()), REQ.toLowerCase())
  for (const bad of ['short', 'has space inside it', '../../etc', 42, {}, 'x'.repeat(129)]) {
    assert.throws(() => parseRequestId(bad), (error) => error.status === 400, String(bad))
  }
})

test('request id: the key depends on caller, organisation, template, id, recipients and content (order and case aside)', () => {
  const hash = requestContentHash({ data: { a: 1, b: { c: 2 } } })
  const base = { callerKey: 'M', orgId: ORG, template: 'material_request', requestId: REQ, recipients: ['a@x.example', 'B@x.example'], contentHash: hash }
  const key = requestDedupeKey(base)
  assert.equal(key, requestDedupeKey({ ...base, recipients: [' b@x.example', 'A@X.example'] }))
  assert.equal(hash, requestContentHash({ data: { b: { c: 2 }, a: 1 } }), 'key order in the data does not matter')
  assert.notEqual(key, requestDedupeKey({ ...base, callerKey: 'A' }))
  assert.notEqual(key, requestDedupeKey({ ...base, orgId: 'other-org' }))
  assert.notEqual(key, requestDedupeKey({ ...base, template: 'web_rendered' }))
  assert.notEqual(key, requestDedupeKey({ ...base, requestId: `${REQ}-2` }))
  assert.notEqual(key, requestDedupeKey({ ...base, recipients: ['a@x.example'] }))
  assert.notEqual(key, requestDedupeKey({ ...base, contentHash: requestContentHash({ data: { a: 2, b: { c: 2 } } }) }))
  assert.notEqual(
    requestContentHash({ data: {}, attachments: [{ filename: 'a.pdf', content: pdf(3) }] }),
    requestContentHash({ data: {}, attachments: [{ filename: 'a.pdf', content: pdf(4) }] })
  )
  assert.match(key, /^[0-9a-f]{64}$/)
})

test('request id: decision — none claims, sent replays, a fresh pending waits, a stale pending is taken over', () => {
  const t = Date.UTC(2026, 10, 12, 9, 0, 0)
  assert.deepEqual(requestDedupeDecision(null, t), { action: 'claim', renderAtMs: t })
  const record = { status: 'sent', sentCount: 1 }
  assert.deepEqual(requestDedupeDecision(record, t), { action: 'replay', record })
  assert.deepEqual(requestDedupeDecision({ status: 'pending', claimedAtMs: t - 1000 }, t), { action: 'inProgress' })
  assert.deepEqual(requestDedupeDecision({ status: 'pending', claimedAtMs: t - PENDING_STALE_MS }, t), {
    action: 'claim',
    renderAtMs: t - PENDING_STALE_MS,
    recipientNames: null,
  })
  assert.deepEqual(
    requestDedupeDecision({ status: 'pending', claimedAtMs: t - PENDING_STALE_MS, renderAtMs: t - 2 * PENDING_STALE_MS }, t),
    { action: 'claim', renderAtMs: t - 2 * PENDING_STALE_MS, recipientNames: null },
    'a second takeover keeps the first render time'
  )
  assert.deepEqual(requestDedupeDecision({ status: 'pending' }, t), { action: 'claim', renderAtMs: t, recipientNames: null })
})

test('request id: a stored record holds counts and ids only; a replay rebuilds to, cc and failed from the request', () => {
  const keyRecipients = ['pat@x.example', 'sam@x.example']
  const fields = sentRecordFields(
    { results: [{ to: 'sam@x.example', id: 're_1', cc: ['me@x.example'] }], failed: ['pat@x.example'], keyRecipients },
    123
  )
  assert.deepEqual(fields, {
    status: 'sent',
    sentAtMs: 123,
    sentCount: 1,
    failedCount: 1,
    failedPositions: [0],
    messages: [{ i: 1, id: 're_1' }],
    recipientNames: null,
  })
  assert.equal(JSON.stringify(fields).includes('@'), false, 'no email address is stored')
  const replay = replayResponse(fields, { keyRecipients, ccFor: () => ['me@x.example'], from: '"Me via Project Planner" <info@projectplanner.us>' })
  assert.deepEqual(replay, {
    sent: false,
    sentCount: 1,
    failed: ['pat@x.example'],
    results: [{ to: 'sam@x.example', id: 're_1', cc: ['me@x.example'] }],
    from: '"Me via Project Planner" <info@projectplanner.us>',
    ccSupported: true,
    deduped: true,
  })
})

test('request id: an iOS replay of a sent order is answered from the first send — no second email, no rate-limit count', async () => {
  const store = memoryDedupe()
  const { handler, sent, rateCalls } = makeHandler({ requestDedupe: store })
  const body = { ...iosMaterialBody({ jobId: 'proj-1', jobNumber: 'J-200' }), requestId: REQ }
  const first = await call(handler, { headers: auth('M'), body })
  assert.equal(first.code, 200, JSON.stringify(first.payload))
  assert.equal(first.payload.deduped, undefined)
  assert.equal(sent.length, 1)
  assert.equal(rateCalls.length, 1)
  const again = await call(handler, { headers: auth('M'), body })
  assert.equal(again.code, 200, JSON.stringify(again.payload))
  assert.equal(again.payload.deduped, true)
  // The fields iOS reads (sentCount, results[].id, results[].cc, failed) are the first send's.
  assert.equal(again.payload.sentCount, first.payload.sentCount)
  assert.deepEqual(again.payload.results, first.payload.results)
  assert.deepEqual(again.payload.failed, first.payload.failed)
  assert.equal(again.payload.from, first.payload.from)
  assert.equal(again.payload.ccSupported, true)
  assert.equal(sent.length, 1)
  assert.equal(rateCalls.length, 1)
  assert.equal(store.docs.size, 1)
  const [record] = [...store.docs.values()]
  assert.equal(record.status, 'sent')
  assert.equal(record.orgId, ORG)
  assert.equal(record.uid, 'M')
  assert.equal(record.jobId, 'proj-1')
  assert.equal(JSON.stringify(record).includes('@'), false, 'no email address, CC or From is stored')
  assert.equal(JSON.stringify(record).includes('via Project Planner'), false)
})

test('request id: a reused id with different content is a new request and is sent, not swallowed', async () => {
  const store = memoryDedupe()
  const { handler, sent } = makeHandler({ requestDedupe: store })
  const first = { ...iosMaterialBody({ jobId: 'proj-1', jobNumber: 'J-200' }), requestId: REQ }
  assert.equal((await call(handler, { headers: auth('M'), body: first })).code, 200)
  const changed = {
    ...iosMaterialBody({ jobId: 'proj-1', jobNumber: 'J-200', materials: [{ material: '15mm pipe', quantity: 9, unit: 'length' }] }),
    requestId: REQ,
  }
  const res = await call(handler, { headers: auth('M'), body: changed })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(res.payload.deduped, undefined)
  assert.equal(sent.length, 2)
})

test('request id: another sender, or the same id to other recipients, is a separate request', async () => {
  const store = memoryDedupe()
  const { handler, sent } = makeHandler({ requestDedupe: store })
  const body = { ...iosMaterialBody(), requestId: REQ }
  assert.equal((await call(handler, { headers: auth('M'), body })).code, 200)
  assert.equal((await call(handler, { headers: auth('A'), body })).code, 200)
  assert.equal(sent.length, 2)
})

test('request id: while the first call is still sending, a repeat waits (409 inProgress) and sends nothing', async () => {
  const store = memoryDedupe()
  const { handler, sent } = makeHandler({ requestDedupe: store })
  const body = { ...iosMaterialBody(), requestId: REQ }
  store.docs.set(keyFor(body), { status: 'pending', claimedAtMs: Date.parse('2026-11-03T09:14:30Z') })
  const res = await call(handler, { headers: auth('M'), body })
  assert.equal(res.code, 409, JSON.stringify(res.payload))
  assert.equal(res.payload.inProgress, true)
  assert.equal(sent.length, 0)
})

test('request id: rate limited or refused by the provider releases the claim, so a retry sends', async () => {
  for (const options of [{ rateLimited: true }, { providerFails: true }]) {
    const store = memoryDedupe()
    const { handler, sent } = makeHandler({ ...options, requestDedupe: store })
    const res = await call(handler, { headers: auth('M'), body: { ...iosMaterialBody(), requestId: REQ } })
    assert.notEqual(res.code, 200)
    assert.equal(sent.length, 0)
    assert.equal(store.docs.size, 0, JSON.stringify(options))
    assert.deepEqual(store.calls.map(([kind]) => kind), ['claim', 'release'])
  }
})

test('request id: membership and level are checked before any claim; a later check refusing releases the claim', async () => {
  // Membership / level (operative on a manager-only template; a deactivated member): no claim at all.
  for (const uid of ['O', 'X', 'S']) {
    const store = memoryDedupe()
    const { handler, sent } = makeHandler({ requestDedupe: store })
    const res = await call(handler, { headers: auth(uid), body: { ...iosMaterialBody(), requestId: REQ } })
    assert.equal(res.code, 403, `${uid}: ${JSON.stringify(res.payload)}`)
    assert.equal(sent.length, 0)
    assert.equal(store.calls.length, 0)
  }
  // Checks that can change between sends (job, job number, recipients): the claim is made, then released.
  for (const [body, code] of [
    [{ ...iosMaterialBody({ jobId: 'proj-1', jobNumber: 'J-201' }), requestId: REQ }, 409],
    [{ ...iosMaterialBody({ jobId: 'proj-x' }), requestId: REQ }, 404],
    [{ ...iosMaterialBody(), to: ['manager@example.com'], requestId: REQ }, 400],
  ]) {
    const store = memoryDedupe()
    const { handler, sent } = makeHandler({ requestDedupe: store })
    const res = await call(handler, { headers: auth('M'), body })
    assert.equal(res.code, code, JSON.stringify(res.payload))
    assert.equal(res.payload.inProgress, undefined)
    assert.equal(sent.length, 0)
    assert.deepEqual(store.calls.map(([kind]) => kind), ['claim', 'release'])
    assert.equal(store.docs.size, 0)
  }
})

test('request id: a repeat of a sent request is answered even if a check has changed since (nothing new is sent)', async () => {
  const store = memoryDedupe()
  const first = makeHandler({ requestDedupe: store })
  const body = { ...iosMaterialBody({ jobId: 'proj-1', jobNumber: 'J-200' }), requestId: REQ }
  assert.equal((await call(first.handler, { headers: auth('M'), body })).code, 200)
  // The job number was changed on the job since: a new send would be refused (409), the repeat is answered.
  const later = makeHandler({ requestDedupe: store, fixture: { jobs: { [ORG]: { 'proj-1': { kind: 'projects', data: { jobNumber: 'J-999', managerIds: ['M'] } } } } } })
  const res = await call(later.handler, { headers: auth('M'), body })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(res.payload.deduped, true)
  assert.equal(later.sent.length, 0)
  // But a caller who has since lost access is still refused first.
  const gone = makeHandler({ requestDedupe: store, fixture: { users: { M: { email: 'manager@example.com', organizationId: ORG, role: 'manager', manager: true, isActive: false } } } })
  assert.equal((await call(gone.handler, { headers: auth('M'), body })).code, 403)
})

test('request id: a malformed id is a 400 and sends nothing; no id behaves exactly as before', async () => {
  const store = memoryDedupe()
  const { handler, sent, sendOptionsLog } = makeHandler({ requestDedupe: store })
  const bad = await call(handler, { headers: auth('M'), body: { ...iosMaterialBody(), requestId: 'bad id!' } })
  assert.equal(bad.code, 400)
  assert.equal(sent.length, 0)
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await call(handler, { headers: auth('M'), body: iosMaterialBody() })).code, 200)
  }
  assert.equal(sent.length, 2)
  assert.equal(store.calls.length, 0)
  assert.deepEqual(sendOptionsLog, [undefined, undefined], 'no Resend idempotency key without a request id')
})

test("request id: an order repeated after its first call died keeps the first call's names, with or without", async () => {
  const to = ['wendy@pipes.example', 'Two@Shop.example', 'one@shop.example']
  const NAMES = { 'one@shop.example': ' Bob\nBrown ', 'two@shop.example': 'Tess', 'new@evil.example': 'Eve' }
  const tries = async (names, recipients = to) => {
    const store = memoryDedupe()
    const minutes = { value: 0 }
    const payloads = []
    let up = false
    const { handler, sent, sendOptionsLog } = makeHandler({
      requestDedupe: store,
      now: () => new Date(Date.UTC(2026, 10, 3, 9, 15) + minutes.value * 60000),
      sendBatch: async (messages, options) => {
        payloads.push(JSON.stringify([messages, options]))
        if (!up) throw new Error('no answer')
        return messages.map((_, i) => ({ id: `b-${i}` }))
      },
    })
    const codes = []
    for (const recipientNames of names) {
      up = codes.length === names.length - 1
      const body = { ...iosMaterialBody({ recipientNames }), to: recipients, requestId: REQ }
      codes.push((await call(handler, { headers: auth('M'), body })).code)
      if (!up) assert.equal(JSON.stringify([...store.docs.values()]).includes('@'), false, 'no address is stored')
      minutes.value += 6
    }
    return { codes, payloads, sent, sendOptionsLog, record: [...store.docs.values()][0], records: store.docs.size }
  }
  const hi = (payload) => JSON.parse(payload)[0].map((message) => /Hi ([^,]*),/.exec(message.html)[1])
  for (const [names, greeted] of [
    [[undefined, NAMES, { 'one@shop.example': 'Other' }], ['Wendy', 'Wendy', 'Wendy']],
    [[NAMES, undefined, { 'one@shop.example': 'Other' }], ['Wendy', 'Tess', 'Bob']],
    [[{}, NAMES, undefined], ['Wendy', 'there', 'there']],
  ]) {
    const run = await tries(names)
    assert.deepEqual(run.codes, [502, 502, 200])
    assert.deepEqual(hi(run.payloads[0]), greeted)
    assert.equal(new Set(run.payloads).size, 1, 'the same text under the same key every time')
    assert.equal(run.records, 1)
    assert.equal(run.record.status, 'sent')
    assert.equal(run.record.recipientNames, null, 'the names go once the order is sent')
  }
  // One supplier: sent on its own, greeted by its own name, as before.
  const one = await tries([{ 'one@shop.example': 'Bob' }], ['one@shop.example'])
  assert.deepEqual(one.codes, [200])
  assert.match(one.sent[0].html, /Hi Bob,/)
  // A name cut in the middle of an emoji is still text that can be stored.
  const [cut] = storedRecipientNames({ 'a@x.example': 'x'.repeat(119) + '\u{1F600}' }, ['a@x.example'])
  assert.equal(cut.name.isWellFormed(), true)
  // A claim of an older version of this function has no names: the repeat is rendered without.
  const t = Date.UTC(2026, 10, 3, 9, 0)
  assert.equal(requestDedupeDecision({ status: 'pending', claimedAtMs: t - PENDING_STALE_MS, renderAtMs: t }, t).recipientNames, null)
})

test('request id: a refused takeover keeps the first claim, so the next try sends the same text; a refused first try frees its claim', async () => {
  const body = (names) => ({ ...iosMaterialBody({ jobId: 'proj-1', jobNumber: 'J-200', recipientNames: names }), to: ['wendy@pipes.example', 'one@shop.example'], requestId: REQ })
  const at = (minute) => () => new Date(Date.UTC(2026, 10, 3, 9, 15 + minute))
  const refusals = [
    [{ rateLimited: true }, 429],
    [{ fixture: { jobs: { [ORG]: { 'proj-1': { kind: 'projects', data: { jobNumber: 'J-999' } } } } } }, 409],
    [{ fixture: { jobs: { [ORG]: { 'proj-1': null } } } }, 404],
    [{ fixture: { users: { M: { email: 'manager@example.com', organizationId: ORG, role: 'manager', manager: true, isActive: false } } } }, 403],
  ]
  for (const [refusal, code] of refusals) {
    const store = memoryDedupe()
    const payloads = []
    const sendBatch = (up) => async (messages, options) => {
      payloads.push(JSON.stringify([messages, options]))
      if (!up) throw new Error('no answer')
      return messages.map((_, i) => ({ id: `b-${i}` }))
    }
    const attempt = async (minute, names, options) => {
      const { handler } = makeHandler({ requestDedupe: store, now: at(minute), ...options })
      const res = await call(handler, { headers: auth('M'), body: body(names) })
      return [res.code, res.payload.inProgress]
    }
    assert.deepEqual(await attempt(0, { 'one@shop.example': 'Bob' }, { sendBatch: sendBatch(false) }), [502, undefined])
    assert.deepEqual(await attempt(6, undefined, { sendBatch: sendBatch(true), ...refusal }), [code, undefined])
    assert.equal(payloads.length, 1, 'the refused try sends nothing')
    // A minute later: not "still being sent", and still the first text under the first key.
    assert.deepEqual(await attempt(7, { 'one@shop.example': 'Other' }, { sendBatch: sendBatch(true) }), [200, undefined])
    assert.equal(payloads.length, 2)
    assert.equal(payloads[1], payloads[0], `${code}: the same text under the same key`)
    assert.equal([...store.docs.values()][0].status, 'sent')
  }
  // Refused at the first try, before anything was sent: the claim goes, and the next try is a first one.
  for (const [refusal, code] of refusals) {
    const store = memoryDedupe()
    const first = makeHandler({ requestDedupe: store, now: at(0), ...refusal })
    assert.equal((await call(first.handler, { headers: auth('M'), body: body(undefined) })).code, code)
    assert.equal(store.docs.size, 0)
    const next = makeHandler({ requestDedupe: store, now: at(1) })
    assert.equal((await call(next.handler, { headers: auth('M'), body: body({ 'one@shop.example': 'Bob' }) })).code, 200)
    assert.match(next.sent[1].html, /Hi Bob,/)
  }
})

test('request id: each message gets a Resend idempotency key "<dedupe key>-<index>"', async () => {
  const store = memoryDedupe()
  const { handler, sendOptionsLog } = makeHandler({ requestDedupe: store })
  const body = { ...iosMaterialBody(), to: ['wendy@pipes.example', 'one@shop.example'], requestId: REQ }
  assert.equal((await call(handler, { headers: auth('M'), body })).code, 200)
  const key = keyFor(body)
  assert.deepEqual(sendOptionsLog.map((row) => row && row.idempotencyKey), [`${key}-0`, `${key}-1`])
})

test('request id: web server mode — one id per Send, one key per recipient, a retried call is not sent twice', async () => {
  const store = memoryDedupe()
  const { handler, sent } = makeHandler({ requestDedupe: store })
  const headers = { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('M') }
  const body = (to) => ({ template: 'web_rendered', orgId: ORG, to: [to], requestId: REQ, data: { subject: 'Hi', html: '<p>Hi</p>' } })
  assert.equal((await call(handler, { headers, body: body('one@shop.example') })).code, 200)
  assert.equal((await call(handler, { headers, body: body('two@shop.example') })).code, 200)
  const retried = await call(handler, { headers, body: body('one@shop.example') })
  assert.equal(retried.payload.deduped, true)
  assert.deepEqual(retried.payload.results.map((row) => row.to), ['one@shop.example'])
  assert.equal(sent.length, 2)
})

test('resendSender: Idempotency-Key only when given; a 409 naming the key is "already accepted"', async () => {
  const calls = []
  const send = resendSender('re_test', async (url, init) => {
    calls.push(init)
    return { ok: true, text: async () => JSON.stringify({ id: 'abc' }) }
  })
  await send({ to: ['a@example.com'] })
  await send({ to: ['a@example.com'] }, { idempotencyKey: 'k-0' })
  assert.equal(RESEND_IDEMPOTENCY_HEADER, 'Idempotency-Key')
  assert.equal(calls[0].headers['Idempotency-Key'], undefined)
  assert.equal(calls[1].headers['Idempotency-Key'], 'k-0')
  const replayed = resendSender('re_test', async () => ({ ok: false, status: 409, text: async () => '{"name":"invalid_idempotent_request"}' }))
  await assert.rejects(replayed({}, { idempotencyKey: 'k-0' }), (error) => error.alreadyAccepted === true)
  const otherConflict = resendSender('re_test', async () => ({ ok: false, status: 409, text: async () => 'conflict' }))
  await assert.rejects(otherConflict({}, { idempotencyKey: 'k-0' }), (error) => !error.alreadyAccepted)
  await assert.rejects(replayed({}), (error) => !error.alreadyAccepted, 'without a key a 409 is a plain failure')
})

test('request id: a message Resend already accepted under its key counts as sent', async () => {
  const store = memoryDedupe()
  const { org, users, reader } = fixture()
  void org
  const handler = createSendEmailHandler({
    verifyIdToken: async (token) => ({ uid: token.slice(6), email: users[token.slice(6)].email }),
    verifyAppCheck: async () => {},
    reader,
    consumeRateLimit: async () => ({ allowed: true }),
    sendMessage: async () => {
      const error = new Error('Resend 409: invalid_idempotent_request')
      error.alreadyAccepted = true
      throw error
    },
    serverKey: () => 'server-secret',
    logger: { info() {}, warn() {}, error() {} },
    requestDedupe: store,
  })
  const res = await call(handler, { headers: auth('M'), body: { ...iosMaterialBody(), requestId: REQ } })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(res.payload.sentCount, 1)
  assert.deepEqual(res.payload.failed, [])
})

test('request id: Admin store claims in a transaction, completes with merge and releases with delete', async () => {
  const stored = new Map()
  const ops = []
  const doc = (key) => ({
    key,
    async set(value, options) {
      ops.push(['set', key, options])
      stored.set(key, options && options.merge ? { ...(stored.get(key) || {}), ...value } : value)
    },
    async delete() {
      ops.push(['delete', key])
      stored.delete(key)
    },
  })
  const db = {
    collection: (name) => {
      assert.equal(name, 'emailRequestSends')
      return { doc }
    },
    runTransaction: async (fn) =>
      fn({
        get: async (ref) => ({ exists: stored.has(ref.key), data: () => stored.get(ref.key) }),
        set: (ref, value) => {
          ops.push(['tx.set', ref.key])
          stored.set(ref.key, value)
        },
      }),
  }
  const dedupe = createAdminRequestDedupe(db)
  const t = Date.UTC(2026, 10, 12, 9, 0, 0)
  assert.deepEqual(await dedupe.claim('k1', { orgId: ORG, uid: 'M', template: 'material_request', recipientCount: 1 }, t), { action: 'claim', renderAtMs: t })
  assert.equal(stored.get('k1').status, 'pending')
  assert.ok(stored.get('k1').expireAt instanceof Date)
  assert.deepEqual(await dedupe.claim('k1', {}, t + 1000), { action: 'inProgress' })
  await dedupe.complete('k1', sentRecordFields({ results: [{ to: 'a@x.example', id: 're_1' }], failed: [], keyRecipients: ['a@x.example'] }, t + 2000))
  assert.equal((await dedupe.claim('k1', {}, t + 3000)).action, 'replay')
  assert.ok(stored.get('k1').expireAt instanceof Date, 'complete keeps expireAt')
  await dedupe.release('k1')
  assert.equal(stored.has('k1'), false)
  assert.deepEqual(ops.map(([kind]) => kind), ['tx.set', 'set', 'delete'])
  // A takeover keeps the first claim's names, not its own.
  for (const [first, second] of [[[{ i: 0, name: 'Bob' }], null], [null, [{ i: 0, name: 'Bob' }]]]) {
    stored.clear()
    assert.equal((await dedupe.claim('k2', { recipientNames: first }, t)).recipientNames, undefined)
    assert.deepEqual((await dedupe.claim('k2', { recipientNames: second }, t + PENDING_STALE_MS)).recipientNames, first)
    assert.deepEqual(stored.get('k2').recipientNames, first)
    assert.equal(stored.get('k2').renderAtMs, t)
    // Refused: free at once, with the first claim's time and names.
    await dedupe.reopen('k2')
    assert.deepEqual(await dedupe.claim('k2', { recipientNames: second }, t + PENDING_STALE_MS + 1), { action: 'claim', renderAtMs: t, recipientNames: first })
  }
})

// ---------------------------------------------------------------------------------------------------------------
// Speed: parallel reads, one Resend batch per request, web_rendered_batch

/** A reader whose reads wait for `release()`: shows which reads are in flight at the same time. */
function gatedReader(base, names = Object.keys(base)) {
  const started = []
  let open
  const gate = new Promise((resolve) => (open = resolve))
  const wrap = (name) => async (...args) => {
    started.push(name)
    if (names.includes(name)) await gate
    return base[name](...args)
  }
  const reader = {}
  for (const name of Object.keys(base)) reader[name] = wrap(name)
  return { reader, started, release: () => open() }
}

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
}

test('speed: organisation, user and membership are read together; a missing organisation is still a 404', async () => {
  let gated = null
  const { handler, sent } = makeHandler({
    reader: (base) => {
      gated = gatedReader(base)
      return gated.reader
    },
  })
  const pending = call(handler, { headers: auth('M'), body: iosMaterialBody() })
  await settle()
  assert.deepEqual([...gated.started].sort(), ['getMembership', 'getOrganization', 'getUser'])
  gated.release()
  const res = await pending
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 1)

  const missing = makeHandler()
  const res404 = await call(missing.handler, { headers: auth('M'), body: { ...iosMaterialBody(), orgId: 'no-such-org' } })
  assert.equal(res404.code, 404)
  assert.equal(missing.sent.length, 0)
})

test('speed: the job, the managers rows and the wholesaler list are read together; a refused job still sends nothing', async () => {
  let gated = null
  const second = ['getJob', 'managersByEmail', 'listWholesalers']
  const { handler, sent } = makeHandler({
    reader: (base) => {
      gated = gatedReader(base, second)
      return gated.reader
    },
  })
  const pending = call(handler, { headers: auth('M'), body: iosMaterialBody({ jobId: 'proj-1' }) })
  await settle()
  // All three are in flight before any of them has answered.
  assert.deepEqual(gated.started.filter((name) => second.includes(name)).sort(), [...second].sort())
  gated.release()
  const res = await pending
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 1)

  const refused = makeHandler()
  const bad = await call(refused.handler, { headers: auth('M'), body: iosMaterialBody({ jobId: 'proj-1', jobNumber: 'WRONG' }) })
  assert.equal(bad.code, 409)
  assert.equal(refused.sent.length, 0)
  assert.equal(refused.rateCalls.length, 0)
})

test('speed: a material request to several wholesalers is one Resend batch call with the same per-recipient results', async () => {
  const batches = []
  const store = memoryDedupe()
  const { handler, sent, rateCalls } = makeHandler({
    requestDedupe: store,
    sendBatch: async (messages, options) => {
      batches.push({ messages, options })
      return messages.map((_, index) => ({ id: `batch-${index}` }))
    },
  })
  const body = { ...iosMaterialBody(), to: ['wendy@pipes.example', 'one@shop.example', 'two@shop.example'], requestId: REQ }
  const res = await call(handler, { headers: auth('M'), body })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(sent.length, 0, 'no one-by-one sends')
  assert.equal(batches.length, 1)
  assert.deepEqual(batches[0].messages.map((m) => m.to[0]), ['wendy@pipes.example', 'one@shop.example', 'two@shop.example'])
  assert.ok(batches[0].messages.every((m) => m.cc && m.cc[0] === 'manager@example.com'))
  assert.equal(batches[0].options.idempotencyKey, `${keyFor(body)}-batch-0`)
  assert.equal(res.payload.sentCount, 3)
  assert.deepEqual(res.payload.failed, [])
  assert.deepEqual(res.payload.results.map((r) => [r.to, r.id]), [
    ['wendy@pipes.example', 'batch-0'],
    ['one@shop.example', 'batch-1'],
    ['two@shop.example', 'batch-2'],
  ])
  assert.deepEqual(rateCalls.map((r) => r.count), [3], 'one rate-limit count for the whole request')
  const replay = await call(handler, { headers: auth('M'), body })
  assert.equal(replay.payload.deduped, true)
  assert.equal(batches.length, 1)
})

test('speed: one recipient or attachments still send one message at a time', async () => {
  const batches = []
  const { handler, sent } = makeHandler({ sendBatch: async (messages) => (batches.push(messages), messages.map(() => ({ id: 'b' }))) })
  assert.equal((await call(handler, { headers: auth('M'), body: iosMaterialBody() })).code, 200)
  assert.equal(batches.length, 0)
  assert.equal(sent.length, 1)
})

test('speed: a batch Resend refuses as invalid is sent one by one; any other batch failure is unconfirmed (claim kept)', async () => {
  const invalid = makeHandler({
    sendBatch: async () => {
      const error = new Error('Resend 422: invalid')
      error.batchInvalid = true
      throw error
    },
  })
  const body = { ...iosMaterialBody(), to: ['wendy@pipes.example', 'one@shop.example'] }
  const res = await call(invalid.handler, { headers: auth('M'), body })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(invalid.sent.length, 2)
  assert.equal(res.payload.sentCount, 2)

  const store = memoryDedupe()
  const down = makeHandler({
    requestDedupe: store,
    sendBatch: async () => {
      throw new Error('Resend 503: busy')
    },
  })
  const failedRes = await call(down.handler, { headers: auth('M'), body: { ...body, requestId: REQ } })
  assert.equal(failedRes.code, 502)
  assert.equal(failedRes.payload.unconfirmed, true)
  assert.deepEqual(failedRes.payload.failed, ['wendy@pipes.example', 'one@shop.example'])
  assert.equal(down.sent.length, 0, 'not retried one by one: Resend may have taken the batch')
  assert.equal(store.docs.size, 1, 'claim kept pending: the batch may have gone')
  const again = await call(down.handler, { headers: auth('M'), body: { ...body, requestId: REQ } })
  assert.equal(again.code, 409, 'a repeat within 5 minutes is "still sending", never a second send')
  assert.equal(again.payload.inProgress, true)
})

test('speed: a 409 on the batch key is not counted as sent; it is unconfirmed and the claim is kept', async () => {
  const store = memoryDedupe()
  const { handler, sent } = makeHandler({
    requestDedupe: store,
    sendBatch: async () => {
      throw new Error('Resend 409: invalid_idempotent_request')
    },
  })
  const res = await call(handler, { headers: auth('M'), body: { ...iosMaterialBody(), to: ['wendy@pipes.example', 'one@shop.example'], requestId: REQ } })
  assert.equal(res.code, 502)
  assert.equal(res.payload.unconfirmed, true)
  assert.equal(sent.length, 0)
  assert.equal(store.docs.size, 1)
})

test('speed: a repeated address in the request is one message (two wholesalers sharing a contact)', async () => {
  const batches = []
  const { handler } = makeHandler({ sendBatch: async (messages) => (batches.push(messages), messages.map((_, i) => ({ id: `b-${i}` }))) })
  const res = await call(handler, {
    headers: { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('M') },
    body: {
      template: 'web_rendered_batch',
      orgId: ORG,
      to: ['one@shop.example', 'One@Shop.example', 'two@shop.example'],
      data: {
        messages: [
          { to: 'one@shop.example', subject: 'S', html: '<p>first</p>' },
          { to: 'ONE@shop.example', subject: 'S', html: '<p>second</p>' },
          { to: 'two@shop.example', subject: 'S', html: '<p>two</p>' },
        ],
      },
    },
  })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.deepEqual(batches[0].map((m) => [m.to[0], m.html]), [
    ['one@shop.example', '<p>first</p>'],
    ['two@shop.example', '<p>two</p>'],
  ])
})

test('speed: a missing organisation is still a 404 when the user read fails', async () => {
  const { handler } = makeHandler({
    reader: (base) => ({ ...base, getUser: async () => { throw new Error('read failed') } }),
  })
  const res = await call(handler, { headers: auth('M'), body: { ...iosMaterialBody(), orgId: 'no-such-org' } })
  assert.equal(res.code, 404)
})

test('resendBatchSender: posts the array to /emails/batch with the key; 422 is batchInvalid, a 409 is a plain failure', async () => {
  const calls = []
  const send = resendBatchSender('re_test', async (url, init) => {
    calls.push({ url, init })
    return { ok: true, text: async () => JSON.stringify({ data: [{ id: 'a' }, { id: 'b' }] }) }
  })
  const ids = await send([{ to: ['x@example.com'] }, { to: ['y@example.com'] }], { idempotencyKey: 'k-batch-0' })
  assert.deepEqual(ids, [{ id: 'a' }, { id: 'b' }])
  assert.equal(calls[0].url, 'https://api.resend.com/emails/batch')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer re_test')
  assert.equal(calls[0].init.headers['Idempotency-Key'], 'k-batch-0')
  assert.equal(JSON.parse(calls[0].init.body).length, 2)
  const invalid = resendBatchSender('re_test', async () => ({ ok: false, status: 422, text: async () => 'bad' }))
  await assert.rejects(invalid([{}], {}), (error) => error.batchInvalid === true && !error.alreadyAccepted)
  const taken = resendBatchSender('re_test', async () => ({ ok: false, status: 409, text: async () => 'invalid_idempotent_request' }))
  await assert.rejects(taken([{}], { idempotencyKey: 'k' }), (error) => !error.alreadyAccepted && !error.batchInvalid)
  const busy = resendBatchSender('re_test', async () => ({ ok: false, status: 500, text: async () => 'oops' }))
  await assert.rejects(busy([{}], {}), (error) => !error.batchInvalid && !error.alreadyAccepted)
  assert.ok(RESEND_BATCH_MAX >= SERVER_TEMPLATES.web_rendered_batch.maxRecipients)
  assert.ok(RESEND_BATCH_MAX >= TEMPLATES.material_request.maxRecipients)
})

test('web_rendered_batch: server key only; one call, each recipient gets its own rendered message, one rate count', async () => {
  const batches = []
  const { handler, sent, rateCalls } = makeHandler({ sendBatch: async (messages) => (batches.push(messages), messages.map((_, i) => ({ id: `w-${i}` }))) })
  const body = {
    template: 'web_rendered_batch',
    orgId: ORG,
    to: ['One@Shop.example', 'two@shop.example'],
    data: {
      fromCaller: true,
      ccCaller: true,
      replyTo: 'manager@example.com',
      messages: [
        { to: 'one@shop.example', subject: 'Order J-1', html: '<p>Dear One</p>' },
        { to: 'TWO@shop.example', subject: 'Order J-1', html: '<p>Dear Two</p>' },
      ],
    },
  }
  const appTry = await call(handler, { headers: auth('M'), body })
  assert.equal(appTry.code, 400, 'not available to an app')
  const res = await call(handler, { headers: { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('M') }, body })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.equal(batches.length, 1)
  assert.deepEqual(batches[0].map((m) => [m.to[0], m.html]), [
    ['one@shop.example', '<p>Dear One</p>'],
    ['two@shop.example', '<p>Dear Two</p>'],
  ])
  assert.ok(batches[0].every((m) => m.from === '"Max Manager via Project Planner" <info@projectplanner.us>'))
  assert.ok(batches[0].every((m) => m.cc[0] === 'manager@example.com'))
  assert.deepEqual(rateCalls.map((r) => r.count), [2], 'one rate-limit count for both messages')
  assert.deepEqual(res.payload.results.map((r) => r.id), ['w-0', 'w-1'])
  assert.equal(sent.length, 0)

  const missing = await call(handler, {
    headers: { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('M') },
    body: { ...body, data: { ...body.data, messages: [body.data.messages[0]] } },
  })
  assert.equal(missing.code, 400, 'every recipient needs its message')
  const dup = await call(handler, {
    headers: { 'X-Project-Planner-Server-Key': 'server-secret', ...auth('M') },
    body: { ...body, data: { ...body.data, messages: [body.data.messages[0], body.data.messages[0]] } },
  })
  assert.equal(dup.code, 400, 'two.example still has no message of its own')
})

test('speed: a takeover after an unconfirmed batch re-sends the identical batch under the same key (rendered at the first claim time)', async () => {
  const store = memoryDedupe()
  let clock = Date.parse('2026-11-03T09:15:00Z')
  const batches = []
  let failFirst = true
  const { handler } = makeHandler({
    requestDedupe: store,
    now: () => new Date(clock),
    sendBatch: async (messages, options) => {
      batches.push({ body: JSON.stringify(messages), key: options && options.idempotencyKey })
      if (failFirst) {
        failFirst = false
        throw new Error('Resend 503: busy')
      }
      return messages.map((_, i) => ({ id: `b-${i}` }))
    },
  })
  const body = { ...iosMaterialBody(), to: ['wendy@pipes.example', 'one@shop.example'], requestId: REQ }
  assert.equal((await call(handler, { headers: auth('M'), body })).code, 502)
  clock += 6 * 60 * 1000
  const retried = await call(handler, { headers: auth('M'), body })
  assert.equal(retried.code, 200, JSON.stringify(retried.payload))
  assert.equal(batches.length, 2)
  assert.equal(batches[1].key, batches[0].key, 'same Resend key')
  assert.equal(batches[1].body, batches[0].body, 'byte-for-byte the same payload, so Resend replays instead of 409')
})

test('rulebook 1.58.0 material email: a blank or legacy "Custom" brand reads "Manufacturer: N/A"; the plain text has no Brand line', () => {
  const { buildMaterialRequestEmail, buildPlainTextEmail } = require('./materialRequestEmail')
  const base = {
    supplierName: 'Alex Smith', userName: 'Farnie', userEmail: 'farnie@example.com', userPhone: '', userCompany: 'Acme',
    jobNumber: 'P-104', siteName: 'City Hall', deliveryAddress: '1 High Street',
    sentAt: new Date('2026-09-20T10:00:00'),
  }
  for (const brand of ['', 'Custom', ' CUSTOM ', undefined]) {
    const context = { ...base, materials: [{ material: 'Clips', quantity: 2, unit: 'Box', brand, productCode: 'C1', notes: '' }] }
    const { html } = buildMaterialRequestEmail({ context, isQuote: true, sendAsPlainText: false, contactName: 'Alex Smith' })
    assert.match(html, /Manufacturer: <span[^>]*>N\/A</)
    assert.doesNotMatch(html, /Custom/i)
    const body = buildPlainTextEmail(context, true)
    assert.doesNotMatch(body, /Brand:/)
    assert.doesNotMatch(body, /Custom/i)
    assert.match(body, /Code: C1/)
  }
  // A real brand still prints.
  const real = { ...base, materials: [{ material: 'Clips', quantity: 2, unit: 'Box', brand: 'Wago', productCode: '', notes: '' }] }
  assert.match(buildPlainTextEmail(real, true), /Brand: Wago/)
})

test('1.59.0 material_request: the first email to a wholesaler address carries the safe-sender box and records it; later ones do not', async () => {
  const contacts = (known, written) => (base) => ({
    ...base,
    knownMaterialContacts: async (_org, emails) => new Set(emails.map((e) => e.toLowerCase()).filter((e) => known.includes(e))),
    recordMaterialContacts: async (_org, keys) => { written.push(...keys) },
  })
  const written = []
  const first = makeHandler({ reader: contacts([], written) })
  const res = await call(first.handler, { headers: auth('M'), body: iosMaterialBody({ requestType: 'quote' }) })
  assert.equal(res.code, 200, JSON.stringify(res.payload))
  assert.ok(first.sent[0].html.includes(canonical.MATERIAL_REQUEST_SAFE_SENDER_NOTICE))
  assert.deepEqual(written, ['wendy@pipes.example'])
  const again = []
  const later = makeHandler({ reader: contacts(['wendy@pipes.example'], again) })
  await call(later.handler, { headers: auth('M'), body: iosMaterialBody({ requestType: 'quote' }) })
  assert.ok(!later.sent[0].html.includes(canonical.MATERIAL_REQUEST_SAFE_SENDER_NOTICE))
  assert.deepEqual(again, [])
  // The contacts could not be read: no box, nothing recorded, the email still goes.
  const none = []
  const failed = makeHandler({ reader: (base) => ({ ...base, knownMaterialContacts: async () => { throw new Error('down') }, recordMaterialContacts: async (_o, k) => { none.push(...k) } }) })
  const res3 = await call(failed.handler, { headers: auth('M'), body: iosMaterialBody({ requestType: 'quote' }) })
  assert.equal(res3.code, 200)
  assert.ok(!failed.sent[0].html.includes(canonical.MATERIAL_REQUEST_SAFE_SENDER_NOTICE))
  assert.deepEqual(none, [])
})
