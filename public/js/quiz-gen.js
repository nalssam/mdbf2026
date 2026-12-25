// 자동 규칙 퀴즈 생성기 — AI 없이 수업 글에서 문항 초안을 만든다. (서버와 정적 사이트가 함께 쓴다)
// 브라우저: window.BQGen / Node: require('../public/js/quiz-gen.js')
// 원칙: 정답·오답에는 깨끗한 명사만 쓴다 · 알맞은 오답이 없으면 억지로 채우지 않고 건너뛴다 · 초안은 선생님이 꼭 확인한다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BQGen = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const NB = '\u00a0'; // '증산 작용'처럼 띄어 쓴 낱말을 한 덩어리로 묶는 표시

  // ---------- 낱말 모둠: 같은 모둠의 낱말끼리만 바꿔치기한다 ----------
  // '~'로 시작하는 모둠은 바꿔도 맞는 말이 되기 쉬워서 뜻풀이 문제의 보기로만 쓴다. '_'는 띄어쓰기.
  const GROUPS = [
    // 과학
    '뿌리 줄기 잎 꽃 열매 씨', '엽록체 기공 물관 체관 세포벽', '암술 수술 꽃잎 꽃받침', '산소 이산화탄소 질소 수소 헬륨',
    '고체 액체 기체', '광합성 증산_작용 호흡 꽃가루받이', '심장 폐 간 콩팥 방광 식도 작은창자 큰창자', '코 혀 귀 피부',
    '수성 금성 화성 목성 토성 천왕성 해왕성', '태양 지구 달 별', '자전 공전', '봄 여름 가을 겨울', '~비 눈 안개 이슬 서리 구름 우박',
    '화강암 현무암 이암 사암 역암', '용암 마그마 화산재 화산_가스', '포유류 조류 파충류 양서류 어류 곤충', '알 애벌레 번데기 어른벌레',
    '생산자 소비자 분해자', '전도 대류 복사', '전기_에너지 빛에너지 열에너지 운동_에너지 위치_에너지 화학_에너지', '~금속 나무 고무 플라스틱 유리',
    '용질 용매 용액', '산성 염기성 중성', '동쪽 서쪽 남쪽 북쪽', '증발 끓음 응결', '~얼음 물 수증기', '온도계 습도계 저울 나침반 현미경 돋보기 망원경',
    '탄수화물 단백질 지방 비타민 무기질', '녹말 포도당 단백질 지방', '화석 지층 화산 암석', '침식 운반 퇴적', '상류 중류 하류', '밀물 썰물',
    '떡잎 본잎 꼬투리 꽃봉오리', '아가미 지느러미 더듬이 비늘', '흙 모래 자갈 진흙', '풍력 수력 화력 태양광', '백혈구 적혈구 혈소판',
    '볼록_렌즈 오목_렌즈 거울 프리즘', '전구 전지 전선 스위치', '균류 세균 원생생물 바이러스', '이른_아침 한낮 저녁 한밤중',
    // 사회
    '~대한민국 중국 일본 미국 러시아 베트남 영국 프랑스 독일', '서울 부산 대구 인천 광주 대전 울산', '경기도 강원도 충청도 전라도 경상도 제주도',
    '울릉도 독도 제주도 강화도 거제도', '농촌 어촌 산지촌 도시', '농업 어업 임업 축산업 공업 서비스업', '~산지 평야 하천 해안 섬', '국회 정부 법원 헌법재판소',
    '입법부 행정부 사법부', '~시청 구청 도청 주민_센터', '~소방서 경찰서 보건소 우체국 도서관 박물관', '보통_선거 평등_선거 직접_선거 비밀_선거',
    '대통령 국무총리 국회의원 판사 도지사', '생산 소비 분배 저축', '수요 공급', '수출 수입', '~기차 버스 비행기 자동차 지하철 자전거', '~편지 전화 인터넷 봉수 파발',
    '방위표 축척 기호 등고선 범례', '자유권 평등권 참정권 청구권 사회권', '교육의_의무 납세의_의무 국방의_의무 근로의_의무', '~설날 추석 단오 한식 정월_대보름 동지',
    '아시아 유럽 아프리카 북아메리카 남아메리카 오세아니아', '태평양 대서양 인도양 북극해 남극해', '적도 위도 경도', '열대_기후 건조_기후 온대_기후 냉대_기후 한대_기후',
    '법원 경찰서 소방서 시청', '법률 조례 헌법 규칙', '지방_의회 지방_자치_단체 주민_자치회', '~가족 이웃 친구 친척', '~재활용품 음식물_쓰레기 일반_쓰레기',
    // 역사
    '고조선 고구려 백제 신라 가야 발해 고려 조선', '세종 태종 세조 성종 영조 정조 광해군 고종', '세종대왕 광개토대왕 장수왕 근초고왕 진흥왕 문무왕',
    '이순신 강감찬 서희 을지문덕 김유신 계백 장보고 권율', '안중근 유관순 윤봉길 김구 안창호 이봉창', '정약용 박지원 이익 박제가 김정호 장영실',
    '단군왕검 주몽 온조 박혁거세 왕건 이성계 대조영', '구석기 신석기 청동기 철기', '삼국사기 삼국유사 동의보감 목민심서 경국대전 훈민정음',
    '측우기 앙부일구 자격루 혼천의 거중기 첨성대', '석굴암 불국사 첨성대 다보탑 석가탑 팔만대장경', '경복궁 창덕궁 창경궁 덕수궁 경희궁', '고인돌 비파형_동검 빗살무늬_토기 주먹도끼',
    '임진왜란 병자호란 정묘호란', '살수대첩 귀주대첩 한산도_대첩 행주대첩 명량대첩', '양반 중인 상민 천민', '한양 개경 평양 경주 부여', '불교 유교 도교 천주교',
    '집현전 규장각 성균관 홍문관', '한글 한자 이두', '고려청자 분청사기 백자 토기', '수원_화성 남한산성 북한산성 공산성', '한강 금강 낙동강 영산강 압록강 두만강',
    // 국어
    '명사 동사 형용사 부사 대명사', '주어 서술어 목적어 보어', '설명문 논설문 기행문 일기 편지 동화 동시 전기문 독후감 극본', '~주장 근거 예시', '서론 본론 결론',
    '인물 사건 배경', '유의어 반의어 다의어 동형어', '비슷한말 반대말', '고유어 한자어 외래어', '직유법 은유법 의인법', '자음 모음 받침', '속담 관용어 표준어 방언', '높임말 반말',
    '마침표 쉼표 물음표 느낌표 따옴표', '처음 가운데 끝', '중심_문장 뒷받침_문장 제목', '발단 전개 절정 결말', '국어사전 백과사전 영어사전', '글쓴이 읽는이 주인공 해설자',
    // 안전·생활
    '~안전모 무릎_보호대 팔꿈치_보호대 보호_장갑', '~소화기 소화전 완강기 화재경보기 비상벨', '~지진 화재 태풍 홍수 폭염 한파 산사태 황사 가뭄', '계단 엘리베이터 베란다 옥상',
    '횡단보도 차도 주차장 자전거도로', '빨간불 초록불 노란불', '심폐소생술 자동심장충격기 인공호흡 지혈', '책상 의자 창문 책장', '빨간색 파란색 노란색 초록색',
    // 수학·예술
    '분수 소수 자연수', '삼각형 사각형 오각형 육각형', '분모 분자', '예각 둔각 직각', '장구 북 꽹과리 징', '피아노 바이올린 첼로 플루트',
  ];
  // 서로 바꾸면 틀림없이 틀린 말이 되는 모둠(나라·인물·사건)의 첫 낱말. 식물의 부분이나 장소 같은 낱말은 바꿔도 맞는 말일 때가 많아 O/X에 쓰지 않는다.
  const PROPER = new Set(['고조선', '세종', '세종대왕', '이순신', '안중근', '정약용', '단군왕검', '임진왜란', '살수대첩']);
  // 안전·응급 처치 문장으로는 틀린 문장을 만들지 않는다 (잘못된 행동을 외울 수 있다)
  const SAFETY = /가슴 ?압박|심폐|심장충격기|인공호흡|응급|구급|구조|자전거|킥보드|횡단보도|차도|신호등|빨간불|초록불|교통|대피|비상|소화기|소화전|화재|불이 나|불을 끄|지진|태풍|감전|콘센트|안전|헬멧|보호대|구명|물놀이|화상|다치|다친|위험|낯선 사람|유괴|몸을 낮추|(?:^|\D)1(?:19|12|10|17)(?!\d)/;
  // 끝 글자가 조사처럼 보이는 명사와 자주 나오는 명사 (잘못 자르지 않게 한다)
  const NOUNS = ('온도 습도 지도 속도 태도 정도 제도 포도 파도 수도 농도 고도 용도 각도 철도 난이도 효도 반도 한반도 궤도 의도 보도 인도 밀도 빈도 강도 '
    + '국가 작가 화가 음악가 휴가 평가 증가 참가 추가 물가 바닷가 강가 건축가 독립운동가 사업가 전문가 예술가 소설가 과학자 '
    + '회의 주의 강의 합의 협의 동의 정의 예의 결의 논의 토의 민주주의 도로 통로 회로 항로 진로 경로 수로 난로 피로 선로 미로 활주로 '
    + '결과 효과 사과 통과 성과 교과 학과 모과 기와 하나 바나나 누나 나라 바다 노래 언어 문어 계란 혼란 왜란 논란 피란 사랑 자랑 신랑 명랑 불만 비만 대만 '
    + '종이 아이 어린이 고양이 호랑이 사이 차이 나이 오이 먹이 높이 길이 넓이 깊이 놀이 무늬 원숭이 달팽이 지렁이 개구리 올챙이 잠자리 나비 벌 새 물고기 물이끼 이끼 곰팡이 버섯 '
    + '공기 전기 시기 경기 악기 무기 향기 감기 연기 세기 크기 굵기 줄기 모기 고기 이야기 비행기 사진기 세탁기 호흡기 분무기 계산기 용기 습기 대기 분위기 생기 위기 전성기 석기 토기 도자기 일기 절기 주기 온기 열기 '
    + '유적 업적 목적 면적 흔적 기적 해적 왜적 가지 토지 먼지 편지 의지 유지 에너지 메시지 단지 '
    + '물 불 흙 땅 산 강 빛 열 몸 밖 안 옆 뼈 피 뇌 손 발 입 이 왕 법 쌀 콩 별 돌 글 시 책 집 길 배 털 살 알 싹 '
    + '식물 동물 햇빛 양분 영양분 세포 엽록소 색소 관찰 실험 물질 자석 그림자 바람 기온 기후 날씨 계절 화분 화산 꽃가루 곤충 벌레 뿌리털 겉껍질 속씨 '
    + '백성 임금 신하 궁궐 전쟁 독립 만세 농사 문화재 문화유산 유물 무역 시장 고장 지역 도시 촌락 인구 환경 오염 자원 공장 회사 가게 은행 세금 투표 선거 민주 자치 권리 의무 질서 '
    + '문장 낱말 문단 글쓴이 주제 제목 의견 까닭 원인 토론 연극 시인 '
    + '가스 전선 헬멧 안전띠 손수건 수건 낙하물 운동장 대피소 비상구 구급차 소방차 신호등 보행자 운전자 승용차 어른 선생님 책가방 방석 전기 식용유').split(/\s+/);
  const SYNONYMS = [['세종', '세종대왕'], ['훈민정음', '한글'], ['태조', '이성계'], ['물', '수증기물'], ['바이러스', '세균'], ['법원', '사법부'], ['국회', '입법부'], ['정부', '행정부'], ['태양', '달', '별']];
  const MULTI_ALIAS = ['삼권_분립', '남중_고도', '주민_자치', '이산화_탄소', '세종_대왕', '광개토_대왕', '작은_창자', '큰_창자', '빛_에너지', '열_에너지', '단군_왕검', '한산도대첩', '살수_대첩', '귀주_대첩', '행주_대첩', '명량_대첩', '자동_심장_충격기', '심폐_소생술', '화재_경보기', '병자_호란', '자전거_도로', '국회_의원'];

  const words = (s) => String(s).replace(/^~/, '').split(/\s+/).filter(Boolean);
  const keyOf = (w) => String(w).replace(/[\s_\u00a0]/g, '');
  const show = (w) => String(w).replace(/[_\u00a0]/g, ' ');
  const groups = GROUPS.map((g) => ({ loose: g[0] === '~', proper: PROPER.has(words(g)[0]), items: words(g), keys: words(g).map(keyOf) }));
  const groupsOf = new Map();
  for (const g of groups) for (const k of g.keys) groupsOf.set(k, [...(groupsOf.get(k) || []), g]);
  const LEX = new Set([...groupsOf.keys(), ...NOUNS]);
  const MULTI = [...new Set([...GROUPS.flatMap(words), ...MULTI_ALIAS])].filter((w) => w.includes('_')).map((w) => w.split('_')).sort((a, b) => b.length - a.length);

  // 문장 속에서 뜻이 넓어 정답·오답으로 쓰면 이상한 낱말
  const GENERIC = new Set(('사람 사람들 우리 우리나라 때문 경우 방법 종류 모습 이용 사용 필요 중요 생활 자신 모두 서로 여러 다양 하나 둘 셋 첫째 둘째 셋째 부분 전체 가운데 정도 이상 이하 이후 이전 동안 다음 처음 마지막 '
    + '이것 그것 저것 이곳 그곳 저곳 여기 거기 무엇 누구 어디 언제 오늘 내일 어제 지금 요즘 예전 옛날 당시 시간 순간 하루 매일 매년 해마다 아침 저녁 '
    + '내용 활동 학습 공부 수업 문제 정답 자료 그림 사진 설명 이해 생각 마음 느낌 의미 이름 특징 특성 성질 역할 기능 구실 구조 원리 과정 현상 결과 원인 까닭 이유 목적 관계 영향 도움 노력 준비 시작 발달 발전 변화 증가 감소 형태 모양 크기 높이 길이 넓이 깊이 무게 색깔 소리 냄새 '
    + '위쪽 아래쪽 안쪽 바깥쪽 주변 근처 사이 바로 새로 따로 주로 스스로 실제 실제로 그대로 참으로 대부분 일부 각각 나머지 보통 특히 함께 거의 계속 다시 '
    + '관련 중심 편리 활용 자유 사실 정보 요소 규모 행동 태도 상황 상태 조건 기준 물건 물체 도구 대상 분야 세계 세상 나라 곳곳 군데 가지 방향 장소 자리 차이 공통점 차이점 장점 단점 예 이야기 말 글 뜻 수 것 곳 때 '
    + '밖 안 옆 어른 어린이 아이 친구 선생님 학생 이 손 발 입 몸 집 길 배 살 별 돌 책').split(/\s+/));
  // 명사처럼 보이지만 부사·관형어인 어절
  const FUNCTION_WORDS = new Set(('매우 아주 더 가장 여러 모든 다른 이 그 저 각 한 두 세 네 다섯 또 잘 못 안 약 큰 작은 온 새 첫 맨 꼭 다 덜 곧 이미 아직 항상 언제나 자주 가끔 거의 바로 새로 서로 스스로 따로 주로 함께 같이 많이 높이 깊이 멀리 빨리 천천히 조금 모두 '
    + '그대로 실제로 참으로 때로 홀로 대로 함부로 억지로 일부러 별로 저절로 골고루 때문에 덕분에 가운데 동안 특히 결국 마침내 드디어 비로소 점점 더욱 훨씬 오직 단지 만약 비록 어떤 이런 그런 저런 무슨 어느').split(/\s+/));

  // ---------- 글자·조사 ----------
  const HANGUL = /^[가-힣]+$/;
  const jong = (w) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : /[0136-8LMNRlmnr]$/.test(w) ? 1 : 0; };
  // [조사, 앞말 조건(c 받침 있음 · v 받침 없음 · r 받침 없음/ㄹ · u 받침(ㄹ 제외) · a 모두), 명사 증거로 믿을 만한가]
  const JOSA = [
    ['은', 'c', 0], ['는', 'v', 0], ['이', 'c', 1], ['가', 'v', 1], ['을', 'c', 1], ['를', 'v', 1], ['과', 'c', 1], ['와', 'v', 1], ['의', 'a', 1], ['에', 'a', 1], ['도', 'a', 0], ['만', 'a', 0],
    ['로', 'r', 1], ['으로', 'u', 1], ['로는', 'r', 1], ['으로는', 'u', 1], ['로도', 'r', 1], ['으로도', 'u', 1], ['로서', 'r', 1], ['으로서', 'u', 1], ['로써', 'r', 1], ['으로써', 'u', 1], ['로부터', 'r', 1], ['으로부터', 'u', 1],
    ['에서', 'a', 1], ['에서는', 'a', 1], ['에서도', 'a', 1], ['에서의', 'a', 1], ['에게', 'a', 1], ['에게는', 'a', 1], ['에게서', 'a', 1], ['에는', 'a', 1], ['에도', 'a', 1], ['에만', 'a', 1], ['과는', 'c', 1], ['와는', 'v', 1], ['과의', 'c', 1], ['와의', 'v', 1], ['과도', 'c', 1], ['와도', 'v', 1],
    ['까지', 'a', 1], ['까지는', 'a', 1], ['부터', 'a', 1], ['부터는', 'a', 1], ['보다', 'a', 1], ['보다는', 'a', 1], ['처럼', 'a', 1], ['마다', 'a', 0], ['만을', 'a', 1], ['만이', 'a', 1],
    ['이나', 'c', 0], ['나', 'v', 0], ['이란', 'c', 0], ['란', 'v', 0], ['이라고', 'c', 1], ['라고', 'v', 0], ['이라는', 'c', 1], ['라는', 'v', 0], ['이며', 'c', 0], ['며', 'v', 0], ['인', 'a', 0],
  ].sort((a, b) => b[0].length - a[0].length);
  // 받침에 따라 바뀌는 조사: [받침 있을 때, 없을 때, 정답이 드러나지 않게 함께 적는 꼴]
  const PAIRS = [['은', '는', '은(는)'], ['이', '가', '이(가)'], ['을', '를', '을(를)'], ['과', '와', '과(와)'], ['과는', '와는', '과(와)는'], ['과의', '와의', '과(와)의'], ['과도', '와도', '과(와)도'],
    ['이나', '나', '(이)나'], ['이란', '란', '(이)란'], ['이라고', '라고', '(이)라고'], ['이라는', '라는', '(이)라는'], ['이며', '며', '(이)며'],
    ...['', '는', '도', '서', '써', '부터'].map((t) => [`으로${t}`, `로${t}`, `(으)로${t}`])];
  const okBefore = (stem, need) => {
    const j = jong(stem);
    return need === 'a' || (need === 'c' ? j > 0 : need === 'v' ? j === 0 : need === 'r' ? j === 0 || j === 8 : j > 0 && j !== 8);
  };
  const pairOf = (josa) => PAIRS.find((p) => p[0] === josa || p[1] === josa);
  function fixJosa(word, josa) {
    const p = pairOf(josa);
    if (!p) return josa;
    const j = jong(word);
    return j > 0 && !(j === 8 && p[0].startsWith('으로')) ? p[0] : p[1];
  }
  const openJosa = (josa) => { const p = pairOf(josa); return p ? p[2] : josa; };

  // 통째로 명사인 꼴 (꽃가루받이, 윷놀이, 겨울살이 …)
  const WHOLE = /(받이|놀이|살이|먹이|걸이|벌이|어린이|고양이|호랑이|높낮이|젊은이|늙은이|종이|아이|사이|차이)$/;
  const KI = /(공기|전기|시기|경기|악기|무기|향기|감기|연기|세기|크기|줄기|모기|고기|이야기|행기|진기|탁기|화기|흡기|무기|산기|용기|습기|대기|위기|동기|후기|석기|토기|철기|자기|일기|절기|주기|기기|엽기|초기|말기|중기|온기|열기|굵기|밝기)$/;

  function parseWord(token, whole) {
    const w = token;
    if (LEX.has(keyOf(w)) || WHOLE.test(w) || (whole && whole.has(w))) return { stem: w, josa: '', strong: 0 };
    let first = null;
    for (const [josa, need, strong] of JOSA) {
      if (!w.endsWith(josa) || w.length === josa.length) continue;
      const stem = w.slice(0, -josa.length);
      if (!okBefore(stem, need)) continue;
      if (LEX.has(keyOf(stem)) || WHOLE.test(stem)) return { stem, josa, strong: 1 };
      if (/으$/.test(stem)) continue; // '밖으로'는 '밖으+로'가 아니다
      if (stem.length >= 2 && !first) first = { stem, josa, strong };
    }
    return first || { stem: w, josa: '', strong: 0 };
  }

  // 문장 → 어절 목록 {lead, core, tail, …parse}
  function tokenize(sentence, whole) {
    return sentence.split(' ').filter(Boolean).map((raw) => {
      const m = raw.match(/^([^가-힣A-Za-z0-9]*)([\s\S]*?)([^가-힣A-Za-z0-9]*)$/);
      const core = m[2].replace(/['‘’"“”]/g, '');
      const quoted = /['‘’"“”]/.test(raw);
      return { raw, lead: m[1], core, tail: m[3], quoted, ...(HANGUL.test(keyOf(core)) ? parseWord(core, whole) : { stem: core, josa: '', strong: 0, odd: true }) };
    });
  }

  // ---------- 문장 고르기 ----------
  const CONNECTIVE = /^(?:그리고|그러나|하지만|또한|또|그래서|따라서|그러므로|즉|그런데|한편|특히|반면에?|왜냐하면|그러면|결국|게다가|예를 들어|이처럼|이와 같이)[, ]+/;
  // 앞 문장을 봐야 뜻을 알 수 있는 말이 있으면 문제로 쓰지 않는다
  const CONTEXT = /(?:^|\s)(?:이|그|저|이것|그것|이곳|그곳|이때|그때|여기|거기|이러한|그러한|이런|그런|이렇게|그렇게|그는|그의|그가|그녀\S*|이들\S*|그들\S*|이는|이를|이로|이에|앞의|위의|아래의|위와|이와|나는|내가|나의|저는|제가|너는|네가)(?=\s|,)|(?:^|\s)(?:이|그)(?:것|곳|때)(?:은|는|이|을|를|에|의|에서|과|도|부터|까지)/;
  const LESSON_TALK = /(이번 시간|오늘은|배웁니다|배워 ?봅|배웠|알아봅|알아보|공부해|공부합|살펴봅|살펴보|단원|교과서|다음 시간|생각해 ?봅|이야기해 ?봅|써 ?봅|말해 ?봅|해 ?봅시다|합시다|봅시다|볼까요|까요|클릭|동영상|구독|출처)/;

  function cleanText(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/[\u00a0\u3000\t]/g, ' ').split('\n').map((l) => l.trim());
    // 인쇄 줄바꿈으로 잘린 긴 문장을 잇는다 ('낱말: 뜻'처럼 새로 시작하는 줄은 잇지 않는다)
    const ENTRY = /^(?:[가-힣][가-힣 ]{0,11}\s*[:：=]|\S+ '.+?' — )/;
    const joined = [];
    for (const l of lines) {
      const prev = joined[joined.length - 1];
      if (prev && prev.length >= 25 && !/[.!?:다요]$/.test(prev) && /^[가-힣]/.test(l) && !ENTRY.test(l)) joined[joined.length - 1] = `${prev} ${l}`;
      else joined.push(l);
    }
    return joined.map((l) => l
      .replace(/\([^()]*\)|（[^（）]*）|\[[^[\]]*\]/g, '')
      .replace(/^(?:[\s•·‧\-–—*▶▷►■□◆◇○●◦※☞✔✓>]+|\d{1,2}[.)]\s+|[①-⑳]\s*|[가-하][.)]\s+)+/, '')
      .replace(/\s+/g, ' ').replace(/ ([,.!?])/g, '$1').trim()).filter(Boolean);
  }
  function splitSentences(lines) {
    const out = [];
    const seen = new Set();
    for (const line of lines) {
      for (let s of line.replace(/([다요][.!?]+)\s*/g, '$1\n').split('\n')) {
        s = s.trim().replace(CONNECTIVE, '').trim();
        const n = s.length;
        if (n < 12 || n > 110 || !/[다요][.!]?$/.test(s) || /["“”?|\/]/.test(s)) continue;
        if (CONTEXT.test(s) || LESSON_TALK.test(s) || seen.has(s)) continue;
        seen.add(s);
        out.push(s.replace(/[.!]?$/, '.'));
      }
    }
    return out;
  }
  // 여러 어절로 된 낱말을 묶는다
  function bindMulti(s) {
    let out = s;
    for (const parts of MULTI) if (out.includes(parts.join(' '))) out = out.split(parts.join(' ')).join(parts.join(NB));
    return out;
  }

  // ---------- 명사 판별 ----------
  const VERB_C = /(었|았|였|했|겠|않|없|있|같|많|높|깊|낮|넓|좁|짧|얇|굵|밝|맑|젊|늙|받|얻|찾|먹|넣|읽|앉|찢|씻|잃|잊|닫|걷|남|숨|녹|죽|막|뽑|뜯|끓|심|놓|쌓|낳|닿|맞|맺|늦|붙|잡|입|묶|깎|닦|섞|볶|엮|참|담|감|검|곱|돕|눕|굽|업|접|뽐|옮|닮|삶|굶|곪)$/;
  const VERB_V = /(들어|올라|살아|돌아|날아|걸어|뛰어|넘어|흘러|지나|떠나|내려|찾아|기어|굴러|이어|따라|몰려|빠져|옮겨|달려|가져|다가|나아|자라|일어|태어|벗어|생겨|나타)$/;
  function buildLexicon(sentences) {
    const whole = new Set();
    const strongAll = new Map();
    for (const s of sentences) {
      for (const t of tokenize(s)) {
        if (t.odd || !t.josa || !t.strong) continue;
        if (!strongAll.has(t.stem)) strongAll.set(t.stem, new Set());
        strongAll.get(t.stem).add(t.josa);
      }
    }
    // '꽃가루받이를'이 있으면 '꽃가루받이'는 '꽃가루받+이'가 아니라 통째로 명사다
    for (const [stem, set] of strongAll) if (/[이의도가로과와나만]$/.test(stem) && ['을', '를', '이', '가', '의', '에서'].some((j) => set.has(j))) whole.add(stem);

    const info = new Map(); // 낱말 → {count, strong:Set, topic}
    sentences.forEach((s) => tokenize(s, whole).forEach((t, i) => {
      if (t.odd) return;
      const stem = t.josa && t.stem.length > 2 && t.stem.endsWith('들') && !LEX.has(t.stem) ? t.stem.slice(0, -1) : t.stem;
      const e = info.get(stem) || { count: 0, strong: new Set(), bare: 0 };
      e.count += 1;
      if (t.josa && t.strong) e.strong.add(t.josa);
      if (!t.josa) e.bare += 1;
      if (i === 0 && /^[은는]$/.test(t.josa)) e.topic = true;
      info.set(stem, e);
    }));
    const isNoun = (stem) => {
      const k = keyOf(stem);
      if (LEX.has(k)) return true;
      if (!HANGUL.test(k) || k.length < 2 || k.length > 8 || FUNCTION_WORDS.has(k) || /들$/.test(k)) return false;
      const e = info.get(stem);
      if (!e || !e.strong.size) return false;
      const ev = [...e.strong];
      const sure = ev.filter((j) => !['이', '가', '을', '에', '로'].includes(j));
      if (!sure.length && VERB_C.test(k) && ev.every((j) => j === '을' || j === '이')) return false;
      if (!sure.length && VERB_V.test(k)) return false;
      if (!sure.length && e.count < 2 && ev.every((j) => j === '에' || j === '로')) return false;
      if (/(적|함|됨|했음|있음|없음|하|되)$/.test(k) || (/기$/.test(k) && !KI.test(k))) return false;
      // 끝에 조사가 남은 꼴('씨를', '물과')은 버린다
      const base = k.slice(0, -1);
      if (/[은는이가을를의에와과도로]$/.test(k) && (LEX.has(base) || (info.get(base) && info.get(base).strong.size))) return false;
      return true;
    };
    return { whole, info, isNoun };
  }

  // ---------- 오답 고르기 ----------
  const clash = (a, b) => {
    const x = keyOf(a), y = keyOf(b);
    return x === y || x.includes(y) || y.includes(x) || SYNONYMS.some((s) => s.includes(x) && s.includes(y));
  };
  const shuffle = (arr, rand) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  function bestGroup(word, ctx) {
    const list = groupsOf.get(keyOf(word)) || [];
    const inText = (g) => g.keys.filter((k) => ctx.keys.has(k)).length;
    return [...list].sort((a, b) => inText(b) - inText(a))[0] || null;
  }
  function distractorsFor(answer, sentence, ctx, forDefinition) {
    const here = keyOf(sentence);
    const ok = (w, picked) => !here.includes(keyOf(w)) && !clash(w, answer) && !picked.some((p) => clash(p, w));
    const picked = [];
    const add = (pool) => { for (const w of pool) if (picked.length < 3 && ok(w, picked)) picked.push(show(w)); };
    const g = bestGroup(answer, ctx);
    if (g) {
      add(shuffle(g.items.filter((w) => ctx.keys.has(keyOf(w))), ctx.rand));
      add(shuffle(g.items, ctx.rand));
      if (!picked.length && !forDefinition) return null; // 같은 모둠이 모두 문장에 나와 있으면 답이 뻔하다
    }
    if (picked.length < 3) {
      // 같은 모둠이 모자라면 이 글에 나온 낱말로 채운다 (빈칸 문제는 모둠이 있는 낱말부터)
      const grouped = ctx.nouns.filter((w) => groupsOf.has(keyOf(w)) && !GENERIC.has(keyOf(w)));
      for (const pool of forDefinition ? [ctx.terms, grouped] : [grouped, ctx.terms]) add(shuffle(pool, ctx.rand));
      add(ctx.nouns.filter((w) => !GENERIC.has(keyOf(w)) && keyOf(w).length >= 2));
    }
    return picked.length === 3 ? picked : null;
  }

  // ---------- 뜻풀이 문제 ----------
  const HEADS = /(?:^|\s|의 )(것|곳|과정|현상|기관|부분|사람|나라|왕|임금|동물|식물|기체|액체|고체|물질|힘|방법|글|문화재|문화유산|날|도시|산|강|섬|바다|책|악기|도구|기구|시설|제도|신분|건물|탑|그림|글자|말|문장|낱말|행사|명절|운동|전쟁|싸움|사건|조약|단체|장군|학자|과학자|음식|놀이|마을|지역|작용|활동|일|돌|암석|별|행성|천체|색소|장치|규칙|약속|권리|의무|기술|종교|유물|유적|무덤|성|궁궐|절|학교|관청|기록|작품|표현|부호|기호|선|영양소|에너지|길|표지판|관)$/;
  const NOT_TERM = /^(학습|목표|준비물|활동|정리|예|예시|주의|제목|날짜|이름|단원|차시|참고|출처|질문|정답|답|문제|내용|시간|장소|대상|때|방법|순서|특징|종류|결과|이유|까닭|영상|채널|키워드|시트|슬라이드)$/;
  function termOf(raw, ctx) {
    let t = raw.replace(/['‘’"“”]/g, '').trim();
    const whole = /^[가-힣]+의 (?:원칙|법칙|원리|의무|권리|정신|날|길)$/.test(t); // '다수결의 원칙'은 통째로 한 낱말이다
    if (!whole) t = t.replace(/^[가-힣]+의 (?=[가-힣]+$)/, ''); // '지구의 공전' → '공전'
    const parts = t.split(/[ \u00a0]/);
    const k = keyOf(t);
    if (!HANGUL.test(k) || k.length > 10 || parts.length > 3 || GENERIC.has(k) || FUNCTION_WORDS.has(k) || parts.some((p) => NOT_TERM.test(p))) return null;
    if (k.length < 2 && !LEX.has(k)) return null;
    // 앞쪽 어절에 조사나 꾸미는 말이 붙어 있으면 낱말이 아니라 구절이다
    if (!whole && parts.slice(0, -1).some((p) => { const w = parseWord(p, ctx.whole); return w.josa || /[한된인은는]$/.test(p); })) return null;
    if (/(하|되|있|없|않)$/.test(k)) return null;
    return parts.join(' ');
  }
  function definitionOf(sentence, ctx) {
    const s = sentence.replace(/[.!]$/, '').replace(/\u00a0/g, ' ');
    let term, desc, m;
    if ((m = s.match(/^(.+)(?:을|를) (\S+(?: \S+)?)(?:이라고|라고)(?: 한다| 합니다| 해요|도 한다|도 합니다| 부른다| 부릅니다| 불러요| 말한다| 말합니다)$/))) {
      desc = m[1]; term = m[2];
      // '광합성이라고'에서 남은 '이'를 뗀다 ('꽃가루받이'처럼 원래 '이'로 끝나는 말은 그대로)
      const last = term.split(' ').pop();
      if (/이$/.test(last) && last.length > 2 && !LEX.has(last) && !WHOLE.test(last) && !ctx.whole.has(last) && jong(last.slice(0, -1))) term = term.slice(0, -1);
    } else if ((m = s.match(/^(\S+(?: \S+)?)(?:이란|란|은|는) (.+?)(?:을|를) (?:말한다|말합니다|말해요|뜻한다|뜻합니다|뜻해요|가리킨다|가리킵니다)$/))) {
      term = m[1]; desc = m[2];
    } else if ((m = s.match(/^(\S+(?: \S+)?)(?:이란|란|은|는) (.+?)(?:이다|입니다|이에요|예요|이었다|였다|이었습니다|였습니다)$/))) {
      term = m[1]; desc = m[2];
      if (!HEADS.test(desc)) return null;
    } else return null;
    term = termOf(term, ctx);
    desc = desc.replace(/^바로 /, '').trim();
    if (!term || desc.length < 8 || desc.length > 90 || !desc.includes(' ')) return null;
    if (/(하나|때문|가운데|중요한 \S+|필요한 \S+|좋은 \S+|이런 \S+|같은 것)$/.test(desc) || /^(우리|모두|매우|아주)/.test(desc)) return null;
    // 풀이에 답이 드러나면 문제가 되지 않는다 ('중심 문장'의 '문장'처럼 갈래를 나타내는 끝말은 괜찮다)
    const parts = term.split(' ');
    if (parts.some((p, i) => p.length >= 2 && (i < parts.length - 1 || parts.length === 1) && keyOf(desc).includes(p)) || keyOf(desc).includes(keyOf(term))) return null;
    return { term, desc };
  }
  // '광합성: 식물이 빛을 이용해 양분을 만드는 과정' 처럼 낱말과 풀이를 나란히 적은 줄 (발표 자료·표)
  function glossaryOf(line, ctx) {
    const m = line.match(/^['‘"“]?([가-힣][가-힣 ]{0,11}?)['’"”]?\s*(?:[:：=]|\s[–—-]\s)\s*(.{8,90})$/) || line.match(/^\S+ '(.+?)' — (?:뜻|설명|의미|정의|풀이|내용)[^:]*: ([^/]{8,90})/);
    if (!m) return null;
    const term = termOf(m[1], ctx);
    const desc = m[2].trim().replace(/[.。]$/, '');
    if (!term || /[?]/.test(desc) || !desc.includes(' ') || keyOf(desc).includes(keyOf(term)) || /^(이|그|저|이것|그것)(?=\s)/.test(desc)) return null;
    return { term, desc };
  }

  // ---------- 수 문제 ----------
  const NUMBER = /(^|[\s,약])(\d[\d,]*(?:\.\d+)?)(년대|년|개월|개|명|가지|도|℃|%|퍼센트|km|m|cm|kg|g|미터|킬로미터|센티미터|분|초|시간|일|번|배|층|마리|곳|권|종류|세기)(?=[에의은는이가을를과와로으까부보동마정쯤만 ,.]|$)/;
  const DATE = /(\d{1,2})월 (\d{1,2})일/;
  const COUNT_WORDS = ['두', '세', '네', '다섯', '여섯', '일곱', '여덟'];
  const COUNT = /(^|\s)(두|세|네|다섯|여섯|일곱|여덟) (가지|개|번|명|곳|단계|부분|종류|나라)(?=[에의은는이가을를과와로으 ,.]|$)/;
  const EMERGENCY = ['119', '112', '110', '117'];
  function numberOf(sentence, ctx) {
    let m;
    if ((m = sentence.match(/(^|\s)(119|112|110|117)(?=[에로을를과와번])/)) && EMERGENCY.filter((e) => sentence.includes(e)).length === 1) {
      const at = m.index + m[1].length;
      return { at, len: 3, answer: m[2], choices: EMERGENCY, hint: '어떤 일이 생겼을 때 거는 번호인지 떠올려 봐요.' };
    }
    if ((m = sentence.match(DATE))) {
      const mo = Number(m[1]), d = Number(m[2]);
      const all = [`${mo}월 ${d}일`, `${mo}월 ${d > 15 ? d - 10 : d + 10}일`, `${mo > 6 ? mo - 5 : mo + 5}월 ${d}일`, `${mo > 2 ? mo - 2 : mo + 2}월 ${d > 14 ? d - 7 : d + 7}일`];
      return { at: m.index, len: m[0].length, answer: all[0], choices: all, hint: '그날 있었던 일이나 계절을 떠올려 봐요.' };
    }
    // '1분에 100번'처럼 기준이 되는 앞의 수는 묻지 않는다
    if ((m = sentence.match(NUMBER)) && !/^에 \d/.test(sentence.slice(m.index + m[0].length))) {
      const at = m.index + m[1].length;
      const n = Number(m[2].replace(/,/g, '')), unit = m[3];
      const comma = m[2].includes(','), dec = (m[2].split('.')[1] || '').length;
      const fmt = (v) => (comma ? v.toLocaleString('en-US') : dec ? v.toFixed(dec) : String(v)) + unit;
      let near;
      if (unit === '년' && n >= 300 && n <= 2100) {
        // 글에 나온 다른 해를 먼저 쓰고, 같은 100년 안의 해도 하나 넣는다
        const same = n % 100 >= 50 ? n - 24 : n + 24;
        near = [same, ...ctx.years.filter((y) => y !== n && !sentence.includes(String(y))), n - 100, n + (n + 100 > 2025 ? -200 : 100), n - 54];
      } else {
        const step = dec ? 1 : n <= 12 ? 1 : n <= 30 ? 5 : n <= 100 ? 10 : 10 ** (String(Math.floor(n)).length - 1);
        // 정답보다 작은 보기가 몇 개일지 그때그때 정한다 (늘 셋째 보기가 정답이면 찍어서 맞힌다)
        const percent = /%|퍼센트/.test(unit);
        const down = [1, 2, 3].map((i) => n - i * step).filter((v) => v > 0);
        const up = [1, 2, 3].map((i) => n + i * step).filter((v) => !percent || v <= 100);
        const least = Math.max(0, 3 - up.length), most = Math.min(3, down.length);
        if (least > most) return null;
        const low = least + Math.floor(ctx.rand() * (most - least + 1));
        near = [...down.slice(0, low), ...up.slice(0, 3 - low)];
      }
      const picked = [];
      for (const v of near) if (picked.length < 3 && v > 0 && v !== n && !picked.includes(v)) picked.push(v);
      if (picked.length < 3 || !Number.isFinite(n)) return null;
      const all = [n, ...picked].sort((a, b) => a - b);
      const hint = unit === '년' && n >= 300 && n <= 2100 ? `${Math.floor(n / 100) * 100}년대에 있었던 일이에요.`
        : n > all[0] ? `${fmt(all[0])}보다 큰 수예요.` : `${fmt(all[3])}보다 작은 수예요.`;
      return { at, len: m[0].length - m[1].length, answer: fmt(n), choices: all.map(fmt), hint, sorted: true, year: unit === '년' };
    }
    if ((m = sentence.match(COUNT))) {
      const at = m.index + m[1].length;
      const i = COUNT_WORDS.indexOf(m[2]);
      const first = Math.max(0, i - 3), last = Math.min(i, COUNT_WORDS.length - 4);
      const from = first + Math.floor(ctx.rand() * (last - first + 1));
      const all = COUNT_WORDS.slice(from, from + 4).map((w) => `${w} ${m[3]}`);
      return { at, len: m[2].length + 1 + m[3].length, answer: `${m[2]} ${m[3]}`, choices: all, hint: '무엇이 있었는지 하나씩 손으로 꼽아 봐요.', sorted: true };
    }
    return null;
  }

  // ---------- 틀린 문장 만들기 (O/X) ----------
  // 문장 끝이나 조건을 반대로 바꾼다. 앞·뒤 말이 함께 있는 문장은 건드리지 않는다.
  const OPPOSITES = [
    ['높아진', '낮아진'], ['높아집', '낮아집'], ['높아져', '낮아져'], ['높을수록', '낮을수록'], ['높으면', '낮으면'], ['높다', '낮다'], ['높습니다', '낮습니다'], ['높아요', '낮아요'],
    ['많아진', '적어진'], ['많아집', '적어집'], ['많을수록', '적을수록'], ['많으면', '적으면'], ['많다', '적다'], ['많습니다', '적습니다'], ['많이', '적게'],
    ['커진', '작아진'], ['커집', '작아집'], ['커져', '작아져'], ['클수록', '작을수록'], ['크면', '작으면'], ['크다', '작다'], ['큽니다', '작습니다'],
    ['늘어난다', '줄어든다'], ['늘어납니다', '줄어듭니다'], ['늘어나고', '줄어들고'], ['늘어나면', '줄어들면'], ['늘어났', '줄어들었'],
    ['빨라진', '느려진'], ['빨라집', '느려집'], ['빠르게', '느리게'], ['빠르다', '느리다'], ['빠릅니다', '느립니다'], ['길어진', '짧아진'], ['길어집', '짧아집'], ['길다', '짧다'], ['깁니다', '짧습니다'],
    ['강할수록', '약할수록'], ['강해진', '약해진'], ['강해집', '약해집'], ['무거워진', '가벼워진'], ['무겁다', '가볍다'], ['무겁습니다', '가볍습니다'], ['넓어진', '좁아진'], ['넓어집', '좁아집'],
    ['뜨거워진', '차가워진'], ['뜨거워집', '차가워집'], ['따뜻해진', '차가워진'], ['따뜻해집', '차가워집'], ['올라간다', '내려간다'], ['올라갑니다', '내려갑니다'], ['올라가고', '내려가고'],
    ['증가한', '감소한'], ['증가합', '감소합'], ['증가하', '감소하'], ['증가했', '감소했'], ['맑아진', '흐려진'], ['좋아진', '나빠진'], ['승리하', '패배하'], ['승리했', '패배했'],
    ['여름', '겨울'], ['낮에', '밤에'], ['동쪽', '서쪽'], ['남쪽', '북쪽'], ['왼쪽', '오른쪽'], ['위쪽', '아래쪽'], ['안쪽', '바깥쪽'], ['빨간불', '초록불'], ['몸을 낮추고', '몸을 세우고'], ['천천히', '빠르게'],
  ].flatMap(([a, b]) => [[a, b], [b, a]]);
  const MUST = [
    [/(\S+)해야 (한다|합니다|해요)\.$/, (m) => `${m[1]}하지 않아도 ${{ 한다: '된다', 합니다: '됩니다', 해요: '돼요' }[m[2]]}.`],
    [/(\S+)하면 안 (된다|됩니다|돼요)\.$/, (m) => `${m[1]}해도 ${m[2]}.`],
    [/(뛰|놀|만지|타|열|서|건너|던지|장난치|기대|밀)(으?면) 안 (된다|됩니다|돼요)\.$/, (m) => {
      const go = { 뛰: '뛰어도', 놀: '놀아도', 만지: '만져도', 타: '타도', 열: '열어도', 서: '서도', 건너: '건너도', 던지: '던져도', 장난치: '장난쳐도', 기대: '기대도', 밀: '밀어도' }[m[1]];
      return `${go} ${m[3]}.`;
    }],
    [/ 수 (있다|있습니다|있어요)\.$/, (m) => ` 수 ${{ 있다: '없다', 있습니다: '없습니다', 있어요: '없어요' }[m[1]]}.`],
    [/ 수 (없다|없습니다|없어요)\.$/, (m) => ` 수 ${{ 없다: '있다', 없습니다: '있습니다', 없어요: '있어요' }[m[1]]}.`],
  ];
  const lastWord = (s) => s.replace(/[.!]$/, '').split(' ').pop();
  const inList = (tokens, i) => /[,·]/.test(tokens[i].tail) || /^(과|와|이나|나)$/.test(tokens[i].josa) || (i > 0 && (/[,·]/.test(tokens[i - 1].tail) || /^(과|와|이나|나)$/.test(tokens[i - 1].josa)));
  function falseOf(sentence, tokens, ctx) {
    if (SAFETY.test(sentence)) return null;
    for (const [re, make] of MUST) {
      const m = sentence.match(re);
      if (m) return { text: sentence.slice(0, m.index) + make(m), score: 9, word: m[0].trim().replace(/\.$/, '') };
    }
    for (const [a, b] of OPPOSITES) {
      const at = sentence.indexOf(a);
      if (/여름|겨울/.test(a) && /추운|더운|추위|더위/.test(sentence)) continue; // '추운 여름'은 읽자마자 이상하다
      if (at < 0 || (at > 0 && sentence[at - 1] !== ' ') || sentence.includes(b) || sentence.indexOf(a, at + 1) >= 0) continue;
      const text = sentence.slice(0, at) + b + sentence.slice(at + a.length);
      if (!ctx.sentences.includes(text)) return { text, score: 10, word: text.slice(at).split(/[\s,.]/)[0] };
    }
    // 나라·인물·사건 이름을 바꾼다
    for (const c of candidates(sentence, tokens, ctx)) {
      const g = bestGroup(c.stem, ctx);
      if (!g || !g.proper || inList(tokens, c.i)) continue;
      const pool = [...shuffle(g.items.filter((w) => ctx.keys.has(keyOf(w))), ctx.rand), ...shuffle(g.items, ctx.rand)];
      for (const w of pool) {
        if (keyOf(sentence).includes(keyOf(w)) || clash(w, c.stem)) continue;
        // 바꾼 낱말에 대해서도 글에 같은 서술이 있으면 참일 수 있으니 피한다
        if (ctx.sentences.some((o) => o !== sentence && keyOf(o).includes(keyOf(w)) && lastWord(o) === lastWord(sentence))) continue;
        const word = show(w);
        const next = tokens.map((t, i) => (i === c.i ? `${t.lead}${word}${fixJosa(word, t.josa)}${t.tail}` : t.raw)).join(' ');
        return { text: next, score: 8, word };
      }
    }
    const num = numberOf(sentence, ctx);
    // '100명 이상'은 다른 수로 바꿔도 맞는 말일 수 있다
    if (num && !/^[^,.]{0,4}(이상|이하|넘|미만|초과|안팎|쯤|정도)/.test(sentence.slice(num.at + num.len))) {
      const at = num.choices.indexOf(num.answer);
      const other = num.year ? num.choices.find((x) => x !== num.answer && Math.floor(parseInt(x, 10) / 100) !== Math.floor(parseInt(num.answer, 10) / 100))
        : num.sorted ? num.choices[at < 2 ? 3 : 0] : num.choices.find((x) => x !== num.answer);
      if (other) return { text: sentence.slice(0, num.at) + other + sentence.slice(num.at + num.len), score: 6, word: other };
    }
    return null;
  }

  // ---------- 빈칸 후보 ----------
  const MODIFIER_END = /(고|며|면|서|게|지|록|아|어|여|해|히|나|려고|다가|듯|럼|큼|로|다|니|러|져|라|자|려|워|돼)$|^(때|후|뒤|전|안|중|만|요)$/;
  function candidates(sentence, tokens, ctx) {
    const out = [];
    tokens.forEach((t, i) => {
      const k = keyOf(t.stem);
      if (t.odd || t.quoted || GENERIC.has(k) || !ctx.isNoun(t.stem)) return;
      const inGroup = groupsOf.has(k);
      if (k.length < 2 && !inGroup) return;
      if (!t.josa) { if (!(inGroup && /,/.test(t.tail))) return; } // 조사 없는 말은 겹낱말의 앞부분일 수 있다
      if (/^(인|라고|이라고|라는|이라는|며|이며|란|이란|만|마다)$/.test(t.josa) && !inGroup) return;
      // 바로 앞이 꾸미는 말이 아니라 맨 명사면 '증산 작용' 같은 겹낱말의 뒷부분이다
      const p = tokens[i - 1];
      if (p && !p.josa && !/[,·]/.test(p.tail)) {
        const pk = keyOf(p.core), j = jong(p.core);
        const modifier = FUNCTION_WORDS.has(pk) || (!LEX.has(pk) && !(ctx.info.get(p.stem) && ctx.info.get(p.stem).strong.size) && (j === 4 || j === 8 || MODIFIER_END.test(pk)));
        if (!modifier) return;
      }
      if (keyOf(sentence).split(k).length > 2) return; // 같은 말이 문장에 또 나온다
      const e = ctx.info.get(t.stem) || { count: 1 };
      const g = inGroup ? bestGroup(t.stem, ctx) : null;
      out.push({ i, stem: t.stem, josa: t.josa, group: g, score: (g ? 6 : 0) + Math.min(e.count, 5) + (ctx.titleKey.includes(k) ? 1 : 0) - (i === 0 ? 1.5 : 0) });
    });
    return out.sort((a, b) => b.score - a.score);
  }

  // ---------- 힌트 ----------
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const chosung = (w) => show(w).split('').map((c) => { const n = c.charCodeAt(0) - 0xac00; return n >= 0 && n < 11172 ? CHO[Math.floor(n / 588)] : c; }).join('');
  function wordHint(answer, sentence, ctx, choices) {
    const k = keyOf(answer);
    // 첫소리나 글자 수가 비슷한 보기가 있을 때만 첫소리를 알려 준다. 아니면 힌트가 곧 정답이 된다.
    const others = choices.map(keyOf).filter((c) => c !== k);
    const first = others.some((c) => c.length === k.length || chosung(c) === chosung(k)) ? `첫소리는 '${chosung(answer)}'이에요.` : '';
    // 같은 낱말이 나오는 다른 문장이 있으면 그 문장으로 생각할 거리를 준다
    const other = k.length >= 2 && ctx.sentences.find((s) => s !== sentence && s.length <= 60 && keyOf(s).split(k).length === 2 && ` ${s}`.includes(` ${answer.replace(/ /g, NB)}`));
    const clue = other ? `이 문장에도 들어가요: “${show(other).replace(show(answer), '○'.repeat(Math.min(k.length, 5)))}”` : '';
    return [first, clue].filter(Boolean).join(' ') || '문제의 중요한 말에 밑줄을 긋고, 보기를 하나씩 넣어 읽어 봐요.';
  }

  // ---------- 만들기 ----------
  const plain = (s) => String(s).replace(/\u00a0/g, ' ');
  const quote = (s) => `“${plain(s)}”`;
  function generateHeuristic({ sourceText, title, numQuestions, rand } = {}) {
    const want = Math.min(Math.max(Math.floor(Number(numQuestions)) || 8, 1), 20);
    // '붙여넣은 자료'처럼 뜻이 없는 제목은 쓰지 않는다
    let topic = String(title || '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
    if (/^(붙여넣은 자료|웹 문서|유튜브 영상|수업 자료|제목 없음|새 퀴즈)$/.test(topic)) topic = '';
    const lines = cleanText(sourceText);
    const sentences = splitSentences(lines).map(bindMulti);
    const { whole, info, isNoun } = buildLexicon(sentences.length ? sentences : lines.map(bindMulti));
    const ctx = { whole, info, isNoun, sentences, rand: rand || Math.random, titleKey: keyOf(topic), terms: [] };
    ctx.nouns = [...info.entries()].filter(([w]) => isNoun(w)).sort((a, b) => b[1].count - a[1].count).map(([w]) => w);
    ctx.keys = new Set(ctx.nouns.map(keyOf));
    ctx.years = [...new Set((sentences.join(' ').match(/\d{3,4}(?=년)/g) || []).map(Number))].filter((y) => y >= 300 && y <= 2100);

    // 1) 뜻풀이: 문장과 '낱말: 풀이' 줄에서
    const items = []; // 문항 후보 {order, q, stems, answer}
    const rows = sentences.map((s, order) => ({ s, order, tokens: tokenize(s, whole) }));
    const defs = [];
    for (const r of rows) { const d = definitionOf(r.s, ctx); if (d) defs.push({ ...d, order: r.order, sentence: r.s }); }
    lines.forEach((l, i) => {
      if (/[다요][.!]?$/.test(l) && l.length > 60) return;
      const d = glossaryOf(l, ctx);
      if (d) defs.push({ ...d, order: rows.length + i, sentence: `${d.term}: ${d.desc}` });
    });
    const byTerm = new Map();
    for (const d of defs) if (!byTerm.has(keyOf(d.term))) byTerm.set(keyOf(d.term), d);
    ctx.terms = [...byTerm.values()].map((d) => d.term);
    for (const t of ctx.terms) ctx.keys.add(keyOf(t));

    const stemsOf = (s) => new Set(tokenize(bindMulti(s), whole).filter((t) => !t.odd && isNoun(t.stem))
      .flatMap((t) => [keyOf(t.stem), ...(t.stem.includes(NB) ? t.stem.split(NB) : [])]).filter((k) => k && !GENERIC.has(k)));
    const usedAnswers = new Set();
    const usedRows = new Set();
    const pushMcq = ({ order, prompt, answer, choices, explanation, hint, sentence }) => {
      items.push({
        order, stems: stemsOf(sentence), answer: keyOf(answer),
        q: { type: 'mcq', prompt, choices, answerIndex: choices.indexOf(answer), explanation, hint: hint.slice(0, 200), difficulty: 'medium' },
      });
      usedAnswers.add(keyOf(answer));
    };

    // O/X 몫을 먼저 정해 두고, 틀린 문장을 만들기 좋은 문장을 아껴 둔다
    const isDef = new Set([...byTerm.values()].map((d) => d.order));
    const statement = (s) => !/(세요|십시오|시오|주자|하자|겠다|겠습니다)\.$/.test(s) && s.length <= 90;
    const richness = (r) => stemsOf(r.s).size;
    const falses = rows.filter((r) => statement(r.s) && richness(r) >= 2).map((r) => ({ r, f: falseOf(r.s, r.tokens, ctx) })).filter((x) => x.f && x.f.text !== x.r.s)
      .sort((a, b) => (b.f.score - (isDef.has(b.r.order) ? 20 : 0)) - (a.f.score - (isDef.has(a.r.order) ? 20 : 0)));
    const oxWant = want >= 4 ? Math.max(1, Math.round(want / 4)) : 0;
    const swapped = new Set(); // 틀린 문장에 같은 낱말을 되풀이해 쓰지 않는다
    const fresh = (x) => !swapped.has(x.f.word);
    const reserved = [];
    for (const x of falses) if (reserved.length < Math.ceil(oxWant / 2) && !isDef.has(x.r.order) && fresh(x)) { reserved.push(x); swapped.add(x.f.word); }
    const addOx = (r, f) => {
      usedRows.add(r.order);
      items.push({
        order: r.order, stems: stemsOf(r.s), answer: '', ox: f ? 'X' : 'O',
        q: {
          type: 'ox', prompt: `다음 설명이 맞으면 O, 틀리면 X를 고르세요.\n${quote(f ? f.text : r.s)}`, choices: ['O', 'X'], answerIndex: f ? 1 : 0,
          explanation: f ? `바른 설명은 이래요: ${quote(r.s)}` : '자료에 나온 그대로 맞는 설명이에요.',
          hint: f ? `'${f.word}' 부분을 잘 살펴봐요.` : '자료에서 배운 내용과 한 부분씩 견주어 봐요.', difficulty: 'medium',
        },
      });
    };
    for (const x of reserved) addOx(x.r, x.f);
    // 맞는 문장도 섞는다: 낱말이 풍부하고 뜻풀이로 쓰지 않는 문장
    const trueRows = rows.filter((r) => !usedRows.has(r.order) && !isDef.has(r.order) && statement(r.s) && richness(r) >= 3 && r.s.length <= 70)
      .sort((a, b) => Number(Boolean(numberOf(a.s, ctx))) - Number(Boolean(numberOf(b.s, ctx))) || (candidates(a.s, a.tokens, ctx)[0] || { score: 0 }).score - (candidates(b.s, b.tokens, ctx)[0] || { score: 0 }).score);
    for (const r of trueRows.slice(0, Math.min(Math.floor(oxWant / 2), Math.max(0, rows.length - want + 1)))) addOx(r, null);

    const mcqLeft = () => items.length < want;
    for (const d of byTerm.values()) {
      if (!mcqLeft() || usedRows.has(d.order)) continue;
      const wrong = distractorsFor(d.term, d.desc, ctx, true);
      if (!wrong) continue;
      usedRows.add(d.order);
      const choices = shuffle([d.term, ...wrong], ctx.rand);
      pushMcq({
        order: d.order, prompt: `다음 설명에 알맞은 말은 무엇일까요?\n${quote(d.desc)}`, answer: d.term, choices,
        explanation: `자료에서 확인해요: ${quote(d.sentence)}`, hint: wordHint(d.term, d.sentence, ctx, choices), sentence: d.sentence,
      });
    }

    // 2) 수·연도와 빈칸 채우기: 점수가 높은 문장부터
    const cloze = [];
    for (const r of rows) {
      if (usedRows.has(r.order)) continue;
      const num = numberOf(r.s, ctx);
      const rich = richness(r);
      if (num && rich >= 1) cloze.push({ r, num, score: num.year ? 9 : 7 });
      for (const c of candidates(r.s, r.tokens, ctx)) {
        if (c.group && c.group.loose) continue;
        if (rich < 3 || (/[^수] 있(다|습니다|어요)\.$/.test(r.s) && !c.group)) continue; // 나머지 문장만으로 답을 떠올릴 실마리가 부족하다
        cloze.push({ r, c, score: c.score + Math.min(rich, 5) / 2 });
      }
    }
    cloze.sort((a, b) => b.score - a.score);
    for (const x of cloze) {
      if (!mcqLeft()) break;
      const { r, c, num } = x;
      if (usedRows.has(r.order)) continue;
      const head = '빈칸에 들어갈 알맞은 말은 무엇일까요?';
      if (num) {
        const after = r.s.slice(num.at + num.len);
        usedRows.add(r.order);
        pushMcq({
          order: r.order, prompt: `${head}\n${quote(`${r.s.slice(0, num.at)}( ____ )${after}`)}`, answer: num.answer, choices: num.sorted ? num.choices : shuffle(num.choices, ctx.rand),
          explanation: `자료에서 확인해요: ${quote(r.s)}`, hint: num.hint, sentence: r.s,
        });
        continue;
      }
      const answer = show(c.stem);
      if (usedAnswers.has(keyOf(answer))) continue;
      const wrong = distractorsFor(c.stem, r.s, ctx, false);
      if (!wrong) continue;
      usedRows.add(r.order);
      const choices = shuffle([answer, ...wrong], ctx.rand);
      const blank = r.tokens.map((t, i) => (i === c.i ? `${t.lead}( ____ )${openJosa(t.josa)}${t.tail}` : t.raw)).join(' ');
      pushMcq({
        order: r.order, prompt: `${head}\n${quote(blank)}`, answer, choices,
        explanation: `자료에서 확인해요: ${quote(r.s)}`, hint: wordHint(answer, r.s, ctx, choices), sentence: r.s,
      });
    }

    // 3) 모자라면 남은 문장으로 O/X를 더 만든다. 그래도 모자라면 억지로 채우지 않는다.
    const oxMax = Math.max(oxWant, Math.ceil(want * 0.4));
    const oxCount = () => items.filter((x) => x.ox).length;
    for (const x of falses) if (mcqLeft() && oxCount() < oxMax && !usedRows.has(x.r.order) && fresh(x)) { swapped.add(x.f.word); addOx(x.r, x.f); }
    for (const r of trueRows) if (mcqLeft() && oxCount() < oxMax && !usedRows.has(r.order) && items.filter((x) => x.ox === 'O').length < items.filter((x) => x.ox === 'X').length + 1) addOx(r, null);

    if (!items.length) {
      const table = /보기 ?1/.test(sourceText) && /정답/.test(sourceText);
      const err = new Error(table ? '문제가 이미 들어 있는 표네요. 엑셀에서 칸을 복사해 [붙여넣기]에 넣어 주세요.' : '자료에서 문항을 만들 만한 문장을 찾지 못했어요. 완전한 문장으로 된 자료를 넣거나 문제를 직접 써 주세요.');
      err.status = 422;
      throw err;
    }
    items.sort((a, b) => a.order - b.order);
    const objectives = linkObjectives(items, topic, ctx);
    return {
      title: topic ? (/퀴즈$/.test(topic) ? topic : `${topic} 퀴즈`) : '수업 자료 퀴즈',
      // 학생이 풀기 전에 읽으므로 자료 문장을 그대로 옮기지 않는다 (정답이 드러난다)
      summary: `${topic ? `‘${topic}’에서 배운 내용을` : '수업에서 배운 내용을'} ${items.length}문제로 확인해요.`,
      objectives,
      questions: items.map((x) => x.q),
      requested: want,
      made: items.length,
    };
  }

  // 문항이 실제로 다루는 낱말로 학습목표를 만들고 연결한다
  function linkObjectives(items, topic, ctx) {
    const left = new Set(items);
    const objectives = [];
    while (objectives.length < 3 && left.size) {
      const cover = new Map();
      for (const x of left) for (const k of new Set([...x.stems, ...(groupsOf.has(x.answer) ? [x.answer] : [])])) cover.set(k, [...(cover.get(k) || []), x]);
      const best = [...cover.entries()]
        .filter(([k, list]) => list.length >= 2 && (k.length >= 2 || groupsOf.has(k)) && (list.length <= items.length * 0.7 || items.length < 5))
        .sort((a, b) => b[1].length * (b[0].length > 1 ? 1 : 0.6) - a[1].length * (a[0].length > 1 ? 1 : 0.6) || (ctx.info.get(b[0]) || { count: 0 }).count - (ctx.info.get(a[0]) || { count: 0 }).count)[0];
      if (!best) break;
      const name = ctx.nouns.find((w) => keyOf(w) === best[0]) || best[0];
      for (const x of best[1]) { x.q.objectiveIndex = objectives.length; left.delete(x); }
      objectives.push(`‘${show(name)}’에 대해 알고 설명할 수 있다.`);
    }
    if (left.size) {
      for (const x of left) x.q.objectiveIndex = objectives.length;
      objectives.push(topic ? `‘${topic}’의 중요한 내용을 알고 설명할 수 있다.` : '자료의 중요한 내용을 알고 설명할 수 있다.');
    }
    return objectives;
  }

  return { generateHeuristic };
});
