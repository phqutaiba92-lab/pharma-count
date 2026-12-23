// Builds the static site into dist/:  node scripts/build.mjs
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as R from "../site/render.mjs";
import { TRANSACTIONS } from "../data/guide.mjs";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), OUT = path.join(ROOT, "dist");
const el = JSON.parse(await fs.readFile(path.join(ROOT, "data/election-25.json"), "utf8"));
await fs.rm(OUT, { recursive: true, force: true });
await fs.cp(path.join(ROOT, "public"), OUT, { recursive: true });
const pages = { "/": R.home(el), "/guide": R.guideIndex(), "/pharmacies": R.pharmaciesPage(), "/updates": R.updatesPage(), "/elections/25": R.electionPage(el) };
for (const t of TRANSACTIONS) pages[`/guide/${t.id}`] = R.guidePage(t);
for (const [p, html] of Object.entries(pages)) {
  const f = path.join(OUT, p === "/" ? "index.html" : p + ".html");
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, html);
}
await fs.writeFile(path.join(OUT, "404.html"), R.notFound());
await fs.writeFile(path.join(OUT, "robots.txt"), `User-agent: *\nDisallow: /login\nDisallow: /api/\nSitemap: ${R.SITE}/sitemap.xml\n`);
await fs.writeFile(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(pages).map((p) => `<url><loc>${R.SITE}${p}</loc></url>`).join("")}</urlset>\n`);
console.log(`built ${Object.keys(pages).length} pages`);
