// 손에 든 도구 — 내 캐릭터, 친구 캐릭터, 1인칭 화면이 함께 써요
// 엔진 순서: animateCharacter가 팔을 흔든 다음 pose()를 불러 물건 든 팔을 덮어써요
import * as VOX from './voxel.js';
import { buildGunModel, holdOfGun } from './gun-models.js';

const USE_SEC = { pickaxe: 0.34, block: 0.26, bomb: 0.42, firework: 0.6 }; // 한 번 쓰는 동작의 길이
const models = new Map(); // 같은 총은 한 번만 만들어 돌려 써요
function modelOf(key, kind, look) {
  if (!models.has(key)) models.set(key, kind === 'gun' ? buildGunModel(look.gun, look.level, { golden: look.golden }) : VOX.buildTool(kind, look));
  return models.get(key);
}

export function createHands(batch, { armR, armL }, camera = null) {
  const st = VOX.createHoldState(), vs = VOX.createHoldState();
  let key = '', hold = null, body = null, view = null, near = false;
  let useSec = 0, useT = 0, kick = 0;
  // kind 'gun'이면 look = {gun: 총 번호(1~8), level: 단계(1~5), golden}. 총·단계·색이 그대로면 아무것도 하지 않아서 자주 불러도 돼요
  function set(kind, look = {}) {
    const next = !kind ? '' : kind === 'gun' ? `gun${look.gun || 1}.${look.level || 1}${look.golden ? 'g' : ''}` : kind === 'block' ? `block${look.color}|${look.top}` : kind;
    if (next === key) return;
    key = next;
    batch.remove(body); batch.remove(view);
    body = view = null; useSec = kick = 0;
    armR.rotation.y = armR.rotation.z = armL.rotation.y = armL.rotation.z = 0; // 빈손이면 팔을 다시 내려요
    hold = kind === 'gun' ? holdOfGun(look.gun, look.level) : kind ? VOX.holdOf(kind) : null;
    if (!hold) return;
    const model = modelOf(next, kind, look);
    body = batch.add(model, { shadow: null }); armR.add(body.node);
    if (camera) { view = batch.add(model, { shadow: null }); camera.add(view.node); view.node.visible = false; }
  }
  // aim = 총을 겨눈 정도(0~1), first = 1인칭 화면인지
  function pose(dt, aim = 0, first = false, aspect = 1.6) {
    if (!hold) return;
    kick = Math.max(0, kick - dt * 5.5);
    if (useSec && (useT += dt / useSec) >= 1) useSec = 0;
    const use = hold.swing ? (useSec ? useT : 0) : aim, back = kick * kick;
    VOX.holdPose(st, hold, use, back, armR.rotation.x);
    armR.rotation.set(st.armR[0], st.armR[1], st.armR[2]);
    if (st.two) armL.rotation.set(st.armL[0], st.armL[1], st.armL[2]);
    body.node.position.fromArray(st.pos); body.node.quaternion.fromArray(st.quat);
    near = Boolean(view) && first;
    if (!view) return;
    view.node.visible = near;
    if (!near) return;
    VOX.holdView(vs, hold, aspect, use, back);
    view.node.position.fromArray(vs.pos); view.node.quaternion.fromArray(vs.quat); view.node.scale.setScalar(vs.scale);
  }
  // 총구의 월드 자리를 out에 적어요. 총을 들고 있지 않으면 false
  function muzzle(out) {
    const inst = near ? view : body;
    if (!inst || !inst.model.muzzle) return false;
    const m = inst.model.muzzle;
    inst.node.updateWorldMatrix(true, false);
    inst.node.localToWorld(out.set(m.x, m.y, m.z));
    return true;
  }
  return {
    set, pose, muzzle,
    use() { if (hold && hold.swing) { useSec = USE_SEC[key] || USE_SEC.block; useT = 0; } },
    recoil(k = 1) { kick = k; },
    get key() { return key; }, get near() { return near; },
  };
}
