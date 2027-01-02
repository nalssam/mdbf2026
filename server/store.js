// 간단한 JSON 파일 영속화 스토어.
// 교실 규모(수십 명 동시 접속) 트래픽을 가정하므로 메모리 상태 + 디바운스 저장으로 충분하다.
const fs = require('fs');
const path = require('path');
const BQCore = require('../public/js/bq-core.js');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const db = { classes: {} };
const has = (obj, key) => Boolean(obj) && typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);

function load() {
  if (!fs.existsSync(DB_FILE)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (parsed && parsed.classes && typeof parsed.classes === 'object') db.classes = parsed.classes;
  } catch (err) {
    // 깨진 파일을 덮어쓰면 되살릴 수 없으므로 이름을 바꿔 남겨 둔다
    const backup = `${DB_FILE}.broken-${Date.now()}`;
    try { fs.renameSync(DB_FILE, backup); } catch { /* 이름 변경 실패 시 그대로 둔다 */ }
    console.error(`[store] DB 로드 실패 — 빈 상태로 시작(원본: ${backup}):`, err.message);
  }
  // 막 켜진 서버에는 접속한 학생이 없다 (남아 있으면 자기 닉네임으로 못 들어온다)
  for (const cls of Object.values(db.classes)) {
    for (const st of Object.values(cls.students || {})) st.online = false;
  }
}

let saveTimer = null;
function writeNow() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_FILE);
  } catch (err) {
    console.error('[store] DB 저장 실패:', err.message);
  }
}
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; writeNow(); }, 300);
}
// 서버를 끌 때 아직 저장하지 않은 내용을 바로 쓴다
function flush() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  writeNow();
}

function randomId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function newClassCode() {
  let code;
  do { code = BQCore.newCode(); } while (findClassByCode(code));
  return code;
}

// ---------- 예전 db.json 기록 맞추기 (처음 꺼낼 때 한 번) ----------
function ensureQuiz(quiz) {
  if (!quiz.source) {
    // 검토 표시가 생기기 전의 퀴즈는 이미 검토한 것으로 본다
    quiz.source = quiz.engine === 'claude' ? 'ai' : quiz.engine === 'teacher' ? 'teacher' : 'auto';
    if (!quiz.reviewedAt) quiz.reviewedAt = quiz.createdAt || Date.now();
  }
  if (!quiz.engine) quiz.engine = quiz.source === 'ai' ? 'claude' : quiz.source === 'auto' ? 'heuristic' : 'teacher';
  if (quiz.reviewedAt === undefined) quiz.reviewedAt = null;
  if (!quiz.round) quiz.round = 1;
  if (quiz.closedAt === undefined) quiz.closedAt = quiz.status === 'closed' ? quiz.launchedAt || quiz.createdAt || null : null;
  if (!Array.isArray(quiz.objectives)) quiz.objectives = [];
  if (!Array.isArray(quiz.questions)) quiz.questions = [];
  for (const q of quiz.questions) if (typeof q.hint !== 'string') q.hint = '';
  return quiz;
}

const ready = new WeakSet();
function ensureClass(cls) {
  if (ready.has(cls)) return cls;
  ready.add(cls);
  for (const k of ['students', 'quizzes', 'submissions']) if (!cls[k] || typeof cls[k] !== 'object') cls[k] = {};
  if (!cls.settings || typeof cls.settings !== 'object') cls.settings = {};
  cls.settings.showRanking = cls.settings.showRanking === true;
  if (!BQCore.MAP_KEYS.includes(cls.mapKey)) cls.mapKey = 'classic';
  if (cls.activeQuizId === undefined) cls.activeQuizId = null;
  Object.values(cls.students).forEach(BQCore.ensureStudent);
  Object.values(cls.quizzes).forEach(ensureQuiz);
  for (const subs of Object.values(cls.submissions)) Object.values(subs).forEach(BQCore.ensureSubmission);
  return cls;
}

function findClassByCode(code) {
  const norm = BQCore.cleanCode(code);
  if (!norm) return null;
  const cls = Object.values(db.classes).find((c) => c.code === norm);
  return cls ? ensureClass(cls) : null;
}

function getClass(id) {
  return has(db.classes, id) ? ensureClass(db.classes[id]) : null;
}

load();

module.exports = { db, has, save, flush, randomId, newClassCode, findClassByCode, getClass, ensureQuiz };
