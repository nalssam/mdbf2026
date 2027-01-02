// 진화 장비 — 칭호(0~10)가 오를수록 맨몸에서 신까지 자라나는 복셀 옷
// 자리는 모두 voxel.js buildCharacter와 같은 좌표라 몸 노드에 그대로 붙여요(팔다리 것은 어깨·엉덩이 관절에).
// 지켜야 할 자리: 얼굴(눈 높이 1.27 아래), 모자(머리 위 1.45), 제트팩(등 가운데), 오른손의 총, 왼쪽 어깨 뒤의 펫.
// 상자 하나가 6면 — 가장 화려한 단계도 궤도 블록까지 450면(75상자)을 넘기지 않아요.
import { createBuilder, PAL, AVATAR_LOOKS } from './voxel.js';

const DEG = Math.PI / 180, SIDES = [1, -1]; // +X = 왼쪽, -X = 오른쪽(총 든 손)
const clampRank = (rank) => Math.max(0, Math.min(10, Math.floor(Number(rank) || 0)));

// 단계마다 색을 통째로 바꿔 멀리서도 옆 단계와 헷갈리지 않게 해요
// cloth 목도리·망토, hem 그 끝단, plate 갑옷, trim 테두리, gem 가슴·이마의 보석
const LOOK = [null,
  { cloth: PAL.red, hem: PAL.brick },
  { cloth: PAL.leaf, hem: PAL.lime, plate: PAL.oak, trim: PAL.lime, gem: PAL.gold },
  { cloth: PAL.red, hem: PAL.brick, plate: 0xb4c2d0, trim: 0x6d8096, gem: PAL.red },
  { cloth: 0xe8582c, hem: PAL.gold, plate: PAL.brick, trim: PAL.amber, gem: PAL.gold },
  { cloth: 0x2f6fd0, hem: PAL.gold, plate: 0xe4ebf2, trim: PAL.gold, gem: 0x2f6fd0 },
  { cloth: 0x7a3fb0, hem: PAL.gold, plate: PAL.gold, trim: PAL.milk, gem: 0xd0453f },
  { cloth: PAL.jade, hem: PAL.mint, plate: 0x2a9d8a, trim: PAL.gold, gem: PAL.glass, wing: [PAL.milk, PAL.mint] },
  { cloth: 0x2b2a6b, hem: 0x8fe6ee, plate: 0x3d3a94, trim: 0x8fe6ee, gem: 0xf08bd0, wing: [0x6f5fe0, 0x8fe6ee] },
  { cloth: 0x7fb4ee, hem: PAL.gold, plate: PAL.milk, trim: PAL.gold, gem: 0xff8a5c, wing: [PAL.milk, PAL.gold] },
  { cloth: PAL.gold, hem: 0x59e0ff, plate: PAL.gold, trim: PAL.milk, gem: 0x59e0ff, wing: [PAL.milk, PAL.gold] },
];

// ---------- 몸 앞·어깨 ----------
function scarf(b, c, tails) {
  b.box(0, 0.69, 0.01, 0.8, 0.16, 0.68, c.cloth);
  b.box(0.16, 0.6, 0.33, 0.16, 0.2, 0.07, c.hem); // 앞 매듭
  for (const s of tails) { b.box(s * 0.17, 0.38, -0.36, 0.2, 0.38, 0.08, c.cloth, 0, 14 * DEG, s * 8 * DEG); b.box(s * 0.2, 0.25, -0.42, 0.23, 0.14, 0.09, c.hem, 0, 14 * DEG, s * 8 * DEG); }
}
function breast(b, c, big) {
  b.box(0, 0.44, 0, 0.6, 0.3, 0.53, c.plate);
  b.box(0, 0.38, 0, 0.64, 0.08, 0.57, c.trim);
  b.box(0, 0.53, 0.27, 0.15, 0.15, 0.06, c.gem, 0, 0, 45 * DEG);
  if (big) b.box(0, 0.68, 0, 0.72, 0.12, 0.6, c.trim); // 목 둘레 갑옷
}
// 어깨 갑옷: [가운데 x, 바닥 y, 너비, 높이, 깊이, 색, 기울기(도)] 상자를 층층이. 머리(±0.48)보다 넓어야 실루엣이 바뀌어요
function pads(b, rows) { for (const s of SIDES) for (const [x, y, w, h, d, color, roll = 0] of rows) b.box(s * x, y, 0, w, h, d, color, 0, 0, -s * roll * DEG); }

// ---------- 머리: 이마 띠는 모자·귀와 겹치지 않게 머리 둘레에 둘러요 ----------
const band = (b, color, y = 1.28, h = 0.12) => b.box(0, y, 0, 1.02, h, 0.73, color);
const gemAt = (b, c, y = 1.28, size = 0.16) => b.box(0, y, 0.385, size, size, 0.06, c.gem);
// 왕관 뾰족이는 네 귀퉁이에만 — 가운데를 비워야 모자가 얹혀요
function spikes(b, color, h, tip) {
  for (const s of SIDES) {
    b.box(s * 0.45, 1.38, 0.3, 0.13, h, 0.13, color); b.box(s * 0.45, 1.38, -0.3, 0.13, h, 0.13, color);
    if (tip) b.box(s * 0.45, 1.38 + h, 0.3, 0.09, 0.09, 0.09, tip);
  }
}

// ---------- 등 ----------
// 망토: 아래로 갈수록 넓고 뒤로 흘러요. 제트팩·꼬리·가방은 이 위에 겹쳐 메요
function cape(b, c, z, len) {
  const top = 0.82, h = len / 3;
  b.box(0, 0.74, (z - 0.2) / 2, 0.66, 0.1, Math.abs(z) - 0.16, c.hem); // 어깨 걸이
  for (let i = 0; i < 3; i++) b.box(0, top - h * (i + 1), z - i * 0.04, 0.68 + i * 0.12, h + 0.02, 0.07, c.cloth);
  b.box(0, top - len - 0.05, z - 0.1, 0.96, 0.09, 0.09, c.hem);
}
// 날개 한 쪽: 비스듬히 솟은 팔에 깃이 차례로 달려요. 안쪽 깃은 짧게 늘어지고 바깥 깃은 길게 뻗어요
// up = 팔의 각도, arm = 팔 길이, lo~hi = 안쪽·바깥 깃의 각도, short~long = 그 길이. 관절이 있어서 퍼덕이거나 접을 수 있어요
function wing(b, name, [feather, tip], { z, n, up = 42, arm, lo, hi, short, long, y = 0.7, w = 0.17 }) {
  const s = name.endsWith('L') ? 1 : -1, x = 0.17, ux = Math.cos(up * DEG), uy = Math.sin(up * DEG);
  b.beginJoint(name, s * x, y, z);
  b.box(s * (x + ux * arm / 2), y + uy * arm / 2 - 0.06, z - 0.03, arm + 0.1, 0.12, 0.12, tip, 0, 0, s * up * DEG);
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n, a = (lo + (hi - lo) * i / (n - 1)) * DEG, len = short + (long - short) * i / (n - 1), pz = z - i * 0.025;
    const put = (at, l, h, color) => b.box(s * (x + ux * arm * k + Math.cos(a) * at), y + uy * arm * k + Math.sin(a) * at - h / 2, pz, l, h, 0.07, color, 0, 0, s * a);
    put(len / 2, len, w, feather); put(len + 0.07, 0.16, w * 0.78, tip);
  }
  b.endJoint();
}
const wings = (b, colors, opt, names = ['wingL', 'wingR']) => { for (const name of names) wing(b, name, colors, opt); };
// 후광: 머리 뒤에 세운 팔각 고리(아래쪽은 몸에 가려 뺐어요) — 모자를 써도 가려지지 않아요
function halo(b, r, color, rays) {
  const y = 1.16, z = -0.44;
  for (const a of [-90, -45, 0, 45, 90]) b.box(Math.sin(a * DEG) * r, y + Math.cos(a * DEG) * r - 0.055, z, r * 0.86, 0.11, 0.1, color, 0, 0, -a * DEG);
  if (rays) for (const a of [-67, -34, 0, 34, 67]) {
    const len = a ? 0.24 : 0.36, at = r + 0.02 + len / 2;
    b.box(Math.sin(a * DEG) * at, y + Math.cos(a * DEG) * at - len / 2, z, 0.12, len, 0.08, rays, 0, 0, -a * DEG);
  }
}

const BUILD = {
  1(b, c) { scarf(b.body, c, [-1]); },
  2(b, c) {
    scarf(b.body, c, [1, -1]);
    pads(b.body, [[0.45, 0.72, 0.3, 0.13, 0.42, c.plate, 14], [0.47, 0.84, 0.22, 0.07, 0.3, c.cloth, 14]]);
    band(b.head, c.plate, 1.29, 0.09);
    for (const [y, x, h] of [[1.3, 0.5, 0.34], [1.24, 0.53, 0.2]]) b.head.box(x, y, -0.12, 0.07, h, 0.16, h > 0.3 ? c.cloth : c.trim, 0, -18 * DEG, -14 * DEG); // 깃털 장식
  },
  3(b, c) {
    breast(b.body, c);
    pads(b.body, [[0.49, 0.7, 0.36, 0.18, 0.5, c.plate], [0.49, 0.88, 0.26, 0.08, 0.38, c.trim]]);
    band(b.head, c.plate, 1.27, 0.15);
    for (const s of SIDES) b.head.box(s * 0.5, 0.94, -0.04, 0.07, 0.36, 0.42, c.plate); // 볼 가리개
    b.head.box(0, 1.5, -0.21, 0.13, 0.26, 0.4, c.cloth); b.head.box(0, 1.16, -0.4, 0.13, 0.52, 0.16, c.cloth); // 투구 술
  },
  4(b, c, z) {
    breast(b.body, c);
    pads(b.body, [[0.5, 0.71, 0.36, 0.15, 0.48, c.plate], [0.56, 0.86, 0.22, 0.14, 0.3, c.cloth], [0.62, 1.0, 0.11, 0.15, 0.17, c.hem]]);
    band(b.head, c.plate, 1.28, 0.12); gemAt(b.head, c);
    for (const s of SIDES) { b.head.box(s * 0.49, 1.34, 0.1, 0.12, 0.22, 0.2, c.cloth); b.head.box(s * 0.53, 1.54, 0.1, 0.08, 0.16, 0.12, c.hem); } // 불꽃 뿔
    cape(b.back, c, z, 0.5);
  },
  5(b, c, z) {
    breast(b.body, c, true);
    pads(b.body, [[0.52, 0.7, 0.4, 0.2, 0.54, c.plate], [0.52, 0.66, 0.44, 0.07, 0.58, c.trim]]);
    band(b.head, c.trim); gemAt(b.head, c, 1.27, 0.15);
    spikes(b.head, c.trim, 0.16);
    cape(b.back, c, z, 0.72);
  },
  6(b, c, z) {
    breast(b.body, c, true);
    pads(b.body, [[0.55, 0.68, 0.46, 0.18, 0.6, c.plate], [0.58, 0.86, 0.34, 0.1, 0.44, c.trim], [0.68, 0.94, 0.14, 0.24, 0.2, c.plate]]);
    band(b.head, c.plate, 1.27, 0.15); gemAt(b.head, c, 1.26, 0.18);
    spikes(b.head, c.plate, 0.28, c.gem);
    b.head.box(0, 1.38, -0.34, 0.14, 0.36, 0.1, c.plate);
    cape(b.back, c, z, 0.78);
  },
  7(b, c, z) {
    breast(b.body, c, true);
    pads(b.body, [[0.54, 0.7, 0.42, 0.18, 0.54, c.plate], [0.56, 0.88, 0.3, 0.08, 0.38, c.trim]]);
    band(b.head, c.trim, 1.27, 0.13); gemAt(b.head, c);
    for (const s of SIDES) for (let i = 0; i < 3; i++) b.head.box(s * (0.54 + i * 0.05), 1.16 + i * 0.14, -0.02 - i * 0.1, 0.07, 0.24, 0.2, i === 1 ? c.hem : PAL.milk); // 날개 투구
    cape(b.back, c, z, 0.72);
    wings(b.back, c.wing, { z: z - 0.1, n: 3, arm: 0.34, lo: -60, hi: 30, short: 0.22, long: 0.44, w: 0.2 });
  },
  8(b, c, z) {
    breast(b.body, c, true);
    pads(b.body, [[0.54, 0.69, 0.44, 0.18, 0.56, c.plate], [0.6, 0.84, 0.13, 0.3, 0.16, c.trim, 14], [0.46, 0.84, 0.1, 0.16, 0.14, c.gem, 6]]); // 어깨에 솟은 수정
    band(b.head, c.plate, 1.27, 0.13); gemAt(b.head, c);
    for (const s of SIDES) { b.head.box(s * 0.5, 1.34, 0.02, 0.14, 0.26, 0.18, c.trim, 0, 0, -s * 14 * DEG); b.head.box(s * 0.58, 1.56, 0.02, 0.09, 0.26, 0.12, c.gem, 0, 0, -s * 14 * DEG); } // 수정 뿔
    cape(b.back, c, z, 0.76);
    wings(b.back, c.wing, { z: z - 0.1, n: 4, arm: 0.48, up: 48, lo: -62, hi: 42, short: 0.28, long: 0.58, w: 0.21 });
  },
  9(b, c, z) {
    breast(b.body, c, true);
    pads(b.body, [[0.54, 0.69, 0.44, 0.2, 0.56, c.plate], [0.54, 0.65, 0.48, 0.07, 0.6, c.trim]]);
    band(b.head, c.trim, 1.27, 0.12); gemAt(b.head, c, 1.26, 0.17);
    cape(b.back, c, z, 0.78);
    halo(b.back, 0.72, PAL.gold);
    wings(b.back, c.wing, { z: z - 0.2, n: 5, arm: 0.56, lo: -66, hi: 42, short: 0.32, long: 0.62, w: 0.22 });
  },
  10(b, c, z) {
    breast(b.body, c, true);
    pads(b.body, [[0.57, 0.68, 0.5, 0.22, 0.6, c.trim]]);
    band(b.head, c.plate, 1.27, 0.14); gemAt(b.head, c, 1.25, 0.2);
    spikes(b.head, c.plate, 0.22, c.gem);
    cape(b.back, c, z, 0.78);
    halo(b.back, 0.76, PAL.gold, c.gem);
    wings(b.back, c.wing, { z: z - 0.2, n: 5, arm: 0.62, up: 52, lo: -50, hi: 54, short: 0.38, long: 0.8, w: 0.24 });
    wings(b.back, [c.gem, PAL.gold], { z: z - 0.18, n: 2, arm: 0.3, up: -8, lo: -48, hi: -24, short: 0.36, long: 0.52, y: 0.46 }, ['lowL', 'lowR']);
  },
};

// 팔목 보호대와 장화 — 팔다리와 함께 흔들려야 해서 관절에 따로 붙여요 (원점 = 어깨·엉덩이 관절)
function limbs(rank, c) {
  if (rank < 3) return { arm: null, leg: null };
  const arm = createBuilder(), leg = createBuilder();
  arm.box(0, -0.3, 0, 0.26, 0.16, 0.34, c.plate);
  leg.box(0, -0.22, 0.03, 0.27, 0.16, 0.34, c.plate);
  if (rank >= 6) { arm.box(0, -0.17, 0, 0.29, 0.05, 0.37, c.trim); leg.box(0, -0.37, 0.08, 0.26, 0.15, 0.42, c.trim); }
  return { arm: arm.finish({ kind: 'gear', shadow: null }), leg: leg.finish({ kind: 'gear', shadow: null }) };
}

// 반환: 몸·머리·등에 붙일 모델(없으면 null)과 팔·다리 모델. back의 관절 wingL/wingR(·lowL/lowR)로 날개를 움직여요
export function buildGear(rank, avatarKey) {
  const r = clampRank(rank), out = { body: null, head: null, back: null, arm: null, leg: null };
  if (!r) return out;
  const key = globalThis.BQCore ? globalThis.BQCore.avatarKey(avatarKey) : avatarKey, look = AVATAR_LOOKS[key] || AVATAR_LOOKS.explorer;
  const b = { body: createBuilder(), head: createBuilder(), back: createBuilder() };
  BUILD[r](b, LOOK[r], look.pack ? -0.43 : -0.29); // 책가방을 멘 아이는 망토를 가방 뒤로
  for (const k of ['body', 'head', 'back']) if (b[k].parts.length) out[k] = b[k].finish({ kind: 'gear', shadow: null });
  return Object.assign(out, limbs(r, LOOK[r]));
}

// 몸 둘레를 도는 작은 블록 (신화부터)
export function orbit(rank) {
  const r = clampRank(rank);
  if (r < 8) return { count: 0, model: null };
  const b = createBuilder(), c = LOOK[r];
  b.box(0, -0.08, 0, 0.16, 0.16, 0.16, r === 9 ? c.trim : c.gem, 45 * DEG, 0.6);
  return { count: [3, 4, 5][r - 8], model: b.finish({ kind: 'gear', shadow: null }) };
}

// 캐릭터(batch.add로 만든 몸)에 장비를 입혀요. 칭호가 바뀌면 remove() 하고 다시 입히면 돼요
const made = new Map(); // 같은 칭호의 옷은 한 번만 만들어 반 전체가 돌려 써요
export function wearGear(batch, inst, rank, avatarKey) {
  const key = clampRank(rank) + '|' + avatarKey;
  if (!made.has(key)) made.set(key, { ...buildGear(rank, avatarKey), orbit: orbit(rank) });
  const g = made.get(key), all = [], put = (model, to) => { if (!model) return null; const i = batch.add(model, { shadow: null }); to.add(i.node); all.push(i); return i; };
  put(g.body, inst.node); put(g.head, inst.node);
  const back = put(g.back, inst.node), wings = back ? back.joints : {}, moons = [];
  for (const [model, l, r] of [[g.arm, 'armL', 'armR'], [g.leg, 'legL', 'legR']]) { put(model, inst.joints[l]); put(model, inst.joints[r]); }
  for (let i = 0; i < g.orbit.count; i++) moons.push(put(g.orbit.model, inst.node));
  // t = 흐른 시간(초), fly = 날고 있는지, fold = 날개를 접은 정도(0~1, 총을 겨눌 때 1 — 과녁을 가리지 않게), calm = 움직임 줄이기
  // slim = 내 화면의 내 등 장비를 작게 (0~1). 겨누는 카메라는 어깨 바로 뒤라 날개와 후광이 화면 왼쪽을 다 가려요 — 친구에게는 그대로 커다랗게 보여요
  function animate(t, { fly = false, fold = 0, calm = false, slim = 0 } = {}) {
    const small = 1 - 0.7 * slim;
    if (back) { back.node.scale.setScalar(small); back.node.position.set(0, 0.8 * (1 - small), -0.4 * (1 - small)); } // 등을 중심으로 줄어들어요
    const beat = calm ? 0 : Math.sin(t * (fly ? 11 : 2)) * (fly ? 0.4 : 0.07);
    for (const [name, side, k] of [['wingL', 1, 1], ['wingR', -1, 1], ['lowL', 1, -0.7], ['lowR', -1, -0.7]]) {
      const j = wings[name];
      if (j) j.rotation.set(0, side * (0.3 + 0.95 * fold), side * (beat * k + 0.1 * fold));
    }
    moons.forEach((m, i) => {
      const a = (calm ? 0 : t * 1.3) + i / moons.length * Math.PI * 2, r = 0.98 - 0.25 * fold;
      m.node.position.set(Math.cos(a) * r, 0.95 + Math.sin(a * 2) * 0.16, Math.sin(a) * r);
      m.node.rotation.y = a * 2; m.node.scale.setScalar(small);
    });
  }
  animate(0);
  // top = 장비 꼭대기(몸 노드 단위) — 이름표를 그 위로 올릴 때 써요
  const top = Math.max(1.7, ...['head', 'back'].map((k) => (g[k] ? g[k].bbox.max[1] : 0)));
  return { rank: clampRank(rank), top, animate, remove() { for (const i of all.splice(0)) batch.remove(i); } };
}
