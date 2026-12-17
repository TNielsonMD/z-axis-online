# ABR Core Physics: style and format guide

Every chapter of the physics book follows this guide. The book is read one chapter a day in the app's reader, then the reader takes the chapter quiz. The reader is a radiology resident preparing for the ABR Core exam.

## Inputs

- `content/physics/outline.json`: the 40 chapters. Each has a `slot` (PHY01–PHY40), a title, the AAPM curriculum sections it covers, every curriculum topic in those sections (`id`, `title`, `score`), and the papers assigned to it.
- `.cache/physics-src/guide.txt`: the text of the AAPM Diagnostic Radiology Residents Physics Curriculum (December 2018). `guideLines` in the outline gives the line range of the chapter's module: its learning objectives, the curriculum outline and example questions. Read it to understand the intended depth and the clinical applications the authors expect.
- `.cache/physics-src/articles/*.txt`: the text of the assigned RadioGraphics papers. The PDFs, with their figures, are in `~/Downloads/Physics/` (the file names are in the outline). For the six online presentations the full content is in the `- slides.pdf` file.
- `content/physics/facts/*.md`: researched, sourced values (dose limits, thresholds, regulatory numbers, accreditation criteria, constants). Use these values. Where a fact file records a conflict between sources (for example NRC vs ICRP), say so in the text the way the fact file does.

## Coverage and length

- Cover every topic listed for the chapter, in the curriculum's order, under the curriculum's numbering. Give space by priority score: 3-Necessary topics get real explanation, worked numbers and clinical consequences; 1-If-there-is-time topics can be a sentence or two, but never skip one.
- Write **3,500–4,500 words** of body text (15–20 minutes at 230 words a minute). Count only prose, captions and table text, not references.
- Where the 2018 curriculum is out of date, bring it up to date and say so briefly (for example photon-counting CT, deep-learning reconstruction, the ICRP 2011 lens dose recommendation, current ACR and NRC rules).

## Voice

- Write like an excellent physics teacher explaining to a smart radiology resident: clear, direct, concrete. Start from the physical idea, then the knobs a radiologist controls, then what it looks like on images and what the exam asks.
- Short paragraphs. Define each term the first time. Prefer "doubling the mAs doubles the dose and cuts noise by √2" to abstractions.
- Use the clinical consequences the curriculum emphasizes ("Clinical application" items, the module's learning objectives).
- Board-relevant relationships, numbers and pitfalls are the point. Mark the most testable ones with a callout (see markup).
- No filler, no marketing tone, no "In conclusion".

## Originality (required)

- **Write everything in your own words.** Do not copy or closely paraphrase sentences from the RadioGraphics papers, the AAPM curriculum, or any textbook or review book. Use the papers for ideas, emphasis and examples, then explain in fresh prose. A direct quotation is allowed only when the exact wording matters, under 15 words, in quotation marks, cited.
- Do not reproduce a paper's tables. Build your own tables from facts (sourced in `facts/` or your own research).
- The curriculum's topic list is the book's skeleton; its learning-objective sentences and example questions are not to be copied.

## Accuracy (required)

- Every number must be right. Use `content/physics/facts/`. For any value you are not certain of that is not there (a threshold, limit, criterion, energy, half-life, typical dose), research it with web search and prefer primary sources: NRC regulations (10 CFR 20, 35), FDA (21 CFR 1020, 900), ACR accreditation requirements and practice parameters, NCRP and ICRP reports, IEC standards, AAPM task group reports, The Joint Commission. Cite the source in the chapter's references.
- If sources disagree or a value has changed over time, give the current value and note the difference in one line.
- Do not invent citations, figure numbers, page numbers or statistics.

## Markup

The chapter is an HTML fragment, `content/physics/PHYnn.html`, in the same markup the reader already uses for the NIS/RISC chapters. No `<html>`, `<head>`, `<body>`, `<style>` or `<script>`. No inline styles or classes other than those listed here.

### Structure and ids

```html
<section><h2 id="s11-1">11.1 Underlying Technology and Physics Principles</h2>
<p>…</p>
<section><h3 id="s11-1-4">11.1.4 Image Acquisition Parameters</h3>
<p>…</p>
<h4 id="s11-1-4-pitch">Pitch</h4>
<p>…</p>
</section>
</section>
```

- One `<h2>` per curriculum section in the chapter (the outline's `sections`). When a chapter covers only part of a section (for example 12.1.1–12.1.6), the `<h2>` is that section's heading and the `<h3>`s are the parts covered.
- `<h3>` for each third-level curriculum item (`11.1.4`), with the curriculum's number and title. `<h4>` for anything below that; use the curriculum's fourth-level titles where they help, or your own short subheads.
- Ids: `s` plus the curriculum number with dots as dashes (`s11-1-4`). `<h4>` ids add a short slug (`s11-1-4-pitch`). Every id in a chapter is unique, lower case, `[a-z0-9-]`.
- Start the chapter with one short orienting paragraph (2–4 sentences) inside the first `<section>` before its subsections, saying what the chapter covers and why it matters for the exam.
- End with a key points section and then references:

```html
<section><h2 id="phy11-key">Key Points</h2>
<ul><li>…</li></ul>
</section>
<section class="refs"><h2 id="phy11-refs">References</h2><ol>
<li id="ref-1">Author A, Author B, et al. Title. RadioGraphics 2015;35(5):1439–1460. doi:10.1148/rg.2015140289</li>
<li id="ref-2">U.S. Nuclear Regulatory Commission. 10 CFR 20.1201, Occupational dose limits for adults. https://www.nrc.gov/…</li>
</ol></section>
```

  Key points: 8–14 bullets, the facts a resident should be able to recite.

### Inline

- `<p>`, `<strong>`, `<em>`, `<sub>`, `<sup>`, `<ul>`, `<ol>`, `<li>`, `<br>`.
- Citations: `<a class="xref" href="#ref-2">2</a>`, after the sentence they support, e.g. `… is 50 mSv a year (<a class="xref" href="#ref-2">2</a>).`
- Cross-links to figures and tables in the chapter: `<a class="xref" href="#x-phy11-d1">Figure 11.1</a>`.
- Equations: plain HTML with `<sub>`/`<sup>`, for example `I = I<sub>0</sub>e<sup>−μx</sup>`. Use real symbols (μ, λ, ×, −, ≈, ≤, √, Δ, γ, ω, ρ) not ASCII stand-ins.
- Callout for the most testable points (one to four per chapter, short):

```html
<p class="callout"><strong>Exam point.</strong> Doubling mAs doubles CTDI<sub>vol</sub>; noise falls by a factor of √2.</p>
```

### Tables

```html
<figure class="tbl" id="x-phy11-t1"><figcaption><b class="cap-label">Table 11.1.</b> <span class="cap-title">Typical effective doses</span></figcaption>
<div class="tbl-scroll"><table><thead><tr><th>Exam</th><th>Effective dose (mSv)</th></tr></thead>
<tbody><tr><td>Chest radiograph (PA)</td><td>0.02</td></tr></tbody>
</table></div>
<div class="tbl-foot"><p>Values from …, <a class="xref" href="#ref-3">3</a>.</p></div>
</figure>
```

Use tables for comparisons, limits and typical values. One to four per chapter. Number them `Table <chapter>.<n>`, give each an id `x-phynn-tK`, and refer to each in the text (`<a class="xref" href="#x-phy11-t1">Table 11.1</a>`). `tbl-foot` is optional.

### Figures

Every figure, of either kind, is:

```html
<figure class="fig" id="x-phy11-d1"><img src="…" width="W" height="H" alt="One-sentence description of what the image shows"><figcaption><b class="cap-label">Figure 11.1.</b> <span class="cap-p"><strong>Short title.</strong> Explanation in your own words.</span></figcaption></figure>
```

Number figures in order through the chapter (`Figure 11.1`, `11.2`, …) whatever their kind. Refer to each one in the text.

**1. Diagrams you draw (2–5 per chapter).** Original SVG explaining a concept: spectra, interaction geometry, decay curves, k-space, beam profiles, timing diagrams, dose–response curves, block diagrams of equipment. Save as `public/physics/img/PHYnn-dK.svg` (K = 1, 2, …) and reference as `src="/physics/img/PHYnn-dK.svg"` with the SVG's width and height. Rules for the SVG:

- `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 W H" width="W" height="H">`, W between 560 and 900.
- First element: a full-size background `<rect width="100%" height="100%" fill="#ffffff"/>` (the reader has dark page themes; the figure must stay readable).
- Font: `font-family="Inter, Helvetica, Arial, sans-serif"`, sizes 13–16 for labels, 12 minimum. Text in `#1f2937`.
- Palette: lines and axes `#374151`; series `#2563eb` (blue), `#dc2626` (red), `#059669` (green), `#d97706` (amber), `#7c3aed` (violet); light fills `#dbeafe`, `#fee2e2`, `#d1fae5`, `#fef3c7`.
- Strokes 1.5–2.5 px. Label axes with quantities and units. Keep labels inside the viewBox and off other elements; leave 16 px margins.
- Physically correct shapes: a tungsten spectrum has a continuous bremsstrahlung hump and characteristic spikes at the right energies; exponential decay curves are exponential; and so on.
- No embedded raster images, no external references, no scripts, no `<foreignObject>`.

**2. Figures from the assigned papers (0–4 per chapter, where a real image teaches better than a diagram:** an artifact, a clinical appearance, a phantom image, an equipment photo). Look at the PDF to choose. Reference it as `src="/api/img?k=phys/PHYnn-pK.webp"` (K = 1, 2, …) with your best estimate of its pixel size at about 1000 px wide (it is fitted later). The image is cropped from the PDF later and is served only behind the app's passcode. Write the caption yourself, and end it with the credit: `<span class="cap-src">Source: Huang SY et al, RadioGraphics 2015, Figure 7.</span>` inside `cap-p`. Then record it in `content/physics/PHYnn.paperfigs.json`:

```json
[
  { "file": "PHY33-p1", "pdf": "huang-et-al-2015-body-mr-imaging-artifacts-k-space-and-solutions.pdf", "page": 6, "figure": "Figure 7", "panels": "a and b", "crop": [0.08, 0.06, 0.52, 0.41], "note": "wraparound on coronal image" }
]
```

`page` is the 1-based page of the PDF file. `panels` says which panels to keep (or "all"). Write `[]` if the chapter uses none.

`crop` is the box to cut, `[left, top, right, bottom]` as fractions of the page's width and height. To find it:

1. Render the page: `osascript -l JavaScript scripts/render-page.js ~/Downloads/Physics/<pdf> <page> <your scratch dir>/page.png 1200` and look at the PNG with the Read tool. Measure the box in its pixels and divide by the image size (printed by the command).
2. Keep only the image panels you chose: no printed caption below it, no running text, no journal header or margin. Leave a little white around it (the script trims white margins).
3. Run `node scripts/crop-physics-figs.mjs PHYnn`, then look at `.cache/physics-figs/PHYnn-pK.webp` with the Read tool. Adjust and repeat until the crop is exact. The script also writes the real width and height into your `<img>`.

## Quiz

`content/physics/quiz/PHYnn.json`, **24 questions**:

```json
{
  "slot": "PHY11",
  "questions": [
    {
      "id": "PHY11-001",
      "kind": "numbers",
      "topic": "Dose Limits",
      "stem": "…",
      "options": ["…", "…", "…", "…"],
      "answer": 1,
      "explain": "…",
      "ref": "s7-4-2"
    }
  ]
}
```

- ABR Core style: single best answer, four options, one clearly correct. Short clinical vignettes where possible ("A technologist increases kV from 80 to 100 and…").
- `kind` is one of `concept`, `numbers`, `calculation`, `scenario`, `pitfall`, `regulation`. Mix them: at least 8 scenario or calculation questions, at most 6 pure recall.
- Cover the chapter's high-priority topics; no two questions test the same fact.
- Options similar in length and form; no "all of the above"/"none of the above"; distractors are plausible misconceptions.
- `answer` is the 0-based index. Spread correct answers across positions (they are reshuffled later, but write them varied).
- `explain`: 2–4 sentences, why the answer is right and why the tempting wrong ones are wrong, in your own words.
- `ref`: the id of the heading in the chapter that teaches it.
- Every fact in a question must be stated in the chapter.

## Check your work

Run `node scripts/check-physics.mjs PHYnn` and fix everything it reports. It checks markup, ids, references, figures, SVG rules, the quiz format and word count.
