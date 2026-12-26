'use strict'

/**
 * The unread number of a push (rulebook §13), the same on both phones: the iPhone's app icon, and Android's notification
 * (`notification_count`), which the phone's launcher shows on or beside the icon. `count` is `unreadNotificationBadgeCount`.
 * Android gets no number for a count of 0: Firebase reads 0 as "add one".
 */
function pushUnreadNumber(count) {
  return {
    apns: { payload: { aps: { badge: count, sound: 'default' } } },
    ...(count > 0 ? { android: { notification: { notificationCount: count } } } : {}),
  }
}

module.exports = { pushUnreadNumber }
