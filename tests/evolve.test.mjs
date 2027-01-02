// 진화 장비 검사 (GPU 없이) — 단계마다 다르고, 작고, 얼굴·모자·총을 가리지 않아야 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildGear, orbit, wearGear } from '../public/js/game/evolve.js';
import { buildCharacter, AVATAR_LOOKS } from '../public/js/game/voxel.js';
import { createModelBatch } from '../public/js/game/voxel-batch.js';

const AVATARS = Object.keys(AVATAR_LOOKS), RANKS = [...Array(11).keys()], SLOTS = ['body', 'head', 'back'];
const count = (m) => (m ? m.parts.length : 0);
const quads = (r, key) => { const g = buildGear(r, key), o = orbit(r); return 6 * (count(g.body) + count(g.head) + count(g.back) + 2 * count(g.arm) + 2 * count(g.leg) + o.count * count(o.model)); };
// 부품이 차지하는 상자 (관절 자리를 더한 몸 좌표)
function boundsOf(model, p) {
  const j = p.joint ? model.joints[p.joint] : { x: 0, y: 0, z: 0 }, half = (i) => (Math.abs(p.m[i]) + Math.abs(p.m[4 + i]) + Math.abs(p.m[8 + i])) / 2;
  return [[p.m[12] + j.x, half(0)], [p.m[13] + j.y, half(1)], [p.m[14] + j.z, half(2)]].map(([c, h]) => [c - h, c + h]);
}
const overlap = (a, b) => a.every(([lo, hi], i) => lo < b[i][1] - 1e-6 && hi > b[i][0] + 1e-6);

test('rank 0 is bare, every other rank wears something, all within the budget', () => {
  assert.deepEqual(buildGear(0, 'fox'), { body: null, head: null, back: null, arm: null, leg: null });
  for (const key of AVATARS) for (const r of RANKS.slice(1)) {
    assert.ok(buildGear(r, key).body, `${key} ${r}`);
    assert.ok(quads(r, key) <= 450, `rank ${r}: ${quads(r, key)} quads`);
  }
  assert.ok(quads(10, 'fox') > quads(6, 'fox') && quads(6, 'fox') > quads(3, 'fox') && quads(3, 'fox') > quads(1, 'fox'));
  assert.deepEqual(buildGear(99, 'fox'), buildGear(10, 'fox')); assert.equal(buildGear('x', 'fox').body, null);
  assert.ok(buildGear(5, 'no-such-avatar').back);
});

test('parts are plain boxes with finite numbers, at most 4 joints, and building twice gives the same', () => {
  for (const key of AVATARS) for (const r of RANKS) {
    const g = buildGear(r, key);
    for (const m of Object.values(g)) if (m) {
      assert.ok(Object.keys(m.joints).length <= 4);
      for (const p of m.parts) { assert.equal(p.shape, 'box'); assert.ok(p.m.every(Number.isFinite)); assert.ok(Number.isInteger(p.color)); }
    }
    assert.deepEqual(g, buildGear(r, key));
  }
  const src = readFileSync(new URL('../public/js/game/evolve.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random/.test(src));
});

test('each rank adds its own silhouette', () => {
  const g = RANKS.map((r) => buildGear(r, 'pig')), wide = (r) => Math.max(...SLOTS.map((k) => (g[r][k] ? g[r][k].bbox.max[0] : 0)));
  for (const r of [0, 1, 2, 3]) assert.equal(g[r].back, null, 'no cape yet');
  for (const r of [4, 5, 6]) assert.deepEqual(Object.keys(g[r].back.joints), [], 'a cape, no wings');
  for (const r of [7, 8, 9]) assert.deepEqual(Object.keys(g[r].back.joints), ['wingL', 'wingR']);
  assert.deepEqual(Object.keys(g[10].back.joints), ['wingL', 'wingR', 'lowL', 'lowR']);
  for (let r = 7; r < 10; r++) assert.ok(wide(r + 1) > wide(r), 'wings keep growing');
  assert.ok(wide(10) < 1.3, 'still fits a phone held upright');
  const colors = g.slice(1).map((x) => [...new Set(SLOTS.flatMap((k) => (x[k] ? x[k].parts.map((p) => p.color) : [])))].sort().join());
  assert.equal(new Set(colors).size, 10);
  assert.deepEqual(RANKS.map((r) => orbit(r).count), [0, 0, 0, 0, 0, 0, 0, 0, 3, 4, 5]);
  assert.equal(orbit(7).model, null);
});

test('eyes, mouth, legs and the cap brim stay free', () => {
  const FREE = { eyes: [[-0.34, 0.34], [0.9, 1.25], [0.34, 2]], cap: [[-0.26, 0.26], [1.46, 1.64], [0, 2]], feet: [[-0.3, 0.3], [0, 0.25], [-0.2, 0.3]] };
  for (const key of AVATARS) for (const r of RANKS) {
    const g = buildGear(r, key);
    for (const slot of SLOTS) for (const p of g[slot] ? g[slot].parts : []) for (const [name, box] of Object.entries(FREE)) {
      assert.ok(!overlap(boundsOf(g[slot], p), box), `${key} rank ${r}: ${slot} covers ${name}`);
    }
  }
});

test('wearGear puts everything on the joints, moves calmly and gives every slot back', () => {
  const batch = createModelBatch(new THREE.Scene()), inst = batch.add(buildCharacter('fox')), before = batch.stats();
  for (const r of RANKS) {
    const gear = wearGear(batch, inst, r, 'fox');
    assert.equal((batch.stats().parts - before.parts) * 6, quads(r, 'fox'));
    assert.equal(inst.joints.armR.children.length, r >= 3 ? 1 : 0);
    assert.ok(gear.top >= 1.7 && gear.top < 2.5);
    gear.animate(1.3, { fly: true }); gear.animate(2, { fold: 1 }); gear.animate(3, { calm: true });
    const back = inst.node.children.find((n) => n.userData.voxInst && n.userData.voxInst.joints.wingL);
    assert.equal(Boolean(back), r >= 7);
    if (back) assert.ok(Math.abs(back.userData.voxInst.joints.wingL.rotation.z) < 1e-9, 'calm mode does not flap');
    if (back) { // 겨눌 때 내 화면에서만 작아졌다가 그대로 돌아온다
      gear.animate(4, { fold: 1, slim: 1 }); assert.ok(back.scale.x < 0.4);
      gear.animate(4, { fold: 1 }); assert.equal(back.scale.x, 1); assert.equal(back.position.length(), 0);
    }
    gear.remove(); gear.remove();
    assert.deepEqual(batch.stats(), before);
  }
  batch.dispose();
});
