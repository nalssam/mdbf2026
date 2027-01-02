// 랜딩 페이지: 학생 입장 + 교사 학급 생성/열기
(function () {
  BQ.buildWorld();

  const $ = (id) => document.getElementById(id);
  const DEMO = Boolean(window.BQ_DEMO); // 정적 사이트(서버 없음)
  const SOLO_CODE = (window.BQShim && window.BQShim.SOLO_CODE) || 'DEMO01';
  const { cleanCode, cleanName, MAP_KEYS } = BQCore;

  const store = {
    get(key, dflt) { try { return JSON.parse(localStorage.getItem(key)) || dflt; } catch { return dflt; } },
    set(key, v) { localStorage.setItem(key, JSON.stringify(v)); },
  };
  // 받침에 맞는 '로/으로'
  const ro = (word) => {
    const n = word.charCodeAt(word.length - 1) - 0xac00;
    return word + (n >= 0 && n < 11172 && n % 28 && n % 28 !== 8 ? '으로' : '로');
  };
  const show = (id, on) => $(id).classList.toggle('hidden', !on);

  // ---------- 오류 안내 (모든 오류가 이 길로만 나간다) ----------
  // 빨간 상자를 버튼 바로 위에 띄우고, 고칠 칸이 있으면 그 칸으로 옮겨 준다.
  function clearError(boxId) {
    const box = $(boxId);
    box.textContent = '';
    box.classList.remove('on');
    document.querySelectorAll('.input[aria-invalid]').forEach((el) => { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); });
  }
  function showError(boxId, message, input) {
    clearError(boxId);
    const box = $(boxId);
    box.textContent = message;
    box.classList.add('on');
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', boxId);
      input.focus({ preventScroll: true });
    }
    box.scrollIntoView({ block: 'center' });
  }
  // 서버에 보내고 JSON을 받는다. 인터넷 오류도 쉬운 말로 바꾼다.
  async function post(url, body, failText) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch { throw new Error('인터넷에 연결되지 않았어요. 연결을 확인하고 다시 눌러 주세요.'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || failText);
    return data;
  }

  // ---------- 이 기기에 있는 학생 기록 ----------
  // 한 태블릿을 여러 명이 돌려 써도 각자 이어서 할 수 있게, 최근 기록을 여러 개 남긴다.
  const SEAT_MAX = 30;
  function seats() {
    const list = store.get('bq_seats', []);
    const all = Array.isArray(list) ? list.filter((s) => s && s.studentId && s.code && s.name) : [];
    const cur = store.get('bq_student', null);
    if (cur && cur.studentId && cur.code && !all.some((s) => s.studentId === cur.studentId)) all.unshift(cur);
    return all;
  }
  function saveSeat(seat) {
    store.set('bq_student', seat);
    store.set('bq_seats', [seat, ...seats().filter((s) => s.studentId !== seat.studentId)].slice(0, SEAT_MAX));
  }
  const findSeat = (code, name) => seats().find((s) => s.code === code && cleanName(s.name) === cleanName(name));

  // ---------- 주소로 받은 값: ?code= ?map= #q= ----------
  const params = new URLSearchParams(location.search);
  const urlCode = cleanCode(params.get('code'));
  const urlMap = MAP_KEYS.includes(params.get('map')) ? params.get('map') : null;

  const knownAvatar = (v) => { const k = window.BQCore.avatarKey(v); return BQ.AVATARS[k] ? k : 'explorer'; };
  let selectedAvatar = knownAvatar(localStorage.getItem('bq_avatar'));
  let resumeSeat = null;   // '이어서 하기'로 물어보는 기록
  let renameSeat = null;   // 닉네임만 바꾸는 중인 기록
  const notMine = new Set(); // '다른 사람이에요'라고 한 기록
  let sharedQuiz = null;   // 링크에 담긴 퀴즈
  let sharedReady = Promise.resolve();
  let busy = false;

  // ---------- 아바타 ----------
  const pick = $('avatar-pick');
  function selectAvatar(key) {
    selectedAvatar = key;
    pick.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('selected', b.dataset.key === key);
      b.setAttribute('aria-pressed', String(b.dataset.key === key));
    });
  }
  for (const [key, av] of Object.entries(BQ.AVATARS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.key = key;
    btn.title = av.label;
    btn.setAttribute('aria-label', av.label);
    const c = document.createElement('canvas');
    BQ.drawAvatar(c, key, 56);
    btn.appendChild(c);
    btn.addEventListener('click', () => {
      selectAvatar(key);
      localStorage.setItem('bq_avatar', key);
      BQ.sound('click');
    });
    pick.appendChild(btn);
  }
  selectAvatar(selectedAvatar);

  // ---------- 학생 입장 화면 두 가지: 이어서 하기 / 새로 입장 ----------
  function showResume(seat) {
    resumeSeat = seat;
    renameSeat = null;
    clearError('join-error');
    BQ.drawAvatar($('resume-avatar'), seat.avatar, 48);
    $('resume-name').textContent = seat.name;
    $('resume-code').textContent = `코드 ${seat.code}`;
    $('btn-resume').textContent = `${ro(seat.name)} 이어서 하기 ▶`;
    show('resume-box', true);
    show('join-form', false);
    show('btn-join', false);
  }
  function showForm({ code, name, rename } = {}) {
    resumeSeat = null;
    renameSeat = rename || null;
    clearError('join-error');
    if (code !== undefined) $('join-code').value = code;
    if (name !== undefined) $('join-name').value = name;
    $('join-code').disabled = Boolean(rename);
    $('join-name-lbl').textContent = rename ? '새 닉네임' : '닉네임 (진짜 이름은 쓰지 않아요)';
    $('join-hint').textContent = rename
      ? `${rename.name}의 포인트와 푼 문제는 그대로 두고 닉네임만 바꿔요.`
      : '선생님이 알려 준 코드를 적거나 QR을 찍고 들어오세요.';
    $('btn-join').textContent = rename ? '닉네임 바꾸고 들어가기 ▶' : '입장하기 ▶';
    show('resume-box', false);
    show('join-form', true);
    show('btn-join', true);
    const target = !$('join-code').value ? $('join-code') : (!$('join-name').value || rename) ? $('join-name') : $('btn-join');
    target.focus({ preventScroll: true });
  }

  $('btn-resume').addEventListener('click', () => enter({ code: resumeSeat.code, name: resumeSeat.name, avatar: resumeSeat.avatar, seat: resumeSeat }));
  $('btn-other').addEventListener('click', () => {
    notMine.add(resumeSeat.studentId);
    showForm({ code: resumeSeat.code, name: '' });
  });
  $('btn-rename').addEventListener('click', () => {
    selectAvatar(knownAvatar(resumeSeat.avatar));
    showForm({ code: resumeSeat.code, name: resumeSeat.name, rename: resumeSeat });
  });
  $('btn-recode').addEventListener('click', () => showForm({ code: '', name: resumeSeat.name }));

  // ---------- 입장 ----------
  // 저장된 기록(seat)은 닉네임이 같을 때만 보낸다. 이름을 바꾸며 이어 가는 것은 학생이 직접 고른 경우뿐이다.
  async function enter({ code, name, avatar, seat, rename, other, solo, page }) {
    if (busy) return;
    busy = true;
    clearError('join-error');
    const btns = ['btn-join', 'btn-resume', 'btn-text', 'btn-solo'].map($);
    btns.forEach((b) => { b.disabled = true; });
    try {
      await sharedReady;
      if (sharedQuiz && !solo && window.BQShim) {
        try { await window.BQShim.importSharedQuiz(code, sharedQuiz); } catch { /* 퀴즈를 못 읽어도 입장은 막지 않는다 */ }
      }
      const body = { code, name, avatar };
      if (seat) { body.studentId = seat.studentId; body.secret = seat.secret; }
      if (seat && rename) body.rename = true;
      if (other) body.other = true; // 본인이 아니라고 했으니 같은 닉네임의 남의 기록을 받지 않는다
      if (urlMap && code === urlCode) body.mapKey = urlMap; // 정적 사이트는 학급 맵을 링크로만 알 수 있다
      const data = await post('api/join', body, '입장하지 못했어요. 코드를 확인하고 다시 눌러 주세요.');
      if (!solo) localStorage.setItem('bq_name', data.student.name || name);
      saveSeat({
        classId: data.classId, studentId: data.student.id, secret: data.student.secret,
        code, name: data.student.name || name, avatar,
      });
      BQ.sound('start');
      location.href = page || 'world.html';
    } catch (err) {
      busy = false;
      btns.forEach((b) => { b.disabled = false; });
      const field = resumeSeat ? null : /닉네임/.test(err.message) ? $('join-name') : /코드/.test(err.message) ? $('join-code') : null;
      showError('join-error', err.message, field && !field.disabled ? field : null);
    }
  }

  function submitForm(page) {
    if (resumeSeat) return enter({ code: resumeSeat.code, name: resumeSeat.name, avatar: resumeSeat.avatar, seat: resumeSeat, page });
    const code = cleanCode($('join-code').value);
    const name = cleanName($('join-name').value);
    if (code.length < 4) return showError('join-error', '학급 코드를 적어 주세요. 선생님 화면에 있는 6글자예요.', $('join-code'));
    if (!name) return showError('join-error', '닉네임을 적어 주세요.', $('join-name'));
    if (renameSeat) return enter({ code, name, avatar: selectedAvatar, seat: renameSeat, rename: true, page });
    const same = findSeat(code, name);
    if (same && !notMine.has(same.studentId)) { // 같은 닉네임의 기록이 있으면 본인인지 먼저 묻는다
      showResume(same);
      $('btn-resume').focus({ preventScroll: true });
      $('resume-box').scrollIntoView({ block: 'center' });
      return undefined;
    }
    return enter({ code, name, avatar: selectedAvatar, other: notMine.size > 0, page });
  }
  $('btn-join').addEventListener('click', () => submitForm());
  $('btn-text').addEventListener('click', () => submitForm('play.html'));
  $('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join-name').focus(); });
  $('join-name').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) submitForm(); });
  for (const id of ['join-code', 'join-name']) $(id).addEventListener('input', () => { if ($(id).hasAttribute('aria-invalid')) clearError('join-error'); });

  // 혼자 체험: 정적 사이트에서만. 실시간 연결 없이 연습용 퀴즈를 푼다.
  if (DEMO) {
    show('btn-solo', true);
    $('btn-solo').addEventListener('click', () => {
      const name = cleanName($('join-name').value) || '체험친구';
      enter({ code: SOLO_CODE, name, avatar: selectedAvatar, seat: findSeat(SOLO_CODE, name), solo: true });
    });
  }

  // 선생님이 목록에서 뺀 학생처럼 기록이 이미 없으면 '이어서 하기'를 거둔다 (인터넷 오류면 그대로 둔다)
  async function checkSeat(seat) {
    try {
      const res = await fetch(`api/student/state?${new URLSearchParams({ classId: seat.classId, studentId: seat.studentId, secret: seat.secret || '' })}`);
      if (res.status !== 403 && res.status !== 404) return;
    } catch { return; }
    store.set('bq_seats', seats().filter((s) => s.studentId !== seat.studentId));
    const cur = store.get('bq_student', null);
    if (cur && cur.studentId === seat.studentId) localStorage.removeItem('bq_student');
    if (resumeSeat === seat && !busy) showForm({ code: seat.code, name: '' });
  }

  // ---------- 처음 화면 고르기 ----------
  $('join-name').value = localStorage.getItem('bq_name') || '';
  const last = store.get('bq_student', null);
  // ?code= 가 비어 있으면 '코드 다시 적기'로 온 것이다
  const candidate = params.has('code')
    ? (urlCode && ((last && last.code === urlCode && last.studentId && last) || seats().find((s) => s.code === urlCode)))
    : (last && last.studentId && last.code !== SOLO_CODE && last);
  const seatGone = params.get('why') === 'seat'; // 자리가 정리되어 돌아왔다
  if (seatGone && urlCode) showForm({ code: urlCode });
  else if (candidate && candidate.name) { showResume(candidate); checkSeat(candidate); }
  else if (urlCode) showForm({ code: urlCode });
  else if (params.has('code')) showForm({ code: '' });

  // 까닭은 한 번만 알려 준다 (새로고침하면 사라진다)
  if (seatGone) {
    $('seat-note').textContent = '이 자리가 정리됐어요. 닉네임을 적고 다시 들어와요.';
    show('seat-note', true);
    params.delete('why');
    history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  }

  // ---------- 퀴즈가 담긴 링크 ----------
  const shareText = (location.hash.match(/^#q=(.+)$/) || [])[1];
  if (shareText) {
    const note = (msg, warn) => {
      $('shared-note').textContent = msg;
      $('shared-note').classList.toggle('warn', Boolean(warn));
      show('shared-note', true);
    };
    if (!DEMO) {
      note('📘 선생님이 퀴즈를 시작하면 바로 풀 수 있어요. 먼저 들어와 있어요!');
    } else if (shareText[0] === 'z' && typeof DecompressionStream !== 'function') {
      note('⚠️ 이 브라우저는 오래돼서 링크에 담긴 퀴즈를 열 수 없어요. 그래도 들어오면 선생님이 시작한 퀴즈를 풀 수 있어요.', true);
    } else {
      sharedReady = BQCore.decodeShare(shareText).then((quiz) => {
        sharedQuiz = quiz;
        note(`📘 '${quiz.title}' 퀴즈 ${quiz.questions.length}문제가 들어 있는 링크예요. 들어가면 바로 풀 수 있어요!`);
      }).catch(() => {
        note('⚠️ 링크가 중간에 잘려서 퀴즈를 열지 못했어요. 선생님께 링크를 다시 받아 주세요. 코드로 들어오는 것은 할 수 있어요.', true);
      });
    }
  }

  // ---------- 도움말 (서버용/정적 사이트용) ----------
  const li = (items) => items.map((t) => `<li>${BQ.esc(t)}</li>`).join('');
  $('help-student').innerHTML = li([
    '코드와 닉네임을 적고 [입장하기]를 누르면 3D 월드로 들어가요.',
    '빛나는 문제 블록을 찾아 눌러 문제를 풀어요. 천천히 읽어도 점수는 똑같아요.',
    '틀려도 괜찮아요. 힌트를 보고 한 번 더 고르고, 나중에 다시 풀어 포인트를 받을 수 있어요.',
    '3D가 느리거나 어지러우면 [3D 없이 글자로 풀기]를 눌러요. 문제와 포인트는 똑같아요.',
    DEMO ? '코드가 없으면 [코드 없이 혼자 체험하기]로 연습 퀴즈를 풀어 봐요.' : '코드를 모르면 선생님께 물어봐요.',
    '화면이 꺼지거나 나가졌으면 같은 기기에서 다시 들어와 [이어서 하기]를 눌러요.',
  ]);
  $('teacher-hint').textContent = DEMO
    ? '학급을 만들면 코드와 QR이 나와요. 로그인이나 설치 없이 바로 쓸 수 있어요.'
    : '수업 자료를 올리면 학습목표와 퀴즈 초안을 만들어 드려요. 확인하고 고친 뒤 시작하세요.';
  $('help-teacher').innerHTML = li(DEMO ? [
    '학급 이름을 적고 [새 학급 만들기]를 누르면 학생용 코드와 QR이 나와요.',
    '퀴즈는 직접 쓰거나, 표에서 복사해 붙여넣거나, 쓰시는 AI에게 부탁한 답을 붙여넣어 만들어요.',
    '[시작]을 누르면 학생 화면에 문제가 나와요. 수업 중에는 선생님 화면을 켜 두세요.',
    '학급과 퀴즈는 이 컴퓨터의 이 브라우저에만 저장돼요. 다른 컴퓨터에서 쓰려면 학급을 열어 [다른 컴퓨터에서 열기]를 눌러 주세요.',
    '학생에게는 진짜 이름 대신 닉네임을 쓰게 해 주세요.',
  ] : [
    '학급 이름을 적고 [새 학급 만들기]를 누르면 학생용 코드와 QR이 나와요.',
    '파일이나 링크, 글을 올려 퀴즈 초안을 만들거나 직접 문제를 써요.',
    '문제와 정답을 확인하고 저장한 뒤 [시작]을 누르면 학생 화면에 나와요.',
    '누가 어떤 문제에서 막히는지 바로 보고, 끝난 뒤에는 결과표를 내려받을 수 있어요.',
    '학급을 여는 열쇠는 이 브라우저에 저장돼요. 다른 컴퓨터에서 쓰려면 학급을 열어 [다른 컴퓨터에서 열기]를 눌러 주세요.',
  ]);

  // ---------- 교사 ----------
  function teacherClasses() {
    const list = store.get('bq_teacher_classes', []);
    return Array.isArray(list) ? list.filter((c) => c && c.classId) : [];
  }

  function button(cls, label, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  function renderMyClasses(askId) {
    const list = teacherClasses();
    const box = $('my-classes');
    box.innerHTML = list.length ? '<h3>📚 이 컴퓨터에 저장된 학급</h3>' : '';
    for (const c of list) {
      const row = document.createElement('div');
      row.className = 'lb-row cls-row';
      const teacher = c.teacherName ? ` · ${BQ.esc(c.teacherName)} 선생님` : '';
      row.innerHTML = `<span class="nm">${BQ.esc(c.name)} <span class="tag">${BQ.esc(c.code)}</span>${teacher}</span>`;
      if (askId === c.classId) {
        const ask = document.createElement('div');
        ask.className = 'ask';
        ask.textContent = DEMO
          ? '정말 지울까요? 퀴즈와 결과는 이 컴퓨터에만 있어서, 지우면 다시 열 수 없어요. 필요하면 먼저 학급을 열어 내려받아 주세요.'
          : '이 컴퓨터의 목록에서만 지워요. 학급은 남지만, [다른 컴퓨터에서 열기] 링크가 없으면 다시 열 수 없어요. 지울까요?';
        const no = button('btn small', '그대로 두기', () => renderMyClasses());
        row.append(ask, no, button('btn small danger', '네, 지울게요', () => {
          store.set('bq_teacher_classes', teacherClasses().filter((x) => x.classId !== c.classId));
          if (window.BQShim && window.BQShim.removeTeacherData) window.BQShim.removeTeacherData(c.classId);
          renderMyClasses();
        }));
        setTimeout(() => no.focus(), 0);
      } else {
        const open = button('btn small gold', '열기', () => { location.href = `teacher.html?class=${encodeURIComponent(c.classId)}`; });
        open.setAttribute('aria-label', `${c.name} 열기`);
        const del = button('btn small', '이 컴퓨터에서 지우기', () => renderMyClasses(c.classId));
        del.setAttribute('aria-label', `${c.name} 이 컴퓨터에서 지우기`);
        row.append(open, del);
      }
      box.appendChild(row);
    }
  }
  renderMyClasses();

  $('btn-create-class').addEventListener('click', async () => {
    const className = $('new-class-name').value.trim();
    clearError('teacher-error');
    if (!className) return showError('teacher-error', '학급 이름을 적어 주세요.', $('new-class-name'));
    const btn = $('btn-create-class');
    const teacherName = $('new-teacher-name').value.trim();
    const mapKey = $('new-class-map').value; // 선택한 월드 맵 (기본 classic)
    btn.disabled = true;
    try {
      const data = await post('api/teacher/classes', { className, teacherName, mapKey }, '학급을 만들지 못했어요. 잠시 뒤 다시 눌러 주세요.');
      store.set('bq_teacher_classes', [{
        classId: data.classId, teacherKey: data.teacherKey, name: data.name || className, code: data.code,
        teacherName: data.teacherName || teacherName, mapKey: data.mapKey || mapKey,
      }, ...teacherClasses()]);
      BQ.sound('levelup');
      location.href = `teacher.html?class=${encodeURIComponent(data.classId)}`;
    } catch (err) {
      btn.disabled = false;
      showError('teacher-error', err.message);
    }
    return undefined;
  });
  $('new-class-name').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) $('btn-create-class').click(); });
})();
