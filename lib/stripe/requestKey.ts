import { createHash } from 'node:crypto'

const digest = (text: string) => createHash('sha256').update(text).digest()

/**
 * The key Stripe knows a repeated request by. Stripe answers the same key with its first answer, and refuses it when
 * the contents differ from the first time. So the contents are part of the key: the same request again (a founder who
 * pressed Back and pays again) gets the same payment page, a changed one (another plan, name or price) a new one.
 */
export function stripeRequestKey(name: string, contents: unknown): string {
  return `${name}-${digest(JSON.stringify(contents)).toString('hex').slice(0, 16)}`
}

/** Eight letters, always the same for one company and plan, so that a repeated request has the same contents. */
export function checkoutIntegrationIdentifier(organizationId: string, planKey: string): string {
  const letters = [...digest(`${organizationId}:${planKey}`).subarray(0, 8)].map((byte) => String.fromCharCode(97 + (byte % 26)))
  return `projectplanner_checkout_${letters.join('')}`
}
