'use strict'

const fs = require('fs')
const path = require('path')
const vm = require('vm')

const packedPath = path.join(__dirname, 'canonical-business.js')
const source = fs.readFileSync(packedPath, 'utf8')
const context = vm.createContext({})
vm.runInContext(source, context)

const canonical = context.ProjectPlannerCanonical
if (!canonical || typeof canonical.notificationDeliversDevicePush !== 'function') {
  throw new Error('packed rulebook missing device-push helpers')
}
// Rulebook 1.32.4: the auth-claims triggers (authClaims.js) need the claims rule from the same script.
if (typeof canonical.authClaimsForPerson !== 'function' || typeof canonical.authClaimsEqual !== 'function') {
  throw new Error('packed rulebook missing auth-claims helpers (run npm run build:canonical)')
}

// Rulebook 1.54.0: the "Your signed timesheet has changed" trigger (timesheetBookingNotice.js) needs its rule.
if (typeof canonical.timesheetBookingChangeNotice !== 'function' || typeof canonical.timesheetBookingWriteMatters !== 'function') {
  throw new Error('packed rulebook missing timesheet booking notice helpers (run npm run build:canonical)')
}

// Rulebook 1.98.0: the pay-change notice trigger (timesheetPayChangeNotice.js) needs its rule.
if (typeof canonical.timesheetPayRateChangeNotice !== 'function' || typeof canonical.timesheetPayChangedNoticeId !== 'function') {
  throw new Error('packed rulebook missing timesheet pay change helpers (run npm run build:canonical)')
}

// Rulebook 1.65.0: the report check triggers (reportIntegrity.js) need the check rules.
if (typeof canonical.overtimeReportIntegrity !== 'function' || typeof canonical.payeClaimReportIntegrity !== 'function') {
  throw new Error('packed rulebook missing report check helpers (run npm run build:canonical)')
}

// Rulebook 1.78.0: the sign-off reminder (timesheetSignOffReminder.js) needs its rule.
if (typeof canonical.timesheetSignOffReminderDue !== 'function' || typeof canonical.timesheetSignOffReminderRecipients !== 'function' || typeof canonical.timesheetSignOffEscalationRecipients !== 'function') {
  throw new Error('packed rulebook missing timesheet sign-off reminder helpers (run npm run build:canonical)')
}

// Rulebook 1.85.0: the insurance & accreditation expiry reminders (orgComplianceReminders.js) need their rule.
if (typeof canonical.orgComplianceRemindersDue !== 'function' || typeof canonical.orgComplianceReminderRecipients !== 'function' || typeof canonical.orgComplianceReminderBatchTag !== 'function') {
  throw new Error('packed rulebook missing org compliance reminder helpers (run npm run build:canonical)')
}

// Rulebook 1.194.0: the eraser (organizationEraser.js) never erases a company that is still being charged.
if (typeof canonical.organizationEraseDue !== 'function' || typeof canonical.organizationSubscriptionRenews !== 'function') {
  throw new Error('packed rulebook missing organisation erasure helpers (run npm run build:canonical)')
}
// Rulebook §11: the sender's phone on material emails (email/handler.js) needs the rule for people of another company.
if (typeof canonical.detailsKeptHere !== 'function' || typeof canonical.organizationDetailsPerson !== 'function') {
  throw new Error('packed rulebook missing member details helpers (run npm run build:canonical)')
}

module.exports = canonical
