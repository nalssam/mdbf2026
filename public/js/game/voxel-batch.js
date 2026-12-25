// BlockQuest 복셀 모델 배치 렌더러
// · 모든 모델(캐릭터·좀비·동물·아이템·퀴즈 블록·상자·포털…)의 부품을 "도형별 인스턴스 메시 1개"에 모아 그린다
//   → 모델이 몇 개든 드로우 콜은 도형 수(4) + 그림자(1)
// · 각 모델은 빈 Group(node)과 관절 Object3D만 가진다 — 기존 코드처럼 node.position / joint.rotation을 움직이면 된다
// · 매 프레임 scene.onBeforeRender에서 화면에 보이는 모델만 앞에서부터 차곡차곡 (노드 월드행렬 × 부품 행렬)을 써 넣는다
//   → 등 뒤·안개 너머의 모델은 그래픽 장치로 보내지도 않는다
import * as THREE from 'three';
import { SHADOW_COLOR, SHADOW_OPACITY } from './voxel.js';

function shapeGeometry(shape) {
  if (shape === 'box') return new THREE.BoxGeometry(1, 1, 1);
  let g;
  if (shape === 'cylinder') g = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  else if (shape === 'cone') g = new THREE.ConeGeometry(0.5, 1, 12);
  else { g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4); g.rotateY(Math.PI / 4); } // 밑면 1×1 피라미드
  const flat = g.toNonIndexed(); // 각진 면(계단식) 느낌을 위해 면 법선 사용
  flat.computeVertexNormals();
  g.dispose();
  return flat;
}

const INITIAL_CAP = { box: 4096, cylinder: 512, cone: 128, pyramid: 128 };
const SHAPES = Object.keys(INITIAL_CAP);
// 버퍼의 앞부분 n개 숫자만 그래픽 장치로 보낸다
function send(attr, n) {
  attr.clearUpdateRanges(); attr.addUpdateRange(0, n);
  attr.needsUpdate = true;
}

export function createModelBatch(scene, { surfaceBelow = null, cullDistance = 150 } = {}) {
  // 모델 공용 재질: 텍스처·투명·발광 없는 램버트 1개 (색은 인스턴스별)
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const layers = {};
  const instances = new Set();
  const tmpColor = new THREE.Color();
  let cull2 = cullDistance * cullDistance;

  function makeMesh(geometry, cap) {
    const mesh = new THREE.InstancedMesh(geometry, material, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; // 움직이는 인스턴스 전체를 감싸는 경계를 매번 구하지 않는다
    mesh.count = 0;
    mesh.name = 'voxel-batch';
    scene.add(mesh);
    return mesh;
  }
  for (const shape of SHAPES) {
    const geometry = shapeGeometry(shape);
    const cap = INITIAL_CAP[shape];
    const mesh = makeMesh(geometry, cap);
    // tone = 부품마다의 색(자리 번호순), mat·col = 이번 프레임에 보이는 것만 앞에서부터, owner = 그 칸에 지금 색이 들어 있는 부품
    layers[shape] = { geometry, mesh, cap, count: 0, free: [], tone: new Float32Array(cap * 3), mat: mesh.instanceMatrix.array, col: mesh.instanceColor.array, owner: new Int32Array(cap).fill(-1), shown: 0, colTouched: false };
  }
  function grow(layer) {
    const cap = layer.cap * 2, mesh = makeMesh(layer.geometry, cap), tone = new Float32Array(cap * 3);
    tone.set(layer.tone);
    scene.remove(layer.mesh);
    layer.mesh.dispose();
    Object.assign(layer, { mesh, cap, tone, mat: mesh.instanceMatrix.array, col: mesh.instanceColor.array, owner: new Int32Array(cap).fill(-1) });
  }
  function alloc(layer) {
    if (layer.free.length) return layer.free.pop();
    if (layer.count >= layer.cap) grow(layer);
    return layer.count++;
  }
  function writeColor(layer, index, hex, tint, mix) {
    tmpColor.setHex(hex);
    if (tint !== null && tint !== undefined) {
      const r = tmpColor.r, g = tmpColor.g, b = tmpColor.b;
      tmpColor.setHex(tint);
      tmpColor.setRGB(r + (tmpColor.r - r) * mix, g + (tmpColor.g - g) * mix, b + (tmpColor.b - b) * mix);
    }
    const o = index * 3;
    layer.tone[o] = tmpColor.r; layer.tone[o + 1] = tmpColor.g; layer.tone[o + 2] = tmpColor.b;
    const at = layer.owner.indexOf(index);
    if (at >= 0) layer.owner[at] = -1; // 다음 그리기 때 새 색을 옮겨 담는다
  }

  // ----- 그림자 원반 (투명 16%, 깊이 쓰기 끔, 지면 0.06 위) -----
  const shadowGeo = new THREE.CircleGeometry(0.5, 12);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ color: SHADOW_COLOR, transparent: true, opacity: SHADOW_OPACITY, depthWrite: false, toneMapped: false });
  const shadow = { cap: 256, count: 0, free: [], mesh: null, mat: null, touched: false };
  function makeShadowMesh(cap) {
    const mesh = new THREE.InstancedMesh(shadowGeo, shadowMat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceMatrix.array.fill(0);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 2;
    mesh.name = 'voxel-shadows';
    scene.add(mesh);
    return mesh;
  }
  shadow.mesh = makeShadowMesh(shadow.cap);
  shadow.mat = shadow.mesh.instanceMatrix.array;
  function allocShadow() {
    if (shadow.free.length) return shadow.free.pop();
    if (shadow.count >= shadow.cap) {
      const mesh = makeShadowMesh(shadow.cap * 2);
      mesh.instanceMatrix.array.set(shadow.mat);
      mesh.count = shadow.count;
      scene.remove(shadow.mesh);
      shadow.mesh.dispose();
      shadow.mesh = mesh; shadow.cap *= 2; shadow.mat = mesh.instanceMatrix.array;
    }
    shadow.mesh.count = ++shadow.count;
    return shadow.count - 1;
  }
  function writeShadow(index, x, y, z, w, d, yaw) {
    const o = index * 16, m = shadow.mat, c = Math.cos(yaw), s = Math.sin(yaw);
    m[o] = c * w; m[o + 1] = 0; m[o + 2] = -s * w; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s * d; m[o + 9] = 0; m[o + 10] = c * d; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    shadow.touched = true;
  }
  function hideShadow(index) {
    const o = index * 16;
    if (shadow.mat[o + 5] === 0) return;
    shadow.mat.fill(0, o, o + 16);
    shadow.touched = true;
  }

  // 모델 원점에서 가장 먼 부품까지의 거리 — 관절이 어떻게 돌아도 이 반지름의 공 안에 있다
  function reachOf(model) {
    let far = 0;
    for (const { m, joint } of model.parts) {
      const j = joint ? model.joints[joint] : null, half = 0.5 * Math.hypot(m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]);
      far = Math.max(far, (j ? Math.hypot(j.x, j.y, j.z) : 0) + Math.hypot(m[12], m[13], m[14]) + half);
    }
    return far + 0.1;
  }

  // ----- 모델 인스턴스 -----
  // model: voxel.js의 build*() 결과. 반환값의 node를 씬(또는 다른 그룹)에 붙여 쓴다.
  function add(model, { shadow: shadowSize, scale = 1 } = {}) {
    const node = new THREE.Group();
    if (scale !== 1) node.scale.setScalar(scale);
    const joints = {};
    for (const name of Object.keys(model.joints || {})) {
      const p = model.joints[name], j = new THREE.Object3D();
      j.position.set(p.x, p.y, p.z);
      node.add(j);
      joints[name] = j;
    }
    const slots = model.parts.map((p) => {
      const layer = layers[p.shape] || layers.box;
      const index = alloc(layer);
      writeColor(layer, index, p.color, null, 0);
      return { layer, index, m: p.m, color: p.color, src: p.joint ? joints[p.joint] : node };
    });
    const sh = shadowSize === undefined ? model.shadow : shadowSize;
    const inst = {
      node, joints, slots, model, tint: null, reach: reachOf(model),
      shadow: sh ? { index: allocShadow(), w: sh[0], d: sh[1] } : null,
    };
    node.userData.voxInst = inst;
    instances.add(inst);
    return inst;
  }
  function remove(inst) {
    if (!inst || !instances.has(inst)) return;
    instances.delete(inst);
    for (const s of inst.slots) s.layer.free.push(s.index);
    if (inst.shadow) { hideShadow(inst.shadow.index); shadow.free.push(inst.shadow.index); }
    if (inst.node.parent) inst.node.parent.remove(inst.node);
    inst.node.userData.voxInst = null;
  }
  // 그룹 아래에 붙은 모든 모델 인스턴스를 반납 (엔진의 disposeObject가 호출)
  function removeUnder(object) {
    const found = [];
    object.traverse((o) => { if (o.userData && o.userData.voxInst) found.push(o.userData.voxInst); });
    for (const inst of found) remove(inst);
  }
  // 색 덧입히기(피격 번쩍임 등). tint=null이면 원래 색
  function setTint(inst, tint, mix = 0.6) {
    if (!inst || inst.tint === tint) return;
    inst.tint = tint;
    for (const s of inst.slots) writeColor(s.layer, s.index, s.color, tint, mix);
  }
  // 부품 색 바꾸기: 원래 색이 from인 부품을 to로
  function recolor(inst, from, to) {
    for (const s of inst.slots) if (s.color === from) { s.color = to; writeColor(s.layer, s.index, to, inst.tint, 0.6); }
  }

  function shownInScene(node) {
    for (let o = node; o; o = o.parent) {
      if (!o.visible) return false;
      if (o === scene) return true;
    }
    return false; // 씬에 붙어 있지 않다
  }

  function putPart(s) {
    const a = s.src.matrixWorld.elements, b = s.m, layer = s.layer, n = layer.shown++, out = layer.mat, o = n * 16;
    const a0 = a[0], a1 = a[1], a2 = a[2], a4 = a[4], a5 = a[5], a6 = a[6], a8 = a[8], a9 = a[9], a10 = a[10];
    out[o] = a0 * b[0] + a4 * b[1] + a8 * b[2];
    out[o + 1] = a1 * b[0] + a5 * b[1] + a9 * b[2];
    out[o + 2] = a2 * b[0] + a6 * b[1] + a10 * b[2];
    out[o + 3] = 0;
    out[o + 4] = a0 * b[4] + a4 * b[5] + a8 * b[6];
    out[o + 5] = a1 * b[4] + a5 * b[5] + a9 * b[6];
    out[o + 6] = a2 * b[4] + a6 * b[5] + a10 * b[6];
    out[o + 7] = 0;
    out[o + 8] = a0 * b[8] + a4 * b[9] + a8 * b[10];
    out[o + 9] = a1 * b[8] + a5 * b[9] + a9 * b[10];
    out[o + 10] = a2 * b[8] + a6 * b[9] + a10 * b[10];
    out[o + 11] = 0;
    out[o + 12] = a0 * b[12] + a4 * b[13] + a8 * b[14] + a[12];
    out[o + 13] = a1 * b[12] + a5 * b[13] + a9 * b[14] + a[13];
    out[o + 14] = a2 * b[12] + a6 * b[13] + a10 * b[14] + a[14];
    out[o + 15] = 1;
    if (layer.owner[n] !== s.index) { // 이 칸의 주인이 바뀌었을 때만 색을 옮긴다
      const c = n * 3, t = s.index * 3;
      layer.owner[n] = s.index; layer.colTouched = true;
      layer.col[c] = layer.tone[t]; layer.col[c + 1] = layer.tone[t + 1]; layer.col[c + 2] = layer.tone[t + 2];
    }
  }

  // scene.onBeforeRender에서 호출 — 월드 행렬은 이미 갱신된 상태
  const view = new THREE.Matrix4(), frustum = new THREE.Frustum(), ball = new THREE.Sphere();
  function update(camera) {
    const cp = camera.position;
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const shape of SHAPES) layers[shape].shown = 0;
    for (const inst of instances) {
      const e = inst.node.matrixWorld.elements;
      let show = shownInScene(inst.node);
      if (show) {
        const dx = e[12] - cp.x, dy = e[13] - cp.y, dz = e[14] - cp.z;
        if (dx * dx + dy * dy + dz * dz > cull2) show = false; // 안개 너머는 그리지 않는다
      }
      if (!show) {
        if (inst.shadow) hideShadow(inst.shadow.index);
        continue;
      }
      ball.center.set(e[12], e[13], e[14]); ball.radius = inst.reach * Math.hypot(e[0], e[1], e[2]);
      if (frustum.intersectsSphere(ball)) for (const s of inst.slots) putPart(s);
      if (inst.shadow) {
        const gy = surfaceBelow ? surfaceBelow(e[12], e[13], e[14]) : null;
        if (gy === null) hideShadow(inst.shadow.index);
        else {
          const sx = Math.hypot(e[0], e[1], e[2]); // 노드의 균일 배율
          const k = Math.max(0.45, 1 - Math.max(0, e[13] - gy) * 0.07) * sx; // 높이 뜰수록 작아진다
          writeShadow(inst.shadow.index, e[12], gy + 0.06, e[14], inst.shadow.w * k, inst.shadow.d * k, Math.atan2(e[8], e[10]));
        }
      }
    }
    for (const shape of SHAPES) {
      const layer = layers[shape], n = layer.shown;
      layer.mesh.count = n; layer.mesh.visible = n > 0;
      if (n) send(layer.mesh.instanceMatrix, n * 16);
      if (layer.colTouched) { send(layer.mesh.instanceColor, n * 3); layer.colTouched = false; }
    }
    if (shadow.touched) { shadow.mesh.instanceMatrix.needsUpdate = true; shadow.touched = false; }
  }

  function stats() {
    let parts = 0;
    for (const inst of instances) parts += inst.slots.length;
    return { models: instances.size, parts, drawCalls: Object.keys(layers).length + 1 };
  }
  function dispose() {
    for (const shape of Object.keys(layers)) { scene.remove(layers[shape].mesh); layers[shape].mesh.dispose(); layers[shape].geometry.dispose(); }
    scene.remove(shadow.mesh); shadow.mesh.dispose(); shadowGeo.dispose(); shadowMat.dispose(); material.dispose();
    instances.clear();
  }

  return { add, remove, removeUnder, setTint, recolor, update, stats, dispose, material, setCullDistance: (d) => { cull2 = d * d; } };
}

// ----- 파티클 풀: 톤매핑 밖의 무광 상자 인스턴스 1개 -----
export function createParticlePool(scene, cap = 512) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.array.fill(0);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.name = 'voxel-particles';
  mesh.visible = false;
  scene.add(mesh);
  const M = mesh.instanceMatrix.array, C = mesh.instanceColor.array;
  const live = []; // { i, x,y,z, vx,vy,vz, life, max, size, gravity }
  const free = [];
  for (let i = cap - 1; i >= 0; i--) free.push(i);
  const tmp = new THREE.Color();

  function spawn(x, y, z, vx, vy, vz, color, life = 0.6, size = 0.14, gravity = 14) {
    let i;
    if (free.length) i = free.pop();
    else { const old = live.shift(); i = old.i; } // 가득 차면 가장 오래된 것을 재사용
    tmp.setHex(color);
    C[i * 3] = tmp.r; C[i * 3 + 1] = tmp.g; C[i * 3 + 2] = tmp.b;
    mesh.instanceColor.needsUpdate = true;
    live.push({ i, x, y, z, vx, vy, vz, life, max: life, size, gravity });
  }
  function update(dt) {
    if (!live.length) return;
    for (let k = live.length - 1; k >= 0; k--) {
      const p = live[k], o = p.i * 16;
      p.life -= dt;
      if (p.life <= 0) {
        M.fill(0, o, o + 16); // 0 행렬 = 크기 0
        free.push(p.i);
        live.splice(k, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const s = p.size * Math.max(0.15, p.life / p.max);
      M[o] = s; M[o + 5] = s; M[o + 10] = s; M[o + 15] = 1;
      M[o + 12] = p.x; M[o + 13] = p.y; M[o + 14] = p.z;
    }
    let top = 0;
    for (const p of live) top = Math.max(top, p.i + 1);
    mesh.count = top; mesh.visible = top > 0; // 떠다니는 조각이 없으면 그리지 않는다
    if (top) send(mesh.instanceMatrix, top * 16);
  }
  function dispose() { scene.remove(mesh); mesh.dispose(); geo.dispose(); mat.dispose(); live.length = 0; }
  return { spawn, update, dispose, get count() { return live.length; } };
}
