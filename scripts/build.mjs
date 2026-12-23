// Builds the static files into dist/. Pages edited from the dashboard are rendered on request (netlify/functions/pages.mjs).
// With a folder argument, also writes those pages from the starting content: used by the tests and scripts/preview.mjs.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as R from "../site/render.mjs";
import { seed, publicContent } from "../lib/content.mjs";
import el from "../data/election-25.mjs";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), OUT = path.resolve(ROOT, process.argv[2] || "dist");
await fs.rm(OUT, { recursive: true, force: true });
await fs.cp(path.join(ROOT, "public"), OUT, { recursive: true });
// Greta Arabic is licensed and kept out of git: used only when its files are present, otherwise Kufam.
const greta = await fs.readFile(path.join(ROOT, "public/fonts/greta.css"), "utf8").catch(() => null);
await fs.writeFile(path.join(OUT, "fonts.css"), greta || `@import url("https://fonts.googleapis.com/css2?family=Kufam:wght@400..800&display=swap");\n`);
const pages = { "/pharmacies": R.pharmaciesPage(), "/elections/25": R.electionPage(el), "/404": R.notFound() };
if (process.argv[2]) {
  const c = publicContent(seed());
  Object.assign(pages, { "/index": R.home(el, c), "/guide": R.guideIndex(c), "/updates": R.updatesPage(c) });
  for (const t of c.transactions) pages[`/guide/${t.id}`] = R.guidePage(t, c);
}
for (const [p, html] of Object.entries(pages)) {
  const f = path.join(OUT, p + ".html");
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, html);
}
await fs.writeFile(path.join(OUT, "robots.txt"), `User-agent: *\nDisallow: /login\nDisallow: /admin\nDisallow: /api/\nSitemap: ${R.SITE}/sitemap.xml\n`);
console.log(`built ${Object.keys(pages).length} pages`);
