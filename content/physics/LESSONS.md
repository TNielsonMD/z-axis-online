# ABR Core Physics: lessons (voice and format)

The app shows the physics book as **89 short lessons** (10–15 minutes each) and a final on day 90. Each lesson is rewritten from a slice of one of the 40 reviewed master chapters in `content/physics/master/`. `content/physics/lessons.json` has one record per lesson: `chapter` (its master chapter), `headings` (every master heading id in its slice, in order: the lesson covers exactly the master text under these headings), `ids` (the ones that must keep a heading in the lesson) and `questions` (the ids of the master quiz questions that test this slice). The master chapters are the record of what is true: every number in them has been checked against a source. A lesson changes how it is said, never what is true.

## The reader

A radiology resident (a medical doctor) preparing for the ABR Core exam, reading one lesson a day. They are smart, tired, and not a physicist. They complained that the master chapters read like a research text. They want a book that sounds like a senior resident who knows the physics explaining it at the workstation: direct, clear, a little funny, and still complete enough to pass the exam.

## Voice

- **Complete sentences, like a book.** No fragments, no telegraphic notes, no bullet-point prose. Paragraphs of two to five sentences.
- **Plain and direct.** Say what happens and why it matters for the image, the dose or the exam. Short sentences. Contractions are fine. Talk to "you".
- **No dramatization.** Particles do not slam, scream, die, sneak or get angry. No action-movie verbs, no personifying physics, no extended metaphors, no Marvel script. Use the ordinary verb: the photon transfers its energy, the electron is ejected.
- **Written for a doctor.** Do not explain what an electron, a cell or a CT scanner is. Do not talk down. Do not cheerlead ("You've got this!").
- **Exam first.** Open each topic with what the exam asks about it, then give the physics needed to answer. Say plainly when something is a favourite exam question and when it is low-yield.
- **Humor: dry, adult, sparse.** One to three lines in a lesson, where a line comes naturally: about the exam, about residency, about how absurd a rule or a name is. Swearing is allowed (R-rated, not PG) but is seasoning, not the meal. Never joke instead of explaining. Never put a fact inside a joke where it could be misread. No jokes about patients, and none aimed at a group of people. If a line is not actually funny, delete it; a lesson with no jokes is fine.
- **Teaching depth stays.** Every testable fact, number, relationship (what goes up when what goes down), threshold, limit and worked example in the slice stays in the lesson. What goes: derivations, history, vendor and study detail, hedging, repetition, sentences that restate the heading, and research-paper connective tissue ("it should be noted that"). Low-yield material is compressed, not deleted (see the box below).
- **Analogies** only where one sentence of analogy saves three of explanation, and only if it is correct.
- **No citation numbers in the text.** Sources are attached to the lesson afterwards by a script. Do not write `(3)` or link to `#ref-…`. Do not name studies or authors unless the name itself is testable (Bergonié and Tribondeau, Nyquist, Larmor).
- **Originality.** Your own words. This is a style, not a copy of any book: do not reuse another author's jokes, phrases, examples or drawings.

## Accuracy (required)

- **Do not add, change, round or re-derive any number, unit, threshold, rule or formula.** Copy values exactly as the master states them. If the master says "about 0.5 mm Al", do not write "0.5 mm Al" or "half a millimetre".
- Do not add facts from memory. If something seems missing or wrong in the master, keep the master's statement and mention it in your summary.
- Keep qualifiers that change meaning ("in soft tissue", "at diagnostic energies", "for the accreditation phantom", "NRC, not ICRP").
- Every fact a quiz question tests must stay in the lesson. The master quiz for the chapter is `content/physics/master/quiz/PHYnn.json`; the lesson's `questions` list in `lessons.json` names the ones that belong to it. Read each of those questions, its answer and its explanation, and make sure the lesson teaches what is needed to answer it.

## Length

The lesson must be a real 10–15 minute read at about 150 words a minute. Words are counted without table cells (the checker prints the count).

- **Target: 1,400–1,900 words.**
- **Hard limits: 1,100 minimum, 2,200 maximum.** Use the top of the range only when the slice is dense with testable material.
- Rewriting notes into complete sentences makes text longer, not shorter, so a lesson only fits if you really cut: drop derivations, asides, second examples, repeated statements and anything a resident would never be asked. When a slice is too dense to fit, move its lowest-priority facts into a low-yield box of two or three sentences, or trim a table to the rows worth knowing. `content/physics/outline.json` gives each curriculum topic a score; low scores are the first to go.
- Never pad a thin slice.

## Example

`content/physics/PL03.html` is a finished lesson (from the first half of master chapter PHY02). Read it for the voice, the density and the format before you write. It is at the long end because its slice is dense.

## Format

One file per lesson: `content/physics/PLnn.html`. Same markup as the master chapters (see `STYLE.md`: allowed tags, figures, tables), with these differences.

```html
<!--title: Photon interactions: photoelectric and Compton-->
<section><h2 id="s2-2">How photons interact</h2>
<p>…</p>
<h3 id="s2-2-2">Photoelectric effect</h3>
<p>…</p>
<p class="callout"><strong>What they ask.</strong> …</p>
<p class="lowyield"><strong>Low-yield, read once.</strong> …</p>
</section>
<section><h2 id="pl04-key">If you remember nothing else</h2>
<ul><li>…</li></ul>
</section>
```

- **First line:** `<!--title: … -->`, the lesson's title for the plan: plain and specific, at most 60 characters, no "Lesson N", no jokes.
- **Headings:** plain names without curriculum numbers ("Photoelectric effect", not "2.2.2 Photoelectric Effect"). Keep the master's heading **ids**. Every id listed for the lesson in `lessons.json` must appear on a heading (`h2`, `h3` or `h4`), in the same order. Other master sub-heading ids may be kept or merged away. Do not invent ids, except the key section's.
- **Callouts:** `<p class="callout"><strong>What they ask.</strong> …</p>` for the exam's favourite point of a topic. Two to four in a lesson. Complete sentences.
- **Low-yield box:** `<p class="lowyield"><strong>Low-yield, read once.</strong> …</p>` holds the slice's low-priority material in a few sentences, at the end of the section it belongs to. Zero to three in a lesson.
- **Figures and tables:** copy each `<figure>` from the master unchanged (same id, `src`, `width`, `height`, `alt`, and the `cap-src` credit on paper figures), then rewrite the caption text in the lesson's voice and renumber the label. Labels are `Figure L.n` and `Table L.n`, where L is the lesson number and n counts from 1 in order of appearance. Keep every figure of the slice unless it only supports cut material. No new figures. Tables may be trimmed to the rows worth knowing; their numbers stay exact. Refer to each figure and table in the text with `<a class="xref" href="#x-…">Figure L.n</a>`.
- **Cross-references:** the master says "see Chapter 12". Say what and where instead: "covered with fluoroscopy dose (Lesson 46)". `lessons.json` gives each lesson's number, chapter and sections.
- **Last section:** `<section><h2 id="plnn-key">If you remember nothing else</h2>` with 5–8 bullets, each one complete sentence with the single fact to keep.
- **No references section.** A script adds the sources.

## Check your work

`node scripts/check-lessons.mjs PLnn` checks the format, the ids, the figures, the length, and lists **every number in the lesson that does not appear in its master chapter**. Each listed number is either a mistake (fix it) or legitimately new (a count like "three reasons", a lesson number); a number that states a physical value, limit or result must match the master exactly.
