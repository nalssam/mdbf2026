// 정적 호스팅(GitHub Pages·Vercel)용 심(shim)
// 서버가 없는 환경에서 api/* fetch와 socket.io를 이 브라우저 안에서 대신 처리한다.
// - 학생 기록은 학생의 기기에, 학급·퀴즈·결과는 교사의 컴퓨터에 localStorage로 저장한다
// - 두 기기는 net-supabase.js(실시간 채널)로 소식을 주고받는다
// - 채점·보상·집계 규칙은 서버와 같은 bq-core.js를 쓴다
// Node 서버에서 실행 중일 때는 아무 것도 하지 않는다.
(function () {
  const session = (() => { try { return window.sessionStorage; } catch { return null; } })();
  try { if (new URLSearchParams(location.search).get('demo') === '1') session.setItem('bq_demo', '1'); } catch { /* 저장이 막힌 브라우저 */ }
  let demoFlag = new URLSearchParams(location.search).get('demo') === '1';
  try { demoFlag = demoFlag || session.getItem('bq_demo') === '1'; } catch { /* 무시 */ }
  const isStatic =
    /\.github\.io$/.test(location.hostname) ||
    /\.vercel\.app$/.test(location.hostname) ||
    location.protocol === 'file:' ||
    demoFlag;
  window.BQ_DEMO = isStatic;
  if (!isStatic) return;

  const Core = window.BQCore;
  const SOLO_CODE = 'DEMO01';
  const MAX_RECORDS = 60;      // 이 기기에 남겨 두는 학생 기록 수
  const MAX_CLOSED = 5;        // 복습용으로 남겨 두는 끝난 퀴즈 수
  const MAX_SUBS = 40;         // 학생 한 명에게 남겨 두는 퀴즈별 답안 수
  const MAX_STUDENTS = 100;    // 학급 명단 상한 (잘못된 접속이 쌓이지 않게)
  const TEACHER_NAME = '선생님';

  const has = (o, k) => Boolean(o) && Object.prototype.hasOwnProperty.call(o, k);
  const randId = (prefix) => prefix + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
  const n0 = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const copy = (o) => JSON.parse(JSON.stringify(o));
  function httpError(status, message, extra) { return Object.assign(new Error(message), { status, extra }); }

  // ---------- 예시 퀴즈 (광합성) ----------
  const SAMPLE_QUIZ = {
    id: 'demo-quiz-photosynthesis',
    title: '예시: 광합성',
    summary: '식물이 빛으로 양분을 만드는 광합성을 알아봐요.',
    objectives: [
      '광합성에 필요한 것과 만들어지는 것을 말할 수 있다.',
      '광합성이 일어나는 곳을 설명할 수 있다.',
      '빛이 광합성에 주는 영향과 식물의 호흡을 설명할 수 있다.',
    ],
    status: 'live', engine: 'teacher', source: 'teacher', timeLimitSec: 20,
    questions: [
      { type: 'mcq', prompt: '식물이 빛을 이용해 이산화탄소와 물로 양분을 만드는 일을 무엇이라고 하나요?', choices: ['호흡', '광합성', '증산 작용', '소화'], answerIndex: 1, explanation: '식물은 빛을 이용해 이산화탄소와 물로 양분을 만들어요. 이것을 광합성이라고 해요.', hint: '이름에 ‘빛’을 뜻하는 글자가 들어 있어요.', objectiveIndex: 0, difficulty: 'easy' },
      { type: 'mcq', prompt: '광합성은 주로 잎 세포의 어디에서 일어나나요?', choices: ['미토콘드리아', '핵', '엽록체', '세포벽'], answerIndex: 2, explanation: '엽록체에는 초록색 색소인 엽록소가 있어서 빛을 받아들일 수 있어요.', hint: '잎이 초록색으로 보이게 하는 곳이에요.', objectiveIndex: 1, difficulty: 'medium' },
      { type: 'mcq', prompt: '광합성을 하면 만들어져서 잎 밖으로 나오는 기체는 무엇인가요?', choices: ['이산화탄소', '질소', '수소', '산소'], answerIndex: 3, explanation: '광합성을 하면 양분과 함께 산소가 만들어져 잎의 기공으로 나와요.', hint: '우리가 숨을 들이마실 때 꼭 필요한 기체예요.', objectiveIndex: 0, difficulty: 'easy' },
      { type: 'mcq', prompt: '광합성에 필요한 물은 식물의 어느 부분에서 빨아들이나요?', choices: ['뿌리', '꽃', '열매', '기공'], answerIndex: 0, explanation: '물은 뿌리에서 빨아들인 뒤 줄기를 지나 잎까지 올라가요.', hint: '화분에 물을 주면 흙 속에서 물을 만나는 부분이에요.', objectiveIndex: 0, difficulty: 'medium' },
      { type: 'ox', prompt: '식물은 낮에만 숨을 쉰다(호흡한다).', choices: ['O', 'X'], answerIndex: 1, explanation: '식물은 낮에도 밤에도 늘 숨을 쉬어요. 빛이 있을 때 하는 것은 광합성이에요.', hint: '우리가 잠잘 때 숨을 쉬는지 떠올려 봐요.', objectiveIndex: 2, difficulty: 'medium' },
      { type: 'ox', prompt: '빛이 어느 정도까지 강해지면 광합성은 더 활발해진다.', choices: ['O', 'X'], answerIndex: 0, explanation: '빛이 어느 정도까지 강해지면 광합성이 더 활발해져요. 하지만 끝없이 활발해지지는 않아요.', hint: '그늘에 둔 식물과 햇볕에 둔 식물을 비교해 봐요.', objectiveIndex: 2, difficulty: 'easy' },
    ],
  };

  // ---------- 저장소 ----------
  // localStorage가 막히거나 가득 차면 오래된 학생 기록부터 지우고, 그래도 안 되면 탭·메모리에 둔다.
  const memory = new Map();
  const tabOnly = new Set(); // localStorage에 못 넣어 이 탭에만 있는 것
  const local = (() => { try { const s = window.localStorage; s.getItem('bq_probe'); return s; } catch { return null; } })();
  function put(area, key, textValue) { try { area.setItem(key, textValue); return true; } catch { return false; } }
  const tell = (evt) => { try { window.dispatchEvent(new CustomEvent(evt, { detail: { ok: evt !== 'bq-storage' } })); } catch { /* 무시 */ } };
  // 제대로 저장됐다 — 탭에만 있던 사본을 지우고, 남은 것이 없으면 '가득 찼어요' 알림도 거둔다
  function settled(key) {
    memory.delete(key);
    try { session.removeItem(key); } catch { /* 무시 */ }
    if (tabOnly.delete(key) && !tabOnly.size) { window.bqStorageFull = false; tell('bq-storage-ok'); }
  }
  const store = {
    get(key) {
      let raw = memory.has(key) ? memory.get(key) : null;
      for (const area of [session, local]) {
        if (raw !== null) break;
        try { raw = area.getItem(key); } catch { raw = null; }
      }
      if (raw === null || raw === undefined) return null;
      try { return JSON.parse(raw); } catch { return null; }
    },
    // 반환: 새로고침해도 남는 곳에 저장했는지
    set(key, value) {
      const textValue = JSON.stringify(value);
      let ok = put(local, key, textValue);
      while (!ok && local && key !== 'bq_static_index' && evictOldest(key)) ok = put(local, key, textValue);
      if (ok) { settled(key); return true; }
      tabOnly.add(key);
      if (!window.bqStorageFull) {
        window.bqStorageFull = true; // 화면이 아직 준비되지 않았을 때 생긴 일도 나중에 알 수 있게
        tell('bq-storage');
      }
      if (put(session, key, textValue)) { memory.delete(key); return true; }
      memory.set(key, textValue);
      return false;
    },
    // 창을 닫아도 남는 곳에만 저장한다. 자리가 없으면 아무것도 바꾸지 않고 false.
    setLasting(key, value) {
      if (!local) return store.set(key, value); // 저장이 막힌 브라우저는 이 탭에서만 쓴다
      if (!put(local, key, JSON.stringify(value))) return false;
      settled(key);
      return true;
    },
    del(key) {
      memory.delete(key); tabOnly.delete(key);
      for (const area of [session, local]) { try { area.removeItem(key); } catch { /* 무시 */ } }
    },
  };

  // ---------- 학생 기록 (이 기기) ----------
  // 색인: [{id, code, name, at}] 최근 순 · 기록: {code, student, subs:{퀴즈id: 제출}}
  const INDEX = 'bq_static_index';
  const recordKey = (id) => `bq_static_p_${id}`;
  const roomKey = (code) => `bq_static_r_${code}`;
  const readIndex = () => { const v = store.get(INDEX); return Array.isArray(v) ? v.filter((r) => r && r.id) : []; };
  function forget(list, i) {
    const [gone] = list.splice(i, 1);
    for (const k of [recordKey(gone.id), `bq_combat_${gone.id}`, `bq_best_${gone.id}`]) store.del(k);
    if (!list.some((r) => r.code === gone.code)) store.del(roomKey(gone.code));
    return gone;
  }
  // 저장하려는 기록과 그 방은 남기고 가장 오래된 기록 하나를 지운다
  function evictOldest(savingKey) {
    const list = readIndex();
    for (let i = list.length - 1; i >= 1; i--) {
      if (recordKey(list[i].id) === savingKey || roomKey(list[i].code) === savingKey) continue;
      forget(list, i);
      store.set(INDEX, list);
      return true;
    }
    return false;
  }
  function touchIndex(rec) {
    const list = readIndex().filter((r) => r.id !== rec.student.id);
    list.unshift({ id: rec.student.id, code: rec.code, name: rec.student.name, at: Date.now() });
    while (list.length > MAX_RECORDS) forget(list, list.length - 1);
    store.set(INDEX, list);
  }
  function readRecord(id) {
    const rec = typeof id === 'string' && id ? store.get(recordKey(id)) : null;
    if (!rec || !rec.student) return null;
    Core.ensureStudent(rec.student);
    if (!rec.subs || typeof rec.subs !== 'object') rec.subs = {};
    return rec;
  }
  const saveRecord = (rec) => store.set(recordKey(rec.student.id), rec);
  function deleteRecord(id) {
    const list = readIndex();
    const i = list.findIndex((r) => r.id === id);
    if (i >= 0) { forget(list, i); store.set(INDEX, list); } else store.del(recordKey(id));
  }

  // ---------- 학급 방 정보 (이 기기가 마지막으로 들은 것) ----------
  function readRoom(code) {
    const r = Object.assign({ code, className: '', teacherName: '', mapKey: null, showRanking: false, quiz: null, launchId: '', rev: 0, closed: [], shared: null }, store.get(roomKey(code)) || {});
    if (!Array.isArray(r.closed)) r.closed = [];
    return r;
  }
  const saveRoom = (r) => store.set(roomKey(r.code), r);
  const activeQuiz = (r) => r.quiz || r.shared || (r.code === SOLO_CODE ? SAMPLE_QUIZ : null);
  function retire(r, quiz) {
    if (!quiz) return;
    r.closed = [Object.assign({}, quiz, { status: 'closed' }), ...r.closed.filter((q) => q.id !== quiz.id)].slice(0, MAX_CLOSED);
  }

  // 예전 버전은 한 학생만 저장했다 — 포인트와 답안을 새 형식으로 옮긴다
  (function migrate() {
    const old = store.get('bq_demo_state');
    if (!old) return;
    if (old.student && old.student.id && !readRecord(old.student.id)) {
      const code = Core.cleanCode(old.room) || SOLO_CODE;
      const student = Core.ensureStudent(Object.assign({}, old.student, { name: Core.cleanName(old.student.name) || '친구' }));
      if (old.inventory) student.inventory = old.inventory;
      Core.ensureInventory(student);
      if (old.practice && typeof old.practice === 'object') student.practice = old.practice;
      const rec = { code, student, subs: {} };
      if (old.answersQuizId && old.answers && Object.keys(old.answers).length) {
        const sub = Core.newSubmission();
        for (const [qi, a] of Object.entries(old.answers)) {
          sub.answers[qi] = { choiceIndex: a.choiceIndex, correct: Boolean(a.correct), points: n0(a.points), timeMs: 0, at: sub.startedAt, tries: 1, firstChoice: a.choiceIndex, firstCorrect: Boolean(a.correct), repaired: false };
          sub.score += n0(a.points);
        }
        rec.subs[old.answersQuizId] = sub;
        if (old.answersQuizId === SAMPLE_QUIZ.id) {
          if (Object.keys(sub.answers).length >= SAMPLE_QUIZ.questions.length) sub.completedAt = sub.startedAt;
          if (code !== SOLO_CODE) { const r = readRoom(code); retire(r, SAMPLE_QUIZ); saveRoom(r); }
        }
      }
      if (!saveRecord(rec)) return; // 옮기지 못했으면 다음에 다시 시도한다
      touchIndex(rec);
    }
    store.del('bq_demo_state');
  })();

  // ---------- 학생 API ----------
  function requireRecord({ classId, studentId, secret }, authStatus = 403) {
    const rec = readRecord(studentId);
    if (!rec || rec.code !== Core.cleanCode(classId)) throw httpError(404, '학생 정보를 찾을 수 없습니다. 다시 접속해 주세요.');
    if (rec.student.secret && secret !== rec.student.secret) throw httpError(authStatus, '학생 인증에 실패했습니다. 다시 접속해 주세요.');
    return rec;
  }
  const subOf = (rec, quiz) => (quiz && has(rec.subs, quiz.id) ? rec.subs[quiz.id] : null);
  function publicStudent(s, online) {
    const { id, name, avatar, points, battlePoints, correct, answered, repaired, streak, bestStreak, defense, practiceCount, joinedAt } = s;
    return { id, name, avatar, points, battlePoints, correct, answered, repaired, streak, bestStreak, defense, practiceCount, online: Boolean(online), joinedAt, hat: s.inventory.hat, pet: s.inventory.pet };
  }
  function studentBoard(rec) {
    if (studentNet && studentNet.id === rec.student.id) return studentNet.net.getLeaderboard();
    return Core.leaderboardFrom([Object.assign({}, rec.student, { online: true })]);
  }
  // 다른 친구가 이 기기를 쓰는 동안 고쳐진 정답을 내 답안에도 반영한다
  function catchUp(rec, r) {
    const before = JSON.stringify(rec), id = rec.student.id;
    for (const q of [r.quiz, r.shared, ...r.closed]) {
      const sub = subOf(rec, q);
      if (sub) Core.regrade(q, { [id]: sub }, { [id]: rec.student });
    }
    if (JSON.stringify(rec) !== before) { saveRecord(rec); studentChanged(rec, true); }
  }
  function studentState(rec) {
    const r = readRoom(rec.code);
    catchUp(rec, r);
    const active = activeQuiz(r);
    const sub = subOf(rec, active);
    // 진행 중인 퀴즈가 없으면 가장 최근에 끝난 퀴즈로 복습할 수 있게 한다
    const review = active ? null : r.closed.find((q) => { const s = subOf(rec, q); return s && Object.keys(s.answers).length > 0; }) || null;
    const out = {
      classId: rec.code,
      className: r.className || (rec.code === SOLO_CODE ? '혼자 체험하기' : '우리 반'),
      teacherName: r.teacherName || TEACHER_NAME,
      mapKey: Core.MAP_KEYS.includes(r.mapKey) ? r.mapKey : 'classic',
      settings: { showRanking: Boolean(r.showRanking) },
      student: Object.assign(publicStudent(rec.student, true), { secret: rec.student.secret, inventory: rec.student.inventory }),
      inventory: rec.student.inventory,
      activeQuiz: Core.publicQuiz(active),
      myAnswers: Core.answersPayload(active, sub),
      pending: Core.pendingPayload(active, sub),
      reviewQuiz: Core.publicQuiz(review),
      reviewAnswers: review ? Core.answersPayload(review, subOf(rec, review)) : {},
      leaderboard: studentBoard(rec),
    };
    if (rec.code === SOLO_CODE) out.solo = true;
    return out;
  }

  // 이 기기에 있는 기록 중 누구로 들어오는지 정한다. 새 학생이면 null. (서버의 findJoining과 같은 규칙)
  function findJoining(code, { studentId, secret, rename, other }, name) {
    const rows = readIndex().filter((r) => r.code === code && r.name === name);
    const mine = (() => { const rec = readRecord(studentId); return rec && rec.code === code && rec.student.secret === secret ? rec : null; })();
    const byName = rows.map((r) => readRecord(r.id)).find((rec) => rec && rec.student.name === name) || null;
    if (mine && (mine.student.name === name || rename === true)) {
      if (byName && byName.student.id !== mine.student.id) throw httpError(409, '이미 다른 친구가 쓰는 닉네임이에요. 다른 닉네임을 적어 주세요.');
      return mine;
    }
    if (byName && (mine || other === true)) throw httpError(409, '이미 있는 닉네임이에요. 이름 뒤에 숫자를 붙이는 것처럼 다른 닉네임을 적어 주세요.');
    return byName;
  }
  function join(body) {
    const code = Core.cleanCode(body.code);
    if (code.length < 4) throw httpError(404, '해당 코드의 학급이 없습니다. 코드를 다시 확인해 주세요.');
    const name = Core.cleanName(body.name);
    if (!name) throw httpError(400, '닉네임을 입력해 주세요.');
    let rec = findJoining(code, body, name);
    if (!rec) rec = { code, student: Core.newStudent({ id: randId('stu-'), secret: randId('sec-'), name, avatar: body.avatar }), subs: {} };
    else {
      rec.student.name = name;
      if (body.avatar) rec.student.avatar = Core.avatarKey(body.avatar);
    }
    const r = readRoom(code);
    // 맵은 링크로 먼저 알고, 교사가 접속하면 교사의 맵을 따른다
    if (!r.rev && Core.MAP_KEYS.includes(body.mapKey)) r.mapKey = body.mapKey;
    saveRoom(r);
    saveRecord(rec);
    touchIndex(rec);
    return studentState(rec);
  }

  // 복습 보상 횟수 제한용 — 로컬 날짜 문자열
  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  // 점수가 바뀌면 친구들과 교사에게 알리고 내 화면의 순위도 새로 준다
  function studentChanged(rec, report) {
    if (studentNet && studentNet.id === rec.student.id) {
      studentNet.net.setMyStats(rec.student);
      if (report) studentNet.net.reportSoon();
    } else if (localSocket) localSocket.emitLocal('leaderboard:update', studentBoard(rec));
  }
  const unwrap = (result) => { if (result.error) throw httpError(result.error.status, result.error.message); return result.response; };

  function answer(body) {
    const rec = requireRecord(body);
    const quiz = activeQuiz(readRoom(rec.code));
    if (!quiz || quiz.id !== body.quizId) throw httpError(409, '이미 끝난 퀴즈예요.');
    const sub = subOf(rec, quiz) || Core.newSubmission();
    const response = unwrap(Core.applyAnswer({ quiz, sub, student: rec.student, questionIndex: body.questionIndex, choiceIndex: body.choiceIndex, timeMs: body.timeMs }));
    keepSub(rec, quiz.id, sub);
    saveRecord(rec);
    studentChanged(rec, true);
    return response;
  }
  function practice(body) {
    const rec = requireRecord(body);
    const r = readRoom(rec.code);
    const active = activeQuiz(r);
    const quiz = active && active.id === body.quizId ? active : r.closed.find((q) => q.id === body.quizId);
    if (!quiz) throw httpError(404, '퀴즈를 찾을 수 없습니다.');
    const sub = subOf(rec, quiz);
    const response = unwrap(Core.applyPractice({ quiz, sub, student: rec.student, questionIndex: body.questionIndex, choiceIndex: body.choiceIndex, day: todayStr() }));
    if (sub) keepSub(rec, quiz.id, sub);
    saveRecord(rec);
    studentChanged(rec, true);
    return response;
  }
  // 최근에 푼 퀴즈 것만 남긴다. 예전 퀴즈를 [이어서] 시작해도 이미 받은 포인트를 또 받지 않게 넉넉히 둔다.
  function keepSub(rec, quizId, sub) {
    sub.touched = Date.now();
    rec.subs[quizId] = sub;
    const old = Object.keys(rec.subs).sort((a, b) => n0(rec.subs[b].touched) - n0(rec.subs[a].touched)).slice(MAX_SUBS);
    for (const id of old) delete rec.subs[id];
  }
  function kill(body) {
    const rec = requireRecord(body);
    const response = unwrap(Core.applyKill({ student: rec.student, level: body.level }));
    if (response.points) { saveRecord(rec); studentChanged(rec, false); }
    return response;
  }

  // 링크에 담긴 퀴즈: 교사가 시작한 퀴즈가 없을 때 이것으로 푼다
  function importSharedQuiz(rawCode, quiz) {
    const code = Core.cleanCode(rawCode);
    if (!code || code === SOLO_CODE) return false;
    const v = Core.validateQuiz(quiz);
    if (!v.ok) throw new Error('퀴즈 링크의 내용이 올바르지 않아요.');
    const id = str(quiz.id, 60);
    if (!/^[\w:.-]+$/.test(id) || /^(__proto__|constructor|prototype)$/.test(id)) throw new Error('퀴즈 링크의 내용이 올바르지 않아요.');
    const r = readRoom(code);
    if (r.quiz && r.quiz.id === id) return true; // 지금 하고 있는 퀴즈
    // 전에 하던 퀴즈가 남아 있어도 방금 연 링크의 퀴즈를 보여 준다. 수업 중이면 접속하자마자 교사의 퀴즈로 돌아간다.
    if (r.quiz) { retire(r, r.quiz); r.quiz = null; r.launchId = ''; }
    if (r.shared && r.shared.id !== id) retire(r, r.shared);
    // 이미 아는 퀴즈면 이 기기의 것을 쓴다 — 교사가 나중에 고친 정답이 링크의 옛 정답으로 돌아가지 않게
    const known = r.closed.find((q) => q.id === id) || (r.shared && r.shared.id === id ? r.shared : null);
    r.closed = r.closed.filter((q) => q.id !== id);
    r.shared = Object.assign(known || v.quiz, { id, status: 'live', source: 'teacher' });
    saveRoom(r);
    return true;
  }

  // ---------- 실시간(동시접속) 계층: 학생 ----------
  function rtAvailable() {
    return Boolean(window.BQ_NET && window.BQ_NET.supabaseUrl && window.BQNet && window.supabase && window.supabase.createClient);
  }
  function studentSession() {
    try { return JSON.parse(window.localStorage.getItem('bq_student') || 'null'); } catch { return store.get('bq_student'); }
  }
  let studentNet = null;   // {id, net}
  let localSocket = null;  // 실시간이 없을 때 쓰는 소켓

  // 이 학생의 행동을 저장한다. false를 돌려주면 친구들에게 보내지 않는다.
  function onStudentAction(id, evt, p, emitLocal) {
    if (evt === 'p:style') {
      const rec = readRecord(id);
      if (!rec) return false;
      const inv = rec.student.inventory;
      const own = (kind, v) => v == null || inv.cosmetics.includes(`${kind}:${v}`);
      if (!own('hat', p.hat) || !own('pet', p.pet)) return false;
      inv.hat = p.hat == null ? null : String(p.hat);
      inv.pet = p.pet == null ? null : String(p.pet);
      saveRecord(rec);
    } else if (evt === 'w:place' && Core.DECOR_TYPES.includes(p.type)) {
      // 장식 블록은 복습으로 얻은 재고에서 하나씩 쓴다
      const rec = readRecord(id);
      const decors = rec ? rec.student.inventory.decors : {};
      if (!(decors[p.type] > 0)) { emitLocal('w:reject', { key: p.key }); return false; }
      decors[p.type] -= 1;
      saveRecord(rec);
    }
    return true;
  }
  // 답안 보고: 최근 퀴즈의 답안과 점수를 통째로 담는다 — 한 번 놓쳐도 다음 보고로 채워진다
  function studentReport(id) {
    const rec = readRecord(id);
    if (!rec) return null;
    const ids = Object.keys(rec.subs).sort((a, b) => n0(rec.subs[b].touched) - n0(rec.subs[a].touched)).slice(0, 3);
    const s = publicStudent(rec.student, true);
    if (!ids.length && !s.battlePoints) return null;
    const subs = {}, r = readRoom(rec.code);
    for (const q of ids) {
      const { answers, pending, startedAt, completedAt } = rec.subs[q];
      const known = [r.quiz, r.shared, ...r.closed].find((x) => x && x.id === q);
      subs[q] = { answers, pending, startedAt, completedAt, editedAt: n0(known && known.editedAt) }; // 어느 정답으로 채점했는지
    }
    return { student: s, subs, rev: n0(r.rev) };
  }
  // 교사가 바꾼 교실 상태를 이 기기에 저장한다 (false = 저장 실패)
  function onRoomChange(id, code, kind, room, data, deleted) {
    const r = readRoom(code);
    for (const k of ['className', 'teacherName', 'mapKey', 'rev']) if (room[k]) r[k] = room[k];
    r.showRanking = Boolean(room.showRanking);
    const was = r.quiz || r.shared;
    const ended = was && ((kind === 'launched' && r.quiz && was.id !== data.id) || (kind === 'closed' && was.id === data)) ? was : null;
    if (kind === 'launched') {
      for (const q of [r.quiz, r.shared]) if (q && q.id !== data.id) retire(r, q);
      r.quiz = data; r.launchId = room.launchId; r.shared = null;
      r.closed = r.closed.filter((q) => q.id !== data.id);
    } else if (kind === 'closed') {
      for (const k of ['quiz', 'shared']) if (r[k] && r[k].id === data) { if (!deleted) retire(r, r[k]); r[k] = null; }
      if (deleted) r.closed = r.closed.filter((q) => q.id !== data); // 교사가 지운 퀴즈는 복습에도 나오지 않는다
      if (!r.quiz) r.launchId = '';
    } else if (kind === 'updated') {
      for (const k of ['quiz', 'shared']) if (r[k] && r[k].id === data.id) r[k] = data;
      r.closed = r.closed.map((q) => (q.id === data.id ? Object.assign({}, data, { status: 'closed' }) : q));
    }
    const saved = saveRoom(r);
    if (ended) {
      // 다시 고르던 문항은 여기서 정리한다 — 정답을 보고 복습할 수 있고, 교사에게도 결과가 간다
      const rec = readRecord(id);
      const sub = rec && subOf(rec, ended);
      if (sub && Core.settlePending(ended, sub, rec.student)) { saveRecord(rec); studentChanged(rec, true); }
    }
    if (kind === 'launched' || kind === 'updated') {
      // 정답이 고쳐졌으면 이 기기의 답안도 다시 채점한다 (포인트는 올라가기만 한다)
      const rec = readRecord(id);
      const sub = rec && subOf(rec, data);
      if (sub) {
        const before = JSON.stringify(rec);
        Core.regrade(data, { [id]: sub }, { [id]: rec.student });
        if (JSON.stringify(rec) !== before) { saveRecord(rec); studentChanged(rec, true); }
      }
    }
    return saved;
  }
  function eachSeat(fn) {
    try {
      const cur = JSON.parse(window.localStorage.getItem('bq_student') || 'null');
      if (cur) { const next = fn(cur); if (next) window.localStorage.setItem('bq_student', JSON.stringify(next)); }
      const seats = JSON.parse(window.localStorage.getItem('bq_seats') || 'null');
      if (Array.isArray(seats)) window.localStorage.setItem('bq_seats', JSON.stringify(seats.map((s) => (s ? fn(s) : s)).filter(Boolean)));
    } catch { /* 저장이 막힌 브라우저 */ }
  }
  function getStudentNet() {
    if (studentNet) return studentNet.net;
    if (!rtAvailable()) return null;
    const sess = studentSession();
    const rec = sess && readRecord(sess.studentId);
    if (!rec || rec.code === SOLO_CODE) return null;
    const id = rec.student.id, code = rec.code, r = readRoom(code);
    const st = rec.student;
    try {
      const net = window.BQNet.connect({
        url: window.BQ_NET.supabaseUrl, key: window.BQ_NET.supabaseKey, code, isTeacher: false,
        self: { studentId: id, name: st.name, avatar: st.avatar },
        stats: { points: st.points, battlePoints: st.battlePoints, correct: st.correct, answered: st.answered, repaired: st.repaired, bestStreak: st.bestStreak, hat: st.inventory.hat, pet: st.inventory.pet },
        // 링크의 퀴즈를 보고 있으면 rev를 하나 낮춰 알린다 — 교사가 진행 중인 퀴즈를 다시 물어보게 된다
        room: { quiz: r.quiz, launchId: r.launchId, rev: r.shared ? Math.max(0, n0(r.rev) - 1) : r.rev, mapKey: Core.MAP_KEYS.includes(r.mapKey) ? r.mapKey : 'classic', showRanking: r.showRanking, className: r.className, teacherName: r.teacherName },
        hooks: {
          onAction: (evt, p) => onStudentAction(id, evt, p, (e, d) => studentNet && studentNet.net.emitLocal(e, d)),
          onRoom: (kind, room, data, deleted) => onRoomChange(id, code, kind, room, data, deleted),
          getReport: () => studentReport(id),
          onRenamed(name) {
            const mine = readRecord(id);
            if (mine) { mine.student.name = name; saveRecord(mine); touchIndex(mine); }
            eachSeat((s) => (s.studentId === id ? Object.assign({}, s, { name }) : s));
          },
          onKicked() {
            deleteRecord(id);
            eachSeat((s) => (s.studentId === id ? null : s));
          },
        },
      });
      studentNet = { id, net };
      window.__bqStudentNet = net;
      return net;
    } catch (e) { console.error('[shim] 실시간 연결 실패:', e && e.message); return null; }
  }

  // 혼자 체험(DEMO01)과 실시간을 쓸 수 없을 때의 소켓 — 친구는 없지만 저장은 똑같이 된다
  function makeLocalSocket(solo) {
    const bus = window.BQNet ? window.BQNet.makeEmitter() : null;
    const sock = {
      connected: solo,
      sendInterval: 1000,
      on(evt, cb) { if (bus) bus.on(evt, cb); else later(evt, cb); return sock; },
      once(evt, cb) { if (bus) bus.once(evt, cb); else later(evt, cb); return sock; },
      off(evt, cb) { if (bus) bus.off(evt, cb); return sock; },
      emit(evt, p) {
        if (evt === 'join') { if (bus && solo) setTimeout(() => bus.emit('world:state', { diffs: {}, players: [] }), 0); return sock; }
        const sess = studentSession();
        if (sess) onStudentAction(sess.studentId, evt, p || {}, (e, d) => { if (bus) bus.emit(e, d); });
        return sock;
      },
      emitLocal(evt, d) { if (bus) bus.emit(evt, d); },
      close() {},
    };
    // 실시간 파일을 읽지 못했을 때도 상태만은 알려 준다
    function later(evt, cb) { if (evt === 'net:status') setTimeout(() => cb({ status: solo ? 'solo' : 'offline' }), 0); }
    if (bus) {
      bus.emit('net:status', { status: solo ? 'solo' : 'offline' });
      bus.emit('room:peers', { teacher: false, students: 0 });
      if (solo) bus.emit('connect');
    }
    return sock;
  }
  function io() {
    const net = getStudentNet();
    if (net) return net.socket;
    if (!localSocket) {
      const sess = studentSession();
      localSocket = makeLocalSocket(Boolean(sess && Core.cleanCode(sess.code || sess.classId) === SOLO_CODE));
    }
    return localSocket;
  }
  // ?demo=1로 Node 서버에서 열어도 뒤이어 읽히는 socket.io.js가 덮어쓰지 못하게 한다
  Object.defineProperty(window, 'io', { value: io, writable: false, configurable: false, enumerable: true });

  // ---------- 교사 저장소 (이 컴퓨터) ----------
  // 서버의 학급 데이터와 같은 모양: {id, code, teacherKey, …, students, quizzes, activeQuizId, submissions}
  const storeKey = (id) => `bq_teacher_store_${id}`;
  function savedClasses() {
    const v = store.get('bq_teacher_classes');
    return Array.isArray(v) ? v.filter((c) => c && c.classId) : [];
  }
  function newQuizRecord(quiz, extra) {
    return Object.assign({ id: randId('qz-') }, quiz, {
      status: 'draft', engine: 'teacher', source: 'teacher', reviewedAt: Date.now(), sourceTitle: '', sourceKind: 'teacher',
      createdAt: Date.now(), launchedAt: null, closedAt: null, round: 1,
    }, extra);
  }
  function newClass({ id, code, teacherKey, name, teacherName, mapKey }) {
    const sample = newQuizRecord(Core.validateQuiz(SAMPLE_QUIZ).quiz);
    return {
      id, code, teacherKey, name: str(name, 40) || '우리 반', teacherName: str(teacherName, 30) || TEACHER_NAME,
      mapKey: Core.MAP_KEYS.includes(mapKey) ? mapKey : 'classic', settings: { showRanking: false },
      createdAt: Date.now(), rev: Date.now(), students: {}, quizzes: { [sample.id]: sample }, activeQuizId: null, submissions: {}, removed: [],
    };
  }
  function fixClass(cls) {
    for (const k of ['students', 'quizzes', 'submissions']) if (!cls[k] || typeof cls[k] !== 'object') cls[k] = {};
    if (!Array.isArray(cls.removed)) cls.removed = [];
    if (!cls.settings) cls.settings = { showRanking: false };
    for (const s of Object.values(cls.students)) Core.ensureStudent(s);
    for (const subs of Object.values(cls.submissions)) for (const sub of Object.values(subs)) Core.ensureSubmission(sub);
    return cls;
  }
  function loadClass(id) {
    const cls = store.get(storeKey(id));
    if (cls && cls.id === id) return fixClass(cls);
    // 예전 버전에서 만든 학급이나 선생님 링크로 가져온 학급 — 처음 열 때 저장소를 만든다
    const s = savedClasses().find((c) => c.classId === id);
    if (!s || !s.teacherKey || Core.cleanCode(s.code).length < 4) return null;
    const made = newClass({ id, code: Core.cleanCode(s.code), teacherKey: s.teacherKey, name: s.name, teacherName: s.teacherName, mapKey: s.mapKey });
    made.rev = 1; // 다른 컴퓨터에서 이미 진행 중인 내용이 있으면 그쪽을 따른다
    return made;
  }
  const saveClass = (cls) => store.set(storeKey(cls.id), cls);
  // 학생 기기는 rev가 큰 소식만 따른다. 이 컴퓨터의 시계가 느려도 뒤처지지 않게 접속자가 아는 rev보다 크게 한다.
  function bump(cls) {
    const t = teachers.get(cls.id), now = Date.now();
    const known = (t ? [t.heardRev, ...t.net.members().map((m) => Math.max(n0(m.rev), n0(m.info && m.info.rev)))] : []).filter((v) => v < now + 86400000);
    cls.rev = Math.max(n0(cls.rev) + 1, now, ...known.map((v) => v + 1));
  }

  // 실시간으로 들어온 명단·점수·답안은 모아서 한 번에 저장한다
  const inbox = new Map();     // classId → [fn(cls, events) → 바뀌었는지]
  let inboxTimer = 0;
  function enqueue(id, fn) {
    (inbox.get(id) || inbox.set(id, []).get(id)).push(fn);
    if (!inboxTimer) inboxTimer = setTimeout(flushInbox, 300);
  }
  function flushInbox() {
    clearTimeout(inboxTimer); inboxTimer = 0;
    for (const [id, jobs] of [...inbox]) {
      inbox.delete(id);
      const cls = loadClass(id);
      if (!cls) continue;
      const events = [];
      let changed = false;
      for (const job of jobs) { try { changed = job(cls, events) || changed; } catch (e) { console.error('[shim]', e); } }
      if (changed) saveClass(cls);
      for (const [evt, data] of events) notify(id, evt, data);
      if (changed) notify(id, 'leaderboard:update', teacherBoard(cls));
    }
  }
  window.addEventListener('pagehide', flushInbox);
  // 같은 컴퓨터의 다른 탭에서 바꾼 내용도 화면에 반영되게 한다
  window.addEventListener('storage', (e) => {
    for (const id of teachers.keys()) if (e.key === storeKey(id)) notify(id, 'student:presence', {});
  });

  const teachers = new Map();  // classId → {net, bus}
  const notify = (id, evt, data) => { const t = teachers.get(id); if (t) t.bus.emit(evt, data); };
  const netOf = (id) => { const t = teachers.get(id); return t ? t.net : null; };
  const onlineSet = (id) => { const n = netOf(id); return n ? n.onlineIds() : new Set(); };
  function studentsOf(cls) {
    const on = onlineSet(cls.id);
    return Object.values(cls.students).map((s) => Object.assign({}, s, { online: on.has(s.id) }));
  }
  const teacherBoard = (cls) => Core.leaderboardFrom(studentsOf(cls));

  function requireTeacher(id, key) {
    flushInbox();
    const cls = loadClass(id);
    if (!cls) throw httpError(404, '학급을 찾을 수 없습니다.');
    if (!key || key !== cls.teacherKey) throw httpError(403, '교사 인증에 실패했습니다.');
    return cls;
  }
  function requireQuiz(cls, qid) {
    if (!has(cls.quizzes, qid)) throw httpError(404, '퀴즈를 찾을 수 없습니다.');
    return cls.quizzes[qid];
  }
  const submissionsOf = (cls, quizId) => (has(cls.submissions, quizId) ? cls.submissions[quizId] : {});
  const hasWork = (sub) => Boolean(sub) && (Object.keys(sub.answers).length > 0 || Object.keys(sub.pending).length > 0);
  const errorText = (errors) => errors.slice(0, 3).map((e) => e.message).join(' · ') + (errors.length > 3 ? ` 외 ${errors.length - 3}곳` : '');
  const launchIdOf = (quiz) => `${quiz.id}:${quiz.launchedAt}`;
  const liveOf = (cls) => (has(cls.quizzes, cls.activeQuizId) && cls.quizzes[cls.activeQuizId].status === 'live' ? cls.quizzes[cls.activeQuizId] : null);
  // 학생 기기로 보내는 퀴즈 — 채점은 학생 기기가 하므로 정답도 함께 간다
  // editedAt: 언제 고친 퀴즈인지 — 예전 사본이 고친 정답을 되돌리지 않게 한다
  const wireQuiz = ({ id, title, summary, objectives, questions, timeLimitSec, editedAt }) => ({ id, title, summary, objectives, questions, timeLimitSec, editedAt: n0(editedAt) });
  // lasting: 새로 만들거나 고친 것은 창을 닫아도 남아야 한다. 수업 진행(시작·종료·답안)은 이 탭에라도 저장해 이어 간다.
  function saveOrFail(cls, lasting) {
    if (!(lasting ? store.setLasting(storeKey(cls.id), cls) : saveClass(cls))) throw httpError(507, '이 컴퓨터의 저장 공간이 가득 찼어요. [백업 저장]을 한 뒤 쓰지 않는 학급을 지워 주세요.');
  }

  function createClass(body) {
    const name = str(body.className, 40);
    if (!name) throw httpError(400, '학급 이름을 입력해 주세요.');
    const code = Core.newCode();
    const cls = newClass({ id: 'cls-' + code, code, teacherKey: randId('tk-'), name, teacherName: body.teacherName, mapKey: body.mapKey });
    saveOrFail(cls, true);
    return { classId: cls.id, code, name: cls.name, teacherName: cls.teacherName, teacherKey: cls.teacherKey, mapKey: cls.mapKey, settings: cls.settings };
  }

  // ---------- 자료 → 글 ----------
  const TEXT_FILE = /\.(txt|csv|md|markdown|tsv)$/i;
  const readBytes = (file) => (file.arrayBuffer ? file.arrayBuffer() : new Response(file).arrayBuffer());
  async function material(form) {
    const get = (k) => (form && typeof form.get === 'function' ? form.get(k) : form && form[k]);
    const file = get('file');
    let title, kind, textValue;
    if (file && typeof file === 'object') {
      const fileName = String(file.name || '');
      if (!TEXT_FILE.test(fileName)) throw httpError(400, '이 사이트에서는 글 파일(txt, csv, md)만 읽을 수 있어요. 다른 자료는 [AI에게 부탁하기]로 문제를 만든 뒤 붙여넣거나, 글을 복사해 붙여넣어 주세요.');
      if (file.size > 2 * 1024 * 1024) throw httpError(413, '2MB 이하 글 파일만 읽을 수 있어요. 필요한 글만 복사해 붙여넣어 주세요.');
      const bytes = await readBytes(file);
      // 메모장에서 저장한 예전 한글 파일(EUC-KR)도 읽는다
      try { textValue = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { textValue = new TextDecoder('euc-kr').decode(bytes); }
      title = fileName.replace(/\.[^.]+$/, '');
      kind = fileName.split('.').pop().toLowerCase();
    } else if (str(get('url'), 10)) {
      throw httpError(400, '이 사이트에서는 웹 주소를 읽을 수 없어요. 글을 복사해 붙여넣거나 [AI에게 부탁하기]를 써 주세요.');
    } else {
      textValue = String(get('text') || '');
      title = str(get('title'), 80) || '붙여넣은 자료';
      kind = 'text';
    }
    textValue = textValue.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trim().slice(0, 60000);
    if (!textValue) throw httpError(400, '읽을 글이 없어요. 글을 붙여넣어 주세요.');
    return { title, kind, chars: textValue.length, preview: textValue.slice(0, 600), sourceText: textValue };
  }

  function createQuiz(cls, body) {
    const written = body.quiz;
    let quiz, extra, info = {};
    if (written && typeof written === 'object') {
      const v = Core.validateQuiz(written);
      quiz = v.quiz;
      extra = { reviewedAt: v.ok ? Date.now() : null };
    } else {
      const sourceText = String(body.sourceText || '');
      if (sourceText.trim().length < 30) throw httpError(400, '퀴즈를 만들 자료 글이 필요해요. 30자 이상 넣어 주세요.');
      if (!window.BQGen || !window.BQGen.generateHeuristic) throw httpError(503, '자동으로 만드는 기능을 불러오지 못했어요. 새로고침하거나 [AI에게 부탁하기]를 써 주세요.');
      const requested = Math.min(Math.max(Math.floor(Number(body.numQuestions)) || 8, 3), Core.MAX_QUESTIONS);
      quiz = Core.validateQuiz(window.BQGen.generateHeuristic({ sourceText, title: str(body.sourceTitle, 80), numQuestions: requested })).quiz;
      extra = { engine: 'heuristic', source: 'auto', reviewedAt: null };
      info = { requested, made: quiz.questions.length, fallbackReason: '자동 규칙으로 만들었어요. 문제와 정답을 꼭 읽어 보고 고쳐 주세요.' };
    }
    const record = newQuizRecord(quiz, Object.assign(extra, { sourceTitle: str(body.sourceTitle, 80), sourceKind: str(body.sourceKind, 20) || (written ? 'teacher' : 'text') }));
    cls.quizzes[record.id] = record;
    saveOrFail(cls, true);
    return Object.assign({ quiz: record, engine: record.engine }, info);
  }
  function editQuiz(cls, quiz, body) {
    const pick = (k) => (body[k] === undefined ? quiz[k] : body[k]);
    const v = Core.validateQuiz({ title: pick('title'), summary: quiz.summary, objectives: pick('objectives'), questions: pick('questions'), timeLimitSec: pick('timeLimitSec') });
    if (!v.ok) throw httpError(400, errorText(v.errors), { errors: v.errors });
    const subs = submissionsOf(cls, quiz.id);
    const started = Object.values(subs).some(hasWork);
    const problem = Core.editProblem(quiz, v.quiz, started);
    if (problem) throw httpError(409, problem);
    Object.assign(quiz, v.quiz, { reviewedAt: Date.now(), editedAt: Math.max(Date.now(), n0(quiz.editedAt) + 1) });
    const regraded = started ? Core.regrade(quiz, subs, cls.students) : 0;
    // 아직 시작하지 않은 초안의 내용은 학생에게 보내지 않는다
    if (quiz.status !== 'draft') bump(cls);
    saveOrFail(cls, true);
    const net = netOf(cls.id);
    if (quiz.status !== 'draft' && net) net.updateQuiz(wireQuiz(quiz));
    notify(cls.id, 'leaderboard:update', teacherBoard(cls));
    return { quiz, regraded };
  }
  function closeQuiz(cls, quiz) {
    if (quiz.status === 'live') { quiz.status = 'closed'; quiz.closedAt = Date.now(); }
    if (cls.activeQuizId === quiz.id) cls.activeQuizId = null;
  }
  function announceClose(cls, quizId, deleted) {
    const net = netOf(cls.id);
    if (net) { net.closeQuiz(quizId, deleted); net.requestReports(); }
    notify(cls.id, 'quiz:closed', { quizId });
  }
  const roundTitle = (title, round) => {
    const tail = ` (${round}회차)`;
    return String(title).replace(/\s*\(\d+회차\)$/, '').slice(0, 80 - tail.length) + tail;
  };
  function launchQuiz(cls, source, fresh) {
    let quiz = source;
    const v = Core.validateQuiz(quiz);
    if (!v.ok) throw httpError(400, errorText(v.errors), { errors: v.errors });
    if (Core.needsReview(quiz)) throw httpError(409, '아직 확인하지 않은 문제예요. 문제를 읽어 보고 저장한 뒤 시작해 주세요.', { needsReview: true });
    if (fresh) {
      const originId = quiz.originId || quiz.id;
      const rounds = Object.values(cls.quizzes).filter((q) => q.id === originId || q.originId === originId).map((q) => q.round || 1);
      const round = Math.max(...rounds, 1) + 1;
      quiz = Object.assign(copy(quiz), { id: randId('qz-'), originId, round, title: roundTitle(quiz.title, round), status: 'draft', createdAt: Date.now(), launchedAt: null, closedAt: null });
      cls.quizzes[quiz.id] = quiz;
    }
    const before = liveOf(cls);
    if (before && before.id !== quiz.id) closeQuiz(cls, before);
    // 이미 진행 중인 퀴즈를 또 시작하면 launchId가 그대로라 학생 화면은 아무 일도 하지 않는다
    if (quiz.status !== 'live') Object.assign(quiz, { status: 'live', launchedAt: Date.now(), closedAt: null });
    cls.activeQuizId = quiz.id;
    bump(cls);
    saveOrFail(cls);
    const net = netOf(cls.id);
    const delivered = Boolean(net && net.pushQuiz(wireQuiz(quiz)));
    if (net) net.requestReports();
    notify(cls.id, 'quiz:launched', { quiz: Core.publicQuiz(quiz), launchId: launchIdOf(quiz) });
    return { quiz, delivered }; // delivered: 지금 접속한 학생에게 보냈는지 (아니면 학생이 들어올 때 받는다)
  }

  // api/teacher/classes/:id/... (서버의 라우트와 같은 응답)
  async function teacherRoute(method, parts, body, query, key) {
    const cls = requireTeacher(parts[0], key);
    const [, what, qid, action] = parts;
    const route = `${method} ${what || ''}`;
    if (parts.length > 4) throw httpError(404, '없는 주소입니다.');
    if (route === 'GET ') {
      return {
        id: cls.id, code: cls.code, name: cls.name, teacherName: cls.teacherName, mapKey: cls.mapKey, settings: cls.settings, activeQuizId: cls.activeQuizId,
        students: studentsOf(cls).map((s) => publicStudent(s, s.online)),
        quizzes: Object.values(cls.quizzes).sort((a, b) => b.createdAt - a.createdAt),
        leaderboard: teacherBoard(cls),
      };
    }
    const net = netOf(cls.id);
    if (route === 'PUT map') {
      if (!Core.MAP_KEYS.includes(body.mapKey)) throw httpError(400, '맵 종류가 올바르지 않습니다.');
      cls.mapKey = body.mapKey;
      bump(cls); saveOrFail(cls);
      if (net) net.pushMap();
      return { mapKey: cls.mapKey };
    }
    if (route === 'PUT settings') {
      if (typeof body.showRanking !== 'boolean') throw httpError(400, '설정 값이 올바르지 않습니다.');
      cls.settings.showRanking = body.showRanking;
      bump(cls); saveOrFail(cls);
      if (net) net.pushSettings();
      return { settings: cls.settings };
    }
    if (route === 'POST material') return material(body);
    if (route === 'POST quizzes' && !qid) return createQuiz(cls, body);
    if (what === 'quizzes' && qid) {
      const quiz = requireQuiz(cls, qid);
      if (method === 'PUT' && !action) return editQuiz(cls, quiz, body);
      if (method === 'DELETE' && !action) {
        const known = quiz.status !== 'draft'; // 한 번이라도 시작했으면 학생 기기에도 있다
        closeQuiz(cls, quiz);
        delete cls.quizzes[quiz.id];
        delete cls.submissions[quiz.id];
        if (known) bump(cls);
        saveOrFail(cls);
        if (known) announceClose(cls, quiz.id, true);
        return { ok: true };
      }
      if (method === 'POST' && action === 'launch') return launchQuiz(cls, quiz, body.fresh === true);
      if (method === 'POST' && action === 'close') {
        const wasLive = quiz.status === 'live';
        closeQuiz(cls, quiz);
        if (wasLive) bump(cls);
        saveOrFail(cls);
        if (wasLive) announceClose(cls, quiz.id);
        return { quiz };
      }
    }
    if (what === 'students' && qid && !action && (method === 'PUT' || method === 'DELETE')) {
      if (!has(cls.students, qid)) throw httpError(404, '학생을 찾을 수 없습니다.');
      const student = cls.students[qid];
      if (method === 'PUT') {
        const name = Core.cleanName(body.name);
        if (!name) throw httpError(400, '닉네임을 입력해 주세요.');
        if (Object.values(cls.students).some((s) => s.name === name && s.id !== student.id)) throw httpError(409, '이미 다른 학생이 쓰는 닉네임이에요.');
        student.name = name;
        student.nameLocked = true; // 학생 기기가 꺼져 있었으면 다음에 들어올 때 다시 알려 준다
        saveOrFail(cls);
        if (net) net.renameStudent(student.id, name);
        notify(cls.id, 'leaderboard:update', teacherBoard(cls));
        return { student: publicStudent(student, onlineSet(cls.id).has(student.id)) };
      }
      delete cls.students[qid];
      for (const subs of Object.values(cls.submissions)) delete subs[qid];
      cls.removed = [qid, ...cls.removed.filter((id) => id !== qid)].slice(0, 200);
      saveOrFail(cls);
      if (net) net.kickStudent(qid);
      notify(cls.id, 'leaderboard:update', teacherBoard(cls));
      return { ok: true };
    }
    if (route === 'GET live') {
      const quizId = query.get('quizId') || cls.activeQuizId;
      const quiz = has(cls.quizzes, quizId) ? cls.quizzes[quizId] : null;
      return Core.liveView(quiz, studentsOf(cls), quiz ? submissionsOf(cls, quiz.id) : {});
    }
    if (route === 'GET insights') {
      const quizzes = Object.values(cls.quizzes);
      const last = quizzes.filter((q) => q.status === 'closed').sort((a, b) => (b.launchedAt || 0) - (a.launchedAt || 0))[0];
      const quizId = query.get('quizId') || cls.activeQuizId || (last && last.id);
      const quiz = has(cls.quizzes, quizId) ? cls.quizzes[quizId] : null;
      return Core.insightsView(quiz, studentsOf(cls), quiz ? submissionsOf(cls, quiz.id) : {}, quizzes);
    }
    throw httpError(404, '없는 주소입니다.');
  }

  // ---------- 실시간 계층: 교사 ----------
  const STAT_KEYS = ['points', 'battlePoints', 'correct', 'answered', 'repaired', 'bestStreak'];
  const cap = (v) => Math.min(Math.max(0, Math.floor(n0(v))), 1e7);
  // 명단에 없는 학생이면 새로 올린다. 내보낸 학생이면 null.
  function rosterStudent(cls, { id, name, avatar }, events) {
    if (cls.removed.includes(id)) return null;
    if (!has(cls.students, id)) {
      if (Object.keys(cls.students).length >= MAX_STUDENTS) return null;
      cls.students[id] = Core.newStudent({ id, secret: '', name: Core.cleanName(name) || '친구', avatar });
      events.push(['student:joined', { student: publicStudent(cls.students[id], true) }]);
    }
    return cls.students[id];
  }
  function mergeStats(student, s) {
    let changed = false;
    for (const k of STAT_KEYS) { const v = cap(s && s[k]); if (v > student[k]) { student[k] = v; changed = true; } }
    return changed;
  }
  function mergeMember(cls, m, events) {
    const isNew = !has(cls.students, m.id);
    const st = rosterStudent(cls, m, events);
    if (!st) return false;
    let changed = isNew;
    if (st.nameLocked && m.name === st.name) { delete st.nameLocked; changed = true; } // 새 이름을 받았다 — 이제 학생이 바꾼 이름도 따른다
    for (const k of st.nameLocked ? ['avatar'] : ['name', 'avatar']) if (m[k] && st[k] !== m[k]) { st[k] = m[k]; changed = true; }
    for (const k of ['hat', 'pet']) if (m[k] !== undefined && st.inventory[k] !== m[k]) { st.inventory[k] = m[k]; changed = true; }
    return changed;
  }
  // 고친 퀴즈를 다시 보낸다 (모두에게 가는 메시지라 퀴즈마다 10초에 한 번만)
  const resentAt = new Map();
  function resendQuiz(cls, quiz) {
    const net = netOf(cls.id);
    if (!net || quiz.status === 'draft') return;
    const wait = n0(resentAt.get(quiz.id)) + 10000 - Date.now();
    if (wait > 10000) return; // 이미 예약했다
    resentAt.set(quiz.id, Date.now() + Math.max(0, wait));
    if (wait <= 0) { net.updateQuiz(wireQuiz(quiz)); return; }
    // 방금 보냈으면 버리지 않고 미룬다 — 그 사이에 돌아온 기기도 고친 정답을 받게
    setTimeout(() => {
      const n = netOf(cls.id), c = n && loadClass(cls.id);
      if (c && has(c.quizzes, quiz.id)) n.updateQuiz(wireQuiz(c.quizzes[quiz.id]));
    }, wait);
  }
  // 학생이 보낸 답안을 교사의 퀴즈로 다시 채점해 합친다. 이미 있는 기록은 지우거나 낮추지 않는다.
  function mergeReport(cls, p, events) {
    const id = p.id;
    const info = p.student || {};
    if (typeof id !== 'string' || !/^[\w:.-]{1,60}$/.test(id) || /^(__proto__|constructor|prototype)$/.test(id)) return false;
    let changed = !has(cls.students, id);
    const st = rosterStudent(cls, { id, name: info.name, avatar: str(info.avatar, 20) }, events);
    if (!st) return false;
    changed = mergeStats(st, info) || changed;
    for (const k of ['defense', 'practiceCount']) if (cap(info[k]) > st[k]) st[k] = cap(info[k]);
    // 정답이 바뀌면 맞힌 개수는 줄 수도 있다. 이 둘은 늘 전체를 보내는 학생 기기의 값이 맞다.
    for (const k of ['correct', 'repaired']) if (info[k] !== undefined && cap(info[k]) !== st[k]) { st[k] = cap(info[k]); changed = true; }
    if (info.streak !== undefined) st.streak = cap(info.streak);
    for (const [quizId, raw] of Object.entries(p.subs || {}).slice(0, 5)) {
      if (!has(cls.quizzes, quizId) || !raw || typeof raw !== 'object') continue;
      const quiz = cls.quizzes[quizId];
      if (!has(cls.submissions, quizId)) cls.submissions[quizId] = {};
      const subs = cls.submissions[quizId];
      const sub = Core.ensureSubmission(has(subs, id) ? subs[id] : Core.newSubmission(n0(raw.startedAt) || undefined));
      const fresh = [];
      // 고친 시각이 없는 예전 기록은 확인한 시각으로 견준다
      const older = n0(raw.editedAt) < (n0(quiz.editedAt) || (raw.editedAt ? 0 : n0(quiz.reviewedAt))); // 학생 기기의 퀴즈가 고치기 전 것이다
      const newer = n0(raw.editedAt) > n0(quiz.editedAt) && n0(raw.editedAt) < Date.now() + 86400000; // 다른 컴퓨터에서 고친 정답으로 이미 채점했다
      let stale = false; // 그래서 채점도 다르다 — 정답을 고칠 때 꺼져 있었다
      quiz.questions.forEach((q, qi) => {
        const a = raw.answers && raw.answers[qi], mine = sub.answers[qi];
        const okChoice = (c) => Number.isInteger(c) && c >= 0 && c < q.choices.length;
        if (a && mine) {
          if (older && (Boolean(a.correct) !== mine.correct || Boolean(a.firstCorrect) !== mine.firstCorrect)) stale = true;
          else if (newer && a.choiceIndex === mine.choiceIndex) {
            // 학생의 합계(st)에는 이미 들어 있다. 답안 표시만 맞춰 두어야 나중에 다시 채점해도 두 번 더하지 않는다.
            const more = Math.max(0, Math.min(cap(a.points), Core.POINTS.first) - mine.points);
            if (more || Boolean(a.correct) !== mine.correct || Boolean(a.firstCorrect) !== mine.firstCorrect) {
              Object.assign(mine, { repaired: Boolean(a.repaired) && !a.correct, correct: Boolean(a.correct), firstCorrect: Boolean(a.firstCorrect), points: mine.points + more });
              sub.score += more; changed = true;
            }
          }
          if (a.repaired && !mine.repaired && !mine.correct) { mine.repaired = true; fresh.push([qi, { done: true, correct: true, repaired: true, points: Core.POINTS.repair, timeMs: 0 }]); }
        } else if (a && okChoice(a.choiceIndex)) {
          const first = okChoice(a.firstChoice) ? a.firstChoice : a.choiceIndex;
          const marked = newer && a.firstCorrect !== undefined; // 더 새 정답으로 채점해 온 답안
          const firstCorrect = marked ? Boolean(a.firstCorrect) : first === q.answerIndex;
          const correct = marked ? Boolean(a.correct) : firstCorrect || a.choiceIndex === q.answerIndex;
          if (older && (Boolean(a.correct) !== correct || Boolean(a.firstCorrect) !== firstCorrect)) stale = true;
          // 정답이 바뀐 뒤에도 이미 받은 포인트는 줄이지 않는다
          const points = Math.max(firstCorrect ? Core.POINTS.first : correct ? Core.POINTS.second : 0, Math.min(cap(a.points), Core.POINTS.first));
          sub.answers[qi] = { choiceIndex: a.choiceIndex, correct, points, timeMs: Math.min(cap(a.timeMs), 600000), at: n0(a.at) || Date.now(), tries: a.tries === 2 ? 2 : 1, firstChoice: first, firstCorrect, repaired: Boolean(a.repaired) && !correct };
          delete sub.pending[qi];
          sub.score += points;
          fresh.push([qi, { done: true, correct, tries: sub.answers[qi].tries, points, timeMs: sub.answers[qi].timeMs }]);
        } else if (!a && !mine && raw.pending && raw.pending[qi] && !sub.pending[qi] && okChoice(raw.pending[qi].firstChoice)) {
          const w = raw.pending[qi];
          sub.pending[qi] = { firstChoice: w.firstChoice, eliminated: (Array.isArray(w.eliminated) ? w.eliminated : []).filter(okChoice), timeMs: Math.min(cap(w.timeMs), 600000) };
          fresh.push([qi, { done: false, correct: false, tries: 1, points: 0, timeMs: sub.pending[qi].timeMs }]);
        }
      });
      if (stale) resendQuiz(cls, quiz);
      if (!fresh.length) continue;
      if (!sub.completedAt && Object.keys(sub.answers).length >= quiz.questions.length) sub.completedAt = n0(raw.completedAt) || Date.now();
      subs[id] = sub;
      changed = true;
      for (const [qi, d] of fresh) {
        events.push(['progress:update', Object.assign({ quizId, studentId: id, name: st.name, avatar: st.avatar, questionIndex: qi, score: sub.score, answeredCount: Object.keys(sub.answers).length, completed: Boolean(sub.completedAt) }, d)]);
      }
    }
    return changed;
  }
  // 다른 컴퓨터의 교사 화면이 바꾼 내용을 이 컴퓨터에도 반영한다
  function mergePeerTeacher(cls, event, p, events) {
    if (n0(p.rev) <= n0(cls.rev)) return false;
    cls.rev = n0(p.rev);
    if (Core.MAP_KEYS.includes(p.mapKey)) cls.mapKey = p.mapKey;
    if (typeof p.showRanking === 'boolean') cls.settings.showRanking = p.showRanking;
    const v = p.quiz && Core.validateQuiz(p.quiz);
    const qid = p.quiz && String(p.quiz.id || '');
    const live = event === 'quiz:launched' || event === 'quiz:sync';
    if (v && v.ok && /^[\w:.-]{1,60}$/.test(qid) && !/^(__proto__|constructor|prototype)$/.test(qid)) {
      const quiz = has(cls.quizzes, qid) ? cls.quizzes[qid] : (cls.quizzes[qid] = newQuizRecord(v.quiz, { id: qid }));
      // 저쪽이 더 예전 것이면 이 컴퓨터에서 고친 내용을 지킨다. 새 정답을 받으면 답안도 다시 채점한다.
      if (n0(p.quiz.editedAt) >= n0(quiz.editedAt)) {
        Object.assign(quiz, v.quiz, { editedAt: n0(p.quiz.editedAt) });
        Core.regrade(quiz, submissionsOf(cls, qid), {}); // 합계는 학생 기기가 알려 준다 — 여기서 더하면 두 번 센다
      }
      if (live) {
        const before = liveOf(cls);
        if (before && before.id !== qid) closeQuiz(cls, before);
        if (quiz.status !== 'live') Object.assign(quiz, { status: 'live', launchedAt: Number(String(p.launchId).split(':').pop()) || Date.now(), closedAt: null });
        cls.activeQuizId = qid;
        events.push(['quiz:launched', { quiz: Core.publicQuiz(quiz), launchId: launchIdOf(quiz) }]);
      }
    } else if (event === 'quiz:closed' || (event === 'quiz:sync' && !p.quiz)) {
      const before = liveOf(cls);
      if (before && (!p.quizId || p.quizId === before.id)) { closeQuiz(cls, before); events.push(['quiz:closed', { quizId: before.id }]); }
    }
    return true;
  }

  // 교사 화면이 쓰는 소켓: {on, off, emit, connected, close}
  function bqTeacherConnect(sess) {
    const id = sess && sess.classId;
    const cls = id ? loadClass(id) : null;
    if (!cls || cls.teacherKey !== sess.teacherKey || !window.BQNet) return null;
    const old = teachers.get(id);
    if (old) old.net.close();
    const bus = window.BQNet.makeEmitter();
    const sock = {
      connected: false,
      on(evt, cb) { bus.on(evt, cb); return sock; },
      once(evt, cb) { bus.once(evt, cb); return sock; },
      off(evt, cb) { bus.off(evt, cb); return sock; },
      emit() { return sock; },
      close() {},
    };
    if (!rtAvailable()) { bus.emit('net:status', { status: 'offline' }); return sock; }
    saveClass(cls); // 처음 여는 학급이면 저장소를 만들어 둔다
    const told = new Map(); // 이름·내보내기를 다시 알려 준 시각
    const seen = new Set(); // 접속 중이라고 알린 학생
    const net = window.BQNet.connect({
      url: window.BQ_NET.supabaseUrl, key: window.BQ_NET.supabaseKey, code: cls.code, isTeacher: true,
      self: { studentId: randId('tch-'), name: cls.teacherName },
      room: { mapKey: cls.mapKey },
      hooks: {
        getRoom() {
          const c = loadClass(id) || cls;
          const q = liveOf(c);
          return { quiz: q ? wireQuiz(q) : null, launchId: q ? launchIdOf(q) : '', rev: n0(c.rev), mapKey: c.mapKey, showRanking: c.settings.showRanking, className: c.name, teacherName: c.teacherName };
        },
        onMember(m) {
          enqueue(id, (c, events) => {
            const st = has(c.students, m.id) ? c.students[m.id] : null;
            const gone = c.removed.includes(m.id);
            // 꺼져 있던 학생 기기가 다시 들어오면 바뀐 이름·내보내기를 다시 알린다
            if ((gone || (st && st.nameLocked && st.name !== m.name)) && Date.now() - n0(told.get(m.id)) > 10000) {
              told.set(m.id, Date.now());
              if (gone) net.kickStudent(m.id); else net.renameStudent(m.id, st.name);
            }
            return mergeMember(c, m, events);
          });
          if (!seen.has(m.id)) { seen.add(m.id); enqueue(id, (c, events) => { if (has(c.students, m.id)) events.push(['student:presence', { studentId: m.id, online: true }]); return false; }); }
        },
        onLeave(sid) {
          seen.delete(sid);
          enqueue(id, (c, events) => { if (has(c.students, sid)) events.push(['student:presence', { studentId: sid, online: false }]); return false; });
        },
        onStats(sid, s) { enqueue(id, (c) => has(c.students, sid) && mergeStats(c.students[sid], s)); },
        onReport(p) {
          const at = teachers.get(id), rev = n0(p.rev);
          if (at && rev < Date.now() + 86400000) at.heardRev = Math.max(at.heardRev, rev); // 접속 명단의 rev는 들어올 때 값이라 답안에 실린 것도 본다
          enqueue(id, (c, events) => mergeReport(c, p, events));
        },
        onPeerTeacher(event, p) { enqueue(id, (c, events) => mergePeerTeacher(c, event, p, events)); },
      },
    });
    teachers.set(id, { net, bus, heardRev: 0 });
    Object.defineProperty(sock, 'connected', { get: () => net.socket.connected });
    sock.close = () => { flushInbox(); net.close(); if (netOf(id) === net) teachers.delete(id); };
    for (const evt of ['connect', 'disconnect', 'connect_error', 'net:status', 'room:peers']) net.socket.on(evt, (d) => bus.emit(evt, d));
    return sock;
  }
  window.bqTeacherConnect = bqTeacherConnect;

  // ---------- 백업 ----------
  function exportTeacherData(classId) {
    flushInbox();
    const cls = loadClass(classId);
    if (!cls) throw new Error('이 컴퓨터에 저장된 학급이 아니에요.');
    return { kind: 'blockquest-class', version: 1, savedAt: Date.now(), cls };
  }
  function importTeacherData(data) {
    const src = data && data.kind === 'blockquest-class' && data.cls;
    const bad = () => new Error('백업 파일이 아니에요. [백업 저장]으로 만든 파일을 골라 주세요.');
    const okId = (v) => typeof v === 'string' && /^[\w:.-]{1,80}$/.test(v) && !/^(__proto__|constructor|prototype)$/.test(v);
    if (!src || !okId(src.id) || typeof src.teacherKey !== 'string' || !src.teacherKey || Core.cleanCode(src.code).length < 4) throw bad();
    const cls = newClass({ id: src.id, code: Core.cleanCode(src.code), teacherKey: str(src.teacherKey, 200), name: src.name, teacherName: src.teacherName, mapKey: src.mapKey });
    cls.quizzes = {};
    cls.settings.showRanking = Boolean(src.settings && src.settings.showRanking);
    cls.createdAt = n0(src.createdAt) || cls.createdAt;
    cls.removed = (Array.isArray(src.removed) ? src.removed : []).filter(okId).slice(0, 200);
    for (const [id, q] of Object.entries(src.quizzes || {})) {
      if (!okId(id) || !q || typeof q !== 'object') continue;
      const time = (v) => n0(v) || null;
      cls.quizzes[id] = newQuizRecord(Core.validateQuiz(q).quiz, {
        id, status: ['draft', 'live', 'closed'].includes(q.status) ? q.status : 'draft',
        engine: ['claude', 'heuristic', 'teacher'].includes(q.engine) ? q.engine : 'teacher', source: ['ai', 'auto', 'teacher'].includes(q.source) ? q.source : 'teacher',
        reviewedAt: time(q.reviewedAt), editedAt: n0(q.editedAt), sourceTitle: str(q.sourceTitle, 80), sourceKind: str(q.sourceKind, 20),
        createdAt: n0(q.createdAt), launchedAt: time(q.launchedAt), closedAt: time(q.closedAt), round: Math.max(1, Math.floor(n0(q.round))),
      });
      if (okId(q.originId)) cls.quizzes[id].originId = q.originId;
    }
    cls.activeQuizId = has(cls.quizzes, src.activeQuizId) && cls.quizzes[src.activeQuizId].status === 'live' ? src.activeQuizId : null;
    for (const q of Object.values(cls.quizzes)) if (q.status === 'live' && q.id !== cls.activeQuizId) q.status = 'closed';
    for (const [id, s] of Object.entries(src.students || {}).slice(0, MAX_STUDENTS)) {
      if (!okId(id) || !s || typeof s !== 'object') continue;
      const st = Core.newStudent({ id, secret: '', name: Core.cleanName(s.name) || '친구', avatar: s.avatar, now: n0(s.joinedAt) });
      for (const k of [...STAT_KEYS, 'streak', 'defense', 'practiceCount']) st[k] = cap(s[k]);
      if (s.nameLocked) st.nameLocked = true;
      cls.students[id] = st;
    }
    for (const [qid, subs] of Object.entries(src.submissions || {})) {
      if (!has(cls.quizzes, qid)) continue;
      for (const [sid, sub] of Object.entries(subs || {})) {
        if (!has(cls.students, sid)) continue;
        // 저장해 둔 채점을 그대로 살린다
        mergeReport(cls, { id: sid, subs: { [qid]: Object.assign({}, sub, { editedAt: n0(cls.quizzes[qid].editedAt) + 1 }) } }, []);
      }
    }
    if (!saveClass(cls)) throw new Error('이 컴퓨터의 저장 공간이 가득 차서 불러오지 못했어요.');
    return { classId: cls.id, teacherKey: cls.teacherKey, name: cls.name, code: cls.code, teacherName: cls.teacherName, mapKey: cls.mapKey };
  }
  function removeTeacherData(classId) {
    const t = teachers.get(classId);
    if (t) { t.net.close(); teachers.delete(classId); }
    inbox.delete(classId);
    store.del(storeKey(classId));
  }
  window.BQShim = { SOLO_CODE, importSharedQuiz, exportTeacherData, importTeacherData, removeTeacherData };

  // ---------- api/* 가로채기 ----------
  function json(data, status = 200) {
    return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  }
  // 이 사이트의 api/ 주소만 가로챈다 (실시간 서버 주소에도 '/api/'가 들어 있다)
  function apiPath(input) {
    let u;
    try { u = new URL(typeof input === 'object' && input && input.url ? input.url : String(input), location.href); } catch { return null; }
    if (u.protocol !== location.protocol || u.host !== location.host) return null;
    const m = u.pathname.match(/\/api\/(.+?)\/?$/);
    return m ? { parts: m[1].split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } }), query: u.searchParams } : null;
  }
  async function handle({ parts, query }, opts) {
    const method = String((opts && opts.method) || 'GET').toUpperCase();
    let body = {};
    if (opts && typeof opts.body === 'string') {
      try { body = JSON.parse(opts.body); } catch { throw httpError(400, '요청이 올바르지 않습니다.'); }
      if (!body || typeof body !== 'object') body = {};
    } else if (opts && opts.body) body = opts.body; // 파일 올리기(FormData)
    const route = `${method} ${parts.join('/')}`;
    if (route === 'POST join') return join(body);
    if (route === 'GET student/state') {
      const q = { classId: query.get('classId'), studentId: query.get('studentId'), secret: query.get('secret') };
      const rec = requireRecord(q, 404);
      const sess = studentSession();
      if (sess && sess.studentId === rec.student.id) getStudentNet(); // 화면이 준비되는 동안 미리 연결한다
      return studentState(rec);
    }
    if (route === 'POST answer') return answer(body);
    if (route === 'POST practice-answer') return practice(body);
    if (route === 'POST kill') return kill(body);
    if (route === 'GET leaderboard') {
      const cls = loadClass(query.get('classId'));
      if (cls) return teacherBoard(cls);
      const sess = studentSession();
      const rec = sess && readRecord(sess.studentId);
      if (!rec || rec.code !== Core.cleanCode(query.get('classId'))) throw httpError(404, '학급을 찾을 수 없습니다.');
      return studentBoard(rec);
    }
    if (route === 'POST teacher/classes') return createClass(body);
    if (parts[0] === 'teacher' && parts[1] === 'classes' && parts[2]) {
      const key = new Headers((opts && opts.headers) || {}).get('x-teacher-key');
      return teacherRoute(method, parts.slice(2), body, query, key);
    }
    throw httpError(404, '없는 주소입니다.');
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = async function (input, opts) {
    const target = apiPath(input);
    if (!target) return realFetch(input, opts);
    try {
      return json(await handle(target, opts));
    } catch (err) {
      if (!err.status) console.error('[shim]', err);
      const message = /[가-힣]/.test(err.message || '') ? err.message : '문제가 생겼어요. 새로고침한 뒤 다시 해 주세요.';
      return json(Object.assign({ error: message }, err.extra), err.status || 500);
    }
  };
})();
