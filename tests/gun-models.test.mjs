// 총 8종 × 5단계 모양과 드는 자세 검사 (GPU 없이 실행)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as VOX from '../public/js/game/voxel.js';
import { buildGunModel, holdOfGun } from '../public/js/game/gun-models.js';

const IDS = [1, 2, 3, 4, 5, 6, 7, 8], STEPS = [1, 2, 3, 4, 5], LIMIT = 46;
const each = (fn) => { for (const id of IDS) for (const step of STEPS) fn(id, step, `${id}번 ${step}단계`); };
const outline = (m) => JSON.stringify(m.parts.map((p) => [p.shape, p.m]));
const volume = (m) => m.parts.reduce((sum, { m: e }) => sum + Math.hypot(e[0], e[1], e[2]) * Math.hypot(e[4], e[5], e[6]) * Math.hypot(e[8], e[9], e[10]), 0);

test('마흔 가지 총이 색을 빼고 봐도 모두 다르고, 1번 총은 예전 모양 그대로다', () => {
  const seen = new Set();
  each((id, step) => seen.add(outline(buildGunModel(id, step))));
  assert.equal(seen.size, 40);
  for (const s of STEPS) for (const golden of [false, true]) assert.deepEqual(buildGunModel(1, s, { golden }), VOX.buildGun(s, { golden }));
  assert.deepEqual(holdOfGun(1, 3), VOX.holdOf('gun', 3));
  assert.deepEqual(buildGunModel(99, 9).parts, VOX.buildGun(5).parts);
});

test('단계가 오를수록 부품이 늘고 덩치가 커진다', () => {
  for (const id of IDS.slice(1)) for (let s = 2; s <= 5; s++) {
    const a = buildGunModel(id, s - 1), b = buildGunModel(id, s);
    assert.ok(volume(b) > volume(a) * 1.03, `${id}번 ${s}단계 부피 ${volume(a).toFixed(3)} → ${volume(b).toFixed(3)}`);
    const reach = (m) => m.size[0] * m.size[1] * m.size[2]; // 멀리서는 윤곽이 먼저 보인다
    assert.ok(reach(b) > reach(a), `${id}번 ${s}단계 크기 ${reach(a).toFixed(3)} → ${reach(b).toFixed(3)}`);
  }
});

test('총구는 맨 앞 가운데, 손잡이는 원점, 부품 수는 한도 안이고 두 번 만들어도 같다', () => {
  each((id, step, why) => {
    for (const golden of [false, true]) {
      const g = buildGunModel(id, step, { golden }), { min, max } = g.bbox;
      assert.ok(g.parts.length <= LIMIT, `${why} 부품 ${g.parts.length}개`);
      assert.ok(Math.abs(g.muzzle.z - max[2]) < 0.07 && Math.abs(g.muzzle.x) < 1e-6, `${why} 총구 ${g.muzzle.z} / ${max[2]}`);
      assert.ok(min[1] < 0 && max[1] > 0);
      assert.ok(g.parts.every((p) => p.m.every(Number.isFinite) && Number.isInteger(p.color)), why);
      assert.deepEqual(g, buildGunModel(id, step, { golden }));
    }
    const plain = buildGunModel(id, step), gold = buildGunModel(id, step, { golden: true });
    assert.ok(gold.parts.length > plain.parts.length, `${why} 황금 총은 모양도 다르다`);
    assert.deepEqual(gold.muzzle, plain.muzzle);
  });
});

// ---------- 든 모습 ----------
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
// 아바타가 총을 든 모습을 엔진과 같은 순서로 놓는다
function held(body, hold, use, kick, model) {
  const st = VOX.holdPose(VOX.createHoldState(), hold, use, kick), joints = {};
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

test('겨눈 총은 오른손에서 정면을 향하고 반동은 뒤로 밀린다', () => {
  const body = VOX.buildCharacter('fox');
  each((id, step, why) => {
    const g = buildGunModel(id, step), hold = holdOfGun(id, step), muzzle = (r) => r.node.localToWorld(new THREE.Vector3(g.muzzle.x, g.muzzle.y, g.muzzle.z));
    const aim = held(body, hold, 1, 0, g), m = muzzle(aim), dir = new THREE.Vector3(0, 0, 1).transformDirection(aim.node.matrixWorld);
    assert.ok(dir.z > 0.9999, `${why} 총열 방향 ${dir.z}`);
    assert.ok(m.x < -0.4 && m.y > 0.6 && m.y < 1.1 && m.z > 0.5, `${why} 총구 ${m.toArray()}`);
    const back = muzzle(held(body, hold, 1, 1, g));
    assert.ok(back.z < m.z - 0.02 && back.y > m.y, `${why} 반동`);
  });
});

test('든 총은 어떤 아바타의 몸에도 파묻히지 않는다', () => {
  for (const avatar of Object.keys(VOX.AVATAR_LOOKS)) {
    const body = VOX.buildCharacter(avatar);
    each((id, step, why) => {
      const g = buildGunModel(id, step, { golden: true });
      for (const [use, kick] of [[0, 0], [0.5, 0], [1, 0], [1, 1]]) {
        const r = held(body, holdOfGun(id, step), use, kick, g);
        r.item.forEach((a, i) => { for (const b of r.body) { const d = sunk(a, b); assert.ok(d <= 0.03, `${avatar} ${why} (${use}, ${kick}) 부품 ${i}: ${d.toFixed(3)}`); } });
      }
    });
  }
});

test('1인칭에서는 오른쪽 아래에 보이고 가로·세로 화면 모두 십자선을 가리지 않는다', () => {
  for (const aspect of [1.6, 2.1, 0.46]) {
    const camera = new THREE.PerspectiveCamera(70, aspect, 0.1, 100), node = new THREE.Object3D();
    camera.add(node); camera.updateMatrixWorld();
    each((id, step, name) => {
      const s = VOX.holdView(VOX.createHoldState(), holdOfGun(id, step), aspect), model = buildGunModel(id, step), why = `${name} @${aspect}`;
      node.position.fromArray(s.pos); node.quaternion.fromArray(s.quat); node.scale.setScalar(s.scale); node.updateMatrixWorld(true);
      const grip = node.getWorldPosition(new THREE.Vector3()).project(camera);
      assert.ok(grip.x > 0.1 && grip.y < -0.3, `${why} 손 ${grip.x.toFixed(2)}, ${grip.y.toFixed(2)}`);
      for (const p of model.parts) {
        const o = obb(new THREE.Matrix4().fromArray(p.m).premultiply(node.matrixWorld));
        assert.ok(o.c.z < -0.12, `${why} 카메라에 너무 가깝다`);
        const x = o.c.clone().project(camera).x;
        assert.ok(x < 0.97, `${why} 오른쪽이 잘린다 ${x.toFixed(2)}`);
        const lo = new THREE.Vector2(9, 9), hi = new THREE.Vector2(-9, -9);
        for (let i = 0; i < 8; i++) {
          const v = o.c.clone(); o.a.forEach((a, k) => v.addScaledVector(a.u, a.h * (i >> k & 1 ? 1 : -1))); v.project(camera);
          lo.min(v); hi.max(v);
        }
        assert.ok(!(lo.x < 0.05 / aspect && hi.x > -0.05 / aspect && lo.y < 0.05 && hi.y > -0.05), `${why} 십자선을 가린다`);
      }
    });
  }
});
