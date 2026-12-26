/**
 * Firebase App Check on the phones' own requests (Android P149). Nothing is refused for a missing token: the servers check
 * a token when one comes, so that refusing can be switched on once every phone sends it. Requests of the Firebase SDK
 * carry it by themselves.
 */

/** The request header with the App Check token. */
export const APP_CHECK_HEADER = 'X-Firebase-AppCheck'

/** The requests a phone puts it on: the email function, and Delete my account on the website. */
export const APP_CHECK_PHONE_ROUTES: readonly string[] = ['sendEmail', '/api/account/delete']
