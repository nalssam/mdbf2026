// BlockQuest 복셀 빌더 — 평평한 색 블록으로 모델을 조립하는 순수 수학 모듈
// (엔진/GPU 호출 없음 → node 테스트에서 그대로 검증 가능)
// 규칙: 상자/원기둥/원뿔/사각뿔 4가지 단위 도형, 텍스처·외곽선·둥근 도형 없음, 결정적(Math.random 금지)

// ---------- 팔레트 (이름으로만 사용) ----------
export const PAL = {
  milk: 0xfffaf0, ivory: 0xffefcf, stone: 0xbdb39e, shade: 0x88756d,
  red: 0xc64937, brick: 0x9f4030, gold: 0xffcf59, amber: 0xf6ac3e,
  sand: 0xe1b477, oak: 0xbe7747, wood: 0x905434, umber: 0x593531,
  slate: 0x345068, ink: 0x20344c, glass: 0x83d3d9, windowBlue: 0x5597ac,
  mint: 0x52b799, jade: 0x177e70, lime: 0x9abc45, leaf: 0x609a43,
};
// 바닥·하늘 세트 (포장, 잔디, 강조, 하늘, 먼 물)
export const SETS = {
  temperate: { paving: 0xbda793, lawn: 0x7db274, accent: 0xc82d2c, sky: 0xb6eaff, water: 0x209fc1 },
  dry: { paving: 0xf6d29a, lawn: 0xddae60, accent: 0x3eb7bb, sky: 0xffdfae, water: 0x56b3b3 },
  snow: { paving: 0xc4977a, lawn: 0xc8ddec, accent: 0xbd423c, sky: 0xd0eaff, water: 0x509cca },
};
// 캐릭터 전용 색 (얼굴·셔츠·털)
export const FACE = { eye: 0x23263a, cheek: 0xff9181, innerEar: 0xffad90, skin: 0xffdbb1, beakTip: 0xed7732 };
export const SHIRTS = [0x225b98, 0xe03e46, 0x21886e, 0xec7839, 0xa15082, 0x3191b1, 0x6b4b99, 0xc1544d];
export const TRIM_AQUA = 0x79e1dd;
export const SHADOW_COLOR = 0x554f3c;
export const SHADOW_OPACITY = 0.16;
export const CHAR_SCALE = 1.16; // 프롬프트 단위(키 1.5) → 게임 단위(기존 캐릭터 키 1.74)

const DEG = Math.PI / 180;

// ---------- 4×4 행렬 (three.js Matrix4.elements와 같은 열 우선 배열) ----------
function compose(px, py, pz, yaw, pitch, roll, sx, sy, sz) {
  // 오일러 'YXZ': 요(Y) → 피치(회전된 X) → 롤(회전된 Z)
  const a = Math.cos(pitch), b = Math.sin(pitch);
  const c = Math.cos(yaw), d = Math.sin(yaw);
  const e = Math.cos(roll), f = Math.sin(roll);
  const ce = c * e, cf = c * f, de = d * e, df = d * f;
  return [
    (ce + df * b) * sx, (a * f) * sx, (cf * b - de) * sx, 0,
    (de * b - cf) * sy, (a * e) * sy, (df + ce * b) * sy, 0,
    (a * d) * sz, (-b) * sz, (a * c) * sz, 0,
    px, py, pz, 1,
  ];
}
function mul(A, B) {
  const o = new Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      o[col * 4 + row] = A[row] * B[col * 4] + A[4 + row] * B[col * 4 + 1] + A[8 + row] * B[col * 4 + 2] + A[12 + row] * B[col * 4 + 3];
    }
  }
  return o;
}
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// ---------- 빌더 ----------
export function createBuilder() {
  const parts = []; // { shape, m, color, joint }
  const joints = {}; // name → { x, y, z } (관절 피벗 — 걷기 등 "단단한 부분" 애니메이션용, 모델당 최대 4개)
  const frames = [IDENTITY];
  let joint = null;
  let mainIndex = -1;
  let markNext = false;

  const colorOf = (c) => (typeof c === 'string' ? PAL[c] : c);
  function add(shape, local, color) {
    let m = mul(frames[frames.length - 1], local);
    if (joint) { m = m.slice(); m[12] -= joint.x; m[13] -= joint.y; m[14] -= joint.z; }
    parts.push({ shape, m, color: colorOf(color), joint: joint ? joint.name : null });
    if (markNext) { mainIndex = parts.length - 1; markNext = false; }
    return parts.length - 1;
  }

  const api = {
    parts, joints,
    // 다음에 추가되는 부품을 "주 덩어리"로 표시 (정규화 기준점 — 캐릭터는 몸통)
    main() { markNext = true; return api; },
    // y = 부품 바닥, x·z = 중심. 회전은 부품 중심 기준(라디안)
    box(x, y, z, w, h, d, color, yaw = 0, pitch = 0, roll = 0) {
      return add('box', compose(x, y + h / 2, z, yaw, pitch, roll, w, h, d), color);
    },
    // Y축으로 선 둥근 도형: cylinder(기본) | cone | pyramid
    round(x, y, z, diameter, h, color, shape = 'cylinder') {
      return add(shape, compose(x, y + h / 2, z, 0, 0, 0, diameter, h, diameter), color);
    },
    // 두 점 사이에 늘인 상자 (두 점 = 양 끝면의 중심)
    beam(x1, y1, z1, x2, y2, z2, thickness, color, depth) {
      const dp = depth === undefined ? thickness : depth;
      const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
      const len = Math.hypot(dx, dy, dz) || 1e-6;
      const zx = dx / len, zy = dy / len, zz = dz / len; // 빔 방향 = 로컬 Z
      let xx, xy, xz, yx, yy, yz;
      const horiz = Math.hypot(zx, zz);
      if (horiz < 1e-6) {
        // 정확히 수직: thickness는 X, depth는 Z 방향
        yx = 1; yy = 0; yz = 0; xx = 0; xy = 0; xz = 1;
      } else {
        // 로컬 X = 수평 수직 방향(up × dir), 로컬 Y = dir × X (빔을 포함하는 수직면 안)
        xx = zz / horiz; xy = 0; xz = -zx / horiz;
        yx = zy * xz - zz * xy; yy = zz * xx - zx * xz; yz = zx * xy - zy * xx;
      }
      const m = [
        xx * dp, xy * dp, xz * dp, 0,
        yx * thickness, yy * thickness, yz * thickness, 0,
        zx * len, zy * len, zz * len, 0,
        (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, 1,
      ];
      return add('box', m, color);
    },
    // 옆으로 눕힌 원판(두께 0.06) — 평평한 면이 +Z를 향한다
    plate(x, y, z, diameter, color, yaw = 0) {
      return add('cylinder', compose(x, y, z, yaw, Math.PI / 2, 0, diameter, 0.06, diameter), color);
    },
    // 바닥 없는 낮은 벽 4장 (두께 0.12)
    rim(x, y, z, w, h, d, color) {
      const t = 0.12;
      api.box(x, y, z - d / 2, w + t, h, t, color);
      api.box(x, y, z + d / 2, w + t, h, t, color);
      api.box(x - w / 2, y, z, t, h, d + t, color);
      api.box(x + w / 2, y, z, t, h, d + t, color);
    },
    push(x = 0, y = 0, z = 0, yaw = 0, scale = 1) {
      frames.push(mul(frames[frames.length - 1], compose(x, y, z, yaw, 0, 0, scale, scale, scale)));
    },
    pop() { if (frames.length > 1) frames.pop(); },
    // 관절 시작/끝: 사이에 추가된 부품은 피벗(px,py,pz)을 원점으로 저장된다
    beginJoint(name, px, py, pz) { joint = { name, x: px, y: py, z: pz }; joints[name] = { x: px, y: py, z: pz }; },
    endJoint() { joint = null; },

    // 저장된 부품 행렬로 경계 상자 계산
    bbox() {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (const p of parts) {
        const j = p.joint ? joints[p.joint] : null;
        for (let i = 0; i < 8; i++) {
          const cx = i & 1 ? 0.5 : -0.5, cy = i & 2 ? 0.5 : -0.5, cz = i & 4 ? 0.5 : -0.5;
          const m = p.m;
          const x = m[0] * cx + m[4] * cy + m[8] * cz + m[12] + (j ? j.x : 0);
          const y = m[1] * cx + m[5] * cy + m[9] * cz + m[13] + (j ? j.y : 0);
          const z = m[2] * cx + m[6] * cy + m[10] * cz + m[14] + (j ? j.z : 0);
          if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
          if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
          if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
        }
      }
      return { min, max };
    },
    // 정규화: 가장 낮은 점을 y=0으로, 주 덩어리 중심(없으면 발자국 중심)을 원점으로
    normalize({ center = true } = {}) {
      const bb = api.bbox();
      let cx = 0, cz = 0;
      if (center) {
        if (mainIndex >= 0) {
          const p = parts[mainIndex], j = p.joint ? joints[p.joint] : null;
          cx = p.m[12] + (j ? j.x : 0); cz = p.m[14] + (j ? j.z : 0);
        } else {
          cx = (bb.min[0] + bb.max[0]) / 2; cz = (bb.min[2] + bb.max[2]) / 2;
        }
      }
      const dy = -bb.min[1];
      for (const p of parts) {
        if (p.joint) continue; // 관절 부품은 피벗 기준 — 피벗만 옮긴다
        p.m[12] -= cx; p.m[13] += dy; p.m[14] -= cz;
      }
      for (const k of Object.keys(joints)) { joints[k].x -= cx; joints[k].y += dy; joints[k].z -= cz; }
      return api;
    },
    finish(extra = {}) {
      const bb = api.bbox();
      return {
        parts, joints, bbox: bb, mainIndex,
        size: [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]],
        ...extra,
      };
    },
  };
  return api;
}

// ---------- 캐릭터 (공용 몸체: 상자 약 30개, 키 1.5, 머리 0.95 폭) ----------
// 아바타 키별 외형 표 — 각자 다른 셔츠색, 뒤에서도(추적 카메라) 구분되는 꼬리·등 장식
export const AVATAR_LOOKS = {
  fox: { kind: 'animal', fur: 0xdf7634, shirt: SHIRTS[0], trim: PAL.gold, ears: 'pointed', whiskers: true, tail: PAL.milk },
  pig: { kind: 'animal', fur: 0xf497a8, shirt: SHIRTS[2], trim: PAL.ivory, ears: 'plain', curl: true },
  dino: { kind: 'animal', fur: PAL.lime, shirt: SHIRTS[3], trim: PAL.ivory, ears: 'none', crest: PAL.jade, tail: PAL.jade },
  explorer: { kind: 'human', hair: PAL.wood, skin: FACE.skin, shirt: SHIRTS[5], trim: PAL.gold, pack: PAL.red },
  zombie: { kind: 'human', hair: PAL.slate, skin: 0x9ccf8a, shirt: SHIRTS[6], trim: PAL.ivory, patch: true },
  bones: { kind: 'human', hair: PAL.milk, skin: PAL.ivory, shirt: PAL.ink, trim: PAL.stone, ribs: true },
  robot: { kind: 'human', hair: 0x8b9eb4, skin: PAL.milk, shirt: PAL.slate, trim: TRIM_AQUA, antenna: true, hands: 0x8b9eb4 },
  cat: { kind: 'animal', fur: 0xa98fdc, shirt: SHIRTS[4], trim: TRIM_AQUA, ears: 'pointed', earTip: PAL.ink, whiskers: true, tail: PAL.ink },
};

function addFace(b, look) {
  const front = 0.33; // 첫 번째 머리 상자의 앞면 z
  for (const s of [-1, 1]) {
    // 눈 (앞면이 머리 앞 0.11) + 해 쪽(-X) 위 모서리 하이라이트 + 볼
    b.box(s * 0.2, 1.09, front + 0.11 - 0.07, 0.11, 0.16, 0.14, FACE.eye);
    b.box(s * 0.2 - 0.0325, 1.09 + 0.16 - 0.045, front + 0.125 - 0.03, 0.045, 0.045, 0.06, 'milk');
    b.box(s * 0.32, 1.01, front + 0.08 - 0.06, 0.1, 0.05, 0.12, FACE.cheek);
  }
  if (look.kind === 'human') {
    // 사람: 피부색 얼굴 판 + 작은 귀 + 작은 입 (주둥이 대신)
    b.box(0, 0.88, front + 0.02 - 0.05, 0.78, 0.48, 0.1, look.skin);
    for (const s of [-1, 1]) b.box(s * 0.5, 1.03, 0.02, 0.1, 0.18, 0.2, look.skin);
    b.box(0, 0.93, front + 0.045 - 0.03, 0.13, 0.04, 0.06, FACE.eye);
  } else {
    // 동물: 아이보리 주둥이 + 어두운 코 + 코 밑 세로선
    b.box(0, 0.85, front + 0.14 - 0.105, 0.37, 0.22, 0.21, 'ivory');
    b.box(0, 0.98, front + 0.17 - 0.03, 0.13, 0.08, 0.06, FACE.eye);
    b.box(0, 0.89, front + 0.16 - 0.015, 0.04, 0.09, 0.03, 'umber');
  }
}

export function buildCharacter(avatarKey) {
  const look = AVATAR_LOOKS[globalThis.BQCore ? globalThis.BQCore.avatarKey(avatarKey) : avatarKey] || AVATAR_LOOKS.explorer;
  const b = createBuilder();
  const fur = look.kind === 'human' ? look.hair : look.fur;
  const hand = look.hands || (look.kind === 'human' ? look.skin : look.fur);

  // 다리 (관절 2) — 신발 + 잉크색 다리
  for (const [s, name] of [[-1, 'legL'], [1, 'legR']]) {
    b.beginJoint(name, s * 0.15, 0.36, 0);
    b.box(s * 0.15, 0, 0.07, 0.22, 0.16, 0.38, 'umber');
    b.box(s * 0.15, 0.14, 0, 0.21, 0.24, 0.24, 'ink');
    b.endJoint();
  }
  // 몸통 + 허리띠(버클) + 깃 + 단추 2
  b.main().box(0, 0.26, 0, 0.53, 0.54, 0.45, look.shirt);
  b.box(0, 0.34, 0, 0.55, 0.09, 0.48, look.trim);
  b.box(0, 0.345, 0.24, 0.1, 0.08, 0.03, look.trim === PAL.gold ? 'ivory' : 'gold');
  b.box(0, 0.71, 0, 0.6, 0.09, 0.49, look.trim);
  for (const y of [0.49, 0.6]) b.box(0, y, 0.225, 0.05, 0.05, 0.03, look.trim === PAL.gold ? 'ivory' : 'gold');
  // 팔 (관절 2) — 소매(12° 벌어짐) + 손
  for (const [s, name] of [[-1, 'armL'], [1, 'armR']]) {
    b.beginJoint(name, s * 0.32, 0.74, 0);
    b.box(s * 0.32, 0.39, 0, 0.2, 0.39, 0.28, look.shirt, 0, 0, s * 12 * DEG);
    b.box(s * 0.35, 0.32, 0, 0.18, 0.18, 0.23, hand);
    b.endJoint();
  }
  // 머리: 겹친 상자 3개로 둥글게
  b.box(0, 0.8, 0, 0.82, 0.65, 0.66, fur);
  b.box(0, 0.88, 0, 0.95, 0.5, 0.6, fur);
  b.box(0, 1.41, 0, 0.71, 0.09, 0.56, fur);
  addFace(b, look);

  // 귀
  if (look.kind === 'animal' && look.ears !== 'none') {
    for (const s of [-1, 1]) {
      b.box(s * 0.32, 1.36, 0, 0.22, 0.23, 0.25, fur, 0, 0, -s * 10 * DEG);
      b.box(s * 0.32, 1.4, 0.125, 0.11, 0.15, 0.03, FACE.innerEar, 0, 0, -s * 10 * DEG);
      if (look.ears === 'pointed') b.box(s * 0.33, 1.54, 0, 0.14, 0.11, 0.15, look.earTip || fur, 0, 0, -s * 27 * DEG);
    }
  }
  // 수염 (고양잇과·여우): 주둥이에서 볼 바깥까지 얇은 빔 2개씩
  if (look.whiskers) {
    for (const s of [-1, 1]) {
      b.beam(s * 0.18, 0.97, 0.44, s * 0.4, 1.0, 0.4, 0.02, 'umber');
      b.beam(s * 0.18, 0.92, 0.44, s * 0.4, 0.9, 0.4, 0.02, 'umber');
    }
  }
  // 머리 볏 3개 (초록 공룡)
  if (look.crest) for (let i = 0; i < 3; i++) b.box(0, 1.5, 0.16 - i * 0.17, 0.14, 0.12 + (i === 1 ? 0.04 : 0), 0.12, look.crest);
  // 꼬리 (+X 쪽 뒤, 끝이 35° 바깥으로) — 뒤에서 보는 카메라용 식별점
  if (look.tail) {
    b.box(0.33, 0.17, -0.41, 0.28, 0.5, 0.3, fur, 0, 0, -35 * DEG);
    b.box(0.5, 0.56, -0.41, 0.26, 0.22, 0.28, look.tail, 0, 0, -35 * DEG);
  }
  if (look.curl) b.box(0, 0.4, -0.27, 0.12, 0.12, 0.1, fur); // 돼지 꼬리
  // 책가방 (사람 아이)
  if (look.pack) {
    b.box(0, 0.36, -0.31, 0.4, 0.36, 0.16, look.pack);
    b.box(0, 0.58, -0.4, 0.26, 0.1, 0.04, 'gold');
  }
  // 갈비뼈 줄무늬 (뼈다귀 친구) — 앞·뒤 3줄
  if (look.ribs) {
    for (let i = 0; i < 3; i++) {
      b.box(0, 0.45 + i * 0.085, 0.228, 0.36, 0.04, 0.02, 'ivory');
      b.box(0, 0.45 + i * 0.085, -0.228, 0.36, 0.04, 0.02, 'ivory');
    }
  }
  // 덧댄 천 조각 (초록 친구)
  if (look.patch) { b.box(-0.12, 0.5, -0.23, 0.16, 0.14, 0.02, 'amber'); b.box(0.2, 1.2, -0.31, 0.2, 0.14, 0.02, PAL.jade); }
  // 안테나 + 등판 (로봇)
  if (look.antenna) {
    b.box(0, 1.5, 0, 0.06, 0.2, 0.06, 'shade');
    b.box(0, 1.7, 0, 0.14, 0.12, 0.14, 'red');
    b.box(0, 0.44, -0.235, 0.3, 0.22, 0.03, TRIM_AQUA);
    for (const s of [-1, 1]) b.box(s * 0.5, 1.05, 0.02, 0.06, 0.12, 0.12, 'amber');
  }
  b.normalize();
  return b.finish({ kind: 'character', shadow: [1.08, 0.8] });
}

// ---------- 모자 (머리 위 1.45) / 펫 ----------
export function buildHat(key) {
  const b = createBuilder();
  const y = 1.45;
  if (key === 'cap') {
    b.box(0, y, 0, 0.78, 0.2, 0.66, 'red');
    b.box(0, y, 0.42, 0.56, 0.06, 0.24, 'brick'); // 챙
    b.box(0, y + 0.2, 0, 0.14, 0.05, 0.14, 'milk');
  } else if (key === 'crown') {
    b.rim(0, y, 0, 0.66, 0.16, 0.54, 'amber');
    for (const [dx, dz] of [[-0.33, -0.27], [0.33, -0.27], [-0.33, 0.27], [0.33, 0.27], [0, 0.27], [0, -0.27]]) {
      b.box(dx, y + 0.16, dz, 0.12, 0.12, 0.12, 'gold');
    }
    b.box(0, y + 0.03, 0.34, 0.12, 0.1, 0.03, 'red');
  } else if (key === 'wizard') {
    b.round(0, y, 0, 1.07, 0.09, 0x6b4b99);
    b.round(0, y + 0.09, 0, 0.66, 0.62, 0x6b4b99, 'cone');
    b.round(0, y + 0.09, 0, 0.7, 0.1, 'gold');
  } else if (key === 'leaf') {
    b.box(0, y, 0, 0.07, 0.2, 0.07, 'leaf');
    b.box(-0.13, y + 0.16, 0, 0.26, 0.06, 0.16, 'lime', 0, 0, -20 * DEG);
    b.box(0.13, y + 0.2, 0, 0.26, 0.06, 0.16, 'leaf', 0, 0, 24 * DEG);
  } else return null;
  return b.finish({ kind: 'hat' });
}
export function buildPet(key) {
  const b = createBuilder();
  if (key === 'chick') {
    b.box(0, 0.04, 0, 0.26, 0.24, 0.28, 'gold');
    b.box(0, 0.2, 0.08, 0.2, 0.18, 0.18, 'gold');
    b.box(0, 0.24, 0.2, 0.1, 0.06, 0.08, 'amber');
    for (const s of [-1, 1]) { b.box(s * 0.06, 0.3, 0.165, 0.04, 0.05, 0.02, FACE.eye); b.box(s * 0.07, 0, 0.02, 0.05, 0.05, 0.08, 'amber'); }
  } else if (key === 'slime') {
    b.box(0, 0, 0, 0.34, 0.16, 0.34, 'lime');
    b.box(0, 0.14, 0, 0.26, 0.14, 0.26, 'lime');
    for (const s of [-1, 1]) b.box(s * 0.07, 0.12, 0.165, 0.05, 0.07, 0.02, FACE.eye);
    b.box(-0.07, 0.24, 0.05, 0.08, 0.05, 0.08, 'milk');
  } else if (key === 'ghost') {
    b.box(0, 0.08, 0, 0.3, 0.3, 0.26, 'milk');
    b.box(0, 0.34, 0, 0.22, 0.06, 0.2, 'milk');
    for (let i = -1; i <= 1; i++) b.box(i * 0.1, 0 + (i === 0 ? 0.03 : 0), 0, 0.08, 0.1, 0.24, 'milk');
    for (const s of [-1, 1]) b.box(s * 0.07, 0.22, 0.125, 0.05, 0.08, 0.02, FACE.eye);
  } else if (key === 'star') {
    b.box(0, 0.08, 0, 0.36, 0.14, 0.12, 'amber');
    b.box(0, -0.03, 0, 0.14, 0.36, 0.12, 'amber');
    b.box(0, 0.08, 0.02, 0.14, 0.14, 0.14, 'gold');
  } else return null;
  b.normalize();
  return b.finish({ kind: 'pet' });
}

// ---------- 적 좀비 (공용 몸체가 아닌 생물 — 옛 크기 유지, 팔 2개만 관절) ----------
export const ZOMBIE_LOOKS = {
  1: { body: PAL.brick, head: PAL.red, legs: PAL.umber },
  2: { body: 0x6b4b99, head: 0xa98fdc, legs: PAL.ink },
  3: { body: 0x225b98, head: PAL.windowBlue, legs: PAL.ink },
  4: { body: PAL.jade, head: PAL.mint, legs: PAL.umber },
  5: { body: PAL.leaf, head: PAL.lime, legs: PAL.ink },
};
// 종류마다 윤곽이 다르다 — 색을 몰라도 멀리서 구분된다
//  1 돌진: 큰 뿔 + 어깨 갑옷 / 2 경비: 투구 + 큰 방패 / 3 가로채기: 뾰족 모자 + 등 깃발
//  4 옆치기: 옆으로 뻗은 더듬이 + 등 가시 / 5 느림보: 굽은 등 + 앞으로 떨군 머리
export function buildZombie(level) {
  const lv = ZOMBIE_LOOKS[level] ? Number(level) : 5;
  const c = ZOMBIE_LOOKS[lv];
  const b = createBuilder();
  const hx = lv === 5 ? 0.2 : 0, hy = lv === 5 ? -0.16 : 0; // 머리 위치 (느림보만 앞·아래로 떨군다)
  for (const s of [-1, 1]) b.box(s * 0.15, 0, 0, 0.24, 0.62, 0.26, c.legs);
  b.main().box(0, 0.6, 0, 0.62, 0.66, 0.36, c.body);
  b.box(0, 0.6, 0, 0.64, 0.1, 0.38, 'umber'); // 허리띠
  b.box(0.14, 0.86, 0.185, 0.2, 0.18, 0.02, c.legs); // 찢어진 옷 조각
  b.box(0, 1.26 + hy, 0.02 + hx, 0.6, 0.52, 0.56, c.head);
  b.box(0, 1.7 + hy, 0.02 + hx, 0.5, 0.08, 0.46, c.head);
  b.box(0, 1.6 + hy, 0.31 + hx, 0.5, 0.06, 0.04, c.body); // 눈썹
  for (const s of [-1, 1]) b.box(s * 0.14, 1.48 + hy, 0.3 + hx, 0.13, 0.1, 0.04, SETS.temperate.accent); // 빨간 눈 = 위험 표시
  b.box(0, 1.34 + hy, 0.3 + hx, 0.26, 0.05, 0.04, 'umber'); // 입
  if (lv === 1) {
    // 위로 휘어 오른 뿔 한 쌍 + 넓은 어깨 갑옷 + 코뚜레
    for (const s of [-1, 1]) {
      b.box(s * 0.42, 1.58, 0.04, 0.28, 0.16, 0.18, 'ivory');
      b.box(s * 0.54, 1.68, 0.04, 0.15, 0.3, 0.15, 'ivory');
      b.box(s * 0.5, 1.94, 0.04, 0.1, 0.16, 0.1, 'stone');
      b.box(s * 0.43, 1.16, 0, 0.36, 0.2, 0.48, c.legs);
      b.box(s * 0.43, 1.34, 0, 0.12, 0.1, 0.12, 'gold');
    }
    b.box(0, 1.28, 0.33, 0.14, 0.05, 0.04, 'gold');
  } else if (lv === 2) {
    // 챙 있는 투구 + 볏 장식
    b.box(0, 1.66, 0.02, 0.68, 0.2, 0.64, 'slate');
    b.box(0, 1.6, 0.36, 0.68, 0.08, 0.1, 'slate');
    b.box(0, 1.84, -0.02, 0.12, 0.2, 0.5, 'red');
  } else if (lv === 3) {
    // 뾰족 모자 + 등에 꽂은 깃발 (빠르게 가로채는 종류)
    b.round(0, 1.72, 0.02, 0.86, 0.07, 'ink');
    b.round(0, 1.78, 0.02, 0.56, 0.58, 'ink', 'cone');
    b.round(0, 1.78, 0.02, 0.6, 0.1, 'gold');
    b.box(0.16, 0.9, -0.24, 0.05, 1.0, 0.05, 'oak');
    b.box(0.34, 1.6, -0.24, 0.34, 0.26, 0.03, 'gold');
  } else if (lv === 4) {
    // 양옆으로 길게 뻗은 더듬이 + 등 가시 3개
    for (const s of [-1, 1]) {
      b.beam(s * 0.2, 1.74, 0.02, s * 0.62, 1.98, 0.02, 0.07, 'umber');
      b.box(s * 0.66, 1.94, 0.02, 0.17, 0.17, 0.17, 'amber');
    }
    for (let i = 0; i < 3; i++) b.box(0, 0.7 + i * 0.26, -0.27, 0.14, 0.14, 0.24 + (i === 1 ? 0.1 : 0), 'lime');
  } else {
    // 굽은 등 혹 + 등에 붙은 풀잎
    b.box(0, 1.06, -0.18, 0.56, 0.42, 0.36, c.body);
    b.box(0, 1.42, -0.16, 0.36, 0.12, 0.24, c.body);
    b.box(-0.1, 1.52, -0.16, 0.08, 0.14, 0.08, 'lime');
  }
  // 앞으로 뻗은 팔 (관절 2)
  for (const [s, name] of [[-1, 'armL'], [1, 'armR']]) {
    b.beginJoint(name, s * 0.41, 1.14, 0.06);
    b.box(s * 0.41, 1.04, 0.36, 0.18, 0.2, 0.62, c.body);
    b.box(s * 0.41, 1.03, 0.7, 0.2, 0.22, 0.16, c.head);
    if (lv === 2 && s < 0) {
      // 경비의 방패 — 왼팔에 붙어 팔과 함께 움직인다
      b.box(-0.3, 0.52, 0.82, 0.72, 0.96, 0.08, 'slate');
      b.box(-0.3, 0.6, 0.87, 0.56, 0.8, 0.04, c.head);
      b.box(-0.3, 0.9, 0.9, 0.2, 0.2, 0.05, 'gold');
    }
    b.endJoint();
  }
  b.normalize();
  return b.finish({ kind: 'zombie', shadow: [1.0, 0.8] });
}

// ---------- 동물 NPC ----------
export function buildAnimal(type) {
  const b = createBuilder();
  if (type === 'chicken') {
    for (const s of [-1, 1]) { b.box(s * 0.1, 0, 0.02, 0.06, 0.16, 0.06, 'amber'); b.box(s * 0.1, 0, 0.07, 0.1, 0.04, 0.12, 'amber'); }
    b.main().box(0, 0.14, 0, 0.4, 0.32, 0.5, 'milk');
    for (const s of [-1, 1]) b.box(s * 0.21, 0.2, -0.02, 0.05, 0.2, 0.3, 'ivory'); // 날개
    b.box(0, 0.4, -0.26, 0.2, 0.2, 0.1, 'ivory', 0, -20 * DEG); // 꽁지
    b.box(0, 0.38, 0.2, 0.28, 0.28, 0.26, 'milk'); // 머리
    b.box(0, 0.46, 0.36, 0.14, 0.08, 0.14, 'amber'); // 부리
    b.box(0, 0.46, 0.44, 0.1, 0.06, 0.04, FACE.beakTip);
    b.box(0, 0.36, 0.34, 0.08, 0.1, 0.06, 'red'); // 볏 아래 살
    for (let i = 0; i < 3; i++) b.box(0, 0.66, 0.28 - i * 0.08, 0.08, 0.08 + (i === 1 ? 0.03 : 0), 0.07, 'red'); // 볏 3개
    for (const s of [-1, 1]) b.box(s * 0.145, 0.52, 0.26, 0.02, 0.07, 0.06, FACE.eye);
  } else {
    // 돼지
    const pink = 0xf497a8, deep = 0xdf7e90;
    for (const s of [-1, 1]) for (const f of [-1, 1]) b.box(s * 0.18, 0, f * 0.24, 0.16, 0.18, 0.16, deep);
    b.main().box(0, 0.16, 0, 0.56, 0.42, 0.76, pink);
    b.box(0, 0.26, 0.42, 0.46, 0.4, 0.3, pink); // 머리
    b.box(0, 0.32, 0.6, 0.24, 0.16, 0.1, FACE.innerEar); // 코
    for (const s of [-1, 1]) {
      b.box(s * 0.05, 0.37, 0.655, 0.04, 0.06, 0.02, FACE.eye); // 콧구멍
      b.box(s * 0.14, 0.52, 0.575, 0.06, 0.08, 0.02, FACE.eye); // 눈
      b.box(s * 0.18, 0.62, 0.42, 0.14, 0.12, 0.08, deep, 0, 0, -s * 18 * DEG); // 귀
    }
    b.box(0, 0.44, -0.41, 0.08, 0.08, 0.08, deep); // 꼬리
  }
  b.normalize();
  return b.finish({ kind: 'animal', shadow: type === 'chicken' ? [0.6, 0.72] : [0.84, 1.14] });
}

// ---------- 줍는 아이템 (옛 크기 ≈ 0.42, 색은 종류 표시 그대로) ----------
export function buildItem(type) {
  const b = createBuilder();
  if (type === 'coin') {
    // 눈에 잘 띄는 작은 줍기 아이템: amber 몸 + gold 중심
    b.box(0, 0, 0, 0.3, 0.3, 0.08, 'amber');
    b.box(0, 0.07, 0, 0.16, 0.16, 0.11, 'gold');
  } else if (type === 'boots') {
    b.box(0, 0.06, -0.06, 0.2, 0.34, 0.2, 'lime');
    b.box(0, 0.06, 0.1, 0.2, 0.14, 0.22, 'lime');
    b.box(0, 0, 0.03, 0.22, 0.06, 0.4, 'umber');
    b.box(0, 0.36, -0.06, 0.22, 0.06, 0.22, 'leaf');
  } else if (type === 'gun') {
    b.box(0, 0.22, 0.02, 0.14, 0.16, 0.44, SETS.dry.accent);
    b.box(0, 0.26, 0.28, 0.08, 0.08, 0.14, 'glass');
    b.box(0, 0, -0.1, 0.12, 0.24, 0.14, 'slate', 0, -14 * DEG);
    b.box(0, 0.38, -0.04, 0.06, 0.05, 0.16, 'gold');
  } else if (type === 'bomb') {
    b.box(0, 0.04, 0, 0.36, 0.3, 0.36, 'ink');
    b.box(0, 0, 0, 0.26, 0.38, 0.26, 'ink');
    b.box(0, 0.09, 0, 0.42, 0.2, 0.26, 'ink');
    b.box(0, 0.09, 0, 0.26, 0.2, 0.42, 'ink');
    b.box(0.05, 0.38, 0, 0.05, 0.1, 0.05, 'umber', 0, 0, -20 * DEG);
    b.box(0.09, 0.47, 0, 0.08, 0.08, 0.08, 'red');
  } else if (type === 'gem') {
    b.box(0, 0, 0, 0.2, 0.1, 0.2, 0x9a5fd6);
    b.box(0, 0.1, 0, 0.36, 0.16, 0.36, 0xc07de8);
    b.box(0, 0.26, 0, 0.24, 0.1, 0.24, 0x9a5fd6);
    b.box(-0.06, 0.36, 0.04, 0.1, 0.04, 0.1, 'milk');
  } else if (type === 'jet') {
    b.box(0, 0.1, 0, 0.2, 0.34, 0.2, 'amber');
    b.round(0, 0.44, 0, 0.2, 0.14, 'red', 'pyramid');
    for (const s of [-1, 1]) b.box(s * 0.14, 0.06, 0, 0.1, 0.16, 0.06, 'red');
    b.box(0, 0, 0, 0.12, 0.1, 0.12, 'gold');
    b.box(0, 0.26, 0.105, 0.1, 0.1, 0.02, 'glass');
  } else if (type === 'firework') {
    b.box(0, 0.16, 0, 0.18, 0.3, 0.18, 0xe84f8a);
    b.box(0, 0.26, 0, 0.2, 0.06, 0.2, 'gold');
    b.round(0, 0.46, 0, 0.2, 0.12, 'milk', 'pyramid');
    b.box(0.06, 0, 0, 0.04, 0.2, 0.04, 'oak');
  } else return null;
  b.normalize();
  return b.finish({ kind: 'item', shadow: type === 'coin' ? [0.2, 0.2] : [0.28, 0.28] });
}

// ---------- 보물상자 (뚜껑 1개만 관절) ----------
export function buildChest() {
  const b = createBuilder();
  b.main().box(0, 0, 0, 0.9, 0.52, 0.7, 'wood');
  for (const s of [-1, 1]) b.box(s * 0.3, 0, 0, 0.12, 0.54, 0.74, 'oak');
  b.box(0, 0.3, 0.36, 0.14, 0.16, 0.04, 'gold'); // 자물쇠
  b.beginJoint('lid', 0, 0.52, -0.35); // 뒤쪽 경첩
  b.box(0, 0.52, 0, 0.94, 0.2, 0.74, 'oak');
  b.box(0, 0.6, 0, 0.96, 0.06, 0.76, 'amber');
  b.box(0, 0.72, 0, 0.5, 0.05, 0.4, 'gold');
  b.endJoint();
  return b.finish({ kind: 'chest', shadow: [0.95, 0.76] });
}

// ---------- 퀴즈 블록 (상태 = 색 + 그림 + 윤곽: 색을 몰라도 구분된다) ----------
// 대기 '?' / 다시 도전 '!' + 양옆 깃발 / 정답 '✓' + 새싹 / 아쉬움 '✗' / 고침 '✓' + 붕대 띠
export const QUIZ_LOOKS = {
  pending: { body: PAL.amber, panel: PAL.gold, stud: PAL.oak },
  trying: { body: PAL.oak, panel: PAL.amber, stud: PAL.umber },
  correct: { body: PAL.mint, panel: 0x9fe0a8, stud: PAL.jade },
  wrong: { body: PAL.shade, panel: PAL.stone, stud: PAL.umber },
  fixed: { body: PAL.windowBlue, panel: PAL.glass, stud: PAL.slate },
};
export function buildQuizBlock(state) {
  const st = QUIZ_LOOKS[state] ? state : 'pending';
  const c = QUIZ_LOOKS[st];
  const b = createBuilder();
  b.main().box(0, -0.5, 0, 1.0, 1.0, 1.0, c.body);
  // 네 옆면·윗면에 얹은 패널 + 상태를 그린 블록 그림(글자 대신)
  for (let i = 0; i < 4; i++) {
    b.push(0, 0, 0, i * Math.PI / 2);
    b.box(0, -0.34, 0.5, 0.68, 0.68, 0.04, c.panel);
    if (st === 'pending') { // 물음표
      b.box(0, 0.14, 0.53, 0.3, 0.1, 0.04, c.stud);
      b.box(0.1, -0.02, 0.53, 0.1, 0.24, 0.04, c.stud);
      b.box(0, -0.1, 0.53, 0.12, 0.12, 0.04, c.stud);
      b.box(0, -0.28, 0.53, 0.1, 0.1, 0.04, c.stud);
    } else if (st === 'trying') { // 느낌표
      b.box(0, -0.08, 0.53, 0.14, 0.36, 0.04, c.stud);
      b.box(0, -0.28, 0.53, 0.14, 0.13, 0.04, c.stud);
    } else if (st === 'wrong') { // 엑스
      b.box(0, -0.05, 0.53, 0.52, 0.1, 0.04, c.stud, 0, 0, Math.PI / 4);
      b.box(0, -0.05, 0.53, 0.52, 0.1, 0.045, c.stud, 0, 0, -Math.PI / 4);
    } else { // 체크
      b.box(-0.13, -0.13, 0.53, 0.24, 0.1, 0.04, c.stud, 0, 0, -Math.PI / 4);
      b.box(0.08, -0.04, 0.53, 0.42, 0.1, 0.04, c.stud, 0, 0, Math.PI / 4);
    }
    b.pop();
  }
  b.box(0, 0.5, 0, 0.68, 0.04, 0.68, c.panel);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 0.46, 0.44, sz * 0.46, 0.14, 0.12, 0.14, c.stud);
  if (st === 'trying') {
    // 양옆으로 세운 작은 깃발 — '다시 도전' 표시
    for (const s of [-1, 1]) {
      b.box(s * 0.56, 0.1, 0, 0.06, 0.8, 0.06, 'umber');
      b.box(s * 0.72, 0.66, 0, 0.28, 0.22, 0.04, 'gold');
    }
  } else if (st === 'correct') {
    b.box(0, 0.54, 0, 0.08, 0.22, 0.08, 'leaf');
    b.box(-0.16, 0.7, 0, 0.3, 0.07, 0.18, 'lime', 0, 0, -20 * DEG);
    b.box(0.16, 0.74, 0, 0.3, 0.07, 0.18, 'leaf', 0, 0, 24 * DEG);
  } else if (st === 'fixed') {
    // 비스듬히 감은 붕대 띠 + 윗면 십자 조각
    for (const s of [-1, 1]) b.box(0, 0.24, s * 0.53, 1.12, 0.14, 0.05, 'milk');
    for (const s of [-1, 1]) b.box(s * 0.53, 0.24, 0, 0.05, 0.14, 1.12, 'milk');
    b.box(0, 0.54, 0, 0.42, 0.05, 0.14, 'milk');
    b.box(0, 0.54, 0, 0.14, 0.06, 0.42, 'milk');
  }
  return b.finish({ kind: 'quiz', shadow: [0.75, 0.75] });
}

// ---------- 우리 반 탑 (단계 0~11): 학급 배움 포인트가 쌓일수록 한 층씩 자란다 ----------
export const MONUMENT_MAX = 11;
const TIER_COLORS = [PAL.red, PAL.amber, PAL.gold, PAL.lime, PAL.mint, PAL.glass, PAL.windowBlue, 0xa98fdc, 0xf497a8, PAL.ivory];
export function buildMonument(stage) {
  const n = Math.max(0, Math.min(MONUMENT_MAX, Math.floor(Number(stage) || 0)));
  const b = createBuilder();
  b.main().box(0, 0, 0, 2.0, 0.24, 2.0, 'stone');
  b.box(0, 0.24, 0, 1.6, 0.16, 1.6, 'ivory');
  for (let i = 0; i < 4; i++) { b.push(0, 0, 0, i * Math.PI / 2); b.box(0.88, 0.24, 0.88, 0.2, 0.3, 0.2, 'oak'); b.pop(); }
  // 층: 위로 갈수록 좁아지고 한 칸씩 살짝 돌아간다
  let y = 0.4;
  const tiers = Math.min(n, TIER_COLORS.length);
  for (let i = 0; i < tiers; i++) {
    const w = 1.2 - i * 0.07;
    b.box(0, y, 0, w, 0.32, w, TIER_COLORS[i], i % 2 ? 0.4 : 0);
    y += 0.32;
  }
  if (n === 0) b.box(0, 0.4, 0, 0.5, 0.12, 0.5, 'leaf'); // 아직 새싹 자리
  if (n < 3) {
    b.box(0, y + (n === 0 ? 0.1 : 0), 0, 0.07, 0.24, 0.07, 'leaf');
    for (const s of [-1, 1]) b.box(s * 0.13, y + 0.22, 0, 0.24, 0.06, 0.14, 'lime', 0, 0, s * 22 * DEG);
  } else {
    // 깃발 → 9단계부터 큰 별
    b.box(0, y, 0, 0.08, 0.7, 0.08, 'umber');
    if (n < 9) b.box(0.26, y + 0.4, 0, 0.44, 0.28, 0.05, 'red');
    else {
      b.box(0, y + 0.62, 0, 0.72, 0.24, 0.14, 'gold');
      b.box(0, y + 0.4, 0, 0.24, 0.68, 0.14, 'gold');
      b.box(0, y + 0.55, 0, 0.36, 0.38, 0.18, 'amber');
    }
  }
  // 6단계부터 계단식 무지개 아치가 한 색씩 늘어난다
  const RAINBOW = [PAL.red, PAL.amber, PAL.gold, PAL.lime, PAL.windowBlue, 0xa98fdc];
  const bands = Math.max(0, n - 5);
  for (let k = 0; k < bands; k++) {
    const r = 2.5 - k * 0.17;
    let prev = null;
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI, p = [Math.cos(a) * r, 0.24 + Math.sin(a) * r * 1.35];
      if (prev) b.beam(prev[0], prev[1], 0, p[0], p[1], 0, 0.18, RAINBOW[k], 0.3);
      prev = p;
    }
  }
  return b.finish({ kind: 'monument', shadow: null });
}

// ---------- 계단식 고리 (포털·타임어택 링) — 곡선은 눈에 보이게 계단으로 ----------
// 축 정렬 상자로 만든 고리: plane 'xy' = 세워진 고리, 'xz' = 눕힌 고리
export function buildRing(radius, thickness, colorA, colorB, plane = 'xy') {
  const b = createBuilder();
  const cell = thickness;
  const n = Math.ceil((radius + thickness) / cell);
  let k = 0;
  for (let j = -n; j <= n; j++) {
    // 한 줄에서 고리에 속하는 칸을 연속 구간으로 묶어 상자 하나로 (부품 수 절약)
    let runStart = null;
    for (let i = -n; i <= n + 1; i++) {
      const d = Math.hypot(i * cell, j * cell);
      const inside = i <= n && d >= radius - thickness * 0.62 && d <= radius + thickness * 0.62;
      if (inside && runStart === null) runStart = i;
      if (!inside && runStart !== null) {
        const w = (i - runStart) * cell, cx = (runStart + i - 1) / 2 * cell;
        const col = (k++ % 2) ? colorB : colorA;
        if (plane === 'xy') b.box(cx, j * cell - cell / 2, 0, w, cell, thickness, col);
        else b.box(cx, -thickness / 2, j * cell, w, thickness, cell, col);
        runStart = null;
      }
    }
  }
  return b.finish({ kind: 'ring', shadow: plane === 'xy' ? [radius * 2, 0.5] : [radius * 2, radius * 2] });
}

// ---------- 폭탄 (구 대신 계단식 블록) ----------
export function buildBomb() {
  const b = createBuilder();
  b.main().box(0, -0.3, 0, 0.5, 0.6, 0.5, 'ink');
  b.box(0, -0.2, 0, 0.66, 0.4, 0.4, 'ink');
  b.box(0, -0.2, 0, 0.4, 0.4, 0.66, 'ink');
  b.box(0, -0.36, 0, 0.36, 0.72, 0.36, 'ink');
  b.box(-0.1, 0.02, 0.2, 0.12, 0.12, 0.08, 'slate');
  b.box(0.06, 0.34, 0, 0.06, 0.14, 0.06, 'umber', 0, 0, -22 * DEG);
  b.box(0.12, 0.46, 0, 0.1, 0.1, 0.1, 'amber');
  return b.finish({ kind: 'bomb', shadow: [0.6, 0.6] });
}

// ---------- 구름·먼 풍경 (들어갈 수 없는 배경 — 모든 기기에서 같은 모양) ----------
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// 구름 하나 = 크기가 다른 상자 3~5개. y는 상자 바닥 높이, tone은 밝기
export function cloudField(kind) {
  const r = rng(77 + kind.length * 13), out = [];
  const puff = (x, y, z, s, tone) => {
    const n = 3 + Math.floor(r() * 3);
    out.push({ x, y, z, w: 13 * s, h: 3.2 * s, d: 8 * s, tone });
    for (let i = 1; i < n; i++) out.push({ x: x + (r() - 0.5) * 13 * s, y: y + (i % 2 ? 1.4 : -0.6) * s, z: z + (r() - 0.5) * 6 * s, w: (4 + r() * 5) * s, h: (2.6 + r() * 2.6) * s, d: (4 + r() * 3) * s, tone });
  };
  for (let i = 0; i < 15; i++) { // 둘레를 고르게 나눠 어느 쪽을 봐도 한두 점 보인다
    const a = ((i + r() * 0.6) / 15) * Math.PI * 2, d = 95 + r() * 85;
    puff(Math.cos(a) * d, 36 + d * 0.13 + r() * 12, Math.sin(a) * d, 0.9 + d / 210, 0.97 + r() * 0.03);
  }
  if (kind === 'isles') for (let i = 0; i < 26; i++) { const a = r() * Math.PI * 2, d = 30 + r() * 150; puff(Math.cos(a) * d, -34 - r() * 6, Math.sin(a) * d, 2 + r() * 1.6, 0.94 + r() * 0.06); } // 발아래 구름바다
  return out;
}

const SKYLINES = {
  // near/far: 가까운 언덕·먼 산의 높이, tint: 산 색, cap: 꼭대기 색과 시작 높이
  meadow: { near: 7, far: 34, tint: 0x6f9f86, cap: [0xf2f7fb, 26] },
  dunes: { near: 6, far: 26, tint: 0xd9a066, cap: [0xc4764a, 17], flat: true },
  peaks: { near: 9, far: 46, tint: 0x8fa9c4, cap: [0xffffff, 16] },
  craters: { near: 7, far: 36, tint: 0x5b4a58, cap: [0xff8a3c, 33] },
  isles: { near: 0, far: 0, tint: 0x8fb77a, cap: [0xffffff, 99], isles: true },
  sea: { near: 0, far: 15, tint: 0x5fa56b, cap: [0xe9d49a, 99], sea: 0x2f9fd0 },
};
// 세상 밖 풍경: 16칸짜리 큰 블록 격자. 안쪽을 향한 면만 만들고, 멀수록 하늘빛에 섞는다
export function buildSkyline(kind, { inner = 72, haze = 0xffffff, floorAt = () => 0x7db95e } = {}) {
  const S = SKYLINES[kind] || SKYLINES.meadow, C = 16, N = 9, half = inner + C * N;
  const position = [], color = [], index = [], r = rng(4242 + kind.length), salt = Array.from({ length: 64 }, () => r());
  const rgb = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255], hz = rgb(haze);
  const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const quad = (a, b, c, d, hex, tone, dist) => {
    const f = Math.max(0.1, Math.min(0.88, 0.1 + 0.74 * Math.pow(Math.max(0, dist - inner) / 130, 0.7))), base = rgb(hex), o = position.length / 3;
    for (const p of [a, b, c, d]) { position.push(...p); for (let k = 0; k < 3; k++) color.push(lin(Math.min(255, base[k] * tone * (1 - f) + hz[k] * f))); }
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const cells = (half * 2) / C;
  const noise = (i, j) => salt[((i * 7 + j * 13) % 64 + 64) % 64];
  const soft = (i, j) => (noise(i, j) * 2 + noise(i + 1, j) + noise(i - 1, j) + noise(i, j + 1) + noise(i, j - 1)) / 6;
  const heightOf = (i, j) => {
    const x = -half + (i + 0.5) * C, z = -half + (j + 0.5) * C, m = Math.max(Math.abs(x), Math.abs(z));
    if (m < inner || m > half) return null;
    const k = (m - inner) / (half - inner), n = soft(i, j);
    if (S.sea) return k > 0.35 && n > 0.62 ? 3 + Math.round(noise(j, i) * S.far) : -0.6;
    const mount = Math.max(0, k - 0.28) / 0.72;
    let h = 0.5 + Math.round(S.near * n * Math.min(1, k * 4) + S.far * Math.pow(mount, 0.8) * (0.25 + noise(i, j) * 0.95));
    if (S.flat && mount > 0) h = Math.round(h / 6) * 6 + 0.5; // 탁상지
    return h;
  };
  if (S.isles) { // 하늘 섬: 멀리 떠 있는 큰 섬 몇 개
    for (let i = 0; i < 13; i++) {
      const a = ((i + r() * 0.5) / 13) * Math.PI * 2, d = 105 + r() * 75, cx = Math.cos(a) * d, cz = Math.sin(a) * d, y = -10 + r() * 34, w = 7 + r() * 9;
      const slab = (x, yy, z, hw, h, top, side) => {
        const x0 = x - hw, x1 = x + hw, z0 = z - hw * 0.8, z1 = z + hw * 0.8, y1 = yy + h;
        quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top, 1, d);
        if (cx > 0) quad([x0, yy, z0], [x0, yy, z1], [x0, y1, z1], [x0, y1, z0], side, 0.86, d); else quad([x1, yy, z1], [x1, yy, z0], [x1, y1, z0], [x1, y1, z1], side, 0.8, d);
        if (cz > 0) quad([x1, yy, z0], [x0, yy, z0], [x0, y1, z0], [x1, y1, z0], side, 0.94, d); else quad([x0, yy, z1], [x1, yy, z1], [x1, y1, z1], [x0, y1, z1], side, 0.72, d);
      };
      slab(cx, y, cz, w, 2.5, 0x86c063, 0x7db95e); slab(cx, y - 5, cz, w * 0.78, 5, 0x96704e, 0x96704e); slab(cx, y - 11, cz, w * 0.45, 6, 0x9a948c, 0x9a948c);
      if (i % 2) { slab(cx + w * 0.3, y + 2.5, cz, w * 0.12, 6, 0x7d5030, 0x7d5030); slab(cx + w * 0.3, y + 7, cz, w * 0.4, 6, 0xf3a3bf, 0xe892b2); }
    }
  } else {
    for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
      const h = heightOf(i, j); if (h === null) continue;
      const x0 = -half + i * C, x1 = x0 + C, z0 = -half + j * C, z1 = z0 + C, x = x0 + C / 2, z = z0 + C / 2, dist = Math.max(Math.abs(x), Math.abs(z));
      const wet = S.sea && h < 0, land = wet ? S.sea : dist < inner + C * 2.6 && !S.sea ? floorAt(x, z) : S.tint, top = wet ? S.sea : h >= S.cap[1] ? S.cap[0] : land, v = 0.95 + noise(j, i) * 0.1;
      quad([x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], top, wet ? 0.98 + v * 0.02 : v, dist);
      const side = (nh, a, b, tone) => { // 이웃보다 높은 만큼만 옆면을 세운다. 높은 산은 두 층으로 색을 나눈다
        const lo = nh === null ? -0.6 : nh; if (lo >= h) return;
        const cut = S.cap[1] < h && S.cap[1] - 5 > lo ? S.cap[1] - 5 : lo;
        if (cut > lo) quad([a[0], lo, a[1]], [b[0], lo, b[1]], [b[0], cut, b[1]], [a[0], cut, a[1]], land, tone, dist);
        quad([a[0], cut, a[1]], [b[0], cut, b[1]], [b[0], h, b[1]], [a[0], h, a[1]], cut > lo ? S.cap[0] : top, tone, dist);
      };
      if (x > 0) side(heightOf(i - 1, j), [x0, z0], [x0, z1], 0.86); else side(heightOf(i + 1, j), [x1, z1], [x1, z0], 0.78);
      if (z > 0) side(heightOf(i, j - 1), [x1, z0], [x0, z0], 0.93); else side(heightOf(i, j + 1), [x0, z1], [x1, z1], 0.72);
    }
  }
  return { position: new Float32Array(position), color: new Float32Array(color), index: new Uint16Array(index) };
}

// 테스트용: 모든 모델 목록 (이름 → 만드는 함수, 부품 한도, 중심 확인 여부)
export function allModels() {
  const list = [];
  for (const k of Object.keys(AVATAR_LOOKS)) list.push({ name: 'character:' + k, build: () => buildCharacter(k), limit: 50, centered: true, grounded: true });
  for (const k of ['cap', 'crown', 'wizard', 'leaf']) list.push({ name: 'hat:' + k, build: () => buildHat(k), limit: 50 });
  for (const k of ['chick', 'slime', 'ghost', 'star']) list.push({ name: 'pet:' + k, build: () => buildPet(k), limit: 50, grounded: true });
  for (const k of [1, 2, 3, 4, 5]) list.push({ name: 'zombie:' + k, build: () => buildZombie(k), limit: 50, centered: true, grounded: true });
  for (const k of ['chicken', 'pig']) list.push({ name: 'animal:' + k, build: () => buildAnimal(k), limit: 130, centered: true, grounded: true });
  for (const k of ['coin', 'boots', 'gun', 'bomb', 'gem', 'jet', 'firework']) list.push({ name: 'item:' + k, build: () => buildItem(k), limit: 130, grounded: true });
  list.push({ name: 'chest', build: () => buildChest(), limit: 130, centered: true, grounded: true });
  for (const k of Object.keys(QUIZ_LOOKS)) list.push({ name: 'quiz:' + k, build: () => buildQuizBlock(k), limit: 130, centered: true });
  list.push({ name: 'ring:portal', build: () => buildRing(0.9, 0.2, 0x9b4fd9, 0x7a3ec0, 'xy'), limit: 130 });
  list.push({ name: 'ring:course', build: () => buildRing(0.7, 0.16, PAL.mint, PAL.jade, 'xz'), limit: 130 });
  list.push({ name: 'bomb', build: () => buildBomb(), limit: 130, centered: true });
  for (let k = 0; k <= MONUMENT_MAX; k++) list.push({ name: 'monument:' + k, build: () => buildMonument(k), limit: 130, centered: true, grounded: true });
  return list;
}
