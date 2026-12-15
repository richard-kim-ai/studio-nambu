// 도면(DXF) → LED 캐비닛 격자 찾기. 브라우저와 Node 양쪽에서 쓴다 (외부 라이브러리 없음).
//  parseDXF(text)        : LINE · LWPOLYLINE · POLYLINE · INSERT(블록)를 선분과 사각형으로 읽는다
//  findGrids(geometry)   : 같은 크기 사각형이 이어진 격자를 찾아 열×단과 캐비닛 크기를 낸다.
//                          일부 칸이 사각형이 아니라 선으로만 그려져 있어도 네 변이 선으로 덮여 있으면 칸으로 센다.
//  matchFaces(grids, items) : 견적 품목(LED 면·수량·캐비닛 규격)에 맞는 격자를 골라 준다 (사람이 확인하는 초안)

/* ---------- DXF 읽기 ---------- */
export function parseDXF(text) {
  const lines = text.split(/\r?\n/), pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([parseInt(lines[i], 10), lines[i + 1].trim()]);
  // 엔티티 단위로 나눈다 (코드 0에서 시작)
  const ents = []; let cur = null, section = null, block = null; const blocks = {};
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0) {
      if (v === 'SECTION') { section = pairs[i + 1] && pairs[i + 1][0] === 2 ? pairs[i + 1][1] : null; cur = null; continue; }
      if (v === 'ENDSEC') { section = null; cur = null; continue; }
      cur = { type: v, g: [] };
      if (section === 'BLOCKS') {
        if (v === 'BLOCK') block = { name: null, ents: [], head: cur };
        else if (v === 'ENDBLK') { if (block && block.name != null) blocks[block.name] = block.ents; block = null; }
        else if (block) block.ents.push(cur);
      } else if (section === 'ENTITIES') ents.push(cur);
    } else if (cur) {
      cur.g.push([c, v]);
      if (block && cur === block.head && c === 2) block.name = v;
    }
  }
  const out = { segments: [], rects: [] };
  const num = (e, code, d = 0) => { const p = e.g.find(x => x[0] === code); return p ? parseFloat(p[1]) : d; };
  const all = (e, code) => e.g.filter(x => x[0] === code).map(x => parseFloat(x[1]));
  const addPoly = (pts, closed, tf) => {
    const P = pts.map(tf);
    if (closed && P.length === 4) {
      const xs = P.map(p => p[0]), ys = P.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), t = 1e-6 * (1 + Math.abs(x1) + Math.abs(y1));
      if (P.every(p => (Math.abs(p[0] - x0) < t || Math.abs(p[0] - x1) < t) && (Math.abs(p[1] - y0) < t || Math.abs(p[1] - y1) < t)) && x1 > x0 && y1 > y0) { out.rects.push([x0, y0, x1, y1]); return; }
    }
    for (let i = 0; i + 1 < P.length; i++) out.segments.push([P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]]);
    if (closed && P.length > 2) out.segments.push([P[P.length - 1][0], P[P.length - 1][1], P[0][0], P[0][1]]);
  };
  const walk = (list, tf, depth) => {
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.type === 'LINE') addPoly([[num(e, 10), num(e, 20)], [num(e, 11), num(e, 21)]], false, tf);
      else if (e.type === 'LWPOLYLINE') { const xs = all(e, 10), ys = all(e, 20); addPoly(xs.map((x, k) => [x, ys[k]]), (num(e, 70) & 1) === 1, tf); }
      else if (e.type === 'POLYLINE') {
        const pts = []; let j = i + 1;
        for (; j < list.length && list[j].type === 'VERTEX'; j++) pts.push([num(list[j], 10), num(list[j], 20)]);
        addPoly(pts, (num(e, 70) & 1) === 1, tf); i = j - 1;
      } else if (e.type === 'INSERT' && depth < 4) {
        const name = (e.g.find(x => x[0] === 2) || [])[1], b = blocks[name];
        if (!b) continue;
        const ix = num(e, 10), iy = num(e, 20), sx = num(e, 41, 1), sy = num(e, 42, 1), a = (num(e, 50) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
        walk(b, p => tf([ix + p[0] * sx * ca - p[1] * sy * sa, iy + p[0] * sx * sa + p[1] * sy * ca]), depth + 1);
      }
    }
  };
  walk(ents, p => p, 0);
  return out;
}

/* ---------- 격자 찾기 ---------- */
export function findGrids({ segments = [], rects = [] }, opt = {}) {
  const tolK = opt.tolerance ?? 0.04, minCells = opt.minCells ?? 4;
  // 축에 나란한 선분 모음 (사각형의 네 변 포함)
  const H = [], V = [];
  const seg = (x0, y0, x1, y1) => {
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    if (dy <= 1e-3 * dx && dx > 0) H.push([(y0 + y1) / 2, Math.min(x0, x1), Math.max(x0, x1)]);
    else if (dx <= 1e-3 * dy && dy > 0) V.push([(x0 + x1) / 2, Math.min(y0, y1), Math.max(y0, y1)]);
  };
  for (const s of segments) seg(...s);
  for (const [x0, y0, x1, y1] of rects) { seg(x0, y0, x1, y0); seg(x0, y1, x1, y1); seg(x0, y0, x0, y1); seg(x1, y0, x1, y1); }
  // 한 변이 선분으로 90% 이상 덮였는지
  const covered = (list, at, a, b, tol) => {
    const iv = list.filter(s => Math.abs(s[0] - at) <= tol && s[2] > a && s[1] < b).map(s => [Math.max(s[1], a), Math.min(s[2], b)]).sort((p, q) => p[0] - q[0]);
    let sum = 0, end = a;
    for (const [s, e] of iv) { if (e > end) { sum += e - Math.max(s, end); end = e; } }
    return sum >= 0.9 * (b - a);
  };
  // 크기가 같은 사각형끼리 묶는다
  const groups = [];
  for (const r of rects) {
    const w = r[2] - r[0], h = r[3] - r[1];
    if (Math.min(w, h) < 0.2 * Math.max(w, h)) continue; // 얇은 띠(벽 단면 등)는 캐비닛 정면이 아님
    let g = groups.find(g => Math.abs(g.w - w) <= tolK * g.w && Math.abs(g.h - h) <= tolK * g.h);
    if (!g) groups.push((g = { w, h, rects: [], sw: 0, sh: 0 }));
    g.rects.push(r); g.sw += w; g.sh += h; g.w = g.sw / g.rects.length; g.h = g.sh / g.rects.length;
  }
  const grids = [];
  for (const g of groups) {
    if (g.rects.length < 2) continue;
    const { w, h } = g, tol = tolK * Math.min(w, h) * 2, left = new Set(g.rects);
    while (left.size) {
      // 한 사각형에서 시작해 격자 좌표(i, j)로 이웃 칸을 넓혀 간다
      const seed = left.values().next().value; left.delete(seed);
      const ox = seed[0], oy = seed[1], cells = new Map([['0,0', 1]]), queue = [[0, 0]];
      let found = 1;
      const takeRect = (i, j) => { for (const r of left) if (Math.abs(r[0] - (ox + i * w)) <= tol && Math.abs(r[1] - (oy + j * h)) <= tol) { left.delete(r); return true; } return false; };
      const drawn = (i, j) => { const x = ox + i * w, y = oy + j * h; return covered(H, y, x, x + w, tol) && covered(H, y + h, x, x + w, tol) && covered(V, x, y, y + h, tol) && covered(V, x + w, y, y + h, tol); };
      while (queue.length) {
        const [i, j] = queue.shift();
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${i + di},${j + dj}`;
          if (cells.has(k) || cells.size > 20000) continue;
          const isRect = takeRect(i + di, j + dj);
          if (isRect || drawn(i + di, j + dj)) { cells.set(k, 1); queue.push([i + di, j + dj]); if (isRect) found++; }
        }
      }
      const I = [...cells.keys()].map(k => k.split(',').map(Number)), is = I.map(p => p[0]), js = I.map(p => p[1]);
      const i0 = Math.min(...is), j0 = Math.min(...js), cols = Math.max(...is) - i0 + 1, rows = Math.max(...js) - j0 + 1;
      if (cells.size < minCells) continue;
      grids.push({ cell: [w, h], cols, rows, count: cells.size, full: cells.size === cols * rows, rects: found,
        bbox: [ox + i0 * w, oy + j0 * h, ox + (i0 + cols) * w, oy + (j0 + rows) * h] });
    }
  }
  // 모양이 같은 격자 여러 개(천장 띠 등)는 한 줄로 합친다
  const merged = [];
  for (const g of grids.sort((a, b) => b.count - a.count)) {
    const m = merged.find(m => m.cols === g.cols && m.rows === g.rows && m.full && g.full && Math.abs(m.cell[0] - g.cell[0]) <= tolK * g.cell[0] && Math.abs(m.cell[1] - g.cell[1]) <= tolK * g.cell[1]);
    if (m) { m.repeat++; m.count += g.count; m.rects += g.rects; m.boxes.push(g.bbox); } else merged.push({ ...g, repeat: 1, boxes: [g.bbox] });
  }
  for (const m of merged) {
    // 반복 간격(띠 중심 사이 거리): 열 방향 또는 단 방향
    if (m.repeat > 1) { const cx = m.boxes.map(b => (b[0] + b[2]) / 2).sort((a, b) => a - b), cy = m.boxes.map(b => (b[1] + b[3]) / 2).sort((a, b) => a - b);
      const dx = cx[cx.length - 1] - cx[0], dy = cy[cy.length - 1] - cy[0]; m.pitch = Math.max(dx, dy) / (m.repeat - 1); m.pitchAxis = dx > dy ? 'x' : 'y'; }
  }
  return merged.sort((a, b) => b.count - a.count);
}

/* ---------- 견적 품목과 맞추기 ---------- */
// items: extractQuote의 품목(face, qty, cabinet_mm). 반환: { face: { cols, rows, strips?, corner?, scale, strip_pitch_mm?, grid } }
//  scale = 도면 단위 1이 몇 mm인지 (캐비닛 규격으로 계산. CAD 원본은 보통 1)
export function matchFaces(grids, items) {
  const res = {}, used = new Set();
  const want = [];
  for (const it of items) {
    if (!it.face || !it.cabinet_mm) continue;
    if (it.face === 'sides') { want.push({ face: 'left', qty: it.qty / 2, cab: it.cabinet_mm }, { face: 'right', qty: it.qty / 2, cab: it.cabinet_mm }); }
    else want.push({ face: it.face, qty: it.qty, cab: it.cabinet_mm });
  }
  const ratioFit = (g, cab) => { const r = g.cell[0] / g.cell[1], a = cab[0] / cab[1]; return Math.min(Math.abs(Math.log(r / a)), Math.abs(Math.log(r * a))); };
  for (const w of want) {
    let best = null;
    grids.forEach((g, gi) => {
      if (used.has(gi) || ratioFit(g, w.cab) > 0.08) return;
      const short = Math.min(g.cols, g.rows), box = g.cols * g.rows;
      // 좌·우 측면이 같은 모양으로 두 번 그려진 경우: 한 격자를 양쪽에 쓴다
      if ((w.face === 'left' || w.face === 'right') && g.repeat === 2 && g.count === 2 * w.qty) { if (!best) best = { g, gi, corner: false, pair: true }; return; }
      // 수량이 같거나, 전면은 양 끝 45° 코너 2열(단 수만큼)이 격자 밖에 그려진 경우.
      // 안쪽 칸이 그려져 있지 않은 격자는 테두리 크기(열×단)로도 맞춰 본다 (inferred)
      for (const [n, inferred] of [[g.count, false], ...(g.full || g.repeat > 1 ? [] : [[box, true]])]) {
        const corner = w.face === 'front' && g.repeat === 1 && n + 2 * short === w.qty;
        if ((n === w.qty || corner) && !best) best = { g, gi, corner, inferred };
      }
    });
    if (!best) continue;
    if (!best.pair || w.face === 'right') used.add(best.gi);
    const g = best.g, rotated = Math.abs(Math.log((g.cell[0] / g.cell[1]) / (w.cab[0] / w.cab[1]))) > 0.08; // 도면이 90° 돌아가 있음
    const scale = rotated ? w.cab[0] / g.cell[1] : w.cab[0] / g.cell[0];
    let cols = rotated ? g.rows : g.cols, rows = rotated ? g.cols : g.rows;
    const r = { scale, grid: g };
    if (best.inferred) r.inferred = true;
    if (w.face === 'ceil') {
      // 스펙의 천장 띠는 폭 방향 열 × 깊이 방향 단 (캐비닛은 눕혀 놓음): 띠가 늘어선 쪽이 열
      const acrossX = g.repeat > 1 ? g.pitchAxis === 'x' : g.cols <= g.rows;
      r.cols = acrossX ? g.cols : g.rows; r.rows = acrossX ? g.rows : g.cols; r.strips = g.repeat;
      if (g.repeat > 1) { const cellAcross = acrossX ? g.cell[0] : g.cell[1], s = Math.min(...w.cab) / cellAcross; r.scale = s; r.strip_pitch_mm = Math.round((g.pitch * s) / 10) * 10; }
    } else {
      // 정사각 캐비닛은 도면 회전을 알 수 없으므로 바닥은 긴 쪽을 폭(열)으로 둔다
      if (w.face === 'floor' && w.cab[0] === w.cab[1] && rows > cols) [cols, rows] = [rows, cols];
      if (best.pair) { cols = rotated ? g.rows : g.cols; rows = rotated ? g.cols : g.rows; }
      r.cols = cols + (best.corner ? 2 : 0); r.rows = rows;
      if (best.corner) r.corner = true;
    }
    res[w.face] = r;
  }
  return res;
}
