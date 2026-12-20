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
