# Project Planner web

The canonical rulebook is the single source of business rules for this web app and the iOS app. Both platforms run the same rules from `lib/canonical`, so they read and write the same data and show the same results. Every change follows it.

## The rulebook

`docs/RULEBOOK.md` is the one rulebook for web, iOS and Android (versioned, with a changelog). The code that implements each rule is `lib/canonical`. iOS keeps a byte-identical mirror; never let them drift.

**Two files are not loaded into the chat, on purpose** (owner, 24 Dec). `docs/RULEBOOK.md` and `docs/OWNER_DECISIONS.md` are about 2 MB together, which filled a chat before any work started. They are still binding. Open only the parts you need, every time:

- **Rules.** Before you change or review an area, find its section with `grep -nE '^## |^### [0-9]+\.[0-9]+ ' docs/RULEBOOK.md` and read that section's whole line range (`sed -n '<from>,<to>p'`). Read a long section in several ranges; never cut a section's text. Then search the whole file for the function you will call (`grep -noE '.{0,250}<function>.{0,350}' docs/RULEBOOK.md`), because a rule is often named in more than one section.
- **Owner decisions.** At the start of every chat read `sed -n '1,36p' docs/OWNER_DECISIONS.md` (how the register works and the standing rules). Before you plan, build or ask the owner anything, search it for the area, the screen and the function (`grep -niE '<narrow words>' docs/OWNER_DECISIONS.md | cut -c1-900`; open a row that was cut by its line number, because the status is at the end), and read the newest sections: `grep -n '^## ' docs/OWNER_DECISIONS.md | tail`. A later row can replace an earlier one. Never tell the owner a decision does not exist, and never ask a question again, without this search.
- Never print either file whole, and never add an `@` import of them back.

@AGENTS.md
@docs/agent-rules/canonical-architecture.md
@docs/agent-rules/shared-operational-change.md
@docs/agent-rules/advisor.md
@docs/agent-rules/ios-parity-upgrades.md
@docs/agent-rules/feature-completeness.md
@docs/agent-rules/platform-guardrails.md
@docs/agent-rules/owner-working-style.md

The full boundary, every shared function and the iOS side are described in `docs/CANONICAL_ARCHITECTURE.md`. Read it before changing bookings, warnings, invoicing, labour, organisation context, dates, people, invites, notifications or billing.

Read `docs/agent-rules/ui-touch-up.md` before a visual-only touch-up.

## Always

1. Point to the rulebook. Before writing logic, search `lib/canonical` and call the existing function. Name the canonical function you used in your report.
2. One rulebook. Never add a second calculator, status enum, Deleted-user check or toggle list in a page, store, hook or API route.
3. Shared changes start in `lib/canonical`. Export through `bundleEntry.ts`, add a test in `lib/canonical/canonical.test.ts`, and update `docs/CANONICAL_ARCHITECTURE.md`. The pre-commit hook packs `lib/canonical/dist/canonical-business.js`, and that packed file is what iOS commits as `Project Planner/Canonical/canonical-business.js`. Its sha256 must match on both sides.
4. Platforms disagree: trace the first divergence (database, query, organisation context, business rule, date rule, cache, then UI). Never patch a screen number to match the other platform.
5. After a shared-rule change, give the follow-on prompt for the iOS window from `docs/agent-rules/shared-operational-change.md`, so iOS calls the same function through `CanonicalBusinessEngine`.
6. Any change to `lib/canonical`, `firestore.rules`, `storage.rules`, `firestore.indexes.json` or `docs/RULEBOOK.md` must: update the rule text in `docs/RULEBOOK.md`, bump its `Version:` and add a `### <version> — <date>` changelog entry, run `npm run build:canonical` and `npm run rulebook:handoff`, then paste `docs/ios-handoff/LATEST.md` to the user as the iOS follow-on. The pre-commit hook, CI and the Claude Code Stop hook (`.claude/settings.json` → `scripts/rulebook-sync.mjs claude-stop`) refuse to finish until this is done.
