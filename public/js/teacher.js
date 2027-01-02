// 선생님 화면 — 서버와 정적 사이트(BQ_DEMO)에서 똑같이 동작한다.
// 데이터는 api()로만 읽고 쓰고, 실시간 연결은 서버면 io(), 정적이면 bqTeacherConnect()를 쓴다.
(function () {
  const Core = window.BQCore;
  const IS_STATIC = Boolean(window.BQ_DEMO);
  const $ = (id) => document.getElementById(id);
  const esc = BQ.esc;
  const show = (el, on) => (typeof el === 'string' ? $(el) : el).classList.toggle('hidden', !on);
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // '김선생' → '김선생 선생님', 이미 '선생님'으로 끝나면 그대로
  const teacherLabel = () => {
    const n = String(cls.teacherName || '').trim();
    return !n || /선생님$|쌤$/.test(n) ? n : `${n} 선생님`;
  };

  // 받침에 맞는 조사: josa('사막', '을', '를') → 을 / '로'는 ㄹ받침도 '로'
  function josa(word, withBatchim, without) {
    const c = String(word).replace(/[^0-9A-Za-z가-힣]+$/, '').slice(-1);
    const code = c.charCodeAt(0) - 0xac00;
    if (!(code >= 0 && code < 11172)) return `${withBatchim}(${without})`;
    const b = code % 28;
    return !b || (b === 8 && without === '로') ? without : withBatchim;
  }

  // ---------- 알림·대화창 ----------
  function toast(message, bad) {
    const el = document.createElement('div');
    el.className = `toast${bad ? ' bad' : ''}`;
    el.textContent = message;
    $('toasts').appendChild(el);
    while ($('toasts').children.length > 2) $('toasts').firstChild.remove(); // 화면을 가리지 않게 두 개까지만
    setTimeout(() => el.remove(), bad ? 7000 : 4500);
  }
  // 버튼을 고르면 그 값을, 닫으면 null을 돌려준다. input이 있으면 {value, text}
  function ask({ title, html = '', buttons, input, wide }) {
    return new Promise((resolve) => {
      const dlg = document.createElement('dialog');
      dlg.className = `t-dialog${wide ? ' wide' : ''}`;
      dlg.setAttribute('aria-labelledby', 'dlg-title');
      dlg.innerHTML = `<form method="dialog"><h2 id="dlg-title">${esc(title)}</h2>${html}
        ${input ? `<label class="t-label mt8">${esc(input.label)}<input class="input" maxlength="${input.max || 40}" value="${esc(input.value || '')}" /></label>` : ''}
        <div class="dlg-btns">${buttons.map((b, i) => `<button type="submit" class="btn small ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></form>`;
      let picked = null;
      const field = dlg.querySelector('input');
      dlg.querySelectorAll('.dlg-btns button').forEach((b) => b.addEventListener('click', () => { picked = buttons[Number(b.dataset.i)].value; }));
      const done = () => {
        if (!dlg.isConnected) return;
        dlg.remove();
        resolve(picked && input ? { value: picked, text: field.value } : picked || null);
      };
      dlg.addEventListener('close', done);
      if (!dlg.showModal) dlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done(); }); // 오래된 브라우저
      document.body.appendChild(dlg);
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      if (field) field.select(); else dlg.querySelector('.dlg-btns button').focus();
    });
  }
  const confirmDo = (title, html, label, cls) => ask({ title, html, buttons: [{ label, value: 'ok', cls: cls || 'gold' }, { label: '취소', value: '' }] });
  // 버튼 동작을 감싼다: 두 번 누름 방지 + 실패하면 알림
  function onClick(target, fn) {
    const el = typeof target === 'string' ? $(target) : target;
    el.addEventListener('click', async (e) => {
      if (el.dataset.busy) return;
      el.dataset.busy = '1';
      try { await fn(e, el); } catch (err) { toast(err.message || '잘 되지 않았어요. 다시 눌러 주세요.', true); }
      delete el.dataset.busy;
    });
  }
  async function copyText(text, doneMessage) {
    try { await navigator.clipboard.writeText(text); toast(doneMessage); return true; } catch { /* 아래 방법으로 */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* 무시 */ }
    ta.remove();
    if (ok) toast(doneMessage);
    else await ask({ title: '직접 복사해 주세요', html: `<p>아래 글을 길게 눌러(또는 Ctrl+C) 복사해 주세요.</p><textarea class="input" rows="6" readonly>${esc(text)}</textarea>`, buttons: [{ label: '닫기', value: 'ok' }] });
    return ok;
  }
  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name.replace(/[\\/:*?"<>|]/g, ' ');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const dateTag = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // ---------- 학급 정보(이 컴퓨터에 저장된 열쇠) ----------
  const CLASSES_KEY = 'bq_teacher_classes';
  function savedClasses() {
    try { const v = JSON.parse(localStorage.getItem(CLASSES_KEY) || '[]'); return Array.isArray(v) ? v.filter((c) => c && c.classId) : []; } catch { return []; }
  }
  function rememberClass(s) {
    const list = savedClasses();
    const i = list.findIndex((c) => c.classId === s.classId);
    if (i < 0) list.unshift(s); else list[i] = { ...list[i], ...s };
    localStorage.setItem(CLASSES_KEY, JSON.stringify(list));
  }
  const classId = new URLSearchParams(location.search).get('class');

  // 다른 컴퓨터에서 받은 선생님 링크(#k=…)는 저장하고 주소에서 바로 지운다
  (function readTeacherLink() {
    const m = location.hash.match(/^#k=(.+)$/);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const k = JSON.parse(decodeURIComponent(m[1]));
      const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
      if (!k || str(k.classId, 80) !== classId || !str(k.teacherKey, 200)) throw new Error();
      rememberClass({
        classId, teacherKey: str(k.teacherKey, 200), code: Core.cleanCode(k.code), name: str(k.name, 40), teacherName: str(k.teacherName, 30),
        mapKey: Core.MAP_KEYS.includes(k.mapKey) ? k.mapKey : 'classic',
      });
    } catch { toast('선생님 링크가 올바르지 않아요. 링크를 다시 복사해 주세요.', true); }
  })();

  const session = savedClasses().find((c) => c.classId === classId);

  // ---------- 백업 파일 불러오기 (정적 모드) ----------
  $('backup-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      let data;
      try { data = JSON.parse(await file.text()); } catch { data = null; }
      if (!data || data.kind !== 'blockquest-class') throw new Error('백업 파일이 아니에요. [백업 저장]으로 만든 파일을 골라 주세요.');
      if (session && !(await confirmDo('백업을 불러올까요?', '<p>같은 학급이 이 컴퓨터에 있으면 백업 파일의 내용으로 바뀌어요.</p>', '불러오기'))) return;
      const s = await window.BQShim.importTeacherData(data);
      rememberClass(s);
      allowLeave = true;
      location.href = `teacher.html?class=${encodeURIComponent(s.classId)}`;
      if (s.classId === classId) location.reload();
    } catch (err) { toast(err.message || '백업을 불러오지 못했어요.', true); }
  });
  let allowLeave = false;

  function gate(title, text, retry) {
    $('gate-title').textContent = title;
    $('gate-text').textContent = text;
    show('gate-retry', Boolean(retry));
    show('gate-import', Boolean(window.BQShim && window.BQShim.importTeacherData));
    show('t-gate', true);
    $('t-app').inert = true;
  }
  $('gate-import').addEventListener('click', () => $('backup-file').click());
  $('gate-retry').addEventListener('click', () => location.reload());
  if (!session) {
    gate('이 컴퓨터에는 학급 정보가 없어요', '학급을 만든 컴퓨터에서 [선생님 링크 복사]로 받은 링크를 열거나, 첫 화면에서 학급을 새로 만들어 주세요.');
    return;
  }

  // ---------- 상태 ----------
  // 맵(테마) 이름 — engine.js MAP_DEFS와 같은 키를 쓴다
  const MAP_LABELS = { classic: '초원 왕국', desert: '사막 대탐험', snow: '눈의 왕국', volcano: '화산 모험', sky: '하늘 섬', ocean: '바다 마을' };
  const STATUS = { live: '진행 중', draft: '준비', closed: '끝남' };
  let cls = null;            // GET /api/teacher/classes/:id 결과
  let conn = 'connecting';   // connecting | connected | reconnecting | offline
  let sock = null;
  let tab = 'dash';
  let live = null;           // 마지막 /live 결과
  let insight = null;        // {data, live}
  let ed = null;             // 편집 중: {quiz, base, draft:'ai'|'auto'|null, locked:이미 푼 학생 수}
  let step = 1;
  let startId = null;        // ③단계에 올린 퀴즈
  const quizById = (id) => (cls ? cls.quizzes.find((q) => q.id === id) : null) || null;
  const liveQuiz = () => (cls ? cls.quizzes.find((q) => q.status === 'live') : null) || null;

  async function api(path, opts = {}) {
    const headers = { 'x-teacher-key': session.teacherKey, ...(opts.headers || {}) };
    if (opts.json !== undefined) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
    let res;
    try { res = await fetch(`api/teacher/classes/${encodeURIComponent(classId)}${path}`, { method: opts.method || 'GET', headers, body: opts.body }); }
    catch { throw new Error('인터넷 연결을 확인해 주세요.'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || '요청이 잘 되지 않았어요. 다시 시도해 주세요.'), { status: res.status, data });
    return data;
  }

  // ---------- 탭 ----------
  document.querySelectorAll('.t-nav button').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  function switchTab(next) {
    tab = next;
    document.querySelectorAll('.t-nav button').forEach((b) => {
      const on = b.dataset.tab === next;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      show(`tab-${b.dataset.tab}`, on);
    });
    try { sessionStorage.setItem(`bq_teacher_tab_${classId}`, next); } catch { /* 무시 */ }
    window.scrollTo(0, 0);
    if (next === 'quiz') showStep(step);
    if (next === 'live') refreshLive().catch((e) => failInto('live-empty', e));
    if (next === 'insight') loadInsights().catch((e) => failInto('insight-notes', e));
  }
  const failInto = (id, err) => { $(id).innerHTML = `<div class="note-item">불러오지 못했어요: ${esc(err.message)}</div>`; };

  // ---------- 연결 상태 ----------
  const NET = {
    connecting: ['…', '연결 중'], reconnecting: ['…', '다시 연결 중'],
    connected: ['✓', '연결됨'], offline: ['✕', '끊김'],
  };
  let connTimer = null;
  function setConn(next) {
    const known = NET[next] ? next : 'offline';
    const was = conn;
    conn = known;
    clearTimeout(connTimer);
    // 오래 '연결 중'이면 막힌 것으로 보고 알려준다
    if (known === 'connecting' || known === 'reconnecting') connTimer = setTimeout(() => setConn('offline'), 15000);
    $('net-badge').dataset.state = known;
    $('net-badge').querySelector('.net-ico').textContent = NET[known][0];
    $('net-text').textContent = NET[known][1];
    show('net-banner', known === 'offline');
    show('btn-net-share', IS_STATIC && Boolean(shareable().length));
    $('net-banner-text').textContent = IS_STATIC
      ? '학교 인터넷에서 막혔을 수 있어요. 연결이 안 돼도 [퀴즈가 담긴 링크]를 보내면 학생이 풀 수 있어요.'
      : '인터넷이나 서버 연결을 확인해 주세요. 연결되면 자동으로 이어져요.';
    if (known === 'connected' && was !== 'connected') reloadClassSoon(); // 끊긴 동안 놓친 변화
    if (tab === 'quiz' && step === 3) renderStart();
  }
  function connect() {
    setConn('connecting');
    if (IS_STATIC) {
      if (sock) { try { sock.close(); } catch { /* 무시 */ } }
      try { sock = window.bqTeacherConnect ? window.bqTeacherConnect({ ...session }) : null; } catch { sock = null; }
      if (!sock) { setConn('offline'); return; }
      const mine = sock; // 다시 연결한 뒤 옛 연결이 보내는 알림은 무시한다
      sock.on('net:status', (d) => { if (sock === mine) setConn(d && d.status); });
    } else {
      if (sock) { sock.connect(); return; }
      if (typeof window.io !== 'function') { setConn('offline'); return; }
      sock = window.io();
      sock.on('connect_error', () => setConn('offline'));
    }
    const mine = sock;
    sock.on('connect', () => {
      if (sock !== mine) return;
      if (!IS_STATIC) sock.emit('join', { classId, role: 'teacher', teacherKey: session.teacherKey });
      setConn('connected');
    });
    sock.on('disconnect', () => { if (sock === mine) setConn('reconnecting'); });
    for (const ev of ['student:joined', 'student:presence', 'quiz:launched', 'quiz:closed']) sock.on(ev, () => { if (sock === mine) reloadClassSoon(); });
    sock.on('leaderboard:update', (data) => {
      if (sock !== mine || !cls || !data || !Array.isArray(data.rankings)) return;
      lbUpdatedAt = Date.now();
      cls.leaderboard = data;
      renderStudents(); renderProjectorInfo();
    });
    sock.on('progress:update', () => { if (sock === mine) refreshLiveSoon(); });
    if (sock.connected) setConn('connected');
  }
  onClick('btn-reconnect', () => connect());
  onClick('net-badge', async () => {
    if (conn === 'connected') { toast('학생 화면과 잘 연결되어 있어요.'); return; }
    connect();
  });

  // ---------- 저장 공간 (정적 모드) ----------
  // 가득 차면 새 결과가 이 창에만 남으므로, 비울 때까지 계속 알려 준다
  const showStorage = () => show('storage-banner', Boolean(window.bqStorageFull));
  window.addEventListener('bq-storage', () => show('storage-banner', true));
  window.addEventListener('bq-storage-ok', () => show('storage-banner', false));
  showStorage();
  onClick('btn-storage-backup', () => saveBackup());

  // ---------- 주소·QR ----------
  // 지금 페이지 기준으로 첫 화면 주소를 만든다 — 하위 경로(/mdbf2026/)에서도 정확
  function joinUrl() {
    const u = new URL('./', location.href);
    u.search = `?code=${encodeURIComponent(cls.code)}&map=${encodeURIComponent(cls.mapKey || 'classic')}`;
    u.hash = '';
    return u.href;
  }
  function setQrImg(img, text, scale) {
    const c = document.createElement('canvas');
    if (BQ.makeQR(c, text, { scale })) img.src = c.toDataURL();
  }
  onClick('btn-copy-url', () => copyText(joinUrl(), '접속 주소를 복사했어요.'));

  // ---------- 퀴즈가 담긴 링크 ----------
  const shareable = () => (cls ? cls.quizzes.filter((q) => !Core.needsReview(q) && Core.validateQuiz(q).ok) : []);
  async function copyShare(quiz) {
    const link = `${joinUrl()}#q=${await Core.encodeShare(quiz)}`;
    await copyText(link, `「${quiz.title}」 링크를 복사했어요. 학급 게시판이나 메신저로 보내 주세요.`);
  }
  async function pickShare() {
    const list = shareable();
    if (!list.length) { toast('먼저 퀴즈를 만들고 확인해 주세요.', true); return; }
    const now = liveQuiz();
    if (list.length === 1) { await copyShare(list[0]); return; }
    const id = await ask({
      title: '어떤 퀴즈를 보낼까요?', html: '<p>고른 퀴즈가 링크 안에 들어가요.</p>',
      buttons: [...list].sort((a, b) => (b === now) - (a === now)).slice(0, 8).map((q, i) => ({ label: q.title, value: q.id, cls: i ? '' : 'gold' })).concat({ label: '취소', value: '' }),
    });
    if (id) await copyShare(quizById(id));
  }
  onClick('btn-net-share', pickShare);

  // ---------- 우리 반 ----------
  let labels = new Map(); // 같은 별명을 쓰는 학생을 구분하는 이름 (학생 id → '민준 (2)')
  const nameOf = (s) => labels.get(s.id) || s.name;
  function goalHtml() {
    const g = Core.classGoal(cls.leaderboard.classCorrect);
    return `<div class="goal-text">우리 반이 함께 맞힌 문제 <b>${BQ.fmt(g.total)}개</b>${g.next === null ? ' · 모든 단계를 이뤘어요!' : ` · 다음 단계까지 <b>${BQ.fmt(g.next - g.total)}개</b>`}</div>
      <div class="goal-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${g.pct}" aria-label="우리 반 목표"><span style="width:${g.pct}%"></span></div>`;
  }
  function renderDash() {
    $('side-class-name').textContent = cls.name;
    $('dash-teacher').textContent = teacherLabel();
    $('dash-code').textContent = cls.code;
    $('dash-url').value = joinUrl();
    setQrImg($('dash-qr'), joinUrl(), 5);
    const map = MAP_LABELS[cls.mapKey] ? cls.mapKey : 'classic';
    $('dash-map-label').textContent = MAP_LABELS[map];
    if (document.activeElement !== $('map-select')) $('map-select').value = map;
    const on = Boolean(cls.settings && cls.settings.showRanking);
    $('toggle-ranking').setAttribute('aria-checked', String(on));
    $('toggle-ranking').querySelector('.switch-text').textContent = on ? '켜짐' : '꺼짐';
    show('backup-row', Boolean(window.BQShim && window.BQShim.exportTeacherData));
    if (IS_STATIC) {
      $('move-hint').textContent = '이 링크를 열면 그 컴퓨터에서도 이 학급을 열 수 있어요. 퀴즈와 결과는 [백업 저장]으로 따로 옮겨 주세요. 학생에게는 보내지 마세요.';
      $('forget-hint').textContent = '이 컴퓨터에 있는 퀴즈와 결과도 함께 사라져요. 먼저 백업을 저장해 주세요.';
    }
    renderNext(); renderStudents(); renderStrip();
  }
  // 지금 할 일 한 가지를 맨 위에 보여준다
  function renderNext() {
    const now = liveQuiz();
    const ready = shareable().filter((q) => q.status === 'draft')[0];
    show('next-card', !now);
    if (now) return;
    const [title, text, label] = !cls.quizzes.length
      ? ['첫 퀴즈를 만들어 볼까요?', '가진 문제를 붙여넣거나 직접 쓸 수 있어요.', '퀴즈 만들기']
      : ready ? [`「${ready.title}」 준비 끝!`, '학생이 들어오면 시작해 주세요.', '시작하러 가기']
        : ['퀴즈를 고르거나 새로 만들어 주세요', '끝난 퀴즈는 이어서 하거나 처음부터 다시 할 수 있어요.', '퀴즈 보러 가기'];
    $('next-card').innerHTML = `<div class="grow"><b>${esc(title)}</b><div>${esc(text)}</div></div><button type="button" class="btn grass">${esc(label)}</button>`;
    $('next-card').querySelector('button').addEventListener('click', () => {
      if (ready) { startId = ready.id; step = 3; }
      switchTab('quiz');
    });
  }
  function renderStudents() {
    const rows = [...cls.leaderboard.rankings];
    if ($('dash-sort').value === 'name') rows.sort(byName);
    const online = rows.filter((r) => r.online).length;
    $('dash-count').textContent = `${rows.length}명${rows.length ? ` · 접속 ${online}명` : ''}`;
    $('dash-goal').innerHTML = goalHtml();
    $('dash-students').innerHTML = rows.length ? rows.map((r) => `
      <div class="student-row" data-id="${esc(r.id)}">
        <img src="${BQ.avatarDataURL(r.avatar, 32)}" width="36" height="36" alt="" />
        <span class="nm">${esc(nameOf(r))} <span class="dot ${r.online ? 'on' : ''}"></span> <span class="t-hint">${r.online ? '접속 중' : '나감'}</span></span>
        <span class="st">정답 ${r.correct}/${r.answered} · 배움 ${BQ.fmt(r.points)}점</span>
        <span class="acts">
          <button type="button" class="btn small" data-act="rename" aria-label="${esc(nameOf(r))} 이름 바꾸기">이름 바꾸기</button>
          <button type="button" class="btn small" data-act="kick" aria-label="${esc(nameOf(r))} 내보내기">내보내기</button>
        </span>
      </div>`).join('') : '<div class="t-empty">아직 들어온 학생이 없어요. 코드나 QR을 보여 주세요.</div>';
    renderStrip();
  }
  $('dash-sort').addEventListener('change', renderStudents);
  $('dash-students').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const id = btn.closest('.student-row').dataset.id;
    const st = cls.leaderboard.rankings.find((r) => r.id === id);
    if (!st) return;
    try {
      if (btn.dataset.act === 'rename') {
        const r = await ask({ title: `「${nameOf(st)}」 이름 바꾸기`, input: { label: '새 별명', value: st.name, max: 16 }, buttons: [{ label: '바꾸기', value: 'ok', cls: 'gold' }, { label: '취소', value: '' }] });
        const name = r && r.value ? Core.cleanName(r.text) : '';
        if (!r || !r.value || name === st.name) return;
        if (!name) { toast('별명을 적어 주세요.', true); return; }
        await api(`/students/${encodeURIComponent(id)}`, { method: 'PUT', json: { name } });
        await loadClass();
        toast(`「${name}」${josa(name, '으로', '로')} 바꿨어요.`);
      } else {
        if (!(await confirmDo(`「${nameOf(st)}」 학생을 내보낼까요?`, '<p>이 학생의 점수와 풀이 기록이 학급에서 사라져요. 코드를 알면 새 기록으로 다시 들어올 수 있어요.</p>', '내보내기', 'danger'))) return;
        const shown = nameOf(st);
        await api(`/students/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadClass();
        toast(`「${shown}」 학생을 내보냈어요.`);
      }
    } catch (err) { toast(err.message, true); }
  });

  onClick('btn-change-map', async () => {
    const mapKey = $('map-select').value;
    if ((cls.mapKey || 'classic') === mapKey) { toast(`이미 「${MAP_LABELS[mapKey]}」 맵이에요.`); return; }
    if (!(await confirmDo(`맵을 「${MAP_LABELS[mapKey]}」${josa(MAP_LABELS[mapKey], '으로', '로')} 바꿀까요?`, '<p>학생들이 쌓은 블록은 사라지고, 접속한 학생 화면은 새 맵으로 다시 열려요. 점수와 풀이는 그대로예요.</p>', '맵 바꾸기'))) return;
    await api('/map', { method: 'PUT', json: { mapKey } });
    await loadClass();
    BQ.sound('levelup');
    toast(`「${MAP_LABELS[mapKey]}」 맵으로 바꿨어요. QR도 새 맵으로 바뀌었어요.`);
  });
  onClick('toggle-ranking', async () => {
    const next = !(cls.settings && cls.settings.showRanking);
    const { settings } = await api('/settings', { method: 'PUT', json: { showRanking: next } });
    cls.settings = settings || { showRanking: next };
    renderDash();
    toast(next ? '학생 화면에 순위가 보여요.' : '학생 화면에서 순위를 숨겼어요.');
  });
  onClick('btn-teacher-link', async () => {
    const s = { classId, teacherKey: session.teacherKey, code: cls.code, name: cls.name, teacherName: cls.teacherName || '', mapKey: cls.mapKey || 'classic' };
    await copyText(`${new URL('teacher.html', location.href).href}?class=${encodeURIComponent(classId)}#k=${encodeURIComponent(JSON.stringify(s))}`, '선생님 링크를 복사했어요. 학생에게는 보내지 마세요.');
  });
  async function saveBackup() {
    const data = await window.BQShim.exportTeacherData(classId);
    download(`블록퀘스트 백업 ${cls.name} ${dateTag()}.json`, JSON.stringify(data), 'application/json');
    toast('백업 파일을 저장했어요. 학생 별명과 결과가 들어 있으니 잘 보관해 주세요.');
  }
  onClick('btn-backup-save', saveBackup);
  onClick('btn-backup-load', () => $('backup-file').click());
  onClick('btn-forget', async () => {
    // 학급이 사라지면 학생 화면의 퀴즈를 끝낼 방법이 없다 (서버 학급은 그대로 남는다)
    if (IS_STATIC && liveQuiz()) throw new Error('진행 중인 퀴즈를 먼저 끝내 주세요.');
    const html = IS_STATIC
      ? '<p>이 컴퓨터에 있는 퀴즈와 결과가 모두 사라지고 되돌릴 수 없어요. 필요하면 먼저 [백업 저장]을 눌러 주세요.</p>'
      : '<p>학급과 결과는 서버에 남아 있어요. 다시 열려면 [선생님 링크]가 필요하니 먼저 복사해 두세요.</p>';
    if (!(await confirmDo('이 컴퓨터에서 학급을 지울까요?', html, '지우기', 'danger'))) return;
    if (window.BQShim && window.BQShim.removeTeacherData) await window.BQShim.removeTeacherData(classId);
    localStorage.setItem(CLASSES_KEY, JSON.stringify(savedClasses().filter((c) => c.classId !== classId)));
    try { sessionStorage.removeItem(EDIT_KEY); } catch { /* 무시 */ }
    allowLeave = true;
    location.href = './';
  });

  // ---------- 진행 중 띠 ----------
  function renderStrip() {
    const q = liveQuiz();
    show('live-strip', Boolean(q));
    if (!q) return;
    $('strip-title').textContent = `「${q.title}」`;
    const mine = live && live.quiz && live.quiz.id === q.id ? live.students : null;
    $('strip-count').textContent = mine ? `· 다 푼 학생 ${mine.filter((s) => s.completedAt).length}/${mine.length}명` : '';
    show('strip-view', tab !== 'live');
  }
  onClick('strip-view', () => { switchTab('live'); renderStrip(); });
  onClick('strip-projector', () => openProjector('join'));
  onClick('strip-end', () => endQuiz());

  // ---------- 퀴즈: 단계 ----------
  function showStep(n) {
    if (n === 2 && !ed) n = 1;
    if (n === 3 && !quizById(startId)) n = ed ? 2 : 1;
    step = n;
    for (const i of [1, 2, 3]) show(`step-${i}`, i === n);
    show('quiz-list-panel', n !== 2);
    document.querySelectorAll('.stepper button').forEach((b) => {
      const s = Number(b.dataset.step);
      if (s === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.disabled = (s === 2 && !ed) || (s === 3 && !ed && !quizById(startId));
    });
    if (n === 3) renderStart();
  }
  document.querySelectorAll('.stepper button').forEach((b) => onClick(b, async () => {
    const s = Number(b.dataset.step);
    if (s === 3 && ed) await goStart(); else showStep(s);
  }));

  // ---------- ① 문제 만들기 ----------
  let make = null;
  let pasted = null;
  function setMake(next) {
    make = next;
    document.querySelectorAll('.make-card').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.make === next)));
    show('make-ask', next === 'ask');
    show('make-paste', next === 'paste' || next === 'ask');
    show('make-auto', next === 'auto');
  }
  document.querySelectorAll('.make-card').forEach((c) => onClick(c, async () => {
    if (c.dataset.make !== 'write') { setMake(c.dataset.make); return; }
    if (!(await canReplaceEditor())) return;
    openEditor({ id: null, title: '', objectives: [''], questions: [blank('mcq')], status: 'draft', source: 'teacher' });
    $('edit-title').focus();
  }));
  (function setupMake() {
    if (!IS_STATIC) {
      // 서버에서는 자동 만들기가 가장 빠르므로 맨 앞에 둔다
      $('auto-card-sub').textContent = '파일·주소·글로 초안을 만들어요';
      $('make-cards').prepend(document.querySelector('.make-card[data-make="auto"]'));
      setMake('auto');
      return;
    }
    // 정적 사이트에는 파일을 읽어 줄 서버가 없다 — 되는 것만 보여준다
    $('auto-note').textContent = '이 사이트는 서버 없이 움직여서 PDF·PPT 파일과 인터넷 주소는 읽지 못해요. 그럴 때는 [AI에게 부탁하기]를 써 주세요. 여기서는 글이나 글 파일(txt, csv, md)로 간단한 초안을 만들어요.';
    document.querySelector('[data-mtab="url"]').remove();
    $('material-file').accept = '.txt,.csv,.md';
    $('material-file-label').textContent = '글 파일 (txt, csv, md)';
    document.querySelector('.material-tabs').prepend(document.querySelector('[data-mtab="text"]'));
    setMaterial('text');
  })();
  // 서버에 AI 키가 없으면 AI가 만든다고 말하지 않는다
  function renderAutoCard() {
    if (IS_STATIC) return;
    const what = 'PDF, 파워포인트(pptx), 한글(hwpx), 워드(docx), 엑셀, 글 파일이나 기사·유튜브 주소를 넣으면 학습목표와 문항 초안을 만들어요.';
    $('auto-card-title').textContent = cls.aiReady ? '🤖 AI 자동 만들기' : '⚙️ 자료에서 자동 만들기';
    $('auto-note').textContent = cls.aiReady ? what : `${what} 이 서버에는 AI 키가 없어서 간단한 규칙으로 초안을 만들어요.`;
  }
  function setMaterial(kind) {
    document.querySelectorAll('.material-tabs .btn').forEach((b) => { const on = b.dataset.mtab === kind; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    for (const m of ['file', 'url', 'text']) show(`mtab-${m}`, m === kind);
  }
  $('material-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-mtab]'); if (b) setMaterial(b.dataset.mtab); });

  const promptText = () => Core.aiPrompt({ count: $('ask-count').value, grade: $('ask-grade').value, topic: $('ask-topic').value.trim() });
  const refreshPrompt = () => { $('ask-preview').textContent = promptText(); };
  for (const id of ['ask-count', 'ask-grade', 'ask-topic']) $(id).addEventListener('input', refreshPrompt);
  refreshPrompt();
  const copyPrompt = () => copyText(promptText(), '요청문을 복사했어요. AI 대화창에 수업 자료와 함께 붙여넣어 주세요.');
  onClick('btn-copy-prompt', copyPrompt);

  function previewPaste() {
    const text = $('paste-text').value;
    pasted = text.trim() ? Core.parsePaste(text) : null;
    const n = pasted ? pasted.questions.length : 0;
    $('btn-paste-make').disabled = !n;
    $('btn-paste-make').textContent = n ? `${n}문항 확인하러 가기 →` : '확인하러 가기 →';
    if (!pasted) { $('paste-preview').innerHTML = ''; return; }
    if (!n) {
      // 한 문항도 못 읽었으면 줄마다 틀린 곳을 늘어놓지 않고, 할 일 하나만 알려 준다
      $('paste-preview').innerHTML = `<div class="found">아직 문항을 찾지 못했어요</div>
        <div class="errs"><p>AI에게 <b>[요청문 복사]</b>의 형식대로 다시 써 달라고 해 주세요.</p><button type="button" class="btn small grass">요청문 복사</button></div>`;
      onClick($('paste-preview').querySelector('button'), copyPrompt);
      return;
    }
    // 보기가 숫자일 때 몇 번 보기인지 헷갈리지 않게 번호와 내용을 함께 보여 준다
    const mark = (q) => {
      const a = q.answerIndex >= 0 ? q.choices[q.answerIndex] : '';
      return !a ? '<b>정답을 못 찾았어요</b>' : `정답: ${esc(q.choices.length === 2 ? a : `${q.answerIndex + 1}번 (${a})`)}`;
    };
    $('paste-preview').innerHTML = `
      <div class="found">문항 ${n}개${pasted.objectives.length ? ` · 학습목표 ${pasted.objectives.length}개` : ''}를 찾았어요</div>
      ${pasted.errors.length ? `<div class="errs"><b>살펴볼 곳 ${pasted.errors.length}군데</b><ul>${pasted.errors.slice(0, 8).map((e) => `<li>${esc(e)}</li>`).join('')}${pasted.errors.length > 8 ? `<li>그 밖에 ${pasted.errors.length - 8}군데 더 있어요.</li>` : ''}</ul></div>` : ''}
      <ol>${pasted.questions.map((q) => `<li>${esc(q.prompt)} <span class="t-hint">${mark(q)}</span></li>`).join('')}</ol>`;
  }
  let pasteTimer = null;
  $('paste-text').addEventListener('input', () => { clearTimeout(pasteTimer); pasteTimer = setTimeout(previewPaste, 200); });
  onClick('btn-paste-sample', () => {
    $('paste-text').value = '제목: 물의 상태 변화\n목표1: 물의 세 가지 상태를 말할 수 있다\n물이 얼면 무엇이 되나요? | 얼음 | 수증기 | 구름 | 바람 | 1 | 물이 얼면 얼음이 돼요. | 겨울을 떠올려요.\n물은 끓으면 수증기가 된다. | O | 끓으면 기체로 변해요.';
    previewPaste();
  });
  onClick('btn-paste-make', async () => {
    previewPaste();
    if (!pasted || !pasted.questions.length || !(await canReplaceEditor())) return;
    openEditor({
      id: null, title: pasted.title || '새 퀴즈', objectives: pasted.objectives.length ? pasted.objectives : [''],
      questions: pasted.questions, status: 'draft', source: make === 'ask' ? 'ai' : 'teacher',
    });
    const bad = Core.validateQuiz(payload()).errors; // 붙여넣은 글에 모르는 줄만 있었으면 고칠 문항은 없다
    if (bad.length) showProblems(bad);
  });

  // 메모장에서 저장한 옛 한글 파일(EUC-KR)도 읽는다
  async function readTextFile(file) {
    const buf = await file.arrayBuffer();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('euc-kr').decode(buf); }
  }
  async function sendMaterial() {
    const kind = document.querySelector('.material-tabs .btn.on').dataset.mtab;
    if (kind === 'file') {
      const file = $('material-file').files[0];
      if (!file) throw new Error('파일을 골라 주세요.');
      if (!IS_STATIC) { const fd = new FormData(); fd.append('file', file); return api('/material', { method: 'POST', body: fd }); }
      if (!/\.(txt|csv|md)$/i.test(file.name)) throw new Error('여기서는 txt, csv, md 파일만 읽을 수 있어요. 다른 파일은 [AI에게 부탁하기]를 써 주세요.');
      return api('/material', { method: 'POST', json: { text: await readTextFile(file), title: file.name.replace(/\.\w+$/, '') } });
    }
    if (kind === 'url') {
      const url = $('material-url').value.trim();
      if (!url) throw new Error('인터넷 주소를 넣어 주세요.');
      return api('/material', { method: 'POST', json: { url } });
    }
    const text = $('material-text').value.trim();
    if (!text) throw new Error('수업 내용을 붙여넣어 주세요.');
    return api('/material', { method: 'POST', json: { text } });
  }
  onClick('btn-generate', async (e, btn) => {
    if (!(await canReplaceEditor())) return;
    const status = $('gen-status');
    btn.disabled = true;
    try {
      status.innerHTML = '<span class="spinner" aria-hidden="true">⛏</span> 자료를 읽고 있어요…';
      const mat = await sendMaterial();
      $('material-preview').innerHTML = `<details><summary>읽은 내용 보기 — ${esc(mat.title)} (${BQ.fmt(mat.chars)}자)</summary><pre class="pre-box">${esc(mat.preview || '')}${mat.chars > (mat.preview || '').length ? '\n…(뒤는 줄였어요)' : ''}</pre></details>`;
      status.innerHTML = '<span class="spinner" aria-hidden="true">⛏</span> 문항 초안을 만들고 있어요. 1분쯤 걸릴 수 있어요…';
      const r = await api('/quizzes', { method: 'POST', json: { sourceText: mat.sourceText, sourceTitle: mat.title, sourceKind: mat.kind, numQuestions: Number($('num-questions').value) } });
      await loadClass();
      const made = r.made || r.quiz.questions.length;
      status.textContent = '';
      openEditor(r.quiz);
      const notes = [];
      if (r.fallbackReason && /[가-힣]/.test(r.fallbackReason)) notes.push(r.fallbackReason);
      else if (r.engine !== 'claude') notes.push('AI가 아니라 간단한 규칙으로 만든 초안이에요. 문항과 정답을 꼭 확인해 주세요.');
      if (r.requested && made < r.requested) notes.push(`자료에서 만들 수 있는 문항이 ${made}개뿐이었어요. 모자라면 직접 더해 주세요.`);
      ed.notes = notes;
      renderNotice();
      toast(`문항 ${made}개 초안을 만들었어요. 확인하고 고쳐 주세요.`);
    } catch (err) {
      status.innerHTML = `<div class="note-item">${esc(err.message)}</div>`;
    } finally { btn.disabled = false; }
  });

  // ---------- ② 편집기 ----------
  // 화면이 아니라 ed.quiz가 원본이다. 입력할 때마다 바로 ed.quiz에 적는다.
  const EDIT_KEY = `bq_edit_${classId}`;
  const blank = (type) => ({
    type, prompt: '', choices: type === 'ox' ? ['O', 'X'] : ['', '', '', ''], answerIndex: -1, explanation: '', hint: '', objectiveIndex: 0, difficulty: 'medium',
  });
  const isOX = (q) => q.choices.length === 2 && q.choices[0] === 'O' && q.choices[1] === 'X';
  // 보낼 내용: 빈 목표를 빼면서 문항의 목표 번호를 함께 당긴다
  function payload() {
    const map = []; const objectives = [];
    ed.quiz.objectives.forEach((o, i) => { const t = o.trim(); map[i] = t ? objectives.push(t) - 1 : 0; });
    return {
      title: ed.quiz.title.trim(), objectives, timeLimitSec: ed.quiz.timeLimitSec,
      questions: ed.quiz.questions.map(({ _ok, ...q }) => ({ ...q, objectiveIndex: map[q.objectiveIndex] || 0 })),
    };
  }
  const snapshot = () => JSON.stringify({ t: ed.quiz.title, o: ed.quiz.objectives, q: ed.quiz.questions.map(({ _ok, ...q }) => q) });
  const dirty = () => Boolean(ed && (!ed.quiz.id || snapshot() !== ed.base));
  // 아무것도 안 쓴 새 퀴즈는 지워도 아깝지 않다
  const worthKeeping = () => dirty() && (ed.quiz.title.trim() || ed.quiz.questions.some((q) => q.prompt || q.explanation || (!isOX(q) && q.choices.some(Boolean))));
  const unchecked = () => (ed && ed.draft ? ed.quiz.questions.filter((q) => !q._ok).length : 0);

  async function canReplaceEditor() {
    if (!worthKeeping()) return true;
    return Boolean(await confirmDo('저장하지 않은 내용이 있어요', `<p>「${esc(ed.quiz.title || '새 퀴즈')}」에서 고친 내용이 사라져요. 그래도 다른 퀴즈를 열까요?</p>`, '버리고 열기', 'danger'));
  }
  function openEditor(quiz) {
    const q = clone(quiz);
    q.objectives = q.objectives && q.objectives.length ? q.objectives : [''];
    const auto = q.source === 'auto' || q.engine === 'heuristic';
    ed = { quiz: q, base: '', draft: Core.needsReview(q) ? (auto ? 'auto' : 'ai') : null, locked: 0, notes: [] };
    ed.base = snapshot();
    if (tab !== 'quiz') switchTab('quiz');
    renderEditor();
    showStep(2);
    window.scrollTo(0, 0);
    checkLocked();
  }
  // 이미 푼 학생이 있으면 문항 수·순서를 잠근다 (답안이 다른 문항으로 밀리지 않게)
  async function checkLocked() {
    const mine = ed;
    if (!mine.quiz.id || !(mine.quiz.launchedAt || mine.quiz.status !== 'draft')) return;
    const d = await api(`/live?quizId=${encodeURIComponent(mine.quiz.id)}`).catch(() => null);
    if (ed !== mine || !d || !d.quiz) return;
    mine.locked = d.students.filter((s) => s.answers.some(Boolean) || (s.trying || []).some(Boolean)).length;
    if (mine.locked) renderEditor();
  }
  function renderEditor() {
    $('edit-title').value = ed.quiz.title;
    renderObjectives(); renderQuestions(); renderNotice(); renderEditState();
  }
  function renderNotice() {
    const left = unchecked();
    const parts = [];
    if (ed.locked) {
      parts.push(`<div class="edit-note"><b>이미 ${ed.locked}명이 푼 퀴즈예요.</b> 글, 힌트, 해설, 정답은 고칠 수 있고 정답을 바꾸면 자동으로 다시 채점해요(점수는 내려가지 않아요). 문항을 더하거나 빼기, 순서와 보기 개수 바꾸기는 할 수 없어요.
        <div class="mt8"><button type="button" class="btn small" id="btn-edit-copy">새 퀴즈로 복사해서 고치기</button></div></div>`);
    }
    if (ed.draft) {
      parts.push(`<div class="edit-note"><b>${ed.draft === 'ai' ? 'AI가 쓴' : '자동으로 만든'} 초안이에요.</b> 틀린 내용이 있을 수 있으니 문항마다 읽고 [확인했어요]를 눌러 주세요. <span class="nowrap">${left ? `남은 문항 ${left}개` : '모두 확인했어요 ✓'}</span>
        ${ed.notes.map((n) => `<div>${esc(n)}</div>`).join('')}
        ${left ? '<div class="mt8"><button type="button" class="btn small" id="btn-check-all">모두 확인했어요</button></div>' : ''}</div>`);
    }
    $('edit-notice').innerHTML = parts.join('');
    const all = $('btn-check-all');
    if (all) all.addEventListener('click', () => { ed.quiz.questions.forEach((q) => { q._ok = true; }); renderQuestions(); touched(); });
    const copy = $('btn-edit-copy');
    if (copy) onClick(copy, async () => { if (await canReplaceEditor()) copyQuiz(ed.quiz); });
  }
  function copyQuiz(quiz) {
    openEditor({ ...clone(quiz), id: null, title: `${quiz.title} (고친 판)`.slice(0, 80), status: 'draft', launchedAt: null });
    toast('복사했어요. 고친 뒤 저장해 주세요.');
  }
  function renderEditState() {
    const d = dirty();
    $('edit-state').textContent = d ? '● 아직 저장 안 됨' : ed.draft ? '● 확인 전 초안' : '✓ 저장됨';
    $('edit-qcount').textContent = `${ed.quiz.questions.length}개 / 최대 ${Core.MAX_QUESTIONS}개`;
  }
  let keepTimer = null;
  function touched() {
    renderEditState(); renderNotice();
    clearTimeout(keepTimer);
    keepTimer = setTimeout(keepDraft, 400);
  }
  // 저장하지 않은 글은 이 탭에 잠깐 보관한다
  function keepDraft() {
    clearTimeout(keepTimer);
    try {
      if (worthKeeping()) sessionStorage.setItem(EDIT_KEY, JSON.stringify({ quiz: ed.quiz, base: ed.base, draft: ed.draft }));
      else sessionStorage.removeItem(EDIT_KEY);
    } catch { /* 저장 공간이 없으면 나갈 때 경고만 한다 */ }
  }
  window.addEventListener('beforeunload', (e) => {
    if (allowLeave || !worthKeeping()) return;
    keepDraft();
    e.preventDefault(); e.returnValue = '';
  });
  function offerRestore() {
    let d = null;
    try { d = JSON.parse(sessionStorage.getItem(EDIT_KEY) || 'null'); } catch { /* 무시 */ }
    if (!d || !d.quiz || !Array.isArray(d.quiz.questions) || ed) return;
    if (d.quiz.id && !quizById(d.quiz.id)) { d.quiz.id = null; }
    show('restore-banner', true);
    $('restore-title').textContent = `「${d.quiz.title || '새 퀴즈'}」`;
    onClick('btn-restore', () => {
      show('restore-banner', false);
      openEditor(d.quiz);
      ed.base = d.base; ed.draft = d.draft;
      renderNotice(); renderQuestions(); renderEditState();
    });
    onClick('btn-restore-drop', () => { show('restore-banner', false); sessionStorage.removeItem(EDIT_KEY); });
  }

  $('edit-title').addEventListener('input', (e) => { ed.quiz.title = e.target.value; touched(); });
  function renderObjectives() {
    const many = ed.quiz.objectives.length > 1;
    $('edit-objectives').innerHTML = ed.quiz.objectives.map((o, i) => `
      <div class="obj-row"><b>${i + 1}</b><input class="input" data-o="${i}" maxlength="160" value="${esc(o)}" aria-label="학습목표 ${i + 1}" placeholder="예: 물의 세 가지 상태를 말할 수 있다" />
      ${many ? `<button type="button" class="btn small" data-del="${i}" aria-label="학습목표 ${i + 1} 빼기">빼기</button>` : ''}</div>`).join('');
    $('btn-add-objective').disabled = ed.quiz.objectives.length >= Core.MAX_OBJECTIVES;
  }
  $('edit-objectives').addEventListener('input', (e) => {
    ed.quiz.objectives[Number(e.target.dataset.o)] = e.target.value;
    // 문항마다 있는 목표 고르기 글도 함께 바꾼다
    document.querySelectorAll('#edit-questions select[data-f="objectiveIndex"]').forEach((s) => { s.innerHTML = objectiveOptions(Number(s.value)); });
    touched();
  });
  $('edit-objectives').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const oi = Number(b.dataset.del);
    const used = ed.quiz.questions.filter((q) => q.objectiveIndex === oi).length;
    if (used && !(await confirmDo(`${oi + 1}번 학습목표를 뺄까요?`, `<p>이 목표에 연결된 문항 ${used}개는 첫 번째 목표로 옮겨져요.</p>`, '빼기'))) return;
    ed.quiz.objectives.splice(oi, 1);
    for (const q of ed.quiz.questions) q.objectiveIndex = q.objectiveIndex === oi ? 0 : q.objectiveIndex > oi ? q.objectiveIndex - 1 : q.objectiveIndex;
    renderObjectives(); renderQuestions(); touched();
  });
  onClick('btn-add-objective', () => {
    if (ed.quiz.objectives.length >= Core.MAX_OBJECTIVES) return;
    ed.quiz.objectives.push('');
    renderObjectives(); renderQuestions(); touched();
    $('edit-objectives').lastElementChild.querySelector('input').focus();
  });

  const objectiveOptions = (sel) => ed.quiz.objectives.map((o, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${i + 1}. ${esc(o.trim() ? (o.length > 34 ? `${o.slice(0, 34)}…` : o) : '(목표를 적어 주세요)')}</option>`).join('');
  function questionHtml(q, i) {
    const n = i + 1;
    const ox = isOX(q);
    const lock = ed.locked ? 'disabled title="이미 푼 학생이 있어서 바꿀 수 없어요"' : '';
    const last = ed.quiz.questions.length - 1;
    const pick = (ci) => `<label class="pick"><input type="radio" name="ans-${i}" value="${ci}" data-f="answerIndex" ${ci === q.answerIndex ? 'checked' : ''} aria-label="${n}번 정답: ${ox ? q.choices[ci] : `보기 ${ci + 1}`}" />${ox
      ? `<span class="on">✓ 정답은 ${q.choices[ci]}</span><span class="off">${q.choices[ci]}</span>` : `<span class="on">✓ 정답</span><span class="off">${ci + 1}</span>`}</label>`;
    return `<article class="q-card" data-i="${i}" id="q-card-${i}" tabindex="-1" aria-label="${n}번 문항">
      <div class="q-head"><b>${n}번</b><span class="tag">${q.choices.length === 2 ? 'O/X' : `${q.choices.length}지선다`}</span>
        ${ed.draft && !q._ok ? `<span class="tag check">! ${ed.draft === 'ai' ? 'AI' : '자동'} 초안: 확인 필요</span><button type="button" class="btn small" data-act="ok">확인했어요</button>` : ''}
        <span class="q-tools">
          <button type="button" class="btn small" data-act="up" aria-label="${n}번 위로" ${i === 0 ? 'disabled' : ''} ${lock}>↑</button>
          <button type="button" class="btn small" data-act="down" aria-label="${n}번 아래로" ${i === last ? 'disabled' : ''} ${lock}>↓</button>
          <button type="button" class="btn small" data-act="copy" aria-label="${n}번 복사" ${lock}>복사</button>
          <button type="button" class="btn small" data-act="del" aria-label="${n}번 지우기" ${lock}>지우기</button>
        </span></div>
      <p class="q-err hidden" id="q-err-${i}"></p>
      <label class="f">문제<textarea class="input" rows="2" data-f="prompt" maxlength="400" aria-describedby="q-err-${i}">${esc(q.prompt)}</textarea></label>
      <fieldset class="q-choices"><legend>${ox ? '정답을 눌러 주세요' : '보기 — 정답 번호를 눌러 주세요'}</legend>
        <div class="choice-rows">${q.choices.map((c, ci) => `<div class="row-choice ${ox ? 'ox' : ''}">${pick(ci)}${ox ? '' : `<input type="text" class="input" data-f="choice" data-c="${ci}" maxlength="120" value="${esc(c)}" aria-label="${n}번 보기 ${ci + 1}" />`}</div>`).join('')}</div>
      </fieldset>
      <div class="q-grid">
        ${q.choices.length > 2 ? `<label class="f">힌트 <span class="t-hint">(처음 틀렸을 때 보여요)</span><input type="text" class="input" data-f="hint" maxlength="200" value="${esc(q.hint || '')}" placeholder="비우면 오답 하나를 지워 줘요" /></label>` : ''}
        <label class="f">해설 <span class="t-hint">(답한 뒤에 보여요)</span><input type="text" class="input" data-f="explanation" maxlength="600" value="${esc(q.explanation || '')}" /></label>
        <label class="f">학습목표<select class="input" data-f="objectiveIndex">${objectiveOptions(q.objectiveIndex || 0)}</select></label>
        <label class="f">난이도<select class="input" data-f="difficulty">${[['easy', '쉬움'], ['medium', '보통'], ['hard', '어려움']].map(([k, l]) => `<option value="${k}" ${k === (q.difficulty || 'medium') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div></article>`;
  }
  function renderQuestions() {
    $('edit-questions').innerHTML = ed.quiz.questions.length ? ed.quiz.questions.map(questionHtml).join('') : '<div class="t-empty">아직 문항이 없어요. 아래 버튼으로 더해 주세요.</div>';
    const full = ed.locked || ed.quiz.questions.length >= Core.MAX_QUESTIONS;
    document.querySelectorAll('#add-row button').forEach((b) => { b.disabled = Boolean(full); });
    renderEditState();
  }
  const cardOf = (i) => $(`q-card-${i}`);
  function focusCard(i) {
    const c = cardOf(i);
    if (!c) return;
    c.scrollIntoView({ block: 'start' });
    c.focus({ preventScroll: true });
  }
  $('edit-questions').addEventListener('input', (e) => {
    const card = e.target.closest('.q-card'); const f = e.target.dataset.f;
    if (!card || !f) return;
    const q = ed.quiz.questions[Number(card.dataset.i)];
    if (f === 'choice') q.choices[Number(e.target.dataset.c)] = e.target.value;
    else if (f === 'answerIndex' || f === 'objectiveIndex') q[f] = Number(e.target.value);
    else q[f] = e.target.value;
    card.classList.remove('bad'); // 고치기 시작하면 표시를 지운다
    card.querySelector('.q-err').classList.add('hidden');
    touched();
  });
  $('edit-questions').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const i = Number(b.closest('.q-card').dataset.i);
    const list = ed.quiz.questions; const act = b.dataset.act;
    let to = i;
    if (act === 'ok') { list[i]._ok = true; const next = list.findIndex((q, k) => k > i && !q._ok); to = next < 0 ? i : next; }
    else if (ed.locked) return;
    else if (act === 'up' && i > 0) { to = i - 1; [list[i], list[to]] = [list[to], list[i]]; }
    else if (act === 'down' && i < list.length - 1) { to = i + 1; [list[i], list[to]] = [list[to], list[i]]; }
    else if (act === 'copy') {
      if (list.length >= Core.MAX_QUESTIONS) { toast(`문항은 ${Core.MAX_QUESTIONS}개까지 만들 수 있어요.`, true); return; }
      list.splice(i + 1, 0, clone(list[i])); to = i + 1;
    } else if (act === 'del') {
      const q = list[i];
      if ((q.prompt || q.explanation) && !(await confirmDo(`${i + 1}번 문항을 지울까요?`, `<p>${esc(q.prompt)}</p>`, '지우기', 'danger'))) return;
      list.splice(list.indexOf(q), 1); to = Math.min(i, list.length - 1);
    } else return;
    renderQuestions(); touched(); focusCard(to);
  });
  document.querySelectorAll('#add-row button').forEach((b) => onClick(b, () => {
    if (ed.locked || ed.quiz.questions.length >= Core.MAX_QUESTIONS) return;
    ed.quiz.questions.push({ ...blank(b.dataset.add), _ok: true, objectiveIndex: ed.quiz.objectives.length > 1 && ed.quiz.questions.length ? ed.quiz.questions.at(-1).objectiveIndex : 0 });
    renderQuestions(); touched();
    const i = ed.quiz.questions.length - 1;
    focusCard(i); cardOf(i).querySelector('textarea').focus();
  }));

  // 문제점 표시: 해당 문항에 테두리와 설명, 첫 번째 문항으로 이동
  function showProblems(errors) {
    document.querySelectorAll('.q-card').forEach((c) => { c.classList.remove('bad'); c.querySelector('.q-err').classList.add('hidden'); });
    for (const er of errors) {
      const c = cardOf(er.index);
      if (!c) continue;
      c.classList.add('bad');
      const p = c.querySelector('.q-err');
      p.textContent = `! ${er.message}`; p.classList.remove('hidden');
    }
    const first = errors.find((er) => cardOf(er.index));
    if (first) {
      focusCard(first.index);
      const c = cardOf(first.index); const q = ed.quiz.questions[first.index];
      const field = !q.prompt.trim() ? c.querySelector('textarea') : [...c.querySelectorAll('[data-f="choice"]')].find((el) => !el.value.trim()) || c.querySelector('input[type="radio"]');
      if (field) field.focus({ preventScroll: true });
    }
    toast(errors.length === 1 ? errors[0].message : `고칠 곳이 ${errors.length}군데 있어요. ${errors[0].message}`, true);
  }
  // 저장. 문제가 있거나 취소하면 null
  async function saveQuiz() {
    const mine = ed;
    const data = payload();
    const v = Core.validateQuiz(data);
    if (!v.ok) { showProblems(v.errors); return null; }
    const left = unchecked();
    if (left && !(await confirmDo('아직 확인하지 않은 문항이 있어요', `<p>${left}개 문항에 [확인했어요]를 누르지 않았어요. 모두 읽어 보셨나요?</p>`, '네, 모두 확인했어요'))) {
      focusCard(ed.quiz.questions.findIndex((q) => !q._ok));
      return null;
    }
    const keyChanged = mine.quiz.id ? (JSON.parse(mine.base || '{"q":[]}').q || []).filter((q, i) => data.questions[i] && q.answerIndex !== data.questions[i].answerIndex).length : 0;
    let res;
    try {
      res = mine.quiz.id
        ? await api(`/quizzes/${encodeURIComponent(mine.quiz.id)}`, { method: 'PUT', json: data })
        : await api('/quizzes', { method: 'POST', json: { quiz: data } });
    } catch (err) {
      if (err.data && Array.isArray(err.data.errors) && err.data.errors.length) { showProblems(err.data.errors); return null; }
      if (err.status === 409) { await checkLocked(); }
      throw err;
    }
    const q = clone(res.quiz);
    ed = { quiz: q, base: '', draft: null, locked: mine.locked, notes: [] };
    ed.base = snapshot();
    startId = q.id;
    try { sessionStorage.removeItem(EDIT_KEY); } catch { /* 무시 */ }
    await loadClass();
    renderEditor();
    toast(res.regraded ? `저장했어요. ${keyChanged > 1 ? `답안 ${res.regraded}개를` : `${res.regraded}명을`} 다시 채점했어요.` : '저장했어요.');
    return q;
  }
  onClick('btn-save-quiz', saveQuiz);
  async function goStart() {
    if (dirty() || (ed && ed.draft)) { if (!(await saveQuiz())) return; }
    startId = ed.quiz.id;
    showStep(3);
    window.scrollTo(0, 0);
  }
  onClick('btn-to-start', goStart);

  // ---------- ③ 시작하기 ----------
  function renderStart() {
    const q = quizById(startId);
    if (!q) return;
    const online = cls.leaderboard.rankings.filter((r) => r.online).length;
    const v = Core.validateQuiz(q);
    const review = Core.needsReview(q);
    const ready = v.ok && !review;
    const other = liveQuiz();
    const li = (ok, text) => `<li class="${ok ? 'ok' : 'no'}">${text}</li>`;
    const buttons = q.status === 'live'
      ? '<button type="button" class="btn" data-go="live">현황 보기</button><button type="button" class="btn gold" data-go="projector">📽 크게 띄우기</button><button type="button" class="btn danger" data-go="end">퀴즈 끝내기</button>'
      : !ready ? '<button type="button" class="btn gold" data-go="edit">확인하고 고치기</button>'
        : q.launchedAt
          ? '<button type="button" class="btn grass" data-go="resume">이어서 하기</button><button type="button" class="btn gold" data-go="fresh">처음부터 다시</button>'
          : '<button type="button" class="btn grass big" data-go="start">🚀 학생들에게 시작하기</button>';
    $('step-3').innerHTML = `<div class="start-card">
      <h2>${q.status === 'live' ? '지금 진행 중이에요' : '시작할 준비가 됐나요?'}</h2>
      <h3>${esc(q.title)}</h3>
      <ul class="start-list">
        ${li(v.ok, v.ok ? `문항 ${q.questions.length}개` : esc(v.errors[0].message))}
        ${li(!review, review ? '초안이에요. 먼저 문항을 확인하고 저장해 주세요.' : '선생님이 확인한 퀴즈예요')}
        ${li(conn === 'connected', conn === 'connected' ? '학생 화면과 연결돼 있어요' : conn === 'offline' ? '학생 화면과 연결이 끊겼어요' : '학생 화면에 연결하고 있어요…')}
        ${li(online > 0, online ? `학생 ${online}명이 들어와 있어요` : '아직 들어온 학생이 없어요. 시작한 뒤에 들어와도 풀 수 있어요.')}
        ${other && other.id !== q.id ? li(false, `지금 진행 중인 「${esc(other.title)}」${josa(other.title, '은', '는')} 새 퀴즈를 시작하면 끝나요`) : ''}
      </ul>
      ${q.launchedAt && q.status !== 'live' && ready ? '<p>전에 한 번 했던 퀴즈예요. <b>이어서 하기</b>는 풀던 답을 그대로 두고, <b>처음부터 다시</b>는 새 회차로 모두 처음부터 풀어요(전 기록도 남아요).</p>' : ''}
      <div class="form-row">${buttons}</div>
      ${IS_STATIC && ready ? `<div class="set-row mt16"><div class="grow"><div class="t-label">퀴즈가 담긴 링크</div><div class="t-hint">실시간 연결이 막힌 곳이나 집에서도 풀 수 있어요. 연결이 안 된 학생의 결과는 이 화면에 보이지 않아요.</div></div><button type="button" class="btn small" data-go="share">퀴즈가 담긴 링크 복사</button></div>` : ''}
    </div>`;
    $('step-3').querySelectorAll('[data-go]').forEach((b) => onClick(b, async () => {
      const go = b.dataset.go;
      if (go === 'live') switchTab('live');
      else if (go === 'projector') openProjector('join');
      else if (go === 'end') await endQuiz(q.id);
      else if (go === 'edit') { if (await canReplaceEditor()) openEditor(q); }
      else if (go === 'share') await copyShare(quizById(q.id));
      else await startQuiz(q.id, go === 'fresh' ? 'fresh' : 'resume');
    }));
  }

  async function startQuiz(id, how) {
    let q = quizById(id);
    if (!q) return;
    if (q.status === 'live') { switchTab('live'); return; }
    // 고치던 퀴즈를 저장하지 않고 시작하면 학생은 고치기 전 문제를 푼다
    if (ed && ed.quiz.id === id && dirty()) {
      const r = await ask({
        title: '고친 내용이 아직 저장되지 않았어요', html: '<p>저장하지 않고 시작하면 학생은 고치기 전 문제를 풀어요.</p>',
        buttons: [{ label: '저장하고 시작', value: 'save', cls: 'gold' }, { label: '저장 안 하고 시작', value: 'skip' }, { label: '취소', value: '' }],
      });
      if (!r) return;
      // 고칠 곳이 있으면 그 문항이 보여야 하므로 편집 화면을 먼저 연다
      if (r === 'save') { showStep(2); if (!(await saveQuiz())) return; }
      q = quizById(id);
      if (!q) return;
    }
    if (Core.needsReview(q) || !Core.validateQuiz(q).ok) {
      if (!(await canReplaceEditor())) return;
      openEditor(q);
      const v = Core.validateQuiz(q);
      if (v.ok) toast('시작하기 전에 문항을 확인하고 저장해 주세요.'); else showProblems(v.errors);
      return;
    }
    // 연결이 안 됐는데 시작했다고 말하지 않는다
    if (conn !== 'connected') {
      const r = await ask({
        title: '아직 학생 화면과 연결되지 않았어요',
        html: `<p>지금 시작하면 학생 화면에 퀴즈가 나타나지 않아요.${IS_STATIC ? ' 학교 인터넷에서 막혔을 수 있어요. 연결 없이 풀게 하려면 퀴즈가 담긴 링크를 보내 주세요.' : ' 인터넷이나 서버를 확인해 주세요.'}</p>`,
        buttons: [{ label: '다시 연결', value: 'retry', cls: 'gold' }, ...(IS_STATIC ? [{ label: '퀴즈가 담긴 링크 복사', value: 'share' }] : []), { label: '닫기', value: '' }],
      });
      if (r === 'retry') connect();
      if (r === 'share') await copyShare(q);
      return;
    }
    if (!how && q.launchedAt) {
      how = await ask({
        title: '전에 했던 퀴즈예요',
        html: '<p><b>이어서 하기</b>: 풀던 답을 그대로 두고 다시 열어요.<br><b>처음부터 다시</b>: 새 회차로 모두 처음부터 풀어요. 전 기록도 남아요.</p>',
        buttons: [{ label: '이어서 하기', value: 'resume', cls: 'grass' }, { label: '처음부터 다시', value: 'fresh', cls: 'gold' }, { label: '취소', value: '' }],
      });
      if (!how) return;
    }
    const other = liveQuiz();
    if (other && !(await confirmDo('진행 중인 퀴즈가 있어요', `<p>「${esc(other.title)}」${josa(other.title, '을', '를')} 끝내고 「${esc(q.title)}」${josa(q.title, '을', '를')} 시작할까요?</p>`, '끝내고 시작'))) return;
    let res;
    try { res = await api(`/quizzes/${encodeURIComponent(id)}/launch`, { method: 'POST', json: how === 'fresh' ? { fresh: true } : {} }); }
    catch (err) {
      if (err.data && (err.data.needsReview || err.data.errors)) { openEditor(q); if (err.data.errors && err.data.errors.length) showProblems(err.data.errors); }
      throw err;
    }
    await loadClass();
    startId = res.quiz.id;
    const online = cls.leaderboard.rankings.filter((r) => r.online).length;
    BQ.sound('start');
    toast(`「${res.quiz.title}」${josa(res.quiz.title, '을', '를')} 시작했어요. ${online ? `지금 ${online}명이 들어와 있어요.` : '학생이 들어오면 바로 보여요.'}`);
    switchTab('live');
  }

  async function endQuiz(id) {
    const q = id ? quizById(id) : liveQuiz();
    if (!q) return false;
    const d = await api(`/live?quizId=${encodeURIComponent(q.id)}`).catch(() => null);
    const left = d && d.quiz ? d.students.filter((s) => s.online && !s.completedAt).length : 0;
    if (!(await confirmDo('퀴즈를 끝낼까요?', `<p>${left ? `아직 푸는 학생이 <b>${left}명</b> 있어요. ` : ''}끝내면 학생은 새로 답할 수 없고, 틀린 문제를 복습할 수 있어요.</p>`, '퀴즈 끝내기', 'danger'))) return false;
    await api(`/quizzes/${encodeURIComponent(q.id)}/close`, { method: 'POST' });
    await loadClass();
    toast(conn === 'connected' ? '퀴즈를 끝냈어요.' : '퀴즈를 끝냈어요. 연결이 끊겨 있어서 학생 화면에는 다시 연결된 뒤에 보여요.');
    if (pjMode) await openReview(q.id);
    else { insight = null; $('insight-quiz-select').value = ''; switchTab('insight'); loadInsights(q.id).catch(() => {}); }
    return true;
  }

  // ---------- 만든 퀴즈 ----------
  function renderQuizList() {
    const list = [...cls.quizzes].sort((a, b) => (b.status === 'live') - (a.status === 'live') || (b.createdAt || 0) - (a.createdAt || 0));
    $('quiz-list').innerHTML = list.length ? list.map((q) => {
      const review = Core.needsReview(q);
      return `<div class="quiz-item" data-id="${esc(q.id)}">
        <span class="tag ${q.status}">${STATUS[q.status] || '준비'}</span>
        <span class="ttl"><b>${esc(q.title)}</b> <span class="t-hint">${q.questions.length}문항</span> ${review ? '<span class="tag check">! 확인 필요</span>' : ''}</span>
        ${q.status === 'live' ? '<button type="button" class="btn small danger" data-act="end">끝내기</button>'
        : `<button type="button" class="btn small grass" data-act="start">${review ? '확인하기' : '시작'}</button>`}
        <button type="button" class="btn small" data-act="edit">고치기</button>
        ${q.launchedAt ? '<button type="button" class="btn small" data-act="result">결과</button>' : ''}
        <button type="button" class="btn small" data-act="copy">복사</button>
        <button type="button" class="btn small" data-act="del" aria-label="${esc(q.title)} 지우기">지우기</button>
      </div>`;
    }).join('') : '<div class="t-empty">아직 만든 퀴즈가 없어요.</div>';
  }
  $('quiz-list').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b || b.dataset.busy) return;
    const id = b.closest('.quiz-item').dataset.id;
    const q = quizById(id);
    if (!q) return;
    b.dataset.busy = '1';
    try {
      if (b.dataset.act === 'start') await startQuiz(id);
      else if (b.dataset.act === 'end') await endQuiz(id);
      else if (b.dataset.act === 'edit') { if (await canReplaceEditor()) openEditor(q); }
      else if (b.dataset.act === 'copy') { if (await canReplaceEditor()) copyQuiz(q); }
      else if (b.dataset.act === 'result') { switchTab('insight'); await loadInsights(id); }
      else if (await confirmDo(`「${q.title}」${josa(q.title, '을', '를')} 지울까요?`, `<p>${q.launchedAt ? '학생들의 풀이 기록도 함께 사라지고 ' : ''}되돌릴 수 없어요. 학생이 받은 포인트는 그대로예요.</p>`, '지우기', 'danger')) {
        await api(`/quizzes/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (ed && ed.quiz.id === id) { ed = null; keepDraft(); }
        if (startId === id) startId = null;
        await loadClass();
        showStep(step);
        toast('퀴즈를 지웠어요.');
      }
    } catch (err) { toast(err.message, true); }
    delete b.dataset.busy;
  });

  // ---------- 실시간 ----------
  const progressAt = new Map(); // 학생별 마지막으로 풀이가 늘어난 때 (멈춘 학생 찾기)
  let liveSeq = 0;
  async function refreshLive() {
    const seq = ++liveSeq;
    const data = await api('/live');
    if (seq !== liveSeq) return; // 더 새로운 요청이 있다
    live = data;
    if (data.quiz) {
      for (const s of data.students) {
        const mark = `${data.quiz.id}:${s.answers.map((a) => (a ? 1 : 0)).join('')}:${(s.trying || []).map(Number).join('')}`;
        const p = progressAt.get(s.id);
        if (!p || p.mark !== mark) progressAt.set(s.id, { mark, at: Date.now() });
      }
    }
    renderStrip();
    if (tab === 'live') renderLive();
    if (pjMode === 'join') renderProjectorInfo();
  }
  const byName = (a, b) => String(nameOf(a)).localeCompare(String(nameOf(b)), 'ko');
  const nums = (list) => (list.length > 4 ? `${list.slice(0, 4).join(', ')}번 등 ${list.length}문항` : `${list.join(', ')}번`);
  const hasStarted = (s) => s.answers.some(Boolean) || (s.trying || []).some(Boolean);
  // 지금 살펴볼 학생: 세 가지 이유 중 하나라도 있으면 보여준다
  function stuckReasons(s) {
    if (!s.online) return [];
    const wrong = s.answers.flatMap((a, i) => (a && !a.correct && !a.repaired ? [i + 1] : []));
    if (s.completedAt) return wrong.length >= 2 ? [`다 풀었어요. ${wrong.length}문항은 복습이 필요해요`] : [];
    const out = [];
    const idle = Math.floor((Date.now() - (progressAt.get(s.id) || { at: Date.now() }).at) / 60000);
    const trying = (s.trying || []).flatMap((t, i) => (t ? [i + 1] : []));
    if (wrong.length >= 2) out.push(`${nums(wrong)} 틀림`);
    if (trying.length) out.push(`${nums(trying)} 힌트 보고 다시 푸는 중`);
    if (idle >= 2) out.push(hasStarted(s) ? `${idle}분째 새로 푼 문제가 없어요` : `${idle}분째 아직 시작 전이에요`);
    return trying.length && out.length === 1 ? [] : out; // 다시 푸는 중이기만 하면 기다려 준다
  }
  function renderLive() {
    const d = live; const has = Boolean(d && d.quiz);
    const isLive = has && d.quiz.status === 'live';
    show('live-badge', isLive);
    show('live-stuck-panel', isLive); show('live-matrix-panel', has);
    $('live-title').textContent = isLive || !has ? '지금 풀이 현황' : '끝난 퀴즈 현황';
    if (!has) {
      $('live-stats').innerHTML = '';
      $('live-empty').innerHTML = '<p>진행 중인 퀴즈가 없어요.</p><button type="button" class="btn grass">퀴즈 시작하러 가기</button>';
      $('live-empty').querySelector('button').addEventListener('click', () => switchTab('quiz'));
      return;
    }
    $('live-empty').innerHTML = '';
    const students = [...d.students].sort(byName);
    const cells = students.flatMap((s) => s.answers.filter(Boolean));
    const T = BQCharts.statTile;
    $('live-stats').innerHTML = T({ label: '퀴즈', value: d.quiz.title, sub: `${d.quiz.questionCount}문항` })
      + T({ label: '풀기 시작한 학생', value: `${students.filter(hasStarted).length}/${students.length}명` })
      + T({ label: '다 푼 학생', value: `${students.filter((s) => s.completedAt).length}명` })
      + T({ label: '첫 시도 정답률', value: cells.length ? BQCharts.pct(cells.filter((a) => a.firstCorrect).length / cells.length) : '-', sub: `답 ${cells.length}개` });
    const stuck = students.map((s) => ({ s, why: stuckReasons(s) })).filter((x) => x.why.length);
    $('live-stuck').innerHTML = stuck.length
      ? stuck.map(({ s, why }) => `<div class="help-row"><b>${esc(nameOf(s))}</b><span>${esc(why.join(' · '))}</span></div>`).join('')
      : `<div class="t-empty">${students.length ? '지금은 막혀 있는 학생이 없어요.' : '아직 들어온 학생이 없어요.'}</div>`;
    const el = $('live-matrix'); const sc = el.querySelector('.table-scroll'); const left = sc ? sc.scrollLeft : 0;
    drawMatrix(el, d, students, (i) => questionDialog(d.quiz.id, i));
    const sc2 = el.querySelector('.table-scroll'); if (sc2) sc2.scrollLeft = left;
  }
  function drawMatrix(el, d, students, onCol) {
    const n = d.quiz.questionCount;
    BQCharts.matrix(el, {
      rows: students.map((s) => ({ label: nameOf(s), online: s.online, score: BQ.fmt(s.score), cells: Array.from({ length: n }, (_, i) => BQCharts.cellState(s.answers[i], s.trying && s.trying[i])) })),
      cols: Array.from({ length: n }, (_, i) => i + 1),
      foot: Array.from({ length: n }, (_, i) => { const a = students.map((s) => s.answers[i]).filter(Boolean); return a.length ? BQCharts.pct(a.filter((x) => x.firstCorrect).length / a.length) : '-'; }),
      onCol,
    });
  }
  async function questionDialog(quizId, i) {
    try {
      const d = await api(`/insights?quizId=${encodeURIComponent(quizId)}`);
      if (d.quiz && d.perQuestion[i]) await ask({ title: `${i + 1}번 문제`, html: BQCharts.choices(d.perQuestion[i]), wide: true, buttons: [{ label: '닫기', value: 'ok' }] });
    } catch (err) { toast(err.message, true); }
  }
  let liveTimer = null;
  function refreshLiveSoon() {
    if (liveTimer) return;
    liveTimer = setTimeout(() => { liveTimer = null; refreshLive().catch(() => {}); }, 600);
  }
  // 알림을 놓쳐도 화면이 멈추지 않게 가끔 다시 읽는다
  setInterval(() => { if (cls && !document.hidden && liveQuiz() && (tab === 'live' || pjMode === 'join')) refreshLive().catch(() => {}); }, 15000);

  // ---------- 결과 ----------
  async function loadInsights(quizId) {
    const want = quizId || (insight && insight.data.quiz && quizById(insight.data.quiz.id) ? insight.data.quiz.id : '');
    const data = await api(`/insights${want ? `?quizId=${encodeURIComponent(want)}` : ''}`);
    const sel = $('insight-quiz-select');
    const has = Boolean(data.quiz);
    show('insight-detail', has); show('insight-actions', has);
    if (!has) {
      insight = null;
      sel.innerHTML = '<option value="">퀴즈 없음</option>';
      $('insight-stats').innerHTML = '';
      $('insight-notes').innerHTML = '<div class="t-empty">아직 볼 결과가 없어요. 퀴즈를 시작하면 여기에 정리돼요.</div>';
      $('print-report').innerHTML = '';
      return;
    }
    const detail = await api(`/live?quizId=${encodeURIComponent(data.quiz.id)}`).catch(() => null);
    insight = { data, live: detail && detail.quiz ? detail : null };
    sel.innerHTML = data.quizzes.map((q) => `<option value="${esc(q.id)}" ${q.id === data.quiz.id ? 'selected' : ''}>${esc(q.title)} (${STATUS[q.status] || '준비'})</option>`).join('');
    renderInsights();
  }
  $('insight-quiz-select').addEventListener('change', (e) => { if (e.target.value) loadInsights(e.target.value).catch((err) => toast(err.message, true)); });

  // 이해도가 낮거나 특정 목표를 어려워하는 학생
  function helpList() {
    const { data, live: d } = insight;
    const byId = Object.fromEntries((d ? d.students : []).map((s) => [s.id, s]));
    return data.perStudent.map((s) => {
      const weak = s.objectives.flatMap((o, i) => (BQCharts.level(o) === 'low' ? [i + 1] : []));
      const wrong = ((byId[s.id] || {}).answers || []).flatMap((a, i) => (a && !a.correct && !a.repaired ? [i + 1] : []));
      return { s, weak, wrong };
    }).filter(({ s, weak }) => s.mastery === 'low' || weak.length).sort((a, b) => a.s.understanding - b.s.understanding);
  }
  const weakQuestions = () => insight.data.perQuestion.filter((q) => q.answered > 0 && BQCharts.low(q.correctRate));
  function renderInsights() {
    const { data, live: d } = insight; const p = data.participation; const T = BQCharts.statTile;
    $('insight-stats').innerHTML = T({ label: '참여한 학생', value: `${p.participated}/${p.joined}명`, sub: `다 푼 학생 ${p.completed}명` })
      + T({ label: '첫 시도 정답률', value: data.avgAccuracy == null ? '-' : BQCharts.pct(data.avgAccuracy), sub: `답 ${data.totalAnswered}개` })
      + T({ label: '복습으로 고친 문제', value: `${data.totalRepaired}개` })
      + T({ label: '도움이 필요한 학생', value: `${helpList().length}명` });
    $('insight-notes').innerHTML = data.totalAnswered ? data.notes.map((n) => `<div class="note-item">${esc(n)}</div>`).join('') : '<div class="t-empty">아직 이 퀴즈를 푼 학생이 없어요.</div>';
    const help = helpList();
    $('insight-help').innerHTML = help.length ? help.map(({ s, weak, wrong }) => `<div class="help-row"><b>${esc(nameOf(s))}</b><span>이해도 ${BQCharts.pct(s.understanding)}</span>${weak.length ? `<span>어려운 목표 ${weak.join(', ')}</span>` : ''}${wrong.length ? `<span>틀린 문항 ${nums(wrong)}</span>` : ''}</div>`).join('')
      : `<div class="t-empty">${data.totalAnswered ? '눈에 띄게 어려워하는 학생은 없어요. (2문항 이상 푼 학생 기준)' : '아직 자료가 없어요.'}</div>`;
    BQCharts.bars($('chart-questions'), {
      items: data.perQuestion.map((q) => ({ label: `${q.index + 1}번`, value: q.correctRate, sub: q.prompt })),
      detail: (i) => BQCharts.choices(data.perQuestion[i]),
    });
    BQCharts.bars($('chart-objectives'), { items: data.perObjective.map((o, i) => ({ label: `목표 ${i + 1}`, value: o.correctRate, sub: `${o.objective} (문항 ${o.questionCount}개)` })) });
    const students = [...data.perStudent].sort(byName).map((s) => ({ ...s, name: nameOf(s) }));
    BQCharts.objectiveTable($('insight-objectives'), { students, objectives: data.quiz.objectives });
    const m = data.masteryCounts; const st = BQCharts.PAL.status;
    BQCharts.donut($('chart-mastery'), {
      slices: [
        { label: '잘 알아요 (80% 이상)', value: m.high, color: st.good, symbol: '○' },
        { label: '조금 더 (50~79%)', value: m.mid, color: st.warning, symbol: '△' },
        { label: '도움 필요 (50% 미만)', value: m.low, color: st.serious, symbol: '!' },
        ...(m.few ? [{ label: '자료 부족 (한 문항만 풂)', value: m.few, color: st.few, symbol: '?' }] : []),
        { label: '아직 안 풂', value: m.none, color: st.none, symbol: '–' },
      ],
      centerTop: `${p.joined}명`, centerBottom: '우리 반',
    });
    if (d) drawMatrix($('insight-matrix'), d, [...d.students].sort(byName), (i) => questionDialog(data.quiz.id, i));
    else $('insight-matrix').innerHTML = '<div class="t-empty">풀이 자료를 불러오지 못했어요.</div>';
    const weak = weakQuestions().length;
    $('btn-retry-quiz').disabled = !weak;
    $('btn-retry-quiz').textContent = weak ? `이 개념 다시 풀기 (${weak}문항)` : '다시 풀 문항 없음 (모두 60% 이상)';
    if (!data.totalAnswered) $('btn-retry-quiz').textContent = '이 개념 다시 풀기';
    $('btn-review-screen').disabled = !data.perQuestion.length;
    renderPrint();
  }
  // 정답률 60% 미만 문항만 모아 새 퀴즈를 만든다
  onClick('btn-retry-quiz', async () => {
    const q = quizById(insight.data.quiz.id);
    const weak = weakQuestions().map((w) => q && q.questions[w.index]).filter(Boolean);
    if (!weak.length || !(await canReplaceEditor())) return;
    const used = [...new Set(weak.map((w) => w.objectiveIndex || 0))].sort((a, b) => a - b);
    openEditor({
      id: null, title: `다시 풀기: ${q.title}`.slice(0, 80), objectives: used.map((i) => q.objectives[i] || ''), status: 'draft', source: 'teacher',
      questions: weak.map((w) => ({ ...clone(w), objectiveIndex: used.indexOf(w.objectiveIndex || 0) })),
    });
    toast(`어려웠던 ${weak.length}문항을 모았어요. 숫자나 보기를 조금 바꾸면 더 좋아요.`);
  });
  onClick('btn-csv', () => {
    download(`${cls.name} ${insight.data.quiz.title} ${dateTag()}.csv`, Core.resultsCsv({ ...insight.data, perStudent: insight.data.perStudent.map((s) => ({ ...s, name: nameOf(s) })) }, insight.live), 'text/csv;charset=utf-8');
    toast('결과 파일을 저장했어요. 엑셀에서 바로 열 수 있어요.');
  });
  onClick('btn-print', () => { renderPrint(); window.print(); });
  onClick('btn-review-screen', () => openReview(insight.data.quiz.id));

  // A4 한 장 요약
  function renderPrint() {
    const { data } = insight; const p = data.participation;
    const weakObj = data.perObjective.map((o, i) => ({ ...o, i })).filter((o) => o.correctRate != null).sort((a, b) => a.correctRate - b.correctRate);
    const hard = data.perQuestion.filter((q) => q.answered).sort((a, b) => a.correctRate - b.correctRate).slice(0, 3);
    const help = helpList();
    const students = [...data.perStudent].sort(byName).map((s) => ({ ...s, name: nameOf(s) }));
    const half = Math.ceil(students.length / 2);
    const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);
    const el = $('print-report');
    el.innerHTML = `<h1>${esc(data.quiz.title)}</h1>
      <p>${esc(cls.name)}${teacherLabel() ? ` · ${esc(teacherLabel())}` : ''} · ${dateTag()} · 참여 ${p.participated}/${p.joined}명 · 첫 시도 정답률 ${data.avgAccuracy == null ? '-' : BQCharts.pct(data.avgAccuracy)} · 복습으로 고친 문제 ${data.totalRepaired}개</p>
      <h2>학습목표별 첫 시도 정답률 (낮은 순)</h2>
      ${weakObj.length ? `<ul>${weakObj.map((o) => `<li>${BQCharts.pct(o.correctRate)}${BQCharts.low(o.correctRate) ? ' (!)' : ''} — 목표 ${o.i + 1}. ${esc(cut(o.objective, 70))}</li>`).join('')}</ul>` : '<p>아직 자료가 없어요.</p>'}
      <h2>가장 어려웠던 문항</h2>
      ${hard.length ? `<ul>${hard.map((q) => `<li>${q.index + 1}번 (${BQCharts.pct(q.correctRate)}) ${esc(cut(q.prompt, 90))} <b>정답: ${esc(q.choices[q.answerIndex])}</b>${q.commonWrong ? ` · 많이 고른 오답: ${esc(q.choices[q.commonWrong.choiceIndex])} (${q.commonWrong.count}명)` : ''}</li>`).join('')}</ul>` : '<p>아직 자료가 없어요.</p>'}
      <h2>도움이 필요한 학생</h2>
      <p>${help.length ? help.slice(0, 12).map(({ s, weak }) => `${esc(nameOf(s))}${weak.length ? ` (목표 ${weak.join(', ')})` : ''}`).join(' · ') + (help.length > 12 ? ` 외 ${help.length - 12}명` : '') : '없음 (2문항 이상 푼 학생 기준)'}</p>
      <h2>학생별 학습목표 이해도 <small>○ 80% 이상 · △ 50~79% · ! 50% 미만</small></h2>
      <div class="two"><div id="print-a"></div><div id="print-b"></div></div>`;
    BQCharts.objectiveTable(el.querySelector('#print-a'), { students: students.slice(0, half), objectives: data.quiz.objectives, plain: true });
    if (students.length > 1) BQCharts.objectiveTable(el.querySelector('#print-b'), { students: students.slice(half), objectives: data.quiz.objectives, plain: true });
  }

  // ---------- 교실 화면(프로젝터) ----------
  let pjMode = null;       // null | join | review
  let pjFocus = null;
  let rev = null;          // {title, list, at, open}
  function openProjector(mode) {
    if (!cls) return;
    if (!pjMode) {
      pjFocus = document.activeElement;
      show('projector', true);
      $('t-app').inert = true;
      document.body.style.overflow = 'hidden';
      const root = $('projector');
      if (root.requestFullscreen) root.requestFullscreen().catch(() => { /* 전체 화면이 안 되면 창에 꽉 차게 */ });
      $('pj-close').focus();
    }
    pjMode = mode;
    $('pj-class').textContent = cls.name;
    show('pj-join', mode === 'join'); show('pj-review', mode === 'review');
    $('pj-switch').textContent = mode === 'join' ? '문제 함께 보기' : '코드와 QR 보기';
    renderProjectorInfo();
    if (mode === 'join') { setQrImg($('pj-qr'), joinUrl(), 10); $('pj-codetext').textContent = cls.code; refreshLive().catch(() => {}); }
  }
  function closeProjector() {
    if (!pjMode) return;
    pjMode = null;
    show('projector', false);
    $('t-app').inert = false;
    document.body.style.overflow = '';
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (pjFocus && pjFocus.isConnected) pjFocus.focus();
    if (tab === 'insight') loadInsights().catch(() => {});
  }
  // 이름 없이 숫자만 보여준다
  function renderProjectorInfo() {
    if (!pjMode) return;
    const q = liveQuiz();
    show('pj-end', Boolean(q));
    show('pj-switch', !q); // 푸는 중에는 정답이 보이는 화면으로 넘어가지 않게 한다
    if (pjMode !== 'join') return;
    const rows = cls.leaderboard.rankings; const online = rows.filter((r) => r.online).length;
    const d = q && live && live.quiz && live.quiz.id === q.id ? live : null;
    const done = d ? d.students.filter((s) => s.completedAt).length : 0;
    const rates = d ? Array.from({ length: d.quiz.questionCount }, (_, i) => { const a = d.students.map((s) => s.answers[i]).filter(Boolean); return a.length ? a.filter((x) => x.firstCorrect).length / a.length : null; }) : [];
    $('pj-info').innerHTML = `<div class="pj-nums"><div class="pj-num">들어온 친구<b>${online}명</b></div>${q ? `<div class="pj-num">다 푼 친구<b>${done}명</b></div>` : ''}</div>
      <div class="goal">${goalHtml()}</div>
      ${q ? `<p class="pj-title">${esc(q.title)} — 우리 반 첫 시도 정답률</p><div class="pj-qs">${rates.map((r, i) => `<div class="pj-q">${i + 1}번<b>${r == null ? '–' : BQCharts.pct(r)}</b><i><span style="width:${r == null ? 0 : Math.round(r * 100)}%"></span></i></div>`).join('')}</div>` : '<p class="pj-title">선생님이 퀴즈를 시작하면 함께 풀어요!</p>'}`;
  }
  // 끝난 뒤: 어려웠던 문제부터 하나씩
  async function openReview(quizId) {
    const d = await api(`/insights${quizId ? `?quizId=${encodeURIComponent(quizId)}` : ''}`);
    if (!d.quiz || !d.perQuestion.length) { toast('함께 볼 문제가 아직 없어요.', true); return; }
    if (d.quiz.status === 'live') { toast('퀴즈를 끝낸 뒤에 함께 볼 수 있어요.', true); return; }
    const rank = (q) => (q.correctRate == null ? 2 : q.correctRate);
    rev = { title: d.quiz.title, list: [...d.perQuestion].sort((a, b) => rank(a) - rank(b) || a.index - b.index), at: 0, open: false };
    openProjector('review');
    renderReview();
  }
  function renderReview() {
    const q = rev.list[rev.at];
    const ox = q.choices.length === 2;
    $('pj-review').innerHTML = `<div class="pj-rate">${esc(rev.title)} · ${q.index + 1}번 · ${q.correctRate == null ? '아직 푼 친구가 없어요' : `첫 시도 정답률 ${BQCharts.pct(q.correctRate)}`}</div>
      <div class="pj-prompt">${esc(q.prompt)}</div>
      <ul class="pj-choices">${q.choices.map((c, i) => `<li class="${rev.open && i === q.answerIndex ? 'ok' : ''}">${ox ? '' : `${i + 1}. `}${esc(c)}${rev.open && i === q.answerIndex ? ' <b>✓ 정답</b>' : ''}${rev.open ? ` <small>(${q.choiceCounts[i]}명)</small>` : ''}</li>`).join('')}</ul>
      <div class="pj-explain" aria-live="polite">${rev.open && q.explanation ? `<b>해설</b> ${esc(q.explanation)}` : ''}</div>
      <div class="pj-nav"><button type="button" class="btn" data-r="prev" ${rev.at ? '' : 'disabled'}>← 앞 문제</button>
        <button type="button" class="btn gold" data-r="open">${rev.open ? '정답 가리기' : '정답 보기'}</button>
        <button type="button" class="btn" data-r="next" ${rev.at < rev.list.length - 1 ? '' : 'disabled'}>다음 문제 →</button>
        <span>${rev.at + 1} / ${rev.list.length} (어려웠던 순서)</span></div>`;
  }
  function moveReview(what) {
    if (what === 'open') rev.open = !rev.open;
    else {
      const to = rev.at + (what === 'next' ? 1 : -1);
      if (to < 0 || to >= rev.list.length) return;
      rev.at = to; rev.open = false;
    }
    renderReview();
    const b = $('pj-review').querySelector(`[data-r="${what}"]:not([disabled])`) || $('pj-review').querySelector('[data-r="open"]');
    b.focus();
  }
  $('pj-review').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) moveReview(b.dataset.r); });
  onClick('btn-projector', () => openProjector('join'));
  onClick('pj-close', closeProjector);
  onClick('pj-end', () => endQuiz());
  onClick('pj-switch', async () => { if (pjMode === 'join') await openReview(''); else openProjector('join'); });
  document.addEventListener('keydown', (e) => {
    if (!pjMode || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') { closeProjector(); return; }
    if (pjMode !== 'review') return;
    if (e.key === 'ArrowRight') moveReview('next');
    else if (e.key === 'ArrowLeft') moveReview('prev');
    else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); moveReview('open'); }
  });

  // ---------- 학급 읽기 ----------
  let lbUpdatedAt = 0; // 실시간 점수가 마지막으로 온 시각
  async function loadClass() {
    const startedAt = Date.now();
    const fresh = await api('');
    // 읽는 사이에 더 새로운 점수가 도착했다면 옛 점수로 덮어쓰지 않는다
    if (cls && lbUpdatedAt > startedAt) fresh.leaderboard = cls.leaderboard;
    cls = fresh;
    labels = Core.sameNameLabels(cls.students);
    renderAutoCard();
    const s = { classId, code: cls.code, name: cls.name, teacherName: cls.teacherName || '', mapKey: cls.mapKey || 'classic' };
    if (Object.keys(s).some((k) => session[k] !== s[k])) { Object.assign(session, s); if (savedClasses().some((c) => c.classId === classId)) rememberClass({ ...session }); }
    renderDash(); renderQuizList(); renderProjectorInfo();
    show('btn-net-share', IS_STATIC && Boolean(shareable().length));
    if (tab === 'quiz' && step === 3) renderStart();
    if (liveQuiz() || tab === 'live') refreshLiveSoon();
  }
  let classTimer = null;
  function reloadClassSoon() {
    if (classTimer || !cls) return;
    classTimer = setTimeout(() => { classTimer = null; loadClass().catch(() => {}); }, 400);
  }

  loadClass().then(() => {
    connect();
    showStep(1);
    offerRestore();
    let t = null;
    try { t = sessionStorage.getItem(`bq_teacher_tab_${classId}`); } catch { /* 무시 */ }
    if (['quiz', 'live', 'insight'].includes(t)) switchTab(t);
  }).catch((err) => {
    if (err.status === 403 || err.status === 404 || err.status === 401) gate('학급을 열 수 없어요', '학급이 지워졌거나 열쇠가 맞지 않아요. 첫 화면에서 다시 열거나, 선생님 링크를 새로 받아 주세요.');
    else gate('학급을 불러오지 못했어요', `${err.message} 잠시 뒤 다시 시도해 주세요.`, true);
  });
})();
