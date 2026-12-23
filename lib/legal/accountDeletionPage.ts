import { ACCOUNT_DELETE_CONFIRMATION, ACCOUNT_DELETE_COPY, DELETED_USER_DISPLAY_NAME } from '@/lib/account/accountDelete'
import { ACCOUNT_DELETE_SETTINGS_PATH } from '@/lib/auth/mfa/mfaConstants'
import { DELETED_DATA_RETENTION_NOTICE, DELETION_RESTORE_DAYS } from '@/lib/canonical'
import { COMPANY, SUPPORT_EMAIL } from '@/lib/marketing/content'

/**
 * The public account-deletion page (/account/delete). Every statement describes what `app/api/account/delete` and
 * `lib/account/accountDeleteAdmin.ts` do; change this text when they change. The owner approves the wording.
 */
export const ACCOUNT_DELETION_PATH = '/account/delete'

/** Sign in, then land on Settings → Delete my account (`safePostMfaPath` allows this one address). */
export const ACCOUNT_DELETION_SIGN_IN_HREF = `/login?next=${encodeURIComponent(ACCOUNT_DELETE_SETTINGS_PATH)}`

export const ACCOUNT_DELETION_EMAIL_HREF = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Delete my Project Planner account')}`

export const ACCOUNT_DELETION_PAGE = {
  heading: 'Delete your account',
  intro: 'How to delete your Project Planner account on iPhone, Android and the web, and what happens to your information.',
  provider: `Project Planner is provided by ${COMPANY.legalName}. Nothing is deleted from this page: you confirm the deletion in Project Planner.`,
  steps: {
    title: 'Delete it yourself',
    items: [
      'Open Project Planner on your iPhone, on your Android phone or on the web, and sign in.',
      'Open Settings.',
      `Choose “${ACCOUNT_DELETE_COPY.rowLabel}”.`,
      `Type ${ACCOUNT_DELETE_CONFIRMATION}, enter your current password, then choose “${ACCOUNT_DELETE_COPY.confirmButton}”.`,
    ],
    button: 'Sign in to delete your account',
    note: `The button opens the web version at Settings, “${ACCOUNT_DELETE_COPY.rowLabel}”. Deleting your account is permanent. You will not be able to sign in again.`,
  },
  superAdmin: {
    title: 'If you are the super admin',
    items: [
      'If your organisation has other active members, make another admin the super admin first. Project Planner asks you to do this before it deletes your account.',
      `If you are the only active member, deleting your account also deletes the organisation. You also type the organisation’s name to confirm. It is locked straight away, and for ${DELETION_RESTORE_DAYS} days only our support team can restore it. The subscription is cancelled at the end of the billing period, with no refund.`,
    ],
  },
  cannotSignIn: {
    title: 'If you cannot sign in or cannot open Settings',
    body: 'If you have forgotten your password, you can reset it from the sign-in page. Settings may not open if your account is deactivated, or if your organisation’s subscription has lapsed or the organisation has been deleted. In that case, or if you still cannot sign in, email us from the address you sign in with and ask us to delete your account. We may need to verify your identity first.',
    emailLabel: `Email ${SUPPORT_EMAIL}`,
  },
  removed: {
    title: 'What is deleted',
    items: [
      'Your login and any passkeys saved to it.',
      'Your profile, including your name, email address, phone number, photo, VAT number and UTR.',
      'Any invitation to your email address that has not been used.',
      `Your details in your organisation’s people lists. Your name there becomes “${DELETED_USER_DISPLAY_NAME}”, and your email address, phone number, photo, VAT number and UTR are removed.`,
    ],
  },
  kept: {
    title: 'What is kept, and for how long',
    items: [
      'Your organisation’s records stay with the organisation. These include bookings, timesheets, invoices, annual leave, pay records, project records and files you uploaded to them. Deleting your account does not set an end date for them.',
      'A timesheet that is already signed or exported is not changed, so it can still show your name. Other records can also keep a name or email address that was written on them at the time, such as who made a booking.',
      DELETED_DATA_RETENTION_NOTICE,
      'We also keep the invitation you accepted, which can include your name, email address, phone number and pay rate, the email confirmation from setting up an organisation, and any request made to us to change your sign-in email. These have no automatic end date.',
      `Feedback you posted stays, with your name shown as “${DELETED_USER_DISPLAY_NAME}”. Most of your notifications and usage history are deleted or separated from your account, but some can remain if there are a lot of them.`,
      'We keep a record that your account was deleted: your account ID, the email address you signed in with, the IDs of the organisations you belonged to, the date, and the IP address of the request. This record has no automatic end date.',
      'Your organisation’s subscription carries on, unless the organisation is deleted with your account. An admin manages billing separately.',
    ],
  },
} as const
