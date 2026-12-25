// 공용 규칙(bq-core.js) 검사 — 서버와 정적 사이트가 함께 쓰는 채점·보상·집계·붙여넣기
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../public/js/bq-core.js');

const quiz = () => ({
  id: 'q1', title: 't', objectives: ['목표A', '목표B'], status: 'live', source: 'teacher',
  questions: [
    { type: 'mcq', prompt: 'p0', choices: ['a', 'b', 'c', 'd'], answerIndex: 1, explanation: 'e0', hint: '', objectiveIndex: 0, difficulty: 'easy' },
    { type: 'mcq', prompt: 'p1', choices: ['a', 'b', 'c', 'd'], answerIndex: 2, explanation: 'e1', hint: '생각해요', objectiveIndex: 1, difficulty: 'easy' },
    { type: 'ox', prompt: 'p2', choices: ['O', 'X'], answerIndex: 0, explanation: 'e2', hint: '', objectiveIndex: 1, difficulty: 'easy' },
  ],
});
const student = () => C.newStudent({ id: 's', secret: 'x', name: '하늘' });
const ans = (q, sub, st, qi, ci) => C.applyAnswer({ quiz: q, sub, student: st, questionIndex: qi, choiceIndex: ci, timeMs: 5000, now: 1 });

test('first miss gives a hint without the answer; second try earns less and never the full reward', () => {
  const q = quiz(), sub = C.newSubmission(1), st = student();
  const r1 = ans(q, sub, st, 0, 3).response;
  assert.equal(r1.retry, true); assert.equal(r1.done, false);
  assert.ok(!('answerIndex' in r1) && !('explanation' in r1));
  assert.equal(r1.eliminated.length, 2); assert.ok(!r1.eliminated.includes(1)); assert.ok(r1.eliminated.includes(3));
  assert.deepEqual(C.pendingPayload(q, sub)[0].eliminated, r1.eliminated);
  assert.equal(ans(q, sub, st, 0, 3).error.status, 400); // 지운 보기 다시 고르기 불가
  const r2 = ans(q, sub, st, 0, 1).response;
  assert.equal(r2.points, C.POINTS.second); assert.equal(r2.tries, 2); assert.equal(sub.answers[0].firstCorrect, false);
  assert.equal(ans(q, sub, st, 0, 1).error.status, 409);
  assert.equal(st.answered, 1); assert.equal(st.correct, 1);
});

test('teacher hint is shown as is and removes only the picked choice; O/X has no second try', () => {
  const q = quiz(), sub = C.newSubmission(1), st = student();
  const r = ans(q, sub, st, 1, 0).response;
  assert.equal(r.hint, '생각해요'); assert.deepEqual(r.eliminated, [0]);
  const ox = ans(q, sub, st, 2, 1).response;
  assert.equal(ox.done, true); assert.equal(ox.answerIndex, 0); assert.equal(st.points, 0);
});

test('points never go down, speed does not matter, kills are a separate score', () => {
  const q = quiz(), st = student();
  const slow = C.applyAnswer({ quiz: q, sub: C.newSubmission(1), student: st, questionIndex: 0, choiceIndex: 1, timeMs: 500000 }).response;
  assert.equal(slow.points, C.POINTS.first);
  const k = C.applyKill({ student: st, level: 1, now: 5 }).response;
  assert.equal(st.points, C.POINTS.first); assert.equal(k.battlePoints, 120); assert.equal(k.totalPoints, C.POINTS.first);
  for (let i = 0; i < 80; i++) C.applyKill({ student: st, level: 5, now: 6 });
  assert.equal(st.battlePoints, 120 + 59 * 10);
  assert.equal(C.applyKill({ student: st, level: 9 }).error.status, 400);
});

test('repairing a wrong answer in review pays once; daily reward limit also limits armour', () => {
  const q = quiz(), sub = C.newSubmission(1), st = student();
  assert.equal(C.applyPractice({ quiz: q, sub, student: st, questionIndex: 2, choiceIndex: 0, day: 'd' }).error.status, 409);
  ans(q, sub, st, 2, 1);
  const p = () => C.applyPractice({ quiz: q, sub, student: st, questionIndex: 2, choiceIndex: 0, day: 'd', rand: () => 0 }).response;
  const a = p(); assert.equal(a.points, C.POINTS.repair); assert.equal(a.repaired, true);
  const b = p(); assert.equal(b.points, 0);
  p(); const over = p();
  assert.equal(over.reward, null); assert.equal(st.defense, 3); assert.equal(st.repaired, 1);
});

test('completion needs every question done', () => {
  const q = quiz(), sub = C.newSubmission(1), st = student();
  ans(q, sub, st, 0, 1); ans(q, sub, st, 2, 0);
  assert.equal(ans(q, sub, st, 1, 0).response.completed, false);
  assert.equal(ans(q, sub, st, 1, 2).response.completed, true);
});

test('public quiz hides answers, explanations and hints', () => {
  const s = JSON.stringify(C.publicQuiz(quiz()));
  assert.ok(!/answerIndex|explanation|hint|생각해요/.test(s)); assert.ok(/objectiveIndex/.test(s));
});

test('regrade raises scores but never lowers them, and keeps the student totals in step', () => {
  const q = quiz(), a = C.newSubmission(1), b = C.newSubmission(1), sa = student(), sb = student();
  ans(q, a, sa, 0, 1); ans(q, b, sb, 0, 3);
  q.questions[0].answerIndex = 3;
  C.regrade(q, { a, b }, { a: sa, b: sb });
  assert.equal(sa.points, C.POINTS.first); assert.equal(sa.correct, 0); assert.equal(a.answers[0].correct, false);
  assert.equal(sb.points, C.POINTS.first); assert.equal(sb.correct, 1); assert.equal(sb.answered, 1); assert.deepEqual(b.pending, {});
});

test('a quiz with answers keeps its question and choice counts', () => {
  const q = quiz(); const less = { ...q, questions: q.questions.slice(1) };
  assert.ok(C.editProblem(q, less, true)); assert.equal(C.editProblem(q, less, false), null); assert.equal(C.editProblem(q, quiz(), true), null);
});

test('a quiz with answers keeps the order of questions and choices, but wording can change', () => {
  const q = quiz(), swapped = quiz(); [swapped.questions[0], swapped.questions[1]] = [swapped.questions[1], swapped.questions[0]];
  assert.match(C.editProblem(q, swapped, true), /순서/); assert.equal(C.editProblem(q, swapped, false), null);
  swapped.questions[1].prompt = 'p0 고침'; assert.match(C.editProblem(q, swapped, true), /순서/);
  const mixed = quiz(); mixed.questions[0].choices = ['b', 'a', 'c', 'd']; assert.match(C.editProblem(q, mixed, true), /보기 순서/);
  const words = quiz(); words.questions[0].prompt = 'p0 고침'; words.questions[0].choices = ['a', 'b', 'c', 'e']; words.questions[0].answerIndex = 3;
  assert.equal(C.editProblem(q, words, true), null);
});

test('avatars saved under an old name still load', () => {
  assert.equal(C.avatarKey('steve'), 'explorer'); assert.equal(C.avatarKey('fox'), 'fox'); assert.equal(C.avatarKey(''), 'explorer');
});

test('dropping a blank objective keeps every question on its own objective', () => {
  const v = C.validateQuiz({ ...quiz(), objectives: ['', '목표A', ' ', '목표B'], questions: quiz().questions.map((x, i) => ({ ...x, objectiveIndex: [1, 3, 2][i] })) });
  assert.deepEqual(v.quiz.objectives, ['목표A', '목표B']); assert.deepEqual(v.quiz.questions.map((x) => x.objectiveIndex), [0, 1, 0]);
});

test('understanding levels follow the rounded percent shown on screen', () => {
  const q = { ...quiz(), questions: Array.from({ length: 3 }, () => quiz().questions[0]) }, sub = C.newSubmission(1), st = student();
  ans(q, sub, st, 0, 1); ans(q, sub, st, 1, 3); ans(q, sub, st, 1, 1); ans(q, sub, st, 2, 3); ans(q, sub, st, 2, 1);
  const s = C.insightsView(q, [st], { s: sub }).perStudent[0]; // (1 + 0.7 + 0.7) / 3 — 컴퓨터 계산으로는 0.7999…
  assert.equal(Math.round(s.understanding * 100), 80); assert.equal(s.mastery, 'high');
});

test('insights use first tries, list common wrong picks and credit repaired mistakes', () => {
  const q = quiz(), a = C.newSubmission(1), b = C.newSubmission(1), sa = { ...student(), id: 'a', name: '가' }, sb = { ...student(), id: 'b', name: '나' };
  ans(q, a, sa, 0, 1); ans(q, b, sb, 0, 3); ans(q, b, sb, 0, 1);
  const v = C.insightsView(q, [sa, sb], { a, b });
  assert.equal(v.perQuestion[0].correctRate, 0.5); assert.equal(v.perQuestion[0].finalRate, 1);
  assert.deepEqual(v.perQuestion[0].commonWrong, { choiceIndex: 3, count: 1 });
  assert.equal(v.perQuestion[1].commonWrong, null); assert.equal(v.participation.participated, 2);
  const csv = C.resultsCsv(v, C.liveView(q, [{ ...sa, name: '=1+1' }, sb], { a, b }));
  assert.ok(csv.startsWith('\ufeff이름')); assert.ok(csv.includes('△(힌트)'));
  assert.ok(C.resultsCsv({ ...v, perStudent: [{ ...v.perStudent[0], name: '=1+1' }] }).includes("'=1+1"));
});

test('validateQuiz reports the question number; review is needed until the teacher saves', () => {
  const bad = C.validateQuiz({ title: '', objectives: ['', 'x'], questions: [{ prompt: 'ok', choices: ['a', 'a'], answerIndex: 0 }, { prompt: ' ', choices: ['a', 'b'], answerIndex: 0 }, { prompt: 'p', choices: ['a', 'b'] }] });
  assert.equal(bad.ok, false); assert.deepEqual(bad.errors.map((e) => e.index), [0, 1, 2]);
  assert.ok(C.validateQuiz(quiz()).ok); assert.equal(C.validateQuiz({ questions: [] }).ok, false);
  assert.ok(C.needsReview({ source: 'ai' })); assert.ok(!C.needsReview({ source: 'ai', reviewedAt: 1 })); assert.ok(!C.needsReview({ source: 'teacher' }));
});

test('paste: one line per question with | or tabs, O/X, table header and separators', () => {
  const p = C.parsePaste(['제목: 물의 여행', '목표1: 증발을 설명할 수 있다', '목표2: 응결을 설명할 수 있다',
    '| 문제 | 보기1 | 보기2 | 보기3 | 보기4 | 정답 | 해설 |', '|---|---|---|---|---|---|---|',
    '1. 물이 수증기로 변하는 현상은? | 증발 | 응결 | 응고 | 융해 | 1 | 해설 | 빨래 | 2',
    '구름은 물방울이다. | O | 맞아요 | 하늘 | 9', 'a?\tx\ty\tz\tw\t③\t해설'].join('\n'));
  assert.deepEqual(p.errors, []); assert.equal(p.title, '물의 여행'); assert.equal(p.objectives.length, 2); assert.equal(p.questions.length, 3);
  assert.equal(p.questions[0].prompt, '물이 수증기로 변하는 현상은?'); assert.equal(p.questions[0].objectiveIndex, 1); assert.equal(p.questions[0].hint, '빨래');
  assert.equal(p.questions[1].type, 'ox'); assert.equal(p.questions[1].answerIndex, 0); assert.equal(p.questions[1].objectiveIndex, 1);
  assert.equal(p.questions[2].answerIndex, 2);
});

test('paste: several lines per question', () => {
  const p = C.parsePaste('1. 수도는?\n① 부산 ② 서울 ③ 대구 ④ 인천\n정답: ②\n해설: 서울입니다\n힌트: 한강\n\n2. 해는 동쪽에서 뜬다.\n정답: O\n3번 고르세요\n1) 가\n2) 나\n3) 다\n정답: 3번');
  assert.deepEqual(p.errors, []); assert.deepEqual(p.questions.map((q) => q.answerIndex), [1, 0, 2]); assert.equal(p.questions[0].hint, '한강');
  assert.equal(p.questions[2].prompt, '고르세요');
});

test('paste: problems are named by line and more than 20 questions are cut with a message', () => {
  assert.equal(C.parsePaste('문제? | a | b | c | d | 7 | x').errors.length, 1);
  assert.match(C.parsePaste('안녕하세요').errors[0], /1번째 줄/);
  const many = C.parsePaste(Array.from({ length: 23 }, (_, i) => `문제${i}? | O | x`).join('\n'));
  assert.equal(many.questions.length, 20); assert.equal(many.errors.length, 1);
  assert.ok(C.aiPrompt({ count: 99 }).includes('문항 20개'));
});

test('quiz link keeps the whole quiz and rejects broken input', async () => {
  const q = quiz(); const s = await C.encodeShare(q); const back = await C.decodeShare(s);
  assert.equal(back.id, 'q1'); assert.deepEqual(back.questions, C.validateQuiz(q).quiz.questions);
  await assert.rejects(C.decodeShare('zzzz')); await assert.rejects(C.decodeShare('<script>'));
});

test('class goal steps, leaderboard cleaning and class codes', () => {
  assert.deepEqual(C.classGoal(0), { total: 0, stage: 0, prev: 0, next: 10, pct: 0 });
  assert.equal(C.classGoal(10).stage, 1); assert.equal(C.classGoal(5000).pct, 100);
  const lb = C.leaderboardFrom([{ id: 1, name: '<b>', points: '5', correct: 1, repaired: 1 }, { id: 2, name: 'x', points: '<img>' }]);
  assert.equal(lb.rankings[0].points, 5); assert.equal(lb.rankings[1].points, 0); assert.equal(lb.classCorrect, 2);
  for (let i = 0; i < 50; i++) assert.match(C.newCode(), /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal(C.cleanName('  하늘   이  '), '하늘 이');
});
