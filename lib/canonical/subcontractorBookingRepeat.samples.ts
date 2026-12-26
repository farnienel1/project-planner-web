/** Contract fixtures for the same sub contractor booking twice (point 65). Plain JSON in; the expected answers are the rulebook's. */
import { isSameSubcontractorBooking, subcontractorBookingSavePlan, type SubcontractorBookingIdentityInput } from './subcontractorBookingRepeat'

const FULL: SubcontractorBookingIdentityInput = { subcontractorId: 'FIRM-1', projectId: 'JOB-1', dayKey: '2026-11-02', timeSlot: 'FULL DAY' }
const HOURS = { ...FULL, timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00' }
const DAVE = { ...FULL, bookedContactIds: ['C-1'], bookedOperativeNames: ['Dave'] }
const TWO = { ...FULL, bookedContactIds: ['C-1', 'C-2'], bookedOperativeNames: ['Dave', 'Steve'] }
const TWO_DAVES = { ...TWO, bookedOperativeNames: ['Dave', 'Dave'] }
const pressed = (...days: string[]) => days.map((day) => ({ ...FULL, id: `NEW-${day}`, dayKey: `2026-11-${day}` }))
const stored = (day: string, more: object = {}) => ({ ...FULL, id: `OLD-${day}`, dayKey: `2026-11-${day}`, status: 'Confirmed', ...more })

export function subcontractorBookingRepeatCases(): Array<{ function: string; name: string; input?: unknown; args?: unknown[]; expected: unknown }> {
  const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
  const same = ([name, a, b]: [string, SubcontractorBookingIdentityInput, SubcontractorBookingIdentityInput]) =>
    ({ function: 'isSameSubcontractorBooking', name, args: plain([a, b]), expected: isSameSubcontractorBooking(a, b) })
  const plan = ([name, input]: [string, Parameters<typeof subcontractorBookingSavePlan>[0]]) =>
    ({ function: 'subcontractorBookingSavePlan', name, input: plain(input), expected: plain(subcontractorBookingSavePlan(input)) })
  return [
    ...([
      ['ids in another letter case, the slot in its other spelling, the times of a named slot left out', FULL, { ...FULL, subcontractorId: 'firm-1', projectId: 'job-1', timeSlot: 'FULL_DAY', workStartTime: '07:30', workEndTime: '16:00' }],
      ['the same hours, written otherwise', HOURS, { ...HOURS, timeSlot: 'CUSTOM', workStartTime: '8:00' }],
      ['the same people in another order', TWO, { ...TWO, bookedContactIds: ['c-2', 'c-1'], bookedOperativeNames: [] }],
      ['one of them stores the names only', DAVE, { ...FULL, bookedOperativeNames: ['dave '] }],
      ['two people called Dave, and one Dave stored by name', TWO_DAVES, { ...FULL, bookedOperativeNames: ['Dave'] }],
      ['two people called Dave, stored by name', TWO_DAVES, { ...FULL, bookedOperativeNames: ['Dave', 'dave'] }],
      ['two people picked, the name of one is not known', { ...TWO, bookedOperativeNames: ['Dave'] }, { ...FULL, bookedOperativeNames: ['Dave'] }],
      ['another firm', FULL, { ...FULL, subcontractorId: 'FIRM-2' }],
      ['another job', FULL, { ...FULL, projectId: 'JOB-2' }],
      ['another day', FULL, { ...FULL, dayKey: '2026-11-03' }],
      ['another slot', FULL, { ...FULL, timeSlot: 'AM' }],
      ['another finish', HOURS, { ...HOURS, workEndTime: '12:30' }],
      ['one person more', DAVE, TWO],
      ['somebody else', DAVE, { ...DAVE, bookedContactIds: ['C-2'], bookedOperativeNames: ['Steve'] }],
      ['one person, and the firm in general', DAVE, FULL],
      ['a person whose name is not known, and the firm in general', { ...FULL, bookedContactIds: ['C-3'] }, FULL],
    ] as Array<Parameters<typeof same>[0]>).map(same),
    ...([
      ['nothing is booked yet', { requests: pressed('02', '03'), existing: [] }],
      ['every day is booked just so: refused', { requests: pressed('02', '03'), existing: [stored('02'), stored('03'), stored('03')] }],
      ['one of three days: left out, the others are booked', { requests: pressed('02', '03', '04'), existing: [stored('03')] }],
      ['the same press again: its own bookings are saved', { requests: pressed('02', '03'), existing: [stored('02', { id: 'new-02' }), stored('03', { id: 'NEW-03', timeSlot: 'AM' })] }],
      ['the same press again: one day was saved, the other was not', { requests: pressed('02', '03'), existing: [stored('02', { id: 'NEW-02' })] }],
      ['a cancelled one is no repeat, one with no status is', { requests: pressed('02', '03'), existing: [stored('02', { status: 'Cancelled' }), stored('03', { status: null })] }],
    ] as Array<Parameters<typeof plan>[0]>).map(plan),
  ]
}
