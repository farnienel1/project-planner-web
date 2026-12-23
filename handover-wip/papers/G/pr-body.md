## Summary

Android's next open requests on annual leave lists and toolbox talk signing move into the shared rulebook, so the phones stop working them out themselves: My leave's "Upcoming leave" and "Your requests" and Team's figures (P482, P20), a manager's name on leave notices (P500), what a person is asked to sign (P360) and reminding people who have not signed (P472). Web screens look the same; two notice names that had drifted from owner decisions are corrected, and someone who signed a talk under another of their ids is no longer chased. P470, P471 and P473 are not in this release.

## 3-factor

| | What changes | Files |
|---|---|---|
| Web | No layout changes. **Behaviour change (§1 person ids):** someone who signed a toolbox talk under another id they go by is left out of Remind pending, "N still to sign" and the awaiting count; their unsigned row still shows under Pending. Leave booked for / cancelled for someone: a manager with no name and no email reads "Your manager" on a booking (was "Manager"). "Toolbox talk issued": a sender with no name shows their email (was "Your manager"). Names are first name and surname, else a stored `displayName` or `name`, else the email. Web's own copies of the Team row words, talk titles, awaiting count and reminder are deleted. | `lib/annualLeave/notifyHolidayRequestDecision.ts`, `lib/annualLeave/annualLeavePerson.ts`, `lib/healthSafety/*`, `lib/stores/healthSafetyStore.ts`, `components/annual-leave/OperativeAnnualLeaveCalendar.tsx`, `components/projects/features/ProjectHealthSafetySection.tsx`, `components/projects/features/hsTalkScreens.tsx` |
| iOS | Nothing in this PR. The hand-off names each Swift copy to replace. | `HolidayView.swift`, `OperativeAnnualLeaveViews.swift`, `ProjectHealthSafetyView.swift`, `NotificationService.swift` |
| Shared rule | `leavePhoneLists`, `leavePersonPageLists`, `teamLeaveHero`, `leaveRemainingAfterText`, `annualLeaveTeamPersonRow`, the leave notices by person, `toolboxTalksToSign`, `toolboxScheduledTalks`, `toolboxTalkReminder` and their helpers | `lib/canonical/leaveLists.ts`, `lib/canonical/leaveDecisions.ts`, `lib/canonical/toolboxTalkSigning.ts`, rulebook §9, §13, new §39 |

## Owner decisions

| Date | Decision (row) | Status in this PR |
|---|---|---|
| 21 Dec | P410: a manager with no name reads "Your manager" (booked) / "Manager" (cancelled) | ✓ web and rulebook; iOS in the hand-off |
| 20 Dec | Row 14: a notice about a person with no name shows their email | ✓ web's "toolbox talk issued" now follows it |
| 23 Dec | Fourteen questions logged (status words, one leave layout, who can be sent a talk, reminder words, library order, PDF layout and others) | ✗ waiting for the owner; each app is as it is today |

Judgement calls to confirm: the time on a scheduled talk uses the company's time zone, not the phone's (overdue already does on the iPhone); a joined leave row's button acts on its first booking, as the iPhone does today.

## Call sites

| Path | Rulebook function ✓ / own calculation ✗ (fixed here / follow-up) |
|---|---|
| web `lib/annualLeave/annualLeavePerson.ts` (Team list) | `annualLeaveTeamPersonRow` ✓ (own code deleted) |
| web `lib/annualLeave/notifyHolidayRequestDecision.ts` booked / removed notices | `holidayBookedForYouNotice`, `holidayCancelledByManagerNotice` ✓ (own words deleted) |
| web `lib/annualLeave/notifyHolidayRequestDecision.ts` decision notice | `holidayDecisionNotice` ✓ already (1.131.0). ✗ old helpers `holidayRequestDecisionMessage`, `holidayCancellationDecisionMessage` are used only by tests now; `annualLeaveDecisionDateText` still words the line-manager peer notice; follow-up |
| web `components/annual-leave/PersonalLeave.tsx` (My leave) | `leaveRowsForPerson` ✓ (one row per record until the owner picks one layout) |
| web `lib/healthSafety/hsTracking.ts`, `ProjectHealthSafetySection.tsx` | `toolboxTalkAwaitingCount` (with the roster), `toolboxIssueIsScheduled` ✓ |
| web `components/projects/features/hsTalkScreens.tsx` "N still to sign" | `toolboxRowsStillToSign` ✓ (own count deleted); "1/2 signed" and the Pending list still show every row ✗ follow-up |
| web `lib/healthSafety/mergeToolboxTalks.ts` | `isPlaceholderTalkTitle`, `displayTalkTitle`, `talkFileNameHint` ✓ (own code deleted; a pattern replaces `new URL`, only malformed links read differently, listed in the changelog) |
| web `lib/stores/healthSafetyStore.ts` `remindPending` | `toolboxTalkReminder` ✓ |
| web `lib/healthSafety/toolboxTalkNotices.ts` | `noticePersonName` ✓; the notice's words are ✗ web's own, follow-up with P470 |
| iOS `HolidayView.swift`, `OperativeAnnualLeaveViews.swift`, `ProjectHealthSafetyView.swift`, `ToolboxTalkLibrary.swift`, `NotificationService.swift` | ✗ own Swift; follow-up, line by line in the hand-off |

## Ways in checked

By reading the code, not by running it: Annual leave → Team list and a person's calendar (book, change, remove), Tasks → leave approvals, a job's Health & safety (My toolbox talks, tracking, Remind pending), the job hub's awaiting count.

## Screen map rows updated

My annual leave; Operatives' leave; Job health & safety.

## Deploy needed

Nothing to deploy beyond web hosting: no Firestore rules, Storage rules, indexes or Cloud Functions change.

## minimumIosBuild needed

No. No pay or hours change, and nothing an older iPhone writes is refused.

## Not done / follow-ups

- P470 (issue a talk, talk library, Send to further operatives): needs the owner's answers on who can be sent a talk and on the library.
- P471 (signed toolbox talk PDF): needs the owner's answer on the layout.
- P473 (H&S uploads and quick actions): needs the answers on document category and on the "PDF or Word" words.
- P361 ("Signed by … at" with the time) and P465 (words and timings the iPhone keeps): tidying, left out.
- `holidayRequestDecisionMessage` and `holidayCancellationDecisionMessage` (web) are unused outside tests and can go; `annualLeaveDecisionDateText` still words the peer notice (`holidayDecisionDateText` in the rulebook gives the same text).
- Someone sent a talk under two ids still shows twice in web's Pending / Signed lists and "1/2 signed", an issue stays "awaiting" until both rows are signed (`healthSafetyIssueStatus`), and web's own "to sign" list for the person shows the unsigned row too.
- Web cannot remind for a scheduled talk: the button is only on issued talks (checked in code).
- Web shows no "Overdue", no week chips and no scheduling of talks (iPhone only today); logged as questions.

## What I did NOT check

- No browser run, no iPhone or Android build, no production data. Only the affected tests were run locally; the full suite is left to GitHub.
- The rulebook version, changelog and hand-off files are added by the release lead.
- [Certain] tests compare the moved web code with the old code over thousands of random cases; [Likely] the iPhone-based lists match the iPhone, read from its Swift code, not run side by side.

## Checklist

- [x] Call sites table (both repos), every ✗ fixed or listed as follow-up
- [ ] Every way in opened and matched (list them) — read in code only, not opened
- [x] Web file + iOS file named per rule; iOS hand-off updated if iOS not in this PR
- [x] Decisions table: every owner decision ✓/✗, judgement calls listed
- [x] Not done / follow-ups listed
- [x] What I did NOT check

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/REPLACE_WITH_THIS_CHATS_SESSION_ID
