'use client'

/**
 * Rulebook 1.101.0 (owner decision 2 Dec): Settings → Data health "People with more than one Operatives row" —
 * `duplicateOperativeRows`, folded by the rulebook person fold. Admin only.
 *
 * Owner 23 Dec: each person gets **Keep one row** (`duplicateOperativeRowsTidyPlan`, `lib/dataHealth/
 * tidyDuplicateOperativeRows.ts`): the best row stays, the others are switched off, never deleted. What only a
 * switched-off row held is copied first; pay is never written.
 */

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { duplicateOperativeRows, OPERATIVE_ROWS_TIDY_LABEL, operativeRowsTidyConfirmText } from '@/lib/canonical'
import { bookingPersonContextFrom } from '@/lib/bookings/bookingPersonWrite'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { rosterKnowsEverybody, useOrgUserStore, useRosterDocuments } from '@/lib/stores/siteAuditStore'
import { currentOrganizationCurrency, currentOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { auth } from '@/lib/firebase/config'
import { applyOperativeRowsTidy, askOperativeRowsTidy } from '@/lib/dataHealth/tidyDuplicateOperativeRows'

export function DuplicateOperativeRows({ organizationId }: { organizationId: string }) {
  const { operatives, loadOperatives, operativesLoadedOrgId } = useOperativeStore()
  const { loadUsers } = useOrgUserStore()
  const everybody = useOrgUserStore((state) => rosterKnowsEverybody(state, organizationId))
  const roster = useRosterDocuments(organizationId)

  useEffect(() => {
    void loadOperatives(organizationId)
    void loadUsers(organizationId)
  }, [organizationId, loadOperatives, loadUsers])

  const loaded = operativesLoadedOrgId === organizationId && everybody
  const context = useMemo(() => bookingPersonContextFrom({ organizationId, operatives, users: roster }), [organizationId, operatives, roster])
  const groups = useMemo(() => duplicateOperativeRows(context), [context])
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [message, setMessage] = useState<{ hue: 'green' | 'red'; text: string } | null>(null)

  const rowsById = useMemo(() => new Map(operatives.map((row) => [row.id, row])), [operatives])

  if (!loaded) return null

  const keepOne = async (group: (typeof groups)[number]) => {
    setBusyKey(group.personKey)
    setMessage(null)
    const scope = {
      organizationId,
      rowIds: group.rowIds,
      users: context.users,
      timeZone: currentOrganizationTimeZone(),
      currency: currentOrganizationCurrency(),
    }
    try {
      const question = await askOperativeRowsTidy(getFirebaseDb(), scope)
      if ('refused' in question) {
        setMessage({ hue: 'red', text: question.refused })
        return
      }
      if (!window.confirm(operativeRowsTidyConfirmText(question.plan))) return
      const outcome = await applyOperativeRowsTidy(getFirebaseDb(), {
        ...scope,
        question,
        actorUserId: auth?.currentUser?.uid || '',
      })
      setMessage(
        'refused' in outcome
          ? { hue: 'red', text: outcome.refused }
          : { hue: 'green', text: `Done. ${outcome.plan.name} now has one active row.` }
      )
    } catch (error) {
      setMessage({ hue: 'red', text: `${group.name}: ${plainErrorMessage(error, 'the change was not saved.')}` })
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <section className="card p-4" aria-label="People with more than one Operatives row">
      <h2 className="text-[15px] font-bold">People with more than one Operatives row</h2>
      {groups.length > 0 ? (
        <p className="mt-1 text-sm text-(--ink3)">
          Keep one row leaves the fullest row on the list and switches the others off. Nothing is deleted: bookings, leave and pay
          history stay as they are.
        </p>
      ) : null}
      {message ? (
        <p className="banner mt-2" data-hue={message.hue} role="status">
          {message.text}
        </p>
      ) : null}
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
              <span className="text-(--ink3)"> — {group.rowIds.length} active rows:</span>
              <button
                type="button"
                className="btn xs ml-2"
                aria-label={`${OPERATIVE_ROWS_TIDY_LABEL} for ${group.name}`}
                disabled={busyKey != null}
                onClick={() => void keepOne(group)}
              >
                {busyKey === group.personKey ? 'Saving…' : OPERATIVE_ROWS_TIDY_LABEL}
              </button>
              <ul className="mt-0.5 ml-4 list-disc">
                {group.rowIds.map((rowId) => {
                  const row = rowsById.get(rowId)
                  const name = row ? `${row.firstName ?? ''} ${row.lastName ?? ''}`.trim() : ''
                  const email = row?.email?.trim() || ''
                  return (
                    <li key={rowId}>
                      <Link className="underline" href={`/dashboard/operatives/${encodeURIComponent(rowId)}/edit`}>
                        {name || email || 'Operatives row'}
                      </Link>
                      {email && name ? <span className="text-(--ink3)"> · {email}</span> : null}
                      <span className="text-(--ink3)"> · {rowId}</span>
                    </li>
                  )
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
