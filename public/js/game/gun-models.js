// 총 8종 × 5단계의 모양과 드는 자세 — 손잡이 = 원점, 총구 방향 = +Z (voxel.js의 buildGun과 같은 약속)
// 뒤따르는 카메라는 총의 뒤쪽을 보므로, 종류를 알리는 부품은 총열 둘레로 넓거나 위로 솟게 둬요
//  2 나팔 총구 / 3 돌림 총열 묶음 / 4 눈송이 바퀴 / 5 조준경과 긴 총열 / 6 번개 깃과 집게 / 7 포신 묶음 / 8 겹친 별
// 단계가 오르면 그 부품이 커지고 늘어나요. 황금 총은 몸통 색이 바뀌고 총구 옆에 날개가 펼쳐져요
import { PAL, TRIM_AQUA, HOLD, createBuilder, buildGun, holdOf } from './voxel.js';
import { gunOf, cleanStep } from './guns.js';

const DEG = Math.PI / 180, SIZE = 1.25, Y = 0.16; // Y = 총열 높이
const LOOKS = {
  2: { body: 0xe8663a, dark: PAL.brick, barrel: PAL.shade },
  3: { body: PAL.slate, dark: PAL.ink, barrel: PAL.stone },
  4: { body: PAL.milk, dark: PAL.windowBlue, barrel: PAL.glass },
  5: { body: PAL.mint, dark: PAL.jade, barrel: PAL.ivory },
  6: { body: 0xa98fdc, dark: 0x6b4b99, barrel: PAL.ivory },
  7: { body: PAL.red, dark: PAL.slate, barrel: PAL.stone },
  8: { body: PAL.ivory, barrel: PAL.milk },
};
const GOLD = { body: PAL.gold, dark: PAL.amber, barrel: PAL.milk };
const sides = [-1, 1];
// 옆으로 눕힌 통 (z = 뒤 끝, len = 길이)
const tube = (b, x, y, z, d, len, color) => b.plate(x, y, z + len / 2, d, color, 0, len);
// 총열 축을 가운데로 하는 네모 판 (roll = 축 둘레로 돌린 각)
const slab = (b, z, w, h, t, color, roll = 0, x = 0, y = Y) => b.box(x, y - h / 2, z, w, h, t, color, 0, 0, roll);
const around = (n, from, fn) => { for (let i = 0; i < n; i++) { const a = from + (i / n) * Math.PI * 2; fn(Math.cos(a), Math.sin(a), a, i); } };
// 불이 나오는 끝 — 주황 테, 노란 안, 붉은 속
function mouth(b, z, w) {
  slab(b, z, w, w, 0.07, 'amber');
  slab(b, z + 0.04, w * 0.7, w * 0.7, 0.05, 'gold');
  slab(b, z + 0.06, w * 0.4, w * 0.4, 0.05, 'red');
  return z + 0.085;
}
const leftGrip = (b) => b.box(0.37, 0, 0.14, 0.5, 0.08, 0.08, 'umber'); // 몸 앞을 지나는 왼손 손잡이

// 그리는 함수마다 총구의 z를 돌려줘요
const SHAPES = {
  // 화염 산탄포: 짧고 뚱뚱한 나팔. 2 앞손잡이 3 등에 꽂은 탄 4 불꽃 깃 5 용 볏
  2(b, s, c) {
    b.box(0, 0.05, 0.03, 0.24, 0.22, 0.34, c.body);
    b.box(0, 0.02, -0.16, 0.13, 0.17, 0.12, 'oak');
    slab(b, 0.29, 0.19, 0.19, 0.24, c.barrel);
    const z = 0.38 + s * 0.025, w = 0.29 + s * 0.045;
    slab(b, z, w * 0.74, w * 0.74, 0.1, c.dark);
    slab(b, z + 0.09, w, w, 0.1, c.body);
    slab(b, z + 0.15, w * 1.14, w * 1.14, 0.05, 'amber');
    slab(b, z + 0.17, w * 0.8, w * 0.8, 0.05, 'umber');
    slab(b, z + 0.185, w * 0.42, w * 0.42, 0.05, 'red');
    if (s > 1) { b.box(0, -0.02, 0.28, 0.25, 0.1, 0.16, 'oak'); leftGrip(b); }
    if (s > 2) for (let i = 0; i < 3; i++) { b.box(0, 0.27, -0.08 + i * 0.1, 0.16, 0.1, 0.07, 'red'); b.box(0, 0.37, -0.08 + i * 0.1, 0.16, 0.035, 0.07, 'gold'); }
    if (s > 3) for (const k of sides) for (const up of sides) { slab(b, z + 0.06, 0.2, 0.15, 0.06, 'amber', k * up * 45 * DEG, k * w * 0.56, Y + up * w * 0.56); slab(b, z + 0.06, 0.16, 0.08, 0.05, 'gold', k * up * 45 * DEG, k * w * 0.68, Y + up * w * 0.68); }
    if (s > 4) { b.box(0, 0.27, 0.27, 0.12, 0.2, 0.12, 'amber'); b.box(0, 0.47, 0.25, 0.08, 0.12, 0.08, 'gold'); for (const k of sides) b.box(k * 0.13, 0.27, 0.27, 0.08, 0.16, 0.08, 'red', 0, 0, -k * 20 * DEG); }
    return z + 0.21;
  },
  // 기관총: 돌림 총열 3→8개. 2 옆 탄통 3 위 탄창 4 탄창 둘 5 굴뚝과 금테
  3(b, s, c) {
    const n = [3, 4, 5, 6, 8][s - 1], r = [0.06, 0.075, 0.09, 0.105, 0.135][s - 1], d = s > 4 ? 0.09 : 0.085, len = 0.34 + s * 0.045, z = 0.22;
    b.box(0, 0.04, 0.03, 0.24, 0.24, 0.3, c.body);
    b.box(0, 0.08, -0.14, 0.15, 0.15, 0.06, c.dark); b.box(0, 0.115, -0.17, 0.08, 0.08, 0.04, 'gold');
    tube(b, 0, Y, 0.17, r * 2 + 0.16, 0.08, c.dark);
    around(n, Math.PI / 2, (x, y) => tube(b, x * r, Y + y * r, z, d, len, c.barrel));
    tube(b, 0, Y, z + len * 0.5, r * 2 + 0.14, 0.05, 'gold');
    tube(b, 0, Y, z + len - 0.07, r * 2 + 0.13, 0.06, c.dark);
    tube(b, 0, Y, z + len - 0.01, r * 2 + 0.06, 0.03, 'amber');
    leftGrip(b);
    if (s > 1) b.box(-0.19, 0.02, 0.05, 0.14, 0.2, 0.2, 'oak');
    if (s > 2) { const two = s > 3; for (const k of two ? sides : [0]) { tube(b, k * 0.1, 0.38, -0.03, 0.2, 0.2, 'red'); tube(b, k * 0.1, 0.38, -0.045, 0.11, 0.23, 'gold'); } }
    if (s > 4) { b.box(0, 0.28, 0.24, 0.1, 0.34, 0.08, c.dark); b.box(0, 0.6, 0.24, 0.15, 0.06, 0.12, 'amber'); tube(b, 0, Y, z + len * 0.76, r * 2 + 0.16, 0.04, 'gold'); }
    return z + len + 0.03;
  },
  // 얼음총: 등에 솟은 얼음 결정 + 총열 둘레의 눈송이. 단계마다 결정이 하나씩, 눈송이 가지가 자라요
  4(b, s, c) {
    b.box(0, 0.05, 0.02, 0.2, 0.2, 0.32, c.body);
    b.box(0, 0.03, 0.02, 0.22, 0.06, 0.28, c.dark);
    slab(b, 0.34, 0.13, 0.13, 0.36 + s * 0.05, c.barrel);
    const ice = ['windowBlue', 'glass', TRIM_AQUA], tall = 0.1 + s * 0.022;
    for (const [x, z, k] of [[0, 0.02, 1.25], [-0.09, -0.08, 0.85], [0.09, -0.08, 0.85], [-0.08, 0.13, 1], [0.08, 0.13, 1]].slice(0, s)) {
      b.box(x, 0.24, z, 0.1, tall * k, 0.1, ice[1], Math.PI / 4);
      b.round(x, 0.24 + tall * k, z, 0.1, 0.08, 'milk', 'pyramid');
    }
    const w = 0.34 + s * 0.075, z = 0.36 + s * 0.025; // 눈송이: 세 가닥이 60도로 겹쳐요
    for (let i = 0; i < 3; i++) slab(b, z + i * 0.002, 0.065, w, 0.05, i ? TRIM_AQUA : 'milk', i * 60 * DEG);
    if (s > 2) around(6, Math.PI / 2, (x, y, a) => slab(b, z, 0.05, 0.17, 0.045, 'milk', a, x * w * 0.36, Y + y * w * 0.36));
    if (s > 3) around(6, Math.PI / 2, (x, y, a) => slab(b, z, 0.1, 0.1, 0.07, ice[0], a + Math.PI / 4, x * w * 0.5, Y + y * w * 0.5)); // 가지 끝의 마름모
    if (s > 4) around(6, 0, (x, y, a) => slab(b, z, 0.06, w * 0.44, 0.045, 'milk', a, x * w * 0.37, Y + y * w * 0.37)); // 가지를 잇는 육각 테
    const end = 0.5 + s * 0.05;
    slab(b, end + 0.04, 0.2, 0.2, 0.08, c.dark); slab(b, end + 0.09, 0.14, 0.14, 0.05, TRIM_AQUA); slab(b, end + 0.11, 0.08, 0.08, 0.05, 'milk');
    return end + 0.14;
  },
  // 관통 저격총: 가장 길어요. 2 총구 마개 3 양옆 레일 4 꼬리 날개 5 둘째 조준경과 빛나는 레일
  5(b, s, c) {
    const end = 0.78 + s * 0.07, d = 0.13 + s * 0.022;
    b.box(0, 0.05, 0.04, 0.17, 0.2, 0.42, c.body);
    b.box(0, 0.0, -0.24, 0.1, 0.18, 0.18, 'oak');
    b.box(0, 0.06, -0.32, 0.12, 0.16, 0.04, c.dark);
    slab(b, (0.24 + end) / 2, 0.09, 0.09, end - 0.24, c.barrel);
    b.box(0, 0.24, 0.05, 0.06, 0.08, 0.1, c.dark); // 조준경 받침
    const scope = (x, y, k) => { tube(b, x, y, -0.09, d * k, 0.28, c.dark); tube(b, x, y, -0.105, d * k * 0.72, 0.31, TRIM_AQUA); tube(b, x, y, 0.15, d * k * 1.2, 0.05, 'gold'); };
    scope(0, 0.3 + d / 2, 1);
    leftGrip(b);
    if (s > 1) { slab(b, end - 0.08, 0.26, 0.15, 0.06, c.dark); slab(b, end + 0.01, 0.26, 0.15, 0.05, c.dark); b.box(-0.13, 0.04, 0.06, 0.09, 0.13, 0.16, 'gold'); }
    if (s > 2) for (const k of sides) slab(b, 0.47, 0.06, 0.16, 0.5, c.body, 0, k * 0.13);
    if (s > 3) for (const k of sides) for (const up of sides) slab(b, 0.3, 0.26, 0.05, 0.14, up > 0 ? 'gold' : c.dark, k * up * 35 * DEG, k * 0.24, Y + up * 0.12);
    if (s > 4) { scope(-0.15, 0.4, 0.62); for (const k of sides) slab(b, 0.56, 0.06, 0.06, 0.56, TRIM_AQUA, 0, k * 0.13, Y + 0.11); }
    return mouth(b, end + 0.05, 0.13 + s * 0.012);
  },
  // 번개총: 몸통 위에 세운 번개 깃, 총구에는 전기 구슬을 쥔 집게 2→4개
  6(b, s, c) {
    b.box(0, 0.05, 0.02, 0.22, 0.21, 0.3, c.body);
    b.box(0, 0.09, -0.15, 0.13, 0.13, 0.05, c.dark);
    const z = 0.3 + s * 0.03, r = 0.12 + s * 0.022, k = 0.85 + s * 0.1;
    slab(b, 0.25, 0.14, 0.14, 0.2, c.barrel);
    for (let i = 0; i < Math.min(3, 1 + (s >> 1)); i++) slab(b, 0.21 + i * 0.07, 0.24 + s * 0.02, 0.24 + s * 0.02, 0.035, 'gold', i % 2 ? 0 : 45 * DEG); // 감은 줄
    // 번개 깃: 어긋난 네모 셋 — 뒤에서 보면 번개 모양이에요
    for (const [x, y, w, h] of [[0.05, 0.2, 0.11, 0.13], [0, 0.13, 0.22, 0.08], [-0.05, 0, 0.11, 0.14]]) b.box(-x * k, 0.25 + y * k, 0.03, w * k, h * k, 0.07, 'gold');
    if (s > 2) for (const q of sides) b.box(q * 0.15, 0.14, 0.02, 0.06, 0.16 + s * 0.03, 0.06, TRIM_AQUA, 0, 0, -q * 30 * DEG);
    slab(b, z + 0.07, 0.2, 0.2, 0.08, c.dark);
    around(s > 3 ? 4 : s > 1 ? 3 : 2, s > 3 ? Math.PI / 4 : s > 1 ? Math.PI / 2 : 0, (x, y) => {
      b.beam(x * 0.07, Y + y * 0.07, z + 0.08, x * r * 1.35, Y + y * r * 1.35, z + 0.2, 0.05, c.dark);
      b.beam(x * r * 1.35, Y + y * r * 1.35, z + 0.19, x * r, Y + y * r, z + 0.32, 0.05, 'gold');
    });
    const orb = 0.09 + s * 0.015;
    slab(b, z + 0.24, orb, orb, orb, 'milk', 45 * DEG); slab(b, z + 0.24, orb * 1.1, orb * 1.1, orb * 0.7, TRIM_AQUA);
    if (s > 4) around(8, Math.PI / 8, (x, y, a) => slab(b, z + 0.13, 0.06, 0.21, 0.05, 'gold', a, x * 0.3, Y + y * 0.3));
    return z + 0.34;
  },
  // 로켓포: 뒤가 열린 포신 1→4개. 2 꼬리 날개 3 포신 둘 4 셋 5 넷과 방패판
  7(b, s, c) {
    const at = s < 3 ? [[0, 0]] : s === 3 ? [[-0.12, 0], [0.12, 0]] : s === 4 ? [[-0.12, -0.02], [0.12, -0.02], [0, 0.19]] : [[-0.125, -0.02], [0.125, -0.02], [-0.125, 0.23], [0.125, 0.23]];
    const d = s === 1 ? 0.27 : s === 2 ? 0.31 : 0.235, end = 0.5 + s * 0.04, y0 = Y + 0.05, back = -0.2;
    b.box(0, 0.02, 0.05, 0.18, 0.1, 0.28, c.dark);
    for (const [x, y] of at) {
      tube(b, x, y0 + y, back, d, end - back, c.body);
      tube(b, x, y0 + y, back - 0.03, d * 1.1, 0.06, c.barrel); // 뒤 분사구 — 안에 불씨가 보여요
      tube(b, x, y0 + y, back - 0.04, d * 0.66, 0.05, 'amber');
      tube(b, x, y0 + y, end - 0.03, d * 1.12, 0.07, c.dark);
      tube(b, x, y0 + y, end, d * 0.74, 0.1, 'milk'); // 꽂힌 로켓의 머리
      tube(b, x, y0 + y, end + 0.08, d * 0.42, 0.08, 'red');
    }
    leftGrip(b);
    if (s > 1) for (const k of sides) for (const up of sides) if (s < 4) slab(b, back + 0.09, 0.05, 0.16, 0.16, 'gold', -k * up * 45 * DEG, k * (s < 3 ? 0.15 : 0.2), y0 + up * (s < 3 ? 0.15 : 0.13));
    if (s > 2) b.box(0, y0 - 0.1, 0.24, 0.5, 0.05, 0.16, 'gold'); // 묶는 띠
    if (s > 3) b.box(0, y0 + 0.3 + (s - 4) * 0.05, 0.12, 0.09, 0.09, 0.3, 'gold');
    if (s > 4) { slab(b, 0.38, 0.62, 0.56, 0.05, c.dark, 0, 0, y0 + 0.1); for (const k of sides) b.box(k * 0.27, y0 + 0.34, 0.38, 0.09, 0.15, 0.07, 'gold', 0, 0, -k * 25 * DEG); }
    return end + 0.16;
  },
  // 별빛포: 포신을 감싼 여덟 모 별. 2 둘째 별 3 날개 4 빛 고리 5 떠 있는 작은 별과 왕관
  8(b, s, c) {
    const star = (z, w, t, a, color, x = 0, y = Y) => { slab(b, z, w, w, t, color, a, x, y); slab(b, z, w, w, t * 0.98, color, a + 45 * DEG, x, y); };
    b.box(0, 0.04, 0.0, 0.2, 0.22, 0.28, c.body);
    b.box(0, 0.08, -0.15, 0.14, 0.14, 0.05, 'gold');
    slab(b, 0.42, 0.15, 0.15, 0.6, c.barrel);
    const w = 0.32 + s * 0.045;
    star(0.34, w, 0.05, 0, 'gold'); star(0.325, w * 0.72, 0.05, 22.5 * DEG, 'milk');
    b.box(0, 0.26, 0.02, 0.1, 0.1 + s * 0.02, 0.1, TRIM_AQUA, Math.PI / 4); b.round(0, 0.36 + s * 0.02, 0.02, 0.1, 0.09, 'milk', 'pyramid');
    leftGrip(b);
    if (s > 1) { star(0.37, w * 1.14, 0.05, 22.5 * DEG, TRIM_AQUA); star(0.4, w * 0.74, 0.05, 0, 'gold'); }
    if (s > 2) for (const k of sides) for (let i = 0; i < 2; i++) slab(b, 0.4 + i * 0.04, 0.3 - i * 0.07, 0.09, 0.05, 'milk', k * (38 - i * 34) * DEG, k * (w * 0.5 + 0.13 - i * 0.02), Y + 0.15 - i * 0.14);
    if (s > 3) around(8, Math.PI / 8, (x, y, a) => slab(b, 0.62, 0.06, 0.24, 0.05, 'gold', a, x * 0.3, Y + y * 0.3));
    if (s > 4) { for (const k of [-1, 0, 1]) b.box(k * 0.13, Y + w * 0.5, 0.34, 0.07, k ? 0.17 : 0.26, 0.07, 'gold'); for (const k of sides) star(0.5, 0.11, 0.05, 0, 'gold', k * 0.46, Y - 0.06); }
    const end = 0.74;
    slab(b, end, 0.24, 0.24, 0.08, 'gold'); slab(b, end + 0.03, 0.17, 0.17, 0.07, 'milk'); slab(b, end + 0.05, 0.1, 0.1, 0.07, TRIM_AQUA, 45 * DEG);
    return end + 0.09;
  },
};
export function buildGunModel(id, step = 1, { golden = false } = {}) {
  const gun = gunOf(id).id, s = cleanStep(step);
  if (gun === 1) return buildGun(s, { golden }); // 첫 총은 예전 모습 그대로
  const b = createBuilder(), c = golden ? GOLD : LOOKS[gun];
  b.push(0, 0, 0, 0, SIZE);
  b.box(0, -0.13, -0.02, 0.1, 0.22, 0.13, golden ? PAL.oak : 'umber', 0, 10 * DEG); // 손잡이
  const z = SHAPES[gun](b, s, c);
  if (golden) for (const k of sides) slab(b, z - 0.2, 0.2, 0.06, 0.12, 'milk', k * 28 * DEG, k * (gun === 2 || gun === 7 ? 0.3 : 0.24), Y + 0.02);
  return b.finish({ kind: 'gun', muzzle: { x: 0, y: Y * SIZE, z: z * SIZE }, shadow: null });
}

// 드는 자세: 한 손 총은 3번째, 두 손 총은 4·5번째 불꽃총의 자세를 물려받고 폭·무게만 달라요 (뜻은 voxel.js의 HOLD)
const HOLDS = {
  2: { ...HOLD.gun4, out: [-0.13, 0.14], recoil: [0.09, 0.17, 0.14], view: [0.8, -0.72, 1.7] },
  3: { ...HOLD.gun4, out: [-0.12, 0.12], recoil: [0.04, 0.035, 0.03], view: [0.82, -0.74, 1.75] }, // 쉬지 않고 쏘니 조금만 들썩여요
  4: { ...HOLD.gun3, out: [-0.11, 0.11], recoil: [0.06, 0.1, 0.1], view: [0.8, -0.72, 1.7] },
  5: { ...HOLD.gun4, out: [-0.12, 0.14], recoil: [0.11, 0.12, 0.14], view: [0.78, -0.7, 1.75] },
  6: { ...HOLD.gun3, out: [-0.22, 0.1], recoil: [0.06, 0.12, 0.1], view: [0.8, -0.74, 1.7] },
  7: { ...HOLD.gun5, out: [-0.27, 0.15], recoil: [0.1, 0.12, 0.12], view: [0.9, -0.86, 1.95] },
  8: { ...HOLD.gun5, out: [-0.16, 0.13], recoil: [0.1, 0.1, 0.1], view: [0.9, -0.86, 2] },
};
// voxel.js의 holdPose·holdView에 그대로 넣어 써요
export const holdOfGun = (id, step = 1) => HOLDS[gunOf(id).id] || holdOf('gun', cleanStep(step));
