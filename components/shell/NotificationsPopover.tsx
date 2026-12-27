'use client'

import Link from 'next/link'
import type { AppInboxNotification } from '@/lib/ios-parity/converters'
import type { User } from '@/types'
import { inboxNotificationHref } from '@/lib/notifications/notificationHref'
import { UnreadMark } from '@/components/notifications/UnreadMark'

export function NotificationsPopover({
  open,
  onClose,
  notifications,
  emptyText,
  onOpenRow,
  onMarkAllRead,
  user,
  timeZone,
}: {
  open: boolean
  onClose: () => void
  notifications: AppInboxNotification[]
  /** What stands there while there are none: they are still being read, or could not be. */
  emptyText: string
  /** The row a person opens is marked read, as on the page and in the pop-ups. */
  onOpenRow: (row: AppInboxNotification) => void
  onMarkAllRead: () => void
  user?: User | null
  timeZone?: string
}) {
  if (!open) return null
  const recent = notifications.slice(0, 8)
  const unread = notifications.some((row) => !row.isRead)

  return (
    <>
      <button type="button" className="fixed inset-0 z-30 cursor-default bg-transparent" aria-label="Close notifications" onClick={onClose} />
      <div className="absolute right-0 z-40 mt-2 w-[320px] overflow-hidden rounded-[18px] bg-(--card) p-1.5 shadow-(--sh-pop)">
        <div className="flex items-center justify-between px-2.5 py-2">
          <p className="text-[14px] font-semibold">Notifications</p>
          {unread ? (
            <button type="button" className="text-[12.5px] font-semibold text-(--blue)" onClick={onMarkAllRead}>
              Mark all read
            </button>
          ) : null}
        </div>
        {recent.length === 0 ? (
          <p className="px-2.5 py-6 text-center text-[13px] text-(--ink3)">{emptyText}</p>
        ) : (
          <div className="max-h-[360px] overflow-auto">
            {recent.map((row) => {
              const href = inboxNotificationHref(row, user, timeZone)
              return (
                <Link
                  key={row.id}
                  href={href}
                  onClick={() => {
                    onOpenRow(row)
                    onClose()
                  }}
                  className="block rounded-[14px] px-2.5 py-2 hover:bg-(--soft)"
                >
                  <p className="flex items-center text-[14px] font-semibold text-(--blue)">
                    <span className="truncate">{row.title}</span>
                    {row.isRead ? null : <UnreadMark />}
                  </p>
                  <p className="line-clamp-2 text-[12.5px] text-(--ink3)">{row.message}</p>
                </Link>
              )
            })}
          </div>
        )}
        <Link
          href="/dashboard/notifications"
          onClick={onClose}
          className="mt-1 flex items-center justify-center rounded-[14px] px-2.5 py-2 text-[14px] font-semibold text-(--blue) hover:bg-(--soft)"
        >
          View all
        </Link>
      </div>
    </>
  )
}
