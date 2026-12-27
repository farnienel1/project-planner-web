'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { usePendingNavigation } from '@/lib/navigation/usePendingNavigation'
import { UserProfileSkeleton } from '@/components/users/profile-ui/skeletons'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore, useRosterDocuments, worksElsewhereOnly } from '@/lib/stores/siteAuditStore'
import { lastActiveText, personLastSeenAt } from '@/lib/users/lastActive'
import { useUserStore } from '@/lib/stores/userStore'
import { notShownMessage } from '@/lib/errors/plainError'
import { findOperativeForUser } from '@/lib/operatives/operativeRosterUtils'
import { tradeTextOf } from '@/lib/staff/staffTradeTypes'
import { canOpenEditProfile, markedSuperAdminHere, roleLabel } from '@/lib/staff/userEditPermissions'
import { rosterStatusLabel } from '@/lib/staff/userRosterUtils'
import { UserAvatar } from '@/components/users/UserAvatar'
import { Chip, IconTile } from '@/components/ui/page'
import { ProfileBack, ProfileBand, ProfileIcon, ProfilePage, SaveState } from '@/components/users/profile-ui'
import {
  EMPLOYMENT_TYPE_NOT_SET_LABEL,
  GHOST_UPGRADE_HELP,
  GHOST_UPGRADE_LABEL,
  canUpgradeGhost,
  canViewPersonPay,
  ghostBadgeLabel,
  isGhostUser,
  lineManagerSummary,
  withOrganizationLineManager,
  englishDayKeyText,
} from '@/lib/canonical'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { useMemberLineManagerRecord } from '@/lib/staff/memberLineManagersLive'
import { emailClaimsHere } from '@/lib/staff/statusHere'
import { GhostAppAccessCard } from '@/components/users/GhostAppAccessCard'
import { profileRateRow, qualificationExpiryTone } from '@/lib/users/profileUi'
import { homeOf, typeNotChosen } from '@/lib/pay/organizationPayUser'
import { readPayProfile, type PayProfileReadResult } from '@/lib/pay/payProfileService'
import { PAY_DETAILS_NOT_LOADED_LABEL } from '@/components/pay/PayStatusNotice'
import { personPayRecord, readsPersonPayProfile } from '@/lib/pay/payProfileOverlay'
import { onSecuritySwitchChange } from '@/lib/access/securitySwitches'
import { isPlatformOwnerEmail } from '@/lib/platform/owner'
import { useOrganizationCurrency, useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { normalizeEmploymentType } from '@/lib/ios-parity/enums'
import { personQualificationRows } from '@/lib/qualifications/personQualifications'
import { safeExternalUrl } from '@/lib/canonical/uploadPolicy'
import { memberDetailText } from '@/lib/canonical/memberDetails'

/** `notChosen`: nobody has chosen their type here, which is known only once this company's pay for them was read. */
function employmentLabel(value: string | undefined, notChosen: boolean, read: PayProfileReadResult | null) {
  if (notChosen) return !read ? 'Loading…' : read.status === 'found' || read.status === 'missing' ? EMPLOYMENT_TYPE_NOT_SET_LABEL : PAY_DETAILS_NOT_LOADED_LABEL
  return normalizeEmploymentType(value) === 'paye' ? 'PAYE' : 'Self-employed'
}

export function UserProfileSummary({
  userId,
  backHref,
  from,
}: {
  userId: string
  backHref: string
  from: string
}) {
  const { navigate, prefetch, pending: backPending } = usePendingNavigation()
  const { user: currentUser, organization } = useAuthStore()
  const currencyCode = useOrganizationCurrency()
  const timeZone = useOrganizationTimeZone()
  const { users, loadUsers } = useOrgUserStore()
  const { operatives, loadOperatives } = useOperativeStore()
  const { getUser } = useUserStore()
  const [loading, setLoading] = useState(true)
  const [target, setTarget] = useState<Awaited<ReturnType<typeof getUser>>>(null)
  // Why the person could not be read; null when they were, or are not in this organisation.
  const [notRead, setNotRead] = useState<string | null>(null)
  const elsewhereOnly = useOrgUserStore((state) => worksElsewhereOnly(state, organization?.id, target))
  const [payRead, setPayRead] = useState<PayProfileReadResult | null>(null)
  const payProfile = payRead?.profile ?? null
  // Re-read when `privatePay` changes for the open organisation (the gate below reads it).
  const [switchTick, setSwitchTick] = useState(0)
  useEffect(
    () =>
      onSecuritySwitchChange((name) => {
        if (name === 'privatePay') setSwitchTick((tick) => tick + 1)
      }),
    []
  )

  useEffect(() => {
    if (!organization?.id) return
    loadUsers(organization.id)
    loadOperatives(organization.id)
    getUser(userId)
      .then((found) => {
        setTarget(found)
        setNotRead(null)
      })
      .catch((error: unknown) => setNotRead(notShownMessage(error, '', 'Could not load this person.') || null))
      .finally(() => setLoading(false))
  }, [organization?.id, userId, getUser, loadUsers, loadOperatives])

  // Rulebook 1.13.0 §8 (Q1, `canViewPersonPay`): pay, pay basis and employment type only for the person, their
  // active line managers, admins and operatives managers (for operatives). Rulebook 1.26.0 §8: pay comes from the
  // private pay profile (`overlayPayProfile`) while `privatePay` is on for this organisation, and always for somebody
  // whose own company is another one (their account's pay is that company's); off, for anybody else, older iOS builds
  // still write pay only to users / operatives / managers, so the profile can be stale and the users document is shown,
  // exactly as the roster (`overlayRosterPay`).
  const payVisible = useMemo(
    () =>
      Boolean(
        currentUser &&
          target &&
          canViewPersonPay(
            { ...currentUser, isPlatformOwner: isPlatformOwnerEmail(currentUser.email) } as never,
            target as never,
            users as never,
            { organizationId: organization?.id, viewerHomeOrganizationId: homeOf(currentUser) }
          )
      ),
    [currentUser, target, users, organization?.id]
  )
  // No pay profile is read (or kept) while the gate is shut; cleared during render, not in an effect.
  const payProfileGateShut = !organization?.id || !target?.id || !payVisible || !readsPersonPayProfile(organization.id, target)
  if (payProfileGateShut && payRead !== null) setPayRead(null)
  useEffect(() => {
    if (!organization?.id || !target?.id || !payVisible || !readsPersonPayProfile(organization.id, target)) return
    let cancelled = false
    void readPayProfile(organization.id, target.id).then((read) => {
      if (!cancelled) setPayRead(read)
    })
    return () => {
      cancelled = true
    }
  }, [organization?.id, target, payVisible, switchTick])
  const pay = useMemo(
    () => (target ? personPayRecord(organization?.id, target as unknown as Record<string, unknown>, payProfile) : null),
    // switchTick: the gate is re-read when `privatePay` changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [organization?.id, target, payProfile, switchTick]
  ) as { payBasis?: string; dayRate?: number | null; hourlyRate?: number | null; employmentType?: string } | null

  const rosterDocuments = useRosterDocuments(organization?.id)
  // Owner issues 18 and 19 (23 Nov): every level shows its qualifications, from every `operatives` row of the person
  // (the rulebook person fold, guardrail 1), with the expiry the editor saves (`qualificationExpiryDates`).
  const quals = useMemo(() => {
    if (!target) return []
    const preferred = findOperativeForUser(target, operatives)
    return personQualificationRows({
      person: { id: target.id, email: target.email },
      operatives,
      roster: rosterDocuments,
      emailClaims: emailClaimsHere(organization?.id),
      preferredRowId: preferred?.id,
    })
  }, [target, operatives, rosterDocuments, organization?.id])
  // Owner bug 24 Nov (Luke: Edit user showed his line manager, this page "No line manager"): this page read only the
  // legacy single `assignedManagerUserId` and matched it exactly on the email-folded roster, while Edit user reads the
  // list (`lineManagerSelectedIds`). Both screens now use the rulebook over the unfolded roster: `lineManagerSummary`
  // here, of the person as this organisation sees them (rulebook 1.88.0: this company's `memberLineManagers` record
  // for a member whose home is another company, `withOrganizationLineManager`); it re-runs when the record arrives.
  const lineManagerRecord = useMemberLineManagerRecord(organization?.id, target?.id)
  const lineManagerSubject = target && organization?.id
    ? withOrganizationLineManager(target, { organizationId: organization.id, record: lineManagerRecord })
    : target
  const lineManager = lineManagerSubject ? lineManagerSummary(lineManagerSubject as never, rosterDocuments as never) : null

  if (loading) return <UserProfileSkeleton />

  if (!target || elsewhereOnly) {
    return (
      <ProfilePage>
        <div className="pu-card up-notfound">
          <h3>{notRead ?? 'User not found'}</h3>
          {notRead ? null : <p>That profile is not in this organisation.</p>}
          <Link href={backHref} className="pu-btn primary">
            Go back
          </Link>
        </div>
      </ProfilePage>
    )
  }

  // Admins as before; an Operatives manager for an operative they may edit (rulebook §11, `canEditTargetUser`).
  const canEdit = canOpenEditProfile(currentUser, target)
  const editHref = `/dashboard/users/${target.id}/edit?from=${encodeURIComponent(from)}`
  const name = `${target.firstName} ${target.surname}`.trim() || roleLabel(target)
  const status = rosterStatusLabel(target)
  const nowIso = new Date().toISOString()
  const tradeText = tradeTextOf(target)
  const lineManagerText = lineManager?.label ?? 'Not set'
  const lineManagerNames = lineManager && lineManager.ids.length > 0 ? lineManager.ids.map((entry) => entry.name).join(', ') : lineManagerText
  const employmentText = employmentLabel(pay?.employmentType, typeNotChosen(organization?.id, { ...target, employmentType: pay?.employmentType }), payRead)
  const rate = payVisible ? profileRateRow(pay, currencyCode) : null

  return (
    <ProfilePage>
      <ProfileBack
        onClick={() => navigate(backHref)}
        onPointerEnter={() => prefetch(backHref)}
        onFocus={() => prefetch(backHref)}
        pending={backPending}
      />

      <ProfileBand
        avatar={<UserAvatar user={target} size={64} className="up-avatar-ring" />}
        eyebrow="User profile"
        name={name}
        chips={[
          { label: roleLabel(target), tone: markedSuperAdminHere(target) ? 'super' : undefined },
          // Rulebook 1.34.0: a ghost shows its "No app login" badge in place of Verified / Pending.
          isGhostUser(target)
            ? { label: ghostBadgeLabel(target), dot: 'slate' }
            : target.passwordSet
              ? { label: 'Verified', dot: 'green' }
              : { label: 'Pending', dot: 'amber', tone: 'warn' },
          { label: status, dot: status === 'Active' ? 'blue' : 'slate' },
        ]}
        aside={
          canEdit ? (
            <Link href={editHref} className="pu-btn white">
              <ProfileIcon name="pencil" />
              Edit profile
            </Link>
          ) : (
            <SaveState tone="view">View only</SaveState>
          )
        }
        stats={[
          // Display only (spec §1): the same values as the Details card, pay behind the same `canViewPersonPay` gate.
          ...(payVisible ? [{ value: employmentText, label: 'Employment' }] : []),
          ...(rate ? [{ value: rate.value, label: rate.label }] : []),
          { value: tradeText, label: 'Trade' },
          { value: lineManagerText, label: 'Line manager' },
        ]}
      />

      <div className="up-grid2">
        <section className="pu-card">
          <div className="up-card-h">
            <IconTile tone="blue" size="sm">
              <ProfileIcon name="user" />
            </IconTile>
            <h2>Details</h2>
          </div>
          <dl className="up-dl">
            {/* Rulebook 1.34.0: a ghost has no email, phone or login (an invited ghost shows the invitation email). */}
            {!isGhostUser(target) || target.email ? <SummaryRow label="Email" value={target.email} /> : null}
            {!isGhostUser(target) ? <SummaryRow label="Mobile" value={target.detailsHere ? memberDetailText(target.mobileNumber, target.detailsHere) : target.mobileNumber || '—'} /> : null}
            {!isGhostUser(target) ? (
              <SummaryRow
                label="Last active"
                // Owner 24 Nov: the newest across every users document of the person, in the organisation zone.
                value={lastActiveText(personLastSeenAt(target, rosterDocuments), timeZone)}
              />
            ) : null}
            <SummaryRow label="Trade" value={tradeText} />
            {payVisible ? <SummaryRow label="Employment" value={employmentText} /> : null}
            <SummaryRow label="Line manager" value={lineManagerNames} />
            {rate ? <SummaryRow label={rate.label} value={rate.value} /> : null}
          </dl>
        </section>

        {organization?.id && canUpgradeGhost(currentUser as never, target as never) ? (
          <GhostAppAccessCard
            organizationId={organization.id}
            organizationName={organization.name}
            viewer={currentUser!}
            ghost={target}
            title={GHOST_UPGRADE_LABEL}
            help={GHOST_UPGRADE_HELP}
            onDone={() => getUser(userId).then(setTarget)}
            variant="profile"
          />
        ) : null}

        <section className="pu-card">
          <div className="up-card-h">
            <IconTile tone="amber" size="sm">
              <ProfileIcon name="badge" />
            </IconTile>
            <h2>Qualifications</h2>
          </div>
          {quals.length === 0 ? (
            <p className="up-empty-text">No qualifications yet.</p>
          ) : (
            <div>
              {quals.map((qual) => {
                const certificate = qual.certificateUrl ? safeExternalUrl(qual.certificateUrl) : null
                return (
                  <div key={qual.id} className="up-qrow">
                    <b>{qual.name}</b>
                    {certificate ? (
                      <a href={certificate} target="_blank" rel="noreferrer" className="up-lk">
                        View certificate
                      </a>
                    ) : null}
                    <Chip tone={qual.expiry ? qualificationExpiryTone(qual.expiry, nowIso, timeZone) : 'slate'}>
                      {qual.expiry ? `Expires ${englishDayKeyText(dayKeyInZone(qual.expiry, timeZone), 'dayShortMonthYear')}` : 'No expiry'}
                    </Chip>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

    </ProfilePage>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
