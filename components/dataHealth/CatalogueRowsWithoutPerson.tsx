'use client'

/**
 * Rulebook 1.91.0 §34 (owner report 25 Nov): Settings → Data health "List rows with no person" — `managers` and
 * `operatives` rows whose person has no users document any more (a row left behind by an older delete) or whose every
 * account is an anonymised deleted profile (`taskAssigneeCandidates().leftovers`). They are never offered in the task
 * pickers; a task already assigned to one reads "Removed user". Admin only.
 *
 * Owner report 2 Dec: each row left behind gets **Remove row** (`removeLeftoverRosterRow`, `leftoverRowRemovalPlan`):
 * the row is deleted alone when nothing is filed under its id, or together with its former-person record (rulebook
 * 1.59.0 §11) so past bookings, leave and timesheets keep its name; never when that record cannot be written, when it
 * still has bookings from today on, or when a current person now goes by it. Operatives with no app account (often
 * real people) get no button.
 */

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useMemo, useState } from 'react'
import { taskAssigneeCandidates } from '@/lib/canonical'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { rosterKnowsEverybody, useOrgUserStore, useRosterDocuments } from '@/lib/stores/siteAuditStore'
import { useOrganizationDocumentStore } from '@/lib/stores/organizationDocumentStore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { auth } from '@/lib/firebase/config'
import { LEFTOVER_ROW_REFUSAL_MESSAGES, leftoverRowRemovalConfirm } from '@/lib/dataHealth/leftoverRowRemoval'
import { removeLeftoverRosterRow } from '@/lib/dataHealth/removeLeftoverRosterRow'

const REASON_TEXT = {
  noAccount: 'no app account names this person',
  deletedAccount: 'their account was deleted',
} as const

export function CatalogueRowsWithoutPerson({ organizationId }: { organizationId: string }) {
  const {
    operatives,
    managers,
    allManagerRows,
    loadOperatives,
    loadManagers,
    operativesLoadedOrgId,
    managersLoadedOrgId,
    forgetRemovedRow,
  } = useOperativeStore()
  const countryCode = useOrganizationDocumentStore((state) => {
    const value = state.data?.countryCode
    return typeof value === 'string' ? value : null
  })
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<{ hue: 'green' | 'red'; text: string } | null>(null)
  const { loadUsers } = useOrgUserStore()
  const everybody = useOrgUserStore((state) => rosterKnowsEverybody(state, organizationId))
  const roster = useRosterDocuments(organizationId)

  useEffect(() => {
    void loadOperatives(organizationId)
    void loadManagers(organizationId)
    void loadUsers(organizationId)
  }, [organizationId, loadOperatives, loadManagers, loadUsers])

  const loaded = operativesLoadedOrgId === organizationId && managersLoadedOrgId === organizationId && everybody
  const rows = useMemo(
    () =>
      taskAssigneeCandidates({ managers: allManagerRows.length > 0 ? allManagerRows : managers, operatives, roster: roster as never })
        .leftovers,
    [allManagerRows, managers, operatives, roster]
  )

  // Review of #458 (finding 4): an Operatives row with no account is usually a real no-login operative not converted
  // to a ghost yet, not something left behind by a delete, so it is listed apart with its own wording.
  const leftBehind = rows.filter((row) => !(row.kind === 'operative' && row.reason === 'noAccount'))
  const noLogin = rows.filter((row) => row.kind === 'operative' && row.reason === 'noAccount')

  if (!loaded) return null

  const remove = async (row: (typeof rows)[number]) => {
    if (!window.confirm(leftoverRowRemovalConfirm(row))) return
    setBusyId(`${row.kind}:${row.id}`)
    setMessage(null)
    try {
      const plan = await removeLeftoverRosterRow(getFirebaseDb(), {
        organizationId,
        kind: row.kind,
        rowId: row.id,
        deletedBy: auth?.currentUser?.uid || '',
        countryCode,
      })
      if (plan.action === 'refuse') {
        if (plan.reason === 'gone') forgetRemovedRow(row.kind, row.id, organizationId)
        setMessage({ hue: 'red', text: LEFTOVER_ROW_REFUSAL_MESSAGES[plan.reason] })
      } else {
        forgetRemovedRow(row.kind, row.id, organizationId)
        setMessage({
          hue: 'green',
          text:
            plan.action === 'deleteWithRecord'
              ? `Removed ${row.name}. Their past records now read "Former: ${row.name}".`
              : `Removed ${row.name}.`,
        })
      }
    } catch (error) {
      setMessage({ hue: 'red', text: `Could not remove ${row.name}: ${plainErrorMessage(error, 'unknown error')}. Nothing was removed.` })
    } finally {
      setBusyId(null)
    }
  }

  const item = (row: (typeof rows)[number], reason: string, removable = false) => (
    <li key={`${row.kind}:${row.id}`} className="text-sm">
      <span className="font-semibold">{row.name}</span>
      <span className="text-(--ink3)">
        {' '}
        — {row.kind === 'manager' ? 'Managers list' : 'Operatives list'}
        {row.email ? ` · ${row.email}` : ''} · {reason}
        {row.active ? '' : ' · inactive'}
      </span>
      {removable ? (
        <button
          type="button"
          className="btn xs ghost ml-2"
          disabled={busyId != null}
          onClick={() => void remove(row)}
        >
          {busyId === `${row.kind}:${row.id}` ? 'Removing…' : 'Remove row'}
        </button>
      ) : null}
    </li>
  )

  return (
    <section className="card p-4" aria-label="List rows with no person">
      <h2 className="text-[15px] font-bold">Managers and Operatives list rows with no person</h2>
      <p className="mt-1 text-sm text-(--ink3)">
        Rows left behind on the Managers or Operatives list after a person was deleted, or whose account was deleted. They are not offered when
        assigning tasks; a task already assigned to one shows &ldquo;Removed user&rdquo; so it can be reassigned. Remove row
        deletes the row; past bookings, leave and timesheets filed under it keep its name.
      </p>
      {message ? (
        <p className="banner mt-2" data-hue={message.hue} role="status">
          {message.text}
        </p>
      ) : null}
      {leftBehind.length === 0 ? (
        <p className="mt-2 text-sm text-(--ink3)">No list rows without a person.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">{leftBehind.map((row) => item(row, REASON_TEXT[row.reason], true))}</ul>
      )}
      {noLogin.length > 0 ? (
        <>
          <h3 className="mt-4 text-[14px] font-bold">Operatives with no app account</h3>
          <p className="mt-1 text-sm text-(--ink3)">
            Operatives list rows with no app account (not converted to a ghost). These are often real people who work
            without the app — check before removing any. They are not offered when assigning tasks.
          </p>
          <ul className="mt-2 space-y-1.5">{noLogin.map((row) => item(row, 'no app account (not converted to a ghost)'))}</ul>
        </>
      ) : null}
    </section>
  )
}
