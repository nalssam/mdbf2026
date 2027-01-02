// 성장 규칙 검사 — 경험치·레벨·칭호·능력치, 그리고 클래식 화면(theme.js)과 같은 값인지
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { xpOf, xpForLevel, levelOf, progress, RANKS, rankOf, statsOf, MAX_LEVEL } from '../public/js/game/growth.js';

test('XP: hunting counts half and never outruns learning', () => {
  assert.equal(xpOf(0, 0), 0);
  assert.equal(xpOf(1000, 0), 1000);
  assert.equal(xpOf(1000, 600), 1300);
  assert.equal(xpOf(0, 99999), 200, 'hunting alone is capped');
  assert.equal(xpOf(1000, 99999), 1700);
  assert.equal(levelOf(0, 1e9), levelOf(200, 0));
  for (const bad of [undefined, null, NaN, -50, 'x']) { assert.equal(xpOf(bad, bad), 0); assert.equal(levelOf(bad, bad), 1); }
});

test('level table: 1..100, strictly rising, exact at the borders', () => {
  assert.equal(xpForLevel(1), 0);
  assert.equal(xpForLevel(2), 12);
  assert.ok(Math.abs(xpForLevel(100) - 37300) < 300, String(xpForLevel(100)));
  for (let L = 2; L <= MAX_LEVEL; L++) {
    const need = xpForLevel(L);
    assert.ok(need > xpForLevel(L - 1));
    assert.equal(levelOf(need), L);
    assert.equal(levelOf(need - 1), L - 1);
  }
  assert.equal(levelOf(1e9), 100, 'never above 100');
  const first = levelOf(15 * 130); // 첫 수업: 15문제쯤을 맞힌 점수
  assert.ok(first >= 17 && first <= 23, `a first lesson reaches ${first}`);
});

test('progress fills from 0 to 99 and ends at 100', () => {
  assert.deepEqual(progress(0), { level: 1, pct: 0, need: 12 });
  assert.deepEqual(progress(1e7, 1e7), { level: 100, pct: 100, need: 0 });
  for (let p = 0; p < 40000; p += 37) {
    const a = progress(p, p / 3), xp = xpOf(p, p / 3);
    assert.ok(a.pct >= 0 && a.pct <= (a.level === 100 ? 100 : 99));
    if (a.level < 100) assert.equal(a.need, Math.ceil(xpForLevel(a.level + 1) - xp));
  }
});

test('eleven ranks and the stats of each level', () => {
  assert.equal(RANKS.length, 11);
  RANKS.forEach((r, i) => {
    assert.equal(rankOf(r.from), i);
    if (i) assert.equal(rankOf(r.from - 1), i - 1);
  });
  assert.equal(RANKS[0].name, '새싹 모험가'); assert.equal(RANKS[10].name, '블록의 신');
  assert.equal(rankOf(0), 0); assert.equal(rankOf(500), 10); assert.equal(rankOf('x'), 0);
  assert.deepEqual(statsOf(1), { maxHp: 100, power: 1, stamina: 100, size: 0.9, airDash: false, meteor: false, aura: false });
  const top = statsOf(100);
  assert.equal(top.maxHp, 300); assert.equal(top.power, 2.5); assert.equal(top.stamina, 200);
  assert.ok(Math.abs(top.size - 1.15) < 1e-9);
  for (const [key, at] of [['airDash', 20], ['meteor', 50], ['aura', 100]]) { assert.equal(statsOf(at - 1)[key], false); assert.equal(statsOf(at)[key], true); }
  for (let L = 2; L <= 100; L++) for (const k of ['maxHp', 'power', 'stamina', 'size']) assert.ok(statsOf(L)[k] >= statsOf(L - 1)[k]);
});

// theme.js는 모듈이 아니어서 같은 식을 한 번 더 갖고 있다 — 레벨 부분만 잘라 실행해 견준다
test('theme.js gives the same level numbers', () => {
  const src = readFileSync(new URL('../public/js/theme.js', import.meta.url), 'utf8');
  const from = src.indexOf('  const xpOf = '), to = src.indexOf('  applySettings();', from);
  assert.ok(from > 0 && to > from, 'level part of theme.js not found');
  const BQ = {};
  vm.runInNewContext(src.slice(from, to), { BQ });
  for (let p = 0; p < 42000; p += 61) for (const battle of [undefined, 0, 333, p, 1e6]) {
    assert.equal(BQ.level(p, battle), levelOf(p, battle));
    assert.deepEqual({ ...BQ.levelProgress(p, battle) }, progress(p, battle));
  }
  for (const bad of [undefined, null, NaN, -5]) assert.equal(BQ.level(bad), 1);
});
