// v14.33: 구독사 월 AI 기사 한도(300건) 서버사이드 검증·기록 + 웹 ‘✨ AI 기사 자동 작성’ + 비밀번호 눈 버튼
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, setSetting } from '../src/db.mjs';
import { hashPassword, createSession } from '../src/auth.mjs';
import {
  AI_ARTICLE_MONTHLY_LIMIT, AI_DRAFT_TYPES, AI_TITLE_MAX_CHARS, AI_SUBTITLE_MAX_CHARS,
  kstMonthKey, settingMonthlyLimit, aiUnlimited, countLocalUsage, getAiQuota, publicUsage, recordAiUsage,
  licenseConfig, fetchLicenseUsage, generateLicensedDraft, clearAiQuotaCache,
  buildArticlePrompt, normalizeDraftType, normalizeDraft, parseDraftJson, generateArticleDraft,
  clampTitle, clampSubtitle, cleanBody, normalizeTags, aiConfigured,
} from '../src/ai.mjs';
import { adminAiDraft } from '../src/routes/api.mjs';
import { dashboardPage, editorPage, loginPage, settingsPage, aiQuotaCard } from '../src/views/admin.mjs';

const ROOT = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');

/* ---------------------------------- 1) DB 스키마 · 월 한도 계산 ---------------------------------- */
{
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const tbl = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ai_usage_logs'").get();
  assert.ok(tbl, 'ai_usage_logs table created by initSchema');
  const st = getAllSettings(db);
  assert.equal(st.ai_monthly_limit, '300');
  assert.equal(AI_ARTICLE_MONTHLY_LIMIT, 300);
  assert.equal(settingMonthlyLimit(st), 300);
  assert.equal(settingMonthlyLimit({ ai_monthly_limit: '5' }), 5);
  assert.equal(settingMonthlyLimit({ ai_monthly_limit: '' }), 300);
  assert.equal(settingMonthlyLimit({ ai_monthly_limit: 'abc' }), 300);

  // KST 월 경계: 2026-12-31 14:59Z = 23:59 KST(12월) / 15:00Z = 1월 1일 00:00 KST
  assert.equal(kstMonthKey(new Date('2026-12-31T14:59:59.000Z')), '2026-12');
  assert.equal(kstMonthKey(new Date('2026-12-31T15:00:00.000Z')), '2027-01');

  // 지난달 기록은 이번 달 카운트에서 빠진다
  recordAiUsage(db, { month: '2026-11', limit: 300, createdAt: '2026-11-10T00:00:00.000Z' });
  recordAiUsage(db, { month: '2026-11', limit: 300, createdAt: '2026-11-11T00:00:00.000Z' });
  recordAiUsage(db, { month: '2026-12', limit: 300, usedBase: 0 });
  assert.equal(countLocalUsage(db, '2026-11'), 2);
  assert.equal(countLocalUsage(db, '2026-12'), 1);

  // 월 한도(300) 기본값 · 사용량 · 잔여
  let q = await getAiQuota(db, st, { now: new Date('2026-12-15T00:00:00.000Z') });
  assert.equal(q.month, '2026-12');
  assert.equal(q.limit, 300);
  assert.equal(q.used, 1);
  assert.equal(q.remaining, 299);
  assert.equal(q.source, 'local');

  // 설정 한도(ai_monthly_limit)로 한도 조정 + 한도 도달 시 기록 차단(초과 삽입 없음)
  setSetting(db, 'ai_monthly_limit', '2');
  const st2 = getAllSettings(db);
  const rec = recordAiUsage(db, { month: '2026-12', limit: settingMonthlyLimit(st2), usedBase: 1 });
  assert.equal(rec.ok, true);
  assert.equal(rec.used, 2);
  assert.equal(rec.remaining, 0);
  const blocked = recordAiUsage(db, { month: '2026-12', limit: 2, usedBase: 2 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(countLocalUsage(db, '2026-12'), 2, 'blocked record must not insert');
  q = await getAiQuota(db, st2, { now: new Date('2026-12-15T00:00:00.000Z') });
  assert.deepEqual([q.limit, q.used, q.remaining], [2, 2, 0]);
  // 응답용 요약에는 키·URL 같은 값이 없다
  assert.deepEqual(Object.keys(publicUsage(q)).sort(), ['limit', 'month', 'remaining', 'source', 'used']);
}

{
 const db=new DatabaseSync(':memory:');initSchema(db);const settings=getAllSettings(db);
 const env={ONJO_LICENSE_URL:'https://onjo.kr',ONJO_LICENSE_KEY:'ONJO-'+'A'.repeat(48),ONJO_LICENSE_SITE_ID:'site-a',ONJO_LICENSE_HOST:'news.example.kr',ONJO_LICENSE_MACHINE_ID:'fixture-device-1'};
 const cfg=licenseConfig(env,'site-a');assert.equal(cfg.configured,true);assert.equal(cfg.writeReady,true);assert.equal(licenseConfig(env,'other-tenant').readReady,false);assert.equal(licenseConfig({RAILWAY_ENVIRONMENT:'production'},'site-a').configured,true);assert.equal(licenseConfig({RAILWAY_ENVIRONMENT:'production',ONJO_AI_LOCAL_DEMO:'1'},'site-a').configured,false);
 const month=kstMonthKey(),calls=[],entries=new Map();let generated=0,failSettle=true;
 const usage=()=>({period:month,article:{limit:300,used:[...entries.values()].filter(s=>s==='completed').length,reserved:[...entries.values()].filter(s=>s==='reserved').length,remaining:300-[...entries.values()].filter(s=>s!=='released').length}});
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
 const fake=async(url,opts)=>{
  assert.ok(url.startsWith('https://onjo.kr/api/onjo-license/'));assert.equal(opts.redirect,'error');
  const b=opts.body?JSON.parse(opts.body):null;calls.push({url,b,method:opts.method});
  if(opts.method==='GET'){assert.equal(opts.headers['X-Onjo-License-Key'],env.ONJO_LICENSE_KEY);return reply({ok:true,...usage()});}
  if(url.endsWith('/verify')){assert.equal(b.siteId,'site-a');assert.equal(b.host,'news.example.kr');assert.equal(b.machineId,'fixture-device-1');return reply({algorithm:'RS256',kid:'onjo-license-v1',payload:'fixture',signature:'fixture'});}
  assert.equal(b.licenseEnvelope.kid,'onjo-license-v1');assert.equal(b.machineId,'fixture-device-1');
  if(b.action==='reserve'){assert.ok(!('delta'in b));if(!entries.has(b.requestId))entries.set(b.requestId,'reserved');}
  if(b.action==='settle'){if(b.success&&failSettle){failSettle=false;throw Error('test network failure');}entries.set(b.requestId,b.success?'completed':'released');}
  return reply({ok:true,state:entries.get(b.requestId),usage:usage()});
 };
 let q=await getAiQuota(db,settings,{tenantSlug:'site-a',env,fetchImpl:fake,useCache:false});assert.equal(q.source,'license');assert.equal(q.remaining,300);
 q=await getAiQuota(db,settings,{tenantSlug:'site-a',env,fetchImpl:async()=>{throw Error('offline')},useCache:false});assert.equal(q.source,'license_unavailable');assert.equal(q.remaining,0);
 const input={source:'fixture release article 1',type:'straight',siteName:'fixture',fetchImpl:fake,generate:async()=>{generated++;return {ok:true,provider:'fixture',draft:{title:'fixture',body:'fixture'}}}};
 let r=await generateLicensedDraft(db,cfg,input);assert.equal(r.status,503);assert.equal(r.error,'settlement_pending');assert.equal(generated,1);
 r=await generateLicensedDraft(db,cfg,input);assert.equal(r.status,200);assert.equal(r.usage.used,1);assert.equal(generated,1);
 r=await generateLicensedDraft(db,cfg,input);assert.equal(r.status,200);assert.equal(generated,1);assert.equal(r.usage.used,1);
 assert.equal(calls.filter(x=>x.b?.action==='reserve').length,1);
 const failure={...input,source:'fixture release article 2',generate:async()=>{generated++;return {ok:false}}};
 r=await generateLicensedDraft(db,cfg,failure);assert.equal(r.status,502);assert.equal(generated,2);assert.equal([...entries.values()].filter(s=>s==='released').length,1);
 r=await generateLicensedDraft(db,cfg,failure);assert.equal(r.status,502);assert.equal(generated,2);
 assert.equal(countLocalUsage(db,month),0);
 const partial=licenseConfig({ONJO_LICENSE_KEY:env.ONJO_LICENSE_KEY},'site-a');assert.equal(partial.configured,true);assert.equal(partial.writeReady,false);
 q=await getAiQuota(db,settings,{env:{ONJO_LICENSE_KEY:env.ONJO_LICENSE_KEY},fetchImpl:()=>{throw Error('must not call')},useCache:false});assert.equal(q.source,'license_unavailable');assert.equal(q.remaining,0);
 let requestCount=0;
 r=await generateLicensedDraft(db,cfg,{...input,source:'fixture release article 3',generate:async()=>{throw Error('must not generate')},fetchImpl:async(url,opts)=>{if(url.endsWith('/verify'))return fake(url,opts);requestCount++;return reply({ok:false,error:'quota_exceeded'},429);}});assert.equal(r.status,429);assert.equal(requestCount,1);
 db.close();
}

/* ---------------------------------- 3) 온조 기본지침 프롬프트 · 유형 · 정규화 ---------------------------------- */
{
  assert.deepEqual(AI_DRAFT_TYPES.map((t) => t.label), [
    '스트레이트 보도자료', '동정([동정] 이름 직함)', '신년사·송년사', '인터뷰·대담', '기획·해설',
  ]);
  assert.equal(normalizeDraftType('동정'), 'people');
  assert.equal(normalizeDraftType('신년사·송년사'), 'greeting');
  assert.equal(normalizeDraftType('인터뷰·대담'), 'interview');
  assert.equal(normalizeDraftType('기획·해설'), 'feature');
  assert.equal(normalizeDraftType('무엇이든'), 'straight');

  const p = buildArticlePrompt({ source: '세종시가 12월 30일 청년 주거 대책을 발표했다.', type: 'straight', siteName: '굿뉴스365' });
  for (const k of ['27자', '40자', '추정', '날조', 'ai_summary', 'JSON', '추정·날조·보완하지 않는다', '기사체', 'image_caption', 'image_credit', 'tags']) assert.ok(p.system.includes(k), k);
  assert.ok(p.system.includes('image_credit'));
  assert.ok(p.system.includes('기사 유형은 스트레이트 보도자료'));
  assert.ok(buildArticlePrompt({ source: 'x', type: 'people' }).system.includes('[동정] 이름 직함'));
  assert.ok(buildArticlePrompt({ source: 'x', type: 'greeting' }).system.includes('신년사·송년사'));
  assert.ok(buildArticlePrompt({ source: 'x', type: 'interview' }).system.includes('Q. 질문'));
  assert.ok(buildArticlePrompt({ source: 'x', type: 'feature' }).system.includes('기획·해설'));

  // 제목 공백 포함 최대 27자 · 부제 1줄 최대 40자
  assert.ok(clampTitle('충남도, 겨울철 도로 제설 대책 가동').length <= 27);
  const long = clampTitle('세종시가 내년도 청년 주거 안정 대책을 대대적으로 발표하고 월세 보조를 확대한다');
  assert.ok(long.length <= AI_TITLE_MAX_CHARS, `title ${long.length}`);
  assert.ok(!long.endsWith(' ') && !long.endsWith(','));
  const sub = clampSubtitle('월세 보조 1500가구 확대\n전세자금 대출도 늘려\n신청은 1월 2일부터');
  assert.ok(!sub.includes('\n') && sub.length <= AI_SUBTITLE_MAX_CHARS, sub);
  assert.equal(cleanBody('# 소제목\n- 항목 하나\n**굵은** 본문입니다.\n\n\n\n둘째 문단입니다.'), '소제목\n항목 하나\n굵은 본문입니다.\n\n둘째 문단입니다.');
  assert.equal(normalizeTags(['세종시', '#예산', ' 세종시 ', '복지']), '세종시, 예산, 복지');

  // 모델 응답 정규화 — 마크다운 코드 펜스, 긴 제목/부제, 배열 태그
  const parsed = parseDraftJson('```json\n{"title":"세종시, 2027년 청년 주거 안정 종합 대책 전격 발표","subtitle":"월세 보조 1500가구·전세자금 대출 확대\\n신청 기간 1월 2일부터 2월 28일까지","summary":"세종시가 청년 주거 안정 종합 대책을 발표했다.","body":"**세종시**가 30일 대책을 발표했다.\\n\\n- 월세 보조를 확대한다.","tags":["세종시","청년주거","#대책"]}\n```');
  assert.ok(parsed);
  const nd = normalizeDraft(parsed, 'straight');
  assert.ok(nd.title.length <= 27, nd.title);
  assert.ok(!nd.subtitle.includes('\n') && nd.subtitle.length <= 40, nd.subtitle);
  assert.equal(nd.ai_summary, '세종시가 청년 주거 안정 종합 대책을 발표했다.');
  assert.ok(!nd.body.includes('**') && !nd.body.includes('- '), nd.body);
  assert.equal(nd.tags, '세종시, 청년주거, 대책');
  assert.equal(nd.image_caption, '');
  assert.equal(nd.image_credit, '');
  const nd2 = normalizeDraft({ title: '제목', subtitle: '', summary: '요약', body: '본문이다.\n\n둘째 문단.', tags: '태그', image_caption: '세종시청 전경\n촬영', image_credit: ' 세종시 ' }, 'straight');
  assert.equal(nd2.image_caption, '세종시청 전경 촬영');
  assert.equal(nd2.image_credit, '세종시');
  // 동정 유형은 제목에 [동정] 말머리 강제
  const people = normalizeDraft({ title: '홍길동 세종시장, 취약계층 방문', subtitle: '', summary: '요약', body: '본문이다.' }, 'people');
  assert.ok(people.title.startsWith('[동정] '), people.title);
  assert.ok(people.title.length <= 27, people.title);
}

/* ---------------------------------- 4) AI 제공자 호출 (OPENAI 우선 → GEMINI 폴백) ---------------------------------- */
const sampleAiJson = JSON.stringify({
  title: '세종시, 청년 주거 대책 발표',
  subtitle: '월세 보조 1500가구 확대',
  ai_summary: '세종시가 청년 1500가구에 월세 보조를 확대한다.',
  body: '세종시가 30일 청년 주거 안정 대책을 발표했다.\n\n월세 보조는 1500가구로 늘어난다.',
  tags: '세종시, 청년주거, 월세보조',
  image_caption: '세종시청 전경',
  image_credit: '세종시',
});
function openaiRes(content = sampleAiJson) {
  return { ok: true, status: 200, json: async () => ({ model: 'gpt-6-luna', choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 240, total_tokens: 360 } }) };
}
function geminiRes(text = sampleAiJson) {
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) };
}
{
  const source = '세종시는 12월 30일 청년 1500가구에 월세 보조를 확대하는 청년 주거 안정 대책을 발표했다. 신청 기간은 1월 2일부터 2월 28일까지다.';
  let seen = [];
  const okFetch = async (url, opts) => { seen.push({ url: String(url), opts }); return openaiRes(); };

  // 1차 OPENAI_API_KEY 사용
  let r = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-test-1', GEMINI_API_KEY: 'AIza-test-1' }, fetchImpl: okFetch });
  assert.equal(r.ok, true);
  assert.equal(r.provider, 'openai');
  assert.equal(r.model, 'gpt-6-luna');
  assert.equal(seen.length, 1);
  assert.ok(seen[0].url.endsWith('/chat/completions') && seen[0].url.includes('api.openai.com'));
  assert.equal(seen[0].opts.headers.Authorization, 'Bearer sk-test-1');
  const reqBody = JSON.parse(seen[0].opts.body);
  assert.equal(reqBody.response_format.type, 'json_object');
  assert.ok(reqBody.messages[0].content.includes('27자') && reqBody.messages[0].content.includes('날조'));
  assert.equal(r.draft.title, '세종시, 청년 주거 대책 발표');
  assert.ok(r.draft.subtitle.length <= 40);
  assert.equal(r.draft.tags, '세종시, 청년주거, 월세보조');
  assert.equal(r.draft.image_caption, '세종시청 전경');
  assert.equal(r.draft.image_credit, '세종시', 'credit confirmed in source is kept');

  // 원문에 없는 사진 출처(기관명)는 지어낸 것으로 보고 빈 값으로 비운다
  const fakeCredit = JSON.stringify({ title: '세종시, 청년 주거 대책 발표', subtitle: '', ai_summary: '요약', body: '세종시가 대책을 발표했다.', tags: '세종시, 청년주거', image_caption: '세종시청 전경', image_credit: '행정안전부' });
  const rf = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-test-1' }, fetchImpl: async () => openaiRes(fakeCredit) });
  assert.equal(rf.ok, true);
  assert.equal(rf.draft.image_caption, '세종시청 전경');
  assert.equal(rf.draft.image_credit, '', 'credit not found in source is cleared');

  // OPENAI 실패 → GEMINI_API_KEY 폴백
  seen = [];
  const fallbackFetch = async (url, opts) => {
    seen.push({ url: String(url), opts });
    if (String(url).includes('api.openai.com')) return { ok: false, status: 500, json: async () => ({}) };
    return geminiRes();
  };
  r = await generateArticleDraft({ source, type: 'feature', env: { OPENAI_API_KEY: 'sk-test-1', GEMINI_API_KEY: 'AIza-test-2' }, fetchImpl: fallbackFetch });
  assert.equal(r.ok, true);
  assert.equal(r.provider, 'gemini');
  assert.equal(seen.length, 2);
  assert.ok(seen[1].url.includes('generativelanguage.googleapis.com') && seen[1].url.includes('gemini-3.5-flash:generateContent'));
  assert.ok(seen[1].url.includes('key=AIza-test-2'));

  // GEMINI_API_KEY 만 있을 때
  seen = [];
  r = await generateArticleDraft({ source, type: 'interview', env: { GEMINI_API_KEY: 'AIza-test-3' }, fetchImpl: async (url, opts) => { seen.push(String(url)); return geminiRes(); } });
  assert.equal(r.ok, true);
  assert.equal(r.provider, 'gemini');
  assert.equal(seen.length, 1);

  // 키 미설정 → ai_not_configured (호출 없음)
  assert.equal(aiConfigured({}), false);
  r = await generateArticleDraft({ source, type: 'straight', env: {}, fetchImpl: async () => { throw new Error('must not call'); } });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'ai_not_configured');

  // 응답 JSON 파싱 불가 → ai_failed (재시도 소진)
  r = await generateArticleDraft({ source, type: 'straight', env: { OPENAI_API_KEY: 'sk-test-1' }, fetchImpl: async () => openaiRes('JSON 아님') });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'ai_failed');
}

/* ---------------------------------- 5) POST /api/admin/ai-draft 핸들러 (인증 · CSRF · 한도 · 차감) ---------------------------------- */
function mockRes() {
  const res = { status: 0, headers: {}, body: Buffer.alloc(0), writableEnded: false, writeHead(s, h) { this.status = s; this.headers = h || {}; }, end(b) { this.body = b ? Buffer.from(b) : Buffer.alloc(0); this.writableEnded = true; } };
  res.json = () => JSON.parse(res.body.toString('utf8'));
  return res;
}
function mockReq({ headers = {}, body = '' } = {}) {
  const req = Readable.from(body ? [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))] : []);
  req.method = 'POST';
  req.headers = headers;
  return req;
}
{
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const uid = Number(db.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)').run('admin', hashPassword('pw123456'), '관리자', 'admin', new Date().toISOString()).lastInsertRowid);
  const token = createSession(db, uid);
  const siteName = '테스트뉴스';
  const source = '세종시는 12월 30일 청년 1500가구에 월세 보조를 확대하는 청년 주거 안정 대책을 발표했다. 신청 기간은 1월 2일부터 2월 28일까지다.';
  const saveEnv = { ...process.env };
  const saveFetch = globalThis.fetch;
  const baseHeaders = () => ({ host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json', cookie: `ns_sid=${token}`, 'x-csrf-token': token });

  async function call(headers, body) {
    const req = mockReq({ headers, body });
    const res = mockRes();
    await adminAiDraft({ req, res, db, tenant: { slug: 'test-tenant' }, settings: getAllSettings(db), now: new Date().toISOString() }, res);
    return res;
  }
  const resetEnv = () => { for (const k of ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'OPENAI_MODEL', 'OPENAI_BASE_URL', 'GEMINI_MODEL', 'ONJO_LICENSE_URL', 'ONJO_LICENSE_KEY', 'ONJO_LICENSE_SITE_ID']) delete process.env[k]; };

  // (a) 미인증 → 401, 기록 없음
  resetEnv();
  let res = await call({ host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json' }, JSON.stringify({ source, type: 'straight' }));
  assert.equal(res.status, 401);
  assert.equal(res.json().error, 'unauthorized');
  assert.equal(countLocalUsage(db, kstMonthKey()), 0);

  // (b) CSRF 토큰 없음/불일치 → 403
  res = await call({ ...baseHeaders(), 'x-csrf-token': 'wrong' }, JSON.stringify({ source, type: 'straight' }));
  assert.equal(res.status, 403);
  assert.equal(res.json().error, 'csrf');

  // (c) 교차 출처(Origin 불일치) → 403
  res = await call({ ...baseHeaders(), origin: 'https://evil.example' }, JSON.stringify({ source, type: 'straight' }));
  assert.equal(res.status, 403);
  assert.equal(res.json().error, 'forbidden');

  // (d) 원문 누락 → 400
  res = await call(baseHeaders(), JSON.stringify({ source: '짧음', type: 'straight' }));
  assert.equal(res.status, 400);
  assert.equal(res.json().error, 'missing_source');

  // (e) API 키 미설정 → 503 안내, 0건 차감
  resetEnv();
  res = await call(baseHeaders(), JSON.stringify({ source, type: 'straight' }));
  assert.equal(res.status, 503);
  assert.equal(res.json().error, 'ai_not_configured');
  assert.ok(res.json().message.includes('AI API 키'));
  assert.equal(countLocalUsage(db, kstMonthKey()), 0);
  assert.equal(res.json().usage.used, 0);
  assert.equal(res.json().usage.remaining, 300);

  // (f) 성공 → 200 JSON(제목·부제·요약·본문·태그) + +1 기록, 응답에 API 키 문자열 없음
  const SECRET_OPENAI = 'sk-secret-sentinel-1234567890';
  process.env.OPENAI_API_KEY = SECRET_OPENAI;
  globalThis.fetch = async () => openaiRes();
  res = await call(baseHeaders(), JSON.stringify({ source, type: 'people' }));
  assert.equal(res.status, 200);
  const okBody = res.json();
  assert.equal(okBody.ok, true);
  assert.ok(okBody.title && okBody.subtitle && okBody.ai_summary && okBody.body && okBody.tags);
  assert.equal(okBody.image_caption, '세종시청 전경');
  assert.equal(okBody.image_credit, '세종시');
  assert.equal(okBody.draft.image_caption, '세종시청 전경');
  assert.equal(okBody.draft.image_credit, '세종시');
  assert.equal(okBody.draft.title, okBody.title);
  assert.equal(okBody.usage.used, 1);
  assert.equal(okBody.usage.remaining, 299);
  assert.equal(okBody.usage.limit, 300);
  assert.equal(countLocalUsage(db, kstMonthKey()), 1);
  assert.ok(!res.body.toString('utf8').includes(SECRET_OPENAI), 'API key must never appear in response');
  // DB 기록 확인
  const row = db.prepare('SELECT * FROM ai_usage_logs ORDER BY id DESC LIMIT 1').get();
  assert.equal(row.provider, 'openai');
  assert.equal(row.username, 'admin');
  assert.equal(row.input_chars, source.length);
  assert.ok(!JSON.stringify(row).includes(SECRET_OPENAI));

  // (g) AI 호출 실패 → 502, 0건 차감(사용량 변화 없음)
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  res = await call(baseHeaders(), JSON.stringify({ source, type: 'straight' }));
  assert.equal(res.status, 502);
  assert.equal(res.json().error, 'ai_failed');
  assert.equal(countLocalUsage(db, kstMonthKey()), 1);
  assert.equal(res.json().usage.remaining, 299);

  // (h) 월 한도 소진(설정 2건 → 현재 1건) 후 초과 요청 → 429, 호출 없음, 초과 기록 없음
  setSetting(db, 'ai_monthly_limit', '2');
  let called = 0;
  globalThis.fetch = async () => { called += 1; return openaiRes(); };
  res = await call(baseHeaders(), JSON.stringify({ source, type: 'straight' }));
  assert.equal(res.status, 200);
  assert.equal(res.json().usage.used, 2);
  assert.equal(res.json().usage.remaining, 0);
  assert.equal(called, 1);
  res = await call(baseHeaders(), JSON.stringify({ source, type: 'straight' }));
  assert.equal(res.status, 429);
  assert.equal(res.json().error, 'quota_exceeded');
  assert.equal(res.json().usage.remaining, 0);
  assert.equal(called, 1, 'AI provider must not be called after quota is exhausted');
  assert.equal(countLocalUsage(db, kstMonthKey()), 2, 'no record beyond limit');

  const editBody='세종시가 청년 1500가구에 지원한다고 밝혔다. 지원 결과는 확인되지 않았다.';
  const nowEdit=new Date().toISOString();
  const aid=Number(db.prepare("INSERT INTO articles (title,body,status,created_at,updated_at,source) VALUES (?,?,'draft',?,?,'admin')").run('청년 지원 계획',editBody,nowEdit,nowEdit).lastInsertRowid);
  const editPayload={article_id:aid,title:'청년 지원 계획',subtitle:'',article_body:editBody,type:'standard_news'};
  let summaryCalls=0;
  globalThis.fetch=async()=>{summaryCalls++;return openaiRes(JSON.stringify({ai_summary:'세종시가 청년 1500가구 지원 계획을 밝혔다.'}));};
  res=await call(baseHeaders(),JSON.stringify({...editPayload,mode:'summary'}));
  assert.equal(res.status,200);assert.equal(res.json().charged,0);assert.equal(res.json().usage.remaining,0);assert.equal(countLocalUsage(db,kstMonthKey()),2);
  res=await call(baseHeaders(),JSON.stringify({...editPayload,mode:'summary'}));
  assert.equal(res.status,200);assert.equal(summaryCalls,1,'same summary uses cache');
  res=await call(baseHeaders(),JSON.stringify({...editPayload,mode:'rewrite'}));
  assert.equal(res.status,429);assert.equal(summaryCalls,1);
  setSetting(db,'ai_monthly_limit','3');clearAiQuotaCache();
  globalThis.fetch=async()=>openaiRes(JSON.stringify({title:'청년 지원 계획',subtitle:'',body:'세종시가 청년 1600가구 지원을 밝혔다.',ai_summary:'요약'}));
  res=await call(baseHeaders(),JSON.stringify({...editPayload,mode:'rewrite'}));
  assert.equal(res.status,502,'altered number or qualifier rejected');assert.equal(countLocalUsage(db,kstMonthKey()),2);
  globalThis.fetch=async()=>openaiRes(JSON.stringify({title:'청년 지원 계획',subtitle:'',body:'세종시가 청년 1500가구에 지원한다고 밝혔다. 지원 결과는 확인되지 않았다.',ai_summary:'요약'}));
  res=await call(baseHeaders(),JSON.stringify({...editPayload,mode:'rewrite'}));
  assert.equal(res.status,200);assert.equal(res.json().usage.used,3);assert.equal(countLocalUsage(db,kstMonthKey()),3);
  assert.equal(db.prepare('SELECT body FROM articles WHERE id=?').get(aid).body,editBody,'AI preview does not save');
  res=await call(baseHeaders(),JSON.stringify({...editPayload,mode:'rewrite',article_body:editBody+' <img src="/uploads/a.jpg">'}));
  assert.equal(res.status,400);assert.equal(res.json().error,'embedded_media_protected');
  res=await call(baseHeaders(),JSON.stringify({...editPayload,mode:'rewrite',title:'[신년사] 홍길동'}));
  assert.equal(res.status,400);assert.equal(res.json().error,'greeting_protected');
  console.log('PASS edit summary zero at quota, cache, rewrite success 1, rejected 0, no automatic save');

  // (i) 비밀번호 눈 버튼이 있는 로그인/설정 화면은 서버 렌더 단계에서도 인증이 필요 없다
  assert.ok(loginPage({ settings: getAllSettings(db) }).includes('data-pw-toggle'));

  // 원복
  for (const k of Object.keys(process.env)) if (!(k in saveEnv)) delete process.env[k];
  Object.assign(process.env, saveEnv);
  globalThis.fetch = saveFetch;
}

/* ---------------------------------- 6) 화면 렌더링 — 대시보드 한도 카드 · 새 기사 AI 패널 · 비밀번호 눈 · 키 비노출 ---------------------------------- */
{
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const st = getAllSettings(db);
  const cats = [{ id: 1, slug: 'politics', name: '정치', sort: 1, parent_id: null }];
  const user = { role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-token-xyz' };
  const q = new URLSearchParams();
  const stats = { total: 0, visible: 0, published: 0, embargoReleased: 0, draft: 0, embargo: 0, bannersOn: 0, banners: 0, reportsNew: 0 };
  const storage = { totalBytes: 1024, uploadsBytes: 512, uploadFiles: 1, dbBytes: 512 };

  // 대시보드: 이번 달 사용량 / 월 한도(300) / 잔여 건수 카드가 상단(통계 그리드 위)에 표시
  const dash = dashboardPage({ settings: st, user, csrf: user.token, stats, storage, recent: [], query: q, aiQuota: { month: '2026-12', limit: 300, used: 5, remaining: 295, source: 'local' } });
  assert.ok(dash.includes('id="aiQuotaCard"'));
  assert.ok(dash.includes('이번 달 사용 <strong>5건</strong>'));
  assert.ok(dash.includes('월 한도 <strong>300건</strong>'));
  assert.ok(dash.includes('잔여 <strong>295</strong>건'));
  assert.ok(dash.includes('2026년 12월'));
  assert.ok(dash.indexOf('id="aiQuotaCard"') < dash.indexOf('class="stat-grid"'), 'quota card above stat grid');
  assert.ok(dash.includes('서버 자체 집계'));
  assert.ok(dash.includes('href="/admin/articles/new"'));
  // 카드형 한도 소진/라이선스 동기화 표시
  assert.ok(aiQuotaCard({ month: '2026-12', limit: 300, used: 300, remaining: 0, source: 'license' }).includes('is-empty'));
  assert.ok(aiQuotaCard({ month: '2026-12', limit: 300, used: 300, remaining: 0, source: 'license' }).includes('라이선스 서버 동기화'));
  const dashDefault = dashboardPage({ settings: st, user, csrf: user.token, stats, storage, recent: [], query: q });
  assert.ok(dashDefault.includes('id="aiQuotaCard"') && dashDefault.includes('월 한도 300건'));

  // 새 기사 작성: 제목 위에 ‘✨ AI 기사 자동 작성’ 패널 — 원문 입력란 · 5개 유형 칩 · 버튼
  const ed = editorPage({ settings: st, user, csrf: user.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [], aiQuota: { month: '2026-12', limit: 300, used: 5, remaining: 295, source: 'local' } });
  assert.ok(ed.includes('id="aiDraftPanel"'));
  assert.ok(ed.includes('✨ AI 기사 자동 작성'));
  assert.ok(ed.includes('id="aiDraftSource"'));
  assert.ok(ed.includes('id="aiDraftBtn"') && ed.includes('>✨ AI 기사 작성</button>'));
  for (const label of ['스트레이트 보도자료', '동정([동정] 이름 직함)', '신년사·송년사', '인터뷰·대담', '기획·해설']) assert.ok(ed.includes(`>${label}</span>`), label);
  assert.ok(ed.includes('data-endpoint="/api/admin/ai-draft"'));
  assert.ok(ed.includes('data-csrf="csrf-token-xyz"'));
  assert.ok(ed.includes('이번 달 잔여 <strong>295</strong>건'));
  assert.ok(ed.indexOf('id="aiDraftPanel"') < ed.indexOf('name="title"'), 'AI panel above title input');
  assert.ok(ed.indexOf('id="aiDraftPanel"') < ed.indexOf('id="editorForm"'), 'AI panel outside/before the article form');
  // 수정 화면에는 패널이 없다
  const edit = editorPage({ settings: st, user, csrf: user.token, article: { id: 7, title: '기존', subtitle: '', body: '본문', ai_summary: '', tags: '', category_id: 1, reporter: '', reporter_email: '', status: 'published', created_at: '', updated_at: '', image: '', image_caption: '', image_credit: '', is_top: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, article_type: 'news', video_url: '', video_orientation: '', views: 0 }, categories: cats, isNew: false, query: q, reporterOptions: [] });
  assert.ok(!edit.includes('id="aiDraftPanel"'));
  for(const x of ['aiEditorTools','aiEditorSummary','aiEditorRewrite','aiEditorApply','aiEditorClearSummary','온조 표준형','간결 팩트형','생활·체감형','정책·해설형','지역 밀착형']) assert.ok(edit.includes(x),x);
  assert.ok(!edit.includes('goodnews-straight'),'private house template not exposed');

  // 비밀번호 입력칸 눈 버튼 — 로그인 1개 · 설정 비밀번호 변경 3개
  const loginHtml = loginPage({ settings: st });
  assert.equal((loginHtml.match(/data-pw-toggle/g) || []).length, 1);
  assert.ok(loginHtml.includes('aria-label="비밀번호 표시"') && loginHtml.includes('aria-pressed="false"'));
  assert.ok(loginHtml.includes('/assets/admin.js?v=27'));
  const settingsHtml = settingsPage({ settings: st, user, csrf: user.token, storage, categories: cats, query: q });
  assert.equal((settingsHtml.match(/data-pw-toggle/g) || []).length, 3);
  for (const n of ['current', 'next', 'confirm']) assert.ok(settingsHtml.includes(`name="${n}"`));

  // 비밀키(환경변수)는 HTML·클라이언트 JS 어디에도 내려가지 않는다
  const SENT = { OPENAI_API_KEY: 'sk-sentinel-openai-000', GEMINI_API_KEY: 'AIza-sentinel-gemini-000', ONJO_LICENSE_KEY: 'ONJO-SENTINEL-LICENSE-000', ONJO_LICENSE_URL: 'https://sentinel-license.example' };
  const save = { ...process.env };
  Object.assign(process.env, SENT);
  try {
    const rendered = [
      dashboardPage({ settings: { ...st, site_name: '테스트뉴스' }, user, csrf: user.token, stats, storage, recent: [], query: q, aiQuota: { month: '2026-12', limit: 300, used: 0, remaining: 300, source: 'local' } }),
      editorPage({ settings: st, user, csrf: user.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [], aiQuota: { month: '2026-12', limit: 300, used: 0, remaining: 300, source: 'local' } }),
      loginPage({ settings: st }),
      settingsHtml,
    ].join('\n');
    const adminJs = read('src/public/admin.js');
    for (const [k, v] of Object.entries(SENT)) {
      assert.ok(!rendered.includes(v), `${k} must not appear in admin HTML`);
      assert.ok(!adminJs.includes(v), `${k} must not appear in admin.js`);
    }
    for (const word of ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'ONJO_LICENSE_KEY']) assert.ok(!rendered.includes(word) && !adminJs.includes(word), word);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in save)) delete process.env[k];
    Object.assign(process.env, save);
  }
  // admin.js 는 서버 엔드포인트만 호출하고 입력칸 type 을 text↔password 로 전환한다
  const adminJs = read('src/public/admin.js');
  assert.ok(adminJs.includes("credentials: 'same-origin'") && adminJs.includes("'X-CSRF-Token'"));
  assert.ok(adminJs.includes("input.type = show ? 'text' : 'password'"));
  assert.ok(adminJs.includes("aiFillField('image_caption', d.image_caption)") && adminJs.includes("aiFillField('image_credit', d.image_credit)"), 'caption/credit autofill');
  assert.ok(ed.includes('사진 설명(캡션)') && ed.includes('사진 출처(기관명)'));
  assert.ok(adminJs.includes("ev.target.closest('[data-pw-toggle]')"));
  // CSS — 눈 버튼 · 한도 카드 · AI 패널 스타일
  const css = read('src/public/admin.css');
  for (const sel of ['.pw-eye', '.pw-wrap', '.ai-quota-card', '.ai-quota-pill', '.ai-draft-card', '.ai-draft-chip']) assert.ok(css.includes(sel), sel);
}

/* ---------------------------------- 7) 서버 라우팅 배선 ---------------------------------- */
{
  const srv = read('server.mjs');
  assert.ok(srv.includes("decoded === '/api/admin/ai-draft'") && srv.includes('api.adminAiDraft(ctx, res)'));
  assert.ok(srv.indexOf("'/api/admin/ai-draft'") < srv.indexOf('return api.apiNotFound(ctx, res)'), 'ai-draft route before catch-all');
  const adm = read('src/routes/admin.mjs');
  assert.ok(adm.includes('getAiQuota(') && adm.includes('aiQuota'));
  const api = read('src/routes/api.mjs');
  assert.ok(api.includes('export async function adminAiDraft') && api.includes('getSessionUser(db, req)') && api.includes('checkCsrf(user,'));
  const views = read('src/views/admin.mjs');
  assert.ok(views.includes("admin.css?v=43") && views.includes("admin.js?v=27"));
}


/* ---------------------------------- 8) v14.42 본사(무제한) 매체 ---------------------------------- */
{
  // aiUnlimited 판별 — 환경변수 ONJO_AI_UNLIMITED=1 또는 설정 ai_monthly_limit 0·음수·'unlimited'
  assert.equal(aiUnlimited({}, {}), false);
  assert.equal(aiUnlimited({ ai_monthly_limit: '300' }, {}), false);
  assert.equal(aiUnlimited({}, { ONJO_AI_UNLIMITED: '1' }), true);
  assert.equal(aiUnlimited({}, { ONJO_AI_UNLIMITED: 'true' }), true);
  assert.equal(aiUnlimited({ ai_monthly_limit: '0' }, {}), true);
  assert.equal(aiUnlimited({ ai_monthly_limit: 'unlimited' }, {}), true);
  assert.equal(aiUnlimited({ ai_monthly_limit: '-5' }, {}), true);

  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const st = getAllSettings(db);
  recordAiUsage(db, { month: '2026-12', limit: 300, usedBase: 0 });
  recordAiUsage(db, { month: '2026-12', limit: 300, usedBase: 1 });
  let q = await getAiQuota(db, { ...st, ai_monthly_limit: '2' }, { now: new Date('2026-12-15T00:00:00.000Z'), env: {} });
  assert.deepEqual([!!q.unlimited, q.used, q.remaining], [false, 2, 0]);
  q = await getAiQuota(db, { ...st, ai_monthly_limit: '2' }, { now: new Date('2026-12-15T00:00:00.000Z'), env: { ONJO_AI_UNLIMITED: '1' } });
  assert.equal(q.unlimited, true);
  assert.equal(q.source, 'unlimited');
  assert.equal(q.used, 2);
  assert.equal(q.limit, null);
  assert.equal(q.remaining, null);
  assert.deepEqual(publicUsage(q), { month: '2026-12', limit: null, used: 2, remaining: null, source: 'unlimited', unlimited: true });
  q = await getAiQuota(db, { ...st, ai_monthly_limit: '0' }, { now: new Date('2026-12-15T00:00:00.000Z'), env: {} });
  assert.equal(q.unlimited, true);
  q = await getAiQuota(db, { ...st, ai_monthly_limit: 'unlimited' }, { now: new Date('2026-12-15T00:00:00.000Z'), env: {} });
  assert.equal(q.unlimited, true);
  // 무제한 기록은 한도로 막지 않고 계속 +1
  const rec3 = recordAiUsage(db, { month: '2026-12', limit: null, usedBase: 2, unlimited: true });
  assert.equal(rec3.ok, true);
  assert.equal(rec3.used, 3);
  assert.equal(rec3.unlimited, true);
  assert.equal(countLocalUsage(db, '2026-12'), 3);
  // 무제한 대시보드 카드: ‘이번 달 N건 사용 · 본사 무제한’
  const card = aiQuotaCard(q);
  assert.ok(card.includes('data-unlimited="1"') && card.includes('is-unlimited'));
  assert.ok(card.includes('건 사용 · 본사 무제한'));
  assert.ok(card.includes('본사 무제한'));
  assert.ok(!card.includes('ai-quota-bar'));
  const cats = [{ id: 1, slug: 'politics', name: '정치', sort: 1, parent_id: null }];
  const user = { role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-token-xyz' };
  const qs = new URLSearchParams();
  const stats = { total: 0, visible: 0, published: 0, embargoReleased: 0, draft: 0, embargo: 0, bannersOn: 0, banners: 0, reportsNew: 0 };
  const storage = { totalBytes: 1024, uploadsBytes: 512, uploadFiles: 1, dbBytes: 512 };
  const dash = dashboardPage({ settings: st, user, csrf: user.token, stats, storage, recent: [], query: qs, aiQuota: q });
  assert.ok(dash.includes('건 사용 · 본사 무제한') && dash.includes('이번 달 사용 <strong>2건</strong>'));
  const ed = editorPage({ settings: st, user, csrf: user.token, article: null, categories: cats, isNew: true, query: qs, reporterOptions: [], aiQuota: q });
  assert.ok(ed.includes('이번 달 <strong>2</strong>건 사용 · 본사 무제한'));
  assert.ok(ed.includes('ai-draft-quota is-unlimited'));
  const css = read('src/public/admin.css');
  assert.ok(css.includes('.ai-quota-card.is-unlimited') && css.includes('.ai-draft-quota.is-unlimited'));
  const adminJs = read('src/public/admin.js');
  assert.ok(adminJs.includes('u.unlimited') && adminJs.includes('건 사용 · 본사 무제한'));
  db.close();
}

/* ---------------------------------- 9) v14.42 무제한 API — 한도를 넘겨도 차단하지 않고 기록은 계속 ---------------------------------- */
{
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const uid = Number(db.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)').run('admin', hashPassword('pw123456'), '관리자', 'admin', new Date().toISOString()).lastInsertRowid);
  const token = createSession(db, uid);
  const source = '세종시는 12월 30일 청년 1500가구에 월세 보조를 확대하는 청년 주거 안정 대책을 발표했다. 신청 기간은 1월 2일부터 2월 28일까지다.';
  const saveEnv = { ...process.env };
  const saveFetch = globalThis.fetch;
  for (const k of ['ONJO_LICENSE_URL', 'ONJO_LICENSE_KEY', 'ONJO_LICENSE_SITE_ID', 'ONJO_AI_UNLIMITED', 'OPENAI_API_KEY', 'GEMINI_API_KEY']) delete process.env[k];
  process.env.OPENAI_API_KEY = 'sk-unlimited-test-1234567890';
  process.env.ONJO_AI_UNLIMITED = '1';
  setSetting(db, 'ai_monthly_limit', '1');
  recordAiUsage(db, { month: kstMonthKey(), limit: 1, usedBase: 0 });
  globalThis.fetch = async () => openaiRes();
  const headers = { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json', cookie: `ns_sid=${token}`, 'x-csrf-token': token };
  const run = async () => {
    const res = mockRes();
    await adminAiDraft({ req: mockReq({ headers, body: JSON.stringify({ source, type: 'straight' }) }), res, db, tenant: { slug: 'test-tenant' }, settings: getAllSettings(db), now: new Date().toISOString() }, res);
    return res;
  };
  let r = await run();
  assert.equal(r.status, 200);
  let b = r.json();
  assert.equal(b.ok, true);
  assert.equal(b.usage.unlimited, true);
  assert.equal(b.usage.limit, null);
  assert.equal(b.usage.used, 2);
  assert.equal(b.usage.source, 'unlimited');
  assert.equal(countLocalUsage(db, kstMonthKey()), 2);
  // 설정 ai_monthly_limit '0' 도 무제한
  delete process.env.ONJO_AI_UNLIMITED;
  setSetting(db, 'ai_monthly_limit', '0');
  r = await run();
  assert.equal(r.status, 200);
  assert.equal(r.json().usage.unlimited, true);
  assert.equal(countLocalUsage(db, kstMonthKey()), 3);
  for (const k of Object.keys(process.env)) if (!(k in saveEnv)) delete process.env[k];
  Object.assign(process.env, saveEnv);
  delete process.env.ONJO_AI_UNLIMITED;
  globalThis.fetch = saveFetch;
  db.close();
}

console.log('PASS ai-draft');
