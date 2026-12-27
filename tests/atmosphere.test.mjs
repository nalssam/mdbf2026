// 월드 분위기 검증 — 블록 빛·물거품·순간 불빛·떠다니는 조각 (화면 없이 node에서 돈다)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVoxelStore, createGlow, GLOWS, LIGHT_BLOCKS, TERRAIN_VERT } from '../public/js/game/terrain.js';
import { MAP_DEFS } from '../public/js/game/engine.js';
import { createAtmosphere, flakeFor, FLAKES } from '../public/js/game/atmosphere.js';

const TYPES = {
  stone: { color: 0x888888, vary: 0 }, lamp: { color: 0xffe08a, unlit: true }, crystal: { color: 0xb4e0ff }, ember: { color: 0x4d4350 },
  water: { color: 0x2f9fd0, swim: true }, lava: { color: 0xf0642a, hazard: true, unlit: true },
};
const R = 14;
const newStore = () => createVoxelStore({ R, yMin: -2, yMax: 14, chunk: 10, blockTypes: TYPES, seed: 3, oneMesh: true });
const floor = (s) => { for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) s.set(x, 0, z, s.idOf.stone); return s; };
const meshAll = (s) => { const out = []; for (let ci = 0; ci < s.chunkCount; ci++) out.push(s.meshChunk(ci).lit); s.dirty.clear(); s.later.clear(); return out; };
const lightMap = (s) => { const out = []; for (let x = -R; x <= R; x++) for (let y = -2; y <= 14; y++) for (let z = -R; z <= R; z++) out.push(...s.lightAt(x, y, z)); return out; };
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test('블록 빛: 한 칸 멀어질 때마다 한 단계씩 약해진다', () => {
  const s = floor(newStore()); s.set(0, 4, 0, s.idOf.lamp); meshAll(s);
  for (const [x, y, z] of [[1, 4, 0], [3, 4, 0], [2, 3, -2], [0, 1, 4], [9, 4, 0], [10, 4, 0], [12, 4, 3]]) {
    const far = Math.abs(x) + Math.abs(y - 4) + Math.abs(z);
    assert.ok(Math.abs(s.lightAt(x, y, z)[0] - Math.max(0, LIGHT_BLOCKS.lamp[0] - far) / 10) < 1e-9, [x, y, z].join());
  }
  assert.deepEqual(s.lightAt(99, 0, 0), [0, 0], '격자 밖');
});

test('블록 빛: 벽을 뚫지 않고, 벽을 허물면 새어 나오고, 등불을 치우면 사라진다', () => {
  const s = floor(newStore());
  for (let x = -2; x <= 2; x++) for (let y = 1; y <= 5; y++) for (let z = -2; z <= 2; z++) if (Math.max(Math.abs(x), Math.abs(y - 3), Math.abs(z)) === 2) s.set(x, y, z, s.idOf.stone);
  s.set(0, 3, 0, s.idOf.lamp); meshAll(s);
  assert.ok(s.lightAt(1, 3, 0)[0] > 0.8); assert.equal(s.lightAt(3, 3, 0)[0], 0);
  s.set(2, 3, 0, 0); assert.ok(s.dirty.size); meshAll(s);
  assert.ok(s.lightAt(3, 3, 0)[0] > 0.6);
  s.set(0, 3, 0, 0); meshAll(s);
  assert.ok(lightMap(s).every((v) => v === 0));
});

// 적게 바뀐 때와 (한꺼번에 다시 채울 만큼) 많이 바뀐 때를 번갈아 본다
test('블록 빛: 조금씩 고친 결과가 처음부터 새로 채운 것과 늘 같다', () => {
  const s = floor(newStore()), ids = [0, 0, s.idOf.stone, s.idOf.stone, s.idOf.lamp, s.idOf.crystal, s.idOf.ember, s.idOf.lava]; meshAll(s);
  for (let round = 0; round < 25; round++) {
    for (let k = 0, n = round % 2 ? 14 : 60; k < n; k++) s.set(Math.floor(rnd() * 29) - 14, Math.floor(rnd() * 17) - 2, Math.floor(rnd() * 29) - 14, ids[Math.floor(rnd() * ids.length)]);
    meshAll(s);
    const fresh = newStore(); s.forEach((x, y, z, id) => fresh.set(x, y, z, id)); meshAll(fresh);
    assert.deepEqual(lightMap(s), lightMap(fresh), 'round ' + round);
  }
});

test('블록 빛: 빛이 바뀐 청크는 모두 다시 만들 목록에 든다', () => {
  for (const [x, z] of [[-5, -5], [4, -5], [5, 5], [0, 13]]) {
    const s = floor(newStore()), before = meshAll(s);
    s.set(x, 1, z, s.idOf.lamp);
    const todo = new Set([...s.dirty, ...s.later]), after = meshAll(s);
    after.forEach((m, ci) => { if (!todo.has(ci)) assert.deepEqual(m, before[ci], `chunk ${ci}`); });
  }
});

test('메셔: 등불 곁 면은 따뜻한 빛, 수정 곁은 찬 빛을 담고 격자 끝은 어둡다', () => {
  const s = floor(newStore()); s.set(-6, 1, -6, s.idOf.lamp); s.set(6, 1, 6, s.idOf.crystal);
  let warm = 0, cool = 0, edge = 0;
  for (const m of meshAll(s)) for (let v = 0; v < m.position.length / 3; v++) {
    const x = m.position[v * 3], z = m.position[v * 3 + 2], w = m.tile[v * 4 + 3], c = m.color[v * 4 + 3];
    if (Math.hypot(x + 6, z + 6) < 2) warm = Math.max(warm, w);
    if (Math.hypot(x - 6, z - 6) < 2) cool = Math.max(cool, c);
    if (x > 13 && z < -13) edge = Math.max(edge, w, c);
  }
  assert.ok(warm > 180 && cool > 100, `${warm} ${cool}`); assert.equal(edge, 0);
});

test('메셔: 물거품은 땅에 닿은 물가에만, 위를 보고, 물 쪽으로 놓인다', () => {
  const s = floor(newStore());
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) s.set(x, 0, z, s.idOf.water);
  let foam = 0;
  for (const m of meshAll(s)) {
    assert.ok(m.decorFrom >= m.faces, '물거품은 장식보다 앞에 있다 (멀리서도 보인다)');
    for (let q = 0; q < m.quads; q++) {
      const p = (v) => [0, 1, 2].map((k) => m.position[(q * 4 + v) * 3 + k]), kinds = [0, 1, 2, 3].map((v) => m.tile[(q * 4 + v) * 4 + 1]);
      if (!kinds.some((k) => k >= 3 && k <= 6)) continue;
      foam++;
      const [a, b, c, d] = [0, 1, 2, 3].map(p), up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      assert.ok(up > 0, '윗면');
      for (const [x, , z] of [a, b, c, d]) assert.ok(Math.abs(x) <= 4.5 && Math.abs(z) <= 4.5 && Math.max(Math.abs(x), Math.abs(z)) >= 4.2, `${x},${z}`);
    }
  }
  assert.ok(foam >= 36 && foam <= 144, 'foam ' + foam);
});

test('메셔: 풀은 끝만 흔들리고 돌은 흔들리지 않는다', () => {
  const kinds = (name) => { const s = floor(newStore()); s.addDecor(0, 1, 0, name); const out = []; for (const m of meshAll(s)) for (let v = m.decorFrom * 4; v < m.quads * 4; v++) out.push([m.position[v * 3 + 1], m.tile[v * 4 + 1]]); return out; };
  const grass = kinds('tuft');
  assert.ok(grass.some(([, t]) => t > 20)); assert.ok(grass.filter(([y]) => y < 0.51).every(([, t]) => t === 10));
  assert.ok(kinds('pebble').every(([, t]) => t === 0));
});

test('순간 불빛: 켜지고, 이어 쏘면 깜빡이지 않고, 반드시 꺼진다', () => {
  const g = createGlow(), t = g.uniforms.uGlowTone.value, sum = () => t.reduce((a, b) => a + b, 0);
  g.add(0, 1, 0, 0xffb040, 1, 200); g.update(0.016); g.update(0.016); g.update(0.05);
  assert.ok(g.on && sum() > 1);
  let low = 9, high = 0;
  for (let i = 0; i < 100; i++) { if (i % 8 === 0) g.add(0.1 * (i % 3), 1, 0, 0xffb040, 1, 300); g.update(0.016); if (i > 10) { low = Math.min(low, sum()); high = Math.max(high, sum()); } }
  assert.ok(low / high > 0.75, `이어 쏘는 동안 ${low.toFixed(2)}~${high.toFixed(2)}`);
  assert.equal([0, 1, 2].filter((i) => t[i * 3] > 0).length, 1, '같은 곳은 불빛 하나로');
  for (let i = 0; i < 40; i++) g.add(i * 20, 1, 0, 0xffffff, 9, 500);
  for (let i = 0; i < 200; i++) g.update(0.05);
  assert.ok(!g.on && sum() === 0);
  assert.equal(g.uniforms.uGlowAt.value.length, GLOWS * 4);
});

test('달빛: 모델에만 더하고, 낮에는 0이라 낮 색이 그대로다', () => {
  const g = createGlow(), s = { uniforms: {}, vertexShader: 'void main() {\n#include <project_vertex>', fragmentShader: 'void main() {\n#include <lights_fragment_end>' }, mat = {};
  g.attach(mat); mat.onBeforeCompile(s);
  assert.ok(s.vertexShader.includes('uNight') && !TERRAIN_VERT.includes('uNight'));
  g.setNight(0); assert.equal(s.uniforms.uNight.value, 0);
  g.setNight(1); assert.equal(s.uniforms.uNight.value, 1);
});

test('순간 불빛: 움직임 줄이기에서는 약하게', () => {
  const peak = (calm) => { const g = createGlow(); g.setCalm(calm); g.add(0, 0, 0, 0xffffff, 3, 800); for (let i = 0; i < 10; i++) g.update(0.03); return g.uniforms.uGlowTone.value[0]; };
  assert.ok(peak(true) < peak(false) * 0.6 && peak(true) > 0);
});

test('지형 셰이더가 메셔의 정점 자료와 새 유니폼을 모두 쓴다', () => {
  for (const name of ['tile.w', 'color.a', 'uLamp', 'uMove', 'uTime', 'uGlowAt', 'uFlow']) assert.ok(TERRAIN_VERT.includes(name), name);
});

test('떠다니는 조각: 모든 맵·지역에 알맞은 것이 있다', () => {
  for (const [mapId, def] of Object.entries(MAP_DEFS)) for (const zone of def.zones) for (const night of [false, true]) assert.ok(FLAKES[flakeFor(mapId, zone, night)], mapId + zone);
  assert.equal(flakeFor('snow', 'plaza', false), 'snow'); assert.equal(flakeFor('classic', 'volcano', true), 'ember');
  assert.equal(flakeFor('classic', 'forest', true), 'firefly'); assert.equal(flakeFor('sky', 'plaza', false), 'petal');
});

test('대기 효과: 그리기 1번, 지역이 바뀌면 갈아입고, 지붕 아래에서는 사라진다', () => {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(); let roof = null, zone = 'snowfield';
  const a = createAtmosphere(scene, { mapId: 'classic', zoneAt: () => zone, groundAt: () => roof });
  const run = (sec, o) => { for (let t = 0; t < sec; t += 0.05) a.update(0.05, cam, o); return a.stats(); };
  let s = run(2, { bright: 1 });
  assert.equal(s.kind, 'snow'); assert.equal(s.drawCalls, 1); assert.equal(scene.children.length, 1);
  const full = s.live; a.setCalm(true);
  assert.ok(Math.abs(a.stats().live / full - 0.35) < 0.02, '움직임 줄이기에서는 3분의 1');
  a.setCalm(false); zone = 'desert'; assert.equal(run(2, { bright: 1 }).kind, 'sand');
  assert.equal(run(2, { bright: 0, zone: 'forest' }).kind, 'firefly', '엔진이 준 지역을 먼저 쓴다');
  roof = 5; assert.equal(run(2, { bright: 1 }).drawCalls, 0, '지붕 아래');
  a.dispose(); assert.equal(scene.children.length, 0);
});
