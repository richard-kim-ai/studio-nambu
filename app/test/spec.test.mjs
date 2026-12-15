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

test('장비 사전: 기본 수량의 자동 배치는 기존 고정 배치와 같다', async () => {
  const { autoPlace, autoTargets, fixtureCount } = await import('../catalog.js');
  const g = { X: v => v, Z: v => v, H: 3, HD: 2, ZF: 6 };
  const mh = autoPlace('mh', 18, g);
  assert.equal(mh.length, 18);
  near(mh[0][0], -2.8); near(mh[7][0], 2.8); near(mh[3][0], -2.8 + 3 * .8); near(mh[0][2], 2.48);
  near(mh[8][0], -3.7); near(mh[8][2], -1.6); near(mh[12][2], 1.6); near(mh[13][0], 3.7);
  assert.deepEqual(autoPlace('par', 6, g).map(p => p[0]), [-2.4, -1.6, -.8, .8, 1.6, 2.4]);
  near(autoPlace('cob', 12, g)[5][0], -2.75 + 5 * .5);
  near(autoPlace('dome', 6, g)[2][0], -.5);
  assert.deepEqual(autoPlace('bar', 4, g).map(p => p[0]), [-1.5, -.5, .5, 1.5]);
  const pan = autoPlace('panel', 12, g);
  assert.equal(pan.length, 6); near(pan[2][0], -2.65); near(pan[2][2], 2.94); near(pan[3][0], 1.55);
  assert.deepEqual(autoPlace('fog', 2, g).map(p => p[0]), [-3, 3]);
  assert.deepEqual(autoPlace('haze', 1, g), [[3.4, .15, 5.5]]);
  assert.equal(autoTargets('par', 6, g).length, 6);
  assert.equal(fixtureCount(load('seocho'), 'mh'), 18);
  assert.equal(fixtureCount(load('nambu'), 'panel'), 12);
});

test('장비 수량을 바꾸면 자리 수·표기·금액이 함께 바뀐다', async () => {
  const { autoPlace, fixtureCount } = await import('../catalog.js');
  const g = { X: v => v, Z: v => v, H: 3, HD: 2, ZF: 6 };
  for (const k of ['mh', 'par', 'cob', 'dome', 'bar', 'haze', 'fog'])
    for (const n of [0, 1, 2, 3, 7, 10, 24]) assert.equal(autoPlace(k, n, g).length, n, `${k} ${n}`);
  for (const n of [0, 1, 2, 5, 12, 13]) assert.equal(autoPlace('panel', n, g).length, Math.ceil(n / 2));
  const s = load('seocho');
  s.fixtures = [{ key: 'mh', qty: 10, unit_price: 800000 }, { key: 'par', qty: 0 }];
  const d = derive(s);
  assert.equal(fixtureCount(s, 'mh'), 10);
  assert.equal(d.fixtures.mh.q, '10EA'); assert.equal(d.fixtures.mh.p, 8000000);
  assert.equal(d.fixtures.par.q, '0EA');
  assert.equal(d.total, 284027850 + 8000000);
  s.fixtures[0].positions_mm = [[0, 0, 0]];
  assert.match(validate(s).join(), /좌표 수/);
});

// ----- 견적서 읽기 -----
const SEOCHO_TSV = ['견   적   서', '수     신\t서초 스튜디오', '합계금액 (부가세 포함)',
  'No\t품   명\t규   격\t단위\t수량\t단가\t금액\t비고',
  '1\t천장면\tSMD, 2.5mm, 640×480×50.5mm\tEA\t56\t624,000\t\t도면참조',
  '2\t전면\tSMD, 2.5mm, 640×480×50.5mm\tEA\t55\t624,000', '3\t좌측면\tSMD, 2.5mm, 640×480×50.5mm\tEA\t35\t624,000',
  '4\t우측면\tSMD, 2.5mm, 640×480×50.5mm\tEA\t35\t624,000', '5\t바닥면\tCOVER, 2.5mm, 500×500mm\tEA\t117\t974,050',
  '6\tMAIN CONTROL UNIT\t\tEA\t2\t9,000,000\t\t운영방식에 따라 추가될 수 있음', '7\t전광판 설치 및 셋팅\t\t식\t1\t28,560,000',
  '8\t구조물 제작 및 설치\t\t식\t1\t10,560,000', '9\t전기 공사\t\t식\t1\t0\t\t발주처 협의',
  '\t총 합 계 (VAT포함)\t\t\t\t\t284,027,850', 'note.', '1. 수량은 도면 기준\t\t\t\t5\t1'].join('\n');

test('견적 표에서 품목·LED 면·규격을 읽고 서초 합계를 재현한다', async () => {
  const { parseTable, extractQuote, suggestGrid, buildSpec } = await import('../quote-import.js');
  const q = extractQuote(parseTable(SEOCHO_TSV));
  assert.equal(q.items.length, 9); assert.equal(q.vat, 'included'); assert.equal(q.title, '서초 스튜디오'); assert.equal(q.total, 284027850);
  assert.deepEqual(q.items.slice(0, 5).map(i => i.face), ['ceil', 'front', 'left', 'right', 'floor']);
  assert.deepEqual(q.items[4].cabinet_mm, [500, 500]); assert.equal(q.items[0].pitch_mm, 2.5); assert.equal(q.items[4].type, 'COVER');
  const grids = {};
  for (const it of q.items) if (it.face) grids[it.face] = suggestGrid(it.face, it.qty, it.cabinet_mm);
  assert.deepEqual(grids, { ceil: { cols: 2, rows: 7, strips: 4 }, front: { cols: 11, rows: 5 }, left: { cols: 7, rows: 5 }, right: { cols: 7, rows: 5 }, floor: { cols: 13, rows: 9 } });
  grids.front.corner = true;
  const spec = buildSpec({ items: q.items, grids, vat: q.vat, title: q.title });
  assert.deepEqual(validate(spec), []);
  const d = derive(spec);
  assert.equal(d.total, 284027850); assert.equal(d.cabinets, 298); assert.equal(Math.round(d.frontSpread * 10) / 10, 6665.1);
});

test('품명에 규격이 합쳐진 양식과 좌·우 합산 측면 행도 읽는다', async () => {
  const { parseTable, extractQuote, suggestGrid, buildSpec } = await import('../quote-import.js');
  const q = extractQuote(parseTable('구분,품   명,단위,수량,단가,공급가,비고\n1," 전면     SMD, 2.5mm, 640×480×50.5mm",EA,55,"520,000"\n2,측면 P2.6 640x480,EA,70,"300,000"\n3,설치비,식,1,"5,000,000",,VAT 별도'));
  assert.equal(q.items[0].face, 'front'); assert.equal(q.items[0].item, '전면'); assert.deepEqual(q.items[0].cabinet_mm, [640, 480]);
  assert.equal(q.items[1].face, 'sides'); assert.equal(q.items[1].pitch_mm, 2.6); assert.equal(q.vat, 'excluded');
  const grids = { front: suggestGrid('front', 55, [640, 480]), left: suggestGrid('left', 35, [640, 480]), right: suggestGrid('right', 35, [640, 480]) };
  const d = derive(buildSpec({ items: q.items, grids, vat: q.vat }));
  assert.equal(d.total, 55 * 520000 + 70 * 300000 + 5000000);
  assert.equal(extractQuote([['아무 표도 아님']]).items.length, 0);
});

test('.xlsx를 외부 라이브러리 없이 읽는다 (압축·공유 문자열·수식 캐시)', async () => {
  const { readXlsx } = await import('../quote-import.js');
  const enc = new TextEncoder(), files = {
    'xl/workbook.xml': '<workbook><sheets><sheet name="견적 &amp; 서" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>품명</t></si><si><r><t>전</t></r><r><t xml:space="preserve">면 </t></r><rPh><t>ゼン</t></rPh></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="B1" t="s"><v>0</v></c><c r="D1" t="inlineStr"><is><t>수량</t></is></c></row>' +
      '<row r="2"><c r="B2" t="s"><v>1</v></c><c r="D2"><v>55</v></c><c r="E2"><f>D2*2</f><v>110</v></c><c r="F2"/></row></sheetData></worksheet>' };
  const parts = [], central = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text), deflate = name.endsWith('sheet1.xml');
    const data = deflate ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : raw;
    const nm = enc.encode(name), lh = new DataView(new ArrayBuffer(30)), ch = new DataView(new ArrayBuffer(46));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(8, deflate ? 8 : 0, true); lh.setUint32(18, data.length, true); lh.setUint32(22, raw.length, true); lh.setUint16(26, nm.length, true);
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(10, deflate ? 8 : 0, true); ch.setUint32(20, data.length, true); ch.setUint32(24, raw.length, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    parts.push(new Uint8Array(lh.buffer), nm, data); central.push(new Uint8Array(ch.buffer), nm); off += 30 + nm.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, 4, true); end.setUint16(10, 4, true); end.setUint32(12, csize, true); end.setUint32(16, off, true);
  const buf = await new Blob([...parts, ...central, new Uint8Array(end.buffer)]).arrayBuffer();
  const sheets = await readXlsx(buf);
  assert.equal(sheets[0].name, '견적 & 서');
  assert.deepEqual(sheets[0].rows, [[null, '품명', null, '수량'], [null, '전면 ', null, 55, 110]]);
  await assert.rejects(() => readXlsx(new ArrayBuffer(40)), /엑셀/);
});

// ----- 도면(DXF) 읽기 -----
// 시험용 DXF: 사각형은 LWPOLYLINE, 선은 LINE. only(i, j)가 false인 칸은 사각형 대신 선으로만 그린다
function dxfGrid({ x = 0, y = 0, w, h, cols, rows, rect = () => true, skip = () => false }) {
  const o = [], L = (a, b, c, d) => o.push('0', 'LINE', '8', '0', '10', a, '20', b, '11', c, '21', d);
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    if (skip(i, j)) continue;
    const X = x + i * w, Y = y + j * h;
    if (rect(i, j)) o.push('0', 'LWPOLYLINE', '90', '4', '70', '1', '10', X, '20', Y, '10', X + w, '20', Y, '10', X + w, '20', Y + h, '10', X, '20', Y + h);
    else { L(X, Y, X + w, Y); L(X, Y + h, X + w, Y + h); L(X, Y, X, Y + h); L(X + w, Y, X + w, Y + h); }
  }
  return o;
}
const dxf = (...parts) => ['0', 'SECTION', '2', 'ENTITIES', ...parts.flat(), '0', 'ENDSEC', '0', 'EOF'].join('\n');

test('도면에서 캐비닛 격자를 찾는다 (선으로만 그린 칸, 천장 띠 반복, 블록 삽입)', async () => {
  const { parseDXF, findGrids } = await import('../plan-import.js');
  // 바닥 13×9 가운데 한 줄은 선으로만, 천장 2×7 띠 4줄(간격 1,470), 치수선 흉내 선 하나
  const text = dxf(dxfGrid({ w: 500, h: 500, cols: 13, rows: 9, rect: i => i !== 12 }),
    ...[0, 1, 2, 3].map(k => dxfGrid({ x: 10000 + k * 1470, y: 0, w: 480, h: 640, cols: 2, rows: 7 })),
    ['0', 'LINE', '8', 'DIM', '10', -300, '20', 0, '11', -300, '21', 4500]);
  const g = findGrids(parseDXF(text));
  assert.equal(g.length, 2);
  assert.deepEqual([g[0].cols, g[0].rows, g[0].count, g[0].rects, g[0].full], [13, 9, 117, 108, true]);
  assert.deepEqual([g[1].cols, g[1].rows, g[1].repeat, g[1].count, g[1].pitchAxis], [2, 7, 4, 56, 'x']); near(g[1].pitch, 1470);
  // 블록으로 그린 캐비닛을 INSERT로 배치 (90° 회전 포함)
  const blk = ['0', 'SECTION', '2', 'BLOCKS', '0', 'BLOCK', '2', 'CAB', '0', 'LWPOLYLINE', '90', '4', '70', '1', '10', 0, '20', 0, '10', 640, '20', 0, '10', 640, '20', 480, '10', 0, '20', 480, '0', 'ENDBLK', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES'];
  for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) blk.push('0', 'INSERT', '2', 'CAB', '10', i * 640, '20', j * 480);
  blk.push('0', 'INSERT', '2', 'CAB', '10', 9000, '20', 0, '50', 90, '0', 'ENDSEC', '0', 'EOF');
  const p = parseDXF(blk.join('\n'));
  assert.equal(p.rects.length, 36);
  assert.deepEqual(p.rects[35].map(Math.round), [8520, 0, 9000, 640]);
  const b = findGrids(p);
  assert.deepEqual([b[0].cols, b[0].rows, b[0].count], [7, 5, 35]);
});

test('찾은 격자를 견적 품목과 맞춘다 (회전된 도면, 45° 코너, 좌·우 한 쌍, 안쪽이 빈 전면)', async () => {
  const { parseDXF, findGrids, matchFaces } = await import('../plan-import.js');
  const items = [{ face: 'ceil', qty: 56, cabinet_mm: [640, 480] }, { face: 'front', qty: 55, cabinet_mm: [640, 480] }, { face: 'left', qty: 35, cabinet_mm: [640, 480] },
    { face: 'right', qty: 35, cabinet_mm: [640, 480] }, { face: 'floor', qty: 117, cabinet_mm: [500, 500] }];
  // 축척 1/10, 90° 돌아간 도면: 전면은 평면 9열×5단 테두리만 그림(양 끝 코너는 사각형이 아님), 측면 두 장, 천장 띠는 y 방향 반복
  const inner = (i, j) => i > 0 && i < 4 && j > 1 && j < 7;
  const text = dxf(dxfGrid({ w: 48, h: 64, cols: 5, rows: 9, skip: inner }),
    dxfGrid({ x: 1000, w: 48, h: 64, cols: 5, rows: 7 }), dxfGrid({ x: 2000, w: 48, h: 64, cols: 5, rows: 7 }),
    ...[0, 1, 2, 3].map(k => dxfGrid({ x: 3000, y: k * 146, w: 64, h: 48, cols: 7, rows: 2 })),
    dxfGrid({ x: 5000, w: 50, h: 50, cols: 9, rows: 13 }));
  const m = matchFaces(findGrids(parseDXF(text)), items);
  assert.deepEqual([m.front.cols, m.front.rows, m.front.corner, m.front.inferred], [11, 5, true, true]);
  assert.deepEqual([m.left.cols, m.left.rows, m.right.cols, m.right.rows], [7, 5, 7, 5]);
  assert.deepEqual([m.ceil.cols, m.ceil.rows, m.ceil.strips, m.ceil.strip_pitch_mm], [2, 7, 4, 1460]);
  assert.deepEqual([m.floor.cols, m.floor.rows], [13, 9]);
  near(m.left.scale, 10); near(m.floor.scale, 10);
  // 수량이 맞는 격자가 없으면 맞추지 않는다
  assert.deepEqual(matchFaces(findGrids(parseDXF(text)), [{ face: 'floor', qty: 100, cabinet_mm: [500, 500] }]), {});
});

test('일자·ㄱ자 구성: 측면벽이 없거나 한쪽만 있어도 계산된다', () => {
  const s = load('seocho');
  const f = s.led.find(l => l.id === 'front'); delete f.corner; f.cols = 9;
  // ㄱ자: 우측면 제거
  s.led = s.led.filter(l => l.id !== 'right'); s.quote = s.quote.filter(q => q.key !== 'right');
  let d = derive(s);
  assert.deepEqual(d.dims.sides, { left: true, right: false });
  assert.equal(d.keys.right, undefined); assert.equal(d.cabinets, 45 + 35 + 56 + 117); near(d.dims.SL, 4.48);
  assert.match(d.notes.join(), /ㄱ자/);
  // 일자: 좌측면도 제거 → 깊이는 바닥 LED 깊이(4.5m)
  s.led = s.led.filter(l => l.id !== 'left'); s.quote = s.quote.filter(q => q.key !== 'left');
  d = derive(s);
  assert.deepEqual(d.dims.sides, { left: false, right: false });
  assert.equal(d.cabinets, 45 + 56 + 117); near(d.dims.SL, 4.5);
  assert.equal(d.total, 284027850 - 110 * 624000 - 2 * 35 * 624000 + 100 * 624000);
  // 45° 코너는 ㄷ자에서만
  f.corner = { type: 'cabinet_45', cols: 1 };
  assert.match(validate(s).join(), /45° 코너/);
  // 뒤벽은 꼭 있어야 한다
  const t = load('seocho'); t.led = t.led.filter(l => l.id !== 'front'); t.quote = t.quote.filter(q => q.key !== 'front');
  assert.match(validate(t).join(), /back/);
});

test('곡면(원형) 벽: 반지름과 열·단으로 수량·치수·금액을 계산하고, 반원을 넘으면 거절한다', () => {
  const s = load('round');
  let d = derive(s);
  assert.equal(d.dims.corner, 'round');
  assert.deepEqual(d.dims.sides, { left: false, right: false });
  assert.equal(d.count.wall, 120); assert.equal(d.cabinets, 120 + 50);
  near(d.dims.TH, 2.5); near(d.dims.RR, 4); near(d.dims.LH, 3);
  near(d.dims.SX, 4 * Math.sin(1.25)); near(d.dims.C45, 4 * (1 - Math.cos(1.25)));
  near(2 * d.dims.HD, 3); // 깊이: 원호 2.74m와 바닥 2.5m보다 큰 기본 3m
  near(d.perimeter, 2 * d.dims.SL + 10);
  assert.equal(d.total, 120 * 600000 + 50 * 900000 + 9000000 + 15000000);
  assert.match(d.notes.join(), /반지름 4,000mm, 전개 길이 10,000mm\(143°\)/);
  // 반원: 전개 길이 = π × 반지름. 깊이가 반지름과 같아진다
  const w = s.led.find(l => l.id === 'wall'); w.cols = 12; w.radius_mm = 6000 / Math.PI;
  d = derive(s); near(d.dims.SX, d.dims.RR, 1e-6); near(d.dims.C45, d.dims.RR, 1e-6);
  w.cols = 13;
  assert.match(validate(s).join(), /반원\(180°\)까지/);
  delete w.radius_mm;
  assert.match(validate(s).join(), /radius_mm/);
  // 곡면 벽과 일반 벽을 함께 쓸 수 없다
  const t = load('seocho'); t.led.push({ id: 'arc', kind: 'wall_arc', cabinet_mm: [500, 500], cols: 4, rows: 2, radius_mm: 3000 });
  assert.match(validate(t).join(), /중 하나로/);
});

test('촬영·송출 장비: 카메라 대수(0~8)와 송출 유무를 스펙에서 읽는다', async () => {
  const { fixtureCount } = await import('../catalog.js');
  const s = load('seocho');
  assert.equal(fixtureCount(s, 'cam'), 8); assert.equal(fixtureCount(s, 'tx'), 1);
  s.fixtures = [{ key: 'cam', qty: 3, unit_price: 2000000 }, { key: 'tx', qty: 0 }];
  const d = derive(s);
  assert.equal(fixtureCount(s, 'cam'), 3); assert.equal(fixtureCount(s, 'tx'), 0);
  assert.equal(d.fixtures.cam.q, '3대'); assert.equal(d.fixtures.cam.p, 6000000);
  assert.equal(d.total, 284027850 + 6000000);
  s.fixtures[0].qty = 9;
  assert.match(validate(s).join(), /촬영 장비 수량은 8대까지/);
  s.fixtures[0].qty = 8; s.fixtures[1].qty = 2;
  assert.match(validate(s).join(), /송출 장비 수량은 1식까지/);
});

test('공간이 LED 볼륨보다 작으면 경고한다 (계산은 그대로)', () => {
  const s = load('seocho');
  assert.deepEqual(derive(s).warnings, []);
  s.room.width_mm = 6000; s.room.height_mm = 2400;
  const d = derive(s);
  assert.equal(d.total, 284027850);
  assert.match(d.warnings.join(), /공간 폭 6,000mm가 LED 볼륨 폭 6,665mm보다 좁습니다/);
  assert.match(d.warnings.join(), /천장 높이 2,400mm가 LED 윗단 높이 2,520mm보다 낮습니다/);
  assert.deepEqual(derive(load('nambu')).warnings, []); assert.deepEqual(derive(load('round')).warnings, []);
});

test('새 현장: 측면벽이 없는 전면은 곡면 벽으로 만들 수 있다', async () => {
  const { parseTable, extractQuote, buildSpec } = await import('../quote-import.js');
  const q = extractQuote(parseTable('품명,규격,단위,수량,단가\n전면 LED,P2.6 500x500,EA,60,"400,000"\n바닥 LED,P3.9 500x500,EA,40,"300,000"\n설치비,,식,1,"3,000,000"'));
  const grids = { front: { cols: 12, rows: 5, radius_mm: 3000 }, floor: { cols: 8, rows: 5 } };
  const spec = buildSpec({ items: q.items, grids, vat: 'excluded' });
  assert.deepEqual(validate(spec), []);
  const arc = spec.led.find(l => l.id === 'front');
  assert.equal(arc.kind, 'wall_arc'); assert.equal(arc.radius_mm, 3000); assert.equal(arc.wall, undefined);
  const d = derive(spec);
  assert.equal(d.dims.corner, 'round'); assert.equal(d.cabinets, 100); assert.equal(d.total, 60 * 400000 + 40 * 300000 + 3000000);
  // 반지름이 작으면(반원 초과) 오류로 알린다
  assert.ok(validate(buildSpec({ items: q.items, grids: { ...grids, front: { cols: 12, rows: 5, radius_mm: 1500 } }, vat: 'excluded' })).some(e => /반원/.test(e)));
  // 45° 코너나 측면벽이 있으면 평면 벽 그대로
  assert.equal(buildSpec({ items: q.items, grids: { ...grids, front: { cols: 12, rows: 5, radius_mm: 3000, corner: true } }, vat: 'excluded' }).led[0].kind, 'wall');
  const q2 = extractQuote(parseTable('품명,규격,단위,수량,단가\n전면 LED,P2.6 500x500,EA,60,"400,000"\n측면 LED,P2.6 500x500,EA,40,"400,000"'));
  const s2 = buildSpec({ items: q2.items, grids: { front: { cols: 12, rows: 5, radius_mm: 3000 }, left: { cols: 4, rows: 5 }, right: { cols: 4, rows: 5 } }, vat: 'excluded' });
  assert.ok(s2.led.every(l => l.kind === 'wall'));
});
