'use client'

/**
 * The timesheet lists (Awaiting, Signed off, Exported, their counts on the hub, and My Timesheets) follow what other people
 * do while the page is open (RULEBOOK §2). A list asks its records through `load().read`; when one of them changes,
 * `changes` goes up and the list loads again, never while somebody is pressing the page or while `held`. Everything stops
 * when another company is opened, also when its own list then cannot be loaded, and when the page is left.
 */
import { useEffect, useState } from 'react'
import { createLiveQueries, createReloadPace, type LiveQueriesLoad } from '@/lib/firebase/liveQueries'

export function useLiveTimesheetList(organizationId: string | undefined, held = false): { changes: number; load: () => LiveQueriesLoad } {
  const [changes, setChanges] = useState(0)
  const [list] = useState(() => {
    const pace = createReloadPace(() => setChanges((value) => value + 1))
    return { pace, queries: createLiveQueries(pace.changed) }
  })
  useEffect(() => {
    list.pace.hold('busy', held)
  }, [list, held])
  useEffect(() => () => list.queries.stop(), [list, organizationId])
  useEffect(() => {
    const mouse = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') list.pace.hold('pressed', event.type !== 'pointercancel' && event.buttons > 0)
    }
    const touch = (event: TouchEvent) => list.pace.hold('touched', event.touches.length > 0)
    const mouseEvents = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const
    const touchEvents = ['touchstart', 'touchend', 'touchcancel'] as const
    for (const name of mouseEvents) window.addEventListener(name, mouse, { passive: true })
    for (const name of touchEvents) window.addEventListener(name, touch, { passive: true })
    return () => {
      for (const name of mouseEvents) window.removeEventListener(name, mouse)
      for (const name of touchEvents) window.removeEventListener(name, touch)
      list.pace.stop()
    }
  }, [list])
  return { changes, load: list.queries.load }
}
