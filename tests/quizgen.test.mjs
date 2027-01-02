// 자동 규칙 퀴즈 생성기 시험: 여러 교과의 글로 여러 번 만들어 문항의 질을 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { generateHeuristic } = require('../public/js/quiz-gen.js');
const C = require('../public/js/bq-core.js');

// 늘 같은 결과가 나오는 난수
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const TEXTS = {
  과학: '식물은 뿌리, 줄기, 잎, 꽃, 열매로 이루어져 있습니다. 뿌리는 땅속으로 뻗어 식물을 지지하고 물을 흡수합니다. 줄기는 뿌리에서 흡수한 물을 잎으로 보내는 통로 역할을 합니다. 식물이 빛을 이용하여 이산화 탄소와 물로 양분을 만드는 것을 광합성이라고 합니다. 광합성은 주로 잎에서 일어납니다. 잎에 도달한 물이 기공을 통해 식물 밖으로 빠져나가는 현상을 증산 작용이라고 합니다. 증산 작용은 햇빛이 강할수록, 온도가 높을수록 잘 일어납니다. 수술에서 만들어진 꽃가루가 암술로 옮겨 붙는 것을 꽃가루받이라고 합니다. 꽃가루받이가 이루어지면 암술 속에서 씨가 만들어집니다. 열매는 어린 씨를 보호하고 씨가 익으면 멀리 퍼지게 합니다.',
  사회: '선거는 국민이 자신을 대표할 사람을 직접 뽑는 일이다. 우리나라 선거에는 네 가지 기본 원칙이 있다. 만 18세 이상의 국민이면 누구나 투표할 수 있는 것을 보통 선거라고 한다. 누구나 한 표씩만 투표할 수 있는 것을 평등 선거라고 한다. 어떤 후보에게 투표했는지 다른 사람이 알 수 없게 하는 것을 비밀 선거라고 한다. 우리나라는 국가의 일을 국회, 정부, 법원이 나누어 맡는다. 국회는 국민이 뽑은 국회의원이 모여 법을 만드는 곳이다. 정부는 법에 따라 나라의 살림을 맡아 하는 곳이다. 법원은 법에 따라 재판을 하는 곳이다. 대통령은 정부의 최고 책임자이며 5년마다 새로 뽑는다.',
  역사: '이성계는 1392년에 조선을 세웠다. 조선은 한양을 도읍으로 정하고 경복궁을 지었다. 조선은 유교를 나라를 다스리는 근본으로 삼았다. 세종은 1443년에 백성을 위하여 훈민정음을 만들고 1446년에 널리 알렸다. 측우기는 비가 내린 양을 재는 기구이다. 1592년에 일본이 조선을 침략하면서 임진왜란이 일어났다. 이순신은 거북선을 앞세워 한산도 앞바다에서 일본군을 크게 이겼다. 전쟁으로 농사지을 땅이 크게 줄어들었다. 1636년에 청나라가 조선을 침략한 전쟁을 병자호란이라고 한다. 인조는 남한산성으로 피신하여 청나라에 맞섰다.',
  국어: '문단의 내용을 대표하는 문장을 중심 문장이라고 합니다. 설명문은 어떤 대상에 대한 정보를 알기 쉽게 풀어 쓴 글입니다. 논설문은 어떤 문제에 대한 자신의 주장과 근거를 쓴 글입니다. 논설문은 서론, 본론, 결론으로 이루어집니다. 서론에서는 문제 상황과 주장을 밝힙니다. 본론에서는 주장을 뒷받침하는 근거를 제시합니다. 이야기는 인물, 사건, 배경으로 이루어집니다. 배경은 이야기에서 일이 일어나는 시간과 장소를 말합니다. 사람이 아닌 것을 사람처럼 표현하는 방법을 의인법이라고 합니다. 속담은 옛날부터 전해 내려오는 지혜가 담긴 짧은 말입니다.',
  안전: '지진이 발생하면 먼저 책상 아래로 들어가 몸을 보호합니다. 건물 밖으로 나갈 때에는 엘리베이터 대신 계단을 이용해야 합니다. 불이 나면 119에 신고합니다. 연기가 많을 때에는 젖은 수건으로 코와 입을 막고 몸을 낮추어 이동합니다. 문을 열기 전에는 손잡이가 뜨거운지 손등으로 확인합니다. 불이 난 건물에서는 엘리베이터를 타면 안 됩니다. 초록불이 켜지면 자동차가 멈췄는지 확인하고 오른쪽으로 건넙니다. 자전거를 탈 때에는 안전모를 써야 합니다. 어린이 보호 구역에서 자동차는 시속 30킬로미터 이하로 달려야 합니다. 심폐소생술을 할 때에는 가슴을 1분에 100번 이상 빠르게 누릅니다.',
  발표자료: '1. 물질의 상태\n• 고체: 담는 그릇이 바뀌어도 모양과 부피가 변하지 않는 물질의 상태\n• 액체: 담는 그릇에 따라 모양은 변하지만 부피는 변하지 않는 물질의 상태\n• 기체: 담는 그릇에 따라 모양이 변하고 그 그릇을 가득 채우는 물질의 상태\n- 증발은 물이 표면에서 천천히 수증기로 변하는 현상이에요.\n- 응결은 공기 중의 수증기가 차가운 물체에 닿아 물로 변하는 현상이에요.\n활동: 응결의 예를 찾아볼까요?\n오늘은 물의 상태 변화를 배워 봅시다.',
};
const each = (fn) => {
  for (const [name, sourceText] of Object.entries(TEXTS)) {
    for (let seed = 1; seed <= 25; seed++) fn(name, generateHeuristic({ sourceText, title: name, numQuestions: 3 + (seed % 12), rand: rng(seed) }), 3 + (seed % 12));
  }
};
const squash = (s) => s.replace(/\s/g, '');

test('모든 교과: 검사를 통과하고, 만든 수를 정직하게 알린다', () => {
  each((name, r, want) => {
    const v = C.validateQuiz(r);
    assert.ok(v.ok, `${name}: ${JSON.stringify(v.errors)}`);
    assert.deepEqual([r.requested, r.made], [want, r.questions.length]);
    assert.ok(r.made <= want && r.made >= Math.min(want, 4), `${name} ${r.made}/${want}`);
  });
});

test('보기에는 조사가 남거나 동사인 낱말이 없다', () => {
  const leftover = /[가-힣](을|를|에서|에게|으로|까지|부터|처럼|합니다|한다|이다|하는|되는|있는)$/;
  const nouns = new Set();
  each((name, r) => r.questions.filter((q) => q.type === 'mcq').forEach((q) => {
    assert.equal(new Set(q.choices.map(squash)).size, 4, name);
    q.choices.forEach((c) => nouns.add(c));
  }));
  for (const c of nouns) {
    assert.ok(!leftover.test(c), c);
    assert.ok(!['광합성이', '증산', '작용', '밖으', '빠져나가', '이루어져', '흡수한', '때문'].includes(c), c);
  }
});

test('답이 문제나 힌트에 드러나지 않고, 빈칸은 조사로 답을 알려 주지 않는다', () => {
  each((name, r) => r.questions.forEach((q) => {
    assert.ok(q.hint, name);
    if (q.type !== 'mcq') return;
    const a = q.choices[q.answerIndex];
    if (squash(a).length > 1) assert.ok(!squash(q.prompt).includes(squash(a)), `${a} ← ${q.prompt}`);
    if (squash(a).length > 1 && !/\d/.test(a)) assert.ok(!squash(q.hint).includes(squash(a)), `${a} ← ${q.hint}`);
    if (!/\d/.test(a)) assert.doesNotMatch(q.prompt, /\( ____ \)(은|는|이|가|을|를|과|와|으로|로) /, q.prompt);
    assert.ok(q.explanation.includes('“'), '해설은 자료 문장을 보여 준다');
  }));
});

test('시작 전에 보이는 제목·요약에는 자료 문장과 정답이 없고, 뜻 없는 제목은 쓰지 않는다', () => {
  each((name, r) => {
    const src = squash(TEXTS[name]);
    for (const part of r.summary.split(/[.“”]/)) if (squash(part).length > 12) assert.ok(!src.includes(squash(part)), r.summary);
  });
  const r = generateHeuristic({ sourceText: TEXTS.과학, title: '붙여넣은 자료', numQuestions: 8, rand: rng(3) });
  assert.doesNotMatch(r.title + r.summary + r.objectives.join(), /붙여넣은/);
  assert.equal(r.title, '수업 자료 퀴즈');
});

test('O/X: 틀린 문장은 자료에 없는 문장이고, 해설에 바른 문장이 있다', () => {
  let falses = 0, trues = 0;
  each((name, r) => {
    const src = squash(TEXTS[name]);
    r.questions.filter((q) => q.type === 'ox').forEach((q) => {
      const said = squash(q.prompt.split('\n')[1].replace(/[“”]/g, '')).replace(/\.$/, '');
      if (q.answerIndex === 0) { trues += 1; assert.ok(src.includes(said), said); return; }
      falses += 1;
      assert.ok(!src.includes(said), said);
      const right = squash(q.explanation.match(/“(.+)”/)[1]).replace(/\.$/, '');
      assert.ok(src.includes(right), right);
      // 바꾼 낱말에 맞게 조사도 바뀐다
      assert.doesNotMatch(said, /(국회|정부|제주도|기체|고체|나무)(은|이|을|과)(?=[가-힣])/);
    });
  });
  assert.ok(falses > 30 && trues > 10, `${falses}/${trues}`);
});

test('학습목표는 문항이 실제로 다루는 낱말로 연결된다', () => {
  each((name, r) => {
    const used = new Set(r.questions.map((q) => q.objectiveIndex));
    r.objectives.forEach((o, i) => {
      assert.ok(used.has(i), `${name}: 문항이 없는 목표 ${o}`);
      const word = o.match(/^‘(.+)’에 대해/);
      if (word) for (const q of r.questions.filter((x) => x.objectiveIndex === i)) assert.ok(squash(q.prompt + q.explanation + q.choices[q.answerIndex]).includes(squash(word[1])), `${o} ← ${q.prompt}`);
    });
  });
});

test('쓸 문장이 없으면 억지로 만들지 않고 알려 준다', () => {
  for (const sourceText of ['', 'hello world. this is english.', '오늘은 즐거웠나요? 무엇을 배웠을까요? 함께 이야기해 봅시다.']) {
    assert.throws(() => generateHeuristic({ sourceText, numQuestions: 5 }), (e) => e.status === 422 && /직접/.test(e.message));
  }
  const few = generateHeuristic({ sourceText: TEXTS.역사.split('. ').slice(0, 3).join('. '), numQuestions: 20 });
  assert.ok(few.made <= 3 && few.requested === 20);
});

test("'낱말: 뜻' 줄과 낱말 표는 줄마다 뜻풀이 문제가 된다", () => {
  const terms = [['증발', '액체인 물이 표면에서 기체로 변하는 현상'], ['끓음', '물의 표면과 물속에서 기체로 변하는 현상'], ['응결', '기체인 수증기가 액체인 물로 변하는 현상'], ['고체', '모양과 부피가 일정한 물질의 상태를 말함'], ['액체', '담는 그릇에 따라 모양이 변하는 물질의 상태']];
  for (const sourceText of [terms.map((t) => t.join(': ')).join('\n'), terms.map(([w, d]) => `낱말 '${w}' — 뜻: ${d}`).join('\n')]) {
    const r = generateHeuristic({ sourceText, title: '물의 상태', numQuestions: 5, rand: rng(2) });
    assert.deepEqual(r.questions.map((q) => q.choices[q.answerIndex]), terms.map((t) => t[0]));
    r.questions.forEach((q, i) => assert.ok(q.prompt.includes(terms[i][1]), q.prompt));
  }
});

test('O/X: 안전 문장과 묶음 낱말로는 틀린 문장을 만들지 않는다', () => {
  const sourceText = '자전거를 탈 때에는 횡단보도에서 자전거를 끌고 건너야 합니다. 가슴 압박은 가슴의 중앙을 5cm 깊이로 누릅니다. 식물의 뿌리는 양분을 저장하기도 합니다. 식물의 줄기는 햇빛을 받는 잎을 지지합니다. 경찰서는 우리 고장의 안전을 지킵니다. 고구려, 백제, 신라는 서로 힘을 겨루었습니다. 심장은 온몸으로 혈액을 보내는 일을 합니다. 거미는 다리가 8개이고 곤충은 다리가 6개입니다.';
  for (let seed = 1; seed <= 40; seed++) {
    const r = generateHeuristic({ sourceText, title: '여러 가지', numQuestions: 8, rand: rng(seed) });
    for (const q of r.questions) if (q.type === 'ox' && q.answerIndex === 1) assert.match(q.prompt, /거미는/, q.prompt);
  }
});

test('수 문제의 정답 자리는 한곳에 몰리지 않는다', () => {
  const at = [0, 0, 0, 0];
  for (let seed = 1; seed <= 200; seed++) {
    const r = generateHeuristic({ sourceText: '우리 몸의 뼈는 모두 206개로 이루어져 있습니다. 지구 표면의 바다는 약 70%를 차지합니다. 곤충의 다리는 모두 6개로 이루어져 있습니다.', title: '수', numQuestions: 3, rand: rng(seed * 7919) });
    for (const q of r.questions) {
      const nums = q.choices.map((c) => parseFloat(c));
      assert.ok(nums.every((v, i) => v > 0 && (i === 0 || v > nums[i - 1])) && (!/%/.test(q.choices[0]) || nums[3] <= 100), q.choices.join());
      at[q.answerIndex] += 1;
    }
  }
  const all = at.reduce((a, b) => a + b);
  assert.ok(all > 300 && at.every((n) => n > all * 0.12), at.join());
});

test('이미 문제가 든 표에는 붙여넣기를 알려 준다', () => {
  assert.throws(() => generateHeuristic({ sourceText: "문제 '물이 끓는 온도는?' — 보기1: 90도 / 보기2: 100도 / 보기3: 80도 / 보기4: 70도 / 정답: 2" }), /\[붙여넣기\]/);
});

test("'다수결의 원칙'은 한 낱말로 두고, 태양·달·별은 보기에 함께 두지 않는다", () => {
  const sourceText = '다수결의 원칙은 여러 사람 중에서 더 많은 사람이 찬성한 쪽을 따르는 방법이다. 태양은 스스로 빛을 내며 지구를 밝혀 주는 천체이다. 달은 지구 둘레를 도는 천체이다. 양보는 자기 것을 남에게 먼저 내주는 일이다. 타협은 서로 조금씩 물러나 뜻을 모으는 일이다.';
  let seen = false;
  for (let seed = 1; seed <= 30; seed++) {
    for (const q of generateHeuristic({ sourceText, numQuestions: 5, rand: rng(seed) }).questions) {
      if (q.choices.includes('다수결의 원칙')) seen = true;
      assert.ok(!q.choices.includes('원칙'), q.choices.join());
      assert.ok(q.choices.filter((c) => ['태양', '달', '별'].includes(c)).length < 2, q.choices.join());
    }
  }
  assert.ok(seen);
});
