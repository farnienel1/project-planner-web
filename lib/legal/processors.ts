/** Named processors published at /processors. Inventory only — do not invent extras. */

export const LEGAL_PUBLIC_ORIGIN = 'https://www.projectplanner.us'
export const PRIVACY_PATH = '/privacy'
export const TERMS_PATH = '/terms'
export const PROCESSORS_PATH = '/processors'
export const PROCESSORS_PUBLIC_URL = `${LEGAL_PUBLIC_ORIGIN}${PROCESSORS_PATH}`

export type ProcessorRegionConfidence = 'Certain' | 'Likely'

export type ProcessorRow = {
  id: string
  name: string
  purpose: string
  surfaces: string
  region: { label: string; confidence: ProcessorRegionConfidence } | null
}

export const PROCESSOR_INVENTORY: readonly ProcessorRow[] = [
  {
    id: 'firebase',
    name: 'Google Firebase Auth, Firestore, Storage',
    purpose:
      'Authentication, customer database, and file storage. Firebase also sends the password reset email asked for in the iOS or Android app, and on the web when our own email cannot be sent.',
    surfaces: 'Web, iOS and Android',
    region: { label: 'United States', confidence: 'Likely' },
  },
  {
    id: 'functions',
    name: 'Google Cloud Functions (us-central1)',
    purpose: 'Transactional email and device-push fan-out.',
    surfaces: 'Shared backend',
    region: { label: 'United States (us-central1)', confidence: 'Certain' },
  },
  {
    id: 'push',
    name: 'Google FCM and Apple APNs',
    purpose: 'Device push delivery.',
    surfaces: 'iOS and Android. Android uses FCM only.',
    region: null,
  },
  {
    id: 'crashlytics',
    name: 'Google Firebase Crashlytics',
    purpose: 'Crash reports of the released Android app, without error messages, names or user ids.',
    surfaces: 'Android',
    region: null,
  },
  {
    id: 'app-check',
    name: 'Google App Check, reCAPTCHA Enterprise and Play Integrity',
    purpose: 'Bot and abuse protection for public forms, Auth and the mobile apps.',
    surfaces: 'Web (reCAPTCHA Enterprise), iOS (App Attest) and Android (Play Integrity)',
    region: null,
  },
  {
    id: 'maps-google',
    name: 'Google Maps / Geocoding',
    purpose: 'Address lookup and map geocoding.',
    surfaces: 'Web',
    region: null,
  },
  {
    id: 'stripe',
    name: 'Stripe',
    purpose: 'Subscription billing and checkout.',
    surfaces: 'Web billing only',
    region: null,
  },
  {
    id: 'netlify',
    name: 'Netlify',
    purpose:
      'Website hosting and register-interest Blobs. The mobile apps use the same server to delete an account and, on iOS, for the links to shared company documents.',
    surfaces: 'Web, iOS and Android',
    region: null,
  },
  {
    id: 'resend',
    name: 'Resend',
    purpose:
      'Sends the emails of the product (invites, sign-in codes, account emails, notices, exports, orders and support), handed over by the Cloud Functions above.',
    surfaces: 'Shared backend, for web, iOS and Android',
    region: null,
  },
  {
    id: 'apple-on-device',
    name: 'Apple MapKit and EventKit',
    purpose:
      'Maps, and looking up an address or postcode, which is sent to Apple. Calendar entries are made on the device.',
    surfaces: 'iOS',
    region: null,
  },
  {
    id: 'osm',
    name: 'OpenStreetMap tiles, Nominatim, Photon, and postcodes.io',
    purpose: 'Map tiles, postcode lookup and geocoding fallbacks.',
    surfaces: 'Web. iOS uses OpenStreetMap tiles and postcodes.io only.',
    region: null,
  },
  {
    id: 'bank-holidays',
    name: 'Nager.Date (date.nager.at)',
    purpose: 'Bank holiday dates. Only the year and the country are asked for; nothing personal is sent beyond the connection.',
    surfaces: 'Web (from our server), iOS and Android',
    region: null,
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp (wa.me)',
    purpose: 'User-initiated material lists. Project Planner does not send WhatsApp messages itself.',
    surfaces: 'Web, iOS and Android',
    region: null,
  },
]

export const PROCESSORS_NOT_USED =
  'This list does not include analytics SDKs, Sentry, or AI APIs — those are not wired as processors in this product.'
