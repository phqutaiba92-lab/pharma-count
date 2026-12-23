// Local test harness: Netlify Blobs local server (with atomic conditional writes, like production)
// + static files + the API function. Usage: node tests/dev-server.mjs [port]
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { BlobsServer } from "@netlify/blobs/server";

const PORT = Number(process.argv[2] || process.env.PORT || 8888);
const ROOT = path.resolve(import.meta.dirname, "..");
const blobsDir = path.join(ROOT, ".local-blobs");
if (process.env.FRESH) await fs.rm(blobsDir, { recursive: true, force: true });
const blobs = new BlobsServer({ directory: blobsDir, token: "local" });
const { port: bport } = await blobs.start();

// Serialize writes so ETag check+write is atomic (as it is on Netlify)
let chain = Promise.resolve();
const proxy = http.createServer((req, res) => {
  const go = () => new Promise((done) => {
    const p = http.request({ host: "127.0.0.1", port: bport, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers); r.pipe(res); r.on("end", done);
    });
    p.on("error", () => { res.writeHead(502); res.end(); done(); });
    req.pipe(p);
  });
  if (req.method === "PUT" || req.method === "DELETE") chain = chain.then(go); else go();
});
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
process.env.LOCAL_BLOBS_URL = `http://127.0.0.1:${proxy.address().port}`;
process.env.ADMIN_USERNAME ??= "admin";
process.env.ADMIN_PASSWORD ??= "local-admin-pass-123";

const { default: api } = await import("../netlify/functions/api.mjs");
const { default: pharmacies } = await import("../netlify/functions/pharmacies.mjs");
const { default: pages, config: pagesConfig } = await import("../netlify/functions/pages.mjs");
const { default: files } = await import("../netlify/functions/files.mjs");
const routed = (p) => pagesConfig.path.some((x) => (x.endsWith("/*") ? p.startsWith(x.slice(0, -1)) : x === p));
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".xml": "application/xml", ".txt": "text/plain" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith("/api/")) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const request = new Request(url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
    const r = await api(request, { ip: req.headers["x-test-ip"] || req.socket.remoteAddress });
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  const fn = url.pathname === "/data/pharmacies.json" ? pharmacies : url.pathname.startsWith("/files/") ? files : routed(url.pathname) ? pages : null;
  if (fn) {
    const r = await fn(new Request(url));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let f = path.join(ROOT, "dist", url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname));
  if (!path.extname(f)) f += ".html"; // same as Netlify's pretty URLs
  if (!f.startsWith(path.join(ROOT, "dist"))) { res.writeHead(403); return res.end(); }
  try {
    const data = await fs.readFile(f);
    // same policy as netlify.toml, so the tests catch anything it would block
    const csp = url.pathname.startsWith("/admin") && (await fs.readFile(path.join(ROOT, "netlify.toml"), "utf8")).match(/Content-Security-Policy = "(.*)"/)[1];
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream", ...(csp && { "content-security-policy": csp }) });
    res.end(data);
  } catch { res.writeHead(404); res.end("not found"); }
}).listen(PORT, () => console.log(`dev server http://localhost:${PORT}`));
