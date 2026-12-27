'use client'

import { useCallback, useEffect, useState } from 'react'
import { failedWhenSlow, useSlowKey } from '@/components/timesheets/useSlowKey'
import { storedSheetOfFirstDay } from '@/lib/timesheets/timesheetStorage'

type Asked = { organizationId: string; userId: string; startDayKey: string; timeZone: string; ownerUserIds: ReadonlyArray<string>; own: boolean }
type Answer = { key: string; ids: string; sheet: { lastDayKey: string } | null; failed: boolean }

/**
 * Rulebook 1.201.0 §8: the stored sheet of a run whose first day alone is known (`storedSheetOfFirstDay`). `asked` null:
 * there is nothing to ask. Nothing of the sheet is shown or signed before the answer: until then the run is not known.
 * Where no sheet was found and the person turns out to have more ids (the people list came later), it is asked again; the
 * open page stays, and moves to the stored run only when a sheet is found.
 */
export function useStoredSheetOfFirstDay(
  asked: Asked | null
): { status: 'loading' | 'failed' | 'ready'; sheet: { lastDayKey: string } | null; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const key = asked ? [asked.organizationId, asked.userId, asked.startDayKey, asked.timeZone, asked.own].join('|') : ''
  const ids = asked?.ownerUserIds.join('|') ?? ''
  const answered = answer?.key === key && !answer.failed && (answer.sheet !== null || answer.ids === ids)
  useEffect(() => {
    if (!key || answered) return
    const [organizationId, userId, startDayKey, timeZone, own] = key.split('|')
    let cancelled = false
    storedSheetOfFirstDay({ organizationId, userId, startDayKey, timeZone, ownerUserIds: ids.split('|'), own: own === 'true' }).then(
      (sheet) => {
        if (!cancelled) setAnswer({ key, ids, sheet, failed: false })
      },
      (error) => {
        console.warn('[timesheets] the sheet of a link could not be read', error)
        if (!cancelled) setAnswer((held) => (held?.key === key && !held.failed ? held : { key, ids, sheet: null, failed: true }))
      }
    )
    return () => {
      cancelled = true
    }
  }, [key, ids, attempt, answered])
  const retry = useCallback(() => {
    setAnswer(null)
    setAttempt((value) => value + 1)
  }, [])
  if (!key) return { status: 'ready', sheet: null, retry }
  if (answer?.key !== key) return { status: 'loading', sheet: null, retry }
  return { status: answer.failed ? 'failed' : 'ready', sheet: answer.sheet, retry }
}

/**
 * Rulebook 1.201.0 §8: the stored sheet a link opens, and the first day it was stored under. Without one of the link's own
 * day the run around that day opens (`openedStartDayKey` its first day): then a sheet of that run is asked for too, or the
 * page showed a sheet of 1 to 15 February as the week that begins on the same day. `waitsFor`: what has to come before the
 * question can be asked (the people list), null once it is there; when it takes too long that is said, with Retry.
 */
export function useStoredSheetOfLink(
  asked: Asked | null,
  openedStartDayKey: string | null,
  waitsFor: string | null = null
): ReturnType<typeof useStoredSheetOfFirstDay> & { startDayKey: string | null } {
  const own = useStoredSheetOfFirstDay(asked)
  const around = asked && own.status === 'ready' && !own.sheet && openedStartDayKey && openedStartDayKey !== asked.startDayKey ? openedStartDayKey : null
  const opened = useStoredSheetOfFirstDay(asked && around ? { ...asked, startDayKey: around } : null)
  const slow = useSlowKey(waitsFor !== null, waitsFor ?? '')
  if (waitsFor !== null) return { ...own, status: failedWhenSlow('loading', slow, waitsFor) === 'failed' ? 'failed' : 'loading', sheet: null, startDayKey: null }
  return around ? { ...opened, startDayKey: around } : { ...own, startDayKey: asked?.startDayKey ?? null }
}
