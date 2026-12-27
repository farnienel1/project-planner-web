/**
 * iOS parity source: Views/ProjectDeadlinesView.swift, Views/DLScreens.swift
 * Spec: docs/ios-parity/IOS_APP_BLUEPRINT.md §6.24
 */
'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FlagIcon } from '@heroicons/react/24/solid'
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import { useAuthStore } from '@/lib/stores/authStore'
import { useBookingStore } from '@/lib/stores/bookingStore'
import { useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore, useSiteAuditStore } from '@/lib/stores/siteAuditStore'
import { useTaskStore } from '@/lib/stores/taskStore'
import { useDeadlineStore } from '@/lib/stores/deadlineStore'
import {
  DEADLINE_ALL_LOCATIONS,
  DEADLINE_ALL_TRADES,
  DEADLINE_EVERYONE,
  DEADLINE_GROUPINGS,
  DEADLINE_LIST_COPY,
  DEADLINE_SORTS,
  canManageDeadlines,
  deadlineList,
  normalizeDocumentId,
  personIdSet,
  deadlinePeopleForJob,
  personSignatureName,
  scopedDeadlines,
} from '@/lib/canonical'
import type { DeadlineCard, DeadlineGrouping, DeadlineSort, DeadlineTabKey, DeadlineTimeline } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import { healthSafetyFilePath, uploadFile } from '@/lib/firebase/storageUtils'
import { prepareClientUpload } from '@/lib/security/stripPhotoLocation'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { DeadlineChangedError, type DeadlineEdit } from '@/lib/deadlines/deadlineSaver'
import { deadlineToDocument } from '@/lib/deadlines/document'
import { notifyNewDeadlineAssignees, saveDeadlineReminderRows } from '@/lib/deadlines/notify'
import { pressedDeadline, projectNotificationName, rescheduleDeadline, withFileAttached } from '@/lib/deadlines/logic'
import type { Deadline } from '@/lib/deadlines/types'
import type { Project, User } from '@/types'
import { DetailSheet, EditorSheet, ProgressBar, ProgressRing, RescheduleSheet } from '@/components/projects/features/deadlines/DeadlinePanels'
import '@/app/pages-ui.css'
import '@/app/tasks-ui.css'
import '@/app/deadlines-ui.css'

type Mode = 'list' | 'timeline'

export function ProjectDeadlinesSection({ project, isSmallWorks }: { project: Project; isSmallWorks: boolean }) {
  const { organization, user } = useAuthStore()
  const { users, claimedEmails, loadUsers } = useOrgUserStore()
  const { bookings, loadBookings } = useBookingStore()
  const { managerSiteBookings, loadManagerSiteBookings } = useManagerScheduleStore()
  const { operatives, managers, loadOperatives, loadManagers } = useOperativeStore()
  const { tasks, loadTasks } = useTaskStore()
  const { audits, loadAudits } = useSiteAuditStore()
  const { items, loaded, error, load, save } = useDeadlineStore()
  const [now] = useState(() => new Date())
  const [mode, setMode] = useState<Mode>('list')
  const [filter, setFilter] = useState<DeadlineTabKey>('all')
  const [grouping, setGrouping] = useState<DeadlineGrouping>('date')
  const [search, setSearch] = useState('')
  const [tradeFilter, setTradeFilter] = useState(DEADLINE_ALL_TRADES)
  const [locationFilter, setLocationFilter] = useState(DEADLINE_ALL_LOCATIONS)
  const [responsibleFilter, setResponsibleFilter] = useState(DEADLINE_EVERYONE)
  const [criticalOnly, setCriticalOnly] = useState(false)
  const [sort, setSort] = useState<DeadlineSort>('due')
  const [showCompleted, setShowCompleted] = useState(true)
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<Deadline | 'new' | null>(null)
  const [rescheduleId, setRescheduleId] = useState<string | null>(null)
  const [banner, setBanner] = useState<string | null>(null)
  const uploaded = useRef<{ file: File; url: string } | null>(null)

  const canManage = canManageDeadlines(user)
  const contextKind = isSmallWorks ? 'Small Work' : 'Project'
  const authorName = user ? personSignatureName(user) : 'Unknown'

  useEffect(() => {
    if (!organization?.id) return
    load(organization.id, project.id, isSmallWorks)
    loadUsers(organization.id)
    loadBookings(organization.id, { fullHistory: true })
    loadManagerSiteBookings(organization.id, { fullHistory: true })
    loadOperatives(organization.id)
    loadManagers(organization.id)
    loadTasks(organization.id)
    loadAudits(organization.id)
    // Rulebook 1.9.0 §1: the deadline programme is live while this section is open.
    return () => useDeadlineStore.getState().stopListening()
  }, [
    organization?.id,
    project.id,
    isSmallWorks,
    load,
    loadUsers,
    loadBookings,
    loadManagerSiteBookings,
    loadOperatives,
    loadManagers,
    loadTasks,
    loadAudits,
  ])

  // Rulebook §8 `personIdSet`: a person's deadlines under every id they go by (a ghost given app access keeps the
  // deadlines filed under the ghost id, which accepting puts on `formerUserIds`).
  const roster = useMemo(() => rulebookRoster(users), [users])
  const myIds = useMemo(() => (user ? personIdSet(rulebookPerson(user, users), roster) : []), [user, users, roster])
  const scoped = useMemo(() => scopedDeadlines({ deadlines: items, viewer: user, viewerIds: myIds }), [items, user, myIds])
  const documents = useMemo(() => scoped.map(deadlineToDocument), [scoped])
  const timeZone = organizationZoneOr()
  // Rulebook §23 `deadlineList`: the tabs and summary read every deadline the viewer sees, never the filters.
  const list = useMemo(
    () =>
      deadlineList({
        items: documents,
        tab: filter,
        search,
        trade: tradeFilter,
        location: locationFilter,
        responsible: responsibleFilter,
        criticalOnly,
        sort,
        grouping,
        canManage,
        contextKind,
        roster,
        nowMs: now.getTime(),
        timeZone,
      }),
    [documents, filter, search, tradeFilter, locationFilter, responsibleFilter, criticalOnly, sort, grouping, canManage, contextKind, roster, now, timeZone]
  )
  // `deadlinePeopleForJob`: everybody active, those on this job first; people who have not joined yet and ghost
  // operatives included (owner 25 Nov). Who is told about it stays `deadlineAssignedRecipients` (rulebook §13).
  const people = useMemo(
    () =>
      deadlinePeopleForJob({
        jobId: project.id,
        users,
        claimedEmails,
        operatives,
        managers,
        bookings,
        managerSiteBookings,
        tasks,
      }),
    [project.id, users, claimedEmails, operatives, managers, bookings, managerSiteBookings, tasks]
  )
  const jobAudits = useMemo(
    () =>
      audits.filter(
        (audit) => normalizeDocumentId(audit.projectId) === normalizeDocumentId(project.id) && (canManage || audit.visibleToOperatives)
      ),
    [audits, project.id, canManage]
  )
  const openItem = items.find((item) => item.id === openId) || null
  const rescheduleItem = items.find((item) => item.id === rescheduleId) || null
  const clearFilters = () => {
    setSearch('')
    setTradeFilter(DEADLINE_ALL_TRADES)
    setLocationFilter(DEADLINE_ALL_LOCATIONS)
    setResponsibleFilter(DEADLINE_EVERYONE)
    setCriticalOnly(false)
  }

  async function persist(edit: DeadlineEdit): Promise<Deadline | null> {
    if (!organization?.id) return null
    const saved = await save(organization.id, project.id, isSmallWorks, edit)
    void notifyNewDeadlineAssignees({
      organizationId: organization.id,
      previous: edit.opened,
      current: saved,
      projectName: projectNotificationName(project.siteName, project.jobNumber),
      createdBy: authorName,
      actorUserId: user?.id ?? null,
      users,
    }).catch(() => {})
    void saveDeadlineReminderRows({
      organizationId: organization.id,
      previous: edit.opened,
      deadline: saved,
      projectName: projectNotificationName(project.siteName, project.jobNumber),
      timeZone,
      actor: user,
      users,
      operatives,
    }).catch(() => {})
    return saved
  }

  const uploadedURL = (file: File) => (uploaded.current?.file === file ? uploaded.current.url : null)

  /** The file's address in Storage. Trying the same file again after a save that failed does not upload it twice. */
  async function uploadedUrl(organizationId: string, file: File): Promise<string> {
    const before = uploadedURL(file)
    if (before) return before
    try {
      setBanner('Uploading the attachment…')
      const prepared = await prepareClientUpload(file, 'work')
      if (prepared.error) throw new Error(prepared.error)
      const path = healthSafetyFilePath(organizationId, project.id, 'deadlines', prepared.file.name)
      const url = await uploadFile(path, prepared.file, prepared.file.type)
      uploaded.current = { file, url }
      setBanner(null)
      return url
    } catch (err: unknown) {
      const message = deadlineErrorText(err, 'The file could not be attached, so the deadline was not saved.')
      setBanner(message)
      throw new Error(message)
    }
  }

  /** Saves the New / Edit form. After a refusal the form is on the newer copy, so saving again can work. */
  async function commit(edit: DeadlineEdit, file: File | null) {
    if (!organization?.id || !user) throw new Error('Sign in again, then add the deadline.')
    setBanner(null)
    if (!useDeadlineStore.getState().loaded) await load(organization.id, project.id, isSmallWorks)
    const url = file ? await uploadedUrl(organization.id, file) : null
    const at = new Date()
    const form = edit.opened ?? 'new'
    // The save reads the stored list itself, so a slow upload never writes the list from before it.
    if (!useDeadlineStore.getState().loaded) await load(organization.id, project.id, isSmallWorks)
    try {
      const saved = await persist({
        ...edit,
        change: (from) => {
          const next = { ...edit.change(from), projectId: project.id, contextKind }
          if (!next.createdByUserId) next.createdByUserId = user.id
          return file && url && from?.fileURL !== url ? withFileAttached(next, file.name, url, authorName, at) : next
        },
      })
      if (file && !saved?.fileURL) throw new Error('The file uploaded but was not saved on the deadline. Try saving it again.')
      setBanner(null)
      setEditing((now) => (now === form ? null : now))
    } catch (err: unknown) {
      const message = deadlineErrorText(err, 'Could not save the deadline.')
      setBanner(message)
      if (err instanceof DeadlineChangedError) {
        const { current } = err
        if (current) setEditing((now) => (now === form ? current : now))
        throw err
      }
      throw new Error(message)
    }
  }

  /** A change made with one press on an open deadline. */
  async function mutate(opened: Deadline, change: (from: Deadline) => Deadline) {
    setBanner(null)
    try {
      await persist({ id: opened.id, opened, change: (from) => change(from ?? opened) })
    } catch (err: unknown) {
      setBanner(err instanceof Error ? err.message : 'Could not save the deadline.')
    }
  }

  const summaryParts = list.summary.split(' · ')

  return (
    <div className="tk-page dl-page">
      <header className="tk-head">
        <div className="flex min-w-0 items-start gap-3">
          <span className="badge-ico" data-hue="red">
            <FlagIcon className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h1>Deadlines</h1>
            {scoped.length > 0 ? (
              <p className="dl-summary">
                <b>{summaryParts[0]}</b>
                {summaryParts[1] ? (
                  <>
                    {' · '}
                    <b>{summaryParts[1]}</b>
                  </>
                ) : null}
                {summaryParts.slice(2).map((part) => ` · ${part}`)}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <div className="tk-seg" role="group" aria-label="View">
            <button type="button" aria-pressed={mode === 'list'} onClick={() => setMode('list')}>
              List
            </button>
            <button type="button" aria-pressed={mode === 'timeline'} onClick={() => setMode('timeline')}>
              Timeline
            </button>
          </div>
          {canManage ? (
            <button type="button" className="tk-btn primary" onClick={() => setEditing('new')}>
              {DEADLINE_LIST_COPY.addDeadline}
            </button>
          ) : null}
        </div>
      </header>

      {!loaded && !error ? <p className="text-sm text-(--ink3)">Loading deadlines…</p> : null}
      {banner || error ? <p className="text-sm font-semibold text-(--red)">{banner || error}</p> : null}
      {error && !loaded && organization?.id ? (
        <button type="button" className="tk-btn sm" onClick={() => void load(organization.id, project.id, isSmallWorks)}>
          Try again
        </button>
      ) : null}

      <div className="tk-tabs" role="tablist" aria-label="Deadline lists">
        {list.tabs.map((tab) => (
          <button key={tab.key} type="button" role="tab" className="tk-tab" aria-selected={filter === tab.key} onClick={() => setFilter(tab.key)}>
            {tab.label}
            <span
              className={`n${tab.key === 'overdue' && tab.count > 0 ? ' red' : ''}${
                tab.key === 'behindPace' && tab.count > 0 ? ' amber' : ''
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      <div className="tk-toolbar">
        <label className="tk-search">
          <MagnifyingGlassIcon aria-hidden />
          <input
            placeholder={DEADLINE_LIST_COPY.searchPlaceholder}
            aria-label="Search deadlines"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="tk-sort">
          <span>Trade</span>
          <select className="tk-select" aria-label="Trade" value={list.tradeValue} onChange={(event) => setTradeFilter(event.target.value)}>
            {list.tradeOptions.map((trade) => (
              <option key={trade} value={trade}>
                {trade}
              </option>
            ))}
          </select>
        </label>
        <label className="tk-sort">
          <span>Location</span>
          <select className="tk-select" aria-label="Location" value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)}>
            {list.locationOptions.map((floor) => (
              <option key={floor} value={floor}>
                {floor}
              </option>
            ))}
          </select>
        </label>
        <label className="tk-sort">
          <span>Responsible</span>
          <select
            className="tk-select"
            aria-label="Responsible"
            value={list.responsibleValue}
            onChange={(event) => setResponsibleFilter(event.target.value)}
          >
            {list.responsibleOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="tk-sort dl-check">
          <input type="checkbox" checked={criticalOnly} onChange={(event) => setCriticalOnly(event.target.checked)} />
          <span>{DEADLINE_LIST_COPY.criticalOnly}</span>
        </label>
        <select className="tk-select" aria-label="Group deadlines" value={grouping} onChange={(event) => setGrouping(event.target.value as DeadlineGrouping)}>
          {DEADLINE_GROUPINGS.map((option) => (
            <option key={option.key} value={option.key}>
              Group: {option.label}
            </option>
          ))}
        </select>
        <label className="tk-sort">
          <span>Sort</span>
          <select className="tk-select" aria-label="Sort" value={sort} onChange={(event) => setSort(event.target.value as DeadlineSort)}>
            {DEADLINE_SORTS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!loaded && items.length === 0 ? null : mode === 'timeline' ? (
        <Timeline timeline={list.timeline} onOpen={setOpenId} />
      ) : list.empty ? (
        <div className="tk-empty">
          <h3>{list.empty.title}</h3>
          <p>{list.empty.message}</p>
          {list.empty.action === 'clearFilters' ? (
            <button type="button" className="tk-btn mt-4" onClick={clearFilters}>
              {list.empty.actionLabel}
            </button>
          ) : list.empty.action === 'add' ? (
            <button type="button" className="tk-btn primary mt-4" onClick={() => setEditing('new')}>
              {list.empty.actionLabel}
            </button>
          ) : null}
        </div>
      ) : (
        list.groups.map((group) => {
          const collapsed = group.canCollapse && !showCompleted
          return (
            <section key={group.id} className="tk-group">
              <h3 className="dl-group-h" data-dl-tone={group.tone ?? undefined}>
                {group.title}
                <span className="count">{group.rows.length}</span>
                <span className="grow" />
                {group.canCollapse ? (
                  <button type="button" aria-expanded={!collapsed} onClick={() => setShowCompleted(!showCompleted)}>
                    {collapsed ? DEADLINE_LIST_COPY.showCompleted : DEADLINE_LIST_COPY.hideCompleted}
                  </button>
                ) : null}
              </h3>
              {collapsed
                ? null
                : group.rows.map((row) => (
                    <DeadlineRow
                      key={row.id}
                      row={row}
                      showLocation={group.showFloors}
                      canManage={canManage}
                      onOpen={() => setOpenId(row.id)}
                    />
                  ))}
            </section>
          )
        })
      )}

      {openItem ? (
        <DetailSheet
          item={openItem}
          items={items}
          projectLabel={projectNotificationName(project.siteName, project.jobNumber) || contextKind}
          now={now}
          canManage={canManage}
          audits={jobAudits}
          onClose={() => setOpenId(null)}
          onEdit={() => setEditing(openItem)}
          onReschedule={() => setRescheduleId(openItem.id)}
          onOpen={setOpenId}
          onProgress={(progress) => void mutate(openItem, pressedDeadline({ progress }, authorName, new Date()))}
          onComplete={() => void mutate(openItem, pressedDeadline('complete', authorName, new Date()))}
          onReopen={() => void mutate(openItem, pressedDeadline('reopen', authorName, new Date()))}
        />
      ) : null}
      {editing ? (
        <EditorSheet
          existing={editing === 'new' ? null : editing}
          contextKind={contextKind}
          people={people}
          audits={jobAudits}
          authorName={authorName}
          uploadedURL={uploadedURL}
          onClose={() => setEditing(null)}
          onSave={commit}
        />
      ) : null}
      {rescheduleItem ? (
        <RescheduleSheet
          item={rescheduleItem}
          items={items}
          onClose={() => setRescheduleId(null)}
          onSave={(date, reason) => {
            const at = new Date()
            const moved = (from: Deadline) => rescheduleDeadline(from, date, reason, authorName, at)
            if (!moved(rescheduleItem)) return
            setRescheduleId(null)
            void mutate(rescheduleItem, (from) => moved(from) ?? from)
          }}
        />
      ) : null}
    </div>
  )
}

/** The real reason a save failed (Firebase code included), never a generic line alone. */
function deadlineErrorText(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message.trim() : ''
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code || '') : ''
  if (!message) return code ? `${fallback} (${code})` : fallback
  return code && !message.includes(code) ? `${message} (${code})` : message
}

function DeadlineRow({
  row,
  showLocation,
  canManage,
  onOpen,
}: {
  row: DeadlineCard
  showLocation: boolean
  canManage: boolean
  onOpen: () => void
}) {
  const { view, done } = row
  return (
    <div
      className={`dl-row${done ? ' done' : ''}`}
      data-edge={row.edge ?? undefined}
      data-dl-tone={view.tone}
      role="button"
      tabIndex={0}
      aria-label={`${row.title}, ${view.statusLabel}, ${view.dueText}`}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
    >
      <ProgressRing view={view} />
      <div className="min-w-0">
        <div className="title">{row.title}</div>
        <div className="tags">
          {row.critical ? <span className="dl-tag critical">{DEADLINE_LIST_COPY.criticalPath}</span> : null}
          {view.status === 'blocked' ? <span className="dl-status">Blocked</span> : null}
          {showLocation
            ? row.floors.map((floor) => (
                <span key={floor} className="dl-tag">
                  {floor}
                </span>
              ))
            : null}
          {row.trade ? <span className="dl-tag">{row.trade}</span> : null}
          {row.movedText ? <span className="dl-tag">{row.movedText}</span> : null}
        </div>
        {row.blockedReason ? <p className="mt-1 text-[13px] text-(--ink2)">{row.blockedReason}</p> : null}
      </div>
      <div className="bar-cell">
        <ProgressBar view={view} />
      </div>
      <div className="due">
        <b>{view.dueText}</b>
        <span>{row.dayText}</span>
      </div>
      <div className="people tk-avatars">
        {row.initials.map((letters, index) => (
          <span key={`${letters}-${index}`} className="tk-avatar">
            {letters}
          </span>
        ))}
      </div>
      {canManage && !done ? (
        <button
          type="button"
          className="tk-btn sm"
          onClick={(event) => {
            event.stopPropagation()
            onOpen()
          }}
        >
          Update
        </button>
      ) : (
        <span />
      )}
    </div>
  )
}

function Timeline({ timeline, onOpen }: { timeline: DeadlineTimeline; onOpen: (id: string) => void }) {
  const percent = (days: number) => `${(days / timeline.days) * 100}%`
  if (timeline.empty) {
    return (
      <div className="tk-empty">
        <h3>{timeline.empty.title}</h3>
        <p>{timeline.empty.message}</p>
      </div>
    )
  }
  return (
    <section>
      <div className="dl-tl">
        <div className="dl-tl-today" style={{ left: `calc(12px + (100% - 24px) * ${timeline.todayAt / timeline.days})` }} aria-hidden>
          <span>{DEADLINE_LIST_COPY.timelineToday}</span>
        </div>
        <div className="dl-tl-head" aria-hidden>
          {timeline.weeks.map((week) => (
            <span key={week} style={{ width: percent(7) }}>
              {week}
            </span>
          ))}
        </div>
        {timeline.rows.map((row) => (
          <button
            key={row.id}
            type="button"
            className="dl-tl-row"
            data-dl-tone={row.view.tone}
            aria-label={`${row.title}, ${row.view.progressPercent}% complete, due ${row.dueDayText}, ${row.view.statusLabel}`}
            onClick={() => onOpen(row.id)}
          >
            <span className="dl-tl-label">
              {row.critical ? <FlagIcon className="h-3 w-3 text-(--red)" aria-label={DEADLINE_LIST_COPY.criticalPath} /> : null}
              <span className="min-w-0 truncate">{row.title}</span>
              <span className="when">{row.whenText}</span>
            </span>
            <span className="dl-tl-track">
              {row.bar ? (
                <span className="dl-tl-bar" style={{ left: percent(row.bar.from), width: percent(row.bar.days) }}>
                  <span className="done" style={{ width: `${row.view.progressPercent}%` }} />
                </span>
              ) : null}
              {row.dueAt != null ? <span className="dl-tl-due" style={{ left: percent(row.dueAt) }} /> : null}
            </span>
          </button>
        ))}
      </div>
      <p className="dl-tl-note">{DEADLINE_LIST_COPY.timelineNote}</p>
    </section>
  )
}
