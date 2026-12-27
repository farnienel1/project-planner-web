'use client'

import { useEffect, useState } from 'react'
import type { TimesheetInputLoad } from '@/lib/timesheets/timesheetInputs'

/** How long a timesheet page waits for the server before it says so (it goes on listening). */
const SLOW_MS = 8_000

/** The key that has been waited for too long, if any. */
export function useSlowKey(waiting: boolean, key: string): string | null {
  const [slow, setSlow] = useState<string | null>(null)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setSlow(key), SLOW_MS)
    return () => clearTimeout(timer)
  }, [waiting, key])
  return slow
}

/** A wait that took too long is said as a failed one, with Retry, until the answer comes. */
export function failedWhenSlow(load: TimesheetInputLoad, slowKey: string | null, key: string): TimesheetInputLoad {
  return load === 'loading' && slowKey === key ? 'failed' : load
}
