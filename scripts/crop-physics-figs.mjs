// Cuts the physics book's paper figures out of the RadioGraphics PDFs.
//
//   node scripts/crop-physics-figs.mjs [PHY07 PHY33 …]                 crop to .cache/physics-figs/ and fix sizes
//   node --env-file=.env.local scripts/crop-physics-figs.mjs --upload    …and store them in Neon (abr_images, key phys/<file>.webp)
//
// Each content/physics/PHYnn.paperfigs.json lists { file, pdf, page, figure, panels, crop: [left, top, right, bottom], note },
// the crop in fractions of the page (0–1), the page 1-based. Pages are rendered with macOS PDFKit (scripts/render-page.js),
// cached in .cache/physics-pages/. The <img> of each figure in the chapter gets the cropped image's real width and height.
// The figures are not shipped with the site: /api/img serves them only after the passcode.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIR = path.join(ROOT, "content/physics/master");
const PDFS = process.env.PHYSICS_PDFS ?? path.join(os.homedir(), "Downloads/Physics");
const PAGES = path.join(ROOT, ".cache/physics-pages");
const OUT = path.join(ROOT, ".cache/physics-figs");
fs.mkdirSync(PAGES, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const args = process.argv.slice(2);
const upload = args.includes("--upload");
const only = new Set(args.filter((a) => /^PHY\d\d$/.test(a)));
const files = fs.readdirSync(DIR).filter((f) => /^PHY\d\d\.paperfigs\.json$/.test(f) && (!only.size || only.has(f.slice(0, 5)))).sort();

function pagePng(pdf, page) {
  const out = path.join(PAGES, `${pdf.replace(/\.pdf$/, "")}-p${page}.png`);
  if (!fs.existsSync(out)) execFileSync("osascript", ["-l", "JavaScript", path.join(ROOT, "scripts/render-page.js"), path.join(PDFS, pdf), String(page), out, "1800"], { stdio: "pipe" });
  return out;
}

let sql = null;
if (upload) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set (run with --env-file=.env.local)");
  const { neon } = await import("@neondatabase/serverless");
  sql = neon(process.env.DATABASE_URL);
}

let made = 0, failed = 0;
for (const f of files) {
  const slot = f.slice(0, 5);
  const figs = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
  const htmlPath = path.join(DIR, `${slot}.html`);
  let html = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, "utf8") : "";
  for (const fig of figs) {
    const c = fig.crop;
    if (!Array.isArray(c) || c.length !== 4 || !(c[0] >= 0 && c[1] >= 0 && c[2] <= 1 && c[3] <= 1 && c[2] > c[0] && c[3] > c[1])) {
      console.error(`${fig.file}: needs "crop": [left, top, right, bottom] in fractions of the page, got ${JSON.stringify(c)}`);
      failed++;
      continue;
    }
    let src;
    try {
      src = pagePng(fig.pdf, fig.page);
    } catch (e) {
      console.error(`${fig.file}: cannot render ${fig.pdf} page ${fig.page}: ${String(e.stderr ?? e.message).trim()}`);
      failed++;
      continue;
    }
    const meta = await sharp(src).metadata();
    const left = Math.round(c[0] * meta.width), top = Math.round(c[1] * meta.height);
    const width = Math.min(meta.width - left, Math.round((c[2] - c[0]) * meta.width));
    const height = Math.min(meta.height - top, Math.round((c[3] - c[1]) * meta.height));
    // Two pipelines: sharp would otherwise trim the whole page before cutting the figure out.
    const cut = await sharp(src).extract({ left, top, width, height }).png().toBuffer();
    const trimmed = await sharp(cut).trim({ background: "#ffffff", threshold: 12 }).toBuffer();
    const padded = await sharp(trimmed).extend({ top: 12, bottom: 12, left: 12, right: 12, background: "#ffffff" }).toBuffer();
    const { data, info } = await sharp(padded).resize({ width: 1000, withoutEnlargement: true }).webp({ quality: 84 }).toBuffer({ resolveWithObject: true });
    fs.writeFileSync(path.join(OUT, `${fig.file}.webp`), data);
    // The chapter's <img> gets the real size, so the reader can fit it to a page before it loads.
    const re = new RegExp(`(<img src="/api/img\\?k=phys/${fig.file}\\.webp") width="\\d+" height="\\d+"`);
    if (re.test(html)) html = html.replace(re, `$1 width="${info.width}" height="${info.height}"`);
    else console.error(`${fig.file}: no <img src="/api/img?k=phys/${fig.file}.webp" width=… height=…> in ${slot}.html`);
    if (sql) {
      const key = `phys/${fig.file}.webp`;
      await sql`INSERT INTO abr_images (k, slot, w, h, bytes) VALUES (${key}, ${slot}, ${info.width}, ${info.height}, ${"\\x" + data.toString("hex")}::bytea)
        ON CONFLICT (k) DO UPDATE SET slot = EXCLUDED.slot, w = EXCLUDED.w, h = EXCLUDED.h, bytes = EXCLUDED.bytes`;
    }
    console.log(`${fig.file}: ${info.width}x${info.height}, ${Math.round(data.length / 1024)} KB → ${path.relative(ROOT, path.join(OUT, fig.file + ".webp"))}${sql ? " (uploaded)" : ""}`);
    made++;
  }
  if (html) fs.writeFileSync(htmlPath, html);
}
console.log(`${made} figure(s)${failed ? `, ${failed} failed` : ""}${upload ? ", uploaded" : ""}`);
if (failed) process.exitCode = 1;
