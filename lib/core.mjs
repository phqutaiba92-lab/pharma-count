// Core logic: storage (Netlify Blobs, strong reads + ETag conditional writes), auth, votes, audit.
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { PROVINCES, DEFAULT_CANDIDATES } from "./config.mjs";

const STORE_NAME = "pharm-election-count";
const MAX_VOTES = 200000;
const SESSION_HOURS = 14;
const LOGIN_MAX_FAILS = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const PROVINCE_CODES = new Set(PROVINCES.map((p) => p.code));

// ---------- storage ----------
// Always create the store per call: Netlify issues a short-lived Blobs token per invocation,
// so caching it across invocations makes a warm instance fail with "Token expired".
export function store() {
  if (process.env.LOCAL_BLOBS_URL) {
    // local testing only (tests/dev-server.mjs)
    return getStore({
      name: STORE_NAME,
      siteID: "local",
      token: "local",
      edgeURL: process.env.LOCAL_BLOBS_URL,
      uncachedEdgeURL: process.env.LOCAL_BLOBS_URL,
      consistency: "strong",
    });
  }
  return getStore({ name: STORE_NAME, consistency: "strong" });
}

async function readJSON(key) {
  const r = await store().getWithMetadata(key, { type: "json", consistency: "strong" });
  if (!r) return { data: null, etag: null };
  return { data: r.data, etag: r.etag };
}

export class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/**
 * Optimistic transaction on one JSON blob. `fn(data)` mutates and returns a result,
 * or returns {noWrite:true, result} to skip writing. Retries on ETag conflict.
 */
async function transact(key, init, fn, attempts = 12) {
  for (let i = 0; i < attempts; i++) {
    const { data, etag } = await readJSON(key);
    const draft = data ? structuredClone(data) : init();
    const out = await fn(draft);
    if (out && out.noWrite) return out.result;
    const opts = etag ? { onlyIfMatch: etag } : { onlyIfNew: true };
    const w = await store().setJSON(key, draft, opts);
    if (w.modified) return out;
    await new Promise((r) => setTimeout(r, 15 + Math.random() * 40 * (i + 1)));
  }
  throw new HttpError(503, "busy", "الخادم مشغول، أعد المحاولة");
}

// ---------- election state ----------
function initState() {
  return {
    v: 0,
    updatedAt: null,
    candidates: DEFAULT_CANDIDATES.map((c) => ({ ...c })),
    provinces: {}, // code -> { votes:{c1..}, updatedAt, by }
    prevRanks: null,
    rankChangedAt: null,
    reqs: [], // recent request ids for de-duplication
    expected: {}, // code -> number|null (overrides config)
    feed: [], // recent public events
  };
}

async function getState() {
  const { data } = await readJSON("state");
  return data || initState();
}

function expectedOf(s, code) {
  if (s.expected && Object.prototype.hasOwnProperty.call(s.expected, code)) return s.expected[code];
  return PROVINCES.find((p) => p.code === code)?.expected ?? null;
}
function pushFeed(s, ev) {
  s.feed = [...(s.feed || []), ev].slice(-40);
}

function totals(state) {
  const t = {};
  for (const c of state.candidates) t[c.id] = 0;
  for (const p of Object.values(state.provinces)) {
    if (!p || !p.votes) continue;
    for (const c of state.candidates) t[c.id] += p.votes[c.id] || 0;
  }
  return t;
}

// Competition ranking: 100,100,50 -> 1,1,3. All zero -> null (no ranking yet).
function ranks(state) {
  const t = totals(state);
  const sum = Object.values(t).reduce((a, b) => a + b, 0);
  if (sum === 0) return null;
  const r = {};
  for (const c of state.candidates) {
    r[c.id] = 1 + state.candidates.filter((o) => t[o.id] > t[c.id]).length;
  }
  return r;
}

// Public results: cached in memory for 2.5s per warm instance; if storage refuses a read
// (e.g. rate limit under heavy traffic) serve the last good snapshot instead of failing.
let _pub = { t: 0, data: null };
export async function publicView() {
  if (!process.env.NO_PUBLIC_CACHE && _pub.data && Date.now() - _pub.t < 2500) return _pub.data;
  try {
    const data = await buildPublic();
    const st = await siteStats().catch(() => null);
    data.stats = st ? { visitors: st.visitors + (data.visitorBase || 0), live: st.live, approx: (data.visitorBase || 0) > 0 } : null;
    delete data.visitorBase;
    _pub = { t: Date.now(), data };
    return _pub.data;
  } catch (e) {
    console.error("publicView strong read failed", e?.message);
    try {
      const d = await store().get("state", { type: "json" }); // eventual (edge-cached) read
      if (d) { _pub = { t: Date.now(), data: await buildPublic(d) }; return _pub.data; }
    } catch (e2) { console.error("eventual read failed", e2?.message); }
    if (_pub.data) return { ..._pub.data, stale: true };
    throw e;
  }
}
async function buildPublic(pre) {
  const s = pre || (await getState());
  const t = totals(s);
  const r = ranks(s);
  const grand = Object.values(t).reduce((a, b) => a + b, 0);
  const candidates = s.candidates
    .map((c) => {
      const rank = r ? r[c.id] : null;
      const prev = s.prevRanks ? s.prevRanks[c.id] : null;
      const tiedWith = r ? s.candidates.filter((o) => o.id !== c.id && r[o.id] === rank).map((o) => o.id) : [];
      return {
        id: c.id,
        ballot: c.ballot,
        name: c.name,
        votes: t[c.id],
        pct: grand ? (t[c.id] / grand) * 100 : 0,
        rank,
        prevRank: prev ?? null,
        move: rank && prev ? (rank < prev ? "up" : rank > prev ? "down" : "same") : "same",
        tied: tiedWith.length > 0,
        tiedWith,
      };
    })
    .sort((a, b) => b.votes - a.votes || a.ballot - b.ballot);
  const provinces = PROVINCES.map((p) => {
    const rec = s.provinces[p.code];
    const reported = !!(rec && rec.votes);
    const expected = expectedOf(s, p.code);
    return {
      expected,
      code: p.code,
      name: p.name,
      reported,
      votes: reported ? rec.votes : null,
      total: reported ? Object.values(rec.votes).reduce((a, b) => a + b, 0) : null,
      updatedAt: reported ? rec.updatedAt : null,
      final: reported ? !!rec.final : false,
    };
  });
  return {
    v: s.v,
    updatedAt: s.updatedAt,
    rankChangedAt: s.rankChangedAt,
    grandTotal: grand,
    reportedCount: provinces.filter((p) => p.reported).length,
    finalCount: provinces.filter((p) => p.final).length,
    feed: (s.feed || []).slice(-8).reverse(),
    news: s.news && s.news.text ? s.news : null,
    visitorBase: s.visitorBase || 0,
    provinceCount: PROVINCES.length,
    candidates,
    order: s.candidates.map((c) => ({ id: c.id, name: c.name, ballot: c.ballot })),
    provinces,
    serverTime: new Date().toISOString(),
  };
}

export async function provinceVotes(code) {
  const s = await getState();
  const rec = s.provinces[code];
  return {
    province: code,
    provinceName: PROVINCES.find((p) => p.code === code)?.name,
    candidates: s.candidates.map((c) => ({ id: c.id, name: c.name, ballot: c.ballot })),
    reported: !!(rec && rec.votes),
    votes: rec && rec.votes ? rec.votes : null,
    updatedAt: rec ? rec.updatedAt : null,
    final: !!(rec && rec.votes && rec.final),
    expected: expectedOf(s, code),
    v: s.v,
  };
}

function toInt(x) {
  if (typeof x === "string") {
    x = x.trim().replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
    if (!/^\d+$/.test(x)) return NaN;
    x = Number(x);
  }
  return Number.isInteger(x) ? x : NaN;
}

function validCount(n) {
  if (!Number.isInteger(n) || n < 0) throw new HttpError(400, "invalid_number", "القيمة يجب أن تكون عدداً صحيحاً غير سالب");
  if (n > MAX_VOTES) throw new HttpError(400, "too_large", "القيمة كبيرة بشكل غير منطقي");
  return n;
}

/**
 * Apply a vote change for one province.
 * body: { requestId, op: "batch"|"inc"|"set", values?, candidate?, delta?, value?, confirmDecrease? }
 */
export async function changeVotes(session, province, body) {
  const requestId = String(body.requestId || "");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(requestId)) throw new HttpError(400, "bad_request_id", "معرّف الطلب غير صالح");
  if (!PROVINCE_CODES.has(province)) throw new HttpError(400, "bad_province", "محافظة غير معروفة");
  const op = body.op;
  if (!["batch", "inc", "set", "final", "expected", "clear"].includes(op)) throw new HttpError(400, "bad_op", "عملية غير معروفة");

  let audit = null;
  const result = await transact("state", initState, (s) => {
    const dup = s.reqs.find((r) => r.id === requestId);
    if (dup) return { noWrite: true, result: { duplicate: true } };

    const ids = s.candidates.map((c) => c.id);
    const rec = s.provinces[province] || { votes: null, updatedAt: null, by: null };
    if (op === "clear") {
      if (session.role !== "admin") throw new HttpError(403, "forbidden", "المسح للأدمن فقط");
      if (!rec.votes) return { noWrite: true, result: { noChange: true } };
      const now = new Date().toISOString();
      const rBefore = ranks(s);
      delete s.provinces[province];
      const rAfter = ranks(s);
      if (JSON.stringify(rBefore) !== JSON.stringify(rAfter)) { s.prevRanks = rBefore; s.rankChangedAt = now; }
      s.feed = (s.feed || []).filter((e) => e.p !== province);
      s.v += 1;
      s.updatedAt = now;
      s.reqs.push({ id: requestId, v: s.v });
      s.reqs = s.reqs.slice(-400);
      audit = { v: s.v, t: now, user: session.username, role: session.role, province, op: "clear", requestId,
        changes: ids.map((id) => ({ c: id, name: s.candidates.find((x) => x.id === id)?.name, before: rec.votes[id], after: null })) };
      return { v: s.v };
    }
    if (op === "expected") {
      let val = body.value === null || body.value === "" ? null : validCount(toInt(body.value));
      const prev = expectedOf(s, province);
      if (prev === val) return { noWrite: true, result: { noChange: true } };
      const now = new Date().toISOString();
      s.expected = { ...(s.expected || {}), [province]: val };
      s.v += 1;
      s.updatedAt = now;
      s.reqs.push({ id: requestId, v: s.v });
      s.reqs = s.reqs.slice(-400);
      audit = { v: s.v, t: now, user: session.username, role: session.role, province, op: "expected", requestId,
        changes: [{ c: "expected", name: "مجموع المحافظة", before: prev, after: val }] };
      return { v: s.v };
    }
    if (op === "final") {
      if (!rec.votes) throw new HttpError(400, "not_reported", "أدخل أرقام المحافظة أولاً");
      const fin = body.final === true;
      if (!!rec.final === fin) return { noWrite: true, result: { noChange: true } };
      const now = new Date().toISOString();
      s.provinces[province] = { ...rec, final: fin, finalAt: now, updatedAt: now, by: session.uid };
      pushFeed(s, { t: now, p: province, kind: fin ? "final" : "prelim" });
      s.v += 1;
      s.updatedAt = now;
      s.reqs.push({ id: requestId, v: s.v });
      s.reqs = s.reqs.slice(-400);
      audit = { v: s.v, t: now, user: session.username, role: session.role, province, op: "final", requestId,
        changes: [{ c: "status", name: "حالة الفرز", before: rec.final ? "نهائية" : "أولية", after: fin ? "نهائية" : "أولية" }] };
      return { v: s.v };
    }
    const before = rec.votes ? { ...rec.votes } : Object.fromEntries(ids.map((i) => [i, 0]));
    const after = { ...before };

    if (op === "batch") {
      const vals = body.values || {};
      for (const id of ids) after[id] = validCount(toInt(vals[id]));
    } else {
      const cid = body.candidate;
      if (!ids.includes(cid)) throw new HttpError(400, "bad_candidate", "مرشح غير معروف");
      if (op === "inc") {
        const d = body.delta;
        if (d !== 1 && d !== -1) throw new HttpError(400, "bad_delta", "الزيادة يجب أن تكون +1 أو −1");
        if (before[cid] + d < 0) throw new HttpError(400, "negative", "لا يمكن أن يصبح العدد سالباً");
        after[cid] = before[cid] + d;
      } else {
        after[cid] = validCount(toInt(body.value));
      }
    }

    const changes = ids.filter((id) => after[id] !== before[id] || !rec.votes).map((id) => ({ c: id, before: rec.votes ? before[id] : null, after: after[id] }));
    const decreases = changes.filter((c) => c.before !== null && c.after < c.before);
    if (op !== "inc" && decreases.length && body.confirmDecrease !== true) {
      throw new HttpError(409, "confirm_decrease", "هذا التعديل يقلّل العدد ويحتاج تأكيد", { decreases });
    }

    const now = new Date().toISOString();
    if (changes.length === 0 && rec.votes) {
      // nothing changed; still remember the request id
      s.reqs.push({ id: requestId, v: s.v });
      s.reqs = s.reqs.slice(-400);
      return { noChange: true, votes: after, v: s.v };
    }

    const rBefore = ranks(s);
    s.provinces[province] = { votes: after, updatedAt: now, by: session.uid, final: !!rec.final, finalAt: rec.finalAt || null };
    const rAfter = ranks(s);
    if (JSON.stringify(rBefore) !== JSON.stringify(rAfter)) {
      s.prevRanks = rBefore;
      s.rankChangedAt = now;
    }
    s.v += 1;
    s.updatedAt = now;
    s.reqs.push({ id: requestId, v: s.v });
    s.reqs = s.reqs.slice(-400);
    const deltas = {};
    for (const c of changes) deltas[c.c] = c.after - (c.before ?? 0);
    const lastEv = (s.feed || [])[s.feed?.length - 1];
    // merge rapid +1/-1 taps from the same province into one feed line (within 60s)
    if (lastEv && lastEv.kind === "votes" && lastEv.p === province && Date.parse(now) - Date.parse(lastEv.t) < 60000) {
      for (const [k, d] of Object.entries(deltas)) lastEv.d[k] = (lastEv.d[k] || 0) + d;
      lastEv.t = now;
    } else pushFeed(s, { t: now, p: province, kind: rec.votes ? "votes" : "first", d: deltas });
    audit = {
      v: s.v,
      t: now,
      user: session.username,
      role: session.role,
      province,
      op,
      requestId,
      changes: changes.map((c) => ({ ...c, name: s.candidates.find((x) => x.id === c.c)?.name })),
    };
    return { votes: after, v: s.v };
  });

  if (audit) await writeAudit(audit);
  const fresh = await provinceVotes(province);
  return { ok: true, duplicate: !!result.duplicate, ...fresh };
}

export async function renameCandidates(session, names) {
  let audit = null;
  await transact("state", initState, (s) => {
    const changes = [];
    for (const c of s.candidates) {
      if (names[c.id] === undefined) continue;
      const n = String(names[c.id]).trim().replace(/\s+/g, " ");
      if (n.length < 2 || n.length > 60) throw new HttpError(400, "bad_name", "اسم غير صالح");
      if (n !== c.name) {
        changes.push({ c: c.id, before: c.name, after: n });
        c.name = n;
      }
    }
    if (!changes.length) return { noWrite: true, result: {} };
    s.v += 1;
    s.updatedAt = new Date().toISOString();
    audit = { v: s.v, t: s.updatedAt, user: session.username, role: session.role, province: null, op: "rename", changes };
    return {};
  });
  if (audit) await writeAudit(audit);
  return { ok: true };
}

// ---------- audit ----------
async function writeAudit(entry) {
  const key = `audit/${entry.t}-${crypto.randomBytes(4).toString("hex")}`;
  for (let i = 0; i < 3; i++) {
    try {
      await store().setJSON(key, entry);
      return;
    } catch (e) {
      if (i === 2) console.error("audit write failed", e);
    }
  }
}

export async function listAudit(limit = 200) {
  const { blobs } = await store().list({ prefix: "audit/" });
  const keys = blobs.map((b) => b.key).sort().slice(-limit).reverse();
  const items = await Promise.all(keys.map((k) => store().get(k, { type: "json", consistency: "strong" })));
  return items.filter(Boolean);
}

// ---------- users ----------
const PW_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
function randomString(n, alphabet = PW_ALPHABET) {
  let s = "";
  for (let i = 0; i < n; i++) s += alphabet[crypto.randomInt(alphabet.length)];
  return s;
}

function hashPassword(pw, salt = crypto.randomBytes(16).toString("hex")) {
  const h = crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex");
  return { salt, hash: h };
}
function verifyPassword(pw, salt, hash) {
  const h = crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });
  const ref = Buffer.from(hash, "hex");
  return ref.length === h.length && crypto.timingSafeEqual(h, ref);
}

async function getUsers() {
  const { data } = await readJSON("users");
  return data || { users: {} };
}

function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    province: u.province,
    provinceName: PROVINCES.find((p) => p.code === u.province)?.name,
    repName: u.repName || "",
    disabled: !!u.disabled,
    createdAt: u.createdAt,
    passwordResetAt: u.passwordResetAt || null,
    lastLoginAt: u.lastLoginAt || null,
  };
}

export async function listUsers() {
  const { users } = await getUsers();
  return Object.values(users)
    .map(publicUser)
    .sort((a, b) => a.provinceName.localeCompare(b.provinceName, "ar") || a.createdAt.localeCompare(b.createdAt));
}

export async function createUser(admin, province, repName) {
  if (!PROVINCE_CODES.has(province)) throw new HttpError(400, "bad_province", "اختر محافظة صحيحة");
  repName = String(repName || "").trim().slice(0, 60);
  const password = randomString(14);
  const { salt, hash } = hashPassword(password);
  const out = await transact("users", () => ({ users: {} }), (d) => {
    let username;
    do {
      username = `${province}-${randomString(4, "abcdefghjkmnpqrstuvwxyz23456789")}`;
    } while (Object.values(d.users).some((u) => u.username === username));
    const id = crypto.randomUUID();
    d.users[id] = { id, username, province, repName, salt, hash, sv: 1, disabled: false, createdAt: new Date().toISOString(), createdBy: admin.username };
    return { user: publicUser(d.users[id]) };
  });
  await writeAudit({ t: new Date().toISOString(), user: admin.username, role: "admin", province, op: "create_account", changes: [{ c: "account", before: null, after: out.user.username }] });
  return { ...out, password };
}

export async function setDisabled(admin, id, disabled) {
  const out = await transact("users", () => ({ users: {} }), (d) => {
    const u = d.users[id];
    if (!u) throw new HttpError(404, "not_found", "الحساب غير موجود");
    u.disabled = !!disabled;
    u.sv = (u.sv || 1) + 1; // kill existing sessions
    return { user: publicUser(u) };
  });
  await writeAudit({ t: new Date().toISOString(), user: admin.username, role: "admin", province: out.user.province, op: disabled ? "disable_account" : "enable_account", changes: [{ c: "account", before: null, after: out.user.username }] });
  return out;
}

export async function resetPassword(admin, id) {
  const password = randomString(14);
  const { salt, hash } = hashPassword(password);
  const out = await transact("users", () => ({ users: {} }), (d) => {
    const u = d.users[id];
    if (!u) throw new HttpError(404, "not_found", "الحساب غير موجود");
    u.salt = salt;
    u.hash = hash;
    u.sv = (u.sv || 1) + 1; // invalidates old sessions
    u.passwordResetAt = new Date().toISOString();
    return { user: publicUser(u) };
  });
  await writeAudit({ t: new Date().toISOString(), user: admin.username, role: "admin", province: out.user.province, op: "reset_password", changes: [{ c: "account", before: null, after: out.user.username }] });
  return { ...out, password };
}

// ---------- sessions ----------
let _secret;
async function secret() {
  if (_secret) return _secret;
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) return (_secret = process.env.SESSION_SECRET);
  const existing = await store().get("session-secret", { consistency: "strong" });
  if (existing) return (_secret = existing);
  const s = crypto.randomBytes(48).toString("hex");
  await store().set("session-secret", s, { onlyIfNew: true });
  return (_secret = (await store().get("session-secret", { consistency: "strong" })) || s);
}

function adminSv() {
  // changing ADMIN_PASSWORD in env invalidates all admin sessions
  return crypto.createHash("sha256").update(String(process.env.ADMIN_PASSWORD || "")).digest("hex").slice(0, 12);
}

const b64 = (s) => Buffer.from(s).toString("base64url");
async function sign(payload) {
  const body = b64(JSON.stringify(payload));
  const mac = crypto.createHmac("sha256", await secret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export async function readSession(req) {
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)sid=([^;]+)/);
  if (!m) return null;
  const [body, mac] = m[1].split(".");
  if (!body || !mac) return null;
  const expect = crypto.createHmac("sha256", await secret()).update(body).digest("base64url");
  if (expect.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(expect), Buffer.from(mac))) return null;
  let p;
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString());
  } catch {
    return null;
  }
  if (!p.exp || p.exp < Date.now()) return null;
  if (p.role === "admin") {
    if (!process.env.ADMIN_USERNAME || p.sv !== adminSv()) return null;
    return { uid: "admin", role: "admin", username: process.env.ADMIN_USERNAME };
  }
  const { users } = await getUsers();
  const u = users[p.uid];
  if (!u || u.disabled || u.sv !== p.sv) return null;
  return { uid: u.id, role: "rep", username: u.username, province: u.province };
}

export function sessionCookie(token, req) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_HOURS * 3600}${secure}`;
}
export function clearCookie(req) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`;
}

// ---------- login + rate limiting ----------
function rlKey(kind, v) {
  return `ratelimit/${kind}-${crypto.createHash("sha256").update(String(v)).digest("hex").slice(0, 24)}`;
}
async function rlCheck(keys) {
  for (const k of keys) {
    const r = await store().get(k, { type: "json", consistency: "strong" });
    if (r && r.lockUntil && r.lockUntil > Date.now()) {
      const mins = Math.ceil((r.lockUntil - Date.now()) / 60000);
      throw new HttpError(429, "locked", `محاولات كثيرة. حاول بعد ${mins} دقيقة`);
    }
  }
}
async function rlFail(keys) {
  for (const k of keys) {
    await transact(k, () => ({ fails: 0, first: Date.now() }), (r) => {
      if (Date.now() - r.first > LOGIN_WINDOW_MS) {
        r.fails = 0;
        r.first = Date.now();
        r.lockUntil = 0;
      }
      r.fails += 1;
      if (r.fails >= LOGIN_MAX_FAILS) r.lockUntil = Date.now() + LOGIN_WINDOW_MS;
      return {};
    }, 4).catch(() => {});
  }
}
async function rlClear(keys) {
  for (const k of keys) await store().delete(k).catch(() => {});
}

function safeEq(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export async function login(username, password, ip) {
  username = String(username || "").trim().toLowerCase();
  password = String(password || "");
  if (!username || !password || username.length > 64 || password.length > 128) throw new HttpError(400, "bad_input", "أدخل اسم المستخدم وكلمة المرور");
  // per-IP and per-(IP+username): a wrong-password attack can't lock the real admin/rep out from their own device
  const keys = [rlKey("ip", ip || "unknown"), rlKey("ipuser", `${ip}|${username}`)];
  await rlCheck(keys);

  const adminUser = String(process.env.ADMIN_USERNAME || "").trim().toLowerCase();
  const adminPass = process.env.ADMIN_PASSWORD || "";
  if (adminUser && adminPass.length >= 10 && username === adminUser) {
    if (safeEq(password, adminPass)) {
      await rlClear(keys);
      return { token: await sign({ role: "admin", sv: adminSv(), exp: Date.now() + SESSION_HOURS * 3600e3 }), role: "admin" };
    }
    await rlFail(keys);
    throw new HttpError(401, "bad_credentials", "اسم المستخدم أو كلمة المرور غير صحيحة");
  }

  const { users } = await getUsers();
  const u = Object.values(users).find((x) => x.username === username);
  const ok = u ? verifyPassword(password, u.salt, u.hash) : (verifyPassword(password, "0".repeat(32), "0".repeat(64)), false);
  if (!ok || u.disabled) {
    await rlFail(keys);
    throw new HttpError(401, "bad_credentials", u && ok && u.disabled ? "هذا الحساب معطّل" : "اسم المستخدم أو كلمة المرور غير صحيحة");
  }
  await rlClear(keys);
  transact("users", () => ({ users: {} }), (d) => {
    if (d.users[u.id]) d.users[u.id].lastLoginAt = new Date().toISOString();
    return {};
  }, 3).catch(() => {});
  return { token: await sign({ role: "rep", uid: u.id, sv: u.sv, exp: Date.now() + SESSION_HOURS * 3600e3 }), role: "rep" };
}

export function adminConfigured() {
  return !!(process.env.ADMIN_USERNAME && (process.env.ADMIN_PASSWORD || "").length >= 10);
}


// ---------- latest news (admin) ----------
export async function setNews(session, text) {
  text = String(text ?? "").replace(/\r/g, "").trim().slice(0, 600);
  let audit = null;
  await transact("state", initState, (s) => {
    const before = s.news?.text || "";
    if (before === text) return { noWrite: true, result: {} };
    const now = new Date().toISOString();
    s.news = text ? { text, updatedAt: now } : null;
    s.v += 1;
    s.updatedAt = s.updatedAt || now;
    audit = { t: now, user: session.username, role: session.role, province: null, op: "news", changes: [{ c: "news", name: "آخر الأخبار", before: before || null, after: text || null }] };
    return {};
  });
  if (audit) await writeAudit(audit);
  return { ok: true };
}

// ---------- visitor counter ----------
// total visitors: each device counted once (id kept in its browser); sharded counter avoids write conflicts.
// live viewers: each open page sends a heartbeat every 2 minutes -> one tiny key per viewer per 2-minute bucket.
const SHARDS = 8;
const BUCKET_MS = 120000;
const validId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{12,64}$/.test(id);

export async function recordHit(id) {
  if (!validId(id)) throw new HttpError(400, "bad_id", "bad id");
  const w = await store().set(`visitors/${id}`, "1", { onlyIfNew: true });
  if (w.modified) {
    const shard = `counter/visitors-${crypto.randomInt(SHARDS)}`;
    await transact(shard, () => ({ n: 0 }), (c) => { c.n = (c.n || 0) + 1; return {}; }, 8).catch(() => {});
  }
  await recordHeartbeat(id);
  return { ok: true };
}

export async function recordHeartbeat(id) {
  if (!validId(id)) throw new HttpError(400, "bad_id", "bad id");
  const b = Math.floor(Date.now() / BUCKET_MS);
  await store().set(`live/${b}/${id}`, "1");
  return { ok: true };
}

let _stats = { t: 0, data: null };
export async function siteStats() {
  if (!process.env.NO_PUBLIC_CACHE && _stats.data && Date.now() - _stats.t < 30000) return _stats.data;
  const st = store();
  const shards = await Promise.all(Array.from({ length: SHARDS }, (_, i) => st.get(`counter/visitors-${i}`, { type: "json" }).catch(() => null)));
  const visitors = shards.reduce((a, c) => a + ((c && c.n) || 0), 0);
  const b = Math.floor(Date.now() / BUCKET_MS);
  const [prev, cur] = await Promise.all([st.list({ prefix: `live/${b - 1}/` }), st.list({ prefix: `live/${b}/` })]);
  const live = Math.max(prev.blobs.length, cur.blobs.length);
  _stats = { t: Date.now(), data: { visitors, live } };
  return _stats.data;
}

// visitors before the counter existed (admin-entered estimate)
export async function setVisitorBase(session, value) {
  const n = validCount(toInt(value));
  let audit = null;
  await transact("state", initState, (s) => {
    const before = s.visitorBase || 0;
    if (before === n) return { noWrite: true, result: {} };
    s.visitorBase = n;
    s.v += 1;
    const now = new Date().toISOString();
    audit = { t: now, user: session.username, role: session.role, province: null, op: "visitor_base", changes: [{ c: "visitors", name: "زوار سابقين (تقدير)", before, after: n }] };
    return {};
  });
  if (audit) await writeAudit(audit);
  return { ok: true };
}
