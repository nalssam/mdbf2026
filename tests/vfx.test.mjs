// 이펙트 엔진 검사 (GPU 없이 실행) — 모든 연출이 끝나는지, 총알이 곧은지, 풀이 넘치지 않는지
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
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
  chain: (f) => f.chain(at(0, 1, 4), at(3, 1, 9)), chainSame: (f) => f.chain(at(), at()), freeze: (f, l) => f.freeze(at(0, 0), l * 0.6), rocketFlame: (f) => f.rocketFlame(at(), at(0, 0, 1)),
  roll: (f) => f.roll(at(0, 0), at(1, 0, 0)), rollStill: (f) => f.roll(at(0, 0), at(0, 0, 0)), dash: (f) => f.dash(at(0, 0, 0), at(0, 0, 7)), dashSame: (f) => f.dash(at(), at()), dashUp: (f) => f.dash(at(0, 0), at(0, 6)),
  fly: (f) => f.fly(at(0, 5)), tired: (f) => f.tired(at(0, 0)), evolve: (f, l) => f.evolve(at(0, 0), l * 2), auraIdle: (f, l) => f.aura(at(0, 0), l * 2, 0.05),
  meteorLand: (f, l) => f.meteorLand(at(0, 0), l * 0.3), bossLand: (f) => f.bossLand(at(0, 0), 6), ring: (f) => f.ring(at(0, 0), 1, 9, 0.6, 0xf0642a), ringMark: (f) => f.ring(at(0, 0), 4, 4, 1, 0xe03e46),
  boulderTrail: (f) => f.boulderTrail(at(0, 5)), bossPop: (f) => f.bossPop(at(0, 0), [0x6b4b99, 0x8f6fd6]), bossPopPlain: (f) => f.bossPop(at(0, 0)), smite: (f) => f.smite(at(0, 0), 10.5), dazzle: (f) => f.dazzle(at(0, 2)), festival: (f) => f.festival(at(0, 0), 24),
  popAlong: (f) => f.zombiePop(at(), { color: 0x609a43, scale: 1.1, dir: at(0, 0, 1) }),
};
for (let gun = 2; gun <= 8; gun++) {
  EFFECTS['muzzleGun' + gun] = (f, level, golden) => f.muzzle(at(), at(0, 0, 1), { level, golden, gun });
  EFFECTS['impactGun' + gun] = (f, level, golden) => f.impact(at(), at(0, 0, -1), { level, golden, gun, color: 0xbdb39e });
  EFFECTS['hitGun' + gun] = (f, level, golden) => f.zombieHit(at(), at(0, 0, 1), { level, golden, gun, crit: golden });
  EFFECTS['boltGun' + gun] = (f, level, golden) => f.bolt({ from: at(0, 1, 0), to: at(0, 1, 60), level, golden, gun });
}

for (const calm of [false, true]) test(`every effect is drawable, finite and ends (calm=${calm})`, () => {
  const { fx, solid, quad, run } = setup({ calm });
  for (const [name, play] of Object.entries(EFFECTS)) for (let level = 1; level <= 5; level++) {
    play(fx, level, level % 2 === 0);
    let seen = 0;
    run(6.5, () => {
      const s = fx.stats();
      seen = Math.max(seen, s.live);
      assert.ok(s.drawCalls <= 2);
      const data = quad.geometry.attributes.iPos.data.array;
      for (let i = 0; i < solid.count * 16; i++) if (!Number.isFinite(solid.instanceMatrix.array[i])) assert.fail(`${name} ${level}: broken matrix`);
      for (let i = 0; i < quad.geometry.instanceCount * 20; i++) if (!Number.isFinite(data[i])) assert.fail(`${name} ${level}: broken light quad`);
    });
    if (!/fuse|rocketTrail|rocketFlame|boulderTrail|speed|Idle|jet|dashSame|fly/.test(name)) assert.ok(seen > 0, `${name} shows nothing`);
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

// ---------- 총마다 다른 모습, 땅의 고리, 타격 멈춤 ----------
const STRIDE = 20;
const quadsOf = (quad) => Array.from({ length: quad.geometry.instanceCount }, (_, k) => quad.geometry.attributes.iPos.data.array.subarray(k * STRIDE, (k + 1) * STRIDE));

test('the seven guns each have their own muzzle, bolt, impact and hit silhouette', () => {
  const { fx, solid, quad, run } = setup();
  for (const what of ['muzzleGun', 'boltGun', 'impactGun', 'hitGun']) {
    const looks = new Set();
    for (let gun = 2; gun <= 8; gun++) {
      run(1); fx.clear(); EFFECTS[what + gun](fx, 1, false); run(what === 'boltGun' ? 0.2 : 2 * DT);
      looks.add(quadsOf(quad).map((q) => Math.floor(q[3]) + ':' + q[7]).sort().join() + '|' + solid.count);
    }
    assert.equal(looks.size, 7, what);
  }
});

test('bolts of every gun keep to the line and never show past the end point', () => {
  const { fx, solid, run } = setup();
  const speed = { 5: 260, 7: 70 };
  for (let gun = 2; gun <= 8; gun++) for (const level of [1, 5]) {
    const v = speed[gun] || 140;
    fx.bolt({ from: at(0, 2, 0), to: at(0, 2, 50), gun, level, speed: v });
    let t = 0, far = 0;
    run(1.2, () => {
      if (solid.visible) for (let k = 0; k < solid.count; k++) {
        const [x, y, z] = solid.instanceMatrix.array.subarray(k * 16 + 12, k * 16 + 15);
        assert.ok(Math.hypot(x, y - 2) < 1.4, `gun ${gun}: ${Math.hypot(x, y - 2).toFixed(2)} off the line`);
        assert.ok(z <= Math.min(50, t * v) + 0.7, `gun ${gun}: a piece at ${z.toFixed(1)} is ahead of the bolt`);
        far = Math.max(far, z);
      }
      t += DT;
    });
    assert.ok(far > 20 || gun === 6, `gun ${gun}: nothing flew`); // 번개총은 몸통 전체가 빛줄기다
    assert.equal(fx.stats().bolts, 0);
  }
});

test('a ground ring is drawn exactly at r0→r1 over its time; equal radii stand still as a mark', () => {
  const { fx, solid, quad } = setup();
  const radius = () => {
    const edge = [];
    for (let k = 0; k < solid.count; k++) { const o = k * 16 + 12; edge.push(Math.hypot(solid.instanceMatrix.array[o], solid.instanceMatrix.array[o + 2] - 6)); }
    const disc = quadsOf(quad).find((q) => Math.floor(q[3]) === 6);
    return { edge: edge.length ? edge.reduce((a, b) => a + b) / edge.length : null, disc: disc && Math.hypot(disc[4], disc[5], disc[6]) };
  };
  fx.ring(at(0, 0), 1, 9, 0.8, 0xf0642a);
  for (let i = 1; i <= 42; i++) {
    fx.update(DT, camera);
    const want = 1 + 8 * i * DT / 0.8, got = radius();
    assert.ok(Math.abs(got.disc - want) < 0.3, `disc ${got.disc} want ${want.toFixed(2)}`);
    assert.ok(Math.abs(got.edge - want) < 0.5, `blocks ${got.edge} want ${want.toFixed(2)}`);
  }
  fx.clear(); fx.ring(at(0, 0), 4, 4, 1, 0xe03e46);
  for (let i = 1; i <= 50; i++) { fx.update(DT, camera); assert.ok(Math.abs(radius().disc - 4) < 0.05); }
});

test('hit-stop: setSlow nearly freezes effects, lets go by itself, and calm mode never stops', () => {
  const moved = (calm, slow, wait = 0) => {
    const { fx, solid, run } = setup({ calm });
    fx.blockBreak(at(0, 3), 0xbe7747); run(0.05);
    if (slow) fx.setSlow(slow);
    run(wait);
    const before = solid.instanceMatrix.array.slice(0, 16); run(DT);
    return Math.hypot(...[12, 13, 14].map((i) => solid.instanceMatrix.array[i] - before[i]));
  };
  assert.ok(moved(false, 0.05) < moved(false, 0) * 0.35);
  assert.ok(moved(true, 0.05) > 0.005, 'calm mode stopped');
  assert.ok(moved(false, 0.05, 0.4) > 0.005, 'a forgotten setSlow froze the effects');
});

test('big bright flashes come at most three times a second, whatever goes off', () => {
  const { fx, lights, run } = setup();
  const times = [];
  let t = 0;
  const acts = [(p) => fx.explosion(p, { radius: 2.6 }), (p) => fx.meteorLand(p, 1), (p) => fx.smite(p, 10), (p) => fx.bossPop(p, [0x6b4b99])];
  run(6, (i) => { // 0.1초마다 무언가 크게 터진다
    const n = lights.length;
    if (i % 6 === 0) acts[(i / 6) % 4](at(i % 5, 0));
    if (lights.length > n) times.push(t);
    t += DT;
  });
  assert.ok(times.length > 6, 'nothing lit up');
  for (const t0 of times) assert.ok(times.filter((x) => x >= t0 && x < t0 + 1 - 1e-6).length <= 3, `more than three flashes in the second after ${t0.toFixed(2)}`);
});

test('an explosion is layered: flash, dirt thrown high, then small fires and smoke that outlast it', () => {
  const { fx, solid, run } = setup();
  fx.explosion(at(0, 0.5), { radius: 2.6 });
  let top = 0;
  run(1.2, () => { for (let k = 0; k < solid.count; k++) top = Math.max(top, solid.instanceMatrix.array[k * 16 + 13]); });
  assert.ok(top > 5, `dirt only reached ${top.toFixed(1)}`);
  run(2.3); assert.ok(fx.stats().pieces > 0, 'nothing left after 3.5 s');
  run(2.5); assert.equal(fx.stats().live, 0);
});

test('a kill bursts along the shot; dazzle called every frame stays small', () => {
  const { fx, solid, quad, run } = setup();
  const mean = () => { let z = 0; for (let k = 0; k < solid.count; k++) z += solid.instanceMatrix.array[k * 16 + 14]; return z / solid.count - 6; };
  EFFECTS.popAlong(fx); run(0.3); const along = mean();
  fx.clear(); EFFECTS.zombiePop(fx); run(0.3);
  assert.ok(along > mean() + 0.5, `${along} ${mean()}`);
  fx.clear();
  run(3, () => { fx.dazzle(at(0, 2)); assert.ok(quad.geometry.instanceCount < 30); });
});

// ---------- 소리 ----------
test('sounds: every new name plays, and opts.pitch raises the tone within limits', () => {
  const src = fs.readFileSync(new URL('../public/js/theme.js', import.meta.url), 'utf8');
  const tones = [], clock = { t: 0 }, heard = {};
  const param = (on) => ({ value: 0, setValueAtTime(v) { on?.(v); }, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(v) { assert.ok(v > 0); }, setTargetAtTime() {} });
  const node = (on) => ({ gain: param(), frequency: param(on), Q: param(), connect: (n) => n, disconnect() {}, start() { clock.starts++; }, stop() {} });
  class AudioContext {
    state = 'running'; sampleRate = 8000; destination = {};
    get currentTime() { return clock.t; }
    createGain() { return node(); } createOscillator() { return node((v) => tones.push(v)); } createBiquadFilter() { return node(); }
    createBufferSource() { return node(); } createWaveShaper() { return node(); } createBuffer(_, n) { return { getChannelData: () => new Float32Array(n) }; }
  }
  const el = () => ({ classList: { toggle() {} }, appendChild() {}, style: {} });
  const win = { AudioContext, CustomEvent: class {}, dispatchEvent() {}, performance, setTimeout() {}, clearTimeout() {}, addEventListener: (e, f) => { heard[e] = f; },
    localStorage: { getItem: () => null, setItem() {} }, document: { documentElement: el(), head: el(), createElement: el, body: el() } };
  win.window = win; vm.runInNewContext(src, win); heard.pointerdown({});
  const play = (name, opts) => { clock.t += 5; clock.starts = 0; tones.length = 0; win.BQ.sound(name, opts); return tones[0]; };
  for (const name of ['lock', 'crit', 'combo', 'roll', 'dash', 'fly', 'tired', 'gun2', 'gun3', 'gun4', 'gun5', 'gun6', 'gun7', 'gun8', 'rocketBoom', 'freeze', 'zap', 'bossStep', 'bossLeap', 'bossLand', 'bossRoar', 'smite', 'festival', 'evolve', 'buy']) {
    play(name); assert.ok(clock.starts > 0, name);
  }
  const base = play('lock');
  assert.equal(play('lock', { pitch: 1.5 }), base * 1.5);
  assert.deepEqual([play('lock', { pitch: 99 }), play('lock', { pitch: 0.01 }), play('lock', { pitch: NaN })], [base * 2.5, base * 0.5, base]);
});
