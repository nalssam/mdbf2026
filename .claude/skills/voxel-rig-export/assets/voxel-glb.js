// 딱딱한 부품(머리, 팔, 다리)으로 나눈 복셀 모형을 GLB 한 파일로 저장한다.
// 메시는 부품마다 한 번만 들어가고 동작은 부품의 회전과 위치로만 저장한다.
(function (root) {
  'use strict';

  const FLOAT = 5126, UINT32 = 5125, ARRAY = 34962, ELEMENT = 34963;

  // parts: [{ name, parent, position: [x, y, z], mesh }]  position은 부모 기준 관절 위치, mesh는 VoxelMesh.mesh 결과
  // clips: [{ name, tracks: [{ part, path: 'rotation' | 'translation', times: [...], values: [[...], ...] }] }]
  function encode({ parts, clips = [], scale = 1 / 16 }) {
    const chunks = [], bufferViews = [], accessors = [];
    let offset = 0;
    const add = (array, type, { target, bounds } = {}) => {
      const width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type];
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target && { target }) });
      chunks.push(bytes);
      offset += bytes.length;
      const accessor = { bufferView: bufferViews.length - 1, componentType: array instanceof Uint32Array ? UINT32 : FLOAT, count: array.length / width, type };
      if (bounds) {
        accessor.min = Array(width).fill(Infinity); accessor.max = Array(width).fill(-Infinity);
        array.forEach((v, i) => { const k = i % width; accessor.min[k] = Math.min(accessor.min[k], v); accessor.max[k] = Math.max(accessor.max[k], v); });
      }
      accessors.push(accessor);
      return accessors.length - 1;
    };

    const names = new Map();
    parts.forEach((part, i) => {
      if (!part.name || names.has(part.name)) throw new Error('부품 이름은 비어 있거나 겹칠 수 없습니다: ' + part.name);
      names.set(part.name, i);
    });
    const find = (name) => {
      if (!names.has(name)) throw new Error('없는 부품입니다: ' + name);
      return names.get(name);
    };

    const meshes = [], nodes = [], roots = [];
    parts.forEach((part, i) => {
      const node = { name: part.name, translation: [...(part.position ?? [0, 0, 0])] };
      if (part.mesh?.triangles) {
        meshes.push({
          name: part.name,
          primitives: [{
            attributes: {
              POSITION: add(part.mesh.positions, 'VEC3', { target: ARRAY, bounds: true }),
              NORMAL: add(part.mesh.normals, 'VEC3', { target: ARRAY }),
              COLOR_0: add(part.mesh.colors, 'VEC3', { target: ARRAY }),
            },
            indices: add(part.mesh.indices, 'SCALAR', { target: ELEMENT }),
            material: 0,
          }],
        });
        node.mesh = meshes.length - 1;
      }
      nodes[i] = node;
    });
    parts.forEach((part, i) => {
      if (!part.parent) { roots.push(i); return; }
      for (let p = part.parent, hops = 0; p; p = parts[find(p)].parent) {
        if (++hops > parts.length) throw new Error('부모 관계가 돌고 있습니다: ' + part.name);
      }
      (nodes[find(part.parent)].children ??= []).push(i);
    });

    const animations = clips.map((clip) => {
      const samplers = [], channels = [];
      for (const track of clip.tracks) {
        const width = track.path === 'rotation' ? 4 : 3;
        if (track.times.length !== track.values.length || track.values.some((v) => v.length !== width)) {
          throw new Error('시간과 값의 개수가 맞지 않습니다: ' + clip.name + ' / ' + track.part);
        }
        samplers.push({
          input: add(new Float32Array(track.times), 'SCALAR', { bounds: true }),
          output: add(new Float32Array(track.values.flat()), width === 4 ? 'VEC4' : 'VEC3'),
          interpolation: 'LINEAR',
        });
        channels.push({ sampler: samplers.length - 1, target: { node: find(track.part), path: track.path } });
      }
      return { name: clip.name, samplers, channels };
    });

    // 칸 단위 크기를 맨 위 노드 하나에서만 미터로 바꾼다. 부품과 동작 값은 칸 단위 그대로다.
    nodes.push({ name: 'root', scale: [scale, scale, scale], children: roots });
    const json = {
      asset: { version: '2.0', generator: 'voxel-engine-kit' },
      scene: 0, scenes: [{ nodes: [nodes.length - 1] }], nodes, meshes, accessors, bufferViews,
      materials: [{ name: 'voxel', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 } }],
      buffers: [{ byteLength: offset }],
      ...(animations.length && { animations }),
    };

    const text = new TextEncoder().encode(JSON.stringify(json));
    const jsonLength = Math.ceil(text.length / 4) * 4;
    const glb = new Uint8Array(12 + 8 + jsonLength + 8 + offset), view = new DataView(glb.buffer);
    view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, glb.length, true);
    view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true);
    glb.fill(0x20, 20, 20 + jsonLength); glb.set(text, 20);
    let at = 20 + jsonLength;
    view.setUint32(at, offset, true); view.setUint32(at + 4, 0x004e4942, true); at += 8;
    for (const bytes of chunks) { glb.set(bytes, at); at += bytes.length; }
    return glb;
  }

  // 축 하나를 도는 회전. axis는 'x' | 'y' | 'z', 각도는 도.
  function turn(axis, degrees) {
    const half = (degrees * Math.PI) / 360, q = [0, 0, 0, Math.cos(half)];
    q['xyz'.indexOf(axis)] = Math.sin(half);
    return q;
  }

  const api = { encode, turn };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VoxelGLB = api;
})(typeof globalThis === 'object' ? globalThis : this);
