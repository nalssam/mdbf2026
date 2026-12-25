// BlockQuest 지형 저장소 + 청크 메셔 + 블록 무늬 — 순수 수학 (GPU/엔진 호출 없음, node에서 테스트 가능)
// · 블록은 고정 크기 3D 격자(Uint8Array)에 타입 id로 저장 → 문자열 키 없이 O(1) 조회
// · 메셔는 "보이는 면만" 내보낸다. 정점색 = 밝기(블록별 명암 × 모서리 음영 × 햇빛 그늘), 색은 무늬 판이 맡는다
// · 무늬는 16×16칸짜리 작은 판을 코드로 직접 그린 것 — 그림 파일을 쓰지 않는다

export function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }

// ---------- 블록 무늬 (재료의 성격은 색이 아니라 무늬로도 드러난다) ----------
export const TILE = 16; // 한 면의 칸 수
export const TONE_MAX = 1.25; // 정점색 255 = 밝기 1.25배

function hash2(x, y, s) {
  let h = Math.imul(x + 101, 374761393) ^ Math.imul(y + 57, 668265263) ^ Math.imul(s + 13, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const wrap = (v) => ((v % TILE) + TILE) % TILE;
const pickOf = (r, list) => list[Math.min(list.length - 1, Math.floor(r * list.length))];
// 옆 칸과 이어지는 돌조각 무늬: 가장 가까운 씨앗 번호와 "틈까지의 거리"
function stones(n, s, sx = 1, sy = 1) {
  const pts = [];
  for (let i = 0; i < n * n; i++) {
    const gx = i % n, gy = Math.floor(i / n), c = TILE / n;
    pts.push([(gx + 0.2 + hash2(i, 1, s) * 0.6) * c, (gy + 0.2 + hash2(i, 2, s) * 0.6) * c]);
  }
  return (x, y) => {
    let a = 99, b = 99, id = 0;
    pts.forEach(([px, py], i) => {
      let dx = Math.abs(x + 0.5 - px), dy = Math.abs(y + 0.5 - py);
      dx = Math.min(dx, TILE - dx) * sx; dy = Math.min(dy, TILE - dy) * sy;
      const d = Math.hypot(dx, dy);
      if (d < a) { b = a; a = d; id = i; } else if (d < b) b = d;
    });
    return { id, gap: b - a };
  };
}
// 가장자리 이음매: 위·왼쪽은 살짝 밝고 아래·오른쪽은 살짝 어둡다 (블록 하나하나가 읽힌다)
const bevel = (x, y, k = 1) => (x === 0 || y === TILE - 1 ? 1 + 0.06 * k : 1) * (x === TILE - 1 || y === 0 ? 1 - 0.13 * k : 1);
const rim = (x, y, k = 1) => (x === 0 || y === 0 || x === TILE - 1 || y === TILE - 1 ? 1 - 0.07 * k : 1);
// 부드러운 얼룩 (2칸 덩어리)
const mottle = (x, y, s, amp) => 1 + (pickOf(hash2(x >> 1, y >> 1, s), [-1, 0, 0, 1]) + (hash2(x, y, s + 9) - 0.5) * 0.7) * amp;

// 무늬 이름 → (x, y, 바탕색, 변형 번호) → [밝기, 색(생략하면 바탕색)] · y=0이 아래쪽
const PAINT = {
  plain: (x, y) => [bevel(x, y, 0.8)],
  flat: () => [1],
  soil: (x, y, v) => [mottle(x, y, 3 + v, 0.07) * bevel(x, y, 0.7) * (hash2(x, y, 40 + v) < 0.05 ? 1.16 : 1)],
  // 풀: 짧은 잎 가닥이 모인 덩어리
  turf: (x, y, v) => {
    const r = hash2(x, y >> 1, 21 + v), blade = hash2(x, y, 25 + v) < 0.07;
    return [(r < 0.2 ? 0.93 : r > 0.82 ? 1.06 : 1) * rim(x, y, 0.8) * (blade ? 1.1 : 1), null];
  },
  // 흙 옆면 위로 늘어진 풀 — 길이가 들쭉날쭉하다
  turfSide: (x, y, v, d) => {
    const hang = 3 + Math.floor(hash2(x >> 1, 0, 31) * 3.2) + (hash2(x, 0, 33) < 0.3 ? 1 : 0);
    const down = TILE - 1 - y;
    if (down < hang) return [(down === 0 ? 1.08 : hash2(x, y, 35) < 0.3 ? 0.92 : 1), d.top];
    if (down === hang) return [0.72];
    return PAINT.soil(x, y, 0);
  },
  // 모래: 바람이 만든 물결
  dune: (x, y, v) => {
    const w = (y + Math.round(Math.sin((x / TILE) * Math.PI * 2) * 1.6) + v * 3 + 32) % 8;
    return [(w === 0 ? 0.93 : w === 1 ? 1.05 : 1) * rim(x, y, 0.5) * (hash2(x, y, 51 + v) < 0.04 ? 0.9 : 1)];
  },
  sandSide: (x, y, v) => [mottle(x, y, 55, 0.035) * (y % 5 === 2 ? 0.95 : 1) * bevel(x, y, 0.7)],
  // 사암: 두께가 다른 지층 띠
  strata: (x, y) => {
    const wob = Math.round(Math.sin((x / TILE) * Math.PI * 2 + 1) * 0.7), k = wrap(y + wob);
    const band = k < 3 ? 0.9 : k < 4 ? 0.76 : k < 9 ? 1.03 : k < 11 ? 0.92 : k < 12 ? 0.8 : 1.01;
    return [band * bevel(x, y, 0.8) * (hash2(x, y, 61) < 0.06 ? 0.93 : 1)];
  },
  slab: (x, y, v) => [mottle(x, y, 65 + v, 0.03) * rim(x, y, 1.5)],
  // 눈: 매끈한 바탕에 푸른 그늘과 반짝이는 알갱이
  snow: (x, y, v) => {
    const r = hash2(x, y, 71 + v), soft = hash2(x >> 2, y >> 2, 73 + v);
    return [(soft < 0.3 ? 0.965 : 1) * (r < 0.03 ? 1.08 : r > 0.96 ? 0.92 : 1) * rim(x, y, 0.55)];
  },
  snowSide: (x, y) => [(y < 3 ? 0.9 : y < 6 && hash2(x >> 1, y, 75) < 0.5 ? 0.95 : 1) * bevel(x, y, 0.6)],
  // 자연석: 큰 돌 덩어리와 금
  rock: (() => { const f = stones(3, 81); return (x, y) => { const c = f(x, y); return [(c.gap < 0.9 ? 0.8 : 0.94 + hash2(c.id, 5, 82) * 0.13) * bevel(x, y, 0.6)]; }; })(),
  // 다듬은 돌길: 둥근 자갈
  cobble: (() => { const f = stones(4, 91); return (x, y) => { const c = f(x, y); return [c.gap < 1.1 ? 0.8 : 0.93 + hash2(c.id, 5, 92) * 0.14]; }; })(),
  // 화강암: 분홍·흰·검은 알갱이
  granite: (x, y, v, d) => {
    const r = hash2(x, y, 101), e = bevel(x, y, 0.8);
    if (r < 0.13) return [e, 0x7d5a4c];
    if (r < 0.27) return [e, 0xefd3c0];
    if (r < 0.33) return [e, 0xd98f78];
    return [e * mottle(x, y, 103, 0.03)];
  },
  // 현무암: 세로 기둥 다발(주상절리)
  columns: (x, y) => {
    const c = [0, 1, 1, 1, 1, 2, 3, 3, 3, 4, 5, 5, 5, 5, 5, 6][x], groove = c % 2 === 0 && x !== 5;
    const cut = (y + [0, 5, 0, 11, 0, 2, 0][c] + 32) % 13 === 0;
    if (x === 0 || x === 5 || x === 9 || x === 15) return [0.68];
    return [(cut ? 0.78 : 1) * (x === 1 || x === 6 || x === 10 ? 1.16 : groove ? 0.9 : 1) * (y === 0 ? 0.88 : 1)];
  },
  hexes: (() => { const f = stones(3, 111, 1, 1); return (x, y) => { const c = f(x, y); return [c.gap < 1.1 ? 0.74 : 0.94 + hash2(c.id, 5, 112) * 0.16]; }; })(),
  // 대리석: 비스듬한 회색 결
  marble: (x, y) => {
    const w = wrap(x + y + Math.round(Math.sin(y * 0.8) * 1.5)), u = wrap(x - y * 2 + 5);
    return [(w === 3 ? 0.9 : w === 4 || (u === 0 && hash2(x, y, 121) < 0.6) ? 0.955 : 1) * bevel(x, y, 0.75)];
  },
  // 테라코타: 손으로 빚은 가로 줄
  terracotta: (x, y) => {
    const k = y % 8;
    return [(k === 0 ? 0.76 : k === 7 ? 1.1 : k === 3 ? 0.95 : 1) * (x === 0 || x === TILE - 1 ? 0.93 : 1)];
  },
  // 벽돌: 네 줄 어긋 쌓기 + 밝은 줄눈
  brick: (x, y, v, d) => {
    const row = y >> 2, off = row % 2 ? 4 : 0, joint = y % 4 === 0 || wrap(x + off) % 8 === 0;
    if (joint) return [1, d.mortar || 0xc79a80];
    const b = Math.floor(wrap(x + off) / 8) + row * 2;
    return [(0.9 + hash2(b, 3, 131) * 0.24) * (y % 4 === 3 ? 1.1 : 1)];
  },
  // 판자: 세 장의 널 + 나뭇결 + 못
  plank: (x, y) => {
    const k = Math.min(2, Math.floor(y / 5.34)), yy = y - Math.round(k * 5.34), seam = yy === 0;
    const cut = x === [4, 11, 7][k];
    if (seam) return [0.68];
    if (cut) return [0.8];
    if ((x === [5, 12, 8][k] || x === [3, 10, 6][k]) && yy === 3) return [0.62];
    return [[0.96, 1.06, 1][k] * (hash2(x >> 2, y, 141) < 0.25 ? 0.92 : 1)];
  },
  bark: (x, y) => {
    const g = hash2(x, (y + (hash2(x, 0, 150) * 16 | 0)) >> 2, 151);
    return [(x % 4 === 0 ? 0.74 : g < 0.25 ? 0.86 : g > 0.8 ? 1.14 : 1)];
  },
  rings: (x, y, v, d) => {
    const r = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) | 0;
    if (r >= 7) return [0.95, d.color];
    return [r === 5 || r === 3 ? 0.84 : r === 0 ? 0.8 : 1.02];
  },
  // 잎: 뭉친 잎 + 깊은 틈
  leaves: (() => { const f = stones(4, 161); return (x, y, v) => {
    const c = f(wrap(x + v * 5), y), r = hash2(x, y, 163 + v);
    if (c.gap < 1 && r < 0.62) return [0.7];
    return [0.88 + hash2(c.id, 7, 165) * 0.2 + (r > 0.88 ? 0.16 : 0)];
  }; })(),
  // 솔잎 옆면: 위쪽에 얹힌 눈이 들쭉날쭉 흘러내린다
  pineSide: (x, y) => {
    const hang = 3 + Math.floor(hash2(x >> 1, 0, 168) * 4);
    return TILE - 1 - y < hang ? [y === TILE - 1 ? 1 : 0.95, 0xf2faff] : PAINT.leaves(x, y, 0);
  },
  blossom: (x, y, v, d) => {
    const base = PAINT.leaves(x, y, v)[0], r = hash2(x >> 1, y >> 1, 171 + v);
    return r > 0.86 ? [1, 0xfff0f4] : [base < 0.75 ? 0.84 : base];
  },
  crate: (x, y, v, d) => {
    const e = Math.min(x, y, TILE - 1 - x, TILE - 1 - y);
    if (e < 2) return [e === 0 ? 0.8 : 1.05, 0x9a5f31];
    if (e === 2) return [0.66];
    if (Math.abs(x - y) <= 1) return [x === y ? 1.04 : 0.86, 0xb87338];
    return [y % 4 === 0 ? 0.86 : 1];
  },
  // 얼음: 밝은 테두리와 비스듬한 빛줄기
  ice: (x, y) => {
    const w = wrap(x - y), e = Math.min(x, y, TILE - 1 - x, TILE - 1 - y);
    return [e === 0 ? 1.12 : w === 3 || w === 4 ? 1.22 : w === 6 ? 1.12 : w > 11 ? 0.94 : 1];
  },
  pane: (x, y) => {
    const e = Math.min(x, y, TILE - 1 - x, TILE - 1 - y), w = x - y;
    if (e === 0) return [0.62];
    if (x === 7 || x === 8 || y === 7 || y === 8) return [0.7];
    return [w === 2 || w === 3 || w === -6 ? 1.42 : 1 + y * 0.012];
  },
  // 금: 반듯하게 깎은 면과 밝은 반사
  ingot: (x, y) => {
    const e = Math.min(x, y, TILE - 1 - x, TILE - 1 - y);
    if (e === 0) return [x === 0 || y === TILE - 1 ? 1.12 : 0.72];
    if (e === 1) return [x === 1 || y === TILE - 2 ? 1.2 : 0.84];
    const w = wrap(x + (TILE - y));
    if ((x === 4 && y === 11) || (x === 5 && y === 11) || (x === 4 && y === 10)) return [1, 0xfffbe2];
    return [w === 5 || w === 6 ? 1.2 : w === 10 ? 1.1 : 0.98];
  },
  // 광석: 어두운 돌 속에 박힌 보석 — 보석마다 모양이 다르다
  ore: (x, y, v, d) => {
    const spots = [[4.5, 11, 3.9], [11.5, 9, 3.4], [6.5, 4, 3.2], [13, 2.5, 2.2], [1, 6, 1.9], [12, 14.5, 1.9]];
    for (const [cx, cy, r] of spots) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, ax = Math.abs(dx), ay = Math.abs(dy);
      const in1 = d.gem === 'rhomb' ? ax + ay < r : d.gem === 'tall' ? ax < r * 0.55 && ay < r : d.gem === 'round' ? Math.hypot(dx, dy) < r * 0.95
        : d.gem === 'spike' ? ax < (r - dy) * 0.45 && dy > -r * 0.8 : Math.max(ax, ay) < r * 0.78;
      if (in1) return [dx + (-dy) < -r * 0.5 ? 1.34 : dx - dy > r * 0.5 ? 0.78 : 1.04];
    }
    return [(0.94 + hash2(x >> 1, y >> 1, 181) * 0.16) * bevel(x, y, 0.8), d.rock || 0x8d8678];
  },
  // 수정: 세로로 선 결정 면
  facets: (x, y) => {
    const k = [0, 0, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 4][x], tip = [10, 14, 7, 13, 9][k];
    if (x === 0 || x === 2 || x === 5 || x === 9 || x === 12) return [y > tip ? 0.86 : 1.26];
    return [(y > tip ? 0.84 : [1.02, 0.93, 1.08, 0.9, 1][k]) * (y === tip ? 1.25 : 1)];
  },
  shards: (() => { const f = stones(3, 191); return (x, y) => { const c = f(x, y), w = wrap(x - y + c.id * 3); return [c.gap < 0.8 ? 1.75 : w < 2 ? 1.5 : 0.86 + hash2(c.id, 5, 192) * 0.3]; }; })(),
  mossTop: (x, y) => PAINT.turf(x, y, 1),
  mossSide: (x, y, v, d) => {
    const hang = 4 + Math.floor(hash2(x >> 1, 0, 201) * 7);
    if (TILE - 1 - y < hang) return [hash2(x, y, 203) < 0.35 ? 0.86 : 1.02, d.top];
    return PAINT.rock(x, y);
  },
  // 폭탄: 빨간 몸 + 흰 띠 + 띠 위의 느낌표 두 개
  tnt: (x, y) => {
    if (y >= 5 && y <= 11) {
      if (y === 5 || y === 11) return [0.8, 0xffefcf];
      const bang = (x === 4 || x === 5 || x === 10 || x === 11) && y !== 7;
      return bang ? [1, 0x3a2430] : [1, 0xffefcf];
    }
    return [(x % 4 === 0 ? 0.76 : x % 4 === 1 ? 1.12 : 1)];
  },
  tntTop: (x, y) => {
    const r = Math.hypot(x - 7.5, y - 7.5);
    return r < 2.4 ? [1, 0x3a2430] : r < 5 ? [1, 0xc64937] : [rim(x, y, 1.5)];
  },
  // 물: 잔물결 (엔진이 천천히 흘려보낸다)
  wave: (x, y) => {
    const a = wrap(y + Math.round(Math.sin((x / TILE) * Math.PI * 2) * 1.5)), b = wrap(y * 2 + Math.round(Math.cos((x / TILE) * Math.PI * 4) * 2));
    return [a === 3 && x % 16 > 3 && x < 13 ? 1.14 : a === 11 && (x < 6 || x > 10) ? 1.1 : b === 1 ? 0.95 : 1];
  },
  lava: (() => { const f = stones(3, 211); return (x, y) => { const c = f(x, y); return c.gap < 1.1 ? [1, 0xffd35c] : c.gap < 2 ? [1, 0xff9a3c] : [0.88 + hash2(c.id, 5, 212) * 0.14]; }; })(),
  // 갈라진 틈으로 불빛이 새는 식은 용암
  ember: (() => { const f = stones(3, 211); return (x, y) => { const c = f(x, y); return c.gap < 0.75 ? [1, 0xffb347] : c.gap < 1.4 ? [1, 0xe8602c] : [0.86 + hash2(c.id, 5, 212) * 0.3]; }; })(),
  spring: (x, y, v, d) => {
    const e = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    return e > 7 ? [0.8] : (e | 0) % 3 === 1 ? [1, 0xfffaf0] : [1];
  },
  springSide: (x, y) => [y > 12 ? 1 : y % 4 < 2 ? 1.5 : 0.8, y > 12 ? 0xf497a8 : undefined],
  blades: (x, y) => {
    const dx = x - 7.5, dy = y - 7.5, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx) + r * 0.22;
    return r > 7.4 ? [0.86] : r < 1.6 ? [1, 0x4a5a63] : [Math.cos(a * 4) > 0 ? 1.08 : 0.66];
  },
  grate: (x, y) => [y % 4 === 1 ? 0.6 : bevel(x, y)],
  bedrock: (() => { const f = stones(4, 221, 0.8, 1.3); return (x, y) => { const c = f(x, y); return [c.gap < 0.9 ? 0.66 : 0.8 + hash2(c.id, 5, 222) * 0.5]; }; })(),
  // 세상 끝의 절벽: 옆으로 켜켜이 쌓인 바위
  cliff: (() => { const f = stones(3, 231, 0.55, 1.5); return (x, y) => { const c = f(x, y); return [c.gap < 0.9 ? 0.74 : 0.9 + hash2(c.id, 5, 232) * 0.18]; }; })(),
  // 지붕 기와: 겹친 비늘
  tiles: (x, y) => {
    const row = y >> 2, xx = wrap(x + (row % 2) * 2) % 4, yy = y % 4;
    return [yy === 0 ? (xx === 0 || xx === 3 ? 0.62 : 0.8) : xx === 0 ? 0.8 : yy === 3 ? 0.9 : 1.04 + (hash2(row, wrap(x + (row % 2) * 2) >> 2, 241) - 0.5) * 0.16];
  },
  lamp: (x, y, v, d) => {
    const e = Math.min(x, y, TILE - 1 - x, TILE - 1 - y);
    return e < 2 ? [e === 0 ? 0.7 : 1, 0x7a4a2a] : (x === 7 || x === 8) && e < 5 ? [1, 0x7a4a2a] : [1, e > 4 ? 0xfff6cf : 0xffdc7c];
  },
  // 선인장: 골이 진 줄기와 흰 가시
  cactus: (x, y) => {
    const k = x % 5;
    if (k === 2 && (y + (x > 7 ? 3 : 0)) % 5 === 1) return [1, 0xf6f2d2];
    return [k === 0 ? 0.7 : k === 1 ? 0.92 : k === 2 ? 1.12 : 1];
  },
  coral: (x, y) => { const r = hash2(x >> 1, y >> 1, 251); return [r < 0.2 ? 0.76 : r > 0.8 ? 1.18 : 1]; },
};

export const PATTERNS = Object.keys(PAINT);

// 작은 장식(부딪히지 않는 풀·꽃·돌멩이): 상자 몇 개. [x0,y0,z0,x1,y1,z1, 색] — 칸 가운데가 (0,·,0), 바닥 y=-0.5
export const DECOR = {
  tuft: [[-0.3, -0.5, -0.05, -0.2, 0.02, 0.05, 0x6aa85a], [-0.02, -0.5, 0.12, 0.08, 0.16, 0.22, 0x8cc460], [0.18, -0.5, -0.22, 0.28, -0.08, -0.12, 0x5d9a50]],
  flowerR: [[-0.04, -0.5, -0.04, 0.04, -0.02, 0.04, 0x4c8a42], [-0.15, -0.04, -0.15, 0.15, 0.14, 0.15, 0xe2524a], [-0.06, 0.14, -0.06, 0.06, 0.19, 0.06, 0xffe08a]],
  flowerY: [[-0.04, -0.5, -0.04, 0.04, -0.06, 0.04, 0x4c8a42], [-0.15, -0.08, -0.15, 0.15, 0.08, 0.15, 0xffd24d], [-0.06, 0.08, -0.06, 0.06, 0.13, 0.06, 0xc97a2e]],
  flowerW: [[-0.04, -0.5, -0.04, 0.04, -0.1, 0.04, 0x4c8a42], [-0.15, -0.12, -0.15, 0.15, 0.03, 0.15, 0xfffaf0], [-0.06, 0.03, -0.06, 0.06, 0.08, 0.06, 0xffcf59]],
  flowerP: [[-0.04, -0.5, -0.04, 0.04, 0.02, 0.04, 0x4c8a42], [-0.13, 0, -0.13, 0.13, 0.24, 0.13, 0xb58ae6]],
  mushroom: [[-0.07, -0.5, -0.07, 0.07, -0.22, 0.07, 0xfff0dc], [-0.2, -0.24, -0.2, 0.2, -0.06, 0.2, 0xd6483c], [-0.1, -0.06, -0.1, 0.1, 0, 0.1, 0xfff0dc]],
  pebble: [[-0.24, -0.5, -0.12, 0.06, -0.34, 0.16, 0xa9a08e], [0.1, -0.5, -0.24, 0.28, -0.4, -0.08, 0xc4bba8]],
  ash: [[-0.24, -0.5, -0.12, 0.06, -0.3, 0.16, 0x4a4550], [0.1, -0.5, -0.24, 0.28, -0.4, -0.08, 0x6d6470]],
  bush: [[-0.03, -0.5, -0.03, 0.03, -0.1, 0.03, 0x8a6238], [-0.26, -0.24, -0.02, 0.0, -0.18, 0.04, 0x9c7244], [0, -0.14, -0.03, 0.24, -0.08, 0.03, 0x9c7244], [-0.02, -0.12, -0.24, 0.04, -0.06, 0.02, 0x8a6238]],
  drift: [[-0.36, -0.5, -0.3, 0.3, -0.4, 0.28, 0xf4fbff], [-0.2, -0.4, -0.16, 0.14, -0.33, 0.14, 0xffffff]],
  shell: [[-0.14, -0.5, -0.1, 0.14, -0.4, 0.1, 0xffc6b0], [-0.08, -0.4, -0.06, 0.08, -0.34, 0.06, 0xfff0e4]],
  reed: [[-0.2, -0.5, 0, -0.14, 0.3, 0.06, 0x6f9c4a], [0.06, -0.5, -0.12, 0.12, 0.46, -0.06, 0x7fae52], [0.04, 0.2, -0.14, 0.14, 0.44, -0.04, 0x8a5a34], [0.2, -0.5, 0.14, 0.26, 0.12, 0.2, 0x6f9c4a]],
  gemlet: [[-0.1, -0.5, -0.1, 0.1, -0.05, 0.1, 0x9fd4ff], [0.12, -0.5, 0.02, 0.24, -0.26, 0.14, 0xcfeaff]],
};

// 모든 무늬를 한 번에 그린다 → { data(sRGB RGBA), layers, faceLayers: 타입 이름 → {side, top, bottom, variants} }
export function buildTiles(blockTypes) {
  const jobs = [], byKey = new Map();
  const layerOf = (paint, base, variant, def) => {
    const key = [paint, base, variant, def.top, def.gem, def.rock, def.mortar].join('|');
    if (!byKey.has(key)) { byKey.set(key, jobs.length); jobs.push([PAINT[paint] || PAINT.plain, base, variant, def]); }
    return byKey.get(key);
  };
  const faceLayers = {};
  for (const [name, def] of Object.entries(blockTypes)) {
    const tex = def.tex || {}, n = Math.max(1, tex.variants || 1);
    const topColor = def.top !== undefined ? def.top : def.color;
    const botColor = def.bottom !== undefined ? def.bottom : topColor;
    const side = [], top = [], bottom = [];
    for (let v = 0; v < n; v++) {
      side.push(layerOf(tex.side || 'plain', def.color, v, def));
      top.push(layerOf(tex.top || tex.side || 'plain', topColor, v, def));
      bottom.push(layerOf(tex.bottom || tex.top || tex.side || 'plain', botColor, v, def));
    }
    faceLayers[name] = { side, top, bottom };
  }
  const flats = {};
  for (const boxes of Object.values(DECOR)) for (const b of boxes) flats[b[6]] = layerOf('flat', b[6], 0, {});
  const data = new Uint8Array(jobs.length * TILE * TILE * 4);
  jobs.forEach(([fn, base, v, def], l) => {
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const [tone, alt] = fn(x, y, v, def), hex = alt === undefined || alt === null ? base : alt;
      const o = (l * TILE * TILE + y * TILE + x) * 4;
      data[o] = Math.min(255, ((hex >> 16) & 255) * tone); data[o + 1] = Math.min(255, ((hex >> 8) & 255) * tone); data[o + 2] = Math.min(255, (hex & 255) * tone); data[o + 3] = 255;
    }
  });
  return { data, layers: jobs.length, size: TILE, faceLayers, flats };
}

// ---------- 면 표: 법선 + 바깥에서 볼 때 반시계 방향 꼭짓점 4개 ----------
const FACES = [
  { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
  { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
  { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
  { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
  { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
  { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
];
// 꼭짓점별 모서리 음영 표본 위치(옆1, 옆2, 대각) — 면 바깥쪽 한 층에서 본다
for (const f of FACES) {
  const a = f.n.findIndex((c) => c !== 0);
  const others = [0, 1, 2].filter((k) => k !== a);
  f.ao = f.v.map((v) => {
    const s1 = [f.n[0], f.n[1], f.n[2]], s2 = [f.n[0], f.n[1], f.n[2]], co = [f.n[0], f.n[1], f.n[2]];
    const sb = v[others[0]] > 0 ? 1 : -1, sc = v[others[1]] > 0 ? 1 : -1;
    s1[others[0]] += sb; s2[others[1]] += sc; co[others[0]] += sb; co[others[1]] += sc;
    return [s1, s2, co];
  });
}
const AO_LEVELS = [0.5, 0.68, 0.85, 1.0]; // 모서리 음영 (0=가장 깊은 구석)
const LIQUID_DROP = 0.14; // 물·용암 윗면을 살짝 낮춘다
// 햇빛 그늘: 면 바깥 칸에서 해 쪽으로 한 칸씩 올라가며 가리는 블록을 찾는다 (청크를 만들 때 한 번만)
export const SUN_DIR = [-9, 16, -6];
const SHADE_STEPS = 11, SHADE_TONE = [0.6, 0.66, 0.74]; // 가까운 것에 가릴수록 짙다
const SHADE_PATH = [];
for (let k = 1; k <= SHADE_STEPS; k++) SHADE_PATH.push([Math.round((SUN_DIR[0] / SUN_DIR[1]) * k), k, Math.round((SUN_DIR[2] / SUN_DIR[1]) * k)]);
const SHADE_REACH = 7;

// 자라는 정점 버퍼 — 청크마다 다시 써서 배열을 새로 만들지 않는다
function newBuf(quads) {
  return {
    quads, count: 0, faces: 0,
    pos: new Float32Array(quads * 12), nor: new Int8Array(quads * 16), col: new Uint8Array(quads * 16), tile: new Uint8Array(quads * 16), flip: new Uint8Array(quads),
  };
}
function growBuf(b) {
  b.quads *= 2;
  for (const k of ['pos', 'nor', 'col', 'tile', 'flip']) { const a = new b[k].constructor(b[k].length * 2); a.set(b[k]); b[k] = a; }
}
function packBuf(b) {
  if (!b.count) return null;
  const v = b.count * 4, index = new (v > 65535 ? Uint32Array : Uint16Array)(b.count * 6);
  for (let q = 0, i = 0; q < b.count; q++) {
    const o = q * 4;
    // 대각선 뒤집기: 음영이 한쪽으로 쏠려 보이지 않게
    if (b.flip[q]) { index[i++] = o + 1; index[i++] = o + 2; index[i++] = o + 3; index[i++] = o + 1; index[i++] = o + 3; index[i++] = o; }
    else { index[i++] = o; index[i++] = o + 1; index[i++] = o + 2; index[i++] = o; index[i++] = o + 2; index[i++] = o + 3; }
  }
  return { position: b.pos.slice(0, v * 3), normal: b.nor.slice(0, v * 4), color: b.col.slice(0, v * 4), tile: b.tile.slice(0, v * 4), index, faces: b.faces, quads: b.count };
}

// oneMesh: 스스로 빛나는 면(용암·등불)도 같은 메시에 담고 tile.z=1로 표시한다 → 청크마다 그리기 1번
export function createVoxelStore({ R, yMin, yMax, chunk = 24, blockTypes, seed = 0, oneMesh = false }) {
  const NX = 2 * R + 1, NZ = NX, NY = yMax - yMin + 1;
  // 사방에 빈 칸을 한 겹 둘러 이웃을 볼 때 경계를 따지지 않는다
  const PZ = NZ + 2, PY = NY + 2, SX = PZ * PY, SZ = PY;
  const grid = new Uint8Array((NX + 2) * PZ * PY);
  const names = [undefined, ...Object.keys(blockTypes)];
  const idOf = {};
  names.forEach((nm, i) => { if (nm) idOf[nm] = i; });
  const nT = names.length;
  const occl = new Uint8Array(nT); // 이웃 면을 완전히 가리는 온전한 정육면체
  const solid = new Uint8Array(nT); // 물리 충돌
  const liquid = new Uint8Array(nT);
  const unlit = new Uint8Array(nT);
  const vary = new Float32Array(nT);
  const tiles = buildTiles(blockTypes);
  const faceLayer = names.map((nm) => { // [면 0~5][변형]
    if (!nm) return null;
    const f = tiles.faceLayers[nm];
    return [f.side, f.side, f.top, f.bottom, f.side, f.side];
  });
  const tracked = new Map(); // id → { list: [index], pos: Map(index → i) } (반짝이 광물 등 빠른 무작위 추첨용)
  for (let i = 1; i < nT; i++) {
    const def = blockTypes[names[i]];
    const isLiquid = !!(def.swim || def.hazard);
    liquid[i] = isLiquid ? 1 : 0;
    occl[i] = isLiquid ? 0 : 1;
    solid[i] = isLiquid ? 0 : 1;
    unlit[i] = def.unlit ? 1 : 0;
    vary[i] = def.vary === undefined ? 0.03 : def.vary;
    if (def.sparkle) tracked.set(i, { list: [], pos: new Map() });
  }

  const NCX = Math.ceil(NX / chunk), NCZ = Math.ceil(NZ / chunk);
  const colMax = new Int16Array(NX * NZ).fill(yMin - 1);
  const dirty = new Set(); // 바로 다시 만들 청크
  const later = new Set(); // 그늘만 달라질 수 있는 청크 — 엔진이 천천히 다시 만든다
  let size = 0;

  const inb = (x, y, z) => x >= -R && x <= R && z >= -R && z <= R && y >= yMin && y <= yMax;
  const idx = (x, y, z) => (x + R + 1) * SX + (z + R + 1) * SZ + (y - yMin + 1);
  function get(x, y, z) { return inb(x, y, z) ? grid[idx(x, y, z)] : 0; }
  const chunkAt = (ix, iz) => Math.floor(ix / chunk) * NCZ + Math.floor(iz / chunk);
  function markDirty(x, z) {
    // 모서리 음영이 대각 이웃까지 보므로 주변 1칸이 걸친 청크를 모두 표시
    const ax = Math.max(0, x + R - 1), bx = Math.min(NX - 1, x + R + 1), az = Math.max(0, z + R - 1), bz = Math.min(NZ - 1, z + R + 1);
    dirty.add(chunkAt(ax, az)); dirty.add(chunkAt(ax, bz)); dirty.add(chunkAt(bx, az)); dirty.add(chunkAt(bx, bz));
    const c = chunkAt(Math.min(NX - 1, x + R + SHADE_REACH), Math.min(NZ - 1, z + R + SHADE_REACH - 2)); // 그늘이 지는 쪽(+x,+z)
    if (!dirty.has(c)) later.add(c);
  }
  function set(x, y, z, id) {
    if (!inb(x, y, z)) return -1;
    const i = idx(x, y, z), prev = grid[i];
    if (prev === id) return prev;
    grid[i] = id;
    if (prev === 0) size++; else if (id === 0) size--;
    const tp = tracked.get(prev);
    if (tp) {
      const at = tp.pos.get(i), last = tp.list.pop();
      if (last !== i) { tp.list[at] = last; tp.pos.set(last, at); }
      tp.pos.delete(i);
    }
    const tn = tracked.get(id);
    if (tn) { tn.pos.set(i, tn.list.length); tn.list.push(i); }
    const ci = (x + R) * NZ + (z + R);
    if (id !== 0) { if (y > colMax[ci]) colMax[ci] = y; }
    else if (y === colMax[ci]) {
      let yy = y - 1, j = i - 1;
      while (yy >= yMin && grid[j] === 0) { yy--; j--; }
      colMax[ci] = yy;
    }
    markDirty(x, z);
    return prev;
  }
  // 그 칸 기둥에서 가장 높은 블록의 y (비어 있으면 fallback)
  function topY(x, z, fallback = 0) {
    if (x < -R || x > R || z < -R || z > R) return fallback;
    const v = colMax[(x + R) * NZ + (z + R)];
    return v < yMin ? fallback : v;
  }
  function decode(i) {
    const py = i % SZ, rest = (i - py) / SZ, pz = rest % PZ, px = (rest - pz) / PZ;
    return [px - 1 - R, py - 1 + yMin, pz - 1 - R];
  }
  function forEach(cb) {
    for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) {
      const top = colMax[(x + R) * NZ + (z + R)];
      for (let y = yMin, i = idx(x, yMin, z); y <= top; y++, i++) if (grid[i]) cb(x, y, z, grid[i]);
    }
  }
  function randomTracked(id, r01) {
    const t = tracked.get(id);
    if (!t || !t.list.length) return null;
    return decode(t.list[Math.min(t.list.length - 1, Math.floor(r01 * t.list.length))]);
  }

  // ---------- 장식 (블록이 아니다: 부딪히지 않고, 받치던 블록이 사라지거나 그 칸이 차면 그리지 않는다) ----------
  const decorKinds = Object.keys(DECOR);
  const decor = Array.from({ length: NCX * NCZ }, () => []);
  function addDecor(x, y, z, kind) {
    const k = decorKinds.indexOf(kind);
    if (k >= 0 && inb(x, y, z)) decor[chunkAt(x + R, z + R)].push([x, y, z, k]);
  }

  // 위치 해시로 정하는 블록별 명암 — 모든 기기에서 같다
  function hash3(x, y, z) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return (h ^ (h >>> 16)) >>> 0;
  }
  const TONES = [-1, -0.45, 0, 0.35, 0.8];
  // 넓은 얼룩: 8칸 간격의 부드러운 명암 → 넓은 들판이 한 가지 색으로 보이지 않는다
  const PN = Math.ceil(NX / 8) + 2;
  const patch = new Float32Array(PN * PN);
  for (let i = 0; i < patch.length; i++) patch[i] = (hash3(i % PN, 77, Math.floor(i / PN)) % 1000) / 1000 - 0.5;
  function broad(ix, iz) {
    const fx = ix / 8, fz = iz / 8, x0 = fx | 0, z0 = fz | 0, tx = fx - x0, tz = fz - z0, k = z0 * PN + x0;
    return (patch[k] * (1 - tx) + patch[k + 1] * tx) * (1 - tz) + (patch[k + PN] * (1 - tx) + patch[k + PN + 1] * tx) * tz;
  }

  const aoStep = FACES.map((F) => F.ao.map((s) => s.map((o) => o[0] * SX + o[2] * SZ + o[1])));
  const faceStep = FACES.map((F) => F.n[0] * SX + F.n[2] * SZ + F.n[1]);
  const shadeStep = SHADE_PATH.map(([dx, dy, dz]) => dx * SX + dz * SZ + dy);
  const bufs = [newBuf(4096), newBuf(256)]; // 0 = 빛 받는 면, 1 = 스스로 빛나는 면
  const ao = [3, 3, 3, 3];

  // 바깥 칸(i, 높이 y)에서 해가 가려지는 정도: 1 = 햇빛
  function sunTone(i, y, edge) {
    if (edge) return 1;
    for (let k = 0; k < SHADE_STEPS; k++) {
      if (y + k + 1 > yMax) return 1;
      if (occl[grid[i + shadeStep[k]]]) return SHADE_TONE[k < 3 ? 0 : k < 7 ? 1 : 2];
    }
    return 1;
  }

  // 한 청크의 보이는 면을 모아 정점 배열로 반환
  function meshChunk(ci) {
    const cx = Math.floor(ci / NCZ), cz = ci % NCZ;
    const x0 = cx * chunk - R, z0 = cz * chunk - R;
    const x1 = Math.min(R, x0 + chunk - 1), z1 = Math.min(R, z0 + chunk - 1);
    for (const b of bufs) { b.count = 0; b.faces = 0; }
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const top = colMax[(x + R) * NZ + (z + R)], edge = x < -R + SHADE_REACH || z < -R + SHADE_REACH;
      let wide = 9;
      for (let y = yMin, i = idx(x, yMin, z); y <= top; y++, i++) {
        const id = grid[i];
        if (!id) continue;
        let h = 0, tone = -1, lowTop = false, buf = null;
        const isLiq = liquid[id] === 1;
        for (let f = 0; f < 6; f++) {
          if (f === 3 && y === yMin) continue; // 세계 바닥 아랫면은 보이지 않는다
          const ni = i + faceStep[f], nb = grid[ni];
          if (nb !== 0 && (occl[nb] || nb === id)) continue;
          if (tone < 0) { // 드러난 면이 하나라도 있을 때만 계산한다
            h = hash3(x, y, z);
            if (wide === 9) wide = broad(x + R, z + R);
            tone = 1 + vary[id] * TONES[h % 5] + (vary[id] ? wide * 0.16 : 0);
            lowTop = isLiq && grid[i + 1] !== id;
            buf = bufs[oneMesh ? 0 : unlit[id]];
          }
          if (buf.count >= buf.quads) growBuf(buf);
          const F = FACES[f], layers = faceLayer[id][f], layer = layers.length > 1 ? layers[(h >>> 8) % layers.length] : layers[0];
          let t = tone, sum = 0;
          const st = aoStep[f];
          for (let v = 0; v < 4; v++) {
            const s = st[v], a1 = occl[grid[ni + s[0] - faceStep[f]]], a2 = occl[grid[ni + s[1] - faceStep[f]]], a3 = occl[grid[ni + s[2] - faceStep[f]]];
            ao[v] = a1 && a2 ? 0 : 3 - (a1 + a2 + a3); sum += ao[v];
          }
          if (!isLiq && (f === 1 || f === 2 || f === 5)) t *= sunTone(ni, y + F.n[1], edge);
          const q = buf.count++, p = q * 12, c = q * 16;
          buf.faces++;
          for (let v = 0; v < 4; v++) {
            const V = F.v[v], o = p + v * 3, u = c + v * 4;
            buf.pos[o] = x + V[0]; buf.pos[o + 1] = y + (lowTop && V[1] > 0 ? V[1] - LIQUID_DROP : V[1]); buf.pos[o + 2] = z + V[2];
            buf.nor[u] = F.n[0]; buf.nor[u + 1] = F.n[1]; buf.nor[u + 2] = F.n[2];
            // 물가는 오히려 밝다(얕은 물·물거품), 나머지는 구석이 어둡다
            const k = Math.min(255, t * (isLiq ? (f === 2 ? 1 + (3 - ao[v]) * 0.08 : 1) : AO_LEVELS[ao[v]]) * (255 / TONE_MAX));
            buf.col[u] = k; buf.col[u + 1] = k; buf.col[u + 2] = k; buf.col[u + 3] = 255;
            buf.tile[u] = layer; buf.tile[u + 1] = isLiq ? (f === 2 ? 1 : 2) : 0; buf.tile[u + 2] = unlit[id];
          }
          buf.flip[q] = sum < 12 && ao[0] + ao[2] < ao[1] + ao[3] ? 1 : 0;
        }
      }
    }
    const decorFrom = bufs[0].count; // 장식은 맨 뒤에 모아 둔다 → 멀리서는 앞부분만 그린다
    meshDecor(ci, bufs[0]);
    const lit = packBuf(bufs[0]);
    if (lit) lit.decorFrom = decorFrom;
    return { lit, unlit: packBuf(bufs[1]) };
  }
  function meshDecor(ci, buf) {
    for (const [x, y, z, k] of decor[ci]) {
      const i = idx(x, y, z);
      if (grid[i] !== 0 || !occl[grid[i - 1]]) continue;
      const h = hash3(x, y, z), ox = ((h & 15) - 7.5) * 0.022, oz = (((h >>> 4) & 15) - 7.5) * 0.022, s = 0.85 + ((h >>> 8) & 7) * 0.06, turn = (h >>> 11) & 1;
      const tone = (0.96 + ((h >>> 12) & 7) * 0.012) * sunTone(i, y, x < -R + SHADE_REACH || z < -R + SHADE_REACH);
      for (const b of DECOR[decorKinds[k]]) {
        const cx = (b[0] + b[3]) / 2, cy = (b[1] + b[4]) / 2, cz = (b[2] + b[5]) / 2, w = b[3] - b[0], hh = (b[4] - b[1]) * s, d = b[5] - b[2];
        const px = x + ox + (turn ? cz : cx) * s, pz = z + oz + (turn ? -cx : cz) * s, py = y - 0.5 + (cy + 0.5) * s, sw = (turn ? d : w) * s, sd = (turn ? w : d) * s;
        for (let f = 0; f < 6; f++) {
          if (f === 3) continue; // 아랫면은 보이지 않는다
          if (buf.count >= buf.quads) growBuf(buf);
          const F = FACES[f], q = buf.count++, p = q * 12, c = q * 16;
          for (let v = 0; v < 4; v++) {
            const V = F.v[v], o = p + v * 3, u = c + v * 4, kk = Math.min(255, tone * (V[1] < 0 && b[1] <= -0.5 ? 0.75 : 1) * (255 / TONE_MAX));
            buf.pos[o] = px + V[0] * sw; buf.pos[o + 1] = py + V[1] * hh; buf.pos[o + 2] = pz + V[2] * sd;
            buf.nor[u] = F.n[0]; buf.nor[u + 1] = F.n[1]; buf.nor[u + 2] = F.n[2];
            buf.col[u] = kk; buf.col[u + 1] = kk; buf.col[u + 2] = kk; buf.col[u + 3] = 255;
            buf.tile[u] = tiles.flats[b[6]]; buf.tile[u + 1] = 0; buf.tile[u + 2] = 0;
          }
          buf.flip[q] = 0;
        }
      }
    }
  }

  return {
    R, yMin, yMax, chunk, NCX, NCZ, chunkCount: NCX * NCZ, names, idOf, solid, occl, liquid, tiles,
    get, set, inb, topY, forEach, decode, randomTracked, meshChunk, dirty, later, addDecor,
    get size() { return size; },
    isSolid(x, y, z) { return solid[get(x, y, z)] === 1; },
    markAllDirty() { for (let i = 0; i < NCX * NCZ; i++) dirty.add(i); later.clear(); },
  };
}
