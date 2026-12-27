'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { MouseEvent, ReactNode } from 'react'
import {
  visibleCompanySettings,
  PERSONAL_SETTINGS,
  type SettingsNavItem,
  type SettingsPanel,
} from '@/lib/settings/settingsNav'
import { SettingsDirtyProvider, useSettingsLeave } from '@/components/settings/SettingsDirty'

function NavLink({ item, active }: { item: SettingsNavItem; active: boolean }) {
  const router = useRouter()
  const requestLeave = useSettingsLeave()

  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    event.preventDefault()
    requestLeave(() => router.push(item.href))
  }

  return (
    <Link
      href={item.href}
      data-hue={item.hue}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={`relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] leading-tight transition ${
        active
          ? 'bg-(--blue-t) font-semibold text-(--ink)'
          : 'font-medium text-(--ink2) hover:bg-(--soft) hover:text-(--ink)'
      }`}
    >
      {active ? <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-(--blue)" aria-hidden /> : null}
      <span
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${
          active ? 'text-(--blue)' : 'text-(--ink3)'
        }`}
        aria-hidden
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6} d={item.icon} />
        </svg>
      </span>
      <span className="min-w-0 flex-1 wrap-anywhere">{item.label}</span>
    </Link>
  )
}

function GroupLabel({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pb-1 pt-4 text-[12px] font-semibold text-(--ink3)">{children}</div>
}

export function SettingsChrome({
  panel,
  canAccessCompany,
  canReviewReports,
  canExportData,
  children,
}: {
  panel: SettingsPanel
  canAccessCompany: boolean
  canReviewReports?: boolean
  canExportData?: boolean
  children: ReactNode
}) {
  const personal = PERSONAL_SETTINGS
  const company = canAccessCompany
    ? visibleCompanySettings({ canReviewReports, canExportData })
    : []

  return (
    <SettingsDirtyProvider>
    <SettingsChromeInner panel={panel} personal={personal} company={company}>
      {children}
    </SettingsChromeInner>
    </SettingsDirtyProvider>
  )
}

function SettingsChromeInner({
  panel,
  personal,
  company,
  children,
}: {
  panel: SettingsPanel
  personal: SettingsNavItem[]
  company: SettingsNavItem[]
  children: ReactNode
}) {
  const router = useRouter()
  const requestLeave = useSettingsLeave()

  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <div className="settings-split">
        {/* One column, as on a phone: the page's own Back leads to the same list. Above it, a tap on an item seemed to do nothing. */}
        <nav className="card self-start p-2 max-[760px]:hidden lg:sticky lg:top-[84px]" aria-label="Settings">
          <Link
            href="/dashboard/settings"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
              event.preventDefault()
              requestLeave(() => router.push('/dashboard/settings'))
            }}
            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13.5px] font-semibold text-(--ink) transition hover:bg-(--soft)"
          >
            <svg className="h-4 w-4 text-(--ink3)" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            All settings
          </Link>
          <GroupLabel>Personal</GroupLabel>
          {personal.map((item) => (
            <NavLink key={item.id} item={item} active={item.id === panel} />
          ))}
          {company.length > 0 ? (
            <>
              <GroupLabel>Company-wide</GroupLabel>
              {company.map((item) => (
                <NavLink key={item.id} item={item} active={item.id === panel} />
              ))}
            </>
          ) : null}
        </nav>
        <section className="min-w-0">{children}</section>
      </div>
    </div>
  )
}
