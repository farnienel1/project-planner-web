'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  dayKeyInOrganizationZone,
  materialCutOffClockMinutes,
  resolveMaterialCutOffClock,
  type MaterialCutOffSettings,
} from '@/lib/canonical'
import { partsInZone } from '@/lib/orgTime/zoneTime'

const CHECK_EVERY_MS = 60_000

/** `read()` now, and again every minute and as soon as the window regains focus or the tab becomes visible again. */
function useKeyOfNow(read: () => string): string {
  const [key, setKey] = useState(read)

  useEffect(() => {
    const check = () => {
      const next = read()
      setKey((current) => (current === next ? current : next))
    }
    const onVisible = () => {
      if (document.visibilityState !== 'hidden') check()
    }
    check()
    const timer = window.setInterval(check, CHECK_EVERY_MS)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [read])

  return key
}

/**
 * Today's organisation day key, kept current while a tab stays open.
 * It moves on within a minute of midnight in the organisation zone, and is re-checked as soon as the window
 * regains focus or the tab becomes visible again (timers are throttled in background tabs). Screens put it in
 * their memo inputs so the warning window, counts and Daily Overview move to the new day without a reload.
 */
export function useOrganizationDayKey(timeZone: string): string {
  return useKeyOfNow(useCallback(() => dayKeyInOrganizationZone(new Date().toISOString(), timeZone), [timeZone]))
}

/** The organisation day, and whether the material order cut-off of that day has come (`resolveMaterialCutOffClock`). */
export function warningClockKey(now: Date, timeZone: string, cutOff: Partial<MaterialCutOffSettings> | null | undefined): string {
  const { h, min } = partsInZone(now, timeZone)
  const cutOffMinutes = materialCutOffClockMinutes(resolveMaterialCutOffClock({ organizationMaterialCutOff: cutOff ?? null }))
  return `${dayKeyInOrganizationZone(now.toISOString(), timeZone)}|${h * 60 + min >= cutOffMinutes ? 'cutOff' : 'day'}`
}

/**
 * The clock of the warning scans (Home's total, Warnings): it moves on at midnight and at the material order cut-off, so
 * "Material order not placed" comes at the cut-off on a page that was opened in the morning.
 */
export function useWarningClockKey(timeZone: string, cutOff: Partial<MaterialCutOffSettings> | null | undefined): string {
  const hour = cutOff?.materialCutOffHour
  const minute = cutOff?.materialCutOffMinute
  return useKeyOfNow(
    useCallback(
      () => warningClockKey(new Date(), timeZone, { materialCutOffHour: hour, materialCutOffMinute: minute }),
      [timeZone, hour, minute]
    )
  )
}
