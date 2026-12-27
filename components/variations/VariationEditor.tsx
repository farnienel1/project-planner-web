'use client'

/**
 * The variation editor and its save path, shared by the Variations page (`VariationsWorkspace`) and the VO tracker
 * (`VariationTrackerScreen`, owner 7 Dec: "Edit items" opens this editor over the tracker). Moved here unchanged from
 * VariationsWorkspace.tsx: the same sheet, the same writes (`createVariation` / `updateVariation`, then
 * `setVariationStatus` for a status picked on the summary), the same evidence uploads with their progress banner, and
 * the same custom-trade save. A screen only holds which variation is open and shows the messages (`notify`).
 */
import { plainErrorMessage } from '@/lib/errors/plainError'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { VARIATION_UPLOAD_LEFT_MS, variationUploadErrorText, variationUploadLeftMessage } from '@/lib/variations/variationUploadStall'
import { uploadVariationEvidenceFile, variationEvidencePath } from '@/lib/firebase/storageUtils'
import { prepareClientUpload, uploadedPhotoName } from '@/lib/security/stripPhotoLocation'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { MissingDocumentError } from '@/lib/firebase/partialWrite'
import { isTimeoutError } from '@/lib/client/withTimeout'
import { VARIATION_EDIT_TIMEOUT_MESSAGE, variationSaveInTime } from '@/lib/variations/variationSaveLimit'
import {
  EVIDENCE_MAX_FILES,
  evidenceFileAllowed,
  type Variation,
  type VariationCustomLine,
  type VariationEvidence,
  type VariationLabourLine,
  type VariationMaterialLine,
  type VariationStatus,
  type VariationSubcontractorLine,
  type VariationTracker,
} from '@/lib/variations/variationModel'
import { newVariationNumberChoice, nextFreeVoNumber } from '@/lib/variations/variationNumbering'
import {
  lineHours,
  NewVariationSheet,
  withLineCost,
  type CustomLineDraft,
  type LabourLine,
  type MaterialLine,
  type SubcontractorLineDraft,
  type Unit,
} from '@/components/variations/NewVariationSheet'
import {
  addVariationEvidence,
  createVariation,
  removeEvidenceObject,
  saveCustomTrade,
  setVariationStatus,
  updateVariation,
  variationCopyWarning,
} from '@/lib/variations/variationStorage'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { useToast } from '@/components/ui/ToastProvider'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useAuthStore } from '@/lib/stores/authStore'
import { useMaterialCatalogStore } from '@/lib/stores/materialCatalogStore'
import { useOrganizationDocument } from '@/lib/stores/organizationDocumentStore'
import { jobNoticeManagerIds } from '@/lib/variations/variationAccess'
import type { Project, User } from '@/types'
import {
  currencySymbol,
  formatMoney,
  normalizeDocumentId,
  OFFLINE_ONLINE_ONLY_MESSAGE,
  personSignatureName,
  variationMaterialLineFields,
  variationMaterialQuantity,
  variationParentName,
  variationTradeOptions,
  typedMoney,
  organizationTimeZone,
  parsePayrollTimePolicyState,
  variationHourShortcuts,
} from '@/lib/canonical'

function displayUser(user: { firstName?: string; surname?: string; email?: string } | null): string {
  if (!user) return 'Someone'
  return personSignatureName(user) || 'Someone'
}

/** One evidence upload in progress (rulebook 1.52.0: progress and the real error are shown, never swallowed). */
type UploadItem = { id: string; name: string; progress: number; status: 'uploading' | 'done' | 'failed'; error?: string }
export type UploadJob = { key: string; voNumber: string; items: UploadItem[]; status: 'uploading' | 'linking' | 'done' | 'failed'; message?: string }

/** What a save tells the screen: the text, and whether it is a warning (the tracker shows warnings in red). */
export type VariationEditorNotify = (text: string, tone: 'ok' | 'warn') => void

/**
 * The editor's save path, as the Variations page has always run it. The screen keeps `editing` (the copy the sheet
 * opened with, or 'new') and `editStatus` (a status picked on the summary and not saved there; the tracker has none),
 * and passes `close` to clear them; `saveEdit` closes the sheet at the same moment as before.
 */
export function useVariationEditorSave({
  organizationId,
  user,
  project,
  parentType,
  rows,
  tracker,
  users,
  notify,
}: {
  organizationId: string | null | undefined
  user: User | null | undefined
  project: Project
  parentType: 'project' | 'smallWork'
  rows: Variation[]
  tracker: VariationTracker | null
  users: User[]
  notify: VariationEditorNotify
}) {
  const [trades, setTrades] = useState<string[]>([])
  const [uploads, setUploads] = useState<UploadJob[]>([])
  const parentName = variationParentName(project)
  const toast = useToast()
  const pageOpen = useRef(true)
  useEffect(() => {
    pageOpen.current = true
    return () => {
      pageOpen.current = false
    }
  }, [])

  // Leaving the page while evidence is still uploading would lose it: ask first.
  const uploading = uploads.some((job) => job.status === 'uploading' || job.status === 'linking')
  useEffect(() => {
    if (!uploading) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [uploading])

  const patchJob = (key: string, update: (job: UploadJob) => UploadJob) =>
    setUploads((prev) => prev.map((job) => (job.key === key ? update(job) : job)))

  /**
   * Rulebook 1.52.0: evidence uploads after the variation is saved (the sheet closes straight away). Every file is a
   * resumable upload with progress that is cancelled on a stall; the uploaded files are then linked in one transaction
   * (`addVariationEvidence`, tried twice). A file that could not be linked is deleted again (its uploader, inside the
   * §24 undo window), so nothing is left unlinked in Storage.
   */
  const runUploads = async (variation: Variation, files: File[]) => {
    if (!organizationId || !user || files.length === 0) return
    const key = newUuid()
    const items: UploadItem[] = files.map((file) => ({ id: newUuid(), name: file.name, progress: 0, status: 'uploading' }))
    setUploads((prev) => [...prev, { key, voNumber: variation.voNumber, items, status: 'uploading' }])
    // The card with the progress goes when another page is opened; the toast belongs to the frame around the pages.
    const tellIfLeft = (missing: number, advice?: string) => {
      if (pageOpen.current || missing === 0) return
      toast(variationUploadLeftMessage({ voNumber: variation.voNumber, jobName: parentName, missing, total: files.length, advice }), VARIATION_UPLOAD_LEFT_MS)
    }
    const results = await Promise.all(
      files.map(async (file, index): Promise<VariationEvidence | null> => {
        const itemId = items[index].id
        const setItem = (patch: Partial<UploadItem>) =>
          patchJob(key, (job) => ({ ...job, items: job.items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)) }))
        try {
          const prepared = await prepareClientUpload(file, 'variation')
          if (prepared.error) throw new Error(prepared.error)
          const storagePath = variationEvidencePath(organizationId, project.id, prepared.file.name)
          const uploaded = await uploadVariationEvidenceFile(storagePath, prepared.file, prepared.file.type, {
            onProgress: (fraction) => setItem({ progress: fraction }),
          })
          setItem({ progress: 1, status: 'done' })
          return {
            id: newUuid(),
            fileName: uploadedPhotoName(file, prepared.file),
            contentType: uploaded.contentType,
            sizeBytes: uploaded.sizeBytes,
            storagePath: uploaded.storagePath,
            downloadURL: uploaded.downloadURL,
            uploadedByUid: user.id,
            uploadedAt: new Date(),
          }
        } catch (err) {
          console.error(`[variations] evidence upload failed for ${file.name}`, err)
          setItem({ status: 'failed', error: readableUploadError(err) })
          return null
        }
      })
    )
    const uploaded = results.filter((item): item is VariationEvidence => Boolean(item))
    if (uploaded.length === 0) {
      patchJob(key, (job) => ({ ...job, status: 'failed', message: 'No evidence was added. Open the variation and add the files again.' }))
      tellIfLeft(files.length)
      return
    }
    patchJob(key, (job) => ({ ...job, status: 'linking' }))
    // Review of #330, HIGH 1: only files proven NOT on the variation (refused for the 10-file limit, or absent from a
    // fresh read after a failed link) are deleted again; a file already on the stored list is linked and kept.
    const linked = await addVariationEvidence({ organizationId, variation, entries: uploaded, actorUid: user.id })
    await Promise.all(linked.notLinked.map((path) => removeEvidenceObject(path)))
    const missing = files.length - linked.linked.length
    const kept = uploaded.length - linked.linked.length - linked.notLinked.length
    if (linked.error) console.error('[variations] evidence could not be linked to the variation', linked.error)
    patchJob(key, (job) => ({
      ...job,
      status: missing > 0 ? 'failed' : 'done',
      message:
        missing === 0
          ? `${linked.linked.length} evidence file${linked.linked.length === 1 ? '' : 's'} added.`
          : linked.error
            ? `${linked.linked.length} of ${files.length} files added to ${variation.voNumber}: ${plainErrorMessage(linked.error, 'the variation could not be updated').replace(/\.$/, '')}.${kept > 0 ? ' Files whose link could not be checked are kept for an admin to restore.' : linked.error instanceof MissingDocumentError ? '' : ' Add the others again.'}`
            : `${linked.linked.length} of ${files.length} files added.${linked.notLinked.length ? ' A variation holds 10 files.' : ''}`,
    }))
    if (linked.copiesFailed.length) notify(variationCopyWarning({ copiesFailed: linked.copiesFailed }) || '', 'warn')
    // Last, because the frame shows one toast at a time.
    tellIfLeft(
      missing,
      linked.error instanceof MissingDocumentError
        ? 'The variation is no longer there.'
        : kept > 0
          ? 'Open the variation and see which ones are there before you add any again.'
          : !linked.error && linked.notLinked.length
            ? 'A variation holds 10 files.'
            : undefined
    )
  }

  /** The editor's Save: exactly the Variations page's save, then `close`, the message, the uploads and new trades. */
  const saveEdit = async ({
    editing,
    editStatus,
    draft,
    files,
    close,
  }: {
    editing: Variation | 'new'
    editStatus: VariationStatus | null
    draft: EditorDraft
    files: File[]
    close: () => void
  }) => {
    if (!organizationId || !user) return
    let saved: Variation
    let warning: string | null = null
    try {
      if (editing === 'new') {
        // A second press keeps what the first one saved after all (`createVariation` knows the id).
        const created = await variationSaveInTime((stillWanted) => createVariation({
          stillWanted,
          id: draft.id,
          organizationId,
          parentType,
          parentId: project.id,
          parentName,
          origin: 'app',
          voNumber: draft.voNumber,
          heading: draft.heading,
          description: draft.description,
          labour: draft.labour,
          materials: draft.materials,
          customLines: draft.customLines,
          subcontractorLines: draft.subcontractorLines,
          evidence: [],
          actor: { uid: user.id, name: displayUser(user) },
          users,
          managerIds: jobNoticeManagerIds(project, useOperativeStore.getState().managers, users),
          existingRows: rows,
          tracker: tracker ?? undefined,
        }))
        saved = created
        warning = variationCopyWarning(created.saveOutcome)
      } else {
        // Review of #330, HIGH 2: `editing` is the copy the sheet opened with; only the fields the user changed
        // from it are written, so a renumber, a status change or evidence linked meanwhile is never undone.
        saved = { ...editing, ...draft }
        warning = variationCopyWarning(
          await variationSaveInTime(
            (stillWanted) => updateVariation({ organizationId, actorUid: user.id, variation: saved, base: editing, stillWanted }),
            VARIATION_EDIT_TIMEOUT_MESSAGE
          )
        )
      }
    } catch (err) {
      console.error('[variations] save failed', err)
      throw err instanceof MissingDocumentError || isTimeoutError(err) ? err : new Error(readableVariationError(err))
    }
    // A status picked on the summary before Edit is saved now, after the edits (owner 25 Nov), from the copy
    // just saved, so only the status fields are written.
    if (editing !== 'new' && editStatus && editStatus !== saved.status) {
      try {
        saved = await variationSaveInTime((stillWanted) => setVariationStatus({
          stillWanted,
          organizationId,
          variation: saved,
          status: editStatus,
          actor: { uid: user.id, name: displayUser(user) },
        }))
      } catch (err) {
        console.error('[variations] status save failed', err)
        warning = isTimeoutError(err)
          ? `${saved.voNumber} updated, but its status may not be changed yet. Check your connection and look at it again.`
          : `${saved.voNumber} updated, but its status was not changed: ${readableVariationError(err)}`
      }
    }
    // The sheet closes now; evidence carries on uploading with its progress on the list.
    close()
    notify(warning || (editing === 'new' ? `${saved.voNumber} saved as open` : `${saved.voNumber} updated`), warning ? 'warn' : 'ok')
    if (files.length) void runUploads(saved, files)
    try {
      if (draft.customTrades?.length) {
        let next = trades
        for (const trade of draft.customTrades) {
          next = await saveCustomTrade(organizationId, trade)
        }
        setTrades(next)
      }
    } catch {
      notify('Variation saved. The new trade was not added to the company list.', 'warn')
    }
  }

  const dismissUpload = useCallback((key: string) => setUploads((prev) => prev.filter((item) => item.key !== key)), [])

  return { trades, setTrades, uploads, dismissUpload, saveEdit }
}

export function UploadBanner({ job, onDismiss }: { job: UploadJob; onDismiss: () => void }) {
  const done = job.items.filter((item) => item.status === 'done').length
  const progress = job.items.reduce((sum, item) => sum + item.progress, 0) / Math.max(1, job.items.length)
  const hue = job.status === 'failed' ? 'red' : job.status === 'done' ? 'green' : 'blue'
  const title =
    job.status === 'uploading'
      ? `Uploading evidence for ${job.voNumber} — ${done} of ${job.items.length}`
      : job.status === 'linking'
        ? `Adding evidence to ${job.voNumber}…`
        : job.message || ''
  return (
    <div className="card pad" data-hue={hue} style={{ padding: '12px 16px', boxShadow: 'inset 4px 0 0 var(--h), var(--sh)' }}>
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <b className="grow small">{title}</b>
        {job.status === 'done' || job.status === 'failed' ? (
          <button type="button" className="btn sm ghost" onClick={onDismiss}>Dismiss</button>
        ) : null}
      </div>
      {job.status === 'uploading' || job.status === 'linking' ? (
        <div
          role="progressbar"
          aria-label={`Evidence upload for ${job.voNumber}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          style={{ height: 6, borderRadius: 999, background: 'var(--soft2)', marginTop: 8, overflow: 'hidden' }}
        >
          <div style={{ width: `${Math.round(progress * 100)}%`, height: '100%', background: 'var(--h)', transition: 'width 0.2s' }} />
        </div>
      ) : null}
      {job.items.some((item) => item.status === 'failed') ? (
        <ul className="xs" style={{ margin: '8px 0 0', paddingLeft: 18 }}>
          {job.items
            .filter((item) => item.status === 'failed')
            .map((item) => (
              <li key={item.id}>
                <b>{item.name}</b>: {item.error}
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  )
}

export function readableVariationError(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code?: string }).code) : ''
  if (code === 'permission-denied' || /insufficient permissions/i.test(error instanceof Error ? error.message : '')) {
    return 'The server refused it. An organisation admin or manager needs to save variations.'
  }
  // Variations are saved online only (`offlineActionAllowed`): no answer from the server is said in its words.
  if (code === 'unavailable') return OFFLINE_ONLINE_ONLY_MESSAGE
  return plainErrorMessage(error, 'Could not save the variation.')
}

function readableUploadError(error: unknown): string {
  return variationUploadErrorText(error)
}

export type EditorDraft = {
  /** A new variation's id, one per opened form: Save pressed again is the same variation. Never set on an edit. */
  id?: string
  voNumber: string
  heading: string
  description: string
  labour: VariationLabourLine[]
  materials: VariationMaterialLine[]
  customLines: VariationCustomLine[]
  subcontractorLines: VariationSubcontractorLine[]
  customTrades?: string[]
}

export function VariationEditor({
  existing,
  siblings,
  trackerEnabled,
  prefix,
  padding,
  trades,
  subcontractors,
  currency,
  onClose,
  onSave,
  focusOnOpen = false,
  closeOnEscape = false,
}: {
  existing: Variation | null
  siblings: Variation[]
  trackerEnabled: boolean
  prefix: string
  padding: number
  trades: string[]
  subcontractors: { id: string; name: string }[]
  currency: string
  onClose: () => void
  onSave: (draft: EditorDraft, files: File[]) => Promise<void>
  /** The tracker only (owner 7 Dec): focus moves into the sheet when it opens. The Variations page passes nothing. */
  focusOnOpen?: boolean
  /** The tracker only: Esc closes the sheet as Cancel does (nothing saved). The Variations page passes nothing. */
  closeOnEscape?: boolean
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (focusOnOpen) dialogRef.current?.focus({ preventScroll: true })
  }, [focusOnOpen])
  // Rulebook 1.168.0: made once when the form opens. An earlier press whose answer was lost may have saved this very
  // variation, so its own row never counts against its number.
  const [newId, setNewId] = useState(newUuid)
  /** The save is running: the sheet stays until it is answered, or a sheet opened since would be closed by it. */
  const saveRunning = useRef(false)
  const others = siblings.filter((row) => normalizeDocumentId(row.id) !== normalizeDocumentId(newId))
  const suggested = nextFreeVoNumber(others, prefix, padding)
  const tradeOptions = variationTradeOptions(trades)
  // `variationHourShortcuts`: half a day, a day and a day + 2 of the working hours in effect today.
  const [openedAt] = useState(() => new Date())
  const { data: organizationData } = useOrganizationDocument()
  // The company's material list, offered while a material's name is typed. One that cannot be read offers nothing.
  const organizationId = useAuthStore((state) => state.organization?.id)
  const { items: materialCatalogue, loadItems } = useMaterialCatalogStore()
  useEffect(() => {
    if (organizationId) void loadItems(organizationId)
  }, [organizationId, loadItems])
  const hourPresets = useMemo(() => {
    const timeZone = organizationTimeZone(typeof organizationData?.countryCode === 'string' ? organizationData.countryCode : null)
    return variationHourShortcuts({
      policy: organizationData ? parsePayrollTimePolicyState(organizationData, timeZone) : null,
      dayKey: dayKeyInZone(openedAt, timeZone),
    })
  }, [organizationData, openedAt])
  // Rulebook 1.52.0: a labour line keeps its crew (2 × 4h), read back from the stored row.
  const initialLabour: LabourLine[] = (existing?.labour || []).map((line) => ({
    id: line.id,
    trade: line.trade,
    operatives: line.operatives ?? 1,
    hoursEach: line.hoursEach ?? line.hours,
    ...(line.operatives == null ? { storedHours: line.hours } : {}),
  }))
  const initialMaterials: MaterialLine[] = (existing?.materials || []).map((line) => materialDraft(line))
  const initialCustomLines: CustomLineDraft[] = (existing?.customLines || []).map((line) => ({
    id: line.id,
    name: line.name,
    description: line.description,
    quantity: String(line.quantity),
    cost: String(line.cost),
    storedCost: line.cost,
  }))
  const initialSubcontractorLines: SubcontractorLineDraft[] = (existing?.subcontractorLines || []).map((line) => ({
    id: line.id,
    subcontractorId: line.subcontractorId,
    name: line.name,
    quoteNumber: line.quoteNumber,
    quantity: String(line.quantity),
    cost: String(line.cost),
    storedCost: line.cost,
  }))
  const storedMaterials = new Map((existing?.materials || []).map((line) => [line.id, line]))
  const storedLabour = new Map((existing?.labour || []).map((line) => [line.id, line]))

  return (
    <div
      ref={dialogRef}
      // The sheet sits above the tracker's own overlay (z-30) and is not inside it, so it never becomes the scroll
      // parent the tracker's touch drag scrolls.
      className={`fixed inset-0 z-50 grid place-items-end bg-black/40 sm:place-items-center${focusOnOpen ? ' outline-none' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={existing ? 'Edit variation' : 'New variation'}
      tabIndex={focusOnOpen ? -1 : undefined}
      onKeyDown={
        closeOnEscape
          ? (event) => {
              if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
              event.stopPropagation()
              if (!saveRunning.current) onClose()
            }
          : undefined
      }
    >
      <div className="h-[min(100dvh,920px)] w-full max-w-lg overflow-hidden bg-(--bg) shadow-2xl sm:rounded-3xl">
        <NewVariationSheet
          parentName="this job"
          defaultVoNumber={existing?.voNumber || suggested}
          suggestedVoNumber={existing ? undefined : suggested}
          // Owner 26 Nov: a new variation's number is pre-filled with the next number and can be changed, tracker on
          // or off; an existing variation keeps its number (renumbering is the tracker's).
          voNumberLocked={Boolean(existing)}
          voNumberNote={existing ? 'fixed' : trackerEnabled ? 'next in tracker' : 'next number'}
          trades={tradeOptions}
          recentTrades={tradeOptions.slice(0, 5)}
          hourPresets={hourPresets}
          materialCatalogue={materialCatalogue}
          initialHeading={existing?.heading || ''}
          initialDescription={existing?.description || ''}
          initialLabour={initialLabour}
          initialMaterials={initialMaterials}
          initialCustomLines={initialCustomLines}
          initialSubcontractorLines={initialSubcontractorLines}
          subcontractors={subcontractors}
          currencySymbol={currencySymbol(currency)}
          formatCost={(amount) => formatMoney(amount, currency)}
          savedEvidenceCount={existing?.evidence.length || 0}
          title={existing ? `Edit ${existing.voNumber}` : 'New variation'}
          onCancel={onClose}
          onCustomTrade={() => {
            /* persisted from the saved labour line if it is new */
          }}
          onSave={async (draft) => {
            // What is saved is exactly what the field shows (owner 26 Nov), checked against every variation of the
            // job, deleted included (`variationNumberTaken`); an existing variation keeps its stored number.
            let voNumber = existing?.voNumber || ''
            if (!existing) {
              const choice = newVariationNumberChoice(draft.voNumber, others)
              if (choice.error) throw new Error(choice.error)
              voNumber = choice.voNumber
            }
            const files = draft.evidence.map((item) => item.file)
            const problem = files.map((file) => evidenceFileAllowed(file)).find(Boolean)
            if (problem) throw new Error(problem)
            if ((existing?.evidence.length || 0) + files.length > EVIDENCE_MAX_FILES) {
              throw new Error('A variation can hold 10 files.')
            }
            const known = new Set(tradeOptions.map((trade) => trade.toLowerCase()))
            const customTrades = Array.from(
              new Set(
                draft.labour
                  .map((line) => line.trade.trim())
                  .filter((trade) => trade && !known.has(trade.toLowerCase()))
              )
            )
            saveRunning.current = true
            await onSave(
              {
                ...(existing ? {} : { id: newId }),
                voNumber,
                heading: draft.heading.trim(),
                description: draft.description.trim(),
                labour: draft.labour
                  .filter((line) => line.hoursEach > 0)
                  .map((line): VariationLabourLine => {
                    const stored = storedLabour.get(line.id)
                    // An untouched line stays exactly as stored.
                    if (stored && line.trade === stored.trade && line.operatives === (stored.operatives ?? 1) && line.hoursEach === (stored.hoursEach ?? stored.hours)) return stored
                    return {
                      id: line.id || newUuid(),
                      trade: line.trade,
                      hours: lineHours(line),
                      operatives: line.operatives || 1,
                      hoursEach: line.hoursEach,
                    }
                  }),
                materials: draft.materials
                  .filter((line) => line.name.trim())
                  .map((line): VariationMaterialLine => {
                    const stored = storedMaterials.get(line.id)
                    if (stored && line.legacyText != null && line.name.trim() === stored.name) return stored
                    if (stored && stored.quantityValue == null && line.name.trim() === stored.name && sameQuantity(stored, line)) return stored
                    // Rulebook 1.52.0 `variationMaterialLineFields`: the number and its unit, with the text older builds read.
                    const fields = variationMaterialLineFields({ id: line.id || newUuid(), name: line.name, quantity: line.quantity, unit: line.unit })
                    return fields
                  }),
                customLines: draft.customLines.map((line) => ({
                  id: line.id || newUuid(),
                  name: line.name.trim(),
                  description: line.description.trim(),
                  quantity: Number(line.quantity.replace(',', '.')) || 1,
                  cost: typedMoney(withLineCost(line).cost).amount ?? 0,
                })),
                subcontractorLines: draft.subcontractorLines.map((line) => ({
                  id: line.id || newUuid(),
                  subcontractorId: line.subcontractorId,
                  name: line.name.trim(),
                  quoteNumber: line.quoteNumber.trim(),
                  quantity: Number(line.quantity.replace(',', '.')) || 1,
                  cost: typedMoney(withLineCost(line).cost).amount ?? 0,
                })),
                customTrades,
              },
              files
            ).catch((error: unknown) => {
              // Saved by an earlier press and removed since: the next press adds what was typed as a variation of its own.
              if (!existing && error instanceof MissingDocumentError) setNewId(newUuid())
              throw error
            }).finally(() => {
              saveRunning.current = false
            })
          }}
        />
      </div>
    </div>
  )
}

const MATERIAL_UNITS: Unit[] = ['no', 'm', 'box', 'kg']

/** A stored material line in the editor: the number and unit, or the stored text when it is not a quantity. */
function materialDraft(line: VariationMaterialLine): MaterialLine {
  const q = variationMaterialQuantity(line as unknown as Record<string, unknown>)
  if (q.quantityValue == null) return { id: line.id, name: line.name, quantity: '', unit: 'no', legacyText: line.quantity }
  const unit = (MATERIAL_UNITS as string[]).includes(q.unit) ? (q.unit as Unit) : 'no'
  return { id: line.id, name: line.name, quantity: String(q.quantityValue), unit }
}

function sameQuantity(stored: VariationMaterialLine, line: MaterialLine): boolean {
  const q = variationMaterialQuantity(stored as unknown as Record<string, unknown>)
  return q.quantityValue != null && String(q.quantityValue) === line.quantity && q.unit === line.unit
}
