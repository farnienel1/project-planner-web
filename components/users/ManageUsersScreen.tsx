'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { PAY_RATE_REQUIRED_MESSAGE, ghostBadgeLabel, isGhostUser, personPhone, personSignatureName } from '@/lib/canonical'
import { usersWithoutPayRate } from '@/lib/staff/payRateRequired'
import { useEffect, useMemo, useState } from 'react'
import { usePendingNavigation } from '@/lib/navigation/usePendingNavigation'
import { PendingSpinner } from '@/components/shell/PendingSpinner'
import Link from 'next/link'
import { useAuthStore } from '@/lib/stores/authStore'
import { resendInvitationEmail } from '@/lib/orgSetup/resendInvitation'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useUserStore } from '@/lib/stores/userStore'
import { typeNotChosen } from '@/lib/pay/organizationPayUser'
import { usePayStatusOf } from '@/lib/pay/usePayProfilesStatus'
import { canManageUsers, getAddUserLabel, getManageUsersLabel, manageUsersAddButtonShown } from '@/lib/navigation/menuPermissions'
import {
  filterUsersForManageTab,
  filterUsersForManageTabAndSegment,
  manageUsersListPhase,
  type ManageUsersTab,
} from '@/lib/staff/manageUsersUtils'
import {
  emptyRosterTitle,
  getManagersRosterUsers,
  getOperativeModeUsers,
  matchesRosterSegment,
  samePersonIds,
  searchRoster,
  type RosterSegment,
} from '@/lib/staff/userRosterUtils'
import { displayTradeType } from '@/lib/staff/staffTradeTypes'
import type { User } from '@/types'
import { UserAvatar } from '@/components/users/UserAvatar'
import { ChevronRightIcon, EnvelopeIcon, KeyIcon, MagnifyingGlassIcon, PlusIcon, UserGroupIcon } from '@heroicons/react/24/solid'
import {
  Card,
  Chip,
  DataTable,
  EmptyState,
  IconTile,
  Note,
  PageBand,
  PageShell,
  SegmentedTabs,
  type PuTone,
} from '@/components/ui/page'
import { staffAccountRole } from '@/lib/permissions'
import { usersWithoutRequiredLineManager } from '@/lib/annualLeave/holidayApprovalUtils'
import { accountTypeSyncState } from '@/lib/canonical/permissionLevels'
import { accountTypeSubject } from '@/lib/staff/accountTypeChange'
import { useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { findOperativeForUser } from '@/lib/operatives/operativeRosterUtils'
import { hasAdminAccess } from '@/lib/permissions'
import { PLACEHOLDER_MANAGER_EXPLANATION } from '@/lib/staff/managerRosterUtils'
import { profileSaveNoticeFor, useProfileSaveNotice } from '@/lib/users/profileSaveNotice'
import { useWarnBeforeUnload } from '@/lib/client/useWarnBeforeUnload'

const ROLE_TABS: { tab: ManageUsersTab; label: string; section: string }[] = [
  { tab: 'admins', label: 'Admins', section: 'Administrators' },
  { tab: 'managers', label: 'Managers', section: 'Managers' },
  { tab: 'operatives', label: 'Operatives', section: 'Operatives' },
]

const SEGMENTS: { key: RosterSegment; title: string }[] = [
  { key: 'active', title: 'Active' },
  { key: 'inactive', title: 'Inactive' },
  { key: 'pending', title: 'Pending' },
]

/** A person's profile, opened from Manage users or the Operatives page (Back returns to the page it came from). */
function userHref(user: User, from: 'users' | 'operatives' | 'managers'): string {
  return `/dashboard/users/${user.id}?from=${from}`
}

/**
 * Which list the screen shows:
 *   - `all`: Manage users at `/dashboard/settings/users` (admins; Admins / Managers / Operatives tabs).
 *   - `operatives`: the one Operatives page at `/dashboard/operatives` (admins and Operatives managers). Its rows are
 *     the rulebook's Operatives list (`rosterListFor('operatives')` via `getOperativeModeUsers`), searched by name,
 *     email or phone, exactly as the old Operatives list was.
 *   - `managers`: the admin Managers page at `/dashboard/managers` (owner 17 Nov: the same table). Its rows are the
 *     rulebook's Managers list (`rosterListFor('managers')` via `getManagersRosterUsers`), searched by name, email or
 *     phone, exactly as the old Managers list was. No Add button (the old page had none).
 */
export type ManageUsersScope = 'all' | 'operatives' | 'managers'

function avatarGradient(user: User): string {
  if (user.isSuperAdmin || user.permissions.adminAccess || user.role === 'admin') return 'from-[#4F46E5] to-[#2563EB]'
  if (user.permissions.operativeMode) return 'from-[#16A34A] to-[#0D9488]'
  return 'from-[#2563EB] to-[#3B82F6]'
}

type BadgeKind = 'role' | 'trade' | 'status'
type Badge = { label: string; tone: PuTone; kind: BadgeKind }

function badgesFor(user: User, showAdminBadge: boolean, catalogueTrade?: string): Badge[] {
  const out: Badge[] = []
  if (user.isSuperAdmin) {
    out.push({ label: 'Super Admin', tone: 'amber', kind: 'role' })
  } else if (user.permissions.adminAccess) {
    out.push({ label: 'Administrator', tone: 'purple', kind: 'role' })
  } else if (user.permissions.manager) {
    out.push({ label: 'Manager', tone: 'blue', kind: 'role' })
  } else if (user.permissions.operativeMode) {
    out.push({ label: 'Operative', tone: 'green', kind: 'role' })
  }

  // The Operatives page falls back to the person's `operatives` row trade, as the old Operatives list showed it.
  const ownTrade = user.tradeTypePreset || user.tradeTypeCustom ? displayTradeType(user.tradeTypePreset, user.tradeTypeCustom) : ''
  const trade = ownTrade && ownTrade !== '—' ? ownTrade : catalogueTrade || ownTrade
  if (trade && trade !== '—') {
    out.push({ label: trade, tone: 'outline', kind: 'trade' })
  }

  if (isGhostUser(user)) {
    // Rulebook 1.34.0 `ghostBadgeLabel`: "No app login" (· Invited once an admin gave app access).
    out.push({ label: ghostBadgeLabel(user), tone: 'slate', kind: 'status' })
    if (!user.isActive) out.push({ label: 'Inactive', tone: 'slate', kind: 'status' })
  } else if (!user.isActive && user.passwordSet) {
    out.push({ label: 'Inactive', tone: 'slate', kind: 'status' })
  } else if (user.passwordSet) {
    out.push({ label: 'Verified', tone: 'green', kind: 'status' })
  } else {
    out.push({ label: 'Pending invite', tone: 'amber', kind: 'status' })
  }

  if (showAdminBadge && !out.some((badge) => badge.label === 'Administrator')) {
    out.unshift({ label: 'Admin', tone: 'purple', kind: 'role' })
  }

  return out
}

function BadgeCell({ badges, kind }: { badges: Badge[]; kind: BadgeKind }) {
  const shown = badges.filter((badge) => badge.kind === kind)
  if (shown.length === 0) return <span className="pu-muted">—</span>
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {shown.map((badge, index) => (
        <Chip key={index} tone={badge.tone}>
          {badge.label}
        </Chip>
      ))}
    </span>
  )
}

function PeopleNotice({
  title,
  detail,
  people,
  onOpen,
}: {
  title: string
  detail: string
  people: User[]
  onOpen: (user: User) => void
}) {
  return (
    <Note tone="amber">
      <b>{title}</b>
      <span style={{ display: 'block', fontSize: 12.5, marginTop: 2 }}>{detail}</span>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: 6 }}>
        {people.map((user) => (
          <button key={user.id} type="button" onClick={() => onOpen(user)} className="pu-link" style={{ color: 'inherit' }}>
            {personSignatureName(user)}
          </button>
        ))}
      </span>
    </Note>
  )
}

export function ManageUsersScreen({ scope = 'all' }: { scope?: ManageUsersScope } = {}) {
  const { navigate: navigateTo, prefetch, pendingHref } = usePendingNavigation()
  const { user: currentUser, organization } = useAuthStore()
  const { users, userIdAliases, error: rosterError, rosterLoadedOrgId, claimedEmails, loadUsers } = useOrgUserStore()
  const { sendPasswordReset } = useUserStore()
  const operativesScope = scope === 'operatives'
  const managersScope = scope === 'managers'
  // One list (no role tabs), searched by name, email or phone: the Operatives and Managers pages.
  const singleListScope = operativesScope || managersScope
  const {
    operatives,
    loadOperatives,
    managers,
    placeholderManagerCount,
    loadManagers,
    cleanupLegacyPlaceholderManagers,
  } = useOperativeStore()
  const from = operativesScope ? 'operatives' : managersScope ? 'managers' : 'users'
  const [cleaning, setCleaning] = useState(false)
  // A profile save Edit user stopped waiting for (owner bug 17 Nov): waiting for the server, or refused by it.
  // Review of #371: only this organisation's notice is shown, and another organisation's is cleared on a switch.
  const { notice: anySaveNotice, dismiss: dismissSaveNotice, keepOnlyOrganization } = useProfileSaveNotice()
  const saveNotice = profileSaveNoticeFor(anySaveNotice, organization?.id)
  useEffect(() => {
    if (organization?.id) keepOnlyOrganization(organization.id)
  }, [organization?.id, keepOnlyOrganization])
  // A reload throws a queued write away (memory cache): while a save is still waiting, the browser asks first.
  useWarnBeforeUnload(saveNotice?.status === 'pending')
  const [cleanupMessage, setCleanupMessage] = useState<string | null>(null)

  const [tab, setTab] = useState<ManageUsersTab>('admins')
  const [segment, setSegment] = useState<RosterSegment>('active')
  const [search, setSearch] = useState('')
  const [busyRow, setBusyRow] = useState<string | null>(null)
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null)

  const canManage = canManageUsers(currentUser)
  // The role tabs are Manage users (admins) only; the Operatives page is one list.
  const showRoleTabs = canManage && !singleListScope
  const title = operativesScope
    ? 'Manage operatives'
    : managersScope
      ? 'Managers'
      : getManageUsersLabel(currentUser, organization)
  const addLabel = getAddUserLabel(currentUser)
  const canAdd = manageUsersAddButtonShown(scope, currentUser)

  const [rosterAttempt, setRosterAttempt] = useState(0)

  useEffect(() => {
    if (organization?.id) loadUsers(organization.id)
  }, [organization?.id, loadUsers])

  // The Operatives page searches phone numbers too (`personPhone`: the account's mobile, else the `operatives` row's phone).
  useEffect(() => {
    if (operativesScope && organization?.id) loadOperatives(organization.id)
  }, [operativesScope, organization?.id, loadOperatives])

  // The Managers page shows the `managers` row's phone and trade, and the legacy placeholder clean-up (as before).
  useEffect(() => {
    if (managersScope && organization?.id) loadManagers(organization.id)
  }, [managersScope, organization?.id, loadManagers])

  useEffect(() => {
    if (!organization?.id) return
    if (users.length > 0) return
    // Still waiting on the first read. A settled empty list, or an error, is retried.
    if (rosterLoadedOrgId !== organization.id && !rosterError) return
    if (rosterAttempt >= 4) return
    const timer = window.setTimeout(() => {
      setRosterAttempt((attempt) => attempt + 1)
      void loadUsers(organization.id, { force: true })
    }, 500)
    return () => window.clearTimeout(timer)
  }, [organization?.id, users.length, rosterLoadedOrgId, rosterError, rosterAttempt, loadUsers])

  // A new tab starts on Active with an empty search (during render, not in an effect).
  const [segmentTab, setSegmentTab] = useState(tab)
  if (segmentTab !== tab) {
    setSegmentTab(tab)
    setSegment('active')
    setSearch('')
  }

  const effectiveTab: ManageUsersTab = showRoleTabs ? tab : managersScope ? 'managers' : 'operatives'
  const section = ROLE_TABS.find((item) => item.tab === effectiveTab)?.section ?? 'Users'

  const tabUsers = useMemo(
    () =>
      operativesScope
        ? getOperativeModeUsers(users, claimedEmails)
        : managersScope
          ? getManagersRosterUsers(users, claimedEmails)
          : filterUsersForManageTab(users, effectiveTab, claimedEmails),
    [operativesScope, managersScope, users, effectiveTab, claimedEmails]
  )
  // The person's `operatives` row (display and search only): its phone when the account has none, and its trade.
  const { phones, catalogueTrades } = useMemo(() => {
    const phoneMap: Record<string, string> = {}
    const tradeMap: Record<string, string> = {}
    if (managersScope) {
      // As the old Managers list: the account's mobile, else the `managers` row on the same email (display only).
      for (const row of tabUsers) {
        const email = row.email.trim().toLowerCase()
        const record = email ? managers.find((m) => m.email.trim().toLowerCase() === email) : undefined
        phoneMap[row.id] = row.mobileNumber || record?.mobile || record?.phone || ''
        if (record?.tradeTypePreset) tradeMap[row.id] = record.tradeTypePreset
      }
      return { phones: phoneMap, catalogueTrades: tradeMap }
    }
    if (!operativesScope) return { phones: phoneMap, catalogueTrades: tradeMap }
    for (const row of tabUsers) {
      const op = findOperativeForUser(row, operatives)
      // Rulebook 1.113.0 `personPhone`: the profile's mobile number first, else the row's phone.
      phoneMap[row.id] = personPhone({ user: row, row: op })
      if (op?.tradeTypePreset) tradeMap[row.id] = op.tradeTypePreset
    }
    return { phones: phoneMap, catalogueTrades: tradeMap }
  }, [operativesScope, managersScope, tabUsers, operatives, managers])

  const counts = useMemo(() => {
    const result: Record<RosterSegment, number> = { active: 0, inactive: 0, pending: 0 }
    for (const item of SEGMENTS) {
      result[item.key] = tabUsers.filter((user) => matchesRosterSegment(user, item.key)).length
    }
    return result
  }, [tabUsers])

  // Rulebook §11 `peopleSearch`: name, email or phone, in any order of words, best match first.
  const filtered = useMemo(() => {
    const listed = singleListScope
      ? tabUsers.filter((user) => matchesRosterSegment(user, segment))
      : filterUsersForManageTabAndSegment(users, effectiveTab, segment, claimedEmails)
    return searchRoster(listed, search, phones)
  }, [singleListScope, tabUsers, phones, users, effectiveTab, segment, search, claimedEmails])

  // `usersMissingLineManager`: active people saved before the line-manager rule who still need one. Admins only.
  const viewerRole = staffAccountRole(currentUser)
  const isAdminViewer = (viewerRole.isAdmin || viewerRole.isSuperAdmin) && !viewerRole.isOperativeMode
  // Rulebook 1.12.2 `accountTypeSyncState`: people whose user type was only partly saved (users document vs
  // `members.{uid}`). Opening the person and pressing Save finishes it.
  const liveOrganization = useOrganizationDocument()
  const liveMembers =
    liveOrganization.loaded && liveOrganization.data && typeof liveOrganization.data.members === 'object'
      ? (liveOrganization.data.members as Record<string, unknown>)
      : null
  const syncOrganizationId = organization?.id
  const typeOutOfSync = useMemo(
    () =>
      isAdminViewer && liveMembers && syncOrganizationId
        ? users.filter(
            (user) =>
              matchesRosterSegment(user, 'active') &&
              !accountTypeSyncState({
                person: accountTypeSubject(user, Array.from(samePersonIds(user.id, users, userIdAliases))),
                organizationId: syncOrganizationId,
                members: liveMembers,
              }).inSync
          )
        : [],
    [isAdminViewer, liveMembers, syncOrganizationId, users, userIdAliases]
  )
  const missingLineManager = useMemo(
    () =>
      isAdminViewer
        ? usersWithoutRequiredLineManager(users, claimedEmails)
        : [],
    [isAdminViewer, users, claimedEmails]
  )

  // Rulebook 1.14.0 `usersMissingPayRate`, 1.184.0 of this company only (`organizationUsersMissingPayRate`): active self-employed people saved before the pay-rate rule with no rate.
  // 25 Nov (owner: a ghost with a day rate was listed): while `privatePay` is on a person's rate is on their pay
  // profile, laid over the roster only once it has been read. Nobody is listed until their pay is known
  // (`payProfilesStatusForPerson` ready), so a stripped users document is never read as "no rate".
  const payStatusOf = usePayStatusOf(organization?.id)
  const missingPayRate = useMemo(
    () =>
      isAdminViewer
        ? usersWithoutPayRate(users, organization?.id).filter(
            (user) => matchesRosterSegment(user, 'active') && payStatusOf(user) === 'ready'
          )
        : [],
    [isAdminViewer, users, organization?.id, payStatusOf]
  )

  const listPhase = manageUsersListPhase({
    organizationId: organization?.id,
    rosterLoadedOrgId,
    userCount: users.length,
    filteredCount: filtered.length,
    error: rosterError,
  })

  function flash(kind: 'success' | 'error', msg: string) {
    setToast({ kind, msg })
    window.setTimeout(() => setToast(null), 3000)
  }

  function selectUser(user: User) {
    navigateTo(userHref(user, from))
  }

  async function sendReset(user: User) {
    // One click on this small button never sends an email: it asks first, as on the phones (owner, 31 December).
    const name = personSignatureName(user)
    if (!window.confirm(`Send a password reset email?\n\nTo ${name === user.email ? name : `${name} (${user.email})`}.`)) return
    setBusyRow(user.id)
    try {
      await sendPasswordReset(user, organization?.id)
      flash('success', `Password reset email sent to ${user.email}.`)
    } catch (error) {
      flash('error', plainErrorMessage(error, 'Failed to send password reset.'))
    } finally {
      setBusyRow(null)
    }
  }

  async function resendInvite(user: User) {
    if (!organization?.id) return
    setBusyRow(user.id)
    try {
      // The open invitation again, a new one only when there is none (as iOS); never Add User or the placeholder again.
      await resendInvitationEmail({
        roster: useOrgUserStore.getState().rosterDocuments,
        organizationId: organization.id,
        organizationName: organization.name || '',
        person: user,
        actor: currentUser,
      })
      flash('success', `Sign-up email sent to ${user.email}.`)
    } catch (error) {
      flash('error', plainErrorMessage(error, 'Failed to send sign-up email.'))
    } finally {
      setBusyRow(null)
    }
  }

  return (
    <PageShell className="pb-16">
      <PageBand
        eyebrow="Team"
        title={title}
        subtitle={
          operativesScope
            ? 'Your field team: details, trades and invitations.'
            : managersScope
              ? 'Who runs the jobs and signs off time'
              : 'Roles, access and invitations for your organisation.'
        }
        actions={
          canAdd ? (
            <Link href="/dashboard/settings/users/new" className="pu-btn white">
              <PlusIcon width={16} height={16} aria-hidden="true" />
              {addLabel}
            </Link>
          ) : undefined
        }
      >
        {showRoleTabs ? (
          <SegmentedTabs
            dark
            ariaLabel="User level"
            items={ROLE_TABS.map(({ tab: roleTab, label }) => ({ id: roleTab, label }))}
            value={tab}
            onChange={setTab}
          />
        ) : null}
      </PageBand>

      {saveNotice ? (
        <Note tone={saveNotice.status === 'pending' ? 'amber' : 'red'} role="status">
          <b>{saveNotice.message}</b>
          {saveNotice.status !== 'pending' ? (
            <span style={{ display: 'block', marginTop: 6 }}>
              <button type="button" className="pu-link" style={{ color: 'inherit' }} onClick={dismissSaveNotice}>
                Dismiss
              </button>
            </span>
          ) : null}
        </Note>
      ) : null}

      {toast ? (
        <Note tone={toast.kind === 'success' ? 'green' : 'red'} role="status">
          <b>{toast.msg}</b>
        </Note>
      ) : null}

      {typeOutOfSync.length > 0 ? (
        <PeopleNotice
          title={
            typeOutOfSync.length === 1
              ? "1 person's user type was only partly saved"
              : `${typeOutOfSync.length} people's user type was only partly saved`
          }
          detail="Open the person and press Save to finish it on every record."
          people={typeOutOfSync}
          onOpen={selectUser}
        />
      ) : null}

      {missingLineManager.length > 0 ? (
        <PeopleNotice
          title={
            missingLineManager.length === 1
              ? '1 person needs a line manager'
              : `${missingLineManager.length} people need a line manager`
          }
          detail="Every operative and manager needs a line manager, and so does an admin unless Annual Leave Management and Timesheet self-sign are both on (PAYE: Annual Leave Management). Until fixed, their timesheets and annual leave requests go to the other admins."
          people={missingLineManager}
          onOpen={selectUser}
        />
      ) : null}

      {missingPayRate.length > 0 ? (
        <PeopleNotice
          title={
            // Somebody whose type nobody has chosen here is not called self-employed (`typeNotChosen`).
            missingPayRate.some((row) => typeNotChosen(organization?.id, row))
              ? missingPayRate.length === 1
                ? '1 person needs a pay rate'
                : `${missingPayRate.length} people need a pay rate`
              : missingPayRate.length === 1
                ? '1 self-employed person needs a pay rate'
                : `${missingPayRate.length} self-employed people need a pay rate`
          }
          detail={PAY_RATE_REQUIRED_MESSAGE}
          people={missingPayRate}
          onOpen={selectUser}
        />
      ) : null}

      {managersScope && hasAdminAccess(currentUser) && placeholderManagerCount > 0 ? (
        <Note tone="amber">
          <b>
            {placeholderManagerCount} legacy placeholder manager record
            {placeholderManagerCount === 1 ? '' : 's'}
          </b>
          <span style={{ display: 'block', fontSize: 12.5, marginTop: 2 }}>{PLACEHOLDER_MANAGER_EXPLANATION}</span>
          <span style={{ display: 'block', marginTop: 8 }}>
            <button
              type="button"
              className="pu-btn sm"
              disabled={cleaning || !organization?.id}
              onClick={async () => {
                if (!organization?.id) return
                if (
                  !window.confirm(
                    `Remove ${placeholderManagerCount} placeholder manager record${placeholderManagerCount === 1 ? '' : 's'}? This cannot be undone.`
                  )
                ) {
                  return
                }
                setCleaning(true)
                try {
                  const removed = await cleanupLegacyPlaceholderManagers(organization.id)
                  setCleanupMessage(`Removed ${removed} placeholder manager record${removed === 1 ? '' : 's'}.`)
                } catch (caught) {
                  setCleanupMessage(plainErrorMessage(caught, 'Could not remove the placeholder managers.'))
                } finally {
                  setCleaning(false)
                }
              }}
            >
              {cleaning ? 'Removing…' : 'Remove placeholder managers'}
            </button>
          </span>
          {cleanupMessage ? (
            <span role="status" style={{ display: 'block', fontSize: 12.5, marginTop: 6 }}>
              {cleanupMessage}
            </span>
          ) : null}
        </Note>
      ) : null}

      <Card
        title={<span className="pu-label">{section}</span>}
        count={filtered.length > 0 ? `${filtered.length} ${filtered.length === 1 ? 'person' : 'people'}` : undefined}
      >
        <div className="pu-toolbar">
          <SegmentedTabs
            ariaLabel="Status"
            items={SEGMENTS.map(({ key, title: segmentTitle }) => ({
              id: key,
              label: segmentTitle,
              count: listPhase !== 'loading' ? counts[key] : undefined,
            }))}
            value={segment}
            onChange={setSegment}
          />
          <label className="pu-field">
            <MagnifyingGlassIcon width={16} height={16} aria-hidden="true" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={
                effectiveTab === 'admins'
                  ? 'Search admins by name'
                  : effectiveTab === 'managers'
                    ? 'Search managers by name'
                    : 'Search operatives by name'
              }
              placeholder={
                effectiveTab === 'admins'
                  ? 'Search admins by name'
                  : effectiveTab === 'managers'
                    ? 'Search managers by name'
                    : 'Search operatives by name'
              }
            />
          </label>
        </div>

        {listPhase === 'loading' ? (
          <EmptyState title="Loading users..." />
        ) : listPhase === 'error' ? (
          <EmptyState title="Could not load users" description={rosterError ?? undefined} />
        ) : listPhase === 'empty' ? (
          <EmptyState
            tile={<IconTile tone="slate" size="lg"><UserGroupIcon /></IconTile>}
            title={
              managersScope
                ? emptyRosterTitle(segment, 'managers', tabUsers.length > 0)
                : `No ${segment} ${section.toLowerCase()}`
            }
            description={canAdd ? `Try another filter or add someone new from ${addLabel}.` : 'Try another filter.'}
          />
        ) : (
          <DataTable
            columns={[
              { key: 'user', label: 'User' },
              { key: 'role', label: 'Role' },
              { key: 'trade', label: 'Trade' },
              { key: 'status', label: 'Status' },
              { key: 'actions', label: 'Actions', align: 'right' },
            ]}
          >
            {filtered.map((user) => {
              const showAdmin =
                effectiveTab === 'managers' && (user.permissions.adminAccess || user.isSuperAdmin)
              const badgeList = badgesFor(user, !!showAdmin, catalogueTrades[user.id])
              // Rulebook 1.34.0: a ghost has no login — no password reset or sign-up email (Give app access is on its profile).
              const isGhost = isGhostUser(user)
              const showReset = user.passwordSet && !isGhost
              const isMgrOrOp =
                (user.permissions.manager || user.permissions.operativeMode) &&
                !user.permissions.adminAccess &&
                !user.isSuperAdmin
              const showInvite = !user.passwordSet && isMgrOrOp && !isGhost
              const busy = busyRow === user.id

              return (
                <tr
                  key={user.id}
                  className="click"
                  onClick={() => selectUser(user)}
                  onPointerEnter={() => prefetch(userHref(user, from))}
                  aria-busy={pendingHref === userHref(user, from) || undefined}
                >
                  <td>
                    <span className="pu-who">
                      <UserAvatar user={user} size={36} className="rounded-full" gradient={avatarGradient(user)} />
                      <span style={{ minWidth: 0 }}>
                        <button
                          type="button"
                          className="pu-rowbtn"
                          onFocus={() => prefetch(userHref(user, from))}
                          onClick={(event) => {
                            event.stopPropagation()
                            selectUser(user)
                          }}
                        >
                          <b className="truncate">{personSignatureName(user)}</b>
                        </button>
                        <small className="truncate">{user.email || ghostBadgeLabel(user)}</small>
                      </span>
                    </span>
                  </td>
                  <td>
                    <BadgeCell badges={badgeList} kind="role" />
                  </td>
                  <td>
                    <BadgeCell badges={badgeList} kind="trade" />
                  </td>
                  <td>
                    <BadgeCell badges={badgeList} kind="status" />
                  </td>
                  <td className="actions">
                    <span style={{ display: 'inline-flex', gap: 6 }} onClick={(event) => event.stopPropagation()}>
                      {canManage && showReset ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => sendReset(user)}
                          title="Send password reset email"
                          aria-label={`Send password reset email to ${personSignatureName(user)}`}
                          className="pu-btn icon sm"
                        >
                          <KeyIcon width={16} height={16} aria-hidden="true" />
                        </button>
                      ) : null}
                      {canManage && showInvite ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => resendInvite(user)}
                          title="Resend sign-up email with verification code"
                          aria-label={`Resend sign-up email with verification code to ${personSignatureName(user)}`}
                          className="pu-btn icon sm"
                        >
                          <EnvelopeIcon width={16} height={16} aria-hidden="true" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => selectUser(user)}
                        onFocus={() => prefetch(userHref(user, from))}
                        aria-label={`Open ${personSignatureName(user)}`}
                        aria-busy={pendingHref === userHref(user, from) || undefined}
                        className="pu-btn icon sm"
                      >
                        {pendingHref === userHref(user, from) ? (
                          <PendingSpinner />
                        ) : (
                          <ChevronRightIcon width={16} height={16} aria-hidden="true" />
                        )}
                      </button>
                    </span>
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </Card>
    </PageShell>
  )
}
