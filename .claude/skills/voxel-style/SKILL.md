---
name: voxel-style
description: 3D 장면이나 게임을 부드러운 무광 장난감 디오라마 같은 복셀 스타일로 만들거나 바꿀 때 쓴다. "복셀 스타일로", "블록 느낌으로 바꿔줘", 마을·건물·캐릭터·소품을 코드로 만드는 복셀 모델링 요청에 맞다. .vox 파일 제작(voxel-modeling), 게임 규칙 설계(voxel-project-studio)에는 쓰지 않는다.
---

# 복셀 스타일 입히기

이 저장소의 복셀 스타일 프롬프트를 바로 쓰게 하는 스킬이다. 규칙과 치수는 아래 두 파일에 있다.

| 파일 | 고르는 때 |
|---|---|
| [축약판](references/voxel-style-prompt-short.md) | Three.js 프로젝트에서 장면 하나를 빠르게 바꿀 때 |
| [전체판](references/voxel-style-prompt.md) | 새 장면을 만들거나 모델이 여러 개일 때, 다른 엔진을 쓸 때 |

## 순서

1. 파일 맨 위의 네 줄(Project, Scope, Subjects, Target)을 대화와 코드에서 찾아 채운다. Scope와 Subjects를 알 수 없으면 장면과 물체 목록을 보여 주고 먼저 묻는다.
2. 이 저장소의 게임이면 Project에 `src/games/`와 Three.js r152를 적고, 루트의 `docs/game-api.md`를 함께 읽는다.
3. 고른 파일을 끝까지 읽고 그대로 따른다. 게임 규칙, 충돌, 카메라는 바꾸지 않는다.
4. 교실 태블릿에서 쓸 게임이면 Target을 저사양 태블릿, 30fps 이상으로 둔다.
5. 끝나면 바꾼 장면, 건드리지 않은 것, 직접 확인한 화면을 알려 준다.

상용 게임의 캐릭터, 이름, 로고는 만들지 않는다.
