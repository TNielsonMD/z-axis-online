# UI rework plan

Based on two reviews of the current site (production build, seeded test progress, desktop 1440 and a throttled 390 px phone):
- **Jury** (blind critic): 6.5 on its strict scale. Its two biggest usability problems are the phone layout and load speed. `.jury/localhost-4400/scorecard.md`
- **Design audit** (web-app profile): 1 critical, 3 major, 7 minor findings. `.jury/design-audit.md`

Both reviews say the look is strong and the structure is the problem.

## Keep list: nothing here changes

- The colours: the section palette, the steel/graphite/violet background ramps, red accents, Day/Night themes.
- Every animation in `DESIGN.md`'s motion table: the scan line and resolve on load, Cipher Reveal heading, key-figure motion (numbers roll up and bars fill; the Instrument Dial gauges were swapped for metric cards with the owner's OK), calendar reference lines and tooltip, today glow frame and ShinyText, the signing moment (spring check, sparks, row sweep, cell flash, section toast), sidebar reorder and sliding highlight, rolling counters, row reveal and pointer light, flood-fill buttons, ⌘K drop and glide, the squishy switch with its circular theme wipe, the Iridescence background, the title flying into the reader.
- The reader and quiz design: book spread, Literata, page colours, page turn, highlights, "Continue where you left off".
- The list rows' content and density on desktop.
- The ⌘K finder.

New pieces (tabs, Today view) reuse these same tokens and motion. Nothing new gets its own visual style.

## The changes

### 0. System pass: React Bits Pro, restyled to this app
The goal is professional *and* creative. React Bits Pro App UI blocks bring the professional structure, Starter components bring the creative moments, and each one is restyled to the site's own colours, type and motion. The rule is **React Bits wherever it fits, never stacked**: one ambient effect per screen and one motion idea per section, following React Bits' own harmonizing rules, so the result doesn't read as a template.

**Setup (once)**
- `REACTBITS_LICENSE_KEY` goes in the worktree's `.env.local`, which git ignores, and nothing else does (no `DATABASE_URL`). The registries in `components.json` are already configured.
- **Style:** App UI blocks in the **Sorbet** style (roomier, warmer, more tactile) across the whole app, never mixed with Default. Keep Inter, not Sorbet's Nunito.
- **Token bridge** in `index.css`:
  - Map the App UI theme variables (`--rb-accent`, base, radius, font) and the shadcn names the marketing blocks use (`background`, `foreground`, `muted-foreground`, `border`, `card`) onto the site's own `--bg`, `--ink`, `--glass*`, section colours and radii. Do it for both Day and Night.
  - Anything installed then comes out in this app's palette before a single edit.
- **Theme adapter:** a small shim so components that read `next-themes` follow the site's own Day/Night switch.
- **The system itself:** one type scale (display, h2, h3, body, meta, label), one spacing rhythm, two radius families (cards and controls), and one button system (primary, secondary, quiet, icon) with hover, pressed, focus and disabled states. These are written as tokens first, then used by every block and by the existing page.

**Where blocks go** (category → job; the exact block is chosen from side-by-side previews, both themes, desktop and phone)

| Job | React Bits source | Notes |
|---|---|---|
| App header: brand, plan tabs, search, sync status, theme | `navbar-*` (desktop), `mobile-*` (phone header and tab bar) | Plan tabs keep the sliding selection. The ⌘K finder and SquishSwitch stay and move into it. |
| Today view layout | `dashboard-*` as the layout reference, `card-*` for each card | Today card, key-figure cards (done: `stat-cards.tsx`), week strip, overdue, continue reading |
| Overdue and continue-reading lists | `list-*` | Rows keep SpringCheck and the signing moment |
| Plan view filters (sections, hide done, expand/collapse) | `filtering-*` | Desktop sidebar stays draggable; phones get the chip row |
| Full calendar on phones (4 weeks, swipe) | `scheduling-*` as reference | The desktop calendar keeps its scan line, reference lines and tooltip |
| First open of a plan (e.g. Physics), sprint reset, plan complete | `onboarding-*`, `app-dialog-*` | Replaces the inline reset confirm |
| Empty, offline, locked and loading states | `empty-state-*` and skeletons | The passcode unlock moves into an `app-dialog-*` |
| Toasts | Keep SwipeToast | Already React Bits; matches the signing moment |
| ⌘K finder | Keep `Find.tsx`, compare with `command-menu-*` | Only switch if a block does more (actions, recent papers) without losing the dim-the-calendar effect |

**Creative moments** (Starter components, one per place, chosen from previews)
- Switching plans: a text or number effect on the plan title and key figures, with the cross-fade kept.
- The week strip: the same scan-and-resolve language as the calendar.
- Finishing a plan or sprint round: one celebratory effect on top of the existing toast.
- An empty plan before day 1: one ambient piece in the empty state, never alongside the Iridescence background in the same view.

**Checks for every block**
- It uses the token bridge, not its own `neutral-*` colours.
- Headings sit on the type scale and never outrank the page H1.
- It respects reduced motion.
- It isn't heavier than it's worth: WebGL pieces are lazy-loaded, and there's one at a time.
- It lives in `components/blocks/` (React Bits' default for blocks) and is edited there like the site's own code.

### 1. Plan tabs instead of the toggle
Today the pill names the *other* plan, and it can only switch between two.
- A segmented control in the header listing every plan: **Core · NIS/RISC · Physics**, with the current one filled, each with its colour dot. The selected fill slides between tabs (motion `layoutId`, like the sidebar's active highlight), and the plans keep their current cross-fade.
- The brand line becomes the app ("ABR Study · exam Jun 2027"). The H1 and tab name the plan, so nothing repeats.
- Built on the physics session's `MODES` / `Book` model, so Physics drops in as just another tab.

**Built.** `components/blocks/segmented.tsx`, styled after App UI `navbar-8` (written here, not installed), used for both the plan tabs and the Today | Plan switch. Each tab shows its progress (`1/156`, `0/13`, `0/40`). On phones the tabs take a full-width row and drop the colour dots to fit.

### 2. Today view and Plan view within each plan
Today everything is one page: 23,900 px on desktop, 49,000 px on a phone.
- **Today** (the default each time you open the app):
  - Today's card, as it is now.
  - **This week**: the 7 days around today as a strip of calendar cells, with the same hover, flash and signing animations.
  - The four key-figure cards.
  - **Overdue**: any unread past days, each with its tick.
  - **Continue reading**: if a paper is half read.
- **Plan**: the full calendar, Sections and the full reading list, unchanged on desktop.
- Switched with a small Today | Plan control under the H1. Routed as `#today` and `#plan`, so Back works and the reader still opens over either view.
- "Jump to today" becomes a quiet floating button that only shows in Plan view when today is off screen.

**Built.** An empty hash is Today; Back from `#plan` returns to it. The week strip is the calendar in a `week` mode, so it keeps the cells' hover, flash and signing animations. Anything that points at a day (a week cell, ⌘K, a calendar cell) opens Plan at that row. Continue reading is the most recently opened unread paper with a saved position, other than today's. Overdue shows four rows and links to Plan for the rest.

### 3. Phone layout
- Today view order: today card first, then the four key-figure cards in one row, then the week strip, then overdue.
- The Day/Night switch moves into the header on phones (same switch, same circular wipe), off the today tick. **Critical fix.**
- Sections becomes a horizontally scrolling chip row (dot, name, count) above the list. Drag-to-reorder stays on desktop.
- The full calendar on phones shows four weeks at a time with ≥24 px cells and swipes between months, instead of 26 tiny columns.
- In Plan view on phones, every section except the current one starts collapsed.
- The ⌘K finder opens full width on phones, so it's no longer clipped.

**Built, with two changes.** The key figures stay a 2 × 2 grid: four in one row leaves each card 75 px wide. The phone calendar shows about ten weeks at a time with 28 px cells and snaps every four weeks: cells four weeks wide would make the grid 540 px tall. It opens on the block that holds today, and the weekday letters stay pinned. Picking a section chip unfolds that section and scrolls the chip into view.

### 4. Small fixes
- **Behind** counts only days before today; today shows as "Due today", not red.
- One Expand/Collapse toggle instead of two buttons. "Hide done" sits with it.
- Weekday labels (M T W T F S S) on the calendar.
- The legend goes. Sections already pairs each colour with its name, and the calendar tooltip names the section.
- The trailing "→" no longer wraps onto its own line.
- The today-card shine runs behind the text, not through it.
- "est." appears once in the footer, not on every row.
- Hover treatments where there are none: the plan tabs, the tick box (a preview fill in the section colour).
- `document.title` per view, e.g. "Today · Core", "Core Elements of Professionalism · Reader".

**Built.** Most of this landed with earlier phases (Behind, the toggle, weekday letters, the arrows, "est.", the tick's hover). This pass:
- The legend keeps only the two marks Sections can't explain: the Sunday stripes and today's ring.
- The "Today" and "Done for today" shine is a light tint of the label's own colour instead of white, so it never blanks a letter.
- Tab titles: "Today · Core · ABR Study", "Plan · Physics · Round 1 · ABR Study", "<title> · Reader · ABR Study".

### 5. Load speed and accessibility (no visual change)
- The H1 renders its real text on first paint and Cipher Reveal scrambles over it. This was the phone's LCP element (4.6 s) and its accessible name was garbled.
- Fixed heights for the key figures and today card on phones (CLS 0.32 → about 0).
- Key figures stop being tab stops; quiz options become a real list; day-number contrast passes 4.5:1.
- Measure the 41 fps scroll on the plan. The likely cause is the WebGL background at full frame rate behind a long page. Fix it only if it shows up on your real devices.

**Built.** Measured on the production build, with the phone throttled (4× CPU, slow 4G):
- **The heading** renders its letters on the first paint; the scramble then runs over them. LCP is now the first paint itself (about 4.5 s throttled), so the rest is bundle size: the main chunk is 643 kB (199 kB gzipped).
- **Layout shift: 0.144 → 0.** The cause wasn't the cards: the fonts loaded only after the bundle, so the heading painted in a fallback font and re-wrapped when Inter Tight arrived. `index.html` now preloads the two Latin font files. Fixed heights weren't needed.
- **Key figures** are no longer tab stops (the metric cards have no focusable parts). Quiz choices are a real `<ol>` inside a `radiogroup`.
- **Day numbers pass 4.5:1** in both themes. Done cells use black or white, whichever reads better on each section colour (lowest 4.53:1). Past unread cells use full ink (Night was 4.4:1, now 5.9:1).
- **Scroll: 60 fps** on the 22,900 px Plan page at 1440 px wide, the same with and without the WebGL background. Nothing to fix; check on your devices.

### 6. Reader touch-ups (optional: the reader is on the keep list)
Functional only, no change to how it looks:
- A visible previous/next page control on phones (the critic found no way to turn pages there except swiping).
- Pages that aren't showing are skipped by Tab.
- Quiz spread: the question set larger, and the category and progress moved to the left page so it isn't 75% empty.

**Built.**
- **Phone page turns:** on touch screens, two arrows sit either side of "Page X of Y" in the footer (36 px targets). Swipes and the page edges still work; desktop is unchanged.
- **Tab:** after every turn, links and buttons on pages that aren't showing leave the Tab order, and come back when their page shows. Scroll mode is untouched.
- **Quiz spread:** the question number and category were already on the left page. At two-page widths, a question without an image is now set about 35% larger, and the progress dots and tally sit at the foot of the question page instead of the footer. Phones keep the footer progress.

## How it gets built

- **Branch:** `ui-rework`, in its own worktree, so the physics session's uncommitted work is untouched. The worktree's dev server has no database, so testing never touches your real progress.
- **Order:**
  1. Phases 4 and 5, plus the theme-switch move. They're small, conflict little with the physics edits, and can start now.
  2. Phase 0, the setup half: the key, the token bridge, the theme adapter, and the type, spacing and button tokens. This mostly adds new files and CSS, so it can also start now. Block previews and choices come at the same time, and you approve the shortlist.
  3. Phases 1–3 restructure `App.tsx`, which the physics session is also rewriting. I'll rebase onto main once physics is committed, then build them from the chosen React Bits blocks on its plan model, so Physics arrives as a real third tab.
  4. Phase 6 only if you want it.
- **Checks:** after each phase I re-run jury with a new blind critic and compare the scores, check the keep list in the browser (every animation still fires, with reduced motion still respected), and test on desktop and a 390 px phone.
