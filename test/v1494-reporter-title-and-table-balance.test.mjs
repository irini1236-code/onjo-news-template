// v14.94: 기자명 '기자' 자동 통일(formatReporterName) + 기사 관리 표 폭 균형 조정
//   · 공통 헬퍼 formatReporterName — 이름만 있으면 'OOO 기자', 이미 직함·부서로 끝나면 그대로(중복 부착 금지)
//   · 적용: 기사 관리 목록 표 · 대시보드 최근 기사 · 에디터 기자 선택 · 회원관리 · 독자 기사 화면 · 관리자 저장 · 온조 API POST/PATCH · 회원(기자) 저장
//   · DB 기존 기사 일괄 덮어쓰기 없음 · 표 균형: 제목 clamp(340px, 26vw, 400px) + 오른쪽 열 여백 확대
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories, DEFAULT_SETTINGS } from '../src/db.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { formatReporterName, reporterLabel, normalizeReporterName, cleanReporterName } from '../src/util.mjs';
import { articlesPage, dashboardPage, editorPage, usersPage } from '../src/views/admin.mjs';
import { renderArticlePage } from '../src/views/pages.mjs';
import { createArticle, patchArticle } from '../src/routes/api.mjs';
import { articleSave, userSave } from '../src/routes/admin.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const q = new URLSearchParams();

/* ============================================================
 * 1) formatReporterName — 이름만 → 'OOO 기자' · 직함·부서는 중복 부착 금지 · 빈 값 그대로
 * ============================================================ */
assert.equal(formatReporterName('송경화'), '송경화 기자', '이름만 → 기자 자동');
assert.equal(formatReporterName('박우숙'), '박우숙 기자', '이름만 → 기자 자동');
assert.equal(formatReporterName('박우숙 기자'), '박우숙 기자', '이미 기자 → 중복 부착 없음');
assert.equal(formatReporterName('송태은 기자'), '송태은 기자', '이미 기자 → 그대로');
assert.equal(formatReporterName('송경화   기자'), '송경화 기자', '연속 공백 정리');
assert.equal(formatReporterName('  박우숙  '), '박우숙 기자', '앞뒤 공백 정리');
assert.equal(formatReporterName('/ 김부원'), '김부원 기자', '앞 슬래시 제거 후 기자');
assert.equal(formatReporterName(''), '', '빈 값 그대로');
assert.equal(formatReporterName('   '), '', '공백만 → 빈 값');
assert.equal(formatReporterName(null), '', 'null → 빈 값');
assert.equal(formatReporterName(undefined), '', 'undefined → 빈 값');
for (const keep of ['김세종 특파원', '박건호 논설위원', '박건호 칼럼니스트', '굿뉴스365 편집국', '편집장', '김편집 편집장', '홍길동 대표', '홍길동 발행인', '취재팀', '뉴스팀', '박팀장', '이부장', '최국장', '이현우 데스크', '객원기자', '시민기자', '기자단', '뉴스룸', '사진부', '앵커', '통신원', '이서연 필진', '김기고 기고자', '온조데일리 포토팀']) {
  assert.equal(formatReporterName(keep), keep, '직함·부서는 그대로(중복 부착 금지): ' + keep);
}
// 멱등 · 기존 헬퍼(reporterLabel·normalizeReporterName)도 같은 규칙
for (const v of ['송경화', '박우숙 기자', '김세종 특파원', '', null]) {
  const once = formatReporterName(v);
  assert.equal(formatReporterName(once), once, 'formatReporterName 멱등: ' + v);
  assert.equal(reporterLabel(v), once, 'reporterLabel = formatReporterName: ' + v);
  assert.equal(normalizeReporterName(v), once, 'normalizeReporterName = formatReporterName: ' + v);
}
assert.equal(cleanReporterName('/ 김부원'), '김부원', 'cleanReporterName 은 이름만(기자 미부착) 유지');

/* ============================================================
 * 2) 관리자 화면 — 기사 관리 목록 표 · 대시보드 최근 기사 · 에디터 기자 선택 · 회원관리
 * ============================================================ */
const db = new DatabaseSync(':memory:');
initSchema(db);
const st = { ...getAllSettings(db), site_name: '테스트뉴스', plan: '30GB' };
const cats = [{ id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null, count: 10 }];
const adminUser = { id: 2, role: 'admin', username: 'admin', displayName: '고객사 관리자', token: 'csrf-admin' };
const rowBase = { source: 'admin', article_type: 'news', status: 'published', created_at: '2026-12-31T01:00:00.000Z', updated_at: '2026-12-31T02:30:00.000Z', published_at: '2026-12-31T01:00:00.000Z', views: 100, category_name: '사회', image: '' };
const listHtml = articlesPage({
  settings: st, user: adminUser, csrf: adminUser.token,
  rows: [
    { ...rowBase, id: 1, title: '첫 기사', reporter: '송경화' },
    { ...rowBase, id: 2, title: '둘째 기사', reporter: '박우숙 기자' },
    { ...rowBase, id: 3, title: '셋째 기사', reporter: '송태은 기자' },
    { ...rowBase, id: 4, title: '넷째 기사', reporter: '김세종 특파원' },
    { ...rowBase, id: 5, title: '다섯째 기사', reporter: '' },
  ],
  total: 5, page: 1, totalPages: 1, status: '', q: '', categories: cats, query: q,
  counts: { total: 5, published: 5, draft: 0, embargo: 0 },
});
assert.ok(listHtml.includes('<td class="td-art-reporter" title="송경화 기자">송경화 기자</td>'), '목록 표 — 이름만 있던 기자명이 송경화 기자로');
assert.ok(listHtml.includes('<td class="td-art-reporter" title="박우숙 기자">박우숙 기자</td>'), '목록 표 — 이미 기자면 그대로(중복 없음)');
assert.ok(!listHtml.includes('>송경화 기자 기자<') && !listHtml.includes('박우숙 기자 기자'), '중복 부착 없음');
assert.ok(listHtml.includes('title="김세종 특파원">김세종 특파원<'), '특파원은 그대로');
assert.ok(listHtml.includes('<td class="td-art-reporter" title="기자 미지정">-</td>'), '빈 기자명은 - / 기자 미지정');
// 메타(#번호·카테고리·기자명·조회)에도 통일된 기자명
assert.ok(listHtml.includes('· 송경화 기자 · 조회'), '목록 메타에도 송경화 기자');

const stats = { total: 5, visible: 5, published: 5, embargoReleased: 0, draft: 0, embargo: 0, bannersOn: 0, banners: 0, reportsNew: 0 };
const dashHtml = dashboardPage({
  settings: st, user: adminUser, csrf: adminUser.token, stats,
  storage: { totalBytes: 1, uploadsBytes: 1, uploadFiles: 1, dbBytes: 1 },
  recent: [
    { id: 11, title: '최근 하나', category_name: '사회', reporter: '송태은 기자', status: 'published', published_at: '2026-12-31T01:00:00.000Z', created_at: '2026-12-31T01:00:00.000Z', views: 5 },
    { id: 12, title: '최근 둘', category_name: '사회', reporter: '박우숙', status: 'published', published_at: '2026-12-31T01:00:00.000Z', created_at: '2026-12-31T01:00:00.000Z', views: 3 },
  ],
  query: q,
});
assert.ok(dashHtml.includes('사회 · 송태은 기자<') && dashHtml.includes('사회 · 박우숙 기자<'), '대시보드 최근 기사도 기자명 통일');
assert.ok(!dashHtml.includes('박우숙 기자 기자') && !dashHtml.includes('송태은 기자 기자'), '대시보드 중복 부착 없음');

const editor = editorPage({
  settings: st, user: adminUser, csrf: adminUser.token,
  article: { id: 7, title: '수정 기사', subtitle: '', body: '본문', ai_summary: '', tags: '', category_id: 1, reporter: '박우숙 기자', reporter_email: 'park@test.kr', status: 'published', created_at: '', updated_at: '', image: '', image_caption: '', image_credit: '', is_top: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, article_type: 'news', video_url: '', video_orientation: '', views: 0 },
  categories: cats, isNew: false, query: q,
  reporterOptions: ['박우숙'], reporterDirectory: [{ name: '박우숙', email: 'park@test.kr', role: 'reporter', source: 'user' }],
});
assert.ok(editor.includes('<option value="박우숙" data-email="park@test.kr" selected>박우숙 기자 · park@test.kr</option>'), '에디터 기자 선택 — 값은 계정 이름, 표시는 박우숙 기자');
assert.ok(editor.includes('id="reporterName" value="박우숙 기자"'), '기존 기사에 저장된 이름만 있던 값도 화면엔 기자명');

const usersHtml = usersPage({
  settings: st, user: adminUser, csrf: adminUser.token, query: q,
  users: [
    { id: 4, username: 'parkws', displayName: '박우숙', email: 'park@test.kr', role: 'reporter', permissions: '{}' },
    { id: 5, username: 'songkh', displayName: '송경화 기자', email: 'song@test.kr', role: 'reporter', permissions: '{}' },
    { id: 6, username: 'reader1', displayName: '일반독자이름', email: 'r@test.kr', role: 'reader', permissions: '{}' },
  ],
});
assert.ok(usersHtml.includes('>박우숙 기자</td>'), '회원관리 — 기자 역할 이름만 있던 계정도 박우숙 기자로 표시');
assert.ok(usersHtml.includes('>송경화 기자</td>') && !usersHtml.includes('송경화 기자 기자'), '회원관리 — 이미 기자면 그대로');
assert.ok(usersHtml.includes('>일반독자이름</td>'), '일반독자는 이름 그대로(기자 미부착)');
assert.ok(usersHtml.includes('data-reporter-name-hint') && usersHtml.includes('이름만 등록해도'), '회원관리 — 기자명 자동 부착 안내 helper 문구');

/* ============================================================
 * 3) 독자 기사 화면 — 이미 reporterLabel 사용 · 같은 규칙(편집장·대표·발행인 포함)으로 통일
 * ============================================================ */
const settings = { ...DEFAULT_SETTINGS, site_name: '테스트뉴스', site_url: 'https://example.kr', domain: 'example.kr' };
const art = {
  id: 1, title: '테스트 기사', subtitle: '', body: '본문입니다.', ai_summary: '', tags: '', category_id: 1, category_name: '사회', category_slug: 'society',
  parent_category_name: '', parent_category_slug: '', reporter: '박우숙', reporter_email: '', status: 'published', embargo_at: null, published_at: '2026-12-29T06:44:00.000Z', created_at: '2026-12-29T06:44:00.000Z', updated_at: '2026-12-29T06:44:00.000Z',
  image: '', image_caption: '', image_credit: '', image_layout: '', body_layout: '', is_top: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 0, article_type: 'news', video_url: '', video_orientation: '', views: 0, source: 'admin',
};
const render = (reporter) => renderArticlePage({ settings, categories: cats, article: { ...art, reporter }, related: [], rankingList: [], sideSections: [], banners: [], tickerItems: [], lastEdited: '', comments: null, captcha: null, viewerIsAdmin: false, viewerCsrf: '', activeSlug: 'society' });
assert.ok(render('박우숙').includes('<strong>박우숙 기자</strong>'), '독자 기사 — 이름만 → 박우숙 기자');
assert.ok(render('박우숙 기자').includes('<strong>박우숙 기자</strong>') && !render('박우숙 기자').includes('박우숙 기자 기자'), '독자 기사 — 중복 부착 없음');
assert.ok(render('홍길동 편집장').includes('<strong>홍길동 편집장</strong>'), '독자 기사 — 편집장은 그대로');
assert.ok(render('홍길동 대표').includes('<strong>홍길동 대표</strong>'), '독자 기사 — 대표는 그대로');

/* ============================================================
 * 4) 온조 API POST/PATCH — 저장 시 기자명 통일 · author_user_id 이름 대조는 '기자' 부착 여부만 관대
 * ============================================================ */
const hdb = new DatabaseSync(':memory:');
initSchema(hdb);
const hs = getAllSettings(hdb);
hs.site_name = '온조데일리';
hs.api_key = 'fixture-v1494-key';
const now = '2026-12-31T00:00:00.000Z';
const repAccId = Number(hdb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)')
  .run('parkws', hashPassword('pw-test-123'), '박우숙 기자', 'park@test.kr', 'reporter', now).lastInsertRowid);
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
  const r = await fetch(apiBase + p, { method, headers: { 'Content-Type': 'application/json', 'X-API-Key': 'fixture-v1494-key' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, j: await r.json().catch(() => null) };
};
const hrow = (id) => hdb.prepare('SELECT * FROM articles WHERE id = ?').get(id);
try {
  // ① POST — 이름만 → '박우숙 기자' · 이미 기자/특파원/편집국은 그대로
  const c1 = await apiReq('POST', '/api/onjo/articles', { title: 'API 이름만', body: '본문입니다.', reporter: '박우숙' });
  assert.equal(c1.status, 201, JSON.stringify(c1.j));
  assert.equal(hrow(c1.j.id).reporter, '박우숙 기자', 'API POST — 이름만 → 기자 자동');
  assert.equal(c1.j.article.reporter, '박우숙 기자', 'API 응답 article.reporter 도 통일');
  const c2 = await apiReq('POST', '/api/onjo/articles', { title: 'API 이미 기자', body: '본문입니다.', reporter: '송경화 기자' });
  assert.equal(c2.status, 201, JSON.stringify(c2.j));
  assert.equal(hrow(c2.j.id).reporter, '송경화 기자', 'API POST — 이미 기자면 중복 없음');
  const c3 = await apiReq('POST', '/api/onjo/articles', { title: 'API 특파원', body: '본문입니다.', reporter: '김세종 특파원' });
  assert.equal(c3.status, 201, JSON.stringify(c3.j));
  assert.equal(hrow(c3.j.id).reporter, '김세종 특파원', 'API POST — 특파원 그대로');
  const c4 = await apiReq('POST', '/api/onjo/articles', { title: 'API 편집국', body: '본문입니다.', reporter: '굿뉴스365 편집국' });
  assert.equal(c4.status, 201, JSON.stringify(c4.j));
  assert.equal(hrow(c4.j.id).reporter, '굿뉴스365 편집국', 'API POST — 편집국 그대로');
  const c5 = await apiReq('POST', '/api/onjo/articles', { title: 'API 빈 기자명', body: '본문입니다.', reporter: '' });
  assert.equal(c5.status, 201, JSON.stringify(c5.j));
  assert.equal(hrow(c5.j.id).reporter, '', 'API POST — 빈 값은 빈 값 그대로');

  // ② PATCH — 이름만 보내면 'OOO 기자'로 저장
  const p1 = await apiReq('PATCH', `/api/onjo/articles/${c1.j.id}`, { reporter: '박우숙' });
  assert.equal(p1.status, 200, JSON.stringify(p1.j));
  assert.equal(hrow(c1.j.id).reporter, '박우숙 기자', 'API PATCH — 이름만 → 기자 자동');
  const p2 = await apiReq('PATCH', `/api/onjo/articles/${c2.j.id}`, { reporter: '김춘수' });
  assert.equal(p2.status, 200, JSON.stringify(p2.j));
  assert.equal(hrow(c2.j.id).reporter, '김춘수 기자', 'API PATCH — 다른 이름만 → 기자 자동');

  // ③ author_user_id 이름 대조 — 계정 이름('박우숙 기자')과 '기자' 부착 여부만 다른 '박우숙'도 같은 사람으로 허용
  const a1 = await apiReq('POST', '/api/onjo/articles', { title: 'API 대조 이름만', body: '본문입니다.', author_user_id: repAccId, reporter: '박우숙' });
  assert.equal(a1.status, 201, JSON.stringify(a1.j));
  assert.equal(Number(hrow(a1.j.id).author_user_id), repAccId, '이름만 보내도 계정 이름(기자 포함)과 같은 사람으로 기록');
  assert.equal(hrow(a1.j.id).reporter, '박우숙 기자', '저장은 박우숙 기자');
  const a2 = await apiReq('POST', '/api/onjo/articles', { title: 'API 대조 이름+기자', body: '본문입니다.', author_user_id: repAccId, reporter: '박우숙 기자' });
  assert.equal(a2.status, 201, JSON.stringify(a2.j));
  assert.equal(Number(hrow(a2.j.id).author_user_id), repAccId);
  const a3 = await apiReq('POST', '/api/onjo/articles', { title: 'API 대조 다른 사람', body: '본문입니다.', author_user_id: repAccId, reporter: '이서연 기자' });
  assert.equal(a3.status, 400, JSON.stringify(a3.j));
  assert.equal(a3.j.error, 'author_name_mismatch', '다른 사람 이름은 그대로 400');
  const p3 = await apiReq('PATCH', `/api/onjo/articles/${a1.j.id}`, { author_user_id: repAccId, reporter: '박우숙' });
  assert.equal(p3.status, 200, JSON.stringify(p3.j));
  assert.equal(hrow(a1.j.id).reporter, '박우숙 기자');
  assert.equal(Number(hrow(a1.j.id).author_user_id), repAccId);
  const p4 = await apiReq('PATCH', `/api/onjo/articles/${a1.j.id}`, { author_user_id: repAccId, reporter: '다른 사람' });
  assert.equal(p4.status, 400, JSON.stringify(p4.j));
  assert.equal(p4.j.error, 'author_name_mismatch', 'PATCH 다른 이름도 400');

  // ④ author_user_id 만 보내고 reporter 비움 → 계정 이름으로 보조하되 '기자' 통일
  const a4 = await apiReq('POST', '/api/onjo/articles', { title: 'API 계정 이름 보조', body: '본문입니다.', author_user_id: repAccId });
  assert.equal(a4.status, 201, JSON.stringify(a4.j));
  assert.equal(hrow(a4.j.id).reporter, '박우숙 기자', '저장된 계정 이름은 그대로 박우숙 기자');

  const apiSrc = read('src/routes/api.mjs');
  assert.ok(apiSrc.includes('formatReporterName'), 'api.mjs — formatReporterName 사용');
  assert.ok(apiSrc.includes("setVal('reporter', formatReporterName(pick(f, ['reporter', 'author', 'byline'], 40)))"), 'api.mjs PATCH reporter 정규화');
  assert.ok(apiSrc.includes('if (reporterInput && formatReporterName(reporterInput) !== formatReporterName(freshAuthor.name))'), 'api.mjs POST 이름 대조(formatReporterName 기준)');
} finally {
  apiServer.close();
}

/* ============================================================
 * 5) 관리자 저장(POST /admin/articles/save) · 회원(기자) 저장(POST /admin/users/:id/save)
 * ============================================================ */
const adb = new DatabaseSync(':memory:');
initSchema(adb);
const atNow = '2026-12-31T00:00:00.000Z';
adb.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('society','사회',1,NULL,?)").run(atNow);
const adminId = Number(adb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)')
  .run('admin', hashPassword('pw-test-123'), '굿뉴스365 편집국', 'admin@test.kr', 'admin', atNow).lastInsertRowid);
const readerId = Number(adb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)')
  .run('reader1', hashPassword('pw-test-123'), '박우숙', 'park@test.kr', 'reader', atNow).lastInsertRowid);
const namedId = Number(adb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)')
  .run('reporter2', hashPassword('pw-test-123'), '박우숙', 'park2@test.kr', 'reporter', atNow).lastInsertRowid);
const adminToken = createSession(adb, adminId);
const tenant = { slug: 'test', db: adb, uploadsDir: '/tmp', dbPath: ':memory:' };
const adminServer = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  req.headers.origin = req.headers.host ? `http://${req.headers.host}` : '';
  const user = getSessionUser(adb, { headers: req.headers });
  const ctx = { req, res, db: adb, tenant, user, query: u.searchParams, categories: listCategories(adb), now: atNow, settings: getAllSettings(adb) };
  if (req.method === 'POST' && u.pathname === '/admin/articles/save') return articleSave(ctx);
  let m = /^\/admin\/users\/(\d+)\/save$/.exec(u.pathname);
  if (req.method === 'POST' && m) return userSave(ctx, Number(m[1]));
  res.writeHead(404); res.end('nf');
});
await new Promise((r) => adminServer.listen(0, '127.0.0.1', r));
const adminBase = `http://127.0.0.1:${adminServer.address().port}`;
const adminPost = async (path, fields) => {
  const r = await fetch(adminBase + path, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${adminToken}` }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: r.headers.get('location') || '' };
};
const urow = (id) => adb.prepare('SELECT * FROM users WHERE id = ?').get(id);
try {
  // ① 기사 저장 — 이름만 넣어도 'OOO 기자', 직함이 있으면 그대로
  let r = await adminPost('/admin/articles/save', { _csrf: adminToken, id: '', title: '관리자 저장 이름만', body: '본문', status: 'published', reporter: '박우숙' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(adb.prepare("SELECT reporter FROM articles WHERE title='관리자 저장 이름만'").get().reporter, '박우숙 기자', '관리자 저장 — 이름만 → 기자 자동');
  r = await adminPost('/admin/articles/save', { _csrf: adminToken, id: '', title: '관리자 저장 편집장', body: '본문', status: 'published', reporter: '홍길동 편집장' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(adb.prepare("SELECT reporter FROM articles WHERE title='관리자 저장 편집장'").get().reporter, '홍길동 편집장', '관리자 저장 — 편집장 그대로');

  // ② 회원관리 — 일반독자(이름만 '박우숙')를 기자 역할로 저장하면 계정 이름이 '박우숙 기자'로 통일
  r = await adminPost(`/admin/users/${readerId}/save`, { _csrf: adminToken, role: 'reporter' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(urow(readerId).role, 'reporter');
  assert.equal(urow(readerId).display_name, '박우숙 기자', '회원관리 — 기자 역할로 저장 시 이름만 → 박우숙 기자');
  assert.ok((new URL(r.loc, 'http://x').searchParams.get('msg') || '').includes('박우숙 기자'), '저장 안내 문구에도 기자명');
  // 이미 기자·특파원으로 끝나면 중복 부착 없음
  r = await adminPost(`/admin/users/${namedId}/save`, { _csrf: adminToken, role: 'reporter' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(urow(namedId).display_name, '박우숙 기자', '기자 이름 저장 — 박우숙 → 박우숙 기자');
  r = await adminPost(`/admin/users/${namedId}/save`, { _csrf: adminToken, role: 'reporter' });
  assert.equal(urow(namedId).display_name, '박우숙 기자', '다시 저장해도 중복 부착 없음');
  adb.prepare("UPDATE users SET display_name = '김세종 특파원' WHERE id = ?").run(namedId);
  r = await adminPost(`/admin/users/${namedId}/save`, { _csrf: adminToken, role: 'reporter' });
  assert.equal(urow(namedId).display_name, '김세종 특파원', '특파원은 그대로');
  // 관리자 역할은 이름을 바꾸지 않는다
  const otherAdmin = Number(adb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)')
    .run('hqadmin', hashPassword('pw-test-123'), '온조 본사 관리자', 'hq@test.kr', 'hq', atNow).lastInsertRowid);
  r = await adminPost(`/admin/users/${otherAdmin}/save`, { _csrf: adminToken, role: 'admin' });
  assert.equal(urow(otherAdmin).display_name, '온조 본사 관리자', '관리자 역할 저장은 이름 그대로');

  const adminSrc = read('src/routes/admin.mjs');
  assert.ok(adminSrc.includes('formatReporterName'), 'admin.mjs — formatReporterName 사용');
  assert.ok(adminSrc.includes('const nextName = nextRole === \'reporter\' ? formatReporterName(curName) : curName;'), '회원(기자) 저장 — formatReporterName 연결');
  assert.ok(adminSrc.includes('const reporter = formatReporterName(str(f.reporter, 40));'), '기사 저장 — formatReporterName 사용');
  const viewSrc = read('src/views/admin.mjs');
  assert.ok(viewSrc.includes("esc(formatReporterName(a.reporter) || '-')"), '기사관리 표 기자명 칸 formatReporterName');
  assert.ok(viewSrc.includes("esc(formatReporterName(a.reporter) || '기자 미지정')"), '대시보드 최근 기사 formatReporterName');
  assert.ok(viewSrc.includes("esc(formatReporterName(d.name))") || viewSrc.includes('${esc(formatReporterName(d.name))}'), '에디터 기자 선택 표시 formatReporterName');
} finally {
  adminServer.close();
}

/* ============================================================
 * 6) 기사 관리 표 균형 CSS — 제목 clamp(340px, 26vw, 400px) · 오른쪽 열 여백 확대 · 기존 규칙 보존
 * ============================================================ */
const css = read('src/public/admin.css');
assert.ok(css.includes('@media (min-width: 1361px) {\n  .articles-table { width: calc(clamp(340px, 26vw, 400px) + 664px); max-width: 100%; }\n  .articles-table th.th-article { width: clamp(340px, 26vw, 400px); }'), 'v14.94 데스크톱(≥1361) 제목 열 clamp(340px, 26vw, 400px) · 표 폭');
assert.ok(css.includes('@media (min-width: 1240px) and (max-width: 1360px) {\n  .articles-table { width: calc(clamp(340px, 26vw, 400px) + 634px); max-width: 100%; }\n  .articles-table th.th-article { width: clamp(340px, 26vw, 400px); }'), 'v14.94 1240~1360 제목 열 clamp(340px, 26vw, 400px) · 표 폭');
assert.ok(css.includes('.articles-table th.th-reporter, .articles-table td.td-art-reporter { width: 94px; padding-left: 10px; padding-right: 10px; }'), '기자명 칸 94px — OOO 기자 잘림 방지');
assert.ok(css.includes('.articles-table th.th-status, .articles-table td.td-art-status { width: 88px; padding-left: 10px; padding-right: 10px; }'), '출력 여부 칸 여백 확대');
assert.ok(css.includes('.articles-table th.th-created, .articles-table th.th-updated, .articles-table th.th-published { width: 54px; padding-left: 5px; padding-right: 5px; }'), '시간 3열 54px 여백');
assert.ok(css.includes('.articles-table th.th-views, .articles-table td.td-art-views { width: 58px; padding-left: 8px; padding-right: 14px; }'), '조회 칸 우측 여백 14px');
assert.ok(css.includes('.articles-table th.th-manage, .articles-table td.td-manage { width: 172px; padding-left: 12px; padding-right: 4px; }'), '관리 칸 172px · 좌측 여백 12px');
assert.ok(css.includes('.articles-table td.td-manage .td-actions { gap: 6px; }'), '관리 버튼 gap 6px');
assert.ok(css.includes('@media (min-width: 1101px) and (max-width: 1239px)') && css.includes('.articles-table th.th-reporter, .articles-table td.td-art-reporter { width: 84px; padding-left: 8px; padding-right: 8px; }'), '좁은 데스크톱(1101~1239) 기자명 84px');
// 이전 버전 규칙 보존(다른 시험의 문자열 단언 유지) · 카드형(≤1100)은 그대로
assert.ok(css.includes('.articles-table { width: calc(clamp(420px, 30vw, 480px) + 600px); max-width: 100%; }'), 'v14.91 규칙 보존');
assert.ok(css.includes('@media (max-width: 1100px)') && css.includes('.articles-table td.td-article { display: contents; }'), '카드형(≤1100) 규칙 그대로');

console.log('PASS v1494 — 기자명 통일(formatReporterName) · 표 균형 CSS');
