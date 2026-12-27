'use client'

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { Operative, Qualification } from '@/types'
import { IosFormModal } from '@/components/ios/primitives'
import { Button } from '@/components/ui'
import { qualificationCertificatePath, uploadFile } from '@/lib/firebase/storageUtils'
import { prepareClientUpload } from '@/lib/security/stripPhotoLocation'
import {
  CertificatesNotLinkedError,
  QUALIFICATION_CERT_ACCEPT,
  QUALIFICATION_CERT_HINT,
  certificateUrlForQualification,
  dateFromLocalInputValue,
  formatCertificateSaveError,
  localDateInputValue,
  persistQualificationsThenCertificates,
  qualificationCertificateFileError,
} from '@/lib/qualifications/certificateUpload'
import { QualificationLibraryBrowser } from './QualificationLibraryBrowser'
import { ReportFileLink } from '@/components/fileReports/ReportFileLink'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { settingsDraftIsDirty } from '@/lib/settings/settingsDirty'
import { Chip } from '@/components/ui/page'
import { ProfileIcon } from '@/components/users/profile-ui'
import { safeExternalUrl } from '@/lib/canonical/uploadPolicy'
import { qualificationExpiryDate, withQualificationExpiry } from '@/lib/canonical/operativeQualifications'
import { QUALIFICATION_ROW_NOT_LINKED_MESSAGE } from '@/lib/canonical/qualificationLibrary'

type LinkedOperative = Operative
/** Saves the qualifications section; false when it did not save (the section says why). Null: nothing to save. */
export type UnsavedQualificationsSave = RefObject<(() => Promise<boolean>) | null>

/**
 * Profile look only: the existing file input inside a dashed "Choose file" area (a label, so a click opens the same
 * picker). The input itself, its accept list, limits and onChange are unchanged. Default look: the input as before.
 */
function wrapFile(pv: boolean, disabled: boolean, input: ReactNode) {
  if (!pv) return input
  return (
    <label className={disabled ? 'up-drop disabled' : 'up-drop'}>
      <ProfileIcon name="upload" />
      <span>
        <b>Choose file</b>
        <small>{QUALIFICATION_CERT_HINT}</small>
      </span>
      {input}
    </label>
  )
}

export function OperativeQualificationsEditor({
  linked,
  templates,
  saving,
  onSave,
  organizationId,
  canManageOrg,
  showReportLink = false,
  variant,
  unsavedSave,
  onDiscard,
  notLinkedMessage,
}: {
  linked?: LinkedOperative
  /** Why there is no row (`qualificationRowPlan`'s message). */
  notLinkedMessage?: string | null
  templates: Qualification[]
  saving: boolean
  /**
   * `baseline` is the row as this editor loaded it (review of #415): the store writes only what the person changed
   * against it, so changes another device made meanwhile are kept.
   */
  onSave: (next: LinkedOperative, baseline: LinkedOperative | undefined) => Promise<void>
  organizationId: string
  canManageOrg: boolean
  /** `fileReportAllowed` for this person's certificates. */
  showReportLink?: boolean
  /**
   * `profile`: the Edit user look (docs/design/user-profile-ui/). Same controls, handlers, limits and text; only the
   * styling and the layout of each card change. My Qualifications keeps the default look.
   */
  variant?: 'profile'
  /** For a page with a Save of its own: set while something here is not saved yet, so that Save takes it along. */
  unsavedSave?: UnsavedQualificationsSave
  /** "Discard these changes" was pressed: the page takes its own message away. */
  onDiscard?: () => void
}) {
  const pv = variant === 'profile'
  const timeZone = useOrganizationTimeZone()
  const [draft, setDraft] = useState(linked)
  // The row as loaded: refreshed with the draft whenever nothing is being edited.
  const [baseline, setBaseline] = useState(linked)
  // `editing` stops a live update replacing the draft; `dirty` (below) is whether it differs from what is saved.
  const [editing, setDirty] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [pendingFiles, setPendingFiles] = useState<Record<string, File>>({})
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({})
  const [localError, setLocalError] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerSelected, setPickerSelected] = useState<string[]>([])

  useEffect(() => {
    if (editing) return
    setDraft(linked)
    setBaseline(linked)
    setPendingFiles({})
    setLocalError(null)
  }, [linked, editing])

  const dirty = editing && (Object.keys(pendingFiles).length > 0 || settingsDraftIsDirty(linked, draft))

  useEffect(() => {
    const next: Record<string, string> = {}
    for (const [qualificationId, file] of Object.entries(pendingFiles)) {
      next[qualificationId] = URL.createObjectURL(file)
    }
    setPreviewUrls(next)
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url)
    }
  }, [pendingFiles])

  const openPicker = () => {
    setPickerSelected([])
    setLocalError(null)
    setPickerOpen(true)
  }

  const availableTemplates = templates.filter(
    (row) => !draft?.qualifications.some((assigned) => assigned.id === row.id)
  )

  /** The save on its way, for the page's own Save: pressed meanwhile, it waits for this one, so no file goes up twice. */
  const running = useRef<Promise<boolean> | null>(null)
  const saveRow = (row: LinkedOperative): Promise<boolean> => {
    running.current ??= writeRow(row).finally(() => {
      running.current = null
    })
    return running.current
  }

  /** Saves the row with every chosen certificate. False (and the reason on the page) when it did not save. */
  const writeRow = async (draft: LinkedOperative): Promise<boolean> => {
    if (!organizationId) {
      setLocalError('Could not save qualifications. Organisation is missing.')
      return false
    }
    setLocalError(null)
    setUploading(true)
    try {
      const { certificateUrls } = await persistQualificationsThenCertificates({
        pending: pendingFiles,
        existingUrls: draft.qualificationCertificateURLs,
        saveAssignment: () => onSave(draft, baseline),
        uploadOne: async (qualificationId, file) => {
          const prepared = await prepareClientUpload(file, 'certificate')
          if (prepared.error) throw new Error(prepared.error)
          const path = qualificationCertificatePath(organizationId, draft.id, qualificationId, prepared.file.name)
          return uploadFile(path, prepared.file, prepared.file.type)
        },
        saveCertificateUrls: (urls) => onSave({ ...draft, qualificationCertificateURLs: urls }, baseline),
      })
      const next = { ...draft, qualificationCertificateURLs: certificateUrls }
      setDraft(next)
      setPendingFiles({})
      setDirty(false)
      return true
    } catch (err: unknown) {
      if (err instanceof CertificatesNotLinkedError) {
        // Review of #415: keep what uploaded as the draft's links ("uploaded, waiting for the server") and drop those
        // files from the queue, so the next Save writes the links and never uploads a second copy.
        setDraft((current) => (current ? { ...current, qualificationCertificateURLs: err.certificateUrls } : current))
        setPendingFiles((current) => {
          const next = { ...current }
          for (const uploadedId of err.uploadedIds) delete next[uploadedId]
          return next
        })
        setDirty(true)
        setLocalError(err.message)
      } else {
        setLocalError(formatCertificateSaveError(err))
      }
      return false
    } finally {
      setUploading(false)
    }
  }

  useEffect(() => {
    if (!unsavedSave) return
    unsavedSave.current = dirty && draft ? () => saveRow(draft) : null
    return () => {
      unsavedSave.current = null
    }
  })

  const handlePickerSave = async () => {
    if (!draft) return
    const added = availableTemplates.filter((row) => pickerSelected.includes(row.id))
    if (added.length === 0) {
      setPickerOpen(false)
      return
    }
    const next = { ...draft, qualifications: [...draft.qualifications, ...added] }
    setDraft(next)
    setDirty(true)
    setPickerOpen(false)
    setPickerSelected([])
    // With the certificates chosen on the cards already: this save says "Saved" for them too.
    await saveRow(next)
  }

  const picker = pickerOpen ? (
    <IosFormModal
      title="Add qualifications"
      width="md"
      onCancel={() => {
        setPickerOpen(false)
        setPickerSelected([])
      }}
      footer={
        availableTemplates.length === 0 || pickerSelected.length === 0 ? null : (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handlePickerSave()}
            className="w-full rounded-xl bg-(--blue) py-3 text-[16px] font-semibold text-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : pickerSelected.length > 1 ? `Save (${pickerSelected.length})` : 'Save'}
          </button>
        )
      }
    >
      {availableTemplates.length === 0 ? (
        <p className="text-[15px] text-(--ink3)">
          {templates.length === 0
            ? canManageOrg
              ? 'No qualification templates yet. Click Add to create one for the organisation.'
              : 'No qualification templates yet. Ask someone who can manage qualifications to add them.'
            : 'Every organisation qualification is already on this profile.'}
        </p>
      ) : (
        <QualificationLibraryBrowser
          items={availableTemplates}
          selectedIds={pickerSelected}
          onToggle={(id) =>
            setPickerSelected((current) =>
              current.includes(id) ? current.filter((row) => row !== id) : [...current, id]
            )
          }
          hint={
            <p className="text-[13px] text-(--ink3)">
              Search or filter, click + to choose a qualification, then Save. Set expiry dates and
              certificates on the cards after saving.
            </p>
          }
        />
      )}
    </IosFormModal>
  ) : null

  if (!linked || !draft) {
    return (
      <div className={pv ? 'up-qempty' : 'rounded-[18px] bg-(--card) p-6 shadow-(--sh)'}>
        <p className={pv ? undefined : 'text-[18px] font-semibold'}>{pv ? <b>Profile not linked</b> : 'Profile not linked'}</p>
        <p className={pv ? undefined : 'mt-2 text-[15px] text-(--ink3)'}>
          {notLinkedMessage || QUALIFICATION_ROW_NOT_LINKED_MESSAGE}
        </p>
      </div>
    )
  }

  if (draft.qualifications.length === 0) {
    return (
      <>
        <div className={pv ? 'up-qempty' : 'rounded-[18px] bg-(--card) p-6 shadow-(--sh)'}>
          <p className={pv ? undefined : 'text-[15px] text-(--ink3)'}>
            {templates.length === 0
              ? 'No qualifications have been set up for your organisation yet. Ask a manager or admin to add qualification templates.'
              : 'No qualifications on this profile yet. Click Add qualifications to pick from the organisation library, then set expiry dates and certificates below.'}
          </p>
          <Button variant="primary" className={pv ? undefined : 'mt-4'} onClick={openPicker}>
            Add qualifications
          </Button>
        </div>
        {picker}
      </>
    )
  }

  const patch = (updater: (current: LinkedOperative) => LinkedOperative) => {
    setDraft((current) => (current ? updater(current) : current))
    setDirty(true)
  }

  return (
    <div className="space-y-4">
      <div
        className={
          pv
            ? 'up-qbar'
            : 'sticky bottom-20 z-10 flex flex-wrap items-center justify-end gap-3 rounded-[18px] bg-[color-mix(in_srgb,var(--card)_95%,transparent)] p-3 shadow-(--sh) backdrop-blur-sm lg:bottom-4'
        }
      >
        <Button variant="ghost" disabled={saving || uploading} onClick={openPicker}>
          Add qualifications
        </Button>
        <Button variant="primary" disabled={saving || uploading || !dirty} onClick={() => void saveRow(draft)}>
          {uploading || saving ? 'Saving…' : dirty ? 'Save' : 'Saved'}
        </Button>
      </div>
      {localError ? <p className={pv ? 'up-err' : 'text-sm font-medium text-red-600'}>{localError}</p> : null}
      {localError && dirty ? (
        <button
          type="button"
          disabled={saving || uploading}
          // The way out when a certificate keeps being refused: the row and the files go back to what is stored.
          onClick={() => {
            setDirty(false)
            onDiscard?.()
          }}
          className={pv ? 'up-lk rd' : 'text-sm font-semibold text-red-600'}
        >
          Discard these changes
        </button>
      ) : null}
      {dirty ? (
        <p className={pv ? 'up-f-hint' : 'text-right text-[13px] text-amber-700'} style={pv ? { textAlign: 'right', color: 'var(--pu-c-amber-ink)' } : undefined}>
          Unsaved changes — click Save to keep expiry dates and certificates.
        </p>
      ) : null}
      <div inert={saving || uploading} className={pv ? 'up-qgrid' : 'grid gap-4 md:grid-cols-2'}>
        {draft.qualifications.map((qual) => {
          const expiry = qualificationExpiryDate(draft.qualificationExpiryDates, qual.id)
          const cert = certificateUrlForQualification(draft.qualificationCertificateURLs, qual.id)
          const pending = pendingFiles[qual.id]
          const preview = previewUrls[qual.id]
          return (
            <div key={qual.id} className={pv ? 'up-qcard' : 'rounded-[18px] bg-(--card) p-5 shadow-(--sh)'}>
              {pv ? <b>{qual.name}</b> : <p className="text-[17px] font-semibold">{qual.name}</p>}
              <label className={pv ? 'up-f up-f-label' : 'mt-3 block text-[13px] font-medium text-(--ink3)'}>
                Expiry date
                <input
                  type="date"
                  value={localDateInputValue(expiry, timeZone)}
                  onChange={(e) => {
                    const value = e.target.value
                    patch((current) => ({
                      ...current,
                      // Owner issue 19: one spelling of the id per qualification, so the profile page and this editor
                      // read the same date (`qualificationExpiryDate`).
                      qualificationExpiryDates: withQualificationExpiry(
                        current.qualificationExpiryDates,
                        qual.id,
                        dateFromLocalInputValue(value, timeZone)
                      ),
                    }))
                  }}
                  className={pv ? 'pp-in' : 'mt-1 w-full rounded-[13px] border-[1.5px] border-(--line2) bg-(--card) px-3.5 py-2.5 text-[15px] font-medium text-(--ink)'}
                />
              </label>
              {pv ? null : <p className="mt-3 text-[12px] text-(--ink3)">{QUALIFICATION_CERT_HINT}</p>}
              {wrapFile(
                pv,
                saving || uploading,
              <input
                type="file"
                accept={QUALIFICATION_CERT_ACCEPT}
                disabled={saving || uploading}
                onChange={(event) => {
                  const picked = event.target.files?.[0]
                  event.target.value = ''
                  if (!picked) return
                  const invalid = qualificationCertificateFileError(picked)
                  if (invalid) {
                    setLocalError(invalid)
                    return
                  }
                  setLocalError(null)
                  setPendingFiles((current) => ({ ...current, [qual.id]: picked }))
                  setDirty(true)
                }}
                className={pv ? undefined : 'mt-2 text-sm'}
              />
              )}
              {pending ? (
                <div className={pv ? 'up-qpending' : 'mt-2 rounded-xl bg-[#E6EBFF] px-3 py-2 text-[13px] text-[#3D56D1]'}>
                  <p className="font-semibold">Ready to upload: {pending.name}</p>
                  <p>Save to store this certificate.</p>
                  {preview ? (
                    <a href={preview} target="_blank" rel="noreferrer" className={pv ? 'up-lk' : 'mt-1 inline-block font-semibold text-(--blue)'}>
                      View new certificate
                    </a>
                  ) : null}
                </div>
              ) : cert ? (
                <div className={pv ? 'up-qlinks' : 'mt-3 flex flex-wrap gap-3 text-sm'}>
                  {pv ? (
                    <Chip tone="green">
                      <span aria-hidden="true">✓</span> Certificate uploaded
                    </Chip>
                  ) : null}
                  <a href={safeExternalUrl(cert) ?? undefined} target="_blank" rel="noreferrer" className={pv ? 'up-lk' : 'font-semibold text-(--blue)'}>
                    View certificate
                  </a>
                  {showReportLink && draft?.id ? (
                    <ReportFileLink fileRef={cert} surface="qualification_certificate" parentId={draft.id} fileName={qual.name} />
                  ) : null}
                  <button
                    type="button"
                    className={pv ? 'up-lk rd' : 'font-semibold text-red-600'}
                    onClick={() => {
                      setPendingFiles((current) => {
                        const next = { ...current }
                        delete next[qual.id]
                        return next
                      })
                      patch((current) => {
                        const next = { ...(current.qualificationCertificateURLs || {}) }
                        delete next[qual.id]
                        return { ...current, qualificationCertificateURLs: next }
                      })
                    }}
                  >
                    Remove Certificate
                  </button>
                  {pv ? null : <span className="text-emerald-700">Certificate uploaded</span>}
                </div>
              ) : (
                pv ? (
                  <span style={{ alignSelf: 'flex-start' }}>
                    <Chip tone="slate">No certificate uploaded</Chip>
                  </span>
                ) : (
                  <p className="mt-2 text-[13px] text-(--ink3)">No certificate uploaded</p>
                )
              )}
              {pending && cert ? (
                <div className={pv ? 'up-qlinks' : 'mt-2 flex flex-wrap gap-3 text-sm'}>
                  <a href={safeExternalUrl(cert) ?? undefined} target="_blank" rel="noreferrer" className={pv ? 'up-lk' : 'font-semibold text-(--blue)'}>
                    View current certificate
                  </a>
                  <button
                    type="button"
                    className={pv ? 'up-lk rd' : 'font-semibold text-red-600'}
                    onClick={() => {
                      setPendingFiles((current) => {
                        const next = { ...current }
                        delete next[qual.id]
                        return next
                      })
                    }}
                  >
                    Cancel upload
                  </button>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
      {picker}
    </div>
  )
}
