---
name: voxel-world-engine
description: 넓은 복셀 세계를 청크로 읽고 내리며, 캐릭터 충돌, 블록 고르기와 놓기, 폭발과 파괴, 받침을 잃은 구조물 떨어뜨리기를 만들 때 쓴다. 땅 파기, 건축, 탐험 게임이나 벽을 뚫고 지나가는 문제에 알맞다. 메시 최적화는 voxel-meshing, 타격감과 카메라 흔들림은 game-feel을 쓴다.
---

# 복셀 세계: 청크, 충돌, 파괴

`assets/voxel-world.js`는 블록 데이터와 규칙만 맡고 화면은 그리지 않는다. 메시는 `voxel-meshing`의 `voxel-mesh.js`로 만든다. 둘을 합친 게임이 `assets/example-dig.js`에 있다.

## 스튜디오에 넣기

1. `voxel-mesh.js`와 `voxel-world.js`를 `src/`에 복사한다.
2. `index.html`에서 `src/studio.js`보다 앞에 두 파일을 `<script defer>`로 넣는다.
3. `example-dig.js`를 `src/games/voxel-dig.js`로 복사하고 [게임 모듈 안내](../../../../docs/game-api.md)대로 `src/catalog.js`에 `voxel-dig`를 등록한다.
4. `npm run check`와 `npm start`로 확인한다.

## 청크 로딩

```js
const world = new VoxelWorld({ generate: (x, y, z) => color, chunk: 16, height: 32 });
const { dropped } = world.update(player.x, player.z, { radius: 4, budget: 2 });
dropped.forEach(removeMesh);
for (const job of world.takeDirty(2)) replaceMesh(job.id, job.origin, VoxelMesh.mesh(job.size, job.get));
```

- 시작 화면에서 주변을 한꺼번에 읽고, 걷는 동안에는 `budget`만큼 나눠 읽는다.
- 내리는 거리 `keep`은 읽는 거리보다 한 칸 이상 멀다. 같으면 경계에서 읽기와 내리기가 되풀이된다.
- `generate`는 같은 좌표에 같은 답을 줘야 한다. `Math.random()`을 쓰면 다시 읽을 때 지형이 바뀐다.
- 플레이어가 바꾼 칸은 `world.edits`에 남아 다시 읽어도 유지된다. 저장 기능은 이 값만 저장하면 된다.
- 경계 칸을 고치면 이웃 청크도 다시 그릴 목록에 들어간다.

## 충돌

`world.move(발밑 위치, 이동량, [너비, 높이])`를 매 프레임 부른다.

- 위치는 발밑 가운데다. 너비를 0.7~0.8로 두면 한 칸 통로를 지난다.
- 이동을 반 칸씩 나누므로 빠르게 떨어져도 바닥을 통과하지 않는다.
- 땅에 서 있을 때도 중력을 계속 더해야 `grounded`가 맞게 나온다. `hit[1]`이 0이 아니면 세로 속도를 0으로 되돌린다.
- 아직 읽지 않은 청크는 벽으로 본다. 로딩이 늦어도 땅 밑으로 떨어지지 않는다.
- 놓을 블록이 플레이어와 겹치면 놓지 않는다. 겹친 상태에서 시작한 이동은 보정하지 않는다.
- 보이는 모형이 아니라 상자로 판정한다. 팔을 흔들어도 충돌 크기는 그대로다.

## 고르기와 놓기

`world.raycast(시작, 방향, 거리)`는 처음 맞은 칸 `cell`과 바로 앞 빈 칸 `previous`를 준다. 캘 때는 `cell`, 놓을 때는 `previous`를 쓴다. 메시에 광선을 쏘는 것보다 빠르고, 면을 합쳐도 칸을 정확히 찾는다.

## 파괴

`world.blast(중심, 반지름)`은 지운 칸 `removed`와 받침을 잃은 덩어리 `pieces`를 준다.

- `removed`로 조각 이펙트와 소리를 낸다. 조각은 최대 개수를 정하고 InstancedMesh 하나로 그린다. 지운 칸마다 물체를 만들면 삼각형과 드로 콜이 폭증한다.
- `pieces`는 이미 세계에서 지워져 있다. 메시 하나로 묶어 떨어뜨리고 잠시 뒤 없앤다.
- 맨 아래 층(`y = 0`)에 이어진 칸은 받쳐진 것으로 본다. 무게와 재질 강도는 계산하지 않는다.
- `limit`칸보다 큰 덩어리는 떨어지지 않는다. 큰 건물을 무너뜨릴 때만 늘리고, 늘린 만큼 걸리는 시간을 잰다.
- 단단한 블록이 필요하면 색마다 부서지는 횟수를 표로 두고 `blast` 대신 `set(x, y, z, 0)`을 쓴다.

## 조작감 더하기

판정이 정확한지 먼저 확인한 뒤 넣는다. 히트스톱, 카메라 흔들림, 소리의 세기는 [game-feel](../../../gamedev-skills/skills/game-feel/SKILL.md), 효과음은 [plinkfx](../../../plinkfx/skills/plinkfx/SKILL.md)를 따른다. 스튜디오에서 히트스톱은 게임의 `update(dt)`에서 잠깐 `dt`를 0으로 바꿔 만든다. 흔들림과 화면 번쩍임은 끌 수 있게 한다.

## 점검

- [ ] 가장 빠른 속도로 벽과 바닥에 부딪혀 통과하지 않는지 봤다.
- [ ] 좌표가 음수인 곳에서도 캐기와 놓기가 맞다.
- [ ] 멀리 갔다 돌아와도 판 자리가 남아 있다.
- [ ] 청크 경계의 블록을 부숴도 구멍 뒤가 비어 보이지 않는다.
- [ ] 게임을 끝내고 다시 들어가도 정상이다.
