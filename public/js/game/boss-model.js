// BlockQuest 거대 보스 "쿵쿵 대왕" — 모양·관절·자세 (순수 수학, GPU 없이 검사할 수 있어요)
// · 배가 커다란 북이고 머리 위에 빛나는 왕관 보석(급소)이 있는 장난감 블록 괴물이에요. 1단위 = 1블록, 정면 = +Z
// · 몸통 아래에 머리·팔이, 머리 아래에 턱·왕관이 매달려요 (rigBoss). 자세는 숫자 묶음 하나로 정하고 부드럽게 따라가요
import { createBuilder, PAL, SETS } from './voxel.js';

// foot: 발 디딜 반폭, body: 몸에 닿는 반지름, chest: 겨누는 높이
export const BOSS_SIZE = { height: 10.3, width: 9.4, depth: 5.6, foot: 2.3, body: 2.9, chest: 4.4, scale: 1 };
export const GEM_SIZE = 1.05;
// 왕관 보석의 색 — 늘 켜져 있는 재질이라 밤에도 여기가 급소인 것이 보여요
export const GEM_COLOR = 0xff5c9e;
const HIDE = 0x7748a6, DARK = 0x553284, LIGHT = 0x9a73cb, GUM = 0xe5677d, CRACK = PAL.amber;
export const BOSS_COLORS = [HIDE, LIGHT, DARK, PAL.ivory, PAL.gold];

const PIVOT = {
  body: [0, 2.1, 0], head: [0, 5.7, 0.35], jaw: [0, 6.5, -0.2], crown: [0, 8.45, 0.2],
  armL: [-2.75, 5.35, 0], armR: [2.75, 5.35, 0], legL: [-1.25, 2.2, 0], legR: [1.25, 2.2, 0],
};
const PARENT = { head: 'body', armL: 'body', armR: 'body', jaw: 'head', crown: 'head' };

// stage 0 멀쩡함 → 1 금이 가고 뿔 하나가 부러짐 → 2 더 갈라지고 반창고를 붙임 (남은 체력을 멀리서도 알 수 있게)
export function buildBoss(stage = 0) {
  const st = Math.max(0, Math.min(2, stage | 0)), b = createBuilder();
  const part = (name, draw) => { b.beginJoint(name, ...PIVOT[name]); draw(); b.endJoint(); };

  for (const [s, name] of [[-1, 'legL'], [1, 'legR']]) part(name, () => {
    b.box(s * 1.25, 0.7, 0, 1.75, 1.7, 1.9, DARK);
    b.box(s * 1.3, 0, 0.35, 2.15, 0.95, 2.9, HIDE);
    b.box(s * 1.3, 0.9, 0.1, 1.95, 0.25, 2.2, LIGHT);
    for (const t of [-0.68, 0, 0.68]) b.box(s * 1.3 + t, 0, 1.85, 0.5, 0.5, 0.4, 'ivory');
  });

  part('body', () => {
    b.main().box(0, 1.75, 0, 5.1, 3.1, 3.7, HIDE);
    b.box(0, 4.6, -0.1, 5.7, 1.35, 3.5, HIDE);
    b.box(0, 5.8, -0.1, 4.1, 0.45, 2.8, DARK);
    b.box(0, 1.5, 0, 4.3, 0.45, 3.2, DARK);
    // 배 = 북: 나무 테 + 가죽 + 가운데 과녁, 둘레에 금 못
    b.plate(0, 3.35, 1.95, 3.9, 'oak', 0, 0.5);
    b.plate(0, 3.35, 2.1, 3.35, 'ivory', 0, 0.5);
    b.plate(0, 3.35, 2.15, 1.7, SETS.temperate.accent, 0, 0.5);
    b.plate(0, 3.35, 2.2, 0.85, 'ivory', 0, 0.5);
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; b.box(Math.sin(a) * 1.81, 3.35 + Math.cos(a) * 1.81 - 0.13, 2.2, 0.26, 0.26, 0.16, 'gold'); }
    // 어깨 블록 (장난감 블록처럼 동그란 단추가 있어요)
    for (const s of [-1, 1]) {
      b.box(s * 2.55, 5.5, -0.1, 1.7, 0.7, 2.3, 'slate');
      for (const z of [-0.65, 0.45]) b.round(s * 2.55, 6.15, z, 0.66, 0.24, 'windowBlue');
    }
    // 얼룩과 등 가시, 뭉툭한 꼬리
    b.box(-2.4, 2.6, 0.6, 0.4, 0.8, 0.9, LIGHT); b.box(2.42, 3.4, -0.5, 0.36, 0.9, 0.8, LIGHT); b.box(2.4, 2.1, 0.7, 0.4, 0.5, 0.7, DARK);
    b.box(-1.4, 4.0, -1.83, 1.0, 0.8, 0.2, LIGHT); b.box(-2.0, 3.5, -1.83, 0.6, 0.5, 0.2, LIGHT); b.box(1.5, 2.6, -1.83, 1.0, 0.8, 0.2, DARK); b.box(1.9, 4.9, -1.83, 0.9, 0.5, 0.2, DARK); b.box(-1.7, 2.0, -1.83, 0.6, 0.6, 0.2, DARK);
    for (let i = 0; i < 3; i++) { b.box(0, 2.3 + i * 1.3, -2.15, 1.0 - i * 0.1, 0.95, 0.8, 'ivory'); b.box(0, 2.75 + i * 1.3, -2.6, 0.5, 0.5, 0.5, 'stone'); }
    b.box(0, 1.6, -2.2, 1.3, 0.8, 1.1, DARK); b.box(0, 1.9, -2.9, 0.8, 0.6, 0.8, LIGHT);
    if (st > 0) { // 금: 주황빛이 새어 나와요
      b.box(-1.5, 4.95, 1.62, 1.1, 0.2, 0.1, CRACK); b.box(-1.0, 4.75, 1.62, 0.2, 0.4, 0.1, CRACK); b.box(-0.7, 4.72, 1.62, 0.7, 0.18, 0.1, CRACK);
      b.box(-2.56, 3.5, -0.6, 0.1, 1.2, 0.2, CRACK); b.box(-2.56, 3.5, -0.2, 0.1, 0.2, 0.9, CRACK);
    }
    if (st > 1) {
      b.box(1.6, 5.1, 1.62, 1.2, 0.2, 0.1, CRACK); b.box(1.9, 4.8, 1.62, 0.2, 0.5, 0.1, CRACK);
      b.box(0.9, 3.0, -1.84, 0.2, 1.5, 0.1, CRACK); b.box(1.3, 3.5, -1.84, 0.9, 0.2, 0.1, CRACK);
      // 북에 붙인 반창고
      b.box(0.95, 2.35, 2.42, 1.0, 0.34, 0.1, FLESH, 0, 0, 0.5); b.box(0.95, 2.35, 2.46, 0.34, 0.34, 0.1, 'milk', 0, 0, 0.5);
    }
  });

  part('head', () => {
    b.box(0, 6.2, 0.1, 4.5, 2.2, 3.5, HIDE);
    b.box(0, 8.3, 0.1, 3.7, 0.3, 2.9, LIGHT);
    b.box(-1.0, 7.2, -1.66, 1.2, 0.6, 0.2, LIGHT); b.box(0.9, 6.4, -1.66, 0.8, 0.8, 0.2, DARK); b.box(0, 8.1, -1.5, 1.4, 0.5, 0.7, LIGHT); // 뒤통수 얼룩과 뒷머리
    b.box(0, 6.22, 1.2, 3.3, 0.5, 1.4, 'umber'); // 입 안
    // 눈: 커다란 흰자에 작은 눈동자가 살짝 가운데로 몰려 무섭지만 우스워요
    for (const s of [-1, 1]) {
      b.box(s * 1.08, 7.1, 1.85, 1.3, 0.95, 0.24, 'milk');
      b.box(s * 0.82, 7.2, 1.95, 0.44, 0.56, 0.2, SETS.temperate.accent);
      b.box(s * 0.8, 7.3, 2.0, 0.2, 0.32, 0.18, 'ink');
      b.box(s * 1.08, 7.88, 1.98, 1.65, 0.42, 0.5, 'ink', 0, 0, s * 0.24); // 치켜뜬 눈썹
      b.box(s * 2.36, 7.0, -0.1, 0.5, 0.9, 1.0, DARK); b.box(s * 2.66, 6.7, -0.1, 0.4, 0.8, 0.8, LIGHT); // 처진 귀
      b.box(s * 1.85, 6.62, 1.82, 0.6, 0.3, 0.14, GUM); // 볼
      for (const t of [0.55, 1.3]) b.box(s * t, 6.0, 1.72, 0.4, 0.34, 0.26, 'ivory'); // 윗니
    }
    b.box(0, 6.72, 2.15, 1.15, 0.66, 0.8, LIGHT); // 코
    for (const s of [-1, 1]) b.box(s * 0.28, 6.8, 2.5, 0.26, 0.26, 0.14, DARK);
    // 뿔: 단계 1부터 오른쪽이 부러져요
    for (const s of [-1, 1]) {
      const broken = st > 0 && s > 0;
      b.box(s * 2.05, 7.9, -0.6, 0.8, 0.8, 0.8, 'ivory');
      if (broken) { b.box(s * 2.15, 8.6, -0.6, 0.5, 0.25, 0.5, 'stone'); continue; }
      b.box(s * 2.5, 8.35, -0.6, 0.6, 0.9, 0.6, 'ivory'); b.box(s * 2.62, 9.1, -0.6, 0.36, 0.5, 0.36, 'stone');
    }
    if (st > 1) { b.box(-1.5, 8.05, 1.0, 0.2, 0.3, 1.7, CRACK); b.box(-2.28, 7.4, 1.0, 0.1, 1.0, 0.2, CRACK); b.box(-2.28, 7.4, 0.6, 0.1, 0.2, 0.9, CRACK); }
  });

  part('jaw', () => { // 앞으로 나온 아래턱, 짝짝이 송곳니, 혀
    b.box(0, 5.35, 0.75, 4.1, 0.85, 3.1, DARK);
    b.box(0, 5.35, 2.1, 3.5, 0.75, 0.7, LIGHT);
    b.box(0, 6.1, 1.4, 1.8, 0.16, 1.9, GUM);
    b.box(-1.45, 5.95, 2.2, 0.62, 1.25, 0.5, 'ivory'); b.box(1.45, 5.95, 2.2, 0.5, 0.7, 0.45, 'ivory');
    for (const t of [-0.55, 0.15, 0.75]) b.box(t, 6.02, 2.2, 0.4, 0.3, 0.3, 'ivory');
  });

  part('crown', () => { // 삐딱하게 얹은 왕관. 보석은 boss.js가 늘 밝은 재질로 얹어요
    b.box(0, 8.5, 0.15, 2.7, 0.5, 2.5, 'gold');
    b.box(0, 8.5, 0.15, 2.84, 0.18, 2.64, 'amber');
    for (const [x, z] of [[-1.15, -0.9], [1.15, -0.9], [-1.15, 1.2], [1.15, 1.2], [0, 1.22], [0, -0.92], [-1.17, 0.15], [1.17, 0.15]]) b.box(x, 9.0, z, 0.42, x && z !== 0.15 ? 0.66 : 0.42, 0.42, 'gold');
    for (const x of [-0.75, 0.75]) b.box(x, 8.62, 1.42, 0.34, 0.3, 0.12, SETS.temperate.accent);
    b.box(0, 9.0, 0.15, 0.7, 0.2, 0.7, 'amber');
  });

  for (const [s, name] of [[-1, 'armL'], [1, 'armR']]) part(name, () => { // 땅에 닿을 듯한 큰 주먹
    b.box(s * 3.3, 3.9, 0, 1.35, 1.9, 1.5, HIDE);
    b.box(s * 3.45, 2.5, 0.05, 1.7, 1.6, 1.8, HIDE);
    b.box(s * 3.45, 2.75, 0.05, 1.84, 0.45, 1.94, 'gold'); // 팔찌
    b.box(s * 3.5, 0.95, 0.15, 2.15, 1.65, 2.2, DARK);
    for (const t of [-0.66, 0, 0.66]) b.box(s * 3.5 + t, 0.8, 1.05, 0.56, 0.8, 0.6, LIGHT);
    b.box(s * 2.5, 1.5, 0.9, 0.5, 0.7, 0.8, LIGHT); // 엄지
    b.box(s * 3.95, 4.5, 0.2, 0.14, 0.8, 0.8, LIGHT); b.box(s * 3.3, 3.2, -0.88, 0.8, 0.6, 0.14, LIGHT); b.box(s * 4.55, 1.5, -0.3, 0.14, 0.7, 0.8, HIDE); // 얼룩
    if (st > 0) b.box(s * 4.15, 3.1, 0.3, 0.1, 1.1, 0.2, CRACK);
  });
  return b.finish({ kind: 'boss', shadow: [7.6, 6.2] });
}
const FLESH = 0xffdbb1;

// 관절을 사람 몸처럼 이어 붙여요: 몸통이 숙이면 머리와 팔도 함께 숙여요
export function rigBoss(joints) {
  for (const [child, parent] of Object.entries(PARENT)) {
    const c = PIVOT[child], p = PIVOT[parent];
    joints[parent].add(joints[child]);
    joints[child].position.set(c[0] - p[0], c[1] - p[1], c[2] - p[2]);
  }
}
// 왕관 보석의 자리 (crown 관절 기준)
export const GEM_AT = { x: 0, y: 1.3, z: -0.05 };

// 맞는 자리: 관절마다 상자 [관절, 중심 x·y·z, 반폭 x·y·z, 급소인지] — 관절 피벗 기준이라 어떤 자세든 보이는 몸과 같아요
export const HIT_BOXES = [
  ['legL', -0.05, -1.15, 0.25, 1.1, 1.1, 1.5, false], ['legR', 0.05, -1.15, 0.25, 1.1, 1.1, 1.5, false],
  ['body', 0, 2.0, 0, 2.85, 2.4, 2.2, false], ['head', 0, 1.6, 0, 2.5, 1.3, 2.2, false], ['jaw', 0, -0.75, 1.0, 2.05, 0.5, 1.7, false],
  ['armL', -0.65, -2.4, 0.1, 1.1, 2.3, 1.15, false], ['armR', 0.65, -2.4, 0.1, 1.1, 2.3, 1.15, false],
  ['crown', 0, 0.95, -0.05, 1.3, 1.0, 1.25, true],
];

// ---------- 자세 ----------
// sq 눌림(+납작, -길쭉) · drop 몸 낮춤 · bx/by/bz 몸 기울기 · hx/hy/hz 머리 · jaw 입 벌림 · ?x 팔 앞뒤(-앞/위) · ?z 팔 바깥쪽
// l?x/l?y 다리 · crown 왕관 들썩임 · up 몸 전체 띄움
const KEYS = ['sq', 'drop', 'bx', 'by', 'bz', 'hx', 'hy', 'hz', 'jaw', 'lx', 'lz', 'rx', 'rz', 'llx', 'lly', 'lrx', 'lry', 'crown', 'up'];
export const createPose = () => Object.fromEntries(KEYS.map((k) => [k, 0]));
const ease = (k) => k * k * (3 - 2 * k), clamp = (v) => Math.max(0, Math.min(1, v)), sin = Math.sin;

// 상태마다의 자세. t = 그 상태로 지낸 시간(초), k = 진행(0~1), walk = 걸음 위상
// 예고 자세는 서로 윤곽이 완전히 달라서 색을 몰라도, 멀리서도 다음 공격을 알 수 있어요
export function bossPose(o, state, t, k = 0, walk = 0) {
  for (const key of KEYS) o[key] = 0;
  const breath = sin(t * 2.4);
  o.sq = breath * 0.012; o.lz = o.rz = 0.1 + breath * 0.03; o.hx = breath * 0.03;
  if (state === 'walk') {
    const s = sin(walk), c = Math.cos(walk);
    o.bz = -s * 0.1; o.by = s * 0.08; o.hz = s * 0.07; o.up = Math.abs(c) * 0.16;
    o.llx = -c * 0.5; o.lrx = c * 0.5; o.lly = Math.max(0, s) * 0.55; o.lry = Math.max(0, -s) * 0.55;
    o.lx = c * 0.4; o.rx = -c * 0.4; o.jaw = 0.08;
  } else if (state === 'crouch') { // 잔뜩 웅크려 부들부들
    const p = ease(clamp(k * 1.8)), shake = k > 0.45 ? sin(t * 42) * 0.02 : 0;
    o.sq = 0.16 * p; o.drop = 1.05 * p; o.bx = 0.36 * p; o.hx = -0.34 * p; o.lx = o.rx = 0.95 * p; o.lz = o.rz = 0.35 * p; o.bz = shake; o.jaw = 0.1; o.crown = -0.05 * p;
  } else if (state === 'leap') { // 만세하고 길쭉하게 떠서, 내려올 때는 엉덩이부터 쿵
    const down = ease(clamp((k - 0.45) / 0.3));
    o.sq = -0.12 * (1 - down) + 0.02 * down; o.bx = 0.2 * (1 - down) - 0.12 * down; o.lx = o.rx = -2.6 * (1 - down) - 2.9 * down; o.lz = o.rz = 0.35 + down * 0.5;
    o.llx = o.lrx = 0.7 * (1 - down) - 0.5 * down; o.lly = o.lry = 0.3 * down; o.jaw = 0.55; o.hx = 0.25 * down; o.crown = 0.25 * down;
  } else if (state === 'land') { // 납작해졌다가 출렁
    const p = Math.exp(-t * 5.5) * Math.cos(t * 15);
    o.sq = 0.3 * p; o.drop = 0.8 * Math.exp(-t * 4); o.lx = o.rx = -0.5 * p; o.lz = o.rz = 0.15 + 0.9 * Math.exp(-t * 4); o.hx = 0.3 * p; o.jaw = 0.25 * Math.max(0, p); o.crown = 0.5 * Math.max(0, -p);
  } else if (state === 'stompL' || state === 'stompR') { // 한쪽 무릎을 높이 들고 몸을 반대로 기울여요
    const p = k < 0.8 ? ease(clamp(k / 0.55)) : 1 - ease(clamp((k - 0.8) / 0.2)), left = state === 'stompL', s = left ? 1 : -1;
    o.bz = -s * 0.26 * p; o.hz = s * 0.16 * p; o.up = 0.1 * p; o.lz = o.rz = 0.1 + 1.25 * p; o.lx = o.rx = -0.3 * p; o.jaw = 0.25 * p; o.bx = -0.08 * p;
    if (left) { o.lly = 1.5 * p; o.llx = -0.75 * p; } else { o.lry = 1.5 * p; o.lrx = -0.75 * p; }
  } else if (state === 'lift') { // 바위를 머리 위로
    const p = ease(clamp(k * 1.7));
    o.lx = o.rx = -2.95 * p; o.lz = o.rz = 0.1 - 0.35 * p; o.bx = -0.14 * p; o.hx = -0.1 * p; o.sq = -0.04 * p; o.jaw = 0.2 * p; o.bz = k > 0.6 ? sin(t * 26) * 0.02 : 0;
  } else if (state === 'throw') {
    const p = Math.exp(-t * 2.2);
    o.lx = o.rx = -0.9 * p; o.bx = 0.5 * p; o.hx = -0.3 * p; o.jaw = 0.5 * p; o.lz = o.rz = 0.1;
  } else if (state === 'inhale') {
    const p = ease(clamp(k * 1.4));
    o.bx = -0.26 * p; o.hx = -0.2 * p; o.sq = -0.07 * p; o.lx = o.rx = 0.7 * p; o.lz = o.rz = 0.5 * p; o.jaw = 0.05;
  } else if (state === 'roar') {
    const p = Math.min(1, t * 9) * (k > 0.8 ? (1 - k) * 5 : 1);
    o.bx = 0.34 * p; o.hx = -0.36 * p; o.jaw = (0.85 + sin(t * 34) * 0.07) * p; o.lx = o.rx = 0.5 * p; o.lz = o.rz = (1.1 + sin(t * 34) * 0.05) * p; o.hz = sin(t * 30) * 0.03 * p; o.drop = 0.35 * p; o.crown = Math.abs(sin(t * 17)) * 0.18 * p;
  } else if (state === 'brace') { // 황소처럼 고개를 숙이고 한 발로 땅을 긁어요
    const p = ease(clamp(k * 2)), paw = k > 0.25 ? sin(t * 13) : 0;
    o.bx = 0.62 * p; o.hx = 0.12 * p; o.drop = 0.5 * p; o.lx = 1.1 * p; o.rx = 1.1 * p; o.lz = o.rz = 0.45 * p; o.lrx = (0.35 + paw * 0.45) * p; o.lry = Math.max(0, paw) * 0.3; o.jaw = 0.15;
  } else if (state === 'charge') {
    const s = sin(walk);
    o.bx = 0.55; o.hx = -0.1; o.up = Math.abs(s) * 0.45; o.llx = s; o.lrx = -s; o.lx = -s * 0.5 + 0.7; o.rx = s * 0.5 + 0.7; o.lz = o.rz = 0.5; o.jaw = 0.4; o.bz = s * 0.05;
  } else if (state === 'rest') { // 헥헥: 팔을 늘어뜨리고 머리를 낮춰 왕관이 가까워져요
    const p = ease(clamp(t * 3)), pant = sin(t * 9);
    o.bx = (0.3 + pant * 0.03) * p; o.hx = (0.22 + pant * 0.05) * p; o.drop = 0.35 * p; o.jaw = (0.38 + pant * 0.1) * p; o.lx = o.rx = -0.42 * p; o.lz = o.rz = 0.05; o.sq += pant * 0.015;
  } else if (state === 'sit' || state === 'laugh') { // 털썩 앉아 배를 쿵쿵 치며 놀려요
    const p = ease(clamp(t * 2.6)), laugh = state === 'laugh', cycle = laugh ? 0 : t % 9;
    o.drop = 1.75 * p; o.llx = -1.35 * p; o.lrx = -1.35 * p; o.lz = o.rz = 0.15; o.lx = o.rx = -0.5 * p;
    if (laugh || cycle < 3.4) { // 번갈아 북 치기
      const s = sin(t * (laugh ? 15 : 9));
      o.lx = (-0.8 - Math.max(0, s) * 0.5) * p; o.rx = (-0.8 - Math.max(0, -s) * 0.5) * p; o.lz = -0.45 * p; o.rz = -0.45 * p; o.hz = s * 0.06; o.jaw = laugh ? 0.35 + Math.abs(s) * 0.25 : 0.12;
      if (laugh) { o.bx = -0.2 * p; o.hx = -0.25 * p; o.crown = Math.abs(s) * 0.15; }
    } else if (cycle < 6.2) { // 이리 와 봐
      o.rx = (-1.5 + sin(t * 8) * 0.35) * p; o.rz = 0.2; o.hz = 0.16; o.jaw = 0.3; o.hy = 0.1;
    } else { o.hx = -0.25 * p * clamp(cycle - 6.2); o.jaw = 0.75 * clamp(cycle - 6.4) * clamp(8.8 - cycle); o.rx = -0.2; } // 하품
  } else if (state === 'dizzy') { // 비틀비틀, 머리가 빙빙
    const p = ease(clamp(t * 4));
    o.drop = 0.7 * p; o.bx = (0.3 + Math.cos(t * 3) * 0.12) * p; o.bz = sin(t * 3) * 0.16 * p; o.hx = (0.3 + Math.cos(t * 4.2) * 0.22) * p; o.hz = sin(t * 4.2) * 0.3 * p; o.jaw = 0.5 * p; o.lx = (-0.3 + sin(t * 3) * 0.25) * p; o.rx = (-0.3 - sin(t * 3) * 0.25) * p; o.lz = o.rz = 0.3; o.crown = Math.abs(sin(t * 4.2)) * 0.12;
  } else if (state === 'die') { // 배가 부풀다 펑
    o.sq = -0.05 + sin(t * 26) * 0.05 * (1 + k); o.bx = -0.25 * k; o.hx = -0.5 * k; o.jaw = 0.8; o.lz = o.rz = 1.4 * k; o.lx = o.rx = -0.5 * k; o.up = 0.3 * k; o.crown = 1.6 * k; o.bz = sin(t * 21) * 0.08;
  }
  return o;
}
// 지금 자세(p)를 목표(to)로 부드럽게 옮겨요. rate가 클수록 빨라요
export function blendPose(p, to, dt, rate) {
  const k = 1 - Math.exp(-dt * rate);
  for (const key of KEYS) p[key] += (to[key] - p[key]) * k;
}
// 자세를 관절에 적어요
export function applyPose(node, j, p, scale = BOSS_SIZE.scale) {
  node.scale.set(scale * (1 + p.sq * 0.5), scale * (1 - p.sq), scale * (1 + p.sq * 0.5));
  j.body.position.y = PIVOT.body[1] - p.drop + p.up; j.body.rotation.set(p.bx, p.by, p.bz);
  j.head.rotation.set(p.hx, p.hy, p.hz); j.jaw.rotation.x = p.jaw;
  j.crown.position.y = PIVOT.crown[1] - PIVOT.head[1] + p.crown; j.crown.rotation.z = -0.1 - p.crown * 0.25;
  j.armL.rotation.set(p.lx, 0, -p.lz); j.armR.rotation.set(p.rx, 0, p.rz);
  // 앉거나 웅크리면 다리는 몸 밑으로 들어가요 (발바닥은 땅 위에)
  const hip = PIVOT.legL[1];
  j.legL.position.y = Math.max(0.9, hip + p.lly - legDrop(p.llx)); j.legR.position.y = Math.max(0.9, hip + p.lry - legDrop(p.lrx));
  j.legL.rotation.x = p.llx; j.legR.rotation.x = p.lrx;
  for (const [leg, x, side] of [[j.legL, p.llx, -1], [j.legR, p.lrx, 1]]) { // 앞으로 든 발은 배를 뚫지 않게 앞·바깥으로
    const out = Math.max(0, -x - 0.5);
    leg.position.z = out * 1.25; leg.position.x = side * (1.25 + out * 0.75);
  }
}
const legDrop = (x) => (1 - Math.cos(x)) * 1.5;

// ---------- 곁들이 모델 ----------
// 던지는 바위 (지름 약 2.4 — 던질 때 1.35배로 키워요)
export function buildBoulder() {
  const b = createBuilder();
  b.main().box(0, -1.0, 0, 2.0, 2.0, 2.0, 'shade');
  b.box(0, -0.75, 0, 2.4, 1.5, 1.5, 'stone'); b.box(0, -0.75, 0, 1.5, 1.5, 2.4, 'stone'); b.box(0, -1.2, 0, 1.5, 2.4, 1.5, 'stone');
  b.box(0.3, 1.1, -0.2, 1.1, 0.2, 1.1, 'leaf'); b.box(-0.9, 0.2, 0.6, 0.5, 0.5, 0.8, 'leaf');
  b.box(0.2, -0.2, 1.17, 0.9, 0.2, 0.1, 'umber'); b.box(0.5, -0.5, 1.17, 0.2, 0.5, 0.1, 'umber');
  return b.finish({ kind: 'boulder', shadow: [2.4, 2.4] });
}
// 어질어질 별 네 개 (가운데 기준으로 통째로 돌려요)
export function buildDizzyStars() {
  const b = createBuilder();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, x = Math.sin(a) * 2.9, z = Math.cos(a) * 2.9, c = i % 2 ? 'gold' : 'milk';
    b.box(x, -0.45, z, 0.3, 0.9, 0.3, c); b.box(x, -0.15, z, 0.9, 0.3, 0.3, c); b.box(x, -0.15, z, 0.3, 0.3, 0.9, c);
  }
  return b.finish({ kind: 'stars', shadow: null });
}
// 바닥 표시: 조각마다 관절이 하나라서 울퉁불퉁한 땅에도 한 칸씩 내려앉아요 (spots = 조각 자리, edge = 높이를 더 재 볼 반폭)
// 과녁(떨어질 자리) — 테두리 20조각 + 가운데로 모이는 네 화살표. radius = 가운데 피해 반지름과 같아요
const MARK_N = 20;
export function buildTarget(radius) {
  const b = createBuilder(), spots = [];
  const put = (x, z, draw) => { const name = 's' + spots.length; b.beginJoint(name, x, 0, z); draw(x, z); b.endJoint(); spots.push([x, z]); };
  for (let i = 0; i < MARK_N; i++) {
    const a = i / MARK_N * Math.PI * 2, r = radius - 0.2;
    put(Math.sin(a) * r, Math.cos(a) * r, (x, z) => { b.box(x, 0, z, 0.84, 0.1, 0.4, i % 2 ? 'gold' : 0xe03e46, a); });
  }
  for (let i = 0; i < 4; i++) { // 안쪽을 가리키는 화살표: 색을 몰라도 "여기"
    const a = i * Math.PI / 2 + Math.PI / 4, r = radius * 0.62;
    put(Math.sin(a) * r, Math.cos(a) * r, (x, z) => { b.box(x, 0, z, 0.8, 0.1, 0.3, 0xe03e46, a); b.box(x - Math.sin(a) * 0.3, 0, z - Math.cos(a) * 0.3, 0.36, 0.1, 0.3, 0xe03e46, a); });
  }
  return { ...b.finish({ kind: 'target', shadow: null }), spots, edge: 0.3 };
}
// 떨어지는 그림자 (계단식 원반) — 내려올수록 커져요
export function buildBlot() {
  const b = createBuilder(), spots = [];
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
    if (Math.abs(i) + Math.abs(j) > 4) continue;
    const name = 's' + spots.length, x = i * 0.72, z = j * 0.72;
    b.beginJoint(name, x, 0, z); b.box(x, 0, z, 0.74, 0.07, 0.74, 0x3b3150); b.endJoint();
    spots.push([x, z]);
  }
  return { ...b.finish({ kind: 'blot', shadow: null }), spots };
}
// 돌진 길: 앞으로 향하는 꺾쇠
export function buildLane(length, step = 1.7) {
  const b = createBuilder(), spots = [];
  for (let z = 3.4; z <= length; z += step) {
    const name = 's' + spots.length, c = spots.length % 2 ? 'gold' : 0xe03e46;
    b.beginJoint(name, 0, 0, z);
    for (const s of [-1, 1]) b.box(s * 0.75, 0, z - 0.25, 1.8, 0.1, 0.42, c, s * 0.62);
    b.endJoint();
    spots.push([0, z]);
  }
  return { ...b.finish({ kind: 'lane', shadow: null }), spots, edge: 0.45 };
}
