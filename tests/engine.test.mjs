// 엔진의 순수 함수 검증 — 화면(WebGL) 없이 node에서 그대로 돈다
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rayCapsule, planQuizSpots, PLAN_COUNT, courseLayout, steerZombie, patrolCorner, pickZombieKind, zombieTrio,
  ZOMBIE_MOVES, CHARGE, GUARD, MAX_KINDS, createQuality, QUALITY,
} from '../public/js/game/engine.js';
import { COMBO, FEST, LOCK, SQUASH_SEC, STOP, ASSIST_TOP, critAt, createCombo, createTrigger, hitDamage, knockOf, pickLock, squashAt, stopFor, tumbleAt, woundOf } from '../public/js/game/feel.js';

// ---------- 총알 판정 ----------
const cap = (o, d, x = 0, z = 5) => rayCapsule(...o, ...d, x, z, 0.5, 1.35, 0.5);

test('rayCapsule: 정면·머리·발은 맞고 옆과 머리 위는 빗나간다', () => {
  assert.ok(Math.abs(cap([0, 1, 0], [0, 0, 1]) - 4.5) < 1e-9);
  assert.ok(cap([0, 1.8, 0], [0, 0, 1]) > 0, '머리');
  assert.ok(cap([0, 0.1, 0], [0, 0, 1]) > 0, '발');
  assert.equal(cap([0, 2, 0], [0, 0, 1]), -1);
  assert.equal(cap([0.6, 1, 0], [0, 0, 1]), -1);
  assert.equal(cap([0, 1, 0], [0, 0, -1]), -1, '반대쪽');
});

test('rayCapsule: 위에서 곧장 내려쏘아도 맞는다', () => {
  assert.ok(Math.abs(rayCapsule(0, 5, 5, 0, -1, 0, 0, 5, 0.5, 1.35, 0.5) - 3.15) < 1e-9);
});

test('rayCapsule: 코앞에서 겹쳐도 앞이면 0, 등 뒤면 빗나간다', () => {
  assert.equal(cap([0, 1, 4.8], [0, 0, 1]), 0);
  assert.equal(cap([0, 1, 5.2], [0, 0, 1]), -1);
});

// ---------- 문항 자리 ----------
const flat = (x, z) => (Math.abs(x) <= 58 && Math.abs(z) <= 58 ? 0 : null);
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('planQuizSpots: 같은 퀴즈는 늘 같은 자리, 다른 퀴즈는 다른 자리', () => {
  const a = planQuizSpots({ quizId: 'a', ground: flat }), b = planQuizSpots({ quizId: 'a', ground: flat });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.pending, planQuizSpots({ quizId: 'b', ground: flat }).pending);
});

test('planQuizSpots: 문항 수가 달라져도 앞 번호의 자리는 그대로다', () => {
  const few = planQuizSpots({ quizId: 'q', count: 3, ground: flat }), many = planQuizSpots({ quizId: 'q', count: 20, ground: flat });
  assert.equal(few.pending.length, PLAN_COUNT);
  assert.deepEqual(few.pending.slice(0, 3), many.pending.slice(0, 3));
  assert.equal(planQuizSpots({ quizId: 'q', count: 40, ground: flat }).pending.length, 40);
});

test('planQuizSpots: 서로 떨어져 있고 피할 곳을 비켜 간다', () => {
  const avoid = [{ x: 30, z: 0, r: 5 }, { x: -20, z: 25, r: 5 }];
  for (let i = 0; i < 30; i++) {
    const { pending, solved } = planQuizSpots({ quizId: 'quiz' + i, ground: flat, avoid });
    const all = [...pending, ...solved];
    for (let a = 0; a < all.length; a++) {
      for (const v of avoid) assert.ok(gap(all[a], v) >= v.r);
      for (let b = a + 1; b < all.length; b++) assert.ok(gap(all[a], all[b]) >= 2.7, `quiz${i} ${a}-${b}`);
    }
  }
});

test('planQuizSpots: 1번은 쉬운 자리, 나머지는 사방으로 흩어진다', () => {
  const easy = [{ x: 2, z: 21, y: 0 }, { x: -2, z: 21, y: 0 }];
  const { pending } = planQuizSpots({ quizId: 'q', ground: flat, easy });
  assert.ok(easy.some((e) => e.x === pending[0].x && e.z === pending[0].z));
  const quads = new Set(pending.slice(1, 20).map((p) => `${p.x > 0}${p.z > 0}`));
  assert.equal(quads.size, 4);
});

test('planQuizSpots: 놓을 땅이 좁아도 자리마다 따로 놓는다', () => {
  const strip = (x, z) => (z >= 14 && z <= 17 && Math.abs(x) < 50 ? 0 : null);
  const { pending, solved } = planQuizSpots({ quizId: 'narrow', ground: strip });
  const all = [...pending, ...solved];
  assert.ok(all.every((p) => strip(p.x, p.z) === 0));
  assert.equal(new Set(all.map((p) => p.x + ',' + p.z)).size, all.length);
});

// ---------- 점프 코스 ----------
test('courseLayout: 한 칸씩 오르고 두 번 뛰어 닿는 거리다', () => {
  const { pts, cells } = courseLayout(6, 6);
  assert.equal(pts.length, 9);
  assert.equal(new Set(cells.map(String)).size, cells.length);
  for (let i = 1; i < 9; i++) {
    assert.equal(pts[i].y - pts[i - 1].y, 1);
    assert.ok(gap(pts[i], pts[i - 1]) <= 4.3);
  }
});

// ---------- 좀비 움직임 ----------
const zed = (o = {}) => ({ x: 0, z: 0, home: { x: 0, z: 0 }, aggro: 20, side: 1, mode: 'walk', modeT: 0, dirX: 0, dirZ: 1, ...o });
const angleTo = (z, go, p) => Math.abs(Math.atan2(go.tx - z.x, go.tz - z.z) - Math.atan2(p.x - z.x, p.z - z.z));

test('좀비 다섯 종류의 움직임이 모두 다르다', () => {
  assert.equal(new Set(Object.values(ZOMBIE_MOVES)).size, 5);
});

test('느림보는 곧장, 옆치기는 비껴서, 가까워지면 곧장 온다', () => {
  const p = { x: 0, z: 10, vx: 0, vz: 0 };
  assert.ok(angleTo(zed(), steerZombie('seek', zed(), p, 2, 0.03), p) < 1e-9);
  assert.ok(angleTo(zed(), steerZombie('flank', zed(), p, 2, 0.03), p) > 0.7);
  const near = { x: 0, z: 2.5, vx: 0, vz: 0 };
  assert.ok(angleTo(zed(), steerZombie('flank', zed(), near, 2, 0.03), near) < 1e-9);
});

test('옆치기도 결국 학생에게 닿는다', () => {
  for (const side of [1, -1]) {
    const z = zed({ side }), p = { x: 0, z: 12, vx: 0, vz: 0 };
    for (let t = 0; t < 12 && gap(z, p) > 1; t += 0.05) {
      const go = steerZombie('flank', z, p, 2.4, 0.05), d = Math.hypot(go.tx - z.x, go.tz - z.z);
      z.x += ((go.tx - z.x) / d) * 0.12; z.z += ((go.tz - z.z) / d) * 0.12;
    }
    assert.ok(gap(z, p) <= 1);
  }
});

test('가로채기는 학생이 가는 쪽 앞을 겨눈다', () => {
  const go = steerZombie('intercept', zed(), { x: 0, z: 8, vx: 5, vz: 0 }, 2, 0.03);
  assert.ok(go.tx > 5);
});

test('쫓는 목표 지점은 세력권을 벗어나지 않는다', () => {
  const go = steerZombie('intercept', zed({ aggro: 9 }), { x: 0, z: 8, vx: 6, vz: 6 }, 2, 0.03);
  assert.ok(Math.hypot(go.tx, go.tz) <= 9 + 1e-9);
});

test('거대 좀비: 예고 → 정해진 방향으로 돌진 → 쉬기, 그리고 학생보다 느리다', () => {
  assert.ok(CHARGE.dashSpeed < 6);
  const z = zed(), p = { x: 0, z: 6, vx: 0, vz: 0 }, seen = [], time = {};
  let events = 0;
  for (let t = 0; t < 4.2; t += 0.02) {
    const go = steerZombie('charge', z, p, 1.6, 0.02);
    if (go.event === 'warn') events++;
    if (seen.at(-1) !== go.mode) seen.push(go.mode);
    time[go.mode] = (time[go.mode] || 0) + 0.02;
    if (go.mode === 'warn') p.x = 5; // 예고를 보고 옆으로 비킨다
    if (go.mode === 'dash') { assert.ok(Math.abs(go.tx - z.x) < 1e-9, '방향이 바뀌지 않는다'); z.z += go.speed * 0.02; }
  }
  assert.deepEqual(seen, ['warn', 'dash', 'rest']);
  assert.equal(events, 1);
  assert.ok(Math.abs(time.warn - CHARGE.warn) < 0.05 && Math.abs(time.dash - CHARGE.dash) < 0.05);
  assert.ok(gap(z, p) > 3, '비키면 피해진다');
});

test('거대 좀비: 세력권 끝에서 돌진을 멈추고, 벽이 막으면 돌진하지 않는다', () => {
  const z = zed({ aggro: 4 }), p = { x: 0, z: 8, vx: 0, vz: 0 };
  for (let t = 0; t < 3; t += 0.02) { const go = steerZombie('charge', z, p, 1.6, 0.02); if (go.mode === 'dash') z.z += go.speed * 0.02; }
  assert.ok(z.z > 2 && z.z <= 4);
  assert.equal(steerZombie('charge', zed(), p, 1.6, 0.02, false).mode, 'walk');
});

test('경비 좀비는 집 둘레 네모를 한 바퀴 돈다', () => {
  const c = [0, 1, 2, 3].map((i) => patrolCorner({ x: 10, z: -4 }, i));
  assert.equal(new Set(c.map((p) => p.x + ',' + p.z)).size, 4);
  for (let i = 0; i < 4; i++) assert.equal(gap(c[i], c[(i + 1) % 4]), GUARD.half * 2);
  assert.deepEqual(patrolCorner({ x: 10, z: -4 }, 4), c[0]);
});

test('pickZombieKind: 한 번에 세 종류까지, 거대 좀비는 한 마리만', () => {
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const met = new Set();
  let active = [];
  for (let i = 0; i < 4000; i++) {
    const trio = Math.floor(i / 50), k = pickZombieKind(active, trio, rnd());
    if (k !== null) { assert.ok(zombieTrio(trio).includes(k)); active.push(k); met.add(k); }
    assert.ok(new Set(active).size <= MAX_KINDS);
    assert.ok(active.filter((a) => a === 1).length <= 1);
    if (active.length > 8) active = active.slice(3);
  }
  assert.equal(met.size, 5);
});

// ---------- 자동 화질 ----------
// ms 간격의 프레임을 sec초 동안 넣고, 바뀐 단계를 순서대로 모은다
const play = (q, ms, sec) => { const out = []; for (let t = 0; t < sec * 1000; t += ms) { const r = q.feed(ms); if (r) out.push(r.ratio + (r.short ? ' 짧게' : '')); } return out; };
const warmed = (top) => { const q = createQuality(top); play(q, 16.7, QUALITY.warmup / 1000 + 0.1); return q; };

test('자동 화질: 빠르거나 30프레임으로 묶인 기기에서는 바꾸지 않는다', () => {
  for (const ms of [8.3, 16.7, 25, 33.4]) assert.deepEqual(play(warmed(1.5), ms, 120), [], ms + 'ms');
});

test('자동 화질: 몇 초 내내 느리면 배율부터 낮추고 보이는 거리는 맨 나중', () => {
  assert.deepEqual(play(warmed(1.5), 45, 60), ['1.25', '1', '1 짧게']); // 조금 느리면 1보다 흐리게 하지 않는다
  assert.deepEqual(play(warmed(1.5), 90, 90), ['1.25', '1', '0.8', '0.8 짧게']);
  assert.deepEqual(play(warmed(1), 45, 60), ['1 짧게']);
  assert.deepEqual(play(warmed(1), 300, 60), ['0.8', '0.8 짧게']);
  const q = warmed(1.5); let t = 0;
  while (!q.feed(45)) t += 45;
  assert.ok(t > 3500 && t < 6000, '3~6초 지켜본 뒤 낮춘다: ' + t);
});

test('자동 화질: 불러오는 중·긴 멈춤 한 번·가끔 걸리는 프레임·가려졌던 탭에는 움직이지 않는다', () => {
  assert.deepEqual(play(createQuality(1.5), 80, QUALITY.warmup / 1000 - 0.5), [], '불러오는 중');
  for (const stall of [400, 900, 1500, 60000]) {
    const q = warmed(1.5), got = [];
    for (let i = 0; i < 2000; i++) { const r = q.feed(i % 400 === 200 ? stall : 16.7); if (r) got.push(r); }
    assert.deepEqual(got, [], stall + 'ms 멈춤');
  }
  // 3초 느리다가 탭이 가려졌다 돌아오면 처음부터 다시 센다
  const q = warmed(1.5);
  for (let i = 0; i < 10; i++) { assert.deepEqual(play(q, 45, 3), []); q.feed(5000); }
});

test('자동 화질: 가벼워지면 올리되, 올릴 때마다 두 배로 기다리고 다섯 번에서 멈춘다', () => {
  const q = warmed(1.5);
  assert.deepEqual(play(q, 45, 8), ['1.25']);
  assert.deepEqual(play(q, 16.7, 60), ['1.5']);
  assert.deepEqual(play(q, 45, 8), ['1.25']);
  assert.deepEqual(play(q, 16.7, 20), [], '두 번째는 더 오래 지켜본다');
  assert.deepEqual(play(q, 16.7, 10), ['1.5']);
  let changes = 0; // 느렸다 빨라지기를 40분 되풀이해도 깜빡이지 않는다
  const f = warmed(1.5);
  for (let i = 0; i < 60; i++) changes += play(f, 45, 8).length + play(f, 16.7, 32).length;
  assert.ok(changes <= 12, '바뀐 횟수 ' + changes);
  // 처음 잠깐 느렸던 좋은 기기는 원래 화질로 돌아온다
  const g = warmed(1.5); play(g, 45, 25); play(g, 16.7, 180);
  assert.deepEqual(g.now(), { ratio: 1.5, short: false });
});

// ---------- 타격감 ----------
const foe = (id, deg, dist, more = {}) => ({ id, angle: deg * Math.PI / 180, side: Math.sin(deg * Math.PI / 180) * dist, dist, far: LOCK.range, ...more });

test('겨눔 붙이기: 가운데에 가까운 적을 고르고, 조금 벗어나도 놓지 않는다', () => {
  const list = [foe('a', 9, 12), foe('b', 3, 12)];
  assert.equal(pickLock(list, null), 'b');
  assert.equal(pickLock(list, 'a'), 'a'); // 이미 붙잡은 적은 더 가까운 적이 있어도 그대로
  assert.equal(pickLock([foe('a', 15, 12), foe('b', 3, 12)], 'a'), 'a'); // 12도를 넘어도 16도까지는 버틴다
  assert.equal(pickLock([foe('a', 17, 12), foe('b', 3, 12)], 'a'), 'b');
  assert.equal(pickLock([foe('a', 15, 12)], null), null); // 새로 붙잡을 때는 12도 안이어야 한다
});

test('겨눔 붙이기: 벽 뒤, 너무 먼 적, 등 뒤의 적은 붙잡지 않는다', () => {
  assert.equal(pickLock([foe('a', 2, 10), foe('b', 8, 10)], null, (id) => id !== 'a'), 'b');
  assert.equal(pickLock([foe('a', 2, 10)], 'a', () => false), null); // 붙잡은 적도 벽 뒤로 숨으면 놓는다
  assert.equal(pickLock([foe('a', 0, LOCK.range + 1)], null), null);
  assert.equal(pickLock([foe('a', 0, 40, { far: LOCK.boss })], null), 'a'); // 거대 보스는 멀리서도
  assert.equal(pickLock([foe('a', 180, 2)], null), null);
});

test('급소는 몸의 위쪽 셋째 칸이고, 겨눔 도움은 급소에 닿지 않는다', () => {
  for (const scale of [0.95, 1.3, 1.9]) {
    assert.equal(critAt(5 + ASSIST_TOP * scale, 5, scale), false);
    assert.equal(critAt(5 + 1.5 * scale, 5, scale), true);
  }
});

test('armour takes the edge off every hit but never more than half of it', () => {
  assert.deepEqual([[10, 0], [10, 3], [30, 10], [30, 24], [18, 24], [1, 24], [0.2, 0]].map(([d, a]) => woundOf(d, a)), [10, 7, 20, 15, 9, 1, 1]);
});

test('피해는 레벨·황금·축제·급소·얼음·반격 배수를 모두 곱한 정수다', () => {
  assert.equal(hitDamage(12), 12);
  assert.equal(hitDamage(12, { power: 2.5 }), 30);
  assert.equal(hitDamage(12, { golden: true, party: true, crit: 1.5, boost: 2 }), Math.round(12 * 2 * FEST.power * 1.5 * 2));
  assert.equal(hitDamage(0.1), 1);
});

test('콤보는 2.5초 안에 이어 맞혀야 쌓이고 10·25·50번째에 한마디가 나온다', () => {
  const c = createCombo(), words = [];
  for (let i = 1; i <= 50; i++) { const w = c.hit(); if (w) words.push(i); c.update(COMBO.sec - 0.1); }
  assert.deepEqual(words, [10, 25, 50]);
  c.update(0.2);
  assert.equal(c.n, 0);
  assert.equal(c.pitch, 1);
});

test('이어 쏘기: 느린 기기에서도 1초에 나가는 수가 같다', () => {
  const count = (fps) => { const t = createTrigger(); let n = 0; for (let i = 0; i < fps * 10; i++) { t.tick(1 / fps); for (let k = 0; k < 2 && t.ready(0.11); k++) { t.fire(0.11); n++; } } return n; };
  assert.ok(Math.abs(count(60) - 91) <= 2, String(count(60)));
  assert.ok(Math.abs(count(20) - count(60)) <= 2);
  const rested = createTrigger(); rested.tick(5); rested.fire(0.11); assert.equal(rested.ready(0.11), false); // 오래 쉬었어도 한 번에 한 발
  const t = createTrigger(); t.fire(); assert.equal(t.ready(0.3), false); t.tick(0.3); assert.equal(t.ready(0.3), true);
});

test('멈칫은 45~90ms이고, 산탄은 반 넘게 맞아야 걸린다', () => {
  assert.equal(stopFor({}), 0);
  assert.equal(stopFor({ stop: 10 }), STOP.min);
  assert.equal(stopFor({ stop: 500 }), STOP.max);
  assert.equal(stopFor({ stop: 70, share: 0.2 }), 0);
  assert.ok(stopFor({ kill: true }) >= STOP.min);
});

test('큰 좀비는 덜 밀리고, 아무리 세게 맞아도 네 칸까지다', () => {
  assert.ok(knockOf(2, 1.9) < knockOf(2, 1));
  assert.equal(knockOf(99, 1), 4);
});

test('납작 눌림과 구르기는 제자리로 돌아온다', () => {
  assert.ok(squashAt(0) < 0.75);
  assert.equal(squashAt(SQUASH_SEC), 1);
  assert.equal(tumbleAt(0).turn, 0);
  assert.ok(Math.abs(tumbleAt(1).turn - Math.PI * 2) < 1e-9 && tumbleAt(1).tuck === 0);
  let last = -1;
  for (let p = 0; p <= 1; p += 0.05) { const { turn } = tumbleAt(p); assert.ok(turn > last); last = turn; } // 거꾸로 돌지 않는다
});
