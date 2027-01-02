// 퀴즈 자동 생성: 수업 자료 텍스트 → 학습목표 + 평가 문항.
// ANTHROPIC_API_KEY가 있으면 Claude API(structured outputs)를 쓰고,
// 없거나 실패하면 자동 규칙(public/js/quiz-gen.js — 정적 사이트와 같은 파일)으로 만들고 그 까닭을 함께 돌려준다.
const Anthropic = require('@anthropic-ai/sdk');
const BQCore = require('../public/js/bq-core.js');
const BQGen = require('../public/js/quiz-gen.js');

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-4-8';

const QUIZ_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: '퀴즈 제목 (자료 주제를 반영, 한국어)' },
    summary: { type: 'string', description: '무엇을 배우는 퀴즈인지 알려 주는 1~2문장. 학생이 풀기 전에 읽으므로 정답을 말하지 않는다 (한국어)' },
    objectives: {
      type: 'array',
      description: '학생이 도달해야 할 학습목표 3~5개 (한국어, "~할 수 있다" 형식)',
      items: { type: 'string' },
    },
    questions: {
      type: 'array',
      description: '평가 문항 목록',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['mcq', 'ox'], description: 'mcq=4지선다, ox=참/거짓' },
          prompt: { type: 'string', description: '문항 질문 (한국어)' },
          choices: {
            type: 'array',
            description: 'mcq는 서로 다른 보기 4개, ox는 ["O", "X"] 정확히 2개',
            items: { type: 'string' },
          },
          answerIndex: { type: 'integer', description: '정답 보기의 인덱스 (0부터)' },
          explanation: { type: 'string', description: '정답 해설 1~2문장 (한국어)' },
          hint: { type: 'string', description: '처음 틀린 학생에게 보여 줄 힌트 한 문장. 정답을 말하지 않고 생각할 방향만 알려 준다 (한국어)' },
          objectiveIndex: { type: 'integer', description: '이 문항이 실제로 평가하는 학습목표의 인덱스 (0부터)' },
          difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
        },
        required: ['type', 'prompt', 'choices', 'answerIndex', 'explanation', 'hint', 'objectiveIndex', 'difficulty'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'summary', 'objectives', 'questions'],
  additionalProperties: false,
};

// 선생님에게 그대로 보여 줄 수 있는 오류
function reasonError(message) {
  const err = new Error(message);
  err.reason = message;
  return err;
}

async function generateWithClaude({ sourceText, title, numQuestions }) {
  const client = new Anthropic();
  // 문항이 많으면 오래 걸리므로 스트리밍으로 받아 연결이 끊기지 않게 한다
  const response = await client.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    thinking: { type: 'adaptive' },
    system:
      '당신은 초등학교 수업 설계 전문가입니다. 교사가 올린 수업 자료를 분석해 ' +
      '학생이 도달해야 할 학습목표와 이를 평가하는 퀴즈 문항을 만듭니다. ' +
      '자료에 있는 내용만 사용하고, 초등학생이 읽기 쉬운 짧은 문장으로 쓰세요. ' +
      '문항은 자료의 핵심 개념을 겨냥하고, 오답 보기는 그럴듯한 오개념으로 구성하되 정답은 하나뿐이어야 합니다. ' +
      '모든 학습목표를 한 문항 이상이 평가하게 하고, objectiveIndex는 문항이 실제로 묻는 목표에 연결하세요. ' +
      '힌트는 정답 낱말을 쓰지 말고 생각할 방향만 알려 주세요. ' +
      '난이도는 easy/medium/hard를 골고루 섞고, 모든 텍스트는 한국어로 작성하세요.',
    messages: [
      {
        role: 'user',
        content:
          `다음 수업 자료를 분석해서 학습목표 3~5개와 평가 문항 ${numQuestions}개를 만들어 주세요.\n` +
          `문항은 4지선다(mcq) 위주로 하되 1~2개는 OX(ox) 문항으로 섞어 주세요.\n` +
          `ox 문항의 choices는 정확히 ["O","X"]로 하세요.\n\n` +
          `자료 제목: ${title || '(제목 없음)'}\n` +
          `--- 자료 시작 ---\n${sourceText}\n--- 자료 끝 ---`,
      },
    ],
    output_config: { format: { type: 'json_schema', schema: QUIZ_SCHEMA } },
  }).finalMessage();
  if (response.stop_reason === 'refusal') throw reasonError('AI가 이 자료로는 퀴즈를 만들 수 없다고 했어요.');
  if (response.stop_reason === 'max_tokens') throw reasonError('자료나 문항이 많아 AI의 답이 중간에 잘렸어요.');
  const textBlock = response.content.find((b) => b.type === 'text');
  if (response.stop_reason !== 'end_turn' || !textBlock) throw reasonError('AI의 답을 읽지 못했어요.');
  return JSON.parse(textBlock.text);
}

// AI가 만든 문항 중 형식이 맞지 않는 것은 고쳐 쓰지 않고 뺀다 (정답이 엉뚱해지는 것보다 낫다)
function cleanAiQuiz(raw, numQuestions) {
  const questions = (Array.isArray(raw.questions) ? raw.questions : []).map((q) => {
    if (!q || q.type !== 'ox') return q;
    const flipped = Array.isArray(q.choices) && /^[xX×]$/.test(String(q.choices[0]).trim());
    return { ...q, choices: ['O', 'X'], answerIndex: flipped && (q.answerIndex === 0 || q.answerIndex === 1) ? 1 - q.answerIndex : q.answerIndex };
  });
  const usable = questions.filter((q) => q && BQCore.validateQuiz({ questions: [q] }).ok).slice(0, numQuestions);
  if (!usable.length) throw reasonError('AI의 답에 쓸 수 있는 문항이 없었어요.');
  return BQCore.validateQuiz({ ...raw, questions: usable }).quiz;
}

// 실패한 까닭을 선생님이 알아볼 말로 (typed error로 구분)
function failReason(err) {
  if (err.reason) return err.reason;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return '서버에 넣은 AI 키가 올바르지 않아요.';
  if (err instanceof Anthropic.NotFoundError) return `서버에 설정된 AI 모델(${MODEL})을 찾을 수 없어요.`;
  if (err instanceof Anthropic.RateLimitError) return '지금 AI 사용량이 많아요. 잠시 뒤에 다시 만들어 보세요.';
  if (err instanceof Anthropic.BadRequestError) return 'AI가 요청을 받아들이지 않았어요. 키의 사용 한도나 모델 설정을 확인해 주세요.';
  if (err instanceof Anthropic.APIConnectionError) return 'AI 서비스에 연결하지 못했어요.';
  if (err instanceof Anthropic.APIError) return 'AI 서비스에 문제가 생겼어요. 잠시 뒤에 다시 만들어 보세요.';
  return 'AI의 답을 읽지 못했어요.';
}

// 반환: {quiz, engine, source, requested, made, fallbackReason?}
async function generateQuiz({ sourceText, title, numQuestions }) {
  const requested = Math.min(Math.max(Math.floor(Number(numQuestions)) || 8, 3), BQCore.MAX_QUESTIONS);
  let fallbackReason = '이 서버에는 AI 키가 없어서 자동 규칙으로 만들었어요. 문제와 정답을 꼭 읽어 보고 고쳐 주세요.';
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) {
    try {
      const quiz = cleanAiQuiz(await generateWithClaude({ sourceText, title, numQuestions: requested }), requested);
      return { quiz, engine: 'claude', source: 'ai', requested, made: quiz.questions.length };
    } catch (err) {
      console.error('[ai] Claude 생성 실패 — 자동 규칙으로 대신 만듭니다:', err.message);
      fallbackReason = `${failReason(err)} 대신 자동 규칙으로 만들었으니 문제와 정답을 꼭 읽어 보고 고쳐 주세요.`;
    }
  }
  const quiz = BQCore.validateQuiz(BQGen.generateHeuristic({ sourceText, title, numQuestions: requested })).quiz;
  return { quiz, engine: 'heuristic', source: 'auto', requested, made: quiz.questions.length, fallbackReason };
}

module.exports = { generateQuiz, cleanAiQuiz, MODEL };
