// BlockQuest 3D 월드 엔진 — three.js 기반 복셀 샌드박스
// 커스텀 AABB 물리(중력/점프/이중점프/제트팩/수영/자동 계단 오르기), 블록 채굴·설치, 폭탄/발사체,
// 아이템, 퀴즈 블록, 맵/존 테마, 낮밤 사이클, NPC 동물, 포털, 원격 플레이어 렌더링을 담당한다.
// 그래픽: 평평한 색 블록(복셀) 스타일 — 지형은 청크 메시(보이는 면만), 모델은 도형별 인스턴스 배치.
import * as THREE from 'three';
import { createVoxelStore } from './terrain.js';
import { createModelBatch, createParticlePool } from './voxel-batch.js';
import * as VOX from './voxel.js';

// ---------- 상수 ----------
// color = 옆면(기본) 색, top/bottom = 윗면/아랫면 색, vary = 블록별 미세 명암(자연물만)
export const BLOCK_TYPES = {
  // 자연 지형 — 이제 캘 수 있다(땅속으로 파 내려가기)
  grass: { color: 0x96704e, top: 0x7db274, bottom: 0x96704e, breakable: true, vary: 0.035 },
  dirt: { color: 0x96704e, breakable: true, vary: 0.035 },
  stone: { color: 0xbdb39e, breakable: true, vary: 0.03 },
  plank: { color: 0xbe7747, breakable: true },
  brick: { color: 0x9f4030, breakable: true },
  wood: { color: 0x744627, top: 0xbe7747, breakable: true },
  leaf: { color: 0x4c9b3f, breakable: true, vary: 0.03 },
  crate: { color: 0xf6ac3e, top: 0xbe7747, breakable: true },
  // 장식/지형 블록
  sand: { color: 0xddae60, breakable: true, vary: 0.025 },
  snow: { color: 0xe9f7ff, breakable: true, vary: 0.012 },
  ice: { color: 0x83d3d9, breakable: true, slippery: true },
  glass: { color: 0x5597ac, breakable: true },
  gold: { color: 0xffcf59, breakable: true, sparkle: true },
  // ── 광물·암석 15종 (저마다 고유한 성격) ──
  granite:   { color: 0xc4977a, breakable: true, vary: 0.025 },   // 화강암 — 단단한 분홍빛 암석
  basalt:    { color: 0x5a5560, breakable: true, vary: 0.03 },    // 현무암 — 검은 화산암
  sandstone: { color: 0xf6d29a, breakable: true, vary: 0.02 },    // 사암 — 사막 지층
  marble:    { color: 0xfffaf0, breakable: true },                // 대리석 — 매끈한 흰 돌(성 재료)
  clay:      { color: 0xc7684f, breakable: true },                // 점토(테라코타)
  copper:    { color: 0xe08a3c, breakable: true, sparkle: true }, // 구리 광석
  coal:      { color: 0x2e3140, breakable: true },                // 석탄
  moss:      { color: 0x88756d, top: 0x609a43, breakable: true }, // 이끼돌
  diamond:   { color: 0x4fd8d6, breakable: true, sparkle: true }, // 다이아몬드
  emerald:   { color: 0x2fbf71, breakable: true, sparkle: true }, // 에메랄드
  ruby:      { color: 0xd8324a, breakable: true, sparkle: true }, // 루비
  amethyst:  { color: 0x9a5fd6, breakable: true, sparkle: true }, // 자수정
  crystal:   { color: 0x9fd4ff, breakable: true },                // 수정
  obsidian:  { color: 0x33264d, breakable: true },                // 흑요석
  tnt:       { color: 0xc64937, top: 0xffefcf, breakable: true, explosive: true }, // TNT 폭탄 — 부수거나 쏘면 폭발!
  // 기능 블록
  water: { color: 0x209fc1, breakable: false, swim: true }, // 충돌 없음
  lava: { color: 0xf0642a, breakable: false, hazard: true, unlit: true }, // 충돌 없음, 닿으면 리스폰 (스스로 빛난다)
  tramp: { color: 0x20344c, top: 0xf497a8, breakable: true, bouncy: true }, // 트램펄린
  fan: { color: 0xbdb39e, top: 0x79e1dd, breakable: true, updraft: true }, // 상승 기류
  // ── 복셀 개편으로 추가된 지형 블록 ──
  bedrock: { color: 0x454a5a, breakable: false, vary: 0.05 }, // 기반암 — 세계의 바닥·경계(캘 수 없다)
  frost: { color: 0xc8ddec, breakable: true, vary: 0.02 },   // 다져진 눈밭
  leafDark: { color: 0x207449, breakable: true, vary: 0.03 },  // 짙은 잎
  leafLight: { color: 0x8bc84d, breakable: true, vary: 0.03 }, // 밝은 잎
};

// 맵(테마) 정의 — 존 배치는 인덱스 0=중앙, 1=북, 2=동, 3=남, 4=서
// sky = 낮 하늘색(배경·안개 공용): 온대 #b6eaff / 건조 #ffdfae / 설원 #d0eaff
export const MAP_DEFS = {
  classic: { label: '초원 왕국',   sky: 0xb6eaff, zones: ['plaza','snowfield','desert','forest','volcano'] },
  desert:  { label: '사막 대탐험', sky: 0xffdfae, zones: ['desert','desert','plaza','desert','volcano'] },
  snow:    { label: '눈의 왕국',   sky: 0xd0eaff, zones: ['snowfield','snowfield','forest','snowfield','plaza'] },
  volcano: { label: '화산 모험',   sky: 0xffdfae, zones: ['volcano','volcano','plaza','desert','volcano'] },
  sky:     { label: '하늘 섬',     sky: 0xb6eaff, zones: ['plaza','forest','snowfield','desert','forest'] },
  ocean:   { label: '바다 마을',   sky: 0xb6eaff, zones: ['plaza','forest','desert','forest','snowfield'] },
};

// 꾸미기(모자/펫) 정의
export const HAT_DEFS = { cap:{color:0xc64937,label:'빨간 모자'}, crown:{color:0xffcf59,label:'황금 왕관'}, wizard:{color:0x6b4b99,label:'마법사 모자'}, leaf:{color:0x609a43,label:'새싹 모자'} };
export const PET_DEFS = { chick:{color:0xffcf59,label:'병아리'}, slime:{color:0x9abc45,label:'슬라임'}, ghost:{color:0xfffaf0,label:'유령'}, star:{color:0xf6ac3e,label:'별똥이'} };

const PLAYER = { HX: 0.3, HEIGHT: 1.8, SPEED: 6, JUMP_V: 10.5, GRAVITY: 28, MAX_FALL: 30 };
const WORLD_R = 72; // 아레나 반경 (블록)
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
  };
  return g;
}

function animateCharacter(g, moving, dt) {
  const u = g.userData;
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
  const map = MAP_DEFS[mapId];

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // 모델 재질에만 적용(지형·무광 재질은 toneMapped=false)
  renderer.toneMappingExposure = 0.9;
  const scene = new THREE.Scene();
  const dayColor = new THREE.Color(map.sky);
  const nightColor = new THREE.Color(0x0e1230);
  const bgColor = dayColor.clone();
  scene.background = bgColor; // 낮/밤 보간을 위해 매 프레임 색을 갱신한다
  scene.fog = new THREE.Fog(map.sky, 55, 130);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 260);

  // 따뜻한 해 + 하늘/땅 반구광 (그림자 맵 없음 — 그림자는 발밑 원반으로)
  // 기본 카메라는 +Z 쪽에서 플레이어를 바라본다 → 해 (-7,16,9)는 화면 왼쪽 위·앞쪽에서 비춘다
  const hemi = new THREE.HemisphereLight(0xfff4de, 0x738e88, HEMI_DAY);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe7c7, SUN_DAY);
  sun.position.set(-7, 16, 9);
  scene.add(sun);

  // 장식용 난수 — 게임 난수(rnd) 순서를 건드리지 않는 별도 생성기
  const decoRnd = mulberry32((classSeed ^ 0x5bd1e995) >>> 0);

  // 구름 (장식): 밝은 무광 상자 3개짜리 12송이 → 인스턴스 메시 1개
  const cloudDay = new THREE.Color(0xfaffff);
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xfaffff, toneMapped: false });
  const cloudMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), cloudMat, 36);
  {
    const m = new THREE.Matrix4();
    let n = 0;
    for (let i = 0; i < 12; i++) {
      const cx = (i * 23 % 128) - 64, cy = 31 + (i % 4) * 3, cz = ((i * 37) % 128) - 64;
      for (const bx of VOX.cloudBoxes(1 + (i % 3) * 0.3)) {
        m.makeScale(bx.w, bx.h, bx.d);
        m.setPosition(cx + bx.x, cy + bx.h / 2, cz);
        cloudMesh.setMatrixAt(n++, m);
      }
    }
    cloudMesh.computeBoundingSphere();
  }
  scene.add(cloudMesh);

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
  const store = createVoxelStore({ R: WORLD_R, yMin: WORLD_Y_MIN, yMax: WORLD_Y_MAX, chunk: 24, blockTypes: BLOCK_TYPES, seed: classSeed | 0 });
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

  function setBlock(x, y, z, type) { store.set(x, y, z, ID[type]); }

  // 모델 배치(도형별 인스턴스 메시) + 파티클 풀 — 렌더 직전에 인스턴스 행렬을 갱신한다
  const batch = createModelBatch(scene, { surfaceBelow, cullDistance: 140 });
  const particlePool = createParticlePool(scene, 640);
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
  const ZONE_FLOOR = { plaza: 'grass', snowfield: 'frost', desert: 'sand', forest: 'grass', volcano: 'basalt' };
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
  function skyHole(x, z) {
    const d = Math.hypot(x, z);
    if (d < 26 || Math.abs(x) > 66 || Math.abs(z) > 66) return false; // 중앙 광장/외곽 보호
    for (const c of ZONE_CENTERS) if (Math.hypot(x - c.x, z - c.z) < 11) return false; // 존 중심부 보호
    if (cellNoise(Math.floor(x / 4), Math.floor(z / 4)) >= 0.2) return false;
    // 4×4 타일 안에서 3×3만 뚫어 좁은 다리를 남긴다 (떠 있는 섬 느낌)
    return ((x % 4) + 4) % 4 !== 0 && ((z % 4) + 4) % 4 !== 0;
  }

  const crownPoints = []; // 왕관 지점 (중앙 타워 꼭대기 gold 좌표)
  const courseDefs = []; // 타임어택 코스 {start, goal} (plaza 점프코스)
  const clampW = (v) => Math.max(-WORLD_R + 2, Math.min(WORLD_R - 2, v));
  function zoneSpot(cx, cz, r) {
    return [clampW(cx + Math.floor(rnd() * (r * 2 + 1)) - r), clampW(cz + Math.floor(rnd() * (r * 2 + 1)) - r)];
  }
  const setIfEmpty = (x, y, z, type) => { if (store.get(x, y, z) === 0) setBlock(x, y, z, type); };
  // 나무: 기둥 + 계단식 수관(짙은 잎 → 잎 → 밝은 잎). leafType 'snow'는 눈 덮인 침엽수
  function genTree(tx, tz, h, leafType, base = 0) {
    for (let y = 1; y <= h; y++) setBlock(tx, base + y, tz, 'wood');
    const top = base + h;
    if (leafType === 'snow') {
      setBlock(tx, top + 1, tz, 'wood');
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        const m = Math.abs(dx) + Math.abs(dz);
        if (m === 0) continue;
        if (m <= 2) setIfEmpty(tx + dx, top, tz + dz, 'leafDark');
        if (m <= 1) setIfEmpty(tx + dx, top + 1, tz + dz, 'snow');
      }
      setBlock(tx, top + 2, tz, 'snow');
      return;
    }
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      const ax = Math.abs(dx), az = Math.abs(dz);
      if (ax === 0 && az === 0) continue;
      if (!(ax === 2 && az === 2)) setIfEmpty(tx + dx, top, tz + dz, 'leafDark');
      if (ax <= 1 && az <= 1) setIfEmpty(tx + dx, top + 1, tz + dz, leafType);
    }
    setBlock(tx, top + 1, tz, leafType);
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) setIfEmpty(tx + dx, top + 2, tz + dz, 'leafLight');
  }

  // 존별 구조물 생성 (모든 맵 공통 규칙, 존 중심 좌표 기준)
  function genZone(kind, cx, cz) {
    if (kind === 'plaza') {
      // 나무 7
      for (let i = 0; i < 7; i++) {
        const [tx, tz] = zoneSpot(cx, cz, 15);
        if (Math.abs(tx - cx) < 4 && Math.abs(tz - cz) < 4) continue; // 중앙 타워 자리 확보
        genTree(tx, tz, 3 + Math.floor(rnd() * 2), 'leaf');
      }
      // 벽돌 유적 4
      for (let i = 0; i < 4; i++) {
        const [bx, bz] = zoneSpot(cx, cz, 13);
        if (Math.abs(bx - cx) < 5 && Math.abs(bz - cz) < 5) continue;
        const w = 3 + Math.floor(rnd() * 2);
        for (let dx = 0; dx < w; dx++) for (let dy = 1; dy <= 2; dy++) {
          if (dx === Math.floor(w / 2) && dy === 1) continue; // 출입구
          setBlock(bx + dx, dy, bz, 'brick');
        }
      }
      // 나선 점프 코스 (타임어택 코스로 기록)
      let px = cx + 6, pz = cz + 6, py = 2;
      const pts = [];
      for (let i = 0; i < 9; i++) {
        setBlock(px, py, pz, 'plank');
        if (i % 2 === 1) setBlock(px + 1, py, pz, 'plank');
        pts.push({ x: px, y: py, z: pz });
        const ang = i * 0.8;
        px += Math.round(Math.cos(ang) * 3);
        pz += Math.round(Math.sin(ang) * 3);
        px = Math.max(cx - 16, Math.min(cx + 16, px));
        pz = Math.max(cz - 16, Math.min(cz + 16, pz));
        py += 1;
      }
      courseDefs.push({ start: pts[0], goal: pts[pts.length - 1] });
      // 중앙 타워: stone 기둥 높이 8 + 꼭대기 gold (왕관 지점)
      for (let y = 1; y <= 8; y++) setBlock(cx, y, cz, 'stone');
      setBlock(cx, 9, cz, 'gold');
      crownPoints.push({ x: cx, y: 9, z: cz });
    } else if (kind === 'snowfield') {
      // ice 패치 8~12곳 (3×3)
      const patches = 8 + Math.floor(rnd() * 5);
      for (let i = 0; i < patches; i++) {
        const [ix, iz] = zoneSpot(cx, cz, 14);
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) setBlock(ix + dx, 0, iz + dz, 'ice');
      }
      // 침엽수 (wood 기둥 + 눈 덮인 잎)
      for (let i = 0; i < 6; i++) {
        const [tx, tz] = zoneSpot(cx, cz, 15);
        genTree(tx, tz, 3 + Math.floor(rnd() * 2), 'snow');
      }
      // 눈사람 2 (snow 2단)
      for (let i = 0; i < 2; i++) {
        const [sx, sz] = zoneSpot(cx, cz, 12);
        setBlock(sx, 1, sz, 'snow'); setBlock(sx, 2, sz, 'snow');
      }
    } else if (kind === 'desert') {
      // 선인장 (leaf 기둥 2~3단) 6
      for (let i = 0; i < 6; i++) {
        const [dxp, dzp] = zoneSpot(cx, cz, 14);
        const h = 2 + Math.floor(rnd() * 2);
        for (let y = 1; y <= h; y++) setBlock(dxp, y, dzp, 'leaf');
      }
      // 피라미드 (사암 계단형, 한 변 7) 1
      const [pxp, pzp] = zoneSpot(cx, cz, 9);
      for (let lvl = 0; lvl < 4; lvl++) {
        const half = 3 - lvl;
        for (let dx = -half; dx <= half; dx++) for (let dz = -half; dz <= half; dz++) {
          setBlock(pxp + dx, lvl + 1, pzp + dz, lvl === 3 ? 'gold' : 'sandstone');
        }
      }
      // 오아시스 (water 3×3) 1 — 물 밑에 sand 바닥을 깔아 가슴 깊이로
      const [ox, oz] = zoneSpot(cx, cz, 12);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        setBlock(ox + dx, -1, oz + dz, 'sand');
        setBlock(ox + dx, 0, oz + dz, 'water');
      }
    } else if (kind === 'forest') {
      // 나무 밀도 3배
      for (let i = 0; i < 21; i++) {
        const [tx, tz] = zoneSpot(cx, cz, 16);
        genTree(tx, tz, 3 + Math.floor(rnd() * 2), 'leaf');
      }
      // 거대 나무 1 (높이 7, 넓은 계단식 수관)
      const [gx, gz] = zoneSpot(cx, cz, 9);
      for (let y = 1; y <= 7; y++) setBlock(gx, y, gz, 'wood');
      for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
        const ax = Math.abs(dx), az = Math.abs(dz);
        if (ax + az <= 4 && ax + az > 0 && Math.max(ax, az) <= 3) setIfEmpty(gx + dx, 7, gz + dz, 'leafDark');
        if (ax <= 2 && az <= 2 && !(ax === 2 && az === 2)) setIfEmpty(gx + dx, 8, gz + dz, 'leaf');
        if (ax <= 1 && az <= 1) setIfEmpty(gx + dx, 9, gz + dz, 'leafLight');
      }
      setBlock(gx, 10, gz, 'leafLight');
      // 통나무집 (wood 골조 + plank 지붕) 1
      const [hx, hz] = zoneSpot(cx, cz, 11);
      for (let dx = 0; dx < 5; dx++) for (let dz = 0; dz < 4; dz++) {
        const edge = dx === 0 || dx === 4 || dz === 0 || dz === 3;
        if (edge) {
          for (let dy = 1; dy <= 2; dy++) {
            if (dx === 2 && dz === 0) continue; // 출입구
            setBlock(hx + dx, dy, hz + dz, 'wood');
          }
        }
        setBlock(hx + dx, 3, hz + dz, 'plank'); // 지붕
      }
    } else if (kind === 'volcano') {
      // lava 웅덩이 3~5곳 (2×2)
      const pools = 3 + Math.floor(rnd() * 3);
      for (let i = 0; i < pools; i++) {
        const [lx, lz] = zoneSpot(cx, cz, 13);
        if (Math.abs(lx) < 5 && Math.abs(lz) < 5) continue; // 스폰 지점 보호
        for (let dx = 0; dx < 2; dx++) for (let dz = 0; dz < 2; dz++) setBlock(lx + dx, 0, lz + dz, 'lava');
      }
      // stone 기둥 4
      for (let i = 0; i < 4; i++) {
        const [sx, sz] = zoneSpot(cx, cz, 13);
        const h = 2 + Math.floor(rnd() * 3);
        for (let y = 1; y <= h; y++) setBlock(sx, y, sz, 'stone');
      }
      // gold 광맥 (2×1) 4
      for (let i = 0; i < 4; i++) {
        const [gx, gz] = zoneSpot(cx, cz, 13);
        setBlock(gx, 1, gz, 'gold'); setBlock(gx + 1, 1, gz, 'gold');
      }
    }
    // 존마다 아이템 상자
    for (let i = 0; i < 3; i++) {
      const [cxx, czz] = zoneSpot(cx, cz, 14);
      if (store.get(cxx, 1, czz) === 0) setBlock(cxx, 1, czz, 'crate');
    }
  }

  // ---------- 대형 랜드마크 (맵을 매우 복잡하게: 성 · 신전 · 미로 · 광맥 · 다리) ----------
  const inBounds = (x, z) => Math.abs(x) < WORLD_R - 1 && Math.abs(z) < WORLD_R - 1;
  function put(x, y, z, type) { if (inBounds(x, z) && y >= 1) setBlock(x, y, z, type); }
  // 벽/기둥 상자 (속을 비우면 hollow=true)
  function box(x0, y0, z0, x1, y1, z1, type, hollow) {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      if (hollow && x > x0 && x < x1 && z > z0 && z < z1 && y > y0 && y < y1) continue;
      put(x, y, z, type);
    }
  }
  // 사각 성탑: 3×3 벽 + 크레넬레이션 + 창(glass) + 꼭대기 장식
  function keepTower(cx, cz, h, wallType, capType) {
    for (let y = 1; y <= h; y++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (Math.abs(dx) === 1 || Math.abs(dz) === 1) put(cx + dx, y, cz + dz, (y % 3 === 0 && (dx === 0 || dz === 0)) ? 'glass' : wallType);
    }
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if ((Math.abs(dx) === 1 || Math.abs(dz) === 1) && (dx + dz + 2) % 2 === 0) put(cx + dx, h + 1, cz + dz, wallType);
    }
    if (capType) put(cx, h + 1, cz, capType);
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
        if (Math.abs(w) === 1 && i % 3 === 0) put(bx, y + 1, bz, 'brick'); // 난간 기둥
      }
    }
  }

  const RC = 12; // 중앙 성벽 반경
  function genLandmarks() {
    const C = ZONE_CENTERS;
    // ── 1) 중앙 대성(Grand Castle): 성벽 링 + 4모서리 탑 + 사방 성문 ──
    for (let x = -RC; x <= RC; x++) for (let z = -RC; z <= RC; z++) {
      const edge = Math.abs(x) === RC || Math.abs(z) === RC;
      if (!edge) continue;
      // 사방 성문(중앙 3칸)은 비워 통행
      if ((Math.abs(x) <= 1 && Math.abs(z) === RC) || (Math.abs(z) <= 1 && Math.abs(x) === RC)) continue;
      for (let y = 1; y <= 5; y++) put(x, y, z, y >= 4 ? 'marble' : 'brick');
      if ((x + z) % 2 === 0) put(x, 6, z, 'marble'); // 크레넬레이션
    }
    keepTower(-RC, -RC, 10, 'marble', 'gold');
    keepTower(RC, -RC, 10, 'marble', 'gold');
    keepTower(-RC, RC, 10, 'marble', 'gold');
    keepTower(RC, RC, 10, 'marble', 'gold');
    // 성문 아치 위 다이아 장식
    put(0, 6, RC, 'diamond'); put(0, 6, -RC, 'diamond'); put(RC, 6, 0, 'diamond'); put(-RC, 6, 0, 'diamond');
    // ── 2) 사방 존을 잇는 공중 다리 (중앙 성문 → 각 존 중심) ──
    skyBridge(0, -RC - 1, C[1].x, C[1].z + 10, 3, 'plank');
    skyBridge(RC + 1, 0, C[2].x - 10, C[2].z, 3, 'plank');
    skyBridge(0, RC + 1, C[3].x, C[3].z - 10, 3, 'plank');
    skyBridge(-RC - 1, 0, C[4].x + 10, C[4].z, 3, 'plank');

    // ── 3) 북: 얼음·수정 궁전 ──
    {
      const cx = C[1].x, cz = C[1].z;
      box(cx - 6, 1, cz - 6, cx + 6, 5, cz + 6, 'ice', true); // 얼음 성벽(속 빔)
      for (let dx = -6; dx <= 6; dx += 12) for (let dz = -6; dz <= 6; dz += 12) keepTower(cx + dx, cz + dz, 9, 'marble', 'crystal');
      put(cx, 1, cz, 'crystal'); box(cx - 1, 1, cz - 1, cx + 1, 8, cz + 1, 'crystal'); // 중앙 수정 첨탑
      put(cx, 9, cz, 'diamond');
      for (let i = 0; i < 10; i++) { const [sx, sz] = zoneSpot(cx, cz, 15); oreVein(sx, sz, i % 2 ? 'diamond' : 'crystal', 3); }
    }
    // ── 4) 동: 사암 지구라트 + 미로 ──
    {
      const cx = C[2].x, cz = C[2].z;
      for (let lvl = 0; lvl < 6; lvl++) { // 6단 계단식 지구라트(속 빔)
        const half = 7 - lvl;
        box(cx - half, lvl + 1, cz - half, cx + half, lvl + 1, cz + half, lvl === 5 ? 'gold' : 'sandstone', lvl < 5);
      }
      // 사암 미로 (격자 벽, 결정적 구멍)
      const mx = cx - 4, mz = cz + 12;
      for (let x = 0; x < 14; x++) for (let z = 0; z < 14; z++) {
        if ((x % 2 === 0 || z % 2 === 0) && rnd() < 0.72) { put(mx + x, 1, mz + z, 'granite'); put(mx + x, 2, mz + z, 'moss'); }
      }
      for (let i = 0; i < 8; i++) { const [sx, sz] = zoneSpot(cx, cz, 16); oreVein(sx, sz, i % 3 === 0 ? 'ruby' : i % 3 === 1 ? 'gold' : 'copper', 3); }
    }
    // ── 5) 남: 트리하우스 마을 + 공중 다리 ──
    {
      const cx = C[3].x, cz = C[3].z;
      const posts = [[cx - 8, cz - 6], [cx + 7, cz - 5], [cx + 6, cz + 7], [cx - 7, cz + 6], [cx, cz]];
      for (const [px, pz] of posts) {
        for (let y = 1; y <= 7; y++) put(px, y, pz, 'wood');
        box(px - 2, 8, pz - 2, px + 2, 8, pz + 2, 'plank'); // 나무집 바닥
        box(px - 2, 9, pz - 2, px + 2, 10, pz + 2, 'wood', true); // 벽
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) put(px + dx, 11, pz + dz, (dx + dz) % 2 ? 'leaf' : 'leafDark'); // 지붕
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) put(px + dx, 12, pz + dz, 'leafLight');
      }
      for (let i = 0; i < posts.length - 1; i++) skyBridge(posts[i][0], posts[i][1], posts[i + 1][0], posts[i + 1][1], 8, 'plank');
      for (let i = 0; i < 8; i++) { const [sx, sz] = zoneSpot(cx, cz, 16); oreVein(sx, sz, i % 2 ? 'emerald' : 'moss', 3); }
    }
    // ── 6) 서: 흑요석 요새 + TNT 보관소 ──
    {
      const cx = C[4].x, cz = C[4].z;
      box(cx - 7, 1, cz - 7, cx + 7, 6, cz + 7, 'basalt', true); // 현무암 성벽
      for (let dx = -7; dx <= 7; dx += 14) for (let dz = -7; dz <= 7; dz += 14) keepTower(cx + dx, cz + dz, 11, 'obsidian', 'ruby');
      box(cx - 2, 1, cz - 2, cx + 2, 7, cz + 2, 'obsidian', true); // 중앙 흑요석 아성
      put(cx, 8, cz, 'diamond');
      // 용암 해자 (요새 앞) — 바닥 한 줄을 용암으로 (floor 교체)
      for (let x = cx - 8; x <= cx + 8; x++) if (inBounds(x, cz - 9)) setBlock(x, 0, cz - 9, 'lava');
      // TNT 보관소 — 요새 안뜰의 폭탄 더미 (쏘거나 부수면 연쇄 폭발!)
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { put(cx + dx, 1, cz + dz + 4, 'tnt'); put(cx + dx, 2, cz + dz + 4, 'tnt'); }
      for (let i = 0; i < 8; i++) { const [sx, sz] = zoneSpot(cx, cz, 16); oreVein(sx, sz, i % 3 === 0 ? 'diamond' : i % 3 === 1 ? 'ruby' : 'coal', 3); }
    }
  }
  // ── 7) 맵 전역에 흩뿌린 광맥·바위 (탐험·채굴 재미) — 언덕이 생긴 뒤 지면 위에 올린다 ──
  function genScatter() {
    const veinTypes = ['coal', 'copper', 'granite', 'basalt', 'diamond', 'emerald', 'ruby', 'amethyst', 'clay', 'moss'];
    for (let i = 0; i < 70; i++) {
      const ang = rnd() * Math.PI * 2, rad = 22 + rnd() * (WORLD_R - 28);
      const vx = clampW(Math.round(Math.cos(ang) * rad)), vz = clampW(Math.round(Math.sin(ang) * rad));
      if (Math.hypot(vx, vz) < RC + 3) continue; // 중앙 성 안뜰은 비움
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
    const centerFlat = mapId === 'ocean' ? 28 : 22;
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
        if (pick < 0.8) genTree(x, z, 3 + Math.floor(size * 3), 'leaf', base);
        else { setBlock(x, base + 1, z, 'moss'); if (size > 0.5) setIfEmpty(x + 1, hillAt(x + 1, z) + 1, z, 'stone'); }
      } else if (kind === 'snowfield') {
        if (pick < 0.7) genTree(x, z, 3 + Math.floor(size * 2), 'snow', base);
        else { setBlock(x, base + 1, z, 'snow'); if (size > 0.4) setBlock(x, base + 2, z, 'ice'); }
      } else if (kind === 'desert') {
        if (pick < 0.65) { const h = 2 + Math.floor(size * 3); for (let y = 1; y <= h; y++) setBlock(x, base + y, z, 'leaf'); if (h >= 3) setIfEmpty(x + 1, base + 2, z, 'leaf'); }
        else { setBlock(x, base + 1, z, 'sandstone'); if (size > 0.5) setBlock(x, base + 2, z, 'clay'); }
      } else {
        const h = 1 + Math.floor(size * 4);
        for (let y = 1; y <= h; y++) setBlock(x, base + y, z, y === h && pick < 0.3 ? 'coal' : pick < 0.6 ? 'basalt' : 'obsidian');
      }
    }
  }

  function generateWorld() {
    // 지층: 지표(y=0) → 흙 2층 → 광물이 박힌 암반 3층 → 기반암(y=-6). 외곽 기둥은 전부 기반암(벽 포함)
    for (let x = -WORLD_R; x <= WORLD_R; x++) {
      for (let z = -WORLD_R; z <= WORLD_R; z++) {
        if (Math.abs(x) === WORLD_R || Math.abs(z) === WORLD_R) {
          for (let y = WORLD_Y_MIN; y <= 2; y++) setBlock(x, y, z, 'bedrock'); // 외곽 벽
          continue;
        }
        if (mapId === 'sky' && skyHole(x, z)) continue; // 하늘 섬 특수: 구멍 (바닥 없음)
        const kind = zoneAt(x, z);
        const soil = ZONE_SOIL[kind] || ZONE_SOIL.plaza;
        const d = Math.hypot(x, z);
        setBlock(x, WORLD_Y_MIN, z, 'bedrock');
        for (let y = WORLD_Y_MIN + 1; y <= -3; y++) setBlock(x, y, z, deepBlock(x, y, z, kind));
        if (mapId === 'ocean' && d > 20 && d <= 26) {
          // 바다 마을 특수: 존 경계 링을 water로 (밑에 sand 바닥)
          setBlock(x, -2, z, 'sandstone');
          setBlock(x, -1, z, 'sand');
          setBlock(x, 0, z, 'water');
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
    // 구조물을 피해 언덕을 올리고, 그 위에 광맥·자연물을 얹는다
    const dist = genHills();
    genScatter();
    genNature(dist);
    // 시작 지점(0, 2) 주변은 물·용암 없이 맨바닥 — 태어나자마자 웅덩이에 빠지지 않게
    const spawnFloor = ZONE_FLOOR[zoneAt(0, 2)] || 'grass';
    for (let x = -1; x <= 1; x++) for (let z = 1; z <= 3; z++) {
      const t = typeAt(x, 0, z);
      if (t === 'water' || t === 'lava') setBlock(x, 0, z, spawnFloor);
    }
  }
  generateWorld();

  // 해당 칸의 가장 높은 블록 y (오브젝트 배치/텔레포트용)
  function topY(x, z) { return store.topY(x, z, 0); }

  // ---------- 지형 렌더링: 청크 메시 (보이는 면만, 정점색) ----------
  // 빛 받는 지형 재질: 톤매핑 밖의 램버트 — 바탕색 #e0e8f5가 따뜻한 조명을 상쇄해 햇빛 받는 윗면이 선언한 색으로 보인다
  const terrainMat = new THREE.MeshLambertMaterial({ color: 0xe0e8f5, vertexColors: true, toneMapped: false });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, toneMapped: false }); // 용암(스스로 빛남)
  const chunkMeshes = new Array(store.chunkCount).fill(null);
  function rebuildChunk(ci) {
    const data = store.meshChunk(ci);
    const slot = chunkMeshes[ci] || (chunkMeshes[ci] = { lit: null, unlit: null });
    for (const kind of ['lit', 'unlit']) {
      const d = data[kind];
      let m = slot[kind];
      if (!d) {
        if (m) { scene.remove(m); m.geometry.dispose(); slot[kind] = null; }
        continue;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(d.color, 3));
      geo.setIndex(new THREE.BufferAttribute(d.index, 1));
      geo.computeBoundingSphere();
      if (m) { m.geometry.dispose(); m.geometry = geo; }
      else {
        m = new THREE.Mesh(geo, kind === 'lit' ? terrainMat : glowMat);
        m.matrixAutoUpdate = false;
        m.name = 'terrain-chunk';
        scene.add(m);
        slot[kind] = m;
      }
    }
  }
  function flushDirty() {
    if (!store.dirty.size) return;
    for (const ci of store.dirty) rebuildChunk(ci);
    store.dirty.clear();
  }
  store.markAllDirty();
  flushDirty();

  // ---------- 월드 조작 ----------
  const listeners = {
    blockBroken: [], itemPickup: [], quizTouch: [],
    treasureOpen: [], meteor: [], animalTouch: [],
    courseStart: [], courseEnd: [], crowned: [],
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
    if (!silent) burst(new THREE.Vector3(p[0], p[1], p[2]), blockTint(type), 14);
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
    pos: new THREE.Vector3(0, 3, 2),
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
  };
  const mesh = buildCharacter(batch, avatarKey, playerName);
  scene.add(mesh);

  // 총 업그레이드 단계 (1~5). 단계가 높을수록 발사체 위력이 세다.
  let gunLevel = 1;
  const GUN_DAMAGE = [0, 12, 18, 26, 36, 50]; // index = gunLevel
  function setGunLevel(lv) { gunLevel = Math.max(1, Math.min(5, lv | 0)); }
  function getGunLevel() { return gunLevel; }
  function gunDamage() { return GUN_DAMAGE[gunLevel] || 12; }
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

  // 시작 시점: 카메라가 +Z(남쪽)에서 중앙 탑을 바라본다 — 스폰 지점 바로 뒤의 탑에 카메라가 막히지 않게
  const cam = { yaw: 0, pitch: 0.42, dist: 7.5 };
  function rotateCamera(dx, dy) {
    cam.yaw -= dx * 0.005;
    // 아래로는 72°, 위로는 54°까지 — 위를 올려다보면 카메라가 땅에 닿아 가까워지다가 1인칭이 된다
    cam.pitch = Math.max(-0.95, Math.min(1.25, cam.pitch + dy * 0.005));
  }

  // 자동 계단 오르기 (기본 켬)
  const STEP_UP_V = 8.4;
  let autoStep = true;
  function setAutoStep(on) { autoStep = !!on; }

  function respawn() {
    player.pos.set(0, 3, 2);
    player.vel.set(0, 0, 0);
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
    const swimming = !!(bodyDef && bodyDef.swim);

    // 용암: 발/몸 셀이 hazard면 리스폰
    if ((bodyDef && bodyDef.hazard) || (footDef && footDef.hazard)) {
      burst(player.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 0xf0642a, 22);
      if (window.BQ) BQ.sound('wrong');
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
      player.yaw = Math.atan2(dx, dz);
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
        burst(player.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), 0xfffaf0, 10, 0.12);
        if (window.BQ) BQ.sound('click');
      }
    }

    // 제트팩: 점프 버튼을 누르고 있고 연료가 있으면 상승 (지상에서는 소모 없음, 소리 없이 화염 파티클만)
    if (!swimming && jumpHeld && jetFuel > 0 && !player.grounded) {
      player.vel.y = Math.min(player.vel.y + 55 * dt, 7.5);
      jetFuel = Math.max(0, jetFuel - dt);
      if (Math.random() < 0.8) burst(player.pos.clone().add(new THREE.Vector3(0, 0.1, 0)), 0xf6ac3e, 1, 0.12);
    }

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
    // 접지 판정 (아래로 살짝 밀어보기)
    player.grounded = aabbSolid(player.pos.x, player.pos.y - 0.05, player.pos.z) && player.vel.y <= 0;
    if (wantStep && player.grounded && autoStep && !aabbSolid(player.pos.x, player.pos.y + 1.02, player.pos.z)) {
      player.vel.y = STEP_UP_V; // 한 칸(1.26블록)만 넘는 작은 점프 — 이중 점프 1회는 남겨 둔다
      player.grounded = false;
      player.jumpsUsed = 1;
      player.coyote = 0;
    }
    if (player.grounded) {
      player.jumpsUsed = 0;
      player.coyote = 0.12;
    } else {
      player.coyote = Math.max(0, player.coyote - dt);
    }

    // 트램펄린: 발밑 블록이 bouncy면 크게 튀어오른다
    if (player.grounded) {
      const bDef = BLOCK_TYPES[typeAt(Math.round(player.pos.x), Math.round(player.pos.y) - 1, Math.round(player.pos.z))];
      if (bDef && bDef.bouncy) {
        player.vel.y = 18;
        player.grounded = false;
        player.coyote = 0;
        if (window.BQ) BQ.sound('bounce');
        burst(player.pos.clone(), 0xf497a8, 12, 0.4);
      }
    }

    if (player.pos.y < -25) respawn();

    mesh.position.copy(player.pos);
    mesh.rotation.y = player.yaw;
    animateCharacter(mesh, player.moving, dt);

    // 부츠 파티클
    if (now < player.speedBoostUntil && player.moving && Math.random() < 0.5) {
      burst(player.pos.clone().add(new THREE.Vector3(0, 0.15, 0)), 0x9abc45, 1, 0.08);
    }
  }

  const NEAR_IN = 2.2, NEAR_OUT = 2.7; // 1인칭 전환 거리(들어갈 때/나올 때 — 경계에서 깜빡이지 않게 차이를 둔다)
  let nearView = false;
  function updateCamera(dt) {
    const target = player.pos.clone().add(new THREE.Vector3(0, 1.5, 0));
    const dir = new THREE.Vector3(
      Math.sin(cam.yaw) * Math.cos(cam.pitch),
      Math.sin(cam.pitch),
      Math.cos(cam.yaw) * Math.cos(cam.pitch)
    );
    // 카메라가 지형에 파묻히지 않도록 DDA로 거리 클램프 (장애물보다 멀어지면 안 된다)
    let dist = cam.dist;
    const hit = raycastVoxel(target, dir, cam.dist);
    if (hit) dist = Math.max(0.4, Math.min(cam.dist, hit.dist - 0.45));
    // 좁은 곳(굴·수직 갱도·벽에 등을 댄 자리)에서는 카메라가 캐릭터 머리 속으로 밀려 들어간다.
    // 그때는 1인칭으로 바꿔 캐릭터를 숨기고 눈높이에서 정면을 본다 — 굴을 파 들어갈 때 앞이 보인다.
    const wantNear = dist < (nearView ? NEAR_OUT : NEAR_IN);
    if (wantNear !== nearView) { nearView = wantNear; mesh.visible = !nearView; }
    if (nearView) {
      camera.position.copy(target);
      camera.lookAt(target.x - dir.x, target.y - dir.y, target.z - dir.z);
    } else {
      camera.position.copy(target).addScaledVector(dir, dist);
      camera.lookAt(target);
    }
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
    for (let i = 0; i < 64; i++) {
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
    const hit = raycastVoxel(rc.ray.origin, rc.ray.direction, maxDist + cam.dist);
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

  // ---------- 파티클 (인스턴스 풀 1개) ----------
  function burst(pos, color, count = 14, size = 1) {
    for (let i = 0; i < count; i++) {
      const s = 0.14 * (size === 1 ? 0.7 + Math.random() * 0.9 : size * 6);
      particlePool.spawn(pos.x, pos.y, pos.z,
        (Math.random() - 0.5) * 6, Math.random() * 6 + 2, (Math.random() - 0.5) * 6,
        color, 0.7 + Math.random() * 0.4, s, 18);
    }
  }
  function updateParticles(dt) { particlePool.update(dt); }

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
  function explodeAt(pos, { radius = 2.6, remote, depth = 0 } = {}) {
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
    damageZombiesInRadius(pos, radius + 0.6, 160);
    // 연출
    burst(pos, 0xf6ac3e, 30);
    burst(pos, 0x88756d, 20);
    burst(pos, 0xffcf59, 16);
    shake = 0.5;
    if (window.BQ) BQ.sound('explosion');
    // 플레이어 넉백 — 밀린 위치가 블록 속이면 밀지 않는다 (벽 끼임 방지)
    if (!remote) {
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
  const projectiles = [];
  // 불꽃 총알: 밝은 주황 코어(강화) + 꼬리 불꽃 파티클
  const projGeo = new THREE.BoxGeometry(0.22, 0.22, 0.62); // 길쭉한 블록 볼트 (진행 방향 = Z)
  const projMat = new THREE.MeshBasicMaterial({ color: 0xf6ac3e, toneMapped: false });
  const PROJ_SPEED = 140; // 근접 히트스캔급 속도 (기존 26 → 5배 이상 빠르게, 정면 직선 관통)
  const PROJ_LIFE = 4.2;  // 사정거리 ≈ PROJ_SPEED×LIFE ≈ 580칸 (기존 대비 10배 이상 — 맵 끝까지 관통)
  function shootFrom(origin, dir, { remote } = {}) {
    const p = new THREE.Mesh(projGeo, projMat);
    p.position.copy(origin);
    p.userData = { dir: dir.clone().normalize(), life: PROJ_LIFE, remote };
    p.lookAt(origin.clone().add(p.userData.dir));
    projectiles.push(p);
    scene.add(p);
    if (window.BQ) BQ.sound('shoot');
  }
  // 플레이어 시점 사격 — 캐릭터 정면(크로스헤어) 방향으로 가슴 높이에서 직선 발사
  function shoot() {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    dir.normalize();
    // 총구를 캐릭터 정면 중앙(가슴 높이)에 두고 총알이 몸을 통과하지 않도록 살짝 앞에서 출발
    const origin = player.pos.clone().add(new THREE.Vector3(0, 1.4, 0)).addScaledVector(dir, 0.9);
    shootFrom(origin, dir);
    return { origin, dir };
  }
  let onProjectileHit = null;
  function updateProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.userData.life -= dt;
      if (p.userData.life <= 0) { scene.remove(p); projectiles.splice(i, 1); continue; }
      // 초고속 총알이 벽을 관통(터널링)하지 않도록 한 프레임 이동을 여러 스텝으로 잘게 나눠 검사
      const move = PROJ_SPEED * dt;
      const steps = Math.max(1, Math.ceil(move / 1.5));
      let consumed = false;
      for (let s = 0; s < steps && !consumed; s++) {
        const seg = move / steps;
        const hit = raycastVoxel(p.position, p.userData.dir, seg);
        // 좀비 명중 (내 발사체만 피해 — 블록보다 가까우면 좀비 우선)
        if (!p.userData.remote) {
          const zHit = zombieHitByRay(p.position, p.userData.dir, seg);
          if (zHit && (!hit || zHit.t < hit.dist)) {
            burst(zHit.z.position.clone().add(new THREE.Vector3(0, 1, 0)), 0xf6ac3e, 10, 0.6);
            damageZombie(zHit.z, gunDamage(), false);
            scene.remove(p); projectiles.splice(i, 1); consumed = true; break;
          }
        }
        if (hit) {
          if (BLOCK_TYPES[hit.type].explosive) {
            // TNT 명중 → 대폭발 (인접 파괴 + 연쇄), 서버 동기화는 폭탄 경로 재사용
            removeBlock(hit.key, { silent: true });
            const center = new THREE.Vector3(hit.pos.x, hit.pos.y, hit.pos.z);
            const destroyed = explodeAt(center, { radius: 4.6, remote: p.userData.remote });
            destroyed.push({ key: hit.key, type: 'tnt' });
            if (!p.userData.remote && onBombExploded) onBombExploded(center, destroyed);
          } else {
            burst(new THREE.Vector3(hit.pos.x, hit.pos.y, hit.pos.z), 0xf6ac3e, 8, 0.6);
            // 총알은 건물·상자처럼 땅 위에 놓인 블록만 부순다 — 자연 지형(언덕 높이 이하의 땅)은 뚫지 못한다
            const terrain = hit.pos.y <= hillAt(hit.pos.x, hit.pos.z);
            if (!p.userData.remote && !terrain && BLOCK_TYPES[hit.type].breakable && onProjectileHit) onProjectileHit(hit);
          }
          scene.remove(p); projectiles.splice(i, 1); consumed = true; break;
        }
        p.position.addScaledVector(p.userData.dir, seg);
      }
      if (consumed) continue;
      // 불꽃 꼬리 (프레임마다 작은 불꽃 파티클) + 코어 깜빡임
      if (Math.random() < 0.85) burst(p.position, Math.random() < 0.5 ? 0xf6ac3e : 0xffcf59, 1, 0.34);
      p.scale.setScalar(0.85 + Math.random() * 0.35);
    }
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
      const x = Math.floor(irnd() * 133 - 66), z = Math.floor(irnd() * 133 - 66);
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
        burst(it.position, 0xfffaf0, 10, 0.5);
        if (window.BQ) BQ.sound('pickup');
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
  function openTreasure(g) {
    g.userData.opened = true;
    g.userData.lid.rotation.x = -1.0; // 뚜껑 열림 연출 (뒤쪽 경첩 기준)
    burst(g.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xffcf59, 26);
    burst(g.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xfffaf0, 12, 0.5);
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
  const _beaconM = new THREE.Matrix4();
  function refreshBeacons() {
    let n = 0;
    for (const g of quizGroup.children) {
      if (n >= BEACON_MAX) break;
      if (g.userData.state !== 'pending') continue; // 푼 문항은 빛기둥을 끈다
      _beaconM.makeTranslation(g.position.x, g.userData.baseY + BEACON_H / 2, g.position.z);
      beaconMesh.setMatrixAt(n++, _beaconM);
    }
    beaconMesh.count = n;
    beaconMesh.instanceMatrix.needsUpdate = true;
  }
  let quizId_ = 'none';
  // 맵 전역에서 걸어서 닿을 수 있는(낮은) 지상 한 칸을 "순수 함수"로 고른다 (씨앗만으로 결정 →
  // 폴링 재빌드 때도 같은 위치, 학생마다·문항마다 다른 곳). 용암/물/허공/고지대는 회피.
  function pickQuizSpot(rndFn) {
    for (let tries = 0; tries < 80; tries++) {
      const ang = rndFn() * Math.PI * 2;
      const radius = 12 + rndFn() * (WORLD_R - 20); // 중앙 성 밖 ~ 외곽까지 넓게 흩뿌림
      const x = clampW(Math.round(Math.cos(ang) * radius));
      const z = clampW(Math.round(Math.sin(ang) * radius));
      const gy = topY(x, z);
      if (gy > hillAt(x, z) + 2) continue;               // 탑/다리/나무 위 등 고지대 제외 (걸어서 도달 가능하게)
      const surf = typeAt(x, gy, z);
      if (!surf) continue;                               // 허공(하늘섬 구멍)
      const d = BLOCK_TYPES[surf];
      if (!d || d.hazard || d.swim) continue;            // 용암/물 위 금지
      return { x, z, y: gy };
    }
    const fx = clampW(Math.round(rndFn() * 40 - 20)), fz = clampW(Math.round(rndFn() * 40 - 20));
    return { x: fx, z: fz, y: Math.min(hillAt(fx, fz) + 2, topY(fx, fz)) };
  }
  // 문항 위치: 아직 안 푼 문항과 "이미 푼 문항"의 씨앗을 달리해 서로 다른 장소에 생성 (풀면 딴 곳으로!)
  function quizSpotFor(quizId, index, state) {
    const salt = (state === 'correct' || state === 'wrong') ? 'solved' : 'pending';
    return pickQuizSpot(mulberry32(hashStr(quizId + ':' + index + ':' + salt)));
  }
  const quizLabel = (index, state) => (state === 'correct' ? `${index + 1}번 ✓` : state === 'wrong' ? `${index + 1}번 ✗` : `${index + 1}번 ❓`);
  function setQuizBlocks(quizId, count, states) {
    for (const child of [...quizGroup.children]) disposeObject(child);
    quizGroup.clear();
    quizId_ = quizId;
    if (count) {
      for (let i = 0; i < count; i++) {
        const st = (states && states[i]) || 'pending';
        const spot = quizSpotFor(quizId, i, st);
        const g = new THREE.Group();
        const inst = batch.add(VOX.buildQuizBlock(st), { scale: QUIZ_SCALE });
        const mark = makeTextSprite(quizLabel(i, st), { size: 26, bg: 'rgba(0,0,0,0.55)' });
        mark.position.y = 1.2;
        g.add(inst.node, makeHitBox(1.2, 1.2, 1.2), mark);
        g.position.set(spot.x, spot.y + 0.8, spot.z);
        g.userData = { quizIndex: i, inst, mark, state: st, baseY: spot.y + 0.8, t: (i * 1.7) % 6 };
        quizGroup.add(g);
      }
    }
    refreshBeacons();
  }
  function updateQuizBlockState(index, state) {
    const g = quizGroup.children.find((c) => c.userData.quizIndex === index);
    if (!g) return;
    const prev = g.userData.state;
    g.userData.state = state;
    if (prev !== state) {
      // 상태 색이 다른 모델로 교체 (대기 = 호박색, 정답 = 초록, 오답 = 회갈색)
      batch.remove(g.userData.inst);
      g.userData.inst = batch.add(VOX.buildQuizBlock(state), { scale: QUIZ_SCALE });
      g.add(g.userData.inst.node);
      const old = g.userData.mark;
      const mark = makeTextSprite(quizLabel(index, state), { size: 26, bg: 'rgba(0,0,0,0.55)' });
      mark.position.copy(old.position);
      g.remove(old);
      disposeObject(old);
      g.add(mark);
      g.userData.mark = mark;
    }
    if (state === 'correct') burst(g.position, 0x9abc45, 24);
    // 방금 푼(정답/오답) 문항은 즉시 다른 장소로 이동 — 재빌드(폴링) 때와 같은 결정적 위치로
    if (prev === 'pending' && (state === 'correct' || state === 'wrong')) {
      burst(g.position.clone(), 0xffcf59, 14); // 사라지는 연출
      const spot = quizSpotFor(quizId_, index, state); // state가 correct/wrong → 'solved' 위치 (재빌드와 동일)
      g.position.set(spot.x, spot.y + 0.8, spot.z);
      g.userData.baseY = spot.y + 0.8;
      burst(g.position.clone().add(new THREE.Vector3(0, 0.6, 0)), 0x83d3d9, 14); // 등장 연출
    }
    refreshBeacons();
  }
  function celebrateQuizBlock(index) {
    const g = quizGroup.children.find((c) => c.userData.quizIndex === index);
    if (g) { burst(g.position, 0xffcf59, 30); burst(g.position, 0x9abc45, 20); }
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
  function updateQuizBlocks(dt) {
    for (const g of quizGroup.children) {
      g.userData.t += dt;
      g.rotation.y += dt * (g.userData.state === 'pending' ? 1.2 : 0.2);
      g.position.y = g.userData.baseY + Math.sin(g.userData.t * 1.8) * 0.16;
    }
  }

  // ---------- 원격 플레이어 ----------
  const remotes = new Map(); // id → {mesh, target:{pos,yaw}, anim}
  function addRemote(id, { name, avatar }) {
    if (remotes.has(id)) removeRemote(id);
    const m = buildCharacter(batch, avatar || 'steve', name || '친구');
    m.position.set(0, 1, 0);
    scene.add(m);
    remotes.set(id, { mesh: m, target: { pos: new THREE.Vector3(0, 1, 0), yaw: 0 }, anim: 'idle' });
  }
  function updateRemote(id, { x, y, z, yaw, anim }) {
    const r = remotes.get(id);
    if (!r) return;
    r.target.pos.set(x, y, z);
    r.target.yaw = yaw;
    r.anim = anim;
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
      r.mesh.position.lerp(r.target.pos, Math.min(1, dt * 10));
      let dy = r.target.yaw - r.mesh.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      r.mesh.rotation.y += dy * Math.min(1, dt * 10);
      animateCharacter(r.mesh, r.anim === 'walk', dt);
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
      u.petInst.node.position.set(-0.7, 1.2, -0.4); // 왼쪽 어깨 뒤에서 둥둥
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
    s.position.y = 2.8;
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

  // ---------- 폭죽 (다단 파티클) ----------
  const fireworks = [];
  const FW_COLORS = [0xe03e46, 0x79e1dd, 0xffcf59, 0x9abc45, 0x9a5fd6];
  function launchFirework(pos) {
    const p = (pos ? pos.clone() : player.pos.clone()).add(new THREE.Vector3(0, 0.6, 0));
    fireworks.push({ pos: p, t: 0, dur: 0.8 + Math.random() * 0.4, spark: false });
    if (window.BQ) BQ.sound('firework');
  }
  function updateFireworks(dt) {
    for (let i = fireworks.length - 1; i >= 0; i--) {
      const f = fireworks[i];
      f.t += dt;
      if (f.spark) {
        // 2차 잔불
        if (f.t >= f.dur) {
          burst(f.pos, 0xfffaf0, 12, 0.4);
          fireworks.splice(i, 1);
        }
        continue;
      }
      f.pos.y += 11 * dt; // 로켓 상승
      burst(f.pos.clone(), 0xffcf59, 1, 0.1); // 트레일
      if (f.t >= f.dur) {
        const c1 = FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)];
        const c2 = FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)];
        burst(f.pos, c1, 28);
        burst(f.pos, c2, 18);
        fireworks.push({ pos: f.pos.clone(), t: 0, dur: 0.25, spark: true });
        fireworks.splice(i, 1);
      }
    }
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
  function seedPortals() {
    const pi = Math.max(0, map.zones.indexOf('plaza'));
    const farIdx = [1, 2, 3, 4].filter((i) => i !== pi).slice(0, 2);
    const colors = [[0x9a5fd6, 0x6b4b99], [0x52b799, 0x177e70]]; // 보라 / 청록 (짝끼리 같은 색)
    const offsets = [[9, -9], [-9, 9]];
    farIdx.forEach((fi, k) => {
      const pc = ZONE_CENTERS[pi], fc = ZONE_CENTERS[fi];
      const a = makePortalEnd(clampW(pc.x + offsets[k][0]), clampW(pc.z + offsets[k][1]), colors[k]);
      const b = makePortalEnd(clampW(fc.x + 4), clampW(fc.z + 4), colors[k]);
      a.other = b; b.other = a;
      portals.push(a, b);
    });
  }
  function updatePortals(dt) {
    const now = performance.now();
    for (const p of portals) {
      p.mesh.rotation.y += dt * 1.2;
      if (now < portalCooldownUntil) { p.standT = 0; continue; }
      const d = Math.hypot(player.pos.x - p.x, player.pos.z - p.z);
      if (d < 1.2 && player.pos.y > p.y - 1 && player.pos.y < p.y + 2.5) {
        p.standT += dt;
        if (Math.random() < 0.3) burst(new THREE.Vector3(p.x, p.y + 0.6, p.z), p.color, 1, 0.2);
        if (p.standT >= 1) {
          // 1초 서 있으면 상대 포털 옆으로 텔레포트
          const o = p.other;
          const lx = clampW(Math.round(o.x + 2)), lz = clampW(Math.round(o.z + 2));
          burst(player.pos.clone().add(new THREE.Vector3(0, 1, 0)), p.color, 20);
          player.pos.set(lx, topY(lx, lz) + 0.52, lz);
          player.vel.set(0, 0, 0);
          burst(player.pos.clone().add(new THREE.Vector3(0, 1, 0)), p.color, 20);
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
  let courseActive = false, courseT0 = 0;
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
        courseActive = true; courseT0 = now;
        burst(new THREE.Vector3(c.start.x, c.start.y + 1, c.start.z), 0x52b799, 12, 0.5);
        emit('courseStart');
      }
      if (onGoal && !c.wasOnGoal && courseActive) {
        courseActive = false;
        burst(new THREE.Vector3(c.goal.x, c.goal.y + 1, c.goal.z), 0xffcf59, 24);
        emit('courseEnd', (now - courseT0) / 1000);
      }
      c.wasOnStart = onStart; c.wasOnGoal = onGoal;
    }
  }

  // ---------- 왕관 (중앙 타워 꼭대기 도달, 쿨다운 30초) ----------
  let crownCooldownUntil = 0;
  function updateCrown() {
    const now = performance.now();
    if (now < crownCooldownUntil) return;
    for (const cp of crownPoints) {
      if (Math.hypot(player.pos.x - cp.x, player.pos.z - cp.z) < 1.2 && player.pos.y > cp.y + 0.3) {
        crownCooldownUntil = now + 30000;
        // 왕관 파티클 연출 (머리 위 금빛 고리)
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          burst(player.pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.8, 2.2, Math.sin(a) * 0.8)), 0xffcf59, 3, 0.3);
        }
        emit('crowned');
        break;
      }
    }
  }

  // ---------- 낮/밤 사이클 (5분 주기) + 유성 ----------
  const DAY_LEN = 300; // 초
  let worldTime = 0;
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
      if (Math.random() < 0.8) burst(mt.mesh.position.clone(), 0xffcf59, 1, 0.16);
      if (mt.mesh.position.y <= mt.gy + 0.9) {
        scene.remove(mt.mesh);
        mt.mesh.geometry.dispose(); mt.mesh.material.dispose();
        meteors.splice(i, 1);
        const impact = new THREE.Vector3(mt.tx, mt.gy + 1, mt.tz);
        burst(impact, 0xf6ac3e, 26);
        burst(impact, 0xffcf59, 18);
        // 떨어진 자리에 gold 블록 1개 로컬 설치 (토스트는 main 담당)
        placeBlock(keyOf(mt.tx, mt.gy + 1, mt.tz), 'gold');
        emit('meteor', { x: mt.tx, z: mt.tz });
      }
    }
  }
  function updateDayNight(dt) {
    worldTime += dt;
    const bright = 0.5 + 0.5 * Math.cos(getTimeOfDay() * Math.PI * 2); // 1=낮, 0=밤 (sin 보간)
    hemi.intensity = HEMI_DAY * (0.24 + 0.76 * bright);
    sun.intensity = SUN_DAY * (0.09 + 0.91 * bright);
    cloudMat.color.copy(cloudDay).multiplyScalar(0.2 + 0.8 * bright); // 무광 구름도 밤에는 어둡게
    bgColor.copy(nightColor).lerp(dayColor, bright);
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

  // ---------- 루프 ----------
  let shake = 0;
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
  // color = 몸 색(처치 파티클용) — 모델 색은 voxel.js의 ZOMBIE_LOOKS와 같다
  const ZOMBIE_TYPES = {
    1: { name: '거대 좀비', hp: 260, scale: 1.9, speed: 1.9, dmg: 22, points: 120, color: VOX.ZOMBIE_LOOKS[1].body },
    2: { name: '정예 좀비', hp: 160, scale: 1.55, speed: 2.1, dmg: 16, points: 70, color: VOX.ZOMBIE_LOOKS[2].body },
    3: { name: '강화 좀비', hp: 100, scale: 1.3, speed: 2.3, dmg: 12, points: 40, color: VOX.ZOMBIE_LOOKS[3].body },
    4: { name: '변이 좀비', hp: 60, scale: 1.12, speed: 2.5, dmg: 8, points: 22, color: VOX.ZOMBIE_LOOKS[4].body },
    5: { name: '기본 좀비', hp: 30, scale: 0.95, speed: 2.6, dmg: 5, points: 10, color: VOX.ZOMBIE_LOOKS[5].body },
  };
  // 스폰 가중치: 약한 좀비(4·5수준)가 흔하고, 강한 좀비(1·2수준)는 드물게
  const SPAWN_WEIGHTS = [5, 5, 5, 5, 4, 4, 4, 3, 3, 2, 1];
  const MAX_ZOMBIES = 14;
  const zombies = [];
  let zombieSpawnAt = 0;

  function buildZombie(level) {
    const t = ZOMBIE_TYPES[level];
    const g = new THREE.Group();
    const inst = batch.add(VOX.buildZombie(level));
    // HP 바 (초록, 위에 표시)
    const bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x52b799, depthTest: false, toneMapped: false }));
    bar.position.y = 2.1; bar.scale.set(0.9, 0.12, 1);
    const barBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x593531, depthTest: false, toneMapped: false }));
    barBg.position.y = 2.1; barBg.scale.set(0.94, 0.16, 1); barBg.renderOrder = 1; bar.renderOrder = 2;
    g.add(barBg, bar, inst.node);
    g.scale.setScalar(t.scale);
    g.userData = { level, hp: t.hp, maxHp: t.hp, bar, inst, armL: inst.joints.armL, armR: inst.joints.armR, phase: Math.random() * 6, biteAt: 0, flashUntil: 0 };
    return g;
  }

  // 좀비 이동/추적 규칙 상수
  const CLIMB_STEP = 1.05;       // 좀비가 한 번에 오를 수 있는 최대 높이(블록) — 벽/탑은 못 오름
  const HIGH_UNREACHABLE = 2.6;  // 플레이어가 좀비보다 이보다 높이 있으면 추적 불가(탑·비행)
  // 수준별 세력권(감지) 기본 반경 — 강하고 큰 좀비일수록 넓게 감시
  const AGGRO_BASE = { 1: 24, 2: 20, 3: 17, 4: 14, 5: 12 };

  function spawnZombie() {
    // 약한 좀비 위주로 무작위 종류
    const level = SPAWN_WEIGHTS[Math.floor(Math.random() * SPAWN_WEIGHTS.length)];
    // 플레이어에서 14~26칸 떨어진 지상에 스폰
    // 나무·성벽 꼭대기가 아닌 맨땅을 고른다 (몇 번 다시 뽑아도 없으면 마지막 자리 사용)
    let x = 0, z = 0;
    for (let tries = 0; tries < 8; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 14 + Math.random() * 12;
      x = clampW(Math.round(player.pos.x + Math.cos(ang) * rad));
      z = clampW(Math.round(player.pos.z + Math.sin(ang) * rad));
      if (topY(x, z) <= hillAt(x, z) + 1) break;
    }
    const gy = topY(x, z);
    const z2 = buildZombie(level);
    z2.position.set(x, gy + 0.5, z);
    // 개별 세력권: 홈(스폰 지점) 기준 aggro 반경 안에 플레이어가 들어오면만 추적한다
    z2.userData.home = { x, z };
    z2.userData.aggro = AGGRO_BASE[level] + (Math.random() * 4 - 1); // 좀비마다 조금씩 다른 영역값
    z2.userData.wanderT = Math.random() * 4;
    z2.userData.wander = { x, z };
    zombies.push(z2);
    scene.add(z2);
  }

  // 좀비 지상 이동 (물리 근사) — 오를 수 없는 높이(벽/탑)는 막아 높은 곳을 못 따라오게 한다.
  // 반환: 실제로 이동했으면 true
  function zombieMoveTo(z, tx, tz, speed, dt) {
    const dx = tx - z.position.x, dz = tz - z.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.06) return false;
    const step = Math.min(dist, speed * dt);
    const nx = clampW(z.position.x + (dx / dist) * step);
    const nz = clampW(z.position.z + (dz / dist) * step);
    const curGY = topY(Math.round(z.position.x), Math.round(z.position.z));
    const nextGY = topY(Math.round(nx), Math.round(nz));
    if (nextGY - curGY > CLIMB_STEP) return false; // 한 칸에 오를 수 없는 높이 → 이동 취소
    z.position.x = nx; z.position.z = nz;
    z.rotation.y = Math.atan2(dx, dz);
    return true;
  }

  function killZombie(z, byExplosion) {
    const t = ZOMBIE_TYPES[z.userData.level];
    burst(z.position.clone().add(new THREE.Vector3(0, 0.8, 0)), t.color, byExplosion ? 10 : 18);
    burst(z.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x9abc45, 8);
    const idx = zombies.indexOf(z);
    if (idx >= 0) zombies.splice(idx, 1);
    scene.remove(z);
    disposeObject(z);
    emit('zombieKilled', { level: z.userData.level, points: t.points, name: t.name });
  }

  // 좀비에게 피해 — HP 0 이하이면 처치. 반환: 처치했으면 true
  function damageZombie(z, dmg, byExplosion) {
    z.userData.hp -= dmg;
    // 피격 표시(밝게 깜빡)
    batch.setTint(z.userData.inst, 0xfffaf0, 0.75);
    z.userData.flashUntil = performance.now() + 110;
    if (window.BQ) BQ.sound('break');
    burst(z.position.clone().add(new THREE.Vector3(0, 1, 0)), 0xc82d2c, 4, 0.5);
    if (z.userData.hp <= 0) { killZombie(z, byExplosion); return true; }
    return false;
  }

  // 폭발 지점 주변 좀비 일괄 피해 (폭탄용)
  function damageZombiesInRadius(pos, radius, dmg) {
    for (let i = zombies.length - 1; i >= 0; i--) {
      const z = zombies[i];
      if (z.position.distanceTo(pos) <= radius + z.scale.x * 0.5) damageZombie(z, dmg, true);
    }
  }

  // 발사체 경로에서 가장 먼저 맞는 좀비 (구 근사 교차)
  function zombieHitByRay(origin, dir, maxT) {
    let best = null;
    for (const z of zombies) {
      const oc = _zTmp.copy(origin).sub(z.position); oc.y -= 0.95 * z.scale.x; // 몸통 중심 (크기에 비례)
      const r = 0.62 * z.scale.x;
      const b = oc.dot(dir);
      const c = oc.dot(oc) - r * r;
      const disc = b * b - c;
      if (disc < 0) continue;
      const tHit = -b - Math.sqrt(disc);
      if (tHit >= 0 && tHit <= maxT && (!best || tHit < best.t)) best = { z, t: tHit };
    }
    return best;
  }
  const _zTmp = new THREE.Vector3();

  // 플레이어 피해 (좀비에게 물림) — 방어력만큼 경감
  function hurtPlayer(dmg) {
    const now = performance.now();
    if (now < player.invulnUntil) return;
    const applied = Math.max(1, Math.round(dmg - player.armor));
    player.hp = Math.max(0, player.hp - applied);
    player.lastHurtAt = now;
    player.invulnUntil = now + 550;
    shake = Math.max(shake, 0.35);
    if (window.BQ) BQ.sound('wrong');
    burst(player.pos.clone().add(new THREE.Vector3(0, 1, 0)), 0xc82d2c, 10, 0.5);
    emit('playerHurt', { hp: player.hp, maxHp: player.maxHp, applied });
    if (player.hp <= 0) downPlayer();
  }
  function downPlayer() {
    const now = performance.now();
    emit('playerDown', {});
    // 근처 좀비를 밀어내고 리스폰 + 무적 잠깐
    for (const z of zombies) z.userData.biteAt = now + 3000;
    respawn();
    player.hp = player.maxHp;
    player.invulnUntil = now + 2600;
    burst(player.pos.clone().add(new THREE.Vector3(0, 1, 0)), 0xfffaf0, 24);
  }

  function updateZombies(dt) {
    const now = performance.now();
    // 스폰 (밤에 더 자주)
    const night = getTimeOfDay() > 0.5;
    const interval = night ? 2200 : 3800;
    if (now > zombieSpawnAt && zombies.length < MAX_ZOMBIES) {
      zombieSpawnAt = now + interval;
      spawnZombie();
    }
    for (let i = zombies.length - 1; i >= 0; i--) {
      const z = zombies[i];
      const t = ZOMBIE_TYPES[z.userData.level];
      const home = z.userData.home;
      // 플레이어가 이 좀비의 세력권(홈 기준 aggro 반경) 안에 있는가
      const inTerritory = Math.hypot(player.pos.x - home.x, player.pos.z - home.z) <= z.userData.aggro;
      // 플레이어가 너무 높은 곳(탑/비행)에 있으면 추적 불가
      const reachable = (player.pos.y - z.position.y) <= HIGH_UNREACHABLE;
      const chasing = inTerritory && reachable;
      let moving = false;
      const dist = Math.hypot(player.pos.x - z.position.x, player.pos.z - z.position.z);

      if (chasing) {
        // 세력권 안 + 도달 가능 → 플레이어 추적 (오를 수 없는 높이는 zombieMoveTo가 막는다)
        if (dist > 1.1) moving = zombieMoveTo(z, player.pos.x, player.pos.z, t.speed, dt);
        // 물기 공격 (근접 + 같은 높이 + 쿨다운)
        if (dist < 1.3 && Math.abs(player.pos.y - z.position.y) < 2.0 && now > z.userData.biteAt) {
          z.userData.biteAt = now + 1100;
          hurtPlayer(t.dmg);
        }
      } else {
        // 세력권 밖이거나 도달 불가 → 홈으로 복귀 후 홈 근처를 배회 (계속 따라오지 않음)
        const dHome = Math.hypot(z.position.x - home.x, z.position.z - home.z);
        if (dHome > 1.5) {
          moving = zombieMoveTo(z, home.x, home.z, t.speed * 0.7, dt);
        } else {
          z.userData.wanderT -= dt;
          if (z.userData.wanderT <= 0) {
            z.userData.wanderT = 2 + Math.random() * 3;
            z.userData.wander = { x: clampW(home.x + (Math.random() * 6 - 3)), z: clampW(home.z + (Math.random() * 6 - 3)) };
          }
          moving = zombieMoveTo(z, z.userData.wander.x, z.userData.wander.z, t.speed * 0.5, dt);
        }
      }
      // 걷기 흔들림
      if (moving) {
        z.userData.phase += dt * 6;
        const sw = Math.sin(z.userData.phase) * 0.4;
        z.userData.armL.rotation.x = sw * 0.3; z.userData.armR.rotation.x = -sw * 0.3; // 뻗은 팔이 번갈아 까딱
      }
      if (z.userData.flashUntil && now > z.userData.flashUntil) { z.userData.flashUntil = 0; batch.setTint(z.userData.inst, null); }
      // 바닥 높이 추적 (이동 후 현재 위치 기준)
      z.position.y = topY(Math.round(z.position.x), Math.round(z.position.z)) + 0.5;
      // HP 바 갱신 (초록→노랑→빨강)
      const frac = Math.max(0, z.userData.hp / z.userData.maxHp);
      z.userData.bar.scale.x = 0.9 * frac;
      z.userData.bar.material.color.setHex(frac > 0.5 ? 0x52b799 : frac > 0.25 ? 0xffcf59 : 0xc82d2c);
    }
    // 체력 회복 (피격 5초 후 서서히)
    if (player.hp < player.maxHp && now - player.lastHurtAt > 5000) {
      player.hp = Math.min(player.maxHp, player.hp + 9 * dt);
    }
  }

  function frame() {
    if (!running) return;
    requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min((now - lastT) / 1000, 0.09); // 저사양 태블릿(11fps 이상)에서도 실시간 유지, 서브스텝이 터널링 방지
    lastT = now;
    physicsStep(dt);
    updateZone();
    updateCamera(dt);
    updateParticles(dt);
    updateBombs(dt);
    updateProjectiles(dt);
    updateItems(dt);
    updateQuizBlocks(dt);
    updateRemotes(dt);
    updateAnimals(dt);
    updateZombies(dt);
    updatePortals(dt);
    updateCourses(dt);
    updateCrown();
    updateDayNight(dt);
    updateFireworks(dt);
    updateEmotes();
    updateTreasures();
    flushDirty();
    if (shake > 0) {
      shake = Math.max(0, shake - dt);
      camera.position.x += (Math.random() - 0.5) * shake * 0.5;
      camera.position.y += (Math.random() - 0.5) * shake * 0.5;
    }
    for (const cb of tickCallbacks) cb(dt);
    renderer.render(scene, camera);
  }
  frame();

  return {
    THREE, scene, camera, renderer, player, blocks,
    BLOCK_TYPES,
    // 복셀 개편 API — 지형 조회·렌더 통계·자동 계단 오르기
    topY, hillAt, typeAt, setAutoStep,
    worldBounds: { r: WORLD_R, yMin: WORLD_Y_MIN, yMax: WORLD_Y_MAX },
    renderStats: () => ({ ...batch.stats(), particles: particlePool.count, chunks: chunkMeshes.filter(Boolean).length }),
    setMove, jump, clearJump, rotateCamera, respawn,
    pickAt, raycastVoxel,
    // flush는 매 프레임 루프에서 일괄 수행 — 같은 프레임의 다중 변경을 청크당 한 번의 재메싱으로 합친다
    removeBlock: (key) => removeBlock(key),
    placeBlock: (key, type) => { const ok = placeBlock(key, type); if (ok && window.BQ) BQ.sound('place'); return ok; },
    applyDiffs,
    dropBomb, explodeAt, setOnBombExploded: (cb) => { onBombExploded = cb; },
    shoot, shootFrom, setOnProjectileHit: (cb) => { onProjectileHit = cb; },
    burst,
    setQuizBlocks, updateQuizBlockState, celebrateQuizBlock, nearestQuizBlock,
    addRemote, updateRemote, removeRemote,
    setSpeedBoost: (ms) => { player.speedBoostUntil = performance.now() + ms; },
    // 신규 API — 맵/존
    zoneAt, getPlayerZone, onZoneChange,
    // 신규 API — 제트팩/설치/연출/꾸미기
    setJumpHeld, getJetFuel, addJetFuel,
    frontCell, launchFirework, showEmote, setStyle, getTimeOfDay,
    // 신규 API — 전투(좀비/총/HP/방어력)
    setGunLevel, getGunLevel, setArmor, getPlayerHp, getMaxHp, getArmor,
    getZombieCount: () => zombies.length,
    getZombies: () => zombies.map((z) => ({ x: z.position.x, y: z.position.y, z: z.position.z, level: z.userData.level, hp: z.userData.hp, maxHp: z.userData.maxHp, home: z.userData.home, aggro: z.userData.aggro })),
    on, onTick,
    keyOf, parseKey,
    dispose: () => { running = false; scene.onBeforeRender = () => {}; batch.dispose(); particlePool.dispose(); renderer.dispose(); },
  };
}
