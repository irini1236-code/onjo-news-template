// v14.34: 기사 관리 일괄 작업(삭제·섹션 이동·상태 전환) + 필터 보강(등록일 기간·기사 유형·카테고리)
//         + 로그인 세션 시 독자 화면 상단 ‘관리자’·‘기사수정’·‘로그아웃’ 단추 + 수정 화면 상단 ‘기사 저장’ 단추
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import { adminArticleList } from '../src/store.mjs';
import { articlesPage, editorPage } from '../src/views/admin.mjs';
import { renderDocument, authNavHtml } from '../src/views/layout.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { articlesBulk, articlesGet, logoutPost } from '../src/routes/admin.mjs';
import * as reader from '../src/routes/reader.mjs';

const db = new DatabaseSync(':memory:');
initSchema(db);
const now = '2026-12-30T03:00:00.000Z';
const settings = { ...getAllSettings(db), site_name: '테스트뉴스' };

// 카테고리 2개(사회=1, 정치=2)
db.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('society','사회',1,NULL,?)").run(now);
db.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('politics','정치',2,NULL,?)").run(now);
const categories = listCategories(db);
assert.equal(categories.length, 2);

// 기사 4건: 등록일(KST 하루 경계) · 유형 · 카테고리 조합 확인용
const ins = db.prepare(`INSERT INTO articles (title, body, status, article_type, category_id, created_at, updated_at, published_at, embargo_at, views, source)
  VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
const idNight28 = Number(ins.run('밤늦은 28일 기사', '본문', 'published', 'news', 1, '2026-12-28T14:59:59.000Z', '2026-12-28T14:59:59.000Z', '2026-12-28T14:59:59.000Z', null, 3, 'admin').lastInsertRowid); // KST 12-28 23:59:59
const idStart29 = Number(ins.run('29일 자정 기사', '본문', 'published', 'photo', 2, '2026-12-28T15:00:00.000Z', '2026-12-28T15:00:00.000Z', '2026-12-28T15:00:00.000Z', null, 9, 'admin').lastInsertRowid); // KST 12-29 00:00:00
const idEnd29 = Number(ins.run('29일 밤 기사', '본문', 'draft', 'video', 1, '2026-12-29T14:59:59.000Z', '2026-12-29T14:59:59.000Z', null, null, 5, 'admin').lastInsertRowid); // KST 12-29 23:59:59
const idStart30 = Number(ins.run('30일 자정 기사', '본문', 'embargo', 'news', 2, '2026-12-29T15:00:00.000Z', '2026-12-29T15:00:00.000Z', '2027-01-05T00:00:00.000Z', '2027-01-05T00:00:00.000Z', 1, 'admin').lastInsertRowid); // KST 12-30 00:00:00

// 1) 스토어 필터 — 등록일 기간(시작일 0시 KST 이상 ~ 종료일 다음 날 0시 KST 미만)
const from = '2026-12-29T00:00:00+09:00';
const toEx = '2026-12-30T00:00:00+09:00';
const inRange = adminArticleList(db, { createdFrom: new Date(from).toISOString(), createdTo: new Date(toEx).toISOString() });
assert.deepEqual(inRange.rows.map((r) => r.id), [idEnd29, idStart29]);
// 기사 유형 필터
assert.deepEqual(adminArticleList(db, { articleType: 'photo' }).rows.map((r) => r.id), [idStart29]);
assert.deepEqual(adminArticleList(db, { articleType: 'video' }).rows.map((r) => r.id), [idEnd29]);
assert.deepEqual(adminArticleList(db, { articleType: 'news' }).rows.map((r) => r.id), [idStart30, idNight28]);
// 카테고리 필터 + 유형 + 기간 조합
const combo = adminArticleList(db, { categoryId: 1, articleType: 'video', createdFrom: new Date(from).toISOString(), createdTo: new Date(toEx).toISOString(), q: '29일' });
assert.deepEqual(combo.rows.map((r) => r.id), [idEnd29]);
// 조합 불일치 → 0건
assert.equal(adminArticleList(db, { categoryId: 2, articleType: 'video' }).total, 0);

// 2) articlesPage — 체크박스·전체선택·일괄 작업 바·필터 UI
const q = new URLSearchParams('type=photo&cat=2&from=2026-12-29&to=2026-12-29&q=자정');
const adminUser = { id: 1, role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-token-1' };
const html = articlesPage({
  settings, user: adminUser, csrf: adminUser.token,
  rows: [{ id: 101, title: '포토 기사', reporter: '김기자', source: 'admin', article_type: 'photo', status: 'published', created_at: '2026-12-29T00:00:00.000Z', views: 12, category_name: '정치', image: '' }],
  total: 1, page: 1, totalPages: 1, status: '', q: '자정', categories, query: q,
  counts: { total: 4, published: 2, draft: 1, embargo: 1 },
  type: 'photo', catId: 2, fromDate: '2026-12-29', toDate: '2026-12-29',
});
assert.ok(html.includes('id="checkAll"') && html.includes('전체선택'), 'header select-all checkbox');
assert.ok(html.includes('class="art-check" value="101"'), 'row checkbox');
assert.ok(html.includes('id="bulkForm"') && html.includes('action="/admin/articles/bulk"'), 'bulk form');
assert.ok(html.includes('name="action" value="delete"') && html.includes('선택 기사 일괄 삭제'), 'bulk delete');
assert.ok(/name="action" value="delete"[^>]*data-confirm="[^"]*선택한 기사/.test(html), 'bulk delete confirmation');
assert.ok(html.includes('name="action" value="move"') && html.includes('카테고리 이동') && html.includes('name="category_id"'), 'bulk move + category select');
assert.ok(html.includes('name="action" value="status:published"') && html.includes('name="action" value="status:draft"'), 'bulk status buttons');
assert.ok(html.includes('id="bulkForm" class="bulk-form is-idle"') && !/class="bulk-form[^"]*"[^>]*\shidden/.test(html), 'v14.88: 일괄 작업 바는 체크 전에도 항상 보인다(is-idle)');
// 필터 UI — 등록일 기간 · 카테고리 · 기사 유형 빠른 필터(전체/일반/포토/동영상)
assert.ok(html.includes('name="from"') && html.includes('name="to"') && html.includes('type="date"'), 'date range inputs');
assert.ok(html.includes('<option value="2" selected>정치</option>'), 'category filter selected');
assert.ok(html.includes('adm-type-filter') && html.includes('기사 유형 빠른 필터'));
for (const label of ['전체', '일반', '포토', '동영상']) assert.ok(html.includes(`>${label}</a>`), `type chip ${label}`);
// 유형 칩 링크는 다른 필터(카테고리·기간·검색어)를 유지한 채 type 만 바꾼다
assert.ok(html.includes('href="/admin/articles?type=news&amp;cat=2&amp;from=2026-12-29&amp;to=2026-12-29&amp;q=') || html.includes('href="/admin/articles?type=news&cat=2&from=2026-12-29&to=2026-12-29&q='), 'type chip keeps filters');
assert.ok(html.includes('href="/admin/articles?type=photo&amp;cat=2&quot;') || html.includes('type=photo&cat=2'), 'active type chip link');

// 3) 기사 수정/새 작성 화면 상단 ‘기사 저장’ 단추 (form="editorForm" 으로 본문 양식 제출, 하단 저장 유지)
const ed = editorPage({
  settings, user: adminUser, csrf: adminUser.token,
  article: { id: 101, title: '기존', subtitle: '', body: '본문', ai_summary: '', tags: '', category_id: 1, reporter: '', reporter_email: '', status: 'published', published_at: '2026-12-29T00:00:00.000Z', created_at: '2026-12-29T00:00:00.000Z', updated_at: '2026-12-29T00:00:00.000Z', image: '', image_caption: '', image_credit: '', is_top: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, article_type: 'news', video_url: '', video_orientation: '', views: 0 },
  categories, isNew: false, query: new URLSearchParams(), reporterOptions: [],
});
const topIdx = ed.indexOf('adm-top-save');
const formIdx = ed.indexOf('id="editorForm"');
assert.ok(topIdx > 0 && topIdx < formIdx, 'top save button is above the form');
assert.ok(ed.includes('form="editorForm"') && ed.includes('>기사 저장</button>'), 'top save submits editorForm');
assert.ok(ed.includes('btn-adm-lg">수정 저장</button>'), 'bottom sticky save kept');
// 상단 우측(사이트 보기 옆)에 배치
assert.ok(ed.indexOf('사이트 보기 ↗') < topIdx && topIdx < ed.indexOf('adm-logout-form'), 'top save next to 사이트 보기');

// 4) 독자 화면 상단 바 — 비로그인은 ‘로그인’만, 로그인 세션이면 ‘관리자’(+기사 페이지 ‘기사수정’)·‘로그아웃’
for (const siteType of ['classic', 'magazine', 'briefing', 'feed']) {
  const st = { ...settings, site_type: siteType };
  const anon = renderDocument({ settings: st, categories, head: '', body: '<main></main>' });
  assert.ok(anon.includes('/admin/login') && anon.includes('>로그인<'), `${siteType} anon 로그인`);
  assert.ok(!anon.includes('rd-admin-btn') && !anon.includes('>관리자<') && !anon.includes('기사수정'), `${siteType} anon no admin`);
  const viewer = { token: 'sess-tok', role: 'admin' };
  const authed = renderDocument({ settings: st, categories, head: '', body: '<main></main>', viewer, articleId: 0 });
  assert.ok(authed.includes('rd-admin-btn') && authed.includes('href="/admin"') && authed.includes('>관리자<'), `${siteType} admin button`);
  assert.ok(authed.includes('>로그아웃<') && authed.includes('action="/admin/logout"') && authed.includes('name="_csrf" value="sess-tok"'), `${siteType} logout with csrf`);
  assert.ok(!authed.includes('href="/admin/login"'), `${siteType} no login link when logged in`);
  assert.ok(!authed.includes('기사수정'), `${siteType} no 기사수정 outside article page`);
  const artPage = renderDocument({ settings: st, categories, head: '', body: '<main></main>', viewer, articleId: 101 });
  assert.ok(artPage.includes('rd-edit-btn') && artPage.includes('href="/admin/articles/101/edit"') && artPage.includes('>기사수정<'), `${siteType} 기사수정 next to 관리자`);
  assert.ok(artPage.indexOf('rd-admin-btn') < artPage.indexOf('rd-edit-btn'), `${siteType} 기사수정 right after 관리자`);
}
// 비로그인 authNavHtml 은 기존 로그인 링크 그대로
assert.equal(authNavHtml(null, 0, 'topbar'), '<a href="/admin/login">로그인</a>');
assert.equal(authNavHtml(null, 0, 'feed'), '<a class="feed-util-link feed-login" href="/admin/login">로그인</a>');

// 5) 로그인 세션(실제 쿠키)으로 독자 화면 렌더 — 홈·기사 상세에 ‘관리자’/‘기사수정’ 노출, 로그아웃 후 사라짐
db.prepare("INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)")
  .run('admin', hashPassword('pw-test-123'), '관리자', 'admin', now);
const userId = db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
const sessionToken = createSession(db, userId);
const tenant = { slug: 'test', db, uploadsDir: path.join(os.tmpdir(), 'onjo-bulk-test-uploads'), dbPath: ':memory:' };
function mockRes() {
  const r = { status: 0, headers: {}, body: '', writableEnded: false,
    writeHead(s, h) { r.status = s; Object.assign(r.headers, h || {}); },
    setHeader(k, v) { r.headers[k] = v; },
    end(b) { r.body = Buffer.isBuffer(b) ? b.toString('utf8') : String(b ?? ''); r.writableEnded = true; } };
  return r;
}
function readerCtx(cookie) {
  return { ...reader.baseCtx(tenant), req: { headers: cookie ? { cookie: `ns_sid=${cookie}` } : {} } };
}
// 비로그인 기사 상세
let resAnon = mockRes();
reader.article({ ...readerCtx(null), now }, resAnon, idStart29);
assert.equal(resAnon.status, 200);
assert.ok(resAnon.body.includes('>로그인<') && !resAnon.body.includes('rd-admin-btn') && !resAnon.body.includes('기사수정'), 'anon article page has no admin buttons');
// 로그인 기사 상세 — 관리자 + 바로 옆 기사수정(그 기사 편집 주소)
let resAuthed = mockRes();
reader.article({ ...readerCtx(sessionToken), now }, resAuthed, idStart29);
assert.equal(resAuthed.status, 200);
assert.ok(resAuthed.body.includes('rd-admin-btn') && resAuthed.body.includes('href="/admin"'), 'authed article page has 관리자');
assert.ok(resAuthed.body.includes(`href="/admin/articles/${idStart29}/edit"`) && resAuthed.body.includes('>기사수정<'), 'authed article page has 기사수정 for this article');
assert.ok(!resAuthed.body.includes('href="/admin/login"'), 'authed article page has no 로그인 link');
assert.ok(resAuthed.body.includes('>로그아웃<') && resAuthed.body.includes('action="/admin/logout"'), 'authed article page has 로그아웃');
// 로그인 홈 — 관리자·로그아웃은 있고 기사수정은 없다
let resHome = mockRes();
reader.home({ ...readerCtx(sessionToken), now }, resHome);
assert.equal(resHome.status, 200);
assert.ok(resHome.body.includes('rd-admin-btn') && resHome.body.includes('>로그아웃<'), 'authed home has 관리자·로그아웃');
assert.ok(!resHome.body.includes('기사수정'), 'home has no 기사수정');

// 6) 일괄 작업 라우트 — HTTP 통합(CSRF·Origin·삭제·이동·상태 전환)
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const origin = req.headers.host ? `http://${req.headers.host}` : '';
  req.headers.origin = req.headers['x-test-origin'] || origin;
  const user = req.headers['x-test-noauth'] ? null : getSessionUser(db, { headers: req.headers });
  const ctx = { req, res, db, tenant, user, query: u.searchParams, categories: listCategories(db), now, settings: getAllSettings(db) };
  if (req.method === 'GET' && u.pathname === '/admin/articles') return articlesGet(ctx);
  if (req.method === 'POST' && u.pathname === '/admin/articles/bulk') return articlesBulk(ctx);
  if (req.method === 'POST' && u.pathname === '/admin/logout') return logoutPost(ctx);
  res.writeHead(404); res.end('nf');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = async (fields, headers = {}) => {
  const r = await fetch(base + '/admin/articles/bulk', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${sessionToken}`, ...headers }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: r.headers.get('location') || '', body: await r.text() };
};
const cnt = (id) => db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
const locText = (l) => decodeURIComponent(String(l).replace(/\+/g, ' '));
try {
  // (a) CSRF 불일치 → 거부, DB 변화 없음
  let r = await post({ _csrf: 'wrong-token', ids: String(idNight28), action: 'status:draft' });
  assert.equal(r.status, 302);
  assert.ok(r.loc.includes('err=1') && locText(r.loc).includes('보안 토큰'), 'csrf reject: ' + r.loc);
  assert.equal(cnt(idNight28).status, 'published');
  // (b) 비로그인(user 없음) → 거부
  r = await post({ _csrf: sessionToken, ids: String(idNight28), action: 'status:draft' }, { 'x-test-noauth': '1' });
  assert.ok(r.loc.includes('err=1'), 'no auth reject');
  assert.equal(cnt(idNight28).status, 'published');
  // (c) 다른 Origin → 403 Forbidden
  r = await post({ _csrf: sessionToken, ids: String(idNight28), action: 'status:draft' }, { 'x-test-origin': 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.equal(cnt(idNight28).status, 'published');
  // (d) 선택 없음 → 오류 안내
  r = await post({ _csrf: sessionToken, ids: '', action: 'delete' });
  assert.ok(r.loc.includes('err=1') && locText(r.loc).includes('선택'), 'empty ids: ' + r.loc);
  // (e) 상태 일괄 전환 → 등록대기(draft), 엠바고 해제 시각 제거
  r = await post({ _csrf: sessionToken, ids: `${idStart29},${idStart30}`, action: 'status:draft', back: '/admin/articles?type=photo' });
  assert.ok(locText(r.loc).includes('2건을 출력대기로 전환했습니다'), r.loc);
  assert.ok(r.loc.startsWith('/admin/articles?type=photo&msg=') || r.loc.startsWith('/admin/articles?type=photo&'), 'back path kept: ' + r.loc);
  assert.equal(cnt(idStart29).status, 'draft');
  assert.equal(cnt(idStart30).status, 'draft');
  assert.equal(cnt(idStart30).embargo_at, null);
  // (f) 상태 일괄 전환 → 즉시출력(published): published_at 채움
  r = await post({ _csrf: sessionToken, ids: `${idStart29},${idStart30}`, action: 'status:published' });
  assert.ok(locText(r.loc).includes('2건을 출력했습니다'), r.loc);
  assert.equal(cnt(idStart29).status, 'published');
  assert.equal(cnt(idStart30).status, 'published');
  assert.ok(cnt(idStart30).published_at && cnt(idStart30).published_at !== '2027-01-05T00:00:00.000Z', 'published_at refreshed from embargo');
  // (g) 섹션(카테고리) 일괄 이동 → 정치(2)
  r = await post({ _csrf: sessionToken, ids: `${idNight28},${idEnd29}`, action: 'move', category_id: '2' });
  assert.ok(locText(r.loc).includes('정치'), r.loc);
  assert.equal(cnt(idNight28).category_id, 2);
  assert.equal(cnt(idEnd29).category_id, 2);
  // (g2) 없는 카테고리 → 거부, 변화 없음
  r = await post({ _csrf: sessionToken, ids: String(idNight28), action: 'move', category_id: '9999' });
  assert.ok(r.loc.includes('err=1'), 'invalid category rejected');
  assert.equal(cnt(idNight28).category_id, 2);
  // (h) 일괄 삭제 → 선택한 2건만 삭제, 나머지 유지
  r = await post({ _csrf: sessionToken, ids: `${idNight28},${idEnd29}`, action: 'delete' });
  assert.ok(locText(r.loc).includes('2건을 삭제'), r.loc);
  assert.equal(cnt(idNight28), undefined);
  assert.equal(cnt(idEnd29), undefined);
  assert.ok(cnt(idStart29) && cnt(idStart30), 'unselected kept');
  // (i) 목록 GET — 유형·기간·카테고리 필터 조합이 서버에서 동작
  let g = await fetch(base + '/admin/articles?type=photo&cat=2&from=2026-12-29&to=2026-12-29', { redirect: 'manual', headers: { cookie: `ns_sid=${sessionToken}` } });
  let body = await g.text();
  assert.equal(g.status, 200);
  assert.ok(body.includes('29일 자정 기사') && !body.includes('30일 자정 기사'), 'type/date/cat filter applied');
  assert.ok(body.includes('type=photo') && body.includes('cat=2') && body.includes('from=2026-12-29'), 'filter values preserved in form');

  // 7) 로그아웃 — 독자 화면·관리자 화면 어느 쪽이든 같은 세션 파기 + 쿠키 완전 삭제
  // (1) 독자 화면 로그아웃: back=/ → 홈으로 복귀, 세션 삭제, 쿠키 Max-Age=0 + 1970 만료
  let lg = await fetch(base + '/admin/logout', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, cookie: `ns_sid=${sessionToken}` }, body: 'back=%2F' });
  assert.equal(lg.status, 302);
  assert.equal(lg.headers.get('location'), '/');
  const setCookie = lg.headers.get('set-cookie') || '';
  assert.ok(/ns_sid=;/.test(setCookie) && /Max-Age=0/i.test(setCookie) && /Expires=Thu, 01 Jan 1970/i.test(setCookie), 'cookie cleared: ' + setCookie);
  assert.equal(getSessionUser(db, { headers: { cookie: `ns_sid=${sessionToken}` } }), null, 'session destroyed on server');
  // (2) 로그아웃 직후 독자 화면 → ‘관리자’ 단추 없음, /admin 접근은 로그인 이동(reader cookie 기준)
  let afterRes = mockRes();
  reader.article({ ...readerCtx(sessionToken), now }, afterRes, idStart29);
  assert.ok(afterRes.body.includes('>로그인<') && !afterRes.body.includes('rd-admin-btn'), 'logged-out reader shows 로그인 only');
  // (3) 관리자 화면 로그아웃(새 세션): back 없음 → /admin/login 이동, 같은 세션 파기
  const tok2 = createSession(db, userId);
  let lg2 = await fetch(base + '/admin/logout', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, cookie: `ns_sid=${tok2}` }, body: '_csrf=' + tok2 });
  assert.equal(lg2.status, 302);
  assert.equal(lg2.headers.get('location'), '/admin/login');
  assert.equal(getSessionUser(db, { headers: { cookie: `ns_sid=${tok2}` } }), null, 'admin logout destroys the same session');
  // (4) /admin/logout 는 back 으로 /admin 경로를 돌려보내지 않는다(로그인 페이지로)
  const tok3 = createSession(db, userId);
  let lg3 = await fetch(base + '/admin/logout', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, cookie: `ns_sid=${tok3}` }, body: 'back=%2Fadmin%2Fsettings' });
  assert.equal(lg3.headers.get('location'), '/admin/login');
  assert.equal(getSessionUser(db, { headers: { cookie: `ns_sid=${tok3}` } }), null);
  console.log('PASS admin bulk delete/move/status (CSRF·auth·origin), date/type/category filters, reader 관리자·기사수정·로그아웃, top 기사 저장, shared logout');
} finally {
  server.close();
  db.close();
}

// 8) 정적 연결 — 서버 라우트·권한 정규식·스크립트·스타일에 새 기능이 들어 있다
const root = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const serverSrc = read('server.mjs');
assert.ok(serverSrc.includes("'/admin/articles/bulk'") && serverSrc.includes('admin.articlesBulk'), 'bulk route wired');
assert.ok(serverSrc.includes('articles(?:\\/(?:new|save|bulk|\\d+\\/(?:edit|delete|preview)))?'), 'admin role guard allows bulk');
const aj = read('src/public/admin.js');
assert.ok(aj.includes('bulkForm') && aj.includes('checkAll') && aj.includes("replace('{n}'"), 'bulk script');
const ac = read('src/public/admin.css');
assert.ok(ac.includes('.bulk-form') && ac.includes('.adm-type-chip') && ac.includes('.adm-filters') && ac.includes('.adm-top-save'), 'bulk css');
const sc = read('src/public/style.css');
assert.ok(sc.includes('.rd-admin-btn') && sc.includes('.rd-edit-btn') && sc.includes('.rd-logout-btn'), 'reader auth css');
assert.ok(read('src/views/layout.mjs').includes('authNavHtml'), 'reader header auth helper');
