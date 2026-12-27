import { NextRequest } from 'next/server'
import { z } from 'zod'
import { firebaseAdminConfigured } from '@/lib/owner/identityToolkitAdmin'
import { apiObject, apiText, readApiBody } from '@/lib/security/apiBody'
import { enforceRateLimit, enforceRateLimitKey, jsonError } from '@/lib/security/apiGuard'
import { membershipAllows, requireOrgAccess } from '@/lib/security/requireOrgAccess'
import { makeStaffEntries } from '@/lib/staff/staffEntriesServer'

export const runtime = 'nodejs'

/** Most people in one request; the page asks again for the rest. */
const MOST_PEOPLE = 25
const TEN_MINUTES = 10 * 60 * 1000
const bodySchema = apiObject({ organizationId: apiText(80), userIds: z.array(apiText(128)).max(MOST_PEOPLE).optional() })

/**
 * Rulebook 1.202.0 §11: the entry on Operatives or Managers of somebody who has none yet. A person asks for their own when
 * they accept an invitation; a manager or an admin for colleagues who joined another way.
 */
export async function POST(request: NextRequest) {
  // By address it is wide: a whole site can join behind one connection. By person it is narrow.
  const limited = enforceRateLimit(request, 'staff-entries', 120, TEN_MINUTES)
  if (limited) return limited
  const body = await readApiBody(request, bodySchema)
  if (!body.ok) return body.response
  const access = await requireOrgAccess(request, body.value.organizationId, 'member')
  if (!access.ok) return access.response
  if (!firebaseAdminConfigured()) return jsonError('This is unavailable on this server.', 501)

  const own = access.user.uid
  const tooOften = enforceRateLimitKey('staff-entries-person', own, 30, TEN_MINUTES)
  if (tooOften) return tooOften
  const userIds = (body.value.userIds ?? [own]).filter((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id))
  if (userIds.some((id) => id !== own) && !membershipAllows(access.membership, 'staff')) {
    return jsonError('Only a manager or an admin can do this for somebody else.', 403)
  }
  try {
    const made = await makeStaffEntries({ organizationId: access.organizationId, userIds, nowMs: Date.now() })
    return Response.json({ ok: true, made: made.length }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[organization/staff-entries]', error)
    return jsonError('The staff entry could not be made. Try again.', 502)
  }
}
