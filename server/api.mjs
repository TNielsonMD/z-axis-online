// The site's API, backed by Neon Postgres:
//   /api/state     one shared progress document (ticks, section order, highlights, reading positions, quiz scores)
//   /api/articles  which papers the reader has, with word counts
//   /api/article   one paper as clean HTML (?slot=BR01)
//   /api/img       one figure as WebP (?k=pmcid/name.webp, or q/SLOT-N.webp for a quiz image)
//   /api/quiz      one paper's end-of-article quiz (?slot=BR01)
// Without DATABASE_URL, /api/state answers { configured: false } and the page saves to this browser only.
// With SYNC_KEY set (on Vercel), requests carry it in the x-sync-key header. A valid header also sets an
// HttpOnly cookie, so <img> tags, which cannot send headers, are let in too.
import { createHash, timingSafeEqual } from "node:crypto";
import zlib from "node:zlib";
import { neon } from "@neondatabase/serverless";

const digest = (s) => createHash("sha256").update(String(s)).digest();
const COOKIE = "abr_auth";
const cookieValue = (key) => createHash("sha256").update(`${key.trim()}\u0000abr-cookie`).digest("hex");
const same = (a, b) => timingSafeEqual(digest(a), digest(b));

function authorized(req, res) {
  const key = process.env.SYNC_KEY;
  if (!key) return true;
  const header = String(req.headers["x-sync-key"] ?? "").trim();
  if (header && same(header, key.trim())) {
    const secure = req.headers["x-forwarded-proto"] === "https" || process.env.VERCEL ? "; Secure" : "";
    res.setHeader("Set-Cookie", `${COOKIE}=${cookieValue(key)}; Path=/api; Max-Age=31536000; HttpOnly; SameSite=Strict${secure}`);
    return true;
  }
  const jar = String(req.headers.cookie ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
  return !!jar && same(jar[1], cookieValue(key));
}

let sql = null;
let ready = null;

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!sql) {
    sql = neon(url);
    ready = sql`CREATE TABLE IF NOT EXISTS abr_state (
      id text PRIMARY KEY,
      doc jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`;
  }
  return sql;
}

const empty = () => ({ done: {}, order: { v: [], t: 0 }, notes: {}, pos: {}, quiz: {}, sprint: { v: null, t: 0 }, psprint: { v: null, t: 0 }, catchup: { v: null, t: 0 } });

const COLORS = new Set(["yellow", "green", "blue", "pink"]);
const str = (x, max) => typeof x === "string" && x.length <= max;
const int = (x) => Number.isInteger(x) && x >= 0 && x < 1e8;

/** A highlight or underline, or null once it is removed (kept so the removal syncs too). */
function cleanNote(v) {
  if (v === null) return null;
  if (!v || !str(v.slot, 12) || !int(v.s) || !int(v.e) || v.e <= v.s || !str(v.q, 4000)) return undefined;
  const kind = v.k === "ul" ? "ul" : "hl";
  const color = COLORS.has(v.c) ? v.c : "yellow";
  const note = str(v.n, 4000) ? v.n : "";
  return { slot: v.slot, s: v.s, e: v.e, q: v.q, k: kind, c: color, n: note, at: Number.isFinite(v.at) ? v.at : 0 };
}

/** A finished quiz: score s of n, when, and the choice made per question (-1 skipped; hot spots 1 hit, 0 miss). */
function cleanQuiz(v) {
  if (v === null) return null;
  if (!v || !int(v.s) || !Number.isInteger(v.n) || v.n < 1 || v.n > 500 || v.s > v.n || !Array.isArray(v.a) || v.a.length !== v.n) return undefined;
  if (!v.a.every((x) => Number.isInteger(x) && x >= -1 && x <= 5)) return undefined;
  return { s: v.s, n: v.n, at: Number.isFinite(v.at) ? v.at : 0, a: v.a, best: Number.isInteger(v.best) && v.best >= v.s && v.best <= v.n ? v.best : v.s };
}

/** Per key the newer change wins. clean() returns undefined to drop a malformed value. */
function mergeMap(a = {}, b = {}, clean, maxKey = 64) {
  const out = { ...a };
  for (const [k, e] of Object.entries(b ?? {})) {
    if (k.length > maxKey || !e || typeof e.t !== "number") continue;
    const v = clean(e.v);
    if (v === undefined) continue;
    if (!out[k] || e.t > out[k].t) out[k] = { v, t: e.t };
  }
  return out;
}

// Same rule as the browser: per tick, highlight, reading position and for the section order, the newer change wins.
function merge(a, b) {
  const done = mergeMap(a.done, b.done, (v) => (typeof v === "boolean" ? v : undefined));
  const bo = b.order, ao = a.order ?? empty().order;
  const order = bo && Array.isArray(bo.v) && typeof bo.t === "number" && bo.t > ao.t ? { v: bo.v.filter((x) => typeof x === "string"), t: bo.t } : ao;
  const notes = mergeMap(a.notes, b.notes, cleanNote);
  const pos = mergeMap(a.pos, b.pos, (v) => (int(v) ? v : undefined));
  const quiz = mergeMap(a.quiz, b.quiz, cleanQuiz);
  // The NIS / RISC sprint and the physics book's: round and start day; a reset is just a newer value.
  const isDay = (x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  // A catch-up: the day the unread items moved to, and the slots that had been read by then.
  const okCatchup = (c) => c && isDay(c.at) && Array.isArray(c.kept) && c.kept.length <= 500 && c.kept.every((x) => str(x, 12));
  const cleanCatchup = (c) => ({ at: c.at, kept: c.kept });
  const okSprint = (v) => v === null || (v && Number.isInteger(v.round) && v.round >= 1 && v.round < 1e6 && isDay(v.start) && (v.catchup == null || okCatchup(v.catchup)));
  const pick = (as = { v: null, t: 0 }, bs) =>
    bs && typeof bs.t === "number" && bs.t > as.t && okSprint(bs.v) ? { v: bs.v && { round: bs.v.round, start: bs.v.start, ...(bs.v.catchup ? { catchup: cleanCatchup(bs.v.catchup) } : {}) }, t: bs.t } : as;
  const ac = a.catchup ?? empty().catchup, bc = b.catchup;
  const catchup = bc && typeof bc.t === "number" && bc.t > ac.t && (bc.v === null || okCatchup(bc.v)) ? { v: bc.v && cleanCatchup(bc.v), t: bc.t } : ac;
  return { done, order, notes, pos, quiz, sprint: pick(a.sprint, b.sprint), psprint: pick(a.psprint, b.psprint), catchup };
}

async function read(sql) {
  await ready;
  const rows = await sql`SELECT doc FROM abr_state WHERE id = 'default'`;
  return { ...empty(), ...(rows[0]?.doc ?? {}) };
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

/** JSON compressed for the wire (Brotli when the browser takes it), with an ETag so repeat visits cost a 304. */
function sendCached(req, res, body, etag, cacheControl) {
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("ETag", etag);
  res.setHeader("Vary", "Accept-Encoding, Cookie, x-sync-key");
  if (req.headers["if-none-match"] === etag) {
    res.statusCode = 304;
    res.end();
    return;
  }
  let data = Buffer.from(JSON.stringify(body));
  const accept = String(req.headers["accept-encoding"] ?? "");
  res.setHeader("Content-Type", "application/json");
  if (accept.includes("br")) {
    data = zlib.brotliCompressSync(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } });
    res.setHeader("Content-Encoding", "br");
  } else if (accept.includes("gzip")) {
    data = zlib.gzipSync(data, { level: 6 });
    res.setHeader("Content-Encoding", "gzip");
  }
  res.statusCode = 200;
  res.setHeader("Content-Length", data.length);
  res.end(data);
}

let library = null;
async function libraryReady(sql) {
  library ??= Promise.all([
    sql`CREATE TABLE IF NOT EXISTS abr_articles (
      slot text PRIMARY KEY, pmcid text NOT NULL, source text NOT NULL, title text NOT NULL,
      meta jsonb NOT NULL, html text NOT NULL, words int NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`,
    sql`CREATE TABLE IF NOT EXISTS abr_images (
      k text PRIMARY KEY, slot text NOT NULL, w int NOT NULL, h int NOT NULL, bytes bytea NOT NULL)`,
    sql`CREATE TABLE IF NOT EXISTS abr_quiz (
      slot text PRIMARY KEY, questions jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`,
  ]).catch((e) => {
    library = null;
    throw e;
  });
  return library;
}

async function handleLibrary(req, res, path, sql) {
  if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });
  await libraryReady(sql);
  const q = new URL(req.url, "http://x").searchParams;
  if (path === "/api/articles") {
    const rows = await sql`SELECT slot, words, extract(epoch FROM updated_at)::bigint AS t FROM abr_articles ORDER BY slot`;
    const etag = `W/"lib-${rows.length}-${Math.max(0, ...rows.map((r) => Number(r.t)))}"`;
    return sendCached(req, res, Object.fromEntries(rows.map((r) => [r.slot, r.words])), etag, "private, no-cache");
  }
  if (path === "/api/article") {
    const slot = q.get("slot") ?? "";
    if (!/^[A-Z]{1,4}\d{1,3}$/.test(slot)) return send(res, 400, { error: "bad slot" });
    const rows = await sql`SELECT slot, title, meta, html, words, extract(epoch FROM updated_at)::bigint AS t FROM abr_articles WHERE slot = ${slot}`;
    if (!rows.length) return send(res, 404, { error: "not imported" });
    const { t, ...article } = rows[0];
    return sendCached(req, res, article, `W/"${slot}-${t}"`, "private, no-cache");
  }
  if (path === "/api/quiz") {
    const slot = q.get("slot") ?? "";
    if (!/^[A-Z]{1,4}\d{1,3}$/.test(slot)) return send(res, 400, { error: "bad slot" });
    const rows = await sql`SELECT questions, extract(epoch FROM updated_at)::bigint AS t FROM abr_quiz WHERE slot = ${slot}`;
    if (!rows.length) return send(res, 404, { error: "no quiz yet" });
    return sendCached(req, res, { slot, questions: rows[0].questions }, `W/"q-${slot}-${rows[0].t}"`, "private, no-cache");
  }
  // /api/img: a figure never changes once imported, so the browser keeps it for good.
  const k = q.get("k") ?? "";
  if (!/^(\d+|q|phys)\/[\w.-]+\.webp$/.test(k)) return send(res, 400, { error: "bad key" });
  const etag = `"${createHash("sha1").update(k).digest("hex").slice(0, 16)}"`;
  if (req.headers["if-none-match"] === etag) {
    res.statusCode = 304;
    res.end();
    return;
  }
  const rows = await sql`SELECT bytes FROM abr_images WHERE k = ${k}`;
  if (!rows.length) return send(res, 404, { error: "no such image" });
  const bytes = Buffer.from(rows[0].bytes);
  res.statusCode = 200;
  res.setHeader("Content-Type", "image/webp");
  res.setHeader("Content-Length", bytes.length);
  res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
  res.setHeader("ETag", etag);
  res.end(bytes);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 1_000_000) reject(new Error("too large"));
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

/** Returns true when it handled the request. */
export async function handleApi(req, res) {
  const path = (req.url || "").split("?")[0];
  const isLibrary = path === "/api/articles" || path === "/api/article" || path === "/api/img" || path === "/api/quiz";
  if (path !== "/api/state" && !isLibrary) return false;
  if (!authorized(req, res)) {
    await new Promise((r) => setTimeout(r, 600)); // slows down guessing
    send(res, 401, { error: "passcode required" });
    return true;
  }
  const sql = db();
  if (!sql) {
    send(res, isLibrary ? 503 : 200, { configured: false });
    return true;
  }
  try {
    if (isLibrary) await handleLibrary(req, res, path, sql);
    else if (req.method === "GET") {
      send(res, 200, await read(sql));
    } else if (req.method === "PUT") {
      const incoming = JSON.parse(await readBody(req));
      const merged = merge(await read(sql), incoming);
      await sql`INSERT INTO abr_state (id, doc, updated_at) VALUES ('default', ${JSON.stringify(merged)}::jsonb, now())
                ON CONFLICT (id) DO UPDATE SET doc = EXCLUDED.doc, updated_at = now()`;
      send(res, 200, merged);
    } else {
      send(res, 405, { error: "method not allowed" });
    }
  } catch (err) {
    console.error("[api]", err?.message ?? err);
    send(res, 502, { error: "database unavailable" });
  }
  return true;
}
