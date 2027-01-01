// BlockQuest 3D 월드 — 게임 진행 + 서버 연동 (엔진·컨트롤·퀴즈·멀티플레이를 잇는다)
// 부팅 순서: 로딩 화면 → 서버 상태 로드(맵·인벤토리·퀴즈) → 엔진 생성 → 소켓 연결
// 화면 요소(겹쳐 뜨는 창·토스트·타이머·목표 칩·첫 안내)는 hud.js, 채점 규칙은 bq-core.js가 맡는다.
import { createEngine, BLOCK_TYPES, HAT_DEFS, PET_DEFS } from './engine.js';
import { createControls } from './controls.js';
import { $, ANSWER_GUARD_MS, answerKeyIndex, createOverlays, createNews, createToasts, createTimers, createNotice, createNetChip, createObjective, createHints, createTips, slotIcon, paintSlot } from './hud.js';
import { createCombatHud } from './combat-hud.js';
import { createArmory } from './armory.js';
import { GUNS, gunOf, stepCost, cleanGuns, buyBlock, canUpgrade, lendGuns, nextGunOf } from './guns.js';
import { parseCombat, combatRecord } from './save.js';
import { RANKS, rankOf } from './growth.js';

const readStore = (key, dflt) => { try { return JSON.parse(localStorage.getItem(key)) || dflt; } catch { return dflt; } };
const writeStore = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장 공간이 없어도 놀이는 계속된다 */ } };

const session = readStore('bq_student', null);
if (!session) location.href = './';

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const hexColor = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0');
const STATIC = Boolean(window.BQ_DEMO);

// ---------- 상태 ----------
let me = { points: 0, battlePoints: 0, streak: 0 }; // 서버 응답 전에도 안전한 기본값
let quiz = null;          // 지금 진행 중인 퀴즈
let lastQuiz = null;      // 진행 중이거나 마지막으로 푼 퀴즈 (복습·결과용)
let myAnswers = {};       // {번호: {choiceIndex, correct, tries, repaired, answerIndex, explanation…}}
let myPending = {};       // {번호: {firstChoice, eliminated, hint}} 한 번 틀려 다시 고르는 중
let launchId = null;      // 같은 시작 알림이 여러 번 와도 한 번만 반응한다
let settings = { showRanking: false };
let solo = false;
let mapKey = 'classic';
let board = { rankings: [], classTotal: 0, classCorrect: 0 };
const inv = { blocks: 10, ammo: 25, bombs: 1, fireworks: 0 };
let inventory = { coins: 0, decors: {}, cosmetics: [], hat: null, pet: null }; // 서버 저장 인벤토리
let localCoins = 0;      // 월드에서 주운 코인 (이 기기에 저장)
let goldenUntil = 0;     // 코인 2배가 끝나는 시각
let courseStartAt = 0;   // 달리기 기록 시작 시각 (0이면 진행 중 아님)
let selectedSlot = 0;
let selectedDecor = null; // 장식 칸에서 고른 블록 종류
let stateLoaded = false;
let moveHeld = false;       // 지금 걷기 조작을 하고 있는지

// ---------- 전투(좀비/총/방어력) ----------
let arms = cleanGuns(null); // 가진 총 { owned: {총 번호: 단계}, now: 든 총 }
let lent = null;          // 성장 미리보기에서 빌려 쓰는 총 (저장하지 않는다)
let ammoPart = 0;         // 기관총처럼 탄약 하나로 여러 발 쏠 때 쓰다 남은 몫
let killCount = 0;
let coinsSpent = 0;       // 총을 사고 강화하는 데 쓴 코인 (표시값에서 뺀다)
let chests = { map: '', day: '', opened: [] }; // 오늘 이 맵에서 연 보물상자 — 새로고침해도 다시 차지 않는다
let oldCombatRecord = false; // 주운 코인을 저장하지 않던 예전 기록인지
const BOSS_COINS = 60, BOSS_FIREWORKS = 2, MAX_FIREWORKS = 9; // 폭죽은 9개까지만 모인다
const KILL_COINS = { 1: 10, 2: 7, 3: 5, 4: 3, 5: 2 }; // 강한 좀비일수록 많이
const combatKey = () => 'bq_combat_' + ((session && session.studentId) || 'me');
(function loadCombat() {
  const c = parseCombat(readStore(combatKey(), null), inv);
  ({ arms, killCount, coinsSpent, localCoins, chests } = c);
  oldCombatRecord = c.old;
  Object.assign(inv, c.inv);
})();
let persistT = null;
function persistCombat() {
  clearTimeout(persistT); persistT = null;
  writeStore(combatKey(), combatRecord({ arms, killCount, coinsSpent, localCoins, inv, chests }));
}
function persistSoon() { if (!persistT) persistT = setTimeout(persistCombat, 800); }
addEventListener('pagehide', () => { if (stateLoaded) persistCombat(); });
// 코인 = 서버 저장 코인 + 주운 코인 − 총에 쓴 코인
function coinBalance() { return Math.max(0, inventory.coins + localCoins - coinsSpent); }
function currentArmor() { return Math.min(24, (me && me.defense) || 0); }

// 부팅이 끝난 뒤 채워진다
let engine = null;
let controls = null;
let socket = null;

// ---------- 화면 요소 ----------
const calm = () => BQ.settings.get().reduceMotion;
const news = createNews({ onChange: (on) => $('hud-stack').classList.toggle('busy', on) }); // 지나가는 소식은 한 번에 하나만
const toast = createToasts($('toast'), news);
const setTimer = createTimers($('hud-timers'));
const notice = createNotice({ box: $('notice'), text: $('notice-text'), btns: $('notice-btns'), close: $('notice-close') });
const setNetChip = createNetChip($('net-status'));
const renderObjective = createObjective({ btn: $('objective'), arrow: $('obj-arrow'), main: $('obj-main'), sub: $('obj-sub') });
const FULL_SAFE_MS = 2500; // 문제를 닫은 뒤 주변을 살필 시간
let graceMs = 0;
const overlays = createOverlays({
  onChange(id, opened) {
    if (!opened && id === 'quiz-overlay') graceMs = FULL_SAFE_MS; // 가방·메뉴를 여닫아 무적이 되지는 않게 퀴즈에만 준다
    syncControlLock();
    tellLevel();
  },
});
// 창이 하나라도 열려 있으면 조작을 잠그고 좀비가 물지 못하게 한다
function syncControlLock() {
  if (!controls || !engine) return;
  const locked = overlays.any();
  controls.setEnabled(!locked);
  combat.hold(locked); // 창 뒤에서 전투 표시가 움직이지 않게
  news.hold(locked); // 소식은 창이 닫힌 뒤에 이어서 보여 준다
  showCrosshair();
  if (locked) {
    engine.setMove(0, 0);
    engine.clearJump();
    engine.setJumpHeld(false);
    engine.setSafe(true);
  } else {
    engine.setSafe(false, graceMs);
    graceMs = 0;
  }
}
// 되묻기 창
let askOk = null, askCancel = null;
function ask({ title, text, ok, onOk, cancel = null, onCancel = null }) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-ok').textContent = ok || '';
  $('confirm-ok').classList.toggle('hidden', !ok);
  $('confirm-cancel').textContent = cancel || '';
  $('confirm-cancel').classList.toggle('hidden', !cancel);
  askOk = onOk || null;
  askCancel = cancel ? (onCancel || (() => {})) : null;
  overlays.show('confirm-overlay');
}
$('confirm-ok').addEventListener('click', () => { const f = askOk; overlays.hide('confirm-overlay'); if (f) f(); });
function cancelAsk() { if (!askCancel) return; const f = askCancel; overlays.hide('confirm-overlay'); f(); }
$('confirm-cancel').addEventListener('click', cancelAsk);
overlays.define('confirm-overlay', { close: cancelAsk });

BQ.drawAvatar($('me-avatar'), session.avatar, 44);
$('me-name').textContent = session.name;

// ---------- 장식 블록 / 꾸미기 정보 ----------
const DECOR_TYPES = BQCore.DECOR_TYPES;
const DECOR_INFO = {
  sand: { emoji: '🏜️', label: '모래' },
  snow: { emoji: '⛄', label: '눈' },
  ice: { emoji: '🧊', label: '얼음' },
  glass: { emoji: '🪟', label: '유리' },
  gold: { emoji: '🪙', label: '황금' },
  tramp: { emoji: '🤸', label: '트램펄린' },
  fan: { emoji: '🌀', label: '바람개비' },
  diamond: { emoji: '💎', label: '다이아몬드' },
  emerald: { emoji: '🟩', label: '에메랄드' },
  ruby: { emoji: '🔴', label: '루비' },
  amethyst: { emoji: '🟪', label: '자수정' },
};
function cosmeticLabel(type) {
  // 'hat:cap' / 'pet:chick' 형식
  const [kind, key] = String(type || '').split(':');
  if (kind === 'hat' && HAT_DEFS[key]) return `🎩 ${HAT_DEFS[key].label}`;
  if (kind === 'pet' && PET_DEFS[key]) return `🐾 ${PET_DEFS[key].label}`;
  return '🎁 꾸미기';
}
function ownedDecorTypes() { return DECOR_TYPES.filter((t) => (inventory.decors[t] || 0) > 0); }
function takeInventory(raw) {
  if (raw) inventory = BQCore.ensureInventory({ inventory: raw });
  if (selectedDecor && !(inventory.decors[selectedDecor] > 0)) selectedDecor = ownedDecorTypes()[0] || null;
}

const combat = createCombatHud($('combat-hud')); // 십자선·명중 표시·숫자·다친 방향
combat.setCalm(calm());

// ---------- 핫바 / 도구 (6칸) ----------
const SLOTS = [
  { id: 'pickaxe', icon: '⛏️', name: '곡괭이', count: null },
  { id: 'block', icon: '🧱', name: '블록', count: () => inv.blocks },
  { id: 'decor', icon: '🎨', name: '장식 블록', count: () => (selectedDecor ? inventory.decors[selectedDecor] || 0 : 0) },
  { id: 'gun', icon: '🔫', get name() { return gunOf(guns().now).name; }, count: () => inv.ammo },
  { id: 'bomb', icon: '💣', name: '폭탄', count: () => inv.bombs },
  { id: 'firework', icon: '🎆', name: '축제 폭죽', about: '좀비를 멈추고 우리 편에게 힘을 줘요', count: () => inv.fireworks },
];
const GUN_SLOT = SLOTS.findIndex((s) => s.id === 'gun');
const guns = () => lent || arms;
const slotEls = SLOTS.map((s, i) => {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'slot';
  el.title = `${s.name} (${i + 1})`;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); selectSlot(i); });
  el.addEventListener('click', (e) => { if (e.detail === 0) selectSlot(i); });
  $('hotbar').appendChild(el);
  return el;
});
const isGolden = () => Boolean(engine) && engine.getBulletBoost() > 0;
// 칸마다 지금 모습: 장식 칸은 고른 블록, 총 칸은 든 총과 단계와 황금 총알
const slotLook = (s) => (s.id === 'gun' ? { gun: guns().now, level: guns().owned[guns().now], golden: isGolden() } : { type: s.id === 'decor' ? selectedDecor : null });
function renderHotbar() {
  SLOTS.forEach((s, i) => paintSlot(slotEls[i], i, { id: s.id, name: s.name, count: s.count ? s.count() : null, selected: i === selectedSlot, ...slotLook(s) }));
  const s = SLOTS[selectedSlot], btn = $('btn-act'), icon = slotIcon(s.id, slotLook(s));
  if (btn.dataset.icon !== icon) { btn.dataset.icon = icon; btn.innerHTML = icon; }
  btn.setAttribute('aria-label', `${s.name} 쓰기`);
  showCrosshair();
  holdTool();
}
function showCrosshair() { combat.crosshair({ visible: SLOTS[selectedSlot].id === 'gun' && !overlays.any(), level: guns().owned[guns().now], golden: isGolden() }); }
// 고른 도구를 캐릭터 손에 쥐여 준다. 다 쓴 물건은 빈손이 된다
function holdTool() {
  if (!engine) return;
  const s = SLOTS[selectedSlot], block = s.id === 'block' ? 'plank' : s.id === 'decor' ? selectedDecor : null;
  if (s.id !== 'gun' && s.count && s.count() <= 0) engine.setHeld(null);
  else if (block) engine.setHeld('block', { color: BLOCK_TYPES[block].color, top: BLOCK_TYPES[block].top });
  else engine.setHeld(s.id);
}
function cycleDecor() {
  const owned = ownedDecorTypes();
  if (!owned.length) { toast('🎨 아직 장식 블록이 없어요. 복습하면 모을 수 있어요', 1800, { key: 'tool' }); return; }
  selectedDecor = owned[(owned.indexOf(selectedDecor) + 1) % owned.length];
  renderHotbar();
  BQ.sound('click');
  toast(`${DECOR_INFO[selectedDecor].emoji} ${DECOR_INFO[selectedDecor].label} 블록`, 900, { key: 'tool' });
}
// 든 총이 바뀌었다 (무기고·총 바꾸기·미리보기)
function holdGun(show = false) {
  const { now, owned } = guns();
  engine.setGun(now, owned[now], { show });
  slotEls[GUN_SLOT].title = `${gunOf(now).name} (${GUN_SLOT + 1})`;
  renderHotbar();
}
// 가진 총을 차례로 바꿔 든다 (R 키, 또는 고른 총 칸을 한 번 더 누르기)
function nextGun() {
  if (SLOTS[selectedSlot].id !== 'gun') { selectSlot(GUN_SLOT); return; }
  const next = nextGunOf(guns());
  if (next === guns().now) { toast('🔫 메뉴의 무기고에서 새 총을 살 수 있어요', 1800, { key: 'tool' }); return; }
  guns().now = next;
  holdGun();
  persistSoon();
  BQ.sound('click');
  toast(`🔫 ${gunOf(next).name}`, 900, { key: 'tool' });
}
function selectSlot(i, quiet = false) {
  if (SLOTS[i].id === 'decor') {
    if (selectedSlot === i) { cycleDecor(); return; }
    if (!selectedDecor || !(inventory.decors[selectedDecor] > 0)) selectedDecor = ownedDecorTypes()[0] || null;
  }
  if (i === GUN_SLOT && selectedSlot === i && !quiet && nextGunOf(guns()) !== guns().now) { nextGun(); return; }
  selectedSlot = i;
  if (engine) engine.setAimMode(SLOTS[i].id === 'gun');
  renderHotbar();
  if (quiet) return;
  BQ.sound('click');
  const { icon, name, about } = SLOTS[i];
  toast(`${icon} ${name}` + (about ? ` — ${about}` : ''), about ? 2000 : 900, { key: 'tool' });
}
renderHotbar();

// ---------- 상태 띠 (레벨·점수·코인·체력·사냥 점수) ----------
let shownLevel = 0;
let preview = 0;   // 성장 미리보기로 고른 레벨 (혼자 체험에서만. 0이면 내 레벨)
let newsFrom = 0;  // 아직 알리지 않은 레벨 업이 시작된 레벨
const nowLevel = () => preview || BQ.level(me.points, me.battlePoints);
function storageFull() {
  toast('💾 이 기기에 저장할 자리가 없어요. 오늘은 이 창을 닫지 말고 선생님께 말해 주세요.', 8000, { key: 'storage', kind: 'class' });
}
function renderClassName({ className, teacherName }) {
  const teacher = teacherName && (/(선생님|쌤)$/.test(teacherName) ? teacherName : `${teacherName} 선생님`);
  $('me-class').textContent = [className, teacher].filter(Boolean).join(' · ');
}
function renderTop() {
  const lv = nowLevel();
  $('me-level').textContent = 'Lv.' + lv;
  $('me-rank').textContent = RANKS[rankOf(lv)].name;
  $('me-points').textContent = BQ.fmt(me.points);
  $('battle-count').textContent = '⚔️' + BQ.fmt(me.battlePoints);
  if (lv === shownLevel) return;
  const up = shownLevel > 0 && lv > shownLevel;
  if (up) newsFrom = newsFrom || shownLevel;
  const { rankUp } = engine.setLevel(lv, { show: shownLevel > 0 }); // 칭호가 바뀌면 엔진이 진화를 보여 주고 'rankUp'을 알린다
  if (up && !rankUp) { BQ.sound('levelup'); engine.showLevelUp(); }
  shownLevel = lv;
  tellLevel();
}
// 알리지 않은 레벨 사이에 열린 총의 이름
function takeNewGuns(level) {
  const open = newsFrom ? GUNS.filter((g) => g.unlock > newsFrom && g.unlock <= level && !arms.owned[g.id]) : [];
  newsFrom = 0;
  return open.map((g) => g.name).join(', ');
}
// 레벨 업 알림. 문제 창이 열려 있으면 가려지므로 닫힌 뒤에 한꺼번에 알린다
function tellLevel() {
  if (!newsFrom || overlays.any()) return;
  const guns = takeNewGuns(shownLevel);
  toast(`🎉 레벨 ${shownLevel}!` + (guns ? ` 새 총: ${guns}` : ''), guns ? 3600 : 2400, { key: 'level', kind: 'level' });
}
// 새 칭호는 레벨과 새 총까지 한 번에 알린다 → 레벨 업 알림을 또 띄우지 않는다
function tellRank(up) {
  const guns = takeNewGuns(up.level);
  news.post({ kind: 'rank', key: 'rank', ms: guns ? 4200 : 3400, show: () => combat.rankUp({ ...up, guns }), hide: () => combat.rankUp(null) });
}
// 미리보기: 고른 레벨의 모습·능력·총을 빌려 본다. 레벨과 총은 저장하지 않고,
// 빌린 힘으로 물리친 좀비와 대왕은 점수와 코인을 주지 않는다 (문제를 푼 점수는 그대로 받는다)
function setPreview(lv) {
  preview = solo ? lv : 0;
  lent = preview ? lendGuns(preview) : null;
  shownLevel = nowLevel();
  engine.setLevel(shownLevel, { show: true });
  renderTop();
  renderCombat();
  holdGun();
  setTimer('preview', preview ? `🌱 레벨 ${preview} 미리보기 중` : null);
}
function renderCoins() { $('coin-count').textContent = '⭐' + BQ.fmt(coinBalance()); }
function renderCombat() {
  if (!engine) return;
  const hp = Math.max(0, Math.ceil(engine.getPlayerHp())), max = engine.getMaxHp();
  $('hp-fill').style.width = Math.min(100, (hp / max) * 100) + '%';
  const label = `❤ ${hp}`;
  if ($('hp-text').textContent !== label) {
    $('hp-text').textContent = label;
    $('hp-bar').setAttribute('aria-label', `체력 ${max} 중 ${hp}`);
  }
}
// 점수는 쌓이기만 한다. 응답이 뒤바뀌어 도착해도 화면 점수가 줄지 않는다.
function takeStudent(data) {
  if (typeof data.totalPoints === 'number') me.points = Math.max(me.points || 0, data.totalPoints);
  if (typeof data.battlePoints === 'number') me.battlePoints = Math.max(me.battlePoints || 0, data.battlePoints);
  if (typeof data.streak === 'number') me.streak = data.streak;
  if (typeof data.defense === 'number') me.defense = data.defense;
  if (data.inventory) takeInventory(data.inventory);
  engine.setArmor(currentArmor());
  renderTop(); renderCoins(); renderHotbar(); renderCombat();
}

// ---------- 무기고 (총 사기·강화하기·바꿔 들기) ----------
const eul = (word) => word + ((word.charCodeAt(word.length - 1) - 0xac00) % 28 ? '을' : '를'); // 받침에 맞춘 조사
function takeGun(id, show) {
  guns().now = id;
  holdGun(show);
  selectSlot(GUN_SLOT, true); // 창을 닫으면 바로 손에 들려 있게
  persistCombat();
  renderCoins();
}
const armory = createArmory($('armory-overlay'), {
  overlays,
  getState: () => ({ ...guns(), level: nowLevel(), coins: coinBalance(), golden: isGolden() }),
  buy(id) {
    if (buyBlock(guns(), id, nowLevel(), coinBalance())) return '';
    coinsSpent += gunOf(id).price;
    arms.owned[id] = 1;
    takeGun(id, true);
    BQ.sound('buy');
    return `🎉 ${eul(gunOf(id).name)} 샀어요! 바로 손에 들었어요`;
  },
  upgrade(id) {
    if (lent) return '🌱 미리보기로 빌린 총이에요. 내 레벨로 돌아가면 진짜 총을 강화할 수 있어요';
    if (!canUpgrade(arms, id, coinBalance())) return '';
    const step = arms.owned[id] + 1;
    coinsSpent += stepCost(id, step);
    arms.owned[id] = step;
    if (id === arms.now) holdGun(true);
    persistCombat();
    renderCoins();
    BQ.sound('gunUp');
    return `🔫 ${step}단계가 됐어요!`;
  },
  equip(id) { takeGun(id, false); BQ.sound('click'); return `🔫 ${eul(gunOf(id).name)} 들었어요`; },
});

// 응답이 12초 안에 오지 않으면 끊긴 것으로 본다 (클래식 화면과 같다)
async function request(path, options) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(path, { ...options, signal: ctl.signal });
    const data = await res.json().catch((err) => { if (ctl.signal.aborted) throw err; return {}; });
    return { res, data };
  } finally { clearTimeout(t); }
}
const api = async (path, body) => {
  const { res, data } = await request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ classId: session.classId, studentId: session.studentId, secret: session.secret, ...body }),
  });
  if (!res.ok) throw Object.assign(new Error(data.error || '잠시 뒤 다시 눌러 주세요.'), { status: res.status });
  return data;
};
// 좀비 처치 — 사냥 점수만 오른다 (배움 점수와 따로 센다). 점수는 물리친 자리에 띄운다
let lastKill = null;
async function awardKill(level, points) {
  const at = lastKill || { x: innerWidth / 2, y: innerHeight / 3 };
  try {
    const data = await api('api/kill', { level });
    if (data.points > 0) combat.hit({ ...at, points: data.points });
    takeStudent({ battlePoints: data.battlePoints });
  } catch {
    combat.hit({ ...at, points }); // 서버에 닿지 않으면 화면 연출만 한다
  }
}

function grantLoot() {
  const roll = Math.random();
  if (roll < 0.3) { inv.blocks += 4; toast('🧱 블록 +4', 1600, { key: 'loot', kind: 'reward' }); }
  else if (roll < 0.55) { inv.ammo += 6; toast('🔫 탄약 +6', 1600, { key: 'loot', kind: 'reward' }); }
  else if (roll < 0.8) { inv.bombs += 1; toast('💣 폭탄 +1', 1600, { key: 'loot', kind: 'reward' }); }
  else { engine.setSpeedBoost(10000); toast('👢 10초 동안 빨라져요!', 1800, { key: 'loot', kind: 'reward' }); }
  renderHotbar();
  persistSoon();
}

// 폭발로 부서진 칸을 알린다 — 연쇄 폭발은 칸 수가 많으므로 200칸씩 나눠 보낸다(서버의 1회 한도와 같다).
// 두 번째 묶음부터는 more 표시를 붙여, 받는 쪽이 폭발 연출을 한 번만 하게 한다.
const BOMB_CHUNK = 200;
// 정적 사이트의 소켓은 끊긴 동안의 변화를 모아 두었다가 보내고 꾸미기도 직접 저장하므로 늘 넘겨준다
function emitWorld(evt, msg) { if (STATIC || socket.connected) socket.emit(evt, msg); }
function emitBomb(pos, destroyed) {
  if (!destroyed.length) return;
  const keys = destroyed.map((d) => d.key);
  for (let i = 0; i < keys.length; i += BOMB_CHUNK) {
    const msg = { x: pos.x, y: pos.y, z: pos.z, keys: keys.slice(i, i + BOMB_CHUNK) };
    if (i > 0) msg.more = true;
    emitWorld('w:bomb', msg);
  }
}

function doBreak(hit) {
  engine.useHeld();
  if (!hit || hit.kind !== 'block') { BQ.sound('swing'); return; }
  if (!BLOCK_TYPES[hit.type] || !BLOCK_TYPES[hit.type].breakable) {
    toast(hit.type === 'bedrock' ? '🪨 여기가 세상의 맨 아래예요. 더는 캘 수 없어요' : '이 블록은 부술 수 없어요', 1400, { key: 'tool' });
    return;
  }
  const type = engine.removeBlock(hit.key);
  if (!type) return;
  BQ.sound('dig');
  emitWorld('w:break', { key: hit.key });
  if (type === 'tnt') {
    // TNT를 곡괭이로 부수면 바로 폭발 (인접 파괴 + 연쇄) — 폭탄과 똑같이 동기화
    const [bx, by, bz] = engine.parseKey(hit.key);
    const center = new engine.THREE.Vector3(bx, by, bz);
    const destroyed = engine.explodeAt(center, { radius: 4.6 });
    emitBomb(center, destroyed);
    destroyed.filter((d) => d.type === 'crate').slice(0, 2).forEach(() => grantLoot());
    toast('💥 TNT가 터졌어요!', 1200, { key: 'tool' });
    return;
  }
  if (type === 'crate') grantLoot();
  else { inv.blocks += 1; renderHotbar(); persistSoon(); } // 캔 블록은 가방에 들어온다 — 캐고, 모으고, 쌓기
}

function doPlace(hit) {
  // 블록 칸 = 판자(이 기기 재고), 장식 칸 = 고른 장식(서버 인벤토리)
  const slot = SLOTS[selectedSlot].id;
  let type = 'plank';
  if (slot === 'decor') {
    if (!selectedDecor || (inventory.decors[selectedDecor] || 0) <= 0) {
      toast('🎨 장식 블록이 없어요. 복습하면 모을 수 있어요', 1800, { key: 'tool' });
      return;
    }
    type = selectedDecor;
  } else if (inv.blocks <= 0) {
    toast('🧱 블록이 없어요. ⛏️로 땅을 캐면 모여요', 1800, { key: 'tool' });
    return;
  }
  let x, y, z;
  if (hit && hit.kind === 'block' && hit.face) {
    const [fx, fy, fz] = hit.face;
    x = hit.pos.x + fx; y = hit.pos.y + fy; z = hit.pos.z + fz;
  } else {
    // 허공을 눌렀거나 버튼으로 놓을 때는 캐릭터 앞의 빈 칸에 놓는다
    const fc = engine.frontCell();
    if (!fc) { toast('놓을 곳이 없어요', 1000, { key: 'tool' }); return; }
    x = fc.x; y = fc.y; z = fc.z;
  }
  // 플레이어와 겹치는 자리에는 놓을 수 없다
  const p = engine.player.pos;
  if (Math.abs(x - p.x) < 0.85 && Math.abs(z - p.z) < 0.85 && y > p.y - 1 && y < p.y + 2.3) {
    toast('너무 가까워요!', 1000, { key: 'tool' });
    return;
  }
  const key = engine.keyOf(x, y, z);
  if (engine.placeBlock(key, type)) {
    engine.useHeld();
    if (slot === 'decor') inventory.decors[type] = (inventory.decors[type] || 0) - 1;
    else inv.blocks -= 1;
    renderHotbar();
    persistSoon();
    emitWorld('w:place', { key, type });
  }
}

let shotSentAt = 0;
// 화면을 눌러 쏘면 그 자리로, 버튼·F 키로 쏘면 십자선(자동 조준 보조)으로 날아간다
function doShoot(x, y, hold = false) {
  if (!engine.canShoot(hold)) return; // 구르는 중이거나 다음 발이 아직이면 탄약도 그대로
  const need = Math.ceil(engine.getGun().stats.ammo);
  if (inv.ammo < need) {
    toast(need > 1 ? `🔫 이 총은 한 발에 탄약이 ${need}개 필요해요. 채우는 중이에요` : '🔫 탄약을 채우는 중이에요. 문제를 풀면 바로 받아요', 1800, { key: 'tool' });
    return;
  }
  const { origin, dir, gun, level, golden, ammo } = engine.shoot(x, y, { hold });
  const used = Math.floor((ammoPart += ammo) + 1e-6);
  if (used) {
    ammoPart = Math.max(0, ammoPart - used);
    inv.ammo -= used;
    renderHotbar();
    persistSoon();
  }
  combat.crosshair({ spread: 1 });
  // 친구 화면에는 1초에 네 발까지만 보낸다 (기관총은 아홉 발까지 나간다)
  const now = Date.now();
  if (!socket.connected || now - shotSentAt < 250) return;
  shotSentAt = now;
  const msg = { x: origin.x, y: origin.y, z: origin.z, dx: dir.x, dy: dir.y, dz: dir.z, level, gun };
  if (golden) msg.golden = true;
  socket.emit('p:shoot', msg);
}

function doBomb() {
  if (inv.bombs <= 0) { toast('💣 폭탄이 없어요. 상자에서 찾아봐요', 1600, { key: 'tool' }); return; }
  inv.bombs -= 1;
  engine.useHeld();
  BQ.sound('swing');
  renderHotbar();
  persistSoon();
  engine.dropBomb(engine.player.pos);
  toast('💣 2초 뒤에 터져요! 물러나요', 1500, { key: 'bomb', kind: 'danger' });
}

function doFirework() {
  if (!engine.canFirework()) { toast('🎆 조금만 기다렸다가 또 쏴요', 1200, { key: 'tool' }); return; }
  if (inv.fireworks <= 0) { toast('🎆 폭죽이 없어요. 문제를 한 번에 맞히면 받아요', 1800, { key: 'tool' }); return; }
  const at = engine.useFirework();
  if (!at) return;
  if (socket.connected) socket.emit('p:fest', at); // 가까운 친구도 함께 힘이 난다
  inv.fireworks -= 1;
  engine.useHeld();
  renderHotbar();
  persistSoon();
  tips.did('firework');
}

function useToolAt(x, y) {
  const hit = engine.pickAt(x, y);
  if (hit && hit.kind === 'quiz') { tryOpenQuiz(hit.index); return; }
  const slot = SLOTS[selectedSlot].id;
  if (slot === 'pickaxe') doBreak(hit);
  else if (slot === 'block' || slot === 'decor') doPlace(hit);
  else if (slot === 'gun') doShoot(x, y);
  else if (slot === 'bomb') doBomb();
  else if (slot === 'firework') doFirework();
}

// ---------- 퀴즈 상태 ----------
const understood = (a) => Boolean(a && (a.correct || a.repaired));
const answeredCount = () => Object.keys(myAnswers).length;
const allAnswered = () => Boolean(quiz && answeredCount() >= quiz.questions.length);
const canReview = () => Boolean(lastQuiz && answeredCount() > 0);
function stateOf(i) {
  const a = myAnswers[i];
  if (a) return a.correct ? 'correct' : a.repaired ? 'fixed' : 'wrong';
  if (!quiz) return 'hidden'; // 끝난 퀴즈의 안 푼 문제는 복습할 수 없으므로 감춘다
  return myPending[i] ? 'trying' : 'pending';
}
let blocksDrawn = '';
function drawQuizBlocks() {
  const q = quiz || lastQuiz;
  const states = q ? q.questions.map((_, i) => stateOf(i)) : [];
  const sig = (q ? q.id : 'none') + ':' + states.join();
  if (sig === blocksDrawn) return; // 같은 상태를 다시 받아도 블록을 새로 만들지 않는다
  blocksDrawn = sig;
  if (q) engine.setQuizBlocks(q.id, states.length, states);
  else engine.setQuizBlocks('none', 0, []);
}
function updateBlock(i) {
  engine.updateQuizBlockState(i, stateOf(i));
  const q = quiz || lastQuiz;
  blocksDrawn = q.id + ':' + q.questions.map((_, k) => stateOf(k)).join();
}
function adoptQuiz(q, answers, pending) {
  quiz = q;
  lastQuiz = q;
  myAnswers = answers || {};
  myPending = pending || {};
  drawQuizBlocks();
}
function adoptReview(q, answers) {
  quiz = null;
  lastQuiz = q;
  myAnswers = answers || {};
  myPending = {};
  drawQuizBlocks();
}
// 퀴즈 종료 — 푼 문제는 남겨 복습할 수 있게 한다
let resultAfterClose = false;
let settled = Promise.resolve(); // 끝난 퀴즈의 마지막 기록을 받는 일
const showFinalResult = () => settled.then(() => { if (!quiz) showResult(); });
function endQuiz() {
  if (!quiz) return;
  // 한 번 틀리고 다시 고르던 문제는 푼 문제로 정리된다 — 그 기록을 받은 뒤에 결과를 보여준다
  const retrying = Object.keys(myPending).length > 0;
  quiz = null;
  if (retrying) settled = resync();
  drawQuizBlocks();
  if (overlays.isOpen('intro-overlay')) overlays.hide('intro-overlay');
  if (openQ) {
    // 해설을 읽거나 복습하는 중이면 다 읽고 닫은 뒤에 결과를 보여준다
    if (openQ.practice || openQ.done) { resultAfterClose = true; return; }
    if (myPending[openQ.index]) { showAnswerAtEnd(openQ); return; }
    closeQuizOverlay({ silent: true });
    toast('선생님이 퀴즈를 마쳤어요', 2600, { key: 'quiz', kind: 'class' });
  }
  showFinalResult();
}
// 힌트를 읽던 중에 퀴즈가 끝나면 화면을 닫지 않고 정답과 해설을 보여 준다. 다 읽으면 결과로 간다.
async function showAnswerAtEnd(o) {
  resultAfterClose = true;
  lockChoices(true);
  showQuizNote('🏁 퀴즈가 끝났어요. 정답을 가져오는 중이에요…');
  await settled;
  if (!stillOpen(o) || o.done) return;
  if (myAnswers[o.index]) showRecorded(o, '🏁 퀴즈가 끝났어요. 정답을 같이 볼까요?', '결과 보기 🏁');
  else closeQuizOverlay();
}

// ---------- 퀴즈 화면 ----------
// openQ = {quiz, index, practice, done, back, shownAt, gone, hint}
// back이면 닫은 뒤 결과 화면으로 돌아간다. gone·hint는 복습에서 한 번 틀렸을 때의 지운 보기와 도움말
let openQ = null;
let sending = false;
const firstShownAt = {}; // 처음 연 시각. 닫았다 다시 열어도 읽은 시간이 이어진다 (교사 통계용)
const isOX = (q) => q.choices.length === 2 && q.choices[0] === 'O' && q.choices[1] === 'X';
const choiceKeys = (q) => (isOX(q) ? ['O', 'X'] : ['1', '2', '3', '4']);
const choiceText = (q, i) => (isOX(q) ? (i === 0 ? '맞아요' : '아니에요') : q.choices[i]);
const choiceName = (q, i) => (isOX(q) ? q.choices[i] : `"${q.choices[i]}"`);
const objectiveOf = (qz, i) => (qz.objectives || [])[qz.questions[i].objectiveIndex || 0] || '';

function tryOpenQuiz(index) {
  if (!lastQuiz || !lastQuiz.questions[index]) return;
  if (myAnswers[index]) { openQuizOverlay(index, { practice: true }); return; } // 이미 푼 문제 → 복습
  if (!quiz) { toast('이 퀴즈는 끝났어요. 푼 문제는 복습할 수 있어요', 2000, { kind: 'class' }); return; }
  openQuizOverlay(index);
}
function openQuizOverlay(index, { practice = false, back = false } = {}) {
  openQ = { quiz: lastQuiz, index, practice, done: false, back, shownAt: Date.now(), gone: null, hint: '' };
  hints.did('quiz');
  if (!practice) {
    const k = lastQuiz.id + ':' + index;
    if (!firstShownAt[k]) firstShownAt[k] = Date.now();
  }
  renderQuestion();
  overlays.show('quiz-overlay');
}
// 한 번 틀려 다시 고르는 중이면 {firstChoice, eliminated, hint}
function retryOf(o) {
  if (!o.practice) return myPending[o.index] || null;
  return o.gone ? { firstChoice: o.gone[0], eliminated: o.gone, hint: o.hint } : null;
}
const choiceBtns = () => [...document.querySelectorAll('#qz-choices .choice')];
function renderQuestion() {
  clearQuizError();
  const { quiz: qz, index, practice } = openQ;
  const q = qz.questions[index];
  const pend = retryOf(openQ);
  $('qz-no').textContent = `${index + 1}번`;
  $('qz-diff').textContent = { easy: '쉬움', medium: '보통', hard: '어려움' }[q.difficulty] || '보통';
  $('qz-practice-tag').classList.toggle('hidden', !practice);
  const obj = objectiveOf(qz, index);
  $('qz-obj').textContent = obj ? `🎯 ${obj}` : '';
  $('qz-text').textContent = q.prompt;
  $('qz-done').classList.add('hidden');
  $('qz-safe').classList.remove('hidden');
  renderSpeakBtn();
  const grid = $('qz-choices');
  grid.className = 'choice-grid mt16' + (q.choices.length === 2 ? ' ox' : '');
  grid.innerHTML = '';
  const keys = choiceKeys(q);
  q.choices.forEach((_, ci) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `choice c${ci}`;
    const gone = pend && pend.eliminated.includes(ci);
    if (gone) {
      btn.classList.add('gone');
      btn.disabled = true;
    }
    btn.innerHTML = (gone ? `<span class="mark">✕ ${ci === pend.firstChoice ? '내가 골랐던 답' : '답이 아니에요'}</span>` : '')
      + `<span class="key">${keys[ci]}</span><span class="txt">${BQ.esc(choiceText(q, ci))}</span>`;
    btn.addEventListener('click', () => pickChoice(ci));
    grid.appendChild(btn);
  });
  const fb = $('qz-feedback');
  fb.className = 'fb-inline hidden';
  fb.innerHTML = '';
  if (pend) {
    fb.className = 'fb-inline hint';
    fb.innerHTML = `<b>💡 힌트</b><br/>${BQ.esc(pend.hint || '문제를 천천히 다시 읽어 봐요.')}<br/><b>다시 골라 봐요!</b>`;
  }
}
// 답을 보낸 문제가 아직 화면에 떠 있는지
const stillOpen = (o) => openQ === o;
function pickChoice(ci) {
  if (!openQ || openQ.done || sending) return;
  if (Date.now() - openQ.shownAt < ANSWER_GUARD_MS) return;
  const btn = choiceBtns()[ci];
  if (!btn || btn.disabled) return;
  if (openQ.practice) submitPractice(ci); else submitAnswer(ci);
}
let waitT = null;
function lockChoices(on) {
  sending = on;
  clearQuizError();
  if (on) waitT = setTimeout(() => showQuizNote('📨 답을 보내는 중이에요…'), 1000);
  choiceBtns().forEach((b) => { b.disabled = on || b.classList.contains('gone'); });
}
// 정답 공개: 색과 함께 글자로도 알린다
function revealChoices(answerIndex, picked) {
  choiceBtns().forEach((b, i) => {
    b.disabled = true;
    const old = b.querySelector('.mark');
    if (old && (i === answerIndex || i === picked)) old.remove(); // 처음 골랐던 답 표시는 남긴다
    let mark = '';
    if (i === answerIndex) { b.classList.add('reveal-correct'); b.classList.remove('gone'); mark = i !== picked ? '✅ 정답' : choiceBtns().length === 2 ? '✅ 내 답이 정답' : '✅ 정답 · 내가 고른 답'; }
    else if (i === picked) { b.classList.add('picked-wrong'); mark = '❌ 내가 고른 답'; }
    else b.classList.add('reveal-wrong');
    if (mark) b.insertAdjacentHTML('afterbegin', `<span class="mark">${mark}</span>`);
  });
}
function showFeedback(kind, html, doneLabel) {
  clearQuizError();
  const fb = $('qz-feedback');
  fb.className = 'fb-inline ' + kind;
  fb.innerHTML = html;
  $('qz-safe').classList.add('hidden');
  if (doneLabel) {
    $('qz-done').textContent = doneLabel;
    $('qz-done').classList.remove('hidden');
    $('qz-done').focus({ preventScroll: true });
  } else fb.focus({ preventScroll: true });
  // 해설이 화면 아래로 숨지 않게 가운데로 옮긴다 (확인 버튼은 아래에 붙어 있다)
  fb.scrollIntoView({ block: 'center' });
}
// 문제 화면이 열려 있으면 토스트가 뒤에 가려지므로 화면 안에서 알린다
function showQuizNote(msg, bad = false) {
  clearQuizError();
  const el = document.createElement('div');
  el.id = 'qz-error';
  el.className = 'fb-inline' + (bad ? ' bad' : '');
  el.setAttribute('role', bad ? 'alert' : 'status');
  el.textContent = msg;
  $('qz-feedback').before(el);
  el.scrollIntoView({ block: 'nearest' });
}
const showQuizError = (msg) => showQuizNote(msg, true);
function clearQuizError() { clearTimeout(waitT); const el = $('qz-error'); if (el) el.remove(); }
// 힌트를 그린다. 같은 자리를 두 번 눌렀을 때 두 번째 기회까지 쓰지 않게 잠깐 답을 받지 않는다
function showRetry() {
  BQ.sound('click');
  openQ.shownAt = Date.now();
  renderQuestion();
  const fb = $('qz-feedback');
  fb.focus({ preventScroll: true });
  fb.scrollIntoView({ block: 'nearest' });
}
// 이미 기록된 답을 보여준다 (퀴즈가 먼저 끝났거나, 답은 닿았는데 응답을 받지 못했을 때)
function showRecorded(o, head, doneLabel) {
  const a = myAnswers[o.index];
  sending = false;
  o.done = true;
  renderQuestion();
  revealChoices(a.answerIndex, a.choiceIndex);
  const line = a.correct ? '✅ 정답이에요!' : `정답은 ${BQ.esc(choiceName(o.quiz.questions[o.index], a.answerIndex))}`;
  showFeedback(a.correct ? 'good' : 'bad', `<b>${head}</b><br/><b>${line}</b>${a.explanation ? `<br/>${BQ.esc(a.explanation)}` : ''}`, doneLabel);
}
// 답을 보냈는데 응답을 못 받으면 서버에는 남았을 수 있다 — 기록을 다시 받아 힌트나 정답을 이어서 보여준다
async function recheckAnswer(o) {
  const had = Boolean(myPending[o.index]);
  await resync();
  if (!stillOpen(o) || o.done || sending) return;
  if (myAnswers[o.index]) showRecorded(o, '📡 아까 고른 답이 잘 전해졌어요.', allAnswered() ? '결과 보기 🏁' : '확인 ▶');
  else if (!had && myPending[o.index]) showRetry();
}
function rewardText(r) {
  if (!r) return '';
  // \u2060: 숫자와 그림이 다른 줄로 갈라지지 않게 붙인다
  return [r.coins && `+${r.coins}\u2060⭐`, r.blocks && `+${r.blocks}\u2060🧱`, r.ammo && `+${r.ammo}\u2060🔫`, r.fireworks && `+${r.fireworks}\u2060🎆`].filter(Boolean).join(' ');
}
// 폭죽은 9개까지만 모인다 (이미 더 가진 것은 줄지 않는다). 실제로 늘어난 수를 준다
function gainFireworks(n) {
  const more = Math.max(0, Math.min(n, MAX_FIREWORKS - inv.fireworks));
  inv.fireworks += more;
  return more;
}
function grantReward(r) {
  if (!r) return;
  inv.blocks += r.blocks || 0;
  inv.ammo += r.ammo || 0;
  gainFireworks(r.fireworks || 0);
  if (r.boostSec) engine.setBulletBoost(r.boostSec);
  renderHotbar();
  persistSoon();
}

// 정답의 힘: 기운이 가득 차고, 쿵쿵 대왕이 와 있으면 창을 닫을 때 정답 번개가 떨어진다
const THUNDER = '<br/><b>⚡ 정답 번개! 창을 닫으면 쿵쿵 대왕에게 떨어져요</b>';

async function submitAnswer(choiceIndex) {
  const o = openQ;
  const { quiz: qz, index } = o;
  if (myAnswers[index]) return;
  const wasLevel = nowLevel(); // 점수판 소식이 답보다 먼저 와도 오른 만큼을 안다
  lockChoices(true);
  try {
    const data = await api('api/answer', {
      quizId: qz.id, questionIndex: index, choiceIndex, timeMs: Date.now() - firstShownAt[qz.id + ':' + index],
    });
    sending = false;
    const same = lastQuiz && lastQuiz.id === qz.id; // 기다리는 사이 다른 퀴즈로 바뀌었을 수 있다
    takeStudent(data);
    if (data.retry) {
      if (!same) return;
      myPending[index] = { firstChoice: choiceIndex, eliminated: data.eliminated || [choiceIndex], hint: data.hint };
      if (quiz) updateBlock(index);
      if (stillOpen(o)) showRetry();
      return;
    }
    // 한 번에 맞히면 축제 폭죽도 하나 (이 기기에 모인다)
    const reward = data.correct && data.tries === 1 && inv.fireworks < MAX_FIREWORKS ? { ...data.reward, fireworks: 1 } : data.reward;
    grantReward(reward);
    if (data.correct) engine.refillStamina();
    const thunder = data.correct && engine.smiteBoss();
    if (same) {
      delete myPending[index];
      myAnswers[index] = {
        choiceIndex, correct: data.correct, points: data.points, tries: data.tries, repaired: false,
        firstCorrect: data.correct && data.tries === 1, answerIndex: data.answerIndex, explanation: data.explanation,
      };
      updateBlock(index);
    }
    BQ.sound(data.correct ? 'correct' : 'wrong');
    if (data.correct && same) engine.celebrateQuizBlock(index);
    if (!stillOpen(o)) { toast(data.correct ? `✅ ${index + 1}번 정답! +${data.points}점` : `${index + 1}번 해설은 복습에서 볼 수 있어요`, 2400, { kind: 'class' }); return; }
    o.done = true;
    const q = qz.questions[index];
    revealChoices(data.answerIndex, choiceIndex);
    const got = rewardText(reward);
    const why = data.explanation ? `<br/>${BQ.esc(data.explanation)}` : '';
    const label = allAnswered() ? '결과 보기 🏁' : '확인 ▶';
    if (data.correct) {
      const head = data.tries === 1 ? `✅ 정답! +${data.points}점` : `✅ 힌트를 보고 해냈어요! +${data.points}점`;
      const combo = data.streak >= 3 ? ` · 🔥 ${data.streak}문제 연속` : '';
      showFeedback('good', `<b>${head}</b>${combo}${why}${got ? `<br/><span class="rw">받은 것 ${got}</span>` : ''}`
        + (nowLevel() > wasLevel ? `<br/><b>🎉 레벨 ${wasLevel} → ${nowLevel()}</b>` : '') + (thunder ? THUNDER : ''), label);
    } else {
      showFeedback('bad', `<b>괜찮아요! 정답은 ${BQ.esc(choiceName(q, data.answerIndex))}</b>${why}<br/>복습에서 다시 풀면 점수를 받을 수 있어요.${got ? `<br/><span class="rw">끝까지 읽은 선물 ${got}</span>` : ''}`, label);
    }
  } catch (err) {
    sending = false;
    if (err.status === 409) { await resyncAfterConflict(o); return; }
    if (!stillOpen(o)) return;
    lockChoices(false);
    showQuizError(err.status ? err.message : '📡 인터넷이 잠깐 끊겼어요. 한 번 더 눌러 주세요.');
    recheckAnswer(o);
  }
}
// 이미 풀었거나 퀴즈가 바뀐 경우 — 서버 기록을 다시 받아 화면을 맞춘다 (같은 자리에 갇히지 않게)
async function resyncAfterConflict(o) {
  try { await refreshState({ silent: true }); } catch { /* 다음 연결 때 다시 맞춘다 */ }
  if (!stillOpen(o) || resultAfterClose) return; // 퀴즈가 끝나 정답을 보여주는 중
  closeQuizOverlay();
  toast(myAnswers[o.index] ? '이미 푼 문제예요. 기록을 다시 불러왔어요' : '문제가 바뀌어서 다시 불러왔어요', 2600, { kind: 'class' });
}

// ---------- 복습 (이미 푼 문제 다시 풀기) ----------
function practiceRewardText(data) {
  const out = [];
  if (data.points) out.push(`+${data.points}점`);
  if (data.reward) out.push(`+${data.reward.qty}⭐`);
  const b = data.bonus;
  if (b && b.kind === 'coins') out.push(`보너스 +${b.qty}⭐`);
  if (b && b.kind === 'decor') { const d = DECOR_INFO[b.type] || { emoji: '🎨', label: '장식' }; out.push(`보너스 ${d.emoji} ${d.label} 블록 +${b.qty}`); }
  if (b && b.kind === 'cosmetic') out.push(`보너스 ${cosmeticLabel(b.type)}`);
  return out.join(' · ');
}
async function submitPractice(choiceIndex) {
  const o = openQ;
  const { quiz: qz, index } = o;
  lockChoices(true);
  try {
    const data = await api('api/practice-answer', { quizId: qz.id, questionIndex: index, choiceIndex });
    sending = false;
    const same = lastQuiz && lastQuiz.id === qz.id;
    takeStudent(data);
    // 복습도 첫 오답에는 정답을 보여 주지 않고 한 번 더 고르게 한다 (클래식 화면과 같다)
    if (!data.correct && !o.gone && qz.questions[index].choices.length >= 3) {
      const goal = objectiveOf(qz, index);
      o.gone = [choiceIndex];
      o.hint = goal ? `이 목표를 떠올려 봐요: ${goal}` : '문제를 천천히 다시 읽어 봐요.';
      if (stillOpen(o)) showRetry();
      return;
    }
    if (data.repaired && same && myAnswers[index]) {
      myAnswers[index].repaired = true;
      updateBlock(index);
    }
    BQ.sound(data.correct ? (data.reward ? 'reward' : 'correct') : 'wrong');
    // 복습 번개는 오늘의 선물이 남은 문제만 — 아는 문제를 되풀이해 대왕을 잡지 않게
    if (data.correct) engine.refillStamina();
    const thunder = Boolean(data.correct && data.reward) && engine.smiteBoss();
    if (!stillOpen(o)) return;
    o.done = true;
    revealChoices(data.answerIndex, choiceIndex);
    const why = data.explanation ? `<br/>${BQ.esc(data.explanation)}` : '';
    if (data.correct) {
      const got = practiceRewardText(data);
      const more = got
        ? `<br/><span class="rw">받은 것 ${BQ.esc(got)}</span>${data.bonus && data.bonus.kind === 'cosmetic' ? '' : `<br/>${data.nextCosmeticIn}번 더 복습하면 꾸미기 선물이 나와요.`}`
        : '<br/>오늘 이 문제의 선물은 다 받았어요. 내일 또 받을 수 있어요.';
      showFeedback('good', `<b>${data.repaired ? '🔧 고쳤어요! 이제 알게 됐네요' : '✅ 잘 기억하고 있어요!'}</b>${why}${more}${thunder ? THUNDER : ''}`, '확인 ▶');
      if (data.repaired && !calm()) engine.launchFirework();
    } else {
      showFeedback('bad', `<b>정답은 ${BQ.esc(choiceName(qz.questions[index], data.answerIndex))}</b>${why}<br/>읽어 보고 한 번 더 풀어 봐요.`, '확인 ▶');
    }
  } catch (err) {
    sending = false;
    if (!stillOpen(o)) return;
    lockChoices(false);
    showQuizError(err.status ? err.message : '📡 인터넷이 잠깐 끊겼어요. 한 번 더 눌러 주세요.');
  }
}

function closeQuizOverlay({ silent = false } = {}) {
  const o = openQ;
  openQ = null;
  sending = false;
  clearQuizError();
  BQ.stopSpeak();
  overlays.hide('quiz-overlay');
  if (silent || !o) return;
  if (resultAfterClose) { resultAfterClose = false; showFinalResult(); }
  else if (o.back || (o.done && !o.practice && allAnswered())) showResult();
}
$('qz-close').addEventListener('click', () => closeQuizOverlay());
$('qz-done').addEventListener('click', () => closeQuizOverlay());
overlays.define('quiz-overlay', {
  close: () => closeQuizOverlay(),
  key(e) {
    const doneShown = !$('qz-done').classList.contains('hidden');
    const onOther = e.target.closest && e.target.closest('#qz-speak, #qz-close');
    if (e.code === 'Enter' && doneShown && !onOther) { $('qz-done').click(); return true; }
    if (!openQ || openQ.done) return false;
    const q = openQ.quiz.questions[openQ.index];
    const ci = answerKeyIndex(e.code, { choices: q.choices.length, ox: isOX(q) });
    if (ci < 0) return false;
    pickChoice(ci);
    return true;
  },
});

// ---------- 읽어 주기 ----------
let speaking = false, speakT = null;
function renderSpeakBtn() {
  $('qz-speak').classList.toggle('hidden', !BQ.canSpeak());
  $('qz-speak').textContent = speaking ? '⏹ 그만' : '🔊 읽어 줘';
  $('qz-speak').setAttribute('aria-pressed', String(speaking));
}
function setSpeaking(on) {
  speaking = on;
  clearInterval(speakT);
  if (on) {
    const t0 = Date.now();
    speakT = setInterval(() => { if (Date.now() - t0 > 700 && !(window.speechSynthesis && speechSynthesis.speaking)) setSpeaking(false); }, 300);
  }
  renderSpeakBtn();
}
$('qz-speak').addEventListener('click', () => {
  if (speaking) { BQ.stopSpeak(); setSpeaking(false); return; }
  if (!openQ) return;
  const q = openQ.quiz.questions[openQ.index];
  const pend = retryOf(openQ);
  const parts = [q.prompt];
  q.choices.forEach((_, i) => { if (!(pend && pend.eliminated.includes(i))) parts.push(isOX(q) ? '' : `${i + 1}번, ${q.choices[i]}.`); });
  if (pend) parts.push(`힌트. ${pend.hint || ''}`);
  BQ.speak(parts.filter(Boolean).join(' '));
  setSpeaking(true);
});
addEventListener('bq-voices', renderSpeakBtn);

// ---------- 결과 · 다시 볼 개념 ----------
const bestKey = () => 'bq_best_' + session.studentId;
// 지난 퀴즈보다 맞힌 비율이 얼마나 올랐는지 — 자기 기록하고만 비교한다 (클래식 화면과 같은 기록을 쓴다)
function growthSince(qz, ok) {
  const rec = readStore(bestKey(), {});
  const rounds = Array.isArray(rec.rounds) ? rec.rounds.filter((x) => x && x.id && Number.isFinite(x.pct)) : [];
  const pct = Math.round((ok / qz.questions.length) * 100);
  const i = rounds.findIndex((x) => x.id === qz.id);
  const prev = rounds[(i < 0 ? rounds.length : i) - 1];
  if (i >= 0) rounds[i] = { id: qz.id, pct: Math.max(rounds[i].pct, pct) };
  else rounds.push({ id: qz.id, pct });
  writeStore(bestKey(), { ...rec, rounds: rounds.slice(-20) });
  return prev ? pct - prev.pct : 0;
}
let celebratedMaster = '';
function showResult() {
  const qz = lastQuiz;
  if (!qz) return;
  if (!answeredCount()) { toast('퀴즈가 끝났어요. 다음에는 같이 풀어 봐요!', 2600, { key: 'quiz', kind: 'class' }); return; }
  const total = qz.questions.length;
  const ok = Object.values(myAnswers).filter(understood).length;
  const fixed = Object.values(myAnswers).filter((a) => a.repaired).length;
  const left = qz.questions.map((_, i) => i).filter((i) => !myAnswers[i]);
  const finished = !quiz || !left.length;
  const master = ok === total;
  $('result-title').textContent = master ? '🏆 완전 학습!' : !left.length ? '🎉 끝까지 해냈어요!' : quiz ? '📋 지금까지의 결과' : '🏁 퀴즈가 끝났어요!';
  $('result-score').textContent = ok;
  $('result-total').textContent = ` / ${total}`;
  const grow = finished ? growthSince(qz, ok) : 0;
  const lines = [];
  if (grow > 0) lines.push(`지난번보다 +${grow}% 📈`);
  if (fixed) lines.push(`복습으로 고친 문제 ${fixed}개 🔧`);
  if (master) lines.push('모든 문제를 알게 됐어요!');
  $('result-detail').textContent = lines.join(' · ');
  renderGoal();

  // 학습 목표별로 묶어서, 아직 어려운 문제에는 해설과 다시 풀기 버튼을 붙인다
  let html = '';
  const objectives = qz.objectives && qz.objectives.length ? qz.objectives : ['오늘 배운 내용'];
  const groups = objectives.map((o, oi) => ({
    o,
    items: qz.questions.map((_, i) => i).filter((i) => (qz.questions[i].objectiveIndex || 0) === oi && myAnswers[i]),
  }));
  const weak = groups.map((g) => ({ o: g.o, items: g.items.filter((i) => !myAnswers[i].correct) })).filter((g) => g.items.length);
  if (weak.length) {
    html += `<div class="menu-sec"><h3>${weak.some((g) => g.items.some((i) => !myAnswers[i].repaired)) ? '📚 다시 볼 개념' : '🔧 스스로 고친 개념'}</h3>`;
    for (const g of weak) {
      html += `<div class="review-obj">🎯 ${BQ.esc(g.o)}</div>`;
      for (const i of g.items) {
        const a = myAnswers[i], q = qz.questions[i];
        html += `<div class="review-item${a.repaired ? ' fixed' : ''}"><div class="q">${i + 1}번. ${BQ.esc(q.prompt)}</div>`
          + `<div>✅ 정답: ${BQ.esc(q.choices[a.answerIndex])}</div>${a.explanation ? `<div>${BQ.esc(a.explanation)}</div>` : ''}`
          + (a.repaired ? '<b>고쳤어요 🔧</b>' : `<button class="btn small gold" type="button" data-redo="${i}">다시 풀기</button>`) + '</div>';
      }
    }
    html += '</div>';
  }
  const known = groups.filter((g) => g.items.length && g.items.every((i) => myAnswers[i].correct));
  if (known.length) html += `<div class="menu-sec"><h3>✅ 잘 알고 있어요</h3>${known.map((g) => `<div class="review-obj" style="font-weight:600">🎯 ${BQ.esc(g.o)}</div>`).join('')}</div>`;
  if (left.length) {
    html += `<div class="menu-sec"><h3>⬜ 아직 안 푼 문제</h3><div class="review-obj" style="font-weight:600">${left.map((i) => `${i + 1}번`).join(', ')} — ${quiz ? '월드에서 화살표를 따라가면 있어요.' : '다음에 같이 풀어 봐요.'}</div></div>`;
  }
  $('result-review').innerHTML = html;
  renderRanking();
  if (!overlays.isOpen('result-overlay')) {
    overlays.show('result-overlay');
    BQ.sound('levelup');
  }
  if (master && celebratedMaster !== qz.id) {
    celebratedMaster = qz.id;
    if (!calm()) { engine.launchFirework(); BQ.blockBurst(innerWidth / 2, innerHeight / 3, null, 40); }
  }
}
// 이름이 나오는 순위는 선생님이 켰을 때만 (끄면 아예 그리지 않는다). 내 등수를 따로 말하지 않는다.
function renderRanking() {
  const el = $('result-board');
  const on = settings.showRanking && board.rankings.length > 1;
  el.classList.toggle('hidden', !on);
  el.innerHTML = !on ? '' : '<h3>🏅 우리 반 배움 점수</h3>' + board.rankings.slice(0, 8).map((r) => `
    <div class="lb-row r${r.rank} ${r.id === session.studentId ? 'me' : ''}">
      <span class="rank">${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</span>
      <span class="nm">${BQ.esc(r.name)}</span>
      <span class="pts">${BQ.fmt(r.points)}점</span>
    </div>`).join('');
}
$('result-review').addEventListener('click', (e) => {
  const b = e.target.closest('[data-redo]');
  if (!b) return;
  overlays.hide('result-overlay');
  openQuizOverlay(Number(b.dataset.redo), { practice: true, back: true });
});
const closeResult = () => overlays.hide('result-overlay');
$('result-close').addEventListener('click', closeResult);
overlays.define('result-overlay', { close: closeResult });

// ---------- 우리 반 공동 목표 ----------
// 접속 직후에는 친구들 기록이 하나씩 들어오며 합계가 늘어난다. 그동안은 축하하지 않고 기준만 잡는다.
let goalStage = -1, goalSettled = false;
function renderGoal() {
  const g = BQCore.classGoal(board.classCorrect);
  document.querySelectorAll('.goal-text').forEach((el) => { el.textContent = `🏰 우리 반 정답 ${BQ.fmt(g.total)}`; });
  document.querySelectorAll('.goal-next').forEach((el) => { el.textContent = g.next === null ? '모두 이뤘어요!' : `다음 선물 ${BQ.fmt(g.next)}`; });
  document.querySelectorAll('.goal-fill').forEach((el) => { el.style.width = g.pct + '%'; });
  return g;
}
function takeBoard(b) {
  if (!b) return;
  board = b;
  const g = renderGoal();
  if (overlays.isOpen('result-overlay')) renderRanking();
  if (g.stage > goalStage) {
    goalStage = g.stage;
    if (goalSettled) {
      engine.setClassStage(g.stage);
      toast(`🏰 우리 반이 함께 ${BQ.fmt(g.prev)}개를 맞혔어요! 기념탑이 자랐어요`, 4000, { key: 'goal', kind: 'goal' });
      BQ.sound('levelup');
      if (!calm()) engine.launchFirework();
    }
  }
}

// ---------- 퀘스트 안내 ----------
function showIntro() {
  $('intro-title').textContent = quiz.title;
  $('intro-summary').textContent = quiz.summary || '';
  $('intro-objectives').innerHTML = (quiz.objectives || []).map((o) => `<li>${BQ.esc(o)}</li>`).join('');
  $('intro-desc').innerHTML = `월드에 숨은 황금 블록 <b>${quiz.questions.length}개</b>를 찾아 문제를 풀어요. 위쪽 화살표가 길을 알려 줘요.<br/><b>천천히 읽고 정확하게!</b> 틀리면 힌트를 줘요.`;
  overlays.show('intro-overlay');
}
function closeIntro() {
  overlays.hide('intro-overlay');
  BQ.sound('start');
  startHintsIfFirst();
}
$('intro-go').addEventListener('click', closeIntro);
overlays.define('intro-overlay', { close: closeIntro, key: (e) => { if (e.code !== 'Enter') return false; closeIntro(); return true; } });

// ---------- 첫 안내 (처음 한 번만) ----------
let inputKind = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
const byTouch = () => inputKind === 'touch';
function noteInput(kind) {
  inputKind = kind;
  document.documentElement.classList.toggle('in-key', kind !== 'touch');
  if (kind === 'touch') document.documentElement.classList.remove('keys-move');
  hints.refresh();
  tips.refresh();
}
const helpSeenKey = () => 'bq_help_seen_' + session.studentId; // 태블릿을 같이 써도 학생마다 처음 한 번
const hints = createHints({
  box: $('hint'), text: $('hint-text'), skip: $('hint-skip'),
  onDone: () => { try { localStorage.setItem(helpSeenKey(), '1'); } catch { /* 무시 */ } },
  nudge: (key) => $('joy').classList.toggle('nudge', key === 'move'),
});
function startHintsIfFirst() {
  if (hints.active() || localStorage.getItem(helpSeenKey())) return;
  hints.start([
    { key: 'move', text: () => (byTouch() ? '🕹️ 큰 동그라미를 밀어 걸어 보세요' : '⌨️ W A S D 키로 걸어 보세요') },
    { key: 'look', text: () => (byTouch() ? '👀 화면 빈 곳을 밀어 둘러보세요' : '👀 마우스를 누른 채 움직여 둘러보세요') },
    { key: 'quiz', text: () => (quiz ? '❓ 위쪽 화살표를 따라가 황금 블록을 찾아요' : '❓ 퀴즈가 시작되면 위쪽 화살표를 따라가요') },
  ]);
}
// 새 기술과 폭죽은 첫 안내가 끝난 뒤 조용할 때 하나씩, 학생마다 한 번만 알려 준다
const tipsKey = () => 'bq_tips_' + session.studentId;
let dangerAt = 0; // 좀비가 덤벼든 시각
const savedTips = readStore(tipsKey(), []);
const tips = createTips({
  box: $('hint'), text: $('hint-text'), skip: $('hint-skip'),
  seen: Array.isArray(savedTips) ? savedTips : [], save: (list) => writeStore(tipsKey(), list),
  list: [
    { key: 'roll', urgent: () => Date.now() - dangerAt < 4000, when: () => true, text: () => (byTouch() ? '굴러서 피해요! 둥근 화살표 버튼을 눌러요' : '굴러서 피해요! C 키를 눌러요') },
    { key: 'dash', when: () => moveHeld, text: () => (byTouch() ? '💨 겹화살표 버튼을 누르면 휙 나가요' : '💨 Shift 키를 누르면 휙 나가요') },
    { key: 'fly', when: () => true, text: () => (byTouch() ? '🕊️ 점프 버튼을 꾹 누르면 하늘을 날아요' : '🕊️ 스페이스를 꾹 누르면 하늘을 날아요') },
    { key: 'firework', when: () => inv.fireworks > 0, text: () => '🎆 폭죽을 쏘면 좀비가 멈추고 우리 편이 힘이 나요' },
  ],
});
noteInput(inputKind);

// ---------- 메뉴 서랍 ----------
function setMenuMsg(text) { $('menu-msg').textContent = text; }
function openMenu() {
  if (!stateLoaded || overlays.any()) return;
  setMenuMsg('');
  renderGoal();
  renderSettings();
  $('me-armor').textContent = `🛡 방어력 ${currentArmor()} — 문제를 풀고 복습할수록 튼튼해져요.`;
  $('btn-review').classList.toggle('hidden', !canReview());
  overlays.show('menu-overlay');
  BQ.sound('click');
}
const closeMenu = () => overlays.hide('menu-overlay');
$('btn-menu').addEventListener('click', openMenu);
$('menu-close').addEventListener('click', closeMenu);
$('menu-overlay').addEventListener('click', (e) => { if (e.target === $('menu-overlay')) closeMenu(); }); // 바깥을 눌러도 닫힌다
overlays.define('menu-overlay', { close: closeMenu, key: (e) => { if (e.code !== 'KeyM') return false; closeMenu(); return true; } });
$('btn-review').addEventListener('click', () => { closeMenu(); showResult(); });
$('btn-armory').addEventListener('click', () => { closeMenu(); armory.open(); });
$('preview-level').addEventListener('change', () => setPreview(Number($('preview-level').value) || 0));

// 표정
document.querySelectorAll('#emote-picker .em').forEach((b) => {
  b.addEventListener('click', () => {
    closeMenu();
    engine.showEmote('me', b.dataset.e);
    if (socket.connected) socket.emit('p:emote', { e: b.dataset.e });
  });
});

// 처음 자리로 — 싸우다 도망치는 데 쓰지 않도록 3초 세고, 30초에 한 번만
const HOME_WAIT_MS = 3000, HOME_COOL_MS = 30000;
let homeAt = 0, homeReadyAt = 0;
$('btn-home').addEventListener('click', () => {
  const wait = Math.ceil((homeReadyAt - Date.now()) / 1000);
  if (homeAt || wait > 0) { setMenuMsg(homeAt ? '🏠 곧 처음 자리로 가요' : `🏠 ${wait}초 뒤에 다시 쓸 수 있어요`); return; }
  homeAt = Date.now() + HOME_WAIT_MS;
  closeMenu();
});
function tickHome(now) {
  if (!homeAt) return;
  if (now < homeAt) { setTimer('home', `🏠 ${Math.ceil((homeAt - now) / 1000)}초 뒤 처음 자리로 가요`); return; }
  homeAt = 0;
  homeReadyAt = now + HOME_COOL_MS;
  setTimer('home', null);
  engine.respawn();
}

// 설정
function renderSettings() {
  const s = BQ.settings.get();
  document.querySelectorAll('[data-set]').forEach((b) => {
    b.setAttribute('aria-checked', String(s[b.dataset.set]));
    b.querySelector('.sw').textContent = s[b.dataset.set] ? '켜짐' : '꺼짐';
  });
  $('set-speed').value = s.sensitivity;
}
document.querySelectorAll('[data-set]').forEach((b) => {
  b.addEventListener('click', () => {
    BQ.settings.set({ [b.dataset.set]: !BQ.settings.get()[b.dataset.set] });
    BQ.sound('click');
  });
});
$('set-speed').addEventListener('input', () => BQ.settings.set({ sensitivity: Number($('set-speed').value) }));
function applySettings() {
  renderSettings();
  combat.setCalm(calm());
  if (!engine) return;
  const s = BQ.settings.get();
  engine.setReducedMotion(s.reduceMotion);
  engine.setSensitivity(s.sensitivity);
}
addEventListener('bq-settings', applySettings);

// 도움말 · 클래식 화면
const closeHelp = () => overlays.hide('help-overlay');
$('btn-help').addEventListener('click', () => { closeMenu(); overlays.show('help-overlay'); });
$('help-close').addEventListener('click', closeHelp);
$('help-x').addEventListener('click', closeHelp);
overlays.define('help-overlay', { close: closeHelp });
$('btn-classic').addEventListener('click', () => ask({
  title: '📄 클래식 화면으로 갈까요?',
  text: '3D 없이 글자로 문제를 푸는 화면이에요. 점수와 푼 문제는 그대로예요.',
  ok: '클래식 화면으로', cancel: '여기 있을래요',
  onOk: () => { location.href = 'play.html'; },
}));

// ---------- 접속 QR (튕겼을 때 재접속·친구 초대) ----------
function joinUrl() {
  // 현재 페이지 기준 랜딩(index)으로 ?code= 를 붙인 접속 주소. 정적 사이트는 맵도 링크로 알려야 한다.
  const map = STATIC && mapKey !== 'classic' ? '&map=' + encodeURIComponent(mapKey) : '';
  return new URL('./?code=' + encodeURIComponent(session.code || '') + map, location.href).href;
}
const closeQr = () => overlays.hide('qr-overlay');
$('btn-qr').addEventListener('click', () => {
  if (overlays.any()) return;
  $('qr-code').textContent = session.code || '------';
  $('qr-canvas').classList.toggle('hidden', !BQ.makeQR($('qr-canvas'), joinUrl(), { scale: 6 })); // 못 그리면 코드만 보여준다
  overlays.show('qr-overlay');
  BQ.sound('click');
});
$('qr-close').addEventListener('click', closeQr);
overlays.define('qr-overlay', { close: closeQr });

// ---------- 가방 (코인 / 장식 블록 / 모자·펫 장착) ----------
function wearables(kind, defs, worn) {
  const keys = inventory.cosmetics.filter((c) => c.startsWith(kind + ':')).map((c) => c.slice(kind.length + 1)).filter((k) => defs[k]);
  if (!keys.length) return `<div class="muted" style="grid-column:1/-1">복습 선물로 ${kind === 'hat' ? '모자를' : '펫을'} 모아 봐요!</div>`;
  return keys.map((k) => `<button class="bag-item ${worn === k ? 'sel' : ''}" type="button" data-wear="${k}" aria-pressed="${worn === k}">
      <span class="bag-chip" style="background:${hexColor(defs[k].color)}"></span>
      <div class="bag-nm">${BQ.esc(defs[k].label)}${worn === k ? ' ✓' : ''}</div>
    </button>`).join('');
}
function renderBag() {
  $('bag-coins').textContent = `⭐ 코인 ${BQ.fmt(coinBalance())}개`;
  $('bag-decors').innerHTML = DECOR_TYPES.map((t) => {
    const n = inventory.decors[t] || 0;
    return `<div class="bag-item ${n ? '' : 'none'}">${DECOR_INFO[t].emoji}<div class="bag-cnt">${n}개</div><div class="bag-nm">${DECOR_INFO[t].label}</div></div>`;
  }).join('');
  $('bag-hats').innerHTML = wearables('hat', HAT_DEFS, inventory.hat);
  $('bag-pets').innerHTML = wearables('pet', PET_DEFS, inventory.pet);
}
// 쓰기/벗기 → 엔진 반영 + 친구들에게 알림
function wear(kind, ev) {
  const b = ev.target.closest('[data-wear]');
  if (!b) return;
  inventory[kind] = inventory[kind] === b.dataset.wear ? null : b.dataset.wear;
  engine.setStyle('me', { hat: inventory.hat, pet: inventory.pet });
  emitWorld('p:style', { hat: inventory.hat, pet: inventory.pet });
  BQ.sound('click');
  renderBag();
  const again = $(kind === 'hat' ? 'bag-hats' : 'bag-pets').querySelector(`[data-wear="${b.dataset.wear}"]`);
  if (again) again.focus({ preventScroll: true });
}
$('bag-hats').addEventListener('click', (ev) => wear('hat', ev));
$('bag-pets').addEventListener('click', (ev) => wear('pet', ev));
const closeBag = () => overlays.hide('bag-overlay');
$('btn-bag').addEventListener('click', () => { closeMenu(); renderBag(); overlays.show('bag-overlay'); });
$('bag-close').addEventListener('click', closeBag);
overlays.define('bag-overlay', { close: closeBag });

// iOS/크롬 오디오 잠금 해제 (첫 사용자 제스처)
function unlockOnce() {
  BQ.unlockAudio();
  removeEventListener('pointerdown', unlockOnce);
  removeEventListener('keydown', unlockOnce);
}
addEventListener('pointerdown', unlockOnce);
addEventListener('keydown', unlockOnce);

// 걸으면서 다른 손가락으로 누르면 click이 오지 않는 기기가 있어 누르는 순간에 반응한다
function onPress(el, fn) {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); });
  el.addEventListener('click', (e) => { if (e.detail === 0) fn(); });
}

// ---------- 목표 칩 · 문제 열기 버튼 ----------
function tickObjective() {
  if (quiz && !allAnswered()) {
    const total = quiz.questions.length, done = answeredCount();
    const t = engine.nextQuiz();
    const height = t && t.dy > 3 ? ' · 위쪽 ⬆' : t && t.dy < -3 ? ' · 아래쪽 ⬇' : '';
    renderObjective({
      bearing: t ? t.bearing : null, emoji: '❓',
      title: t ? `${t.index + 1}번 문제 · ${Math.round(t.dist)}칸` : '문제 블록을 찾아요',
      detail: `${total}개 중 ${done}개${height}`,
      label: total - done > 1 ? '누르면 다른 문제를 가리켜요' : '',
    });
  } else if (quiz) {
    renderObjective({ emoji: '🏁', title: '모두 풀었어요!', detail: '복습하러 가기 ▶', label: '누르면 결과와 다시 볼 개념을 보여줘요' });
  } else if (canReview()) {
    renderObjective({ emoji: '📚', title: '선생님을 기다리는 중', detail: '자유 놀이 · 눌러서 복습하기', label: '누르면 다시 볼 개념을 보여줘요' });
  } else {
    renderObjective({ emoji: '⏳', title: '선생님을 기다리는 중', detail: '자유 놀이' });
  }
}
onPress($('objective'), () => {
  if (!stateLoaded || overlays.any()) return;
  if (quiz && !allAnswered()) { engine.cycleQuizTarget(); BQ.sound('click'); tickObjective(); }
  else if (canReview()) showResult();
});
let nearQuiz = null;
const promptBtn = document.querySelector('#quiz-prompt button');
function tickPrompt() {
  const near = overlays.any() ? null : engine.nearestQuizBlock();
  nearQuiz = near && lastQuiz && lastQuiz.questions[near.index] && stateOf(near.index) !== 'hidden' ? near.index : null;
  $('quiz-prompt').style.display = nearQuiz === null ? 'none' : 'block';
  if (nearQuiz === null) return;
  const n = nearQuiz + 1;
  const text = (myAnswers[nearQuiz] ? `📚 ${n}번 복습하기` : myPending[nearQuiz] ? `💡 ${n}번 다시 풀기` : `❓ ${n}번 문제 풀기`) + (byTouch() ? '' : ' (E)');
  if (promptBtn.textContent !== text) promptBtn.textContent = text;
}
function openNear() { if (nearQuiz !== null && !overlays.any()) tryOpenQuiz(nearQuiz); }
onPress(promptBtn, openNear);

// ---------- 연결 안내 ----------
let netStatus = '';
let peers = null;          // 정적 사이트에서만: {teacher, students}
let emptyT = null, emptyDismissed = false, offlineT = null;
async function startSolo() {
  // 정적 사이트의 혼자 체험 — 새 자리로 들어가고, 원래 자리는 첫 화면의 '이어서 하기'에 남는다
  try {
    const code = window.BQShim.SOLO_CODE;
    const res = await fetch('api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: session.name, avatar: session.avatar }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    const seat = { classId: data.classId, studentId: data.student.id, secret: data.student.secret, code, name: data.student.name || session.name, avatar: session.avatar };
    persistCombat();
    const seats = readStore('bq_seats', []);
    const rest = (Array.isArray(seats) ? seats : []).filter((s) => s && s.studentId !== seat.studentId && s.studentId !== session.studentId);
    writeStore('bq_seats', [seat, session, ...rest].slice(0, 30));
    writeStore('bq_student', seat);
    location.reload();
  } catch { toast('혼자 체험을 열지 못했어요. 첫 화면에서 다시 해 봐요', 2800, { kind: 'class' }); }
}
const soloButton = () => (STATIC && !solo ? [{ label: '🌱 혼자 체험하기', run: startSolo }] : []);
function checkEmptyRoom() {
  clearTimeout(emptyT);
  if (!STATIC || solo) return;
  const empty = netStatus === 'connected' && peers && !peers.teacher && peers.students === 0 && !quiz;
  if (!empty) { notice.hide('empty'); return; }
  if (emptyDismissed || notice.isOpen('empty')) return;
  // 선생님 기기가 잠깐 끊긴 것일 수 있어 조금 기다렸다가 알린다
  emptyT = setTimeout(() => {
    notice.show('empty', `이 코드(${session.code})에 아직 아무도 없어요. 코드를 다시 확인해 볼까요?`,
      [{ label: '⌨️ 코드 다시 입력', main: true, run: () => { location.href = './?code='; } }, ...soloButton()],
      () => { emptyDismissed = true; });
  }, 7000);
}
function onNetStatus(status) {
  netStatus = status;
  setNetChip(status);
  clearTimeout(offlineT);
  if (status === 'connected') notice.hide('offline');
  if (status === 'offline') {
    notice.show('offline', '우리 반에 연결하지 못했어요. 지금은 혼자 놀 수 있고, 연결되면 바로 이어져요.',
      [{ label: '🔄 다시 연결', main: true, run: () => location.reload() }, ...soloButton()]);
  }
  checkEmptyRoom();
}

// ---------- 상태 로드 / 재동기화 ----------
function dropSession() {
  try { localStorage.removeItem('bq_student'); } catch { /* 무시 */ }
  const seats = readStore('bq_seats', []);
  if (Array.isArray(seats)) writeStore('bq_seats', seats.filter((s) => s && s.studentId !== session.studentId));
}
async function fetchState() {
  const qs = new URLSearchParams({ classId: session.classId, studentId: session.studentId, secret: session.secret || '' });
  const { res, data } = await request(`api/student/state?${qs}`);
  if (res.status === 404) {
    // 학급이나 학생 기록이 없어졌을 때만 저장된 자리를 버린다
    dropSession();
    location.href = `./?code=${encodeURIComponent(session.code || '')}&why=seat`; // 첫 화면이 까닭을 알려 준다
    return null;
  }
  if (!res.ok || !data.student) throw new Error(data.error || '상태를 불러오지 못했어요.');
  return data;
}

function applyState(data, { silent } = {}) {
  me = data.student;
  settings = { ...settings, ...data.settings };
  solo = Boolean(data.solo);
  $('solo-preview').classList.toggle('hidden', !solo);
  takeInventory(data.inventory);
  if (oldCombatRecord) {
    // 주운 코인을 저장하지 않던 예전 기록: 쓴 코인이 가진 코인보다 많으면 영영 0개가 되므로 한 번만 맞춘다
    coinsSpent = Math.min(coinsSpent, inventory.coins + localCoins);
    oldCombatRecord = false;
    persistCombat();
  }
  engine.setStyle('me', { hat: inventory.hat, pet: inventory.pet });
  engine.setArmor(currentArmor());
  renderTop(); renderCoins(); renderHotbar(); renderCombat();
  renderClassName(data);
  takeBoard(data.leaderboard);

  const active = data.activeQuiz;
  if (active && lastQuiz && lastQuiz.id === active.id) {
    // 같은 퀴즈 — 풀고 있는 화면은 건드리지 않고 기록만 맞춘다
    quiz = active;
    lastQuiz = active;
    myAnswers = { ...myAnswers, ...data.myAnswers };
    myPending = { ...myPending, ...data.pending };
    for (const i of Object.keys(myAnswers)) delete myPending[i];
    if (openQ && openQ.quiz.id === active.id) openQ.quiz = active;
    drawQuizBlocks();
  } else if (active) {
    startNewQuiz(active, data.myAnswers, data.pending, { intro: silent });
  } else if (quiz) {
    // 끊긴 사이 퀴즈가 끝났다
    if (data.reviewQuiz && data.reviewQuiz.id === quiz.id) myAnswers = { ...myAnswers, ...data.reviewAnswers };
    endQuiz();
  } else if (data.reviewQuiz) {
    const same = lastQuiz && lastQuiz.id === data.reviewQuiz.id;
    adoptReview(data.reviewQuiz, same ? { ...myAnswers, ...data.reviewAnswers } : data.reviewAnswers);
  } else drawQuizBlocks();
  checkEmptyRoom();
  if (silent) return;

  // 처음 들어왔을 때
  if (!quiz) { startHintsIfFirst(); return; }
  if (!answeredCount() && !Object.keys(myPending).length) { showIntro(); return; }
  const remain = quiz.questions.length - answeredCount();
  if (remain > 0) toast(`❓ 문제가 ${remain}개 남았어요. 이어서 풀어 봐요!`, 3000, { key: 'quiz', kind: 'class' });
  startHintsIfFirst();
}
// 새 퀴즈를 받는다. 이전 퀴즈 화면은 정리한다.
function startNewQuiz(q, answers, pending, { intro }) {
  if (openQ) closeQuizOverlay({ silent: true });
  resultAfterClose = false;
  if (overlays.isOpen('result-overlay')) overlays.hide('result-overlay');
  adoptQuiz(q, answers, pending);
  checkEmptyRoom();
  if (intro && !answeredCount()) { BQ.sound('start'); showIntro(); }
}

// 상태를 받아 오는 사이 퀴즈가 시작·종료되면 낡은 응답이므로 다시 받는다
let quizSeq = 0;
async function refreshState({ silent } = {}) {
  const at = quizSeq;
  const data = await fetchState();
  if (!data) return; // 자리가 없어짐 — 첫 화면으로 이동 중
  if (at !== quizSeq) { await refreshState({ silent }); return; }
  applyState(data, { silent });
}
const resync = () => refreshState({ silent: true }).catch(() => { /* 다음 연결 때 다시 맞춘다 */ });

// ---------- 게임 시작 (엔진 생성 + 소켓 연결 + 이벤트 배선) ----------
function startGame(data) {
  // 엔진: 서버가 알려준 맵으로 생성한다
  mapKey = data.mapKey || 'classic';
  engine = createEngine({
    canvas: $('game-canvas'),
    classSeed: hashStr(session.classId),
    avatarKey: session.avatar,
    playerName: session.name,
    mapKey: data.mapKey || 'classic',
  });
  applySettings();

  // ---------- 컨트롤 ----------
  let looked = 0;
  controls = createControls({
    canvas: $('game-canvas'),
    joystickEl: $('joy'),
    knobEl: $('joy-knob'),
    jumpBtn: $('btn-jump'),
    actionBtn: $('btn-act'),
    rollBtn: $('btn-roll'),
    dashBtn: $('btn-dash'),
    callbacks: {
      move: (x, y) => { engine.setMove(x, y); moveHeld = Boolean(x || y); },
      jump: () => engine.jump(),
      jumpHold: (v) => engine.setJumpHeld(v), // 꾹 누르면 난다 (제트팩 연료, 기운 차례로 쓴다)
      drag: (dx, dy) => {
        engine.rotateCamera(dx, dy);
        looked += Math.abs(dx) + Math.abs(dy);
        if (looked > 80) hints.did('look');
      },
      tap: (x, y) => useToolAt(x, y),
      action: () => {
        const slot = SLOTS[selectedSlot].id;
        if (slot === 'gun') doShoot();
        else if (slot === 'bomb') doBomb();
        else if (slot === 'firework') doFirework();
        else if (slot === 'block' || slot === 'decor') doPlace(null); // 버튼 = 정면에 놓기
        else useToolAt(innerWidth / 2, innerHeight / 2);
      },
      actionHold: (on) => engine.setFiring(on && SLOTS[selectedSlot].id === 'gun'), // 누르고 있으면 이어서 쏜다
      roll: () => engine.roll(),
      dash: () => engine.dash(),
      nextGun,
      slot: (i) => selectSlot(i),
      interact: openNear,
      menu: openMenu,
      inputKind: noteInput,
      // 키보드로 걷기 시작하면 화면 조이스틱을 치운다 (마우스만 쓰는 전자칠판에는 남겨 둔다)
      keyMove: () => document.documentElement.classList.add('keys-move'),
    },
  });

  // ---------- 엔진 콜백 ----------
  engine.setOnBombExploded((pos, destroyed) => {
    emitBomb(pos, destroyed);
    // 폭탄으로 부순 상자도 전리품을 준다 (곡괭이/총과 동일한 규칙, 최대 2개)
    destroyed.filter((d) => d.type === 'crate').slice(0, 2).forEach(() => grantLoot());
  });
  engine.setOnProjectileHit((hit) => {
    const type = engine.removeBlock(hit.key);
    if (type) {
      emitWorld('w:break', { key: hit.key });
      if (type === 'crate') grantLoot();
    }
  });

  // ---------- 아이템 줍기 ----------
  const gotItem = (msg) => toast(msg, 1800, { key: 'loot', kind: 'reward' });
  engine.on('itemPickup', (type, def) => {
    if (type === 'boots') { engine.setSpeedBoost(10000); gotItem(`${def.emoji} 10초 동안 빨라져요!`); }
    else if (type === 'gun') { inv.ammo += 8; combat.pickup('탄약 +8', 'gun'); }
    else if (type === 'bomb') { inv.bombs += 2; combat.pickup('폭탄 +2', 'bomb'); }
    else if (type === 'gem') { inv.blocks += 6; combat.pickup('블록 +6', 'block'); }
    else if (type === 'jet') { engine.addJetFuel(6); gotItem(`${def.emoji} 제트팩 연료 +6초! 점프를 꾹 눌러요`); }
    else if (type === 'firework') { const n = gainFireworks(2); combat.pickup(n ? `폭죽 +${n}` : '폭죽 가득!', 'firework'); }
    else if (type === 'coin') {
      localCoins += Date.now() < goldenUntil ? 2 : 1; // 코인 2배 시간
      BQ.sound('coin');
      renderCoins();
    }
    renderHotbar();
    persistSoon();
  });

  // ---------- 월드 이벤트 ----------
  const today = new Date().toDateString();
  if (chests.map !== mapKey || chests.day !== today) chests = { map: mapKey, day: today, opened: [] };
  engine.markTreasuresOpened(chests.opened);
  engine.on('treasureOpen', (index) => {
    chests.opened.push(index);
    localCoins += 15;
    const rockets = gainFireworks(2);
    renderCoins();
    renderHotbar();
    persistCombat(); // 바로 새로고침해도 또 열리지 않게 곧장 저장한다
    BQ.sound('reward');
    toast(`🎁 보물상자를 찾았어요! 코인 +15${rockets ? `, 폭죽 +${rockets}` : ''}`, 2600, { key: 'loot', kind: 'reward' });
  });
  engine.on('animalTouch', (kind) => {
    BQ.sound(kind); // 'chicken' | 'pig'
    // 하트 파티클
    engine.burst(engine.player.pos.clone().add(new engine.THREE.Vector3(0, 1.6, 0)), 0xff6b9d, 10, 0.6);
  });
  engine.on('meteor', () => toast('🌠 유성이 떨어졌어요!', 2400, { kind: 'tip' }));

  // ---------- 전투: 좀비 처치 / 피격 / 쓰러짐 ----------
  holdGun();
  engine.setArmor(currentArmor());
  engine.on('trigger', () => doShoot(undefined, undefined, true));
  engine.on('zombieKilled', ({ level, points, name }) => {
    if (preview) return;
    killCount += 1;
    // 물리치면 코인도 준다 (강한 좀비일수록 많이) → 코인으로 총을 강화한다
    const coinGain = KILL_COINS[level] || 2;
    localCoins += coinGain;
    persistSoon();
    renderCoins();
    if (level <= 2) toast(`⚔️ ${name} 물리치기 성공! 코인 +${coinGain}`, 1800, { key: 'kill', kind: 'reward' }); // 강한 좀비만 알림
    awardKill(level, points);
  });
  let warnedAt = 0;
  engine.on('zombieWarning', () => {
    dangerAt = Date.now();
    if (Date.now() - warnedAt < 8000) return;
    warnedAt = Date.now();
    toast('⚠️ 좀비가 달려들어요! 옆으로 피해요', 1600, { key: 'fight', kind: 'danger' });
  });
  engine.on('playerHurt', ({ bearing }) => { renderCombat(); combat.hurt({ bearing }); });
  engine.on('zombieHit', (hit) => {
    lastKill = hit.kill && Number.isFinite(hit.x) ? { x: hit.x, y: hit.y } : null; // 바로 이어 오는 zombieKilled가 쓴다
    combat.hit(hit);
  });
  engine.on('playerDown', () => {
    toast('💫 쓰러졌어요. 안전한 곳에서 다시 시작해요', 2400, { key: 'fight', kind: 'danger' });
    BQ.sound('wrong');
    renderCombat();
  });
  engine.on('combo', ({ n, word }) => { combat.combo(n); if (word) combat.word(word); });
  engine.on('dodged', () => combat.word('회피 성공!'));
  engine.on('counter', () => combat.word('반격! ×2'));
  engine.on('rankUp', tellRank);
  engine.on('festival', renderCombat); // 얼마나 남았는지는 '축제 힘' 타이머가 보여 준다
  // ---------- 쿵쿵 대왕 ----------
  // 싸우는 동안의 도움말은 체력 띠 안에 적는다 (따로 띄우면 머리의 왕관을 가린다)
  engine.on('bossWarn', ({ name }) => toast(`👣 쿵… 쿵… ${name}이 오고 있어요!`, 4000, { key: 'boss', kind: 'boss' }));
  engine.on('bossArrive', () => toast('👑 왕관이 약해요! 동그라미는 피해요', 4000, { key: 'boss', kind: 'boss', note: combat.bossNote }));
  engine.on('bossLeave', ({ reason }) => { if (reason === 'down') toast('👣 쿵쿵 대왕이 돌아갔어요. 곧 다시 올 거예요', 2600, { key: 'boss', kind: 'boss' }); });
  engine.on('bossGuard', ({ why }) => toast(why === 'shelter' ? '🛡 막혔어요! 나가서 쏘거나 문제 풀기' : '🎆 폭죽은 조금 뒤에 다시 통해요', 3000, { key: 'boss', kind: 'boss', note: combat.bossNote }));
  engine.on('bossDefeat', () => {
    if (preview) { toast('🏆 쿵쿵 대왕을 물리쳤어요!', 3000, { key: 'boss', kind: 'boss' }); return; }
    localCoins += BOSS_COINS;
    const rockets = gainFireworks(BOSS_FIREWORKS);
    renderCoins();
    renderHotbar();
    persistCombat();
    BQ.sound('reward');
    toast(`🏆 쿵쿵 대왕을 물리쳤어요! 코인 +${BOSS_COINS}${rockets ? `, 폭죽 +${rockets}` : ''}`, 5000, { key: 'boss', kind: 'boss' });
    if (!calm()) engine.launchFirework();
    awardKill(BQCore.BOSS_LEVEL, BQCore.KILL_POINTS[BQCore.BOSS_LEVEL]);
  });
  renderCombat();
  // 탄약은 조금씩 다시 찬다 (최대 50) — 아이템과 문제 보상은 바로 채워진다
  setInterval(() => {
    if (inv.ammo < 50) { inv.ammo += 1; renderHotbar(); }
  }, 1500);

  // ---------- 달리기 기록 ----------
  engine.on('courseStart', () => {
    courseStartAt = Date.now();
    toast('🏁 달리기 시작! 꼭대기 금빛 고리까지 달려요', 2200, { key: 'course', kind: 'reward' });
    BQ.sound('start');
  });
  engine.on('courseCancel', () => { courseStartAt = 0; setTimer('course', null); });
  engine.on('courseEnd', (sec) => {
    courseStartAt = 0;
    setTimer('course', null);
    const recordKey = `bq_course_best_${session.studentId}_${mapKey}`;
    const best = Number(readStore(recordKey, 0));
    if (!best || sec < best) {
      writeStore(recordKey, sec);
      toast(`🏁 ${sec.toFixed(1)}초! ✨ 내 최고 기록이에요`, 2800, { key: 'course', kind: 'reward' });
      BQ.sound('levelup');
    } else {
      toast(`🏁 ${sec.toFixed(1)}초 (내 최고 기록 ${best.toFixed(1)}초)`, 2600, { key: 'course', kind: 'reward' });
      BQ.sound('correct');
    }
  });
  engine.on('crowned', () => {
    toast('👑 왕관을 찾았어요!', 2400, { key: 'course', kind: 'reward' });
    BQ.sound('crown');
  });

  // ---------- 3D 화면이 끊겼을 때 ----------
  let lostT = null;
  engine.on('contextLost', () => {
    const show = (ok) => ask({ title: '🖼️ 화면을 다시 그리는 중이에요', text: ok ? '오래 걸리면 아래 버튼을 눌러 주세요. 점수는 그대로예요.' : '잠깐만 기다려 주세요. 점수는 그대로예요.', ok, onOk: () => location.reload() });
    show(null);
    clearTimeout(lostT);
    lostT = setTimeout(() => show('다시 열기'), 5000);
  });
  engine.on('contextRestored', () => { clearTimeout(lostT); overlays.hide('confirm-overlay'); });

  // ---------- 존 배경음 ----------
  engine.onZoneChange((zoneKey) => BQ.music.start(zoneKey));
  BQ.music.start(engine.getPlayerZone()); // 시작 존 음악 (오디오 잠금 해제 후 자동 시작)

  // ---------- 서버 연동 ----------
  socket = io();
  if (!STATIC) onNetStatus('connecting');
  socket.on('net:status', ({ status }) => onNetStatus(status)); // 정적 사이트가 보내 준다
  socket.on('room:peers', (p) => { peers = p; checkEmptyRoom(); });
  socket.on('disconnect', () => {
    if (STATIC) return;
    onNetStatus('reconnecting');
    offlineT = setTimeout(() => onNetStatus('offline'), 15000);
  });
  socket.on('connect', () => {
    if (!STATIC) onNetStatus('connected');
    const p = engine.player;
    socket.emit('join', {
      classId: session.classId, role: 'student',
      studentId: session.studentId, secret: session.secret, mode: 'world',
      x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw,
    });
    // 재접속이라면 끊긴 사이 놓친 퀴즈 시작/종료/답안 상태를 다시 맞춘다
    if (stateLoaded) resync();
  });
  const addFriend = (p) => {
    engine.addRemote(p.id, p);
    // 가만히 서 있는 친구는 움직임을 보내지 않는다 → 알려 준 자리에 바로 세운다
    if (Number.isFinite(p.x) && Number.isFinite(p.z)) engine.updateRemote(p.id, { x: p.x, y: p.y || 0, z: p.z, yaw: p.yaw || 0, anim: 'idle' });
    if (p.hat || p.pet) engine.setStyle(p.id, { hat: p.hat || null, pet: p.pet || null });
  };
  socket.on('world:state', ({ diffs, players }) => {
    engine.applyDiffs(diffs);
    for (const p of players || []) if (p.id !== session.studentId) addFriend(p);
  });
  socket.on('p:join', (p) => {
    if (p.id === session.studentId) return;
    addFriend(p);
    toast(`👋 ${p.name} 친구가 들어왔어요`, 1500, { key: 'join', kind: 'tip' });
  });
  socket.on('p:leave', ({ id }) => engine.removeRemote(id));
  socket.on('p:move', (m) => {
    if (m.id === session.studentId) return;
    engine.updateRemote(m.id, m);
  });
  socket.on('p:emote', ({ id, e }) => {
    if (id === session.studentId) return;
    engine.showEmote(id, e);
  });
  socket.on('p:level', ({ id, lv }) => engine.setRemoteLevel(id, lv));
  socket.on('p:fest', ({ id, x, y, z }) => { if (id !== session.studentId) engine.friendFirework({ x, y, z }); });
  socket.on('p:style', ({ id, hat, pet }) => {
    if (id === session.studentId) return;
    engine.setStyle(id, { hat: hat || null, pet: pet || null });
  });
  socket.on('w:break', ({ key, by }) => {
    if (by === session.studentId) return;
    // 원격 파괴도 파괴 가능한 블록만 허용 (조작된 클라이언트가 바닥을 지우지 못하게)
    const t = engine.blocks.get(key);
    if (t && BLOCK_TYPES[t].breakable) engine.removeBlock(key);
  });
  socket.on('w:place', ({ key, type, by }) => {
    if (by === session.studentId) return;
    engine.placeBlock(key, type); // 내 몸과 겹치면 엔진의 끼임 탈출 로직이 위로 밀어낸다
  });
  socket.on('w:reject', ({ key }) => {
    // 서버가 설치를 거부(한도 초과/장식 재고 없음) — 로컬 블록을 되돌리고 재고 반환
    const t = engine.blocks.get(key);
    if (t) {
      engine.removeBlock(key);
      if (DECOR_TYPES.includes(t)) inventory.decors[t] = (inventory.decors[t] || 0) + 1;
      else inv.blocks += 1;
      renderHotbar();
      persistSoon();
    }
    toast('🧱 지금은 여기에 놓을 수 없어요', 1800, { key: 'tool' });
  });
  socket.on('w:bomb', ({ x, y, z, keys, by, more }) => {
    if (by === session.studentId) return;
    const diffs = {};
    for (const k of keys || []) diffs[k] = { removed: true };
    engine.applyDiffs(diffs);
    if (more) return; // 같은 폭발의 이어지는 묶음 — 연출은 첫 묶음에서 이미 했다
    engine.showExplosion(new engine.THREE.Vector3(x, y, z), (keys || []).length > 80 ? 4.6 : undefined); // 많이 부서졌으면 TNT만큼 크게
  });
  socket.on('p:shoot', (s) => {
    if (s.id === session.studentId) return;
    engine.shootFrom(new engine.THREE.Vector3(s.x, s.y, s.z), new engine.THREE.Vector3(s.dx, s.dy, s.dz), { remote: true, id: s.id, level: s.level || 1, golden: s.golden === true, gun: s.gun || 1 });
  });

  // ---------- 퀴즈 알림 ----------
  socket.on('quiz:launched', ({ quiz: q, launchId: id }) => {
    // 다시 연결될 때마다 같은 퀴즈가 또 올 수 있다 — 풀던 화면을 그대로 둔다
    if (quiz && quiz.id === q.id) { launchId = id || launchId; return; }
    if (id && id === launchId) return;
    launchId = id || null;
    quizSeq += 1;
    if (lastQuiz && lastQuiz.id === q.id) {
      startNewQuiz(q, myAnswers, myPending, { intro: false }); // 끝낸 퀴즈를 이어서 다시 연 경우: 내 기록은 그대로
      toast('❓ 퀴즈를 이어서 풀 수 있어요!', 2600, { key: 'quiz', kind: 'class' });
    } else startNewQuiz(q, {}, {}, { intro: true });
    resync(); // 다른 화면에서 이미 푼 답이 있으면 받아 온다
  });
  socket.on('quiz:updated', ({ quiz: q }) => {
    if (!lastQuiz || lastQuiz.id !== q.id) return;
    lastQuiz = q;
    if (quiz) quiz = q;
    if (openQ && openQ.quiz.id === q.id) {
      if (!q.questions[openQ.index]) closeQuizOverlay({ silent: true });
      else {
        openQ.quiz = q;
        if (!openQ.done && !sending) renderQuestion();
      }
    }
    drawQuizBlocks();
    resync(); // 선생님이 정답을 고쳤다면 다시 채점된 기록을 받는다
  });
  socket.on('quiz:closed', ({ quizId }) => {
    if (!quiz || quiz.id !== quizId) return;
    quizSeq += 1;
    launchId = null;
    endQuiz();
  });
  socket.on('leaderboard:update', (b) => {
    const mine = b.rankings.find((r) => r.id === session.studentId);
    if (mine) {
      // 정적 사이트의 순위표는 친구들 기기의 옛 기록일 수 있어 내 점수를 내리지 않는다
      me.points = STATIC ? Math.max(me.points, mine.points) : mine.points;
      me.battlePoints = Math.max(me.battlePoints || 0, mine.battlePoints || 0);
      renderTop();
    }
    takeBoard(b);
  });

  // ---------- 학급 관리 알림 ----------
  // 저장 공간이 없으면 정적 사이트의 기록이 이 창에만 남는다 — 모르고 닫지 않게 한 번 알려 준다
  addEventListener('bq-storage', storageFull);
  if (window.bqStorageFull) storageFull();
  socket.on('class:settings', (d) => {
    settings = { ...settings, ...d.settings };
    renderRanking();
    if (d.className) renderClassName(d);
  });
  socket.on('student:renamed', ({ name }) => {
    if (!name || name === session.name) return;
    session.name = name;
    writeStore('bq_student', session);
    const seats = readStore('bq_seats', []);
    if (Array.isArray(seats)) writeStore('bq_seats', seats.map((s) => (s && s.studentId === session.studentId ? { ...s, name } : s)));
    $('me-name').textContent = name;
    toast(`✏️ 선생님이 닉네임을 바꿨어요: ${name}`, 3200, { kind: 'class' });
  });
  socket.on('student:kicked', () => {
    dropSession();
    ask({ title: '교실에서 나왔어요', text: '선생님이 이 자리를 정리했어요. 코드를 다시 넣으면 들어올 수 있어요.', ok: '첫 화면으로', onOk: () => { location.href = './'; } });
  });
  let nextMap = null, mapGoAt = 0, mapLimit = 0;
  // 문제나 결과를 읽는 중이면 닫을 때까지(길어도 1분) 기다렸다가 옮겨 간다
  function tickMap(now) {
    if (!nextMap) return;
    if (overlays.any() && now < mapLimit) { mapGoAt = 0; return; }
    if (!mapGoAt) {
      mapGoAt = now + 1500;
      toast('🗺️ 선생님이 맵을 바꿨어요! 새 월드로 이동해요', 1500, { kind: 'class' });
    } else if (now >= mapGoAt) {
      try { sessionStorage.setItem('bq_map_reload', nextMap); } catch { /* 무시 */ }
      nextMap = null;
      location.reload();
    }
  }
  socket.on('world:map', ({ mapKey: next } = {}) => {
    // 선생님이 맵을 바꿈 — 새 맵으로 다시 연다. 같은 맵 때문에 두 번 열지는 않는다.
    if (!next || next === nextMap) return;
    nextMap = null;
    if (next === mapKey) return; // 지금 맵으로 되돌렸다
    try { if (sessionStorage.getItem('bq_map_reload') === next) return; } catch { /* 무시 */ }
    nextMap = next;
    mapGoAt = 0;
    mapLimit = Date.now() + 60000;
  });
  try { if (sessionStorage.getItem('bq_map_reload') === mapKey) sessionStorage.removeItem('bq_map_reload'); } catch { /* 무시 */ }

  // ---------- 내 위치 보내기 ----------
  // 걷기 시작·멈춤은 바로, 걷는 동안에는 소켓이 정한 간격(없으면 0.1초)으로 보낸다
  let last = { x: 0, y: 0, z: 0, yaw: 0, anim: '' }, lastAt = 0;
  setInterval(() => {
    if (!socket.connected) return;
    const p = engine.player, now = Date.now();
    const anim = p.moving ? 'walk' : 'idle';
    const moved = Math.abs(p.pos.x - last.x) > 0.02 || Math.abs(p.pos.y - last.y) > 0.02
      || Math.abs(p.pos.z - last.z) > 0.02 || Math.abs(p.yaw - last.yaw) > 0.05;
    if (anim === last.anim && (!moved || now - lastAt < (socket.sendInterval || 100) - 10)) return;
    last = { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, anim };
    lastAt = now;
    socket.emit('p:move', last);
  }, 50);

  // ---------- 매 프레임: 기운·겨눔 괄호·쿵쿵 대왕 ----------
  engine.onTick(() => {
    if (overlays.any()) return;
    const moves = engine.getMoves(), b = engine.bossInfo();
    combat.stamina(moves);
    const held = engine.lockInfo();
    if (held && held.boss) { held.name = ''; held.maxHp = 0; } // 대왕의 이름과 체력은 위쪽 막대가 이미 보여 준다
    combat.lock(held);
    combat.boss(b);
    combat.bossArrow(b && !b.seen ? b.bearing : null);
    if (moves.state !== 'none') tips.did(moves.state);
  });

  // ---------- 화면 갱신 (체력·목표 화살표·문제 버튼·타이머) ----------
  let walkFrom = null, goldenShown = false;
  setInterval(() => {
    const now = Date.now();
    renderCombat();
    tickObjective();
    tickPrompt();
    tickHome(now);
    tickMap(now);
    // 첫 안내의 '걸어 보기'는 실제로 두 칸쯤 움직여야 끝난다
    if (moveHeld && hints.active()) {
      const p = engine.player.pos;
      if (!walkFrom) walkFrom = { x: p.x, z: p.z };
      else if (Math.hypot(p.x - walkFrom.x, p.z - walkFrom.z) > 1.8) hints.did('move');
    }
    if (!overlays.any() && !news.busy() && !engine.bossInfo()) tips.tick(100, !hints.active() && nearQuiz === null); // 가려진 동안은 시간도 멈춘다
    const fuel = engine.getJetFuel();
    $('fuel-bar').classList.toggle('hidden', fuel <= 0.05);
    $('fuel-fill').style.width = `${Math.min(100, (fuel / 12) * 100)}%`;
    if (courseStartAt) setTimer('course', `⏱ ${((now - courseStartAt) / 1000).toFixed(1)}초`);
    if (SLOTS[selectedSlot].id === 'gun') { const at = engine.aimSpot(); combat.crosshair({ at, onTarget: at && at.zombie ? at : null }); }
    const boost = engine.getBulletBoost();
    if (boost > 0 !== goldenShown) { goldenShown = boost > 0; renderHotbar(); }
    setTimer('boost', boost > 0 ? `✨ 황금 총알 ${Math.ceil(boost)}초` : null);
    const party = engine.getParty();
    setTimer('party', party > 0 ? `🎆 축제 힘 ${Math.ceil(party)}초` : null);
    setTimer('golden', goldenUntil > now ? `⭐ 코인 2배 ${Math.ceil((goldenUntil - now) / 1000)}초` : null);
  }, 100);

  // 5분마다 30초 동안 코인 2배
  setInterval(() => {
    goldenUntil = Date.now() + 30000;
    toast('⭐ 30초 동안 코인이 2배예요!', 2600, { kind: 'reward' });
    BQ.sound('reward');
  }, 300000);

  // 초기 상태 반영 → 로딩 화면 해제
  stateLoaded = true;
  applyState(data);
  // 정적 사이트는 접속 직후 친구들의 기록이 차례로 모인다. 다 모인 뒤부터 늘어난 것만 축하한다.
  setTimeout(() => { goalSettled = true; engine.setClassStage(goalStage); }, STATIC && !solo ? 15000 : 0);
  syncControlLock();
  $('loading-overlay').classList.add('hidden');

  // 개발/디버그용 훅 (콘솔에서 월드 조작 가능)
  window.bqDebug = {
    engine,
    get quiz() { return quiz; },
    get inv() { return inv; },
    get inventory() { return inventory; },
    get guns() { return guns(); },
    get socket() { return socket; },
    openQuiz: (i) => tryOpenQuiz(i),
  };
}

// ---------- 부팅 ----------
(async () => {
  if (!session) return; // 첫 화면으로 이동 중
  let data;
  for (let attempt = 0; ; attempt++) {
    try {
      data = await fetchState();
      break;
    } catch {
      // 일시적 네트워크 오류 — 저장된 자리를 지우지 않고 재시도
      $('loading-msg').textContent = attempt < 4 ? '📡 우리 반에 연결하는 중이에요…' : '📡 연결이 오래 걸려요. 인터넷이 켜져 있는지 봐 주세요. 계속 다시 해 보고 있어요.';
      await new Promise((r) => setTimeout(r, Math.min(3000, 500 * (attempt + 1))));
    }
  }
  if (!data) return; // 첫 화면으로 이동 중
  try {
    startGame(data);
  } catch (err) {
    // 월드 생성 실패(3D 미지원 기기 등)는 다시 시도해도 같으므로 재시도하지 않고 알린다
    console.error(err);
    window.bqBootFailed('⚠️ 3D 월드를 만들지 못했어요. 다시 시도해도 안 되면 다른 브라우저나 기기로 들어와 주세요.');
  }
})();
