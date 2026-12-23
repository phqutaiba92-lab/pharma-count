// Full private copy of the election store (accounts, logs, results). Read-only on Netlify.
// NETLIFY_SITE_ID=... NETLIFY_AUTH_TOKEN=... node scripts/backup.mjs
import { getStore } from "@netlify/blobs";
import fs from "node:fs/promises";
const u = process.env.LOCAL_BLOBS_URL;
const store = getStore(u ? { name: "pharm-election-count", siteID: "local", token: "local", edgeURL: u, uncachedEdgeURL: u }
  : { name: "pharm-election-count", siteID: process.env.NETLIFY_SITE_ID, token: process.env.NETLIFY_AUTH_TOKEN });
const { blobs } = await store.list(), out = {};
for (const { key } of blobs) out[key] = await store.get(key, { type: "text" });
await fs.mkdir("backups", { recursive: true });
const f = `backups/election-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
await fs.writeFile(f, JSON.stringify(out), { mode: 0o600 });
console.log(`${blobs.length} records -> ${f} (private: contains password hashes, never publish it)`);
