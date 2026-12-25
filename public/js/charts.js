// 교사 화면용 가벼운 차트 (외부 라이브러리 없음)
// 상태는 언제나 색 + 기호 + 글로 함께 보여준다. 글자는 14px 이상.
(function () {
  const C = (window.BQCharts = {});

  const PAL = {
    series1: '#2a78d6', // 기본 막대 색
    status: { good: '#0ca30c', warning: '#fab219', serious: '#ec835a', few: '#9db7d5', none: '#c3c2b7' },
  };
  C.PAL = PAL;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (v) => `${Math.round(v * 100)}%`;
  C.pct = pct;

  // 풀이 상태 → 기호·설명 (실시간 표, 결과 표, 범례가 함께 쓴다)
  C.CELLS = {
    first: { sym: '○', label: '한 번에 정답' },
    hint: { sym: '△', label: '힌트 보고 정답' },
    fixed: { sym: '↺', label: '틀렸지만 복습으로 고침' },
    wrong: { sym: '✕', label: '오답' },
    trying: { sym: '…', label: '힌트 보고 다시 푸는 중' },
    none: { sym: '·', label: '아직 안 풂' },
  };
  C.cellState = (a, trying) => (!a ? (trying ? 'trying' : 'none') : a.firstCorrect ? 'first' : a.repaired ? 'fixed' : a.correct ? 'hint' : 'wrong');

  // ---------- 가로 막대 ----------
  // items: [{label, value(0~1|null), sub}]. detail이 있으면 줄마다 버튼이 되고 아래에 자세한 내용을 편다.
  C.bars = function (el, { items, detail }) {
    if (!items.length) { el.innerHTML = '<div class="t-empty">자료가 없어요.</div>'; return; }
    el.innerHTML = items.map((it, i) => {
      const body = `
        <span class="bar-label">${esc(it.label)}</span>
        <span class="bar-track">${it.value == null ? '' : `<span class="bar-fill" style="width:${Math.max(1, Math.round(it.value * 100))}%"></span>`}</span>
        <span class="bar-value">${it.value == null ? '응답 없음' : `${pct(it.value)}${C.low(it.value) ? ' <b title="60% 미만">!</b>' : ''}`}</span>
        ${it.sub ? `<span class="bar-sub">${esc(it.sub)}</span>` : ''}`;
      return detail
        ? `<div class="bar-item"><button type="button" class="bar-row" data-i="${i}" aria-expanded="false">${body}</button><div class="bar-detail hidden"></div></div>`
        : `<div class="bar-item"><div class="bar-row">${body}</div></div>`;
    }).join('');
    if (!detail) return;
    el.querySelectorAll('button.bar-row').forEach((btn) => btn.addEventListener('click', () => {
      const box = btn.nextElementSibling;
      const open = box.classList.contains('hidden');
      if (open && !box.innerHTML) box.innerHTML = detail(Number(btn.dataset.i));
      box.classList.toggle('hidden', !open);
      btn.setAttribute('aria-expanded', String(open));
    }));
  };

  // 한 문항에서 처음 고른 답의 분포
  C.choices = function (q) {
    const max = Math.max(1, ...q.choiceCounts);
    return `<p class="q-text">${esc(q.prompt)}</p>
      <ul class="choice-dist">${q.choices.map((c, i) => `
        <li class="${i === q.answerIndex ? 'ok' : ''}">
          <span class="cd-text">${i === q.answerIndex ? '<b>정답 ○</b> ' : ''}${q.choices.length === 2 ? '' : `${i + 1}. `}${esc(c)}</span>
          <span class="cd-bar"><span style="width:${Math.round((q.choiceCounts[i] / max) * 100)}%"></span></span>
          <span class="cd-n">${q.choiceCounts[i]}명</span>
        </li>`).join('')}</ul>
      ${q.explanation ? `<p><b>해설</b> ${esc(q.explanation)}</p>` : ''}
      <p class="t-hint">처음 고른 답 기준 · 푼 학생 ${q.answered}명${q.avgTimeMs ? ` · 평균 ${Math.round(q.avgTimeMs / 1000)}초` : ''}${q.repaired ? ` · ${q.repaired}명은 복습으로 고쳤어요` : ''}</p>`;
  };

  // ---------- 도넛 ----------
  // slices: [{label, value, color, symbol}]
  C.donut = function (el, { slices, centerTop, centerBottom }) {
    const total = slices.reduce((t, s) => t + s.value, 0);
    const size = 190, c = size / 2, rr = 68, thick = 30, len = 2 * Math.PI * rr;
    let at = 0;
    const arcs = slices.filter((s) => s.value).map((s) => {
      const part = (s.value / total) * len;
      const gap = s.value === total ? 0 : 2; // 조각 사이 간격
      const arc = `<circle cx="${c}" cy="${c}" r="${rr}" fill="none" stroke="${s.color}" stroke-width="${thick}" stroke-dasharray="${Math.max(1, part - gap)} ${len}" stroke-dashoffset="${-at}" transform="rotate(-90 ${c} ${c})"/>`;
      at += part;
      return arc;
    }).join('');
    el.innerHTML = `<div class="donut">
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${esc(slices.map((s) => `${s.label} ${s.value}명`).join(', '))}">
        ${arcs || `<circle cx="${c}" cy="${c}" r="${rr}" fill="none" stroke="#e1e0d9" stroke-width="${thick}"/>`}
        <text x="${c}" y="${c}" text-anchor="middle" font-size="26" font-weight="700" fill="#0b0b0b">${esc(centerTop || total)}</text>
        <text x="${c}" y="${c + 22}" text-anchor="middle" font-size="14" fill="#52514e">${esc(centerBottom || '')}</text>
      </svg>
      <ul>${slices.map((s) => `<li><span class="sw" style="background:${s.color}" aria-hidden="true">${esc(s.symbol)}</span> ${esc(s.label)} <b>${s.value}명</b></li>`).join('')}</ul>
    </div>`;
  };

  // ---------- 학생 × 문항 표 ----------
  // rows: [{label, online, score, cells:[상태]}], foot: [글]
  C.matrix = function (el, { rows, cols, foot, onCol }) {
    if (!rows.length) { el.innerHTML = '<div class="t-empty">아직 들어온 학생이 없어요.</div>'; return; }
    el.innerHTML = `<div class="table-scroll" tabindex="0" role="region" aria-label="학생별 풀이 표"><table class="matrix">
      <thead><tr><th scope="col" class="stick">학생</th>${cols.map((c, i) => `<th scope="col">${onCol ? `<button type="button" data-c="${i}" aria-label="${esc(c)}번 문제 보기">${esc(c)}</button>` : esc(c)}</th>`).join('')}<th scope="col">점수</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><th scope="row" class="stick">${r.online == null ? '' : `<span class="dot ${r.online ? 'on' : ''}" title="${r.online ? '접속 중' : '나감'}"></span> `}${esc(r.label)}${r.online === false ? ' <small>(나감)</small>' : ''}</th>${
        r.cells.map((s, i) => `<td class="c-${s}" title="${esc(`${r.label} · ${cols[i]}번 · ${C.CELLS[s].label}`)}"><span aria-label="${C.CELLS[s].label}" role="img">${C.CELLS[s].sym}</span></td>`).join('')}<td class="pts">${esc(r.score)}</td></tr>`).join('')}</tbody>
      ${foot ? `<tfoot><tr><th scope="row" class="stick">우리 반 정답률</th>${foot.map((f) => `<td>${esc(f)}</td>`).join('')}<td></td></tr></tfoot>` : ''}
    </table></div>
    <ul class="legend">${Object.entries(C.CELLS).map(([k, v]) => `<li><span class="c-${k}" aria-hidden="true">${v.sym}</span> ${v.label}</li>`).join('')}</ul>`;
    if (onCol) el.querySelectorAll('th button').forEach((b) => b.addEventListener('click', () => onCol(Number(b.dataset.c))));
  };

  // ---------- 학생 × 목표 표 ----------
  // 답한 문항이 2개보다 적으면 판단하지 않는다
  C.MIN_ANSWERS = 2;
  // 화면에 보이는 반올림한 숫자와 표시가 어긋나지 않게 같은 값으로 가른다
  C.low = (rate) => Math.round(rate * 100) < 60;
  C.level = (o) => {
    if (o.answered < C.MIN_ANSWERS || o.rate == null) return 'few';
    const p = Math.round(o.rate * 100);
    return p >= 80 ? 'good' : p >= 50 ? 'mid' : 'low';
  };
  C.LEVELS = { good: ['○', '잘 알아요 (80% 이상)'], mid: ['△', '조금 더 (50~79%)'], low: ['!', '도움 필요 (50% 미만)'], few: ['자료 부족', '답한 문항이 2개 미만'] };
  C.objectiveTable = function (el, { students, objectives, plain }) {
    if (!students.length) { el.innerHTML = '<div class="t-empty">아직 들어온 학생이 없어요.</div>'; return; }
    el.innerHTML = `<div class="table-scroll" ${plain ? '' : 'tabindex="0" role="region" aria-label="학생별 학습목표 표"'}><table class="matrix objective">
      <thead><tr><th scope="col" class="stick">학생</th>${objectives.map((o, i) => `<th scope="col" title="${esc(o)}">목표 ${i + 1}</th>`).join('')}</tr></thead>
      <tbody>${students.map((s) => `<tr><th scope="row" class="stick">${esc(s.name)}</th>${s.objectives.map((o) => {
        const lv = C.level(o);
        return `<td class="l-${lv}" title="${lv === 'few' ? `답한 문항 ${o.answered}개` : pct(o.rate)}">${C.LEVELS[lv][0]}${lv === 'few' ? '' : ` <small>${pct(o.rate)}</small>`}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table></div>
      ${plain ? '' : `<ul class="legend">${Object.values(C.LEVELS).slice(0, 3).map(([s, l]) => `<li><b>${s}</b> ${l}</li>`).join('')}<li>한 목표에서 2문항 이상 풀어야 표시돼요</li></ul>
      <ol class="obj-list">${objectives.map((o) => `<li>${esc(o)}</li>`).join('')}</ol>`}`;
  };

  // ---------- 숫자 타일 ----------
  C.statTile = ({ label, value, sub }) => `<div class="stat"><div class="stat-l">${esc(label)}</div><div class="stat-v">${esc(value)}</div>${sub ? `<div class="stat-s">${esc(sub)}</div>` : ''}</div>`;
})();
