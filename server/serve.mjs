// Serves the built site (dist/) and the sync API. Run with: npm start
// Files are compressed once (Brotli, then gzip) and kept in memory, so every response after the first is instant.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { handleApi } from "./api.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const port = Number(process.env.PORT || 8000);
const host = process.env.HOST || "127.0.0.1";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const compressible = new Set([".html", ".js", ".css", ".json", ".svg"]);
const cache = new Map();

async function load(file) {
  if (cache.has(file)) return cache.get(file);
  const raw = await readFile(file);
  const ext = path.extname(file);
  const entry = { raw, ext };
  if (compressible.has(ext) && raw.length > 1024) {
    entry.br = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
    entry.gz = zlib.gzipSync(raw, { level: 9 });
  }
  cache.set(file, entry);
  return entry;
}

http
  .createServer(async (req, res) => {
    if (await handleApi(req, res)) return;
    try {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      let file = path.join(root, path.normalize(urlPath));
      if (!file.startsWith(root)) throw new Error("outside root");
      const st = await stat(file).catch(() => null);
      if (!st) file = path.join(root, "index.html");
      else if (st.isDirectory()) file = path.join(file, "index.html");
      const entry = await load(file);
      const accept = String(req.headers["accept-encoding"] || "");
      res.setHeader("Content-Type", types[entry.ext] || "application/octet-stream");
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Cache-Control", urlPath.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
      let body = entry.raw;
      if (entry.br && accept.includes("br")) (body = entry.br), res.setHeader("Content-Encoding", "br");
      else if (entry.gz && accept.includes("gzip")) (body = entry.gz), res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Content-Length", body.length);
      res.end(body);
    } catch {
      res.statusCode = 404;
      res.end("Not found");
    }
  })
  .listen(port, host, () => {
    console.log(`ABR Core reading plan: http://localhost:${port}`);
    console.log(process.env.DATABASE_URL ? "Sync: Neon connected" : "Sync: off (add DATABASE_URL to .env.local)");
  });
