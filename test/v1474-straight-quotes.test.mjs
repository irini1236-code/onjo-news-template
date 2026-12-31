// v14.74: 직선따옴표 공통 정규화(‘ ’ → ' · “ ” → ") — util.normalizeQuotes · AI 기사 작성/다시 다듬기 · 온조 API · 관리자 저장 (3곳 공통)
//   예외: 신년사·송년사·인사말 원문 보존 기사(제목 · body_layout=greeting_box)는 본문 원문 유지
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { normalizeQuotes, isGreetingPreservedArticle } from '../src/util.mjs';
import { buildArticlePrompt, normalizeDraft } from '../src/ai.mjs';
import { createArticle, patchArticle, getArticleApi } from '../src/routes/api.mjs';
import { articleSave } from '../src/routes/admin.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const CURLY = /[‘’“”]/;

/* ============================================================
 * 1) normalizeQuotes — 치환 정확성 · HTML 태그 속성/URL 보존 · 타입 보존
 * ============================================================ */
assert.equal(normalizeQuotes('‘국감 우수의원’'), "'국감 우수의원'", '작은따옴표 쌍');
assert.equal(normalizeQuotes('“현장 중심 경영”'), '"현장 중심 경영"', '큰따옴표 쌍');
assert.equal(normalizeQuotes('그는 ‘좋다’고 “말했다”'), "그는 '좋다'고 \"말했다\"", '한 문장 안 섞임');
assert.equal(normalizeQuotes('평문 그대로'), '평문 그대로', '굽은따옴표 없으면 그대로');
assert.equal(normalizeQuotes(''), '', '빈 문자열');
assert.equal(normalizeQuotes(null), null, 'null 은 그대로');
assert.equal(normalizeQuotes(undefined), undefined, 'undefined 는 그대로');
assert.equal(normalizeQuotes(123), 123, '문자열이 아니면 그대로(타입 보존)');

// HTML 태그 속성·URL 안쪽의 굽은따옴표는 건드리지 않고 태그 바깥 글자만 직선으로
const htmlIn = '인용 “발언” <a href="https://x.kr/‘a’?q=“b”" title="‘제목’">링크 ‘텍스트’</a> 끝 “마무리”';
const htmlOut = '인용 "발언" <a href="https://x.kr/‘a’?q=“b”" title="‘제목’">링크 \'텍스트\'</a> 끝 "마무리"';
assert.equal(normalizeQuotes(htmlIn), htmlOut, 'HTML <a> 속성·URL 보존 · 바깥 글자만 직선화');
const imgHtml = '문단 “설명”\n\n<img src="/uploads/photo.jpg" alt="‘사진’ 설명"> 다음 ‘인용’이다.';
assert.equal(normalizeQuotes(imgHtml), '문단 "설명"\n\n<img src="/uploads/photo.jpg" alt="‘사진’ 설명"> 다음 \'인용\'이다.', '본문 <img> 태그 속성 보존');
assert.equal(normalizeQuotes('<img src="/a.jpg" alt="‘그대로’">'), '<img src="/a.jpg" alt="‘그대로’">', '태그뿐이면 무변경');
// v14.78 회귀: 속성값 안에 `>` 가 있어도 태그를 끊지 않고 HTML 구조를 보존한다
assert.equal(normalizeQuotes('<img src="x" alt="A > “B”">본문 “인용” ‘강조’'), '<img src="x" alt="A > “B”">본문 "인용" \'강조\'', '속성값 `>` 경계 — 태그 보존 · 바깥 글자만 직선화');
// 두 번 적용해도 같은 결과(멱등)
const once = normalizeQuotes(htmlIn);
assert.equal(normalizeQuotes(once), once, '멱등');

/* ============================================================
 * 2) isGreetingPreservedArticle — 신년사·송년사·인사말 원문 보존 판별
 * ============================================================ */
assert.equal(isGreetingPreservedArticle('[신년사] 엄승용 보령시장'), true, '[신년사] 제목');
assert.equal(isGreetingPreservedArticle('[송년사] 한 해를 돌아보며'), true, '[송년사] 제목');
assert.equal(isGreetingPreservedArticle('새해 인사말 드립니다'), true, '인사말 제목');
assert.equal(isGreetingPreservedArticle('보령시장 신년사 발표'), true, '제목에 신년사 포함');
assert.equal(isGreetingPreservedArticle('일반 기사 제목', 'greeting_box'), true, 'body_layout=greeting_box');
assert.equal(isGreetingPreservedArticle('일반 기사 제목', ''), false, '일반 기사');
assert.equal(isGreetingPreservedArticle('', ''), false, '빈 제목');

/* ============================================================
 * 3) AI 경로 — 프롬프트 직선따옴표 규칙 · normalizeDraft(작성·다시 다듬기 출력)
 * ============================================================ */
const prompt = buildArticlePrompt({ source: '보령시가 새해 인사를 전했다.', type: 'straight', siteName: '굿뉴스365' });
assert.ok(prompt.system.includes('굽은따옴표(‘ ’ “ ”)는 쓰지 않는다'), '프롬프트에 직선따옴표 규칙 명시');
assert.ok(prompt.system.includes('직선(곧은) 따옴표'), '프롬프트에 직선따옴표 문구');
const rwPrompt = buildArticlePrompt({ source: '보령시가 새해 인사를 전했다.', type: 'straight', rewrite: true });
assert.ok(rwPrompt.system.includes('굽은따옴표(‘ ’ “ ”)는 쓰지 않는다'), '다시 다듬기 프롬프트에도 같은 규칙');

const nd = normalizeDraft({
  title: '충남도, ‘적극행정’ 우수기관 선정',
  subtitle: '‘현장 중심’ 경영 성과 인정',
  summary: '요약 문장.',
  body: '도는 “현장 중심 경영”으로 ‘적극행정’ 우수기관에 선정됐다고 30일 밝혔다.\n\n둘째 문단 ‘인용’이다.',
  tags: '충남도, 적극행정',
  image_caption: '‘시상식’ 현장',
  image_credit: '충남도',
}, 'straight');
assert.equal(nd.title, "충남도, '적극행정' 우수기관 선정", 'AI 제목 직선화');
assert.equal(nd.subtitle, "'현장 중심' 경영 성과 인정", 'AI 부제 직선화');
assert.equal(nd.body, '도는 "현장 중심 경영"으로 \'적극행정\' 우수기관에 선정됐다고 30일 밝혔다.\n\n둘째 문단 \'인용\'이다.', 'AI 본문 직선화');
assert.equal(nd.image_caption, "'시상식' 현장", 'AI 캡션 직선화');
assert.ok(!CURLY.test(nd.title + nd.subtitle + nd.body + nd.image_caption), 'AI 출력에 굽은따옴표 없음');

// 신년사·송년사 원문 보존 — 제목에 신년사가 있으면 AI 출력 본문도 원문 유지(제목·부제·캡션은 직선화)
const ndG = normalizeDraft({
  title: '[신년사] 보령시장',
  subtitle: '“새해” 인사',
  body: '시민 여러분, ‘희망찬 새해’를 맞아 “함께 갑시다”라고 말씀드립니다.\n\n둘째 문단 ‘원문’ 그대로.',
  image_caption: '‘신년사’ 발표',
}, 'greeting');
assert.equal(ndG.body, '시민 여러분, ‘희망찬 새해’를 맞아 “함께 갑시다”라고 말씀드립니다.\n\n둘째 문단 ‘원문’ 그대로.', '신년사 제목 → AI 본문 굽은따옴표 유지');
assert.equal(ndG.subtitle, '"새해" 인사', '부제는 직선화');
assert.equal(ndG.image_caption, "'신년사' 발표", '캡션은 직선화');

// AI 경로 소스 — normalizeDraft · rewrite 부제 · 프롬프트 규칙
const aiSrc = read('src/ai.mjs');
assert.ok(aiSrc.includes('normalizeQuotes(clampTitle('), 'AI 제목 정규화 호출');
assert.ok(aiSrc.includes('normalizeQuotes(clampSubtitle('), 'AI 부제 정규화 호출');
assert.ok(aiSrc.includes("draft.subtitle=normalizeQuotes(rawSubs.join('\\n'));"), '다시 다듬기(rewrite) 부제 정규화');
assert.ok(aiSrc.includes('굽은따옴표(‘ ’ “ ”)는 쓰지 않는다'), '프롬프트 규칙');

/* ============================================================
 * 4) 온조 API — POST /api/onjo/articles · PATCH /api/onjo/articles/:id
 * ============================================================ */
const hdb = new DatabaseSync(':memory:');
initSchema(hdb);
const hs = getAllSettings(hdb);
hs.site_name = '온조데일리';
hs.api_key = 'fixture-quote-key';
const now = '2026-12-31T00:00:00.000Z';
const apiServer = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const ctx = { db: hdb, settings: hs, tenant: { slug: 'test' }, categories: [], now, req, res, query: u.searchParams, method: req.method, user: null };
  try {
    if (p === '/api/onjo/articles' && req.method === 'POST') return await createArticle(ctx, res);
    const m = /^\/api\/onjo\/articles\/(\d+)$/.exec(p);
    if (m && req.method === 'GET') return getArticleApi(ctx, res, Number(m[1]));
    if (m && req.method === 'PATCH') return await patchArticle(ctx, res, Number(m[1]));
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => apiServer.listen(0, '127.0.0.1', r));
const apiBase = `http://127.0.0.1:${apiServer.address().port}`;
const apiReq = async (method, p, body) => {
  const r = await fetch(apiBase + p, { method, headers: { 'Content-Type': 'application/json', 'X-API-Key': 'fixture-quote-key' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, j: await r.json().catch(() => null) };
};
const rowOf = (id) => hdb.prepare('SELECT * FROM articles WHERE id = ?').get(id);

try {
  /* A) POST 일반 기사 — 제목·부제·본문·캡션·alt 모두 직선화 · 본문 <img> 속성은 보존 */
  const bodyIn = '도는 “현장 중심 경영”으로 ‘적극행정’ 우수기관에 선정됐다고 30일 밝혔다.\n\n<img src="/uploads/photo.jpg" alt="‘시상식’ 현장">\n\n둘째 문단 “인용” 끝.';
  const c1 = await apiReq('POST', '/api/onjo/articles', {
    title: '충남도, ‘적극행정’ 우수기관 선정',
    subtitle: '‘현장 중심 경영’ 성과 인정',
    body: bodyIn,
    image_caption: '‘시상식’에서 상을 받는 모습',
    image_alt: '‘시상식’ 현장 사진',
  });
  assert.equal(c1.status, 201, JSON.stringify(c1.j));
  const r1 = rowOf(c1.j.id);
  assert.equal(r1.title, "충남도, '적극행정' 우수기관 선정", 'API POST 제목 직선화');
  assert.equal(r1.subtitle, "'현장 중심 경영' 성과 인정", 'API POST 부제 직선화');
  assert.equal(r1.body, '도는 "현장 중심 경영"으로 \'적극행정\' 우수기관에 선정됐다고 30일 밝혔다.\n\n<img src="/uploads/photo.jpg" alt="‘시상식’ 현장">\n\n둘째 문단 "인용" 끝.', 'API POST 본문 직선화 · <img> 속성 보존 · 문단 유지');
  assert.equal(r1.image_caption, "'시상식'에서 상을 받는 모습", 'API POST 캡션 직선화');
  assert.equal(r1.image_alt, "'시상식' 현장 사진", 'API POST alt 직선화');

  /* B) POST 신년사(body_layout=greeting_box) — 본문 원문 유지 · 제목/부제/캡션은 직선화 */
  const greetBody = '‘희망찬 새해’를 맞아 “함께 갑시다”라고 밝혔다.\n\n둘째 문단 ‘인사’다.';
  const c2 = await apiReq('POST', '/api/onjo/articles', {
    title: '[신년사] 테스트시장',
    subtitle: '“새해” 인사',
    body: greetBody,
    body_layout: 'greeting_box',
    status: 'draft',
    image_caption: '‘신년사’ 발표',
  });
  assert.equal(c2.status, 201, JSON.stringify(c2.j));
  const r2 = rowOf(c2.j.id);
  assert.equal(r2.body, greetBody, '신년사(greeting_box) 본문은 굽은따옴표 그대로 보존');
  assert.equal(r2.title, '[신년사] 테스트시장', '신년사 제목');
  assert.equal(r2.subtitle, '"새해" 인사', '신년사 부제는 직선화');
  assert.equal(r2.image_caption, "'신년사' 발표", '신년사 캡션은 직선화');

  /* C) POST 제목에 [송년사] 포함(본문 배치 없음) — 본문 원문 유지 */
  const c3 = await apiReq('POST', '/api/onjo/articles', { title: '[송년사] 테스트시장', body: '‘한 해’를 돌아보며 “감사”를 전했다.' });
  assert.equal(c3.status, 201, JSON.stringify(c3.j));
  assert.equal(rowOf(c3.j.id).body, '‘한 해’를 돌아보며 “감사”를 전했다.', '제목에 송년사 포함 → 본문 보존');

  /* D) POST 일반 기사(본문에만 '신년사'라는 낱말) — 본문은 직선화 */
  const c4 = await apiReq('POST', '/api/onjo/articles', { title: '충남도, 새해 첫 행사 개최', body: '도는 “새해 첫 행사”에서 ‘인사말’을 전했다.' });
  assert.equal(c4.status, 201, JSON.stringify(c4.j));
  assert.equal(rowOf(c4.j.id).body, '도는 "새해 첫 행사"에서 \'인사말\'을 전했다.', '일반 기사 본문 직선화');

  /* E) PATCH 일반 기사 — 제목·부제·본문·캡션 직선화 */
  const p1 = await apiReq('PATCH', `/api/onjo/articles/${c1.j.id}`, {
    title: '충남도, ‘적극행정’ 1위',
    subtitle: '‘현장’ 경영',
    body: '“새 인용” 문단.\n\n둘째 ‘문단’이다.',
    image_caption: '‘새’ 캡션',
  });
  assert.equal(p1.status, 200, JSON.stringify(p1.j));
  const r1b = rowOf(c1.j.id);
  assert.equal(r1b.title, "충남도, '적극행정' 1위", 'API PATCH 제목 직선화');
  assert.equal(r1b.subtitle, "'현장' 경영", 'API PATCH 부제 직선화');
  assert.equal(r1b.body, '"새 인용" 문단.\n\n둘째 \'문단\'이다.', 'API PATCH 본문 직선화');
  assert.equal(r1b.image_caption, "'새' 캡션", 'API PATCH 캡션 직선화');

  /* F) PATCH 신년사 본문 — 원문 유지 */
  const p2 = await apiReq('PATCH', `/api/onjo/articles/${c2.j.id}`, { body: '“새해” 인사를 다시 적었다.' });
  assert.equal(p2.status, 200, JSON.stringify(p2.j));
  assert.equal(rowOf(c2.j.id).body, '“새해” 인사를 다시 적었다.', 'API PATCH 신년사 본문은 원문 유지');

  /* G) PATCH 로 제목에 신년사가 새로 들어오면 본문 원문 유지 */
  const p3 = await apiReq('PATCH', `/api/onjo/articles/${c4.j.id}`, { title: '[신년사] 새 제목', body: '“원문” 그대로.' });
  assert.equal(p3.status, 200, JSON.stringify(p3.j));
  assert.equal(rowOf(c4.j.id).body, '“원문” 그대로.', 'PATCH 새 제목이 신년사 → 본문 보존');
  assert.equal(rowOf(c4.j.id).title, '[신년사] 새 제목');

  /* H) API 소스 — 사진 전용 교체(photo_only)도 캡션·alt 직선화 */
  const apiSrc = read('src/routes/api.mjs');
  assert.ok(apiSrc.includes('const photoCaption = normalizeQuotes(j.image_caption), photoAlt = normalizeQuotes(j.image_alt);'), 'photo_only 캡션·alt 정규화');
  assert.ok(apiSrc.includes('.run(saved.url,photoCaption,j.image_credit,photoAlt,saved.sha256'), 'photo_only UPDATE 에 정규화 값 사용');
  assert.ok(apiSrc.includes('isGreetingPreservedArticle(title, bodyLayout)'), 'API POST 신년사 예외');
  assert.ok(apiSrc.includes('isGreetingPreservedArticle(existing.title, existing.body_layout)'), 'API PATCH 신년사 예외');
} finally {
  apiServer.close();
}

/* ============================================================
 * 5) 관리자 저장 — POST /admin/articles/save (새 기사 작성 · 수정)
 * ============================================================ */
const adb = new DatabaseSync(':memory:');
initSchema(adb);
const atNow = '2026-12-31T00:00:00.000Z';
adb.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('society','사회',1,NULL,?)").run(atNow);
const adminId = Number(adb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)')
  .run('admin', hashPassword('pw-test-123'), '관리자', 'admin@test.kr', 'admin', atNow).lastInsertRowid);
const adminToken = createSession(adb, adminId);
const tenant = { slug: 'test', db: adb, uploadsDir: path.join(os.tmpdir(), 'onjo-v1474-test-uploads'), dbPath: ':memory:' };
const adminServer = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  req.headers.origin = req.headers.host ? `http://${req.headers.host}` : '';
  const user = getSessionUser(adb, { headers: req.headers });
  const ctx = { req, res, db: adb, tenant, user, query: u.searchParams, categories: listCategories(adb), now: atNow, settings: getAllSettings(adb) };
  if (req.method === 'POST' && u.pathname === '/admin/articles/save') return articleSave(ctx);
  res.writeHead(404); res.end('nf');
});
await new Promise((r) => adminServer.listen(0, '127.0.0.1', r));
const adminBase = `http://127.0.0.1:${adminServer.address().port}`;
const adminPost = async (fields) => {
  const r = await fetch(adminBase + '/admin/articles/save', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${adminToken}` }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: r.headers.get('location') || '' };
};
const arow = (id) => adb.prepare('SELECT * FROM articles WHERE id = ?').get(id);
const abyTitle = (title) => adb.prepare('SELECT * FROM articles WHERE title = ? ORDER BY id DESC').get(title);

try {
  /* A) 새 기사 — 제목·부제·본문·캡션 직선화 · 본문 <img> 속성 보존 */
  let r = await adminPost({
    _csrf: adminToken, id: '', title: '충남도 ‘적극행정’ 우수기관', subtitle: '“현장 중심” 경영',
    body: '도는 “현장 중심 경영”으로 ‘적극행정’ 우수기관에 선정됐다.\n\n둘째 문단 “인용” 끝.\n\n<img src="/uploads/a.jpg" alt="‘속성’ 그대로">',
    image_caption: '‘시상식’ 현장', status: 'published', published_at_input: '', published_at_orig: '',
  });
  assert.equal(r.status, 302, r.loc);
  const a1 = abyTitle("충남도 '적극행정' 우수기관");
  assert.ok(a1, '관리자 저장 제목 직선화');
  assert.equal(a1.subtitle, '"현장 중심" 경영', '관리자 저장 부제 직선화');
  assert.equal(a1.body, '도는 "현장 중심 경영"으로 \'적극행정\' 우수기관에 선정됐다.\n\n둘째 문단 "인용" 끝.\n\n<img src="/uploads/a.jpg" alt="‘속성’ 그대로">', '관리자 저장 본문 직선화 · <img> 속성 보존');
  assert.equal(a1.image_caption, "'시상식' 현장", '관리자 저장 캡션 직선화');

  /* B) 새 신년사(제목에 [신년사]) — 본문 원문 유지 */
  r = await adminPost({ _csrf: adminToken, id: '', title: '[신년사] 테스트시장', subtitle: '“새해” 인사', body: '‘희망찬 새해’를 맞아 “함께” 가자고 말했다.', image_caption: '‘신년사’ 발표', status: 'draft' });
  assert.equal(r.status, 302, r.loc);
  const a2 = abyTitle('[신년사] 테스트시장');
  assert.ok(a2, '신년사 저장');
  assert.equal(a2.body, '‘희망찬 새해’를 맞아 “함께” 가자고 말했다.', '관리자 저장 신년사 본문 보존');
  assert.equal(a2.subtitle, '"새해" 인사', '신년사 부제는 직선화');
  assert.equal(a2.image_caption, "'신년사' 발표", '신년사 캡션은 직선화');

  /* C) 기존 신년사(body_layout=greeting_box) 수정 — 본문 원문 유지 · 기존 image_alt/caption 도 직선 통일 */
  const gBody = '‘원문’ 인사.\n\n“그대로” 둔다.';
  const gId = Number(adb.prepare(`INSERT INTO articles (title, body, body_layout, image, image_alt, image_caption, status, created_at, updated_at, published_at, source) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run('[신년사] 원문 시장', gBody, 'greeting_box', '/uploads/g.jpg', '‘원문’ 사진', '‘원문’ 캡션', 'published', atNow, atNow, atNow, 'admin').lastInsertRowid);
  r = await adminPost({ _csrf: adminToken, id: String(gId), title: '[신년사] 원문 시장', body: gBody, image_caption: '‘원문’ 캡션', status: 'published', published_at_input: '', published_at_orig: '' });
  assert.equal(r.status, 302, r.loc);
  const a3 = arow(gId);
  assert.equal(a3.body, gBody, '기존 신년사 수정 → 본문 원문 유지');
  assert.equal(a3.image_caption, "'원문' 캡션", '기존 신년사 캡션 직선화');
  assert.equal(a3.image_alt, "'원문' 사진", '기존 image_alt 직선화');

  /* D) 기존 일반 기사 수정 — 제목·부제·본문·캡션 직선화 */
  r = await adminPost({ _csrf: adminToken, id: String(a1.id), title: '충남도 ‘적극행정’ 대상', subtitle: '‘현장’ 경영', body: '“새 인용” 문단.\n\n둘째 ‘문단’이다.', image_caption: '‘새’ 캡션', status: 'published', published_at_input: '', published_at_orig: '' });
  assert.equal(r.status, 302, r.loc);
  const a4 = arow(a1.id);
  assert.equal(a4.title, "충남도 '적극행정' 대상", '관리자 수정 제목 직선화');
  assert.equal(a4.subtitle, "'현장' 경영", '관리자 수정 부제 직선화');
  assert.equal(a4.body, '"새 인용" 문단.\n\n둘째 \'문단\'이다.', '관리자 수정 본문 직선화');
  assert.equal(a4.image_caption, "'새' 캡션", '관리자 수정 캡션 직선화');

  /* E) 관리자 소스 확인 */
  const adminSrc = read('src/routes/admin.mjs');
  assert.ok(adminSrc.includes('normalizeQuotes(str(f.title, 200))'), '관리자 저장 제목 정규화');
  assert.ok(adminSrc.includes('normalizeQuotes(str(f.subtitle, 300))'), '관리자 저장 부제 정규화');
  assert.ok(adminSrc.includes('normalizeQuotes(str(f.image_caption, 200))'), '관리자 저장 캡션 정규화');
  assert.ok(adminSrc.includes('isGreetingPreservedArticle(title, existing && existing.body_layout)'), '관리자 저장 신년사 예외');
} finally {
  adminServer.close();
}

console.log('v1474 straight quotes OK');
