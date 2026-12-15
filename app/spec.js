// 장면 스펙 → 3D 치수와 견적 행 계산. 브라우저와 Node 양쪽에서 쓴다 (DOM·three.js 의존 없음).
// 다루는 공간: 오픈면이 앞에 있는 ㄷ자 LED 볼륨(뒤벽 + 좌·우 측면) + 천장 + 바닥.
//  - 벽을 캐비닛 수로 적는 형식: kind "wall" 뒤벽(back) 필수, 측면(left·right)은 선택 → 일자·ㄱ자·ㄷ자. 뒤벽 양 끝 45° 코너 캐비닛 선택(ㄷ자만)
//  - 벽을 크기로 적는 형식: kind "wall_run" 1개(볼륨 폭·깊이·높이), 코너는 곡면(flex_arc) 선택
//  - 곡면(원형) 벽: kind "wall_arc" 1개. 반지름 radius_mm인 원호를 따라 캐비닛 cols열을 세운다(반원까지). 측면벽·코너 없음
//  - 천장: "ceiling_strips"(띠 반복) 또는 "ceiling_blocks"(블록 중심 좌표)
//  - 바닥: 캐비닛 수(cols·rows) 또는 크기(size_mm)

import { BY_KEY, fixtureCount } from './catalog.js';

const fmt = n => (n == null || n === '' ? '' : Number(n).toLocaleString('ko-KR'));
const mm = n => fmt(Math.round(n));
const pos = v => Number.isFinite(v) && v > 0;
const posInt = v => Number.isInteger(v) && v > 0;
const pair = (a, ok = pos) => Array.isArray(a) && a.length === 2 && ok(a[0]) && ok(a[1]);

const FINISHES = ['studio_black', 'wood_marble'], FURNITURE = ['bench_u'];
const isXYZ = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);

export function validate(spec) {
  const err = [];
  const need = (c, m) => { if (!c) err.push(m); };
  need(spec && typeof spec === 'object', '스펙이 객체가 아닙니다');
  if (err.length) return err;
  need(spec.room && pos(spec.room.width_mm) && pos(spec.room.height_mm), 'room.width_mm, room.height_mm가 필요합니다');
  const led = Array.isArray(spec.led) ? spec.led : [];
  const ids = new Set();
  for (const l of led) { need(l.id && !ids.has(l.id), `LED 면 id가 없거나 중복됩니다: ${l.id}`); ids.add(l.id); }
  const walls = led.filter(l => l.kind === 'wall'), run = led.filter(l => l.kind === 'wall_run'), arcs = led.filter(l => l.kind === 'wall_arc');
  const ceil = led.filter(l => l.kind === 'ceiling_strips' || l.kind === 'ceiling_blocks'), floor = led.filter(l => l.kind === 'floor');
  need(run.length + arcs.length + (walls.length ? 1 : 0) === 1, '벽은 wall(back 필수, left·right 선택), wall_run 1개, wall_arc 1개 중 하나로 적어야 합니다');
  need(ceil.length <= 1 && floor.length <= 1, '천장과 바닥은 각각 하나까지입니다');
  if (walls.length) {
    const by = Object.fromEntries(walls.map(l => [l.wall, l]));
    need(by.back, '벽 LED가 없습니다: back (뒤벽은 꼭 있어야 합니다)');
    need(walls.every(l => ['back', 'left', 'right'].includes(l.wall)) && Object.keys(by).length === walls.length, 'wall은 back·left·right 하나씩까지입니다');
    for (const l of walls) {
      need(pair(l.cabinet_mm), `${l.id}: cabinet_mm이 필요합니다`);
      need(posInt(l.cols) && posInt(l.rows), `${l.id}: cols, rows는 양의 정수여야 합니다`);
    }
    if (!err.length) {
      const { back, left, right } = by, cc = back.corner ? back.corner.cols || 1 : 0;
      need(!back.corner || back.corner.type === 'cabinet_45', '캐비닛 형식 벽의 코너는 cabinet_45만 지원합니다');
      need(back.cols - 2 * cc >= 1, '뒤벽 평면부가 1열 이상이어야 합니다');
      const sides = [left, right].filter(Boolean);
      need(!left || !right || (left.cols === right.cols && left.rows === right.rows), '좌·우 측면벽은 같은 크기여야 합니다');
      need(sides.every(l => l.rows === back.rows), '벽 단 수가 같아야 합니다');
      need(!cc || sides.length === 2, '45° 코너는 좌·우 측면벽이 모두 있을 때만 쓸 수 있습니다');
      for (const l of sides) need(l.cabinet_mm[0] === back.cabinet_mm[0] && l.cabinet_mm[1] === back.cabinet_mm[1], `${l.id}: 캐비닛 규격이 뒤벽과 같아야 합니다`);
    }
  }
  for (const a of arcs) {
    const ok = pair(a.cabinet_mm) && posInt(a.cols) && posInt(a.rows) && pos(a.radius_mm);
    need(ok, `${a.id}: cabinet_mm, cols, rows, radius_mm(반지름)가 필요합니다`);
    if (ok) need(a.cols * a.cabinet_mm[0] <= Math.PI * a.radius_mm + 1e-6, `${a.id}: 곡면 벽은 반원(180°)까지입니다. 전개 길이 ${mm(a.cols * a.cabinet_mm[0])}mm에는 반지름이 ${mm(Math.ceil(a.cols * a.cabinet_mm[0] / Math.PI))}mm 이상이어야 합니다`);
  }
  for (const r of run) {
    need(pair(r.volume_mm) && pos(r.height_mm), `${r.id}: volume_mm [폭, 깊이], height_mm가 필요합니다`);
    need(pair(r.seam_mm), `${r.id}: seam_mm [가로, 세로] (캐비닛 이음 간격)이 필요합니다`);
    if (r.corner) {
      need(r.corner.type === 'flex_arc' && pos(r.corner.radius_mm), `${r.id}: 크기 형식 벽의 코너는 flex_arc와 radius_mm가 필요합니다`);
      if (pair(r.volume_mm)) need(r.corner.radius_mm * 2 < r.volume_mm[0] && r.corner.radius_mm < r.volume_mm[1], `${r.id}: 코너 반지름이 볼륨보다 큽니다`);
      if (r.corner.id) { need(!ids.has(r.corner.id), `코너 id가 중복됩니다: ${r.corner.id}`); ids.add(r.corner.id); }
    }
  }
  for (const c of ceil) {
    if (c.kind === 'ceiling_strips') {
      need(pair(c.cabinet_mm) && posInt(c.cols) && posInt(c.rows), `${c.id}: cabinet_mm, cols, rows가 필요합니다`);
      need(posInt(c.strips) && pos(c.strip_pitch_mm), `${c.id}: strips, strip_pitch_mm가 필요합니다`);
    } else {
      need(pair(c.size_mm) && pair(c.grid, posInt), `${c.id}: size_mm [폭, 길이], grid [가로 장수, 세로 장수]가 필요합니다`);
      need(Array.isArray(c.centers_mm) && c.centers_mm.length > 0 && c.centers_mm.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)), `${c.id}: centers_mm [[x, z], …]가 필요합니다`);
      need(pos(c.height_mm), `${c.id}: height_mm(설치 높이)가 필요합니다`);
    }
  }
  for (const f of floor) {
    if (f.size_mm) need(pair(f.size_mm) && pair(f.seam_mm), `${f.id}: size_mm, seam_mm가 필요합니다`);
    else need(pair(f.cabinet_mm) && posInt(f.cols) && posInt(f.rows), `${f.id}: cabinet_mm, cols, rows 또는 size_mm, seam_mm가 필요합니다`);
  }
  const keys = new Set();
  for (const q of spec.quote || []) {
    need(q.key && !keys.has(q.key), `견적 행 key가 없거나 중복됩니다: ${q.key}`);
    keys.add(q.key);
    need(!q.maps_to || ids.has(q.maps_to), `${q.key}: maps_to가 가리키는 LED 면이 없습니다 (${q.maps_to})`);
    need(q.maps_to || Number.isFinite(q.qty), `${q.key}: maps_to(LED 면 id) 또는 qty가 필요합니다`);
  }
  for (const f of spec.fixtures || []) {
    need(f.key && !keys.has(f.key), `장비 key가 없거나 견적 행과 중복됩니다: ${f.key}`);
    keys.add(f.key);
    need(f.qty === undefined || (Number.isInteger(f.qty) && f.qty >= 0), `${f.key}: qty는 0 이상의 정수여야 합니다`);
    need(f.unit_price === undefined || f.unit_price === null || (Number.isFinite(f.unit_price) && f.qty !== undefined), `${f.key}: unit_price는 숫자여야 하고 qty와 함께 적어야 합니다`);
    const cat = BY_KEY[f.key];
    need(!(cat && cat.max != null && Number.isInteger(f.qty)) || f.qty <= cat.max, `${f.key}: ${cat && cat.n} 수량은 ${cat && cat.max}${cat && cat.unit}까지입니다`);
    if (f.qty !== undefined && Array.isArray(f.positions_mm) && !(cat && cat.fixed)) {
      const per = f.key === 'panel' ? 2 : 1, n = f.positions_mm.length;
      need(f.qty <= n * per && f.qty > (n - 1) * per, `${f.key}: qty(${f.qty})와 positions_mm 좌표 수(${n})가 맞지 않습니다`);
    }
    for (const k of ['positions_mm', 'targets_mm']) need(f[k] === undefined || (Array.isArray(f[k]) && f[k].length > 0 && f[k].every(isXYZ)), `${f.key}: ${k}는 [x, y, z](mm) 좌표 목록이어야 합니다`);
  }
  // 공간 마감 · 가구 · 리깅 · 시점 (모두 선택 항목)
  const fin = spec.room && spec.room.finish;
  need(fin === undefined || FINISHES.includes(fin), `room.finish는 ${FINISHES.join(" · ")} 중 하나여야 합니다 (${fin})`);
  for (const f of spec.furniture || []) need(FURNITURE.includes(f.type), `지원하지 않는 가구 종류입니다: ${f.type}`);
  const rig = spec.rig || {};
  need(rig.truss_z_mm === undefined || (Array.isArray(rig.truss_z_mm) && rig.truss_z_mm.every(Number.isFinite)), 'rig.truss_z_mm은 숫자 목록이어야 합니다');
  for (const k of ['pipe_x_mm', 'lobby_shift_mm']) need(rig[k] === undefined || Number.isFinite(rig[k]), `rig.${k}는 숫자여야 합니다`);
  const vkeys = new Set();
  for (const v of spec.views || []) {
    need(v.key && v.label && !vkeys.has(v.key), `시점 key·label이 없거나 중복됩니다: ${v.key}`);
    vkeys.add(v.key);
    need(isXYZ(v.position_mm) && isXYZ(v.target_mm), `${v.key}: position_mm과 target_mm은 [x, y, z](mm)여야 합니다`);
  }
  return err;
}

export function derive(spec) {
  const errors = validate(spec);
  if (errors.length) throw new Error('장면 스펙 오류: ' + errors.join(' / '));
  const R = spec.room, led = spec.led;
  const run = led.find(l => l.kind === 'wall_run'), arc = led.find(l => l.kind === 'wall_arc');
  const wall = Object.fromEntries(led.filter(l => l.kind === 'wall').map(l => [l.wall, l]));
  const ceil = led.find(l => l.kind === 'ceiling_strips' || l.kind === 'ceiling_blocks');
  const floor = led.find(l => l.kind === 'floor');
  const count = {}, role = {}, seg = {}, notes = [];
  let CW, CH, CNW, C45, FLAT, SL, LH, LY, corner, frontSpread, cabinets = null, RR = 0, TH = 0, halfChord = 0;
  const sides = { left: true, right: true };

  // ----- 벽 (길이 단위 m) -----
  if (run) {
    const [vw, vd] = run.volume_mm, r = run.corner ? run.corner.radius_mm : 0;
    CW = run.seam_mm[0] / 1000; CH = run.seam_mm[1] / 1000;
    LH = run.height_mm / 1000; LY = (run.bottom_mm || 0) / 1000;
    C45 = r / 1000; CNW = C45 * Math.PI / 2; FLAT = (vw - 2 * r) / 1000; SL = (vd - r) / 1000;
    corner = r ? 'arc' : 'none';
    const cid = (run.corner && run.corner.id) || run.id;
    Object.assign(seg, { left: run.id, front: run.id, right: run.id, corner: cid });
    role[run.id] = 'front'; if (cid !== run.id) role[cid] = 'side';
    frontSpread = vw;
    notes.push(`벽 LED: 볼륨 폭 ${mm(vw)} × 깊이 ${mm(vd)}mm, 높이 ${mm(run.height_mm)}mm(바닥에서 ${mm(run.bottom_mm || 0)}mm 위). 직선부 ${mm(SL * 1000)} + ${mm(FLAT * 1000)} + ${mm(SL * 1000)}mm.`);
    if (r) notes.push(`코너: 플렉시블 곡면 LED 2곳, 반지름 ${mm(r)}mm, 곡면 길이 각 ${mm(CNW * 1000)}mm.`);
  } else if (arc) {
    // 곡면 벽: 원호의 가장 깊은 점이 뒤(z = -HD), 양 끝이 앞쪽으로 휘어 나온다
    const [cw, ch] = arc.cabinet_mm, L = arc.cols * cw, r = arc.radius_mm;
    TH = L / r; RR = r / 1000; CW = cw / 1000; CH = ch / 1000;
    LH = arc.rows * CH; LY = (arc.bottom_mm || 0) / 1000;
    const sag = r * (1 - Math.cos(TH / 2)) / 1000; // 원호가 차지하는 깊이
    halfChord = RR * Math.sin(TH / 2);
    const fd = floor ? (floor.cabinet_mm ? floor.rows * floor.cabinet_mm[1] : floor.size_mm[1]) / 1000 : 0;
    C45 = sag; CNW = 0; FLAT = L / 1000; SL = Math.max(fd, 3, sag) - sag;
    sides.left = sides.right = false; corner = 'round';
    Object.assign(seg, { front: arc.id, corner: arc.id });
    role[arc.id] = 'front'; count[arc.id] = arc.cols * arc.rows;
    frontSpread = 2 * halfChord * 1000;
    notes.push(`곡면 벽 LED ${arc.cols}×${arc.rows} = ${count[arc.id]}개: 반지름 ${mm(r)}mm, 전개 길이 ${mm(L)}mm(${Math.round(TH * 180 / Math.PI)}°), 양 끝 사이 폭 ${mm(frontSpread)}mm, 깊이 ${mm(sag * 1000)}mm, 높이 ${mm(LH * 1000)}mm.`);
  } else {
    const { back, left, right } = wall, cc = back.corner ? back.corner.cols || 1 : 0;
    const [cw, ch] = back.cabinet_mm;
    CW = cw / 1000; CH = ch / 1000; CNW = cc * CW; C45 = CNW * Math.SQRT1_2;
    FLAT = (back.cols - 2 * cc) * CW; LH = back.rows * CH;
    sides.left = !!left; sides.right = !!right;
    // 볼륨 깊이: 측면벽 길이. 측면벽이 없으면(일자) 바닥 LED 깊이, 그것도 없으면 3m로 둔다
    const side = left || right;
    const fd = floor ? (floor.cabinet_mm ? floor.rows * floor.cabinet_mm[1] : floor.size_mm[1]) / 1000 : 0;
    SL = side ? side.cols * CW : Math.max(fd, 3); LY = (back.bottom_mm || 0) / 1000;
    corner = cc ? 'cab45' : 'none';
    Object.assign(seg, { left: left && left.id, front: back.id, right: right && right.id, corner: back.id });
    role[back.id] = 'front'; count[back.id] = back.cols * back.rows;
    for (const [l, r] of [[left, 'left'], [right, 'right']]) if (l) { role[l.id] = r; count[l.id] = l.cols * l.rows; }
    frontSpread = FLAT * 1000 + 2 * cc * cw * Math.SQRT1_2; // 평면 + 45° 코너의 정면 투영
    notes.push(`전면 LED ${back.cols}×${back.rows} = ${count[back.id]}개: ` + (cc ? `평면 ${back.cols - 2 * cc}열(${mm(FLAT * 1000)}mm) + 양 끝 45° 코너 ${cc}열씩. 전개폭 ${mm(frontSpread)}mm` : `폭 ${mm(FLAT * 1000)}mm`) + `, 높이 ${mm(LH * 1000)}mm.`);
    if (left && right) notes.push(`좌·우측면 LED 각 ${left.cols}×${left.rows} = ${count[left.id]}개: 깊이 ${mm(SL * 1000)} × 높이 ${mm(LH * 1000)}mm.`);
    else if (side) notes.push(`${left ? '좌' : '우'}측면 LED ${side.cols}×${side.rows} = ${count[side.id]}개: 깊이 ${mm(SL * 1000)} × 높이 ${mm(LH * 1000)}mm. 반대쪽은 열려 있는 ㄱ자 구성.`);
    else notes.push(`측면 LED가 없는 일자 구성입니다. 장비 배치 기준 깊이는 ${mm(SL * 1000)}mm로 두었습니다.`);
  }
  const SX = arc ? halfChord : FLAT / 2 + C45, HD = (C45 + SL) / 2, perimeter = 2 * SL + 2 * CNW + FLAT;

  // ----- 천장: 직사각형 목록 -----
  const C = { key: null, rects: [], y: 0, cab: [CH, CW] };
  if (ceil) {
    C.key = ceil.id; role[ceil.id] = 'ceil';
    if (ceil.kind === 'ceiling_strips') {
      const [cw, ch] = ceil.cabinet_mm, w = ceil.cols * ch / 1000, l = ceil.rows * cw / 1000;
      C.cab = [ch / 1000, cw / 1000]; C.y = LY + LH + (ceil.above_wall_mm ?? 120) / 1000;
      for (let i = 0; i < ceil.strips; i++) C.rects.push({ x: +((i - (ceil.strips - 1) / 2) * ceil.strip_pitch_mm / 1000).toFixed(4), z: C45 / 2, w, l });
      count[ceil.id] = ceil.cols * ceil.rows * ceil.strips;
      notes.push(`천장 LED ${ceil.cols}×${ceil.rows}×${ceil.strips} = ${count[ceil.id]}개: ${mm(w * 1000)} × ${mm(l * 1000)}mm 띠 ${ceil.strips}줄. 띠 간격(중심 ${mm(ceil.strip_pitch_mm)}mm)과 설치 높이(벽 위 ${mm((ceil.above_wall_mm ?? 120))}mm)` + ((ceil.assumed || []).length ? '는 도면에 수치가 없어 가정값입니다.' : '.'));
    } else {
      const [w, l] = ceil.size_mm.map(v => v / 1000);
      C.cab = [w / ceil.grid[0], l / ceil.grid[1]]; C.y = ceil.height_mm / 1000;
      for (const [x, z] of ceil.centers_mm) C.rects.push({ x: x / 1000, z: z / 1000, w, l });
      count[ceil.id] = ceil.grid[0] * ceil.grid[1] * ceil.centers_mm.length;
      notes.push(`천장 LED: ${mm(ceil.size_mm[0])} × ${mm(ceil.size_mm[1])}mm 블록 ${ceil.centers_mm.length}개(블록당 ${ceil.grid[0]}×${ceil.grid[1]}장), 설치 높이 ${mm(ceil.height_mm)}mm.`);
    }
  }

  // ----- 바닥 -----
  const F = { key: null, w: 0, d: 0, cab: [.5, .5], z: 0 };
  if (floor) {
    F.key = floor.id; role[floor.id] = 'floor';
    if (floor.size_mm) {
      F.w = floor.size_mm[0] / 1000; F.d = floor.size_mm[1] / 1000; F.cab = floor.seam_mm.map(v => v / 1000);
      notes.push(`바닥 LED: ${mm(floor.size_mm[0])} × ${mm(floor.size_mm[1])}mm.`);
    } else {
      const [fw, fd] = floor.cabinet_mm;
      F.w = floor.cols * fw / 1000; F.d = floor.rows * fd / 1000; F.cab = [fw / 1000, fd / 1000];
      count[floor.id] = floor.cols * floor.rows;
      notes.push(`바닥 LED ${floor.cols}×${floor.rows} = ${count[floor.id]}개: ${mm(F.w * 1000)} × ${mm(F.d * 1000)}mm.`);
    }
    F.z = floor.center_z_mm != null ? floor.center_z_mm / 1000 : HD - F.d / 2; // 기본: 오픈면에 맞춤
  }

  if (!run) {
    cabinets = Object.values(count).reduce((a, b) => a + b, 0);
    const b = wall.back || arc, head = [`벽 ${b.cabinet_mm[0]}×${b.cabinet_mm[1]}mm(${b.type || 'LED'} P${b.pitch_mm})`];
    if (floor && floor.cabinet_mm) head.push(`바닥 ${floor.cabinet_mm[0]}×${floor.cabinet_mm[1]}mm(${floor.type || 'LED'} P${floor.pitch_mm})`);
    notes.unshift(`캐비닛: ${head.join(', ')}. 총 ${cabinets}개.`);
  }
  notes.push(`벽 영상은 전개 길이 ${perimeter.toFixed(1)}m 기준 좌표로 이어 붙여 모서리와 코너에서 끊기지 않게 송출합니다.`);
  notes.push(`층고 ${mm(R.height_mm)}mm, 스튜디오 폭 ${mm(R.width_mm)}mm, 오픈면 앞 촬영 공간 깊이 ${mm(R.lobby_depth_mm ?? 3100)}mm` + (R.source === 'assumed' ? '는 시뮬레이션용 가정값입니다.' : '.'));

  const dims = { CW, CH, CNW, C45, FLAT, SL, LH, LY, SX, HD, corner, sides, RR, TH,
    W: R.width_mm / 1000, H: R.height_mm / 1000, LOB: (R.lobby_depth_mm ?? 3100) / 1000, BACK: (R.back_gap_mm ?? 600) / 1000 };

  // ----- 견적 행 -----
  const byId = Object.fromEntries(led.map(l => [l.id, l]));
  const sizeText = l => {
    const head = `${l.type || 'LED'} P${l.pitch_mm} · ${l.cabinet_mm[0]}×${l.cabinet_mm[1]}`;
    if (l.kind === 'ceiling_strips') return `${head} · ${l.cols}×${l.rows} × ${l.strips}줄`;
    if (l.kind === 'wall_arc') return `${head} · ${l.cols}×${l.rows} · 곡면 R${mm(l.radius_mm)}`;
    return `${head} · ${l.cols}×${l.rows}${l.corner ? ' (45° 코너 포함)' : ''}`;
  };
  const keyOf = {};
  const rows = (spec.quote || []).map(q => {
    const isLed = !!q.maps_to, l = byId[q.maps_to];
    if (isLed && !(q.maps_to in keyOf)) keyOf[q.maps_to] = q.key;
    const qty = q.qty ?? count[q.maps_to], up = q.unit_price;
    const price = up == null ? null : qty * up;
    const parts = [];
    if (q.spec) parts.push(q.spec); else if (l && l.cabinet_mm && l.cols) parts.push(sizeText(l));
    if (up != null && !q.spec && (isLed ? q.qty == null : qty > 1)) parts.push(`단가 ${fmt(up)}`);
    if (q.note) parts.push(q.note);
    return { k: q.key, n: q.item, s: parts.join(' · '), q: `${qty}${q.unit || 'EA'}`, p: price, led: isLed, role: role[q.maps_to] || null, qty, unit_price: up };
  });
  // 3D 면 → 켜기/끄기·금액 행 key (견적 행이 없는 면은 자기 id)
  const K = id => keyOf[id] ?? id;
  const keys = { left: seg.left && K(seg.left), front: K(seg.front), right: seg.right && K(seg.right), corner: K(seg.corner), ceil: C.key && K(C.key), floor: F.key && K(F.key) };
  const roleByKey = {};
  for (const id in role) roleByKey[K(id)] ??= role[id];
  // 장비: 수량은 qty → 좌표 수 → 장비 사전 기본값. 금액은 qty × unit_price, 없으면 price(일식 금액)
  const fixtures = Object.fromEntries((spec.fixtures || []).map(f => {
    const qty = fixtureCount(spec, f.key), e = BY_KEY[f.key];
    const q = f.qty_label ?? (qty != null && e ? `${qty}${e.unit}` : undefined);
    const p = f.unit_price != null && f.qty != null ? f.qty * f.unit_price : f.price ?? null;
    return [f.key, { n: f.item, s: f.spec, q, p, qty }];
  }));
  const total = rows.reduce((a, r) => a + (r.p || 0), 0) + Object.values(fixtures).reduce((a, f) => a + (f.p || 0), 0);
  const supply = spec.vat === 'included' ? Math.round(total / 1.1) : total;
  const vat = spec.vat === 'included' ? total - supply : Math.round(total * 0.1);
  const countByKey = {};
  for (const id in count) countByKey[K(id)] = count[id];

  // 공간이 LED 볼륨보다 작으면 알려 준다 (계산과 3D는 그대로 진행)
  const warnings = [], top = Math.max(LY + LH, C.y || 0);
  if (dims.W < 2 * SX) warnings.push(`공간 폭 ${mm(R.width_mm)}mm가 LED 볼륨 폭 ${mm(2 * SX * 1000)}mm보다 좁습니다`);
  if (dims.H < top) warnings.push(`천장 높이 ${mm(R.height_mm)}mm가 LED 윗단 높이 ${mm(top * 1000)}mm보다 낮습니다`);
  return { dims, ceil: C, floor: F, keys, roleByKey, count: countByKey, cabinets, frontSpread, perimeter, rows, fixtures, total, supply, vat, notes, warnings, fmt };
}
