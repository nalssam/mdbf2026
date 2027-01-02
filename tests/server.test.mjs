// Node 서버 통합 시험: 빈 포트 + 임시 DATA_DIR로 진짜 서버를 띄우고 모든 경로와 소켓을 확인한다.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const JSZip = require('jszip');
const XLSX = require('xlsx');
const { io } = require('../node_modules/socket.io/client-dist/socket.io.min.js'); // 서버 패키지에 들어 있는 브라우저용 묶음

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bq-server-'));
let child, base;
const sockets = [];

async function startServer(dir = DATA_DIR, env = {}) {
  const proc = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dir, ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '', ...env },
  });
  let log = '';
  const url = await new Promise((resolve, reject) => {
    const onData = (d) => { log += d; const m = log.match(/http:\/\/localhost:\d+/); if (m) resolve(m[0]); };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('exit', (code) => reject(new Error(`서버가 꺼짐 ${code}\n${log}`)));
  });
  return { proc, url };
}
const stopServer = (proc) => new Promise((resolve) => { if (proc.exitCode !== null) return resolve(); proc.on('exit', resolve); proc.kill('SIGTERM'); return undefined; });

before(async () => { ({ proc: child, url: base } = await startServer()); });
after(async () => {
  sockets.forEach((s) => s.disconnect());
  if (child) await stopServer(child);
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

// ---------- 도우미 ----------
async function call(method, url, body, key) {
  const form = body instanceof FormData;
  const res = await fetch(`${base}/api/${url}`, {
    method,
    headers: { ...(key ? { 'x-teacher-key': key } : {}), ...(body && !form ? { 'content-type': 'application/json' } : {}) },
    body: body ? (form ? body : JSON.stringify(body)) : undefined,
  });
  return { status: res.status, body: await res.json() };
}
async function ok(...args) {
  const r = await call(...args);
  assert.equal(r.status, 200, `${args[0]} ${args[1]} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function bad(status, ...args) {
  const r = await call(...args);
  assert.equal(r.status, status, `${args[0]} ${args[1]} → ${r.status} ${JSON.stringify(r.body)}`);
  assert.match(r.body.error, /[가-힣]/, '오류는 한국어로');
  return r.body;
}
async function newClass(name = '5학년 1반') {
  const c = await ok('POST', 'teacher/classes', { className: name, teacherName: '한별' });
  return { ...c, t: (method, url, body) => ok(method, `teacher/classes/${c.classId}${url}`, body, c.teacherKey), tbad: (status, method, url, body) => bad(status, method, `teacher/classes/${c.classId}${url}`, body, c.teacherKey) };
}
const join = (c, name, extra = {}) => ok('POST', 'join', { code: c.code, name, avatar: 'alex', ...extra });
const me = (c, s) => ({ classId: c.classId, studentId: s.student.id, secret: s.student.secret });
const answer = (c, s, quizId, questionIndex, choiceIndex) => ok('POST', 'answer', { ...me(c, s), quizId, questionIndex, choiceIndex, timeMs: 1500 });
const QUIZ = {
  title: '식물의 구조',
  objectives: ['뿌리의 일을 말할 수 있다.', '잎의 일을 말할 수 있다.'],
  questions: [
    { type: 'mcq', prompt: '물을 흡수하는 곳은?', choices: ['잎', '뿌리', '꽃', '열매'], answerIndex: 1, explanation: '뿌리가 물을 흡수해요.', hint: '땅속에 있어요.', objectiveIndex: 0 },
    { type: 'mcq', prompt: '광합성을 주로 하는 곳은?', choices: ['잎', '뿌리', '꽃', '열매'], answerIndex: 0, explanation: '잎에서 일어나요.', hint: '초록색이에요.', objectiveIndex: 1 },
    { type: 'ox', prompt: '꽃은 씨를 만드는 일을 한다.', choices: ['O', 'X'], answerIndex: 0, explanation: '맞아요.', hint: '', objectiveIndex: 0 },
  ],
};
const makeQuiz = async (c, quiz = QUIZ) => (await c.t('POST', '/quizzes', { quiz })).quiz;

// 소켓: 받은 사건을 모두 적어 두고 조건에 맞는 것을 기다린다
async function connect(joinPayload) {
  const s = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
  sockets.push(s);
  const seen = [];
  s.onAny((evt, data) => seen.push({ evt, data }));
  await new Promise((resolve, reject) => { s.on('connect', resolve); s.on('connect_error', reject); });
  if (joinPayload) s.emit('join', joinPayload);
  return {
    s, seen,
    async wait(evt, ok2 = () => true) {
      for (let i = 0; i < 150; i++) {
        const at = seen.findIndex((x) => x.evt === evt && ok2(x.data));
        if (at >= 0) return seen.splice(at, 1)[0].data;
        await new Promise((r) => { setTimeout(r, 20); });
      }
      throw new Error(`${evt} 사건이 오지 않음. 받은 것: ${seen.map((x) => x.evt).join(', ')}`);
    },
    async never(evt, ms = 250) {
      await new Promise((r) => { setTimeout(r, ms); });
      assert.equal(seen.filter((x) => x.evt === evt).length, 0, `${evt}가 오면 안 된다`);
    },
  };
}
const teacherSocket = async (c) => { const t = await connect({ classId: c.classId, role: 'teacher', teacherKey: c.teacherKey }); await new Promise((r) => { setTimeout(r, 50); }); return t; };
const studentSocket = async (c, s, mode = 'world') => {
  const k = await connect({ ...me(c, s), role: 'student', mode });
  if (mode === 'world') k.world = await k.wait('world:state'); else await new Promise((r) => { setTimeout(r, 50); });
  return k;
};

// ---------- 학급·설정 ----------
test('학급 만들기, 교사 인증, 맵, 설정', async () => {
  await bad(400, 'POST', 'teacher/classes', { className: ' ' });
  const c = await newClass();
  assert.match(c.code, /^[A-Z0-9]{6}$/);
  await bad(403, 'GET', `teacher/classes/${c.classId}`, null, 'wrong');
  await bad(404, 'GET', 'teacher/classes/__proto__', null, 'x');
  await bad(404, 'GET', 'nothing');
  const view = await c.t('GET', '');
  assert.deepEqual(view.settings, { showRanking: false });
  assert.deepEqual([view.id, view.code, view.mapKey, view.activeQuizId, view.students, view.quizzes], [c.classId, c.code, 'classic', null, [], []]);

  const kid = await join(c, '하늘');
  const k = await studentSocket(c, kid);
  assert.deepEqual(await c.t('PUT', '/map', { mapKey: 'desert' }), { mapKey: 'desert' });
  assert.deepEqual(await k.wait('world:map'), { mapKey: 'desert' });
  await c.tbad(400, 'PUT', '/map', { mapKey: 'nope' });
  assert.deepEqual(await c.t('PUT', '/settings', { showRanking: true }), { settings: { showRanking: true } });
  assert.deepEqual(await k.wait('class:settings'), { settings: { showRanking: true } });
  await c.tbad(400, 'PUT', '/settings', { showRanking: 'yes' });
  assert.equal((await join(c, '바다')).settings.showRanking, true);
  const qr = await fetch(`${base}/api/qr?text=hello`);
  assert.equal(qr.headers.get('content-type'), 'image/png');
});

// ---------- 입장·이어 하기 ----------
test('입장: 같은 닉네임 이어 하기, 이름 바꾸기, 남의 기록 지키기', async () => {
  const c = await newClass();
  await bad(404, 'POST', 'join', { code: 'ZZZZZZ', name: '하늘' });
  await bad(400, 'POST', 'join', { code: c.code, name: '  ' });
  const a = await join(c, '하늘');
  assert.ok(a.student.secret);
  assert.deepEqual([a.activeQuiz, a.myAnswers, a.pending, a.reviewQuiz, a.reviewAnswers], [null, {}, {}, null, {}]);
  assert.equal(a.student.practice, undefined);
  assert.equal((await c.t('GET', '')).aiReady, false);

  // 같은 태블릿 + 같은 닉네임 → 이어 하기
  assert.equal((await join(c, '하늘', { studentId: a.student.id, secret: a.student.secret })).student.id, a.student.id);
  // 같은 태블릿 + 새 닉네임 → 새 학생
  const b = await join(c, '바다', { studentId: a.student.id, secret: a.student.secret });
  assert.notEqual(b.student.id, a.student.id);
  // 거의 같이 들어온 같은 닉네임은 한 기록을 나눠 쓰지 않는다
  assert.match((await bad(409, 'POST', 'join', { code: c.code, name: '하늘' })).error, /이미 접속 중인 닉네임/);
  await visited(c, a);
  // 다른 태블릿에서 자기 닉네임으로 → 이어 하기
  assert.equal((await join(c, '하늘')).student.id, a.student.id);
  await visited(c, a);
  // 틀린 secret은 태블릿 신분으로 치지 않는다 (닉네임으로 이어 하기)
  assert.equal((await join(c, '하늘', { studentId: b.student.id, secret: 'x' })).student.id, a.student.id);
  // 바다의 태블릿으로 하늘의 기록을 가져갈 수 없다
  await bad(409, 'POST', 'join', { code: c.code, name: '하늘', studentId: b.student.id, secret: b.student.secret });
  // 이름 바꾸기
  assert.equal((await join(c, '파도', { studentId: b.student.id, secret: b.student.secret, rename: true })).student.id, b.student.id);
  await bad(409, 'POST', 'join', { code: c.code, name: '하늘', studentId: b.student.id, secret: b.student.secret, rename: true });
  // 접속 중인 닉네임
  const s = await studentSocket(c, a, 'classic');
  await bad(409, 'POST', 'join', { code: c.code, name: '하늘' });
  assert.equal((await join(c, '하늘', { studentId: a.student.id, secret: a.student.secret })).student.id, a.student.id);
  s.s.disconnect();

  // 이어 하기 상태
  const q = new URLSearchParams(me(c, a));
  assert.equal((await ok('GET', `student/state?${q}`)).student.id, a.student.id);
  await bad(404, 'GET', `student/state?${new URLSearchParams({ ...me(c, a), secret: 'x' })}`);
  await bad(404, 'GET', `student/state?${new URLSearchParams({ ...me(c, a), studentId: 'constructor' })}`);
});

// 월드에 들어갔다가 나온 학생 (자리가 비었다)
async function visited(c, a) {
  const s = await studentSocket(c, a, 'classic');
  s.s.disconnect();
  for (let i = 0; i < 100 && (await c.t('GET', '')).students.find((x) => x.id === a.student.id).online; i++) await new Promise((r) => setTimeout(r, 20));
}

test('교사가 이름을 고친 뒤 옛 이름으로 들어와도 같은 기록을 잇는다', async () => {
  const c = await newClass();
  const a = await join(c, '나쁜말');
  const mine = { studentId: a.student.id, secret: a.student.secret };
  await c.t('PUT', `/students/${a.student.id}`, { name: '토끼' });
  const back = await join(c, '나쁜말', mine);
  assert.deepEqual([back.student.id, back.student.name], [a.student.id, '토끼']);
  assert.equal(JSON.stringify(back).includes('oldNames'), false);
  assert.equal((await c.t('GET', '')).students.length, 1);
  // 같은 태블릿을 쓰는 다른 친구, secret이 없는 다른 태블릿은 새 학생이다
  assert.notEqual((await join(c, '나쁜말', { ...mine, other: true })).student.id, a.student.id);
  // 스스로 바꾼 이름은 그대로 따른다
  assert.equal((await join(c, '사자', { ...mine, rename: true })).student.name, '사자');
});

test('학급에 학생 기록은 200명까지, 이미 있는 학생은 계속 들어온다', async () => {
  const c = await newClass();
  const first = await join(c, '학생0');
  for (let i = 1; i < 200; i += 20) await Promise.all(Array.from({ length: Math.min(20, 200 - i) }, (_, k) => join(c, `학생${i + k}`)));
  assert.match((await bad(409, 'POST', 'join', { code: c.code, name: '새친구' })).error, /학생이 너무 많아요/);
  assert.equal((await join(c, '학생0', { studentId: first.student.id, secret: first.student.secret })).student.id, first.student.id);
});

test('한 주소에서 학급을 끝없이 만들 수 없다', async () => {
  const make = (ip) => fetch(`${base}/api/teacher/classes`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: '{"className":"많이"}' }).then((r) => r.status);
  let ok200 = 0, last = 200;
  for (let i = 0; i < 101; i++) { last = await make('203.0.113.9'); if (last === 200) ok200 += 1; }
  assert.ok(last === 429 || ok200 > 100, `${last}`); // 시험 중에 시각이 바뀌면 처음부터 다시 센다
  assert.equal(await make('203.0.113.10'), 200);
});

// ---------- 퀴즈 만들기·고치기 ----------
test('퀴즈: 직접 쓰기, 빈 초안, 검사, 고치기, 다시 채점', async () => {
  const c = await newClass();
  const draft = await c.t('POST', '/quizzes', { quiz: { title: '새 퀴즈', objectives: [], questions: [] } });
  assert.deepEqual([draft.engine, draft.quiz.source, draft.quiz.status, draft.quiz.questions.length, draft.quiz.reviewedAt], ['teacher', 'teacher', 'draft', 0, null]);
  assert.ok((await c.tbad(400, 'POST', `/quizzes/${draft.quiz.id}/launch`)).errors.length);
  const before2 = await c.t('PUT', `/quizzes/${draft.quiz.id}`, QUIZ);
  assert.ok(before2.quiz.reviewedAt);
  const wrong = structuredClone(QUIZ);
  wrong.title = '바뀌면 안 됨';
  wrong.questions[1].choices[2] = '';
  const err = await c.tbad(400, 'PUT', `/quizzes/${draft.quiz.id}`, wrong);
  assert.equal(err.errors[0].index, 1);
  assert.equal((await c.t('GET', '')).quizzes[0].title, QUIZ.title, '검사에 걸리면 아무것도 바뀌지 않는다');
  await c.tbad(404, 'PUT', '/quizzes/toString', QUIZ);

  const kid = await join(c, '하늘');
  const s = await studentSocket(c, kid, 'classic');
  await c.t('PUT', `/quizzes/${draft.quiz.id}`, { ...QUIZ, title: '초안 고침' });
  await s.never('quiz:updated');

  await c.t('POST', `/quizzes/${draft.quiz.id}/launch`);
  // O/X 오답은 바로 끝난다 → 정답을 X로 고치면 다시 채점된다
  assert.equal((await answer(c, kid, draft.quiz.id, 2, 1)).correct, false);
  const fixed = structuredClone(QUIZ);
  fixed.questions[2].answerIndex = 1;
  const put = await c.t('PUT', `/quizzes/${draft.quiz.id}`, fixed);
  assert.equal(put.regraded, 1);
  const upd = await s.wait('quiz:updated');
  assert.equal(upd.quiz.id, draft.quiz.id);
  assert.equal(JSON.stringify(upd).includes('answerIndex'), false, '학생에게 정답을 보내지 않는다');
  const st = await ok('GET', `student/state?${new URLSearchParams(me(c, kid))}`);
  assert.equal(st.myAnswers[2].correct, true);
  assert.ok(st.student.points > 0);
  assert.match((await c.tbad(409, 'PUT', `/quizzes/${draft.quiz.id}`, { ...fixed, questions: fixed.questions.slice(1) })).error, /회차/);

  // 진행 중인 퀴즈를 지우면 학생 화면도 끝난다
  await c.t('DELETE', `/quizzes/${draft.quiz.id}`);
  assert.deepEqual(await s.wait('quiz:closed'), { quizId: draft.quiz.id });
  await c.tbad(404, 'DELETE', `/quizzes/${draft.quiz.id}`);
});

const SOURCE = `식물은 뿌리, 줄기, 잎, 꽃, 열매로 이루어져 있습니다. 뿌리는 땅속으로 뻗어 식물을 지지하고 물을 흡수합니다. 줄기는 뿌리에서 흡수한 물을 잎으로 보내는 통로 역할을 합니다.
식물이 빛을 이용하여 이산화 탄소와 물로 양분을 만드는 것을 광합성이라고 합니다. 광합성은 주로 잎에서 일어납니다. 잎에 도달한 물이 기공을 통해 식물 밖으로 빠져나가는 현상을 증산 작용이라고 합니다. 증산 작용은 햇빛이 강할수록, 온도가 높을수록 잘 일어납니다.`;

test('자동 생성: 초안은 검토해야 시작할 수 있다', async () => {
  const c = await newClass();
  await c.tbad(400, 'POST', '/quizzes', { sourceText: '짧은 글' });
  const nonsense = await c.tbad(422, 'POST', '/quizzes', { sourceText: 'abc def ghi '.repeat(10) });
  assert.match(nonsense.error, /직접/);
  const r = await c.t('POST', '/quizzes', { sourceText: SOURCE, sourceTitle: '식물', numQuestions: 5 });
  assert.deepEqual([r.engine, r.quiz.source, r.quiz.reviewedAt, r.requested, r.made], ['heuristic', 'auto', null, 5, r.quiz.questions.length]);
  assert.match(r.fallbackReason, /AI 키가 없어서/);
  assert.ok(r.made >= 4);
  assert.equal((await c.tbad(409, 'POST', `/quizzes/${r.quiz.id}/launch`)).needsReview, true);
  const { title, objectives, questions } = r.quiz;
  await c.t('PUT', `/quizzes/${r.quiz.id}`, { title, objectives, questions });
  assert.equal((await c.t('POST', `/quizzes/${r.quiz.id}/launch`)).quiz.status, 'live');
});

test('AI: 성공하면 ai 초안, 실패하면 까닭을 알리고 자동 규칙으로 만든다', async () => {
  // 진짜 서비스 대신 내 컴퓨터의 가짜 서버가 답한다
  const asked = [];
  let mode = 'ok';
  const reply = { title: '식물 퀴즈', summary: '요약', objectives: QUIZ.objectives, questions: [...QUIZ.questions.map((q) => ({ ...q, difficulty: 'easy' })), { ...QUIZ.questions[0], answerIndex: 9, difficulty: 'easy' }] };
  const fake = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      asked.push(JSON.parse(raw));
      if (mode === 'key') { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: JSON.stringify(reply) } });
      send('content_block_stop', { index: 0 });
      send('message_delta', { delta: { stop_reason: mode === 'cut' ? 'max_tokens' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } });
      send('message_stop', {});
      res.end();
    });
  });
  await new Promise((r) => { fake.listen(0, '127.0.0.1', r); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bq-ai-'));
  const { proc, url } = await startServer(dir, { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${fake.address().port}`, ANTHROPIC_MODEL: 'claude-test' });
  const keep = base;
  try {
    base = url;
    const c = await newClass();
    let r = await c.t('POST', '/quizzes', { sourceText: SOURCE, numQuestions: 4 });
    // 정답 번호가 틀린 문항은 빠진다
    assert.deepEqual([r.engine, r.quiz.source, r.quiz.reviewedAt, r.requested, r.made, r.fallbackReason], ['claude', 'ai', null, 4, 3, undefined]);
    assert.deepEqual(r.quiz.questions.map((q) => [q.hint, q.objectiveIndex]), QUIZ.questions.map((q) => [q.hint, q.objectiveIndex]));
    assert.equal(asked[0].model, 'claude-test');
    assert.ok(asked[0].output_config.format.schema.properties.questions.items.required.includes('hint'));
    mode = 'cut';
    r = await c.t('POST', '/quizzes', { sourceText: SOURCE, numQuestions: 4 });
    assert.equal(r.engine, 'heuristic');
    assert.match(r.fallbackReason, /중간에 잘렸어요/);
    mode = 'key';
    r = await c.t('POST', '/quizzes', { sourceText: SOURCE, numQuestions: 4 });
    assert.deepEqual([r.engine, r.quiz.source], ['heuristic', 'auto']);
    assert.match(r.fallbackReason, /AI 키가 올바르지 않아요/);
  } finally {
    base = keep;
    await stopServer(proc);
    fake.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- 자료 올리기 ----------
test('자료: 글·파일·주소', async () => {
  const c = await newClass();
  const file = (buf, name) => { const f = new FormData(); f.append('file', new Blob([buf]), name); return f; };
  const text = await c.t('POST', '/material', { text: SOURCE, title: '식물' });
  assert.deepEqual([text.title, text.sourceText.length], ['식물', text.chars]);
  await c.tbad(400, 'POST', '/material', {});

  const hwpx = new JSZip();
  hwpx.file('Contents/section0.xml', '<hs:sec xmlns:hs="s" xmlns:hp="p"><hp:p id="1"><hp:run><hp:t>식물의 뿌리는 물을 흡수한다.</hp:t></hp:run></hp:p><hp:p id="2"><hp:run><hp:t>잎은 양분을 </hp:t></hp:run><hp:run><hp:t>만든다 &amp; 쉰다.</hp:t></hp:run></hp:p></hs:sec>');
  hwpx.file('Contents/section10.xml', '<hp:p><hp:t>끝.</hp:t></hp:p>');
  hwpx.file('Contents/section2.xml', '<hp:p><hp:t>가운데.</hp:t></hp:p>');
  const h = await c.t('POST', '/material', file(await hwpx.generateAsync({ type: 'nodebuffer' }), '식물 단원.hwpx'));
  assert.deepEqual([h.title, h.kind], ['식물 단원', 'hwpx']);
  assert.equal(h.sourceText, '식물의 뿌리는 물을 흡수한다.\n잎은 양분을 만든다 & 쉰다.\n\n가운데.\n\n끝.');

  const docx = new JSZip();
  docx.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>줄기는 물의 통로이다.</w:t></w:r></w:p></w:body></w:document>');
  assert.match((await c.t('POST', '/material', file(await docx.generateAsync({ type: 'nodebuffer' }), 'a.docx'))).sourceText, /줄기는/);
  const pptx = new JSZip();
  pptx.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>증산 작용</a:t></a:r></a:p></p:sld>');
  assert.match((await c.t('POST', '/material', file(await pptx.generateAsync({ type: 'nodebuffer' }), 'a.pptx'))).sourceText, /증산 작용/);
  // 한 문장이 글꼴·언어별로 나뉜 슬라이드
  const mixed = new JSZip();
  mixed.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:pPr/><a:r><a:rPr lang="ko-KR"/><a:t>이순신은 </a:t></a:r><a:r><a:rPr lang="en-US"/><a:t>1592</a:t></a:r><a:r><a:t>년에 거북선을 </a:t></a:r><a:br/><a:r><a:t>이끌었다.</a:t></a:r></a:p><a:p><a:endParaRPr/></a:p><a:tbl><a:tc><a:p><a:r><a:t>학익진</a:t></a:r></a:p></a:tc></a:tbl></p:sld>');
  assert.equal((await c.t('POST', '/material', file(await mixed.generateAsync({ type: 'nodebuffer' }), 'b.pptx'))).sourceText, '[슬라이드 1]\n이순신은 1592년에 거북선을 이끌었다.\n학익진');
  // 풀면 아주 커지는 파일과 항목이 너무 많은 파일은 읽지 않는다
  const bomb = new JSZip();
  for (let i = 1; i <= 6; i++) bomb.file(`ppt/slides/slide${i}.xml`, Buffer.alloc(20 * 1024 * 1024, 32));
  assert.match((await c.tbad(422, 'POST', '/material', file(await bomb.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), 'bomb.pptx'))).error, /너무 커요/);
  const sheet = new JSZip();
  sheet.file('xl/worksheets/sheet1.xml', Buffer.alloc(41 * 1024 * 1024, 32));
  const packed = await sheet.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  assert.match((await c.tbad(422, 'POST', '/material', file(packed, 'bomb.xlsx'))).error, /너무 커요/);
  packed.writeUInt32LE(100, packed.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24); // 크기를 100바이트라고 속인다
  assert.equal((await call('POST', `teacher/classes/${c.classId}/material`, file(packed, 'liar.xlsx'), c.teacherKey)).status, 422);
  const many = new JSZip();
  for (let i = 0; i < 2100; i++) many.file(`x${i}.txt`, 'a');
  assert.match((await c.tbad(422, 'POST', '/material', file(await many.generateAsync({ type: 'nodebuffer' }), 'many.docx'))).error, /너무 커요/);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['낱말', '뜻'], ['광합성', '빛으로 양분을 만드는 일']]), '표');
  assert.match((await c.t('POST', '/material', file(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), 'a.xlsx'))).sourceText, /광합성/);
  assert.match((await c.t('POST', '/material', file(Buffer.from('뿌리는 물을 흡수한다.'), 'a.txt'))).sourceText, /뿌리/);
  const pdf = fs.readFileSync(path.join(ROOT, 'node_modules/pdf-parse/test/data/01-valid.pdf'));
  assert.ok((await c.t('POST', '/material', file(pdf, 'a.pdf'))).chars > 100);

  // 깨진 파일은 형식마다 같은 안내
  for (const name of ['x.pdf', 'x.pptx', 'x.docx', 'x.hwpx', 'x.xlsx']) {
    assert.match((await c.tbad(422, 'POST', '/material', file(Buffer.from('이건 진짜 파일이 아니에요'), name))).error, /손상되었거나 암호/, name);
  }
  assert.match((await c.tbad(422, 'POST', '/material', file(pdf.subarray(0, 3000), 'cut.pdf'))).error, /손상되었거나 암호/);
  assert.match((await c.tbad(422, 'POST', '/material', file(Buffer.from([0xd0, 0xcf]), 'a.hwp'))).error, /HWPX로 저장/);
  assert.match((await c.tbad(422, 'POST', '/material', file(Buffer.from('a'), 'a.zip'))).error, /지원하지 않는/);
  assert.match((await c.tbad(413, 'POST', '/material', file(Buffer.alloc(26 * 1024 * 1024), 'big.pdf'))).error, /25MB 이하/);

  // 내부 주소는 어떤 꼴로 적어도 막는다
  for (const url of [base, 'http://127.0.0.1:1/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', `${base}/?youtu.be/abcdefghijk`.replace('?', '#')]) {
    const r = await call('POST', `teacher/classes/${c.classId}/material`, { url }, c.teacherKey);
    assert.ok(r.status >= 400 && r.status < 500, `${url} → ${r.status}`);
    assert.match(r.body.error, /[가-힣]/);
  }
  await c.tbad(422, 'POST', '/material', { url: 'file:///etc/passwd' });
  const res = await fetch(`${base}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /[가-힣]/);
});

test('웹 글: 본문만 꺼내고, 닫히지 않은 태그가 많아도 금방 끝난다', () => {
  const { htmlToText } = require('../server/extract.js');
  const t = htmlToText('<title>제목</title><script>var a="<p>";</script><HEADER>머리</HEADER><!-- 숨김 --><nav>메뉴</nav><article><p>식물은 5 &lt; 7&nbsp;양분을</p>만든다<br />끝</article><footer>꼬리</footer>').replace(/[ \t]+/g, ' ');
  assert.match(t, /식물은 5 < 7 양분을/); assert.match(t, /만든다 ?\n ?끝/);
  assert.doesNotMatch(t, /머리|메뉴|꼬리|숨김|var a/);
  for (const piece of ['<', '<script ', '<!--', '<nav', '<article ', '<title', '<header>x</header', '<a:t ']) {
    const at = Date.now();
    htmlToText(piece.repeat(Math.ceil(1e6 / piece.length)));
    assert.ok(Date.now() - at < 2000, `${piece} ${Date.now() - at}ms`);
  }
});

test('주소 가져오기: 이동할 때마다 다시 검사하고, 압축·euc-kr을 읽는다', async () => {
  const zlib = require('node:zlib');
  const { safeFetch, isPrivateAddress } = require('../server/safe-fetch.js');
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::', '글자']) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
  const srv = http.createServer((req, res) => {
    if (req.url === '/gz') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip' }); res.end(zlib.gzipSync('<p>광합성은 잎에서 일어난다.</p>')); return; }
    if (req.url === '/euc') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(Buffer.concat([Buffer.from('<meta charset="euc-kr"><p>'), Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]), Buffer.from('</p>')])); return; }
    if (req.url === '/big') { res.writeHead(200); res.end(Buffer.alloc(6 * 1024 * 1024)); return; }
    res.writeHead(302, { location: req.url === '/out' ? 'http://10.9.9.9/' : '/gz' }); res.end();
  });
  await new Promise((r) => { srv.listen(0, '127.0.0.1', r); });
  const at = `http://127.0.0.1:${srv.address().port}`;
  const onlyLocal = { isBlocked: (ip) => ip !== '127.0.0.1' };
  try {
    assert.match((await safeFetch(`${at}/hop`, onlyLocal)).text, /광합성/);
    assert.match((await safeFetch(`${at}/euc`, onlyLocal)).text, /한글/);
    await assert.rejects(safeFetch(`${at}/out`, onlyLocal), /공개된 주소/);
    await assert.rejects(safeFetch(`${at}/big`, onlyLocal), /너무 커요/);
    await assert.rejects(safeFetch(`${at}/gz`), /공개된 주소/);
    const { extractFromUrl } = require('../server/extract.js');
    await assert.rejects(extractFromUrl(`${at}/gz`), /공개된 주소/);
  } finally { srv.close(); }
});

// ---------- 두 학생이 함께하는 한 시간 ----------
test('수업 한 시간: 시작 → 힌트 → 다시 도전 → 마감 → 복습 → 결과 → 다음 회차', async () => {
  const c = await newClass();
  const t = await teacherSocket(c);
  const a = await join(c, '하늘');
  assert.equal((await t.wait('student:joined')).student.name, '하늘');
  const b = await join(c, '바다');
  assert.equal((await t.wait('student:joined', (d) => d.student.name === '바다')).student.secret, undefined);
  const sa = await studentSocket(c, a);
  const sb = await studentSocket(c, b, 'classic');
  await t.wait('student:presence', (d) => d.online);
  const quiz = await makeQuiz(c);
  await bad(409, 'POST', 'answer', { ...me(c, a), quizId: quiz.id, questionIndex: 0, choiceIndex: 1 });
  await bad(409, 'POST', 'answer', { ...me(c, a), quizId: 'constructor', questionIndex: 0, choiceIndex: 1 });
  const { quiz: live } = await c.t('POST', `/quizzes/${quiz.id}/launch`);
  const la = await sa.wait('quiz:launched');
  const lb = await sb.wait('quiz:launched');
  assert.equal(la.launchId, lb.launchId);
  assert.equal(la.launchId, `${quiz.id}:${live.launchedAt}`);
  assert.equal(la.quiz.questions[0].answerIndex, undefined);
  assert.equal(la.quiz.questions[0].explanation, undefined);
  await t.wait('quiz:launched');
  // 두 번 눌러도 같은 시작으로 본다
  await c.t('POST', `/quizzes/${quiz.id}/launch`);
  assert.equal((await sa.wait('quiz:launched')).launchId, la.launchId);

  // 하늘: 모두 한 번에 정답
  let r = await answer(c, a, quiz.id, 0, 1);
  assert.deepEqual([r.correct, r.done, r.tries, r.answerIndex, r.explanation], [true, true, 1, 1, '뿌리가 물을 흡수해요.']);
  assert.equal(r.totalPoints, r.points);
  const p1 = await t.wait('progress:update', (d) => d.done);
  assert.deepEqual([p1.studentId, p1.questionIndex, p1.correct, p1.answeredCount], [a.student.id, 0, true, 1]);
  assert.equal((await sb.wait('leaderboard:update', (d) => d.classTotal > 0)).classTotal, r.points);
  await bad(409, 'POST', 'answer', { ...me(c, a), quizId: quiz.id, questionIndex: 0, choiceIndex: 1 });
  await bad(400, 'POST', 'answer', { ...me(c, a), quizId: quiz.id, questionIndex: 9, choiceIndex: 1 });
  await bad(403, 'POST', 'answer', { ...me(c, a), secret: 'x', quizId: quiz.id, questionIndex: 1, choiceIndex: 0 });
  await answer(c, a, quiz.id, 1, 0);
  r = await answer(c, a, quiz.id, 2, 0);
  assert.equal(r.completed, true);

  // 바다: 첫 오답이면 정답을 숨기고 힌트 → 다시 정답
  r = await answer(c, b, quiz.id, 0, 0);
  assert.deepEqual([r.correct, r.done, r.retry, r.hint, r.answerIndex, r.explanation], [false, false, true, '땅속에 있어요.', undefined, undefined]);
  await t.wait('progress:update', (d) => d.studentId === b.student.id && !d.done);
  let st = await ok('GET', `student/state?${new URLSearchParams(me(c, b))}`);
  assert.deepEqual([st.activeQuiz.id, st.pending[0].firstChoice, st.myAnswers], [quiz.id, 0, {}]);
  let view = await c.t('GET', '/live');
  assert.equal(view.students.find((s) => s.id === b.student.id).trying[0], true);
  r = await answer(c, b, quiz.id, 0, 1);
  assert.deepEqual([r.correct, r.tries], [true, 2]);
  assert.ok(r.points > 0 && r.points < la.quiz.questions.length * 100);
  await answer(c, b, quiz.id, 1, 1);
  r = await answer(c, b, quiz.id, 1, 2);
  assert.deepEqual([r.correct, r.done, r.answerIndex, r.points], [false, true, 0, 0]);

  // 사냥 점수는 배움 포인트와 따로
  const learn = r.totalPoints;
  const kill = await ok('POST', 'kill', { ...me(c, b), level: 1 });
  assert.ok(kill.points > 0);
  assert.deepEqual([kill.battlePoints, kill.totalPoints], [kill.points, learn]);
  await bad(400, 'POST', 'kill', { ...me(c, b), level: 'toString' });
  await bad(400, 'POST', 'kill', { ...me(c, b), level: 7 });
  // 거대 보스는 200점, 1분에 한 번만
  const boss = await ok('POST', 'kill', { ...me(c, b), level: 6 });
  assert.deepEqual([boss.points, boss.battlePoints, boss.totalPoints], [200, kill.points + 200, learn]);
  assert.equal((await ok('POST', 'kill', { ...me(c, b), level: 6 })).points, 0);
  assert.equal((await sa.wait('leaderboard:update', (d) => d.rankings.some((x) => x.battlePoints > 0))).rankings.find((x) => x.id === b.student.id).points, learn);
  const board = await ok('GET', `leaderboard?classId=${c.classId}`);
  assert.deepEqual(board.rankings.map((x) => x.name), ['하늘', '바다']);
  assert.equal(JSON.stringify(board).includes('secret'), false);

  // 수업 중 복습(고침)
  const fix = await ok('POST', 'practice-answer', { ...me(c, b), quizId: quiz.id, questionIndex: 1, choiceIndex: 0 });
  assert.deepEqual([fix.correct, fix.repaired], [true, true]);
  assert.ok(fix.totalPoints > learn);
  assert.equal((await t.wait('progress:update', (d) => d.repaired)).questionIndex, 1);
  const again = await ok('POST', 'practice-answer', { ...me(c, b), quizId: quiz.id, questionIndex: 1, choiceIndex: 0 });
  assert.deepEqual([again.points, again.repaired], [0, false]);
  await bad(409, 'POST', 'practice-answer', { ...me(c, b), quizId: quiz.id, questionIndex: 2, choiceIndex: 0 });

  // 마감
  const closed = await c.t('POST', `/quizzes/${quiz.id}/close`);
  assert.deepEqual([closed.quiz.status, Boolean(closed.quiz.closedAt)], ['closed', true]);
  assert.deepEqual(await sb.wait('quiz:closed'), { quizId: quiz.id });
  await bad(409, 'POST', 'answer', { ...me(c, b), quizId: quiz.id, questionIndex: 2, choiceIndex: 0 });
  st = await ok('GET', `student/state?${new URLSearchParams(me(c, b))}`);
  assert.deepEqual([st.activeQuiz, st.reviewQuiz.id, st.reviewAnswers[1].repaired], [null, quiz.id, true]);
  assert.equal((await ok('POST', 'practice-answer', { ...me(c, b), quizId: quiz.id, questionIndex: 0, choiceIndex: 1 })).correct, true);

  // 결과
  const ins = await c.t('GET', '/insights');
  assert.equal(ins.quiz.id, quiz.id);
  assert.deepEqual([ins.participation.joined, ins.participation.participated, ins.participation.completed], [2, 2, 1]);
  assert.deepEqual([ins.perQuestion[0].firstCorrect, ins.perQuestion[0].correct, ins.totalRepaired], [1, 2, 1]);
  view = await c.t('GET', `/live?quizId=${quiz.id}`);
  assert.equal(view.students.find((s) => s.id === b.student.id).answers[1].repaired, true);

  // 처음부터 다시 → 새 회차, 지난 결과와 포인트는 그대로
  const next = (await c.t('POST', `/quizzes/${quiz.id}/launch`, { fresh: true })).quiz;
  assert.notEqual(next.id, quiz.id);
  assert.deepEqual([next.round, next.title], [2, '식물의 구조 (2회차)']);
  assert.equal((await sa.wait('quiz:launched')).quiz.id, next.id);
  const third = (await c.t('POST', `/quizzes/${next.id}/launch`, { fresh: true })).quiz;
  assert.deepEqual([third.round, third.title], [3, '식물의 구조 (3회차)']);
  const all = await c.t('GET', '');
  assert.deepEqual(all.quizzes.map((q) => q.status).sort(), ['closed', 'closed', 'live']);
  assert.equal(all.activeQuizId, third.id);
  assert.equal(all.students.find((s) => s.id === b.student.id).points, fix.totalPoints);
  assert.equal(JSON.stringify(all.students).includes('secret'), false);
  st = await ok('GET', `student/state?${new URLSearchParams(me(c, a))}`);
  assert.deepEqual([st.activeQuiz.id, st.myAnswers], [third.id, {}]);
});

// ---------- 3D 월드 소켓 ----------
test('다시 고르던 중에 마감하면 정답과 복습을 받을 수 있다', async () => {
  const c = await newClass();
  const a = await join(c, '구름');
  const sa = await studentSocket(c, a);
  const quiz = await makeQuiz(c);
  await c.t('POST', `/quizzes/${quiz.id}/launch`);
  await answer(c, a, quiz.id, 0, 0);
  await c.t('POST', `/quizzes/${quiz.id}/close`);
  await sa.wait('quiz:closed');
  const st = await ok('GET', `student/state?${new URLSearchParams(me(c, a))}`);
  assert.equal(st.reviewQuiz.id, quiz.id);
  assert.deepEqual([st.reviewAnswers[0].correct, st.reviewAnswers[0].answerIndex, st.pending], [false, 1, {}]);
  const view = await c.t('GET', `/live?quizId=${quiz.id}`);
  assert.deepEqual([view.students[0].answers[0].correct, Boolean(view.students[0].trying[0])], [false, false]);
});

test('월드 소켓: 입장·이동·블록·장식 재고·폭탄·꾸미기', async () => {
  const c = await newClass();
  const a = await join(c, '하늘');
  const b = await join(c, '바다');
  const sa = await studentSocket(c, a);
  assert.deepEqual([sa.world.diffs, sa.world.players], [{}, []]);
  sa.s.emit('p:move', { x: 3, y: 1, z: -4, yaw: 1, anim: 'walk' });
  await new Promise((r) => { setTimeout(r, 80); });
  const sb = await studentSocket(c, b);
  // 늦게 온 친구도 서 있는 친구를 제자리에서 본다
  assert.deepEqual(sb.world.players.map((p) => [p.name, p.x, p.y, p.z]), [['하늘', 3, 1, -4]]);
  assert.equal((await sa.wait('p:join')).name, '바다');
  sa.s.emit('p:move', { x: 5, y: 1, z: 0, yaw: 0, anim: 'idle' });
  assert.equal((await sb.wait('p:move')).x, 5);
  sa.s.emit('p:shoot', { x: 1, y: 1, z: 1, dx: 1, dy: 0, dz: 0 });
  // 총 단계·황금 총알은 있을 때만 전하고, 옛 화면이 보낸 여섯 값은 그대로 전한다
  assert.deepEqual(await sb.wait('p:shoot'), { id: a.student.id, x: 1, y: 1, z: 1, dx: 1, dy: 0, dz: 0 });
  sa.s.emit('p:shoot', { x: 1, y: 1, z: 1, dx: 1, dy: 0, dz: 0, level: 4, golden: true });
  assert.deepEqual(await sb.wait('p:shoot'), { id: a.student.id, x: 1, y: 1, z: 1, dx: 1, dy: 0, dz: 0, level: 4, golden: true });
  sa.s.emit('p:shoot', { x: 1, y: 1, z: 1, dx: 1, dy: 0, dz: 0, level: '<b>', golden: 'yes' });
  assert.deepEqual(await sb.wait('p:shoot'), { id: a.student.id, x: 1, y: 1, z: 1, dx: 1, dy: 0, dz: 0 });
  sa.s.emit('p:emote', { e: '👍' });
  assert.equal((await sb.wait('p:emote')).e, '👍');
  sa.s.emit('w:break', { key: '1,0,1' });
  assert.equal((await sb.wait('w:break')).key, '1,0,1');
  sa.s.emit('w:break', { key: '1,-6,1' }); // 기반암
  sa.s.emit('w:place', { key: '2,1,2', type: 'plank' });
  assert.deepEqual(await sb.wait('w:place'), { key: '2,1,2', type: 'plank', by: a.student.id });
  sa.s.emit('w:place', { key: '2,2,2', type: 'bedrock' });
  // 장식 11종은 모두 놓을 수 있지만 재고가 있어야 한다
  sa.s.emit('w:place', { key: '9,1,9', type: 'diamond' });
  assert.deepEqual(await sa.wait('w:reject'), { key: '9,1,9' });
  sa.s.emit('w:bomb', { x: 1, y: 1, z: 1, keys: ['4,1,4', 'bad', '4,-6,4'], more: false });
  assert.deepEqual((await sb.wait('w:bomb')).keys, ['4,1,4']);
  await sb.never('w:break');
  await sb.never('w:place', 50);

  // 복습 다섯 번: 3번째에 장식 블록, 5번째에 꾸미기
  const quiz = await makeQuiz(c, { ...QUIZ, questions: Array.from({ length: 5 }, (_, i) => ({ ...QUIZ.questions[0], prompt: `${i + 1}번 문제` })) });
  await c.t('POST', `/quizzes/${quiz.id}/launch`);
  let inv;
  for (let i = 0; i < 5; i++) {
    await answer(c, a, quiz.id, i, 1);
    inv = (await ok('POST', 'practice-answer', { ...me(c, a), quizId: quiz.id, questionIndex: i, choiceIndex: 1 })).inventory;
  }
  const [type, have] = Object.entries(inv.decors).find(([, n]) => n > 0);
  sa.s.emit('w:place', { key: '9,1,9', type });
  assert.equal((await sb.wait('w:place')).type, type);
  assert.equal((await ok('GET', `student/state?${new URLSearchParams(me(c, a))}`)).inventory.decors[type], have - 1);
  const [slot, key] = inv.cosmetics[0].split(':');
  sa.s.emit('p:style', { hat: null, pet: null, [slot]: key });
  assert.equal((await sb.wait('p:style'))[slot], key);
  sa.s.emit('p:style', { hat: 'constructor', pet: null });
  await sb.never('p:style');

  // 같은 소켓이 두 번 참가해도, 탭이 두 개여도 접속 수가 맞는다
  const t = await teacherSocket(c);
  sa.s.emit('join', { ...me(c, a), role: 'student', mode: 'world' });
  await sa.wait('world:state');
  const tab = await studentSocket(c, a, 'classic');
  t.seen.length = 0;
  sa.s.disconnect();
  await sb.wait('p:leave', (d) => d.id === a.student.id);
  await t.never('student:presence');
  tab.s.disconnect();
  assert.deepEqual(await t.wait('student:presence'), { studentId: a.student.id, online: false });

  // 인증 없는 소켓은 아무 방에도 들어가지 못한다
  const spy = await connect({ classId: c.classId, role: 'teacher', teacherKey: 'x' });
  spy.s.emit('join', { classId: c.classId, role: 'student', studentId: b.student.id, secret: 'x', mode: 'world' });
  await join(c, '구름');
  await spy.never('student:joined');
  assert.equal(spy.seen.length, 0);
});

test('월드 소켓: 총 종류, 친구 레벨, 축제 폭죽', async () => {
  const c = await newClass();
  const a = await join(c, '하늘'), b = await join(c, '바다');
  const sa = await studentSocket(c, a), sb = await studentSocket(c, b);
  assert.deepEqual(sb.world.players.map((p) => [p.name, p.lv]), [['하늘', 1]]);
  assert.equal((await sa.wait('p:join')).lv, 1);

  // 총 종류는 1~8만 전한다 (없으면 옛 화면)
  const shot = { x: 1, y: 1, z: 1, dx: 1, dy: 0, dz: 0 };
  for (const [gun, want] of [[7, 7], [9, undefined], ['3', undefined], [undefined, undefined]]) {
    sa.s.emit('p:shoot', { ...shot, level: 2, gun });
    assert.deepEqual(await sb.wait('p:shoot'), { id: a.student.id, ...shot, level: 2, ...(want ? { gun: want } : {}) });
  }

  // 레벨은 서버가 저장된 점수로 계산해, 바뀔 때만 친구에게 알린다. 학생이 보낸 값은 쓰지 않는다
  sa.s.emit('p:level', { id: a.student.id, lv: 100 });
  await ok('POST', 'kill', { ...me(c, a), level: 1 });
  assert.deepEqual(await sb.wait('p:level'), { id: a.student.id, lv: 3 }); // 사냥 120점 → 경험치 60
  await ok('POST', 'kill', { ...me(c, a), level: 5 }); // 레벨은 그대로
  await sb.never('p:level', 2200);
  const quiz = await makeQuiz(c);
  await c.t('POST', `/quizzes/${quiz.id}/launch`);
  await answer(c, a, quiz.id, 0, 1);
  const { lv } = await sb.wait('p:level');
  assert.ok(lv > 3);
  await sa.never('p:level', 50);
  // 새로 들어온 친구와 이름이 바뀐 친구도 지금 레벨로 보인다
  const late = await join(c, '구름');
  const sl = await studentSocket(c, late);
  assert.equal(sl.world.players.find((p) => p.id === a.student.id).lv, lv);
  await c.t('PUT', `/students/${a.student.id}`, { name: '파랑' });
  assert.equal((await sb.wait('p:join', (p) => p.id === a.student.id)).lv, lv);

  // 폭죽: 자리 확인, 2초에 한 번
  sa.s.emit('p:fest', { x: 'a', y: 1, z: 1 });
  sa.s.emit('p:fest', { x: 5000, y: 1, z: 1 });
  sa.s.emit('p:fest', { x: 3, y: 9.126, z: -4, id: 'fake' });
  assert.deepEqual(await sb.wait('p:fest'), { id: a.student.id, x: 3, y: 9.13, z: -4 });
  sa.s.emit('p:fest', { x: 3, y: 9, z: -4 });
  await sb.never('p:fest');
  await sa.never('p:fest', 50);
  await new Promise((r) => { setTimeout(r, 1900); });
  sa.s.emit('p:fest', { x: 1, y: 2, z: 3 });
  assert.equal((await sb.wait('p:fest')).x, 1);
  // 클래식 화면(월드 밖)에서는 쏠 수 없다
  const out = await studentSocket(c, late, 'classic');
  out.s.emit('p:fest', { x: 1, y: 2, z: 3 });
  await sb.never('p:fest');
});

test('월드 소켓: 변경 기록이 가득 차도 캔 자리는 친구에게 그대로 보인다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bq-full-')), was = base;
  const { proc, url } = await startServer(dir, { MAX_WORLD_DIFFS: '3' });
  base = url;
  try {
    const c = await newClass();
    const a = await join(c, '하늘'), b = await join(c, '바다');
    const sa = await studentSocket(c, a), sb = await studentSocket(c, b);
    sa.s.emit('w:bomb', { x: 1, y: 1, z: 1, keys: ['1,0,1', '2,0,1', '3,0,1', '4,0,1', '5,0,1'] });
    assert.deepEqual((await sb.wait('w:bomb')).keys, ['1,0,1', '2,0,1', '3,0,1', '4,0,1', '5,0,1']);
    sa.s.emit('w:break', { key: '6,0,1' });
    assert.equal((await sb.wait('w:break')).key, '6,0,1');
    sa.s.emit('w:place', { key: '7,1,1', type: 'plank' }); // 새로 놓기는 되돌린다 (늦게 온 친구에게 전할 수 없으므로)
    assert.equal((await sa.wait('w:reject')).key, '7,1,1');
    sa.s.emit('w:place', { key: '1,0,1', type: 'plank' }); // 이미 적힌 칸은 계속 바꿀 수 있다
    assert.equal((await sb.wait('w:place')).key, '1,0,1');
    const sl = await studentSocket(c, await join(c, '구름'));
    assert.equal(Object.keys(sl.world.diffs).length, 3, '기록은 한도를 넘지 않는다');
  } finally {
    base = was;
    await stopServer(proc);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- 학생 관리 ----------
test('닉네임 고치기와 내보내기', async () => {
  const c = await newClass();
  const a = await join(c, '나쁜이름');
  const b = await join(c, '바다');
  const sa = await studentSocket(c, a);
  const sb = await studentSocket(c, b);
  await c.tbad(400, 'PUT', `/students/${a.student.id}`, { name: ' ' });
  await c.tbad(409, 'PUT', `/students/${a.student.id}`, { name: '바다' });
  await c.tbad(404, 'PUT', '/students/constructor', { name: '구름' });
  assert.equal((await c.t('PUT', `/students/${a.student.id}`, { name: '구름' })).student.name, '구름');
  assert.deepEqual(await sa.wait('student:renamed'), { name: '구름' });
  assert.equal((await sb.wait('p:join')).name, '구름');
  await sb.never('student:renamed', 50);
  // 새 이름 + 같은 태블릿으로 이어 하기
  assert.equal((await join(c, '구름', { studentId: a.student.id, secret: a.student.secret })).student.id, a.student.id);

  const quiz = await makeQuiz(c);
  await c.t('POST', `/quizzes/${quiz.id}/launch`);
  await answer(c, a, quiz.id, 0, 1);
  await c.t('DELETE', `/students/${a.student.id}`);
  assert.deepEqual(await sa.wait('student:kicked'), {});
  assert.equal((await sb.wait('p:leave')).id, a.student.id);
  await sb.never('student:kicked', 50);
  await bad(404, 'POST', 'answer', { ...me(c, a), quizId: quiz.id, questionIndex: 1, choiceIndex: 0 });
  assert.deepEqual((await c.t('GET', '/live')).students.map((s) => s.name), ['바다']);
  sa.seen.length = 0;
  await c.t('POST', `/quizzes/${quiz.id}/close`);
  await sa.never('quiz:closed');
});

// ---------- 예전 기록·재시작 ----------
test('예전 db.json을 그대로 읽고, 재시작해도 이어 할 수 있다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bq-old-'));
  const old = {
    classes: {
      cls_old: {
        id: 'cls_old', code: 'ABC234', name: '예전 반', teacherName: '선생님', teacherKey: 'tk_old', createdAt: 1,
        students: { st_1: { id: 'st_1', name: '하늘', avatar: 'steve', points: 250, correct: 1, answered: 2, streak: 0, bestStreak: 1, online: true, joinedAt: 1 } },
        quizzes: {
          qz_live: { id: 'qz_live', title: '예전 퀴즈', summary: '', objectives: ['목표'], questions: QUIZ.questions.map(({ hint, ...q }) => ({ ...q, objectiveIndex: 0 })), status: 'live', engine: 'heuristic', createdAt: 5, launchedAt: 6 },
          qz_draft: { id: 'qz_draft', title: '예전 초안', summary: '', objectives: [], questions: QUIZ.questions, status: 'draft', engine: 'claude', createdAt: 7, launchedAt: null },
        },
        activeQuizId: 'qz_live',
        submissions: { qz_live: { st_1: { answers: { 0: { choiceIndex: 1, correct: true, points: 150, timeMs: 10, at: 1 }, 2: { choiceIndex: 1, correct: false, points: 0, timeMs: 10, at: 1 } }, score: 150, completedAt: null } } },
      },
    },
  };
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify(old));
  const keep = base;
  let srv = await startServer(dir);
  try {
    base = srv.url;
    const t = (m, u, b) => ok(m, `teacher/classes/cls_old${u}`, b, 'tk_old');
    const cls = await t('GET', '');
    assert.deepEqual([cls.mapKey, cls.settings.showRanking, cls.students[0].online, cls.students[0].battlePoints], ['classic', false, false, 0]);
    // secret이 없던 학생도 닉네임으로 이어 하고 새 secret을 받는다
    const a = await join({ code: 'abc234' }, '하늘');
    assert.deepEqual([a.student.id, a.student.points, a.activeQuiz.id, a.myAnswers[0].firstCorrect], ['st_1', 250, 'qz_live', true]);
    assert.ok(a.student.secret);
    const c = { classId: 'cls_old' };
    const fix = await ok('POST', 'practice-answer', { ...me(c, a), quizId: 'qz_live', questionIndex: 2, choiceIndex: 0 });
    assert.ok(fix.repaired && fix.totalPoints > 250);
    assert.equal((await answer(c, a, 'qz_live', 1, 0)).completed, true);
    assert.equal((await t('GET', '/insights')).participation.completed, 1);
    // source가 없던 초안은 검토한 것으로 본다
    assert.equal((await t('POST', '/quizzes/qz_draft/launch')).quiz.source, 'ai');
    // 끄자마자 켜도 방금 한 일이 남아 있다
    await stopServer(srv.proc);
    srv = await startServer(dir);
    base = srv.url;
    const back = await ok('GET', `student/state?${new URLSearchParams(me(c, a))}`);
    assert.equal(back.activeQuiz.id, 'qz_draft');
    assert.ok(back.student.points > fix.totalPoints);
    await stopServer(srv.proc);
    // 깨진 db.json은 지우지 않고 따로 남긴다
    fs.writeFileSync(path.join(dir, 'db.json'), '{"classes": {');
    srv = await startServer(dir);
    assert.ok(fs.readdirSync(dir).some((f) => f.includes('.broken-')));
  } finally {
    base = keep;
    await stopServer(srv.proc);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('없는 형식의 AI 답은 고쳐 쓰지 않고 뺀다', () => {
  const { cleanAiQuiz } = require('../server/ai.js');
  const good = QUIZ.questions[0];
  const quiz = cleanAiQuiz({
    title: '식물', summary: '', objectives: ['가', '나'],
    questions: [good, { ...good, answerIndex: 7 }, { ...good, choices: ['잎', '잎', '꽃', '씨'] }, { ...QUIZ.questions[2], choices: ['X', 'O'], answerIndex: 1 }, null],
  }, 8);
  assert.equal(quiz.questions.length, 2);
  assert.deepEqual([quiz.questions[1].choices, quiz.questions[1].answerIndex], [['O', 'X'], 0]);
  assert.throws(() => cleanAiQuiz({ questions: [{ ...good, answerIndex: 9 }] }, 5), /쓸 수 있는 문항/);
});
