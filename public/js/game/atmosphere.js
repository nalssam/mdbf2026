// BlockQuest 대기 효과 — 지역마다 떠다니는 네모 조각(꽃잎·눈·모래·불티·반딧불이·물보라)
// · 인스턴스 메시 1개 = 그리기 1번. 자리는 정점 셰이더가 시간과 카메라 위치로 바로 구한다 → 프레임마다 보내는 것은 숫자 몇 개뿐
// · 조각은 세계에 붙어 있고 카메라 둘레의 상자에서 되돌아 나오므로, 아무리 멀리 걸어도 늘 둘레에만 있다
import * as THREE from 'three';

const COUNT = 150, CALM = 0.35; // 움직임 줄이기에서는 약 3분의 1만
const BOX = [28, 13, 28], AHEAD = 9; // 카메라 앞쪽에 채우는 상자 크기, 상자를 앞으로 미는 거리

// 조각의 성격: 색 셋, 흐르는 속도(블록/초), 흔들림, 크기[가로, 세로], shine = 스스로 빛나는 정도, amount = 쓰는 비율
export const FLAKES = {
  petal: { colors: [0xf9b8cc, 0xffd9e4, 0xf08fae], wind: [0.7, -0.75, 0.35], wave: 0.55, size: [0.19, 0.14], spin: 1, shine: 0, amount: 0.8 },
  leaf: { colors: [0xb9dd6a, 0xffe08a, 0x7cbf56], wind: [0.8, -0.5, 0.4], wave: 0.5, size: [0.16, 0.1], spin: 1, shine: 0, amount: 0.38 },
  snow: { colors: [0xffffff, 0xf3faff, 0xdcefff], wind: [0.45, -1.15, 0.25], wave: 0.3, size: [0.13, 0.13], spin: 0, shine: 0.12, amount: 1 },
  sand: { colors: [0xf6d999, 0xe2b566, 0xfff0c4], wind: [3.4, -0.12, 1.1], wave: 0.22, size: [0.26, 0.06], spin: 0, shine: 0, amount: 0.6 },
  ember: { colors: [0xffc04a, 0xff7a2c, 0xffe9a8], wind: [0.3, 0.85, 0.2], wave: 0.35, size: [0.1, 0.1], spin: 0, shine: 1, amount: 0.65 },
  firefly: { colors: [0xf4ff8c, 0xffe86a, 0xc8ff8a], wind: [0.12, 0.03, 0.1], wave: 1.1, size: [0.11, 0.11], spin: 0, shine: 1, blink: 1, amount: 0.4 },
  spray: { colors: [0xffffff, 0xd6f5ff, 0xf4fdff], wind: [1.5, 0.12, 0.7], wave: 0.4, size: [0.1, 0.1], spin: 0, shine: 0.1, amount: 0.45 },
};

// 어느 맵 어느 지역에서 무엇이 날리는지 (night = 밤인지). 밤에는 풀밭에 반딧불이가 나온다
export function flakeFor(mapId, zone, night) {
  if (zone === 'snowfield' || mapId === 'snow') return 'snow';
  if (zone === 'volcano') return 'ember';
  if (night && (zone === 'plaza' || zone === 'forest') && mapId !== 'desert' && mapId !== 'volcano') return 'firefly';
  if (mapId === 'ocean') return 'spray';
  if (mapId === 'volcano') return 'ember';
  if (zone === 'desert' || mapId === 'desert') return 'sand';
  return mapId === 'sky' ? 'petal' : 'leaf';
}

export function createAtmosphere(scene, { mapId = 'classic', zoneAt = null, groundAt = null, calm = false } = {}) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const seed = new Float32Array(COUNT * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.instanceCount = 0;
  const u = {
    uCam: { value: new THREE.Vector3() }, uMid: { value: new THREE.Vector3() }, uDrift: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...BOX) },
    uTime: { value: 0 }, uShow: { value: 0 }, uLight: { value: 1 }, uWave: { value: 0 }, uSpin: { value: 0 }, uBlink: { value: 0 }, uSize: { value: new THREE.Vector2() },
    uC0: { value: new THREE.Color() }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide, toneMapped: false, fog: false,
    vertexShader: `attribute vec4 seed; uniform vec3 uCam, uMid, uDrift, uBox, uC0, uC1, uC2; uniform vec2 uSize; uniform float uTime, uShow, uLight, uWave, uSpin, uBlink;
      flat varying vec3 vTone;
      void main() {
        float a = uTime * (0.5 + floor(seed.w * 3.0) * 0.2) + seed.w * 40.0;
        vec3 at = seed.xyz * uBox + uDrift * (0.8 + 0.4 * floor(seed.w * 2.99)) + vec3(sin(a), sin(a * 2.0) * 0.4, cos(a)) * uWave;
        vec3 rel = mod(at - uMid, uBox) - uBox * 0.5; // 상자 안으로 되돌려 놓는다
        vec3 edge = 1.0 - abs(rel) / (uBox * 0.5);
        float size = min(min(edge.x, edge.z), edge.y) > 0.0 ? smoothstep(0.0, 0.22, min(min(edge.x, edge.z), edge.y)) : 0.0; // 상자 끝에서는 작아져 튀지 않는다
        size *= smoothstep(5.0, 10.0, distance(uMid + rel, uCam)) * uShow * (0.7 + 0.4 * seed.w); // 눈앞에는 없고 멀어질수록 제 크기 → 화면에서는 늘 작은 점이다
        size *= mix(1.0, smoothstep(-0.2, 0.7, sin(a * 2.0)), uBlink); // 반딧불이는 저마다 천천히 밝아졌다 어두워진다
        vec2 q = position.xy * uSize * size;
        float r = uSpin * a * 2.0; q.y *= mix(1.0, 0.35 + 0.65 * abs(cos(r)), uSpin); q = mat2(cos(r), sin(r), -sin(r), cos(r)) * q; // 꽃잎은 뒤집히며 돈다
        vec4 p = viewMatrix * vec4(uMid + rel, 1.0); p.xy += q;
        vTone = sqrt((seed.w < 0.4 ? uC0 : seed.w < 0.75 ? uC1 : uC2) * uLight);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: 'flat varying vec3 vTone; void main() { gl_FragColor = vec4(vTone, 1.0); }',
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'atmosphere'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.renderOrder = 3;
  scene.add(mesh);

  let kind = null, show = 0, look = null, lookT = 0, covered = false;
  function wear(next) {
    kind = next; look = FLAKES[next];
    [u.uC0, u.uC1, u.uC2].forEach((c, i) => c.value.setHex(look.colors[i]));
    u.uWave.value = look.wave; u.uSpin.value = look.spin; u.uBlink.value = look.blink || 0; u.uSize.value.set(look.size[0], look.size[1]);
    count();
  }
  function count() { geo.instanceCount = look ? Math.round(COUNT * look.amount * (calm ? CALM : 1)) : 0; }

  // bright: 1 = 낮, 0 = 밤 · zone을 주지 않으면 카메라 자리에서 찾는다
  function update(dt, camera, { bright = 1, zone = null } = {}) {
    const cp = camera.position;
    lookT -= dt;
    if (lookT <= 0) { // 머리 위가 막힌 곳(집·굴 안)에서는 날리지 않는다 — 가끔만 살핀다
      lookT = 0.4;
      const roof = groundAt ? groundAt(cp.x, cp.y + 12, cp.z) : null;
      covered = roof !== null && roof !== undefined && roof > cp.y + 0.3;
    }
    const want = flakeFor(mapId, zone || (zoneAt && zoneAt(Math.round(cp.x), Math.round(cp.z))) || 'plaza', bright < 0.32);
    // 종류를 바꿀 때는 작아졌다가 새 모양으로 커진다
    const goal = covered || want !== kind ? 0 : 1;
    show += Math.max(-dt * 1.4, Math.min(dt * 1.4, goal - show));
    if (want !== kind && show <= 0) wear(want);
    mesh.visible = show > 0 && geo.instanceCount > 0;
    if (!mesh.visible) return;
    const slow = calm ? 0.35 : 1, d = u.uDrift.value;
    u.uTime.value = (u.uTime.value + dt * slow) % (Math.PI * 200);
    d.x += look.wind[0] * dt * slow; d.y += look.wind[1] * dt * slow; d.z += look.wind[2] * dt * slow;
    u.uCam.value.copy(cp);
    const m = camera.matrixWorld.elements; // 보는 쪽(−z축)으로 상자를 민다 → 등 뒤에 낭비하지 않는다
    u.uMid.value.set(cp.x - m[8] * AHEAD, cp.y - m[9] * AHEAD * 0.5, cp.z - m[10] * AHEAD);
    u.uShow.value = show;
    u.uLight.value = look.shine + (1 - look.shine) * (0.12 + 0.88 * bright);
  }

  return {
    update,
    setCalm(on) { calm = !!on; count(); },
    stats: () => ({ kind, live: mesh.visible ? geo.instanceCount : 0, drawCalls: mesh.visible ? 1 : 0 }),
    dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}
