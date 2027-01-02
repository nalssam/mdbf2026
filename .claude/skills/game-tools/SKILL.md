---
name: game-tools
description: 게임 도구 고르기, 게임 스킬 설치, 게임 효과음·도트 그림·복셀 모형·반 전체 퀴즈 도구, 게임 스튜디오, 큰 교육용 게임 프로젝트, 고도(Godot) 게임, 게임 개발 에이전트 같은 요청에 쓴다. 분필팩 gamify의 기본 묶음으로 충분한지 먼저 보고, 모자란 도구만 골라 설치하도록 하는 일·스킬 수·요금·필요한 프로그램을 비교해 한 단계씩 안내한다. 간단한 퀴즈 게임(edu-game), 복셀 한 장면(voxel-world), 상업용 게임 배포·결제·광고에는 쓰지 않는다.
---

# 게임 도구 골라서 설치하기

gamify 묶음은 **기본 설치**와 **골라서 설치**로 나뉜다. 스킬이 많을수록 이름과 설명이 늘 대화 자리를 차지하고 AI가 알맞은 스킬을 고르기 어려워지므로, 지금 만들 게임에 필요한 것만 더한다.

## 시작할 때

1. 작업 폴더의 `CLAUDE.md` 또는 `AGENTS.md`를 읽어 학교급·학년·교과를 반영한다.
2. 먼저 묻는다: 무엇을 만들고 싶은가(한 줄), 누가 쓰는가(교사 시연·학생 활동), 기간은 얼마인가. HTML 파일 하나로 충분하면 edu-game·voxel-world를 권하고 아무것도 설치하지 않는다.
3. 이미 설치된 플러그인을 확인한다(`claude plugin list`, Codex는 앱의 플러그인 화면).
4. 설치·복제는 교사가 **승인한 뒤에만** 한다. 결과물은 모두 **초안**이다.

## 개인정보 원칙

학생 실명·학번·생년월일·주소·연락처·가족관계·사진 등 개인을 알아볼 수 있는 정보가 보이면 작업을 멈추고 '학생A'처럼 가명으로 바꾸자고 제안한다. 결과물에는 개인정보를 넣지 않는다.

- 게임에 학생 이름·사진·목소리를 넣지 않는다. 학생 계정·로그인·점수 서버를 만들지 않는다.
- 유료 그림·음성 생성 API 키는 채팅에 붙여넣지 않고, 필요하면 교사가 환경변수로 직접 넣게 한다.

## 기본 설치 (요금 없음)

gamify 묶음을 고르면 함께 깔린다. 없으면 아래 설치 방법으로 채운다.

| 이름 | 하는 일 |
|---|---|
| voxel-edu-kit | 복셀 스타일 입히기, 수업 게이미피케이션 설계 |
| voxel-edugame-studio | 웹 게임 기획·구현·화면·시험 해 보기 스킬 5개 |
| pixel-art-sprites | 도트 그림·팔레트·걷기 동작·타일 요령 |

## 골라서 설치

| 이런 일을 하려면 | 이름 | 알아 둘 점 |
|---|---|---|
| 효과음 넣기 | plinkfx | 소리 303개, 요금 없음 |
| 학생이 QR로 들어오는 반 전체 퀴즈 | lesson-in-game | 교사 노트북이 서버가 된다. 화면 글은 영어·우크라이나어, 문제는 한국어 가능. 학교망이 막으면 안 열린다. 학생 이름 대신 모둠 이름을 쓴다 |
| 복셀 캐릭터·물건을 보기 좋게 | voxel-art | 설명서형 스킬 |
| 말이나 그림으로 복셀 모형 파일 만들기 | voxel-modeling | Python 필요 |
| 팝업북 느낌의 게임·장면 | papercraft | 분필팩의 종이 전개도 스킬과 이름이 같지만 다른 도구 |
| Three.js 게임의 그래픽·조작감 다듬기 | threejs-game-skills | 스킬 7개 |
| 넓은 블록 월드, 블록 부수기, GLB 내보내기 | voxel-engine-kit | 스킬 3개 |
| 느린 게임 고치기 | game-perf | 코드 점검 스킬 1개 |
| 퍼즐·타워 디펜스 같은 장르별 설계 | gamedev-skills | 스킬 29개라 설명이 길다 |
| 기획·아트·소리 담당을 나눠 맡기기 | game-studio-agents | 에이전트 17명, Claude Code 전용 |
| 캐릭터·맵 그림을 AI로 그리기 | agent-sprite-forge | **요금 주의**: 그림 API 키가 설정돼 있으면 그림마다 묻지 않고 쓴다 |
| 그림 한 장을 움직이는 캐릭터로 | sprite-gen | **사용량 주의**: ChatGPT 구독 사용량이나 API 요금이 든다. Python 3.11 이상 |
| Blender에서 만들어 내보내기 | blender-voxel-export | Blender 필요 |
| Bevy 엔진(Rust) | bevy-voxel | 개발자용 |

원본 저장소와 라이선스: https://github.com/nalssam/voxcel_Edugame_studio/blob/main/docs/materials.md

### 설치 방법 (승인 뒤, `이름`만 바꾼다)

- Claude Code: `claude plugin marketplace add nalssam/voxcel_Edugame_studio` 한 번, 그다음 `claude plugin install 이름@nalssam-voxel`
- Codex: `codex plugin marketplace add nalssam/voxcel_Edugame_studio` 한 번, 그다음 `codex plugin add 이름@nalssam-voxel`
- 설치한 뒤에는 **새 대화**를 연다. 다 쓴 도구는 `claude plugin uninstall 이름@nalssam-voxel`(Codex는 `codex plugin remove 이름@nalssam-voxel`)로 빼면 가벼워진다.
- 터미널이 어려우면 분필팩 사이트의 '설치 문장 만들기'에서 gamify를 고르고 필요한 도구에 표시해 새 문장을 붙여넣는다.

## 여러 차시에 걸친 큰 게임

HTML 파일 하나로 부족하면(여러 단계, 저장, 긴 이야기) 아래에서 **한 가지 길만** 고른다. 분필팩이 복사하지 않고 원 저장소에서 설치한다.

| 도구 | 하는 일 | 설치(승인 뒤) |
|---|---|---|
| Claude Code Game Studios (Donchitos/Claude-Code-Game-Studios, MIT) | 게임 개발 팀을 흉내 낸 에이전트 49개·작업 스킬 75개가 든 **프로젝트 템플릿** | 새 폴더로 복제: `git clone https://github.com/Donchitos/Claude-Code-Game-Studios.git 게임이름` 후 그 폴더에서 AI를 연다 |
| Godogen (htdt/godogen, MIT) | 말로 설명하면 Godot 4 게임을 설계·생성 | 설치 문장의 선택 도구 `godogen`(그림 생성 API 키는 선택) |
| Godot MCP (Coding-Solo/godot-mcp, MIT) | AI가 Godot 편집기를 열고 장면을 만들고 실행 | Godot을 먼저 설치한 뒤 선택 도구 `godot-mcp` |
| awesome-gamedev-agent-skills (gamedev-skills, Apache-2.0) | 엔진 12종에 걸친 스킬 82개 + 길잡이(router) | 선택 도구 `gamedev-full`. 설명만 약 8천 토큰이라 Pro 요금제에는 권하지 않는다. 위의 gamedev-skills 29개와 함께 깔지 않는다 |
| Godot 엔진 (godotengine/godot, MIT) | 2D·3D 게임 엔진 본체 | https://godotengine.org/download 에서 교사가 직접 설치 |

## 절차

1. 만들 게임을 한 줄로 정하고, 기본 묶음으로 되는지 먼저 판단한다.
2. 모자란 도구를 **한두 개만** 추천한다. 하는 일, 스킬 수, 요금, 필요한 프로그램을 함께 말한다.
3. 승인받은 도구만 설치한다. 이미 설치돼 있으면 건너뛴다.
4. 가장 작은 버전(한 장면, 한 퀘스트)을 먼저 만들어 실행해 보고, 교사와 함께 다음 단계를 정한다.
5. 학습 목표와의 연결은 gamify-plan 설계표로 관리한다.

## 하지 않는 일

- 선택 도구를 한꺼번에 모두 설치하기.
- 상업용 배포·결제·광고 넣기, 상용 게임 복제.
- 학생 개인정보 수집, 학교망 보안 우회.

## 점검

- [ ] 기본 묶음이나 HTML 파일 하나로 충분한지 먼저 확인했다.
- [ ] 설치·복제는 교사 승인 뒤에만 했고, 필요한 것만 골랐다.
- [ ] 요금이나 구독 사용량이 드는 도구는 설치 전에 알렸다.
- [ ] 도구마다 원 저장소와 라이선스를 알렸다.
- [ ] 학생 개인정보·API 키를 채팅이나 게임에 넣지 않았다.
