// v14.78: 웹 원본 3건 일괄 수리 (3곳 공통)
//   ① 온조 API POST/PATCH 미래 엠바고 가드 (R23) — 해제 전 published 차단
//   ② normalizeQuotes HTML 속성값 안 `>` 경계 버그 수정 (v14.74 회귀) — 태그 보존 · 본문만 직선화
//   ③ PATCH image_alt 갱신 누락 수정 (R57) — 트림·직선따옴표 정규화 · 신년사 본문 예외 유지
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings } from '../src/db.mjs';
import { normalizeQuotes } from '../src/util.mjs';
import { createArticle, patchArticle, getArticleApi } from '../src/routes/api.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

/* ============================================================
 * 1) normalizeQuotes — HTML 속성값 안의 `>` 에서 태그를 끊지 않는다 (v14.74 회귀)
 * ============================================================ */
// 대표 재현 케이스 — HTML 구조 100% 보존 + 본문 텍스트만 직선화
const reproIn = '<img src="x" alt="A > “B”">본문 “인용” ‘강조’';
const reproOut = '<img src="x" alt="A > “B”">본문 "인용" \'강조\'';
assert.equal(normalizeQuotes(reproIn), reproOut, '재현 케이스 — alt 속성의 `>`·굽은따옴표 보존 · 본문만 직선화');
assert.equal(normalizeQuotes(reproOut), reproOut, '멱등');
assert.ok(reproOut.startsWith('<img src="x" alt="A > “B”">'), 'HTML 태그 구조 그대로');
assert.ok(reproOut.startsWith('<img src="x" alt="A > “B”">'), '속성 구분 따옴표 그대로(깨지지 않음)');
assert.ok(!reproOut.includes('alt="A > "B""'), 'v14.74 깨짐 형태(alt="A > "B"")가 아니다');

// 작은따옴표 속성 · 여러 태그 · 태그 사이 텍스트
assert.equal(
  normalizeQuotes("<a href='x' title='A > “B”'>“링크”</a> ‘밖’ <span data-x=\"1 > ‘2’\">“안”</span>"),
  "<a href='x' title='A > “B”'>\"링크\"</a> '밖' <span data-x=\"1 > ‘2’\">\"안\"</span>",
  '작은따옴표·큰따옴표 속성 모두 `>` 경계 보존 · 태그 바깥 글자만 직선화'
);
// 일반 글자의 `<` 는 태그로 보지 않는다
assert.equal(normalizeQuotes('3 < 5 “인용” 그리고 < 7 ‘결론’'), '3 < 5 "인용" 그리고 < 7 \'결론\'', '일반 글자 `<` 는 그대로');
// 태그 속성 안 `<` 도 태그 안으로 본다
assert.equal(
  normalizeQuotes('<img src="x" alt="A < “B” > C">본문 “인용”'),
  '<img src="x" alt="A < “B” > C">본문 "인용"',
  '속성값 안 `<` 이후의 `>` 도 태그 끝으로 오인하지 않음'
);
// 닫는 `>` 가 없는 깨진 `<img` 는 태그로 보지 않아 예전처럼 전체 직선화
assert.equal(normalizeQuotes('<img src="x" alt="“a”'), '<img src="x" alt=""a"', '닫히지 않은 태그는 직선화(무한 루프 없음)');
// URL·기존 케이스 보존 확인
assert.equal(normalizeQuotes('인용 “발언” <a href="https://x.kr/‘a’">링크 ‘텍스트’</a>'), '인용 "발언" <a href="https://x.kr/‘a’">링크 \'텍스트\'</a>', '기존 동작 유지');

/* ============================================================
 * 2) 온조 API — 미래 엠바고 가드 (R23) + PATCH image_alt (R57)
 * ============================================================ */
const db = new DatabaseSync(':memory:');
initSchema(db);
const settings = getAllSettings(db);
settings.site_name = '온조데일리';
settings.api_key = 'fixture-v1478-key';
const tenant = { slug: 'test', db, uploadsDir: path.join(os.tmpdir(), 'onjo-v1478-test-uploads'), dbPath: ':memory:' };
const apiServer = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const ctx = { db, settings, tenant, categories: [], req, res, query: u.searchParams, method: req.method, user: null };
  try {
    if (p === '/api/onjo/articles' && req.method === 'POST') return await createArticle(ctx, res);
    const m = /^\/api\/onjo\/articles\/(\d+)$/.exec(p);
    if (m && req.method === 'GET') return getArticleApi(ctx, res, Number(m[1]));
    if (m && req.method === 'PATCH') return await patchArticle(ctx, res, Number(m[1]));
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => apiServer.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${apiServer.address().port}`;
const api = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-API-Key': 'fixture-v1478-key' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, j: await r.json().catch(() => null) };
};
const rowOf = (id) => db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
const countAll = () => Number(db.prepare('SELECT COUNT(*) AS n FROM articles').get().n);
const kst = (ms) => {
  const d = new Date(ms + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};
const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();
const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
const futureKst = kst(Date.now() + 2 * 3600 * 1000);
const futureKstIso = new Date(Date.parse(futureKst.replace(' ', 'T') + ':00+09:00')).toISOString();

try {
  /* A) POST — 미래 엠바고 + published 는 409 로 차단(기사 미생성) */
  const beforePost = countAll();
  let r = await api('POST', '/api/onjo/articles', { title: '조기 공개 차단', body: '본문입니다.', status: 'published', embargo_at: futureIso });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  assert.equal(r.j.ok, false);
  assert.equal(r.j.error, 'embargo_not_over');
  assert.equal(r.j.embargo_at, futureIso);
  assert.ok(r.j.message.includes('엠바고 해제 시각 전에는 출력할 수 없습니다'), 'POST 차단 메시지');
  assert.equal(countAll(), beforePost, 'POST 차단 시 기사가 만들어지지 않는다');

  /* A-2) POST — KST 입력 형식(YYYY-MM-DD HH:mm) 미래 · 상태 별칭(출력됨) 도 차단 */
  r = await api('POST', '/api/onjo/articles', { title: '조기 공개 차단 KST', body: '본문입니다.', status: 'published', embargo_at: futureKst });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  assert.equal(r.j.embargo_at, futureKstIso, 'KST 입력 → ISO 변환값');
  r = await api('POST', '/api/onjo/articles', { title: '조기 공개 차단 별칭', body: '본문입니다.', status: '출력됨', embargo_at: futureIso });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  assert.equal(countAll(), beforePost, '별칭 포함 차단 시 기사 미생성');

  /* B) POST — 과거(이미 해제된) embargo_at + published 는 정상 통과 */
  r = await api('POST', '/api/onjo/articles', { title: '해제된 엠바고 공개', body: '본문입니다.', status: 'published', embargo_at: pastIso });
  assert.equal(r.status, 201, JSON.stringify(r.j));
  const passedId = r.j.id;
  assert.equal(rowOf(passedId).status, 'published');
  assert.equal(rowOf(passedId).embargo_at, null, 'published 기사에 과거 embargo_at 은 저장하지 않는다');
  assert.ok(rowOf(passedId).published_at, 'published_at 기록');

  /* C) POST — status=embargo + 미래 embargo_at 은 정상 예약 */
  r = await api('POST', '/api/onjo/articles', { title: '미래 엠바고 예약', body: '본문입니다.', status: 'embargo', embargo_at: futureIso });
  assert.equal(r.status, 201, JSON.stringify(r.j));
  const embId = r.j.id;
  assert.equal(rowOf(embId).status, 'embargo');
  assert.equal(rowOf(embId).embargo_at, futureIso);

  /* D) POST — status=draft + 미래 embargo_at 은 막지 않는다(공개 아님) */
  r = await api('POST', '/api/onjo/articles', { title: '등록대기 초안', body: '본문입니다.', status: 'draft', embargo_at: futureIso });
  assert.equal(r.status, 201, JSON.stringify(r.j));

  /* E) PATCH — 기존 레코드의 미래 embargo_at 해제 전 published 전환 차단 */
  r = await api('PATCH', `/api/onjo/articles/${embId}`, { status: 'published' });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  assert.equal(r.j.error, 'embargo_not_over');
  assert.equal(r.j.embargo_at, futureIso);
  assert.equal(rowOf(embId).status, 'embargo', '차단 시 상태 유지');
  assert.equal(rowOf(embId).embargo_at, futureIso, '차단 시 해제 시각 유지');

  /* F) PATCH — embargo_at 을 비워 보내도 기존 미래 엠바고를 앞당겨 우회하지 못한다 */
  r = await api('PATCH', `/api/onjo/articles/${embId}`, { status: 'published', embargo_at: '' });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  assert.equal(rowOf(embId).status, 'embargo');
  assert.equal(rowOf(embId).embargo_at, futureIso);

  /* G) PATCH — 상태 별칭(출력됨) · 미래 embargo_at 재지정 도 차단 */
  r = await api('PATCH', `/api/onjo/articles/${embId}`, { status: '출력됨' });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  r = await api('PATCH', `/api/onjo/articles/${embId}`, { status: 'published', embargo_at: futureIso });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  assert.equal(rowOf(embId).status, 'embargo');

  /* H) PATCH — 엠바고 기사의 제목·본문 수정(status 미변경)은 정상 통과 */
  r = await api('PATCH', `/api/onjo/articles/${embId}`, { title: '엠바고 제목 수정', body: '본문 수정입니다.' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(embId).title, '엠바고 제목 수정');
  assert.equal(rowOf(embId).status, 'embargo', '제목 수정은 엠바고 유지');
  assert.equal(rowOf(embId).embargo_at, futureIso);

  /* I) PATCH — published 기사에 미래 embargo_at 을 새로 붙이는 것도 차단 */
  r = await api('PATCH', `/api/onjo/articles/${passedId}`, { embargo_at: futureIso });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  assert.equal(rowOf(passedId).embargo_at, null);

  /* J) PATCH — 해제 시각이 지난 엠바고 기사는 published 전환 정상 통과 */
  r = await api('POST', '/api/onjo/articles', { title: '해제 시각 지난 엠바고', body: '본문입니다.', status: 'embargo', embargo_at: pastIso });
  assert.equal(r.status, 201, JSON.stringify(r.j));
  const pastEmbId = r.j.id;
  r = await api('PATCH', `/api/onjo/articles/${pastEmbId}`, { status: 'published' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(pastEmbId).status, 'published');
  assert.equal(rowOf(pastEmbId).embargo_at, null);

  /* K) PATCH — 등록대기 초안에 적어 둔 희망 엠바고(미래)가 해제 전이면 출력 차단 · 비운 뒤에는 통과 */
  r = await api('POST', '/api/onjo/articles', { title: '희망 엠바고 초안', body: '본문입니다.', status: 'draft' });
  assert.equal(r.status, 201, JSON.stringify(r.j));
  const hopeId = r.j.id;
  db.prepare('UPDATE articles SET embargo_at = ? WHERE id = ?').run(futureIso, hopeId);
  r = await api('PATCH', `/api/onjo/articles/${hopeId}`, { status: 'published' });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  r = await api('PATCH', `/api/onjo/articles/${hopeId}`, { status: 'published', embargo_at: '' });
  assert.equal(r.status, 409, JSON.stringify(r.j));
  assert.equal(rowOf(hopeId).status, 'draft');
  r = await api('PATCH', `/api/onjo/articles/${hopeId}`, { embargo_at: '' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(hopeId).embargo_at, null, '희망 엠바고 해제');
  assert.equal(rowOf(hopeId).status, 'draft');
  r = await api('PATCH', `/api/onjo/articles/${hopeId}`, { status: 'published' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(hopeId).status, 'published');

  /* L) PATCH — 엠바고 예약으로 내리기(status=embargo)는 정상 */
  r = await api('POST', '/api/onjo/articles', { title: '다시 예약할 초안', body: '본문입니다.', status: 'draft' });
  assert.equal(r.status, 201, JSON.stringify(r.j));
  const reId = r.j.id;
  r = await api('PATCH', `/api/onjo/articles/${reId}`, { status: 'embargo', embargo_at: futureIso });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(reId).status, 'embargo');
  assert.equal(rowOf(reId).embargo_at, futureIso);

  /* M) PATCH image_alt (R57) — 트림·직선따옴표 정규화 저장 */
  r = await api('POST', '/api/onjo/articles', { title: '대표 사진 기사', body: '본문입니다.', status: 'published', image_alt: '“처음” 대표 사진' });
  assert.equal(r.status, 201, JSON.stringify(r.j));
  const altId = r.j.id;
  assert.equal(rowOf(altId).image_alt, '"처음" 대표 사진', 'POST image_alt 정규화(기존 동작)');

  r = await api('PATCH', `/api/onjo/articles/${altId}`, { image_alt: '  ‘새’ 대표 사진  설명  ' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.ok(r.j.updated.includes('image_alt'), 'PATCH 응답 updated 에 image_alt 포함');
  assert.equal(rowOf(altId).image_alt, "'새' 대표 사진  설명", 'PATCH image_alt 트림·직선따옴표 정규화 저장');

  r = await api('PATCH', `/api/onjo/articles/${altId}`, { image_alt: '“두번째” alt' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(altId).image_alt, '"두번째" alt', 'PATCH image_alt 재갱신');

  r = await api('PATCH', `/api/onjo/articles/${altId}`, { image_alt: '' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(altId).image_alt, '', 'PATCH image_alt 빈 값으로 지우기');

  // 사진이 바뀌면 alt 는 비운다(기존 동작) — 단 이번 요청에 image_alt 가 함께 오면 그 값을 유지한다
  db.prepare("UPDATE articles SET image = '/uploads/old.jpg', image_alt = '\"기존 alt\"' WHERE id = ?").run(altId);
  r = await api('PATCH', `/api/onjo/articles/${altId}`, { remove_image: true });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(altId).image, '');
  assert.equal(rowOf(altId).image_alt, '', '사진 교체(제거) 시 기존 alt 비움');
  db.prepare("UPDATE articles SET image = '/uploads/old2.jpg', image_alt = '\"기존2\"' WHERE id = ?").run(altId);
  r = await api('PATCH', `/api/onjo/articles/${altId}`, { remove_image: true, image_alt: '‘새’ 사진 설명' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(altId).image, '');
  assert.equal(rowOf(altId).image_alt, "'새' 사진 설명", '사진 교체와 함께 온 image_alt 는 유지(정규화)');

  /* N) 신년사 원문 예외 — 본문 굽은따옴표는 보존하고 image_alt·캡션은 직선 통일 */
  r = await api('POST', '/api/onjo/articles', { title: '[신년사] 테스트시장', subtitle: '“새해” 인사', body: '“원문” 그대로 ‘유지’.', body_layout: 'greeting_box', status: 'draft', image_alt: '‘처음’ alt', image_caption: '‘처음’ 캡션' });
  assert.equal(r.status, 201, JSON.stringify(r.j));
  const greetId = r.j.id;
  r = await api('PATCH', `/api/onjo/articles/${greetId}`, { body: '‘바뀐’ 원문 “그대로”.', image_alt: '‘신년사’ 대표 사진', image_caption: '‘신년사’ 캡션' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(rowOf(greetId).body, '‘바뀐’ 원문 “그대로”.', '신년사 본문은 굽은따옴표 원문 보존');
  assert.equal(rowOf(greetId).image_alt, "'신년사' 대표 사진", '신년사라도 image_alt 는 직선 통일');
  assert.equal(rowOf(greetId).image_caption, "'신년사' 캡션", '신년사라도 캡션은 직선 통일');

  /* O) 소스 확인 — 미래 엠바고 가드는 미디어 처리 전에 실행 · 이미지 alt 정규화 경로 */
  const apiSrc = read('src/routes/api.mjs');
  assert.ok(apiSrc.includes("return apiError(res, 409, 'embargo_not_over'"), 'POST/PATCH 미래 엠바고 409 코드');
  assert.ok(apiSrc.includes('// v14.78: 미래 엠바고 안전 가드(R23) — 사진 저장·공개 승격 등 미디어 처리 전에 먼저 검사한다.'), 'PATCH 가드 주석');
  const postGuardIdx = apiSrc.indexOf('// v14.78: 미래 엠바고 안전 가드(R23) — 해제 시각이 아직 오지 않은 엠바고 기사를 published 로 보내면 조기 공개를 막는다(미디어 저장 전).');
  assert.ok(postGuardIdx > 0 && apiSrc.indexOf('const media = extractMediaData(f, files);', postGuardIdx) > postGuardIdx, 'POST 미래 엠바고 가드는 미디어 처리(extractMediaData)보다 먼저 실행된다');
  const patchGuardIdx = apiSrc.indexOf('// v14.78: 미래 엠바고 안전 가드(R23) — 사진 저장·공개 승격 등 미디어 처리 전에 먼저 검사한다.');
  assert.ok(patchGuardIdx > 0 && apiSrc.indexOf('const media = extractMediaData(f, files);', patchGuardIdx) > patchGuardIdx, 'PATCH 미래 엠바고 가드는 미디어 처리(extractMediaData)보다 먼저 실행된다');
  assert.ok(apiSrc.includes("if (hasField(f, ['image_alt'])) {\n    setVal('image_alt', normalizeQuotes(pick(f, ['image_alt'], 250)));\n  }"), 'PATCH image_alt 처리');
  assert.ok(apiSrc.includes("if (updated.includes('image')) { if (!updated.includes('image_alt')) setVal('image_alt','');"), '사진 교체 시 alt 초기화(명시 alt 있으면 유지)');
} finally {
  apiServer.close();
}

console.log('v1478 web api guards OK');
