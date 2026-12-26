import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { storedJobCollection } from './jobCollection'

const looksIn = (stored: string[], refused: string[] = []) => async (kind: string, spelling: string) => {
  if (refused.includes(kind)) throw new Error('permission-denied')
  return stored.includes(`${kind}/${spelling}`)
}

describe('storedJobCollection', () => {
  it('names the kind the job is stored in, in any letter case', async () => {
    assert.equal(await storedJobCollection('ab-1', looksIn(['projects/AB-1'])), 'projects')
    assert.equal(await storedJobCollection('AB-1', looksIn(['smallWorks/ab-1'])), 'smallWorks')
  })

  it('names no kind for an id stored as a project and as a small work', async () => {
    assert.equal(await storedJobCollection('AB-1', looksIn(['projects/AB-1', 'smallWorks/AB-1'])), null)
    assert.equal(await storedJobCollection('AB-1', looksIn(['projects/ab-1', 'smallWorks/AB-1'])), null)
  })

  it('goes on with the kind this account may read, and names none when nothing is found', async () => {
    assert.equal(await storedJobCollection('AB-1', looksIn(['smallWorks/AB-1'], ['projects'])), 'smallWorks')
    assert.equal(await storedJobCollection('AB-1', looksIn([])), null)
  })
})
