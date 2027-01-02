// 복셀 데이터를 삼각형 메시로 바꾼다. 외부 라이브러리가 필요 없고, <script>와 Node에서 모두 쓴다.
// 색은 0xRRGGBB 정수이고 빈 칸은 0이다. 검은색이 필요하면 0x010101을 쓴다.
(function (root) {
  'use strict';

  const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const LINEAR = Float32Array.from({ length: 256 }, (_, i) => linear(i / 255));

  function builder() {
    const positions = [], normals = [], colors = [], indices = [];
    return {
      quad(a, b, c, d, n, color) {
        const at = positions.length / 3;
        positions.push(...a, ...b, ...c, ...d);
        const r = LINEAR[(color >> 16) & 255], g = LINEAR[(color >> 8) & 255], l = LINEAR[color & 255];
        for (let i = 0; i < 4; i++) { normals.push(n[0], n[1], n[2]); colors.push(r, g, l); }
        indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
      },
      done() {
        return {
          positions: new Float32Array(positions),
          normals: new Float32Array(normals),
          colors: new Float32Array(colors),
          indices: new Uint32Array(indices),
          triangles: indices.length / 3,
        };
      },
    };
  }

  // size는 [x, y, z], get(x, y, z)는 색을 돌려준다.
  // 이웃 청크와 맞닿은 면을 숨기려면 get이 -1과 size 위치에서도 이웃의 값을 돌려줘야 한다.
  // merge를 false로 주면 면을 합치지 않는다. 편집이 잦은 청크나 비교 측정에 쓴다.
  function mesh(size, get, { merge = true } = {}) {
    const out = builder();
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      const width = size[u], height = size[v];
      const mask = new Int32Array(width * height);
      const p = [0, 0, 0];
      for (const side of [1, -1]) {
        for (let layer = 0; layer < size[axis]; layer++) {
          let filled = 0;
          for (let j = 0; j < height; j++) {
            for (let i = 0; i < width; i++) {
              p[axis] = layer; p[u] = i; p[v] = j;
              const color = get(p[0], p[1], p[2]);
              let show = 0;
              if (color) {
                p[axis] = layer + side;
                if (!get(p[0], p[1], p[2])) { show = color; filled++; }
              }
              mask[i + j * width] = show;
            }
          }
          for (let j = 0; filled && j < height; j++) {
            for (let i = 0; i < width;) {
              const color = mask[i + j * width];
              if (!color) { i++; continue; }
              let w = 1, h = 1;
              if (merge) {
                while (i + w < width && mask[i + w + j * width] === color) w++;
                grow: while (j + h < height) {
                  for (let k = 0; k < w; k++) if (mask[i + k + (j + h) * width] !== color) break grow;
                  h++;
                }
              }
              for (let b = 0; b < h; b++) mask.fill(0, i + (j + b) * width, i + w + (j + b) * width);
              filled -= w * h;
              const corner = (du, dv) => {
                const q = [0, 0, 0];
                q[axis] = layer + (side > 0 ? 1 : 0); q[u] = i + du; q[v] = j + dv;
                return q;
              };
              const normal = [0, 0, 0];
              normal[axis] = side;
              const a = corner(0, 0), b = corner(w, 0), c = corner(w, h), d = corner(0, h);
              if (side > 0) out.quad(a, b, c, d, normal, color);
              else out.quad(a, d, c, b, normal, color);
              i += w;
            }
          }
        }
      }
    }
    return out.done();
  }

  // 둥근 지형용 Surface Nets. density(x, y, z)는 안쪽이 양수, 바깥이 음수다.
  // 이웃 청크와 이음매가 맞도록 격자점 -1부터 size까지 읽고, [0, size) 구간의 면만 만든다.
  function smooth(size, density, color = 0x8fbf6a) {
    const [sx, sy, sz] = size;
    const nx = sx + 2, ny = sy + 2, nz = sz + 2;
    const field = new Float32Array(nx * ny * nz);
    const at = (x, y, z) => x + 1 + nx * (y + 1 + ny * (z + 1));
    for (let z = -1; z <= sz; z++) for (let y = -1; y <= sy; y++) for (let x = -1; x <= sx; x++) field[at(x, y, z)] = density(x, y, z);

    // 표면이 지나는 칸마다, 부호가 바뀌는 모서리 교차점의 평균 위치에 꼭짓점을 하나 둔다.
    const vertex = new Int32Array(field.length).fill(-1);
    const positions = [], indices = [];
    for (let z = -1; z < sz; z++) for (let y = -1; y < sy; y++) for (let x = -1; x < sx; x++) {
      let hits = 0, px = 0, py = 0, pz = 0;
      const edge = (ax, ay, az, bx, by, bz) => {
        const a = field[at(x + ax, y + ay, z + az)], b = field[at(x + bx, y + by, z + bz)];
        if ((a > 0) === (b > 0)) return;
        const t = a / (a - b);
        px += ax + (bx - ax) * t; py += ay + (by - ay) * t; pz += az + (bz - az) * t; hits++;
      };
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        edge(0, i, j, 1, i, j); edge(i, 0, j, i, 1, j); edge(i, j, 0, i, j, 1);
      }
      if (!hits) continue;
      vertex[at(x, y, z)] = positions.length / 3;
      positions.push(x + px / hits, y + py / hits, z + pz / hits);
    }
    // 부호가 바뀌는 격자 모서리마다 그 모서리를 둘러싼 네 칸을 사각형으로 잇는다.
    const face = (inside, ...cells) => {
      const [a, b, c, d] = cells.map(([x, y, z]) => vertex[at(x, y, z)]);
      if (inside) indices.push(a, b, c, a, c, d); else indices.push(a, c, b, a, d, c);
    };
    for (let z = 0; z < sz; z++) for (let y = 0; y < sy; y++) for (let x = 0; x < sx; x++) {
      const here = field[at(x, y, z)] > 0;
      if (here !== (field[at(x + 1, y, z)] > 0)) face(here, [x, y - 1, z - 1], [x, y, z - 1], [x, y, z], [x, y - 1, z]);
      if (here !== (field[at(x, y + 1, z)] > 0)) face(here, [x - 1, y, z - 1], [x - 1, y, z], [x, y, z], [x, y, z - 1]);
      if (here !== (field[at(x, y, z + 1)] > 0)) face(here, [x - 1, y - 1, z], [x, y - 1, z], [x, y, z], [x - 1, y, z]);
    }
    const normals = new Float32Array(positions.length);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
      const e = [0, 1, 2].map((k) => positions[b + k] - positions[a + k]);
      const f = [0, 1, 2].map((k) => positions[c + k] - positions[a + k]);
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      for (const p of [a, b, c]) for (let k = 0; k < 3; k++) normals[p + k] += n[k];
    }
    const colors = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
      for (let k = 0; k < 3; k++) {
        normals[i + k] /= length;
        colors[i + k] = LINEAR[(color >> (16 - 8 * k)) & 255];
      }
    }
    return { positions: new Float32Array(positions), normals, colors, indices: new Uint32Array(indices), triangles: indices.length / 3 };
  }

  function toGeometry(THREE, data) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
    geometry.computeBoundingSphere();
    return geometry;
  }

  const api = { mesh, smooth, toGeometry };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VoxelMesh = api;
})(typeof globalThis === 'object' ? globalThis : this);
