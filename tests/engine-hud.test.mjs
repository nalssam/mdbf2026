// 3D 화면의 문제 풀기 조작 검증 — 읽기 전에 답이 나가지 않아야 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANSWER_GUARD_MS, answerKeyIndex, createHints, createTips } from '../public/js/game/hud.js';

const read = (path) => readFileSync(new URL('../public/' + path, import.meta.url), 'utf8');

test('답 고르는 키: 숫자 1~4는 보기 순서와 같다', () => {
  ['Digit1', 'Digit2', 'Digit3', 'Digit4'].forEach((k, i) => assert.equal(answerKeyIndex(k, { choices: 4, ox: false }), i));
  assert.equal(answerKeyIndex('Numpad3', { choices: 4, ox: false }), 2);
  assert.equal(answerKeyIndex('Digit3', { choices: 2, ox: false }), -1, '없는 보기');
  assert.equal(answerKeyIndex('Digit5', { choices: 4, ox: false }), -1);
});

test('답 고르는 키: 걷기·조작 키는 어떤 문제에서도 답이 되지 않는다', () => {
  for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyB', 'KeyC', 'KeyE', 'KeyF', 'KeyM', 'Space', 'ArrowLeft', 'ArrowRight']) {
    assert.equal(answerKeyIndex(k, { choices: 4, ox: false }), -1, k);
    assert.equal(answerKeyIndex(k, { choices: 2, ox: true }), -1, k);
  }
});

test('답 고르는 키: O와 X는 O/X 문제에서만 듣는다', () => {
  assert.equal(answerKeyIndex('KeyO', { choices: 2, ox: true }), 0);
  assert.equal(answerKeyIndex('KeyX', { choices: 2, ox: true }), 1);
  assert.equal(answerKeyIndex('KeyO', { choices: 2, ox: false }), -1);
  assert.equal(answerKeyIndex('KeyX', { choices: 4, ox: false }), -1);
});

test('문제를 연 직후의 두 번째 탭은 답이 되지 않는다', () => {
  assert.ok(ANSWER_GUARD_MS >= 400 && ANSWER_GUARD_MS <= 800);
  const main = read('js/game/main.js');
  const pick = main.slice(main.indexOf('function pickChoice('), main.indexOf('let waitT'));
  assert.match(pick, /openQ\.shownAt < ANSWER_GUARD_MS\) return;[\s\S]*submitAnswer/);
  assert.match(main, /openQ = \{[^}]*shownAt: Date\.now\(\)/);
});

test('정적 사이트에 없는 socket.io 파일은 서버에서만 부른다', () => {
  for (const page of ['world.html', 'play.html']) assert.doesNotMatch(read(page), /^\s*<script src="socket\.io/m, page);
});

// 안내 상자 흉내
function tipBox() {
  const on = [], cls = new Set(['hidden']);
  return {
    box: { classList: { toggle: (c, v) => { if (v) cls.add(c); else cls.delete(c); } } }, text: { textContent: '' },
    skip: { addEventListener: (_, f) => on.push(f) }, press: () => on.forEach((f) => f()), shown: () => !cls.has('hidden'),
  };
}
test('기술 안내: 조용할 때 하나씩 한 번만 나오고, 해 보거나 시간이 지나면 끝난다', () => {
  const b = tipBox(), saved = [];
  let danger = false;
  const tips = createTips({
    ...b, gap: 1000, show: 500, seen: ['dash'], save: (l) => saved.push(l),
    list: [{ key: 'roll', urgent: () => danger, when: () => danger, text: () => '굴러요' }, { key: 'dash', when: () => true, text: () => '휙' }, { key: 'fly', when: () => true, text: () => '날아요' }, { key: 'firework', when: () => true, text: () => '폭죽' }],
  });
  tips.tick(900, true);
  assert.equal(b.shown(), false, '들어오자마자 나오지 않는다');
  tips.tick(200, false);
  assert.equal(b.shown(), false, '문제 블록 곁에서는 기다린다');
  tips.tick(100, true);
  assert.equal(b.text.textContent, '날아요', '이미 본 안내는 건너뛴다');
  danger = true;
  tips.tick(100, true);
  assert.equal(b.text.textContent, '날아요', '하나가 떠 있으면 겹치지 않는다');
  tips.did('fly');
  assert.equal(b.shown(), false);
  tips.tick(100, true);
  assert.equal(b.text.textContent, '굴러요', '급한 안내는 쉬지 않고 나온다');
  tips.tick(600, true);
  assert.equal(b.shown(), false);
  tips.did('none');
  tips.tick(1100, true);
  assert.equal(b.text.textContent, '폭죽');
  b.press();
  assert.equal(b.shown(), false);
  assert.deepEqual(saved.at(-1), ['dash', 'fly', 'roll', 'firework']);
});

test('같은 상자를 쓰는 첫 안내와 기술 안내는 서로의 닫기를 가로채지 않는다', () => {
  const b = tipBox();
  let done = 0;
  const hints = createHints({ ...b, onDone: () => { done += 1; }, nudge() {} });
  const tips = createTips({ ...b, gap: 0, list: [{ key: 'fly', when: () => true, text: () => '날아요' }], save() {} });
  tips.tick(1, true);
  b.press();
  assert.equal(done, 0);
  hints.start([{ key: 'move', text: '걸어요' }]);
  b.press();
  assert.equal(done, 1);
  assert.equal(b.shown(), false);
});
