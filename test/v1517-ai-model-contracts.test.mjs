// v15.17: 신규 OpenAI 모델 요청 계약 정합 (지니 이슈 #5 8283537313 지적 · 모의 요청만 · 유료 API 호출 0건)
//  · gpt-6-luna(기사 초안): reasoning_effort:'none' · max_completion_tokens 충분히(기존 max_tokens 대체) · JSON 응답 ·
//    응답 finish_reason === 'stop' 검증 · 반환 실제 model/usage 기록. legacy 모델을 명시 override 하면 예전 요청 그대로.
//  · gpt-transcribe(음성 전사): languages[]=ko + JSON 응답. legacy(whisper-1 등) 명시 override 시 예전 language 파라미터 그대로.
//  · Gemini 백업 정책은 그대로 — OpenAI 신규 계약 실패(잘림 등) 시에도 Gemini 폴백이 동작한다.
import assert from 'node:assert/strict';
import {
  generateArticleDraft, generateArticleSummary, transcribeAudio,
  OPENAI_DRAFT_MAX_COMPLETION_TOKENS, isGpt6LunaModel, isGptTranscribeModel,
} from '../src/ai.mjs';

const sampleAiJson = JSON.stringify({
  title: '세종시, 청년 주거 대책 발표',
  subtitle: '월세 보조 1500가구 확대',
  ai_summary: '세종시가 청년 1500가구에 월세 보조를 확대한다.',
  body: '세종시가 30일 청년 주거 안정 대책을 발표했다.\n\n월세 보조는 1500가구로 늘어난다.',
  tags: '세종시, 청년주거, 월세보조',
  image_caption: '세종시청 전경',
  image_credit: '세종시',
});
const source = '세종시는 12월 30일 청년 1500가구에 월세 보조를 확대하는 청년 주거 안정 대책을 발표했다. 신청 기간은 1월 2일부터 2월 28일까지다.';
const geminiRes = (text = sampleAiJson) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });
const openaiJson = (content = sampleAiJson, extra = {}) => ({
  ok: true, status: 200,
  json: async () => ({
    id: 'chatcmpl-test', object: 'chat.completion', model: 'gpt-6-luna',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 255, completion_tokens: 144, total_tokens: 399, prompt_tokens_details: { cached_tokens: 0 }, completion_tokens_details: { reasoning_tokens: 0 } },
    ...extra,
  }),
});

/* ---------------- ① 모델 판별 헬퍼 ---------------- */
assert.equal(isGpt6LunaModel('gpt-6-luna'), true);
assert.equal(isGpt6LunaModel('gpt-6-luna-2027-01-01'), true);
assert.equal(isGpt6LunaModel('gpt-4o-mini'), false);
assert.equal(isGptTranscribeModel('gpt-transcribe'), true);
assert.equal(isGptTranscribeModel('gpt-transcribe-2027'), true);
assert.equal(isGptTranscribeModel('whisper-1'), false);
assert.ok(OPENAI_DRAFT_MAX_COMPLETION_TOKENS >= 2048, 'max_completion_tokens 충분히(기사 JSON 전체를 담을 수 있게)');

/* ---------------- ② gpt-6-luna 기사 초안 — 요청 body 전문 단언 ---------------- */
{
  let captured = null;
  const fake = async (url, opts) => { captured = { url: String(url), opts }; return openaiJson(); };
  const r = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-test-luna' }, fetchImpl: fake });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.provider, 'openai');
  assert.ok(captured.url === 'https://api.openai.com/v1/chat/completions', 'chat/completions 엔드포인트');
  assert.equal(captured.opts.method, 'POST');
  assert.equal(captured.opts.headers.Authorization, 'Bearer sk-test-luna');
  const body = JSON.parse(captured.opts.body);
  assert.equal(body.model, 'gpt-6-luna');
  assert.equal(body.reasoning_effort, 'none', "reasoning_effort: 'none'");
  assert.equal(body.max_completion_tokens, OPENAI_DRAFT_MAX_COMPLETION_TOKENS, 'max_completion_tokens');
  assert.equal(Object.hasOwn(body, 'max_tokens'), false, 'legacy max_tokens 는 쓰지 않는다');
  assert.equal(Object.hasOwn(body, 'temperature'), false, '신규 모델 요청에 temperature 없음');
  assert.deepEqual(body.response_format, { type: 'json_object' }, 'JSON 응답 형식');
  assert.equal(body.messages.length, 2);
  assert.equal(body.messages[0].role, 'system');
  assert.equal(body.messages[1].role, 'user');
  assert.ok(body.messages[0].content.includes('[온조 기본지침]') && body.messages[1].content.includes(source), '프롬프트·원문 그대로');
  assert.equal(r.model, 'gpt-6-luna', '반환 model');
  assert.equal(r.usage.total_tokens, 399, '반환 usage(토큰 사용량) 기록');
  assert.equal(r.usage.prompt_tokens, 255);
  assert.equal(r.usage.completion_tokens, 144);
  assert.equal(r.draft.title, '세종시, 청년 주거 대책 발표', '기사 초안 정상 파싱');
}

/* ---------------- ③ 응답 model 이 요청과 다르면 실제 응답 model 을 돌려준다 ---------------- */
{
  const fake = async () => openaiJson(sampleAiJson, { model: 'gpt-6-luna-2027-01-01', usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } });
  const r = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-test' }, fetchImpl: fake });
  assert.equal(r.ok, true);
  assert.equal(r.model, 'gpt-6-luna-2027-01-01', '응답의 실제 model 기록');
  assert.equal(r.usage.total_tokens, 30, '응답의 usage 기록');
}

/* ---------------- ④ finish_reason !== 'stop' 은 실패 처리 (잘린 기사 초안 거부) ---------------- */
{
  // 길이 잘림(length) → 기사 초안으로 채택하지 않는다
  const truncated = async () => openaiJson(sampleAiJson, { choices: [{ message: { content: sampleAiJson }, finish_reason: 'length' }] });
  const r = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-test' }, fetchImpl: truncated });
  assert.equal(r.ok, false, 'finish_reason=length 거부');
  assert.equal(r.error, 'ai_failed');
  assert.ok(r.detail.includes('openai_finish_length'), '실패 사유 노출: ' + r.detail);

  // finish_reason 이 아예 없어도(검증 불가) 신규 모델은 채택하지 않는다
  const missing = async () => ({ ok: true, status: 200, json: async () => ({ model: 'gpt-6-luna', choices: [{ message: { content: sampleAiJson } }] }) });
  const r2 = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-test' }, fetchImpl: missing });
  assert.equal(r2.ok, false, 'finish_reason 없음 거부');
  assert.ok(r2.detail.includes('openai_finish_missing'), '실패 사유 노출: ' + r2.detail);

  // 필수 항목(본문)이 비면 채택하지 않는다 (finish_reason=stop 이어도)
  const noBody = async () => openaiJson(JSON.stringify({ title: '제목만 있는 초안', subtitle: '', ai_summary: '', body: '', tags: '', image_caption: '', image_credit: '' }));
  const r3 = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-test' }, fetchImpl: noBody });
  assert.equal(r3.ok, false, '필수 항목(제목·본문) 누락 거부');
  assert.ok(r3.detail.includes('openai_incomplete'), '실패 사유: ' + r3.detail);
}

/* ---------------- ⑤ Gemini 백업 정책 그대로 — OpenAI 신규 계약 실패 시 Gemini 폴백 ---------------- */
{
  const seen = [];
  const fake = async (url, opts) => {
    seen.push(String(url));
    if (String(url).includes('api.openai.com')) return openaiJson(sampleAiJson, { choices: [{ message: { content: sampleAiJson }, finish_reason: 'length' }] });
    return geminiRes();
  };
  const r = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-test', GEMINI_API_KEY: 'AIza-test' }, fetchImpl: fake });
  assert.equal(r.ok, true);
  assert.equal(seen.length, 2, 'OpenAI 신규 계약 실패 → Gemini 폴백 1회');
  assert.equal(seen[1].includes('generativelanguage.googleapis.com'), true);
  assert.equal(r.provider, 'gemini');
  assert.equal(r.usage, null, 'Gemini 경로는 usage 없음');
}

/* ---------------- ⑥ legacy 모델 명시 override — 예전 요청 body 그대로 ---------------- */
{
  let captured = null;
  const fake = async (url, opts) => {
    captured = JSON.parse(opts.body);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: sampleAiJson } }] }) }; // 예전 응답(finish_reason 없음)도 허용
  };
  const r = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-legacy', OPENAI_MODEL: 'gpt-4o-mini' }, fetchImpl: fake });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(captured.model, 'gpt-4o-mini');
  assert.equal(captured.temperature, 0.2, 'legacy temperature 유지');
  assert.equal(Object.hasOwn(captured, 'reasoning_effort'), false, 'legacy 에 reasoning_effort 없음');
  assert.equal(Object.hasOwn(captured, 'max_completion_tokens'), false, 'legacy 에 max_completion_tokens 없음');
  assert.equal(Object.hasOwn(captured, 'max_tokens'), false);
  assert.deepEqual(captured.response_format, { type: 'json_object' });
  assert.equal(r.model, 'gpt-4o-mini');
  assert.equal(r.usage, null, 'legacy 응답에 usage 없으면 null');
}

/* ---------------- ⑦ 요약(summary)도 같은 gpt-6-luna 계약을 탄다 ---------------- */
{
  let captured = null;
  const fake = async (url, opts) => { captured = JSON.parse(opts.body); return openaiJson(JSON.stringify({ ai_summary: '세종시가 청년 1500가구에 월세 보조를 확대한다.' })); };
  const r = await generateArticleSummary({ source, env: { OPENAI_API_KEY: 'sk-test' }, fetchImpl: fake });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(captured.reasoning_effort, 'none');
  assert.equal(captured.max_completion_tokens, OPENAI_DRAFT_MAX_COMPLETION_TOKENS);
  assert.equal(r.model, 'gpt-6-luna');
  assert.equal(r.usage.total_tokens, 399);
}

/* ---------------- ⑧ gpt-transcribe — FormData 전문 단언 (languages[]=ko + JSON) ---------------- */
{
  let captured = null;
  const fake = async (url, opts) => {
    captured = { url: String(url), opts };
    return { ok: true, status: 200, json: async () => ({ text: '가상 보도자료 시험입니다. 세종시는 2월 15일 독서 강좌를 시작합니다.', usage: { type: 'duration', seconds: 18 } }) };
  };
  const r = await transcribeAudio({ data: Buffer.from('ID3-fake-audio'), filename: 'voice.mp3', ext: 'mp3', env: { OPENAI_API_KEY: 'sk-test-tr' }, fetchImpl: fake });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(captured.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(captured.opts.method, 'POST');
  assert.equal(captured.opts.headers.Authorization, 'Bearer sk-test-tr');
  const fd = captured.opts.body;
  assert.ok(fd instanceof FormData, 'multipart FormData');
  assert.equal(fd.get('model'), 'gpt-transcribe');
  assert.equal(fd.get('languages[]'), 'ko', 'gpt-transcribe 는 languages[] 배열');
  assert.equal(fd.has('language'), false, 'gpt-transcribe 에 legacy language 파라미터 없음');
  assert.equal(fd.get('response_format'), 'json', 'JSON 응답 형식');
  const keys = [...new Set([...fd.keys()])].sort();
  assert.deepEqual(keys, ['file', 'languages[]', 'model', 'response_format'], 'FormData 필드 전문: ' + keys.join(','));
  assert.ok(fd.get('file') instanceof Blob, '파일 첨부 유지');
  assert.equal(r.text.includes('독서 강좌'), true);
  assert.equal(r.model, 'gpt-transcribe', '응답에 model 이 없으면 요청 모델명으로 기록');
  assert.equal(r.provider, 'openai');
  assert.equal(r.usage.seconds, 18, '응답 usage 기록');
}

/* ---------------- ⑨ legacy 전사 모델(whisper-1) 명시 override — language=ko 그대로 ---------------- */
{
  let fd = null;
  const fake = async (url, opts) => { fd = opts.body; return { ok: true, status: 200, json: async () => ({ text: '레거시 전사 결과', model: 'whisper-1' }) }; };
  const r = await transcribeAudio({ data: Buffer.from('ID3-fake-audio'), filename: 'voice.mp3', ext: 'mp3', env: { OPENAI_API_KEY: 'sk-test-tr', OPENAI_TRANSCRIBE_MODEL: 'whisper-1' }, fetchImpl: fake });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(fd.get('model'), 'whisper-1');
  assert.equal(fd.get('language'), 'ko', 'legacy whisper-1 은 language 유지');
  assert.equal(fd.has('languages[]'), false, 'legacy 에 languages[] 없음');
  assert.equal(fd.get('response_format'), 'json');
  const keys = [...new Set([...fd.keys()])].sort();
  assert.deepEqual(keys, ['file', 'language', 'model', 'response_format'], 'FormData 필드 전문: ' + keys.join(','));
  assert.equal(r.model, 'whisper-1');
  assert.equal(r.usage, null, 'usage 없으면 null');
}

console.log('PASS: v15.17 AI 모델 계약 — gpt-6-luna(reasoning_effort none · max_completion_tokens · JSON · finish_reason stop · model/usage) · gpt-transcribe(languages[]=ko · JSON) · legacy override 유지 · Gemini 폴백 · 유료 호출 0');
