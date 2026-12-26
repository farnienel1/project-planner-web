'use client'

import { useCallback, useState } from 'react'
import { leaveDecisionErrorText } from '@/lib/stores/holidayStore'

/**
 * For a screen where leave is approved or declined: `decide` runs one decision and keeps the words when somebody else
 * decided first or there is no connection (`leaveDecisionErrorText`). Any other error goes where it went before.
 */
export function useLeaveDecision(): { decisionError: string | null; decide: (decision: Promise<void>) => Promise<void> } {
  const [decisionError, setDecisionError] = useState<string | null>(null)
  const decide = useCallback((decision: Promise<void>) => {
    setDecisionError(null)
    return decision.catch((error) => {
      const words = leaveDecisionErrorText(error)
      if (!words) throw error
      setDecisionError(words)
    })
  }, [])
  return { decisionError, decide }
}
