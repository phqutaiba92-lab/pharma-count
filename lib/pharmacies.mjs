// Pharmacy names: read the syndicate's public list, keep the last good copy, never replace it with a bad one.
import { getStore } from "@netlify/blobs";

const SOURCE = "https://iraqipharm.org/API/DisplayAPI/GetAllPharmacies";
export const SOURCE_PAGE = "https://iraqipharm.org/IDManagement/Display/pharmacy";
const MIN_ROWS = 1000;       // an "OK" answer with fewer rows is treated as a source error
const MAX_DROP = 0.2;        // refuse a list more than 20% smaller than the last good one
const RETRY_MS = 5 * 60_000; // wait between on-demand attempts

// Separate from the election store, which this file never opens.
export function guideStore() {
  const u = process.env.LOCAL_BLOBS_URL;
  if (u) return getStore({ name: "pharm-guide", siteID: "local", token: "local", edgeURL: u, uncachedEdgeURL: u, consistency: "strong" });
  return getStore({ name: "pharm-guide", consistency: "strong" });
}

export function parseSource(rows, prevCount = 0) {
  if (!Array.isArray(rows)) throw new Error("bad_format");
  const govs = [], at = new Map(), items = [], seen = new Set();
  for (const r of rows) {
    // copy only the two public fields, whatever else the source may add later
    const name = typeof r?.NameAr === "string" ? r.NameAr.replace(/\s+/g, " ").trim() : "";
    const gov = typeof r?.GovernName === "string" ? r.GovernName.replace(/\s+/g, " ").trim() : "";
    if (!name || !gov || name.length > 200) continue;
    if (!at.has(gov)) { at.set(gov, govs.length); govs.push(gov); }
    const key = name + "|" + gov;
    if (seen.has(key)) continue; // identical rows add nothing to a name check
    seen.add(key);
    items.push([name, at.get(gov)]);
  }
  if (items.length < MIN_ROWS) throw new Error("too_few_rows");
  if (prevCount && items.length < prevCount * (1 - MAX_DROP)) throw new Error("suspicious_drop");
  return { govs, items, count: items.length, sourceRows: rows.length };
}

export const readSnapshot = () => guideStore().get("pharmacies/current", { type: "json" });
export const readStatus = async () => (await guideStore().get("pharmacies/status", { type: "json" })) || {};

export async function syncPharmacies() {
  const s = guideStore(), startedAt = new Date().toISOString();
  const [prev, status] = [await readSnapshot(), await readStatus()];
  try {
    const r = await fetch(process.env.PHARM_SOURCE_URL || SOURCE, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error("http_" + r.status);
    const data = parseSource(await r.json().catch(() => { throw new Error("bad_format"); }), prev?.count);
    const snap = { syncedAt: new Date().toISOString(), ...data };
    await s.setJSON("pharmacies/current", snap);
    await s.setJSON("pharmacies/status", { ok: true, lastAttempt: startedAt, lastSuccess: snap.syncedAt, count: snap.count, failures: 0 });
    return { ok: true, count: snap.count };
  } catch (e) {
    const known = /^(http_\d+|bad_format|too_few_rows|suspicious_drop)$/.test(e?.message);
    const error = known ? e.message : e?.name === "TimeoutError" ? "timeout" : "unreachable";
    console.error("pharmacy sync failed:", error);
    await s.setJSON("pharmacies/status", { ...status, ok: false, lastAttempt: startedAt, error, failures: (status.failures || 0) + 1 });
    return { ok: false, error };
  }
}

const json = (data, status, cache) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...cache } });
const NO_STORE = { "cache-control": "no-store" };

export async function pharmaciesResponse() {
  try {
    let snap = await readSnapshot(), status = await readStatus();
    if (!snap && !(Date.now() - Date.parse(status.lastAttempt || 0) < RETRY_MS)) { // first visit after a new setup
      await syncPharmacies();
      [snap, status] = [await readSnapshot(), await readStatus()];
    }
    if (!snap) return json({ error: "source_unavailable" }, 503, NO_STORE);
    return json({ ...snap, sync: { ok: !!status.ok, lastAttempt: status.lastAttempt } }, 200, {
      "cache-control": "public, max-age=300",
      "netlify-cdn-cache-control": "public, durable, s-maxage=1800, stale-while-revalidate=86400",
      "netlify-cache-tag": "pharmacies",
    });
  } catch (e) {
    console.error("pharmacies read failed", e?.message);
    return json({ error: "source_unavailable" }, 503, NO_STORE);
  }
}
