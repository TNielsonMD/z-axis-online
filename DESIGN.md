# Design notes

## Concept

```
Idea:        The plan is a radiology worklist: every article is a study you read and sign off.
Metaphor:    A PACS reading room: scout scans, window/level, reference lines, sign-off.
Signature:   Signing a study. The check springs in, sparks fly, a scan line sweeps the row,
             the calendar cell flashes white and its colour develops, the key figures roll and their bars fill, and
             finishing a section brings up a toast and a glow around the section.
Emotion:     Calm, exact, a small reward every day.
Motion verb: Scan, then settle. A line of light passes, things resolve behind it and land on a spring.
Screenshot:  The calendar with a day hovered: its weekday row and week column lit like PACS
             reference lines, a tooltip naming the article.
```

## Where the motion lives

| Moment | What happens | Built with |
| --- | --- | --- |
| Load | A red scan line sweeps the calendar; cells resolve behind it from overexposed white | CSS (`.scan`, `@keyframes resolve`) |
| Heading | Decodes out of scrambled characters; letters near the pointer scramble again | Cipher Reveal (Pro) |
| Key figures | Four metric cards rise in; numbers roll up and the bars fill (the read bar in section colours); a tick springs them on; click to replay | Card 6 (Pro App UI, Sorbet, restyled), Counter (free) |
| Calendar hover | Reference lines across row and column, cell lifts, tooltip with the article | WarmTooltip (free) + CSS |
| Today | Glowing frame (rotating conic gradient); "Today" shines; today's cell breathes | CSS, ShinyText (free) |
| Tick | Springy check, spark burst, row scan sweep, strike-through draws, cell exposure flash | SpringCheck (free), one shared spark canvas, CSS |
| Section done | Toast, checkmark in the sidebar, glow around the section | SwipeToast (free) |
| Sections sidebar | Drag to reorder (spring), active highlight slides between items, counts roll | motion `Reorder`, `layoutId`, Counter (free) |
| Section headers | Titles stagger in by letter; bodies open and close with a height spring | CSS, motion |
| Rows | Reveal on scroll; a soft light in the section colour follows the pointer | CSS scroll-driven animations |
| Buttons | Fill floods in from the side the pointer entered; arrows nudge | CSS clip-path |
| Find (⌘K) | Palette drops from the pill with ranked matches and highlighted words; the calendar dims to the matching days and the selected one lifts; ↑↓ to move, ↵ glides to the article and flashes it | `src/ui/Find.tsx`, generated CSS, Counter |
| Plan tabs, Today \| Plan | The selected fill slides between options on a spring; switching plan or view cross-fades the page | `components/blocks/segmented.tsx` (motion `layoutId`), view transitions |
| Jump to today | In Plan view, a dark pill rises from the bottom while today's row is off screen; its arrow points the way | motion `AnimatePresence` |
| Day / Night | Squishy switch; the new theme wipes in as a circle from the switch | SquishSwitch (free), View Transitions |
| Background | Iridescence in the page palette, slow; stirs with the pointer, swirls on click | Iridescence (free, palette added) |
| Bottom edge | Content fades out under the theme switch | CSS gradient |
| Open a paper | The page cross-fades and the article title flies into the reader's top bar; closing flies it back to its row | View Transitions (`reader-title`) |
| Quiz | Opens over the pages like a fresh spread; each new question rises in; the score ring draws round once | `src/reader/Quiz.tsx` |
| Page turn | The page lifts at the spine and turns over to show the next one (one page on phones swings away from its left edge) | `src/reader/turn.ts`, after the React Bits Pro PageFlip |

Reduced motion: CSS animations and transitions are cut to nothing, the scan line is hidden,
motion components follow `MotionConfig reducedMotion="user"`, and the React Bits components
check the setting themselves.

## The reader

The reader is deliberately the opposite of the plan: no background, no glow, no motion unless you
turn a page. It is built for long reading on a screen:

- Body text in Literata, a serif drawn for screens, at 18 px (17 on phones), 1.6 leading, about
  70 characters a line. Captions, tables and tools are in Inter, smaller and quieter.
- Four page colours. None is pure white on black: Night is #c4c7cc on #141518, and figures are
  dimmed slightly on the dark ones so a white radiograph frame doesn't flare.
- Pages come from CSS multi-column layout: the text flows into columns a page wide, and a page
  turn moves the strip. Page height is a whole number of lines. Figures are `break-inside: avoid`
  and their images are sized by script so image and caption fit one page together; small originals
  are enlarged up to 1.6x and never past the column.
- Highlights are stored as character offsets into the article's text plus the quoted words, so they
  survive any change of type size or layout, and are re-found by their words if the offsets ever drift.
- The reader is a book: a card 95% of the window with a shaded spine between facing pages and
  page edges stacked along its bottom, over the plan's animated background (dimmed a little).
  Each text block sits in its half of the spread, nearer the spine than the outer edge.
- Every paper opens on its first page. The spot where you stopped is saved and offered as
  "Continue where you left off" in the middle of the bottom bar (never over the text), until you
  turn a page. It is only saved once you move, so opening never overwrites it.
- The reader is its own chunk (about 16 KB gzipped with its CSS) and loads on first hover over a
  title, together with that paper.

## Performance budget

Every animation moves only `transform`, `opacity` or `clip-path`. Nothing blurs the backdrop.
Pointer effects write CSS variables or data attributes, never React state. First visit is about
260 KB over the wire (151 KB of it script); ticking an article commits within one frame.

## Gotchas found while building

- Tailwind utility names (`block`, `group`) collide with plain class names; React Bits uses
  `group` as a marker on its own elements. Page classes avoid them (`sec-toggle`, `sec-card`).
- A global `* { min-width: 0 }` breaks components that measure their own content (WarmTooltip,
  Counter). It is scoped to the page's own grids instead.
- Cipher Reveal stopped for good if the tab loaded in the background; it now resumes on
  `visibilitychange`.
