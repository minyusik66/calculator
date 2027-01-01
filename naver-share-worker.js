/* 부동산 고객관리 - 네이버매물 공유 서버 (Cloudflare Workers)
   /naver : 네이버매물 목록 (관리자가 올리고 공유자가 받음)
   /book  : 함께 쓰는 매물·고객. 휴대폰에서 암호화한 덩어리만 보관하며, 서버는 공유 암호를 모르므로 내용을 읽을 수 없습니다.
            관리자 것과 공유자 것을 따로 두어 서로 덮어쓰지 않습니다.

   설정 > 바인딩(Bindings)   : KV 네임스페이스, 변수 이름 DB
   설정 > 변수 및 비밀       : 유형 Secret 으로 두 개
       ADMIN_KEY = 올리는 사람(사장님) 비밀번호
       VIEW_KEY  = 공유자 비밀번호
   비밀번호는 서로 다르게, 각각 10자 이상. 이 파일에는 적지 마세요. */

const TRADES = ["전세", "월세", "매매", "기타"];
const TEXT = ["b", "ex", "sup", "fl", "dir", "dong", "note", "agent", "date", "no", "link"];
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

function reply(status, body) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
async function same(a, b) {
  const enc = new TextEncoder();
  const [x, y] = (await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))))).map((d) => new Uint8Array(d));
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
const range = (v) => (Array.isArray(v) && Number.isFinite(v[0]) ? [v[0], Number.isFinite(v[1]) ? v[1] : null] : null);
/* 정해진 매물 항목만 남기고 나머지는 버린다 */
function clean(o) {
  if (!o || !o.b || !TRADES.includes(o.t) || !range(o.p)) return null;
  const c = { t: o.t, p: range(o.p), r: range(o.r) };
  for (const f of TEXT) c[f] = String(o[f] ?? "").slice(0, 300);
  return c;
}

/* 함께 쓰는 매물·고객 (암호문) */
async function book(req, env, url, role) {
  if (req.method === "GET") {
    const out = { role };
    for (const who of ["admin", "view"]) {
      const d = await env.DB.get("book:" + who, "json"), at = d ? d.at : 0;
      out[who] = { at, data: d && Number(url.searchParams.get(who)) !== at ? d.data : null };
    }
    return reply(200, out);
  }
  if (req.method === "PUT") {
    const text = await req.text();
    if (text.length > 12000000) return reply(413, { error: "자료가 너무 큽니다." });
    let data;
    try { data = JSON.parse(text).data; } catch { /* 아래에서 거절 */ }
    if (typeof data !== "string" || data.length < 40 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return reply(400, { error: "암호화된 자료가 아닙니다." });
    const at = Date.now();
    await env.DB.put("book:" + role, JSON.stringify({ at, data }));
    return reply(200, { role, at });
  }
  if (req.method === "DELETE") { /* 서버에 있는 암호문 지우기: 관리자는 둘 다, 공유자는 자기 것 */
    for (const who of role === "admin" ? ["admin", "view"] : ["view"]) await env.DB.delete("book:" + who);
    return reply(200, { role });
  }
  return reply(405, { error: "지원하지 않는 요청입니다." });
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    if (url.pathname !== "/naver" && url.pathname !== "/book") return reply(404, { error: "주소를 확인해 주세요." });
    const admin = env.ADMIN_KEY || "", view = env.VIEW_KEY || "";
    if (!env.DB || admin.length < 10 || view.length < 10 || admin === view)
      return reply(500, { error: "서버 설정이 끝나지 않았습니다. KV 연결(DB)과 서로 다른 10자 이상 비밀번호 두 개를 확인해 주세요." });

    let key = "";
    try { key = decodeURIComponent((req.headers.get("Authorization") || "").replace(/^Bearer /, "")); } catch { /* 잘못된 값 */ }
    const role = (await same(key, admin)) ? "admin" : (await same(key, view)) ? "view" : "";
    if (!role) return reply(401, { error: "비밀번호가 맞지 않습니다." });

    if (url.pathname === "/book") return book(req, env, url, role);

    if (req.method === "GET") {
      const data = await env.DB.get("naver", "json");
      const at = data ? data.at : 0;
      return reply(200, { role, at, list: data && Number(url.searchParams.get("since")) !== at ? data.list : null });
    }
    if (req.method === "PUT") {
      if (role !== "admin") return reply(403, { error: "올리는 권한이 없는 비밀번호입니다." });
      const text = await req.text();
      if (text.length > 3000000) return reply(413, { error: "자료가 너무 큽니다." });
      let body;
      try { body = JSON.parse(text); } catch { return reply(400, { error: "자료 형식이 맞지 않습니다." }); }
      const list = (Array.isArray(body && body.list) ? body.list : []).slice(0, 3000).map(clean).filter(Boolean);
      if (!list.length) return reply(400, { error: "올릴 매물이 없습니다." });
      const at = Date.now();
      await env.DB.put("naver", JSON.stringify({ at, list }));
      return reply(200, { role, at, count: list.length });
    }
    return reply(405, { error: "지원하지 않는 요청입니다." });
  },
};
