// v14.66: "최초 입력 시간으로 출력" — draft → published 전환 시 published_at = created_at (단건 저장 · 일괄 즉시출력 공통)
// v14.69: 미래 엠바고 해제 전 출력 차단 규칙에 맞춰 엠바고 예제는 해제 시각이 지난 기사로 검증한다(미래 엠바고 차단은 article-list-and-reporter-norm 에서 검증).
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { articleSave, articlesBulk } from '../src/routes/admin.mjs';

const db = new DatabaseSync(':memory:');
initSchema(db);
const now = '2026-12-31T00:00:00.000Z';
db.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('society','사회',1,NULL,?)").run(now);
db.prepare("INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)")
  .run('admin', hashPassword('pw-test-123'), '관리자', 'admin', now);
const userId = db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
const sessionToken = createSession(db, userId);
const tenant = { slug: 'test', db, uploadsDir: path.join(os.tmpdir(), 'onjo-pubat-test-uploads'), dbPath: ':memory:' };

// 기사 5건
//  A) 등록대기 초안 — 어제 입력(created_at 2026-12-30T22:09:00Z = KST 12-31 07:09? 아니, 12-30 07:09 KST), published_at 없음
//  B) 이미 출력된 기사 — created_at 과 published_at 이 다름(수동 출력 시각)
//  C) 엠바고 기사 — embargo_at = published_at = 2027-01-05T00:00:00.000Z
//  D) 등록대기 초안 — created_at 비어 있음(now 폴백 확인)
//  E) 일괄 테스트용 등록대기 초안
const ins = db.prepare(`INSERT INTO articles (title, body, status, article_type, category_id, created_at, updated_at, published_at, embargo_at, views, source)
  VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
const createdDraft = '2026-12-30T22:09:00.000Z';
const idA = Number(ins.run('초안 A', '본문', 'draft', 'news', 1, createdDraft, createdDraft, null, null, 0, 'admin').lastInsertRowid);
const idB = Number(ins.run('출력 B', '본문', 'published', 'news', 1, '2026-12-29T01:00:00.000Z', '2026-12-29T01:00:00.000Z', '2026-12-29T05:00:00.000Z', null, 0, 'admin').lastInsertRowid);
const idC = Number(ins.run('엠바고 C', '본문', 'embargo', 'news', 1, '2026-12-29T02:00:00.000Z', '2026-12-29T02:00:00.000Z', '2027-01-05T00:00:00.000Z', '2027-01-05T00:00:00.000Z', 0, 'admin').lastInsertRowid);
const idD = Number(ins.run('초안 D', '본문', 'draft', 'news', 1, '', '2026-12-29T03:00:00.000Z', null, null, 0, 'admin').lastInsertRowid);
const idE = Number(ins.run('초안 E', '본문', 'draft', 'news', 1, createdDraft, createdDraft, null, null, 0, 'admin').lastInsertRowid);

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
const post = async (p, fields) => {
  const r = await fetch(base + p, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${sessionToken}` }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: r.headers.get('location') || '' };
};
const row = (id) => db.prepare('SELECT * FROM articles WHERE id = ?').get(id);

try {
  /* 1) 단건 저장 — draft → published: published_at = created_at (어제 입력 시각 유지) */
  let r = await post('/admin/articles/save', { _csrf: sessionToken, id: String(idA), title: '초안 A', body: '본문', status: 'published' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(idA).status, 'published');
  assert.equal(row(idA).published_at, createdDraft, 'draft → published: 최초 입력 시각(created_at) 사용');

  /* 2) 이미 출력된 기사 재저장 — published_at 유지 */
  r = await post('/admin/articles/save', { _csrf: sessionToken, id: String(idB), title: '출력 B 수정', body: '본문', status: 'published' });
  assert.equal(r.status, 302);
  assert.equal(row(idB).status, 'published');
  assert.equal(row(idB).published_at, '2026-12-29T05:00:00.000Z', '이미 출력된 기사: published_at 유지');

  /* 3) 엠바고 기사 — embargo_at 규칙 유지(published_at = embargo_at), 해제 시각이 지난 엠바고는 해제(published) 후에도 그 시각 유지 */
  r = await post('/admin/articles/save', { _csrf: sessionToken, id: String(idC), title: '엠바고 C', body: '본문', status: 'embargo', embargo_at: '2026-12-29T09:00' });
  assert.equal(r.status, 302);
  assert.equal(row(idC).status, 'embargo');
  assert.equal(row(idC).embargo_at, '2026-12-29T00:00:00.000Z');
  assert.equal(row(idC).published_at, row(idC).embargo_at, '엠바고 저장: published_at = embargo_at');
  const embargoAt = row(idC).embargo_at;
  r = await post('/admin/articles/save', { _csrf: sessionToken, id: String(idC), title: '엠바고 C', body: '본문', status: 'published' });
  assert.equal(r.status, 302);
  assert.equal(row(idC).status, 'published');
  assert.equal(row(idC).published_at, embargoAt, '엠바고 → published: embargo_at 시각 유지');

  /* 4) created_at 이 비어 있으면 now 폴백 */
  const beforeD = Date.now();
  r = await post('/admin/articles/save', { _csrf: sessionToken, id: String(idD), title: '초안 D', body: '본문', status: 'published' });
  assert.equal(r.status, 302);
  const pubD = Date.parse(row(idD).published_at);
  assert.ok(Number.isFinite(pubD) && pubD >= beforeD - 5000 && pubD <= Date.now() + 5000, 'created_at 빈 값 → now 폴백');

  /* 5) 일괄 즉시출력 — draft → published: created_at · 해제 시각이 지난 엠바고 유지 · 이미 출력된 기사 유지 */
  const idC2 = Number(ins.run('엠바고 C2', '본문', 'embargo', 'news', 1, '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z', '2026-12-28T01:00:00.000Z', '2026-12-28T01:00:00.000Z', 0, 'admin').lastInsertRowid);
  const idPublished = Number(ins.run('출력 유지', '본문', 'published', 'news', 1, '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', '2026-12-20T03:00:00.000Z', null, 0, 'admin').lastInsertRowid);
  r = await post('/admin/articles/bulk', { _csrf: sessionToken, ids: `${idE},${idC2},${idPublished}`, action: 'status:published' });
  assert.equal(r.status, 302, r.loc);
  assert.equal(row(idE).status, 'published');
  assert.equal(row(idE).published_at, createdDraft, '일괄 draft → published: created_at 사용');
  assert.equal(row(idC2).status, 'published');
  assert.equal(row(idC2).published_at, '2026-12-28T01:00:00.000Z', '일괄 엠바고: embargo_at 시각 유지');
  assert.equal(row(idC2).embargo_at, null, '일괄 published: embargo_at 해제');
  assert.equal(row(idPublished).status, 'published');
  assert.equal(row(idPublished).published_at, '2026-12-20T03:00:00.000Z', '일괄 이미 출력된 기사: published_at 유지');

  /* 6) API 라우트(api.mjs)는 이 규칙으로 바뀌지 않았다 — 건드리지 않음 확인 */
  const apiSrc = (await import('node:fs')).readFileSync(new URL('../src/routes/api.mjs', import.meta.url), 'utf8');
  assert.ok(!apiSrc.includes('articleOgTitle') && !apiSrc.includes('normalizeMigratedSubtitle'), 'api.mjs 무변경');
} finally {
  server.close();
}
console.log('PASS published-at-first-input');
