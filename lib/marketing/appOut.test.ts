import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DownloadPage } from '../../components/marketing/DownloadPage'
import { StoreBadges } from '../../components/marketing/StoreBadge'
import { APP_OUT, type AppStore } from './content'

const switches = APP_OUT as Record<AppStore, boolean>

function shown(out: Record<AppStore, boolean>): { badges: string; download: string } {
  const before = { ...switches }
  Object.assign(switches, out)
  try {
    return {
      badges: renderToStaticMarkup(createElement(StoreBadges)),
      download: renderToStaticMarkup(createElement(DownloadPage)),
    }
  } finally {
    Object.assign(switches, before)
  }
}

const stores = (html: string) => [/apps\.apple\.com/.test(html), /play\.google\.com/.test(html)]

test('before the apps are out no page links to a store or asks somebody to download the app', () => {
  const { badges, download } = shown({ ios: false, android: false })
  assert.equal(badges, '')
  assert.deepEqual(stores(download), [false, false])
  assert.doesNotMatch(download, /Download the app/)
  assert.match(download, /coming soon to the App Store/)
  assert.match(download, /coming soon to Google Play/)
  assert.match(download, /href="\/login"[^>]*>Open web app/)
})

test('each store shows from the day its own app is out', () => {
  const android = shown({ ios: false, android: true })
  assert.deepEqual(stores(android.badges), [false, true])
  assert.match(android.download, /coming soon to the App Store/)
  assert.match(android.download, /from Google Play/)
  assert.match(android.download, /Download the app and sign in/)
  const both = shown({ ios: true, android: true })
  assert.deepEqual(stores(both.badges), [true, true])
  assert.doesNotMatch(both.download, /coming soon/)
})
