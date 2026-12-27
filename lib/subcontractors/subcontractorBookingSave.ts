/**
 * One press of "Confirm booking" for a sub contractor (rulebook §37, `subcontractorBookingSavePlan`).
 *
 * The firm's bookings of the picked days are read from the server first, and the rulebook says what is left to write.
 * Each day's id is made once for that press and kept until the answer is known, so the same press again, after the answer
 * was lost, finds its own bookings and makes no second ones (§1, "A save whose answer was lost"). Kept in memory: after the
 * page is loaded again the same days are exact repeats of what was saved.
 */
import { plainErrorMessage } from '@/lib/errors/plainError'
import { collection, doc, getDocFromServer, getDocsFromServer, query, Timestamp, where, type Firestore } from 'firebase/firestore'
import {
  newRecordSaveOutcome,
  OFFLINE_ONLINE_ONLY_MESSAGE,
  parseSubcontractorBookingDocument,
  SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE,
  subcontractorBookingSavePlan,
  type NewRecordOutcome,
  type SubcontractorBookingCreateInput,
} from '@/lib/canonical'
import { withTimeout } from '@/lib/client/withTimeout'
import { serverCopyOf } from '@/lib/firebase/newRecordWrite'
import { newUppercaseUuid } from '@/lib/ios-parity/uuid'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { partialSaveMessage } from '@/lib/scheduling/draftProjectBooking'
import { createSubcontractorBooking } from '@/lib/subcontractors/subcontractorBookingWrite'
import { WRITE_CONFIRM_TIMEOUT_MS } from '@/lib/works/watchWrite'

export type NewSubcontractorBookingDay = Omit<SubcontractorBookingCreateInput, 'id' | 'createdAtMs'>

type DayAnswer = { outcome: NewRecordOutcome; error?: unknown }
/** A picked day of a press: its booking's id, the write once it was sent, and whether that write is over. */
type OpenDay = { id: string; write?: Promise<DayAnswer>; over?: boolean }

const openDays = new Map<string, OpenDay>()
const DAY_MS = 86_400_000

/** Resolves when every day is booked (now, by an earlier try, or by a repeat that was left out). Else throws the words to show. */
export async function saveSubcontractorBookings(input: {
  firestore: Firestore
  organizationId: string
  userId: string
  days: ReadonlyArray<NewSubcontractorBookingDay>
  timeoutMs?: number
}): Promise<void> {
  const { firestore, organizationId, userId, timeoutMs = WRITE_CONFIRM_TIMEOUT_MS } = input
  const timeZone = organizationZoneOr()
  const press = input.days.map((day) => {
    const key = JSON.stringify([userId, organizationId, day])
    const open: OpenDay = openDays.get(key) ?? { id: newUppercaseUuid() }
    openDays.set(key, open)
    return { key, open, day }
  })
  const forget = (rows: typeof press) => rows.forEach(({ key, open }) => openDays.get(key) === open && openDays.delete(key))

  // A day either side: a booking stored at another zone's midnight still counts on its own day.
  const instants = press.map(({ day }) => day.dateMs)
  const path = ['organizations', organizationId, 'subcontractorBookings'] as const
  const sentBefore = press.filter(({ open }) => open.write).map(({ open }) => open)
  const tried = sentBefore.map(({ id }) => id)
  const [stored, ...ownCopies] = await withTimeout(
    Promise.all([
      getDocsFromServer(
        query(
          collection(firestore, ...path),
          where('date', '>=', Timestamp.fromMillis(Math.min(...instants) - DAY_MS)),
          where('date', '<', Timestamp.fromMillis(Math.max(...instants) + 2 * DAY_MS))
        )
      ),
      // 1.193.0: what an earlier try of this press sent is asked for by its id too. A colleague may have moved it to another
      // day since: it is saved, and is never written back over their change.
      ...tried.map((id) => serverCopyOf(() => getDocFromServer(doc(firestore, ...path, id)))),
    ]),
    timeoutMs,
    'subcontractor-bookings-read'
  ).catch((error) => {
    if ((error as { code?: unknown } | null)?.code === 'permission-denied') throw error
    // Nothing is sent without the server's copy (§2: booking a sub contractor needs a connection). An earlier try may be saved.
    throw new Error(press.some(({ open }) => open.write) ? SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE : OFFLINE_ONLINE_ONLY_MESSAGE)
  })

  if (ownCopies.some((copy) => copy.state === 'unreached')) throw new Error(SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE)

  // 1.194.0: an earlier try is over and its booking is not there: refused, or saved and deleted since. A deleted booking's
  // id is never used again (§1), so this press makes a new booking.
  sentBefore.forEach((open, index) => {
    if (!open.over || ownCopies[index].state === 'found') return
    open.id = newUppercaseUuid()
    open.write = undefined
  })

  const plan = subcontractorBookingSavePlan({
    requests: press.map(({ open, day }) => ({ ...day, id: open.id, dayKey: dayKeyInZone(new Date(day.dateMs), timeZone) })),
    existing: [
      ...stored.docs.flatMap((row) => parseSubcontractorBookingDocument(row.id, row.data() as Record<string, unknown>, { timeZone }) ?? []),
      ...tried.filter((_, index) => ownCopies[index].state === 'found').map((id) => ({ id, subcontractorId: null, projectId: null, dayKey: '', timeSlot: null })),
    ],
  })
  if (plan.message) {
    forget(press)
    throw new Error(plan.message)
  }

  const send = ({ open, day }: (typeof press)[number]): Promise<DayAnswer> => {
    // 1.194.0: still on its way from an earlier try: never sent a second time, its own answer is waited for.
    if (open.write) return open.write
    open.over = false
    const write = createSubcontractorBooking(firestore, organizationId, { ...day, id: open.id }, { userId }).then(
      () => ({ outcome: 'saved' as const }),
      async (error) => ({
        // It is there, whatever a colleague changed on it since: it was saved.
        outcome: newRecordSaveOutcome({ sent: {}, read: await serverCopyOf(() => getDocFromServer(doc(firestore, ...path, open.id))) }),
        error,
      })
    )
    open.write = write
    const over = () => {
      if (open.write === write) open.over = true
    }
    void write.then(over, over)
    return write
  }
  /** Its own booking, but only this device has it so far: the write is still on its way. */
  const onItsWay = new Set(stored.docs.filter((row) => row.metadata?.hasPendingWrites).map((row) => row.id))
  const answers = await Promise.all(
    press
      .filter(({ open }) => !plan.skipSame.includes(open.id))
      .map(async (row) => {
        const write = plan.create.includes(row.open.id) ? send(row) : onItsWay.has(row.open.id) ? row.open.write : { outcome: 'saved' as const }
        const answer: DayAnswer = await withTimeout(Promise.resolve(write ?? { outcome: 'unknown' as const }), timeoutMs, 'subcontractor-booking').catch(
          () => ({ outcome: 'unknown' as const })
        )
        return { row, ...answer }
      })
  )

  // The server says it is not there (refused, or deleted since): the next press is a new booking.
  const notSaved = answers.filter(({ outcome }) => outcome === 'notSaved')
  forget(notSaved.map(({ row }) => row))
  if (answers.some(({ outcome }) => outcome === 'unknown')) throw new Error(SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE)
  if (notSaved.length > 0) {
    const dayLabel = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone })
    const saved = answers.filter(({ outcome }) => outcome !== 'notSaved').map(({ row }) => dayLabel.format(new Date(row.day.dateMs)))
    const [{ error }] = notSaved
    throw new Error(partialSaveMessage(plainErrorMessage(error, 'Failed to create bookings'), saved))
  }
  forget(press)
}
