// Dashboard API (/api/admin/content/...). The caller has already checked the admin session and the CSRF header.
import { HttpError } from "./core.mjs";
import { readContent, publicContent, changeContent, saveFile } from "./content.mjs";
import { readStatus, syncPharmacies } from "./pharmacies.mjs";
import { purge, htmlHeaders } from "./pages.mjs";
import { guidePage } from "../site/render.mjs";

const json = (d) => new Response(JSON.stringify(d), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
export async function adminContent(req, op, session) {
  if (req.method === "GET") {
    if (!op) return json({ doc: await readContent(), sync: await readStatus() });
    if (op === "preview") {
      const d = await readContent(), it = d.items.find((i) => i.id === new URL(req.url).searchParams.get("id"));
      if (it) return new Response(guidePage(it.draft || it.live, publicContent(d), !!it.draft), { headers: { ...htmlHeaders, "cache-control": "no-store", "x-robots-tag": "noindex" } });
    }
    throw new HttpError(404, "not_found", "غير موجود");
  }
  if (op === "file") {
    if (Number(req.headers.get("content-length")) > 5e6) throw new HttpError(413, "too_big", "الملف أكبر من 4 ميكا");
    return json(await saveFile(session.username, Buffer.from(await req.arrayBuffer())));
  }
  if (op === "sync") {
    const r = await syncPharmacies();
    if (r.ok) await purge("pharmacies");
    return json({ ...r, sync: await readStatus() });
  }
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") throw new HttpError(400, "bad_json", "طلب غير صالح");
  const doc = await changeContent(session.username, op, b);
  return json({ doc, purged: await purge("guide") });
}
