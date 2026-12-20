import { menuItemLabel } from '@/lib/canonical'

type OrganizationSettings = Record<string, any> | undefined

/**
 * Rulebook 1.133.0 §35 (P155): the menu uses one shared set of words (`menuItemLabel`), the iPhone's. A company's
 * stored `settings.uiLabels.navigationLabels` (seeded by web before 1.133.0) is ignored, never written, never deleted.
 * `settings` stays in the signature so callers need no change.
 */
export function getNavigationLabel(
  _settings: OrganizationSettings,
  key: string,
  fallback: string
): string {
  return menuItemLabel(key, fallback)
}
