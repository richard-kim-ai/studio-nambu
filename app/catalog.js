// 장비 사전: 장비 종류별 이름·단위·기본 수량과, 수량만으로 자리를 정하는 자동 배치 규칙.
// 브라우저와 Node 양쪽에서 쓴다 (DOM·three.js 의존 없음).
//  - note: 규격 표기에 덧붙는 설명,  fixed: 자리가 정해진 묶음 장비(촬영·송출). 수량은 0~max만 받는다: 카메라는 CAM1부터 그 대수만큼, 송출은 있음(1)·없음(0)
export const CATALOG = [
  { k: 'mh', n: '무빙 헤드 빔스팟', unit: 'EA', qty: 18, c: '#ffffff' },
  { k: 'par', n: 'PAR 라이트', unit: 'EA', qty: 6, c: '#ff6fa8' },
  { k: 'bar', n: 'LED 바', unit: 'EA', qty: 4, c: '#ffb347', note: '무대 엣지 라인' },
  { k: 'cob', n: 'COB 페이스 라이트', unit: 'EA', qty: 12, c: '#fff1d6' },
  { k: 'dome', n: '짐볼 라이트', unit: 'EA', qty: 6, c: '#ffe2b0' },
  { k: 'panel', n: '화이트 패널', unit: 'EA', qty: 12, c: '#e8f2ff' },
  { k: 'haze', n: '헤이저 머신', unit: 'EA', qty: 1, c: '#c9d3e0' },
  { k: 'fog', n: '포그 머신', unit: 'EA', qty: 2, c: '#c9d3e0' },
  { k: 'cam', n: '촬영 장비', unit: '대', qty: 8, max: 8, c: '#ff4d4d', fixed: true, note: '카메라 8대 · 짐벌 · 슬라이더 · 멀티암' },
  { k: 'tx', n: '송출 장비', unit: '식', qty: 1, max: 1, c: '#ff9a3c', fixed: true, note: '스위처 · PVW/PGM/멀티뷰 · 랙 · ON AIR' },
];
export const BY_KEY = Object.fromEntries(CATALOG.map(e => [e.k, e]));
// 한 자리에 여러 대가 놓이는 장비 (패널은 스탠드 하나에 2장)
const PER_SPOT = { panel: 2 };

// 스펙에서 장비 수량을 읽는다: qty → 좌표 수 → 사전의 기본 수량 순.
export function fixtureCount(spec, k) {
  const f = (spec.fixtures || []).find(x => x.key === k), e = BY_KEY[k];
  if (f && Number.isInteger(f.qty)) return f.qty;
  if (f && Array.isArray(f.positions_mm) && !(e && e.fixed)) return f.positions_mm.length * (PER_SPOT[k] || 1);
  return e ? e.qty : null;
}

const lin = (a, b, n) => (n === 1 ? [(a + b) / 2] : Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1)));

// 수량 n으로 자리(m, 볼륨 중심 원점)를 정한다. g = { X, Z, H, HD, ZF }
//  X·Z: 기준 공간 좌표를 실제 공간으로 옮기는 함수, H: 천장 높이, HD: 볼륨 반깊이, ZF: 로비 끝
export function autoPlace(k, n, g) {
  const { X, Z, H, HD, ZF } = g;
  if (!(n > 0)) return [];
  switch (k) {
    case 'mh': { // 오픈면 앞 트러스에 약 4/9, 나머지는 좌·우 측면 파이프에 반씩
      let front = Math.round((n * 8) / 18);
      if ((n - front) % 2) front++;
      const side = (n - front) / 2;
      return [...lin(-2.8, 2.8, front || 1).slice(0, front).map(x => [X(x), H - .62, HD + .48]),
        ...[-1, 1].flatMap(s => (side ? lin(-1.6, 1.6, side) : []).map(z => [X(s * 3.7), H - .32, Z(z)]))];
    }
    case 'par': return (n === 6 ? [-2.4, -1.6, -.8, .8, 1.6, 2.4] : lin(-2.4, 2.4, n)).map(x => [X(x), H - .6, HD + .62]);
    case 'cob': return lin(-2.75, 2.75, n).map(x => [X(x), H - .62, HD + 1.45]);
    case 'dome': return lin(-2.5, 2.5, n).map(x => [X(x), H - .62, HD + 1.0]);
    case 'bar': return Array.from({ length: n }, (_, i) => [X(i - (n - 1) / 2), .05, HD + .18]);
    case 'panel': { // 스탠드 위치: 좌·우로 나눠 바깥쪽으로 늘어놓는다
      const m = Math.ceil(n / 2), left = Math.ceil(m / 2);
      return [[-1, left], [1, m - left]].flatMap(([s, c]) => Array.from({ length: c }, (_, i) => [X(s * (1.55 + i * .55)), 0, HD + .7 + i * .12]));
    }
    case 'haze': return Array.from({ length: n }, (_, i) => [X((i % 2 ? -1 : 1) * 3.4), .15, ZF - .5 - Math.floor(i / 2) * .6]);
    case 'fog': return Array.from({ length: n }, (_, i) => [X((i % 2 ? 1 : -1) * 3.0), 0, HD + .35 + Math.floor(i / 2) * .5]);
    default: return [];
  }
}

// PAR이 비추는 곳: 기본 6대는 볼륨 안 연기 구역, 그 외 수량은 각자 앞쪽 바닥 위 1m
export function autoTargets(k, n, g) {
  if (k !== 'par' || !(n > 0)) return [];
  const { X, Z } = g;
  if (n === 6) return [[-2.2, 1, .8], [-2.6, 1, -.8], [-1, 1, -1.6], [1, 1, -1.6], [2.6, 1, -.8], [2.2, 1, .8]].map(p => [X(p[0]), p[1], Z(p[2])]);
  return lin(-2.4, 2.4, n).map(x => [X(x), 1, Z(-.6)]);
}
