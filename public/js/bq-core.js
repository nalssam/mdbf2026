// BlockQuest 공용 규칙 — 채점·힌트·보상·집계·문제 형식을 한곳에 둔다.
// Node 서버(server/index.js)와 정적 사이트(static-shim.js)가 같은 파일을 쓰므로 두 곳의 결과가 항상 같다.
// 브라우저: window.BQCore / Node: require('../public/js/bq-core.js')
// 규칙(분필팩 0.11.0): 포인트는 쌓이기만 한다 · 오답은 힌트 후 재도전 · 배움 포인트와 사냥 점수는 따로 센다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BQCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // ---------- 상수 ----------
  const POINTS = { first: 130, second: 80, repair: 50 }; // 한 번에 정답 / 힌트 보고 정답 / 틀린 문제를 복습으로 고침
  const KILL_POINTS = { 1: 120, 2: 70, 3: 40, 4: 22, 5: 10, 6: 200 }; // 사냥 점수(배움 포인트와 별개). 6 = 거대 보스
  const KILLS_PER_MIN = 60;
  const BOSS_LEVEL = 6;
  const BOSS_GAP = 60000;   // 보스 점수는 1분에 한 번만
  const MAX_LEVEL = 100;
  const GUN_COUNT = 8;
  const FEST_GAP = 2000;    // 폭죽은 2초에 한 번만 친구들에게 알린다
  const PRACTICE_DAILY_LIMIT = 3;
  const MAX_DEFENSE = 24;
  const MAX_QUESTIONS = 20;
  const MAX_OBJECTIVES = 5;
  const MAP_KEYS = ['classic', 'desert', 'snow', 'volcano', 'sky', 'ocean'];
  const DECOR_TYPES = ['sand', 'snow', 'ice', 'glass', 'gold', 'tramp', 'fan', 'diamond', 'emerald', 'ruby', 'amethyst'];
  const COSMETIC_POOL = [
    'hat:cap', 'hat:crown', 'hat:wizard', 'hat:leaf',
    'pet:chick', 'pet:slime', 'pet:ghost', 'pet:star',
  ];
  // 태블릿에서 헷갈리는 글자(0/O, 1/I/L)를 뺀 학급 코드 글자
  const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const DIFFS = ['easy', 'medium', 'hard'];
  const GOAL_STEPS = [10, 25, 50, 100, 150, 200, 300, 400, 500, 700, 1000];

  const clampInt = (v, lo, hi, dflt) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : dflt;
  };
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
  const fail = (status, message) => ({ error: { status, message } });

  // ---------- 레벨 ----------
  // game/growth.js(ES 모듈)와 같은 식이다. 서버는 그 파일을 읽을 수 없어 여기에도 두고, tests/core.test.mjs가 두 파일을 견준다.
  const LEVEL_XP = Array.from({ length: MAX_LEVEL }, (_, i) => Math.round(12 * i ** 1.75));
  // 사냥 점수는 배움 포인트 + 400까지만, 절반으로 친다 — 사냥만 해서는 배움을 앞지를 수 없다
  function xpOf(points, battle) {
    const p = Math.max(0, num(points));
    return p + 0.5 * Math.min(Math.max(0, num(battle)), p + 400);
  }
  function levelOf(points, battle) {
    const xp = xpOf(points, battle);
    let lv = 1;
    while (lv < MAX_LEVEL && xp >= LEVEL_XP[lv]) lv += 1;
    return lv;
  }

  // ---------- 다른 화면이 보낸 값 확인 ----------
  const gunId = (v) => (Number.isInteger(v) && v >= 1 && v <= GUN_COUNT ? v : 0); // 0 = 모름(옛 화면)
  // 폭죽을 쏜 자리. 숫자가 아니거나 월드를 한참 벗어나면 null
  function festSpot(p) {
    const ok = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
    if (!p || !ok(p.x, -100, 100) || !ok(p.y, -10, 200) || !ok(p.z, -100, 100)) return null;
    const r = (v) => Math.round(v * 100) / 100;
    return { x: r(p.x), y: r(p.y), z: r(p.z) };
  }

  function newCode(rand) {
    const r = rand || Math.random;
    let out = '';
    for (let i = 0; i < 6; i++) out += CODE_ALPHABET[Math.floor(r() * CODE_ALPHABET.length)];
    return out;
  }
  const cleanCode = (v) => String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  // 예전에 저장된 캐릭터 이름을 지금 이름으로 바꾼다
  const OLD_AVATARS = { steve: 'explorer', creeper: 'dino', ender: 'cat', skeleton: 'bones' };
  const avatarKey = (v) => { const k = text(v, 20); return OLD_AVATARS[k] || k || 'explorer'; };
  const cleanName = (v) => text(v, 200).replace(/\s+/g, ' ').slice(0, 16).trim();

  // ---------- 학생/인벤토리/제출 ----------
  function newInventory() { return { coins: 0, decors: {}, cosmetics: [], hat: null, pet: null }; }
  function ensureInventory(holder) {
    if (!holder.inventory || typeof holder.inventory !== 'object') holder.inventory = newInventory();
    const inv = holder.inventory;
    if (typeof inv.coins !== 'number') inv.coins = 0;
    if (!inv.decors || typeof inv.decors !== 'object') inv.decors = {};
    if (!Array.isArray(inv.cosmetics)) inv.cosmetics = [];
    if (inv.hat === undefined) inv.hat = null;
    if (inv.pet === undefined) inv.pet = null;
    return inv;
  }
  // 예전 기록에는 없는 필드를 0으로 채운다 (기존 포인트는 건드리지 않는다)
  function ensureStudent(st) {
    for (const k of ['points', 'battlePoints', 'correct', 'answered', 'repaired', 'streak', 'bestStreak', 'defense', 'practiceCount']) {
      if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) st[k] = 0;
    }
    if (!st.practice || typeof st.practice !== 'object') st.practice = {};
    ensureInventory(st);
    return st;
  }
  function newStudent({ id, secret, name, avatar, now }) {
    return ensureStudent({
      id, secret, name: cleanName(name), avatar: avatarKey(avatar),
      joinedAt: now || Date.now(), online: false,
    });
  }
  function newSubmission(now) {
    return { answers: {}, pending: {}, score: 0, startedAt: now || Date.now(), completedAt: null };
  }
  function ensureSubmission(sub) {
    if (!sub.answers) sub.answers = {};
    if (!sub.pending) sub.pending = {};
    if (typeof sub.score !== 'number') sub.score = 0;
    return sub;
  }

  // ---------- 퀴즈 형식 ----------
  function normalizeQuestion(q, objectiveCount) {
    const choices = (Array.isArray(q && q.choices) ? q.choices : []).slice(0, 4).map((c) => text(c, 120));
    return {
      type: choices.length === 2 ? 'ox' : 'mcq',
      prompt: text(q && q.prompt, 400),
      choices,
      answerIndex: Number.isInteger(Number(q && q.answerIndex)) && q.answerIndex !== null && q.answerIndex !== '' ? Number(q.answerIndex) : -1,
      explanation: text(q && q.explanation, 600),
      hint: text(q && q.hint, 200),
      objectiveIndex: clampInt(q && q.objectiveIndex, 0, Math.max(0, objectiveCount - 1), 0),
      difficulty: DIFFS.includes(q && q.difficulty) ? q.difficulty : 'medium',
    };
  }
  function questionProblem(q) {
    if (!q.prompt) return '문제가 비어 있어요';
    if (q.choices.length < 2) return '보기가 2개 이상 필요해요';
    if (q.choices.some((c) => !c)) return '빈 보기가 있어요';
    if (new Set(q.choices).size !== q.choices.length) return '똑같은 보기가 있어요';
    if (!(q.answerIndex >= 0 && q.answerIndex < q.choices.length)) return '정답을 골라 주세요';
    return null;
  }
  // 문항 내용을 다듬고 문제점을 번호와 함께 돌려준다. ok가 false여도 quiz는 초안으로 저장할 수 있다.
  function validateQuiz(input) {
    const src = input && typeof input === 'object' ? input : {};
    // 빈 목표를 빼면서 문항에 연결된 목표 번호를 함께 당긴다
    const objectives = [], movedTo = [];
    (Array.isArray(src.objectives) ? src.objectives : []).forEach((o, i) => {
      const t = text(o, 160);
      movedTo[i] = t && objectives.length < MAX_OBJECTIVES ? objectives.push(t) - 1 : 0;
    });
    if (!objectives.length) objectives.push('오늘 배운 내용을 설명할 수 있다.');
    const raw = Array.isArray(src.questions) ? src.questions : [];
    const questions = raw.slice(0, MAX_QUESTIONS).map((q) => {
      const at = Number(q && q.objectiveIndex);
      return normalizeQuestion(Number.isInteger(at) && at >= 0 && at < movedTo.length ? { ...q, objectiveIndex: movedTo[at] } : q, objectives.length);
    });
    const errors = [];
    if (!questions.length) errors.push({ index: -1, message: '문항이 하나도 없어요' });
    if (raw.length > MAX_QUESTIONS) errors.push({ index: -1, message: `문항은 ${MAX_QUESTIONS}개까지 만들 수 있어요` });
    questions.forEach((q, i) => {
      const p = questionProblem(q);
      if (p) errors.push({ index: i, message: `${i + 1}번: ${p}` });
    });
    return {
      ok: errors.length === 0,
      errors,
      quiz: {
        title: text(src.title, 80) || '새 퀴즈',
        summary: text(src.summary, 600),
        objectives,
        questions,
        timeLimitSec: clampInt(src.timeLimitSec, 10, 120, 20),
      },
    };
  }
  // AI·자동 생성 문항은 선생님이 확인(저장)하기 전에는 시작하지 않는다
  const needsReview = (quiz) => Boolean(quiz && quiz.source !== 'teacher' && !quiz.reviewedAt);

  // 학생에게 보낼 때는 정답·해설·힌트를 뺀다 (힌트는 첫 오답 뒤에만 준다)
  function publicQuiz(quiz) {
    if (!quiz) return null;
    return {
      id: quiz.id, title: quiz.title, summary: quiz.summary || '', objectives: quiz.objectives || [],
      status: quiz.status || 'live', timeLimitSec: quiz.timeLimitSec || 20,
      questions: (quiz.questions || []).map((q) => ({
        type: q.type, prompt: q.prompt, choices: q.choices, difficulty: q.difficulty, objectiveIndex: q.objectiveIndex || 0,
      })),
    };
  }

  // ---------- 채점 ----------
  function hintFor(quiz, q) {
    if (q.hint) return q.hint;
    const obj = (quiz.objectives || [])[q.objectiveIndex || 0];
    return obj ? `오늘의 목표를 떠올려 봐요: ${obj}` : '문제를 천천히 다시 읽어 봐요.';
  }
  // 첫 오답 뒤에 지울 보기: 고른 보기 + (선생님 힌트가 없으면) 오답 하나 더
  function eliminatedFor(q, firstChoice) {
    const out = [firstChoice];
    if (!q.hint && q.choices.length >= 4) {
      for (let i = 1; i < q.choices.length; i++) {
        const c = (firstChoice + i) % q.choices.length;
        if (c !== q.answerIndex && c !== firstChoice) { out.push(c); break; }
      }
    }
    return out;
  }
  const canRetry = (q) => q.choices.length >= 3; // O/X는 다시 고르면 답이 드러나므로 바로 해설을 보여준다

  function checkQuestion(quiz, questionIndex, choiceIndex) {
    if (!quiz) return fail(404, '퀴즈를 찾을 수 없습니다.');
    const qi = Number(questionIndex);
    const q = quiz.questions[qi];
    if (!Number.isInteger(qi) || !q) return fail(400, '문항 번호가 올바르지 않습니다.');
    const ci = Number(choiceIndex);
    if (!Number.isInteger(ci) || ci < 0 || ci >= q.choices.length) return fail(400, '보기 번호가 올바르지 않습니다.');
    return { qi, q, ci };
  }

  // 정식 풀이. student·sub를 직접 고친다. 반환: {error} 또는 {response, done}
  function applyAnswer({ quiz, sub, student, questionIndex, choiceIndex, timeMs, now }) {
    const c = checkQuestion(quiz, questionIndex, choiceIndex);
    if (c.error) return c;
    const { qi, q, ci } = c;
    ensureStudent(student); ensureSubmission(sub);
    if (sub.answers[qi]) return fail(409, '이미 답한 문항입니다.');
    const pend = sub.pending[qi];
    if (pend && pend.eliminated.includes(ci)) return fail(400, '이미 지운 보기예요. 다른 보기를 골라 주세요.');
    const t = Math.min(Math.max(num(timeMs), 0), 600000);
    const at = now || Date.now();
    const correct = ci === q.answerIndex;

    if (!correct && !pend && canRetry(q)) {
      const eliminated = eliminatedFor(q, ci);
      sub.pending[qi] = { firstChoice: ci, eliminated, timeMs: t };
      return {
        done: false,
        response: {
          correct: false, done: false, retry: true, tries: 1, points: 0,
          hint: hintFor(quiz, q), eliminated,
          streak: student.streak, totalPoints: student.points, battlePoints: student.battlePoints,
          defense: student.defense, inventory: student.inventory, reward: null,
          completed: Boolean(sub.completedAt),
        },
      };
    }

    const tries = pend ? 2 : 1;
    const points = correct ? (tries === 1 ? POINTS.first : POINTS.second) : 0;
    // 맞히면 놀이 자원, 틀려도 해설을 읽는 노력에 작은 보상을 준다
    const reward = correct
      ? (tries === 1 ? { coins: 10, blocks: 5, ammo: 10, boostSec: 20 } : { coins: 6, blocks: 3, ammo: 6, boostSec: 10 })
      : { coins: 2, blocks: 0, ammo: 3, boostSec: 0 };
    if (correct) {
      student.streak += 1;
      student.bestStreak = Math.max(student.bestStreak, student.streak);
      student.correct += 1;
      student.defense = Math.min(MAX_DEFENSE, student.defense + 2);
    } else {
      student.streak = 0;
    }
    student.answered += 1;
    student.points += points;
    student.inventory.coins += reward.coins;
    delete sub.pending[qi];
    sub.answers[qi] = {
      choiceIndex: ci, correct, points, timeMs: pend ? pend.timeMs : t, at, tries,
      firstChoice: pend ? pend.firstChoice : ci, firstCorrect: correct && tries === 1, repaired: false,
    };
    sub.score += points;
    if (Object.keys(sub.answers).length >= quiz.questions.length && !sub.completedAt) sub.completedAt = at;
    return {
      done: true,
      response: {
        correct, done: true, retry: false, tries, points,
        answerIndex: q.answerIndex, explanation: q.explanation || '',
        streak: student.streak, totalPoints: student.points, battlePoints: student.battlePoints,
        defense: student.defense, inventory: student.inventory, reward,
        completed: Boolean(sub.completedAt),
      },
    };
  }

  // 복습 풀이. 처음에 틀린 문제를 맞히면 한 번만 '고침' 포인트를 준다.
  function applyPractice({ quiz, sub, student, questionIndex, choiceIndex, day, rand }) {
    const c = checkQuestion(quiz, questionIndex, choiceIndex);
    if (c.error) return c;
    const { qi, q, ci } = c;
    if (!sub || !sub.answers || !sub.answers[qi]) return fail(409, '먼저 퀘스트로 풀어야 해요');
    ensureStudent(student); ensureSubmission(sub);
    const inv = student.inventory;
    const a = sub.answers[qi];
    const correct = ci === q.answerIndex;
    let points = 0, repaired = false, reward = null, bonus = null;
    if (correct) {
      if (!a.correct && !a.repaired) {
        a.repaired = true; repaired = true;
        points = POINTS.repair;
        student.points += points;
        student.repaired += 1;
      }
      const pk = `${quiz.id}:${qi}`;
      let rec = student.practice[pk];
      if (!rec || rec.day !== day) { rec = { count: 0, day }; student.practice[pk] = rec; }
      if (rec.count < PRACTICE_DAILY_LIMIT) {
        rec.count += 1;
        student.practiceCount += 1;
        student.defense = Math.min(MAX_DEFENSE, student.defense + 1);
        const qty = repaired ? 6 : 3;
        inv.coins += qty;
        reward = { kind: 'coins', type: null, qty };
        bonus = practiceBonus(inv, student.practiceCount, rand || Math.random);
      }
    }
    return {
      response: {
        correct, answerIndex: q.answerIndex, explanation: q.explanation || '',
        points, repaired, totalPoints: student.points, reward, bonus,
        practiceCount: student.practiceCount, nextCosmeticIn: 5 - (student.practiceCount % 5),
        inventory: inv, defense: student.defense,
      },
    };
  }
  // 예측할 수 있는 복습 보너스: 3번마다 장식 블록, 5번마다 꾸미기
  function practiceBonus(inv, count, rand) {
    if (count % 5 === 0) {
      const left = COSMETIC_POOL.filter((k) => !inv.cosmetics.includes(k));
      if (left.length) {
        const type = left[Math.floor(rand() * left.length)];
        inv.cosmetics.push(type);
        return { kind: 'cosmetic', type, qty: 1 };
      }
      inv.coins += 10;
      return { kind: 'coins', type: null, qty: 10 };
    }
    if (count % 3 === 0) {
      const type = DECOR_TYPES[Math.floor(rand() * DECOR_TYPES.length)];
      inv.decors[type] = (inv.decors[type] || 0) + 2;
      return { kind: 'decor', type, qty: 2 };
    }
    return null;
  }

  // 좀비 처치 — 사냥 점수에만 더한다(배움 포인트·학급 합계에는 들어가지 않는다)
  function applyKill({ student, level, now }) {
    const base = KILL_POINTS[Number(level)];
    if (!base) return fail(400, '좀비 수준이 올바르지 않습니다.');
    ensureStudent(student);
    const at = now || Date.now();
    if (Number(level) === BOSS_LEVEL) {
      // 보스는 1분에 한 번만 점수를 준다. 좀비를 세는 칸과는 따로라, 졸개를 많이 잡은 뒤에도 보스 점수를 잃지 않는다.
      // (기기 시계가 뒤로 가도 막히지 않게 차이의 크기로 본다)
      const points = student.bossAt && Math.abs(at - student.bossAt) < BOSS_GAP ? 0 : base;
      if (points) student.bossAt = at;
      student.battlePoints += points;
      return { response: { points, battlePoints: student.battlePoints, totalPoints: student.points } };
    }
    if (!student.killWindow || at - student.killWindow.start > 60000) student.killWindow = { start: at, count: 0 };
    student.killWindow.count += 1;
    const points = student.killWindow.count <= KILLS_PER_MIN ? base : 0;
    student.battlePoints += points;
    return { response: { points, battlePoints: student.battlePoints, totalPoints: student.points } };
  }

  function answersPayload(quiz, sub) {
    const out = {};
    if (!quiz || !sub || !sub.answers) return out;
    for (const [qi, a] of Object.entries(sub.answers)) {
      const q = quiz.questions[qi];
      if (!q) continue;
      out[qi] = {
        choiceIndex: a.choiceIndex, correct: a.correct, points: a.points, tries: a.tries || 1,
        firstCorrect: a.firstCorrect === undefined ? a.correct : a.firstCorrect, repaired: Boolean(a.repaired),
        answerIndex: q.answerIndex, explanation: q.explanation || '',
      };
    }
    return out;
  }
  function pendingPayload(quiz, sub) {
    const out = {};
    if (!quiz || !sub || !sub.pending) return out;
    for (const [qi, p] of Object.entries(sub.pending)) {
      const q = quiz.questions[qi];
      if (q) out[qi] = { firstChoice: p.firstChoice, eliminated: p.eliminated, hint: hintFor(quiz, q) };
    }
    return out;
  }

  // 풀이가 있는 퀴즈는 문항 수·보기 수를 바꿀 수 없다(답안이 밀린다). null이면 저장해도 된다.
  function editProblem(oldQuiz, nextQuiz, hasSubmissions) {
    if (!hasSubmissions) return null;
    if (oldQuiz.questions.length !== nextQuiz.questions.length) {
      return '학생이 이미 푼 퀴즈는 문항을 더하거나 뺄 수 없어요. [처음부터 다시]로 새 회차를 만들어 고쳐 주세요.';
    }
    const next = nextQuiz.questions;
    let i = oldQuiz.questions.findIndex((q, k) => q.choices.length !== next[k].choices.length);
    if (i >= 0) return `${i + 1}번: 학생이 이미 푼 문항의 보기 개수는 바꿀 수 없어요.`;
    // 답은 번호로 저장되므로 순서가 바뀌면 다른 문항·보기의 답이 된다 (글을 고치는 것은 괜찮다)
    const prompts = oldQuiz.questions.map((q) => q.prompt);
    i = next.findIndex((q, k) => q.prompt !== prompts[k] && prompts.includes(q.prompt));
    if (i >= 0) return `${i + 1}번: 학생이 이미 푼 퀴즈는 문항 순서를 바꿀 수 없어요.`;
    const sorted = (list) => JSON.stringify([...list].sort());
    i = oldQuiz.questions.findIndex((q, k) => JSON.stringify(q.choices) !== JSON.stringify(next[k].choices) && sorted(q.choices) === sorted(next[k].choices));
    return i < 0 ? null : `${i + 1}번: 학생이 이미 푼 문항의 보기 순서는 바꿀 수 없어요.`;
  }
  // 한 번 틀리고 다시 고르기 전이던 문항을 '한 번에 틀린 답'으로 정리한다
  function settleOne(sub, qi, student, now) {
    const p = sub.pending[qi];
    delete sub.pending[qi];
    if (sub.answers[qi]) return;
    sub.answers[qi] = {
      choiceIndex: p.firstChoice, correct: false, points: 0, timeMs: p.timeMs || 0, at: now || Date.now(), tries: 1,
      firstChoice: p.firstChoice, firstCorrect: false, repaired: false,
    };
    if (student) { ensureStudent(student); student.answered += 1; }
  }
  // 퀴즈가 끝나면 다시 고르던 문항도 푼 기록으로 남긴다(결과와 복습에 나온다). 반환: 정리한 문항 수
  function settlePending(quiz, sub, student, now) {
    if (!quiz || !sub) return 0;
    ensureSubmission(sub);
    const open = Object.keys(sub.pending).filter((qi) => quiz.questions[qi]);
    for (const qi of open) settleOne(sub, qi, student, now);
    if (open.length && !sub.completedAt && Object.keys(sub.answers).length >= quiz.questions.length) sub.completedAt = now || Date.now();
    return open.length;
  }
  // 끝난 퀴즈의 결과 화면용. 꺼진 기기의 답은 나중에 올 수 있으므로 저장된 기록은 그대로 두고 사본만 정리한다.
  function settledView(quiz, submissions) {
    if (!quiz || quiz.status !== 'closed') return submissions || {};
    const out = {};
    for (const [sid, sub] of Object.entries(submissions || {})) {
      if (!sub.pending || !Object.keys(sub.pending).length) { out[sid] = sub; continue; }
      out[sid] = Object.assign({}, sub, { answers: Object.assign({}, sub.answers), pending: Object.assign({}, sub.pending) });
      settlePending(quiz, out[sid], null);
    }
    return out;
  }
  // 정답을 고친 뒤 다시 채점한다. 포인트는 올라가기만 한다. 반환: 바뀐 답안 수
  function regrade(quiz, submissions, studentsById) {
    let changed = 0;
    for (const [sid, sub] of Object.entries(submissions || {})) {
      ensureSubmission(sub);
      const st = studentsById[sid];
      quiz.questions.forEach((q, qi) => {
        const p = sub.pending[qi];
        if (p && p.firstChoice === q.answerIndex) {
          settleOne(sub, qi, st);
        } else if (p && p.eliminated.includes(q.answerIndex)) {
          p.eliminated = [p.firstChoice]; // 새 정답이 지워져 있으면 다시 고를 수 있게 한다
        }
        const a = sub.answers[qi];
        if (!a) return;
        const first = a.firstChoice === undefined ? a.choiceIndex : a.firstChoice;
        const firstCorrect = first === q.answerIndex;
        const correct = firstCorrect || a.choiceIndex === q.answerIndex;
        if (correct === a.correct && firstCorrect === (a.firstCorrect === undefined ? a.correct : a.firstCorrect)) return;
        const points = Math.max(a.points || 0, firstCorrect ? POINTS.first : correct ? POINTS.second : 0);
        const gain = points - (a.points || 0);
        if (st) {
          ensureStudent(st);
          st.points += gain;
          st.correct = Math.max(0, st.correct + (correct ? 1 : 0) - (a.correct ? 1 : 0));
        }
        a.correct = correct; a.firstCorrect = firstCorrect; a.points = points;
        // 정답이 되었으면 '복습으로 고침'은 지운다 (학급 목표에 두 번 세지 않게)
        if (correct && a.repaired) { a.repaired = false; if (st) st.repaired = Math.max(0, st.repaired - 1); }
        sub.score += gain;
        changed += 1;
      });
      if (!sub.completedAt && Object.keys(sub.answers).length >= quiz.questions.length) sub.completedAt = Date.now();
    }
    return changed;
  }

  // ---------- 순위·학급 목표 ----------
  function leaderboardFrom(rows) {
    const rankings = (rows || []).map((s) => ({
      id: String(s.id), name: cleanName(s.name) || '이름 없음', avatar: avatarKey(s.avatar),
      points: num(s.points), battlePoints: num(s.battlePoints), correct: num(s.correct), answered: num(s.answered),
      repaired: num(s.repaired), bestStreak: num(s.bestStreak), online: s.online !== false,
    })).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'ko'));
    rankings.forEach((r, i) => { r.rank = i > 0 && rankings[i - 1].points === r.points ? rankings[i - 1].rank : i + 1; });
    return {
      rankings,
      classTotal: rankings.reduce((t, r) => t + r.points, 0),
      classCorrect: rankings.reduce((t, r) => t + r.correct + r.repaired, 0),
      studentCount: rankings.length,
    };
  }
  // 우리 반 공동 목표: 정답과 '고친 문제'를 모두 모은다
  function classGoal(total) {
    const n = Math.max(0, Math.floor(num(total)));
    let stage = 0;
    while (stage < GOAL_STEPS.length && n >= GOAL_STEPS[stage]) stage += 1;
    const prev = stage ? GOAL_STEPS[stage - 1] : 0;
    const next = stage < GOAL_STEPS.length ? GOAL_STEPS[stage] : null;
    return { total: n, stage, prev, next, pct: next === null ? 100 : Math.round(((n - prev) / (next - prev)) * 100) };
  }

  // ---------- 교사 화면 집계 ----------
  const firstOk = (a) => (a.firstCorrect === undefined ? Boolean(a.correct) : Boolean(a.firstCorrect));
  // 이해도: 한 번에 정답 1 · 복습으로 고침 0.8 · 힌트 보고 정답 0.7 · 아직 0
  const credit = (a) => (firstOk(a) ? 1 : a.repaired ? 0.8 : a.correct ? 0.7 : 0);
  // 화면에 보이는 반올림한 퍼센트로 나눈다 (80%로 보이는데 '보통'이 되지 않게)
  const masteryOf = (rate) => {
    if (rate == null) return 'none';
    const p = Math.round(rate * 100);
    return p >= 80 ? 'high' : p >= 50 ? 'mid' : 'low';
  };

  function liveView(quiz, students, submissions) {
    if (!quiz) return { quiz: null, students: [] };
    const subs = settledView(quiz, submissions);
    return {
      quiz: { id: quiz.id, title: quiz.title, status: quiz.status, questionCount: quiz.questions.length },
      students: students.map((s) => {
        const sub = subs[s.id];
        return {
          id: s.id, name: s.name, avatar: s.avatar, online: Boolean(s.online), points: num(s.points), battlePoints: num(s.battlePoints),
          score: sub ? num(sub.score) : 0,
          completedAt: sub ? sub.completedAt || null : null,
          answers: quiz.questions.map((_, qi) => {
            const a = sub && sub.answers && sub.answers[qi];
            if (a) return { correct: Boolean(a.correct), firstCorrect: firstOk(a), repaired: Boolean(a.repaired), tries: a.tries || 1, timeMs: num(a.timeMs), choiceIndex: a.choiceIndex };
            return null;
          }),
          trying: quiz.questions.map((_, qi) => Boolean(sub && sub.pending && sub.pending[qi])),
        };
      }),
    };
  }

  function insightsView(quiz, students, submissions, quizzes) {
    if (!quiz) return { quiz: null };
    const subs = settledView(quiz, submissions);
    const subList = students.map((s) => subs[s.id]).filter(Boolean);
    const perQuestion = quiz.questions.map((q, qi) => {
      let answered = 0, first = 0, correct = 0, repaired = 0, timeSum = 0;
      const choiceCounts = q.choices.map(() => 0);
      for (const sub of subList) {
        const a = sub.answers && sub.answers[qi];
        if (!a) continue;
        answered += 1;
        timeSum += num(a.timeMs);
        if (firstOk(a)) first += 1;
        if (a.correct) correct += 1;
        if (a.repaired) repaired += 1;
        const fc = a.firstChoice === undefined ? a.choiceIndex : a.firstChoice;
        if (choiceCounts[fc] !== undefined) choiceCounts[fc] += 1;
      }
      let commonWrong = null;
      choiceCounts.forEach((n, i) => {
        if (i !== q.answerIndex && n > 0 && (!commonWrong || n > commonWrong.count)) commonWrong = { choiceIndex: i, count: n };
      });
      return {
        index: qi, prompt: q.prompt, type: q.type, difficulty: q.difficulty, objectiveIndex: q.objectiveIndex || 0,
        answered, correct, firstCorrect: first, repaired,
        correctRate: answered ? first / answered : null, // 첫 시도 정답률 = 이해도를 보는 기준
        finalRate: answered ? correct / answered : null,
        avgTimeMs: answered ? Math.round(timeSum / answered) : null,
        commonWrong, choiceCounts, choices: q.choices, answerIndex: q.answerIndex, explanation: q.explanation || '',
      };
    });
    const perObjective = quiz.objectives.map((objective, oi) => {
      const qs = perQuestion.filter((p) => p.objectiveIndex === oi);
      const answered = qs.reduce((t, p) => t + p.answered, 0);
      const correct = qs.reduce((t, p) => t + p.firstCorrect, 0);
      return { objective, questionCount: qs.length, answered, correct, correctRate: answered ? correct / answered : null };
    });
    const perStudent = students.map((s) => {
      const sub = subs[s.id];
      const list = sub && sub.answers ? Object.entries(sub.answers).filter(([qi]) => quiz.questions[qi]) : [];
      const answered = list.length;
      const understanding = answered ? list.reduce((t, [, a]) => t + credit(a), 0) / answered : null;
      return {
        id: s.id, name: s.name, avatar: s.avatar, online: Boolean(s.online), points: num(s.points),
        score: sub ? num(sub.score) : 0,
        answered,
        correct: list.filter(([, a]) => a.correct).length,
        firstCorrect: list.filter(([, a]) => firstOk(a)).length,
        repaired: list.filter(([, a]) => a.repaired).length,
        accuracy: answered ? list.filter(([, a]) => firstOk(a)).length / answered : null,
        understanding,
        avgTimeMs: answered ? Math.round(list.reduce((t, [, a]) => t + num(a.timeMs), 0) / answered) : null,
        completed: Boolean(sub && sub.completedAt),
        // 한 문제만 풀고는 이해도를 말하지 않는다 (문항이 하나뿐인 퀴즈는 예외)
        mastery: answered === 1 && quiz.questions.length > 1 ? 'few' : masteryOf(understanding),
        objectives: quiz.objectives.map((_, oi) => {
          const mine = list.filter(([qi]) => (quiz.questions[qi].objectiveIndex || 0) === oi);
          return { answered: mine.length, rate: mine.length ? mine.reduce((t, [, a]) => t + credit(a), 0) / mine.length : null };
        }),
      };
    }).sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name), 'ko'));

    const participated = perStudent.filter((s) => s.answered > 0);
    const totalAnswered = perQuestion.reduce((t, q) => t + q.answered, 0);
    const avgAccuracy = totalAnswered ? perQuestion.reduce((t, q) => t + q.firstCorrect, 0) / totalAnswered : null;
    const masteryCounts = { high: 0, mid: 0, low: 0, few: 0, none: 0 };
    for (const s of perStudent) masteryCounts[s.mastery] += 1;
    const totalRepaired = perStudent.reduce((t, s) => t + s.repaired, 0);

    const pct = (r) => `${Math.round(r * 100)}%`;
    const notes = [];
    if (avgAccuracy != null) notes.push(`첫 시도 평균 정답률은 ${pct(avgAccuracy)}입니다.`);
    const seen = perQuestion.filter((q) => q.answered > 0);
    if (seen.length) {
      const hardest = [...seen].sort((a, b) => a.correctRate - b.correctRate)[0];
      if (hardest.correctRate < 0.6) {
        let line = `${hardest.index + 1}번 문항의 첫 시도 정답률이 ${pct(hardest.correctRate)}로 가장 낮습니다. 관련 개념을 다시 짚어 주세요.`;
        if (hardest.commonWrong) line += ` (가장 많이 고른 오답: "${hardest.choices[hardest.commonWrong.choiceIndex]}")`;
        notes.push(line);
      }
      const easiest = [...seen].sort((a, b) => b.correctRate - a.correctRate)[0];
      if (easiest.correctRate >= 0.9) notes.push(`${easiest.index + 1}번 문항은 첫 시도 정답률 ${pct(easiest.correctRate)}로 대부분의 학생이 이해했습니다.`);
    }
    const weak = perObjective.filter((o) => o.correctRate != null).sort((a, b) => a.correctRate - b.correctRate)[0];
    if (weak && weak.correctRate < 0.6) notes.push(`학습목표 "${weak.objective}" 도달률이 ${pct(weak.correctRate)}로 낮아 보충 지도가 필요합니다.`);
    if (masteryCounts.low > 0) {
      const labels = sameNameLabels(students);
      const names = perStudent.filter((s) => s.mastery === 'low').map((s) => labels.get(s.id) || s.name);
      notes.push(`도움이 필요한 학생: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` 외 ${names.length - 5}명` : ''} — 개별 피드백을 권장합니다.`);
    }
    if (totalRepaired > 0) notes.push(`학생들이 틀린 문제 ${totalRepaired}개를 복습으로 스스로 고쳤습니다.`);
    if (participated.length && students.length > participated.length) notes.push(`아직 ${students.length - participated.length}명이 퀴즈에 참여하지 않았습니다.`);
    if (quiz.source === 'auto' || quiz.engine === 'heuristic') notes.push('자동 규칙으로 만든 문항입니다. 문항과 학습목표 연결이 맞는지 확인해 주세요.');

    return {
      quiz: { id: quiz.id, title: quiz.title, status: quiz.status, questionCount: quiz.questions.length, objectives: quiz.objectives },
      quizzes: (quizzes || [quiz]).map((q) => ({ id: q.id, title: q.title, status: q.status, createdAt: q.createdAt || 0 })),
      participation: { joined: students.length, participated: participated.length, completed: perStudent.filter((s) => s.completed).length },
      avgAccuracy, totalAnswered, totalRepaired, perQuestion, perObjective, perStudent, masteryCounts, notes,
    };
  }

  // 엑셀에서 바로 열리는 결과표(UTF-8 BOM). 수식으로 실행될 수 있는 이름은 앞에 '를 붙인다.
  // 정적 사이트에서는 두 태블릿이 같은 별명을 쓸 수 있다. 들어온 순서로 '민준', '민준 (2)'처럼 구분한다 (선생님 화면에만).
  function sameNameLabels(students) {
    const labels = new Map(), seen = new Map();
    for (const s of [...students].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0) || String(a.id).localeCompare(String(b.id)))) {
      const n = (seen.get(s.name) || 0) + 1;
      seen.set(s.name, n);
      if (n > 1) labels.set(s.id, `${s.name} (${n})`);
    }
    return labels;
  }

  function resultsCsv(insights, live) {
    const cell = (v) => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?%?$/.test(s)) s = `'${s}`;
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [['이름', '이해도', '푼 문항', '정답', '첫 시도 정답', '복습으로 고침', '배움 포인트',
      ...insights.perQuestion.map((q) => `${q.index + 1}번`), ...insights.quiz.objectives.map((o, i) => `목표${i + 1}: ${o}`)]];
    const byId = Object.fromEntries((live ? live.students : []).map((s) => [s.id, s]));
    for (const s of insights.perStudent) {
      const ans = byId[s.id] ? byId[s.id].answers : [];
      rows.push([s.name, { high: '완전 학습', mid: '보통', low: '보충 필요', few: '자료 부족', none: '미참여' }[s.mastery], s.answered, s.correct, s.firstCorrect, s.repaired, s.points,
        ...insights.perQuestion.map((q) => { const a = ans[q.index]; return !a ? '' : a.firstCorrect ? '○' : a.repaired ? '고침' : a.correct ? '△(힌트)' : '×'; }),
        ...s.objectives.map((o) => (o.rate == null ? '' : `${Math.round(o.rate * 100)}%`))]);
    }
    return '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  // ---------- 문제 붙여넣기 ----------
  // 표에서 복사한 줄, AI가 마크다운으로 꾸민 답, 여러 줄로 쓴 문제를 모두 읽는다.
  // 정답 번호(1~4)는 '몇 번째 보기'다. 번호와 글이 서로 다른 보기를 가리키거나 헷갈리면 정답을 비워 두고 알린다.
  const CIRCLED = '①②③④';
  const FIVE = '보기는 4개까지예요. 하나를 빼 주세요.';
  const MANY = '정답이 여러 개예요. 하나만 골라 주세요.';
  const UNSURE = '정답을 확실히 읽지 못했어요. 정답을 골라 주세요.';
  const OX_WORD = { O: 0, o: 0, '○': 0, '◯': 0, '⭕': 0, 맞다: 0, X: 1, x: 1, '×': 1, '❌': 1, '✕': 1, 틀리다: 1 };
  const unmark = (s) => String(s || '').replace(/\ufe0f/g, '').replace(/\*\*/g, '').replace(/(^|[^_])__([^_]+)__(?!_)/g, '$1$2').trim(); // 굵은 글씨 표시(빈칸 ____은 둔다)
  // 줄 앞의 #, >, 글머리표, 그림 글자를 뺀다
  const cleanLine = (s) => unmark(s).replace(/([0-9])\u20e3/g, '$1.').replace(/^(?:[#>]+\s*|[-*•]\s+)+/, '').replace(/^(?:\p{Extended_Pictographic}\s*)+(?=\S)/u, '').trim();
  const oxOf = (s) => { const k = unmark(s); return Object.prototype.hasOwnProperty.call(OX_WORD, k) ? OX_WORD[k] : -1; };
  const isOX = (s) => oxOf(s) >= 0;
  // 견줄 때는 띄어쓰기·괄호·따옴표와 끝의 마침표를 무시한다
  const flat = (s) => unmark(s).replace(/[\s()[\]"'“”‘’]/g, '').replace(/[.!。]+$/, '');
  function answerFrom(raw, choices, strict) {
    const s = unmark(raw).replace(/^[✅✔☑]\s*/, '').replace(/\s*(?:입니다|이에요|예요|이다)[.!]?$/, '');
    if (choices.length === 2) { const ox = oxOf(s.split(/[\s(,.:]/)[0]); if (ox >= 0 && isOX(choices[0])) return choices.findIndex((c) => oxOf(c) === ox); }
    const flats = choices.map(flat);
    // 번호 뒤에 글이 있으면 그 글도 같은 보기를 가리켜야 한다. sure: '②', '2번'처럼 보기 번호가 분명하다.
    // strict: 그 번호가 문항 번호일 수도 있는 자리(정답표)
    const pick = (i, rest, sure) => {
      if (i >= choices.length) return -1;
      const t = flat(rest.replace(/^[\s.:：,–—-]+/, ''));
      if (!t || flats[i] === t) return i;
      if (flats.includes(t)) return -1;
      const again = rest.match(/^[\s.:：,–—-]*\(?(?:([①②③④])|([1-5])\s*(?:번|\)|\.(?!\d)|$))/); // '2번: ①'은 2번 문항의 정답이다
      if (again) return !strict && (again[1] ? CIRCLED.indexOf(again[1]) : Number(again[2]) - 1) === i ? i : -1;
      let best = -1;
      flats.forEach((c, j) => { if (c && t.startsWith(c) && (best < 0 || c.length > flats[best].length)) best = j; });
      if (best === i || flats[i].startsWith(t)) return i;
      if (best >= 0 && flats[best].length > 1) return -1;
      return (strict ? /^\s*[(（]/ : sure ? /^/ : /^\s*[(（,:：–—-]/).test(rest) ? i : -1;
    };
    const c = s ? CIRCLED.indexOf(s[0]) : -1;
    if (c >= 0) return pick(c, s.slice(1), true);
    const n = s.match(/^\(?([1-4])\)?\s*(?:번|\.)?$/);
    if (n && Number(n[1]) <= choices.length) return Number(n[1]) - 1;
    const same = choices.indexOf(s);
    if (same >= 0) return same;
    const f = flat(s), like = f ? flats.indexOf(f) : -1;
    if (like >= 0 && like === flats.lastIndexOf(f)) return like;
    const m = s.match(/^\(?([1-4])(\)?\s*번|\)|\.(?!\d)|\s)(.*)$/); // '3.5'는 3번이 아니다
    if (m) return pick(Number(m[1]) - 1, m[3], /번/.test(m[2]));
    const l = s.match(/^([A-Da-d])(?:[.)]|$)(.*)$/);
    return l ? pick('ABCD'.indexOf(l[1].toUpperCase()), l[2], true) : -1;
  }
  const manyAnswers = (raw, choices) => {
    const s = unmark(raw);
    return !choices.includes(s) && (new Set(s.match(/[①②③④⑤]/g) || []).size > 1 || /^[1-5]\s*번?\s*[,，·/와과&]\s*[1-5]\s*번?(?:\D|$)/.test(s));
  };
  // 'O X X', '1 2 2'처럼 여러 문항의 답을 번호 없이 한 줄에 쓴 것
  const answerList = (raw, choices) => {
    const s = unmark(raw), all = s.split(/[\s,，/·]+/).filter(Boolean);
    if (choices.includes(s) || all.length < 2) return false;
    if (all.every(isOX)) return true;
    if ((s.match(/(?:^|[\s,，/])[1-5]\s*번(?=\s)/g) || []).length > 1) return true; // '3번 kg, 2번 서울'
    return all.length > 2 && all.every((x) => /^(?:[①②③④⑤]|[1-5]번?)$/.test(x)) && !choices.some((c) => flat(c) === flat(s.slice(all[0].length).replace(/^[\s,，/·]+/, '')));
  };
  // '1번 ①, 2번 ②', '1. 서울 2. 제주도' 같은 정답표 → [[문항 번호, 답], …]. 번호는 1씩 커지고 모양이 같아야 한다.
  const KEY_SEPS = ['번(?![째은는이가을를과와의])', '\\.(?!\\d)', '\\)', '[:：]', '-'];
  const keyHead = (no, sep) => `${no}\\s*${sep}\\s*[.:：)]?\\s*(?=\\S)`;
  function keyParts(raw) {
    let s = raw;
    if (/^\d{1,2}\.[1-4](?:[\s,]+\d{1,2}\.[1-4])+$/.test(s)) s = s.replace(/(\d{1,2})\.([1-4])/g, '$1. $2'); // '1.3 2.4'
    for (const sep of KEY_SEPS) {
      let m = s.match(new RegExp(`^(\\(?)${keyHead('(\\d{1,2})', sep)}`));
      if (!m) continue;
      const parts = [], paren = m[1] ? '\\(' : ''; let no = Number(m[2]);
      s = s.slice(m[0].length);
      while ((m = s.match(new RegExp(`^(.+?)[\\s,，/;]+${paren}${keyHead(no + 1, sep)}`)))) {
        parts.push([no, m[1].trim()]);
        s = s.slice(m[0].length); no += 1;
      }
      parts.push([no, s.trim()]);
      return parts;
    }
    return [];
  }
  const bareAnswer = (s) => /^(?:[①②③④⑤]|\(?[1-5]\)?\s*번?|[oOxX○×⭕❌])(?=$|[\s,，/(])/.test(s);
  const stripNo = (s) => s.replace(/^\s*(?:문제\s*)?(?:Q\s*)?\d{1,2}\s*(?:[.)]|번[.)]?)\s+/i, '').trim();
  const stripMark = (s) => s.replace(/^[①②③④]\s*(?=\S)/, '');

  function parsePaste(input) {
    const out = { title: '', objectives: [], questions: [], errors: [] };
    // 엑셀은 줄바꿈이 있는 칸을 "…"로 감싸서 복사한다
    const lines = String(input || '').replace(/\r\n?/g, '\n')
      .replace(/(\t)"((?:[^"]|"")*)"(?=[\t\n]|$)|(^|\n)"((?:[^"]|"")*)"(?=\t)/g, (_, b, c, d, e) => (b || d) + (b ? c : e).replace(/""/g, '"').replace(/\n/g, ' ')).split('\n');
    const items = [], errs = [], keys = []; // errs: [줄 번호, 글]
    let cur = null;        // 여러 줄 형식으로 읽는 중인 문항
    let lastExp = false;   // 바로 앞줄이 해설이면 다음 줄도 해설이다
    let keyMode = 0;       // '정답'만 있는 줄 다음: 정답표나 답이 온다 (1: 바로 다음 줄, 3: 번호 없이 답만 늘어놓은 줄을 건너뛰는 중)
    let goalNo = -1;       // '학습목표' 제목 다음이면 0부터: 번호 붙은 줄은 문항이 아니라 목표다
    let fiveCols = false;  // 표에 보기5 칸이 있다
    const flush = () => {
      if (cur && cur.inline) { // 문제 끝에 '(정답: ②)'라고 쓴 문항
        // '(답: ____)', '(정답: 1개)'처럼 보기를 가리키지 않는 글은 정답이 아니다
        const cs = cur.choices.length ? cur.choices : ['O', 'X'], a = answerFrom(cur.inline, cs);
        if (!cur.answer && manyAnswers(cur.inline, cs)) cur.problem = cur.problem || MANY;
        else if (!cur.answer && a >= 0) setAnswer(cur.inline, cur.line);
        else if (cur.answer && a >= 0 && a !== answerFrom(cur.answer, cs)) cur.problem = cur.problem || UNSURE;
      }
      if (cur) items.push(cur);
      cur = null;
    };
    const open = (line, no, prompt) => {
      // 2번 다음이 4번인데 2번의 셋째 보기가 '3. …'이었다면 3번 문제가 보기로 섞인 것이다
      if (cur && /dot|paren/.test(cur.kind) && cur.choices.length > 2 && Number(no) > cur.no + 1 && cur.choices.length === Number(no) - 1 && cur.choices.length > cur.no) cur.problem = cur.problem || '다른 문제가 보기에 섞인 것 같아요. 보기와 정답을 확인해 주세요.';
      flush();
      cur = { line, no: Number(no) || 0, prompt: '', choices: [], answer: '', kind: '', inline: '' };
      const tail = prompt.match(/^(.*\S)\s*[[【(]\s*(?:정답|답)\s*[:：]\s*((?:[^\]】()]|\([^()]*\))+)[\]】)]$/);
      if (tail) { prompt = tail[1]; cur.inline = tail[2].trim(); }
      const at = prompt.search(/[①②③④]/);
      cur.prompt = (at > 0 ? prompt.slice(0, at) : prompt).trim();
      if (at > 0) addCircled(prompt.slice(at));
    };
    const addCircled = (s) => {
      for (const part of s.split(/(?=[①②③④⑤])/)) {
        if (part[0] === '⑤') cur.problem = FIVE;
        else if (CIRCLED.includes(part[0])) cur.choices.push(part.slice(1).trim());
      }
      cur.kind = 'circle';
    };
    // 문항 밑에도 쓰고 끝의 정답표에도 쓴 같은 정답
    const again = (x, a) => Boolean(x.answer) && answerFrom(a, x.choices, true) >= 0 && answerFrom(a, x.choices, true) === answerFrom(x.answer, x.choices);
    // 정답표를 문항에 나눈다. 아직 답이 없는 그 번호의 문항이 없으면 정답표로 보지 않는다 (새 문항일 수 있다)
    const setKeys = (parts) => {
      const all = cur ? [...items, cur] : items;
      const known = ([no, a]) => {
        const waiting = keys.filter((k) => k[0] === no).length;
        if (all.filter((x) => x.no === no && !x.answer).length > waiting) return true;
        if (!waiting && all[no - 1] && !all[no - 1].answer && all.every((x) => !x.no)) return true;
        return all.some((x) => x.no === no && again(x, a));
      };
      if (!parts.length || !parts.every(known)) return false;
      keys.push(...parts);
      return true;
    };
    const setAnswer = (s, line) => {
      const parts = keyParts(s);
      if (parts.length > 1 && setKeys(parts)) return;
      if (cur.answer) { errs.push([line, `${line}번째 줄: 정답이 한 번 더 나왔어요. 문제 앞에 번호를 붙여 주세요.`]); return; }
      const own = parts.length === 1 && parts[0][0] === cur.no && bareAnswer(parts[0][1]) ? parts[0][1] : ''; // 1번 문항의 '정답: 1. ③'
      cur.answer = own || s;
      if (own && answerFrom(s, cur.choices) >= 0 && answerFrom(s, cur.choices) !== answerFrom(own, cur.choices)) cur.problem = cur.problem || UNSURE;
      if (manyAnswers(s, cur.choices) || parts.length > 1 || answerList(s, cur.choices)) cur.problem = cur.problem || MANY;
    };
    const readRow = (cells, line) => {
      flush();
      const prompt = stripNo(cells[0]);
      if (/[①②③④].*[①②③④]/.test(cells[1])) { // 보기가 한 칸에 모두 있다
        cur = { line, no: 0, prompt, choices: [], answer: '' };
        addCircled(cells[1]);
        Object.assign(cur, { answer: cells[2] || '', explanation: cells[3], hint: cells[4], goal: cells[5] });
        flush();
        return;
      }
      const isAns = (c) => /^\(?[1-5]\)?\s*번?$|^[①②③④⑤]$/.test(c || '');
      let choices, rest, problem;
      const pair = isOX(cells[1]) && isOX(cells[2]) && oxOf(cells[1]) !== oxOf(cells[2]);
      if (isOX(cells[1]) && cells.length >= 6 && !cells[3] && !cells[4] && (pair || !cells[2])) { // 보기 4칸짜리 표에 쓴 O/X
        choices = ['O', 'X']; rest = cells.slice(5);
        if (!rest[0] && !pair) rest[0] = cells[1];
      } else if (pair && cells.length >= 4) { choices = ['O', 'X']; rest = cells.slice(3); }
      else if (isOX(cells[1]) && !(cells.length >= 6 && answerFrom(cells[5], cells.slice(1, 5)) >= 0)) { choices = ['O', 'X']; rest = cells.slice(1); }
      else {
        choices = cells.slice(1, 5).map(stripMark); rest = cells.slice(5);
        const same = new Set(cells.slice(1, 6)).size === 5 && cells.slice(1, 6).every((c) => /^\d+$/.test(c));
        if (isAns(cells[6]) && cells[5] && (same || answerFrom(cells[5], choices) < 0)) { problem = FIVE; rest = cells.slice(6); } // 보기 5칸 + 정답
        else if (isAns(cells[4]) && answerFrom(cells[5], choices) < 0 && cells.slice(1, 4).some((c) => !isAns(c))) { choices = choices.slice(0, 3); rest = cells.slice(4); } // 보기 3개
      }
      if (pair && oxOf(cells[1]) === 1) rest[0] = { 1: 'X', 2: 'O' }[rest[0]] || rest[0]; // 보기 순서가 X, O인 표
      items.push({ line, no: 0, prompt, choices, answer: problem ? '' : rest[0] || '', explanation: rest[1], hint: rest[2], goal: rest[3], problem, row: true });
    };

    // i번째 줄 다음의 첫 글줄이 첫 보기('①', '1)', 'A.' …)인가 — 그렇다면 i번째 줄은 보기가 아니라 문제다
    const after = (i) => { let j = i + 1; while (j < lines.length && !lines[j].trim()) j += 1; return [cleanLine(lines[j]), j]; };
    const FIRST = /^(?:①|\(?1\)|1\.(?!\d)|[Aa][.)])/;
    const choiceNext = (i) => {
      const [next, j] = after(i);
      if (!FIRST.test(next)) return false;
      return /^(?:①|[Aa])/.test(next) || !(/[?？①]/.test(next) || /^정답/.test(after(j)[0]) || FIRST.test(after(j)[0]));
    };

    lines.forEach((rawLine, i) => {
      const n = i + 1, line = cleanLine(rawLine), afterExp = lastExp;
      lastExp = false;
      if (!line || /^```/.test(rawLine.trim()) || /^(?:[-*_=]\s*){3,}$/.test(rawLine.trim())) return;
      let m;
      if ((m = line.match(/^제목\s*[:：]\s*(.+)$/))) { out.title = text(m[1], 80); return; }
      if ((m = line.match(/^(?:학습\s*)?목표\s*\d*\s*[:：]\s*(.+)$/)) && (!cur || !/^\d$/.test(m[1].trim()))) { flush(); if (out.objectives.length < MAX_OBJECTIVES) out.objectives.push(text(m[1], 160)); return; }

      const sep = rawLine.includes('\t') ? '\t' : line.includes('|') ? '|' : null;
      if (sep) {
        let cells = (sep === '|' ? line.replace(/^\|/, '').replace(/\|$/, '') : rawLine).split(sep).map(unmark);
        if (cells.every((c) => /^:?-{2,}:?$/.test(c) || !c)) return; // 마크다운 표 구분선
        const head = /^(문제|문항|질문)$/.test(cells[0]) || /^(번호|#)$/.test(cells[0]) || /^(보기\s*1|O 또는 X)$/.test(cells[1]);
        if (head) { fiveCols = cells.some((c) => /^보기\s*5$/.test(c)); return; }
        if (/^\d{1,2}[.번)]?$/.test(cells[0]) && cells.length > 3) cells = cells.slice(1); // 번호 열
        if (fiveCols && !cells[5]) cells.splice(5, 1); // 비어 있는 보기5 칸
        if (cells.length >= 2) { readRow(cells, n); return; }
      }

      if (/^[[【(]?정답(?:표|지)?(?:\s*(?:및|과|와|·|\/)\s*(?:해설|풀이))?[\]】)]?\s*[:：]?$/.test(line)) { keyMode = 1; return; }
      const only = /^(?:[①②③④].*|\(?[1-4]\)?\s*번?|[oOxX○◯×✕⭕❌]|맞다|틀리다|[A-Da-d])$/;
      if (keyMode === 3) { if (only.test(line)) return; keyMode = 0; }
      if (keyMode) {
        const parts = keyParts(line), firstLine = keyMode === 1;
        keyMode = 2;
        const waiting = cur && !cur.answer && !keys.some((k) => k[0] === cur.no);
        const mine = waiting && (answerFrom(line, cur.choices, parts.length > 0) >= 0 || isOX(line));
        // 문항마다 '정답' 줄이 있는 글: '2. 서울'은 2번 문항의 정답이 아니라 이 문항의 2번 보기다. 정답표라면 다음 줄이 3번이다.
        let here = false;
        if (mine && firstLine && parts.length === 1 && parts[0][0] !== cur.no) {
          const [no, a] = parts[0], other = items.filter((x) => x.no === no && (x.answer ? again(x, a) : answerFrom(a, x.choices) >= 0));
          const goesOn = (keyParts(after(i)[0])[0] || [])[0] === no + 1;
          here = !other.length || !goesOn;
          if (here && other.some((x) => !x.answer)) { cur.problem = cur.problem || UNSURE; keyMode = 0; return; }
        }
        if (!here && setKeys(parts)) return;
        if (mine && firstLine && only.test(line) && only.test(after(i)[0])) { cur.problem = cur.problem || UNSURE; keyMode = 3; return; } // 번호 없이 답만 늘어놓은 정답표
        if (mine) { keyMode = 0; setAnswer(line, n); return; }
        if (waiting && !parts.length && (manyAnswers(line, cur.choices) || answerList(line, cur.choices))) { keyMode = 0; cur.problem = cur.problem || MANY; return; }
        if (parts.length && parts.every((p) => bareAnswer(p[1]))) { // 이미 답이 있거나 없는 문항의 정답
          for (const [no, a] of parts) if ([...items, cur].some((x) => x && x.no === no)) keys.push([no, a]); else errs.push([n, `${n}번째 줄: ${no}번 정답에 맞는 문항을 찾지 못했어요.`]);
          return;
        }
        keyMode = 0;
      }
      // 제목 줄은 앞 문항을 끝낸다. '## 1. 문제'처럼 제목에 번호가 붙기도 한다
      const section = (/^\s*#/.test(rawLine) ? line.replace(/^\d{1,2}[.)]\s*/, '') : line)
        .match(/^[[【(<]?\s*(?:((?:학습|배움|수업)?\s*목표|배울\s*내용|성취\s*기준)|(?:객관식|주관식|확인|평가|O\s*\/?\s*X|퀴즈)?\s*(?:문제|문항|퀴즈))(?:\s*\([^)]*\))?\s*[\]】)>]?\s*[:：]?$/i);
      if (section) { flush(); goalNo = section[1] ? 0 : -1; return; }
      // '## 퀴즈 풀기' 같은 제목도 보기가 없는 앞 항목을 끝낸다 ('### 문제 1' 다음의 '### 문제 글'은 문제다)
      if (cur && cur.prompt && !cur.choices.length && /^\s*#/.test(rawLine) && !/[\d?？①]/.test(line)) flush();
      const num = line.match(/^(\d{1,2})[.)](?!\d)\s*(.+)$/);
      if (goalNo >= 0) {
        if (num && Number(num[1]) === goalNo + 1 && !/[?？①]/.test(line) && !/^(?:①|정답)/.test(after(i)[0])) {
          goalNo += 1;
          if (out.objectives.length < MAX_OBJECTIVES) out.objectives.push(text(num[2], 160));
          return;
        }
        goalNo = -1;
      }
      // 보기를 한 줄에 쓴 경우: '1) 부산 2) 서울 3) 대구'
      const row = cur && cur.prompt && !cur.answer && (!cur.kind || cur.kind === 'row') && /^\(?[1-4][.)]/.test(line) && !/[①②③④]/.test(line) ? keyParts(line) : [];
      if (row.length > 1 && row[0][0] === cur.choices.length + 1) {
        cur.kind = 'row'; cur.choices.push(...row.map((p) => p[1]));
        if (cur.choices.length > 4) { cur.choices.length = 4; cur.problem = FIVE; }
        return;
      }
      // 번호 붙은 줄이 보기인지 새 문제인지: 다음 줄이 첫 보기이면 문제다. '3. …'은 앞의 빈 줄로 가른다.
      const blank = i > 0 && !lines[i - 1].trim();
      const isPrompt = num && cur && ((cur.inline && Number(num[1]) === cur.no + 1 && /[[【(]\s*(?:정답|답)\s*[:：][^\]】]*[\]】)]$/.test(line)) || (blank && !cur.gap && cur.choices.length > 1 && Number(num[1]) === cur.no + 1) || /①/.test(line) || choiceNext(i)
        || (num[1] === '1' && !new RegExp(`^\\(?2\\${line[1]}`).test(after(i)[0]))); // 보기라면 다음 줄은 '2.'이다
      if (cur) {
        // '(정답: ②)'. '(정답은 1개입니다)'는 문제 글이다. 보기보다 먼저 나왔거나 보기를 가리키지 않으면 문항이 끝날 때 견준다.
        if ((m = line.match(/^[[【(]\s*(?:정답|답)\s*([:：]?)\s*((?:[^\]】()]|\([^()]*\))+)[\]】)]$/))) {
          const s = m[2].trim(), names = answerFrom(s, cur.choices) >= 0 || keyParts(s).length > 1;
          if (names) { setAnswer(s, n); return; }
          if (m[1] || bareAnswer(s)) { if (!cur.inline || (bareAnswer(s) && !bareAnswer(cur.inline))) cur.inline = s; return; }
        }
        if ((m = line.match(/^(?:[[【(]\s*(?:정답|답)\s*[\]】)]\s*[:：]?|정답\s*(?:은|는)?\s*[:：]?|답\s*(?:은|는)?\s*[:：]|답(?=\s*[①②③④\d]))\s*(.+)$/))
          && (/^[[【(]|^\S+\s*[:：]/.test(line) || isOX(m[1].split(/[\s(,.]/)[0]) || keyParts(m[1]).length > 1 || answerFrom(m[1], cur.choices.length ? cur.choices : ['', '', '', '']) >= 0)) { setAnswer(m[1].trim(), n); return; } // '정답을 고르세요'는 문제 글이다
        if ((m = line.match(/^(?:[[【(]\s*(?:해설|풀이|설명)\s*[\]】)]\s*[:：]?|(?:해설|풀이|설명)\s*(?:[:：]|$))\s*(.*)$/))) { cur.explanation = m[1]; lastExp = true; return; }
        if ((m = line.match(/^(?:[[【(]\s*힌트\s*[\]】)]\s*[:：]?|힌트\s*[:：])\s*(.+)$/))) { cur.hint = m[1]; return; }
        if ((m = line.match(/^(?:학습\s*)?목표\s*[:：]\s*(\d)$/))) { cur.goal = m[1]; return; }
        // 번호나 글자가 앞에 붙은 보기: 1부터 차례로 나올 때만 보기로 본다
        const mark = (m = line.match(/^\(?(\d{1,2})\)\s*(.+)$/)) ? 'paren' : (m = line.match(/^(\d{1,2})\.(?!\d)\s*(.+)$/)) ? 'dot' : (m = line.match(/^([A-Da-d])[.)]\s*(.+)$/)) ? 'letter' : '';
        if (mark && !isPrompt && cur.prompt && !(cur.answer && cur.choices.length) && (!cur.kind || cur.kind === mark)) {
          const at = mark === 'letter' ? 'ABCD'.indexOf(m[1].toUpperCase()) + 1 : Number(m[1]);
          if (at === cur.choices.length + 1 && at <= 4) { cur.gap = blank && at > 1; cur.kind = mark; cur.choices.push(m[2].trim()); return; }
          if (at === 5 && cur.choices.length === 4 && cur.no !== 4) { cur.problem = FIVE; return; }
        }
      }
      // 새 문항: '1.', '1)', '1번', '문제 1', '문제 1:', 'Q1)', '문제:' …
      m = line.match(/^(?:문제|문항|질문|Q)\s*[.]?\s*(\d{1,2})(?:\s*번)?(?:\s*[.):：–—-]\s*|\s+|$)(.*)$/i) || line.match(/^(\d{1,2})\s*(?:[.)]|번[.):：]?)\s*(\S.*)$/);
      if (m && !(cur && /^\d+\.\d/.test(line) && Number(m[1]) !== cur.no + 1)) { open(n, m[1], stripNo(m[2])); return; } // '1.5 m…'는 새 문항이 아니다
      if ((m = line.match(/^(?:문제|Q)\s*[:：]\s*(.+)$/i))) { open(n, 0, stripNo(m[1])); return; }
      if (cur && !cur.answer && /[①②③④]/.test(line)) {
        const at = line.search(/[①②③④]/);
        if (at > 0 && !cur.choices.length) cur.prompt += `${cur.prompt ? '\n' : ''}${line.slice(0, at).trim()}`;
        addCircled(line.slice(at));
        return;
      }
      if (cur && cur.answer && !cur.choices.length && CIRCLED.includes(line[0])) { addCircled(line); return; }
      if (cur && !cur.choices.length && !cur.answer) { cur.prompt += `${cur.prompt ? '\n' : ''}${line}`; return; }
      if (cur && afterExp && !/[①②③④]/.test(line)) { cur.explanation = `${cur.explanation || ''} ${line}`.trim(); lastExp = true; return; }
      if (cur && cur.answer) flush(); // 끝난 문항에 다음 문항의 보기나 정답이 섞이지 않게 한다
      if (!cur && /^\s*#/.test(rawLine)) { if (!out.title && !items.length) out.title = text(line, 80); return; } // 마크다운 제목
      errs.push([n, `${n}번째 줄을 이해하지 못했어요: "${line.slice(0, 30)}"`]);
    });
    flush();

    // 같은 번호의 문항 수와 정답 수가 다르면 어느 문항의 정답인지 알 수 없다 — 비워 두고 알린다
    // 번호가 1부터 다시 시작하면 앞의 것은 문항이 아니라 다른 목록일 수 있다 — 보기 없는 O/X는 더 헷갈린다
    const restarts = items.some((x, i) => i > 0 && x.no && x.no <= items[i - 1].no);
    for (const no of new Set(keys.map((k) => k[0]))) {
      const given = keys.filter((k) => k[0] === no).map((k) => k[1]);
      const same = items.some((x) => x.no) ? items.filter((x) => x.no === no) : items.slice(no - 1, no);
      let open = same.filter((x) => !x.answer);
      const full = open.filter((x) => x.choices.length); // 보기가 없으면 문항으로 잘못 읽은 제목이나 설명일 수 있다
      if (open.length > given.length || (full.length && !given.some((a) => isOX(a.split(/[\s(,.:]/)[0])))) open = full;
      const twice = same.some((x) => x.answer);
      if (restarts && open.some((x) => !x.choices.length)) for (const q of open) q.problem = q.problem || UNSURE;
      else if (!twice && open.length === given.length) open.forEach((q, i) => { q.answer = given[i]; });
      else if (!twice && open.length === 1 && new Set(given.map((a) => answerFrom(a, open[0].choices))).size === 1) open[0].answer = given[0];
      else for (const q of open) q.problem = q.problem || UNSURE;
      // 문항 밑의 정답과 끝의 정답표가 서로 다르다
      const at = (v) => answerFrom(v, same[0].choices.length ? same[0].choices : ['O', 'X']);
      if (twice && same.length === 1 && given.some((v) => at(v) !== at(same[0].answer))) same[0].problem = same[0].problem || UNSURE;
    }
    for (const q of items) {
      if (!q.choices.length && isOX(q.answer.split(/[\s(,.:]/)[0])) q.choices = ['O', 'X'];
      if (!q.problem && manyAnswers(q.answer, q.choices)) q.problem = MANY;
      // '정답: 3'이 3번 보기인지 보기 글 '3'인지 알 수 없으면 정하지 않는다 (표에서는 정답 칸이 따로 있어 번호다)
      const a = flat(q.answer), nth = /^[1-4]$/.test(a) ? Number(a) - 1 : q.kind === 'letter' && /^[A-D]$/i.test(a) ? 'ABCD'.indexOf(a.toUpperCase()) : -1;
      if (!q.problem && !q.row && nth >= 0 && nth < q.choices.length && q.choices.includes(a) && q.choices.indexOf(a) !== nth) q.problem = `정답 '${a}'만 보고는 몇 번 보기인지 알 수 없어요. 정답을 골라 주세요.`;
      const answerIndex = q.problem ? -1 : answerFrom(q.answer, q.choices);
      const v = normalizeQuestion({ ...q, answerIndex, objectiveIndex: /^\d$/.test(q.goal || '') ? Number(q.goal) - 1 : 0 }, MAX_OBJECTIVES);
      let p = q.problem || questionProblem(v);
      if (!q.problem && q.answer && answerIndex < 0 && p === '정답을 골라 주세요') p = UNSURE;
      if (p) errs.push([q.line, `${q.line}번째 줄: ${p}`]);
      if (v.prompt) out.questions.push(v);
    }
    out.errors = errs.sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    if (out.questions.length > MAX_QUESTIONS) {
      out.errors.push(`문항은 ${MAX_QUESTIONS}개까지예요. 뒤의 ${out.questions.length - MAX_QUESTIONS}개는 뺐어요.`);
      out.questions = out.questions.slice(0, MAX_QUESTIONS);
    }
    const last = Math.max(0, out.objectives.length - 1);
    for (const q of out.questions) q.objectiveIndex = Math.min(q.objectiveIndex, last);
    return out;
  }
  // 선생님이 쓰는 AI 대화창에 자료와 함께 붙여넣을 요청문. 답을 그대로 parsePaste에 넣을 수 있다.
  function aiPrompt({ count, grade, topic } = {}) {
    const n = clampInt(count, 3, MAX_QUESTIONS, 10);
    return [
      `아래(또는 첨부한) 수업 자료로 ${text(grade, 20) || '초등학생'}용 퀴즈를 만들어 주세요.${topic ? ` 주제: ${text(topic, 60)}` : ''}`,
      `- 학습목표 3개, 문항 ${n}개 (그중 2개 정도는 O/X)`,
      '- 자료에 있는 내용만 쓰고, 학생이 읽기 쉬운 짧은 문장으로',
      '- 힌트는 정답을 말하지 말고 생각할 방향만',
      '- 다른 설명 없이 아래 형식만 출력 (한 문항은 반드시 한 줄, 칸은 | 로 구분)',
      '',
      '제목: 퀴즈 제목',
      '목표1: ~할 수 있다',
      '목표2: ~할 수 있다',
      '목표3: ~할 수 있다',
      '문제 | 보기1 | 보기2 | 보기3 | 보기4 | 정답번호(1~4) | 해설 | 힌트 | 목표번호(1~3)',
      'O/X 문제 | O 또는 X | 해설 | 힌트 | 목표번호(1~3)',
      '',
      '--- 수업 자료 ---',
    ].join('\n');
  }

  // ---------- 퀴즈를 담은 링크 (실시간 연결이 없어도 풀 수 있게) ----------
  const toB64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const pipe = async (bytes, stream, max) => {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const parts = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (max && size > max) throw new Error('퀴즈 링크가 너무 커요.');
      parts.push(value);
    }
    const all = new Uint8Array(size); let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    return all;
  };
  async function encodeShare(quiz) {
    const v = validateQuiz(quiz).quiz;
    const slim = { i: quiz.id, t: v.title, o: v.objectives, q: v.questions.map((q) => [q.prompt, q.choices, q.answerIndex, q.explanation, q.hint, q.objectiveIndex, DIFFS.indexOf(q.difficulty)]) };
    const bytes = new TextEncoder().encode(JSON.stringify(slim));
    if (typeof CompressionStream === 'function') return 'z' + toB64(await pipe(bytes, new CompressionStream('deflate-raw')));
    return 'j' + toB64(bytes);
  }
  async function decodeShare(str) {
    const s = String(str || '');
    if (!/^[zj][A-Za-z0-9_-]+$/.test(s) || s.length > 60000) throw new Error('퀴즈 링크가 올바르지 않아요.');
    let bytes = fromB64(s.slice(1));
    if (s[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'), 200000);
    const d = JSON.parse(new TextDecoder().decode(bytes));
    const v = validateQuiz({ title: d.t, objectives: d.o, questions: (Array.isArray(d.q) ? d.q : []).map((q) => ({ prompt: q[0], choices: q[1], answerIndex: q[2], explanation: q[3], hint: q[4], objectiveIndex: q[5], difficulty: DIFFS[q[6]] })) });
    if (!v.ok) throw new Error('퀴즈 링크의 내용이 올바르지 않아요.');
    return { ...v.quiz, id: text(d.i, 60) || 'shared', status: 'live', source: 'teacher' };
  }

  return {
    POINTS, KILL_POINTS, KILLS_PER_MIN, BOSS_LEVEL, BOSS_GAP, MAX_LEVEL, GUN_COUNT, FEST_GAP, PRACTICE_DAILY_LIMIT, MAX_DEFENSE, MAX_QUESTIONS, MAX_OBJECTIVES,
    MAP_KEYS, DECOR_TYPES, COSMETIC_POOL, CODE_ALPHABET, GOAL_STEPS,
    xpOf, levelOf, xpForLevel: (level) => LEVEL_XP[clampInt(level, 1, MAX_LEVEL, 1) - 1], gunId, festSpot,
    newCode, cleanCode, cleanName, newInventory, ensureInventory, newStudent, ensureStudent, newSubmission, ensureSubmission,
    validateQuiz, needsReview, avatarKey, publicQuiz, hintFor, applyAnswer, applyPractice, applyKill,
    answersPayload, pendingPayload, editProblem, regrade, settlePending,
    leaderboardFrom, classGoal, liveView, insightsView, resultsCsv, sameNameLabels,
    parsePaste, aiPrompt, encodeShare, decodeShare,
  };
});
