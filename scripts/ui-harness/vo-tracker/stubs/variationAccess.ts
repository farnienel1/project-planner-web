/* Harness only: the real access rules, except `?cost=0` forces the no-cost layout for a layout check. */
import { canSeeVariationCostsFor as real } from '@/lib/variations/variationAccess'
export * from '@/lib/variations/variationAccess'
export function canSeeVariationCostsFor(...args: Parameters<typeof real>): boolean {
  if (new URLSearchParams(location.search).get('cost') === '0') return false
  return real(...args)
}
