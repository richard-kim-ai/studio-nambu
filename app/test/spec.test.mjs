// 실행: node --test app/test/spec.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { derive, validate } from '../spec.js';

const load = n => JSON.parse(readFileSync(new URL(`../specs/${n}.json`, import.meta.url), 'utf8'));
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test('서초: 도면 수량 298개와 면별 수량', () => {
  const d = derive(load('seocho'));
  assert.deepEqual(d.count, { front: 55, left: 35, right: 35, ceil: 56, floor: 117 });
  assert.equal(d.cabinets, 298);
});

test('서초: 견적 합계 284,027,850원 (부가세 포함)', () => {
  const d = derive(load('seocho'));
  assert.equal(d.total, 284027850);
  assert.equal(d.supply, 258207136);
  assert.equal(d.vat, 25820714);
  const p = Object.fromEntries(d.rows.map(r => [r.k, r.p]));
  assert.deepEqual(p, { front: 34320000, left: 21840000, right: 21840000, ceil: 34944000, floor: 113963850,
    mcu: 18000000, install: 28560000, steel: 10560000, elec: null });
});

test('서초: 도면 치수 재현 (전개폭 6,665.1 · 측면 4,480 · 높이 2,400 · 바닥 6,500×4,500 · 천장 띠 960×4,480)', () => {
  const d = derive(load('seocho'));
  near(d.frontSpread, 6665.1, 0.05);
  near(d.dims.SL, 4.48); near(d.dims.LH, 2.4);
  near(d.floor.w, 6.5); near(d.floor.d, 4.5);
  assert.deepEqual(d.ceil.rects.map(r => r.x), [-2.205, -0.735, 0.735, 2.205]);
  near(d.ceil.rects[0].w, 0.96); near(d.ceil.rects[0].l, 4.48);
  near(d.perimeter, 16.0, 1e-6);
  assert.deepEqual(d.keys, { left: 'left', front: 'front', right: 'right', corner: 'front', ceil: 'ceil', floor: 'floor' });
});

test('남부: 손으로 만든 시뮬레이터의 치수 (직선부 2,980+3,400+2,980 · 곡면 2,215 · 벽 하단 950)', () => {
  const d = derive(load('nambu'));
  near(d.dims.SL, 2.98); near(d.dims.FLAT, 3.4); near(d.dims.CNW, 2.2148, 1e-3);
  near(d.dims.LH, 2.24); near(d.dims.LY, 0.95); near(d.dims.SX, 3.11); near(d.dims.HD, 2.195);
  assert.equal(d.dims.corner, 'arc');
  near(d.perimeter, 13.79, 1e-2);
  assert.deepEqual(d.keys, { left: 'wall', front: 'wall', right: 'wall', corner: 'flex', ceil: 'ceil', floor: 'floor' });
  assert.equal(d.ceil.rects.length, 2); near(d.ceil.y, 2.98);
  near(d.floor.w, 3.5); near(d.floor.z, 0.355);
});

test('남부: 금액이 저장소 prices.json과 같다 (합계 162,862,000원, 부가세 별도)', () => {
  const d = derive(load('nambu'));
  const ref = JSON.parse(readFileSync(new URL('../../prices.json', import.meta.url), 'utf8'));
  const got = { ...Object.fromEntries(d.rows.map(r => [r.k, r.p])), ...Object.fromEntries(Object.entries(d.fixtures).map(([k, f]) => [k, f.p])) };
  assert.deepEqual(got, Object.fromEntries(Object.entries(ref.items).map(([k, v]) => [k, v.price])));
  assert.equal(d.total, ref.total);
  assert.equal(d.total, 162862000);
  assert.equal(d.supply, 162862000); assert.equal(d.vat, 16286200);
});

test('수량을 바꾸면 견적이 함께 바뀐다', () => {
  const s = load('seocho');
  s.led.find(l => l.id === 'floor').cols = 10;
  const d = derive(s);
  assert.equal(d.count.floor, 90);
  assert.equal(d.rows.find(r => r.k === 'floor').p, 90 * 974050);
});

test('코너 없는 뒤벽도 계산된다', () => {
  const s = load('seocho');
  const f = s.led.find(l => l.id === 'front'); delete f.corner; f.cols = 9;
  const d = derive(s);
  assert.equal(d.dims.CNW, 0); near(d.frontSpread, 5760);
});

test('잘못된 스펙은 이유와 함께 거절한다', () => {
  const s = load('seocho');
  s.led = s.led.filter(l => l.id !== 'floor');
  s.led = s.led.filter(l => l.id !== 'left');
  assert.match(validate(s).join(), /left/);
  assert.throws(() => derive(s), /장면 스펙 오류/);
});

test('남부 스펙은 마감·벤치·장비 좌표를 담고, 좌표 수가 수량 표기와 맞는다', () => {
  const s = load('nambu');
  assert.deepEqual(validate(s), []);
  assert.equal(s.room.finish, 'wood_marble');
  assert.equal(s.furniture[0].type, 'bench_u');
  const n = Object.fromEntries(s.fixtures.filter(f => f.positions_mm).map(f => [f.key, f.positions_mm.length]));
  assert.deepEqual(n, { mh: 18, par: 6, bar: 4, cob: 12, dome: 6, panel: 6, haze: 1, fog: 2 });
  assert.equal(derive(s).total, 162862000);
});

test('잘못된 좌표·마감·가구·시점은 거절한다', () => {
  const s = load('nambu');
  s.fixtures[0].positions_mm = [[0, 1]];
  s.room.finish = 'gold';
  s.furniture.push({ type: 'sofa' });
  s.views.push({ key: 'entry', label: '중복', position_mm: [0, 0, 0], target_mm: [0, 0, 0] });
  const e = validate(s).join();
  assert.match(e, /positions_mm/); assert.match(e, /room\.finish/); assert.match(e, /sofa/); assert.match(e, /entry/);
});
