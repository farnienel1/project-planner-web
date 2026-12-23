# Shared brief for Android launch releases A-D (read fully first)
You build ONE release for Project Planner's shared rulebook. Owner's exact asks for your release are in your prompt. Speed matters: Android waits on this by end of 24 Dec. Never half-ship an item; no test may be removed, skipped or weakened.

## Where
- Your worktree is given in the prompt (base: rulebook 1.147.0, commit 6ea3ad5e). node_modules is symlinked. iPhone (read only): `git -C /home/user/project-planner-ios show 'origin/main:<path>'`. Android (read only): /home/user/farnienel1/project-planner-android. Android prompt file: docs/android-launch/WEB_PROMPT_LAUNCH_21DEC.md in the web repo. Change neither phone repo.
- Three other builders work at once in sibling worktrees on other releases. Touch only what your release needs; in lib/canonical/index.ts and bundleEntry.ts add your exports as one contiguous block near related ones so merges are clean.

## Context hygiene (essential)
Do NOT use Read/Edit/Glob/Grep tools on repo checkouts (each injects ~150k tokens). Bash only: start with `cd /tmp`, absolute paths, `git -C`, subshells, slices < 200 lines. Never print the packed script, docs/RULEBOOK.md, docs/OWNER_DECISIONS.md, bundleEntry or contract JSON whole. Edit with small python/sed scripts.

## Do not
Push, open PRs, write to GitHub, touch production data, Firebase rules, indexes, Cloud Functions, billing, or live services. If an item needs one of those, stop that item and report numbered owner steps. Never bare `git stash`, never `--no-verify`. No mention of model names. Stop only processes you started.

## Version and packing: LEFT TO THE LEAD
Do NOT bump `Version:`, add a `### x.y.z` changelog entry, write docs/ios-handoff files, or commit the packed script. The lead does that when your release is next to merge. The pre-commit hook would refuse a commit without them, so DO NOT COMMIT: leave your work in the working tree (new files `git add -N`). You may build the pack locally to test, then restore the tracked packed files (`git checkout -- lib/canonical/dist functions/canonical-business.js docs/ios-handoff` as applicable, only files you regenerated).
Instead write in /home/user/handover-wip/papers/<X>/ :
- changelog.md: the changelog bullet text (P numbers cited, functions named, what is reused, what behaviour changes), plus a Deploy notes line.
- ios-notes.md: exact iPhone work (file:line, which Swift copy to replace) and Android spots.
- pr-body.md: from .github/pull_request_template.md, must pass `PR_BODY="$(cat f)" node scripts/check-pr-body.mjs --files ...`; final lines `🤖 Generated with [Claude Code](https://claude.com/claude-code)`, blank, `(this chat session URL)`.
- decisions.md: rows for docs/OWNER_DECISIONS.md.
Rulebook SECTION text (not the version header/changelog) you do edit in docs/RULEBOOK.md; also docs/CANONICAL_ARCHITECTURE.md and docs/SCREEN_MAP.md rows where relevant.

## Rules of the work
- ONE RULEBOOK. A moved rule lives only in lib/canonical; web must call it and its own copy is deleted in the same change. Any copy left is named plainly with the reason. Search lib/canonical first; reuse an existing function and say so.
- Behaviour stays exactly as today unless the ask says otherwise. Record golden outputs of the OLD web code before the move and prove equality after (plus a randomised comparison where money, hours, signatures or who-sees-what is involved).
- Plain JSON in and out (no Map/Date/undefined-sensitive output). Days YYYY-MM-DD, moments ISO-8601 UTC or epoch ms, the organisation's zone, never the device's. No rule may depend on object field order (phones keep none). No Intl/toLocale text (use englishText.ts).
- Tests in lib/canonical, and cross-platform contract fixtures for each new function (`npx tsx lib/canonical/crossPlatformContract.samples.ts --write`; leave the contract JSON regenerated in the tree). Include every test the owner listed.
- Where web and iPhone differ: do NOT pick. Record the difference, keep today's behaviour on each, build everything that doesn't depend on the answer.

## FIRST: the questions (within your first few minutes)
Read all your items and both apps' code, then send ONE message with SendMessage to "main" listing every web/iPhone difference or owner choice: what each app does today (file:line), what each choice means for real people in plain English, your recommendation, and what is blocked by it. Also say if an item is already done (1.146.0 and 1.147.0 shipped several) or has a conflict with an existing owner decision (grep docs/OWNER_DECISIONS.md: a settled decision is not a question). Then carry on building without waiting.

## Machine: 4 cores shared by 7 workers
While working run only tests for files you changed. Run the full suite ONCE at the end, under the lock: `flock /tmp/claude-0/locks/heavy.lock <cmd>`. Firestore emulator runs: `flock /tmp/claude-0/locks/emulator.lock <cmd>` (port 8080 is shared). No single command over ~8 minutes; run long ones in background and split independent parts. Known existing failures: weeklyReportExport and variationWorkbook tests and 4 tsc errors (xlsx missing).

## Final report
Functions with input/output shapes; what was reused; every question and its state; call-site table; copies left; behaviour differences with before/after examples; tests run and results; what you did NOT check. If one item is stuck, finish the others so they can ship without it and say exactly which files belong to the stuck one.
