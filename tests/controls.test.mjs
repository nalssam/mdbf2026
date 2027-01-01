// 입력 검증 — 키를 누르고 있거나 손가락이 여럿이어도 누른 만큼만 움직인다
import test from 'node:test';
import assert from 'node:assert/strict';
import { createControls } from '../public/js/game/controls.js';

function setup() {
  const el = () => { const on = {}; return { style: {}, on, addEventListener: (t, f) => (on[t] ||= []).push(f), setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 128, height: 128 }) }; };
  const win = el(); globalThis.addEventListener = win.addEventListener;
  const names = ['canvas', 'joystickEl', 'knobEl', 'jumpBtn', 'actionBtn', 'rollBtn', 'dashBtn'], els = Object.fromEntries(names.map((n) => [n, el()]));
  const log = [], callbacks = Object.fromEntries(['jump', 'jumpHold', 'action', 'actionHold', 'roll', 'dash', 'slot'].map((n) => [n, (v) => log.push(v === undefined ? n : `${n}:${v}`)]));
  const controls = createControls({ ...els, callbacks });
  const fire = (target, type, e = {}) => { let stopped = false; (target.on[type] || []).forEach((f) => f({ type, pointerId: 1, button: 0, code: '', target: null, preventDefault() { stopped = true; }, stopPropagation() {}, ...e })); return stopped; };
  return { ...els, win, log, controls, fire, take: () => log.splice(0) };
}

test('숫자 키를 누르고 있어도 도구는 한 번만 고른다', () => {
  const s = setup();
  s.fire(s.win, 'keydown', { code: 'Digit4' });
  for (let i = 0; i < 20; i++) s.fire(s.win, 'keydown', { code: 'Digit4', repeat: true });
  assert.deepEqual(s.take(), ['slot:3']);
});

test('두 번째 손가락이 스쳤다 떨어져도 날기와 이어 쏘기가 끊기지 않는다', () => {
  const s = setup();
  for (const [btn, hold] of [[s.jumpBtn, 'jumpHold'], [s.actionBtn, 'actionHold']]) {
    s.fire(btn, 'pointerdown', { pointerId: 1 });
    s.fire(btn, 'pointerdown', { pointerId: 2 }); s.fire(btn, 'pointerup', { pointerId: 2 }); s.fire(btn, 'pointerleave', { pointerId: 2 });
    assert.ok(!s.take().includes(hold + ':false'));
    s.fire(btn, 'pointerup', { pointerId: 1 });
    assert.deepEqual(s.take(), [hold + ':false']);
  }
  s.fire(s.win, 'keydown', { code: 'Space' }); s.fire(s.jumpBtn, 'pointerdown'); s.fire(s.win, 'keyup', { code: 'Space' });
  assert.ok(!s.take().includes('jumpHold:false'));
  s.controls.setEnabled(false);
  assert.deepEqual(s.take(), ['jumpHold:false'], '창이 열리면 모두 놓는다');
  s.fire(s.actionBtn, 'pointerdown'); s.take(); s.fire(s.win, 'blur');
  assert.ok(s.take().includes('actionHold:false'));
});

test('마우스 오른쪽 버튼으로는 눌리지 않고, 길게 눌러도 메뉴가 뜨지 않는다', () => {
  const s = setup();
  for (const btn of [s.jumpBtn, s.actionBtn, s.rollBtn, s.dashBtn]) {
    s.fire(btn, 'pointerdown', { button: 2 });
    assert.deepEqual(s.take(), []);
    assert.ok(s.fire(btn, 'contextmenu'));
  }
  assert.ok(s.fire(s.joystickEl, 'contextmenu'));
});
