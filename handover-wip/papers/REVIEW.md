# Independent review brief
You did not write this change. Find what is wrong with it; change nothing in the repo (scratch probes go in the scratchpad, delete after).
Repo: project-planner-web worktree named in your task; the change is uncommitted (`git -C <wt> diff HEAD`, new files via `git status`). Papers (changelog, pr-body, ios-notes, decisions) are in the rel/<letter>/ folder. Read-only: /home/user/project-planner-ios (origin/main), /home/user/farnienel1/project-planner-android. Ask list: rel/asks.md. Settled owner decisions: docs/OWNER_DECISIONS.md, docs/RULEBOOK.md (grep, never print whole).
Context: use Bash only, `cd /tmp` first, `git -C`, sed slices under 200 lines. NEVER use Read/Edit/Glob/Grep tools on the repos; never print packed files, RULEBOOK.md, OWNER_DECISIONS.md or the contract whole. Do not run the full suite, build or emulator (GitHub does). Run only affected tests and your own probes (`npx tsx`).
Check:
1. Web behaviour before = after, except the changes listed in pr-body. Compare the deleted web code with the new rule on odd inputs: null/blank/missing fields, ids in other letter case, former and same-email ids, inactive/ghost/deleted people, other time zones and both clock-change days, half days, bank holidays, unknown words. Any unlisted difference is a finding.
2. No second copy left on web; nobody loses rows, features or saves (guardrail 3); nothing depends on object key order.
3. Money, hours, permissions, saved field names: unchanged unless listed.
4. Plain JSON in and out; both exports (index.ts, bundleEntry.ts); contract samples for each new function; no Intl/toLocale text.
5. Claims in pr-body, changelog and rulebook text are true. iOS file:line references right (spot check 5).
6. Every item the ask list wants is there, or named as left out with a reason.
Report under 500 words: verdict, BLOCKERS, SHOULD FIX, NITS (file:line, the input, what happens, the fix), what you did not check. Say plainly when something is fine.
