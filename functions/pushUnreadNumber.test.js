'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pushUnreadNumber } = require('./pushUnreadNumber')

test('both phones get the same unread number; the iPhone keeps its sound', () => {
  assert.deepEqual(pushUnreadNumber(3), {
    apns: { payload: { aps: { badge: 3, sound: 'default' } } },
    android: { notification: { notificationCount: 3 } },
  })
})

test('no unread rows: 0 on the iPhone, no number on Android, where 0 would mean one more', () => {
  assert.deepEqual(pushUnreadNumber(0), { apns: { payload: { aps: { badge: 0, sound: 'default' } } } })
})

test('the push sends it', () => {
  const source = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8')
  assert.match(source, /\.\.\.pushUnreadNumber\(badge\),/)
  assert.doesNotMatch(source, /\bapns:/)
})
