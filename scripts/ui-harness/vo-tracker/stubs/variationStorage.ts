/* Harness stand-in for lib/variations/variationStorage: listeners read window fixtures, every write the screen asks for
   is recorded on window.__CALLS__ with its arguments (Dates as ISO strings), then applied to the fixtures so the
   screen moves on as it would. `window.__FAIL__ = 'name'` makes that call reject once (for the warn banner). */
import { variationNumberChangeChoice, variationNumberChangeWriteFields, variationRenumberPlan } from '@/lib/canonical'
export { VariationsChangedError, variationCopyWarning, variationRecipientIds } from '@/lib/variations/variationStorage'

const w = window as any
w.__CALLS__ = w.__CALLS__ || []
const rowsListeners: Array<(rows: any[]) => void> = []
const trackerListeners: Array<(t: any) => void> = []
const emit = () => {
  for (const fn of rowsListeners) fn(w.__FIX__.rows.map((r: any) => ({ ...r })))
  for (const fn of trackerListeners) fn(w.__FIX__.tracker ? { ...w.__FIX__.tracker } : null)
}
const plain = (value: unknown) =>
  JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === 'function' ? undefined : v)))
async function record(name: string, args: unknown[]) {
  w.__CALLS__.push({ name, args: plain(args) })
  await new Promise((r) => setTimeout(r, 30))
  if (w.__FAIL__ === name) {
    w.__FAIL__ = null
    throw new Error(`Harness: ${name} refused.`)
  }
}
const patchRow = (id: string, changes: Record<string, unknown>) => {
  w.__FIX__.rows = w.__FIX__.rows.map((r: any) => (r.id === id ? { ...r, ...changes } : r))
}

export function subscribeParentVariations(_org: string, _parent: string, cb: (rows: any[]) => void) {
  rowsListeners.push(cb)
  setTimeout(emit, 0)
  return () => rowsListeners.splice(rowsListeners.indexOf(cb), 1)
}
export function subscribeVariationTracker(_org: string, _parent: string, cb: (t: any) => void) {
  trackerListeners.push(cb)
  setTimeout(emit, 0)
  return () => trackerListeners.splice(trackerListeners.indexOf(cb), 1)
}
export async function applyVariationOrder(input: any) {
  await record('applyVariationOrder', [input])
  const plan = variationRenumberPlan({ rows: input.baseRows, order: input.order, prefix: input.tracker?.prefix, padding: input.tracker?.padding })
  return { changed: plan.rows.filter((r: any) => r.changed).map((r: any) => ({ id: r.id, from: r.from, to: r.to })), copiesFailed: [] }
}
export async function setVariationStatus(input: any) {
  await record('setVariationStatus', [input])
  patchRow(input.variation.id, { status: input.status, submittedAt: input.status === 'submitted' ? new Date('2026-12-07T10:00:00Z') : input.variation.submittedAt })
  emit()
}
export async function updateVariation(input: any) {
  await record('updateVariation', [input])
  // The heading and description (inline edits) and the line items (the editor over the tracker, owner 7 Dec).
  const v = input.variation
  patchRow(v.id, { heading: v.heading, description: v.description, isDeleted: v.isDeleted, labour: v.labour, materials: v.materials, customLines: v.customLines, subcontractorLines: v.subcontractorLines })
  emit()
  return { copiesFailed: [] }
}
export async function softDeleteVariation(organizationId: string, variation: any, actorUid: string) {
  await record('softDeleteVariation', [organizationId, variation, actorUid])
  patchRow(variation.id, { isDeleted: true })
  emit()
  return { copiesFailed: [] }
}
export async function createVariation(input: any) {
  await record('createVariation', [input])
  return { voNumber: 'VO-011', saveOutcome: { copiesFailed: [] } }
}
export async function enableTracker(input: any) {
  await record('enableTracker', [input])
  w.__FIX__.tracker = { ...w.__FIX__.tracker, enabled: true }
  emit()
}
export async function disableTracker(...args: unknown[]) {
  await record('disableTracker', args)
  w.__FIX__.tracker = { ...w.__FIX__.tracker, enabled: false }
  emit()
}
export async function setTrackerOrderLock(input: any) {
  await record('setTrackerOrderLock', [input])
  w.__FIX__.tracker = { ...w.__FIX__.tracker, orderLocked: input.locked, orderLockedByName: 'Test Admin', orderLockedAt: new Date('2026-12-06T09:00:00Z') }
  emit()
}

// The editor's reads and evidence writes (VariationEditor.tsx). Evidence is not uploaded in the harness.
export async function loadCustomTrades(...args: unknown[]) {
  await record('loadCustomTrades', args)
  return ['Dryliner']
}
export async function saveCustomTrade(...args: unknown[]) {
  await record('saveCustomTrade', args)
  return ['Dryliner', String(args[1])]
}
export async function addVariationEvidence(input: any) {
  await record('addVariationEvidence', [input])
  return { linked: input.entries, notLinked: [], copiesFailed: [], error: null }
}
export async function removeEvidenceObject(...args: unknown[]) {
  await record('removeEvidenceObject', args)
}

// Rulebook 1.107.0 "Change number". Self-contained (only lib/canonical), so the stand-in still builds on a tree without
// lib/variations/variationNumberChange. The rule is asked on the fixture rows (removed included) exactly as the real
// transaction asks it on the stored copies; a refusal or an unanswered question throws (nothing recorded as written).
export class VariationNumberChangeRefusedError extends Error {}
export class VariationNumberChangeConfirmError extends Error {
  constructor(public readonly question: string) {
    super(question)
  }
}
export async function changeVariationNumber(input: any) {
  await record('changeVariationNumber', [{ ...input, screenRows: input.screenRows.map((r: any) => r.id) }])
  const choice = variationNumberChangeChoice({
    typed: input.typed,
    variationId: input.variationId,
    variations: w.__FIX__.rows,
    tracker: w.__FIX__.tracker,
    role: input.role,
    managesJob: input.managesJob,
  })
  if (!choice.ok) throw new VariationNumberChangeRefusedError(choice.message)
  if (choice.needsConfirm && !input.confirmedReuse) throw new VariationNumberChangeConfirmError(choice.needsConfirm)
  const row = w.__FIX__.rows.find((r: any) => r.id === input.variationId)
  const at = new Date('2026-12-07T10:00:00Z')
  // 1.108.0: every variation of the job (removed included) and the tracker format, so `set` carries the new place.
  const write = variationNumberChangeWriteFields({
    stored: row,
    variationId: row.id,
    variations: w.__FIX__.rows,
    tracker: { prefix: w.__FIX__.tracker?.prefix, padding: w.__FIX__.tracker?.padding },
    number: choice.number,
    at,
    byUid: input.actor.uid,
    platform: 'web',
  })
  w.__WRITES__ = [...(w.__WRITES__ || []), { variation: plain(write?.set), trackerVersion: (w.__FIX__.tracker?.version ?? 0) + 1 }]
  patchRow(row.id, { ...(write?.set || {}) })
  w.__FIX__.tracker = { ...w.__FIX__.tracker, version: (w.__FIX__.tracker?.version ?? 0) + 1 }
  emit()
  return { id: row.id, from: row.voNumber, to: choice.number, copiesFailed: false }
}
