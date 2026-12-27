/**
 * iOS parity source: Views/SwitchOrganisationView.swift, Core/FirebaseBackend+OrganizationMembership.swift
 * Spec: docs/ios-parity/sections/26-switch-organisation.md
 */
'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { pruneSiteAuditOutbox } from '@/lib/siteAudit/siteAuditSender'
import { useNotificationStore } from '@/lib/stores/notificationStore'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BuildingOffice2Icon, ChevronRightIcon, LockClosedIcon } from '@heroicons/react/24/solid'
import { useAuthStore } from '@/lib/stores/authStore'
import {
  acceptOrgMembership,
  loadUserOrgMemberships,
  membershipListDiscoveryFailed,
  switchActiveOrganization,
} from '@/lib/orgMembership/membershipService'
import { organizationIdsMatch, readWebActiveOrg } from '@/lib/orgMembership/webActiveOrg'
import { displayOrganizationName, uniqueOrganizationIds } from '@/lib/canonical'
import { roleDisplayName } from '@/lib/orgMembership/organizationTrialPolicy'
import {
  formatMembershipCreatedLabel,
  shortOrganizationId,
} from '@/lib/orgSetup/pendingOrganizationReuse'
import type { OrgMembership } from '@/lib/orgMembership/types'
import type { Organization, User } from '@/types'
import { LoadingSpinner } from '@/components/dashboard/PageShell'

function membershipFromCurrentOrg(organization: Organization, user: User): OrgMembership {
  return {
    organizationId: organization.id,
    organizationName: displayOrganizationName(organization.name),
    role: user.role || 'admin',
    status: 'active',
    // No created date: until the company has been read the open one stands with today's.
    invitedAt: organization.createdAt,
  }
}

function seedKnownMemberships(
  organization: Organization | null,
  user: User | null,
  rememberedId: string | null
): OrgMembership[] {
  const current = organization && user ? membershipFromCurrentOrg(organization, user) : null
  const ids = uniqueOrganizationIds([organization?.id, user?.organizationId, rememberedId])
  return ids.map((organizationId) => {
    if (current && organizationIdsMatch(current.organizationId, organizationId)) return current
    return {
      organizationId,
      organizationName: displayOrganizationName(''),
      role: 'member',
      status: 'active',
      invitedAt: new Date(),
    }
  })
}

export default function ChangeOrganisationPage() {
  const router = useRouter()
  const { user, firebaseUser, organization, loading: authLoading } = useAuthStore()
  const rememberedId = firebaseUser?.uid ? readWebActiveOrg(firebaseUser.uid) : null
  const seeded = seedKnownMemberships(organization, user, rememberedId)
  const [memberships, setMemberships] = useState<OrgMembership[]>(seeded)
  const [refreshing, setRefreshing] = useState(seeded.length === 0)
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [acceptingId, setAcceptingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [discoveryIncomplete, setDiscoveryIncomplete] = useState(false)

  const activeOrgId = organization?.id || user?.organizationId

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login')
    }
  }, [authLoading, user, router])

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!firebaseUser?.uid) return
      if (!organization) setRefreshing(true)
      try {
        const known = [activeOrgId, user?.organizationId, readWebActiveOrg(firebaseUser.uid)]
        const rows = await loadUserOrgMemberships(firebaseUser.uid, activeOrgId, known, {
          onKnown: (knownRows) => {
            if (cancelled || knownRows.length === 0) return
            setMemberships(knownRows)
            setRefreshing(false)
          },
        })
        if (!cancelled) {
          setDiscoveryIncomplete(membershipListDiscoveryFailed(rows))
          // Review of #389 (owner confirmed 17 Nov): unsent site audits of companies this person no longer belongs
          // to are removed from the browser — only with a complete list (an incomplete one removes nothing).
          if (!membershipListDiscoveryFailed(rows) && rows.length > 0) {
            void pruneSiteAuditOutbox({ userId: firebaseUser.uid, memberOrganizationIds: rows.map((row) => row.organizationId) })
          }
          if (rows.length === 0 && organization && user) {
            setMemberships([membershipFromCurrentOrg(organization, user)])
          } else if (rows.length > 0) {
            setMemberships(rows)
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(plainErrorMessage(err, 'Could not load organisations'))
        }
      } finally {
        if (!cancelled) setRefreshing(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
    // Keyed on ids on purpose: the auth store replaces the user/organization objects on every profile refresh, and
    // refetching the membership list each time would be a behaviour change. The latest values are read when it runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on ids, see above
  }, [firebaseUser?.uid, organization?.id, activeOrgId])

  async function reload() {
    if (!firebaseUser?.uid) return
    const known = [
      activeOrgId,
      user?.organizationId,
      readWebActiveOrg(firebaseUser.uid),
      ...memberships.map((row) => row.organizationId),
    ]
    const rows = await loadUserOrgMemberships(firebaseUser.uid, activeOrgId, known, {
      onKnown: (knownRows) => {
        if (knownRows.length === 0) return
        setMemberships(knownRows)
      },
    })
    setDiscoveryIncomplete(membershipListDiscoveryFailed(rows))
    setMemberships(rows.length > 0 ? rows : memberships)
  }

  async function handleAccept(membership: OrgMembership) {
    if (!firebaseUser?.uid) return
    setAcceptingId(membership.organizationId)
    setError(null)
    try {
      await acceptOrgMembership(firebaseUser.uid, membership.organizationId)
      await reload()
    } catch (err) {
      setError(plainErrorMessage(err, 'Could not accept invitation'))
    } finally {
      setAcceptingId(null)
    }
  }

  async function handleSwitch(membership: OrgMembership) {
    if (!firebaseUser?.uid) return
    if (organizationIdsMatch(membership.organizationId, activeOrgId) || membership.trialAccessBlocked) return
    setSwitchingId(membership.organizationId)
    setError(null)
    try {
      await switchActiveOrganization(firebaseUser.uid, membership.organizationId)
      // 1.16.0: never keep the previous company's inbox listener or rows.
      useNotificationStore.getState().reset()
      window.location.assign(
        `/dashboard?switchOrg=${encodeURIComponent(membership.organizationId)}`
      )
    } catch (err) {
      setError(plainErrorMessage(err, 'Could not switch organisation'))
      setSwitchingId(null)
    }
  }

  if (authLoading && !user) {
    return <LoadingSpinner label="Loading organisations…" />
  }

  if (!user) return null

  if (memberships.length === 0 && refreshing) {
    return <LoadingSpinner label="Loading organisations…" />
  }

  return (
    <div className="stack" data-hue="lib" style={{ maxWidth: 900 }}>
      <div className="phead" data-hue="lib">
        <div className="badge-ico">
          <BuildingOffice2Icon className="h-6 w-6" />
        </div>
        <div>
          <h1>Switch organisation</h1>
          <div className="sub">Choose which company you are working in</div>
        </div>
      </div>

      <section className="card pad">
        <h2 className="h2">Work across teams</h2>
        <p className="muted small" style={{ marginTop: 8 }}>
          Choose which organisation you want to use in the app. Your schedule, projects, and settings will update to
          match. You stay in whichever organisation you last switched to.
        </p>
        <p className="muted xs" style={{ marginTop: 10 }}>
          Organisations with the same name are listed with the date they were created and a short ID so you can tell
          them apart. Rows marked Setup incomplete still need payment — continue setup to finish. They do not contain
          your company data yet, so stay on the organisation that has your projects.
        </p>
      </section>

      {refreshing ? <p className="muted xs">Checking for other organisations…</p> : null}

      {discoveryIncomplete ? (
        <p className="muted small">
          Some organisations did not load. Refresh this page before choosing a company.
        </p>
      ) : null}

      {error ? <p className="banner" data-hue="red">{error}</p> : null}

      {memberships.length === 0 ? (
        <div className="empty card pad">
          <h3>No organisations found</h3>
          <p>If you were invited to another organisation, pull to refresh or sign out and sign in again.</p>
        </div>
      ) : (
        <div className="rows">
          {memberships.map((membership) => {
            const isActive = organizationIdsMatch(membership.organizationId, activeOrgId)
            const isPending = membership.status === 'pending'
            const locked = membership.trialAccessBlocked === true
            const setupIncomplete = membership.setupIncomplete === true
            const switching = switchingId === membership.organizationId
            const createdLabel = formatMembershipCreatedLabel(membership.createdAt)
            const shortId = shortOrganizationId(membership.organizationId)

            if (setupIncomplete) {
              return (
                <div key={membership.organizationId} className={`ritem ${isActive ? 'sel' : ''}`} data-hue="lib" style={{ cursor: 'default' }}>
                  <span className="ico-chip">
                    <BuildingOffice2Icon className="h-5 w-5" />
                  </span>
                  <span className="grow">
                    <span className="t" style={{ fontSize: 17 }}>{membership.organizationName}</span>
                    <span className="s">
                      {roleDisplayName(membership.role)}
                      {isActive ? ' · Current organisation' : ''}
                      {' · Setup incomplete'}
                    </span>
                    <span className="s">
                      {createdLabel ? `Created ${createdLabel} · ` : ''}ID {shortId}
                    </span>
                  </span>
                  <Link href={`/setup?resumeOrgId=${encodeURIComponent(membership.organizationId)}`} className="btn sm primary">
                    Continue setup
                  </Link>
                </div>
              )
            }

            const disabled =
              isActive || switching || locked || Boolean(switchingId)

            return (
              <button
                key={membership.organizationId}
                type="button"
                disabled={disabled && !isPending}
                onClick={() => {
                  if (isPending) void handleAccept(membership)
                  else void handleSwitch(membership)
                }}
                className={`ritem ${isActive ? 'sel' : ''}`}
                data-hue="lib"
              >
                <span className="ico-chip">
                  <BuildingOffice2Icon className="h-5 w-5" />
                </span>
                <span className="grow">
                  <span className="t" style={{ fontSize: 17 }}>{membership.organizationName}</span>
                  <span className="s">
                    {roleDisplayName(membership.role)}
                    {isActive ? ' · Current organisation' : ''}
                    {membership.isTrial ? ' · Trial' : ''}
                    {locked ? ' · Locked' : ''}
                    {isPending ? ' · Invitation pending' : ''}
                  </span>
                  <span className="s">
                    {createdLabel ? `Created ${createdLabel} · ` : ''}ID {shortId}
                  </span>
                </span>
                {switching || acceptingId === membership.organizationId ? (
                  <span className="muted small">{isPending ? 'Accepting…' : 'Switching…'}</span>
                ) : isActive ? (
                  <span className="pill" data-hue="green">Current</span>
                ) : locked ? (
                  <LockClosedIcon className="h-4 w-4 text-(--ink3)" />
                ) : (
                  <ChevronRightIcon className="h-4 w-4 text-(--ink3)" />
                )}
              </button>
            )
          })}
        </div>
      )}

      <Link
        href="/setup"
        className="card pad click"
        style={{ border: '2px dashed var(--line2)', boxShadow: 'none', background: 'transparent', display: 'block' }}
      >
        <div className="row">
          <div className="ico-chip lg" data-hue="blue">
            <span style={{ fontSize: 22, fontWeight: 700 }}>+</span>
          </div>
          <div>
            <b style={{ fontFamily: 'var(--head)', fontSize: 17 }}>Set up a new organisation</b>
            <div className="muted">
              Create another organisation from this same login. You will be billed separately for it, and you stay in
              whichever organisation you last switched to until you pick the new one.
            </div>
          </div>
        </div>
      </Link>
    </div>
  )
}
