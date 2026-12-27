'use client'

import { useEffect, useMemo } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { useAuthStore } from '@/lib/stores/authStore'
import { useLoadedProjectRecord } from '@/lib/hooks/useLoadedProjectRecord'
import { useTaskStore } from '@/lib/stores/taskStore'
import { ProjectHub } from '@/components/projects/ProjectHub'
import { LoadingSpinner } from '@/components/dashboard/PageShell'
import { jobTileBadges } from '@/lib/canonical'
import { useVisibleTasksState } from '@/lib/tasks/useVisibleTasks'

export default function ProjectDetailPage() {
  const params = useParams()
  const { organization } = useAuthStore()
  const { loadTasks } = useTaskStore()
  const { record: project, loading, error } = useLoadedProjectRecord(params.id, 'projects', { followRemoval: true })

  useEffect(() => {
    if (!organization?.id) return
    loadTasks(organization.id)
  }, [organization?.id, loadTasks])

  // Rulebook 1.91.0 §34 decision A: the job's Tasks figure counts the tasks this person may see.
  const jobs = useMemo(() => (project ? [project] : []), [project])
  // Re-check of #459: the figure waits until the visible list can be trusted (none shown before).
  const { tasks, ready: tasksReady } = useVisibleTasksState(jobs)
  const openTaskCount = useMemo(
    () => jobTileBadges({ jobId: String(params.id), tasks }).openTasks,
    [tasks, params.id]
  )

  if (loading) return <LoadingSpinner />
  if (!project) {
    return (
      <div className="space-y-4">
        <Link href="/dashboard/projects" className="pj-notfound-link gap-1.5 text-sm font-medium" data-kind="proj">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          Back to projects
        </Link>
        <p className="pj-notfound-text">{error || 'Project not found.'}</p>
      </div>
    )
  }

  const basePath = `/dashboard/projects/${project.id}`

  return <ProjectHub project={project} basePath={basePath} taskCount={tasksReady ? openTaskCount : undefined} />
}
