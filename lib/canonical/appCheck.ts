/**
 * Firebase App Check on the phones' own requests (Android P149). Nothing is refused for a missing token, so that refusing
 * can be switched on once every phone sends it. The email function refuses a wrong one; Delete my account does not look at
 * it today. Requests of the Firebase SDK carry it by themselves.
 */

/** The request header with the App Check token. */
export const APP_CHECK_HEADER = 'X-Firebase-AppCheck'

/** The requests a phone puts it on: the email function, and Delete my account on the website. */
export const APP_CHECK_PHONE_ROUTES: readonly string[] = ['sendEmail', '/api/account/delete']
