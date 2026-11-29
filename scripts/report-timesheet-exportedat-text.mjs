#!/usr/bin/env node
/**
 * READ-ONLY report (prints counts and document ids, never writes): timesheet documents
 * (`organizations/{orgId}/settings/timesheet_*`) whose `exportedAt` is stored as text. The apps read those as exported,
 * the security rules do not. The decision is `scripts/report-timesheet-exportedat-text/plan.mjs`.
 * Owner steps: docs/scripts/report-timesheet-exportedat-text.md.
 *
 *   node scripts/report-timesheet-exportedat-text.mjs --project <firebaseProjectId> (--org <orgId> | --all-orgs)
 *
 * Credentials: Application Default Credentials (`gcloud auth application-default login`) or
 * GOOGLE_APPLICATION_CREDENTIALS; FIRESTORE_EMULATOR_HOST runs it against the emulator.
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { exportedAtTextCounts } from './report-timesheet-exportedat-text/plan.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const USAGE = `Usage:
  node scripts/report-timesheet-exportedat-text.mjs --project <firebaseProjectId> (--org <orgId> | --all-orgs)
This report only reads. It never writes.`

function arg(flag) {
  const index = process.argv.indexOf(flag)
  if (index < 0) return null
  const value = process.argv[index + 1]
  if (value === undefined || value.startsWith('--') || value.trim() === '') {
    console.error(`${flag} needs a value.\n${USAGE}`)
    process.exit(2)
  }
  return value
}

const projectId = arg('--project')
const onlyOrg = arg('--org')
const allOrgs = process.argv.includes('--all-orgs') || process.argv.includes('--all')
if (!projectId || (!onlyOrg && !allOrgs) || (onlyOrg && allOrgs)) {
  console.error(USAGE)
  process.exit(2)
}

function loadAdmin() {
  for (const base of [path.join(repoRoot, 'package.json'), path.join(repoRoot, 'functions', 'package.json')]) {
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

const { app, firestore } = loadAdmin()
app.initializeApp({ projectId })
const db = firestore.getFirestore()

// Reads only: query `get()` and document `get()`. No set, update, delete, batch or transaction anywhere.
async function loadSheets(orgId) {
  const snaps = (await db.collection('organizations').doc(orgId).collection('settings').get()).docs
  return snaps.filter((snap) => snap.id.startsWith('timesheet_')).map((snap) => ({ id: snap.id, data: snap.data() || {} }))
}

async function main() {
  const orgs = []
  if (onlyOrg) {
    const snap = await db.collection('organizations').doc(onlyOrg).get()
    if (!snap.exists) {
      console.error(`organizations/${onlyOrg} was not found in project ${projectId}.`)
      process.exit(1)
    }
    orgs.push(snap.id)
  } else {
    for (const snap of (await db.collection('organizations').get()).docs) orgs.push(snap.id)
  }
  console.log(`READ-ONLY report (nothing is written) — project ${projectId}, ${orgs.length} organisation(s)`)
  console.log('organisationId,timesheetsChecked,exportedAtStoredAsText,ofWhichBlank')
  const total = { sheetsChecked: 0, exportedAtText: 0, blankText: 0 }
  const listed = []
  for (const orgId of orgs) {
    try {
      const counts = exportedAtTextCounts({ sheets: await loadSheets(orgId) })
      for (const name of Object.keys(total)) total[name] += counts[name]
      console.log([orgId, counts.sheetsChecked, counts.exportedAtText, counts.blankText].join(','))
      for (const row of counts.ids) listed.push(`${orgId}/settings/${row.id}  exportedAt="${row.value}"`)
    } catch (error) {
      console.error(`ERROR organisation ${orgId}: ${error?.message || error}`)
    }
  }
  console.log(['TOTAL', total.sheetsChecked, total.exportedAtText, total.blankText].join(','))
  if (listed.length > 0) {
    console.log('Timesheet documents with exportedAt stored as text:')
    for (const row of listed) console.log(`  ${row}`)
  }
  console.log('Nothing was written.')
}

main().catch((error) => {
  console.error(`ERROR: ${error?.message || error}`)
  process.exit(1)
})
