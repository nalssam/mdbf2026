// 전투 기록 읽고 쓰기 — 예전 기록은 살리고, 망가진 기록에도 멈추지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCombat, combatRecord, MAX_STOCK } from '../public/js/game/save.js';
import { lendGuns, GUNS } from '../public/js/game/guns.js';

const stock = { blocks: 10, ammo: 25, bombs: 1, fireworks: 0 };
const round = (c) => parseCombat(JSON.parse(JSON.stringify(combatRecord(c))), stock);

test('전투 기록: 총 여덟 자루와 단계·코인·도구가 그대로 돌아온다', () => {
  const owned = Object.fromEntries(GUNS.map((g, i) => [g.id, 1 + i % 5]));
  const c = { arms: { owned, now: 7 }, killCount: 12, coinsSpent: 340, localCoins: 55, inv: { blocks: 3, ammo: 0, bombs: 4, fireworks: 9 }, chests: { map: 'classic', day: '2027-01-01', opened: [1, 3] } };
  const { old, ...back } = round(c);
  assert.deepEqual(back, c);
  assert.equal(old, false);
});

test('전투 기록: 총이 하나뿐이던 예전 기록은 불꽃 소총의 단계로 이어진다', () => {
  const c = parseCombat({ gunLevel: 4, killCount: 3, coinsSpent: 145, inv: { ammo: 40 } }, stock);
  assert.deepEqual(c.arms, { owned: { 1: 4 }, now: 1 });
  assert.equal(c.old, true);
  assert.deepEqual(c.inv, { ...stock, ammo: 40 });
});

test('전투 기록: 없거나 망가져도 처음 상태로 시작한다', () => {
  for (const raw of [null, undefined, 3, 'x', [], {}, { guns: 7, inv: null, chests: 'x', killCount: -4, localCoins: NaN }, { guns: { owned: { 9: 5, 2: 99 }, now: 9 }, inv: { ammo: 'many', bombs: 1e9 } }]) {
    const c = parseCombat(raw, stock);
    assert.ok(c.arms.owned[1] >= 1 && c.arms.owned[c.arms.now] && !c.arms.owned[9], JSON.stringify(raw));
    assert.ok([c.killCount, c.coinsSpent, c.localCoins, ...Object.values(c.inv)].every((n) => Number.isInteger(n) && n >= 0 && n <= MAX_STOCK));
    assert.ok(Array.isArray(c.chests.opened));
  }
  assert.equal(parseCombat(null, stock).old, false);
});

test('전투 기록: 미리보기에서 빌린 총은 저장되지 않는다', () => {
  const arms = { owned: { 1: 2 }, now: 1 };
  const rec = combatRecord({ arms, lent: lendGuns(100), killCount: 0, coinsSpent: 0, localCoins: 0, inv: stock, chests: { map: '', day: '', opened: [] } });
  assert.deepEqual(rec.guns, arms);
  assert.deepEqual(Object.keys(rec).sort(), ['chests', 'coinsSpent', 'guns', 'gunLevel', 'inv', 'killCount', 'localCoins'].sort());
  const main = readFileSync(new URL('../public/js/game/main.js', import.meta.url), 'utf8');
  assert.match(main, /writeStore\(combatKey\(\), combatRecord\(\{ arms,/, '빌린 총(guns())이 아니라 내 총(arms)을 적는다');
  assert.match(main, /preview = solo \? lv : 0;/, '미리보기는 혼자 체험에서만');
  assert.match(main, /on\('zombieKilled'[^\n]*\n(?:(?!engine\.on\()[^\n]*\n){0,4}? *if \(preview\) return;/, '미리보기에서 잡은 좀비는 세지 않는다');
  assert.match(main, /socket\.emit\('p:fest', at\)/, '폭죽은 친구에게도 보낸다');
});
