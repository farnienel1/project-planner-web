# iPhone and Android work for x.y.z (iOS `origin/main` cd9b924f; paths under `Project Planner/`)

No iPhone behaviour is meant to change except the lines marked CHANGE.

## P482 / P20: My leave and Team
| iPhone Swift today | Call instead |
|---|---|
| `Views/HolidayView.swift:1413` `upcomingLeaveSection` (title L1422; its filter and the joining of days) | `leavePhoneLists({ records, todayDayKey, timeZone, nonWorkingDayKeys, selfBooks }).upcoming`: `title`, `emptyText`, `rows[].title / statusText / tone / action / actionText / waitingText / noteText`; `recordIds` for "Pending sync" |
| `HolidayView.swift:1445` `ownRequestsSection` | `leavePhoneLists(...).requests` |
| `HolidayView.swift:2395-2470` row status words and colour (`statusText` L2447, L2429, L2529) | the row's `statusText`, `tone`, `waitingText` |
| `HolidayView.swift:695` `teamHero`, L741-751 tiles, L1186 `teamLeaveYearLabel`, L1247 `teamDaysBooked` | `teamLeaveHero` (with `teamLeaveSoon`, `annualLeaveBalance`, `leaveYearLabel`) |
| `HolidayView.swift:1383` `remainingAfterNote` | `leaveRemainingAfterText`. CHANGE: a cancellation is `holidayCancellationRequested` (time or person), not the time alone |
| `Views/OperativeAnnualLeaveViews.swift:1113, 1123, 1301` booked / pending / upcoming booked | `leavePersonPageLists` |
| `OperativeAnnualLeaveViews.swift` ~L1800-1880 `candidateRows` names, role hint, trade (`tradeLabel(for:operative:)`, `operativeTradeLabel`, `nameParts`) | `annualLeaveTeamPersonRow({ user, operative })`. Two small text differences: a person with no list row shows their own trade (iPhone "General"); a list row with no email reads "Operative · No email" (iPhone "Operative") |

`records` are the person's own (`leaveRecordsForAccount`) as `parseHolidayDocument` returns them; pass the region's bank holidays. The iPhone's half-day line prints the stored word "FULL DAY"; use `slotText`.

## P500: leave notices
- `Views/OperativeAnnualLeaveViews.swift:1559` and `:1605`, and `Core/NotificationService.swift:1394-1416` `notifyAnnualLeaveBookingConfirmation`: call `holidayBookedForYouNotice({ holidayId, recipientUserId, bookedBy: <the signed-in user>, startDayKey, endDayKey, timeSlot, person })` and write the row it returns. CHANGE (owner 21 Dec): `fullName` is an empty string when no name is saved, so today the message starts " booked your annual leave…".
- The cancelled and decision notices the same way (`manager`, `decidedBy`).
- Recipients: `holidayDecisionRecipients(person, actor, roster)` with the loaded roster; an empty list means write nothing.

## P360: what a person signs (`Views/ProjectHealthSafetyView.swift`)
| iPhone Swift today | Call instead |
|---|---|
| L407 `isIssueScheduled`, L418 `visibleIssues` | `toolboxIssueIsScheduled(issue, nowMs)` |
| L412 `scheduledIssues`, L2469 `HSScheduledTalksView` | `toolboxScheduledTalks`. CHANGE: the time (L2503, L2571) is in the organisation's zone, "Scheduled for 17 Dec 2026, 08:00", not the phone's zone and format. CHANGE: the title is `toolboxIssueTitle` (RAMS, then library title); today it is `talksById[...]?.title ?? "Toolbox talk"`, so a RAMS or a code-named talk reads better |
| L647 `trackingSignOffTotals` | `toolboxTalkSignOffTotals` |
| L653 `issueDisplayTitle`; `ToolboxTalkLibrary.swift:13` `isPlaceholderTitle`, L84 `resolvedTitle`, L318 `fileNameHint` | `toolboxIssueTitle`, `isPlaceholderTalkTitle`, `displayTalkTitle`, `talkFileNameHint` |
| L1306 `pendingMine` (the person's Toolbox tab), L1891 `pendingCount` (their banner) | `toolboxTalksToSign(...).bannerCount` / `bannerText`. CHANGE: a talk signed under another of their ids is not counted, and one talk sent to two of their ids counts once |
| L922 `pendingSignatureCount` (everyone's: the manager's Tracking tab L1298 and "Awaiting signatures" tile L1539) | `toolboxTalkAwaitingCount({ issues, signatures, nowMs, roster })`, never `bannerCount`. It leaves out talks not published yet, which the iPhone counts today: keep today's figure until the owner answers Q8 |
| L1381 `isIssueOverdue` (already the organisation's calendar) | `toolboxIssueIsOverdue`: no change |
| L1390 `myAssignedIssueEntries`, L1580 `assignedTalkCard` | `toolboxTalksToSign(...).assigned` |
| L1912 `operativeToolboxList` and its week chips | `toolboxTalksToSign(...).weeks`, `weekDayKey`, `rows` |
| `HSComponents.swift:459, 478` status words; `HealthSafetyModels.swift:131` `tradeLabel` | `TOOLBOX_SIGN_STATE_LABELS`, `toolboxTalkTradeText` |

Every date goes in as epoch milliseconds: `weekCommencingMs`, `issuedAtMs`, `publishAtMs`. `personIds` is every id the person goes by (`personIdSet`). `libraryTalks` is the built-in library, for titles only.

## P472: Remind (`ProjectHealthSafetyView.swift:325-400` `sendReminder`)
`toolboxTalkReminder({ issue, signatures, talkTitle: toolboxReminderTalkTitle(...), sender, roster, jobId, jobCollection, nowMs })` in one update: each `signatureWrites[]` is `fieldPath` = `value` plus an `arrayUnion` of `arrayRow` onto `signatures`, with `reminderSentAt` written as a Timestamp; then one inbox row per `notices[]`. Leave `words` out: the phone's words. CHANGE: someone who signed under another of their ids is no longer reminded, so `pendingUserIds` can be empty while an unsigned row is left; the screen's "No pending recipients to remind." covers that.

`notifyToolboxTalkIssued` already names the sender with `noticePersonName` (`noticeName`, L1044 and L1319): nothing to do.

## Android
- `core/data/.../AnnualLeaveData.kt:194` and My leave: `leavePhoneLists`, `teamLeaveHero`, `leaveRemainingAfterText`, `leavePersonPageLists`, `annualLeaveTeamPersonRow` (known issues 14, 383).
- Leave booked for someone (#310): `holidayBookedForYouNotice` with `bookedBy`; pass the loaded roster to `holidayDecisionRecipients`.
- `ToolboxSignScreens.kt`, `HealthSafetyHub.kt`, `HealthSafetyTracking.kt`, `ToolboxSigner.kt`: `toolboxTalksToSign`, `toolboxScheduledTalks`, `toolboxTalkSignOffTotals`, `toolboxTalkReminder` (#260, #370, #371).
- Still to come: P470, P471, P473 (#371 signed PDF, #372 library, #374).
