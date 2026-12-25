/**
 * Contract fixtures for who hides and changes a job's site audit, and what a change writes (Android P701, P702). Plain
 * JSON in; the expected answers are the rulebook's.
 */
import {
  canEditSiteAudit,
  canSetSiteAuditVisibility,
  siteAuditEditError,
  siteAuditEditFields,
  siteAuditVisibilityToSave,
  type SiteAuditEdit,
} from './siteAuditEdit'

export const LEVELS = {
  admin: { isSuperAdmin: false, permissions: { adminAccess: true, manager: true, operativeMode: false } },
  manager: { isSuperAdmin: false, permissions: { adminAccess: false, manager: true, operativeMode: false } },
  operative: { isSuperAdmin: false, permissions: { adminAccess: false, manager: false, operativeMode: true } },
}

/** Who looks at an audit that `u-1` wrote. */
export const VIEWERS = {
  'the author': { userId: 'u-1' },
  'somebody else': { userId: 'u-2' },
  'the author, under an earlier id': { userId: 'u-2', earlierIds: ['u-1'], organizationId: 'A', homeOrganizationId: 'A' },
  'the author, whose own company is another one': { userId: 'u-1', organizationId: 'B', homeOrganizationId: 'A' },
  'an earlier id, own company another one': { userId: 'u-2', earlierIds: ['u-1'], organizationId: 'B', homeOrganizationId: 'A' },
  'an earlier id, own company not known': { userId: 'u-2', earlierIds: ['u-1'], organizationId: 'B', homeOrganizationId: null },
}

/** An audit as it was opened. */
export const OPENED_AUDIT: SiteAuditEdit = {
  type: 'Safety Audit', customTitle: 'North stairs', dateKey: '2026-12-21', visibleToOperatives: true,
  items: [
    { id: 'i-1', title: 'Loose rail', location: 'Level 1', comments: 'Tighten', assignee: '', annotations: '' },
    { id: 'i-2', title: 'Wet floor', location: 'Level 2', comments: '', assignee: 'Kim', annotations: '' },
  ],
}
/** The same audit as stored, with a colleague's change (`comments` of the second photo) and fields the form does not show. */
export const STORED_AUDIT = {
  type: 'Safety Audit', customTitle: 'North stairs', visibleToOperatives: true, createdByUserId: 'u-1', projectId: 'job-1',
  items: [
    { id: 'i-1', title: 'Loose rail', location: 'Level 1', comments: 'Tighten', photoURL: 'photo-1', takenAt: 1 },
    { id: 'i-2', title: 'Wet floor', location: 'Level 2', comments: 'Dried', assignee: 'Kim', photoURL: 'photo-2' },
  ],
}
/** An audit whose first photo was stored without a title. */
export const OPENED_UNTITLED: SiteAuditEdit = { ...OPENED_AUDIT, items: [{ ...OPENED_AUDIT.items[0], title: '' }, OPENED_AUDIT.items[1]] }
const change = (over: Partial<SiteAuditEdit>, item?: Partial<SiteAuditEdit['items'][number]>, opened = OPENED_AUDIT): SiteAuditEdit => ({
  ...opened, ...over, items: opened.items.map((row, index) => (index === 0 && item ? { ...row, ...item } : row)),
})
export const AUDIT_EDITS: Record<string, SiteAuditEdit> = {
  'nothing changed': change({}),
  'the title and the day': change({ customTitle: ' South stairs ', dateKey: '2026-12-22' }),
  'the text of one photo': change({}, { comments: 'Tightened today' }),
  'a text emptied': change({}, { comments: '' }),
  'hidden from operatives': change({ visibleToOperatives: false }),
  'a photo with its title taken out': change({}, { title: ' ' }),
  'a day that does not exist': change({ dateKey: '2026-02-30' }),
}

type Sample = { function: string; name: string; args: unknown[]; expected: unknown }

export function siteAuditEditCases(): Sample[] {
  const out: Sample[] = []
  const push = (fn: string, name: string, args: unknown[], run: (...args: never[]) => unknown) => {
    out.push({ function: fn, name, args, expected: JSON.parse(JSON.stringify(run(...(args as never[])))) })
  }
  // P701.
  for (const [name, user] of Object.entries({ ...LEVELS, nobody: null })) {
    push('canSetSiteAuditVisibility', name, [user], canSetSiteAuditVisibility as never)
    for (const stored of [null, false]) push('siteAuditVisibilityToSave', `${name} hides ${stored === null ? 'a new audit' : 'one that is hidden'}`, [{ user, chosen: false, stored }], siteAuditVisibilityToSave as never)
  }
  // P702.
  for (const [level, user] of Object.entries(LEVELS))
    for (const [name, viewer] of Object.entries(VIEWERS)) push('canEditSiteAudit', `${level}: ${name}`, [{ createdByUserId: 'u-1' }, { user, ...viewer }], canEditSiteAudit as never)
  push('canEditSiteAudit', 'operative, no author stored', [{ createdByUserId: null }, { user: LEVELS.operative, userId: '', earlierIds: [null] }], canEditSiteAudit as never)
  for (const [name, next] of Object.entries(AUDIT_EDITS)) {
    push('siteAuditEditError', name, [{ opened: OPENED_AUDIT, next }], siteAuditEditError as never)
    push('siteAuditEditFields', name, [{ auditId: 'audit-1', stored: STORED_AUDIT, opened: OPENED_AUDIT, next, user: LEVELS.manager }], siteAuditEditFields as never)
  }
  push('siteAuditEditError', 'a photo stored without a title, another text changed', [{ opened: OPENED_UNTITLED, next: change({}, { comments: 'Tightened today' }, OPENED_UNTITLED) }], siteAuditEditError as never)
  push('siteAuditEditFields', 'an operative cannot hide it', [{ auditId: 'audit-1', stored: STORED_AUDIT, opened: OPENED_AUDIT, next: AUDIT_EDITS['hidden from operatives'], user: LEVELS.operative }], siteAuditEditFields as never)
  return out
}
