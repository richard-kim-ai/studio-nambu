// 견적서(엑셀·붙여넣기) → 품목 인식 → 장면 스펙 초안. 브라우저와 Node 양쪽에서 쓴다 (외부 라이브러리 없음).
//  readXlsx(ArrayBuffer)  : .xlsx를 시트별 2차원 배열로 읽는다
//  parseTable(text)       : 엑셀에서 복사한 표(탭 구분)나 CSV를 2차원 배열로 읽는다
//  extractQuote(rows)     : 머리행(품명·수량·단가)을 찾아 품목, LED 면, 캐비닛 규격, 부가세 표기를 인식한다
//  suggestGrid(face,qty,cab) : 수량에서 열×단을 추정한다 (사람이 확인·수정하는 초안)
//  buildSpec(input)       : 확인한 품목과 치수로 장면 스펙을 만든다

/* ---------- .xlsx 읽기 ---------- */
const dec = new TextDecoder();
async function inflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function unzip(buf) {
  const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let e = u.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('엑셀(.xlsx) 파일이 아닙니다');
  const n = v.getUint16(e + 10, true), files = {};
  let p = v.getUint32(e + 16, true);
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = dec.decode(u.subarray(p + 46, p + 46 + nl));
    const ds = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
    files[name] = { method, data: u.subarray(ds, ds + csize) };
    p += 46 + nl + el + cl;
  }
  return async name => {
    const f = files[name];
    if (!f) return null;
    return dec.decode(f.method === 0 ? f.data : await inflate(f.data));
  };
}
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(x?)([0-9a-fA-F]+);/g, (_, x, d) => String.fromCodePoint(parseInt(d, x ? 16 : 10))).replace(/&amp;/g, '&');
const texts = xml => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => unesc(m[1])).join('');
const attr = (s, k) => (s.match(new RegExp(`(?:^|\\s)${k}="([^"]*)"`)) || [])[1];
const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

export async function readXlsx(buf) {
  const get = await unzip(buf);
  const wb = await get('xl/workbook.xml');
  if (!wb) throw new Error('엑셀(.xlsx) 파일이 아닙니다');
  const rels = Object.fromEntries([...((await get('xl/_rels/workbook.xml.rels')) || '').matchAll(/<Relationship\s([^>]*)>/g)].map(m => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  const sst = [...((await get('xl/sharedStrings.xml')) || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    const target = rels[attr(m[1], 'r:id')] || '';
    const xml = await get(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
    if (!xml) continue;
    const rows = [];
    for (const r of xml.matchAll(/<row\s[^>]*?>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const c of r[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const a = c[1], body = c[2] || '', t = attr(a, 't'), ref = attr(a, 'r');
        const raw = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = null;
        if (t === 'inlineStr') val = texts(body);
        else if (raw != null) val = t === 's' ? sst[+raw] ?? '' : t === 'str' || t === 'e' ? unesc(raw) : t === 'b' ? raw === '1' : Number(raw);
        if (val !== null && val !== '') row[ref ? colIndex(ref) : row.length] = val;
      }
      rows.push(Array.from(row, x => x ?? null));
    }
    sheets.push({ name: unesc(attr(m[1], 'name') || ''), rows });
  }
  return sheets;
}

/* ---------- 붙여넣기 · CSV ---------- */
export function parseTable(text) {
  const sep = text.includes('\t') ? '\t' : ',';
  const rows = []; let row = [], cell = '', q = false;
  const push = () => { const t = cell.trim(), n = Number(t.replace(/,/g, '')); row.push(t === '' ? null : /^-?[\d,]+(\.\d+)?$/.test(t) ? n : t); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) push();
    else if (ch === '\n') { push(); rows.push(row); row = []; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell !== '' || row.length) { push(); rows.push(row); }
  return rows;
}

/* ---------- 품목 인식 ---------- */
const sq = s => String(s ?? '').replace(/\s+/g, '');
const num = v => (typeof v === 'number' ? v : v == null || v === '' ? null : (n => (Number.isFinite(n) ? n : null))(Number(String(v).replace(/[,원\s]/g, ''))));
export const FACES = [
  ['ceil', /천\s*[장정]|ceiling/i, '천장면'],
  ['left', /좌\s*측/, '좌측면'],
  ['right', /우\s*측/, '우측면'],
  ['front', /전\s*면|정\s*면|후\s*면|백\s*월|back\s*wall/i, '전면'],
  ['floor', /바\s*닥|floor/i, '바닥면'],
  ['sides', /측\s*면/, '측면(좌·우)'],
];
export const FACE_LABEL = Object.fromEntries(FACES.map(f => [f[0], f[2]]));

export function extractQuote(rows) {
  const warnings = [];
  const H = { name: /^품명$|^품목$|^내역$|^item$/i, spec: /^규격$|^사양$|^spec/i, unit: /^단위$/, qty: /^수량$|^qty$/i, price: /^단가$/, amount: /^금액$|^공급가(액)?$|^합계$/, note: /^비고$|^note$/i };
  let hi = -1, col = {};
  for (let i = 0; i < rows.length && hi < 0; i++) {
    const c = {};
    (rows[i] || []).forEach((v, j) => { const t = sq(v); for (const k in H) if (!(k in c) && H[k].test(t)) c[k] = j; });
    if ('name' in c && 'qty' in c && 'price' in c) { hi = i; col = c; }
  }
  if (hi < 0) return { items: [], warnings: ['품명·수량·단가가 있는 머리행을 찾지 못했습니다'], vat: null, title: null, total: null };
  const all = rows.flat().filter(v => typeof v === 'string').join('\n');
  const vat = /(VAT|부가세)\s*포함/i.test(all) ? 'included' : /(VAT|부가세)\s*별도/i.test(all) ? 'excluded' : null;
  if (!vat) warnings.push('부가세 포함 여부를 찾지 못했습니다. 직접 골라 주세요');
  let title = null;
  for (const r of rows.slice(0, hi)) { const j = (r || []).findIndex(v => /^수신$/.test(sq(v))); if (j >= 0) title = (r.slice(j + 1).find(v => v != null && v !== '') ?? null); }
  const items = []; let total = null;
  for (const r of rows.slice(hi + 1)) {
    if (!r) continue;
    const nameRaw = r[col.name], name = String(nameRaw ?? '').trim();
    if (/^note\.?$/i.test(sq(r.find(v => v != null) ?? ''))) break;
    if (/합\s*계|소\s*계|공급가액|부가세/.test(name)) { if (/합\s*계/.test(name) && total == null) total = num(r[col.amount]); continue; }
    const qty = num(r[col.qty]);
    if (!name || qty == null) continue;
    const it = { item: name.replace(/\s+/g, ' '), spec: col.spec != null && r[col.spec] != null ? String(r[col.spec]).trim() : null, unit: r[col.unit] != null ? String(r[col.unit]).trim() : null,
      qty, unit_price: num(r[col.price]), note: col.note != null && r[col.note] != null ? String(r[col.note]).trim() : null, face: null };
    const f = FACES.find(x => x[1].test(it.item.slice(0, 12)));
    // LED 면: 면 이름으로 시작하고 캐비닛 규격(가로×세로)이 품명이나 규격에 있는 행
    const where = `${it.item} ${it.spec || ''}`, cab = where.match(/(\d{3,4})\s*[x×X*]\s*(\d{3,4})/);
    if (f && cab) {
      it.face = f[0]; it.cabinet_mm = [+cab[1], +cab[2]];
      const rest = it.spec || it.item.replace(f[1], '').replace(/^\s*면?\s*/, '');
      const pitch = rest.match(/P\s*(\d+(?:\.\d+)?)/i) || rest.match(/(\d+(?:\.\d+)?)\s*mm/i);
      it.pitch_mm = pitch && +pitch[1] < 20 ? +pitch[1] : null;
      it.type = (rest.match(/^[\s,]*([A-Za-z]{2,10})/) || [])[1] || 'LED';
      if (!it.spec) { it.spec = rest.trim(); it.item = f[2]; }
    }
    items.push(it);
  }
  if (!items.length) warnings.push('머리행 아래에서 품목을 찾지 못했습니다');
  return { items, warnings, vat, title: title != null ? String(title).trim() : null, total };
}

/* ---------- 수량 → 열×단 추정 ---------- */
const divisors = n => Array.from({ length: n }, (_, i) => i + 1).filter(d => n % d === 0);
export function suggestGrid(face, qty, cab) {
  if (!(qty > 0) || !cab) return null;
  const [cw, ch] = cab, best = (list, score) => list.reduce((a, b) => (score(b) < score(a) ? b : a));
  if (face === 'floor') { // 가로:세로 1.45 안팎
    const cols = best(divisors(qty), c => Math.abs(Math.log((c * cw) / ((qty / c) * ch) / 1.45)));
    return { cols, rows: qty / cols };
  }
  if (face === 'ceil') { // 폭 2열 띠가 깊이 방향으로 놓인 형태를 먼저 본다
    for (const strips of [4, 3, 2, 5, 6]) if (qty % (2 * strips) === 0 && qty / (2 * strips) >= 3) return { cols: 2, rows: qty / (2 * strips), strips };
    const cols = best(divisors(qty), c => Math.abs(Math.log((c * cw) / ((qty / c) * cw))));
    return { cols, rows: qty / cols, strips: 1 };
  }
  // 벽: 높이가 2.4m에 가장 가까운 단 수
  const rows = best(divisors(qty), r => Math.abs(r * ch - 2400));
  return { cols: qty / rows, rows };
}

/* ---------- 장면 스펙 만들기 ---------- */
// input = { project, title, subtitle, vat, items(확인한 품목), grids: { front:{cols,rows,corner}, left, right, ceil:{cols,rows,strips}, floor }, room? , source? }
export function buildSpec(input) {
  const { items, grids } = input, led = [], quote = [];
  const byFace = {};
  for (const it of items) if (it.face) (byFace[it.face] ||= []).push(it);
  const one = f => (byFace[f] || [])[0];
  const wallOf = { front: 'back', left: 'left', right: 'right' };
  const side = one('sides');
  for (const f of ['front', 'left', 'right']) {
    const it = one(f) || (f !== 'front' ? side : null), g = grids[f];
    if (!it || !g) continue;
    const l = { id: f, kind: 'wall', wall: wallOf[f], type: it.type || 'LED', pitch_mm: it.pitch_mm, cabinet_mm: it.cabinet_mm, cols: g.cols, rows: g.rows, source: 'quote' };
    if (f === 'front' && g.corner) l.corner = { type: 'cabinet_45', cols: 1 };
    led.push(l);
  }
  // 곡면(원형) 벽: 측면벽과 45° 코너가 없는 전면만 원호로 세울 수 있다
  const fr = led.find(l => l.id === 'front');
  if (fr && led.length === 1 && !fr.corner && grids.front.radius_mm > 0) { fr.kind = 'wall_arc'; delete fr.wall; fr.radius_mm = grids.front.radius_mm; }
  const ceil = one('ceil'), floor = one('floor');
  if (ceil && grids.ceil) {
    const g = grids.ceil, front = led.find(l => l.id === 'front');
    // 띠 간격: 뒤벽 폭 안에 띠를 고르게 놓는다 (도면 확인 필요)
    const span = front ? (front.cols - (front.corner ? 2 : 0)) * front.cabinet_mm[0] : g.cols * ceil.cabinet_mm[0] * g.strips * 1.5;
    const pitch = g.strips > 1 ? Math.round(Math.max(g.cols * ceil.cabinet_mm[0], (span - g.cols * ceil.cabinet_mm[0]) / (g.strips - 1)) / 10) * 10 : 0;
    led.push({ id: 'ceil', kind: 'ceiling_strips', type: ceil.type || 'LED', pitch_mm: ceil.pitch_mm, cabinet_mm: ceil.cabinet_mm, cols: g.cols, rows: g.rows, strips: g.strips || 1,
      strip_pitch_mm: g.strip_pitch_mm ?? pitch, above_wall_mm: g.above_wall_mm ?? 120, source: g.strip_pitch_mm != null ? 'drawing' : 'quote',
      assumed: [...(g.strip_pitch_mm != null ? [] : ['strip_pitch_mm']), ...(g.above_wall_mm != null ? [] : ['above_wall_mm'])] });
  }
  if (floor && grids.floor) led.push({ id: 'floor', kind: 'floor', type: floor.type || 'LED', pitch_mm: floor.pitch_mm, cabinet_mm: floor.cabinet_mm, cols: grids.floor.cols, rows: grids.floor.rows, source: 'quote' });

  const has = id => led.some(l => l.id === id);
  let n = 0;
  for (const it of items) {
    const price = it.unit_price ? it.unit_price : null;
    if (it.face === 'sides') {
      for (const f of ['left', 'right']) if (has(f)) quote.push({ key: f, item: `${FACE_LABEL[f]} LED`, maps_to: f, unit: it.unit || 'EA', unit_price: price });
    } else if (it.face && has(it.face) && !quote.some(q => q.key === it.face)) {
      quote.push({ key: it.face, item: `${FACE_LABEL[it.face]} LED`, maps_to: it.face, unit: it.unit || 'EA', unit_price: price });
    } else {
      const q = { key: `x${++n}`, item: it.item, qty: it.qty, unit: it.unit || '식', unit_price: price };
      if (it.spec) q.spec = it.spec;
      if (it.note) q.note = it.note;
      quote.push(q);
    }
  }
  // 공간 크기는 볼륨에서 여유를 두고 잡는다 (가정값)
  const front = led.find(l => l.id === 'front');
  const volW = front ? front.cols * front.cabinet_mm[0] : 6000, wallH = front ? front.rows * front.cabinet_mm[1] : 2400;
  const up = (v, s) => Math.ceil(v / s) * s;
  const room = input.room || { width_mm: up(volW + 1700, 100), height_mm: up(wallH + 1200, 100), lobby_depth_mm: 3100, back_gap_mm: 600, source: 'assumed' };
  return { spec_version: 0, project: input.project || 'new-site', title: input.title || '새 현장 LED 볼륨', subtitle: input.subtitle || '견적서에서 만든 초안 (치수는 도면으로 확인 필요)',
    vat: input.vat || 'excluded', room, led, quote, source: { quote: input.source || null, checked: false } };
}
