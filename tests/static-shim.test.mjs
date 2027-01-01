// 정적 사이트 백엔드(static-shim.js) 검사 — 브라우저 하나를 vm 컨텍스트로 흉내 낸다.
// 기기(device)는 localStorage를, 탭(tab)은 sessionStorage와 전역을 따로 가진다.
// 가짜 Supabase로 학생 기기와 교사 컴퓨터를 이어 답안이 오가는지도 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (f) => readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
const SRC = { core: read('bq-core.js'), net: read('net-supabase.js'), shim: read('static-shim.js') };
const SAMPLE = 'demo-quiz-photosynthesis';

function makeStorage(quota = Infinity) {
  const map = new Map();
  return {
    map, quota,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem(k, v) {
      let used = 0;
      for (const [key, val] of map) if (key !== k) used += key.length + val.length;
      if (used + k.length + String(v).length > this.quota) throw new Error('QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem: (k) => map.delete(k),
    json(k) { return map.has(k) ? JSON.parse(map.get(k)) : null; },
  };
}

// 가짜 시계와 실시간 채널. online=false면 supabase-js가 없는 것과 같다.
function makeWorld() {
  let now = 1_700_000_000_000, seq = 0;
  const timers = new Map(), channels = new Set();
  const after = (fn, ms = 0) => { seq += 1; timers.set(seq, { at: now + Math.max(0, Number(ms) || 0), seq, fn }); return seq; };
  const settle = () => new Promise((r) => setImmediate(r));
  const topicOf = (name) => [...channels].filter((c) => c.name === name);
  const syncPresence = (name) => { for (const c of topicOf(name)) after(() => { if (channels.has(c)) for (const h of c.presence) h(); }, 10); };
  const createClient = (owner) => {
    const mine = [];
    return {
      channel(name) {
        const c = { name, key: `k${(seq += 1)}`, presence: [], broadcast: {}, state: null };
        const ch = {
          on(type, f, cb) { if (type === 'presence') c.presence.push(cb); else c.broadcast[f.event] = cb; return ch; },
          subscribe(cb) { after(() => { channels.add(c); syncPresence(name); cb('SUBSCRIBED'); }, 20); return ch; },
          track(s) { c.state = JSON.parse(JSON.stringify(s)); syncPresence(name); return Promise.resolve('ok'); },
          presenceState: () => Object.fromEntries(topicOf(name).filter((x) => x.state).map((x) => [x.key, [x.state]])),
          send({ event, payload }) {
            const raw = JSON.stringify(payload);
            world.sent.push({ owner, name, event, payload: JSON.parse(raw), joined: channels.has(c) });
            for (const x of topicOf(name)) if (x !== c) after(() => { if (channels.has(x) && x.broadcast[event]) x.broadcast[event]({ payload: JSON.parse(raw) }); }, 30);
            return Promise.resolve('ok');
          },
        };
        mine.push(c);
        return ch;
      },
      removeAllChannels() { for (const c of mine) if (channels.delete(c)) syncPresence(c.name); return Promise.resolve(); },
    };
  };
  const world = {
    sent: [],
    now: () => now,
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next.t.at || (t.at === next.t.at && t.seq < next.t.seq))) next = { id, t };
        if (!next) break;
        timers.delete(next.id);
        now = Math.max(now, next.t.at);
        next.t.fn();
        await settle();
      }
      now = end;
    },
    // 페이지 하나를 연다
    open(device, { path = '/world.html', search = '', online = true, gen = null, host = 'nalssam.github.io', local = device } = {}) {
      const listeners = {};
      const window = {
        localStorage: local, sessionStorage: makeStorage(),
        addEventListener: (e, f) => (listeners[e] = listeners[e] || []).push(f),
        dispatchEvent: (e) => { for (const f of listeners[e.type] || []) f(e); return true; },
        fetch: async (u) => { window.passed.push(String(u)); return new Response('{}'); },
        passed: [], listeners,
      };
      const FakeDate = class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
      const ctx = vm.createContext({
        window, self: window, console, Date: FakeDate, URL, URLSearchParams, Response, Headers, FormData, TextDecoder, TextEncoder,
        CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } },
        location: { hostname: host, host, protocol: 'https:', search, href: `https://${host}/mdbf2026${path}${search}` },
        setTimeout: after, clearTimeout: (id) => timers.delete(id),
      });
      if (gen) window.BQGen = gen;
      if (online) { window.supabase = { createClient: () => createClient(device) }; window.BQ_NET = { supabaseUrl: 'https://x.supabase.co', supabaseKey: 'k', BUDGET: 60 }; }
      for (const s of [SRC.core, SRC.net, SRC.shim]) vm.runInContext(s, ctx);
      const page = { window, ctx };
      page.call = async (method, url, body, headers) => {
        const res = await window.fetch(url, { method, headers, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
        return { status: res.status, ...(await res.json()) };
      };
      return page;
    },
  };
  return world;
}
// 첫 화면에서 입장해 세션까지 저장한다 (landing.js가 하는 일)
async function enter(w, device, code, name, extra = {}) {
  const page = w.open(device, { path: '/', online: false });
  const r = await page.call('POST', 'api/join', { code, name, avatar: 'fox', ...extra });
  if (r.status === 200) device.setItem('bq_student', JSON.stringify({ classId: r.classId, studentId: r.student.id, secret: r.student.secret, code, name: r.student.name, avatar: 'fox' }));
  return r;
}
const who = (r) => ({ classId: r.classId, studentId: r.student.id, secret: r.student.secret });
const stateOf = (page, r) => page.call('GET', `api/student/state?${new URLSearchParams(who(r))}`);
const quizOf = (title, n = 2) => ({ title, objectives: ['목표 하나', '목표 둘'], questions: Array.from({ length: n }, (_, i) => ({ prompt: `${title} ${i + 1}번`, choices: ['가', '나', '다', '라'], answerIndex: 1, explanation: '나예요.', hint: '두 번째 글자예요.', objectiveIndex: i % 2 })) });

// 교사 컴퓨터: 학급을 만들고 교사 화면을 연다
async function openTeacher(w, device = makeStorage(), opts) {
  const home = w.open(device, { path: '/', online: false });
  const made = await home.call('POST', 'api/teacher/classes', { className: '3학년 2반', teacherName: '김선생', mapKey: 'desert' });
  const session = { classId: made.classId, teacherKey: made.teacherKey, name: made.name, code: made.code, teacherName: made.teacherName, mapKey: made.mapKey };
  device.setItem('bq_teacher_classes', JSON.stringify([session]));
  return teacherPage(w, device, session, opts);
}
function teacherPage(w, device, session, opts = {}) {
  const page = w.open(device, { path: '/teacher.html', ...opts });
  const base = `api/teacher/classes/${session.classId}`;
  const api = (method, p = '', body) => page.call(method, base + p, body, { 'x-teacher-key': session.teacherKey });
  const events = [];
  const connect = () => {
    const sock = page.window.bqTeacherConnect(session);
    for (const e of ['connect', 'net:status', 'student:joined', 'student:presence', 'progress:update', 'leaderboard:update', 'quiz:launched', 'quiz:closed']) sock.on(e, (d) => events.push([e, d === undefined ? d : JSON.parse(JSON.stringify(d))]));
    return sock;
  };
  const of = (e) => events.filter((x) => x[0] === e).map((x) => x[1]);
  return { page, api, session, device, events, of, connect };
}
async function openPupil(w, device, joined, opts) {
  const page = w.open(device, opts);
  const events = [];
  const state = await stateOf(page, joined);
  const sock = page.window.io();
  for (const e of ['net:status', 'quiz:launched', 'quiz:closed', 'quiz:updated', 'world:map', 'student:renamed', 'student:kicked', 'w:reject', 'leaderboard:update']) sock.on(e, (d) => events.push([e, JSON.parse(JSON.stringify(d))]));
  sock.on('connect', () => sock.emit('join', { mode: 'world' }));
  return { page, sock, state, events, of: (e) => events.filter((x) => x[0] === e).map((x) => x[1]) };
}

test('solo trial: join, answer in two steps, reload keeps answers and points, kills stay separate', async () => {
  const w = makeWorld(), tablet = makeStorage();
  const r = await enter(w, tablet, 'demo01', '토끼');
  assert.equal(r.status, 200);
  assert.equal(r.classId, 'DEMO01');
  assert.equal(r.solo, true);
  assert.equal(r.activeQuiz.id, SAMPLE);
  assert.equal(JSON.stringify(r.activeQuiz).includes('answerIndex'), false);
  assert.equal(r.leaderboard.studentCount, 1, 'no fake friends');

  const p = w.open(tablet);
  const ask = (qi, ci) => p.call('POST', 'api/answer', { ...who(r), quizId: SAMPLE, questionIndex: qi, choiceIndex: ci, timeMs: 900 });
  const first = await ask(0, 0);
  assert.equal(first.done, false);
  assert.ok(first.hint);
  assert.equal(first.answerIndex, undefined);
  const again = await stateOf(w.open(tablet), r);
  assert.equal(again.pending['0'].firstChoice, 0, 'the first miss survives a reload');
  const second = await ask(0, 1);
  assert.equal(second.points, 80);
  assert.equal((await ask(1, 2)).points, 130);
  assert.equal((await ask(1, 2)).status, 409);
  assert.equal((await p.call('POST', 'api/answer', { ...who(r), quizId: 'other', questionIndex: 2, choiceIndex: 0 })).status, 409);

  const k = await p.call('POST', 'api/kill', { ...who(r), level: 1 });
  assert.deepEqual([k.points, k.battlePoints, k.totalPoints], [120, 120, 210]);

  const s = await stateOf(w.open(tablet), r);
  assert.equal(s.student.points, 210);
  assert.equal(s.student.battlePoints, 120);
  assert.equal(s.leaderboard.classTotal, 210);
  assert.equal(s.myAnswers['0'].tries, 2);
  assert.equal(s.myAnswers['1'].correct, true);
});

test('giant boss: same reward and limit as the server, kept over a reload', async () => {
  const w = makeWorld(), tablet = makeStorage();
  const r = await enter(w, tablet, 'DEMO01', '토끼');
  const kill = async (level) => (await w.open(tablet).call('POST', 'api/kill', { ...who(r), level }));
  const first = await kill(6);
  assert.deepEqual([first.points, first.battlePoints, first.totalPoints], [200, 200, 0]);
  assert.equal((await kill(6)).points, 0, 'a reload does not open it again');
  await w.advance(60_000);
  assert.equal((await kill(6)).battlePoints, 400);
  assert.equal((await kill(7)).status, 400);
});

test('friends see the level of stored points at once, and each level-up without an extra message', async () => {
  const w = makeWorld(), ta = makeStorage(), tb = makeStorage();
  const a = await enter(w, ta, 'ABC234', '토끼'), b = await enter(w, tb, 'ABC234', '거북이');
  await w.open(ta).call('POST', 'api/kill', { ...who(a), level: 1 });
  const pa = await openPupil(w, ta, a);
  await w.advance(4000);
  const pb = await openPupil(w, tb, b);
  const seen = [];
  for (const e of ['world:state', 'p:level', 'p:fest']) pb.sock.on(e, (d) => seen.push([e, JSON.parse(JSON.stringify(d))]));
  await w.advance(5000);
  const first = seen.find(([e]) => e === 'world:state')[1].players.find((p) => p.id === a.student.id);
  assert.equal(first.lv, 3);
  const kinds = new Set(w.sent.map((m) => m.event));
  await pa.page.call('POST', 'api/kill', { ...who(a), level: 6 });
  await w.advance(2000);
  assert.deepEqual(seen.filter(([e]) => e === 'p:level').map(([, d]) => d), [{ id: a.student.id, lv: 5 }]);
  pa.sock.emit('p:fest', { x: 1, y: 12, z: 3 });
  await w.advance(1000);
  assert.deepEqual(seen.filter(([e]) => e === 'p:fest').map(([, d]) => d), [{ id: a.student.id, x: 1, y: 12, z: 3 }]);
  assert.deepEqual(w.sent.map((m) => m.event).filter((e) => !kinds.has(e) && e !== 'act'), []);
});

test('practice repairs a wrong answer once', async () => {
  const w = makeWorld(), tablet = makeStorage();
  const r = await enter(w, tablet, 'DEMO01', '토끼');
  const p = w.open(tablet);
  const send = (route, qi, ci) => p.call('POST', route, { ...who(r), quizId: SAMPLE, questionIndex: qi, choiceIndex: ci });
  assert.equal((await send('api/practice-answer', 4, 1)).status, 409);
  assert.equal((await send('api/answer', 4, 0)).done, true, 'O/X is decided at once');
  const fix = await send('api/practice-answer', 4, 1);
  assert.deepEqual([fix.points, fix.repaired], [50, true]);
  assert.equal((await send('api/practice-answer', 4, 1)).points, 0);
  assert.equal((await p.call('POST', 'api/practice-answer', { ...who(r), quizId: 'nope', questionIndex: 0, choiceIndex: 0 })).status, 404);
});

test('identity: another room, another pupil on the same tablet, renaming, wrong secret', async () => {
  const w = makeWorld(), tablet = makeStorage();
  const a = await enter(w, tablet, 'ABC234', '토끼');
  assert.equal(a.activeQuiz, null, 'a real class waits for the teacher');
  assert.equal(a.classId, 'ABC234');
  await w.open(tablet).call('POST', 'api/kill', { ...who(a), level: 5 });

  const otherRoom = await enter(w, tablet, 'XYZ789', '토끼', { studentId: a.student.id, secret: a.student.secret });
  assert.notEqual(otherRoom.student.id, a.student.id);
  assert.equal(otherRoom.student.battlePoints, 0);

  const second = await enter(w, tablet, 'ABC234', '거북이', { studentId: a.student.id, secret: a.student.secret });
  assert.notEqual(second.student.id, a.student.id, 'a different nickname is a different pupil');
  const back = await enter(w, tablet, 'ABC234', '토끼');
  assert.equal(back.student.id, a.student.id);
  assert.equal(back.student.battlePoints, 10);

  const renamed = await enter(w, tablet, 'ABC234', '산토끼', { studentId: a.student.id, secret: a.student.secret, rename: true });
  assert.equal(renamed.student.id, a.student.id);
  assert.equal((await enter(w, tablet, 'ABC234', '거북이', { studentId: a.student.id, secret: a.student.secret, rename: true })).status, 409);
  assert.equal((await enter(w, tablet, 'ABC234', '거북이', { other: true })).status, 409);

  const p = w.open(tablet);
  assert.equal((await p.call('POST', 'api/kill', { ...who(a), secret: 'x', level: 5 })).status, 403);
  assert.equal((await stateOf(p, { classId: 'ABC234', student: { id: a.student.id, secret: 'x' } })).status, 404);
  assert.equal((await enter(w, tablet, 'ab', '토끼')).status, 404);
  assert.equal((await enter(w, tablet, 'ABC234', '   ')).status, 400);
});

test('old single-slot data keeps its points and answers', async () => {
  const w = makeWorld(), tablet = makeStorage();
  tablet.setItem('bq_demo_state', JSON.stringify({
    student: { id: 'stu-old', secret: 'demo', name: '토끼', avatar: 'pig', points: 740, correct: 2, answered: 3, streak: 1, bestStreak: 2, defense: 4 },
    answers: { 0: { choiceIndex: 1, correct: true, points: 160 }, 1: { choiceIndex: 0, correct: false, points: 0 } }, answersQuizId: SAMPLE,
    room: 'QWER12', inventory: { coins: 9, decors: { ice: 2 }, cosmetics: ['hat:cap'], hat: 'cap', pet: null }, practice: {},
  }));
  const p = w.open(tablet, { online: false });
  const s = await stateOf(p, { classId: 'QWER12', student: { id: 'stu-old', secret: 'demo' } });
  assert.equal(s.student.points, 740);
  assert.equal(s.student.battlePoints, 0);
  assert.equal(s.inventory.coins, 9);
  assert.equal(s.student.hat, 'cap');
  assert.equal(s.activeQuiz, null);
  assert.equal(s.reviewQuiz.id, SAMPLE);
  assert.equal(s.reviewAnswers['0'].correct, true);
  assert.equal(tablet.getItem('bq_demo_state'), null);
});

test('storage: at most 60 records, old ones make room, blocked storage still works in this tab', async () => {
  const w = makeWorld(), tablet = makeStorage();
  const first = await enter(w, tablet, 'ABC234', '학생0');
  tablet.setItem(`bq_combat_${first.student.id}`, '{}');
  const page = w.open(tablet, { online: false });
  for (let i = 1; i <= 60; i++) await page.call('POST', 'api/join', { code: 'ABC234', name: `학생${i}` });
  assert.equal(tablet.json('bq_static_index').length, 60);
  assert.equal(tablet.getItem(`bq_static_p_${first.student.id}`), null);
  assert.equal(tablet.getItem(`bq_combat_${first.student.id}`), null);

  const small = makeStorage(3500);
  let last;
  for (let i = 0; i < 12; i++) last = await enter(w, small, 'ABC234', `학생${i}`);
  assert.equal((await stateOf(w.open(small), last)).status, 200, 'the newest record is kept when storage is full');

  const full = makeStorage(0);
  const p = w.open(full, { online: false });
  let warned = 0;
  p.window.addEventListener('bq-storage', () => { warned += 1; });
  const r = await p.call('POST', 'api/join', { code: 'DEMO01', name: '토끼' });
  const a = await p.call('POST', 'api/answer', { ...who(r), quizId: SAMPLE, questionIndex: 0, choiceIndex: 1 });
  assert.equal(a.totalPoints, 130);
  assert.equal((await stateOf(p, r)).student.points, 130);
  assert.equal(warned, 1);
});

test('only this site\'s api/ is intercepted', async () => {
  const w = makeWorld();
  const p = w.open(makeStorage());
  await p.window.fetch('https://x.supabase.co/realtime/v1/api/broadcast', { method: 'POST', body: '{}' });
  await p.window.fetch('data/api.json');
  assert.equal(p.window.passed.length, 2);
  assert.equal((await p.call('GET', 'api/nope')).status, 404);
  assert.equal((await p.call('GET', '/mdbf2026/api/nope')).status, 404);
  const before = p.window.io;
  assert.throws(() => { 'use strict'; p.window.io = () => 1; });
  assert.equal(p.window.io, before);
  const server = w.open(makeStorage(), { host: 'localhost:3000' });
  assert.equal(server.window.BQ_DEMO, false);
  assert.equal(server.window.io, undefined);
});

test('teacher: create class, write, validate, review gate, edit, delete', async () => {
  const w = makeWorld();
  const gen = { generateHeuristic: ({ title, numQuestions }) => quizOf(title || '자동', numQuestions) };
  const t = await openTeacher(w, makeStorage(), { online: false, gen });
  const cls = await t.api('GET');
  assert.match(cls.code, /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal(cls.mapKey, 'desert');
  assert.deepEqual(cls.settings, { showRanking: false });
  assert.deepEqual(cls.quizzes.map((q) => [q.title, q.status, q.source]), [['예시: 광합성', 'draft', 'teacher']]);
  assert.notEqual(cls.quizzes[0].id, SAMPLE);
  assert.equal((await t.page.call('GET', `api/teacher/classes/${cls.id}`, undefined, { 'x-teacher-key': 'no' })).status, 403);
  assert.equal((await t.page.call('GET', 'api/teacher/classes/none', undefined, { 'x-teacher-key': 'no' })).status, 404);

  const auto = await t.api('POST', '/quizzes', { sourceText: '가'.repeat(40), sourceTitle: '자료', numQuestions: 5 });
  assert.deepEqual([auto.engine, auto.requested, auto.made, auto.quiz.source, auto.quiz.reviewedAt], ['heuristic', 5, 5, 'auto', null]);
  const blocked = await t.api('POST', `/quizzes/${auto.quiz.id}/launch`, {});
  assert.deepEqual([blocked.status, blocked.needsReview], [409, true]);
  const saved = await t.api('PUT', `/quizzes/${auto.quiz.id}`, { title: '확인했음' });
  assert.ok(saved.quiz.reviewedAt);
  assert.equal((await t.api('POST', `/quizzes/${auto.quiz.id}/launch`, {})).quiz.status, 'live');

  const draft = await t.api('POST', '/quizzes', { quiz: { title: '빈 초안', questions: [] } });
  const bad = await t.api('POST', `/quizzes/${draft.quiz.id}/launch`, {});
  assert.equal(bad.status, 400);
  assert.ok(bad.errors.length);
  const badEdit = await t.api('PUT', `/quizzes/${draft.quiz.id}`, { questions: [{ prompt: '', choices: ['1', '1'], answerIndex: 5 }] });
  assert.equal(badEdit.status, 400);
  assert.equal((await t.api('GET')).quizzes.find((q) => q.id === draft.quiz.id).questions.length, 0, 'nothing changed');
  assert.deepEqual((await t.api('DELETE', `/quizzes/${draft.quiz.id}`)).ok, true);
  assert.equal((await t.api('PUT', '/map', { mapKey: 'moon' })).status, 400);
  assert.equal((await t.api('PUT', '/settings', { showRanking: 'yes' })).status, 400);
  assert.deepEqual((await t.api('PUT', '/settings', { showRanking: true })).settings, { showRanking: true });
  assert.equal((await t.api('POST', '/quizzes', { sourceText: '짧다' })).status, 400);

  const noGen = teacherPage(w, t.device, t.session, { online: false });
  const e = await noGen.api('POST', '/quizzes', { sourceText: '가'.repeat(40) });
  assert.equal(e.status, 503);
  assert.match(e.error, /AI에게 부탁하기/);
});

test('material: pasted text, text files (also EUC-KR), other files point to the AI helper', async () => {
  const w = makeWorld();
  const t = await openTeacher(w, makeStorage(), { online: false });
  const text = await t.api('POST', '/material', { text: ' 식물은 빛을 받아요. ', title: '' });
  assert.deepEqual([text.kind, text.title, text.sourceText], ['text', '붙여넣은 자료', '식물은 빛을 받아요.']);
  const send = (name, data) => { const f = new FormData(); f.append('file', new File([data], name)); return t.api('POST', '/material', f); };
  assert.equal((await send('광합성.txt', '\ufeff빛과 물')).sourceText, '빛과 물');
  assert.equal((await send('old.csv', Uint8Array.from([0xb0, 0xa1, 0xb3, 0xaa]))).sourceText, '가나');
  const pdf = await send('책.pdf', 'x');
  assert.equal(pdf.status, 400);
  assert.match(pdf.error, /AI에게 부탁하기.*붙여넣/);
  assert.equal((await t.api('POST', '/material', { url: 'https://example.com' })).status, 400);
});

test('class over the net: launch, answers reach the teacher, close, review, fresh round, insights', async () => {
  const w = makeWorld();
  const t = await openTeacher(w);
  const sock = t.connect();
  const joined = await enter(w, makeStorage(), t.session.code, '토끼', { mapKey: 'desert' });
  assert.equal(joined.mapKey, 'desert');
  const tabletA = makeStorage(), tabletB = makeStorage();
  const ja = await enter(w, tabletA, t.session.code, '토끼'), jb = await enter(w, tabletB, t.session.code, '거북이');
  const a = await openPupil(w, tabletA, ja), b = await openPupil(w, tabletB, jb);
  await w.advance(6000);
  assert.equal(sock.connected, true);
  assert.equal(t.of('net:status').at(-1).status, 'connected');
  assert.deepEqual(t.of('student:joined').map((x) => x.student.name).sort(), ['거북이', '토끼']);
  assert.ok(t.of('student:presence').some((x) => x.studentId === ja.student.id && x.online));
  assert.equal((await stateOf(a.page, ja)).className, '3학년 2반');

  const made = await t.api('POST', '/quizzes', { quiz: quizOf('분수') });
  const { quiz, delivered } = await t.api('POST', `/quizzes/${made.quiz.id}/launch`, {});
  assert.equal(delivered, true);
  await w.advance(500);
  assert.equal(a.of('quiz:launched')[0].quiz.title, '분수');
  assert.match(a.of('quiz:launched')[0].launchId, new RegExp(`^${quiz.id}:`));
  assert.equal(JSON.stringify(a.events).includes('answerIndex'), false);
  await t.api('POST', `/quizzes/${quiz.id}/launch`, {}); // 두 번 눌러도 학생 화면은 그대로
  await w.advance(500);
  assert.equal(a.of('quiz:launched').length, 1);

  const ask = (p, j, qi, ci) => p.page.call('POST', 'api/answer', { ...who(j), quizId: quiz.id, questionIndex: qi, choiceIndex: ci, timeMs: 1000 });
  await ask(a, ja, 0, 1);
  await ask(b, jb, 0, 3);
  await w.advance(1000);
  let live = await t.api('GET', '/live');
  const row = (name) => live.students.find((s) => s.name === name);
  assert.equal(row('토끼').answers[0].firstCorrect, true);
  assert.equal(row('토끼').points, 130);
  assert.equal(row('토끼').online, true);
  assert.equal(row('거북이').trying[0], true);
  await ask(b, jb, 0, 1);
  await w.advance(1000);
  live = await t.api('GET', '/live');
  assert.equal(row('거북이').answers[0].tries, 2);
  assert.ok(t.of('progress:update').some((p) => p.name === '거북이' && p.done && p.points === 80));
  assert.equal(t.of('leaderboard:update').at(-1).classTotal, 210);
  assert.equal(b.of('leaderboard:update').at(-1).rankings.find((r) => r.id === ja.student.id).points, 130, 'friends see it in the class total');
  assert.ok(w.sent.filter((m) => m.event === 'report').every((m) => m.name === `bq:${t.session.code}:t` && !m.joined));

  // 새로고침해도 이어서 푼다
  a.sock.close();
  const a2 = await openPupil(w, tabletA, ja);
  assert.equal(a2.state.activeQuiz.id, quiz.id);
  assert.equal(a2.state.myAnswers['0'].correct, true);
  await w.advance(5000);
  assert.equal(a2.of('quiz:launched').length, 0);

  // 정답 고치기 → 학생 기기와 교사 화면 모두 다시 채점, 포인트는 줄지 않는다
  const fixedQuestions = quiz.questions.map((q, i) => (i === 0 ? { ...q, answerIndex: 3 } : q));
  const edit = await t.api('PUT', `/quizzes/${quiz.id}`, { questions: fixedQuestions });
  assert.equal(edit.regraded, 2);
  await w.advance(3000);
  assert.equal(b.of('quiz:updated').length, 1);
  const bs = await stateOf(b.page, jb);
  assert.equal(bs.student.points, 130);
  assert.equal((await stateOf(a2.page, ja)).student.points, 130);
  assert.equal((await t.api('PUT', `/quizzes/${quiz.id}`, { questions: fixedQuestions.slice(1) })).status, 409);

  await t.api('POST', `/quizzes/${quiz.id}/close`, {});
  await w.advance(500);
  assert.deepEqual(a2.of('quiz:closed'), [{ quizId: quiz.id }]);
  assert.equal((await ask(a2, ja, 1, 1)).status, 409);
  const review = await stateOf(a2.page, ja);
  assert.equal(review.activeQuiz, null);
  assert.equal(review.reviewQuiz.id, quiz.id);
  assert.equal((await a2.page.call('POST', 'api/practice-answer', { ...who(ja), quizId: quiz.id, questionIndex: 0, choiceIndex: 3 })).repaired, true);
  await w.advance(4000);
  const ins = await t.api('GET', '/insights');
  assert.equal(ins.quiz.id, quiz.id);
  assert.equal(ins.perStudent.find((s) => s.name === '토끼').repaired, 1);

  const fresh = await t.api('POST', `/quizzes/${quiz.id}/launch`, { fresh: true });
  assert.notEqual(fresh.quiz.id, quiz.id);
  assert.equal(fresh.quiz.title, '분수 (2회차)');
  await w.advance(1000);
  const s2 = await stateOf(a2.page, ja);
  assert.equal(s2.activeQuiz.id, fresh.quiz.id);
  assert.deepEqual(s2.myAnswers, {});
  assert.equal(s2.student.points, 180);

  await t.api('PUT', '/map', { mapKey: 'snow' });
  await w.advance(1000);
  assert.deepEqual(a2.of('world:map'), [{ mapKey: 'snow' }]);
  assert.equal((await stateOf(w.open(tabletA), ja)).mapKey, 'snow');
});

test('answers given while the teacher was away arrive when the teacher opens the page', async () => {
  const w = makeWorld();
  const t = await openTeacher(w);
  let sock = t.connect();
  const tablet = makeStorage();
  const j = await enter(w, tablet, t.session.code, '토끼');
  const p = await openPupil(w, tablet, j);
  await w.advance(4000);
  const { quiz } = await t.api('POST', `/quizzes/${(await t.api('GET')).quizzes[0].id}/launch`, {});
  await w.advance(1000);
  sock.close();
  await w.advance(3000);
  await p.page.call('POST', 'api/answer', { ...who(j), quizId: quiz.id, questionIndex: 0, choiceIndex: 1, timeMs: 1000 });
  await w.advance(5000);
  assert.equal(w.sent.filter((m) => m.event === 'report').length, 0, 'nobody is there to read it');
  const t2 = teacherPage(w, t.device, t.session);
  sock = t2.connect();
  await w.advance(8000);
  const live = await t2.api('GET', '/live');
  assert.equal(live.students.find((s) => s.name === '토끼').answers[0].correct, true);
  assert.equal(p.of('quiz:closed').length, 0);
  assert.equal(p.of('quiz:launched').length, 1);
  // 학생이 나가도 기록은 남는다
  p.sock.close();
  await w.advance(2000);
  const after = await t2.api('GET', '/live');
  assert.equal(after.students[0].online, false);
  assert.equal(after.students[0].points, 130);
});

test('rename and remove a pupil, also when the tablet was off', async () => {
  const w = makeWorld();
  const t = await openTeacher(w);
  t.connect();
  const ta = makeStorage(), tb = makeStorage();
  const ja = await enter(w, ta, t.session.code, '나쁜말'), jb = await enter(w, tb, t.session.code, '거북이');
  const a = await openPupil(w, ta, ja), b = await openPupil(w, tb, jb);
  await w.advance(5000);
  assert.equal((await t.api('PUT', `/students/${ja.student.id}`, { name: '거북이' })).status, 409);
  a.sock.close();
  await w.advance(1000);
  assert.equal((await t.api('PUT', `/students/${ja.student.id}`, { name: '토끼' })).student.name, '토끼');
  const a2 = await openPupil(w, ta, ja);
  await w.advance(15000);
  assert.deepEqual(a2.of('student:renamed').at(-1), { name: '토끼' });
  assert.equal(ta.json('bq_student').name, '토끼');
  assert.equal((await t.api('GET')).students.find((s) => s.id === ja.student.id).name, '토끼');
  assert.equal((await enter(w, ta, t.session.code, '토끼', { studentId: ja.student.id, secret: ja.student.secret })).student.id, ja.student.id);

  assert.equal((await t.api('DELETE', `/students/${jb.student.id}`)).ok, true);
  await w.advance(1000);
  assert.equal(b.of('student:kicked').length, 1);
  assert.equal((await stateOf(b.page, jb)).status, 404);
  await w.advance(3000);
  assert.deepEqual((await t.api('GET')).students.map((s) => s.name), ['토끼']);
  assert.equal((await t.api('DELETE', `/students/${jb.student.id}`)).status, 404);
});

test('forged reports cannot invent answers, other quizzes or lower points', async () => {
  const w = makeWorld();
  const t = await openTeacher(w);
  t.connect();
  const tablet = makeStorage();
  const j = await enter(w, tablet, t.session.code, '토끼');
  const p = await openPupil(w, tablet, j);
  await w.advance(4000);
  const { quiz } = await t.api('POST', `/quizzes/${(await t.api('GET')).quizzes[0].id}/launch`, {});
  await w.advance(500);
  await p.page.call('POST', 'api/answer', { ...who(j), quizId: quiz.id, questionIndex: 0, choiceIndex: 1 });
  await w.advance(2000);
  const evil = w.open(makeStorage()).window.supabase.createClient().channel(`bq:${t.session.code}:t`);
  const send = (payload) => evil.send({ type: 'broadcast', event: 'report', payload });
  send({ id: j.student.id, student: { name: '토끼', points: 0 }, subs: { [quiz.id]: { answers: { 0: { choiceIndex: 0, correct: false }, 1: { choiceIndex: 99 }, 2: { choiceIndex: 0, correct: true, points: 9999 } } }, nope: { answers: {} } } });
  send({ id: '__proto__', student: { name: 'x' } });
  send({ id: 'ok', student: { name: '<img src=x onerror=1>' }, subs: 'zzz' });
  await w.advance(1000);
  const live = await t.api('GET', '/live');
  const me = live.students.find((s) => s.id === j.student.id);
  assert.equal(me.points, 130);
  assert.equal(me.answers[0].correct, true, 'an answer the teacher already has is kept');
  assert.equal(me.answers[1], null);
  assert.equal(me.answers[2].correct, false, 'graded with the teacher\'s own key');
  assert.equal(live.students.length, 2);
});

test('shared quiz link works without the net and gives way to the teacher', async () => {
  const w = makeWorld();
  const tablet = makeStorage();
  const home = w.open(tablet, { path: '/', online: false });
  home.window.BQShim.importSharedQuiz('ABC234', { ...quizOf('숙제'), id: 'hw-1' });
  const j = await enter(w, tablet, 'ABC234', '토끼');
  assert.equal(j.activeQuiz.id, 'hw-1');
  const p = w.open(tablet, { online: false });
  assert.equal((await p.call('POST', 'api/answer', { ...who(j), quizId: 'hw-1', questionIndex: 0, choiceIndex: 1 })).points, 130);
  assert.throws(() => home.window.BQShim.importSharedQuiz('ABC234', { id: 'x', questions: [] }), /올바르지/);
  const sock = p.window.io();
  assert.equal(sock.connected, false);
  let st = null;
  sock.on('net:status', (d) => { st = d.status; });
  await w.advance(10);
  assert.equal(st, 'offline');

  // 같은 학급의 교사가 다른 퀴즈를 시작하면 링크 퀴즈는 복습으로 넘어간다
  const t = await openTeacher(w);
  t.connect();
  const other = makeStorage();
  w.open(other, { path: '/', online: false }).window.BQShim.importSharedQuiz(t.session.code, { ...quizOf('숙제'), id: 'hw-2' });
  const j2 = await enter(w, other, t.session.code, '거북이');
  const p2 = await openPupil(w, other, j2);
  await p2.page.call('POST', 'api/answer', { ...who(j2), quizId: 'hw-2', questionIndex: 0, choiceIndex: 1 });
  await w.advance(5000);
  assert.equal((await stateOf(p2.page, j2)).activeQuiz.id, 'hw-2', 'stays while the teacher has started nothing');
  const { quiz } = await t.api('POST', `/quizzes/${(await t.api('GET')).quizzes[0].id}/launch`, {});
  await w.advance(1000);
  assert.equal((await stateOf(p2.page, j2)).activeQuiz.id, quiz.id);
  await t.api('POST', `/quizzes/${quiz.id}/close`, {});
  await w.advance(1000);
  assert.equal((await stateOf(p2.page, j2)).reviewQuiz.id, 'hw-2');
});

test('solo socket: connected, saves style, takes decor blocks from the stock', async () => {
  const w = makeWorld(), tablet = makeStorage();
  const j = await enter(w, tablet, 'DEMO01', '토끼');
  const key = `bq_static_p_${j.student.id}`;
  const rec = tablet.json(key);
  rec.student.inventory.decors = { ice: 1 };
  rec.student.inventory.cosmetics = ['hat:cap'];
  tablet.setItem(key, JSON.stringify(rec));
  const p = await openPupil(w, tablet, j);
  let world = null;
  p.sock.on('world:state', (d) => { world = d; });
  await w.advance(100);
  assert.equal(p.sock.connected, true);
  assert.equal(p.of('net:status').at(-1).status, 'solo');
  assert.ok(world);
  p.sock.emit('p:style', { hat: 'cap', pet: null });
  p.sock.emit('p:style', { hat: 'crown', pet: null });
  p.sock.emit('w:place', { key: '1,1,1', type: 'ice' });
  p.sock.emit('w:place', { key: '1,2,1', type: 'ice' });
  assert.deepEqual(p.of('w:reject'), [{ key: '1,2,1' }]);
  const s = await stateOf(p.page, j);
  assert.equal(s.student.hat, 'cap');
  assert.equal(s.inventory.decors.ice, 0);
  assert.equal(w.sent.length, 0, 'the trial never uses the net');
});

test('a second teacher computer (teacher link) follows the running quiz', async () => {
  const w = makeWorld();
  const t = await openTeacher(w);
  t.connect();
  await w.advance(1000);
  const { quiz } = await t.api('POST', `/quizzes/${(await t.api('GET')).quizzes[0].id}/launch`, {});
  const tablet = makeStorage();
  const j = await enter(w, tablet, t.session.code, '토끼');
  const p = await openPupil(w, tablet, j);
  await w.advance(5000);
  const pc = makeStorage();
  pc.setItem('bq_teacher_classes', JSON.stringify([t.session]));
  const t2 = teacherPage(w, pc, t.session);
  t2.connect();
  await w.advance(12000);
  assert.equal((await t2.api('GET')).activeQuizId, quiz.id);
  await t2.api('POST', `/quizzes/${quiz.id}/close`, {});
  await w.advance(2000);
  assert.equal(p.of('quiz:closed').length, 1);
  assert.equal((await t.api('GET')).activeQuizId, null);
  assert.equal(p.of('quiz:launched').length <= 1, true);
});

test('backup: export, import on another computer, broken files are refused', async () => {
  const w = makeWorld();
  const t = await openTeacher(w);
  t.connect();
  const tablet = makeStorage();
  const j = await enter(w, tablet, t.session.code, '토끼');
  const p = await openPupil(w, tablet, j);
  await w.advance(4000);
  const { quiz } = await t.api('POST', `/quizzes/${(await t.api('GET')).quizzes[0].id}/launch`, {});
  await w.advance(500);
  await p.page.call('POST', 'api/answer', { ...who(j), quizId: quiz.id, questionIndex: 0, choiceIndex: 1 });
  await w.advance(2000);
  const file = JSON.parse(JSON.stringify(t.page.window.BQShim.exportTeacherData(t.session.classId)));
  const pc = makeStorage();
  const other = w.open(pc, { path: '/', online: false });
  const s = other.window.BQShim.importTeacherData(file);
  assert.equal(s.code, t.session.code);
  const t2 = teacherPage(w, pc, t.session, { online: false });
  const live = await t2.api('GET', '/live');
  assert.equal(live.students[0].answers[0].correct, true);
  assert.equal(live.students[0].points, 130);
  for (const bad of [null, {}, { kind: 'blockquest-class', cls: { id: '__proto__' } }]) assert.throws(() => other.window.BQShim.importTeacherData(bad), /백업 파일/);
  other.window.BQShim.removeTeacherData(s.classId);
  assert.equal(pc.getItem(`bq_teacher_store_${s.classId}`), null);
});

// 자주 쓰는 준비: 학급, 학생 한 명, 퀴즈 하나
async function classroom(n = 1) {
  const w = makeWorld(), t = await openTeacher(w), tablet = makeStorage();
  t.sock = t.connect();
  const j = await enter(w, tablet, t.session.code, '토끼');
  const p = await openPupil(w, tablet, j);
  await w.advance(4000);
  const make = async (title, count = n) => (await t.api('POST', '/quizzes', { quiz: quizOf(title, count) })).quiz;
  const launch = async (q, body = {}) => { const r = await t.api('POST', `/quizzes/${q.id}/launch`, body); await w.advance(1500); return r.quiz; };
  const answer = (pg, q, qi, ci) => pg.page.call('POST', 'api/answer', { ...who(j), quizId: q.id, questionIndex: qi, choiceIndex: ci, timeMs: 1000 });
  return { w, t, tablet, j, p, make, launch, answer };
}

test('a shared link opened at home wins over a stale quiz, but never over the live one', async () => {
  const { w, t, tablet, j, p, make, launch } = await classroom(2);
  const monday = await launch(await make('월요일'));
  p.sock.close();
  await w.advance(2000);
  await t.api('POST', `/quizzes/${monday.id}/close`, {}); // 학생은 끝났다는 소식을 못 들었다
  const link = (q) => w.open(tablet, { path: '/', online: false }).window.BQShim.importSharedQuiz(t.session.code, JSON.parse(JSON.stringify(q)));
  const homework = await make('숙제');
  link(homework);
  assert.equal((await stateOf(w.open(tablet, { online: false }), j)).activeQuiz.id, homework.id);
  // 이미 끝난 퀴즈의 링크를 다시 열면 이어서 풀 수 있다
  link(monday);
  assert.equal((await stateOf(w.open(tablet, { online: false }), j)).activeQuiz.id, monday.id);
  // 수업 중에 옛 링크를 열어도 접속하면 지금 퀴즈로 돌아온다
  const live = await launch(homework);
  let again = await openPupil(w, tablet, j);
  await w.advance(8000);
  assert.equal((await stateOf(again.page, j)).activeQuiz.id, live.id);
  again.sock.close();
  await w.advance(1000);
  link(monday);
  again = await openPupil(w, tablet, j);
  await w.advance(10000);
  assert.equal((await stateOf(again.page, j)).activeQuiz.id, live.id, 'the live quiz wins after sync');
});

test('a shared link never brings back an old answer key', async () => {
  const { w, t, tablet, j, p, make, launch } = await classroom();
  const q = await launch(await make('분수'));
  await t.api('POST', `/quizzes/${q.id}/close`, {});
  await t.api('PUT', `/quizzes/${q.id}`, { questions: q.questions.map((x) => ({ ...x, answerIndex: 0 })) });
  await w.advance(2000);
  p.page.window.BQShim.importSharedQuiz(t.session.code, JSON.parse(JSON.stringify(q)));
  const s = await stateOf(p.page, j);
  assert.equal(s.activeQuiz.id, q.id);
  assert.equal((await p.page.call('POST', 'api/answer', { ...who(j), quizId: q.id, questionIndex: 0, choiceIndex: 0 })).points, 130);
  void tablet;
});

test('full storage: writing a quiz fails loudly and changes nothing, a lesson goes on in the tab', async () => {
  const { t, make } = await classroom();
  const key = `bq_teacher_store_${t.session.classId}`;
  const q = await make('작은 퀴즈');
  const before = t.device.getItem(key);
  t.device.quota = [...t.device.map].reduce((n, [k, v]) => n + k.length + v.length, 0) + 60;
  const big = await t.api('POST', '/quizzes', { quiz: quizOf('넘침', 20) });
  assert.equal(big.status, 507); assert.match(big.error, /저장 공간/);
  assert.equal((await t.api('PUT', `/quizzes/${q.id}`, { title: '아주 긴 제목'.repeat(10) })).status, 507);
  assert.equal(t.device.getItem(key), before);
  assert.equal((await t.api('GET')).quizzes.some((x) => x.title === '넘침'), false);
  assert.ok(!t.page.window.bqStorageFull);
  let told = 0, cleared = 0;
  t.page.window.addEventListener('bq-storage', () => { told += 1; });
  t.page.window.addEventListener('bq-storage-ok', () => { cleared += 1; });
  t.device.quota = before.length; // 시작 신호도 못 적을 만큼 가득 찼다
  assert.equal((await t.api('POST', `/quizzes/${q.id}/launch`, {})).status, 200);
  assert.equal((await t.api('GET')).activeQuizId, q.id);
  assert.deepEqual([told, t.page.window.bqStorageFull], [1, true]);
  t.device.quota = Infinity;
  await t.api('POST', `/quizzes/${q.id}/close`, {});
  assert.deepEqual([cleared, t.page.window.bqStorageFull], [1, false]);
});

test('a key corrected while the tablet was off reaches the pupil later', async () => {
  const { w, t, tablet, j, p, make, launch, answer } = await classroom();
  const q = await launch(await make('분수'));
  await answer(p, q, 0, 0); await answer(p, q, 0, 2);
  await w.advance(2000);
  await t.api('POST', `/quizzes/${q.id}/close`, {});
  await w.advance(1000);
  p.sock.close();
  await w.advance(1000);
  assert.equal((await t.api('PUT', `/quizzes/${q.id}`, { questions: q.questions.map((x) => ({ ...x, answerIndex: 0 })) })).regraded, 1);
  const sentBefore = w.sent.filter((m) => m.event === 'quiz:updated').length;
  const back = await openPupil(w, tablet, j);
  await w.advance(20000);
  const s = await stateOf(back.page, j);
  assert.equal(s.reviewAnswers['0'].correct, true);
  assert.equal(s.student.points, (await t.api('GET')).students[0].points);
  assert.equal(w.sent.filter((m) => m.event === 'quiz:updated').length, sentBefore + 1, 'sent once');
});

test('ten quizzes later the first quiz still remembers what was answered', async () => {
  const { w, j, p, make, launch, answer } = await classroom();
  const first = await launch(await make('첫 퀴즈'));
  await answer(p, first, 0, 1);
  for (let i = 0; i < 10; i++) { const q = await launch(await make(`Q${i}`)); await answer(p, q, 0, 1); await w.advance(500); }
  const points = (await stateOf(p.page, j)).student.points;
  await launch(first);
  assert.equal((await answer(p, first, 0, 1)).status, 409);
  assert.equal((await stateOf(p.page, j)).student.points, points);
});

test('a teacher computer with a slow clock is still heard', async () => {
  const { w, t, j, p, make, launch, answer } = await classroom();
  const key = `bq_teacher_store_${t.session.classId}`;
  const done = await launch(await make('앞 퀴즈'));
  const cls = t.device.json(key);
  cls.rev += 600000; // 먼저 쓰던 컴퓨터의 시계가 10분 빨랐다
  t.device.setItem(key, JSON.stringify(cls));
  await t.api('PUT', '/settings', { showRanking: true });
  await w.advance(2000);
  await answer(p, done, 0, 1);
  await w.advance(2000);
  const slow = t.device.json(key);
  slow.rev = 1; // 이 컴퓨터는 그 소식을 모른다
  t.device.setItem(key, JSON.stringify(slow));
  const q = await make('새 퀴즈');
  await t.api('POST', `/quizzes/${q.id}/launch`, {});
  await w.advance(3000);
  assert.equal((await stateOf(p.page, j)).activeQuiz.id, q.id);
});

test('a deleted quiz disappears from pupils, also when another quiz is running', async () => {
  const { w, t, j, p, make, launch, answer } = await classroom();
  const old = await launch(await make('지울 퀴즈'));
  await answer(p, old, 0, 1);
  const live = await launch(await make('지금 퀴즈'));
  await t.api('DELETE', `/quizzes/${old.id}`);
  await w.advance(1500);
  assert.equal((await stateOf(p.page, j)).activeQuiz.id, live.id, 'the running quiz stays');
  assert.equal((await t.api('GET')).activeQuizId, live.id);
  assert.equal((await p.page.call('POST', 'api/practice-answer', { ...who(j), quizId: old.id, questionIndex: 0, choiceIndex: 1 })).status, 404);
  await t.api('POST', `/quizzes/${live.id}/close`, {});
  await w.advance(1500);
  assert.equal((await stateOf(p.page, j)).reviewQuiz, null);
});

test('after taking the name the teacher gave, a pupil may choose a new one', async () => {
  const { w, t, tablet, j, p } = await classroom();
  await t.api('PUT', `/students/${j.student.id}`, { name: '거북' });
  await w.advance(8000);
  p.sock.close();
  await w.advance(1000);
  const r = await enter(w, tablet, t.session.code, '사자', { studentId: j.student.id, secret: j.student.secret, rename: true });
  assert.equal(r.status, 200);
  const again = await openPupil(w, tablet, r);
  await w.advance(15000);
  assert.equal((await stateOf(again.page, r)).student.name, '사자');
  assert.equal((await t.api('GET')).students[0].name, '사자');
});

test('closing in the middle of a second try leaves a wrong answer with its key, for the pupil and the teacher', async () => {
  const w = makeWorld();
  const t = await openTeacher(w);
  t.connect();
  const tablet = makeStorage();
  const j = await enter(w, tablet, t.session.code, '구름');
  const p = await openPupil(w, tablet, j);
  await w.advance(6000);
  const { quiz } = await t.api('POST', '/quizzes', { quiz: quizOf('끝') });
  await t.api('POST', `/quizzes/${quiz.id}/launch`, {});
  await w.advance(1000);
  await p.page.call('POST', 'api/answer', { ...who(j), quizId: quiz.id, questionIndex: 0, choiceIndex: 3, timeMs: 900 });
  await w.advance(1000);
  assert.equal((await t.api('GET', '/live')).students[0].trying[0], true);
  await t.api('POST', `/quizzes/${quiz.id}/close`, {});
  await w.advance(3000);
  assert.equal(p.of('quiz:closed').length, 1);
  const st = await stateOf(p.page, j);
  assert.equal(st.reviewQuiz.id, quiz.id);
  assert.deepEqual([st.reviewAnswers[0].correct, st.reviewAnswers[0].answerIndex, st.pending], [false, quiz.questions[0].answerIndex, {}]);
  const row = (await t.api('GET', `/live?quizId=${quiz.id}`)).students[0];
  assert.deepEqual([row.answers[0].correct, Boolean(row.trying[0])], [false, false]);
});

const keyAt = (q, at) => ({ questions: q.questions.map((x, i) => ({ ...x, answerIndex: at[i] })) });
const gradesOf = (device, j, q) => Object.values(device.json(`bq_static_p_${j.student.id}`).subs[q.id].answers).map((a) => [a.correct, a.firstCorrect, a.points]);

test('a teacher computer with the older answer key never undoes a correction from another computer', async () => {
  const { w, t, tablet, j, p, make, launch, answer } = await classroom(2);
  const q = await launch(await make('분수'));
  await answer(p, q, 0, 1); await answer(p, q, 1, 2); await answer(p, q, 1, 3); // 2번은 틀림
  await w.advance(4000);
  await t.api('POST', `/quizzes/${q.id}/close`, {});
  const pc = makeStorage();
  pc.setItem('bq_teacher_classes', JSON.stringify([t.session]));
  pc.setItem(`bq_teacher_store_${t.session.classId}`, t.device.getItem(`bq_teacher_store_${t.session.classId}`));
  t.sock.close();
  await w.advance(1000);
  // 두 번째 컴퓨터에서 2번 정답을 고치고 닫는다
  const b = teacherPage(w, pc, t.session), sb = b.connect();
  await w.advance(4000);
  await b.api('PUT', `/quizzes/${q.id}`, keyAt(q, [1, 2]));
  await w.advance(15000);
  assert.deepEqual(gradesOf(tablet, j, q)[1], [true, true, 130]);
  sb.close();
  await w.advance(1000);
  // 고친 것을 모르는 첫 번째 컴퓨터가 다음 수업을 한다
  t.connect();
  await launch(await make('소수'));
  await w.advance(30000);
  assert.deepEqual(gradesOf(tablet, j, q)[1], [true, true, 130]);
  assert.deepEqual(tablet.json(`bq_static_r_${t.session.code}`).closed.find((x) => x.id === q.id).questions.map((x) => x.answerIndex), [1, 2]);
});

test('two open teacher computers: a corrected key also regrades the answers on the other one, and survives a backup', async () => {
  const { w, t, j, p, make, launch, answer } = await classroom(2);
  const pc = makeStorage();
  pc.setItem('bq_teacher_classes', JSON.stringify([t.session]));
  const b = teacherPage(w, pc, t.session);
  b.connect();
  await w.advance(4000);
  const q = await launch(await make('분수'));
  await answer(p, q, 0, 2); await answer(p, q, 0, 3);
  await w.advance(12000);
  const mark = async (who2) => (await who2.api('GET', `/live?quizId=${q.id}`)).students[0].answers[0].correct;
  assert.deepEqual([await mark(t), await mark(b)], [false, false]);
  await b.api('PUT', `/quizzes/${q.id}`, keyAt(q, [2, 1]));
  await w.advance(12000);
  assert.deepEqual([await mark(t), await mark(b)], [true, true]);
  assert.equal((await t.api('GET')).students[0].points, (await stateOf(p.page, j)).student.points);
  const data = JSON.parse(JSON.stringify(b.page.window.BQShim.exportTeacherData(t.session.classId)));
  const stamp = data.cls.quizzes[q.id].editedAt;
  assert.ok(stamp > 0);
  const home = w.open(makeStorage(), { path: '/', online: false });
  home.window.BQShim.importTeacherData(data);
  assert.equal(home.window.BQShim.exportTeacherData(t.session.classId).cls.quizzes[q.id].editedAt, stamp);
});

test('shared tablet: a key corrected while a friend sits there is applied when the first pupil comes back', async () => {
  const { w, t, tablet, j, p, make, launch, answer } = await classroom(2);
  const q = await launch(await make('분수'));
  await answer(p, q, 0, 2); await answer(p, q, 0, 3);
  await w.advance(6000);
  p.sock.close();
  const j2 = await enter(w, tablet, t.session.code, '나영');
  const p2 = await openPupil(w, tablet, j2);
  await w.advance(6000);
  await t.api('PUT', `/quizzes/${q.id}`, keyAt(q, [2, 1]));
  await w.advance(9000);
  p2.sock.close();
  await w.advance(1000);
  const again = await enter(w, tablet, t.session.code, j.student.name);
  assert.equal(again.student.id, j.student.id);
  assert.equal(again.myAnswers['0'].correct, true, 'already right on the join screen');
  const back = await openPupil(w, tablet, again);
  await w.advance(20000);
  const both = async () => [(await stateOf(back.page, again)).student.points, (await t.api('GET')).students.find((s) => s.id === j.student.id).points];
  const [mine, teachers] = await both();
  assert.equal(mine, teachers); assert.ok(mine >= 100);
  await back.page.call('POST', 'api/answer', { ...who(again), quizId: q.id, questionIndex: 1, choiceIndex: 1 });
  await w.advance(20000);
  const after = await both();
  assert.equal(after[0], after[1]); assert.ok(after[0] > mine, 'later points are not swallowed');
});

test('a second-try answer that a corrected key makes a first-try answer reaches a tablet that was off', async () => {
  const { w, t, tablet, j, p, make, launch, answer } = await classroom(2);
  const q = await launch(await make('분수'));
  await answer(p, q, 0, 2); await answer(p, q, 0, 1); // 두 번째에 맞힘
  await w.advance(6000);
  assert.deepEqual(gradesOf(tablet, j, q)[0].slice(0, 2), [true, false]);
  p.sock.close();
  await w.advance(1000);
  await t.api('PUT', `/quizzes/${q.id}`, keyAt(q, [2, 1]));
  const next = await launch(await make('소수'));
  const back = await openPupil(w, tablet, j);
  await w.advance(40000);
  assert.deepEqual(gradesOf(tablet, j, q)[0].slice(0, 2), [true, true]);
  const both = async () => [(await stateOf(back.page, j)).student.points, (await t.api('GET')).students[0].points];
  const [mine, teachers] = await both();
  assert.equal(mine, teachers);
  await back.page.call('POST', 'api/answer', { ...who(j), quizId: next.id, questionIndex: 0, choiceIndex: 1 });
  await w.advance(20000);
  const after = await both();
  assert.equal(after[0], after[1]); assert.ok(after[0] >= mine + 100);
  // 채점이 같아졌으면 더 보내지 않는다
  const sent = w.sent.filter((m) => m.event === 'quiz:updated').length;
  await w.advance(120000);
  assert.equal(w.sent.filter((m) => m.event === 'quiz:updated').length, sent);
});

test('two teacher computers: points are never counted twice, whoever corrects the key', async () => {
  for (const again of ['same computer saves again', 'other computer corrects by hand']) {
    const { w, t, tablet, j, p, make, launch, answer } = await classroom(2);
    const pc = makeStorage();
    pc.setItem('bq_teacher_classes', JSON.stringify([t.session]));
    const b = teacherPage(w, pc, t.session);
    b.connect();
    await w.advance(6000);
    const q = await launch(await make('분수'));
    await answer(p, q, 0, 1); await answer(p, q, 1, 2); await answer(p, q, 1, 3);
    await w.advance(8000);
    await t.api('POST', `/quizzes/${q.id}/close`, {});
    await w.advance(6000);
    t.sock.close();
    await w.advance(3000);
    await b.api('PUT', `/quizzes/${q.id}`, keyAt(q, [1, 2]));
    await w.advance(20000);
    const a = teacherPage(w, t.device, t.session);
    a.connect();
    await w.advance(30000);
    await (again.startsWith('same') ? b : a).api('PUT', `/quizzes/${q.id}`, { title: '분수 2', ...keyAt(q, [1, 2]) });
    await w.advance(60000);
    const mine = tablet.json(`bq_static_p_${j.student.id}`).student;
    for (const pcApi of [a, b]) {
      const s = (await pcApi.api('GET')).students[0];
      assert.deepEqual([s.points, s.correct], [mine.points, mine.correct], again);
      assert.equal((await pcApi.api('GET', `/live?quizId=${q.id}`)).students[0].answers[1].correct, true, again);
    }
    assert.deepEqual([mine.points, mine.correct], [260, 2]);
  }
});

test('an answer given offline with the old key is repaired without waiting for the next answer', async () => {
  const { w, t, tablet, j, p, make, launch, answer } = await classroom(2);
  const q = await launch(await make('분수'));
  p.sock.close();
  await w.advance(3000);
  await answer(p, q, 0, 2); await answer(p, q, 0, 3); // 끊긴 동안 틀림
  await t.api('PUT', `/quizzes/${q.id}`, keyAt(q, [2, 1]));
  await launch(await make('소수'));
  const back = await openPupil(w, tablet, j);
  await w.advance(60000);
  assert.deepEqual(gradesOf(tablet, j, q)[0].slice(0, 2), [true, true]);
  const points = (await stateOf(back.page, j)).student.points;
  assert.ok(points >= 100);
  assert.equal((await t.api('GET')).students[0].points, points);
});

test('a key corrected before edits were stamped still reaches a pupil who was away', async () => {
  const { w, t, tablet, j, p, make, launch, answer } = await classroom(2);
  const q = await launch(await make('분수'));
  await answer(p, q, 0, 2); await answer(p, q, 0, 3);
  await w.advance(6000);
  p.sock.close();
  await w.advance(1000);
  await t.api('PUT', `/quizzes/${q.id}`, keyAt(q, [2, 1]));
  t.sock.close();
  await w.advance(1000);
  const key = `bq_teacher_store_${t.session.classId}`, store = t.device.json(key);
  delete store.quizzes[q.id].editedAt; // 예전 버전이 저장한 기록
  t.device.setItem(key, JSON.stringify(store));
  const now = teacherPage(w, t.device, t.session);
  now.connect();
  const next = (await now.api('POST', '/quizzes', { quiz: quizOf('소수') })).quiz;
  await now.api('POST', `/quizzes/${next.id}/launch`, {});
  await w.advance(6000);
  await openPupil(w, tablet, j);
  await w.advance(60000);
  assert.deepEqual(gradesOf(tablet, j, q)[0].slice(0, 2), [true, true]);
});

test('two teacher computers: a key change that makes an answer wrong lowers the count on both', async () => {
  const { w, t, tablet, j, p, make, launch, answer } = await classroom(2);
  const pc = makeStorage();
  pc.setItem('bq_teacher_classes', JSON.stringify([t.session]));
  const b = teacherPage(w, pc, t.session);
  b.connect();
  await w.advance(6000);
  const q = await launch(await make('분수'));
  await answer(p, q, 0, 1);
  await w.advance(8000);
  await t.api('PUT', `/quizzes/${q.id}`, keyAt(q, [2, 1]));
  await w.advance(60000);
  const mine = tablet.json(`bq_static_p_${j.student.id}`).student;
  assert.equal(mine.correct, 0);
  for (const pcApi of [t, b]) {
    const s = (await pcApi.api('GET')).students[0];
    assert.deepEqual([s.points, s.correct], [mine.points, 0]);
  }
});

test('answers first seen after another computer corrected the key keep the marks from the tablet, also in a backup', async () => {
  const { w, t, tablet, j, p, make, launch, answer } = await classroom(2);
  const pc = makeStorage();
  pc.setItem('bq_teacher_classes', JSON.stringify([t.session]));
  const b = teacherPage(w, pc, t.session);
  b.connect();
  await w.advance(6000);
  const q = await launch(await make('분수'));
  await w.advance(3000);
  t.sock.close();
  await w.advance(3000);
  await answer(p, q, 0, 1); await answer(p, q, 1, 2); await answer(p, q, 1, 3);
  await w.advance(8000);
  await b.api('PUT', `/quizzes/${q.id}`, keyAt(q, [1, 2]));
  await w.advance(20000);
  await b.api('POST', `/quizzes/${q.id}/close`, {});
  await w.advance(6000);
  const a = teacherPage(w, t.device, t.session);
  a.connect();
  await w.advance(60000);
  const see = async (x) => { const s = (await x.api('GET')).students[0], l = (await x.api('GET', `/live?quizId=${q.id}`)).students[0]; return [s.points, s.correct, l.answers.map((y) => y.correct)]; };
  const mine = tablet.json(`bq_static_p_${j.student.id}`).student;
  assert.deepEqual(await see(a), [mine.points, 2, [true, true]]);
  const data = JSON.parse(JSON.stringify(a.page.window.BQShim.exportTeacherData(t.session.classId)));
  const d3 = makeStorage(), home = w.open(d3, { path: '/', online: false });
  const c = teacherPage(w, d3, home.window.BQShim.importTeacherData(data), { online: false });
  assert.deepEqual(await see(c), [mine.points, 2, [true, true]]);
});

test('tablets that come back one after another all get the corrected key', async () => {
  const w = makeWorld();
  const t = await openTeacher(w);
  t.connect();
  const all = [];
  for (let i = 0; i < 5; i++) {
    const d = makeStorage(), j = await enter(w, d, t.session.code, `친구${i}`);
    all.push({ d, j, p: await openPupil(w, d, j) });
  }
  await w.advance(6000);
  const { quiz: q } = await t.api('POST', '/quizzes', { quiz: quizOf('분수') });
  await t.api('POST', `/quizzes/${q.id}/launch`, {});
  await w.advance(4000);
  for (const x of all) for (const c of [2, 3]) await x.p.page.call('POST', 'api/answer', { ...who(x.j), quizId: q.id, questionIndex: 0, choiceIndex: c });
  await w.advance(8000);
  await t.api('POST', `/quizzes/${q.id}/close`, {});
  await w.advance(4000);
  for (const x of all) x.p.sock.close();
  await w.advance(4000);
  await t.api('PUT', `/quizzes/${q.id}`, keyAt(q, q.questions.map((_, i) => (i ? 1 : 2))));
  for (const x of all) { await openPupil(w, x.d, x.j); await w.advance(4000); }
  await w.advance(60000);
  for (const x of all) assert.equal(gradesOf(x.d, x.j, q)[0][0], true, x.j.student.name);
  const sent = w.sent.filter((m) => m.event === 'quiz:updated').length;
  await w.advance(120000);
  assert.equal(w.sent.filter((m) => m.event === 'quiz:updated').length, sent);
});
