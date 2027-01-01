// v14.89: ① 기사 저장 후 결과 화면으로 바로 이동 + ② 신규 기사 초기 조회수(initial_views)
//  ① POST /admin/articles/save —
//     · 저장 결과가 published  → 302 /article/:id (독자 기사 화면에서 바로 확인)
//     · 저장 결과가 draft·미래 embargo → 302 /admin/articles/:id/preview (독자 화면 그대로 미리보기 + 상단 바)
//     · 검증 오류(제목·본문 없음 등)는 기존처럼 편집 화면에 그대로 머문다(err=1).
//  ② settings.initial_views — 신규 기사 INSERT 때 views 시작값(기본 0 · 0 이상 정수).
//     · 관리자 기사 작성(POST /admin/articles/save, 새 글)과 온조 API(POST /api/onjo/articles, 요청에 views 가 없을 때)에 적용
//     · 이미 올라간 기사의 조회수는 바뀌지 않는다 · 독자 화면에는 조회수를 표시하지 않는다(관리자 화면 전용).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, DEFAULT_SETTINGS, listCategories, initialViews, setSetting } from '../src/db.mjs';
import { articleSave } from '../src/routes/admin.mjs';
import { settingsPost } from '../src/routes/admin.mjs';
import { createArticle } from '../src/routes/api.mjs';
import { settingsPage } from '../src/views/admin.mjs';
import { renderArticlePage } from '../src/views/pages.mjs';
import { hashPassword, createSession } from '../src/auth.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const adminSrc = read('src/routes/admin.mjs');
const apiSrc = read('src/routes/api.mjs');
const dbSrc = read('src/db.mjs');
const adminViews = read('src/views/admin.mjs');

/* ---------------------------------- 소스 가드 ---------------------------------- */
assert.ok(dbSrc.includes("initial_views: '0'"), '설정 기본값 initial_views = 0');
assert.ok(dbSrc.includes('export function initialViews(settings)'), 'initialViews 헬퍼');
assert.ok(adminSrc.includes("const landedPath = status === 'published' ? `/article/${articleId}` : `/admin/articles/${articleId}/preview`;") && adminSrc.includes('return redirect(res, landedPath);'), '저장 후 결과 화면으로 302');
assert.ok(!adminSrc.includes("return back(res, existing ? `/admin/articles/${articleId}/edit` : '/admin/articles', msg);"), '옛 편집 화면 복귀 제거');
assert.ok(adminSrc.includes('initial_views: (() => {') && adminSrc.includes("if (raw !== '' && /^\\d+$/.test(raw)) return String(Math.min(100000000, parseInt(raw, 10)));"), '설정 저장: initial_views 0 이상 정수만');
assert.ok(adminSrc.includes('initialViews(ctx.settings || getAllSettings(db))'), '관리자 새 기사 INSERT 에 initial_views 적용');
assert.ok(apiSrc.includes('const viewsPick = pick(f, [\'views\', \'view_count\', \'viewCount\'], 20);') && apiSrc.includes('initialViews(ctx.settings || getAllSettings(ctx.db))'), 'API 새 기사 INSERT: 명시 views 없으면 initial_views');
assert.ok(apiSrc.includes(", viewsStart);"), 'API INSERT 에 viewsStart 바인딩');
assert.ok(adminViews.includes('id="initial-views-setting"') && adminViews.includes('<input type="number" name="initial_views" min="0" max="100000000" step="1" value="${esc(s.initial_views ?? \'0\')}"'), '설정 화면: 신규 기사 초기 조회수 입력칸');
assert.ok(adminViews.includes('신규 기사 초기 조회수'), '설정 화면 라벨');

/* ---------------------------------- 설정 기본값·헬퍼 ---------------------------------- */
assert.equal(DEFAULT_SETTINGS.initial_views, '0', '템플릿 기본값 0');
assert.equal(initialViews({}), 0, '설정 없음 → 0');
assert.equal(initialViews({ initial_views: '1000' }), 1000, '1000');
assert.equal(initialViews({ initial_views: '0' }), 0, '0');
assert.equal(initialViews({ initial_views: '-5' }), 0, '음수 → 0');
assert.equal(initialViews({ initial_views: 'abc' }), 0, '숫자 아님 → 0');
assert.equal(initialViews({ initial_views: '12.5' }), 12, '정수만');

/* ---------------------------------- HTTP 준비 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const t0 = '2026-12-30T03:00:00.000Z';
const catId = Number(db.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('society','사회',1,NULL,?)").run(t0).lastInsertRowid);
const insU = db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, permissions, created_at) VALUES (?,?,?,?,?,?,?)');
const uidAdmin = Number(insU.run('admin', hashPassword('pw-test-123'), '관리자', 'admin@test.kr', 'admin', '{}', t0).lastInsertRowid);
const uidRep = Number(insU.run('rep1', hashPassword('pw-test-123'), '송경화', 'rep1@test.kr', 'reporter', '{}', t0).lastInsertRowid);
const uidRepPub = Number(insU.run('rep2', hashPassword('pw-test-123'), '송태은', 'rep2@test.kr', 'reporter', '{"edit_published":true}', t0).lastInsertRowid);
const tokAdmin = createSession(db, uidAdmin);
const tokRep = createSession(db, uidRep);
const tokRepPub = createSession(db, uidRepPub);
setSetting(db, 'site_name', '테스트뉴스');
setSetting(db, 'api_key', 'fixture-initial-views-key');
const tenant = { slug: 'test', db, uploadsDir: path.join(os.tmpdir(), 'onjo-v1489-uploads'), dbPath: ':memory:' };
const NOW = '2027-01-01T01:00:00.000Z';

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  req.headers.origin = req.headers.origin || (req.headers.host ? `http://${req.headers.host}` : '');
  const user = createSessionUser(req);
  const settings = { ...getAllSettings(db), site_name: getAllSettings(db).site_name || '테스트뉴스' };
  const ctx = { req, res, db, tenant, user, query: u.searchParams, categories: listCategories(db), now: NOW, settings, method: req.method };
  try {
    if (req.method === 'POST' && u.pathname === '/admin/articles/save') return await articleSave(ctx);
    if (req.method === 'POST' && u.pathname === '/admin/settings') return await settingsPost(ctx);
    if (req.method === 'POST' && u.pathname === '/api/onjo/articles') return await createArticle(ctx, res);
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
function createSessionUser(req) {
  const cookie = String(req.headers.cookie || '');
  const m = /ns_sid=([^;]+)/.exec(cookie);
  if (!m) return null;
  const tok = decodeURIComponent(m[1]);
  for (const [uid, t] of [[uidAdmin, tokAdmin], [uidRep, tokRep], [uidRepPub, tokRepPub]]) {
    if (t === tok) return db.prepare('SELECT id, username, display_name AS displayName, email, role, permissions, ? AS token FROM users WHERE id = ?').get(t, uid);
  }
  return null;
}
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const postForm = async (p, fields, tok = tokAdmin) => {
  const r = await fetch(base + p, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${tok}` }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: decodeURIComponent((r.headers.get('location') || '').replace(/\+/g, ' ')) };
};
const apiPost = async (body, key = 'fixture-initial-views-key') => {
  const r = await fetch(base + '/api/onjo/articles', { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { 'X-API-Key': key } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, j: await r.json().catch(() => null) };
};
const rowDb = (id) => db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
const idOf = (loc) => { const m = /\/(?:article|admin\/articles)\/(\d+)/.exec(loc); return m ? Number(m[1]) : 0; };

try {
  /* ============ ① 저장 후 결과 화면으로 302 ============ */
  // 새 글 · 즉시 출력 → /article/:id
  let r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: '', title: '새로 쓴 출력 기사', body: '본문입니다.', status: 'published', category_primary: String(catId) });
  assert.equal(r.status, 302, r.loc);
  assert.match(r.loc, /^\/article\/\d+$/, '새 글 published → /article/:id: ' + r.loc);
  const idNewPub = idOf(r.loc);
  assert.equal(rowDb(idNewPub).status, 'published');
  assert.equal(rowDb(idNewPub).views, 0, '기본 initial_views 0');

  // 새 글 · 출력대기 → /admin/articles/:id/preview
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: '', title: '새로 쓴 출력대기 기사', body: '본문입니다.', status: 'draft', category_primary: String(catId) });
  assert.equal(r.status, 302);
  assert.match(r.loc, /^\/admin\/articles\/\d+\/preview$/, '새 글 draft → 미리보기: ' + r.loc);
  const idNewDraft = idOf(r.loc);
  assert.equal(rowDb(idNewDraft).status, 'draft');

  // 새 글 · 미래 엠바고 → /admin/articles/:id/preview
  const futureEmb = '2099-01-01T00:00'; // KST datetime-local
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: '', title: '새로 쓴 엠바고 기사', body: '본문입니다.', status: 'embargo', embargo_at: futureEmb, category_primary: String(catId) });
  assert.equal(r.status, 302);
  assert.match(r.loc, /^\/admin\/articles\/\d+\/preview$/, '새 글 미래 엠바고 → 미리보기: ' + r.loc);
  const idNewEmb = idOf(r.loc);
  assert.equal(rowDb(idNewEmb).status, 'embargo');

  // 기존 출력 기사 수정저장 → /article/:id
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: String(idNewPub), title: '새로 쓴 출력 기사 (수정)', body: '본문 수정.', status: 'published', category_primary: String(catId) });
  assert.equal(r.status, 302);
  assert.equal(r.loc, `/article/${idNewPub}`, '기존 출력 기사 수정저장 → /article/:id: ' + r.loc);
  assert.equal(rowDb(idNewPub).title, '새로 쓴 출력 기사 (수정)');

  // 기존 출력대기 수정저장(초안 유지) → 미리보기
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: String(idNewDraft), title: '출력대기 기사 (수정)', body: '본문 수정.', status: 'draft', category_primary: String(catId) });
  assert.equal(r.loc, `/admin/articles/${idNewDraft}/preview`, '기존 초안 수정저장 → 미리보기: ' + r.loc);

  // 기존 출력대기 → 즉시 출력 전환 → /article/:id
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: String(idNewDraft), title: '출력대기 기사 (출력)', body: '본문 수정.', status: 'published', category_primary: String(catId) });
  assert.equal(r.loc, `/article/${idNewDraft}`, '초안을 출력으로 전환 → /article/:id: ' + r.loc);
  assert.equal(rowDb(idNewDraft).status, 'published');

  // 검증 오류(제목 없음) → 편집 화면 유지(err=1)
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: '', title: '', body: '본문입니다.', status: 'published' });
  assert.equal(r.status, 302);
  assert.ok(r.loc.startsWith('/admin/articles/new?') && r.loc.includes('err=1') && r.loc.includes('제목을 입력해 주세요'), '오류 → 새 글 화면 유지: ' + r.loc);
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: String(idNewPub), title: '제목', body: '', status: 'published' });
  assert.ok(r.loc.startsWith(`/admin/articles/${idNewPub}/edit?`) && r.loc.includes('err=1'), '오류 → 수정 화면 유지: ' + r.loc);

  // 기자: 즉시출력 불가 → 초안으로 저장되어 미리보기로
  r = await postForm('/admin/articles/save', { _csrf: tokRep, id: '', title: '기자 새 글', body: '본문입니다.', status: 'published' }, tokRep);
  assert.equal(r.status, 302);
  assert.match(r.loc, /^\/admin\/articles\/\d+\/preview$/, '기자 새 글(등록대기) → 미리보기: ' + r.loc);
  assert.equal(rowDb(idOf(r.loc)).status, 'draft');
  // 기자(edit_published ON): 이미 출력된 본인 기사 수정저장 → /article/:id
  const repPubId = Number(db.prepare(`INSERT INTO articles (title, body, status, category_id, reporter, reporter_email, author_user_id, created_at, updated_at, published_at, views, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run('기자 출력 기사', '본문', 'published', catId, '송태은', 'rep2@test.kr', uidRepPub, t0, t0, t0, 7, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: tokRepPub, id: String(repPubId), title: '기자 출력 기사 (수정)', body: '본문 수정', status: 'published' }, tokRepPub);
  assert.equal(r.loc, `/article/${repPubId}`, '기자 출력 기사 수정저장 → /article/:id: ' + r.loc);
  assert.equal(rowDb(repPubId).views, 7, '수정저장은 조회수를 바꾸지 않는다');

  /* ============ ② initial_views — 설정 저장 ============ */
  // 기본값 0 확인
  assert.equal(getAllSettings(db).initial_views, '0', '기본 0');
  // 관리자 설정 저장: initial_views=1000
  r = await postForm('/admin/settings', { _csrf: tokAdmin, site_name: '테스트뉴스', initial_views: '1000' });
  assert.equal(r.status, 302);
  assert.ok(!r.loc.includes('err=1'), '설정 저장 성공: ' + r.loc);
  assert.equal(getAllSettings(db).initial_views, '1000', '설정 initial_views = 1000 저장');
  // 잘못된 값(음수·문자) → 이전 값 유지
  await postForm('/admin/settings', { _csrf: tokAdmin, site_name: '테스트뉴스', initial_views: '-5' });
  assert.equal(getAllSettings(db).initial_views, '1000', '음수는 무시하고 기존 값 유지');
  await postForm('/admin/settings', { _csrf: tokAdmin, site_name: '테스트뉴스', initial_views: 'abc' });
  assert.equal(getAllSettings(db).initial_views, '1000', '문자는 무시하고 기존 값 유지');
  await postForm('/admin/settings', { _csrf: tokAdmin, site_name: '테스트뉴스' });
  assert.equal(getAllSettings(db).initial_views, '1000', '칸이 없는 저장 요청도 기존 값 유지');
  await postForm('/admin/settings', { _csrf: tokAdmin, site_name: '테스트뉴스', initial_views: '0' });
  assert.equal(getAllSettings(db).initial_views, '0', '0 저장 가능');
  await postForm('/admin/settings', { _csrf: tokAdmin, site_name: '테스트뉴스', initial_views: '1000' });
  assert.equal(getAllSettings(db).initial_views, '1000', '다시 1000');

  /* ============ ② initial_views — 새 기사 INSERT ============ */
  // 관리자 새 글 (published) → views 1000
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: '', title: '초기 조회수 적용 글', body: '본문입니다.', status: 'published', category_primary: String(catId) });
  assert.match(r.loc, /^\/article\/\d+$/);
  const idInit1 = idOf(r.loc);
  assert.equal(rowDb(idInit1).views, 1000, '관리자 새 글 → initial_views 1000');
  // 관리자 새 글 (draft) → views 1000
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: '', title: '초기 조회수 적용 초안', body: '본문입니다.', status: 'draft', category_primary: String(catId) });
  assert.match(r.loc, /\/preview$/);
  assert.equal(rowDb(idOf(r.loc)).views, 1000, '관리자 새 초안 → initial_views 1000');
  // 기존 기사 수정저장 → 조회수 불변(기존 값 유지)
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: String(idNewPub), title: '새로 쓴 출력 기사 (수정2)', body: '본문 수정2.', status: 'published', category_primary: String(catId) });
  assert.equal(rowDb(idNewPub).views, 0, '이미 있던 기사(조회 0)는 initial_views 적용 안 함');
  assert.equal(rowDb(repPubId).views, 7, '기존 조회수 7 유지');
  // 설정을 바꿔도 기존 기사는 그대로, 새 글만 새 값
  await postForm('/admin/settings', { _csrf: tokAdmin, site_name: '테스트뉴스', initial_views: '2500' });
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: '', title: '2500 시작 글', body: '본문입니다.', status: 'published', category_primary: String(catId) });
  assert.equal(rowDb(idOf(r.loc)).views, 2500, '설정 2500 → 새 글 2500');
  assert.equal(rowDb(idInit1).views, 1000, '이전 글은 그대로 1000');
  // 템플릿 기본값(0)으로 되돌리면 새 글 0
  await postForm('/admin/settings', { _csrf: tokAdmin, site_name: '테스트뉴스', initial_views: '0' });
  r = await postForm('/admin/articles/save', { _csrf: tokAdmin, id: '', title: '0 시작 글', body: '본문입니다.', status: 'published', category_primary: String(catId) });
  assert.equal(rowDb(idOf(r.loc)).views, 0, '설정 0 → 새 글 0');

  /* ============ ② initial_views — 온조 API ============ */
  await postForm('/admin/settings', { _csrf: tokAdmin, site_name: '테스트뉴스', initial_views: '1000' });
  let a = await apiPost({ title: 'API 기본 글', body: '본문입니다.' });
  assert.equal(a.status, 201, JSON.stringify(a.j));
  assert.equal(rowDb(a.j.id).views, 1000, 'API: views 없음 → initial_views 1000');
  a = await apiPost({ title: 'API 명시 글', body: '본문입니다.', views: 7 });
  assert.equal(a.status, 201, JSON.stringify(a.j));
  assert.equal(rowDb(a.j.id).views, 7, 'API: views 명시 → 그 값');
  a = await apiPost({ title: 'API 0 명시 글', body: '본문입니다.', views: 0 });
  assert.equal(a.status, 201);
  assert.equal(rowDb(a.j.id).views, 0, 'API: views 0 명시 → 0');
  a = await apiPost({ title: 'API 잘못된 views 글', body: '본문입니다.', views: 'abc' });
  assert.equal(a.status, 201, '잘못된 views 는 무시하고 만든다');
  assert.equal(rowDb(a.j.id).views, 1000, 'API: views 비정상 → initial_views 폴백');
  // API 키 없으면 401
  a = await apiPost({ title: '키 없음', body: '본문' }, '');
  assert.equal(a.status, 401, 'API 키 없음 401');

  /* ============ 설정 화면·독자 화면 ============ */
  const settings = { ...getAllSettings(db), site_name: '테스트뉴스' };
  const page = settingsPage({ settings, user: { role: 'admin', username: 'admin', displayName: '관리자', token: 't' }, csrf: 't', storage: null, categories: listCategories(db), query: new URLSearchParams() });
  assert.ok(page.includes('name="initial_views"') && page.includes('value="1000"') && page.includes('신규 기사 초기 조회수'), '설정 화면에 현재 값 1000 표시');
  // 독자 화면에는 조회수 미노출 (기사 views 777777 이 화면에 나오지 않는다)
  const article = { ...rowDb(idInit1), views: 777777, category_slug: 'society', category_name: '사회', parent_category_name: '', parent_category_slug: '' };
  const readerHtml = renderArticlePage({
    settings, categories: listCategories(db), article, related: [], rankingList: [], sideSections: [], banners: [], tickerItems: [], lastEdited: '',
    comments: null, captcha: null, viewerIsAdmin: false, viewerCsrf: '',
  });
  assert.ok(!readerHtml.includes('777777') && !readerHtml.includes('>조회<'), '독자 기사 화면에 조회수 미노출(그대로)');
} finally {
  server.close();
  db.close();
}

console.log('PASS v1489 save landing + initial_views: 저장→published /article/:id · draft·미래엠바고 → 미리보기 · 오류는 폼 유지 · initial_views 기본 0/1000 설정 저장·검증 · 관리자·API 새 글 views 시작값(명시 views 우선) · 기존 기사 조회수 불변 · 독자 화면 미노출');
