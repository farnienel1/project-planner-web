# Android prompt: "Booking cancelled" notice (rulebook 1.138.1, 22 Dec 2026)

For the owner (not part of the paste):
1. Wait until web says rulebook 1.138.1 is merged.
2. Paste the block below into the Android chat (`project-planner-android`).
3. The push only starts after you redeploy the push function (command in the web PR). Until then the notice shows in the app with no push.

```text
Task: add the "Booking cancelled" notice to Android. Rulebook 1.138.1 (merged on web main).

OWNER'S REQUEST (22 Dec, verbatim)
"if a user's booking is cancelled then the person who booked that user in, the manager of that project or small works
all get a notification to say 'user's name has cancelled the booking for 'job name and day of booking'. please action
this, add it to the notifications page to be turned off, but on by default"

CONTEXT
- There is no Cancel action: bookings are Book / Edit / Delete. "Cancelled" = a live booking was deleted.
- Take rulebook 1.138.1 first (script, manifest, contract). Read docs/RULEBOOK.md §13 "Booking cancelled" and §1
  "Who booked it, by account". Kotlin decides nothing: who is told, the words and the row id come from RulebookEngine.
- If the rulebook gives no answer, write no notice. The delete itself must never wait for it or fail because of it.

1. WRITE THE NOTICE after a confirmed delete
   Call bookingCancelledNotices({
     booking: { id, collection: 'bookings' | 'managerSiteBookings', personId, dayKey: 'YYYY-MM-DD', status, bookedBy,
                bookedByUserId, locationType, customLocationName },
     job:     { id, jobNumber, siteName, collection: 'projects' | 'smallWorks', managerIds, managerId, managerUserIds }
              or null when the booking is not on a job,
     actor:   the signed-in person's roster row,
     roster:  every users document of the organisation (id, email, firstName, surname, isActive, passwordSet, role, ghost,
              formerUserIds, sameEmailUserIds), not one per email,
     operatives: every row (id, email, linkedUserId, firstName, lastName, isActive),
     managers: every row (id, email),
     todayDayKey: today in the organisation's time zone,
     alreadyNotifiedUserIds: only where step 2 says so })
   -> [{ recipientUserId, id, type: 'booking_cancelled', title, message, dayKey, relatedId, catalogue }]
   personId is the stored operativeId (labour) or userId (manager schedule), exactly as stored.
   Read the booking and its job BEFORE the delete. If the roster, operatives or managers are not loaded on that screen,
   load them after the delete; a list that fails to load is passed empty, never waited for by the delete.
   Write each row at organizations/{orgId}/notifications/{id} with notificationCreateDocument(input, stored):
     input  = { id: row.id, type: row.type, title, message, userId: row.recipientUserId, organizationId,
                actorUserId: the signed-in uid, relatedId, dayKey, catalogue }
     stored = a second argument, a string: what reading that document id gave.
              'missing' (read, not there) -> it writes; 'exists' -> refused (already_stored), write nothing;
              'unreadable' (read refused, offline or failed) -> it writes. Another person's row cannot be read under the
              rules, so 'unreadable' is the usual answer. A repeat write is refused by the rules: ignore that refusal.
   Any member may create the row.

2. WHERE
   Yes: deleting a labour or manager schedule booking on any screen; each booking a Replace removes; the line manager's
        ✕ on a timesheet under review; an overtime Return that deletes a booking (alreadyNotifiedUserIds = the person whose
        request it was); a direct overtime delete (alreadyNotifiedUserIds = everyone "Hours changed" went to).
   No:  moving a booking between the two collections; bookings removed with a deleted person or job; a reviewer's undo;
        subcontractor bookings; a booking that was already gone; a refused delete.

3. OFFLINE
   A queued delete or Replace writes nothing when it is queued. When the replay is applied (offlineDeleteReplayDecision
   'apply', offlineReplaceReplayDecision 'apply') write the notice from the live booking the replay read. Any other
   decision, or an undo before sync, writes nothing.

4. bookedByUserId ON NEW BOOKINGS
   Pass bookedByUserId = the signed-in Firebase Auth uid to bookingCreateDocument and managerSiteBookingCreateDocument.
   Keep bookedBy as it is. Never send it on an edit. A move between collections passes the original's (none if none).

5. THE TOGGLE
   My notifications shows it by itself if the screen is drawn from visibleNotificationPreferenceKeys and
   notificationPreferenceCopy: "Booking cancelled", admins and managers only. Stored as
   users/{uid}.notificationPreferences.bookingCancelled with a dotted partial update; missing = on. Off stops the push
   only; the inbox row always shows.

6. RECEIVING IT
   Push type 'booking_cancelled', on the same Android notification channel as 'booking_created'. Tapping it, and the
   inbox row, open notificationDestination(row), the same place as booking_created (the job, or the booking day).

DO NOT change Firebase rules, indexes, functions or production data. Do not change web or iOS.

DONE WHEN
- [ ] Rulebook 1.138.1 taken; every bookingCancelledNotices fixture in ruleCalls passes in the Android contract test
- [ ] Every "Yes" delete in step 2 writes the rows after the server confirms, every "No" writes none (list them)
- [ ] Offline delete and Replace: rows after 'apply' only, one test each
- [ ] New labour and manager schedule bookings store bookedByUserId; an edit does not send it
- [ ] The toggle shows for a manager and not for an operative; preferences without the key read as on
- [ ] Inbox row and push open the right place
- [ ] PR body has the 4-factor table (Web / iOS / Android / Shared rule) and what was not checked
```
