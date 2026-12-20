# 설치된 게임 개발 스킬 세트

BlockQuest(복셀 게임) 작업에 쓰려고 프로젝트에 넣어 둔 공개 스킬 세트 5종입니다.
`.claude/skills/` 아래에 있으므로 이 저장소에서 여는 모든 Claude Code 세션에서 바로 쓸 수 있습니다.

| 세트 | 출처 (커밋) | 라이선스 | 내용 |
| --- | --- | --- | --- |
| Claude Code Game Studios | nalssam/Claude-Code-Game-Studios (abc0de79d6ce), 원본 Donchitos | MIT | 스킬 78개 + 에이전트 49개. `/prototype`, `/team-polish`, `/perf-profile`, `/balance-check` 등 스튜디오 작업 흐름 |
| Three.js Skills | CloudAI-X/threejs-skills (0e181866f095) | MIT | 스킬 13개. three.js 기초·조명·재질·성능·셰이더 등 |
| Three.js Game Skills | majidmanzarpour/threejs-game-skills (def2d5b2525b) | MIT | 스킬 10개. `threejs-game-director`가 그래픽·게임플레이·UI·QA 스킬을 지휘 |
| Game Creator | OpusGameLabs/game-creator (53676bd2a524) | MIT | 스킬 30개 + 에이전트 4개. `/make-game`, `/improve-game`, `/qa-game`, `threejs-game`, `threejs-perf` 등 |
| Awesome Gamedev Agent Skills | gamedev-skills/awesome-gamedev-agent-skills (47ad654288b1) | Apache-2.0 | 스킬 82개 + 라우터. `gamedev-router`가 엔진·분야·장르별 스킬로 안내 |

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

## 지우는 법

세트 하나를 빼려면 해당 스킬 폴더를 지우면 됩니다. 전부 빼려면 이 파일과 함께
`.claude/skills`, `.claude/agents`, `.claude/docs`, `.claude/rules`, `.claude/engines`, `.claude/genres`,
`.claude/scripts`, `.claude/hooks`, `.claude/game-creator`, `.claude/third-party-licenses`를 지웁니다.
