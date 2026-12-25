// 복셀 모델·지형 저장소 검사 (GPU 없이 실행) — `npm test`
// 모델: 크기가 있고, 부품 수가 종류별 한도 이내이며, 가운데·바닥에 맞게 놓이고, 두 번 만들어도 같아야 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as VOX from '../public/js/game/voxel.js';
import { createVoxelStore } from '../public/js/game/terrain.js';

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
