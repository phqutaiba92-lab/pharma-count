// Pure page templates: data in, HTML out. The admin dashboard phase can reuse them with stored content.

export const SITE = "https://iraq-pharm-count.netlify.app";
export const DISCLAIMER = "منصة إرشادية مستقلة، ولا تُعد بديلاً عن التعليمات والموافقات الرسمية للنقابة";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const jsonTag = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const fmt = (n) => new Intl.NumberFormat("en-US").format(n);
const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
const day = (d) => { const [y, m, dd] = d.split("-").map(Number); return `${dd} ${MONTHS[m - 1]} ${y}`; };
const STATUS = { ok: "مؤكدة", confirm: "تحتاج تأكيد", form: "نموذج فقط، تحتاج تأكيد", none: "لم نجد تعليمات منشورة" };
const ext = (u) => (u.startsWith("http") ? ' target="_blank" rel="noopener"' : "");

export function layout({ path, title, desc, body, script = "", ld }) {
  const nav = [["/", "الرئيسية"], ["/guide", "المعاملات"], ["/pharmacies", "أسماء الصيدليات"], ["/updates", "التحديثات"], ["/elections/25", "أرشيف الانتخابات"]];
  const on = (h) => (h === "/" ? path === "/" : path.startsWith(h));
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${SITE}${path}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website"><meta property="og:url" content="${SITE}${path}"><meta property="og:locale" content="ar_IQ">
<meta name="theme-color" content="#125c2d"><link rel="icon" href="/muamalati.svg" type="image/svg+xml">
<link rel="stylesheet" href="/fonts.css"><link rel="stylesheet" href="/site.css?v=4">
${ld ? `<script type="application/ld+json">${jsonTag(ld)}</script>` : ""}</head><body>
<a class="skip" href="#main">إلى المحتوى</a>
<div class="disc">${DISCLAIMER}</div>
<header class="top"><div class="wrap"><a class="brand" href="/"><img src="/muamalati.svg" alt="" width="44" height="44"><span><b>معاملاتي</b><span>دليل معاملات الصيدلي</span></span></a>
<a class="synd" href="https://iraqipharm.org/" target="_blank" rel="noopener"><img src="/logo.jpg" alt="" width="38" height="38"><span>المصدر: نقابة صيادلة العراق</span></a></div></header>
<nav class="main" aria-label="الأقسام"><div class="wrap">${nav.map(([h, t]) => `<a href="${h}"${on(h) ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</div></nav>
<main id="main">${body}</main>
<footer><div class="wrap"><p class="pd"><b>${DISCLAIMER}.</b></p><p>الموقع يشرح المعاملات ولا يقدّمها نيابة عن النقابة. شعار النقابة للدلالة على مصدر المعلومات فقط.</p>
<p>تصميم الصيدلاني قتيبة اكرم، <a href="https://www.instagram.com/phqut1" target="_blank" rel="noopener" dir="ltr">@phqut1</a> · <a href="/admin">دخول الإدارة</a></p></div></footer>${script}</body></html>`;
}

const card = (t) => `<li><a class="item" href="/guide/${t.id}"><h3>${esc(t.title)}</h3><span class="tag ${t.status}">${STATUS[t.status]}</span></a></li>`;
const updates = (l) => `<ul class="list">${l.map((u) => `<li>${u.url ? `<a href="${esc(u.url)}"${ext(u.url)}><b>${esc(u.title)}</b></a>` : `<b>${esc(u.title)}</b>`}<div class="muted">${day(u.date)}</div><div>${esc(u.text)}</div></li>`).join("")}</ul>`;

export function home(el, c) {
  const p = el.races[0].rows[0];
  const idx = c.transactions.map((t) => [t.id, t.title, t.words || ""]);
  return layout({ path: "/", title: "معاملاتي | دليل معاملات الصيدلي في العراق", desc: "شروط ومستمسكات ونماذج معاملات نقابة صيادلة العراق، والبحث في أسماء الصيدليات المسجلة. منصة إرشادية مستقلة.",
    ld: { "@context": "https://schema.org", "@type": "WebSite", name: "معاملاتي", alternateName: "دليل معاملات الصيدلي", url: SITE + "/", inLanguage: "ar" },
    body: `<section class="hero"><div class="wrap"><h1>معاملاتك النقابية، بمكان واحد.</h1><p>المستمسكات والخطوات والنماذج، مع مصدر كل معلومة وتاريخها.</p>
<form class="sbox" action="/pharmacies" role="search"><div class="field"><input type="search" name="q" id="q" autocomplete="off" placeholder="مثلاً: نقل صيدلية" aria-label="ابحث عن معاملة"></div><div class="sug" id="sug" hidden></div></form></div></section>
<div class="wrap"><h2>أهم المعاملات</h2><ul class="grid">${c.transactions.filter((t) => t.top).map(card).join("")}</ul><p style="margin-top:12px"><a href="/guide"><b>كل المعاملات (${c.transactions.length})</b></a></p>
<section class="panel pharm" style="margin-top:26px"><h2>هل اسم الصيدلية مستخدم؟</h2><p>ابحث في أسماء الصيدليات المجازة المنشورة على موقع النقابة، بمحافظة معينة أو بكل العراق.</p><form action="/pharmacies" class="field"><input type="search" name="q" placeholder="اسم الصيدلية" aria-label="اسم الصيدلية"><button class="btn">بحث</button></form></section>
<div class="split" style="margin-top:26px"><section class="panel"><h2>آخر التعليمات والتحديثات</h2>${updates(c.updates)}</section>
<div class="split" style="grid-template-columns:1fr;align-content:start"><section class="panel"><h2>${esc(el.title)}</h2><p>منصب النقيب: <b>${esc(p[0])}</b> بـ ${fmt(p[1])} صوت.</p><a class="btn line" href="/elections/25">أصوات كل المرشحين</a></section>
<section class="panel"><h2>روابط النقابة الرسمية</h2><ul class="list">${c.links.map((l) => `<li><a href="${esc(l.url)}"${ext(l.url)}>${esc(l.title)}</a></li>`).join("")}</ul></section></div></div></div>`,
    script: `<script type="module">import{normalize as n}from"/search.js";const T=${jsonTag(idx)}.map(t=>[...t,n(t[1]+" "+t[2])]),q=document.getElementById("q"),s=document.getElementById("sug");
q.addEventListener("input",()=>{const w=n(q.value).split(" ").filter(Boolean);s.replaceChildren();s.hidden=!w.length;if(!w.length)return;
const add=(h,t)=>{const a=document.createElement("a");a.href=h;a.textContent=t;s.append(a)};
T.filter(t=>w.every(x=>t[3].includes(x)||(x.startsWith("ال")&&t[3].includes(x.slice(2))))).slice(0,6).forEach(t=>add("/guide/"+t[0],t[1]));
add("/pharmacies?q="+encodeURIComponent(q.value.trim()),"ابحث عن «"+q.value.trim()+"» في أسماء الصيدليات")});
q.form.addEventListener("submit",e=>{const a=s.querySelector("a");if(a){e.preventDefault();location.href=a.href}});
document.addEventListener("click",e=>{if(!q.form.contains(e.target))s.hidden=true});</script>` });
}

export const guideIndex = (c) => layout({ path: "/guide", title: "كل معاملات الصيدلي | معاملاتي", desc: "قائمة معاملات نقابة صيادلة العراق: فتح ونقل الصيدلية، التجديد، التأييد، الانتماء، المذاخر والمكاتب العلمية.",
  body: `<div class="wrap"><h1 style="margin-top:22px">المعاملات</h1>${c.categories.map((k) => [k, c.transactions.filter((t) => t.cat === k.id)]).filter(([, l]) => l.length).map(([k, l]) => `<h2>${esc(k.title)}</h2><ul class="grid">${l.map(card).join("")}</ul>`).join("")}</div>` });

const ICON = { img: '<path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4"/><circle cx="15.5" cy="9" r="1.3"/>', how: '<circle cx="12" cy="12" r="9"/><path d="M9.3 9.5a2.8 2.8 0 1 1 4 2.5c-.9.5-1.3 1-1.3 2M12 17v.1"/>' };
const icon = (k) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
const helpButtons = (h) => (h ? `<div class="hb noprint">${h.sample ? `<button type="button" data-d="s-${h.id}" aria-label="نموذج: ${esc(h.title)}">${icon("img")}نموذج</button>` : ""}${h.how.length ? `<button type="button" data-d="w-${h.id}" aria-label="شلون يصير؟ ${esc(h.title)}">${icon("how")}شلون يصير؟</button>` : ""}</div>` : "");
const dialog = (id, title, body) => `<dialog id="${id}" aria-labelledby="${id}-t"><div class="dh"><h2 id="${id}-t">${esc(title)}</h2><button type="button" class="x" data-x aria-label="إغلاق">✕</button></div>${body}</dialog>`;
const helpDialogs = (h) => {
  const both = h.sample && h.how.length, pdf = h.sample?.endsWith(".pdf");
  return (h.sample ? dialog("s-" + h.id, "نموذج: " + h.title, `<p class="note">${h.official ? "نموذج رسمي منشور من النقابة. تأكد منها إنه بعده معتمد." : "مثال توضيحي من موقعنا، وليس نموذجاً رسمياً."}</p>${pdf ? "" : `<img src="${esc(h.sample)}" alt="نموذج ${esc(h.title)}" loading="lazy">`}<div class="acts"><a class="btn line" href="${esc(h.sample)}" download>تنزيل</a>${both ? `<button type="button" class="btn" data-d="w-${h.id}">شلون يصير؟</button>` : ""}</div>`) : "")
    + (h.how.length ? dialog("w-" + h.id, "شلون يصير؟ " + h.title, `<ol class="steps">${h.how.map((x) => `<li>${esc(x)}</li>`).join("")}</ol><p class="muted">نصائح عامة من موقعنا. إذا طلبت النقابة شي مختلف، اعتمد كلامها.</p>${both ? `<div class="acts"><button type="button" class="btn" data-d="s-${h.id}">شوف النموذج</button></div>` : ""}`) : "");
};

export function guidePage(t, c, draft = false) {
  const st = t.status === "ok" ? `<div class="note ok"><b>مؤكدة.</b> تحققنا من هذه التعليمات بتاريخ ${day(t.checked)}.</div>` : t.status === "none" ? `<div class="note"><b>لم نجد تعليمات منشورة لهذه المعاملة.</b> راجع النقابة مباشرة لمعرفة الشروط والمستمسكات. سنضيفها هنا حال توفر مصدر رسمي.</div>`
    : t.status === "form" ? `<div class="note"><b>المنشور رسمياً هو نموذج الطلب، ويحتاج تأكيد.</b> لم نجد خطوات أو رسوماً منشورة. تأكد من النقابة قبل التقديم.</div>`
    : `<div class="note"><b>تحتاج تأكيد.</b> المعلومات من مصدر رسمي، لكنه قديم أو غير مؤرخ. تأكد من النقابة قبل التقديم.</div>`;
  const helps = new Map((c.helps || []).filter((x) => t.docs?.some((d) => d.help === x.id)).map((x) => [x.id, x]));
  const sec = (h, x) => (x ? `<section class="panel" style="margin-top:12px"><h2>${h}</h2>${x}</section>` : "");
  return layout({ path: `/guide/${t.id}`, title: `${t.title}: المستمسكات والخطوات | معاملاتي`, desc: `${t.title} في نقابة صيادلة العراق. ${t.about}`.slice(0, 160),
    ld: { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [["المعاملات", "/guide"], [t.title, `/guide/${t.id}`]].map(([name, u], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE + u })) },
    body: `<div class="wrap" style="max-width:780px"><p class="crumb"><a href="/guide">المعاملات</a> / ${esc(c.categories.find((k) => k.id === t.cat)?.title)}</p><h1>${esc(t.title)}</h1><p>${esc(t.about)}</p>${draft ? `<div class="note"><b>معاينة مسودة، غير منشورة.</b></div>` : ""}${st}
<div class="acts"><button class="btn line" id="pr">طباعة أو حفظ PDF</button><button class="btn line" id="sh">مشاركة</button>${t.names ? `<a class="btn" href="/pharmacies">البحث عن اسم</a>` : ""}</div>
${sec("المستمسكات المطلوبة", t.docs && `<ul class="check">${t.docs.map((d, i) => `<li><label><input type="checkbox" data-i="${i}"><span>${esc(d.text)}</span></label>${helpButtons(helps.get(d.help))}</li>`).join("")}</ul><p class="muted noprint" style="margin-top:8px">تأشيراتك محفوظة على هذا الجهاز فقط.</p>${t.docsNote ? `<p>${esc(t.docsNote)}</p>` : ""}`)}
${sec("الخطوات بالترتيب", t.steps && `<ol class="steps">${t.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`)}
${sec("نصوص قانونية ذات صلة", t.legal && `<ul class="list">${t.legal.map((s) => `<li>${esc(s)}</li>`).join("")}</ul><p class="muted">نصوص منقولة للاطلاع بتاريخها، وقد تكون صدرت بعدها تعديلات أو ضوابط أحدث.</p>`)}
${sec("الرسوم والجهة", `<dl class="facts"><dt>الرسوم</dt><dd>${esc(t.fees || "لم نجد رسوماً منشورة")}</dd><dt>الجهة</dt><dd>${esc(t.office || "نقابة صيادلة العراق")}</dd>${t.online ? `<dt>إلكترونياً</dt><dd><a href="${esc(t.online.url)}" target="_blank" rel="noopener">${esc(t.online.title)}</a></dd>` : ""}</dl>`)}
${sec("النماذج الرسمية", t.forms && `<div class="forms">${t.forms.map((f) => `<a href="${esc(f.file)}" download>${f.file.endsWith(".pdf") ? `<span class="pdf">PDF</span>` : `<img src="${esc(f.file)}" alt="" loading="lazy">`}تنزيل: ${esc(f.title)}</a>`).join("")}</div>`)}
${sec("أسئلة شائعة", t.faq && t.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join(""))}
${sec("المصدر", (t.sources.length ? `<ul class="list">${t.sources.map((s) => `<li>${s.url ? `<a href="${esc(s.url)}"${ext(s.url)}>${esc(s.title)}</a>` : esc(s.title)}<div class="muted">${s.date ? "تاريخ التعليمات: " + day(s.date) : "بدون تاريخ منشور"}</div></li>`).join("")}</ul>` : "<p>لا يوجد مصدر رسمي منشور حالياً.</p>") + (t.checked ? `<p class="muted">آخر تحقق منا: ${day(t.checked)}</p>` : ""))}${[...helps.values()].map(helpDialogs).join("")}</div>`,
    script: `<script>(()=>{const K="ck:${t.id}",b=[...document.querySelectorAll("[data-i]")];let s=[];try{s=JSON.parse(localStorage.getItem(K))||[]}catch{}
b.forEach((x,i)=>{x.checked=s.includes(i);x.onchange=()=>{try{localStorage.setItem(K,JSON.stringify(b.flatMap((y,j)=>y.checked?[j]:[])))}catch{}}});
document.getElementById("pr").onclick=()=>print();
const M=document.getElementById("main");M.querySelectorAll("[data-d]").forEach(x=>x.onclick=()=>{x.closest("dialog")?.close();const d=document.getElementById(x.dataset.d);d.showModal();d.scrollTop=0});
M.querySelectorAll("dialog").forEach(d=>d.onclick=e=>{if(e.target===d||e.target.closest("[data-x]"))d.close()});const h=document.getElementById("sh");h.onclick=async()=>{try{if(navigator.share)await navigator.share({title:document.title,url:location.href});else{await navigator.clipboard.writeText(location.href);h.textContent="تم نسخ الرابط"}}catch{}}})()</script>` });
}

export const updatesPage = (c) => layout({ path: "/updates", title: "آخر التعليمات والتحديثات | معاملاتي", desc: "آخر التعليمات والتحديثات التي تخص معاملات الصيادلة في العراق.", body: `<div class="wrap" style="max-width:780px"><h1 style="margin-top:22px">آخر التعليمات والتحديثات</h1><section class="panel">${updates(c.updates)}</section></div>` });

export const pharmaciesPage = () => layout({ path: "/pharmacies", title: "البحث عن أسماء الصيدليات المسجلة في العراق | معاملاتي", desc: "ابحث إن كان اسم الصيدلية مسجلاً في بيانات نقابة صيادلة العراق، حسب المحافظة أو في كل العراق.",
  body: `<div class="wrap" style="max-width:780px"><h1 style="margin-top:22px">أسماء الصيدليات المسجلة</h1><p>النتيجة استرشادية. الموافقة على الاسم تصدر من النقابة حصراً.</p>
<form class="filters" id="f"><input type="search" id="q" placeholder="اسم الصيدلية" aria-label="اسم الصيدلية" autocomplete="off"><select id="g" aria-label="المحافظة"><option value="">كل العراق</option></select></form>
<p class="muted" id="sync">جارٍ تحميل البيانات…</p><div id="out" aria-live="polite"></div></div>`,
  script: `<script type="module" src="/pharmacies.js?v=1"></script>` });

export function electionPage(el) {
  const names = Object.fromEntries(el.live.candidates.map((c) => [c.id, c.name])), order = el.live.candidates.map((c) => c.id);
  const table = (r) => `<h2 id="${r.id}">${esc(r.title)}</h2><div class="scroll"><table class="tbl"><thead><tr><th class="rk">ت</th><th>اسم المرشح</th><th class="num">الأصوات</th></tr></thead><tbody>${r.rows.map(([n, v], i) => `<tr class="${i < r.green ? "g" : i < r.green + r.yellow ? "y" : ""}"><td class="rk">${i + 1}</td><td>${esc(n)}</td><td class="num">${fmt(v)}</td></tr>`).join("")}</tbody></table></div>`;
  return layout({ path: "/elections/25", title: "نتائج انتخابات الدورة 25 لنقابة صيادلة العراق | معاملاتي", desc: "أصوات كل المرشحين في انتخابات الدورة 25: النقيب ومجلس النقابة ولجان الانضباط، مع التفصيل حسب المحافظات.",
    body: `<div class="wrap" style="max-width:860px"><h1 style="margin-top:22px">${esc(el.title)}</h1><p>أرشيف للقراءة فقط: ${el.races.reduce((a, r) => a + r.rows.length, 0)} مرشحاً وعدد أصوات كل واحد. الأخضر: الفائزون. الأصفر: مؤشَّر في الجدول الأصلي بعد الفائزين.</p>
<div class="jump">${el.races.map((r) => `<a href="#${r.id}">${esc(r.title)}</a>`).join("")}<a href="#provinces">حسب المحافظات</a></div>${el.races.map(table).join("")}
<h2 id="provinces">أصوات منصب النقيب حسب المحافظات</h2><p class="muted">من المتابعة المباشرة للفرز على هذا الموقع (${fmt(el.live.total)} صوت). يوجد فرق صوت واحد عن الجدول النهائي أعلاه لحيدر المؤذن (4,642 مقابل 4,643)، والجدول النهائي هو المعتمد.</p>
<div class="scroll"><table class="tbl"><thead><tr><th>المحافظة</th>${order.map((c) => `<th class="num">${esc(names[c])}</th>`).join("")}<th class="num">المجموع</th></tr></thead><tbody>${el.live.provinces.map((p) => `<tr><td>${esc(p.name)}</td>${order.map((c) => `<td class="num">${fmt(p.votes[c])}</td>`).join("")}<td class="num">${fmt(p.total)}</td></tr>`).join("")}</tbody></table></div></div>` });
}

export const notFound = () => layout({ path: "/404", title: "الصفحة غير موجودة | معاملاتي", desc: "الصفحة غير موجودة", body: `<div class="wrap"><h1 style="margin-top:30px">الصفحة غير موجودة</h1><p><a class="btn" href="/guide">كل المعاملات</a></p></div>` });

export const unavailable = () => layout({ path: "/", title: "تعذر التحميل | معاملاتي", desc: "تعذر تحميل المحتوى مؤقتاً", body: `<div class="wrap"><h1 style="margin-top:30px">تعذر تحميل المحتوى مؤقتاً</h1><p>أعد المحاولة بعد قليل.</p></div>` });
export const sitemap = (c) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["/", "/guide", "/pharmacies", "/updates", "/elections/25", ...c.transactions.map((t) => "/guide/" + t.id)].map((p) => `<url><loc>${SITE}${p}</loc></url>`).join("")}</urlset>\n`;
