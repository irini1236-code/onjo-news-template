// v14.93: 본문·제목·부제·캡션 자동 정제 — 한글/워드 태그·서식 제거 · AI 흔적 정제 · 직선따옴표 통일
//   · src/text-norm.mjs — sanitizeArticleBody() · sanitizePlainText() · sanitizePlainFields()
//   · 적용 경로: 관리자 저장(admin.mjs) · 온조 API POST/PATCH(api.mjs) · AI 초안(ai.mjs) · 관리자 에디터 붙여넣기(views/admin.mjs)
//   · 예외 보존: 신년사·송년사·인사말 원문(굽은따옴표) · photo_only 본문 무변경 · <img src alt> · 유튜브 <iframe> · 안전 <a href>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { sanitizeArticleBody, sanitizePlainText, sanitizePlainFields } from '../src/text-norm.mjs';
import { normalizeDraft } from '../src/ai.mjs';
import { createArticle, patchArticle } from '../src/routes/api.mjs';
import { articleSave } from '../src/routes/admin.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const CURLY = /[‘’“”]/;

/* ============================================================
 * 1) sanitizeArticleBody — 한글·워드 복붙 서식 제거 · AI 흔적 정제 · 콘텐츠 태그 보존
 * ============================================================ */
// ① 한글(HWP)·워드(Word) 복붙 HTML — font·span·style·class·face·size·color·mso 주석·o:p 모두 제거
const wordHtml = '<!-- [if gte mso 9]><xml><o:OfficeDocumentSettings><o:AllowPNG/></o:OfficeDocumentSettings></xml><![endif]-->\n'
  + '<p class="MsoNormal" style="font-family:함초롬바탕;font-size:18pt;color:red" lang="ko" dir="ltr" data-hwp-para="1">'
  + '<font face="함초롬바탕" size="4" color="red" data-mso-misc="x">'
  + '<span style="font-size:18pt;color:red;font-family:함초롬바탕">‘인용’ 문장입니다.\u200b</span></font><o:p></o:p></p>\n'
  + '<p class="MsoNormal"><span style="font-size:10pt">**AI 강조** 둘째 문단\u00a0입니다.</span></p>';
const wordOut = sanitizeArticleBody(wordHtml);
assert.equal(wordOut, "<p>'인용' 문장입니다.</p>\n<p>AI 강조 둘째 문단 입니다.</p>", '한글/워드 복붙 서식 제거 · 본문 문단 보존');
for (const bad of ['<font', '</font', '<span', 'style=', 'class=', 'face=', 'color=', 'data-hwp', 'data-mso', 'MsoNormal', 'o:p', 'mso 9', '\u200b', '\u00a0', '**']) {
  assert.ok(!wordOut.includes(bad), '제거되어야 함: ' + bad);
}

// ② 곡선 따옴표 → 직선 · 제로폭 문자(ZWSP/ZWNJ/ZWJ/BOM) 제거 · NBSP→공백 · 마크다운 흔적 제거
const traces = '“곡선 따옴표”와 ‘작은따옴표’\u200c\u200d\ufeff\n## 소제목 흔적\n**굵은 강조** 문장\n---\n마지막 문장입니다.';
assert.equal(sanitizeArticleBody(traces), '"곡선 따옴표"와 \'작은따옴표\'\n소제목 흔적\n굵은 강조 문장\n\n마지막 문장입니다.', 'AI·마크다운 흔적 정제 + 직선따옴표');
assert.equal(sanitizePlainText('“곡선 따옴표”와 ‘작은따옴표’\u200b\u200c\u200d\ufeff'), '"곡선 따옴표"와 \'작은따옴표\'', '평문 정제 제로폭·따옴표');
assert.equal(sanitizeArticleBody('보통 문장 3 < 5 이고 A & B 이다.'), '보통 문장 3 < 5 이고 A & B 이다.', '일반 문장 기호·꺾쇠 보존');

// ③ 본문 이미지 <img src alt> 보존 · 서식 속성 제거
const imgIn = '<img src="/uploads/photo.jpg" alt="‘시상식’ 현장" style="width:800px;border:1px" class="wp-image" data-ke-size="1">';
assert.equal(sanitizeArticleBody(imgIn), '<img src="/uploads/photo.jpg" alt="‘시상식’ 현장">', '<img src alt> 보존 · 서식 속성 제거');
// ④ 유튜브 <iframe> 보존 · 유튜브가 아닌 iframe 제거
const ytIn = '<iframe width="560" height="315" src="https://www.youtube.com/embed/abcdefghijk" frameborder="0" allowfullscreen style="border:1px"></iframe>';
assert.equal(sanitizeArticleBody(ytIn), '<iframe src="https://www.youtube.com/embed/abcdefghijk" width="560" height="315" allowfullscreen frameborder="0"></iframe>', '유튜브 iframe 보존');
assert.equal(sanitizeArticleBody('<iframe src="https://evil.example/x"></iframe>본문'), '본문', '비유튜브 iframe 제거');
// ⑤ 안전한 링크만 <a href> 보존(위험 스킴은 태그만 벗김) · 표·figure·p·br 보존
assert.equal(sanitizeArticleBody('<a href="https://x.kr/news?a=1" onclick="evil()" style="color:red">링크</a>'), '<a href="https://x.kr/news?a=1">링크</a>', '안전 링크 href 보존');
assert.equal(sanitizeArticleBody('<a href="javascript:alert(1)">나쁜 링크</a>'), '나쁜 링크', '위험 링크 스킴 제거');
const contentIn = '<figure class="x"><img src="/a.jpg" alt="사진"><figcaption style="font-size:9pt">설명</figcaption></figure>'
  + '<table border="1" style="width:100%"><tr><td width="80" style="color:red">셀1</td><th scope="col">셀2</th></tr></table>'
  + '<p>문단<br style="x">줄바꿈</p>';
assert.equal(sanitizeArticleBody(contentIn),
  '<figure><img src="/a.jpg" alt="사진"><figcaption>설명</figcaption></figure>'
  + '<table><tr><td>셀1</td><th scope="col">셀2</th></tr></table>'
  + '<p>문단<br>줄바꿈</p>', 'figure·figcaption·표·p·br 등 콘텐츠 태그 보존');
// ⑥ HTML 속성 따옴표 보존 — 속성값 안의 `>` 와 굽은따옴표에서 태그를 끊지 않는다
assert.equal(sanitizeArticleBody('<img src="x" alt="A > “B”">본문 “인용” ‘강조’'),
  '<img src="x" alt="A > “B”">본문 "인용" \'강조\'', 'HTML 속성 따옴표·값 보존');
assert.equal(sanitizeArticleBody('<a href="https://x.kr/‘a’?q=“b”" title="‘제목’">‘링크’</a>'),
  '<a href="https://x.kr/‘a’?q=“b”" title="‘제목’">\'링크\'</a>', '<a> 속성 따옴표 보존');
// ⑦ 빈 서식 래퍼 정리 · script/style 내용 제거 · 신년사 원문(preserveQuotes) 보존
assert.equal(sanitizeArticleBody('<span></span><span style="color:red"></span><b></b><p>본문</p>'), '<p>본문</p>', '빈 서식 래퍼 정리');
assert.equal(sanitizeArticleBody('<script>alert(1)</script>본문<style>p{color:red}</style>끝'), '본문끝', 'script·style 제거');
assert.equal(sanitizeArticleBody('‘원문’ “그대로” <font face="x">신년사</font>', { preserveQuotes: true }), '‘원문’ “그대로” 신년사', 'preserveQuotes — 신년사 본문 굽은따옴표 보존');
// ⑧ 멱등 · 비문자열 타입 보존
const once = sanitizeArticleBody(wordHtml);
assert.equal(sanitizeArticleBody(once), once, 'santizeArticleBody 멱등');
assert.equal(sanitizeArticleBody(null), null, 'null 그대로');
assert.equal(sanitizePlainText(123), 123, '문자열 아니면 그대로');

/* ============================================================
 * 2) sanitizePlainText — 제목·부제·캡션·대체문구·AI 요약 평문 정제 (부제 줄바꿈 보존!)
 * ============================================================ */
assert.equal(sanitizePlainText('충남도, ‘적극행정’ <b>우수기관</b>\u200b 선정'), "충남도, '적극행정' 우수기관 선정", '제목 태그·제로폭·직선따옴표');
assert.equal(sanitizePlainText('## 충남도 <font face="함초롬바탕">우수기관</font>\n**선정**'), "충남도 우수기관\n선정", '제목 마크다운·태그 제거');
assert.equal(sanitizePlainText('첫 줄 “부제”\n둘째 줄 <span style="font-size:18pt">끝</span>\u00a0'), '첫 줄 "부제"\n둘째 줄 끝', '부제 줄바꿈 보존·태그·따옴표 정제');
assert.equal(sanitizePlainText('**핵심** 요약\u200b\n## 둘째 줄'), '핵심 요약\n둘째 줄', 'AI 요약 마크다운·제로폭 정제');
assert.equal(sanitizePlainText('‘시상식’ <span style="color:red">현장</span>'), "'시상식' 현장", '캡션 정제');
// sanitizePlainFields — 요청 객체의 평문 필드 일괄 정제(제자리) · 본문은 건드리지 않는다
const form = { title: '‘제목’ <font face="x">정제</font>', subtitle: '‘부제’\n둘째', image_caption: '‘캡션’\u200b', image_alt: '‘대체’', ai_summary: '**요약**', body: '“본문” <font face="x">그대로</font>', tags: '‘태그’' };
sanitizePlainFields(form);
assert.equal(form.title, "'제목' 정제");
assert.equal(form.subtitle, "'부제'\n둘째");
assert.equal(form.image_caption, "'캡션'");
assert.equal(form.image_alt, "'대체'");
assert.equal(form.ai_summary, '요약');
assert.equal(form.body, '“본문” <font face="x">그대로</font>', '본문은 sanitizePlainFields 대상 아님(별도 sanitizeArticleBody)');
assert.equal(form.tags, '‘태그’', '태그는 건드리지 않음');

/* ============================================================
 * 3) AI 초안(normalizeDraft) — 제목·부제·본문·캡션·요약 자동 정제
 * ============================================================ */
const aiDraft = normalizeDraft({
  title: '세종시 ‘청년’ <font face="함초롬바탕">대책</font> 발표\u200b',
  subtitle: '**월세 보조** “1500가구”\n## 신청 기간',
  ai_summary: '‘청년 주거’ <b>대책</b> 요약\u200b',
  body: '세종시가 “청년 주거 대책”을 발표했다.\u200b\n\n<b>**월세 보조**</b>를 1500가구로 늘린다.',
  image_caption: '‘발표회’ <span style="font-size:9pt">현장</span>',
}, 'straight');
assert.equal(aiDraft.title, "세종시 '청년' 대책 발표");
assert.equal(aiDraft.subtitle, '월세 보조 "1500가구" 신청 기간');
assert.equal(aiDraft.ai_summary, "'청년 주거' 대책 요약");
assert.equal(aiDraft.body, '세종시가 "청년 주거 대책"을 발표했다.\n\n월세 보조를 1500가구로 늘린다.');
assert.equal(aiDraft.image_caption, "'발표회' 현장");
const aiGreet = normalizeDraft({ title: '[신년사] 보령시장', body: '‘희망찬 새해’ “함께 갑시다” <font face="x">시민 여러분</font>.' }, 'greeting');
assert.equal(aiGreet.body, '‘희망찬 새해’ “함께 갑시다” 시민 여러분.', 'AI 신년사 — 서식만 제거, 굽은따옴표 원문 보존');

/* ============================================================
 * 4) 온조 API POST / PATCH — 자동 정제 저장 · photo_only 본문 무변경
 * ============================================================ */
const hdb = new DatabaseSync(':memory:');
initSchema(hdb);
const hs = getAllSettings(hdb);
hs.site_name = '온조데일리';
hs.api_key = 'fixture-v1493-key';
const now = '2026-12-31T00:00:00.000Z';
const apiServer = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const ctx = { db: hdb, settings: hs, tenant: { slug: 'test' }, categories: [], now, req, res, query: u.searchParams, method: req.method, user: null };
  try {
    if (p === '/api/onjo/articles' && req.method === 'POST') return await createArticle(ctx, res);
    const m = /^\/api\/onjo\/articles\/(\d+)$/.exec(p);
    if (m && req.method === 'PATCH') return await patchArticle(ctx, res, Number(m[1]));
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => apiServer.listen(0, '127.0.0.1', r));
const apiBase = `http://127.0.0.1:${apiServer.address().port}`;
const apiReq = async (method, p, body) => {
  const r = await fetch(apiBase + p, { method, headers: { 'Content-Type': 'application/json', 'X-API-Key': 'fixture-v1493-key' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, j: await r.json().catch(() => null) };
};
const rowOf = (id) => hdb.prepare('SELECT * FROM articles WHERE id = ?').get(id);

try {
  const bodyIn = '<!-- [if gte mso 9]><xml></xml><![endif]--><p style="font-family:함초롬바탕"><font face="함초롬바탕">‘현장’ 소식입니다.\u200b</font></p>\n\n**AI 강조** 문단 <img src="/uploads/p.jpg" alt="‘사진’" style="width:10px">';
  const c1 = await apiReq('POST', '/api/onjo/articles', {
    title: '충남도, ‘적극행정’ <span style="color:red">우수기관</span> 선정',
    subtitle: '첫 줄 “부제”\n둘째 줄 <b>끝</b>',
    body: bodyIn,
    image_caption: '‘시상식’ <font face="x">현장</font>',
    image_alt: '‘시상식’ <b>현장</b> 사진',
  });
  assert.equal(c1.status, 201, JSON.stringify(c1.j));
  const r1 = rowOf(c1.j.id);
  assert.equal(r1.title, "충남도, '적극행정' 우수기관 선정", 'API POST 제목 자동 정제');
  assert.equal(r1.subtitle, '첫 줄 "부제"\n둘째 줄 끝', 'API POST 부제 — 줄바꿈 보존 + 정제');
  assert.equal(r1.body, "<p>'현장' 소식입니다.</p>\n\nAI 강조 문단 <img src=\"/uploads/p.jpg\" alt=\"‘사진’\">", 'API POST 본문 자동 정제 · img 보존');
  assert.equal(r1.image_caption, "'시상식' 현장", 'API POST 캡션 정제');
  assert.equal(r1.image_alt, "'시상식' 현장 사진", 'API POST 대체문구 정제');

  const p1 = await apiReq('PATCH', `/api/onjo/articles/${c1.j.id}`, {
    title: '충남도 ‘적극행정’ <i>대상</i>\u200b',
    subtitle: '“새” 부제\n<b>둘째 줄</b>',
    body: '## 소제목\n“새 인용” **굵게**\n\n---\n\n둘째 문단\u00a0입니다.',
    image_caption: '‘새’ <span style="font-size:9pt">캡션</span>',
  });
  assert.equal(p1.status, 200, JSON.stringify(p1.j));
  const r1b = rowOf(c1.j.id);
  assert.equal(r1b.title, "충남도 '적극행정' 대상");
  assert.equal(r1b.subtitle, '"새" 부제\n둘째 줄');
  assert.equal(r1b.body, '소제목\n"새 인용" 굵게\n\n둘째 문단 입니다.');
  assert.equal(r1b.image_caption, "'새' 캡션");

  // 신년사(greeting_box) — 본문 굽은따옴표는 원문 보존, 제목·부제·캡션은 직선 통일(기존 v14.74 동작 유지)
  const greetBody = '‘희망찬 새해’를 맞아 “함께 갑시다”라고 밝혔다. <font face="함초롬바탕">시민 여러분</font>';
  const c2 = await apiReq('POST', '/api/onjo/articles', { title: '[신년사] 테스트시장', subtitle: '“새해” 인사', body: greetBody, body_layout: 'greeting_box', status: 'draft', image_caption: '‘신년사’ 발표' });
  assert.equal(c2.status, 201, JSON.stringify(c2.j));
  assert.equal(rowOf(c2.j.id).body, '‘희망찬 새해’를 맞아 “함께 갑시다”라고 밝혔다. 시민 여러분', '신년사 본문 — 서식만 제거, 굽은따옴표 보존');
  assert.equal(rowOf(c2.j.id).subtitle, '"새해" 인사', '신년사 부제는 직선 통일');

  const apiSrc = read('src/routes/api.mjs');
  assert.ok(apiSrc.includes("import { sanitizeArticleBody, sanitizePlainText, sanitizePlainFields } from '../text-norm.mjs';"), 'API text-norm import');
  assert.ok(apiSrc.includes('sanitizePlainFields(f);'), 'API 평문 필드 정제');
  assert.ok(apiSrc.includes("sanitizeArticleBody(normalizeArticleBody(pick(f, ['body', 'content', 'text'], 100000)), { preserveQuotes: bodyGreeting })"), 'API POST 본문 정제');
  assert.ok(apiSrc.includes('j.image_caption = sanitizePlainText(j.image_caption);'), 'photo_only 캡션 정제');
  assert.ok(apiSrc.includes('const photoCaption = normalizeQuotes(j.image_caption), photoAlt = normalizeQuotes(j.image_alt);'), 'photo_only 기존 정규화 유지');
} finally {
  apiServer.close();
}

/* ============================================================
 * 5) 관리자 저장(POST /admin/articles/save) — 새 기사 작성 · 수정
 * ============================================================ */
const adb = new DatabaseSync(':memory:');
initSchema(adb);
const atNow = '2026-12-31T00:00:00.000Z';
adb.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('society','사회',1,NULL,?)").run(atNow);
const adminId = Number(adb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)')
  .run('admin', hashPassword('pw-test-123'), '관리자', 'admin@test.kr', 'admin', atNow).lastInsertRowid);
const adminToken = createSession(adb, adminId);
const tenant = { slug: 'test', db: adb, uploadsDir: path.join(os.tmpdir(), 'onjo-v1493-test-uploads'), dbPath: ':memory:' };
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
  let r = await adminPost({
    _csrf: adminToken, id: '',
    title: '충남도 ‘적극행정’ <font face="함초롬바탕">우수기관</font> 선정\u200b',
    subtitle: '“현장 중심” 경영\n**성과** 인정',
    body: '<!-- [if gte mso 9]><xml></xml><![endif]--><p class="MsoNormal" style="font-family:함초롬바탕"><span style="font-size:18pt;color:red">‘현장’ 소식입니다.</span></p>\n\n**AI 강조** 문단\u00a0입니다.\n\n<img src="/uploads/a.jpg" alt="‘속성’ 설명" style="width:10px">',
    image_caption: '‘시상식’ <span style="color:red">현장</span>\u200b',
    ai_summary: '**핵심** 요약 <b>문장</b>',
    status: 'published', published_at_input: '', published_at_orig: '',
  });
  assert.equal(r.status, 302, r.loc);
  const a1 = abyTitle("충남도 '적극행정' 우수기관 선정");
  assert.ok(a1, '관리자 저장 — 제목 자동 정제');
  assert.equal(a1.subtitle, '"현장 중심" 경영\n성과 인정', '관리자 저장 — 부제 줄바꿈 보존 + 정제');
  assert.equal(a1.body, "<p>'현장' 소식입니다.</p>\n\nAI 강조 문단 입니다.\n\n<img src=\"/uploads/a.jpg\" alt=\"‘속성’ 설명\">", '관리자 저장 — 본문 태그·서식·흔적 정제 · img 보존');
  assert.equal(a1.image_caption, "'시상식' 현장", '관리자 저장 — 캡션 정제');
  assert.equal(a1.ai_summary, '핵심 요약 문장', '관리자 저장 — AI 요약 정제');

  // 신년사 — 본문 원문(굽은따옴표) 보존 + 서식만 제거
  r = await adminPost({ _csrf: adminToken, id: '', title: '[신년사] <b>테스트시장</b>', subtitle: '“새해” 인사', body: '‘희망찬 새해’를 맞아 “함께” 가자고 <font face="x">말했다</font>.', status: 'draft' });
  assert.equal(r.status, 302, r.loc);
  const a2 = abyTitle('[신년사] 테스트시장');
  assert.ok(a2, '신년사 저장 — 제목 태그만 제거');
  assert.equal(a2.body, '‘희망찬 새해’를 맞아 “함께” 가자고 말했다.', '관리자 저장 신년사 — 굽은따옴표 보존, 서식 제거');
  assert.equal(a2.subtitle, '"새해" 인사');

  // 수정 저장 — 본문·제목 자동 정제
  r = await adminPost({ _csrf: adminToken, id: String(a1.id), title: '충남도 ‘적극행정’ 대상', subtitle: '‘현장’ 경영', body: '## 소제목\n“새 인용” **문단**\n\n---\n\n둘째 문단\u200b입니다.', status: 'published', published_at_input: '', published_at_orig: '' });
  assert.equal(r.status, 302, r.loc);
  const a4 = arow(a1.id);
  assert.equal(a4.title, "충남도 '적극행정' 대상");
  assert.equal(a4.body, '소제목\n"새 인용" 문단\n\n둘째 문단입니다.');

  const adminSrc = read('src/routes/admin.mjs');
  assert.ok(adminSrc.includes("import { sanitizeArticleBody, sanitizePlainText, sanitizePlainFields } from '../text-norm.mjs';"), '관리자 text-norm import');
  assert.ok(adminSrc.includes('sanitizePlainFields(f);'), '관리자 평문 필드 정제');
  assert.ok(adminSrc.includes('sanitizeArticleBody(normalizeArticleBody(String(f.body || \'\')), { preserveQuotes: bodyGreeting })'), '관리자 본문 정제');
  assert.ok(adminSrc.includes('isGreetingPreservedArticle(title, existing && existing.body_layout)'), '관리자 신년사 예외 유지');

  // 관리자 에디터 — 붙여넣기(paste) HTML → 온조 표준 본문 변환 스크립트 포함
  const viewSrc = read('src/views/admin.mjs');
  assert.ok(viewSrc.includes("onjoBodyFromHtml") && viewSrc.includes("addEventListener('paste'") && viewSrc.includes('textarea[name="body"]'), '관리자 에디터 붙여넣기 정제 스크립트');
} finally {
  adminServer.close();
}

console.log('v1493 body sanitize OK');
