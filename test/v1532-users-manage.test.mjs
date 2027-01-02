// v15.32: /admin/users — 새 계정 등록 · 비밀번호 재설정(scrypt$ 재해시 + 기존 세션 정리) · 삭제(자기 자신·마지막 admin·hq 차단)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-users-manage-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: '계정 시험 언론사' }],
}));
process.env.DATA_DIR = dataDir;
process.env.TENANT = '';
delete process.env.ONJO_HQ_BOOTSTRAP_TENANT;

const { initSchema, setSetting } = await import('../src/db.mjs');
const { hashPassword, verifyPassword, SESSION_COOKIE } = await import('../src/auth.mjs');
const { createNewsServer } = await import('../server.mjs');

const PW = 'pw-test-1234';
let hqId, adminId, admin2Id, repId, readerId;
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'site_name', '계정 시험 언론사');
  setSetting(db, 'site_type', 'classic');
  const now = new Date().toISOString();
  const ins = db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  hqId = Number(ins.run('hqmaster', hashPassword(PW), '온조 본사', 'hq@onjo.kr', 'hq', now).lastInsertRowid);
  adminId = Number(ins.run('gnadmin', hashPassword(PW), '관리자', 'admin@goodnews365.net', 'admin', now).lastInsertRowid);
  admin2Id = Number(ins.run('gnadmin2', hashPassword(PW), '부관리자', 'admin2@goodnews365.net', 'admin', now).lastInsertRowid);
  repId = Number(ins.run('oldrep', hashPassword(PW), '기존기자', 'rep@goodnews365.net', 'reporter', now).lastInsertRowid);
  readerId = Number(ins.run('reader1', hashPassword(PW), '독자하나', 'r1@example.kr', 'reader', now).lastInsertRowid);
  db.close();
}

const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function login(username, password = PW) {
  const r = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username, password }), redirect: 'manual' });
  assert.equal(r.status, 302, `login ${username}`);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { cookie, token: cookie.slice(SESSION_COOKIE.length + 1), location: r.headers.get('location') || '' };
}
async function postForm(p, fields, cookie) {
  const r = await fetch(base + p, { method: 'POST', headers: { cookie: cookie || '', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields), redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location') || '', body: await r.text() };
}
async function getPage(p, cookie) {
  const r = await fetch(base + p, { headers: cookie ? { cookie } : {}, redirect: 'manual' });
  return { status: r.status, body: await r.text(), location: r.headers.get('location') || '' };
}
function dbRow(sql, ...args) {
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  try { return db.prepare(sql).get(...args); } finally { db.close(); }
}
const hashOf = (id) => dbRow('SELECT password_hash FROM users WHERE id=?', id).password_hash;

try {
  const hq = await login('hqmaster');
  const admin = await login('gnadmin');
  const admin2 = await login('gnadmin2');
  const rep = await login('oldrep');
  const reader = await login('reader1');

  /* ---------- 1) 페이지: 새 계정 등록 폼 · 관리 열 · hq 미노출 ---------- */
  const page = await getPage('/admin/users', admin.cookie);
  assert.equal(page.status, 200);
  assert.ok(page.body.includes('action="/admin/users/new"'), '새 계정 등록 폼');
  assert.ok(page.body.includes('+ 새 계정 등록'));
  assert.ok(page.body.includes('name="username"') && page.body.includes('name="display_name"') && page.body.includes('name="email"') && page.body.includes('name="role"') && page.body.includes('name="password"'));
  assert.ok(page.body.includes('비밀번호 재설정') && page.body.includes('user-del-form'), '행별 재설정·삭제 UI');
  assert.ok(!page.body.includes('value="hq"') && !page.body.includes('hqmaster'), 'hq 역할 옵션·계정 미노출');
  const anon = await getPage('/admin/users');
  assert.ok(anon.status === 302 && anon.location.includes('/admin/login'), '비로그인 → 로그인 302');
  assert.equal((await getPage('/admin/users', rep.cookie)).status, 403, '기자 403');
  assert.equal((await getPage('/admin/users', reader.cookie)).status, 403, '일반독자 403');

  /* ---------- 2) 새 계정 등록 ---------- */
  // CSRF 불일치 → 등록 안 됨
  await postForm('/admin/users/new', { _csrf: 'wrong', username: 'newrep', display_name: '홍길동', role: 'reporter', password: 'newpass123' }, admin.cookie);
  assert.equal(dbRow("SELECT id FROM users WHERE username='newrep'"), undefined, 'CSRF 불일치 시 등록 안 됨');
  // 권한 없는 역할(hq) 거절
  const toHq = await postForm('/admin/users/new', { _csrf: admin.token, username: 'newrep', display_name: '홍길동', role: 'hq', password: 'newpass123' }, admin.cookie);
  assert.equal(toHq.status, 302);
  assert.ok(toHq.location.includes('err=1'), 'hq 역할 등록 거절');
  assert.equal(dbRow("SELECT id FROM users WHERE username='newrep'"), undefined);
  // 짧은 비밀번호 거절
  const shortPw = await postForm('/admin/users/new', { _csrf: admin.token, username: 'newrep', display_name: '홍길동', role: 'reporter', password: '123' }, admin.cookie);
  assert.ok(shortPw.location.includes('err=1'));
  // 기자/reporter·reader는 403 (POST 도)
  assert.equal((await postForm('/admin/users/new', { _csrf: rep.token, username: 'x1', role: 'reader', password: 'abcdef123' }, rep.cookie)).status, 403);
  assert.equal((await postForm('/admin/users/new', { _csrf: reader.token, username: 'x2', role: 'reader', password: 'abcdef123' }, reader.cookie)).status, 403);
  // 비로그인 POST → 302 로그인
  const anonPost = await postForm('/admin/users/new', { username: 'x3', role: 'reader', password: 'abcdef123' }, '');
  assert.equal(anonPost.status, 302);
  assert.ok(anonPost.location.includes('/admin/login'));

  // 정상 등록 (기자)
  const okCreate = await postForm('/admin/users/new', { _csrf: admin.token, username: 'newrep', display_name: '홍길동', email: 'hong@example.kr', role: 'reporter', password: 'newpass123' }, admin.cookie);
  assert.equal(okCreate.status, 302);
  assert.ok(okCreate.location.includes('/admin/users') && okCreate.location.includes('msg='), '등록 성공 메시지');
  assert.ok(!okCreate.location.includes('newpass123'), '응답에 비밀번호 원문 없음');
  const created = dbRow("SELECT * FROM users WHERE username='newrep'");
  assert.ok(created && created.role === 'reporter');
  assert.equal(created.display_name, '홍길동 기자', '기자명 통일');
  assert.equal(created.email, 'hong@example.kr');
  assert.match(created.password_hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/, 'scrypt$salt$hash');
  assert.ok(verifyPassword('newpass123', created.password_hash), '새 비밀번호로 검증');
  assert.ok(!created.password_hash.includes('newpass123'));
  // 중복 아이디 거절
  const dup = await postForm('/admin/users/new', { _csrf: admin.token, username: 'NEWREP', display_name: '중복', role: 'reader', password: 'abcdef123' }, admin.cookie);
  assert.ok(dup.location.includes('err=1'), '중복 아이디 거절');
  // 관리자 역할 계정 등록 가능(고객사 admin 도) · 일반독자 등록
  const createAdmin = await postForm('/admin/users/new', { _csrf: admin.token, username: 'newadmin', display_name: '새관리자', role: 'admin', password: 'adminpass123' }, admin.cookie);
  assert.ok(createAdmin.location.includes('msg='));
  assert.equal(dbRow("SELECT role FROM users WHERE username='newadmin'").role, 'admin');
  const createReader = await postForm('/admin/users/new', { _csrf: hq.token, username: 'newreader', display_name: '', role: 'reader', password: 'readpass123' }, hq.cookie);
  assert.ok(createReader.location.includes('msg='));
  assert.equal(dbRow("SELECT role FROM users WHERE username='newreader'").role, 'reader');

  /* ---------- 3) 비밀번호 재설정 ---------- */
  const newRepId = Number(created.id);
  const newRep = await login('newrep', 'newpass123');
  // CSRF 불일치 → 변경 없음
  const badCsrf = await postForm(`/admin/users/${newRepId}/password`, { _csrf: 'wrong', password: 'hacked123' }, admin.cookie);
  assert.equal(badCsrf.status, 302);
  assert.ok(verifyPassword('newpass123', hashOf(newRepId)), 'CSRF 불일치 시 비밀번호 유지');
  // 짧은 비밀번호 거절
  const shortReset = await postForm(`/admin/users/${newRepId}/password`, { _csrf: admin.token, password: '123' }, admin.cookie);
  assert.ok(shortReset.location.includes('err=1'));
  // 정상 재설정 → scrypt$ 재해시 + 기존 세션 정리
  const reset = await postForm(`/admin/users/${newRepId}/password`, { _csrf: admin.token, password: 'resetpass99' }, admin.cookie);
  assert.equal(reset.status, 302);
  assert.ok(reset.location.includes('msg=') && !reset.location.includes('resetpass99'), '재설정 성공 · 비밀번호 원문 미노출');
  const afterHash = hashOf(newRepId);
  assert.notEqual(afterHash, created.password_hash, '새 해시로 교체');
  assert.match(afterHash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.ok(verifyPassword('resetpass99', afterHash));
  assert.ok(!verifyPassword('newpass123', afterHash));
  assert.equal(dbRow('SELECT COUNT(*) c FROM sessions WHERE user_id=?', newRepId).c, 0, '기존 세션 행 모두 정리');
  const oldSession = await getPage('/admin', newRep.cookie);
  assert.ok(oldSession.status === 302 && oldSession.location.includes('/admin/login'), '이전 세션 무효');
  const relog = await login('newrep', 'resetpass99');
  assert.equal((await getPage('/admin', relog.cookie)).status, 200, '새 비밀번호 로그인 성공');
  // 보호: 본인·다른 admin(고객사 admin)·hq 재설정 불가
  const adminHashBefore = hashOf(adminId);
  const admin2HashBefore = hashOf(admin2Id);
  const selfReset = await postForm(`/admin/users/${adminId}/password`, { _csrf: admin.token, password: 'whatever123' }, admin.cookie);
  assert.ok(selfReset.location.includes('err=1'));
  assert.equal(hashOf(adminId), adminHashBefore, '본인 비밀번호 재설정 차단');
  // 다른 관리자 계정의 비밀번호 재설정은 관리자(admin)도 가능(역할 변경만 본사 전용 · 자기 자신·hq·마지막 admin 은 보호)
  const otherAdmin = await postForm(`/admin/users/${admin2Id}/password`, { _csrf: admin.token, password: 'other-admin-pass-7' }, admin.cookie);
  assert.ok(otherAdmin.location.includes('msg='), '다른 admin 계정 비밀번호 재설정 허용');
  assert.ok(verifyPassword('other-admin-pass-7', hashOf(admin2Id)), '다른 admin 새 비밀번호 저장');
  assert.notEqual(hashOf(admin2Id), admin2HashBefore);
  const hqHashBefore = hashOf(hqId);
  const hqReset = await postForm(`/admin/users/${adminId}/password`, { _csrf: hq.token, password: 'adminnewpass1' }, hq.cookie);
  assert.ok(hqReset.location.includes('msg='), '본사(hq)는 admin 비밀번호 재설정 가능');
  assert.ok(verifyPassword('adminnewpass1', hashOf(adminId)));
  assert.notEqual(hashOf(adminId), adminHashBefore);
  const loginAgain = await login('gnadmin', 'adminnewpass1');
  const aCookie = loginAgain.cookie; const aToken = loginAgain.token;
  const hqSelfReset = await postForm(`/admin/users/${hqId}/password`, { _csrf: hq.token, password: 'whatever123' }, hq.cookie);
  assert.ok(hqSelfReset.location.includes('err=1'));
  assert.equal(hashOf(hqId), hqHashBefore);
  // admin 계정에서 hq 재설정 시도도 차단
  const adminToHq = await postForm(`/admin/users/${hqId}/password`, { _csrf: aToken, password: 'whatever123' }, aCookie);
  assert.ok(adminToHq.location.includes('err=1'));
  // 기자·독자는 재설정 POST 403
  assert.equal((await postForm(`/admin/users/${newRepId}/password`, { _csrf: rep.token, password: 'whatever123' }, rep.cookie)).status, 403);
  assert.equal((await postForm(`/admin/users/${newRepId}/password`, { _csrf: reader.token, password: 'whatever123' }, reader.cookie)).status, 403);

  /* ---------- 4) 삭제 ---------- */
  // CSRF 불일치 → 삭제 안 됨
  await postForm(`/admin/users/${newRepId}/delete`, { _csrf: 'wrong' }, aCookie);
  assert.ok(dbRow('SELECT id FROM users WHERE id=?', newRepId), 'CSRF 불일치 시 삭제 안 됨');
  // 보호: 자기 자신·다른 admin·hq·마지막 admin
  const selfDel = await postForm(`/admin/users/${adminId}/delete`, { _csrf: aToken }, aCookie);
  assert.ok(selfDel.location.includes('err=1'));
  assert.ok(dbRow('SELECT id FROM users WHERE id=?', adminId), '본인 계정 삭제 차단');
  // 다른 관리자 계정 삭제는 다른 관리자가 남아 있으면 가능(마지막 admin·본인·hq 는 차단)
  const otherAdminDel = await postForm(`/admin/users/${admin2Id}/delete`, { _csrf: aToken }, aCookie);
  assert.ok(otherAdminDel.location.includes('msg='), '다른 admin 계정 삭제 허용(관리자 남아 있음)');
  assert.equal(dbRow('SELECT id FROM users WHERE id=?', admin2Id), undefined);
  const hqDel = await postForm(`/admin/users/${hqId}/delete`, { _csrf: hq.token }, hq.cookie);
  assert.ok(hqDel.location.includes('err=1'));
  assert.ok(dbRow('SELECT id FROM users WHERE id=?', hqId), 'hq 계정 삭제 차단');
  // 정상 삭제: 기자 계정 → users·sessions 모두 정리
  const delRep = await postForm(`/admin/users/${newRepId}/delete`, { _csrf: aToken }, aCookie);
  assert.equal(delRep.status, 302);
  assert.ok(delRep.location.includes('msg='), '삭제 성공 메시지');
  assert.equal(dbRow('SELECT id FROM users WHERE id=?', newRepId), undefined, 'users 행 삭제');
  assert.equal(dbRow('SELECT COUNT(*) c FROM sessions WHERE user_id=?', newRepId).c, 0, '세션 정리');
  assert.ok((await getPage('/admin', relog.cookie)).status === 302, '삭제된 계정 세션 무효');
  // 새관리자(newadmin, admin)도 삭제 → 남은 admin 은 gnadmin 1명뿐 → '마지막 admin' 은 hq 도 삭제 차단
  const newAdminRow = dbRow("SELECT id FROM users WHERE username='newadmin'");
  const delNewAdmin = await postForm(`/admin/users/${newAdminRow.id}/delete`, { _csrf: aToken }, aCookie);
  assert.ok(delNewAdmin.location.includes('msg='), '남은 다른 관리자 삭제 가능');
  assert.equal(dbRow('SELECT id FROM users WHERE id=?', newAdminRow.id), undefined);
  const delLastAdmin = await postForm(`/admin/users/${adminId}/delete`, { _csrf: hq.token }, hq.cookie);
  assert.ok(delLastAdmin.location.includes('err=1'), '마지막 admin 삭제 차단');
  assert.ok(dbRow('SELECT id FROM users WHERE id=?', adminId), '마지막 admin 유지');
  // 일반독자 삭제는 가능
  const delReader = await postForm(`/admin/users/${readerId}/delete`, { _csrf: hq.token }, hq.cookie);
  assert.ok(delReader.location.includes('msg='));
  assert.equal(dbRow('SELECT id FROM users WHERE id=?', readerId), undefined);
  // 기자·독자 삭제 POST 403
  assert.equal((await postForm(`/admin/users/${readerId}/delete`, { _csrf: rep.token }, rep.cookie)).status, 403);
  assert.equal((await postForm(`/admin/users/${hqId}/delete`, { _csrf: reader.token }, reader.cookie)).status, 302, '삭제된 계정의 세션은 로그인으로 이동');
  const stillReader = await login('newreader', 'readpass123');
  assert.equal((await postForm(`/admin/users/${hqId}/delete`, { _csrf: stillReader.token }, stillReader.cookie)).status, 403, '일반독자 403');

  console.log('v15.32 users manage test PASS');
} finally {
  await new Promise((r) => server.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
}
