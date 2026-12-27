'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { BellSlashIcon } from '@heroicons/react/24/outline'
import { useAuthStore } from '@/lib/stores/authStore'
import { useNotificationStore } from '@/lib/stores/notificationStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { inboxOwnerIds } from '@/lib/staff/rulebookPeople'
import { EmptyState } from '@/components/ios/primitives'
import { UnreadMark } from '@/components/notifications/UnreadMark'
import { notificationOpenHref } from '@/lib/notifications/notificationHref'
import { loadOrganizationDetails } from '@/lib/settings/organizationSettings'
import { organizationTimeZone } from '@/lib/canonical'
import {
  DEFAULT_USER_NOTIFICATION_PREFERENCES,
  notificationShowsInInbox,
} from '@/lib/canonical'
import { loadUserNotificationPreferences } from '@/lib/settings/notificationPreferences'
import type { UserNotificationPreferences } from '@/lib/canonical'

type FilterOption = 'Newest' | 'Oldest' | 'Date'

export default function NotificationsPage() {
  const { user, organization } = useAuthStore()
  const users = useOrgUserStore((state) => state.users)
  const { notifications, loading, error, loadNotifications, markAsRead, markAllAsRead } = useNotificationStore()
  // Every id of the signed-in person: the inbox lists rows addressed to any of them (`inboxNotificationVisibleToUser`).
  const ownerIds = useMemo(() => inboxOwnerIds(user, users), [user, users])
  const [filter, setFilter] = useState<FilterOption>('Newest')
  const [timeZone, setTimeZone] = useState(organizationTimeZone('GB'))
  const [prefs, setPrefs] = useState<UserNotificationPreferences>(DEFAULT_USER_NOTIFICATION_PREFERENCES)

  useEffect(() => {
    if (!organization?.id || !user?.id) return
    loadNotifications(organization.id, user.id, ownerIds)
  }, [organization?.id, user?.id, loadNotifications, ownerIds])

  useEffect(() => {
    if (!user?.id) return
    void loadUserNotificationPreferences(user.id).then(setPrefs)
  }, [user?.id])

  useEffect(() => {
    if (!organization?.id) return
    loadOrganizationDetails(organization.id)
      .then((details) => setTimeZone(organizationTimeZone(details?.countryCode)))
      .catch(() => {})
  }, [organization?.id])

  const visible = useMemo(
    // Toggles stop the device push only; every notice stays in the inbox.
    () => notifications.filter((row) => notificationShowsInInbox(prefs, row.type)),
    [notifications, prefs]
  )

  // As on the iPhone: opening this page marks nothing read. A row is read once it is opened, or all by the button.
  const unread = visible.some((row) => !row.isRead)

  const rows = useMemo(() => {
    const sorted = [...visible]
    if (filter === 'Oldest') sorted.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    else sorted.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    return sorted
  }, [visible, filter])

  return (
    <div className="stack" data-hue="blue">
      <div className="phead" data-hue="blue">
        <div className="badge-ico">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
          </svg>
        </div>
        <div>
          <h1>Notifications</h1>
          <div className="sub">Clashes, sign-offs, orders and reminders</div>
        </div>
        <div className="acts">
          {unread ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (organization?.id) void markAllAsRead(organization.id).catch(() => undefined)
              }}
            >
              Mark all read
            </button>
          ) : null}
          <label className="text-sm font-medium text-(--ink2)">
            Filter
            <select
              className="pp-in ml-2"
              style={{ width: 140, height: 44 }}
              value={filter}
              onChange={(e) => setFilter(e.target.value as FilterOption)}
            >
              <option>Newest</option>
              <option>Oldest</option>
              <option>Date</option>
            </select>
          </label>
        </div>
      </div>
      {rows.length === 0 && loading ? (
        <p className="text-sm text-(--ink3)">Loading notifications…</p>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<BellSlashIcon className="h-16 w-16" />}
          title={error ? 'Could not load notifications' : 'No Notifications'}
          subtitle={error ?? "You're all caught up!"}
        />
      ) : (
        <div className="rows">
          {rows.map((row) => {
            // 1.16.0 (§13, interim): another company's row opens that company first (`notificationOpenHref`).
            const href = notificationOpenHref(row, { user, openOrganizationId: organization?.id, timeZone })
            return (
              <article key={row.id} className="ritem">
                <Link
                  href={href}
                  className="block"
                  onClick={() => {
                    if (organization?.id) void markAsRead(organization.id, row.id).catch(() => undefined)
                  }}
                >
                  <h2 className="text-[17px] font-semibold text-(--blue)">
                    {row.title}
                    {row.isRead ? null : <UnreadMark />}
                  </h2>
                  <p className="mt-1 whitespace-pre-wrap text-[15px] text-(--ink3)">{row.message}</p>
                  {row.detail ? <p className="mt-1 whitespace-pre-wrap text-[14px] text-(--ink3)">{row.detail}</p> : null}
                  <p className="mt-2 text-[12px] font-semibold text-(--blue)">Open</p>
                </Link>
                <p className="mt-2 text-[12px] text-(--ink3)">
                  {row.createdAt.toLocaleString('en-GB', { timeZone, dateStyle: 'medium', timeStyle: 'short' })}
                </p>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
