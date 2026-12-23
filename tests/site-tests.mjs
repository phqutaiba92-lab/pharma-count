// Site tests: results lock, pharmacy sync, name search, page integrity. Self-contained: node tests/site-tests.mjs
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { BlobsServer } from "@netlify/blobs/server";
import { getStore } from "@netlify/blobs";
const ROOT = path.resolve(import.meta.dirname, "..");
const run = (...f) => promisify(execFile)("node", f, { cwd: ROOT, env: process.env });
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? "✓" : "✗"} ${m}`); };

const dir = await fs.mkdtemp(path.join(os.tmpdir(), "blobs-"));
const blobs = new BlobsServer({ directory: dir, token: "local" });
const bport = (await blobs.start()).port;
// Serialize writes so the ETag check+write is atomic, as on Netlify (the local server alone does not guarantee it)
let chain = Promise.resolve();
const proxy = http.createServer((q, r) => {
  const go = () => new Promise((done) => { const p = http.request({ host: "127.0.0.1", port: bport, path: q.url, method: q.method, headers: q.headers }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); x.on("end", done); }); p.on("error", () => { r.writeHead(502); r.end(); done(); }); q.pipe(p); });
  if (q.method === "PUT" || q.method === "DELETE") chain = chain.then(go); else go();
});
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
process.env.LOCAL_BLOBS_URL = `http://127.0.0.1:${proxy.address().port}`;
process.env.ADMIN_USERNAME = "admin"; process.env.ADMIN_PASSWORD = "local-admin-pass-123";
delete process.env.ELECTION_LOCK;

// fake source, controlled by `mode`
const rows = (n) => Array.from({ length: n }, (_, i) => ({ NameAr: ` اسم ${i} `, GovernName: i % 2 ? "بغداد" : "نينوى", Phone: "07700000000" }));
let mode = "down", hits = 0;
const src = http.createServer((q, r) => {
  hits++;
  if (mode === "down") { r.writeHead(500); return r.end("x"); }
  if (mode === "html") { r.writeHead(200); return r.end("<html>login</html>"); }
  r.writeHead(200, { "content-type": "application/json" });
  r.end(JSON.stringify(mode === "empty" ? [] : rows(mode)));
});
await new Promise((r) => src.listen(0, "127.0.0.1", r));
process.env.PHARM_SOURCE_URL = `http://127.0.0.1:${src.address().port}`;
const P = await import("../lib/pharmacies.mjs"), S = await import("../public/search.js");
console.error = () => {};

// ---- sync ----
let r = await P.pharmaciesResponse();
ok(r.status === 503, "المصدر واقف وماكو نسخة: خطأ واضح وليس نتيجة فارغة");
const h = hits; await P.pharmaciesResponse();
ok(hits === h, "ما يضغط على المصدر المتوقف مع كل زائر");
mode = 2000; ok((await P.syncPharmacies()).ok, "مزامنة ناجحة");
let d = await (await P.pharmaciesResponse()).json();
ok(d.count === 2000 && d.sync.ok && d.items[0][0] === "اسم 0", "البيانات محفوظة والفراغات مرتبة");
ok(!JSON.stringify(d).includes("0770"), "أي حقل إضافي من المصدر (مثل هاتف) لا يُنشر");
for (const [m, n] of [["down", "انقطاع"], ["html", "رد غير متوقع"], ["empty", "قائمة فارغة"], [1200, "نقص مفاجئ"]]) {
  mode = m; const x = await P.syncPharmacies(); d = await (await P.pharmaciesResponse()).json();
  ok(!x.ok && d.count === 2000 && d.sync.ok === false, `${n} (${x.error}): تبقى آخر نسخة سليمة مع تنبيه`);
}
mode = 2100; await P.syncPharmacies(); d = await (await P.pharmaciesResponse()).json();
ok(d.count === 2100 && d.sync.ok, "يرجع طبيعي بعد عودة المصدر");

// ---- search ----
const ix = S.buildIndex({ govs: ["بغداد", "نينوى"], items: [["ألفا", 0], ["الفا", 1], ["الملكية", 0], ["صيدلية 60", 0], ["شارع 30", 1], ["عبد الرحمن", 0], ["نور الهدى", 0], ["نور", 1], ["في", 0]] });
const ex = (q, g) => S.search(ix, q, g).exact.map((e) => e.name), si = (q, g) => S.search(ix, q, g).similar.map((e) => e.name);
ok(ex("الفا").length === 2 && ex("ألفا", "بغداد").length === 1, "الهمزات وتصفية المحافظة");
ok(ex("الملكيه")[0] === "الملكية" && ex("نور الهدي")[0] === "نور الهدى", "التاء المربوطة والألف المقصورة");
ok(ex("صيدلية  الملكية")[0] === "الملكية" && ex("شارع ٣٠")[0] === "شارع 30" && ex("٦٠")[0] === "صيدلية 60", "كلمة صيدلية والفراغات والأرقام العربية");
ok(si("عبدالرحمن")[0] === "عبد الرحمن", "الفراغات داخل الاسم تظهر كاسم متشابه");
ok(si("نور").includes("نور الهدى") && si("الملكيا").includes("الملكية"), "الأسماء المتشابهة والأخطاء الإملائية");
ok(ex("زززز").length + si("زززز").length === 0, "اسم غير موجود");

// ---- results lock ----
const { default: api } = await import("../netlify/functions/api.mjs");
const call = async (p, body, cookie = "") => { const x = await api(new Request("https://t.local/api" + p, { method: body ? "POST" : "GET", headers: { "x-requested-with": "count-app", cookie }, body: body && JSON.stringify(body) }), { ip: "1.1.1.1" }); return { status: x.status, data: await x.json(), cookie: (x.headers.get("set-cookie") || "").split(";")[0] }; };
const admin = (await call("/login", { username: "admin", password: "local-admin-pass-123" })).cookie;
const acc = (await call("/admin/users", { province: "bgd", repName: "t" }, admin)).data;
const rep = (await call("/login", { username: acc.user.username, password: acc.password })).cookie;
ok(!!admin && !!rep, "الحسابات القديمة تبقى تشتغل");
for (const [who, c] of [["الأدمن", admin], ["ممثل المحافظة", rep]]) for (const op of ["batch", "inc", "set", "final", "expected", "clear"])
  if ((await call("/votes", { requestId: "test-" + op + "-1234", province: "bgd", op, values: { c1: 1, c2: 1, c3: 1, c4: 1 }, candidate: "c1", delta: 1, value: 5, final: true }, c)).status !== 423) ok(false, `${who} قدر يعدّل: ${op}`);
ok((await call("/public")).data.grandTotal === 0, "محد يكدر يعدّل النتائج (12 محاولة)");
ok((await call("/admin/candidates", { names: { c1: "اسم ثاني" } }, admin)).status === 423, "أسماء المرشحين مقفلة");
ok((await call("/admin/users")).status === 401 && !JSON.stringify((await call("/public")).data).includes(acc.user.username), "حسابات الممثلين غير مكشوفة للعامة");
const bk = (await run("scripts/backup.mjs")).stdout;
const bfs = bk.match(/backups\/\S+/g).map((f) => path.join(ROOT, f)); await fs.rm(bfs[1]);
const bf = path.join(ROOT, bk.match(/backups\/\S+/)[0]), bj = JSON.parse(await fs.readFile(bf, "utf8")); await fs.rm(bf);
ok(!!bj.users && Object.keys(bj).some((k) => k.startsWith("audit/")), "النسخة الاحتياطية تشمل الحسابات والسجل");

// ---- dashboard ----
const { pageResponse } = await import("../lib/pages.mjs"), { fileResponse, seed } = await import("../lib/content.mjs");
const get = async (p) => { const x = await pageResponse(new Request("https://t.local" + p)); return { status: x.status, text: await x.text(), h: x.headers }; };
const C = (op, b, c = admin) => call("/admin/content/" + op, b, c), docNow = async () => (await call("/admin/content", undefined, admin)).data.doc;
let denied = 0; const OPSN = ["help", "delete-help", "item", "discard", "unpublish", "delete-item", "move", "news", "delete-news", "settings", "restore", "file", "sync"];
for (const c of ["", rep, "sid=fake"]) { for (const o of OPSN) if ([401, 403].includes((await C(o, {}, c)).status)) denied++; if ([401, 403].includes((await call("/admin/content", undefined, c)).status)) denied++; }
ok(denied === 42, `الزائر وممثل المحافظة والجلسة المزورة ممنوعين من اللوحة (${denied}/42)`);
ok((await api(new Request("https://t.local/api/admin/content/item", { method: "POST", headers: { cookie: admin }, body: "{}" }), {})).status === 403, "طلب من موقع ثاني (CSRF) مرفوض");
ok((await get("/guide/open-pharmacy")).text.includes("عقد إيجار") && (await get("/")).status === 200, "الصفحات تشتغل قبل أول تعديل");
const itm = async (id) => (await docNow()).items.find((i) => i.id === id);
let it = await itm("expand-pharmacy"), data = { ...it.live, status: "confirm", docs: [{ text: "مستمسك تجريبي", help: "site-plan" }], office: "النقابة", sources: [] };
ok((await C("item", { id: it.id, rev: it.rev, data, publish: true })).status === 400, "ما تنشر مستمسكات بدون مصدر");
data.sources = [{ title: "مراجعة مباشرة للنقابة" }];
ok((await C("item", { id: it.id, rev: it.rev, data, publish: false })).status === 200 && !(await get("/guide/expand-pharmacy")).text.includes("مستمسك تجريبي"), "المسودة ما تظهر للزوار");
const pv = await api(new Request("https://t.local/api/admin/content/preview?id=expand-pharmacy", { headers: { cookie: admin } }), {});
ok((await pv.text()).includes("مستمسك تجريبي") && (await call("/admin/content/preview?id=expand-pharmacy")).status === 401, "المعاينة للأدمن فقط");
ok((await C("item", { id: it.id, rev: it.rev, data, publish: true })).status === 409, "تعديل من نافذة قديمة ما يمسح الجديد");
it = await itm(it.id); await C("item", { id: it.id, rev: it.rev, data, publish: true });
ok((await get("/guide/expand-pharmacy")).text.includes("مستمسك تجريبي"), "النشر يظهر مباشرة بدون نشر الموقع");
const x1 = '<img src=x onerror=alert(1)>', nw = await C("item", { isNew: true, id: "xss-test", publish: true, data: { ...data, title: x1, about: x1, top: true, faq: [[x1, x1]], words: "</script><script>alert(1)</script>", forms: [{ file: "/forms/renew-id.jpg", title: x1 }] } });
const pagesT = (await get("/guide/xss-test")).text + (await get("/")).text + (await get("/guide")).text;
ok(nw.status === 200 && !pagesT.includes("<img src=x") && !pagesT.includes("<script>alert"), "النصوص الخبيثة تظهر كنص عادي");
const badU = []; for (const u of ["javascript:alert(1)", "//evil.example", "data:text/html,x"]) badU.push((await C("news", { isNew: true, title: "a", date: "2026-12-23", url: u, live: true })).status);
ok(badU.every((s) => s === 400) && (await C("news", { isNew: true, title: "a", date: "2026-02-31" })).status === 400, "الروابط والتواريخ غير الصالحة مرفوضة");
ok((await C("item", { isNew: true, id: "../x", data, publish: false })).status === 400 && (await C("item", { isNew: true, id: "open-pharmacy", data })).status === 400, "رابط صفحة خطأ أو مكرر مرفوض");
await C("news", { isNew: true, title: "خبر ظاهر", date: "2026-12-23", live: true }); await C("news", { isNew: true, title: "خبر مخفي", date: "2026-12-23", live: false });
const hm = (await get("/")).text; ok(hm.includes("خبر ظاهر") && !hm.includes("خبر مخفي"), "الخبر المخفي ما يظهر");
it = await itm("xss-test"); await C("delete-item", { id: it.id, rev: it.rev }); ok((await get("/guide/xss-test")).status === 404, "الحذف يشيل الصفحة");
await C("restore", { v: (await docNow()).log[0].v }); it = await itm("xss-test"); ok(it?.draft && !it.live && (await get("/guide/xss-test")).status === 404, "الاسترجاع يرجع كمسودة وما ينشر لوحده");
let D = await docNow(); ok((await C("settings", { v: D.v, categories: D.categories.slice(1), links: D.links })).status === 400, "ما ينحذف قسم بيه معاملات");
ok((await C("settings", { v: D.v, categories: [...D.categories, { title: "قسم جديد" }], links: D.links })).data.doc.categories.length === 4, "إضافة قسم");
const both = await Promise.all([1, 2, 3, 4, 5].map((n) => C("news", { isNew: true, title: "متزامن " + n, date: "2026-12-01", live: true }))); D = await docNow();
ok(both.every((r) => r.status === 200) && D.news.filter((n) => n.title.startsWith("متزامن")).length === 5 && new Set(D.log.map((l) => l.v)).size === D.log.length, "حفظ متزامن ما يضيّع شي، والسجل كامل");
const up = async (b) => { const r = await api(new Request("https://t.local/api/admin/content/file", { method: "POST", headers: { "x-requested-with": "count-app", cookie: admin }, body: b }), {}); return { status: r.status, ...(await r.json()) }; };
const pdf = await up(Buffer.from("%PDF-1.4 test")), fr = await fileResponse(pdf.file.split("/").pop());
ok(pdf.status === 200 && fr.headers.get("content-type") === "application/pdf" && (await fr.text()) === "%PDF-1.4 test", "رفع نموذج PDF وتنزيله سليم");
ok((await up("<html><script>1</script>")).status === 400 && (await up("<svg onload=1>")).status === 400 && (await up(Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(4.2e6)]))).status === 413 && (await fileResponse("../content/current")).status === 404, "ملفات HTML وSVG والكبيرة مرفوضة");
ok((await C("sync", {})).data.ok === true, "تحديث أسماء الصيدليات من اللوحة");
ok((await get("/guide/open-pharmacy.html")).status === 301 && (await get("/guide/none")).status === 404 && (await get("/sitemap.xml")).text.includes("/guide/expand-pharmacy"), "الروابط القديمة و404 وخريطة الموقع");
ok((await call("/public")).data.grandTotal === 0 && (await call("/admin/users", undefined, admin)).data.users.length >= 1, "اللوحة ما لمست النتائج ولا الحسابات");
const { cleanItem, checkPublishable } = await import("../lib/content.mjs"), sd = seed();
ok(sd.items.every((i) => { const t = cleanItem(i.live, i.id, sd.categories); checkPublishable(t); return t.title === i.live.title && (t.docs || []).length === (i.live.docs || []).length && (t.forms || []).length === (i.live.forms || []).length; }), "المعاملات الـ17 الحالية تنفتح وتنحفظ باللوحة بدون نقص");

let gp = (await get("/guide/expand-pharmacy")).text;
ok(gp.includes('data-d="s-site-plan"') && gp.includes('data-d="w-site-plan"') && gp.includes("/samples/site-plan.png") && gp.includes("وليس نموذجاً رسمياً"), "زر «نموذج» وزر «شلون يصير؟» يظهرون عند المستمسك المربوط");
let hp = (await docNow()).helps.find((x) => x.id === "site-plan");
ok((await C("help", { ...hp, how: ["نقطة جديدة", x1] })).status === 200 && (gp = (await get("/guide/open-pharmacy")).text).includes("نقطة جديدة") && !gp.includes("<img src=x"), "تعديل الشرح يظهر بكل المعاملات");
ok((await C("help", { isNew: true, title: "a", how: [], sample: "" })).status === 400 && (await C("help", { isNew: true, title: "a", how: ["b"], sample: "https://evil.example/x.png" })).status === 400, "شرح فارغ أو نموذج من موقع خارجي مرفوض");
hp = (await docNow()).helps.find((x) => x.id === "site-plan"); await C("delete-help", { id: hp.id, rev: hp.rev }); gp = (await get("/guide/open-pharmacy")).text;
ok(!gp.includes("s-site-plan") && gp.includes("لأقرب نقطة دالة"), "حذف الشرح يشيل الأزرار ويبقي المستمسك");
await C("restore", { v: (await docNow()).log[0].v }); ok((await get("/guide/open-pharmacy")).text.includes("s-site-plan"), "استرجاع الشرح يرجع الأزرار");
ok(sd.items.every((i) => (i.live.docs || []).every((d) => !d.help || sd.helps.some((x) => x.id === d.help))), "كل ربط يأشر على شرح موجود");

// ---- pages ----
await run("scripts/build.mjs"); await run("scripts/build.mjs", ".preview");
const el = (await import("../data/election-25.mjs")).default, arc = await fs.readFile(path.join(ROOT, ".preview/elections/25.html"), "utf8");
ok(el.races.every((x) => x.rows.every(([n, v]) => arc.includes(`<td>${n}</td><td class="num">${v.toLocaleString("en-US")}</td>`))), "كل المرشحين وأصواتهم بالأرشيف");
ok(el.live.total === 15475 && el.live.provinces.reduce((a, p) => a + p.total, 0) === 15475, "تفصيل المحافظات مطابق للنسخة الأصلية");
const files = (await fs.readdir(path.join(ROOT, ".preview"), { recursive: true })).filter((f) => f.endsWith(".html") && !/login|404|admin/.test(f)), bad = [];
for (const f of files) {
  const t = await fs.readFile(path.join(ROOT, ".preview", f), "utf8");
  if (!t.includes("منصة إرشادية مستقلة") || !t.includes('dir="rtl"') || (t.match(/<h1/g) || []).length !== 1) bad.push(f);
  for (const [, u] of t.matchAll(/(?:href|src)="(\/[^"?#]*)/g)) { const p = path.join(ROOT, ".preview", u === "/" ? "index.html" : path.extname(u) ? u : u + ".html"); await fs.access(p).catch(() => bad.push(f + " -> " + u)); }
}
ok(!bad.length, `الصفحات (${files.length}): التنويه موجود والروابط الداخلية سليمة ${bad.join(", ")}`);
const { TRANSACTIONS } = await import("../data/guide.mjs");
ok(TRANSACTIONS.every((t) => (t.status === "none" ? !t.docs && !t.steps && !t.fees : t.sources.length && !(!t.sources[0].url))), "كل معاملة إلها مصدر، وغير الموثقة بدون شروط");
console.log(`\n${pass} نجح، ${fail} فشل`);
src.close(); proxy.close(); await blobs.stop(); await fs.rm(dir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
