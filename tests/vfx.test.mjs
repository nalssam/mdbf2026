// 이펙트 엔진 검사 (GPU 없이 실행) — 모든 연출이 끝나는지, 총알이 곧은지, 풀이 넘치지 않는지
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVfx } from '../public/js/game/vfx.js';

const DT = 1 / 60;
const at = (x = 0, y = 1, z = 6) => ({ x, y, z });
const camera = new THREE.PerspectiveCamera(70, 1.6, 0.1, 260);
camera.position.set(-0.9, 3, -7); camera.lookAt(-0.9, 1.9, 0);
function setup(opts = {}) {
  const scene = new THREE.Scene(), lights = [];
  const fx = createVfx(scene, { groundAt: () => 0, light: (...a) => lights.push(a), ...opts });
  const [solid, quad] = scene.children;
  const run = (sec, each) => { for (let i = 0, n = Math.round(sec / DT); i < n; i++) { if (each) each(i); fx.update(DT, camera); } };
  return { scene, fx, lights, solid, quad, run };
}
const EFFECTS = {
  muzzle: (f, l, g) => f.muzzle(at(), at(0, 0, 1), { level: l, golden: g }),
  impact: (f, l, g) => f.impact(at(), at(0, 0, -1), { level: l, golden: g, color: 0xbdb39e }),
  impactFloor: (f, l, g) => f.impact(at(), at(0, 1, 0), { level: l, golden: g }),
  zombieHit: (f, l, g) => f.zombieHit(at(), at(0, 0, 1), { level: l, golden: g, color: 0x609a43 }),
  bolt: (f, l, g) => f.bolt({ from: at(0, 1, 0), to: at(0, 1, 60), level: l, golden: g }),
  boltUp: (f, l, g) => f.bolt({ from: at(0, 1, 0), to: at(0, 60, 0), level: l, golden: g, remote: true }),
  zombiePop: (f) => f.zombiePop(at(), { color: 0x609a43, scale: 1.9 }),
  explosion: (f, l) => f.explosion(at(0, 0.5), { radius: l }),
  fuse: (f) => f.fuse(at()), rocketTrail: (f) => f.rocketTrail(at()), jet: (f) => f.jet(at()), jetDir: (f) => f.jet(at(), at(0, -1, 0)),
  fireworkAny: (f) => f.firework(at()),
  firework: (f, l) => f.firework(at(), { colors: [0xe03e46, 0xffcf59], shape: ['star', 'heart', 'ring', 'smile', 'flower'][l - 1] }),
  jump: (f) => f.jump(at()), land: (f) => f.land(at(), 1.2, 0x7db274), step: (f) => f.step(at(), 0x7db274), speed: (f) => f.speed(at(), at(0, 0, 1)),
  blockBreak: (f) => f.blockBreak(at(), 0xbe7747), blockPlace: (f) => f.blockPlace(at(), 0xbe7747),
  quizCorrect: (f) => f.quizCorrect(at()), quizFixed: (f) => f.quizFixed(at()), quizMove: (f) => f.quizMove(at(), at(30, 4, -12)), quizMoveSame: (f) => f.quizMove(at(), at()),
  pickup: (f) => f.pickup(at(), 0xffcf59), levelUp: (f) => f.levelUp(at()), portal: (f) => f.portal(at(), 0x5597ac), portalIdle: (f) => f.portal(at(), 0x5597ac, { idle: true }),
  gunUpgrade: (f, l) => f.gunUpgrade(at(), l), burst: (f) => f.burst(at(), 0xf6ac3e, 14), burstSmall: (f) => f.burst(at(), 0xf6ac3e, 1, 0.2),
};

for (const calm of [false, true]) test(`every effect is drawable, finite and ends (calm=${calm})`, () => {
  const { fx, solid, quad, run } = setup({ calm });
  for (const [name, play] of Object.entries(EFFECTS)) for (let level = 1; level <= 5; level++) {
    play(fx, level, level % 2 === 0);
    let seen = 0;
    run(4.5, () => {
      const s = fx.stats();
      seen = Math.max(seen, s.live);
      assert.ok(s.drawCalls <= 2);
      const data = quad.geometry.attributes.iPos.data.array;
      for (let i = 0; i < solid.count * 16; i++) if (!Number.isFinite(solid.instanceMatrix.array[i])) assert.fail(`${name} ${level}: broken matrix`);
      for (let i = 0; i < quad.geometry.instanceCount * 20; i++) if (!Number.isFinite(data[i])) assert.fail(`${name} ${level}: broken light quad`);
    });
    if (!/fuse|rocketTrail|speed|Idle|jet/.test(name)) assert.ok(seen > 0, `${name} shows nothing`);
    assert.deepEqual(fx.stats(), { live: 0, pieces: 0, flashes: 0, bolts: 0, drawCalls: 0 }, `${name} ${level} did not end`);
    assert.ok(!solid.visible && !quad.visible, 'idle layer is still drawn');
  }
});

test('a bolt runs dead straight from→to and never passes the end point', () => {
  const { fx, solid, quad } = setup();
  const from = new THREE.Vector3(1, 2, 3), to = new THREE.Vector3(40, 9, 70), dir = to.clone().sub(from).normalize(), len = from.distanceTo(to), p = new THREE.Vector3();
  for (let level = 1; level <= 5; level++) {
    fx.bolt({ from, to, level });
    let head = 0;
    for (let i = 0; i < 90; i++) {
      fx.update(DT, camera);
      const flying = (i + 1) * DT * 140 < len;
      for (let k = 0; k < solid.count; k++) {
        p.fromArray(solid.instanceMatrix.array, k * 16 + 12).sub(from);
        const along = p.dot(dir), off = p.addScaledVector(dir, -along).length();
        assert.ok(off < 1.4, `level ${level}: a piece is ${off.toFixed(2)} off the line`);
        assert.ok(along > -1.2 && along <= Math.min(len, (i + 1) * DT * 140) + 0.6, `level ${level}: a piece is ahead of the bolt`);
        head = Math.max(head, along);
      }
      const q = quad.geometry.attributes.iPos.data.array;
      if (flying) { // 줄기(판)의 중심도 같은 직선 위에 있다
        const beam = Array.from({ length: quad.geometry.instanceCount }, (_, k) => k * 20).find((o) => Math.floor(q[o + 3]) === 3);
        p.fromArray(q, beam).sub(from); const along = p.dot(dir);
        assert.ok(p.addScaledVector(dir, -along).length() < 0.45);
      }
    }
    assert.ok(head > len * 0.6, `level ${level}: head never got near the target`);
    assert.equal(fx.stats().bolts, 0);
  }
});

test('the trail stays 0.15-0.3 s after a point-blank hit, then ends', () => {
  const { fx, run } = setup();
  for (let level = 1; level <= 5; level++) {
    const id = fx.bolt({ from: at(0, 1, 0), to: at(0, 1, 500), level });
    fx.update(DT, camera);
    fx.endBolt(id, at(0, 1, 2));
    run(0.13); assert.equal(fx.stats().bolts, 1, `level ${level} vanished at once`); assert.ok(fx.stats().drawCalls > 0);
    run(0.2); assert.equal(fx.stats().bolts, 0, `level ${level} stayed too long`);
  }
  fx.endBolt(9999, at()); // 이미 끝난 총알을 끝내도 괜찮다
});

// 한 발씩 쏠 때와, 연달아 쏴서 작게 그릴 때(총알은 장식이 달리는 9칸을 지난 뒤) 모두
for (const rapid of [false, true]) test(`gun levels differ by shape, not only by colour (rapid=${rapid})`, () => {
  const { fx, solid, quad, run } = setup({ calm: true });
  const looks = new Set();
  for (let level = 1; level <= 5; level++) {
    for (const show of [EFFECTS.muzzle, EFFECTS.bolt, EFFECTS.zombieHit]) {
      run(1); if (rapid) { EFFECTS.muzzle(fx, 1); run(0.2); EFFECTS.muzzle(fx, 1); }
      fx.clear(); show(fx, level, false); run(rapid && show === EFFECTS.bolt ? 0.15 : 2 * DT);
      const q = quad.geometry.attributes.iPos.data.array, kinds = [];
      for (let k = 0; k < quad.geometry.instanceCount; k++) kinds.push(Math.floor(q[k * 20 + 3]) + ':' + q[k * 20 + 7]);
      looks.add(`${show.name}|${kinds.sort().join()}|${solid.count}`);
    }
  }
  assert.equal(looks.size, 15);
});

test('chips land on the ground instead of sinking', () => {
  const { fx, solid, run } = setup();
  fx.blockBreak(at(0, 0.5), 0xbe7747); fx.zombiePop(at(4, 0), {}); fx.burst(at(8, 3), 0xf6ac3e, 40);
  let lowest = 9;
  run(1.6, () => { for (let k = 0; k < solid.count; k++) lowest = Math.min(lowest, solid.instanceMatrix.array[k * 16 + 13]); });
  assert.ok(lowest > -0.05, `a chip fell to ${lowest}`);
});

test('full pools: bounded, no new buffers, cheap to update', (t) => {
  const { fx, solid, quad, run } = setup();
  const buffers = [solid.instanceMatrix.array, solid.instanceColor.array, quad.geometry.attributes.iPos.data.array];
  const fill = () => {
    for (let i = 0; i < 90; i++) fx.burst(at(Math.random() * 20, 6, 8), 0xf6ac3e, 14);
    for (let i = 0; i < 60; i++) fx.gunUpgrade(at(), 5);
    for (let i = 0; i < 60; i++) fx.bolt({ from: at(0, 1, 0), to: at(0, 1, 500), level: 3 + (i % 3), golden: true });
  };
  let total = 0, worst = 0, n = 0;
  for (let round = 0; round < 30; round++) {
    fill();
    for (let i = 0; i < 12; i++) {
      const t0 = performance.now(); fx.update(DT, camera); const ms = performance.now() - t0;
      if (round > 5) { total += ms; worst = Math.max(worst, ms); n++; }
      assert.ok(solid.count <= solid.instanceMatrix.count && quad.geometry.instanceCount <= 420 && fx.stats().bolts <= 32);
    }
  }
  t.diagnostic(`update with full pools: mean ${(total / n).toFixed(3)} ms, worst ${worst.toFixed(2)} ms, live ${fx.stats().live}`);
  assert.ok(total / n < 3, `mean ${(total / n).toFixed(2)} ms`);
  run(6);
  assert.equal(fx.stats().live, 0);
  assert.deepEqual([solid.instanceMatrix.array, solid.instanceColor.array, quad.geometry.attributes.iPos.data.array].map((b, i) => b === buffers[i]), [true, true, true]);
});

test('chained explosions flash once; calm uses fewer pieces; clear and dispose leave nothing', () => {
  const { scene, fx, lights } = setup();
  for (let i = 0; i < 20; i++) fx.explosion(at(i, 1), { radius: 4.6 });
  assert.equal(lights.length, 1);
  const many = fx.stats().pieces;
  fx.clear(); assert.equal(fx.stats().live, 0);
  fx.setCalm(true);
  for (let i = 0; i < 20; i++) fx.explosion(at(i, 1), { radius: 4.6 });
  assert.ok(fx.stats().pieces < many * 0.55, `${fx.stats().pieces} of ${many}`);
  fx.dispose(); assert.equal(scene.children.length, 0);
});

test('rapid own fire draws small; slow fire and friends do not', () => {
  const second = (gap, remote) => { // 두 번째 발의 총구 번쩍임 중 가장 큰 것
    const { fx, quad, run } = setup();
    fx.muzzle(at(), at(0, 0, 1), { level: 3, remote }); run(gap);
    const again = fx.muzzle(at(), at(0, 0, 1), { level: 3, remote }); fx.update(DT, camera);
    const q = quad.geometry.attributes.iPos.data.array;
    let size = 0;
    for (let k = 0; k < quad.geometry.instanceCount; k++) size = Math.max(size, Math.hypot(q[k * 20 + 4], q[k * 20 + 5], q[k * 20 + 6]));
    return { again, size };
  };
  const slow = second(0.5), fast = second(0.2), friend = second(0.2, true);
  assert.deepEqual([slow.again, fast.again, friend.again], [false, true, false]);
  assert.ok(fast.size < slow.size * 0.6, `${fast.size} ${slow.size}`);
  assert.ok(friend.size > slow.size * 0.95);
});

test('full bolt pool: friends give way first, my own bolt keeps flying', () => {
  const { fx, solid } = setup();
  fx.bolt({ from: at(0, 1, 0), to: at(0, 1, 500), speed: 30 });
  for (let i = 0; i < 60; i++) { fx.bolt({ from: at(9, 1, 0), to: at(9, 1, 500), speed: 30, remote: true }); fx.update(0.005, camera); }
  assert.equal(fx.stats().bolts, 32);
  let mine = 0;
  for (let k = 0; k < solid.count; k++) if (Math.abs(solid.instanceMatrix.array[k * 16 + 12]) < 3) mine++;
  assert.ok(mine > 0);
});

test('bolts that flew out of sight free their place', () => {
  const { fx, run } = setup();
  fx.bolt({ from: at(0, 1, 0), to: at(0, 1, 580) }); run(3);
  assert.equal(fx.stats().bolts, 0);
});
