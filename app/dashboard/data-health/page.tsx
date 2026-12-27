/**
 * Data Health. Admins get the full read-only bookings scan in every build.
 * The 25-document sample of each collection stays development-only. Never writes.
 * Spec: docs/ios-parity/IOS_PARITY_REBUILD.md Phase 2 item 10
 */

'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { collection, getDocs, limit, query } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { useAuthStore } from '@/lib/stores/authStore'
import { hasAdminAccess } from '@/lib/permissions'
import { BookingHealthScan } from '@/components/dataHealth/BookingHealthScan'
import { DataParityCheck } from '@/components/dataHealth/DataParityCheck'
import { dataCheckPanelVisible } from '@/lib/canonical'
import { dataCheckPanelEnabledFor, onPlatformConfigChange } from '@/lib/access/securitySwitches'
import { GhostsToCheck } from '@/components/dataHealth/GhostsToCheck'
import { CatalogueRowsWithoutPerson } from '@/components/dataHealth/CatalogueRowsWithoutPerson'
import { DuplicateOperativeRows } from '@/components/dataHealth/DuplicateOperativeRows'
import { QualificationsMissingOwnExpiry } from '@/components/dataHealth/QualificationsMissingOwnExpiry'
import { LeaveNotLinkedToPerson } from '@/components/dataHealth/LeaveNotLinkedToPerson'
import { BookingsNotLinkedToPerson } from '@/components/dataHealth/BookingsNotLinkedToPerson'
import { UsersMissingLevel } from '@/components/dataHealth/UsersMissingLevel'
import { UsersOnOneEmail } from '@/components/dataHealth/UsersOnOneEmail'
import { UsersMissingEmploymentType } from '@/components/dataHealth/UsersMissingEmploymentType'
import { PeopleOfAnotherCompany } from '@/components/dataHealth/PeopleOfAnotherCompany'
import { UsersMissingLineManager } from '@/components/dataHealth/UsersMissingLineManager'
import { TimesheetsHalfSigned } from '@/components/dataHealth/TimesheetsHalfSigned'
import { ReportChecks } from '@/components/dataHealth/ReportChecks'
import {
  parseAppUserDocument,
  parseBooking,
  parseClient,
  parseHoliday,
  parseManager,
  parseManagerSiteBooking,
  parseNotification,
  parseOperative,
  parseProject,
  parseTask,
} from '@/lib/ios-parity/converters'

type Row = {
  collection: string
  sampled: number
  ok: number
  skipped: number
  examples: string[]
}

const isDev = process.env.NODE_ENV !== 'production'

async function sample(
  collectionName: string,
  orgId: string,
  parse: (id: string, data: Record<string, unknown>) => { ok: boolean; errors?: string[] }
): Promise<Row> {
  const db = getFirebaseDb()
  const snap = await getDocs(query(collection(db, 'organizations', orgId, collectionName), limit(25)))
  const examples: string[] = []
  let ok = 0
  let skipped = 0
  for (const docSnap of snap.docs) {
    const result = parse(docSnap.id, docSnap.data() as Record<string, unknown>)
    if (result.ok) ok += 1
    else {
      skipped += 1
      if (examples.length < 5) examples.push(`${docSnap.id}: ${(result.errors || []).join('; ')}`)
    }
  }
  return { collection: collectionName, sampled: snap.size, ok, skipped, examples }
}

export default function DataHealthPage() {
  const { user, organization } = useAuthStore()
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)
  // The sample last finished for this organisation and user; "running" is derived from it rather than set in the effect.
  const [finishedFor, setFinishedFor] = useState<{ orgId: string; user: typeof user } | null>(null)
  const running =
    isDev && !!organization?.id && !!user && (finishedFor?.orgId !== organization.id || finishedFor.user !== user)

  useEffect(() => {
    if (!isDev) return
    const orgId = organization?.id
    if (!orgId || !user) return
    let cancelled = false
    ;(async () => {
      try {
        const db = getFirebaseDb()
        const userSnap = await getDocs(query(collection(db, 'users'), limit(10)))
        const userRow: Row = { collection: 'users', sampled: 0, ok: 0, skipped: 0, examples: [] }
        for (const docSnap of userSnap.docs) {
          const data = docSnap.data() as Record<string, unknown>
          if (data.organizationId !== orgId) continue
          userRow.sampled += 1
          const parsed = parseAppUserDocument(docSnap.id, data)
          if (parsed.ok) userRow.ok += 1
          else {
            userRow.skipped += 1
            if (userRow.examples.length < 5) userRow.examples.push(`${docSnap.id}: ${parsed.errors.join('; ')}`)
          }
        }
        const rest = await Promise.all([
          sample('projects', orgId, (id, data) => parseProject(id, data, orgId)),
          sample('smallWorks', orgId, (id, data) => parseProject(id, data, orgId)),
          sample('bookings', orgId, (id, data) => parseBooking(id, data, orgId)),
          sample('managerSiteBookings', orgId, (id, data) => parseManagerSiteBooking(id, data, orgId)),
          sample('tasks', orgId, (id, data) => parseTask(id, data, orgId)),
          sample('clients', orgId, (id, data) => parseClient(id, data, orgId)),
          sample('operatives', orgId, (id, data) => parseOperative(id, data, orgId)),
          sample('managers', orgId, (id, data) => parseManager(id, data, orgId)),
          sample('holidayBookings', orgId, (id, data) => parseHoliday(id, data, orgId)),
          sample('notifications', orgId, (id, data) => parseNotification(id, data, orgId)),
        ])
        if (!cancelled) setRows([userRow, ...rest])
      } catch (err) {
        if (!cancelled) setError(plainErrorMessage(err, 'Health check failed'))
      } finally {
        if (!cancelled) setFinishedFor({ orgId, user })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [organization?.id, user])

  const isAdmin = hasAdminAccess(user)
  const dataCheckPanelOn = useSyncExternalStore(
    onPlatformConfigChange,
    () => dataCheckPanelEnabledFor(organization?.id),
    () => false
  )
  const scan =
    isAdmin && organization?.id ? (
      <div className="space-y-4">
        {/* Rulebook 1.38.0 §27: the data check panel, hidden unless platformConfig/app.dataCheckPanel (owner 11 Nov). */}
        {dataCheckPanelVisible({ viewerIsAdmin: isAdmin, dataCheckPanelEnabled: dataCheckPanelOn }) ? (
          <DataParityCheck organizationId={organization.id} />
        ) : null}
        {/* Rulebook 1.23.1 §11: people with no user level (`usersMissingLevel`). */}
        {/* Rulebook 1.44.0 §11, §21: bookings whose person id matches nobody (`unresolvedBookingPeople`), first. */}
        <BookingsNotLinkedToPerson organizationId={organization.id} />
        <UsersMissingLevel organizationId={organization.id} />
        <UsersMissingEmploymentType organizationId={organization.id} />
        {/* Rulebook 1.28.0 §8, §11: people who need a line manager (`usersMissingLineManager`). */}
        <UsersMissingLineManager organizationId={organization.id} />
        {/* Rulebook §11: whoever this company keeps its own details of (`detailsKeptHere`). */}
        <PeopleOfAnotherCompany organizationId={organization.id} />
        {/* Rulebook 1.34.0 §11: ghost operatives to check (`ghostsToCheck`). */}
        <GhostsToCheck organizationId={organization.id} />
        <CatalogueRowsWithoutPerson organizationId={organization.id} />
        {/* Rulebook 1.186.0 §11: one email, more than one user (`usersOnOneEmail`). */}
        <UsersOnOneEmail organizationId={organization.id} />
        <DuplicateOperativeRows organizationId={organization.id} />
        {/* Rulebook 1.75.0 §5 (owner 23 Nov, C12): a library end date but no expiry of their own (`qualificationsMissingOwnExpiry`). */}
        <QualificationsMissingOwnExpiry organizationId={organization.id} />
        {/* Rulebook 1.51.0 §7 (Q4b): annual leave whose person matches nobody (`leaveRecordsWithoutPerson`). */}
        <LeaveNotLinkedToPerson organizationId={organization.id} />
        {/* Rulebook 1.54.0 §8: sheets the line manager signed whose person signature is missing (`timesheetsHalfSigned`). */}
        <TimesheetsHalfSigned organizationId={organization.id} />
        <ReportChecks organizationId={organization.id} />
        <BookingHealthScan organizationId={organization.id} />
      </div>
    ) : null

  if (!isDev) {
    return scan ?? <p className="text-sm text-(--ink3)">Data health is for admins.</p>
  }

  return (
    <div className="space-y-4">
      {scan}
      <p className="banner" data-hue="warn">
        Development only. Reads up to 25 documents per collection. Never writes.
      </p>
      {error ? <p className="banner" data-hue="red">{error}</p> : null}
      {running ? <p className="text-sm text-(--ink3)">Sampling collections…</p> : null}
      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-(--soft) text-[12px] uppercase tracking-wide text-(--ink2)">
            <tr>
              <th className="px-4 py-2">Collection</th>
              <th className="px-4 py-2">Sampled</th>
              <th className="px-4 py-2">OK</th>
              <th className="px-4 py-2">Skipped</th>
              <th className="px-4 py-2">Examples</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.collection} className="border-t border-(--line) align-top">
                <td className="px-4 py-2 font-medium">{row.collection}</td>
                <td className="px-4 py-2">{row.sampled}</td>
                <td className="px-4 py-2">{row.ok}</td>
                <td className="px-4 py-2">{row.skipped}</td>
                <td className="px-4 py-2 text-xs text-(--ink3)">
                  {row.examples.length === 0 ? '—' : row.examples.map((ex) => <div key={ex}>{ex}</div>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
