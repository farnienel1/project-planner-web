'use client'

/**
 * Rulebook 1.186.0 §11 (owner 26 Dec: within one company an email belongs to one user): Settings → Data health "More than
 * one user on one email" (`usersOnOneEmail`). Admin only. Never writes; hidden when there is none.
 */

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  listedRosterUsers,
  USERS_ON_ONE_EMAIL_TEXT,
  USERS_ON_ONE_EMAIL_TITLE,
  usersOnOneEmail,
  usersOnOneEmailPersonText,
  type CompanyAccount,
  type UsersOnOneEmailGroup,
} from '@/lib/canonical'
import { usersOnOneEmailWithBookings } from '@/lib/dataHealth/usersOnOneEmailData'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { accountNameOf } from '@/lib/staff/memberNameOverlay'
import { currentOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { rosterKnowsEverybody, useOrgUserStore, useRosterDocuments } from '@/lib/stores/siteAuditStore'

export function UsersOnOneEmail({ organizationId }: { organizationId: string }) {
  const { loadUsers, claimedEmails } = useOrgUserStore()
  const everybody = useOrgUserStore((state) => rosterKnowsEverybody(state, organizationId))
  const roster = useRosterDocuments(organizationId)
  const timeZone = currentOrganizationTimeZone()
  const todayKey = dayKeyInZone(new Date(), timeZone)
  const [counted, setCounted] = useState<{ sharing: string; groups: UsersOnOneEmailGroup[] } | null>(null)

  useEffect(() => {
    void loadUsers(organizationId)
  }, [organizationId, loadUsers])

  const loaded = everybody
  // Who shares an email, as text: the bookings are read again when one of them changes, not at every change of the roster.
  const sharing = useMemo(() => {
    const accounts = (loaded ? listedRosterUsers(roster, claimedEmails) : []).map((user): CompanyAccount => {
      const { id, email, firstName, surname, passwordSet, formerUserIds } = user
      return { id, email, ...accountNameOf(user), companyName: { firstName, surname }, passwordSet, formerUserIds }
    })
    const ids = new Set(usersOnOneEmail({ accounts, todayKey }).flatMap((group) => group.people.map((person) => person.id)))
    return JSON.stringify(accounts.filter((account) => ids.has(account.id)))
  }, [loaded, roster, claimedEmails, todayKey])
  const accounts = useMemo(() => JSON.parse(sharing) as CompanyAccount[], [sharing])

  useEffect(() => {
    if (accounts.length === 0) return
    let current = true
    usersOnOneEmailWithBookings({ organizationId, accounts, todayKey, timeZone })
      .then((groups) => current && setCounted({ sharing, groups }))
      // Without the bookings the people are listed with no number.
      .catch((error) => console.warn('[data health] bookings of users on one email not read', error))
    return () => {
      current = false
    }
  }, [organizationId, accounts, sharing, todayKey, timeZone])

  const groups = counted?.sharing === sharing ? counted.groups : usersOnOneEmail({ accounts, todayKey })
  if (groups.length === 0) return null

  return (
    <section className="card p-4" aria-label={USERS_ON_ONE_EMAIL_TITLE}>
      <h2 className="text-[15px] font-bold">{USERS_ON_ONE_EMAIL_TITLE}</h2>
      <p className="mt-1 text-sm text-(--ink3)">{USERS_ON_ONE_EMAIL_TEXT}</p>
      <ul className="mt-2 space-y-1.5">
        {groups.map((group) => (
          <li key={group.email} className="text-sm">
            <span className="font-semibold">{group.email}</span>
            <span className="text-(--ink3)"> — {group.people.length} users:</span>
            <ul className="mt-0.5 ml-4 list-disc">
              {group.people.map((person) => (
                <li key={person.id}>
                  <Link className="underline" href={`/dashboard/users/${encodeURIComponent(person.id)}/edit?from=users`}>
                    {person.name || group.email}
                  </Link>
                  <span className="text-(--ink3)"> · {usersOnOneEmailPersonText(person)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  )
}
