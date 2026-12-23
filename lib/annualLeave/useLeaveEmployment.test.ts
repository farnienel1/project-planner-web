/** The leave balance reads the pay profiles the rulebook names (`personPayProfileIds`), in its order, each once. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import Module, { createRequire } from 'node:module'
import { personPayProfileIds } from '../canonical/index.ts'

const asked: string[] = []
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
const load = loader._load
loader._load = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request === 'firebase/firestore') {
    return {
      doc: (_db: unknown, ...path: string[]) => path[path.length - 1],
      getDoc: async (id: string) => {
        asked.push(id)
        return { id, exists: () => id === 'former-2', data: () => ({ employmentType: 'paye' }) }
      },
    }
  }
  if (/lib\/firebase\/ensureFirebase(\.ts)?$/.test(request)) return { getFirebaseDb: () => ({}) }
  if (/lib\/access\/securitySwitches(\.ts)?$/.test(request)) return { privatePayFor: () => true, securitySwitchesReady: async () => undefined }
  return load.call(this, request, ...rest)
}
const { loadLeaveEmployment } = createRequire(import.meta.url)('./useLeaveEmployment.ts') as typeof import('./useLeaveEmployment.ts')
loader._load = load

test('the ids asked for are personPayProfileIds, until one has a profile', async () => {
  const person = { id: 'u1', employmentType: null, formerUserIds: ['former-1', ' former-1 ', 'u1', '', 'former-2', 'former-3'] }
  const employment = await loadLeaveEmployment('org', person)
  assert.deepEqual(asked, personPayProfileIds(person).slice(0, 3))
  assert.equal(employment?.employmentType, 'paye')
})
