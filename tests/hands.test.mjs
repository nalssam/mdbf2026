// 손에 든 도구 검사 (GPU 없이 실행) — 바꿔 들어도 모델이 쌓이지 않는지, 총구 자리를 알 수 있는지
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as VOX from '../public/js/game/voxel.js';
import { createModelBatch } from '../public/js/game/voxel-batch.js';
import { createHands } from '../public/js/game/hands.js';

function setup() {
  const scene = new THREE.Scene(), batch = createModelBatch(scene), camera = new THREE.PerspectiveCamera(70, 1.6, 0.1, 100);
  const inst = batch.add(VOX.buildCharacter('fox'));
  scene.add(inst.node, camera);
  const hands = createHands(batch, inst.joints, camera);
  return { scene, batch, camera, inst, hands, count: () => batch.stats().models };
}
const LOOKS = [['gun', { level: 1 }], ['gun', { gun: 7, level: 5 }], ['gun', { gun: 8, level: 3, golden: true }], ['gun', { level: 5, golden: true }], ['pickaxe'], ['bomb'], ['firework'], ['block', { color: 0x123456 }], ['block', { color: 0x654321, top: 0x7db274 }]];

test('도구를 수백 번 바꿔도 배치에 남는 모델은 늘지 않는다', () => {
  const { hands, count, camera, inst } = setup(), bare = count();
  hands.set('gun', { level: 1 });
  const held = count(), kids = camera.children.length, arm = inst.joints.armR.children.length;
  assert.ok(held > bare);
  for (let i = 0; i < 300; i++) { const [kind, look] = LOOKS[i % LOOKS.length]; hands.set(kind, look); hands.pose(1 / 60, i % 2, i % 3 === 0); assert.equal(count(), held); }
  assert.deepEqual([camera.children.length, inst.joints.armR.children.length], [kids, arm]);
  hands.set(null);
  assert.equal(count(), bare);
});

test('같은 도구를 다시 고르면 모델을 새로 만들지 않는다', () => {
  const { hands, inst } = setup();
  hands.set('gun', { level: 3, golden: false });
  const node = inst.joints.armR.children.at(-1);
  hands.set('gun', { level: 3, golden: false });
  assert.equal(inst.joints.armR.children.at(-1), node);
  hands.set('gun', { level: 4, golden: false });
  assert.notEqual(inst.joints.armR.children.at(-1), node);
});

test('겨누면 총구가 몸 앞에 있고, 1인칭에서는 카메라 앞에 있다. 다른 도구에는 총구가 없다', () => {
  const { hands, scene, camera } = setup(), out = new THREE.Vector3();
  for (const level of [1, 2, 3, 4, 5]) {
    hands.set('gun', { level });
    hands.pose(0, 1, false); scene.updateMatrixWorld(true);
    assert.ok(hands.muzzle(out) && out.z > 0.5 && out.y > 0.6, `${level}: ${out.toArray()}`);
    hands.pose(0, 1, true, 1.6); scene.updateMatrixWorld(true);
    assert.ok(hands.near && hands.muzzle(out));
    assert.ok(camera.worldToLocal(out).z < -0.1);
  }
  hands.set('bomb'); hands.pose(0);
  assert.equal(hands.muzzle(out), false);
});

test('반동과 쓰는 동작은 끝나면 쉬는 자세로 돌아온다', () => {
  const { hands, inst } = setup(), arm = inst.joints.armR;
  const pose = (dt) => { arm.rotation.x = 0; hands.pose(dt); }; // 게임에서는 걷는 동작이 먼저 팔을 되돌린다
  hands.set('pickaxe'); pose(0);
  const rest = arm.rotation.toArray().slice(0, 3);
  hands.use(); pose(0.1);
  assert.notDeepEqual(arm.rotation.toArray().slice(0, 3), rest);
  pose(1); pose(0);
  arm.rotation.toArray().slice(0, 3).forEach((v, i) => assert.ok(Math.abs(v - rest[i]) < 1e-6));
});

test('총을 바꾸면 그 총의 모델과 자세로 든다 — 번호가 없으면 첫 총', () => {
  const { hands, inst, scene } = setup(), out = new THREE.Vector3(), seen = new Set(), held = () => inst.joints.armR.children.at(-1).userData.voxInst.model;
  hands.set('gun', { level: 2 });
  assert.deepEqual(held().parts, VOX.buildGun(2).parts);
  const same = inst.joints.armR.children.at(-1);
  hands.set('gun', { gun: 1, level: 2, golden: false });
  assert.equal(inst.joints.armR.children.at(-1), same);
  for (let gun = 1; gun <= 8; gun++) for (let level = 1; level <= 5; level++) {
    hands.set('gun', { gun, level });
    hands.pose(0, 1, false); scene.updateMatrixWorld(true);
    assert.ok(hands.muzzle(out) && out.z > 0.5 && out.y > 0.6, `${gun}번 ${level}단계 ${out.toArray()}`);
    seen.add(held());
  }
  assert.equal(seen.size, 40);
  // 두 손 총에서 한 손 총으로 바꾸면 왼팔을 내린다
  hands.set('gun', { gun: 7, level: 1 }); hands.pose(0, 1);
  assert.notEqual(inst.joints.armL.rotation.z, 0);
  hands.set('gun', { gun: 4, level: 1 });
  assert.equal(inst.joints.armL.rotation.z, 0);
});
