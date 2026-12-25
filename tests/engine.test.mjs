// 엔진의 순수 함수 검증 — 화면(WebGL) 없이 node에서 그대로 돈다
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rayCapsule, planQuizSpots, PLAN_COUNT, courseLayout, steerZombie, patrolCorner, pickZombieKind, zombieTrio,
  ZOMBIE_MOVES, CHARGE, GUARD, MAX_KINDS,
} from '../public/js/game/engine.js';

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
