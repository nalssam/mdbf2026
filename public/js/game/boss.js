// BlockQuest 거대 보스 "쿵쿵 대왕"의 행동 — 온 맵을 뛰어다니며 끈질기게 괴롭히지만, 모든 공격은 미리 보이고 피할 수 있어요
// · 생각은 아래의 순수 함수(고르기·착지 자리·고리 판정)에 모아 두어 브라우저 없이 검사해요
// · 시간은 모두 update(dt)로만 흘러요. 문제를 읽는 동안(world.hold)에는 아무 시계도 가지 않고 그대로 멈춰요
//   문제를 읽고 난 뒤(world.mercy)에는 하던 공격을 거두고, 가방·메뉴를 닫았을 때는 멈춘 데서 그대로 이어요
// · world: groundAt(x, z) = 그 칸에 섰을 때 발 높이(맨 위 블록 + 0.5, 허공이면 null) / hillAt(x, z) = 자연 땅 블록의 y(엔진과 같은 정수)
//   flatSpot(x, z, r) = 평평해서 설 수 있는지 / spawnAt() = 처음 나타날 자리 / hurt(피해, 온 자리, {ring}) = 방어력을 빼고 무적이면 막는 것은 엔진의 몫
//   nearQuiz(x, z, r) = r칸 안에 풀지 않은 문항이 있는지 / might() = 레벨의 힘 × 든 총의 세기(1단계 소총이 1)
import * as BM from './boss-model.js';

export const BOSS_NAME = '쿵쿵 대왕';
export const BOSS = {
  first: 70, afterDefeat: 150, afterDown: 45, afterLeave: 150, // 나타나기까지 (초)
  warn: 4.2, tell: 0.9, lock: 0.5,  // 예고. 표시가 따라오다가 뛰기 lock초 전에 멈춰요
  leapMax: 26, rest: 1.4, slamR: 3.6, slamRing: 8, stompR: 9, ringSpeed: 9, boulderR: 2.6, boulderT: 1.1, chargeLen: 13, chargeSpeed: 11,
  boulderAir: 3.5, // 날고 있는 학생에게 던진 바위는 조금 더 넓게 부서져요
  slam: 18, ring: 12, boulder: 14, charge: 14, cap: 0.35, walk: 3, // 피해는 최대 체력 100 기준 — 체력이 자라면 같은 비율로 아파요
  steady: 12, guard: 0.1, // 폭죽에 어질어질한 뒤 다음 폭죽을 버티는 시간(초), 안전한 곳에서 쏜 총알이 주는 피해의 비율
  grace: 1.5, quizGap: 7, quizRoom: 5.7, edge: 66, // 읽기가 끝난 뒤 봐주는 시간(초), 학생이 선 문항 고리에서 더 떨어지는 거리, 다른 문항을 비워 두는 거리(몸 폭 + 문항을 여는 거리), 맵 끝
};
const THREATS = new Set(['stompL', 'stompR', 'lift', 'throw', 'brace', 'charge']);

// ---------- 순수 규칙 ----------
// 센 총을 든 학생에게는 그만큼 튼튼해서, 어느 레벨에서든 몇 번의 공격을 주고받아요. 총을 올린 보람이 남게 세기보다는 덜 늘어요
export const bossHp = (level, might = 1) => Math.round(Math.max(900 + 45 * Math.max(1, Math.min(100, Math.round(level) || 1)), 945 * Math.max(1, might) ** 0.97));
export const capDamage = (dmg, maxHp) => Math.min(dmg, Math.floor(maxHp * BOSS.cap)); // 한 번에 체력의 35%를 넘지 않아요
export const stageOf = (hp, maxHp) => (hp > maxHp * 0.66 ? 0 : hp > maxHp * 0.33 ? 1 : 2);

// 다음 행동 고르기. 순서대로 돌아가되 지금 거리에서 말이 되는 것만 해요
// 바위·돌진 차례인데 너무 가까우면 먼저 뒤로 껑충 물러나요(hop) → 한자리에 붙어 있지 않고 이리저리 뛰어다녀요
// s = { dist, high 높은 곳, air 공중, perch 옆에 설 자리, turn 지금까지 공격 수, roared 이번에 포효했는지, hopped 방금 물러났는지 }
export const ROTATION = ['slam', 'stomp', 'boulder', 'roar', 'charge'];
export function nextAttack(s) {
  if (s.dist > BOSS.leapMax + (s.high || s.air ? 4 : 0)) return 'approach'; // 너무 멀면 먼저 뛰어서 다가가요
  if (s.high || s.air) { // 땅의 고리가 닿지 않는 곳: 바위를 던지고, 평평한 자리가 있으면 번갈아 옆으로 뛰어올라요
    if (s.high && !s.air && s.perch && s.turn % 2 === 0) return 'slam';
    return 'boulder';
  }
  const fits = { slam: s.dist <= BOSS.leapMax, stomp: s.dist <= 10, boulder: s.dist >= 7, roar: !s.roared && s.turn >= 2 && s.dist <= 24, charge: s.dist >= 7 && s.dist <= 17 };
  for (let i = 0; i < ROTATION.length; i++) {
    const a = ROTATION[(s.turn + i) % ROTATION.length];
    if (fits[a]) return a;
    if (!s.hopped && s.dist < 7 && (a === 'boulder' || a === 'charge')) return 'hop';
  }
  return 'slam';
}
// 도약의 k(0~1)째 자리. 오를 때는 솟구치고 꼭대기에서 잠깐 머문 뒤 무겁게 내리꽂혀요
export function arcAt(a, b, lift, k, out = {}) {
  const flat = k * k * (3 - 2 * k), h = k < 0.55 ? 1 - Math.pow(1 - k / 0.55, 2) : 1 - Math.pow((k - 0.55) / 0.45, 2.4);
  const top = Math.max(a.y, b.y) + lift;
  out.x = a.x + (b.x - a.x) * flat; out.z = a.z + (b.z - a.z) * flat;
  out.y = k < 0.55 ? a.y + (top - a.y) * h : b.y + (top - b.y) * h;
  return out;
}
// 퍼지는 고리가 이번 프레임에 발밑을 지나갔는지 — 뛰어올랐거나(발이 0.5 넘게 떠 있으면) 높이가 다르면 지나가요
export const ringHits = (r0, r1, dist, dy, grounded, band = 0.35) => grounded && Math.abs(dy) <= 1.6 && dist >= r0 - band && dist <= r1 + band;
// 몸이 들어가면 안 되는 자리인지: 성(몸 폭 여유), 문항의 안전 고리, 맵 끝, 허공
const SIDES = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
export function barred(world, x, z, safe = null, room = 4) {
  if (Math.abs(x) > BOSS.edge || Math.abs(z) > BOSS.edge) return true;
  if (safe && Math.hypot(x - safe.x, z - safe.z) < safe.r + BOSS.quizGap - 1) return true;
  if (world.nearQuiz(x, z, BOSS.quizRoom)) return true; // 아직 안 푼 문항을 깔고 앉지 않아요
  for (const [a, b] of SIDES) if (world.inKeep(Math.round(x + a * room), Math.round(z + b * room))) return true;
  return world.groundAt(Math.round(x), Math.round(z)) === null;
}
// 그 자리에 섰을 때의 발 높이와 걸리는 정도(나무·건물이 있는 칸, 허공인 칸)
// 평소에는 자연 땅에 서고(나무 위에 올라서지 않아요), 낮고 평평한 마당이면 그 위에 서요
export function footing(world, x, z) {
  let top = -Infinity, low = Infinity, hill = -Infinity, block = 0, holes = 0;
  for (const [a, b] of SIDES) {
    const cx = Math.round(x + a * BM.BOSS_SIZE.foot), cz = Math.round(z + b * BM.BOSS_SIZE.foot), g = world.groundAt(cx, cz), h = world.hillAt(cx, cz) + 0.5;
    if (g === null) { holes++; continue; }
    top = Math.max(top, g); low = Math.min(low, g); hill = Math.max(hill, h);
    if (g - h > 1.1) block++;
  }
  if (top === -Infinity) return null;
  if (top - low <= 1.1 && top - hill <= 2.6) return { y: top, block: 0, holes };
  return { y: hill, block, holes };
}
// 목표 둘레에서 가장 알맞은 착지 자리 {x, y, z} 또는 null. 가깝고, 나무·건물에 덜 걸리고, 금지 구역이 아닌 곳
// high = 높은 곳의 학생 옆으로 뛰어오를 때: 평평한 3×3칸만 고르고, 바로 위보다는 다섯 칸쯤 옆을 좋아해요
const SPOTS = [[0, 0]];
for (const r of [2.5, 5, 7.5, 10]) for (let i = 0; i < 8; i++) { const a = (i + (r === 5 || r === 10 ? 0.5 : 0)) * Math.PI / 4; SPOTS.push([Math.sin(a) * r, Math.cos(a) * r]); }
export function pickLanding(world, want, { from = want, safe = null, high = false, far = high ? 7.6 : 10, max = Infinity } = {}) {
  let best = null, score = Infinity;
  for (const [dx, dz] of SPOTS) {
    const d = Math.hypot(dx, dz), x = want.x + dx, z = want.z + dz;
    if (d > far || Math.hypot(x - from.x, z - from.z) > max || barred(world, x, z, safe)) continue;
    if (high && (!d || !world.flatSpot(Math.round(x), Math.round(z), 1))) continue;
    const f = high ? { y: world.groundAt(Math.round(x), Math.round(z)), block: 0, holes: 0 } : footing(world, x, z);
    if (!f || f.holes > 3 || (high && Math.abs(f.y - want.y) > 3)) continue;
    const s = (high ? Math.abs(d - 5) : d) + f.block * 0.9 + f.holes * 2 + Math.hypot(x - from.x, z - from.z) * 0.02;
    if (s < score) { score = s; best = { x, y: f.y, z }; }
  }
  return best;
}
// 멀리 있는 목표로 한 번에 갈 수 있는 자리. 성처럼 가로막는 곳은 옆으로 돌아가요
export function hopToward(world, from, to, safe = null) {
  const d = Math.hypot(to.x - from.x, to.z - from.z), head = Math.atan2(to.x - from.x, to.z - from.z);
  let best = null, score = Infinity;
  for (const r of [Math.min(d, BOSS.leapMax), BOSS.leapMax * 0.6]) for (let i = -6; i <= 6; i++) {
    const a = head + i * 0.3, x = from.x + Math.sin(a) * r, z = from.z + Math.cos(a) * r;
    if (barred(world, x, z, safe)) continue;
    const f = footing(world, x, z);
    if (!f || f.holes > 3) continue;
    const s = Math.hypot(to.x - x, to.z - z) + f.block + f.holes * 2;
    if (s < score) { score = s; best = { x, y: f.y, z }; }
  }
  return best;
}
// 학생에게서 열두 칸쯤 떨어진 자리로 물러나요. turn으로 방향을 바꿔 가며 이리저리
export function hopAway(world, from, p, turn = 0) {
  const head = Math.atan2(from.x - p.x, from.z - p.z);
  for (const i of [1, -1, 2, -2, 0, 3, -3, 4]) {
    const a = head + i * 0.75 * (turn % 2 ? -1 : 1), x = p.x + Math.sin(a) * 12, z = p.z + Math.cos(a) * 12;
    if (barred(world, x, z)) continue;
    const f = footing(world, x, z);
    if (f && f.holes < 2 && f.block < 4) return { x, y: f.y, z };
  }
  return null;
}
// 학생이 안전한 곳에 있을 때 기다릴 자리: 지금 자리가 괜찮으면 그대로, 아니면 바깥에서 가장 가까운 곳
export function waitSpot(world, me, p, safe) {
  const ok = (x, z) => !barred(world, x, z, safe);
  if (ok(me.x, me.z) && Math.hypot(me.x - p.x, me.z - p.z) < 30) return null;
  let best = null, score = Infinity;
  for (let r = 9; r <= 33; r += 3) for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
    if (!ok(x, z)) continue;
    const f = footing(world, x, z), s = f ? r + Math.hypot(x - me.x, z - me.z) * 0.5 + f.block + f.holes * 3 : Infinity;
    if (s < score) { score = s; best = { x, y: f.y, z }; }
  }
  return best;
}
// 바위가 k(0~1)째에 있는 자리
export function throwAt(a, b, k, out = {}) {
  out.x = a.x + (b.x - a.x) * k; out.z = a.z + (b.z - a.z) * k; out.y = a.y + (b.y - a.y) * k + 4 * 5 * k * (1 - k);
  return out;
}
// 광선과 상자(관절 기준). 맞으면 거리, 아니면 -1
function rayBox(m, ox, oy, oz, dx, dy, dz, b, pad) {
  // m = 관절의 역행렬: 광선을 관절의 좌표로 옮겨요 (방향의 길이를 그대로 두면 거리도 그대로예요)
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const o = m[i] * ox + m[i + 4] * oy + m[i + 8] * oz + m[i + 12] - b[1 + i], d = m[i] * dx + m[i + 4] * dy + m[i + 8] * dz, h = b[4 + i] + pad;
    if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) return -1; continue; }
    const a = (-h - o) / d, c = (h - o) / d;
    t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
    if (t0 > t1) return -1;
  }
  return t0;
}
const turnBy = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp01 = (v) => Math.max(0, Math.min(1, v));

// ---------- 보스 ----------
export function createBoss({ THREE, scene, batch, vfx, sound = () => {}, world }) {
  const S = BM.BOSS_SIZE, pose = BM.createPose(), want = BM.createPose();
  const pos = { x: 0, y: 0, z: 0 }, aim = { x: 0, y: 0, z: 0 }, tmp = { x: 0, y: 0, z: 0 }, from = { x: 0, y: 0, z: 0 }, to = { x: 0, y: 0, z: 0 };
  const listeners = {}, rings = [], inverse = {};
  let inst = null, stage = 0, yaw = 0, walk = 0, stepSide = 1;
  let state = 'away', t = 0, dur = 1, nextIn = BOSS.first, then = null;
  let hp = 0, maxHp = 0, keep = 1, dizzy = 0, turn = 0, roared = false, hopped = false, struck = false, harmless = false, lift = 10, thud = 0;
  let flashT = 9, flinch = 0, flinchX = 0, flinchZ = 0, starT = 0, wasSafe = false, held = false, grace = 0, glowT = 0, steady = 0, downed = false, airy = false, walled = false;
  let rock = null, target = null, blot = null, lane = null;

  // 왕관 보석과 그 재질은 하나만 만들어 두고 다시 써요 (면마다 밝기를 구워 밤에도 블록으로 보여요)
  const gemGeo = new THREE.BoxGeometry(BM.GEM_SIZE, BM.GEM_SIZE, BM.GEM_SIZE), shade = [0.82, 0.7, 1.25, 0.6, 1, 0.8], tone = new Float32Array(72);
  for (let i = 0; i < 24; i++) tone.fill(shade[i >> 2], i * 3, i * 3 + 3);
  gemGeo.setAttribute('color', new THREE.BufferAttribute(tone, 3));
  const gemMat = new THREE.MeshBasicMaterial({ color: BM.GEM_COLOR, vertexColors: true, toneMapped: false });
  const gem = new THREE.Mesh(gemGeo, gemMat), gemA = new THREE.Color(BM.GEM_COLOR), gemB = new THREE.Color(0xffc2dc);
  gem.position.set(BM.GEM_AT.x, BM.GEM_AT.y, BM.GEM_AT.z);
  gemGeo.userData.shared = gemMat.userData.shared = true;
  const stars = batch.add(BM.buildDizzyStars());
  stars.node.position.set(0, 4.6, 0); stars.node.visible = false;
  for (const [name] of BM.HIT_BOXES) inverse[name] = new THREE.Matrix4();

  const emit = (evt, data = {}) => { for (const cb of listeners[evt] || []) cb(data); };
  const onStage = () => inst !== null && state !== 'exit' && state !== 'die';
  const gapTo = (p) => Math.hypot(p.x - pos.x, p.z - pos.z);
  const shakeBy = (v, p = world.player()) => { const k = v * Math.max(0, 1 - gapTo(p) / 46); if (k > 0.02) world.shake(k); };
  const play = (name, gain = 1) => sound(name, pos, gain);
  function go(next, sec = 1) { state = next; t = 0; dur = sec; struck = false; }

  // ----- 몸 -----
  function wear(n) { // 남은 체력에 맞는 몸으로 갈아입어요
    gem.removeFromParent(); stars.node.removeFromParent();
    if (inst) batch.remove(inst);
    stage = n;
    inst = batch.add(BM.buildBoss(n));
    inst.reach = 16; // 팔을 번쩍 들어도 화면 밖으로 잘못 버려지지 않게
    BM.rigBoss(inst.joints);
    inst.joints.crown.add(gem); inst.joints.head.add(stars.node);
    scene.add(inst.node);
    place();
  }
  function takeOff() {
    gem.removeFromParent(); stars.node.removeFromParent();
    if (inst) batch.remove(inst);
    inst = null; stars.node.visible = false;
  }
  function place() {
    const node = inst.node;
    node.position.set(pos.x, pos.y, pos.z);
    node.rotation.set(flinchX * flinch, yaw, flinchZ * flinch);
    BM.applyPose(node, inst.joints, pose);
    node.updateMatrixWorld(true);
    for (const name in inverse) inverse[name].copy(inst.joints[name].matrixWorld).invert();
  }

  // ----- 바닥 표시: 땅의 높이를 한 칸씩 따라가요 -----
  function surface(x, z, y) {
    const cx = Math.round(x), cz = Math.round(z);
    for (let by = Math.round(y) + 2; by > y - 7; by--) if (world.solid(cx, by, cz)) return by + 0.5;
    return y;
  }
  function lay(mark, x, y, z, turned = 0, size = 1, up = 0.06) {
    const { node, joints, model } = mark, c = Math.cos(turned), s = Math.sin(turned);
    node.position.set(x, y, z); node.rotation.y = turned;
    model.spots.forEach(([sx, sz], i) => {
      const j = joints['s' + i], a = sx * size, b = sz * size, wx = x + a * c + b * s, wz = z - a * s + b * c, e = model.edge;
      let top = surface(wx, wz, y);
      if (e) for (let q = 0; q < 4; q++) top = Math.max(top, surface(wx + (q & 1 ? e : -e), wz + (q & 2 ? e : -e), y)); // 계단에 걸친 조각이 땅에 묻히지 않게
      j.position.set(a, top - y + up, b);
      j.scale.set(size, 1, size);
    });
  }
  const markOn = (model) => { const m = batch.add(model); scene.add(m.node); return m; };
  const markOff = (m) => { if (m) batch.remove(m); return null; };
  function clearMarks() { target = markOff(target); blot = markOff(blot); lane = markOff(lane); }
  function dropRock(broken = false) {
    if (!rock) return;
    if (broken) vfx.burst(rock.node.position, 0xbdb39e, 18, 0.5);
    rock = markOff(rock);
  }
  // 하던 공격을 모두 거둬요 (멈춤·안전 구역·어질어질)
  function callOff() { clearMarks(); dropRock(true); rings.length = 0; then = null; }

  // ----- 피해 주기: 읽는 중, 성 안, 문항 앞에서는 어떤 길로도 닿지 않아요 -----
  const isSafe = (p = world.player()) => p.inCastle || world.quizSafe() !== null;
  // 깊이 판 구덩이 속: 공격이 잘 닿지 않으니 성 안처럼 쏘는 힘만 줄여요 (맞지 않게 지켜 주지는 않아요)
  function inPit(p = world.player()) {
    const sunk = (x, z) => { const g = world.groundAt(x, z); return g !== null && Math.min(g, world.hillAt(x, z) + 0.5) - p.y >= 2.5; };
    const x = Math.round(p.x), z = Math.round(p.z);
    if (world.hillAt(x, z) + 0.5 - p.y < 2.5) return false;
    let walls = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if ((a || b) && sunk(x + a * 2, z + b * 2)) walls++;
    return walls >= 6;
  }
  function strike(dmg, src, ring = false) {
    if (world.hold() || grace > 0 || isSafe()) return;
    const full = world.maxHp();
    world.hurt(capDamage(Math.round(dmg * Math.max(1, full / 100)), full), { x: src.x, y: src.y, z: src.z }, { ring });
  }
  function ringOut(x, y, z, r0, r1, dmg) {
    const sec = (r1 - r0) / BOSS.ringSpeed;
    vfx.ring({ x, y, z }, r0, r1, sec, 0xffcf59); // 그림도 판정도 같은 빠르기로 퍼져요
    rings.push({ x, y, z, r: r0, end: r1, dmg });
  }
  function moveRings(dt, p) {
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i], was = r.under ? 0 : r.r;
      r.under = false;
      r.r = Math.min(r.end, r.r + BOSS.ringSpeed * dt);
      if (!r.done && ringHits(was, r.r, Math.hypot(p.x - r.x, p.z - r.z), p.y - r.y, p.grounded)) { r.done = true; strike(r.dmg, r, true); }
      if (r.r >= r.end) rings.splice(i, 1);
    }
  }

  // ----- 도약 -----
  function leap(spot, { calm = false, after = 'rest', high = 9 } = {}) {
    Object.assign(from, pos); Object.assign(to, spot);
    const d = Math.hypot(to.x - from.x, to.z - from.z);
    lift = high + d * 0.18; harmless = calm; then = after;
    go('leap', 1.05 + d * 0.022);
    play('bossLeap');
    vfx.land({ x: pos.x, y: pos.y, z: pos.z }, 1);
  }
  function crouch(spot, { calm = false, after = 'rest', high = 9 } = {}) { // 웅크리는 동안 표시가 학생을 따라가다가 멈춰요
    Object.assign(to, spot);
    go('crouch', BOSS.tell);
    if (!calm) { target = markOn(BM.buildTarget(BOSS.slamR)); blot = markOn(BM.buildBlot()); }
    harmless = calm; then = after; lift = high;
  }
  function leapSpot(p) {
    const lead = { x: p.x + (p.vx || 0) * 0.35, z: p.z + (p.vz || 0) * 0.35 };
    if (p.high) { const up = pickLanding(world, p, { from: pos, high: true, max: BOSS.leapMax }); if (up) return up; }
    return pickLanding(world, lead, { from: pos, max: BOSS.leapMax + 4 }) || hopToward(world, pos, lead);
  }
  function land(p) {
    Object.assign(pos, to);
    play('bossLand');
    thud = 1; shakeBy(harmless ? 0.6 : 1, p);
    vfx.bossLand({ x: pos.x, y: pos.y, z: pos.z }, harmless ? 4 : BOSS.slamR);
    clearMarks();
    if (!harmless) {
      const d = gapTo(p), under = d <= BOSS.slamR && p.y >= pos.y - 2 && p.y <= pos.y + S.height;
      if (under) strike(BOSS.slam, pos);
      ringOut(pos.x, pos.y, pos.z, BOSS.slamR, BOSS.slamRing, BOSS.ring);
      if (under) rings[rings.length - 1].done = true; // 깔린 학생이 같은 착지의 고리에 또 맞지 않게
    }
    go('land', 0.45);
  }

  // ----- 공격 시작 -----
  function begin(kind, p) {
    hopped = kind === 'hop';
    if (kind === 'hop') {
      const spot = hopAway(world, pos, p, turn);
      if (spot) crouch(spot, { calm: true, after: 'ready' }); else think(p, null);
      return;
    }
    if (kind === 'slam' || kind === 'approach') {
      const spot = leapSpot(p);
      if (!spot) { turn++; go('rest', 0.6); return; } // 내려앉을 자리가 없으면 잠깐 쉬었다가 다시 골라요
      crouch(spot);
    } else if (kind === 'stomp') go('stompL', 0.95);
    else if (kind === 'boulder') { go('lift', 0.95); rock = markOn(BM.buildBoulder()); rock.node.scale.setScalar(1.35); }
    else if (kind === 'roar') { roared = true; go('inhale', 0.7); }
    else if (kind === 'charge') { go('brace', BOSS.tell); lane = markOn(BM.buildLane(BOSS.chargeLen)); }
    if (kind !== 'approach') { turn++; emit('attack', { kind, x: pos.x, y: pos.y, z: pos.z }); }
  }
  function stomp(side, p) {
    const c = Math.cos(yaw), s = Math.sin(yaw), x = pos.x + side * 1.3 * c, z = pos.z - side * 1.3 * s;
    play('bossLand', 0.8); shakeBy(0.7, p); thud = 0.6;
    vfx.bossLand({ x, y: pos.y, z }, 2);
    ringOut(x, pos.y, z, 1.6, BOSS.stompR, BOSS.ring);
    rings[rings.length - 1].under = true; // 그림은 발 크기에서 시작하지만, 발밑에 있던 학생에게도 닿아요
  }
  const overhead = () => { tmp.x = pos.x + Math.sin(yaw) * 0.8; tmp.y = pos.y + 11.5 + Math.sin(t * 26) * 0.05; tmp.z = pos.z + Math.cos(yaw) * 0.8; return tmp; };
  const aloft = (p) => { const g = world.groundAt(Math.round(p.x), Math.round(p.z)); return !p.grounded && p.y > (g === null ? pos.y : Math.min(g, p.y)) + 3.5; };
  function aimRock(p, sec) { // 떨어질 자리: 조금 앞질러 겨누고, 공중에 있으면 오르내리는 빠르기까지 앞질러 그 높이로 던져요
    const ahead = (v) => Math.max(-4, Math.min(4, (v || 0) * 0.45));
    aim.x = p.x + ahead(p.vx); aim.z = p.z + ahead(p.vz); aim.y = p.y + 0.6 + (airy ? Math.max(-4, Math.min(4, (p.vy || 0) * sec * 0.8)) : 0);
    aim.floor = surface(aim.x, aim.z, Math.min(p.y, (world.groundAt(Math.round(aim.x), Math.round(aim.z)) ?? p.y)));
  }
  function rockBurst(p) {
    const at = rock.node.position, d = Math.hypot(p.x - at.x, p.y + 0.9 - at.y, p.z - at.z);
    play('bossLand', 0.6); shakeBy(0.35 * Math.max(0, 1 - d / 20), pos);
    vfx.burst(at, 0xbdb39e, 26, 0.6); vfx.land({ x: at.x, y: at.y - 0.8, z: at.z }, 1);
    if (d <= (airy ? BOSS.boulderAir : BOSS.boulderR) && clear(at, p)) strike(BOSS.boulder, at);
    dropRock(); clearMarks();
  }
  // 벽 뒤에 숨은 학생은 바위에 맞지 않아요
  function clear(a, p) {
    for (let i = 1; i < 6; i++) { const k = 0.25 + i * 0.12; if (world.solid(Math.round(a.x + (p.x - a.x) * k), Math.round(a.y + (p.y + 0.9 - a.y) * k), Math.round(a.z + (p.z - a.z) * k))) return false; }
    return true;
  }
  const face = (p, dt, rate = 2.8) => { if (gapTo(p) < 0.5) return; const d = turnBy(Math.atan2(p.x - pos.x, p.z - pos.z) - yaw); yaw += Math.sign(d) * Math.min(Math.abs(d), rate * dt); };
  // 무거운 걸음. 못 가는 곳이면 false
  function stride(dx, dz, dt) {
    const x = pos.x + dx, z = pos.z + dz, safe = world.quizSafe();
    if (barred(world, x, z, safe) && !barred(world, pos.x, pos.z, safe)) return false;
    const f = footing(world, x, z);
    if (!f || f.holes > 3 || f.block > 5 || Math.abs(f.y - pos.y) > 3.1) return false;
    pos.x = x; pos.z = z; pos.y += (f.y - pos.y) * Math.min(1, dt * 9);
    return true;
  }
  function footfall(speed, dt, p, gain) {
    const was = Math.sin(walk);
    walk += dt * speed;
    if (Math.sign(Math.sin(walk)) !== Math.sign(was)) {
      stepSide = -stepSide; play('bossStep', gain); shakeBy(0.2 * gain, p);
      vfx.land({ x: pos.x + stepSide * 1.3 * Math.cos(yaw), y: pos.y, z: pos.z - stepSide * 1.3 * Math.sin(yaw) }, 0.7);
    }
  }

  // ----- 나타나기와 떠나기 -----
  function arrive(p) {
    const at = world.spawnAt(), spot = at && (pickLanding(world, at, { safe: world.quizSafe(), far: 8 }));
    if (!spot) { t = dur - 1.5; return; } // 아직 자리가 없으면 조금 뒤에 다시
    maxHp = bossHp(world.level(), world.might()); hp = Math.max(1, Math.round(maxHp * keep)); turn = 0; roared = false; dizzy = 0; grace = 0; steady = 0; downed = false; walled = false; wasSafe = false;
    Object.assign(pos, spot); pos.y += 48;
    yaw = Math.atan2(p.x - pos.x, p.z - pos.z);
    wear(stageOf(hp, maxHp));
    target = markOn(BM.buildTarget(BOSS.slamR)); blot = markOn(BM.buildBlot());
    Object.assign(from, pos); Object.assign(to, spot); harmless = true; then = 'roar';
    go('drop', 1.5);
    emit('arrive', { name: BOSS_NAME, hp, maxHp, x: spot.x, y: spot.y, z: spot.z });
  }
  function depart(reason, sec) {
    callOff(); dizzy = 0; nextIn = sec; keep = hp / maxHp;
    Object.assign(from, pos); go('exit', 1.7); play('bossLeap');
    emit('leave', { reason, backIn: sec });
  }
  function leave() {
    if (onStage()) depart('left', BOSS.afterLeave);
    else if (state === 'warn') { go('away'); nextIn = BOSS.afterLeave; }
  }
  // 학생이 쓰러지면 배를 두드리며 웃고 떠나요. 체력은 깎인 채로 돌아와요
  // 내려찍기·바위의 한가운데에서 불리기도 해요 → 적어만 두고, 그 동작이 끝난 뒤(update의 끝)에 떠나요
  function onDown() { downed = onStage(); }
  function goHome() {
    downed = false;
    if (!onStage() || state === 'laugh') return;
    callOff(); dizzy = 0;
    if (state === 'leap' || state === 'drop') depart('down', BOSS.afterDown); else go('laugh', 1.8);
  }
  function die() {
    hp = 0; keep = 1; callOff(); dizzy = 0; nextIn = BOSS.afterDefeat;
    go('die', 0.9); play('bossRoar', 0.8);
    emit('defeat', { x: pos.x, y: pos.y, z: pos.z });
  }

  // ----- 맞기 -----
  // 싸우다가 더 센 총으로 바꿔 들거나 레벨이 오르면 체력도 같은 비율로 맞춰요 (남은 비율은 그대로)
  function toughen() {
    const m = bossHp(world.level(), world.might());
    if (m > maxHp) { hp = Math.max(1, Math.round(hp * m / maxHp)); maxHp = m; }
  }
  // sure = 정답 번개처럼 어디서든 그대로 들어가는 피해. 그 밖에는 성 안이나 문항 앞, 깊은 구덩이 속에서 쏘면 거의 막아요 — 안전한 곳은 사냥터가 아니에요
  function damage(n, { at = null, dir = null, crit = false, sure = false } = {}) {
    if (!onStage() || !(n > 0)) return false;
    const guard = !sure && (isSafe() || inPit());
    if (!sure) toughen();
    const amount = Math.max(1, Math.round(n * (dizzy > 0 ? 2 : 1) * (guard ? BOSS.guard : 1)));
    hp = Math.max(0, hp - amount);
    // 몸이 커서 연달아 깜빡이면 눈이 아파요 → 번쩍임은 0.4초에 한 번만, 그 사이에는 움찔하는 몸으로 알려요
    if (flashT > 0.4) { flashT = 0; batch.setTint(inst, 0xfffaf0, crit ? 0.5 : 0.34); }
    flinch = Math.min(1, flinch + (crit ? 0.8 : 0.35));
    if (dir) { const c = Math.cos(yaw), s = Math.sin(yaw); flinchX = (dir.x * s + dir.z * c) * 0.07; flinchZ = -(dir.x * c - dir.z * s) * 0.07; }
    const dead = hp <= 0;
    emit('hit', { amount, crit, dead, guard, dizzy: dizzy > 0, hp, maxHp, at: at ? { x: at.x, y: at.y, z: at.z } : { ...body() } });
    if (dead) { die(); return true; }
    const now = stageOf(hp, maxHp);
    if (now > stage) { wear(now); flashT = 9; vfx.burst(body(), 0x9a73cb, 22, 0.6); }
    return false;
  }
  // 축제 폭죽. 한 번 어질어질했으면 한동안 버텨요 — 폭죽을 이어 쏘아 내내 묶어 둘 수는 없어요. 버텼으면 false
  function dazzle(sec) {
    if (!onStage() || steady > 0) return false;
    steady = sec + BOSS.steady;
    daze(sec);
    return true;
  }
  function daze(sec) {
    const fresh = dizzy <= 0;
    dizzy = Math.max(dizzy, sec);
    if (!fresh) return;
    callOff(); starT = 0;
    if (state === 'leap' || state === 'drop') { harmless = true; return; } // 공중이면 내려앉은 뒤에 비틀거려요
    go('dizzy', sec);
  }
  function smite(fraction) { // 정답 번개
    if (!onStage()) return false;
    vfx.smite({ x: pos.x, y: pos.y, z: pos.z }, S.height);
    play('smite'); shakeBy(0.8);
    const keepDizzy = dizzy; dizzy = 0; // 번개는 늘 정한 만큼만
    const dead = damage(maxHp * fraction, { sure: true });
    dizzy = keepDizzy;
    if (!dead) daze(3);
    return dead;
  }

  // 총알이 몸의 어디에 맞았는지. 왕관은 급소
  function hitRay(o, d, max, pad = 0) {
    if (!onStage()) return null;
    let best = null;
    for (const b of BM.HIT_BOXES) {
      const hit = rayBox(inverse[b[0]].elements, o.x, o.y, o.z, d.x, d.y, d.z, b, pad);
      if (hit >= 0 && hit <= max && (!best || hit < best.t)) best = { t: hit, crit: b[7] };
    }
    return best;
  }
  function body() { return { x: pos.x, y: pos.y + S.chest - pose.drop * 0.7, z: pos.z }; }
  // 몸속으로 걸어 들어온 학생을 밀어낼 양 {x, z} 또는 null (쓸지는 엔진이 정해요)
  function pushOut(x, y, z) {
    if (!onStage() || y > pos.y + S.height - 2 || y < pos.y - 1.8) return null;
    const dx = x - pos.x, dz = z - pos.z, d = Math.hypot(dx, dz), need = S.body - d;
    if (need <= 0) return null;
    return d < 0.01 ? { x: need, z: 0 } : { x: dx / d * need, z: dz / d * need };
  }

  // ----- 매 프레임 -----
  function waitOutside(p, safe) { // 안전한 학생 앞: 금지 구역 밖으로 비켜 앉아 놀려요
    const spot = waitSpot(world, pos, p, safe);
    if (!spot) { if (state !== 'sit') go('sit', Infinity); return; }
    crouch(spot, { calm: true, after: 'sit', high: 7 });
  }
  function think(p, safe) {
    if (isSafe(p)) { waitOutside(p, safe); return; }
    if (!hopped && (walled || world.nearQuiz(pos.x, pos.z, BOSS.quizRoom))) { walled = false; begin('hop', p); return; } // 던진 바위가 벽에 막혔으면 다른 데서 노리고, 발밑으로 문항이 옮겨 왔으면 비켜 줘요
    const dist = gapTo(p), air = aloft(p);
    const perch = Boolean(p.high) && pickLanding(world, p, { from: pos, high: true, max: BOSS.leapMax }) !== null;
    begin(nextAttack({ dist, high: Boolean(p.high), air, perch, turn, roared, hopped }), p);
  }
  function act(dt, p, safe) {
    const k = dur === Infinity ? 0 : clamp01(t / dur), done = t >= dur;
    if (state === 'drop') { // 하늘에서 떨어져 나타나요
      const q = clamp01((k - 0.45) / 0.55);
      pos.y = from.y + (to.y - from.y) * q * q;
      if (target) { lay(target, to.x, to.y, to.z, 0, 0.3 + 0.7 * clamp01(k * 2)); lay(blot, to.x, to.y, to.z, 0, 0.3 + k * 0.9, 0.03); }
      if (done) land(p);
    } else if (state === 'crouch') {
      if (!harmless && dur - t > BOSS.lock) { // 표시가 따라와요
        const spot = leapSpot(p); // 마지막 순간에 멈춰서, 그 뒤로는 걸어서도 벗어날 수 있어요
        if (spot) Object.assign(to, spot);
      }
      face(to, dt, 4);
      if (target) { lay(target, to.x, to.y, to.z, 0, 0.35 + 0.65 * k); lay(blot, to.x, to.y, to.z, 0, 0.2 + k * 0.25, 0.03); }
      if (done) leap(to, { calm: harmless, after: then, high: lift });
    } else if (state === 'leap') {
      arcAt(from, to, lift, k, pos);
      if (Math.hypot(to.x - from.x, to.z - from.z) > 0.5) face({ x: to.x * 2 - from.x, z: to.z * 2 - from.z }, dt, 4);
      if (target) { lay(target, to.x, to.y, to.z); lay(blot, to.x, to.y, to.z, 0, 0.45 + k * 0.75, 0.03); }
      if (done) land(p);
    } else if (state === 'land') {
      if (done) { if (dizzy > 0) go('dizzy', dizzy); else if (then === 'roar') go('inhale', 0.6); else if (then === 'sit') go('sit', Infinity); else if (then === 'ready') go('rest', 0.5); else go('rest', gapTo(p) > BOSS.leapMax ? 0.35 : BOSS.rest); }
    } else if (state === 'stompL' || state === 'stompR') {
      face(p, dt, 1.6);
      if (!struck && k >= 0.95) { struck = true; stomp(state === 'stompL' ? -1 : 1, p); }
      if (done) { if (state === 'stompL') go('stompR', 0.85); else go('rest', BOSS.rest); }
    } else if (state === 'lift') {
      face(p, dt, 3);
      const o = overhead(), rise = clamp01(k * 1.7);
      rock.node.position.set(o.x, pos.y + 1 + (o.y - pos.y - 1) * rise, o.z); rock.node.rotation.y = yaw;
      if (done) {
        airy = aloft(p); aimRock(p, BOSS.boulderT); target = markOn(BM.buildTarget(BOSS.boulderR));
        Object.assign(from, rock.node.position); go('throw', BOSS.boulderT); play('bossLeap', 0.6);
      }
    } else if (state === 'throw') {
      if (airy && dur - t > BOSS.lock) aimRock(p, dur - t); // 나는 학생은 도약처럼 따라가다가 마지막에 멈춰요 → 그때 방향을 틀면 피해요
      // 잘게 나누어 옮겨요: 벽을 뚫지 않고, 벽에 닿으면 바로 앞에서 부서져요
      let wall = false;
      const at = rock.node.position, was = clamp01((t - dt) / dur), n = Math.ceil((k - was) / 0.02);
      for (let i = 1; i <= n && !wall; i++) {
        const q = was + (k - was) * i / n;
        throwAt(from, aim, q, tmp);
        wall = q > 0.2 && world.solid(Math.round(tmp.x), Math.round(tmp.y), Math.round(tmp.z));
        if (!wall) at.set(tmp.x, tmp.y, tmp.z);
      }
      rock.node.rotation.x += dt * 5; rock.node.rotation.z += dt * 2;
      lay(target, aim.x, aim.floor, aim.z, 0, (0.45 + 0.55 * clamp01(k * 2.5)) * (airy ? BOSS.boulderAir / BOSS.boulderR : 1));
      vfx.boulderTrail(at);
      if (done || wall) { walled = wall; rockBurst(p); go('rest', BOSS.rest); }
    } else if (state === 'inhale') {
      face(p, dt);
      if (done) { go('roar', 1.1); play('bossRoar'); shakeBy(0.6, p); if (then !== 'roar') world.summon(2); then = null; }
    } else if (state === 'roar') {
      if (done) go('rest', BOSS.rest);
    } else if (state === 'brace') {
      if (dur - t > BOSS.lock) face(p, dt, 3.4);
      lay(lane, pos.x, pos.y, pos.z, yaw);
      if (done) { lane = markOff(lane); go('charge', (BOSS.chargeLen - 2) / BOSS.chargeSpeed); }
    } else if (state === 'charge') {
      const s = BOSS.chargeSpeed * dt * Math.min(1, 0.4 + t * 3);
      footfall(13, dt, p, 1);
      const ok = stride(Math.sin(yaw) * s, Math.cos(yaw) * s, dt);
      if (!struck && gapTo(p) <= S.body + 0.4 && Math.abs(p.y - pos.y) < 3) { struck = true; strike(BOSS.charge, pos); }
      if (done || !ok) { if (!ok) { shakeBy(0.5, p); play('bossLand', 0.6); } go('rest', BOSS.rest + 0.3); }
    } else if (state === 'rest') {
      face(p, dt, 1.4);
      // 가끔은 쿵, 쿵 걸어서 다가와요
      if (done) { if (turn % 2 === 1 && gapTo(p) > 11 && gapTo(p) < 30 && !isSafe(p)) go('walk', 1.5); else think(p, safe); }
    } else if (state === 'walk') {
      face(p, dt, 2);
      footfall(5.2, dt, p, 0.9);
      if (!stride(Math.sin(yaw) * BOSS.walk * dt, Math.cos(yaw) * BOSS.walk * dt, dt) || done) think(p, safe);
    } else if (state === 'sit') {
      face(p, dt, 1.2);
      if (t % 9 < 3.4 && Math.floor(t * 9 / Math.PI) !== Math.floor((t - dt) * 9 / Math.PI)) play('bossStep', 0.35); // 배 북 소리
      if (barred(world, pos.x, pos.z, safe)) waitOutside(p, safe);
    } else if (state === 'dizzy') {
      if (dizzy <= 0) go('rest', 0.7);
    } else if (state === 'laugh') {
      if (Math.floor(t * 15 / Math.PI) !== Math.floor((t - dt) * 15 / Math.PI)) play('bossStep', 0.5);
      if (done) depart('down', BOSS.afterDown);
    } else if (state === 'exit') {
      const q = clamp01((k - 0.35) / 0.65);
      pos.y = from.y + q * q * 70;
      if (done) { takeOff(); go('away'); }
    } else if (state === 'die') {
      if (done) { vfx.bossPop({ x: pos.x, y: pos.y, z: pos.z }, BM.BOSS_COLORS); play('bossLand'); shakeBy(1, p); takeOff(); go('away'); }
    }
  }
  const poseName = () => (state === 'drop' ? 'leap' : state === 'exit' ? (t < 0.35 * dur ? 'crouch' : 'leap') : state);
  const RATE = { leap: 14, land: 40, throw: 26, roar: 20, charge: 16, die: 30, stompL: 22, stompR: 22 };
  function update(dt) {
    dt = Math.min(0.1, Math.max(0, dt));
    const hold = world.hold();
    if (hold) { held = true; return; } // 창이 열려 있으면 그대로 멈춰요
    if (held) {
      held = false;
      if (world.mercy()) { // 문제를 읽고 나왔으면 날아가던 것을 거둬요 (창을 닫자마자 맞지 않게)
        grace = BOSS.grace;
        if (inst) {
          const after = then;
          callOff(); then = after;
          if (state === 'leap' || state === 'drop' || state === 'crouch') harmless = true;
          else if (THREATS.has(state)) go('rest', BOSS.rest);
        }
      } else for (const q of rings) vfx.ring({ x: q.x, y: q.y, z: q.z }, q.r, q.end, (q.end - q.r) / BOSS.ringSpeed, 0xffcf59); // 가방을 여닫았을 뿐이면 그대로 이어요. 고리는 남은 길만큼 다시 그려요
    }
    const p = world.player();
    if (!inst) {
      if (state === 'warn') { // 쿵… 쿵… 점점 가까이. 안전한 곳에 들어가면 그동안은 기다려요
        if (isSafe(p)) return;
        const was = t; t += dt;
        for (const s of [0.2, 1.5, 2.7, 3.6]) if (was < s && t >= s) { const near = 0.35 + s * 0.16; sound('bossStep', p, near); world.shake(near * 0.45); }
        if (t >= dur) arrive(p);
        return;
      }
      if (nextIn > 0) nextIn -= dt;
      if (nextIn <= 0 && !isSafe(p)) { go('warn', BOSS.warn); emit('warn', { name: BOSS_NAME, sec: BOSS.warn }); }
      return;
    }
    grace = Math.max(0, grace - dt); steady = Math.max(0, steady - dt);
    const safe = world.quizSafe(), now = isSafe(p);
    if (now && !wasSafe && onStage()) { // 안전 구역에 들어간 순간 모든 공격을 거둬요
      const flying = state === 'leap' || state === 'drop';
      callOff(); harmless = true;
      if (state === 'leap') { const spot = waitSpot(world, to, p, safe); then = 'sit'; if (spot) leap(spot, { calm: true, after: 'sit', high: 4 }); } // 공중에서 방향을 틀어요
      else if (!flying && state !== 'dizzy' && state !== 'laugh' && state !== 'sit') go('rest', 0.5);
    } else if (!now && wasSafe && state === 'sit') go('rest', 1.2); // 일어날 틈을 줘요
    wasSafe = now;
    t += dt;
    if (dizzy > 0) {
      dizzy = Math.max(0, dizzy - dt); starT -= dt;
      if (starT <= 0) { starT = 1; vfx.dazzle({ x: pos.x, y: pos.y + S.height, z: pos.z }, 3); }
    }
    moveRings(dt, p);
    act(dt, p, safe);
    if (downed) goHome();
    if (!inst) return;
    // 몸짓
    thud = Math.max(0, thud - dt * 4); flinch = Math.max(0, flinch - dt * 5); flashT += dt;
    if (flashT > 0.13 && inst.tint !== null) batch.setTint(inst, null);
    const name = poseName();
    BM.bossPose(want, name, t, dur === Infinity ? 0 : clamp01(t / dur), walk);
    if (state === 'stompR' || state === 'stompL') want.sq += thud * 0.2;
    want.sq += flinch * 0.05;
    if (state !== 'dizzy' && state !== 'leap') { want.hy += Math.max(-0.5, Math.min(0.5, turnBy(Math.atan2(p.x - pos.x, p.z - pos.z) - yaw))) * 0.7; want.hx -= Math.max(-0.3, Math.min(0.45, Math.atan2(p.y + 1 - pos.y - 7, Math.max(4, gapTo(p))) + 0.15)); } // 눈은 늘 학생을 좇아요
    BM.blendPose(pose, want, dt, RATE[name] || 11);
    stars.node.visible = dizzy > 0; stars.node.rotation.y += dt * 3.4;
    glowT += dt * (state === 'dizzy' ? 5 : 3);
    const glow = 0.5 + 0.5 * Math.sin(glowT);
    gemMat.color.copy(gemA).lerp(gemB, glow * 0.6);
    place();
  }

  function info() {
    return onStage() ? { name: BOSS_NAME, hp, maxHp, x: pos.x, y: pos.y, z: pos.z, state, dizzy: dizzy > 0 } : null;
  }
  // 내 카메라가 몸속에 들어갔을 때 잠깐 그리지 않아요 (판정은 그대로)
  function setHidden(off) { if (inst) inst.node.visible = !off; }
  function on(evt, cb) { (listeners[evt] = listeners[evt] || []).push(cb); }
  function dispose() {
    callOff(); takeOff(); batch.remove(stars); gemGeo.dispose(); gemMat.dispose();
    for (const k of Object.keys(listeners)) delete listeners[k];
  }
  return { update, hitRay, damage, dazzle, smite, leave, onDown, info, body, pushOut, setHidden, on, dispose, get active() { return onStage(); } };
}
