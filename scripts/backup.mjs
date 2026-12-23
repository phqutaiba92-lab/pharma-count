// Full private copy of both stores: elections (accounts, logs, results) and guide (content, history, uploaded files). Only reads.
// NETLIFY_SITE_ID=... NETLIFY_AUTH_TOKEN=... node scripts/backup.mjs
import { getStore } from "@netlify/blobs";
import fs from "node:fs/promises";
const u = process.env.LOCAL_BLOBS_URL;
await fs.mkdir("backups", { recursive: true });
for (const [name, label] of [["pharm-election-count", "election"], ["pharm-guide", "guide"]]) {
  const store = getStore(u ? { name, siteID: "local", token: "local", edgeURL: u, uncachedEdgeURL: u } : { name, siteID: process.env.NETLIFY_SITE_ID, token: process.env.NETLIFY_AUTH_TOKEN });
  const { blobs } = await store.list(), out = {};
  for (const { key } of blobs) out[key] = key.startsWith("files/") ? { base64: Buffer.from(await store.get(key, { type: "arrayBuffer" })).toString("base64") } : await store.get(key, { type: "text" });
  const f = `backups/${label}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  await fs.writeFile(f, JSON.stringify(out), { mode: 0o600 });
  console.log(`${blobs.length} records -> ${f} (private: never publish it)`);
}
