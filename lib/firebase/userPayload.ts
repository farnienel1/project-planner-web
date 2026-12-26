import { Timestamp, deleteField } from 'firebase/firestore'
import type { User, UserPermissions } from '@/types'
import { UserRole } from '@/types'
import { readStoredRates } from '@/lib/timesheets/payBasis'
import { invitePlaceholderUserWriteFields } from '@/lib/canonical/inviteEmailClaim'
import { userProfileWriteFields } from '@/lib/canonical/peopleDocuments'

export function permissionsToFirestoreMap(permissions: UserPermissions): Record<string, boolean> {
  return {
    adminAccess: permissions.adminAccess,
    manager: permissions.manager,
    operatives: permissions.operatives,
    skills: false,
    qualifications: permissions.qualifications,
    materials: permissions.materials,
    projects: permissions.projects,
    smallWorks: permissions.smallWorks,
    operativeMode: permissions.operativeMode,
    annualLeaveSelfBook: permissions.annualLeaveSelfBook === true,
    timesheetSelfSign: permissions.timesheetSelfSign === true,
    weeklyReports: permissions.weeklyReports === true,
    dailyOverview: permissions.dailyOverview !== false,
    subContractors: permissions.subContractors,
    siteAudit: permissions.siteAudit,
    wholesalersOrderHistory: permissions.wholesalersOrderHistory !== false,
  }
}

export function normalizeLineManagerIds(ids?: string[], legacyId?: string): string[] {
  const fromArray = (ids ?? []).map((id) => id.trim()).filter(Boolean)
  if (fromArray.length > 0) return fromArray
  const single = legacyId?.trim()
  return single ? [single] : []
}

/** One basis only. The unused amount is deleted. payBasis is omitted when no rate is set. */
export function applyExclusiveRateFields(
  payload: Record<string, unknown>,
  input: { payBasis?: unknown; dayRate?: unknown; hourlyRate?: unknown }
): void {
  const stored = readStoredRates(input)
  if (stored.payBasis == null || (stored.dayRate == null && stored.hourlyRate == null)) {
    payload.payBasis = deleteField()
    payload.dayRate = deleteField()
    payload.hourlyRate = deleteField()
    return
  }
  if (stored.payBasis === 'hourly') {
    payload.payBasis = 'hourly'
    payload.hourlyRate = stored.hourlyRate ?? 0
    payload.dayRate = deleteField()
    return
  }
  payload.payBasis = 'day'
  payload.dayRate = stored.dayRate ?? 0
  payload.hourlyRate = deleteField()
}

/** Choosing “No line manager” clears both id fields. Choosing a person writes both. */
export function userWithLineManagerChoice(user: User, managerId: string): User {
  const id = managerId.trim()
  if (!id) {
    return {
      ...user,
      hasNoLineManager: true,
      assignedManagerUserId: undefined,
      assignedManagerUserIds: [],
    }
  }
  return {
    ...user,
    hasNoLineManager: false,
    assignedManagerUserId: id,
    assignedManagerUserIds: [id],
  }
}

export function applyLineManagerFields(
  payload: Record<string, unknown>,
  ids?: string[],
  legacyId?: string
): void {
  const list = normalizeLineManagerIds(ids, legacyId)
  if (list.length === 0) {
    payload.assignedManagerUserId = deleteField()
    payload.assignedManagerUserIds = deleteField()
    return
  }
  payload.assignedManagerUserIds = list
  payload.assignedManagerUserId = list[0]
}

/** Mirrors iOS FirebaseBackend.saveUser flattened user document shape. */
export function buildSaveUserPayload(user: User): Record<string, unknown> {
  const keepAdmin =
    user.isSuperAdmin === true || user.permissions.adminAccess === true || user.role === 'admin'
  const operativeMode = keepAdmin ? false : user.permissions.operativeMode === true
  const permissions = permissionsToFirestoreMap({ ...user.permissions, operativeMode })
  const isSuperAdminToSave = operativeMode ? false : user.isSuperAdmin
  const firstName = user.firstName.trim()
  const surname = user.surname.trim()
  const displayName = `${firstName} ${surname}`.trim()

  const payload: Record<string, unknown> = {
    email: user.email.toLowerCase().trim(),
    role: operativeMode ? UserRole.OPERATIVE : user.role,
    firstName,
    surname,
    lastName: surname,
    name: displayName,
    displayName,
    isActive: user.isActive,
    passwordSet: user.passwordSet,
    isSuperAdmin: isSuperAdminToSave,
    policyAccepted: user.policyAccepted,
    // Left out while nobody has chosen one here (`employmentTypeNotChosen`): never a type the admin did not pick.
    ...(user.employmentType ? { employmentType: user.employmentType } : {}),
    updatedAt: Timestamp.now(),
    permissions,
    ...permissions,
    adminAccess: operativeMode ? false : user.permissions.adminAccess,
    manager: operativeMode ? false : user.permissions.manager,
    operatives: operativeMode ? false : user.permissions.operatives,
    skills: false,
    qualifications: operativeMode ? false : user.permissions.qualifications,
    materials: operativeMode ? user.permissions.materials : true,
    siteAudit: operativeMode ? user.permissions.siteAudit : true,
    projects: user.permissions.projects,
    smallWorks: user.permissions.smallWorks,
    operativeMode,
    hasNoLineManager: user.hasNoLineManager === true,
    // Of somebody whose details are kept by the open company (`detailsHere`) one that is not set there stays out.
    ...(user.detailsHere && user.annualLeaveEnabled == null ? {} : { annualLeaveEnabled: user.annualLeaveEnabled !== false }),
    ...(user.detailsHere && user.annualLeaveCarriesOver == null ? {} : { annualLeaveCarriesOver: user.annualLeaveCarriesOver === true }),
  }

  if (user.createdAt) payload.createdAt = Timestamp.fromDate(user.createdAt)

  const mobile = user.mobileNumber?.trim()
  payload.mobileNumber = mobile ? mobile : deleteField()

  const keepsLineManager =
    operativeMode ||
    user.permissions.manager ||
    user.permissions.adminAccess ||
    user.role === UserRole.ADMIN ||
    user.role === UserRole.MANAGER
  if (user.hasNoLineManager) {
    payload.assignedManagerUserId = deleteField()
    payload.assignedManagerUserIds = deleteField()
  } else if (keepsLineManager) {
    applyLineManagerFields(
      payload,
      user.assignedManagerUserIds,
      user.assignedManagerUserId
    )
  }

  if (operativeMode || user.permissions.manager) {
    const preset = user.tradeTypePreset?.trim()
    payload.tradeTypePreset = preset ? preset : deleteField()
    const custom = user.tradeTypeCustom?.trim()
    payload.tradeTypeCustom = custom ? custom : deleteField()
  } else {
    payload.tradeTypePreset = deleteField()
    payload.tradeTypeCustom = deleteField()
  }

  // Rulebook 1.13.0 (Q4): a calendar day key; blank removes it (no pro rata).
  const startDay = user.employmentStartDate?.trim()
  payload.employmentStartDate = startDay && /^\d{4}-\d{2}-\d{2}$/.test(startDay) ? startDay : deleteField()
  if (user.annualLeaveDaysPerYear != null) payload.annualLeaveDaysPerYear = user.annualLeaveDaysPerYear
  if (user.annualLeaveYearStartMonth != null) payload.annualLeaveYearStartMonth = user.annualLeaveYearStartMonth
  if (user.annualLeaveYearEndMonth != null) payload.annualLeaveYearEndMonth = user.annualLeaveYearEndMonth
  if (user.annualLeaveYearAllowance != null) payload.annualLeaveYearAllowance = user.annualLeaveYearAllowance
  if (user.annualLeaveYearAllowanceKey) {
    payload.annualLeaveYearAllowanceKey = user.annualLeaveYearAllowanceKey
  }

  if ((operativeMode || user.permissions.manager || user.permissions.adminAccess) && !(user.detailsHere && user.timesheetsEnabled == null)) {
    payload.timesheetsEnabled = user.timesheetsEnabled === true
    // UTR and VAT number are saved to users/{uid}/private/taxIds (saveTaxIds), never here.
  }

  if (user.employmentTypeTransitionFrom && user.employmentTypeEffectiveAt) {
    payload.employmentTypeTransitionFrom = user.employmentTypeTransitionFrom
    payload.employmentTypeEffectiveAt = Timestamp.fromDate(user.employmentTypeEffectiveAt)
  } else {
    payload.employmentTypeTransitionFrom = deleteField()
    payload.employmentTypeEffectiveAt = deleteField()
  }
  if (user.policyAcceptedAt) payload.policyAcceptedAt = Timestamp.fromDate(user.policyAcceptedAt)
  else payload.policyAcceptedAt = deleteField()
  // profilePhotoURL is written only by the photo upload (SettingsScreen). A profile save from a
  // copy loaded before the upload must never delete or roll back the photo.

  payload.permissions = {
    adminAccess: payload.adminAccess === true,
    manager: payload.manager === true,
    operatives: payload.operatives === true,
    skills: false,
    qualifications: payload.qualifications === true,
    materials: payload.materials === true,
    projects: payload.projects === true,
    smallWorks: payload.smallWorks === true,
    operativeMode: payload.operativeMode === true,
    annualLeaveSelfBook: payload.annualLeaveSelfBook === true,
    timesheetSelfSign: payload.timesheetSelfSign === true,
    weeklyReports: payload.weeklyReports === true,
    dailyOverview: payload.dailyOverview === true,
    subContractors: payload.subContractors === true,
    siteAudit: payload.siteAudit === true,
    wholesalersOrderHistory: payload.wholesalersOrderHistory === true,
  }

  applyExclusiveRateFields(payload, user)
  return payload
}

function sentinelKind(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const name = (value as { _methodName?: unknown })._methodName
  return typeof name === 'string' ? name : null
}

/** Fields always sent with a user save even when unchanged. */
const ALWAYS_WRITTEN_USER_FIELDS = new Set(['updatedAt'])

/**
 * Only the fields this edit changed, as one partial update — the rulebook `userProfileWriteFields`
 * (rulebook 1.6.0 §1, §8, §11). `next` and `baseline` are both `buildSaveUserPayload` results: `baseline`
 * from the copy the editor loaded, `next` from the edited copy. A field the editor did not touch is left as
 * it is in Firestore, so a change made meanwhile on iOS or in another tab (photo, mobile, line manager,
 * rate) is not overwritten from the stale copy. A delete is sent only for a field the loaded copy had.
 * Line manager ids with `hasNoLineManager`, pay basis with both rates and employment type with its
 * transition are written together.
 */
export function changedUserPayload(
  next: Record<string, unknown>,
  baseline: Record<string, unknown>
): Record<string, unknown> {
  const plainNext: Record<string, unknown> = {}
  const plainBefore: Record<string, unknown> = {}
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(next)) {
    if (ALWAYS_WRITTEN_USER_FIELDS.has(key)) {
      out[key] = value
      continue
    }
    const kind = sentinelKind(value)
    if (kind === 'deleteField') plainNext[key] = null
    else if (kind) out[key] = value
    else plainNext[key] = value
  }
  for (const [key, value] of Object.entries(baseline)) {
    if (sentinelKind(value)) continue
    plainBefore[key] = value
  }
  const write = userProfileWriteFields(plainBefore, plainNext)
  Object.assign(out, write.set)
  for (const key of write.remove) out[key] = deleteField()
  return out
}
