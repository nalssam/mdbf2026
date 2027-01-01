// 총 8종 × 5단계 — 값과 규칙만 있어요 (그림은 gun-models.js, 날아가는 판정은 shots.js)
// 균형: 좀비 하나에게 주는 1초 피해는 같은 단계 불꽃 소총(1초 3.5발)의 0.8~1.6배 안에서, 늦게 열리는 총일수록 위쪽이에요
export const MAX_STEP = 5;
export const FROZEN_DAMAGE = 1.5; // 꽁꽁 언 적이 받는 피해 배수

export const GUNS = [
  { id: 1, key: 'rifle', name: '불꽃 소총', desc: '어디서나 믿음직해요', unlock: 1, price: 0, kind: 'bolt', color: 0xf6ac3e },
  { id: 2, key: 'shotgun', name: '화염 산탄포', desc: '가까이에서 여러 알을 뿜고 멀리 밀쳐내요', unlock: 5, price: 30, kind: 'pellets', color: 0xe8663a },
  { id: 3, key: 'rapid', name: '기관총', desc: '누르고 있으면 쉬지 않고 나가요', unlock: 10, price: 50, kind: 'rapid', color: 0xffcf59 },
  { id: 4, key: 'ice', name: '얼음총', desc: '느리게 만들고, 여러 번 맞히면 꽁꽁 얼려요', unlock: 15, price: 70, kind: 'ice', color: 0x83d3d9 },
  { id: 5, key: 'sniper', name: '관통 저격총', desc: '한 줄로 선 적을 모두 꿰뚫어요', unlock: 25, price: 100, kind: 'pierce', color: 0x52b799 },
  { id: 6, key: 'thunder', name: '번개총', desc: '옆에 있는 적에게 번개가 옮겨 가요', unlock: 35, price: 130, kind: 'chain', color: 0xa98fdc },
  { id: 7, key: 'rocket', name: '로켓포', desc: '크게 터지고 블록도 부숴요', unlock: 50, price: 180, kind: 'rocket', color: 0xc64937 },
  { id: 8, key: 'star', name: '별빛포', desc: '굵은 별빛이 모두 꿰뚫고 터져요', unlock: 80, price: 260, kind: 'star', color: 0xfff0b8 },
];
export const gunOf = (id) => GUNS[id - 1] || GUNS[0];

// 적지 않은 값의 기본. 배열로 적은 값은 단계별(1~5), 하나로 적은 값은 모든 단계가 같아요
//  damage 한 알의 피해 · spread 옆 알이 벌어지는 각(라디안) · cooldown 누르고 있을 때 발 사이(초) · tap 눌러 쏠 때의 사이(초) · ammo 한 발에 쓰는 탄약
//  knock 한 알이 미는 거리(칸) · pierce 꿰뚫는 적의 수 · chain 더 튀는 수(chainRange 칸 안, chainDamage 배) · slow 느려지는 비율(slowSec 초)
//  freeze 얼리는 초(freezeHits 번 맞히면) · radius 폭발 반지름(splash = 곁의 적이 받는 피해 비율) · stop 묵직한 명중의 멈칫(ms) · shake 0~1
//  zoom 겨눌 때 확대 · crit 급소 배수 · speed 블록/초 · pad 맞는 폭 여유(칸)
const BASE = { damage: 12, pellets: 1, spread: 0, cooldown: 1 / 3.5, tap: null, ammo: 1, knock: 0.35, pierce: 0, chain: 0, chainRange: 7, chainDamage: 0.6, slow: 0, slowSec: 2, freeze: 0, freezeHits: 3, radius: 0, splash: 0, stop: 0, shake: 0.15, zoom: 1, crit: 1.5, speed: 140, pad: 0, perk: '' };
const TABLE = {
  1: { damage: [12, 18, 26, 36, 50], tap: 0, knock: [0.35, 0.35, 0.55, 0.55, 0.8], perk: ['', '', '밀쳐내기 세게', '', '밀쳐내기 더 세게'] }, // 눌러 쏘는 빠르기는 예전처럼 막지 않아요
  2: { damage: [6, 9, 10, 14, 19], pellets: [7, 7, 9, 9, 9], spread: 0.055, cooldown: 0.85, knock: [0.4, 0.4, 0.4, 0.4, 0.65], stop: 55, shake: 0.5, perk: ['', '', '알갱이 +2', '', '강풍 밀쳐내기'] },
  3: { damage: [5, 8, 12, 16, 20], cooldown: [1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 11], ammo: [1 / 3, 1 / 3, 1 / 4, 1 / 4, 1 / 4], knock: 0.08, shake: 0.06, perk: ['', '', '탄약 하나로 4발', '', '더 빠른 연사'] },
  4: { damage: [15, 22, 32, 44, 60], cooldown: 0.4, knock: 0.12, slow: 0.45, freeze: [2, 2, 2.8, 2.8, 2.8], freezeHits: [3, 3, 3, 3, 2], shake: 0.12, perk: ['', '', '더 오래 얼려요', '', '두 번이면 꽁꽁'] },
  5: { damage: [52, 78, 112, 157, 185], cooldown: [1, 1, 1, 1, 0.85], knock: 1.2, pierce: 99, stop: 70, shake: 0.55, zoom: 1.35, crit: [1.5, 1.5, 1.8, 1.8, 1.8], speed: 260, perk: ['', '', '급소 피해 ×1.8', '', '빠른 장전'] },
  6: { damage: [27, 40, 58, 80, 112], cooldown: 0.5, knock: 0.25, chain: [3, 3, 4, 4, 5], chainRange: [7, 7, 7, 7, 9], shake: 0.25, perk: ['', '', '번개 갈래 +1', '', '더 멀리, 갈래 +1'] },
  7: { damage: [72, 108, 156, 216, 300], cooldown: 1.2, ammo: [3, 3, 3, 3, 2], knock: 2.4, radius: [2.6, 2.6, 3.2, 3.2, 3.2], splash: 1, stop: 90, shake: 1, speed: 70, pad: 0.2, perk: ['', '', '더 큰 폭발', '', '탄약 2개만 써요'] },
  8: { damage: [39, 59, 85, 118, 164], cooldown: 0.6, ammo: 2, knock: 0.9, pierce: 99, radius: [1.8, 1.8, 2.6, 2.6, 2.6], splash: [0.5, 0.5, 0.5, 0.5, 0.8], stop: 60, shake: 0.5, pad: 0.45, perk: ['', '', '별 폭발 넓게', '', '별 폭발 세게'] },
};
const STATS = {};
for (const { id } of GUNS) STATS[id] = [1, 2, 3, 4, 5].map((step) => {
  const s = { ...BASE };
  for (const [k, v] of Object.entries(TABLE[id])) s[k] = Array.isArray(v) ? v[step - 1] : v;
  if (s.tap === null) s.tap = s.cooldown;
  return Object.freeze(s);
});

const whole = (v, lo, hi, dflt) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, Math.floor(Number(v)))) : dflt);
export const cleanStep = (step) => whole(step, 1, MAX_STEP, 1);
// 미리 만들어 둔 표에서 꺼내요 — 쏠 때마다 불러도 쓰레기가 생기지 않아요 (고칠 수 없는 객체)
export const gunStats = (id, step = 1) => STATS[gunOf(id).id][cleanStep(step) - 1];

// 좀비 하나에게 모두 맞혔을 때의 1초 피해 (급소는 빼고, 얼음총은 얼렸다 녹는 한 바퀴의 평균)
export function dpsOf(id, step) {
  const s = gunStats(id, step), rate = s.pellets / s.cooldown;
  if (!s.freeze) return s.damage * rate;
  const cold = Math.floor(s.freeze / s.cooldown + 1e-6);
  return s.damage * rate * (s.freezeHits + cold * FROZEN_DAMAGE) / (s.freezeHits + cold);
}

// 그 총으로 1분쯤 싸워서 낼 수 있는 피해 — 1단계 불꽃 소총의 몇 배인지. 탄약 100발과 쏘는 시간 60초 가운데 먼저 바닥나는 쪽을 따라요
// 쿵쿵 대왕의 체력을 정할 때 써요 (boss.js bossHp)
const fightDamage = (id, step) => { const s = gunStats(id, step); return Math.min(100 / s.ammo * s.damage * s.pellets, 60 * dpsOf(id, step)); };
export const mightOf = (id, step) => fightDamage(id, step) / fightDamage(1, 1);

// ---------- 무기고 규칙 ----------
const COSTS = [0, 0, 25, 50, 90, 150], RIFLE_COSTS = [0, 0, 20, 45, 80, 140]; // 첫 총은 예전 값 그대로
// next 단계로 올리는 값. 없는 단계면 Infinity — 코인이 아무리 많아도 살 수 없어요
export const stepCost = (id, next) => (next >= 2 && next <= MAX_STEP ? (id === 1 ? RIFLE_COSTS : COSTS)[next] : Infinity);
// 저장된 값 → { owned: {총 번호: 단계}, now: 든 총 }. 예전 저장(gunLevel)은 1번 총의 단계가 되고, 가진 것은 절대 줄지 않아요
export function cleanGuns(saved, oldGunLevel = 1) {
  const had = (saved && typeof saved === 'object' && saved.owned) || {}, owned = {};
  for (const { id } of GUNS) { const step = whole(had[id], 0, MAX_STEP, 0); if (step) owned[id] = step; }
  owned[1] = Math.max(owned[1] || 1, cleanStep(oldGunLevel));
  const now = whole(saved && saved.now, 1, GUNS.length, 1);
  return { owned, now: owned[now] ? now : 1 };
}
// 못 사는 까닭: 'none' 없는 총 | 'owned' 이미 가짐 | 'level' 레벨 부족 | 'coins' 코인 부족 | null 살 수 있음
export function buyBlock(state, id, level, coins) {
  const g = GUNS[id - 1];
  return !g ? 'none' : state.owned[id] ? 'owned' : level < g.unlock ? 'level' : coins < g.price ? 'coins' : null;
}
export const canBuy = (state, id, level, coins) => buyBlock(state, id, level, coins) === null;
export const canUpgrade = (state, id, coins) => Boolean(state.owned[id]) && coins >= stepCost(id, state.owned[id] + 1);
// 가진 총 가운데 다음 번호 (하나뿐이면 그대로)
export function nextGunOf({ owned, now }) {
  const ids = Object.keys(owned).map(Number).sort((a, b) => a - b);
  return ids[(ids.indexOf(now) + 1) % ids.length];
}
// 성장 미리보기에서 빌려주는 총: 그 레벨에 열린 총 전부. 25레벨마다 한 단계씩 높다
export function lendGuns(level) {
  const open = GUNS.filter((g) => g.unlock <= level), step = cleanStep(1 + Math.floor(level / 25));
  return { owned: Object.fromEntries(open.map((g) => [g.id, step])), now: open[open.length - 1].id };
}
