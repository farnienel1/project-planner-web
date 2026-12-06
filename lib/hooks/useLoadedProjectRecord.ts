/**
 * iOS parity source: Views/ProjectDetailView.swift project load for job tiles
 * Spec: docs/ios-parity/sections/16-job-tiles.md
 */
'use client'

import { useEffect, useRef, useState } from 'react'
import { useAuthStore } from '@/lib/stores/authStore'
import { useProjectStore } from '@/lib/stores/projectStore'
import type { Project } from '@/types'

export function useLoadedProjectRecord(
  recordId: string | string[] | undefined,
  collection: 'projects' | 'smallWorks' = 'projects'
) {
  const { organization, loading: authLoading } = useAuthStore()
  const { getProject, projects, smallWorks } = useProjectStore()
  const id = Array.isArray(recordId) ? recordId[0] : recordId
  const needle = String(id || '').trim().toLowerCase()
  const stored =
    (collection === 'smallWorks' ? smallWorks : projects).find((row) => row.id.toLowerCase() === needle) ||
    [...projects, ...smallWorks].find((row) => row.id.toLowerCase() === needle) ||
    null
  const [record, setRecord] = useState<Project | null>(stored)
  const [loading, setLoading] = useState(!stored)
  const [error, setError] = useState<string | null>(null)

  // Adjusted while rendering, not in effects (same order as the two effects this replaced): first the stored copy,
  // then the state for the record being asked for.
  const [syncedStored, setSyncedStored] = useState<{ id?: string; updatedAt?: unknown } | null>(null)
  if (!syncedStored || syncedStored.id !== stored?.id || syncedStored.updatedAt !== stored?.updatedAt) {
    setSyncedStored({ id: stored?.id, updatedAt: stored?.updatedAt })
    if (stored) {
      setRecord(stored)
      setLoading(false)
      setError(null)
    }
  }
  const request = [authLoading ? 'auth' : '', organization?.id ?? '', id ?? '', collection].join('\u0000')
  const [syncedRequest, setSyncedRequest] = useState<string | null>(null)
  if (syncedRequest !== request) {
    setSyncedRequest(request)
    if (authLoading) {
      if (!stored) setLoading(true)
    } else if (!id || !organization?.id) {
      setRecord(null)
      setError('Record not found.')
      setLoading(false)
    } else if (!stored) {
      setLoading(true)
      setError(null)
    }
  }

  // The read below judges "not found" against the stored copy as it was when the read started.
  const storedRef = useRef(stored)
  useEffect(() => {
    storedRef.current = stored
  })

  useEffect(() => {
    if (authLoading || !id || !organization?.id) return
    const storedAtStart = storedRef.current

    let cancelled = false
    getProject(organization.id, String(id), collection)
      .then((result) => {
        if (cancelled) return
        if (!result) {
          if (!storedAtStart) {
            setError('Record not found.')
            setRecord(null)
          }
        } else {
          setRecord(result)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Failed to load record.')
        setRecord(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [authLoading, organization?.id, id, collection, getProject])

  return { record, loading, error, organization }
}
