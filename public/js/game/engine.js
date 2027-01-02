// BlockQuest 3D 월드 엔진 — three.js 기반 복셀 샌드박스
// 커스텀 AABB 물리(중력/점프/이중점프/제트팩/수영/자동 계단 오르기), 블록 채굴·설치, 폭탄/발사체,
// 아이템, 퀴즈 블록, 맵/존 테마, 낮밤 사이클, NPC 동물, 포털, 원격 플레이어 렌더링을 담당한다.
// 그래픽: 블록(복셀) 스타일 — 지형은 청크 메시(보이는 면만, 코드로 그린 16칸 무늬), 모델은 도형별 인스턴스 배치.
import * as THREE from 'three';
import { createVoxelStore, createGlow, SUN_DIR, TONE_MAX, TERRAIN_VERT } from './terrain.js';
import { createAtmosphere } from './atmosphere.js';
import { createModelBatch } from './voxel-batch.js';
import { createVfx } from './vfx.js';
import { createShots } from './shots.js';
import { createHands } from './hands.js';
import { createMoves, MOVE } from './moves.js';
import { MAX_LEVEL, RANKS, rankOf, statsOf } from './growth.js';
import { wearGear } from './evolve.js';
import { gunStats, cleanStep, gunOf, mightOf, FROZEN_DAMAGE } from './guns.js';
import { createBoss } from './boss.js';
import { BOSS_SIZE } from './boss-model.js';
import { LOCK, STOP, FEST, METEOR, AURA, ASSIST_TOP, SQUASH_SEC, critAt, hitDamage, woundOf, pickLock, createCombo, createTrigger, stopFor, knockOf, squashAt, tumbleAt } from './feel.js';
import * as VOX from './voxel.js';

// ---------- 상수 ----------
// color = 옆면(기본) 색, top/bottom = 윗면/아랫면 색, vary = 블록별 명암 차이
// tex = 면마다 쓰는 무늬 이름(terrain.js의 PAINT), variants = 같은 재료의 다른 무늬 수
export const BLOCK_TYPES = {
  // 자연 지형 — 이제 캘 수 있다(땅속으로 파 내려가기)
  grass: { color: 0x96704e, top: 0x7db95e, bottom: 0x96704e, breakable: true, vary: 0.045, tex: { side: 'turfSide', top: 'turf', bottom: 'soil', variants: 3 } },
  dirt: { color: 0x96704e, breakable: true, vary: 0.05, tex: { side: 'soil', variants: 2 } },
  stone: { color: 0xb5b0a4, breakable: true, vary: 0.05, tex: { side: 'rock' } },
  plank: { color: 0xc98a52, breakable: true, vary: 0.05, tex: { side: 'plank' } },
  brick: { color: 0xb24c38, breakable: true, vary: 0.04, tex: { side: 'brick' } },
  wood: { color: 0x7d5030, top: 0xc99560, breakable: true, vary: 0.05, tex: { side: 'bark', top: 'rings' } },
  leaf: { color: 0x58a53f, breakable: true, vary: 0.08, tex: { side: 'leaves', variants: 2 } },
  crate: { color: 0xeba648, breakable: true, vary: 0.02, tex: { side: 'crate' } },
  // 장식/지형 블록
  sand: { color: 0xe9c27a, breakable: true, vary: 0.03, tex: { side: 'sandSide', top: 'dune', variants: 2 } },
  snow: { color: 0xeff8ff, breakable: true, vary: 0.02, tex: { side: 'snowSide', top: 'snow', variants: 2 } },
  ice: { color: 0x86d3e4, breakable: true, slippery: true, vary: 0.03, tex: { side: 'ice' } },
  glass: { color: 0x5fa6c4, breakable: true, vary: 0.02, tex: { side: 'pane' } },
  gold: { color: 0xf8c446, breakable: true, sparkle: true, vary: 0.02, tex: { side: 'ingot' } },
  // ── 광물·암석 15종 (저마다 고유한 성격) ──
  granite:   { color: 0xc4977a, breakable: true, vary: 0.04, tex: { side: 'granite' } },   // 화강암 — 분홍·흰·검은 알갱이
  basalt:    { color: 0x787082, breakable: true, vary: 0.06, tex: { side: 'columns', top: 'hexes' } },    // 현무암 — 세로 기둥 모양 화산암
  sandstone: { color: 0xefca8c, breakable: true, vary: 0.03, tex: { side: 'strata', top: 'slab' } }, // 사암 — 가로 지층 띠
  marble:    { color: 0xf5efe4, breakable: true, vary: 0.02, tex: { side: 'marble' } },   // 대리석 — 비스듬한 회색 결
  clay:      { color: 0xcf7355, breakable: true, vary: 0.04, tex: { side: 'terracotta', top: 'slab' } }, // 점토(테라코타) — 가로 줄
  copper:    { color: 0xe88f3e, breakable: true, sparkle: true, gem: 'round', tex: { side: 'ore' } }, // 구리 — 둥근 알
  coal:      { color: 0x2c2f3c, breakable: true, gem: 'square', rock: 0x7b7770, tex: { side: 'ore' } }, // 석탄 — 네모난 덩이
  moss:      { color: 0x958c80, top: 0x6aa648, breakable: true, vary: 0.04, tex: { side: 'mossSide', top: 'mossTop', bottom: 'rock' } }, // 이끼돌
  diamond:   { color: 0x57e0dd, breakable: true, sparkle: true, gem: 'rhomb', rock: 0x74808a, tex: { side: 'ore' } }, // 다이아몬드 — 마름모
  emerald:   { color: 0x35c97a, breakable: true, sparkle: true, gem: 'tall', rock: 0x74807a, tex: { side: 'ore' } }, // 에메랄드 — 길쭉한 네모
  ruby:      { color: 0xe23a52, breakable: true, sparkle: true, gem: 'round', rock: 0x7a6a6c, tex: { side: 'ore' } }, // 루비 — 둥근 알
  amethyst:  { color: 0xb070ea, breakable: true, sparkle: true, gem: 'spike', rock: 0x6c6480, tex: { side: 'ore' } }, // 자수정 — 뾰족한 기둥
  crystal:   { color: 0xb4e0ff, breakable: true, vary: 0.04, tex: { side: 'facets', top: 'ice' } },   // 수정 — 세로 결정 면
  obsidian:  { color: 0x3b2c58, breakable: true, vary: 0.05, tex: { side: 'shards' } },   // 흑요석 — 날카로운 윤기
  tnt:       { color: 0xd24a38, top: 0xffefcf, breakable: true, explosive: true, vary: 0, tex: { side: 'tnt', top: 'tntTop' } }, // TNT 폭탄 — 부수거나 쏘면 폭발!
  // 기능 블록
  water: { color: 0x2f9fd0, breakable: false, swim: true, vary: 0.01, tex: { side: 'wave', top: 'waveTop', variants: 3 } }, // 충돌 없음
  lava: { color: 0xf0642a, breakable: false, hazard: true, unlit: true, vary: 0, tex: { side: 'lava' } }, // 충돌 없음, 닿으면 리스폰 (스스로 빛난다)
  tramp: { color: 0x2b4460, top: 0xf497a8, breakable: true, bouncy: true, vary: 0, tex: { side: 'springSide', top: 'spring' } }, // 트램펄린
  fan: { color: 0xbdb39e, top: 0x79e1dd, breakable: true, updraft: true, vary: 0, tex: { side: 'grate', top: 'blades' } }, // 상승 기류
  // ── 복셀 개편으로 추가된 지형 블록 ──
  bedrock: { color: 0x565b6c, breakable: false, vary: 0.06, tex: { side: 'bedrock' } }, // 기반암 — 세계의 바닥(캘 수 없다)
  frost: { color: 0xb9a08c, top: 0xe3eff8, breakable: true, vary: 0.02, tex: { side: 'turfSide', top: 'snow', bottom: 'soil', variants: 2 } },   // 눈 덮인 흙
  leafDark: { color: 0x2f7f4c, breakable: true, vary: 0.08, tex: { side: 'leaves', variants: 2 } },  // 짙은 잎
  leafLight: { color: 0x93cc4e, breakable: true, vary: 0.07, tex: { side: 'leaves', variants: 2 } }, // 밝은 잎
  // ── 맵마다 다른 풍경을 만드는 재료 ──
  cliff: { color: 0x9a948c, breakable: false, vary: 0.07, tex: { side: 'cliff' } }, // 세상 끝의 절벽(캘 수 없다)
  cobble: { color: 0xc2b59c, breakable: true, vary: 0.05, tex: { side: 'cobble' } }, // 자갈길
  slate: { color: 0x4f7fb5, breakable: true, vary: 0.05, tex: { side: 'tiles' } }, // 파란 지붕 기와
  roof: { color: 0xcf5442, breakable: true, vary: 0.05, tex: { side: 'tiles' } }, // 빨간 지붕 기와
  lamp: { color: 0xffe08a, breakable: true, unlit: true, vary: 0, tex: { side: 'lamp' } }, // 등불 (밤에도 밝다)
  cactus: { color: 0x4f9d4a, top: 0x7cc060, breakable: true, vary: 0.05, tex: { side: 'cactus', top: 'slab' } }, // 선인장
  leafSnow: { color: 0x2c7657, top: 0xf2faff, breakable: true, vary: 0.05, tex: { side: 'pineSide', top: 'snow', bottom: 'leaves' } }, // 눈 쌓인 솔잎
  leafPink: { color: 0xf3a3bf, breakable: true, vary: 0.07, tex: { side: 'blossom', variants: 2 } }, // 꽃잎
  char: { color: 0x46393a, top: 0x6b5048, breakable: true, vary: 0.06, tex: { side: 'bark', top: 'rings' } }, // 까맣게 탄 나무
  ember: { color: 0x4d4350, breakable: true, vary: 0.04, tex: { side: 'ember' } }, // 불빛이 새는 식은 용암
  coral: { color: 0xf08a7c, breakable: true, vary: 0.08, tex: { side: 'coral' } }, // 산호
};

// 맵(테마) 정의 — 존 배치는 인덱스 0=중앙, 1=북, 2=동, 3=남, 4=서
// sky = 지평선 색(안개와 같다), top = 머리 위 하늘색, sun = 햇빛 색, hemi = [하늘빛, 땅빛], fog = [시작, 끝]
// hero = 시작하자마자 남쪽에 보이는 상징물. 나머지 세 방향의 상징물은 marks에 [북, 동, 서]
export const MAP_DEFS = {
  classic: { label: '초원 왕국',   sky: 0xc9ecfb, top: 0x4aa3e6, sun: 0xffedcf, hemi: [0xf4f8ff, 0x8a9a7c], fog: [62, 150], cloud: 0xffffff, skyline: 'meadow',
    zones: ['plaza','snowfield','desert','forest','volcano'], hero: 'palace', marks: ['iceCastle', 'ziggurat', 'fortress'] },
  desert:  { label: '사막 대탐험', sky: 0xffe2b2, top: 0x55b1d8, sun: 0xffe6b8, hemi: [0xfff3dc, 0xb0946c], fog: [58, 150], cloud: 0xfff6e6, skyline: 'dunes',
    zones: ['desert','desert','plaza','desert','volcano'], hero: 'pyramid', marks: ['ziggurat', 'village', 'fortress'] },
  snow:    { label: '눈의 왕국',   sky: 0xe2f0fb, top: 0x74aee4, sun: 0xfff2e0, hemi: [0xf6faff, 0x9fb0c4], fog: [54, 140], cloud: 0xffffff, skyline: 'peaks',
    zones: ['snowfield','snowfield','forest','snowfield','plaza'], hero: 'iceCastle', marks: ['lodge', 'treeVillage', 'village'] },
  volcano: { label: '화산 모험',   sky: 0xf7b277, top: 0x5a4270, sun: 0xffd2a0, hemi: [0xffe4cc, 0x8a6a68], fog: [54, 145], cloud: 0x8a7180, skyline: 'craters',
    zones: ['volcano','desert','plaza','volcano','volcano'], hero: 'volcano', marks: ['ziggurat', 'village', 'fortress'] },
  sky:     { label: '하늘 섬',     sky: 0xd9f1ff, top: 0x3f8fe8, sun: 0xfff0d6, hemi: [0xf6fbff, 0x94a8b8], fog: [66, 160], cloud: 0xffffff, skyline: 'isles',
    zones: ['plaza','snowfield','desert','forest','forest'], hero: 'islands', marks: ['iceCastle', 'ziggurat', 'treeVillage'] },
  ocean:   { label: '바다 마을',   sky: 0xcdf1fb, top: 0x2b97de, sun: 0xfff0d2, hemi: [0xf4fbff, 0x8fa8a0], fog: [64, 155], cloud: 0xffffff, skyline: 'sea',
    zones: ['plaza','forest','desert','desert','snowfield'], hero: 'lighthouse', marks: ['treeVillage', 'shipwreck', 'iceCastle'] },
};

// 꾸미기(모자/펫) 정의
export const HAT_DEFS = { cap:{color:0xc64937,label:'빨간 모자'}, crown:{color:0xffcf59,label:'황금 왕관'}, wizard:{color:0x6b4b99,label:'마법사 모자'}, leaf:{color:0x609a43,label:'새싹 모자'} };
export const PET_DEFS = { chick:{color:0xffcf59,label:'병아리'}, slime:{color:0x9abc45,label:'슬라임'}, ghost:{color:0xfffaf0,label:'유령'}, star:{color:0xf6ac3e,label:'별똥이'} };

const PLAYER = { HX: 0.3, HEIGHT: 1.8, SPEED: 6, JUMP_V: 10.5, GRAVITY: 28, MAX_FALL: 30 };
const WORLD_R = 72; // 아레나 반경 (블록)
const FLY_EDGE = WORLD_R + 6; // 날아서 갈 수 있는 끝
export const WORLD_Y_MIN = -6; // 기반암 층
export const WORLD_Y_MAX = 47; // 건축 높이 한계
// 낮 조명 세기 (three r155+ 물리 단위: 기준값 × π)
const SUN_DAY = 0.88 * Math.PI, HEMI_DAY = 0.8 * Math.PI;

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const keyOf = (x, y, z) => `${x},${y},${z}`;
const parseKey = (k) => k.split(',').map(Number);

// ---------- 순수 함수 (화면·엔진 상태 없이 node 테스트에서 그대로 검증한다) ----------
// 반직선과 세로 캡슐(축 x=cx,z=cz, 높이 y0~y1, 반지름 r)의 첫 교차 거리. 없으면 -1.
// 시작점이 캡슐 안이면 상대가 앞쪽에 있을 때만 0으로 친다 (등지고 쏜 총이 뒤의 큰 좀비에 맞지 않게).
export function rayCapsule(ox, oy, oz, dx, dy, dz, cx, cz, y0, y1, r) {
  const mx = ox - cx, mz = oz - cz;
  const py = Math.max(y0, Math.min(y1, oy));
  if (mx * mx + mz * mz + (oy - py) * (oy - py) <= r * r) {
    return -(mx * dx + mz * dz) + (py - oy) * dy > 0 ? 0 : -1;
  }
  let best = Infinity;
  const a = dx * dx + dz * dz; // 옆면(무한 원기둥)
  if (a > 1e-9) {
    const b = mx * dx + mz * dz, c = mx * mx + mz * mz - r * r, disc = b * b - a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a, y = oy + dy * t;
      if (t >= 0 && y >= y0 && y <= y1) best = t;
    }
  }
  for (const cy of [y0, y1]) { // 위·아래 반구
    const my = oy - cy, b = mx * dx + my * dy + mz * dz, c = mx * mx + my * my + mz * mz - r * r, disc = b * b - c;
    if (disc < 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t >= 0 && t < best) best = t;
  }
  return best === Infinity ? -1 : best;
}

// 문항 자리표: 퀴즈 id와 "처음 만들어진 땅"만으로 정한다 → 학생이 짓거나 부숴도, 다시 접속해도 같은 자리.
// ground(x,z) = 놓아도 되는 칸이면 땅 높이, 아니면 null. avoid = [{x,z,r}] 비켜 갈 곳.
// 문항 수가 바뀌어도 자리가 밀리지 않게 늘 PLAN_COUNT개를 함께 계산한다.
export const PLAN_COUNT = 24;
const SPOT_GAP = 6; // 문항 사이 최소 간격(칸)
export function planQuizSpots({ quizId, count = 0, ground, avoid = [], easy = [], worldR = WORLD_R }) {
  const n = Math.max(PLAN_COUNT, count);
  const used = [];
  const lim = worldR - 2;
  const clamp = (v) => Math.max(-lim, Math.min(lim, v));
  const clear = (x, z, gap) => used.every((p) => Math.hypot(p.x - x, p.z - z) >= gap) && avoid.every((p) => Math.hypot(p.x - x, p.z - z) >= p.r);
  const take = (x, z, y) => { const p = { x, z, y }; used.push(p); return p; };
  function pick(index, salt) {
    const rndFn = mulberry32(hashStr(quizId + ':' + index + ':' + salt));
    for (const gap of [SPOT_GAP, 4, 2.7]) {
      for (let tries = 0; tries < 80; tries++) {
        const ang = rndFn() * Math.PI * 2;
        const radius = 12 + rndFn() * (worldR - 20); // 중앙 성 밖 ~ 외곽까지 넓게 흩뿌림
        const x = clamp(Math.round(Math.cos(ang) * radius)), z = clamp(Math.round(Math.sin(ang) * radius));
        const y = ground(x, z);
        if (y !== null && clear(x, z, gap)) return take(x, z, y);
      }
    }
    // 마지막 수단: 가운데에서 바깥으로 훑어 첫 빈칸
    for (let r = 12; r < lim; r++) for (let k = 0; k < r * 6; k++) {
      const a = (k / (r * 6)) * Math.PI * 2, x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r);
      const y = ground(x, z);
      if (y !== null && clear(x, z, 1)) return take(x, z, y);
    }
    return take(0, 20 + index, 0);
  }
  const pending = [], solved = [];
  for (let i = 0; i < n; i++) {
    if (i === 0 && easy.length) { const e = easy[hashStr(String(quizId)) % easy.length]; pending.push(take(e.x, e.z, e.y)); }
    else pending.push(pick(i, 'pending'));
  }
  for (let i = 0; i < n; i++) solved.push(pick(i, 'solved'));
  return { pending, solved };
}

// 점프 코스 발판 9개 (+ 홀수 발판 옆 받침 1개씩) — 난수 없이 시작점만으로 정해진다
export function courseLayout(sx, sz) {
  const pts = [], cells = [];
  let px = sx, pz = sz, py = 2;
  for (let i = 0; i < 9; i++) {
    pts.push({ x: px, y: py, z: pz });
    cells.push([px, py, pz]);
    if (i % 2 === 1) cells.push([px + 1, py, pz]);
    px += Math.round(Math.cos(i * 0.8) * 3);
    pz += Math.round(Math.sin(i * 0.8) * 3);
    py += 1;
  }
  return { pts, cells };
}

// 좀비 종류별 움직임. 이름이 다르면 피하는 방법도 다르다(속도만 다른 것은 같은 움직임이다).
export const ZOMBIE_MOVES = { 1: 'charge', 2: 'guard', 3: 'intercept', 4: 'flank', 5: 'seek' };
export const CHARGE = { range: 8.5, warn: 0.8, dash: 1.5, dashSpeed: 5.2, rest: 2 }; // 돌진은 학생 걸음(6)보다 느리다
export const GUARD = { half: 3.5, alert: 9, lose: 15 };
const CLOSE = 3; // 이 안에서는 누구나 곧장 다가온다
// 순찰 길: 집을 둘러싼 네모의 i번째 모퉁이
export function patrolCorner(home, i) {
  const k = ((i % 4) + 4) % 4;
  return { x: home.x + (k === 0 || k === 3 ? -GUARD.half : GUARD.half), z: home.z + (k < 2 ? -GUARD.half : GUARD.half) };
}
// z: {x,z,home,aggro,side,mode,modeT,dirX,dirZ} · p: {x,z,vx,vz} → {tx,tz,speed,mode,fixed?,event?}
// mode·modeT·dir는 z에 이어 적는다(돌진의 준비 → 돌진 → 쉬기). canCharge = 사이에 벽이 없다.
export function steerZombie(move, z, p, speed, dt, canCharge = true) {
  const dx = p.x - z.x, dz = p.z - z.z, dist = Math.hypot(dx, dz) || 1e-6;
  const ux = dx / dist, uz = dz / dist;
  if (move === 'charge') {
    z.modeT = (z.modeT || 0) - dt;
    if (z.mode === 'warn') {
      if (z.modeT > 0) return { tx: z.x, tz: z.z, speed: 0, mode: 'warn' };
      z.mode = 'dash'; z.modeT = CHARGE.dash;
    }
    if (z.mode === 'dash') {
      const step = CHARGE.dashSpeed * dt;
      const out = Math.hypot(z.x + z.dirX * step - z.home.x, z.z + z.dirZ * step - z.home.z) > z.aggro; // 세력권 밖으로는 돌진하지 않는다
      if (z.modeT > 0 && !out) return { tx: z.x + z.dirX * 4, tz: z.z + z.dirZ * 4, speed: CHARGE.dashSpeed, mode: 'dash', fixed: true };
      z.mode = 'rest'; z.modeT = CHARGE.rest;
    }
    if (z.mode === 'rest') {
      if (z.modeT > 0) return { tx: z.x, tz: z.z, speed: 0, mode: 'rest' };
      z.mode = 'walk';
    }
    if (dist < CHARGE.range && canCharge) {
      z.mode = 'warn'; z.modeT = CHARGE.warn; z.dirX = ux; z.dirZ = uz; // 방향은 예고 순간에 정해진다 → 옆으로 비키면 피한다
      return { tx: z.x, tz: z.z, speed: 0, mode: 'warn', event: 'warn' };
    }
    return { tx: p.x, tz: p.z, speed, mode: 'walk' };
  }
  let tx = p.x, tz = p.z, mode = 'seek';
  if (dist > CLOSE && move === 'flank') {
    // 곧장 오지 않고 약 55° 비껴 돌아 옆에서 다가온다
    const a = 0.96 * (z.side || 1), c = Math.cos(a), s = Math.sin(a);
    tx = z.x + (ux * c - uz * s) * 3; tz = z.z + (ux * s + uz * c) * 3; mode = 'flank';
  } else if (dist > CLOSE && move === 'intercept') {
    const lead = Math.min(1.6, dist / 4); // 지금 자리가 아니라 곧 도착할 자리를 막는다
    tx = p.x + (p.vx || 0) * lead; tz = p.z + (p.vz || 0) * lead; mode = 'intercept';
  }
  const hd = Math.hypot(tx - z.home.x, tz - z.home.z); // 목표 지점도 세력권 안에 둔다
  if (hd > z.aggro) { tx = z.home.x + ((tx - z.home.x) / hd) * z.aggro; tz = z.home.z + ((tz - z.home.z) / hd) * z.aggro; }
  return { tx, tz, speed, mode };
}

// 한 번에 만나는 종류는 3가지까지. 구역·시간마다 다른 세 종류가 나온다.
export const MAX_KINDS = 3;
const ZOMBIE_TRIOS = [[5, 4, 3], [5, 2, 4], [5, 3, 1], [4, 5, 2], [5, 4, 1], [3, 2, 5]];
const KIND_WEIGHT = { 5: 4, 4: 3, 3: 2, 2: 1.4, 1: 1 };
const KIND_LIMIT = { 1: 1, 2: 3 }; // 거대 좀비는 한 번에 하나만
export const zombieTrio = (i) => ZOMBIE_TRIOS[((i % ZOMBIE_TRIOS.length) + ZOMBIE_TRIOS.length) % ZOMBIE_TRIOS.length];
export function pickZombieKind(active, trioIndex, r01) {
  const kinds = new Set(active), pool = [];
  let room = MAX_KINDS - kinds.size;
  for (const k of zombieTrio(trioIndex)) {
    if (KIND_LIMIT[k] && active.filter((a) => a === k).length >= KIND_LIMIT[k]) continue;
    if (kinds.has(k)) pool.push([k, KIND_WEIGHT[k]]);
    else if (room > 0) { room--; pool.push([k, KIND_WEIGHT[k] * 2]); } // 아직 없는 종류가 먼저 나오기 쉽다
  }
  let r = r01 * pool.reduce((a, [, w]) => a + w, 0);
  for (const [k, w] of pool) { r -= w; if (r < 0) return k; }
  return pool.length ? pool[pool.length - 1][0] : null; // null = 이번에는 쉬어 간다
}

// ---------- 텍스트 스프라이트 ----------
function makeTextSprite(text, { size = 26, color = '#fff', bg = 'rgba(0,0,0,0.45)' } = {}) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = `bold ${size}px sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + 22;
  c.width = w; c.height = size + 18;
  const ctx2 = c.getContext('2d');
  ctx2.fillStyle = bg;
  ctx2.fillRect(0, 0, c.width, c.height);
  ctx2.font = `bold ${size}px sans-serif`;
  ctx2.fillStyle = color;
  ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
  ctx2.fillText(text, c.width / 2, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true, toneMapped: false }));
  sprite.scale.set(c.width / 90, c.height / 90, 1);
  return sprite;
}

// ---------- 자동 화질 ----------
// 화면이 몇 초 내내 느리면 한 단계씩 낮춘다: 해상도 배율 1.5 → 1.25 → 1 → (아주 느릴 때만) 0.8, 보이는 거리는 맨 나중.
// 한참 가벼우면 한 단계 올린다. 올릴 때마다 기다리는 시간을 두 배로 늘리고 다섯 번까지만 — 오르내리며 깜빡이지 않게. 한 번의 긴 멈춤·가려진 탭·불러오는 중은 세지 않는다.
// feed(프레임 간격 ms) → 바뀌었으면 {ratio, short}, 아니면 null
export const QUALITY = { slow: 36, verySlow: 55, fast: 21, window: 2000, minFrames: 8, slowWindows: 2, fastWindows: 6, maxRaises: 5, gap: 1000, warmup: 6000, settle: 1000 };
export function createQuality(top) {
  const Q = QUALITY, ratios = [top, ...[1.25, 1].filter((r) => r < top - 0.01)];
  if (top > 0.8) ratios.push(0.8);
  let at = 0, short = false, raises = 0;
  let wait = Q.warmup, times = [], sum = 0, slowN = 0, fastN = 0;
  const clear = () => { times = []; sum = 0; };
  const restart = (ms) => { clear(); slowN = fastN = 0; wait = Math.max(wait, ms); };
  const now = () => ({ ratio: ratios[at], short });
  function lower(avg) {
    const next = ratios[at + 1], tiny = next === 0.8 && top > 0.8;
    if (next !== undefined && (!tiny || avg > Q.verySlow)) at++;
    else if (!short) short = true;
    else return null;
    restart(Q.settle);
    return now();
  }
  function raise() {
    raises++;
    if (short) short = false; else at--;
    restart(Q.settle);
    return now();
  }
  function feed(ms) {
    if (!(ms > 0)) return null;
    if (ms > Q.gap) { restart(Q.settle); return null; } // 탭이 가려졌거나 기기가 잠깐 멈췄다
    if (wait > 0) { wait -= ms; return null; }
    times.push(ms); sum += ms;
    if (sum < Q.window || times.length < Q.minFrames) return null;
    // 가장 긴 1할은 빼고 평균을 낸다 — 가끔 걸리는 긴 프레임 때문에 낮추지 않는다
    const n = times.length - Math.ceil(times.length * 0.1);
    const avg = times.sort((a, b) => a - b).slice(0, n).reduce((a, b) => a + b, 0) / n;
    clear();
    slowN = avg > Q.slow ? slowN + 1 : 0;
    fastN = avg < Q.fast ? fastN + 1 : 0;
    if (slowN >= Q.slowWindows) { slowN = 0; return lower(avg); }
    if (fastN >= Q.fastWindows * 2 ** raises && raises < Q.maxRaises && (at > 0 || short)) return raise();
    return null;
  }
  return { feed, restart: () => restart(Q.settle), now };
}

// ---------- 캐릭터 (복셀 토이 캐릭터 — 부품은 배치 렌더러가 그린다) ----------
// 반환 그룹: position = 발 위치, rotation.y = 바라보는 방향(+Z가 정면)
function buildCharacter(batch, avatarKey, name) {
  const g = new THREE.Group();
  const inst = batch.add(VOX.buildCharacter(avatarKey), { scale: VOX.CHAR_SCALE });
  g.add(inst.node);
  const tag = makeTextSprite(name, { size: 24 });
  tag.position.y = 2.32;
  g.add(tag);
  g.userData = {
    inst, body: inst.node, tag,
    armL: inst.joints.armL, armR: inst.joints.armR, legL: inst.joints.legL, legR: inst.joints.legR,
    phase: 0, hatInst: null, petInst: null, petT: 0, emoteSprite: null,
    avatarKey, size: 1, gear: null, gearT: Math.random() * 9, lean: 0, look: { fly: false, fold: 0, calm: false, slim: 0 },
  };
  return g;
}
// 레벨에 맞는 몸집과 칭호 장비 (보이는 것만 — 부딪히는 몸은 그대로)
function dressCharacter(batch, g, level) {
  const u = g.userData, rank = rankOf(level);
  u.size = statsOf(level).size;
  u.body.scale.setScalar(VOX.CHAR_SCALE * u.size);
  if (!u.gear || u.gear.rank !== rank) {
    if (u.gear) u.gear.remove();
    u.gear = wearGear(batch, u.inst, rank, u.avatarKey);
  }
  u.tag.position.y = Math.max(2.32, u.gear.top * VOX.CHAR_SCALE * u.size + 0.25); // 투구·날개 위로
}

const _tumble = { turn: 0, tuck: 0 };
// 몸짓: 구르기는 몸 가운데를 축으로 한 바퀴, 대시와 비행은 앞으로 기울인다. p = 구르기·대시가 나아간 정도(0~1)
function poseCharacter(g, state, p, moving, dt) {
  const u = g.userData, b = u.body, s = VOX.CHAR_SCALE * u.size, half = u.inst.model.size[1] * s / 2;
  const { turn, tuck } = state === 'roll' ? tumbleAt(p, _tumble) : ((_tumble.turn = _tumble.tuck = 0), _tumble);
  const to = state === 'dash' ? 0.5 : state === 'fly' ? (moving ? 0.42 : 0.12) : 0;
  u.lean += (to - u.lean) * Math.min(1, dt * (state === 'dash' ? 30 : 12));
  const a = turn + u.lean, h = half * (1 - 0.3 * tuck), c = Math.cos(a), n = Math.sin(a);
  b.scale.set(s * (1 + 0.1 * tuck), s * (1 - 0.3 * tuck), s * (1 + 0.1 * tuck));
  b.rotation.x = a;
  // 웅크린 몸이 땅 위를 굴러가게 가운데의 높이를 맞춘다 (서면 키의 절반, 누우면 몸 두께의 절반)
  const mid = tuck > 0 ? Math.max(h * Math.abs(c) + 0.3 * s * Math.abs(n), 0.34) : h;
  b.position.set(0, mid - h * c, -h * n);
  if (tuck > 0) { u.legL.rotation.x = u.legR.rotation.x = -1.7 * tuck; u.armL.rotation.x = u.armR.rotation.x = -1.3 * tuck; }
  else if (state === 'dash') { u.legL.rotation.x = -0.9; u.legR.rotation.x = 0.9; u.armL.rotation.x = u.armR.rotation.x = 1; }
  else if (state === 'fly') { const k = Math.sin(u.gearT * 5) * 0.1; u.legL.rotation.x = 0.28 + k; u.legR.rotation.x = 0.28 - k; u.armL.rotation.x = u.armR.rotation.x = 0.5; }
  u.armL.rotation.z = state === 'fly' ? 0.5 : 0; u.armR.rotation.z = -u.armL.rotation.z; // 총을 든 팔은 뒤이어 hands.pose가 고친다
}

function animateCharacter(g, moving, dt) {
  const u = g.userData;
  if (u.gear) { u.gearT += dt; u.gear.animate(u.gearT, u.look); }
  u.phase = moving ? u.phase + dt * 9 : u.phase * 0.8;
  const swing = Math.sin(u.phase) * (moving ? 0.7 : 0.05);
  u.armL.rotation.x = swing; u.armR.rotation.x = -swing;
  u.legL.rotation.x = -swing; u.legR.rotation.x = swing;
  // 펫 둥둥 애니메이션 (모델 전체가 움직인다)
  if (u.petInst) {
    u.petT += dt;
    u.petInst.node.position.y = 1.2 + Math.sin(u.petT * 2.4) * 0.08;
  }
}

// ---------- 엔진 본체 ----------
export function createEngine({ canvas, classSeed, avatarKey, playerName, mapKey = 'classic' }) {
  const mapId = MAP_DEFS[mapKey] ? mapKey : 'classic';
  let calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const map = MAP_DEFS[mapId];

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const quality = createQuality(Math.min(devicePixelRatio || 1, 1.5));
  renderer.setPixelRatio(quality.now().ratio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // 모델 재질에만 적용(지형·무광 재질은 toneMapped=false)
  renderer.toneMappingExposure = 0.9;
  const scene = new THREE.Scene();
  // 지평선 색(= 안개 색)과 머리 위 색. 하늘은 이 둘을 잇는 그러데이션이다
  const dayColor = new THREE.Color(map.sky), dayTop = new THREE.Color(map.top);
  const nightColor = new THREE.Color(0x1d2450), nightTop = new THREE.Color(0x070a22);
  const bgColor = dayColor.clone(), topColor = dayTop.clone();
  scene.background = bgColor; // 낮/밤 보간을 위해 매 프레임 색을 갱신한다
  scene.fog = new THREE.Fog(map.sky, map.fog[0], map.fog[1]);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 260);

  // 따뜻한 해 + 하늘/땅 반구광 (그림자 맵 없음 — 땅의 그늘은 지형 메셔가 굽고, 움직이는 것은 발밑 원반으로)
  // 시작 카메라는 북쪽 뒤에서 남쪽을 본다 → 해가 뒤쪽 왼편에 있어 처음 보는 면이 모두 햇빛을 받는다
  const sunDir = new THREE.Vector3(...SUN_DIR).normalize();
  const hemi = new THREE.HemisphereLight(map.hemi[0], map.hemi[1], HEMI_DAY);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(map.sun, SUN_DAY);
  sun.position.set(...SUN_DIR);
  scene.add(sun);

  // 장식용 난수 — 게임 난수(rnd) 순서를 건드리지 않는 별도 생성기
  const decoRnd = mulberry32((classSeed ^ 0x5bd1e995) >>> 0);

  // 하늘: 늘 카메라를 감싸는 돔. 지형을 다 그린 뒤 빈 곳에만 칠한다(renderOrder)
  // 그러데이션은 꼭짓점에서 계산해 픽셀마다 하는 일이 거의 없다 (느린 태블릿 배려)
  const skyVert = 'vColor = pow(max(vColor, 0.0), vec3(1.0 / 2.2)); vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww;'; // 화면용 색 변환도 꼭짓점에서
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { uTop: { value: topColor }, uLow: { value: bgColor }, uSun: { value: sunDir }, uSunColor: { value: new THREE.Color(map.sun) }, uDay: { value: 1 } },
    vertexShader: `varying vec3 vColor; uniform vec3 uTop, uLow, uSun, uSunColor; uniform float uDay;
      void main() {
        vec3 d = normalize(position);
        float s = max(dot(d, uSun), 0.0);
        vColor = mix(uLow, uTop, 1.0 - pow(1.0 - clamp(d.y, 0.0, 1.0), 2.6)) + uSunColor * (pow(s, 6.0) * 0.16 + pow(s, 30.0) * 0.2) * uDay;
        ${skyVert}
      }`,
    fragmentShader: `varying vec3 vColor;
      void main() { gl_FragColor = vec4(vColor, 1.0); }`,
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), skyMat);
  skyMesh.frustumCulled = false; skyMesh.renderOrder = 5; skyMesh.matrixAutoUpdate = false;
  scene.add(skyMesh);
  // 계단 모양 해와 달 — 네모를 겹쳐 둥글게 (달은 해의 반대편, 하나씩만 보인다)
  const orb = (dir, r, core, halo) => {
    const u = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), v = dir.clone().cross(u), pos = [], col = [], idx = [];
    for (const [k, hex] of [[1.5, halo], [1, core]]) for (const [w, h] of [[1, 0.42], [0.8, 0.72], [0.42, 1]]) {
      const o = pos.length / 3, c = new THREE.Color(hex);
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = dir.clone().addScaledVector(u, a * w * r * k).addScaledVector(v, b * h * r * k); pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); }
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, depthWrite: false, vertexColors: true, fog: false, toneMapped: false,
      vertexShader: `varying vec3 vColor; void main() { vColor = color; ${skyVert} }`,
      fragmentShader: 'varying vec3 vColor; void main() { gl_FragColor = vec4(vColor, 1.0); }',
    }));
    m.frustumCulled = false; m.renderOrder = 6; m.matrixAutoUpdate = false;
    scene.add(m);
    return m;
  };
  const sunOrb = orb(sunDir, 0.1, 0xfffbe4, new THREE.Color(map.sun).lerp(dayTop, 0.3).getHex());
  const moonOrb = orb(new THREE.Vector3(-sunDir.x, sunDir.y, -sunDir.z), 0.075, 0xe4eaff, 0x39427a);

  // 구름 (장식): 넓적한 상자를 여러 개 겹친 뭉게구름 → 인스턴스 메시 1개. 아주 천천히 흘러간다
  const cloudDay = new THREE.Color(map.cloud), cloudNight = new THREE.Color(0x2a3158);
  const cloudMat = new THREE.MeshBasicMaterial({ color: map.cloud, toneMapped: false, fog: false, vertexColors: true });
  const cloudGeo = new THREE.BoxGeometry(1, 1, 1);
  {
    // 면마다 밝기를 달리해 납작해 보이지 않게: 윗면 밝게, 아랫면은 하늘빛 그늘
    const c = new Float32Array(24 * 3), low = new THREE.Color(map.sky).lerp(new THREE.Color(map.top), 0.35);
    const FACE = [0.93, 0.98, 1, 0, 0.95, 0.9];
    for (let i = 0; i < 24; i++) { const k = FACE[i >> 2]; for (let j = 0; j < 3; j++) c[i * 3 + j] = k ? k : [low.r, low.g, low.b][j] * 0.35 + 0.6; }
    cloudGeo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  const cloudList = VOX.cloudField(map.skyline);
  const cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudList.length);
  {
    const m = new THREE.Matrix4(), tint = new THREE.Color();
    cloudList.forEach((b, i) => {
      m.makeScale(b.w, b.h, b.d); m.setPosition(b.x, b.y + b.h / 2, b.z);
      cloudMesh.setMatrixAt(i, m); cloudMesh.setColorAt(i, tint.setScalar(b.tone));
    });
    cloudMesh.computeBoundingSphere();
  }
  cloudMesh.name = 'clouds';
  scene.add(cloudMesh);

  // 먼 풍경: 세상 밖으로 이어지는 땅·산·바다를 큰 블록으로 그린 메시 1개 (들어갈 수 없는 배경)
  const farMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
  {
    const green = mapId === 'snow' ? 0xe3eff8 : 0x7db95e;
    const zoneLook = { plaza: green, forest: green, snowfield: 0xe3eff8, desert: 0xe9c27a, volcano: 0x5f5966 };
    const d = VOX.buildSkyline(map.skyline, { inner: WORLD_R, haze: map.sky, floorAt: (x, z) => zoneLook[map.zones[z < -Math.abs(x) ? 1 : x > Math.abs(z) ? 2 : z > Math.abs(x) ? 3 : 4]] });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
    g.setAttribute('color', new THREE.BufferAttribute(d.color, 3));
    g.setIndex(new THREE.BufferAttribute(d.index, 1));
    const far = new THREE.Mesh(g, farMat);
    far.frustumCulled = false; far.matrixAutoUpdate = false; far.renderOrder = 4; far.name = 'skyline';
    scene.add(far);
  }

  // 별 (밤에만 표시)
  const starGeo = new THREE.BufferGeometry();
  {
    const n = 140, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = decoRnd() * Math.PI * 2, e = decoRnd() * Math.PI * 0.45 + 0.12;
      const r = 118;
      arr[i * 3] = Math.cos(a) * Math.cos(e) * r;
      arr[i * 3 + 1] = Math.sin(e) * r;
      arr[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  }
  const stars = new THREE.Points(starGeo,
    new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9, toneMapped: false }));
  stars.visible = false;
  scene.add(stars);

  // ---------- 복셀 월드 ----------
  // 고정 격자 저장소(타입 id) + 청크 메셔. blocks는 기존 코드/테스트용 Map 모양 창구다.
  const store = createVoxelStore({ R: WORLD_R, yMin: WORLD_Y_MIN, yMax: WORLD_Y_MAX, chunk: 24, blockTypes: BLOCK_TYPES, seed: classSeed | 0, oneMesh: true });
  const ID = store.idOf;
  const typeAt = (x, y, z) => store.names[store.get(x, y, z)]; // 비어 있으면 undefined
  const blocks = {
    get(key) { const p = parseKey(key); return typeAt(p[0], p[1], p[2]); },
    has(key) { const p = parseKey(key); return store.get(p[0], p[1], p[2]) !== 0; },
    get size() { return store.size; },
    forEach(cb) { store.forEach((x, y, z, id) => cb(store.names[id], keyOf(x, y, z))); },
    *entries() { const out = []; store.forEach((x, y, z, id) => out.push([keyOf(x, y, z), store.names[id]])); yield* out; },
    *keys() { for (const e of this.entries()) yield e[0]; },
    [Symbol.iterator]() { return this.entries(); },
  };
  const rnd = mulberry32(classSeed);

  function setBlock(x, y, z, type) { store.set(x, y, z, type ? ID[type] : 0); }

  // 모델 배치(도형별 인스턴스 메시) — 렌더 직전에 인스턴스 행렬을 갱신한다
  const batch = createModelBatch(scene, { surfaceBelow, cullDistance: 140 });
  scene.onBeforeRender = () => batch.update(camera);
  // 아래 블록 윗면 높이(그림자 원반용). 14칸 안에 없으면 null
  function surfaceBelow(x, y, z) {
    const bx = Math.round(x), bz = Math.round(z);
    let by = Math.min(Math.floor(y + 0.45), store.topY(bx, bz, WORLD_Y_MIN - 1));
    const stop = Math.max(WORLD_Y_MIN, Math.floor(y) - 14);
    for (; by >= stop; by--) if (store.isSolid(bx, by, bz)) return by + 0.5;
    return null;
  }

  // ---------- 맵/존 ----------
  const ZONE_CENTERS = [
    { x: 0, z: 0 }, { x: 0, z: -46 }, { x: 46, z: 0 }, { x: 0, z: 46 }, { x: -46, z: 0 },
  ]; // 0=중앙, 1=북, 2=동, 3=남, 4=서
  function zoneIndexAt(x, z) {
    if (Math.hypot(x, z) <= 20) return 0; // 중앙 광장 반경
    const ax = Math.abs(x), az = Math.abs(z);
    if (z < -ax) return 1; // 북
    if (x > az) return 2; // 동
    if (z > ax) return 3; // 남
    if (x < -az) return 4; // 서
    return x >= 0 ? 2 : 4; // 대각 경계선은 동/서로 귀속
  }
  function zoneAt(x, z) { return map.zones[zoneIndexAt(x, z)]; }
  // 존별 지표 / 겉흙(y=-1) / 속흙(y=-2) / 깊은 암반(y=-3..-5)
  const GREEN = mapId === 'snow' ? 'frost' : 'grass'; // 눈의 왕국은 숲도 광장도 눈밭이다
  const ZONE_FLOOR = { plaza: GREEN, snowfield: 'frost', desert: 'sand', forest: GREEN, volcano: 'basalt' };
  const ZONE_SOIL = { plaza: ['dirt', 'dirt'], snowfield: ['frost', 'dirt'], desert: ['sand', 'sandstone'], forest: ['dirt', 'dirt'], volcano: ['basalt', 'basalt'] };
  const ZONE_ROCK = { plaza: 'stone', snowfield: 'stone', desert: 'sandstone', forest: 'stone', volcano: 'basalt' };

  // 결정적 셀 노이즈 — 모든 학생이 같은 지형을 본다
  function cellNoise(x, z) {
    let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263)) ^ classSeed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function cellNoise3(x, y, z) { return cellNoise(x + Math.imul(y, 7919), z - Math.imul(y, 104729)); }
  // 부드러운 값 노이즈 (언덕 높이용)
  function valueNoise(x, z, scale, salt) {
    const fx = x / scale, fz = z / scale;
    const x0 = Math.floor(fx), z0 = Math.floor(fz);
    const tx = fx - x0, tz = fz - z0;
    const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
    const a = cellNoise(x0 + salt, z0), b = cellNoise(x0 + 1 + salt, z0);
    const c = cellNoise(x0 + salt, z0 + 1), d = cellNoise(x0 + 1 + salt, z0 + 1);
    return (a + (b - a) * sx) * (1 - sz) + (c + (d - c) * sx) * sz;
  }
  // 섬 맵(하늘·바다): 그 칸이 땅 가장자리에서 얼마나 안쪽인가 (0보다 작으면 허공/바다). 다른 맵은 늘 땅이다
  const ISLETS = [[54, 54], [-54, -54], [54, -54], [-54, 54]]; // 보물 상자가 놓이는 구석 섬
  function landDepth(x, z) {
    if (mapId !== 'sky' && mapId !== 'ocean') return 99;
    const w = (valueNoise(x, z, 5, 911) - 0.5) * 3;
    let m = 24 - Math.hypot(x, z);
    for (let i = 1; i < 5; i++) m = Math.max(m, 18 - Math.hypot(x - ZONE_CENTERS[i].x, z - ZONE_CENTERS[i].z));
    for (const c of ISLETS) m = Math.max(m, 9 - Math.hypot(x - c[0], z - c[1]));
    return m + w;
  }

  // 맵마다 다른 건축 재료: 성벽·띠·지붕·꼭대기 장식·길·나무
  const KIT = {
    classic: { wall: 'marble', trim: 'slate', cap: 'slate', tip: 'gold', road: 'cobble', tree: 'oak', house: ['marble', 'roof'] },
    desert: { wall: 'sandstone', trim: 'clay', cap: 'clay', tip: 'gold', road: 'clay', tree: 'palm', house: ['sandstone', 'clay'] },
    snow: { wall: 'stone', trim: 'ice', cap: 'snow', tip: 'crystal', road: 'cobble', tree: 'pine', house: ['wood', 'snow'] },
    volcano: { wall: 'basalt', trim: 'ember', cap: 'obsidian', tip: 'ruby', road: 'cobble', tree: 'char', house: ['clay', 'obsidian'] },
    sky: { wall: 'marble', trim: 'gold', cap: 'slate', tip: 'diamond', road: 'marble', tree: 'pink', house: ['marble', 'slate'] },
    ocean: { wall: 'plank', trim: 'wood', cap: 'roof', tip: 'lamp', road: 'plank', tree: 'palm', house: ['marble', 'roof'] },
  }[mapId];

  const crownPoints = []; // 왕관 지점 (중앙 타워 꼭대기 gold 좌표)
  const courseDefs = []; // 타임어택 코스 {cx, cz, pts, cells, start, goal} (plaza 점프코스)
  const SPAWN = { x: 0, y: 3, z: 9 }; // 시작 지점: 성 안뜰에서 남쪽 성문을 바라본다
  const MONUMENT = { x: 6, z: 10 }; // 우리 반 탑 자리 (성문 옆 — 시작할 때 화면 왼쪽에 보인다)
  const clampW = (v) => Math.max(-WORLD_R + 2, Math.min(WORLD_R - 2, v));
  function zoneSpot(cx, cz, r) {
    return [clampW(cx + Math.floor(rnd() * (r * 2 + 1)) - r), clampW(cz + Math.floor(rnd() * (r * 2 + 1)) - r)];
  }
  const setIfEmpty = (x, y, z, type) => { if (store.get(x, y, z) === 0) setBlock(x, y, z, type); };
  // 나무 — 맵과 땅에 따라 모양이 다르다. 잎은 둥근 덩어리에서 군데군데를 덜어 내 뭉게뭉게하게 만든다
  function clump(cx, cy, cz, rx, ry, top, mid, low) {
    const R0 = Math.ceil(rx), Y0 = Math.ceil(ry);
    for (let dy = -Y0; dy <= Y0; dy++) for (let dx = -R0; dx <= R0; dx++) for (let dz = -R0; dz <= R0; dz++) {
      const d = (dx * dx + dz * dz) / (rx * rx) + (dy * dy) / (ry * ry), n = cellNoise3(cx + dx, cy + dy, cz + dz);
      if (d > 1 || (d > 0.62 && n < 0.3)) continue;
      setIfEmpty(cx + dx, cy + dy, cz + dz, dy > ry * 0.3 ? top : dy < -ry * 0.35 ? low : n > 0.72 ? top : mid);
    }
  }
  function genTree(tx, tz, h, kind, base = 0) {
    const trunk = kind === 'char' ? 'char' : 'wood', n = cellNoise(tx, tz);
    const stem = (to) => { for (let y = 1; y <= to; y++) setBlock(tx, base + y, tz, trunk); };
    const top = base + h;
    if (kind === 'pine') { // 눈 쌓인 전나무: 위로 갈수록 좁아지는 층
      stem(h + 2);
      for (let k = 0; k < 4; k++) {
        const y = top - 1 + k, r = [2.3, 1.5, 1.5, 1][k];
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (Math.hypot(dx, dz) <= r && (dx || dz)) setIfEmpty(tx + dx, y, tz + dz, 'leafSnow');
      }
      setBlock(tx, top + 3, tz, 'leafSnow'); setBlock(tx, top + 4, tz, 'snow');
    } else if (kind === 'palm') { // 야자: 살짝 휜 줄기 + 사방으로 늘어진 잎
      const [bx, bz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(n * 4)], H = h + 2;
      for (let y = 1; y <= H; y++) { const k = y > H * 0.55 ? 1 : 0; setBlock(tx + bx * k, base + y, tz + bz * k, 'wood'); }
      const cx = tx + bx, cz = tz + bz, cy = base + H + 1;
      setBlock(cx, cy, cz, 'leafLight');
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        setIfEmpty(cx + dx, cy, cz + dz, 'leaf'); setIfEmpty(cx + dx * 2, cy, cz + dz * 2, 'leafLight'); setIfEmpty(cx + dx * 3, cy - 1, cz + dz * 3, 'leaf');
      }
      for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { setIfEmpty(cx + dx, cy - 1, cz + dz, 'leafDark'); setIfEmpty(cx + dx * 2, cy - 2, cz + dz * 2, 'leaf'); }
    } else if (kind === 'cactus') { // 선인장: 굵은 줄기 + 위로 꺾인 팔
      for (let y = 1; y <= h; y++) setBlock(tx, base + y, tz, 'cactus');
      const [ax, az] = n < 0.5 ? [1, 0] : [0, 1];
      if (h >= 3) { setIfEmpty(tx + ax, base + 2, tz + az, 'cactus'); setIfEmpty(tx + ax, base + 3, tz + az, 'cactus'); }
      if (h >= 4) setIfEmpty(tx - ax, base + 3, tz - az, 'cactus');
    } else if (kind === 'char') { // 불탄 나무: 잎 없이 갈라진 가지
      stem(h + 2);
      const [ax, az] = n < 0.5 ? [1, 0] : [0, 1];
      setIfEmpty(tx + ax, top, tz + az, 'char'); setIfEmpty(tx + ax * 2, top + 1, tz + az * 2, 'char'); setIfEmpty(tx + ax * 2, top + 2, tz + az * 2, 'char');
      setIfEmpty(tx - ax, top + 1, tz - az, 'char'); setIfEmpty(tx - ax * 2, top + 2, tz - az * 2, n > 0.7 ? 'ember' : 'char');
    } else if (kind === 'pink') { // 꽃나무
      stem(h); clump(tx, top + 1, tz, 2.6, 1.9, 'leafPink', 'leafPink', 'leafPink');
    } else { // 둥근 활엽수 / 키 큰 포플러
      stem(h);
      if (n < 0.28) clump(tx, top + 2, tz, 1.7, 3.2, 'leafLight', 'leaf', 'leafDark');
      else clump(tx, top + 1, tz, n > 0.75 ? 2.9 : 2.4, 1.9, 'leafLight', 'leaf', 'leafDark');
    }
  }
  const treeFor = (kind, x, z) => {
    if (kind === 'snowfield') return 'pine';
    if (kind === 'volcano') return 'char';
    if (kind === 'desert') return cellNoise(x + 9, z - 5) < 0.3 ? 'palm' : 'cactus';
    if (KIT.tree === 'pink') return cellNoise(x + 9, z - 5) < 0.6 ? 'pink' : 'oak';
    return KIT.tree === 'char' ? 'oak' : KIT.tree;
  };
  // 비워 둘 자리: 중앙 성, 사방으로 난 길, 상징물 둘레, 허공·바다
  function reserved(x, z, pad = 0) {
    if (Math.max(Math.abs(x), Math.abs(z)) <= 13 + pad || Math.min(Math.abs(x), Math.abs(z)) <= 5 + pad || landDepth(x, z) < 2 + pad) return true;
    for (let i = 1; i < 5; i++) if (Math.max(Math.abs(x - ZONE_CENTERS[i].x), Math.abs(z - ZONE_CENTERS[i].z)) <= (i === 3 ? 15 : 10) + pad) return true;
    return false;
  }

  // 존별 자연물·작은 구조물 (존 중심 좌표 기준, 상징물과 길은 비켜 간다)
  function genZone(kind, cx, cz) {
    const center = cx === 0 && cz === 0;
    if (kind === 'plaza') {
      // 점프 코스 자리는 큰 건물이 다 선 뒤 placeCourses가 정한다 — 탑이나 요새에 파묻히지 않게
      courseDefs.push({ cx, cz });
      // 왕관 탑: 기둥 높이 8 + 꼭대기 gold
      for (let y = 1; y <= 8; y++) setBlock(cx, y, cz, y % 4 === 0 ? KIT.trim : KIT.wall);
      setBlock(cx, 9, cz, 'gold');
      crownPoints.push({ x: cx, y: 9, z: cz });
    }
    if (center) return; // 성 안뜰은 genCastle이 꾸민다
    const spots = (n, r, pad, fn) => { for (let i = 0; i < n; i++) { const [x, z] = zoneSpot(cx, cz, r); if (!reserved(x, z, pad) && floorOk(x, z)) fn(x, z, i); } };
    spots(kind === 'forest' ? 34 : kind === 'volcano' ? 12 : 16, 19, 1, (x, z) => genTree(x, z, 3 + Math.floor(cellNoise(x, z + 3) * 2.6), treeFor(kind, x, z)));
    if (kind === 'snowfield') {
      spots(12, 18, 0, (x, z) => { for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (floorOk(x + dx, z + dz) && dx * dz === 0) setBlock(x + dx, 0, z + dz, 'ice'); });
      spots(5, 18, 0, (x, z) => { setBlock(x, 1, z, 'snow'); setBlock(x, 2, z, 'snow'); setIfEmpty(x + 1, 1, z, 'snow'); });
    } else if (kind === 'desert') {
      spots(4, 18, 1, (x, z) => { for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { setBlock(x + dx, -1, z + dz, 'sand'); setBlock(x + dx, 0, z + dz, 'water'); } setBlock(x, -1, z, 'sand'); }); // 오아시스
      spots(6, 18, 0, (x, z) => { for (let y = 1; y <= 3; y++) setIfEmpty(x, y, z, y === 3 ? 'clay' : 'sandstone'); setIfEmpty(x + 1, 1, z, 'sandstone'); }); // 바람에 깎인 바위
    } else if (kind === 'volcano') {
      spots(7, 18, 2, (x, z) => { for (let dx = 0; dx < 3; dx++) for (let dz = 0; dz < 2; dz++) setBlock(x + dx, 0, z + dz, 'lava'); }); // 용암 웅덩이
      spots(9, 18, 0, (x, z, i) => { const h = 2 + (i % 4); for (let y = 1; y <= h; y++) setBlock(x, y, z, 'basalt'); for (let y = 1; y < h; y++) setIfEmpty(x + 1, y, z, y === 1 ? 'ember' : 'basalt'); }); // 현무암 기둥
      spots(4, 18, 0, (x, z) => { setBlock(x, 1, z, 'gold'); setBlock(x + 1, 1, z, 'gold'); });
    }
    spots(4, 17, 0, (x, z) => { if (store.get(x, 1, z) === 0) setBlock(x, 1, z, 'crate'); }); // 상자
  }

  // ---------- 대형 랜드마크 (맵을 매우 복잡하게: 성 · 신전 · 미로 · 광맥 · 다리) ----------
  const inBounds = (x, z) => Math.abs(x) < WORLD_R - 1 && Math.abs(z) < WORLD_R - 1;
  function put(x, y, z, type) { if (inBounds(x, z) && y >= 1) setBlock(x, y, z, type); }
  const floorOk = (x, z) => { const t = inBounds(x, z) && typeAt(x, 0, z); return !!t && !BLOCK_TYPES[t].swim && !BLOCK_TYPES[t].hazard; }; // 디딜 땅이 있는 칸
  // 벽/기둥 상자 (속을 비우면 hollow=true)
  function box(x0, y0, z0, x1, y1, z1, type, hollow) {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      if (hollow && x > x0 && x < x1 && z > z0 && z < z1 && y > y0 && y < y1) continue;
      put(x, y, z, type);
    }
  }
  // 뾰족지붕: 한 층마다 half가 1씩 줄어드는 계단식 지붕 + 꼭대기 장식
  function spire(cx, y, cz, half, step, type, tip) {
    let yy = y;
    for (let r = half; r >= 0; r--) for (let k = 0; k < (r === half ? 1 : step); k++) { box(cx - r, yy, cz - r, cx + r, yy, cz + r, type, r > 1 && k === 0 ? false : r > 1); yy++; }
    if (tip) put(cx, yy, cz, tip);
    return yy;
  }
  // 성탑: 벽 + 가로띠 + 창 + 뾰족지붕
  function keepTower(cx, cz, h, wall, trim, cap, tip, r = 1, step = 1) {
    for (let y = 1; y <= h; y++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.abs(dx) < r && Math.abs(dz) < r) continue;
      const win = (dx === 0 || dz === 0) && y > 2 && y % 4 === 3;
      put(cx + dx, y, cz + dz, win ? 'glass' : y === h || y === 1 ? trim : wall);
    }
    return spire(cx, h + 1, cz, r + 1, step, cap, tip);
  }
  // 집: 앞(-z)에 문이 있는 네모집 + 맞배지붕
  function cottage(x, z, w, d, wall, roof, y0 = 0) {
    for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) for (let y = 1; y <= 3; y++) {
      const ex = dx === 0 || dx === w - 1, ez = dz === 0 || dz === d - 1;
      if (!ex && !ez) continue;
      if (dz === 0 && dx === w >> 1 && y <= 2) continue; // 문
      put(x + dx, y0 + y, z + dz, ex && ez ? 'wood' : y === 2 && (dx === 1 || dx === w - 2 || (ex && dz === d >> 1)) ? 'glass' : wall);
    }
    for (let k = 0; k * 2 <= w + 1; k++) for (let dz = -1; dz <= d; dz++) {
      for (const dx of [k - 1, w - k]) if (dx >= -1 && dx <= w && k - 1 <= w - k) put(x + dx, y0 + 4 + k, z + dz, roof);
      if (dz === 0 || dz === d - 1) for (let dx = k; dx < w - k; dx++) put(x + dx, y0 + 4 + k, z + dz, wall);
    }
  }
  // 언덕 높이(칸별) — 구조물 배치가 끝난 뒤 genHills가 채운다. 그 전에는 전부 0(평지)
  const GN = 2 * WORLD_R + 1;
  const hillH = new Int8Array(GN * GN);
  const hillAt = (x, z) => (Math.abs(x) > WORLD_R || Math.abs(z) > WORLD_R ? 0 : hillH[(x + WORLD_R) * GN + (z + WORLD_R)]);
  // 지표 광맥 덩어리 (작은 보석 언덕) — 채굴 보상용. 그 칸의 지면 높이 위에 쌓는다
  function oreVein(cx, cz, type, n) {
    for (let i = 0; i < n; i++) {
      const dx = Math.floor(rnd() * 3) - 1, dz = Math.floor(rnd() * 3) - 1;
      const hh = 1 + Math.floor(rnd() * 2);
      if (!floorOk(cx + dx, cz + dz) || store.get(cx + dx, hillAt(cx + dx, cz + dz) + 1, cz + dz)) continue; // 허공·물·건물 위에는 놓지 않는다
      const base = hillAt(cx + dx, cz + dz);
      for (let y = 1; y <= hh; y++) put(cx + dx, base + y, cz + dz, type);
    }
  }
  // 공중 다리 (from→to를 잇는 판자 통로 + 난간)
  function skyBridge(x0, z0, x1, z1, y, type) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0));
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps);
      const z = Math.round(z0 + ((z1 - z0) * i) / steps);
      for (let w = -1; w <= 1; w++) {
        const bx = x + (Math.abs(x1 - x0) >= Math.abs(z1 - z0) ? 0 : w);
        const bz = z + (Math.abs(x1 - x0) >= Math.abs(z1 - z0) ? w : 0);
        put(bx, y, bz, type);
        if (Math.abs(w) === 1 && i % 3 === 0) put(bx, y + 1, bz, 'wood'); // 난간 기둥
      }
    }
  }

  const RC = 12; // 중앙 성벽 반경
  // ── 중앙 성: 남쪽은 낮은 담과 넓은 성문(바깥 풍경이 보인다), 나머지는 높은 벽과 탑 ──
  function genCastle() {
    const K = KIT;
    for (let t = -RC; t <= RC; t++) {
      for (const [x, z] of [[t, -RC], [RC, t], [-RC, t]]) { // 북·동·서 벽 (가운데 3칸은 성문)
        if (Math.abs(t) <= 1) continue;
        for (let y = 1; y <= 4; y++) put(x, y, z, y === 4 ? K.trim : K.wall);
        if (t % 2 === 0) put(x, 5, z, K.wall);
      }
      if (Math.abs(t) >= 6) { put(t, 1, RC, K.wall); if (t % 2 === 0) put(t, 2, RC, K.trim); } // 남쪽 낮은 담
    }
    for (const sx of [-RC, RC]) { keepTower(sx, -RC, 9, K.wall, K.trim, K.cap, K.tip); keepTower(sx, RC, 5, K.wall, K.trim, K.cap, K.tip); }
    for (const sx of [-1, 1]) genGatePost(sx);
    // 안뜰 둘레의 나무와 등불 (앞쪽 시야는 비운다)
    for (const [x, z] of [[-8, 1], [8, -2], [-7, -8], [7, -8]]) genTree(x, z, 3, treeFor(map.zones[0], x, z));
    for (const [x, z] of [[-7, 10], [-3, -5], [3, -5]]) { put(x, 1, z, K.trim); put(x, 2, z, 'lamp'); }
    put(-9, 1, 8, 'crate'); put(-9, 1, 9, 'crate'); put(-9, 2, 9, 'crate');
  }
  // 성문 기둥: 맵마다 다른 윤곽 (문은 9칸 너비, 위를 막지 않아 멀리 있는 상징물이 보인다)
  function genGatePost(s) {
    const K = KIT, x = s * 5, z = RC, col = (y0, y1, t) => { for (let y = y0; y <= y1; y++) put(x, y, z, t); };
    if (mapId === 'desert') { // 끝이 금빛인 오벨리스크
      box(x - 1, 1, z - 1, x + 1, 1, z + 1, 'clay'); col(2, 6, 'sandstone'); put(x, 4, z, 'clay'); put(x, 7, z, 'gold');
    } else if (mapId === 'snow') { // 얼음 기둥 + 눈 모자
      box(x, 1, z - 1, x, 2, z + 1, 'ice'); col(1, 5, 'ice'); put(x, 6, z, 'crystal'); put(x + s, 1, z, 'snow'); put(x, 3, z - 1, 'snow'); put(x, 3, z + 1, 'snow');
    } else if (mapId === 'volcano') { // 안으로 굽은 현무암 뿔
      box(x, 1, z - 1, x + s, 2, z + 1, 'basalt'); col(1, 5, 'basalt'); put(x, 3, z, 'ember'); put(x - s, 6, z, 'obsidian'); put(x, 6, z, 'obsidian'); put(x - s, 7, z, 'ember');
    } else if (mapId === 'sky') { // 흰 기둥 + 꽃 화관
      put(x, 1, z, 'gold'); col(2, 5, 'marble'); put(x, 6, z, 'gold'); clump(x, 8, z, 1.6, 1.4, 'leafPink', 'leafPink', 'leafPink');
    } else if (mapId === 'ocean') { // 나무 말뚝 + 등불 + 붉은 지붕
      col(1, 4, 'wood'); put(x, 5, z, 'lamp'); box(x - 1, 6, z - 1, x + 1, 6, z + 1, 'roof'); put(x, 7, z, 'roof'); put(x + s, 1, z, 'crate');
    } else { // 흰 돌기둥 + 파란 지붕 + 등불
      box(x, 1, z - 1, x, 1, z + 1, 'cobble'); col(1, 4, 'marble'); put(x, 3, z - 1, 'lamp'); box(x - 1, 5, z - 1, x + 1, 5, z + 1, 'slate'); put(x, 6, z, 'slate'); put(x, 7, z, 'gold');
    }
  }
  // 성에서 사방으로 난 길 (섬 맵에서는 다리가 된다) + 구석 섬으로 가는 나무다리
  function genRoads() {
    const lay = (x, z, w) => { if (!inBounds(x, z)) return; const t = typeAt(x, 0, z), wild = !t || BLOCK_TYPES[t].swim; if (wild || w < 1) setBlock(x, 0, z, wild ? 'plank' : KIT.road); };
    for (let d = 3; d <= 32; d++) for (let w = -2; w <= 2; w++) {
      const e = Math.abs(w) < 2 ? 0 : cellNoise(d, w * 31) < 0.35 ? 0 : 1; // 가장자리는 들쭉날쭉
      lay(w, d, e); lay(w, -d, e); lay(d, w, e); lay(-d, w, e);
    }
    if (mapId === 'sky' || mapId === 'ocean') for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let z = 12; z <= 50; z++) for (let w = 0; w < 3; w++) if (!floorOk(sx * (50 + w), sz * z)) setBlock(sx * (50 + w), 0, sz * z, 'plank');
  }
  // 길 옆 구름다리: 계단으로 올라 존까지 걷는다 (가운데 길 위를 덮지 않는다)
  function genWalks() {
    for (const [dx, dz] of [[0, -1], [1, 0], [-1, 0]]) {
      const side = 9, at = (d, w) => [dx * d + (dz ? side + w : 0), dz * d + (dx ? side + w : 0)];
      for (let k = 1; k <= 3; k++) for (let w = -1; w <= 1; w++) for (let y = 1; y <= k; y++) put(...((p) => [p[0], y, p[1]])(at(RC + 1 + k, w)), 'plank');
      const a = at(RC + 5, 0), b = at(35, 0);
      skyBridge(a[0], a[1], b[0], b[1], 4, 'plank');
      for (let d = RC + 8; d <= 35; d += 6) for (let y = 1; y <= 3; y++) { const p = at(d, 0); put(p[0], y, p[1], 'wood'); }
    }
  }

  // ---------- 상징물 (맵마다 고르는 조합이 다르다 — MAP_DEFS의 hero·marks) ----------
  const MARKS = {
    // 흰 왕궁: 파란 지붕 탑 다섯 개와 큰 문
    palace(cx, cz) {
      box(cx - 8, 1, cz - 4, cx + 8, 7, cz + 7, 'marble', true);
      box(cx - 8, 1, cz - 4, cx + 8, 1, cz - 4, 'cobble'); box(cx - 8, 7, cz - 4, cx + 8, 7, cz - 4, 'slate');
      for (let k = 0; k < 4; k++) box(cx - 8 + k, 8 + k, cz - 3 + k, cx + 8 - k, 8 + k, cz + 6 - k, 'slate', true);
      for (const x of [-6, -4, 4, 6]) for (let y = 3; y <= 5; y++) put(cx + x, y, cz - 4, 'glass');
      for (let x = -1; x <= 1; x++) for (let y = 1; y <= 4; y++) if (y < 4 || x === 0) setBlock(cx + x, y, cz - 4, undefined);
      for (const x of [-2, 2]) { put(cx + x, 4, cz - 5, 'lamp'); put(cx + x, 1, cz - 5, 'gold'); }
      for (const x of [-9, 9]) { keepTower(cx + x, cz - 5, 9, 'marble', 'slate', 'slate', 'gold', 1, 2); keepTower(cx + x, cz + 7, 8, 'marble', 'slate', 'slate', 'gold', 1, 2); }
      box(cx - 2, 8, cz, cx + 2, 14, cz + 4, 'marble', true); box(cx - 2, 14, cz, cx + 2, 14, cz, 'gold');
      for (const y of [12, 13]) { put(cx - 1, y, cz, 'glass'); put(cx + 1, y, cz, 'glass'); }
      const top = spire(cx, 15, cz + 2, 3, 1, 'slate', 'wood');
      for (let k = 1; k <= 3; k++) { put(cx - k, top, cz + 2, 'roof'); if (k < 3) put(cx - k, top - 1, cz + 2, 'roof'); } // 깃발
      for (const [x, z] of [[-4, 3], [0, 4], [4, 3]]) put(cx + x, 1, cz + z, 'gold');
    },
    // 큰 피라미드: 금빛 꼭대기, 지층 띠, 가운데 방의 보물
    pyramid(cx, cz) {
      const H = 16;
      for (let y = 1; y <= H; y++) { const r = H - y; box(cx - r, y, cz - r, cx + r, y, cz + r, y > H - 3 ? 'gold' : y % 5 === 0 ? 'clay' : 'sandstone'); }
      for (let z = cz - H; z <= cz; z++) for (let x = -1; x <= 1; x++) for (let y = 1; y <= 3; y++) setBlock(cx + x, y, z, undefined); // 들어가는 길
      box(cx - 3, 1, cz - 2, cx + 3, 4, cz + 3, 'lamp'); for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (let y = 1; y <= 3; y++) setBlock(cx + x, y, cz + z, undefined);
      for (const x of [-2, 2]) { put(cx + x, 1, cz + 2, 'gold'); put(cx + x, 1, cz, 'ruby'); put(cx + x, 1, cz + 1, 'emerald'); }
      for (const x of [-2, 2]) for (let y = 1; y <= 5; y++) put(cx + x, y, cz - H + 2, y === 5 ? 'gold' : 'clay'); // 문기둥
      for (let x = -1; x <= 1; x++) put(cx + x, 5, cz - H + 2, 'clay');
      for (const x of [-13, 13]) { for (let y = 1; y <= 9; y++) put(cx + x, y, cz - 14, y === 1 || y === 5 ? 'clay' : 'sandstone'); put(cx + x, 10, cz - 14, 'gold'); }
    },
    // 얼음 성: 높이가 다른 뾰족 탑들
    iceCastle(cx, cz) {
      box(cx - 7, 1, cz - 6, cx + 7, 5, cz + 6, 'ice', true); box(cx - 7, 5, cz - 6, cx + 7, 5, cz - 6, 'snow'); box(cx - 7, 5, cz + 6, cx + 7, 5, cz + 6, 'snow');
      for (let x = -1; x <= 1; x++) for (let y = 1; y <= 3; y++) setBlock(cx + x, y, cz - 6, undefined);
      for (const [x, z, h] of [[-8, -7, 9], [8, -7, 7], [-8, 7, 6], [8, 7, 9]]) keepTower(cx + x, cz + z, h, 'marble', 'ice', 'ice', 'crystal', 1, 2);
      box(cx - 2, 1, cz - 1, cx + 2, 11, cz + 3, 'crystal', true); for (const y of [6, 11]) box(cx - 2, y, cz - 1, cx + 2, y, cz + 3, 'snow', true);
      for (let x = -1; x <= 1; x++) for (let y = 1; y <= 3; y++) if (x === 0) setBlock(cx + x, y, cz - 1, undefined);
      spire(cx, 12, cz + 1, 2, 2, 'ice', 'diamond');
      for (const x of [-4, 4]) { box(cx + x, 1, cz, cx + x, 10, cz + 1, 'ice'); put(cx + x, 11, cz, 'crystal'); }
      for (let i = 0; i < 8; i++) { const [sx, sz] = zoneSpot(cx, cz, 16); oreVein(sx, sz, i % 2 ? 'diamond' : 'crystal', 3); }
    },
    // 큰 화산: 분화구와 흘러내리는 용암
    volcano(cx, cz) {
      const H = 17;
      for (let x = -16; x <= 16; x++) for (let z = -16; z <= 16; z++) {
        const d = Math.hypot(x, z), wob = (valueNoise(cx + x, cz + z, 4, 77) - 0.5) * 3;
        let h = Math.round(Math.min(H, 21.5 - (d + wob) * 1.32));
        if (d < 3.6) h = H - 3;
        if (h < 1) continue;
        const flow = z < 0 && d < 13.5 && Math.abs(x - 2 - Math.sin(z * 0.45) * 1.6) < (d < 8 ? 1.6 : 1.1), side = z < 0 && d < 12 && Math.abs(x + 4 - z * 0.35 - Math.sin(z * 0.6)) < 1;
        for (let y = 1; y < h; y++) put(cx + x, y, cz + z, (flow || side) && y > h - 3 ? 'lava' : cellNoise3(x, y, z) < 0.06 ? 'ember' : 'basalt');
        put(cx + x, h, cz + z, d < 3.6 || flow || side ? 'lava' : d < 6 ? 'obsidian' : cellNoise(x, z) < 0.08 ? 'ember' : 'basalt');
      }
      for (let i = 0; i < 6; i++) { const [sx, sz] = zoneSpot(cx, cz, 18); oreVein(sx, sz, i % 2 ? 'ruby' : 'coal', 3); }
    },
    // 떠 있는 섬 세 개: 꽃나무, 작은 신전, 떨어지는 폭포
    islands(cx, cz) {
      const isle = (ix, y0, iz, r) => {
        for (let x = -r - 1; x <= r + 1; x++) for (let z = -r - 1; z <= r + 1; z++) {
          const d = Math.hypot(x, z) + (cellNoise(ix + x, iz + z) - 0.5); if (d > r) continue;
          const deep = Math.round((1 - d / r) * Math.min(5, r * 1.05)) + 1;
          for (let y = 0; y <= deep; y++) put(ix + x, y0 - y, iz + z, y === 0 ? 'grass' : y < 2 ? 'dirt' : cellNoise3(x, y, z) < 0.1 ? 'amethyst' : 'stone');
        }
      };
      isle(cx, 9, cz, 7); isle(cx - 13, 6, cz - 5, 4); isle(cx + 12, 12, cz + 3, 4);
      box(cx - 3, 10, cz + 1, cx + 3, 10, cz + 4, 'marble'); // 신전
      for (const x of [-3, -1, 1, 3]) for (const z of [1, 4]) for (let y = 11; y <= 13; y++) put(cx + x, y, cz + z, 'marble');
      box(cx - 4, 14, cz, cx + 4, 14, cz + 5, 'slate'); box(cx - 2, 15, cz + 1, cx + 2, 15, cz + 4, 'slate'); put(cx, 16, cz + 2, 'gold'); put(cx, 11, cz + 3, 'diamond');
      genTree(cx - 5, cz - 2, 2, 'pink', 9); genTree(cx + 5, cz - 1, 2, 'pink', 9); genTree(cx - 13, cz - 5, 2, 'pink', 6); genTree(cx + 12, cz + 3, 2, 'pink', 12);
      for (let y = 1; y <= 9; y++) for (let x = 0; x <= 1; x++) put(cx + x, y, cz - 7, 'water'); // 폭포와 못
      for (let x = -3; x <= 4; x++) for (let z = -10; z <= -5; z++) if (Math.hypot(x - 0.5, z + 7) < 3.6) setBlock(cx + x, 0, cz + z, 'water');
      [[-7, 2, -9], [-10, 4, -9], [-9, 7, -3], [8, 10, 2]].forEach(([x, y, z]) => box(cx + x - 1, y, cz + z, cx + x, y, cz + z + 1, 'plank')); // 디딤판
      put(cx + 7, 1, cz - 8, 'fan'); put(cx - 6, 1, cz - 10, 'tramp');
    },
    // 빨강·하양 등대와 바닷가 집
    lighthouse(cx, cz) {
      for (let x = -7; x <= 7; x++) for (let z = -6; z <= 7; z++) { const h = Math.round(3.4 - Math.hypot(x, z) * 0.45 + cellNoise(cx + x, cz + z)); for (let y = 1; y <= h; y++) put(cx + x, y, cz + z, y === h ? 'moss' : 'stone'); }
      for (let y = 1; y <= 12; y++) { const r = y < 6 ? 3.3 : 2.5; for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) { const d = Math.hypot(x, z); if (d <= r && d > r - 1.2) put(cx + x, y, cz + z, x === 0 && z < 0 && y % 6 === 5 ? 'glass' : Math.floor((y - 1) / 3) % 2 ? 'marble' : 'roof'); } }
      box(cx - 3, 13, cz - 3, cx + 3, 13, cz + 3, 'plank'); box(cx - 1, 14, cz - 1, cx + 1, 15, cz + 1, 'lamp'); for (const x of [-3, 3]) for (const z of [-3, 3]) put(cx + x, 14, cz + z, 'wood');
      spire(cx, 16, cz, 2, 1, 'roof', 'gold');
      cottage(cx - 14, cz - 6, 5, 5, 'marble', 'roof'); cottage(cx + 9, cz - 7, 5, 5, 'plank', 'slate'); cottage(cx + 10, cz + 3, 5, 5, 'marble', 'roof');
      for (const [x, z] of [[-8, -11], [8, -12], [-14, 3]]) genTree(cx + x, cz + z, 4, 'palm');
    },
    // 난파선: 모래톱에 얹힌 나무배와 돛
    shipwreck(cx, cz) {
      for (let z = -9; z <= 9; z++) {
        const w = Math.max(0, Math.round(3.6 - Math.max(0, Math.abs(z) - 4) * 0.62)), rise = Math.abs(z) > 6 ? 1 : 0;
        for (let x = -w; x <= w; x++) for (let y = 1; y <= 4 + rise; y++) {
          const hull = Math.abs(x) >= w - (y === 1 ? 1 : 0) || y === 1 || y === 3; // 갑판은 3층
          if (hull && !(x === w && Math.abs(z) < 2 && y < 3)) put(cx + x, y, cz + z, y === 4 + rise || y === 2 ? 'wood' : 'plank');
        }
      }
      for (const [z, h] of [[-3, 14], [4, 11]]) { for (let y = 3; y <= h; y++) put(cx, y, cz + z, 'wood'); for (let y = 6; y <= h - 1; y++) for (let x = -3; x <= 3; x++) if (x && cellNoise(x + z, y) > 0.16) put(cx + x, y, cz + z, y % 4 === 0 ? 'roof' : 'snow'); }
      for (let i = 0; i < 6; i++) put(cx - 2 + (i % 3), 2, cz + 5 + Math.floor(i / 3), i % 2 ? 'gold' : 'crate');
      for (let i = 0; i < 10; i++) { const [x, z] = zoneSpot(cx, cz, 15); if (floorOk(x, z) && !store.get(x, 1, z)) { put(x, 1, z, 'coral'); if (i % 2) put(x, 2, z, 'coral'); } }
    },
    // 계단 신전 + 돌 미로
    ziggurat(cx, cz) {
      for (let l = 0; l < 5; l++) { const r = 8 - Math.round(l * 1.5); box(cx - r, l * 2 + 1, cz - r, cx + r, l * 2 + 2, cz + r, 'sandstone', l < 4); box(cx - r, l * 2 + 2, cz - r, cx + r, l * 2 + 2, cz + r, 'clay', true); box(cx - r + 1, l * 2 + 2, cz - r + 1, cx + r - 1, l * 2 + 2, cz + r - 1, 'sandstone'); }
      for (let k = 0; k < 10; k++) for (let w = -1; w <= 1; w++) for (let y = 1; y <= k; y++) put(cx - 10 + k, y, cz + w, 'granite'); // 서쪽 계단
      box(cx - 1, 11, cz - 1, cx + 1, 11, cz + 1, 'gold'); put(cx, 12, cz, 'ruby');
      const mx = cx - 4, mz = cz + 12;
      for (let x = 0; x < 14; x++) for (let z = 0; z < 12; z++) if ((x % 2 === 0 || z % 2 === 0) && rnd() < 0.68 && floorOk(mx + x, mz + z)) { put(mx + x, 1, mz + z, 'granite'); put(mx + x, 2, mz + z, 'moss'); }
      for (let i = 0; i < 8; i++) { const [sx, sz] = zoneSpot(cx, cz, 16); oreVein(sx, sz, i % 3 === 0 ? 'ruby' : i % 3 === 1 ? 'gold' : 'copper', 3); }
    },
    // 나무집 마을: 굵은 나무 위의 집과 흔들다리
    treeVillage(cx, cz) {
      const posts = [[cx - 8, cz - 6], [cx + 7, cz - 5], [cx + 6, cz + 7], [cx - 7, cz + 6]];
      for (let i = 0; i < 4; i++) { const a = posts[i], b = posts[(i + 1) % 4]; skyBridge(a[0], a[1], b[0], b[1], 7, 'plank'); }
      for (const [px, pz] of posts) {
        for (let y = 1; y <= 12; y++) put(px, y, pz, 'wood');
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(px + dx, 1, pz + dz, 'wood');
        box(px - 2, 7, pz - 2, px + 2, 7, pz + 2, 'plank');
        for (const dx of [-2, 2]) for (const dz of [-2, 2]) for (let y = 8; y <= 10; y++) put(px + dx, y, pz + dz, 'wood');
        put(px + 1, 8, pz, 'lamp');
        { const l = KIT.tree === 'pink' ? 'leafPink' : KIT.tree === 'pine' ? 'leafSnow' : 0; clump(px, 12, pz, 3.6, 2.2, l || 'leafLight', l || 'leaf', KIT.tree === 'pine' ? l : 'leafDark'); }
      }
      for (let k = 1; k <= 6; k++) for (let y = 1; y <= k; y++) put(cx - 8 + 9 - k, y, cz - 9, 'plank'); // 오르는 계단
      box(cx - 6, 7, cz - 9, cx - 5, 7, cz - 7, 'plank');
      for (let i = 0; i < 8; i++) { const [sx, sz] = zoneSpot(cx, cz, 16); oreVein(sx, sz, i % 2 ? 'emerald' : 'moss', 3); }
    },
    // 흑요석 요새 + TNT 보관소
    fortress(cx, cz) {
      box(cx - 7, 1, cz - 7, cx + 7, 6, cz + 7, 'basalt', true); box(cx - 7, 6, cz - 7, cx + 7, 6, cz + 7, 'ember', true);
      for (let t = -7; t <= 7; t += 2) for (const e of [-7, 7]) { put(cx + t, 7, cz + e, 'obsidian'); put(cx + e, 7, cz + t, 'obsidian'); }
      for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) setBlock(cx + x, 6, cz + z, undefined); // 하늘이 보이는 안뜰
      for (const dx of [-7, 7]) for (const dz of [-7, 7]) keepTower(cx + dx, cz + dz, 10, 'obsidian', 'ember', 'basalt', 'ruby', 1, 2);
      for (let z = -1; z <= 1; z++) for (let y = 1; y <= 4; y++) setBlock(cx + 7, y, cz + z, undefined); // 성 쪽 문
      box(cx - 2, 1, cz - 2, cx + 2, 7, cz + 2, 'obsidian', true); put(cx, 8, cz, 'diamond');
      for (let x = cx - 8; x <= cx + 8; x++) if (inBounds(x, cz - 10)) setBlock(x, 0, cz - 10, 'lava');
      for (let i = 0; i < 8; i++) { const [sx, sz] = zoneSpot(cx, cz, 16); oreVein(sx, sz, i % 3 === 0 ? 'diamond' : i % 3 === 1 ? 'ruby' : 'coal', 3); }
    },
    // 광장 마을: 왕관 탑을 둘러싼 집들과 우물
    village(cx, cz) {
      for (const [x, z, w, d] of [[-10, -9, 5, 5], [4, -10, 6, 5], [-11, 4, 6, 5], [5, 5, 5, 5]]) cottage(cx + x, cz + z, w, d, KIT.house[0], KIT.house[1]);
      for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) if (x || z) setBlock(cx + x, 0, cz + z, KIT.road);
      for (const [x, z] of [[-3, -3], [3, 3], [3, -3], [-3, 3]]) { put(cx + x, 1, cz + z, 'wood'); put(cx + x, 2, cz + z, 'lamp'); }
    },
    // 통나무 오두막 + 눈집
    lodge(cx, cz) {
      cottage(cx - 9, cz - 4, 9, 8, 'wood', 'snow'); cottage(cx + 4, cz - 8, 5, 5, 'plank', 'snow');
      for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) for (let y = 1; y <= 4; y++) { const d = Math.hypot(x, y - 1, z); if (d <= 4 && d > 2.9 && !(z > 1 && x === 0 && y < 3)) put(cx + 6 + x, y, cz + 5 + z, (x + y + z) % 3 ? 'snow' : 'ice'); }
      for (let i = 0; i < 6; i++) { const [sx, sz] = zoneSpot(cx, cz, 16); oreVein(sx, sz, i % 2 ? 'diamond' : 'copper', 3); }
    },
  };
  function genLandmarks() {
    const C = ZONE_CENTERS;
    genCastle(); genRoads(); genWalks();
    [map.marks[0], map.marks[1], map.hero, map.marks[2]].forEach((name, i) => MARKS[name](C[i + 1].x, C[i + 1].z + (i === 2 ? 3 : 0)));
    // TNT 보관소 — 서쪽 상징물 앞의 폭탄 더미 (쏘거나 부수면 연쇄 폭발!)
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let y = 1; y <= 2; y++) put(C[4].x + 13 + dx, y, C[4].z + 6 + dz, 'tnt');
    // 성문 밖 길 양옆의 나무 — 첫 화면의 가운데 거리를 채운다 (문항이 놓일 x ±5 안쪽은 비운다)
    for (const [x, z, h] of [[-10, 17, 3], [11, 18, 4], [-15, 21, 4], [16, 20, 3], [-9, 27, 4], [10, 28, 3]]) if (floorOk(x, z)) genTree(x, z, h, treeFor(z > 24 ? map.zones[3] : map.zones[0], x, z));
  }
  // ── 7) 맵 전역에 흩뿌린 광맥·바위 (탐험·채굴 재미) — 언덕이 생긴 뒤 지면 위에 올린다 ──
  function genScatter() {
    const veinTypes = ['coal', 'copper', 'granite', 'basalt', 'diamond', 'emerald', 'ruby', 'amethyst', 'clay', 'moss'];
    for (let i = 0; i < 70; i++) {
      const ang = rnd() * Math.PI * 2, rad = 22 + rnd() * (WORLD_R - 28);
      const vx = clampW(Math.round(Math.cos(ang) * rad)), vz = clampW(Math.round(Math.sin(ang) * rad));
      if (reserved(vx, vz, -2)) continue; // 성·길·상징물 자리는 비움
      oreVein(vx, vz, veinTypes[Math.floor(rnd() * veinTypes.length)], 2 + Math.floor(rnd() * 3));
    }
  }

  // 깊은 암반(y ≤ -3)의 블록 — 깊을수록 귀한 광물
  function deepBlock(x, y, z, kind) {
    const r = cellNoise3(x, y, z);
    const rock = ZONE_ROCK[kind] || 'stone';
    if (y === -3) return r < 0.05 ? 'coal' : r < 0.08 ? 'copper' : r < 0.11 ? 'clay' : r < 0.17 ? 'granite' : rock;
    if (y === -4) return r < 0.04 ? 'coal' : r < 0.08 ? 'copper' : r < 0.1 ? 'gold' : r < 0.115 ? 'crystal' : r < 0.17 ? 'granite' : rock;
    if (kind === 'volcano' && r > 0.97) return 'lava'; // 화산 지대 깊은 곳의 용암 주머니
    return r < 0.015 ? 'diamond' : r < 0.027 ? 'emerald' : r < 0.039 ? 'ruby' : r < 0.051 ? 'amethyst'
      : r < 0.075 ? 'gold' : r < 0.09 ? 'crystal' : r < 0.12 ? 'obsidian' : rock;
  }

  // 구조물이 없는 곳에만 완만한 언덕(최대 5칸)을 올린다 — 구조물·물·용암·구멍·광장·외곽 주변은 평지 유지
  const HILL_MAX = 5;
  function genHills() {
    const dist = new Float32Array(GN * GN).fill(1e3);
    const centerFlat = 22;
    for (let x = -WORLD_R; x <= WORLD_R; x++) for (let z = -WORLD_R; z <= WORLD_R; z++) {
      const top = store.topY(x, z, WORLD_Y_MIN - 1);
      const surf = typeAt(x, 0, z);
      const natural = surf === (ZONE_FLOOR[zoneAt(x, z)] || 'grass');
      if (top !== 0 || !natural || Math.hypot(x, z) <= centerFlat || Math.abs(x) >= WORLD_R - 3 || Math.abs(z) >= WORLD_R - 3) {
        dist[(x + WORLD_R) * GN + (z + WORLD_R)] = 0;
      }
    }
    // 2회 훑기 거리 변환 (직선 1, 대각 1.41)
    const D = 1.41;
    for (let i = 0; i < GN; i++) for (let j = 0; j < GN; j++) {
      const k = i * GN + j; let v = dist[k];
      if (i > 0) { v = Math.min(v, dist[k - GN] + 1); if (j > 0) v = Math.min(v, dist[k - GN - 1] + D); if (j < GN - 1) v = Math.min(v, dist[k - GN + 1] + D); }
      if (j > 0) v = Math.min(v, dist[k - 1] + 1);
      dist[k] = v;
    }
    for (let i = GN - 1; i >= 0; i--) for (let j = GN - 1; j >= 0; j--) {
      const k = i * GN + j; let v = dist[k];
      if (i < GN - 1) { v = Math.min(v, dist[k + GN] + 1); if (j > 0) v = Math.min(v, dist[k + GN - 1] + D); if (j < GN - 1) v = Math.min(v, dist[k + GN + 1] + D); }
      if (j < GN - 1) v = Math.min(v, dist[k + 1] + 1);
      dist[k] = v;
    }
    for (let x = -WORLD_R; x <= WORLD_R; x++) for (let z = -WORLD_R; z <= WORLD_R; z++) {
      const k = (x + WORLD_R) * GN + (z + WORLD_R);
      const ramp = Math.max(0, Math.min(1, (dist[k] - 2.5) / 7));
      if (ramp <= 0) continue;
      const n = 0.62 * valueNoise(x, z, 15, 0) + 0.38 * valueNoise(x, z, 7, 4096);
      const t = Math.max(0, Math.min(1, (n - 0.36) / 0.44));
      hillH[k] = Math.round(t * t * (3 - 2 * t) * HILL_MAX * ramp);
    }
    // 이웃과의 높이 차를 1칸 이하로 다듬는다 (걸어 오를 수 있는 계단식 언덕)
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < GN; i++) for (let j = 0; j < GN; j++) {
        const k = i * GN + j; let v = hillH[k];
        if (v === 0) continue;
        if (i > 0) v = Math.min(v, hillH[k - GN] + 1);
        if (j > 0) v = Math.min(v, hillH[k - 1] + 1);
        hillH[k] = v;
      }
      for (let i = GN - 1; i >= 0; i--) for (let j = GN - 1; j >= 0; j--) {
        const k = i * GN + j; let v = hillH[k];
        if (v === 0) continue;
        if (i < GN - 1) v = Math.min(v, hillH[k + GN] + 1);
        if (j < GN - 1) v = Math.min(v, hillH[k + 1] + 1);
        hillH[k] = v;
      }
    }
    for (let x = -WORLD_R; x <= WORLD_R; x++) for (let z = -WORLD_R; z <= WORLD_R; z++) {
      const h = hillH[(x + WORLD_R) * GN + (z + WORLD_R)];
      if (h <= 0) continue;
      const kind = zoneAt(x, z);
      const soil = (ZONE_SOIL[kind] || ZONE_SOIL.plaza)[0];
      let cap = ZONE_FLOOR[kind] || 'grass';
      if (kind === 'snowfield' && h >= 3) cap = 'snow'; // 높은 곳은 흰 눈
      if (kind === 'desert' && h >= 4) cap = 'sandstone'; // 사막 바위 언덕
      if (kind === 'volcano' && h >= 4) cap = 'obsidian';
      for (let y = 0; y < h; y++) setBlock(x, y, z, soil);
      setBlock(x, h, z, cap);
    }
    return dist;
  }
  // 언덕 위 자연물(나무·선인장·바위) — 별도 난수라 게임 난수 순서에 영향이 없다
  function genNature(dist) {
    const nr = mulberry32((classSeed ^ 0x2f6b1d35) >>> 0);
    const taken = [];
    for (let i = 0; i < 260 && taken.length < 90; i++) {
      const x = Math.floor(nr() * 131) - 65, z = Math.floor(nr() * 131) - 65;
      const pick = nr(), size = nr();
      const k = (x + WORLD_R) * GN + (z + WORLD_R);
      if (dist[k] < 4) continue; // 구조물·길 가까이는 비워 둔다
      if (taken.some((p) => Math.abs(p[0] - x) < 4 && Math.abs(p[1] - z) < 4)) continue;
      const base = hillH[k];
      if (store.topY(x, z, -99) !== base) continue;
      const kind = zoneAt(x, z);
      taken.push([x, z]);
      if (kind === 'plaza' || kind === 'forest') {
        if (pick < 0.8) genTree(x, z, 3 + Math.floor(size * 3), treeFor(kind, x, z), base);
        else { setBlock(x, base + 1, z, 'moss'); if (size > 0.5) setIfEmpty(x + 1, hillAt(x + 1, z) + 1, z, 'stone'); }
      } else if (kind === 'snowfield') {
        if (pick < 0.75) genTree(x, z, 3 + Math.floor(size * 2.6), 'pine', base);
        else { setBlock(x, base + 1, z, 'ice'); if (size > 0.4) setBlock(x, base + 2, z, 'crystal'); }
      } else if (kind === 'desert') {
        if (pick < 0.7) genTree(x, z, 2 + Math.floor(size * 3), treeFor(kind, x, z), base);
        else { setBlock(x, base + 1, z, 'sandstone'); if (size > 0.5) setBlock(x, base + 2, z, 'clay'); }
      } else if (pick < 0.45) {
        genTree(x, z, 2 + Math.floor(size * 3), 'char', base);
      } else {
        const h = 1 + Math.floor(size * 4);
        for (let y = 1; y <= h; y++) setBlock(x, base + y, z, y === h && pick < 0.55 ? 'ember' : pick < 0.8 ? 'basalt' : 'obsidian');
      }
    }
  }

  // 작은 장식(풀·꽃·돌멩이) — 부딪히지 않는다. 성문 앞에 촘촘하고 멀리는 드문드문
  function genDecor() {
    const dr = mulberry32((classSeed ^ 0x3c6ef372) >>> 0);
    const LIST = {
      plaza: ['tuft', 'tuft', 'flowerR', 'flowerY', 'flowerW', 'tuft'], forest: ['tuft', 'mushroom', 'tuft', 'flowerP', 'flowerW'],
      snowfield: ['drift', 'drift', 'pebble', 'gemlet'], desert: ['bush', 'pebble', 'pebble', 'tuft'], volcano: ['ash', 'ash', 'pebble'],
    };
    if (mapId === 'ocean') LIST.desert = LIST.plaza = ['shell', 'tuft', 'reed', 'flowerY', 'pebble'];
    if (mapId === 'sky') LIST.plaza = ['flowerP', 'flowerW', 'tuft', 'tuft', 'flowerY'];
    for (let i = 0; i < 330; i++) {
      const near = i < 130, a = dr(), b = dr(), c = dr();
      const x = near ? Math.round((a - 0.5) * 34) : Math.floor(a * 133) - 66, z = near ? Math.round(3 + b * 28) : Math.floor(b * 133) - 66;
      if (Math.abs(x) <= 2 && z > 0) continue; // 길 위에는 두지 않는다
      const y = hillAt(x, z), kind = zoneAt(x, z), t = typeAt(x, y, z);
      if (store.topY(x, z, -99) !== y || t !== ZONE_FLOOR[kind]) continue;
      store.addDecor(x, y + 1, z, LIST[kind][Math.floor(c * LIST[kind].length)]);
    }
  }

  // 점프 코스 자리 고르기: 후보 가운데 다른 구조물과 가장 덜 겹치는 곳 (순서·점수 모두 결정적)
  const COURSE_OFFSETS = [[6, 6], [-6, 6], [0, 5], [-9, -9], [3, 1], [3, -9], [9, 2], [-15, 2], [9, -9], [-15, -9], [-3, -17]];
  const portalAt = (cx, cz) => [[cx + 9, cz - 9], [cx - 9, cz + 9]]; // seedPortals의 plaza 쪽 자리와 같다
  function courseCost(def, layout) {
    const soft = { wood: 1, leaf: 1, leafDark: 1, leafLight: 1, leafSnow: 1, leafPink: 1, cactus: 1, char: 1, snow: 1, crate: 1 };
    let cost = 0;
    const at = (x, y, z, w) => { const t = typeAt(x, y, z); if (t) cost += soft[t] ? w * 0.3 : w; };
    for (const [x, y, z] of layout.cells) {
      if (Math.abs(x) > WORLD_R - 4 || Math.abs(z) > WORLD_R - 4) cost += 50;
      for (let k = 0; k <= 3; k++) at(x, y + k, z, 2);
      // 시작 지점·성문 앞길·우리 반 탑 자리는 비워 둔다
      if (Math.abs(x) <= 2 && z >= 4 && z <= 24) cost += 8;
      if (def.cz === 0 && z >= 3 && Math.abs(x) <= (z + 1) * 1.3) cost += 4; // 첫 화면에서 바깥 풍경을 가린다
      if (!floorOk(x, z)) cost += 6; // 떨어지면 허공·물
      if (Math.abs(x - MONUMENT.x) <= 4 && Math.abs(z - MONUMENT.z) <= 2) cost += 8;
      for (const [px, pz] of portalAt(def.cx, def.cz)) if (Math.abs(x - px) <= 1 && Math.abs(z - pz) <= 1) cost += 8;
    }
    for (let i = 1; i < layout.pts.length; i++) { // 발판 사이로 뛰는 길
      const a = layout.pts[i - 1], b = layout.pts[i];
      for (const f of [1 / 3, 2 / 3]) for (let k = 1; k <= 5; k++) at(Math.round(a.x + (b.x - a.x) * f), a.y + k, Math.round(a.z + (b.z - a.z) * f), 1);
    }
    return cost;
  }
  function placeCourses() {
    for (const def of courseDefs) {
      let best = null;
      for (const [ox, oz] of COURSE_OFFSETS) {
        const layout = courseLayout(def.cx + ox, def.cz + oz), cost = courseCost(def, layout);
        if (!best || cost < best.cost) best = { ...layout, cost };
      }
      def.pts = best.pts; def.cells = best.cells;
      def.start = best.pts[0]; def.goal = best.pts[best.pts.length - 1];
    }
    stampCourses();
  }
  function stampCourses() {
    for (const def of courseDefs) {
      for (const [x, y, z] of def.cells) for (let k = 1; k <= 3; k++) setBlock(x, y + k, z, undefined);
      // 뛰는 길 둘레의 잎·선인장도 치운다 — 머리는 발판 위 4칸 남짓까지 올라간다 (집에 쓰인 재료는 건드리지 않는다)
      for (let i = 1; i < def.pts.length; i++) {
        const a = def.pts[i - 1], b = def.pts[i];
        for (let s = 0; s <= 6; s++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let k = 1; k <= 5; k++) {
          const x = Math.round(a.x + (b.x - a.x) * s / 6) + dx, z = Math.round(a.z + (b.z - a.z) * s / 6) + dz;
          if (/^(leaf|cactus|char$)/.test(typeAt(x, a.y + k, z) || '')) setBlock(x, a.y + k, z, undefined);
        }
      }
      for (const [x, y, z] of def.cells) setBlock(x, y, z, 'plank');
    }
  }

  function generateWorld() {
    // 지층: 지표(y=0) → 흙 2층 → 광물이 박힌 암반 3층 → 기반암(y=-6). 외곽 기둥은 전부 기반암(벽 포함)
    for (let x = -WORLD_R; x <= WORLD_R; x++) {
      for (let z = -WORLD_R; z <= WORLD_R; z++) {
        const land = landDepth(x, z);
        if (Math.abs(x) === WORLD_R || Math.abs(z) === WORLD_R) {
          if (mapId === 'sky') continue; // 하늘 섬에는 벽이 없다
          const rim = mapId === 'ocean' ? 1 : 2 + (cellNoise(x >> 1, z >> 1) < 0.4 ? 1 : 0);
          for (let y = WORLD_Y_MIN; y <= rim; y++) setBlock(x, y, z, 'cliff'); // 외곽 절벽
          continue;
        }
        if (mapId === 'sky' && land < 0) continue; // 섬과 섬 사이는 허공
        const kind = zoneAt(x, z);
        const soil = ZONE_SOIL[kind] || ZONE_SOIL.plaza;
        const bottom = mapId === 'sky' ? WORLD_Y_MIN + Math.max(1, Math.min(4, 5 - Math.floor(land * 0.8))) : WORLD_Y_MIN; // 섬 아래쪽은 가장자리로 갈수록 얇다
        for (let y = bottom; y <= -3; y++) setBlock(x, y, z, y === bottom && bottom <= WORLD_Y_MIN + 1 ? 'bedrock' : deepBlock(x, y, z, kind));
        if (land < 0) { // 바다: 얕은 모래 바닥 위의 물
          setBlock(x, -2, z, 'sandstone');
          setBlock(x, -1, z, 'sand');
          setBlock(x, 0, z, 'water');
        } else if (mapId === 'ocean' && land < 1.6) { // 모래사장
          setBlock(x, -2, z, 'sandstone'); setBlock(x, -1, z, 'sand'); setBlock(x, 0, z, 'sand');
        } else {
          setBlock(x, -2, z, soil[1]);
          setBlock(x, -1, z, soil[0]);
          setBlock(x, 0, z, ZONE_FLOOR[kind] || 'grass');
        }
      }
    }
    // 존별 구조물 (결정적 — rnd 호출 순서 고정)
    for (let zi = 0; zi < 5; zi++) {
      const c = ZONE_CENTERS[zi];
      genZone(map.zones[zi], c.x, c.z);
    }
    // 대형 랜드마크(성/신전/미로/광맥/다리) — 존 생성 뒤에 덧쌓아 맵을 매우 복잡하게 (결정적)
    genLandmarks();
    placeCourses(); // 언덕·자연물보다 먼저 놓아 코스 둘레가 비게 한다
    // 구조물을 피해 언덕을 올리고, 그 위에 광맥·자연물을 얹는다
    const dist = genHills();
    genScatter();
    genNature(dist);
    genDecor();
    stampCourses(); // 뒤에 생긴 잎·바위가 덮은 발판을 다시 깔고 머리 위를 비운다
    // 시작 지점과 성문까지의 길, 우리 반 탑 자리를 비우고 맨바닥으로 만든다 (난수 소비 없음)
    const clearArea = (x0, x1, z0, z1, h) => {
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        for (let y = 1; y <= h; y++) if (store.get(x, y, z)) setBlock(x, y, z, undefined);
        const t = typeAt(x, 0, z);
        if (!t || BLOCK_TYPES[t].hazard || BLOCK_TYPES[t].swim) setBlock(x, 0, z, ZONE_FLOOR[zoneAt(x, z)] || 'grass');
      }
    };
    clearArea(-2, 2, 1, RC, 5); // 카메라가 물러설 뒤쪽부터 성문까지
    clearArea(-3, 3, SPAWN.z - 1, RC + 10, 6); // 성문과 그 앞길을 가리는 나뭇가지
    clearArea(-4, 4, SPAWN.z - 3, RC - 1, 0); // 발 디딜 자리에 용암·물 없음
    clearArea(MONUMENT.x - 3, MONUMENT.x + 3, MONUMENT.z - 1, MONUMENT.z + 1, 6);
  }
  generateWorld();

  // 처음 만들어진 땅의 높이·재료 — 학생이 짓거나 부숴도 바뀌지 않는다 (문항 자리 계산용)
  const baseTop = new Int8Array(GN * GN), baseSurf = new Uint8Array(GN * GN);
  for (let x = -WORLD_R; x <= WORLD_R; x++) for (let z = -WORLD_R; z <= WORLD_R; z++) {
    const k = (x + WORLD_R) * GN + (z + WORLD_R), y = store.topY(x, z, WORLD_Y_MIN - 1);
    baseTop[k] = y; baseSurf[k] = store.get(x, y, z);
  }

  // 해당 칸의 가장 높은 블록 y (오브젝트 배치/텔레포트용)
  function topY(x, z) { return store.topY(x, z, 0); }

  // ---------- 지형 렌더링: 청크 메시 (보이는 면만, 정점색) ----------
  // 무늬 판은 배열 텍스처 1장(층 = 재료·면) — 좌표는 셰이더가 블록 위치에서 바로 구해 정점 자료가 늘지 않는다
  // 색은 제곱근으로 줄여 담는다: 셰이더에서 한 번 곱하면 되돌아와, 색 변환이 있는 텍스처보다 읽기가 가볍다
  const packTiles = (src) => {
    const lin = new Uint8Array(256), c = new THREE.Color();
    for (let i = 0; i < 256; i++) lin[i] = Math.round(Math.sqrt(c.setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r) * 255);
    return src.map((v, i) => (i % 4 === 3 ? v : lin[v]));
  };
  const tileTex = new THREE.DataArrayTexture(packTiles(store.tiles.data), store.tiles.size, store.tiles.size, store.tiles.layers);
  tileTex.format = THREE.RGBAFormat; tileTex.type = THREE.UnsignedByteType; tileTex.colorSpace = THREE.NoColorSpace;
  tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
  tileTex.magFilter = THREE.NearestFilter; tileTex.minFilter = THREE.LinearMipmapNearestFilter; tileTex.generateMipmaps = true;
  tileTex.needsUpdate = true;
  const flow = { value: 0 }; // 물·용암이 흐른 시간
  const sway = { value: 0 }, move = { value: calm ? 0 : 1 }, lamp = { value: 0 }; // 바람·물결 시간, 움직임 세기, 블록 빛 세기
  const glow = createGlow(); // 총구·폭발의 순간 불빛
  glow.setCalm(calm);
  glow.attach(batch.material); // 모델도 같은 불빛을 받는다
  const vfx = createVfx(scene, { groundAt: surfaceBelow, light: glow.add, calm }); // 총·폭발·보상 이펙트
  const burst = vfx.burst;
  // 지형 재질: 톤매핑 밖의 램버트. 면이 모두 납작해 빛은 꼭짓점에서 계산해도 똑같다 → 화면의 점마다 할 일은 무늬 한 번 읽기·안개뿐
  // 바탕색 #e0e8f5가 따뜻한 조명을 상쇄해 햇빛 받는 윗면이 선언한 색으로 보인다
  const terrainMat = new THREE.ShaderMaterial({
    vertexColors: true, fog: true, toneMapped: false,
    uniforms: {
      fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 2 },
      uTiles: { value: tileTex }, uFlow: flow, uBase: { value: new THREE.Color(0xe0e8f5).multiplyScalar(TONE_MAX) },
      uSunDir: { value: sunDir }, uSun: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
      uTime: sway, uMove: move, uLamp: lamp, ...glow.uniforms,
    },
    vertexShader: TERRAIN_VERT,
    // 화면용 색 변환(sRGB)은 pow 대신 제곱근 세 번으로 어림한다 (차이 0.3/255 미만)
    fragmentShader: `precision highp sampler2DArray; uniform sampler2DArray uTiles; uniform vec3 fogColor; uniform float fogNear, fogFar;
      varying vec2 vTile; varying vec3 vLight; varying float vDepth; flat varying float vLayer;
      void main() {
        vec3 t = texture(uTiles, vec3(vTile, vLayer)).rgb, c = t * t * vLight;
        vec3 a = sqrt(c), b = sqrt(a);
        c = 0.662002687 * a + 0.684122060 * b - 0.323583601 * sqrt(b) - 0.0225411470 * c;
        gl_FragColor = vec4(mix(c, fogColor, smoothstep(fogNear, fogFar, vDepth)), 1.0);
      }`,
  });
  function updateTerrainLight() {
    const u = terrainMat.uniforms;
    u.uSun.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI);
    u.uSky.value.copy(hemi.color).multiplyScalar(hemi.intensity / Math.PI);
    u.uGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity / Math.PI);
  }
  updateTerrainLight();
  const chunkMeshes = new Array(store.chunkCount).fill(null);
  function rebuildChunk(ci) {
    const d = store.meshChunk(ci).lit;
    let m = chunkMeshes[ci];
    if (!d) {
      if (m) { scene.remove(m); m.geometry.dispose(); chunkMeshes[ci] = null; }
      return;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(d.normal, 4));
    geo.setAttribute('color', new THREE.BufferAttribute(d.color, 4, true));
    geo.setAttribute('tile', new THREE.BufferAttribute(d.tile, 4));
    geo.setIndex(new THREE.BufferAttribute(d.index, 1));
    geo.computeBoundingSphere();
    geo.userData = { all: d.index.length, solid: d.decorFrom * 6 };
    if (m) { m.geometry.dispose(); m.geometry = geo; return; }
    m = chunkMeshes[ci] = new THREE.Mesh(geo, terrainMat);
    m.matrixAutoUpdate = false;
    m.name = 'terrain-chunk';
    scene.add(m);
  }
  function flushDirty() {
    if (store.dirty.size) {
      for (const ci of store.dirty) { rebuildChunk(ci); store.later.delete(ci); }
      store.dirty.clear();
      return;
    }
    // 그늘만 달라진 이웃 청크는 한가한 프레임에 하나씩
    for (const ci of store.later) { rebuildChunk(ci); store.later.delete(ci); break; }
  }
  store.markAllDirty();
  flushDirty();
  // 청크 그리는 순서: 가까운 것부터 — 뒤에 가려진 점을 다시 칠하지 않는다. 먼 청크의 풀·꽃은 점처럼 작아 뺀다
  const DECOR_FAR = 46;
  let shortView = false; // 자동 화질의 마지막 단계: 보이는 거리를 줄인다
  function arrangeChunks() {
    const half = store.chunk / 2, cp = camera.position, far = shortView ? scene.fog.far : Infinity, decorFar = shortView ? 12 : DECOR_FAR;
    for (let ci = 0; ci < chunkMeshes.length; ci++) {
      const m = chunkMeshes[ci];
      if (!m) continue;
      const x = Math.floor(ci / store.NCZ) * store.chunk - WORLD_R + half, z = (ci % store.NCZ) * store.chunk - WORLD_R + half;
      const d = Math.hypot(Math.max(0, Math.abs(cp.x - x) - half), Math.max(0, Math.abs(cp.z - z) - half));
      m.renderOrder = -2 + d * 0.004;
      m.visible = d < far;
      m.geometry.setDrawRange(0, d < decorFar ? m.geometry.userData.all : m.geometry.userData.solid);
    }
  }
  function applyQuality(q) {
    renderer.setPixelRatio(q.ratio);
    shortView = q.short;
    const k = shortView ? 0.62 : 1;
    scene.fog.near = map.fog[0] * k; scene.fog.far = map.fog[1] * k;
    batch.setCullDistance(shortView ? 80 : 140);
    vfx.setDetail(shortView ? 0.5 : q.ratio < 1 ? 0.7 : 1); // 느린 기기에서는 조각 수도 줄인다
  }

  // ---------- 월드 조작 ----------
  const listeners = {
    blockBroken: [], itemPickup: [], quizTouch: [],
    treasureOpen: [], meteor: [], animalTouch: [],
    courseStart: [], courseEnd: [], courseCancel: [], crowned: [],
    contextLost: [], contextRestored: [], zombieWarning: [], zombieHit: [], playerHurt: [],
    dodged: [], counter: [], tired: [], combo: [], lock: [], trigger: [], festival: [], meteorLand: [], rankUp: [],
    bossWarn: [], bossArrive: [], bossAttack: [], bossDefeat: [], bossLeave: [], bossGuard: [],
  };
  function on(evt, cb) { (listeners[evt] || (listeners[evt] = [])).push(cb); }
  function emit(evt, ...args) { for (const cb of listeners[evt] || []) cb(...args); }

  const blockTint = (type) => { const d = BLOCK_TYPES[type]; return d.top !== undefined ? d.top : d.color; };
  const cellOf = (key) => {
    const p = parseKey(String(key));
    return p.length === 3 && Number.isInteger(p[0]) && Number.isInteger(p[1]) && Number.isInteger(p[2]) && store.inb(p[0], p[1], p[2]) ? p : null;
  };
  function removeBlock(key, { silent } = {}) {
    const p = cellOf(key);
    if (!p) return null;
    const type = typeAt(p[0], p[1], p[2]);
    if (!type) return null;
    store.set(p[0], p[1], p[2], 0);
    if (!silent) vfx.blockBreak({ x: p[0], y: p[1], z: p[2] }, blockTint(type));
    return type;
  }
  // 격자 밖(건축 높이 한계 위·기반암 아래)에는 놓을 수 없다
  function placeBlock(key, type) {
    const p = cellOf(key);
    if (!p || !BLOCK_TYPES[type] || store.get(p[0], p[1], p[2]) !== 0) return false;
    store.set(p[0], p[1], p[2], ID[type]);
    return true;
  }
  function applyDiffs(diffs) {
    for (const [key, d] of Object.entries(diffs || {})) {
      const p = cellOf(key);
      if (!p) continue;
      const existing = typeAt(p[0], p[1], p[2]);
      if (d.removed) {
        if (existing && BLOCK_TYPES[existing].breakable) store.set(p[0], p[1], p[2], 0);
      } else if (d.type && BLOCK_TYPES[d.type]) {
        if (existing === d.type) continue;
        // 원래 있던 블록이 파괴 가능했다면 "부순 뒤 설치"가 하나의 diff로 합쳐진 것 — 교체한다
        if (existing && !BLOCK_TYPES[existing].breakable) continue;
        store.set(p[0], p[1], p[2], ID[d.type]);
      }
    }
    flushDirty();
  }

  // ---------- 물리 ----------
  // 물(swim)/용암(hazard)은 비고체 — 통과 가능 (aabbSolid는 solid 기준 유지)
  const solid = (x, y, z) => store.isSolid(x, y, z);
  function aabbSolid(px, py, pz) {
    const e = 0.001;
    const x0 = Math.ceil(px - PLAYER.HX - 0.5 + e), x1 = Math.floor(px + PLAYER.HX + 0.5 - e);
    const y0 = Math.ceil(py - 0.5 + e), y1 = Math.floor(py + PLAYER.HEIGHT + 0.5 - e);
    const z0 = Math.ceil(pz - PLAYER.HX - 0.5 + e), z1 = Math.floor(pz + PLAYER.HX + 0.5 - e);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      if (solid(x, y, z)) return true;
    }
    return false;
  }

  const player = {
    pos: new THREE.Vector3(SPAWN.x, SPAWN.y, SPAWN.z),
    vel: new THREE.Vector3(),
    yaw: 0,
    grounded: false,
    jumpsUsed: 0,
    coyote: 0,
    speedBoostUntil: 0,
    moving: false,
    // 전투 스탯
    hp: 100, maxHp: 100, armor: 0,
    invulnUntil: 0, lastHurtAt: 0,
    faceUntil: 0,
  };
  const mesh = buildCharacter(batch, avatarKey, playerName);
  scene.add(mesh);
  scene.add(camera); // 1인칭으로 보이는 도구가 카메라에 붙는다
  const hands = createHands(batch, mesh.userData, camera);
  // 내 발밑의 노란 고리 — 친구가 많아도 나를 바로 찾는다 (내 화면에만 보인다)
  const footRing = batch.add(VOX.buildRing(0.66, 0.11, 0xffcf59, 0xf6ac3e, 'xz'), { shadow: null });
  scene.add(footRing.node);
  let heldId = null, heldLook = {};
  // 고른 도구를 손에 든다: 'gun'·'pickaxe'·'bomb'·'firework'·'block'({color, top}) 또는 null(빈손)
  function setHeld(id, look = {}) { heldId = id; heldLook = look; refreshHeld(); }
  function refreshHeld() { hands.set(heldId, heldId === 'gun' ? { gun: gunId, level: gunLevel, golden: boostLeft > 0 } : heldLook); }

  // ---------- 성장 ----------
  const moves = createMoves();
  let myLevel = 1, grown = statsOf(1);
  // 레벨이 정하는 것: 최대 체력·기운, 공격력, 몸집, 칭호 장비, 열린 기술. 늘어난 체력은 바로 채워 준다
  // show면 칭호가 바뀌었을 때 진화 연출을 보여 주고 'rankUp'을 알린다 (문제 창이 열려 있으면 닫힌 뒤에)
  function setLevel(lv, { show = false } = {}) {
    const was = rankOf(myLevel);
    myLevel = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(lv) || 1)));
    grown = statsOf(myLevel);
    player.hp = Math.min(grown.maxHp, player.hp + Math.max(0, grown.maxHp - player.maxHp));
    player.maxHp = grown.maxHp;
    moves.setMax(grown.stamina);
    dressCharacter(batch, mesh, myLevel);
    const rank = rankOf(myLevel), level = myLevel;
    if (show && rank > was) whenSeen(() => { vfx.evolve(player.pos, rank); if (window.BQ) BQ.sound('evolve'); emit('rankUp', { level, rank, name: RANKS[rank].name }); });
    return { level, rank, rankUp: rank > was };
  }
  dressCharacter(batch, mesh, 1);

  // ---------- 든 총 ----------
  // gunId = 총 번호(1~8), gunLevel = 그 총의 단계(1~5)
  let gunId = 1, gunLevel = 1, gun = gunStats(1, 1), firing = false;
  const trigger = createTrigger();
  function setGun(id, step = 1, { show = false } = {}) {
    gunId = gunOf(id).id; gunLevel = cleanStep(step); gun = gunStats(gunId, gunLevel);
    refreshHeld();
    if (show) whenSeen(() => vfx.gunUpgrade(player.pos, gunLevel));
  }
  function setGunLevel(lv, opts) { setGun(gunId, lv, opts); }
  function getGunLevel() { return gunLevel; }
  // 지금 쏠 수 있는지. hold = 누르고 있는 중(연사 간격), 아니면 눌러 쏘는 간격. 구르는 동안에는 못 쏜다
  const canShoot = (hold = false) => !safe && moves.state !== 'roll' && trigger.ready(hold ? gun.cooldown : gun.tap);
  function setFiring(on) { firing = Boolean(on) && !safe; }
  // 방어력 (학습/복습으로 상승) — 좀비에게 물릴 때 피해를 줄인다
  function setArmor(n) { player.armor = Math.max(0, Math.min(24, Number(n) || 0)); }
  function getPlayerHp() { return player.hp; }
  function getMaxHp() { return player.maxHp; }
  function getArmor() { return player.armor; }

  const input = { move: new THREE.Vector2(), jumpQueued: false };
  function setMove(x, y) { input.move.set(x, y); }
  function jump() { input.jumpQueued = true; }

  // 제트팩 상태
  let jumpHeld = false;
  let jetFuel = 0; // 초 단위
  const JET_MAX = 12; // 연료 최대 12초
  function setJumpHeld(held) { jumpHeld = !!held; }
  function getJetFuel() { return jetFuel; }
  function addJetFuel(sec) { jetFuel = Math.min(JET_MAX, jetFuel + sec); }
  // 연료가 있는 동안 등에 제트팩을 멘다
  let jetpack = null;
  function wearJetpack() {
    if (jetFuel > 0 === !!jetpack) return;
    if (jetpack) { batch.remove(jetpack); jetpack = null; return; }
    jetpack = batch.add(VOX.buildJetpack(avatarKey), { shadow: null });
    mesh.userData.body.add(jetpack.node);
  }

  // 시작 시점: 성 안에서 남쪽 성문을 바라본다 (카메라는 북쪽 뒤) — 문밖의 첫 문항이 바로 보인다
  const START_VIEW = { yaw: Math.PI, pitch: 0.2 };
  const cam = { yaw: START_VIEW.yaw, pitch: START_VIEW.pitch, dist: 7.5 };
  let sensitivity = 1;
  function setSensitivity(mult) { const m = Number(mult); sensitivity = Number.isFinite(m) ? Math.max(0.5, Math.min(2, m)) : 1; }
  function rotateCamera(dx, dy) {
    cam.yaw -= dx * 0.005 * sensitivity;
    // 아래로는 72°, 위로는 54°까지 — 위를 올려다보면 카메라가 땅에 닿아 가까워지다가 1인칭이 된다
    cam.pitch = Math.max(-0.95, Math.min(1.25, cam.pitch + dy * 0.005 * sensitivity));
    if (dy) { aim.pitchTo = null; aim.pitchBack = null; skyLeft = 0; } // 직접 시점을 맞췄으면 자동 수평 맞춤을 그만둔다
  }
  // 조준 시점(총을 들었을 때): 오른쪽으로 비켜 서서 내 머리와 총이 정면의 좀비와 총알 길을 가리지 않는다
  // 총알은 가슴에서 나가니 더 높이 서면 십자선이 낮은 담과 좀비 머리 위로 지나간다. 세로 화면은 좁아서 다가서지 않는다
  const AIM_SIDE = 1.5, AIM_UP = 0.4, AIM_BACK = 5.4, AIM_BACK_TALL = 8;
  const AIM_PITCH = 0.01; // 거의 수평 — 총알이 땅에 박히지 않고 곧게 멀리 간다
  const aim = { on: false, k: 0, side: 0, up: 0, pitchTo: null, pitchBack: null };
  function setAimMode(on) {
    on = !!on;
    if (on === aim.on) return;
    aim.on = on;
    if (!on) setFiring(false); // 총을 내려놓으면 이어 쏘기도 끝난다
    mesh.userData.tag.visible = !on; // 내 이름표도 겨누는 곳을 가리지 않게 (친구 이름표는 그대로)
    if (on) {
      const rest = skyLeft > 0 ? aim.pitchBack : cam.pitch;
      skyLeft = 0;
      aim.pitchBack = rest > AIM_PITCH ? rest : null;
      aim.pitchTo = aim.pitchBack === null ? null : AIM_PITCH;
    } else { aim.pitchTo = aim.pitchBack; aim.pitchBack = null; } // 도구로 돌아오면 원래 각도로
  }

  // 움직임 줄이기: 화면 흔들림을 끄고 파티클·둥둥 연출을 줄인다
  function setReducedMotion(on) { calm = !!on; if (calm) { shake = kick = punch = stopLeft = 0; } move.value = calm ? 0 : 1; glow.setCalm(calm); atmosphere.setCalm(calm); vfx.setCalm(calm); }
  // 흔들림: 센 일일수록 크게. 겹쳐도 더하지 않고 가장 센 것만 남긴다. 문제를 읽는 동안에는 흔들지 않는다
  function addShake(v) { if (!calm && !safe) shake = Math.max(shake, v); }
  // 멀리서 난 일은 작게 들리고 덜 흔들린다. 문제를 읽는 동안에는 전투 소리를 내지 않는다
  function soundAt(name, p, gain = 1, pitch = 1) {
    const v = safe ? 0 : gain * Math.max(0, 1 - player.pos.distanceTo(p) / 90);
    if (v > 0.03 && window.BQ) BQ.sound(name, { volume: v, pitch });
  }
  function boomAt(p, radius) {
    const d = player.pos.distanceTo(p);
    soundAt(d < 34 ? 'boom' : 'boomFar', p);
    addShake((radius > 4 ? 0.9 : 0.65) * Math.max(0, 1 - d / 34));
  }
  // 폭발 그림·소리·흔들림만 (친구가 터뜨린 폭탄 알림에도 쓴다)
  // 친구의 로켓은 '쐈다'와 '블록이 부서졌다' 두 소식으로 온다 → 같은 자리에서 막 터졌으면 한 번만 보여 준다
  const lastBlast = new THREE.Vector3(0, -99, 0);
  let blastAt = -9999;
  function showExplosion(p, radius = 2.6) {
    const now = performance.now();
    if (now - blastAt < 800 && lastBlast.distanceTo(p) < 3.5) return;
    blastAt = now; lastBlast.copy(p);
    vfx.explosion(p, { radius }); boomAt(p, radius);
  }

  // 안전 모드: 문제를 읽는 동안 물리지도, 쫓기지도 않는다. 끝나면 graceMs 동안 더 봐준다
  let safe = false, zombieHoldUntil = 0, restedHp = 0; // restedHp = 창이 열린 동안 쉬어서 얻은 체력
  // 문제 창에 가려지는 축하 연출은 창을 닫은 뒤에 보여 준다
  const unseen = [];
  function whenSeen(show) { if (!safe) show(); else if (unseen.length < 8) unseen.push(show); }
  function setSafe(on, graceMs = 0) {
    on = !!on;
    if (on === safe) return; // 켜진 적 없이 끄기만 반복해도 무적이 생기지 않는다
    safe = on;
    if (on) restedHp = 0;
    else if (graceMs > 0) player.hp = Math.min(player.maxHp, player.hp + restedHp); // 문제를 읽은 동안의 회복만 준다 — 가방을 열어 두고 쉬지는 못한다
    if (on) { moves.stop(); setFiring(false); dropLock(); return; } // 하던 움직임과 겨눔을 거둔다. 남은 시간들은 그대로 멈춘다
    const until = performance.now() + Math.max(0, Number(graceMs) || 0);
    player.invulnUntil = Math.max(player.invulnUntil, until);
    zombieHoldUntil = Math.max(zombieHoldUntil, until);
    for (const z of zombies) z.userData.biteAt = Math.max(z.userData.biteAt, until);
    for (const show of unseen.splice(0)) show();
  }

  // 자동 계단 오르기 (기본 켬)
  const STEP_UP_V = 8.4;
  let autoStep = true;
  function setAutoStep(on) { autoStep = !!on; }

  function respawn() {
    player.pos.set(SPAWN.x, SPAWN.y, SPAWN.z);
    player.vel.set(0, 0, 0);
    player.yaw = 0; // 남쪽(+Z)
    moves.stop(); fallTop = SPAWN.y;
    cam.yaw = START_VIEW.yaw; cam.pitch = START_VIEW.pitch;
    if (aim.on) { aim.pitchBack = START_VIEW.pitch; aim.pitchTo = AIM_PITCH; }
    cancelCourse();
  }

  // ---------- 구르기·대시·비행 ----------
  const _ctx = { grounded: false, swimming: false, jumpHeld: false, jetFuel: 0, airDash: false, canFly: true, height: 0 }; // 매 프레임 다시 쓴다
  let inWater = false, airDash = false, fallTop = 0, auraT = 0;
  function moveCtx() {
    const c = _ctx;
    c.grounded = player.grounded; c.swimming = inWater; c.jumpHeld = jumpHeld && !safe; c.jetFuel = jetFuel;
    c.airDash = grown.airDash && !courseActive; c.canFly = !courseActive; // 하늘 달리기 기록은 발로만 잰다
    c.height = player.pos.y - 0.5 - hillAt(Math.round(player.pos.x), Math.round(player.pos.z));
    return c;
  }
  // 막대·방향키 쪽, 없으면 바라보는 쪽(겨누는 중에는 카메라 앞)
  function wayToGo() {
    const m = input.move, sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
    if (m.lengthSq() > 0.01) return _dir.set(m.x * cos - m.y * sin, 0, -m.x * sin - m.y * cos);
    return aim.on ? _dir.set(-sin, 0, -cos) : _dir.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  }
  function burstMove(kind) {
    if (safe) return false;
    const d = wayToGo(), ctx = moveCtx();
    if (player.coyote > 0) ctx.grounded = true; // 턱을 막 벗어난 순간에도 구른다
    const ok = kind === 'roll' ? moves.tryRoll(d.x, d.z, ctx) : moves.tryDash(d.x, d.z, ctx);
    if (!ok) { if (moves.tired && window.BQ) BQ.sound('tired', { volume: 0.5 }); return false; }
    airDash = kind === 'dash' && !player.grounded && !inWater;
    if (window.BQ) BQ.sound(kind);
    return true;
  }
  const roll = () => burstMove('roll'), dash = () => burstMove('dash');
  // 별똥 착지(Lv 50): 여섯 칸 넘게 떨어지면 둘레의 좀비가 다친다
  function meteorLand(drop) {
    const damage = Math.min(METEOR.most, METEOR.damage + (drop - METEOR.fall) * METEOR.more);
    vfx.meteorLand(player.pos, Math.min(1.5, 0.7 + drop / 20));
    if (window.BQ) BQ.sound('bossLand', { volume: 0.6, pitch: 1.5 });
    addShake(0.5);
    damageZombiesInRadius(player.pos, METEOR.radius, damage, { knock: 1.6 });
    emit('meteorLand', { drop });
  }
  // 신의 기운(Lv 100): 4초마다 가까운 좀비를 밀어낸다
  function updateAura(dt) {
    if (safe) return;
    vfx.aura(player.pos, rankOf(myLevel), dt);
    if (!grown.aura || (auraT += dt) < AURA.every) return;
    let any = false;
    for (const z of zombies) {
      const dx = z.position.x - player.pos.x, dz = z.position.z - player.pos.z;
      if (Math.hypot(dx, dz) > AURA.radius || Math.abs(z.position.y - player.pos.y) > 4) continue;
      shove(z, dx, dz, knockOf(AURA.push, z.scale.x)); any = true;
    }
    if (any) { auraT = 0; vfx.ring(player.pos, 0.6, AURA.radius, 0.45, 0xffcf59); }
  }
  // 발밑 고리: 땅을 따라다니고, 지붕 아래에서는 바닥 색에 가까워지고, 1인칭에서는 숨는다
  let roofT = 0;
  function updateFootRing(dt) {
    const n = footRing.node, g = nearView ? null : surfaceBelow(player.pos.x, player.pos.y, player.pos.z);
    n.visible = g !== null;
    if (g === null) return;
    n.position.set(player.pos.x, g + 0.12, player.pos.z);
    n.scale.setScalar(Math.max(0.5, 1 - (player.pos.y - g) * 0.04)); // 높이 날수록 작게
    if ((roofT -= dt) > 0) return;
    roofT = 0.25;
    const x = Math.round(player.pos.x), z = Math.round(player.pos.z), y = Math.round(player.pos.y);
    let roof = false;
    for (let k = y + 2; k <= y + 8 && !roof; k++) roof = solid(x, k, z);
    batch.setTint(footRing, roof ? groundTint() ?? 0x88756d : null, 0.6);
  }

  function physicsStep(dt) {
    const now = performance.now();
    // 끼임 탈출: 다른 플레이어가 내 위치에 블록을 설치하는 등으로 몸이 블록에 묻히면 위로 밀어낸다
    if (aabbSolid(player.pos.x, player.pos.y, player.pos.z)) {
      let freed = false;
      for (let up = 1; up <= 6; up++) {
        if (!aabbSolid(player.pos.x, player.pos.y + up, player.pos.z)) {
          player.pos.y += up;
          player.vel.set(0, 0, 0);
          freed = true;
          break;
        }
      }
      if (!freed) respawn();
    }
    // 발/몸/발밑 셀 속성 조회 (O(1) 셀 조회 — 전수 스캔 아님)
    const ccx = Math.round(player.pos.x), ccz = Math.round(player.pos.z);
    const bodyDef = BLOCK_TYPES[typeAt(ccx, Math.round(player.pos.y + 0.5), ccz)] || null;
    const footDef = BLOCK_TYPES[typeAt(ccx, Math.round(player.pos.y - 0.3), ccz)] || null;
    const belowDef = BLOCK_TYPES[typeAt(ccx, Math.round(player.pos.y) - 1, ccz)] || null;
    const swimming = inWater = !!(bodyDef && bodyDef.swim);

    // 용암: 발/몸 셀이 hazard면 리스폰
    if ((bodyDef && bodyDef.hazard) || (footDef && footDef.hazard)) {
      vfx.zombiePop(player.pos, { color: 0xf0642a });
      if (window.BQ) BQ.sound('hurt');
      respawn();
    }

    const speed = (now < player.speedBoostUntil ? PLAYER.SPEED * 1.9 : PLAYER.SPEED) * (swimming ? 0.6 : 1);
    // 카메라 기준 이동 방향
    const mv = input.move;
    let dx = 0, dz = 0;
    if (mv.lengthSq() > 0.01) {
      const sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
      dx = (mv.x * cos - mv.y * sin) * speed;
      dz = (-mv.x * sin - mv.y * cos) * speed;
      if (now >= player.faceUntil) player.yaw = Math.atan2(dx, dz); // 방금 쏜 쪽을 잠깐 바라본다
      player.moving = true;
    } else {
      player.moving = false;
    }
    // 얼음(slippery) 위 지상 이동: 목표 속도로 서서히 보간 (미끄러짐), 일반 바닥은 즉시
    if (player.grounded && belowDef && belowDef.slippery) {
      const k = Math.min(1, dt * 3);
      player.vel.x += (dx - player.vel.x) * k;
      player.vel.z += (dz - player.vel.z) * k;
    } else {
      player.vel.x = dx; player.vel.z = dz;
    }
    // 구르기·대시는 걷기 대신 속도를 정한다. 안전 모드에서는 부르지 않아 기운도 반격 시간도 멈춘다
    const act = safe ? null : moves.update(dt, moveCtx()), rushing = Boolean(act && act.move);
    if (rushing) {
      player.vel.x = act.move.x; player.vel.z = act.move.z;
      player.yaw = Math.atan2(moves.dir.x, moves.dir.z); player.moving = true;
      _was.copy(player.pos);
    }
    if (act && act.tiredNow) { vfx.tired(player.pos); if (window.BQ) BQ.sound('tired'); emit('tired', {}); }
    if (swimming) {
      // 수영: 중력 1/4, 최대 낙하 3, 점프키를 누르고 있으면 위로 헤엄
      player.vel.y = Math.max(player.vel.y - PLAYER.GRAVITY * 0.25 * dt, -3);
      if (jumpHeld) player.vel.y = 4;
      if (Math.random() < dt * 8) burst(player.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x83d3d9, 1, 0.2); // 물 파티클
    } else {
      player.vel.y = Math.max(player.vel.y - PLAYER.GRAVITY * dt, -PLAYER.MAX_FALL);
    }

    // 상승 기류: 몸 셀 아래 3칸 내 fan 블록이 있으면 위로 밀어올린다
    for (let dy2 = 1; dy2 <= 3; dy2++) {
      const uDef = BLOCK_TYPES[typeAt(ccx, Math.round(player.pos.y) - dy2, ccz)];
      if (uDef && uDef.updraft) {
        player.vel.y = Math.min(player.vel.y + 40 * dt, 9);
        if (Math.random() < 0.5) burst(player.pos.clone().add(new THREE.Vector3(0, -0.2, 0)), 0x79e1dd, 1, 0.14);
        break;
      }
    }

    if (input.jumpQueued) {
      input.jumpQueued = false;
      const canGround = player.grounded || player.coyote > 0;
      if (canGround) {
        player.vel.y = PLAYER.JUMP_V;
        player.jumpsUsed = 1;
        player.coyote = 0;
      } else if (player.jumpsUsed < 2) {
        player.vel.y = PLAYER.JUMP_V * 0.92; // 이중 점프
        player.jumpsUsed = 2;
        vfx.jump(player.pos);
        if (window.BQ) BQ.sound('click');
      }
    }

    // 점프를 누르고 있으면 난다 (제트팩 연료를 먼저, 그다음 기운). 지치면 활공
    if (act && act.fly) {
      player.vel.y = Math.min(player.vel.y + 55 * dt, act.rise);
      jetFuel = Math.max(0, jetFuel - act.fuelUsed);
      jetting = act.fuelUsed > 0;
      if (!jetting) vfx.fly(player.pos);
      if (now > jetSoundAt && window.BQ) { jetSoundAt = now + (jetting ? 150 : 200); BQ.sound(jetting ? 'jet' : 'fly'); }
    } else if (act && act.glide) player.vel.y = Math.max(player.vel.y, -MOVE.glide);
    if (rushing && airDash) player.vel.y = 0; // 공중 대시는 떨어지지 않고 곧게

    const wasAir = !player.grounded, fall = -player.vel.y; // 착지 먼지의 크기를 정한다
    // 서브스텝으로 터널링 방지
    const maxDisp = Math.max(Math.abs(player.vel.x), Math.abs(player.vel.y), Math.abs(player.vel.z)) * dt;
    const steps = Math.max(1, Math.ceil(maxDisp / 0.35));
    const sdt = dt / steps;
    // 자동 계단 오르기: 땅에서 걷다가 한 칸 높이 턱에 막히면(머리 위·턱 위가 비어 있을 때) 살짝 뛰어오른다
    const canStep = player.grounded && player.moving && player.vel.y <= 0;
    let wantStep = false;
    for (let s = 0; s < steps; s++) {
      // X
      let nx = player.pos.x + player.vel.x * sdt;
      if (aabbSolid(nx, player.pos.y, player.pos.z)) {
        if (canStep && !aabbSolid(nx, player.pos.y + 1.02, player.pos.z)) wantStep = true;
        nx = player.pos.x; player.vel.x = 0;
      }
      player.pos.x = nx;
      // Z
      let nz = player.pos.z + player.vel.z * sdt;
      if (aabbSolid(player.pos.x, player.pos.y, nz)) {
        if (canStep && !aabbSolid(player.pos.x, player.pos.y + 1.02, nz)) wantStep = true;
        nz = player.pos.z; player.vel.z = 0;
      }
      player.pos.z = nz;
      // Y — 충돌 시 블록 표면에 스냅해 착지가 붕 뜨지 않게 한다
      let ny = player.pos.y + player.vel.y * sdt;
      if (aabbSolid(player.pos.x, ny, player.pos.z)) {
        if (player.vel.y < 0) {
          const cy = Math.ceil(ny - 0.5 + 0.001); // 발밑 충돌 셀
          const snapped = cy + 0.5;
          if (!aabbSolid(player.pos.x, snapped, player.pos.z)) player.pos.y = snapped;
          player.grounded = true; player.jumpsUsed = 0; player.coyote = 0.12;
        } else if (player.vel.y > 0) {
          const cy = Math.floor(ny + PLAYER.HEIGHT + 0.5 - 0.001); // 머리 위 충돌 셀
          const snapped = cy - 0.5 - PLAYER.HEIGHT;
          if (!aabbSolid(player.pos.x, snapped, player.pos.z)) player.pos.y = snapped;
        }
        player.vel.y = 0;
      } else {
        player.pos.y = ny;
      }
    }
    // 거대 보스의 몸속에 서 있지 않게 밀려난다 (구르는 중에는 다리 사이로 빠져나간다)
    const out = moves.invulnerable ? null : boss.pushOut(player.pos.x, player.pos.y, player.pos.z);
    if (out) {
      const k = Math.min(1, 9 * dt / Math.hypot(out.x, out.z)), ox = out.x * k, oz = out.z * k;
      for (const [x, z] of [[ox, oz], [-oz, ox], [oz, -ox]]) { // 뒤가 막혔으면 옆으로 돌아 나온다
        if (aabbSolid(player.pos.x + x, player.pos.y, player.pos.z + z)) continue;
        player.pos.x += x; player.pos.z += z;
        break;
      }
    }
    // 맵 바깥 하늘로는 나가지 못한다 (난간처럼 멈추고, 놓으면 떨어져 성에서 다시 시작한다)
    player.pos.x = Math.max(-FLY_EDGE, Math.min(FLY_EDGE, player.pos.x)); player.pos.z = Math.max(-FLY_EDGE, Math.min(FLY_EDGE, player.pos.z));
    // 접지 판정 (아래로 살짝 밀어보기)
    player.grounded = aabbSolid(player.pos.x, player.pos.y - 0.05, player.pos.z) && player.vel.y <= 0;
    if (wantStep && player.grounded && autoStep && !aabbSolid(player.pos.x, player.pos.y + 1.02, player.pos.z)) {
      player.vel.y = STEP_UP_V + PLAYER.GRAVITY * dt * 0.5; // 한 칸(1.26블록)만 넘는 작은 점프(느린 기기에서 긴 프레임 때문에 낮아지는 만큼 보탠다) — 이중 점프 1회는 남겨 둔다
      player.grounded = false;
      player.jumpsUsed = 1;
      player.coyote = 0;
    }
    if (player.grounded) {
      if (wasAir && fall > 7 && !swimming) {
        vfx.land(player.pos, (fall - 4) / 14, groundTint());
        if (fall > 12 && window.BQ) BQ.sound('land');
        const drop = fallTop - player.pos.y;
        if (grown.meteor && drop >= METEOR.fall && !safe) meteorLand(drop);
      }
      fallTop = player.pos.y;
      player.jumpsUsed = 0;
      player.coyote = 0.12;
    } else {
      player.coyote = Math.max(0, player.coyote - dt);
      fallTop = swimming || (act && (act.fly || act.glide)) ? player.pos.y : Math.max(fallTop, player.pos.y); // 날거나 활공한 높이는 떨어진 것으로 치지 않는다
    }

    // 트램펄린: 발밑 블록이 bouncy면 크게 튀어오른다
    if (player.grounded) {
      const bDef = BLOCK_TYPES[typeAt(Math.round(player.pos.x), Math.round(player.pos.y) - 1, Math.round(player.pos.z))];
      if (bDef && bDef.bouncy) {
        player.vel.y = 18;
        player.grounded = false;
        player.coyote = 0;
        if (window.BQ) BQ.sound('bounce');
        vfx.land(player.pos, 1.2, 0xf497a8);
      }
    }

    if (player.pos.y < -25) respawn();

    mesh.position.copy(player.pos);
    // 총을 들면 몸도 십자선 쪽을 본다 (보이는 것만 — 걷는 방향·보내는 위치는 그대로). 구르고 대시할 때는 가는 쪽을 본다
    const doing = moves.state, facing = aim.on && !rushing && now >= player.faceUntil, face = facing ? cam.yaw + Math.PI : player.yaw;
    mesh.rotation.y += facing && !calm ? turnBy(face - mesh.rotation.y) * Math.min(1, dt * 18) : turnBy(face - mesh.rotation.y);
    const look = mesh.userData.look;
    look.fly = doing === 'fly'; look.calm = calm; look.fold += ((aim.on || doing === 'roll' ? 1 : 0) - look.fold) * Math.min(1, dt * 10); look.slim = aim.on ? look.fold : 0;
    animateCharacter(mesh, player.moving && !look.fly, dt);
    poseCharacter(mesh, doing, rushing ? moves.t / MOVE[doing === 'dash' ? 'dash' : 'roll'].sec : 0, player.moving, dt);
    hands.pose(dt, aim.on && doing !== 'roll' ? 1 : 0, nearView, camera.aspect);
    if (rushing) { if (doing === 'dash') vfx.dash(_was, player.pos); else vfx.roll(player.pos, moves.dir); }
    updateFootRing(dt);
    updateAura(dt);
    wearJetpack();
    if (jetting) { jetting = false; jetFire(); }

    // 걸음 먼지와 빠른 신발의 바람
    if (!player.moving || rushing) return;
    _dir.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    if (now < player.speedBoostUntil) vfx.speed(player.pos, _dir);
    if (player.grounded && (stepT -= dt) <= 0) { stepT = 0.3; vfx.step(player.pos, groundTint()); }
  }
  const DEG = Math.PI / 180;
  const turnBy = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2; // 가까운 쪽으로 도는 각도
  const _dir = new THREE.Vector3(), _at = new THREE.Vector3(), _was = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);
  let jetting = false, jetSoundAt = 0, stepT = 0;
  function groundTint() {
    const t = typeAt(Math.round(player.pos.x), Math.round(player.pos.y) - 1, Math.round(player.pos.z));
    return t ? blockTint(t) : undefined;
  }
  // 불꽃은 제트팩의 두 분사구 사이에서 나온다
  function jetFire() {
    const [a, b] = jetpack ? jetpack.model.nozzles : [];
    if (a) { mesh.updateWorldMatrix(true, true); jetpack.node.localToWorld(_at.set((a.x + b.x) / 2, a.y, a.z)); } else _at.copy(player.pos);
    vfx.jet(_at, _down);
  }

  const NEAR_IN = 2.2, NEAR_OUT = 2.7; // 1인칭 전환 거리(들어갈 때/나올 때 — 경계에서 깜빡이지 않게 차이를 둔다)
  const UP = new THREE.Vector3(0, 1, 0);
  let nearView = false;
  const _right = new THREE.Vector3(), _flat = new THREE.Vector3(), _shift = new THREE.Vector3();
  const BOSS_NEAR = 3.2; // 대왕 때문에 다가설 때 가장 가까운 거리
  let ghostT = 0, pullT = 0, lastDist = 0; // 대왕을 숨길 남은 시간, 대왕에게 밀려 다가선 뒤의 남은 시간, 지난 프레임의 거리
  let duck = 0; // 카메라를 낮춘 정도 (0~1)
  // 화각: 저격총을 겨누면 좁아지고(확대), 대시하는 순간에는 살짝 넓어진다
  const FOV = 70;
  let fov = FOV;
  function updateFov(dt) {
    const zoom = aim.on && heldId === 'gun' && !safe ? gun.zoom : 1;
    const to = 2 / DEG * Math.atan(Math.tan(FOV / 2 * DEG) / zoom) + (moves.state === 'dash' && !calm ? 7 : 0);
    fov += (to - fov) * (calm ? 1 : Math.min(1, dt * 12));
    if (Math.abs(fov - camera.fov) < 0.02) return;
    camera.fov = fov; camera.updateProjectionMatrix();
  }
  // 카메라와 내 캐릭터 사이를 대왕이 가로막으면 그리지 않는다. 팔이 흔들려도 깜빡이지 않게 잠깐 이어 간다
  function hideGiant(dt, from, dir, dist) {
    ghostT = boss.hitRay(from, dir, dist, 0.15) ? 0.25 : Math.max(0, ghostT - dt);
    boss.setHidden(ghostT > 0);
  }
  function updateCamera(dt) {
    updateFov(dt);
    // 조준 전환은 약 0.2초에 걸쳐 부드럽게 (움직임 줄이기에서는 바로)
    aim.k = calm ? (aim.on ? 1 : 0) : Math.max(0, Math.min(1, aim.k + (aim.on ? dt : -dt) * 5));
    if (skyLeft > 0 && (skyLeft -= dt) <= 0) { aim.pitchTo = aim.pitchBack; aim.pitchBack = null; }
    if (aim.pitchTo !== null) {
      cam.pitch += (aim.pitchTo - cam.pitch) * (calm ? 1 : Math.min(1, dt * (skyLeft > 0 ? 5 : 10)));
      if (Math.abs(aim.pitchTo - cam.pitch) < 0.005) { cam.pitch = aim.pitchTo; aim.pitchTo = null; }
    }
    const target = player.pos.clone().add(new THREE.Vector3(0, 1.5, 0));
    const dir = new THREE.Vector3(
      Math.sin(cam.yaw) * Math.cos(cam.pitch),
      Math.sin(cam.pitch),
      Math.cos(cam.yaw) * Math.cos(cam.pitch)
    );
    // 카메라가 지형에 파묻히지 않도록 DDA로 거리 클램프 (장애물보다 멀어지면 안 된다)
    // 쿵쿵 대왕이 뒤에 바짝 서 있으면 그 앞까지만 다가온다. 1인칭으로 바뀔 만큼 가까워지지는 않고, 그래도 몸속이면 대왕을 잠깐 그리지 않는다
    const clearDist = (from, far = cam.dist) => {
      const h = raycastVoxel(from, dir, far), wall = h ? Math.max(0.4, Math.min(far, h.dist - 0.45)) : far;
      const big = boss.hitRay(from, dir, wall, 0.5);
      if (!big) return wall;
      pullT = 0.6;
      return Math.min(wall, Math.max(big.t, BOSS_NEAR));
    };
    let dist = clearDist(target);
    // 다리·처마 밑: 1인칭으로 바뀌기 전에 카메라를 낮춰 본다. 뒤가 트여 있으면 그대로 뒤에서 따라간다
    const flat = cam.pitch > 0.02 ? raycastVoxel(target, _flat.set(Math.sin(cam.yaw), 0, Math.cos(cam.yaw)), 5.2) : true;
    const wantDuck = dist < (duck > 0 ? 4 : 3) && !flat;
    duck = calm ? (wantDuck ? 1 : 0) : Math.max(0, Math.min(1, duck + (wantDuck ? dt : -dt) * 6));
    if (duck > 0) {
      const p = cam.pitch * (1 - duck);
      dir.set(Math.sin(cam.yaw) * Math.cos(p), Math.sin(p), Math.cos(cam.yaw) * Math.cos(p));
      dist = Math.max(clearDist(target), wantDuck ? NEAR_OUT : 0);
    }
    // 좁은 곳(굴·수직 갱도·벽에 등을 댄 자리)에서는 카메라가 캐릭터 머리 속으로 밀려 들어간다.
    // 그때는 1인칭으로 바꿔 캐릭터를 숨기고 눈높이에서 정면을 본다 — 굴을 파 들어갈 때 앞이 보인다.
    const wantNear = dist < (nearView ? NEAR_OUT : NEAR_IN);
    if (wantNear !== nearView) { nearView = wantNear; mesh.visible = !nearView; }
    if (nearView) {
      aim.side = aim.up = 0;
      hideGiant(dt, target, dir, 0.1);
      camera.position.copy(target);
      camera.lookAt(target.x - dir.x, target.y - dir.y, target.z - dir.z);
      return;
    }
    if (aim.k > 0) {
      // 벽이 있으면 그 앞까지만 비키고(벽 속을 들여다보지 않게), 뒤가 막히면 덜 비킨다
      const e = aim.k * aim.k * (3 - 2 * aim.k), tall = Math.max(0, Math.min(1, (1.3 - camera.aspect) / 0.7));
      const back = cam.dist + (AIM_BACK + (AIM_BACK_TALL - AIM_BACK) * tall - cam.dist) * e;
      const room = (from, way, want) => { const h = raycastVoxel(from, way, want + 0.4); return h ? Math.max(0, Math.min(want, h.dist - 0.4)) : want; };
      const stand = (side, up) => { _shift.copy(target).addScaledVector(_right, side); _shift.y += up; return clearDist(_shift, back); };
      _right.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
      let side = 0, up = 0;
      for (const k of [e, e * 0.66, e * 0.33]) {
        side = room(target, _right, AIM_SIDE * k);
        up = room(_shift.copy(target).addScaledVector(_right, side), UP, AIM_UP * k);
        if (stand(side, up) >= NEAR_IN) break;
        side = up = 0;
      }
      // 막히면 바로 붙고, 트이면 서서히 다시 비켜 선다 (화면이 툭툭 튀지 않게)
      aim.side = calm ? side : Math.min(side, aim.side + dt * 7); aim.up = calm ? up : Math.min(up, aim.up + dt * 5);
      dist = Math.min(dist, back);
      const d2 = stand(aim.side, aim.up);
      if (d2 >= NEAR_IN) { target.copy(_shift); dist = d2; }
    } else aim.side = aim.up = 0;
    if (pullT > 0) { pullT -= dt; dist = Math.min(dist, lastDist + dt * 12); } // 대왕이 비키면 서서히 물러난다
    lastDist = dist;
    hideGiant(dt, target, dir, dist);
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    // 폭죽 구경: 카메라가 땅에 닿아 더 낮아질 수 없으니 고개만 든다 → 폭죽이 화면 가운데에서 터진다
    skyTilt = Math.max(0, Math.min(1, skyTilt + (skyLeft > 0 ? dt : -dt) * 2.2));
    if (skyTilt > 0) camera.rotateX(skyTilt * skyTilt * (3 - 2 * skyTilt) * 0.3);
  }

  // ---------- DDA 복셀 레이캐스트 ----------
  function raycastVoxel(origin, dir, maxDist) {
    let x = Math.round(origin.x), y = Math.round(origin.y), z = Math.round(origin.z);
    const stepX = dir.x > 0 ? 1 : -1, stepY = dir.y > 0 ? 1 : -1, stepZ = dir.z > 0 ? 1 : -1;
    const tDeltaX = Math.abs(1 / (dir.x || 1e-9)), tDeltaY = Math.abs(1 / (dir.y || 1e-9)), tDeltaZ = Math.abs(1 / (dir.z || 1e-9));
    const bound = (o, i, st) => ((st > 0 ? i + 0.5 - o : o - (i - 0.5)));
    let tMaxX = bound(origin.x, x, stepX) * tDeltaX;
    let tMaxY = bound(origin.y, y, stepY) * tDeltaY;
    let tMaxZ = bound(origin.z, z, stepZ) * tDeltaZ;
    let face = null, t = 0;
    const cells = Math.max(64, Math.ceil(maxDist * 1.8)); // 멀리 볼 때는 그만큼 더 훑는다
    for (let i = 0; i < cells; i++) {
      if (solid(x, y, z) && t > 0.001) {
        return { key: keyOf(x, y, z), type: typeAt(x, y, z), dist: t, face, pos: { x, y, z } };
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) { x += stepX; t = tMaxX; tMaxX += tDeltaX; face = [-stepX, 0, 0]; }
      else if (tMaxY < tMaxZ) { y += stepY; t = tMaxY; tMaxY += tDeltaY; face = [0, -stepY, 0]; }
      else { z += stepZ; t = tMaxZ; tMaxZ += tDeltaZ; face = [0, 0, -stepZ]; }
      if (t > maxDist) return null;
    }
    return null;
  }

  function screenRay(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    return rc;
  }

  // 화면 탭 → 월드 상호작용 판정
  function pickAt(clientX, clientY, maxDist = 7) {
    const rc = screenRay(clientX, clientY);
    // 1) 퀴즈 블록 우선 — 단, 플레이어 근처에 있는 블록만 (멀리서/벽 너머 개봉 방지)
    const quizHit = rc.intersectObjects(quizGroup.children, true)[0];
    if (quizHit) {
      let obj = quizHit.object;
      while (obj && obj.userData.quizIndex === undefined) obj = obj.parent;
      if (obj && obj.position.distanceTo(player.pos) < 8) return { kind: 'quiz', index: obj.userData.quizIndex };
    }
    // 2) 보물상자 — 근처에서 탭하면 1회 오픈
    const tHit = rc.intersectObjects(treasureGroup.children, true)[0];
    if (tHit) {
      let obj = tHit.object;
      while (obj && obj.userData.treasureIndex === undefined) obj = obj.parent;
      if (obj && obj.position.distanceTo(player.pos) < 7) {
        if (!obj.userData.opened) openTreasure(obj);
        return { kind: 'treasure', index: obj.userData.treasureIndex };
      }
    }
    // 3) 복셀
    const hit = raycastVoxel(rc.ray.origin, rc.ray.direction, maxDist + cam.dist + 1);
    if (hit) {
      const playerDist = new THREE.Vector3(hit.pos.x, hit.pos.y, hit.pos.z).distanceTo(player.pos);
      if (playerDist <= maxDist) return { kind: 'block', ...hit };
    }
    return null;
  }

  function clearJump() { input.jumpQueued = false; jumpHeld = false; }

  // 캐릭터 정면 1.6칸의 빈 셀 (정면 설치용) — 발높이 → 머리높이 순서로 탐색
  function frontCell() {
    const fx = Math.round(player.pos.x + Math.sin(player.yaw) * 1.6);
    const fz = Math.round(player.pos.z + Math.cos(player.yaw) * 1.6);
    if (Math.abs(fx) >= WORLD_R || Math.abs(fz) >= WORLD_R) return null;
    const footY = Math.round(player.pos.y + 0.5); // 발높이 셀 (발 블록 +1)
    for (const y of [footY, footY + 1]) {
      const key = keyOf(fx, y, fz);
      if (store.inb(fx, y, fz) && store.get(fx, y, fz) === 0) return { x: fx, y, z: fz, key };
    }
    return null;
  }

  // ---------- 공용 리소스 정리 헬퍼 ----------
  // 공유 리소스(히트 박스·비콘·발사체 등)는 userData.shared로 표시해 지우지 않는다
  const hitGeo = new THREE.BoxGeometry(1, 1, 1);
  hitGeo.userData.shared = true;
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  hitMat.userData.shared = true;
  // 탭 판정용 투명 상자 (그리지는 않고 레이캐스트에만 쓰인다)
  function makeHitBox(w, h, d, y = 0) {
    const m = new THREE.Mesh(hitGeo, hitMat);
    m.scale.set(w, h, d);
    m.position.y = y;
    m.visible = false;
    return m;
  }
  function disposeObject(root) {
    batch.removeUnder(root); // 배치에 올린 복셀 모델 반납
    root.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (m.userData.shared) continue;
        if (m.map) m.map.dispose();
        m.dispose();
      }
    });
  }

  // ---------- 폭탄 ----------
  const bombs = [];
  function dropBomb(pos, { remote } = {}) {
    const inst = batch.add(VOX.buildBomb());
    const bomb = inst.node;
    bomb.position.copy(pos).add(new THREE.Vector3(0, 0.4, 0));
    bomb.userData.fuse = 2;
    bomb.userData.remote = remote;
    bombs.push(bomb);
    scene.add(bomb);
    return bomb;
  }
  const GROUND_BLAST = 0.6;
  // hit = 좀비에게 주는 피해와 밀치기, push = 내가 가까우면 튕겨 나가는지 (내 로켓은 나를 밀지 않는다)
  function explodeAt(pos, { radius = 2.6, remote, depth = 0, hit = { damage: 160 * grown.power, knock: 1.6 }, push = true, sound = null } = {}) {
    // 파괴 가능한 블록 수집
    const destroyed = [];
    const r = Math.ceil(radius);
    const cx = Math.round(pos.x), cy = Math.round(pos.y), cz = Math.round(pos.z);
    for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) for (let z = cz - r; z <= cz + r; z++) {
      const type = typeAt(x, y, z);
      if (!type || !BLOCK_TYPES[type].breakable) continue;
      // 자연 지형(언덕 높이 이하의 땅)은 폭발에 잘 버틴다 — 얕은 구덩이만 남는다.
      // 건물·나무처럼 땅 위에 놓인 블록은 반경 전체가 부서진다. (모든 접속자가 같은 지형 높이를 쓰므로 결과도 같다)
      const reach = y <= hillAt(x, z) ? radius * GROUND_BLAST : radius;
      if (Math.hypot(x - pos.x, y - pos.y, z - pos.z) > reach) continue;
      destroyed.push({ key: keyOf(x, y, z), type });
    }
    for (const d of destroyed) removeBlock(d.key, { silent: true });
    flushDirty();
    // 연출 — 줄줄이 터질 때는 vfx가 번쩍임을 한 번으로 묶고 수를 제한한다
    vfx.explosion(pos, { radius });
    boomAt(pos, radius);
    if (sound) soundAt(sound, pos);
    // TNT 연쇄 폭발 — 이번 폭발로 부서진 TNT를 다시 터뜨린다 (깊이 제한으로 폭주 방지)
    if (depth < 4) {
      for (const d of destroyed) {
        if (!BLOCK_TYPES[d.type] || !BLOCK_TYPES[d.type].explosive) continue;
        const [ex, ey, ez] = parseKey(d.key);
        const more = explodeAt(new THREE.Vector3(ex, ey, ez), { radius, remote, depth: depth + 1 });
        for (const m of more) destroyed.push(m);
      }
    }
    // 좀비 폭발 피해 (범위 내 좀비에게 큰 피해)
    // 친구가 터뜨린 것은 내 점수가 되지 않는다
    if (!remote) damageZombiesInRadius(pos, radius + 0.6, hit.damage, hit);
    // 플레이어 넉백 — 밀린 위치가 블록 속이면 밀지 않는다 (벽 끼임 방지)
    if (!remote && push) {
      const d = player.pos.clone().sub(pos);
      const dist = d.length();
      if (dist < radius + 1.5) {
        d.normalize();
        player.vel.y = 8;
        const nx = player.pos.x + d.x * 0.4;
        const nz = player.pos.z + d.z * 0.4;
        if (!aabbSolid(nx, player.pos.y, nz)) {
          player.pos.x = nx;
          player.pos.z = nz;
        }
      }
    }
    return destroyed; // [{key, type}] — 호출부에서 상자 전리품·서버 동기화를 처리
  }
  let onBombExploded = null;
  function updateBombs(dt) {
    for (let i = bombs.length - 1; i >= 0; i--) {
      const b = bombs[i];
      b.userData.fuse -= dt;
      batch.setTint(b.userData.voxInst, Math.floor(b.userData.fuse * 6) % 2 ? null : 0xc64937, 0.75); // 깜빡임
      const s = 1 + Math.sin(b.userData.fuse * 20) * 0.06;
      b.scale.setScalar(s);
      const tip = b.userData.voxInst.model.fuse;
      vfx.fuse(_at.set(tip.x, tip.y, tip.z).multiplyScalar(s).add(b.position));
      if ((b.userData.hiss = (b.userData.hiss || 0) - dt) <= 0) { b.userData.hiss = 0.25; soundAt('fuse', b.position); }
      if (b.userData.fuse <= 0) {
        const at = b.position.clone();
        const wasRemote = b.userData.remote;
        batch.remove(b.userData.voxInst);
        bombs.splice(i, 1);
        const keys = explodeAt(at, { remote: wasRemote });
        if (!wasRemote && onBombExploded) onBombExploded(at, keys);
      }
    }
  }

  // ---------- 발사체 (총) ----------
  // 황금 총알(정답 보상): 남은 시간은 놀 때만 줄어든다 — 해설을 읽는 동안에는 멈춘다
  let boostLeft = 0;
  function setBulletBoost(seconds) { const n = Math.max(0, Number(seconds) || 0); boostLeft = n ? Math.max(boostLeft, n) : 0; refreshHeld(); }
  function getBulletBoost() { return boostLeft; }
  // 총구의 번쩍임과 불꽃 줄기는 손에 든 총에서, 판정은 origin(가슴)에서 시작한다
  // 친구가 쏘면 id의 캐릭터가 잠깐 총을 꺼내 든다
  // gun = 총 번호, boost = 반격 배수 (맞힐 때 피해에 곱한다)
  function shootFrom(origin, dir, { remote = false, id = null, gun: which = remote ? 1 : gunId, level = gunLevel, golden = !remote && boostLeft > 0, boost = 1 } = {}) {
    const r = remote ? remotes.get(id) : null, from = origin.clone().addScaledVector(dir, 0.6);
    const stats = gunStats(which, level);
    which = gunOf(which).id; level = cleanStep(level);
    let held = remote ? null : hands;
    if (r) {
      held = r.hands || (r.hands = createHands(batch, r.mesh.userData));
      held.set('gun', { gun: which, level, golden });
      r.gunLeft = REMOTE_GUN_SEC;
      // 소식이 드문드문 오면 캐릭터가 아직 쏜 자리까지 걸어오지 못했다 → 얼른 따라붙게 하고, 불꽃은 진짜 쏜 자리에서 시작한다
      if (!r.seen) updateRemote(id, { x: origin.x, y: origin.y - 1.4, z: origin.z, yaw: r.target.yaw, anim: 'idle' });
      r.left = Math.min(r.left, 0.15);
      if (Math.hypot(dir.x, dir.z) > 0.05) r.mesh.rotation.y = r.target.yaw = Math.atan2(dir.x, dir.z);
    }
    if (held) {
      held.pose(0, 1, held.near, camera.aspect);
      const there = !r || Math.hypot(r.mesh.position.x - origin.x, r.mesh.position.z - origin.z) < 1.5;
      if (there && held.muzzle(_at) && gunClear(origin, held.near)) from.copy(_at);
    }
    const again = vfx.muzzle(from, dir, { level, golden, remote, gun: which }); // 빠르게 연달아 쏘는 중이면 반동도 작게 — 화면이 계속 들썩이지 않는다
    if (held) held.recoil(again ? 0.5 : 1);
    shots.fire(origin, dir, { from, remote, level, golden, gun: which, stats, boost });
    const name = which > 1 ? 'gun' + which : golden ? 'shootGold' : 'shoot' + level;
    if (remote) soundAt(name, origin, 0.6);
    else {
      if (window.BQ) BQ.sound(name, { volume: 1, pitch: which > 1 && golden ? 1.15 : 1 });
      if (!calm) { kick = again ? 0.4 : 1; kickBy = which > 1 ? 0.003 + stats.shake * 0.02 : 0.004 + level * 0.0022; }
    }
  }
  const REMOTE_GUN_SEC = 4;
  // 총구가 벽 속이면 가슴 앞에서 시작한다. 1인칭의 작은 총은 같은 자리에 보이는 만큼 멀리 밀어 준다
  function gunClear(origin, first) {
    if (first) {
      _dir.copy(_at).sub(camera.position);
      const near = _dir.length(), wall = raycastVoxel(camera.position, _dir.divideScalar(near), near * 5);
      _at.copy(camera.position).addScaledVector(_dir, Math.max(near, wall ? wall.dist - 0.2 : near * 5));
      return true;
    }
    return !solid(Math.round(_at.x), Math.round(_at.y), Math.round(_at.z));
  }
  // 겨눌 곳 찾기: 화면 반직선에서 "내 캐릭터보다 먼" 첫 좀비·블록 (카메라와 나 사이의 것은 무시)
  const AIM_FAR = 160;
  function aimPoint(ray, { from, zombie, dist }) {
    return zombie && zombie !== GIANT ? zombieBody(zombie, from.y + ray.direction.y * dist, 1.75) : from.addScaledVector(ray.direction, dist);
  }
  function aimHit(ray, chest, pad) {
    const skip = Math.max(0, chest.clone().sub(ray.origin).dot(ray.direction)) + 0.5;
    const from = ray.origin.clone().addScaledVector(ray.direction, skip);
    const zHit = targetByRay(from, ray.direction, AIM_FAR, pad);
    const bHit = raycastVoxel(from, ray.direction, AIM_FAR);
    if (zHit && (!bHit || zHit.t < bHit.dist)) return { from, zombie: zHit.z, dist: zHit.t };
    return { from, zombie: null, dist: bHit ? bHit.dist + 0.05 : AIM_FAR };
  }
  const centreRay = () => ({ origin: camera.position.clone(), direction: camera.getWorldDirection(new THREE.Vector3()) });
  // 버튼으로 쏠 때 겨누는 곳: 조준 도움 → 화면 가운데. 카메라가 옆에 서 있어서 가까운 벽을 보면 총알이 옆으로 비스듬해진다
  // → 좀비가 아니면 바라보는 쪽에서 12도까지만 꺾어 캐릭터 정면으로 곧게 내보낸다
  function buttonAim(chest) {
    const ray = centreRay(), hit = aimHit(ray, chest, 0.1), held = findLock(chest), to = aimPoint(ray, hit);
    if (hit.zombie && (!held || hit.zombie === held)) return to; // 십자선이 몸에 딱 맞으면 그 자리로 — 머리를 겨누면 급소
    if (held) return lockPoint(held, chest.y);
    const dx = to.x - chest.x, dz = to.z - chest.z, fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
    const off = Math.atan2(dx * fz - dz * fx, dx * fx + dz * fz), keep = Math.max(-LOCK.cone, Math.min(LOCK.cone, off));
    if (off === keep) return to;
    const far = Math.hypot(dx, dz), c = Math.cos(keep) * far, n = Math.sin(keep) * far;
    return to.set(chest.x + fx * c + fz * n, to.y, chest.z + fz * c - fx * n);
  }
  const chestOf = () => player.pos.clone().setY(player.pos.y + 1.4);
  // 지금 버튼으로 쏘면 진짜로 맞을 자리의 화면 좌표와, 그게 좀비인지 (십자선 표시용 — 1초에 열 번쯤 묻는다)
  function aimSpot() {
    if (!aim.on || safe) return null;
    const chest = chestOf(), dir = buttonAim(chest).sub(chest).normalize();
    const wall = raycastVoxel(chest, dir, AIM_FAR), z = targetByRay(chest, dir, wall ? wall.dist : AIM_FAR);
    const at = toScreen(chest.addScaledVector(dir, z ? z.t : wall ? wall.dist : AIM_FAR));
    return at && { ...at, zombie: Boolean(z) };
  }
  // 좀비 몸통의 한 점 (높이는 y에 가깝게, top = 크기 1일 때 가장 높은 곳)
  function zombieBody(z, y, top = 1.4) {
    const s = z.scale.x;
    return new THREE.Vector3(z.position.x, Math.max(z.position.y + 0.4 * s, Math.min(z.position.y + top * s, y)), z.position.z);
  }
  // ----- 겨눔 붙이기: 바라보는 쪽 12도 안의 적을 붙잡고, 16도를 벗어날 때까지 놓지 않는다 -----
  const GIANT = { giant: true, crit: false }; // 과녁 목록에서 쿵쿵 대왕을 가리키는 표식
  const lockPoint = (z, y) => { if (z !== GIANT) return zombieBody(z, y, ASSIST_TOP); const b = boss.body(); return new THREE.Vector3(b.x, b.y, b.z); };
  const foes = []; // 후보 기록은 만들어 둔 것을 다시 쓴다
  let locked = null, lockT = 0;
  function dropLock() { locked = null; }
  function findLock(chest) {
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
    let n = 0;
    const put = (id, x, z, wide, far) => {
      const o = foes[n] || (foes[n] = {}), dx = x - chest.x, dz = z - chest.z, d = Math.hypot(dx, dz), along = dx * fx + dz * fz;
      n++;
      o.id = id; o.dist = d; o.far = far; o.side = dx * fz - dz * fx;
      o.angle = Math.max(0, Math.acos(Math.max(-1, Math.min(1, along / (d || 1e-6)))) - Math.atan(wide / (d || 1e-6)));
    };
    for (const z of zombies) put(z, z.position.x, z.position.z, 0, LOCK.range);
    if (boss.active) { const b = boss.body(); put(GIANT, b.x, b.z, BOSS_SIZE.body * 0.7, LOCK.boss); }
    for (let i = n; i < foes.length; i++) foes[i].id = null; // 죽은 좀비를 붙들고 있지 않게
    const was = locked;
    locked = pickLock(n === foes.length ? foes : foes.slice(0, n), locked, (z) => {
      const v = lockPoint(z, chest.y).sub(chest), len = v.length(), wall = len > 0.3 ? raycastVoxel(chest, v.divideScalar(len), len) : null;
      return !wall || wall.dist >= len - (z === GIANT ? BOSS_SIZE.body : 0.3);
    });
    if (locked && locked !== was) { if (window.BQ) BQ.sound('lock'); emit('lock', { boss: locked === GIANT }); }
    return locked;
  }
  // 1초에 열 번쯤 다시 고르고, 붙잡은 적의 자리는 lockInfo가 물을 때마다 잰다
  function updateLock(dt) {
    if (!aim.on || heldId !== 'gun' || safe) { locked = null; return; }
    if ((lockT -= dt) <= 0) { lockT = 0.1; findLock(chestOf()); }
  }
  // 붙잡은 적의 화면 자리와 체력. x, y = 가운데, w, h = 크기(CSS 픽셀) — 겨눔 괄호용
  function lockInfo() {
    if (!locked || safe) return null;
    const big = locked === GIANT ? boss.info() : null, u = big ? null : locked.userData;
    if (big === null && !u) { locked = null; return null; }
    const x = big ? big.x : locked.position.x, y = big ? big.y : locked.position.y, z = big ? big.z : locked.position.z, tall = big ? BOSS_SIZE.height * 0.85 : 1.85 * locked.scale.x;
    const a = toScreen(_at.set(x, y, z)), b = toScreen(_at.set(x, y + tall, z));
    if (!a || !b) return null;
    const h = Math.abs(a.y - b.y);
    return { id: big ? 'boss' : locked.id, boss: Boolean(big), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: h * (big ? 0.8 : 0.62), h, name: big ? big.name : ZOMBIE_TYPES[u.level].name, hp: big ? big.hp : Math.max(0, u.hp), maxHp: big ? big.maxHp : u.maxHp };
  }
  // 플레이어 사격 — 가슴에서 겨눈 곳으로 곧게. 좌표가 있으면 탭한 곳, 없으면 십자선 + 조준 도움
  // hold = 누르고 있어서 이어 나가는 발. 구르는 중이거나 아직 준비가 안 됐으면 쏘지 않고 null을 준다
  function shoot(clientX, clientY, { hold = false } = {}) {
    if (!canShoot(hold)) return null;
    const chest = chestOf(), tapped = Number.isFinite(clientX) && Number.isFinite(clientY);
    const ray = tapped ? screenRay(clientX, clientY).ray : centreRay();
    const dir = (tapped ? aimPoint(ray, aimHit(ray, chest, 0.35)) : buttonAim(chest)).sub(chest);
    if (dir.length() < 0.5) dir.copy(ray.direction);
    dir.normalize();
    if (Math.hypot(dir.x, dir.z) > 0.05) { // 캐릭터도 쏘는 쪽으로 돌아선다
      player.yaw = Math.atan2(dir.x, dir.z);
      player.faceUntil = performance.now() + 400;
      mesh.rotation.y = player.yaw;
    }
    const counter = moves.takeCounter(), golden = boostLeft > 0; // 구르기로 피한 뒤의 첫 발은 두 배
    if (counter) emit('counter', {});
    trigger.fire(hold ? gun.cooldown : 0);
    // 판정은 가슴에서 바로 시작한다 — 코앞의 좀비나 맞붙은 벽을 건너뛰지 않게
    shootFrom(chest, dir, { golden, boost: counter ? 2 : 1 });
    return { origin: chest, dir, gun: gunId, level: gunLevel, golden, ammo: gun.ammo, counter };
  }
  let dryT = 0;
  // 누르고 있으면 총의 빠르기대로 'trigger'를 알린다 → main.js가 탄약을 확인하고 shoot(…, {hold: true})을 부른다
  function updateTrigger(dt) {
    if (safe) return;
    trigger.tick(dt); dryT = Math.max(0, dryT - dt);
    for (let n = 0; firing && !dryT && n < 2 && canShoot(true); n++) {
      emit('trigger', {});
      if (canShoot(true)) dryT = 0.5; // 탄약이 없어 쏘지 못했다 → 매 프레임 다시 묻지 않는다
    }
  }
  // 번개가 옮겨 가거나 별빛이 함께 터질 곁의 적들. 벽 뒤는 뺀다
  function foesNear(at, radius, skip) {
    const found = [], clear = (to, slack) => { const v = to.clone().sub(at), len = v.length(), wall = len > 0.4 ? raycastVoxel(at, v.divideScalar(len), len) : null; return !wall || wall.dist >= len - slack; };
    for (const z of zombies) {
      if (skip && skip.has(z)) continue;
      const to = zombieBody(z, at.y);
      if (to.distanceTo(at) <= radius && clear(to, 0.4)) found.push({ z, at: to });
    }
    if (boss.active && !(skip && skip.has(GIANT))) {
      const b = boss.body(), v = new THREE.Vector3(b.x, b.y, b.z).sub(at), d = v.length(), to = at.clone().addScaledVector(v, Math.max(0, d - BOSS_SIZE.body) / (d || 1));
      if (to.distanceTo(at) <= radius && clear(to, 0.4)) found.push({ z: GIANT, at: to });
    }
    return found;
  }
  // 총알 길에서 가장 가까운 과녁 (좀비 또는 쿵쿵 대왕)
  function targetByRay(origin, dir, maxT, pad = 0, skip = null) {
    const best = zombieHitByRay(origin, dir, maxT, pad, skip);
    const big = skip && skip.has(GIANT) ? null : boss.hitRay(origin, dir, best ? best.t : maxT, pad);
    if (!big) return best;
    GIANT.crit = big.crit;
    return { z: GIANT, t: big.t };
  }
  let onProjectileHit = null;
  const shots = createShots({
    blockHit: raycastVoxel, targetsHit: targetByRay, near: foesNear, vfx,
    onZombie(p, z, at, { damage, pierced, chained, splash }) {
      const s = p.stats, big = z === GIANT, direct = !chained && !splash, u = big ? null : z.userData;
      if (!big && !zombies.includes(z)) return;
      const crit = direct && (big ? GIANT.crit : critAt(at.y, z.position.y, z.scale.x));
      const amount = hitDamage(damage, { power: grown.power, golden: p.golden, party: party > 0, crit: crit ? s.crit : 0, frozen: u && u.frozenT > 0 ? FROZEN_DAMAGE : 1, boost: p.boost });
      vfx.zombieHit(_dir.copy(at).addScaledVector(p.dir, big ? 0 : 0.55), p.dir, { level: p.level, golden: p.golden, color: big ? 0x9a73cb : ZOMBIE_TYPES[u.level].color, gun: p.gun, crit });
      const more = { dir: p.dir, crit, knock: chained ? 0 : s.knock, counter: p.boost > 1, stop: direct ? s.stop : 0, share: 1 / s.pellets, direct, zap: chained > 0, pierced };
      if (big) hitBoss(amount, at, more);
      else { if (s.slow && direct) chillZombie(z, s); damageZombie(z, amount, at, more); }
    },
    onRocket(p, at, { z, hit }) {
      const pos = at.clone().addScaledVector(p.dir, -0.25), s = p.stats;
      if (hit && BLOCK_TYPES[hit.type].explosive) { blowTnt(hit, p.remote); return; }
      if (p.remote) { showExplosion(pos, s.radius); return; } // 부서진 블록은 쏜 친구가 따로 알려 준다
      const gold = { power: grown.power, golden: p.golden, party: party > 0, boost: p.boost };
      const destroyed = explodeAt(pos, { radius: s.radius, push: false, sound: 'rocketBoom', hit: { damage: hitDamage(s.damage, gold), knock: s.knock, stop: s.stop, counter: p.boost > 1, first: z } });
      if (onBombExploded) onBombExploded(pos, destroyed);
    },
    onBlock(p, hit, at) {
      if (BLOCK_TYPES[hit.type].explosive) { if (!p.pellet) blowTnt(hit, p.remote); return; }
      // 총알은 건물·상자처럼 땅 위에 놓인 블록만 부순다 — 자연 지형(언덕 높이 이하의 땅)은 뚫지 못한다
      const breaks = !p.pellet && hit.pos.y > hillAt(hit.pos.x, hit.pos.z) && BLOCK_TYPES[hit.type].breakable; // 산탄은 가운데 알만
      const f = hit.face;
      vfx.impact(at, f ? _dir.set(f[0], f[1], f[2]) : null, { level: p.level, golden: p.golden, color: blockTint(hit.type), mark: !breaks, gun: p.gun });
      if (!p.pellet) soundAt('impact', at, p.remote ? 0.5 : 1);
      if (!p.remote && breaks && onProjectileHit) onProjectileHit(hit);
    },
  });

  // TNT 명중 → 대폭발 (인접 파괴 + 연쇄), 서버 동기화는 폭탄 경로 재사용
  function blowTnt(hit, remote) {
    removeBlock(hit.key, { silent: true });
    const center = new THREE.Vector3(hit.pos.x, hit.pos.y, hit.pos.z), destroyed = explodeAt(center, { radius: 4.6, remote });
    destroyed.push({ key: hit.key, type: 'tnt' });
    if (!remote && onBombExploded) onBombExploded(center, destroyed);
  }

  // ---------- 아이템 ----------
  const ITEM_DEFS = {
    boots: { color: 0x9abc45, emoji: '👢', label: '스피드 부츠' },
    gun: { color: 0x79e1dd, emoji: '🔫', label: '블래스터' },
    bomb: { color: 0x20344c, emoji: '💣', label: '폭탄' },
    gem: { color: 0xa98fdc, emoji: '💎', label: '블록 꾸러미' },
    jet: { color: 0xf6ac3e, emoji: '🚀', label: '제트엔진' },
    firework: { color: 0xe03e46, emoji: '🎆', label: '폭죽' },
    coin: { color: 0xffcf59, emoji: '⭐', label: '코인' }, // 월드 스폰용 (작게, 회전)
  };
  const items = [];
  function spawnItem(type, pos) {
    const def = ITEM_DEFS[type];
    if (!def) return;
    const g = new THREE.Group();
    const small = type === 'coin'; // 코인은 작게, 이모지 라벨 없이
    const inst = batch.add(VOX.buildItem(type), { scale: small ? 1.1 : 1.3 });
    inst.node.position.y = -0.25; // 모델 바닥 기준 → 그룹 중심에 맞춘다
    g.add(inst.node);
    if (!small) {
      const label = makeTextSprite(def.emoji, { size: 30, bg: 'rgba(0,0,0,0)' });
      label.position.y = 0.85;
      g.add(label);
    }
    g.position.copy(pos);
    g.userData = { itemType: type, baseY: pos.y, respawnAt: 0, t: Math.random() * 6, respawnMs: small ? 40000 : 25000 };
    items.push(g);
    scene.add(g);
  }
  function seedItems() {
    // 맵 전역 분포: 기존 4종 각 3개 + jet 2 + firework 2 + coin 40 (coin 리스폰 40초)
    const irnd = mulberry32(classSeed ^ 0x9e3779b9);
    const list = [];
    for (const t of ['boots', 'gun', 'bomb', 'gem']) for (let i = 0; i < 3; i++) list.push(t);
    list.push('jet', 'jet', 'firework', 'firework');
    for (let i = 0; i < 40; i++) list.push('coin');
    for (const type of list) {
      let x = Math.floor(irnd() * 133 - 66), z = Math.floor(irnd() * 133 - 66);
      // 섬 맵에서 허공·바다 위라면 가운데 쪽으로 당겨 땅 위에 놓는다
      for (let k = 0; k < 40 && landDepth(x, z) < 1; k++) { x -= Math.sign(x) * Math.min(2, Math.abs(x)); z -= Math.sign(z) * Math.min(2, Math.abs(z)); }
      let y = 1;
      while (store.get(x, y, z) !== 0 && y < 14) y++;
      spawnItem(type, new THREE.Vector3(x, y + 0.4, z));
    }
  }
  seedItems();
  const _tmpCenter = new THREE.Vector3(); // 프레임 루프용 임시 벡터 (GC 압박 방지)
  const SPARKLE_IDS = Object.keys(BLOCK_TYPES).filter((t) => BLOCK_TYPES[t].sparkle).map((t) => ID[t]);
  function updateItems(dt) {
    const now = performance.now();
    // 반짝이는 광물(금·구리·보석) — 전수 스캔 없이 추적 목록에서 랜덤 1개만
    if (Math.random() < 0.09) {
      const id = SPARKLE_IDS[Math.floor(Math.random() * SPARKLE_IDS.length)];
      const c = store.randomTracked(id, Math.random());
      if (c && Math.abs(c[0] - player.pos.x) + Math.abs(c[2] - player.pos.z) < 60 && store.get(c[0], c[1] + 1, c[2]) === 0) {
        burst(new THREE.Vector3(c[0], c[1] + 0.6, c[2]), BLOCK_TYPES[store.names[id]].color, 1, 0.13);
      }
    }
    _tmpCenter.copy(player.pos);
    _tmpCenter.y += 0.5;
    for (const it of items) {
      it.userData.t += dt;
      if (it.userData.respawnAt) {
        if (now >= it.userData.respawnAt) { it.userData.respawnAt = 0; it.visible = true; }
        else continue;
      }
      it.rotation.y += dt * 2;
      it.position.y = it.userData.baseY + Math.sin(it.userData.t * 2.2) * 0.14;
      if (it.position.distanceTo(_tmpCenter) < 1.1) {
        it.visible = false;
        it.userData.respawnAt = now + it.userData.respawnMs;
        vfx.pickup(it.position, ITEM_DEFS[it.userData.itemType].color);
        if (window.BQ) BQ.sound(it.userData.itemType === 'coin' ? 'pickup' : 'pickupTool');
        emit('itemPickup', it.userData.itemType, ITEM_DEFS[it.userData.itemType]);
      }
    }
  }

  // ---------- 보물상자 (crate와 구분되는 특수 오브젝트 3개, 맵 구석 고정 시드) ----------
  const treasureGroup = new THREE.Group();
  scene.add(treasureGroup);
  function seedTreasures() {
    const trnd = mulberry32(classSeed ^ 0x51f7a3);
    const corners = [[54, 54], [-54, -54], [54, -54]];
    corners.forEach((c, i) => {
      const x = clampW(c[0] + Math.floor(trnd() * 9) - 4);
      const z = clampW(c[1] + Math.floor(trnd() * 9) - 4);
      const gy = topY(x, z);
      const g = new THREE.Group();
      const inst = batch.add(VOX.buildChest(), { scale: 1.1 });
      const label = makeTextSprite('🎁', { size: 30, bg: 'rgba(0,0,0,0)' });
      label.position.y = 1.45;
      g.add(inst.node, makeHitBox(1.1, 0.95, 0.9, 0.47), label);
      g.position.set(x, gy + 0.5, z);
      g.userData = { treasureIndex: i, opened: false, lid: inst.joints.lid };
      treasureGroup.add(g);
    });
  }
  function setLidOpen(g) {
    g.userData.opened = true;
    g.userData.lid.rotation.x = -1.0; // 뚜껑 열림 연출 (뒤쪽 경첩 기준)
  }
  // 오늘 이미 연 상자는 열린 채로 둔다 (보상은 없다)
  function markTreasuresOpened(indexes) {
    for (const g of treasureGroup.children) if (indexes.includes(g.userData.treasureIndex)) setLidOpen(g);
  }
  function openTreasure(g) {
    setLidOpen(g);
    const at = g.position.clone().add(new THREE.Vector3(0, 0.8, 0));
    vfx.pickup(at, 0xffcf59);
    burst(at, 0xffcf59, 26);
    emit('treasureOpen', g.userData.treasureIndex);
  }
  function updateTreasures() {
    // 미개봉 상자 반짝임 (소수 오브젝트만 순회)
    if (Math.random() >= 0.03) return;
    for (const g of treasureGroup.children) {
      if (!g.userData.opened && Math.random() < 0.5) {
        burst(g.position.clone().add(new THREE.Vector3(0, 0.9, 0)), 0xffcf59, 1, 0.14);
      }
    }
  }

  // ---------- 퀴즈 블록 ----------
  const quizGroup = new THREE.Group();
  scene.add(quizGroup);
  const QUIZ_SCALE = 1.1;
  // 멀리서도 눈에 띄는 빛기둥(비콘) — 넓은 맵에서 문항을 찾아다닐 수 있게. 네모 기둥 인스턴스 메시 1개
  const BEACON_MAX = 24, BEACON_H = 26;
  const beaconMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.26, BEACON_H, 0.26),
    new THREE.MeshBasicMaterial({ color: 0xffcf59, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false }),
    BEACON_MAX
  );
  beaconMesh.frustumCulled = false;
  beaconMesh.count = 0;
  scene.add(beaconMesh);
  // 지금 찾아갈 문항의 빛기둥은 훨씬 굵고 진하다 (안개에도 묻히지 않는다)
  const targetBeacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, BEACON_H + 8, 0.8),
    new THREE.MeshBasicMaterial({ color: 0xffb52e, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, fog: false })
  );
  targetBeacon.visible = false;
  scene.add(targetBeacon);
  const _beaconM = new THREE.Matrix4();
  const isOpen = (st) => st === 'pending' || st === 'trying'; // 아직 답할 수 있는 문항
  function refreshBeacons() {
    let n = 0;
    targetBeacon.visible = false;
    for (const g of quizGroup.children) {
      if (!isOpen(g.userData.state)) continue; // 푼 문항은 빛기둥을 끈다
      if (g.userData.quizIndex === quizTarget) {
        targetBeacon.position.set(g.position.x, g.userData.baseY + 1.9 + (BEACON_H + 8) / 2, g.position.z); // 번호표를 가리지 않게 그 위에서 시작
        targetBeacon.visible = true;
        continue;
      }
      if (n >= BEACON_MAX) break;
      _beaconM.makeTranslation(g.position.x, g.userData.baseY + BEACON_H / 2, g.position.z);
      beaconMesh.setMatrixAt(n++, _beaconM);
    }
    beaconMesh.count = n;
    beaconMesh.instanceMatrix.needsUpdate = true;
  }
  let quizId_ = 'none', quizPlan = null, quizPlanId = null, quizTarget = -1, quizCheckT = 0;
  // 문항을 놓아도 되는 칸이면 "처음 땅"의 높이, 아니면 null (탑·나무 위, 물·용암, 허공, 용암 옆은 제외)
  function quizGround(x, z) {
    if (Math.abs(x) > WORLD_R - 2 || Math.abs(z) > WORLD_R - 2) return null;
    const k = (x + WORLD_R) * GN + (z + WORLD_R), gy = baseTop[k];
    if (gy < 0 || gy > hillAt(x, z) + 2) return null; // 걸어서(두 번 뛰어) 닿는 높이만
    const d = BLOCK_TYPES[store.names[baseSurf[k]]];
    if (!d || d.hazard || d.swim) return null;
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      const nd = BLOCK_TYPES[store.names[baseSurf[k + dx * GN + dz]]];
      if (nd && nd.hazard) return null;
    }
    return gy;
  }
  // 1번 문항용 쉬운 자리: 남쪽 성문 밖, 시작 지점에서 8~13칸, 시작 화면에서 바로 보이는 평지.
  // 학생이 무언가 짓기 전(엔진을 만들 때) 한 번만 계산해 모두 같은 자리를 쓴다.
  function findEasySpots() {
    const eye = new THREE.Vector3(SPAWN.x, 2, SPAWN.z);
    const camPos = eye.clone().add(new THREE.Vector3(0, Math.sin(START_VIEW.pitch), -Math.cos(START_VIEW.pitch)).multiplyScalar(cam.dist));
    const sees = (from, to) => { const v = to.clone().sub(from), len = v.length(); return !raycastVoxel(from, v.divideScalar(len), len); };
    const found = [];
    for (let z = RC + 5; z <= RC + 9; z++) for (const x of [2, -2, 3, -3, 4, -4, 5, -5]) {
      const d = Math.hypot(x - SPAWN.x, z - SPAWN.z), gy = quizGround(x, z);
      if (d < 8 || d > 13 || gy === null || gy !== hillAt(x, z)) continue;
      let score = 0; // 블록 몸통이 시작 화면과 눈높이에서 얼마나 보이는가
      for (const [ox, oy] of [[0, 0], [0, 0.3], [0.4, 0], [-0.4, 0], [0.6, 0], [-0.6, 0], [0.7, 0], [-0.7, 0]]) {
        const c = new THREE.Vector3(x + ox, gy + 1.3 + oy, z);
        score += (sees(camPos, c) ? 2 : 0) + (sees(eye, c) ? 1 : 0);
      }
      // 캐릭터 몸과 이름표 뒤에 숨지 않게 화면에서 옆으로 비켜난 자리를 먼저 고른다
      const away = z - camPos.z;
      if ((Math.abs(x) - 0.75) / away > 0.1) score += 4;
      found.push({ x, z, y: gy, score });
    }
    const top = found.reduce((a, f) => Math.max(a, f.score), 0);
    return found.filter((f) => f.score === top);
  }
  let easySpots = [];
  function planFor(quizId, count) {
    if (quizPlan && quizPlanId === quizId && quizPlan.pending.length >= count) return;
    const avoid = [{ x: SPAWN.x, z: SPAWN.z, r: 8 }, { x: MONUMENT.x, z: MONUMENT.z, r: 4 }];
    for (const c of courses) avoid.push({ x: c.start.x, z: c.start.z, r: 4 });
    for (const p of portals) avoid.push({ x: p.x, z: p.z, r: 5 });
    for (const t of treasureGroup.children) avoid.push({ x: t.position.x, z: t.position.z, r: 3 });
    quizPlan = planQuizSpots({ quizId, count, ground: quizGround, avoid, easy: easySpots });
    quizPlanId = quizId;
  }
  // 자리는 표에서 꺼내고, 누가 그 위에 지었으면 높이만 첫 빈칸으로 올린다 (3칸까지 — 더 높으면 옆에서 닿을 수 있게 원래 높이)
  function quizSpotFor(index, state) {
    const p = (isOpen(state) ? quizPlan.pending : quizPlan.solved)[index];
    let up = 0;
    while (up <= 3 && store.get(p.x, p.y + 1 + up, p.z) !== 0) up++;
    return { x: p.x, z: p.z, y: p.y + (up > 3 ? 0 : up) + 0.8 };
  }
  const QUIZ_MARKS = { pending: '❓', trying: '다시!', correct: '✓', wrong: '✗', fixed: '✓ 고쳤어요' };
  const quizLabel = (index, state) => `${index + 1}번 ${QUIZ_MARKS[state]}`;
  const cleanState = (st) => (QUIZ_MARKS[st] || st === 'hidden' ? st : 'pending');
  const quizStateOf = []; // 문항 번호 → 상태 ('hidden'이면 그룹이 없다)
  const quizGroupOf = (index) => quizGroup.children.find((c) => c.userData.quizIndex === index);
  function dressQuiz(g, state) {
    const u = g.userData;
    if (u.inst) batch.remove(u.inst);
    if (u.mark) { g.remove(u.mark); disposeObject(u.mark); }
    u.state = state;
    u.inst = batch.add(VOX.buildQuizBlock(state), { scale: QUIZ_SCALE });
    u.mark = makeTextSprite(quizLabel(u.quizIndex, state), { size: 26, bg: 'rgba(0,0,0,0.55)' });
    u.mark.position.y = 1.32;
    g.add(u.inst.node, u.mark);
  }
  function putQuiz(g, spot) { g.position.set(spot.x, spot.y, spot.z); g.userData.baseY = spot.y; }
  function addQuiz(index, state) {
    const g = new THREE.Group();
    g.userData = { quizIndex: index, state, baseY: 0, t: (index * 1.7) % 6 };
    g.add(makeHitBox(1.2, 1.2, 1.2));
    dressQuiz(g, state);
    putQuiz(g, quizSpotFor(index, state));
    quizGroup.add(g);
    return g;
  }
  function setQuizBlocks(quizId, count, states) {
    for (const child of [...quizGroup.children]) disposeObject(child);
    quizGroup.clear();
    quizStateOf.length = 0;
    const same = quizId_ === quizId;
    quizId_ = quizId;
    if (count) {
      planFor(quizId, count);
      for (let i = 0; i < count; i++) {
        quizStateOf[i] = cleanState((states && states[i]) || 'pending');
        if (quizStateOf[i] !== 'hidden') addQuiz(i, quizStateOf[i]);
      }
    }
    if (!same || !isOpen(quizStateOf[quizTarget])) quizTarget = -1; // 같은 퀴즈를 다시 받으면 찾아가던 문항을 유지
    chooseTarget();
    refreshBeacons();
  }
  function updateQuizBlockState(index, state) {
    state = cleanState(state);
    const prev = quizStateOf[index];
    if (prev === undefined || prev === state) return;
    quizStateOf[index] = state;
    let g = quizGroupOf(index);
    if (state === 'hidden') {
      if (g) { disposeObject(g); quizGroup.remove(g); }
    } else if (!g) {
      g = addQuiz(index, state);
    } else {
      dressQuiz(g, state);
      const was = g.position.clone();
      if (state === 'correct') whenSeen(() => vfx.quizCorrect(was));
      else if (state === 'fixed') whenSeen(() => vfx.quizFixed(was));
      // 답을 마친 문항은 바로 다른 장소로 이동 — 다시 접속해도 같은 자리표를 쓴다. '다시!'는 제자리에 남는다
      if (isOpen(prev) !== isOpen(state)) {
        putQuiz(g, quizSpotFor(index, state));
        const now = g.position.clone();
        whenSeen(() => vfx.quizMove(was, now));
      }
    }
    if (index === quizTarget && !isOpen(state)) quizTarget = -1;
    chooseTarget();
    refreshBeacons();
  }
  function celebrateQuizBlock(index) {
    const g = quizGroupOf(index);
    if (g) { const at = g.position.clone(); whenSeen(() => vfx.pickup(at, 0xffcf59)); }
  }
  function nearestQuizBlock() {
    let best = null;
    _tmpCenter.copy(player.pos);
    _tmpCenter.y += 1;
    for (const g of quizGroup.children) {
      const d = g.position.distanceTo(_tmpCenter);
      if (d < 2.6 && (!best || d < best.dist)) best = { index: g.userData.quizIndex, state: g.userData.state, dist: d };
    }
    return best;
  }

  // ---------- 찾아갈 문항 ----------
  const flatDist = (g) => Math.hypot(g.position.x - player.pos.x, g.position.z - player.pos.z);
  const openQuizzes = () => quizGroup.children.filter((g) => isOpen(g.userData.state)).sort((a, b) => flatDist(a) - flatDist(b));
  // 정해 둔 문항이 없으면 가장 가까운 것. 시작할 때는 성문 밖의 1번을 먼저 권한다
  function chooseTarget() {
    if (isOpen(quizStateOf[quizTarget])) return;
    const open = openQuizzes();
    const first = open.find((g) => g.userData.quizIndex === 0 && flatDist(g) <= 16);
    quizTarget = open.length ? (first || open[0]).userData.quizIndex : -1;
  }
  function nextQuiz() {
    const g = quizTarget >= 0 ? quizGroupOf(quizTarget) : null;
    if (!g) return null;
    const dx = g.position.x - player.pos.x, dz = g.position.z - player.pos.z;
    const sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
    // 카메라 앞 = (-sin,-cos), 오른쪽 = (cos,-sin)
    return { index: quizTarget, dist: Math.hypot(dx, dz), bearing: Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos), dy: g.userData.baseY - 0.8 + 0.5 - player.pos.y };
  }
  function cycleQuizTarget() {
    const open = openQuizzes();
    if (open.length > 1) {
      const at = open.findIndex((g) => g.userData.quizIndex === quizTarget);
      quizTarget = open[(at + 1) % open.length].userData.quizIndex;
      refreshBeacons();
    }
    return nextQuiz();
  }
  function updateQuizBlocks(dt) {
    for (const g of quizGroup.children) {
      if (calm) { g.position.y = g.userData.baseY; continue; }
      g.userData.t += dt;
      g.rotation.y += dt * (isOpen(g.userData.state) ? 1.2 : 0.2);
      g.position.y = g.userData.baseY + Math.sin(g.userData.t * 1.8) * 0.16;
    }
    // 다 왔으면 기둥을 흐리게 — 문제 블록과 번호표가 잘 보이게
    if (targetBeacon.visible) {
      const d = Math.hypot(targetBeacon.position.x - player.pos.x, targetBeacon.position.z - player.pos.z);
      targetBeacon.material.opacity = 0.12 + 0.43 * Math.max(0, Math.min(1, (d - 2.5) / 6));
      // 축제 폭죽이 비춰 주는 동안에는 굵고 진하게, 천천히 숨 쉰다
      const wide = beaconLeft > 0 ? 2.4 + (calm ? 0 : Math.sin(beaconLeft * 4) * 0.4) : 1;
      targetBeacon.scale.set(wide, 1, wide);
      if (beaconLeft > 0) targetBeacon.material.opacity = Math.max(targetBeacon.material.opacity, d > 4 ? 0.8 : 0.3);
    }
    // 누가 문항 자리에 블록을 놓거나 치웠으면 높이를 다시 맞춘다 (0.5초마다)
    quizCheckT -= dt;
    if (quizCheckT > 0 || !quizPlan) return;
    quizCheckT = 0.5;
    let moved = false;
    for (const g of quizGroup.children) {
      const y = quizSpotFor(g.userData.quizIndex, g.userData.state).y;
      if (y !== g.userData.baseY) { g.userData.baseY = y; moved = true; }
    }
    if (moved) refreshBeacons();
  }

  // ---------- 우리 반 탑 (학급 목표 단계, 보기 전용 — 부딪히지 않는다) ----------
  let monument = null, classStage = -1;
  function setClassStage(stage) {
    const n = Math.max(0, Math.min(VOX.MONUMENT_MAX, Math.floor(Number(stage) || 0)));
    if (n === classStage) return;
    const grew = classStage >= 0 && n > classStage; // 처음 알려 준 단계는 축하하지 않는다
    classStage = n;
    if (monument) batch.remove(monument);
    monument = batch.add(VOX.buildMonument(n), { shadow: null });
    monument.node.position.set(MONUMENT.x, topYBase(MONUMENT.x, MONUMENT.z) + 0.5, MONUMENT.z);
    scene.add(monument.node);
    if (!grew) return;
    const at = monument.node.position.clone().add(new THREE.Vector3(0, monument.model.size[1], 0));
    for (const c of [0xffcf59, 0x9abc45, 0x79e1dd]) burst(at, c, 18);
    if (!calm) whenSeen(() => launchFirework(at));
  }
  const topYBase = (x, z) => baseTop[(x + WORLD_R) * GN + (z + WORLD_R)];

  // ---------- 원격 플레이어 ----------
  const remotes = new Map(); // id → {mesh, target:{pos,yaw}, anim}
  function addRemote(id, { name, avatar, lv }) {
    if (remotes.has(id)) removeRemote(id);
    const m = buildCharacter(batch, avatar || 'explorer', name || '친구');
    m.position.set(0, 1, 0);
    scene.add(m);
    dressCharacter(batch, m, lv);
    remotes.set(id, { mesh: m, target: { pos: new THREE.Vector3(0, 1, 0), yaw: 0 }, anim: 'idle', left: 0, seen: false, hands: null, gunLeft: 0 });
  }
  function setRemoteLevel(id, lv) { const r = remotes.get(id); if (r) dressCharacter(batch, r.mesh, lv); }
  // interval(ms): 다음 위치가 올 때까지 걸릴 시간. 그 시간에 걸쳐 같은 빠르기로 걷게 해, 드문드문 와도 순간이동하지 않는다
  function updateRemote(id, { x, y, z, yaw, anim, interval }) {
    const r = remotes.get(id);
    if (!r) return;
    r.target.pos.set(x, y, z);
    r.target.yaw = yaw;
    r.anim = anim;
    r.left = Math.max(0.05, Math.min(3, (Number(interval) || 100) / 1000));
    // 처음 받은 자리나 아주 먼 자리(처음 자리로 돌아감)는 걸어가지 않고 바로 옮긴다
    if (!r.seen || r.mesh.position.distanceTo(r.target.pos) > 16) { r.mesh.position.copy(r.target.pos); r.left = 0; }
    r.seen = true;
  }
  function removeRemote(id) {
    const r = remotes.get(id);
    if (r) {
      scene.remove(r.mesh);
      disposeObject(r.mesh);
      remotes.delete(id);
    }
  }
  function updateRemotes(dt) {
    for (const r of remotes.values()) {
      const moving = r.left > 0;
      r.mesh.position.lerp(r.target.pos, moving ? Math.min(1, dt / r.left) : 1);
      r.left = Math.max(0, r.left - dt);
      // 다음 소식이 조금 늦어도 걸음이 끊겨 보이지 않게 잠깐 이어 걷고, 오래 없으면 멈춘다
      r.still = moving ? 0 : (r.still || 0) + dt;
      let dy = r.target.yaw - r.mesh.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      r.mesh.rotation.y += dy * Math.min(1, dt * 10);
      r.mesh.userData.look.calm = calm;
      animateCharacter(r.mesh, r.anim === 'walk' && r.still < 0.25, dt);
      if (!r.hands) continue;
      r.gunLeft -= dt;
      if (r.gunLeft <= 0) r.hands.set(null);
      else r.hands.pose(dt, Math.min(1, r.gunLeft * 2)); // 끝날 때는 총을 내리고 나서 넣는다
    }
  }

  // ---------- 모자/펫 장착 ----------
  function applyStyle(g, { hat, pet } = {}) {
    const u = g.userData;
    if (u.hatInst) { batch.remove(u.hatInst); u.hatInst = null; }
    if (u.petInst) { batch.remove(u.petInst); u.petInst = null; }
    if (hat && HAT_DEFS[hat]) {
      // 모자는 몸(1.16배 노드) 안에 붙어 머리 위 1.45 높이에 얹힌다
      u.hatInst = batch.add(VOX.buildHat(hat), { shadow: null });
      u.body.add(u.hatInst.node);
    }
    if (pet && PET_DEFS[pet]) {
      u.petInst = batch.add(VOX.buildPet(pet), { shadow: null });
      u.petInst.node.position.set(0.7, 1.2, -0.4); // 왼쪽 어깨 뒤에서 둥둥 (오른손의 총을 가리지 않는다)
      g.add(u.petInst.node);
      u.petT = 0;
    }
  }
  function setStyle(id, style) {
    const target = id === 'me' ? mesh : (remotes.get(id) || {}).mesh;
    if (target) applyStyle(target, style || {});
  }

  // ---------- 이모지 말풍선 (머리 위 2.5초) ----------
  const emotes = [];
  function removeEmoteSprite(target) {
    const s = target.userData.emoteSprite;
    if (!s) return;
    target.remove(s);
    if (s.material.map) s.material.map.dispose();
    s.material.dispose();
    target.userData.emoteSprite = null;
  }
  function showEmote(id, emoji) {
    const target = id === 'me' ? mesh : (remotes.get(id) || {}).mesh;
    if (!target) return;
    if (target.userData.emoteSprite) removeEmoteSprite(target);
    const s = makeTextSprite(emoji, { size: 40, bg: 'rgba(0,0,0,0)' });
    s.position.y = target.userData.tag.position.y + 0.48;
    target.add(s);
    target.userData.emoteSprite = s;
    emotes.push({ target, sprite: s, until: performance.now() + 2500 });
  }
  function updateEmotes() {
    const now = performance.now();
    for (let i = emotes.length - 1; i >= 0; i--) {
      const e = emotes[i];
      if (e.target.userData.emoteSprite !== e.sprite) { emotes.splice(i, 1); continue; } // 새 이모지로 교체됨
      if (now >= e.until) { removeEmoteSprite(e.target); emotes.splice(i, 1); }
    }
  }

  // ---------- 폭죽 ----------
  const fireworks = [];
  const FW_COLORS = [0xe03e46, 0x79e1dd, 0xffcf59, 0x9abc45, 0x9a5fd6];
  const FW_FLY = 0.9; // 오르는 시간(초) — 효과음의 '펑'과 맞춘다
  const LOOK_UP = -0.12, LOOK_UP_SEC = 2.9;
  let skyLeft = 0, skyTilt = 0; // 폭죽을 올려다보는 남은 시간, 고개를 든 정도(0~1)
  // 보는 사람에게서 먼 쪽 하늘로 올린다 — 머리 바로 위에서 터지면 화면 밖이라 보이지 않는다.
  // 뒤가 트인 하늘이 나올 때까지 더 높은 곳, 그다음 옆쪽을 찾는다 (나무에 가리거나 지붕 색에 묻히지 않게)
  function skySpot(p) {
    const eye = camera.position.clone(), out = _flat.set(p.x - eye.x, 0, p.z - eye.z), gone = out.length();
    if (gone < 1) camera.getWorldDirection(out).setY(0);
    const gaze = skyLeft > 0;
    if (gaze) eye.y = Math.min(eye.y, p.y - 0.2); // 올려다보는 동안 카메라가 땅 가까이 내려간다
    const yaw = Math.atan2(out.x, out.z), far = Math.max(32, gone + 6);
    const rise = Math.max(gaze ? 0.42 : 0.3, (p.y + 9 - eye.y) / far);
    const wide = 0.32 * Math.min(1, camera.aspect); // 세로 화면에서는 옆으로 덜 비킨다
    let best = null; // 다 막혔으면 가운데 가장 높은 곳
    for (const side of [0, wide / 2, -wide / 2, wide, -wide]) for (const high of gaze ? [0, 0.08, 0.16, 0.24] : [0, 0.1]) {
      const to = new THREE.Vector3(eye.x + Math.sin(yaw + side) * far, eye.y + (rise + high) * far, eye.z + Math.cos(yaw + side) * far);
      if (!side) best = to;
      const open = (across) => { // 그림의 아래쪽 가운데와 양 끝까지
        const d = to.clone().sub(eye).add(new THREE.Vector3(Math.cos(yaw) * across, -5, -Math.sin(yaw) * across));
        return !raycastVoxel(eye, d.normalize(), 80);
      };
      if (open(0) && open(-5) && open(5)) return to;
    }
    return best;
  }
  // fest = 축제 폭죽이면 던진 사람의 발 자리 (구경만 하는 축하 폭죽은 null)
  function launchFirework(pos, fest = null) {
    const from = (pos ? pos.clone() : player.pos.clone()).add(new THREE.Vector3(0, 0.9, 0));
    if (!pos && heldId === 'firework' && !calm && (skyLeft > 0 || cam.pitch > LOOK_UP)) { // 손에 든 폭죽을 쏘면 하늘을 잠깐 함께 올려다본다
      if (!(skyLeft > 0)) aim.pitchBack = cam.pitch;
      aim.pitchTo = LOOK_UP; skyLeft = LOOK_UP_SEC;
    }
    fireworks.push({ from, to: skySpot(from), pos: from.clone(), t: 0, fest });
    soundAt('firework', from);
  }
  function updateFireworks(dt) {
    for (let i = fireworks.length - 1; i >= 0; i--) {
      const f = fireworks[i], k = Math.min(1, (f.t += dt) / FW_FLY);
      f.pos.lerpVectors(f.from, f.to, k * (1.5 - 0.5 * k)); // 끝으로 갈수록 천천히
      f.pos.y += Math.sin(k * Math.PI) * 2.5;
      vfx.rocketTrail(f.pos);
      if (k < 1) continue;
      const c1 = FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)];
      const c2 = FW_COLORS[(FW_COLORS.indexOf(c1) + 1 + Math.floor(Math.random() * (FW_COLORS.length - 1))) % FW_COLORS.length]; // 늘 다른 두 색
      vfx.firework(f.pos, { colors: [c1, c2] });
      fireworks.splice(i, 1);
      if (f.fest) festival(f.fest);
    }
  }
  // ----- 축제 폭죽: 터지면 둘레의 좀비는 눈이 부셔 멈추고, 쿵쿵 대왕은 어질어질, 가까운 우리 편은 힘이 난다 -----
  let party = 0, beaconLeft = 0, festWait = 0; // 축제 힘(피해 1.5배)·빛기둥·다음 폭죽까지 남은 시간(초). 안전 모드에서는 줄지 않는다
  const canFirework = () => festWait <= 0;
  // 내 폭죽을 쏜다. 던진 자리를 돌려주니 친구들에게 알리면 된다. 아직 준비가 안 됐으면 null
  function useFirework() {
    if (festWait > 0 || safe) return null;
    festWait = FEST.wait;
    const at = player.pos.clone();
    launchFirework(null, at);
    return { x: at.x, y: at.y, z: at.z };
  }
  // 친구가 쏜 축제 폭죽: 가까이 있으면 나도 힘을 받는다
  function friendFirework({ x, y, z }) { const at = new THREE.Vector3(x, y, z); launchFirework(at, at); }
  function festival(at) {
    vfx.festival(at, FEST.radius);
    soundAt('festival', at);
    for (const z of zombies) if (z.position.distanceTo(at) <= FEST.radius) { z.userData.dazedT = FEST.dazzle; z.userData.frozenT = 0; }
    if (boss.active) { const b = boss.info(); if (Math.hypot(b.x - at.x, b.z - at.z) <= FEST.radius && !boss.dazzle(FEST.boss)) tellGuard('firework'); }
    const near = player.pos.distanceTo(at) <= FEST.radius;
    if (near) {
      player.hp = Math.min(player.maxHp, player.hp + player.maxHp * FEST.heal);
      moves.refill();
      party = FEST.party;
      // 가장 가까운 문항을 밝게 비춘다
      const open = openQuizzes();
      if (open.length) { quizTarget = open[0].userData.quizIndex; beaconLeft = FEST.beacon; refreshBeacons(); }
    }
    emit('festival', { near, x: at.x, y: at.y, z: at.z });
  }

  // ---------- NPC 동물 (닭 3 / 돼지 2 — 물리 무시, 소수 오브젝트) ----------
  const animals = [];
  // 복셀 동물 모델 — 노드 원점이 발바닥(지면)이다
  function buildAnimal(type) {
    return batch.add(VOX.buildAnimal(type), { scale: 1.15 }).node;
  }
  function seedAnimals() {
    // plaza/forest 존을 배회 무대로 (없으면 중앙)
    const anchors = [];
    for (let zi = 0; zi < 5; zi++) {
      const k = map.zones[zi];
      if (k === 'plaza' || k === 'forest') anchors.push(ZONE_CENTERS[zi]);
    }
    if (!anchors.length) anchors.push(ZONE_CENTERS[0]);
    const kinds = ['chicken', 'chicken', 'chicken', 'pig', 'pig'];
    kinds.forEach((type, i) => {
      const a = anchors[i % anchors.length];
      const m = buildAnimal(type);
      let x = clampW(a.x + Math.floor(rnd() * 17) - 8), z = clampW(a.z + Math.floor(rnd() * 17) - 8);
      // 나무·건물 위에서 태어나지 않게, 가까운 맨땅(지표 = 지형 높이)으로 옮긴다 (난수 소비 없음)
      search: for (let r = 0; r <= 6; r++) for (let ox = -r; ox <= r; ox++) for (let oz = -r; oz <= r; oz++) {
        const cx = clampW(x + ox), cz = clampW(z + oz);
        if (topY(cx, cz) === hillAt(cx, cz)) { x = cx; z = cz; break search; }
      }
      m.position.set(x, topY(x, z) + 0.5, z);
      scene.add(m);
      animals.push({ type, mesh: m, anchor: a, target: { x, z }, speed: 1 + Math.random() * 0.5, hopY: 0, hopV: 0, cooldownUntil: 0 });
    });
  }
  function updateAnimals(dt) {
    const now = performance.now();
    for (const an of animals) {
      const m = an.mesh;
      const dx = an.target.x - m.position.x, dz = an.target.z - m.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.3) {
        // 랜덤 워크: 새 목표 지점 (연출이므로 Math.random 사용)
        an.target.x = clampW(an.anchor.x + Math.random() * 20 - 10);
        an.target.z = clampW(an.anchor.z + Math.random() * 20 - 10);
      } else {
        const step = Math.min(dist, an.speed * dt);
        const nx = m.position.x + (dx / dist) * step, nz = m.position.z + (dz / dist) * step;
        // 한 칸 턱까지만 오르내린다 — 나무·벽·깊은 구덩이 앞에서는 돌아선다
        const curG = topY(Math.round(m.position.x), Math.round(m.position.z));
        const nextG = topY(Math.round(nx), Math.round(nz));
        if (nextG - curG > 1 || curG - nextG > 2) {
          an.target.x = clampW(an.anchor.x + Math.random() * 20 - 10);
          an.target.z = clampW(an.anchor.z + Math.random() * 20 - 10);
        } else {
          m.position.x = nx;
          m.position.z = nz;
          m.rotation.y = Math.atan2(dx, dz);
        }
      }
      // 폴짝 오프셋 + 바닥 높이 추적 (물리 무시)
      an.hopV -= 22 * dt;
      an.hopY = Math.max(0, an.hopY + an.hopV * dt);
      if (an.hopY === 0 && an.hopV < 0) an.hopV = 0;
      const gy = topY(Math.round(m.position.x), Math.round(m.position.z));
      m.position.y = gy + 0.5 + an.hopY;
      // 플레이어 1.2칸 접근 → 폴짝 점프 + 이벤트 (쿨다운 3초)
      const pd = Math.hypot(player.pos.x - m.position.x, player.pos.z - m.position.z);
      if (pd < 1.2 && Math.abs(player.pos.y - m.position.y) < 1.6 && now > an.cooldownUntil) {
        an.cooldownUntil = now + 3000;
        an.hopV = 5;
        burst(m.position.clone().add(new THREE.Vector3(0, 0.5, 0)), 0xf497a8, 6, 0.3);
        emit('animalTouch', an.type);
      }
    }
  }

  // ---------- 포털 2쌍 (중앙 광장 ↔ 원거리 존 2곳, 시드 고정) ----------
  const portals = [];
  let portalCooldownUntil = 0;
  function makePortalEnd(x, z, colors) {
    const gy = topY(x, z);
    // 계단식 고리(세워진 링) — 두 가지 색 블록이 번갈아 놓인다
    const ring = batch.add(VOX.buildRing(0.9, 0.2, colors[0], colors[1], 'xy')).node;
    ring.position.set(x, gy + 0.5 + 1.1, z);
    scene.add(ring);
    return { x, z, y: gy + 0.5, mesh: ring, other: null, standT: 0, color: colors[0] };
  }
  // 먼 쪽 포털은 상징물 앞 길가에 세운다 (건물 속이나 화산 꼭대기가 아니라)
  const farPortal = (c) => (c.x === 0 ? [7, Math.sign(c.z) * 31] : [Math.sign(c.x) * 31, 5]);
  // 처음 자리에서 가장 가까운 "사방이 트인 맨땅" — 지붕·나무 위에 서면 걸어서 못 들어간다.
  // 처음 만들어진 땅(baseTop)만 보고 정해진 순서로 찾아 모든 기기에서 같은 자리가 나온다
  function openGround(x0, z0) {
    const bare = (x, z) => {
      const k = (x + WORLD_R) * GN + (z + WORLD_R), d = BLOCK_TYPES[store.names[baseSurf[k]]];
      return baseTop[k] === hillAt(x, z) && d && !d.swim && !d.hazard;
    };
    for (let r = 0; r <= 14; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      const x = clampW(x0 + dx), z = clampW(z0 + dz);
      let ok = !treasureGroup.children.some((t) => Math.hypot(t.position.x - x, t.position.z - z) < 2.5);
      for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 1 && ok; j++) ok = bare(x + i, z + j);
      if (ok) return [x, z];
    }
    return [x0, z0];
  }
  function seedPortals() {
    const pi = Math.max(0, map.zones.indexOf('plaza'));
    const farIdx = [1, 2, 3, 4].filter((i) => i !== pi).slice(0, 2);
    const colors = [[0x9a5fd6, 0x6b4b99], [0x52b799, 0x177e70]]; // 보라 / 청록 (짝끼리 같은 색)
    const offsets = [[9, -9], [-9, 9]];
    farIdx.forEach((fi, k) => {
      const pc = ZONE_CENTERS[pi], fc = ZONE_CENTERS[fi];
      const a = makePortalEnd(...openGround(clampW(pc.x + offsets[k][0]), clampW(pc.z + offsets[k][1])), colors[k]);
      const b = makePortalEnd(...openGround(...farPortal(fc)), colors[k]);
      a.other = b; b.other = a;
      portals.push(a, b);
    });
  }
  // 도착 자리: 포털 옆의 같은 높이 땅 (지붕이나 나무 위, 물·용암에는 내려놓지 않는다)
  function besidePortal(o) {
    for (const [dx, dz] of [[2, 2], [2, -2], [-2, 2], [-2, -2], [2, 0], [0, 2], [-2, 0], [0, -2], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = clampW(o.x + dx), z = clampW(o.z + dz), y = topY(x, z);
      if (solid(x, y, z) && Math.abs(y + 0.5 - o.y) <= 1) return [x, z];
    }
    return [clampW(o.x + 1), clampW(o.z + 1)];
  }
  function updatePortals(dt) {
    const now = performance.now();
    for (const p of portals) {
      p.mesh.rotation.y += dt * 1.2;
      if (now < portalCooldownUntil) { p.standT = 0; continue; }
      const d = Math.hypot(player.pos.x - p.x, player.pos.z - p.z);
      if (d < 1.2 && player.pos.y > p.y - 1 && player.pos.y < p.y + 2.5) {
        p.standT += dt;
        vfx.portal(_at.set(p.x, p.y + 0.6, p.z), p.color, { idle: true });
        if (p.standT >= 1) {
          // 1초 서 있으면 상대 포털 옆으로 텔레포트
          const o = p.other;
          const [lx, lz] = besidePortal(o);
          vfx.portal(_at.copy(player.pos).setY(player.pos.y + 1), p.color);
          player.pos.set(lx, topY(lx, lz) + 0.52, lz);
          player.vel.set(0, 0, 0);
          vfx.portal(_at.copy(player.pos).setY(player.pos.y + 1), p.color);
          if (window.BQ) BQ.sound('teleport');
          portalCooldownUntil = now + 2500;
          p.standT = 0;
        }
      } else {
        p.standT = 0;
      }
    }
  }

  // ---------- 타임어택 링 (plaza 점프코스 시작/골) ----------
  const courses = [];
  let courseActive = null, courseT0 = 0; // 진행 중인 코스 (없으면 null)
  const COURSE_FAR = 25, COURSE_LIMIT = 180000;
  function cancelCourse() {
    if (!courseActive) return;
    courseActive = null;
    emit('courseCancel', {});
  }
  function makeRing(x, y, z, colors) {
    // 눕힌 계단식 고리 (그림자 없음 — 발판 위에 떠 있는 표식)
    const ring = batch.add(VOX.buildRing(0.7, 0.16, colors[0], colors[1], 'xz'), { shadow: null }).node;
    ring.position.set(x, y, z);
    scene.add(ring);
    return ring;
  }
  function seedCourses() {
    for (const def of courseDefs) {
      courses.push({
        start: def.start, goal: def.goal,
        startRing: makeRing(def.start.x, def.start.y + 0.7, def.start.z, [0x52b799, 0x177e70]), // 초록 시작 링
        goalRing: makeRing(def.goal.x, def.goal.y + 0.7, def.goal.z, [0xffcf59, 0xf6ac3e]), // 금빛 골 링
        wasOnStart: false, wasOnGoal: false,
      });
    }
  }
  function nearPlatform(pt) {
    return Math.hypot(player.pos.x - pt.x, player.pos.z - pt.z) < 1.1 &&
      Math.abs(player.pos.y - (pt.y + 0.5)) < 0.9;
  }
  function updateCourses(dt) {
    const now = performance.now();
    for (const c of courses) {
      c.startRing.rotation.y += dt * 1.5;
      c.goalRing.rotation.y += dt * 1.5;
      const onStart = nearPlatform(c.start), onGoal = nearPlatform(c.goal);
      if (onStart && !c.wasOnStart) {
        // 시작 링 밟음 → 타이머 시작 (다시 밟으면 재시작)
        courseActive = c; courseT0 = now;
        vfx.pickup(_at.set(c.start.x, c.start.y + 1, c.start.z), 0x52b799);
        emit('courseStart');
      }
      if (onGoal && !c.wasOnGoal && courseActive === c) {
        courseActive = null;
        vfx.levelUp(player.pos);
        emit('courseEnd', (now - courseT0) / 1000);
      }
      c.wasOnStart = onStart; c.wasOnGoal = onGoal;
    }
    // 멀리 떠났거나 너무 오래 걸리면 조용히 끝낸다 — 초시계가 화면에 계속 남지 않게
    if (courseActive && (now - courseT0 > COURSE_LIMIT || Math.hypot(player.pos.x - courseActive.start.x, player.pos.z - courseActive.start.z) > COURSE_FAR)) cancelCourse();
  }

  // ---------- 왕관 (중앙 타워 꼭대기 도달, 쿨다운 30초) ----------
  let crownCooldownUntil = 0;
  function updateCrown() {
    const now = performance.now();
    if (now < crownCooldownUntil) return;
    for (const cp of crownPoints) {
      if (Math.hypot(player.pos.x - cp.x, player.pos.z - cp.z) < 1.2 && player.pos.y > cp.y + 0.3) {
        crownCooldownUntil = now + 30000;
        vfx.levelUp(player.pos);
        emit('crowned');
        break;
      }
    }
  }

  // ---------- 낮/밤 사이클 (5분 주기) + 유성 ----------
  const DAY_LEN = 300; // 초
  let worldTime = 0;
  const daySun = new THREE.Color(map.sun), dayHemi = new THREE.Color(map.hemi[0]), moonSun = new THREE.Color(0xbccaff), moonHemi = new THREE.Color(0xbcc8f2); // 밤에는 푸른 달빛
  const farNight = new THREE.Color(0.028, 0.036, 0.085); // 밤의 먼 산은 밤하늘에 녹아든다
  const atmosphere = createAtmosphere(scene, { mapId, zoneAt, groundAt: surfaceBelow, calm });
  let meteorTimer = 90 + Math.random() * 60; // 90~150초 랜덤
  const meteors = [];
  function getTimeOfDay() { return (worldTime % DAY_LEN) / DAY_LEN; } // 0.5 근처가 밤
  function spawnMeteor() {
    const tx = clampW(Math.floor(Math.random() * 120 - 60));
    const tz = clampW(Math.floor(Math.random() * 120 - 60));
    const gy = topY(tx, tz);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), new THREE.MeshBasicMaterial({ color: 0xffcf59, toneMapped: false }));
    m.rotation.set(0.6, 0.4, 0.3);
    const pos = new THREE.Vector3(tx + 26, 46, tz - 20);
    m.position.copy(pos);
    scene.add(m);
    const vel = new THREE.Vector3(tx, gy + 0.5, tz).sub(pos).normalize().multiplyScalar(36);
    meteors.push({ mesh: m, vel, tx, tz, gy });
  }
  function updateMeteors(dt) {
    for (let i = meteors.length - 1; i >= 0; i--) {
      const mt = meteors[i];
      mt.mesh.position.addScaledVector(mt.vel, dt);
      vfx.rocketTrail(mt.mesh.position);
      if (mt.mesh.position.y <= mt.gy + 0.9) {
        scene.remove(mt.mesh);
        mt.mesh.geometry.dispose(); mt.mesh.material.dispose();
        meteors.splice(i, 1);
        const impact = new THREE.Vector3(mt.tx, mt.gy + 1, mt.tz);
        showExplosion(impact, 2);
        // 떨어진 자리에 gold 블록 1개 로컬 설치 (토스트는 main 담당)
        placeBlock(keyOf(mt.tx, mt.gy + 1, mt.tz), 'gold');
        emit('meteor', { x: mt.tx, z: mt.tz });
      }
    }
  }
  function updateDayNight(dt) {
    worldTime += dt;
    const bright = 0.5 + 0.5 * Math.cos(getTimeOfDay() * Math.PI * 2); // 1=낮, 0=밤 (sin 보간)
    hemi.intensity = HEMI_DAY * (0.32 + 0.68 * bright);
    sun.intensity = SUN_DAY * (0.09 + 0.91 * bright);
    hemi.color.copy(moonHemi).lerp(dayHemi, bright); sun.color.copy(moonSun).lerp(daySun, bright);
    lamp.value = 0.3 + 0.85 * (1 - bright); // 등불·용암 둘레는 밤에 환해진다
    glow.setNight(1 - bright); // 땅은 어두워도 얼굴과 좀비 종류는 알아보게
    updateTerrainLight();
    cloudMat.color.copy(cloudNight).lerp(cloudDay, bright); // 무광 구름도 밤에는 어둡게
    bgColor.copy(nightColor).lerp(dayColor, bright);
    topColor.copy(nightTop).lerp(dayTop, bright);
    skyMat.uniforms.uDay.value = bright;
    vfx.setBright(bright); // 흙·연기 조각은 밤에 어두워진다
    sunOrb.visible = bright > 0.5; moonOrb.visible = !sunOrb.visible;
    farMat.color.setRGB(1, 1, 1).lerp(farNight, 1 - bright);
    if (!calm) { // 물결과 구름은 아주 천천히 — 움직임 줄이기에서는 멈춘다
      flow.value = (flow.value + dt * 0.18) % 16;
      sway.value = (sway.value + dt) % (Math.PI * 20);
      cloudMesh.position.x = Math.sin(worldTime * 0.012) * 14;
    }
    scene.fog.color.copy(bgColor);
    stars.visible = bright < 0.3; // 밤에만 별
    if (bright < 0.35) {
      meteorTimer -= dt;
      if (meteorTimer <= 0) {
        spawnMeteor();
        meteorTimer = 90 + Math.random() * 60;
      }
    }
    updateMeteors(dt);
  }

  // ---------- 존 추적 ----------
  const zoneChangeCbs = [];
  let playerZone = zoneAt(player.pos.x, player.pos.z); // 매 프레임 캐시
  function onZoneChange(cb) { zoneChangeCbs.push(cb); }
  function getPlayerZone() { return playerZone; }
  function updateZone() {
    const zk = zoneAt(player.pos.x, player.pos.z);
    if (zk !== playerZone) {
      playerZone = zk;
      for (const cb of zoneChangeCbs) cb(zk); // 배경음 전환 등
    }
  }

  // 월드에 의존하는 오브젝트 배치 (모두 결정적 시드)
  seedTreasures();
  seedPortals();
  seedCourses();
  seedAnimals();
  easySpots = findEasySpots();

  // ---------- 루프 ----------
  // 카메라 느낌: shake = 흔들림(0~1), kick = 총 반동(1→0). 그리는 순간에만 더했다가 되돌려서 조준은 바뀌지 않는다
  // punch = 묵직한 명중에 카메라가 앞으로 울컥, stopLeft = 멈칫이 남은 시간(초)
  let shake = 0, kick = 0, kickBy = 0.006, punch = 0, shakeT = 0, stopLeft = 0, stopGap = 0;
  const _camPos = new THREE.Vector3(), _camQuat = new THREE.Quaternion();
  function drawFrame(dt) {
    shake = Math.max(0, shake - dt * 1.7); kick = Math.max(0, kick - dt * 6); punch = Math.max(0, punch - dt * 7); shakeT += dt;
    if (!shake && !kick && !punch) { renderer.render(scene, camera); return; }
    _camPos.copy(camera.position); _camQuat.copy(camera.quaternion);
    const s = shake * shake, wave = (a, b) => Math.sin(shakeT * a) * 0.6 + Math.sin(shakeT * b) * 0.4;
    camera.rotateX(wave(47, 71) * s * 0.03 + kick * kick * kickBy);
    camera.rotateY(wave(53, 67) * s * 0.03);
    camera.rotateZ(wave(41, 59) * s * 0.035);
    camera.translateX(wave(43, 61) * s * 0.1); camera.translateY(wave(57, 73) * s * 0.1);
    if (punch && !nearView) camera.translateZ(-punch * punch * 0.3);
    renderer.render(scene, camera);
    camera.position.copy(_camPos); camera.quaternion.copy(_camQuat);
    camera.updateMatrixWorld(); // 탭한 곳을 재는 계산이 흔들린 카메라를 쓰지 않게
  }
  // 멈칫: 적·총알·조각만 거의 멈춘다 (내 움직임과 카메라는 그대로). 연달아 걸려 답답하지 않게 사이를 둔다
  function hitStop(ms) {
    if (calm || safe || !(ms > 0)) return;
    punch = Math.max(punch, ms / STOP.max);
    if (stopGap <= 0) { stopLeft = ms / 1000; stopGap = stopLeft + STOP.gap; }
  }
  // 이번 프레임에 적과 총알이 겪는 시간
  function slowed(dt) {
    stopGap = Math.max(0, stopGap - dt);
    if (stopLeft <= 0) return dt;
    const held = Math.min(stopLeft, dt);
    stopLeft -= held;
    const passed = dt - held + held * STOP.slow;
    vfx.setSlow(passed / dt);
    if (stopLeft <= 1e-6) stopLeft = 0;
    return passed;
  }
  let running = true;
  let lastT = performance.now();
  const tickCallbacks = [];
  function onTick(cb) { tickCallbacks.push(cb); }

  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // ---------- 좀비 (5종: 1수준=가장 강하고 큼 ~ 5수준=기본) ----------
  // 움직임은 ZOMBIE_MOVES(돌진·경비·가로채기·옆치기·느림보), 생김새는 voxel.js가 종류마다 다르게 만든다
  // color = 몸 색(처치 파티클용) — 모델 색은 voxel.js의 ZOMBIE_LOOKS와 같다
  const ZOMBIE_TYPES = {
    1: { name: '거대 좀비', hp: 260, scale: 1.9, speed: 1.6, dmg: 22, points: 120, color: VOX.ZOMBIE_LOOKS[1].body },
    2: { name: '정예 좀비', hp: 160, scale: 1.55, speed: 2.4, dmg: 16, points: 70, color: VOX.ZOMBIE_LOOKS[2].body },
    3: { name: '강화 좀비', hp: 100, scale: 1.3, speed: 2.7, dmg: 12, points: 40, color: VOX.ZOMBIE_LOOKS[3].body },
    4: { name: '변이 좀비', hp: 60, scale: 1.12, speed: 2.5, dmg: 8, points: 22, color: VOX.ZOMBIE_LOOKS[4].body },
    5: { name: '기본 좀비', hp: 30, scale: 0.95, speed: 1.8, dmg: 5, points: 10, color: VOX.ZOMBIE_LOOKS[5].body },
  };
  const MAX_ZOMBIES = 14;
  const DESPAWN_DIST = 55; // 이보다 멀어진 좀비는 조용히 사라진다 → 새로 간 곳에도 좀비가 나온다
  const zombies = [];
  let zombieSpawnAt = performance.now() + 8000; // 들어오자마자 달려들지 않게 잠깐 기다린다

  function buildZombie(level) {
    const t = ZOMBIE_TYPES[level];
    const g = new THREE.Group();
    const inst = batch.add(VOX.buildZombie(level));
    // HP 바 (초록, 위에 표시)
    const bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x52b799, depthTest: false, toneMapped: false }));
    const barY = inst.model.size[1] + 0.22; // 뿔·모자 위
    bar.position.y = barY; bar.scale.set(0.9, 0.12, 1);
    const barBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x593531, depthTest: false, toneMapped: false }));
    barBg.position.y = barY; barBg.scale.set(0.94, 0.16, 1); barBg.renderOrder = 1; bar.renderOrder = 2;
    g.add(barBg, bar, inst.node);
    g.scale.setScalar(t.scale);
    g.userData = {
      level, move: ZOMBIE_MOVES[level], hp: t.hp, maxHp: t.hp, bar, inst, armL: inst.joints.armL, armR: inst.joints.armR,
      phase: Math.random() * 6, biteAt: 0,
      // 맞은 티(깜빡임·눌림·밀림)와 상태(느림·얼음·눈부심)의 남은 시간(초)
      blink: -1, squashT: 9, squashK: 1, pushX: 0, pushZ: 0, slowT: 0, slowK: 0, chill: 0, chillT: 0, frozenT: 0, dazedT: 0,
      need: Math.ceil(1.9 * t.scale), // 서 있을 때 필요한 머리 위 빈칸 수
      steer: { x: 0, z: 0, home: null, aggro: 0, side: Math.random() < 0.5 ? -1 : 1, mode: 'walk', modeT: 0, dirX: 0, dirZ: 1 },
      gy: 0, detourT: 0, detourSide: Math.random() < 0.5 ? -1 : 1, detourN: 0, freeT: 0, noChargeUntil: 0,
      corner: Math.floor(Math.random() * 4), stuckT: 0, alert: false, returning: false, ring: null, path: null, pathT: 0,
    };
    return g;
  }

  // 좀비 이동/추적 규칙 상수
  const CLIMB_MAX = 1;           // 좀비는 자연 땅보다 이만큼만 높이 오른다 — 피라미드·계단도 못 올라간다 (내려오는 것은 언제나 된다)
  const HIGH_PLACE = 3;          // 자연 땅보다 이만큼 높은 곳에 선 학생은 쫓지도 물지도 않는다
  const HIGH_UNREACHABLE = 2.6;  // 플레이어가 좀비보다 이보다 높이 있으면 추적 불가(탑·비행)
  // 수준별 세력권(감지) 기본 반경 — 강하고 큰 좀비일수록 넓게 감시
  const AGGRO_BASE = { 1: 24, 2: 20, 3: 17, 4: 14, 5: 12 };

  // 좀비가 설 수 있는 바닥: y보다 1칸 위 ~ 3칸 아래에서 머리 위가 비어 있는 첫 블록. 없으면 null.
  // (칸의 맨 위 블록을 쓰지 않으므로 지붕·다리 밑을 지나가고, 지붕 위로 순간이동하지 않는다)
  function groundNear(x, z, y, need, down = 3) {
    for (let by = y + 1; by >= y - down; by--) {
      if (!solid(x, by, z)) continue;
      let clear = true;
      for (let k = by + 1; k <= Math.max(by, y) + need && clear; k++) clear = !solid(x, k, z);
      if (!clear) continue;
      const above = BLOCK_TYPES[typeAt(x, by + 1, z)];
      return above && above.hazard ? null : by; // 용암에는 들어가지 않는다
    }
    return null;
  }
  const inKeep = (x, z) => Math.abs(x) < RC + 0.6 && Math.abs(z) < RC + 0.6; // 중앙 성 안(시작 지점)은 안전지대
  const QUIZ_SAFE_R = 4.2;
  let quizSafe = null; // 학생이 서 있는 문항 둘레 {x, z} — 좀비가 들어오지 않는다
  function zombieBarred(nx, nz, ox, oz) {
    if (inKeep(nx, nz) && !inKeep(ox, oz)) return true;
    if (!quizSafe) return false;
    const d = Math.hypot(nx - quizSafe.x, nz - quizSafe.z);
    return d < QUIZ_SAFE_R && d < Math.hypot(ox - quizSafe.x, oz - quizSafe.z); // 나가는 것은 된다
  }

  // 구역이 바뀌거나 75초가 지나면 나오는 종류도 바뀐다
  const trioNow = () => zoneIndexAt(player.pos.x, player.pos.z) + Math.floor(worldTime / 75);
  // 지난 차례의 종류는 쫓는 중이 아니고 눈에 안 띌 때(멀거나 등 뒤) 한 마리씩 물러난다 → 새 종류가 들어올 자리가 생긴다
  function retireOldKind() {
    const trio = zombieTrio(trioNow());
    const old = zombies.find((z) => {
      if (trio.includes(z.userData.level) || !['home', 'patrol'].includes(z.userData.mode)) return false;
      const dx = z.position.x - player.pos.x, dz = z.position.z - player.pos.z, d = Math.hypot(dx, dz);
      return d > 28 || (d > 12 && dx * Math.sin(cam.yaw) + dz * Math.cos(cam.yaw) > 0);
    });
    if (old) removeZombie(old);
  }

  function spawnZombie() {
    // 플레이어에서 14~26칸 떨어진 맨땅에 스폰 (나무·성벽 꼭대기, 성 안, 문항 옆, 물·용암은 다시 뽑는다)
    let spot = null;
    for (let tries = 0; tries < 12 && !spot; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 14 + Math.random() * 12;
      const x = clampW(Math.round(player.pos.x + Math.cos(ang) * rad));
      const z = clampW(Math.round(player.pos.z + Math.sin(ang) * rad));
      const y = topY(x, z), def = BLOCK_TYPES[typeAt(x, y, z)];
      if (Math.hypot(x - player.pos.x, z - player.pos.z) < 12) continue; // 맵 끝에서 잘려 코앞에 나오지 않게
      if (!def || def.hazard || def.swim || y > hillAt(x, z) + 1 || inKeep(x, z)) continue;
      if (zombieBarred(x, z, Infinity, Infinity)) continue;
      spot = { x, y, z };
    }
    if (!spot) return false;
    const { x, y, z } = spot;
    const level = pickZombieKind(zombies.map((o) => o.userData.level), trioNow(), Math.random());
    if (level === null) return false;
    placeZombie(level, x, y, z);
    return true;
  }
  function placeZombie(level, x, y, z) {
    const z2 = buildZombie(level), u = z2.userData;
    z2.position.set(x, y + 0.5, z);
    u.gy = y;
    // 개별 세력권: 홈(스폰 지점) 기준 aggro 반경 안에 플레이어가 들어오면만 추적한다
    u.home = { x, z };
    u.aggro = AGGRO_BASE[level] + (Math.random() * 4 - 1); // 좀비마다 조금씩 다른 영역값
    u.wanderT = Math.random() * 4;
    u.wander = { x, z };
    zombies.push(z2);
    scene.add(z2);
    return z2;
  }

  // 학생이 높은 곳에 서 있는가. 뛰는 동안에는 마지막에 디딘 곳으로 보고, 내려오면 바로 풀린다
  let playerHigh = false;
  function updatePlayerHigh() {
    const p = player.pos, e = PLAYER.HX;
    let ground = Infinity;
    for (const dx of [-e, e]) for (const dz of [-e, e]) ground = Math.min(ground, hillAt(Math.round(p.x + dx), Math.round(p.z + dz)));
    const lift = p.y - 0.5 - ground;
    if (player.grounded) playerHigh = lift > HIGH_PLACE - 0.1;
    else if (lift < HIGH_PLACE - 0.5) playerHigh = false;
  }
  // 한 걸음 옮기기 — 갈 수 있는 바닥이 있을 때만 (한 칸보다 높은 벽·탑은 못 오른다)
  function zombieStep(z, dx, dz) {
    const u = z.userData, p = z.position, len = Math.hypot(dx, dz);
    if (len < 1e-6) return false;
    const nx = clampW(p.x + dx), nz = clampW(p.z + dz);
    if (zombieBarred(nx, nz, p.x, p.z)) return false;
    const cx = Math.round(nx), cz = Math.round(nz);
    // 어쩌다 높은 곳에 있게 된 좀비는 더 깊이도 내려설 수 있다 — 위에 갇히지 않게
    const down = u.gy > hillAt(Math.round(p.x), Math.round(p.z)) + CLIMB_MAX ? 12 : 3;
    const g = groundNear(cx, cz, u.gy, u.need, down);
    if (g === null || (g > u.gy && g > hillAt(cx, cz) + CLIMB_MAX)) return false;
    // 몸 앞쪽 0.3칸도 확인해 벽에 파묻히지 않게 한다
    const ax = Math.round(nx + (dx / len) * 0.3), az = Math.round(nz + (dz / len) * 0.3);
    if ((ax !== cx || az !== cz) && groundNear(ax, az, g, u.need, down) === null) return false;
    p.x = nx; p.z = nz; u.gy = g;
    return true;
  }
  // 높은 곳에 있게 된 좀비가 땅으로 내려가는 길 — 가까운 칸부터 넓혀 가며 찾는다. 없으면 null
  function wayDown(z, need) {
    const u = z.userData, x0 = Math.round(z.position.x), z0 = Math.round(z.position.z);
    const q = [{ x: x0, z: z0, y: u.gy, from: null }], seen = new Set([x0 + ',' + u.gy + ',' + z0]);
    for (let i = 0; i < q.length && i < 1500; i++) {
      const c = q[i];
      if (c.y <= hillAt(c.x, c.z) + CLIMB_MAX) {
        const path = [];
        for (let k = c; k.from; k = k.from) path.unshift(k);
        return path;
      }
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = c.x + dx, zz = c.z + dz;
        if (clampW(x) !== x || clampW(zz) !== zz || zombieBarred(x, zz, c.x, c.z)) continue;
        const y = groundNear(x, zz, c.y, need, 12), k = x + ',' + y + ',' + zz;
        if (y === null || seen.has(k)) continue;
        seen.add(k); q.push({ x, z: zz, y, from: c });
      }
    }
    return null;
  }
  // 찾은 길을 한 칸씩 따라 내려간다. 반환: 움직였으면 true
  function climbDown(z, speed, dt) {
    const u = z.userData, p = z.position;
    if (!u.path) {
      if ((u.pathT -= dt) > 0) return false;
      u.path = wayDown(z, u.need) || wayDown(z, 2); u.pathT = 2; // 낮은 천장 밑에서는 몸을 숙인다
      if (!u.path) return false;
    }
    const c = u.path[0];
    if (!c || !solid(c.x, c.y, c.z) || solid(c.x, c.y + 1, c.z) || Math.hypot(c.x - p.x, c.z - p.z) > 1.7) { u.path = null; return false; } // 길이 바뀌었으면 다시 찾는다
    const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz), step = Math.min(d, speed * dt);
    if (d > 0.05) { turnTo(z, Math.atan2(dx, dz), dt); p.x += dx / d * step; p.z += dz / d * step; }
    if (Math.round(p.x) === c.x && Math.round(p.z) === c.z) u.gy = c.y;
    if (d - step < 0.05) u.path.shift();
    return true;
  }
  function turnTo(z, yaw, dt) {
    let d = yaw - z.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    z.rotation.y += d * Math.min(1, dt * 10);
  }
  // 좀비 지상 이동 — 막히면 벽을 따라 미끄러지고, 그래도 막히면 옆으로 60도 비켜 돌아간다.
  // fixed면 방향을 바꾸지 않는다(돌진). 반환: 실제로 이동했으면 true
  function zombieMoveTo(z, tx, tz, speed, dt, fixed) {
    const u = z.userData;
    let dx = tx - z.position.x, dz = tz - z.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.06) return false;
    dx /= dist; dz /= dist;
    let step = Math.min(dist, speed * dt);
    if (fixed) { turnTo(z, Math.atan2(dx, dz), dt); return zombieStep(z, dx * step, dz * step); }
    if (u.detourT > 0) {
      u.detourT -= dt;
      const a = u.detourSide * Math.PI / 3, c = Math.cos(a), s = Math.sin(a), ox = dx;
      dx = ox * c - dz * s; dz = ox * s + dz * c;
      step = speed * dt;
    }
    turnTo(z, Math.atan2(dx, dz), dt);
    if (zombieStep(z, dx * step, dz * step)) {
      u.freeT += dt;
      if (u.detourT <= 0 && u.freeT > 1) u.detourN = 0;
      return true;
    }
    u.freeT = 0;
    // 한 축으로만 — 벽을 따라 미끄러진다
    const alongX = Math.abs(dx) > 0.25 && zombieStep(z, Math.sign(dx) * step, 0);
    if (alongX || (Math.abs(dz) > 0.25 && zombieStep(z, 0, Math.sign(dz) * step))) return true;
    // 옆걸음 시작 (막힐수록 길게, 다섯 번 막히면 반대쪽으로)
    if (u.detourT > 0) u.detourSide = -u.detourSide;
    else if (++u.detourN > 4) { u.detourN = 1; u.detourSide = -u.detourSide; }
    u.detourT = 1.4 * Math.max(1, u.detourN) / speed; // 느린 좀비도 같은 거리만큼 비켜 간다
    return false;
  }
  // 서로 밀어내기 — 겹쳐서 몇 마리인지 안 보이는 일을 막는다
  function separateZombies(dt) {
    const cap = 3 * dt;
    for (let i = 0; i < zombies.length; i++) for (let j = i + 1; j < zombies.length; j++) {
      const a = zombies[i], b = zombies[j];
      const gap = 0.45 * (a.scale.x + b.scale.x);
      let dx = b.position.x - a.position.x, dz = b.position.z - a.position.z;
      let d = Math.hypot(dx, dz);
      if (d >= gap || Math.abs(a.position.y - b.position.y) > 2) continue;
      const push = Math.min(cap, (gap - d) / 2);
      if (d < 1e-3) { dx = Math.cos(i + j * 2.4); dz = Math.sin(i + j * 2.4); d = 1; } // 완전히 겹쳤으면 번호로 방향을 정한다
      // 준비·돌진 중인 거대 좀비는 밀리지 않고 상대가 비킨다
      const heavyA = a.userData.ring || a.userData.steer.mode === 'dash', heavyB = b.userData.ring || b.userData.steer.mode === 'dash';
      if (!heavyA) zombieStep(a, -(dx / d) * push, -(dz / d) * push);
      if (!heavyB) zombieStep(b, (dx / d) * push, (dz / d) * push);
    }
  }

  // 돌진 예고: 바닥 고리 + 밝아진 몸 + 치켜든 팔 (색·모양·움직임으로 함께 알린다)
  const WARN_TINT = 0xffcf59;
  function showWarning(z, on) {
    const u = z.userData;
    if (on === !!u.ring) return;
    if (on) {
      u.ring = batch.add(VOX.buildRing(1.6, 0.24, 0xe03e46, 0xffcf59, 'xz'), { shadow: null });
      u.ring.node.position.set(z.position.x, z.position.y + 0.12, z.position.z);
      scene.add(u.ring.node);
    } else { batch.remove(u.ring); u.ring = null; }
    tintZombie(u);
  }
  // 지금 상태의 몸 색: 얼음 > 돌진 예고 > 느려짐. 맞아서 깜빡이는 동안에는 건드리지 않는다
  function tintZombie(u) {
    if (u.blink > 0) return;
    if (u.frozenT > 0) batch.setTint(u.inst, 0x83d3d9, 0.72);
    else if (u.ring) batch.setTint(u.inst, WARN_TINT, 0.4);
    else if (u.slowT > 0) batch.setTint(u.inst, 0xb5e6f0, 0.4);
    else batch.setTint(u.inst, null);
  }
  function removeZombie(z) {
    showWarning(z, false);
    const idx = zombies.indexOf(z);
    if (idx >= 0) zombies.splice(idx, 1);
    scene.remove(z);
    disposeObject(z);
  }

  // 월드의 한 점이 화면 어디에 있는지 (CSS 픽셀). 카메라 뒤면 null
  function toScreen(p) {
    const v = p.clone().project(camera);
    return v.z < 1 ? { x: (v.x + 1) / 2 * canvas.clientWidth, y: (1 - v.y) / 2 * canvas.clientHeight } : null;
  }
  // ----- 맞은 티 내기: 한 프레임에 같은 적이 여러 번 맞으면(산탄·번개) 숫자와 소리를 하나로 모은다 -----
  const combo = createCombo(), marks = [];
  function markOf(z, at) {
    let m = marks.find((o) => o.z === z);
    if (!m) marks.push(m = { z, at: new THREE.Vector3(at.x, at.y, at.z), amount: 0, crit: false, counter: false, direct: false, zap: false, stop: 0, share: 0, dead: false, prize: null });
    return m;
  }
  function note(m, { crit = false, counter = false, direct = true, zap = false, stop = 0, share = 1 }) {
    m.crit = m.crit || crit; m.counter = m.counter || counter; m.direct = m.direct || direct; m.zap = m.zap || zap;
    m.stop = Math.max(m.stop, stop); m.share += share;
  }
  // 좀비에게 피해 — HP 0 이하이면 처치. at = 맞은 자리(숫자를 띄울 곳), hit = {dir 밀리는 쪽, knock 칸, crit, counter, stop ms, share, …}
  function damageZombie(z, dmg, at = zombieBody(z, z.position.y + z.scale.x), hit = {}) {
    const u = z.userData, m = markOf(z, at), t = ZOMBIE_TYPES[u.level];
    u.hp -= dmg; m.amount += dmg; note(m, hit);
    if (u.blink < -0.24) { u.blink = 0.11; batch.setTint(u.inst, hit.crit || hit.counter ? 0xffcf59 : 0xfffaf0, 0.75); } // 이어 쏴도 1초에 세 번까지만 번쩍인다
    u.squashT = 0; u.squashK = hit.crit || hit.stop > 50 ? 1.2 : 0.8;
    if (u.hp > 0) {
      if (hit.dir && hit.knock) shove(z, hit.dir.x, hit.dir.z, knockOf(hit.knock, z.scale.x));
      return false;
    }
    m.dead = true; m.prize = { level: u.level, points: t.points, name: t.name };
    vfx.zombiePop(z.position, { color: t.color, scale: z.scale.x, dir: hit.dir || null });
    removeZombie(z);
    return true;
  }
  function hitBoss(dmg, at, hit = {}) {
    if (!boss.active) return;
    boss.damage(dmg, { at, dir: hit.dir, crit: hit.crit }); // 'hit' 알림이 marks에 피해를 적는다
    note(markOf(GIANT, at), hit);
  }
  // 모은 명중을 한꺼번에 알린다: 숫자·소리·콤보·멈칫
  function flushHits() {
    if (!marks.length) return;
    let stop = 0, word = null, zap = false, chained = false;
    marks.forEach((m, i) => {
      if (m.direct) { word = combo.hit() || word; chained = true; }
      if (i < 3) { // 여럿이 한꺼번에 맞아도 시끄럽지 않게
        soundAt(m.dead ? 'kill' : 'hit', m.at, 1, combo.pitch);
        if (m.crit || m.counter) soundAt('crit', m.at, 0.8, combo.pitch);
      }
      zap = zap || m.zap;
      if (m.direct) stop = Math.max(stop, stopFor({ stop: m.stop, share: m.share, kill: m.dead }));
      emit('zombieHit', { ...toScreen(m.at), amount: m.amount, kill: m.dead, level: gunLevel, gun: gunId, crit: m.crit || m.counter, counter: m.counter, size: m.counter ? 1.3 : 1, boss: m.z === GIANT, id: m.z === GIANT ? 'boss' : m.z.id });
      if (m.prize) emit('zombieKilled', m.prize); // 숫자를 먼저 알려야 점수가 그 자리에 뜬다
    });
    if (zap) soundAt('zap', marks[0].at, 0.7);
    marks.length = 0;
    hitStop(stop);
    if (chained) emit('combo', { n: combo.n, word });
    if (word && window.BQ) BQ.sound('combo', { pitch: combo.pitch });
  }
  // 얼음총: 느려지다가 여러 번 맞으면 꽁꽁
  function chillZombie(z, s) {
    const u = z.userData;
    u.slowT = s.slowSec; u.slowK = s.slow;
    if (u.frozenT > 0) return;
    u.chillT = 4;
    if (++u.chill < s.freezeHits) return;
    u.chill = 0; u.frozenT = s.freeze;
    vfx.freeze(z.position, z.scale.x);
    soundAt('freeze', z.position);
  }
  // 밀쳐내기: 밀릴 길을 더해 두면 짧게 미끄러진다. 한 번에 네 칸까지만. 돌진을 준비하는 거대 좀비는 버틴다
  function shove(z, dx, dz, dist) {
    const u = z.userData, len = Math.hypot(dx, dz);
    if (!(len > 1e-4) || u.ring) return;
    u.pushX += dx / len * dist; u.pushZ += dz / len * dist;
    const all = Math.hypot(u.pushX, u.pushZ);
    if (all > 4) { u.pushX *= 4 / all; u.pushZ *= 4 / all; }
  }
  // 걷는 규칙(벽·성·문항 둘레)을 그대로 지키고, 위로는 한 칸도 밀려 올라가지 않는다
  function slideZombie(z, dt) {
    const u = z.userData, p = z.position, all = Math.hypot(u.pushX, u.pushZ);
    if (all < 0.03) { u.pushX = u.pushZ = 0; return; }
    const go = Math.max(Math.min(all, dt * 1.5), all * (1 - Math.exp(-13 * dt))), n = Math.ceil(go / 0.25), sx = u.pushX / all * go / n, sz = u.pushZ / all * go / n;
    for (let i = 0; i < n; i++) {
      const x = p.x, zz = p.z, g = u.gy;
      if (!zombieStep(z, sx, sz) || u.gy > g) { p.x = x; p.z = zz; u.gy = g; u.pushX = u.pushZ = 0; return; }
    }
    u.pushX -= sx * n; u.pushZ -= sz * n;
  }

  // 한 자리 둘레의 적 일괄 피해 (폭탄·로켓·별똥 착지). 바깥으로 밀려난다. hit.first = 로켓에 바로 맞은 적
  function damageZombiesInRadius(pos, radius, dmg, hit = {}) {
    for (let i = zombies.length - 1; i >= 0; i--) {
      const z = zombies[i];
      if (z !== hit.first && z.position.distanceTo(pos) > radius + z.scale.x * 0.5) continue;
      damageZombie(z, Math.round(dmg), undefined, { ...hit, dir: _flat.set(z.position.x - pos.x, 0, z.position.z - pos.z) });
    }
    if (!boss.active) return;
    const b = boss.body(), gap = Math.hypot(b.x - pos.x, Math.max(0, Math.abs(b.y - pos.y) - 3), b.z - pos.z) - BOSS_SIZE.body;
    if (hit.first === GIANT || gap <= radius) hitBoss(Math.round(dmg), _at.set(b.x, b.y, b.z), { ...hit, dir: _flat.set(b.x - pos.x, 0, b.z - pos.z).normalize() });
  }

  // 발사체 경로에서 가장 먼저 맞는 좀비 — 발끝부터 머리까지 덮는 세로 캡슐. pad = 탭 조준용 여유, skip = 이미 꿰뚫은 좀비들
  function zombieHitByRay(origin, dir, maxT, pad = 0, skip = null) {
    let best = null;
    for (const z of zombies) {
      if (skip && skip.has(z)) continue;
      const s = z.scale.x, p = z.position;
      const t = rayCapsule(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, p.x, p.z, p.y + 0.5 * s, p.y + 1.35 * s, 0.5 * s + pad);
      if (t >= 0 && t <= maxT && (!best || t < best.t)) best = { z, t };
    }
    return best;
  }

  // 플레이어 피해 (좀비에게 물림) — 방어력만큼 경감
  function hurtPlayer(dmg, from) {
    const now = performance.now();
    if (safe || now < player.invulnUntil) return;
    if (moves.invulnerable) { // 구르거나 대시하는 첫 순간에는 공격이 지나간다
      if (moves.noteDodged()) { emit('dodged', {}); if (window.BQ) BQ.sound('combo', { volume: 0.7, pitch: 1.3 }); }
      return;
    }
    const applied = woundOf(dmg, player.armor);
    player.hp = Math.max(0, player.hp - applied);
    player.lastHurtAt = now;
    player.invulnUntil = now + 550;
    addShake(0.5);
    if (window.BQ) BQ.sound('hurt');
    vfx.land(player.pos, 0.8); // 휘청이며 발밑에 먼지가 인다
    emit('playerHurt', { hp: player.hp, maxHp: player.maxHp, applied, bearing: bearingTo(from.x, from.z) });
    if (player.hp <= 0) downPlayer();
  }
  // 내가 보는 쪽에서 본 방향: 카메라 앞이 0, 오른쪽으로 돌수록 커진다
  function bearingTo(x, z) {
    const dx = x - player.pos.x, dz = z - player.pos.z, sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
    return Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos);
  }
  function downPlayer() {
    const now = performance.now();
    emit('playerDown', {});
    // 근처 좀비를 밀어내고 리스폰 + 무적 잠깐
    for (const z of zombies) z.userData.biteAt = now + 3000;
    boss.onDown();
    respawn();
    moves.refill();
    player.hp = player.maxHp;
    player.invulnUntil = now + 2600;
    vfx.portal(_at.copy(player.pos).setY(player.pos.y + 1), 0xffcf59); // 다시 나타나는 자리
  }

  // 발밑 바닥 추적 — 바닥이 사라지면 내려가고, 몸이 블록에 묻히면 위로 비킨다. 설 곳이 없으면 false
  function settleZombie(z, dt) {
    const u = z.userData, x = Math.round(z.position.x), cz = Math.round(z.position.z);
    if (!solid(x, u.gy, cz) || solid(x, u.gy + 1, cz)) {
      let g = null;
      if (solid(x, u.gy + 1, cz)) { for (let k = 1; k <= 4 && g === null; k++) if (solid(x, u.gy + k, cz) && !solid(x, u.gy + k + 1, cz) && !solid(x, u.gy + k + 2, cz)) g = u.gy + k; if (g === null) g = u.gy; }
      else for (let y = u.gy - 1; y >= WORLD_Y_MIN && g === null; y--) if (solid(x, y, cz)) g = y;
      if (g === null) return false; // 하늘섬 구멍으로 떨어졌다
      u.gy = g;
    }
    const to = u.gy + 0.5;
    z.position.y = Math.abs(to - z.position.y) < 0.02 ? to : z.position.y + (to - z.position.y) * Math.min(1, dt * 12);
    if (u.ring) u.ring.node.rotation.y += calm ? 0 : dt * 3;
    return true;
  }
  // 종류·상태별 자세: 팔 2개와 몸 전체 기울기만 움직인다
  function poseZombie(z, mode, moving, dt) {
    const u = z.userData, k = Math.min(1, dt * 12), body = u.inst.node;
    if (moving) u.phase += dt * (mode === 'dash' ? 14 : u.move === 'seek' ? 4 : 7);
    const sw = moving ? Math.sin(u.phase) * 0.12 : 0;
    const arm = mode === 'warn' ? -1.35 : mode === 'rest' ? 0.75 : mode === 'dazed' ? 0.5 : mode === 'dash' ? -0.35 : u.move === 'seek' ? 0.35 : 0; // 예고 = 팔 번쩍, 쉬기 = 축 처짐
    const lean = mode === 'dash' ? 0.32 : mode === 'warn' ? -0.14 : mode === 'rest' ? 0.2 : mode === 'dazed' ? -0.3 : u.move === 'intercept' && mode === 'intercept' ? 0.16 : 0;
    u.armL.rotation.x += (arm + sw - u.armL.rotation.x) * k;
    u.armR.rotation.x += (arm - sw - u.armR.rotation.x) * k;
    body.rotation.x += (lean - body.rotation.x) * k;
    if (mode === 'dazed') { body.rotation.z = Math.sin(u.dazedT * 3.4 + u.phase) * (calm ? 0.05 : 0.14); return; } // 하늘을 보며 흔들흔들
    body.rotation.z = u.move === 'seek' && moving ? Math.sin(u.phase) * 0.09 : body.rotation.z * (1 - k); // 느림보는 뒤뚱뒤뚱
  }

  let retireAt = 0;
  const _pv = { x: 0, z: 0 }; // 가로채기용: 부드럽게 따라가는 학생 속도
  function updateZombies(step) {
    const now = performance.now();
    const hold = safe || now < zombieHoldUntil; // 문제를 읽는 중이거나 막 끝낸 참 — 쫓지 않는다
    // 멀리 두고 온 좀비는 정리한다 (보상·알림 없음)
    for (let i = zombies.length - 1; i >= 0; i--) {
      if (Math.hypot(zombies[i].position.x - player.pos.x, zombies[i].position.z - player.pos.z) > DESPAWN_DIST) removeZombie(zombies[i]);
    }
    // 풀지 않은 문항 앞에 서 있으면 그 둘레를 비운다
    const near = nearestQuizBlock();
    const nearG = near && isOpen(near.state) ? quizGroupOf(near.index) : null;
    quizSafe = nearG ? { x: nearG.position.x, z: nearG.position.z, r: QUIZ_SAFE_R } : null;
    // 스폰 (밤에 더 자주)
    const night = Math.abs(getTimeOfDay() - 0.5) < 0.2;
    if (!hold && now > retireAt) { retireAt = now + 1500; retireOldKind(); }
    if (hold) zombieSpawnAt = Math.max(zombieSpawnAt, now + 1000);
    else if (now > zombieSpawnAt && zombies.length < MAX_ZOMBIES) zombieSpawnAt = now + (spawnZombie() ? (night ? 2200 : 3800) : 700);

    const pk = Math.min(1, step * 5);
    _pv.x += (player.vel.x - _pv.x) * pk; _pv.z += (player.vel.z - _pv.z) * pk;
    const inCastle = inKeep(player.pos.x, player.pos.z);
    updatePlayerHigh();
    for (let i = zombies.length - 1; i >= 0; i--) {
      const z = zombies[i], u = z.userData, st = u.steer;
      const t = ZOMBIE_TYPES[u.level];
      // 상태의 시간은 문제를 읽는 동안 멈춘다
      if (!safe) {
        u.slowT = Math.max(0, u.slowT - step); u.frozenT = Math.max(0, u.frozenT - step); u.dazedT = Math.max(0, u.dazedT - step);
        if ((u.chillT -= step) <= 0) u.chill = 0;
      }
      u.blink = Math.max(-1, u.blink - step);
      if (u.pushX || u.pushZ) slideZombie(z, step);
      const still = u.frozenT > 0 || u.dazedT > 0, dt = u.slowT > 0 ? step * (1 - u.slowK) : step; // 느려지면 움직임 전체가 느리게
      const home = u.home;
      // 플레이어가 이 좀비의 세력권(홈 기준 aggro 반경) 안에 있는가
      const inTerritory = Math.hypot(player.pos.x - home.x, player.pos.z - home.z) <= u.aggro;
      // 플레이어가 너무 높은 곳(탑/비행)이나 성 안에 있으면 추적 불가
      const reachable = !playerHigh && (player.pos.y - z.position.y) <= HIGH_UNREACHABLE && !inCastle;
      const dist = Math.hypot(player.pos.x - z.position.x, player.pos.z - z.position.z);
      const leaving = quizSafe && Math.hypot(z.position.x - quizSafe.x, z.position.z - quizSafe.z) < QUIZ_SAFE_R;
      let chasing = !hold && inTerritory && reachable && !leaving;
      if (u.move === 'guard') { u.alert = chasing && dist <= (u.alert ? GUARD.lose : GUARD.alert); chasing = u.alert; } // 가까이 와야 순찰을 멈춘다
      const charging = u.move === 'charge' && st.mode !== 'walk';
      if (charging && (hold || leaving || still)) { st.mode = 'walk'; st.modeT = 0; }
      let moving = false, mode = 'home';

      const lift = u.gy - hillAt(Math.round(z.position.x), Math.round(z.position.z));
      if (u.path ? lift <= CLIMB_MAX : lift < HIGH_PLACE) u.path = null;
      const tooHigh = lift >= HIGH_PLACE || !!u.path;
      if (still) { // 얼었거나 눈이 부시면 그 자리에
        mode = u.frozenT > 0 ? 'frozen' : 'dazed';
      } else if (tooHigh) {
        // 높은 곳에 있게 된 좀비는 쫓지 않고 먼저 땅으로 내려온다
        st.mode = 'walk'; st.modeT = 0;
        moving = climbDown(z, Math.max(2, t.speed), dt);
      } else if (leaving) {
        // 학생이 서 있는 문항에서 물러난다
        const ox = z.position.x - quizSafe.x, oz = z.position.z - quizSafe.z, od = Math.hypot(ox, oz) || 1;
        moving = zombieMoveTo(z, quizSafe.x + (od > 0.01 ? ox / od : 1) * 7, quizSafe.z + (oz / od) * 7, Math.max(3, t.speed), dt);
        mode = 'leave';
      } else if (chasing || (charging && st.mode !== 'walk')) {
        const reach = 0.85 + 0.25 * z.scale.x; // 큰 좀비일수록 조금 멀리서 멈춘다
        st.x = z.position.x; st.z = z.position.z; st.home = home; st.aggro = u.aggro;
        let open = true;
        if (u.move === 'charge' && (st.mode === 'walk' || st.mode === 'rest') && dist < CHARGE.range) {
          // 사이가 벽으로 막혔거나 높이가 다르면 돌진하지 않는다
          const from = new THREE.Vector3(z.position.x, z.position.y + 1.2, z.position.z);
          const v = new THREE.Vector3(player.pos.x, player.pos.y + 1.2, player.pos.z).sub(from), len = v.length();
          open = now > u.noChargeUntil && Math.abs(player.pos.y - z.position.y) < 1.6 && !(len > 0.3 && raycastVoxel(from, v.divideScalar(len), len));
        }
        const go = steerZombie(u.move, st, { x: player.pos.x, z: player.pos.z, vx: _pv.x, vz: _pv.z }, t.speed, dt, open);
        mode = go.mode;
        if (go.event === 'warn') emit('zombieWarning', { kind: u.level });
        if (go.speed > 0 && dist > (go.fixed ? 0.9 : reach)) {
          moving = zombieMoveTo(z, go.tx, go.tz, go.speed, dt, go.fixed);
          if (go.fixed && !moving) { st.mode = 'rest'; st.modeT = CHARGE.rest; u.noChargeUntil = now + 7000; } // 벽이나 안전지대에 부딪히면 쉬고, 다음에는 걸어서 돌아간다
        } else if (mode === 'warn') turnTo(z, Math.atan2(st.dirX, st.dirZ), dt);
        else if (mode !== 'rest') turnTo(z, Math.atan2(player.pos.x - z.position.x, player.pos.z - z.position.z), dt);
        // 물기 공격 (근접 + 같은 높이 + 쿨다운). 거대 좀비는 예고한 돌진으로만 부딪힌다
        const canBite = !hold && !playerHigh && (u.move !== 'charge' || mode === 'dash');
        if (canBite && dist < reach + 0.25 && Math.abs(player.pos.y - z.position.y) < 2.0 && now > u.biteAt) {
          u.biteAt = now + 1100;
          if (mode === 'dash') { st.mode = 'rest'; st.modeT = CHARGE.rest; }
          hurtPlayer(t.dmg, z.position);
        }
      } else if (u.move === 'guard') {
        // 경비: 집 둘레의 네모 길을 따라 돈다
        const c = patrolCorner(home, u.corner);
        moving = zombieMoveTo(z, c.x, c.z, t.speed * 0.6, dt);
        u.stuckT = moving ? 0 : u.stuckT + dt;
        u.cornerT = (u.cornerT || 0) + dt;
        if (Math.hypot(z.position.x - c.x, z.position.z - c.z) < 0.4 || u.stuckT > 1 || u.cornerT > 12) { u.corner++; u.stuckT = 0; u.cornerT = 0; }
        mode = 'patrol';
      } else {
        // 세력권 밖이거나 도달 불가 → 홈으로 복귀 후 홈 근처를 배회 (계속 따라오지 않음)
        const dHome = Math.hypot(z.position.x - home.x, z.position.z - home.z);
        u.returning = dHome > (u.returning ? 1.5 : 5);
        if (u.returning) moving = zombieMoveTo(z, home.x, home.z, t.speed * 0.7, dt);
        else {
          u.wanderT -= dt;
          if (u.wanderT <= 0) {
            u.wanderT = 2 + Math.random() * 3;
            u.wander = { x: clampW(home.x + (Math.random() * 6 - 3)), z: clampW(home.z + (Math.random() * 6 - 3)) };
          }
          moving = zombieMoveTo(z, u.wander.x, u.wander.z, t.speed * 0.5, dt);
        }
      }
      u.mode = mode;
      showWarning(z, mode === 'warn' && st.mode === 'warn');
      if (mode !== 'frozen') poseZombie(z, mode, moving, dt); // 얼면 그 자세 그대로
      if (mode === 'dazed') vfx.dazzle(_at.set(z.position.x, z.position.y + 1.95 * z.scale.x, z.position.z), z.scale.x);
      if (u.squashT < SQUASH_SEC) { // 맞으면 납작 눌렸다가 튀어 오른다
        u.squashT += step;
        const k = squashAt(u.squashT, calm ? u.squashK * 0.4 : u.squashK), w = 1 / Math.sqrt(k);
        u.inst.node.scale.set(w, k, w);
      }
      tintZombie(u);
    }
    separateZombies(step);
    for (let i = zombies.length - 1; i >= 0; i--) {
      const z = zombies[i], u = z.userData;
      if (!settleZombie(z, step)) { removeZombie(z); continue; }
      // HP 바 갱신 (초록→노랑→빨강)
      const frac = Math.max(0, u.hp / u.maxHp);
      u.bar.scale.x = 0.9 * frac;
      u.bar.material.color.setHex(frac > 0.5 ? 0x52b799 : frac > 0.25 ? 0xffcf59 : 0xc82d2c);
    }
    // 체력 회복 (피격 5초 후 서서히)
    if (player.hp < player.maxHp && now - player.lastHurtAt > 5000) {
      const heal = 9 * step * player.maxHp / 100;
      if (safe) restedHp += heal; else player.hp = Math.min(player.maxHp, player.hp + heal);
    }
  }

  // ---------- 쿵쿵 대왕 (한 마리뿐인 거대 보스) ----------
  const _pw = { x: 0, y: 0, z: 0, grounded: true, vx: 0, vy: 0, vz: 0, high: false, inCastle: false }; // 매 프레임 다시 쓴다
  const boss = createBoss({
    THREE, scene, batch, vfx, sound: (name, pos, gain) => soundAt(name, pos, gain),
    world: {
      player() {
        const p = player.pos;
        _pw.x = p.x; _pw.y = p.y; _pw.z = p.z; _pw.grounded = player.grounded; _pw.vx = _pv.x; _pw.vz = _pv.z; _pw.vy = player.vel.y;
        _pw.high = playerHigh; _pw.inCastle = inKeep(p.x, p.z);
        return _pw;
      },
      hold: () => safe, mercy: () => performance.now() < zombieHoldUntil, quizSafe: () => quizSafe, solid, hillAt, inKeep,
      nearQuiz: (x, z, r) => quizGroup.children.some((g) => isOpen(g.userData.state) && Math.hypot(g.position.x - x, g.position.z - z) < r),
      groundAt(x, z) { const y = store.topY(x, z, -99); return y > -99 ? y + 0.5 : null; },
      flatSpot(x, z, r) {
        const y = topY(x, z);
        for (let a = x - r; a <= x + r; a++) for (let b = z - r; b <= z + r; b++) if (store.topY(a, b, -99) !== y || !solid(a, y, b)) return false;
        return true;
      },
      hurt: (dmg, from) => hurtPlayer(dmg, from),
      summon(n) { // 포효하면 약한 좀비가 둘레에서 나온다 (한 번에 세 종류까지라는 약속은 지킨다)
        const kinds = new Set(zombies.map((o) => o.userData.level)), b = boss.body();
        const level = kinds.has(5) || kinds.size < MAX_KINDS ? 5 : Math.max(...kinds);
        for (let i = 0, made = 0; i < 24 && made < n && zombies.length < MAX_ZOMBIES + 2; i++) {
          const a = Math.random() * Math.PI * 2, r = BOSS_SIZE.body + 2 + Math.random() * 3, x = clampW(Math.round(b.x + Math.cos(a) * r)), z = clampW(Math.round(b.z + Math.sin(a) * r));
          const y = topY(x, z), def = BLOCK_TYPES[typeAt(x, y, z)];
          if (!def || def.hazard || def.swim || y > hillAt(x, z) + 1 || zombieBarred(x, z, Infinity, Infinity)) continue;
          placeZombie(level, x, y, z); made++;
        }
      },
      shake: addShake,
      spawnAt() { // 보고 있는 쪽 열일곱 칸 앞 (막히면 옆으로)
        for (const side of [0, 0.5, -0.5, 1, -1, 1.7, -1.7, 2.6]) {
          const a = cam.yaw + Math.PI + side, x = clampW(Math.round(player.pos.x + Math.sin(a) * 17)), z = clampW(Math.round(player.pos.z + Math.cos(a) * 17));
          if (!inKeep(x, z) && store.topY(x, z, -99) > -99) return { x, y: topY(x, z) + 0.5, z };
        }
        return null;
      },
      level: () => myLevel, maxHp: () => player.maxHp, might: () => grown.power * mightOf(gunId, gunLevel),
    },
  });
  // 대왕이 막아 냈다는 알림: 'shelter' 안전한 곳에서 쏜 총알, 'firework' 이어 쏜 폭죽. 자주 알리지 않는다
  let guardAt = -9999;
  function tellGuard(why) { const now = performance.now(); if (now - guardAt < 8000) return; guardAt = now; emit('bossGuard', { why }); }
  boss.on('hit', ({ amount, crit, dead, guard, at }) => {
    if (guard) tellGuard('shelter');
    const m = markOf(GIANT, at);
    m.amount += amount; m.crit = m.crit || crit; m.dead = m.dead || dead;
  });
  for (const [from, to] of [['warn', 'bossWarn'], ['arrive', 'bossArrive'], ['attack', 'bossAttack'], ['defeat', 'bossDefeat'], ['leave', 'bossLeave']]) boss.on(from, (e) => emit(to, e));
  // 대왕의 이름·체력과 내가 보는 쪽에서의 방향. seen = 화면 안에 보이는지 (아니면 가장자리 화살표)
  function bossInfo() {
    const b = boss.info();
    if (!b) return null;
    const at = toScreen(_at.set(b.x, b.y + BOSS_SIZE.chest, b.z)), m = 30;
    return Object.assign(b, { dist: Math.hypot(b.x - player.pos.x, b.z - player.pos.z), bearing: bearingTo(b.x, b.z), seen: Boolean(at) && at.x > -m && at.x < canvas.clientWidth + m && at.y > -m && at.y < canvas.clientHeight + m });
  }
  // 정답 번개: 문제 창이 열려 있으면 닫은 뒤에 내려친다
  function smiteBoss(part = 0.2) { if (!boss.active) return false; whenSeen(() => boss.smite(part)); return true; }

  // 그래픽 장치를 잃으면(메모리 부족한 태블릿 등) 게임을 멈추고 알린다. 되살아나면 이어서 한다
  let contextLost = false;
  const onLost = (e) => { e.preventDefault(); if (contextLost) return; contextLost = true; emit('contextLost', {}); };
  const onRestored = () => { if (!contextLost) return; contextLost = false; lastT = performance.now(); quality.restart(); emit('contextRestored', {}); };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  function frame() {
    if (!running) return;
    requestAnimationFrame(frame);
    const now = performance.now();
    if (contextLost) { lastT = now; return; }
    const better = document.hidden ? quality.restart() : quality.feed(now - lastT);
    if (better) applyQuality(better);
    const dt = Math.min((now - lastT) / 1000, 0.09); // 저사양 태블릿(11fps 이상)에서도 실시간 유지, 서브스텝이 터널링 방지
    lastT = now;
    physicsStep(dt);
    updateZone();
    updateCamera(dt);
    if (!safe) { // 힘과 기다림의 시간은 놀 때만 흐른다
      party = Math.max(0, party - dt); beaconLeft = Math.max(0, beaconLeft - dt); festWait = Math.max(0, festWait - dt);
      const was = combo.n;
      combo.update(dt);
      if (was && !combo.n) emit('combo', { n: 0, word: null });
    }
    if (boostLeft > 0 && !safe) { boostLeft = Math.max(0, boostLeft - dt); if (!boostLeft) refreshHeld(); }
    const foeDt = slowed(dt);
    updateTrigger(dt);
    updateBombs(dt);
    shots.update(foeDt);
    updateItems(dt);
    updateQuizBlocks(dt);
    updateRemotes(dt);
    updateAnimals(dt);
    updateZombies(foeDt);
    boss.update(foeDt);
    flushHits();
    updateLock(dt);
    updatePortals(dt);
    updateCourses(dt);
    updateCrown();
    updateDayNight(dt);
    updateFireworks(dt);
    updateEmotes();
    updateTreasures();
    flushDirty();
    glow.stand(player.pos.x, player.pos.y + 1, player.pos.z, store.lightAt(Math.round(player.pos.x), Math.round(player.pos.y + 1), Math.round(player.pos.z)), lamp.value);
    glow.update(dt);
    for (const cb of tickCallbacks) cb(dt);
    atmosphere.update(dt, camera, { bright: 0.5 + 0.5 * Math.cos(getTimeOfDay() * Math.PI * 2), zone: playerZone });
    arrangeChunks();
    vfx.update(dt, camera);
    drawFrame(dt);
  }
  renderer.compile(scene, camera); // 숨어 있는 이펙트까지 미리 준비해서 첫 발에 멈칫하지 않게
  frame();

  return {
    THREE, scene, camera, renderer, player, blocks,
    BLOCK_TYPES,
    // 복셀 개편 API — 지형 조회·렌더 통계·자동 계단 오르기
    topY, hillAt, typeAt, setAutoStep,
    worldBounds: { r: WORLD_R, yMin: WORLD_Y_MIN, yMax: WORLD_Y_MAX },
    renderStats: () => ({ ...batch.stats(), particles: vfx.stats().live, chunks: chunkMeshes.filter(Boolean).length, quality: quality.now() }),
    setMove, jump, clearJump, rotateCamera, respawn,
    pickAt, raycastVoxel,
    // flush는 매 프레임 루프에서 일괄 수행 — 같은 프레임의 다중 변경을 청크당 한 번의 재메싱으로 합친다
    removeBlock: (key) => removeBlock(key),
    placeBlock: (key, type) => {
      const p = placeBlock(key, type) && parseKey(key);
      if (p) { const at = _at.set(p[0], p[1], p[2]); vfx.blockPlace(at, blockTint(type)); soundAt('place', at); }
      return !!p;
    },
    applyDiffs,
    dropBomb, explodeAt, showExplosion, setOnBombExploded: (cb) => { onBombExploded = cb; },
    shoot, shootFrom, aimSpot, setHeld, useHeld: hands.use, showLevelUp: () => whenSeen(() => vfx.levelUp(player.pos)), setOnProjectileHit: (cb) => { onProjectileHit = cb; },
    burst, markTreasuresOpened,
    setQuizBlocks, updateQuizBlockState, celebrateQuizBlock, nearestQuizBlock,
    nextQuiz, cycleQuizTarget, setClassStage,
    // 안전 모드·조준 시점·보상·접근성
    setSafe, setAimMode, setBulletBoost, getBulletBoost, setReducedMotion, setSensitivity,
    addRemote, updateRemote, removeRemote,
    setSpeedBoost: (ms) => { player.speedBoostUntil = performance.now() + ms; },
    // 신규 API — 맵/존
    zoneAt, getPlayerZone, onZoneChange,
    // 신규 API — 제트팩/설치/연출/꾸미기
    setJumpHeld, getJetFuel, addJetFuel,
    frontCell, launchFirework: (pos) => whenSeen(() => launchFirework(pos)), showEmote, setStyle, getTimeOfDay,
    // 신규 API — 전투(좀비/총/HP/방어력)
    // 성장·움직임·총 — 쓰는 법은 이름마다 달린 설명을 보면 된다
    setLevel, setRemoteLevel, getLevel: () => myLevel,
    roll, dash, refillStamina: () => moves.refill(),
    getMoves: () => { const ctx = moveCtx(); return { value: moves.stamina, max: moves.max, tired: moves.tired, state: moves.state, counter: moves.counterReady, canRoll: (ctx.grounded || player.coyote > 0) && !inWater, canDash: ctx.grounded || inWater || ctx.airDash }; },
    setGun, getGun: () => ({ gun: gunId, level: gunLevel, stats: gun }), canShoot, setFiring, lockInfo,
    useFirework, canFirework, friendFirework, getParty: () => party,
    bossInfo, smiteBoss,
    setGunLevel, getGunLevel, setArmor, getPlayerHp, getMaxHp, getArmor,
    getZombieCount: () => zombies.length,
    getZombies: () => zombies.map((z) => ({ x: z.position.x, y: z.position.y, z: z.position.z, level: z.userData.level, hp: z.userData.hp, maxHp: z.userData.maxHp, home: z.userData.home, aggro: z.userData.aggro, move: z.userData.move, mode: z.userData.mode || 'home' })),
    on, onTick,
    keyOf, parseKey,
    dispose: () => {
      running = false;
      removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored);
      scene.onBeforeRender = () => {}; boss.dispose(); atmosphere.dispose(); vfx.dispose(); batch.dispose(); renderer.dispose();
    },
  };
}
