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

test('the giant pays 200 at most once a minute, apart from the zombie limit', () => {
  const st = student(), T = 1_000_000;
  const kill = (level, now) => C.applyKill({ student: st, level, now }).response.points;
  for (let i = 0; i < C.KILLS_PER_MIN; i++) kill(5, T);
  assert.equal(kill(5, T), 0);
  assert.equal(kill(6, T), 200, 'a pupil who hunted a lot still gets the boss reward');
  assert.equal(kill(6, T + 59_999), 0);
  assert.equal(kill(6, T + 60_000), 200);
  assert.equal(kill(6, T - 999_999), 200, 'a tablet clock that jumps back does not block it for long');
  assert.equal(st.battlePoints, C.KILLS_PER_MIN * 10 + 600);
  const fresh = student();
  C.applyKill({ student: fresh, level: 6, now: T });
  assert.equal(C.applyKill({ student: fresh, level: 1, now: T }).response.points, 120);
});

test('levels: from 1 to 100, hunting alone cannot outrun learning', () => {
  assert.deepEqual([C.levelOf(0, 0), C.levelOf(undefined, null), C.levelOf(-50, 'x'), C.levelOf(NaN, Infinity)], [1, 1, 1, 1]);
  assert.equal(C.levelOf(1e9, 0), 100);
  assert.equal(C.levelOf(0, 1e9), C.levelOf(200, 0), 'without learning points only 400 battle points count, by half');
  for (let lv = 2; lv <= 100; lv++) {
    assert.equal(C.levelOf(C.xpForLevel(lv), 0), lv);
    assert.equal(C.levelOf(C.xpForLevel(lv) - 1, 0), lv - 1);
  }
});

test('bq-core and game/growth.js use the same level formula', async () => {
  const G = await import('../public/js/game/growth.js');
  for (let lv = 1; lv <= 100; lv++) assert.equal(C.xpForLevel(lv), G.xpForLevel(lv), `xp for level ${lv}`);
  for (let p = 0; p <= 40000; p += 37) for (const b of [0, 10, 399, p, p + 400, p + 401, 99999]) {
    assert.equal(C.xpOf(p, b), G.xpOf(p, b));
    assert.equal(C.levelOf(p, b), G.levelOf(p, b), `points ${p}, battle ${b}`);
  }
});

test('gun ids and firework places from other screens are checked', () => {
  assert.deepEqual([1, 8, 0, 9, 2.5, '3', null, undefined].map(C.gunId), [1, 8, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(C.festSpot({ x: 1.239, y: 40, z: -3, extra: 1 }), { x: 1.24, y: 40, z: -3 });
  for (const p of [null, {}, { x: '1', y: 2, z: 3 }, { x: NaN, y: 1, z: 1 }, { x: 1, y: Infinity, z: 1 }, { x: 101, y: 1, z: 1 }, { x: 1, y: 1 }]) assert.equal(C.festSpot(p), null);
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

test('paste: an answer number is the position, also when the choices are numbers', () => {
  const p = C.parsePaste('7 - 4는? | 1 | 2 | 4 | 3 | 4 | 설명\n가장 큰 수는? | 5 | 7 | 9 | 100 | 100 | x\n2+2는? | ① 3 | ② 4 | ③ 5 | ④ 6 | ② | x');
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.questions.map((q) => q.choices[q.answerIndex]), ['3', '100', '4']);
  // 여러 줄 형식에서 '정답: 4'가 번호인지 글인지 헷갈리면 비워 두고 알린다
  const m = C.parsePaste('1. 7 - 3은?\n① 4 ② 2 ③ 1 ④ 3\n정답: 4\n\n2. 7 - 3은?\n① 4 ② 2 ③ 1 ④ 3\n정답: 1번');
  assert.deepEqual(m.questions.map((q) => q.answerIndex), [-1, 0]);
  assert.equal(m.errors.length, 1); assert.match(m.errors[0], /1번째 줄: .*정답을 골라 주세요/);
});

test('paste: an AI answer decorated with markdown is read', () => {
  const p = C.parsePaste(['### 물의 상태 퀴즈', '', '**1. 물이 얼면 무엇이 되나요?**', '- ① 얼음', '- ② 수증기', '- ③ 구름', '- ④ 바람', '', '**정답: ①**', '**해설:** 물이 얼면 얼음이 돼요.', '그래서 딱딱해요.', '', '---', '',
    '### 문제 2', '물이 끓으면?', '1. 얼음', '2. 수증기', '3. 구름', '4. 바람', '✅ **정답:** 2번', '',
    '문제 3 - 셋째는?', 'A) 가', 'B) 나', 'C) 다', '정답은 ③번입니다.', 'Q4) 넷째는?', '1) 가', '2) 나', '3) 다', '4) 라', '[정답] ④', '[해설] 라예요',
    '5) 얼음은 액체이다.', '정답: X (얼음은 고체예요)', '| **물은 끓는다** | ⭕ | 맞아요 |', '6. 빈칸 ____은 ____이다.', '① 가 ② 나', '정답: ①'].join('\n'));
  assert.deepEqual(p.errors, []);
  assert.equal(p.title, '물의 상태 퀴즈');
  assert.deepEqual(p.questions.map((q) => q.answerIndex), [0, 1, 2, 3, 1, 0, 0]);
  assert.deepEqual(p.questions.map((q) => q.choices.length), [4, 4, 3, 4, 2, 2, 2]);
  assert.deepEqual(p.questions.slice(0, 4).map((q) => q.prompt), ['물이 얼면 무엇이 되나요?', '물이 끓으면?', '셋째는?', '넷째는?']);
  assert.equal(p.questions[0].explanation, '물이 얼면 얼음이 돼요. 그래서 딱딱해요.');
  assert.equal(p.questions[6].prompt, '빈칸 ____은 ____이다.', 'blanks are not bold marks');
});

test('paste: one question never takes the answer or choices of another', () => {
  const p = C.parsePaste('1. 문제A\n① 가 ② 나 ③ 다 ④ 라\n정답: ①\n다음 중 큰 것은?\n① 마 ② 바 ③ 사 ④ 아\n정답: ②');
  assert.equal(p.questions.length, 1); assert.equal(p.questions[0].answerIndex, 0); assert.equal(p.questions[0].choices.length, 4);
  assert.match(p.errors[0], /4번째 줄/);
  const n = C.parsePaste('1) 첫째\n① 가 ② 나\n정답: ①\n2) 둘째\n① 다 ② 라\n정답: ②');
  assert.deepEqual(n.errors, []); assert.deepEqual(n.questions.map((q) => q.answerIndex), [0, 1]);
  const many = C.parsePaste('1. 고체를 모두 고르면?\n① 얼음 ② 돌 ③ 물 ④ 공기\n정답: ①, ②');
  assert.equal(many.questions[0].answerIndex, -1); assert.match(many.errors[0], /정답이 여러 개예요/);
  const key = C.parsePaste('1. 가?\n① a ② b\n2. 나?\n① a ② b\n\n정답\n1. ②\n2. ①');
  assert.deepEqual(key.errors, []); assert.deepEqual(key.questions.map((q) => q.answerIndex), [1, 0]);
});

test('paste: five choices are reported, three choices and spreadsheet O/X rows keep their columns', () => {
  const five = C.parsePaste('물이 얼면? | 얼음 | 수증기 | 구름 | 바람 | 소금 | 5 | 해설\n1. 물은?\n① 가 ② 나 ③ 다 ④ 라 ⑤ 마\n정답: ⑤');
  assert.equal(five.errors.length, 2); for (const e of five.errors) assert.match(e, /보기는 4개까지예요/);
  const t = C.parsePaste('번호\t문제\t보기1\t보기2\t보기3\t보기4\t정답\t해설\n1\t셋 중에?\t가\t나\t다\t\t2\t나예요\n2\t물은 끓는다.\tO\t\t\t\t\t맞아요\n3\t"두 줄\n문제"\t가\t나\t다\t라\t4\t끝');
  assert.equal(t.questions.length, 3); assert.equal(t.questions[1].explanation, '맞아요'); assert.equal(t.questions[2].prompt, '두 줄 문제'); assert.equal(t.questions[2].answerIndex, 3);
  const three = C.parsePaste('물이 얼면? | 얼음 | 수증기 | 구름 | 1 | 얼면 얼음 | 힌트\n지구는 둥글다 | 맞다 | 틀리다 | 1 | 둥글어요');
  assert.deepEqual(three.errors, []); assert.deepEqual(three.questions.map((q) => [q.choices.length, q.answerIndex]), [[3, 0], [2, 0]]); assert.equal(three.questions[0].hint, '힌트');
});

test('regrade: a repaired answer that becomes correct is not counted twice', () => {
  const q = quiz(), a = C.newSubmission(1), sa = student();
  ans(q, a, sa, 2, 1);
  C.applyPractice({ quiz: q, sub: a, student: sa, questionIndex: 2, choiceIndex: 0, day: 'd', rand: () => 0 });
  assert.deepEqual([sa.correct, sa.repaired], [0, 1]);
  q.questions[2].answerIndex = 1;
  C.regrade(q, { a }, { a: sa });
  assert.deepEqual([sa.correct, sa.repaired, a.answers[2].repaired], [1, 0, false]);
});

test('one answer is too little to judge understanding, unless the quiz has one question', () => {
  const q = quiz(), sub = C.newSubmission(1), st = { ...student(), id: 's', name: '가' };
  ans(q, sub, st, 2, 1);
  const v = C.insightsView(q, [st], { s: sub });
  assert.equal(v.perStudent[0].mastery, 'few'); assert.equal(v.masteryCounts.few, 1); assert.equal(v.masteryCounts.low, 0);
  assert.ok(!v.notes.some((n) => n.includes('도움이 필요한 학생'))); assert.ok(C.resultsCsv(v).includes('자료 부족'));
  assert.equal(C.insightsView({ ...q, questions: [q.questions[2]] }, [st], { s: { ...sub, answers: { 0: sub.answers[2] } } }).perStudent[0].mastery, 'low');
});

test('pupils with the same nickname are told apart in the teacher notes', () => {
  const q = quiz(), subs = {};
  const students = [['b', 20], ['a', 10]].map(([id, joinedAt]) => ({ ...C.newStudent({ id, secret: 'x', name: '민준' }), joinedAt }));
  for (const st of students) { const sub = subs[st.id] = C.newSubmission(1); for (const qi of [0, 1, 2]) for (const ci of st.id === 'a' ? [q.questions[qi].answerIndex] : [0, 1, 2, 3].filter((c) => c !== q.questions[qi].answerIndex)) ans(q, sub, st, qi, ci); }
  assert.ok(C.insightsView(q, students, subs).notes.some((n) => n.includes('도움이 필요한 학생: 민준 (2)')));
  assert.deepEqual([...C.sameNameLabels(students)], [['b', '민준 (2)']]);
});

test('퀴즈가 끝나면 다시 고르던 문항은 한 번에 틀린 답으로 남고, 복습으로 고칠 수 있다', () => {
  const quiz = { id: 'q', status: 'live', title: '끝', objectives: ['목표'], questions: [
    { type: 'mcq', prompt: '하나?', choices: ['가', '나', '다', '라'], answerIndex: 0, hint: '도움', explanation: '설명', objectiveIndex: 0 },
    { type: 'mcq', prompt: '둘?', choices: ['가', '나', '다', '라'], answerIndex: 1, explanation: '설명', objectiveIndex: 0 },
  ] };
  const student = C.newStudent({ id: 's', secret: 'x', name: '하늘', avatar: 'fox' });
  const sub = C.newSubmission(1);
  C.applyAnswer({ quiz, sub, student, questionIndex: 0, choiceIndex: 2, timeMs: 700 });
  const subs = { s: sub };
  // 진행 중에는 '다시 푸는 중', 끝나면 아직 정리되지 않은 기록도 결과에서 틀린 답으로 보인다
  assert.equal(C.liveView(quiz, [student], subs).students[0].answers[0], null);
  assert.equal(C.insightsView({ ...quiz, status: 'closed' }, [student], subs, []).perQuestion[0].answered, 1);
  assert.deepEqual(Object.keys(sub.answers), [], '결과를 봐도 저장된 기록은 바뀌지 않는다');

  assert.equal(C.settlePending(quiz, sub, student, 5), 1);
  assert.equal(C.settlePending(quiz, sub, student, 5), 0);
  assert.deepEqual(sub.pending, {});
  assert.deepEqual([sub.answers[0].correct, sub.answers[0].choiceIndex, sub.answers[0].timeMs, sub.answers[0].at, sub.completedAt], [false, 2, 700, 5, null]);
  assert.deepEqual([student.answered, student.correct, student.points], [1, 0, 0]);
  const fix = C.applyPractice({ quiz, sub, student, questionIndex: 0, choiceIndex: 0, day: 'd', rand: () => 0 });
  assert.equal(fix.response.repaired, true);
});

// ---------- 붙여넣기: 정답을 잘못 정하지 않는다 ----------
const THREE = '1. 수도는?\n① 서울 ② 부산 ③ 대구 ④ 인천\n2. 가장 큰 섬은?\n① 독도 ② 제주도 ③ 거제도 ④ 강화도\n3. 세종이 만든 것은?\n① 거북선 ② 한글 ③ 측우대 ④ 첨성대\n';
const keysOf = (p) => p.questions.map((q) => q.answerIndex);
// 정답이 비어 있는 문항은 모두 그 문항의 줄 번호로 알려야 한다
const flagged = (p, line) => p.errors.some((e) => e.startsWith(`${line}번째 줄:`));

test('paste: an answer key written in words is matched to the choices of its own question', () => {
  for (const key of ['정답\n1. 서울\n2. 제주도\n3. 한글', '## 정답\n\n1. 서울\n2. 제주도\n3. 한글', '정답\n1번: 서울\n2번: 제주도\n3번: 한글', '정답: 1. 서울 2. 제주도 3. 한글',
    '정답 1. 서울, 2. 제주도, 3. 한글', '정답\n1. ① 서울\n2. ② 제주도\n3. ② 한글', '정답\n1-① 2-② 3-②', '정답: 1번 ①, 2번 ②, 3번 ②', '정답\n1. ① (한강이 흘러요)\n2. ②\n3. ②', '정답\n1.1 2.2 3.2']) {
    const p = C.parsePaste(THREE + key);
    assert.deepEqual([keysOf(p), p.errors], [[0, 1, 1], []], key);
  }
  const dec = C.parsePaste('1. 1.5+2는?\n① 3.5 ② 4\n2. 2+2는?\n① 3 ② 4\n3. 길이는?\n① 5 m ② 1 m\n정답\n1. 3.5\n2. ②\n3. 1 m');
  assert.deepEqual([keysOf(dec), dec.errors], [[0, 1, 1], []], 'decimals and units are not choice numbers');
});

test('paste: a key that cannot be read for sure stays empty and is flagged', () => {
  const none = C.parsePaste(`${THREE}정답\n1. 광주\n2. 울릉도\n3. 훈민정음`);
  assert.deepEqual(keysOf(none), [-1, -1, -1]);
  for (const line of [1, 3, 5]) assert.ok(flagged(none, line), `line ${line}`);
  const one = (s) => C.parsePaste(`1. 큰 섬은?\n① 독도 ② 제주도 ③ 거제도\n${s}`);
  for (const s of ['정답: ① 제주도', '정답: 1번 제주도', '정답: 1. 제주도', '정답\n1. 울릉도', '정답: 1. 울릉도', '정답: ②\n\n정답\n1. ③']) {
    const p = one(s);
    assert.equal(p.questions[0].answerIndex, -1, s); assert.ok(flagged(p, 1), s);
  }
  for (const s of ['정답: ② 제주도', '정답: 2번 (가장 커요)', '정답: 2. 제주도', '정답: 제주도', '정답\n2. 제주도', '정답: 1. ②', '정답: ②\n\n정답\n1. ②']) assert.deepEqual([keysOf(one(s)), one(s).errors], [[1], []], s);
  const half = C.parsePaste('1. 무게는?\n① 5 kg ② 2 kg ③ 3.5 kg\n정답: 3.5킬로');
  assert.equal(half.questions[0].answerIndex, -1); assert.ok(flagged(half, 1));
  const extra = C.parsePaste(`${THREE}정답\n1. ①\n2. ②\n3. ②\n4. ③`);
  assert.deepEqual(keysOf(extra), [0, 1, 1]); assert.match(extra.errors[0], /4번 정답에 맞는 문항을 찾지 못했어요/);
});

test('paste: an answer line under each question stays with that question', () => {
  const p = C.parsePaste('1. 수도는?\n① 부산 ② 서울\n정답\n2. 서울\n\n2. 섬은?\n① 독도 ② 울산\n정답\n1. 독도\n\n3. 꽃은?\n① 돌 ② 장미\n정답\n②');
  assert.deepEqual([keysOf(p), p.errors], [[1, 0, 1], []]);
});

test('paste: numbered learning goals never become questions or choices', () => {
  const key = '정답\n1. ①\n2. ②\n3. ②';
  for (const head of ['## 학습목표\n1. 수도를 안다.\n2. 섬을 안다.\n\n## 문제\n', '학습목표\n1. 수도를 안다.\n2. 섬을 안다.\n\n문제\n', '## 1. 학습 목표 (2개)\n1) 수도를 안다.\n2) 섬을 안다.\n## 2. 문제\n', '[학습목표]\n1. 수도를 안다.\n2. 섬을 안다.\n\n']) {
    const p = C.parsePaste(head + THREE + key);
    assert.deepEqual([keysOf(p), p.errors, p.objectives], [[0, 1, 1], [], ['수도를 안다.', '섬을 안다.']], head);
    assert.deepEqual(p.questions.map((q) => [q.prompt, q.choices.length]), [['수도는?', 4], ['가장 큰 섬은?', 4], ['세종이 만든 것은?', 4]], head);
  }
  // 모르는 제목 아래의 목록은 문항으로 읽히더라도 진짜 문항을 망가뜨리지 않는다
  const other = C.parsePaste(`## 오늘 이야기\n1. 물이 돈다.\n2. 비가 온다.\n\n## 퀴즈 풀기\n${THREE}${key}`);
  assert.deepEqual(other.questions.slice(-3).map((q) => [q.prompt, q.choices.length, q.answerIndex]), [['수도는?', 4, 0], ['가장 큰 섬은?', 4, 1], ['세종이 만든 것은?', 4, 1]]);
  const plain = C.parsePaste('문제 1\n수도는?\n1. 서울\n2. 부산\n정답: 1\n문제 2\n섬은?\n1) 울산 2) 독도\n정답: 2');
  assert.deepEqual([keysOf(plain), plain.errors], [[0, 1], []]);
});

test('parsePaste: answers listed without numbers never give the last question a key, and leave nothing behind', () => {
  const three = '1. 수도는?\n① 부산\n② 서울\n2. 섬은?\n① 독도\n② 제주도\n3. 글자는?\n① 한자\n② 한글\n';
  for (const key of ['정답\n①\n②\n②', '정답\n1\n2\n2', '정답\n- ①\n- ②\n- ②', '정답\n① ②', '정답\n①, ②, ②', '정답: 1 2 2']) {
    const r = C.parsePaste(three + key);
    assert.deepEqual(r.questions.map((q) => [q.choices.length, q.answerIndex]), [[2, -1], [2, -1], [2, -1]], key);
    assert.equal(r.errors.length, 3, key);
  }
  for (const key of ['정답: O X X', '정답\nO\nX\nX', '정답\nO X X']) {
    const r = C.parsePaste('1. 해는 동쪽에서 뜬다\n2. 물은 위로 흐른다\n3. 고래는 물고기다\n' + key);
    assert.deepEqual(r.questions.map((q) => [q.prompt, q.answerIndex]), [['해는 동쪽에서 뜬다', -1], ['물은 위로 흐른다', -1], ['고래는 물고기다', -1]], key);
  }
  // '3번 보기, 글은 4'는 답 목록이 아니다
  assert.equal(C.parsePaste('1. 3+1은?\n1) 2\n2) 3\n3) 4\n정답: 3 4').questions[0].answerIndex, 2);
});

test('parsePaste: an answer in brackets is read and never stays in the question or the choices', () => {
  const r = C.parsePaste('1. 섬은?\n① 독도\n② 제주도\n(정답: ②)\n2. 수도는? (정답: ②)\n① 부산\n② 서울\n3. 해는 동쪽에서 뜬다 (정답: O)');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.questions.map((q) => [q.prompt, q.choices, q.answerIndex]), [
    ['섬은?', ['독도', '제주도'], 1], ['수도는?', ['부산', '서울'], 1], ['해는 동쪽에서 뜬다', ['O', 'X'], 0]]);
  const two = C.parsePaste('1. 섬은? (정답: ②)\n① 독도\n② 제주도\n정답: ①');
  assert.deepEqual([two.questions[0].answerIndex, two.errors.length], [-1, 1], 'two different answers are left to the teacher');
});

test('parsePaste: notes and blanks in brackets are not answers, and real answers are still read', () => {
  const key = (s) => C.parsePaste(s);
  const four = '① 서울 ② 부산 ③ 대구 ④ 인천\n';
  for (const s of [`1. 수도는?\n(정답은 1개입니다.)\n${four}정답: ①`, `1. 수도는? (답: ____)\n${four}정답: ①`, `1. 수도는? (정답: 1개)\n${four}정답\n1. ①`,
    '1. 수도는?\n(답은 하나만 고르세요)\n1) 서울\n2) 부산\n3) 대구\n4) 인천\n정답: 1', '1. 수도는?\n(정답: 1)\n1) 서울\n2) 부산\n3) 대구\n4) 인천', `1. 수도는? (정답: ① (서울))\n${four}정답: ①`]) {
    const r = key(s);
    assert.deepEqual([r.errors, r.questions.map((q) => [q.choices.length, q.answerIndex])], [[], [[4, 0]]], s);
  }
  assert.deepEqual(key('1. 해는 동쪽에서 뜬다 (답: ____)\n(답: O)\n2. 고래는 물고기다 (답: ____)\n[답 X]').questions.map((q) => q.answerIndex), [0, 1]);
  assert.equal(key('1. 고래는 물고기다. (정답: X)\n정답: O').questions[0].answerIndex, -1, 'a contradiction is left to the teacher');
  assert.equal(key('1. 가장 큰 분수는?\n① 1/4 ② 2/4 ③ 3/4 ④ 1/5\n정답: ③, 3/4').questions[0].answerIndex, 2);
});

test('parsePaste: an O/X question is not swallowed as the last choice of the question before it', () => {
  const r = C.parsePaste('1) 물이 얼면? (정답: 1)\n1) 얼음\n2) 수증기\n2) 고래는? (정답: 2)\n1) 어류\n2) 포유류\n3) 달은 스스로 빛을 낸다. (정답: X)');
  assert.deepEqual([r.errors, r.questions.map((q) => [q.prompt, q.choices.length, q.answerIndex])], [[], [['물이 얼면?', 2, 0], ['고래는?', 2, 1], ['달은 스스로 빛을 낸다.', 2, 1]]]);
});

test('parsePaste: other ways to list answers without numbers are flagged on the last question too', () => {
  const two = '1. 수도는?\n① 서울 ② 부산 ③ 대구 ④ 인천\n2. 섬은?\n① 독도 ② 제주도 ③ 거제도 ④ 강화도\n';
  for (const key of ['정답\n① 서울\n② 제주도', '정답: 3번 대구, 2번 제주도']) assert.deepEqual(C.parsePaste(two + key).questions.map((q) => q.answerIndex), [-1, -1], key);
  for (const key of ['정답: 맞다, 틀리다, 틀리다', '정답\n◯\n✕\n✕']) assert.deepEqual(C.parsePaste('1. 지구는 둥글다.\n2. 고래는 물고기다.\n3. 달은 스스로 빛난다.\n' + key).questions.map((q) => q.answerIndex), [-1, -1, -1], key);
});
