/**
 * Rulebook 1.133.0 §35 (P155, owner decision 20 Dec): the words of the main menu, one set for every platform — the
 * iPhone's words ("Small works", "Operatives", "Sub contractors", "Help & support"). A company's stored labels
 * (`organizations/{orgId}.settings.uiLabels.navigationLabels`, seeded by web builds before 1.133.0) are no longer read
 * for the menu and are never written; nothing stored is deleted. Plain JSON in and out.
 */

import type { NavigationPageKey } from './navigationPages'

/**
 * Every menu entry's words, keyed by the web menu id (`dashboard_*`, also the key older web builds stored them under,
 * and `site_audit`, the iPhone's site-audit key). iOS maps its own ids onto these.
 */
export const MENU_ITEM_LABELS: Readonly<Record<string, string>> = Object.freeze({
  dashboard_home: 'Home',
  dashboard_clients: 'Clients',
  dashboard_projects: 'Projects',
  dashboard_small_works: 'Small works',
  dashboard_operatives: 'Operatives',
  dashboard_managers: 'Managers',
  dashboard_schedule: 'My Schedule',
  dashboard_daily_overview: 'Daily overview',
  dashboard_weekly_report: 'Weekly report',
  dashboard_payrun_snapshot: 'Payrun Snapshot',
  dashboard_warnings: 'Warnings',
  dashboard_tasks: 'Tasks',
  dashboard_annual_leave: 'Annual Leave',
  dashboard_site_map: 'Site map',
  dashboard_site_audit: 'Site audit',
  site_audit: 'Site audit',
  dashboard_timesheets: 'Timesheets',
  dashboard_variations: 'Variations',
  dashboard_qualifications: 'Qualifications',
  dashboard_my_qualifications: 'My qualifications',
  dashboard_job_types: 'Job types',
  dashboard_wholesalers: 'Wholesalers',
  dashboard_materials: 'Material catalogue',
  dashboard_sub_contractors: 'Sub contractors',
  dashboard_ideas: 'Feedback',
  dashboard_add_user: 'Add user',
  dashboard_manage_users: 'Manage users',
  dashboard_change_organisation: 'Switch organisation',
  dashboard_settings: 'Settings',
  dashboard_help: 'Help & support',
  dashboard_privacy: 'Privacy & terms',
  dashboard_reset_password: 'Reset password',
})

/** The words of the ten main pages (`NAVIGATION_PAGE_KEYS`, §35), for tab bars. */
export const NAVIGATION_PAGE_LABELS: Readonly<Record<NavigationPageKey, string>> = Object.freeze({
  home: MENU_ITEM_LABELS.dashboard_home,
  projects: MENU_ITEM_LABELS.dashboard_projects,
  smallWorks: MENU_ITEM_LABELS.dashboard_small_works,
  operatives: MENU_ITEM_LABELS.dashboard_operatives,
  annualLeave: MENU_ITEM_LABELS.dashboard_annual_leave,
  managers: MENU_ITEM_LABELS.dashboard_managers,
  wholesalers: MENU_ITEM_LABELS.dashboard_wholesalers,
  subContractors: MENU_ITEM_LABELS.dashboard_sub_contractors,
  settings: MENU_ITEM_LABELS.dashboard_settings,
  help: MENU_ITEM_LABELS.dashboard_help,
})

/** A menu entry's words, or `fallback` for an id the menu does not know. Stored company labels are never read. */
export function menuItemLabel(key: string, fallback: string): string {
  const label = typeof key === 'string' ? MENU_ITEM_LABELS[key] : undefined
  return typeof label === 'string' ? label : fallback
}
