// 총알 — 판정은 가슴에서 곧게 나아가고, 보이는 불꽃은 총구에서 같은 끝점까지 한 직선으로 이어요
import { gunStats } from './guns.js';

export const SHOT_SPEED = 140; // 근접 히트스캔급 속도 (블록/초)
export const SHOT_LIFE = 4.2;  // 사정거리 ≈ 580칸 — 맵 끝까지 날아가요
const RANGE = SHOT_SPEED * SHOT_LIFE;
const SIDE_RANGE = 70; // 산탄의 옆 알은 멀리 가면 어차피 흩어져서 일찍 사라져요 (가운데 알만 끝까지)

// blockHit(from, dir, max) → {dist, …} | null
// targetsHit(from, dir, max, pad, skip) → {t, z} | null : 가장 가까운 적 하나. skip(Set|null)에 든 적은 건너뛰어요 — 꿰뚫는 총이 뒤의 적을 찾을 때 써요
// near(at, radius, skip) → [{z, at}] : 번개가 옮겨 갈 곁의 적들 (벽 뒤의 적을 뺄지는 부르는 쪽이 정해요)
// onZombie(p, z, at, {damage, pelletIndex, pierced, chained, splash}) · onBlock(p, hit, at) · onRocket(p, at, {z, hit})
//  damage = 이 명중의 기본 피해(황금·레벨·급소 배수는 부르는 쪽이 곱해요), pierced·chained = 몇 번째로 꿰뚫고·튄 적인지
//  at = 맞은 자리 (함수가 끝나면 다시 쓰는 벡터예요)
export function createShots({ blockHit, zombieHit, targetsHit = zombieHit, near = () => [], vfx, onZombie, onBlock, onRocket = () => {} }) {
  const live = [];
  function fire(origin, dir, { from = origin, remote = false, level = 1, golden = false, gun = 1, stats = gunStats(gun, level), boost = 1 } = {}) { // boost = 이 한 발의 피해 배수 (반격이면 2)
    const d = dir.clone().normalize(), flat = Math.hypot(d.x, d.z), rx = flat > 1e-4 ? d.z / flat : 1, rz = flat > 1e-4 ? -d.x / flat : 0; // 옆 = 수평
    const ux = d.y * rz, uy = d.z * rx - d.x * rz, uz = -d.y * rx; // 위 = 나아가는 쪽 × 옆
    let first = null;
    for (let i = 0; i < stats.pellets; i++) {
      const v = d.clone();
      if (i) { // 가운데 알은 곧게, 나머지는 옆으로 넓은 부채꼴 — 늘 같은 모양이라 친구 화면과도 같아요
        const a = ((i - 0.5) / (stats.pellets - 1)) * Math.PI * 2, r = stats.spread * (i % 2 ? 1 : 0.6), s = Math.cos(a) * r, u = Math.sin(a) * r * 0.6;
        v.x += rx * s + ux * u; v.y += uy * u; v.z += rz * s + uz * u; v.normalize();
      }
      const p = {
        pos: origin.clone(), at: origin.clone(), dir: v, life: (i ? SIDE_RANGE : RANGE) / stats.speed, gone: 0, start: 0, end: 0, bolt: 0, from: null, to: null,
        hit: stats.pierce || stats.chain ? new Set() : null, burst: stats.pierce && stats.radius ? new Set() : null, pellet: i, remote, level, golden, gun, stats, boost,
      };
      live.push(p);
      draw(p, from);
      first = first || p;
    }
    return first;
  }
  // 앞을 미리 재서 진짜로 맞을 자리까지 선을 그어요. 총구보다 가까운 것을 맞히면 선 없이 번쩍임만 보여요
  function draw(p, from) {
    const range = p.life * p.stats.speed, b = blockHit(p.pos, p.dir, range);
    const z = p.remote || p.stats.pierce ? null : targetsHit(p.pos, p.dir, b ? b.dist : range, p.stats.pad, p.hit); // 꿰뚫는 총은 벽까지 그어요
    const left = z ? z.t : b ? b.dist : range, to = p.at.copy(p.pos).addScaledVector(p.dir, left);
    p.start = p.gone; p.end = p.gone + left;
    if (p.stats.radius && !p.stats.pierce) { p.from = from.clone(); p.to = to.clone(); } // 로켓 불꽃이 보이는 머리를 따라가게
    const len = from.distanceTo(to), ahead = (to.x - from.x) * p.dir.x + (to.y - from.y) * p.dir.y + (to.z - from.z) * p.dir.z;
    p.bolt = ahead > 0.4 ? vfx.bolt({ from, to, dist: len, speed: p.stats.speed * len / left, level: p.level, golden: p.golden, remote: p.remote, gun: p.gun, pellet: p.pellet }) : 0; // 머리가 판정과 같은 때에 닿아요
  }
  const spot = (p, along) => p.at.copy(p.pos).addScaledVector(p.dir, along);
  function finish(i, along) {
    const p = live[i];
    live.splice(i, 1);
    spot(p, along);
    if (p.bolt) vfx.endBolt(p.bolt, p.at);
    return p;
  }
  const hitOne = (p, z, at, more) => onZombie(p, z, at, { damage: p.stats.damage, pelletIndex: p.pellet, pierced: 0, chained: 0, splash: false, ...more });
  // 번개: 맞은 적에서 가장 가까운 적으로, 거기서 또 다음 적으로 — 한 발이 같은 적을 두 번 치지 않아요
  function chain(p) {
    const s = p.stats, from = p.at.clone();
    for (let n = 1; n <= s.chain; n++) {
      let best = null, far = s.chainRange;
      for (const e of near(from, s.chainRange, p.hit)) {
        const d = p.hit.has(e.z) ? Infinity : from.distanceTo(e.at);
        if (d <= far) { far = d; best = e; }
      }
      if (!best) return;
      p.hit.add(best.z); p.at.copy(best.at);
      if (vfx.chain) vfx.chain(from, p.at);
      from.copy(p.at);
      hitOne(p, best.z, p.at, { damage: s.damage * s.chainDamage, chained: n });
    }
  }
  // 별빛포: 맞은 자리 곁의 적도 조금 다쳐요 — 적이 몰려 있어도 한 발에 한 번만
  function splash(p) {
    const s = p.stats, at = p.at.clone();
    for (const e of near(at, s.radius, p.hit)) {
      if (p.hit.has(e.z) || p.burst.has(e.z)) continue;
      p.burst.add(e.z);
      hitOne(p, e.z, p.at.copy(e.at), { damage: s.damage * s.splash, splash: true });
    }
    p.at.copy(at);
  }
  // 한 걸음 나아가요. 총알이 끝났으면 true
  function advance(p, i, seg) {
    const s = p.stats, wall = blockHit(p.pos, p.dir, seg), rocket = s.radius > 0 && !s.pierce;
    while (!p.remote) { // 친구의 총알은 좀비를 맞히지 않아요
      const z = targetsHit(p.pos, p.dir, seg, s.pad, p.hit);
      if (!z || (wall && z.t >= wall.dist) || (p.hit && p.hit.has(z.z))) break;
      const pierced = p.hit ? p.hit.size : 0, last = pierced >= s.pierce;
      if (p.hit) p.hit.add(z.z);
      if (last) finish(i, z.t); else spot(p, z.t);
      if (rocket) { onRocket(p, p.at, { z: z.z, hit: null }); return true; }
      if (p.burst) splash(p);
      const at = s.chain ? p.at.clone() : p.at;
      hitOne(p, z.z, at, { pierced });
      if (s.chain) { p.at.copy(at); chain(p); }
      if (last) return true;
    }
    if (!wall) { p.pos.addScaledVector(p.dir, seg); p.gone += seg; return false; }
    finish(i, wall.dist);
    if (rocket) onRocket(p, p.at, { z: null, hit: wall });
    else { if (p.burst && !p.remote) splash(p); onBlock(p, wall, p.at); }
    return true;
  }
  function update(dt) {
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i];
      p.life -= dt;
      if (p.life <= 0) { finish(i, 0); continue; }
      // 아주 빠른 총알이 벽을 뚫고 지나가지 않도록 한 프레임의 이동을 잘게 나눠 검사해요
      const move = p.stats.speed * dt, steps = Math.max(1, Math.ceil(move / 1.5)), seg = move / steps;
      let done = false;
      for (let s = 0; s < steps && !done; s++) done = advance(p, i, seg);
      if (done) continue;
      if (p.gone > p.end + 1) draw(p, p.pos.clone()); // 겨눈 좀비가 비켜서 더 날아가면 선도 이어 가요
      if (p.from && vfx.rocketFlame) vfx.rocketFlame(p.at.lerpVectors(p.from, p.to, Math.min(1, (p.gone - p.start) / (p.end - p.start || 1))), p.dir);
    }
  }
  return { fire, update, get count() { return live.length; } };
}
