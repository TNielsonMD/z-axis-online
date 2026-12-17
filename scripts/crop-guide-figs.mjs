// Cuts the study guides' figures out of rendered page images and saves them as WebP for the reader.
//
//   node scripts/crop-guide-figs.mjs <pages-dir>
//
// <pages-dir> holds the guides' pages as PNG, named nis-p05.png, risc-p51.png and so on (1300 px wide works
// well). Each content/guide/<CHAPTER>.figs.json lists its figures: { file, page, crop: [left, top, right, bottom] }
// with the crop in fractions of the page. Output: public/guide/img/<file>.webp, and every image's size in
// content/guide/figsizes.json, which the site uses to give each <img> its width and height.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const pages = process.argv[2];
if (!pages) {
  console.error("usage: node scripts/crop-guide-figs.mjs <pages-dir>");
  process.exit(1);
}
const root = path.resolve(import.meta.dirname, "..");
const guide = path.join(root, "content/guide");
const out = path.join(root, "public/guide/img");
fs.mkdirSync(out, { recursive: true });

const sizes = {};
let failed = 0;
for (const f of fs.readdirSync(guide).filter((f) => f.endsWith(".figs.json")).sort()) {
  const figs = JSON.parse(fs.readFileSync(path.join(guide, f), "utf8"));
  for (const fig of figs) {
    const src = path.join(pages, `${fig.page}.png`);
    const meta = await sharp(src).metadata();
    const [l, t, r, b] = fig.crop;
    const left = Math.max(0, Math.round(l * meta.width));
    const top = Math.max(0, Math.round(t * meta.height));
    const width = Math.min(meta.width - left, Math.round((r - l) * meta.width));
    const height = Math.min(meta.height - top, Math.round((b - t) * meta.height));
    // Trim the white margin left inside a generous crop, then keep it at most 1000 px wide.
    if (!(l >= 0 && t >= 0 && r <= 1 && b <= 1 && r > l && b > t) || width < 8 || height < 8) {
      console.error(`${fig.file}: bad crop ${JSON.stringify(fig.crop)}, skipped`);
      failed++;
      continue;
    }
    // Two pipelines: sharp would otherwise trim the whole page before cutting the figure out.
    const cut = await sharp(src).extract({ left, top, width, height }).png().toBuffer();
    const trimmed = await sharp(cut).trim({ background: "#ffffff", threshold: 12 }).toBuffer();
    // ...and give the picture a little white margin back, so labels don't touch its edge.
    const buf = await sharp(trimmed).extend({ top: 14, bottom: 14, left: 14, right: 14, background: "#ffffff" }).toBuffer();
    const img = sharp(buf).resize({ width: 1000, withoutEnlargement: true }).webp({ quality: 82 });
    const info = await img.toFile(path.join(out, `${fig.file}.webp`));
    sizes[fig.file] = [info.width, info.height];
    console.log(`${fig.file}: ${info.width}x${info.height}, ${Math.round(info.size / 1024)} KB`);
  }
}
fs.writeFileSync(path.join(guide, "figsizes.json"), JSON.stringify(sizes, null, 1) + "\n");
console.log(`${Object.keys(sizes).length} figures${failed ? `, ${failed} skipped` : ""}`);
if (failed) process.exitCode = 1;
