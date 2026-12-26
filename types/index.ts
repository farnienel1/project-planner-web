import type { SubcontractorDocuments } from '@/lib/canonical/subcontractorDocuments'
// Core Types - Mirrored from iOS App

export interface Project {
  id: string;
  jobNumber: string;
  siteName: string;
  addressLine1: string;
  addressLine2?: string;
  townCity: string;
  postcode: string;
  client: Client;
  startDate: Date;
  endDate: Date;
  jobType: string;
  customJobType?: string;
  manager: ManagerLegacy;
  managerId?: string;
  managerIds?: string[];
  /** Rulebook 1.10.0: account ids of the job managers (`jobManagerUserIds`), read by the security rules. */
  managerUserIds?: string[];
  usesMapPinForLocation?: boolean;
  /** 1.33.0: operatives this job is hidden from (owner decision 6 Nov); managers have no hide list. */
  hiddenOperativeUserIds?: string[];
  isLive: boolean;
  description?: string;
  notes?: string;
  latitude?: number;
  longitude?: number;
  /** Legacy single-line address from Firestore when structured fields are missing. */
  siteAddress?: string;
  status?: 'active' | 'upcoming' | 'completed' | string;
  createdAt: Date;
  updatedAt: Date;
  organizationId?: string;
  /** Rulebook 1.11.0 `jobKind`: the collection the document was read from (projects or smallWorks). */
  collection?: 'projects' | 'smallWorks';
}

export interface Client {
  id: string;
  name: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  address?: string;
  createdAt: Date;
  updatedAt: Date;
  organizationId?: string;
}

export interface Operative {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  /** The account this row belongs to, when stored (`linkedUserId` / `userId` / `uid`, rulebook `parseOperativeDocument`). Read only. */
  linkedUserId?: string;
  startDate: Date;
  hourlyRate: number;
  dayRate?: number;
  /** "day" or "hourly". Omit when no rate is set. */
  payBasis?: 'day' | 'hourly';
  skills: (Skill | string)[];
  qualifications: Qualification[];
  qualificationExpiryDates?: Record<string, Date>;
  qualificationCertificateURLs?: Record<string, string>;
  isActive: boolean;
  tradeTypePreset?: string;
  tradeTypeCustom?: string;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
  organizationId?: string;
}

export interface Manager {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  mobile?: string;
  department?: string;
  isActive: boolean;
  notes?: string;
  tradeTypePreset?: string;
  tradeTypeCustom?: string;
  payBasis?: 'day' | 'hourly';
  dayRate?: number;
  hourlyRate?: number;
  createdAt: Date;
  updatedAt: Date;
  organizationId?: string;
}

export interface ManagerLegacy {
  name: string;
  email: string;
  phone?: string;
}

export interface Booking {
  id: string;
  operativeId: string;
  projectId: string;
  date: Date;
  timeSlot: TimeSlot | string;
  bookedBy: string;
  /** Rulebook 1.138.0: the account (Auth uid) of who booked it; absent on older bookings, never changed by an edit. */
  bookedByUserId?: string;
  notes?: string;
  status: BookingStatus | string;
  workStartTime?: string;
  workEndTime?: string;
  isBreakRemoved?: boolean;
  /** Present only when the booking document was read. Undefined means the save must not delete the stored value. */
  otMultiplierOverride?: number | null;
  bookingGroupId?: string | null;
  createdAt: Date;
  updatedAt: Date;
  organizationId?: string;
  /** Card title for manager site / office bookings (iOS managerSiteBookings). */
  displayTitle?: string;
  /** `manager` = organizations/{orgId}/managerSiteBookings; default operative bookings. */
  source?: 'operative' | 'manager';
  /** Rulebook 1.11.0: the collection the booking's job is stored in (`jobCollection`). */
  jobCollection?: 'projects' | 'smallWorks';
  /** Rulebook 1.98.0: the removed booking this one re-creates (Cancel changes / Cancel revision). */
  restoredFrom?: string;
}

export interface Qualification {
  id: string;
  name: string;
  hasEndDate: boolean;
  endDate?: Date;
  createdAt: Date;
  updatedAt: Date;
  /** Stable library code. Also used as the Firestore document id for seeded rows. */
  code?: string;
  section?: string;
  subsection?: string;
  awardingBody?: string;
  level?: number | null;
  renewYears?: number | null;
  renewalType?: string;
  status?: string;
  notes?: string;
}

export interface Skill {
  id: string;
  name: string;
  /** Trade grouping; matches iOS `organizations/{orgId}/skills.trade`. */
  trade?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface User {
  id: string;
  email: string;
  firstName: string;
  surname: string;
  organizationId: string;
  role: UserRole;
  isActive: boolean;
  passwordSet: boolean;
  /** Invitation not accepted. `pending` stays off scheduling and deadlines. */
  status?: 'pending' | 'active' | string;
  isSuperAdmin: boolean;
  /**
   * Rulebook 1.28.0: the organisation on the users document when the open company is another one (set by
   * `applyDeviceOrgMembership`). `isSuperAdmin` there is the home company's; this company's Super Admin is
   * `isOrganizationSuperAdmin` (its creator, or a super admin users document of it).
   */
  homeOrganizationId?: string;
  /**
   * Rulebook 1.197.0 (P950): true when `users/{uid}` was read and names no company; `organizationId` is then the open
   * company, filled in. Never stored. Who may become Super Admin reads it (`superAdminSuccessors`,
   * `superAdminPromotable`, `superAdminTransferWrites`).
   */
  accountNamesNoCompany?: true;
  mobileNumber?: string;
  permissions: UserPermissions;
  /**
   * Rulebook 1.15.0: the toggles as stored on `users/{uid}` (top level, else `permissions.{key}`), before
   * `effectivePermissions`. An admin reads every toggle on; these are the values a demotion shows again
   * (`accountTypePermissions`). Missing keys were never stored.
   */
  storedPermissions?: Partial<Record<string, boolean>>;
  /**
   * The `manager`, `operatives` and `operativeMode` values stored at the TOP level of `users/{uid}` (true, or 1, as
   * firestore.rules `truthyBool` reads them), never the `permissions` map. firestore.rules `managerMayManageOperative`
   * reads only these on the caller's home users document, so the screens offer an Operatives manager's writes only
   * when they hold (`operativesManagerWritesAllowed`).
   */
  storedTopLevelFlags?: { manager: boolean; operatives: boolean; operativeMode: boolean };
  /** `role` exactly as stored on `users/{uid}` (the reader normalises `role`; firestore.rules reads the stored one). */
  storedRole?: string;
  /**
   * Privilege flags as firestore.rules `manageableOperative` reads them: true when the value is true or 1 (1.0) at the
   * top level OR in the `permissions` map — either place counts.
   */
  storedPrivilegeFlags?: { isSuperAdmin: boolean; adminAccess: boolean; manager: boolean; operativeMode: boolean };
  assignedManagerUserId?: string;
  assignedManagerUserIds?: string[];
  /** iOS `hasNoLineManager` — admin/founder with no counter-sign. */
  hasNoLineManager?: boolean;
  /** `formerUserIds`: invite placeholder ids from before sign-up (`parseFormerUserIds`). */
  formerUserIds?: string[];
  /** The stored `sameEmailUserIds`, as they are on the account; the website works its own out from the people list. */
  storedSameEmailUserIds?: string[];
  dayRate?: number;
  hourlyRate?: number;
  /** "day" or "hourly". Omit when no rate is set. */
  payBasis?: 'day' | 'hourly';
  tradeTypePreset?: string;
  tradeTypeCustom?: string;
  employmentType?: string;
  employmentTypeTransitionFrom?: string;
  employmentTypeEffectiveAt?: Date;
  /**
   * Only on somebody whose own company is another one, as a pay editor opened them: the signed-in person may not see what this company pays them, so
   * the missing pay is no "Not set". Their pay is not shown and nothing of it is saved. Never saved itself.
   */
  payRefused?: true;
  /**
   * Only on somebody whose own company is another one: whether this company's record of their mobile number, photo,
   * trade, employment start, annual leave and Timesheets was read (`withDetailsHere`). Those fields here are this
   * company's, never the account's; `loading` and `failed`: they are missing, not "Not set". Never saved.
   */
  detailsHere?: 'loading' | 'loaded' | 'failed';
  lastSeenAt?: Date;
  profilePhotoURL?: string;
  /** users/{uid}.profilePhotoUpdatedAt: set on every upload, refreshes cached avatars (RULEBOOK §12). */
  profilePhotoUpdatedAt?: Date;
  annualLeaveEnabled?: boolean;
  annualLeaveDaysPerYear?: number;
  annualLeaveYearStartMonth?: number;
  annualLeaveYearEndMonth?: number;
  annualLeaveCarriesOver?: boolean;
  /** Rulebook 1.13.0 (Q4): the day the person started, `YYYY-MM-DD`; the leave year they joined is pro rata. */
  employmentStartDate?: string;
  annualLeaveYearAllowance?: number;
  annualLeaveYearAllowanceKey?: string;
  timesheetsEnabled?: boolean;
  vatNumber?: string;
  utrNumber?: string;
  policyAccepted: boolean;
  policyAcceptedAt?: Date;
  /** Customer legal pack version last accepted (users/{uid}.legalPackVersion). */
  legalPackVersion?: string;
  /** Explicit false = founder has not clicked the confirm-account email. Missing means legacy (treated as confirmed). */
  accountConfirmed?: boolean;
  accountConfirmToken?: string;
  createdAt: Date;
  updatedAt: Date;
  /** Owner-console flag: exclude from platform metrics unless "Include test data" is on. */
  isInternal?: boolean;
  /** Rulebook 1.34.0 §11: a ghost operative — bookable, no app login (`isGhostUser`). */
  ghost?: boolean;
  /** Rulebook 1.34.0: a converted row's email, kept aside for "Give app access" (never shown as the person's email). */
  inviteEmailHint?: string;
}

export interface UserPermissions {
  adminAccess: boolean;
  manager: boolean;
  operatives: boolean;
  skills: boolean;
  qualifications: boolean;
  materials: boolean;
  projects: boolean;
  smallWorks: boolean;
  operativeMode: boolean;
  siteAudit: boolean;
  subContractors: boolean;
  wholesalersOrderHistory: boolean;
  annualLeaveSelfBook?: boolean;
  /** Rulebook 1.28.0: admins only — signs their own timesheet without a line manager's signature. */
  timesheetSelfSign?: boolean;
  weeklyReports?: boolean;
  dailyOverview?: boolean;
  /** Legacy flag. Owner console access is email-only (info@projectplanner.us), never granted from an organisation. */
  developerAccess?: boolean;
}

export type MaterialUnit = 'Number' | 'Box' | 'Length' | 'Drum' | 'Pallet';
export type MaterialOrderUnit = 'Each' | 'Box' | 'Pack' | 'Drum' | 'Reel' | 'Coil' | 'Pallet' | 'Length' | 'Metre';
export type MaterialContentMeasure = 'm' | 'mm' | 'pcs';
export type MaterialLengthUnit = 'M' | 'MM';

export interface MaterialCatalogItem {
  id: string;
  name: string;
  brand: string;
  productCode?: string;
  /** Pre-1.48.0 unit (older builds read it). */
  defaultUnit: MaterialUnit;
  /** Rulebook 1.48.0 §28: the default order unit and what is in one (`materialQuantityModel`). */
  orderUnit: MaterialOrderUnit;
  contentAmount?: number;
  contentMeasure?: MaterialContentMeasure;
  size?: string;
  length?: string;
  lengthUnit?: MaterialLengthUnit;
  category: string;
  createdAt: Date;
  createdByUserId: string;
  createdByName: string;
}

export interface WholesalerContact {
  id: string;
  name: string;
  email: string;
  phone?: string;
  isPrimary: boolean;
  createdAt: Date;
}

export interface Wholesaler {
  id: string;
  name: string;
  address?: string;
  trade?: string;
  accountNumber?: string;
  primaryContactId?: string;
  contacts: WholesalerContact[];
  createdAt: Date;
  updatedAt: Date;
}

export interface SubcontractorContact {
  id: string;
  name: string;
  email: string;
  contactNumber: string;
  position: string;
  tradeType?: string;
  createdAt: Date;
}

export interface Subcontractor {
  id: string;
  name: string;
  subcontractorType: string;
  website?: string;
  address?: string;
  contacts: SubcontractorContact[];
  /** Rulebook 1.80.0: insurance and RAMS documents (`parseSubcontractorDocuments`). Never written by a firm save. */
  documents?: SubcontractorDocuments;
  createdAt: Date;
  updatedAt: Date;
}

export type HolidayStatus = 'pending' | 'approved' | 'rejected';
export type HolidayTimeSlot = 'FULL DAY' | 'AM' | 'PM';

export interface HolidayBooking {
  id: string;
  organizationId: string;
  userId?: string;
  operativeId?: string;
  startDate: Date;
  endDate: Date;
  /**
   * Organisation-zone day keys from `parseHolidayDocument` (rulebook §9). Set by the holiday store;
   * `dayKeyTimeZone` is the zone they were read in. Read them with `holidayBookingDayKeys`.
   */
  startDayKey?: string;
  endDayKey?: string;
  dayKeyTimeZone?: string;
  status: HolidayStatus;
  timeSlot: HolidayTimeSlot;
  approvedByUserId?: string;
  approvedAt?: Date;
  cancellationRequestedAt?: Date;
  cancellationRequestedByUserId?: string;
  decisionNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SiteAuditItem {
  id: string;
  title: string;
  location: string;
  assignee: string;
  comments: string;
  annotations?: string;
  imageURL?: string;
  /** When the photo was taken (iOS `imageCapturedAt`; web writes it too from 17 Nov). */
  imageCapturedAt?: Date;
  createdAt: Date;
}

export interface SiteAudit {
  id: string;
  projectId: string;
  projectJobNumber: string;
  projectName: string;
  type: string;
  customTitle?: string;
  authorName: string;
  date: Date;
  createdByUserId: string;
  visibleToOperatives: boolean;
  items: SiteAuditItem[];
  createdAt: Date;
}

export interface Organization {
  id: string;
  name: string;
  companyLogoURL?: string;
  members: Record<string, string>;
  settings: Record<string, any>;
  teamOnboarding?: import('@/lib/orgSetup/teamOnboarding').TeamOnboardingState;
  billing?: import('@/lib/stripe/billing').OrgBilling;
  /**
   * Rulebook 1.15.0 §20: `organizations/{orgId}.deletion` as stored; read it only through `organizationDeletionState` /
   * `parseOrganizationDeletion` (with `{ deletion }`).
   */
  deletion?: Record<string, unknown> | null;
  /** The founder / super admin id (`creatorUserId`). */
  creatorUserId?: string;
  countryCode?: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Common iOS job type raw values from Firestore */
export const DEFAULT_JOB_TYPES = ['CAT A', 'CAT B', 'Small Works', 'Maintenance'] as const

export enum JobType {
  PROJECT = 'CAT A',
  SMALL_WORK = 'Small Works',
}

export type ProjectTaskStatus = 'To Do' | 'In Progress' | 'Completed'
export type ProjectTaskPriority = 'Low' | 'Normal' | 'High' | 'Urgent'

export interface ProjectTaskItem {
  id: string
  title: string
  description?: string
}

export interface ProjectTask {
  id: string
  organizationId: string
  projectId: string
  title: string
  details?: string
  createdBy: string
  /** The creator's account id (rulebook 1.10.0); missing on tasks created before. */
  createdByUserId?: string
  status: ProjectTaskStatus
  priority: ProjectTaskPriority
  assignedOperativeId?: string
  assignedManagerId?: string
  assignedOperativeIds?: string[]
  assignedManagerIds?: string[]
  dueDate?: Date
  completedBy?: string
  completedAt?: Date
  completionNotes?: string
  completionImages?: string[]
  /** Firebase Storage URLs. Older web rows may still be `{ name, url }` until the next save. */
  completionFiles?: string[]
  attachedImageURLs?: string[]
  attachedFileURL?: string
  attachedFileName?: string
  attachedSiteAuditId?: string
  attachedSiteAuditTitle?: string
  items?: ProjectTaskItem[]
  completedItemIds?: string[]
  createdAt: Date
  updatedAt: Date
}

export interface MaterialSendRecord {
  id: string
  projectId: string
  requestType: 'quote' | 'order'
  sentAt: Date
  materialsDate?: Date
  deliveryRequiredAt?: Date
  sentBy: string
  recipients: { name: string; email: string; wholesalerName?: string }[]
  lines: {
    materialId: string
    name: string
    quantity: number
    unit: string
    brand?: string
    productCode?: string
    lengthDisplay?: string
    /** Rulebook 1.48.0: the order unit and what is in one at the time of sending. */
    orderUnit?: MaterialOrderUnit
    contentAmount?: number
    contentMeasure?: MaterialContentMeasure
    /** The text it was sent with (`materialLineText`); missing on records sent before 1.48.0. */
    quantityText?: string
  }[]
}

export interface ProjectMaterialLine {
  id: string
  quantity: number
  /** Pre-1.48.0 unit (older builds read it). */
  unit: string
  /** Rulebook 1.48.0 §28: the order unit and what is in one (`materialQuantityModel`). */
  orderUnit: MaterialOrderUnit
  contentAmount?: number
  contentMeasure?: MaterialContentMeasure
  /** `materialLineText`, e.g. "2no 50m drums". */
  quantityText: string
  material: string
  addedBy: string
  /** The account that added it; an older line has none. */
  addedByUserId?: string
  projectId: string

  date: Date
  /** The materials day in the organisation zone (`parseMaterialLineDocument`, rulebook 1.8.0). Missing: "No date". */
  dayKey?: string
  status: string
  brand?: string
  productCode?: string
  category?: string
  catalogueItemId?: string
  notes?: string
  size?: string
  length?: string
  lengthUnit?: string
  websiteURL?: string
  lastSentAt?: Date
  lastSentRequestType?: string
}

export interface HSToolboxTalk {
  id: string
  /** e.g. TBT-ELE-004 — iOS library reference */
  referenceCode?: string
  title: string
  category: string
  isGeneral: boolean
  trades: string[]
  purpose: string
  keyPoints: string[]
  source: string
  status: string
  version: number
  updatedAt: Date
  fileURL?: string
}

export interface HSToolboxIssue {
  id: string
  projectId: string
  talkId: string
  weekCommencing: Date
  issuedByUserId: string
  issuedAt: Date
  publishAt?: Date
  recipientUserIds: string[]
  status: string
  /** A RAMS sent for signatures, with no `talkId` (rulebook §39, `ramsSignatureRows`). */
  ramsDocumentId?: string
}

export interface HSToolboxSignature {
  id: string
  issueId: string
  userId: string
  status: string
  readConfirmed: boolean
  signatureImageBase64?: string
  /** The document holding the picture when it is not in the row itself (`healthSafetySignaturePicture`). */
  signatureImageId?: string
  signedAt?: Date
  reminderSentAt?: Date
}

export interface HSProjectSafetyData {
  talks: HSToolboxTalk[]
  issues: HSToolboxIssue[]
  signatures: HSToolboxSignature[]
  ramsDocuments: HSRamsDocument[]
  otherDocuments: HSOtherDocument[]
  updatedAt?: Date
}

export interface HSRamsDocument {
  id: string
  title: string
  trade: string
  version: number
  status: string
  uploadedAt: Date
  /** Set on a phone. */
  reviewDate?: Date
  attachedDocTitles?: string[]
  fileURL?: string
  fileName?: string
}

export interface HSOtherDocument {
  id: string
  title: string
  trade?: string
  category: string
  uploadedAt: Date
  fileURL?: string
  fileName?: string
  issuableToClient?: boolean
}

export enum TimeSlot {
  MORNING = 'AM',
  AFTERNOON = 'PM',
  FULL_DAY = 'FULL DAY',
  EVENING = 'Evening',
  OVERTIME = 'Overtime',
  CUSTOM_HOURS = 'CUSTOM_HOURS',
}

/** iOS BookingStatus raw values (BookingModels.swift:171). Also accept legacy lowercase on read. */
export enum BookingStatus {
  CONFIRMED = 'Confirmed',
  TENTATIVE = 'Tentative',
  CANCELLED = 'Cancelled',
  COMPLETED = 'Completed',
}

export enum UserRole {
  BASIC = 'basic',
  ADMIN = 'admin',
  MANAGER = 'manager',
  OPERATIVE = 'operative',
  VIEWER = 'viewer',
}




