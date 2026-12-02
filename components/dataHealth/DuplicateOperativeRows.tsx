'use client'

/**
 * Rulebook 1.101.0 (owner decision 2 Dec): Settings → Data health "People with more than one Operatives row" —
 * `duplicateOperativeRows`, folded by the rulebook person fold. Admin only. Read only: never writes.
 */

import { useEffect, useMemo } from 'react'
import Link from 'next/link'
import { duplicateOperativeRows } from '@/lib/canonical'
import { bookingPersonContextFrom } from '@/lib/bookings/bookingPersonWrite'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore, useRosterDocuments } from '@/lib/stores/siteAuditStore'

export function DuplicateOperativeRows({ organizationId }: { organizationId: string }) {
  const { operatives, loadOperatives, operativesLoadedOrgId } = useOperativeStore()
  const { loadUsers, rosterServerOrgId } = useOrgUserStore()
  const roster = useRosterDocuments(organizationId)

  useEffect(() => {
    void loadOperatives(organizationId)
    void loadUsers(organizationId)
  }, [organizationId, loadOperatives, loadUsers])

  const loaded = operativesLoadedOrgId === organizationId && rosterServerOrgId === organizationId
  const groups = useMemo(
    () => duplicateOperativeRows(bookingPersonContextFrom({ organizationId, operatives, users: roster })),
    [organizationId, operatives, roster]
  )

  if (!loaded) return null

  return (
    <section className="card p-4" aria-label="People with more than one Operatives row">
      <h2 className="text-[15px] font-bold">People with more than one Operatives row</h2>
      {groups.length === 0 ? (
        <p className="mt-1 text-sm text-(--ink3)">Everyone has at most one active Operatives row.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {groups.map((group) => (
            <li key={group.personKey} className="text-sm">
              {group.userId ? (
                <Link className="font-semibold underline" href={`/dashboard/users/${group.userId}/edit?from=users`}>
                  {group.name}
                </Link>
              ) : (
                <span className="font-semibold">{group.name}</span>
              )}
              <span className="text-(--ink3)"> — {group.rowIds.length} active rows: {group.rowIds.join(', ')}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
