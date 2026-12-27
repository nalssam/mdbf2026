---
name: voxel-rig-export
description: 복셀 캐릭터를 부품으로 나눠 관절을 잡고, 동작이 든 GLB로 저장하거나 FBX로 바꿔 Unity, Unreal, Godot, Three.js에 넣을 때 쓴다. 동작 프레임마다 모형을 통째로 저장해 용량이 커지는 문제, 크기와 방향이 어긋나는 가져오기 문제를 다룬다. 사람형 뼈대와 스키닝은 blender-character-rigging을 쓴다.
---

# 복셀 리깅과 내보내기

복셀 캐릭터는 휘어지지 않으므로 스키닝 없이 딱딱한 부품을 관절에서 돌리면 된다. `assets/voxel-glb.js`는 부품마다 메시를 한 번만 넣고 동작은 각도로 저장한다.

머리, 몸, 팔, 다리 여섯 부품에 걷기 동작을 넣은 모형은 16KB였다. 같은 모형을 걷기 8장으로 통째로 저장하면 메시 데이터만 79KB이고, 동작을 더할 때마다 그만큼 또 는다.

## 방법 고르기

| 움직임 | 방법 |
|---|---|
| 걷기, 뛰기, 공격, 인사 | 부품과 관절(이 스킬) |
| 슬라임처럼 모양이 바뀜, 표정 | 그 부품만 프레임별 메시로 바꿔 끼운다 |
| 천, 부드러운 팔꿈치 | Blender 뼈대와 스키닝([blender-character-rigging](../../../blender-voxel-export/skills/blender-character-rigging/SKILL.md)) |
| 게임 안에서만 쓰는 짧은 동작 | 파일 없이 `THREE.Group`을 `update`에서 돌린다 |

## 부품 나누기

- 관절에서 자른다. 돌릴 때 틈이 보이지 않게 부품 끝을 한두 칸 겹친다.
- 부품의 원점이 회전 중심이다. 팔은 어깨, 다리는 골반, 머리는 목이 원점에 오도록 꼭짓점을 옮긴다.
- 캐릭터 원점은 두 발 사이 바닥, 앞은 +Z로 맞춘다.
- 이름은 `body`, `head`, `arm_l`, `arm_r`, `leg_l`, `leg_r`처럼 영문으로 통일한다. 같은 이름을 쓰는 캐릭터끼리 동작을 함께 쓸 수 있다.

## GLB 만들기

```js
const { encode, turn } = VoxelGLB;
const swing = (part, degrees) => ({
  part, path: 'rotation',
  times: [0, 0.25, 0.5, 0.75, 1],
  values: [0, degrees, 0, -degrees, 0].map((d) => turn('x', d)),
});
const glb = encode({
  scale: 1 / 16, // 16칸이 1미터
  parts: [
    { name: 'body', position: [0, 12, 0], mesh: body },
    { name: 'head', parent: 'body', position: [0, 10, 0], mesh: head },
    { name: 'arm_l', parent: 'body', position: [4, 9, 0], mesh: arm },
    // …
  ],
  clips: [{ name: 'walk', tracks: [swing('arm_l', 35), swing('leg_l', -30)] }],
});
```

- `mesh`는 `VoxelMesh.mesh` 결과다. 꼭짓점 위치에서 관절 위치를 빼서 넘긴다.
- 반복 동작은 첫 값과 마지막 값을 같게 한다. 한 번에 180도 이상 돌리면 반대로 돌 수 있으니 중간 값을 넣는다.
- Node에서는 `fs.writeFileSync('hero.glb', glb)`, 브라우저에서는 `new Blob([glb], { type: 'model/gltf-binary' })`로 저장한다.
- 저장한 파일은 Khronos glTF Validator로 검사한다. 오류가 하나라도 있으면 엔진에 넣기 전에 고친다.

## 엔진에 넣기

| 엔진 | 형식 | 가져올 때 |
|---|---|---|
| Three.js | GLB | `GLTFLoader`와 `AnimationMixer`. 이 스튜디오에는 로더가 없으니 r152와 같은 버전을 `vendor/`에 넣는다 |
| Godot | GLB | 그대로 연다. 고정 물체는 trimesh, 움직이는 물체는 상자나 캡슐 충돌을 쓴다 |
| Unity | FBX, 또는 glTFast 패키지로 GLB | 부품 관절만 있으므로 Humanoid가 아니라 Generic |
| Unreal | GLB 또는 FBX | 미터가 센티미터로 바뀌므로 사람 크기(약 180)와 비교한다 |

FBX는 비공개 형식이라 이 스킬이 직접 만들지 않는다. GLB를 Blender에서 열고 [blender-export-pipelines](../../../blender-voxel-export/skills/blender-export-pipelines/SKILL.md)의 `unity_skeletal`이나 `unreal_skeletal` 설정으로 내보낸다.

공통으로 확인할 것은 다음과 같다.

- **크기:** 가져온 물체의 배율이 1인지 본다. 100이나 0.01이면 내보낼 때 단위를 고친다.
- **방향:** 앞을 보는지, 누워 있지 않은지 본다. 엔진에서 돌려 맞추지 말고 원본을 고쳐 다시 내보낸다.
- **색:** 이 GLB는 텍스처 대신 꼭짓점 색을 쓴다. 회색으로 나오면 재질에서 꼭짓점 색(Vertex Color)을 켠다. 텍스처 팔레트를 쓴 모형은 필터를 Nearest(Point)로, 밉맵을 끔으로 바꾼다.
- **충돌:** 보이는 메시 대신 상자나 캡슐을 쓴다.

## 점검

- [ ] 관절을 끝까지 돌려도 부품 사이가 벌어지지 않는다.
- [ ] 동작이 이어지는 순간 튀지 않는다.
- [ ] 엔진에서 배율 1, 앞 방향, 발 위치가 맞다.
- [ ] 파일 크기를 적고, 동작을 하나 더했을 때 얼마나 느는지 봤다.
