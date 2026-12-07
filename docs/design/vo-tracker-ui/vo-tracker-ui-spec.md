# VO tracker: UI spec (web only, UI only)

**Version 1.0, 7 Dec 2026.** This is the source of truth for the restyle. The reference is `vo-tracker-ui-reference.html`. Where the two differ, this spec wins.

---

## 0. Read first

- **This is a UI upgrade to the WEB APP ONLY.** It changes how the VO tracker **looks**, not what it **does**.
- Platform guardrail 7 applies ("UI-only means UI-only"): no change to any model, store, write payload, calculation, permission, route or navigation, proven by tests.
- **The iOS app is not touched.**
- **In scope:**
  - `components/variations/VariationTrackerScreen.tsx`, used by `app/dashboard/projects/[id]/variations/tracker` and `app/dashboard/small-works/[id]/variations/tracker`;
  - the tracker's use of `VariationStatusButtons`, restyled **only inside the tracker** (an opt-in `variant` prop or a tracker-scoped class), so every other screen using it looks exactly as today.
- **Out of scope:**
  - the Variations list and editor;
  - `lib/variations/*` and `lib/canonical`;
  - `variationTrackerDrag.ts`;
  - the Excel export;
  - every message *text*: the wording comes from rulebook functions and stays exactly as it is.

## 1. The UI-only rule

**MAY:**
- Change markup, classNames, CSS and layout.
- Wrap existing elements in new styling.
- Replace decorative glyphs with SVG icons: 📌, ⋮⋮, ↑, ↓, and the 📌 inside the locked banner.
- Add `aria-*` and `title` attributes (accessibility only).
- Reuse `components/ui/page` (`PageBand`, `Chip`, `Note`, `EmptyState`) and the `--pu-*` tokens in `app/pages-ui.css`, adding tokens with **light and dark** values.

**MUST NOT:**
- Change any handler or what it writes:
  - drag and drop (`onDragStart`, `onDragOver`, `onDrop`, `onDragEnd`) and the touch/pen drag (`startPointerDrag`, `rowIdAt`, the edge scroll);
  - `moveBy`, `save`, `patch`, `reopen`, `showLocked`;
  - the status `onChange` (including its confirm);
  - `enableTracker` and `disableTracker` (including the confirm);
  - `setTrackerOrderLock`;
  - `softDeleteVariation` (including the confirm);
  - `createVariation`.
- Change any condition:
  - `allowed`, `showCost`, `canDrag`, `orderLocked`, `draggable` (`trackerRowMovable`), `pinned`;
  - the ↑ ↓ disabled rules;
  - the filter, and the hint-text choice;
  - which message shows and its buttons (Reload, Reopen, OK).
- Change any text, label, `aria-label`, placeholder or confirm wording.
- Remove `data-vo-id` from the row. `rowIdAt` finds rows by `tr[data-vo-id]`.
- Change the full-screen overlay (`fixed inset-0`, its own scroll). The touch drag's edge scroll relies on it.
- Add click targets, new data, counts or calculations.

If a visual change would need any of these, don't make it. Report it as **Decision needed**.

## 2. Look and tokens

Use tokens only, light **and** dark (`prefers-color-scheme` and `[data-theme='dark']`). Text contrast must be at least 4.5:1 in both modes.

| Element | Spec |
|---|---|
| Header | Navy grid band (`--pu-band`, 28px grid, 16px radius), the same as the other restyled pages. Replaces the washed-out `hero data-hue="lib"`. |
| Back link | Ghost button on navy with a back icon. Text "Back to variations" unchanged. |
| Tracker on / Lock order | **Still `<input type="checkbox">`**, drawn as switches with `appearance:none`. On: green for the tracker, amber for the lock. Disabled: 45% opacity. The lock keeps its `title` and gains a lock icon. Same `checked` / `disabled` / `onChange`. |
| Totals | Band figure tiles: Variations, Labour hours, Total cost (only when `showCost`). Same values. |
| Filter + hint | The segmented filter (active = solid ink) and the hint text with an info icon. Same `role="tablist"` / `aria-selected`. |
| Messages | One banner style with an icon: `ok` green, `warn` red, `locked` amber with a pin icon (replaces the 📌 emoji). Same text and the same Reload / Reopen / OK buttons, which now sit on the right. |
| Order-locked notice | Amber banner, same text. |
| Table card | White card, 14px radius, horizontal scroll kept above 1100px. Header row: `--soft` fill, 11px uppercase muted labels. |
| Row | 14px vertical padding, top-aligned, hairline dividers. Hover: `--soft`. Pinned rows: a slight tint. The row being dragged: blue tint and a lift shadow. Other rows during a drag: as today (slightly faded). |
| Move cell | Grip icon (6 dots) in the **same 44 × 44 touch target** with the same pointer handler and `touch-action`. ↑ / ↓ become two small stacked icon buttons with the same `aria-label`s and disabled rules. Pinned: a pin icon button (36px) with the same `title`, `aria-label` and `onClick`. |
| VO cell | Number in bold tabular figures. Renumber preview: the old number struck through and muted, with the new number in an amber pill ("→ VO-002", same text). "was VO-003" muted underneath. |
| Heading and description | The same `InlineText` (full text, grows, no scroll boxes; owner 6 Dec). Heading 14px semibold; description 13px muted, with line breaks kept. Hover shows a hairline; focus shows a blue border and a soft focus ring. |
| Items | Each string from `trackerItemsLines` is shown as its own small chip ("2 materials", "1 file") instead of one string joined with " · ". Same words, no new logic. "No items yet" is one chip. |
| Status | `VariationStatusButtons` in the tracker variant. The selected option is tinted by status (`STATUS_HUE`: Open amber, Submitted green, Closed slate); the others are muted. Same radio-group behaviour, keys and labels. |
| Hours / Cost | Right-aligned, bold, tabular. Header aligned the same way. |
| Dates | Two-column list: labels "Raised" and "Submitted" muted on the left, values on the right, "by {name}" under the raised date. **Same words** as today, laid out. Submitted only under the same condition. |
| Actions | "Edit items" (pencil icon) and "Remove" (bin icon, red). Same link, button, confirm and order. |
| Empty row | "No variations." centred and muted. |
| Add to tracker | Card with the title "Add to tracker" (was bold text), the input (same placeholder and `aria-label`) and the Add button with a plus icon (same disabled rule). |
| How the tracker works | The same six notes, as a numbered list with round number badges. |
| Tracker off / no access | Empty-state cards with an icon. Same headings, text and Back button. |

**Below 1100px: rows become cards, using CSS only on the same `<table>`/`<tr>`/`<td>`.**
- `thead` is hidden.
- Each `tr` becomes a grid:
  1. move · VO · actions
  2. heading and description
  3. status, full width
  4. Hours · Cost, with labels from a `data-label` attribute
  5. dates
- `data-vo-id` stays on the `tr`, so `rowIdAt` and the touch drag keep working. **This must be tested on a touch device or in touch emulation.**

**Nothing may overflow** at 1440, 1280, 1024, 820 or 390px, in light or dark. No horizontal page scroll; the table scrolls inside its card only above 1100px.

## 3. Parity map (Before → After): nothing dropped

| Before | After | Unchanged behaviour |
|---|---|---|
| Not allowed: "VO tracker" card + text + Back to variations | Empty-state card with icon, same text and link | `allowed` (`canUseVariationTracker`) |
| Hero `data-hue="lib"`, back button, Tracker on checkbox, Lock order checkbox (with title) | Navy band, back link, two switches | Confirm on enable; `enableTracker` / `disableTracker`; lock `disabled` rule; `setTrackerOrderLock` |
| "VO tracker" h1 + job name | Same, on the band | `parentDisplayName` |
| Stats: Variations, Labour hours, Total cost | Band figure tiles | `variationListTotals(visible)`; cost only when `showCost` |
| "Tracker is off" card | Empty-state card, same text | `!tracker?.enabled` |
| Order locked banner (name and date) | Amber banner, same text | `orderLocked`, `variationDateText` |
| Filter seg (All / Open / Submitted / Closed) + hint text | Same, restyled, info icon on the hint | `VARIATION_LIST_FILTERS`; hint choice unchanged |
| Locked message: 📌 text + Reload / Reopen / OK | Amber banner with pin icon, same buttons | `message.tone === 'locked'`, `reload`, `reopenId`, `canDrag` |
| ok / warn message text (+ Reload on warn) | Green / red banner, same text and button | `message.tone` |
| Table columns: Move, VO, Heading and description, Status, Hours, Cost (if `showCost`), Dates, Actions | Same columns, same order, same header text | `colgroup` widths may change |
| Row: native drag, touch drag by handle, `data-vo-id`, pinned tint, drag tint and fade | Same handlers and attributes; new tints and shadow | `trackerRowMovable`, `canDrag` |
| 📌 button (pinned) with title and aria-label | Pin icon button, same title, aria-label, onClick and cell `onPointerDown` | `showLocked` |
| ⋮⋮ handle (44px), ↑ ↓ buttons | Grip icon (44px), icon buttons, same aria-labels and disabled rules | `startPointerDrag`, `moveBy` |
| VO number; struck old + "→ new" when it will change; "was …" | Same text; amber pill for the new number | `planById`, `variationPreviousNumbers` |
| InlineText heading (bold, Enter saves) and description (multiline, Esc reverts, grows, ResizeObserver) | Same component and behaviour; new focus and hover look | `patch` |
| Items line "2 materials · 1 file" / "No items yet" | One chip per string | `trackerItemsLines` |
| Status buttons + confirm on Submitted | Tracker variant, tinted by status | `setVariationStatus` |
| Hours, Cost | Right-aligned, bold | `variationTotals`, `formatMoney` |
| Dates: Raised …, by …, Submitted … (only Submitted / Closed) | Two-column list, same words | `variationDateText`, same condition |
| Edit items link, Remove button + confirm | Same, with icons | `softDeleteVariation`, `variationCopyWarning` |
| "No variations." row | Same, centred | `visible.length === 0` |
| Add to tracker form (input, Add) | Card, same input and button | `createVariation`, disabled rule |
| How the tracker works (6 notes) | Numbered list | `NOTES` unchanged |

## 4. Acceptance checklist

1. **Zero behaviour change.** Every control does exactly what it did before: same writes, confirms, messages and disabled states. Check this for an admin, a job manager, and a manager who can't see cost.
2. **Drag and drop works three ways:**
   - mouse drag;
   - touch / pen drag (including the edge scroll);
   - ↑ ↓.

   Check it at desktop width **and** at phone width (card layout). The renumber preview shows while dragging, and the save happens on drop.
3. **Pinned rows** can't move. Pressing a pin shows the locked banner; Reopen shows only when `canDrag`.
4. **Same data written.** The same reorder, status change, inline edit, add and remove, done before and after, writes identical Firestore documents.
5. **No new reads, listeners or calculations.**
6. **Text unchanged.** Every label, message, confirm and `aria-label` is identical (string diff).
7. **No overflow** at 1440, 1280, 1024, 820 and 390px, in light and dark mode.
8. **Contrast** at least 4.5:1 in both modes, including the status tints, chips and band labels.
9. **Keyboard-only:**
   - Tab through the back link, switches, filter, ↑ ↓, the inline fields, the status radio group (arrow keys only move focus, Space/Enter chooses), Edit items, Remove, the add form;
   - the focus ring is visible on every one.
10. **Other screens unchanged.** Every other screen that uses `VariationStatusButtons` looks exactly as before.
