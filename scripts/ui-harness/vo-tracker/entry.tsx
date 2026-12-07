/* Harness: renders the real VariationTrackerScreen with fixture stores and recorded writes (no Firebase).
   ?state=tracker|off|locked|filtered|empty|noaccess  ?theme=light|dark  ?cost=0 (layout only)  ?removed=1 (1.107.0) */
import { createRoot } from 'react-dom/client'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { useSubcontractorStore } from '@/lib/stores/subcontractorStore'
import { VariationTrackerScreen } from '@/components/variations/VariationTrackerScreen'

const w = window as any
const params = new URLSearchParams(location.search)
const state = params.get('state') || 'tracker'
const theme = params.get('theme') || 'light'
document.documentElement.setAttribute('data-theme', theme)
document.documentElement.style.colorScheme = theme
w.__FIXTURES__ = { 'organizations/org1': { name: 'Harness Ltd', countryCode: 'GB', currency: 'GBP' } }

const day = (d: string) => new Date(`${d}T09:00:00Z`)
// Material lines as stored (`quantity` text, with `quantityValue` + `unit` from 1.52.0, or text only from older builds).
const MATERIALS = [
  { name: 'Copper cable 2.5mm twin and earth', quantity: '100m', quantityValue: 100, unit: 'm' },
  { name: 'Metal back box 35mm', quantity: '12', quantityValue: 12, unit: 'no' },
  { name: 'Cable tray 150mm', quantity: '6m', quantityValue: 6, unit: 'm' },
  { name: 'Fire sealant', quantity: '2box', quantityValue: 2, unit: 'box' },
  { name: 'Galvanised steel fixings', quantity: '2.5kg', quantityValue: 2.5, unit: 'kg' },
  { name: 'Isolator 20A', quantity: '1' },
  { name: 'Conduit couplers', quantity: '1-' },
]
const lines = (n: number, prefix: string) => MATERIALS.slice(0, n).map((m, i) => ({ id: `${prefix}${i}`, ...m }))
const files = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `f${i}`, fileName: `photo-${i}.jpg`, contentType: 'image/jpeg', sizeBytes: 1000, storagePath: `x/f${i}`, downloadURL: '', uploadedByUid: 'u1', uploadedAt: day('2026-10-01') }))
function row(n: number, over: Record<string, unknown>) {
  const vo = `VO-${String(n).padStart(3, '0')}`
  return {
    id: `v${n}`,
    orgId: 'org1',
    parentType: 'project',
    parentId: 'p1',
    parentName: 'C984 · 71 Broadwick Street',
    origin: 'app',
    voNumber: vo,
    sequence: n,
    voNumberLocked: false,
    numberHistory: [],
    heading: `Variation ${n}`,
    description: '',
    status: 'open',
    labour: [{ id: 'l', trade: 'Electrician', hours: 8 * ((n % 4) + 1) }],
    materials: lines(n % 3, 'm'),
    customLines: n % 4 === 0 ? [{ id: 'c', name: 'Hire', description: '', quantity: 1, cost: 120.5 }] : [],
    subcontractorLines: [],
    evidence: files(n % 2),
    totalLabourHours: 0,
    materialLineCount: 0,
    evidenceCount: 0,
    createdByUid: 'u1',
    createdByName: 'Test Admin',
    createdAt: day(`2026-10-${String(n).padStart(2, '0')}`),
    updatedByUid: 'u1',
    updatedAt: day('2026-11-01'),
    statusHistory: [],
    submittedAt: null,
    closedAt: null,
    isDeleted: false,
    ...over,
  }
}
const rows =
  state === 'empty'
    ? []
    : [
        row(1, { materials: lines(7, 'm'), heading: 'TEST variation', description: 'Strip out existing gas pipework in plant room and cap off.\nRe-route to new manifold, test and certify.\nIncludes two operatives for the full shift.', status: 'submitted', submittedAt: day('2026-10-05') }),
        row(2, { heading: 'Testing Var', description: 'Additional containment run along the east corridor.', numberHistory: [{ from: 'VO-003', to: 'VO-002', at: day('2026-11-02'), byUid: 'u1' }] }),
        row(3, { heading: 'TEST', description: 'Replace damaged isolator found during survey.' }),
        row(4, { materials: lines(5, 'm'), heading: 'Test bar', description: 'Extra lighting points in the bar area, as instructed on site by the client’s PM.\nFirst fix only — second fix to follow.' }),
        row(5, { heading: 'Closed one', description: 'No longer required.', status: 'closed', submittedAt: day('2026-10-09') }),
        row(6, { heading: 'A very long heading that keeps going to check that the words wrap inside the column and never run under the status buttons', description: 'Supercalifragilisticexpialidociouslylongwordwithoutanyspacesatalltocheckoverflowwrapping' }),
        row(7, { heading: 'Seven', createdByName: '' }),
        row(8, { heading: 'Eight', materials: [], evidence: [], customLines: [] }),
        row(9, { heading: 'Nine' }),
        row(10, { heading: 'Ten' }),
        // ?removed=1 (1.107.0 Change number checks only): a removed variation that was never sent (VO-011, its number
        // may be reused after a question) and one that was sent (VO-012; 1.109.0: reused after the sent question). Off by default, so the same-writes
        // comparison with origin/main reads the same fixtures.
        ...(params.get('removed') === '1'
          ? [
              row(11, { heading: 'Removed, never sent', isDeleted: true }),
              row(12, { heading: 'Removed after submit', isDeleted: true, statusHistory: [{ status: 'submitted' }], submittedAt: day('2026-10-20') }),
            ]
          : []),
      ]
w.__FIX__ = {
  rows,
  tracker:
    state === 'off'
      ? { parentId: 'p1', parentType: 'project', enabled: false, numberingMode: 'lockSubmitted', prefix: 'VO-', padding: 3, version: 1 }
      : {
          parentId: 'p1',
          parentType: 'project',
          enabled: true,
          numberingMode: 'lockSubmitted',
          prefix: 'VO-',
          padding: 3,
          version: 1,
          orderLocked: state === 'locked',
          orderLockedByName: state === 'locked' ? 'Test Admin' : null,
          orderLockedAt: state === 'locked' ? day('2026-12-06') : null,
        },
}

const admin = { id: 'u1', organizationId: 'org1', email: 'test.admin@example.test', firstName: 'Test', surname: 'Admin', role: 'admin', isSuperAdmin: false, isActive: true, permissions: { adminAccess: true, manager: true, projects: true, smallWorks: true } }
useAuthStore.setState({ user: state === 'noaccess' ? { ...admin, role: 'operative', permissions: { operativeMode: true } } : admin, organization: { id: 'org1', name: 'Harness Ltd' } } as any)
useOperativeStore.setState({ managers: [], loadManagers: async () => {} } as any)
useOrgUserStore.setState({ users: [], loadUsers: async () => {} } as any)
// The editor's subcontractor picker (read the first time the editor opens; a fixture here).
useSubcontractorStore.setState({ subcontractors: [{ id: 's1', name: 'Sparks Ltd' }], loadSubcontractors: async () => {} } as any)

const project = { id: 'p1', jobNumber: 'C984', siteName: '71 Broadwick Street', managerId: 'm1', managerIds: [] } as any
createRoot(document.getElementById('root')!).render(<VariationTrackerScreen project={project} parentType="project" />)
w.__READY__ = true
