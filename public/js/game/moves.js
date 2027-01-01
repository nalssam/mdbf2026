// 구르기·대시·비행 — 기운 하나를 나눠 쓰는 움직임 규칙 (3D를 모르는 순수 계산)
// 엔진은 매 프레임 update()의 결과를 속도에 덮어쓰기만 해요. 벽에 부딪히는 일은 엔진의 잘게 나눈 물리가 맡아요.
export const MOVE = {
  // dist(블록)를 sec초에 가요. end = 끝날 때 빠르기(평균의 몇 배) — 처음이 가장 빠르고 걷는 빠르기로 부드럽게 이어져요
  roll: { cost: 22, sec: 0.45, dist: 5, safe: 0.35, end: 0.55 },
  dash: { cost: 34, sec: 0.22, dist: 8, safe: 0.2, end: 0.35 },
  fly: { cost: 22, rise: 7.5, hold: 0.22, ceiling: 34 }, // cost = 1초에 쓰는 기운, hold = 떠오르기까지 누르고 있는 시간
  glide: 5,          // 활공할 때 가장 빠르게 내려오는 속도
  regen: 30, regenAir: 0.5, regenWait: 0.6,
  recover: 0.25,     // 지치면 기운이 이만큼 찰 때까지 쉬어요
  counter: 1,        // 구르기로 피한 뒤 반격할 수 있는 시간
};

export function createMoves() {
  let stamina = 100, max = 100, tired = false, tiredNow = false;
  let state = 'none', t = 0, rest = MOVE.regenWait, held = 0, dodged = false, counter = 0;
  const dir = { x: 0, z: 0 }, move = { x: 0, z: 0 };
  const out = { move: null, fly: false, glide: false, rise: 0, fuelUsed: 0, tiredNow: false }; // 매 프레임 다시 써요

  function spend(n) {
    stamina = Math.max(0, stamina - n); rest = 0;
    if (stamina < 1e-6) { stamina = 0; tiredNow = tiredNow || !tired; tired = true; }
  }
  // 기운이 모자라도 남아 있기만 하면 마지막 한 번은 나가요(대신 지쳐요) — 급할 때 눌렀는데 아무 일도 없으면 답답해요
  function start(kind, dx, dz) {
    const len = Math.hypot(dx, dz);
    if (tired || state === 'roll' || state === 'dash' || !(len > 1e-4)) return false;
    dir.x = dx / len; dir.z = dz / len;
    state = kind; t = 0; dodged = false;
    spend(MOVE[kind].cost);
    return true;
  }
  const tryRoll = (dx, dz, ctx = {}) => Boolean(ctx.grounded) && !ctx.swimming && start('roll', dx, dz);
  const tryDash = (dx, dz, ctx = {}) => Boolean(ctx.grounded || ctx.swimming || ctx.airDash) && start('dash', dx, dz);

  // 지나온 거리의 비율. 거리로 속도를 구하니 느린 기기의 긴 프레임에서도 똑같은 거리를 가요
  const gone = (m, p) => m.end * p + (1 - m.end) * (1 - (1 - p) * (1 - p));
  function update(dt, ctx = {}) {
    out.move = null; out.fly = out.glide = false; out.rise = out.fuelUsed = 0;
    if (!(dt > 0)) return out;
    counter = Math.max(0, counter - dt);
    const inAir = !ctx.grounded && !ctx.swimming;
    held = ctx.jumpHeld && inAir ? held + dt : 0; // 땅을 떠난 뒤부터 세요 — 톡 누르면 점프, 길게 누르면 비행
    if (state === 'roll' || state === 'dash') {
      const m = MOVE[state], from = Math.min(1, t / m.sec), to = Math.min(1, (t + dt) / m.sec);
      const speed = (gone(m, to) - gone(m, from)) * m.dist / dt;
      move.x = dir.x * speed; move.z = dir.z * speed; out.move = move;
      t += dt;
      if (to >= 1) { if (dodged) counter = MOVE.counter; dodged = false; state = 'none'; t = 0; }
    } else {
      const want = held >= MOVE.fly.hold - 1e-6 && ctx.canFly !== false, fuel = Math.max(0, ctx.jetFuel || 0);
      if (want && (fuel > 0 || !tired)) {
        if (state !== 'fly') { state = 'fly'; t = 0; }
        t += dt;
        out.fly = true;
        out.fuelUsed = Math.min(dt, fuel); // 제트팩 연료를 먼저 쓰고, 모자란 만큼만 기운을 써요
        // 천장이 가까우면 천천히, 높은 산에서 날아 나와 이미 넘었으면 스르르 내려와요
        out.rise = Math.max(-MOVE.glide, Math.min(MOVE.fly.rise, (MOVE.fly.ceiling - (ctx.height || 0)) * 3));
        if (dt - out.fuelUsed > 1e-9) spend(MOVE.fly.cost * (dt - out.fuelUsed));
      } else {
        out.glide = want;
        state = 'none'; t = 0;
      }
    }
    if (state !== 'fly') {
      const ready = Math.min(dt, rest + dt - MOVE.regenWait);
      if (ready > 0) stamina = Math.min(max, stamina + MOVE.regen * (inAir ? MOVE.regenAir : 1) * ready);
      if (stamina >= max * MOVE.recover) tired = false;
    }
    rest += dt;
    out.tiredNow = tiredNow; tiredNow = false;
    return out;
  }

  return {
    dir, tryRoll, tryDash, update,
    get stamina() { return stamina; }, get max() { return max; }, get tired() { return tired; },
    get state() { return state; }, get t() { return t; },
    get invulnerable() { return (state === 'roll' || state === 'dash') && t < MOVE[state].safe; },
    get counterReady() { return counter > 0; },
    // 최대치가 늘면 늘어난 만큼 바로 채워 줘요
    setMax(n) { n = Math.max(1, Number(n) || 100); stamina = Math.max(0, Math.min(n, stamina + Math.max(0, n - max))); max = n; },
    refill() { stamina = max; tired = tiredNow = false; },
    // 무적인 구르기 중에 공격이 지나갔을 때 엔진이 불러요. 이번 구르기에서 처음 피한 것이면 true("회피 성공!")
    noteDodged() {
      if (state !== 'roll' || t >= MOVE.roll.safe || dodged) return false;
      return (dodged = true);
    },
    // 총을 쏠 때 불러요. 반격 기회였으면 true를 주고 기회를 써 버려요
    takeCounter() { const ok = counter > 0; counter = 0; return ok; },
    // 되살아나거나 문제 창이 열리면 하던 움직임을 그만둬요 (기운은 그대로)
    stop() { state = 'none'; t = held = counter = 0; dodged = false; },
  };
}
