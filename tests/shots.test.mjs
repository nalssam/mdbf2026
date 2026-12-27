// 총알 검사 (GPU 없이 실행) — 보이는 불꽃이 진짜 총알과 같은 자리에서 끝나는지, 한 직선인지, 모두 끝나는지
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createShots, SHOT_SPEED, SHOT_LIFE } from '../public/js/game/shots.js';
import { createVfx } from '../public/js/game/vfx.js';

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
