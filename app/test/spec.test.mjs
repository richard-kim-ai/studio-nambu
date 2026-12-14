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
  near(d.dims.FLW, 6.5); near(d.dims.FLD, 4.5);
  near(d.dims.CSW, 0.96); near(d.dims.CSL, 4.48);
  assert.deepEqual(d.dims.CX, [-2.205, -0.735, 0.735, 2.205]);
  near(d.perimeter, 16.0, 1e-6);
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
  assert.match(validate(s).join(), /floor/);
  assert.throws(() => derive(s), /장면 스펙 오류/);
});
