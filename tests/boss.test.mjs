// 거대 보스 검사 (GPU 없이 실행) — 가짜 세계에서 몇 분씩 돌려 보며, 끈질기지만 공정한지 확인해요
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createModelBatch } from '../public/js/game/voxel-batch.js';
import * as BM from '../public/js/game/boss-model.js';
import * as B from '../public/js/game/boss.js';

const DT = 1 / 30, { BOSS } = B;
// 평평한 땅(발 높이 0.5). tower = 가운데가 (x, z)인 폭 n, 높이 h의 탑, keep = 성 반폭
function setup({ tower = null, keep = 12.6, tall = () => 0, maxHp = 100, level = 1, hole = () => false, spawn = { x: 30, y: 0.5, z: 30 } } = {}) {
  const inTower = (x, z) => tower && Math.abs(x - tower.x) <= tower.n && Math.abs(z - tower.z) <= tower.n;
  const top = (x, z) => (inTower(x, z) ? tower.h : tall(x, z));
  const log = { hurt: [], rings: [], sounds: [], summon: 0, shakes: 0, vfx: {}, evt: [] };
  const p = { x: 40, y: 0.5, z: 40, vx: 0, vz: 0, grounded: true, high: false, inCastle: false };
  const env = { hold: false, quiz: null };
  const world = {
    player: () => p, hold: () => env.hold, quizSafe: () => env.quiz,
    groundAt: (x, z) => (Math.abs(x) > 72 || Math.abs(z) > 72 || hole(x, z) ? null : top(x, z) + 0.5), hillAt: () => 0,
    solid: (x, y, z) => !hole(x, z) && y <= top(x, z), flatSpot: (x, z, r) => { for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (top(x + a, z + b) !== top(x, z)) return false; return true; },
    inKeep: (x, z) => Math.abs(x) < keep && Math.abs(z) < keep,
    hurt: (dmg, from, o) => log.hurt.push({ dmg, from, ring: o.ring, at: time, state: boss.info()?.state }), summon: (n) => { log.summon += n; }, shake: () => { log.shakes++; },
    spawnAt: () => spawn, level: () => level, maxHp: () => maxHp,
  };
  const vfx = new Proxy({}, { get: (_, name) => (...a) => { log.vfx[name] = (log.vfx[name] || 0) + 1; if (name === 'ring') log.rings.push(a); } });
  const scene = new THREE.Scene(), batch = createModelBatch(scene, { surfaceBelow: () => 0 }), idle = batch.stats().models;
  let time = 0;
  const boss = B.createBoss({ THREE, scene, batch, vfx, sound: (n) => log.sounds.push(n), world });
  for (const e of ['warn', 'arrive', 'attack', 'hit', 'defeat', 'leave']) boss.on(e, (d) => log.evt.push({ e, at: time, ...d }));
  const run = (sec, each) => { for (let n = Math.round(sec / DT); n > 0; n--) { time += DT; each?.(time); boss.update(DT, time * 1000); } };
  const until = (ok, max = 60, each) => { for (let n = max / DT; n > 0 && !ok(); n--) { time += DT; each?.(time); boss.update(DT, time * 1000); } assert.ok(ok(), '기다리던 일이 일어나지 않았어요: ' + ok); };
  const state = () => boss.info()?.state, events = (e) => log.evt.filter((v) => v.e === e);
  const meet = () => { until(() => boss.active, 90); until(() => state() === 'rest', 10); return boss; };
  const shove = () => { const o = boss.pushOut(p.x, p.y, p.z); if (o) { p.x += o.x; p.z += o.z; } }; // 몸속에 서 있지 않게
  const gap = () => { const i = boss.info(); return Math.hypot(i.x - p.x, i.z - p.z); };
  return { world, boss, p, env, log, run, until, state, events, meet, gap, shove, batch, scene, idle, now: () => time };
}

test('모델: 키가 약 10블록이고, 단계마다 모양이 다르며, 부품 수가 한도 안이다', () => {
  const sig = [0, 1, 2].map((s) => {
    const m = BM.buildBoss(s);
    assert.ok(Math.abs(m.bbox.min[1]) < 0.05 && m.bbox.max[1] > 9 && m.bbox.max[1] < 10.5, `${m.bbox.min[1]}~${m.bbox.max[1]}`);
    assert.ok(m.parts.length <= 160, `${m.parts.length}`);
    assert.deepEqual(Object.keys(m.joints).sort(), ['armL', 'armR', 'body', 'crown', 'head', 'jaw', 'legL', 'legR']);
    assert.ok(m.parts.every((p) => p.m.every(Number.isFinite) && p.joint && Number.isInteger(p.color)));
    assert.deepEqual(m.parts, BM.buildBoss(s).parts);
    return m.parts.length;
  });
  assert.equal(new Set(sig).size, 3);
});

test('자세: 공격 예고마다 윤곽이 다르고, 모든 값이 유한하다', () => {
  const keys = ['crouch', 'stompL', 'lift', 'inhale', 'brace', 'rest', 'sit', 'dizzy'].map((s) => ({ s, p: { ...BM.bossPose(BM.createPose(), s, 0.7, 0.75) } }));
  for (const a of keys) for (const b of keys) if (a !== b) assert.ok(Object.keys(a.p).reduce((n, k) => n + Math.abs(a.p[k] - b.p[k]), 0) > 0.8, `${a.s}와 ${b.s}의 자세가 비슷해요`);
  for (const s of ['walk', 'leap', 'land', 'stompR', 'throw', 'roar', 'charge', 'laugh', 'die']) for (const k of [0, 0.5, 1]) assert.ok(Object.values(BM.bossPose(BM.createPose(), s, k * 2, k, k * 9)).every(Number.isFinite), s);
});

test('규칙: 체력·피해 한도·단계', () => {
  assert.equal(B.bossHp(1), 945); assert.equal(B.bossHp(100), 5400); assert.equal(B.bossHp(999), 5400);
  assert.equal(B.capDamage(18, 100), 18); assert.equal(B.capDamage(18, 40), 14);
  assert.deepEqual([1000, 600, 300].map((h) => B.stageOf(h, 1000)), [0, 1, 2]);
});

test('공격 고르기: 돌아가며 쓰고, 멀면 다가가고, 높으면 바위나 옆자리', () => {
  const base = { dist: 9, high: false, air: false, perch: false, roared: false }, seen = new Set();
  let roared = false;
  for (let turn = 0; turn < 10; turn++) { const a = B.nextAttack({ ...base, turn, roared }); seen.add(a); if (a === 'roar') roared = true; }
  assert.deepEqual([...seen].sort(), ['boulder', 'charge', 'roar', 'slam', 'stomp']);
  assert.equal(B.nextAttack({ ...base, dist: 60, turn: 3 }), 'approach');
  for (let turn = 0; turn < 6; turn++) {
    assert.equal(B.nextAttack({ ...base, high: true, turn }), 'boulder');
    assert.equal(B.nextAttack({ ...base, air: true, turn }), 'boulder');
    assert.notEqual(B.nextAttack({ ...base, turn, roared: true }), 'roar');
    assert.notEqual(B.nextAttack({ ...base, dist: 20, turn }), 'stomp');
  }
  assert.equal(B.nextAttack({ ...base, dist: 3, turn: 2 }), 'hop', '바위를 던지기엔 너무 가까우면 먼저 물러나요');
  assert.notEqual(B.nextAttack({ ...base, dist: 3, turn: 2, hopped: true }), 'hop');
  assert.equal(B.nextAttack({ ...base, high: true, perch: true, turn: 0 }), 'slam');
});

test('도약 길: 시작과 끝이 정확하고 높이 솟았다가 내리꽂힌다', () => {
  const a = { x: 0, y: 0.5, z: 0 }, b = { x: 20, y: 6.5, z: 5 };
  assert.deepEqual({ ...B.arcAt(a, b, 10, 0) }, a);
  const end = B.arcAt(a, b, 10, 1);
  assert.ok(Math.hypot(end.x - b.x, end.y - b.y, end.z - b.z) < 1e-9);
  assert.ok(B.arcAt(a, b, 10, 0.55).y > 16);
  assert.ok(B.arcAt(a, b, 10, 0.9).y - b.y > (b.y + 10 - a.y) * 0.15);
});

test('고리: 땅에 선 학생만 맞고, 뛰거나 높이가 다르거나 지나간 뒤에는 맞지 않는다', () => {
  assert.ok(B.ringHits(4, 4.3, 4.2, 0, true));
  assert.ok(!B.ringHits(4, 4.3, 4.2, 1, false));
  assert.ok(!B.ringHits(4, 4.3, 4.2, 3, true));
  assert.ok(!B.ringHits(5, 5.3, 4.2, 0, true));
});

test('들어온 지 70초 뒤에 쿵쿵 예고를 하고 나타난다 — 읽는 동안의 시간은 세지 않고, 성 안에는 오지 않는다', () => {
  const w = setup();
  w.run(40); w.env.hold = true; w.run(100); w.env.hold = false;
  w.run(28); assert.equal(w.events('warn').length, 0);
  w.p.inCastle = true; w.run(20); assert.equal(w.events('warn').length, 0);
  w.p.inCastle = false; w.run(1); assert.equal(w.events('warn').length, 1);
  assert.equal(w.boss.info(), null); assert.equal(w.boss.active, false);
  w.until(() => w.boss.active, 6);
  assert.ok(w.events('arrive')[0].at - w.events('warn')[0].at >= BOSS.warn - 0.1);
  assert.equal(w.boss.info().maxHp, 945);
  w.until(() => w.state() === 'rest', 8);
  assert.deepEqual(w.log.hurt, [], '나타나는 것만으로 다치지 않아요');
});

test('나타날 자리가 없으면 기다렸다가 다시 찾는다', () => {
  const w = setup({ spawn: null });
  w.run(90); assert.equal(w.boss.active, false);
  w.world.spawnAt = () => ({ x: 30, y: 0.5, z: 30 });
  w.until(() => w.boss.active, 5);
});

test('맵 끝까지 달아나도 한 번에 26블록 안팎씩 뛰어 쫓아온다', () => {
  const w = setup(); w.meet();
  w.p.x = -60; w.p.z = -60;
  let last = w.boss.info(), jump = 0, near = Infinity;
  w.run(25, () => { const i = w.boss.info(); if (i.state === 'land' && last.state !== 'land') { jump = Math.max(jump, Math.hypot(i.x - last.from.x, i.z - last.from.z)); } last = { ...i, from: i.state === 'leap' ? last.from || i : { x: i.x, z: i.z } }; near = Math.min(near, w.gap()); });
  assert.ok(near < 8, `가장 가까웠던 거리 ${near}`);
  assert.ok(jump > 10 && jump <= BOSS.leapMax + 7, `도약 ${jump}`);
});

test('한자리에 가만히 있으면 여러 공격을 골고루 받고, 피해는 정해진 만큼이다', () => {
  const w = setup(); w.meet(); w.run(60, w.shove);
  const kinds = new Set(w.events('attack').map((a) => a.kind));
  assert.deepEqual([...kinds].sort(), ['boulder', 'charge', 'roar', 'slam', 'stomp']);
  assert.equal(w.log.summon, 2, '졸개는 한 번만 불러요');
  assert.ok(w.log.hurt.length >= 8);
  for (const h of w.log.hurt) assert.ok([BOSS.slam, BOSS.ring, BOSS.boulder, BOSS.charge].includes(h.dmg));
  for (let i = 1; i < w.log.hurt.length; i++) assert.ok(w.log.hurt[i].at - w.log.hurt[i - 1].at > 0.2, '같은 공격에 두 번 맞지 않아요');
  const small = setup({ maxHp: 30 }); small.meet(); small.run(40);
  assert.ok(small.log.hurt.length && small.log.hurt.every((h) => h.dmg <= 10), '최대 체력의 35%를 넘지 않아요');
});

test('걸어서 피하기: 표시가 멈춘 뒤 옆으로 걸으면 내려찍기·바위·돌진에 맞지 않는다', () => {
  const w = setup(); w.meet();
  let side = 1, was = '', t0 = 0, a = 0;
  w.run(90, (t) => { // 학생은 공격이 시작될 때마다 0.35초 늦게 알아채고 보스의 옆쪽으로 곧게 걸어요 (초속 6블록)
    const i = w.boss.info(); if (!i) return;
    if (i.state !== was) { was = i.state; t0 = t; if (['leap', 'brace', 'throw'].includes(was)) { side = -side; a = Math.atan2(w.p.x - i.x, w.p.z - i.z) + side * 1.4; } }
    const go = ['leap', 'charge', 'throw', 'brace'].includes(i.state) && t - t0 > 0.35;
    w.p.vx = go ? Math.sin(a) * 6 : 0; w.p.vz = go ? Math.cos(a) * 6 : 0;
    w.p.x += w.p.vx * DT; w.p.z += w.p.vz * DT; w.shove();
  });
  const direct = w.log.hurt.filter((h) => !h.ring), tries = w.events('attack').filter((a) => ['slam', 'boulder', 'charge'].includes(a.kind)).length;
  assert.ok(tries >= 12, `${tries}`);
  assert.ok(direct.length <= 1, `${tries}번 가운데 ${direct.length}번 맞음`);
});

test('고리는 뛰어서 넘을 수 있다', () => {
  const w = setup(); w.meet();
  let air = 0; // 고리가 2블록 앞까지 오면 뛰어요 (공중 0.75초)
  const waves = [];
  w.run(60, () => {
    while (w.log.rings.length) { const [c, r0, r1, sec] = w.log.rings.shift(); waves.push({ c, r: r0, r1, v: (r1 - r0) / sec }); }
    for (const v of waves) { v.r += v.v * DT; const d = Math.hypot(w.p.x - v.c.x, w.p.z - v.c.z) - v.r; if (air <= 0 && d > 0 && d < 1.8 && v.r < v.r1) air = 0.75; }
    air -= DT; w.p.grounded = air <= 0; w.p.y = 0.5 + (air > 0 ? 2 * Math.sin(Math.PI * air / 0.75) : 0); w.shove();
  });
  const rings = w.log.hurt.filter((h) => h.ring).length;
  assert.ok(rings <= 2, `뛰었는데도 고리에 ${rings}번 맞았어요`);
});

test('높은 탑 위의 학생: 평평한 자리가 있으면 옆으로 뛰어오르고, 없으면 바위를 던진다', () => {
  const big = setup({ tower: { x: 40, z: 40, n: 9, h: 14 } }); big.meet();
  big.p.y = 14.5; big.p.high = true;
  big.until(() => big.boss.info().y > 14 && big.state() === 'rest', 30);
  const slim = setup({ tower: { x: 40, z: 40, n: 1, h: 14 } }); slim.meet();
  slim.p.y = 14.5; slim.p.high = true; slim.log.evt.length = 0; slim.log.hurt.length = 0;
  slim.run(25);
  assert.ok(slim.events('attack').every((a) => a.kind === 'boulder'));
  assert.ok(slim.log.hurt.some((h) => h.dmg === BOSS.boulder), '높은 곳에도 바위는 닿아요');
  assert.ok(slim.boss.info().y < 1);
});

test('날고 있는 학생에게는 그 높이로 바위를 던지고, 벽 뒤에 숨으면 맞지 않는다', () => {
  const fly = setup(); fly.meet(); fly.p.y = 18; fly.p.grounded = false; fly.log.hurt.length = 0;
  fly.run(20);
  assert.ok(fly.log.hurt.length && fly.log.hurt.every((h) => h.dmg === BOSS.boulder));
  // 학생이 두꺼운 지붕 아래에 있으면 바위는 지붕에서 부서져요
  const w = setup({ tower: { x: 40, z: 40, n: 1, h: 20 } }); w.meet();
  w.p.y = 15; w.p.high = true; w.log.hurt.length = 0;
  w.world.solid = (x, y, z) => y <= 0 || (Math.abs(x - 40) <= 3 && Math.abs(z - 40) <= 3 && (y === 20 || y === 14 || Math.abs(x - 40) === 3 || Math.abs(z - 40) === 3));
  w.run(20); assert.deepEqual(w.log.hurt, []);
});

test('성 안: 하던 공격을 거두고, 성 밖에 앉아 놀리기만 한다', () => {
  const w = setup(); w.p.x = 20; w.p.z = 0; w.meet();
  w.until(() => w.state() === 'leap', 20);
  w.p.x = 0; w.p.inCastle = true; w.log.hurt.length = 0;
  w.run(40, () => { const i = w.boss.info(); if (!['leap', 'crouch'].includes(i.state)) assert.ok(Math.abs(i.x) > 12.6 || Math.abs(i.z) > 12.6, `성 안에 들어왔어요 ${i.x},${i.z}`); });
  assert.equal(w.state(), 'sit'); assert.deepEqual(w.log.hurt, []);
  const before = w.events('attack').length; w.run(30); assert.equal(w.events('attack').length, before);
  w.p.x = 22; w.p.inCastle = false; w.until(() => w.events('attack').length > before, 10);
});

test('풀지 않은 문항 앞: 안전 고리 밖으로 비켜 앉고 아무도 다치지 않는다 — 어떤 순간에 들어가도', () => {
  for (const when of ['crouch', 'leap', 'stompL', 'throw', 'charge', 'lift', 'rest', 'land']) {
    const w = setup(); w.meet(); w.until(() => w.state() === when, 60);
    w.env.quiz = { x: w.p.x, z: w.p.z, r: 4.2 }; w.log.hurt.length = 0;
    w.run(20);
    assert.deepEqual(w.log.hurt, [], when); assert.equal(w.state(), 'sit', when);
    assert.ok(w.gap() > 4.2 + 3 && w.gap() < 34, `${when}: ${w.gap()}`);
  }
});

test('문제를 읽는 동안 완전히 멈추고, 끝난 뒤에도 날아오던 것에 맞지 않는다', () => {
  for (const when of ['crouch', 'leap', 'stompL', 'stompR', 'throw', 'charge', 'dizzy']) {
    const w = setup(); w.meet();
    if (when === 'dizzy') w.boss.dazzle(5);
    w.until(() => w.state() === when, 60); w.run(0.3);
    const before = JSON.stringify(w.boss.info()).replace(/"state":"\w+"/, ''), sounds = w.log.sounds.length, shakes = w.log.shakes;
    w.log.hurt.length = 0; w.env.hold = true; w.run(120);
    assert.equal(JSON.stringify(w.boss.info()).replace(/"state":"\w+"/, ''), before, when);
    assert.equal(w.log.sounds.length, sounds); assert.equal(w.log.shakes, shakes); assert.deepEqual(w.log.hurt, []);
    w.env.hold = false; w.run(1.5); assert.deepEqual(w.log.hurt, [], when + ' 직후');
    if (when === 'dizzy') assert.ok(w.boss.info().dizzy, '어질어질 시간도 멈춰 있었어요');
  }
});

test('축제 폭죽: 5초 어질어질, 그동안 공격하지 않고 두 배로 아프다', () => {
  const w = setup(); w.meet(); w.until(() => w.state() === 'crouch', 20);
  w.boss.dazzle(5); w.log.hurt.length = 0;
  const hp = w.boss.info().hp;
  w.boss.damage(20); assert.equal(w.boss.info().hp, hp - 40); assert.equal(w.events('hit').at(-1).amount, 40);
  w.run(4.8); assert.ok(w.boss.info().dizzy); assert.equal(w.state(), 'dizzy'); assert.deepEqual(w.log.hurt, []);
  w.run(0.4); assert.ok(!w.boss.info().dizzy);
  w.boss.damage(20); assert.equal(w.boss.info().hp, hp - 60);
});

test('정답 번개: 최대 체력의 20%가 줄고 3초 어질어질 — 어질어질해도 두 배가 되지 않고, 읽는 중에도 듣는다', () => {
  const w = setup({ level: 20 }); w.meet();
  const { maxHp } = w.boss.info();
  w.env.hold = true; w.run(1); w.boss.dazzle(1); w.boss.smite(0.2);
  assert.equal(w.boss.info().hp, maxHp - Math.round(maxHp * 0.2));
  w.run(5); assert.ok(w.boss.info().dizzy); w.env.hold = false;
  w.run(2.8); assert.ok(w.boss.info().dizzy); w.run(0.5); assert.ok(!w.boss.info().dizzy);
});

test('물리치기: 알림은 한 번, 펑 터지고 150초 뒤에 새 체력으로 돌아온다', () => {
  const w = setup(); w.meet();
  assert.equal(w.boss.damage(400), false); assert.equal(w.boss.damage(9999), true);
  assert.equal(w.boss.damage(50), false); assert.equal(w.boss.smite(0.2), false);
  assert.equal(w.boss.info(), null); assert.equal(w.boss.hitRay({ x: 0, y: 5, z: 0 }, { x: 0, y: 0, z: 1 }, 999), null);
  w.run(2); assert.equal(w.events('defeat').length, 1); assert.equal(w.log.vfx.bossPop, 1);
  const t = w.events('defeat')[0].at;
  w.run(140); assert.equal(w.events('warn').length, 1);
  w.until(() => w.boss.active, 30); assert.ok(w.now() - t >= 150);
  assert.equal(w.boss.info().hp, w.boss.info().maxHp);
});

test('학생이 쓰러지면 웃으며 떠나 45초 뒤에 깎인 체력 그대로 돌아온다', () => {
  for (const when of ['rest', 'leap']) {
    const w = setup(); w.meet(); w.boss.damage(300); w.until(() => w.state() === when, 20);
    w.boss.onDown(); w.log.hurt.length = 0; w.run(6);
    assert.equal(w.boss.info(), null, when); assert.equal(w.events('leave')[0].backIn, 45); assert.deepEqual(w.log.hurt, []);
    w.run(35); assert.equal(w.events('warn').length, 1);
    w.until(() => w.boss.active, 20); assert.equal(w.boss.info().hp, 645);
  }
});

test('leave·dispose: 모델과 표시를 남기지 않는다', () => {
  for (const when of ['crouch', 'throw', 'brace', 'leap', 'dizzy']) {
    const w = setup(); w.meet(); if (when === 'dizzy') w.boss.dazzle(5);
    w.until(() => w.state() === when, 60);
    w.boss.leave(); assert.equal(w.boss.active, false); w.run(3);
    assert.equal(w.batch.stats().models, w.idle + 1, when + ': 다시 쓰는 별 모델만 남아요');
    w.boss.dispose(); assert.equal(w.batch.stats().models, w.idle);
  }
});

test('총알: 보이는 몸에 맞고 왕관만 급소이며, 옆으로 빗나가면 맞지 않는다', () => {
  const w = setup(); w.meet();
  const i = w.boss.info(), ray = (x, y, dist = 30) => w.boss.hitRay({ x: i.x + x, y: i.y + y, z: i.z + dist }, { x: 0, y: 0, z: -1 }, 580);
  const chest = ray(0, 4);
  assert.ok(chest && !chest.crit && chest.t > 24 && chest.t < 30);
  let crown = null; for (let y = 7; y < 11 && !crown?.crit; y += 0.1) crown = ray(0, y);
  assert.ok(crown?.crit, '왕관은 정면에서 맞힐 수 있어요');
  assert.equal(ray(0, 13), null); assert.equal(ray(7, 4), null);
  assert.ok(w.boss.hitRay({ x: i.x + 5.6, y: i.y + 3, z: i.z + 30 }, { x: 0, y: 0, z: -1 }, 580, 1.5), 'pad만큼 너그러워요');
  assert.equal(w.boss.hitRay({ x: i.x, y: i.y + 4, z: i.z + 30 }, { x: 0, y: 0, z: -1 }, 10), null, '사거리 밖');
  const a = w.boss.body(); assert.ok(w.boss.hitRay({ x: a.x, y: a.y, z: a.z + 20 }, { x: 0, y: 0, z: -1 }, 580));
});

test('연달아 맞아도 큰 몸이 1초에 세 번 넘게 깜빡이지 않는다', () => {
  const w = setup({ level: 100 }); w.meet();
  const inst = () => { let found = null; w.scene.traverse((o) => { if (o.userData.voxInst?.model.kind === 'boss') found = o.userData.voxInst; }); return found; };
  let on = 0, was = false;
  w.run(5, () => { w.boss.damage(3); const lit = inst().tint !== null; if (lit && !was) on++; was = lit; });
  assert.ok(on >= 5 && on <= 15, `${on}번`);
});

test('벌집 같은 하늘섬·숲에서도 허공에 내려앉지 않고 값이 깨지지 않는다', () => {
  const w = setup({ hole: (x, z) => x < 22, tall: (x, z) => ((x * 7 + z * 13) % 11 === 0 ? 5 : 0) }); w.meet();
  w.p.x = 24; w.p.z = -40;
  w.run(90, () => { const i = w.boss.info(); assert.ok(Number.isFinite(i.x + i.y + i.z)); if (i.state !== 'leap') assert.ok(i.x > 19, `허공 ${i.x}`); });
  assert.ok(w.gap() < 20);
});
