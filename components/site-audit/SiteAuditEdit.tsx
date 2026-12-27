'use client'

/**
 * "Edit site audit" on a saved audit (P702): shown to admins, managers and the audit's author (`canEditSiteAudit`).
 * It changes the type, title, date, who may see it (admins and managers, `canSetSiteAuditVisibility`), the texts of
 * each photo and the photos themselves: more can be added, one can be replaced or taken off with its item. Only what
 * was changed is written (`siteAuditEditFields`), after the new photos are uploaded. No app deletes an audit.
 */
import { useEffect, useRef, useState } from 'react'
import { FormInput, FormLabel, FormTextarea } from '@/components/forms/FormShell'
import { SiteAuditFieldCounter } from '@/components/site-audit/SiteAuditFieldCounter'
import { SITE_AUDIT_TYPES } from '@/components/projects/features/featureUi'
import { HeldWhileSaving } from '@/components/ui/HeldWhileSaving'
import { Modal, PuButton } from '@/components/ui/page'
import { useToast } from '@/components/ui/ToastProvider'
import {
  SITE_AUDIT_FIELD_LABELS,
  canEditSiteAudit,
  canSetSiteAuditVisibility,
  siteAuditDroppedItemsText,
  siteAuditEditError,
  type SiteAuditEdit,
  type SiteAuditEditItem,
} from '@/lib/canonical'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { MissingDocumentError } from '@/lib/firebase/partialWrite'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { uploadSummary, type PhotoUpload } from '@/lib/siteAudit/auditPhotoUploads'
import { pickSiteAuditPhotos } from '@/lib/siteAudit/pickSiteAuditPhoto'
import { siteAuditItemsNow, siteAuditItemsOpened, type SiteAuditEditPhoto, type SiteAuditEditPhotos } from '@/lib/siteAudit/siteAuditEditPhotos'
import { uploadSiteAuditEditPhotos } from '@/lib/siteAudit/siteAuditSender'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { SiteAuditEditRefused, useSiteAuditStore } from '@/lib/stores/siteAuditStore'
import type { SiteAudit, User } from '@/types'

function openedAudit(audit: SiteAudit, timeZone: string): SiteAuditEdit {
  return {
    type: audit.type,
    customTitle: audit.customTitle ?? '',
    dateKey: dayKeyInZone(audit.date, timeZone),
    visibleToOperatives: audit.visibleToOperatives,
    items: audit.items.map((item) => ({
      id: item.id,
      title: item.title,
      location: item.location ?? '',
      comments: item.comments ?? '',
      assignee: item.assignee ?? '',
      annotations: item.annotations ?? '',
    })),
  }
}

/** The audit as it is now: a colleague's change, and one just saved here, show in an open detail. */
export function useLiveSiteAudit(audit: SiteAudit): SiteAudit {
  return useSiteAuditStore((state) => state.audits.find((row) => row.id === audit.id)) ?? audit
}

export function SiteAuditEditButton({ audit, className }: { audit: SiteAudit; className?: string }) {
  const { organization, user } = useAuthStore()
  const [open, setOpen] = useState(false)
  const mayEdit = canEditSiteAudit(audit, {
    user,
    userId: user?.id,
    earlierIds: user?.formerUserIds,
    organizationId: organization?.id,
    homeOrganizationId: user?.homeOrganizationId || user?.organizationId,
  })
  if (!user || !organization?.id || !mayEdit) return null
  return (
    <>
      <button type="button" className={className ?? 'pu-btn sm'} onClick={() => setOpen(true)}>
        Edit
      </button>
      {open ? <SiteAuditEditForm audit={audit} organizationId={organization.id} user={user} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function SiteAuditEditForm({ audit, organizationId, user, onClose }: { audit: SiteAudit; organizationId: string; user: User; onClose: () => void }) {
  const timeZone = useOrganizationTimeZone()
  // The audit as it was when the form opened: only what differs from it is this person's change.
  const [opened] = useState(() => openedAudit(audit, timeZone))
  const [itemsOpened] = useState(() => siteAuditItemsOpened(audit, opened))
  const [openedAtMs] = useState(() => Date.now())
  const [next, setNext] = useState(opened)
  const [photos, setPhotos] = useState<SiteAuditEditPhotos>({})
  const [preparing, setPreparing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()
  const place = useRef(0)
  const previews = useRef<string[]>([])
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), [])
  const patchItem = (id: string, patch: Partial<SiteAuditEditItem>) =>
    setNext((current) => ({ ...current, items: current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) }))

  /** `itemId`: the photo goes in place of the one on that item. Without it every photo is a new item. */
  const pick = async (files: FileList | null, itemId?: string) => {
    if (!files?.length) return
    setPreparing(true)
    setError(null)
    try {
      const picked: Record<string, SiteAuditEditPhoto> = {}
      const { photos: made, error: refused } = await pickSiteAuditPhotos(files, timeZone)
      setError(refused)
      for (const ready of made) {
        const id = itemId ?? newUuid()
        previews.current.push(ready.previewUrl)
        picked[id] = { ...ready, place: place.current++, upload: { itemId: id, status: 'pending', progress: 0, attempts: 0 } }
      }
      setPhotos((current) => ({ ...current, ...picked }))
      if (itemId) return
      const added = Object.keys(picked).map((id) => ({ id, title: '', location: '', comments: '', assignee: '', annotations: '' }))
      setNext((current) => ({ ...current, items: [...current.items, ...added] }))
    } finally {
      setPreparing(false)
    }
  }
  const takeOff = (id: string) => {
    setNext((current) => ({ ...current, items: current.items.filter((item) => item.id !== id) }))
    setPhotos((current) => Object.fromEntries(Object.entries(current).filter(([itemId]) => itemId !== id)))
  }

  const save = async () => {
    const problem = siteAuditEditError({ opened, next })
    setError(problem)
    if (problem) return
    setSaving(true)
    try {
      let saved = photos
      if (Object.keys(photos).length > 0) {
        const uploads: PhotoUpload[] = await uploadSiteAuditEditPhotos({
          organizationId, auditId: audit.id, userId: user.id, openedAtMs, photos,
          onChange: (states) => setUploading(uploadSummary(states).label),
        })
        setUploading(null)
        saved = Object.fromEntries(uploads.map((upload) => [upload.itemId, { ...photos[upload.itemId], upload }]))
        setPhotos(saved)
        const failed = uploads.find((upload) => upload.status !== 'done')
        if (failed) {
          setError(failed.error ?? 'The photo did not upload. Check the connection and retry.')
          setSaving(false)
          return
        }
      }
      const itemsNow = siteAuditItemsNow(itemsOpened, next, saved)
      const dropped = await useSiteAuditStore.getState().editAudit(organizationId, audit.id, { opened, next, user, itemsOpened, itemsNow })
      const lost = siteAuditDroppedItemsText(dropped)
      if (lost) toast(lost, 9000)
      onClose()
    } catch (err: unknown) {
      // An audit deleted meanwhile says so; what the server refuses is never shown in its own words.
      setError(err instanceof MissingDocumentError || err instanceof SiteAuditEditRefused ? err.message : 'The audit could not be saved.')
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Edit site audit"
      labelledBy="sa-edit-title"
      headerStart={
        <PuButton size="sm" disabled={saving} onClick={onClose}>
          Cancel
        </PuButton>
      }
      footer={
        <PuButton variant="primary" disabled={saving || preparing} onClick={() => void save()}>
          {saving ? (uploading ?? 'Saving…') : 'Save changes'}
        </PuButton>
      }
    >
      <HeldWhileSaving saving={saving}>
      <label className="block">
        <FormLabel>Audit type</FormLabel>
        <select className="pu-inp" value={next.type} onChange={(e) => setNext({ ...next, type: e.target.value })}>
          {/* A type an older build stored stays as it is until another is picked. */}
          {[...(SITE_AUDIT_TYPES.some((type) => type === opened.type) ? [] : [opened.type]), ...SITE_AUDIT_TYPES].map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      </label>
      <FormLabel>Title</FormLabel>
      <FormInput aria-label="Audit title" value={next.customTitle} onChange={(e) => setNext({ ...next, customTitle: e.target.value })} />
      <SiteAuditFieldCounter field="customTitle" value={next.customTitle} />
      <FormLabel>Date</FormLabel>
      <FormInput type="date" aria-label="Audit date" value={next.dateKey} onChange={(e) => setNext({ ...next, dateKey: e.target.value })} />
      {canSetSiteAuditVisibility(user) ? (
        <label className="flex items-center gap-2 text-sm text-(--ink2)">
          <input type="checkbox" checked={next.visibleToOperatives} onChange={(e) => setNext({ ...next, visibleToOperatives: e.target.checked })} />
          Visible to operatives
        </label>
      ) : null}
      {next.items.map((item, index) => (
        <div key={item.id} className="space-y-2 rounded-2xl border border-(--line) bg-(--soft) p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-bold tracking-wide text-(--ink3)">PHOTO {index + 1}</p>
            <button type="button" disabled={saving} className="text-sm font-semibold text-(--red)" onClick={() => takeOff(item.id)}>
              Remove
            </button>
          </div>
          <EditPhoto src={photos[item.id]?.previewUrl ?? itemsOpened.find((row) => row.id === item.id)?.imageURL} />
          <PhotoButton label="Replace photo" disabled={saving || preparing} onPick={(files) => void pick(files, item.id)} />
          {(['title', 'location', 'assignee', 'comments', 'annotations'] as const).map((field) => {
            const Input = field === 'comments' || field === 'annotations' ? FormTextarea : FormInput
            return (
              <div key={field}>
                <FormLabel>{SITE_AUDIT_FIELD_LABELS[field]}</FormLabel>
                <Input
                  aria-label={`${SITE_AUDIT_FIELD_LABELS[field]}, photo ${index + 1}`}
                  value={item[field]}
                  onChange={(e: { target: { value: string } }) => patchItem(item.id, { [field]: e.target.value })}
                />
                <SiteAuditFieldCounter field={field} value={item[field]} />
              </div>
            )
          })}
        </div>
      ))}
      <PhotoButton label="Add photos" multiple disabled={saving || preparing} onPick={(files) => void pick(files)} />
      </HeldWhileSaving>
      {preparing ? <p className="text-sm font-semibold text-(--ink2)">Preparing photos…</p> : null}
      {error ? (
        <p role="alert" className="text-sm font-semibold text-(--red)">
          {error}
        </p>
      ) : null}
    </Modal>
  )
}

function EditPhoto({ src }: { src: string | null | undefined }) {
  return src ? <img src={src} alt="" className="max-h-72 w-full rounded-xl object-cover" /> : null
}

function PhotoButton({ label, multiple, disabled, onPick }: { label: string; multiple?: boolean; disabled: boolean; onPick: (files: FileList | null) => void }) {
  return (
    <label className={`block rounded-xl border border-(--blue) py-2 text-center text-sm font-bold text-(--blue) ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      {label}
      <input
        type="file"
        accept="image/*"
        multiple={multiple}
        disabled={disabled}
        className="sr-only"
        onChange={(event) => {
          onPick(event.target.files)
          event.target.value = ''
        }}
      />
    </label>
  )
}
