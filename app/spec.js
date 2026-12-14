// 장면 스펙 → 3D 치수와 견적 행 계산. 브라우저와 Node 양쪽에서 쓴다 (DOM·three.js 의존 없음).
// 스펙 v0이 다루는 공간: 뒤벽(양 끝 45° 코너 캐비닛 선택) + 좌·우 측면벽 + 천장 띠 + 바닥.

const fmt = n => (n == null || n === '' ? '' : Number(n).toLocaleString('ko-KR'));
const mm = n => fmt(Math.round(n));
const INTERNAL = l => (l.kind === 'wall' ? (l.wall === 'back' ? 'front' : l.wall) : l.kind === 'floor' ? 'floor' : 'ceil');

export function validate(spec) {
  const err = [];
  const need = (c, m) => { if (!c) err.push(m); };
  need(spec && typeof spec === 'object', '스펙이 객체가 아닙니다');
  if (err.length) return err;
  need(spec.room && spec.room.width_mm > 0 && spec.room.height_mm > 0, 'room.width_mm, room.height_mm가 필요합니다');
  const led = Array.isArray(spec.led) ? spec.led : [];
  const by = {};
  for (const l of led) {
    const k = INTERNAL(l);
    need(!by[k], `LED 면이 중복됩니다: ${k}`);
    by[k] = l;
    need(Array.isArray(l.cabinet_mm) && l.cabinet_mm[0] > 0 && l.cabinet_mm[1] > 0, `${l.id}: cabinet_mm이 필요합니다`);
    need(Number.isInteger(l.cols) && l.cols > 0 && Number.isInteger(l.rows) && l.rows > 0, `${l.id}: cols, rows는 양의 정수여야 합니다`);
  }
  for (const k of ['front', 'left', 'right', 'ceil', 'floor']) need(by[k], `LED 면이 없습니다: ${k}`);
  if (err.length) return err;
  const { front, left, right, ceil } = by;
  const cc = front.corner ? front.corner.cols || 1 : 0;
  need(!front.corner || front.corner.type === 'cabinet_45', '스펙 v0의 코너는 cabinet_45만 지원합니다');
  need(front.cols - 2 * cc >= 1, '뒤벽 평면부가 1열 이상이어야 합니다');
  need(left.cols === right.cols && left.rows === right.rows, '스펙 v0은 좌·우 측면벽이 같은 크기여야 합니다');
  need(left.rows === front.rows, '스펙 v0은 벽 단 수가 같아야 합니다');
  for (const l of [left, right, ceil]) need(l.cabinet_mm[0] === front.cabinet_mm[0] && l.cabinet_mm[1] === front.cabinet_mm[1], `${l.id}: 벽·천장 캐비닛 규격이 뒤벽과 같아야 합니다`);
  need(Number.isInteger(ceil.strips) && ceil.strips > 0 && ceil.strip_pitch_mm > 0, 'ceil.strips, ceil.strip_pitch_mm가 필요합니다');
  const ids = new Set(led.map(l => l.id)), keys = new Set();
  for (const q of spec.quote || []) {
    need(q.key && !keys.has(q.key), `견적 행 key가 없거나 중복됩니다: ${q.key}`);
    keys.add(q.key);
    need(q.maps_to ? ids.has(q.maps_to) : Number.isFinite(q.qty), `${q.key}: maps_to(LED 면 id) 또는 qty가 필요합니다`);
  }
  return err;
}

export function derive(spec) {
  const errors = validate(spec);
  if (errors.length) throw new Error('장면 스펙 오류: ' + errors.join(' / '));
  const by = Object.fromEntries(spec.led.map(l => [INTERNAL(l), l]));
  const { front, left, ceil, floor } = by;
  const cc = front.corner ? front.corner.cols || 1 : 0;
  const R = spec.room;
  const [cw, ch] = front.cabinet_mm, [fw, fd] = floor.cabinet_mm;
  // 길이 단위 m (3D 좌표)
  const CW = cw / 1000, CH = ch / 1000, CNW = cc * CW, FLAT = (front.cols - 2 * cc) * CW;
  const dims = {
    CW, CH, CNW, FLAT, C45: CNW * Math.SQRT1_2, SL: left.cols * CW, LH: front.rows * CH,
    W: R.width_mm / 1000, H: R.height_mm / 1000, LOB: (R.lobby_depth_mm ?? 3100) / 1000, BACK: (R.back_gap_mm ?? 600) / 1000,
    FCW: fw / 1000, FCD: fd / 1000, FLW: floor.cols * fw / 1000, FLD: floor.rows * fd / 1000,
    CSW: ceil.cols * CH, CSL: ceil.rows * CW, CSUP: (ceil.above_wall_mm ?? 120) / 1000,
    CX: Array.from({ length: ceil.strips }, (_, i) => +((i - (ceil.strips - 1) / 2) * ceil.strip_pitch_mm / 1000).toFixed(4)),
  };
  const count = { front: front.cols * front.rows, left: left.cols * left.rows, right: by.right.cols * by.right.rows,
    ceil: ceil.cols * ceil.rows * ceil.strips, floor: floor.cols * floor.rows };
  const cabinets = Object.values(count).reduce((a, b) => a + b, 0);
  const frontSpread = FLAT * 1000 + 2 * cc * cw * Math.SQRT1_2; // 전면 전개폭(평면 + 45° 코너의 정면 투영)
  const perimeter = 2 * dims.SL + 2 * CNW + FLAT;

  const idToKey = Object.fromEntries(spec.led.map(l => [l.id, INTERNAL(l)]));
  const sizeText = l => {
    const k = INTERNAL(l), head = `${l.type || 'LED'} P${l.pitch_mm} · ${l.cabinet_mm[0]}×${l.cabinet_mm[1]}`;
    if (k === 'ceil') return `${head} · ${l.cols}×${l.rows} × ${l.strips}줄`;
    return `${head} · ${l.cols}×${l.rows}${l.corner ? ' (45° 코너 포함)' : ''}`;
  };
  const rows = (spec.quote || []).map(q => {
    const k = q.maps_to ? idToKey[q.maps_to] : null, l = k ? by[k] : null;
    const qty = l ? count[k] : q.qty, up = q.unit_price;
    const price = up == null ? null : qty * up;
    const parts = l ? [sizeText(l)] : [];
    if (up != null && (l || qty > 1)) parts.push(`단가 ${fmt(up)}`);
    if (q.note) parts.push(q.note);
    return { k: k || q.key, n: q.item, s: parts.join(' · '), q: `${qty}${q.unit || 'EA'}`, p: price, led: !!l, qty, unit_price: up };
  });
  const total = rows.reduce((a, r) => a + (r.p || 0), 0);
  const supply = spec.vat === 'included' ? Math.round(total / 1.1) : total;
  const vat = spec.vat === 'included' ? total - supply : Math.round(total * 0.1);

  const notes = [
    `캐비닛: 벽·천장 ${cw}×${ch}mm(${front.type || 'LED'} P${front.pitch_mm}), 바닥 ${fw}×${fd}mm(${floor.type || 'LED'} P${floor.pitch_mm}). 총 ${cabinets}개.`,
    `전면 LED ${front.cols}×${front.rows} = ${count.front}개: ` + (cc ? `평면 ${front.cols - 2 * cc}열(${mm(FLAT * 1000)}mm) + 양 끝 45° 코너 ${cc}열씩. 전개폭 ${mm(frontSpread)}mm` : `폭 ${mm(FLAT * 1000)}mm`) + `, 높이 ${mm(dims.LH * 1000)}mm.`,
    `좌·우측면 LED 각 ${left.cols}×${left.rows} = ${count.left}개: 깊이 ${mm(dims.SL * 1000)} × 높이 ${mm(dims.LH * 1000)}mm.`,
    `천장 LED ${ceil.cols}×${ceil.rows}×${ceil.strips} = ${count.ceil}개: ${mm(dims.CSW * 1000)} × ${mm(dims.CSL * 1000)}mm 띠 ${ceil.strips}줄. 띠 간격(중심 ${mm(ceil.strip_pitch_mm)}mm)과 설치 높이(벽 위 ${mm(dims.CSUP * 1000)}mm)` + ((ceil.assumed || []).length ? '는 도면에 수치가 없어 가정값입니다.' : '.'),
    `바닥 LED ${floor.cols}×${floor.rows} = ${count.floor}개: ${mm(dims.FLW * 1000)} × ${mm(dims.FLD * 1000)}mm.`,
    `벽 영상은 전개 길이 ${perimeter.toFixed(1)}m 기준 좌표로 이어 붙여 모서리와 코너에서 끊기지 않게 송출합니다.`,
    `층고 ${mm(R.height_mm)}mm, 스튜디오 폭 ${mm(R.width_mm)}mm, 오픈면 앞 촬영 공간 깊이 ${mm(dims.LOB * 1000)}mm` + (R.source === 'assumed' ? '는 시뮬레이션용 가정값입니다.' : '.'),
  ];
  return { dims, count, cabinets, frontSpread, perimeter, rows, total, supply, vat, notes, fmt };
}
