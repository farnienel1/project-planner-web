import { bookingGroupIdForSave } from '@/lib/canonical'
import { newUppercaseUuid } from '@/lib/ios-parity/uuid'

/**
 * The group of labour bookings one page makes together (rulebook §5 `bookingGroupIdForSave`), what "Edit group" on the
 * phones opens. When part of a request was saved and it is pressed again for the same people, the rest joins the same group.
 * `request`: what is being booked. Another request, other people chosen, or `done`, starts a new group.
 */
export function bookingGroups() {
  let open: { key: string; id: string; saved: Set<string> } | null = null
  return {
    /**
     * `chosen`: everybody chosen on the page. `personIds`: the ones this press will write a labour booking for. Undefined
     * when they are no group.
     */
    groupFor(request: string, chosen: string[], personIds: string[]): string | undefined {
      const key = [request, ...[...new Set(chosen)].sort()].join('|')
      if (open?.key !== key) open = { key, id: newUppercaseUuid(), saved: new Set() }
      return bookingGroupIdForSave({ personIds: [...open.saved, ...personIds], newGroupId: open.id }) ?? undefined
    },
    saved(personId: string) {
      open?.saved.add(personId)
    },
    done() {
      open = null
    },
  }
}
