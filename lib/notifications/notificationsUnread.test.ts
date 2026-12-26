/** Owner decision (audit answers, point 16): opening Notifications marks nothing read; opening a row does, or "Mark all read". */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NotificationsPopover } from '@/components/shell/NotificationsPopover'
import type { AppInboxNotification } from '@/lib/ios-parity/converters'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

const row = (id: string, isRead: boolean) =>
  ({ id, type: 'task_created', title: `Notice ${id}`, message: 'Words', isRead, createdAt: new Date('2026-12-26T09:00:00Z') }) as unknown as AppInboxNotification

type Props = { children?: ReactNode; href?: string; onClick?: () => void }
function elements(node: ReactNode, out: ReactElement<Props>[] = []): ReactElement<Props>[] {
  Children.forEach(node, (child) => {
    if (!isValidElement<Props>(child)) return
    out.push(child)
    elements(child.props.children, out)
  })
  return out
}

test('the bell: opening a row marks that row read and closes the list; "View all" marks nothing', () => {
  const calls: string[] = []
  const list = NotificationsPopover({
    open: true,
    onClose: () => calls.push('close'),
    notifications: [row('a', false), row('b', true)],
    onOpenRow: (opened) => calls.push(`open ${opened.id}`),
    onMarkAllRead: () => calls.push('all'),
  })
  const links = elements(list).filter((element) => element.props.href)
  assert.equal(links.length, 3)
  links[0].props.onClick?.()
  assert.deepEqual(calls, ['open a', 'close'])
  links[2].props.onClick?.()
  assert.deepEqual(calls, ['open a', 'close', 'close'])
})

test('the bell: only an unread row carries the unread mark, and "Mark all read" shows only while one is unread', () => {
  const html = (rows: AppInboxNotification[]) =>
    renderToStaticMarkup(NotificationsPopover({ open: true, onClose: () => {}, notifications: rows, onOpenRow: () => {}, onMarkAllRead: () => {} }))
  const mixed = html([row('a', false), row('b', true)])
  assert.equal(mixed.match(/>Unread</g)?.length, 1)
  assert.match(mixed, />Mark all read</)
  const seen = html([row('a', true), row('b', true)])
  assert.doesNotMatch(seen, /Unread|Mark all read/)
})

test('the page: nothing is marked read on opening, every loaded row is listed, and a refused write is caught', () => {
  const page = read('app/dashboard/notifications/page.tsx')
  for (const effect of page.split('useEffect(').slice(1)) assert.doesNotMatch(effect.split('\n  }, [')[0], /mark(All)?AsRead/)
  assert.doesNotMatch(page, /\.slice\(/)
  assert.match(page, /onClick=\{\(\) => \{\s*if \(organization\?\.id\) void markAsRead\(organization\.id, row\.id\)/)
  assert.match(page, /row\.isRead \? null : <UnreadMark \/>/)
  assert.match(page, /\{unread \? \([\s\S]*?markAllAsRead\(organization\.id\)[\s\S]*?Mark all read/)
  const shell = read('components/shell/AppShell.tsx')
  for (const text of [page, shell]) {
    const writes = text.match(/void mark(All)?AsRead\([^)]*\)(\.catch\(\(\) => undefined\))?/g) ?? []
    assert.equal(writes.length, 2)
    for (const write of writes) assert.match(write, /\.catch\(\(\) => undefined\)$/)
  }
})

test('"Mark all read" writes each row with the rulebook\'s own fields, as opening one does', () => {
  const store = read('lib/stores/notificationStore.ts')
  assert.doesNotMatch(store, /isRead: true/)
  assert.equal(store.match(/updateDoc\(/g)?.length, 1)
  assert.match(store, /markAllAsRead: async \(organizationId\) => \{\s*await Promise\.all\(get\(\)\.notifications\.map\(\(row\) => get\(\)\.markAsRead\(organizationId, row\.id\)\)\)/)
})
