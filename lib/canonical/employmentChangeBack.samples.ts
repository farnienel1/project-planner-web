/**
 * Contract cases (1.201.0 §8): a change of employment type that is taken back before it counts stores no change
 * (`applyEmploymentTypeChange`). Today is Sunday 20 December 2026 in every case.
 */
import * as rules from '.'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

const LONDON = 'Europe/London'
const NOW = '2026-12-20T09:30:00.000Z'
const change = (from: string, to: string, effective: string) => ({
  previousType: to, previousTransitionFrom: from, previousEffectiveAt: effective, nextType: from, effectiveAt: 'immediate', now: NOW, timeZone: LONDON,
})

/** Sam is PAYE; an admin planned "self-employed from 5 January". */
export const PLANNED = change('paye', 'self_employed', '2027-01-05T00:00:00.000Z')
export const EMPLOYMENT_CHANGES: Record<string, Record<string, unknown>> = {
  'a planned change taken back today': PLANNED,
  'taken back with a date before the planned one': { ...PLANNED, effectiveAt: '2027-01-02T00:00:00.000Z' },
  'taken back with the planned date itself': { ...PLANNED, effectiveAt: '2027-01-05T00:00:00.000Z' },
  'taken back with a day after the planned one': { ...PLANNED, effectiveAt: '2027-02-01T00:00:00.000Z' },
  'a change of today corrected the same day': change('paye', 'self_employed', '2026-12-20T00:00:00.000Z'),
  'a change of today corrected with Tomorrow': { ...change('paye', 'self_employed', '2026-12-20T00:00:00.000Z'), effectiveAt: '2026-12-21T00:00:00.000Z' },
  'the other way round': change('self_employed', 'paye', '2027-01-05T00:00:00.000Z'),
  'words written differently': { ...PLANNED, previousTransitionFrom: ' PAYE ' },
  'today in New York, already stored in UTC': { ...PLANNED, previousEffectiveAt: '2026-12-20T05:00:00.000Z', timeZone: 'America/New_York' },
  // As before: the change already counts for a day or more, so going back is a new change from today.
  'a change of yesterday': change('paye', 'self_employed', '2026-12-19T00:00:00.000Z'),
  'no change stored': { ...PLANNED, previousTransitionFrom: null, previousEffectiveAt: null },
  'the same type saved again keeps the planned change': { ...PLANNED, nextType: 'self_employed' },
}

export function employmentChangeBackCases(): Case[] {
  const out: Case[] = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value ?? null))
  const call = (fn: keyof typeof rules, name: string, ...args: unknown[]) => {
    const plain = json(args) as unknown[]
    out.push({ function: fn, name, input: plain[0], ...(plain.length > 1 ? { args: plain } : {}), expected: json((rules[fn] as (...given: unknown[]) => unknown)(...plain)) })
  }
  for (const [name, input] of Object.entries(EMPLOYMENT_CHANGES)) call('applyEmploymentTypeChange', name, input)
  return out
}
