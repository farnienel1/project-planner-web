/**
 * iOS parity source: Views/ProjectDetailView.swift ProjectVisibilitySettingsView ~L2517
 * Spec: docs/ios-parity/sections/16-job-tiles.md
 *
 * Rulebook 1.33.0 (owner decisions 6 Nov): every manager sees every job, so the managers' hide list
 * (`hiddenManagerUserIds`) is gone — this page shows only the operatives list ("Hide this job from these
 * operatives"). `visibleJobs` hides the job from an operative named in `hiddenOperativeUserIds`, even when booked on it.
 * A stored `hiddenManagerUserIds` is left as it is (never read, never written here).
 */
'use client'

import { plainErrorMessage } from '@/lib/errors/plainError'
import { useEffect, useMemo, useState } from 'react'
import { CheckCircleIcon } from '@heroicons/react/24/solid'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import { projectToSaveInput } from '@/lib/firebase/projectPayload'
import { hiddenOperativeIdsAfterToggle, jobHiddenFromPerson } from '@/lib/canonical/worksLists'
import { samePersonIds } from '@/lib/staff/userRosterUtils'
import {
  getVisibilityOperativeUsers,
  matchesRosterSegment,
  type RosterSegment,
} from '@/lib/staff/userRosterUtils'
import { ErrorBanner } from '@/components/dashboard/PageShell'
import type { Project, User } from '@/types'

type VisibilitySegment = 'all' | RosterSegment

const FILTERS: { id: VisibilitySegment; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
  { id: 'pending', label: 'Pending' },
]

function sameIds(a: Set<string>, b: string[] | undefined): boolean {
  const other = new Set(b ?? [])
  if (a.size !== other.size) return false
  for (const id of a) if (!other.has(id)) return false
  return true
}

export function ProjectVisibilityPage({
  project,
  collection,
}: {
  project: Project
  collection: 'projects' | 'smallWorks'
}) {
  const { organization } = useAuthStore()
  const { users, claimedEmails, loadUsers, userIdAliases } = useOrgUserStore()
  const { saveProject } = useProjectStore()
  const [segment, setSegment] = useState<VisibilitySegment>('active')
  const [showSearch, setShowSearch] = useState(false)
  const [search, setSearch] = useState('')
  const [hiddenOperatives, setHiddenOperatives] = useState<Set<string>>(
    () => new Set(project.hiddenOperativeUserIds ?? [])
  )
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (organization?.id) loadUsers(organization.id)
  }, [organization?.id, loadUsers])

  // A different job, or the stored list changing (another device), resets the toggles.
  const [hiddenFor, setHiddenFor] = useState({ id: project.id, ids: project.hiddenOperativeUserIds })
  // By what the list says: every change to any job brings a new list object for this one too.
  if (hiddenFor.id !== project.id || !sameIds(new Set(hiddenFor.ids ?? []), project.hiddenOperativeUserIds)) {
    setHiddenFor({ id: project.id, ids: project.hiddenOperativeUserIds })
    setHiddenOperatives(new Set(project.hiddenOperativeUserIds ?? []))
  }

  const dirty = !sameIds(hiddenOperatives, project.hiddenOperativeUserIds)

  const roster = useMemo(() => {
    return getVisibilityOperativeUsers(users, claimedEmails).filter((user) => {
      if (segment === 'all') return true
      return matchesRosterSegment(user, segment)
    })
  }, [users, claimedEmails, segment])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return roster
    return roster.filter((user) => {
      const name = `${user.firstName} ${user.surname}`.toLowerCase()
      return name.includes(q) || user.email.toLowerCase().includes(q)
    })
  }, [roster, search])

  // Rulebook 1.132.0 (P31): the tick and the toggle read `jobHiddenFromPerson` / `hiddenOperativeIdsAfterToggle`, the
  // same id test `visibleJobs` uses (no case, no `user:` prefix), so the tick always matches what is hidden.
  // Every id the person goes by (own id first, then same-email accounts and the roster's former ids), as `visibleJobs`
  // reads them, so an entry stored under an older id still shows ticked (review of #574).
  const personIds = (userId: string) => Array.from(samePersonIds(userId, users, userIdAliases))
  const isHidden = (userId: string) => jobHiddenFromPerson(Array.from(hiddenOperatives), personIds(userId))

  const toggleHidden = (user: User) => {
    setSaved(false)
    setError(null)
    const list = Array.from(hiddenOperatives)
    const ids = personIds(user.id)
    setHiddenOperatives(new Set(hiddenOperativeIdsAfterToggle(list, ids, !jobHiddenFromPerson(list, ids))))
  }

  const saveVisibility = async () => {
    if (!organization?.id) return
    setSaving(true)
    setError(null)
    try {
      const input = projectToSaveInput(
        {
          ...project,
          hiddenOperativeUserIds: Array.from(hiddenOperatives),
          updatedAt: new Date(),
        },
        organization.id
      )
      // This screen edits only the hidden list, so the save compares with the job as stored now: exactly that change is
      // written. Before, it compared with the job as the screen opened, so unhiding someone after a save wrote nothing.
      await saveProject(input, collection, { base: project })
      setSaved(true)
    } catch (err: unknown) {
      setError(plainErrorMessage(err, 'Failed to save visibility'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gmain">
      <div>
        <h2 className="h2">Hide this job from these operatives</h2>
        <p className="mt-2 muted small" style={{ lineHeight: 1.55 }}>
          Untick an operative to hide this job from them, even when they are booked on it. Admins and managers always
          see every job.
        </p>
      </div>

      <div className="stack">
        {error && <ErrorBanner message={error} />}

        <div className="row wrap">
          <label className="f" style={{ margin: 0 }}>
            <span className="sr-only">Filter</span>
            <select
              value={segment}
              onChange={(e) => setSegment(e.target.value as VisibilitySegment)}
              className="in"
              aria-label="Filter"
              style={{ width: 160, height: 44 }}
            >
              {FILTERS.map((item) => (
                <option key={item.id} value={item.id}>
                  Filter: {item.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
              setShowSearch((v) => !v)
              if (showSearch) setSearch('')
            }}
            className="btn"
          >
            Search
          </button>
        </div>

        {showSearch && (
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search user"
            className="in"
            aria-label="Search user"
          />
        )}

        <section className="card overflow-hidden">
          {filtered.length === 0 ? (
            <p className="card-b muted small" style={{ textAlign: 'center' }}>
              No users match this filter.
            </p>
          ) : (
            <div className="card-b rows">
              {filtered.map((user) => {
                const hidden = isHidden(user.id)
                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => toggleHidden(user)}
                    className="ritem"
                    aria-pressed={!hidden}
                  >
                    <span className="grow">
                      <span className="t">
                        {user.firstName} {user.surname}
                      </span>
                      <span className="s">
                        {user.email}
                      </span>
                    </span>
                    {hidden ? (
                      <span
                        className="grid h-6 w-6 place-items-center rounded-full"
                        style={{ boxShadow: 'inset 0 0 0 2px var(--line2)' }}
                        aria-label="Hidden"
                      />
                    ) : (
                      <CheckCircleIcon className="h-6 w-6 text-(--blue)" aria-label="Visible" />
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </section>

        <div className="row wrap">
          <button
            type="button"
            className="btn primary"
            disabled={saving || !dirty}
            onClick={() => void saveVisibility()}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
          {saved && !dirty ? <span className="muted small">View access saved.</span> : null}
          {dirty ? <span className="muted small">Unsaved changes</span> : null}
        </div>
      </div>
    </div>
  )
}
