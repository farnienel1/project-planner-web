'use client'

import { useEffect, useState } from 'react'
import { useLiveOrganizationDetails } from '@/components/settings/useLiveOrganizationSettings'
import { DEFAULT_INVOICING, DEFAULT_MY_SCHEDULE, DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { organizationTimeZone } from '@/lib/canonical'
import type { TimesheetInputLoad } from '@/lib/timesheets/timesheetInputs'

/** How long a timesheet page waits for the server before it says so (it goes on listening). */
const SLOW_MS = 8_000

/** The value of the render before, for as long as it says the same: a new copy of the same thing changes nothing. */
export function useSameWhileEqual<T>(value: T): T {
  const [held, setHeld] = useState(value)
  if (held === value || JSON.stringify(held) === JSON.stringify(value)) return held
  setHeld(value)
  return value
}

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

/**
 * What a timesheet is priced from besides pay rates, out of the live `organizations/{orgId}` document: working hours with
 * their history, payment runs, schedule options and the zone. Each keeps its identity until it itself changes.
 */
export function useTimesheetOrgSettings(attempt: number) {
  const { organizationId, details, status } = useLiveOrganizationDetails()
  const key = `${organizationId}|${attempt}`
  const answer: TimesheetInputLoad = details ? 'loaded' : status === 'failed' ? 'failed' : 'loading'
  const load = failedWhenSlow(answer, useSlowKey(answer === 'loading' && Boolean(organizationId), key), key)
  return {
    load,
    invoicing: useSameWhileEqual(details?.invoicing ?? DEFAULT_INVOICING),
    payrollPolicy: useSameWhileEqual(details?.payrollTimePolicy ?? DEFAULT_PAYROLL_POLICY),
    payrollPolicyPrior: useSameWhileEqual(details?.payrollTimePolicyPrior ?? null),
    payrollPolicyEffectiveFrom: details?.payrollTimePolicyEffectiveFrom ?? null,
    payrollPolicyState: useSameWhileEqual(details?.payrollTimePolicyState ?? null),
    scheduleOptions: useSameWhileEqual(details?.myScheduleOptions ?? DEFAULT_MY_SCHEDULE),
    timeZone: organizationTimeZone(details?.countryCode),
  }
}
