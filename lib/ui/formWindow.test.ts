import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { IosFormModal } from '@/components/ios/primitives'
import { formWindowKey, useFormWindow } from './formWindow.ts'

/** The background of a drawn window, and how often it asked to close. */
function windowOf(saving = false) {
  let closed = 0
  let background: ReturnType<typeof useFormWindow>['background'] | null = null
  renderToStaticMarkup(
    createElement(function Window() {
      background = useFormWindow({ saving, onClose: () => (closed += 1) }).background
      return null
    })
  )
  const grey = {}
  const field = {}
  const event = (target: object) => ({ target, currentTarget: grey }) as never
  return {
    closed: () => closed,
    /** The mouse goes down on one and up on the other; the browser then clicks what holds both. */
    press: (down: 'grey' | 'field', up: 'grey' | 'field') => {
      const on = { grey, field }
      background!.onMouseDown(event(on[down]))
      background!.onMouseUp(event(on[up]))
      background!.onClick(event(down === 'field' && up === 'field' ? field : grey))
    },
  }
}

test('a window closes only on a press that began and ended on the grey around it', () => {
  const window = windowOf()
  window.press('field', 'grey')
  assert.equal(window.closed(), 0, 'text selected past the edge')
  window.press('grey', 'field')
  assert.equal(window.closed(), 0, 'pressed outside, let go inside')
  window.press('field', 'field')
  assert.equal(window.closed(), 0, 'a click inside')
  window.press('grey', 'grey')
  assert.equal(window.closed(), 1, 'a click outside')
})

test('My Schedule: the sheet lets go of the keyboard while "Check these days" is asked', () => {
  const screen = readFileSync('components/schedule/MyScheduleSelfBookingScreen.tsx', 'utf8')
  assert.match(screen, /open: bookSheetDay !== null && leaveGate\.dialog === null,\s+saving: busy \|\| leaveGate\.dialog !== null,/)
})

test('taking or giving back the keyboard never moves what is on the screen', () => {
  const source = readFileSync('lib/ui/formWindow.ts', 'utf8')
  const hook = source.slice(source.indexOf('export function useFocusTrap'))
  assert.equal(hook.match(/\.focus\(/g)?.length, 2)
  assert.equal(hook.match(/\.focus\(\{ preventScroll: true \}\)/g)?.length, 2)
})

test('nothing outside closes a window that is saving', () => {
  const window = windowOf(true)
  window.press('grey', 'grey')
  assert.equal(window.closed(), 0)
})

test('Escape closes the innermost window alone, and a Tab it handled is not handled again', () => {
  const keyed = (key: string, defaultPrevented = false, isComposing = false) => {
    const seen = { stopped: 0, closed: 0, looked: 0 }
    const node = { querySelectorAll: () => ((seen.looked += 1), []) }
    const event = { key, defaultPrevented, isComposing, stopPropagation: () => (seen.stopped += 1), preventDefault: () => undefined }
    formWindowKey(event as never, node as never, () => (seen.closed += 1))
    return seen
  }
  assert.deepEqual(keyed('Escape'), { stopped: 1, closed: 1, looked: 0 })
  // An Escape that ended a word being composed, or closed the browser's own list, is not one for the window.
  assert.deepEqual(keyed('Escape', false, true), { stopped: 0, closed: 0, looked: 0 })
  assert.deepEqual(keyed('Escape', true), { stopped: 0, closed: 0, looked: 0 })
  assert.deepEqual(keyed('Tab', true), { stopped: 0, closed: 0, looked: 0 })
  assert.deepEqual(keyed('a'), { stopped: 0, closed: 0, looked: 0 })
})

test('the form window is announced as the only thing to use while it is open', () => {
  const html = renderToStaticMarkup(createElement(IosFormModal, { title: 'New Client', onCancel: () => undefined } as ComponentProps<typeof IosFormModal>, 'fields'))
  const [, id] = html.match(/role="dialog" aria-modal="true" aria-labelledby="([^"]+)"/) ?? []
  assert.ok(id)
  assert.ok(html.includes(`<h3 id="${id}"`))
})

const files = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    return entry.isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : []
  })

test('no window with something typed in it closes on any click that lands on its background', () => {
  // These hold nothing that is typed: a report, a picture, two short questions and the menu on a phone.
  const nothingTyped = [
    'components/annual-leave/AnnualLeaveReport.tsx',
    'components/developer/DeveloperShell.tsx',
    'components/projects/features/ProjectHealthSafetySection.tsx',
    // Asks where the press began itself.
    'components/projects/features/deadlines/DeadlinePanels.tsx',
    'components/site-audit/SiteAuditScreen.tsx',
    'components/weekly-report/WeeklyReportScreen.tsx',
  ]
  const found = ['components', 'app'].flatMap(files).filter((path) => {
    const source = readFileSync(path, 'utf8')
    return [...source.matchAll(/<div\s+className="fixed inset-0[^"]*"/g)].some((match) =>
      /^[^<]*?onClick=/.test(source.slice(match.index + match[0].length, match.index + match[0].length + 400).split(/>\s*\n/)[0])
    )
  })
  assert.deepEqual(found.sort(), nothingTyped)
})

test('every form window that can say why a save was refused also says when it is saving', () => {
  const forms = ['components', 'app'].flatMap(files).flatMap((path) =>
    readFileSync(path, 'utf8').split('<IosFormModal').slice(1).map((rest) => ({ path, head: rest.slice(0, rest.indexOf('footer=')) })).filter(({ head }) => head.includes('error='))
  )
  assert.ok(forms.length >= 9)
  assert.deepEqual(forms.filter(({ head }) => !head.includes('saving=')).map(({ path }) => path), [])
})
