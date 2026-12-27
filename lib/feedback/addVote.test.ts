/** "Vote instead" on a similar idea only ever adds a vote, by web's real store on the in-memory Firestore. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { loadWithFakeFirestore, refused, resetFirestore, store, writes } from '../testing/firestoreFake.ts'
import type { FeedbackSuggestion } from './types.ts'

const { useFeedbackStore, hasVoted } = loadWithFakeFirestore<typeof import('./feedbackStore.ts')>('../feedback/feedbackStore.ts')

const idea: FeedbackSuggestion = {
  id: 'idea-1', title: 'Export to Excel', details: 'Weekly reports as a spreadsheet', category: 'Reports', relatedFeature: 'reports', authorUserId: 'bob', authorName: 'Bob',
  organizationId: 'org-a', voteCount: 3, commentCount: 0, publicStatus: 'under_review', productDecision: 'none', pinned: false, hidden: false, createdAt: new Date(0), updatedAt: new Date(0),
}
const vote = (userId: string) => ({ id: `idea-1_${userId}`, suggestionId: 'idea-1', userId, createdAt: new Date(0) })
const shown = () => useFeedbackStore.getState().suggestions[0].voteCount
const voted = (userId: string) => hasVoted(useFeedbackStore.getState().votes, 'idea-1', userId)

beforeEach(() => {
  resetFirestore({ 'users/ann': {}, 'users/bob': {}, 'productFeedback/idea-1': { voteCount: 3 }, 'productFeedbackVotes/idea-1_bob': { suggestionId: 'idea-1', userId: 'bob' } })
  useFeedbackStore.setState({ suggestions: [idea], votes: [vote('bob')] })
})

test('a person who has not voted: their vote is added', async () => {
  assert.equal(await useFeedbackStore.getState().addVote(idea, 'ann'), true)
  assert.ok(store.has('productFeedbackVotes/idea-1_ann'))
  assert.equal(store.get('productFeedback/idea-1')?.voteCount, 4)
  assert.deepEqual([shown(), voted('ann')], [4, true])
})

test('a person who voted for it or wrote it: their vote stays and nothing is written', async () => {
  assert.equal(await useFeedbackStore.getState().addVote(idea, 'bob'), false)
  assert.deepEqual(writes, [])
  assert.ok(store.has('productFeedbackVotes/idea-1_bob'))
  assert.deepEqual([shown(), voted('bob')], [3, true])
})

test('a vote that is not saved is an error, and is not shown as cast', async () => {
  refused.add('users/ann')
  await assert.rejects(useFeedbackStore.getState().addVote(idea, 'ann'))
  assert.deepEqual([shown(), voted('ann')], [3, false])
})

test('the vote button on the board still takes a vote back', async () => {
  await useFeedbackStore.getState().toggleVote(idea, 'ann')
  assert.equal(voted('ann'), true)
  await useFeedbackStore.getState().toggleVote({ ...idea, voteCount: 4 }, 'ann')
  assert.deepEqual([shown(), voted('ann'), store.has('productFeedbackVotes/idea-1_ann')], [3, false, false])
})

test('the form waits for the vote, stays open with the message when it fails, and says when a vote is there already', () => {
  const form = readFileSync(new URL('../../components/feedback/FeedbackBoardScreen.tsx', import.meta.url), 'utf8').split('function ComposeModal(')[1]
  assert.doesNotMatch(form, /toggleVote/)
  const press = form.split('const voteInstead = async')[1]?.split('return (')[0] ?? ''
  assert.match(press, /if \(\(await addVote\(row, user\.id\)\) && formOpen\.current\) onClose\(\)\s+\} catch \(err\) \{\s+setSubmitError\(feedbackWriteError\(err\)\)/)
  assert.equal(press.split('onClose()').length, 2, 'closes in that one place only')
  assert.match(form, /hasVoted\(votes, row\.id, user\?\.id\) \? \(\s+<span[^>]*>You have already voted<\/span>/)
})
