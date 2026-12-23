// Dashboard UI. Text is only ever inserted as text (no innerHTML); every rule is enforced again on the server.
const $ = (id) => document.getElementById(id), app = $("app");
const STATUS = { ok: "مؤكدة", confirm: "تحتاج تأكيد", form: "نموذج فقط، تحتاج تأكيد", none: "لم نجد تعليمات منشورة" };
const TABS = { items: "المعاملات", helps: "شروحات المستمسكات", news: "الأخبار", pharm: "أسماء الصيدليات", settings: "الأقسام والروابط", log: "سجل التعديلات" };
const ERR = { timeout: "المصدر ما جاوب بالوقت المحدد", unreachable: "تعذر الاتصال بالمصدر", bad_format: "رد المصدر غير مفهوم", too_few_rows: "المصدر رجّع عدداً قليلاً بشكل غير طبيعي", suspicious_drop: "عدد الأسماء نقص فجأة أكثر من 20%" };
let doc, sync = {}, tab = "items", dirty = false;

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k in e && k !== "list") e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
}
let tt;
function toast(m, err) { const t = $("toast"); t.textContent = m; t.className = err ? "err" : ""; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => (t.hidden = true), err ? 7000 : 3500); }
async function api(path, body, raw) {
  let r;
  try {
    r = await fetch("/api" + path, body === undefined ? {} : { method: "POST", headers: { "x-requested-with": "count-app", ...(raw ? {} : { "content-type": "application/json" }) }, body: raw ? body : JSON.stringify(body) });
  } catch { throw new Error("تعذر الاتصال بالإنترنت، ما انحفظ شي"); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.message || "صار خطأ، أعد المحاولة"), { status: r.status });
  return d;
}
const when = (iso) => (iso ? new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { timeZone: "Asia/Baghdad", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "لا يوجد");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Baghdad" }).format(new Date());
/** Runs a change with the button disabled; keeps what was typed when it fails. */
async function act(btn, op, body, done) {
  btn.disabled = true;
  try {
    const r = await api("/admin/content/" + op, body);
    doc = r.doc; dirty = false; show();
    toast(done + (r.purged === false ? ". يظهر للزوار خلال 5 دقائق تقريباً" : ""));
  } catch (e) { btn.disabled = false; toast(e.status === 401 ? "انتهت الجلسة. افتح اللوحة بنافذة ثانية وسجّل الدخول، وبعدها ارجع واحفظ" : e.message, true); }
}
const leave = () => !dirty || confirm("عندك تعديلات ما انحفظت. تطلع بدون حفظ؟");
addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });
app.addEventListener("input", (e) => { if (e.target.closest("[data-form]")) dirty = true; });

function login() {
  $("tabs").replaceChildren(); $("out").hidden = true;
  const u = h("input", { autocomplete: "username", autocapitalize: "none", dir: "ltr", required: true }), p = h("input", { type: "password", autocomplete: "current-password", dir: "ltr", required: true }), b = h("button", { class: "btn" }, "دخول");
  app.replaceChildren(h("form", { class: "panel login", onsubmit: async (e) => {
    e.preventDefault(); b.disabled = true;
    try { await api("/login", { username: u.value, password: p.value }); await start(); } catch (x) { toast(x.message, true); }
    b.disabled = false;
  } }, h("h2", {}, "دخول الإدارة"), h("label", { class: "f" }, "اسم المستخدم", u), h("label", { class: "f" }, "كلمة المرور", p), b));
}

function show() {
  $("out").hidden = false;
  $("tabs").replaceChildren(...Object.entries(TABS).map(([k, t]) => h("button", { type: "button", ...(k === tab && { "aria-current": "page" }), onclick: () => { if (leave()) { dirty = false; tab = k; show(); } } }, t)));
  app.replaceChildren(...VIEWS[tab]()); scrollTo(0, 0);
}
const btn = (text, cls, onclick) => h("button", { type: "button", class: "btn sm " + cls, onclick }, text);

const VIEWS = {
  items: () => [h("h1", {}, "المعاملات"), h("p", { class: "muted" }, "اضغط «تعديل» حتى تغيّر الشروط والمستمسكات والرسوم والنماذج."), btn("إضافة معاملة", "", () => editItem(null)),
    ...doc.categories.flatMap((c) => {
      const l = doc.items.filter((i) => (i.draft || i.live).cat === c.id);
      return [h("h2", {}, c.title), l.length ? null : h("p", { class: "muted" }, "ماكو معاملات بهذا القسم."), ...l.map((i, n) => {
        const t = i.draft || i.live, mv = (dir, s, name) => h("button", { type: "button", class: "btn line sm", "aria-label": `${name}: ${t.title}`, disabled: dir === "up" ? !n : n === l.length - 1, onclick: (e) => act(e.currentTarget, "move", { id: i.id, rev: i.rev, dir }, "تغيّر الترتيب") }, s);
        return h("div", { class: "it" }, h("div", { class: "t" }, h("b", {}, t.title), h("span", { class: "tag " + t.status }, STATUS[t.status]), i.draft && h("span", { class: "tag draft" }, i.live ? "بيها مسودة غير منشورة" : "غير منشورة")), mv("up", "↑", "للأعلى"), mv("down", "↓", "للأسفل"), btn("تعديل", "line", () => editItem(i)));
      })].filter(Boolean);
    })],
  helps: () => [h("h1", {}, "شروحات المستمسكات"), h("p", { class: "muted" }, "كل شرح بيه زر «نموذج» وزر «شلون يصير؟». تكتبه مرة وحدة وتربطه بأي مستمسك من صفحة تعديل المعاملة."), btn("إضافة شرح", "", () => editHelp(null)), h("div", { class: "sec" }),
    ...doc.helps.map((x) => { const n = doc.items.filter((i) => [i.live, i.draft].some((t) => t?.docs?.some((d) => d.help === x.id))).length; return h("div", { class: "it" }, h("div", { class: "t" }, h("b", {}, x.title), x.sample && h("span", { class: "tag ok" }, "نموذج"), x.how.length > 0 && h("span", { class: "tag form" }, "شلون يصير؟"), h("span", { class: "muted" }, n ? `معاملات تستخدمه: ${n}` : "غير مربوط بأي معاملة")), btn("تعديل", "line", () => editHelp(x))); })],
  news: () => [h("h1", {}, "الأخبار والتعليمات"), h("p", { class: "muted" }, "تظهر بالصفحة الرئيسية وصفحة التحديثات، الأحدث أولاً."), btn("إضافة خبر", "", () => editNews(null)), h("div", { class: "sec" }),
    ...[...doc.news].sort((a, b) => b.date.localeCompare(a.date)).map((n) => h("div", { class: "it" }, h("div", { class: "t" }, h("b", {}, n.title), h("span", { class: "muted" }, n.date + " "), !n.live && h("span", { class: "tag draft" }, "مخفي")), btn("تعديل", "line", () => editNews(n))))],
  pharm: () => {
    const st = sync.ok ? ["ok", "شغالة"] : sync.lastAttempt ? ["confirm", "آخر محاولة فشلت"] : ["none", "بعدها ما اشتغلت"];
    return [h("h1", {}, "أسماء الصيدليات"), h("div", { class: "panel" }, h("p", {}, "حالة المزامنة: ", h("span", { class: "tag " + st[0] }, st[1])),
      h("dl", { class: "facts" }, ...[["عدد الأسماء", sync.count ? new Intl.NumberFormat("en-US").format(sync.count) : "لا يوجد"], ["آخر تحديث ناجح", when(sync.lastSuccess)], ["آخر محاولة", when(sync.lastAttempt)], ...(sync.lastAttempt && !sync.ok ? [["سبب الفشل", ERR[sync.error] || "خطأ من المصدر (" + sync.error + ")"], ["محاولات فاشلة متتالية", sync.failures]] : [])].flatMap(([a, b]) => [h("dt", {}, a), h("dd", {}, String(b))])),
      h("div", { class: "acts" }, h("button", { type: "button", class: "btn sm", onclick: async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = "جارٍ التحديث…"; try { const r = await api("/admin/content/sync", {}); sync = r.sync; toast(r.ok ? "تحدثت الأسماء" : "فشل التحديث، وتبقى آخر نسخة سليمة", !r.ok); } catch (x) { toast(x.message, true); } show(); } }, "تحديث الآن")),
      h("p", { class: "hint" }, "يتحدث تلقائياً كل 6 ساعات من موقع النقابة. الأسماء ما تتعدل من هنا."))];
  },
  settings: () => {
    const cats = list(doc.categories, (c = {}) => [inp("title", "اسم القسم", c.title, { "data-id": c.id || "" })], "إضافة قسم"), links = list(doc.links, (l = {}) => [inp("title", "اسم الرابط", l.title), inp("url", "الرابط", l.url, { dir: "ltr", inputMode: "url" })], "إضافة رابط"), v = doc.v;
    return [h("div", { "data-form": "" }, h("h1", {}, "الأقسام والروابط"), h("section", { class: "panel sec" }, h("h2", {}, "أقسام المعاملات"), cats), h("section", { class: "panel sec" }, h("h2", {}, "روابط النقابة الرسمية"), links),
      h("div", { class: "bar" }, btn("حفظ ونشر", "", (e) => act(e.currentTarget, "settings", { v, categories: read(cats).map((c, i) => ({ ...c, id: cats.querySelectorAll("[data-id]")[i].dataset.id })), links: read(links) }, "انحفظت ونُشرت"))))];
  },
  log: () => [h("h1", {}, "سجل التعديلات"), h("p", { class: "muted" }, "«استرجاع» يرجّع النسخة الي كانت قبل التعديل. المعاملة ترجع كمسودة حتى تراجعها وتنشرها."), btn("تنزيل نسخة احتياطية من المحتوى", "line", () => {
      const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(doc, null, 1)], { type: "application/json" })), download: `muamalati-${today()}.json` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }), h("div", { class: "sec" }), doc.log.length ? null : h("p", {}, "ماكو تعديلات بعد."),
    ...doc.log.map((l) => h("div", { class: "it" }, h("div", { class: "t" }, h("b", {}, l.title ? `${l.text}: ${l.title}` : l.text), h("span", { class: "muted" }, `${when(l.t)} · ${l.by}`)), l.undo && btn("استرجاع", "line", (e) => confirm("ترجع النسخة السابقة لهذا التعديل؟") && act(e.currentTarget, "restore", { v: l.v }, "رجعت النسخة السابقة"))))].filter(Boolean),
};

// ---------- form pieces ----------
const inp = (name, label, value = "", props = {}) => h("label", { class: "f" }, label, h("input", { name, value: value ?? "", ...props }));
const area = (name, label, value = "", rows = 3, hint) => h("label", { class: "f" }, label, hint && h("small", {}, hint), h("textarea", { name, rows, value: value ?? "" }));
const check = (name, label, on) => h("label", { class: "c" }, h("input", { type: "checkbox", name, checked: !!on }), label);
const val = (root, name) => { const e = root.querySelector(`[name="${name}"]`); return e.type === "checkbox" ? e.checked : e.value; };
/** Repeating rows with add/remove. */
function list(data, fields, add) {
  const box = h("div"), row = (d) => { const r = h("div", { class: "row" }, ...fields(d), btn("حذف", "red", () => { r.remove(); dirty = true; })); return r; };
  const more = btn(add, "line", () => { const r = row(); box.insertBefore(r, more); dirty = true; r.querySelector("input,textarea")?.focus(); });
  box.append(...(data || []).map(row), more);
  return box;
}
const read = (box) => [...box.querySelectorAll(".row")].map((r) => Object.fromEntries([...r.querySelectorAll("[name]")].map((e) => [e.name, e.value])));

const formRow = (f = {}) => [inp("title", "اسم النموذج", f.title), ...filePick("file", f.file)];
function filePick(name, cur) {
  const file = h("input", { type: "hidden", name, value: cur || "" }), see = h("a", { target: "_blank", rel: "noopener", href: cur || "#", hidden: !cur }, "عرض الملف الحالي"), msg = h("small", {});
  return [file, see, h("label", { class: "f" }, cur ? "تبديل الملف" : "الملف", h("small", {}, "صورة JPG أو PNG أو ملف PDF، لحد 4 ميكا"), h("input", { type: "file", accept: "image/jpeg,image/png,application/pdf", onchange: async (e) => {
    const x = e.target.files[0]; if (!x) return;
    if (x.size > 4 * 1024 * 1024) { e.target.value = ""; return toast("الملف أكبر من 4 ميكا", true); }
    msg.textContent = "جارٍ الرفع…"; uploads++;
    try { const r = await api("/admin/content/file", x, true); file.value = r.file; see.href = r.file; see.hidden = false; msg.textContent = "انرفع. احفظ التعديل حتى يثبت"; dirty = true; } catch (er) { e.target.value = ""; msg.textContent = "ما انرفع"; toast(er.message, true); }
    uploads--;
  } }), msg)];
}
let uploads = 0;

function editItem(i) {
  if (!leave()) return;
  const t = i ? i.draft || i.live : { status: "confirm", cat: doc.categories[0].id };
  const forms = list(t.forms, formRow, "إضافة نموذج"), faq = list((t.faq || []).map(([q, a]) => ({ q, a })), (f = {}) => [inp("q", "السؤال", f.q), area("a", "الجواب", f.a, 2)], "إضافة سؤال");
  const sources = list(t.sources, (s = {}) => [inp("title", "المصدر", s.title, { placeholder: "مثلاً: مراجعة مباشرة للنقابة" }), inp("url", "الرابط (إن وجد)", s.url, { dir: "ltr", inputMode: "url" }), inp("date", "تاريخ التعليمات (إن وجد)", s.date, { type: "date" })], "إضافة مصدر");
  const S = (title, ...k) => h("section", { class: "panel sec" }, h("h2", {}, title), ...k);
  const sel = (name, label, opts, v, on) => h("label", { class: "f" }, label, h("select", { name, onchange: on || (() => {}) }, ...opts.map(([k, x]) => h("option", { value: k, selected: k === v }, x))));
  const docs = list(t.docs, (d = {}) => [area("text", "المستمسك", d.text, 2), sel("help", "الشرح والنموذج", [["", "بدون شرح"], ...doc.helps.map((x) => [x.id, x.title])], d.help || "")], "إضافة مستمسك");
  const root = h("div", { "data-form": "" }, h("h1", {}, i ? t.title : "معاملة جديدة"), i?.draft && i.live && h("div", { class: "note" }, "هذي مسودة. الزوار بعدهم يشوفون النسخة المنشورة."),
    S("الأساسيات", inp("title", "اسم المعاملة", t.title), sel("cat", "القسم", doc.categories.map((c) => [c.id, c.title]), t.cat),
      sel("status", "حالة التوثيق", Object.entries(STATUS), t.status, (e) => { if (e.target.value === "ok") root.querySelector('[name="checked"]').value = today(); }), inp("checked", "آخر تحقق", t.checked, { type: "date" }),
      area("about", "شرح المعاملة", t.about, 4), inp("words", "كلمات إضافية للبحث", t.words), check("top", "تظهر بالصفحة الرئيسية", t.top), check("names", "بيها زر البحث عن اسم صيدلية", t.names),
      !i && inp("id", "رابط الصفحة بالإنكليزي (اختياري)", "", { dir: "ltr", placeholder: "renew-license", autocapitalize: "none" })),
    S("المستمسكات والشروط", docs, h("div", { style: "height:16px" }), area("docsNote", "ملاحظة", t.docsNote, 2), area("legal", "الشروط والنصوص القانونية", (t.legal || []).join("\n"), 4, "كل نص بسطر، واذكر القانون وسنته")),
    S("الخطوات والرسوم", area("steps", "الخطوات بالترتيب", (t.steps || []).join("\n"), 8, "كل خطوة بسطر"), inp("fees", "الرسوم", t.fees), h("p", { class: "hint" }, "إذا تركت الرسوم فارغة، يظهر للزائر «لم نجد رسوماً منشورة»."), inp("office", "الجهة التي تُراجع", t.office), inp("onlineUrl", "رابط التقديم الإلكتروني", t.online?.url, { dir: "ltr", inputMode: "url" }), inp("onlineTitle", "اسم رابط التقديم", t.online?.title)),
    S("النماذج الرسمية", forms), S("أسئلة شائعة", faq), S("المصدر", h("p", { class: "hint" }, "لازم مصدر واحد على الأقل قبل النشر، إلا إذا الحالة «لم نجد تعليمات منشورة»."), sources));
  const rows = (n) => val(root, n).split("\n");
  const save = (publish) => (e) => {
    if (uploads) return toast("انتظر يكمل رفع الملف", true);
    const data = { ...Object.fromEntries(["title", "cat", "status", "checked", "about", "words", "top", "names", "docsNote", "fees", "office"].map((k) => [k, val(root, k)])), docs: read(docs), steps: rows("steps"), legal: rows("legal"), online: { url: val(root, "onlineUrl"), title: val(root, "onlineTitle") }, forms: read(forms), faq: read(faq).map((f) => [f.q, f.a]), sources: read(sources) };
    act(e.currentTarget, "item", { ...(i ? { id: i.id, rev: i.rev } : { isNew: true, id: val(root, "id") }), data, publish }, publish ? "انشرت المعاملة" : "انحفظت المسودة");
  };
  const ref = i && { id: i.id, rev: i.rev };
  root.append(h("div", { class: "acts" }, i && h("a", { class: "btn line sm", target: "_blank", rel: "noopener", href: "/api/admin/content/preview?id=" + encodeURIComponent(i.id) }, "معاينة آخر حفظ"),
    i?.live && i.draft && btn("إلغاء المسودة", "line", (e) => confirm("تنحذف المسودة وتبقى النسخة المنشورة؟") && act(e.currentTarget, "discard", ref, "انلغت المسودة")),
    i?.live && btn("إخفاء عن الزوار", "line", (e) => confirm("تختفي المعاملة من الموقع وتبقى عندك كمسودة؟") && act(e.currentTarget, "unpublish", ref, "انخفت المعاملة")),
    i && btn("حذف", "red", (e) => confirm(`تنحذف «${t.title}»؟ تكدر ترجعها من سجل التعديلات.`) && act(e.currentTarget, "delete-item", ref, "انحذفت المعاملة"))),
  h("div", { class: "bar" }, btn("نشر", "", save(true)), btn("حفظ كمسودة", "line", save(false)), btn("رجوع", "line", () => { if (leave()) { dirty = false; show(); } })));
  dirty = false; app.replaceChildren(root); scrollTo(0, 0);
}

function editHelp(n) {
  if (!leave()) return;
  const x = n || { how: [] }, ref = n ? { id: n.id, rev: n.rev } : { isNew: true }, pick = h("div", {}, ...filePick("sample", x.sample));
  const clear = btn("شيل النموذج", "red", () => { pick.querySelector('[name="sample"]').value = ""; pick.querySelector("a").hidden = true; dirty = true; });
  const root = h("div", { "data-form": "" }, h("h1", {}, n ? x.title : "شرح جديد"), h("section", { class: "panel sec" }, inp("title", "اسم المستمسك", x.title)),
    h("section", { class: "panel sec" }, h("h2", {}, "زر «نموذج»"), pick, x.sample && clear, check("official", "نموذج رسمي من النقابة (إذا لا، ينكتب للزائر «مثال توضيحي»)", x.official)),
    h("section", { class: "panel sec" }, h("h2", {}, "زر «شلون يصير؟»"), area("how", "نقاط الشرح", x.how.join("\n"), 10, "كل نقطة بسطر")),
    h("div", { class: "bar" }, btn("حفظ ونشر", "", (e) => uploads ? toast("انتظر يكمل رفع الملف", true) : act(e.currentTarget, "help", { ...ref, title: val(root, "title"), sample: val(root, "sample"), official: val(root, "official"), how: val(root, "how").split("\n") }, "انشر الشرح")), btn("رجوع", "line", () => { if (leave()) { dirty = false; show(); } }),
      n && btn("حذف", "red", (e) => confirm("ينحذف الشرح من كل المعاملات؟ تكدر ترجعه من سجل التعديلات.") && act(e.currentTarget, "delete-help", ref, "انحذف الشرح"))));
  dirty = false; app.replaceChildren(root); scrollTo(0, 0);
}

function editNews(n) {
  if (!leave()) return;
  const x = n || { date: today(), live: true }, ref = n ? { id: n.id, rev: n.rev } : { isNew: true };
  const root = h("div", { "data-form": "" }, h("h1", {}, n ? "تعديل خبر" : "خبر جديد"), h("section", { class: "panel sec" }, inp("title", "العنوان", x.title), area("text", "النص", x.text, 5), inp("date", "تاريخ الخبر أو التعليمات", x.date, { type: "date" }), inp("url", "رابط المصدر (إن وجد)", x.url, { dir: "ltr", inputMode: "url" }), check("live", "ظاهر للزوار", x.live)),
    h("div", { class: "bar" }, btn("حفظ", "", (e) => act(e.currentTarget, "news", { ...ref, ...Object.fromEntries(["title", "text", "date", "url", "live"].map((k) => [k, val(root, k)])) }, "انحفظ الخبر")), btn("رجوع", "line", () => { if (leave()) { dirty = false; show(); } }),
      n && btn("حذف", "red", (e) => confirm("ينحذف الخبر؟ تكدر ترجعه من سجل التعديلات.") && act(e.currentTarget, "delete-news", ref, "انحذف الخبر"))));
  dirty = false; app.replaceChildren(root); scrollTo(0, 0);
}

$("out").onclick = async () => { if (!leave()) return; dirty = false; await api("/logout", {}).catch(() => {}); login(); };
async function start() {
  try { ({ doc, sync } = await api("/admin/content")); show(); } catch (e) {
    if (e.status === 401) return login();
    if (e.status === 403) { await api("/logout", {}).catch(() => {}); login(); return toast("هذا الحساب ما عنده صلاحية على اللوحة", true); }
    app.replaceChildren(h("div", { class: "note", style: "margin-top:24px" }, h("p", {}, e.message), btn("إعادة المحاولة", "", start)));
  }
}
start();
