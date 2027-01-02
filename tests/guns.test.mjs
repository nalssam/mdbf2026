// 총 8종 표와 규칙 검사 — 균형(1초 피해), 단계별 성장, 예전 저장 이어받기
import test from 'node:test';
import assert from 'node:assert/strict';
import { GUNS, MAX_STEP, FROZEN_DAMAGE, gunOf, gunStats, dpsOf, stepCost, cleanGuns, buyBlock, canBuy, canUpgrade, nextGunOf, lendGuns } from '../public/js/game/guns.js';

const STEPS = [1, 2, 3, 4, 5];

test('총 8종: 번호·열리는 레벨·값이 차례로 커지고 이름이 모두 다르다', () => {
  assert.deepEqual(GUNS.map((g) => g.id), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(GUNS.map((g) => g.unlock), [1, 5, 10, 15, 25, 35, 50, 80]);
  assert.deepEqual(GUNS.map((g) => g.price), [0, 30, 50, 70, 100, 130, 180, 260]);
  assert.deepEqual(GUNS.map((g) => g.kind), ['bolt', 'pellets', 'rapid', 'ice', 'pierce', 'chain', 'rocket', 'star']);
  for (const k of ['key', 'name', 'desc', 'color']) assert.equal(new Set(GUNS.map((g) => g[k])).size, 8, k);
  assert.equal(gunOf(99), GUNS[0]);
});

test('1번 총은 예전과 같다: 피해 12/18/26/36/50, 한 발에 탄약 하나, 곧은 한 줄', () => {
  assert.deepEqual(STEPS.map((s) => gunStats(1, s).damage), [12, 18, 26, 36, 50]);
  for (const s of STEPS) {
    const { pellets, spread, ammo, pierce, chain, radius, slow, freeze, zoom, speed, tap, pad, stop } = gunStats(1, s);
    assert.deepEqual([pellets, spread, ammo, pierce, chain, radius, slow, freeze, zoom, speed, tap, pad, stop], [1, 0, 1, 0, 0, 0, 0, 0, 1, 140, 0, 0, 0]);
  }
  assert.deepEqual([2, 3, 4, 5].map((n) => stepCost(1, n)), [20, 45, 80, 140]);
});

test('균형: 어느 총도 같은 단계 1번 총(1초 3.5발)의 0.8~1.6배 안이고, 늦게 열리는 총일수록 세다', () => {
  for (const s of STEPS) {
    const base = gunStats(1, s).damage * 3.5, k = GUNS.map((g) => dpsOf(g.id, s) / base);
    k.forEach((v, i) => assert.ok(v >= 0.8 && v <= 1.6, `${GUNS[i].name} ${s}단계 ×${v.toFixed(2)}`));
    assert.ok(Math.abs(k[0] - 1) < 1e-9);
    assert.ok(k[7] > k[6] && k[6] > k[5] && k[5] > Math.max(k[1], k[2], k[3]), `${s}단계 ${k.map((v) => v.toFixed(2))}`);
  }
});

test('얼음총의 1초 피해는 진짜로 쏘아 본 평균과 같다', () => {
  for (const step of STEPS) {
    const s = gunStats(4, step);
    let sum = 0, hits = 0, until = -1, n = 20000;
    for (let i = 0; i < n; i++) {
      const t = i * s.cooldown;
      if (t <= until + 1e-6) sum += s.damage * FROZEN_DAMAGE;
      else { sum += s.damage; if (++hits === s.freezeHits) { hits = 0; until = t + s.freeze; } }
    }
    assert.ok(Math.abs(sum / (n * s.cooldown) / dpsOf(4, step) - 1) < 0.01, `${step}단계`);
  }
});

test('단계가 오르면 늘 세지고, 3·5단계에는 이름 있는 특전이 실제 값으로 붙는다', () => {
  for (const { id, name } of GUNS) {
    for (let s = 2; s <= MAX_STEP; s++) {
      const a = gunStats(id, s - 1), b = gunStats(id, s);
      assert.ok(b.damage > a.damage && dpsOf(id, s) > dpsOf(id, s - 1), `${name} ${s}`);
      const other = Object.keys(b).filter((k) => !['damage', 'perk', 'tap'].includes(k) && a[k] !== b[k]);
      assert.equal(Boolean(b.perk), s % 2 === 1, `${name} ${s} 특전 이름`);
      assert.equal(other.length > 0, s % 2 === 1, `${name} ${s} 특전 값 ${other}`);
    }
    assert.ok(Object.isFrozen(gunStats(id, 1)) && gunStats(id, 1) === gunStats(id, 1));
  }
  assert.deepEqual(STEPS.map((s) => gunStats(2, s).pellets), [7, 7, 9, 9, 9]);
  assert.equal(gunStats(3, 1).ammo, 1 / 3);
  assert.equal(gunStats(7, 1).ammo, 3);
  for (const s of STEPS) for (const { id } of GUNS) { const { stop } = gunStats(id, s); assert.ok(stop === 0 || (stop >= 45 && stop <= 90)); }
});

test('이상한 단계·번호가 와도 표 안의 값을 준다', () => {
  assert.equal(gunStats(2, 9), gunStats(2, 5));
  for (const bad of [0, -3, NaN, undefined, null, 'x', '']) assert.equal(gunStats(2, bad), gunStats(2, 1));
  for (const bad of [0, 9, null, undefined, 'x', 1.5]) assert.equal(gunStats(bad, 1), gunStats(1, 1));
});

test('강화 값: 2~8번 총은 25/50/90/150, 없는 단계는 살 수 없다', () => {
  for (let id = 2; id <= 8; id++) assert.deepEqual([2, 3, 4, 5].map((n) => stepCost(id, n)), [25, 50, 90, 150]);
  for (const n of [0, 1, 6, NaN]) assert.equal(stepCost(2, n), Infinity);
});

test('예전 저장은 1번 총의 단계가 되고 가진 총은 잃지 않는다', () => {
  assert.deepEqual(cleanGuns(null, 4), { owned: { 1: 4 }, now: 1 });
  assert.deepEqual(cleanGuns(undefined, undefined), { owned: { 1: 1 }, now: 1 });
  assert.deepEqual(cleanGuns({ owned: { 1: 2, 5: 3 }, now: 5 }, 4), { owned: { 1: 4, 5: 3 }, now: 5 });
  assert.deepEqual(cleanGuns({ owned: { 1: 5, 3: 2 }, now: 3 }, 1), { owned: { 1: 5, 3: 2 }, now: 3 });
  assert.deepEqual(cleanGuns(JSON.parse(JSON.stringify(cleanGuns({ owned: { 8: 5 }, now: 8 }, 3))), 3), { owned: { 1: 3, 8: 5 }, now: 8 });
  assert.deepEqual(cleanGuns({ owned: { 2: 99, 3: 'x', 4: -1, 12: 3, 6: null }, now: 4 }, 'x'), { owned: { 1: 1, 2: 5 }, now: 1 });
  for (const bad of ['x', 7, [], { owned: 5 }]) assert.deepEqual(cleanGuns(bad, 2), { owned: { 1: 2 }, now: 1 });
});

test('사기: 레벨과 코인이 모두 있어야 하고, 이미 가진 총은 다시 사지 않는다', () => {
  const st = cleanGuns(null, 1);
  assert.equal(buyBlock(st, 2, 4, 999), 'level');
  assert.equal(buyBlock(st, 2, 5, 29), 'coins');
  assert.equal(buyBlock(st, 2, 5, 30), null);
  assert.equal(buyBlock(st, 1, 100, 999), 'owned');
  assert.equal(buyBlock(st, 9, 100, 999), 'none');
  assert.equal(canBuy(st, 8, 80, 260), true);
  assert.equal(canBuy(st, 8, 79, 260), false);
  assert.equal(canUpgrade(st, 1, 20), true);
  assert.equal(canUpgrade(st, 1, 19), false);
  assert.equal(canUpgrade(st, 2, 999), false);
  assert.equal(canUpgrade({ owned: { 1: 5 }, now: 1 }, 1, 1e9), false);
});

test('총 바꿔 들기: 가진 총만 번호 차례로 돌고, 하나뿐이면 그대로다', () => {
  const st = cleanGuns({ owned: { 1: 2, 7: 1, 4: 3 }, now: 1 });
  const seen = [];
  for (let i = 0; i < 4; i++) { st.now = nextGunOf(st); seen.push(st.now); }
  assert.deepEqual(seen, [4, 7, 1, 4]);
  assert.equal(nextGunOf(cleanGuns(null)), 1);
});

test('미리보기로 빌려주는 총은 그 레벨에 열린 것까지다', () => {
  assert.deepEqual(lendGuns(1), { owned: { 1: 1 }, now: 1 });
  assert.deepEqual(lendGuns(50), { owned: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3, 7: 3 }, now: 7 });
  assert.equal(lendGuns(100).owned[8], 5);
});
