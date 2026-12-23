# Release G: state at hand-over (/home/user/wt/g55, not committed)

Based on rulebook 1.147.0 (bad84244). `x.y.z` stands for the release number in the rulebook, architecture row, code comments and these files. 28 changed paths; new files are `git add -N`. The packed files (`lib/canonical/dist`, `functions/canonical-business.js`) are at HEAD: run `node scripts/build-canonical-bundle.mjs` before the canonical tests.

## Review fixes: all done
1. Signed under another id: new `toolboxRowsStillToSign` (`lib/canonical/toolboxTalkSigning.ts`), used by `toolboxTalkReminder`, `toolboxTalkAwaitingCount` (new optional `roster`) and web's "N still to sign" (`hsTalkScreens.tsx`). `toolboxTalksToSign` prefers the signed row; `bannerCount` counts issues with none of mine signed. Web's awaiting count had the same fault: fixed, it passes the roster (`hsTracking.ts`, `ProjectHealthSafetySection.tsx`).
2. Rulebook §39 name order.
3. Overdue: iPhone already uses the organisation calendar (decisions, ios-notes, pr-body).
4. ios-notes: L922 is everyone's count, L1306 and L1891 are the person's.
5. Nits: `talkFileNameHint` wording and odd inputs; iPhone scheduled-talk title change; §13 and `recordsDocuments.ts` `relatedId` case; `noticePersonName` order; web Remind is only on issued talks, so no silent no-op.
6. `leaveRowsForPerson` requests are latest start day first inside the rule (web and iPhone agree). Question (B) in decisions.md was wrong and now asks where declined requests show.

## Checks
- 1,594 pass, 0 fail: lib/canonical, annualLeave, healthSafety, notifications, stores (after a local pack). 40 pass: feedbackSounds call sites.
- tsc: only the known xlsx errors. tscheck-tests.sh: nothing found. eslint, check:calculators and PR body check pass.
- Full suite left to GitHub. No browser, iPhone or Android run.

## Left, as follow-ups (in pr-body.md)
- A person sent one talk under two ids still shows twice in web's Pending list, "1/2 signed", web's own to-sign list and the issue status.
- iPhone Tracking count also counts talks not published yet: keep until the owner answers Q8.
- P470, P471, P473 (owner answers needed), P361, P465: not started.

## Next for the release lead
Set the version, add changelog.md and the deploy line to the rulebook, add decisions.md, pack, hand-off, commit, PR.
