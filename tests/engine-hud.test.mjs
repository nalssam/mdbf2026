// 3D 화면의 문제 풀기 조작 검증 — 읽기 전에 답이 나가지 않아야 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANSWER_GUARD_MS, answerKeyIndex } from '../public/js/game/hud.js';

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
