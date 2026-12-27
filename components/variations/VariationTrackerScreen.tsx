'use client'

import { plainErrorMessage, plainErrorReason } from '@/lib/errors/plainError'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import '@/app/pages-ui.css'
import '@/app/vo-tracker-ui.css'
import { VariationStatusButtons } from './VariationStatusButtons'
import { UploadBanner, VariationEditor, readableVariationError, useVariationEditorSave } from './VariationEditor'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { MissingDocumentError } from '@/lib/firebase/partialWrite'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useSubcontractorStore } from '@/lib/stores/subcontractorStore'
import { useOrganizationCurrency, useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import {
  VARIATION_LIST_FILTERS,
  TRACKER_ADDED_DESCRIPTION,
  variationMatchesListFilter,
  type Variation,
  type VariationListFilter,
  type VariationStatus,
  type VariationTracker,
} from '@/lib/variations/variationModel'
import {
  canEditVariationContent,
  canSeeVariationCostsFor,
  canUseVariationTracker,
  jobNoticeManagerIds,
  variationTrackerAuthority,
} from '@/lib/variations/variationAccess'
import {
  VariationNumberChangeConfirmError,
  VariationNumberChangeRefusedError,
  VariationsChangedError,
  applyVariationOrder,
  changeVariationNumber,
  createVariation,
  disableTracker,
  enableTracker,
  loadCustomTrades,
  setTrackerOrderLock,
  setVariationStatus,
  softDeleteVariation,
  updateVariation,
  variationCopyWarning,
  variationRecipientIds,
} from '@/lib/variations/variationStorage'
import { TRACKER_READS_START, VARIATIONS_LOADING, VARIATIONS_NOT_LOADED, VARIATION_TRACKER_NOT_LOADED, watchVariationTracker } from '@/lib/variations/trackerReads'
import {
  VARIATION_NUMBER_CHANGE_BUTTON_LABEL,
  VARIATION_NUMBER_REUSE_CONFIRM_BUTTON_LABEL,
  VARIATION_PINNED_MESSAGE,
  VARIATION_REOPEN_BUTTON_LABEL,
  VARIATION_TRACKER_NUMBER_NOTE,
  formatMoney,
  variationDateText,
  variationIsPinned,
  variationListTotals,
  variationPinnedMoveText,
  variationPreviousNumbers,
  variationRenumberFailedMessage,
  variationRenumberSavedMessage,
  variationReopenedMessage,
  variationNumberChangeChoice,
  variationRemoveConfirmText,
  variationRenumberPlan,
  variationTrackerOrder,
  variationTotals,
  personSignatureName,
  variationParentName,
  variationHoursText,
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
import { TRACKER_NO_MATERIALS, trackerMaterialLines, trackerMaterialsMoreText } from '@/lib/variations/variationTrackerMaterials'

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
  // Rulebook 1.107.0: the number note is the rulebook's (the old note said a removed number is always retired).
  VARIATION_TRACKER_NUMBER_NOTE,
  "Add what site doesn't know about. It shows up in their app as open, with no hours, ready to be filled in.",
]

const STATUS_HUE: Record<VariationStatus, string> = { open: 'warn', submitted: 'green', closed: 'lib' }

function personName(user: { firstName?: string; surname?: string; email?: string } | null | undefined): string {
  if (!user) return 'Someone'
  return personSignatureName(user) || 'Someone'
}

/**
 * The VO tracker (rulebook 1.52.0, owner decisions 15 Nov): a full-screen register for one job. Admins and the job's
 * managers (`canRenumberVariations`) drag open variations into a new order; the numbers follow live
 * (`variationRenumberPlan`, the same plan the save uses) and are written on drop in one transaction that refuses when
 * the variations changed meanwhile (`variationRenumberConflict`). Submitted and Closed are pinned. Heading, status and
 * description are edited in place; "Edit items" opens the Variations page's own editor over the tracker (owner 7 Dec,
 * `VariationEditor` / `useVariationEditorSave`), and the live listener refreshes the row after a save.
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
  const { subcontractors, loadSubcontractors } = useSubcontractorStore()
  const timeZone = useOrganizationTimeZone()
  const currency = useOrganizationCurrency()
  const [rows, setRows] = useState<Variation[]>([])
  const [tracker, setTracker] = useState<VariationTracker | null>(null)
  const [reads, setReads] = useState(TRACKER_READS_START)
  const [order, setOrder] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [filter, setFilter] = useState<VariationListFilter>('all')
  const [heading, setHeading] = useState('')
  // The variation "Add to tracker" is adding: its id stays the same until it is saved or the heading changes.
  const adding = useRef<{ id: string; heading: string } | null>(null)
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'warn' | 'locked'; reload?: boolean; reopenId?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  // Owner 7 Dec: the variation whose editor is open over the tracker (the copy it opened with), and the Edit items
  // button that opened it, so closing returns focus there. The overlay's scroll is never touched.
  const [editing, setEditing] = useState<Variation | null>(null)
  const editTrigger = useRef<HTMLButtonElement | null>(null)
  const editorDataLoaded = useRef(false)
  // Rulebook 1.107.0 "Change number": the open variation whose number dialog is open, and the button that opened it
  // (focus returns there when the dialog closes).
  const [numberChange, setNumberChange] = useState<NumberChangeState | null>(null)
  const numberTrigger = useRef<HTMLButtonElement | null>(null)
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
  const canEdit = canEditVariationContent(user, project, managers)
  const base = parentType === 'smallWork' ? `/dashboard/small-works/${project.id}/variations` : `/dashboard/projects/${project.id}/variations`
  const actor = user ? { uid: user.id, name: personName(user) } : null

  useEffect(() => {
    if (!organization?.id) return
    loadUsers(organization.id)
    loadManagers(organization.id)
  }, [organization?.id, loadUsers, loadManagers])

  useEffect(() => {
    if (!allowed || !organization?.id) return
    return watchVariationTracker({
      organizationId: organization.id,
      parentId: project.id,
      onRows: setRows,
      onTracker: setTracker,
      onReads: (change) => setReads((now) => ({ ...now, ...change })),
    })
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
  const rowsRead = reads.rows === 'read'
  const orderLocked = Boolean(tracker?.orderLocked)
  // UI state only: nothing moves while the editor is open over the tracker.
  const canDrag = Boolean(tracker?.enabled) && !orderLocked && filter === 'all' && !busy && !editing && !numberChange
  // Rulebook 1.107.0: "Change number" is offered on open rows where a drag is (tracker on, order not locked, All shown)
  // — the same conditions `variationNumberChangeChoice` checks, which still answers on Save. It is disabled while
  // something else is saving, the editor is open or a dragged order is not saved yet.
  const offersNumberChange = Boolean(tracker?.enabled) && !orderLocked && filter === 'all'
  const numberChangeDisabled = busy || Boolean(editing) || order !== null || dragId !== null

  // The editor's save path is the Variations page's (`useVariationEditorSave`); its messages use the tracker banner.
  const { trades, setTrades, uploads, dismissUpload, saveEdit } = useVariationEditorSave({
    organizationId: organization?.id,
    user,
    project,
    parentType,
    rows,
    tracker,
    users,
    notify: (text, tone) => setMessage({ text, tone }),
  })

  const openEditor = (row: Variation, trigger: HTMLButtonElement) => {
    if (!organization?.id || !user || !canEdit) return
    editTrigger.current = trigger
    // The trade suggestions and subcontractors the editor offers, read the first time it opens (as the Variations
    // page reads them on load). A failed trade read leaves the picker without them, as there.
    if (!editorDataLoaded.current) {
      editorDataLoaded.current = true
      void loadSubcontractors(organization.id)
      loadCustomTrades(organization.id)
        .then(setTrades)
        .catch((err) => {
          // Read again the next time the editor opens.
          editorDataLoaded.current = false
          console.warn('[variations] trades did not load', err)
        })
    }
    setEditing(row)
  }

  const closeEditor = () => setEditing(null)
  // The tracker is inert only while the editor is actually on screen (the same condition the editor renders under).
  const editorOpen = Boolean(editing && organization?.id && user)
  // Once the editor has gone (and the overlay is no longer inert), focus goes back to the Edit items button that opened
  // it, without scrolling the overlay.
  useEffect(() => {
    if (editing || !editTrigger.current) return
    editTrigger.current.focus({ preventScroll: true })
    editTrigger.current = null
  }, [editing])

  const openNumberChange = (row: Variation, trigger: HTMLButtonElement) => {
    if (numberChangeDisabled || variationIsPinned(row)) return
    numberTrigger.current = trigger
    setMessage(null)
    setNumberChange({ id: row.id, voNumber: row.voNumber, heading: row.heading, typed: row.voNumber, error: null, confirm: null, saving: false })
  }
  const closeNumberChange = () => setNumberChange(null)
  // As for the editor: once the dialog has gone and the overlay is no longer inert, focus returns to the button.
  useEffect(() => {
    if (numberChange || !numberTrigger.current) return
    numberTrigger.current.focus({ preventScroll: true })
    numberTrigger.current = null
  }, [numberChange])

  // Save in the number dialog: `variationNumberChangeChoice` on every variation on screen (removed included) for an
  // instant answer, then `changeVariationNumber`, which asks the rule again on the stored copies in its transaction.
  // On success the drag save's banner and wording (`variationRenumberSavedMessage`, 1.105.0).
  const saveNumberChange = async (confirmedReuse: boolean) => {
    const current = numberChange
    if (!current || current.saving || !organization?.id || !actor) return
    const authority = variationTrackerAuthority(user, project, managers)
    const ask = { role: authority?.role ?? null, managesJob: authority?.managesJob === true }
    const choice = variationNumberChangeChoice({
      typed: current.typed,
      variationId: current.id,
      variations: rows,
      tracker: tracker ? { prefix: tracker.prefix, padding: tracker.padding, orderLocked: tracker.orderLocked } : null,
      role: ask.role,
      managesJob: ask.managesJob,
    })
    if (!choice.ok) {
      setNumberChange({ ...current, error: choice.message, confirm: null })
      return
    }
    if (choice.needsConfirm && !confirmedReuse) {
      setNumberChange({ ...current, error: null, confirm: choice.needsConfirm })
      return
    }
    setNumberChange({ ...current, error: null, confirm: null, saving: true })
    setBusy(true)
    try {
      const result = await changeVariationNumber({
        organizationId: organization.id,
        parentId: project.id,
        parentType,
        variationId: current.id,
        typed: current.typed,
        confirmedReuse,
        screenRows: rows,
        role: ask.role,
        managesJob: ask.managesJob,
        actor,
        notifyUserIds: variationRecipientIds(users, actor.uid, jobNoticeManagerIds(project, managers, users)),
      })
      setNumberChange(null)
      setMessage({
        text: variationRenumberSavedMessage([{ from: result.from, to: result.to }], result.copiesFailed),
        tone: result.copiesFailed ? 'warn' : 'ok',
      })
    } catch (error) {
      if (error instanceof VariationNumberChangeConfirmError) {
        setNumberChange({ ...current, saving: false, error: null, confirm: error.question })
      } else if (error instanceof VariationNumberChangeRefusedError) {
        setNumberChange({ ...current, saving: false, error: error.message, confirm: null })
      } else {
        console.error('[variations] number change failed', error)
        setNumberChange({ ...current, saving: false, error: variationRenumberFailedMessage(plainErrorReason(error)), confirm: null })
      }
    } finally {
      setBusy(false)
    }
  }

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
      setMessage({ text: plainErrorMessage(error, 'Could not change the status.'), tone: 'warn' })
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
        notifyUserIds: variationRecipientIds(users, actor.uid, jobNoticeManagerIds(project, managers, users)),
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
        text: error instanceof VariationsChangedError ? error.message : variationRenumberFailedMessage(plainErrorReason(error)),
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
      setMessage({ text: plainErrorMessage(error, 'Could not save.'), tone: 'warn' })
    }
  }

  useEffect(() => {
    saveRef.current = save
  })

  if (!allowed) {
    return (
      // Restyled in place (it renders outside the overlay, as before).
      <div className="vt-empty">
        <span className="vt-empty-icon">
          <Icon name="lock" />
        </span>
        <div className="vt-empty-body">
          <h3>VO tracker</h3>
          <p>The tracker is for admins and the managers of this job.</p>
          <Link href={base} className="btn sm">Back to variations</Link>
        </div>
      </div>
    )
  }

  return (
    <>
      {/* While the editor is open the tracker underneath is inert (no focus, clicks or drags); its scroll is kept. */}
      <div className="vt fixed inset-0 z-30 overflow-auto bg-(--pu-bg)" role="region" aria-label="VO tracker" inert={editorOpen || numberChange ? true : undefined}>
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
                    // Until the tracker was read, "off" is not known, and turning it on would work out the order again.
                    disabled={busy || reads.tracker !== 'read'}
                    onChange={async (event) => {
                      if (!organization?.id || !user) return
                      if (event.target.checked) {
                        if (!window.confirm('Every existing variation will be pulled in, in its current order. Nothing will be renumbered.')) return
                        setBusy(true)
                        try {
                          await enableTracker({ organizationId: organization.id, parentId: project.id, parentType, actorUid: user.id })
                        } catch (error) {
                          setMessage({ text: plainErrorMessage(error, 'The tracker could not be turned on.'), tone: 'warn' })
                        } finally {
                          setBusy(false)
                        }
                        return
                      }
                      await disableTracker(organization.id, project.id, parentType).catch((error: Error) => setMessage({ text: plainErrorMessage(error, 'The tracker could not be turned off.'), tone: 'warn' }))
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
                        setMessage({ text: plainErrorMessage(error, 'The lock could not be changed.'), tone: 'warn' })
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
              <p className="pu-band-sub vt-band-sub">{variationParentName(project)}</p>
              <div className="vt-stats" aria-label="Totals">
                <div className="vt-stat"><b>{rowsRead ? totals.count : '—'}</b><span>Variations</span></div>
                <div className="vt-stat"><b>{rowsRead ? `${variationHoursText(totals.labourHours)}h` : '—'}</b><span>Labour hours</span></div>
                {/* Owner 7 Dec: "Extra costs" (custom + subcontractor lines, `variationListTotals().costTotal`; same figure). */}
                {showCost ? <div className="vt-stat"><b>{rowsRead ? formatMoney(totals.costTotal, currency) : '—'}</b><span>Extra costs</span></div> : null}
              </div>
            </div>
          </section>

          {[reads.rows === 'failed' ? VARIATIONS_NOT_LOADED : null, reads.tracker === 'failed' ? VARIATION_TRACKER_NOT_LOADED : null].map((text) =>
            text ? (
              <div key={text} className="vt-banner vt-banner-red" role="alert">
                <Icon name="alert" />
                <div className="vt-banner-text">{text}</div>
              </div>
            ) : null
          )}

          {!tracker?.enabled && reads.tracker === 'read' ? (
            <div className="vt-empty">
              <span className="vt-empty-icon">
                <Icon name="list" />
              </span>
              <div className="vt-empty-body">
                <h3>Tracker is off</h3>
                <p>Variations keep the number they were given when raised. Turn the tracker on to reorder them. The rest of the app carries on unchanged.</p>
              </div>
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

          {uploads.length > 0 ? (
            // Evidence added in the editor uploads after the save, with its progress, as on the Variations page.
            <div className="stack" style={{ gap: 8 }} aria-live="polite">
              {uploads.map((job) => (
                <UploadBanner key={job.key} job={job} onDismiss={() => dismissUpload(job.key)} />
              ))}
            </div>
          ) : null}

          {/* The table card scrolls sideways above 1100px only; below it each row is a card (CSS only, same table, rows
              keep `data-vo-id`). It never scrolls vertically: the touch drag's edge scroll uses the overlay. */}
          <div className="vt-tcard">
            {/* Owner 6 Dec (UI only): table principles — text left / numbers right with headers aligned the same way,
                full text instead of scroll boxes, the widest column for the words, related columns side by side,
                one dates column, consistent padding and top alignment. */}
            {/* Owner 7 Dec: a Materials column and "Extra costs" (one line, 112px); later the same day: "Move the materials
                column inbetween hours and extra costs" (Hours · Materials · Extra costs; Materials follows Hours when cost is hidden). */}
            <table ref={tableRef} className="vt-table" style={{ minWidth: showCost ? 1320 : 1208 }}>
              <colgroup>
                <col style={{ width: 80 }} />
                <col style={{ width: 104 }} />
                <col />
                <col style={{ width: 252 }} />
                <col style={{ width: 64 }} />
                <col style={{ width: 184 }} />
                {showCost ? <col style={{ width: 112 }} /> : null}
                <col style={{ width: 172 }} />
                <col style={{ width: 124 }} />
              </colgroup>
              <thead>
                <tr>
                  <th aria-label="Move" />
                  <th>VO</th>
                  <th className="vt-th-text">Heading and description</th>
                  <th>Status</th>
                  <th className="vt-num">Hours</th>
                  <th>Materials</th>
                  {showCost ? <th className="vt-num">Extra costs</th> : null}
                  <th>Dates</th>
                  <th aria-label="Actions" />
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
                      // Pinned rows: a slight tint; the row being dragged: blue tint and a lift; the others as today (0.92).
                      className={dragId === row.id ? 'vt-row vt-dragging' : pinned ? 'vt-row vt-pinned' : 'vt-row'}
                      style={{ opacity: dragId && dragId !== row.id ? 0.92 : 1 }}
                    >
                      <td
                        className="vt-c-mv"
                        // Owner 23 Nov: pressing on a pinned row's handle cell (mouse or finger) says it is locked.
                        onPointerDown={pinned && canDrag ? () => showLocked(row) : undefined}
                      >
                        {pinned ? (
                          <button
                            type="button"
                            className="vt-pin"
                            title={VARIATION_PINNED_MESSAGE}
                            aria-label={`${row.voNumber} is locked`}
                            onClick={() => showLocked(row)}
                          >
                            <Icon name="pin" />
                          </button>
                        ) : (
                          <span className="vt-mv">
                            <span
                              aria-hidden
                              className={draggable ? 'vt-grip' : 'vt-grip vt-grip-off'}
                              style={{
                                cursor: draggable ? 'grab' : 'default',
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
                              <Icon name="grip" />
                            </span>
                            <span className="vt-ud">
                              <button type="button" className="vt-ib" disabled={!canDrag || openIds.indexOf(row.id) <= 0} aria-label={`Move ${row.voNumber} up`} onClick={() => moveBy(row.id, -1)}>
                                <Icon name="up" />
                              </button>
                              <button type="button" className="vt-ib" disabled={!canDrag || openIds.indexOf(row.id) === openIds.length - 1} aria-label={`Move ${row.voNumber} down`} onClick={() => moveBy(row.id, 1)}>
                                <Icon name="down" />
                              </button>
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="vt-c-vo">
                        <b className="vt-vonum">{step?.changed ? <s>{row.voNumber}</s> : row.voNumber}</b>
                        {step?.changed ? <b className="vt-vonew">→ {step.to}</b> : null}
                        {previous.length ? <span className="vt-was">was {previous.join(', ')}</span> : null}
                      </td>
                      <td className="vt-c-txt">
                        <InlineText
                          label={`Heading of ${row.voNumber}`}
                          value={row.heading}
                          onSave={(value) => (value.trim() ? patch(row, { heading: value.trim() }) : Promise.resolve())}
                          bold
                        />
                        <InlineText label={`Description of ${row.voNumber}`} value={row.description} multiline onSave={(value) => patch(row, { description: value.trim() })} />
                        {/* Items are a detail of the variation, read with its words (fewer columns; review of #499). */}
                        <span className="vt-items">
                          {trackerItemsLines(t).map((line) => (
                            <span key={line} className="vt-chip">{line}</span>
                          ))}
                        </span>
                      </td>
                      <td className="vt-c-st">
                        <VariationStatusButtons
                          variant="tracker"
                          label={`Status of ${row.voNumber}`}
                          value={row.status}
                          onChange={async (status) => {
                            if (!organization?.id || !actor) return
                            if (status === 'submitted' && !window.confirm('This variation has gone to the client. Its number will be pinned.')) return
                            try {
                              await setVariationStatus({ organizationId: organization.id, variation: row, status, actor })
                            } catch (error) {
                              setMessage({ text: plainErrorMessage(error, 'Could not change the status.'), tone: 'warn' })
                            }
                          }}
                        />
                      </td>
                      <td className="vt-c-h vt-num" data-label="Hours">{variationHoursText(t.labourHours)}</td>
                      <td className="vt-c-m" data-label="Materials">
                        <TrackerMaterials voNumber={row.voNumber} materials={row.materials} />
                      </td>
                      {showCost ? (
                        <td className="vt-c-c vt-num" data-label="Extra costs">{formatMoney(t.costTotal, currency)}</td>
                      ) : null}
                      <td className="vt-c-d">
                        <dl className="vt-dates">
                          <dt>Raised</dt>
                          <dd>{variationDateText(row.createdAt.getTime(), timeZone)}</dd>
                          {row.createdByName ? <dd className="vt-by">by {row.createdByName}</dd> : null}
                          {/* Owner 16 Nov: the date the variation went to the client, in the organisation zone. Shown only while it is
                              Submitted or Closed — a variation reopened to Open keeps its old `submittedAt`, which is not shown. */}
                          {(row.status === 'submitted' || row.status === 'closed') && row.submittedAt ? (
                            <>
                              <dt>Submitted</dt>
                              <dd>{variationDateText(row.submittedAt.getTime(), timeZone)}</dd>
                            </>
                          ) : null}
                        </dl>
                      </td>
                      <td className="vt-c-a">
                        <span className="vt-acts">
                          {/* Owner 7 Dec: opens the Variations page's editor over the tracker (was a link that left it). */}
                          <button
                            type="button"
                            className="btn sm ghost vt-act"
                            aria-haspopup="dialog"
                            disabled={!canEdit}
                            onClick={(event) => openEditor(row, event.currentTarget)}
                          >
                            <Icon name="edit" />
                            Edit items
                          </button>
                          {/* Rulebook 1.107.0: open rows only, where a drag is offered. */}
                          {offersNumberChange && !pinned ? (
                            <button
                              type="button"
                              className="btn sm ghost vt-act"
                              aria-haspopup="dialog"
                              aria-label={`${VARIATION_NUMBER_CHANGE_BUTTON_LABEL} of ${row.voNumber}`}
                              disabled={numberChangeDisabled}
                              onClick={(event) => openNumberChange(row, event.currentTarget)}
                            >
                              <Icon name="hash" />
                              {VARIATION_NUMBER_CHANGE_BUTTON_LABEL}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="btn sm ghost vt-act vt-danger"
                            onClick={async () => {
                              if (!organization?.id || !user) return
                              // Rulebook 1.107.0: the rulebook's Remove question (a never-sent number may be used again).
                              if (!window.confirm(variationRemoveConfirmText(row.voNumber))) return
                              try {
                                const warning = variationCopyWarning(await softDeleteVariation(organization.id, row, user.id))
                                setMessage({ text: warning || `${row.voNumber} removed.`, tone: warning ? 'warn' : 'ok' })
                              } catch (error) {
                                setMessage({ text: plainErrorMessage(error, 'Could not remove it.'), tone: 'warn' })
                              }
                            }}
                          >
                            <Icon name="trash" />
                            Remove
                          </button>
                        </span>
                      </td>
                    </tr>
                  )
                })}
                {visible.length === 0 && reads.rows !== 'failed' ? (
                  <tr className="vt-empty-row">
                    <td colSpan={showCost ? 9 : 8}>{reads.rows === 'loading' ? VARIATIONS_LOADING : 'No variations.'}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="vt-bottom">
            <form
              className="vt-card"
              onSubmit={async (event) => {
                event.preventDefault()
                if (!organization?.id || !actor || !heading.trim()) return
                setBusy(true)
                // Rulebook 1.168.0: Add pressed again after an answer was lost is the same variation, never a second one.
                if (adding.current?.heading !== heading.trim()) adding.current = { id: newUuid(), heading: heading.trim() }
                try {
                  const created = await createVariation({
                    id: adding.current.id,
                    organizationId: organization.id,
                    parentType,
                    parentId: project.id,
                    parentName: variationParentName(project),
                    origin: 'tracker',
                    heading: heading.trim(),
                    description: TRACKER_ADDED_DESCRIPTION,
                    status: 'open' as VariationStatus,
                    labour: [],
                    materials: [],
                    evidence: [],
                    actor,
                    users,
                    managerIds: jobNoticeManagerIds(project, managers, users),
                    existingRows: rows,
                    tracker: tracker ?? undefined,
                  })
                  adding.current = null
                  setHeading('')
                  const warning = variationCopyWarning(created.saveOutcome)
                  setMessage({ text: warning || `${created.voNumber} added.`, tone: warning ? 'warn' : 'ok' })
                } catch (error) {
                  // Saved by an earlier press and removed since: the next press adds a variation of its own.
                  if (error instanceof MissingDocumentError) adding.current = null
                  setMessage({ text: error instanceof Error ? readableVariationError(error) : 'Could not add it.', tone: 'warn' })
                } finally {
                  setBusy(false)
                }
              }}
            >
              {/* Styled as the card's title; still the same <b> (no new heading). */}
              <b className="vt-card-title">Add to tracker</b>
              <div className="vt-addrow">
                <input className="vt-input" placeholder="Heading" aria-label="Heading of the new variation" value={heading} onChange={(event) => setHeading(event.target.value)} />
                <button type="submit" className="btn sm primary vt-add" disabled={busy || !heading.trim()}>
                  <Icon name="plus" />
                  Add
                </button>
              </div>
            </form>
            <aside className="vt-card">
              <h2 className="vt-card-title">How the tracker works</h2>
              <ol className="vt-notes">
                {NOTES.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ol>
            </aside>
          </div>
        </div>
      </div>
      {editorOpen && editing && organization?.id && user ? (
        // The same sheet as the Variations page: a sibling of the overlay (z-50 over its z-30), never inside it, so it
        // is never the scroll parent of the table. Esc closes it as Cancel does; focus returns to Edit items.
        <VariationEditor
          existing={editing}
          siblings={rows}
          trackerEnabled={Boolean(tracker?.enabled)}
          prefix={tracker?.prefix || 'VO-'}
          padding={tracker?.padding || 3}
          trades={trades}
          subcontractors={subcontractors.map((item) => ({ id: item.id, name: item.name }))}
          currency={currency}
          onClose={closeEditor}
          onSave={(draft, files) => saveEdit({ editing, editStatus: null, draft, files, close: closeEditor })}
          focusOnOpen
          closeOnEscape
        />
      ) : null}
      {numberChange ? (
        <NumberChangeDialog
          state={numberChange}
          onType={(typed) => setNumberChange({ ...numberChange, typed, error: null, confirm: null })}
          onSave={() => void saveNumberChange(false)}
          onConfirm={() => void saveNumberChange(true)}
          onBackFromConfirm={() => setNumberChange({ ...numberChange, confirm: null })}
          onClose={closeNumberChange}
        />
      ) : null}
    </>
  )
}

type NumberChangeState = {
  id: string
  voNumber: string
  heading: string
  typed: string
  /** The rulebook's refusal (`variationNumberChangeChoice` `message`) or the failed save's wording. */
  error: string | null
  /** The rulebook's reuse question (`needsConfirm`), answered with "Use it again" or Cancel. */
  confirm: string | null
  saving: boolean
}

/**
 * Rulebook 1.107.0 "Change number": a small dialog over the tracker (a sibling of the overlay, as the editor), the
 * field pre-filled with the current number. Every word it shows about the number is the rulebook's. Esc closes it
 * (as Cancel); a reuse question shows in place with "Use it again" and Cancel (back to the field).
 */
function NumberChangeDialog({
  state,
  onType,
  onSave,
  onConfirm,
  onBackFromConfirm,
  onClose,
}: {
  state: NumberChangeState
  onType: (typed: string) => void
  onSave: () => void
  onConfirm: () => void
  onBackFromConfirm: () => void
  onClose: () => void
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const confirmRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])
  // The question takes the focus when it appears; going back from it returns to the field.
  const asking = Boolean(state.confirm)
  useEffect(() => {
    if (asking) confirmRef.current?.focus()
    else inputRef.current?.focus()
  }, [asking])
  const titleId = `vt-num-title-${state.id}`
  return (
    <div
      className="vt vt-dlg-scrim fixed inset-0 z-50 grid place-items-center bg-black/40"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || state.saving) return
        event.stopPropagation()
        onClose()
      }}
    >
      <div className="vt-dlg" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId} className="vt-dlg-title">
          {VARIATION_NUMBER_CHANGE_BUTTON_LABEL}
        </h2>
        <p className="vt-dlg-sub">
          {state.voNumber}
          {state.heading ? ` · ${state.heading}` : ''}
        </p>
        <form
          className="vt-dlg-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (!asking) onSave()
          }}
        >
          <label className="vt-dlg-label" htmlFor={`${titleId}-field`}>
            New number
          </label>
          <input
            ref={inputRef}
            id={`${titleId}-field`}
            className="vt-input"
            value={state.typed}
            autoComplete="off"
            spellCheck={false}
            disabled={state.saving}
            aria-invalid={state.error ? true : undefined}
            aria-describedby={state.error ? `${titleId}-error` : undefined}
            onChange={(event) => onType(event.target.value)}
          />
          {state.error ? (
            <p id={`${titleId}-error`} className="vt-dlg-error" role="alert">
              <Icon name="alert" />
              <span>{state.error}</span>
            </p>
          ) : null}
          {asking ? (
            <div className="vt-dlg-confirm" role="alert">
              <p>{state.confirm}</p>
              <div className="vt-dlg-actions">
                <button type="button" className="btn sm ghost" disabled={state.saving} onClick={onBackFromConfirm}>
                  Cancel
                </button>
                <button ref={confirmRef} type="button" className="btn sm primary" disabled={state.saving} onClick={onConfirm}>
                  {VARIATION_NUMBER_REUSE_CONFIRM_BUTTON_LABEL}
                </button>
              </div>
            </div>
          ) : (
            <div className="vt-dlg-actions">
              <button type="button" className="btn sm ghost" disabled={state.saving} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn sm primary" disabled={state.saving}>
                {state.saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}

/**
 * The Materials cell (owner 7 Dec): each material on its own line, name and stored quantity
 * (`trackerMaterialLines` → `variationMaterialQuantity`), at most four lines then "+N more"; "No materials" when none.
 */
export function TrackerMaterials({ voNumber, materials }: { voNumber: string; materials: Variation['materials'] }) {
  const list = trackerMaterialLines(materials)
  if (!list.lines.length) return <span className="vt-mat-none">{TRACKER_NO_MATERIALS}</span>
  return (
    <>
      <ul className="vt-mats" aria-label={`Materials of ${voNumber}`}>
        {list.lines.map((line) => (
          <li key={line.id}>
            <span className="vt-mat-name">{line.name || '—'}</span>
            {line.quantity ? <span className="vt-mat-q">{line.quantity}</span> : null}
          </li>
        ))}
      </ul>
      {list.more ? <span className="vt-mat-more">{trackerMaterialsMoreText(list.more)}</span> : null}
    </>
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
      // Heading 14px semibold, description 13px; hover shows a hairline, focus a blue border and a soft ring
      // (app/vo-tracker-ui.css; `overflow: hidden` and `resize: none` stay so `fit` sets the full height).
      className={bold ? 'vt-it vt-it-h' : 'vt-it vt-it-d'}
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
  hash: <path d="M5 9h14M5 15h14M10 4L8 20M16 4l-2 16" />,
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
