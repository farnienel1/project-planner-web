'use client'

/**
 * Rulebook §11 "Everything but the email is per company": Settings → Data health, whoever this company keeps its own
 * details of (`detailsKeptHere`), with what that means. Admin only. Never writes; hidden when there is none.
 */

import { useEffect } from 'react'
import Link from 'next/link'
import { PEOPLE_OF_ANOTHER_COMPANY_TITLE, peopleOfAnotherCompany, peopleOfAnotherCompanyText } from '@/lib/dataHealth/peopleOfAnotherCompany'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { rosterDisplayName } from '@/lib/staff/userRosterUtils'

export function PeopleOfAnotherCompany({ organizationId }: { organizationId: string }) {
  const { users, loadUsers, rosterLoadedOrgId } = useOrgUserStore()

  useEffect(() => {
    void loadUsers(organizationId)
  }, [organizationId, loadUsers])

  const people = rosterLoadedOrgId === organizationId ? peopleOfAnotherCompany(organizationId, users) : []
  if (people.length === 0) return null

  return (
    <section className="card p-4" aria-label={PEOPLE_OF_ANOTHER_COMPANY_TITLE}>
      <h2 className="text-[15px] font-bold">{PEOPLE_OF_ANOTHER_COMPANY_TITLE}</h2>
      <p className="mt-1 text-sm text-(--ink3)">{peopleOfAnotherCompanyText(people.length)}</p>
      <ul className="mt-2 space-y-1.5">
        {people.map((user) => (
          <li key={user.id} className="text-sm">
            <Link className="font-semibold underline" href={`/dashboard/users/${encodeURIComponent(user.id)}/edit?from=users`}>
              {rosterDisplayName(user) || user.id}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
