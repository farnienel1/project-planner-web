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

export default function EditProjectPage() {
  const params = useParams()
  const router = useRouter()
  const { organization } = useAuthStore()
  const { getProject } = useProjectStore()
  const [project, setProject] = useState<Project | null>(null)
  const [missing, setMissing] = useState<string | null>(null)

  useEffect(() => {
    if (!organization?.id || !params.id) return
    getProject(organization.id, String(params.id), 'projects')
      .then((found) => {
        setProject(found)
        setMissing(found ? null : 'Project not found.')
      })
      .catch((error: unknown) => setMissing(notShownMessage(error, 'Project not found.', 'Could not load this project.')))
  }, [organization?.id, params.id, getProject])

  return (
    <WorkFormGate kind="projects" mode="edit" href={`/dashboard/projects/${String(params.id || '')}`}>
      {!project ? missing ? <p className="text-slate-600">{missing}</p> : <LoadingSpinner /> : (
    <div className="space-y-6">
      <FormBackLink href={`/dashboard/projects/${project.id}`} label="Back to project" />
      <PageHeader title="Edit project" description={`Job #${project.jobNumber}`} />
      <ProjectForm
        initial={project}
        collection="projects"
        backHref={`/dashboard/projects/${project.id}`}
        onSaved={() => router.push(`/dashboard/projects/${project.id}`)}
      />
    </div>
      )}
    </WorkFormGate>
  )
}
