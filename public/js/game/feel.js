// 맞히는 느낌의 규칙 — 겨눔 붙이기, 급소, 피해 셈, 콤보, 멈칫, 밀쳐내기, 몸짓 (3D를 모르는 순수 계산)
// 시간은 모두 dt로만 흘러요. 문제를 읽는 동안 엔진이 부르지 않으면 그대로 멈춰요.
const RAD = Math.PI / 180;
// range = 좀비를 붙잡는 거리, boss = 대왕을 붙잡는 거리, cone = 바라보는 쪽에서 벌어진 각, sticky = 붙은 뒤에 더 봐주는 각, side = 코앞에서 옆으로 봐주는 칸
export const LOCK = { range: 25, boss: 42, cone: 12 * RAD, sticky: 4 * RAD, side: 0.9, slack: 3 };
export const COMBO = { sec: 2.5, words: { 10: '좋아요!', 25: '멋져요!', 50: '대단해요!' } };
export const STOP = { slow: 0.06, gap: 0.28, kill: 50, min: 45, max: 90 }; // 멈칫하는 동안의 빠르기, 다음 멈칫까지의 사이(초), 길이(ms)
export const FEST = { radius: 24, heal: 0.5, party: 15, power: 1.5, dazzle: 6, boss: 5, beacon: 15, wait: 3 }; // 축제 폭죽 (칸·비율·초)
export const METEOR = { fall: 6, radius: 4, damage: 45, more: 5, most: 120 }; // 별똥 착지: 여섯 칸 넘게 떨어졌을 때, 더 높으면 더 세게
export const AURA = { every: 4, radius: 6, push: 3 }; // 신의 기운

const BODY = 1.85; // 크기 1인 좀비의 키
// 몸의 위쪽 3분의 1이면 급소
export const critAt = (y, feet, scale = 1) => y >= feet + BODY * scale * 2 / 3;
// 겨눔 도움은 급소 바로 아래를 노려요 — 급소는 스스로 잘 겨눈 사람의 몫이에요
export const ASSIST_TOP = 1.1;

// 배수를 모두 곱한 피해. 숫자로 보여 주니 늘 1 이상의 정수예요
export function hitDamage(base, { power = 1, golden = false, party = false, crit = 0, frozen = 1, boost = 1 } = {}) {
  return Math.max(1, Math.round(base * power * (golden ? 2 : 1) * (party ? FEST.power : 1) * (crit || 1) * frozen * boost));
}

// 내가 입는 피해. 방어력은 그만큼 덜어 주지만 절반 아래로는 줄이지 못해요 — 방어력이 높아도 피하는 보람이 있어야 해요
export const woundOf = (dmg, armor = 0) => Math.max(1, Math.round(Math.max(dmg * 0.5, dmg - armor)));

// 붙잡을 적 고르기. list = [{id, angle, side, dist, far}], held = 지금 붙잡은 id, sees(id) = 벽에 가리지 않았는지(비싸서 꼭 필요할 때만 물어요)
// 한번 붙으면 겨눔 범위를 조금 벗어날 때까지 놓지 않아요 → 두 적 사이에서 괄호가 왔다 갔다 하지 않아요
export function pickLock(list, held, sees = () => true) {
  const inside = (c, slack) => c.dist <= c.far + (slack ? LOCK.slack : 0) && (c.angle <= LOCK.cone + (slack ? LOCK.sticky : 0) || (c.angle < Math.PI / 2 && Math.abs(c.side) <= LOCK.side));
  const now = held === null || held === undefined ? null : list.find((c) => c.id === held);
  if (now && inside(now, true) && sees(now.id)) return now.id;
  const score = (c) => c.angle + c.dist * 0.012;
  for (const c of list.filter((o) => o !== now && inside(o, false)).sort((a, b) => score(a) - score(b))) if (sees(c.id)) return c.id;
  return null;
}

// 콤보: 2.5초 안에 이어 맞히면 쌓여요
export function createCombo() {
  let n = 0, left = 0;
  return {
    get n() { return n; },
    update(dt) { if (left > 0 && (left -= dt) <= 0) n = 0; },
    hit() { n++; left = COMBO.sec; return COMBO.words[n] || null; }, // 10·25·50번째면 한마디
    get pitch() { return 1 + Math.min(n, 24) * 0.03; },
  };
}

// 방아쇠: 쏜 지 얼마나 됐는지. 누르고 쏠 때는 넘친 시간을 다음 발로 이어서, 느린 기기에서도 1초에 나가는 수가 같아요
export function createTrigger() {
  let since = 9;
  return {
    tick(dt) { since += dt; },
    left: (sec) => Math.max(0, sec - since),
    ready: (sec) => since >= sec - 1e-6,
    fire(hold = 0) { since = hold && since - hold < hold ? Math.max(0, since - hold) : 0; }, // 오래 쉬었다 쏘면 넘친 시간은 버려요 (두 발이 겹쳐 나가지 않게)
  };
}

// 명중 한 번의 멈칫(ms). stop = 총의 멈칫, share = 그 총의 한 발 가운데 맞은 몫(산탄)
export function stopFor({ stop = 0, share = 1, kill = false }) {
  const ms = Math.max(kill ? STOP.kill : 0, share >= 0.5 ? stop : 0);
  return ms ? Math.max(STOP.min, Math.min(STOP.max, ms)) : 0;
}
// 밀려나는 거리(칸): 덩치가 클수록 덜 밀려요
export const knockOf = (knock, scale = 1) => Math.min(4, knock / Math.pow(Math.max(0.5, scale), 1.6));
// 맞은 지 t초 뒤의 키 배율: 납작 눌렸다가 길게 튀어 오르고 가라앉아요
export const SQUASH_SEC = 0.36;
export const squashAt = (t, strong = 1) => (t >= SQUASH_SEC ? 1 : 1 - 0.3 * strong * Math.cos(t * 19) * Math.exp(-t * 8));

// 구르기 그림: p(0~1)에서 몸이 돈 각과 웅크린 정도. 한 바퀴를 돌고 끝에서 펴며 일어나요
export function tumbleAt(p, out = {}) {
  const q = Math.max(0, Math.min(1, p));
  out.turn = Math.PI * 2 * q * (1.5 - 0.5 * q);
  out.tuck = Math.min(1, q * 6, (1 - q) * 4);
  return out;
}
