'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useAuthStore } from '@/lib/stores/authStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { ProjectForm } from '@/components/projects/ProjectForm'
import { WorkFormGate } from '@/components/projects/WorkFormGate'
import { FormBackLink } from '@/components/forms/FormShell'
import { LoadingSpinner, PageHeader } from '@/components/dashboard/PageShell'
import { notShownMessage } from '@/lib/errors/plainError'
import type { Project } from '@/types'

export default function EditSmallWorkPage() {
  const params = useParams()
  const router = useRouter()
  const { organization } = useAuthStore()
  const { getProject } = useProjectStore()
  const [work, setWork] = useState<Project | null>(null)
  const [missing, setMissing] = useState<string | null>(null)

  useEffect(() => {
    if (!organization?.id || !params.id) return
    getProject(organization.id, String(params.id), 'smallWorks')
      .then((found) => {
        setWork(found)
        setMissing(found ? null : 'Small work not found.')
      })
      .catch((error: unknown) => setMissing(notShownMessage(error, 'Small work not found.', 'Could not load this small work.')))
  }, [organization?.id, params.id, getProject])

  return (
    <WorkFormGate kind="smallWorks" mode="edit" href={`/dashboard/small-works/${String(params.id || '')}`}>
      {!work ? missing ? <p className="text-slate-600">{missing}</p> : <LoadingSpinner /> : (
    <div className="space-y-6">
      <FormBackLink href={`/dashboard/small-works/${work.id}`} label="Back to small work" />
      <PageHeader title="Edit small work" description={`Job #${work.jobNumber}`} />
      <ProjectForm initial={work} collection="smallWorks" backHref={`/dashboard/small-works/${work.id}`} onSaved={() => router.push(`/dashboard/small-works/${work.id}`)} />
    </div>
      )}
    </WorkFormGate>
  )
}
