# Addendum to BRIEF.md for later releases (E onwards)
- Base is current main (rulebook 1.147.0). Your worktree and output folder are in your prompt.
- The owner is OUT for about half a day: questions cannot be answered now. Send "main" ONE message listing them, then build everything that does not depend on an answer and leave each app's behaviour as it is today where one is needed.
- Each item's text: Android's `docs/reports/WEB_ASKS_FOR_LAUNCH.md` names a file per P number; read with `git -C /home/user/farnienel1/project-planner-android show origin/main:<file>`; where it says "write it from the known issue", use docs/ANDROID_KNOWN_ISSUES.md, docs/ANDROID_PARITY_CHECKLIST.md and docs/rows/*.md. If a file is only on an open PR branch use `git log --all -- <file>`. WEB_PROMPT_LAUNCH_21DEC.md is in the web repo's docs/android-launch.
- For each: first search lib/canonical, it may already exist (say so with the function name, no duplicate). Some are app plumbing, iPhone-only, or numbers/words a phone may keep: say so plainly instead of inventing a shared rule. Prefer small packed exports of what web already does; move, don't rewrite.
- No security rule, index, Cloud Function, billing or live-setting changes: stop that item and report numbered owner steps.
- Never half-ship an item. If one is too big, finish the others and hand it back clearly described.
- Do not commit, bump the version or write hand-off files. The machine is busy (4 cores, high load): only affected tests while working, the full suite once at the end under the lock. End with the final report BRIEF.md asks for.

## Speed change (23 Dec 14:15, applies from now)
- Do NOT run the full test suite or `npm test` locally any more. GitHub runs every test on the pull request. Run only: test files you changed or that import what you changed, `npx tsc --noEmit`, eslint on changed files, check-second-calculators, the PR body check. Full rules suite: only the security release.
- Use heavy.lock only for things over a minute; packing takes 4 seconds and needs no lock.
- Say in the report "full suite: left to GitHub".
- Give changelog/notes/decisions with `x.y.z`; name the CANONICAL_ARCHITECTURE row "Rulebook x.y.z".
- Moved, renamed or deleted an export? Also run `/home/user/handover-wip/scripts/tscheck-tests.sh <worktree>`: it finds emulator tests in tests/ that import something that no longer exists (tsc and the affected tests miss them).
