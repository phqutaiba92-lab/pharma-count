import { buildIndex, search, normalize } from "/search.js";
const $ = (id) => document.getElementById(id), out = $("out"), q = $("q"), g = $("g");
const fmt = (n) => new Intl.NumberFormat("en-US").format(n);
const when = (iso) => new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { timeZone: "Asia/Baghdad", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const KURDISTAN = ["اربيل", "السليمانية", "دهوك"]; // the source lists only a handful of names there
let index = null;

const u = new URLSearchParams(location.search);
q.value = u.get("q") || "";

function list(title, rows, cls) {
  const ul = el("ul", "", "res");
  for (const r of rows) { const li = el("li", "", cls); li.append(el("b", r.name), el("span", r.gov)); ul.append(li); }
  out.append(el("h2", title), ul);
}
function run() {
  if (!index) return;
  out.replaceChildren();
  const gov = g.value, term = q.value.trim();
  history.replaceState(null, "", term || gov ? "?" + new URLSearchParams({ ...(term && { q: term }), ...(gov && { g: gov }) }) : location.pathname);
  if (KURDISTAN.includes(gov)) out.append(el("div", "بيانات هذه المحافظة في المصدر قليلة جداً، فعدم ظهور الاسم هنا لا يعني الكثير.", "note"));
  if (!term) return;
  if (normalize(term).length < 2) { out.append(el("p", "اكتب حرفين على الأقل من الاسم.")); return; }
  const r = search(index, term, gov);
  if (r.exact.length) list(`مطابقة تامة (${fmt(r.exact.length)})`, r.exact.slice(0, 100), "x");
  else {
    const n = el("div", "", "note");
    n.append(el("b", "لم يظهر اسم مطابق في البيانات المتاحة"), el("div", `${gov ? "محافظة " + gov : "كل العراق"}. هذا لا يعني موافقة على الاسم، فالقرار للنقابة.`));
    out.append(n);
  }
  if (r.similar.length) list(`أسماء متشابهة (${fmt(r.similarTotal)}${r.similarTotal > r.similar.length ? `، يظهر أقرب ${r.similar.length}` : ""})`, r.similar);
}
async function load() {
  $("sync").textContent = "جارٍ تحميل البيانات…";
  try {
    const res = await fetch("/data/pharmacies.json");
    if (!res.ok) throw new Error(res.status);
    const d = await res.json();
    index = buildIndex(d);
    for (const x of d.govs) g.append(new Option(x, x));
    if (d.govs.includes(u.get("g"))) g.value = u.get("g");
    const s = $("sync"), a = el("a", "موقع نقابة صيادلة العراق");
    a.href = "https://iraqipharm.org/IDManagement/Display/pharmacy"; a.target = "_blank"; a.rel = "noopener";
    s.replaceChildren("المصدر: ", a, ` · ${fmt(d.count)} اسم · آخر تحديث ناجح: ${when(d.syncedAt)}`);
    if (!d.sync.ok) s.append(el("div", "تعذرت آخر محاولة تحديث من المصدر. تظهر آخر نسخة سليمة محفوظة.", "note"));
    run();
  } catch {
    $("sync").textContent = "";
    const n = el("div", "", "note"), b = el("button", "إعادة المحاولة", "btn");
    n.append(el("b", "تعذر الاتصال ببيانات الصيدليات"), el("p", "هذه مشكلة اتصال وليست نتيجة بحث."), b);
    b.onclick = () => { out.replaceChildren(); load(); };
    out.replaceChildren(n);
  }
}
let t;
q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(run, 180); });
g.addEventListener("change", run);
$("f").addEventListener("submit", (e) => { e.preventDefault(); run(); });
load();
