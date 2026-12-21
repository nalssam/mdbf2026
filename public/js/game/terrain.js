// BlockQuest 지형 저장소 + 청크 메셔 — 순수 수학 (GPU/엔진 호출 없음, node에서 테스트 가능)
// · 블록은 고정 크기 3D 격자(Uint8Array)에 타입 id로 저장 → 문자열 키 없이 O(1) 조회
// · 메셔는 "보이는 면만" 정점색(평평한 색 + 블록별 미세 명암 + 모서리 음영)으로 내보낸다

export function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function hexToLinear(hex) {
  return [srgbToLinear(((hex >> 16) & 255) / 255), srgbToLinear(((hex >> 8) & 255) / 255), srgbToLinear((hex & 255) / 255)];
}

// 면 표: 법선 + 바깥에서 볼 때 반시계 방향 꼭짓점 4개
const FACES = [
  { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
  { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
  { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
  { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
  { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
  { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
];
// 꼭짓점별 모서리 음영 표본 위치(옆1, 옆2, 대각) — 면 바깥쪽 한 층에서 본다
for (const f of FACES) {
  const a = f.n.findIndex((c) => c !== 0);
  const others = [0, 1, 2].filter((k) => k !== a);
  f.ao = f.v.map((v) => {
    const s1 = [f.n[0], f.n[1], f.n[2]], s2 = [f.n[0], f.n[1], f.n[2]], co = [f.n[0], f.n[1], f.n[2]];
    const sb = v[others[0]] > 0 ? 1 : -1, sc = v[others[1]] > 0 ? 1 : -1;
    s1[others[0]] += sb; s2[others[1]] += sc; co[others[0]] += sb; co[others[1]] += sc;
    return [s1, s2, co];
  });
}
const AO_LEVELS = [0.66, 0.78, 0.9, 1.0]; // 은은한 모서리 음영 (0=가장 깊은 구석)
const LIQUID_DROP = 0.14; // 물·용암 윗면을 살짝 낮춘다

export function createVoxelStore({ R, yMin, yMax, chunk = 24, blockTypes, seed = 0 }) {
  const NX = 2 * R + 1, NZ = NX, NY = yMax - yMin + 1;
  const grid = new Uint8Array(NX * NZ * NY);
  const names = [undefined, ...Object.keys(blockTypes)];
  const idOf = {};
  names.forEach((nm, i) => { if (nm) idOf[nm] = i; });
  const nT = names.length;
  const occl = new Uint8Array(nT); // 이웃 면을 완전히 가리는 온전한 정육면체
  const solid = new Uint8Array(nT); // 물리 충돌
  const liquid = new Uint8Array(nT);
  const unlit = new Uint8Array(nT);
  const vary = new Float32Array(nT);
  const cTop = new Float32Array(nT * 3), cSide = new Float32Array(nT * 3), cBot = new Float32Array(nT * 3);
  const tracked = new Map(); // id → { list: [index], pos: Map(index → i) } (반짝이 광물 등 빠른 무작위 추첨용)
  for (let i = 1; i < nT; i++) {
    const def = blockTypes[names[i]];
    const isLiquid = !!(def.swim || def.hazard);
    liquid[i] = isLiquid ? 1 : 0;
    occl[i] = isLiquid ? 0 : 1;
    solid[i] = isLiquid ? 0 : 1;
    unlit[i] = def.unlit ? 1 : 0;
    vary[i] = def.vary || 0;
    cSide.set(hexToLinear(def.color), i * 3);
    cTop.set(hexToLinear(def.top !== undefined ? def.top : def.color), i * 3);
    cBot.set(hexToLinear(def.bottom !== undefined ? def.bottom : (def.top !== undefined ? def.top : def.color)), i * 3);
    if (def.sparkle) tracked.set(i, { list: [], pos: new Map() });
  }

  const NCX = Math.ceil(NX / chunk), NCZ = Math.ceil(NZ / chunk);
  const colMax = new Int16Array(NX * NZ).fill(yMin - 1);
  const dirty = new Set();
  let size = 0;

  const inb = (x, y, z) => x >= -R && x <= R && z >= -R && z <= R && y >= yMin && y <= yMax;
  const idx = (x, y, z) => ((x + R) * NZ + (z + R)) * NY + (y - yMin);
  function get(x, y, z) { return inb(x, y, z) ? grid[idx(x, y, z)] : 0; }
  function markDirty(x, z) {
    // 모서리 음영이 대각 이웃까지 보므로 주변 1칸이 걸친 청크를 모두 표시
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const ix = x + dx + R, iz = z + dz + R;
      if (ix < 0 || iz < 0 || ix >= NX || iz >= NZ) continue;
      dirty.add(Math.floor(ix / chunk) * NCZ + Math.floor(iz / chunk));
    }
  }
  function set(x, y, z, id) {
    if (!inb(x, y, z)) return -1;
    const i = idx(x, y, z), prev = grid[i];
    if (prev === id) return prev;
    grid[i] = id;
    if (prev === 0) size++; else if (id === 0) size--;
    const tp = tracked.get(prev);
    if (tp) {
      const at = tp.pos.get(i), last = tp.list.pop();
      if (last !== i) { tp.list[at] = last; tp.pos.set(last, at); }
      tp.pos.delete(i);
    }
    const tn = tracked.get(id);
    if (tn) { tn.pos.set(i, tn.list.length); tn.list.push(i); }
    const ci = (x + R) * NZ + (z + R);
    if (id !== 0) { if (y > colMax[ci]) colMax[ci] = y; }
    else if (y === colMax[ci]) {
      let yy = y - 1;
      const base = ci * NY;
      while (yy >= yMin && grid[base + (yy - yMin)] === 0) yy--;
      colMax[ci] = yy;
    }
    markDirty(x, z);
    return prev;
  }
  // 그 칸 기둥에서 가장 높은 블록의 y (비어 있으면 fallback)
  function topY(x, z, fallback = 0) {
    if (x < -R || x > R || z < -R || z > R) return fallback;
    const v = colMax[(x + R) * NZ + (z + R)];
    return v < yMin ? fallback : v;
  }
  function decode(i) {
    const iy = i % NY, rest = (i - iy) / NY, iz = rest % NZ, ix = (rest - iz) / NZ;
    return [ix - R, iy + yMin, iz - R];
  }
  function forEach(cb) {
    for (let ix = 0; ix < NX; ix++) for (let iz = 0; iz < NZ; iz++) {
      const ci = ix * NZ + iz, top = colMax[ci], base = ci * NY;
      for (let y = yMin; y <= top; y++) {
        const id = grid[base + (y - yMin)];
        if (id) cb(ix - R, y, iz - R, id);
      }
    }
  }
  function randomTracked(id, r01) {
    const t = tracked.get(id);
    if (!t || !t.list.length) return null;
    return decode(t.list[Math.min(t.list.length - 1, Math.floor(r01 * t.list.length))]);
  }

  // 블록별 미세 명암(−1, 0, +1) — 위치 해시로 결정적
  function shade3(x, y, z) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return (((h ^ (h >>> 16)) >>> 0) % 3) - 1;
  }

  // 한 청크의 보이는 면을 모아 정점 배열로 반환
  function meshChunk(ci) {
    const cx = Math.floor(ci / NCZ), cz = ci % NCZ;
    const x0 = cx * chunk - R, z0 = cz * chunk - R;
    const x1 = Math.min(R, x0 + chunk - 1), z1 = Math.min(R, z0 + chunk - 1);
    const out = [newBuf(), newBuf()]; // 0 = 빛 받는 면, 1 = 스스로 빛나는 면(용암)
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const col = (x + R) * NZ + (z + R), top = colMax[col], base = col * NY;
      for (let y = yMin; y <= top; y++) {
        const id = grid[base + (y - yMin)];
        if (!id) continue;
        const isLiq = liquid[id] === 1;
        const lowTop = isLiq && get(x, y + 1, z) !== id;
        const buf = out[unlit[id]];
        const sh = vary[id] ? 1 + vary[id] * shade3(x, y, z) : 1;
        for (let f = 0; f < 6; f++) {
          const F = FACES[f], n = F.n;
          const ny = y + n[1];
          if (ny < yMin) continue; // 세계 바닥 아랫면은 보이지 않는다
          const nb = get(x + n[0], ny, z + n[2]);
          if (nb !== 0 && (occl[nb] || nb === id)) continue;
          const pal = f === 2 ? cTop : f === 3 ? cBot : cSide;
          const r = pal[id * 3] * sh, g = pal[id * 3 + 1] * sh, b = pal[id * 3 + 2] * sh;
          const ao = [3, 3, 3, 3];
          if (!isLiq) {
            for (let v = 0; v < 4; v++) {
              const s = F.ao[v];
              const a1 = occl[get(x + s[0][0], y + s[0][1], z + s[0][2])];
              const a2 = occl[get(x + s[1][0], y + s[1][1], z + s[1][2])];
              const a3 = occl[get(x + s[2][0], y + s[2][1], z + s[2][2])];
              ao[v] = a1 && a2 ? 0 : 3 - (a1 + a2 + a3);
            }
          }
          const vi = buf.count;
          for (let v = 0; v < 4; v++) {
            const p = F.v[v];
            const py = lowTop && p[1] > 0 ? p[1] - LIQUID_DROP : p[1];
            const k = AO_LEVELS[ao[v]];
            buf.pos.push(x + p[0], y + py, z + p[2]);
            buf.nor.push(n[0], n[1], n[2]);
            buf.col.push(r * k, g * k, b * k);
          }
          buf.count += 4;
          // 대각선 뒤집기: 음영이 한쪽으로 쏠려 보이지 않게
          if (ao[0] + ao[2] >= ao[1] + ao[3]) buf.idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
          else buf.idx.push(vi + 1, vi + 2, vi + 3, vi + 1, vi + 3, vi);
        }
      }
    }
    return { lit: pack(out[0]), unlit: pack(out[1]) };
  }
  function newBuf() { return { pos: [], nor: [], col: [], idx: [], count: 0 }; }
  function pack(b) {
    if (!b.count) return null;
    return {
      position: new Float32Array(b.pos), normal: new Int8Array(b.nor), color: new Float32Array(b.col),
      index: b.count > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx), faces: b.count / 4,
    };
  }

  return {
    R, yMin, yMax, chunk, NCX, NCZ, chunkCount: NCX * NCZ, names, idOf, solid, occl, liquid,
    get, set, inb, topY, forEach, decode, randomTracked, meshChunk, dirty,
    get size() { return size; },
    isSolid(x, y, z) { return solid[get(x, y, z)] === 1; },
    markAllDirty() { for (let i = 0; i < NCX * NCZ; i++) dirty.add(i); },
  };
}
