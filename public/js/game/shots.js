// 총알 — 판정은 가슴에서 곧게 나아가고, 보이는 불꽃은 총구에서 같은 끝점까지 한 직선으로 이어요
export const SHOT_SPEED = 140; // 근접 히트스캔급 속도 (블록/초)
export const SHOT_LIFE = 4.2;  // 사정거리 ≈ 580칸 — 맵 끝까지 날아가요
const RANGE = SHOT_SPEED * SHOT_LIFE;

// blockHit(from, dir, max) → {dist, …} | null, zombieHit(from, dir, max) → {t, z} | null
// onZombie·onBlock의 마지막 값은 맞은 자리 (함수가 끝나면 다시 쓰는 벡터예요)
export function createShots({ blockHit, zombieHit, vfx, onZombie, onBlock }) {
  const live = [];
  function fire(origin, dir, { from = origin, remote = false, level = 1, golden = false } = {}) {
    const p = { pos: origin.clone(), at: origin.clone(), dir: dir.clone().normalize(), life: SHOT_LIFE, gone: 0, end: 0, bolt: 0, remote, level, golden };
    live.push(p);
    draw(p, from);
    return p;
  }
  // 앞을 미리 재서 진짜로 맞을 자리까지 선을 그어요. 총구보다 가까운 것을 맞히면 선 없이 번쩍임만 보여요
  function draw(p, from) {
    const b = blockHit(p.pos, p.dir, RANGE), z = p.remote ? null : zombieHit(p.pos, p.dir, b ? b.dist : RANGE);
    const left = z ? z.t : b ? b.dist : RANGE, to = p.at.copy(p.pos).addScaledVector(p.dir, left);
    p.end = p.gone + left;
    const len = from.distanceTo(to), ahead = (to.x - from.x) * p.dir.x + (to.y - from.y) * p.dir.y + (to.z - from.z) * p.dir.z;
    p.bolt = ahead > 0.4 ? vfx.bolt({ from, to, dist: len, speed: SHOT_SPEED * len / left, level: p.level, golden: p.golden, remote: p.remote }) : 0; // 머리가 판정과 같은 때에 닿아요
  }
  function finish(i, along) {
    const p = live[i];
    live.splice(i, 1);
    p.at.copy(p.pos).addScaledVector(p.dir, along);
    if (p.bolt) vfx.endBolt(p.bolt, p.at);
    return p;
  }
  function update(dt) {
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i];
      p.life -= dt;
      if (p.life <= 0) { finish(i, 0); continue; }
      // 아주 빠른 총알이 벽을 뚫고 지나가지 않도록 한 프레임의 이동을 잘게 나눠 검사해요
      const move = SHOT_SPEED * dt, steps = Math.max(1, Math.ceil(move / 1.5)), seg = move / steps;
      let done = false;
      for (let s = 0; s < steps && !done; s++) {
        const hit = blockHit(p.pos, p.dir, seg), z = p.remote ? null : zombieHit(p.pos, p.dir, seg); // 친구의 총알은 좀비를 맞히지 않아요
        if (z && (!hit || z.t < hit.dist)) { finish(i, z.t); onZombie(p, z.z, p.at); done = true; }
        else if (hit) { finish(i, hit.dist); onBlock(p, hit, p.at); done = true; }
        else { p.pos.addScaledVector(p.dir, seg); p.gone += seg; }
      }
      if (!done && p.gone > p.end + 1) draw(p, p.pos.clone()); // 겨눈 좀비가 비켜서 더 날아가면 선도 이어 가요
    }
  }
  return { fire, update, get count() { return live.length; } };
}
