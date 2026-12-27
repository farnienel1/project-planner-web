'use client'

import { useSearchParams } from 'next/navigation'
import { useParams } from 'next/navigation'
import { EditOperativeHere } from '@/components/users/EditOperativeHere'
import { EditUserProfile } from '@/components/users/EditUserProfile'
import { isVisitingOperativesManager } from '@/lib/permissions'
import { useAuthStore } from '@/lib/stores/authStore'

function hubHref(from: string | null) {
  if (from === 'managers') return '/dashboard/managers'
  if (from === 'operatives') return '/dashboard/operatives'
  return '/dashboard/settings/users'
}

export default function EditUserPage() {
  const params = useParams()
  const searchParams = useSearchParams()
  const userId = params.userId as string
  const from = searchParams.get('from') || 'users'
  const visiting = useAuthStore((state) => isVisitingOperativesManager(state.user))
  const backHref = `/dashboard/users/${userId}?from=${encodeURIComponent(from)}`
  const page = (
    <EditUserProfile
      userId={userId}
      backHref={backHref}
      suppressAdminAccessToggle={from === 'managers'}
      hubHref={hubHref(from)}
    />
  )

  return visiting ? <EditOperativeHere userId={userId} backHref={backHref} otherwise={page} /> : page
}
