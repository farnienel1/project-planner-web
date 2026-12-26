/**
 * Project / small-works card. Visuals match the v2 prototype pcard.
 */

'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import type { Project } from '@/types'
import { formatSiteAddress } from '@/lib/maps/siteAddress'
import { worksCards, type WorksCard } from '@/lib/canonical'
import { workStatusLabel } from '@/lib/projects/workStatus'
import type { SectionHue } from '@/lib/ui/sectionHue'
import { ProgressRing } from '@/components/ui/media'
import { StatusPill } from '@/components/ui/controls'
import { useOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useRosterDocuments } from '@/lib/stores/siteAuditStore'
import { useOrganizationDayKey } from '@/lib/warnings/useOrganizationDayKey'

/**
 * The cards of a list, in order: every ring, days chip, status, type and manager line from one call of `worksCards`
 * (rulebook §21), so a long list does not read the people once per card. The job's day is the organisation's, never
 * London or the browser. The managers are the current ones on the managers list and this organisation's users documents,
 * never the stored legacy label when a manager was left out; the screen loads both lists (`loadManagers`, `loadUsers`).
 */
export function WorkCards({
  projects,
  hrefOf,
  keyOf = (project) => project.id,
  compact = false,
}: {
  projects: ReadonlyArray<Project>
  hrefOf: (project: Project) => string
  keyOf?: (project: Project) => string
  compact?: boolean
}) {
  const timeZone = useOrganizationTimeZone()
  const todayKey = useOrganizationDayKey(timeZone)
  const organizationId = useAuthStore((state) => state.organization?.id)
  const managers = useOperativeStore((state) => state.managers)
  const users = useRosterDocuments(organizationId)
  const cards = useMemo(
    () => worksCards({ jobs: projects, roster: { managers, users, organizationId }, now: todayKey, timeZone }),
    [projects, managers, users, organizationId, todayKey, timeZone]
  )
  const programmeDay = useMemo(
    () => new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }),
    [timeZone]
  )
  return projects.map((project, at) => (
    <WorkCard key={keyOf(project)} project={project} card={cards[at]} href={hrefOf(project)} compact={compact} programmeDay={programmeDay} />
  ))
}

function WorkCard({
  project,
  card,
  href,
  compact,
  programmeDay,
}: {
  project: Project
  card: WorksCard
  href: string
  compact: boolean
  programmeDay: Intl.DateTimeFormat
}) {
  const { status, progress, managerName } = card
  const address = formatSiteAddress(project) || '—'
  const type = card.type.label
  const hue: SectionHue = href.includes('small-works') ? 'sw' : 'proj'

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
        <ProgressRing value={progress} hue={hue} />
      </div>
      <div className="body">
        <div className="meta">
          <div>
            <span>Client</span>
            {project.client?.name || '—'}
          </div>
          <div>
            <span>Programme</span>
            {`${programmeDay.format(new Date(project.startDate))} – ${programmeDay.format(new Date(project.endDate))}`}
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
          <span className="muted small grow">{managerName || '—'}</span>
          <span className="pill" data-hue={hue}>
            {card.deadline.label}
          </span>
        </div>
      </div>
    </Link>
  )
}
