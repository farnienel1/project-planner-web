import { NextRequest, NextResponse } from 'next/server'
import { bankHolidayServiceAnswer } from '@/lib/canonical'
import { enforceRateLimit, isFirebaseUser, jsonError, requireFirebaseUser } from '@/lib/security/apiGuard'
import { BANK_HOLIDAY_FETCH_TIMEOUT_MS } from '@/lib/annualLeave/bankHolidays'

export const runtime = 'nodejs'

/** Signed-in proxy for Nager.Date. The public API has no CORS header, so the browser cannot call it. */
export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, 'bank-holidays', 60, 60 * 1000)
  if (limited) return limited

  const user = await requireFirebaseUser(request)
  if (!isFirebaseUser(user)) return user

  const year = Number(request.nextUrl.searchParams.get('year'))
  const country = (request.nextUrl.searchParams.get('country') || '').trim().toUpperCase()
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return jsonError('Invalid year', 400)
  // Not a country the service can know: it has no list, as when the service itself answers 404.
  if (!/^[A-Z]{2}$/.test(country)) return NextResponse.json([])

  // Safety fix (review of #551): a hung upstream call ends as a 504 instead of holding the request open.
  let upstream: Response
  try {
    upstream = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/${country}`, {
      signal: AbortSignal.timeout(BANK_HOLIDAY_FETCH_TIMEOUT_MS),
    })
  } catch {
    return jsonError('Bank holidays did not load in time.', 504)
  }
  const answer = bankHolidayServiceAnswer(upstream.status)
  if (answer === 'failed') return jsonError('Bank holidays did not load.', 502)
  const payload = answer === 'none' ? [] : await upstream.json()
  return NextResponse.json(payload, { headers: { 'Cache-Control': 'private, max-age=3600' } })
}
