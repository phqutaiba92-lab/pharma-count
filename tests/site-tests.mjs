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
const run = (f) => promisify(execFile)("node", [f], { cwd: ROOT, env: process.env });
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? "✓" : "✗"} ${m}`); };

const dir = await fs.mkdtemp(path.join(os.tmpdir(), "blobs-"));
const blobs = new BlobsServer({ directory: dir, token: "local" });
process.env.LOCAL_BLOBS_URL = `http://127.0.0.1:${(await blobs.start()).port}`;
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
const bf = path.join(ROOT, bk.match(/backups\/\S+/)[0]), bj = JSON.parse(await fs.readFile(bf, "utf8")); await fs.rm(bf);
ok(!!bj.users && Object.keys(bj).some((k) => k.startsWith("audit/")), "النسخة الاحتياطية تشمل الحسابات والسجل");

// ---- pages ----
await run("scripts/build.mjs");
const el = JSON.parse(await fs.readFile(path.join(ROOT, "data/election-25.json"), "utf8")), arc = await fs.readFile(path.join(ROOT, "dist/elections/25.html"), "utf8");
ok(el.races.every((x) => x.rows.every(([n, v]) => arc.includes(`<td>${n}</td><td class="num">${v.toLocaleString("en-US")}</td>`))), "كل المرشحين وأصواتهم بالأرشيف");
ok(el.live.total === 15475 && el.live.provinces.reduce((a, p) => a + p.total, 0) === 15475, "تفصيل المحافظات مطابق للنسخة الأصلية");
const files = (await fs.readdir(path.join(ROOT, "dist"), { recursive: true })).filter((f) => f.endsWith(".html") && !/login|404/.test(f)), bad = [];
for (const f of files) {
  const t = await fs.readFile(path.join(ROOT, "dist", f), "utf8");
  if (!t.includes("منصة إرشادية مستقلة") || !t.includes('dir="rtl"') || (t.match(/<h1/g) || []).length !== 1) bad.push(f);
  for (const [, u] of t.matchAll(/(?:href|src)="(\/[^"?#]*)/g)) { const p = path.join(ROOT, "dist", u === "/" ? "index.html" : path.extname(u) ? u : u + ".html"); await fs.access(p).catch(() => bad.push(f + " -> " + u)); }
}
ok(!bad.length, `الصفحات (${files.length}): التنويه موجود والروابط الداخلية سليمة ${bad.join(", ")}`);
const { TRANSACTIONS } = await import("../data/guide.mjs");
ok(TRANSACTIONS.every((t) => (t.status === "none" ? !t.docs && !t.steps && !t.fees : t.sources.length && !(!t.sources[0].url))), "كل معاملة إلها مصدر، وغير الموثقة بدون شروط");
console.log(`\n${pass} نجح، ${fail} فشل`);
src.close(); await blobs.stop(); await fs.rm(dir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
