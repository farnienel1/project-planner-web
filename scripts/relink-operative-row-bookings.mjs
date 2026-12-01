#!/usr/bin/env node
/**
 * Rulebook 1.98.0 (owner decision 1 Dec, item 8): one-off owner script — move labour bookings filed under an
 * `operatives` row id onto the users account that row belongs to.
 *
 * Some labour bookings store an `operatives` row id as their `operativeId` although the person has a users account
 * (the row's `linkedUserId` / `userId` / `uid`, or the organisation's email claim on the row's email). Everything still
 * finds them (`bookingIdsForAccount`), but filing them under the account keeps every screen and report simple. The
 * decision for each booking is the rulebook's own `operativeRowBookingRelink`, read from the packed script, so it is
 * exactly the rule the apps run: ghosts' own ids, rows of deleted people, rows whose link and email claim disagree and
 * rows with no account are left alone (listed with `?`).
 *
 * Signed and exported timesheets: the booking's fingerprint has no person, and the person's ids hold both the old row id
 * and the account id, so a moved booking never reopens a signed sheet and never makes a revision due (rulebook test
 * "1.98.0 (item 8): moving a signed booking …"). The 1.54.0 booking-notice functions run on each write and send nothing.
 *
 *   node scripts/relink-operative-row-bookings.mjs --project <firebaseProjectId> --org <orgId>      # dry run (default)
 *   node scripts/relink-operative-row-bookings.mjs --project <firebaseProjectId> --all              # dry run, every org
 *   node scripts/relink-operative-row-bookings.mjs --project <firebaseProjectId> --org <orgId> --apply   # write
 *
 * - Credentials: Application Default Credentials (`gcloud auth application-default login`) or
 *   GOOGLE_APPLICATION_CREDENTIALS. FIRESTORE_EMULATOR_HOST runs it against the emulator.
 * - `firebase-admin` is resolved from this repo, else from `functions/node_modules` (`cd functions && npm ci`).
 * - Writes only `operativeId`, as a partial update (`update`, never `set`). No write metadata (`updatedFrom` accepts only
 *   `web` / `ios` / `android`, and a script is none of them), as every owner backfill script.
 * - Idempotent: a second run reports 0 to move.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

function arg(flag) {
  const index = process.argv.indexOf(flag)
  return index >= 0 ? process.argv[index + 1] || null : null
}

const projectId = arg('--project')
const onlyOrg = arg('--org')
const all = process.argv.includes('--all')
const apply = process.argv.includes('--apply')

if (!projectId || (!onlyOrg && !all) || (onlyOrg && all)) {
  console.error('Usage: node scripts/relink-operative-row-bookings.mjs --project <firebaseProjectId> (--org <id> | --all) [--apply]')
  process.exit(2)
}

function loadAdmin() {
  for (const base of [path.join(root, 'package.json'), path.join(root, 'functions', 'package.json')]) {
    try {
      const require = createRequire(base)
      return { app: require('firebase-admin/app'), firestore: require('firebase-admin/firestore') }
    } catch {
      /* try the next location */
    }
  }
  console.error('firebase-admin is not installed. Run `cd functions && npm ci` (or `npm i --no-save firebase-admin`).')
  process.exit(2)
}

function loadRulebook() {
  const source = readFileSync(path.join(root, 'lib/canonical/dist/canonical-business.js'), 'utf8')
  const context = vm.createContext({})
  vm.runInContext(source, context)
  const rulebook = context.ProjectPlannerCanonical
  if (!rulebook || typeof rulebook.operativeRowBookingRelink !== 'function') {
    console.error('The packed rulebook has no operativeRowBookingRelink (1.98.0). Run `npm run build:canonical` first.')
    process.exit(2)
  }
  return rulebook
}

const rulebook = loadRulebook()
const { app, firestore } = loadAdmin()
app.initializeApp({ projectId })
const db = firestore.getFirestore()

const IN_LIMIT = 30

async function relinkOrg(orgId) {
  const orgRef = db.collection('organizations').doc(orgId)
  const orgSnap = await orgRef.get()
  if (!orgSnap.exists) {
    console.log(`org ${orgId}: not found`)
    return { bookings: 0, moved: 0, skipped: 0 }
  }
  const operatives = (await orgRef.collection('operatives').get()).docs.map((doc) => ({ id: doc.id, data: doc.data() || {} }))
  const usersById = new Map()
  for (const doc of (await db.collection('users').where('organizationId', '==', orgId).get()).docs) usersById.set(doc.id, doc.data() || {})
  // Accounts a row links to that the organisation query missed (an organisation stored as a path or reference).
  for (const row of operatives) {
    const linked = String(row.data.linkedUserId || row.data.userId || row.data.uid || '').trim()
    if (linked && !linked.includes('/') && !usersById.has(linked)) {
      const doc = await db.collection('users').doc(linked).get()
      if (doc.exists) usersById.set(doc.id, doc.data() || {})
    }
  }
  const emailClaims = new Map()
  for (const doc of (await orgRef.collection('userEmails').get()).docs) {
    const userId = String((doc.data() || {}).userId || '').trim()
    if (userId) emailClaims.set(doc.id.trim().toLowerCase(), userId)
  }
  // Accounts named by an email claim that the organisation query missed.
  for (const userId of new Set(emailClaims.values())) {
    if (!usersById.has(userId) && !userId.includes('/')) {
      const doc = await db.collection('users').doc(userId).get()
      if (doc.exists) usersById.set(doc.id, doc.data() || {})
    }
  }
  const users = [...usersById].map(([id, data]) => ({ id, data }))
  const totals = { bookings: 0, moved: 0, skipped: 0 }
  const rowIds = operatives.map((row) => row.id)
  let batch = db.batch()
  let pending = 0
  for (let index = 0; index < rowIds.length; index += IN_LIMIT) {
    const chunk = rowIds.slice(index, index + IN_LIMIT)
    const snap = await orgRef.collection('bookings').where('operativeId', 'in', chunk).get()
    for (const booking of snap.docs) {
      totals.bookings += 1
      const data = booking.data() || {}
      const decision = rulebook.operativeRowBookingRelink({ organizationId: orgId, booking: data, operatives, users, emailClaims })
      if (!decision.move) {
        if (decision.reason !== 'already-account') {
          totals.skipped += 1
          console.log(`  ? bookings/${booking.id}: operativeId ${JSON.stringify(data.operativeId)} left alone (${decision.reason})`)
        }
        continue
      }
      totals.moved += 1
      console.log(`  ${apply ? 'move' : 'would move'} bookings/${booking.id}: operativeId ${JSON.stringify(decision.fromId)} → ${JSON.stringify(decision.toUserId)}`)
      if (apply) {
        batch.update(booking.ref, { operativeId: decision.toUserId })
        pending += 1
        if (pending === 400) {
          await batch.commit()
          batch = db.batch()
          pending = 0
        }
      }
    }
  }
  if (apply && pending > 0) await batch.commit()
  console.log(`org ${orgId}: ${totals.bookings} bookings under a row id, ${totals.moved} ${apply ? 'moved' : 'to move'}, ${totals.skipped} left alone`)
  return totals
}

const orgIds = onlyOrg ? [onlyOrg] : (await db.collection('organizations').get()).docs.map((doc) => doc.id)
console.log(`${apply ? 'APPLY' : 'DRY RUN'} — project ${projectId}, ${orgIds.length} organisation(s)`)
const sum = { bookings: 0, moved: 0, skipped: 0 }
for (const orgId of orgIds) {
  const totals = await relinkOrg(orgId)
  for (const key of Object.keys(sum)) sum[key] += totals[key]
}
console.log(
  `Summary: ${sum.bookings} bookings under a row id, ${sum.moved} ${apply ? 'moved' : 'to move'}, ${sum.skipped} left alone.${apply ? '' : ' Nothing was written (dry run; pass --apply).'}`
)
