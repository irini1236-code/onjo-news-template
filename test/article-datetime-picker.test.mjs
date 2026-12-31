// v14.67: 기사 작성·수정 화면 입력·출력 일시(published_at_input) · 엠바고 해제 시각(embargo_at) 직접 설정 (3곳 공통)
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { articleSave, articlesBulk } from '../src/routes/admin.mjs';
import { kstInputToIso, isoToKstInput } from '../src/util.mjs';
import { editorPage } from '../src/views/admin.mjs';

/* ---------- 1) KST datetime-local ↔ UTC ISO 헬퍼 ---------- */
assert.equal(kstInputToIso('2026-12-31T10:09'), '2026-12-31T01:09:00.000Z', 'KST 10:09 → UTC 01:09');
assert.equal(kstInputToIso('2026-12-31 10:09'), '2026-12-31T01:09:00.000Z', '공백 구분자도 허용');
assert.equal(kstInputToIso('2026-12-31T10:09:30'), '2026-12-31T01:09:30.000Z', '초까지');
assert.equal(kstInputToIso('2027-01-01T00:00'), '2026-12-31T15:00:00.000Z', '자정 경계');
assert.equal(kstInputToIso('2026-01-01T00:30'), '2025-12-31T15:30:00.000Z', '연도 경계');
assert.equal(kstInputToIso(''), null, '빈 값 → null');
assert.equal(kstInputToIso(null), null);
assert.equal(kstInputToIso('2026-12-31'), null, '시간 없는 날짜만은 거부');
assert.equal(kstInputToIso('2026-02-31T10:00'), null, '없는 날짜(2/31) 거부');
assert.equal(kstInputToIso('2026-12-31T24:00'), null, '24:00 거부');
assert.equal(kstInputToIso('2026-12-31T10:60'), null, '60분 거부');
assert.equal(kstInputToIso('not a date'), null);
assert.equal(isoToKstInput('2026-12-31T01:09:37.000Z'), '2026-12-31T10:09', 'UTC ISO → KST datetime-local(초 버림)');
assert.equal(isoToKstInput('2026-12-31T15:00:00.000Z'), '2027-01-01T00:00', '날짜 넘어감');
assert.equal(isoToKstInput(''), '');
assert.equal(isoToKstInput(null), '');
for (const v of ['2026-12-31T10:09', '2027-01-01T00:00', '2026-01-01T00:30', '2024-02-29T23:59']) {
  assert.equal(isoToKstInput(kstInputToIso(v)), v, `왕복 보존 ${v}`);
}

/* ---------- 2) 서버 — articleSave · articlesBulk ---------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const now = '2026-12-31T00:00:00.000Z';
db.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('society','사회',1,NULL,?)").run(now);
const insUser = db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)');
const adminId = Number(insUser.run('admin', hashPassword('pw-test-123'), '관리자', 'admin@test.kr', 'admin', now).lastInsertRowid);
const repId = Number(insUser.run('reporter1', hashPassword('pw-test-123'), '기자', 'rep@test.kr', 'reporter', now).lastInsertRowid);
const adminToken = createSession(db, adminId);
const repToken = createSession(db, repId);
const tenant = { slug: 'test', db, uploadsDir: path.join(os.tmpdir(), 'onjo-dtp-test-uploads'), dbPath: ':memory:' };

const ins = db.prepare(`INSERT INTO articles (title, body, status, article_type, category_id, reporter, created_at, updated_at, published_at, embargo_at, views, source, author_user_id)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
//  id1  등록대기 — published_at 없음(created_at 2026-12-30T22:09:00Z = KST 12-31 07:09) → v14.66 폴백 확인
const id1 = Number(ins.run('초안 1', '본문', 'draft', 'news', 1, '기자', '2026-12-30T22:09:00.000Z', '2026-12-30T22:09:00.000Z', null, null, 0, 'admin', adminId).lastInsertRowid);
//  id2  이미 출력된 기사 — published_at 에 초(:37)가 있음(수정해도 초 단위 그대로 보존되어야 함)
const id2 = Number(ins.run('출력 2', '본문', 'published', 'news', 1, '기자', '2026-12-29T01:00:00.000Z', '2026-12-29T01:00:00.000Z', '2026-12-29T05:00:37.000Z', null, 0, 'admin', adminId).lastInsertRowid);
//  id3  기자가 희망 입력·출력 일시를 지정해 둔 등록대기 초안
const id3 = Number(ins.run('희망시각 초안', '본문', 'draft', 'news', 1, '기자', '2026-12-30T01:00:00.000Z', '2026-12-30T01:00:00.000Z', '2027-01-02T00:00:00.000Z', null, 0, 'admin', repId).lastInsertRowid);
//  id4  엠바고 기사
const id4 = Number(ins.run('엠바고 4', '본문', 'embargo', 'news', 1, '기자', '2026-12-29T02:00:00.000Z', '2026-12-29T02:00:00.000Z', '2027-01-05T00:00:00.000Z', '2027-01-05T00:00:00.000Z', 0, 'admin', adminId).lastInsertRowid);
//  id5  기자 희망 엠바고 시각이 저장된 등록대기 초안
const id5 = Number(ins.run('희망엠바고 초안', '본문', 'draft', 'news', 1, '기자', '2026-12-30T02:00:00.000Z', '2026-12-30T02:00:00.000Z', null, '2027-01-10T00:00:00.000Z', 0, 'admin', repId).lastInsertRowid);
//  id6  일괄 출력용 — 희망 입력·출력 일시 지정 초안
const id6 = Number(ins.run('일괄 지정 초안', '본문', 'draft', 'news', 1, '기자', '2026-12-30T03:00:00.000Z', '2026-12-30T03:00:00.000Z', '2027-02-01T00:00:00.000Z', null, 0, 'admin', repId).lastInsertRowid);
//  id7  일괄 출력용 — 지정 없음 초안 → created_at
const id7 = Number(ins.run('일괄 일반 초안', '본문', 'draft', 'news', 1, '기자', '2026-12-30T04:00:00.000Z', '2026-12-30T04:00:00.000Z', null, null, 0, 'admin', repId).lastInsertRowid);

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  req.headers.origin = req.headers.host ? `http://${req.headers.host}` : '';
  const user = getSessionUser(db, { headers: req.headers });
  const ctx = { req, res, db, tenant, user, query: u.searchParams, categories: listCategories(db), now, settings: getAllSettings(db) };
  if (req.method === 'POST' && u.pathname === '/admin/articles/save') return articleSave(ctx);
  if (req.method === 'POST' && u.pathname === '/admin/articles/bulk') return articlesBulk(ctx);
  res.writeHead(404); res.end('nf');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = async (p, fields, token = adminToken) => {
  const r = await fetch(base + p, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${token}` }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: r.headers.get('location') || '' };
};
const row = (id) => db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
const byTitle = (title) => db.prepare('SELECT * FROM articles WHERE title = ? ORDER BY id DESC').get(title);

try {
  /* A) 신규 기사 — 직접 지정한 입력·출력 일시(KST → UTC ISO)로 저장 */
  let r = await post('/admin/articles/save', { _csrf: adminToken, id: '', title: '신규 지정', body: '본문', status: 'published', published_at_input: '2027-01-02T09:00', published_at_orig: '' });
  assert.equal(r.status, 302, r.loc);
  const a = byTitle('신규 지정');
  assert.equal(a.status, 'published');
  assert.equal(a.published_at, '2027-01-02T00:00:00.000Z', '신규 기사: 지정한 KST 09:00 → UTC 00:00 저장');

  /* A2) 신규 기사 — 과거 날짜·미래 날짜 모두 허용 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: '', title: '신규 과거', body: '본문', status: 'published', published_at_input: '2025-05-01T08:30', published_at_orig: '' });
  assert.equal(r.status, 302);
  assert.equal(byTitle('신규 과거').published_at, '2025-04-30T23:30:00.000Z', '과거 시각 허용');

  /* B) 신규 기사 — 비워 두면 v14.66 자동 규칙(now) */
  const before = Date.now();
  r = await post('/admin/articles/save', { _csrf: adminToken, id: '', title: '신규 자동', body: '본문', status: 'published', published_at_input: '', published_at_orig: '' });
  assert.equal(r.status, 302);
  const autoPub = Date.parse(byTitle('신규 자동').published_at);
  assert.ok(Number.isFinite(autoPub) && autoPub >= before - 5000 && autoPub <= Date.now() + 5000, '비우면 자동 → now');

  /* C) 수정 — 입력·출력 일시를 안 건드리면(published_at_input === published_at_orig) 초 단위까지 그대로 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id2), title: '출력 2 수정', body: '본문', status: 'published', published_at_input: '2026-12-29T14:00', published_at_orig: '2026-12-29T14:00' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(id2).title, '출력 2 수정');
  assert.equal(row(id2).published_at, '2026-12-29T05:00:37.000Z', '안 건드리면 published_at 초 단위까지 그대로');

  /* C2) 수정 — published_at_input 필드 자체가 없는 예전 폼도 그대로 보존 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id2), title: '출력 2 예전폼', body: '본문', status: 'published' });
  assert.equal(r.status, 302);
  assert.equal(row(id2).published_at, '2026-12-29T05:00:37.000Z', '필드 없는 예전 클라이언트도 보존');

  /* D) 수정 — 직접 바꾸면 그 시각으로 저장 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id2), title: '출력 2 수정', body: '본문', status: 'published', published_at_input: '2026-12-29T15:30', published_at_orig: '2026-12-29T14:00' });
  assert.equal(r.status, 302);
  assert.equal(row(id2).published_at, '2026-12-29T06:30:00.000Z', '바꾼 시각(KST 15:30)으로 저장');

  /* E) 형식 오류 — 저장하지 않고 오류 안내 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id2), title: '바뀌면 안 됨', body: '본문', status: 'published', published_at_input: '2026-13-45T99:99', published_at_orig: '2026-12-29T15:30' });
  assert.equal(r.status, 302);
  assert.ok(r.loc.includes('err=1') && decodeURIComponent(r.loc.replace(/\+/g, ' ')).includes('입력·출력 일시'), r.loc);
  assert.equal(row(id2).title, '출력 2 수정', '형식 오류 시 저장 안 함');
  assert.equal(row(id2).published_at, '2026-12-29T06:30:00.000Z');

  /* F) draft → published: 지정 없으면 v14.66 최초 입력 시각(created_at) 폴백 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id1), title: '초안 1', body: '본문', status: 'published', published_at_input: '', published_at_orig: '' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(id1).status, 'published');
  assert.equal(row(id1).published_at, '2026-12-30T22:09:00.000Z', 'draft → published: created_at 유지');

  /* G) draft → published: 기자가 지정해 둔 희망 published_at 이 있으면 그 시각을 그대로 유지 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id3), title: '희망시각 초안', body: '본문', status: 'published', published_at_input: '2027-01-02T09:00', published_at_orig: '2027-01-02T09:00' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(id3).status, 'published');
  assert.equal(row(id3).published_at, '2027-01-02T00:00:00.000Z', '지정해 둔 희망 시각 존중(created_at 아님)');

  /* H) draft → published: 관리자가 이번 저장에서 published_at_input 을 바꾸면 그 시각이 우선
     v14.69: 희망 엠바고 시각이 미래인 초안은 그대로 출력이 막히므로, 해제 시각 칸을 비워 저장(명시적 해제)해 출력한다 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id5), title: '희망엠바고 초안', body: '본문', status: 'published', published_at_input: '2027-01-03T10:00', published_at_orig: '', embargo_at: '' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(id5).status, 'published');
  assert.equal(row(id5).published_at, '2027-01-03T01:00:00.000Z', '관리자가 바꾼 지정 시각 저장');
  assert.equal(row(id5).embargo_at, null, 'published 저장 시 희망 엠바고 시각 해제');

  /* I) 엠바고 예약: embargo_at 이 published_at 이 된다 · 해제 시각이 지난 엠바고는 해제(published) 시 그 시각 유지 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id4), title: '엠바고 4', body: '본문', status: 'embargo', embargo_at: '2026-12-29T07:00' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(id4).embargo_at, '2026-12-28T22:00:00.000Z');
  assert.equal(row(id4).published_at, '2026-12-28T22:00:00.000Z', '엠바고: published_at = embargo_at');
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id4), title: '엠바고 4', body: '본문', status: 'published', published_at_input: '2026-12-29T07:00', published_at_orig: '2026-12-29T07:00' });
  assert.equal(r.status, 302);
  assert.equal(row(id4).status, 'published');
  assert.equal(row(id4).published_at, '2026-12-28T22:00:00.000Z', '엠바고 → published: 해제 시각 유지');
  assert.equal(row(id4).embargo_at, null);

  /* J) 등록대기 저장은 지정한 희망 시각을 초안에 보관하고, 비우면 지운다 — v14.69: 관리자도 입력한 희망 embargo_at 을 보존 */
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id6), title: '일괄 지정 초안', body: '본문', status: 'draft', published_at_input: '2027-02-01T09:00', published_at_orig: '2027-02-01T09:00', embargo_at: '2027-02-01T09:00' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(id6).status, 'draft');
  assert.equal(row(id6).published_at, '2027-02-01T00:00:00.000Z', '초안에 희망 입력·출력 일시 보관(안 건드림)');
  assert.equal(row(id6).embargo_at, '2027-02-01T00:00:00.000Z', '관리자도 입력한 희망 엠바고 시각 보존');
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id6), title: '일괄 지정 초안', body: '본문', status: 'draft', published_at_input: '2027-01-20T18:00', published_at_orig: '2027-02-01T09:00' });
  assert.equal(r.status, 302);
  assert.equal(row(id6).published_at, '2027-01-20T09:00:00.000Z', '초안에서 희망 시각 변경');
  assert.equal(row(id6).embargo_at, '2027-02-01T00:00:00.000Z', 'embargo_at 필드가 없으면 기존 희망 시각 보존');
  // 다시 원래 지정값으로 되돌려 둔다
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id6), title: '일괄 지정 초안', body: '본문', status: 'draft', published_at_input: '2027-02-01T09:00', published_at_orig: '2027-01-20T18:00' });
  assert.equal(r.status, 302);
  assert.equal(row(id6).published_at, '2027-02-01T00:00:00.000Z');
  // 희망 엠바고 시각을 명시적으로 비워 저장 → 제거 (미래 엠바고 시각이 남으면 일괄 출력이 막힌다)
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id6), title: '일괄 지정 초안', body: '본문', status: 'draft', published_at_input: '2027-02-01T09:00', published_at_orig: '2027-02-01T09:00', embargo_at: '' });
  assert.equal(r.status, 302);
  assert.equal(row(id6).embargo_at, null, '관리자가 희망 엠바고 시각을 비우면 제거');
  assert.equal(row(id6).published_at, '2027-02-01T00:00:00.000Z', '희망 출력 시각은 유지');

  /* K) 기자(reporter) — 즉시출력 권한은 여전히 차단(상태는 draft), 희망 입력·출력 일시·희망 엠바고 시각은 저장 */
  r = await post('/admin/articles/save', { _csrf: repToken, id: '', title: '기자 새 기사', body: '본문', status: 'published', published_at_input: '2027-01-05T07:30', published_at_orig: '', embargo_at: '2027-01-05T09:00' }, repToken);
  assert.equal(r.status, 302, r.loc);
  const repRow = byTitle('기자 새 기사');
  assert.equal(repRow.status, 'draft', '기자 저장은 항상 등록대기 — 즉시출력 차단 유지');
  assert.equal(repRow.published_at, '2027-01-04T22:30:00.000Z', '기자도 희망 입력·출력 일시 저장');
  assert.equal(repRow.embargo_at, '2027-01-05T00:00:00.000Z', '기자도 희망 엠바고 해제 시각 저장');
  assert.equal(Number(repRow.author_user_id), repId);

  /* K2) 기자 — 본인 초안 수정: 희망 시각을 안 건드리면 보존, 바꾸면 반영, 상태는 draft 유지 */
  r = await post('/admin/articles/save', { _csrf: repToken, id: String(repRow.id), title: '기자 새 기사', body: '본문 수정', status: 'published', published_at_input: '2027-01-05T07:30', published_at_orig: '2027-01-05T07:30', embargo_at: '2027-01-05T09:00' }, repToken);
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(repRow.id).status, 'draft', '기자 수정 저장도 즉시출력 불가');
  assert.equal(row(repRow.id).published_at, '2027-01-04T22:30:00.000Z', '안 건드린 희망 시각 보존');
  assert.equal(row(repRow.id).embargo_at, '2027-01-05T00:00:00.000Z', '안 건드린 희망 엠바고 시각 보존');
  r = await post('/admin/articles/save', { _csrf: repToken, id: String(repRow.id), title: '기자 새 기사', body: '본문 수정', status: 'draft', published_at_input: '2027-01-06T08:00', published_at_orig: '2027-01-05T07:30', embargo_at: '2027-01-06T10:00' }, repToken);
  assert.equal(r.status, 302);
  assert.equal(row(repRow.id).published_at, '2027-01-05T23:00:00.000Z', '기자가 바꾼 희망 시각 반영');
  assert.equal(row(repRow.id).embargo_at, '2027-01-06T01:00:00.000Z', '기자가 바꾼 희망 엠바고 시각 반영');
  // 비워 저장 → 희망 시각 제거
  r = await post('/admin/articles/save', { _csrf: repToken, id: String(repRow.id), title: '기자 새 기사', body: '본문 수정', status: 'draft', published_at_input: '', published_at_orig: '2027-01-06T08:00', embargo_at: '' }, repToken);
  assert.equal(r.status, 302);
  assert.equal(row(repRow.id).published_at, null, '기자가 비우면 희망 입력·출력 일시 제거');
  assert.equal(row(repRow.id).embargo_at, null, '기자가 비우면 희망 엠바고 시각 제거');

  /* L) 관리자 — 기자 희망 엠바고 시각이 있는 초안을 등록대기로 다시 저장해도 희망 시각 보존 */
  const id8 = Number(ins.run('희망엠바고 보존', '본문', 'draft', 'news', 1, '기자', '2026-12-30T05:00:00.000Z', '2026-12-30T05:00:00.000Z', null, '2027-03-01T00:00:00.000Z', 0, 'admin', repId).lastInsertRowid);
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id8), title: '희망엠바고 보존', body: '본문', status: 'draft', embargo_at: '2027-03-01T09:00', published_at_input: '', published_at_orig: '' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(id8).status, 'draft');
  assert.equal(row(id8).embargo_at, '2027-03-01T00:00:00.000Z', '관리자가 초안 저장해도 희망 엠바고 시각 보존');
  // 엠바고 예약으로 저장 → 해제 시각이 출력 시각
  r = await post('/admin/articles/save', { _csrf: adminToken, id: String(id8), title: '희망엠바고 보존', body: '본문', status: 'embargo', embargo_at: '2027-03-01T09:00' });
  assert.equal(r.status, 302);
  assert.equal(row(id8).embargo_at, '2027-03-01T00:00:00.000Z');
  assert.equal(row(id8).published_at, '2027-03-01T00:00:00.000Z');

  /* M) 일괄 즉시출력 — 지정해 둔 희망 published_at 유지, 없으면 created_at 폴백 */
  assert.equal(row(id6).published_at, '2027-02-01T00:00:00.000Z');
  assert.equal(row(id7).published_at, null);
  r = await post('/admin/articles/bulk', { _csrf: adminToken, ids: `${id6},${id7}`, action: 'status:published' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(id6).status, 'published');
  assert.equal(row(id6).published_at, '2027-02-01T00:00:00.000Z', '일괄 출력: 지정된 희망 시각 유지');
  assert.equal(row(id7).status, 'published');
  assert.equal(row(id7).published_at, '2026-12-30T04:00:00.000Z', '일괄 출력: 지정 없으면 created_at');

  /* N) 화면 — 발행 설정 카드에 두 시간 칸이 KST 값으로 채워져 보인다 */
  const settings = getAllSettings(db);
  const categories = listCategories(db);
  const adminUser = { id: adminId, role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-admin' };
  const repUser = { id: repId, role: 'reporter', username: 'reporter1', displayName: '기자', token: 'csrf-rep', permissions: '{}' };
  const q = new URLSearchParams();
  const adminHtml = editorPage({ settings, user: adminUser, csrf: 'csrf-admin', article: row(id2), categories, isNew: false, query: q, reporterOptions: [], reporterDirectory: [], relatedItems: [] });
  assert.ok(adminHtml.includes('name="published_at_input"') && adminHtml.includes('name="published_at_orig"'), '입력·출력 일시 칸 + 원본 hidden');
  assert.ok(adminHtml.includes('type="datetime-local" name="published_at_input" id="publishedAtInput" value="2026-12-29T15:30"'), 'DB published_at → KST datetime-local 값');
  assert.ok(adminHtml.includes('name="published_at_orig" value="2026-12-29T15:30"'), 'hidden 원본값');
  assert.ok(adminHtml.includes('id="embargoField"') && adminHtml.includes('name="embargo_at"'), '엠바고 해제 시각 칸 유지');
  assert.ok(adminHtml.includes('class="status-radios status-radios-compact"'), '상태 라디오 유지');
  assert.ok(adminHtml.includes('발행 설정'), '발행 설정 카드 안');
  const publishCard = adminHtml.slice(adminHtml.indexOf('id="publishCard"'), adminHtml.indexOf('articleTypeField'));
  assert.ok(publishCard.includes('published_at_input') && publishCard.includes('embargo_at'), '두 시간 칸 모두 발행 설정 카드 안');

  const embHtml = editorPage({ settings, user: adminUser, csrf: 'csrf-admin', article: row(id8), categories, isNew: false, query: q, reporterOptions: [], reporterDirectory: [], relatedItems: [] });
  assert.ok(embHtml.includes('name="embargo_at" id="embargoAtInput" value="2027-03-01T09:00"'), '저장된 엠바고 시각이 KST 로 채워짐');
  assert.ok(embHtml.includes('id="publishedAtInput" value="2027-03-01T09:00"'), 'published_at 도 KST 로 채워짐');
  // 등록대기 초안에 희망 엠바고 시각이 있으면 관리자 화면에 안내
  const desiredNoteHtml = editorPage({ settings, user: adminUser, csrf: 'csrf-admin', article: { ...row(id5), status: 'draft', embargo_at: '2027-01-10T00:00:00.000Z' }, categories, isNew: false, query: q, reporterOptions: [], reporterDirectory: [], relatedItems: [] });
  assert.ok(desiredNoteHtml.includes('id="embargoDesiredNote"') && desiredNoteHtml.includes('희망 엠바고 해제 시각'), '희망 엠바고 시각 안내');

  const repHtml = editorPage({ settings, user: repUser, csrf: 'csrf-rep', article: row(id3), categories, isNew: false, query: q, reporterOptions: [], reporterDirectory: [], relatedItems: [] });
  assert.ok(repHtml.includes('name="published_at_input"') && repHtml.includes('name="embargo_at"'), '기자 화면에도 희망 시각 두 칸');
  assert.ok(repHtml.includes('value="2027-01-02T09:00"'), '기자 초안: 희망 입력·출력 일시가 KST 로 표시');
  assert.ok(!repHtml.includes('name="status" value="published"'), '기자 화면에 즉시출력 라디오 없음');
  assert.ok(repHtml.includes('adm-reporter-lock'), '기자 권한 안내 유지');
  const repNewHtml = editorPage({ settings, user: repUser, csrf: 'csrf-rep', article: null, categories, isNew: true, query: q, reporterOptions: [], reporterDirectory: [], relatedItems: [] });
  assert.ok(repNewHtml.includes('name="published_at_input"') && repNewHtml.includes('name="embargo_at"'), '기자 새 기사에도 희망 시각 칸');
  assert.ok(repNewHtml.includes('name="embargo_at" id="embargoAtInput" value=""'), '기자 새 기사는 엠바고 시각 기본값을 채우지 않음');

  /* O) 화면 캐시 버스터 · api.mjs 무변경 */
  const adminViewSrc = readFileSync(new URL('../src/views/admin.mjs', import.meta.url), 'utf8');
  assert.ok(adminViewSrc.includes('/assets/admin.css?v=30'), 'admin.css?v=30');
  const apiSrc = readFileSync(new URL('../src/routes/api.mjs', import.meta.url), 'utf8');
  assert.ok(!apiSrc.includes('published_at_input') && !apiSrc.includes('kstInputToIso'), 'api.mjs 는 이 기능으로 변경되지 않음');
} finally {
  server.close();
}
console.log('PASS article-datetime-picker');
