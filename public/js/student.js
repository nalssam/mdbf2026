// 글자로 퀴즈 풀기 화면 (3D 월드 대신 쓰는 화면 — 같은 문제, 같은 포인트)
(function () {
  let session = null;
  try { session = JSON.parse(localStorage.getItem('bq_student') || 'null'); } catch { /* 무시 */ }
  if (!session || !session.studentId) { location.href = './'; return; }

  BQ.buildWorld();
  const $ = (id) => document.getElementById(id);
  const esc = BQ.esc;
  const DEMO = Boolean(window.BQ_DEMO); // 정적 사이트(서버 없음)
  const { POINTS, classGoal } = BQCore;
  const views = ['view-lobby', 'view-intro', 'view-question', 'view-result'];
  const visible = (id) => !$(id).classList.contains('hidden');
  const toggle = (id, on) => $(id).classList.toggle('hidden', !on);

  let me = null;
  let className = '';
  let mapKey = null;
  let quiz = null;            // 진행 중인 퀴즈 (정답 미포함)
  let myAnswers = {};         // {문항 번호: {choiceIndex, correct, points, tries, firstCorrect, repaired, answerIndex, explanation}}
  let pending = {};           // {문항 번호: {firstChoice, eliminated, hint}} — 첫 오답 뒤 다시 고르는 중
  let review = null;          // 최근에 끝난 퀴즈 {quiz, answers}
  let result = null;          // 결과 화면에 띄운 퀴즈 {quiz, answers, ended}
  let settings = { showRanking: false };
  let solo = false;
  let board = { rankings: [], classTotal: 0, classCorrect: 0 };
  let cur = null;             // 화면에 띄운 문제 {mode:'quest'|'practice', quiz, index, gone, hint, result, shownAt}
  let practiceFrom = 'view-result';
  let busy = false;
  let stopped = false;        // 학급에서 빠진 뒤에는 아무 것도 하지 않는다
  const firstShownAt = {};    // 문제를 처음 본 시각 (다시 열어도 처음부터 잰다 — 선생님 참고용)

  // ---------- 작은 도구 ----------
  function show(view) {
    views.forEach((v) => toggle(v, v === view));
    BQ.stopSpeak();
    updatePeerNotice();
    window.scrollTo(0, 0);
  }
  let toastT = null;
  function toast(msg, ms) {
    $('toast').textContent = msg;
    $('toast').classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => { $('toast').classList.remove('on'); $('toast').textContent = ''; }, ms || 3500);
  }
  function saveSession() {
    localStorage.setItem('bq_student', JSON.stringify(session));
    editSeats((list) => list.map((s) => (s.studentId === session.studentId ? { ...s, ...session } : s)));
  }
  function forgetSession() {
    localStorage.removeItem('bq_student');
    editSeats((list) => list.filter((s) => s.studentId !== session.studentId));
  }
  function editSeats(fn) { // 첫 화면의 '이어서 하기' 목록과 맞춘다
    try {
      const list = JSON.parse(localStorage.getItem('bq_seats') || 'null');
      if (Array.isArray(list)) localStorage.setItem('bq_seats', JSON.stringify(fn(list.filter(Boolean))));
    } catch { /* 무시 */ }
  }
  // 응답을 {status, data}로 돌려준다. 인터넷이 끊기면 쉬운 말로 알린다.
  async function call(url, body) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await fetch(url, body ? {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal,
        body: JSON.stringify({ classId: session.classId, studentId: session.studentId, secret: session.secret, ...body }),
      } : { signal: ctl.signal });
      return { status: res.status, ok: res.ok, data: await res.json().catch(() => ({})) };
    } catch {
      return { status: 0, ok: false, data: { error: '인터넷이 끊긴 것 같아요. 잠시 뒤에 다시 눌러 주세요.' } };
    } finally { clearTimeout(t); }
  }

  // ---------- 창(QR·설정) ----------
  let overlay = null, backFocus = null;
  function openOverlay(id) {
    if (overlay) closeOverlay();
    overlay = id;
    backFocus = document.activeElement;
    toggle(id, true);
    const first = $(id).querySelector('button');
    if (first) first.focus();
  }
  function closeOverlay() {
    if (!overlay || overlay === 'kick-overlay') return;
    toggle(overlay, false);
    overlay = null;
    if (backFocus && backFocus.focus) backFocus.focus();
  }
  for (const id of ['qr-overlay', 'set-overlay']) {
    $(id).addEventListener('click', (e) => { if (e.target === $(id) || e.target.closest('[data-close]')) closeOverlay(); });
  }

  $('btn-qr').addEventListener('click', () => {
    const map = mapKey ? `&map=${encodeURIComponent(mapKey)}` : '';
    const url = new URL(`./?code=${encodeURIComponent(session.code || '')}${map}`, location.href).href;
    $('qr-code').textContent = session.code || '------';
    BQ.makeQR($('qr-canvas'), url, { scale: 6 });
    openOverlay('qr-overlay');
    BQ.sound('click');
  });
  $('btn-world').addEventListener('click', () => { location.href = 'world.html'; });

  function renderSettings() {
    const s = BQ.settings.get();
    document.querySelectorAll('[data-set]').forEach((b) => {
      b.setAttribute('aria-pressed', String(s[b.dataset.set]));
      b.textContent = s[b.dataset.set] ? '✓ 켜짐' : '꺼짐';
    });
  }
  document.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => {
    BQ.settings.set({ [b.dataset.set]: !BQ.settings.get()[b.dataset.set] });
    BQ.sound('click');
  }));
  $('btn-settings').addEventListener('click', () => openOverlay('set-overlay'));
  addEventListener('bq-settings', renderSettings);
  renderSettings();

  // ---------- 위쪽 상태 줄 ----------
  function renderTop() {
    BQ.drawAvatar($('me-avatar'), session.avatar, 40);
    $('me-name').textContent = session.name;
    $('class-name').textContent = solo ? '혼자 체험 중' : className;
    toggle('btn-qr', !solo);
    if (!me) return;
    $('me-points').textContent = BQ.fmt(me.points);
    toggle('streak', me.streak >= 2);
    $('streak').textContent = `🔥 ${me.streak}번 연속`;
    const p = BQ.levelProgress(me.points, me.battlePoints); // 게임 화면과 같은 레벨이 나오게 사냥 점수도 함께 넣는다
    $('xp-fill').style.width = p.pct + '%';
    $('xp-lbl').textContent = p.need ? `레벨 ${p.level} · 다음까지 ${BQ.fmt(p.need)}` : `레벨 ${p.level} · 최고 레벨!`;
  }
  // 포인트는 줄어들지 않는다 — 늦게 온 옛 값으로 덮어쓰지 않는다
  function mergeMe(patch) {
    const before = me || {};
    me = { ...before, ...patch };
    for (const k of ['points', 'battlePoints']) me[k] = Math.max(before[k] || 0, Number(me[k]) || 0);
    renderTop();
  }

  // ---------- 우리 반 목표 · 순위(선생님이 켰을 때만) ----------
  function renderClass() {
    const g = classGoal(board.classCorrect || 0);
    const goal = `
      <div class="xpbar mt8"><div class="fill" style="width:${g.pct}%"></div><div class="lbl">${BQ.fmt(g.total)}${g.next ? ` / ${BQ.fmt(g.next)}` : ''}문제</div></div>
      <p class="goal-lbl">${g.next ? `${BQ.fmt(g.next - g.total)}문제만 더 맞히면 다음 목표예요. 틀린 문제를 고쳐도 함께 올라가요!` : '우리 반이 모든 목표를 이뤘어요. 정말 대단해요!'}</p>`;
    document.querySelectorAll('.goal-box').forEach((el) => { el.innerHTML = goal; });
    let rank = '';
    if (settings.showRanking && !solo) {
      rank = `<h3 class="mt16">🏆 우리 반 순위</h3>${board.rankings.slice(0, 10).map((r) => `
        <div class="lb-row ${r.id === session.studentId ? 'me' : ''}">
          <span class="rank">${r.rank}위</span>
          <img src="${BQ.avatarDataURL(r.avatar, 32)}" width="32" height="32" alt="" />
          <span class="nm">${esc(r.name)}${r.id === session.studentId ? ' (나)' : ''}</span>
          <span class="pts">${BQ.fmt(r.points)}</span>
        </div>`).join('')}`;
    }
    document.querySelectorAll('.rank-box').forEach((el) => { el.innerHTML = rank; });
  }

  // ---------- 대기실 ----------
  function renderLobby() {
    renderClass();
    $('lobby-title').textContent = quiz ? '📘 퀴즈가 열려 있어요' : solo ? '🧑‍🚀 혼자 체험하기' : '⏳ 선생님을 기다리는 중';
    const open = quiz ? firstUnanswered() < quiz.questions.length : false;
    $('lobby-msg').innerHTML = quiz
      ? `${esc(quiz.title)}<br /><button class="btn go big mt8" type="button" id="lobby-go">${open ? '이어서 풀기 ▶' : '결과 보기 ▶'}</button>`
      : net.status === 'offline' ? '지금은 연결되지 않았어요. 인터넷을 확인해 주세요. 연결되면 문제가 저절로 나와요.'
        : peers && peers.teacher ? '선생님이 들어와 있어요. 퀴즈가 시작되면 문제가 저절로 나와요.'
          : '선생님이 퀴즈를 시작하면 문제가 저절로 나와요.';
    if (quiz) $('lobby-go').addEventListener('click', () => (open ? startQuizFlow() : showResult(quiz, myAnswers, false)));
    if (me) {
      $('lobby-stats').innerHTML = [
        `⭐ 배움 포인트 <b>${BQ.fmt(me.points)}</b>`,
        `✅ 맞힌 문제 <b>${BQ.fmt(me.correct)}</b>개`,
        `🔧 다시 풀어 고친 문제 <b>${BQ.fmt(me.repaired)}</b>개`,
        `🔥 가장 길게 연속으로 맞힌 기록 <b>${BQ.fmt(me.bestStreak)}</b>번`,
      ].map((t) => `<li>${t}</li>`).join('');
    }
    const box = $('lobby-review');
    const has = !quiz && review && Object.keys(review.answers).length;
    box.classList.toggle('hidden', !has);
    if (has) {
      box.innerHTML = `<h2>📚 지난 퀴즈 다시 보기</h2><p class="muted">${esc(review.quiz.title)}</p>`;
      box.appendChild(reviewBlock(review.quiz, review.answers, true));
    }
  }
  function goLobby(focus) {
    cur = null;
    result = null;
    show('view-lobby');
    renderLobby();
    if (focus) $('lobby-title').focus({ preventScroll: true });
  }

  // ---------- 퀴즈 진행 ----------
  function firstUnanswered() {
    if (!quiz) return 0;
    const i = quiz.questions.findIndex((_, k) => !myAnswers[k]);
    return i < 0 ? quiz.questions.length : i;
  }
  function showIntro() {
    cur = null;
    result = null;
    show('view-intro');
    $('intro-title').textContent = quiz.title;
    $('intro-summary').textContent = quiz.summary || '';
    $('intro-objectives').innerHTML = (quiz.objectives || []).map((o) => `<li>${esc(o)}</li>`).join('');
    $('intro-count').textContent = `모두 ${quiz.questions.length}문제예요. 시간 제한은 없어요. 천천히 읽고, 틀리면 힌트를 보고 다시 골라요!`;
    const next = firstUnanswered();
    $('btn-start').textContent = Object.keys(myAnswers).length ? `이어서 풀기 (${next + 1}번부터) ▶` : '시작하기 ▶';
    $('intro-title').focus({ preventScroll: true });
  }
  function startQuizFlow() {
    if (!quiz) return goLobby(true);
    const next = firstUnanswered();
    if (next >= quiz.questions.length) return showResult(quiz, myAnswers, false);
    const p = pending[next];
    openQuestion({ mode: 'quest', quiz, index: next, gone: p ? p.eliminated.slice() : [], hint: p ? p.hint : '' });
    return undefined;
  }
  $('btn-start').addEventListener('click', () => { BQ.sound('start'); startQuizFlow(); });
  $('btn-back-lobby').addEventListener('click', () => goLobby(true));

  function openQuestion(q) {
    const key = `${q.quiz.id}:${q.index}`;
    if (!firstShownAt[key]) firstShownAt[key] = Date.now();
    cur = { ...q, result: null, shownAt: Date.now() };
    show('view-question');
    renderQuestion();
    $('q-text').focus({ preventScroll: true });
  }

  const STATE = {
    ok: ['✓', '맞힘'], fixed: ['✓', '다시 풀어 고침'], bad: ['✗', '틀림'], try: ['↻', '다시 고르는 중'], none: ['', '아직 안 풂'],
  };
  function stateOf(answers, i) {
    const a = answers[i];
    if (a) return a.correct ? 'ok' : a.repaired ? 'fixed' : 'bad';
    return pending[i] && quiz && answers === myAnswers ? 'try' : 'none';
  }
  const isOX = (q) => q.choices.length === 2 && q.choices[0] === 'O' && q.choices[1] === 'X';
  const answersOf = (c) => (quiz && c.quiz.id === quiz.id ? myAnswers : review && c.quiz.id === review.quiz.id ? review.answers : {});

  function renderQuestion() {
    const { quiz: qz, index, gone, hint, result: res, mode } = cur;
    const q = qz.questions[index];
    const ox = q.choices.length === 2; // 보기가 둘이면 두 칸으로 나란히
    const answers = answersOf(cur);
    $('q-no').textContent = mode === 'practice' ? `다시 풀기 · ${index + 1}번` : `${index + 1} / ${qz.questions.length}`;
    $('q-text').textContent = q.prompt;
    const goal = (qz.objectives || [])[q.objectiveIndex || 0];
    $('q-goal').textContent = goal ? `🎯 ${goal}` : '';
    $('q-hearts').innerHTML = qz.questions.map((_, i) => {
      const st = stateOf(answers, i);
      const label = `${i + 1}번 ${STATE[st][1]}${i === index ? ', 지금 문제' : ''}`;
      return `<li class="h ${st === 'none' ? '' : st} ${i === index ? 'now' : ''}" title="${label}"><span aria-hidden="true">${STATE[st][0] || i + 1}</span><span style="position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden">${label}</span></li>`;
    }).join('');

    const grid = $('q-choices');
    const focused = grid.contains(document.activeElement) ? [...grid.children].indexOf(document.activeElement) : -1;
    grid.className = 'choice-grid mt16' + (ox ? ' ox' : '');
    grid.innerHTML = '';
    q.choices.forEach((choice, ci) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      let cls = `choice c${ci}`, mark = '';
      if (res) {
        if (ci === res.answerIndex) { cls += ' reveal-correct'; mark = '✅ 정답'; }
        else if (ci === res.choiceIndex) { cls += ' picked-wrong'; mark = '❌ 내가 고른 답'; }
        else cls += ' dim';
      } else if (gone.includes(ci)) { cls += ' gone'; mark = '지움'; }
      btn.className = cls;
      btn.disabled = Boolean(res) || gone.includes(ci) || busy;
      const same = ox && choice === ['O', 'X'][ci];
      btn.innerHTML = `${same ? '' : `<span class="key">${ci + 1}</span>`}<span class="txt">${esc(choice)}</span>${mark ? `<span class="mark">${mark}</span>` : ''}`;
      btn.addEventListener('click', () => choose(ci, btn));
      grid.appendChild(btn);
    });
    if (focused >= 0 && !grid.children[focused].disabled) grid.children[focused].focus({ preventScroll: true });

    toggle('q-hint', Boolean(hint) && !res);
    if (hint && !res) {
      const msg = `💡 힌트: ${hint}\n남은 보기에서 한 번 더 골라 봐요!`;
      if ($('q-hint').textContent !== msg) $('q-hint').textContent = msg;
      $('q-hint').style.whiteSpace = 'pre-wrap';
    } else $('q-hint').textContent = '';

    toggle('fb-panel', Boolean(res));
    if (res) renderFeedback(res);
    toggle('btn-quit-practice', mode === 'practice' && !res);
    toggle('btn-speak', BQ.canSpeak());
    $('kbd-tip').textContent = res ? '키보드: 엔터를 누르면 다음으로 가요.'
      : isOX(q) ? '키보드: O 또는 X를 누르면 답을 골라요.' : `키보드: 숫자 1~${q.choices.length}을 누르면 답을 골라요.`;
  }

  function renderFeedback(res) {
    const good = res.correct;
    $('fb-panel').classList.toggle('good', good);
    $('fb-panel').classList.toggle('bad', !good);
    if (cur.mode === 'practice') {
      $('fb-title').textContent = good ? (res.repaired ? '🔧 고쳤어요! 이제 아는 문제예요.' : '✅ 맞았어요!') : '📘 답을 함께 확인해요';
      $('fb-points').textContent = good ? [res.points ? `배움 포인트 +${res.points}` : '', bonusText(res)].filter(Boolean).join(' · ') : '설명을 읽고 나중에 또 풀어 봐요.';
    } else {
      $('fb-title').textContent = good
        ? (res.tries === 2 ? '✅ 힌트를 보고 맞혔어요!' : res.streak >= 3 ? `✅ ${res.streak}번 연속 정답이에요!` : '✅ 정답이에요!')
        : '📘 괜찮아요, 설명을 읽어 봐요';
      const coins = res.reward && res.reward.coins ? `🪙 코인 +${res.reward.coins}` : '';
      $('fb-points').textContent = good ? [res.points ? `배움 포인트 +${res.points}` : '', coins].filter(Boolean).join(' · ')
        : [`나중에 다시 풀어 맞히면 배움 포인트 +${POINTS.repair}`, coins].filter(Boolean).join(' · ');
    }
    $('fb-explain').textContent = res.explanation || '';
    const more = cur.mode === 'practice' ? nextWrong(cur) : -1;
    $('btn-next').textContent = cur.mode === 'practice'
      ? (more >= 0 ? '다음 틀린 문제 ▶' : '목록으로 ▶')
      : (quiz && firstUnanswered() >= quiz.questions.length ? '결과 보기 ▶' : '다음 문제 ▶');
    toggle('btn-list', cur.mode === 'practice' && more >= 0);
  }
  const DECOR = { sand: '모래', snow: '눈', ice: '얼음', glass: '유리', gold: '금', tramp: '트램펄린', fan: '바람', diamond: '다이아몬드', emerald: '에메랄드', ruby: '루비', amethyst: '자수정' };
  function bonusText(res) {
    const out = [];
    if (res.reward && res.reward.qty) out.push(`🪙 코인 +${res.reward.qty}`);
    if (res.bonus) {
      out.push(res.bonus.kind === 'cosmetic' ? '🎁 새 꾸미기 아이템을 얻었어요!'
        : res.bonus.kind === 'decor' ? `🎁 ${DECOR[res.bonus.type] || '장식'} 블록 +${res.bonus.qty}` : `🎁 코인 +${res.bonus.qty}`);
    }
    return out.join(' · ');
  }

  function choose(ci, btn) {
    if (stopped || busy || !cur || cur.result || cur.gone.includes(ci)) return;
    if (Date.now() - cur.shownAt < 350) return; // '다음'을 두 번 눌렀을 때 답이 눌리지 않게
    if (cur.mode === 'practice') submitPractice(ci, btn); else submitAnswer(ci, btn);
  }
  function lock(on) {
    busy = on;
    document.querySelectorAll('#q-choices .choice').forEach((b, i) => { b.disabled = on || Boolean(cur && (cur.result || cur.gone.includes(i))); });
  }
  const reveal = (el) => el.scrollIntoView({ block: el.offsetHeight > innerHeight * 0.8 ? 'start' : 'center' });
  function burst(btn, colors, n) {
    const r = btn.getBoundingClientRect();
    BQ.blockBurst(r.left + r.width / 2, r.top + r.height / 2, colors, n);
  }
  function showOutcome(good, btn, data) {
    BQ.stopSpeak();
    if (good) {
      BQ.sound('correct');
      burst(btn, ['#80e61d', '#ffcf3f', '#6fbf44', '#fff']);
      if (data.points) BQ.floatText(innerWidth / 2 - 40, innerHeight / 3, `+${data.points}`);
    } else BQ.sound('wrong');
    renderQuestion();
    reveal($('fb-panel'));
    $('btn-next').focus({ preventScroll: true });
  }
  function showRetry() {
    BQ.stopSpeak();
    BQ.sound('click');
    cur.shownAt = Date.now(); // 두 번 누른 손가락이 두 번째 기회까지 쓰지 않게
    renderQuestion();
    reveal($('q-hint'));
    const left = document.querySelector('#q-choices .choice:not(:disabled)');
    if (left) left.focus({ preventScroll: true });
  }

  async function submitAnswer(ci, btn) {
    const at = cur;
    lock(true);
    const r = await call('api/answer', {
      quizId: at.quiz.id, questionIndex: at.index, choiceIndex: ci, timeMs: Date.now() - firstShownAt[`${at.quiz.id}:${at.index}`],
    });
    busy = false;
    if (stopped) return;
    if (!r.ok) {
      if (r.status === 0 || r.status >= 500) { if (cur === at) lock(false); toast(r.data.error || '답을 보내지 못했어요. 다시 눌러 주세요.'); return; }
      await recover(at, r.data.error);
      return;
    }
    const d = r.data;
    mergeMe({ points: d.totalPoints, battlePoints: d.battlePoints, streak: d.streak });
    if (d.retry) {
      if (quiz && quiz.id === at.quiz.id) pending[at.index] = { firstChoice: ci, eliminated: d.eliminated || [ci], hint: d.hint };
      if (cur !== at) return;
      at.gone = d.eliminated || [ci];
      at.hint = d.hint || '문제를 천천히 다시 읽어 봐요.';
      showRetry();
      return;
    }
    const answers = answersOf(at);
    answers[at.index] = {
      choiceIndex: ci, correct: d.correct, points: d.points, tries: d.tries || 1,
      firstCorrect: d.correct && d.tries !== 2, repaired: false, answerIndex: d.answerIndex, explanation: d.explanation,
    };
    if (quiz && quiz.id === at.quiz.id) delete pending[at.index];
    me.answered = (me.answered || 0) + 1;
    if (d.correct) { me.correct = (me.correct || 0) + 1; me.bestStreak = Math.max(me.bestStreak || 0, d.streak || 0); }
    if (cur !== at) { if (result) renderResult(); return; }
    at.result = { ...d, choiceIndex: ci };
    showOutcome(d.correct, btn, d);
  }

  // 서버와 화면이 어긋났을 때(이미 푼 문제, 끝난 퀴즈 등): 저장된 풀이를 다시 읽고 이어 간다. 학생이 갇히지 않는다.
  async function recover(at, message) {
    const ok = await loadState('sync');
    if (!ok || stopped) { if (cur === at) lock(false); toast(message || '다시 눌러 주세요.'); return; }
    if (cur !== at) return;
    if (quiz && myAnswers[at.index]) {
      toast('이미 푼 문제예요. 이어서 풀어요!');
      startQuizFlow();
    } else {
      toast(message || '다시 골라 주세요.');
      syncQuestion();
    }
  }
  // 저장된 풀이에 맞춰 지금 문제를 다시 그린다 (문제를 옮기지 않는다)
  function syncQuestion() {
    if (!cur || cur.mode !== 'quest' || cur.result || !quiz || cur.quiz.id !== quiz.id) return;
    cur.quiz = quiz;
    const a = myAnswers[cur.index];
    if (a) cur.result = { ...a, streak: 0 };
    else {
      const p = pending[cur.index];
      cur.gone = p ? p.eliminated.slice() : [];
      cur.hint = p ? p.hint : '';
    }
    renderQuestion();
  }

  // ---------- 다시 풀기 ----------
  const wrongList = (answers) => Object.keys(answers).map(Number).filter((i) => !answers[i].correct && !answers[i].repaired).sort((a, b) => a - b);
  function nextWrong(c) {
    const list = wrongList(answersOf(c)).filter((i) => i !== c.index);
    const after = list.find((i) => i > c.index);
    return after !== undefined ? after : list.length ? list[0] : -1;
  }
  function openPractice(qz, index) {
    if (visible('view-result')) practiceFrom = 'view-result';
    else if (visible('view-lobby')) practiceFrom = 'view-lobby';
    BQ.sound('click');
    openQuestion({ mode: 'practice', quiz: qz, index, gone: [], hint: '' });
  }
  function leavePractice() {
    cur = null;
    if (practiceFrom === 'view-result' && result) { show('view-result'); renderResult(); $('result-title').focus({ preventScroll: true }); }
    else goLobby(true);
  }
  async function submitPractice(ci, btn) {
    const at = cur;
    lock(true);
    const r = await call('api/practice-answer', { quizId: at.quiz.id, questionIndex: at.index, choiceIndex: ci });
    busy = false;
    if (stopped || cur !== at) return;
    if (!r.ok) { lock(false); toast(r.data.error || '답을 보내지 못했어요. 다시 눌러 주세요.'); return; }
    const d = r.data;
    const q = at.quiz.questions[at.index];
    if (!d.correct && !at.gone.length && q.choices.length >= 3) { // 첫 오답은 답을 보여 주지 않고 한 번 더
      const goal = (at.quiz.objectives || [])[q.objectiveIndex || 0];
      at.gone = [ci];
      at.hint = goal ? `이 목표를 떠올려 봐요: ${goal}` : '문제를 천천히 다시 읽어 봐요.';
      showRetry();
      return;
    }
    if (d.correct) {
      mergeMe({ points: d.totalPoints, practiceCount: d.practiceCount, repaired: (me.repaired || 0) + (d.repaired ? 1 : 0) });
      const a = answersOf(at)[at.index];
      if (a && d.repaired) a.repaired = true;
    }
    at.result = { ...d, choiceIndex: ci };
    showOutcome(d.correct, btn, d);
  }
  $('btn-quit-practice').addEventListener('click', leavePractice);
  $('btn-list').addEventListener('click', leavePractice);
  $('btn-next').addEventListener('click', () => {
    if (!cur || !cur.result) return;
    BQ.sound('click');
    if (cur.mode === 'practice') {
      const n = nextWrong(cur);
      if (n >= 0) openQuestion({ mode: 'practice', quiz: cur.quiz, index: n, gone: [], hint: '' });
      else leavePractice();
    } else startQuizFlow();
  });

  // ---------- 결과 · 다시 볼 개념 ----------
  function reviewBlock(qz, answers, ended) {
    const box = document.createElement('div');
    const groups = (qz.objectives || []).map((o, oi) => ({ o, qs: qz.questions.map((q, i) => ({ q, i, a: answers[i] })).filter((x) => (x.q.objectiveIndex || 0) === oi) }));
    const good = groups.filter((g) => g.qs.length && g.qs.every((x) => x.a && (x.a.correct || x.a.repaired)));
    const weak = groups.map((g) => ({ ...g, qs: g.qs.filter((x) => x.a && !x.a.correct && !x.a.repaired) })).filter((g) => g.qs.length);
    const open = qz.questions.map((q, i) => ({ q, i })).filter((x) => !answers[x.i]);

    if (weak.length) {
      const n = weak.reduce((t, g) => t + g.qs.length, 0);
      const sec = document.createElement('div');
      sec.className = 'rv';
      sec.innerHTML = `<h3>📚 다시 볼 개념</h3><p class="muted">다시 풀어 맞히면 한 문제마다 배움 포인트 +${POINTS.repair}!</p>`;
      if (n > 1) {
        const all = document.createElement('button');
        all.type = 'button'; all.className = 'btn go mt8'; all.textContent = `틀린 문제 ${n}개 이어서 다시 풀기 ▶`;
        all.addEventListener('click', () => openPractice(qz, weak[0].qs[0].i));
        sec.appendChild(all);
      }
      for (const g of weak) {
        const h = document.createElement('div');
        h.className = 'rv-obj'; h.textContent = `🎯 ${g.o}`;
        sec.appendChild(h);
        for (const x of g.qs) {
          const item = document.createElement('div');
          item.className = 'rv-item';
          item.innerHTML = `<div class="q">${x.i + 1}번. ${esc(x.q.prompt)}</div>
            <div class="a">정답: <b>${esc(x.q.choices[x.a.answerIndex])}</b>${x.a.explanation ? `<br />${esc(x.a.explanation)}` : ''}</div>`;
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'btn small gold'; b.textContent = '다시 풀기';
          b.setAttribute('aria-label', `${x.i + 1}번 다시 풀기`);
          b.addEventListener('click', () => openPractice(qz, x.i));
          item.appendChild(b);
          sec.appendChild(item);
        }
      }
      box.appendChild(sec);
    }
    if (good.length) {
      const sec = document.createElement('div');
      sec.className = 'rv';
      sec.innerHTML = `<h3>✅ 잘 알고 있어요</h3><ul class="objective-list">${good.map((g) => {
        const fixed = g.qs.filter((x) => x.a.repaired).length;
        return `<li>${esc(g.o)}${fixed ? ` (${fixed}문제는 다시 풀어서 고쳤어요)` : ''}</li>`;
      }).join('')}</ul>`;
      box.appendChild(sec);
    }
    if (ended && open.length) {
      const sec = document.createElement('div');
      sec.className = 'rv';
      sec.innerHTML = `<h3>📝 아직 안 푼 문제</h3><p class="muted">선생님이 퀴즈를 마쳐서 풀지 못한 문제예요. 틀린 것이 아니에요.</p>
        <ul class="objective-list">${open.map((x) => `<li>${x.i + 1}번. ${esc(x.q.prompt)}</li>`).join('')}</ul>`;
      box.appendChild(sec);
    }
    return box;
  }

  // 친구가 아니라 지난번의 나와 견준다 (이 기기에만 저장)
  function growthText(qz, answers) {
    const key = `bq_best_${session.studentId}`;
    let rec = null;
    try { rec = JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* 무시 */ }
    if (!rec || typeof rec !== 'object') rec = {};
    const rounds = Array.isArray(rec.rounds) ? rec.rounds.filter((x) => x && x.id && Number.isFinite(x.pct)) : [];
    const list = Object.values(answers);
    const pct = Math.round((list.filter((a) => a.correct || a.repaired).length / qz.questions.length) * 100);
    const i = rounds.findIndex((x) => x.id === qz.id);
    const prev = rounds[(i < 0 ? rounds.length : i) - 1];
    if (i >= 0) rounds[i] = { id: qz.id, pct: Math.max(rounds[i].pct, pct) }; else if (list.length) rounds.push({ id: qz.id, pct });
    try { localStorage.setItem(key, JSON.stringify({ ...rec, rounds: rounds.slice(-20) })); } catch { /* 무시 */ }
    const line = `맞힌 비율 ${pct}%`;
    if (!prev && pct < 100) return `🌱 ${line} — 여기서부터 한 걸음씩 나아가요.`;
    if (prev && pct > prev.pct) return `🌱 ${line} — 지난 퀴즈보다 ${pct - prev.pct}%p 올랐어요!`;
    return `🌱 ${line} — ${pct === 100 ? '모두 알고 있어요!' : '틀린 문제를 고치면 더 올라가요.'}`;
  }

  function renderResult() {
    if (!result) return;
    const { quiz: qz, answers, ended } = result;
    const list = Object.values(answers);
    const right = list.filter((a) => a.correct).length;
    const fixed = list.filter((a) => a.repaired).length;
    const left = qz.questions.length - list.length;
    $('result-title').textContent = left > 0 ? '퀴즈가 끝났어요' : right + fixed === qz.questions.length ? '🎉 모든 문제를 알게 됐어요!' : '🏁 끝까지 풀었어요!';
    $('result-score').textContent = BQ.fmt(list.reduce((t, a) => t + (a.points || 0) + (a.repaired ? POINTS.repair : 0), 0));
    $('result-detail').textContent = `${qz.title} · ${qz.questions.length}문제 중 ${right}개 맞힘${fixed ? `, ${fixed}개 고침` : ''}${left > 0 ? `, ${left}개 안 풂` : ''}`;
    $('result-growth').textContent = list.length ? growthText(qz, answers) : '';
    $('result-review').replaceChildren(reviewBlock(qz, answers, ended));
    renderClass();
  }
  function showResult(qz, answers, ended) {
    cur = null;
    result = { quiz: qz, answers, ended };
    show('view-result');
    renderResult();
    $('result-title').focus({ preventScroll: true });
    if (Object.keys(answers).length >= qz.questions.length) {
      BQ.sound('levelup');
      BQ.blockBurst(innerWidth / 2, innerHeight / 3, ['#ffcf3f', '#80e61d', '#ffffff', '#6ea0f2'], 50);
    }
  }

  // ---------- 상태 읽기 ----------
  // 'first' 처음 열 때 / 'sync' 저장된 상태가 맞다(끝났으면 끝낸다) / 'merge' 같은 퀴즈의 풀이만 합친다
  async function loadState(mode) {
    const qs = new URLSearchParams({ classId: session.classId, studentId: session.studentId, secret: session.secret || '' });
    const r = await call(`api/student/state?${qs}`);
    if (stopped) return false;
    if (r.status === 401 || r.status === 403 || r.status === 404) {
      stopped = true;
      forgetSession();
      location.href = `./?code=${encodeURIComponent(session.code || '')}&why=seat`; // 첫 화면이 까닭을 알려 준다
      return false;
    }
    if (!r.ok) {
      if (mode === 'first') {
        $('lobby-title').textContent = '아직 연결하지 못했어요';
        $('lobby-msg').textContent = '인터넷을 확인하고 있어요. 저절로 다시 시도할게요.';
        setTimeout(() => { if (!stopped && !me) loadState('first'); }, 4000);
      }
      return false;
    }
    const data = r.data;
    className = data.className || '';
    mapKey = data.mapKey || null;
    solo = Boolean(data.solo);
    if (data.settings) settings = data.settings;
    if (data.leaderboard) board = data.leaderboard;
    if (data.reviewQuiz) review = { quiz: data.reviewQuiz, answers: data.reviewAnswers || {} };
    if (data.student.name && data.student.name !== session.name) { session.name = data.student.name; saveSession(); }
    mergeMe(data.student);
    if (solo) setNet('solo');

    const next = data.activeQuiz;
    if (next && quiz && next.id === quiz.id) {
      quiz = next;
      adoptAnswers(data);
      syncQuestion();
      refreshView();
    } else if (next && mode !== 'merge') {
      quiz = next;
      myAnswers = {}; pending = {};
      adoptAnswers(data);
      if (firstUnanswered() >= quiz.questions.length) showResult(quiz, myAnswers, false); else showIntro();
    } else if (!next && mode === 'sync' && quiz) {
      if (data.reviewQuiz && data.reviewQuiz.id === quiz.id) myAnswers = data.reviewAnswers || myAnswers;
      await closeQuiz(quiz.id);
    } else if (!next && mode === 'first') goLobby(false);
    else refreshView();
    return true;
  }
  function adoptAnswers(data) {
    myAnswers = data.myAnswers || {};
    pending = data.pending || {};
    if (result && quiz && result.quiz.id === quiz.id) result = { ...result, quiz, answers: myAnswers };
  }
  function refreshView() {
    if (visible('view-lobby')) renderLobby();
    else if (visible('view-result')) {
      if (result && review && result.quiz.id === review.quiz.id && !(quiz && quiz.id === review.quiz.id)) result = { ...result, quiz: review.quiz, answers: review.answers };
      renderResult();
    } else renderClass();
  }

  // ---------- 선생님이 시작·수정·마침 ----------
  let lastLaunch = null;
  async function onLaunched({ quiz: q, launchId }) {
    if (stopped || !q || !q.id) return;
    if (launchId && launchId === lastLaunch) return;
    if (quiz && quiz.id === q.id) { // 같은 퀴즈가 다시 온 것 — 풀던 화면을 건드리지 않는다
      lastLaunch = launchId || lastLaunch;
      return;
    }
    lastLaunch = launchId || null;
    if (quiz && Object.keys(myAnswers).length) review = { quiz, answers: myAnswers };
    quiz = q;
    pending = {};
    myAnswers = review && review.quiz.id === q.id ? review.answers : {};
    if (review && review.quiz.id === q.id) review = null;
    await loadState('merge'); // 전에 풀던 퀴즈면 저장된 풀이를 이어받는다
    if (stopped || !quiz || quiz.id !== q.id || (cur && cur.mode === 'quest' && cur.quiz.id === q.id)) return;
    BQ.sound('start');
    if (firstUnanswered() >= quiz.questions.length) { toast('이미 다 푼 퀴즈예요. 결과를 보여 줄게요.'); showResult(quiz, myAnswers, false); }
    else showIntro();
  }
  async function closeQuiz(quizId) {
    if (!quiz || quiz.id !== quizId) return;
    let done = { quiz, answers: myAnswers };
    const retrying = Object.keys(pending).length > 0;
    quiz = null;
    pending = {};
    lastLaunch = null;
    if (Object.keys(done.answers).length) review = done;
    if (cur && cur.mode === 'practice') { // 복습 중이면 그대로 두고, 돌아갈 결과 화면만 바꾼다
      if (result && result.quiz.id === quizId) result = { ...done, ended: true };
      return;
    }
    toast('선생님이 퀴즈를 마쳤어요.');
    if (retrying) { // 다시 고르던 문제는 푼 문제로 정리된다 — 그 기록을 받아 결과에 함께 보여준다
      if (cur) lock(true);
      await loadState('merge');
      busy = false;
      if (stopped || quiz) return; // 그 사이 새 퀴즈가 시작됐다
      if (review && review.quiz.id === quizId) done = review;
    }
    if (Object.keys(done.answers).length) showResult(done.quiz, done.answers, true); else goLobby(false);
  }
  async function onUpdated({ quiz: q }) { // 선생님이 문항을 고쳤다: 풀던 자리는 그대로, 내용과 채점만 새로 받는다
    if (stopped || !q) return;
    const active = quiz && quiz.id === q.id;
    if (active) quiz = q;
    if (cur && cur.quiz.id === q.id) cur.quiz = q;
    if (active) syncQuestion();
    if (active || (review && review.quiz.id === q.id)) {
      if (cur && !cur.result) toast('선생님이 문제를 고쳤어요.');
      await loadState('merge');
    }
  }

  // ---------- 연결 상태 ----------
  const net = { status: DEMO ? 'connecting' : 'connected', timer: null };
  let peers = null, peerTimer = null, peerOk = false;
  function setNet(status) {
    if (stopped) return;
    if (solo) status = 'solo';
    const before = net.status;
    net.status = status;
    const el = $('net-status');
    clearTimeout(net.timer);
    const text = {
      connecting: '🌐 친구들과 연결하는 중이에요…',
      reconnecting: DEMO ? '🔄 연결이 끊겨서 다시 잇고 있어요. 문제는 계속 풀 수 있어요.' : '🔄 연결이 끊겨서 다시 잇고 있어요. 잠시만 기다려 주세요.',
      offline: '⚠️ 지금은 친구들과 연결되지 않았어요. 열려 있는 문제는 그대로 풀 수 있어요.',
      solo: '🧑‍🚀 혼자 체험하는 중이에요. 연습 퀴즈를 마음껏 풀어 봐요.',
    }[status];
    el.classList.toggle('ok', status === 'connected' || status === 'solo');
    if (status === 'connected') {
      if (before === 'connected') return;
      el.textContent = '✅ 연결됐어요!';
      toggle('net-status', true);
      net.timer = setTimeout(() => toggle('net-status', false), 3000);
    } else if (text) {
      if (el.textContent !== text) el.textContent = text;
      toggle('net-status', true);
    }
    updatePeerNotice();
    if (visible('view-lobby') && me) renderLobby();
  }
  // 코드를 잘못 적으면 빈 방에 혼자 있게 된다 — 6초 동안 아무도 없으면 알려 준다 (맨 먼저 온 학생일 수도 있다)
  function updatePeerNotice() {
    const alone = DEMO && !solo && net.status === 'connected' && peers && !peers.teacher && !peers.students && !quiz && !peerOk;
    if (!alone) { clearTimeout(peerTimer); peerTimer = null; toggle('peer-notice', false); return; }
    if (!peerTimer) {
      peerTimer = setTimeout(() => {
        $('peer-msg').textContent = `코드 ${session.code} 방에 아직 아무도 없어요. 제일 먼저 왔을 수도 있고, 코드가 다를 수도 있어요. 코드가 맞는지 볼까요?`;
        toggle('peer-notice', true);
      }, 6000);
    }
  }
  $('btn-recode').addEventListener('click', () => { location.href = './?code='; });
  $('btn-peer-ok').addEventListener('click', () => { peerOk = true; updatePeerNotice(); });

  // ---------- 읽어 주기 ----------
  function readAloud() {
    if (window.speechSynthesis && window.speechSynthesis.speaking) { BQ.stopSpeak(); return; }
    if (!cur) return;
    const q = cur.quiz.questions[cur.index];
    if (cur.result) BQ.speak(`${cur.result.correct ? '정답이에요.' : `정답은 ${q.choices[cur.result.answerIndex]}.`} ${cur.result.explanation || ''}`);
    else {
      const list = q.choices.length === 2 ? '' : q.choices.map((c, i) => (cur.gone.includes(i) ? '' : `${i + 1}번, ${c}.`)).join(' ');
      BQ.speak(`${cur.hint ? `힌트. ${cur.hint}. ` : ''}${q.prompt} ${list}`);
    }
  }
  $('btn-speak').addEventListener('click', readAloud);
  addEventListener('bq-voices', () => toggle('btn-speak', BQ.canSpeak()));

  // ---------- 키보드 ----------
  addEventListener('keydown', (e) => {
    if (overlay) {
      if (e.key === 'Escape') closeOverlay();
      else if (e.key === 'Tab') { // 창 안에서만 옮겨 다닌다
        const list = [...$(overlay).querySelectorAll('button')];
        const i = list.indexOf(document.activeElement);
        e.preventDefault();
        list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
      }
      return;
    }
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return; } // 꾹 눌러도 한 번만
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !cur || !visible('view-question')) return;
    const q = cur.quiz.questions[cur.index];
    const n = q.choices.length;
    const k = e.key.toLowerCase();
    let ci = /^[1-4]$/.test(k) ? Number(k) - 1 : -1;
    if (isOX(q) && (k === 'o' || e.code === 'KeyO')) ci = 0;
    if (isOX(q) && (k === 'x' || e.code === 'KeyX')) ci = 1;
    if (ci >= 0 && ci < n && !cur.result) {
      const btn = $('q-choices').children[ci];
      if (!btn.disabled) { e.preventDefault(); btn.click(); }
    }
  });

  // ---------- 실시간 ----------
  const socket = io();
  let everConnected = false;
  socket.on('connect', () => {
    socket.emit('join', {
      classId: session.classId, role: 'student',
      studentId: session.studentId, secret: session.secret, mode: 'classic',
    });
    if (!DEMO) {
      setNet('connected');
      if (everConnected) loadState('sync'); // 끊긴 사이에 시작하거나 끝난 퀴즈를 따라잡는다
    }
    everConnected = true;
  });
  socket.on('disconnect', () => { if (!DEMO) setNet('reconnecting'); });
  socket.on('net:status', ({ status }) => setNet(status));
  socket.on('room:peers', (p) => {
    peers = p; updatePeerNotice();
    if (visible('view-lobby') && me) renderLobby();
  });
  socket.on('quiz:launched', onLaunched);
  socket.on('quiz:updated', onUpdated);
  socket.on('quiz:closed', ({ quizId }) => closeQuiz(quizId));
  socket.on('class:settings', (d) => {
    if (!d || !d.settings) return;
    settings = d.settings;
    renderClass();
    if (d.className && !solo) { className = d.className; renderTop(); }
  });
  socket.on('world:map', (d) => { if (d && d.mapKey) mapKey = d.mapKey; });
  socket.on('leaderboard:update', (data) => {
    if (!data || !Array.isArray(data.rankings)) return;
    board = data;
    renderClass();
    // 내 포인트: 서버에서는 순위표 값, 정적 사이트에서는 이 기기의 풀이가 기준이다
    const mine = !DEMO && board.rankings.find((r) => r.id === session.studentId);
    if (mine && me) mergeMe({ points: mine.points, correct: mine.correct, repaired: mine.repaired });
  });
  socket.on('student:renamed', (d) => {
    const name = BQCore.cleanName(d && d.name);
    if (!name) return;
    session.name = name;
    saveSession();
    renderTop();
    toast(`선생님이 닉네임을 바꿨어요: ${name}`);
  });
  socket.on('student:kicked', () => {
    if (stopped) return;
    stopped = true;
    BQ.stopSpeak();
    forgetSession();
    openOverlay('kick-overlay');
    if (socket.close) socket.close();
  });
  $('btn-home').addEventListener('click', () => { location.href = './'; });
  // 저장 공간이 없으면 기록이 이 창에만 남는다 — 모르고 닫지 않게 한 번 알려 준다
  const storageFull = () => toast('💾 이 기기에 저장할 자리가 없어요. 오늘은 이 창을 닫지 말고 선생님께 말해 주세요.');
  addEventListener('bq-storage', storageFull);
  if (window.bqStorageFull) storageFull();

  renderTop();
  if (DEMO) setNet('connecting');
  loadState('first');
})();
