/**
 * Rulebook 1.43.0 §16: an operative lists their own timesheets.
 *
 * A timesheet lives at `organizations/{orgId}/settings/timesheet_{uid}_{seconds}`. Both apps load a person's sheets
 * with a settings query on `userId == <uid>` (and `userId in [...]`). Before 1.43.0 the settings read rule first
 * required staff for `variations_*` / `variationItem_*` documents; a query cannot prove it never returns one, so every
 * operative's own-timesheet query was refused. The read now allows a document whose `userId` is the caller first, so
 * the subject's query is provable; nobody else's sheets and no variation documents open up.
 *
 *   npm run test:rules
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { assertFails } from './rulesAssert.ts'
import { claimsContext } from './authClaimsContext.ts'
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')

const ORG = 'org-tss'
const ADMIN = 'tss-admin'
const LM = 'tss-lm'
const OP = 'tss-op'
const OTHER = 'tss-other'

let env: RulesTestEnvironment

async function db(uid: string) {
  return (await claimsContext(env, uid, { email: `${uid}@test.com` })).firestore()
}

function sheet(uid: string, weekStartKey: string) {
  return { userId: uid, weekStartKey, weekStart: Timestamp.fromMillis(Date.parse(`${weekStartKey}T00:00:00Z`)) }
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-timesheet-settings',
    firestore: { rules, host: '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_PORT || 8080) },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore()
    await setDoc(doc(fs, 'organizations', ORG), {
      name: 'Timesheets Ltd',
      creatorUserId: ADMIN,
      members: { [ADMIN]: 'admin', [LM]: 'manager', [OP]: 'operative', [OTHER]: 'operative' },
    })
    await setDoc(doc(fs, 'users', ADMIN), { email: `${ADMIN}@test.com`, organizationId: ORG, role: 'admin', adminAccess: true, isSuperAdmin: true, passwordSet: true })
    await setDoc(doc(fs, 'users', LM), { email: `${LM}@test.com`, organizationId: ORG, role: 'manager', manager: true, permissions: { manager: true, operativeMode: false }, passwordSet: true })
    for (const uid of [OP, OTHER]) {
      await setDoc(doc(fs, 'users', uid), {
        email: `${uid}@test.com`,
        organizationId: ORG,
        role: 'operative',
        operativeMode: true,
        permissions: { operativeMode: true },
        assignedManagerUserIds: [LM],
        assignedManagerUserId: LM,
        employmentType: 'self_employed',
        passwordSet: true,
      })
    }
    await setDoc(doc(fs, 'organizations', ORG, 'settings', `timesheet_${OP}_1761955200`), sheet(OP, '2026-11-01'))
    await setDoc(doc(fs, 'organizations', ORG, 'settings', `timesheet_${OP}_1763251200`), sheet(OP, '2026-11-16'))
    await setDoc(doc(fs, 'organizations', ORG, 'settings', `timesheet_${OTHER}_1761955200`), sheet(OTHER, '2026-11-01'))
    await setDoc(doc(fs, 'organizations', ORG, 'settings', 'variations_J1'), { trades: ['Plumbing'] })
    // Review r318: a variation document that carries a top-level userId (seeded with the rules off; the rules no
    // longer let anyone write one) is still never readable by that person through the own-document clause.
    await setDoc(doc(fs, 'organizations', ORG, 'settings', 'variations_J2'), { trades: ['Roofing'], userId: OP })
    // A legacy sheet of another person stored without userId.
    await setDoc(doc(fs, 'organizations', ORG, 'settings', `timesheet_${OTHER}_1759276800`), { weekStartKey: '2026-10-01', weekStart: Timestamp.fromMillis(Date.parse('2026-10-01T00:00:00Z')) })
    // The operative's own legacy sheet stored without userId.
    await setDoc(doc(fs, 'organizations', ORG, 'settings', `timesheet_${OP}_1759276800`), { weekStartKey: '2026-10-01', weekStart: Timestamp.fromMillis(Date.parse('2026-10-01T00:00:00Z')) })
    await setDoc(doc(fs, 'organizations', ORG, 'settings', 'variationItem_V1'), { title: 'V1' })
  })
})

test.after(async () => {
  await env?.cleanup()
})

async function setPrivatePay(on: boolean) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'platformConfig', 'app'), { privatePay: on }, { merge: true })
  })
}

test('an operative lists their own timesheets (userId == and userId in)', async () => {
  const fs = await db(OP)
  const settings = collection(fs, 'organizations', ORG, 'settings')
  const byEq = (await assertSucceeds(getDocs(query(settings, where('userId', '==', OP))))) as Awaited<ReturnType<typeof getDocs>>
  const sheets = byEq.docs.filter((entry) => entry.id.startsWith('timesheet_'))
  if (sheets.length !== 2) throw new Error(`expected 2 own sheets, got ${sheets.length}`)
  // Known limit (review r318, documented in docs/firestore-rules-notes.md): a query cannot test the document id, so a
  // LEGACY non-timesheet settings document that already carries a top-level userId naming the caller is returned to
  // them by this query (the seeded variations_J2). No app writes one, the rules now refuse writing one, a direct read
  // of it is refused, and both apps keep only ids starting with timesheet_.
  if (byEq.size !== 3) throw new Error(`expected the 2 sheets plus the seeded legacy document, got ${byEq.size}`)
  await assertSucceeds(getDocs(query(settings, where('userId', 'in', [OP]))))
  await assertSucceeds(getDoc(doc(fs, 'organizations', ORG, 'settings', `timesheet_${OP}_1761955200`)))
})

test("an operative cannot read or list another person's timesheet", async () => {
  const fs = await db(OP)
  const settings = collection(fs, 'organizations', ORG, 'settings')
  await assertFails(getDocs(query(settings, where('userId', '==', OTHER))))
  await assertFails(getDocs(query(settings, where('userId', 'in', [OP, OTHER]))))
  await assertFails(getDocs(query(settings, where('weekStartKey', '==', '2026-11-01'))))
})

test('an operative cannot read variation settings documents', async () => {
  const fs = await db(OP)
  await assertFails(getDoc(doc(fs, 'organizations', ORG, 'settings', 'variations_J1')))
  await assertFails(getDoc(doc(fs, 'organizations', ORG, 'settings', 'variationItem_V1')))
  await assertFails(getDocs(collection(fs, 'organizations', ORG, 'settings')))
})

test("a line manager and an admin still list a report's timesheets", async () => {
  for (const uid of [LM, ADMIN]) {
    const fs = await db(uid)
    const settings = collection(fs, 'organizations', ORG, 'settings')
    await assertSucceeds(getDocs(query(settings, where('userId', '==', OP))))
    await assertSucceeds(getDocs(query(settings, where('userId', 'in', [OP, OTHER]))))
  }
})

test('privatePay on: an operative still lists only their own timesheets', async () => {
  await setPrivatePay(true)
  try {
    const fs = await db(OP)
    const settings = collection(fs, 'organizations', ORG, 'settings')
    await assertSucceeds(getDocs(query(settings, where('userId', '==', OP))))
    await assertSucceeds(getDocs(query(settings, where('userId', 'in', [OP]))))
    await assertFails(getDocs(query(settings, where('userId', '==', OTHER))))
    await assertFails(getDoc(doc(fs, 'organizations', ORG, 'settings', `timesheet_${OTHER}_1761955200`)))
  } finally {
    await setPrivatePay(false)
  }
})

test('review r318: the own-document read never opens a non-timesheet settings document', async () => {
  const fs = await db(OP)
  await assertFails(getDoc(doc(fs, 'organizations', ORG, 'settings', 'variations_J2')))
})

test('review r318: nobody writes a top-level userId onto a non-timesheet settings document', async () => {
  // Any member writes a health and safety document (a deadline list is admins and managers only since fault 17).
  const op = await db(OP)
  await assertFails(setDoc(doc(op, 'organizations', ORG, 'settings', 'healthSafety_J9'), { items: [], userId: OP }))
  await assertSucceeds(setDoc(doc(op, 'organizations', ORG, 'settings', 'healthSafety_J9'), { items: [] }))
  await assertFails(updateDoc(doc(op, 'organizations', ORG, 'settings', 'healthSafety_J9'), { userId: OP }))
  const admin = await db(ADMIN)
  await assertFails(updateDoc(doc(admin, 'organizations', ORG, 'settings', 'variations_J1'), { userId: OP }))
  await assertSucceeds(updateDoc(doc(admin, 'organizations', ORG, 'settings', 'variations_J1'), { trades: ['Plumbing', 'Gas'] }))
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), 'organizations', ORG, 'settings', 'healthSafety_J9'))
  })
})

for (const on of [false, true]) {
  test(`review r318 (privatePay ${on ? 'on' : 'off'}): an operative cannot claim another person's legacy sheet by adding userId`, async () => {
    await setPrivatePay(on)
    try {
      const fs = await db(OP)
      await assertFails(updateDoc(doc(fs, 'organizations', ORG, 'settings', `timesheet_${OTHER}_1759276800`), { userId: OP }))
      // Their own legacy sheet (its id names them) may gain its userId.
      await assertSucceeds(updateDoc(doc(fs, 'organizations', ORG, 'settings', `timesheet_${OP}_1759276800`), { userId: OP }))
    } finally {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'organizations', ORG, 'settings', `timesheet_${OP}_1759276800`), {
          weekStartKey: '2026-10-01',
          weekStart: Timestamp.fromMillis(Date.parse('2026-10-01T00:00:00Z')),
        })
      })
      await setPrivatePay(false)
    }
  })
}

// Rulebook 1.45.0 (owner decision 14 Nov): timesheet entries may carry evidence[]; there is no rule on entries (§8, older
// iOS builds), so the owner's save with evidence is accepted, the line manager's review save still works, and another
// operative still cannot write the sheet.
test('1.45.0 the owner saves price work and expense entries with evidence; the line manager still reviews; nobody else writes', async () => {
  const id = `timesheet_${OP}_1763251200`
  const evidence = [{ path: `organizations/${ORG}/payeClaims/${OP}/${OP}_1763300000000.jpg`, name: 'receipt.jpg', kind: 'photo', contentType: 'image/jpeg' }]
  const op = await db(OP)
  await assertSucceeds(
    updateDoc(doc(op, 'organizations', ORG, 'settings', id), {
      expenseEntries: [{ id: 'E1', title: 'Parking', details: '', jobNumber: 'J-1', date: Timestamp.fromMillis(Date.parse('2026-11-17T09:00:00Z')), amount: 12, receiptName: '', evidence, managerDecision: 'approved', managerRevisedAmount: null }],
      priceWorkEntries: [{ id: 'P1', title: 'Tiling', details: '', jobNumber: 'J-2', agreedManagerName: 'Lena', startDate: Timestamp.fromMillis(Date.parse('2026-11-17T00:00:00Z')), endDate: null, amount: 100, evidence, managerDecision: 'approved', managerRevisedAmount: null }],
    })
  )
  // Edit: the same entry with another file and amount; delete: the arrays without it.
  await assertSucceeds(updateDoc(doc(op, 'organizations', ORG, 'settings', id), { priceWorkEntries: [] }))
  const lm = await db(LM)
  await assertSucceeds(updateDoc(doc(lm, 'organizations', ORG, 'settings', id), { 'extraEntryReviews.E1': { decision: 'approved', reviewedAmount: 12, reviewedByUserId: LM, reviewedAtMs: 1 } }))
  const other = await db(OTHER)
  await assertFails(updateDoc(doc(other, 'organizations', ORG, 'settings', id), { expenseEntries: [] }))
})

test("1.54.1 nobody creates a sheet whose id names someone else (timesheet_OTHER_x filed under themself is refused)", async () => {
  const fs = await db(OP)
  const settings = (id: string) => doc(fs, 'organizations', ORG, 'settings', id)
  // The scan's attack: an operative pre-creates a colleague's sheet id, filed under their own userId.
  await assertFails(setDoc(settings(`timesheet_${OTHER}_1764460800`), sheet(OP, '2026-11-30')))
  await assertFails(setDoc(settings(`timesheet_${OTHER}_1764460801`), { weekStartKey: '2026-11-30', expenseEntries: [] }))
  // A normal create of one's own sheet still works, with or without userId.
  await assertSucceeds(setDoc(settings(`timesheet_${OP}_1764460800`), sheet(OP, '2026-11-30')))
  await assertSucceeds(setDoc(settings(`timesheet_${OP}_1764460801`), { weekStartKey: '2026-11-30' }))
  // A reviewer (the line manager, an admin) creates a report's sheet only under that report's id.
  const lm = await db(LM)
  await assertFails(setDoc(doc(lm, 'organizations', ORG, 'settings', `timesheet_${OTHER}_1764460802`), sheet(OP, '2026-11-30')))
  await assertSucceeds(setDoc(doc(lm, 'organizations', ORG, 'settings', `timesheet_${OP}_1764460802`), sheet(OP, '2026-11-30')))
  const admin = await db(ADMIN)
  await assertFails(setDoc(doc(admin, 'organizations', ORG, 'settings', `timesheet_${OTHER}_1764460803`), sheet(OP, '2026-11-30')))
})

test('1.54.1 a reviewer never changes a sheet\'s userId (refiling it under someone else)', async () => {
  const lm = await db(LM)
  const ref = doc(lm, 'organizations', ORG, 'settings', `timesheet_${OP}_1763251200`)
  await assertFails(updateDoc(ref, { userId: LM }))
  await assertFails(updateDoc(ref, { userId: OTHER }))
  const admin = await db(ADMIN)
  await assertFails(updateDoc(doc(admin, 'organizations', ORG, 'settings', `timesheet_${OP}_1763251200`), { userId: ADMIN }))
  // An ordinary review write with the same userId still passes.
  await assertSucceeds(updateDoc(ref, { userId: OP, managerNote: 'checked' }))
})

test('1.54.1 lock all: once exported, nobody changes the snapshot, review maps, signatures or userId', async () => {
  const id = `timesheet_${OP}_1760400000`
  const exportedAt = Timestamp.fromMillis(Date.parse('2026-10-20T09:00:00Z'))
  const signedAt = Timestamp.fromMillis(Date.parse('2026-10-19T09:00:00Z'))
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'organizations', ORG, 'settings', id), {
      ...sheet(OP, '2026-10-13'),
      operativeSignedAt: signedAt,
      operativeSignedByName: 'Op',
      managerSignedAt: signedAt,
      managerSignedByName: 'Lm',
      managerSignedByUserId: LM,
      approvedAt: signedAt,
      exportedAt,
      weeklyReportOverride: { lines: [{ id: 'l1', amount: 100 }] },
      payrollLineReviews: { l1: { decision: 'approved' } },
      extraEntryReviews: {},
    })
  })
  for (const uid of [LM, ADMIN]) {
    const ref = doc(await db(uid), 'organizations', ORG, 'settings', id)
    await assertFails(updateDoc(ref, { weeklyReportOverride: { lines: [{ id: 'l1', amount: 900 }] } }))
    await assertFails(updateDoc(ref, { 'payrollLineReviews.l1': { decision: 'declined' } }))
    await assertFails(updateDoc(ref, { 'extraEntryReviews.e1': { decision: 'approved', reviewedAmount: 5 } }))
    await assertFails(updateDoc(ref, { managerSignedByName: 'Someone else' }))
    await assertFails(updateDoc(ref, { managerSignedAt: Timestamp.fromMillis(Date.parse('2026-10-21T09:00:00Z')) }))
    await assertFails(updateDoc(ref, { userId: OTHER }))
    // Review of #334: the whole sheet is frozen, not only the listed fields.
    await assertFails(updateDoc(ref, { expenseEntries: [{ id: 'E9', title: 'Late', amount: 500 }] }))
    await assertFails(updateDoc(ref, { priceWorkEntries: [{ id: 'P9', title: 'Late', amount: 500, jobNumber: 'J1' }] }))
    await assertFails(updateDoc(ref, { weekStartKey: '2026-10-20' }))
    await assertFails(updateDoc(ref, { operativeSignedBookingsAt: Timestamp.now() }))
    await assertFails(updateDoc(ref, { invoiceGeneratedAt: Timestamp.now() }))
    await assertFails(updateDoc(ref, { managerNote: `seen by ${uid}` }))
    // Only write metadata may change; the same exportedAt resent (within a second) is not a change.
    await assertSucceeds(updateDoc(ref, { exportedAt, updatedAt: Timestamp.now(), updatedBy: uid, updatedFrom: 'web' }))
  }
  const own = doc(await db(OP), 'organizations', ORG, 'settings', id)
  await assertFails(updateDoc(own, { operativeSignedAt: Timestamp.fromMillis(Date.parse('2026-10-22T09:00:00Z')) }))
  await assertFails(updateDoc(own, { operativeSignatureImageBase64: 'abc' }))
})

test('1.54.1 review: a userId that is a regex (".*") never matches another person\'s sheet id', async () => {
  const admin = await db(ADMIN)
  // An admin may create a sheet only under the id that names the userId written; ".*" names no one.
  await assertFails(setDoc(doc(admin, 'organizations', ORG, 'settings', `timesheet_${OTHER}_1764460900`), sheet('.*', '2026-11-30')))
  await assertFails(setDoc(doc(admin, 'organizations', ORG, 'settings', `timesheet_${OP}_1764460900`), sheet('tss-.*', '2026-11-30')))
  // A userId with an underscore still files under its own id.
  await assertSucceeds(setDoc(doc(admin, 'organizations', ORG, 'settings', 'timesheet_a_b_1764460900'), sheet('a_b', '2026-11-30')))
})

test('1.54.1 review: an exportedAt within a minute of invoiceGeneratedAt (an old web build\'s copy) is not an export', async () => {
  const id = `timesheet_${OP}_1760500000`
  const at = Timestamp.fromMillis(Date.parse('2026-10-25T09:00:00Z'))
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'organizations', ORG, 'settings', id), {
      ...sheet(OP, '2026-10-20'),
      managerSignedAt: at,
      invoiceGeneratedAt: at,
      exportedAt: Timestamp.fromMillis(at.toMillis() + 20_000),
      payrollLineReviews: {},
    })
  })
  // Not frozen: the line manager still reviews it (as the apps, which read it as not exported).
  const lm = doc(await db(LM), 'organizations', ORG, 'settings', id)
  await assertSucceeds(updateDoc(lm, { 'payrollLineReviews.l1': { decision: 'approved' } }))
  // A real export (more than a minute apart) is frozen.
  const id2 = `timesheet_${OP}_1760600000`
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'organizations', ORG, 'settings', id2), {
      ...sheet(OP, '2026-10-21'),
      managerSignedAt: at,
      invoiceGeneratedAt: at,
      exportedAt: Timestamp.fromMillis(at.toMillis() + 120_000),
    })
  })
  await assertFails(updateDoc(doc(await db(LM), 'organizations', ORG, 'settings', id2), { 'payrollLineReviews.l1': { decision: 'approved' } }))
})
