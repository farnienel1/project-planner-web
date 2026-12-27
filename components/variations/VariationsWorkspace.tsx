'use client'

import { plainErrorMessage, plainErrorReason } from '@/lib/errors/plainError'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { VariationStatusButtons } from './VariationStatusButtons'
import { UploadBanner, VariationEditor, readableVariationError, useVariationEditorSave } from './VariationEditor'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useSubcontractorStore } from '@/lib/stores/subcontractorStore'
import { useOrganizationCurrency, useOrganizationDocument, useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { useToast } from '@/components/ui/ToastProvider'
import {
  VARIATION_HEADER_COPY,
  VARIATION_STATUS_COPY,
  VARIATION_LIST_FILTERS,
  variationMatchesListFilter,
  type Variation,
  type VariationListFilter,
  type VariationStatus,
  type VariationTracker,
} from '@/lib/variations/variationModel'
import {
  canChangeVariationStatus,
  canEditVariationContent,
  canSeeJobVariations,
  canSeeVariationCostsFor,
  canUseVariationTracker,
} from '@/lib/variations/variationAccess'
import { downloadVariationsWorkbook } from '@/lib/variations/variationExport'
import {
  loadCustomTrades,
  loadVariationTracker,
  removeEvidenceObject,
  removeVariationEvidence,
  setVariationStatus,
  softDeleteVariation,
  subscribeParentVariations,
  subscribeVariationTracker,
  variationCopyWarning,
} from '@/lib/variations/variationStorage'
import { VARIATIONS_LOADING, VARIATIONS_NOT_LOADED, VARIATION_TRACKER_NOT_LOADED } from '@/lib/variations/trackerReads'
import type { Project } from '@/types'
import { ReportFileLink } from '@/components/fileReports/ReportFileLink'
import {
  FILE_KEPT_ON_REMOVE_COPY,
  canViewRemovedEvidence,
  fileDeletePermission,
  formatMoney,
  removedEvidenceHeading,
  variationDateText,
  variationLabourText,
  variationLineTotal,
  variationListTotals,
  compareVariationTrackerOrder,
  variationPreviousNumbers,
  variationTotals,
  variationRemoveConfirmText,
  personSignatureName,
  variationParentName,
  fileReportAllowed,
  variationHoursText,
} from '@/lib/canonical'
import { staffAccountRole } from '@/lib/permissions'
import { safeExternalUrl } from '@/lib/canonical/uploadPolicy'

type Filter = VariationListFilter

const STATUS_HUE: Record<VariationStatus, string> = { open: 'warn', submitted: 'green', closed: 'lib' }
const STATUS_LABEL: Record<VariationStatus, string> = { open: 'Open', submitted: 'Submitted', closed: 'Closed' }

function displayUser(user: { firstName?: string; surname?: string; email?: string } | null): string {
  if (!user) return 'Someone'
  return personSignatureName(user) || 'Someone'
}

function hoursText(hours: number): string {
  return `${variationHoursText(hours)}h`
}

export function VariationsWorkspace({
  project,
  parentType,
}: {
  project: Project
  parentType: 'project' | 'smallWork'
}) {
  const { user, organization } = useAuthStore()
  const { managers, loadManagers } = useOperativeStore()
  const { users, loadUsers } = useOrgUserStore()
  const { subcontractors, loadSubcontractors } = useSubcontractorStore()
  const { data: orgDoc } = useOrganizationDocument()
  const timeZone = useOrganizationTimeZone()
  const currency = useOrganizationCurrency()
  const toast = useToast()
  const [rows, setRows] = useState<Variation[]>([])
  const [tracker, setTracker] = useState<VariationTracker | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const filters = VARIATION_LIST_FILTERS
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  /** Each place a variation of this job can be kept has answered: one that is not among the rows is not there. */
  const [complete, setComplete] = useState(false)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Variation | null | 'new'>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  // Owner 25 Nov: a status picked on the summary and not saved there is saved with the next Edit's Save.
  const [editStatus, setEditStatus] = useState<VariationStatus | null>(null)
  const [exporting, setExporting] = useState(false)
  // The editor's save path, shared with the VO tracker (components/variations/VariationEditor.tsx; owner 7 Dec).
  const { trades, setTrades, uploads, dismissUpload, saveEdit } = useVariationEditorSave({
    organizationId: organization?.id,
    user,
    project,
    parentType,
    rows,
    tracker,
    users,
    notify: (text) => toast(text),
  })

  const parentName = variationParentName(project)
  const canEdit = canEditVariationContent(user, project, managers)
  const canStatus = canChangeVariationStatus(user, project, managers)
  const canTrack = canUseVariationTracker(user, project, managers)
  const showCost = canSeeVariationCostsFor(user)
  const money = useCallback((amount: number) => formatMoney(amount, currency), [currency])
  const base = parentType === 'smallWork' ? `/dashboard/small-works/${project.id}` : `/dashboard/projects/${project.id}`

  const allowed = canSeeJobVariations(user, project, managers)
  // Nothing to load (no access, or no company): stop loading. As before, it does not start loading again later.
  if ((!allowed || !organization?.id) && loading) setLoading(false)

  useEffect(() => {
    if (!allowed || !organization?.id) return
    loadUsers(organization.id)
    loadManagers(organization.id)
    void loadSubcontractors(organization.id)
    // Trades are picker suggestions only; a failed read leaves the picker without them.
    loadCustomTrades(organization.id)
      .then(setTrades)
      .catch((err) => console.warn('[variations] trades did not load', err))
    // The tracker decides numbering: a failed read is shown, never treated as "no tracker".
    const trackerFailed = () => setError(VARIATION_TRACKER_NOT_LOADED)
    const trackerRead = (next: VariationTracker) => {
      setTracker(next)
      // Read after all (the signal is back).
      setError((shown) => (shown === VARIATION_TRACKER_NOT_LOADED ? null : shown))
    }
    loadVariationTracker(organization.id, project.id).then(trackerRead).catch(trackerFailed)
    const unsubRows = subscribeParentVariations(
      organization.id,
      project.id,
      (next, answered) => {
        setRows(next)
        setComplete(answered)
        if (answered || next.length > 0) setLoading(false)
      },
      () => {
        setError(VARIATIONS_NOT_LOADED)
        setFailed(true)
        setComplete(true)
        setLoading(false)
      }
    )
    const unsubTracker = subscribeVariationTracker(organization.id, project.id, trackerRead, trackerFailed)
    return () => {
      unsubRows()
      unsubTracker()
      setFailed(false)
    }
  }, [allowed, organization?.id, project.id, loadUsers, loadManagers, loadSubcontractors, setTrades])

  // Rulebook 1.79.0 §13: a variation notice opens this page with ?open={id}: open that variation once it has loaded.
  useEffect(() => {
    if (loading || typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const wanted = params.get('open')?.trim().toLowerCase()
    if (!wanted) return
    const row = rows.find((item) => item.id.toLowerCase() === wanted && !item.isDeleted)
    if (!row && !complete) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- acts on the ?open= query (outside React) once the rows have loaded, then strips it from the URL
    if (row) setOpenId(row.id)
    params.delete('open')
    const rest = params.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`)
  }, [loading, complete, rows])

  // A link with ?edit={id} opens that variation's editor once it has loaded (the tracker's "Edit items" used this
  // until 7 Dec; it now opens the same editor over the tracker. Kept for links already shared or bookmarked.)
  useEffect(() => {
    if (loading || typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const id = params.get('edit')
    if (!id) return
    const row = rows.find((item) => item.id === id && !item.isDeleted)
    if (!row && !complete) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- acts on the ?edit= query (outside React) once the rows have loaded, then strips it from the URL
    if (row && canEditVariationContent(user, project, managers)) setEditing(row)
    params.delete('edit')
    const rest = params.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`)
  }, [loading, complete, rows, user, project, managers])

  const live = useMemo(() => rows.filter((row) => !row.isDeleted), [rows])
  // Rulebook 1.52.0: every figure is `variationListTotals` / `variationTotals`.
  const totals = useMemo(() => variationListTotals(live), [live])
  /** No figure and no "No variations yet" before the variations were read, nor after a read that failed. */
  const rowsRead = !loading && !failed
  const counts = {
    all: live.length,
    open: live.filter((row) => row.status === 'open').length,
    submitted: live.filter((row) => row.status === 'submitted').length,
    closed: live.filter((row) => row.status === 'closed').length,
  }
  const sorted = useMemo(() => {
    const copy = [...live]
    if (tracker?.enabled) copy.sort(compareVariationTrackerOrder) // the tracker order (rulebook 1.63.0)
    else copy.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    return copy
  }, [live, tracker?.enabled])
  const visible = sorted.filter((row) => {
    if (!variationMatchesListFilter(row.status, filter)) return false
    const needle = search.trim().toLowerCase()
    if (!needle) return true
    const lines = [
      ...row.materials.map((line) => line.name),
      ...row.customLines.map((line) => line.name),
      ...row.subcontractorLines.map((line) => `${line.name} ${line.quoteNumber}`),
    ].join(' ')
    return `${row.voNumber} ${row.heading} ${row.description} ${lines}`.toLowerCase().includes(needle)
  })
  const selected = openId ? live.find((row) => row.id === openId) || null : null

  if (!allowed) {
    return (
      <div className="empty card pad">
        <h1>Variations</h1>
        <p>Variations are for admins and managers.</p>
      </div>
    )
  }

  const exportExcel = async () => {
    setExporting(true)
    try {
      // Every variation of the job (with or without lines), never only the filtered list.
      await downloadVariationsWorkbook({
        variations: rows,
        timeZone,
        currency,
        includeCost: showCost,
        companyName: organization?.name || '',
        jobNumber: project.jobNumber || '',
        jobName: project.siteName || '',
        generatedBy: displayUser(user),
        logoUrl: typeof orgDoc?.companyLogoURL === 'string' ? orgDoc.companyLogoURL : null,
      })
    } catch (err) {
      console.error('[variations] Excel export failed', err)
      toast(plainErrorReason(err) ? `The Excel file could not be made: ${plainErrorReason(err)}` : 'The Excel file could not be made.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      <section className="hero" data-hue={parentType === 'smallWork' ? 'sw' : 'proj'} style={{ padding: '22px 24px' }}>
        <div className="relative z-1">
          <p className="eb">{parentName}</p>
          <h1 className="big" style={{ fontSize: 32 }}>Variations</h1>
          <p style={{ opacity: 0.92, marginTop: 6, maxWidth: 640 }}>{VARIATION_HEADER_COPY}</p>
          <div className="stats" role="group" aria-label="Variation figures">
            {(['open', 'submitted', 'closed'] as const).map((status) => (
              <button
                key={status}
                type="button"
                className="st"
                aria-pressed={filter === status}
                onClick={() => setFilter(filter === status ? 'all' : status)}
                style={filter === status ? { background: 'rgba(255,255,255,0.3)' } : undefined}
              >
                <b>{rowsRead ? counts[status] : '—'}</b>
                <span>{STATUS_LABEL[status]}</span>
              </button>
            ))}
            <div className="st" aria-label={rowsRead ? `${totals.labourHours} labour hours` : undefined}>
              <b>{rowsRead ? hoursText(totals.labourHours) : '—'}</b>
              <span>Labour hours</span>
            </div>
            {showCost ? (
              <div className="st" aria-label={rowsRead ? `Total cost ${money(totals.costTotal)}` : undefined}>
                <b>{rowsRead ? money(totals.costTotal) : '—'}</b>
                <span>Total cost</span>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="seg" role="tablist" aria-label="Filter by status">
          {filters.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={filter === item.id} className={filter === item.id ? 'on' : ''} onClick={() => setFilter(item.id)}>
              {item.label} <span className="tabular-nums" style={{ opacity: 0.7 }}>{rowsRead ? counts[item.id] : '—'}</span>
            </button>
          ))}
        </div>
        <input
          className="input"
          type="search"
          aria-label="Search variations"
          placeholder="Search number, heading, items"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          style={{ minWidth: 200, flex: 1 }}
        />
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn sm ghost" onClick={() => void exportExcel()} disabled={exporting || live.length === 0}>
            {exporting ? 'Making Excel…' : 'Export Excel'}
          </button>
          {canTrack ? (
            <Link href={`${base}/variations/tracker`} className="btn sm tint">
              Open VO Tracker
            </Link>
          ) : null}
          {canEdit ? (
            <button type="button" className="btn sm primary" onClick={() => setEditing('new')}>New variation</button>
          ) : null}
        </div>
      </div>

      {uploads.length > 0 ? (
        <div className="stack" style={{ gap: 8 }} aria-live="polite">
          {uploads.map((job) => (
            <UploadBanner key={job.key} job={job} onDismiss={() => dismissUpload(job.key)} />
          ))}
        </div>
      ) : null}

      {filter !== 'all' ? (
        <p className="muted small" style={{ margin: 0 }}>{VARIATION_STATUS_COPY[filter]}</p>
      ) : null}
      {error || failed ? <p className="muted" role="alert">{error || VARIATIONS_NOT_LOADED}</p> : null}
      {loading ? <p className="muted">{VARIATIONS_LOADING}</p> : null}
      {rowsRead && visible.length === 0 ? (
        <div className="empty card pad">
          <h3>{live.length === 0 ? 'No variations yet' : 'Nothing matches'}</h3>
          <p>{live.length === 0 ? VARIATION_HEADER_COPY : 'Try another status or search.'}</p>
        </div>
      ) : (
        <div className="rows">
          {visible.map((row) => (
            <VariationRow key={row.id} row={row} timeZone={timeZone} money={showCost ? money : null} onClick={() => setOpenId(row.id)} />
          ))}
        </div>
      )}
      {editing && organization?.id && user ? (
        <VariationEditor
          existing={editing === 'new' ? null : editing}
          siblings={rows}
          trackerEnabled={Boolean(tracker?.enabled)}
          prefix={tracker?.prefix || 'VO-'}
          padding={tracker?.padding || 3}
          trades={trades}
          subcontractors={subcontractors.map((row) => ({ id: row.id, name: row.name }))}
          currency={currency}
          onClose={() => {
            setEditing(null)
            setEditStatus(null)
          }}
          onSave={(draft, files) =>
            saveEdit({
              editing,
              editStatus,
              draft,
              files,
              close: () => {
                setEditing(null)
                setEditStatus(null)
              },
            })
          }
        />
      ) : null}
      {selected && user ? (
        <VariationDrawer
          row={selected}
          canEdit={canEdit}
          canStatus={canStatus}
          viewerId={user.id}
          timeZone={timeZone}
          money={showCost ? money : null}
          showRemovedEvidence={canViewRemovedEvidence(staffAccountRole(user))}
          personName={(id) => {
            const person = users.find((row) => row.id === id)
            return person ? displayUser(person) : id || 'Unknown'
          }}
          onClose={() => setOpenId(null)}
          onEdit={(status) => {
            setEditStatus(status !== selected.status ? status : null)
            setEditing(selected)
            setOpenId(null)
          }}
          onStatus={async (status) => {
            if (!organization?.id) return
            try {
              await setVariationStatus({
                organizationId: organization.id,
                variation: selected,
                status,
                actor: { uid: user.id, name: displayUser(user) },
              })
            } catch (err) {
              console.error('[variations] status save failed', err)
              throw new Error(readableVariationError(err))
            }
            toast(`${selected.voNumber} saved`)
            setOpenId(null)
          }}
          onDelete={async () => {
            if (!organization?.id || !window.confirm(variationRemoveConfirmText(selected.voNumber))) return
            try {
              const warning = variationCopyWarning(await softDeleteVariation(organization.id, selected, user.id))
              if (warning) toast(warning)
              setOpenId(null)
            } catch (err) {
              console.error('[variations] removal failed', err)
              toast(readableVariationError(err))
            }
          }}
          onRemoveEvidence={async (evidenceId) => {
            if (!organization?.id) return
            const file = selected.evidence.find((item) => item.id === evidenceId)
            if (!file) return
            if (!canEdit && file.uploadedByUid !== user.id) return
            // Rulebook 1.25.0 §24: the Storage object is deleted only when fileDeletePermission allows it (the
            // uploader within the undo window, or an admin); otherwise the file is unlinked and kept for recovery.
            const deletion = fileDeletePermission({
              storagePath: file.storagePath,
              organizationId: organization.id,
              viewerUserId: user.id,
              viewerRole: staffAccountRole(user),
              nowMs: Date.now(),
              uploadedAtMs: file.uploadedAt instanceof Date ? file.uploadedAt.getTime() : null,
            })
            if (!window.confirm(deletion.allowed ? 'Remove this file?' : 'Remove this file from the variation? The file itself is kept.')) return
            // Rulebook 1.52.0: the removal is recorded first (`variationEvidenceRemovalWriteFields`: the link goes and
            // `{ path, name, removedBy, removedAt }` is added to `removedEvidence`), then the object is deleted — as
            // iOS does — so a failed delete never leaves a link to a missing file.
            try {
              await removeVariationEvidence({
                organizationId: organization.id,
                variation: selected,
                evidenceId,
                actorUid: user.id,
              })
            } catch (err) {
              console.error('[variations] evidence removal failed', err)
              toast(readableVariationError(err))
              return
            }
            if (deletion.allowed) await removeEvidenceObject(file.storagePath)
            else toast(FILE_KEPT_ON_REMOVE_COPY)
          }}
        />
      ) : null}
    </div>
  )
}

function PaperclipIcon() {
  return (
    <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  )
}

function VariationRow({
  row,
  timeZone,
  money,
  onClick,
}: {
  row: Variation
  timeZone: string
  money: ((amount: number) => string) | null
  onClick: () => void
}) {
  const t = variationTotals(row)
  const previous = variationPreviousNumbers(row)
  const hue = STATUS_HUE[row.status]
  const counts = [
    t.labourHours > 0 ? hoursText(t.labourHours) : null,
    t.materialsCount ? `${t.materialsCount} material${t.materialsCount === 1 ? '' : 's'}` : null,
    t.customCount ? `${t.customCount} custom` : null,
    t.subcontractorCount ? `${t.subcontractorCount} subcontractor${t.subcontractorCount === 1 ? '' : 's'}` : null,
  ].filter(Boolean)
  return (
    <button
      type="button"
      className="ritem accent"
      data-hue={hue}
      onClick={onClick}
      aria-label={`${row.voNumber}, ${row.heading}, ${STATUS_LABEL[row.status]}`}
      style={{ textAlign: 'left', alignItems: 'flex-start' }}
    >
      <span
        className="tabular-nums"
        style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: 15, color: 'var(--h)', background: 'var(--ht)', borderRadius: 12, padding: '8px 10px', minWidth: 74, textAlign: 'center', flexShrink: 0 }}
      >
        {row.voNumber || '—'}
      </span>
      <span className="grow" style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span className="t" style={{ whiteSpace: 'normal' }}>
          {row.heading || 'Untitled'}
          {row.origin === 'tracker' ? <span className="pill" style={{ marginLeft: 8, height: 22 }}>From tracker</span> : null}
          {previous.length ? (
            <span className="pill" style={{ marginLeft: 8, height: 22 }} title="Earlier numbers">was {previous.join(', ')}</span>
          ) : null}
        </span>
        {row.description ? (
          <span className="s" style={{ whiteSpace: 'normal', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {row.description}
          </span>
        ) : null}
        <span className="s" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'center', whiteSpace: 'normal' }}>
          {counts.length ? <span>{counts.join(' · ')}</span> : <span>No line items yet</span>}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }} aria-label={`${t.evidenceCount} evidence file${t.evidenceCount === 1 ? '' : 's'}`}>
            <PaperclipIcon /> {t.evidenceCount}
          </span>
          <span>
            {row.createdByName || 'Someone'} · {variationDateText(row.createdAt.getTime(), timeZone)}
          </span>
        </span>
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
        <span className="pill dot" data-hue={hue}>{STATUS_LABEL[row.status]}</span>
        {money ? <b className="tabular-nums" style={{ fontSize: 14 }}>{money(t.costTotal)}</b> : null}
      </span>
    </button>
  )
}


function VariationDrawer({
  row,
  canEdit,
  canStatus,
  viewerId,
  timeZone,
  money,
  onClose,
  onEdit,
  onStatus,
  onDelete,
  onRemoveEvidence,
  showRemovedEvidence,
  personName,
}: {
  row: Variation
  canEdit: boolean
  canStatus: boolean
  viewerId: string
  timeZone: string
  money: ((amount: number) => string) | null
  /** Rulebook 1.27.0 §24 `canViewRemovedEvidence`: admins only. */
  showRemovedEvidence: boolean
  personName: (userId: string) => string
  onClose: () => void
  /** Opens the editor; a status picked here and not saved is passed on and saved with the editor's Save. */
  onEdit: (status: VariationStatus) => void
  /** Saves the status picked here and closes the summary. */
  onStatus: (status: VariationStatus) => Promise<void>
  onDelete: () => Promise<void>
  onRemoveEvidence: (evidenceId: string) => Promise<void>
}) {
  const t = variationTotals(row)
  // Owner 25 Nov: the status buttons pick a status; Save (grey until it differs from the stored one) writes it.
  const [draftStatus, setDraftStatus] = useState<VariationStatus>(row.status)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  useEffect(() => {
    setDraftStatus(row.status)
    setSaveError(null)
  }, [row.id, row.status])
  const statusChanged = draftStatus !== row.status
  const confirmSubmitted = () =>
    draftStatus !== 'submitted' || window.confirm('This variation has gone to the client. Its number will be locked.')
  const close = () => {
    if (statusChanged && !window.confirm('Discard the status change?')) return
    onClose()
  }
  const save = async () => {
    if (!statusChanged || saving || !confirmSubmitted()) return
    setSaving(true)
    setSaveError(null)
    try {
      await onStatus(draftStatus)
    } catch (err) {
      setSaveError(plainErrorMessage(err, 'The status was not saved. Try again.'))
    } finally {
      setSaving(false)
    }
  }
  const when = (date: Date | null | undefined) => (date ? variationDateText(date.getTime(), timeZone) : '')
  const section = (title: string, empty: boolean, children: React.ReactNode) => (
    <section className="mt-4">
      <h3 className="h2">{title}</h3>
      {empty ? <p className="muted small">None</p> : children}
    </section>
  )
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" role="dialog" aria-modal="true" aria-label={`${row.voNumber} ${row.heading}`}>
      <aside className="h-full w-full max-w-md overflow-auto bg-(--card) p-5 shadow-xl">
        <div className="row" style={{ alignItems: 'center', gap: 8 }}>
          <h2 className="h2 grow">{row.voNumber}</h2>
          <span className="pill dot" data-hue={STATUS_HUE[row.status]}>{STATUS_LABEL[row.status]}</span>
          <button type="button" className="btn sm ghost" onClick={close}>Close</button>
        </div>
        <p className="mt-2 font-semibold">{row.heading}</p>
        {row.description ? <p className="muted" style={{ whiteSpace: 'pre-wrap' }}>{row.description}</p> : null}
        <div className="row mt-3" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="pill">{hoursText(t.labourHours)} labour</span>
          <span className="pill">{t.evidenceCount} evidence</span>
          {money ? <span className="pill" data-hue="proj">{money(t.costTotal)}</span> : null}
        </div>
        {canStatus ? (
          <div className="stack mt-3" style={{ gap: 4 }}>
            <span className="eyebrow">Status</span>
            <VariationStatusButtons label={`Status of ${row.voNumber}`} value={draftStatus} onChange={setDraftStatus} disabled={saving} />
          </div>
        ) : null}
        <p className="mt-2 small">{VARIATION_STATUS_COPY[draftStatus]}</p>
        {section(
          'Labour',
          row.labour.length === 0,
          row.labour.map((line) => (
            <p key={line.id}>
              {line.trade} · {variationLabourText(line)}
            </p>
          ))
        )}
        {section(
          'Materials',
          row.materials.length === 0,
          row.materials.map((line) => (
            <p key={line.id}>
              {line.name} · {line.quantity}
            </p>
          ))
        )}
        {section(
          'Custom items',
          row.customLines.length === 0,
          row.customLines.map((line) => (
            <p key={line.id}>
              <b>{line.name}</b> · {line.quantity} × {money ? money(line.cost) : '—'}
              {money ? ` = ${money(variationLineTotal(line))}` : ''}
              {line.description ? <span className="muted small" style={{ display: 'block' }}>{line.description}</span> : null}
            </p>
          ))
        )}
        {section(
          'Subcontractors',
          row.subcontractorLines.length === 0,
          row.subcontractorLines.map((line) => (
            <p key={line.id}>
              <b>{line.name}</b>
              {line.quoteNumber ? ` · Quote ${line.quoteNumber}` : ''} · {line.quantity} × {money ? money(line.cost) : '—'}
              {money ? ` = ${money(variationLineTotal(line))}` : ''}
            </p>
          ))
        )}
        <section className="mt-4">
          <h3 className="h2">Evidence</h3>
          {row.evidence.length === 0 ? <p className="muted small">No evidence yet</p> : null}
          <div className="grid g2">
            {row.evidence.map((file) => (
              <div key={file.id} className="card pad">
                <a href={safeExternalUrl(file.downloadURL) ?? undefined} target="_blank" rel="noreferrer">
                  {file.contentType.startsWith('image/') && safeExternalUrl(file.downloadURL) ? (
                    <img src={safeExternalUrl(file.downloadURL) ?? undefined} alt={file.fileName} style={{ width: '100%', borderRadius: 8 }} />
                  ) : null}
                  {file.fileName}
                </a>
                {fileReportAllowed({ surface: 'variation_evidence', viewerUserId: viewerId, uploadedByUserId: file.uploadedByUid }) ? (
                  <div>
                    <ReportFileLink fileRef={file.storagePath || file.downloadURL} surface="variation_evidence" parentId={row.id} fileName={file.fileName} />
                  </div>
                ) : null}
                {canEdit || file.uploadedByUid === viewerId ? (
                  <button type="button" className="btn sm ghost" onClick={() => void onRemoveEvidence(file.id)}>
                    Remove file
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </section>
        {showRemovedEvidence && (row.removedEvidence?.length ?? 0) > 0 ? (
          <>
            {/* Rulebook 1.27.0 §24: evidence unlinked from this variation, for an admin to find and restore. */}
            <h3 className="h2 mt-4">{removedEvidenceHeading(row.removedEvidence?.length ?? 0)}</h3>
            {(row.removedEvidence ?? []).map((item, index) => (
              <div key={`${item.path}-${index}`} className="card pad mt-2">
                <b>{item.name}</b>
                <p className="xs muted" style={{ wordBreak: 'break-all' }}>{item.path}</p>
                <p className="xs">
                  Removed by {personName(item.removedBy)}
                  {item.removedAt ? ` on ${when(item.removedAt)}` : ''}
                </p>
              </div>
            ))}
          </>
        ) : null}
        <h3 className="h2 mt-4">History</h3>
        <p>Raised by {row.createdByName} on {when(row.createdAt)}</p>
        {row.statusHistory.map((item, index) => (
          <p key={`${item.status}-${index}`}>{STATUS_LABEL[item.status as VariationStatus] ?? item.status} · {item.byName} · {when(item.at)}</p>
        ))}
        {row.numberHistory.map((item, index) => (
          <p key={`${item.from}-${index}`}>Renumbered {item.from} → {item.to} · {when(item.at)}</p>
        ))}
        {saveError ? <p className="mt-4 small" role="alert" style={{ color: 'var(--red, #b42318)' }}>{saveError}</p> : null}
        <div className="row mt-4" style={{ gap: 8 }}>
          {canStatus ? (
            <button
              type="button"
              className="btn sm primary"
              disabled={!statusChanged || saving}
              onClick={() => void save()}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          ) : null}
          {canEdit ? (
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                if (statusChanged && !confirmSubmitted()) return
                onEdit(draftStatus)
              }}
            >
              Edit
            </button>
          ) : null}
          {canEdit ? <button type="button" className="btn sm ghost" onClick={() => void onDelete()}>Remove</button> : null}
        </div>
      </aside>
    </div>
  )
}
