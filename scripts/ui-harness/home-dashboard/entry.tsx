// Home dashboard UI harness (docs/design/home-dashboard-ui/, UI only). Not run by CI.
// Renders the real Home dashboard cards with fixture props in the same tree HomeScreen renders (its JSX from
// `<div className="dash-home">` down, copied as is), one page per reference variant: ?variant=admin|busy|manager|
// managernone|operative|opmode|states&theme=light|dark. Every click is recorded on window.__CLICKS__ (handlers) and
// window.__NAV__ (links), so the same clicks can be compared on the old tree and the new one.
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline'
import { HomeHeader } from '@/components/home/dashboard/HomeHeader'
import { HomeStatStrip, type HomeStatTile } from '@/components/home/dashboard/HomeStatStrip'
import { LabourSummaryCard } from '@/components/home/dashboard/LabourSummaryCard'
import { UnbookedBanner } from '@/components/home/dashboard/UnbookedBanner'
import { WhosOnTodayCard } from '@/components/home/dashboard/WhosOnTodayCard'
import type { WhosOnRow } from '@/components/home/dashboard/whosOnRows'
import { TasksToDoCard, type TaskRowView } from '@/components/home/dashboard/TasksToDoCard'
import { WaitingForYouCard, type WaitingItem } from '@/components/home/dashboard/WaitingForYouCard'
import { QuickActionsCard } from '@/components/home/dashboard/QuickActionsCard'
import { GettingStartedCard } from '@/components/home/dashboard/GettingStartedCard'
import { UpNextCard } from '@/components/home/dashboard/UpNextCard'
import { onboardingChecklist } from '@/lib/canonical/onboardingChecklist'

const q = new URLSearchParams(location.search)
const variant = q.get('variant') || 'admin'
const theme = q.get('theme') || 'light'
document.documentElement.dataset.theme = theme
const w = window as unknown as { __CLICKS__: string[] }
w.__CLICKS__ = []
const click = (name: string) => () => w.__CLICKS__.push(name)

const WHO: WhosOnRow[] = [
  ['Adam Mulley', 'C646 · 1 Carnaby Street', 'booked', 'Booked', 'blue'],
  ['Billey Brown', 'C646 · 1 Carnaby Street', 'booked', 'Booked', 'blue'],
  ['Morgan Elliott', 'C646 · 1 Carnaby Street', 'booked', 'Booked', 'blue'],
  ['Farnie Nel', 'C646 · 1 Carnaby Street', 'booked', 'Booked', 'blue'],
  ['Fin Donovan', 'C1095 · 2 Union Street Northampton', 'booked', 'Booked', 'blue'],
  ['Bluebell · Eddie Dighton', 'C1095 · 2 Union Street Northampton', 'subcontractor', 'Subcontractor', 'teal'],
  ['Jo Office', 'Office', 'other', 'Office', 'grey'],
  ['Sam Unbooked', 'Nothing booked', 'unbooked', 'Unbooked', 'red'],
  ['Lee Leave', 'Annual leave', 'leave', 'Annual leave', 'amber'],
].map(([name, booking, kind, typeLabel, tone], i) => ({
  key: `r${i}`,
  name,
  booking,
  kind,
  typeLabel,
  tone,
  missingHours: kind === 'unbooked' ? '8h' : undefined,
  hours: kind === 'unbooked' || kind === 'leave' ? '—' : '8h',
  time: kind === 'unbooked' ? '—' : kind === 'leave' ? 'Full day' : 'Full standard day · 07:30–16:00',
})) as WhosOnRow[]

const TASKS: TaskRowView[] = [
  { id: 't1', title: 'Fix fire stopping, level 3', subtitle: 'C646 · 1 Carnaby Street · Due today', status: 'In Progress', href: '/dashboard/tasks?task=t1' },
  { id: 't2', title: 'Send RAMS to client', subtitle: 'C1095 · 2 Union Street Northampton · Due Mon', status: 'To Do', href: '/dashboard/tasks?task=t2' },
  { id: 't3', title: 'Order plasterboard for the second floor east wing', subtitle: 'C746 · 60 Buckingham Palace Road · Due Tue', status: 'To Do', href: null },
  { id: 't4', title: 'Snag list walk-round', subtitle: 'C646 · 1 Carnaby Street · Due Wed', status: 'In Progress', href: '/dashboard/tasks?task=t4' },
  { id: 't5', title: 'Check scaffold tag', subtitle: 'C1095 · 2 Union Street Northampton · Due Thu', status: 'To Do', href: '/dashboard/tasks?task=t5' },
  { id: 't6', title: 'Sixth task', subtitle: 'C1095 · Due Fri', status: 'To Do', href: '/dashboard/tasks?task=t6' },
]

const WAITING: WaitingItem[] = [
  { key: 'leave', label: 'Leave requests to decide', detail: 'Annual leave → Team', count: 2, href: '/dashboard/annual-leave?tab=team' },
  { key: 'line-manager', label: 'Person missing a line manager', detail: 'Manage users', count: 1, href: '/dashboard/settings/users' },
  { key: 'paye-payday', label: 'PAYE payday not set', detail: 'Set the PAYE payday in Settings → Payment runs.', count: null, href: '/dashboard/settings/payment-runs' },
  { key: 'invites', label: 'Pending invite', detail: 'Not signed up yet · Manage users → Pending', count: 1, href: '/dashboard/settings/users?tab=pending' },
]

const QA_ADMIN = [
  ['weekly-report', 'Weekly report', '/dashboard/weekly-report', 'doc'],
  ['daily-overview', 'Daily overview', '/dashboard/daily-overview', 'calendar'],
  ['tasks', 'Tasks', '/dashboard/tasks', 'tasks'],
  ['projects', 'Projects', '/dashboard/projects', 'building'],
  ['small-works', 'Small works', '/dashboard/small-works', 'box'],
  ['annual-leave', 'Annual leave', '/dashboard/annual-leave', 'sun'],
  ['my-schedule', 'My Schedule', '/dashboard/my-schedule', 'calendar'],
  ['site-audit', 'Site audit', '/dashboard/site-audit', 'grid'],
  ['managers', 'Managers', '/dashboard/managers', 'user-plus'],
  ['operatives', 'Operatives', '/dashboard/operatives', 'user-plus'],
  ['subcontractors', 'Sub contractors', '/dashboard/subcontractors', 'building'],
  ['site-map', 'Site map', '/dashboard/site-map', 'grid'],
  ['settings', 'Settings', '/dashboard/settings', 'sliders'],
  ['timesheets', 'Timesheets', '/dashboard/timesheets', 'doc'],
].map(([id, title, href, icon]) => ({ id, title, href, icon }))
const QA_OP = QA_ADMIN.filter((a) => ['my-schedule', 'tasks', 'annual-leave', 'timesheets', 'site-audit', 'settings'].includes(a.id))

const UPNEXT = [
  { id: 'd1', heading: 'Friday 11 December', rows: [{ id: 'u1', title: '1 Carnaby Street', subtitle: '07:30 · 07:30–16:00', dayKey: '2026-12-11', accent: 'blue' as const }] },
  { id: 'd2', heading: 'Monday 14 December', rows: [{ id: 'u2', title: '1 Carnaby Street', subtitle: '07:30 · 07:30–16:00', dayKey: '2026-12-14', accent: 'blue' as const }] },
]

function tiles(kind: 'admin' | 'busy' | 'manager' | 'operative' | 'loading'): HomeStatTile[] {
  const t = (id: string, label: string, value: string | number, k: HomeStatTile['kind']) => ({ id, label, value, kind: k, onClick: click(`tile:${id}`) })
  if (kind === 'operative') return [t('today', 'Tasks Due Today', 0, 'tasks'), t('week', 'Tasks Due This Week', 1, 'tasksWeek'), t('overdue', 'My Tasks Overdue', 0, 'tasks')]
  if (kind === 'loading') return [t('today', 'Tasks Due Today', '…', 'tasks'), t('week', 'Tasks Due This Week', '…', 'tasksWeek'), t('warnings-card', 'Warnings', 'Scanning…', 'warnings')]
  if (kind === 'manager') return [t('today', 'Tasks Due Today', 1, 'tasks'), t('week', 'Tasks Due This Week', 3, 'tasksWeek'), t('warnings-card', 'Active warnings', 'All clear', 'warnings')]
  if (kind === 'busy') return [t('today', 'Tasks Due Today', 2, 'tasks'), t('people', 'People on site', 14, 'people'), t('leave', 'On AL today', 1, 'leave'), t('warnings-card', 'Active warnings', 3, 'warnings')]
  return [t('today', 'Tasks Due Today', 0, 'tasks'), t('week', 'Tasks Due This Week', 0, 'tasksWeek'), t('warnings', 'Warnings', 1, 'warnings')]
}

type V = {
  admin: boolean
  teamPanels: boolean
  operative: boolean
  showDaily: boolean
  showWeekly: boolean
  showBook: boolean
  bannerCount: number | null
  onboarding: boolean
  taskLimit: number
  tiles: HomeStatTile[]
  counts: { booked: number; unbooked: number; onLeave: number } | null
  loadingFigures: boolean
  whosOn: WhosOnRow[] | null
  tasks: TaskRowView[] | null
  tasksFailed: boolean
  waiting: WaitingItem[]
  upNext: typeof UPNEXT
  customise: boolean
  quick: typeof QA_ADMIN
}
const base: V = {
  admin: true, teamPanels: true, operative: false, showDaily: true, showWeekly: true, showBook: true, bannerCount: 0,
  onboarding: false, taskLimit: 0, tiles: tiles('admin'), counts: { booked: 8, unbooked: 0, onLeave: 0 }, loadingFigures: false,
  whosOn: WHO.slice(0, 6), tasks: [], tasksFailed: false, waiting: [], upNext: UPNEXT, customise: false, quick: QA_ADMIN,
}
const VARIANTS: Record<string, V> = {
  admin: base,
  busy: { ...base, taskLimit: 5, bannerCount: 2, tiles: tiles('busy'), counts: { booked: 6, unbooked: 2, onLeave: 1 }, whosOn: WHO, tasks: TASKS, waiting: WAITING, customise: true },
  manager: { ...base, admin: false, teamPanels: false, showWeekly: false, bannerCount: 2, tiles: tiles('manager'), tasks: TASKS.slice(0, 2), waiting: WAITING.slice(0, 1) },
  managernone: { ...base, admin: false, teamPanels: false, showWeekly: false, bannerCount: 0, tiles: tiles('manager'), tasks: TASKS.slice(0, 2), waiting: [] },
  operative: { ...base, admin: false, teamPanels: false, operative: true, showDaily: false, showWeekly: false, showBook: false, bannerCount: null, tiles: tiles('operative'), tasks: [], quick: QA_OP },
  opmode: { ...base, teamPanels: false, operative: true, showDaily: false, showWeekly: false, showBook: false, bannerCount: null, taskLimit: 1, tiles: tiles('operative'), tasks: TASKS.slice(0, 1), quick: QA_OP },
  states: { ...base, onboarding: true, tiles: tiles('loading'), counts: null, loadingFigures: true, whosOn: null, tasks: null, tasksFailed: true, upNext: [] },
  empty: { ...base, whosOn: [], tasks: null, upNext: [], counts: { booked: 0, unbooked: 0, onLeave: 0 } },
}
const v = VARIANTS[variant] ?? base
const checklist = onboardingChecklist({}, { people: 0, pendingInvites: 0, jobs: 0, complianceDocuments: null })

function Home() {
  const [customise, setCustomise] = useState(v.customise)
  const [hint, setHint] = useState(true)
  const { admin, teamPanels, operative, showDaily, showWeekly, showBook } = v
  const taskLimitProjects = Array.from({ length: v.taskLimit }, (_, i) => ({ id: `p${i}`, jobNumber: `C64${i}` }))
  const onboarding = v.onboarding ? checklist : null
  const banner = v.bannerCount != null ? <UnbookedBanner count={v.bannerCount} standalone={!teamPanels} /> : null
  const statTiles = v.tiles
  const quickActions = v.quick
  const waitingItems = v.waiting
  const upNext = v.upNext
  const orgId = 'org1'
  const user = { id: 'u1' }
  const hoursLabel = v.loadingFigures ? 'Overtime' : 'Overtime 1.5×'
  return (
    // ---- Copied from HomeScreen.tsx `return (` (handlers replaced by recorders) ----
    <div className="dash-home">
      <HomeHeader
        greeting="Hi, Farnie"
        dateLine="Friday 11 Dec"
        subtitle="3 active projects"
        onCustomise={admin ? click('header:customise') : undefined}
        onDailyOverview={showDaily ? click('header:daily') : undefined}
        onWeeklyReport={showWeekly ? click('header:weekly') : undefined}
        onBookLabour={showBook ? click('header:book') : undefined}
      />

      {onboarding ? (
        <div className="dash-row single">
          <GettingStartedCard checklist={onboarding} organizationId={orgId} userId={user.id} />
        </div>
      ) : null}

      {admin && taskLimitProjects.length > 0 ? (
        <div className="dash-alert" role="alert">
          <ExclamationTriangleIcon aria-hidden />
          <div>
            <b>Task limit reached</b>
            {taskLimitProjects.slice(0, 3).map((p) => (
              <p key={p.id}>{p.jobNumber}: Delete first 50 completed tasks to clear some space</p>
            ))}
            {taskLimitProjects.length > 3 ? (
              <p>
                And {taskLimitProjects.length - 3} more project{taskLimitProjects.length - 3 === 1 ? '' : 's'}...
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {teamPanels ? (
        <div className="dash-row">
          <LabourSummaryCard
            activeProjects={v.loadingFigures ? '…' : '3'}
            hoursBooked={v.loadingFigures ? '…' : '64h'}
            overtimeHours={v.loadingFigures ? '…' : '0h'}
            overtimeLabel={hoursLabel}
            counts={v.counts}
            banner={banner}
          />
          <div className="dash-col">
            <HomeStatStrip tiles={statTiles} />
            <WhosOnTodayCard rows={v.whosOn} />
          </div>
        </div>
      ) : (
        <div className="dash-col">
          <HomeStatStrip tiles={statTiles} />
          {banner}
        </div>
      )}

      {teamPanels ? (
        <div className="dash-row single">
          <section className="dash-card dash-map" aria-labelledby="home-site-map-title" data-harness="site-map-outer">
            <div className="dash-ch wrap">
              <h2 id="home-site-map-title">Site map</h2>
              <span className="sitemap-legend">
                <span><i className="sitemap-dot" aria-hidden />Project</span>
                <span><i className="sitemap-dot" data-kind="smallWork" aria-hidden />Small works</span>
              </span>
              <a href="/dashboard/site-map" className="dash-link">Open full map</a>
            </div>
            <div className="sitemap-canvas" style={{ height: 260 }} />
          </section>
        </div>
      ) : null}

      <div className={waitingItems.length > 0 ? 'dash-row' : 'dash-row single'}>
        <TasksToDoCard
          pending={v.tasks == null ? '…' : String(v.tasks.length)}
          rows={v.tasks}
          total={v.tasks?.length ?? 0}
          failed={v.tasksFailed ? { message: 'Some tasks could not be loaded.', onRetry: click('tasks:retry') } : null}
        />
        <WaitingForYouCard items={waitingItems} />
      </div>

      <div className="dash-row bottom">
        <QuickActionsCard
          actions={quickActions.map((action) => ({ ...action, removable: true }))}
          customise={customise}
          showHint={hint}
          onToggleCustomise={() => {
            w.__CLICKS__.push('qa:toggle')
            setCustomise((x) => !x)
          }}
          onDismissHint={() => {
            w.__CLICKS__.push('qa:hint-ok')
            setHint(false)
          }}
          onRemove={(id) => w.__CLICKS__.push(`qa:remove:${id}`)}
          onAdd={click('qa:add')}
        />
        <UpNextCard sections={upNext} showMaintenance={!operative} />
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <div id="harness-page" style={{ padding: 24, maxWidth: 1480 }}>
    <Home />
  </div>
)
