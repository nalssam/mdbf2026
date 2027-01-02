// 무기고 — 총 8종을 구경하고, 사고, 강화하고, 골라 드는 창.
// 코인을 쓰고 저장하는 일은 main.js가 한다. 여기서는 지금 상태를 물어 그리고, 누른 것을 알려 주기만 한다.
import { slotIcon, pips } from './hud.js';
import { GUNS, MAX_STEP, gunOf, gunStats, stepCost, buyBlock } from './guns.js';

// 막대 세 개: 한 번 쏠 때의 힘 · 빠르기 · 밀쳐내기. 총끼리 차이가 몇십 배라 제곱근으로 줄여 담는다
const BARS = [
  ['힘', (s) => s.damage * s.pellets],
  ['빠르기', (s) => 1 / s.cooldown],
  ['밀쳐내기', (s) => s.knock * s.pellets],
].map(([name, of]) => ({ name, of, best: Math.max(...GUNS.map((g) => of(gunStats(g.id, MAX_STEP)))) }));
const fill = (bar, stats) => Math.max(4, Math.min(100, Math.round(Math.sqrt(bar.of(stats) / bar.best) * 100)));
const ammoText = (n) => (n < 1 ? `하나로 ${Math.round(1 / n)}발` : n > 1 ? `한 발에 ${n}개` : '한 발에 하나');

// 못 누르는 버튼도 누를 수는 있게 두고, 누르면 까닭(off)을 알려 준다
const button = (act, label, { off = '', cls = '', cost = 0 } = {}) => `<button type="button" class="btn ${cls}" data-act="${act}"${off && ` aria-disabled="true" data-why="${off}"`}>${label}${cost ? `<small>코인 ${cost}개</small>` : ''}</button>`;
const short = (need, coins) => (coins < need ? `⭐ 코인이 ${need - coins}개 더 필요해요. 문제를 풀면 모을 수 있어요` : '');

// 상태 { owned: {총 번호: 단계}, now, level, coins, golden }와 보고 있는 총 번호 → 화면 글 (DOM을 모르는 순수 함수)
export function armoryView({ owned, now, level, coins, golden = false }, pick) {
  const list = GUNS.map((g) => {
    const step = owned[g.id] || 0, far = !step && level < g.unlock;
    const state = step ? `${step}단계` : far ? `레벨 ${g.unlock}에 열려요` : `코인 ${g.price}개`;
    return `<button type="button" class="gun-tile${far ? ' lock' : ''}${g.id === now ? ' now' : ''}" data-gun="${g.id}" aria-pressed="${g.id === pick}"`
      + ` aria-label="${g.id}번 ${g.name}, ${state}${g.id === now ? ', 들고 있어요' : ''}">`
      + `<span class="ic">${slotIcon('gun', { gun: g.id, level: step || 1, golden: golden && Boolean(step) })}</span><span class="nm">${g.name}</span>`
      + (step ? pips(step) : `<span class="st">${far ? `🔒 Lv.${g.unlock}` : `⭐${g.price}`}</span>`) + '</button>';
  }).join('');

  const g = gunOf(pick), step = owned[g.id] || 0, stats = gunStats(g.id, step || 1);
  const next = step && step < MAX_STEP ? gunStats(g.id, step + 1) : null;
  const bars = BARS.map((bar) => {
    const on = fill(bar, stats), up = next ? fill(bar, next) : on;
    return `<span>${bar.name}</span><span class="gun-bar" role="img" aria-label="100 중 ${on}${up > on ? `, 강화하면 ${up}` : ''}">`
      + (up > on ? `<i class="up" style="width:${up}%"></i>` : '') + `<i style="width:${on}%"></i></span>`;
  }).join('');

  let tip, btns;
  if (!step) {
    const block = buyBlock({ owned, now }, g.id, level, coins);
    tip = block === 'level' ? `🔒 레벨 ${g.unlock}부터 살 수 있어요 (지금 레벨 ${level}). 문제를 풀면 레벨이 올라요!` : '사고 나면 5단계까지 강화할 수 있어요.';
    btns = button('buy', '사기', { cls: 'gold', cost: g.price, off: block === 'level' ? `🔒 아직 잠겨 있어요. 레벨 ${g.unlock}부터 살 수 있어요` : short(g.price, coins) });
  } else {
    const cost = stepCost(g.id, step + 1);
    tip = next
      ? `⬆ ${step + 1}단계가 되면 힘 ${Math.round(BARS[0].of(stats))} → ${Math.round(BARS[0].of(next))}${next.perk ? `\n✨ ${next.perk}` : ''}`
      : '🏆 가장 높은 단계예요!' + (stats.perk ? ` ✨ ${stats.perk}` : '');
    btns = (g.id === now ? button('equip', '✓ 들고 있어요', { off: '벌써 들고 있어요' }) : button('equip', '손에 들기', { cls: 'grass' }))
      + (next ? button('upgrade', '강화하기', { cls: 'gold', cost, off: short(cost, coins) }) : '');
  }
  const gun = `<div class="gun-top"><span class="ic">${slotIcon('gun', { gun: g.id, level: step || 1, golden: golden && Boolean(step) })}</span>`
    + `<div><h3>${g.name}</h3>${g.desc}</div></div>`
    + `<div class="gun-bars">${bars}<span>탄약</span><span>${ammoText(stats.ammo)}</span></div>`;
  return { list, gun, tip, btns };
}

// root = #armory-overlay. overlays = hud.js의 겹쳐 뜨는 화면 관리자 (초점·Esc·조작 잠금을 맡는다)
// getState()는 armoryView의 상태를 준다. buy·upgrade·equip(총 번호)은 바꾸고 나서 보여 줄 말을 돌려준다
export function createArmory(root, { getState, buy, upgrade, equip, overlays }) {
  const [list, gun, msg, btns, coins, close] = ['list', 'gun', 'msg', 'btns', 'coins', 'close'].map((k) => root.querySelector('#armory-' + k));
  const acts = { buy, upgrade, equip };
  let pick = 1;
  // said = 방금 한 일이나 못 하는 까닭. 없으면 다음 단계 안내를 보여준다
  function render(said = '') {
    const s = getState(), view = armoryView(s, pick);
    const at = root.contains(document.activeElement) ? document.activeElement.dataset : {};
    coins.textContent = `⭐ ${s.coins.toLocaleString('ko-KR')}`;
    list.innerHTML = view.list; gun.innerHTML = view.gun; btns.innerHTML = view.btns;
    msg.textContent = said || view.tip;
    // 다시 그려도 키보드 초점이 누르던 자리에 남는다
    const again = at.gun ? list.querySelector(`[data-gun="${at.gun}"]`) : at.act && (btns.querySelector(`[data-act="${at.act}"]`) || btns.querySelector('button'));
    if (again) again.focus({ preventScroll: true });
  }
  function choose(id) { pick = id; render(); }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-gun], [data-act]');
    if (!b) return;
    if (b.dataset.gun) choose(Number(b.dataset.gun));
    else render(b.dataset.why || acts[b.dataset.act](pick) || '');
  });
  const hide = () => overlays.hide(root.id);
  close.addEventListener('click', hide);
  overlays.define(root.id, {
    close: hide,
    key(e) { // 숫자 키로도 고른다
      const n = /^(?:Digit|Numpad)([1-8])$/.exec(e.code);
      if (n) choose(Number(n[1]));
      return Boolean(n);
    },
  });
  return {
    render, close: hide,
    open() { pick = getState().now; render(); overlays.show(root.id); },
  };
}
