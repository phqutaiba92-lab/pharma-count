// One self-contained preview.html with every page (private review only; embeds the licensed font when present).
// npm run build -- .preview && node scripts/preview.mjs <pharmacies-source.json>
import fs from "node:fs/promises";
import path from "node:path";
import { parseSource } from "../lib/pharmacies.mjs";
import { TRANSACTIONS } from "../data/guide.mjs";
const D = ".preview/", rd = (f) => fs.readFile(D + f, "utf8");
const MIME = { ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const b64 = async (u) => `data:${MIME[path.extname(u)]};base64,${(await fs.readFile(D + u.slice(1))).toString("base64")}`;
const safe = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const files = { "/": "index", "/guide": "guide", "/pharmacies": "pharmacies", "/updates": "updates", "/elections/25": "elections/25" };
for (const t of TRANSACTIONS) files["/guide/" + t.id] = "guide/" + t.id;
const pages = {}, assets = {};
for (const [p, f] of Object.entries(files)) {
  const h = await rd(f + ".html"), js = h.slice(h.indexOf("</footer>")).match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1] || "";
  pages[p] = { t: h.match(/<title>(.*?)<\/title>/)[1], m: h.match(/<main id="main">([\s\S]*?)<\/main>/)[1], js: js.replace('import{normalize as n}from"/search.js";', "const n=normalize;").replace("location.href=a.href", 'GO(a.getAttribute("href"))') };
}
for (const u of new Set(JSON.stringify(pages).match(/\/(?:forms|samples)\/[\w-]+\.(?:jpg|png)/g))) assets[u] = await b64(u);
const shell = await rd("index.html");
let css = await rd("site.css"), font = await rd("fonts/greta.css").catch(() => "");
for (const [, u] of font.matchAll(/url\("([^"]+)"\)/g)) font = font.replace(u, await b64(u));
const snap = { syncedAt: (await fs.stat(process.argv[2])).mtime.toISOString(), ...parseSource(JSON.parse(await fs.readFile(process.argv[2], "utf8"))), sync: { ok: true } };
pages["/pharmacies"].js = (await rd("pharmacies.js")).replace(/^import.*$/m, "").replace(/history\.replaceState\(.*\);/, "").replace(/location\.search/g, "QUERY").replace('await fetch("/data/pharmacies.json")', "{ ok: true, json: async () => SNAP }");
let head = shell.slice(shell.indexOf('<div class="disc">'), shell.indexOf('<main id="main">')), foot = shell.match(/<footer>[\s\S]*?<\/footer>/)[0];
head = head.replaceAll("/muamalati.svg", await b64("/muamalati.svg")).replaceAll("/logo.jpg", await b64("/logo.jpg"));
const app = `${(await rd("search.js")).replace(/^export /gm, "")}
const PAGES=${safe(pages)},ASSETS=${safe(assets)},SNAP=${safe(snap)},main=document.getElementById("main");
function GO(to){const [p,h]=to.split("#"),[u,q=""]=p.split("?");const g=PAGES[u];if(!g)return;document.title=g.t;
main.innerHTML=g.m.replace(/\\/(?:forms|samples)\\/[\\w-]+\\.(?:jpg|png)/g,x=>ASSETS[x]);
document.querySelectorAll("nav.main a").forEach(a=>{const r=a.getAttribute("href");(r==="/"?u==="/":u.startsWith(r))?a.setAttribute("aria-current","page"):a.removeAttribute("aria-current")});
scrollTo(0,0);if(g.js)new Function("normalize","buildIndex","search","SNAP","QUERY","GO",g.js)(normalize,buildIndex,search,SNAP,q?"?"+q:"",GO)}
document.addEventListener("click",e=>{const a=e.target.closest("a");if(!a)return;const h=a.getAttribute("href");if(h[0]==="#"){e.preventDefault();document.getElementById(h.slice(1))?.scrollIntoView();return}
if(h[0]==="/"){e.preventDefault();if(h==="/admin")alert("صفحة الدخول غير متوفرة بملف المعاينة");else GO(h)}});
document.addEventListener("submit",e=>{if(e.defaultPrevented)return;e.preventDefault();GO("/pharmacies?"+new URLSearchParams(new FormData(e.target)))});
GO("/");`;
await fs.writeFile("preview.html", `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>معاملاتي (معاينة)</title><style>${font}${css}</style></head><body>${head}<main id="main"></main>${foot}<script>${app.replace(/<\/script/gi, "<\\/script")}</script></body></html>`);
console.log("preview.html", Math.round((await fs.stat("preview.html")).size / 1024) + "KB");
