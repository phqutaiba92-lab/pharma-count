import {
  HttpError, publicView, provinceVotes, changeVotes, renameCandidates, listAudit,
  listUsers, createUser, setDisabled, resetPassword,
  readSession, sessionCookie, clearCookie, login, adminConfigured,
  setNews, recordHit, recordHeartbeat, setVisitorBase,
} from "../../lib/core.mjs";
import { adminContent } from "../../lib/admin-content.mjs";
import { PROVINCES } from "../../lib/config.mjs";

// Results of session 25 are final: numbers and candidate names are read-only for everyone.
// Accounts and logs stay untouched. Only the automated tests turn this off.
const electionLocked = () => process.env.ELECTION_LOCK !== "off";
function requireUnlocked() {
  if (electionLocked()) throw new HttpError(423, "locked_final", "النتائج نهائية ومؤرشفة، ولا يمكن تعديلها");
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

async function body(req) {
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, "bad_json", "طلب غير صالح");
  }
}

function requireCsrf(req) {
  // Custom header can't be sent cross-site without CORS preflight (which we never allow).
  if (req.headers.get("x-requested-with") !== "count-app") throw new HttpError(403, "csrf", "طلب مرفوض");
}

async function requireSession(req, role) {
  const s = await readSession(req);
  if (!s) throw new HttpError(401, "unauthenticated", "انتهت الجلسة، سجّل الدخول مجدداً");
  if (role && s.role !== role) throw new HttpError(403, "forbidden", "غير مسموح");
  return s;
}

export default async (req, context) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "") || "/";
  const m = req.method;
  try {
    if (m !== "GET") requireCsrf(req);

    // ---- public ----
    // Shared CDN cache (all edge nodes): the function runs ~once per 3s no matter how many viewers.
    if (m === "GET" && path === "/public")
      return json(await publicView(), 200, {
        "cache-control": "public, max-age=0, must-revalidate",
        "netlify-cdn-cache-control": "public, durable, s-maxage=20, stale-while-revalidate=20",
        "netlify-vary": "query",
      });

    // ---- visitor counter (anonymous, no personal data stored) ----
    if (m === "POST" && path === "/hit") return json(await recordHit((await body(req)).id));
    if (m === "POST" && path === "/hb") return json(await recordHeartbeat((await body(req)).id));

    // ---- auth ----
    if (m === "POST" && path === "/login") {
      const b = await body(req);
      const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "unknown";
      const r = await login(b.username, b.password, ip);
      return json({ ok: true, role: r.role }, 200, { "set-cookie": sessionCookie(r.token, req) });
    }
    if (m === "POST" && path === "/logout") return json({ ok: true }, 200, { "set-cookie": clearCookie(req) });
    if (m === "GET" && path === "/me") {
      const s = await readSession(req);
      if (!s) return json({ loggedIn: false, adminConfigured: adminConfigured() });
      const out = { loggedIn: true, role: s.role, username: s.username, provinces: PROVINCES };
      if (s.role === "rep") out.board = await provinceVotes(s.province);
      return json(out);
    }

    // ---- votes (rep: own province only, decided by the server; admin: any) ----
    if (path === "/votes") {
      const s = await requireSession(req);
      let province;
      if (m === "GET") {
        province = s.role === "admin" ? url.searchParams.get("province") : s.province;
        if (s.role === "rep" && url.searchParams.get("province") && url.searchParams.get("province") !== s.province)
          throw new HttpError(403, "forbidden_province", "لا يمكنك الوصول لمحافظة أخرى");
        return json(await provinceVotes(province));
      }
      if (m === "POST") {
        requireUnlocked();
        const b = await body(req);
        if (s.role === "admin") province = b.province;
        else {
          if (b.province && b.province !== s.province) throw new HttpError(403, "forbidden_province", "لا يمكنك تعديل محافظة أخرى");
          province = s.province;
        }
        return json(await changeVotes(s, province, b));
      }
    }

    // ---- admin ----
    if (path.startsWith("/admin/")) {
      const s = await requireSession(req, "admin");
      if (path === "/admin/content" || path.startsWith("/admin/content/")) return await adminContent(req, path.slice(15), s);
      if (m === "GET" && path === "/admin/users") return json({ users: await listUsers() });
      if (m === "POST" && path === "/admin/users") {
        const b = await body(req);
        return json(await createUser(s, b.province, b.repName));
      }
      let mm;
      if (m === "POST" && (mm = path.match(/^\/admin\/users\/([\w-]+)\/(disable|enable|reset)$/))) {
        if (mm[2] === "reset") return json(await resetPassword(s, mm[1]));
        return json(await setDisabled(s, mm[1], mm[2] === "disable"));
      }
      if (m === "POST" && path === "/admin/candidates") {
        requireUnlocked();
        const b = await body(req);
        return json(await renameCandidates(s, b.names || {}));
      }
      if (m === "POST" && path === "/admin/visitor-base") {
        const b = await body(req);
        return json(await setVisitorBase(s, b.value));
      }
      if (m === "POST" && path === "/admin/news") {
        const b = await body(req);
        return json(await setNews(s, b.text));
      }
      if (m === "GET" && path === "/admin/audit") return json({ entries: await listAudit(300) });
    }

    return json({ error: "not_found" }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message, ...(e.extra || {}) }, e.status);
    console.error(e);
    return json({ error: "server", message: "خطأ في الخادم، أعد المحاولة" }, 500);
  }
};

export const config = { path: "/api/*" };
