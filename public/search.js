// Arabic name matching. Shared by the pharmacies page (browser) and the tests (Node).
const DIGITS = "٠١٢٣٤٥٦٧٨٩", DIGITS_FA = "۰۱۲۳۴۵۶۷۸۹";
export function normalize(s) {
  return String(s ?? "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640\u200B-\u200F]/g, "") // harakat, tatweel, invisible marks
    .replace(/[أإآٱ]/g, "ا").replace(/[ىیئ]/g, "ي").replace(/ؤ/g, "و").replace(/ة/g, "ه").replace(/ک/g, "ك").replace(/ء/g, "")
    .replace(/[٠-٩]/g, (d) => DIGITS.indexOf(d)).replace(/[۰-۹]/g, (d) => DIGITS_FA.indexOf(d))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim()
    .replace(/^صيدليه (?=\S)/, "");
}
// looser key: ignores spaces and the article "ال" at word starts
export const looseKey = (n) => n.split(" ").map((w) => (w.length > 4 && w.startsWith("ال") ? w.slice(2) : w)).join("");

// edit distance, giving up above max
export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

export function buildIndex(snapshot) {
  return snapshot.items.map(([name, gov]) => {
    const n = normalize(name);
    return { name, gov: snapshot.govs[gov], n, k: looseKey(n) };
  });
}

/** Returns { exact, similar, similarTotal }. gov = "" searches all of Iraq. */
export function search(index, query, gov = "", limit = 60) {
  const q = normalize(query);
  if (q.length < 2) return { exact: [], similar: [], similarTotal: 0 };
  const k = looseKey(q), max = k.length <= 3 ? 0 : k.length <= 6 ? 1 : 2;
  const exact = [], similar = [];
  for (const e of index) {
    if (gov && e.gov !== gov) continue;
    if (e.n === q) { exact.push(e); continue; }
    let score = -1;
    if (e.k === k) score = 0;
    else if (e.n.startsWith(q + " ")) score = 1;
    else if ((" " + e.n + " ").includes(" " + q + " ")) score = 2;
    else if (k.length >= 3 && e.k.startsWith(k)) score = 3;
    else if (k.length >= 3 && e.k.includes(k)) score = 4;
    else if (max) { const d = distance(k, e.k, max); if (d <= max) score = 4 + d; }
    if (score >= 0) similar.push([score, e]);
  }
  similar.sort((a, b) => a[0] - b[0] || a[1].n.length - b[1].n.length || a[1].n.localeCompare(b[1].n, "ar"));
  return { exact, similar: similar.slice(0, limit).map((x) => x[1]), similarTotal: similar.length };
}
