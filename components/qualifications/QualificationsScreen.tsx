/**
 * iOS parity source: Views/QualificationsManagementView.swift, OperativeQualificationsEditorView.swift,
 * AssignQualificationsPickerView.swift, HomeView.swift OperativeQualificationsReadOnlyView
 * Spec: docs/ios-parity/sections/05-qualifications.md
 */
'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AcademicCapIcon } from '@heroicons/react/24/solid'
import { useAuthStore } from '@/lib/stores/authStore'
import { listAnswered } from '@/lib/stores/listsAnswered'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useRosterDocuments } from '@/lib/stores/siteAuditStore'
import {
  canAccessQualificationsHub,
  canManageOrganisationQualifications,
  canViewMyQualifications,
  isOperativeMode,
} from '@/lib/permissions'
import { consumeCreateQuery } from '@/lib/navigation/createMenu'
import { emailClaimsHere } from '@/lib/staff/statusHere'
import { operativeRecordForUser, qualificationRowPlanForUser } from '@/lib/operatives/operativeRosterUtils'
import { IosFormModal } from '@/components/ios/primitives'
import { PageHeader, EmptyState, Button, IconChip } from '@/components/ui'
import { SegmentedControl, Field, Input } from '@/components/ui/controls'
import { QualificationLibraryBrowser } from './QualificationLibraryBrowser'
import { OperativeQualificationsEditor } from './OperativeQualificationsEditor'
import {
  mergeQualificationTemplates,
  assignedQualificationTemplates,
  restoreOrganisationQualificationsFromAssignments,
  saveOrganisationQualification,
  watchOrganisationQualificationLibrary,
  type OrganisationQualificationLibrary,
} from '@/lib/qualifications/orgQualificationStorage'
import { deleteOrganisationQualification, loadOrganisationQualificationsEnsuringStarter } from '@/lib/qualifications/starterLibrary'
import { fileReportAllowed, permissionLevelOf, qualificationNameCheck } from '@/lib/canonical'
import { canonicalCertificateUrls, formatCertificateSaveError } from '@/lib/qualifications/certificateUpload'

type Tab = 'organisation' | 'mine'

export function QualificationsScreen({ initialTab }: { initialTab?: Tab } = {}) {
  const router = useRouter()
  const { user, organization } = useAuthStore()
  const { operatives, operativesLoadedOrgId, error: operativesError, loadOperatives, patchOperativeQualifications } = useOperativeStore()
  const canManageOrg = canManageOrganisationQualifications(user)
  const operativeOnly = isOperativeMode(user)
  const canOpenHub = canAccessQualificationsHub(user) || canViewMyQualifications(user)
  const [tab, setTab] = useState<Tab>(initialTab || (canManageOrg ? 'organisation' : 'mine'))
  const [library, setLibrary] = useState<OrganisationQualificationLibrary | null>(null)
  // True once names people still have were put back in the library; until then they are shown beside it.
  const [restored, setRestored] = useState(false)
  const templates = useMemo(() => {
    if (!library) return []
    return restored ? library.rows : mergeQualificationTemplates(library.rows, assignedQualificationTemplates(operatives), library.removed)
  }, [library, restored, operatives])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [name, setName] = useState('')
  /** The name in the Add window: apart from `name`, which is the open qualification's. */
  const [newName, setNewName] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!canManageOrg) return
    if (consumeCreateQuery()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads and strips ?new=1 from the URL (history.replaceState) once
      setTab('organisation')
      setNewName('')
      setError(null)
      setAddOpen(true)
    }
  }, [canManageOrg])

  // A new organisation with no operatives loaded yet shows the spinner again (adjusted while rendering, not in the effect).
  const [spinnerOrgId, setSpinnerOrgId] = useState(organization?.id)
  if (spinnerOrgId !== organization?.id) {
    setSpinnerOrgId(organization?.id)
    if (organization?.id && operatives.length === 0) setLoading(true)
  }

  useEffect(() => {
    if (!organization?.id) return
    let cancelled = false
    const orgId = organization.id

    const failed = (err: unknown) => {
      if (cancelled) return
      setError(plainErrorMessage(err, 'Failed to load qualifications'))
      setLoading(false)
    }

    // Rulebook §1 (`LIVE_COLLECTIONS`): the library and people's own qualifications are live while this page is open.
    const stop = watchOrganisationQualificationLibrary(
      orgId,
      (next) => {
        setLibrary(next)
        setLoading(false)
      },
      failed
    )
    const complete = async () => {
      // The security rules let only admins and managers fill the library. An operative's own try showed the ready-made
      // entries for a moment and then took them back.
      if (operativeOnly) return void (await loadOperatives(orgId, { force: true }))
      const [, existing] = await Promise.all([
        loadOperatives(orgId, { force: true }),
        loadOrganisationQualificationsEnsuringStarter(orgId, { fromServer: true }),
      ])
      if (cancelled) return
      try {
        await restoreOrganisationQualificationsFromAssignments(orgId, useOperativeStore.getState().operatives, existing)
        if (!cancelled) setRestored(true)
      } catch {
        // The list shows the names people have beside the library; a read-only account cannot put them back.
      }
    }
    void complete().catch(failed)

    return () => {
      cancelled = true
      stop()
      setLibrary(null)
      setRestored(false)
    }
  }, [organization?.id, loadOperatives, operativeOnly])

  const rosterDocuments = useRosterDocuments(organization?.id)
  const rowPlan = useMemo(
    () => (user ? qualificationRowPlanForUser(user, operatives, rosterDocuments, permissionLevelOf(user), emailClaimsHere(organization?.id)) : null),
    [user, operatives, organization?.id, rosterDocuments]
  )
  // Point 139: an operative with no row is told at the start, once the list is known, not refused at Save.
  const askAdmin = rowPlan?.decision === 'create' && rowPlan.message != null && operativesLoadedOrgId === organization?.id
  const linked = useMemo(
    () => (user && !askAdmin ? operativeRecordForUser(user, operatives, organization?.id, rosterDocuments, emailClaimsHere(organization?.id)) : undefined),
    [user, askAdmin, operatives, organization?.id, rosterDocuments]
  )
  const editing = templates.find((row) => row.id === editId) || null

  useEffect(() => {
    if (user && !canOpenHub) router.replace('/dashboard')
  }, [user, canOpenHub, router])

  if (!user || !canOpenHub) return null

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (!organization?.id) return
    const check = qualificationNameCheck({ name: newName, library: templates })
    if (check.message) {
      setError(check.message)
      return
    }
    if (!check.canSave) return
    setSaving(true)
    setError(null)
    try {
      await saveOrganisationQualification(organization.id, { name: newName })
      setNewName('')
      setAddOpen(false)
    } catch (err: unknown) {
      setError(formatCertificateSaveError(err))
    } finally {
      setSaving(false)
    }
  }

  const handleEdit = async (event: FormEvent) => {
    event.preventDefault()
    if (!organization?.id || !editing) return
    const check = qualificationNameCheck({ name, library: templates, renamingId: editing.id })
    if (check.message) {
      setError(check.message)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await saveOrganisationQualification(organization.id, {
        id: editing.id,
        name,
        createdAt: editing.createdAt,
        hasEndDate: editing.hasEndDate === true,
        code: editing.code,
        section: editing.section,
        subsection: editing.subsection,
        awardingBody: editing.awardingBody,
        level: editing.level,
        renewYears: editing.renewYears,
        renewalType: editing.renewalType,
        status: editing.status,
        notes: editing.notes,
      })
      setEditId(null)
    } catch (err: unknown) {
      setError(formatCertificateSaveError(err))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!organization?.id || !editing) return
    if (!window.confirm(`Delete "${editing.name}"?\nThis cannot be undone.`)) return
    setSaving(true)
    setError(null)
    try {
      await deleteOrganisationQualification(organization.id, editing)
      setEditId(null)
    } catch (err: unknown) {
      setError(formatCertificateSaveError(err))
    } finally {
      setSaving(false)
    }
  }

  const updateMine = async (next: typeof linked, baseline?: typeof linked) => {
    if (!organization?.id || !next?.id) return
    const urls = canonicalCertificateUrls(next.qualifications, next.qualificationCertificateURLs)
    await patchOperativeQualifications(organization.id, { ...next, qualificationCertificateURLs: urls }, baseline)
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-(--blue)" />
      </div>
    )
  }

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        title="Qualifications"
        subtitle="Organisation templates and the certificates on your profile"
        hue="rep"
        icon={<AcademicCapIcon className="h-7 w-7" />}
        actions={
          canManageOrg && tab === 'organisation' ? (
            <Button variant="primary" onClick={() => { setNewName(''); setError(null); setAddOpen(true) }}>
              Add
            </Button>
          ) : null
        }
      />

      {canManageOrg ? (
        <SegmentedControl
          value={tab}
          onChange={(value) => setTab(value as Tab)}
          options={[
            { value: 'organisation', label: 'Organisation Qualifications' },
            { value: 'mine', label: 'My Qualifications' },
          ]}
        />
      ) : (
        <h2 className="text-[22px] font-bold">My Qualifications</h2>
      )}

      {error && !(editing && tab === 'organisation' && canManageOrg) ? <p className="text-sm font-medium text-red-600">{error}</p> : null}

      {tab === 'organisation' && canManageOrg ? (
        <div className="xl:grid xl:grid-cols-[400px_1fr] xl:gap-8">
          <div>
            {templates.length === 0 ? (
              <div className="rounded-[18px] bg-(--card) p-6 shadow-(--sh)">
                <EmptyState
                  hue="rep"
                  icon={<IconChip hue="rep" size="lg"><AcademicCapIcon className="h-7 w-7" /></IconChip>}
                  title="No Qualifications Added Yet"
                  subtitle="Add organisation qualification templates. Staff can then assign them on My Qualifications, with their own expiry dates and certificates."
                  action={
                    <Button variant="primary" onClick={() => { setError(null); setAddOpen(true) }}>
                      Create New Qualification
                    </Button>
                  }
                />
              </div>
            ) : (
              <QualificationLibraryBrowser
                items={templates}
                activeId={editId}
                onSelect={(row) => {
                  setEditId(row.id)
                  setName(row.name)
                  setError(null)
                }}
              />
            )}
          </div>
          {editing ? (
            <form onSubmit={handleEdit} className="rounded-[18px] bg-(--card) p-6 shadow-(--sh)">
              <h2 className="text-[22px] font-bold">Edit Qualification</h2>
              <Field label="Name" className="mt-4">
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              {editing.section || editing.awardingBody || editing.code ? (
                <p className="mt-3 text-[13px] text-(--ink3)">
                  {[editing.section, editing.awardingBody, editing.code].filter(Boolean).join(' · ')}
                </p>
              ) : null}
              {error ? <p role="alert" className="mt-4 text-sm font-medium text-red-600">{error}</p> : null}
              <div className="mt-6 flex flex-wrap gap-3">
                <Button variant="primary" disabled={saving || !qualificationNameCheck({ name, library: templates, renamingId: editing.id }).canSave} type="submit">
                  Save
                </Button>
                <Button variant="danger" onClick={handleDelete}>
                  Delete Qualification
                </Button>
              </div>
              <p className="mt-3 text-[13px] text-(--ink3)">
                Deleting removes this template from the organisation list. Existing assignments on staff profiles are
                not automatically removed.
              </p>
            </form>
          ) : (
            <div className="empty card pad hidden xl:block">
              <h3>Select a qualification</h3>
              <p>Choose one from the list to view or edit it.</p>
            </div>
          )}
        </div>
      ) : !listAnswered(operativesLoadedOrgId, organization?.id, error || operativesError) ? (
        <p className="text-[15px] text-(--ink3)">Loading…</p>
      ) : (
        <OperativeQualificationsEditor
          linked={linked}
          notLinkedMessage={linked ? null : rowPlan?.message}
          templates={templates}
          saving={saving}
          onSave={async (next, baseline) => {
            setSaving(true)
            setError(null)
            try {
              await updateMine(next, baseline)
            } catch (err: unknown) {
              const message = formatCertificateSaveError(err)
              setError(message)
              throw err instanceof Error ? err : new Error(message)
            } finally {
              setSaving(false)
            }
          }}
          organizationId={organization?.id || ''}
          canManageOrg={canManageOrg}
          showReportLink={fileReportAllowed({ surface: 'qualification_certificate', viewerUserId: user?.id, ownerUserId: user?.id })}
        />
      )}

      {addOpen ? (
        <IosFormModal title="Add Qualification" error={error} saving={saving} onCancel={() => { setError(null); setAddOpen(false) }} footer={
          <button type="submit" form="add-qual" disabled={saving || !qualificationNameCheck({ name: newName, library: templates }).canSave} className="w-full rounded-xl bg-(--blue) py-3 text-[16px] font-semibold text-white disabled:opacity-50">
            Save
          </button>
        }>
          <form id="add-qual" onSubmit={handleCreate} className="space-y-3">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-(--ink3)">Qualification Details</p>
            <label className="block text-[15px] font-medium">
              Qualification Name
              <input value={newName} onChange={(e) => setNewName(e.target.value)} className="mt-1.5 w-full rounded-lg border border-(--line2) px-3 py-2.5" />
            </label>
            <p className="text-[13px] text-(--ink3)">
              Expiration dates and certificates are set when someone assigns this qualification on My Qualifications.
            </p>
          </form>
        </IosFormModal>
      ) : null}
    </div>
  )
}
