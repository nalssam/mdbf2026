// 성장 규칙 — 점수를 경험치로 바꾸고 레벨·칭호·능력치를 정해요 (화면·3D를 모르는 순수 계산)
// 클래식 화면용 theme.js(모듈이 아닌 스크립트)에도 같은 식이 있어요. 한쪽을 고치면 tests/growth.test.mjs가 알려 줘요.
export const MAX_LEVEL = 100;
const num = (v) => Math.max(0, Number(v) || 0);

// 사냥 점수는 반만, 그것도 배움 점수 + 400까지만 쳐요 — 사냥만으로는 공부를 앞지를 수 없어요
export const xpOf = (points, battle = 0) => num(points) + 0.5 * Math.min(num(battle), num(points) + 400);
// 레벨 L이 되는 데 필요한 누적 경험치
export const xpForLevel = (L) => Math.round(12 * (Math.max(1, Math.min(MAX_LEVEL, L)) - 1) ** 1.75);
export function levelOf(points, battle = 0) {
  const xp = xpOf(points, battle);
  let L = 1;
  while (L < MAX_LEVEL && xpForLevel(L + 1) <= xp) L++;
  return L;
}
// pct = 이번 레벨에서 채운 정도(0~100), need = 다음 레벨까지 남은 경험치
export function progress(points, battle = 0) {
  const level = levelOf(points, battle), xp = xpOf(points, battle);
  if (level >= MAX_LEVEL) return { level, pct: 100, need: 0 };
  const from = xpForLevel(level), to = xpForLevel(level + 1);
  return { level, pct: Math.floor((xp - from) / (to - from) * 100), need: Math.ceil(to - xp) };
}

export const RANKS = [
  { from: 1, name: '새싹 모험가' }, { from: 10, name: '견습 모험가' }, { from: 20, name: '숲의 전사' }, { from: 30, name: '강철 기사' },
  { from: 40, name: '불꽃 용사' }, { from: 50, name: '영웅' }, { from: 60, name: '대영웅' }, { from: 70, name: '전설' },
  { from: 80, name: '신화' }, { from: 90, name: '반신' }, { from: 100, name: '블록의 신' },
];
const clampLevel = (level) => Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level) || 1)));
export const rankOf = (level) => Math.floor(clampLevel(level) / 10);
// size는 보이는 크기만 바꿔요 (부딪히는 몸은 그대로)
export function statsOf(level) {
  const L = clampLevel(level), k = (L - 1) / (MAX_LEVEL - 1);
  return {
    maxHp: Math.round(100 + 200 * k), power: 1 + 1.5 * k, stamina: Math.round(100 + 100 * k), size: 0.9 + 0.25 * k,
    airDash: L >= 20, meteor: L >= 50, aura: L >= 100, // 공중 대시 · 별똥 착지 · 신의 기운
  };
}
