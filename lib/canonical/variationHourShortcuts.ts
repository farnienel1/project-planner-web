/**
 * The hours buttons of a variation's labour line (P592): "Half day", "Full day" and "Day + 2" from the company's own
 * working hours, as the iPhone has them. The website had a fixed 4, 8 and 10.
 */
import { weekdayPaidHours, type OrgPayrollTimePolicy } from './organizationSettings'
import { standardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'

export type VariationHourShortcut = { label: string; hours: number }

/**
 * `policy`: the working hours in effect today, or the whole state (read on `dayKey`, today in the company's time zone).
 * Full day is `weekdayPaidHours`. No buttons while the working hours are not known or no paid day can be worked out: the hours are typed.
 */
export function variationHourShortcuts(input: {
  policy: OrgPayrollTimePolicy | PayrollTimePolicyState | null | undefined
  dayKey?: string | null
}): VariationHourShortcut[] {
  const policy = standardDayOn<OrgPayrollTimePolicy>(input.policy, input.dayKey)
  const full = policy ? weekdayPaidHours(policy) : 0
  if (!(full > 0)) return []
  return [
    { label: 'Half day', hours: full / 2 },
    { label: 'Full day', hours: full },
    { label: 'Day + 2', hours: full + 2 },
  ]
}

/** The hours each a new labour line starts with (owner 26 Dec, point 25): a full day of those buttons, else 0, to be typed. */
export function variationNewLabourHours(shortcuts: ReadonlyArray<VariationHourShortcut> | null | undefined): number {
  return (shortcuts ?? []).find((shortcut) => shortcut.label === 'Full day')?.hours ?? 0
}
