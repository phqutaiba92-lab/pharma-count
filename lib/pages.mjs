// Pages whose content comes from the dashboard. Cached on the CDN and purged after every change.
import { purgeCache } from "@netlify/functions";
import election from "../data/election-25.mjs";
import * as R from "../site/render.mjs";
import { readContent, publicContent } from "./content.mjs";

const SEC = { "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "DENY", "permissions-policy": "camera=(), microphone=(), geolocation=()" };
export const htmlHeaders = { "content-type": "text/html; charset=utf-8", ...SEC };
let last = null; // last good copy in this instance

export async function pageResponse(req) {
  const url = new URL(req.url), path = decodeURI(url.pathname).replace(/\/+$/, "") || "/";
  if (path.endsWith(".html")) return new Response(null, { status: 301, headers: { location: path.slice(0, -5) } });
  try { last = publicContent(await readContent()); } catch (e) {
    console.error("content read failed", e?.message);
    // never fall back to the built-in content here: it may be older than what was published
    if (!last) return new Response(R.unavailable(), { status: 503, headers: { ...htmlHeaders, "cache-control": "no-store", "retry-after": "30" } });
  }
  const c = last, t = path.startsWith("/guide/") && c.transactions.find((x) => x.id === path.slice(7));
  const html = path === "/" ? R.home(election, c) : path === "/guide" ? R.guideIndex(c) : path === "/updates" ? R.updatesPage(c) : path === "/sitemap.xml" ? R.sitemap(c) : t ? R.guidePage(t, c) : null;
  return new Response(html ?? R.notFound(), { status: html ? 200 : 404, headers: { ...htmlHeaders, ...(path === "/sitemap.xml" && { "content-type": "application/xml; charset=utf-8" }),
    "cache-control": "public, max-age=0, must-revalidate", "netlify-cdn-cache-control": "public, durable, s-maxage=300, stale-while-revalidate=3600", "netlify-cache-tag": "guide", "netlify-vary": "query=_" } });
}
/** Returns false when the purge failed: the change then shows within about 5 minutes instead of at once. */
export async function purge(tag) {
  if (process.env.LOCAL_BLOBS_URL) return true;
  try { await purgeCache({ tags: [tag] }); return true; } catch (e) { console.error("purge failed", e?.message); return false; }
}
