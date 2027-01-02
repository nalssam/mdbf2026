// 무기고 화면 검증 — 총마다 할 수 있는 일과 못 하는 까닭이 맞게 나오는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { armoryView, createArmory } from '../public/js/game/armory.js';
import { GUNS, MAX_STEP, gunStats, stepCost } from '../public/js/game/guns.js';

const state = (o = {}) => ({ owned: { 1: 1 }, now: 1, level: 1, coins: 0, ...o });
const off = (html, act) => new RegExp(`data-act="${act}" aria-disabled="true" data-why="([^"]+)"`).exec(html)?.[1];

test('목록: 총 8종이 모두 나오고, 든 총과 잠긴 총을 글로도 알린다', () => {
  const { list } = armoryView(state({ owned: { 1: 3, 2: 1 }, now: 2, level: 12 }), 1);
  assert.equal(list.match(/data-gun=/g).length, GUNS.length);
  assert.match(list, /data-gun="1" aria-pressed="true" aria-label="1번 불꽃 소총, 3단계"/);
  assert.match(list, /data-gun="2" aria-pressed="false" aria-label="2번 화염 산탄포, 1단계, 들고 있어요"/);
  assert.match(list, /aria-label="3번 기관총, 코인 50개"/);
  assert.match(list, /class="gun-tile lock" data-gun="8"[^>]*레벨 80에 열려요/);
});

test('사기: 레벨이 모자라면 레벨을, 코인이 모자라면 모자란 개수를 알려 준다', () => {
  const g = GUNS[2];
  const low = armoryView(state({ level: g.unlock - 1, coins: 999 }), g.id);
  assert.match(off(low.btns, 'buy'), new RegExp(`레벨 ${g.unlock}`));
  assert.match(low.tip, /문제를 풀면/);
  assert.match(off(armoryView(state({ level: g.unlock, coins: g.price - 7 }), g.id).btns, 'buy'), /7개 더/);
  const ok = armoryView(state({ level: g.unlock, coins: g.price }), g.id).btns;
  assert.ok(ok.includes('data-act="buy"') && !off(ok, 'buy') && ok.includes(`코인 ${g.price}개`));
});

test('강화: 다음 단계에서 달라지는 것과 값을 보여주고, 끝 단계에서는 버튼이 없다', () => {
  for (const { id } of GUNS) for (let step = 1; step <= MAX_STEP; step++) {
    const v = armoryView(state({ owned: { 1: 1, [id]: step }, level: 100, coins: 999 }), id);
    if (step === MAX_STEP) { assert.ok(!v.btns.includes('upgrade') && /가장 높은/.test(v.tip)); continue; }
    const perk = gunStats(id, step + 1).perk;
    assert.ok(v.btns.includes(`코인 ${stepCost(id, step + 1)}개`) && v.tip.includes(perk), `${id}-${step}`);
    for (const [, w] of v.gun.matchAll(/width:(\d+)%/g)) assert.ok(w >= 4 && w <= 100);
    assert.match(v.gun, /class="up"/, '늘어날 만큼이 막대에 보인다');
  }
});

test('창: 열면 든 총부터 보이고, 못 하는 일은 까닭만 알리고 아무것도 바꾸지 않는다', () => {
  const parts = {}, on = {}, calls = [], s = state({ owned: { 1: 1, 2: 1 }, now: 2, level: 5, coins: 24 });
  const el = () => ({ innerHTML: '', textContent: '', addEventListener(ev, fn) { on[ev] = fn; } });
  const root = { id: 'armory-overlay', contains: () => false, querySelector: (q) => (parts[q] ||= el()), addEventListener: (ev, fn) => { on.root = fn; } };
  globalThis.document = { activeElement: null };
  let def;
  const overlays = { define: (id, d) => { def = d; }, show: (id) => calls.push('show ' + id), hide: (id) => calls.push('hide ' + id) };
  const act = (name) => (id) => { calls.push(name + id); return name + '했어요'; };
  const a = createArmory(root, { getState: () => s, buy: act('buy'), upgrade: act('upgrade'), equip: act('equip'), overlays });
  const press = (dataset) => on.root({ target: { closest: () => ({ dataset }) } });
  a.open();
  assert.match(parts['#armory-gun'].innerHTML, /화염 산탄포/);
  press({ act: 'upgrade', why: '코인이 1개 더 필요해요' });
  assert.equal(parts['#armory-msg'].textContent, '코인이 1개 더 필요해요');
  assert.ok(def.key({ code: 'Digit1' }) && !def.key({ code: 'Digit9' }));
  press({ act: 'equip' });
  assert.equal(parts['#armory-msg'].textContent, 'equip했어요');
  a.close();
  assert.deepEqual(calls, ['show armory-overlay', 'equip1', 'hide armory-overlay']);
});
