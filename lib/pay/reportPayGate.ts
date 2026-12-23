/**
 * Pay strip (final check #342 item 3): the weekly report and the Payrun Snapshot price or label every person in them
 * from their pay (rate, employment type). They are built only when every person's pay is known — the organisation's
 * status first, then each person's (`payProfilesStatusForPerson`: their own read, and anyone added since the last read).
 * Otherwise they are refused, naming who is still loading or could not be read. Never priced from a stripped record.
 */
import { reportPayCheck, type ReportPayCheck } from '@/lib/canonical'
import type { PayProfilesStatus } from '@/lib/pay/payProfileOverlay'

/** Rulebook 1.143.0 (P236): the order and words are `reportPayCheck`. */
export { REPORT_PAY_FAILED_MESSAGE as PAY_PROFILES_FAILED_MESSAGE } from '@/lib/canonical'

export type ReportPayGate = ReportPayCheck

export function reportPayGate<P>(input: {
  organizationStatus: PayProfilesStatus
  people: ReadonlyArray<P>
  statusOf: (person: P) => PayProfilesStatus
  nameOf: (person: P) => string
}): ReportPayGate {
  return reportPayCheck({
    organizationStatus: input.organizationStatus,
    people:
      input.organizationStatus === 'ready'
        ? input.people.map((person) => ({ name: input.nameOf(person), status: input.statusOf(person) }))
        : [],
  })
}

/**
 * Review #342: the people a report waits for — only those it prices or lists (`ids`: the weekly report's
 * `pricedUserIds`, the Payrun Snapshot's row people). Someone with no rows never blocks it.
 */
export function reportGatePeople<P extends { id: string }>(users: ReadonlyArray<P>, ids: Iterable<string>): P[] {
  const wanted = new Set(ids)
  return users.filter((user) => wanted.has(user.id))
}
