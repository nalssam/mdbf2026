// BlockQuest 실시간 멀티플레이 어댑터 (Supabase Realtime 기반)
// 서버(Socket.IO)가 없는 정적 호스팅에서도 같은 학급 코드로 접속한 학생들이
// 하나의 월드에 함께 있도록 한다. Socket.IO 클라이언트와 같은 인터페이스(on/emit/connected)를
// 제공하므로 게임 코드는 거의 그대로 동작한다.
//
// - 프레즌스: 접속자 명단(이름·아바타·치장)과 교사의 학급 정보. 갱신 횟수 제한이 있어 점수는 싣지 않는다
// - 'act' 브로드캐스트: 이동·블록·발사·폭죽·이모지·점수를 한 묶음으로 보낸다. 인원에 맞춰 보내는 간격을 늘린다
// - 레벨: 따로 보내지 않는다. 이미 오가는 점수로 받는 쪽이 계산한다(막 들어왔을 때만 프레즌스의 값을 쓴다)
// - 퀴즈·맵·설정: 교사가 보낸 것만 받는다. 놓치면 교사 프레즌스의 rev를 보고 다시 요청한다
// - 답안 보고: 교사만 구독하는 'bq:코드:t' 토픽으로 보낸다(친구들에게는 가지 않는다)
//
// 연결 실패 시에는 아무 피어도 없는 "혼자 플레이" 상태로 자연 degrade 된다(화면이 깨지지 않음).
(function () {
  const CHAN_PREFIX = 'bq:';
  const SYNC_CHUNK = 1500;      // world:sync 한 메시지에 담는 변경 칸 수
  const ACT_KEYS = 2500;        // act 한 메시지에 담는 변경 칸 수
  const MIN_INTERVAL = 125;     // 초당 최대 8번
  const TRACK_GAP = 8000;       // 프레즌스 갱신 최소 간격 (한도: 30초에 5번)
  const SHOT_GAP = 500;         // 발사 연출 공유는 초당 최대 2번
  const FEST_SPREAD = 1500;     // 큰 방에서 폭죽을 앞당겨 보낼 때 흩뜨리는 시간
  const MAX_MEMBERS = 100;
  const WORLD_Y_MIN = -6;       // 엔진과 같은 값 — 기반암 층은 바꿀 수 없다
  const STAT_KEYS = ['points', 'battlePoints', 'correct', 'answered', 'repaired', 'bestStreak'];
  // 듣는 쪽이 아직 없을 때(엔진을 만드는 중) 놓치면 안 되는 이벤트
  const HOLD = new Set(['connect', 'net:status', 'room:peers', 'quiz:launched', 'quiz:updated', 'quiz:closed', 'class:settings', 'world:map', 'student:renamed', 'student:kicked']);

  // 놓친 이벤트를 첫 구독자에게 다시 주는 이벤트 버스
  function makeEmitter() {
    const map = new Map();
    const held = new Map();
    const api = {
      on(evt, cb) {
        const first = !(map.get(evt) || []).length;
        (map.get(evt) || map.set(evt, []).get(evt)).push(cb);
        if (first && held.has(evt)) {
          const list = held.get(evt);
          held.delete(evt);
          setTimeout(() => { for (const args of list) if ((map.get(evt) || []).includes(cb)) call(cb, evt, args); }, 0);
        }
      },
      off(evt, cb) { const a = map.get(evt); if (a) { const i = a.indexOf(cb); if (i >= 0) a.splice(i, 1); } },
      once(evt, cb) { const w = (...a) => { api.off(evt, w); cb(...a); }; api.on(evt, w); },
      emit(evt, ...args) {
        const a = map.get(evt);
        if (a && a.length) { for (const cb of a.slice()) call(cb, evt, args); return; }
        if (!HOLD.has(evt)) return;
        // 상태 이벤트는 마지막 것만, 나머지는 순서대로 최근 것만 남긴다
        const state = evt === 'connect' || evt === 'net:status' || evt === 'room:peers' || evt === 'class:settings' || evt === 'world:map';
        held.set(evt, state ? [args] : [...(held.get(evt) || []), args].slice(-5));
      },
      drop(evt) { held.delete(evt); },
    };
    function call(cb, evt, args) { try { cb(...args); } catch (e) { console.error('[net]', evt, e); } }
    return api;
  }

  const core = () => window.BQCore || null;
  const n0 = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = (v) => Math.round(n0(v) * 100) / 100;
  const str = (v, max) => String(v == null ? '' : v).slice(0, max);
  const cleanId = (v) => (typeof v === 'string' && /^[\w:.-]{1,60}$/.test(v) && !/^(__proto__|constructor|prototype)$/.test(v) ? v : null);
  const styleKey = (v) => (typeof v === 'string' && /^[a-z]{1,12}$/.test(v) ? v : null);
  const nameOf = (v) => (core() ? core().cleanName(v) : str(v, 16)) || '친구';
  const levelOf = (s) => (core() ? core().levelOf(s.points, s.battlePoints) : 1);
  const cleanLevel = (v) => Math.min(100, Math.max(1, Math.floor(n0(v))));
  function avatarOf(v) {
    const known = window.BQ && window.BQ.AVATARS;
    if (core()) v = core().avatarKey(typeof v === 'string' ? v : '');
    if (known) return Object.prototype.hasOwnProperty.call(known, v) ? v : 'explorer';
    return typeof v === 'string' && /^[a-z0-9_-]{1,20}$/.test(v) ? v : 'explorer';
  }
  function validCell(key) {
    return typeof key === 'string' && key.length <= 20 && /^-?\d+,-?\d+,-?\d+$/.test(key) && Number(key.split(',')[1]) > WORLD_Y_MIN;
  }
  // 다른 사람이 보낸 퀴즈는 형식을 확인하고 쓴다 (정답 포함 — 채점은 이 기기에서 한다)
  function cleanQuiz(raw) {
    const id = raw && cleanId(raw.id);
    if (!id || !core()) return null;
    const v = core().validateQuiz(raw);
    if (!v.ok) return null;
    return Object.assign(v.quiz, { id, status: 'live', source: 'teacher', editedAt: n0(raw.editedAt) });
  }

  // Supabase 채널을 주입 가능하게(테스트용 목 채널도 받도록) 설계
  // hooks: 저장을 맡은 쪽(static-shim)에 알리는 콜백들
  function connect(opts) {
    const { url, key, code, self, isTeacher, onStatus } = opts;
    const hooks = opts.hooks || {};
    const factory = opts.channelFactory || defaultChannelFactory;
    const hook = (name, ...args) => { try { return hooks[name] ? hooks[name](...args) : undefined; } catch (e) { console.error('[net]', name, e); return undefined; } };
    const budget = n0(opts.budget) || n0(window.BQ_NET && window.BQ_NET.BUDGET) || 60;
    const app = makeEmitter();          // 게임 코드가 구독하는 소켓형 이벤트 버스
    const myId = self.studentId;
    let status = '';
    let closed = false;                 // close()로 일부러 끊었는지
    let everConnected = false;

    // 내 상태
    const me = Object.assign({ name: self.name, avatar: self.avatar, hat: null, pet: null }, opts.stats || {});
    for (const k of STAT_KEYS) me[k] = n0(me[k]);
    let joined = false;                 // 게임이 입장을 알렸는지 (교사는 바로 입장)
    let worldMode = true;               // 클래식 화면(play.html)은 월드에 아바타가 없다
    let joinedAt = 0;

    // 교실 상태(교사가 정한다)
    const room = Object.assign({ quiz: null, launchId: '', rev: 0, mapKey: 'classic', showRanking: false, className: '', teacherName: '' }, opts.room || {});

    // 로컬 월드 diff 누적 (늦게 온 참가자 동기화용)
    const worldDiffs = {};
    function foldDiff(k, d) {
      if (d && d.removed) worldDiffs[k] = { removed: true };
      else if (d && d.type) worldDiffs[k] = { type: d.type };
    }

    // ---- 채널 관리: 끊기면 스스로 다시 붙는다 ----
    // CHANNEL_ERROR·TIMED_OUT은 supabase-js가 알아서 다시 붙이므로 기다리고, CLOSED일 때만 새 채널을 만든다.
    let sb = null;
    function makeLink({ topic, bind, onUp, onDown }) {
      const link = { channel: null, up: false, open, shut };
      let gen = 0, fails = 0, timer = 0;
      function open() {
        const mine = ++gen;
        const built = factory({ url, key, code, topic, sb });
        sb = built.sb || sb;
        link.channel = built.channel;
        bind(built.channel, () => mine === gen && !closed);
        built.channel.subscribe((st, err) => {
          if (mine !== gen || closed) return;
          if (st === 'SUBSCRIBED') { fails = 0; link.up = true; onUp(); return; }
          if (st !== 'CHANNEL_ERROR' && st !== 'TIMED_OUT' && st !== 'CLOSED') return;
          link.up = false;
          onDown(err || new Error(st));
          if (st === 'CLOSED') reopen(mine);
        });
      }
      function reopen(mine) {
        gen += 1; // 닫힌 채널이 뒤늦게 부르는 콜백을 무시한다 (닫힌 채널은 supabase-js가 이미 목록에서 뺐다)
        const wait = Math.min(60000, 1000 * 2 ** fails) * (1 + Math.random() * 4);
        fails = Math.min(fails + 1, 6);
        const now = gen;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (closed || now !== gen) return;
          try { open(); } catch (e) { onDown(e); reopen(gen); }
        }, Math.min(90000, wait));
      }
      function shut() { gen += 1; clearTimeout(timer); link.up = false; }
      return link;
    }

    const main = makeLink({
      topic: '',
      bind(channel, alive) {
        channel.on('presence', { event: 'sync' }, () => { if (alive()) onPresenceSync(); });
        for (const ev of ['act', 'sync:req', 'world:sync', 'quiz:sync', 'quiz:launched', 'quiz:updated', 'quiz:closed', 'class:settings', 'world:map', 'student:renamed', 'student:kicked', 'report:req']) {
          channel.on('broadcast', { event: ev }, (m) => { if (alive()) onBroadcast(ev, m && m.payload); });
        }
      },
      onUp() {
        clearTimeout(offlineTimer);
        presenceSeen = false;
        everConnected = true;
        setStatus('connected');
        if (isTeacher) { joined = true; worldMode = false; requestReports(); }
        const again = joined; // 처음에는 게임이 'connect'를 듣고 join을 보내야 입장한다
        app.emit('connect');
        if (again) enterRoom();
      },
      onDown(err) {
        const was = status === 'connected';
        presenceSeen = false;
        if (was) { app.drop('connect'); app.emit('disconnect', String((err && err.message) || err || '')); }
        if (status !== 'offline') setStatus(everConnected ? 'reconnecting' : 'connecting');
        if (was) armOffline();
        app.emit('connect_error', err);
      },
    });
    // 답안 보고용 토픽 — 교사만 구독한다. 학생은 구독하지 않고 보내기만 한다(REST로 전달된다).
    const reports = makeLink({
      topic: 't',
      bind(channel, alive) { channel.on('broadcast', { event: 'report' }, (m) => { if (alive() && m && m.payload) hook('onReport', m.payload); }); },
      onUp() { requestReports(); }, // 학생이 이미 푼 답안을 모두 다시 받는다
      onDown() { /* 본 채널 상태로 충분하다 */ },
    });

    function setStatus(s) {
      if (status === s) return;
      status = s;
      if (onStatus) onStatus(s);
      app.emit('net:status', { status: s });
    }
    // 무료 서버는 유휴 후 첫 접속 때 깨어나는 데 몇 초 걸릴 수 있어 넉넉히 기다린다.
    // 'offline'이 된 뒤에도 계속 재시도하므로, 나중에 붙으면 'connected'로 바뀐다.
    let offlineTimer = 0;
    function armOffline() {
      clearTimeout(offlineTimer);
      offlineTimer = setTimeout(() => { if (!main.up && !closed) setStatus('offline'); }, 15000);
    }

    // ---- 접속자 명단 ----
    let presenceSeen = false;    // 이번 연결에서 명단을 받았는지
    let shown = new Map();       // 월드에 아바타로 알려 준 학생
    let worldReady = false;      // 첫 world:state를 보낸 뒤부터 입장 알림을 낸다
    let lastPeers = '';
    const roster = new Map();    // id → 마지막으로 아는 기록 (나가도 online:false로 남긴다)
    const lastPos = new Map();   // id → {x,y,z,yaw}
    const lastMoveAt = new Map();
    const gone = new Set();      // 교사가 내보낸 학생 — 남아 있는 메시지로 다시 나타나지 않게 한다

    function members() {
      const out = new Map();
      const st = main.channel && main.channel.presenceState ? main.channel.presenceState() : {};
      for (const k of Object.keys(st)) {
        const metas = st[k];
        const m = metas && metas[metas.length - 1];
        const id = m && cleanId(m.id);
        if (!id || out.size >= MAX_MEMBERS) continue;
        const teacher = m.role === 'teacher';
        const p = Array.isArray(m.p) && m.p.length === 3 ? m.p.map(r2) : null;
        out.set(id, {
          id, role: teacher ? 'teacher' : 'student', name: nameOf(m.name), avatar: avatarOf(m.avatar),
          hat: styleKey(m.hat), pet: styleKey(m.pet), t: n0(m.t), world: !teacher && !(Array.isArray(m.k) && m.k[0] === 0), pos: p,
          rev: Array.isArray(m.k) ? n0(m.k[1]) : 0,
          lv: cleanLevel(Array.isArray(m.k) ? m.k[2] : 1), // 옛 화면은 레벨을 싣지 않는다
          info: teacher ? { rev: n0(m.rev), mapKey: m.map, showRanking: Boolean(m.rank), className: str(m.cls, 40), teacherName: nameOf(m.name) } : null,
        });
      }
      return out;
    }
    const isTeacherId = (id) => { const m = members().get(id); return Boolean(m && m.role === 'teacher'); };
    const teacherHere = (list) => [...(list || members()).values()].some((m) => m.role === 'teacher');

    function rosterRow(id) {
      if (!roster.has(id)) {
        const row = { id, name: '친구', avatar: 'explorer', online: false, lv: 1 };
        for (const k of STAT_KEYS) row[k] = 0;
        roster.set(id, row);
      }
      return roster.get(id);
    }
    // 점수는 올라가기만 한다 — 새로고침한 친구의 0점이 기록을 덮지 않게 큰 값을 남긴다
    function mergeStats(id, s) {
      const row = rosterRow(id);
      let changed = false;
      for (const k of STAT_KEYS) {
        const v = Math.max(0, n0(s && s[k]));
        if (v > row[k]) { row[k] = v; changed = true; }
      }
      return changed;
    }
    function leaderboard() {
      const rows = [...roster.values()].filter((r) => r.id !== myId);
      if (!isTeacher) rows.push(Object.assign({}, me, { id: myId, online: true }));
      if (core()) return core().leaderboardFrom(rows);
      rows.sort((a, b) => b.points - a.points);
      return { rankings: rows, classTotal: rows.reduce((t, r) => t + r.points, 0), studentCount: rows.length };
    }
    let boardTimer = 0;
    function boardSoon() {
      if (boardTimer) return;
      boardTimer = setTimeout(() => { boardTimer = 0; if (!closed) app.emit('leaderboard:update', leaderboard()); }, 300);
    }

    // 친구의 레벨: 아는 점수로 계산한 값과 입장할 때 알려 준 값 중 큰 쪽 (점수는 올라가기만 한다)
    const told = new Map();      // id → 게임에 알려 준 레벨
    const friendLevel = (id) => { const row = rosterRow(id); return Math.max(row.lv, levelOf(row)); };
    function tellLevel(id) {
      const lv = shown.has(id) ? friendLevel(id) : 0;
      if (!lv || lv === told.get(id)) return;
      told.set(id, lv);
      app.emit('p:level', { id, lv });
    }
    function playerInfo(m) {
      const pos = lastPos.get(m.id) || (m.pos ? { x: m.pos[0], y: m.pos[1], z: m.pos[2], yaw: 0 } : {});
      const lv = friendLevel(m.id);
      told.set(m.id, lv);
      return Object.assign({ id: m.id, name: m.name, avatar: m.avatar, hat: m.hat, pet: m.pet, lv }, pos);
    }
    function visiblePlayers(list) {
      return [...(list || members()).values()].filter((m) => m.world && m.id !== myId && !gone.has(m.id));
    }

    function onPresenceSync() {
      const list = members();
      presenceSeen = true;
      let changed = false;
      for (const m of list.values()) {
        if (m.role === 'teacher' || m.id === myId) continue;
        if (gone.has(m.id)) { hook('onMember', m); continue; } // 교사 화면은 다시 내보내기를 알린다
        const row = rosterRow(m.id);
        if (row.name !== m.name || row.avatar !== m.avatar || !row.online) changed = true;
        row.name = m.name; row.avatar = m.avatar; row.online = true; row.lv = Math.max(row.lv, m.lv);
        hook('onMember', m);
      }
      for (const row of roster.values()) {
        if (!row.online || list.has(row.id)) continue;
        row.online = false; changed = true;
        hook('onLeave', row.id);
      }
      if (changed) boardSoon();
      if (worldReady) updateAvatars(list);

      let students = 0, teacher = Boolean(isTeacher);
      for (const m of list.values()) { if (m.role === 'teacher') teacher = true; else if (m.id !== myId && !gone.has(m.id)) students += 1; }
      const sig = `${teacher}:${students}`;
      if (sig !== lastPeers) { lastPeers = sig; app.emit('room:peers', { teacher, students }); }

      if (!isTeacher) {
        for (const m of list.values()) if (m.info && m.info.rev >= room.rev) applyInfo(m.info);
        checkMissed(list);
      }
      const waiting = pendingMsgs.splice(0);
      for (const w of waiting) { replayAt = w.at; if (Date.now() - w.at < 10000) onBroadcast(w.event, w.payload); }
      replayAt = 0;
      if (joined && !synced) { if (syncAsked) settle(); else beginSync(); }
      kick();
    }
    function dropStudent(id) {
      gone.add(id);
      roster.delete(id); lastPos.delete(id); lastMoveAt.delete(id); lastFest.delete(id);
      if (worldReady) updateAvatars(members());
      boardSoon();
    }
    // 월드 아바타 입퇴장 (교사·클래식 화면은 아바타가 없다)
    function updateAvatars(list) {
      const now = new Map(visiblePlayers(list).map((m) => [m.id, m]));
      for (const [id, m] of now) {
        const old = shown.get(id);
        if (!old) app.emit('p:join', playerInfo(m));
        else if (old.name !== m.name || old.avatar !== m.avatar) { app.emit('p:leave', { id }); app.emit('p:join', playerInfo(m)); } // 이름표를 다시 그린다
        else if (old.hat !== m.hat || old.pet !== m.pet) app.emit('p:style', { id, hat: m.hat, pet: m.pet });
      }
      for (const id of shown.keys()) if (!now.has(id)) { lastPos.delete(id); app.emit('p:leave', { id }); }
      shown = now;
      for (const id of shown.keys()) tellLevel(id);
    }

    // ---- 내 프레즌스 (30초에 5번 한도 — 입장할 때와 치장이 바뀔 때만) ----
    let lastTrack = 0, trackTimer = 0;
    function presenceState() {
      if (isTeacher) {
        const r = teacherRoom();
        return { id: myId, name: me.name, role: 'teacher', t: joinedAt, cls: r.className, map: r.mapKey, rank: r.showRanking ? 1 : 0, rev: r.rev };
      }
      const s = { id: myId, name: me.name, avatar: me.avatar, role: 'student', hat: me.hat, pet: me.pet, t: joinedAt, k: [worldMode ? 1 : 0, room.rev, levelOf(me)] }; // 항목은 10개까지만 실을 수 있어 묶어 넣는다
      const pos = lastPos.get(myId);
      if (pos) s.p = [pos.x, pos.y, pos.z];
      return s;
    }
    function trackNow() {
      trackTimer = 0;
      if (!main.up || !joined) return;
      lastTrack = Date.now();
      try { const r = main.channel.track(presenceState()); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 다시 붙으면 새로 알린다 */ }
    }
    function trackSoon() {
      if (trackTimer || !main.up || !joined) return;
      trackTimer = setTimeout(trackNow, Math.max(250, TRACK_GAP - (Date.now() - lastTrack)));
    }

    // ---- 보내기 ----
    function raw(event, payload) {
      if (!main.up) return false; // 끊긴 동안 보내면 REST로 새므로 막는다
      try {
        const r = main.channel.send({ type: 'broadcast', event, payload });
        if (r && r.catch) r.catch(() => {});
        return true;
      } catch (e) { return false; }
    }
    // 학급 전체 예산(초당 메시지)을 학생 수로 나눈다: 한 번 보내면 접속자 수만큼 센다
    function sendInterval() {
      let students = isTeacher ? 0 : 1, total = 1;
      for (const m of members().values()) { if (m.id === myId) continue; total += 1; if (m.role !== 'teacher') students += 1; }
      return Math.max(MIN_INTERVAL, Math.ceil((1000 * Math.max(1, students) * total) / budget));
    }
    const hasPeers = () => { for (const id of members().keys()) if (id !== myId) return true; return false; };

    // 이동·발사·폭죽·이모지·점수·블록 변경을 모아 한 메시지로 보낸다.
    // 블록 변경(ops)은 버리지 않는다. 이동은 마지막 위치, 발사·폭죽은 마지막 한 발만 남긴다.
    const out = { mv: null, sh: null, fe: null, em: null, st: false, stats: false, ops: [] };
    const outEmpty = () => !out.mv && !out.sh && !out.fe && !out.em && !out.st && !out.stats && !out.ops.length;
    const clearOut = () => { out.mv = out.sh = out.fe = out.em = null; out.st = out.stats = false; };
    let sendTimer = 0, tokens = 4, tokenAt = Date.now(), lastShot = 0;
    let slotAt = 0;              // 큰 방에서 마지막으로 쓴 차례의 시각 (앞당겨 썼으면 미래일 수 있다)
    let slotNext = 0;            // 큰 방에서 기다리는 다음 차례의 시각
    function kick() {
      if (sendTimer || outEmpty()) return;
      if (!main.up || !joined || !presenceSeen) return; // 붙으면 onPresenceSync가 다시 부른다
      const iv = sendInterval(), now = Date.now();
      if (iv <= 1000) {
        // 작은 방: 바로 보내되 평균 간격은 지킨다
        tokens = Math.min(iv <= 250 ? 4 : 1, tokens + (now - tokenAt) / iv); tokenAt = now;
        if (tokens >= 1) { tokens -= 1; flush(); return; }
        sendTimer = setTimeout(() => { sendTimer = 0; tokens = 0; tokenAt = Date.now(); flush(); }, Math.max(20, (1 - tokens) * iv));
        return;
      }
      // 큰 방: 이름표 순서로 차례를 나눠 고르게 보낸다 (한꺼번에 몰리면 한도를 넘는다)
      const ids = [...members().values()].filter((m) => m.role !== 'teacher').map((m) => m.id).sort();
      const phase = (Math.max(0, ids.indexOf(myId)) / Math.max(1, ids.length)) * iv;
      let next = Math.floor((now - phase) / iv) * iv + phase;
      while (next <= now || next < slotAt + iv / 2) next += iv;
      slotNext = next;
      sendTimer = setTimeout(() => { sendTimer = 0; slotAt = Date.now(); tokens = 0; tokenAt = slotAt; flush(); }, Math.max(20, next - now));
    }
    // 큰 방에서는 제 차례가 십몇 초 뒤일 수 있어, 폭죽은 다음 차례를 미리 당겨 쓴다 — 메시지 수는 늘지 않는다.
    // 여럿이 한꺼번에 쏘면 한도를 넘을 수 있으므로 조금씩 흩뜨리고, 그사이 다른 친구의 폭죽이 들리면 제 차례를 기다린다.
    const lastFest = new Map();  // id → 마지막으로 폭죽을 쏜(받은) 시각
    let festHeard = 0, festTimer = 0;
    function hurryFest() {
      if (!sendTimer || sendInterval() <= 1000 || festTimer) return;
      festTimer = setTimeout(() => {
        festTimer = 0;
        const now = Date.now();
        // 이미 한 번 당겨 썼으면(slotAt이 미래) 또 당기지 않는다 — 블록 변경이 오래 밀리지 않게
        if (!out.fe || !sendTimer || slotAt > now || now - festHeard < FEST_SPREAD) return;
        clearTimeout(sendTimer); sendTimer = 0;
        slotAt = slotNext;
        flush();
      }, Math.random() * FEST_SPREAD);
    }
    function flush() {
      if (!main.up || !joined || !presenceSeen || outEmpty()) return;
      if (!hasPeers()) {
        // 받을 사람이 없다 — 지형은 worldDiffs에 남아 있어 나중에 온 친구가 받아 간다
        clearOut(); out.ops.length = 0;
        return;
      }
      const msg = { id: myId };
      if (out.mv) msg.mv = [out.mv.x, out.mv.y, out.mv.z, out.mv.yaw, out.mv.anim === 'walk' ? 1 : 0];
      if (out.sh) { msg.sh = out.sh; lastShot = Date.now(); }
      if (out.fe) msg.fe = out.fe;
      if (out.em) msg.em = out.em;
      if (out.st) msg.st = [me.hat, me.pet];
      if (out.stats) msg.s = STAT_KEYS.map((k) => n0(me[k]));
      if (out.ops.length) {
        let cells = 0, n = 0;
        while (n < out.ops.length && (n === 0 || cells < ACT_KEYS)) { cells += out.ops[n].k ? out.ops[n].k.length : 1; n += 1; }
        msg.ops = out.ops.splice(0, n);
      }
      clearOut();
      if (!raw('act', msg) && msg.ops) out.ops.unshift(...msg.ops);
      if (out.ops.length) kick();
    }

    // 받은 묶음을 게임 이벤트로 푼다
    function onAct(p) {
      const id = cleanId(p.id);
      if (!id || id === myId || gone.has(id)) return;
      if (Array.isArray(p.s)) {
        const s = {};
        STAT_KEYS.forEach((k, i) => { s[k] = n0(p.s[i]); });
        if (mergeStats(id, s)) { boardSoon(); tellLevel(id); hook('onStats', id, s); }
      }
      if (Array.isArray(p.st)) {
        const hat = styleKey(p.st[0]), pet = styleKey(p.st[1]);
        const m = shown.get(id);
        if (m) { m.hat = hat; m.pet = pet; }
        app.emit('p:style', { id, hat, pet });
      }
      if (Array.isArray(p.mv)) {
        const pos = { x: r2(p.mv[0]), y: r2(p.mv[1]), z: r2(p.mv[2]), yaw: r2(p.mv[3]) };
        lastPos.set(id, pos);
        // interval: 다음 위치가 올 때까지 걸릴 시간(ms) — 받는 쪽이 이 시간에 걸쳐 부드럽게 움직인다
        const now = Date.now(), gap = now - (lastMoveAt.get(id) || 0);
        lastMoveAt.set(id, now);
        app.emit('p:move', Object.assign({ id, anim: p.mv[4] ? 'walk' : 'idle', interval: Math.max(50, Math.min(gap, sendInterval())) }, pos));
      }
      for (const op of Array.isArray(p.ops) ? p.ops.slice(0, 5000) : []) {
        if (!op) continue;
        if (op.b) {
          if (!validCell(op.b)) continue;
          foldDiff(op.b, { removed: true });
          app.emit('w:break', { id, by: id, key: op.b });
        } else if (op.p) {
          const type = styleKey(op.t);
          if (!validCell(op.p) || !type) continue;
          foldDiff(op.p, { type });
          app.emit('w:place', { id, by: id, key: op.p, type });
        } else if (Array.isArray(op.k)) {
          const keys = op.k.filter(validCell);
          for (const k of keys) foldDiff(k, { removed: true });
          const at = Array.isArray(op.x) ? op.x : [];
          const msg = { id, by: id, x: n0(at[0]), y: n0(at[1]), z: n0(at[2]), keys };
          if (op.m) msg.more = true;
          app.emit('w:bomb', msg);
        }
      }
      if (Array.isArray(p.sh)) {
        const shot = { id, x: n0(p.sh[0]), y: n0(p.sh[1]), z: n0(p.sh[2]), dx: n0(p.sh[3]), dy: n0(p.sh[4]), dz: n0(p.sh[5]) };
        if ([1, 2, 3, 4, 5].includes(p.sh[6])) shot.level = p.sh[6]; // 옛 화면은 여섯 칸만 보낸다
        if (p.sh[7] === 1) shot.golden = true;
        if (core() && core().gunId(p.sh[8])) shot.gun = p.sh[8];
        app.emit('p:shoot', shot);
      }
      if (Array.isArray(p.fe) && core()) {
        const spot = core().festSpot({ x: p.fe[0], y: p.fe[1], z: p.fe[2] }), now = Date.now();
        // 보내는 쪽이 2초를 지켜도 오는 길에 간격이 조금 줄 수 있어 살짝 너그럽게 본다
        if (spot && now - (lastFest.get(id) || 0) >= core().FEST_GAP * 0.75) {
          lastFest.set(id, now); festHeard = now;
          app.emit('p:fest', Object.assign({ id }, spot));
        }
      }
      if (typeof p.em === 'string') app.emit('p:emote', { id, e: p.em.slice(0, 8) });
    }

    // ---- 늦게 온 참가자 동기화 ----
    let synced = false, syncAsked = false, syncTry = 0, syncTimer = 0, syncRun = 0;
    let gotChunks = new Set();
    const unsynced = new Map();   // 아직 지형을 받는 중인 학생(id → 요청 시각) — 대답할 사람에서 뺀다

    function enterRoom() {
      joinedAt = Date.now();
      synced = false; syncAsked = false; syncTry = 0; gotChunks = new Set(); unsynced.clear();
      const run = ++syncRun;
      const others = hasPeers(); // 내가 알리기 전에 이미 보이면 바로 요청할 수 있다
      trackNow();
      out.stats = !isTeacher; // 이어 하는 학생의 점수를 친구들에게도 알린다
      if (others && presenceSeen) beginSync();
      setTimeout(() => {
        if (run !== syncRun || closed || !main.up) return;
        beginSync();
        emitWorld({});
        boardSoon();
        if (!isTeacher && teacherHere()) reportSoon(3000); // 교사가 놓친 답안이 있으면 채운다
      }, 1500);
      kick();
    }
    function beginSync() {
      if (syncAsked || !main.up || !joined) return;
      if (!hasPeers()) { if (presenceSeen) synced = true; return; }
      syncAsked = true;
      // 등교 시간에 한꺼번에 몰려도 요청이 겹치지 않게 조금씩 흩뜨린다
      const wait = members().size > 8 ? Math.random() * 2000 : 0;
      const run = syncRun;
      if (wait) setTimeout(() => { if (run === syncRun) askSync(); }, wait); else askSync();
    }
    function askSync() {
      if (closed || !main.up) return;
      raw('sync:req', { id: myId, retry: syncTry, world: worldMode || isTeacher ? 1 : 0, rev: room.rev });
      if (!worldMode && !isTeacher) { synced = true; return; }
      armSync();
    }
    // 조각이 오는 동안에는 기다리고, 2.5초 동안 소식이 없으면 다음 사람에게 다시 묻는다
    function armSync() {
      const run = syncRun;
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        if (synced || run !== syncRun || closed) return;
        syncTry += 1;
        if (syncTry <= 4 && hasPeers()) askSync(); else synced = true; // 대답할 친구가 없다 — 지금 지형을 기준으로 삼는다
      }, 2500);
    }
    // 모두가 방금 들어와 서로 묻고만 있으면 지형을 가진 사람이 없는 것이다 — 기다리지 않고 지금 상태를 기준으로 삼는다
    function settle() {
      if (synced || !syncAsked || !presenceSeen) return;
      const others = [...members().values()].filter((m) => m.id !== myId && (m.world || m.role === 'teacher'));
      if (!others.length || !others.every((m) => isUnsynced(m.id))) return;
      synced = true;
      unsynced.clear();
      clearTimeout(syncTimer);
      emitWorld({});
    }
    const isUnsynced = (id) => Date.now() - (unsynced.get(id) || 0) < 15000;
    function emitWorld(diffs) {
      if (isTeacher || (worldReady && !Object.keys(diffs).length)) return;
      const players = worldReady ? [] : visiblePlayers();
      if (!worldReady) shown = new Map(players.map((m) => [m.id, m]));
      worldReady = true;
      app.emit('world:state', { diffs, players: players.map(playerInfo) });
    }
    // 대답할 순서: 오래 있던 학생부터, 마지막은 교사(교사 탭은 열린 뒤의 변경만 안다)
    function responders(list, exceptId) {
      const rank = (a, b) => a.t - b.t || (a.id < b.id ? -1 : 1);
      const all = [...list.values()].filter((m) => m.id !== exceptId && !isUnsynced(m.id));
      return [...all.filter((m) => m.world).sort(rank), ...all.filter((m) => m.role === 'teacher').sort(rank)].map((m) => m.id);
    }

    const askWorld = new Set(), askRoom = new Set();
    let replyTimer = 0;
    function onSyncReq(p) {
      const id = cleanId(p.id);
      if (!id || id === myId || !joined) return;
      const list = members();
      if (p.world) {
        unsynced.set(id, Date.now());
        settle();
        const order = responders(list, id);
        if (synced && order.length && order[Math.max(0, n0(p.retry)) % order.length] === myId) askWorld.add(id);
      }
      if (isTeacher) {
        // 교사 화면이 여러 개면 가장 최근 소식을 아는 쪽이 대답한다
        const teachers = [...list.values()].filter((m) => m.role === 'teacher' && m.id !== id).sort((a, b) => b.info.rev - a.info.rev || a.t - b.t || (a.id < b.id ? -1 : 1));
        if (!teachers.length || teachers[0].id === myId) askRoom.add(id);
      } else if (!teacherHere(list) && room.rev > n0(p.rev)) {
        // 교사가 없을 때만 학생이 가진 퀴즈를 대신 알려 준다
        const order = [...list.values()].filter((m) => m.id !== id && m.role !== 'teacher').sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
        if (order.length && order[Math.max(0, n0(p.retry)) % order.length].id === myId) askRoom.add(id);
      }
      // 짧은 시간에 여러 명이 들어오면 한 번에 대답한다 (모두에게 전달되는 메시지라 횟수를 아낀다)
      if (!replyTimer && (askWorld.size || askRoom.size)) replyTimer = setTimeout(reply, 400);
    }
    const toField = (set) => { const ids = [...set]; set.clear(); return ids.length === 1 ? ids[0] : ids; };
    const isForMe = (p) => p.to === myId || (Array.isArray(p.to) && p.to.includes(myId));
    function reply() {
      replyTimer = 0;
      if (closed || !main.up) return;
      if (askRoom.size) {
        const r = isTeacher ? teacherRoom() : room;
        raw('quiz:sync', { id: myId, to: toField(askRoom), quiz: r.quiz || null, launchId: r.launchId, rev: r.rev, mapKey: r.mapKey, showRanking: Boolean(r.showRanking), className: r.className, teacherName: r.teacherName });
      }
      if (askWorld.size) {
        const to = toField(askWorld);
        const keys = Object.keys(worldDiffs);
        const n = Math.max(1, Math.ceil(keys.length / SYNC_CHUNK)); // 바뀐 칸이 없어도 한 번은 대답한다
        const gap = Math.min(2000, members().size * 33);
        // 땅을 캘 수 있게 되어 변경 칸이 많아질 수 있다 — 메시지 크기 한도를 넘지 않게 나눠 보낸다
        const sendChunk = (i) => {
          if (closed || !main.up) return;
          const diffs = {};
          for (const k of keys.slice(i * SYNC_CHUNK, (i + 1) * SYNC_CHUNK)) if (worldDiffs[k]) diffs[k] = worldDiffs[k];
          const msg = { id: myId, to, i, n, map: room.mapKey, diffs };
          if (i === 0) {
            msg.pos = [...lastPos].filter(([id]) => !(id === to || (Array.isArray(to) && to.includes(id)))).slice(0, MAX_MEMBERS).map(([id, p]) => [id, p.x, p.y, p.z, p.yaw]);
            msg.rows = leaderboard().rankings.slice(0, MAX_MEMBERS).map((r) => [r.id, r.name, r.avatar, ...STAT_KEYS.map((k) => n0(r[k]))]);
          }
          raw('world:sync', msg);
          if (i + 1 < n) setTimeout(() => sendChunk(i + 1), gap);
        };
        sendChunk(0);
      }
    }
    function onWorldSync(p) {
      for (const id of Array.isArray(p.to) ? p.to : [p.to]) unsynced.delete(id);
      if (!isForMe(p)) return;
      for (const r of Array.isArray(p.pos) ? p.pos.slice(0, MAX_MEMBERS) : []) {
        const id = Array.isArray(r) && cleanId(r[0]);
        if (!id || id === myId || lastPos.has(id) || gone.has(id)) continue;
        const pos = { x: r2(r[1]), y: r2(r[2]), z: r2(r[3]), yaw: r2(r[4]) };
        lastPos.set(id, pos);
        if (worldReady && shown.has(id)) app.emit('p:move', Object.assign({ id, anim: 'idle', interval: MIN_INTERVAL }, pos));
      }
      for (const r of Array.isArray(p.rows) ? p.rows.slice(0, MAX_MEMBERS) : []) {
        const id = Array.isArray(r) && cleanId(r[0]);
        if (!id || id === myId || gone.has(id)) continue;
        const row = rosterRow(id);
        if (!row.online) { row.name = nameOf(r[1]); row.avatar = avatarOf(r[2]); }
        const s = {};
        STAT_KEYS.forEach((k, i) => { s[k] = n0(r[3 + i]); });
        if (mergeStats(id, s)) tellLevel(id);
      }
      boardSoon();
      // 맵을 바꾸는 사이에 온 예전 맵의 지형은 쓰지 않는다
      const diffs = {};
      if (!p.map || p.map === room.mapKey || isTeacher) {
        for (const [k, d] of Object.entries(p.diffs || {})) {
          if (!validCell(k) || !d) continue;
          const type = styleKey(d.type);
          if (!d.removed && !type) continue;
          diffs[k] = d.removed ? { removed: true } : { type };
          foldDiff(k, diffs[k]);
        }
      }
      gotChunks.add(n0(p.i));
      emitWorld(diffs);
      if (gotChunks.size >= n0(p.n)) { synced = true; clearTimeout(syncTimer); } else if (!synced) armSync();
    }

    // ---- 교실 상태(퀴즈·맵·설정) 받기 — 교사가 보낸 것만 ----
    const pendingMsgs = [];      // 명단보다 먼저 도착한 교사 메시지
    let replayAt = 0;
    let missedTimer = 0;
    function fromTeacher(event, payload) {
      if (isTeacherId(payload.id)) return true;
      if (!teacherHere() && pendingMsgs.length < 5) pendingMsgs.push({ event, payload, at: replayAt || Date.now() });
      return false;
    }
    function applyInfo(info) {
      const maps = core() ? core().MAP_KEYS : [];
      const before = [room.className, room.teacherName, Boolean(room.showRanking)].join('\n');
      room.className = str(info.className, 40) || room.className;
      room.teacherName = str(info.teacherName, 30) || room.teacherName;
      if (typeof info.showRanking === 'boolean') room.showRanking = info.showRanking;
      if ([room.className, room.teacherName, Boolean(room.showRanking)].join('\n') !== before) {
        hook('onRoom', 'settings', room);
        // 처음 들어온 학생은 학급 이름도 이때 알게 된다
        app.emit('class:settings', { settings: { showRanking: Boolean(room.showRanking) }, className: room.className, teacherName: room.teacherName });
      }
      if (maps.includes(info.mapKey) && info.mapKey !== room.mapKey) {
        room.mapKey = info.mapKey;
        for (const k of Object.keys(worldDiffs)) delete worldDiffs[k]; // 이전 맵의 변경 칸은 맞지 않는다
        out.ops.length = 0;
        // 저장이 안 되면 새로고침이 끝없이 반복되므로 알리지 않는다
        if (hook('onRoom', 'map', room) !== false) app.emit('world:map', { mapKey: room.mapKey });
      } else hook('onRoom', 'info', room);
    }
    const sameQuestions = (a, b) => JSON.stringify([a.title, a.objectives, a.questions]) === JSON.stringify([b.title, b.objectives, b.questions]);
    function applyLaunch(quiz, launchId) {
      if (room.quiz && room.quiz.id === quiz.id && room.launchId === launchId) return applyUpdate(quiz); // 이미 아는 시작 신호
      room.quiz = quiz; room.launchId = launchId;
      hook('onRoom', 'launched', room, quiz);
      app.emit('quiz:launched', { quiz: core().publicQuiz(quiz), launchId });
    }
    function applyUpdate(quiz) {
      const live = room.quiz && room.quiz.id === quiz.id;
      if (live && sameQuestions(room.quiz, quiz)) return;
      if (live) room.quiz = quiz;
      hook('onRoom', 'updated', room, quiz);
      app.emit('quiz:updated', { quiz: core().publicQuiz(live ? quiz : Object.assign({}, quiz, { status: 'closed' })) });
    }
    // deleted: 교사가 퀴즈를 지웠다 — 지금 하는 퀴즈가 아니어도 기기에 남은 사본을 지운다
    function applyClose(quizId, deleted) {
      if (room.quiz && (!quizId || room.quiz.id === quizId)) { quizId = room.quiz.id; room.quiz = null; } else if (!quizId) return;
      hook('onRoom', 'closed', room, quizId, deleted);
      app.emit('quiz:closed', { quizId });
    }
    function onRoomMessage(event, p) {
      const rev = n0(p.rev);
      if (rev < room.rev) return; // 늦게 도착한 옛 소식
      if (event === 'quiz:launched' || event === 'quiz:updated') {
        const quiz = cleanQuiz(p.quiz);
        if (!quiz) return;
        room.rev = rev;
        if (event === 'quiz:launched') applyLaunch(quiz, str(p.launchId, 90)); else applyUpdate(quiz);
      } else if (event === 'quiz:closed') {
        room.rev = rev;
        applyClose(cleanId(p.quizId), p.deleted === true);
      } else if (event === 'class:settings' || event === 'world:map') {
        room.rev = rev;
        applyInfo(p);
      } else if (event === 'quiz:sync') {
        const quiz = p.quiz ? cleanQuiz(p.quiz) : null;
        if (p.quiz && !quiz) return;
        const newer = rev > room.rev;
        room.rev = rev;
        applyInfo(p);
        if (quiz) applyLaunch(quiz, str(p.launchId, 90));
        else if (newer && room.quiz) applyClose(null);
      }
      hook('onRoom', 'rev', room);
    }
    // 시작·종료 신호를 놓쳤으면(끊김 등) 교사의 rev가 더 크다 — 잠시 뒤에도 그대로면 다시 묻는다
    function checkMissed(list) {
      if (missedTimer) return;
      const behind = (l) => [...l.values()].some((m) => m.info && m.info.rev > room.rev);
      if (!behind(list)) return;
      missedTimer = setTimeout(() => {
        missedTimer = 0;
        if (!closed && main.up && joined && behind(members())) raw('sync:req', { id: myId, retry: 0, world: 0, rev: room.rev });
      }, 2500 + Math.random() * 2500);
    }

    function onBroadcast(event, p) {
      if (!p || typeof p !== 'object') return;
      if (event === 'act') return onAct(p);
      if (event === 'sync:req') return onSyncReq(p);
      if (event === 'world:sync') return onWorldSync(p);
      if (p.id === myId) return;
      if (isTeacher) {
        // 다른 컴퓨터의 교사 화면이 시작·종료한 퀴즈를 이 화면에도 반영한다
        if (event === 'quiz:sync' && !isForMe(p)) return;
        if (event !== 'report:req' && isTeacherId(p.id)) hook('onPeerTeacher', event, p);
        return;
      }
      if (event === 'quiz:sync') {
        if (!isForMe(p)) return;
        // 교사가 있으면 교사 말만, 없으면 먼저 와 있던 친구가 대신 전한 것도 받는다
        if (!isTeacherId(p.id) && (teacherHere() || !members().has(p.id) || n0(p.rev) <= room.rev)) return;
        return onRoomMessage(event, p);
      }
      if (!fromTeacher(event, p)) return;
      if (event === 'report:req') return reportSoon(3000);
      if (event === 'student:renamed') {
        if (p.to !== myId) return;
        const name = nameOf(p.name);
        if (name === me.name) return;
        me.name = name;
        trackSoon();
        hook('onRenamed', name);
        app.emit('student:renamed', { name });
        boardSoon();
        return;
      }
      if (event === 'student:kicked') {
        if (p.to !== myId) { const id = cleanId(p.to); if (id) dropStudent(id); return; }
        hook('onKicked');
        app.emit('student:kicked', {});
        close();
        return;
      }
      onRoomMessage(event, p);
    }

    // ---- 답안 보고 (학생 → 교사) ----
    let reportDirty = false, reportBusy = false, reportFails = 0, reportTimer = 0;
    function reportSoon(jitter) {
      if (isTeacher) return;
      reportDirty = true;
      clearTimeout(reportTimer);
      reportTimer = setTimeout(sendReport, jitter ? Math.random() * jitter : 0);
    }
    async function sendReport() {
      reportTimer = 0;
      if (reportBusy || !reportDirty || closed) return;
      // 교사가 없으면 받을 곳이 없다 — 교사가 들어오면 report:req가 온다
      if (main.up && presenceSeen && !teacherHere()) return;
      const payload = hook('getReport');
      if (!payload) { reportDirty = false; return; }
      reportBusy = true; reportDirty = false;
      let ok = false;
      try {
        if (!reports.channel) { const built = factory({ url, key, code, topic: 't', sb }); sb = built.sb || sb; reports.channel = built.channel; }
        // 구독하지 않은 채널의 send는 REST로 나간다. httpSend는 서버 버전에 따라 없을 수 있어(404) 쓰지 않는다.
        const r = await reports.channel.send({ type: 'broadcast', event: 'report', payload: Object.assign({ id: myId }, payload) });
        ok = r === undefined || r === 'ok';
      } catch (e) { ok = false; }
      reportBusy = false;
      if (ok) { reportFails = 0; if (reportDirty) sendReport(); return; }
      // 실패하면 다음 답안과 함께, 답안이 없으면 간격을 늘려 다시 보낸다(항상 전체 기록이라 빠짐이 없다)
      reportDirty = true;
      reportFails = Math.min(reportFails + 1, 5);
      clearTimeout(reportTimer);
      reportTimer = setTimeout(sendReport, 3000 * 2 ** (reportFails - 1) * (1 + Math.random() * 0.5));
    }
    function requestReports() { if (isTeacher && reports.up) raw('report:req', { id: myId }); }

    // ---- 교사가 보내는 것 ----
    function teacherRoom() { return Object.assign({}, room, hook('getRoom') || {}); }
    // 같은 소식을 프레즌스(rev)에도 남겨, 지금 끊긴 학생도 나중에 알아차린다
    function announce(event, payload) {
      const r = teacherRoom();
      room.mapKey = r.mapKey;
      const ok = raw(event, Object.assign({ id: myId, rev: r.rev, launchId: r.launchId, mapKey: r.mapKey, showRanking: Boolean(r.showRanking), className: r.className, teacherName: r.teacherName }, payload));
      trackSoon();
      return ok;
    }

    // ---- 소켓형 인터페이스 (게임 코드가 사용) ----
    const socket = {
      get connected() { return main.up && !closed; },
      get sendInterval() { return sendInterval(); }, // 위치를 이 간격(ms)보다 자주 보내도 묶어서 나간다
      on(evt, cb) { app.on(evt, cb); return socket; },
      off(evt, cb) { app.off(evt, cb); return socket; },
      once(evt, cb) { app.once(evt, cb); return socket; },
      emit(evt, payload) {
        const p = payload || {};
        if (isTeacher || closed) return socket;
        if (evt === 'join') {
          worldMode = p.mode !== 'classic';
          if (Number.isFinite(p.x) && Number.isFinite(p.z)) lastPos.set(myId, { x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(p.yaw) });
          const again = joined; // 다시 연결되면 onUp이 이미 입장시켰다
          joined = true;
          if (!again && main.up) enterRoom();
          return socket;
        }
        // 저장을 맡은 쪽이 거절하면(재고 없음 등) 친구들에게 보내지 않는다
        if (hook('onAction', evt, p) === false) return socket;
        if (evt === 'p:move') {
          const pos = { x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(p.yaw) };
          lastPos.set(myId, pos);
          out.mv = Object.assign({ anim: p.anim }, pos);
        } else if (evt === 'p:shoot') {
          // 연발총은 1초에 여러 번 부른다 — 너무 잦은 것은 여기서 버려 이동을 보낼 차례를 쓰지 않는다
          if (Date.now() - lastShot < SHOT_GAP) return socket;
          out.sh = [r2(p.x), r2(p.y), r2(p.z), ...['dx', 'dy', 'dz'].map((k) => Math.round(n0(p[k]) * 10000) / 10000), n0(p.level), p.golden ? 1 : 0]; // 방향은 멀리까지 곧게 날아가므로 더 자세히. 끝의 둘은 총 단계·황금 총알(그림용)
          if (core() && core().gunId(p.gun)) out.sh.push(p.gun);
        } else if (evt === 'p:fest') {
          const spot = core() && core().festSpot(p), now = Date.now();
          if (!spot || now - (lastFest.get(myId) || 0) < core().FEST_GAP) return socket;
          lastFest.set(myId, now);
          out.fe = [spot.x, spot.y, spot.z];
          kick();
          hurryFest();
          return socket;
        } else if (evt === 'p:emote') out.em = str(p.e, 8);
        else if (evt === 'p:style') {
          me.hat = p.hat || null; me.pet = p.pet || null;
          out.st = true;
          trackSoon();
        } else if (evt === 'w:break') { foldDiff(p.key, { removed: true }); out.ops.push({ b: p.key }); }
        else if (evt === 'w:place') { foldDiff(p.key, { type: p.type }); out.ops.push({ p: p.key, t: p.type }); }
        else if (evt === 'w:bomb') {
          const keys = Array.isArray(p.keys) ? p.keys : [];
          for (const k of keys) foldDiff(k, { removed: true });
          const op = { x: [r2(p.x), r2(p.y), r2(p.z)], k: keys };
          if (p.more) op.m = 1;
          out.ops.push(op);
        } else return socket;
        kick();
        return socket;
      },
      close,
    };
    function close() {
      if (closed) return;
      closed = true;
      main.shut(); reports.shut();
      for (const t of [offlineTimer, boardTimer, trackTimer, sendTimer, festTimer, syncTimer, replyTimer, missedTimer, reportTimer]) clearTimeout(t);
      try { if (sb && sb.removeAllChannels) Promise.resolve(sb.removeAllChannels()).catch(() => {}); } catch (e) { /* noop */ }
    }

    // ---- 연결 시작 ----
    setStatus('connecting');
    armOffline();
    try {
      main.open();
      if (isTeacher) reports.open();
    } catch (e) {
      setStatus('offline');
      app.emit('connect_error', e);
      console.error('[net] connect 실패:', e && e.message);
    }

    // 게임/심에서 쓰는 부가 API
    return {
      socket,
      emitLocal: (evt, data) => app.emit(evt, data),
      getLeaderboard: leaderboard,
      setMyStats(s) {
        for (const k of STAT_KEYS) if (s && s[k] !== undefined) me[k] = n0(s[k]);
        out.stats = true;
        kick();
        boardSoon();
      },
      reportSoon,
      requestReports,
      onlineIds() { return new Set([...roster.values()].filter((r) => r.online && main.up).map((r) => r.id)); },
      members: () => [...members().values()],
      // 교사 전용
      pushQuiz: (quiz) => announce('quiz:launched', { quiz }),
      updateQuiz: (quiz) => announce('quiz:updated', { quiz }),
      closeQuiz: (quizId, deleted) => announce('quiz:closed', deleted ? { quizId, deleted: true } : { quizId }),
      pushSettings: () => announce('class:settings', {}),
      pushMap() { for (const k of Object.keys(worldDiffs)) delete worldDiffs[k]; return announce('world:map', {}); },
      renameStudent: (to, name) => raw('student:renamed', { id: myId, to, name }),
      kickStudent(to) { dropStudent(to); return raw('student:kicked', { id: myId, to }); },
      status: () => status,
      close,
      _internal: { onBroadcast, members, foldDiff, worldDiffs, room, app, isSynced: () => synced },
    };
  }

  // topic '' = 학급 전체 채널, 't' = 교사 보고용 채널. 클라이언트(sb)는 한 번만 만들어 함께 쓴다.
  function defaultChannelFactory({ url, key, code, topic, sb }) {
    if (!window.supabase || !window.supabase.createClient) throw new Error('supabase-js 미로드');
    const client = sb || window.supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const name = CHAN_PREFIX + String(code).toUpperCase() + (topic ? ':' + topic : '');
    const config = { broadcast: { self: false } };
    if (!topic) config.presence = { key: Math.random().toString(36).slice(2, 12) };
    return { sb: client, channel: client.channel(name, { config }) };
  }

  window.BQNet = { connect, makeEmitter };
})();
