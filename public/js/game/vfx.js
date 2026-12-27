// BlockQuest 이펙트 — 총·폭탄·폭죽·제트팩·문항 연출을 한곳에서 그려요
// · 입체 조각(파편·불덩이·연기): 상자 인스턴스 메시 1개. 돌고, 떨어지고, 땅에서 튀고, 나이에 따라 색이 바뀌어요
// · 빛 조각(번쩍임·네모 고리·불꽃 줄기·그을음): 네모 판 인스턴스 1개. 셰이더가 계단 모양으로 잘라 그려요
//   색에 투명도를 미리 곱해 섞어서 한 번에 그려요 → 밤에는 밝게 빛나고, 하얀 눈밭에서도 테두리가 남아요
// · 드로우 콜은 많아야 2번이고, 아무것도 없으면 0번이에요. 버퍼는 처음에 한 번만 만들어요
// · 총알은 조각을 뿌리지 않고 "머리가 지나간 뒤 흐른 시간"만으로 매 프레임 다시 그려요 → 늘 곧고, 끝나면 반드시 사라져요
import * as THREE from 'three';

const SOLID_CAP = 1000, PIECE_CAP = 700, QUAD_CAP = 420, LIGHT_CAP = 240, BOLT_CAP = 32;
const BOLT_SEEN = 170; // 카메라에서 이보다 먼 총알은 안개 속이라 그리지 않아요

// ---------- 색 ----------
const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) LIN[i] = i < 11 ? i / 255 / 12.92 : Math.pow((i / 255 + 0.055) / 1.055, 2.4);
// 나이에 따라 계단처럼 바뀌는 색 (뜨거운 심 → 금색 → 주황 → 잿불 → 연기)
const RAMPS = [
  [0xfffaf0, 0xffcf59, 0xf6ac3e, 0xf0642a, 0xc64937, 0x88756d], // 큰불
  [0xffefcf, 0xffcf59, 0xf6ac3e, 0xf0642a, 0xc64937], // 불씨
  [0x88756d, 0xa39482, 0xbdb39e, 0xcfc5b2], // 연기
  [0xfffaf0, 0xc4f4ff, 0x83d3d9, 0x3191b1, 0x225b98], // 푸른 불
  [0xfffaf0, 0xffe27a, 0xffcf59, 0xf6ac3e, 0xbe7747], // 황금
  [0xfffaf0, 0xffefcf, 0xe6dcc6], // 흙먼지·김
].map((r) => Float32Array.from(r.flatMap((h) => [LIN[h >> 16], LIN[h >> 8 & 255], LIN[h & 255]])));
const FIRE = 0, EMBER = 1, SMOKE = 2, BLUE = 3, GOLD = 4, PUFF = 5;
// 총 단계마다의 색. 모양은 bolt·flash·mark가 단계마다 다르게 만들어요
const STYLES = [
  { ramp: EMBER, core: 0xffefcf, edge: 0xf0642a, glow: 0xffb04a, tail: 0.2 },
  { ramp: EMBER, core: 0xfff3c4, edge: 0xe8791f, glow: 0xffb04a, tail: 0.2 },
  { ramp: EMBER, core: 0xffe08a, edge: 0xd24a38, glow: 0xff9040, tail: 0.27 },
  { ramp: FIRE, core: 0xfffaf0, edge: 0xf0642a, glow: 0xffa040, tail: 0.3 },
  { ramp: BLUE, core: 0xfffaf0, edge: 0x3191b1, glow: 0x9fe4ff, tail: 0.3 },
];
const GOLDS = STYLES.map((s) => ({ ...s, ramp: GOLD, core: 0xfffaf0, edge: 0xd98a1e, glow: 0xffd76a }));
const levelOf = (l) => Math.max(1, Math.min(5, Math.round(l) || 1));
const styleOf = (level, golden) => (golden ? GOLDS : STYLES)[level - 1];

// ---------- 블록 그림 (#=첫째 색, o=둘째 색) ----------
const ART = {
  star: ['....#....', '....#....', '...###...', '####o####', '.##ooo##.', '..#ooo#..', '..##o##..', '.##...##.', '.#.....#.'],
  heart: ['.##...##.', '####.####', '#ooo#ooo#', '#ooooooo#', '.#ooooo#.', '..#ooo#..', '...#o#...', '....#....'],
  ring: ['..#####..', '.#.....#.', '#..ooo..#', '#.o...o.#', '#.o...o.#', '#.o...o.#', '#..ooo..#', '.#.....#.', '..#####..'],
  smile: ['..#####..', '.#.....#.', '#..o.o..#', '#..o.o..#', '#.......#', '#.o...o.#', '#..ooo..#', '.#.....#.', '..#####..'],
  flower: ['...##...', '..####..', '.#.##.#.', '###oo###', '###oo###', '.#.##.#.', '..####..', '...##...'],
  check: ['......oo', '.....##o', 'o...##..', '##.##...', '.###....', '..#.....'],
  up: ['....#....', '...###...', '..#####..', '.#######.', '#########', '...###...', '...###...', '...ooo...'],
};
const FW_SHAPES = ['star', 'heart', 'ring', 'smile', 'flower'];

// 입체 조각 한 칸의 자리표 / 빛 조각 한 칸의 자리표 (0·1·2는 둘 다 위치 x·y·z)
const VX = 3, VY = 4, VZ = 5, AGE = 6, LIFE = 7;
const SX = 8, SY = 9, SZ = 10, YAW = 11, PITCH = 12, WY = 13, WP = 14, GRAV = 15, DRAG = 16, RAMP = 17, R = 18, G = 19, B = 20, FLOOR = 21, HITS = 22, CELL = 23, GROW = 24, NP = 25;
const NX = 8, NY = 9, NZ = 10, S0 = 11, S1 = 12, LONG = 13, KIND = 14, GRID = 15, SEED = 16, COVER = 17, LAYER = 18, CR = 19, ER = 22, MODE = 25, ROLL = 26, NQ = 27;
const STAR4 = 0, STAR8 = 1, RING = 2, BEAM = 3, HALO = 4, SCORCH = 5;
const FACE = 0, PLANE = 1, AXIS = 2; // 늘 카메라를 봄 / 면에 붙음 / 한 방향으로 길쭉함

const LIGHT_VERT = `
attribute vec4 iPos, iAx, iAy, iCore, iEdge;
varying vec2 vUv; flat varying vec2 vGrid; flat varying vec4 vShape; flat varying vec3 vCore, vEdge;
#include <fog_pars_vertex>
void main() {
  float kind = floor(iPos.w);
  vec3 p = iPos.xyz + iAx.xyz * position.x, side = iAy.xyz;
  // 멀리 간 불꽃 줄기도 실처럼 사라지지 않게 화면 굵기를 조금 지켜요
  if (kind == 3.0) side *= max(1.0, -(viewMatrix * vec4(p, 1.0)).z * 0.0034 / max(length(side), 0.001));
  vec4 mvPosition = viewMatrix * vec4(p + side * position.y, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vUv = position.xy; vGrid = vec2(iAx.w, iAy.w);
  vShape = vec4(kind, fract(iPos.w) * 64.0, iCore.w, iEdge.w);
  vCore = iCore.rgb; vEdge = iEdge.rgb;
  #include <fog_vertex>
}`;
const LIGHT_FRAG = `
varying vec2 vUv; flat varying vec2 vGrid; flat varying vec4 vShape; flat varying vec3 vCore, vEdge;
#include <fog_pars_fragment>
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  // 판을 네모 칸으로 나누고 칸마다 한 색 — 가장자리가 저절로 계단 모양이 돼요
  vec2 cell = floor(vUv * vGrid), a = abs((cell + 0.5) / vGrid);
  float kind = vShape.x, old = vShape.z, m = max(a.x, a.y), s = min(a.x, a.y);
  float n = hash(cell + vShape.y * 7.0), tone = 0.0, alpha = 1.0; // tone: 1=심, 0.5=가운데, 0=테두리
  if (kind < 1.5) { // 별 (네 갈래 / 여덟 갈래) — 늙으면 가운데부터 비어요
    float f = m + s * 3.0;
    if (kind > 0.5) { float d = (a.x + a.y) * 0.7071, e = abs(a.x - a.y) * 0.7071; f = min(f, (max(d, e) + min(d, e) * 3.0) * 1.3); }
    if (f > 1.0 || f < old * 1.7 - 0.7) discard;
    tone = f < 0.42 ? 1.0 : f < 0.7 ? 0.5 : 0.0;
  } else if (kind < 2.5) { // 네모 고리 — 퍼질수록 얇아져요
    float w = max(mix(0.36, 0.1, old), 1.01 / vGrid.x);
    if (m < 1.0 - w || n < old * 2.4 - 1.4) discard;
    tone = m < 1.0 - w * 0.5 ? 1.0 : 0.25;
  } else if (kind < 3.5) { // 불꽃 줄기 — 꼬리(왼쪽)는 가늘고 성기게
    float t = (cell.x + 0.5) / vGrid.x * 0.5 + 0.5, w = (0.3 + 0.7 * ceil(t * 4.0) / 4.0) * (0.72 + 0.28 * hash(vec2(cell.x, vShape.y)));
    if (a.y > w || n > t * 3.4 + 0.1 || n < old) discard;
    tone = a.y < w * 0.4 && t > 0.25 ? 1.0 : a.y < w * 0.75 ? 0.5 : 0.0;
  } else if (kind < 4.5) { // 바닥에 비친 빛 — 네 단계로 옅어져요
    alpha = floor((1.0 - max(m, (a.x + a.y) * 0.72)) * 4.0 + 1.0) * 0.2 * (1.0 - old);
    if (alpha <= 0.0 || m > 0.98) discard;
    tone = 0.5;
  } else { // 그을음 — 처음엔 불씨가 남고, 바깥부터 지워져요
    if (m + n * 0.5 > 1.15 - old * 1.15) discard;
    tone = n > 0.55 + old * 5.0 ? 1.0 : 0.0; alpha = tone > 0.5 ? 1.0 : 0.72;
  }
  gl_FragColor = vec4(tone > 0.75 ? vCore : tone > 0.4 ? min(sqrt(vCore * vEdge) * 1.25, 1.0) : vEdge, 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * vShape.w);
  #ifdef USE_FOG
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * gl_FragColor.a, smoothstep(fogNear, fogFar, vFogDepth) * 0.85);
  #endif
}`;

export function createVfx(scene, { groundAt = null, light = null, calm = false } = {}) {
  // ----- 입체 조각 메시: 면마다 밝기를 다르게 구워, 빛 계산 없이도 블록처럼 보여요 -----
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const shade = [0.86, 0.8, 1, 0.6, 0.92, 0.74], tint = new Float32Array(72);
  for (let i = 0; i < 24; i++) tint.fill(shade[i >> 2], i * 3, i * 3 + 3);
  boxGeo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  const solidMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const solids = new THREE.InstancedMesh(boxGeo, solidMat, SOLID_CAP);
  solids.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  solids.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SOLID_CAP * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const M = solids.instanceMatrix.array, C = solids.instanceColor.array;

  // ----- 빛 조각 메시 -----
  const quadGeo = new THREE.InstancedBufferGeometry();
  quadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  quadGeo.setIndex([0, 1, 2, 0, 2, 3]); quadGeo.instanceCount = 0;
  const quadBuf = new THREE.InstancedInterleavedBuffer(new Float32Array(QUAD_CAP * 20), 20).setUsage(THREE.DynamicDrawUsage);
  ['iPos', 'iAx', 'iAy', 'iCore', 'iEdge'].forEach((name, i) => quadGeo.setAttribute(name, new THREE.InterleavedBufferAttribute(quadBuf, 4, i * 4)));
  const quadMat = new THREE.ShaderMaterial({
    vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, fog: true, toneMapped: false, side: THREE.DoubleSide,
    uniforms: { fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 2 } },
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const quads = new THREE.Mesh(quadGeo, quadMat), L = quadBuf.array;
  solids.name = 'vfx-solid'; quads.name = 'vfx-light'; quads.renderOrder = 6;
  for (const m of [solids, quads]) { m.frustumCulled = false; m.visible = false; m.matrixAutoUpdate = false; scene.add(m); }

  // ----- 저장소 -----
  const P = new Float32Array(PIECE_CAP * NP), Q = new Float32Array(LIGHT_CAP * NQ);
  let np = 0, nq = 0, pTurn = 0, qTurn = 0; // 살아 있는 개수, 가득 찼을 때 덮어쓸 차례
  let ns = 0, nl = 0; // 이번 프레임에 그릴 개수
  const bolts = [];
  for (let i = 0; i < BOLT_CAP; i++) bolts.push({ id: 0, live: false, t: 0, len: 0, stop: 0, speed: 1, level: 1, style: STYLES[0], golden: false, remote: false, slim: false, skip: 0, seed: 0, o: [0, 0, 0], d: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0], r2: [1, 0, 0], u2: [0, 1, 0] });
  let boltId = 0, clock = 0, lastDt = 1 / 60, matter = 1;
  let blastAt = -1, blastRun = 0;
  let shotAt = -1, rapid = false; // 내가 연달아 쏘는 중인지
  const eye = [0, 0, 0], right = [1, 0, 0], up = [0, 1, 0], col = [1, 1, 1];
  let faceYaw = 0; // 블록 그림이 바라볼 방향(카메라 쪽)

  const rnd = (a) => (Math.random() * 2 - 1) * a;
  let detail = 1; // 느린 기기에서는 1보다 작아져요
  const some = (n) => Math.ceil(n * (calm ? 0.35 : detail));
  const rate = (hz) => Math.floor(lastDt * hz * (calm ? 0.35 : detail) + Math.random()); // 매 프레임 불려도 화면 속도와 상관없이 같은 양
  const gapOf = (x, y, z) => Math.hypot(x - eye[0], y - eye[1], z - eye[2]);
  const farK = (x, y, z) => Math.max(1, Math.min(2.6, gapOf(x, y, z) / 14)); // 먼 곳의 명중 표시는 조금 크게
  const glow = (p, hex, power, ms, up = 0) => { if (light) light(p.x, p.y + up, p.z, hex, calm ? power * 0.5 : power, ms); };
  const floorAt = (x, y, z) => { const g = groundAt ? groundAt(x, y, z) : null; return g === null || g === undefined ? NaN : g; };

  // 입체 조각 하나. color는 RAMPS 번호(0~5)이거나 색(hex). 돌려받은 자리(o)에 추가 설정을 적어요
  function piece(x, y, z, vx, vy, vz, size, life, color, delay = 0) {
    const o = (np < PIECE_CAP ? np++ : pTurn++ % PIECE_CAP) * NP;
    P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = vx; P[o + 4] = vy; P[o + 5] = vz;
    P[o + AGE] = -delay; P[o + LIFE] = life;
    P[o + SX] = P[o + SY] = P[o + SZ] = size;
    P[o + YAW] = rnd(3); P[o + PITCH] = rnd(3); P[o + WY] = calm ? 0 : rnd(9); P[o + WP] = calm ? 0 : rnd(9);
    P[o + GRAV] = 0; P[o + DRAG] = 0; P[o + FLOOR] = NaN; P[o + HITS] = 0; P[o + CELL] = NaN; P[o + GROW] = 0;
    if (color < RAMPS.length) P[o + RAMP] = color;
    else { P[o + RAMP] = -1; P[o + R] = LIN[color >> 16 & 255]; P[o + G] = LIN[color >> 8 & 255]; P[o + B] = LIN[color & 255]; }
    return o;
  }
  // 떨어져 땅에서 튀는 조각
  function chip(x, y, z, vx, vy, vz, size, life, color, delay) {
    const o = piece(x, y, z, vx, vy, vz, size, life, color, delay);
    P[o + GRAV] = 20; P[o + DRAG] = 0.6; P[o + HITS] = 1;
    P[o + SY] = size * (0.6 + Math.random() * 0.4);
    if (P[o + RAMP] < 0) { const k = 0.82 + Math.random() * 0.3; P[o + R] *= k; P[o + G] *= k; P[o + B] *= k; }
    return o;
  }
  // 부풀었다 줄어드는 덩이 (불덩이·연기)
  function puff(x, y, z, vx, vy, vz, size, life, color, delay) {
    const o = piece(x, y, z, vx, vy, vz, size, life, color, delay);
    P[o + GROW] = 1; P[o + DRAG] = 3; P[o + PITCH] = 0; P[o + WP] = 0; P[o + WY] *= 0.25;
    return o;
  }
  // 빛 조각 하나 — 크기는 s0에서 s1로 빠르게 커져요
  function flash(kind, x, y, z, s0, s1, life, core, edge, delay = 0) {
    const o = (nq < LIGHT_CAP ? nq++ : qTurn++ % LIGHT_CAP) * NQ;
    Q.fill(0, o, o + NQ);
    Q[o] = x; Q[o + 1] = y; Q[o + 2] = z; Q[o + AGE] = -delay; Q[o + LIFE] = life;
    Q[o + S0] = s0; Q[o + S1] = s1; Q[o + LONG] = 1; Q[o + KIND] = kind; Q[o + GRID] = kind === RING ? 7 : 6; Q[o + SEED] = Math.random() * 0.95;
    Q[o + COVER] = 0.95; Q[o + LAYER] = kind < 2 ? 2 : kind < 4 ? 1 : 0;
    for (let i = 0; i < 3; i++) { const sh = 16 - i * 8; Q[o + CR + i] = LIN[core >> sh & 255]; Q[o + ER + i] = LIN[edge >> sh & 255]; }
    return o;
  }
  function facing(o, x, y, z, mode = PLANE) { Q[o + MODE] = mode; Q[o + NX] = x; Q[o + NY] = y; Q[o + NZ] = z; return o; }
  const flatRing = (x, y, z, s0, s1, life, core, edge, delay) => facing(flash(RING, x, y, z, s0, s1, life, core, edge, delay), 0, 1, 0);
  // 반짝이 별
  function glint(x, y, z, size, life, core = 0xfffaf0, edge = 0xf6ac3e, delay = 0) {
    const o = flash(STAR4, x, y, z, size * 0.3, size, life, core, edge, delay);
    Q[o + GRID] = 4;
    return o;
  }

  // ----- 블록 그림: 가운데서 퍼져 나오거나(burst), 흩어진 조각이 모여(gather) 그림이 돼요 -----
  function picture(art, x, y, z, cell, a, b, life, { gather = false, sink = 0, delay = 0 } = {}) {
    const rows = ART[art], rx = Math.cos(faceYaw), rz = -Math.sin(faceYaw), k = 7;
    rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) {
      if (row[i] === '.') continue;
      const u = (i - (row.length - 1) / 2) * cell, v = ((rows.length - 1) / 2 - j) * cell;
      const dx = gather ? rnd(1.6) + (u < 0 ? -1.4 : 1.4) * rx : u * rx, dy = gather ? rnd(1.2) : v, dz = gather ? rnd(1.6) + (u < 0 ? -1.4 : 1.4) * rz : u * rz;
      const o = gather ? piece(x + u * rx + dx, y + v + dy, z + u * rz + dz, -dx * k, -dy * k, -dz * k, cell * 0.92, life, row[i] === 'o' ? b : a, delay)
        : piece(x, y, z, dx * k, dy * k, dz * k, cell * 0.92, life * (0.9 + Math.random() * 0.2), row[i] === 'o' ? b : a, delay);
      P[o + DRAG] = k; P[o + GRAV] = sink * k; P[o + YAW] = faceYaw; P[o + PITCH] = P[o + WY] = P[o + WP] = 0; P[o + SZ] = cell * 0.7;
      P[o + RAMP] = P[o + RAMP] < 0 ? -2 : P[o + RAMP]; // 그림은 밤에도 밝게
    } });
  }

  // ----- 총 -----
  // 총구 번쩍임: 1=작은 별, 2=나란한 두 별, 3=별+기울인 네모, 4=큰 불덩이, 5=가로로 긴 십자+네모 고리
  // 빠르게 연달아 쏘면 둘째 발부터는 작게 그려요 — 큰 번쩍임이 1초에 세 번을 넘지 않게. 돌려주는 값: 연달아 쏘는 중인지
  function muzzle(pos, dir, { level = 1, golden = false, remote = false } = {}) {
    if (!remote) { rapid = clock - shotAt < 0.35; shotAt = clock; }
    const again = rapid && !remote;
    const lv = levelOf(level), s = styleOf(lv, golden), { x, y, z } = pos, n = remote || rapid ? 1 : 2;
    const gap = gapOf(x, y, z), q = again ? Math.min(0.5, gap * 0.07) : Math.min(1, gap * 0.17), k = calm ? 0.7 * q : q; // 1인칭에서는 총구가 눈앞이라 더 작게
    const ax = dir.z, az = -dir.x, al = Math.hypot(ax, az) || 1, rx = ax / al, rz = az / al; // 총의 옆쪽
    const star = (kind, side, size, life) => flash(kind, x + rx * side, y, z + rz * side, size * 0.6 * k, size * k, life, s.core, s.edge);
    if (lv === 1) { star(STAR4, 0, 0.95, 0.1); Q[star(STAR4, 0, 0.5, 0.1) + ROLL] = Math.PI / 4; }
    else if (lv === 2) { star(STAR4, -0.48, 0.88, 0.1); star(STAR4, 0.48, 0.88, 0.1); }
    else if (lv === 3) { star(STAR4, 0, 1.1, 0.11); Q[flash(RING, x, y, z, 0.45 * k, 0.88 * k, 0.14, s.core, s.edge) + ROLL] = Math.PI / 4; }
    else if (lv === 4) {
      star(STAR8, 0, 1.4, 0.12);
      for (let i = some(8); i--;) puff(x, y, z, dir.x * 7 + rnd(5) * q, dir.y * 7 + rnd(5) * q, dir.z * 7 + rnd(5) * q, 0.46 * q, 0.26, s.ramp);
      if (!again) for (let i = some(3); i--;) puff(x, y, z, rx * rnd(3), 1.2, rz * rnd(3), 0.38, 0.5, SMOKE, 0.06);
    } else {
      Q[star(STAR4, 0, 0.8, 0.12) + LONG] = 2.3; Q[star(STAR4, 0, 0.6, 0.12) + ROLL] = Math.PI / 4;
      for (let i = 0; i < 2; i++) facing(flash(RING, x + dir.x * (0.5 + i), y + dir.y * (0.5 + i), z + dir.z * (0.5 + i), 0.4 * k, (1.15 - i * 0.3) * k, 0.15, s.core, s.edge, i * 0.03), dir.x, dir.y, dir.z);
    }
    for (let i = some(n * (lv + 1)); i--;) { const o = piece(x, y, z, dir.x * 8 + rnd(4), dir.y * 8 + 1 + rnd(4), dir.z * 8 + rnd(4), 0.08 + 0.08 * q, 0.24, s.ramp); P[o + GRAV] = 9; }
    if (golden) for (let i = 0; i < 3; i++) glint(x + rnd(0.9), y + rnd(0.7), z + rnd(0.9), 0.42, 0.22, 0xfffaf0, 0xd98a1e, i * 0.05);
    glow(pos, s.glow, (remote ? 0.3 : 0.45) + lv * 0.05, 300); // 연달아 쏘면 깜빡이지 않고 이어지도록 넉넉히
    return again;
  }

  function bolt({ from, to, dist, speed = 140, level = 1, golden = false, remote = false }) {
    let b = bolts[0];
    for (const c of bolts) { // 빈자리가 없으면 친구 것부터, 그중 가장 오래된 것
      if (!c.live) { b = c; break; }
      if (c.remote === b.remote ? c.t > b.t : c.remote) b = c;
    }
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, len = Math.hypot(dx, dy, dz) || 1e-6;
    b.live = true; b.id = ++boltId; b.t = 0; b.speed = speed; b.level = levelOf(level); b.golden = golden; b.remote = remote;
    b.slim = rapid && !remote; b.skip = b.slim ? Math.max(0, 7 - gapOf(from.x, from.y, from.z)) : 0;
    b.style = styleOf(b.level, golden); b.stop = b.len = Math.min(len, dist > 0 ? dist : len); b.seed = Math.random();
    b.o[0] = from.x; b.o[1] = from.y; b.o[2] = from.z;
    b.d[0] = dx / len; b.d[1] = dy / len; b.d[2] = dz / len;
    const h = Math.hypot(b.d[0], b.d[2]); // 옆 = 수평, 위 = 진행 방향 × 옆
    if (h > 1e-4) { b.r[0] = b.d[2] / h; b.r[2] = -b.d[0] / h; } else { b.r[0] = 1; b.r[2] = 0; }
    b.u[0] = b.d[1] * b.r[2]; b.u[1] = b.d[2] * b.r[0] - b.d[0] * b.r[2]; b.u[2] = -b.d[1] * b.r[0];
    return b.id;
  }
  // 맞은 자리에서 멈춰요 — 머리는 바로 사라지고, 지나온 꼬리만 마저 사그라들어요
  function endBolt(id, at) {
    const b = bolts.find((c) => c.live && c.id === id);
    if (!b) return;
    const along = at ? (at.x - b.o[0]) * b.d[0] + (at.y - b.o[1]) * b.d[1] + (at.z - b.o[2]) * b.d[2] : b.t * b.speed;
    b.stop = Math.max(0, Math.min(b.len, along));
    b.t = Math.max(b.t, b.stop / b.speed);
  }

  // 명중 표시: 1=별 하나, 2=나란한 두 별, 3=별+도는 네모 불씨, 4=불덩이, 5=겹친 큰 고리+네모로 솟는 왕관
  function mark(x, y, z, nx, ny, nz, lv, golden) {
    const fast = rapid && clock - shotAt < 1; // 쏘기를 멈추면 곧 원래 크기로
    const s = styleOf(lv, golden), q = fast ? Math.min(0.6, gapOf(x, y, z) * 0.035) : 1, f = farK(x, y, z) * q, k = calm ? 0.8 * f : f;
    const tx = Math.abs(ny) > 0.9 ? 1 : nz, tz = Math.abs(ny) > 0.9 ? 0 : -nx, tl = Math.hypot(tx, tz) || 1, ux = tx / tl, uz = tz / tl; // 면 위의 한 방향
    const wx = ny * uz, wy = nz * ux - nx * uz, wz = -ny * ux; // 면 위의 다른 방향
    const star = (kind, off, size, life) => flash(kind, x + right[0] * off * k, y + right[1] * off * k, z + right[2] * off * k, size * 0.45 * k, size * k, life, s.core, s.edge);
    const around = (n, r, out, size, life, rise) => { for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), c = Math.cos(a) / m, v = Math.sin(a) / m; // 네모난 둘레
      const px = ux * c + wx * v, py = wy * v, pz = uz * c + wz * v;
      P[piece(x + px * r * q, y + py * r * q, z + pz * r * q, (px * out + nx * rise) * q, (py * out + ny * rise) * q, (pz * out + nz * rise) * q, size * q, life, s.ramp) + DRAG] = 5;
    } };
    if (lv === 1) { star(STAR4, 0, 1.3, 0.14); around(some(6), 0.3, 6, 0.2, 0.3, 2); }
    else if (lv === 2) { star(STAR4, -0.7, 1.2, 0.14); star(STAR4, 0.7, 1.2, 0.14); around(some(8), 0.4, 7, 0.21, 0.3, 2); }
    else if (lv === 3) {
      star(STAR4, 0, 1.4, 0.14);
      Q[flash(RING, x, y, z, 0.7 * k, 1.85 * k, 0.26, s.core, s.edge) + ROLL] = Math.PI / 4;
      around(some(12), 0.5, 9, 0.27, 0.36, 2);
    } else if (lv === 4) {
      star(STAR8, 0, 1.9, 0.14);
      for (let i = 0, n = some(12); i < n; i++) { // 가운데를 비우고 퍼져서 맞은 것이 가려지지 않아요
        const a = (i / n) * Math.PI * 2, c = Math.cos(a) * 11 * q, v = Math.sin(a) * 11 * q;
        puff(x, y, z, ux * c + wx * v + nx * 2, wy * v + ny * 2, uz * c + wz * v + nz * 2, 0.62 * k, 0.28 + Math.random() * 0.12, s.ramp);
      }
      if (!fast) for (let i = some(3); i--;) puff(x, y, z, nx + rnd(1.6), 2.2, nz + rnd(1.6), 0.6, 0.75, SMOKE, 0.16);
    } else {
      star(STAR8, 0, 1.7, 0.13);
      for (let i = 0; i < (fast ? 1 : 2); i++) facing(flash(RING, x + nx * 0.12, y + ny * 0.12, z + nz * 0.12, 0.6 * k, (1.8 + i * 0.75) * k, 0.3, s.core, s.edge, i * 0.07), nx, ny, nz);
      around(some(14), 1.2, 9, 0.42, 0.42, 4);
    }
    if (golden) for (let i = some(5); i--;) glint(x + rnd(1.4) * k, y + rnd(1.3) * k, z + rnd(1.4) * k, 0.5 * k, 0.3, 0xfffaf0, 0xd98a1e, 0.04 + i * 0.05);
    return s;
  }
  // 블록에 맞음. mark:false면 그을음을 남기지 않아요 (맞은 블록이 바로 부서질 때)
  function impact(pos, normal, { level = 1, golden = false, color = 0x88756d, mark: scorch = true } = {}) {
    const lv = levelOf(level), n = normal || { x: 0, y: 1, z: 0 }, x = pos.x + n.x * 0.06, y = pos.y + n.y * 0.06, z = pos.z + n.z * 0.06;
    const s = mark(x + n.x * 0.12, y + n.y * 0.12, z + n.z * 0.12, n.x, n.y, n.z, lv, golden);
    if (scorch) { const o = facing(flash(SCORCH, x, y, z, 0.5 + lv * 0.1, 0.56 + lv * 0.1, 2.4, s.core, 0x42332f), n.x, n.y, n.z); Q[o + GRID] = 5; }
    for (let i = some(3 + lv); i--;) chip(x, y, z, n.x * 5 + rnd(3.4), n.y * 5 + rnd(3.4) + 2, n.z * 5 + rnd(3.4), 0.22 + Math.random() * 0.14, 0.8, color);
    for (let i = some(3 + lv); i--;) { const o = piece(x, y, z, n.x * 9 + rnd(5), n.y * 9 + rnd(5), n.z * 9 + rnd(5), 0.17, 0.32, s.ramp); P[o + GRAV] = 12; }
    glow(pos, s.glow, 0.3 + lv * 0.08, 260);
  }
  function zombieHit(pos, dir, { level = 1, golden = false, color = 0x609a43 } = {}) {
    const lv = levelOf(level), d = dir || { x: 0, y: 0, z: 1 }, { x, y, z } = pos;
    mark(x - d.x * 0.55, y - d.y * 0.55, z - d.z * 0.55, -d.x, -d.y, -d.z, lv, golden); // 쏜 사람 쪽 겉면에 보여 줘요
    for (let i = some(4 + lv); i--;) chip(x, y, z, d.x * 3 + rnd(4.5), 4 + rnd(2.5), d.z * 3 + rnd(4.5), 0.24 + Math.random() * 0.12, 0.7, color);
  }
  // 몸 모양 그대로 네모 조각이 되어 흩어져요
  function zombiePop(pos, { color = 0x609a43, scale = 1 } = {}) {
    const { x, y, z } = pos, s = scale;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      if (calm && (i + j) % 2) continue;
      const a = i & 1 ? 0.24 : -0.24, b = i & 2 ? 0.2 : -0.2, h = 0.2 + j * 0.42;
      chip(x + a * s, y + h * s, z + b * s, a * 21 + rnd(2), 4 + j * 1.7 + rnd(1.2), b * 21 + rnd(2), (j === 3 ? 0.6 : 0.48) * s, 0.95 + Math.random() * 0.3, color);
    }
    flash(STAR8, x, y + 0.9 * s, z, 1.1 * s, 2.5 * s, 0.15, 0xfffaf0, 0xffcf59);
    flash(RING, x, y + 0.9 * s, z, 0.8 * s, 2.7 * s, 0.3, 0xffefcf, color, 0.04);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; puff(x, y + 0.9 * s, z, Math.cos(a) * 9 * s, rnd(1.5), Math.sin(a) * 9 * s, 0.46 * s, 0.45, PUFF, 0.05); }
    for (let i = 0; i < 3; i++) Q[glint(x + (i - 1) * 0.95 * s, y + (1.7 + (i % 2) * 0.5) * s, z, 0.55 * s, 0.5, 0xfffaf0, 0xf6ac3e, 0.12 + i * 0.06) + VY] = 1.4;
  }

  // ----- 폭발: 뜨거운 심 → 계단 불덩이 → 땅을 훑는 고리 → 떨어지는 파편 → 솟는 연기 -----
  function explosion(pos, { radius = 2.6, color = PUFF } = {}) {
    // TNT가 줄줄이 터질 때: 번쩍임은 처음 한 번만, 나머지는 조금씩 늦게 작게 — 화면이 거듭 번쩍이지 않게
    if (clock - blastAt > 0.4) blastRun = 0;
    if (!blastRun) blastAt = clock;
    const run = blastRun++;
    if (run > 9) return;
    const { x, y, z } = pos, k = radius / 2.6, q = run ? 0.45 : 1, wait = run * 0.06, gy = floorAt(x, y, z);
    if (!run) {
      const most = Math.hypot(x - eye[0], y - eye[1], z - eye[2]) * 0.3; // 가까이서 터져도 화면을 하얗게 덮지 않아요
      flash(STAR8, x, y + 0.6 * k, z, Math.min(most, 2 * k), Math.min(most, (calm ? 2.6 : 4.3) * k), 0.13, 0xfffaf0, 0xffcf59);
      glow(pos, 0xffb24a, 1.7 * k, 480, 1.6 * k); // 땅에 붙은 불빛은 땅을 비추지 못해서 불덩이 가운데에 띄워요
    }
    for (let j = 0; j < 4; j++) for (let i = 0, n = some(Math.round([9, 8, 5, 2][j] * q)); i < n; i++) { // 네 층으로 쌓인 불덩이 — 아래는 넓고 붉게, 위는 좁고 뜨겁게
      const a = (i + Math.random() * 0.6 + j * 0.5) / n * Math.PI * 2, r = [2.35, 1.95, 1.25, 0.4][j] * k, size = (1.36 - j * 0.12 + rnd(0.2)) * k;
      const o = puff(x, y + 0.2, z, Math.cos(a) * r * 9, (0.25 + j * 1.05) * k * 9, Math.sin(a) * r * 9, size, 0.36 + j * 0.07 + Math.random() * 0.1, FIRE, wait + j * 0.012);
      P[o + DRAG] = 9; P[o + SY] = size * 0.85;
    }
    if (gy === gy) {
      flatRing(x, gy + 0.09, z, 1 * k, 5.6 * k, 0.45, 0xffefcf, 0xf0642a, wait);
      if (!run) {
        Q[flatRing(x, gy + 0.07, z, 0.6, 3.9 * k, 0.52, 0xffcf59, 0xc64937, 0.09) + GRID] = 5;
        const o = facing(flash(HALO, x, gy + 0.06, z, 3 * k, 6 * k, 0.5, 0xffcf59, 0xf0642a), 0, 1, 0); Q[o + COVER] = 0.35;
        const c = facing(flash(SCORCH, x, gy + 0.05, z, 2.1 * k, 2.4 * k, 3.2, 0xf6ac3e, 0x42332f), 0, 1, 0); Q[c + GRID] = 8;
      }
      for (let i = 0, n = some(Math.round(16 * q)); i < n; i++) { // 네모 고리를 따라 밀려 나는 흙먼지
        const a = (i + Math.random() * 0.7) / n * Math.PI * 2, m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), v = (16 + Math.random() * 6) * k, c = Math.cos(a) / m, s = Math.sin(a) / m;
        const o = puff(x + c * 0.6, gy + 0.2, z + s * 0.6, c * v, 1.5 + rnd(1), s * v, (0.42 + Math.random() * 0.3) * k, 0.55, color, wait + 0.03); P[o + DRAG] = 5; P[o + GRAV] = 5;
      }
    }
    for (let i = some(Math.round(18 * q)); i--;) chip(x + rnd(0.6), y + 0.5, z + rnd(0.6), rnd(9.5) * k, 8 + Math.random() * 8, rnd(9.5) * k, (0.3 + Math.random() * 0.34) * k, 1.3 + Math.random() * 0.5, i % 3 ? (i % 2 ? 0x905434 : 0x88756d) : 0x593531, wait + 0.07);
    for (let i = some(Math.round(10 * q)); i--;) { const o = piece(x, y + 0.4, z, rnd(11) * k, 7 + Math.random() * 8, rnd(11) * k, 0.24, 0.8, EMBER, wait); P[o + GRAV] = 14; }
    for (let i = some(run ? 2 : 11); i--;) {
      const o = puff(x + rnd(1.6) * k, y + 0.5 + Math.random() * 1.4 * k, z + rnd(1.6) * k, rnd(1.4), 3.2 + Math.random() * 2, rnd(1.4), (0.8 + Math.random() * 0.6) * k, 1 + Math.random() * 0.6, SMOKE, wait + 0.16 + Math.random() * 0.25);
      P[o + DRAG] = 0.7;
    }
  }
  // 심지: 톡톡 튀는 불똥과 작은 별
  function fuse(pos) {
    for (let i = rate(38); i--;) { const o = piece(pos.x, pos.y, pos.z, rnd(2.2), 2 + Math.random() * 2.5, rnd(2.2), 0.09, 0.34, EMBER); P[o + GRAV] = 14; }
    if (rate(13)) glint(pos.x + rnd(0.06), pos.y + 0.05, pos.z + rnd(0.06), 0.44, 0.15, 0xfffaf0, 0xf0642a);
    if (rate(6)) puff(pos.x, pos.y + 0.1, pos.z, rnd(0.4), 1.3, rnd(0.4), 0.16, 0.6, SMOKE);
  }

  // ----- 폭죽 -----
  function rocketTrail(pos) {
    for (let i = rate(90); i--;) { const o = piece(pos.x + rnd(0.15), pos.y - 0.3, pos.z + rnd(0.15), rnd(1), -3 - Math.random() * 3, rnd(1), 0.34, 0.5, GOLD); P[o + GRAV] = 3; }
    if (rate(20)) glint(pos.x, pos.y, pos.z, 0.9, 0.12);
    if (rate(14)) puff(pos.x, pos.y - 0.7, pos.z, rnd(0.5), -0.5, rnd(0.5), 0.5, 0.8, SMOKE);
  }
  // 커다란 블록 그림 → 그림을 두르며 퍼졌다 늘어지는 금빛 불꽃 → 양옆에 늦게 터지는 작은 꽃 → 반짝이며 스러지기
  function firework(pos, { colors, shape } = {}) {
    const a = (colors && colors[0]) || 0xe03e46, b = (colors && colors[1]) || 0xffcf59, art = ART[shape] ? shape : FW_SHAPES[Math.floor(Math.random() * FW_SHAPES.length)];
    const { x, y, z } = pos, far = Math.max(1, Math.min(1.8, Math.hypot(x - eye[0], y - eye[1], z - eye[2]) / 30)), cx = Math.cos(faceYaw), cz = -Math.sin(faceYaw); // 멀수록 크게 그려요
    flash(STAR8, x, y, z, 1.6 * far, (calm ? 2.4 : 3.6) * far, 0.15, 0xfffaf0, b);
    picture(art, x, y, z, 1.15 * far, a, b, 2, { sink: 0.35 });
    const ray = (px, py, pz, t, v, size, life, color, delay) => { // 보는 쪽을 향한 둥근 꽃잎 한 줄
      const u = Math.cos(t) * v, o = piece(px, py, pz, u * cx, Math.sin(t) * v, u * cz, size, life, color, delay);
      P[o + DRAG] = 2.2; P[o + GRAV] = 5; if (P[o + RAMP] < 0) P[o + RAMP] = -2;
    };
    for (let i = 0, n = some(28); i < n; i++) for (let j = 0; j < 3; j++) ray(x, y, z, (i / n) * Math.PI * 2, (21 - j * 1.8 - (i % 2) * 3.4) * far, (0.62 - j * 0.14) * far, 1.7 - j * 0.2, GOLD, 0.04 + j * 0.02);
    for (let k = -1; k < 2; k += 2) {
      const px = x + cx * k * 8 * far, py = y + 3 * far, pz = z + cz * k * 8 * far, late = k < 0 ? 0.45 : 0.7;
      flash(STAR8, px, py, pz, 0.6 * far, 1.5 * far, 0.14, 0xfffaf0, k < 0 ? a : b, late);
      for (let i = 0, n = some(14); i < n; i++) ray(px, py, pz, (i / n) * Math.PI * 2, (i % 2 ? 9 : 5.5) * far, 0.55 * far, 1, k < 0 ? a : b, late);
    }
    for (let i = some(16); i--;) glint(x + cx * rnd(8.5) * far, y + rnd(6.5) * far - 1, z + cz * rnd(8.5) * far, 1.1 * far, 0.32, 0xfffaf0, i % 2 ? b : 0xf6ac3e, 0.7 + i * 0.075);
    glow(pos, a, 0.6, 500);
  }

  // ----- 몸놀림 -----
  // 제트팩: 나란한 두 줄기 불꽃. dir은 불꽃이 뿜어지는 쪽(없으면 아래)
  function jet(pos, dir) {
    const dx = dir ? dir.x : 0, dy = dir ? dir.y : -1, dz = dir ? dir.z : 0;
    for (let i = rate(calm ? 120 : 84); i--;) {
      const side = i % 2 ? 0.17 : -0.17, v = 7 + Math.random() * 3;
      const o = piece(pos.x + right[0] * side, pos.y, pos.z + right[2] * side, dx * v + rnd(0.5), dy * v, dz * v + rnd(0.5), 0.24, 0.2 + Math.random() * 0.08, FIRE);
      P[o + PITCH] = P[o + WY] = P[o + WP] = 0; P[o + YAW] = faceYaw; P[o + SY] = 0.34;
    }
    if (rate(12)) puff(pos.x, pos.y + dy * 1.3, pos.z, rnd(1.2), -1.2, rnd(1.2), 0.3, 0.55, SMOKE);
  }
  // 이중 점프: 발밑에 납작한 구름 디딤돌
  function jump(pos) {
    for (let i = 0; i < 5; i++) {
      const o = piece(pos.x + (i === 1 ? 0.42 : i === 2 ? -0.42 : 0), pos.y - 0.05 - (i ? 0.05 : 0), pos.z + (i === 3 ? 0.42 : i === 4 ? -0.42 : 0), 0, -1.6, 0, 0.46, 0.38, PUFF);
      P[o + SY] = 0.15; P[o + YAW] = P[o + PITCH] = P[o + WY] = P[o + WP] = 0; P[o + DRAG] = 5;
    }
    flatRing(pos.x, pos.y - 0.08, pos.z, 0.4, 1.15, 0.28, 0xfffaf0, 0x83d3d9);
  }
  function land(pos, power = 0.5, color = 0xbda793) {
    const p = Math.max(0.2, Math.min(1.5, power)), n = some(Math.round(6 + p * 6));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, o = puff(pos.x + Math.cos(a) * 0.35, pos.y + 0.1, pos.z + Math.sin(a) * 0.35, Math.cos(a) * 5 * p, 1 + p, Math.sin(a) * 5 * p, 0.12 + p * 0.07 + Math.random() * 0.06, 0.4, i % 2 ? color : PUFF);
      P[o + DRAG] = 5; P[o + GRAV] = 5;
    }
    if (p > 0.6) flatRing(pos.x, pos.y + 0.07, pos.z, 0.4, 0.6 + p * 0.6, 0.3, 0xfffaf0, 0xbdb39e);
  }
  function step(pos, color = 0xbda793) {
    for (let i = some(2); i--;) P[chip(pos.x + rnd(0.12), pos.y + 0.08, pos.z + rnd(0.12), rnd(1), 1.6, rnd(1), 0.09, 0.35, color) + GRAV] = 12;
  }
  // 빠른 신발: 몸 뒤로 흐르는 바람 줄
  function speed(pos, dir) {
    for (let i = rate(15); i--;) {
      const side = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.45), o = flash(BEAM, pos.x + right[0] * side - dir.x, pos.y + 0.2 + Math.random() * 1.2, pos.z + right[2] * side - dir.z, 0.08, 0.06, 0.24, 0xfffaf0, 0x52b799);
      facing(o, dir.x, 0, dir.z, AXIS); Q[o + LONG] = 14; Q[o + GRID] = 1; Q[o + VX] = -dir.x * 3; Q[o + VZ] = -dir.z * 3;
    }
    if (rate(7)) puff(pos.x, pos.y + 0.1, pos.z, -dir.x * 2, 0.8, -dir.z * 2, 0.17, 0.35, PUFF);
  }

  // ----- 블록 -----
  function blockBreak(pos, color) {
    for (let i = 0; i < 8; i++) { // 블록이 여덟 토막으로 쪼개져요
      if (calm && i % 3) continue;
      const a = i & 1 ? 0.25 : -0.25, b = i & 2 ? 0.25 : -0.25, c = i & 4 ? 0.25 : -0.25;
      const o = chip(pos.x + a, pos.y + b, pos.z + c, a * 9 + rnd(0.8), 2.6 + b * 6 + rnd(1), c * 9 + rnd(0.8), 0.34, 0.75 + Math.random() * 0.2, color); P[o + YAW] = P[o + PITCH] = 0;
    }
    for (let i = some(6); i--;) chip(pos.x + rnd(0.4), pos.y + rnd(0.4), pos.z + rnd(0.4), rnd(3), 2 + rnd(2), rnd(3), 0.12, 0.6, color);
    for (let i = 0; i < nq; i++) { const o = i * NQ; if (Q[o + KIND] === SCORCH && Math.abs(Q[o] - pos.x) < 0.7 && Math.abs(Q[o + 1] - pos.y) < 0.7 && Math.abs(Q[o + 2] - pos.z) < 0.7) Q[o + AGE] = 1e3; } // 사라진 블록의 그을음도 지워요
  }
  function blockPlace(pos, color) {
    for (let i = 0; i < 2; i++) flatRing(pos.x, pos.y + (i ? 0.53 : -0.42), pos.z, 0.56, 0.86, 0.24, 0xfffaf0, i ? 0xffcf59 : 0xbe7747);
    for (let i = 0; i < 4; i++) chip(pos.x + (i & 1 ? 0.55 : -0.55), pos.y - 0.3, pos.z + (i & 2 ? 0.55 : -0.55), i & 1 ? 1.6 : -1.6, 2, i & 2 ? 1.6 : -1.6, 0.14, 0.4, color);
  }

  // ----- 보상·문항 -----
  const twinkle = (x, y, z, n, spread, edge) => { for (let i = some(n); i--;) Q[glint(x + rnd(spread), y + rnd(spread * 0.6), z + rnd(spread), 0.3, 0.4, 0xfffaf0, edge, 0.1 + i * 0.07) + VY] = 1; };
  const swirl = (x, y, z, n, r, rise, size, life, color) => { for (let i = 0; i < n; i++) { // 네모 둘레를 돌며 차례로 떠올라요
    const a = (i / n) * Math.PI * 2, m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    P[piece(x + Math.cos(a) / m * r, y, z + Math.sin(a) / m * r, 0, rise, 0, size, life, color, i * 0.03) + DRAG] = 1.2;
  } };
  // 정답: 커다란 체크 표시가 퍼져 나와요
  function quizCorrect(pos) {
    picture('check', pos.x, pos.y + 2, pos.z, 0.34, 0x7fc93e, 0xffcf59, 1.25);
    flatRing(pos.x, pos.y - 0.2, pos.z, 0.5, 2, 0.4, 0xffefcf, 0x9abc45);
    swirl(pos.x, pos.y, pos.z, some(12), 0.8, 4, 0.2, 0.7, GOLD);
    twinkle(pos.x, pos.y + 2, pos.z, 6, 1.6, 0xf6ac3e);
  }
  // 다시 풀어 고침: 흩어진 조각이 모여 체크 표시가 돼요
  function quizFixed(pos) {
    picture('check', pos.x, pos.y + 2, pos.z, 0.34, 0x52b799, 0x83d3d9, 1.45, { gather: true });
    flatRing(pos.x, pos.y - 0.2, pos.z, 2, 0.6, 0.4, 0xfffaf0, 0x52b799);
    twinkle(pos.x, pos.y + 2, pos.z, 5, 1.4, 0x52b799);
  }
  // 자리 옮김: 떠난 자리의 고리는 오므라들고, 디딤돌이 새 자리 쪽으로 통통 이어져요
  function quizMove(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, len = Math.hypot(dx, dy, dz) || 1, far = Math.min(len, 16);
    flatRing(from.x, from.y - 0.2, from.z, 1.5, 0.3, 0.35, 0xffefcf, 0xf6ac3e);
    for (let i = 1, n = calm ? 5 : 11; i <= n; i++) {
      const t = i / n * far / len, o = piece(from.x + dx * t, from.y + dy * t + 0.6 + Math.sin(i / n * Math.PI) * 1.8, from.z + dz * t, 0, 0.6, 0, 0.3, 0.45, GOLD, i * 0.045);
      P[o + YAW] = Math.atan2(dx, dz) + Math.PI / 4; P[o + PITCH] = P[o + WP] = 0;
    }
    for (let i = 0; i < 3; i++) flatRing(to.x, to.y - 0.3 + i * 0.7, to.z, 0.3, 1.3 - i * 0.25, 0.45, 0xfffaf0, 0x3191b1, 0.3 + i * 0.09);
    swirl(to.x, to.y, to.z, some(10), 0.7, 3, 0.18, 0.7, BLUE);
  }
  function pickup(pos, color = 0xffcf59) {
    glint(pos.x, pos.y, pos.z, 0.75, 0.22, 0xfffaf0, color);
    swirl(pos.x, pos.y - 0.3, pos.z, some(8), 0.45, 4.5, 0.15, 0.5, color);
    flatRing(pos.x, pos.y - 0.3, pos.z, 0.25, 0.85, 0.28, 0xfffaf0, color);
  }
  // 레벨 업: 몸을 훑고 올라가는 네모 고리 셋 + 머리 위 화살표
  function levelUp(pos) {
    for (let i = 0; i < 3; i++) Q[flatRing(pos.x, pos.y + 0.1, pos.z, 1.15, 0.95, 0.75, 0xfffaf0, 0xf6ac3e, i * 0.14) + VY] = 3.2;
    picture('up', pos.x, pos.y + 3.1, pos.z, 0.21, 0xf6ac3e, 0xffe27a, 1.3, { delay: 0.2 });
    swirl(pos.x, pos.y + 0.2, pos.z, some(16), 0.9, 5, 0.19, 0.9, GOLD);
    twinkle(pos.x, pos.y + 2.6, pos.z, 6, 1.4, 0xf6ac3e);
    glow(pos, 0xffd76a, 0.6, 600);
  }
  // 포털: 엇갈린 네모 고리가 기둥처럼 쌓여요. idle은 포털 위에 서 있는 동안의 작은 신호예요
  function portal(pos, color = 0x79e1dd, { idle = false } = {}) {
    if (idle) { if (rate(9)) Q[flatRing(pos.x, pos.y - 0.4, pos.z, 1, 0.75, 0.5, 0xfffaf0, color) + VY] = 3; return; }
    for (let i = 0; i < 6; i++) { const o = flatRing(pos.x, pos.y - 0.9 + i * 0.5, pos.z, 1.35, 0.5, 0.42, 0xfffaf0, color, i * 0.05); Q[o + ROLL] = (i % 2) * Math.PI / 4; Q[o + VY] = 1; }
    swirl(pos.x, pos.y - 0.9, pos.z, some(16), 0.8, 5, 0.2, 0.75, color);
    glow(pos, color, 0.6, 450);
  }
  // 총 강화: 머리 위에 새 단계 수만큼 별이 켜져요
  function gunUpgrade(pos, level) {
    const lv = levelOf(level), s = STYLES[lv - 1];
    for (let i = 0; i < lv; i++) {
      const off = (i - (lv - 1) / 2) * 0.72;
      Q[glint(pos.x + Math.cos(faceYaw) * off, pos.y + 2.7 + (1 - Math.abs(off) / 2) * 0.35, pos.z - Math.sin(faceYaw) * off, 0.46, 1.1, s.core, s.edge, 0.08 * i) + GRID] = 5;
    }
    flatRing(pos.x, pos.y + 0.1, pos.z, 0.4, 1.7, 0.4, s.core, s.edge);
    swirl(pos.x, pos.y + 0.2, pos.z, some(14), 0.8, 5, 0.2, 0.7, s.ramp);
    glow(pos, s.glow, 0.6, 500);
  }
  // 예전 burst()와 같은 뜻 — 색 조각을 위로 흩뿌려요
  function burst(pos, color, count = 14, size = 1) {
    for (let i = count > 2 ? some(count) : count; i--;) {
      const o = piece(pos.x, pos.y, pos.z, rnd(3), Math.random() * 6 + 2, rnd(3), 0.14 * (size === 1 ? 0.7 + Math.random() * 0.9 : size * 6), 0.7 + Math.random() * 0.4, color);
      P[o + GRAV] = 18; P[o + HITS] = 1;
    }
  }

  // ---------- 그리기 ----------
  function rampColor(ramp, t) { // 색은 부드럽게 섞지 않고 한 칸씩 넘어가요
    const r = RAMPS[ramp], i = Math.min(r.length / 3 - 1, Math.max(0, Math.floor(t * r.length / 3))) * 3, k = ramp === SMOKE || ramp === PUFF ? matter : 1;
    col[0] = r[i] * k; col[1] = r[i + 1] * k; col[2] = r[i + 2] * k;
  }
  function updatePieces(dt) {
    for (let i = 0; i < np; i++) {
      const o = i * NP;
      P[o + AGE] += dt;
      const age = P[o + AGE], life = P[o + LIFE];
      if (age >= life) { np--; if (i < np) P.copyWithin(o, np * NP, np * NP + NP); i--; continue; } // 빈칸은 맨 뒤 것으로 메워요
      if (age < 0) continue;
      const drag = P[o + DRAG], keep = drag ? Math.exp(-drag * dt) : 1, go = drag ? (1 - keep) / drag : dt;
      P[o + VY] -= P[o + GRAV] * dt;
      P[o] += P[o + VX] * go; P[o + 1] += P[o + VY] * go; P[o + 2] += P[o + VZ] * go;
      P[o + VX] *= keep; P[o + VY] *= keep; P[o + VZ] *= keep;
      P[o + YAW] += P[o + WY] * dt; P[o + PITCH] += P[o + WP] * dt;
      if (P[o + HITS] && P[o + VY] < 0) bounce(o);
      const t = age / life, s = P[o + GROW] ? Math.min(1, 0.45 + t * 2.6) * Math.min(1, (1 - t) * 2.2) : Math.min(1, (1 - t) * 3.2);
      if (P[o + RAMP] < 0) { const k = P[o + RAMP] === -2 ? 1 : matter; col[0] = P[o + R] * k; col[1] = P[o + G] * k; col[2] = P[o + B] * k; } else rampColor(P[o + RAMP], t);
      if (ns >= SOLID_CAP) continue;
      const ex = P[o] - eye[0], ey = P[o + 1] - eye[1], ez = P[o + 2] - eye[2], gap = ex * ex + ey * ey + ez * ez, near = gap < 16 ? Math.max(0, gap / 14 - 0.15) : 1; // 카메라 코앞의 조각은 작게 — 화면을 가리지 않아요
      const cy = Math.cos(P[o + YAW]), sy = Math.sin(P[o + YAW]), cp = Math.cos(P[o + PITCH]), sp = Math.sin(P[o + PITCH]);
      const m = ns * 16, c = ns++ * 3, w = P[o + SX] * s * near, h = P[o + SY] * s * near, d = P[o + SZ] * s * near;
      M[m] = cy * w; M[m + 1] = 0; M[m + 2] = -sy * w;
      M[m + 4] = sy * sp * h; M[m + 5] = cp * h; M[m + 6] = cy * sp * h;
      M[m + 8] = sy * cp * d; M[m + 9] = -sp * d; M[m + 10] = cy * cp * d;
      M[m + 12] = P[o]; M[m + 13] = P[o + 1]; M[m + 14] = P[o + 2]; M[m + 15] = 1;
      C[c] = col[0]; C[c + 1] = col[1]; C[c + 2] = col[2];
    }
  }
  // 떨어지는 조각만, 새 칸에 들어설 때만 바닥 높이를 물어봐요
  function bounce(o) {
    const cell = Math.round(P[o]) * 1000 + Math.round(P[o + 2]);
    if (P[o + CELL] !== cell) { P[o + CELL] = cell; P[o + FLOOR] = floorAt(P[o], P[o + 1], P[o + 2]); }
    const half = P[o + SY] / 2, deep = P[o + FLOOR] + half - P[o + 1];
    if (!(deep > 0)) return;
    if (deep > 0.8 + half) { P[o + VX] *= -0.4; P[o + VZ] *= -0.4; P[o] += P[o + VX] * 0.05; P[o + 2] += P[o + VZ] * 0.05; return; } // 벽에 부딪혔어요
    P[o + 1] += deep; P[o + VX] *= 0.5; P[o + VZ] *= 0.5; P[o + WY] *= 0.4; P[o + WP] *= 0.4;
    if (P[o + VY] < -3.5) { P[o + VY] *= -0.36; return; }
    P[o + VX] = P[o + VY] = P[o + VZ] = P[o + GRAV] = P[o + HITS] = P[o + WY] = P[o + WP] = 0; // 납작하게 눕혀 멈춰요
    P[o + PITCH] = Math.round(P[o + PITCH] / Math.PI) * Math.PI;
  }

  // 빛 조각 하나를 그릴 목록에 적어요
  function quad(kind, x, y, z, ax, ay, az, gx, bx, by, bz, gy, seed, old, cover, from, c, e) {
    if (nl >= QUAD_CAP) return;
    const o = nl++ * 20;
    L[o] = x; L[o + 1] = y; L[o + 2] = z; L[o + 3] = kind + seed;
    L[o + 4] = ax; L[o + 5] = ay; L[o + 6] = az; L[o + 7] = gx;
    L[o + 8] = bx; L[o + 9] = by; L[o + 10] = bz; L[o + 11] = gy;
    L[o + 12] = from[c]; L[o + 13] = from[c + 1]; L[o + 14] = from[c + 2]; L[o + 15] = old;
    L[o + 16] = from[e]; L[o + 17] = from[e + 1]; L[o + 18] = from[e + 2]; L[o + 19] = cover;
  }
  function ageFlashes(dt) {
    for (let i = 0; i < nq; i++) {
      const o = i * NQ;
      Q[o + AGE] += dt;
      if (Q[o + AGE] >= Q[o + LIFE]) { nq--; if (i < nq) Q.copyWithin(o, nq * NQ, nq * NQ + NQ); i--; continue; }
      if (Q[o + AGE] >= 0) { Q[o] += Q[o + VX] * dt; Q[o + 1] += Q[o + VY] * dt; Q[o + 2] += Q[o + VZ] * dt; }
    }
  }
  function drawFlashes(layer) {
    for (let i = 0; i < nq; i++) {
      const o = i * NQ;
      if (Q[o + LAYER] !== layer || Q[o + AGE] < 0) continue;
      const t = Q[o + AGE] / Q[o + LIFE], u = 1 - t, s = Q[o + S0] + (Q[o + S1] - Q[o + S0]) * (1 - u * u * u), l = s * Q[o + LONG], g = Q[o + GRID], mode = Q[o + MODE];
      const nx = Q[o + NX], ny = Q[o + NY], nz = Q[o + NZ];
      let ax, ay, az, bx, by, bz;
      if (mode === FACE) { ax = right[0]; ay = right[1]; az = right[2]; bx = up[0]; by = up[1]; bz = up[2]; }
      else if (mode === PLANE) {
        if (Math.abs(ny) > 0.9) { ax = 1; ay = 0; az = 0; bx = 0; by = 0; bz = 1; }
        else { const h = Math.hypot(nx, nz); ax = nz / h; ay = 0; az = -nx / h; bx = ny * az; by = nz * ax - nx * az; bz = -ny * ax; }
      } else {
        ax = nx; ay = ny; az = nz;
        const ex = eye[0] - Q[o], ey = eye[1] - Q[o + 1], ez = eye[2] - Q[o + 2];
        bx = ny * ez - nz * ey; by = nz * ex - nx * ez; bz = nx * ey - ny * ex;
        const h = Math.hypot(bx, by, bz) || 1; bx /= h; by /= h; bz /= h;
      }
      if (Q[o + ROLL]) {
        const c = Math.cos(Q[o + ROLL]), n = Math.sin(Q[o + ROLL]), x = ax, y = ay, z = az;
        ax = x * c + bx * n; ay = y * c + by * n; az = z * c + bz * n; bx = bx * c - x * n; by = by * c - y * n; bz = bz * c - z * n;
      }
      quad(Q[o + KIND], Q[o], Q[o + 1], Q[o + 2], ax * l, ay * l, az * l, Math.round(g * Q[o + LONG]), bx * s, by * s, bz * s, g, Q[o + SEED], t, Q[o + COVER], Q, o + CR, o + ER);
    }
  }

  // ----- 총알 그리기 -----
  // 길 위의 점은 "머리가 지나간 뒤 흐른 시간"(age)만큼 식어요. 꼬리는 tail초 뒤에 사라져요
  const boltRgb = new Float32Array(6);
  function beam(b, a0, a1, side, lift, wide, cell, cover, seed) { // 길 위 a0~a1칸을 잇는 불꽃 줄기
    const len = a1 - a0;
    if (len < 0.05) return;
    if (b.slim) wide *= b.skip ? 0.35 : 0.6;
    const m = (a0 + a1) / 2, { o, d, r, u } = b, x = o[0] + d[0] * m + r[0] * side + u[0] * lift, y = o[1] + d[1] * m + u[1] * lift, z = o[2] + d[2] * m + r[2] * side + u[2] * lift;
    const ex = eye[0] - x, ey = eye[1] - y, ez = eye[2] - z;
    let bx = d[1] * ez - d[2] * ey, by = d[2] * ex - d[0] * ez, bz = d[0] * ey - d[1] * ex;
    const h = Math.hypot(bx, by, bz) || 1; bx *= wide / h; by *= wide / h; bz *= wide / h;
    quad(BEAM, x, y, z, d[0] * len / 2, d[1] * len / 2, d[2] * len / 2, Math.max(2, Math.round(len / cell / 2)), bx, by, bz, 3, seed, 0, cover, boltRgb, 0, 3);
  }
  function box(b, along, side, lift, w, h, len, ramp, t, r = b.r, u = b.u) { // 진행 방향에 맞춰 놓인 상자
    if (ns >= SOLID_CAP) return;
    rampColor(ramp, t);
    const { o, d } = b, m = ns * 16, c = ns++ * 3;
    for (let i = 0; i < 3; i++) {
      M[m + i] = r[i] * w; M[m + 4 + i] = u[i] * h; M[m + 8 + i] = d[i] * len;
      M[m + 12 + i] = o[i] + d[i] * along + r[i] * side + u[i] * lift; C[c + i] = col[i];
    }
    M[m + 15] = 1;
  }
  const gapTo = (b, a) => Math.hypot(b.o[0] + b.d[0] * a - eye[0], b.o[1] + b.d[1] * a - eye[1], b.o[2] + b.d[2] * a - eye[2]);
  // 연달아 쏠 때(slim): 줄기는 가늘게, 눈에서 7칸(skip)부터 그리고, 장식은 9칸을 지나서 달아요 — 눈앞의 큰 불꽃이 깜빡이지 않게
  // 길에 일정한 간격으로 남은 것들: fn(총알, 길 위 거리, 식은 정도 0~1, 번호)
  function along(b, gap, back, front, fn) {
    if (calm || b.remote) gap *= 2.4;
    if (b.slim) back = Math.max(back, 9);
    for (let k = Math.max(1, Math.ceil(back / gap)), n = 0; k * gap <= front && n < 40; k++, n++) {
      const t = (b.t - k * gap / b.speed) / b.style.tail;
      if (t >= 0 && t < 1) fn(b, k * gap, t, k);
    }
  }
  const ember = (b, a, t, k) => { const w = 0.3 * (1 - t); box(b, a, Math.sin(k * 5.1) * 0.22 * (1 + t), Math.cos(k * 3.7) * 0.18 + t * 0.3, w, w, w, b.style.ramp, t); };
  const coil = (b, a, t, k) => { // 네모의 네 변을 하나씩 놓으며 축을 감아요 — 뒤에서 보면 네모난 용수철
    const e = k % 4, h = 0.62 * (1 + t * 0.7) * Math.min(1, 0.4 + a * 0.12), w = 0.22 * (1 - t * 0.5), l = 2 * h + w, flat = e % 2 === 0, off = e < 2 ? h : -h, n = b.remote ? 1 : 2;
    for (let i = 0; i < n; i++) { // 한 변은 불씨 두 토막
      const p = n === 1 ? 0 : (i - 0.5) * l * 0.54, q = n === 1 ? l : l * 0.42;
      box(b, a + i * 0.4, flat ? p : off, flat ? off : p, flat ? q : w, flat ? w : q, 0.4, b.style.ramp, 0.2 + t * 0.75, b.r2, b.u2);
    }
  };
  const lump = (b, a, t, k) => { const w = (t < 0.4 ? 0.74 : 0.56) * (1 - t * 0.6); box(b, a, Math.sin(k * 2.4) * 0.22, Math.cos(k * 4.1) * 0.18 + t * 0.4, w, w, w, b.style.ramp, 0.3 + t * 0.7); };
  const hoop = (b, a, t, k) => {
    const h = (0.66 + t * 0.95) * Math.min(1, 0.5 + a * 0.06), { o, d, r, u } = b;
    quad(RING, o[0] + d[0] * a, o[1] + d[1] * a, o[2] + d[2] * a, r[0] * h, 0, r[2] * h, 7, u[0] * h, u[1] * h, u[2] * h, 7, (k * 0.31) % 0.95, t * 0.8, 0.95, boltRgb, 0, 3);
  };
  const star = (b, a, t, k) => { // 황금 총알: 길에 별이 반짝
    const g = 0.62 * Math.sin(Math.min(1, t * 1.3) * Math.PI) * Math.max(1, gapTo(b, a) * 0.04), w = Math.sin(k * 2.7) * 0.4, { o, d, r } = b;
    if (g > 0.02) quad(STAR4, o[0] + d[0] * a + r[0] * w, o[1] + d[1] * a + Math.cos(k * 1.9) * 0.35, o[2] + d[2] * a + r[2] * w, right[0] * g, right[1] * g, right[2] * g, 4, up[0] * g, up[1] * g, up[2] * g, 4, 0.5, 0, 0.95, boltRgb, 0, 3);
  };
  function drawBolt(b) {
    const { style: s, level: lv } = b, reach = b.t * b.speed, head = Math.min(reach, b.stop), back = Math.max(b.skip, reach - s.tail * b.speed);
    if (back >= b.stop) { b.live = false; return; }
    const far = gapTo(b, head);
    if (Math.min(far, gapTo(b, back)) > BOLT_SEEN) { // 멀어지고 있으면 다시 보일 일이 없으니 자리를 비워요
      if ((b.o[0] + b.d[0] * back - eye[0]) * b.d[0] + (b.o[1] + b.d[1] * back - eye[1]) * b.d[1] + (b.o[2] + b.d[2] * back - eye[2]) * b.d[2] > 0) b.live = false;
      return;
    }
    for (let i = 0; i < 3; i++) { const sh = 16 - i * 8; boltRgb[i] = LIN[s.core >> sh & 255]; boltRgb[3 + i] = LIN[s.edge >> sh & 255]; }
    const fly = reach < b.stop && reach >= b.skip, big = Math.max(1, Math.min(4, far * 0.03)) * (b.skip ? 0.7 : 1), front = Math.max(back, head - (fly ? 0.3 : 0));
    const seed = calm ? b.seed * 0.9 : (Math.floor(b.t * 20) * 0.37 + b.seed) % 1 * 0.95; // 불꽃 결은 1초에 스무 번만 바꿔요
    if (lv === 1) { // 불씨 한 발
      beam(b, back, front, 0, 0, 0.36, 0.6, 0.95, seed);
      along(b, 2.2, back, front, ember);
      if (fly) { box(b, head, 0, 0, 0.62 * big, 0.62 * big, 1, s.ramp, 0.45); box(b, head + 0.2, 0, 0, 0.4 * big, 0.4 * big, 1, s.ramp, 0); }
    } else if (lv === 2) { // 나란한 두 줄기
      for (let i = -1; i < 2; i += 2) {
        beam(b, back, front, i * 0.42, 0, 0.29, 0.6, 0.95, i < 0 ? seed : 0.95 - seed);
        if (fly) { box(b, head, i * 0.42 * big, 0, 0.5 * big, 0.5 * big, 1.2, s.ramp, 0.45); box(b, head + 0.25, i * 0.42 * big, 0, 0.32 * big, 0.32 * big, 1, s.ramp, 0); }
      }
    } else if (lv === 3) { // 곧은 축을 네모나게 감는 불씨
      beam(b, back, front, 0, 0, 0.28, 0.6, 0.95, seed);
      const c = Math.cos(calm ? 0 : b.t * 5), n = Math.sin(calm ? 0 : b.t * 5); // 용수철 전체가 천천히 돌아요
      for (let i = 0; i < 3; i++) { b.r2[i] = b.r[i] * c + b.u[i] * n; b.u2[i] = b.u[i] * c - b.r[i] * n; }
      along(b, 1.5, back, front, coil);
      if (fly) { box(b, head, 0, 0, 0.66 * big, 0.66 * big, 1.1, s.ramp, 0.5, b.r2, b.u2); box(b, head + 0.2, 0, 0, 0.42 * big, 0.42 * big, 1.1, s.ramp, 0); }
    } else if (lv === 4) { // 굵은 계단 꼬리를 단 불덩이
      beam(b, back, front, 0, 0, 0.6, 0.8, 0.95, seed);
      along(b, 2.2, back, front, lump);
      if (fly) {
        const h = Math.min(big, 2) * (b.slim ? 0.8 : 1.35);
        for (let i = 6; i > 0; i--) if (head - i * 1.1 > b.skip) { const w = (0.82 - i * 0.11) * h; box(b, head - i * 1.1, 0, 0, w, w, 1.12, s.ramp, 0.12 + i * 0.12); }
        box(b, head, 0, 0, 1.05 * h, 0.62 * h, 0.7, s.ramp, 0.4); box(b, head, 0, 0, 0.62 * h, 1.05 * h, 0.7, s.ramp, 0.4);
        box(b, head, 0, 0, 0.84 * h, 0.84 * h, 0.95, s.ramp, 0.2); box(b, head + 0.2, 0, 0, 0.5 * h, 0.5 * h, 0.9, s.ramp, 0);
      }
    } else { // 하얗게 달아오른 창 + 지나온 길에 남는 네모 고리
      beam(b, back, front, 0, 0, 0.52, 1, 0.95, seed);
      along(b, 5, back, front, hoop);
      if (fly) { box(b, head - 0.6, 0, 0, 0.36 * big, 0.36 * big, 3.4, s.ramp, 0); const w = (b.slim ? 0.8 : 1.3) * big; box(b, head - 0.8, 0, 0, w, 0.26 * big, 0.8, s.ramp, 0.7); box(b, head - 0.8, 0, 0, 0.26 * big, w, 0.8, s.ramp, 0.7); }
    }
    if (b.golden) along(b, 4.5, back, front, star);
  }

  // ---------- 매 프레임 ----------
  function send(attr, n) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n); attr.needsUpdate = true; }
  function update(dt, camera) {
    clock += dt; lastDt = dt;
    if (camera) {
      const p = camera.position, { x, y, z, w } = camera.quaternion;
      eye[0] = p.x; eye[1] = p.y; eye[2] = p.z;
      right[0] = 1 - 2 * (y * y + z * z); right[1] = 2 * (x * y + z * w); right[2] = 2 * (x * z - y * w);
      up[0] = 2 * (x * y - z * w); up[1] = 1 - 2 * (x * x + z * z); up[2] = 2 * (y * z + x * w);
      faceYaw = Math.atan2(-right[2], right[0]);
    }
    ns = nl = 0;
    if (np) updatePieces(dt);
    if (nq) { ageFlashes(dt); drawFlashes(0); drawFlashes(1); }
    for (const b of bolts) if (b.live) { b.t += dt; drawBolt(b); }
    if (nq) drawFlashes(2); // 밝은 별은 맨 위에
    solids.count = ns; solids.visible = ns > 0;
    if (ns) { send(solids.instanceMatrix, ns * 16); send(solids.instanceColor, ns * 3); }
    quadGeo.instanceCount = nl; quads.visible = nl > 0;
    if (nl) send(quadBuf, nl * 20);
  }
  function setCalm(on) { calm = !!on; }
  function setDetail(k) { detail = Math.max(0.35, Math.min(1, k)); }
  // 밤에는 흙·연기 조각을 어둡게 (0=밤, 1=낮). 불꽃은 그대로 밝아요
  function setBright(k) { matter = 0.32 + 0.68 * Math.max(0, Math.min(1, k)); }
  function stats() {
    let flying = 0;
    for (const b of bolts) if (b.live) flying++;
    return { live: np + nq + flying, pieces: np, flashes: nq, bolts: flying, drawCalls: (solids.visible ? 1 : 0) + (quads.visible ? 1 : 0) };
  }
  function clear() {
    np = nq = ns = nl = 0; blastRun = 0; blastAt = -1;
    for (const b of bolts) b.live = false;
    solids.count = 0; quadGeo.instanceCount = 0; solids.visible = quads.visible = false;
  }
  function dispose() {
    clear();
    scene.remove(solids, quads);
    solids.dispose(); boxGeo.dispose(); solidMat.dispose(); quadGeo.dispose(); quadMat.dispose();
  }

  return {
    muzzle, bolt, endBolt, impact, zombieHit, zombiePop, explosion, fuse, rocketTrail, firework,
    jet, jump, land, step, speed, blockBreak, blockPlace,
    quizCorrect, quizFixed, quizMove, pickup, levelUp, portal, gunUpgrade, burst,
    update, setCalm, setDetail, setBright, stats, clear, dispose,
  };
}
