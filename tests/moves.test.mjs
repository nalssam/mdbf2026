// 구르기·대시·비행과 기운 검사 (브라우저 없이)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMoves, MOVE } from '../public/js/game/moves.js';

const GROUND = { grounded: true, canFly: true }, AIR = { grounded: false, canFly: true };
const HOLD = { ...AIR, jumpHeld: true };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not about ${b}`);
function run(m, sec, ctx, dt = 1 / 60, each) { for (let i = 0, n = Math.round(sec / dt); i < n; i++) { const r = m.update(dt, ctx); if (each) each(r, dt); } }

test('roll: cost, distance, time and direction — the same at any frame rate', () => {
  for (const dt of [1 / 120, 1 / 60, 1 / 24, 0.1, 0.5]) for (const [kind, go] of [['roll', 'tryRoll'], ['dash', 'tryDash']]) {
    const m = createMoves();
    assert.equal(m[go](3, 4, GROUND), true);
    assert.equal(m.state, kind);
    near(m.stamina, 100 - MOVE[kind].cost);
    near(m.dir.x, 0.6); near(m.dir.z, 0.8);
    let x = 0, z = 0, sec = 0;
    while (m.state === kind) { const r = m.update(dt, GROUND); x += r.move.x * dt; z += r.move.z * dt; sec += dt; assert.ok(sec < 2); }
    near(Math.hypot(x, z), MOVE[kind].dist, 1e-6); near(x / z, 0.75);
    assert.ok(sec >= MOVE[kind].sec - 1e-9 && sec < MOVE[kind].sec + dt + 1e-9);
    assert.equal(m.update(dt, GROUND).move, null, 'control returns to the player');
  }
});

test('it starts fast and eases into walking speed', () => {
  const m = createMoves(), v = [];
  m.tryRoll(0, 1, GROUND);
  while (m.state === 'roll') v.push(m.update(1 / 60, GROUND).move.z);
  for (let i = 1; i < v.length - 1; i++) assert.ok(v[i] < v[i - 1]);
  assert.ok(v[0] > 14 && v.at(-2) > 5 && v.at(-2) < 8, `${v[0]} → ${v.at(-2)}`);
});

test('invulnerable only for the first part', () => {
  for (const [go, safe] of [['tryRoll', 0.35], ['tryDash', 0.2]]) {
    const m = createMoves();
    assert.equal(m.invulnerable, false);
    m[go](1, 0, GROUND);
    assert.equal(m.invulnerable, true);
    run(m, safe - 0.01, GROUND, 0.01); assert.equal(m.invulnerable, true);
    run(m, 0.02, GROUND, 0.01); assert.equal(m.invulnerable, false);
  }
});

test('where a roll and a dash are allowed', () => {
  const ok = (go, ctx, x = 1) => createMoves()[go](x, 0, ctx);
  assert.equal(ok('tryRoll', AIR), false); assert.equal(ok('tryRoll', { grounded: true, swimming: true }), false);
  assert.equal(ok('tryDash', AIR), false); assert.equal(ok('tryDash', { ...AIR, airDash: true }), true);
  assert.equal(ok('tryDash', { ...AIR, swimming: true }), true);
  assert.equal(ok('tryRoll', GROUND, 0), false, 'no direction'); assert.equal(ok('tryRoll', GROUND, NaN), false);
  const m = createMoves(); m.tryRoll(1, 0, GROUND);
  assert.equal(m.tryDash(1, 0, GROUND), false, 'one move at a time'); near(m.stamina, 78);
});

test('an empty gauge means tired until a quarter is back', () => {
  const m = createMoves();
  let told = 0;
  const each = (r) => { told += r.tiredNow ? 1 : 0; };
  for (let i = 0; i < 3; i++) { assert.equal(m.tryDash(1, 0, GROUND), true); run(m, 0.25, GROUND, 1 / 60, each); } // 마지막 한 번은 남은 기운으로 나간다
  assert.equal(m.tired, true); assert.equal(m.stamina, 0); assert.equal(told, 1, 'told exactly once');
  assert.equal(m.tryRoll(1, 0, GROUND), false); assert.equal(m.tryDash(1, 0, GROUND), false);
  run(m, 0.35, GROUND); near(m.stamina, 0, 0.3); // 마지막으로 쓴 뒤 0.6초까지는 차지 않는다
  run(m, 0.75, GROUND); assert.equal(m.tired, true);
  run(m, 0.15, GROUND); assert.equal(m.tired, false); assert.ok(m.stamina >= 25 && m.stamina < 30);
  assert.equal(m.tryRoll(1, 0, GROUND), true);
});

test('regeneration: 30 per second, half in the air, never above the maximum', () => {
  for (const [ctx, want] of [[GROUND, 30], [AIR, 15], [{ swimming: true }, 30]]) {
    const m = createMoves();
    for (let i = 0; i < 2; i++) { m.tryDash(1, 0, GROUND); run(m, 0.22, GROUND, 0.01); }
    run(m, 0.38, ctx, 0.01); near(m.stamina, 32, 0.01);
    run(m, 1, ctx, 0.01); near(m.stamina, 32 + want, 0.01);
    run(m, 9, ctx); assert.equal(m.stamina, 100);
  }
});

test('a tap jumps, holding flies, releasing drops', () => {
  const m = createMoves();
  run(m, 0.5, { ...GROUND, jumpHeld: true }); assert.equal(m.state, 'none', 'nothing on the ground');
  run(m, 0.2, HOLD, 0.01, (r) => assert.equal(r.fly, false));
  run(m, 0.03, HOLD, 0.01); assert.equal(m.state, 'fly');
  const r = m.update(0.01, HOLD); assert.equal(r.fly, true); assert.equal(r.rise, 7.5); assert.equal(r.glide, false);
  assert.equal(m.update(0.01, AIR).fly, false); assert.equal(m.state, 'none');
  run(m, 0.2, HOLD, 0.01, (q) => assert.equal(q.fly, false)); // 다시 누르면 처음부터 센다 — 두 번째 톡은 이중 점프로 남는다
  m.update(0.01, AIR);
  for (let i = 0; i < 9; i++) { run(m, 0.15, HOLD, 0.01, (q) => assert.equal(q.fly, false)); run(m, 0.05, AIR, 0.01); }
});

test('flight spends 22 per second, then glides while still holding', () => {
  const m = createMoves();
  let fly = 0, glide = 0;
  run(m, 0.22 + 100 / 22 + 0.3, HOLD, 0.01, (r, dt) => { if (r.fly) fly += dt; if (r.glide) { assert.equal(r.fly, false); glide += dt; } });
  near(fly, 100 / 22, 0.03); assert.ok(glide > 0.2); assert.equal(m.tired, true);
  assert.equal(m.update(0.01, AIR).glide, false, 'releasing drops');
  const strong = createMoves(); strong.setMax(200);
  fly = 0; run(strong, 12, HOLD, 0.01, (r, dt) => { if (r.fly && !strong.tired) fly += dt; });
  assert.ok(fly > 9, `${fly}`);
});

test('jetpack fuel goes first and works even when tired', () => {
  const m = createMoves();
  let fuel = 1;
  const ctx = { ...HOLD };
  const step = (sec) => run(m, sec, ctx, 0.01, (r) => { fuel -= r.fuelUsed; ctx.jetFuel = fuel; });
  ctx.jetFuel = fuel;
  step(1.1); assert.equal(m.stamina, 100); assert.ok(fuel < 0.13 && fuel > 0.1);
  step(0.5); near(fuel, 0, 1e-9); assert.ok(m.stamina < 100);
  const t = createMoves(); for (let i = 0; i < 3; i++) { t.tryDash(1, 0, GROUND); run(t, 0.23, GROUND); }
  assert.equal(t.tired, true);
  run(t, 0.3, { ...HOLD, jetFuel: 3 }); assert.equal(t.state, 'fly'); assert.equal(t.stamina, 0);
});

test('ceiling, sky course and water', () => {
  const at = (height, extra) => { const m = createMoves(); run(m, 0.3, { ...HOLD, ...extra, height }); return { ...m.update(1 / 60, { ...HOLD, ...extra, height }) }; };
  assert.equal(at(10).rise, 7.5); assert.equal(at(34).rise, 0); assert.ok(at(33).rise > 0 && at(33).rise < 7.5);
  assert.equal(at(50).rise, -5, 'above the ceiling it sinks slowly');
  const course = at(5, { canFly: false, jetFuel: 9 });
  assert.equal(course.fly, false); assert.equal(course.glide, false); assert.equal(course.fuelUsed, 0);
  assert.equal(at(0, { swimming: true }).fly, false);
});

test('counter: one double-damage chance within a second after a dodging roll', () => {
  const m = createMoves();
  assert.equal(m.noteDodged(), false); assert.equal(m.takeCounter(), false);
  const roll = () => { m.refill(); assert.ok(m.tryRoll(1, 0, GROUND)); };
  roll(); run(m, 0.46, GROUND); assert.equal(m.takeCounter(), false, 'nothing was dodged');
  roll(); assert.equal(m.noteDodged(), true); assert.equal(m.noteDodged(), false, 'announced once');
  run(m, 0.5, GROUND); assert.equal(m.counterReady, true);
  assert.equal(m.takeCounter(), true); assert.equal(m.takeCounter(), false);
  roll(); m.noteDodged(); run(m, 0.45 + 1.05, GROUND); assert.equal(m.takeCounter(), false, 'too late');
  roll(); run(m, 0.4, GROUND, 0.01); assert.equal(m.noteDodged(), false, 'after the safe part it is a hit');
  m.stop(); m.refill(); m.tryDash(1, 0, GROUND); assert.equal(m.noteDodged(), false, 'only rolls');
});

test('setMax, refill and stop', () => {
  const m = createMoves();
  m.setMax(150); assert.equal(m.max, 150); assert.equal(m.stamina, 150);
  for (let i = 0; i < 5; i++) { m.tryDash(1, 0, GROUND); run(m, 0.23, GROUND); }
  assert.equal(m.tired, true);
  m.refill(); assert.equal(m.tired, false); assert.equal(m.stamina, 150);
  m.setMax(100); assert.equal(m.stamina, 100);
  m.tryRoll(1, 0, GROUND); m.stop();
  assert.equal(m.state, 'none'); assert.equal(m.invulnerable, false); assert.equal(m.update(1 / 60, GROUND).move, null); near(m.stamina, 78);
});
