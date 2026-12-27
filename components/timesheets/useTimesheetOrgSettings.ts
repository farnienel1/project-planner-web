'use client'

import { useState } from 'react'
import { useLiveOrganizationDetails } from '@/components/settings/useLiveOrganizationSettings'
import { DEFAULT_INVOICING, DEFAULT_MY_SCHEDULE, DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { organizationTimeZone } from '@/lib/canonical'
import { failedWhenSlow, useSlowKey } from '@/components/timesheets/useSlowKey'
import type { TimesheetInputLoad } from '@/lib/timesheets/timesheetInputs'

/** The value of the render before, for as long as it says the same: a new copy of the same thing changes nothing. */
export function useSameWhileEqual<T>(value: T): T {
  const [held, setHeld] = useState(value)
  if (held === value || JSON.stringify(held) === JSON.stringify(value)) return held
  setHeld(value)
  return value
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
