/** Cross-platform contract cases for P971: when what a replay read is the server's last word. */
import { offlineLookIsFinal } from '.'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

export function offlineLookCases(): Case[] {
  const inputs: Array<[string, Record<string, unknown>]> = [
    ['a delete of a booking the server does not have, no tombstone, own writes on their way', { decision: 'alreadyGone', missingWithoutTombstone: true, ownWritesLanded: false }],
    ['the same once the own writes have landed', { decision: 'alreadyGone', missingWithoutTombstone: true, ownWritesLanded: true }],
    ['a delete of a booking with a tombstone', { decision: 'alreadyGone', missingWithoutTombstone: false, ownWritesLanded: false }],
    ['a delete that applies', { decision: 'apply', missingWithoutTombstone: false, ownWritesLanded: false }],
    ['a Replace that applies while one replaced booking is missing without a tombstone', { decision: 'apply', missingWithoutTombstone: true, ownWritesLanded: false }],
    ['a Replace whose replaced bookings are all missing without a tombstone', { decision: 'createOnly', missingWithoutTombstone: true, ownWritesLanded: false }],
    ['a Replace whose replaced bookings all have a tombstone', { decision: 'createOnly', missingWithoutTombstone: false, ownWritesLanded: false }],
    ['a booking that reads as changed, own writes on their way', { decision: 'refuseChanged', missingWithoutTombstone: false, ownWritesLanded: false }],
    ['a booking that reads as changed, own writes landed', { decision: 'refuseChanged', missingWithoutTombstone: false, ownWritesLanded: true }],
    ['permission lost', { decision: 'refusePermission', missingWithoutTombstone: true, ownWritesLanded: false }],
    ['a Replace an earlier try has saved', { decision: 'alreadyApplied', missingWithoutTombstone: true, ownWritesLanded: false }],
    ['a booking whose create was never given to Firestore', { decision: 'dropLocal', missingWithoutTombstone: true, ownWritesLanded: false }],
    ['not said whether a tombstone was read', { decision: 'alreadyGone', ownWritesLanded: false }],
  ]
  return inputs.map(([name, input]) => ({ function: 'offlineLookIsFinal', name, input, expected: offlineLookIsFinal(input as never) }))
}
