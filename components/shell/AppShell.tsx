/**
 * iOS parity source: ContentView.swift, Navigation/MainMenuCatalog.swift, Views/OfflineStatusBanner.swift
 * Spec: docs/ios-parity/02-navigation-map.md, Blueprint §3.1
 */

'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useDataParityMonitor } from '@/lib/dataParity/useDataParityMonitor'
import { useMineChangedMonitor } from '@/lib/timesheets/useMineChangedMonitor'
import { useOnlineStatus } from '@/lib/hooks/useOnlineStatus'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  ArrowRightOnRectangleIcon,
  BellIcon,
  ArrowPathIcon,
  PlusIcon,
  FolderIcon,
  Bars3Icon,
  MagnifyingGlassIcon,
  ChevronRightIcon,
  Cog6ToothIcon,
} from '@heroicons/react/24/solid'
import '@/app/brand-shell.css'
import { TeamOnboardingPrompt } from '@/components/onboarding/TeamOnboardingPrompt'
import { useAuthStore } from '@/lib/stores/authStore'
import { mineChangedKey, mineChangedShown, useMineChangedStore } from '@/lib/timesheets/mineChangedStore'
import { BookingsChangedWarning } from '@/components/timesheets/BookingsChangedWarning'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import {
  dashboardPageTitle,
  getDashboardNavBySection,
  getDashboardNavItems,
  isDashboardNavActive,
  type DashboardNavItem,
} from '@/lib/navigation/dashboardNavigation'
import {
  defaultNavigateConfig,
  parseNavigateConfig,
  readLocalNavigateConfig,
  resolveNavigateRows,
  writeLocalNavigateConfig,
  type NavigateConfig,
} from '@/lib/navigation/navigateCustomization'
import { CustomiseNavigateSheet } from '@/components/shell/CustomiseNavigateSheet'
import { AppLogoMark } from '@/components/ui/AppLogoMark'
import { AccountMenu } from '@/components/shell/AccountMenu'
import { CommandPalette } from '@/components/shell/CommandPalette'
import { NotificationsPopover } from '@/components/shell/NotificationsPopover'
import { NotificationArrivalToasts } from '@/components/notifications/NotificationArrivalToasts'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { ToastProvider, useToast } from '@/components/ui/ToastProvider'
import { BookingDeleteNotice } from '@/components/schedule/BookingDeleteNotice'
import { Button, IconChip } from '@/components/ui'
import { useNotificationStore } from '@/lib/stores/notificationStore'
import {
  DEFAULT_USER_NOTIFICATION_PREFERENCES,
  notificationShowsInInbox,
  unreadNotificationBadgeCount,
  personSignatureName,
  rulebookVersionLabel,
  LAST_SEEN_TIMINGS,
} from '@/lib/canonical'
import { loadUserNotificationPreferences } from '@/lib/settings/notificationPreferences'
import { hueForCreateId, hueForNavId } from '@/lib/ui/sectionHue'
import {
  TIMESHEETS_HUB_PATH,
  TIMESHEETS_MINE_PATH,
  TIMESHEETS_TEAM_PATH,
  timesheetLinkShouldHardReset,
} from '@/lib/timesheets/timesheetRoutes'
import type { PaletteItem } from '@/lib/ui/commandPalette'
import { loadedJobDocuments, useProjectStore } from '@/lib/stores/projectStore'
import { deliverTimesheetRemindersForViewer } from '@/lib/timesheets/deliverTimesheetSubmissionReminders'
import { refreshAllOrgData } from '@/lib/stores/refreshOrgData'
import { db } from '@/lib/firebase/config'
import { runWhenIdle } from '@/lib/analytics/runWhenIdle'
import { hasGrantedAnalyticsConsent, subscribeAnalyticsConsent } from '@/lib/analytics/analyticsConsent'
import { doc, setDoc } from 'firebase/firestore'
import { recoverJobTypesFromWork } from '@/lib/jobTypes/jobTypesStorage'
import { canBookWork, hasAdminAccess } from '@/lib/permissions'
import { createMenuItems } from '@/lib/navigation/createMenu'
import { cn } from '@/lib/ui/cn'
import { UserAvatar } from '@/components/users/UserAvatar'
import { inboxOwnerIds } from '@/lib/staff/rulebookPeople'
import { FeedbackSoundsUnlock } from '@/components/client/FeedbackSoundsUnlock'
import { confirmChosenSignOut } from '@/lib/siteAudit/siteAuditSignOut'

/** While the tab is visible, `lastSeenAt` is refreshed this often (owner 24 Nov). */
const LAST_SEEN_VISIBLE_INTERVAL_MS = LAST_SEEN_TIMINGS.intervalSeconds * 1000

function NavGlyph({ path, className }: { path: string; className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d={path} />
    </svg>
  )
}

function NavRow({
  item,
  pathname,
  onClick,
  compact,
}: {
  item: DashboardNavItem
  pathname: string
  onClick?: () => void
  compact?: boolean
}) {
  const active = isDashboardNavActive(pathname, item.href)
  // Owner decision 17 Nov / G: the "bookings changed" triangle beside the Timesheets entry — the app shell's own answer
  // (`useMineChangedMonitor` → `useMineChangedStore`). Beside the link, never inside it (the triangle is its own button).
  const sessionKey = useAuthStore((state) => mineChangedKey(state.organization?.id, state.user?.id))
  const timesheetsChanged = useMineChangedStore((state) => mineChangedShown(state, sessionKey))
  const showChanged = item.href === TIMESHEETS_HUB_PATH && timesheetsChanged && !compact
  const link = (
    <Link
      href={item.href}
      onClick={(event) => {
        onClick?.()
        if (
          item.href === TIMESHEETS_HUB_PATH &&
          timesheetLinkShouldHardReset(window.location.pathname, window.location.search, item.href)
        ) {
          event.preventDefault()
          window.location.assign(TIMESHEETS_HUB_PATH)
        }
      }}
      title={item.label}
      aria-current={active ? 'page' : undefined}
      className={cn('sb-item', active && 'on', item.section === 'home' && 'home', compact && 'compact')}
    >
      <NavGlyph path={item.iconPath} className="sb-ico" />
      <span className={cn('min-w-0 flex-1 truncate', compact && 'hidden')}>{item.label}</span>
      {compact || showChanged ? null : <ChevronRightIcon className="sb-chev" aria-hidden />}
    </Link>
  )
  if (!showChanged) return link
  return (
    <div style={{ position: 'relative', display: 'grid' }}>
      {link}
      <span style={{ position: 'absolute', top: '50%', right: 4, transform: 'translateY(-50%)' }}>
        <BookingsChangedWarning />
      </span>
    </div>
  )
}

function ShortcutRow({
  href,
  label,
  pathname,
  onClick,
  compact,
}: {
  href: string
  label: string
  pathname: string
  onClick?: () => void
  compact?: boolean
}) {
  const active = isDashboardNavActive(pathname, href)
  return (
    <Link
      href={href}
      onClick={onClick}
      title={label}
      aria-current={active ? 'page' : undefined}
      className={cn('sb-item', active && 'on', compact && 'compact')}
    >
      <FolderIcon className="sb-ico" aria-hidden />
      <span className={cn('min-w-0 flex-1 truncate', compact && 'hidden')}>{label}</span>
      {compact ? null : <ChevronRightIcon className="sb-chev" aria-hidden />}
    </Link>
  )
}

function Section({
  title,
  items,
  pathname,
  onClick,
  compact,
}: {
  title: string
  items: DashboardNavItem[]
  pathname: string
  onClick?: () => void
  compact?: boolean
}) {
  if (items.length === 0) return null
  return (
    <div className="sb-group">
      <div className={cn('sb-label-row', compact && 'hidden')}>
        <p className="sb-label">{title}</p>
      </div>
      <div className="sb-items">
        {items.map((item) => (
          <NavRow key={item.id} item={item} pathname={pathname} onClick={onClick} compact={compact} />
        ))}
      </div>
    </div>
  )
}

function AppShellInner({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const toast = useToast()
  const { user, firebaseUser, organization, signOut, recordLastSeenIfDue, syncSignInEmail } = useAuthStore()
  const { users, loadUsers } = useOrgUserStore()
  const notifications = useNotificationStore((s) => s.notifications)
  const loadNotifications = useNotificationStore((s) => s.loadNotifications)
  const notificationsEmptyText = useNotificationStore((s) => s.error ?? (s.loading ? 'Loading…' : 'You’re all caught up.'))
  const markAsRead = useNotificationStore((s) => s.markAsRead)
  const markAllAsRead = useNotificationStore((s) => s.markAllAsRead)
  // Every id of the signed-in person (`personIdSet`): the inbox owner ids.
  const ownerIds = useMemo(() => inboxOwnerIds(user, users), [user, users])
  const organizationTimeZone = useOrganizationTimeZone()
  const [notificationPrefs, setNotificationPrefs] = useState(DEFAULT_USER_NOTIFICATION_PREFERENCES)
  // The browser's offline flag can stick at false; the hook confirms it with a real request (lib/onlineStatus.ts).
  const online = useOnlineStatus()
  const [menuOpen, setMenuOpen] = useState(false)
  const [newOpen, setNewOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [customiseOpen, setCustomiseOpen] = useState(false)
  const [navigateConfig, setNavigateConfig] = useState<NavigateConfig | null>(null)
  const [analyticsAllowed, setAnalyticsAllowed] = useState(false)
  const { projects, smallWorks, loadProjects, loadSmallWorks } = useProjectStore()
  const prefetchedNav = useRef(false)

  // Rulebook 1.38.0 §27: the read-only data check (server count vs this browser's lists), self-healing a list that differs.
  useDataParityMonitor(user ? organization?.id : null)
  // Owner decision G (17 Nov follow-up): the signed-in person's own "a signed timesheet changed" answer, kept live from
  // their own sheets and bookings — the sidebar triangle shows without opening the Timesheets hub first.
  useMineChangedMonitor()

  useEffect(() => {
    // Rulebook 1.13.0 §14 (`signInEmailSyncWrites`): once per signed-in account.
    void syncSignInEmail()
  }, [user?.id, syncSignInEmail])

  useEffect(() => {
    void recordLastSeenIfDue()
    const onVis = () => {
      if (document.visibilityState === 'visible') void recordLastSeenIfDue()
    }
    document.addEventListener('visibilitychange', onVis)
    // Owner 24 Nov: "Last active" stays current while the tab is open and showing (the store keeps its own 2-minute
    // throttle). `lastSeenAt` is the one field a device may write without a user action (rulebook §1).
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void recordLastSeenIfDue()
    }, LAST_SEEN_VISIBLE_INTERVAL_MS)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.clearInterval(interval)
    }
  }, [user?.id, recordLastSeenIfDue])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the consent choice from localStorage after mount
    setAnalyticsAllowed(hasGrantedAnalyticsConsent())
    return subscribeAnalyticsConsent(() => setAnalyticsAllowed(hasGrantedAnalyticsConsent()))
  }, [])

  useEffect(() => {
    if (!user?.id || !pathname || !analyticsAllowed) return
    const userId = user.id
    const organizationId = organization?.id
    return runWhenIdle(() => {
      void import('@/lib/analytics/trackEvent').then(({ trackEvent }) => {
        void trackEvent('page_viewed', { userId, organizationId, metadata: { path: pathname } })
      })
    })
  }, [pathname, user?.id, organization?.id, analyticsAllowed])

  // 1.16.0: the inbox listens whenever an organisation is open — never skipped behind the team-onboarding prompt
  // (admins used to get no inbox while it showed).
  useEffect(() => {
    if (!organization?.id || !user?.id) return
    loadNotifications(organization.id, user.id, ownerIds)
  }, [organization?.id, user?.id, loadNotifications, ownerIds])

  useEffect(() => {
    if (!user?.id) return
    void loadUserNotificationPreferences(user.id).then(setNotificationPrefs)
  }, [user?.id])

  // Toggles stop the device push only; every notice stays in the inbox and the unread count.
  const visibleNotifications = useMemo(
    () => notifications.filter((row) => notificationShowsInInbox(notificationPrefs, row.type)),
    [notifications, notificationPrefs]
  )
  // Rows addressed to any of the person's ids (`unreadNotificationBadgeCount`); ownerless rows never count.
  const unreadCount = unreadNotificationBadgeCount(visibleNotifications, ownerIds)

  useEffect(() => {
    if (!user || prefetchedNav.current) return
    prefetchedNav.current = true
    const hrefs = getDashboardNavItems(user, organization, users).map((item) => item.href)
    for (const href of hrefs) router.prefetch(href)
  }, [user, organization, users, router])

  // Once an hour per organisation, after the roster has loaded: a tab left open for days still sends each reminder when
  // it falls due (what it sent already is remembered). The roster listener republishes `users` several times during
  // boot; each pass used to re-read every recipient.
  const remindersRun = useRef('')
  useEffect(() => {
    if (!organization?.id || users.length === 0) return
    const orgId = organization.id
    const send = () => {
      const run = `${orgId}:${Math.floor(Date.now() / 3_600_000)}`
      if (remindersRun.current === run) return
      remindersRun.current = run
      // Pay strip: only people whose employment type this viewer can read (`timesheetReminderAudience`).
      void deliverTimesheetRemindersForViewer(orgId, users).catch(() => {})
    }
    // Wait for the roster to settle so a partial first snapshot does not miss recipients.
    const timer = window.setTimeout(send, 1500)
    const again = window.setInterval(send, 60_000)
    return () => {
      window.clearTimeout(timer)
      window.clearInterval(again)
    }
  }, [organization?.id, users])

  useEffect(() => {
    if (!organization?.id) return
    loadUsers(organization.id)
    loadProjects(organization.id)
    loadSmallWorks(organization.id)
  }, [organization?.id, loadUsers, loadProjects, loadSmallWorks])

  // Job type recovery reads the projects and small works the stores already hold.
  const workLoadedForOrg = useProjectStore(
    (state) =>
      Boolean(organization?.id) &&
      state.projectsLoadedOrgId === organization?.id &&
      state.smallWorksLoadedOrgId === organization?.id
  )
  useEffect(() => {
    if (!organization?.id || !workLoadedForOrg) return
    const orgId = organization.id
    const timer = window.setTimeout(() => {
      void recoverJobTypesFromWork(orgId, loadedJobDocuments(orgId)).catch(() => {})
    }, 400)
    return () => window.clearTimeout(timer)
  }, [organization?.id, workLoadedForOrg])

  // The auth store already holds users/{uid}; no second read of the same document.
  // Select a string so an unchanged sidebar config does not re-run the effect.
  const remoteNavigateSidebar = useAuthStore((s) =>
    s.currentUserDocument?.webNavigateSidebar == null ? '' : JSON.stringify(s.currentUserDocument.webNavigateSidebar)
  )
  useEffect(() => {
    if (!user?.id) return
    const local = readLocalNavigateConfig(user.id)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this person's saved sidebar from localStorage
    if (local) setNavigateConfig(local)
  }, [user?.id])
  useEffect(() => {
    if (!user?.id || !remoteNavigateSidebar) return
    let raw: unknown = null
    try {
      raw = JSON.parse(remoteNavigateSidebar)
    } catch {
      return
    }
    const remote = parseNavigateConfig(raw)
    if (remote) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- applies the synced sidebar after the local copy and saves it to localStorage
      setNavigateConfig(remote)
      writeLocalNavigateConfig(user.id, remote)
    }
  }, [user?.id, remoteNavigateSidebar])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen(true)
      }
      if (event.key === 'Escape') {
        setPaletteOpen(false)
        setNewOpen(false)
        setNotifOpen(false)
        setMenuOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const paletteItems = useMemo<PaletteItem[]>(() => {
    if (!user) return []
    const jobs: PaletteItem[] = [
      ...projects.map((project) => ({
        group: 'Jobs' as const,
        label: `${project.jobNumber || 'Job'} · ${project.siteName}`,
        href: `/dashboard/projects/${project.id}`,
        meta: project.status,
        hue: 'proj' as const,
      })),
      ...smallWorks.map((project) => ({
        group: 'Jobs' as const,
        label: `${project.jobNumber || 'Job'} · ${project.siteName}`,
        href: `/dashboard/small-works/${project.id}`,
        meta: project.status,
        hue: 'sw' as const,
      })),
    ]
    const people: PaletteItem[] = users.map((member) => ({
      group: 'People',
      label: personSignatureName(member),
      href: `/dashboard/users/${member.id}`,
      meta: member.role,
      hue: 'user',
    }))
    const pages: PaletteItem[] = getDashboardNavItems(user, organization, users).map((item) => ({
      group: 'Pages',
      label: item.label,
      href: item.href,
      hue: hueForNavId(item.id),
    }))
    const actions: PaletteItem[] = [
      ...(canBookWork(user)
        ? [{ group: 'Actions' as const, label: 'Book labour', href: '/dashboard/book-labour', hue: 'blue' as const }]
        : []),
      ...createMenuItems(user).map((item) => ({
        group: 'Actions' as const,
        label: item.label,
        href: item.href,
        hue: hueForCreateId(item.id),
      })),
    ]
    return [...jobs, ...people, ...pages, ...actions]
  }, [user, organization, users, projects, smallWorks])

  if (!user) return null

  const homeItems = getDashboardNavBySection(user, organization, 'home', users)
  const navigateItems = getDashboardNavBySection(user, organization, 'navigate', users)
  const toolsItems = getDashboardNavBySection(user, organization, 'tools', users)
  const teamItems = getDashboardNavBySection(user, organization, 'team', users)
  const accountItems = getDashboardNavBySection(user, organization, 'account', users)
  const title = dashboardPageTitle(pathname)
  const timesheetChild =
    pathname === TIMESHEETS_MINE_PATH ||
    pathname.startsWith(`${TIMESHEETS_MINE_PATH}/`) ||
    pathname === TIMESHEETS_TEAM_PATH ||
    pathname.startsWith(`${TIMESHEETS_TEAM_PATH}/`)
  const isHome = pathname === '/dashboard'
  const isBookLabour = pathname.startsWith('/dashboard/book-labour')
  const showHeader = !isBookLabour
  // Desktop crumb is "Org / page". Below 761px the org name is hidden, so the
  // current-page label is omitted and the page h1 is the only copy of that title.
  // A nested screen keeps a section link here (Timesheets → My Timesheets).

  const persistNavigate = (next: NavigateConfig) => {
    setNavigateConfig(next)
    if (!user?.id) return
    writeLocalNavigateConfig(user.id, next)
    if (!db) return
    void setDoc(doc(db, 'users', user.id), { webNavigateSidebar: next }, { merge: true }).catch(() => {})
  }

  const catalog = getDashboardNavItems(user, organization, users)
  const resolvedNavigate = resolveNavigateRows(navigateConfig, navigateItems, catalog)
  const effectiveNavigateConfig = navigateConfig ?? defaultNavigateConfig(navigateItems)
  const createItems = createMenuItems(user)
  const closeMenus = () => {
    setMenuOpen(false)
    setNewOpen(false)
    setNotifOpen(false)
  }

  const refresh = async () => {
    if (refreshing) return
    // Without a connection there is nothing to read, and a list that was never read would keep the button turning.
    if (!online) return toast('Refresh did not finish. Showing the last loaded data.')
    setRefreshing(true)
    try {
      // Every organisation store re-reads from Firestore; warnings, schedules, and
      // counts recompute from the fresh rows. router.refresh() alone only re-rendered
      // server components and left the client stores as they were.
      if (organization?.id) await refreshAllOrgData(organization.id)
      router.refresh()
      toast('Data refreshed')
    } catch {
      toast('Refresh did not finish. Showing the last loaded data.')
    } finally {
      setRefreshing(false)
    }
  }

  const confirmSignOut = async () => {
    if (await confirmChosenSignOut(firebaseUser?.uid ?? user?.id)) {
      await signOut()
    }
  }

  const sidebar = (
    <>
      <div className="sb-brand">
        <span className="sb-logo">
          <AppLogoMark size={28} radius={8} />
        </span>
        <div className="min-w-0">
          <p className="sb-title truncate">Project Planner</p>
          <p className="sb-org truncate">{organization?.name || 'Organisation'}</p>
        </div>
      </div>
      <nav className="sb-nav flex-1 overflow-y-auto" aria-label="Main">
        <div className="sb-group sb-items">
          {homeItems.map((item) => (
            <NavRow key={item.id} item={item} pathname={pathname} onClick={closeMenus} />
          ))}
        </div>
        <div className="sb-group">
          <div className="sb-label-row">
            <p className="sb-label">Navigate</p>
            <button type="button" onClick={() => setCustomiseOpen(true)} className="sb-link">
              <Cog6ToothIcon aria-hidden />
              Customise
            </button>
          </div>
          <div className="sb-items">
            {resolvedNavigate.map((row) =>
              row.navItem ? (
                <NavRow
                  key={row.key}
                  item={row.navItem}
                  pathname={pathname}
                  onClick={closeMenus}
                />
              ) : (
                <ShortcutRow
                  key={row.key}
                  href={row.href}
                  label={row.label}
                  pathname={pathname}
                  onClick={closeMenus}
                />
              )
            )}
          </div>
        </div>
        <Section title="Tools" items={toolsItems} pathname={pathname} onClick={closeMenus} />
        {teamItems.length > 0 && (
          <Section title="Team" items={teamItems} pathname={pathname} onClick={closeMenus} />
        )}
        <Section title="App & account" items={accountItems} pathname={pathname} onClick={closeMenus} />
      </nav>
      <div className="sb-foot">
        {process.env.NODE_ENV !== 'production' || hasAdminAccess(user) ? (
          <div className="sb-items sb-foot-links">
            <Link
              href="/dashboard/data-health"
              onClick={closeMenus}
              aria-current={isDashboardNavActive(pathname, '/dashboard/data-health') ? 'page' : undefined}
              className={cn('sb-item', isDashboardNavActive(pathname, '/dashboard/data-health') && 'on')}
            >
              <NavGlyph path="M3 12h4l3-7 4 14 3-7h4" className="sb-ico" />
              <span className="min-w-0 flex-1 truncate">Data health</span>
            </Link>
          </div>
        ) : null}
        <div className="sb-user">
          <UserAvatar user={user} size={30} gradient="from-(--dash-blue-solid) to-(--dash-blue-solid)" />
          <div className="min-w-0">
            <p className="sb-user-name truncate">{personSignatureName(user)}</p>
            <p className="sb-org truncate">{organization?.name || 'Organisation'}</p>
          </div>
          <button type="button" onClick={confirmSignOut} className="sb-signout" aria-label="Sign out" title="Sign out">
            <ArrowRightOnRectangleIcon className="h-[17px] w-[17px]" aria-hidden />
          </button>
        </div>
        {/* The rules this website runs, the same line as at the foot of Settings. */}
        <p className="sb-version">{[rulebookVersionLabel(process.env.NEXT_PUBLIC_RULEBOOK_VERSION), 'Project Planner'].filter(Boolean).join(' · ')}</p>
      </div>
    </>
  )

  return (
    <div className="app-frame min-h-screen text-(--ink)">
      <TeamOnboardingPrompt />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={paletteItems} />
      <NotificationArrivalToasts
        notifications={visibleNotifications}
        ownerIds={ownerIds}
        user={user}
        organizationId={organization?.id}
        timeZone={organizationTimeZone}
      />
      {customiseOpen ? (
        <CustomiseNavigateSheet
          config={effectiveNavigateConfig}
          catalog={catalog}
          projects={projects}
          smallWorks={smallWorks}
          onChange={persistNavigate}
          onClose={() => setCustomiseOpen(false)}
        />
      ) : null}
      {menuOpen ? (
        <button
          type="button"
          className="fixed inset-0 z-60 bg-[rgba(10,20,40,.4)] lg:hidden"
          aria-label="Close menu"
          onClick={() => setMenuOpen(false)}
        />
      ) : null}

      <div className="flex min-h-screen">
        <aside
          className={cn(
            'sb flex min-h-0 flex-col',
            'max-[1023px]:fixed max-[1023px]:inset-y-0 max-[1023px]:left-0 max-[1023px]:z-70 max-[1023px]:w-[290px] max-[1023px]:transition-transform',
            menuOpen ? 'max-[1023px]:translate-x-0' : 'max-[1023px]:-translate-x-full',
            'lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[244px] lg:shrink-0'
          )}
        >
          <div className="flex h-full flex-col">{sidebar}</div>
        </aside>

        <div className="app-panel flex min-w-0 flex-1 flex-col">
          {!online ? (
            <div className="bg-(--warn) px-4 py-2 text-center text-sm font-medium text-white">
              You&apos;re offline. Changes will not sync until you reconnect.
            </div>
          ) : null}

          {showHeader ? (
            <header className="tb sticky top-0 z-20 flex h-[54px] min-w-0 items-center gap-2 px-5 max-[760px]:px-3.5">
              <button
                type="button"
                className="tb-control grid h-9 w-9 shrink-0 place-items-center lg:hidden"
                aria-label="Open menu"
                onClick={() => setMenuOpen(true)}
              >
                <Bars3Icon className="h-5 w-5" />
              </button>
              <nav className="crumb tb-crumb flex min-w-0 items-center gap-2 text-sm" aria-label="Breadcrumb">
                <span className="sep hidden truncate min-[761px]:inline">{organization?.name || 'Project Planner'}</span>
                <span className="sep hidden min-[761px]:inline">/</span>
                {timesheetChild ? (
                  <Link
                    href={TIMESHEETS_HUB_PATH}
                    className="truncate underline-offset-2 hover:underline"
                    onClick={(event) => {
                      if (
                        timesheetLinkShouldHardReset(
                          window.location.pathname,
                          window.location.search,
                          TIMESHEETS_HUB_PATH
                        )
                      ) {
                        event.preventDefault()
                        window.location.assign(TIMESHEETS_HUB_PATH)
                      }
                    }}
                  >
                    {title}
                  </Link>
                ) : (
                  <b className="truncate">{title}</b>
                )}
              </nav>
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="tb-control tb-search ml-auto flex h-8 w-[min(280px,100%)] min-w-0 shrink items-center gap-2 px-2.5 text-[12px] max-[820px]:w-9 max-[820px]:h-9 max-[820px]:shrink-0 max-[820px]:justify-center max-[820px]:px-0"
                aria-label="Search"
              >
                <MagnifyingGlassIcon className="h-4 w-4 shrink-0" />
                <span className="hidden truncate min-[821px]:inline">Search projects, people, pages</span>
                <kbd className="ml-auto hidden rounded-[5px] px-1.5 text-[10.5px] min-[821px]:inline">
                  ⌘K
                </kbd>
              </button>
              <div className="flex items-center gap-2">
                {createItems.length > 0 ? (
                  <div className="relative">
                    <Button variant="primary" onClick={() => setNewOpen((value) => !value)} className="tb-new relative z-20" aria-label="New">
                      <PlusIcon className="h-4 w-4" />
                      <span className="hidden min-[761px]:inline">New</span>
                    </Button>
                    {newOpen ? (
                      <>
                        <button
                          type="button"
                          className="fixed inset-0 z-10 cursor-default bg-transparent"
                          aria-label="Close new menu"
                          onClick={() => setNewOpen(false)}
                        />
                        <div className="absolute right-0 z-30 mt-2 w-[260px] rounded-[18px] bg-(--card) p-2 shadow-(--sh-pop)">
                          <p className="px-2.5 py-1 text-xs font-semibold text-(--ink3)">Create new</p>
                          {createItems.map((item) => (
                            <Link
                              key={item.id}
                              href={item.href}
                              data-hue={hueForCreateId(item.id)}
                              className="flex items-center gap-3 rounded-xl px-2.5 py-2 text-[14.5px] hover:bg-(--soft)"
                              onClick={() => setNewOpen(false)}
                            >
                              <IconChip hue={hueForCreateId(item.id)} size="sm">
                                <PlusIcon className="h-4 w-4" />
                              </IconChip>
                              {item.label}
                            </Link>
                          ))}
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="tb-control grid h-[30px] w-[30px] place-items-center"
                  aria-label="Refresh data"
                >
                  <ArrowPathIcon className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                </button>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setNotifOpen((value) => !value)}
                    className="tb-control relative grid h-[30px] w-[30px] place-items-center"
                    aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
                  >
                    <BellIcon className="h-4 w-4" />
                    {unreadCount > 0 ? (
                      <span className="absolute -right-1.5 -top-1.5 min-w-[16px] rounded-full tb-badge px-1 text-center text-[9.5px] font-semibold leading-[16px] text-white" aria-hidden>
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    ) : null}
                  </button>
                  <NotificationsPopover
                    open={notifOpen}
                    onClose={() => setNotifOpen(false)}
                    notifications={visibleNotifications}
                    emptyText={notificationsEmptyText}
                    user={user}
                    onOpenRow={(row) => {
                      if (organization?.id) void markAsRead(organization.id, row.id).catch(() => undefined)
                    }}
                    onMarkAllRead={() => {
                      if (organization?.id) void markAllAsRead(organization.id).catch(() => undefined)
                    }}
                  />
                </div>
                <AccountMenu user={user} onSignOut={() => void confirmSignOut()} />
              </div>
            </header>
          ) : null}

          <main className="min-w-0 flex-1">
            <div className={cn('page mx-auto w-full max-w-shell', isHome ? 'px-4 py-4 min-[760px]:px-5 min-[760px]:pb-6 min-[760px]:pt-[18px]' : 'px-4 py-6 min-[760px]:px-7 min-[760px]:pb-14')}>
              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  )
}


export function AppShell({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <AppShellInner>{children}</AppShellInner>
      <BookingDeleteNotice />
      <FeedbackSoundsUnlock />
    </ToastProvider>
  )
}
