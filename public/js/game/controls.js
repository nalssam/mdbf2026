// 입력 컨트롤: 가상 조이스틱(터치) + 카메라 드래그 + 키보드(WASD·스페이스·Shift 대시·C 구르기·R 총 바꾸기·F 도구) + 버튼
// 태블릿(멀티터치)과 데스크톱(마우스+키보드)을 모두 지원한다.
export function createControls({ canvas, joystickEl, knobEl, jumpBtn, actionBtn, rollBtn = null, dashBtn = null, callbacks }) {
  const cb = Object.assign({ move() {}, jump() {}, jumpHold() {}, drag() {}, tap() {}, action() {}, actionHold() {}, roll() {}, dash() {}, nextGun() {}, slot() {}, interact() {}, menu() {}, inputKind() {}, keyMove() {} }, callbacks);

  // ---------- 가상 조이스틱 ----------
  let joyPointer = null;
  let joyCenter = { x: 0, y: 0 };
  const JOY_RADIUS = 52;

  function joyUpdate(clientX, clientY) {
    let dx = clientX - joyCenter.x;
    let dy = clientY - joyCenter.y;
    const len = Math.hypot(dx, dy);
    if (len > JOY_RADIUS) { dx = (dx / len) * JOY_RADIUS; dy = (dy / len) * JOY_RADIUS; }
    knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
    // 위로 밀면 전진(+y), 오른쪽 +x
    const nx = dx / JOY_RADIUS;
    const ny = -dy / JOY_RADIUS;
    const dead = 0.12;
    cb.move(Math.abs(nx) < dead ? 0 : nx, Math.abs(ny) < dead ? 0 : ny);
  }
  function joyEnd() {
    joyPointer = null;
    knobEl.style.transform = 'translate(0,0)';
    cb.move(0, 0);
  }
  joystickEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (joyPointer !== null) return; // 두 번째 손가락이 스틱을 빼앗지 못하게 한다
    joyPointer = e.pointerId;
    const rect = joystickEl.getBoundingClientRect();
    joyCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    joystickEl.setPointerCapture(e.pointerId);
    joyUpdate(e.clientX, e.clientY);
  });
  joystickEl.addEventListener('pointermove', (e) => {
    if (e.pointerId === joyPointer) { e.preventDefault(); joyUpdate(e.clientX, e.clientY); }
  });
  joystickEl.addEventListener('pointerup', (e) => { if (e.pointerId === joyPointer) joyEnd(); });
  joystickEl.addEventListener('pointercancel', (e) => { if (e.pointerId === joyPointer) joyEnd(); });
  joystickEl.addEventListener('lostpointercapture', (e) => { if (e.pointerId === joyPointer) joyEnd(); });

  // ---------- 카메라 드래그 / 월드 탭 ----------
  // 조이스틱이 아닌 첫 손가락(또는 마우스)만 카메라를 조작한다:
  //  - 7px 이상 움직이면 카메라 회전, 그대로 떼면 탭(도구 사용)
  //  - 나머지 손가락은 무시해 두 손가락 제스처의 카메라 튐/이중 탭을 막는다
  let camPointer = null;
  let camState = null; // {x, y, sx, sy, moved}
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (camPointer !== null) return;
    camPointer = e.pointerId;
    camState = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== camPointer || !camState) return;
    // 창 밖에서 마우스 버튼을 뗀 걸 놓친 경우 즉시 종료
    if (e.pointerType === 'mouse' && e.buttons === 0) { camPointer = null; camState = null; return; }
    const dx = e.clientX - camState.x;
    const dy = e.clientY - camState.y;
    camState.x = e.clientX; camState.y = e.clientY;
    if (!camState.moved && Math.hypot(e.clientX - camState.sx, e.clientY - camState.sy) > 7) camState.moved = true;
    if (camState.moved) cb.drag(dx, dy);
  });
  function endDrag(e) {
    if (e.pointerId !== camPointer) return;
    const wasTap = camState && !camState.moved && e.type === 'pointerup';
    camPointer = null;
    camState = null;
    if (wasTap) cb.tap(e.clientX, e.clientY);
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', (e) => { if (e.pointerId === camPointer) { camPointer = null; camState = null; } });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // 캔버스를 탭한 뒤 브라우저가 만드는 '유령 클릭'이 방금 열린 화면의 버튼을 누르지 않게 한다
  canvas.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });

  // 지금 쓰는 입력 방식(터치/키보드)을 알려 안내 문구를 맞춘다
  let lastKind = '';
  function noteKind(kind) { if (kind !== lastKind) { lastKind = kind; cb.inputKind(kind); } }
  addEventListener('pointerdown', (e) => noteKind(e.pointerType === 'mouse' ? 'mouse' : 'touch'), true);

  // ---------- 버튼 ----------
  function bindButton(el, fn) {
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (!(e.button > 0)) fn(); }); // 마우스 오른쪽 버튼으로는 눌리지 않는다
    el.addEventListener('click', (e) => { if (e.detail === 0) fn(); }); // 탭 키로 옮겨 와 Enter를 누른 경우
  }
  // 누르고 있는 것들(손가락마다 따로, 키)을 센다. 하나라도 남아 있으면 계속 누른 것이다
  // → 손바닥이나 다른 손가락이 스쳤다 떨어져도 날기와 이어 쏘기가 끊기지 않는다
  function holder(tell) {
    const held = new Set();
    const change = (run) => { const was = held.size > 0; run(); if (was !== held.size > 0) tell(held.size > 0); };
    return { set: (what, on) => change(() => { if (on) held.add(what); else held.delete(what); }), clear: () => change(() => held.clear()) };
  }
  const fly = holder((on) => cb.jumpHold(on));
  // 길게 누르거나 오른쪽 버튼을 눌러도 브라우저 메뉴가 뜨지 않게
  for (const el of [joystickEl, jumpBtn, actionBtn, rollBtn, dashBtn]) if (el) el.addEventListener('contextmenu', (e) => e.preventDefault());
  // 점프 버튼: 짧게 누르면 점프/이중 점프, 꾹 누르면 제트팩 (press/release 모두 전달)
  jumpBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (e.button > 0) return;
    cb.jump();
    fly.set('p' + e.pointerId, true);
  });
  const jumpRelease = (e) => { e.preventDefault(); fly.set('p' + e.pointerId, false); };
  jumpBtn.addEventListener('pointerup', jumpRelease);
  jumpBtn.addEventListener('pointercancel', jumpRelease);
  jumpBtn.addEventListener('pointerleave', jumpRelease);
  jumpBtn.addEventListener('click', (e) => { if (e.detail === 0) cb.jump(); }); // Enter·화면 읽기 도구로 누른 경우
  // 도구 버튼과 F 키: 누르는 순간 한 번(action), 누르고 있는 동안은 actionHold(true) → 총은 이어서 나간다
  const fire = holder((on) => cb.actionHold(on));
  bindButton(actionBtn, () => cb.action());
  actionBtn.addEventListener('pointerdown', (e) => { if (!(e.button > 0)) fire.set('p' + e.pointerId, true); });
  for (const evt of ['pointerup', 'pointercancel', 'pointerleave']) actionBtn.addEventListener(evt, (e) => fire.set('p' + e.pointerId, false));
  if (rollBtn) bindButton(rollBtn, () => cb.roll());
  if (dashBtn) bindButton(dashBtn, () => cb.dash());

  // ---------- 키보드 ----------
  const keys = new Set();
  let enabled = true;
  function updateKeyMove() {
    let x = 0, y = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) y += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) y -= 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    const len = Math.hypot(x, y) || 1;
    cb.move(x / len, y / len);
  }
  addEventListener('keydown', (e) => {
    if (!enabled) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target;
    if (el && /INPUT|TEXTAREA|SELECT/.test(el.tagName)) return;
    // 탭 키로 고른 HUD 버튼 위에서는 Enter·스페이스가 그 버튼을 누른다. 다른 게임 키를 누르면 초점을 푼다.
    const onButton = el && el.closest && el.closest('button, summary, a');
    if (onButton && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Tab')) return;
    if (e.code === 'Tab') return;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { if (!e.repeat) cb.dash(); return; }
    if (onButton) onButton.blur();
    noteKind('key');
    if (e.code === 'Escape' || e.code === 'KeyM') { e.preventDefault(); if (!e.repeat) cb.menu(); return; }
    if (e.code === 'Enter' || e.code === 'KeyE') { e.preventDefault(); if (!e.repeat) cb.interact(); return; }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) { cb.jump(); fly.set('key', true); }
      return;
    }
    if (/^Digit[1-6]$/.test(e.code)) { if (!e.repeat) cb.slot(Number(e.code.slice(5)) - 1); return; }
    if (e.code === 'KeyF') { if (!e.repeat) { cb.action(); fire.set('key', true); } return; }
    if (e.code === 'KeyC') { if (!e.repeat) cb.roll(); return; }
    if (e.code === 'KeyR') { if (!e.repeat) cb.nextGun(); return; }
    if (/^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(e.code)) cb.keyMove();
    keys.add(e.code);
    updateKeyMove();
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'Space') fly.set('key', false); // 스페이스를 떼면 제트팩도 끈다
    if (e.code === 'KeyF') fire.set('key', false);
    keys.delete(e.code);
    if (enabled) updateKeyMove();
  });
  addEventListener('blur', () => {
    keys.clear();
    camPointer = null; camState = null;
    cb.move(0, 0);
    fly.clear();
    fire.clear();
  });

  return {
    setEnabled(v) {
      enabled = v;
      if (!v) {
        keys.clear();
        joyEnd();
        camPointer = null; camState = null;
        cb.move(0, 0);
        fly.clear(); // 창이 열리면 날기와 이어 쏘기도 멈춘다
        fire.clear();
      }
    },
  };
}
