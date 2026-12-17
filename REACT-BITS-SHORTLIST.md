# React Bits shortlist

One block per job, with a fallback. Every pick is installed in the Sorbet style, restyled through the token bridge in
`src/index.css`, and checked in Day, Night, desktop, phone and reduced motion before it stays. None of them uses
WebGL or adds a library: the only dependency any of them has is `motion`, which the app already uses.
Star Burst and Text Morph were considered and dropped because both pull in three.js.

Previews: open the link, then use the theme and device buttons above the preview.

## Already done

| Job | Block | Status |
|---|---|---|
| Key figures | [Card 6](https://pro.reactbits.dev/docs/app-ui/card/card-6?style=sorbet) | In, as `stat-cards.tsx` |
| 10. Sprint reset and passcode unlock | App Dialog 1 | In, as `app-dialog.tsx`; both dialogs use it |
| 11. Loading states | Dashboard 7 | Not needed: the reader already shows a skeleton, and the plan loads from the device with nothing to wait for |
| 12. "Done for today" | Empty State 3 | In, on the today card |
| 13. Paper missing or offline | Empty State 4 | In, in the reader, with Try again |

## App UI blocks

| # | Job in the app | Pick | Why this one | Fallback |
|---|---|---|---|---|
| 1 | Plan tabs in the header: Core, NIS/RISC, Physics | [Navbar 8](https://pro.reactbits.dev/docs/app-ui/navbar/navbar-8?style=sorbet): tab bar with an animated pill | Pill tabs with a count on each, so the tabs read "Core 1/156 · NIS/RISC 0/13 · Physics 0/41". The pill slides between plans, as the toggle's highlight does now | [Navbar 1](https://pro.reactbits.dev/docs/app-ui/navbar/navbar-1?style=sorbet): sliding underline tabs |
| 2 | Phone header and bottom tab bar (Today, Plan, Search) | [Mobile 1](https://pro.reactbits.dev/docs/app-ui/mobile/mobile-1?style=sorbet): bottom bar with badges | Its preview is already a "Today" screen with a list of updates. The badge on Plan can show how many days are behind | [Mobile 4](https://pro.reactbits.dev/docs/app-ui/mobile/mobile-4?style=sorbet): bottom bar with a sheet, where the sheet switches plans |
| 3 | Today view layout | [Dashboard 3](https://pro.reactbits.dev/docs/app-ui/dashboard/dashboard-3?style=sorbet): widget grid with mixed sizes | A big today card, the key figures, the week strip and overdue in one grid that folds to a single column on phones. Used as the layout, filled with the app's own cards | Plain CSS grid, no block |
| 4 | Overdue list on Today | [List 8](https://pro.reactbits.dev/docs/app-ui/list/list-8?style=sorbet): inbox with archive, snooze and undo | Adds something the app can't do yet: **snooze** an overdue article to the next Sunday catch-up, with undo. Rows keep SpringCheck and the signing moment | [List 10](https://pro.reactbits.dev/docs/app-ui/list/list-10?style=sorbet): checklist with progress |
| 5 | Plan filters on phones (sections, hide done) | [Filtering 9](https://pro.reactbits.dev/docs/app-ui/filtering/filtering-9?style=sorbet): pill filters | A scrolling chip row in section colours, in place of the sidebar, which doesn't fit a phone. The desktop sidebar stays as it is | [Filtering 7](https://pro.reactbits.dev/docs/app-ui/filtering/filtering-7?style=sorbet): facet bar |
| 6 | Article detail on phones (tap a calendar day) | [App Dialog 6](https://pro.reactbits.dev/docs/app-ui/app-dialog/app-dialog-6?style=sorbet): detail sheet with metadata | The calendar tooltip needs a mouse. On a phone, tapping a day opens a sheet with the title, section, minutes, quiz score, and Read and Mark done buttons | The tooltip as it is, tap to pin |
| 7 | Phone calendar: four weeks, swipe | [Scheduling 1](https://pro.reactbits.dev/docs/app-ui/scheduling/scheduling-1?style=sorbet): month beside a day agenda (as a reference) | The layout idea of a month grid with the chosen day's article under it. Drawn with the app's own cells, so the scan line and colours stay | Keep the squeezed 26-week grid |
| 8 | First open of a plan (Physics on day 1) | [Onboarding 3](https://pro.reactbits.dev/docs/app-ui/onboarding/onboarding-3?style=sorbet): getting-started checklist | A short intro: what the plan covers, how many days, the start date and the first article, ticked off as you go | [App Dialog 4](https://pro.reactbits.dev/docs/app-ui/app-dialog/app-dialog-4?style=sorbet): multi-step dialog |
| 9 | Plan or sprint round finished | [Onboarding 6](https://pro.reactbits.dev/docs/app-ui/onboarding/onboarding-6?style=sorbet): complete summary with next steps | Totals for the round (read, hours, quiz average), then next steps: start round 2, or go to another plan | The toast alone |
| 10 | Confirms (sprint reset) and the passcode unlock | [App Dialog 1](https://pro.reactbits.dev/docs/app-ui/app-dialog/app-dialog-1?style=sorbet): standard dialog | One dialog style in place of the inline reset confirm and the full-screen unlock | None, both stay inline |
| 11 | Loading and empty states | [Dashboard 7](https://pro.reactbits.dev/docs/app-ui/dashboard/dashboard-7?style=sorbet): loading and empty states | Skeletons while papers load from the library, so the page doesn't jump | Plain skeleton CSS |
| 12 | "Today's done" | [Empty State 3](https://pro.reactbits.dev/docs/app-ui/empty-state/empty-state-3?style=sorbet): all caught up | Replaces the ticked today card with a short "done for today", tomorrow's article and anything behind | Keep the ticked card |
| 13 | Paper missing or offline | [Empty State 4](https://pro.reactbits.dev/docs/app-ui/empty-state/empty-state-4?style=sorbet): load failure with retry | In place of "This paper isn't in your library yet": says why and offers Retry | Keep the current line |

**Left out on purpose**
- **⌘K finder:** keep `Find.tsx`. [Command Menu 3](https://pro.reactbits.dev/docs/app-ui/command-menu/command-menu-3?style=sorbet) (inline previews) is the only one that would add anything, and it would lose the dim-the-calendar effect. Worth a look later, not now.
- **Dashboard 8** (progress rings): too close to the gauges we just replaced, and it needs `d3-shape`.
- **App shells and sidebars:** the app is one page with tabs, so a full shell would make it look like a generic admin tool.

## Creative moments (Starter)

One per place, never stacked on the Iridescence background.

| Moment | Pick | Fallback |
|---|---|---|
| Finishing a plan or sprint round, behind the summary (9) | [Celebration Cursor](https://pro.reactbits.dev/docs/components/celebration-cursor), used for its burst only: paper confetti in the section colours, fired from the last tick. 2D canvas, no dependencies | The existing tick sparks, made bigger for this one tick |
| Switching plans | No new component: the Cipher Reveal heading decodes again and the key figures roll to the new plan's numbers. A second effect on the heading would be one too many | |
| Week strip on Today | No new component: the calendar's scan-and-resolve, at week size | |

## If you approve

- Blocks 1–3 and 5–7 build phases 1–3 (tabs, Today and Plan views, phone layout), after the physics work is committed.
- Blocks 10–13 can go in now, since they don't depend on physics.
- Then 4, 8, 9 and the confetti.
