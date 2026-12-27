/**
 * iOS parity source: Views/JobTypesManagementView.swift, Core/ProjectStore.swift addJobType/removeJobType
 * Spec: docs/ios-parity/sections/04-job-types.md
 */
'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { FormEvent, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FolderIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/solid'
import { useAuthStore } from '@/lib/stores/authStore'
import { canManageJobTypes } from '@/lib/permissions'
import { jobTypeDeleteRefusal, jobTypeNameRefusal, OFFLINE_ONLINE_ONLY_MESSAGE } from '@/lib/canonical'
import { loadedJobDocuments, useProjectStore } from '@/lib/stores/projectStore'
import { useCreateQuery } from '@/lib/navigation/useCreateQuery'
import { EmptyState, IosFormModal, PageHeader } from '@/components/ios/primitives'
import {
  jobTypesOnJobsForDelete,
  loadJobTypes,
  mergeJobTypeCatalogues,
  peekCachedJobTypes,
  recoverJobTypesFromWork,
  RESTORED_JOB_TYPES,
  saveJobTypes,
  watchJobTypes,
} from '@/lib/jobTypes/jobTypesStorage'

export function JobTypesScreen() {
  const router = useRouter()
  const { user, organization } = useAuthStore()
  const [jobTypes, setJobTypes] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [name, setName] = useState('')
  const canManage = canManageJobTypes(user)

  useEffect(() => {
    if (user && !canManage) router.replace('/dashboard')
  }, [user, canManage, router])

  useCreateQuery(canManage, () => {
    setError(null)
    setName('')
    setAddOpen(true)
  })

  // On a company switch, show that company's cached list at once (or the spinner) before the load.
  const [shownOrgId, setShownOrgId] = useState<string | undefined>(undefined)
  if (shownOrgId !== organization?.id) {
    setShownOrgId(organization?.id)
    if (organization?.id) {
      const peek = peekCachedJobTypes(organization.id)
      if (peek?.length) {
        setJobTypes(peek)
        setLoading(false)
      } else {
        setLoading(true)
      }
    }
  }

  useEffect(() => {
    if (!organization?.id) return
    let cancelled = false
    const orgId = organization.id

    let listed = false
    const showList = (names: string[]) => {
      const sorted = [...names].sort((a, b) => a.localeCompare(b))
      listed = true
      setJobTypes(sorted)
      setLoading(false)
    }

    void loadJobTypes(orgId)
      .then((stored) => {
        if (cancelled) return
        showList(mergeJobTypeCatalogues(stored, []))
        // Asked on every visit: the stored list alone leaves out the names that are only on jobs. The jobs themselves are read once.
        return recoverJobTypesFromWork(orgId).then((recovered) => {
          if (!cancelled) showList(recovered)
        })
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(plainErrorMessage(err, 'Failed to load job types'))
          showList([...RESTORED_JOB_TYPES])
        }
      })

    // Rulebook 1.9.0 §1: live while this screen is open, so a change on iOS appears here.
    let first = true
    const stop = watchJobTypes(orgId, (names) => {
      if (cancelled) return
      // The first answer waits for the list above.
      const early = first && !listed
      first = false
      if (!early) showList(names)
    })

    return () => {
      cancelled = true
      stop()
    }
  }, [organization?.id])

  // Rulebook 1.10.0: a save sends only the user's explicit add or remove (`jobTypesChangeWriteFields`); names shown
  // because live jobs use them are never saved by another change.
  const persist = async (change: { add?: string[]; remove?: string[] }, next: string[]): Promise<boolean> => {
    if (!organization?.id || !canManage) return false
    setSaving(true)
    setError(null)
    try {
      await saveJobTypes(organization.id, change)
      setJobTypes([...next].sort((a, b) => a.localeCompare(b)))
      return true
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Could not save job types'))
      return false
    } finally {
      setSaving(false)
    }
  }

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault()
    const message = jobTypeNameRefusal(name, jobTypes)
    if (message) {
      setError(message)
      return
    }
    if (!(await persist({ add: [name.trim()] }, [...jobTypes, name.trim()]))) return
    setName('')
    setAddOpen(false)
  }

  const handleRemove = async (jobType: string) => {
    if (!organization?.id || !window.confirm(`Delete "${jobType}"?`)) return
    // Rulebook 1.197.0 (`jobTypeDeleteRefusal`): one that would only come back is not deleted, and the page says why.
    const orgId = organization.id
    const { projectsLoadedOrgId, smallWorksLoadedOrgId } = useProjectStore.getState()
    const held = projectsLoadedOrgId === orgId && smallWorksLoadedOrgId === orgId ? loadedJobDocuments(orgId) : []
    setSaving(true)
    setError(null)
    const onJobs = await jobTypesOnJobsForDelete(orgId, held).catch(() => null)
    setSaving(false)
    // The jobs could not be read, or another company was opened meanwhile: nothing is deleted.
    if (useAuthStore.getState().organization?.id !== orgId) return
    if (!onJobs) return setError(OFFLINE_ONLINE_ONLY_MESSAGE)
    const refusal = jobTypeDeleteRefusal(jobType, onJobs)
    if (refusal) {
      window.alert(`${refusal.title}\n\n${refusal.message}`)
      return
    }
    await persist({ remove: [jobType] }, jobTypes.filter((item) => item !== jobType))
  }

  if (!user || !canManage) return null

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-(--blue)" />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[720px] space-y-5 pb-10" data-hue="daily">
      <PageHeader
        title="Job types"
        subtitle="Used to categorise every project and small works job"
        hue="daily"
        actions={
          <button
            type="button"
            onClick={() => {
              setError(null)
              setName('')
              setAddOpen(true)
            }}
            className="btn primary"
          >
            <PlusIcon className="h-4 w-4" />
            Add job type
          </button>
        }
      />

      {error ? <p className="text-sm font-medium text-red-600">{error}</p> : null}

      {jobTypes.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 shadow-[0_1px_2px_rgba(0,0,0,0.10)]">
          <EmptyState
            icon={<FolderIcon className="h-[60px] w-[60px] text-gray-400" />}
            title="No Job Types Added Yet"
            subtitle="Add job types that you can assign to your projects. These will appear as options when creating or editing projects."
          />
          <p className="-mt-8 pb-6 text-center text-[13px] text-(--ink3)">
            Recommended: Create job types like &apos;CAT A&apos;, &apos;CAT B&apos;, &apos;Small Works&apos;, &apos;Maintenance&apos;, or any custom types you
            use.
          </p>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                setError(null)
                setAddOpen(true)
              }}
              className="rounded-xl bg-(--blue) px-5 py-2.5 text-[15px] font-semibold text-white"
            >
              Add Your First Job Type
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.10)] divide-y divide-[#E5E5EA]">
          {jobTypes.map((jobType) => (
            <div key={jobType} className="flex items-center gap-3 px-5 py-3.5">
              <FolderIcon className="h-5 w-5 text-purple-600" />
              <p className="flex-1 text-[16px] text-(--ink)">{jobType}</p>
              <button
                type="button"
                onClick={() => handleRemove(jobType)}
                disabled={saving}
                className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                aria-label={`Delete ${jobType}`}
              >
                <TrashIcon className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {addOpen ? (
        <IosFormModal
          title="Add New Job Type"
          error={error}
          onCancel={() => setAddOpen(false)}
          saving={saving}
          footer={
            <button
              type="submit"
              form="add-job-type"
              disabled={saving || !name.trim()}
              className="w-full rounded-xl bg-(--blue) py-3 text-[16px] font-semibold text-white disabled:opacity-50"
            >
              Create New Job Type
            </button>
          }
        >
          <form id="add-job-type" onSubmit={handleAdd} className="space-y-4">
            <p className="text-[15px] text-(--ink3)">
              Enter the name of the job type you want to add for your projects.
            </p>
            <label className="block text-[15px] font-semibold text-(--ink)">
              Job Type Name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Renovation, New Build, Repair"
                className="mt-1.5 w-full rounded-lg border border-(--line2) bg-white px-3 py-2.5 text-[15px] outline-hidden focus:border-(--blue) focus:ring-2 focus:ring-(--blue-t)"
              />
            </label>
          </form>
        </IosFormModal>
      ) : null}
    </div>
  )
}
