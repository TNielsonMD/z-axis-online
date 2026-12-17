// Loads the end-of-article quizzes in content/quiz/*.json into Neon.
//   node --env-file=.env.local scripts/ingest-quiz.mjs [SLOTS]
// Each question's options are shuffled (the same way every run, unless the file marks them "fixed"), and an
// image question's panel is cut out of the stored figure and saved as its own WebP (q/SLOT-N.webp).
// Check the files first with scripts/check-quiz.mjs.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import sharp from "sharp";

const DIR = "content/quiz";
const sql = neon(process.env.DATABASE_URL);
const args = process.argv.slice(2);
const slots = args.length ? args : fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();

/** A small seeded generator, so a quiz's option order only changes when its text does. */
function rng(seed) {
  let a = createHash("sha256").update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

await sql`CREATE TABLE IF NOT EXISTS abr_quiz (
  slot text PRIMARY KEY, questions jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`;

let total = 0;
for (const slot of slots) {
  const file = JSON.parse(fs.readFileSync(path.join(DIR, `${slot}.json`), "utf8"));
  const [art] = await sql`SELECT meta FROM abr_articles WHERE slot = ${slot}`;
  if (!art) {
    console.log(`  ${slot}: paper not imported, skipped`);
    continue;
  }
  const toc = Object.fromEntries((art.meta.toc || []).map((t) => [t.id, t.title.replace(/\.$/, "")]));
  const out = [];
  for (const [i, q] of file.questions.entries()) {
    const n = i + 1;
    // A paper without headings can only point at its back matter; a link there helps no one, so drop it.
    const title = toc[q.ref] || "";
    const back = /^(ack|references?)$/i.test(q.ref) || /acknowledg|reference|declaration|funding|conflict/i.test(title);
    const item = { kind: q.kind, stem: q.stem, explain: q.explain, ref: back ? "" : q.ref, refTitle: back ? "" : title };
    if (q.image) {
      const [fig] = await sql`SELECT w, h, bytes FROM abr_images WHERE k = ${q.image.src}`;
      if (!fig) throw new Error(`${slot} Q${n}: figure ${q.image.src} is not in the database`);
      if (q.image.crop) {
        const [x0, y0, x1, y1] = q.image.crop;
        const left = Math.round(fig.w * x0), top = Math.round(fig.h * y0);
        const region = { left, top, width: Math.max(1, Math.min(fig.w - left, Math.round(fig.w * x1) - left)), height: Math.max(1, Math.min(fig.h - top, Math.round(fig.h * y1) - top)) };
        const { data, info } = await sharp(Buffer.from(fig.bytes)).extract(region).resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
        const k = `q/${slot}-${n}.webp`;
        await sql`INSERT INTO abr_images (k, slot, w, h, bytes) VALUES (${k}, ${slot}, ${info.width}, ${info.height}, ${"\\x" + data.toString("hex")}::bytea)
                  ON CONFLICT (k) DO UPDATE SET w = EXCLUDED.w, h = EXCLUDED.h, bytes = EXCLUDED.bytes`;
        item.img = { k, w: info.width, h: info.height, alt: q.image.alt };
      } else item.img = { k: q.image.src, w: fig.w, h: fig.h, alt: q.image.alt };
    }
    if (q.kind === "hotspot") item.spot = q.spot;
    else {
      let order = q.options.map((_, j) => j);
      if (!q.fixed) {
        const r = rng(`${slot}|${q.stem}`);
        for (let j = order.length - 1; j > 0; j--) {
          const k = Math.floor(r() * (j + 1));
          [order[j], order[k]] = [order[k], order[j]];
        }
      }
      item.options = order.map((j) => q.options[j]);
      item.answer = order.indexOf(q.answer);
    }
    out.push(item);
  }
  await sql`INSERT INTO abr_quiz (slot, questions, updated_at) VALUES (${slot}, ${JSON.stringify(out)}::jsonb, now())
            ON CONFLICT (slot) DO UPDATE SET questions = EXCLUDED.questions, updated_at = now()`;
  total += out.length;
  console.log(`  ${slot}: ${out.length} questions, ${out.filter((x) => x.img).length} with images`);
}
console.log(`Loaded ${total} questions from ${slots.length} quizzes.`);
