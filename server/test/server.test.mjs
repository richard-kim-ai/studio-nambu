// 실행: (server 폴더에서) npm test
// Cloudflare 로컬 모의 환경(wrangler getPlatformProxy)의 실제 D1(SQLite)에 대고 Worker의 fetch를 직접 부른다.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import worker, { publicSpec, cleanup } from '../src/index.js';

const here = new URL('..', import.meta.url).pathname;
const seocho = JSON.parse(readFileSync(new URL('../../app/specs/seocho.json', import.meta.url), 'utf8'));
let px, env;
const O = 'https://sim.example';
const call = async (method, path, { body, session, headers = {} } = {}) => {
  const res = await worker.fetch(new Request(O + path, { method, headers: { ...(session ? { authorization: `Bearer ${session}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }), env);
  const type = res.headers.get('content-type') || '';
  return { status: res.status, headers: res.headers, data: type.includes('json') ? await res.json() : await res.text() };
};
const login = async email => {
  const r = await call('POST', '/api/auth/request', { body: { email } });
  assert.equal(r.status, 200);
  const v = await call('GET', new URL(r.data.dev_link).pathname + new URL(r.data.dev_link).search, { headers: { accept: 'application/json' } });
  assert.equal(v.status, 200);
  return { session: v.data.session, link: r.data.dev_link };
};

before(async () => {
  px = await getPlatformProxy({ configPath: join(here, 'wrangler.jsonc'), persist: { path: mkdtempSync(join(tmpdir(), 'sim-d1-')) } });
  env = { ...px.env, DEV_LOGIN_LINKS: '1' };
  for (const stmt of readFileSync(join(here, 'schema.sql'), 'utf8').replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
});
after(async () => { await px.dispose(); });

test('로그인: 1회용 링크는 한 번만 쓸 수 있고, 세션으로 내 정보를 읽는다', async () => {
  assert.equal((await call('POST', '/api/auth/request', { body: { email: 'not-an-email' } })).status, 400);
  const { session, link } = await login('Owner@Example.com');
  const me = await call('GET', '/api/me', { session });
  assert.deepEqual(me.data, { email: 'owner@example.com', plan: 'beta' });
  const again = await call('GET', new URL(link).pathname + new URL(link).search, { headers: { accept: 'application/json' } });
  assert.equal(again.status, 400);
  assert.equal((await call('GET', '/api/me')).status, 401);
  assert.equal((await call('GET', '/api/me', { session: 'wrong' })).status, 401);
  // 토큰과 세션은 원문이 아니라 해시로만 저장된다
  const rows = await env.DB.prepare('SELECT hash FROM sessions').all();
  assert.ok(rows.results.length >= 1 && rows.results.every(r => r.hash !== session));
  await call('POST', '/api/auth/logout', { session });
  assert.equal((await call('GET', '/api/me', { session })).status, 401);
});

test('로그인 요청은 한 시간에 5번까지', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/auth/request', { body: { email: 'many@example.com' } })).status, 200);
  assert.equal((await call('POST', '/api/auth/request', { body: { email: 'many@example.com' } })).status, 429);
});

test('메일 설정이 없고 개발 모드도 아니면 링크를 응답에 담지 않는다', async () => {
  const saved = env.DEV_LOGIN_LINKS; env.DEV_LOGIN_LINKS = '';
  const r = await call('POST', '/api/auth/request', { body: { email: 'prod@example.com' } });
  env.DEV_LOGIN_LINKS = saved;
  assert.equal(r.status, 503); assert.equal(r.data.dev_link, undefined);
});

test('공유 링크: 만들기, 고객 조회(금액 숨김), 목록, 닫기', async () => {
  const { session } = await login('vendor@example.com');
  assert.equal((await call('POST', '/api/shares', { body: { spec: seocho } })).status, 401);
  assert.equal((await call('POST', '/api/shares', { session, body: { spec: { room: {} } } })).status, 400);
  const made = await call('POST', '/api/shares', { session, body: { spec: seocho } });
  assert.equal(made.status, 201);
  assert.match(made.data.url, /^https:\/\/sim\.example\/v\/[A-Za-z0-9_-]{20,}$/);
  assert.equal(made.data.hide_prices, true);
  assert.ok(Math.abs(made.data.expires_at - (Date.now() / 1000 + 7 * 86400)) < 60);
  // 고객은 로그인 없이 연다. 금액과 원본 파일 이름은 빠진다
  const seen = await call('GET', `/api/shares/${made.data.id}`);
  assert.equal(seen.status, 200);
  assert.equal(seen.data.spec.title, seocho.title);
  assert.ok(seen.data.spec.quote.every(q => q.unit_price === null));
  assert.equal(seen.data.spec.source, undefined);
  assert.ok(!JSON.stringify(seen.data).includes('624000'));
  // 금액을 보이게 만든 링크
  const open = await call('POST', '/api/shares', { session, body: { spec: seocho, hide_prices: false } });
  assert.equal((await call('GET', `/api/shares/${open.data.id}`)).data.spec.quote[0].unit_price, 624000);
  // 목록과 조회 수
  const list = await call('GET', '/api/shares', { session });
  assert.equal(list.data.shares.length, 2);
  assert.equal(list.data.shares.find(s => s.id === made.data.id).views, 1);
  // 다른 업체는 남의 링크를 닫지 못한다
  const other = await login('other@example.com');
  assert.equal((await call('DELETE', `/api/shares/${made.data.id}`, { session: other.session })).status, 404);
  assert.equal((await call('GET', '/api/shares', { session: other.session })).data.shares.length, 0);
  assert.equal((await call('DELETE', `/api/shares/${made.data.id}`, { session })).status, 200);
  assert.equal((await call('GET', `/api/shares/${made.data.id}`)).status, 410);
});

test('기간이 지난 링크는 열리지 않는다', async () => {
  const { session } = await login('expire@example.com');
  const made = await call('POST', '/api/shares', { session, body: { spec: seocho } });
  await env.DB.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').bind(Math.floor(Date.now() / 1000) - 10, made.data.id).run();
  const r = await call('GET', `/api/shares/${made.data.id}`);
  assert.equal(r.status, 410); assert.match(r.data.error, /기간이 지난/);
  assert.equal((await call('GET', '/api/shares', { session })).data.shares[0].status, 'expired');
  assert.equal((await call('GET', '/api/shares/does-not-exist-000')).status, 404);
});

test('열린 링크 수 한도', async () => {
  const { session } = await login('limit@example.com');
  const e2 = { ...env, MAX_ACTIVE_SHARES: '2' }, post = () => worker.fetch(new Request(O + '/api/shares', { method: 'POST', headers: { authorization: `Bearer ${session}`, 'content-type': 'application/json' }, body: JSON.stringify({ spec: seocho }) }), e2);
  assert.equal((await post()).status, 201); assert.equal((await post()).status, 201); assert.equal((await post()).status, 409);
});

test('고객용 주소는 뷰어로 보내고, 허용한 출처에만 CORS를 연다', async () => {
  const r = await call('GET', '/v/abcdefghijklmnop0123');
  assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/index.html?share=abcdefghijklmnop0123'); assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  assert.equal((await call('GET', '/api/health', { headers: { origin: 'app://sim' } })).headers.get('access-control-allow-origin'), 'app://sim');
  assert.equal((await call('GET', '/api/health', { headers: { origin: 'https://evil.example' } })).headers.get('access-control-allow-origin'), null);
  assert.equal((await call('GET', '/api/nope')).status, 404);
});

test('publicSpec은 원본을 바꾸지 않는다', () => {
  const copy = structuredClone(seocho);
  publicSpec(seocho, true);
  assert.deepEqual(seocho, copy);
});

test('앱 로그인: 메일 링크를 연 브라우저가 아니라 요청한 앱만 세션을 받는다 (한 번만)', async () => {
  const r = await call('POST', '/api/auth/request', { body: { email: 'app@example.com', app: true } });
  assert.equal(r.status, 200); assert.ok(r.data.poll && r.data.poll.length >= 32);
  // 링크를 열기 전: 기다리는 중
  const wait = await call('POST', '/api/auth/poll', { body: { poll: r.data.poll } });
  assert.equal(wait.status, 202); assert.equal(wait.data.pending, true);
  // 링크를 연 쪽은 세션을 받지 못한다
  const before = (await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions').first()).n;
  const link = new URL(r.data.dev_link);
  const v = await call('GET', link.pathname + link.search, { headers: { accept: 'application/json' } });
  assert.equal(v.status, 200); assert.equal(v.data.session, undefined); assert.equal(v.data.app, true);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions').first()).n, before);
  const html = await call('POST', '/api/auth/request', { body: { email: 'app@example.com', app: true } });
  const l2 = new URL(html.data.dev_link), pg = await call('GET', l2.pathname + l2.search);
  assert.equal(pg.status, 200); assert.ok(!String(pg.data).includes('sim-session'));
  // 앱이 세션을 받아 간다. 두 번째는 거절
  const got = await call('POST', '/api/auth/poll', { body: { poll: r.data.poll } });
  assert.equal(got.status, 200); assert.equal(got.data.email, 'app@example.com');
  assert.deepEqual((await call('GET', '/api/me', { session: got.data.session })).data, { email: 'app@example.com', plan: 'beta' });
  assert.equal((await call('POST', '/api/auth/poll', { body: { poll: r.data.poll } })).status, 400);
  // 모르는 값, 빈 값, 그리고 poll 값이 저장소에 원문으로 남지 않는지
  assert.equal((await call('POST', '/api/auth/poll', { body: { poll: 'nope' } })).status, 400);
  assert.equal((await call('POST', '/api/auth/poll', { body: {} })).status, 400);
  const rows = await env.DB.prepare('SELECT poll_hash FROM login_tokens WHERE poll_hash IS NOT NULL').all();
  assert.ok(rows.results.length >= 2 && rows.results.every(x => x.poll_hash !== r.data.poll));
  // 확인 뒤 10분이 지나면 받을 수 없다
  await env.DB.prepare('UPDATE login_tokens SET used_at = used_at - 601 WHERE poll_hash IS NOT NULL AND claimed_at IS NULL').run();
  assert.equal((await call('POST', '/api/auth/poll', { body: { poll: html.data.poll } })).status, 400);
});

test('링크 연장: 본인 것만, 정해진 횟수까지, 기간이 지난 링크는 다시 열린다', async () => {
  const { session } = await login('extend@example.com'), other = await login('extend2@example.com');
  const made = await call('POST', '/api/shares', { session, body: { spec: seocho } }), id = made.data.id;
  assert.equal((await call('POST', `/api/shares/${id}/extend`)).status, 401);
  assert.equal((await call('POST', `/api/shares/${id}/extend`, { session: other.session })).status, 404);
  const e1 = await call('POST', `/api/shares/${id}/extend`, { session });
  assert.equal(e1.status, 200); assert.equal(e1.data.expires_at, made.data.expires_at + 7 * 86400); assert.equal(e1.data.extended, 1);
  // 기간이 지난 링크: 지금부터 7일로 다시 열린다
  const t = Math.floor(Date.now() / 1000);
  await env.DB.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').bind(t - 100, id).run();
  assert.equal((await call('GET', `/api/shares/${id}`)).status, 410);
  const e2 = await call('POST', `/api/shares/${id}/extend`, { session });
  assert.equal(e2.status, 200); assert.ok(Math.abs(e2.data.expires_at - (t + 7 * 86400)) < 5);
  assert.equal((await call('GET', `/api/shares/${id}`)).status, 200);
  const list = (await call('GET', '/api/shares', { session })).data.shares[0];
  assert.equal(list.status, 'open'); assert.equal(list.extended, 2);
  assert.equal((await call('POST', `/api/shares/${id}/extend`, { session })).status, 200);
  const e4 = await call('POST', `/api/shares/${id}/extend`, { session });
  assert.equal(e4.status, 409); assert.match(e4.data.error, /3번까지/);
  // 닫은 링크는 연장할 수 없다
  const b = await call('POST', '/api/shares', { session, body: { spec: seocho } });
  await call('DELETE', `/api/shares/${b.data.id}`, { session });
  assert.equal((await call('POST', `/api/shares/${b.data.id}/extend`, { session })).status, 409);
  // 연장이 허용되지 않은 요금제
  await env.DB.prepare("UPDATE accounts SET plan = 'free' WHERE email = 'extend2@example.com'").run();
  const c = await call('POST', '/api/shares', { session: other.session, body: { spec: seocho } });
  assert.equal((await call('POST', `/api/shares/${c.data.id}/extend`, { session: other.session })).status, 402);
});

test('예약 정리: 오래된 로그인 기록, 지난 세션, 30일 넘게 지난 링크만 지운다', async () => {
  const { session } = await login('clean@example.com');
  const keepOpen = (await call('POST', '/api/shares', { session, body: { spec: seocho } })).data.id;
  const recent = (await call('POST', '/api/shares', { session, body: { spec: seocho } })).data.id;
  const old = (await call('POST', '/api/shares', { session, body: { spec: seocho } })).data.id;
  const oldClosed = (await call('POST', '/api/shares', { session, body: { spec: seocho } })).data.id;
  const t = Math.floor(Date.now() / 1000), d = 86400;
  await env.DB.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').bind(t - 5 * d, recent).run();
  await env.DB.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').bind(t - 31 * d, old).run();
  await env.DB.prepare('UPDATE shares SET revoked_at = ? WHERE id = ?').bind(t - 31 * d, oldClosed).run();
  await env.DB.prepare("INSERT INTO login_tokens (hash, email, expires_at, created_at) VALUES ('old-token', 'x@example.com', ?, ?)").bind(t - 2 * d, t - 2 * d).run();
  await env.DB.prepare("INSERT INTO sessions (hash, account_id, expires_at, created_at) SELECT 'old-session', id, ?, ? FROM accounts WHERE email = 'clean@example.com'").bind(t - 10, t - 40 * d).run();
  const r = await cleanup(env);
  assert.ok(r.login_tokens >= 1 && r.sessions >= 1 && r.shares >= 2);
  const left = (await env.DB.prepare('SELECT id FROM shares WHERE id IN (?, ?, ?, ?)').bind(keepOpen, recent, old, oldClosed).all()).results.map(x => x.id).sort();
  assert.deepEqual(left, [keepOpen, recent].sort());
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM login_tokens WHERE hash = 'old-token'").first()).n, 0);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE hash = 'old-session'").first()).n, 0);
  assert.equal((await call('GET', '/api/me', { session })).status, 200); // 쓰는 세션은 그대로
  let job; await worker.scheduled({}, env, { waitUntil: p => { job = p; } }); await job; // 예약 실행도 같은 정리를 부른다
});
