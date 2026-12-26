/**
 * Rulebook 1.10.0 §17: keeps the read plans' inputs current. An operative re-plans their own booking listeners when
 * their operatives rows change and their job documents when their own bookings change. Loaded lazily by the stores so
 * they never import each other. 1.33.0: admins and every manager read whole collections and never re-plan here.
 */
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { setBookingPlanInputs, webJobAccessViewer } from '@/lib/access/readPlan'
import { onSecuritySwitchChange } from '@/lib/access/securitySwitches'
import { readsEveryBooking } from '@/lib/canonical'
import { useAuthStore } from '@/lib/stores/authStore'
import { bookingsOrganizationId, useBookingStore } from '@/lib/stores/bookingStore'
import { managerSiteBookingsOrganizationId, useManagerScheduleStore } from '@/lib/stores/managerScheduleStore'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { replanJobs, setJobPlanDocumentIds } from '@/lib/stores/projectStore'
import { useTaskStore } from '@/lib/stores/taskStore'
import { useDeadlineStore } from '@/lib/stores/deadlineStore'
import { replanHolidayBookings } from '@/lib/stores/holidayStore'
import { jobDocumentIdsToRead } from '@/lib/access/workAccess'

let started = false

function replanBookings(): void {
  const viewer = webJobAccessViewer(useAuthStore.getState().user)
  if (!viewer || readsEveryBooking(viewer)) return
  // 1.33.0: only an operative gets here; their plan is their own bookings (no per-job queries).
  const changed = setBookingPlanInputs([], useAuthStore.getState().user, useOperativeStore.getState().operatives)
  if (!changed) return
  const bookingsOrg = bookingsOrganizationId()
  if (bookingsOrg) void useBookingStore.getState().loadBookings(bookingsOrg).catch(() => undefined)
  const managerOrg = managerSiteBookingsOrganizationId()
  if (managerOrg) void useManagerScheduleStore.getState().loadManagerSiteBookings(managerOrg).catch(() => undefined)
}

/**
 * Rulebook 1.56.0 (`leaveQueryPlan`): an operative's leave listener queries their own ids — the users id, former ids
 * and the `operatives` rows on their email (`ownReadIdsForAccount`). The holiday store re-plans the organisation it
 * was last asked for whenever those change (and forgets its plan on sign-out). Staff keep one whole-collection plan.
 */
function replanLeave(): void {
  replanHolidayBookings()
}

function replanOperativeJobs(): void {
  const user = useAuthStore.getState().user
  const viewer = webJobAccessViewer(user)
  if (!viewer || readsEveryBooking(viewer)) return
  // `jobReadIds` (§17): the jobs of their own bookings, days as a manager, tasks and deadlines.
  const ids = jobDocumentIdsToRead(user, {
    operatives: useOperativeStore.getState().operatives,
    managers: useOperativeStore.getState().managers,
    bookings: useBookingStore.getState().bookings,
    managerBookings: useManagerScheduleStore.getState().managerSiteBookings,
    tasks: useTaskStore.getState().tasks,
    deadlineAssignedProjectIds: new Set(useDeadlineStore.getState().assignedProjectIds),
  })
  if (setJobPlanDocumentIds(ids)) replanJobs()
}

/**
 * Rulebook 1.26.0: the owner switched `enforcedReads` on or off for the open organisation. Every job and booking
 * listener re-plans at once — whole collections when off, the §17 queries when on — so an open tab keeps working
 * through the flip instead of holding a listener the rules now refuse.
 */
function replanEverything(): void {
  replanJobs()
  const viewer = webJobAccessViewer(useAuthStore.getState().user)
  if (viewer && !readsEveryBooking(viewer)) {
    setBookingPlanInputs([], useAuthStore.getState().user, useOperativeStore.getState().operatives)
  }
  const bookingsOrg = bookingsOrganizationId()
  if (bookingsOrg) void useBookingStore.getState().loadBookings(bookingsOrg).catch(() => undefined)
  const managerOrg = managerSiteBookingsOrganizationId()
  if (managerOrg) void useManagerScheduleStore.getState().loadManagerSiteBookings(managerOrg).catch(() => undefined)
}

/**
 * Rulebook 1.26.0: `privatePay` changed for the open organisation. The roster and the operatives rows are read again,
 * laid over with pay profiles only while it is on (`refreshPayProfiles`, `overlayRosterPay`).
 */
async function rereadPay(): Promise<void> {
  const [{ refreshPayProfiles }, { useOrgUserStore }, { unsubscribeOrgCollection }] = await Promise.all([
    import('@/lib/pay/payProfileOverlay'),
    import('@/lib/stores/siteAuditStore'),
    import('@/lib/firebase/subscribeOrgCollection'),
  ])
  const organizationId = useOrgUserStore.getState().rosterLoadedOrgId
  if (!organizationId) return
  // The company or the person may change while a step is waited for: the rest is theirs to ask for.
  const person = useAuthStore.getState().user?.id
  const stillOpen = () => useAuthStore.getState().user?.id === person && useOrgUserStore.getState().rosterLoadedOrgId === organizationId && liveResultStillCurrent(organizationId)
  if (!stillOpen()) return
  await refreshPayProfiles(organizationId, () => useAuthStore.getState().user as never, () => useOrgUserStore.getState().users as never)
  if (!stillOpen()) return
  await useOrgUserStore.getState().loadUsers(organizationId, { force: true })
  if (!stillOpen()) return
  unsubscribeOrgCollection('operativeStore:operatives')
  await useOperativeStore.getState().loadOperatives(organizationId, { force: true })
}

let switchWatch = false
/** Start following the `enforcedReads` switch (idempotent; the stores call it when they first plan). */
export function followSecuritySwitches(): void {
  if (switchWatch) return
  switchWatch = true
  onSecuritySwitchChange((name) => {
    if (name === 'enforcedReads') replanEverything()
    if (name === 'privatePay') void rereadPay()
  })
}

function start(): void {
  if (started) return
  started = true
  followSecuritySwitches()
  useBookingStore.subscribe((state, previous) => {
    if (state.bookings !== previous.bookings) replanOperativeJobs()
  })
  useManagerScheduleStore.subscribe((state, previous) => {
    if (state.managerSiteBookings !== previous.managerSiteBookings) replanOperativeJobs()
  })
  useOperativeStore.subscribe((state, previous) => {
    if (state.operatives !== previous.operatives) {
      replanBookings()
      replanLeave()
      replanOperativeJobs()
    }
  })
  useTaskStore.subscribe((state, previous) => {
    if (state.tasks !== previous.tasks) replanOperativeJobs()
  })
  useDeadlineStore.subscribe((state, previous) => {
    if (state.assignedProjectIds !== previous.assignedProjectIds) replanOperativeJobs()
  })
  useAuthStore.subscribe((state, previous) => {
    if (state.user !== previous.user) {
      replanBookings()
      replanLeave()
      replanOperativeJobs()
    }
  })
}

/**
 * Rulebook 1.56.0: the leave store starts the sync. Idempotent, and it never re-plans (review of #356: the leave
 * store calls it from inside `loadBookings`; a re-plan from here re-entered the load in a microtask loop).
 */
export function startReadPlanSync(): void {
  start()
}

/** A job listener delivered: start the sync and re-plan the booking listeners when the job list changed. */
export function jobsChanged(): void {
  start()
  replanBookings()
  replanOperativeJobs()
}
