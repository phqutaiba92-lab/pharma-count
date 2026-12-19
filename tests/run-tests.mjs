// End-to-end API tests against the dev server. Each "device" has its own cookie jar.
const BASE = process.env.BASE || "http://localhost:8888";
let pass = 0, fail = 0;
const ok = (cond, msg) => { cond ? pass++ : fail++; console.log(`${cond ? "✓" : "✗"} ${msg}`); };
const rid = () => crypto.randomUUID().replace(/-/g, "");

function device(ip) {
  let cookie = "";
  return async (path, { method = "GET", body, csrf = true } = {}) => {
    const headers = { "x-test-ip": ip };
    if (cookie) headers.cookie = cookie;
    if (csrf) headers["x-requested-with"] = "count-app";
    if (body) headers["content-type"] = "application/json";
    const r = await fetch(BASE + "/api" + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
    return { status: r.status, data: await r.json().catch(() => null) };
  };
}

const visitor = device("10.0.0.1"), admin = device("10.0.0.2"), bgd = device("10.0.0.3"), bgd2 = device("10.0.0.4"), bsr = device("10.0.0.5"), attacker = device("10.0.0.9");

// fresh state
let r = await visitor("/public");
ok(r.status === 200 && r.data.grandTotal === 0 && r.data.reportedCount === 0, "يبدأ بدون أصوات");
ok(r.data.provinces.every((p) => !p.reported && p.votes === null), "كل المحافظات: لم ترد نتائج (null وليس صفر)");

// visitor is read-only
r = await visitor("/votes", { method: "POST", body: { requestId: rid(), op: "inc", candidate: "c1", delta: 1, province: "bgd" } });
ok(r.status === 401, "الزائر لا يستطيع الإدخال (401)");
r = await visitor("/admin/users");
ok(r.status === 401, "الزائر لا يرى الحسابات");

// admin login + create accounts
r = await admin("/login", { method: "POST", body: { username: "admin", password: "local-admin-pass-123" } });
ok(r.status === 200 && r.data.role === "admin", "دخول الأدمن");
const mk = async (province, repName) => (await admin("/admin/users", { method: "POST", body: { province, repName } })).data;
const uB = await mk("bgd", "ممثل بغداد"), uS = await mk("bsr", "");
ok(uB.password && uB.password.length === 14 && uB.user.username.startsWith("bgd-"), "توليد يوزر وباسورد قوي");
r = await admin("/admin/users");
ok(!JSON.stringify(r.data).includes(uB.password) && !JSON.stringify(r.data).includes("hash") && !JSON.stringify(r.data).includes("salt"), "الباسورد/الهاش لا يظهر بعد الإنشاء");
r = await visitor("/public");
ok(!JSON.stringify(r.data).includes("ممثل بغداد") && !JSON.stringify(r.data).includes(uB.user.username), "أسماء الممثلين والحسابات لا تظهر للعامة");

// rep logins (two devices for Baghdad)
await bgd("/login", { method: "POST", body: { username: uB.user.username, password: uB.password } });
await bgd2("/login", { method: "POST", body: { username: uB.user.username, password: uB.password } });
r = await bsr("/login", { method: "POST", body: { username: uS.user.username, password: uS.password } });
ok(r.status === 200 && r.data.role === "rep", "دخول ممثل البصرة");
r = await bgd("/me");
ok(r.data.board.province === "bgd", "السيرفر يحدد محافظة الممثل من حسابه");

// initial batch
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "batch", values: { c1: 120, c2: 80, c3: "٩٠", c4: 10 } } });
ok(r.status === 200 && r.data.votes.c3 === 90, "إدخال ابتدائي دفعة واحدة (مع أرقام عربية)");

// cross-province attempts
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "inc", candidate: "c1", delta: 1, province: "bsr" } });
ok(r.status === 403, "ممثل بغداد لا يقدر يعدّل البصرة حتى لو غيّر الطلب");
r = await bgd("/votes?province=bsr");
ok(r.status === 403, "ممثل بغداد لا يقرأ لوحة البصرة");
r = await bgd("/admin/users");
ok(r.status === 403, "الممثل لا يدخل لوحة الأدمن");

// validation
for (const [b, why] of [[{ op: "set", candidate: "c1", value: -5 }, "سالب"], [{ op: "set", candidate: "c1", value: 3.5 }, "كسر"], [{ op: "set", candidate: "c1", value: "12.0" }, "نص كسري"], [{ op: "inc", candidate: "c1", delta: 5 }, "زيادة 5"], [{ op: "inc", candidate: "c9", delta: 1 }, "مرشح غير موجود"]]) {
  r = await bgd("/votes", { method: "POST", body: { requestId: rid(), ...b } });
  ok(r.status === 400, `رفض قيمة غير صالحة: ${why}`);
}
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "inc", candidate: "c4", delta: -1 } });
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "set", candidate: "c4", value: 0, confirmDecrease: true } });
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "inc", candidate: "c4", delta: -1 } });
ok(r.status === 400, "−١ لا ينزل تحت الصفر");

// concurrency: 2 devices x 25 parallel +1 on same candidate
const before = (await bgd("/votes")).data.votes.c1;
const jobs = [];
for (let i = 0; i < 25; i++) { jobs.push(bgd("/votes", { method: "POST", body: { requestId: rid(), op: "inc", candidate: "c1", delta: 1 } })); jobs.push(bgd2("/votes", { method: "POST", body: { requestId: rid(), op: "inc", candidate: "c1", delta: 1 } })); }
const res = await Promise.all(jobs);
const after = (await bgd("/votes")).data.votes.c1;
ok(res.every((x) => x.status === 200) && after === before + 50, `50 تحديث متزامن من جهازين انحسبت كلها (${before} → ${after})`);

// idempotency: same request twice
const same = rid();
await bgd("/votes", { method: "POST", body: { requestId: same, op: "inc", candidate: "c2", delta: 1 } });
r = await bgd2("/votes", { method: "POST", body: { requestId: same, op: "inc", candidate: "c2", delta: 1 } });
ok(r.data.duplicate === true && r.data.votes.c2 === 81, "نفس الطلب مرتين ينحسب مرة وحدة");

// correction that lowers: needs confirmation, lowers totals, audited
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "set", candidate: "c1", value: 100 } });
ok(r.status === 409 && r.data.error === "confirm_decrease", "التصحيح بالنقصان يطلب تأكيد");
const g0 = (await visitor("/public")).data.grandTotal;
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "set", candidate: "c1", value: 100, confirmDecrease: true } });
const pub = (await visitor("/public")).data;
ok(r.data.votes.c1 === 100 && pub.grandTotal === g0 - 70, `التصحيح ينزّل المجموع العام (${g0} → ${pub.grandTotal})`);
r = await admin("/admin/audit");
const corr = r.data.entries.find((e) => e.op === "set" && e.changes[0].c === "c1" && e.changes[0].after === 100);
ok(corr && corr.changes[0].before === 170 && corr.user === uB.user.username && corr.province === "bgd", "التصحيح موثق بالسجل (قبل 170 → بعد 100، الحساب، المحافظة)");
ok(r.data.entries.filter((e) => e.op === "inc" && e.changes[0].c === "c1").length >= 50, "كل عمليات +١ موثقة");

// Basra + ranking / pct / ties / arrows
await bsr("/votes", { method: "POST", body: { requestId: rid(), op: "batch", values: { c1: 0, c2: 30, c3: 10, c4: 0 } } });
let p = (await visitor("/public")).data;
const by = Object.fromEntries(p.candidates.map((c) => [c.id, c]));
ok(p.reportedCount === 2 && p.provinces.find((x) => x.code === "bsr").total === 40, "الجدول والملخص تحدّثا (محافظتان)");
ok(Math.abs(p.candidates.reduce((a, c) => a + c.pct, 0) - 100) < 1e-9 && Math.abs(by.c2.pct - (111 / p.grandTotal) * 100) < 1e-9, "النسبة = أصوات المرشح ÷ مجموع الأربعة");
ok(by.c2.rank === 1 && by.c2.move === "up" && by.c1.move === "down", "سهم ▲/▼ يعكس تغيّر الترتيب");
await bsr("/votes", { method: "POST", body: { requestId: rid(), op: "set", candidate: "c3", value: 21 } }); // c3 = 90+21 = 111 = c2
p = (await visitor("/public")).data;
const b2 = Object.fromEntries(p.candidates.map((c) => [c.id, c]));
ok(b2.c2.rank === 1 && b2.c3.rank === 1 && b2.c2.tied && b2.c3.tiedWith.includes("c2") && b2.c1.rank === 3, "حالة التعادل واضحة (1، 1، 3)");

// final / preliminary toggle
r = await bsr("/votes", { method: "POST", body: { requestId: rid(), op: "final", final: true } });
p = (await visitor("/public")).data;
ok(r.status === 200 && p.provinces.find((x) => x.code === "bsr").final === true && p.finalCount === 1, "تأشير محافظة كنهائية يظهر للعامة");
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "final", final: true, province: "bsr" } });
ok(r.status === 403, "ممثل بغداد لا يغيّر حالة البصرة");
r = await admin("/votes", { method: "POST", body: { requestId: rid(), op: "final", final: false, province: "bsr" } });
ok(r.status === 200 && r.data.final === false, "الأدمن يرجّعها أولية");

// province expected total + public feed
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "expected", value: 5000 } });
p = (await visitor("/public")).data;
ok(r.status === 200 && p.provinces.find((x) => x.code === "bgd").expected === 5000, "مجموع المحافظة يتعدّل ويظهر");
ok(p.feed.length > 0 && p.feed.some((e) => e.p === "bsr") && !JSON.stringify(p.feed).includes(uB.user.username), "شريط آخر التحديثات يعمل ولا يكشف الحسابات");
ok(p.provinceCount === 15, "15 محافظة حسب الجدول");

// admin edits any province
r = await admin("/votes", { method: "POST", body: { requestId: rid(), province: "nnw", op: "batch", values: { c1: 5, c2: 5, c3: 5, c4: 5 } } });
ok(r.status === 200 && r.data.province === "nnw", "الأدمن يعدّل أصوات أي محافظة");

// clear province (admin only)
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "clear" } });
ok(r.status === 403, "الممثل لا يقدر يمسح محافظته");
r = await admin("/votes", { method: "POST", body: { requestId: rid(), province: "nnw", op: "clear" } });
p = (await visitor("/public")).data;
ok(r.status === 200 && p.provinces.find((x) => x.code === "nnw").reported === false, "الأدمن يمسح محافظة ترجع «لم ترد نتائج»");

// news + visitor counter
r = await bgd("/admin/news", { method: "POST", body: { text: "x" } });
ok(r.status === 403, "الممثل لا يقدر ينشر أخبار");
r = await admin("/admin/news", { method: "POST", body: { text: "بدء فرز صناديق بغداد" } });
p = (await visitor("/public")).data;
ok(r.status === 200 && p.news && p.news.text === "بدء فرز صناديق بغداد", "الأدمن ينشر آخر الأخبار ويظهر للعامة");
const v1 = "visitorAAAAAAAA1", v2 = "visitorBBBBBBBB2";
await visitor("/hit", { method: "POST", body: { id: v1 } });
await visitor("/hit", { method: "POST", body: { id: v1 } });
await visitor("/hit", { method: "POST", body: { id: v2 } });
await visitor("/hb", { method: "POST", body: { id: v2 } });
p = (await visitor("/public")).data;
ok(p.stats && p.stats.visitors === 2 && p.stats.live === 2, `عداد الزوار ما يحسب الرفرش (زوار ${p.stats?.visitors}، الآن ${p.stats?.live})`);
r = await admin("/admin/visitor-base", { method: "POST", body: { value: 19500 } });
p = (await visitor("/public")).data;
ok(r.status === 200 && p.stats.visitors === 19502 && p.stats.approx === true, "زوار سابقين تقديريين ينضافون للعداد مع علامة تقريباً");
r = await bgd("/admin/visitor-base", { method: "POST", body: { value: 5 } });
ok(r.status === 403, "الممثل ما يقدر يغيّر العداد");
r = await visitor("/hit", { method: "POST", body: { id: "x" } });
ok(r.status === 400, "معرّف زائر غير صالح يُرفض");

// rename candidate
r = await admin("/admin/candidates", { method: "POST", body: { names: { c4: "لفتة فائز كاظم (تجربة)" } } });
p = (await visitor("/public")).data;
ok(p.order.find((c) => c.id === "c4").name.includes("تجربة"), "الأدمن يعدّل أسماء العرض");
await admin("/admin/candidates", { method: "POST", body: { names: { c4: "لفتة فائز كاظم" } } });

// reset password kills old sessions; disable blocks
const reset = (await admin(`/admin/users/${uB.user.id}/reset`, { method: "POST", body: {} })).data;
r = await bgd("/votes", { method: "POST", body: { requestId: rid(), op: "inc", candidate: "c1", delta: 1 } });
ok(r.status === 401, "إعادة توليد الباسورد تلغي الجلسات القديمة");
r = await bgd("/login", { method: "POST", body: { username: uB.user.username, password: uB.password } });
ok(r.status === 401, "الباسورد القديم ما يشتغل");
r = await bgd("/login", { method: "POST", body: { username: uB.user.username, password: reset.password } });
ok(r.status === 200, "الباسورد الجديد يشتغل");
await admin(`/admin/users/${uS.user.id}/disable`, { method: "POST", body: {} });
r = await bsr("/votes", { method: "POST", body: { requestId: rid(), op: "inc", candidate: "c1", delta: 1 } });
ok(r.status === 401, "الحساب المعطّل ينطرد فوراً");
r = await bsr("/login", { method: "POST", body: { username: uS.user.username, password: uS.password } });
ok(r.status === 401, "الحساب المعطّل لا يدخل");

// CSRF + tampered cookie
r = await bgd("/votes", { method: "POST", csrf: false, body: { requestId: rid(), op: "inc", candidate: "c1", delta: 1 } });
ok(r.status === 403, "طلب بدون ترويسة الحماية مرفوض (CSRF)");

// brute force
let last;
for (let i = 0; i < 10; i++) last = await attacker("/login", { method: "POST", body: { username: "admin", password: "wrong-" + i } });
ok(last.status === 429, "تحديد محاولات الدخول (قفل بعد 8 محاولات خاطئة)");
r = await device("10.0.0.77")("/login", { method: "POST", body: { username: "admin", password: "local-admin-pass-123" } });
ok(r.status === 200, "المهاجم ما يقدر يقفل حساب الأدمن الحقيقي من جهاز ثاني");

console.log(`\n${pass} نجح، ${fail} فشل`);
process.exit(fail ? 1 : 0);
