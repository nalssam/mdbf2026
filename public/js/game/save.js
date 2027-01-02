// 이 기기에 남기는 전투 기록 — 총, 주운 코인, 탄약·폭탄 수, 오늘 연 보물상자.
// 예전 기록이나 망가진 기록을 읽어도 놀이가 멈추지 않고, 읽을 수 있는 것은 살린다.
import { cleanGuns } from './guns.js';

export const MAX_STOCK = 9999;
const count = (v, dflt) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : dflt);

// raw = 저장소에서 읽은 것, stock = 처음 갖고 시작하는 도구 수. 기록이 없으면 처음 상태를 준다
export function parseCombat(raw, stock) {
  const c = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null, r = c || {}, had = r.inv && typeof r.inv === 'object' ? r.inv : {};
  const inv = {};
  for (const k of Object.keys(stock)) inv[k] = Math.min(MAX_STOCK, count(had[k], stock[k]));
  const ch = r.chests;
  return {
    arms: cleanGuns(r.guns, r.gunLevel), // 예전 기록의 총 단계는 불꽃 소총의 단계가 된다
    killCount: count(r.killCount, 0),
    coinsSpent: count(r.coinsSpent, 0),
    localCoins: count(r.localCoins, 0),
    old: Boolean(c) && c.localCoins === undefined, // 주운 코인을 저장하지 않던 예전 기록인지
    chests: ch && Array.isArray(ch.opened) ? { map: String(ch.map || ''), day: String(ch.day || ''), opened: ch.opened } : { map: '', day: '', opened: [] },
    inv,
  };
}
// 저장할 모양. 총은 내 것(arms)만 적는다 — 성장 미리보기에서 빌린 총은 여기 오지 않는다
export function combatRecord({ arms, killCount, coinsSpent, localCoins, inv, chests }) {
  return { guns: arms, gunLevel: arms.owned[1], killCount, coinsSpent, localCoins, inv, chests };
}
