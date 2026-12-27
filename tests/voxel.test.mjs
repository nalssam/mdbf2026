// 복셀 모델·지형 저장소 검사 (GPU 없이 실행) — `npm test`
// 모델: 크기가 있고, 부품 수가 종류별 한도 이내이며, 가운데·바닥에 맞게 놓이고, 두 번 만들어도 같아야 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createModelBatch } from '../public/js/game/voxel-batch.js';
import * as VOX from '../public/js/game/voxel.js';
import { createVoxelStore, buildTiles, PATTERNS, DECOR, TILE, SUN_DIR } from '../public/js/game/terrain.js';
import { BLOCK_TYPES, MAP_DEFS } from '../public/js/game/engine.js';

const SHAPES = new Set(['box', 'cylinder', 'cone', 'pyramid']);

for (const entry of VOX.allModels()) {
  test(`model ${entry.name}`, () => {
    const model = entry.build();
    const again = entry.build();
    const { min, max } = model.bbox;
    const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    assert.ok(size.every((v) => v > 0), `bounding box has no volume: ${size}`);
    assert.ok(model.parts.length > 0 && model.parts.length <= entry.limit, `${model.parts.length} parts (limit ${entry.limit})`);
    for (const p of model.parts) {
      assert.ok(SHAPES.has(p.shape), `unknown unit shape ${p.shape}`);
      assert.equal(p.m.length, 16);
      assert.ok(p.m.every(Number.isFinite), 'matrix has a non-finite number');
      assert.ok(Number.isInteger(p.color) && p.color >= 0 && p.color <= 0xffffff, 'color is not a 24-bit integer');
    }
    // 움직이는 부품(관절)은 한 물체에 4개 이하
    assert.ok(Object.keys(model.joints || {}).length <= 4, 'more than 4 animated parts');
    if (entry.grounded) assert.ok(Math.abs(min[1]) <= 0.08, `lowest point ${min[1].toFixed(3)} is not on the ground`);
    if (entry.centered) {
      const main = model.parts[model.mainIndex || 0].m;
      assert.ok(Math.abs(main[12]) <= 0.12 && Math.abs(main[14]) <= 0.3, `main mass is off-centre (${main[12].toFixed(2)}, ${main[14].toFixed(2)})`);
    }
    assert.deepEqual(model.parts, again.parts, 'two builds differ');
  });
}

test('model and terrain code never uses Math.random', () => {
  for (const f of ['voxel.js', 'terrain.js']) {
    const src = readFileSync(new URL(`../public/js/game/${f}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/Math\.random\s*\(/.test(src), `${f} calls Math.random()`);
  }
});

const BLOCKS = {
  grass: { color: 0x96704e, top: 0x7db274, vary: 0.04 },
  stone: { color: 0xbdb39e },
  bedrock: { color: 0x454a5a, breakable: false },
  water: { color: 0x209fc1, swim: true },
  lava: { color: 0xf0642a, hazard: true, unlit: true },
  gold: { color: 0xffcf59, sparkle: true },
};
const newStore = () => createVoxelStore({ R: 8, yMin: -3, yMax: 12, chunk: 8, blockTypes: BLOCKS, seed: 5 });
function meshAll(s) {
  let lit = 0, unlit = 0;
  s.markAllDirty();
  for (const ci of [...s.dirty]) { const m = s.meshChunk(ci); if (m.lit) lit += m.lit.faces; if (m.unlit) unlit += m.unlit.faces; }
  return { lit, unlit };
}

test('terrain store: set / get / column height', () => {
  const s = newStore();
  assert.equal(s.size, 0);
  s.set(1, 0, 1, s.idOf.grass);
  s.set(1, 4, 1, s.idOf.stone);
  assert.equal(s.names[s.get(1, 0, 1)], 'grass');
  assert.equal(s.topY(1, 1, -99), 4);
  s.set(1, 4, 1, 0);
  assert.equal(s.topY(1, 1, -99), 0);
  assert.equal(s.size, 1);
  assert.equal(s.topY(5, 5, -99), -99, 'empty column falls back');
  assert.equal(s.inb(0, 13, 0), false, 'above the build limit is outside the grid');
  assert.equal(s.inb(0, -4, 0), false, 'below the bedrock layer is outside the grid');
  assert.equal(s.get(99, 0, 0), 0, 'out-of-grid reads are empty');
});

test('terrain mesher draws only visible faces', () => {
  const s = newStore();
  for (let x = 0; x < 3; x++) for (let y = 1; y <= 3; y++) for (let z = 0; z < 3; z++) s.set(x, y, z, s.idOf.stone);
  assert.equal(meshAll(s).lit, 54, 'a floating 3×3×3 cube shows 6 × 9 faces');
  s.set(1, 2, 1, 0); // 속을 하나 비우면 안쪽 6면이 드러난다
  assert.equal(meshAll(s).lit, 60);
  // 맨 아래층(기반암)의 밑면은 그리지 않는다
  const t = newStore();
  t.set(0, -3, 0, t.idOf.bedrock);
  assert.equal(meshAll(t).lit, 5);
});

test('terrain mesher: liquids, glowing blocks, solidity', () => {
  const s = newStore();
  s.set(0, 0, 0, s.idOf.water);
  s.set(1, 0, 0, s.idOf.water);
  s.set(4, 0, 4, s.idOf.lava);
  const m = meshAll(s);
  assert.equal(m.lit, 10, 'two touching water blocks hide the faces between them');
  assert.equal(m.unlit, 6, 'lava is drawn unlit');
  assert.equal(s.isSolid(0, 0, 0), false, 'water is not solid');
  s.set(6, 0, 6, s.idOf.stone);
  assert.equal(s.isSolid(6, 0, 6), true);
});

test('terrain store tracks sparkle blocks', () => {
  const s = newStore();
  assert.equal(s.randomTracked(s.idOf.gold, 0.5), null);
  s.set(2, 1, 2, s.idOf.gold);
  assert.ok(s.randomTracked(s.idOf.gold, 0.5));
  s.set(2, 1, 2, 0);
  assert.equal(s.randomTracked(s.idOf.gold, 0.5), null);
});

test('좀비 다섯 종류는 색을 빼고 봐도 생김새가 다르다', () => {
  // 색 없이 부품의 모양·위치만 비교하고, 키나 폭도 서로 겹치지 않아야 한다
  const outline = [1, 2, 3, 4, 5].map((lv) => VOX.buildZombie(lv).parts.map((p) => p.shape + p.m.map((v) => v.toFixed(2)).join()).sort());
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) {
    const other = new Set(outline[b]);
    const same = outline[a].filter((s) => other.has(s)).length / Math.min(outline[a].length, outline[b].length);
    assert.ok(same < 0.9, `zombie ${a + 1} and ${b + 1} share ${Math.round(same * 100)}% of parts`);
  }
});

test('문항 블록은 상태마다 색을 빼고 봐도 모양이 다르다', () => {
  const outline = ['pending', 'trying', 'correct', 'wrong', 'fixed'].map((s) => VOX.buildQuizBlock(s).parts.map((p) => p.shape + p.m.map((v) => v.toFixed(2)).join()).sort().join('|'));
  assert.equal(new Set(outline).size, 5);
});

test('block patterns: every block names a real pattern and fits in one byte of layers', () => {
  for (const [name, def] of Object.entries(BLOCK_TYPES)) {
    assert.ok(def.tex, `${name} has no pattern`);
    for (const face of ['side', 'top', 'bottom']) if (def.tex[face]) assert.ok(PATTERNS.includes(def.tex[face]), `${name}.${face}: ${def.tex[face]}`);
  }
  const t = buildTiles(BLOCK_TYPES);
  assert.ok(t.layers <= 256, `${t.layers} layers`);
  assert.equal(t.data.length, t.layers * TILE * TILE * 4);
  assert.deepEqual(t.data, buildTiles(BLOCK_TYPES).data, 'two builds differ');
});

test('block patterns: materials differ in brightness pattern, not only in colour', () => {
  const t = buildTiles(BLOCK_TYPES), seen = new Map();
  for (const name of ['stone', 'granite', 'basalt', 'sandstone', 'marble', 'clay', 'copper', 'coal', 'diamond', 'emerald', 'amethyst', 'crystal', 'obsidian', 'brick', 'plank', 'gold', 'ice', 'tnt']) {
    const l = t.faceLayers[name].side[0], g = [];
    for (let i = 0; i < TILE * TILE; i++) { const o = (l * TILE * TILE + i) * 4; g.push(0.3 * t.data[o] + 0.59 * t.data[o + 1] + 0.11 * t.data[o + 2]); }
    const mean = g.reduce((a, v) => a + v, 0) / g.length, key = g.map((v) => (v > mean * 1.02 ? 2 : v < mean * 0.94 ? 0 : 1)).join('');
    assert.ok(new Set(key).size > 1, `${name} is flat`);
    assert.ok(!seen.has(key), `${name} looks like ${seen.get(key)}`);
    seen.set(key, name);
  }
});

test('mesher: oneMesh keeps glowing faces in the same mesh and marks them', () => {
  const s = createVoxelStore({ R: 8, yMin: -3, yMax: 12, chunk: 24, blockTypes: BLOCKS, seed: 5, oneMesh: true });
  s.set(0, 0, 0, s.idOf.stone); s.set(3, 0, 0, s.idOf.lava);
  const m = s.meshChunk(0);
  assert.equal(m.unlit, null);
  assert.equal(m.lit.faces, 12);
  let glow = 0;
  for (let i = 2; i < m.lit.tile.length; i += 4) glow += m.lit.tile[i];
  assert.equal(glow, 6 * 4);
});

test('mesher: a block on the sun side darkens the top it shades', () => {
  const topTone = (blocked) => {
    const s = createVoxelStore({ R: 12, yMin: -3, yMax: 12, chunk: 32, blockTypes: { stone: { color: 0xffffff, vary: 0 } }, seed: 5 });
    s.set(4, 0, 4, 1);
    if (blocked) s.set(4 + Math.round((SUN_DIR[0] / SUN_DIR[1]) * 4), 5, 4 + Math.round((SUN_DIR[2] / SUN_DIR[1]) * 4), 1);
    const m = s.meshChunk(0).lit;
    for (let v = 0; v < m.position.length / 3; v++) if (m.normal[v * 4 + 1] === 127 || m.normal[v * 4 + 1] === 1) if (m.position[v * 3 + 1] === 0.5) return m.color[v * 4];
    return -1;
  };
  assert.ok(topTone(true) < topTone(false) * 0.85);
});

test('decor: drawn only on a covered floor with a free cell, never solid', () => {
  const s = newStore(), i = () => { s.markAllDirty(); let q = 0; for (const ci of [...s.dirty]) { const m = s.meshChunk(ci); if (m.lit) q += m.lit.quads - m.lit.faces; } return q; };
  s.set(2, 0, 2, s.idOf.grass);
  s.addDecor(2, 1, 2, 'flowerR');
  assert.equal(i(), DECOR.flowerR.length * 5);
  for (let ci = 0; ci < s.chunkCount; ci++) { const m = s.meshChunk(ci).lit; if (m) assert.equal(m.decorFrom, m.faces, 'decor quads come last'); }
  assert.ok(!s.isSolid(2, 1, 2));
  s.set(2, 1, 2, s.idOf.stone); assert.equal(i(), 0, 'covered by a block');
  s.set(2, 1, 2, 0); s.set(2, 0, 2, 0); assert.equal(i(), 0, 'floor was dug away');
});

test('backdrop: every map has its own skyline, clouds and landmark; small and repeatable', () => {
  const heroes = new Set(), shapes = new Set();
  for (const [key, map] of Object.entries(MAP_DEFS)) {
    const a = VOX.buildSkyline(map.skyline, { haze: map.sky }), b = VOX.buildSkyline(map.skyline, { haze: map.sky });
    assert.deepEqual(a, b, key);
    assert.ok(a.index.length / 3 < 4000, `${key}: ${a.index.length / 3} triangles`);
    assert.ok(a.position.every(Number.isFinite) && a.color.every((v) => v >= 0 && v <= 1));
    assert.ok(VOX.cloudField(map.skyline).length < 220);
    assert.deepEqual(VOX.cloudField(map.skyline), VOX.cloudField(map.skyline));
    assert.equal(map.marks.length, 3);
    heroes.add(map.hero); shapes.add(map.skyline);
  }
  assert.equal(heroes.size, 6); assert.equal(shapes.size, 6);
});

test('batch: only models in front of the camera are sent, packed from slot 0 with their own colours', () => {
  const scene = new THREE.Scene(), batch = createModelBatch(scene, { cullDistance: 50 });
  const camera = new THREE.PerspectiveCamera(70, 2, 0.1, 200); // -Z를 본다
  const make = (z, kind = 5) => { const m = batch.add(VOX.buildZombie(kind)); m.node.position.z = z; scene.add(m.node); return m; };
  const behind = make(8, 1), ahead = make(-8), far = make(-60, 2);
  const boxes = scene.children.find((o) => o.name === 'voxel-batch' && o.geometry.type === 'BoxGeometry');
  const draw = () => { scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); batch.update(camera); };
  const parts = (inst) => inst.slots.filter((s) => s.layer.mesh === boxes);
  const shows = (inst) => {
    assert.equal(boxes.count, parts(inst).length);
    parts(inst).forEach((s, i) => { const c = new THREE.Color(s.color); assert.ok(Math.abs(boxes.instanceColor.getX(i) - c.r) < 1e-6 && Math.abs(boxes.instanceColor.getZ(i) - c.b) < 1e-6, 'colour ' + i); });
  };
  draw(); shows(ahead);
  camera.rotation.y = Math.PI; draw(); shows(behind);
  camera.rotation.y = 0; batch.setTint(ahead, 0xffffff, 1); draw();
  assert.equal(boxes.instanceColor.getY(0), 1, 'tint reaches the packed buffer');
  batch.setTint(ahead, null); draw(); shows(ahead);
  far.node.position.z = -30; ahead.node.visible = false; draw(); shows(far);
  batch.remove(far); draw(); assert.equal(boxes.count, 0); assert.equal(boxes.visible, false);
  const fresh = make(-8, 3); draw(); shows(fresh); // 반납한 자리를 다시 써도 새 색이다
  batch.dispose();
});

// ---------- 손에 드는 물건 ----------
const GUN_LEVELS = [1, 2, 3, 4, 5], TOOLS = ['pickaxe', 'bomb', 'firework', 'block'];
const obb = (m) => { const e = m.elements; return { c: new THREE.Vector3(e[12], e[13], e[14]), a: [0, 1, 2].map((i) => { const u = new THREE.Vector3().setFromMatrixColumn(m, i), h = u.length() / 2; return { u: u.normalize(), h }; }) }; };
// 두 상자가 파고든 깊이 (분리축 검사, 떨어져 있으면 0)
function sunk(A, B) {
  const d = B.c.clone().sub(A.c), axes = [...A.a, ...B.a].map((x) => x.u);
  for (const p of A.a) for (const q of B.a) { const n = p.u.clone().cross(q.u); if (n.lengthSq() > 1e-6) axes.push(n.normalize()); }
  let best = Infinity;
  for (const n of axes) {
    const gap = [...A.a, ...B.a].reduce((r, p) => r + Math.abs(p.u.dot(n)) * p.h, 0) - Math.abs(d.dot(n));
    if (gap <= 0) return 0;
    best = Math.min(best, gap);
  }
  return best;
}
// 아바타가 물건을 든 모습을 엔진과 같은 순서로 놓는다
function held(avatar, kind, level, use, kick, model) {
  const body = VOX.buildCharacter(avatar), st = VOX.holdPose(VOX.createHoldState(), VOX.holdOf(kind, level), use, kick), joints = {};
  for (const [name, p] of Object.entries(body.joints)) {
    const o = joints[name] = new THREE.Object3D();
    o.position.set(p.x, p.y, p.z);
    if (name === 'armR' || (name === 'armL' && st.two)) o.rotation.set(...st[name]);
    o.updateMatrixWorld();
  }
  const node = new THREE.Object3D();
  node.position.fromArray(st.pos); node.quaternion.fromArray(st.quat);
  joints[VOX.HOLD.joint].add(node); node.updateWorldMatrix(true, false);
  const at = (o, p) => obb(new THREE.Matrix4().fromArray(p.m).premultiply(o ? o.matrixWorld : new THREE.Matrix4()));
  return { node, item: model.parts.map((p) => at(node, p)), body: body.parts.filter((p) => p.joint !== 'armR' && !(st.two && p.joint === 'armL')).map((p) => at(joints[p.joint], p)) };
}

test('불꽃총 다섯 단계는 색을 빼고 봐도 다르고, 단계가 오를수록 길어진다', () => {
  const outline = (m) => JSON.stringify(m.parts.map((p) => [p.shape, p.m]));
  const guns = GUN_LEVELS.map((l) => VOX.buildGun(l));
  assert.equal(new Set(guns.map(outline)).size, 5);
  guns.forEach((g, i) => {
    const { min, max } = g.bbox;
    assert.ok(Math.abs(g.muzzle.z - max[2]) < 0.06 && Math.abs(g.muzzle.x) < 1e-6, `${i + 1}단계: 총구가 맨 앞 가운데에 있다`);
    assert.ok(min[1] < 0 && max[1] > 0, '손잡이가 원점이다');
    if (i) assert.ok(g.muzzle.z > guns[i - 1].muzzle.z, `${i + 1}단계가 더 길다`);
    const gold = VOX.buildGun(i + 1, { golden: true });
    assert.ok(gold.parts.length > g.parts.length && gold.parts.length <= 26, '황금 총은 모양도 다르다');
    assert.deepEqual(gold.muzzle, g.muzzle);
  });
  assert.deepEqual(VOX.buildGun(9).parts, guns[4].parts);
  assert.deepEqual(VOX.buildGun(undefined).parts, guns[0].parts);
});

test('겨눈 총은 오른손(-X)에서 정면(+Z)을 가슴 높이로 향하고, 반동은 뒤로 밀린다', () => {
  for (const l of GUN_LEVELS) {
    const gun = VOX.buildGun(l), muzzle = (r) => r.node.localToWorld(new THREE.Vector3(gun.muzzle.x, gun.muzzle.y, gun.muzzle.z));
    const aim = held('fox', 'gun', l, 1, 0, gun), m = muzzle(aim), dir = new THREE.Vector3(0, 0, 1).transformDirection(aim.node.matrixWorld);
    assert.ok(dir.z > 0.9999, `${l}단계 총열 방향 ${dir.z}`);
    assert.ok(m.x < -0.4 && m.y > 0.6 && m.y < 1.1 && m.z > 0.5, `${l}단계 총구 ${m.toArray()}`);
    const back = muzzle(held('fox', 'gun', l, 1, 1, gun));
    assert.ok(back.z < m.z - 0.02 && back.y > m.y, `${l}단계 반동`);
  }
  const body = VOX.buildCharacter('fox').joints;
  assert.ok(body.armR.x < 0 && body.armL.x > 0 && body.legR.x < 0 && body.legL.x > 0);
});

test('든 물건은 어떤 아바타의 몸에도 파묻히지 않는다', () => {
  for (const avatar of Object.keys(VOX.AVATAR_LOOKS)) {
    const clear = (kind, level, use, kick, model) => {
      const r = held(avatar, kind, level, use, kick, model);
      for (const a of r.item) for (const b of r.body) { const d = sunk(a, b); assert.ok(d <= 0.03, `${avatar} ${kind}${level} (${use}, ${kick}): ${d.toFixed(3)}`); }
    };
    for (const l of GUN_LEVELS) { const gun = VOX.buildGun(l, { golden: true }); for (const [use, kick] of [[0, 0], [0.5, 0], [1, 0], [1, 1]]) clear('gun', l, use, kick, gun); }
    for (const k of TOOLS) { const tool = VOX.buildTool(k); for (let use = 0; use <= 1; use += 0.1) clear(k, 1, use, 0, tool); }
  }
});

test('도구 동작은 쉬는 자세에서 시작해 쉬는 자세로 끊김 없이 돌아온다', () => {
  for (const k of TOOLS) {
    const at = (use) => { const s = VOX.holdPose(VOX.createHoldState(), VOX.holdOf(k), use); return [...s.armR, ...s.pos, ...s.quat]; };
    const near = (a, b, e, why) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, `${k} ${why}`));
    near(at(0), at(1), 1e-6, '처음과 끝');
    for (let i = 0; i < 100; i++) near(at(i / 100), at((i + 1) / 100), 0.25, `${i}% 에서 튄다`);
    assert.ok([-1, 2].every((u) => at(u).every(Number.isFinite)));
  }
  assert.equal(VOX.holdOf('없는 도구'), null);
  assert.equal(VOX.buildTool('없는 도구'), null);
});

test('1인칭에서는 오른쪽 아래에 보이고 가로·세로 화면 모두 잘리지 않는다', () => {
  for (const aspect of [1.6, 2.1, 0.46]) {
    const camera = new THREE.PerspectiveCamera(70, aspect, 0.1, 100), node = new THREE.Object3D();
    camera.add(node); camera.updateMatrixWorld();
    for (const [kind, level] of [...GUN_LEVELS.map((l) => ['gun', l]), ...TOOLS.map((k) => [k, 1])]) {
      const s = VOX.holdView(VOX.createHoldState(), VOX.holdOf(kind, level), aspect), model = kind === 'gun' ? VOX.buildGun(level) : VOX.buildTool(kind);
      node.position.fromArray(s.pos); node.quaternion.fromArray(s.quat); node.scale.setScalar(s.scale); node.updateMatrixWorld(true);
      const why = `${kind}${level} @${aspect}`, grip = node.getWorldPosition(new THREE.Vector3()).project(camera);
      assert.ok(grip.x > 0.1 && grip.y < -0.3, `${why} 손 ${grip.x.toFixed(2)}, ${grip.y.toFixed(2)}`);
      const right = Math.max(...model.parts.map((p) => new THREE.Vector3(p.m[12], p.m[13], p.m[14]).applyMatrix4(node.matrixWorld).project(camera).x));
      assert.ok(right < 0.95, `${why} 오른쪽 ${right.toFixed(2)}`);
      for (const p of model.parts) assert.ok(new THREE.Vector3(p.m[12], p.m[13], p.m[14]).applyMatrix4(node.matrixWorld).z < -0.12, `${why} 카메라에 너무 가깝다`);
    }
  }
});

test('든 블록은 고른 색을, 제트팩은 등 뒤 분사구 두 개를 알려 준다', () => {
  assert.equal(VOX.buildTool('block', { color: 0x123456 }).parts[0].color, 0x123456);
  assert.ok(VOX.buildTool('block', { color: 0x96704e, top: 0x7db274 }).parts.some((p) => p.color === 0x7db274));
  for (const avatar of Object.keys(VOX.AVATAR_LOOKS)) {
    const { nozzles, bbox } = VOX.buildJetpack(avatar);
    assert.equal(nozzles.length, 2);
    for (const n of nozzles) assert.ok(n.z < -0.3 && Math.abs(n.y - bbox.min[1]) < 0.05, avatar);
  }
});

test('좀비의 몸 크기는 맞힘 판정과 같게 그대로다', () => {
  const size = [[1.23, 2.1], [1.17, 2.04], [1.02, 2.36], [1.49, 2.11], [1.02, 1.66]];
  size.forEach(([w, h], i) => { const { min, max } = VOX.buildZombie(i + 1).bbox; assert.ok(Math.abs(max[0] - min[0] - w) < 0.02 && Math.abs(max[1] - min[1] - h) < 0.02, `${i + 1}: ${max[0] - min[0]}, ${max[1] - min[1]}`); });
});
