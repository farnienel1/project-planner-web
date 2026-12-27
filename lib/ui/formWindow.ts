'use client'

import { useEffect, useRef, type MouseEvent } from 'react'

/**
 * How a window over the page behaves: focus goes in and stays inside, Escape closes it, focus returns to what opened it,
 * and a press on the grey background closes it only when the mouse went down and up there. Text selected with the mouse
 * past the window's edge is no such press. Visual only: the caller decides what closing does.
 */

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** A key pressed inside the open window `node`. A window inside a window answers first and alone. */
export function formWindowKey(event: KeyboardEvent, node: HTMLElement, onEscape: () => void): void {
  if (event.key === 'Escape') {
    // Meant for something else: letters still being composed, or a list the browser has just closed with it.
    if (event.isComposing || event.defaultPrevented) return
    event.stopPropagation()
    onEscape()
    return
  }
  if (event.key !== 'Tab' || event.defaultPrevented) return
  const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null)
  if (items.length === 0) return
  const firstItem = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (event.shiftKey && (active === firstItem || active === node)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    firstItem.focus()
  }
}

export function useFocusTrap(open: boolean, onEscape: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const escapeRef = useRef(onEscape)
  useEffect(() => {
    escapeRef.current = onEscape
  }, [onEscape])
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const node = ref.current
    const first = node?.querySelector<HTMLElement>('[data-autofocus]') ?? node?.querySelector<HTMLElement>(FOCUSABLE)
    // Never scrolls: a sheet that takes the keys back after a question over it stays where it was read.
    first?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (node) formWindowKey(event, node, () => escapeRef.current())
    }
    node?.addEventListener('keydown', onKey)
    return () => {
      node?.removeEventListener('keydown', onKey)
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true })
    }
  }, [open])
  return ref
}

/**
 * For a window with something typed in it: `windowRef` goes on the window (with `tabIndex={-1}`, so a click on its empty
 * space keeps the keys inside), `background` on the grey around it. While `saving`, Escape and the background do nothing.
 */
export function useFormWindow({ open = true, saving = false, onClose }: { open?: boolean; saving?: boolean; onClose: () => void }) {
  const close = () => {
    if (!saving) onClose()
  }
  const windowRef = useFocusTrap(open, close)
  const pressed = useRef(false)
  return {
    windowRef,
    background: {
      onMouseDown: (event: MouseEvent<HTMLElement>) => {
        pressed.current = event.target === event.currentTarget
      },
      onMouseUp: (event: MouseEvent<HTMLElement>) => {
        if (event.target !== event.currentTarget) pressed.current = false
      },
      onClick: (event: MouseEvent<HTMLElement>) => {
        const closes = pressed.current && event.target === event.currentTarget
        pressed.current = false
        if (closes) close()
      },
    },
  }
}
