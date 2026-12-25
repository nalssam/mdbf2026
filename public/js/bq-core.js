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
  const KILL_POINTS = { 1: 120, 2: 70, 3: 40, 4: 22, 5: 10 }; // 사냥 점수(배움 포인트와 별개)
  const KILLS_PER_MIN = 60;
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
  // 정답을 고친 뒤 다시 채점한다. 포인트는 올라가기만 한다. 반환: 바뀐 답안 수
  function regrade(quiz, submissions, studentsById) {
    let changed = 0;
    for (const [sid, sub] of Object.entries(submissions || {})) {
      ensureSubmission(sub);
      const st = studentsById[sid];
      quiz.questions.forEach((q, qi) => {
        const p = sub.pending[qi];
        if (p && p.firstChoice === q.answerIndex) {
          delete sub.pending[qi];
          sub.answers[qi] = { choiceIndex: p.firstChoice, correct: false, points: 0, timeMs: p.timeMs || 0, at: Date.now(), tries: 1, firstChoice: p.firstChoice, firstCorrect: false, repaired: false };
          if (st) { ensureStudent(st); st.answered += 1; }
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
    const subs = submissions || {};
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
    const subs = submissions || {};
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
        mastery: masteryOf(understanding),
        objectives: quiz.objectives.map((_, oi) => {
          const mine = list.filter(([qi]) => (quiz.questions[qi].objectiveIndex || 0) === oi);
          return { answered: mine.length, rate: mine.length ? mine.reduce((t, [, a]) => t + credit(a), 0) / mine.length : null };
        }),
      };
    }).sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name), 'ko'));

    const participated = perStudent.filter((s) => s.answered > 0);
    const totalAnswered = perQuestion.reduce((t, q) => t + q.answered, 0);
    const avgAccuracy = totalAnswered ? perQuestion.reduce((t, q) => t + q.firstCorrect, 0) / totalAnswered : null;
    const masteryCounts = { high: 0, mid: 0, low: 0, none: 0 };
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
      const names = perStudent.filter((s) => s.mastery === 'low').map((s) => s.name);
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
      rows.push([s.name, { high: '완전 학습', mid: '보통', low: '보충 필요', none: '미참여' }[s.mastery], s.answered, s.correct, s.firstCorrect, s.repaired, s.points,
        ...insights.perQuestion.map((q) => { const a = ans[q.index]; return !a ? '' : a.firstCorrect ? '○' : a.repaired ? '고침' : a.correct ? '△(힌트)' : '×'; }),
        ...s.objectives.map((o) => (o.rate == null ? '' : `${Math.round(o.rate * 100)}%`))]);
    }
    return '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  // ---------- 문제 붙여넣기 ----------
  const CIRCLED = '①②③④';
  function answerFrom(raw, choices) {
    const s = String(raw || '').trim();
    if (choices.length === 2 && /^[oOxX○×]$/.test(s)) return /^[oO○]$/.test(s) ? 0 : 1;
    const c = CIRCLED.indexOf(s[0]);
    if (c >= 0 && c < choices.length) return c;
    const same = choices.indexOf(s);
    if (same >= 0) return same;
    const m = s.match(/^\(?([1-4])\)?\s*번?$/) || s.match(/^\(?([1-4])\)?[.)번\s]/);
    if (m && Number(m[1]) <= choices.length) return Number(m[1]) - 1;
    const l = s.match(/^([A-Da-d])[.)]?$/);
    if (l) { const i = 'ABCD'.indexOf(l[1].toUpperCase()); if (i < choices.length) return i; }
    return -1;
  }
  const isOX = (s) => /^[oOxX○×]$/.test(String(s || '').trim());
  const stripNo = (s) => s.replace(/^\s*(?:문제\s*)?(?:Q\s*)?\d{1,2}\s*(?:[.)]|번[.)]?)\s+/i, '').trim();

  // 한 줄 형식(| 또는 탭 구분, 표 계산 프로그램에서 복사)과 여러 줄 형식(1. 문제 / ① 보기 / 정답: / 해설: / 힌트:)을 모두 읽는다
  function parsePaste(input) {
    const out = { title: '', objectives: [], questions: [], errors: [] };
    const lines = String(input || '').replace(/\r\n?/g, '\n').split('\n');
    let cur = null;
    const push = (q, lineNo) => {
      const n = normalizeQuestion(q, MAX_OBJECTIVES);
      const p = questionProblem(n);
      if (p) out.errors.push(`${lineNo}번째 줄: ${p}`);
      if (n.prompt) out.questions.push(n);
    };
    const flush = () => {
      if (!cur) return;
      const q = cur; cur = null;
      if (!q.choices.length && isOX(q.answer)) q.choices = ['O', 'X'];
      push({ ...q, answerIndex: answerFrom(q.answer, q.choices) }, q.line);
    };
    lines.forEach((rawLine, i) => {
      const line = rawLine.trim();
      if (!line || /^```/.test(line)) return;
      let m;
      if ((m = line.match(/^제목\s*[:：]\s*(.+)$/))) { out.title = text(m[1], 80); return; }
      if ((m = line.match(/^(?:학습\s*)?목표\s*\d*\s*[:：]\s*(.+)$/)) && (!cur || !/^\d$/.test(m[1].trim()))) { flush(); if (out.objectives.length < MAX_OBJECTIVES) out.objectives.push(text(m[1], 160)); return; }
      const sep = rawLine.includes('\t') ? '\t' : line.includes('|') ? '|' : null;
      if (sep) {
        let cells = (sep === '|' ? line.replace(/^\|/, '').replace(/\|$/, '') : rawLine).split(sep).map((c) => c.trim());
        if (cells.every((c) => /^:?-{2,}:?$/.test(c) || !c)) return; // 마크다운 표 구분선
        if (/^(문제|문항|질문)$/.test(cells[0]) || (/^(번호|#)$/.test(cells[0]))) return; // 머리글
        if (/^\d{1,2}$/.test(cells[0]) && cells.length > 3) cells = cells.slice(1); // 번호 열
        if (cells.length >= 2) {
          flush();
          const prompt = stripNo(cells[0]);
          let choices, rest;
          if (isOX(cells[1]) && isOX(cells[2]) && cells.length >= 4) { choices = ['O', 'X']; rest = cells.slice(3); }
          else if (isOX(cells[1]) && !(cells.length >= 6 && answerFrom(cells[5], cells.slice(1, 5)) >= 0)) { choices = ['O', 'X']; rest = cells.slice(1); }
          else { choices = cells.slice(1, 5); rest = cells.slice(5); }
          push({
            prompt, choices, answerIndex: answerFrom(rest[0], choices), explanation: rest[1], hint: rest[2],
            objectiveIndex: /^\d$/.test(rest[3] || '') ? Number(rest[3]) - 1 : 0,
          }, i + 1);
          return;
        }
      }
      if (cur && (m = line.match(/^(?:정답|답)\s*[:：]?\s*(.+)$/))) { cur.answer = m[1].trim(); return; }
      if (cur && (m = line.match(/^(?:해설|풀이|설명)\s*[:：]\s*(.+)$/))) { cur.explanation = m[1]; return; }
      if (cur && (m = line.match(/^힌트\s*[:：]\s*(.+)$/))) { cur.hint = m[1]; return; }
      if (cur && (m = line.match(/^(?:학습\s*)?목표\s*[:：]\s*(\d)$/))) { cur.objectiveIndex = Number(m[1]) - 1; return; }
      if (cur && /[①②③④]/.test(line)) {
        for (const part of line.split(/(?=[①②③④])/)) if (CIRCLED.includes(part[0])) cur.choices.push(part.slice(1).trim());
        return;
      }
      if (cur && (m = line.match(/^(?:\(?[1-4]\)|[A-Da-d][.)])\s*(.+)$/))) { cur.choices.push(m[1].trim()); return; }
      if (/^(?:문제\s*)?(?:Q\s*)?\d{1,2}\s*(?:[.]|번[.)]?)\s*\S/i.test(line) || /^(?:문제|Q)\s*[:：]/i.test(line)) {
        flush();
        cur = { line: i + 1, prompt: stripNo(line.replace(/^(?:문제|Q)\s*[:：]\s*/i, '')).replace(/^\d{1,2}\s*[.번]\s*/, ''), choices: [], answer: '' };
        return;
      }
      if (cur && !cur.choices.length && !cur.answer) { cur.prompt += `\n${line}`; return; }
      out.errors.push(`${i + 1}번째 줄을 이해하지 못했어요: "${line.slice(0, 30)}"`);
    });
    flush();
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
    POINTS, KILL_POINTS, KILLS_PER_MIN, PRACTICE_DAILY_LIMIT, MAX_DEFENSE, MAX_QUESTIONS, MAX_OBJECTIVES,
    MAP_KEYS, DECOR_TYPES, COSMETIC_POOL, CODE_ALPHABET, GOAL_STEPS,
    newCode, cleanCode, cleanName, newInventory, ensureInventory, newStudent, ensureStudent, newSubmission, ensureSubmission,
    validateQuiz, needsReview, avatarKey, publicQuiz, hintFor, applyAnswer, applyPractice, applyKill,
    answersPayload, pendingPayload, editProblem, regrade,
    leaderboardFrom, classGoal, liveView, insightsView, resultsCsv,
    parsePaste, aiPrompt, encodeShare, decodeShare,
  };
});
