// Editable site content (transactions, news, categories, links): one JSON document in the "pharm-guide" store.
// data/guide.mjs is only the starting content: after the first save from /admin, the stored document is the truth.
import crypto from "node:crypto";
import { guideStore } from "./pharmacies.mjs";
import { HttpError } from "./core.mjs";
import { CATEGORIES, TRANSACTIONS, UPDATES, LINKS, CHECKED, HELPS } from "../data/guide.mjs";

const KEY = "content/current", MAX_FILE = 4 * 1024 * 1024;
export const seed = () => structuredClone({
  v: 0, updatedAt: null, categories: CATEGORIES, links: LINKS.map(([title, url]) => ({ title, url })),
  items: TRANSACTIONS.map((t) => ({ id: t.id, rev: 0, live: { ...t, checked: CHECKED }, draft: null })),
  news: UPDATES.map((u, i) => ({ id: "n" + (i + 1), rev: 0, live: true, ...u })), log: [],
  helps: HELPS.map((x) => ({ rev: 0, ...x })),
});

export const readContent = async () => (await guideStore().get(KEY, { type: "json" })) || seed();
/** What visitors may see: drafts, hidden news and the log never leave this function. */
export const publicContent = (d) => ({
  categories: d.categories, links: d.links, helps: d.helps, transactions: d.items.filter((i) => i.live).map((i) => i.live),
  updates: d.news.filter((n) => n.live).map(({ title, text, date, url }) => ({ title, text, date, url })).sort((a, b) => b.date.localeCompare(a.date)),
});

// ---------- validation ----------
const bad = (m) => new HttpError(400, "invalid", m);
const str = (v, max, name) => {
  const s = String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
  if (s.length > max) throw bad(`${name}: النص طويل (الحد ${max} حرف)`);
  return s;
};
const lines = (v, name) => {
  const a = (Array.isArray(v) ? v : []).map((x) => str(x, 1000, name)).filter(Boolean);
  if (a.length > 60) throw bad(`${name}: العدد كبير`);
  return a;
};
const rows = (v) => (Array.isArray(v) ? v.slice(0, 60) : []).map((x) => (x && typeof x === "object" ? x : {}));
const FILE = /^\/((forms|samples)\/[\w-]+\.(jpg|png)|files\/[a-f0-9]{24}\.(jpg|png|pdf))$/;
const link = (v, name) => {
  const s = str(v, 600, name);
  if (!s || /^\/(?!\/)[\w\-/.#?=&%]*$/.test(s)) return s;
  try { const u = new URL(s); if (u.protocol === "https:" || u.protocol === "http:") return u.href; } catch {}
  throw bad(`${name}: الرابط غير صالح، لازم يبدأ بـ https://`);
};
const date = (v, name) => {
  const s = str(v, 10, name);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || new Date(s + "T00:00:00Z").toJSON()?.slice(0, 10) !== s) throw bad(`${name}: تاريخ غير صالح`);
  return s;
};

export function cleanItem(b, id, categories) {
  const t = { id, cat: str(b.cat, 60, "القسم"), title: str(b.title, 120, "الاسم"), status: str(b.status, 10, "الحالة"), checked: date(b.checked, "آخر تحقق"),
    top: b.top === true, names: b.names === true, words: str(b.words, 300, "كلمات البحث"), about: str(b.about, 1500, "الشرح"),
    docs: rows(b.docs).map((d) => ({ text: str(d.text, 1000, "المستمسكات"), ...(/^[a-z0-9-]{1,50}$/.test(d.help || "") && { help: d.help }) })).filter((d) => d.text), docsNote: str(b.docsNote, 1500, "ملاحظة المستمسكات"), steps: lines(b.steps, "الخطوات"), legal: lines(b.legal, "النصوص القانونية"),
    fees: str(b.fees, 300, "الرسوم"), office: str(b.office, 300, "الجهة"),
    forms: rows(b.forms).filter((f) => f.file).map((f) => {
      if (!FILE.test(f.file)) throw bad("النماذج: ملف غير معروف");
      return { file: f.file, title: str(f.title, 150, "اسم النموذج") || "نموذج" };
    }),
    faq: rows(b.faq).map((f) => [str(f[0], 300, "السؤال"), str(f[1], 1500, "الجواب")]).filter((f) => f[0] && f[1]),
    sources: rows(b.sources).map((s) => ({ title: str(s.title, 250, "المصدر"), url: link(s.url, "رابط المصدر"), date: date(s.date, "تاريخ التعليمات") })).filter((s) => s.title || s.url).map((s) => ({ ...s, title: s.title || s.url })),
  };
  const o = b.online || {}, url = link(o.url, "رابط التقديم");
  if (url) t.online = { url, title: str(o.title, 150, "اسم رابط التقديم") || "التقديم الإلكتروني" };
  if (!t.title) throw bad("اكتب اسم المعاملة");
  if (!categories.some((c) => c.id === t.cat)) throw bad("اختر القسم");
  if (!["ok", "confirm", "form", "none"].includes(t.status)) throw bad("اختر حالة التوثيق");
  for (const k of Object.keys(t)) if ((Array.isArray(t[k]) && !t[k].length) || t[k] === "" || t[k] === false) if (k !== "sources") delete t[k];
  return t;
}
/** Nothing goes public as a requirement without a source behind it. */
export function checkPublishable(t) {
  const facts = t.docs || t.docsNote || t.steps || t.legal || t.fees;
  if (!t.about) throw bad("اكتب شرح المعاملة قبل النشر");
  if (!t.office && t.status !== "none") throw bad("اكتب الجهة التي تُراجع قبل النشر");
  if (t.status === "none" && facts) throw bad("الحالة «لم نجد تعليمات» لكن بيها مستمسكات أو خطوات أو رسوم. غيّر الحالة أو احذفها");
  if (t.status !== "none" && !t.sources.length) throw bad("اكتب المصدر قبل النشر، حتى لو كان «مراجعة مباشرة للنقابة»");
  if (t.status === "form" && !t.forms) throw bad("الحالة «نموذج فقط» لكن ماكو نموذج مرفوع");
  if (t.status === "ok" && !t.checked) throw bad("اكتب تاريخ آخر تحقق حتى تصير «مؤكدة»");
}

// ---------- writing ----------
/** fn(doc) changes the document and returns {text, title, undo?}: the log entry, plus what "undo" would bring back. */
async function write(user, fn) {
  const s = guideStore();
  for (let i = 0; i < 8; i++) {
    const cur = await s.getWithMetadata(KEY, { type: "json" });
    const d = cur ? cur.data : seed(), { undo, ...entry } = await fn(d);
    d.v += 1; d.updatedAt = new Date().toISOString();
    // a unique key, saved before the change, so an undo never points to missing or wrong data
    const undoKey = undo && crypto.randomBytes(12).toString("hex");
    if (undoKey) await s.setJSON("history/" + undoKey, undo);
    d.log = [{ v: d.v, t: d.updatedAt, by: user, ...entry, ...(undoKey && { undo: undoKey }) }, ...d.log].slice(0, 300);
    if ((await s.setJSON(KEY, d, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true })).modified) return d;
    if (undoKey) await s.delete("history/" + undoKey);
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 60));
  }
  throw new HttpError(503, "busy", "الخادم مشغول، أعد المحاولة");
}
const find = (list, b) => {
  const x = list.find((i) => i.id === b.id);
  if (!x) throw new HttpError(404, "not_found", "غير موجود، يمكن انحذف");
  if (x.rev !== b.rev) throw new HttpError(409, "conflict", "انعدّل من نافذة ثانية. حدّث الصفحة وأعد التعديل");
  x.rev += 1;
  return x;
};
const newId = (list, p) => { let id; do id = p + crypto.randomBytes(3).toString("hex"); while (list.some((i) => i.id === id)); return id; };

const OPS = {
  item: (d, b) => {
    let it, undo;
    if (b.isNew) {
      const slug = str(b.id, 50, "رابط الصفحة").toLowerCase();
      if (slug && !/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw bad("رابط الصفحة: حروف إنكليزية صغيرة وأرقام وشارحة فقط");
      if (d.items.some((i) => i.id === slug)) throw bad("رابط الصفحة مستخدم لمعاملة ثانية");
      d.items.push((it = { id: slug || newId(d.items, "t-"), rev: 1, live: null, draft: null }));
    } else {
      it = find(d.items, b);
      undo = { kind: "item", id: it.id, data: b.publish ? it.live || it.draft : it.draft || it.live };
    }
    const t = cleanItem(b.data || {}, it.id, d.categories);
    if (b.publish) { checkPublishable(t); it.live = t; it.draft = null; } else it.draft = t;
    return { text: b.publish ? "نشر معاملة" : "حفظ مسودة", title: t.title, undo };
  },
  discard: (d, b) => {
    const it = find(d.items, b);
    if (!it.live || !it.draft) throw bad("ماكو مسودة فوق نسخة منشورة");
    const undo = { kind: "item", id: it.id, data: it.draft };
    it.draft = null;
    return { text: "إلغاء مسودة", title: it.live.title, undo };
  },
  unpublish: (d, b) => {
    const it = find(d.items, b);
    if (!it.live) throw bad("المعاملة غير منشورة أصلاً");
    const title = it.live.title;
    it.draft ||= it.live; it.live = null;
    return { text: "إخفاء معاملة", title };
  },
  "delete-item": (d, b) => {
    const it = find(d.items, b);
    d.items = d.items.filter((i) => i !== it);
    return { text: "حذف معاملة", title: (it.live || it.draft).title, undo: { kind: "item", id: it.id, data: it.draft || it.live } };
  },
  move: (d, b) => {
    const it = find(d.items, b), cat = (i) => (i.draft || i.live).cat, same = d.items.filter((i) => cat(i) === cat(it));
    const other = same[same.indexOf(it) + (b.dir === "up" ? -1 : 1)];
    if (!other) throw bad("ما تتحرك أكثر");
    const i = d.items.indexOf(it), j = d.items.indexOf(other);
    [d.items[i], d.items[j]] = [other, it];
    return { text: "تغيير الترتيب", title: (it.live || it.draft).title };
  },
  news: (d, b) => {
    const n = { title: str(b.title, 150, "العنوان"), text: str(b.text, 1500, "النص"), date: date(b.date, "التاريخ"), url: link(b.url, "الرابط"), live: b.live === true };
    if (!n.title || !n.date) throw bad("اكتب العنوان والتاريخ");
    let undo;
    if (b.isNew) d.news.push({ id: newId(d.news, "n"), rev: 1, ...n });
    else { const x = find(d.news, b); undo = { kind: "news", id: x.id, data: { ...x } }; Object.assign(x, n); }
    return { text: n.live ? "نشر خبر" : "حفظ خبر مخفي", title: n.title, undo };
  },
  "delete-news": (d, b) => {
    const x = find(d.news, b);
    d.news = d.news.filter((n) => n !== x);
    return { text: "حذف خبر", title: x.title, undo: { kind: "news", id: x.id, data: x } };
  },
  help: (d, b) => {
    const n = { title: str(b.title, 120, "اسم المستمسك"), sample: str(b.sample, 100, "النموذج"), official: b.official === true, how: lines(b.how, "الشرح") };
    if (!n.title) throw bad("اكتب اسم المستمسك");
    if (n.sample && !FILE.test(n.sample)) throw bad("النموذج: ملف غير معروف");
    if (!n.sample && !n.how.length) throw bad("ارفع نموذج أو اكتب نقاط الشرح");
    let undo;
    if (b.isNew) d.helps.push({ id: newId(d.helps, "h-"), rev: 1, ...n });
    else { const x = find(d.helps, b); undo = { kind: "help", id: x.id, data: { ...x } }; Object.assign(x, n); }
    return { text: "نشر شرح مستمسك", title: n.title, undo };
  },
  "delete-help": (d, b) => {
    const x = find(d.helps, b);
    d.helps = d.helps.filter((n) => n !== x);
    return { text: "حذف شرح مستمسك", title: x.title, undo: { kind: "help", id: x.id, data: x } };
  },
  settings: (d, b) => {
    if (b.v !== d.v) throw new HttpError(409, "conflict", "انعدّل المحتوى من نافذة ثانية. حدّث الصفحة وأعد التعديل");
    const undo = { kind: "settings", data: { categories: d.categories, links: d.links } }, old = new Set(d.categories.map((c) => c.id)), cats = [];
    for (const c of rows(b.categories)) {
      const title = str(c.title, 80, "اسم القسم");
      if (title) cats.push({ id: old.has(c.id) && !cats.some((x) => x.id === c.id) ? c.id : newId([...d.categories, ...cats], "c-"), title });
    }
    const lost = d.items.find((i) => [i.live, i.draft].some((t) => t && !cats.some((c) => c.id === t.cat)));
    if (lost) throw bad(`ما ينحذف القسم لأن بيه معاملة «${(lost.live || lost.draft).title}». انقلها لقسم ثاني أولاً`);
    d.categories = cats;
    d.links = rows(b.links).map((l) => ({ title: str(l.title, 100, "اسم الرابط"), url: link(l.url, "الرابط") })).filter((l) => l.title && l.url);
    return { text: "تعديل الأقسام والروابط", title: "", undo };
  },
  restore: async (d, b) => {
    const e = d.log.find((l) => l.v === b.v), h = e?.undo && (await guideStore().get("history/" + e.undo, { type: "json" }));
    if (!h) throw bad("ماكو نسخة سابقة لهذا التعديل");
    if (h.kind === "settings") {
      const used = d.items.flatMap((i) => [i.live, i.draft]).filter(Boolean).map((t) => t.cat);
      const keep = d.categories.filter((c) => used.includes(c.id) && !h.data.categories.some((x) => x.id === c.id));
      Object.assign(d, { categories: [...h.data.categories, ...keep], links: h.data.links });
    } else if (h.kind === "help") {
      const x = d.helps.find((n) => n.id === h.id);
      if (x) Object.assign(x, h.data, { rev: x.rev + 1 }); else d.helps.push({ ...h.data, rev: h.data.rev + 1 });
    } else if (h.kind === "news") {
      const x = d.news.find((n) => n.id === h.id);
      if (x) Object.assign(x, h.data, { rev: x.rev + 1, live: x.live }); else d.news.push({ ...h.data, rev: h.data.rev + 1, live: false });
    } else {
      if (!d.categories.some((c) => c.id === h.data.cat)) h.data.cat = d.categories[0].id;
      const x = d.items.find((i) => i.id === h.id);
      // comes back as a draft: nothing old returns to the public site by itself
      if (x) { x.draft = h.data; x.rev += 1; } else d.items.push({ id: h.id, rev: 1, live: null, draft: h.data });
    }
    return { text: h.kind === "settings" ? "استرجاع الأقسام والروابط" : h.kind === "help" ? "استرجاع شرح مستمسك" : h.kind === "news" ? "استرجاع خبر" : "استرجاع نسخة كمسودة", title: h.data.title || "" };
  },
};
export const changeContent = (user, op, b) => {
  if (!Object.hasOwn(OPS, op)) throw new HttpError(404, "not_found", "عملية غير معروفة");
  return write(user, (d) => OPS[op](d, b));
};

// ---------- uploaded forms ----------
const TYPES = { jpg: "image/jpeg", png: "image/png", pdf: "application/pdf" };
export async function saveFile(user, buf) {
  if (!buf.length) throw bad("الملف فارغ");
  if (buf.length > MAX_FILE) throw new HttpError(413, "too_big", "الملف أكبر من 4 ميكا");
  // by content, not by the name or type the browser claims
  const ext = buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? "jpg" : buf.subarray(0, 8).equals(Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10])) ? "png" : buf.subarray(0, 5).toString() === "%PDF-" ? "pdf" : null;
  if (!ext) throw bad("نوع الملف غير مدعوم. ارفع صورة JPG أو PNG أو ملف PDF");
  const name = `${crypto.randomBytes(12).toString("hex")}.${ext}`;
  await guideStore().set("files/" + name, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  return { file: "/files/" + name };
}
export async function fileResponse(name) {
  const m = /^[a-f0-9]{24}\.(jpg|png|pdf)$/.exec(name), data = m && (await guideStore().get("files/" + name, { type: "arrayBuffer" }));
  if (!data) return new Response("not found", { status: 404 });
  return new Response(data, { headers: { "content-type": TYPES[m[1]], "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox",
    "content-disposition": m[1] === "pdf" ? "attachment" : "inline", "cache-control": "public, max-age=86400", "netlify-cdn-cache-control": "public, durable, max-age=31536000, immutable" } });
}
