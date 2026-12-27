// 전투 화면 표시 — 십자선, 명중 표시, 숫자, 다친 방향, 주운 것.
// 요소는 처음에 다 만들어 두고 돌려 쓴다. 자리는 나타날 때 한 번만 정하고 그 뒤에는 transform·opacity만 움직인다.
import { pixelSvg, slotIcon } from './hud.js';

// 3×5 네모 글자 (한 줄 = 비트 3개, 위에서 아래로)
const GLYPHS = {
  0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1],
  5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 1, 2, 2], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7], '+': [0, 2, 7, 2, 0],
};
// 숫자를 가운데 맞춘 네모들로: 바깥선 · 위쪽 · 아래쪽 세 갈래 (위아래 색이 달라 블록처럼 두툼해 보인다)
export function numberPaths(text) {
  const out = { line: '', top: '', bottom: '' };
  const left = -(text.length * 4 - 1) / 2;
  [...text].forEach((ch, i) => (GLYPHS[ch] || []).forEach((row, y) => {
    for (let c = 0; c < 3; c++) {
      if (!(row & (4 >> c))) continue;
      const x = left + i * 4 + c;
      out.line += `M${x - 0.7} ${y - 0.7}h2.4v2.4h-2.4z`;
      out[y < 3 ? 'top' : 'bottom'] += `M${x} ${y}h1v1h-1z`;
    }
  }));
  return out;
}

const art = (rects, box) => pixelSvg(rects, { box });
const ARM = art([[-1, -11, 2, 5, 'milk'], [-2, -13, 4, 2, 'milk']], '-8 -16 16 16');
const DOT = art([[-1, -1, 2, 2, 'milk']], '-8 -8 16 16');
const CORNER = art([[5, -11, 6, 2, 'gold'], [9, -9, 2, 4, 'gold'], [7, -9, 2, 2, 'ember']], '0 -16 16 16');
const tick = (a, b) => [[a, -a - 2, 2, 2, b], [a + 2, -a - 4, 2, 2, b], [a + 4, -a - 6, 2, 2, b]];
const spin = (rects) => [0, 1, 2, 3].flatMap((k) => rects.map(([x, y, w, h, c]) => (
  [[x, y, w, h, c], [-y - h, x, h, w, c], [-x - w, -y - h, w, h, c], [y, -x - w, h, w, c]][k])));
const MARK = art(spin(tick(4, 'milk')), '-16 -16 32 32');
const MARK_KILL = art(spin([...tick(5, 'gold'), [-1, -13, 2, 5, 'ember']]), '-16 -16 32 32');
// 다친 쪽을 가리키는 계단 모양 화살표
const HURT = art([
  [-2, -8, 4, 2, 'milk'], [-5, -6, 10, 2, 'gold'], [-9, -4, 18, 2, 'amber'], [-13, -2, 26, 2, 'ember'],
  [-13, 0, 6, 2, 'ember'], [7, 0, 6, 2, 'ember'],
], '-16 -10 32 14');

export function createCombatHud(root) {
  const cross = root.querySelector('#crosshair'), stack = document.getElementById('hud-stack');
  let calm = false, w = innerWidth, h = innerHeight;
  addEventListener('resize', () => { w = innerWidth; h = innerHeight; });

  // 돌려 쓰는 요소 묶음: 가장 오래된 것부터 다시 쓴다. 안쪽 요소만 움직이고, 움직임이 끝나면 저절로 감춰진다
  function pool(n, cls, html) {
    const list = Array.from({ length: n }, () => {
      const el = document.createElement('div');
      el.className = 'cb ' + cls;
      el.innerHTML = `<div>${html}</div>`;
      root.appendChild(el);
      return { el, in: el.firstChild, anim: null };
    });
    let at = 0;
    return {
      list,
      next: () => list[at++ % n],
      play(it, x, y, frames, ms, turn = 0) {
        it.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) rotate(${turn}rad)`;
        if (it.anim) it.anim.cancel();
        it.anim = it.in.animate(frames.map((f) => ({ visibility: 'visible', ...f })), { duration: ms });
      },
    };
  }
  const NUMBER = '<svg viewBox="-32 -6 64 16" shape-rendering="crispEdges"><path class="line"/><path class="top"/><path class="bottom"/></svg>';
  const marks = pool(6, 'cb-mark', MARK + MARK_KILL);
  const numbers = pool(12, 'cb-num', NUMBER);
  const hurts = pool(4, 'cb-hurt', HURT);
  const picks = pool(2, 'cb-pick', '<p><span class="ic"></span><span></span></p>');

  // ---------- 십자선 ----------
  cross.innerHTML = `<div class="plus">${`<i>${ARM}</i>`.repeat(4)}<b>${DOT}</b></div><div class="lock">${`<i>${CORNER}</i>`.repeat(4)}</div>`;
  const arms = [...cross.querySelectorAll('i > svg')];
  const place = (name, p) => cross.style.setProperty(name, `${Math.round(p.x - w / 2)}px, ${Math.round(p.y - h / 2)}px`);
  const shown = { visible: false, onTarget: false, golden: false, level: 1 };
  let kicks = [];
  // 매 프레임 불러도 된다: 바뀐 것만 고친다. spread(0~1)를 주면 그만큼 벌어졌다가 스스로 닫힌다
  // at = 총알이 진짜로 맞을 자리의 화면 좌표. 앞에 담이나 언덕이 있으면 십자선이 가운데에서 그리로 옮겨 가 있다
  // onTarget에 화면 좌표 {x, y}를 주면 겨눔 표시가 그 좀비 위로 옮겨 간다 → 어느 좀비에게 날아갈지 보인다
  function crosshair({ visible = shown.visible, onTarget = shown.onTarget, level = shown.level, golden = shown.golden, spread = 0, at = null }) {
    if (visible !== shown.visible) cross.style.display = visible ? 'block' : 'none';
    if (at) place('--spot', at);
    if (onTarget && Number.isFinite(onTarget.x)) place('--at', onTarget);
    onTarget = Boolean(onTarget);
    if (onTarget !== shown.onTarget) cross.classList.toggle('on', onTarget);
    if (golden !== shown.golden) cross.classList.toggle('golden', golden);
    Object.assign(shown, { visible, onTarget, level, golden });
    if (!(spread > 0) || !visible || calm) return;
    const px = -Math.round((6 + level * 1.6) * Math.min(1, spread));
    kicks.forEach((a) => a.cancel());
    kicks = arms.map((el) => el.animate(
      [{ transform: 'none' }, { transform: `translateY(${px}px)`, offset: 0.18 }, { transform: 'none' }],
      { duration: 200 + level * 20, easing: 'ease-out' }));
  }

  // ---------- 명중 표시 + 숫자 ----------
  let fan = 0;
  function number(text, x, y, kind, size, ms) {
    const it = numbers.next();
    const p = numberPaths(text);
    const [line, top, bottom] = it.in.firstChild.children;
    line.setAttribute('d', p.line); top.setAttribute('d', p.top); bottom.setAttribute('d', p.bottom);
    it.el.className = 'cb cb-num ' + kind;
    const s = `scale(${size})`;
    numbers.play(it, Math.max(52, Math.min(w - 52, x)), y, calm
      ? [{ transform: s, opacity: 1 }, { transform: s, opacity: 1, offset: 0.8 }, { transform: s, opacity: 0 }]
      : [
        { transform: `translateY(8px) scale(${size * 0.5})`, opacity: 1, easing: 'ease-out' },
        { transform: `translateY(-10px) scale(${size * 1.25})`, opacity: 1, offset: 0.13, easing: 'ease-in' },
        { transform: `translateY(-10px) ${s}`, opacity: 1, offset: 0.24 },
        { transform: `translateY(-22px) ${s}`, opacity: 1, offset: 0.7 },
        { transform: `translateY(-40px) ${s}`, opacity: 0 },
      ], ms);
  }
  // x, y는 화면 픽셀. amount = 준 피해, points = 물리쳐서 받은 사냥 점수(있을 때만)
  function hit({ x, y, amount, kill = false, level = 1, points = 0 }) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // 위쪽 상태 띠 밑에 머물게 한다. 물리치면 점수가 조금 뒤에 따로 오므로 한 줄 위를 늘 비워 둔다 → 두 숫자가 겹치지 않는다
    const two = kill || points > 0, top = Math.max(two ? 148 : 104, Math.min(h - 90, y - (two ? 62 : 42)));
    if (amount > 0) {
      const m = marks.next();
      m.el.className = 'cb cb-mark' + (kill ? ' kill' : '');
      marks.play(m, x, y, calm
        ? [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
        : [{ transform: 'scale(.55)', opacity: 1 }, { transform: 'scale(1.2)', opacity: 1, offset: 0.25 }, { transform: 'scale(1)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 0 }],
        kill ? 380 : 230);
      // 연달아 맞혀도 숫자가 한자리에 겹치지 않게 좌우로 번갈아 띄운다
      const side = kill ? 0 : [-20, 16, -6, 28][fan++ % 4];
      number(String(Math.min(9999, Math.round(amount))), x + side, top, kill ? 'kill' : '', kill ? 1 : 0.6 + level * 0.04, kill ? 1100 : 750);
    }
    if (points <= 0) return;
    // 알림 띠가 두 줄이라 위에 자리가 없으면 피해 숫자 옆에 띄운다
    const beside = stack && stack.offsetTop + stack.offsetHeight > top - 48;
    number('+' + Math.min(9999, Math.round(points)), beside ? Math.max(52, Math.min(w - 52, x)) + (x > w - 140 ? -72 : 72) : x, beside ? top : top - 44, 'points', 0.66, 1300);
  }

  // ---------- 다친 쪽 ----------
  // bearing: 바라보는 앞쪽이 0, 오른쪽으로 돌수록 커진다(라디안). 어디서 왔는지 모르면 네 귀퉁이를 다 켠다
  function hurt({ bearing } = {}) {
    const rx = Math.min(w * 0.36, h * 0.62), ry = Math.min(h * 0.27, rx * 0.95, h / 2 - 122); // '문제 풀기' 버튼 위까지만
    const known = Number.isFinite(bearing);
    for (const b of known ? [bearing] : [0.79, 2.36, 3.93, 5.5]) {
      // 같은 쪽에서 또 물리면 새로 켜지 않고 켜진 표시를 이어 간다 (깜빡이지 않게)
      const same = hurts.list.find((it) => it.anim && it.anim.playState === 'running' && Math.cos(it.at - b) > 0.92);
      const it = same || hurts.next();
      it.at = b;
      const push = calm || same ? 'none' : 'translateY(10px) scale(.8)';
      hurts.play(it, w / 2 + Math.sin(b) * rx, h / 2 - Math.cos(b) * ry,
        [{ transform: push, opacity: 1 }, { transform: 'none', opacity: 1, offset: 0.12 }, { transform: 'none', opacity: 1, offset: 0.65 }, { transform: 'none', opacity: 0 }], 950, b);
    }
  }

  // ---------- 주운 것 ----------
  // icon은 도구 칸 이름(gun·bomb·block…). 화면 읽기에는 들리지 않으므로 꼭 알아야 할 말은 토스트로도 알린다
  function pickup(text, icon) {
    const it = picks.next();
    const [ic, tx] = it.in.firstChild.children;
    ic.innerHTML = icon ? slotIcon(icon) : '';
    tx.textContent = text;
    const row = picks.list.indexOf(it) * 34;
    picks.play(it, w / 2, h * 0.56 + row, calm
      ? [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
      : [{ transform: 'translateY(14px) scale(.7)', opacity: 1 }, { transform: 'translateY(0) scale(1.08)', opacity: 1, offset: 0.12 }, { transform: 'none', opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1, offset: 0.75 }, { transform: 'translateY(-14px)', opacity: 0 }], 1200);
  }

  function clear() {
    for (const p of [marks, numbers, hurts, picks]) for (const it of p.list) if (it.anim) { it.anim.cancel(); it.anim = null; }
    kicks.forEach((a) => a.cancel());
    kicks = [];
  }
  return { crosshair, hit, hurt, pickup, clear, setCalm(on) { calm = Boolean(on); } };
}
