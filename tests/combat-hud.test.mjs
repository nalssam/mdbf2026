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
    get children() { while (this.kids.length < 5) this.kids.push(new El()); return this.kids; }
    get firstChild() { return this.children[0]; }
    appendChild(e) { (this.added ||= []).push(e); return e; }
    getBoundingClientRect() { const { top = 0, bottom = 0, left = 0, right = 0 } = this; return { top, bottom, left, right, height: bottom - top }; }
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
  const byId = { 'hud-stack': stack };
  for (const [id, top, left] of [['btn-roll', 222, 684], ['btn-dash', 220, 762], ['joy', 266, 18]]) { byId[id] = new El(); Object.assign(byId[id], { top, left }); }
  globalThis.document = { createElement: () => new El(), getElementById: (id) => (byId[id] ||= new El()), querySelectorAll: () => [] };
  globalThis.innerWidth = 844; globalThis.innerHeight = 390;
  const resized = [];
  globalThis.addEventListener = (type, fn) => { if (type === 'resize') resized.push(fn); };
  const root = new El();
  return { El, root, anims, stack, byId, hud: createCombatHud(root), resize: () => resized.forEach((fn) => fn()) };
}
const xy = (el) => /translate\((-?\d+)px, (-?\d+)px\)/.exec(el.style.transform).slice(1).map(Number);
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

test('급소는 색만이 아니라 느낌표와 크기로도 알리고, 숫자는 피해가 클수록 크다', () => {
  const scale = (o) => {
    const { root, anims, hud } = fakeDom();
    hud.hit({ x: 400, y: 200, ...o });
    return { size: Number(/scale\(([\d.]+)\)$/.exec(anims.at(-1).frames.at(-1).transform)[1]), cls: root.added.filter((e) => /cb-num (crit|kill)/.test(e.className)).map((e) => e.className) };
  };
  const small = scale({ amount: 12 }), large = scale({ amount: 160 }), crit = scale({ amount: 12, crit: true });
  assert.ok(small.size < large.size && small.size < crit.size && scale({ amount: 9999, crit: true }).size <= 1.5);
  assert.deepEqual(crit.cls, ['cb cb-num crit']);
  assert.notEqual(numberPaths('18!').line, numberPaths('18').line);
});

test('겨눔 괄호: 새 표적에만 철컥 붙고, 같은 표적은 따라만 간다', () => {
  const { root, anims, hud } = fakeDom(), el = root.added.find((e) => e.id === 'lock');
  const z = { id: 7, x: 300, y: 180, w: 60, h: 90, name: '좀비', hp: 30, maxHp: 60 };
  hud.lock(z);
  assert.ok(el.classList.contains('on') && root.classList.contains('locked'));
  assert.equal(anims.length, 1);
  hud.lock({ ...z, x: 320, hp: 10 });
  assert.equal(anims.length, 1);
  assert.deepEqual(xy(el), [320, 180]);
  hud.lock({ ...z, id: 8 });
  assert.equal(anims.length, 2);
  hud.setCalm(true); hud.lock({ ...z, id: 9 });
  assert.equal(anims.length, 2, '움직임 줄이기에서는 바로 붙는다');
  hud.lock(null);
  assert.ok(!el.classList.contains('on') && !root.classList.contains('locked'));
  hud.lock({ ...z, x: NaN });
  assert.ok(!el.classList.contains('on'));
});

test('콤보: 두 번째부터 보이고 2.5초 안에 스스로 끝난다', () => {
  const { anims, hud } = fakeDom();
  hud.combo(1);
  assert.equal(anims.length, 0);
  hud.combo(2); hud.combo(3);
  assert.deepEqual(anims.map((a) => [a.opts.duration, a.playState]), [[2500, 'idle'], [2500, 'idle'], [2500, 'running'], [2500, 'running']]);
  hud.combo(0);
  assert.ok(anims.every((a) => a.playState === 'idle'));
});

test('기운: 모자라면 그늘만 지고, 지치면 두 버튼이 잠기며 글로도 알린다', () => {
  const { byId, hud } = fakeDom();
  for (const id of ['btn-roll', 'btn-dash']) { const shade = byId[id]; shade.querySelector = () => shade; }
  hud.stamina({ value: 17, max: 100 });
  const roll = byId['btn-roll'], dash = byId['btn-dash'];
  assert.equal(byId['st-text'].textContent, '⚡ 17');
  assert.equal(roll.attrs['aria-disabled'], 'false', '마지막 한 번은 나간다');
  hud.stamina({ value: 17, max: 100, canDash: false });
  assert.equal(dash.attrs['aria-disabled'], 'true');
  hud.stamina({ value: 0, max: 120, tired: true, state: 'none' });
  assert.ok(roll.classList.contains('off') && dash.classList.contains('off') && byId['st-bar'].classList.contains('tired'));
  assert.equal(byId['st-text'].textContent, '지쳤어요');
  hud.stamina({ value: 120, max: 120, state: 'roll' });
  assert.ok(roll.classList.contains('busy') && !dash.classList.contains('busy') && !roll.classList.contains('off'));
});

test('쿵쿵 대왕: 체력 띠는 있을 때만 보이고, 방향 표시는 화면 안에서 버튼을 비켜 간다', () => {
  const { root, byId, hud } = fakeDom(), bar = byId['boss-bar'], arrow = root.added.find((e) => e.id === 'boss-arrow');
  hud.boss({ name: '쿵쿵 대왕', hp: 450, maxHp: 900, dizzy: true });
  assert.ok(!bar.classList.contains('hidden') && bar.classList.contains('dizzy'));
  assert.equal(bar.attrs['aria-label'], '쿵쿵 대왕 체력 50%, 어질어질해요');
  for (let a = -3.1; a <= 3.1; a += 0.1) {
    hud.bossArrow(a);
    const [x, y] = xy(arrow);
    assert.ok(x >= 50 && x <= 844 - 50 && y >= 74 && y <= 390 - 90, `${a}: ${x}, ${y}`);
    if (Math.abs(x - 422) > 422 - 230) assert.ok(y <= (x < 422 ? 266 : 220) - 46, `버튼과 겹친다 ${a}: ${x}, ${y}`);
  }
  hud.boss(null);
  assert.ok(bar.classList.contains('hidden') && !arrow.classList.contains('on'));
});

test('쿵쿵 대왕: 소식이 떠 있으면 방향 표시가 그 아래로 비켜 준다', () => {
  const { root, hud, stack, resize } = fakeDom(), arrow = root.added.find((e) => e.id === 'boss-arrow');
  globalThis.innerHeight = 800; resize();
  hud.bossArrow(0);
  const before = xy(arrow)[1];
  stack.offsetHeight = 260; resize();
  hud.bossArrow(0);
  assert.ok(before < 308 && xy(arrow)[1] >= 8 + 260 + 48, `${before} → ${xy(arrow)[1]}`);
});

test('쿵쿵 대왕: 싸우는 동안의 도움말은 체력 띠의 이름 자리에 적힌다', () => {
  const { byId, hud } = fakeDom(), bar = byId['boss-bar'], name = () => bar.children[1].children[0].children[0].textContent;
  const info = { name: '쿵쿵 대왕', hp: 900, maxHp: 900 };
  hud.bossNote('👑 왕관이 약해요!'); hud.boss(info);
  assert.equal(name(), '👑 왕관이 약해요!');
  hud.boss({ ...info, dizzy: true });
  assert.match(name(), /지금 쏴요/, '쏠 때가 먼저다');
  hud.boss(info); hud.bossNote('');
  assert.equal(name(), '쿵쿵 대왕');
});

test('숫자: 같은 표적을 잇따라 맞히면 하나가 올라가고, 다른 표적의 숫자와는 떨어져 뜬다', (t) => {
  let now = 1000; t.mock.method(performance, 'now', () => now);
  const { root, hud } = fakeDom(), nums = () => root.added.filter((e) => /^cb cb-num/.test(e.className) && e.style.transform);
  for (let i = 0; i < 8; i++) { hud.hit({ x: 400, y: 200, amount: 20, id: 'boss' }); now += 120; }
  assert.equal(nums().length, 1, '여덟 번 맞혀도 숫자는 하나');
  for (let i = 0; i < 4; i++) { hud.hit({ x: 400, y: 200, amount: 20, id: 'boss' }); now += 120; }
  assert.equal(nums().length, 2, '오래 이어지면 새로 센다');
  hud.hit({ x: 400, y: 200, amount: 20, id: 7 });
  const spots = nums().map(at);
  assert.equal(spots.length, 3);
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) assert.ok(Math.abs(spots[a][0] - spots[b][0]) >= 24 || Math.abs(spots[a][1] - spots[b][1]) >= 22, spots.join(' / '));
  hud.hit({ x: 400, y: 200, amount: 50, id: 7, kill: true });
  assert.ok(nums().some((e) => /kill/.test(e.className)), '마지막 한 방은 따로 크게');
});

test('새 칭호: 레벨과 이번에 열린 총까지 한 번에 알리고, null이면 치운다', () => {
  const { byId, hud } = fakeDom(), box = byId['rank-banner'], sub = () => box.children[1].children[1].textContent;
  hud.rankUp({ level: 20, name: '숲의 전사', rank: 2, guns: '유탄포' });
  assert.ok(!box.classList.contains('hidden'));
  assert.equal(sub(), '레벨 20 · 새 기술: 공중 대시 · 새 총: 유탄포');
  hud.rankUp({ level: 30, name: '기사', rank: 3, guns: '' });
  assert.match(sub(), /레벨 30 · 모습이/);
  hud.rankUp(null);
  assert.ok(box.classList.contains('hidden'));
});

test('도구 칸 그림: 총 단계·황금 총알·장식 종류마다 모양이 다르다', () => {
  const shape = (svg) => svg.replace(/fill="[^"]*"/g, '');
  const guns = [1, 2, 3, 4, 5].map((level) => slotIcon('gun', { level }));
  assert.equal(new Set(guns).size, 5);
  assert.notEqual(shape(guns[0]), shape(slotIcon('gun', { level: 1, golden: true })));
  const decor = [null, 'sand', 'snow', 'ice', 'glass', 'gold', 'tramp', 'fan', 'diamond', 'emerald', 'ruby', 'amethyst'].map((type) => shape(slotIcon('decor', { type })));
  assert.equal(new Set(decor).size, decor.length, '색을 빼도 구별된다');
  const all = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((gun) => [1, 2, 3, 4, 5].map((level) => shape(slotIcon('gun', { gun, level }))));
  assert.equal(new Set(all).size, 40, '총 8종 5단계가 모두 다른 모양');
  assert.equal(new Set(Array.from({ length: 11 }, (_, level) => slotIcon('rank', { level }))).size, 11);
  for (const id of ['pickaxe', 'block', 'bomb', 'firework', 'roll', 'dash', 'boss']) assert.match(slotIcon(id), /^<svg[^>]*aria-hidden="true"/);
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

test('화면 파일: 새 버튼과 무기고가 있고, 왼손잡이에서 오른손 버튼이 모두 함께 옮겨 간다', () => {
  const html = read('world.html');
  for (const id of ['btn-roll', 'btn-dash', 'btn-act', 'btn-jump', 'fuel-bar']) assert.match(html, new RegExp(`id="${id}" class="hud[^"]* pad\\b`), id);
  assert.match(html, /html\.bq-left \.pad \{ right: auto; left:/);
  for (const id of ['armory-overlay', 'armory-list', 'armory-gun', 'armory-msg', 'armory-btns', 'armory-coins', 'armory-close', 'btn-armory', 'st-bar', 'st-fill', 'st-text', 'boss-bar', 'rank-banner', 'me-rank', 'solo-preview']) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.deepEqual([...html.slice(html.indexOf('id="preview-level"')).split('</select>')[0].matchAll(/value="(\d+)"/g)].map((m) => Number(m[1])), [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
});
