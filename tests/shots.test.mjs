// 총알 검사 (GPU 없이 실행) — 보이는 불꽃이 진짜 총알과 같은 자리에서 끝나는지, 한 직선인지, 모두 끝나는지
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createShots, SHOT_SPEED, SHOT_LIFE } from '../public/js/game/shots.js';
import { createVfx } from '../public/js/game/vfx.js';
import { gunStats } from '../public/js/game/guns.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), DT = 1 / 60;
// 벽 한 장(z = wall)과 좀비 하나(z = zombie.z)만 있는 세계
function world({ wall = Infinity, zombie = null, vfx } = {}) {
  const log = { bolts: [], ends: [], zombie: [], block: [] };
  const plane = (z, from, dir, max) => { const t = (z - from.z) / dir.z; return t >= 0 && t <= max ? t : null; };
  const fx = vfx || { bolt: (b) => { log.bolts.push({ ...b, from: b.from.clone(), to: b.to.clone() }); return log.bolts.length; }, endBolt: (id, at) => log.ends.push([id, at.clone()]) };
  const shots = createShots({
    vfx: fx,
    blockHit: (f, d, max) => { const dist = plane(wall, f, d, max); return dist === null ? null : { dist }; },
    zombieHit: (f, d, max) => { const t = zombie ? plane(zombie.z, f, d, max) : null; return t === null ? null : { t, z: zombie }; },
    onZombie: (p, z, at) => log.zombie.push(at.clone()), onBlock: (p, hit, at) => log.block.push(at.clone()),
  });
  const run = (sec) => { for (let t = 0; t < sec && shots.count; t += DT) shots.update(DT); };
  return { shots, log, run };
}
const chest = V(0, 1.4, 0), muzzle = V(-0.5, 1.2, 0.8), dir = V(0.1, 0.05, 1).normalize();

test('보이는 줄기의 끝은 진짜로 맞은 자리와 같다 — 벽, 좀비, 아무것도 없을 때', () => {
  for (const [name, opts] of [['벽', { wall: 47.3 }], ['좀비', { wall: 90, zombie: { z: 21.7 } }], ['빈 하늘', {}]]) {
    const w = world(opts);
    w.shots.fire(chest, dir, { from: muzzle, level: 3 });
    w.run(SHOT_LIFE + 1);
    assert.equal(w.shots.count, 0, name);
    assert.equal(w.log.bolts.length, 1, name);
    const real = w.log.zombie[0] || w.log.block[0] || chest.clone().addScaledVector(dir, SHOT_SPEED * SHOT_LIFE);
    const slack = name === '빈 하늘' ? SHOT_SPEED * DT + 0.01 : 1e-3; // 마지막 한 프레임만큼은 다를 수 있다
    assert.ok(w.log.bolts[0].to.distanceTo(real) < slack, `${name} 그림 ${w.log.bolts[0].to.toArray()} 판정 ${real.toArray()}`);
    assert.ok(w.log.ends[0][1].distanceTo(real) < slack, name);
    assert.deepEqual(w.log.bolts[0].from.toArray(), muzzle.toArray());
  }
});

test('판정은 총구가 아니라 가슴에서 곧게 나아간다', () => {
  const near = world({ wall: 30 }), far = world({ wall: 30 });
  near.shots.fire(chest, dir, { from: muzzle }); near.run(2);
  far.shots.fire(chest, dir, { from: V(3, 5, -2) }); far.run(2);
  assert.deepEqual(near.log.block[0].toArray(), far.log.block[0].toArray());
  const off = near.log.block[0].clone().sub(chest);
  assert.ok(off.cross(dir).length() < 1e-6);
});

test('불꽃 머리는 진짜 총알과 같은 때에 닿고, 바로 앞을 쏘면 뒤로 가는 줄기를 그리지 않는다', () => {
  const w = world({ wall: 60 });
  w.shots.fire(chest, dir, { from: muzzle });
  const { from, to, speed } = w.log.bolts[0];
  assert.ok(Math.abs(from.distanceTo(to) / speed - to.distanceTo(chest) / SHOT_SPEED) < 1e-6);
  const close = world({ wall: 0.5 });
  close.shots.fire(chest, dir, { from: muzzle }); close.run(1);
  assert.equal(close.log.bolts.length, 0);
  assert.equal(close.log.block.length, 1);
});

test('친구의 총알은 좀비를 지나가고, 비킨 좀비 뒤로는 줄기가 같은 직선으로 이어진다', () => {
  const r = world({ wall: 50, zombie: { z: 20 } });
  r.shots.fire(chest, dir, { from: muzzle, remote: true }); r.run(2);
  assert.equal(r.log.zombie.length, 0);
  assert.ok(Math.abs(r.log.bolts[0].to.z - 50) < 1e-3);
  const zombie = { z: 30 }, m = world({ wall: 200, zombie });
  m.shots.fire(chest, dir, { from: muzzle });
  zombie.z = -5; m.run(3);
  assert.equal(m.log.bolts.length, 2);
  const off = m.log.bolts[1].to.clone().sub(m.log.bolts[1].from).normalize();
  assert.ok(off.distanceTo(dir) < 1e-6);
  assert.ok(Math.abs(m.log.block[0].z - 200) < 1e-3);
});

test('백 발을 쏘아도 총알과 그림이 모두 끝난다', () => {
  const vfx = createVfx(new THREE.Scene(), { groundAt: () => 0 }), camera = new THREE.PerspectiveCamera();
  const w = world({ wall: 300, vfx });
  for (let i = 0; i < 100; i++) { w.shots.fire(chest, dir, { from: muzzle, level: i % 5 + 1, golden: i % 7 === 0 }); w.shots.update(DT); vfx.update(DT, camera); }
  for (let t = 0; t < 8; t += DT) { w.shots.update(DT); vfx.update(DT, camera); }
  assert.equal(w.shots.count, 0);
  assert.deepEqual([vfx.stats().bolts, vfx.stats().live, vfx.stats().drawCalls], [0, 0, 0]);
});

// ---------- 총 종류별 판정 ----------
// 반지름 0.5인 공 모양 적 여럿과 벽 한 장. 엔진처럼 가장 가까운 적 하나만 알려 주고 skip은 건너뛴다
function range({ wall = Infinity, foes = [], hp = Infinity } = {}) {
  const log = { hits: [], blocks: [], rockets: [], bolts: [], chains: [], flames: [] }, alive = foes.map(([x, y, z], i) => ({ i, pos: V(x, y, z), hp }));
  const shots = createShots({
    vfx: {
      bolt: (b) => { log.bolts.push({ ...b, from: b.from.clone(), to: b.to.clone() }); return log.bolts.length; }, endBolt() {},
      chain: (a, b) => log.chains.push([a.clone(), b.clone()]), rocketFlame: (p) => log.flames.push(p.clone()),
    },
    blockHit: (f, d, max) => { const t = (wall - f.z) / d.z; return t >= 0 && t <= max ? { dist: t } : null; },
    targetsHit(f, d, max, pad, skip) {
      let best = null;
      for (const z of alive) {
        if (z.hp <= 0 || (skip && skip.has(z))) continue;
        const to = z.pos.clone().sub(f), along = to.dot(d), r = 0.5 + pad, off2 = to.lengthSq() - along * along;
        if (off2 > r * r) continue;
        const half = Math.sqrt(r * r - off2);
        if (along + half < 0) continue;
        const t = Math.max(0, along - half);
        if (t <= max && (!best || t < best.t)) best = { t, z };
      }
      return best;
    },
    near: (at, r, skip) => alive.filter((z) => z.hp > 0 && !(skip && skip.has(z)) && z.pos.distanceTo(at) <= r).map((z) => ({ z, at: z.pos })),
    onZombie: (p, z, at, info) => { z.hp -= info.damage; log.hits.push({ i: z.i, at: at.clone(), ...info }); },
    onBlock: (p, hit, at) => log.blocks.push({ pellet: p.pellet, at: at.clone() }), onRocket: (p, at, why) => log.rockets.push({ at: at.clone(), why }),
  });
  const run = (sec = 12) => { for (let t = 0; t < sec && shots.count; t += DT) shots.update(DT); assert.equal(shots.count, 0, '총알이 남지 않는다'); };
  return { shots, log, run, alive };
}
const ahead = V(0, 0, 1), line = (...zs) => zs.map((z) => [0, 1.4, z]);

test('1번 총은 첫 적에서 멈추고 표의 피해를 그대로 알린다', () => {
  const w = range({ foes: line(10, 12), wall: 40 });
  w.shots.fire(chest, ahead, { level: 4 }); w.run();
  assert.equal(w.log.hits.length, 1);
  const { i, damage, pelletIndex, pierced, chained, splash } = w.log.hits[0];
  assert.deepEqual([i, damage, pelletIndex, pierced, chained, splash], [0, 36, 0, 0, 0, false]);
  assert.equal(w.log.blocks.length, 0);
  assert.equal(w.log.bolts[0].gun, 1);
});

test('산탄포: 가운데 알은 곧고, 가까이에서는 모두 맞고 멀면 흩어진다. 모양은 늘 같다', () => {
  for (const level of [1, 3]) {
    const s = gunStats(2, level), near = range({ foes: line(5) }), far = range({ wall: 40 });
    near.shots.fire(chest, ahead, { gun: 2, level }); near.run();
    assert.equal(near.log.hits.length, s.pellets);
    assert.deepEqual(near.log.hits.map((h) => h.pelletIndex).sort(), [...Array(s.pellets).keys()]);
    far.shots.fire(chest, ahead, { gun: 2, level }); far.run();
    const at = far.log.blocks.sort((a, b) => a.pellet - b.pellet).map((b) => b.at);
    assert.equal(at.length, s.pellets);
    assert.ok(Math.abs(at[0].x) < 1e-9 && Math.abs(at[0].y - 1.4) < 1e-9, '가운데 알');
    for (const p of at.slice(1)) assert.ok(Math.hypot(p.x, p.y - 1.4) > 0.5 && Math.hypot(p.x, p.y - 1.4) <= 40 * s.spread * 1.05);
    assert.ok(Math.abs(at.reduce((v, p) => v + p.x, 0)) < 1e-6, '좌우가 고르다');
    const again = range({ wall: 40 }); again.shots.fire(chest, ahead, { gun: 2, level }); again.run();
    assert.deepEqual(again.log.blocks.sort((a, b) => a.pellet - b.pellet).map((b) => b.at), at);
  }
  // 똑바로 위를 쏘아도 알이 제대로 퍼진다
  const up = range(); up.shots.fire(chest, V(0, 1, 0), { gun: 2 });
  assert.ok(up.log.bolts.every((b) => b.to.toArray().every(Number.isFinite)) && new Set(up.log.bolts.map((b) => b.to.x.toFixed(2))).size > 3);
});

test('산탄 한 알에 쓰러진 적은 남은 알을 막지 않는다', () => {
  const w = range({ foes: line(5, 7), hp: 6 });
  w.shots.fire(chest, ahead, { gun: 2 }); w.run();
  assert.deepEqual([w.log.hits.filter((h) => h.i === 0).length, w.log.hits.filter((h) => h.i === 1).length], [1, 1]);
});

test('저격총: 겹쳐 선 적까지 모두 가까운 순서로 한 번씩 꿰뚫고 벽에서 멈춘다', () => {
  const w = range({ foes: line(30, 10, 10.4, 10, 20, 60), wall: 50 });
  w.shots.fire(chest, ahead, { gun: 5 }); w.run();
  assert.deepEqual(w.log.hits.map((h) => h.pierced), [0, 1, 2, 3, 4]);
  assert.deepEqual(w.log.hits.map((h) => h.i).slice().sort(), [0, 1, 2, 3, 4], '벽 뒤의 적은 맞지 않는다');
  for (let k = 1; k < 5; k++) assert.ok(w.log.hits[k].at.z >= w.log.hits[k - 1].at.z);
  assert.equal(w.log.blocks.length, 1);
  assert.equal(w.log.bolts.length, 1, '줄기는 벽까지 한 번만 그린다');
  assert.ok(Math.abs(w.log.bolts[0].to.z - 50) < 1e-6);
});

test('skip을 모르는 판정 함수를 넣어도 꿰뚫는 총이 끝없이 돌지 않는다', () => {
  const z = {}, hits = [];
  const shots = createShots({ vfx: { bolt: () => 1, endBolt() {} }, blockHit: () => null, targetsHit: () => ({ t: 0, z }), onZombie: () => hits.push(1), onBlock() {} });
  shots.fire(chest, ahead, { gun: 5 });
  for (let t = 0; t < 4; t += DT) shots.update(DT);
  assert.deepEqual([hits.length, shots.count], [1, 0]);
});

test('번개총: 가까운 적부터 차례로 옮겨 가고, 같은 적·먼 적은 치지 않는다', () => {
  const foes = [[0, 1.4, 10], [4, 1.4, 10], [9, 1.4, 10], [-3, 1.4, 10], [30, 1.4, 10], [12, 1.4, 14]], w = range({ foes });
  w.shots.fire(chest, ahead, { gun: 6 }); w.run();
  const s = gunStats(6, 1);
  // 0에서 가장 가까운 3번 → 거기서 7칸 안의 1번 → 거기서 5칸인 2번
  assert.deepEqual(w.log.hits.map((h) => [h.i, h.chained, h.damage]), [[0, 0, s.damage], [3, 1, s.damage * 0.6], [1, 2, s.damage * 0.6], [2, 3, s.damage * 0.6]]);
  assert.equal(w.log.chains.length, 3);
  assert.deepEqual(w.log.chains[1][0].toArray(), foes[3]);
  const alone = range({ foes: line(10) }); alone.shots.fire(chest, ahead, { gun: 6, level: 5 }); alone.run();
  assert.equal(alone.log.hits.length, 1);
});

test('로켓: 곧게 날아가 처음 닿은 적이나 벽에서 한 번만 터지고, 불꽃은 보이는 줄 위에 있다', () => {
  const foe = range({ foes: line(20), wall: 40 }), wall = range({ wall: 40 });
  for (const w of [foe, wall]) { w.shots.fire(chest, ahead, { from: muzzle, gun: 7 }); w.run(); assert.equal(w.log.rockets.length, 1); assert.deepEqual([w.log.hits.length, w.log.blocks.length], [0, 0]); }
  assert.equal(foe.log.rockets[0].why.z, foe.alive[0]);
  assert.ok(wall.log.rockets[0].why.hit && Math.abs(wall.log.rockets[0].at.z - 40) < 1e-6);
  const { from, to } = wall.log.bolts[0], dirTo = to.clone().sub(from).normalize();
  assert.ok(wall.log.flames.length > 20);
  for (const f of wall.log.flames) assert.ok(f.clone().sub(from).cross(dirTo).length() < 1e-6);
});

test('별빛포: 굵게 꿰뚫고, 곁의 적은 한 발에 한 번만 조금 다친다', () => {
  const foes = [...line(10, 11, 20), [1.6, 1.4, 10.5], [0.8, 1.4, 30]], w = range({ foes, wall: 40 }), s = gunStats(8, 1);
  w.shots.fire(chest, ahead, { gun: 8 }); w.run();
  const of = (i) => w.log.hits.filter((h) => h.i === i);
  assert.deepEqual(of(3).map((h) => [h.splash, h.damage]), [[true, s.damage * s.splash]]);
  for (const i of [0, 1, 2, 4]) assert.equal(of(i).filter((h) => !h.splash).length, 1, `${i}번은 곧게 맞는다`);
  for (const i of [0, 1, 2, 3, 4]) assert.ok(of(i).filter((h) => h.splash).length <= 1);
  assert.equal(w.log.blocks.length, 1);
});

test('친구가 쏜 어떤 총도 내 좀비를 다치게 하지 않는다', () => {
  for (let gun = 1; gun <= 8; gun++) {
    const w = range({ foes: line(10, 39.5), wall: 40 });
    w.shots.fire(chest, ahead, { gun, level: 5, remote: true }); w.run();
    assert.equal(w.log.hits.length, 0, `${gun}번`);
    assert.ok(w.log.blocks.length + w.log.rockets.length > 0);
  }
});

test('어느 총이든 사정거리는 약 580칸이고 어떤 것도 벽을 지나치지 않는다', () => {
  for (let gun = 1; gun <= 8; gun++) {
    const far = range({ wall: 580 }), thin = range({ wall: 7.01 });
    far.shots.fire(chest, ahead, { gun }); far.run();
    assert.equal(far.log.blocks.length + far.log.rockets.length, 1, `${gun}번`);
    thin.shots.fire(chest, ahead, { gun }); thin.shots.update(0.1); thin.run();
    for (const b of [...thin.log.blocks, ...thin.log.rockets]) assert.ok(Math.abs(b.at.z - 7.01) < 1e-6);
  }
});
