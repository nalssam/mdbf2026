# 설치된 게임 개발 스킬 세트

BlockQuest(복셀 게임) 작업에 쓰려고 프로젝트에 넣어 둔 공개 스킬 세트 5종과 분필팩 0.11.0의 게이미피케이션 개발 팩입니다.
`.claude/skills/` 아래에 있으므로 이 저장소에서 여는 모든 Claude Code 세션에서 바로 쓸 수 있습니다.

| 세트 | 출처 (커밋) | 라이선스 | 내용 |
| --- | --- | --- | --- |
| Claude Code Game Studios | nalssam/Claude-Code-Game-Studios (abc0de79d6ce), 원본 Donchitos | MIT | 스킬 78개 + 에이전트 49개. `/prototype`, `/team-polish`, `/perf-profile`, `/balance-check` 등 스튜디오 작업 흐름 |
| Three.js Skills | CloudAI-X/threejs-skills (0e181866f095) | MIT | 스킬 13개. three.js 기초·조명·재질·성능·셰이더 등 |
| Three.js Game Skills | majidmanzarpour/threejs-game-skills (def2d5b2525b) | MIT | 스킬 10개. `threejs-game-director`가 그래픽·게임플레이·UI·QA 스킬을 지휘 |
| Game Creator | OpusGameLabs/game-creator (53676bd2a524) | MIT | 스킬 30개 + 에이전트 4개. `/make-game`, `/improve-game`, `/qa-game`, `threejs-game`, `threejs-perf` 등 |
| Awesome Gamedev Agent Skills | gamedev-skills/awesome-gamedev-agent-skills (47ad654288b1) | Apache-2.0 | 스킬 82개 + 라우터. `gamedev-router`가 엔진·분야·장르별 스킬로 안내 |
| 분필 게이미피케이션 개발 팩 0.11.0 | nalssam/bunpil_pack (32f94a7a880a) | MIT, 참고 자료는 CC BY 4.0 | 스킬 4개. `gamify-plan` 수업 설계, `edu-game` 게임 규칙·캐릭터 움직임 고르기, `voxel-world` 복셀 교육 월드, `game-tools` 도구 고르기 |
| 분필팩 gamify 기본 묶음 | nalssam/voxcel_Edugame_studio (26d3425e04d6) | 날쌤 자료, MIT, Apache-2.0 | 스킬 7개. `voxel-style`, `game-studio`, `web-game-foundations`, `three-webgl-game`, `game-ui-frontend`, `game-playtest`, `pixel-art-sprites` |
| 분필팩 gamify 선택 도구 5종 | nalssam/voxcel_Edugame_studio (26d3425e04d6) | MIT, Apache-2.0, 소리 정의는 CC0 | 스킬 7개. `voxel-modeling`·`voxel-art` 복셀 모형(총 등), `voxel-meshing`·`voxel-world-engine`·`voxel-rig-export` 복셀 엔진, `plinkfx` 효과음 정의 303개, `game-perf` 프레임 점검 |

라이선스 원문은 `.claude/third-party-licenses/`에 있습니다.

## 원본과 다르게 설치한 부분

- 이름 바꿈: Game Studios의 `code-review`, `help`, `settings`는 Claude Code 기본 명령과 이름이 겹쳐
  `gs-code-review`, `gs-help`, `gs-settings`로 설치했습니다. Awesome Gamedev의 `router`는 `gamedev-router`로 설치했습니다.
- 넣지 않음: Game Studios의 `hooks/`(공용 함수 `yaml-helper.sh`만 포함)·`settings.json`·`statusline.sh`,
  Game Creator의 `settings.json`(모든 세션을 game-creator 에이전트로 바꾸고 입력 훅을 겁니다).
  세션 동작과 권한을 자동으로 바꾸는 파일이라 뺐습니다.
- 넣지 않음: Game Creator의 `monetize-game`, `playdotfun`. 지갑 연결·토큰 보상 방식의 수익화 스킬이라
  초등 교실용 게임에는 맞지 않습니다.
- Game Creator의 보조 스크립트와 템플릿은 `.claude/game-creator/`에 있습니다. 스킬 본문이 `scripts/…`,
  `templates/…`라고 부르는 파일이 여기에 있습니다.
- Awesome Gamedev는 `skills/<분류>/<스킬>` 구조를 `.claude/skills/<스킬>`로 폈습니다.

- 분필팩: 설치 스크립트를 돌리지 않고 gamify 기본 묶음의 스킬 파일만 옮겼습니다. `gamify-plan`은 두 저장소에 다 있어
  분필팩 것을 넣었고, Codex 전용 `agents/openai.yaml`은 뺐습니다. Game Studio 스킬이 읽는 참고 문서는 `.claude/references/`에 있습니다.
- 분필팩의 선택 도구는 스킬 이펙트·총·그래픽 작업에 필요한 무료 도구 5종만 넣었습니다. 그림 AI처럼 요금이 드는 도구는 뺐습니다.
  voxel-engine-kit의 `voxel-world`는 분필팩 `voxel-world`와 이름이 겹쳐 `voxel-world-engine`으로 설치했습니다.

## BlockQuest에 적용하는 분필팩 원칙

- 점수(XP)는 쌓이기만 하고 깎이지 않는다. 틀리면 힌트를 보여 주고 다시 도전하게 한다.
- 이름이 들어간 순위표 대신 개인 성장과 우리 반이 함께 채우는 목표를 보여 준다.
- 끝나면 맞힌 개수와 "다시 볼 개념"을 보여 준다.
- 캐릭터마다 움직임을 다르게 하고(속도만 다른 것은 같은 움직임), 여럿이면 밀어내기를 함께 쓴다.
- 색만으로 뜻을 구분하지 않고, 번쩍임과 흔들림을 줄이는 설정을 둔다.
- 선생님이 직접 요청한 기능(총, 좀비, 동시 접속)은 팩의 일반 지침보다 우선한다.

## 지우는 법

세트 하나를 빼려면 해당 스킬 폴더를 지우면 됩니다. 전부 빼려면 이 파일과 함께
`.claude/skills`, `.claude/agents`, `.claude/docs`, `.claude/rules`, `.claude/engines`, `.claude/genres`,
`.claude/scripts`, `.claude/hooks`, `.claude/game-creator`, `.claude/references`, `.claude/third-party-licenses`를 지웁니다.
