// 소식 한 줄 검증 — 한 번에 하나만, 급한 것부터, 창 뒤에서는 기다린다
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNews } from '../public/js/game/hud.js';

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const on = new Set(), log = [];
  let most = 0;
  const news = createNews({ onChange: (busy) => log.push(busy) });
  const post = (name, kind, ms = 2000, key = name) => news.post({ kind, ms, key, show() { on.add(name); most = Math.max(most, on.size); }, hide() { on.delete(name); } });
  return { news, post, log, now: () => [...on].join(), most: () => most, tick: (ms) => t.mock.timers.tick(ms) };
}

test('소식: 한꺼번에 몰려도 한 번에 하나만 보인다', (t) => {
  const s = setup(t);
  for (const k of ['tip', 'reward', 'goal', 'tool', 'level', 'rank', 'boss', 'class', 'danger']) for (const n of [1, 2]) { s.post(k + n, k); s.tick(70); }
  for (let i = 0; i < 400; i++) s.tick(100);
  assert.equal(s.most(), 1);
  assert.equal(s.now(), '');
  assert.equal(s.log.at(-1), false);
  assert.equal(s.news.busy(), false);
});

test('소식: 위험 > 대왕 > 칭호 > 레벨 > 보상 차례로 나온다', (t) => {
  const s = setup(t), seen = [];
  for (const k of ['reward', 'level', 'rank', 'boss', 'danger']) s.post(k, k, 1000);
  assert.equal(s.now(), 'danger', '급한 것이 바로 끼어든다');
  for (let i = 0; i < 5; i++) { seen.push(s.now()); s.tick(1000); }
  assert.deepEqual(seen, ['danger', 'boss', 'rank', 'level', ''], '오래된 줍기 소식은 버려진다');
});

test('소식: 덜 급한 잔소식은 끼어들지도 기다리지도 않고, 같은 일은 새 글로 바뀐다', (t) => {
  const s = setup(t);
  s.post('level', 'level', 2000);
  s.post('tip', 'tip');
  assert.equal(s.now(), 'level');
  s.post('level9', 'level', 2000, 'level');
  assert.equal(s.now(), 'level9');
  s.tick(2000);
  assert.equal(s.now(), '');
});

test('소식: 창이 열려 있는 동안 멈추고, 닫히면 새 칭호부터 보여 준다', (t) => {
  const s = setup(t);
  s.news.hold(true);
  s.post('level', 'level'); s.post('rank', 'rank'); s.post('danger', 'danger');
  s.tick(120000);
  assert.equal(s.now(), '', '창 뒤에서 지나가지 않는다');
  s.news.hold(false);
  assert.equal(s.now(), 'rank', '지난 위험은 알리지 않는다');
  s.tick(2000);
  assert.equal(s.now(), 'level');
  s.tick(300); s.news.hold(true);
  assert.equal(s.now(), '');
  s.news.hold(false);
  assert.equal(s.now(), 'level', '거의 못 본 소식은 다시 보여 준다');
});
