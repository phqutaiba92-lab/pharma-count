const LOC = "ar-IQ-u-nu-latn"; // Arabic text, Western digits 0123456789
const NF = new Intl.NumberFormat("en-US");
// force Western digits everywhere, whatever the phone's language settings
const toEnDigits = (x) => String(x).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/٫/g, ".").replace(/٬/g, ",");
const fmt = (n) => NF.format(n);
const fmtPct = (p) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(p) + "%";
const TF = new Intl.DateTimeFormat(LOC, { timeZone: "Asia/Baghdad", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
const DTF = new Intl.DateTimeFormat(LOC, { timeZone: "Asia/Baghdad", day: "numeric", month: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
const fmtTime = (iso) => (iso ? toEnDigits(TF.format(new Date(iso))) : "—");
const fmtDT = (iso) => (iso ? toEnDigits(DTF.format(new Date(iso))) : "—");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (s, r = document) => r.querySelector(s);
const toLatinDigits = (s) => String(s).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).trim();
const rid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, "");

async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: { "x-requested-with": "count-app" }, credentials: "same-origin", cache: opts.cache || "no-store" };
  if (opts.body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch("/api" + path, init);
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    const e = new Error((data && data.message) || "تعذّر الاتصال");
    e.status = res.status;
    e.data = data || {};
    throw e;
  }
  return data;
}

// custom modal (no native confirm/alert)
function modal({ title, html, ok = "تم", cancel = null, danger = false }) {
  return new Promise((resolve) => {
    const m = document.createElement("div");
    m.className = "modal";
    m.innerHTML = `<div class="box" role="dialog" aria-modal="true"><h3>${esc(title)}</h3><div>${html || ""}</div>
      <div class="actions">${cancel ? `<button class="btn light" data-a="0">${esc(cancel)}</button>` : ""}<button class="btn ${danger ? "" : "dark"}" data-a="1">${esc(ok)}</button></div></div>`;
    m.addEventListener("click", (e) => {
      const a = e.target.closest("[data-a]");
      if (!a) return;
      m.remove();
      resolve(a.dataset.a === "1");
    });
    document.body.appendChild(m);
    m.querySelector('[data-a="1"]').focus();
  });
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch {}
  const ta = document.createElement("textarea");
  ta.value = t; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, 99999);
  let ok = false; try { ok = document.execCommand("copy"); } catch {}
  ta.remove(); return ok;
}

// relative time in Arabic ("قبل ٣ دقائق"); skew = serverNow - clientNow
let CLOCK_SKEW = 0;
function ago(iso) {
  if (!iso) return "—";
  const sec = Math.max(0, Math.round((Date.now() + CLOCK_SKEW - new Date(iso).getTime()) / 1000));
  if (sec < 10) return "الآن";
  if (sec < 60) return `قبل ${fmt(sec)} ثانية`;
  const m = Math.floor(sec / 60);
  if (m === 1) return "قبل دقيقة";
  if (m === 2) return "قبل دقيقتين";
  if (m < 60) return `قبل ${fmt(m)} ${m <= 10 ? "دقائق" : "دقيقة"}`;
  const h = Math.floor(m / 60);
  if (h === 1) return "قبل ساعة";
  if (h === 2) return "قبل ساعتين";
  return `قبل ${fmt(h)} ${h <= 10 ? "ساعات" : "ساعة"}`;
}
function refreshAgo(root = document) {
  root.querySelectorAll("[data-ago]").forEach((el) => (el.textContent = ago(el.dataset.ago)));
}
setInterval(() => refreshAgo(), 5000);
