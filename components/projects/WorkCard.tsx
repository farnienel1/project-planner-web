/**
 * Project / small-works card. Visuals match the v2 prototype pcard.
 */

'use client'

import Link from 'next/link'
import type { Project } from '@/types'
import { formatSiteAddress } from '@/lib/maps/siteAddress'
import { jobManagerDisplayName, jobTypeDisplay, worksCardDeadline, worksCardProgress } from '@/lib/canonical'
import { deriveWorkStatus, workStatusLabel } from '@/lib/projects/workStatus'
import type { SectionHue } from '@/lib/ui/sectionHue'
import { ProgressRing } from '@/components/ui/media'
import { StatusPill } from '@/components/ui/controls'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useRosterDocuments } from '@/lib/stores/siteAuditStore'

function formatRange(start: Date, end: Date, timeZone: string): string {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  return `${fmt.format(new Date(start))} – ${fmt.format(new Date(end))}`
}

export function WorkCard({
  project,
  href,
  compact = false,
}: {
  project: Project
  href: string
  compact?: boolean
}) {
  // Rulebook 1.21.0: the job's day is the organisation's (`jobWorkStatus`), never London or the browser.
  const timeZone = useOrganizationTimeZone()
  const now = new Date()
  const status = deriveWorkStatus(project, now, timeZone)
  // Rulebook 1.122.0 §21: the ring, the days chip and the type are `worksCardProgress`, `worksCardDeadline` and
  // `jobTypeDisplay` (iOS calls the same functions).
  const pct = worksCardProgress(project, now, timeZone)
  const address = formatSiteAddress(project) || '—'
  // Rulebook 1.122.0 §21 `jobManagerDisplayName` on every card (Projects, Small works, Clients; owner 8 Dec): the
  // current managers from the managers list and this organisation's users documents — never the stored legacy label
  // when a manager was left out. The screen that shows cards loads both lists (`loadManagers`, `loadUsers`).
  const organizationId = useAuthStore((state) => state.organization?.id)
  const managers = useOperativeStore((state) => state.managers)
  const users = useRosterDocuments(organizationId)
  const manager = jobManagerDisplayName(project, { managers, users, organizationId }) || '—'
  const type = jobTypeDisplay(project).label
  const hue: SectionHue = href.includes('small-works') ? 'sw' : 'proj'
  const days = worksCardDeadline(project, now, timeZone).label

  if (compact) {
    return (
      <Link href={href} className="ritem" data-hue={hue}>
        <span className="ico-chip sm">{project.jobNumber.slice(0, 2)}</span>
        <span className="grow">
          <span className="t">{project.jobNumber}</span>
          <span className="s">{project.siteName}</span>
        </span>
        <StatusPill status={workStatusLabel(status)} />
      </Link>
    )
  }

  return (
    <Link href={href} className="pcard" data-hue={hue}>
      <div className="top">
        <div className="min-w-0 flex-1">
          <p className="job">{project.jobNumber}</p>
          <h3>{project.siteName}</h3>
          {type ? <p className="text-[13px] text-(--ink2)">{type}</p> : null}
        </div>
        <ProgressRing value={pct} hue={hue} />
      </div>
      <div className="body">
        <div className="meta">
          <div>
            <span>Client</span>
            {project.client?.name || '—'}
          </div>
          <div>
            <span>Programme</span>
            {formatRange(project.startDate, project.endDate, timeZone)}
          </div>
          <div>
            <span>Site</span>
            {address}
          </div>
          <div>
            <span>Status</span>
            <StatusPill status={workStatusLabel(status)} />
          </div>
        </div>
        <div className="foot">
          <span className="muted small grow">{manager}</span>
          <span className="pill" data-hue={hue}>
            {days}
          </span>
        </div>
      </div>
    </Link>
  )
}
