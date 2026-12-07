/**
 * Reuse for the site audit PDF (owner report 7 Dec: "share/download and preview … very slow"). Display only: nothing
 * here changes what the PDF contains, it only avoids making the same PDF (and fetching the same pictures) again.
 *
 * - `siteAuditPdfKey` is everything the PDF is made from (the audit's fields and items, the company name and logo, the
 *   job, the time zone). Any edit gives a new key, so a changed audit is always made again.
 * - `createPromiseCache` keeps the last few results by key. Callers that ask while one is being made share it (two
 *   clicks, or a click during the pre-load, make one PDF). A failure, or a result `keep` refuses (a PDF with grey boxes
 *   for photos that did not load), is not kept, so the next click tries again.
 *
 * No PDF library and no Firebase here, so the tests run in node.
 */
import type { SiteAudit } from '@/types'

export type SiteAuditPdfKeyContext = {
  organizationName?: string
  logoUrl?: string
  job?: { clientName?: string; addressLine1?: string; addressLine2?: string; townCity?: string; postcode?: string } | null
  timeZone?: string
}

const ms = (value: Date | null | undefined) => (value instanceof Date ? value.getTime() : null)

/** One string for everything the PDF is made from. */
export function siteAuditPdfKey(audit: SiteAudit, context: SiteAuditPdfKeyContext): string {
  return JSON.stringify([
    audit.id,
    audit.projectJobNumber,
    audit.projectName,
    audit.type,
    audit.customTitle,
    audit.authorName,
    ms(audit.date),
    ms(audit.createdAt),
    audit.items.map((item) => [
      item.id,
      item.title,
      item.location,
      item.assignee,
      item.comments,
      item.annotations,
      item.imageURL,
      ms(item.imageCapturedAt),
      ms(item.createdAt),
    ]),
    context.organizationName ?? '',
    context.logoUrl ?? '',
    context.job ?? null,
    context.timeZone ?? '',
  ])
}

export type PromiseCache<T> = {
  /** The kept result for `key`, or the one being made, or a new one from `make`. */
  get(key: string, make: () => Promise<T>): Promise<T>
  /** The finished result for `key` when it is kept (so a click can use it without waiting). */
  peek(key: string): T | undefined
  clear(): void
}

export function createPromiseCache<T>(options: { max: number; keep?: (value: T) => boolean }): PromiseCache<T> {
  const done = new Map<string, T>()
  const pending = new Map<string, Promise<T>>()
  const remember = (key: string, value: T) => {
    done.delete(key)
    done.set(key, value)
    while (done.size > Math.max(1, options.max)) done.delete(done.keys().next().value as string)
  }
  return {
    get(key, make) {
      if (done.has(key)) {
        const value = done.get(key) as T
        remember(key, value)
        return Promise.resolve(value)
      }
      const inFlight = pending.get(key)
      if (inFlight) return inFlight
      const promise = make().then(
        (value) => {
          pending.delete(key)
          if (!options.keep || options.keep(value)) remember(key, value)
          return value
        },
        (error: unknown) => {
          pending.delete(key)
          throw error
        }
      )
      pending.set(key, promise)
      return promise
    },
    peek(key) {
      return done.get(key)
    },
    clear() {
      done.clear()
      pending.clear()
    },
  }
}
