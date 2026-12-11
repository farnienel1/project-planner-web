# Home dashboard: "Indigo ops" UI spec (web only, UI only)

**Version 1.0, 11 Dec 2026.** This is the source of truth for the restyle. The reference is `home-dashboard-ui-reference.html`. Where the two differ, this spec wins.

---

## 0. Read first

- **This is a UI upgrade to the WEB APP ONLY.** The Home dashboard changes how it **looks**, not what it **does**.
- Platform guardrail 7 applies ("UI-only means UI-only"): no change to any model, store, read, listener, write, calculation, permission, route or navigation. It is proven by tests.
- **The iOS app is not touched.**

**In scope (presentational markup and CSS only):**
- the **render** part of `components/home/HomeScreen.tsx`: JSX, class names, wrapper elements and their order inside each existing condition;
- `components/home/dashboard/`:
  - `HomeHeader`, `HomeStatStrip`, `LabourSummaryCard`, `UnbookedBanner`, `WhosOnTodayCard`, `TasksToDoCard`, `WaitingForYouCard`, `QuickActionsCard`, `UpNextCard`;
  - the **outer card only** of `SiteMapHomeCard` and `GettingStartedCard`;
- the `.dash-home …` rules in `app/brand-shell.css`, or a new `app/home-ui.css` imported the same way the other UI packs are.

**Out of scope (do not touch):**
- everything above the render in `HomeScreen.tsx`: hooks, stores, `statTiles`, `metricRoute`, `waitingItems`, `bannerViewer`, `teamPanels`, `upNext`, `quickActions`, `persistActions`, metrics saving;
- `whosOnRows.ts`, `QuickActionIcon` (the icons themselves);
- the map's internals: markers, popups, data, the tile source;
- the two `IosModal` dialogs ("Dashboard metrics", "Add quick action") and `IosModal` itself;
- **the sidebar and the top bar.** They use the shared `--dash-side*` tokens and appear on every page;
- every `lib/` file, `lib/canonical`, rules, and iOS.

## 1. The UI-only rule

**MAY:**
- Change markup structure, class names, CSS and layout **inside** the existing conditions.
- Reorder elements **within a card**: for example, Labour Summary's three figures move below the ring.
- Add purely decorative, `aria-hidden` elements:
  1. the header avatar ring, **only** if it shows the same profile photo or initials the top bar already shows. If that needs any new data or read, leave it out;
  2. initials circles in Who's on today, built from the row's name;
  3. the legend progress bars, whose widths are the **same percentages the legend already shows**.
- Add `aria-*` attributes. Add tokens.

**MUST NOT:**
- Change any condition that decides what shows: `admin`, `teamPanels`, `operative`, `showDaily`, `showWeekly`, `showBook`, `bannerViewer`, `canViewSiteMap`, `onboarding`, `taskLimitProjects`, `waitingItems.length`, `seeWarnings`, `showMaintenance`, the metric choice.
- Change any `onClick`, `href`, `router.push` target, `onChange`, select option, value, label or text. That includes "Scanning…", "All clear", "Active warnings" / "Warnings", the loading "…", and every empty-state sentence.
- Change the number of cards, tiles or quick actions shown.
- Add click targets. The decorative avatar is not a link.
- Add data, reads, listeners or calculations.
- **Change existing `--dash-*` token values.** They are shared with the sidebar, `hours-breakdown.css`, `deadlines-ui.css` and others. Add new `--ho-*` tokens scoped to `.dash-home`.

If a visual change would need any of these, don't make it. Report it as **Decision needed**.

## 2. Look and tokens

**New tokens on `.dash-home`, with light and dark values.** Use the existing theme switch pattern in `brand-shell.css`: `@media (prefers-color-scheme: dark) :root:not([data-theme='light'])` and `:root[data-theme='dark']`. Starting values (from the reference; adjust only to pass contrast):

| Token | Light | Dark |
|---|---|---|
| `--ho-page` | `#EEF0FA` | `#262A57` |
| `--ho-card` / border | `#FFFFFF` / `#E6E8F4` | `#30346B` / white 5% |
| `--ho-ink` / `--ho-ink2` / `--ho-muted` | `#1A1D45` / `#3A3F6E` / `#5F6590` | `#F3F4FF` / `#D0D4F2` / `#A4AAD9` |
| `--ho-teal` (booked, accent) | `#14B89A` (links `#0B7F6C`) | `#3EE0C2` |
| `--ho-pink` (unbooked, warnings) | `#E0306E` | `#FF5C93` |
| `--ho-amber` (annual leave, Soon) | `#F08A1C` | `#FFA94D` |
| `--ho-blue` (Booked tag, day boxes) | `#4A5BF0` | `#7C8BFF` |
| `--ho-primary` (Book labour) | `#1A1D45` on white text | `#3EE0C2` on `#0F1440` text |
| `--ho-tile` (quick actions, task tiles) | `#F6F7FD` | `#363B78` |
| warnings gradient | `#E0306E → #FF6A4A` | `#FF4F8B → #FF7A59` |
| tag pairs | blue / teal / amber / grey / red tints | the matching dark tints in the reference |

**Contrast:** text at least 4.5:1 in both modes, including muted text, tags, the white text on the warnings gradient, and the teal links on white.

### The look, card by card

- **Cards:** 22px radius, soft shadow, no hard border in dark. Card titles are **centred**, apart from Site map, whose title is left with the legend and link on the right.
- **Header:**
  - the decorative avatar ring (blue → teal), then "Hi, …", then the date and subtitle line;
  - buttons on the right, 12px radius;
  - Book labour uses `--ho-primary`.
- **Labour Summary:**
  - a large ring, 190px, stroke 18, rounded caps, with a small gap between segments: teal = booked, pink = unbooked, amber = on leave;
  - the total sits in the middle with "today" under it;
  - the legend below: one row per category with its value and %, plus a thin bar showing that %;
  - then the three figures (Active projects / Hours booked / Overtime label) in a 3-column band with dividers;
  - the non-standalone `UnbookedBanner` sits inside the card as a pink-tinted strip with its "Book labour" link.
- **Stat strip:**
  - each tile is its own small card: icon chip, big value, label;
  - a **warnings tile whose value is a number above 0** (the existing `warn` case) uses the pink gradient with white text and the triangle icon;
  - "All clear" shows in teal; "Scanning…" and "…" in muted text.
- **Who's on today:**
  - title, Filter select, Sort select and "View all" on one wrapping line;
  - table header in small uppercase muted text; rows with an initials circle and a bold name;
  - type tags in tinted pills (Booked blue, Subcontractor teal, and the other existing tones);
  - Hours bold;
  - Booking and Time may wrap; Type and Hours never wrap;
  - keeps `max-height: 420px` with its own scroll.
- **Site map:**
  - same legend, "Open full map", "Show completed jobs" and caption;
  - the map in a rounded inner box;
  - **dark mode only:** a CSS filter on `.dash-home .leaflet-tile-pane` dims the tiles (see reference). Markers are unchanged.
- **Tasks to do:** task rows as soft tiles with the icon chip, title, subtitle and status tag (In Progress blue, others grey); "N more on the Tasks page" and "… pending in total" unchanged.
- **Waiting for you:** rows as soft tiles; the count as a pink-tinted round badge.
- **Quick actions:**
  - an auto-fill grid with a minimum width of 172px (labels never truncate on desktop);
  - each item is a soft tile with an icon chip;
  - **Customise mode:** a round pink × on each tile's corner (same button and `aria-label`), a dashed "Add" tile, and the hint as a soft strip with the "OK" button.
- **Up next:** day boxes (FRI / MON) as rounded tinted squares; Maintenance with the grey box and the amber "Soon" tag.
- **Task limit alert:** the pink gradient banner, white text, same wording.
- **Getting started:** only its outer card takes the new radius, shadow and colours; its inside is unchanged.

### Responsive: nothing may overflow at 1440, 1280, 1024, 820 or 390px, light and dark

| Width | Layout |
|---|---|
| ≥ 1240px | Labour Summary \| (stat strip + Who's on today); Tasks \| Waiting for you; Quick actions \| Up next |
| < 1240px | Each row stacks to one column |
| < 760px | Stat strip in 2 columns; quick actions in 2 columns; the header buttons wrap to full width; Who's on today scrolls inside its card |
| Always | No horizontal page scroll |

## 3. Parity map (Before → After): nothing dropped

| Before | After | Unchanged |
|---|---|---|
| `HomeHeader`: greeting, date line, subtitle, Customise (admin, aria-label), Daily overview, Weekly report, Book labour | Same text and buttons, new look, decorative avatar | `onCustomise`, `onDailyOverview`, `onWeeklyReport`, `onBookLabour` and their conditions |
| `GettingStartedCard` (when `onboarding`) | New outer card only | everything inside |
| Task limit alert (admin, `taskLimitProjects`), up to 3 lines + "And N more…" | Gradient banner, same text | `role="alert"` |
| Team row (`teamPanels`): `LabourSummaryCard` + (`HomeStatStrip`, `WhosOnTodayCard`) | Same row and order | `teamPanels` |
| Non-team: `HomeStatStrip` + `UnbookedBanner` standalone | Same order; the banner as its own card | `!teamPanels` |
| Labour: "Labour Summary · Today"; Active projects / Hours booked / overtime label; donut (role="img" + aria-label); total + "today"; legend Booked / Unbooked / On annual leave with value and %; loading "…" | Same content; figures moved below the legend; bars added (decorative) | `counts`, `percent()`, labels |
| `HomeStatStrip`: every tile's label, value and `onClick`; warn style when a number above 0 | Tile cards, gradient warn tile | `statTiles` |
| `WhosOnTodayCard`: title, Filter (All + kinds), Sort (As Daily overview / Name / Type), View all, "Loading today…", "Nobody in this filter today.", "Nobody is on Daily overview today.", columns User / Booking / Type / Hours / Time | Same, new look | filter and sort state, `whosOnRows` |
| `SiteMapHomeCard` (admin + `canViewSiteMap`) | New outer card; dark tile filter | map behaviour |
| `TasksToDoCard`: "Tasks to do N", View all, failed + Retry, "Loading tasks…", "Nothing to do.", rows (link or not), "N more on the Tasks page", "… pending in total" | Same, new look | `rows`, `failed.onRetry` |
| `WaitingForYouCard` (only when there are items): label, detail, count, link | Same, new look | `waitingItems` |
| `QuickActionsCard`: Customise/Done (`aria-pressed`), hint + OK, items, × remove (`aria-label`), Add | Same, new look | `onToggleCustomise`, `onDismissHint`, `onRemove`, `onAdd` |
| `UpNextCard`: See all, day rows (links), "No upcoming bookings on your schedule.", Maintenance + Soon (not for operatives) | Same, new look | `sections`, `showMaintenance` |
| Dashboard metrics and Add quick action dialogs | **Unchanged** | everything |

## 4. Acceptance checklist

1. **Zero behaviour change** for:
   - admin;
   - manager (with and without people to book);
   - operative;
   - an admin in operative mode;
   - the platform owner, if Home differs for them.

   Same cards, tiles, buttons, links and conditions, and every control does exactly what it did.
2. **Same figures.** Labour counts, %, hours, overtime label, stat tile values, warnings value, tasks, waiting counts and Up next rows are identical before and after for the same organisation and day.
3. **No new reads, listeners or calculations.** Compare the Firestore listener count on Home before and after.
4. **Customise still works:**
   - the metrics dialog changes the stat strip as before;
   - quick actions remove, add, the hint OK, and the order are saved as before.
5. **Who's on today** filter and sort give the same rows as before.
6. **Text diff:** every visible string and `aria-label` is identical, apart from nothing.
7. **No overflow** at 1440, 1280, 1024, 820 and 390px, in light and dark mode.
8. **Contrast** at least 4.5:1 in both modes.
9. **Keyboard:** header buttons, stat tiles, selects, View all, task and waiting rows, quick actions (and ×, Add, OK), Up next rows. The focus ring is visible on all of them.
10. **Other pages unchanged.** The sidebar, top bar, Daily overview, Deadlines, the hours breakdown and every page using `--dash-*` look exactly as before.
