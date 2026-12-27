'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useState } from 'react'
import { warningCard, type WarningsSortDirection } from '@/lib/canonical'
import { dayKey } from '@/lib/ios-parity/londonTime'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { orderWarningListItems } from '@/lib/warnings/warningListOrder'
import type { OrgWarningsResult } from '@/lib/warnings/generateOrgWarnings'

export type ApprovedClashLists = Pick<OrgWarningsResult, 'clashWarnings' | 'managerClashWarnings'>
export type ClashToUnapprove = {
  bookingAId: string
  bookingBId: string
  resolutionKey?: string
  pairs?: Array<{ bookingAId: string; bookingBId: string }>
}

/**
 * The clashes approved on any device, each with the weekly report's "Remove approval" (iOS "Approved clashes"). Stays
 * mounted while `hidden` or empty: a refused removal puts its row back through the live list, and the message must
 * still be there.
 */
export function ApprovedClashes({
  clashes,
  sortDirection,
  hidden,
  onUnapprove,
}: {
  clashes: ApprovedClashLists | null
  sortDirection: WarningsSortDirection
  hidden?: boolean
  onUnapprove: (clash: ClashToUnapprove) => Promise<void>
}) {
  const timeZone = useOrganizationTimeZone()
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const remove = async (clash: ClashToUnapprove & { id: string }) => {
    setBusyKey(clash.id)
    setError(null)
    try {
      await onUnapprove(clash)
    } catch (caught) {
      setError(plainErrorMessage(caught, 'Could not remove this approval.'))
    } finally {
      setBusyKey(null)
    }
  }

  const items = clashes ? orderWarningListItems({ ...clashes, direction: sortDirection, timeZone }) : []
  if (hidden || (items.length === 0 && !error)) return null
  return (
    <section className="card overflow-hidden">
      <div className="card-h">
        <h2 className="h2">✅ Approved clashes</h2>
      </div>
      <div className="card-b rows">
        <p className="muted small">Noted on the weekly report. Remove the approval to list a clash as a warning again.</p>
        {error ? (
          <p className="small" role="alert" style={{ color: 'var(--red, #b91c1c)' }}>
            {error}
          </p>
        ) : null}
        {items.map((item) => {
          if (item.kind !== 'clash' && item.kind !== 'managerClash') return null
          const { warning } = item
          const personName = item.kind === 'clash' ? item.warning.operativeName : item.warning.personName
          // The same title and day as the clash's own card.
          const card = warningCard({
            kind: item.kind === 'clash' ? 'operativeClash' : 'managerClash',
            personLevel: item.kind === 'managerClash' ? item.warning.personLevel : null,
            personName,
            dayKey: dayKey(warning.date, timeZone),
            entries: warning.entries,
          })
          return (
            <div key={warning.id} className="ritem" style={{ cursor: 'default', boxShadow: 'none', background: 'var(--soft)' }}>
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="t">{personName}</span>
                <span className="s" style={{ whiteSpace: 'normal' }}>
                  {card.title} · {card.dayText}
                </span>
              </span>
              <button
                type="button"
                className="btn ghost"
                disabled={busyKey !== null}
                aria-label={`Remove approval: ${card.title}, ${personName}, ${card.dayText}`}
                onClick={() => void remove(warning)}
              >
                {busyKey === warning.id ? 'Removing…' : 'Remove approval'}
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
