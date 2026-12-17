# Z-Axis

Z-Axis is a study app for the ABR Core exam built with **React**, **TypeScript**, and **Vite**. Read articles, review physics lessons, and take practice quizzes without losing your place.

The 182-day reading plan runs from December 8, 2026 through June 7, 2027, ahead of the June 8 exam. It covers 156 free PubMed Central articles organized by exam topic, with Sundays reserved for catching up.

The [React app](src/App.tsx) and [reader](src/reader/Reader.tsx) load chapters from [`content/`](content/) on demand. The lessons stay in HTML so they can be edited independently of the interface.

## Run it

```bash
npm install
npm start        # fast: build, then serve the compressed site on http://localhost:8000
npm run dev      # for editing: hot reload on http://localhost:8000, slower to load
```

Use `npm start` day to day. It serves the built site with Brotli compression and long-lived caching, so the page is about 260 KB on the first visit and almost nothing after that. Set `PORT` or `HOST` to change where it listens (it defaults to `127.0.0.1:8000`).

## Live on Vercel

The site deploys from GitHub to Vercel on every push to `main`. Vercel builds it with `npm run build`, serves `dist/`, and runs the files in `api/` (the same code as the local server, in `server/api.mjs`) as functions: progress sync, and the reader's articles and figures.

Two settings live in the Vercel project, never in the repo:

- `DATABASE_URL`: added automatically by connecting the Neon database to the project.
- `SYNC_KEY`: the passcode. Each device asks for it once and remembers it; without it the page works but stays local and cannot read or change your progress, or open papers in the reader. The passcode also sets a private cookie so figures (plain `<img>` tags) can load.

Locally `SYNC_KEY` is not set, so `npm start` needs no passcode.

## Sync between Macs (Neon)

Ticks and section order are stored in one row of a Neon Postgres table (`abr_state`). The table is created automatically. Every Mac that runs the site with the same `DATABASE_URL` shares the same progress. The page saves on each change, checks for changes from other devices every 15 seconds and whenever the window regains focus, and merges tick by tick (the newer change wins).

1. In the Vercel dashboard open **Storage**, then your Neon database (or create one: **Create Database → Neon**).
2. Open the **.env.local** tab and copy the `DATABASE_URL` value.
3. Copy `.env.example` to `.env.local` and paste the value after `DATABASE_URL=`.
4. Do the same on the other Mac: clone the repo, `npm install`, add the same `.env.local`, then run it.

Without `DATABASE_URL` everything still works and saves in the browser only. The sidebar shows which mode you're in. Progress from the old single-file version of the page is migrated automatically the first time it loads.

## Reader

Click any article title to read it here instead of on PubMed Central. The papers live in the same Neon database: their text as clean HTML (`abr_articles`) and their figures as WebP (`abr_images`). Nothing is fetched from PMC while you read.

- **Pages or scroll.** Pages lay the text out in columns: two facing pages on a wide window, one on a phone. Turn with the arrow keys, Space, the side arrows, a swipe, or a tap near the edge of a phone screen. Scroll mode is a single column.
- **Figures stay with their captions.** A figure never splits across a page break; its image is sized so it fits the page with its caption. Very long captions are shortened, with a **Full caption** link. Click any figure, or a "Fig. 2" reference, to see it large. Big tables scroll inside the page, and **Expand** opens them full size.
- **Aa** sets the page colour (Paper, Sepia, Dusk, Night), text size, serif or sans, line spacing, line length, layout and the page-turn animation. These settings stay on each device.
- **Highlights and underlines.** Select text to highlight it in one of four colours, underline it or copy it. Click a highlight to recolour it, add a note or remove it. The ☰ button lists the contents and all your highlights for the article. Highlights and the spot where you stopped reading sync to your other devices.
- **Always page 1.** A paper opens at its first page. If you've read part of it before, a **Continue where you left off** button in the bottom bar takes you back there.
- Clicking a reference number shows the citation. Each article also has a small **PMC** link in the list, and an open-on-PMC button in the reader.

## Quizzes

Every paper ends with a 10–15 question quiz in the style of the ABR Core exam: single best answer, mostly short clinical cases, and about half built on the paper's own images (name the diagnosis, the finding, the associated syndrome, the pattern or criterion, the next step, or click the abnormality). Each answer is checked as you go, with an explanation and a link back to the section of the paper it comes from.

- Open it from **Take the quiz** at the end of the paper, the bottom bar on the last page, or the checklist button in the reader's top bar. `#quiz/SLOT` links straight to it.
- Finishing a quiz marks the paper as read. Your latest score replaces the reading time in the plan, coloured by how it went (green 80% and up, amber 60–79%, red below); click it to see the results and review each question. Scores sync like everything else.
- The questions live in `content/quiz/SLOT.json`. `node scripts/check-quiz.mjs` checks them against the papers, and `node --env-file=.env.local scripts/ingest-quiz.mjs [SLOTS]` loads them into Neon, shuffling the choices and cutting each image question's panel out of the figure.

### Importing the papers

The papers were imported once with:

```bash
node --env-file=.env.local scripts/ingest-papers.mjs
```

For most papers it reads PMC's full-text XML through NCBI's E-utilities, and takes the original figures from PMC's open-data bucket on AWS. For 41 papers the publisher doesn't release the XML, so the script reads their PMC web pages instead, 4 seconds apart. Everything it downloads is cached in `.cache/` (not committed), so a rerun only fetches what's missing. Pass slots (`BR01 GI07`) to import only those. `--text` rebuilds the text of papers already imported and keeps their figures; `--force` rebuilds the figures too.

## Catching up

When any plan has unread days behind it, the Today view (and the Plan view's sidebar) shows **Catch up the schedule**. One click, after a confirmation that says what will move, lays every plan that is behind out again from today:

- What you're behind on moves to today and the days after it, in the same order; the rest of the plan moves later to make room. Nothing is ticked or cleared. The days before today keep what you had read.
- **Core:** the plan still ends the day before the exam, so the papers that no longer fit take the nearest Sundays (one Sunday per paper behind). Only if every Sunday is used does it run past the exam, and the confirmation says so.
- **NIS / RISC and Physics:** the book ends that many days later.

A catch-up is saved as the day it was made and what had been read by then (`catchup` in the progress document, and on each book's round), so it syncs between devices like everything else. Reordering sections still works afterwards, and a book's Reset progress clears its catch-up. The layout itself is `layOut()` in `src/lib/plan.ts`.

## NIS / RISC sprint

The **NIS/RISC** button next to the search icon switches the page to a 14-day sprint through the ABR 2026 study guides: Noninterpretive Skills chapters 1–6 on days 1–6, Radioisotope Safety Content chapters 1–7 on days 7–13 (chapter 7 includes the appendices), and a cumulative final exam on day 14. **Core radiology** switches back. The page looks like the main plan: key figures, a two-week calendar, today's chapter, sections and the list.

- **Chapters open in the reader,** with highlights, contents, the Aa settings and the reading position, like the papers. The text, tables and figures ship with the site (`content/guide/`, `public/guide/img/`), so they work without the database.
- **478 questions** in `content/guide/quiz/` (20–80 a chapter, by length), ABR-style single best answer with four choices and an explanation linked to the section it comes from.
- **Each round splits every chapter's bank in half at random:** one half is the end-of-chapter quiz, the other goes into the final (239 questions, tutor mode). The split and the order of the choices are the same on every device for a round, and change with the next round.
- **Unfinished quizzes resume.** Answers are kept on the device until the quiz is finished, so the final can be taken over several sittings.
- **Reset progress** (under Sections) starts a new round from today: the old round's ticks and scores are left behind, and the questions are split again. The round and its start date sync between Macs like everything else.

Figures are cut from rendered pages of the guides with `node scripts/crop-guide-figs.mjs <pages-dir>`, which reads each chapter's `content/guide/<CHAPTER>.figs.json` and writes the WebP files and `content/guide/figsizes.json`.

## Physics book

The **Physics** button switches to a 90-day book: 89 short lessons that follow the AAPM Diagnostic Radiology Residents Physics Curriculum (December 2018) module by module, and a cumulative final on day 90. Each lesson is a 10–15 minute read (timed at 150 words a minute, table cells not counted). It works like the NIS / RISC sprint (reader, quizzes split in half each round, the final, Reset progress), with its own round and start date. The 14 curriculum modules are its sections. A round begun on the earlier 40-chapter edition (before `PHYS_EDITION` in `src/lib/physics.ts`) no longer counts: the book starts again at day 1, in a new round, the next time it is opened.

- **The master chapters** (`content/physics/master/PHYnn.html`, 40 of them, about 4,400 words each) are the reviewed text. They draw on the RadioGraphics physics papers in `~/Downloads/Physics` and fill the curriculum's gaps with new sections, checked against current rules (NRC, FDA, ACR, NCRP, ICRP). The sourced numbers they use are in `content/physics/facts/`. `content/physics/outline.json` maps every curriculum topic to a chapter; `content/physics/STYLE.md` is their writing and format guide. The app does not show them.
- **The lessons** (`content/physics/PLnn.html`) are what the app shows. Each is rewritten from a slice of one master chapter, shorter and in a plainer voice, with no number changed. `content/physics/lessons.json` says which master headings and quiz questions belong to each lesson; `content/physics/LESSONS.md` is the voice and format guide.
- **Diagrams** are original SVGs in `public/physics/img/` and ship with the site. **Figures from the papers** are cut from the PDFs and served by `/api/img` only after the passcode. Lessons reuse the master chapters' figures under the same names.
- **Quizzes:** the master bank has 24 reviewed questions a chapter (`content/physics/master/quiz/`). `physics-meta.mjs` deals them out to the lessons (`content/physics/quiz/PLnn.json`) by the section each one tests.

Scripts:

| Command | What it does |
| --- | --- |
| `node scripts/check-lessons.mjs [PL07 …]` | Checks lessons: markup, heading ids, figures, callouts, length, and lists every number that is not in the lesson's master chapter |
| `node scripts/physics-meta.mjs` | Deals the master questions out to the lessons, adds each lesson's Sources list, and writes `content/physics/chapters.json` (titles, word and question counts) for the plan; run after editing lessons |
| `node scripts/check-physics.mjs [PHY07 …]` | Checks master chapters and their quizzes: markup, ids, curriculum coverage, references, figures, SVG rules, length, overlap with the sources' text, quiz format |
| `node scripts/crop-physics-figs.mjs [PHY07 …]` | Crops each master chapter's paper figures (`PHYnn.paperfigs.json`) to `.cache/physics-figs/` and writes their sizes into the chapter |
| `node --env-file=.env.local scripts/crop-physics-figs.mjs --upload` | …and stores them in Neon (`abr_images`, keys `phys/…`) |

## React Bits

Components come from React Bits (free) and React Bits Pro, installed with the shadcn CLI:

| Component | Where | Source |
| --- | --- | --- |
| Iridescence | Animated background, recoloured with the page palette | free |
| Cipher Reveal | Page heading | Pro |
| Card 6 (App UI, Sorbet style) | Key figures, restyled to the page palette | Pro |
| SpringCheck, SquishSwitch, WarmTooltip, Counter, ShinyText, StatusMark, SwipeToast | Ticks, theme switch, calendar tooltips, counts, toasts | free |

To add more, put `REACTBITS_LICENSE_KEY=…` in `.env.local`, load it into your shell (`set -a; . ./.env.local; set +a`), then run:

```bash
npx shadcn@latest add @reactbits-starter/<name>-tw
```

`components.json` holds the registry config, which reads the key from the environment.

## Keeping it fast

- The background shader renders at half resolution, caps at 40 fps when calm, and loads after the page is idle.
- Nothing uses `backdrop-filter`: blurring over a live WebGL canvas costs a full-screen blur on every frame.
- Calendar hover lines and the row spotlight are plain CSS driven by data attributes, so the pointer never triggers a React render.
- Rows and calendar cells are memoised; ticking an article re-renders that row and cell only.
- Rows and section titles animate in with CSS scroll-driven animations.
- Find keeps its own state, so typing re-renders only the palette; calendar matches are lit with generated CSS.
- One shared canvas draws every tick spark, and only exists while a burst plays.
- Fonts are self-hosted, Latin subset only.

## Files

| Path | What it is |
| --- | --- |
| `src/App.tsx` | The page |
| `src/lib/plan.ts` | Plan data, section ordering and calendar layout |
| `src/lib/sync.ts` | Local save and Neon sync |
| `src/lib/book.ts` | A study book read one chapter or lesson a day with a final: schedule, chapters, quiz split by round |
| `src/lib/guide.ts`, `src/lib/physics.ts` | The NIS / RISC sprint and the physics book |
| `server/api.mjs` | `/api/state`, used by both `npm run dev` and `npm start` |
| `server/serve.mjs` | Production server |
| `data/plan.json` | One record per day: domain, topic, title, journal, year, PMC link, DOI, pages, figures, minutes, why it's high-yield |
| `data/ABR_Core_Reading_Plan.csv` | The original plan as a spreadsheet |

## Read-time estimate

(body words + figure-caption words) ÷ 275 words per minute + 15 s per figure. References are not counted.
