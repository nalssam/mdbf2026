// 전투 화면 표시·도구 칸·효과음 검증 — 요소를 돌려 쓰고, 끝나면 사라지고, 소리는 음소거와 첫 손길을 지킨다
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { slotIcon, paintSlot } from '../public/js/game/hud.js';
import { createCombatHud, numberPaths } from '../public/js/game/combat-hud.js';

const read = (path) => readFileSync(new URL('../public/' + path, import.meta.url), 'utf8');

// 필요한 만큼만 흉내 낸 화면 요소
function fakeDom() {
  const anims = [];
  class El {
    constructor() {
      this.kids = []; this.style = {}; this.dataset = {}; this.attrs = {}; this.className = ''; this.writes = 0;
      const set = new Set();
      this.classList = { toggle: (c, on) => { if (on) set.add(c); else set.delete(c); }, contains: (c) => set.has(c) };
    }
    set innerHTML(v) { this.html = v; this.writes += 1; this.kids = []; }
    get children() { while (this.kids.length < 3) this.kids.push(new El()); return this.kids; }
    get firstChild() { return this.children[0]; }
    appendChild(e) { (this.added ||= []).push(e); return e; }
    setAttribute(k, v) { this.attrs[k] = v; }
    querySelector() { return (this.cross ||= new El()); }
    querySelectorAll() { return (this.arms ||= Array.from({ length: 8 }, () => new El())); }
    animate(frames, opts) {
      const a = { frames, opts, playState: 'running', cancel() { this.playState = 'idle'; } };
      anims.push(a);
      return a;
    }
  }
  const stack = { offsetTop: 8, offsetHeight: 0 }; // 위쪽 알림 띠
  globalThis.document = { createElement: () => new El(), getElementById: () => stack };
  globalThis.innerWidth = 844; globalThis.innerHeight = 390;
  globalThis.addEventListener = () => {};
  const root = new El();
  return { El, root, anims, stack, hud: createCombatHud(root) };
}
const at = (el) => /translate\((-?\d+)px, (-?\d+)px\) rotate\((-?[\d.]+)rad\)/.exec(el.style.transform).slice(1).map(Number);

test('숫자 글자: 가운데에 맞고 위아래 색이 나뉜다', () => {
  const p = numberPaths('24');
  assert.ok(p.line && p.top && p.bottom);
  const xs = [...(p.top + p.bottom).matchAll(/M(-?[\d.]+) /g)].map((m) => Number(m[1]));
  assert.equal(Math.min(...xs) + Math.max(...xs) + 1, 0);
  assert.equal(numberPaths('?').line, '', '없는 글자는 그리지 않는다');
});

test('전투 표시는 요소를 새로 만들지 않고 돌려 쓰며 모두 끝이 있다', () => {
  const { root, anims, hud } = fakeDom();
  const made = root.added.length;
  for (let i = 0; i < 60; i++) hud.hit({ x: 100 + i, y: 200, amount: 24, kill: i % 5 === 0, points: i % 5 ? 0 : 70 });
  hud.hurt({ bearing: 1 }); hud.hurt(); hud.pickup('탄약 +8', 'gun');
  assert.equal(root.added.length, made);
  for (const a of anims) {
    assert.ok(a.opts.duration > 0 && a.opts.duration <= 1500 && !a.opts.iterations && !a.opts.fill, '스스로 끝난다');
    assert.equal(a.frames.at(-1).opacity, 0);
    for (const f of a.frames) assert.ok(Object.keys(f).every((k) => ['visibility', 'transform', 'opacity', 'offset', 'easing'].includes(k)));
  }
  hud.clear();
  assert.ok(anims.every((a) => a.playState === 'idle'));
});

test('명중 숫자는 화면 안에 머물고, 점수는 피해 숫자와 겹치지 않는다', () => {
  const { root, hud } = fakeDom();
  hud.hit({ x: 900, y: -50, amount: 160, kill: true, points: 70 });
  const [dmg, pts] = root.added.filter((e) => /cb-num (kill|points)/.test(e.className)).map(at);
  assert.ok(dmg[0] <= 844 - 48 && pts[1] >= 100);
  assert.ok(dmg[1] - pts[1] >= 40);
  const { anims, hud: h2 } = fakeDom();
  h2.hit({ x: NaN, y: 3, amount: 5 });
  assert.equal(anims.length, 0);
});

test('명중 점수: 알림 띠가 두 줄이라 위에 자리가 없으면 피해 숫자 옆에 뜬다', () => {
  for (const x of [400, 840]) {
    const { root, hud, stack } = fakeDom(); stack.offsetHeight = 110;
    hud.hit({ x, y: 150, amount: 50, kill: true, points: 70 });
    const [dmg, pts] = root.added.filter((e) => /cb-num (kill|points)/.test(e.className)).map(at);
    assert.ok(pts[1] >= 118 && Math.abs(pts[0] - dmg[0]) >= 60 && pts[0] < 844 - 20, `${dmg} ${pts}`);
  }
});

test('다친 쪽: 오른쪽에서 물리면 오른쪽에, 이어서 물리면 같은 표시를 이어 간다', () => {
  const { root, anims, hud } = fakeDom();
  hud.hurt({ bearing: Math.PI / 2 });
  hud.hurt({ bearing: Math.PI / 2 + 0.1 });
  const used = root.added.filter((e) => e.className.includes('hurt') && e.style.transform);
  assert.equal(used.length, 1);
  const [x, y] = at(used[0]);
  assert.ok(x > 844 / 2 + 100 && Math.abs(y - 195) < 20);
  assert.equal(anims.at(-1).frames[0].opacity, 1, '다시 켜질 때 깜빡이지 않는다');
});

test('십자선: 같은 상태를 매 프레임 불러도 일이 없고, 움직임 줄이기에서는 벌어지지 않는다', () => {
  const { root, anims, hud } = fakeDom();
  hud.crosshair({ visible: true, onTarget: true });
  assert.equal(root.cross.style.display, 'block');
  assert.ok(root.cross.classList.contains('on'));
  root.cross.classList.toggle = () => assert.fail('바뀐 것이 없는데 고쳤다');
  for (let i = 0; i < 100; i++) hud.crosshair({ onTarget: true });
  hud.crosshair({ spread: 1 });
  assert.equal(anims.length, 8);
  hud.setCalm(true);
  hud.crosshair({ spread: 1 });
  assert.equal(anims.length, 8);
});

test('십자선: 겨눔 표시는 총알이 날아갈 좀비 위로 옮겨 간다', () => {
  const { root, hud } = fakeDom(), style = {};
  hud.crosshair({ visible: true });
  root.cross.style.setProperty = (k, v) => { style[k] = v; };
  hud.crosshair({ onTarget: { x: 300, y: 260 } });
  assert.ok(root.cross.classList.contains('on'));
  assert.equal(style['--at'], '-122px, 65px');
  hud.crosshair({ onTarget: null });
  assert.ok(!root.cross.classList.contains('on'));
});

test('십자선: 버튼으로 쏠 총알이 실제로 닿을 곳에 그린다', () => {
  const { root, hud } = fakeDom(), style = {};
  hud.crosshair({ visible: true });
  root.cross.style.setProperty = (k, v) => { style[k] = v; };
  hud.crosshair({ at: { x: 450, y: 200 }, onTarget: null });
  assert.equal(style['--spot'], '28px, 5px');
  assert.ok(!root.cross.classList.contains('on'));
});

test('숫자: 물리친 뒤 따로 오는 점수도 피해 숫자와 겹치지 않는다', () => {
  for (const y of [30, 120, 200, 380]) {
    const { root, hud } = fakeDom();
    hud.hit({ x: 400, y, amount: 50, kill: true });
    hud.hit({ x: 400, y, points: 120 });
    const [damage, points] = root.added.filter((el) => /cb-num (kill|points)/.test(el.className)).map((el) => at(el)[1]);
    assert.ok(damage - points >= 40, `y=${y}: ${damage}, ${points}`);
  }
});

test('도구 칸 그림: 총 단계·황금 총알·장식 종류마다 모양이 다르다', () => {
  const shape = (svg) => svg.replace(/fill="[^"]*"/g, '');
  const guns = [1, 2, 3, 4, 5].map((level) => slotIcon('gun', { level }));
  assert.equal(new Set(guns).size, 5);
  assert.notEqual(shape(guns[0]), shape(slotIcon('gun', { level: 1, golden: true })));
  const decor = [null, 'sand', 'snow', 'ice', 'glass', 'gold', 'tramp', 'fan', 'diamond', 'emerald', 'ruby', 'amethyst'].map((type) => shape(slotIcon('decor', { type })));
  assert.equal(new Set(decor).size, decor.length, '색을 빼도 구별된다');
  for (const id of ['pickaxe', 'block', 'bomb', 'firework']) assert.match(slotIcon(id), /^<svg[^>]*aria-hidden="true"/);
});

test('도구 칸: 상태를 글로도 알리고, 바뀐 것이 없으면 다시 그리지 않는다', () => {
  const { El } = fakeDom();
  const el = new El(), gun = { id: 'gun', name: '불꽃총', count: 5, selected: true, level: 3, golden: true };
  paintSlot(el, 3, gun);
  assert.equal(el.attrs['aria-label'], '불꽃총 3단계, 5개, 황금 총알, 거의 다 썼어요');
  assert.equal(el.attrs['aria-pressed'], 'true');
  for (const c of ['sel', 'golden', 'low']) assert.ok(el.classList.contains(c), c);
  assert.equal(el.html.match(/<i class="on">/g).length, 3);
  assert.match(el.html, /only-key">4</);
  paintSlot(el, 3, gun);
  assert.equal(el.writes, 1);
  paintSlot(el, 3, { ...gun, count: 0 });
  assert.ok(el.classList.contains('empty') && !el.classList.contains('low'));
  assert.doesNotMatch(el.html, /\p{Extended_Pictographic}/u);
});

// ---------- 효과음 ----------
function loadTheme({ sound = true } = {}) {
  const log = { ctx: 0, sources: 0, buffers: 0, faded: 0, outs: [] };
  const listeners = {}, clock = { t: 0, ms: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(v) { assert.ok(v > 0, '지수 곡선은 0으로 갈 수 없다'); }, setTargetAtTime(v) { if (v === 0) log.faded += 1; }, cancelScheduledValues() {} });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), connect(n) { return n; }, disconnect() {}, start() { log.sources += 1; }, stop() {} });
  class AudioContext {
    constructor() { log.ctx += 1; this.state = 'running'; this.sampleRate = 8000; this.destination = {}; }
    get currentTime() { return clock.t; }
    resume() { return Promise.resolve(); }
    createGain() { const n = node(); log.outs.push(n); return n; }
    createOscillator() { return node(); }
    createBiquadFilter() { return node(); }
    createBufferSource() { return node(); }
    createWaveShaper() { return node(); }
    createBuffer(_, n) { log.buffers += 1; return { getChannelData: () => new Float32Array(n) }; }
  }
  const store = { bq_settings: JSON.stringify({ sound }) };
  const el = () => ({ classList: { toggle() {} }, appendChild() {}, style: {} });
  const win = {
    AudioContext, CustomEvent: class {}, dispatchEvent() {}, performance: { now: () => clock.ms }, setTimeout() {}, clearTimeout() {},
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
    document: { documentElement: el(), head: el(), createElement: el, body: el() },
  };
  win.window = win;
  vm.runInNewContext(read('js/theme.js'), win);
  const touch = () => listeners.pointerdown.forEach((fn) => fn({}));
  const live = () => log.sources;
  return { BQ: win.BQ, log, clock, touch, live };
}
const NEW_NAMES = ['shoot1', 'shoot2', 'shoot3', 'shoot4', 'shoot5', 'shootGold', 'hit', 'kill', 'impact', 'boom', 'boomFar', 'fuse', 'swing', 'dig', 'land', 'jet', 'pickupTool', 'gunUp', 'hurt'];
const OLD_NAMES = ['correct', 'wrong', 'click', 'levelup', 'start', 'break', 'place', 'explosion', 'shoot', 'pickup', 'bounce', 'teleport', 'coin', 'firework', 'splash', 'jet', 'crown', 'chicken', 'pig', 'reward'];

test('효과음: 첫 손길 전에는 오디오를 만들지 않고, 소리를 끄면 울리지 않는다', () => {
  const a = loadTheme();
  a.BQ.sound('shoot1');
  assert.equal(a.log.ctx, 0);
  a.touch();
  a.BQ.sound('shoot1');
  assert.ok(a.live() > 0);
  const muted = loadTheme({ sound: false });
  muted.touch();
  muted.BQ.sound('boom');
  assert.equal(muted.live(), 0);
});

test('효과음: 새 이름과 예전 이름이 모두 울리고 잡음은 하나만 만든다', () => {
  const a = loadTheme();
  a.touch();
  for (const name of [...NEW_NAMES, ...OLD_NAMES]) {
    const before = a.live();
    a.BQ.sound(name);
    assert.ok(a.live() > before, name);
    a.clock.t += 3;
  }
  assert.equal(a.log.buffers, 1);
  const before = a.live();
  a.BQ.sound('없는소리'); a.BQ.sound('boom', { volume: 0 });
  assert.equal(a.live(), before);
});

test('효과음: 한꺼번에 몰리면 같은 소리는 합치고, 많이 울릴수록 하나하나는 작아진다', () => {
  const a = loadTheme();
  a.touch();
  a.BQ.sound('boom');
  const one = a.live();
  for (let i = 0; i < 20; i++) a.BQ.sound('boom');
  assert.equal(a.live(), one, '같은 순간의 연쇄 폭발은 한 번만');
  // 소리 하나의 크기 = 처음에 정해지는 gain 값 (층마다 있는 gain은 0에서 시작한다)
  const loudness = () => a.log.outs.map((n) => n.gain.value).filter((v) => v > 0).at(-1);
  a.clock.t = 5;
  a.BQ.sound('impact');
  const alone = loudness();
  a.clock.t = 10;
  for (const name of NEW_NAMES.slice(0, 8)) a.BQ.sound(name);
  a.BQ.sound('impact');
  a.clock.t += 0.04;
  a.BQ.sound('impact');
  assert.ok(loudness() < alone * 0.7);
  // 열두 개를 넘으면 가장 작게 남은 것을 줄여 끈다
  a.clock.t = 20;
  a.log.faded = 0;
  for (const name of NEW_NAMES.slice(0, 14)) a.BQ.sound(name);
  assert.equal(a.log.faded, 2);
  // 가득 찼을 때 아주 먼 소리는 건너뛴다
  const before = a.live();
  a.BQ.sound('coin', { volume: 0.01 });
  assert.equal(a.live(), before);
});

test('효과음: 멀리서 난 작은 총소리가 바로 뒤에 난 내 총소리를 막지 않는다', () => {
  const a = loadTheme();
  a.touch();
  a.BQ.sound('shoot1', { volume: 0.07 });
  const far = a.live();
  a.clock.t += 0.01;
  a.BQ.sound('shoot1');
  const mine = a.live();
  assert.ok(mine > far);
  assert.equal(a.log.faded, 1, '작은 소리는 자리를 내준다');
  a.BQ.sound('shoot1', { volume: 0.5 });
  assert.equal(a.live(), mine, '더 작은 소리는 합친다');
});

test('화면 파일: 전투 표시는 누름을 막지 않고 HUD 아래에 있다', () => {
  const html = read('world.html');
  assert.match(html, /<div id="combat-hud" aria-hidden="true"><div id="crosshair"><\/div><\/div>/);
  assert.match(html, /#combat-hud \{[^}]*z-index: 9;[^}]*pointer-events: none/);
  assert.doesNotMatch(html, /radial-gradient\(transparent 45%, rgba\(200,0,0/, '화면 전체를 붉게 번쩍이지 않는다');
});
