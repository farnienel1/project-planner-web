'use client'

import { useEffect, useEffectEvent } from 'react'
import { consumeCreateQuery } from '@/lib/navigation/createMenu'

/**
 * Opens a screen's create sheet when it was reached from "+ New" (`?new=1`).
 * The query lives in the URL, outside React, so it is read in an effect once `enabled`
 * turns true; `consumeCreateQuery` strips it, so later runs do nothing.
 */
export function useCreateQuery(enabled: boolean, onCreate: () => void): void {
  const open = useEffectEvent(onCreate)
  useEffect(() => {
    if (!enabled) return
    if (consumeCreateQuery()) open()
  }, [enabled])
}
