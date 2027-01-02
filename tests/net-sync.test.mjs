// 정적 사이트(Supabase Realtime) 어댑터 검사 — 가짜 채널로 두 접속자를 잇는다.
// 땅을 캘 수 있게 되어 변경 칸이 많아졌으므로, 늦게 들어온 학생에게 보내는 지형이
// 여러 메시지로 나뉘어도 빠짐없이 도착하는지 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../public/js/net-supabase.js', import.meta.url), 'utf8');

function makeHub() {
  const peers = [];
  const presence = {};
  const sent = [];
  const factory = (peerId) => () => {
    const handlers = { broadcast: {}, presence: [] };
    const channel = {
      on(type, filter, cb) { if (type === 'broadcast') handlers.broadcast[filter.event] = cb; else handlers.presence.push(cb); return channel; },
      subscribe(cb) { cb('SUBSCRIBED'); return channel; },
      track(state) { presence[peerId] = [state]; for (const p of peers) for (const h of p.handlers.presence) h(); },
      presenceState: () => presence,
      send({ event, payload }) {
        const copy = JSON.parse(JSON.stringify(payload));
        sent.push({ from: peerId, event, payload: copy });
        for (const p of peers) if (p.peerId !== peerId && p.handlers.broadcast[event]) p.handlers.broadcast[event]({ payload: JSON.parse(JSON.stringify(copy)) });
      },
    };
    peers.push({ peerId, handlers });
    return { sb: { removeAllChannels() {} }, channel };
  };
  return { factory, sent };
}

function loadNet() {
  const timers = [];
  const window = {};
  const ctx = vm.createContext({ window, console, setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout() {}, Math, Date, JSON, Object, Map, String, Error });
  vm.runInContext(src, ctx);
  return { BQNet: window.BQNet, flush() { while (timers.length) timers.shift()(); } };
}

test('late joiner receives every changed cell, split into bounded messages', () => {
  const { BQNet, flush } = loadNet();
  const hub = makeHub();
  const a = BQNet.connect({ url: 'x', key: 'k', code: 'ABC123', self: { studentId: 'a', name: '가', avatar: 'fox' }, channelFactory: hub.factory('a') });
  a.socket.emit('join', { name: '가' });
  flush();
  // A가 땅을 많이 캔다 (4000칸) + 블록 하나 설치
  const N = 4000;
  for (let i = 0; i < N; i++) a.socket.emit('w:break', { key: `${i % 100},${-(i % 5)},${Math.floor(i / 100)}` });
  a.socket.emit('w:place', { key: '1,5,1', type: 'plank' });

  const b = BQNet.connect({ url: 'x', key: 'k', code: 'ABC123', self: { studentId: 'b', name: '나', avatar: 'pig' }, channelFactory: hub.factory('b') });
  const got = {};
  let stateEvents = 0;
  b.socket.on('world:state', ({ diffs }) => { stateEvents += 1; Object.assign(got, diffs); });
  b.socket.emit('join', { name: '나' });
  flush();

  const syncs = hub.sent.filter((m) => m.event === 'world:sync');
  assert.ok(syncs.length >= 3, `expected several world:sync messages, got ${syncs.length}`);
  for (const m of syncs) {
    assert.equal(m.payload.to, 'b');
    assert.ok(Object.keys(m.payload.diffs).length <= 1500, 'a sync message carries too many cells');
  }
  const unique = new Set();
  for (let i = 0; i < N; i++) unique.add(`${i % 100},${-(i % 5)},${Math.floor(i / 100)}`);
  assert.equal(Object.keys(got).length, unique.size + 1);
  // (어댑터는 별도 vm 컨텍스트에서 돌므로 객체는 JSON으로 비교한다)
  assert.equal(JSON.stringify(got['1,5,1']), '{"type":"plank"}');
  assert.equal(JSON.stringify(got['0,0,0']), '{"removed":true}');
  assert.ok(stateEvents >= syncs.length);
});

test('a chained explosion relays every chunk, including the "more" flag', () => {
  const { BQNet, flush } = loadNet();
  const hub = makeHub();
  const a = BQNet.connect({ url: 'x', key: 'k', code: 'ABC123', self: { studentId: 'a', name: '가', avatar: 'fox' }, channelFactory: hub.factory('a') });
  const b = BQNet.connect({ url: 'x', key: 'k', code: 'ABC123', self: { studentId: 'b', name: '나', avatar: 'pig' }, channelFactory: hub.factory('b') });
  a.socket.emit('join', { name: '가' });
  b.socket.emit('join', { name: '나' });
  flush();
  const seen = [];
  b.socket.on('w:bomb', (p) => seen.push(p));
  const keys = Array.from({ length: 450 }, (_, i) => `${i},1,0`);
  for (let i = 0; i < keys.length; i += 200) {
    const msg = { x: 0, y: 1, z: 0, keys: keys.slice(i, i + 200) };
    if (i > 0) msg.more = true;
    a.socket.emit('w:bomb', msg);
  }
  assert.equal(seen.length, 3);
  assert.equal(seen.map((p) => (p.more ? 1 : 0)).join(''), '011');
  assert.equal(seen.reduce((n, p) => n + p.keys.length, 0), 450);
});

// ---------- 가짜 시계 + 가짜 Supabase (토픽·프레즌스·연결 상태·메시지 수 세기) ----------
const coreSrc = readFileSync(new URL('../public/js/bq-core.js', import.meta.url), 'utf8');

function makeSim() {
  let now = 1_700_000_000_000, seq = 0;
  const timers = new Map();
  const channels = new Set();          // 구독 중인 채널
  const log = [];                      // {t, from, topic, event, payload, cost}
  const sim = { log, channels, tracks: [], restFails: false };
  const after = (fn, ms = 0) => { seq += 1; timers.set(seq, { at: now + Math.max(0, Number(ms) || 0), seq, fn }); return seq; };
  sim.now = () => now;
  sim.advance = async (ms) => {
    const end = now + ms;
    for (;;) {
      let next = null;
      for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next.t.at || (t.at === next.t.at && t.seq < next.t.seq))) next = { id, t };
      if (!next) break;
      timers.delete(next.id);
      now = Math.max(now, next.t.at);
      next.t.fn();
      for (let i = 0; i < 6; i++) await null;
    }
    now = end;
  };
  const inTopic = (topic) => [...channels].filter((c) => c.topic === topic);
  const presenceOf = (topic) => Object.fromEntries(inTopic(topic).filter((c) => c.state).map((c) => [c.key, [c.state]]));
  const syncPresence = (topic) => { for (const c of inTopic(topic)) after(() => { if (channels.has(c)) for (const h of c.presence) h(); }, 10); };
  sim.factory = (peer) => ({ topic: suffix }) => {
    const c = { topic: suffix ? 'room:t' : 'room', key: `${peer}#${(seq += 1)}`, peer, presence: [], broadcast: {}, state: null, status: null };
    const channel = {
      on(type, filter, cb) { if (type === 'presence') c.presence.push(cb); else c.broadcast[filter.event] = cb; return channel; },
      subscribe(cb) { c.status = cb; after(() => { if (sim.blocked) { sim.waiting = c; cb('CHANNEL_ERROR'); return; } channels.add(c); syncPresence(c.topic); cb('SUBSCRIBED'); }, 20); return channel; },
      track(state) {
        assert.ok(Object.keys(state).length <= 10, 'presence allows at most 10 keys');
        sim.tracks.push({ t: now, peer });
        c.state = JSON.parse(JSON.stringify(state)); syncPresence(c.topic);
        return Promise.resolve('ok');
      },
      presenceState: () => presenceOf(c.topic),
      send({ event, payload }) {
        if (!channels.has(c) && sim.restFails) return Promise.resolve('error');
        const raw = JSON.stringify(payload);
        assert.ok(raw.length < 250_000, 'broadcast payload is too big');
        const to = inTopic(c.topic).filter((x) => x !== c);
        log.push({ t: now, from: peer, topic: c.topic, event, payload: JSON.parse(raw), cost: 1 + to.length });
        for (const x of to) after(() => { if (channels.has(x) && x.broadcast[event]) x.broadcast[event]({ payload: JSON.parse(raw) }); }, 30);
        return Promise.resolve('ok');
      },
    };
    c.drop = (status) => { channels.delete(c); syncPresence(c.topic); c.status(status); };
    c.rejoin = () => { channels.add(c); syncPresence(c.topic); c.status('SUBSCRIBED'); };
    return { sb: { removeAllChannels() { for (const x of [...channels]) if (x.peer === peer) { channels.delete(x); syncPresence(x.topic); } } }, channel };
  };
  sim.channelOf = (peer) => [...channels].find((c) => c.peer === peer && c.topic === 'room');
  // 접속자 한 명 = 별도의 vm 컨텍스트
  sim.load = () => {
    const window = {};
    const FakeDate = class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
    const ctx = vm.createContext({ window, self: window, console, setTimeout: after, clearTimeout: (id) => timers.delete(id), Date: FakeDate });
    vm.runInContext(coreSrc, ctx);
    vm.runInContext(src, ctx);
    return window.BQNet;
  };
  sim.join = (id, extra = {}) => {
    const events = [];
    const net = sim.load().connect({ url: 'x', key: 'k', code: 'ABC234', self: { studentId: id, name: extra.name || id, avatar: 'fox' }, channelFactory: sim.factory(id), ...extra });
    for (const e of ['connect', 'disconnect', 'net:status', 'room:peers', 'world:state', 'p:join', 'p:leave', 'p:move', 'p:shoot', 'p:style', 'p:level', 'p:fest', 'w:break', 'w:place', 'quiz:launched', 'quiz:closed', 'quiz:updated', 'class:settings', 'world:map', 'student:renamed', 'student:kicked', 'leaderboard:update']) {
      net.socket.on(e, (d) => events.push({ e, d: d === undefined ? d : JSON.parse(JSON.stringify(d)), t: now })); // vm 객체는 복사해서 비교한다
    }
    if (!extra.isTeacher) net.socket.on('connect', () => net.socket.emit('join', { mode: 'world' }));
    const of = (e) => events.filter((x) => x.e === e).map((x) => x.d);
    return { id, net, socket: net.socket, events, of, diffs: () => Object.assign({}, ...of('world:state').map((s) => s.diffs)) };
  };
  return sim;
}
const quizOf = (id, title = '퀴즈') => ({ id, title, objectives: ['목표'], questions: [{ prompt: '1+1은?', choices: ['1', '2', '3'], answerIndex: 1, explanation: '둘이에요.', hint: '손가락을 세어 봐요.', objectiveIndex: 0 }] });
// 교사 상태를 흉내 낸다 (실제로는 static-shim이 저장소에서 읽어 준다)
function teacherOf(sim, state, id = 'tch-1') {
  const reports = [];
  const t = sim.join(id, { isTeacher: true, name: '선생님', hooks: { getRoom: () => state, onReport: (p) => reports.push(p) } });
  return Object.assign(t, { reports });
}
const roomState = (extra) => ({ quiz: null, launchId: '', rev: 1, mapKey: 'classic', showRanking: false, className: '3반', teacherName: '선생님', ...extra });

test('join order does not depend on ids: a late joiner whose id sorts first still gets the terrain', async () => {
  const sim = makeSim();
  const z = sim.join('zzz');
  await sim.advance(3000);
  z.socket.emit('w:break', { key: '1,1,1' });
  await sim.advance(1000);
  const a = sim.join('aaa');
  await sim.advance(6000);
  assert.equal(JSON.stringify(a.diffs()), '{"1,1,1":{"removed":true}}');
  assert.deepEqual(a.of('world:state')[0].players.map((p) => p.id), ['zzz'], 'the friend already there comes through world:state');
  assert.equal(a.of('p:join').length, 0, 'no join toast for people who were already there');
  assert.deepEqual(z.of('p:join').map((p) => p.id), ['aaa']);
});

test('a late joiner does not disturb the others: no quiz restart, no extra terrain', async () => {
  const sim = makeSim();
  const state = roomState({ quiz: quizOf('q1'), launchId: 'q1:5', rev: 5 });
  teacherOf(sim, state);
  const b = sim.join('b');
  await sim.advance(5000);
  assert.equal(b.of('quiz:launched').length, 1);
  const q = b.of('quiz:launched')[0].quiz;
  assert.equal(JSON.stringify(q).includes('answerIndex'), false, 'game code never sees the answers');
  const before = b.of('world:state').length;
  const c = sim.join('c');
  await sim.advance(8000);
  assert.equal(c.of('quiz:launched').length, 1);
  assert.equal(b.of('quiz:launched').length, 1);
  assert.equal(b.of('world:state').length, before);
  assert.deepEqual(b.of('p:join').map((p) => p.id), ['c'], 'the teacher is never an avatar');
  assert.equal(b.of('room:peers').at(-1).teacher, true);
  assert.equal(b.of('room:peers').at(-1).students, 1);
});

test('world:sync carries positions and style of friends who stand still', async () => {
  const sim = makeSim();
  const a = sim.join('a', { stats: { points: 300, hat: 'crown', pet: 'chick' } });
  const b = sim.join('b');
  await sim.advance(4000);
  a.socket.emit('p:move', { x: 3.14159, y: 2, z: -7, yaw: 1, anim: 'walk' });
  await sim.advance(3000);
  const mv = b.of('p:move').at(-1);
  assert.equal(mv.x, 3.14);
  assert.ok(mv.interval > 0);
  const c = sim.join('c');
  await sim.advance(6000);
  const seen = c.of('world:state')[0].players.find((p) => p.id === 'a');
  assert.equal(seen.hat, 'crown');
  assert.equal(seen.pet, 'chick');
  assert.equal(seen.x, 3.14);
  assert.equal(c.of('leaderboard:update').at(-1).rankings.find((r) => r.id === 'a').points, 300);
});

test('two pupils who enter at the same moment do not wait for each other', async () => {
  const sim = makeSim();
  const a = sim.join('a'), b = sim.join('b');
  await sim.advance(600);
  assert.ok(a.net._internal.isSynced() && b.net._internal.isSynced());
  a.socket.emit('w:break', { key: '1,1,1' });
  await sim.advance(500);
  const c = sim.join('c');
  await sim.advance(1500);
  assert.equal(JSON.stringify(c.diffs()), '{"1,1,1":{"removed":true}}');
  assert.equal(sim.log.filter((m) => m.event === 'world:sync' && m.t > sim.now() - 1500).length, 1, 'only one friend answers');
});

test('reconnects by itself after CLOSED and after CHANNEL_ERROR, keeping block changes made meanwhile', async () => {
  const sim = makeSim();
  const a = sim.join('a');
  const b = sim.join('b');
  await sim.advance(5000);
  sim.channelOf('a').drop('CLOSED');
  await sim.advance(10);
  assert.equal(a.socket.connected, false);
  assert.equal(a.of('net:status').at(-1).status, 'reconnecting');
  a.socket.emit('w:break', { key: '2,1,2' });
  await sim.advance(20000);
  assert.equal(a.socket.connected, true);
  assert.equal(a.of('net:status').at(-1).status, 'connected');
  assert.deepEqual(b.of('w:break').map((x) => x.key), ['2,1,2']);

  const ch = sim.channelOf('b');
  ch.drop('CHANNEL_ERROR'); // supabase-js가 같은 채널로 다시 붙는다
  await sim.advance(10);
  assert.equal(b.socket.connected, false);
  a.socket.emit('w:break', { key: '3,1,3' });
  await sim.advance(2000);
  ch.rejoin();
  await sim.advance(6000);
  assert.equal(b.socket.connected, true);
  assert.equal(JSON.stringify(b.diffs()['3,1,3']), '{"removed":true}', 'missed changes arrive after reconnecting');
});

test('reports "offline" when the network never opens, then recovers', async () => {
  const sim = makeSim();
  sim.blocked = true;
  const a = sim.join('a');
  await sim.advance(16000);
  assert.equal(a.of('net:status').at(-1).status, 'offline');
  assert.equal(a.socket.connected, false);
  sim.waiting.rejoin(); // supabase-js가 계속 시도하다가 붙은 경우
  await sim.advance(100);
  assert.equal(a.of('net:status').at(-1).status, 'connected');
  assert.equal(a.of('connect').length, 1);
});

test('teacher reload and reconnect: launch, close, map and settings reach pupils who missed them', async () => {
  const sim = makeSim();
  const state = roomState({ rev: 10 });
  const t1 = teacherOf(sim, state, 'tch-1');
  const a = sim.join('a');
  await sim.advance(5000);
  assert.equal(a.of('quiz:launched').length, 0);
  Object.assign(state, { quiz: quizOf('q1'), launchId: 'q1:11', rev: 11 });
  t1.net.pushQuiz(state.quiz);
  await sim.advance(1000);
  assert.equal(a.of('quiz:launched').length, 1);

  // 교사 새로고침 — 학생 화면은 그대로
  t1.net.close();
  await sim.advance(2000);
  const t2 = teacherOf(sim, state, 'tch-2');
  await sim.advance(15000);
  assert.equal(a.of('quiz:launched').length, 1, 'no second "started" event');
  assert.equal(a.of('quiz:closed').length, 0);

  // 학생이 끊긴 사이에 종료·맵·설정이 바뀐다
  const ch = sim.channelOf('a');
  ch.drop('CHANNEL_ERROR');
  Object.assign(state, { quiz: null, launchId: '', rev: 12, mapKey: 'snow', showRanking: true });
  t2.net.closeQuiz('q1');
  await sim.advance(10000);
  ch.rejoin();
  await sim.advance(15000);
  assert.deepEqual(a.of('quiz:closed').map((x) => x.quizId), ['q1']);
  assert.deepEqual(a.of('world:map').map((x) => x.mapKey), ['snow']);
  assert.equal(a.of('class:settings').at(-1).settings.showRanking, true);
});

test('a pupil learns the class and teacher name on first join', async () => {
  const sim = makeSim();
  teacherOf(sim, roomState({ rev: 3, className: '4학년 1반', teacherName: '김' }));
  await sim.advance(2000);
  const a = sim.join('a');
  await sim.advance(5000);
  const got = a.of('class:settings');
  assert.ok(got.length >= 1); assert.equal(got.at(-1).className, '4학년 1반'); assert.equal(got.at(-1).teacherName, '김'); assert.equal(got.at(-1).settings.showRanking, false);
});

test('quiz and class messages are accepted only from a teacher who is present', async () => {
  const sim = makeSim();
  const a = sim.join('a');
  sim.join('b');
  await sim.advance(5000);
  const evil = sim.channelOf('b');
  const { channel } = { channel: evil };
  for (const [event, payload] of [['quiz:launched', { quiz: quizOf('bad'), launchId: 'x' }], ['world:map', { mapKey: 'snow' }], ['student:kicked', { to: 'a' }], ['class:settings', { showRanking: true }]]) {
    for (const c of sim.channels) if (c !== channel && c.broadcast[event]) c.broadcast[event]({ payload: { id: 'b', rev: 999, ...payload } });
  }
  await sim.advance(12000);
  for (const e of ['quiz:launched', 'world:map', 'student:kicked', 'class:settings']) assert.equal(a.of(e).length, 0, e);
  // 교사가 보낸 것이라도 형식이 틀린 퀴즈는 버린다
  const state = roomState({ quiz: { id: 'q', title: 't', questions: [{ prompt: '', choices: ['1'], answerIndex: 9 }] }, launchId: 'q:1', rev: 5 });
  teacherOf(sim, state);
  await sim.advance(12000);
  assert.equal(a.of('quiz:launched').length, 0);
});

test('malformed packets are ignored', async () => {
  const sim = makeSim();
  const a = sim.join('a');
  await sim.advance(3000);
  const c = sim.channelOf('a');
  for (const p of [null, 5, {}, { id: '__proto__', mv: [1, 2, 3, 4, 1] }, { id: 'x', ops: [{ b: 'zz' }, { b: '1,-6,1' }, { p: '1,1,1', t: '<b>' }, null, { k: ['1,-9,1', 7] }] }, { id: 'x', mv: ['a', null, {}, 1e999, 0] }]) c.broadcast.act({ payload: p });
  assert.equal(a.of('w:break').length, 0);
  assert.equal(a.of('w:place').length, 0);
  assert.equal(JSON.stringify(a.of('p:move').at(-1)).includes('null'), false);
  assert.equal(Object.keys(a.net._internal.worldDiffs).length, 0);
});

test('answer reports go to the teacher topic only, survive failures and are asked for again', async () => {
  const sim = makeSim();
  const t = teacherOf(sim, roomState());
  let score = 1;
  const a = sim.join('a', { hooks: { getReport: () => ({ student: { points: score }, subs: {} }) } });
  const b = sim.join('b', { hooks: { getReport: () => null } });
  await sim.advance(8000);
  t.reports.length = 0;
  sim.restFails = true;
  score = 130;
  a.net.reportSoon();
  await sim.advance(2000);
  assert.equal(t.reports.length, 0);
  sim.restFails = false;
  await sim.advance(10000);
  assert.equal(t.reports.at(-1).student.points, 130, 'the failed report is sent again');
  assert.equal(t.reports.at(-1).id, 'a');
  t.net.requestReports();
  const n = t.reports.length;
  await sim.advance(5000);
  assert.equal(t.reports.length, n + 1);
  const reports = sim.log.filter((m) => m.event === 'report');
  assert.ok(reports.every((m) => m.topic === 'room:t' && m.cost === 2), 'one message out, one to the teacher');
  assert.equal([...sim.channels].filter((c) => c.topic === 'room:t').length, 1, 'pupils never subscribe to it');
  assert.ok(b.socket.connected);
});

test('rename and kick reach only that pupil', async () => {
  const sim = makeSim();
  const t = teacherOf(sim, roomState());
  const a = sim.join('a'), b = sim.join('b');
  await sim.advance(6000);
  t.net.renameStudent('a', '새이름');
  await sim.advance(10000);
  assert.deepEqual(a.of('student:renamed').map((x) => x.name), ['새이름']);
  assert.equal(b.of('student:renamed').length, 0);
  assert.equal(b.of('p:join').at(-1).name, '새이름', 'the name tag is drawn again');
  t.net.kickStudent('a');
  await sim.advance(1000);
  assert.equal(a.of('student:kicked').length, 1);
  assert.equal(a.socket.connected, false);
  assert.deepEqual(b.of('p:leave').map((x) => x.id).at(-1), 'a');
});

test('a removed pupil leaves every ranking and does not come back through a friend', async () => {
  const sim = makeSim();
  const t = teacherOf(sim, roomState());
  const a = sim.join('a', { stats: { points: 900 } }), b = sim.join('b');
  await sim.advance(6000);
  assert.ok(b.of('leaderboard:update').at(-1).rankings.some((r) => r.id === 'a'));
  t.net.kickStudent('a');
  // 늦게 도착한 메시지가 있어도 다시 생기지 않는다
  b.net._internal.onBroadcast('act', { id: 'a', s: [900, 0, 0, 0, 0, 0], mv: [1, 1, 1, 0, 1] });
  await sim.advance(3000);
  const ids = (x) => x.of('leaderboard:update').at(-1).rankings.map((r) => r.id);
  assert.deepEqual(ids(b), ['b']);
  const c = sim.join('c');
  await sim.advance(8000);
  assert.deepEqual(ids(c).sort(), ['b', 'c']);
  assert.equal(a.socket.connected, false);
});

test('shots are thinned out, block changes never are', async () => {
  const sim = makeSim();
  const a = sim.join('a'), b = sim.join('b');
  await sim.advance(5000);
  for (let i = 0; i < 40; i++) {
    a.socket.emit('p:shoot', { x: 0, y: 1, z: 0, dx: 0.123456, dy: 0, dz: 1 });
    a.socket.emit('w:break', { key: `${i},1,0` });
    await sim.advance(100);
  }
  await sim.advance(2000);
  assert.equal(b.of('w:break').length, 40);
  assert.deepEqual(b.of('w:break').map((x) => x.key), Array.from({ length: 40 }, (_, i) => `${i},1,0`));
  assert.ok(b.of('p:shoot').length <= 9 && b.of('p:shoot').length >= 4, `shots: ${b.of('p:shoot').length}`);
  assert.equal(b.of('p:shoot')[0].dx, 0.1235);
});

test('shots carry the gun level and golden state, and default when an older page leaves them out', async () => {
  const sim = makeSim();
  const a = sim.join('a'), b = sim.join('b'), shot = { x: 0, y: 1, z: 0, dx: 0, dy: 0, dz: 1 };
  await sim.advance(5000);
  for (const extra of [{ level: 4, golden: true }, { level: 2 }, {}, { level: 99, golden: 'yes' }]) { a.socket.emit('p:shoot', { ...shot, ...extra }); await sim.advance(3000); }
  const got = b.of('p:shoot').map(({ level, golden, dz }) => [level, golden, dz]);
  assert.deepEqual(got.slice(0, 3), [[4, true, 1], [2, undefined, 1], [undefined, undefined, 1]]);
  assert.equal(got[3][0], undefined);
});

test('shots carry the gun id 1..8 only; old pages leave it out', async () => {
  const sim = makeSim();
  const a = sim.join('a'), b = sim.join('b'), shot = { x: 0, y: 1, z: 0, dx: 0, dy: 0, dz: 1, level: 3 };
  await sim.advance(5000);
  for (const gun of [8, undefined, 9, '2']) { a.socket.emit('p:shoot', { ...shot, gun }); await sim.advance(3000); }
  assert.deepEqual(b.of('p:shoot').map((s) => [s.gun, s.level]), [[8, 3], [undefined, 3], [undefined, 3], [undefined, 3]]);
  // 받는 쪽도 따로 확인한다: 고친 화면이 이상한 번호를 보내도 그림이 깨지지 않게
  const from = b.of('p:shoot').length;
  for (const id of [9, '2', 0, -1, 1.5, null]) sim.channelOf('b').broadcast.act({ payload: { id: 'a', sh: [0, 1, 0, 0, 0, 1, 3, 0, id] } });
  assert.deepEqual(b.of('p:shoot').slice(from).map((s) => s.gun), Array(6).fill(undefined));
});

test('rapid fire does not use up the turns for movement', async () => {
  const sim = makeSim();
  const a = sim.join('a'), b = sim.join('b');
  await sim.advance(5000);
  const from = sim.log.length;
  for (let i = 0; i < 90; i++) { a.socket.emit('p:shoot', { x: 0, y: 1, z: 0, dx: 0, dy: 0, dz: 1, gun: 3 }); await sim.advance(111); }
  const acts = sim.log.slice(from).filter((m) => m.event === 'act');
  assert.ok(acts.length <= 21 && acts.length >= 15, `${acts.length} messages in 10 s`);
  assert.equal(b.of('p:shoot').length, acts.length);
});

test('levels: known on arrival, rise with points, never fall, and old pages without a level count by their points', async () => {
  const sim = makeSim();
  const a = sim.join('a', { stats: { points: 300 } });
  await sim.advance(4000);
  const b = sim.join('b');
  await sim.advance(5000);
  const lv0 = b.of('world:state')[0].players.find((p) => p.id === 'a').lv;
  assert.ok(lv0 > 1);
  assert.equal(a.of('p:join')[0].lv, 1);
  a.net.setMyStats({ points: 2000, battlePoints: 800 });
  await sim.advance(3000);
  assert.equal(b.of('p:level').length, 1);
  const { lv } = b.of('p:level')[0];
  assert.ok(lv > lv0);
  const put = (id, k) => { sim.channelOf(id).state.k = k; for (const h of sim.channelOf('b').presence) h(); };
  put('a', [1, 0]);      // 옛 화면의 프레즌스
  put('a', [1, 0, -5]);
  put('a', [1, 0, 'x']);
  sim.channelOf('b').broadcast.act({ payload: { id: 'a', s: [0, 0, 0, 0, 0, 0] } });
  assert.equal(b.of('p:level').length, 1);
  put('a', [1, 0, 1e9]);
  assert.equal(b.of('p:level').at(-1).lv, 100, 'clamped');
  // 나중에 온 친구는 프레즌스가 옛 값이어도 지금 점수의 레벨로 본다
  put('a', [1, 0, 1]);
  const c = sim.join('c');
  await sim.advance(6000);
  assert.ok(c.of('world:state')[0].players.find((p) => p.id === 'a').lv >= lv);
  assert.equal(sim.log.filter((m) => !['act', 'sync:req', 'world:sync'].includes(m.event)).length, 0, 'no message of its own');
});

test('fireworks: place checked on both ends, at most one in two seconds', async () => {
  const sim = makeSim();
  const a = sim.join('a'), b = sim.join('b');
  await sim.advance(5000);
  a.socket.emit('p:fest', { x: 'a', y: 1, z: 1 });
  a.socket.emit('p:fest', { x: 1, y: 20, z: 3 });
  a.socket.emit('p:fest', { x: 2, y: 20, z: 3 });
  await sim.advance(1000);
  assert.deepEqual(b.of('p:fest'), [{ id: 'a', x: 1, y: 20, z: 3 }]);
  await sim.advance(1500);
  a.socket.emit('p:fest', { x: 4, y: 20, z: 3 });
  await sim.advance(1000);
  assert.equal(b.of('p:fest').length, 2);
  const act = sim.channelOf('b').broadcast.act;
  for (const fe of [[9, 9, 9], [1, 2], 'x', [1e9, 1, 1]]) act({ payload: { id: 'a', fe } }); // 너무 이르거나 형식이 틀린 것
  assert.equal(b.of('p:fest').length, 2);
  for (let i = 0; i < 5; i++) act({ payload: { id: 'z', fe: [1, 2, i] } });
  assert.equal(b.of('p:fest').length, 3);
});

test('fireworks: the sender itself keeps the two second limit', async () => {
  const sim = makeSim();
  const a = sim.join('a'); sim.join('b');
  await sim.advance(5000);
  const sent = () => sim.log.filter((m) => m.event === 'act' && m.payload.fe).map((m) => m.payload.fe[0]);
  for (let i = 0; i < 18; i++) { a.socket.emit('p:fest', { x: i, y: 20, z: 3 }); await sim.advance(100); }
  assert.deepEqual(sent(), [0], 'nothing more within 1.8 s');
  await sim.advance(300);
  a.socket.emit('p:fest', { x: 50, y: 20, z: 3 });
  await sim.advance(3000);
  assert.deepEqual(sent(), [0, 50]);
});

test('levels: points learned from a world:sync raise the level of a friend already shown', async () => {
  const sim = makeSim();
  sim.join('a'); const b = sim.join('b');
  await sim.advance(6000);
  assert.equal(b.of('p:level').length, 0);
  const sync = (points) => sim.channelOf('b').broadcast['world:sync']({ payload: { id: 'a', to: 'b', i: 0, n: 1, map: 'classic', diffs: {}, rows: [['a', 'a', 'fox', points, 0, 0, 0, 0, 0]] } });
  sync(3000);
  assert.equal(b.of('p:level').length, 1);
  assert.ok(b.of('p:level')[0].lv > 1);
  sync(10);
  assert.equal(b.of('p:level').length, 1, 'never falls');
});

test('a full class: a firework arrives within two seconds without adding messages, and thirty at once stay under the limit', async () => {
  const sim = makeSim();
  teacherOf(sim, roomState());
  const kids = [];
  for (let i = 0; i < 30; i++) { kids.push(sim.join(`kid-${String(i).padStart(2, '0')}`)); await sim.advance(700); }
  await sim.advance(20000);
  const play = async (ms) => { for (let t = 0; t < ms; t += 100) { kids.forEach((k, i) => k.socket.emit('p:move', { x: (sim.now() / 100) % 50, y: 1, z: i, yaw: 0, anim: 'walk' })); await sim.advance(100); } };
  const acts = (id, from, to = Infinity) => sim.log.filter((m) => m.event === 'act' && m.from === id && m.t >= from && m.t < to).length;
  const iv = kids[0].socket.sendInterval;
  await play(iv * 2);
  // 차례를 하나 지난 직후라 다음 차례까지 가장 오래 남았을 때
  const before = acts('kid-00', 0);
  while (acts('kid-00', 0) === before) await play(100);
  const t0 = sim.now();
  kids[0].socket.emit('p:fest', { x: 1, y: 20, z: 3 });
  await play(2000);
  assert.ok(kids.slice(1).every((k) => k.of('p:fest').length === 1));
  await play(iv * 4 - 2000);
  assert.ok(acts('kid-00', t0, t0 + iv * 4) <= 4, 'the next turn was used early, not added');

  // 모두가 같은 순간에 쏜다
  const t1 = sim.now();
  kids.forEach((k, i) => k.socket.emit('p:fest', { x: i, y: 20, z: 3 }));
  await play(iv * 2);
  const rate = (from, ms) => sim.log.filter((m) => m.t >= from && m.t < from + ms).reduce((n, m) => n + m.cost, 0) / (ms / 1000);
  let peak = 0;
  for (let t = t1; t < t1 + iv; t += 500) peak = Math.max(peak, rate(t, 5000));
  assert.ok(peak <= 100, `worst 5 seconds: ${peak.toFixed(1)} msg/s`);
  assert.equal(kids[5].of('p:fest').length, 1 + 29, 'every firework is seen in the end');
});

test('30 busy pupils and a teacher stay under the message budget', async () => {
  const sim = makeSim();
  const state = roomState({ quiz: quizOf('q1'), launchId: 'q1:2', rev: 2 });
  teacherOf(sim, state);
  await sim.advance(2000);
  const start = sim.now();
  const kids = [];
  for (let i = 0; i < 30; i++) { kids.push(sim.join(`kid-${String((i * 7) % 30).padStart(2, '0')}`)); await sim.advance(700); }
  await sim.advance(20000);
  const calm = sim.now();
  const broken = Array(30).fill(0);
  for (let t = 0; t < 1200; t++) {
    kids.forEach((k, i) => {
      k.socket.emit('p:move', { x: t / 10, y: 1, z: i, yaw: 0, anim: 'walk' });
      if ((t + i) % 20 === 0) k.socket.emit('p:shoot', { x: 0, y: 0, z: 0, dx: 1, dy: 0, dz: 0 });
      if ((t + i * 3) % 50 === 0) { k.socket.emit('w:break', { key: `${i},${t % 7},${t}` }); broken[i] += 1; }
      if ((t + i * 11) % 300 === 0) k.net.setMyStats({ points: t });
    });
    await sim.advance(100);
  }
  const rate = (from, ms) => sim.log.filter((m) => m.t >= from && m.t < from + ms).reduce((n, m) => n + m.cost, 0) / (ms / 1000);
  const avg = rate(calm, 120000);
  assert.ok(avg <= 66, `average ${avg.toFixed(1)} msg/s`);
  assert.ok(avg > 30, `movement still flows (${avg.toFixed(1)} msg/s)`);
  let peak = 0;
  for (let t = calm; t < calm + 115000; t += 1000) peak = Math.max(peak, rate(t, 5000));
  assert.ok(peak <= 100, `worst 5 seconds: ${peak.toFixed(1)} msg/s`);
  // 등교 시간: 한 반이 21초 안에 모두 들어와도 1분 평균은 한도 아래 (프레즌스 전달분 포함)
  const presence = sim.tracks.filter((x) => x.t >= start && x.t < start + 60000).length * 31;
  const arrival = rate(start, 60000) + presence / 60;
  assert.ok(arrival <= 100, `arrival minute: ${arrival.toFixed(1)} msg/s`);
  // 프레즌스 한도: 한 기기가 30초에 5번 이하
  for (const k of kids) {
    const ts = sim.tracks.filter((x) => x.peer === k.id).map((x) => x.t);
    for (const t of ts) assert.ok(ts.filter((u) => u >= t && u < t + 30000).length <= 5, `${k.id} tracks too often`);
  }
  // 블록 변경은 모두 도착한다
  await sim.advance(40000);
  const total = broken.reduce((a, b) => a + b, 0);
  assert.equal(kids[0].of('w:break').length, total - broken[0]);
  assert.equal(kids[0].of('quiz:launched').length, 1);
  assert.ok(kids[0].socket.sendInterval > 10000);
});
