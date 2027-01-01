// v14.55: 3곳 공통 권한 분리 — 일반독자(reader) · 기자(reporter) · 관리자(admin) · 온조 본사(hq)
//   · 회원가입(기본 reader) · 독자 댓글 작성/본인 삭제
//   · 기자: 등록대기 저장만 · 즉시출력/엠바고 403 · 출력 후 본인 기사 편집 403 → edit_published ON 후 허용 → 회수 후 재차단
//   · manage_banners ON/OFF 배너 접근 · 설정/카테고리/제보/회원관리 403 · 타인 기사 403 · 삭제 403
//   · /admin/users: 고객사 admin 화면에 hq 계정 절대 미노출·수정 403 · hq 옵션 없음 · 자기 강등 방지
//   · activeReporterUsers: reporter(id 오름차순) → admin, reader·hq 절대 미포함
//   · 비파괴 DB 마이그레이션(users.permissions · articles.author_user_id · article_comments.user_id)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/* ---------------------------------- 1) 권한 헬퍼 단위 검증 ---------------------------------- */
const auth = await import('../src/auth.mjs');
{
  assert.equal(auth.normalizeRole('ADMIN'), 'admin');
  assert.equal(auth.normalizeRole('hq'), 'hq');
  assert.equal(auth.normalizeRole('reporter'), 'reporter');
  assert.equal(auth.normalizeRole('reader'), 'reader');
  assert.equal(auth.normalizeRole('알수없는역할'), 'reader');
  assert.deepEqual(auth.parsePermissions('{"edit_published":true,"manage_banners":"1","evil":true}'), { edit_published: true, manage_banners: true });
  assert.deepEqual(auth.parsePermissions('not-json'), { edit_published: false, manage_banners: false });
  assert.deepEqual(auth.parsePermissions('{}'), { edit_published: false, manage_banners: false });

  const reader = { id: 10, role: 'reader', username: 'reader1', displayName: '독자' };
  const rep = { id: 11, role: 'reporter', username: 'rep1', displayName: '김기자', permissions: '{}' };
  const repEdit = { ...rep, permissions: { edit_published: true, manage_banners: false } };
  const repBan = { ...rep, permissions: { edit_published: false, manage_banners: true } };
  const admin = { id: 1, role: 'admin', username: 'admin', displayName: '관리자' };
  const hq = { id: 2, role: 'hq', username: 'hq', displayName: '온조 본사' };

  // reader
  assert.equal(auth.canAccessAdmin(reader), false);
  assert.equal(auth.canCreateArticle(reader), false);
  assert.equal(auth.canPublishArticle(reader), false);
  assert.equal(auth.canManageBanners(reader), false);
  assert.equal(auth.canManageUsers(reader), false);
  assert.equal(auth.canManageSettings(reader), false);
  assert.equal(auth.canDeleteArticle(reader), false);
  assert.equal(auth.hasPerm(reader, 'edit_published'), false);
  // reporter 기본
  assert.equal(auth.canAccessAdmin(rep), true);
  assert.equal(auth.canCreateArticle(rep), true);
  assert.equal(auth.canPublishArticle(rep), false);
  assert.equal(auth.canDeleteArticle(rep), false);
  assert.equal(auth.canManageUsers(rep), false);
  assert.equal(auth.canManageSettings(rep), false);
  assert.equal(auth.canManageBanners(rep), false);
  assert.equal(auth.hasPerm(rep, 'edit_published'), false);
  // reporter 추가 권한
  assert.equal(auth.hasPerm(repEdit, 'edit_published'), true);
  assert.equal(auth.hasPerm(repEdit, 'manage_banners'), false);
  assert.equal(auth.canManageBanners(repBan), true);
  assert.equal(auth.canManageBanners(repEdit), false);
  // admin / hq
  for (const u of [admin, hq]) {
    assert.equal(auth.canAccessAdmin(u), true);
    assert.equal(auth.canPublishArticle(u), true);
    assert.equal(auth.canDeleteArticle(u), true);
    assert.equal(auth.canManageBanners(u), true);
    assert.equal(auth.canManageUsers(u), true);
    assert.equal(auth.canManageSettings(u), true);
    assert.equal(auth.hasPerm(u, 'edit_published'), true);
    assert.equal(auth.hasPerm(u, 'manage_banners'), true);
  }
  // 기사 편집 규칙
  const ownDraft = { id: 1, status: 'draft', author_user_id: 11, reporter: '김기자', reporter_email: '' };
  const ownPublished = { id: 2, status: 'published', author_user_id: 11, reporter: '김기자', reporter_email: '' };
  const otherPublished = { id: 3, status: 'published', author_user_id: 99, reporter: '박기자', reporter_email: '' };
  const legacyOwn = { id: 4, status: 'draft', author_user_id: null, reporter: '김기자', reporter_email: 'rep1@example.kr' };
  const legacyOther = { id: 5, status: 'draft', author_user_id: null, reporter: '남기자', reporter_email: 'other@example.kr' };
  assert.equal(auth.canEditArticle(rep, ownDraft), true, '기자 기본 — 본인 등록대기 수정');
  assert.equal(auth.canEditArticle(rep, ownPublished), false, '기본 — 출력된 본인 기사 수정 불가');
  assert.equal(auth.canEditArticle(repEdit, ownPublished), true, 'edit_published ON — 출력된 본인 기사 수정 가능');
  assert.equal(auth.canEditArticle(repEdit, otherPublished), false, 'edit_published ON 이어도 타인 기사는 불가');
  assert.equal(auth.canEditArticle(rep, otherPublished), false, '타인 기사 불가');
  // v14.57: author_user_id 가 없는 기사는 이름·이메일이 같아도 본인 기사가 아니다 — 관리자(admin/hq) 전용
  assert.equal(auth.canEditArticle(rep, legacyOwn), false, 'author_user_id 없는 기사 — 기자명·이메일만으로 편집 불가');
  assert.equal(auth.isArticleOwner(rep, legacyOwn), false);
  assert.equal(auth.canEditArticle(rep, legacyOther), false);
  assert.equal(auth.canEditArticle(admin, legacyOwn), true, 'author_user_id 없는 기사 — 관리자 허용');
  assert.equal(auth.canEditArticle(hq, legacyOwn), true, 'author_user_id 없는 기사 — 온조 본사 허용');
  assert.equal(auth.canEditArticle(admin, otherPublished), true);
  assert.equal(auth.canEditArticle(reader, ownDraft), false);
  // v14.57: 공용 이메일(goodnews@goodnews365.net)을 함께 쓰는 기자 A·B — author_user_id 가 다르면 타인 기사
  const sharedEmail = 'goodnews@goodnews365.net';
  const repA = { id: 21, role: 'reporter', username: 'parkms', displayName: '박무숙', email: sharedEmail, permissions: {} };
  const repB = { id: 22, role: 'reporter', username: 'kimdh', displayName: '김두한', email: sharedEmail, permissions: {} };
  const repBEdit = { ...repB, permissions: { edit_published: true, manage_banners: false } };
  const aDraft = { id: 6, status: 'draft', author_user_id: 21, reporter: '박무숙', reporter_email: sharedEmail };
  const legacyShared = { id: 7, status: 'draft', author_user_id: null, reporter: '박무숙', reporter_email: sharedEmail };
  assert.equal(auth.isArticleOwner(repA, aDraft), true, 'A — author_user_id 일치');
  assert.equal(auth.isArticleOwner(repB, aDraft), false, 'B — 공용 이메일이 같아도 A 의 기사 작성자가 아니다');
  assert.equal(auth.canEditArticle(repA, aDraft), true, 'A — 본인 미출력 기사');
  assert.equal(auth.canEditArticle(repB, aDraft), false, 'B — A 의 미출력 기사 편집 403');
  assert.equal(auth.canEditArticle(repBEdit, { ...aDraft, status: 'published' }), false, 'edit_published ON 이어도 A 의 출력 기사 403');
  assert.equal(auth.canEditArticle(repA, legacyShared), false, 'A — author_user_id NULL 공용 이메일 과거 기사 편집 403');
  assert.equal(auth.canEditArticle(repB, legacyShared), false, 'B — author_user_id NULL 공용 이메일 과거 기사 편집 403');
  assert.equal(auth.canEditArticle(admin, legacyShared), true, 'author_user_id NULL 공용 이메일 과거 기사 — 관리자 허용');
  assert.equal(auth.canEditArticle(hq, legacyShared), true, 'author_user_id NULL 공용 이메일 과거 기사 — 온조 본사 허용');
  assert.equal(auth.isArticleOwner(repA, { id: 8, author_user_id: 0, reporter: '박무숙', reporter_email: sharedEmail }), false, 'author_user_id 0 은 미지정으로 본다');
  assert.equal(auth.isArticleOwner(repA, { id: 9, author_user_id: '', reporter: '박무숙', reporter_email: sharedEmail }), false, 'author_user_id 빈 값은 미지정으로 본다');
  assert.equal(auth.isArticleOwner(repA, { id: 10, author_user_id: '21', reporter: '다른이름', reporter_email: 'other@example.kr' }), true, 'author_user_id 가 있으면 이메일·이름과 무관하게 계정 번호만 본다');
  // 댓글 삭제
  const cOwn = { id: 7, user_id: 10 };
  const cOther = { id: 8, user_id: 12 };
  const cAnon = { id: 9, user_id: null };
  assert.equal(auth.canDeleteComment(reader, cOwn), true);
  assert.equal(auth.canDeleteComment(reader, cOther), false);
  assert.equal(auth.canDeleteComment(reader, cAnon), false);
  assert.equal(auth.canDeleteComment(admin, cOther), true);
  assert.equal(auth.canDeleteComment(hq, cAnon), true);
}

/* ---------------------------------- 2) 비파괴 DB 마이그레이션 ---------------------------------- */
{
  const { initSchema } = await import('../src/db.mjs');
  const old = new DatabaseSync(':memory:');
  // v14.54 이전 스키마 — users.permissions · articles.author_user_id · article_comments.user_id 없음
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, display_name TEXT NOT NULL DEFAULT '', email TEXT, role TEXT NOT NULL DEFAULT 'admin', created_at TEXT NOT NULL);
    CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT, title TEXT NOT NULL, subtitle TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', ai_summary TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '', related_ids TEXT NOT NULL DEFAULT '', category_id INTEGER, reporter TEXT NOT NULL DEFAULT '', reporter_email TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'published', embargo_at TEXT, published_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, image TEXT NOT NULL DEFAULT '', image_caption TEXT NOT NULL DEFAULT '', image_credit TEXT NOT NULL DEFAULT '', image_alt TEXT NOT NULL DEFAULT '', image_sha256 TEXT NOT NULL DEFAULT '', image_input_sha256 TEXT NOT NULL DEFAULT '', image_empty_confirmed INTEGER NOT NULL DEFAULT 0, image_layout TEXT NOT NULL DEFAULT '', image_align TEXT NOT NULL DEFAULT '', image_width INTEGER NOT NULL DEFAULT 0, body_layout TEXT NOT NULL DEFAULT '', body_align TEXT NOT NULL DEFAULT 'justify', is_top INTEGER NOT NULL DEFAULT 0, is_breaking INTEGER NOT NULL DEFAULT 0, is_main_photo INTEGER NOT NULL DEFAULT 0, is_main_video INTEGER NOT NULL DEFAULT 0, is_top_news INTEGER NOT NULL DEFAULT 0, body_prefix INTEGER NOT NULL DEFAULT 1, article_type TEXT NOT NULL DEFAULT 'news', video_url TEXT NOT NULL DEFAULT '', video_orientation TEXT NOT NULL DEFAULT '', views INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'admin', legacy_idxno INTEGER DEFAULT NULL);
    CREATE TABLE article_comments (id INTEGER PRIMARY KEY AUTOINCREMENT, article_id INTEGER NOT NULL, author_name TEXT NOT NULL DEFAULT '', content TEXT NOT NULL DEFAULT '', ip_hash TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'visible', created_at TEXT NOT NULL);
  `);
  old.prepare("INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES ('songkh','x','송경화','song@example.kr','reporter','2026-12-01T00:00:00.000Z')").run();
  old.prepare("INSERT INTO articles (title, body, status, reporter, created_at, updated_at) VALUES ('기존 기사','본문','published','송경화','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')").run();
  old.prepare("INSERT INTO article_comments (article_id, author_name, content, created_at) VALUES (1, '독자', '기존 댓글', '2026-12-01T00:00:00.000Z')").run();
  initSchema(old);
  const u = old.prepare('SELECT username, email, role, permissions FROM users').get();
  assert.deepEqual({ ...u }, { username: 'songkh', email: 'song@example.kr', role: 'reporter', permissions: '{}' }, '기존 회원 데이터 보존 + permissions 기본 {}');
  const a = old.prepare('SELECT title, status, author_user_id FROM articles').get();
  assert.equal(a.title, '기존 기사');
  assert.equal(a.status, 'published');
  assert.equal(a.author_user_id, null, '기존 기사 author_user_id NULL 유지');
  const c = old.prepare('SELECT author_name, content, user_id FROM article_comments').get();
  assert.equal(c.author_name, '독자');
  assert.equal(c.content, '기존 댓글');
  assert.equal(c.user_id, null, '기존 댓글 user_id NULL 유지');
  // 새 DB 에도 컬럼이 기본 포함
  const fresh = new DatabaseSync(':memory:');
  initSchema(fresh);
  const ucols = new Set(fresh.prepare('PRAGMA table_info(users)').all().map((x) => x.name));
  const acols = new Set(fresh.prepare('PRAGMA table_info(articles)').all().map((x) => x.name));
  const ccols = new Set(fresh.prepare('PRAGMA table_info(article_comments)').all().map((x) => x.name));
  assert.ok(ucols.has('permissions') && acols.has('author_user_id') && ccols.has('user_id'));
  old.close(); fresh.close();
}

/* ---------------------------------- 3) 서버 통합 검증 ---------------------------------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-permissions-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: '권한 시험 언론사' }],
}));
process.env.DATA_DIR = dataDir;
process.env.TENANT = '';
delete process.env.ONJO_HQ_BOOTSTRAP_TENANT;

const { initSchema, setSetting } = await import('../src/db.mjs');
const { hashPassword, SESSION_COOKIE } = await import('../src/auth.mjs');
const store = await import('../src/store.mjs');
const { createNewsServer } = await import('../server.mjs');

// v14.57: 온조 API 작성자 계정 유일 매칭 — 이름+이메일이 둘 다 정확히 같은 활성 reporter/admin 계정이 1명일 때만
{
  const m = new DatabaseSync(':memory:');
  initSchema(m);
  const now = '2026-12-31T00:00:00.000Z';
  const ins = m.prepare("INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?, 'x', ?, ?, ?, ?)");
  ins.run('a1', '박무숙', 'goodnews@goodnews365.net', 'reporter', now);
  ins.run('a2', '박무숙', 'goodnews@goodnews365.net', 'reporter', now);
  const kimId = Number(ins.run('a3', '김두한', 'goodnews@goodnews365.net', 'reporter', now).lastInsertRowid);
  ins.run('a4', '일반독자', 'reader@example.kr', 'reader', now);
  ins.run('a5', '굿뉴스365 편집국', 'admin@goodnews365.net', 'admin', now);
  assert.equal(store.resolveUniqueAuthorUserId(m, '박무숙', 'goodnews@goodnews365.net'), null, '같은 이름+이메일 계정 2명 — 모호하므로 NULL');
  assert.equal(store.resolveUniqueAuthorUserId(m, '김두한', 'goodnews@goodnews365.net'), kimId, '공용 이메일을 써도 이름이 유일하면 그 계정');
  assert.equal(store.resolveUniqueAuthorUserId(m, '김두한', 'KIM@other.kr'), null, '이름이 같아도 이메일이 다르면 NULL');
  assert.equal(store.resolveUniqueAuthorUserId(m, '일반독자', 'reader@example.kr'), null, '일반독자(reader) 계정은 작성자로 매칭하지 않음');
  assert.equal(store.resolveUniqueAuthorUserId(m, '', 'goodnews@goodnews365.net'), null, '이름이 없으면 NULL');
  assert.equal(store.resolveUniqueAuthorUserId(m, '김두한', ''), null, '이메일이 없으면 NULL');
  assert.ok(store.resolveUniqueAuthorUserId(m, '굿뉴스365 편집국', 'admin@goodnews365.net') > 0, 'admin 계정도 이름+이메일이 정확히 같으면 매칭');
  m.close();
}

const API_KEY = 'fixture-permissions-key';
const PW = 'pw-test-1234';
let hqId, adminId, rep1Id, rep2Id, rep3Id, rep4Id, rep5Id, rep6InactiveId, readerId, categoryId, articleRep1Draft, articleRep1Published, articleRep2, articleRep3, articleLegacyShared, articleLegacyUnique;
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'api_key', API_KEY);
  setSetting(db, 'site_name', '권한 시험 언론사');
  setSetting(db, 'site_type', 'classic');
  const now = new Date().toISOString();
  db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run('news', '뉴스', 1, null, now);
  categoryId = Number(db.prepare("SELECT id FROM categories WHERE slug='news'").get().id);
  const insUser = db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  hqId = Number(insUser.run('hqmaster', hashPassword(PW), '온조 본사 관리자', 'hq@onjo.kr', 'hq', now).lastInsertRowid);
  adminId = Number(insUser.run('gnadmin', hashPassword(PW), '굿뉴스365 편집국', 'admin@goodnews365.net', 'admin', now).lastInsertRowid);
  rep1Id = Number(insUser.run('songkh', hashPassword(PW), '송경화', 'song@goodnews365.net', 'reporter', now).lastInsertRowid);
  rep2Id = Number(insUser.run('kimcs', hashPassword(PW), '김춘수', 'kim@goodnews365.net', 'reporter', now).lastInsertRowid);
  // v14.57: 공용 이메일(goodnews@goodnews365.net)을 함께 쓰는 기자 3명 — 굿뉴스365 실제 구성
  rep3Id = Number(insUser.run('parkms', hashPassword(PW), '박무숙', 'goodnews@goodnews365.net', 'reporter', now).lastInsertRowid);
  rep4Id = Number(insUser.run('kimdh', hashPassword(PW), '김두한', 'goodnews@goodnews365.net', 'reporter', now).lastInsertRowid);
  rep5Id = Number(insUser.run('parkhs', hashPassword(PW), '박희숙', 'goodnews@goodnews365.net', 'reporter', now).lastInsertRowid);
  // v14.58: author_user_id 검증용 비활성 기자(active=0)
  db.exec('ALTER TABLE users ADD COLUMN active INTEGER DEFAULT 1');
  rep6InactiveId = Number(insUser.run('leaver', hashPassword(PW), '퇴사기자', 'leaver@goodnews365.net', 'reporter', now).lastInsertRowid);
  db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(rep6InactiveId);
  const insArt = db.prepare('INSERT INTO articles (title, body, status, category_id, reporter, reporter_email, author_user_id, published_at, created_at, updated_at, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  articleRep1Draft = Number(insArt.run('송경화 초안', '본문', 'draft', categoryId, '송경화', 'song@goodnews365.net', rep1Id, null, now, now, 'admin').lastInsertRowid);
  articleRep1Published = Number(insArt.run('송경화 출력 기사', '본문', 'published', categoryId, '송경화', 'song@goodnews365.net', rep1Id, now, now, now, 'admin').lastInsertRowid);
  articleRep2 = Number(insArt.run('김춘수 기사', '본문', 'draft', categoryId, '김춘수', 'kim@goodnews365.net', rep2Id, null, now, now, 'admin').lastInsertRowid);
  articleRep3 = Number(insArt.run('박무숙 초안', '본문', 'draft', categoryId, '박무숙', 'goodnews@goodnews365.net', rep3Id, null, now, now, 'admin').lastInsertRowid);
  articleLegacyShared = Number(insArt.run('박무숙 과거 기사', '본문', 'draft', categoryId, '박무숙', 'goodnews@goodnews365.net', null, null, now, now, 'admin').lastInsertRowid);
  articleLegacyUnique = Number(insArt.run('송경화 과거 기사', '본문', 'draft', categoryId, '송경화', 'song@goodnews365.net', null, null, now, now, 'admin').lastInsertRowid);
  db.close();
}

const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function login(username, password = PW) {
  const r = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username, password }), redirect: 'manual' });
  assert.equal(r.status, 302, `login ${username}`);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.startsWith(SESSION_COOKIE + '='), `cookie ${username}`);
  return { cookie, token: cookie.slice(SESSION_COOKIE.length + 1), role: r.headers.get('location') };
}
async function postForm(p, fields, cookie) {
  const r = await fetch(base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields), redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location') || '', body: await r.text() };
}
async function getPage(p, cookie) {
  const r = await fetch(base + p, { headers: cookie ? { cookie } : {}, redirect: 'manual' });
  return { status: r.status, body: await r.text() };
}
async function postJson(p, payload, cookie, extra = {}) {
  const r = await fetch(base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...extra }, body: JSON.stringify(payload) });
  let j = null; try { j = await r.json(); } catch { /* ignore */ }
  return { status: r.status, j };
}
function dbRow(sql, ...args) {
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  try { return db.prepare(sql).get(...args); } finally { db.close(); }
}
function dbRun(sql, ...args) {
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  try { return db.prepare(sql).run(...args); } finally { db.close(); }
}

try {
  /* ---------- 3-1) 회원가입: 공개 /signup → 기본 reader ---------- */
  const sgGet = await getPage('/signup');
  assert.equal(sgGet.status, 200);
  assert.ok(sgGet.body.includes('action="/signup"') && sgGet.body.includes('회원가입'));
  const signup = await fetch(`${base}/signup`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: 'reader1', display_name: '독자하나', email: 'r1@example.kr', password: 'readerpw1', password_confirm: 'readerpw1' }), redirect: 'manual' });
  assert.equal(signup.status, 302);
  const readerCookie = (signup.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(readerCookie.startsWith(SESSION_COOKIE + '='), '가입 후 로그인 세션');
  const created = dbRow("SELECT id, role, permissions FROM users WHERE username='reader1'");
  assert.equal(created.role, 'reader', '가입 직후 기본 역할 reader');
  assert.equal(created.permissions, '{}');
  readerId = Number(created.id);
  // 중복 아이디 가입 거절
  const dup = await fetch(`${base}/signup`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: 'reader1', display_name: '독자둘', password: 'readerpw1', password_confirm: 'readerpw1' }), redirect: 'manual' });
  assert.equal(dup.status, 400);
  // 로그인 화면에 회원가입 링크
  const loginPage = await getPage('/admin/login');
  assert.ok(loginPage.body.includes('href="/signup"'));

  const reader = { cookie: readerCookie, token: readerCookie.split('=')[1] };

  /* ---------- 3-2) 일반독자: 관리자 화면·API 전면 차단 ---------- */
  for (const p of ['/admin', '/admin/articles', '/admin/articles/new', `/admin/articles/${articleRep1Draft}/edit`, '/admin/banners', '/admin/settings', '/admin/categories', '/admin/reports', '/admin/users', '/admin/media']) {
    const r = await getPage(p, reader.cookie);
    assert.equal(r.status, 403, `reader must be blocked: ${p}`);
  }
  for (const p of ['/admin/articles/save', '/admin/articles/bulk', '/admin/banners/save', '/admin/settings', '/admin/categories/save', '/admin/users/' + rep1Id + '/save']) {
    const r = await postForm(p, { _csrf: reader.token, title: 'x', body: 'y', status: 'published' }, reader.cookie);
    assert.equal(r.status, 403, `reader POST must be blocked: ${p}`);
  }
  // 일반독자 로그인 리다이렉트는 홈으로
  const readerLogin = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: 'reader1', password: 'readerpw1' }), redirect: 'manual' });
  assert.equal(readerLogin.headers.get('location'), '/', '일반독자 로그인 후 홈으로');

  /* ---------- 3-3) 독자 댓글: 작성(로그인) · 본인만 삭제 ---------- */
  const c1 = await postJson(`/api/articles/${articleRep1Published}/comments`, { content: '좋은 기사 감사합니다.' }, reader.cookie);
  assert.equal(c1.status, 201, JSON.stringify(c1.j));
  assert.equal(c1.j.comment.author_name, '독자하나');
  assert.equal(c1.j.can_delete, true);
  const c1Id = c1.j.id;
  assert.equal(Number(dbRow('SELECT user_id FROM article_comments WHERE id=?', c1Id).user_id), readerId, '댓글에 작성자 user_id 기록');
  // 비로그인 댓글 호환 — 캡차 없으면 기존처럼 거절(400), 기능 자체는 유지
  const anon = await postJson(`/api/articles/${articleRep1Published}/comments`, { author_name: '익명', content: '비회원 댓글' }, '');
  assert.equal(anon.status, 400);
  assert.equal(anon.j.error, 'missing_captcha');
  // 두 번째 회원이 본인 댓글 아닌 글 삭제 시도 → 403
  const signup2 = await fetch(`${base}/signup`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: 'reader2', display_name: '독자둘', password: 'readerpw2', password_confirm: 'readerpw2' }), redirect: 'manual' });
  const reader2Cookie = (signup2.headers.get('set-cookie') || '').split(';')[0];
  const reader2Token = reader2Cookie.split('=')[1];
  const rd2 = await fetch(`${base}/api/comments/${c1Id}`, { method: 'DELETE', headers: { cookie: reader2Cookie, 'x-csrf-token': reader2Token } });
  assert.equal(rd2.status, 403, '타인 댓글 삭제 403');
  // 공개 기사 화면 — 로그인 독자에게 본인 댓글 삭제 단추 표시
  const artHtml = await getPage(`/article/${articleRep1Published}`, reader.cookie);
  assert.ok(artHtml.body.includes(`/comments/${c1Id}/delete`), '본인 댓글 삭제 단추');
  assert.ok(artHtml.body.includes('data-member="1"'), '회원 댓글 작성 폼');
  // 본인 삭제 (CSRF 없으면 403, 있으면 200)
  const rdNoCsrf = await fetch(`${base}/api/comments/${c1Id}`, { method: 'DELETE', headers: { cookie: reader.cookie } });
  assert.equal(rdNoCsrf.status, 403);
  const rdOwn = await fetch(`${base}/api/comments/${c1Id}`, { method: 'DELETE', headers: { cookie: reader.cookie, 'x-csrf-token': reader.token } });
  assert.equal(rdOwn.status, 200, '본인 댓글 삭제');
  assert.equal(dbRow('SELECT id FROM article_comments WHERE id=?', c1Id), undefined);
  // 폼 POST 삭제 경로도 동작
  const c2 = await postJson(`/api/articles/${articleRep1Published}/comments`, { content: '두 번째 댓글' }, reader.cookie);
  const delForm = await postForm(`/comments/${c2.j.id}/delete`, { _csrf: reader.token }, reader.cookie);
  assert.equal(delForm.status, 302);
  assert.equal(dbRow('SELECT id FROM article_comments WHERE id=?', c2.j.id), undefined);

  /* ---------- 3-4) 기자(reporter) 기본 권한 ---------- */
  const rep1 = await login('songkh');
  assert.equal(rep1.role, '/admin');
  const rep2 = await login('kimcs');
  const admin = await login('gnadmin');
  const hq = await login('hqmaster');

  const rdash = await getPage('/admin', rep1.cookie);
  assert.equal(rdash.status, 200);
  assert.ok(rdash.body.includes('회원관리') === false, '기자 사이드바에 회원관리 메뉴 없음');
  assert.ok(rdash.body.includes('/admin/settings') === false, '기자 사이드바에 설정 없음');
  assert.ok(rdash.body.includes('/admin/banners') === false, 'manage_banners OFF — 배너 메뉴 없음');

  // 새 기사: published 요청해도 등록대기로만 저장 · author_user_id 기록
  const saveNew = await postForm('/admin/articles/save', { _csrf: rep1.token, id: '', title: '기자 새 기사', body: '본문입니다.', category_id: String(categoryId), status: 'published' }, rep1.cookie);
  assert.equal(saveNew.status, 302, saveNew.body.slice(0, 200));
  const newRow = dbRow("SELECT id, status, author_user_id, published_at FROM articles WHERE title='기자 새 기사'");
  assert.equal(newRow.status, 'draft', '기자 저장은 항상 등록대기');
  assert.equal(Number(newRow.author_user_id), rep1Id, '작성자 계정 기록');
  assert.equal(newRow.published_at, null);
  // 엠바고 요청도 등록대기 — v14.67: 희망 엠바고 해제 시각(embargo_at)만 초안에 저장되고 상태는 draft 그대로(비공개)
  await postForm('/admin/articles/save', { _csrf: rep1.token, id: '', title: '기자 엠바고 기사', body: '본문입니다.', category_id: String(categoryId), status: 'embargo', embargo_at: '2027-01-01T09:00' }, rep1.cookie);
  const embRow = dbRow("SELECT status, embargo_at FROM articles WHERE title='기자 엠바고 기사'");
  assert.equal(embRow.status, 'draft', '기자 엠바고 발행 불가');
  assert.equal(embRow.embargo_at, '2027-01-01T00:00:00.000Z', 'v14.67: 기자도 희망 엠바고 해제 시각은 초안에 저장(KST 09:00 → UTC 00:00)');

  // 본인 등록대기 수정 가능
  const ownDraftEdit = await getPage(`/admin/articles/${articleRep1Draft}/edit`, rep1.cookie);
  assert.equal(ownDraftEdit.status, 200);
  const ownDraftSave = await postForm('/admin/articles/save', { _csrf: rep1.token, id: String(articleRep1Draft), title: '송경화 초안 수정', body: '수정 본문', status: 'published' }, rep1.cookie);
  assert.equal(ownDraftSave.status, 302);
  const draftAfter = dbRow('SELECT title, status FROM articles WHERE id=?', articleRep1Draft);
  assert.equal(draftAfter.title, '송경화 초안 수정');
  assert.equal(draftAfter.status, 'draft', '기자 수정 저장도 즉시출력 불가 — 상태 유지');

  // 타인 기사: 목록 비노출 · 편집/저장 403 · 삭제 403
  const rlist = await getPage('/admin/articles', rep1.cookie);
  assert.equal(rlist.status, 200);
  assert.ok(rlist.body.includes('송경화 초안 수정'), '본인 기사 목록');
  assert.ok(!rlist.body.includes('김춘수 기사'), '타인 기사 목록 비노출');
  assert.equal((await getPage(`/admin/articles/${articleRep2}/edit`, rep1.cookie)).status, 403, '타인 기사 편집 403');
  const saveOther = await postForm('/admin/articles/save', { _csrf: rep1.token, id: String(articleRep2), title: '해킹', body: '본문', status: 'draft' }, rep1.cookie);
  assert.equal(saveOther.status, 403, '타인 기사 저장 403');
  assert.equal(dbRow('SELECT title FROM articles WHERE id=?', articleRep2).title, '김춘수 기사');
  const delOwn = await postForm(`/admin/articles/${articleRep1Draft}/delete`, { _csrf: rep1.token }, rep1.cookie);
  assert.equal(delOwn.status, 403, '기자 기사 삭제 403');
  assert.ok(dbRow('SELECT id FROM articles WHERE id=?', articleRep1Draft));
  const bulk = await postForm('/admin/articles/bulk', { _csrf: rep1.token, ids: String(articleRep1Draft), action: 'status:published' }, rep1.cookie);
  assert.equal(bulk.status, 403, '기자 일괄 즉시출력 403');
  assert.equal(dbRow('SELECT status FROM articles WHERE id=?', articleRep1Draft).status, 'draft');

  // 관리자 전용 경로 전면 403
  for (const p of ['/admin/banners', '/admin/banners/new', '/admin/categories', '/admin/reports', '/admin/comments', '/admin/settings', '/admin/users', '/admin/media', '/admin/layout', '/admin/type']) {
    assert.equal((await getPage(p, rep1.cookie)).status, 403, `reporter blocked: ${p}`);
  }
  for (const p of ['/admin/banners/save', '/admin/banners/1/delete', '/admin/categories/save', '/admin/reports/1/status', '/admin/comments/1/delete', '/admin/settings', '/admin/type', '/admin/plan', '/admin/api-key/regenerate', '/admin/users/' + rep1Id + '/save']) {
    assert.equal((await postForm(p, { _csrf: rep1.token, title: 'x', site_name: 'x' }, rep1.cookie)).status, 403, `reporter POST blocked: ${p}`);
  }

  // 출력된 본인 기사: edit_published OFF → 편집 페이지/저장 403
  assert.equal((await getPage(`/admin/articles/${articleRep1Published}/edit`, rep1.cookie)).status, 403, '출력된 본인 기사 편집 403 (OFF)');
  assert.equal((await postForm('/admin/articles/save', { _csrf: rep1.token, id: String(articleRep1Published), title: '몰래 수정', body: '본문', status: 'published' }, rep1.cookie)).status, 403);

  /* ---------- 3-4b) v14.57 공용 이메일 기자끼리의 타인 기사 403 · author_user_id NULL 과거 기사는 관리자 전용 ---------- */
  const parkms = await login('parkms');
  const kimdh = await login('kimdh');
  // 박무숙의 미출력 기사(author_user_id=박무숙) — 같은 공용 이메일을 쓰는 김두한은 조회·편집·저장 403
  assert.equal((await getPage(`/admin/articles/${articleRep3}/edit`, parkms.cookie)).status, 200, '본인 미출력 기사 편집 200');
  assert.equal((await getPage(`/admin/articles/${articleRep3}/edit`, kimdh.cookie)).status, 403, '공용 이메일 타인 기사 편집 403');
  const hackShared = await postForm('/admin/articles/save', { _csrf: kimdh.token, id: String(articleRep3), title: '공용 이메일 해킹', body: '본문', status: 'draft' }, kimdh.cookie);
  assert.equal(hackShared.status, 403, '공용 이메일 타인 기사 저장 403');
  assert.equal(dbRow('SELECT title FROM articles WHERE id=?', articleRep3).title, '박무숙 초안');
  // 목록에도 타인 기사·과거 기사가 섞이지 않는다
  const klist = await getPage('/admin/articles', kimdh.cookie);
  assert.equal(klist.status, 200);
  assert.ok(!klist.body.includes('박무숙 초안'), '공용 이메일 타인 기사 목록 비노출');
  const plist = await getPage('/admin/articles', parkms.cookie);
  assert.equal(plist.status, 200);
  assert.ok(plist.body.includes('박무숙 초안'), '본인 기사는 목록에 표시');
  assert.ok(!plist.body.includes('박무숙 과거 기사'), 'author_user_id NULL 과거 기사는 기자 목록 비노출');
  // author_user_id=NULL 이고 공용 이메일이 적힌 과거 기사 — 박무숙·김두한 모두 403, 관리자는 허용
  for (const [who, s] of [['박무숙', parkms], ['김두한', kimdh]]) {
    assert.equal((await getPage(`/admin/articles/${articleLegacyShared}/edit`, s.cookie)).status, 403, `author_user_id NULL 공용 이메일 과거 기사 — ${who} 편집 403`);
    const trySave = await postForm('/admin/articles/save', { _csrf: s.token, id: String(articleLegacyShared), title: '과거 기사 수정', body: '본문', status: 'draft' }, s.cookie);
    assert.equal(trySave.status, 403, `author_user_id NULL 공용 이메일 과거 기사 — ${who} 저장 403`);
  }
  const legacyRow = dbRow('SELECT title, author_user_id FROM articles WHERE id=?', articleLegacyShared);
  assert.equal(legacyRow.title, '박무숙 과거 기사');
  assert.equal(legacyRow.author_user_id, null, '기자 편집 시도로 author_user_id 가 바뀌지 않음');
  // author_user_id=NULL 이고 단독 이메일·이름이 적힌 과거 기사도 이메일만으로는 기자 편집 403
  assert.equal((await getPage(`/admin/articles/${articleLegacyUnique}/edit`, rep1.cookie)).status, 403, 'author_user_id NULL 단독 이메일 과거 기사 — 기자 편집 403');
  const tryLegacyUnique = await postForm('/admin/articles/save', { _csrf: rep1.token, id: String(articleLegacyUnique), title: '과거 기사 수정', body: '본문', status: 'draft' }, rep1.cookie);
  assert.equal(tryLegacyUnique.status, 403, 'author_user_id NULL 단독 이메일 과거 기사 — 기자 저장 403');
  // 관리자는 author_user_id NULL 과거 기사도 편집·저장 가능(작성자 계정을 임의로 기록하지 않음)
  assert.equal((await getPage(`/admin/articles/${articleLegacyShared}/edit`, admin.cookie)).status, 200, '관리자는 과거 기사 편집 200');
  const adminFixLegacy = await postForm('/admin/articles/save', { _csrf: admin.token, id: String(articleLegacyShared), title: '박무숙 과거 기사 교정', body: '교정 본문', status: 'draft' }, admin.cookie);
  assert.equal(adminFixLegacy.status, 302, '관리자 과거 기사 저장');
  const legacyAfter = dbRow('SELECT title, author_user_id FROM articles WHERE id=?', articleLegacyShared);
  assert.equal(legacyAfter.title, '박무숙 과거 기사 교정');
  assert.equal(legacyAfter.author_user_id, null, '관리자 저장이 작성자를 임의 기록하지 않음');

  /* ---------- 3-4c) v14.57 온조 API 기사 작성자 계정 — 이름+이메일이 정확히 같은 계정 1명일 때만 기록 ---------- */
  async function apiCreateArticle(payload) {
    const r = await fetch(base + '/api/onjo/articles', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': API_KEY }, body: JSON.stringify(payload) });
    let j = null; try { j = await r.json(); } catch { /* ignore */ }
    return { status: r.status, j };
  }
  const apiMatch = await apiCreateArticle({ title: 'API 공용 이메일 매칭 기사', body: '본문', status: 'draft', reporter: '박무숙', reporter_email: 'goodnews@goodnews365.net' });
  assert.equal(apiMatch.status, 201, JSON.stringify(apiMatch.j));
  assert.equal(Number(dbRow('SELECT author_user_id FROM articles WHERE id=?', apiMatch.j.id).author_user_id), rep3Id, '이름+이메일이 정확히 같은 계정 1명 — author_user_id 기록');
  const apiOther = await apiCreateArticle({ title: 'API 공용 이메일 다른 이름 기사', body: '본문', status: 'draft', reporter: '김두한', reporter_email: 'goodnews@goodnews365.net' });
  assert.equal(apiOther.status, 201, JSON.stringify(apiOther.j));
  assert.equal(Number(dbRow('SELECT author_user_id FROM articles WHERE id=?', apiOther.j.id).author_user_id), rep4Id, '같은 공용 이메일이라도 이름이 다르면 그 계정');
  const apiNoName = await apiCreateArticle({ title: 'API 이름 불일치 기사', body: '본문', status: 'draft', reporter: '외부 기고자', reporter_email: 'goodnews@goodnews365.net' });
  assert.equal(apiNoName.status, 201, JSON.stringify(apiNoName.j));
  assert.equal(dbRow('SELECT author_user_id FROM articles WHERE id=?', apiNoName.j.id).author_user_id, null, '맞는 계정이 없으면 NULL(관리자 편집 전용)');
  const apiEmailOnly = await apiCreateArticle({ title: 'API 이메일만 적힌 기사', body: '본문', status: 'draft', reporter: '', reporter_email: 'goodnews@goodnews365.net' });
  assert.equal(apiEmailOnly.status, 201, JSON.stringify(apiEmailOnly.j));
  assert.equal(dbRow('SELECT author_user_id FROM articles WHERE id=?', apiEmailOnly.j.id).author_user_id, null, '공용 이메일만으로는 누구인지 알 수 없어 NULL');
  const apiEmailMismatch = await apiCreateArticle({ title: 'API 이메일 불일치 기사', body: '본문', status: 'draft', reporter: '박무숙', reporter_email: 'parkms@other.kr' });
  assert.equal(apiEmailMismatch.status, 201, JSON.stringify(apiEmailMismatch.j));
  assert.equal(dbRow('SELECT author_user_id FROM articles WHERE id=?', apiEmailMismatch.j.id).author_user_id, null, '이름만 같고 이메일이 다르면 NULL');
  // API 로 들어온 박무숙 기사는 박무숙만 편집하고, 김두한은 403
  assert.equal((await getPage(`/admin/articles/${apiMatch.j.id}/edit`, parkms.cookie)).status, 200, 'API 로 들어온 본인 기사 편집 200');
  assert.equal((await getPage(`/admin/articles/${apiMatch.j.id}/edit`, kimdh.cookie)).status, 403, 'API 로 들어온 공용 이메일 타인 기사 편집 403');

  /* ---------- 3-4d) v14.58 온조 API author_user_id 직접 전달·검증 ---------- */
  {
    const health = await (await fetch(base + '/api/health')).json();
    assert.equal(health.author_user_id_api, 'v1', '/api/health author_user_id_api=v1');
    // ① 활성 기자 ID — reporter/email 비어 있으면 계정 값으로 보조, 응답 article 에 author_user_id 포함
    const direct = await apiCreateArticle({ title: 'API author_user_id 기자 지정', body: '본문', status: 'draft', author_user_id: rep3Id });
    assert.equal(direct.status, 201, JSON.stringify(direct.j));
    assert.equal(direct.j.article.author_user_id, rep3Id, '응답 article.author_user_id');
    let row = dbRow('SELECT author_user_id, reporter, reporter_email FROM articles WHERE id=?', direct.j.id);
    assert.equal(Number(row.author_user_id), rep3Id);
    assert.equal(row.reporter, '박무숙 기자', '빈 reporter 는 계정 이름으로 보조 · v14.94 이름만 → 기자 자동');
    assert.equal(row.reporter_email, 'goodnews@goodnews365.net', '빈 reporter_email 은 계정 이메일로 보조');
    // ② 이미 전달한 reporter/reporter_email 은 그대로 보존(데스크 공용 이메일 포함)
    const keep = await apiCreateArticle({ title: 'API author_user_id 값 보존', body: '본문', status: 'draft', author_user_id: String(rep4Id), reporter: '김두한', reporter_email: 'desk@goodnews365.net' });
    assert.equal(keep.status, 201, JSON.stringify(keep.j));
    assert.equal(keep.j.article.author_user_id, rep4Id, '문자열 정수도 허용');
    row = dbRow('SELECT author_user_id, reporter, reporter_email FROM articles WHERE id=?', keep.j.id);
    assert.equal(Number(row.author_user_id), rep4Id);
    assert.equal(row.reporter, '김두한 기자', '전달한 reporter 보존 · v14.94 이름만 → 기자 자동');
    assert.equal(row.reporter_email, 'desk@goodnews365.net', '전달한 reporter_email 보존');
    // ③ admin 계정도 허용
    const adm = await apiCreateArticle({ title: 'API author_user_id 관리자', body: '본문', status: 'draft', author_user_id: adminId, reporter: '굿뉴스365 편집국' });
    assert.equal(adm.status, 201, JSON.stringify(adm.j));
    assert.equal(adm.j.article.author_user_id, adminId);
    row = dbRow('SELECT reporter, reporter_email FROM articles WHERE id=?', adm.j.id);
    assert.equal(row.reporter, '굿뉴스365 편집국', '전달한 reporter 보존');
    assert.equal(row.reporter_email, 'admin@goodnews365.net', '빈 reporter_email 만 보조');
    // ③-b 이름 불일치 — 전달한 reporter 가 계정 이름과 다른 사람이면 400 author_name_mismatch
    //   (v14.94: '기자'가 붙고 안 붙고만 다른 경우는 같은 사람으로 본다 — formatReporterName 기준)
    const nameMismatch = await apiCreateArticle({ title: 'API author_user_id 이름 불일치', body: '본문', status: 'draft', author_user_id: rep4Id, reporter: '이서연 기자' });
    assert.equal(nameMismatch.status, 400, JSON.stringify(nameMismatch.j));
    assert.equal(nameMismatch.j.error, 'author_name_mismatch');
    assert.equal(dbRow("SELECT id FROM articles WHERE title='API author_user_id 이름 불일치'"), undefined, '이름 불일치 — 기사 생성 없음');
    // ④ 거부: reader · hq · 비활성 · 미존재 · 비정수 · 0/음수 → 400 invalid_author_user_id
    for (const [label, val] of [['reader', readerId], ['hq', hqId], ['비활성', rep6InactiveId], ['미존재', 999999], ['문자', 'abc'], ['소수', '1.5'], ['0', 0], ['음수', -3], ['빈 문자열', '']]) {
      const bad = await apiCreateArticle({ title: `API author_user_id 거부 ${label}`, body: '본문', status: 'draft', author_user_id: val });
      assert.equal(bad.status, 400, `author_user_id ${label} → 400`);
      assert.equal(bad.j.error, 'invalid_author_user_id', `author_user_id ${label} error code`);
      assert.equal(dbRow('SELECT id FROM articles WHERE title=?', `API author_user_id 거부 ${label}`), undefined, `author_user_id ${label} — 기사 생성되지 않음`);
    }
    // ⑤ PATCH 로 author_user_id 변경 — 활성 계정이면 기록, reporter/email 은 비어 있을 때만 보조
    const blank = await apiCreateArticle({ title: 'API PATCH 작성자 변경 대상', body: '본문', status: 'draft' });
    assert.equal(blank.status, 201, JSON.stringify(blank.j));
    assert.equal(blank.j.article.author_user_id, null);
    const pr = await fetch(base + `/api/onjo/articles/${blank.j.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-api-key': API_KEY }, body: JSON.stringify({ author_user_id: rep5Id }) });
    const pj = await pr.json();
    assert.equal(pr.status, 200, JSON.stringify(pj));
    assert.equal(pj.article.author_user_id, rep5Id, 'PATCH 응답 author_user_id');
    row = dbRow('SELECT author_user_id, reporter, reporter_email FROM articles WHERE id=?', blank.j.id);
    assert.equal(Number(row.author_user_id), rep5Id);
    assert.equal(row.reporter, '박희숙 기자', '비어 있던 reporter 보조 · v14.94 이름만 → 기자 자동');
    assert.equal(row.reporter_email, 'goodnews@goodnews365.net', '비어 있던 reporter_email 보조');
    // 이미 적힌 reporter/reporter_email 은 PATCH 로 작성자만 바꿔도 보존
    const pr2 = await fetch(base + `/api/onjo/articles/${blank.j.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-api-key': API_KEY }, body: JSON.stringify({ author_user_id: rep3Id, reporter: '박무숙', reporter_email: 'goodnews@goodnews365.net' }) });
    assert.equal(pr2.status, 200);
    row = dbRow('SELECT author_user_id, reporter, reporter_email FROM articles WHERE id=?', blank.j.id);
    assert.equal(Number(row.author_user_id), rep3Id);
    assert.equal(row.reporter, '박무숙 기자');
    const pr3 = await fetch(base + `/api/onjo/articles/${blank.j.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-api-key': API_KEY }, body: JSON.stringify({ author_user_id: rep4Id }) });
    assert.equal(pr3.status, 200);
    row = dbRow('SELECT author_user_id, reporter, reporter_email FROM articles WHERE id=?', blank.j.id);
    assert.equal(Number(row.author_user_id), rep4Id);
    assert.equal(row.reporter, '박무숙 기자', '이미 전달된 reporter 보존');
    assert.equal(row.reporter_email, 'goodnews@goodnews365.net', '이미 전달된 reporter_email 보존');
    // PATCH 거부: reader·hq·비활성·비정수 → 400, DB 변경 없음
    for (const [label, val] of [['reader', readerId], ['hq', hqId], ['비활성', rep6InactiveId], ['문자', 'xyz']]) {
      const badP = await fetch(base + `/api/onjo/articles/${blank.j.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-api-key': API_KEY }, body: JSON.stringify({ author_user_id: val, title: '바뀌면 안 되는 제목' }) });
      const bj = await badP.json();
      assert.equal(badP.status, 400, `PATCH author_user_id ${label} → 400`);
      assert.equal(bj.error, 'invalid_author_user_id');
    }
    row = dbRow('SELECT author_user_id, title FROM articles WHERE id=?', blank.j.id);
    assert.equal(Number(row.author_user_id), rep4Id, '거부된 PATCH 로 작성자 변경 없음');
    assert.equal(row.title, 'API PATCH 작성자 변경 대상', '거부된 PATCH 로 제목 변경 없음');
    // 하위 호환: author_user_id 없이 들어온 기존 요청은 현행 이름+이메일 유일 매칭 유지(3-4c 결과 그대로)
    assert.equal(Number(dbRow('SELECT author_user_id FROM articles WHERE id=?', apiMatch.j.id).author_user_id), rep3Id);
    assert.equal(dbRow('SELECT author_user_id FROM articles WHERE id=?', apiNoName.j.id).author_user_id, null);
    // ⑥ reporter_id 별칭 — author_user_id 와 같은 의미로 검증 · 둘 다 다르면 400 conflicting_author_user_id
    const byAlias = await apiCreateArticle({ title: 'API reporter_id 별칭', body: '본문', status: 'draft', reporter_id: rep4Id });
    assert.equal(byAlias.status, 201, JSON.stringify(byAlias.j));
    assert.equal(byAlias.j.article.author_user_id, rep4Id, 'reporter_id → author_user_id 기록·반환');
    row = dbRow('SELECT author_user_id, reporter, reporter_email FROM articles WHERE id=?', byAlias.j.id);
    assert.equal(Number(row.author_user_id), rep4Id);
    assert.equal(row.reporter, '김두한 기자', 'reporter_id 별칭도 빈 reporter 보조 · v14.94 이름만 → 기자 자동');
    assert.equal(row.reporter_email, 'goodnews@goodnews365.net', 'reporter_id 별칭도 빈 reporter_email 보조');
    const sameBoth = await apiCreateArticle({ title: 'API author_user_id·reporter_id 동일', body: '본문', status: 'draft', author_user_id: rep3Id, reporter_id: String(rep3Id) });
    assert.equal(sameBoth.status, 201, JSON.stringify(sameBoth.j));
    assert.equal(sameBoth.j.article.author_user_id, rep3Id, '같은 값이면 둘 다 허용');
    const conflict = await apiCreateArticle({ title: 'API 작성자 충돌', body: '본문', status: 'draft', author_user_id: rep3Id, reporter_id: rep4Id });
    assert.equal(conflict.status, 400, JSON.stringify(conflict.j));
    assert.equal(conflict.j.error, 'conflicting_author_user_id');
    assert.equal(dbRow('SELECT id FROM articles WHERE title=?', 'API 작성자 충돌'), undefined, '충돌 시 기사 생성 없음');
    for (const [label, val] of [['reader', readerId], ['hq', hqId], ['미존재', 888888], ['비정수', 'abc']]) {
      const badAlias = await apiCreateArticle({ title: `API reporter_id 거부 ${label}`, body: '본문', status: 'draft', reporter_id: val });
      assert.equal(badAlias.status, 400, `reporter_id ${label} → 400`);
      assert.equal(badAlias.j.error, 'invalid_author_user_id');
      assert.equal(dbRow('SELECT id FROM articles WHERE title=?', `API reporter_id 거부 ${label}`), undefined);
    }
    const aliasPatch = await fetch(base + `/api/onjo/articles/${blank.j.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-api-key': API_KEY }, body: JSON.stringify({ reporter_id: rep5Id }) });
    const apj = await aliasPatch.json();
    assert.equal(aliasPatch.status, 200, JSON.stringify(apj));
    assert.equal(apj.article.author_user_id, rep5Id, 'PATCH reporter_id → author_user_id');
    const aliasConflict = await fetch(base + `/api/onjo/articles/${blank.j.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-api-key': API_KEY }, body: JSON.stringify({ author_user_id: rep3Id, reporter_id: rep4Id }) });
    assert.equal(aliasConflict.status, 400);
    assert.equal((await aliasConflict.json()).error, 'conflicting_author_user_id');
    const aliasReader = await fetch(base + `/api/onjo/articles/${blank.j.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-api-key': API_KEY }, body: JSON.stringify({ reporter_id: readerId }) });
    assert.equal(aliasReader.status, 400);
    assert.equal((await aliasReader.json()).error, 'invalid_author_user_id');
    assert.equal(Number(dbRow('SELECT author_user_id FROM articles WHERE id=?', blank.j.id).author_user_id), rep5Id, '거부된 PATCH 후에도 작성자 유지');
    const patchNameMismatch = await fetch(base + `/api/onjo/articles/${blank.j.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-api-key': API_KEY }, body: JSON.stringify({ author_user_id: rep4Id, reporter: '다른 이름' }) });
    assert.equal(patchNameMismatch.status, 400);
    assert.equal((await patchNameMismatch.json()).error, 'author_name_mismatch');
    assert.equal(Number(dbRow('SELECT author_user_id FROM articles WHERE id=?', blank.j.id).author_user_id), rep5Id, '이름 불일치 PATCH 후에도 작성자 유지');
  }

  /* ---------- 3-5) 고객사 admin: /admin/users 목록·드롭다운에서 hq 절대 제외 · hq 수정 403 ---------- */
  const adminUsers = await getPage('/admin/users', admin.cookie);
  assert.equal(adminUsers.status, 200);
  assert.ok(adminUsers.body.includes('reader1') && adminUsers.body.includes('songkh') && adminUsers.body.includes('kimcs'));
  assert.ok(!adminUsers.body.includes('hqmaster') && !adminUsers.body.includes('온조 본사 관리자') && !adminUsers.body.includes('hq@onjo.kr'), '고객사 admin 화면에 hq 계정 절대 미노출');
  assert.ok(!adminUsers.body.includes('value="hq"'), '역할 드롭다운에 hq 옵션 없음');
  assert.ok(!adminUsers.body.includes('role="hq"'), 'hq 행 없음');
  const hqEdit = await postForm(`/admin/users/${hqId}/save`, { _csrf: admin.token, role: 'reader' }, admin.cookie);
  assert.equal(hqEdit.status, 403, '고객사 admin 의 hq 계정 수정 시도 403');
  assert.equal(dbRow('SELECT role FROM users WHERE id=?', hqId).role, 'hq');
  // 자기 자신 강등 방지
  const selfDemote = await postForm(`/admin/users/${adminId}/save`, { _csrf: admin.token, role: 'reader' }, admin.cookie);
  assert.equal(selfDemote.status, 302);
  assert.equal(dbRow('SELECT role FROM users WHERE id=?', adminId).role, 'admin', '자기 자신 강등 불가');
  // 다른 관리자 역할 변경 불가 (실수 잠금 방지)
  const insAdmin2 = dbRun("INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES ('gnadmin2','x','부관리자','admin',?)", new Date().toISOString());
  const admin2Id = Number(insAdmin2.lastInsertRowid);
  await postForm(`/admin/users/${admin2Id}/save`, { _csrf: admin.token, role: 'reader' }, admin.cookie);
  assert.equal(dbRow('SELECT role FROM users WHERE id=?', admin2Id).role, 'admin', '다른 관리자 계정 보호');
  // hq 역할로 승격 시도 무시/403
  const toHq = await postForm(`/admin/users/${readerId}/save`, { _csrf: admin.token, role: 'hq' }, admin.cookie);
  assert.equal(toHq.status, 403, 'admin 은 hq 역할 부여 불가');
  assert.equal(dbRow('SELECT role FROM users WHERE id=?', readerId).role, 'reader');

  /* ---------- 3-6) 관리자 권한 부여 → 허용 → 회수 → 재차단 ---------- */
  // edit_published ON
  const grantEdit = await postForm(`/admin/users/${rep1Id}/save`, { _csrf: admin.token, role: 'reporter', perm_edit_published: '1' }, admin.cookie);
  assert.equal(grantEdit.status, 302);
  assert.deepEqual(auth.parsePermissions(dbRow('SELECT permissions FROM users WHERE id=?', rep1Id).permissions), { edit_published: true, manage_banners: false });
  const rep1Relog = await login('songkh'); // 세션 재사용도 permissions 가 매 요청 DB에서 읽히지만 확인 겸 재로그인
  const editAfter = await getPage(`/admin/articles/${articleRep1Published}/edit`, rep1Relog.cookie);
  assert.equal(editAfter.status, 200, 'edit_published ON — 출력된 본인 기사 편집 허용');
  const saveAfter = await postForm('/admin/articles/save', { _csrf: rep1Relog.token, id: String(articleRep1Published), title: '송경화 출력 기사 수정', body: '수정된 본문', status: 'draft' }, rep1Relog.cookie);
  assert.equal(saveAfter.status, 302);
  const pubAfter = dbRow('SELECT title, status, published_at FROM articles WHERE id=?', articleRep1Published);
  assert.equal(pubAfter.title, '송경화 출력 기사 수정');
  assert.equal(pubAfter.status, 'published', '출력 상태 유지 — 기자는 상태 전환 불가');
  // 여전히 타인 기사는 403
  assert.equal((await getPage(`/admin/articles/${articleRep2}/edit`, rep1Relog.cookie)).status, 403, 'edit_published ON 이어도 타인 기사 403');
  // 배너 권한 OFF 상태 그대로 403
  assert.equal((await getPage('/admin/banners', rep1Relog.cookie)).status, 403);

  // manage_banners ON
  const grantBan = await postForm(`/admin/users/${rep1Id}/save`, { _csrf: admin.token, role: 'reporter', perm_edit_published: '1', perm_manage_banners: '1' }, admin.cookie);
  assert.equal(grantBan.status, 302);
  const rep1Ban = await login('songkh');
  const dashBan = await getPage('/admin', rep1Ban.cookie);
  assert.ok(dashBan.body.includes('/admin/banners'), 'manage_banners ON — 배너 메뉴 표시');
  assert.equal((await getPage('/admin/banners', rep1Ban.cookie)).status, 200);
  assert.equal((await getPage('/admin/banners/new', rep1Ban.cookie)).status, 200);
  const bannerSave = await postForm('/admin/banners/save', { _csrf: rep1Ban.token, id: '', title: '기자 등록 배너', position: 'top', image_url: 'https://example.invalid/banner.png', active: '1', sort: '0' }, rep1Ban.cookie);
  assert.equal(bannerSave.status, 302, bannerSave.body.slice(0, 200));
  const bannerRow = dbRow("SELECT id, title FROM banners WHERE title='기자 등록 배너'");
  assert.ok(bannerRow && bannerRow.id, 'manage_banners ON — 배너 등록 허용');
  const banToggle = await postForm(`/admin/banners/${bannerRow.id}/toggle`, { _csrf: rep1Ban.token }, rep1Ban.cookie);
  assert.equal(banToggle.status, 302);
  const banDelete = await postForm(`/admin/banners/${bannerRow.id}/delete`, { _csrf: rep1Ban.token }, rep1Ban.cookie);
  assert.equal(banDelete.status, 302);
  assert.equal(dbRow('SELECT id FROM banners WHERE id=?', bannerRow.id), undefined, 'manage_banners ON — 배너 삭제 허용');
  // 배너 권한 ON 이어도 설정·회원관리·카테고리는 403
  for (const p of ['/admin/settings', '/admin/users', '/admin/categories', '/admin/reports']) assert.equal((await getPage(p, rep1Ban.cookie)).status, 403);

  // 회수 → 재차단
  await postForm(`/admin/users/${rep1Id}/save`, { _csrf: admin.token, role: 'reporter' }, admin.cookie);
  assert.deepEqual(auth.parsePermissions(dbRow('SELECT permissions FROM users WHERE id=?', rep1Id).permissions), { edit_published: false, manage_banners: false }, '체크 해제 — 권한 회수');
  const rep1Revoked = await login('songkh');
  assert.equal((await getPage(`/admin/articles/${articleRep1Published}/edit`, rep1Revoked.cookie)).status, 403, '회수 후 출력 기사 편집 재차단');
  assert.equal((await getPage('/admin/banners', rep1Revoked.cookie)).status, 403, '회수 후 배너 재차단');
  assert.equal((await postForm('/admin/banners/save', { _csrf: rep1Revoked.token, title: 'x', position: 'top', image_url: 'https://example.invalid/b.png' }, rep1Revoked.cookie)).status, 403);

  // 일반독자 → 기자 분류, 기자 → 일반독자 강등
  await postForm(`/admin/users/${readerId}/save`, { _csrf: admin.token, role: 'reporter' }, admin.cookie);
  assert.equal(dbRow('SELECT role FROM users WHERE id=?', readerId).role, 'reporter', '관리자가 독자를 기자로 분류');
  await postForm(`/admin/users/${readerId}/save`, { _csrf: admin.token, role: 'reader' }, admin.cookie);
  assert.equal(dbRow('SELECT role FROM users WHERE id=?', readerId).role, 'reader');
  assert.equal((await postForm(`/admin/users/${readerId}/save`, { _csrf: 'wrong', role: 'reporter' }, admin.cookie)).status, 302, 'CSRF 불일치 시 저장 안 됨');
  assert.equal(dbRow('SELECT role FROM users WHERE id=?', readerId).role, 'reader');

  /* ---------- 3-7) 관리자 화면 vs 온조 본사(hq) 화면 분리 ---------- */
  // 고객사 admin: 본사 전용 정보 미노출
  const adminDash = await getPage('/admin', admin.cookie);
  assert.ok(!adminDash.body.includes('온조 자동화 API'), 'admin 대시보드에 온조 자동화 API 카드 없음');
  assert.ok(!adminDash.body.includes('실제 저장 용량 조회'), 'admin 대시보드에 저장 용량 측정 링크 없음');
  assert.ok(!adminDash.body.includes('적용 중인 레이아웃'));
  assert.ok(!adminDash.body.includes('온조 본사 관리'), 'admin 사이드바에 본사 배지 없음');
  const adminSettings = await getPage('/admin/settings', admin.cookie);
  assert.equal(adminSettings.status, 200);
  assert.ok(!adminSettings.body.includes(API_KEY), 'admin 설정 화면에 API 키 값 미노출');
  assert.ok(!adminSettings.body.includes('id="apiKeyField"'), 'admin 설정 화면에 API 키 입력칸 없음');
  assert.ok(!adminSettings.body.includes('실제 저장 용량 조회'), 'admin 설정 화면에 저장 용량 측정 링크 없음');
  assert.ok(!adminSettings.body.includes('action="/admin/plan"'), 'admin 설정 화면에 플랜 변경 없음');
  assert.ok(!adminSettings.body.includes('id="type"'), 'admin 설정 화면에 레이아웃 타입 전환 없음');
  assert.equal((await getPage('/admin/type', admin.cookie)).status, 403);
  assert.equal((await postForm('/admin/plan', { _csrf: admin.token, plan: '50GB' }, admin.cookie)).status, 403);
  assert.equal((await postForm('/admin/api-key/regenerate', { _csrf: admin.token }, admin.cookie)).status, 403);
  // admin 도 회원 권한 관리는 가능
  assert.ok(adminDash.body.includes('회원관리') && adminDash.body.includes('href="/admin/users"'));

  // hq: 본사 전용 항목 모두 표시 + 온조 본사 관리 배지 + hq 계정 포함 목록
  const hqDash = await getPage('/admin', hq.cookie);
  assert.equal(hqDash.status, 200);
  assert.ok(hqDash.body.includes('온조 자동화 API'), 'hq 대시보드 — 자동화 API 카드');
  assert.ok(hqDash.body.includes('실제 저장 용량 조회'), 'hq 대시보드 — 저장 용량 측정 링크');
  assert.ok(hqDash.body.includes('온조 본사 관리'), 'hq 사이드바 — 온조 본사 관리 배지');
  const hqSettings = await getPage('/admin/settings', hq.cookie);
  assert.ok(hqSettings.body.includes(API_KEY) && hqSettings.body.includes('id="apiKeyField"'), 'hq 설정 — API 키 표시');
  assert.ok(hqSettings.body.includes('action="/admin/plan"') && hqSettings.body.includes('id="type"'));
  const hqUsers = await getPage('/admin/users', hq.cookie);
  assert.equal(hqUsers.status, 200);
  assert.ok(hqUsers.body.includes('hqmaster'), 'hq 는 본사 계정도 목록에서 확인');
  // hq 라도 자기 자신 강등 불가 · hq 계정 역할 변경 불가
  await postForm(`/admin/users/${hqId}/save`, { _csrf: hq.token, role: 'admin' }, hq.cookie);
  assert.equal(dbRow('SELECT role FROM users WHERE id=?', hqId).role, 'hq', 'hq 자기 강등 방지');

  /* ---------- 3-8) 기자 선택 목록(activeReporterUsers) — hq·reader 제외 ---------- */
  {
    const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
    const dir = store.reporterDirectory(db);
    db.close();
    assert.ok(dir.every((d) => d.role === 'reporter' || d.role === 'admin'), '기자 선택 목록은 reporter·admin 만');
    assert.ok(!dir.some((d) => d.role === 'hq' || d.role === 'reader'), 'hq·reader 절대 미포함');
    // v14.94: 회원관리에서 기자 역할로 저장할 때 이름만 있으면 'OOO 기자'로 통일되어 계정 이름이 바뀜(송경화 → 송경화 기자)
    assert.deepEqual(dir.map((d) => d.name), ['송경화 기자', '김춘수', '박무숙', '김두한', '박희숙', '굿뉴스365 편집국', '부관리자'], 'reporter(id 오름차순) → admin(id 오름차순)');
  }

  console.log('PASS permissions — reader/reporter/admin/hq 분리 · 회원가입 · 댓글 · 추가권한 ON/OFF · hq 화면 분리');
} finally {
  await new Promise((r) => server.close(r));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
