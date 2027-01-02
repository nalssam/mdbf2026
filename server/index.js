// BlockQuest — 게이미피케이션 에듀테크 플랫폼 서버
// 학생: 코드/QR로 접속해 퀴즈 게임 → 배움 포인트
// 교사: 자료 업로드 → 퀴즈 초안 생성·검토 → 실시간 현황 + 학급 인사이트
// 채점·보상·집계 규칙은 public/js/bq-core.js 한곳에만 있다 (정적 사이트와 같은 결과).
const path = require('path');
const http = require('http');
const express = require('express');
const multer = require('multer');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const BQCore = require('../public/js/bq-core.js');
const { db, has, save, flush, randomId, newClassCode, findClassByCode, getClass } = require('./store');
const { extractFromFile, extractFromUrl, extractFromText } = require('./extract');
const { generateQuiz, MODEL } = require('./ai');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });

const AI_READY = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN); // 교사 화면이 단추 이름을 정할 때 쓴다
const PORT = process.env.PORT || 3000;
const MAX_FILE_MB = 25;
const MAX_STUDENTS = 200; // 한 학급에 남길 수 있는 학생 기록
// defParamCharset: busboy가 한글 파일명을 latin-1로 잘못 해석하지 않도록 UTF-8 지정
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_MB * 1024 * 1024 }, defParamCharset: 'utf8' });

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
// three.js 로컬 서빙 (학교망에서 CDN 의존 없이 3D 월드 구동)
app.use('/vendor/three', express.static(path.join(__dirname, '..', 'node_modules', 'three', 'build')));

// 배포 환경(Render 등) 헬스체크용
app.get('/healthz', (req, res) => res.json({ ok: true }));

// ---------- 공통 헬퍼 ----------

// extra: 응답에 함께 실을 값 (errors, needsReview 등)
function httpError(status, message, extra) {
  const err = new Error(message);
  err.status = status;
  err.extra = extra;
  return err;
}
// bq-core가 돌려준 {error}를 HTTP 오류로 바꾼다
function unwrap(result) {
  if (result.error) throw httpError(result.error.status, result.error.message);
  return result;
}
const errorText = (errors) => errors.slice(0, 3).map((e) => e.message).join(' · ') + (errors.length > 3 ? ` 외 ${errors.length - 3}곳` : '');

function requireTeacher(req) {
  const cls = getClass(req.params.id);
  if (!cls) throw httpError(404, '학급을 찾을 수 없습니다.');
  const key = req.headers['x-teacher-key'];
  if (!key || key !== cls.teacherKey) throw httpError(403, '교사 인증에 실패했습니다.');
  return cls;
}
function requireQuiz(cls, qid) {
  if (!has(cls.quizzes, qid)) throw httpError(404, '퀴즈를 찾을 수 없습니다.');
  return cls.quizzes[qid];
}
function requireStudent({ classId, studentId, secret }, authStatus = 403) {
  const cls = getClass(classId);
  if (!cls) throw httpError(404, '학급을 찾을 수 없습니다.');
  if (!has(cls.students, studentId)) throw httpError(404, '학생 정보를 찾을 수 없습니다. 다시 접속해 주세요.');
  const student = cls.students[studentId];
  if (student.secret && secret !== student.secret) throw httpError(authStatus, '학생 인증에 실패했습니다. 다시 접속해 주세요.');
  return { cls, student };
}

const roomClass = (cls) => `c:${cls.id}`;
const roomTeacher = (cls) => `t:${cls.id}`;
const roomStudent = (classId, studentId) => `s:${classId}:${studentId}`;
const leaderboard = (cls) => BQCore.leaderboardFrom(Object.values(cls.students));

function broadcastLeaderboard(cls) {
  const t = lbTimers.get(cls.id);
  if (t) { clearTimeout(t); lbTimers.delete(cls.id); }
  syncLevels(cls); // 점수가 바뀌는 길은 모두 여기를 지난다
  io.to(roomClass(cls)).emit('leaderboard:update', leaderboard(cls));
}
// 사냥 점수는 자주 바뀌므로 2초에 한 번만 모아 보낸다
const lbTimers = new Map();
function broadcastLeaderboardSoon(cls) {
  if (lbTimers.has(cls.id)) return;
  lbTimers.set(cls.id, setTimeout(() => { lbTimers.delete(cls.id); broadcastLeaderboard(cls); }, 2000));
}

const activeQuizOf = (cls) => (has(cls.quizzes, cls.activeQuizId) && cls.quizzes[cls.activeQuizId].status === 'live' ? cls.quizzes[cls.activeQuizId] : null);
const submissionsOf = (cls, quizId) => (has(cls.submissions, quizId) ? cls.submissions[quizId] : {});
const submissionOf = (cls, quizId, studentId) => { const subs = submissionsOf(cls, quizId); return has(subs, studentId) ? subs[studentId] : null; };
const hasWork = (sub) => Boolean(sub) && (Object.keys(sub.answers).length > 0 || Object.keys(sub.pending).length > 0);

// 복습 보상 횟수 제한용 날짜 — 서버가 외국에 있어도 한국 날짜로 센다
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' });
const todayStr = () => dayFormat.format(new Date());

// 다른 사람에게 보여도 되는 학생 정보 (secret 제외, 모자/펫은 최상위로)
function publicStudent(s) {
  const { id, name, avatar, points, battlePoints, correct, answered, repaired, streak, bestStreak, defense, practiceCount, online, joinedAt } = s;
  return { id, name, avatar, points, battlePoints, correct, answered, repaired, streak, bestStreak, defense, practiceCount, online: Boolean(online), joinedAt, hat: s.inventory.hat, pet: s.inventory.pet };
}
// 본인에게만 주는 정보
const ownStudent = (s) => ({ ...publicStudent(s), secret: s.secret, inventory: s.inventory });

// join과 student/state가 함께 쓰는 학생 화면 상태
function studentState(cls, student) {
  const active = activeQuizOf(cls);
  const sub = active ? submissionOf(cls, active.id, student.id) : null;
  // 진행 중인 퀴즈가 없으면 가장 최근에 끝난 퀴즈로 복습할 수 있게 한다
  const review = active ? null : Object.values(cls.quizzes)
    .filter((q) => { const s = submissionOf(cls, q.id, student.id); return q.status === 'closed' && s && Object.keys(s.answers).length > 0; })
    .sort((a, b) => (b.closedAt || b.launchedAt || 0) - (a.closedAt || a.launchedAt || 0))[0] || null;
  return {
    classId: cls.id,
    className: cls.name,
    teacherName: cls.teacherName,
    mapKey: cls.mapKey,
    settings: { showRanking: cls.settings.showRanking },
    student: ownStudent(student),
    inventory: student.inventory,
    activeQuiz: BQCore.publicQuiz(active),
    myAnswers: BQCore.answersPayload(active, sub),
    pending: BQCore.pendingPayload(active, sub),
    reviewQuiz: BQCore.publicQuiz(review),
    reviewAnswers: review ? BQCore.answersPayload(review, submissionOf(cls, review.id, student.id)) : {},
    leaderboard: leaderboard(cls),
  };
}

// ---------- 교사(관리자) API ----------

// 학급 만들기는 누구나 할 수 있으므로 한 주소에서 한 시간에 만들 수 있는 수를 막아 둔다 (메모리에만 센다)
const CLASSES_PER_HOUR = 100; // 연수처럼 한 학교 공유기에서 여러 선생님이 만드는 경우를 남겨 둔다
const madeClasses = { hour: 0, counts: new Map() };
function countClass(req) {
  const hour = Math.floor(Date.now() / 3600000);
  if (madeClasses.hour !== hour) { madeClasses.hour = hour; madeClasses.counts.clear(); }
  // 배포 환경에서는 앞단(프록시)이 진짜 주소를 x-forwarded-for의 첫 칸에 적어 준다
  const address = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim().slice(0, 60) || req.socket.remoteAddress || '';
  const n = (madeClasses.counts.get(address) || 0) + 1;
  if (n > CLASSES_PER_HOUR) throw httpError(429, '학급을 너무 많이 만들었어요. 한 시간 뒤에 다시 해 주세요.');
  madeClasses.counts.set(address, n);
}

app.post('/api/teacher/classes', (req, res) => {
  const { className, teacherName, mapKey } = req.body || {};
  if (!className || !String(className).trim()) throw httpError(400, '학급 이름을 입력해 주세요.');
  countClass(req);
  const id = randomId('cls');
  const cls = {
    id,
    code: newClassCode(),
    name: String(className).trim().slice(0, 40),
    teacherName: String(teacherName || '선생님').trim().slice(0, 30),
    teacherKey: randomId('tk'),
    // 맵(테마)은 목록에 있는 키만 허용 — 없거나 잘못되면 기본 'classic'
    mapKey: BQCore.MAP_KEYS.includes(mapKey) ? mapKey : 'classic',
    settings: { showRanking: false },
    createdAt: Date.now(),
    students: {},
    quizzes: {},
    activeQuizId: null,
    submissions: {},
  };
  db.classes[id] = cls;
  save();
  res.json({ classId: id, code: cls.code, name: cls.name, teacherName: cls.teacherName, teacherKey: cls.teacherKey, mapKey: cls.mapKey, settings: cls.settings });
});

app.get('/api/teacher/classes/:id', (req, res) => {
  const cls = requireTeacher(req);
  res.json({
    id: cls.id, code: cls.code, name: cls.name, teacherName: cls.teacherName,
    mapKey: cls.mapKey,
    settings: cls.settings,
    activeQuizId: cls.activeQuizId,
    students: Object.values(cls.students).map(publicStudent),
    quizzes: Object.values(cls.quizzes).sort((a, b) => b.createdAt - a.createdAt),
    leaderboard: leaderboard(cls),
    aiReady: AI_READY(),
  });
});

// 맵(테마) 변경 — 지형 변경분을 초기화하고 접속 중인 학급 전체에 알린다
app.put('/api/teacher/classes/:id/map', (req, res) => {
  const cls = requireTeacher(req);
  const { mapKey } = req.body || {};
  if (!BQCore.MAP_KEYS.includes(mapKey)) throw httpError(400, '맵 종류가 올바르지 않습니다.');
  cls.mapKey = mapKey;
  // 이전 맵 기준의 블록 변경분은 새 맵과 맞지 않으므로 초기화
  const world = worlds.get(cls.id);
  if (world) {
    world.diffs = {};
    world.diffCount = 0;
  }
  save();
  io.to(roomClass(cls)).emit('world:map', { mapKey });
  res.json({ mapKey });
});

// 학급 설정 — 순위 보이기(기본 꺼짐)
app.put('/api/teacher/classes/:id/settings', (req, res) => {
  const cls = requireTeacher(req);
  const { showRanking } = req.body || {};
  if (typeof showRanking !== 'boolean') throw httpError(400, '설정 값이 올바르지 않습니다.');
  cls.settings.showRanking = showRanking;
  save();
  io.to(roomClass(cls)).emit('class:settings', { settings: cls.settings });
  res.json({ settings: cls.settings });
});

// 자료 업로드/URL/붙여넣기 → 텍스트 추출
app.post('/api/teacher/classes/:id/material', upload.single('file'), async (req, res) => {
  requireTeacher(req);
  let result;
  if (req.file) {
    result = await extractFromFile(req.file.buffer, req.file.originalname);
  } else if (req.body && req.body.url) {
    result = await extractFromUrl(req.body.url);
  } else if (req.body && req.body.text) {
    result = extractFromText(req.body.text, req.body.title);
  } else {
    throw httpError(400, '파일, URL 또는 텍스트 중 하나를 보내 주세요.');
  }
  res.json({
    title: result.title,
    kind: result.kind,
    chars: result.text.length,
    preview: result.text.slice(0, 600),
    sourceText: result.text,
  });
});

// 퀴즈 만들기: {quiz}면 선생님이 쓴 퀴즈(빈 초안 가능), 아니면 자료 텍스트로 자동 생성
app.post('/api/teacher/classes/:id/quizzes', async (req, res) => {
  const cls = requireTeacher(req);
  const { quiz: written, sourceText, sourceTitle, sourceKind, numQuestions } = req.body || {};
  let made;
  if (written && typeof written === 'object') {
    const v = BQCore.validateQuiz(written);
    made = { quiz: v.quiz, engine: 'teacher', source: 'teacher', reviewedAt: v.ok ? Date.now() : null };
  } else {
    if (!sourceText || String(sourceText).trim().length < 30) {
      throw httpError(400, '퀴즈를 만들 자료 글이 필요해요. 30자 이상 넣어 주세요.');
    }
    made = await generateQuiz({ sourceText: String(sourceText), title: String(sourceTitle || '').slice(0, 80), numQuestions });
    made.reviewedAt = null; // 선생님이 저장(검토)해야 시작할 수 있다
  }
  const record = {
    id: randomId('qz'),
    ...made.quiz,
    status: 'draft',
    engine: made.engine,
    source: made.source,
    reviewedAt: made.reviewedAt,
    sourceTitle: String(sourceTitle || '').slice(0, 80),
    sourceKind: String(sourceKind || (written ? 'teacher' : 'text')).slice(0, 20),
    createdAt: Date.now(),
    launchedAt: null,
    closedAt: null,
    round: 1,
  };
  cls.quizzes[record.id] = record;
  save();
  const out = { quiz: record, engine: record.engine };
  for (const k of ['requested', 'made', 'fallbackReason']) if (made[k] !== undefined) out[k] = made[k];
  res.json(out);
});

// 퀴즈 편집 — 검사를 모두 통과한 뒤에만 바꾼다. 저장하면 검토한 것으로 본다.
app.put('/api/teacher/classes/:id/quizzes/:qid', (req, res) => {
  const cls = requireTeacher(req);
  const quiz = requireQuiz(cls, req.params.qid);
  const body = req.body || {};
  const pick = (k) => (body[k] === undefined ? quiz[k] : body[k]);
  const v = BQCore.validateQuiz({
    title: pick('title'), summary: quiz.summary, objectives: pick('objectives'), questions: pick('questions'), timeLimitSec: pick('timeLimitSec'),
  });
  if (!v.ok) throw httpError(400, errorText(v.errors), { errors: v.errors });
  const subs = submissionsOf(cls, quiz.id);
  const started = Object.values(subs).some(hasWork);
  const problem = BQCore.editProblem(quiz, v.quiz, started);
  if (problem) throw httpError(409, problem);
  Object.assign(quiz, v.quiz, { reviewedAt: Date.now() });
  const regraded = started ? BQCore.regrade(quiz, subs, cls.students) : 0;
  save();
  // 아직 시작하지 않은 초안의 내용은 학생에게 보내지 않는다
  if (quiz.status !== 'draft') io.to(roomClass(cls)).emit('quiz:updated', { quiz: BQCore.publicQuiz(quiz) });
  broadcastLeaderboard(cls);
  res.json({ quiz, regraded });
});

app.delete('/api/teacher/classes/:id/quizzes/:qid', (req, res) => {
  const cls = requireTeacher(req);
  const quiz = requireQuiz(cls, req.params.qid);
  const wasLive = quiz.status === 'live';
  if (cls.activeQuizId === quiz.id) cls.activeQuizId = null;
  delete cls.quizzes[quiz.id];
  delete cls.submissions[quiz.id];
  save();
  if (wasLive) io.to(roomClass(cls)).emit('quiz:closed', { quizId: quiz.id });
  res.json({ ok: true });
});

const roundTitle = (title, round) => {
  const tail = ` (${round}회차)`;
  return String(title).replace(/\s*\(\d+회차\)$/, '').slice(0, 80 - tail.length) + tail;
};
function closeQuiz(cls, quiz) {
  if (quiz.status !== 'live') return;
  // 다시 고르던 문항은 여기서 정리한다 — 학생이 정답을 보고 복습할 수 있다
  for (const [sid, sub] of Object.entries(submissionsOf(cls, quiz.id))) BQCore.settlePending(quiz, sub, has(cls.students, sid) ? cls.students[sid] : null);
  quiz.status = 'closed';
  quiz.closedAt = Date.now();
}

// 퀴즈 시작 → 학생들에게 실시간 알림. fresh면 새 회차로 복제해 처음부터 다시 푼다.
app.post('/api/teacher/classes/:id/quizzes/:qid/launch', (req, res) => {
  const cls = requireTeacher(req);
  let quiz = requireQuiz(cls, req.params.qid);
  const v = BQCore.validateQuiz(quiz);
  if (!v.ok) throw httpError(400, errorText(v.errors), { errors: v.errors });
  if (BQCore.needsReview(quiz)) throw httpError(409, '아직 확인하지 않은 문제예요. 문제를 읽어 보고 저장한 뒤 시작해 주세요.', { needsReview: true });
  if ((req.body || {}).fresh === true) {
    const originId = quiz.originId || quiz.id;
    const rounds = Object.values(cls.quizzes).filter((q) => q.id === originId || q.originId === originId).map((q) => q.round || 1);
    const round = Math.max(...rounds, 1) + 1;
    quiz = { ...structuredClone(quiz), id: randomId('qz'), originId, round, title: roundTitle(quiz.title, round), status: 'draft', createdAt: Date.now(), launchedAt: null, closedAt: null };
    cls.quizzes[quiz.id] = quiz;
  }
  if (cls.activeQuizId !== quiz.id && has(cls.quizzes, cls.activeQuizId)) closeQuiz(cls, cls.quizzes[cls.activeQuizId]);
  // 이미 진행 중인 퀴즈를 또 시작하면 launchId가 그대로라 학생 화면은 아무 일도 하지 않는다
  if (quiz.status !== 'live') {
    quiz.status = 'live';
    quiz.launchedAt = Date.now();
    quiz.closedAt = null;
  }
  cls.activeQuizId = quiz.id;
  save();
  io.to(roomClass(cls)).emit('quiz:launched', { quiz: BQCore.publicQuiz(quiz), launchId: `${quiz.id}:${quiz.launchedAt}` });
  res.json({ quiz });
});

app.post('/api/teacher/classes/:id/quizzes/:qid/close', (req, res) => {
  const cls = requireTeacher(req);
  const quiz = requireQuiz(cls, req.params.qid);
  const wasLive = quiz.status === 'live';
  closeQuiz(cls, quiz);
  if (cls.activeQuizId === quiz.id) cls.activeQuizId = null;
  save();
  if (wasLive) io.to(roomClass(cls)).emit('quiz:closed', { quizId: quiz.id });
  res.json({ quiz });
});

// 학생 닉네임 고치기 / 내보내기
app.put('/api/teacher/classes/:id/students/:sid', (req, res) => {
  const cls = requireTeacher(req);
  if (!has(cls.students, req.params.sid)) throw httpError(404, '학생을 찾을 수 없습니다.');
  const student = cls.students[req.params.sid];
  const name = BQCore.cleanName((req.body || {}).name);
  if (!name) throw httpError(400, '닉네임을 입력해 주세요.');
  if (sameName(cls, name, student.id)) throw httpError(409, '이미 다른 학생이 쓰는 닉네임이에요.');
  // 태블릿이 꺼져 있던 학생은 옛 이름으로 들어온다 — 그때도 같은 기록을 찾게 옛 이름을 남긴다
  if (student.name !== name) student.oldNames = [student.name, ...(student.oldNames || []).filter((n) => n !== student.name && n !== name)].slice(0, 5);
  student.name = name;
  save();
  io.to(roomStudent(cls.id, student.id)).emit('student:renamed', { name });
  renameInWorld(cls.id, student);
  broadcastLeaderboard(cls);
  res.json({ student: publicStudent(student) });
});

app.delete('/api/teacher/classes/:id/students/:sid', (req, res) => {
  const cls = requireTeacher(req);
  const sid = req.params.sid;
  if (!has(cls.students, sid)) throw httpError(404, '학생을 찾을 수 없습니다.');
  delete cls.students[sid];
  for (const subs of Object.values(cls.submissions)) delete subs[sid];
  save();
  kickSockets(cls.id, sid);
  broadcastLeaderboard(cls);
  res.json({ ok: true });
});

// 실시간 풀이 현황 (학생 × 문항 매트릭스)
app.get('/api/teacher/classes/:id/live', (req, res) => {
  const cls = requireTeacher(req);
  const quizId = req.query.quizId || cls.activeQuizId;
  const quiz = has(cls.quizzes, quizId) ? cls.quizzes[quizId] : null;
  res.json(BQCore.liveView(quiz, Object.values(cls.students), quiz ? submissionsOf(cls, quiz.id) : {}));
});

// 학급 인사이트 (시각화용 집계)
app.get('/api/teacher/classes/:id/insights', (req, res) => {
  const cls = requireTeacher(req);
  const quizzes = Object.values(cls.quizzes);
  const quizId = req.query.quizId
    || cls.activeQuizId
    || quizzes.filter((q) => q.status === 'closed').sort((a, b) => (b.launchedAt || 0) - (a.launchedAt || 0))[0]?.id;
  const quiz = has(cls.quizzes, quizId) ? cls.quizzes[quizId] : null;
  res.json(BQCore.insightsView(quiz, Object.values(cls.students), quiz ? submissionsOf(cls, quiz.id) : {}, quizzes));
});

// ---------- 학생 API ----------

const sameName = (cls, name, exceptId) => Object.values(cls.students).find((s) => s.name === name && s.id !== exceptId) || null;

// 방금 입장했지만 아직 소켓이 붙지 않은 학생 (studentId → 시각). 거의 같이 들어온 같은 닉네임이 한 기록을 나눠 쓰지 않게 한다.
const JOIN_GUARD_MS = 30000;
const joinedAt = new Map();
const justJoined = (id) => Date.now() - (joinedAt.get(id) || 0) < JOIN_GUARD_MS;
function markJoined(id) {
  if (joinedAt.size > 2000) for (const k of joinedAt.keys()) if (!justJoined(k)) joinedAt.delete(k);
  joinedAt.set(id, Date.now());
}

// 누구의 기록으로 들어오는지 정한다. 새 학생이면 null.
function findJoining(cls, { name, studentId, secret, rename, other }) {
  // 이 태블릿에 저장된 기록 (studentId와 secret이 모두 맞을 때만 믿는다)
  const mine = has(cls.students, studentId) && cls.students[studentId].secret === secret ? cls.students[studentId] : null;
  if (mine && (mine.name === name || rename === true)) {
    if (sameName(cls, name, mine.id)) throw httpError(409, '이미 다른 친구가 쓰는 닉네임이에요. 다른 닉네임을 적어 주세요.');
    return mine;
  }
  const byName = sameName(cls, name, null);
  if (!byName) return mine && other !== true && (mine.oldNames || []).includes(name) ? mine : null; // 교사가 이름을 고친 것을 아직 모르는 태블릿
  if (byName.online || justJoined(byName.id)) throw httpError(409, '이미 접속 중인 닉네임이에요. 다른 닉네임을 적어 주세요.');
  // 태블릿을 바꾼 학생은 닉네임만으로 이어서 할 수 있다.
  // 하지만 이 태블릿이 다른 학생 것이거나 본인이 아니라고 했다면 남의 기록을 주지 않는다.
  if (mine || other === true) throw httpError(409, '이미 있는 닉네임이에요. 이름 뒤에 숫자를 붙이는 것처럼 다른 닉네임을 적어 주세요.');
  return byName;
}

app.post('/api/join', (req, res) => {
  const body = req.body || {};
  const cls = findClassByCode(body.code);
  if (!cls) throw httpError(404, '해당 코드의 학급이 없습니다. 코드를 다시 확인해 주세요.');
  const name = BQCore.cleanName(body.name);
  if (!name) throw httpError(400, '닉네임을 입력해 주세요.');
  let student = findJoining(cls, { ...body, name });
  if (!student) {
    if (Object.keys(cls.students).length >= MAX_STUDENTS) throw httpError(409, '학급에 등록된 학생이 너무 많아요. 선생님께 말씀드려 주세요.');
    student = BQCore.newStudent({ id: randomId('st'), secret: randomId('sec'), name, avatar: body.avatar });
    cls.students[student.id] = student;
    io.to(roomTeacher(cls)).emit('student:joined', { student: publicStudent(student) });
  } else {
    if (!student.secret) student.secret = randomId('sec'); // 기존 데이터 마이그레이션
    const old = student.oldNames || [];
    if (body.rename === true || !old.includes(name)) { // 교사가 고친 이름은 옛 이름으로 들어와도 그대로 둔다
      student.name = name;
      if (old.includes(name)) student.oldNames = old.filter((n) => n !== name);
    }
    if (body.avatar) student.avatar = BQCore.avatarKey(body.avatar);
  }
  markJoined(student.id);
  save();
  broadcastLeaderboard(cls);
  res.json(studentState(cls, student));
});

app.get('/api/student/state', (req, res) => {
  const { cls, student } = requireStudent(req.query, 404);
  res.json(studentState(cls, student));
});

// 교사 화면에 풀이 진행을 알린다 (done:false = 힌트를 보고 다시 도전 중)
function emitProgress(cls, quiz, student, sub, qi, extra) {
  io.to(roomTeacher(cls)).emit('progress:update', {
    quizId: quiz.id, studentId: student.id, name: student.name, avatar: student.avatar, questionIndex: qi,
    score: sub.score, answeredCount: Object.keys(sub.answers).length, completed: Boolean(sub.completedAt), ...extra,
  });
}

// 답안 제출 → 채점 (첫 오답이면 힌트를 주고 한 번 더)
app.post('/api/answer', (req, res) => {
  const { quizId, questionIndex, choiceIndex, timeMs } = req.body || {};
  const { cls, student } = requireStudent(req.body || {});
  const quiz = has(cls.quizzes, quizId) ? cls.quizzes[quizId] : null;
  if (!quiz || quiz.status !== 'live') throw httpError(409, '이미 끝난 퀴즈예요.');
  const stored = submissionOf(cls, quiz.id, student.id);
  const sub = stored || BQCore.newSubmission();
  const { response, done } = unwrap(BQCore.applyAnswer({ quiz, sub, student, questionIndex, choiceIndex, timeMs }));
  if (!stored) {
    if (!has(cls.submissions, quiz.id)) cls.submissions[quiz.id] = {};
    cls.submissions[quiz.id][student.id] = sub;
  }
  save();
  emitProgress(cls, quiz, student, sub, Number(questionIndex), { done, correct: response.correct, tries: response.tries, points: response.points, timeMs: Number(timeMs) || 0 });
  if (done) broadcastLeaderboard(cls);
  res.json(response);
});

// 좀비(1~5)·보스(6) 처치 — 사냥 점수에만 더한다 (배움 포인트와 별개)
app.post('/api/kill', (req, res) => {
  const { cls, student } = requireStudent(req.body || {});
  const { response } = unwrap(BQCore.applyKill({ student, level: (req.body || {}).level }));
  if (response.points) {
    save();
    broadcastLeaderboardSoon(cls);
  }
  res.json(response);
});

// 복습 풀이 — 진행 중이거나 끝난 퀴즈에서 이미 푼 문항만. 틀린 문항을 고치면 한 번만 포인트를 준다.
app.post('/api/practice-answer', (req, res) => {
  const { quizId, questionIndex, choiceIndex } = req.body || {};
  const { cls, student } = requireStudent(req.body || {});
  const quiz = requireQuiz(cls, quizId);
  const sub = submissionOf(cls, quiz.id, student.id);
  const { response } = unwrap(BQCore.applyPractice({ quiz, sub, student, questionIndex, choiceIndex, day: todayStr() }));
  save();
  if (response.repaired) {
    emitProgress(cls, quiz, student, sub, Number(questionIndex), { done: true, correct: true, repaired: true, points: response.points, timeMs: 0 });
    broadcastLeaderboard(cls);
  }
  res.json(response);
});

app.get('/api/leaderboard', (req, res) => {
  const cls = getClass(req.query.classId);
  if (!cls) throw httpError(404, '학급을 찾을 수 없습니다.');
  res.json(leaderboard(cls));
});

// 접속용 QR 코드 (PNG)
app.get('/api/qr', async (req, res) => {
  const text = String(req.query.text || '').slice(0, 500);
  if (!text) throw httpError(400, 'text 파라미터가 필요합니다.');
  const png = await QRCode.toBuffer(text, { width: 480, margin: 2, errorCorrectionLevel: 'M' });
  res.type('png').send(png);
});

app.use('/api', () => { throw httpError(404, '없는 주소입니다.'); });

// ---------- 에러 핸들러 ----------

// 라이브러리가 낸 영어 오류를 선생님·학생이 읽을 수 있는 말로 바꾼다
function errorMessage(err, status) {
  if (err.code === 'LIMIT_FILE_SIZE') return `${MAX_FILE_MB}MB 이하 파일만 올릴 수 있어요. 나누어 올리거나 필요한 글만 붙여넣어 주세요.`;
  if (err.type === 'entity.too.large') return '보낸 내용이 너무 길어요. 나누어 보내 주세요.';
  if (/[가-힣]/.test(err.message || '')) return err.message;
  return status >= 500 ? '서버에 문제가 생겼어요. 잠시 후 다시 해 주세요.' : '요청이 올바르지 않습니다.';
}
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : err instanceof multer.MulterError ? 400 : err.status || 500;
  if (status >= 500) console.error('[server]', err);
  return res.status(status).json({ error: errorMessage(err, status), ...err.extra });
});

// ---------- Socket.IO 실시간 ----------

// 3D 월드 상태(블록 변경분)는 학급별 메모리로만 유지한다 — 서버 재시작 시 지형 리셋.
const worlds = new Map(); // classId → { diffs, diffCount, players: Map<studentId, {id,name,avatar,hat,pet,lv,x?,y?,z?}> }
const MAX_WORLD_DIFFS = Number(process.env.MAX_WORLD_DIFFS) || 40000; // 늦게 온 학생에게 전해 줄 변경 칸의 한도
// 장식 블록 — 복습 보상으로 얻고, 설치하면 학생 재고에서 차감된다
const DECOR_SET = new Set(BQCore.DECOR_TYPES);
const PLACEABLE_TYPES = new Set(['plank', 'brick', 'wood', 'leaf', 'crate', ...BQCore.DECOR_TYPES]);
const COSMETIC_SET = new Set(BQCore.COSMETIC_POOL); // 'hat:키' / 'pet:키'
const WORLD_R = 72; // 클라이언트 엔진과 동일한 아레나 반경

// 학생별 동시 접속 소켓 수 (탭 2개/재접속 겹침에서 유령 퇴장 방지) — 전체/월드 모드 별도 집계
const sockCounts = new Map(); // `${classId}:${studentId}` → { t: 전체, w: 월드 }

function getWorld(classId) {
  if (!worlds.has(classId)) worlds.set(classId, { diffs: {}, diffCount: 0, players: new Map() });
  return worlds.get(classId);
}

function validKey(key) {
  return typeof key === 'string' && key.length <= 20 && /^-?\d+,-?\d+,-?\d+$/.test(key);
}

// 기반암(세계 바닥)/외곽 벽은 어떤 경로로도 파괴 불가 (조작된 클라이언트 방어)
// 지표(y=0)와 그 아래 흙·암반층(y=-1..-5)은 캘 수 있다 — 클라이언트 엔진의 WORLD_Y_MIN(-6)과 같은 값
const WORLD_Y_MIN = -6;
function isProtectedCell(key) {
  const [x, y, z] = key.split(',').map(Number);
  if (y <= WORLD_Y_MIN) return true;
  if (y <= 2 && (Math.abs(x) >= WORLD_R || Math.abs(z) >= WORLD_R)) return true;
  return false;
}

function setDiff(world, key, value) {
  if (!(key in world.diffs)) {
    if (world.diffCount >= MAX_WORLD_DIFFS) return false;
    world.diffCount += 1;
  }
  world.diffs[key] = value;
  return true;
}

// 초당 이벤트 상한 (플러딩 방어) — 초과분은 조용히 버린다
// (총 발사는 보내는 쪽이 초당 4번까지만 보낸다 — 시계가 어긋나도 버려지지 않게 상한은 조금 높다)
const RATE_LIMITS = { 'p:move': 20, 'p:shoot': 6, 'w:break': 15, 'w:place': 15, 'w:bomb': 12, 'p:style': 2, 'p:emote': 2, join: 5 };
function allowRate(socket, evt) {
  const now = Math.floor(Date.now() / 1000);
  let rl = socket.data && socket.data.rl;
  if (!rl || rl.sec !== now) {
    rl = { sec: now, counts: {} };
    socket.data = socket.data || {};
    socket.data.rl = rl;
  }
  rl.counts[evt] = (rl.counts[evt] || 0) + 1;
  return rl.counts[evt] <= (RATE_LIMITS[evt] || 10);
}

// 핸들러에서 예외가 나도 서버가 죽지 않도록 감싼다
function safeOn(socket, evt, handler) {
  socket.on(evt, (payload) => {
    try {
      if (!allowRate(socket, evt)) return;
      handler(payload && typeof payload === 'object' ? payload : {});
    } catch (err) {
      console.error(`[socket:${evt}]`, err.message);
    }
  });
}

const studentOf = (classId, studentId) => {
  const cls = getClass(classId);
  return cls && has(cls.students, studentId) ? cls.students[studentId] : null;
};
function playerOf(student, before) {
  const { x, y, z } = before || {};
  const pos = x === undefined ? {} : { x, y, z };
  return { id: student.id, name: student.name, avatar: student.avatar, hat: student.inventory.hat, pet: student.inventory.pet, lv: levelOf(student), ...pos };
}
const levelOf = (student) => BQCore.levelOf(student.points, student.battlePoints);
// 레벨이 바뀐 학생만 월드의 친구들에게 알린다 (저장된 점수로 서버가 계산한다 — 학생이 보낸 값은 쓰지 않는다)
function syncLevels(cls) {
  const w = worlds.get(cls.id);
  if (!w) return;
  for (const player of w.players.values()) {
    const student = studentOf(cls.id, player.id);
    const lv = student ? levelOf(student) : player.lv;
    if (lv === player.lv) continue;
    player.lv = lv;
    io.to(`w:${cls.id}`).except(roomStudent(cls.id, player.id)).emit('p:level', { id: player.id, lv });
  }
}

// 소켓 하나가 학급에서 나갈 때의 정리 (연결 끊김·내보내기·다시 참가 공용)
function leaveStudent(socket) {
  const { classId, role, studentId, world } = socket.data || {};
  if (role !== 'student' || !classId) return;
  socket.data = { ...socket.data, role: null, studentId: null, world: false };
  for (const room of [`c:${classId}`, `w:${classId}`, roomStudent(classId, studentId)]) socket.leave(room);
  const countKey = `${classId}:${studentId}`;
  const counts = sockCounts.get(countKey) || { t: 1, w: world ? 1 : 0 };
  counts.t = Math.max(0, counts.t - 1);
  if (world) counts.w = Math.max(0, counts.w - 1);

  // 마지막 "월드" 소켓이 끊기면 다른 플레이어 화면에서 아바타 제거
  if (world && counts.w === 0) {
    const w = worlds.get(classId);
    if (w) w.players.delete(studentId);
    io.to(`w:${classId}`).emit('p:leave', { id: studentId });
  }
  if (counts.t > 0) {
    sockCounts.set(countKey, counts);
    return;
  }
  // 마지막 소켓이 끊기면 오프라인 처리
  sockCounts.delete(countKey);
  const student = studentOf(classId, studentId);
  if (!student) return;
  student.online = false;
  io.to(`t:${classId}`).emit('student:presence', { studentId, online: false });
  save();
}

// 내보낸 학생의 화면에 알리고 학급 방에서 뺀다
function kickSockets(classId, studentId) {
  for (const socket of io.of('/').sockets.values()) {
    const d = socket.data || {};
    if (d.role !== 'student' || d.classId !== classId || d.studentId !== studentId) continue;
    socket.emit('student:kicked', {});
    leaveStudent(socket);
  }
}

// 닉네임이 바뀌면 친구들 화면의 이름표도 바꾼다 (나갔다 들어온 것으로 다시 그린다)
function renameInWorld(classId, student) {
  const w = worlds.get(classId);
  if (!w || !w.players.has(student.id)) return;
  const player = playerOf(student, w.players.get(student.id));
  w.players.set(student.id, player);
  const others = io.to(`w:${classId}`).except(roomStudent(classId, student.id));
  others.emit('p:leave', { id: student.id });
  others.emit('p:join', player);
}

io.on('connection', (socket) => {
  safeOn(socket, 'join', ({ classId, role, studentId, teacherKey, secret, mode }) => {
    const cls = getClass(classId);
    if (!cls) return;
    if (role === 'teacher') {
      if (teacherKey !== cls.teacherKey) return; // 검증 실패 시 어떤 룸에도 넣지 않는다
      socket.join(`c:${classId}`);
      socket.join(`t:${classId}`);
      socket.data = { ...socket.data, classId, role: 'teacher' };
      return;
    }
    if (role !== 'student') return;
    if (!has(cls.students, studentId)) return;
    const student = cls.students[studentId];
    if (student.secret && secret !== student.secret) return;

    leaveStudent(socket); // 같은 소켓이 두 번 참가해도 접속 수가 부풀지 않게 한다
    socket.join(`c:${classId}`);
    socket.join(roomStudent(classId, studentId));
    const isWorld = mode === 'world';
    socket.data = { ...socket.data, classId, role: 'student', studentId, world: isWorld };
    const countKey = `${classId}:${studentId}`;
    const counts = sockCounts.get(countKey) || { t: 0, w: 0 };
    counts.t += 1;
    if (isWorld) counts.w += 1;
    sockCounts.set(countKey, counts);
    joinedAt.delete(student.id); // 이제 online으로 안다
    if (!student.online) {
      student.online = true;
      save();
    }
    io.to(`t:${classId}`).emit('student:presence', { studentId, online: true });

    // 3D 월드 페이지만 월드 룸/플레이어 목록에 참여한다 (클래식 페이지의 유령 아바타 방지)
    if (isWorld) {
      socket.join(`w:${classId}`);
      const world = getWorld(classId);
      syncLevels(cls); // 아래에서 내 기록을 새로 쓰기 전에, 알리지 않은 레벨이 있으면 먼저 알린다
      const before = world.players.get(studentId);
      const player = playerOf(student, before);
      world.players.set(studentId, player);
      socket.emit('world:state', {
        diffs: world.diffs,
        players: [...world.players.values()].filter((p) => p.id !== studentId),
      });
      if (!before) socket.to(`w:${classId}`).emit('p:join', player);
    }
  });

  // 플레이어 이동 (volatile — 손실 허용, 10Hz 스로틀은 클라이언트 담당)
  safeOn(socket, 'p:move', (pos) => {
    const { classId, role, studentId, world } = socket.data || {};
    if (role !== 'student' || !world) return;
    const at = { x: Number(pos.x) || 0, y: Number(pos.y) || 0, z: Number(pos.z) || 0 };
    // 마지막 자리를 기억해 늦게 들어온 친구도 가만히 서 있는 친구를 제자리에서 본다
    const player = getWorld(classId).players.get(studentId);
    if (player) Object.assign(player, at);
    socket.volatile.to(`w:${classId}`).emit('p:move', {
      id: studentId, ...at,
      yaw: Number(pos.yaw) || 0, anim: pos.anim === 'walk' ? 'walk' : 'idle',
    });
  });

  // 블록 파괴/설치/폭탄 — 변경분을 저장해 늦게 입장한 학생도 같은 지형을 본다
  safeOn(socket, 'w:break', ({ key }) => {
    const { classId, role, studentId, world } = socket.data || {};
    if (role !== 'student' || !world || !validKey(key) || isProtectedCell(key)) return;
    setDiff(getWorld(classId), key, { removed: true }); // 기록이 가득 차도 지금 함께 있는 친구에게는 알린다 — 서로 다른 땅을 보지 않게
    socket.to(`w:${classId}`).emit('w:break', { key, by: studentId });
  });

  safeOn(socket, 'w:place', ({ key, type }) => {
    const { classId, role, studentId, world } = socket.data || {};
    if (role !== 'student' || !world || !validKey(key) || !PLACEABLE_TYPES.has(type)) return;
    // 장식 블록은 복습 보상으로 얻은 재고에서 차감 — 재고가 없으면 거부 (plank 등 기본 블록은 무제한)
    const isDecor = DECOR_SET.has(type);
    let inv = null;
    if (isDecor) {
      inv = studentOf(classId, studentId)?.inventory;
      if (!inv || !(inv.decors[type] > 0)) {
        socket.emit('w:reject', { key });
        return;
      }
    }
    if (!setDiff(getWorld(classId), key, { type })) {
      socket.emit('w:reject', { key }); // 설치 한도 초과 — 클라이언트가 로컬 블록을 되돌린다
      return;
    }
    if (isDecor) {
      inv.decors[type] -= 1; // 설치가 확정된 뒤에만 차감한다
      save();
    }
    socket.to(`w:${classId}`).emit('w:place', { key, type, by: studentId });
  });

  safeOn(socket, 'w:bomb', ({ x, y, z, keys, more }) => {
    const { classId, role, studentId, world } = socket.data || {};
    if (role !== 'student' || !world || !Array.isArray(keys)) return;
    const w = getWorld(classId);
    const destroyed = [];
    for (const key of keys.slice(0, 200)) {
      if (!validKey(key) || isProtectedCell(key)) continue;
      setDiff(w, key, { removed: true });
      destroyed.push(key); // 기록이 가득 차도 친구에게는 알린다
    }
    socket.to(`w:${classId}`).emit('w:bomb', {
      x: Number(x) || 0, y: Number(y) || 0, z: Number(z) || 0, keys: destroyed, by: studentId,
      more: more === true, // 같은 폭발의 이어지는 묶음(연출 생략용)
    });
  });

  // 스타일(모자/펫) 장착 — 보유한 코스메틱만 허용, null은 해제
  safeOn(socket, 'p:style', ({ hat, pet }) => {
    const { classId, role, studentId, world } = socket.data || {};
    if (role !== 'student' || !world) return;
    const inv = studentOf(classId, studentId)?.inventory;
    if (!inv) return;
    const h = hat == null ? null : String(hat);
    const p = pet == null ? null : String(pet);
    if (h !== null && !(COSMETIC_SET.has(`hat:${h}`) && inv.cosmetics.includes(`hat:${h}`))) return;
    if (p !== null && !(COSMETIC_SET.has(`pet:${p}`) && inv.cosmetics.includes(`pet:${p}`))) return;
    inv.hat = h;
    inv.pet = p;
    save();
    // 월드 플레이어 목록에도 반영해 늦게 입장한 학생도 같은 모습을 본다
    const w = worlds.get(classId);
    const entry = w && w.players.get(studentId);
    if (entry) {
      entry.hat = h;
      entry.pet = p;
    }
    socket.to(`w:${classId}`).emit('p:style', { id: studentId, hat: h, pet: p });
  });

  // 이모지 표시 — 문자열 8바이트 이하(grapheme 2자 내외)만 전달
  safeOn(socket, 'p:emote', ({ e }) => {
    const { classId, role, studentId, world } = socket.data || {};
    if (role !== 'student' || !world) return;
    if (typeof e !== 'string' || !e.length || Buffer.byteLength(e, 'utf8') > 8) return;
    socket.to(`w:${classId}`).emit('p:emote', { id: studentId, e });
  });

  // 발사체(총) — 시각 효과 공유용
  safeOn(socket, 'p:shoot', (shot) => {
    const { classId, role, studentId, world } = socket.data || {};
    if (role !== 'student' || !world) return;
    const msg = {
      id: studentId,
      x: Number(shot.x) || 0, y: Number(shot.y) || 0, z: Number(shot.z) || 0,
      dx: Number(shot.dx) || 0, dy: Number(shot.dy) || 0, dz: Number(shot.dz) || 0,
    };
    // 총 단계·황금 총알은 그림에만 쓴다. 보내지 않는 옛 화면도 있다
    if ([1, 2, 3, 4, 5].includes(shot.level)) msg.level = shot.level;
    if (shot.golden === true) msg.golden = true;
    if (BQCore.gunId(shot.gun)) msg.gun = shot.gun;
    socket.volatile.to(`w:${classId}`).emit('p:shoot', msg);
  });

  // 축제 폭죽 — 친구 화면에도 터지고, 가까운 친구는 기운을 받는다 (받는 쪽이 거리를 잰다)
  safeOn(socket, 'p:fest', (p) => {
    const { classId, role, studentId, world, festAt } = socket.data || {};
    if (role !== 'student' || !world) return;
    const spot = BQCore.festSpot(p), now = Date.now();
    if (!spot || now - (festAt || 0) < BQCore.FEST_GAP) return;
    socket.data.festAt = now;
    socket.to(`w:${classId}`).emit('p:fest', { id: studentId, ...spot });
  });

  socket.on('disconnect', () => {
    try {
      leaveStudent(socket);
    } catch (err) {
      console.error('[socket:disconnect]', err.message);
    }
  });
});

server.listen(PORT, () => {
  console.log(`BlockQuest 서버 실행 중: http://localhost:${server.address().port}`);
  console.log(`퀴즈 자동 생성: ${AI_READY() ? `Claude API (${MODEL})` : '자동 규칙 (ANTHROPIC_API_KEY를 넣으면 Claude 사용)'}`);
});

// 배포·재시작으로 꺼질 때 마지막 0.3초의 기록도 남긴다
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    flush();
    process.exit(0);
  });
}
