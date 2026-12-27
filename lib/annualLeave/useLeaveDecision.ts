'use client'

import { useCallback, useState } from 'react'
import { reportCaught } from '@/lib/clientErrors/reportCaught'
import { LEAVE_NOT_SAVED_MESSAGE, leaveDecisionErrorText } from '@/lib/stores/holidayStore'

/**
 * For a screen where a manager decides, books, changes or removes leave: `decide` runs one step and keeps the words when
 * it did not work, as My leave does (`leaveDecisionErrorText`, else `LEAVE_NOT_SAVED_MESSAGE`). It never fails itself, so
 * no refused step goes unseen. `clearDecisionError` forgets the words before another window is opened.
 */
export function useLeaveDecision(): {
  decisionError: string | null
  decide: (decision: Promise<void>) => Promise<void>
  clearDecisionError: () => void
} {
  const [decisionError, setDecisionError] = useState<string | null>(null)
  const decide = useCallback((decision: Promise<void>) => {
    setDecisionError(null)
    return decision.catch((error) => {
      const known = leaveDecisionErrorText(error)
      setDecisionError(known ?? LEAVE_NOT_SAVED_MESSAGE)
      if (known === null) reportCaught(error)
    })
  }, [])
  const clearDecisionError = useCallback(() => setDecisionError(null), [])
  return { decisionError, decide, clearDecisionError }
}
