// 청크 로딩, 충돌, 광선, 파괴를 다루는 복셀 세계. 렌더링과 분리되어 있어 Node에서도 시험할 수 있다.
// 칸 (x, y, z)는 공간 [x, x+1) × [y, y+1) × [z, z+1)을 차지한다. 색 0은 빈 칸이다.
(function (root) {
  'use strict';

  const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const key = (x, y, z) => x + ',' + y + ',' + z;
  const GAP = 1e-4;

  class VoxelWorld {
    // generate(x, y, z)는 같은 좌표에 항상 같은 색을 돌려줘야 한다. 무작위가 필요하면 좌표로 만든 씨앗을 쓴다.
    // height는 세계의 높이(칸)이고, 그 위와 0 아래는 빈 칸이다.
    constructor({ generate, chunk = 16, height = 32 }) {
      if (typeof generate !== 'function') throw new TypeError('generate 함수가 필요합니다.');
      if (height % chunk) throw new RangeError('height는 chunk의 배수여야 합니다.');
      this.generate = generate;
      this.chunk = chunk;
      this.height = height;
      this.chunks = new Map();
      this.edits = new Map();
      this.dirty = new Set();
    }

    locate(x, y, z) {
      const s = this.chunk;
      const cx = Math.floor(x / s), cy = Math.floor(y / s), cz = Math.floor(z / s);
      return { id: key(cx, cy, cz), index: x - cx * s + s * (y - cy * s + s * (z - cz * s)) };
    }

    loaded(x, y, z) {
      return y < 0 || y >= this.height || this.chunks.has(this.locate(x, y, z).id);
    }

    // 아직 읽지 않은 청크는 빈 칸으로 답한다. 충돌은 solid()로 묻는다.
    get(x, y, z) {
      if (y < 0 || y >= this.height) return 0;
      const { id, index } = this.locate(x, y, z);
      const chunk = this.chunks.get(id);
      return chunk ? chunk.data[index] : 0;
    }

    // 읽지 않은 청크를 막힌 곳으로 보아, 로딩이 늦어도 캐릭터가 바닥 아래로 떨어지지 않는다.
    solid(x, y, z) {
      return !this.loaded(x, y, z) || this.get(x, y, z) !== 0;
    }

    set(x, y, z, color) {
      if (y < 0 || y >= this.height) return false;
      const { id, index } = this.locate(x, y, z);
      const chunk = this.chunks.get(id);
      if (!chunk || chunk.data[index] === color) return false;
      chunk.data[index] = color;
      if (!this.edits.has(id)) this.edits.set(id, new Map());
      this.edits.get(id).set(index, color);
      this.dirty.add(id);
      for (const [dx, dy, dz] of SIDES) {
        const next = this.locate(x + dx, y + dy, z + dz).id;
        if (next !== id && this.chunks.has(next)) this.dirty.add(next);
      }
      return true;
    }

    load(cx, cy, cz) {
      const id = key(cx, cy, cz), s = this.chunk;
      if (this.chunks.has(id)) return;
      const data = new Int32Array(s ** 3);
      let index = 0;
      for (let z = 0; z < s; z++) for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
        data[index++] = this.generate(cx * s + x, cy * s + y, cz * s + z) | 0;
      }
      for (const [at, color] of this.edits.get(id) ?? []) data[at] = color;
      this.chunks.set(id, { id, cx, cy, cz, data });
      this.dirty.add(id);
      for (const [dx, dy, dz] of SIDES) {
        const next = key(cx + dx, cy + dy, cz + dz);
        if (this.chunks.has(next)) this.dirty.add(next);
      }
    }

    // 가까운 청크부터 budget개까지 읽고, keep보다 먼 청크를 내린다. 내린 청크의 id를 돌려준다.
    // keep을 radius보다 크게 두어야 경계에서 읽기와 내리기가 되풀이되지 않는다.
    update(x, z, { radius = 4, keep = radius + 1, budget = 4 } = {}) {
      const cx = Math.floor(x / this.chunk), cz = Math.floor(z / this.chunk);
      const wanted = [];
      for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
        const distance = Math.hypot(dx, dz);
        if (distance > radius) continue;
        for (let cy = 0; cy < this.height / this.chunk; cy++) {
          if (!this.chunks.has(key(cx + dx, cy, cz + dz))) wanted.push([distance, cx + dx, cy, cz + dz]);
        }
      }
      wanted.sort((a, b) => a[0] - b[0]);
      for (const [, x1, y1, z1] of wanted.slice(0, budget)) this.load(x1, y1, z1);
      const dropped = [];
      for (const chunk of this.chunks.values()) {
        if (Math.hypot(chunk.cx - cx, chunk.cz - cz) <= keep) continue;
        this.chunks.delete(chunk.id);
        this.dirty.delete(chunk.id);
        dropped.push(chunk.id);
      }
      return { dropped, waiting: Math.max(0, wanted.length - budget) };
    }

    // 다시 만들 메시를 budget개까지 꺼낸다. size와 get을 VoxelMesh.mesh에 그대로 넘긴다.
    takeDirty(budget = 2) {
      const jobs = [], s = this.chunk;
      for (const id of this.dirty) {
        if (jobs.length >= budget) break;
        this.dirty.delete(id);
        const { cx, cy, cz } = this.chunks.get(id);
        const origin = [cx * s, cy * s, cz * s];
        jobs.push({ id, origin, size: [s, s, s], get: (x, y, z) => this.get(origin[0] + x, origin[1] + y, origin[2] + z) });
      }
      return jobs;
    }

    blocked(min, max) {
      for (let y = Math.floor(min[1]); y < max[1]; y++) for (let z = Math.floor(min[2]); z < max[2]; z++) for (let x = Math.floor(min[0]); x < max[0]; x++) {
        if (this.solid(x, y, z)) return true;
      }
      return false;
    }

    // position은 발밑 가운데, box는 [너비, 높이]다. 한 축씩, 반 칸 이하로 나눠 움직여 빠른 물체도 벽을 뚫지 않는다.
    // y축을 먼저 움직여야 평지에서 바닥 이음매에 걸리지 않는다.
    move(position, delta, [width, height]) {
      const p = [...position], half = width / 2;
      const hit = [0, 0, 0];
      const bounds = () => [[p[0] - half, p[1], p[2] - half], [p[0] + half, p[1] + height, p[2] + half]];
      for (const axis of [1, 0, 2]) {
        const steps = Math.ceil(Math.abs(delta[axis]) / 0.5);
        const step = delta[axis] / (steps || 1), direction = Math.sign(step);
        for (let i = 0; i < steps; i++) {
          p[axis] += step;
          const [min, max] = bounds();
          if (!this.blocked(min, max)) continue;
          const low = axis === 1 ? 0 : half, high = axis === 1 ? height : half;
          p[axis] = direction > 0 ? Math.floor(max[axis]) - high - GAP : Math.floor(min[axis]) + 1 + low + GAP;
          hit[axis] = direction;
          break;
        }
      }
      return { position: p, hit, grounded: hit[1] < 0 };
    }

    // 광선이 처음 만나는 칸. previous는 맞은 면 바로 앞의 빈 칸이라 블록을 놓을 자리로 쓴다.
    raycast(origin, direction, distance = 32) {
      const length = Math.hypot(...direction);
      if (!length) return null;
      const d = direction.map((v) => v / length);
      const cell = origin.map(Math.floor), step = d.map(Math.sign);
      const delta = d.map((v) => (v ? Math.abs(1 / v) : Infinity));
      const next = d.map((v, i) => (v ? (v > 0 ? cell[i] + 1 - origin[i] : origin[i] - cell[i]) * delta[i] : Infinity));
      let travelled = 0, previous = null;
      while (travelled <= distance) {
        const color = this.get(...cell);
        if (color) return { cell, previous, color, distance: travelled };
        previous = [...cell];
        const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : (next[1] < next[2] ? 1 : 2);
        travelled = next[axis];
        next[axis] += delta[axis];
        cell[axis] += step[axis];
      }
      return null;
    }

    // 구 안의 칸을 지우고, 지운 칸과 받침을 잃은 덩어리를 돌려준다.
    // 덩어리도 세계에서 지워지므로 호출한 쪽이 떨어지는 물체로 만들어 보여 준다.
    // limit칸까지 살펴도 땅에 닿지 못한 덩어리는 너무 커서 붙어 있다고 본다.
    blast(center, radius, { limit = 4096 } = {}) {
      const removed = [];
      const low = center.map((v) => Math.floor(v - radius)), high = center.map((v) => Math.floor(v + radius));
      for (let y = low[1]; y <= high[1]; y++) for (let z = low[2]; z <= high[2]; z++) for (let x = low[0]; x <= high[0]; x++) {
        const color = this.get(x, y, z);
        if (!color || Math.hypot(x + 0.5 - center[0], y + 0.5 - center[1], z + 0.5 - center[2]) > radius) continue;
        this.set(x, y, z, 0);
        removed.push({ x, y, z, color });
      }
      const pieces = [], seen = new Set();
      for (const cell of removed) for (const [dx, dy, dz] of SIDES) {
        const piece = this.detached(cell.x + dx, cell.y + dy, cell.z + dz, limit, seen);
        if (!piece) continue;
        for (const { x, y, z } of piece) this.set(x, y, z, 0);
        pieces.push(piece);
      }
      return { removed, pieces };
    }

    detached(x, y, z, limit, seen) {
      if (!this.get(x, y, z) || seen.has(key(x, y, z))) return null;
      const found = [], queue = [[x, y, z]], local = new Set([key(x, y, z)]);
      let held = false;
      while (queue.length && !held) {
        const [a, b, c] = queue.pop();
        found.push({ x: a, y: b, z: c, color: this.get(a, b, c) });
        if (b === 0 || found.length > limit) held = true;
        for (const [dx, dy, dz] of SIDES) {
          const n = [a + dx, b + dy, c + dz], id = key(...n);
          if (!this.loaded(...n)) held = true;
          if (local.has(id) || !this.get(...n)) continue;
          if (seen.has(id)) held = true;
          local.add(id);
          queue.push(n);
        }
      }
      for (const id of local) seen.add(id);
      return held ? null : found;
    }
  }

  if (typeof module === 'object' && module.exports) module.exports = VoxelWorld;
  else root.VoxelWorld = VoxelWorld;
})(typeof globalThis === 'object' ? globalThis : this);
