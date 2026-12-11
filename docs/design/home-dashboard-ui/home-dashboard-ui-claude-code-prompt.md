# Claude Code prompt: Home dashboard "Indigo ops" restyle (WEB APP ONLY, UI ONLY)

> ## THIS IS PURELY A UI CHANGE. NOT A FUNCTION, BUTTON OR FORM CHANGE.
>
> **What you may change:** how the Home dashboard **looks**: colours, spacing, card shapes, layout inside the existing conditions, the donut's styling, tile styling, and light and dark mode.
>
> **What you must not change, at all:**
> - **Functions and data.** Don't change any hook, store, listener, read, calculation, permission or saved setting. Everything above the `return (` in `HomeScreen.tsx` stays exactly as it is: `statTiles`, metrics, `waitingItems`, `teamPanels`, `bannerViewer`, `upNext`, quick action saving. Wrap the existing values in new markup; never edit or move their logic.
> - **Buttons and links.** Every button, link, tile and row keeps its text, `aria-label`, `onClick` / `href` / `router.push` target, and its condition for showing. Don't add, remove, rename, merge or split any.
> - **Forms and controls.** The Who's on today Filter and Sort selects, the quick action Customise / Done, ×, Add and OK, and both dialogs ("Dashboard metrics", "Add quick action") behave exactly as today. Don't touch the dialogs at all.
> - **Text.** Every word stays the same, including "Scanning…", "All clear", "…" and each empty-state sentence.
> - **Shared colours.** Don't change any existing `--dash-*` token value. They are shared with the sidebar and other pages. Add new `--ho-*` tokens scoped to `.dash-home`.
>
> **If you're unsure whether something counts as UI, assume it doesn't.** Leave it exactly as it is and list it as **Decision needed**.
>
> The **iOS app is not touched.** Platform guardrail 7 ("UI-only means UI-only") applies and must be **proven by tests**.

You're working in the **`project-planner-web`** repo. Follow `CLAUDE.md` and everything it loads, especially:
- `docs/agent-rules/owner-working-style.md`: plain English, status line, own branch and PR, independent review before merge;
- `docs/agent-rules/ui-touch-up.md`: tokens only, light and dark.

## Files

Put these in the repo at `docs/design/home-dashboard-ui/` before you start:

1. **`home-dashboard-ui-spec.md`** is the source of truth.
   - §0 and §1 override everything.
   - §3 is the parity map: nothing in the "Before" column may be dropped.
2. **`home-dashboard-ui-reference.html`** is the visual reference. Open it in Chrome.
   - The dashed **"PREVIEW ONLY"** bar switches between:
     - Admin (as today)
     - Admin (busy day): task limit alert, unbooked banner, task rows, Waiting for you, quick actions in Customise mode
     - Manager
     - Operative
     - Loading & errors

     plus Light / Dark. **Do not build the bar.**
   - The sidebar and top bar in it are only context: they stay as they are.
   - The data is for look only.
   - If the HTML and the spec differ, the spec wins.

**What changes:**
- the render part of `components/home/HomeScreen.tsx`;
- the Home cards in `components/home/dashboard/`;
- the outer card only of `SiteMapHomeCard` and `GettingStartedCard`;
- the `.dash-home` styles (in `app/brand-shell.css`, or a new `app/home-ui.css` imported like the other UI packs).

## Non-negotiables

- **Same conditions.** Keep every role and state exactly as today: admin team panels, the manager's standalone banner, the operative's tiles and no Maintenance row, operative mode, onboarding, the task limit alert, and Waiting for you only when it has items.
- **Decorative extras only, and only these:**
  - the header avatar ring, using the same photo or initials the top bar already shows (no new reads, not a link; drop it if it needs any new data);
  - initials circles in Who's on today;
  - legend bars whose widths are the percentages already shown.

  All `aria-hidden`.
- **Light and dark mode both required.** Use the existing theme switch pattern in `brand-shell.css`. Text contrast must be at least 4.5:1 in both modes, including the white text on the warnings gradient and the teal links on white.
- **Nothing may overflow** at 1440, 1280, 1024, 820 or 390px. Follow spec §2 "Responsive".
- **Nothing dropped.** If you find something in code that spec §3 doesn't list, **stop and report it**.

## How to work

### Phase 1: Inspect, then stop. No edits.

1. For every row in spec §3, give the current element, its condition and its handler or link (file and line).
2. List what Home renders for each case:
   - admin;
   - manager with unbooked people;
   - manager with none;
   - operative;
   - admin in operative mode;
   - onboarding on;
   - task limit;
   - Waiting for you items;
   - loading;
   - task load failed.
3. List every other file and page that uses `--dash-*` tokens or `.dash-*` classes, and how you'll keep them unchanged.
4. Say whether the header avatar can use the top bar's existing photo or initials with no new data. If it can't, propose leaving it out.
5. List the files you'll change. They must be presentational only.
6. **Stop and wait for my approval.**

### Phase 2: Build (commit after each step)

1. `--ho-*` tokens, light and dark, scoped to `.dash-home`.
2. Header and the task limit alert.
3. Labour Summary (ring, legend, figures, inline banner) and the standalone banner.
4. Stat strip tiles (warn, All clear, Scanning… looks).
5. Who's on today.
6. Site map outer card and the dark tile filter.
7. Tasks to do and Waiting for you.
8. Quick actions (with Customise mode) and Up next.
9. The Getting started outer card. Responsive rules.

### Phase 3: Verify and report

1. Work through spec §4 item by item, with evidence for each. **Zero behaviour change** comes first; any difference is a failure.
   - Include the line: "No function, button behaviour or form was changed."
   - Back it with the changed-files list, showing only markup, classNames and CSS moved.
2. **Role test:** for admin, manager and operative (and an admin in operative mode), list every card, tile, button and link with its target, before and after. The lists must be identical.
3. **Same figures:** for the same organisation and day, every number on Home is identical before and after.
4. **Customise test:** change the metrics, then remove, add and reorder quick actions. Reload: the saved results are the same as before the change.
5. **No new reads:** the Firestore listener and read counts on Home are the same before and after.
6. **Other pages:** take before and after screenshots of the sidebar, Daily overview, Deadlines and a page using the hours breakdown. They must look identical.
7. **Full suite:** `npm run lint`, `npm test`, `npm run build`, `npm run check:calculators`. All must pass at least as before, with no tests skipped or weakened.
8. **Screenshots** of every reference variant:
   - widths: 1440, 1024 and 390px;
   - **light mode and dark mode**;
   - plus a keyboard-focus screenshot.
9. **PR** from `.github/pull_request_template.md`:
   - 3-factor table (Web: this restyle; iOS: none; Shared rule: none);
   - Screen map rows updated;
   - "Deploy needed: nothing";
   - Not done / follow-ups;
   - What I did NOT check.

   Then the independent review before merge.

Don't claim anything works unless you've tested it.

Begin with Phase 1.
