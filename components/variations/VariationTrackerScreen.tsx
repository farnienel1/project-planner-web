'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import '@/app/pages-ui.css'
import '@/app/vo-tracker-ui.css'
import { VariationStatusButtons } from './VariationStatusButtons'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useOrganizationCurrency, useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import {
  VARIATION_LIST_FILTERS,
  parentDisplayName,
  TRACKER_ADDED_DESCRIPTION,
  variationMatchesListFilter,
  type Variation,
  type VariationListFilter,
  type VariationStatus,
  type VariationTracker,
} from '@/lib/variations/variationModel'
import { assignedManagerIds, canSeeVariationCostsFor, canUseVariationTracker } from '@/lib/variations/variationAccess'
import {
  VariationsChangedError,
  applyVariationOrder,
  createVariation,
  disableTracker,
  enableTracker,
  setTrackerOrderLock,
  setVariationStatus,
  softDeleteVariation,
  subscribeParentVariations,
  subscribeVariationTracker,
  updateVariation,
  variationCopyWarning,
  variationRecipientIds,
} from '@/lib/variations/variationStorage'
import {
  VARIATION_PINNED_MESSAGE,
  VARIATION_REOPEN_BUTTON_LABEL,
  formatMoney,
  variationDateText,
  variationIsPinned,
  variationListTotals,
  variationPinnedMoveText,
  variationPreviousNumbers,
  variationRenumberFailedMessage,
  variationRenumberSavedMessage,
  variationReopenedMessage,
  variationRenumberPlan,
  variationTrackerOrder,
  variationTotals,
} from '@/lib/canonical'
import type { Project } from '@/types'
import {
  trackerEdgeScrollDelta,
  trackerRowMovable,
  trackerTouchDragEnd,
  trackerTouchDragMove,
  trackerTouchDragStart,
  trackerOrderAfterMove,
  type TrackerTouchDrag,
} from '@/lib/variations/variationTrackerDrag'

const TH = { padding: '10px 10px', fontWeight: 600 } as const
const TD = { padding: '12px 10px', verticalAlign: 'top' } as const

/** The items in words: only the kinds there are ("2 materials", "1 subcontractor", "3 files"), else "No items yet". */
function trackerItemsLines(t: { materialsCount: number; customCount: number; subcontractorCount: number; evidenceCount: number }): string[] {
  const n = (count: number, one: string, many: string) => (count > 0 ? `${count} ${count === 1 ? one : many}` : null)
  const lines = [
    n(t.materialsCount, 'material', 'materials'),
    n(t.customCount, 'custom item', 'custom items'),
    n(t.subcontractorCount, 'subcontractor', 'subcontractors'),
    n(t.evidenceCount, 'file', 'files'),
  ].filter((line): line is string => Boolean(line))
  return lines.length ? lines : ['No items yet']
}

const NOTES = [
  'Every variation on the job is here, in its current order. Turning the tracker on renumbered nothing.',
  'Drag an open variation to change the order. The numbers update as you drag and are saved when you drop.',
  'Submitted and closed variations are pinned. The client has seen those numbers, so they keep them and cannot be moved. They can still be removed.',
  'Every renumber is recorded on the variation ("was VO-003") and shows in the Excel export.',
  'A number is never reused: a removed variation retires its number, and the others do not close the gap.',
  "Add what site doesn't know about. It shows up in their app as open, with no hours, ready to be filled in.",
]

const STATUS_HUE: Record<VariationStatus, string> = { open: 'warn', submitted: 'green', closed: 'lib' }

function personName(user: { firstName?: string; surname?: string; email?: string } | null | undefined): string {
  if (!user) return 'Someone'
  return `${user.firstName || ''} ${user.surname || ''}`.trim() || user.email || 'Someone'
}

/**
 * The VO tracker (rulebook 1.52.0, owner decisions 15 Nov): a full-screen register for one job. Admins and the job's
 * managers (`canRenumberVariations`) drag open variations into a new order; the numbers follow live
 * (`variationRenumberPlan`, the same plan the save uses) and are written on drop in one transaction that refuses when
 * the variations changed meanwhile (`variationRenumberConflict`). Submitted and Closed are pinned. Heading, status and
 * description are edited in place; line items open the variation editor.
 */
export function VariationTrackerScreen({
  project,
  parentType,
}: {
  project: Project
  parentType: 'project' | 'smallWork'
}) {
  const { user, organization } = useAuthStore()
  const { users, loadUsers } = useOrgUserStore()
  const { managers, loadManagers } = useOperativeStore()
  const timeZone = useOrganizationTimeZone()
  const currency = useOrganizationCurrency()
  const [rows, setRows] = useState<Variation[]>([])
  const [tracker, setTracker] = useState<VariationTracker | null>(null)
  const [order, setOrder] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [filter, setFilter] = useState<VariationListFilter>('all')
  const [heading, setHeading] = useState('')
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'warn' | 'locked'; reload?: boolean; reopenId?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const baseRows = useRef<Variation[] | null>(null)
  const dragging = useRef<string | null>(null)
  // Touch and pen drag (the browser's own drag and drop is mouse only). The state lives in a ref and the listeners on
  // `window`, so lifting the finger always ends the drag even after React has moved the row (review of #420).
  const pointerDrag = useRef<TrackerTouchDrag | null>(null)
  const stopPointerDrag = useRef<(() => void) | null>(null)
  const tableRef = useRef<HTMLTableElement | null>(null)
  // The latest save, for the window listeners (they outlive the render that started the drag).
  const saveRef = useRef<((order: string[]) => Promise<void>) | null>(null)
  useEffect(() => () => stopPointerDrag.current?.(), [])
  const allowed = canUseVariationTracker(user, project, managers)
  const showCost = canSeeVariationCostsFor(user)
  const base = parentType === 'smallWork' ? `/dashboard/small-works/${project.id}/variations` : `/dashboard/projects/${project.id}/variations`
  const actor = user ? { uid: user.id, name: personName(user) } : null

  useEffect(() => {
    if (!organization?.id) return
    loadUsers(organization.id)
    loadManagers(organization.id)
  }, [organization?.id, loadUsers, loadManagers])

  useEffect(() => {
    if (!allowed || !organization?.id) return
    const unsubRows = subscribeParentVariations(organization.id, project.id, setRows)
    const unsubTracker = subscribeVariationTracker(organization.id, project.id, setTracker)
    return () => {
      unsubRows()
      unsubTracker()
    }
  }, [allowed, organization?.id, project.id])

  const live = useMemo(() => rows.filter((row) => !row.isDeleted), [rows])
  // Rulebook 1.63.0 `variationTrackerOrder`: the same order `variationRenumberPlan` reads, so opening the tracker plans
  // no number change and a drop changes only what was moved.
  const storedOrder = useMemo(() => variationTrackerOrder(live), [live])
  const byId = useMemo(() => new Map(live.map((row) => [row.id, row])), [live])
  // The order on screen is the OPEN variations only: pinned ones keep their places (`variationRenumberPlan`).
  const openIds = order || storedOrder.filter((id) => !variationIsPinned(byId.get(id) ?? {}))
  // Rulebook 1.52.0 `variationRenumberPlan`: every stored variation of the job (deleted included, so their numbers
  // are never handed out again) and the open order on screen.
  const plan = useMemo(
    () => variationRenumberPlan({ rows, order: openIds, prefix: tracker?.prefix, padding: tracker?.padding }),
    [rows, openIds, tracker?.prefix, tracker?.padding]
  )
  const planById = useMemo(() => new Map(plan.rows.map((row) => [row.id, row])), [plan])
  const ordered = plan.rows.map((row) => byId.get(row.id)).filter((row): row is Variation => Boolean(row))
  const visible = ordered.filter((row) => variationMatchesListFilter(row.status, filter))
  const totals = variationListTotals(visible)
  const orderLocked = Boolean(tracker?.orderLocked)
  const canDrag = Boolean(tracker?.enabled) && !orderLocked && filter === 'all' && !busy

  // Moves an open variation to the place of another open one; a pinned row is never a target and never moves.
  const move = (fromId: string, toId: string) => {
    const next = trackerOrderAfterMove(openIds, fromId, toId)
    if (next) setOrder(next)
  }

  // Owner 23 Nov: trying to move a Submitted or Closed variation says why it cannot move, and how to reopen it
  // (rulebook 1.105.0 wording, as iOS). Everyone on the tracker has the status buttons, so Reopen is offered.
  // Reopen is offered only while rows can be dragged, so "Drag it to its new place" is true afterwards (review of #498).
  const showLocked = (row: Variation) =>
    setMessage({ text: variationPinnedMoveText(row, { mayReopen: true }), tone: 'locked', reopenId: canDrag ? row.id : undefined })

  // Reopen writes exactly what the status buttons write (`variationStatusWriteFields('open')`); the number is kept.
  // It reads the row as it is now (review of #498): a row removed or already open meanwhile is not written.
  const reopen = async (id: string) => {
    const row = byId.get(id)
    if (!row || !variationIsPinned(row)) {
      setMessage(null)
      return
    }
    if (!organization?.id || !actor) return
    setBusy(true)
    try {
      await setVariationStatus({ organizationId: organization.id, variation: row, status: 'open', actor })
      setMessage({ text: variationReopenedMessage(row.voNumber), tone: 'ok' })
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Could not change the status.', tone: 'warn' })
    } finally {
      setBusy(false)
    }
  }

  // Touch / pen: the row under the finger (`data-vo-id`), or null.
  const rowIdAt = (x: number, y: number): string | null => {
    const element = typeof document === 'undefined' ? null : document.elementFromPoint(x, y)
    const tr = element instanceof Element ? element.closest('tr[data-vo-id]') : null
    return tr?.getAttribute('data-vo-id') ?? null
  }

  const save = async (nextOrder: string[]) => {
    if (!organization?.id || !actor || !tracker) return
    const snapshot = baseRows.current ?? rows
    setBusy(true)
    try {
      const result = await applyVariationOrder({
        organizationId: organization.id,
        parentId: project.id,
        order: nextOrder,
        baseRows: snapshot,
        tracker,
        actor,
        // `receivesJobNotification` for this job's managers, then `excludeActor`.
        notifyUserIds: variationRecipientIds(users, actor.uid, assignedManagerIds(project)),
      })
      setMessage({
        text: variationRenumberSavedMessage(result.changed, result.copiesFailed.length > 0),
        tone: result.copiesFailed.length ? 'warn' : 'ok',
      })
    } catch (error) {
      console.error('[variations] tracker save failed', error)
      // `variationRenumberPlan` refused an order that would move a pinned variation (`VARIATION_PINNED_MESSAGE`).
      if (error instanceof Error && error.message === VARIATION_PINNED_MESSAGE) {
        setMessage({ text: VARIATION_PINNED_MESSAGE, tone: 'locked', reload: true })
        return
      }
      setMessage({
        text: error instanceof VariationsChangedError ? error.message : variationRenumberFailedMessage(error instanceof Error ? error.message : null),
        tone: 'warn',
      })
    } finally {
      setOrder(null)
      baseRows.current = null
      setBusy(false)
    }
  }

  // ↑ / ↓: swap with the next open variation (pinned rows keep their places).
  const moveBy = (id: string, delta: number) => {
    const current = [...openIds]
    const from = current.indexOf(id)
    const to = from + delta
    if (from < 0 || to < 0 || to >= current.length) return
    const [item] = current.splice(from, 1)
    current.splice(to, 0, item)
    baseRows.current = rows
    void save(current)
  }

  // Touch / pen: start a drag by the handle. Listeners on `window`, filtered by pointer id, removed on up / cancel /
  // unmount (no pointer capture, which is lost when React moves the row); an animation frame scrolls the page while
  // the finger is near the top or bottom edge.
  const startPointerDrag = (rowId: string, pointerId: number, clientX: number, clientY: number) => {
    stopPointerDrag.current?.()
    const state = trackerTouchDragStart(openIds, rowId, pointerId)
    if (!state) return
    pointerDrag.current = state
    baseRows.current = rows
    setDragId(rowId)
    let lastX = clientX
    let lastY = clientY
    let frame = 0
    const follow = (x: number, y: number) => {
      const current = pointerDrag.current
      if (!current) return
      const next = trackerTouchDragMove(current, rowIdAt(x, y))
      if (next !== current) {
        pointerDrag.current = next
        setOrder(next.order)
      }
    }
    const tick = () => {
      frame = 0
      if (!pointerDrag.current) return
      const scroller = scrollParentOf(tableRef.current)
      const box = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect()
      const delta = trackerEdgeScrollDelta(lastY, box.top, box.bottom)
      if (delta) {
        scroller.scrollBy(0, delta)
        follow(lastX, lastY)
        frame = window.requestAnimationFrame(tick)
      }
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      event.preventDefault()
      lastX = event.clientX
      lastY = event.clientY
      follow(lastX, lastY)
      if (!frame) frame = window.requestAnimationFrame(tick)
    }
    const finish = (save: boolean) => {
      const ended = pointerDrag.current
      stopPointerDrag.current?.()
      setDragId(null)
      const order = save ? trackerTouchDragEnd(ended) : null
      if (order && saveRef.current) {
        void saveRef.current(order)
      } else {
        setOrder(null)
        baseRows.current = null
      }
    }
    const onUp = (event: PointerEvent) => {
      if (event.pointerId === pointerId) finish(true)
    }
    const onCancel = (event: PointerEvent) => {
      if (event.pointerId === pointerId) finish(false)
    }
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    stopPointerDrag.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      if (frame) window.cancelAnimationFrame(frame)
      frame = 0
      pointerDrag.current = null
      stopPointerDrag.current = null
    }
  }

  const patch = async (row: Variation, changes: Partial<Pick<Variation, 'heading' | 'description'>>) => {
    if (!organization?.id || !user) return
    const next = { ...row, ...changes }
    if (next.heading === row.heading && next.description === row.description) return
    try {
      // Only the field edited here is written (`base` = the row as shown).
      const outcome = await updateVariation({ organizationId: organization.id, variation: next, actorUid: user.id, base: row })
      const warning = variationCopyWarning(outcome)
      setMessage({ text: warning || `${row.voNumber} saved.`, tone: warning ? 'warn' : 'ok' })
    } catch (error) {
      console.error('[variations] tracker edit failed', error)
      setMessage({ text: error instanceof Error ? error.message : 'Could not save.', tone: 'warn' })
    }
  }

  useEffect(() => {
    saveRef.current = save
  })

  if (!allowed) {
    return (
      <div className="empty card pad">
        <h3>VO tracker</h3>
        <p>The tracker is for admins and the managers of this job.</p>
        <Link href={base} className="btn sm">Back to variations</Link>
      </div>
    )
  }

  return (
    <div className="vt fixed inset-0 z-30 overflow-auto bg-(--pu-bg)" role="region" aria-label="VO tracker">
      <div className="vt-wrap">
        {/* VO tracker restyle (docs/design/vo-tracker-ui/, UI only): the navy band, as the other restyled pages. */}
        <section className="pu-band vt-band">
          <div className="vt-band-in">
            <div className="vt-band-top">
              <Link href={base} className="vt-back">← Back to variations</Link>
              <span className="vt-grow" />
              {/* The two checkboxes, drawn as switches (`appearance: none`); same checked, disabled and onChange. */}
              <label className="vt-switch">
                <input
                  type="checkbox"
                  checked={Boolean(tracker?.enabled)}
                  disabled={busy}
                  onChange={async (event) => {
                    if (!organization?.id || !user) return
                    if (event.target.checked) {
                      if (!window.confirm('Every existing variation will be pulled in, in its current order. Nothing will be renumbered.')) return
                      setBusy(true)
                      try {
                        await enableTracker({ organizationId: organization.id, parentId: project.id, parentType, actorUid: user.id })
                      } catch (error) {
                        setMessage({ text: error instanceof Error ? error.message : 'The tracker could not be turned on.', tone: 'warn' })
                      } finally {
                        setBusy(false)
                      }
                      return
                    }
                    await disableTracker(organization.id, project.id, parentType).catch((error: Error) => setMessage({ text: error.message, tone: 'warn' }))
                  }}
                />
                Tracker on
              </label>
              <label className="vt-switch vt-switch-lock" title="Stops every move and renumber on this job, for everyone, until unlocked">
                <input
                  type="checkbox"
                  checked={orderLocked}
                  disabled={busy || (!tracker?.enabled && !orderLocked)}
                  onChange={async (event) => {
                    if (!organization?.id || !actor) return
                    setBusy(true)
                    try {
                      await setTrackerOrderLock({ organizationId: organization.id, parentId: project.id, parentType, locked: event.target.checked, actor })
                    } catch (error) {
                      setMessage({ text: error instanceof Error ? error.message : 'The lock could not be changed.', tone: 'warn' })
                    } finally {
                      setBusy(false)
                    }
                  }}
                />
                <Icon name="lock" />
                Lock order
              </label>
            </div>
            <h1 className="vt-title">VO tracker</h1>
            <p className="pu-band-sub vt-band-sub">{parentDisplayName(project.jobNumber, project.siteName)}</p>
            <div className="vt-stats" aria-label="Totals">
              <div className="vt-stat"><b>{totals.count}</b><span>Variations</span></div>
              <div className="vt-stat"><b>{Math.round(totals.labourHours * 100) / 100}h</b><span>Labour hours</span></div>
              {showCost ? <div className="vt-stat"><b>{formatMoney(totals.costTotal, currency)}</b><span>Total cost</span></div> : null}
            </div>
          </div>
        </section>

        {!tracker?.enabled ? (
          <div className="empty card pad">
            <h3>Tracker is off</h3>
            <p>Variations keep the number they were given when raised. Turn the tracker on to reorder them. The rest of the app carries on unchanged.</p>
          </div>
        ) : null}

        {orderLocked ? (
          <div className="vt-banner vt-banner-amber" role="status">
            <Icon name="lock" />
            <div className="vt-banner-text">
              Order locked by {tracker?.orderLockedByName || 'someone'}
              {tracker?.orderLockedAt ? ` on ${variationDateText(tracker.orderLockedAt.getTime(), timeZone)}` : ''}. Nobody can move or renumber a
              variation until it is unlocked. Editing, status changes and removal still work.
            </div>
          </div>
        ) : null}

        <div className="vt-toolbar">
          <div className="seg vt-filter" role="tablist" aria-label="Filter by status">
            {VARIATION_LIST_FILTERS.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={filter === item.id} className={filter === item.id ? 'on' : ''} onClick={() => setFilter(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
          {/* The info icon is drawn by CSS only while the hint has text (`.vt-hint:empty` has none). */}
          <span className="vt-hint">
            {!tracker?.enabled
              ? ''
              : filter !== 'all'
                ? 'Show All to drag.'
                : orderLocked
                  ? 'Order locked.'
                  : busy
                    ? 'Saving…'
                    : 'Drag open variations, or use ↑ ↓. Saved on drop.'}
          </span>
        </div>

        {message?.tone === 'locked' ? (
          // The same amber banner as the order lock, with a pin icon (was the 📌 emoji). Buttons on the right.
          <div className="vt-banner vt-banner-amber" role="status">
            <Icon name="pin" />
            <div className="vt-banner-text">{message.text}</div>
            <div className="vt-banner-actions">
              {message.reload ? (
                <button type="button" className="btn sm ghost" onClick={() => window.location.reload()}>Reload</button>
              ) : null}
              {message.reopenId ? (
                <button type="button" className="btn sm" disabled={busy || !canDrag} onClick={() => void reopen(message.reopenId as string)}>
                  {VARIATION_REOPEN_BUTTON_LABEL}
                </button>
              ) : null}
              <button type="button" className="btn sm ghost" onClick={() => setMessage(null)}>OK</button>
            </div>
          </div>
        ) : message ? (
          // ok: green banner; warn: red banner with Reload. Same text, same condition for the button.
          <div role="status" className={message.tone === 'warn' ? 'vt-banner vt-banner-red' : 'vt-banner vt-banner-green'}>
            <Icon name={message.tone === 'warn' ? 'alert' : 'check'} />
            <div className="vt-banner-text">{message.text}</div>
            {message.tone === 'warn' ? (
              <div className="vt-banner-actions">
                <button type="button" className="btn sm ghost" onClick={() => window.location.reload()}>Reload</button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="card" style={{ overflowX: 'auto' }}>
          {/* Owner 6 Dec (UI only): table principles — text left / numbers right with headers aligned the same way,
              full text instead of scroll boxes, the widest column for the words, related columns side by side,
              one dates column, consistent padding and top alignment. */}
          <table ref={tableRef} className="w-full text-sm" style={{ borderCollapse: 'collapse', minWidth: showCost ? 1150 : 1040 }}>
            <colgroup>
              <col style={{ width: 96 }} />
              <col style={{ width: 96 }} />
              <col />
              <col style={{ width: 228 }} />
              <col style={{ width: 64 }} />
              {showCost ? <col style={{ width: 110 }} /> : null}
              <col style={{ width: 150 }} />
              <col style={{ width: 100 }} />
            </colgroup>
            <thead>
              <tr style={{ textAlign: 'left', color: 'var(--ink3)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <th style={TH} aria-label="Move" />
                <th style={TH}>VO</th>
                <th style={{ ...TH, minWidth: 300 }}>Heading and description</th>
                <th style={TH}>Status</th>
                <th style={{ ...TH, textAlign: 'right' }}>Hours</th>
                {showCost ? <th style={{ ...TH, textAlign: 'right' }}>Cost</th> : null}
                <th style={TH}>Dates</th>
                <th style={TH} aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {visible.map((row, index) => {
                const step = planById.get(row.id)
                const pinned = variationIsPinned(row)
                const t = variationTotals(row)
                const previous = variationPreviousNumbers(row)
                const draggable = trackerRowMovable(row, canDrag)
                return (
                  <tr
                    key={row.id}
                    data-vo-id={row.id}
                    draggable={draggable}
                    onDragStart={(event) => {
                      // A touch drag by the handle is already moving this row; never start a second, native drag.
                      if (pointerDrag.current) {
                        event.preventDefault()
                        return
                      }
                      if (!draggable) return
                      baseRows.current = rows
                      dragging.current = row.id
                      setDragId(row.id)
                      event.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragOver={(event) => {
                      if (!dragId || !canDrag) return
                      event.preventDefault()
                      if (!pinned) move(dragId, row.id)
                    }}
                    onDrop={(event) => {
                      event.preventDefault()
                      if (!dragging.current) return
                      dragging.current = null
                      setDragId(null)
                      void save(openIds)
                    }}
                    onDragEnd={() => {
                      // Dropped outside a row: the order on screen is still saved (the numbers already showed it).
                      if (!dragging.current) return
                      dragging.current = null
                      setDragId(null)
                      if (order) void save(order)
                    }}
                    style={{
                      borderTop: '1px solid var(--line)',
                      background: dragId === row.id ? 'var(--blue-t)' : pinned ? 'var(--soft)' : undefined,
                      opacity: dragId && dragId !== row.id ? 0.92 : 1,
                    }}
                  >
                    <td
                      style={TD}
                      // Owner 23 Nov: pressing on a pinned row's handle cell (mouse or finger) says it is locked.
                      onPointerDown={pinned && canDrag ? () => showLocked(row) : undefined}
                    >
                      {pinned ? (
                        <button
                          type="button"
                          className="btn sm ghost"
                          style={{ padding: '0 6px' }}
                          title={VARIATION_PINNED_MESSAGE}
                          aria-label={`${row.voNumber} is locked`}
                          onClick={() => showLocked(row)}
                        >
                          📌
                        </button>
                      ) : (
                        <span className="row" style={{ gap: 2 }}>
                          <span
                            aria-hidden
                            style={{
                              cursor: draggable ? 'grab' : 'default',
                              color: 'var(--ink3)',
                              fontSize: 18,
                              touchAction: draggable ? 'none' : undefined,
                              // A 44 × 44 touch target; the negative margin keeps the row height as before.
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              minWidth: 44,
                              minHeight: 44,
                              margin: '-10px -4px -10px -8px',
                            }}
                            onPointerDown={(event) => {
                              // Mouse uses the browser's drag and drop on the row; touch and pen drag by this handle.
                              if (event.pointerType === 'mouse' || !draggable) return
                              event.preventDefault()
                              startPointerDrag(row.id, event.pointerId, event.clientX, event.clientY)
                            }}
                          >
                            ⋮⋮
                          </span>
                          <button type="button" className="btn sm ghost" style={{ padding: '0 6px' }} disabled={!canDrag || openIds.indexOf(row.id) <= 0} aria-label={`Move ${row.voNumber} up`} onClick={() => moveBy(row.id, -1)}>↑</button>
                          <button type="button" className="btn sm ghost" style={{ padding: '0 6px' }} disabled={!canDrag || openIds.indexOf(row.id) === openIds.length - 1} aria-label={`Move ${row.voNumber} down`} onClick={() => moveBy(row.id, 1)}>↓</button>
                        </span>
                      )}
                    </td>
                    <td style={TD}>
                      <b className="tabular-nums">{step?.changed ? <s style={{ opacity: 0.6 }}>{row.voNumber}</s> : row.voNumber}</b>
                      {step?.changed ? <b className="tabular-nums" style={{ display: 'block', color: 'var(--warn)' }}>→ {step.to}</b> : null}
                      {previous.length ? <span className="xs muted" style={{ display: 'block' }}>was {previous.join(', ')}</span> : null}
                    </td>
                    <td style={{ ...TD, minWidth: 300 }}>
                      <InlineText
                        label={`Heading of ${row.voNumber}`}
                        value={row.heading}
                        onSave={(value) => (value.trim() ? patch(row, { heading: value.trim() }) : Promise.resolve())}
                        bold
                      />
                      <InlineText label={`Description of ${row.voNumber}`} value={row.description} multiline onSave={(value) => patch(row, { description: value.trim() })} />
                      {/* Items are a detail of the variation, read with its words (fewer columns; review of #499). */}
                      <span className="xs muted" style={{ display: 'block', marginTop: 4 }}>{trackerItemsLines(t).join(' · ')}</span>
                    </td>
                    <td style={TD}>
                      <VariationStatusButtons
                        label={`Status of ${row.voNumber}`}
                        value={row.status}
                        onChange={async (status) => {
                          if (!organization?.id || !actor) return
                          if (status === 'submitted' && !window.confirm('This variation has gone to the client. Its number will be pinned.')) return
                          try {
                            await setVariationStatus({ organizationId: organization.id, variation: row, status, actor })
                          } catch (error) {
                            setMessage({ text: error instanceof Error ? error.message : 'Could not change the status.', tone: 'warn' })
                          }
                        }}
                      />
                    </td>
                    <td className="tabular-nums" style={{ ...TD, textAlign: 'right', fontWeight: 600 }}>{Math.round(t.labourHours * 100) / 100}</td>
                    {showCost ? (
                      <td className="tabular-nums" style={{ ...TD, textAlign: 'right', fontWeight: 600 }}>{formatMoney(t.costTotal, currency)}</td>
                    ) : null}
                    <td className="xs tabular-nums" style={{ ...TD, color: 'var(--ink2)' }}>
                      <span style={{ display: 'block' }}>Raised {variationDateText(row.createdAt.getTime(), timeZone)}</span>
                      {row.createdByName ? <span className="muted" style={{ display: 'block' }}>by {row.createdByName}</span> : null}
                      {/* Owner 16 Nov: the date the variation went to the client, in the organisation zone. Shown only while it is
                          Submitted or Closed — a variation reopened to Open keeps its old `submittedAt`, which is not shown. */}
                      {(row.status === 'submitted' || row.status === 'closed') && row.submittedAt ? (
                        <span style={{ display: 'block', marginTop: 4 }}>Submitted {variationDateText(row.submittedAt.getTime(), timeZone)}</span>
                      ) : null}
                    </td>
                    <td style={TD}>
                      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                        <Link href={`${base}?edit=${encodeURIComponent(row.id)}`} className="btn sm ghost">Edit items</Link>
                        <button
                          type="button"
                          className="btn sm ghost"
                          style={{ color: 'var(--red)' }}
                          onClick={async () => {
                            if (!organization?.id || !user) return
                            if (!window.confirm(`Remove ${row.voNumber}? Its number is retired and never reused; the other numbers stay as they are.`)) return
                            try {
                              const warning = variationCopyWarning(await softDeleteVariation(organization.id, row, user.id))
                              setMessage({ text: warning || `${row.voNumber} removed.`, tone: warning ? 'warn' : 'ok' })
                            } catch (error) {
                              setMessage({ text: error instanceof Error ? error.message : 'Could not remove it.', tone: 'warn' })
                            }
                          }}
                        >
                          Remove
                        </button>
                      </span>
                    </td>
                  </tr>
                )
              })}
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={showCost ? 8 : 7} style={{ padding: 20 }} className="muted">No variations.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="grid g2" style={{ alignItems: 'start' }}>
          <form
            className="card pad row"
            style={{ gap: 8, flexWrap: 'wrap' }}
            onSubmit={async (event) => {
              event.preventDefault()
              if (!organization?.id || !actor || !heading.trim()) return
              setBusy(true)
              try {
                const created = await createVariation({
                  organizationId: organization.id,
                  parentType,
                  parentId: project.id,
                  parentName: parentDisplayName(project.jobNumber, project.siteName),
                  origin: 'tracker',
                  heading: heading.trim(),
                  description: TRACKER_ADDED_DESCRIPTION,
                  status: 'open' as VariationStatus,
                  labour: [],
                  materials: [],
                  evidence: [],
                  actor,
                  users,
                  managerIds: assignedManagerIds(project),
                  existingRows: rows,
                  tracker: tracker ?? undefined,
                })
                setHeading('')
                const warning = variationCopyWarning(created.saveOutcome)
                setMessage({ text: warning || `${created.voNumber} added.`, tone: warning ? 'warn' : 'ok' })
              } catch (error) {
                setMessage({ text: error instanceof Error ? error.message : 'Could not add it.', tone: 'warn' })
              } finally {
                setBusy(false)
              }
            }}
          >
            <b>Add to tracker</b>
            <input className="input grow" placeholder="Heading" aria-label="Heading of the new variation" value={heading} onChange={(event) => setHeading(event.target.value)} />
            <button type="submit" className="btn sm primary" disabled={busy || !heading.trim()}>Add</button>
          </form>
          <aside className="card pad">
            <h2 className="h2">How the tracker works</h2>
            <ol className="mt-2 space-y-2 small">
              {NOTES.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ol>
          </aside>
        </div>
      </div>
    </div>
  )
}

function InlineText({
  label,
  value,
  onSave,
  multiline,
  bold,
}: {
  label: string
  value: string
  onSave: (value: string) => Promise<void>
  multiline?: boolean
  bold?: boolean
}) {
  const [draft, setDraft] = useState(value)
  // A new saved value (this device or another) replaces the draft, during render rather than in an effect.
  const [savedValue, setSavedValue] = useState(value)
  if (savedValue !== value) {
    setSavedValue(value)
    setDraft(value)
  }
  const ref = useRef<HTMLTextAreaElement | null>(null)
  // Owner 6 Dec: the whole heading and description are shown, never a small box that scrolls; the box grows with the
  // text, and again when its column gets narrower or wider (width changes only, in the next frame, so the height it
  // sets never feeds back into the observer; review of #499).
  const fit = () => {
    const node = ref.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${node.scrollHeight}px`
  }
  useLayoutEffect(fit, [draft])
  useEffect(() => {
    const node = ref.current
    if (!node || typeof ResizeObserver === 'undefined') return
    let lastWidth = -1
    let frame = 0
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? lastWidth
      const first = lastWidth < 0
      if (Math.abs(width - lastWidth) < 1) return
      lastWidth = width
      if (first) return // the first report only records the starting width
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    observer.observe(node)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [])
  const commit = () => {
    if (draft !== value) void onSave(draft)
  }
  return (
    <textarea
      ref={ref}
      aria-label={label}
      value={draft}
      rows={1}
      placeholder={multiline ? 'Add a description' : 'Add a heading'}
      onChange={(event) => setDraft(multiline ? event.target.value : event.target.value.replace(/\n/g, ' '))}
      onBlur={commit}
      onKeyDown={(event) => {
        // A heading is one line: Enter saves it. A description takes new lines.
        if (event.key === 'Enter' && !multiline && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.currentTarget.blur()
        }
        if (event.key === 'Escape') setDraft(value)
      }}
      style={{
        display: 'block',
        width: 'calc(100% + 12px)',
        border: '1px solid transparent',
        borderRadius: 8,
        background: 'transparent',
        padding: '3px 6px',
        margin: '0 -6px',
        fontWeight: bold ? 700 : 400,
        fontSize: bold ? 14 : 13,
        lineHeight: 1.45,
        color: bold ? 'var(--ink)' : 'var(--ink2)',
        resize: 'none',
        overflow: 'hidden',
        overflowWrap: 'anywhere',
      }}
      className="hover:border-(--line) focus:border-(--line2)"
    />
  )
}

/** The nearest ancestor that scrolls vertically, else the page. */
function scrollParentOf(element: Element | null): Element {
  let node = element?.parentElement ?? null
  while (node) {
    const overflow = window.getComputedStyle(node).overflowY
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node
    node = node.parentElement
  }
  return document.scrollingElement ?? document.documentElement
}

/** Decorative icons for the restyle. Always `aria-hidden`: every control keeps its own text or aria-label. */
const ICONS = {
  grip: (
    <>
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </>
  ),
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  pin: <path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  plus: <path d="M12 5v14M5 12h14" />,
  alert: <path d="M12 3l10 18H2zM12 10v4M12 17h.01" />,
  check: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12l3 3 5-6" />
    </>
  ),
  list: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
} as const

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className={name === 'grip' ? 'vt-i vt-i-fill' : 'vt-i'} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {ICONS[name]}
    </svg>
  )
}
