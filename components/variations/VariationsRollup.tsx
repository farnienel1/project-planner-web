'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { db } from '@/lib/firebase/config'
import { normalizeDocumentId } from '@/lib/canonical'
import { useAuthStore } from '@/lib/stores/authStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useJobListsAnswered } from '@/lib/stores/listsAnswered'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { hasAdminAccess } from '@/lib/permissions'
import { canSeeAnyVariations, canSeeJobVariations } from '@/lib/variations/variationAccess'
import { jobIdByVariationParent } from '@/lib/variations/variationFallback'
import { subscribeOrganisationVariations, subscribeParentVariations } from '@/lib/variations/variationStorage'
import {
  VARIATION_LIST_FILTERS,
  VARIATION_STATUS_COPY,
  variationMatchesListFilter,
  type Variation,
  type VariationListFilter,
} from '@/lib/variations/variationModel'
import type { Project } from '@/types'

export function VariationsRollup() {
  const { user, organization } = useAuthStore()
  const { projects, smallWorks, loadProjects, loadSmallWorks } = useProjectStore()
  const { managers, loadManagers } = useOperativeStore()
  const { loadUsers } = useOrgUserStore()
  const [rows, setRows] = useState<Variation[]>([])
  /** The jobs whose variations have answered (an admin's one list: 'all'); until then nothing is counted as none. */
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set())
  const jobsAnswered = useJobListsAnswered(organization?.id, 'projects', 'smallWorks')
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<VariationListFilter>('all')

  useEffect(() => {
    if (!organization?.id || !user || !canSeeAnyVariations(user)) return
    loadProjects(organization.id)
    loadSmallWorks(organization.id)
    loadUsers(organization.id)
    loadManagers(organization.id)
  }, [organization?.id, user, loadProjects, loadSmallWorks, loadUsers, loadManagers])

  const jobs = [...projects, ...smallWorks]
  const visibleJobs = jobs.filter((job) => canSeeJobVariations(user, job, managers))
  const admin = hasAdminAccess(user)
  // The listeners below follow the visible job ids, not the (new each render) job objects.
  const visibleJobIdsKey = JSON.stringify(visibleJobs.map((job) => job.id))
  // A variation an older iPhone filed under its job's id in capitals belongs to that job (§1 "Job keys").
  const jobByParent = jobIdByVariationParent(visibleJobs.map((job) => job.id))
  const jobIdOf = (row: Variation) => jobByParent.get(normalizeDocumentId(row.parentId))

  useEffect(() => {
    if (!organization?.id || !db || !user || !canSeeAnyVariations(user)) return
    if (admin) {
      return subscribeOrganisationVariations(
        organization.id,
        (next, complete) => {
          setRows(next)
          // One of the three places failed: the message stays until all three have answered.
          if (!complete) return
          setAnswered(new Set(['all']))
          setError(null)
        },
        () => setError('Variations did not load.')
      )
    }
    const jobIds = JSON.parse(visibleJobIdsKey) as string[]
    const unsubs = jobIds.map((jobId) => {
      const ownParents = jobIdByVariationParent([jobId])
      return subscribeParentVariations(
        organization.id,
        jobId,
        (next, complete) => {
          setRows((current) => {
            const others = current.filter((row) => !ownParents.has(normalizeDocumentId(row.parentId)))
            return [...others, ...next]
          })
          if (complete) setAnswered((current) => (current.has(jobId) ? current : new Set([...current, jobId])))
        },
        () => setError('Variations did not load.')
      )
    })
    return () => unsubs.forEach((stop) => stop())
  }, [organization?.id, admin, visibleJobIdsKey, user])

  // Rulebook 1.79.0 §13: a variation notice opens `/dashboard/variations?open={id}`. Once the variation is among the
  // rows this page already listens to, move to its job's Variations with that variation open. Until then (or when it
  // is not one this viewer may see) the list stays as it is.
  const router = useRouter()
  useEffect(() => {
    if (typeof window === 'undefined') return
    const wanted = normalizeDocumentId(new URLSearchParams(window.location.search).get('open'))
    if (!wanted) return
    const row = rows.find((item) => normalizeDocumentId(item.id) === wanted && !item.isDeleted)
    if (!row) return
    const jobId = jobIdByVariationParent(JSON.parse(visibleJobIdsKey) as string[]).get(normalizeDocumentId(row.parentId))
    if (!jobId) return
    const smallWorksJob =
      smallWorks.some((item) => normalizeDocumentId(item.id) === normalizeDocumentId(jobId)) || row.parentType === 'smallWork'
    const base = smallWorksJob ? '/dashboard/small-works' : '/dashboard/projects'
    router.replace(`${base}/${encodeURIComponent(jobId)}/variations?open=${encodeURIComponent(row.id)}`)
  }, [rows, visibleJobIdsKey, smallWorks, router])

  if (!canSeeAnyVariations(user)) {
    return (
      <div className="empty card pad">
        <h3>Variations</h3>
        <p>Variations are for admins and managers assigned to a job.</p>
      </div>
    )
  }

  const rowsAnswered = Boolean(error) || answered.has('all') || (jobsAnswered && visibleJobs.every((job) => answered.has(job.id)))
  const loading = !jobsAnswered || !rowsAnswered
  const live = rows.filter(
    (row) =>
      !row.isDeleted &&
      variationMatchesListFilter(row.status, filter) &&
      jobIdOf(row) != null
  )
  const counts = {
    all: rows.filter((row) => !row.isDeleted && jobIdOf(row) != null).length,
    open: rows.filter((row) => !row.isDeleted && row.status === 'open' && jobIdOf(row) != null).length,
    submitted: rows.filter((row) => !row.isDeleted && row.status === 'submitted' && jobIdOf(row) != null).length,
    closed: rows.filter((row) => !row.isDeleted && row.status === 'closed' && jobIdOf(row) != null).length,
  }
  const groups = new Map<string, { job: Project; rows: Variation[] }>()
  for (const job of visibleJobs) groups.set(job.id, { job, rows: [] })
  for (const row of live) {
    const group = groups.get(jobIdOf(row) ?? '')
    if (group) group.rows.push(row)
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="phead" data-hue="proj">
        <div>
          <h1>Variations</h1>
          <div className="sub">Projects and small works you can open variations on</div>
        </div>
      </div>
      {error ? <p className="muted">{error}</p> : null}
      <div className="seg" aria-label="Variation status">
        {VARIATION_LIST_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={filter === item.id ? 'on' : ''}
            onClick={() => setFilter(item.id)}
          >
            {item.label} {loading ? '…' : counts[item.id]}
          </button>
        ))}
      </div>
      {filter !== 'all' ? (
        <div className="card pad">
          <p>{VARIATION_STATUS_COPY[filter]}</p>
        </div>
      ) : null}
      {loading && Array.from(groups.values()).filter((group) => filter === 'all' || group.rows.length > 0).length === 0 ? (
        <p className="muted">Loading…</p>
      ) : Array.from(groups.values()).filter((group) => filter === 'all' || group.rows.length > 0).length === 0 ? (
        <div className="empty card pad">
          <h3>{filter === 'all' ? 'No jobs' : `No ${filter} variations`}</h3>
          <p>{filter === 'all' ? 'Variations appear here for jobs you can open.' : VARIATION_STATUS_COPY[filter]}</p>
        </div>
      ) : null}
      {Array.from(groups.values())
        .filter((group) => filter === 'all' || group.rows.length > 0)
        .map((group) => {
          const open = group.rows.filter((row) => row.status === 'open').length
          const hrefBase = projects.some((job) => job.id === group.job.id)
            ? `/dashboard/projects/${group.job.id}/variations`
            : `/dashboard/small-works/${group.job.id}/variations`
          return (
            <section key={group.job.id} className="card">
              <div className="card-h">
                <h2 className="h2">{group.job.jobNumber} · {group.job.siteName}</h2>
                <div className="acts">
                  <Link href={hrefBase} className="btn sm ghost">Open</Link>
                </div>
              </div>
              <div className="card-b">
                <p className="muted small">{loading ? 'Loading…' : `${open} open · ${group.rows.length} total`}</p>
              </div>
            </section>
          )
        })}
    </div>
  )
}
