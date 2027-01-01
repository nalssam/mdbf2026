// BlockQuest 공통 테마 헬퍼: 픽셀 텍스처, 복셀 아바타, 파티클 효과, 효과음·배경음
(function () {
  const BQ = (window.BQ = {});

  // ---------- 화면·소리 설정 (이 기기에 저장, 모든 페이지 공용) ----------
  // 저장한 항목만 bq_settings에 남긴다 — 움직임 줄이기는 고르기 전까지 기기 설정을 따라간다.
  const calmQuery = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  function savedSettings() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem('bq_settings') || 'null'); } catch { /* 무시 */ }
    return d && typeof d === 'object' ? d : {};
  }
  function readSettings() {
    const d = savedSettings();
    let oldMuted = false;
    try { oldMuted = localStorage.getItem('bq_muted') === '1'; } catch { /* 무시 */ }
    const sens = Number(d.sensitivity);
    return {
      reduceMotion: typeof d.reduceMotion === 'boolean' ? d.reduceMotion : Boolean(calmQuery && calmQuery.matches),
      bigText: d.bigText === true,
      sensitivity: sens > 0 ? Math.min(2, Math.max(0.5, sens)) : 1,
      leftHanded: d.leftHanded === true,
      sound: typeof d.sound === 'boolean' ? d.sound : !oldMuted,
    };
  }
  let settings = readSettings();
  function applySettings() {
    const c = document.documentElement.classList;
    c.toggle('bq-calm', settings.reduceMotion);
    c.toggle('bq-big', settings.bigText);
    c.toggle('bq-left', settings.leftHanded);
    if (settings.reduceMotion) particles = [];
    musicApplyMute();
    if (sfxBus) sfxBus.gain.setTargetAtTime(settings.sound ? 0.5 : 0, audioCtx.currentTime, 0.02); // 울리던 소리도 바로 끈다
    window.dispatchEvent(new CustomEvent('bq-settings', { detail: { ...settings } }));
  }
  BQ.settings = {
    get() { return { ...settings }; },
    set(patch) {
      const next = savedSettings();
      for (const k of ['reduceMotion', 'bigText', 'sensitivity', 'leftHanded', 'sound']) {
        if (patch && patch[k] !== undefined) next[k] = patch[k];
      }
      try {
        localStorage.setItem('bq_settings', JSON.stringify(next));
        if (typeof next.sound === 'boolean') localStorage.setItem('bq_muted', next.sound ? '0' : '1');
        settings = readSettings();
      } catch { settings = { ...settings, ...patch }; } // 저장이 막힌 브라우저에서도 지금 화면에는 적용한다
      applySettings();
      return BQ.settings.get();
    },
  };
  if (calmQuery && calmQuery.addEventListener) calmQuery.addEventListener('change', () => { settings = readSettings(); applySettings(); });
  addEventListener('storage', (e) => { if (e.key === 'bq_settings') { settings = readSettings(); applySettings(); } });

  // 움직임 줄이기: 어느 페이지에서든 CSS 애니메이션을 멈춘다
  const calmStyle = document.createElement('style');
  calmStyle.textContent = `
    html.bq-calm *, html.bq-calm *::before, html.bq-calm *::after {
      animation-duration: 0.01ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important; scroll-behavior: auto !important;
    }
    html.bq-calm .cloud { left: var(--calm-x, 0); }`;
  (document.head || document.documentElement).appendChild(calmStyle);

  // ---------- 시드 랜덤 (텍스처가 매번 같게 보이도록) ----------
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- 픽셀 텍스처 생성 ----------
  function makeTile(size, painter, seed) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    painter(ctx, size, mulberry32(seed));
    return c.toDataURL();
  }

  function noiseFill(ctx, size, rnd, colors) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  BQ.applyTextures = function () {
    const dirt = makeTile(16, (ctx, s, r) => noiseFill(ctx, s, r, ['#8a5a2b', '#7c4f24', '#6b4423', '#94633a']), 7);
    const grass = makeTile(16, (ctx, s, r) => {
      noiseFill(ctx, s, r, ['#6fbf44', '#63b33a', '#57a531', '#7bcc50']);
    }, 21);
    const plank = makeTile(16, (ctx, s, r) => {
      noiseFill(ctx, s, r, ['#b8945f', '#b08b57', '#ab8752', '#bd9a66']);
      ctx.fillStyle = '#93714a';
      ctx.fillRect(0, 3, s, 1); ctx.fillRect(0, 8, s, 1); ctx.fillRect(0, 13, s, 1);
    }, 33);
    const stone = makeTile(16, (ctx, s, r) => noiseFill(ctx, s, r, ['#8f8f8f', '#868686', '#7c7c7c', '#989898']), 44);
    const root = document.documentElement.style;
    root.setProperty('--tex-dirt', `url(${dirt})`);
    root.setProperty('--tex-grass', `url(${grass})`);
    root.setProperty('--tex-plank', `url(${plank})`);
    root.setProperty('--tex-stone', `url(${stone})`);
  };

  // ---------- 복셀 아바타 (8x8 픽셀 얼굴) ----------
  // 각 아바타: 팔레트 + 8행 문자열 그리드
  const AVATARS = {
    dino: { // 초록 공룡 — 3D 캐릭터와 같은 볏·주둥이
      label: '초록 공룡',
      pal: { l: '#8fc651', j: '#2f8f6b', i: '#fdf3dc', n: '#5b3a24', e: '#1d1a16', c: '#f2a08c' },
      grid: ['lljjjjll', 'llljjlll', 'llllllll', 'lellllel', 'lellllel', 'ciiiiiic', 'liinniil', 'lliiiill'],
    },
    explorer: { // 탐험가 — 금색 머리띠
      label: '탐험가',
      pal: { s: '#f3c9a1', h: '#7a4b2a', g: '#f2b832', r: '#c8433c', e: '#1d1a16', c: '#f2a08c', m: '#9c5a3c' },
      grid: ['hhhhhhhh', 'hhhhhhhh', 'gggrrggg', 'ssssssss', 'sesssses', 'cessssec', 'sssmmsss', 'ssssssss'],
    },
    pig: {
      label: '돼지',
      pal: { p: '#f0a3a3', P: '#eb9494', n: '#d97b7b', b: '#101010' },
      grid: ['pPpppPpp', 'PppPppPp', 'pbppppbp', 'pbppppbp', 'ppnnnnpp', 'ppnbbnpp', 'ppnnnnpp', 'pPppppPp'],
    },
    zombie: {
      label: '좀비',
      pal: { g: '#6fae61', G: '#63a055', d: '#4a7d40', b: '#101010' },
      grid: ['dGgggGdg', 'gGgGgGgG', 'gbGggGbg', 'gbggggbg', 'gGgggGgG', 'ggbbbbgg', 'gGgbbgGg', 'ggggGggg'],
    },
    bones: {
      label: '뼈다귀',
      pal: { w: '#d9d9d9', W: '#cccccc', d: '#a8a8a8', b: '#333333' },
      grid: ['wWwwwWww', 'WwwWwwWw', 'wbwwwwbw', 'wbwwwwbw', 'wWwddwWw', 'wbbbbbbw', 'wWwwwwWw', 'wwwWwwww'],
    },
    fox: {
      label: '여우',
      pal: { o: '#e8863a', O: '#de7c30', w: '#ffffff', b: '#101010', n: '#333333' },
      grid: ['oboooobo', 'oOooooOo', 'oboOOobo', 'oOooooOo', 'owwwwwwo', 'owbwwbwo', 'owwnnwwo', 'oowwwwoo'],
    },
    robot: {
      label: '로봇',
      pal: { s: '#9aa5b1', S: '#8b96a3', c: '#37e0e0', d: '#5a6470', b: '#101010' },
      grid: ['dssssssd', 'sSssssSs', 'sccccccs', 'sccccccs', 'sSssssSs', 'sdbbbbds', 'sSssssSs', 'dssssssd'],
    },
    cat: { // 보라 고양이
      label: '보라 고양이',
      pal: { v: '#a98fdc', k: '#2b2540', i: '#fdf3dc', n: '#5b3a24', e: '#1d1a16', c: '#f2a08c' },
      grid: ['kvvvvvvk', 'kkvvvvkk', 'vvvvvvvv', 'vevvvvev', 'vevvvvev', 'cviiiivc', 'vvinnivv', 'vvviivvv'],
    },
  };
  BQ.AVATARS = AVATARS;

  BQ.drawAvatar = function (canvas, name, size) {
    const av = AVATARS[window.BQCore ? window.BQCore.avatarKey(name) : name] || AVATARS.explorer;
    const px = 8;
    size = size || canvas.width || 64;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const cell = size / px;
    for (let y = 0; y < px; y++) {
      const row = av.grid[y] || '';
      for (let x = 0; x < px; x++) {
        const ch = row[x];
        ctx.fillStyle = av.pal[ch] || av.pal[Object.keys(av.pal)[0]];
        ctx.fillRect(Math.floor(x * cell), Math.floor(y * cell), Math.ceil(cell), Math.ceil(cell));
      }
    }
  };

  BQ.avatarDataURL = function (name, size) {
    const c = document.createElement('canvas');
    BQ.drawAvatar(c, name, size || 64);
    return c.toDataURL();
  };

  // ---------- 구름 배경 ----------
  BQ.buildWorld = function () {
    if (document.querySelector('.world-bg')) return;
    const bg = document.createElement('div');
    bg.className = 'world-bg';
    for (let i = 0; i < 5; i++) {
      const cl = document.createElement('div');
      cl.className = 'cloud';
      cl.style.top = 6 + i * 11 + '%';
      cl.style.animationDuration = 40 + i * 17 + 's';
      cl.style.animationDelay = -i * 13 + 's';
      cl.style.setProperty('--calm-x', 4 + i * 20 + '%'); // 움직임 줄이기에서는 제자리에 둔다
      cl.style.transform = `scale(${0.7 + (i % 3) * 0.3})`;
      bg.appendChild(cl);
    }
    const ground = document.createElement('div');
    ground.className = 'ground';
    bg.appendChild(ground);
    document.body.prepend(bg);
    BQ.applyTextures();
  };

  // ---------- 파티클 효과 (블록 파괴/XP 오브) ----------
  let fxCanvas, fxCtx, particles = [];
  function ensureFx() {
    if (fxCanvas) return;
    fxCanvas = document.createElement('canvas');
    fxCanvas.id = 'fx-canvas';
    document.body.appendChild(fxCanvas);
    fxCtx = fxCanvas.getContext('2d');
    const resize = () => { fxCanvas.width = innerWidth; fxCanvas.height = innerHeight; };
    addEventListener('resize', resize);
    resize();
  }
  // 조각이 있을 때만 그린다 (태블릿 배터리)
  let fxRunning = false;
  function fxLoop() {
    fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
    particles = particles.filter((p) => p.life > 0);
    if (!particles.length) { fxRunning = false; return; }
    for (const p of particles) {
      p.x += p.vx; p.y += p.vy; p.vy += p.g; p.life -= 1;
      fxCtx.globalAlpha = Math.max(p.life / p.maxLife, 0);
      fxCtx.fillStyle = p.color;
      fxCtx.fillRect(p.x, p.y, p.size, p.size);
    }
    fxCtx.globalAlpha = 1;
    requestAnimationFrame(fxLoop);
  }

  BQ.blockBurst = function (x, y, colors, count) {
    if (settings.reduceMotion) return;
    ensureFx();
    colors = colors || ['#6fbf44', '#8a5a2b', '#ffcf3f'];
    for (let i = 0; i < (count || 26); i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 5;
      particles.push({
        x, y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 3,
        g: 0.25,
        size: 4 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 40 + Math.random() * 20,
        maxLife: 60,
      });
    }
    if (!fxRunning) { fxRunning = true; requestAnimationFrame(fxLoop); }
  };

  BQ.floatText = function (x, y, text, color) {
    const el = document.createElement('div');
    el.className = 'float-pts';
    el.textContent = text;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    if (color) el.style.color = color;
    if (settings.reduceMotion) el.style.setProperty('animation', 'none', 'important'); // 떠오르지 않고 잠깐 보였다 사라진다
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  };

  // ---------- 효과음 (WebAudio로 그 자리에서 만든다 — 소리 파일 없음) ----------
  // 한 소리 = 층 몇 개: '탁' 하는 시작(잡음) + 음높이가 있는 몸통 + 잦아드는 꼬리.
  // 층: [음색, 처음Hz, 끝Hz, 시작초, 길이초, 크기, 필터, 필터 처음Hz, 필터 끝Hz, 커지는 시간초]
  let audioCtx = null, sfxBus = null, noiseBuf = null;
  // iOS/크롬은 사용자 제스처 전에는 오디오를 잠근다 — 첫 터치에서 해제
  BQ.unlockAudio = function () {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state !== 'running') audioCtx.resume().then(musicKick).catch(() => { /* 무시 */ });
      else musicKick(); // 이미 해제됨 — 대기 중인 배경음이 있으면 시작
    } catch { /* 무시 */ }
  };
  // 첫 손길 전에는 소리를 만들지 않는다. 잠긴 동안 온 소리가 한꺼번에 터지지 않게 방금 만진 때만 잠금을 푼다
  let touchedAt = -Infinity;
  for (const ev of ['pointerdown', 'touchend', 'keydown', 'click']) {
    addEventListener(ev, () => {
      touchedAt = performance.now();
      if (settings.sound && (!audioCtx || audioCtx.state !== 'running')) BQ.unlockAudio();
    }, { capture: true, passive: true });
  }

  const N = (f, at, dur, vol, wave = 'square') => [wave, f, f, at, dur, vol, 'lowpass', 3200, 1600, 0.004]; // 짧은 음 하나
  const tune = (fs, step, dur, last, vol, wave) => fs.map((f, i) => N(f, i * step, i === fs.length - 1 ? last : dur, vol, wave));
  // 총소리: 단계가 오를수록 몸통이 낮고 길어지며 불길 소리가 커진다
  const shot = (hi, lo, dur, fire) => [
    ['noise', 0, 0, 0, 0.035, 0.5, 'bandpass', 2600, 1400],
    ['triangle', hi, lo, 0, dur, 0.62, 'lowpass', 3000, 700],
    ['sine', lo * 1.6, lo * 0.55, 0, dur * 1.1, 0.5],
    ['noise', 0, 0, 0.012, dur * 1.7, fire, 'bandpass', 1500, 380, 0.018],
  ];
  // 이름: [크기, 층들, 음높이 흔들림(되풀이해도 기계처럼 들리지 않게)]
  const SOUNDS = {
    correct: [1.1, tune([523, 659, 784], 0.1, 0.13, 0.24, 0.16)],
    wrong: [1, [N(196, 0, 0.2, 0.3, 'triangle'), N(147, 0.13, 0.28, 0.34, 'triangle')]],
    click: [1.5, [N(700, 0, 0.045, 0.1), ['noise', 0, 0, 0, 0.012, 0.1, 'bandpass', 2400, 1800]]],
    levelup: [1.1, tune([523, 587, 659, 784, 1047], 0.09, 0.14, 0.26, 0.15)],
    start: [1.1, tune([392, 523], 0.15, 0.16, 0.26, 0.16)],
    coin: [1, tune([988, 1319], 0.07, 0.08, 0.24, 0.13)],
    pickup: [1, tune([880, 1175], 0.06, 0.08, 0.14, 0.13)],
    crown: [1, tune([523, 659, 784, 1047], 0.1, 0.13, 0.36, 0.16)],
    reward: [1, tune([784, 988, 1175, 1568], 0.07, 0.1, 0.26, 0.14)],
    chicken: [1, tune([1047, 1319, 1175], 0.08, 0.06, 0.09, 0.12)],
    pig: [1, tune([150, 120], 0.09, 0.11, 0.14, 0.26, 'sawtooth')],
    teleport: [1, [...tune([880, 587, 880, 1175], 0.06, 0.09, 0.18, 0.2, 'sine'), ['noise', 0, 0, 0, 0.3, 0.12, 'bandpass', 600, 2600, 0.1]]],
    bounce: [0.68, [['sine', 190, 520, 0, 0.2, 0.5], ['triangle', 380, 1040, 0.02, 0.16, 0.12]], 0.04],
    splash: [1, [['noise', 0, 0, 0, 0.26, 0.4, 'bandpass', 1800, 500, 0.01], ['sine', 520, 210, 0.02, 0.14, 0.3]], 0.05],

    shoot1: [0.56, shot(860, 240, 0.09, 0.16), 0.05],
    shoot2: [0.55, shot(780, 205, 0.11, 0.24), 0.05],
    shoot3: [0.55, shot(690, 170, 0.13, 0.34), 0.05],
    shoot4: [0.52, shot(600, 140, 0.16, 0.46), 0.05],
    shoot5: [0.42, [...shot(520, 112, 0.19, 0.6), ['sine', 150, 52, 0, 0.24, 0.6]], 0.05],
    shootGold: [0.6, [...shot(900, 220, 0.11, 0.2), N(1568, 0.02, 0.2, 0.12, 'triangle'), N(2349, 0.05, 0.24, 0.08, 'sine')], 0.03],
    hit: [0.95, [['noise', 0, 0, 0, 0.03, 0.5, 'bandpass', 1900, 900], ['triangle', 420, 190, 0, 0.09, 0.6], ['square', 840, 520, 0, 0.04, 0.12, 'lowpass', 2400, 1200]], 0.08],
    kill: [0.95, [['noise', 0, 0, 0, 0.12, 0.45, 'bandpass', 1500, 500], ['triangle', 260, 90, 0, 0.12, 0.6], N(523, 0.07, 0.09, 0.16, 'triangle'), N(784, 0.13, 0.09, 0.16, 'triangle'), N(1047, 0.19, 0.2, 0.16, 'triangle')], 0.03],
    impact: [1, [['noise', 0, 0, 0, 0.06, 0.6, 'bandpass', 1300, 600], ['triangle', 300, 130, 0, 0.06, 0.45], ['noise', 0, 0, 0.05, 0.09, 0.14, 'bandpass', 2600, 1500]], 0.1],
    boom: [0.47, [['noise', 0, 0, 0, 0.05, 0.5, 'lowpass', 3200, 900], ['sine', 150, 38, 0, 0.55, 0.95], ['triangle', 210, 60, 0, 0.3, 0.5, 'lowpass', 900, 240], ['noise', 0, 0, 0.01, 0.8, 0.7, 'lowpass', 1500, 160, 0.012], ['noise', 0, 0, 0.18, 0.5, 0.1, 'bandpass', 900, 400, 0.08]], 0.06],
    boomFar: [0.5, [['sine', 130, 62, 0, 0.6, 0.6, '', 0, 0, 0.02], ['noise', 0, 0, 0, 0.9, 0.9, 'lowpass', 900, 220, 0.04]], 0.06], // 먹먹하지만 작은 스피커에서도 들리게
    fuse: [0.9, [['noise', 0, 0, 0, 0.22, 0.3, 'bandpass', 3400, 2600, 0.03], ['noise', 0, 0, 0.09, 0.05, 0.25, 'bandpass', 2400, 1800]], 0.12],
    swing: [1, [['noise', 0, 0, 0, 0.17, 0.7, 'bandpass', 500, 1500, 0.07], ['sine', 260, 140, 0.02, 0.12, 0.12, '', 0, 0, 0.03]], 0.1],
    dig: [1, [['noise', 0, 0, 0, 0.05, 0.6, 'bandpass', 1500, 700], ['triangle', 230, 95, 0, 0.08, 0.6], ['noise', 0, 0, 0.045, 0.11, 0.3, 'bandpass', 900, 500, 0.012]], 0.12],
    place: [1, [['noise', 0, 0, 0, 0.025, 0.35, 'bandpass', 1700, 900], ['triangle', 300, 170, 0, 0.09, 0.6], ['sine', 620, 430, 0.01, 0.05, 0.2]], 0.08],
    land: [0.58, [['sine', 150, 62, 0, 0.12, 0.8], ['noise', 0, 0, 0, 0.09, 0.5, 'lowpass', 1100, 300]], 0.1],
    hurt: [0.6, [['triangle', 330, 150, 0, 0.17, 0.7], ['sine', 165, 90, 0, 0.18, 0.5], ['noise', 0, 0, 0, 0.04, 0.3, 'bandpass', 1100, 600]], 0.05],
    jet: [0.66, [['noise', 0, 0, 0, 0.2, 0.55, 'bandpass', 700, 420, 0.05], ['triangle', 96, 82, 0, 0.18, 0.35, '', 0, 0, 0.04]], 0.1],
    firework: [0.7, [['sine', 420, 1250, 0, 0.8, 0.16, '', 0, 0, 0.05], ['noise', 0, 0, 0, 0.8, 0.12, 'bandpass', 900, 2400, 0.08], ['sine', 170, 55, 0.9, 0.3, 0.6], ['noise', 0, 0, 0.9, 0.4, 0.4, 'lowpass', 2200, 400], N(1568, 1.3, 0.14, 0.06, 'triangle'), N(2093, 1.38, 0.14, 0.05, 'triangle'), N(1760, 1.46, 0.2, 0.05, 'triangle')]], // 0.9초 = 폭죽이 하늘에 닿는 때
    pickupTool: [1.2, [['noise', 0, 0, 0, 0.02, 0.25, 'bandpass', 2000, 1400], ['triangle', 392, 784, 0, 0.1, 0.4], N(988, 0.08, 0.16, 0.14, 'triangle')], 0.03],
    gunUp: [1, [['noise', 0, 0, 0, 0.03, 0.4, 'bandpass', 1500, 900], ['triangle', 130, 260, 0, 0.3, 0.35, '', 0, 0, 0.03], ...tune([392, 523, 659, 1047], 0.09, 0.14, 0.34, 0.2, 'triangle'), ['noise', 0, 0, 0.27, 0.35, 0.1, 'bandpass', 2400, 3200, 0.06]]],

    // 겨누기와 맞힌 느낌: combo는 opts.pitch를 올려 가며 쓴다 (연속으로 맞힐수록 높아진다)
    lock: [0.9, [['square', 1180, 1180, 0, 0.022, 0.12, 'lowpass', 3000, 1800], ['square', 1760, 1760, 0.035, 0.03, 0.12, 'lowpass', 3400, 2000], ['noise', 0, 0, 0, 0.01, 0.16, 'bandpass', 3000, 2200]]],
    combo: [0.8, [['noise', 0, 0, 0, 0.025, 0.4, 'bandpass', 2000, 1000], ['sine', 165, 82, 0, 0.1, 0.6], ['triangle', 440, 330, 0, 0.07, 0.4], N(660, 0.018, 0.08, 0.12, 'triangle')], 0.02],
    crit: [0.62, [['noise', 0, 0, 0, 0.05, 0.6, 'bandpass', 2600, 900], ['sine', 190, 60, 0, 0.18, 0.8], ['triangle', 620, 300, 0, 0.1, 0.5], N(1568, 0.02, 0.16, 0.16, 'triangle'), N(2349, 0.05, 0.2, 0.1, 'sine')], 0.03],
    // 몸놀림
    roll: [0.85, [['noise', 0, 0, 0, 0.3, 0.5, 'bandpass', 420, 1100, 0.09], ['triangle', 130, 78, 0.06, 0.09, 0.45], ['triangle', 118, 70, 0.21, 0.1, 0.4], ['noise', 0, 0, 0.2, 0.12, 0.25, 'lowpass', 900, 300, 0.02]], 0.07],
    dash: [0.8, [['noise', 0, 0, 0, 0.24, 0.75, 'bandpass', 2600, 480, 0.012], ['sine', 620, 150, 0, 0.17, 0.3], ['sine', 110, 52, 0, 0.13, 0.5]], 0.05],
    fly: [0.5, [['noise', 0, 0, 0, 0.26, 0.5, 'bandpass', 520, 760, 0.1], ['sine', 262, 294, 0, 0.24, 0.16, '', 0, 0, 0.08], ['triangle', 131, 147, 0, 0.24, 0.16, '', 0, 0, 0.08]], 0.05],
    tired: [0.9, [['triangle', 392, 262, 0, 0.15, 0.3, '', 0, 0, 0.02], ['triangle', 294, 165, 0.15, 0.26, 0.34, '', 0, 0, 0.03], ['noise', 0, 0, 0.12, 0.28, 0.16, 'bandpass', 900, 420, 0.09]], 0.03],
    // 총 일곱 가지: 눈을 감아도 무엇을 쏘는지 안다
    gun2: [0.5, [['noise', 0, 0, 0, 0.05, 0.7, 'bandpass', 2000, 800], ['triangle', 420, 90, 0, 0.16, 0.7, 'lowpass', 2200, 500], ['sine', 165, 50, 0, 0.24, 0.8], ['noise', 0, 0, 0.01, 0.3, 0.6, 'lowpass', 1900, 300, 0.015], ['noise', 0, 0, 0.34, 0.03, 0.22, 'bandpass', 1700, 1200], ['noise', 0, 0, 0.45, 0.035, 0.26, 'bandpass', 1300, 900]], 0.05], // 쾅 … 철컥
    gun3: [0.56, [['noise', 0, 0, 0, 0.022, 0.5, 'bandpass', 3000, 1700], ['square', 560, 260, 0, 0.042, 0.28, 'lowpass', 2600, 900], ['triangle', 250, 120, 0, 0.05, 0.5]], 0.09], // 1초에 열 번 울려서 아주 짧게
    gun4: [0.55, [['noise', 0, 0, 0, 0.16, 0.26, 'bandpass', 4200, 2600, 0.01], ['triangle', 1760, 880, 0, 0.12, 0.3], ['sine', 330, 170, 0, 0.1, 0.5], N(2093, 0.03, 0.14, 0.12, 'sine'), N(2637, 0.07, 0.18, 0.1, 'sine')], 0.05],
    gun5: [0.5, [['noise', 0, 0, 0, 0.03, 0.8, 'bandpass', 3400, 1200], ['sawtooth', 1500, 130, 0, 0.2, 0.3, 'lowpass', 4200, 500], ['sine', 210, 48, 0, 0.3, 0.8], ['noise', 0, 0, 0.03, 0.5, 0.26, 'bandpass', 1600, 420, 0.03]], 0.03],
    gun6: [0.48, [['square', 190, 760, 0, 0.05, 0.3, 'lowpass', 3600, 2400], ['square', 900, 150, 0.045, 0.08, 0.3, 'lowpass', 3600, 1200], ['square', 620, 110, 0.12, 0.07, 0.2, 'lowpass', 3000, 900], ['noise', 0, 0, 0, 0.17, 0.4, 'bandpass', 3600, 1800], ['sine', 140, 70, 0, 0.14, 0.5]], 0.08],
    gun7: [0.55, [['sine', 130, 58, 0, 0.16, 0.9], ['noise', 0, 0, 0, 0.06, 0.5, 'lowpass', 1400, 500], ['noise', 0, 0, 0.05, 0.55, 0.55, 'bandpass', 600, 1900, 0.09], ['triangle', 96, 150, 0.05, 0.4, 0.22, '', 0, 0, 0.06]], 0.04], // 퐁 … 쉬이익
    gun8: [0.5, [['sine', 196, 98, 0, 0.16, 0.6], ['triangle', 784, 1568, 0, 0.1, 0.32], N(1175, 0.05, 0.12, 0.16, 'triangle'), N(1568, 0.09, 0.14, 0.14, 'triangle'), N(2349, 0.13, 0.26, 0.1, 'sine'), ['noise', 0, 0, 0, 0.14, 0.24, 'bandpass', 3200, 2200]], 0.03],
    rocketBoom: [0.5, [['noise', 0, 0, 0, 0.06, 0.6, 'lowpass', 3600, 900], ['sine', 175, 40, 0, 0.5, 1], ['triangle', 260, 62, 0, 0.26, 0.55, 'lowpass', 1100, 260], ['noise', 0, 0, 0.01, 0.62, 0.75, 'lowpass', 1900, 220, 0.012], ['noise', 0, 0, 0.3, 0.05, 0.16, 'bandpass', 1500, 900], ['noise', 0, 0, 0.42, 0.05, 0.13, 'bandpass', 1200, 700], ['noise', 0, 0, 0.55, 0.05, 0.1, 'bandpass', 1000, 600]], 0.06], // 뒤에 흙이 후드득
    freeze: [0.85, [['noise', 0, 0, 0, 0.3, 0.26, 'bandpass', 1800, 4600, 0.05], N(1319, 0, 0.1, 0.14, 'sine'), N(1760, 0.06, 0.12, 0.14, 'sine'), N(2349, 0.12, 0.3, 0.14, 'sine'), ['triangle', 880, 440, 0.02, 0.1, 0.24]], 0.03],
    zap: [0.6, [['square', 820, 170, 0, 0.06, 0.3, 'lowpass', 3800, 1600], ['square', 560, 940, 0.05, 0.05, 0.22, 'lowpass', 3800, 1800], ['noise', 0, 0, 0, 0.13, 0.5, 'bandpass', 3800, 2200]], 0.14],
    // 대장: 작은 스피커에서도 들리게 낮은 소리 위에 가운데 소리를 얹는다
    bossStep: [0.5, [['sine', 92, 40, 0, 0.26, 0.95], ['triangle', 170, 70, 0, 0.13, 0.5, 'lowpass', 700, 240], ['noise', 0, 0, 0, 0.16, 0.5, 'lowpass', 700, 180]], 0.08],
    bossLeap: [0.75, [['triangle', 82, 230, 0, 0.42, 0.55, 'lowpass', 700, 1500, 0.08], ['noise', 0, 0, 0, 0.5, 0.6, 'bandpass', 320, 1500, 0.16]], 0.05],
    bossLand: [0.5, [['noise', 0, 0, 0, 0.05, 0.6, 'lowpass', 2400, 700], ['sine', 120, 30, 0, 0.75, 1], ['triangle', 190, 48, 0, 0.34, 0.6, 'lowpass', 800, 200], ['noise', 0, 0, 0.02, 0.9, 0.7, 'lowpass', 1100, 150, 0.02], ['noise', 0, 0, 0.1, 0.5, 0.3, 'bandpass', 500, 1300, 0.18]], 0.05],
    bossRoar: [0.55, [['sawtooth', 105, 62, 0, 0.95, 0.5, 'lowpass', 900, 380, 0.12], ['sawtooth', 111, 68, 0.02, 0.9, 0.42, 'bandpass', 700, 420, 0.14], ['square', 210, 118, 0.05, 0.6, 0.16, 'lowpass', 1300, 500, 0.1], ['noise', 0, 0, 0, 0.9, 0.35, 'bandpass', 620, 300, 0.16]], 0.05], // 으르렁 — 놀라지 않게 천천히 커진다
    smite: [0.55, [['noise', 0, 0, 0, 0.07, 0.7, 'bandpass', 3600, 1400], ['square', 1400, 120, 0, 0.16, 0.24, 'lowpass', 4000, 900], ['sine', 140, 42, 0.03, 0.5, 0.95], ['noise', 0, 0, 0.05, 0.6, 0.5, 'lowpass', 1700, 200, 0.02], ...tune([659, 988, 1319], 0.08, 0.14, 0.34, 0.16, 'triangle').map((l) => [...l.slice(0, 3), l[3] + 0.16, ...l.slice(4)])]], // 번개 뒤에 '맞았어요' 세 음
    festival: [0.95, [...tune([523, 659, 784, 1047, 784, 1047, 1319], 0.1, 0.16, 0.5, 0.17), ...tune([262, 330, 392, 523], 0.2, 0.22, 0.4, 0.22, 'triangle'), ['noise', 0, 0, 0.6, 0.4, 0.12, 'bandpass', 3200, 2200, 0.02]]],
    evolve: [0.62, [['triangle', 131, 523, 0, 0.44, 0.34, 'lowpass', 900, 3000, 0.1], ['noise', 0, 0, 0, 0.44, 0.22, 'bandpass', 500, 3000, 0.3], ['sine', 150, 45, 0.42, 0.45, 0.8], ['noise', 0, 0, 0.42, 0.25, 0.3, 'bandpass', 3000, 1200], ...[523, 659, 784, 1047].map((f) => N(f, 0.43, 0.5, 0.12, 'triangle')), N(1047, 0.62, 0.14, 0.14), N(1319, 0.74, 0.14, 0.14), N(1568, 0.86, 0.5, 0.15)]], // 0.42초 = 모였던 빛이 터지는 때 (vfx.evolve와 같다)
    buy: [1, [['noise', 0, 0, 0, 0.03, 0.3, 'bandpass', 2600, 1800], ...tune([784, 1175, 1568], 0.07, 0.08, 0.26, 0.15), ['triangle', 196, 392, 0, 0.14, 0.3]]],
  };
  // 예전 이름도 그대로 쓴다
  SOUNDS.break = SOUNDS.dig; SOUNDS.explosion = SOUNDS.boom; SOUNDS.shoot = SOUNDS.shoot1;

  function sfxOut() {
    if (sfxBus) return sfxBus;
    // 여러 소리가 겹쳐도 찢어지지 않게 끝을 둥글게 눌러 준다 (작은 소리는 그대로 지나간다)
    const curve = new Float32Array(1025);
    for (let i = 0; i < 1025; i++) {
      const x = i / 256 - 2, m = Math.abs(x);
      curve[i] = m < 0.6 ? x : Math.sign(x) * (0.6 + 0.35 * Math.tanh((m - 0.6) / 0.35));
    }
    const soft = audioCtx.createWaveShaper();
    soft.curve = curve;
    sfxBus = audioCtx.createGain();
    sfxBus.gain.value = 0.5; // 곡선이 ±2까지 받도록 절반으로 넣는다
    sfxBus.connect(soft).connect(audioCtx.destination);
    // 잡음은 1초짜리 하나를 모든 소리가 함께 쓴다
    noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return sfxBus;
  }
  function sfxLayer([wave, f0, f1, at, dur, vol, filter, c0, c1, attack = 0.002], t0, rate, out) {
    const t = t0 + at, end = t + dur;
    let src;
    if (wave === 'noise') {
      src = audioCtx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
    } else {
      src = audioCtx.createOscillator();
      src.type = wave;
      src.frequency.setValueAtTime(f0 * rate, t);
      if (f1 !== f0) src.frequency.exponentialRampToValueAtTime(f1 * rate, end);
    }
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(vol * 0.002, end);
    g.gain.linearRampToValueAtTime(0, end + 0.006); // 끝에서 '딱' 소리가 나지 않게 0까지 내린다
    let node = src;
    if (filter) {
      const f = audioCtx.createBiquadFilter();
      f.type = filter;
      f.Q.value = filter === 'bandpass' ? 0.8 : 0.5;
      f.frequency.setValueAtTime(c0 * rate, t);
      f.frequency.exponentialRampToValueAtTime(c1 * rate, end);
      node = src.connect(f);
    }
    node.connect(g).connect(out);
    if (wave === 'noise') src.start(t, Math.random()); else src.start(t);
    src.stop(end + 0.01);
    return at + dur + 0.01;
  }

  const MAX_VOICES = 12;
  let voices = []; // 울리는 중인 소리 { name, out, level, start, end }
  // opts.volume: 0~1 (멀리서 들리는 친구의 소리는 작게), opts.pitch: 음높이 배수 0.5~2.5 (연속으로 맞힐수록 높게)
  BQ.sound = function (name, opts) {
    const def = SOUNDS[name];
    const volume = Math.min(1, Math.max(0, opts && opts.volume !== undefined ? Number(opts.volume) || 0 : 1));
    if (!def || !volume || !settings.sound) return;
    try {
      if (!audioCtx || audioCtx.state !== 'running') {
        if (performance.now() - touchedAt > 1000) return;
        BQ.unlockAudio();
      }
      const now = audioCtx.currentTime;
      voices = voices.filter((v) => { if (v.end > now) return true; v.out.disconnect(); return false; });
      // 연쇄 폭발처럼 같은 소리가 한꺼번에 몰리면 한 번만, 같은 소리는 세 겹까지만 낸다
      const same = voices.filter((v) => v.name === name);
      const twin = same.find((v) => now - v.start < 0.03);
      if (twin && twin.level >= volume) return;
      const loud = (v) => v.level * (v.end - now) / (v.end - v.start);
      const drop = (list) => {
        const v = list.reduce((a, b) => (loud(b) < loud(a) ? b : a));
        v.out.gain.setTargetAtTime(0, now, 0.006);
        v.end = now + 0.04;
        voices.splice(voices.indexOf(v), 1);
        setTimeout(() => v.out.disconnect(), 60);
      };
      if (twin) drop([twin]); // 멀리서 난 작은 소리가 바로 뒤에 난 내 총소리를 막지 않게
      else if (same.length >= 3) drop(same);
      else if (voices.length >= MAX_VOICES) {
        if (voices.every((v) => loud(v) > volume)) return;
        drop(voices);
      }
      const out = audioCtx.createGain();
      out.gain.value = def[0] * volume / Math.sqrt(1 + voices.length * 0.3); // 많이 울릴수록 하나하나는 작게
      out.connect(sfxOut());
      const pitch = Math.min(2.5, Math.max(0.5, Number(opts && opts.pitch) || 1));
      const rate = pitch * (1 + (Math.random() * 2 - 1) * (def[2] || 0));
      let len = 0;
      for (const l of def[1]) len = Math.max(len, sfxLayer(l, now, rate, out));
      voices.push({ name, out, level: volume, start: now, end: now + len });
    } catch { /* 사운드는 실패해도 무시 */ }
  };

  // ---------- QR 코드 (클라이언트 생성, 서버 불필요) ----------
  // 벤더링된 qrcode-generator(window.qrcode)로 캔버스에 QR을 그린다.
  // 서버가 없는 정적 사이트(github.io)에서도 학급 접속 QR을 표시할 수 있다.
  BQ.makeQR = function (canvas, text, opts) {
    opts = opts || {};
    if (!window.qrcode || !canvas) return false;
    const scale = opts.scale || 6;                       // 모듈당 픽셀
    const margin = opts.margin != null ? opts.margin : 4; // 여백(모듈 단위, QR 규격 권장 4)
    try {
      const qr = window.qrcode(0, opts.ecc || 'M');
      qr.addData(String(text));
      qr.make();
      const n = qr.getModuleCount();
      const size = (n + margin * 2) * scale;
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = opts.bg || '#ffffff';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = opts.fg || '#1d1a16';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (qr.isDark(r, c)) ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
        }
      }
      return true;
    } catch (e) { return false; }
  };

  // ---------- 존별 배경음 (WebAudio 루프 시퀀서) ----------
  // 존마다 음계·템포가 다른 짧은 루프를 오디오 시계 기준 lookahead 방식으로 예약한다.
  // seq/bass: 8분음표 단위 스텝(주파수 Hz, 0은 쉼표). vol은 아주 작게(0.03~0.05).
  const MUSIC_DEFS = {
    plaza: { // 밝은 장조 120bpm
      bpm: 120, wave: 'triangle', vol: 0.045,
      seq: [523, 0, 659, 0, 784, 0, 659, 0, 587, 0, 698, 0, 659, 587, 523, 0],
      bass: [131, 0, 0, 0, 196, 0, 0, 0, 175, 0, 0, 0, 196, 0, 0, 0],
    },
    snowfield: { // 느린 벨소리 80bpm
      bpm: 80, wave: 'sine', vol: 0.05, noteLen: 1.4,
      seq: [988, 0, 0, 0, 784, 0, 0, 0, 880, 0, 0, 0, 659, 0, 0, 0],
      bass: [165, 0, 0, 0, 0, 0, 0, 0, 131, 0, 0, 0, 0, 0, 0, 0],
    },
    desert: { // 이국풍 단조 100bpm
      bpm: 100, wave: 'triangle', vol: 0.04,
      seq: [294, 311, 370, 0, 294, 0, 466, 440, 370, 311, 294, 0, 233, 0, 294, 0],
      bass: [147, 0, 0, 0, 110, 0, 0, 0, 147, 0, 0, 0, 110, 0, 0, 0],
    },
    forest: { // 아르페지오 110bpm
      bpm: 110, wave: 'triangle', vol: 0.04,
      seq: [220, 262, 330, 440, 175, 220, 262, 349, 262, 330, 392, 523, 196, 247, 294, 392],
      bass: [110, 0, 0, 0, 87, 0, 0, 0, 131, 0, 0, 0, 98, 0, 0, 0],
    },
    volcano: { // 낮은 긴장감 90bpm
      bpm: 90, wave: 'sawtooth', vol: 0.03,
      seq: [131, 0, 139, 0, 131, 0, 123, 0, 131, 0, 156, 0, 147, 0, 123, 0],
      bass: [65, 0, 0, 0, 0, 0, 0, 0, 65, 0, 0, 0, 0, 0, 0, 0],
    },
  };

  let musicMaster = null; // 배경음 전체 게인 (음소거용)
  let musicTrack = null;  // 현재 재생 중인 트랙 { def, gain, i, next, timer, stopped }
  let musicZone = null;   // 현재(또는 잠금 해제 대기 중인) 존 키
  let musicMuted = !settings.sound;

  function musicReady() {
    return !!(audioCtx && audioCtx.state === 'running');
  }

  function ensureMusicMaster() {
    if (!musicMaster) {
      musicMaster = audioCtx.createGain();
      musicMaster.gain.value = musicMuted ? 0 : 1;
      musicMaster.connect(audioCtx.destination);
    }
    return musicMaster;
  }

  // 음표 하나 예약 (짧은 어택 + 지수 감쇠)
  function musicNote(freq, t, dur, wave, dest, vel) {
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = wave;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  // lookahead 스케줄러: 타이머는 깨우기 용도일 뿐, 실제 박자는 오디오 시계로
  // 0.4초 앞까지 미리 예약한다 (setInterval 박자 방식 아님)
  function musicTick(track) {
    if (track.stopped) return;
    const step = 30 / track.def.bpm; // 8분음표 길이(초)
    const ahead = audioCtx.currentTime + 0.4;
    // 백그라운드 탭 등으로 예약 시각이 밀렸으면 현재 시각으로 재정렬 (몰아치기 방지)
    if (track.next < audioCtx.currentTime - 0.1) track.next = audioCtx.currentTime + 0.05;
    while (track.next < ahead) {
      if (!musicMuted) { // 음소거 중엔 오실레이터를 만들지 않고 박자만 진행
        const d = track.def;
        const m = d.seq[track.i % d.seq.length];
        const b = d.bass[track.i % d.bass.length];
        if (m) musicNote(m, track.next, d.noteLen || step * 0.9, d.wave, track.gain, 1);
        if (b) musicNote(b, track.next, step * 3.2, 'triangle', track.gain, 0.8);
      }
      track.i += 1;
      track.next += step;
    }
    track.timer = setTimeout(() => musicTick(track), 100);
  }

  // 트랙 페이드아웃 후 정리 (크로스페이드의 나가는 쪽)
  function musicFadeOut(track, sec) {
    if (!track) return;
    track.stopped = true;
    clearTimeout(track.timer);
    try {
      const t = audioCtx.currentTime;
      const g = track.gain;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0.0001, t + sec);
      setTimeout(() => { try { g.disconnect(); } catch { /* 무시 */ } }, sec * 1000 + 200);
    } catch { /* 무시 */ }
  }

  function musicStartTrack(zoneKey) {
    const def = MUSIC_DEFS[zoneKey] || MUSIC_DEFS.plaza;
    ensureMusicMaster();
    const gain = audioCtx.createGain();
    const t = audioCtx.currentTime;
    // 크로스페이드 1초: 새 트랙 0 → vol, 이전 트랙 vol → 0
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(def.vol, t + 1);
    gain.connect(musicMaster);
    musicFadeOut(musicTrack, 1);
    musicTrack = { def, gain, i: 0, next: t + 0.1, timer: null, stopped: false };
    musicTick(musicTrack);
  }

  // 오디오 잠금 해제 후 대기 중인 배경음 시작 (unlockAudio에서 호출)
  function musicKick() {
    if (musicZone && !musicTrack && musicReady()) musicStartTrack(musicZone);
  }

  function musicApplyMute() {
    if (musicMuted === !settings.sound) return;
    musicMuted = !settings.sound;
    if (!musicMaster) return;
    const t = audioCtx.currentTime;
    musicMaster.gain.cancelScheduledValues(t);
    musicMaster.gain.setValueAtTime(musicMaster.gain.value, t);
    musicMaster.gain.linearRampToValueAtTime(musicMuted ? 0 : 1, t + 0.2);
  }

  BQ.music = {
    // 존 배경음 시작/전환 — 잠금 해제 전이면 대기했다가 해제 후 자동 시작
    start(zoneKey) {
      if (zoneKey === musicZone && musicTrack && !musicTrack.stopped) return;
      musicZone = zoneKey;
      if (!musicReady()) {
        // beep 쪽 resume 등으로 상태가 바뀌어도 이어받도록 보험 리스너 (musicKick은 중복 호출에 안전)
        if (audioCtx) audioCtx.addEventListener('statechange', musicKick, { once: true });
        return;
      }
      musicStartTrack(zoneKey);
    },
    stop() {
      musicZone = null;
      musicFadeOut(musicTrack, 0.4);
      musicTrack = null;
    },
    // 소리 버튼: 효과음과 배경음을 함께 끄고 켠다 (settings.sound와 항상 같다)
    toggleMute() {
      BQ.settings.set({ sound: musicMuted });
      return musicMuted;
    },
    get muted() { return musicMuted; },
  };

  // ---------- 읽어 주기 (기기에 있는 한국어 음성만 쓴다) ----------
  // 음성 목록은 늦게 오기도 한다 — 준비되면 'bq-voices' 이벤트로 알려 버튼을 보이게 한다.
  const synth = window.speechSynthesis && window.SpeechSynthesisUtterance ? window.speechSynthesis : null;
  function koVoice() {
    if (!synth) return null;
    const list = synth.getVoices().filter((v) => /^ko([-_]|$)/i.test(v.lang || ''));
    return list.find((v) => v.localService) || list[0] || null;
  }
  if (synth) {
    koVoice(); // 크롬은 한 번 물어봐야 목록을 채운다
    if (synth.addEventListener) synth.addEventListener('voiceschanged', () => window.dispatchEvent(new CustomEvent('bq-voices', { detail: { ok: BQ.canSpeak() } })));
    addEventListener('pagehide', () => synth.cancel());
  }
  BQ.canSpeak = function () { return Boolean(koVoice()); };
  BQ.speak = function (text) {
    const voice = koVoice();
    const t = String(text == null ? '' : text).trim();
    if (!voice || !t) return false;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(t);
    u.lang = 'ko-KR'; u.voice = voice; u.rate = 0.95;
    synth.speak(u);
    return true;
  };
  BQ.stopSpeak = function () { if (synth) synth.cancel(); };

  // ---------- 기타 ----------
  BQ.esc = function (s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  };
  BQ.fmt = function (n) { return Number(n || 0).toLocaleString('ko-KR'); };
  // 레벨: game/growth.js와 같은 식이에요 (여기는 모듈이 아니라서 따로 둬요 — 어긋나면 tests/growth.test.mjs가 알려 줘요)
  const xpOf = (points, battle) => { const p = Math.max(0, Number(points) || 0); return p + 0.5 * Math.min(Math.max(0, Number(battle) || 0), p + 400); };
  const xpFor = (lv) => Math.round(12 * (lv - 1) ** 1.75);
  BQ.level = function (points, battle = 0) {
    const xp = xpOf(points, battle);
    let lv = 1;
    while (lv < 100 && xpFor(lv + 1) <= xp) lv++;
    return lv;
  };
  // pct = 이번 레벨에서 채운 정도(0~100), need = 다음 레벨까지 남은 경험치
  BQ.levelProgress = function (points, battle = 0) {
    const level = BQ.level(points, battle), xp = xpOf(points, battle);
    if (level >= 100) return { level, pct: 100, need: 0 };
    const from = xpFor(level), to = xpFor(level + 1);
    return { level, pct: Math.floor((xp - from) / (to - from) * 100), need: Math.ceil(to - xp) };
  };

  applySettings();
})();
