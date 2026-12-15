// LED 볼륨 3D 시뮬레이션 서버 (Cloudflare Workers + D1)
//  - 로그인: 메일로 보내는 1회용 링크 (비밀번호 없음)
//    데스크톱 앱은 요청할 때 받은 비밀값(poll)으로 결과를 물어본다. 메일 링크를 브라우저에서 열면 앱이 로그인된다
//  - 공유 링크: 현장 사양을 올리면 고객이 로그인 없이 3D를 보는 주소를 만든다. 기본 7일, 금액은 기본 숨김
//  - /v/<id>: 고객용 뷰어로 보낸다 (정적 파일 app/index.html?share=<id>)
import { validate } from '../../app/spec.js';

const now = () => Math.floor(Date.now() / 1000);
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LOGIN_MINUTES = 15, SESSION_DAYS = 30, MAX_SPEC_BYTES = 512 * 1024, LOGIN_PER_HOUR = 5;

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

// 데스크톱 앱(app://sim)처럼 허용한 출처에서만 다른 출처 요청을 받는다
function cors(req, env) {
  const origin = req.headers.get('origin'), allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-max-age': '86400', vary: 'Origin' };
}

async function body(req) {
  const text = await req.text();
  if (text.length > MAX_SPEC_BYTES * 2) throw new HttpError(413, '요청이 너무 큽니다');
  try { return JSON.parse(text || '{}'); } catch (e) { throw new HttpError(400, 'JSON 형식이 아닙니다'); }
}

async function account(req, env) {
  const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') || '');
  if (!m) throw new HttpError(401, '로그인이 필요합니다');
  const row = await env.DB.prepare('SELECT a.id, a.email, a.plan FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.hash = ? AND s.expires_at > ?').bind(await sha(m[1]), now()).first();
  if (!row) throw new HttpError(401, '로그인이 만료됐습니다. 다시 로그인해 주세요');
  if (row.plan === 'stopped') throw new HttpError(403, '이용이 중지된 계정입니다');
  return row;
}

// 로그인 메일. RESEND_API_KEY가 있으면 Resend로 보낸다. 개발 모드(DEV_LOGIN_LINKS=1)에서는 보내지 않는다
async function sendLoginMail(env, email, link) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) throw new HttpError(503, '메일 발송이 아직 설정되지 않았습니다');
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [email], subject: 'LED 시뮬레이션 로그인 링크', text: `아래 주소를 열면 로그인됩니다. ${LOGIN_MINUTES}분 동안 한 번만 쓸 수 있습니다.\n\n${link}\n\n요청한 적이 없다면 이 메일은 무시하셔도 됩니다.` }) });
  if (!r.ok) throw new HttpError(502, '로그인 메일을 보내지 못했습니다');
}

// 고객에게 보여 줄 사양: 금액을 숨기면 단가·금액을 지우고, 원본 파일 이름 같은 내부 정보는 항상 뺀다
export function publicSpec(spec, hidePrices) {
  const s = structuredClone(spec);
  delete s.source; delete s.saved_at;
  if (hidePrices) {
    for (const q of s.quote || []) q.unit_price = null;
    for (const f of s.fixtures || []) { delete f.unit_price; delete f.price; }
  }
  return s;
}

async function openSession(env, email, t) {
  let acc = await env.DB.prepare('SELECT id, email, plan FROM accounts WHERE email = ?').bind(email).first();
  if (!acc) { acc = { id: rand(12), email, plan: 'beta' }; await env.DB.prepare('INSERT INTO accounts (id, email, plan, created_at) VALUES (?, ?, ?, ?)').bind(acc.id, acc.email, acc.plan, t).run(); }
  if (acc.plan === 'stopped') throw new HttpError(403, '이용이 중지된 계정입니다');
  const session = rand(32);
  await env.DB.prepare('INSERT INTO sessions (hash, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)').bind(await sha(session), acc.id, t + SESSION_DAYS * 86400, t).run();
  return { session, email: acc.email, plan: acc.plan };
}
const page = text => new Response(`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>로그인</title><body style="font:16px/1.6 system-ui,sans-serif;background:#0a0c0f;color:#ece8df;padding:40px 24px"><p>${text}</p>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });

const routes = {
  'GET /api/health': async () => json({ ok: true }),

  'POST /api/auth/request': async (req, env, url) => {
    const b = await body(req), email = String(b.email || '').trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 200) throw new HttpError(400, '메일 주소를 확인해 주세요');
    const t = now();
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_tokens WHERE email = ? AND created_at > ?').bind(email, t - 3600).first();
    if (recent.n >= LOGIN_PER_HOUR) throw new HttpError(429, '로그인 요청이 너무 잦습니다. 잠시 뒤에 다시 시도해 주세요');
    // 앱 로그인(app: true): 세션은 링크를 연 브라우저가 아니라, 이 응답의 poll 값을 가진 앱에만 준다
    const token = rand(32), poll = b.app === true ? rand(32) : null;
    await env.DB.prepare('INSERT INTO login_tokens (hash, email, expires_at, poll_hash, created_at) VALUES (?, ?, ?, ?, ?)').bind(await sha(token), email, t + LOGIN_MINUTES * 60, poll && await sha(poll), t).run();
    const link = `${url.origin}/api/auth/verify?token=${token}`, out = { ok: true, ...(poll ? { poll } : {}) };
    if (env.DEV_LOGIN_LINKS === '1') return json({ ...out, dev_link: link });
    await sendLoginMail(env, email, link);
    return json(out);
  },

  // 메일의 링크(브라우저)와 앱(JSON) 양쪽에서 쓴다
  'GET /api/auth/verify': async (req, env, url) => {
    const token = url.searchParams.get('token') || '', t = now(), hash = await sha(token);
    // 한 번만 쓸 수 있게, 아직 안 쓴 토큰일 때만 사용 표시가 된다
    const used = await env.DB.prepare('UPDATE login_tokens SET used_at = ? WHERE hash = ? AND used_at IS NULL AND expires_at > ? RETURNING email, poll_hash').bind(t, hash, t).first();
    if (!used) throw new HttpError(400, '로그인 링크가 만료됐거나 이미 사용됐습니다. 다시 요청해 주세요');
    const wantsJson = (req.headers.get('accept') || '').includes('application/json');
    // 앱에서 요청한 로그인: 여기서는 확인만 하고, 세션은 앱이 /api/auth/poll로 받아 간다
    if (used.poll_hash) return wantsJson ? json({ ok: true, app: true }) : page('확인했습니다. 앱으로 돌아가면 로그인되어 있습니다. 이 창은 닫으셔도 됩니다.');
    const s = await openSession(env, used.email, t);
    if (wantsJson) return json(s);
    // 브라우저: 세션을 저장하고 시작 화면으로 돌아간다. 값은 JSON.stringify로만 넣는다
    const html = `<!DOCTYPE html><meta charset="utf-8"><title>로그인</title><p>로그인했습니다. 잠시 뒤 시작 화면으로 이동합니다.</p><script>localStorage.setItem('sim-session',${JSON.stringify(JSON.stringify({ session: s.session, email: s.email })).replace(/</g, '\\u003c')});location.replace('/home.html');</script>`;
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  },

  // 앱이 로그인 결과를 물어본다. 메일 링크가 열린 뒤 한 번만 세션을 내준다
  'POST /api/auth/poll': async (req, env) => {
    const poll = String((await body(req)).poll || ''), t = now(), hash = await sha(poll);
    const row = await env.DB.prepare('SELECT used_at, claimed_at, expires_at FROM login_tokens WHERE poll_hash = ?').bind(hash).first();
    if (!poll || !row || row.claimed_at) throw new HttpError(400, '로그인 요청을 찾지 못했습니다. 다시 요청해 주세요');
    if (!row.used_at) { if (row.expires_at <= t) throw new HttpError(400, '로그인 링크가 만료됐습니다. 다시 요청해 주세요'); return json({ pending: true }, 202); }
    if (row.used_at + 600 <= t) throw new HttpError(400, '로그인 확인 뒤 시간이 너무 지났습니다. 다시 요청해 주세요');
    const got = await env.DB.prepare('UPDATE login_tokens SET claimed_at = ? WHERE poll_hash = ? AND claimed_at IS NULL RETURNING email').bind(t, hash).first();
    if (!got) throw new HttpError(400, '로그인 요청을 찾지 못했습니다. 다시 요청해 주세요');
    return json(await openSession(env, got.email, t));
  },

  'GET /api/me': async (req, env) => { const a = await account(req, env); return json({ email: a.email, plan: a.plan }); },

  'POST /api/auth/logout': async (req, env) => {
    const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') || '');
    if (m) await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha(m[1])).run();
    return json({ ok: true });
  },

  'POST /api/shares': async (req, env, url) => {
    const a = await account(req, env), b = await body(req), spec = b.spec;
    const errs = validate(spec);
    if (errs.length) throw new HttpError(400, '현장 사양에 오류가 있습니다: ' + errs.slice(0, 3).join(' / '));
    const text = JSON.stringify(spec);
    if (text.length > MAX_SPEC_BYTES) throw new HttpError(413, '현장 사양이 너무 큽니다');
    const t = now(), max = Number(env.MAX_ACTIVE_SHARES || 30);
    const active = await env.DB.prepare('SELECT COUNT(*) AS n FROM shares WHERE account_id = ? AND revoked_at IS NULL AND expires_at > ?').bind(a.id, t).first();
    if (active.n >= max) throw new HttpError(409, `열려 있는 공유 링크는 ${max}개까지입니다. 쓰지 않는 링크를 닫아 주세요`);
    const id = rand(16), days = Number(env.SHARE_DAYS || 7), expires = t + days * 86400, hide = b.hide_prices === false ? 0 : 1;
    await env.DB.prepare('INSERT INTO shares (id, account_id, title, spec, hide_prices, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, a.id, String(spec.title || '현장').slice(0, 200), text, hide, expires, t).run();
    return json({ id, url: `${url.origin}/v/${id}`, expires_at: expires, hide_prices: !!hide }, 201);
  },

  'GET /api/shares': async (req, env, url) => {
    const a = await account(req, env);
    const { results } = await env.DB.prepare('SELECT id, title, hide_prices, expires_at, revoked_at, views, extended, created_at FROM shares WHERE account_id = ? ORDER BY created_at DESC LIMIT 200').bind(a.id).all();
    const t = now();
    return json({ shares: results.map(r => ({ id: r.id, title: r.title, url: `${url.origin}/v/${r.id}`, hide_prices: !!r.hide_prices, expires_at: r.expires_at, created_at: r.created_at, views: r.views, extended: r.extended, status: r.revoked_at ? 'closed' : r.expires_at <= t ? 'expired' : 'open' })) });
  },
};

// 링크 기간 연장 (본인 것만). 닫지 않은 링크면 기간이 지난 뒤에도 정리되기 전까지 다시 열 수 있다
async function extendShare(req, env, id) {
  const a = await account(req, env), t = now(), days = Number(env.SHARE_DAYS || 7), maxExt = Number(env.MAX_EXTENDS || 3), max = Number(env.MAX_ACTIVE_SHARES || 30);
  const plans = (env.EXTEND_PLANS || 'beta,paid').split(',').map(x => x.trim());
  if (!plans.includes(a.plan)) throw new HttpError(402, '기간 연장은 유료 이용에서 쓸 수 있습니다');
  const r = await env.DB.prepare('SELECT expires_at, revoked_at, extended FROM shares WHERE id = ? AND account_id = ?').bind(id, a.id).first();
  if (!r) throw new HttpError(404, '공유 링크를 찾지 못했습니다');
  if (r.revoked_at) throw new HttpError(409, '닫은 링크는 연장할 수 없습니다. 새 링크를 만들어 주세요');
  if (r.extended >= maxExt) throw new HttpError(409, `한 링크는 ${maxExt}번까지 연장할 수 있습니다. 새 링크를 만들어 주세요`);
  if (r.expires_at <= t) { // 기간이 지난 링크를 다시 열면 열린 링크 수에 들어간다
    const active = await env.DB.prepare('SELECT COUNT(*) AS n FROM shares WHERE account_id = ? AND revoked_at IS NULL AND expires_at > ?').bind(a.id, t).first();
    if (active.n >= max) throw new HttpError(409, `열려 있는 공유 링크는 ${max}개까지입니다. 쓰지 않는 링크를 닫아 주세요`);
  }
  const expires = Math.max(r.expires_at, t) + days * 86400;
  // 읽은 뒤 바뀌었으면(동시에 두 번 누름) 적용하지 않는다
  const u = await env.DB.prepare('UPDATE shares SET expires_at = ?, extended = extended + 1 WHERE id = ? AND account_id = ? AND revoked_at IS NULL AND extended = ? RETURNING extended').bind(expires, id, a.id, r.extended).first();
  if (!u) throw new HttpError(409, '다시 시도해 주세요');
  return json({ ok: true, expires_at: expires, extended: u.extended });
}

// 예약 정리(하루 한 번): 지난 로그인 기록과 세션, 그리고 닫히거나 기간이 지난 지 KEEP_DAYS가 넘은 링크(현장 사양 포함)를 지운다
export async function cleanup(env, t = now()) {
  const keep = Number(env.KEEP_DAYS || 30) * 86400;
  const r = await env.DB.batch([
    env.DB.prepare('DELETE FROM login_tokens WHERE expires_at < ?').bind(t - 86400),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t),
    env.DB.prepare('DELETE FROM shares WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR expires_at < ?').bind(t - keep, t - keep),
  ]);
  return { login_tokens: r[0].meta.changes, sessions: r[1].meta.changes, shares: r[2].meta.changes };
}

async function shareById(req, env, id, method) {
  if (method === 'DELETE') { // 링크 닫기 (본인 것만)
    const a = await account(req, env);
    const r = await env.DB.prepare('UPDATE shares SET revoked_at = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL RETURNING id').bind(now(), id, a.id).first();
    if (!r) throw new HttpError(404, '공유 링크를 찾지 못했습니다');
    return json({ ok: true });
  }
  if (method !== 'GET') throw new HttpError(405, '지원하지 않는 요청입니다');
  // 고객 조회: 로그인 없이 id만으로 연다. id는 추측할 수 없는 128비트 난수
  const r = await env.DB.prepare('SELECT title, spec, hide_prices, expires_at, revoked_at FROM shares WHERE id = ?').bind(id).first();
  if (!r) throw new HttpError(404, '공유 링크를 찾지 못했습니다');
  if (r.revoked_at) throw new HttpError(410, '닫힌 공유 링크입니다. 보내 주신 업체에 다시 요청해 주세요');
  if (r.expires_at <= now()) throw new HttpError(410, '기간이 지난 공유 링크입니다. 보내 주신 업체에 다시 요청해 주세요');
  await env.DB.prepare('UPDATE shares SET views = views + 1 WHERE id = ?').bind(id).run();
  return json({ spec: publicSpec(JSON.parse(r.spec), !!r.hide_prices), hide_prices: !!r.hide_prices, expires_at: r.expires_at });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), ch = cors(req, env);
    try {
      if (req.method === 'OPTIONS' && url.pathname.startsWith('/api/')) return new Response(null, { status: 204, headers: ch });
      if (url.pathname === '/' && req.method === 'GET') return new Response(null, { status: 302, headers: { location: '/home.html' } });
      // 고객용 주소 → 뷰어. 검색 엔진에 남지 않게 하고, 주소가 다른 사이트로 새지 않게 한다
      const v = /^\/v\/([A-Za-z0-9_-]{10,64})$/.exec(url.pathname);
      if (v && req.method === 'GET') return new Response(null, { status: 302, headers: { location: `/index.html?share=${v[1]}`, 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' } });
      let res;
      const s = /^\/api\/shares\/([A-Za-z0-9_-]{10,64})$/.exec(url.pathname);
      const x = /^\/api\/shares\/([A-Za-z0-9_-]{10,64})\/extend$/.exec(url.pathname);
      if (x && req.method === 'POST') res = await extendShare(req, env, x[1]);
      else if (s) res = await shareById(req, env, s[1], req.method);
      else {
        const h = routes[`${req.method} ${url.pathname}`];
        if (!h) throw new HttpError(404, '없는 주소입니다');
        res = await h(req, env, url);
      }
      for (const k in ch) res.headers.set(k, ch[k]);
      return res;
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status, ch);
      console.error(e);
      return json({ error: '서버 오류가 났습니다' }, 500, ch);
    }
  },  async scheduled(event, env, ctx) { ctx.waitUntil(cleanup(env).then(r => console.log('정리', JSON.stringify(r)))); },
};
