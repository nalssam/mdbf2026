// 전투 화면 표시 — 십자선, 겨눔 괄호, 명중 표시, 숫자, 콤보, 다친 방향, 주운 것, 기운, 대왕 체력과 방향, 새 칭호.
// 요소는 처음에 다 만들어 두고 돌려 쓴다. 자리는 나타날 때 한 번만 정하고 그 뒤에는 transform·opacity만 움직인다.
import { $, pixelSvg, slotIcon, paintIcons } from './hud.js';
import { MOVE } from './moves.js';

// 3×5 네모 글자 (한 줄 = 비트 3개, 위에서 아래로)
const GLYPHS = {
  0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1],
  5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 1, 2, 2], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7], '+': [0, 2, 7, 2, 0], '!': [2, 2, 2, 0, 2],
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
const BRACKET = art([[-2, -2, 12, 3, 'gold'], [-2, 1, 3, 9, 'gold'], [1, 1, 3, 3, 'ember']], '-14 -14 28 28');
const POINTER = art([[-1, -9, 2, 2, 'milk'], [-3, -7, 6, 2, 'gold'], [-5, -5, 10, 2, 'gold'], [-7, -3, 14, 2, 'ember']], '-16 -10 32 20');
const COMBO_MS = 2500;
const MERGE_MS = 350, COUNT_MS = 1200; // 같은 표적을 이 안에 또 맞히면 숫자 하나에 더해 올라간다 · 그 숫자가 가장 오래 세는 시간
const NEW_SKILL = { 2: '공중 대시', 5: '별똥 착지', 10: '신의 기운' }; // 칭호와 함께 열리는 기술

export function createCombatHud(root) {
  const cross = root.querySelector('#crosshair'), stack = $('hud-stack');
  let calm = false, w = innerWidth, h = innerHeight;
  let floor = 0, under = 0, padL = h, padR = h; // 대왕 체력 띠의 아래 끝, 알림 기둥의 아래 끝, 왼쪽·오른쪽 조작 버튼의 위 끝 (화면 픽셀)
  let news = null; // 지금 떠 있는 소식의 자리
  paintIcons();
  function measure() {
    w = innerWidth; h = innerHeight;
    floor = bossOn ? bossBar.getBoundingClientRect().bottom : 0;
    under = stack.offsetTop + stack.offsetHeight;
    news = null;
    for (const id of ['rank-banner', 'toast']) {
      const r = $(id).getBoundingClientRect();
      if (r.height > 10) news = { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, half: (r.right - r.left) / 2, tall: r.height };
    }
    padL = padR = h;
    for (const id of ['btn-dash', 'btn-roll', 'joy']) {
      const r = $(id).getBoundingClientRect();
      if (!(r.top > 0)) continue; // 숨긴 조이스틱은 0
      if (r.left < w / 2) padL = Math.min(padL, r.top); else padR = Math.min(padR, r.top);
    }
  }
  addEventListener('resize', measure);
  // 소식이 뜨고 질 때마다 기둥의 키가 바뀐다 → 대왕 화살표가 그 아래로 비켜 준다
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(stack);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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
  const words = pool(2, 'cb-word', '');
  const combos = pool(1, 'cb-combo', NUMBER.replace('-32 -6 64 16', '-10 -1 20 7') + '<b>콤보</b><u></u>');
  const write = (svg, text) => {
    const p = numberPaths(text), [line, top, bottom] = svg.children;
    line.setAttribute('d', p.line); top.setAttribute('d', p.top); bottom.setAttribute('d', p.bottom);
  };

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
  const live = (it) => it.anim && !['idle', 'finished'].includes(it.anim.playState);
  // 떠 있는 다른 숫자나 소식과 겹치지 않는 가장 가까운 자리 (없으면 그 자리 그대로)
  function freeSpot(it, x, y, half, tall, lowest) {
    const others = numbers.list.filter((o) => o !== it && live(o)), all = news ? [...others, news] : others;
    const wide = half + Math.max(half, ...others.map((o) => o.half), news && news.half < 90 ? news.half : 0) + 6;
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, 1], [1, 1], [-2, 0], [2, 0]]) {
      const nx = clamp(x + dx * wide, 52, w - 52), ny = y + dy * (tall + 6);
      if (ny < lowest || ny > h - 90) continue;
      if (all.every((o) => Math.abs(o.x - nx) >= o.half + half || Math.abs(o.y - ny) >= (o.tall + tall) / 2)) return [nx, ny];
    }
    return [clamp(x, 52, w - 52), y];
  }
  // again = 이미 떠 있는 숫자를 그 자리에서 고쳐 쓴다 (이어 맞혀 올라가는 숫자)
  function number(text, x, y, kind, size, ms, { again = null, lowest = 0 } = {}) {
    const it = again || numbers.next();
    write(it.in.firstChild, text);
    it.el.className = 'cb cb-num ' + kind;
    it.half = text.length * 12 * size; it.tall = 36 * size;
    const covered = news && Math.abs(news.x - it.x) < news.half + it.half && Math.abs(news.y - it.y) < (news.tall + it.tall) / 2; // 세는 동안 소식이 떴다
    if (!again) it.key = null;
    if (!again || covered) { [it.x, it.y] = freeSpot(it, x, y, it.half, it.tall, lowest); }
    const s = `scale(${size})`;
    numbers.play(it, it.x, it.y, calm
      ? [{ transform: s, opacity: 1 }, { transform: s, opacity: 1, offset: 0.8 }, { transform: s, opacity: 0 }]
      : again ? [
        { transform: `translateY(-10px) scale(${size * 1.18})`, opacity: 1, easing: 'ease-in' },
        { transform: `translateY(-10px) ${s}`, opacity: 1, offset: 0.12 },
        { transform: `translateY(-16px) ${s}`, opacity: 1, offset: 0.7 },
        { transform: `translateY(-34px) ${s}`, opacity: 0 },
      ] : [
        { transform: `translateY(8px) scale(${size * 0.5})`, opacity: 1, easing: 'ease-out' },
        { transform: `translateY(-10px) scale(${size * 1.25})`, opacity: 1, offset: 0.13, easing: 'ease-in' },
        { transform: `translateY(-10px) ${s}`, opacity: 1, offset: 0.24 },
        { transform: `translateY(-22px) ${s}`, opacity: 1, offset: 0.7 },
        { transform: `translateY(-40px) ${s}`, opacity: 0 },
      ], ms);
    return it;
  }
  // x, y는 화면 픽셀. amount = 준 피해, points = 물리쳐서 받은 사냥 점수(있을 때만)
  // crit = 급소나 반격: 금색에 느낌표가 붙는다. 숫자는 피해가 클수록 크고, size로 더 키우거나 줄일 수 있다
  // id = 맞은 표적. 같은 표적을 잇따라 맞히면 숫자가 쌓이지 않고 하나가 올라간다
  function hit({ x, y, amount, kill = false, crit = false, size = 1, points = 0, id = null }) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // 위쪽 상태 띠 밑에 머물게 한다. 물리치면 점수가 조금 뒤에 따로 오므로 한 줄 위를 늘 비워 둔다 → 두 숫자가 겹치지 않는다
    const two = kill || points > 0, top = Math.max(two ? 148 : 104, floor + (two ? 92 : 48), Math.min(h - 90, y - (two ? 62 : 42)));
    if (amount > 0) {
      const m = marks.next();
      m.el.className = 'cb cb-mark' + (kill ? ' kill' : crit ? ' crit' : '');
      marks.play(m, x, y, calm
        ? [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
        : [{ transform: 'scale(.55)', opacity: 1 }, { transform: 'scale(1.2)', opacity: 1, offset: 0.25 }, { transform: 'scale(1)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 0 }],
        kill ? 380 : 230);
      const now = performance.now();
      const again = id === null || kill ? null : numbers.list.find((it) => it.key === id && live(it) && now - it.hitAt < MERGE_MS && now - it.bornAt < COUNT_MS) || null;
      const total = amount + (again ? again.total : 0), sharp = crit || Boolean(again && again.sharp);
      // 물리치면 세던 숫자를 걷고 마지막 한 방을 크게 보여 준다
      if (kill && id !== null) for (const it of numbers.list) if (it.key === id && live(it)) { it.anim.cancel(); it.key = null; }
      const big = (0.5 + 0.04 * Math.sqrt(total) + (sharp ? 0.2 : 0)) * size;
      const it = number(Math.min(9999, Math.round(total)) + (sharp ? '!' : ''), x, top, kill ? 'kill' : sharp ? 'crit' : '', clamp(big, kill ? 1 : 0.55, 1.5), kill ? 1100 : sharp ? 950 : 750, { again, lowest: Math.max(104, floor + 48) });
      if (!again) { it.key = kill ? null : id; it.bornAt = now; }
      it.hitAt = now; it.total = total; it.sharp = sharp;
    }
    if (points <= 0) return;
    // 알림 띠가 두 줄이라 위에 자리가 없으면 피해 숫자 옆에 띄운다
    const beside = stack.offsetTop + stack.offsetHeight > top - 48;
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

  // ---------- 겨눔 괄호 ----------
  // x, y = 표적 가운데, w, h = 표적의 크기(화면 픽셀). 새 표적이면 바깥에서 철컥 조여 든다
  // id가 같으면 같은 표적으로 본다(없으면 이름과 최대 체력으로). 매 프레임 불러야 매끄럽게 따라간다
  const lockEl = document.createElement('div');
  lockEl.id = 'lock';
  lockEl.innerHTML = `<div>${`<i>${BRACKET}</i>`.repeat(4)}<div id="lock-tag"><span></span><div class="hp-line"><i></i></div></div></div>`;
  root.appendChild(lockEl);
  const lockIn = lockEl.firstChild, corners = [...lockIn.children].slice(0, 4), tag = lockIn.children[4];
  const locked = { on: false, key: null, size: '', tag: '', hp: '' };
  function lock(t) {
    const on = Boolean(t) && Number.isFinite(t.x) && Number.isFinite(t.y);
    if (on !== locked.on) { lockEl.classList.toggle('on', on); root.classList.toggle('locked', on); locked.on = on; }
    if (!on) { locked.key = null; return; }
    const hw = Math.round(clamp((t.w || 0) / 2, 16, w * 0.4)), hh = Math.round(clamp((t.h || 0) / 2, 20, h * 0.3));
    lockEl.style.transform = `translate(${Math.round(t.x)}px, ${Math.round(t.y)}px)`;
    const size = hw + ',' + hh;
    if (size !== locked.size) {
      locked.size = size;
      corners.forEach((el, i) => { el.style.transform = `translate(${i % 3 ? hw : -hw}px, ${i < 2 ? -hh : hh}px)`; });
    }
    // 이름표는 발밑에 (머리 위에는 피해 숫자가 뜬다). 아래 버튼에 가리면 위로 올린다
    const above = t.y + hh + 46 > h - 70;
    const at = `translate(${Math.round(clamp(t.x, 66, w - 66) - t.x)}px, ${above ? -hh - 44 : hh + 10}px)`;
    if (at !== locked.tag) { locked.tag = at; tag.style.transform = at; }
    const [name, line] = tag.children, hp = t.maxHp > 0 ? (clamp(t.hp / t.maxHp, 0, 1)).toFixed(3) : '';
    if (hp !== locked.hp) { locked.hp = hp; line.style.display = hp === '' ? 'none' : ''; line.firstChild.style.transform = `scaleX(${hp || 0})`; }
    const key = t.id ?? `${t.name}|${t.maxHp}`;
    if (key === locked.key) return;
    locked.key = key;
    name.textContent = t.name || '';
    tag.style.display = t.name ? '' : 'none'; // 이름이 없으면 괄호만 (대왕은 위쪽 막대가 알려 준다)
    if (!calm) lockIn.animate([{ transform: 'scale(1.9)', opacity: 0.3 }, { transform: 'scale(.9)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 170, easing: 'ease-out' });
  }

  // ---------- 콤보 · 한마디 ----------
  // n번 이어 맞힘. 아래 막대가 줄어드는 2.5초 안에 또 맞히지 않으면 저절로 사라진다
  let comboBar = null;
  function combo(n) {
    const it = combos.list[0];
    if (comboBar) { comboBar.cancel(); comboBar = null; }
    if (!(n >= 2)) { if (it.anim) { it.anim.cancel(); it.anim = null; } return; }
    const [svg, , bar] = it.in.children;
    write(svg, String(Math.min(999, Math.floor(n))));
    combos.play(it, clamp(w / 2 + Math.min(190, w * 0.3), 60, w - 64), Math.max(h * 0.34, floor + 12), calm
      ? [{ opacity: 1 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }]
      : [{ transform: 'scale(1.35)', opacity: 1, easing: 'ease-out' }, { transform: 'none', opacity: 1, offset: 0.06 }, { transform: 'none', opacity: 1, offset: 0.9 }, { transform: 'none', opacity: 0 }], COMBO_MS);
    comboBar = bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: COMBO_MS });
  }
  function word(text) {
    const it = words.next();
    it.in.textContent = text;
    // 알림 밑에. 위아래가 좁은 화면에서는 가운데의 표적을 가리므로 왼쪽으로 비켜 준다
    const low = h < 480, y = low ? h * 0.48 : clamp(stack.offsetTop + stack.offsetHeight + 36, h * 0.27, h * 0.4);
    words.play(it, low ? w * 0.28 : w / 2, y, calm
      ? [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
      : [{ transform: 'scale(.5)', opacity: 1, easing: 'ease-out' }, { transform: 'scale(1.18)', opacity: 1, offset: 0.14 }, { transform: 'none', opacity: 1, offset: 0.26 }, { transform: 'none', opacity: 1, offset: 0.75 }, { transform: 'translateY(-16px)', opacity: 0 }], 1100);
  }

  // ---------- 기운 + 구르기·대시 버튼 ----------
  const stBar = $('st-bar'), stFill = $('st-fill'), stText = $('st-text');
  const moveBtns = ['roll', 'dash'].map((kind) => ({ kind, el: $('btn-' + kind), shade: $('btn-' + kind).querySelector('.wait') }));
  let stSig = '';
  // state는 moves.js의 'none'|'roll'|'dash'|'fly'. canRoll·canDash = 지금 그 자리에서 쓸 수 있는지(공중 대시는 Lv 20부터)
  function stamina({ value, max = 100, tired = false, state = 'none', canRoll = true, canDash = true }) {
    const v = Math.round(clamp(value, 0, max)), sig = [v, max, tired, state, canRoll, canDash].join();
    if (sig === stSig) return;
    stSig = sig;
    stFill.style.transform = `scaleX(${(v / max).toFixed(3)})`;
    stBar.classList.toggle('tired', tired);
    stBar.classList.toggle('fly', state === 'fly');
    stText.textContent = tired ? '지쳤어요' : `⚡ ${v}`;
    stBar.setAttribute('aria-label', tired ? '기운: 지쳤어요. 잠깐 쉬어요' : `기운 ${max} 중 ${v}`);
    for (const { kind, el, shade } of moveBtns) {
      const off = tired || !(kind === 'roll' ? canRoll : canDash);
      // 기운이 조금이라도 있으면 마지막 한 번은 나간다 → 그늘만 지고 잠기지는 않는다. 지치면 다시 움직일 수 있을 때까지 잠긴다
      const need = tired ? max * MOVE.recover : MOVE[kind].cost;
      shade.style.transform = `scaleY(${clamp(1 - v / need, 0, 1).toFixed(3)})`;
      el.classList.toggle('off', off);
      el.classList.toggle('busy', state === kind);
      el.setAttribute('aria-disabled', String(off));
    }
  }

  // ---------- 쿵쿵 대왕 ----------
  const bossBar = $('boss-bar');
  let bossOn = false, bossSig = '', note = '', bossNow = null;
  bossBar.innerHTML = slotIcon('boss') + '<div class="grow"><div class="row"><span></span><span></span></div><div class="hp-line"><i></i><i></i></div></div>';
  // 싸우는 동안의 짧은 도움말을 이름 자리에 적는다 (빈 글이면 이름으로 돌아간다)
  function bossNote(text) { note = text || ''; if (bossNow) boss(bossNow); }
  function boss(info) {
    const on = Boolean(info);
    bossNow = info || null;
    if (on !== bossOn) { bossOn = on; bossBar.classList.toggle('hidden', !on); measure(); }
    if (!on) { bossArrow(null); return; }
    const hp = Math.max(0, Math.ceil(info.hp)), sig = [info.name, hp, info.maxHp, Boolean(info.dizzy), note].join();
    if (sig === bossSig) return;
    bossSig = sig;
    const [row, line] = bossBar.children[1].children;
    row.children[0].textContent = info.dizzy ? '💫 어질어질! 지금 쏴요' : note || info.name;
    bossBar.classList.toggle('tip', Boolean(note) && !info.dizzy);
    row.children[1].textContent = `❤ ${hp}`;
    const part = `scaleX(${clamp(hp / info.maxHp, 0, 1).toFixed(3)})`;
    line.children[0].style.transform = line.children[1].style.transform = part;
    bossBar.classList.toggle('dizzy', Boolean(info.dizzy));
    bossBar.setAttribute('aria-label', `${info.name} 체력 ${Math.ceil(hp / info.maxHp * 100)}%${info.dizzy ? ', 어질어질해요' : ''}`);
  }
  const arrowEl = document.createElement('div');
  arrowEl.id = 'boss-arrow';
  arrowEl.innerHTML = `<i>${POINTER}</i>${slotIcon('boss')}`;
  root.appendChild(arrowEl);
  let arrowSig = '';
  // 화면 밖에 있을 때 가장자리에서 가리킨다. 각도는 hurt의 bearing과 같다(앞 0, 오른쪽으로 +). 화면에 보이면 null
  function bossArrow(angle) {
    const on = Number.isFinite(angle), sig = on ? [angle.toFixed(2), w, h, under, padL, padR].join() : '';
    if (sig === arrowSig) return;
    arrowSig = sig;
    arrowEl.classList.toggle('on', on);
    if (!on) return;
    const side = Math.sin(angle), cx = w / 2;
    const x = cx + clamp(side * w * 0.62, 50 - cx, cx - 50);
    let y = h / 2 - Math.cos(angle) * h * 0.3;
    // 위로는 떠 있는 소식 밑에, 조이스틱과 버튼이 있는 아래 양쪽에서는 그 위에 머문다
    const edge = Math.abs(x - cx) > cx - 230, low = edge ? (x < cx ? padL : padR) - 46 : h - 150;
    y = Math.min(Math.max(y, 160, under + 50), Math.max(edge ? 0 : 160, low));
    arrowEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    arrowEl.firstChild.style.transform = `rotate(${angle.toFixed(2)}rad)`;
  }

  // ---------- 새 칭호 ----------
  const banner = $('rank-banner');
  // up = { name, level, rank, guns: 이번에 열린 총 이름 }. null이면 치운다. 언제 얼마나 보일지는 소식 줄(hud.js createNews)이 정한다
  function rankUp(up) {
    banner.classList.toggle('hidden', !up);
    if (!up) return;
    banner.innerHTML = slotIcon('rank', { level: up.rank }) + '<div><b></b><span></span></div>';
    const [title, sub] = banner.children[1].children;
    title.textContent = up.name;
    const gift = [NEW_SKILL[up.rank] && `새 기술: ${NEW_SKILL[up.rank]}`, up.guns && `새 총: ${up.guns}`].filter(Boolean).join(' · ');
    sub.textContent = `레벨 ${up.level} · ${gift || '모습이 새로워졌어요!'}`;
    if (!calm) banner.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'ease-out' });
  }

  function clear() {
    for (const p of [marks, numbers, hurts, picks, words]) for (const it of p.list) if (it.anim) { it.anim.cancel(); it.anim = null; }
    kicks.forEach((a) => a.cancel());
    kicks = [];
    lock(null); combo(0); bossArrow(null);
  }
  // 창(문제·가방·메뉴)이 열려 있는 동안 true: 지나가는 표시를 치운다
  function hold(on) { if (on) clear(); }
  measure();
  return { crosshair, lock, hit, combo, word, hurt, pickup, stamina, boss, bossNote, bossArrow, rankUp, clear, hold, setCalm(on) { calm = Boolean(on); } };
}
