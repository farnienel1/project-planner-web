'use client'

/**
 * "Edit site audit" on a saved audit (P702): shown to admins, managers and the audit's author (`canEditSiteAudit`).
 * It changes the type, title, date, who may see it (admins and managers, `canSetSiteAuditVisibility`) and the texts of
 * each photo; only what was changed is written (`siteAuditEditFields`). Photos are neither added nor taken off here,
 * and no app deletes an audit.
 */
import { useState } from 'react'
import { FormInput, FormLabel, FormTextarea } from '@/components/forms/FormShell'
import { SiteAuditFieldCounter } from '@/components/site-audit/SiteAuditFieldCounter'
import { SITE_AUDIT_TYPES } from '@/components/projects/features/featureUi'
import { Modal, PuButton } from '@/components/ui/page'
import {
  SITE_AUDIT_FIELD_LABELS,
  canEditSiteAudit,
  canSetSiteAuditVisibility,
  siteAuditEditError,
  type SiteAuditEdit,
  type SiteAuditEditItem,
} from '@/lib/canonical'
import { MissingDocumentError } from '@/lib/firebase/partialWrite'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { useSiteAuditStore } from '@/lib/stores/siteAuditStore'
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
  const [next, setNext] = useState(opened)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const patchItem = (id: string, patch: Partial<SiteAuditEditItem>) =>
    setNext((current) => ({ ...current, items: current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) }))

  const save = async () => {
    const problem = siteAuditEditError({ opened, next })
    setError(problem)
    if (problem) return
    setSaving(true)
    try {
      await useSiteAuditStore.getState().editAudit(organizationId, audit.id, { opened, next, user })
      onClose()
    } catch (err: unknown) {
      // An audit deleted meanwhile says so; what the server refuses is never shown in its own words.
      setError(err instanceof MissingDocumentError ? err.message : 'The audit could not be saved.')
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
        <PuButton variant="primary" disabled={saving} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save changes'}
        </PuButton>
      }
    >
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
          <p className="text-xs font-bold tracking-wide text-(--ink3)">PHOTO {index + 1}</p>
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
      {error ? (
        <p role="alert" className="text-sm font-semibold text-(--red)">
          {error}
        </p>
      ) : null}
    </Modal>
  )
}
