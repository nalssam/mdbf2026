// 3D 월드 HUD — 겹쳐 뜨는 화면(초점·키보드·유령 클릭 방지), 토스트, 타이머, 연결 상태, 목표 칩, 도구 칸 그림, 첫 안내.
// 게임 규칙은 모르고 화면만 맡는다. 무엇을 보여줄지는 main.js가 정한다.
export const $ = (id) => document.getElementById(id);

// ---------- 겹쳐 뜨는 화면 ----------
// define(id, { close, key }) 로 닫는 법과 전용 키를 등록해 두면 Esc·숫자 키를 맨 위 화면이 받는다.
export function createOverlays({ onChange }) {
  const defs = {};
  const stack = []; // 열린 순서 (마지막이 맨 위)
  let byKeyboard = false;
  let opener = null; // 키보드로 열었을 때만 돌아갈 자리를 기억한다

  function refresh() {
    const top = stack[stack.length - 1];
    document.querySelectorAll('.hud').forEach((el) => { el.inert = stack.length > 0; });
    stack.forEach((id, i) => { const el = $(id); el.inert = id !== top; el.style.zIndex = 40 + i; });
  }
  function focusPanel(id) {
    const panel = $(id).querySelector('.block-panel');
    if (panel) panel.focus({ preventScroll: true });
  }
  function show(id) {
    const el = $(id);
    if (!stack.length) opener = byKeyboard && document.activeElement !== document.body ? document.activeElement : null;
    const at = stack.indexOf(id);
    if (at >= 0) stack.splice(at, 1);
    stack.push(id);
    armed.delete(el);
    el.classList.remove('hidden');
    const panel = el.querySelector('.block-panel');
    if (panel) panel.scrollTop = 0;
    refresh();
    focusPanel(id);
    onChange(id, true);
  }
  function hide(id) {
    const at = stack.indexOf(id);
    $(id).classList.add('hidden');
    if (at < 0) return;
    stack.splice(at, 1);
    $(id).inert = false;
    refresh();
    if (stack.length) focusPanel(stack[stack.length - 1]);
    else if (opener && opener.isConnected && opener.offsetParent) opener.focus({ preventScroll: true });
    else if (document.activeElement) document.activeElement.blur();
    onChange(id, false);
  }

  // 화면을 여는 손가락이 떨어질 때 생기는 '유령 클릭'이 막 나타난 버튼을 누르지 않게 한다.
  // 화면 안에서 새로 누르기 시작한 뒤의 클릭만 받는다 (키보드·코드 클릭은 detail이 0).
  const armed = new WeakSet();
  document.querySelectorAll('.overlay').forEach((el) => {
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    const panel = el.querySelector('.block-panel');
    if (panel) {
      panel.tabIndex = -1;
      const by = panel.getAttribute('aria-labelledby');
      if (by) el.setAttribute('aria-labelledby', by);
      else el.setAttribute('aria-label', panel.getAttribute('aria-label') || '');
    }
    el.addEventListener('pointerdown', () => armed.add(el), true);
    el.addEventListener('click', (e) => {
      if (!armed.has(el) && e.detail !== 0) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  });
  addEventListener('pointerdown', () => { byKeyboard = false; }, true);
  addEventListener('keydown', (e) => {
    byKeyboard = true;
    const top = stack[stack.length - 1];
    if (!top || e.ctrlKey || e.metaKey || e.altKey) return;
    // 누르고 있는 Enter가 보기를 고른 뒤 해설까지 닫아 버리지 않게 한다
    if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); return; }
    if (e.repeat || (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.code !== 'Escape')) return;
    const def = defs[top] || {};
    if (e.code === 'Escape') {
      if (def.close) { e.preventDefault(); e.stopPropagation(); def.close(); }
      return;
    }
    if (def.key && def.key(e)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  // 마우스·터치로 누른 HUD 버튼에는 초점을 남기지 않는다 (게임 중 Enter가 그 버튼을 다시 누르는 일 방지)
  document.addEventListener('click', (e) => {
    const b = e.detail > 0 && e.target.closest && e.target.closest('.hud button');
    if (b) b.blur();
  });

  return {
    define(id, def) { defs[id] = def; },
    show, hide,
    isOpen: (id) => stack.includes(id),
    any: () => stack.length > 0,
  };
}

// ---------- 문제 화면의 답 고르기 ----------
// 문제를 여는 손가락의 두 번째 탭이 읽기도 전에 답이 되지 않게, 화면이 뜨고 잠깐은 답을 받지 않는다.
export const ANSWER_GUARD_MS = 500;
// 답을 고르는 키: 숫자 1~4, O/X 문제는 O·X도. 걷는 키(A·D)는 답이 되지 않는다. 답이 아니면 -1
export function answerKeyIndex(code, { choices, ox }) {
  const digit = /^(?:Digit|Numpad)([1-4])$/.exec(code);
  const i = digit ? Number(digit[1]) - 1 : ox ? ['KeyO', 'KeyX'].indexOf(code) : -1;
  return i < choices ? i : -1;
}

// ---------- 도구 칸 그림: 16×16 칸에 네모를 쌓아 그린다 (게임 안 블록과 같은 색) ----------
const C = {
  milk: '#fffaf0', ivory: '#ffefcf', stone: '#bdb39e', shade: '#88756d', red: '#c64937', brick: '#9f4030',
  gold: '#ffcf59', amber: '#f6ac3e', ember: '#ea6a2a', oak: '#be7747', wood: '#905434', umber: '#593531',
  slate: '#345068', ink: '#20344c', glass: '#83d3d9', mint: '#52b799', lime: '#9abc45', pink: '#f497a8',
};
const LINE = '#1d1a16';
// 네모 [x, y, 너비, 높이, 색]을 겹쳐 그린다. 먼저 한 칸 넓힌 먹색을 깔아 어떤 배경에서도 모양이 또렷하다
export function pixelSvg(rects, { box = '0 0 16 16', cls = '' } = {}) {
  const d = ([x, y, w, h], o = 0) => `M${x - o} ${y - o}h${w + o * 2}v${h + o * 2}h${-w - o * 2}z`;
  return `<svg${cls && ` class="${cls}"`} viewBox="${box}" shape-rendering="crispEdges" aria-hidden="true" focusable="false">`
    + `<path fill="${LINE}" d="${rects.map((r) => d(r, 1)).join('')}"/>`
    + rects.map((r) => `<path fill="${C[r[4]] || r[4]}" d="${d(r)}"/>`).join('') + '</svg>';
}
const cube = (top, front, deco) => [[2, 2, 12, 3, top], [2, 5, 12, 9, front], ...deco];
const gem = (rock, color, light, shape) => cube(rock, C.shade, [...shape.map((r) => [...r, color]), [7, 7, 1, 2, light]]);
// 장식 블록은 색만이 아니라 앞면 무늬도 저마다 다르다
const DECOR_ART = {
  sand: cube('#f4d79a', '#e9c27a', [[4, 7, 2, 1, C.oak], [9, 6, 2, 1, C.oak], [6, 10, 2, 1, C.oak], [11, 11, 2, 1, C.oak], [3, 12, 2, 1, C.oak]]),
  snow: cube('#ffffff', '#b9d6ea', [[2, 5, 12, 2, '#ffffff'], [3, 7, 3, 2, '#ffffff'], [9, 7, 2, 3, '#ffffff'], [12, 7, 2, 1, '#ffffff']]),
  ice: cube('#d6f5fa', '#86d3e4', [[4, 7, 2, 2, C.milk], [6, 9, 2, 2, C.milk], [8, 11, 2, 2, C.milk], [10, 6, 2, 1, C.milk]]),
  glass: cube(C.milk, C.milk, [[4, 7, 3, 2, '#5fa6c4'], [9, 7, 3, 2, '#5fa6c4'], [4, 11, 3, 2, '#5fa6c4'], [9, 11, 3, 2, '#5fa6c4']]),
  gold: cube('#ffe9a0', '#f8c446', [[4, 7, 8, 1, C.milk], [4, 10, 8, 1, '#c98a1e'], [2, 13, 12, 1, '#c98a1e']]),
  tramp: cube(C.pink, C.slate, [[4, 7, 8, 1, C.stone], [6, 9, 4, 1, C.stone], [4, 11, 8, 1, C.stone]]),
  fan: cube(C.glass, C.stone, [[7, 6, 2, 7, C.slate], [4, 9, 8, 1, C.slate], [9, 6, 2, 2, C.slate], [5, 11, 2, 2, C.slate]]),
  diamond: gem('#9aa7b0', '#57e0dd', C.milk, [[7, 6, 2, 7], [6, 7, 4, 5], [5, 8, 6, 3]]),
  emerald: gem('#9aa7a0', '#35c97a', C.milk, [[6, 6, 4, 7]]),
  ruby: gem('#a08e90', '#e23a52', C.milk, [[6, 7, 5, 5], [5, 8, 7, 3]]),
  amethyst: gem('#928aa6', '#b070ea', C.milk, [[4, 9, 2, 4], [7, 6, 2, 7], [10, 8, 2, 5]]),
};
// 총은 단계마다 부품이 늘어난다: 2 아랫총열 · 3 조준경 · 4 개머리판 · 5 넓은 불꽃 총구
function gunArt(level, golden) {
  const body = golden ? 'gold' : 'amber', trim = golden ? 'milk' : 'gold';
  return [
    [4, 9, 3, 5, 'wood'], [7, 9, 3, 2, 'slate'],
    ...(level >= 4 ? [[1, 5, 2, 5, 'wood']] : []),
    [2, 5, 9, 4, body], [3, 5, 7, 1, trim], [4, 7, 3, 1, 'ember'],
    [11, 6, 2, 2, 'slate'],
    ...(level >= 2 ? [[9, 9, 4, 1, 'stone']] : []),
    ...(level >= 3 ? [[5, 2, 4, 2, 'slate'], [8, 2, 1, 2, 'glass']] : []),
    ...(level >= 5 ? [[13, 4, 2, 6, golden ? 'milk' : 'ember'], [13, 6, 2, 2, 'gold']] : [[13, 5, 2, 4, golden ? 'milk' : 'red']]),
    ...(golden ? [[12, 1, 1, 3, 'milk'], [11, 2, 3, 1, 'milk']] : []), // 반짝 별: 황금 총알은 색만으로 알리지 않는다
  ];
}
const ART = {
  pickaxe: () => [
    [2, 12, 2, 2, 'wood'], [4, 10, 2, 2, 'oak'], [6, 8, 2, 2, 'wood'], [8, 6, 2, 2, 'oak'],
    [4, 2, 5, 2, 'stone'], [8, 3, 4, 3, 'stone'], [11, 5, 2, 3, 'stone'], [12, 7, 2, 5, 'stone'],
    [5, 2, 4, 1, 'milk'], [10, 3, 2, 1, 'milk'], [4, 3, 2, 1, 'shade'], [12, 10, 1, 2, 'shade'],
  ],
  block: () => cube('#e2aa72', '#c98a52', [[2, 7, 12, 1, 'wood'], [2, 10, 12, 1, 'wood'], [6, 5, 1, 2, 'wood'], [10, 8, 1, 2, 'wood'], [5, 11, 1, 3, 'wood']]),
  decor: ({ type }) => DECOR_ART[type] || cube(C.ivory, C.stone, [[2, 5, 6, 5, C.pink], [8, 5, 6, 5, C.gold], [2, 10, 6, 4, C.glass], [8, 10, 6, 4, C.lime]]),
  gun: ({ level, golden }) => gunArt(level, golden),
  bomb: () => [
    [4, 6, 8, 8, 'slate'], [3, 7, 10, 6, 'slate'], [5, 7, 3, 1, 'glass'], [4, 8, 2, 2, 'glass'], [10, 11, 2, 2, 'ink'], [6, 13, 5, 1, 'ink'],
    [7, 4, 3, 2, 'stone'], [9, 2, 1, 2, 'oak'], [10, 1, 1, 2, 'oak'], [11, 1, 3, 3, 'ember'], [12, 2, 1, 1, 'milk'],
  ],
  firework: () => [
    [7, 11, 1, 4, 'wood'], [5, 5, 5, 6, 'red'], [5, 7, 5, 2, 'ivory'], [6, 3, 3, 2, 'gold'], [7, 2, 1, 1, 'gold'],
    [12, 2, 1, 3, 'gold'], [11, 3, 3, 1, 'gold'], [2, 6, 1, 3, 'glass'], [1, 7, 3, 1, 'glass'], [12, 10, 1, 3, 'pink'], [11, 11, 3, 1, 'pink'],
  ],
};
const iconCache = new Map();
// state: { level: 총 단계, golden: 황금 총알, type: 장식 블록 종류 }
export function slotIcon(id, { level = 1, golden = false, type = null } = {}) {
  const key = [id, id === 'gun' && level, id === 'gun' && golden, id === 'decor' && type].join();
  if (!iconCache.has(key)) iconCache.set(key, pixelSvg(ART[id]({ level, golden, type })));
  return iconCache.get(key);
}
const LOW_AMMO = 5;
// 도구 칸 하나의 내용. 그림·개수·단계·상태가 그대로면 아무것도 건드리지 않는다 (탄약이 찰 때마다 부른다)
export function paintSlot(el, i, { id, name, count = null, selected = false, level = 0, golden = false, type = null }) {
  const low = id === 'gun' && count > 0 && count <= LOW_AMMO;
  const sig = [id, count, selected, level, golden, type].join();
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  el.classList.toggle('sel', selected);
  el.classList.toggle('golden', golden);
  el.classList.toggle('low', low);
  el.classList.toggle('empty', count === 0);
  el.setAttribute('aria-pressed', String(selected));
  el.setAttribute('aria-label', [
    name + (level ? ` ${level}단계,` : '') + (count === null ? '' : ` ${count}개`),
    golden && '황금 총알', low && '거의 다 썼어요',
  ].filter(Boolean).join(', '));
  el.innerHTML = `<span class="ic">${slotIcon(id, { level, golden, type })}</span><span class="key only-key">${i + 1}</span>`
    + (level ? `<span class="pips">${[1, 2, 3, 4, 5].map((n) => `<i${n <= level ? ' class="on"' : ''}></i>`).join('')}</span>` : '')
    + `<span class="cnt">${count === null ? '' : count > 999 ? '999+' : count}</span>`;
}

// ---------- 토스트 ----------
// 한 번에 두 개까지. 자리가 없으면 덜 중요한 것부터, 같으면 오래된 것부터 비운다. 같은 key는 바꿔 쓴다.
export function createToasts(el) {
  const live = [];
  function drop(t) {
    const i = live.indexOf(t);
    if (i >= 0) live.splice(i, 1);
    clearTimeout(t.timer);
    t.node.remove();
  }
  return function toast(msg, ms = 2400, { key = null, quest = false } = {}) {
    const same = live.find((t) => (key && t.key === key) || t.msg === msg);
    if (same) drop(same);
    while (live.length >= 2) {
      const low = live.find((t) => !t.quest);
      if (!low && !quest) return; // 퀘스트 알림 두 개가 떠 있으면 잔소식은 건너뛴다
      drop(low || live[0]);
    }
    const node = document.createElement('div');
    node.className = 'chip' + (quest ? ' quest' : '');
    node.textContent = msg;
    el.appendChild(node);
    const t = { msg, key, quest, node, timer: 0 };
    t.timer = setTimeout(() => drop(t), ms);
    live.push(t);
  };
}

// ---------- 타이머 칩 (달리기·황금 총알·코인 2배·처음 자리로) ----------
export function createTimers(el) {
  const nodes = {};
  return function setTimer(key, text) {
    if (!text) { if (nodes[key]) { nodes[key].remove(); delete nodes[key]; } return; }
    if (!nodes[key]) {
      nodes[key] = document.createElement('div');
      nodes[key].className = 'chip';
      nodes[key].dataset.timer = key;
      el.appendChild(nodes[key]);
    }
    if (nodes[key].textContent !== text) nodes[key].textContent = text;
  };
}

// ---------- 알림 카드 (버튼이 있는 안내) ----------
export function createNotice({ box, text, btns, close }) {
  let current = null; // {key, onClose}
  function hide(key) {
    if (!current || (key && current.key !== key)) return;
    current = null;
    box.classList.add('hidden');
  }
  close.addEventListener('click', () => { const c = current; hide(); if (c && c.onClose) c.onClose(); });
  return {
    show(key, msg, buttons, onClose) {
      current = { key, onClose };
      text.textContent = msg;
      btns.innerHTML = '';
      for (const b of buttons) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'btn small' + (b.main ? ' gold' : '');
        el.textContent = b.label;
        el.addEventListener('click', b.run);
        btns.appendChild(el);
      }
      box.classList.remove('hidden');
    },
    hide,
    isOpen: (key) => Boolean(current && current.key === key),
  };
}

// ---------- 연결 상태 칩 ----------
export function createNetChip(el) {
  let hideT = null, seenConnected = false, last = '';
  const TEXT = {
    connecting: ['🌐 우리 반에 연결하는 중이에요…', true, 0],
    reconnecting: ['🌐 다시 연결하는 중이에요. 계속 놀아도 괜찮아요', true, 0],
    connected: ['🌐 우리 반과 연결됐어요', false, 2200],
    offline: ['🌐 연결이 끊겨 혼자 놀고 있어요', true, 0],
    solo: ['🌱 혼자 체험하고 있어요', false, 3000],
  };
  return function setStatus(status) {
    if (status === last) return;
    if (status === 'connecting' && seenConnected) status = 'reconnecting';
    last = status;
    if (status === 'connected') seenConnected = true;
    const t = TEXT[status];
    clearTimeout(hideT);
    el.classList.toggle('hidden', !t);
    if (!t) return;
    el.textContent = t[0];
    el.classList.toggle('warn', t[1]);
    if (t[2]) hideT = setTimeout(() => el.classList.add('hidden'), t[2]);
  };
}

// ---------- 목표 칩 ----------
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 21 21 12 16.5 3 21Z" fill="#ffcf3f"/></svg>';
export function createObjective({ btn, arrow, main, sub }) {
  let icon = null, shown = '';
  return function render({ bearing = null, emoji = '', title, detail = '', label = '' }) {
    const kind = bearing === null ? emoji : 'arrow';
    if (kind !== icon) { icon = kind; arrow.innerHTML = bearing === null ? emoji : ARROW; }
    const svg = bearing === null ? null : arrow.firstChild;
    if (svg) svg.style.transform = `rotate(${bearing.toFixed(2)}rad)`;
    const sig = title + '|' + detail + '|' + label;
    if (sig === shown) return;
    shown = sig;
    main.textContent = title;
    sub.textContent = detail;
    sub.style.display = detail ? '' : 'none';
    btn.setAttribute('aria-label', [title, detail, label].filter(Boolean).join('. '));
    btn.title = label;
  };
}

// ---------- 첫 안내: 한 줄씩 보여주고, 직접 해 보면 다음으로 넘어간다 ----------
export function createHints({ box, text, skip, onDone, nudge }) {
  let list = [], at = -1;
  function render() {
    const h = list[at];
    box.classList.toggle('hidden', !h);
    if (h) text.textContent = typeof h.text === 'function' ? h.text() : h.text;
    nudge(h ? h.key : null);
  }
  function finish() { list = []; at = -1; render(); onDone(); }
  skip.addEventListener('click', finish);
  return {
    start(items) { list = items; at = 0; render(); },
    // 순서보다 먼저 해 버린 것도 한 것으로 친다
    did(key) {
      const h = list.find((x) => x.key === key);
      if (at < 0 || !h || h.done) return;
      h.done = true;
      while (at < list.length && list[at].done) at += 1;
      if (at >= list.length) finish(); else render();
    },
    active: () => at >= 0,
    refresh: render,
  };
}
