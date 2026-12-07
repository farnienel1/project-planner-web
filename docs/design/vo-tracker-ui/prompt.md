# Claude Code prompt: VO tracker table restyle (WEB APP ONLY, UI ONLY)

> ## THIS IS PURELY A UI CHANGE. NOT A FUNCTION, BUTTON OR FORM CHANGE.
>
> **What you may change:** how the VO tracker **looks**. That covers colours, spacing, layout, the table's styling, icons in place of the 📌 ⋮⋮ ↑ ↓ glyphs, switches drawn over the existing checkboxes, and light / dark mode.
>
> **What you must not change, at all:**
> - **Functions.** Don't change any function, hook, effect, store, listener, calculation, permission or write. That includes the drag and drop (mouse, touch/pen and edge scroll), ↑ ↓ moves, the renumber save, inline edits, status changes, reopen, the tracker on/off and lock, remove, and add. Wrap them in new markup; never edit or move their logic.
> - **Buttons and links.** Every button and link keeps:
>   - its text and `aria-label`;
>   - its `onClick` or `href`;
>   - its confirm wording;
>   - its disabled rule;
>   - its condition for showing.
>
>   Don't add, remove, rename, merge or split any. Restyling is fine; changing what it does is not.
> - **Forms and fields.** The inline heading and description fields, the status radio group, the two checkboxes and the Add to tracker form keep the same behaviour, keys, placeholders and validation.
> - **Text.** Every message, label, hint and confirm stays word for word. They come from the rulebook.
> - **Data.** Show the same figures, with no new reads or counts.
>
> **If you're unsure whether something counts as UI, assume it doesn't.** Leave it exactly as it is and list it as **Decision needed**.
>
> The **iOS app is not touched.** Platform guardrail 7 ("UI-only means UI-only") applies and must be **proven by tests**.

You're working in the **`project-planner-web`** repo. Follow `CLAUDE.md` and everything it loads, especially:
- `docs/agent-rules/owner-working-style.md`: plain English, status line, own branch and PR, independent review before merge;
- `docs/agent-rules/ui-touch-up.md`: tokens only, light and dark.

## Files

Put these in the repo at `docs/design/vo-tracker-ui/` before you start:

1. **`vo-tracker-ui-spec.md`** is the source of truth.
   - §0 and §1 override everything.
   - §3 is the parity map: nothing in the "Before" column may be dropped.
2. **`vo-tracker-ui-reference.html`** is the visual reference. Open it in Chrome.
   - The dashed **"PREVIEW ONLY"** bar switches between the tracker, a drag in progress with the renumber preview, messages, order locked, filtered, the no-cost view, tracker off, and empty / no access, plus Light / Dark. **Do not build it.**
   - The data and the sample message marked "[Sample wording…]" are for look only.
   - If the HTML and the spec differ, the spec wins.

**What changes:**
- `components/variations/VariationTrackerScreen.tsx`, used by the project and small works tracker pages.
- `VariationStatusButtons` **only inside the tracker**: add an opt-in `variant="tracker"` prop or a tracker-scoped class. Every other screen that uses it must look exactly as before.

Reuse `components/ui/page` and the `--pu-*` tokens in `app/pages-ui.css`. Add tokens there with **light and dark** values. No hard-coded hex colours in components.

## Non-negotiables

- **Keep `data-vo-id` on every `<tr>`.** `rowIdAt` and the touch drag find rows by `tr[data-vo-id]`.
- **Keep the 44 × 44 drag handle** with its `onPointerDown`, `touch-action` and the same rules.
- **Keep the full-screen overlay** (`fixed inset-0`, its own scroll). The edge scroll uses it.
- **Below 1100px, rows become cards with CSS only**, using the same `<table>`/`<tr>`/`<td>`, as spec §2 says. No second list, and no duplicate markup with different handlers.
- **Light and dark mode both required.** Text contrast at least 4.5:1, including the status tints, chips and band labels.
- **Nothing may overflow** at 1440, 1280, 1024, 820 or 390px.
- **Nothing dropped.** If you find something in code that spec §3 doesn't list, **stop and report it**.

## How to work

### Phase 1: Inspect, then stop. No edits.

1. For every row in spec §3, give the current element, its handler or condition, and its line in `VariationTrackerScreen.tsx`.
2. List every other place that uses `VariationStatusButtons`, and how you'll keep them unchanged.
3. List the states the screen renders:
   - not allowed;
   - tracker off;
   - locked;
   - each message tone;
   - filtered;
   - no cost;
   - empty;
   - busy / saving;
   - dragging.

   Also list anything §3 doesn't cover.
4. List the files you'll change. They must be presentational only.
5. **Stop and wait for my approval.**

### Phase 2: Build (commit after each step)

1. Tokens (light and dark) and the `VariationStatusButtons` tracker variant.
2. The band: back link, switches, title, figure tiles.
3. The toolbar (filter and hint) and the banners (ok / warn / locked / order locked).
4. The table: header, rows, move cell, VO cell, text cell, item chips, status, hours/cost, dates, actions, empty row.
5. Card layout below 1100px (CSS only).
6. The Add to tracker card, How the tracker works, and the tracker-off / no-access states.

### Phase 3: Verify and report

1. Work through spec §4 item by item, with evidence for each. **Zero behaviour change** comes first; any difference is a failure.
   - Include the line: "No function, button behaviour or form was changed."
   - Back it with the changed-files list, showing only markup, classNames and CSS moved.
2. **Same writes.** Do the same reorder (drag and ↑ ↓), status change, inline edit, add and remove before and after. The Firestore documents written must be identical.
3. **Drag test at desktop and at phone width:**
   - mouse drag;
   - touch / pen drag in touch emulation, including the edge scroll;
   - ↑ ↓.
4. **Text diff.** Every visible string, `aria-label`, placeholder and confirm is unchanged.
5. **Full suite:** `npm run lint`, `npm test`, `npm run build`, `npm run check:calculators`. All must pass at least as before, with no tests skipped or weakened.
6. **Screenshots** of every state in the reference:
   - widths: 1440, 1024 and 390px;
   - **light mode and dark mode**;
   - plus a keyboard-focus screenshot.
7. **PR** from `.github/pull_request_template.md`:
   - 3-factor table (Web: this restyle; iOS: none; Shared rule: none);
   - Screen map rows updated;
   - "Deploy needed: nothing";
   - Not done / follow-ups;
   - What I did NOT check.

   Then the independent review before merge.

Don't claim anything works unless you've tested it.

Begin with Phase 1.
