'use client'

import { useEffect, useRef, type RefObject } from 'react'

/** Whether the page a save was started on is still open, so a slow save never pulls the person back from another page. */
export function usePageOpen(): RefObject<boolean> {
  const pageOpen = useRef(true)
  useEffect(() => {
    pageOpen.current = true
    return () => {
      pageOpen.current = false
    }
  }, [])
  return pageOpen
}
