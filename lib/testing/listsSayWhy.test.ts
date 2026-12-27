/** A list whose read failed says so with the reason; "none" is only said of a list that was read. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { listening, loadWithFakeFirestore } from './firestoreFake.ts'

const PAGES = [
  ['components/projects/ProjectsListScreen.tsx', 'No projects found', 'Could not load projects'],
  ['components/small-works/SmallWorksListScreen.tsx', 'No small works found', 'Could not load small works'],
  ['components/clients/ClientsScreen.tsx', 'No clients added yet', 'Could not load clients'],
  ['components/subcontractors/SubcontractorsScreen.tsx', 'No sub contractors yet', 'Could not load sub contractors'],
  ['components/wholesalers/WholesalersScreen.tsx', 'No wholesalers yet', 'Could not load wholesalers'],
  ['components/materials/MaterialCatalogueScreen.tsx', 'No catalogue items yet', 'Could not load the catalogue'],
  ['app/dashboard/notifications/page.tsx', 'No Notifications', 'Could not load notifications'],
]

test('each list page has words for a read that failed, before the words for an empty list', () => {
  for (const [file, none, failed] of PAGES) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
    assert.ok(source.indexOf(failed) > 0, `${file}: ${failed}`)
    assert.ok(source.indexOf(failed) < source.indexOf(none), `${file}: the failure is asked first`)
  }
})

test('Projects and Small works say it only for their own read: the store has one error for both', () => {
  for (const [file, own] of [['components/projects/ProjectsListScreen.tsx', 'projects'], ['components/small-works/SmallWorksListScreen.tsx', 'smallWorks']]) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
    assert.ok(source.includes(`const loadError = ${own}LoadedOrgId !== organization?.id ? error : null`), file)
  }
})

const { useNotificationStore } = loadWithFakeFirestore<typeof import('../stores/notificationStore.ts')>('../stores/notificationStore.ts')

test('the bell loads until the inbox was read, also when the list of people answers first', () => {
  const inbox = useNotificationStore.getState()
  inbox.loadNotifications('org-1', 'uid-1', ['uid-1'])
  assert.equal(useNotificationStore.getState().loading, true)
  inbox.loadNotifications('org-1', 'uid-1', ['uid-1', 'old-uid'])
  assert.equal(useNotificationStore.getState().loading, true, 'nothing was read yet')
  listening.at(-1)!.next({ docs: [], metadata: { fromCache: false } })
  assert.equal(useNotificationStore.getState().loading, false)
  inbox.loadNotifications('org-1', 'uid-1', ['uid-1'])
  assert.equal(useNotificationStore.getState().loading, false, 'and stays read')
})

test('an export says how it ended once: its own "Sending…" goes when the shared notice takes over', () => {
  const source = readFileSync(new URL('../../components/timesheets/TimesheetsScreen.tsx', import.meta.url), 'utf8')
  assert.match(source, /const shared = deliveries\.start\([^\n]*\n[^\n]*\n\s*if \(shared\) setExportMessage\(null\)/)
})

test('bookings that were never read are said, also when the plan of queries counts the refused part as answered', () => {
  for (const file of ['app/dashboard/my-schedule/page.tsx', 'components/projects/features/ProjectActiveUsersSection.tsx']) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
    assert.match(source, /coverage: bookingsCoverage, error: bookingsError/, file)
    assert.match(source, /!bookingsCoverage && bookingsError|bookingsCoverage \? null : bookingsError/, file)
    assert.match(source, /!managerCoverage && managerBookingsError|managerCoverage \? null : managerBookingsError/, file)
  }
})
