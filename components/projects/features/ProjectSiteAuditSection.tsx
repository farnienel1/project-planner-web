/**
 * iOS parity source: Views/SiteAuditView.swift, Views/SiteAudit/SiteAuditRevampViews.swift
 * Spec: docs/ios-parity/sections/16-job-tiles.md
 */
'use client'

import { pluralize } from '@/lib/utils/pluralize'
import { useEffect, useMemo, useState } from 'react'
import { useSiteAuditJobContext } from '@/components/site-audit/useSiteAuditJobContext'
import { SITE_AUDIT_JOBS_FAILED_MESSAGE, siteAuditDayText, siteAuditJobAllowed, siteAuditStatsRows } from '@/lib/siteAudit/siteAuditCreateDraft'
import { siteAuditListStats, siteAuditPhotoStampText, siteAuditsVisibleToViewer, siteAuditTypeChip } from '@/lib/canonical'
import { usePathname, useRouter } from 'next/navigation'
import { useAuthStore } from '@/lib/stores/authStore'
import { useSiteAuditStore } from '@/lib/stores/siteAuditStore'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { isOperativeMode } from '@/lib/navigation/menuPermissions'
import { EmptyState, LoadingSpinner } from '@/components/dashboard/PageShell'
import { UnsentSiteAudits } from '@/components/site-audit/UnsentSiteAudits'
import { buildSiteAuditPdfContextFromProject } from '@/lib/siteAudit/siteAuditPdf'
import { SiteAuditPdfButtons } from '@/components/site-audit/SiteAuditPdfButtons'
import { SiteAuditEditButton } from '@/components/site-audit/SiteAuditEdit'
import { siteAuditTakenMs } from '@/lib/siteAudit/siteAuditEditPhotos'
import type { Project, SiteAudit } from '@/types'
import {
  FeatureCard,
  FeatureScreen,
  FilterChipsRow,
  SiteAuditTypeFilter,
  StatusPill,
  siteAuditTypeTone,
} from '@/components/projects/features/featureUi'
import { ReportFileLink } from '@/components/fileReports/ReportFileLink'
import { safeExternalUrl } from '@/lib/canonical/uploadPolicy'

function SiteAuditHero({
  auditCount,
  photoCount,
  lastLine,
}: {
  auditCount: number
  photoCount: number
  lastLine?: string
}) {
  return (
    <FeatureCard className="overflow-hidden">
      <div className="bg-linear-to-br/srgb from-slate-800 to-slate-900 px-4 py-4 text-white">
        <p className="text-[11px] font-semibold uppercase tracking-[0.4px] text-slate-300">This project</p>
        <p className="mt-2 text-sm font-medium text-white">
          {pluralize(auditCount, 'audit')} · {pluralize(photoCount, 'photo')}
        </p>
        {lastLine && <p className="mt-3 text-[11px] text-slate-400">{lastLine}</p>}
      </div>
    </FeatureCard>
  )
}

function AuditListCard({ audit, onSelect }: { audit: SiteAudit; onSelect: () => void }) {
  const tone = siteAuditTypeTone(audit.type)
  const timeZone = useOrganizationTimeZone()
  return (
    <button type="button" onClick={onSelect} className="w-full text-left">
      <FeatureCard className="p-3 transition hover:border-slate-300 hover:shadow-md">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              tone === 'amber'
                ? 'bg-amber-50 text-amber-600'
                : tone === 'purple'
                  ? 'bg-purple-50 text-purple-600'
                  : tone === 'red'
                    ? 'bg-red-50 text-red-600'
                    : 'bg-blue-50 text-blue-600'
            }`}
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">{audit.customTitle || audit.type}</span>
              <StatusPill label={audit.type} tone={tone} />
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {audit.projectJobNumber} {audit.projectName}
            </p>
            <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                {audit.authorName}
              </span>
              <span className="inline-flex items-center gap-1">
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                </svg>
                {pluralize(audit.items.length, 'item')}
              </span>
              <span>{siteAuditDayText(audit.date, timeZone)}</span>
            </div>
          </div>
          <svg className="h-4 w-4 shrink-0 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </div>
      </FeatureCard>
    </button>
  )
}

export function ProjectSiteAuditSection({ project }: { project: Project }) {
  const { organization, user } = useAuthStore()
  const { audits, loading, loadAudits } = useSiteAuditStore()
  const [typeFilter, setTypeFilter] = useState<SiteAuditTypeFilter>('All')
  const [openedAudit, setSelectedAudit] = useState<SiteAudit | null>(null)
  // The audit as it is now, so a change saved here shows at once.
  const selectedAudit = openedAudit ? (audits.find((audit) => audit.id === openedAudit.id) ?? openedAudit) : null
  const timeZone = useOrganizationTimeZone()
  // Owner decision 23 Nov: "+ New audit" only on a job the person may start an audit on (rulebook §21 `visibleJobs`,
  // `siteAuditJobAllowed`); while an operative's jobs are loading, or the load failed, the button is not offered.
  const mayCreateAudits = !isOperativeMode(user) || user?.permissions.siteAudit === true
  const jobContext = useSiteAuditJobContext(mayCreateAudits)
  const jobAllowed = siteAuditJobAllowed({
    job: project,
    viewer: jobContext.viewer,
    context: jobContext.context,
    contextLoaded: jobContext.contextLoaded,
    contextFailed: jobContext.contextFailed,
  })
  const canCreate = mayCreateAudits && jobAllowed === 'allowed'
  const jobsFailed = mayCreateAudits && jobAllowed === 'failed'
  // New site audit is its own page (owner request 23 Nov), under this job's Site audits.
  const router = useRouter()
  const pathname = usePathname() || ''
  const openNewAudit = () => router.push(`${pathname.replace(/\/+$/, '')}/new`)

  useEffect(() => {
    if (organization?.id) loadAudits(organization.id)
  }, [organization?.id, loadAudits])

  const projectAudits = useMemo(() => {
    const mine = siteAuditsVisibleToViewer(audits, { operativeMode: isOperativeMode(user), viewerIds: jobContext.viewer?.ids ?? [] })
    // In the store's order (`siteAuditListOrder`).
    return mine.filter((a) => a.projectId.toLowerCase() === project.id.toLowerCase())
  }, [audits, project.id, user, jobContext.viewer])

  const filteredAudits = useMemo(() => {
    if (typeFilter === 'All') return projectAudits
    return projectAudits.filter((a) => siteAuditTypeChip(a.type, 'stored') === typeFilter)
  }, [projectAudits, typeFilter])

  const stats = useMemo(
    () => siteAuditListStats(siteAuditStatsRows(projectAudits), { typeReading: 'stored' }),
    [projectAudits]
  )
  // Point 137: "Photos" are the items that hold a photo, as on the Site Audits page.
  const photoCount = stats.photoCount
  // Owner 26 Dec (point 103): "Last submitted" is the audit made last, not the newest date typed on one.
  const lastSubmitted =
    stats.lastByCreated?.createdAtMs != null
      ? `Last submitted ${siteAuditDayText(new Date(stats.lastByCreated.createdAtMs), timeZone)} by ${stats.lastByCreated.authorName}`
      : undefined

  const chips = useMemo(() => {
    const list: { id: SiteAuditTypeFilter; label: string; count: number }[] = [
      { id: 'All', label: 'All', count: stats.auditCount },
    ]
    for (const { type, count } of stats.chips) {
      if (type !== 'Other') list.push({ id: type, label: type, count })
    }
    return list
  }, [stats])

  if (loading) return <LoadingSpinner />

  return (
    <FeatureScreen>
      <div className="mb-4 flex items-center justify-between gap-2">
        {/* Owner request 7 Dec: a clear "+ Add" here, so a new audit for this job never needs the Site audit hub. */}
        {canCreate && (
          <button type="button" onClick={openNewAudit} className="pu-btn primary ml-auto" aria-label="Add site audit">
            <span aria-hidden="true">+</span> Add
          </button>
        )}
      </div>

      {jobsFailed && (
        <div className="mb-4 text-center">
          <p className="text-sm text-(--red)">{SITE_AUDIT_JOBS_FAILED_MESSAGE}</p>
          <button type="button" onClick={jobContext.retry} className="pu-btn sm mt-2">
            Retry
          </button>
        </div>
      )}

      <SiteAuditHero auditCount={projectAudits.length} photoCount={photoCount} lastLine={lastSubmitted} />

      <div className="mt-4">
        <FilterChipsRow chips={chips} selected={typeFilter} onSelect={setTypeFilter} />
      </div>

      <div className="mt-4">
        <UnsentSiteAudits kind="project" projectId={project.id} />
      </div>

      <div className="mt-4 space-y-2">
        {filteredAudits.length === 0 ? (
          <FeatureCard className="py-12 text-center">
            <svg className="mx-auto h-10 w-10 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <p className="mt-3 text-sm font-medium text-slate-700">No site audits</p>
            {canCreate && <p className="mt-1 text-xs text-slate-500">Create your first audit for this project.</p>}
            {canCreate && (
              <button type="button" onClick={openNewAudit} className="mt-4 text-sm font-semibold text-(--blue)">
                + New audit
              </button>
            )}
          </FeatureCard>
        ) : (
          filteredAudits.map((audit) => (
            <AuditListCard key={audit.id} audit={audit} onSelect={() => setSelectedAudit(audit)} />
          ))
        )}
      </div>

      {selectedAudit && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <FeatureCard className="max-h-[85vh] w-full max-w-lg overflow-y-auto p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <StatusPill label={selectedAudit.type} tone={siteAuditTypeTone(selectedAudit.type)} />
                <p className="mt-2 text-lg font-bold text-slate-900">
                  {selectedAudit.customTitle || selectedAudit.type}
                </p>
                <p className="text-xs text-slate-500">
                  {siteAuditDayText(selectedAudit.date, timeZone)} · {selectedAudit.authorName}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <SiteAuditEditButton audit={selectedAudit} />
                <button type="button" onClick={() => setSelectedAudit(null)} aria-label="Close" className="text-slate-400 hover:text-slate-600">
                  ✕
                </button>
              </div>
            </div>
            <SiteAuditPdfButtons
              audit={selectedAudit}
              context={buildSiteAuditPdfContextFromProject(selectedAudit, project, organization)}
              className="mt-4 grid grid-cols-2 gap-2"
              shareClassName="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-80"
              previewClassName="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-80"
            />
            <div className="mt-4 space-y-3">
              {selectedAudit.items.map((item) => (
                <div key={item.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                  <p className="text-[11px] font-semibold text-slate-500">
                    Taken {siteAuditPhotoStampText(siteAuditTakenMs(item), timeZone)}
                  </p>
                  {item.location && <p className="text-xs text-slate-500">{item.location}</p>}
                  {item.assignee ? <p className="text-xs text-slate-500">{item.assignee}</p> : null}
                  {item.comments && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{item.comments}</p>}
                  {item.annotations ? <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">{item.annotations}</p> : null}
                  {item.imageURL && (
                    <>
                      <a href={safeExternalUrl(item.imageURL) ?? undefined} target="_blank" rel="noreferrer" aria-label="Open photo" className="mt-2 block">
                        <img src={item.imageURL} alt="" className="max-h-40 rounded-lg object-cover" />
                      </a>
                      <ReportFileLink fileRef={item.imageURL} surface="site_audit" parentId={selectedAudit.id} className="mt-1 text-[11.5px] font-medium text-slate-400 hover:text-slate-600 hover:underline" />
                    </>
                  )}
                </div>
              ))}
            </div>
          </FeatureCard>
        </div>
      )}
    </FeatureScreen>
  )
}
