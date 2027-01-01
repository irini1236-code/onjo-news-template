// v14.56: 3곳 공통 보안 보완 — ① 미등록 도메인(Host) 차단 ② GET /api/onjo/reporters (현직 기자 동기화)
//   ③ 고객사별 R2 경로 분리(tenants/<tenant_id>/…) · 교차 tenant 참조/삭제/프록시 403
//   ④ 등록대기·엠바고 사진 비공개 보관 → 인증(관리자·기자 세션 / X-API-Key)만 접근 → 출력(published·엠바고 해제) 시 공개 경로로 승격
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAHgAAABQCAIAAABd+SbeAAAAzUlEQVR4nO3QQRHAIADAMEDI3vhXgaypWHksUdDrPM8efG/dDvgLoyNGR4yOGB0xOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0wOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4yOGB0wOmJ0xOiI0RGjI0ZHjI4YHTE6YnTE6IjREaMjRkeMjhgdMTpidMToiNERoyNGR4wOmJ05AW0ugGu6e5rKAAAAABJRU5ErkJggg==';
const PNG = Buffer.from(PNG_B64, 'base64');
const PNG_B64_2 = PNG_B64;

/* ---------------------------------- 1) host-guard 단위 ---------------------------------- */
const guard = await import('../src/host-guard.mjs');
{
  const tenant = { slug: 'fixture', meta: {} };
  const registry = { tenants: [{ slug: 'fixture', domain: 'fixture.test' }] };
  const local = { NODE_ENV: 'test' };
  assert.equal(guard.normalizeHostValue('www.Fixture.test:8080'), 'fixture.test');
  assert.equal(guard.normalizeHostValue('[::1]:3000'), '::1');
  assert.equal(guard.normalizeHostValue('Fixture.TEST.'), 'fixture.test');
  assert.equal(guard.isDeployedEnv(local), false);
  assert.equal(guard.isDeployedEnv({ RAILWAY_ENVIRONMENT: 'production' }), true);

  const ok = (hostHeader, reqPath = '/', env = local, extra = {}) => guard.checkHostAllowed({ hostHeader, path: reqPath, tenant, registry, env, ...extra });
  // 등록 도메인 · www · 하위 도메인 · 로컬(비배포)
  for (const h of ['fixture.test', 'www.fixture.test', 'm.fixture.test', 'localhost:3100', '127.0.0.1:3100', '[::1]:3100', '0.0.0.0']) {
    assert.equal(ok(h).allowed, true, `allow ${h}`);
  }
  // 미등록 외부 도메인 차단
  for (const h of ['evil.example.com', 'fixture.test.evil.com', 'google.com', 'www.goodnews365.net']) {
    assert.equal(ok(h).allowed, false, `block ${h}`);
    assert.equal(ok(h).reason, 'unregistered-host', `reason ${h}`);
  }
  // 빈 Host 허용(내부 호출)
  assert.equal(ok('').allowed, true);

  // ALLOWED_HOSTS (쉼표 · 와일드카드 · 하위 도메인) + SITE_URL
  const env2 = { NODE_ENV: 'test', ALLOWED_HOSTS: 'extra.example.kr, *.wild.example.kr,https://www.four.example.kr/', SITE_URL: 'https://www.fixture.test' };
  assert.equal(ok('extra.example.kr', '/', env2).allowed, true);
  assert.equal(ok('www.extra.example.kr', '/', env2).allowed, true, '등록 호스트의 하위 도메인');
  assert.equal(ok('a.wild.example.kr', '/', env2).allowed, true);
  assert.equal(ok('wild.example.kr', '/', env2).allowed, true);
  assert.equal(ok('notwild.example.kr', '/', env2).allowed, false);
  assert.equal(ok('four.example.kr', '/', env2).allowed, true);

  // 운영(Railway) 환경 — loopback 은 /api/health 만, up.railway.app 은 이 서비스 주소·헬스체크만
  const prod = { NODE_ENV: 'production', RAILWAY_ENVIRONMENT: 'production', RAILWAY_SERVICE_NAME: 'goodnews365-onjo', RAILWAY_PUBLIC_DOMAIN: 'goodnews365.net', SITE_URL: 'https://www.goodnews365.net', RAILWAY_PRIVATE_DOMAIN: 'goodnews365-onjo.railway.internal' };
  for (const h of ['goodnews365.net', 'www.goodnews365.net', 'goodnews365-onjo-production.up.railway.app', 'goodnews365-onjo.up.railway.app']) {
    assert.equal(ok(h, '/', prod).allowed, true, `prod allow ${h}`);
    assert.equal(ok(h, '/api/health', prod).allowed, true, `prod health ${h}`);
  }
  assert.equal(ok('127.0.0.1:8080', '/api/health', prod).allowed, true, 'Docker HEALTHCHECK loopback');
  assert.equal(ok('localhost:8080', '/api/health', prod).allowed, true);
  assert.equal(ok('goodnews365-onjo.railway.internal', '/api/health', prod).allowed, true);
  assert.equal(ok('127.0.0.1:8080', '/', prod).allowed, false, '운영에서 loopback 일반 경로는 차단');
  assert.equal(ok('goodnews365-onjo.railway.internal', '/', prod).allowed, false);
  assert.equal(ok('someone-else.up.railway.app', '/', prod).allowed, false, '다른 서비스의 Railway 주소');
  assert.equal(ok('someone-else.up.railway.app', '/api/health', prod).allowed, true, 'Railway 헬스체크');
  assert.equal(ok('evil.example.com', '/api/health', prod).allowed, false, '헬스체크라도 미등록 외부 도메인은 차단');
  // DB 설정(settings.domain/site_url)으로 넘어온 도메인도 허용
  assert.equal(ok('db-domain.kr', '/', prod, { extraHosts: ['db-domain.kr'] }).allowed, true);
}

/* ---------------------------------- 2) uploads 보안 헬퍼 단위 ---------------------------------- */
const uploads = await import('../src/uploads.mjs');
{
  const tenant = { slug: 'fixture', dir: '/tmp/fixture-tenant', uploadsDir: '/tmp/fixture-tenant/uploads' };
  assert.equal(uploads.tenantSlugOf(tenant), 'fixture');
  assert.throws(() => uploads.tenantSlugOf({ slug: '../evil' }));
  assert.equal(uploads.tenantObjectPath(tenant, 'uploads/2026/12/a.webp'), 'tenants/fixture/uploads/2026/12/a.webp');
  assert.throws(() => uploads.tenantObjectPath(tenant, '../other/a.webp'));
  const cfg = { keyPrefix: 'gn365' };
  assert.equal(uploads.tenantR2Key(tenant, 'uploads/2026/12/a.webp', cfg), 'gn365/tenants/fixture/uploads/2026/12/a.webp');
  assert.equal(uploads.tenantR2Key(tenant, 'uploads/2026/12/a.webp', { keyPrefix: '' }), 'tenants/fixture/uploads/2026/12/a.webp');
  // 다른 고객사 경로 판별
  assert.equal(uploads.foreignTenantId(tenant, 'https://media.onjo.kr/gn365/tenants/fixture/uploads/2026/12/a.webp'), '');
  assert.equal(uploads.foreignTenantId(tenant, 'https://media.onjo.kr/gn365/tenants/sisapick/uploads/2026/12/a.webp'), 'sisapick');
  assert.equal(uploads.foreignTenantId(tenant, '/gn365/tenants/other/uploads/x.webp'), 'other');
  assert.equal(uploads.foreignTenantId(tenant, 'gn365/tenants/fixture/uploads/2026/12/a.webp'), '');
  // 키 소유권
  assert.equal(uploads.tenantOwnsR2Key(tenant, 'gn365/tenants/fixture/uploads/2026/12/a.webp', cfg), true);
  assert.equal(uploads.tenantOwnsR2Key(tenant, 'gn365/tenants/sisapick/uploads/2026/12/a.webp', cfg), false);
  assert.equal(uploads.tenantOwnsR2Key(tenant, 'sisapick/tenants/fixture/uploads/2026/12/a.webp', cfg), false, '다른 keyPrefix');
  assert.equal(uploads.tenantOwnsR2Key(tenant, 'gn365/uploads/2026/12/a.webp', cfg), true, '이전 형식(같은 keyPrefix = 같은 고객사)');
  assert.equal(uploads.tenantOwnsR2Key(tenant, 'gn365/data/editor/a.webp', cfg), true);
  assert.equal(uploads.tenantOwnsR2Key(tenant, 'gn365/tenants/sisapick/uploads/x.webp', { keyPrefix: '' }), false, '접두사 빈 키에서도 다른 고객사 차단');
  // 비공개 URL 판별
  assert.equal(uploads.isPrivateMediaUrl('/api/onjo/private-media/abc-123.webp'), true);
  assert.equal(uploads.isPrivateMediaUrl('https://www.goodnews365.net/api/onjo/private-media/abc-123.webp'), true);
  assert.equal(uploads.privateMediaName('https://www.goodnews365.net/api/onjo/private-media/abc-123.webp'), 'abc-123.webp');
  assert.equal(uploads.isPrivateMediaUrl('https://media.onjo.kr/goodnews365/tenants/goodnews365/uploads/2026/12/a.webp'), false);
  assert.equal(uploads.isPrivateMediaUrl('/uploads/202612/a.webp'), false);
  assert.equal(uploads.privateMediaName('/api/onjo/private-media/../site.db'), '');
  assert.equal(uploads.privateMediaFile(tenant, '../site.db'), null);
  assert.equal(uploads.privateMediaFile(tenant, 'abc.webp'), path.join('/tmp/fixture-tenant', 'private-media', 'abc.webp'));
}

/* ---------------------------------- 3) 서버 통합 ---------------------------------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-tenant-sec-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
const uploadsDir = path.join(tenantDir, 'uploads');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: '보안 시험 언론사' }],
}));
process.env.DATA_DIR = dataDir;
process.env.TENANT = '';
process.env.NODE_ENV = 'test';
for (const k of ['RAILWAY_ENVIRONMENT', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_ENVIRONMENT_NAME', 'RAILWAY_PROJECT_ID', 'RAILWAY_PUBLIC_DOMAIN', 'RAILWAY_STATIC_URL', 'RAILWAY_PRIVATE_DOMAIN', 'RAILWAY_SERVICE_NAME', 'SITE_URL', 'ALLOWED_HOSTS', 'ONJO_ALLOWED_HOSTS', 'ONJO_HQ_BOOTSTRAP_TENANT']) delete process.env[k];
for (const k of ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_BASE_URL', 'R2_KEY_PREFIX']) delete process.env[k];

const { initSchema, setSetting } = await import('../src/db.mjs');
const { hashPassword, SESSION_COOKIE } = await import('../src/auth.mjs');
const { createNewsServer } = await import('../server.mjs');

const API_KEY = 'fixture-tenant-key';
const PW = 'pw-test-1234';
let adminId, rep1Id, rep2Id, readerId, hqId, inactiveId;
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'api_key', API_KEY);
  setSetting(db, 'site_name', '보안 시험 언론사');
  setSetting(db, 'site_type', 'classic');
  setSetting(db, 'domain', 'fixture.test');
  db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run('news', '뉴스', 1, null, new Date().toISOString());
  // 비활성 계정 시험용 컬럼(실제 스키마에는 아직 active 계열 컬럼이 없음 — 있으면 반드시 제외해야 한다)
  db.exec('ALTER TABLE users ADD COLUMN active INTEGER DEFAULT 1');
  const ins = db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at, active) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const now = new Date().toISOString();
  adminId = Number(ins.run('gnadmin', hashPassword(PW), '굿뉴스365 편집국', 'admin@goodnews365.net', 'admin', now, 1).lastInsertRowid);
  rep1Id = Number(ins.run('songkh', hashPassword(PW), '송경화', 'song@goodnews365.net', 'reporter', now, 1).lastInsertRowid);
  rep2Id = Number(ins.run('kimcs', hashPassword(PW), '김춘수', 'kim@goodnews365.net', 'reporter', now, 1).lastInsertRowid);
  inactiveId = Number(ins.run('leaver', hashPassword(PW), '퇴사기자', 'leaver@goodnews365.net', 'reporter', now, 0).lastInsertRowid);
  readerId = Number(ins.run('reader1', hashPassword(PW), '일반독자', 'reader@example.kr', 'reader', now, 1).lastInsertRowid);
  hqId = Number(ins.run('hqmaster', hashPassword(PW), '온조 본사 관리자', 'hq@onjo.kr', 'hq', now, 1).lastInsertRowid);
  db.close();
}

const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const nativeFetch = globalThis.fetch;

async function api(method, p, { key = API_KEY, json } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (key) headers['x-api-key'] = key;
  const r = await nativeFetch(base + p, { method, headers, ...(json === undefined ? {} : { body: JSON.stringify(json) }) });
  let j = null; const text = await r.text(); try { j = JSON.parse(text); } catch { /* ignore */ }
  return { status: r.status, j, text, headers: r.headers };
}
function hostReq(host, p, method = 'GET') {
  return new Promise((resolve, reject) => {
    const q = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: host } }, (res) => {
      let body = ''; res.setEncoding('utf8');
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    q.on('error', reject); q.end();
  });
}
async function login(username, password = PW) {
  const r = await nativeFetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username, password }), redirect: 'manual' });
  assert.equal(r.status, 302, `login ${username}`);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { cookie, token: cookie.slice(SESSION_COOKIE.length + 1) };
}
async function postForm(p, fields, cookie) {
  const r = await nativeFetch(base + p, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', Origin: base, Referer: base + '/admin' }, body: new URLSearchParams(fields), redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location') || '', body: await r.text() };
}
function dbRow(sql, ...args) {
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  try { return db.prepare(sql).get(...args); } finally { db.close(); }
}
function dbRun(sql, ...args) {
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  try { return db.prepare(sql).run(...args); } finally { db.close(); }
}
const privatePathOf = (url) => new URL(url, base).pathname;

let mockFetch = null;
let r2Calls = [];
let imageFetchCalls = [];
let imageFetchHook = null;
const realFetch = nativeFetch;
globalThis.fetch = async (url, opts) => {
  if (mockFetch && String(url).startsWith('https://storage.example.invalid/')) { r2Calls.push({ url: String(url), method: opts?.method || 'GET' }); return new Response('', { status: 200, headers: { etag: 'mock' } }); }
  if (mockFetch === 'image' && String(url).startsWith('https://93.184.216.34/')) { imageFetchCalls.push(String(url)); if (imageFetchHook) { const h = imageFetchHook; imageFetchHook = null; h(String(url)); } return new Response(PNG, { status: 200, headers: { 'Content-Type': 'image/png' } }); }
  return realFetch(url, opts);
};

try {
  /* ---- A) 미등록 도메인(Host) 차단 ---- */
  {
    const blockedHtml = await hostReq('evil.example.com', '/');
    assert.equal(blockedHtml.status, 403, '미등록 도메인 HTML 403');
    assert.ok(blockedHtml.body.includes('차단'), '차단 안내');
    const blockedApi = await hostReq('evil.example.com', '/api/health');
    assert.equal(blockedApi.status, 403, '미등록 도메인 API 403');
    assert.equal(JSON.parse(blockedApi.body).error, 'host_not_allowed');
    assert.equal((await hostReq('fixture.test.evil.com', '/api/onjo/reporters')).status, 403);
    // 등록 도메인·www·하위 도메인·로컬은 정상
    for (const h of ['fixture.test', 'www.fixture.test', 'm.fixture.test']) {
      const r = await hostReq(h, '/api/health');
      assert.equal(r.status, 200, `등록 도메인 ${h} 200`);
      assert.equal(JSON.parse(r.body).tenant.slug, 'fixture');
    }
    const home = await hostReq('www.fixture.test', '/');
    assert.equal(home.status, 200, '등록 도메인 홈 200');
    assert.equal((await hostReq('127.0.0.1:' + port, '/api/health')).status, 200, '로컬 헬스체크');
  }

  /* ---- B) GET /api/onjo/reporters ---- */
  {
    const noKey = await api('GET', '/api/onjo/reporters', { key: '' });
    assert.equal(noKey.status, 401, '키 없음 401');
    const wrongKey = await api('GET', '/api/onjo/reporters', { key: 'another-site-key' });
    assert.ok([401, 403].includes(wrongKey.status), '틀린 키 401/403');
    const r = await api('GET', '/api/onjo/reporters');
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(Object.keys(r.j), ['tenant_id', 'reporters'], '응답은 tenant_id·reporters 만');
    assert.equal(r.j.tenant_id, 'fixture');
    // reporter(id 오름차순) → admin · reader/hq/비활성 제외
    assert.deepEqual(r.j.reporters.map((x) => [x.name, x.role]), [
      ['송경화', 'reporter'], ['김춘수', 'reporter'], ['굿뉴스365 편집국', 'admin'],
    ]);
    assert.deepEqual(r.j.reporters.map((x) => x.id), [rep1Id, rep2Id, adminId]);
    for (const item of r.j.reporters) {
      assert.deepEqual(Object.keys(item), ['id', 'name', 'email', 'role'], '민감 필드 없음');
      assert.equal(typeof item.id, 'number');
    }
    assert.equal(r.j.reporters[0].email, 'song@goodnews365.net');
    assert.ok(!r.text.includes('password'), '비밀번호 해시 없음');
    assert.ok(!r.text.includes('scrypt$'), '해시 값 없음');
    assert.ok(!r.text.includes('reader@example.kr') && !r.text.includes('hq@onjo.kr'), 'reader·hq 미포함');
    assert.ok(!r.text.includes('퇴사기자'), '비활성 계정 미포함');
    const post = await api('POST', '/api/onjo/reporters', { json: {} });
    assert.equal(post.status, 405, 'POST 405');
    const head = await nativeFetch(base + '/api/onjo/reporters', { method: 'HEAD', headers: { 'x-api-key': API_KEY } });
    assert.equal(head.status, 200, 'HEAD 200');
    // Cross-site: 다른 사이트(테넌트) DB 에는 이 키가 통하지 않아야 한다(다른 테넌트는 별도 서버·별도 키)
    assert.equal(dbRow('SELECT value FROM settings WHERE key=?', 'api_key').value, API_KEY);
  }

  /* ---- C) 고객사별 R2 경로 분리 (mock R2 어댑터) ---- */
  {
    Object.assign(process.env, {
      R2_ENDPOINT: 'https://storage.example.invalid', R2_BUCKET: 'onjo-media', R2_ACCESS_KEY_ID: 'fixture-key', R2_SECRET_ACCESS_KEY: 'fixture-secret',
      R2_PUBLIC_BASE_URL: 'https://media.onjo.kr/gn365', R2_KEY_PREFIX: 'gn365',
    });
    mockFetch = true; r2Calls = [];
    const tenantObj = { slug: 'fixture', dir: tenantDir, uploadsDir };
    const saved = await uploads.saveMedia(tenantObj, PNG, { allowed: ['jpg', 'png', 'gif', 'webp'] });
    assert.equal(saved.storage, 'r2');
    assert.match(saved.r2Key, /^gn365\/tenants\/fixture\/uploads\/\d{4}\/\d{2}\/[a-z0-9-]+\.webp$/, saved.r2Key);
    assert.equal(saved.url, `https://media.onjo.kr/gn365/${saved.r2Key.slice('gn365/'.length)}`);
    assert.equal(saved.url.includes('/tenants/fixture/'), true, '공개 URL 에도 고객사 경로');
    assert.ok(r2Calls[0].url.includes('/onjo-media/gn365/tenants/fixture/uploads/'), r2Calls[0].url);

    // 공개(published) 기사 사진은 R2 공개 경로(tenants/fixture)로 올라간다
    const pub = await api('POST', '/api/onjo/articles', { json: {
      external_id: 'onjo-' + '1'.repeat(64), title: '공개 기사 사진', body: '본문입니다.', status: 'published',
      image_base64: PNG_B64,
    } });
    assert.equal(pub.status, 201, pub.text);
    assert.match(pub.j.article.image, /^https:\/\/media\.onjo\.kr\/gn365\/tenants\/fixture\/uploads\/\d{4}\/\d{2}\/[a-z0-9-]+\.webp$/, pub.j.article.image);
    assert.ok(r2Calls.some((c) => c.url.includes('/onjo-media/gn365/tenants/fixture/uploads/')));

    // 다른 고객사의 media 경로 참조 → 403 (생성 · 수정 · 사진방 · 프록시)
    const foreignUrl = 'https://media.onjo.kr/gn365/tenants/sisapick/uploads/2026/12/other.webp';
    const fCreate = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + '2'.repeat(64), title: '교차 참조', body: '본문입니다.', status: 'published', image_url: foreignUrl } });
    assert.equal(fCreate.status, 403, fCreate.text);
    assert.equal(fCreate.j.error, 'forbidden_tenant_media');
    // 자기 고객사 경로 참조는 허용
    const ownCreate = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + '3'.repeat(64), title: '자사 경로', body: '본문입니다.', status: 'published', image_url: saved.url } });
    assert.equal(ownCreate.status, 201, ownCreate.text);
    assert.equal(ownCreate.j.article.image, saved.url);

    const adminSession = await login('gnadmin');
    const proxyForeign = await nativeFetch(`${base}/admin/image-proxy?url=${encodeURIComponent(foreignUrl)}`, { headers: { cookie: adminSession.cookie } });
    assert.equal(proxyForeign.status, 403, 'image-proxy 교차 경로 403');
    const patchForeign = await api('PATCH', `/api/onjo/articles/${ownCreate.j.id}`, { json: { image_url: foreignUrl } });
    assert.equal(patchForeign.status, 403, '기사 수정 교차 참조 403');
    const mediaForeign = await api('POST', '/api/media-library', { json: { title: '교차 사진', image_url: foreignUrl } });
    assert.equal(mediaForeign.status, 403, '사진방 교차 참조 403');

    // 사진방 삭제(purge) — 다른 고객사의 r2_key 는 403, 자기 고객사 키는 허용
    const nowIso = new Date().toISOString();
    dbRun("INSERT INTO media_library (title, category, keywords, url, r2_key, storage, created_at) VALUES (?,?,?,?,?,?,?)", '타사 사진', '기타', '', foreignUrl, 'gn365/tenants/sisapick/uploads/2026/12/other.webp', 'r2', nowIso);
    const foreignId = dbRow('SELECT id FROM media_library WHERE title=?', '타사 사진').id;
    const delForeign = await postForm(`/admin/media/${foreignId}/delete`, { _csrf: adminSession.token, purge: '1' }, adminSession.cookie);
    assert.equal(delForeign.status, 403, '타 고객사 r2_key 삭제 403');
    assert.ok(dbRow('SELECT id FROM media_library WHERE id=?', foreignId), '차단 시 행도 그대로');
    assert.ok(!r2Calls.some((c) => c.method === 'DELETE'), '타 고객사 키는 R2 삭제 호출 없음');
    dbRun("INSERT INTO media_library (title, category, keywords, url, r2_key, storage, created_at) VALUES (?,?,?,?,?,?,?)", '자사 사진', '기타', '', saved.url, saved.r2Key, 'r2', nowIso);
    const ownId = dbRow('SELECT id FROM media_library WHERE title=?', '자사 사진').id;
    const delOwn = await postForm(`/admin/media/${ownId}/delete`, { _csrf: adminSession.token, purge: '1' }, adminSession.cookie);
    assert.equal(delOwn.status, 302, '자사 r2_key 삭제 허용');
    assert.ok(r2Calls.some((c) => c.method === 'DELETE' && c.url.includes('/onjo-media/gn365/tenants/fixture/uploads/')), '자사 키 R2 삭제 호출');
    mockFetch = null;
    for (const k of ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_BASE_URL', 'R2_KEY_PREFIX']) delete process.env[k];
  }

  /* ---- D) 비공개(등록대기·엠바고) 사진: 인증 접근 · 공개 승격 ---- */
  {
    // 1) 등록대기(draft) 기사 + 사진 → 비공개 보관 (R2·공개 uploads 어디에도 없음)
    const draft = await api('POST', '/api/onjo/articles', { json: {
      external_id: 'onjo-' + '4'.repeat(64), title: '등록대기 사진 기사', body: '본문입니다.', status: 'draft',
      image_base64: PNG_B64, image_caption: '설명', image_credit: '기관', image_alt: '대체문구',
    } });
    assert.equal(draft.status, 201, draft.text);
    const draftId = draft.j.id;
    const privUrl = draft.j.article.image;
    assert.ok(privUrl.includes('/api/onjo/private-media/'), '비공개 라우트 URL: ' + privUrl);
    const privName = uploads.privateMediaName(privUrl);
    assert.ok(privName && privName.endsWith('.webp'), privName);
    const privFile = path.join(tenantDir, 'private-media', privName);
    assert.ok(fs.existsSync(privFile), 'private-media 폴더에 저장');
    assert.equal(fs.existsSync(path.join(uploadsDir, 'private-media', privName)), false);
    assert.equal(fs.existsSync(path.join(uploadsDir, '202612', privName)), false);
    // 공개 정적 경로로는 받을 수 없다
    assert.equal((await nativeFetch(`${base}/uploads/private-media/${privName}`)).status, 404, '공개 uploads 경로 404');
    assert.equal((await nativeFetch(`${base}/uploads/202612/${privName}`)).status, 404);
    const pp = privatePathOf(privUrl);

    // 2) 익명 · 틀린 키 · 일반독자 → 거부
    const anon1 = await nativeFetch(base + pp);
    assert.equal(anon1.status, 401, '익명 401');
    const wrong = await nativeFetch(base + pp, { headers: { 'x-api-key': 'wrong-key' } });
    assert.equal(wrong.status, 403, '틀린 API 키 403');
    const readerSession = await login('reader1');
    const readerApi = await nativeFetch(base + pp, { headers: { cookie: readerSession.cookie } });
    assert.equal(readerApi.status, 403, '일반독자 세션 403');
    const adminMediaNoSession = await nativeFetch(`${base}/admin/private-media/${privName}`, { redirect: 'manual' });
    assert.equal(adminMediaNoSession.status, 302, '관리자 경로 미로그인 → 로그인 이동');
    const readerAdminPath = await nativeFetch(`${base}/admin/private-media/${privName}`, { headers: { cookie: readerSession.cookie } });
    assert.equal(readerAdminPath.status, 403, '일반독자 /admin/private-media 403');

    // 3) 유효한 X-API-Key · 관리자 세션 · 기자 세션 → 200
    const withKey = await nativeFetch(base + pp, { headers: { 'x-api-key': API_KEY } });
    assert.equal(withKey.status, 200, 'API 키 200');
    assert.equal(withKey.headers.get('content-type'), 'image/webp');
    assert.equal(withKey.headers.get('cache-control'), 'private, no-store');
    const buf = Buffer.from(await withKey.arrayBuffer());
    assert.ok(buf.length > 100 && buf.subarray(8, 12).toString('latin1') === 'WEBP', 'WebP 이미지 본문');
    const adminSession = await login('gnadmin');
    const repSession = await login('songkh');
    const adminGet = await nativeFetch(base + pp, { headers: { cookie: adminSession.cookie } });
    assert.equal(adminGet.status, 200, '관리자 세션 200');
    const repGet = await nativeFetch(base + pp, { headers: { cookie: repSession.cookie } });
    assert.equal(repGet.status, 200, '기자 세션 200');
    const repAdminPath = await nativeFetch(`${base}/admin/private-media/${privName}`, { headers: { cookie: repSession.cookie } });
    assert.equal(repAdminPath.status, 200, '기자 /admin/private-media 200');
    const adminAdminPath = await nativeFetch(`${base}/admin/private-media/${privName}`, { headers: { cookie: adminSession.cookie } });
    assert.equal(adminAdminPath.status, 200, '관리자 /admin/private-media 200');

    // 4) 출력(published) 전환 → 공개 경로로 승격, 기존 비공개 주소는 공개 주소로 302
    const promote = await api('PATCH', `/api/onjo/articles/${draftId}`, { json: { status: 'published' } });
    assert.equal(promote.status, 200, promote.text);
    const pubUrl = promote.j.article.image;
    assert.ok(!pubUrl.includes('/private-media/'), '공개 URL 로 바뀜: ' + pubUrl);
    assert.match(pubUrl, /^\/uploads\/\d{6}\/[a-z0-9-]+\.webp$/);
    assert.equal(fs.existsSync(path.join(uploadsDir, pubUrl.replace('/uploads/', ''))), true, '공개 uploads 로 이동');
    assert.equal(fs.existsSync(privFile), false, '비공개 파일 정리');
    const oldUrlAnon = await nativeFetch(base + pp, { redirect: 'manual' });
    assert.equal(oldUrlAnon.status, 302, '옛 비공개 주소 → 공개 주소 302');
    assert.equal(oldUrlAnon.headers.get('location'), pubUrl);
    const newPublic = await nativeFetch(base + pubUrl);
    assert.equal(newPublic.status, 200, '승격된 공개 사진 200');
    const page = await nativeFetch(`${base}/article/${draftId}`);
    const pageHtml = await page.text();
    assert.equal(page.status, 200);
    assert.ok(pageHtml.includes(pubUrl), '기사 화면에 공개 사진 URL');
    assert.ok(!pageHtml.includes('/api/onjo/private-media/'), '공개 화면에 비공개 주소 없음');

    // 5) 엠바고(embargo) 기사: 해제 전 비공개 → 해제 시각 경과 후 공개(열람 시 승격)
    const future = new Date(Date.now() + 3600 * 1000).toISOString();
    const emb = await api('POST', '/api/onjo/articles', { json: {
      external_id: 'onjo-' + '5'.repeat(64), title: '엠바고 사진 기사', body: '본문입니다.', status: 'embargo', embargo_at: future,
      image_base64: PNG_B64,
    } });
    assert.equal(emb.status, 201, emb.text);
    const embId = emb.j.id;
    assert.ok(emb.j.article.image.includes('/api/onjo/private-media/'), '엠바고 사진 비공개');
    const embName = uploads.privateMediaName(emb.j.article.image);
    const embPath = privatePathOf(emb.j.article.image);
    assert.equal((await nativeFetch(base + embPath)).status, 401, '엠바고 사진 익명 401');
    assert.equal((await nativeFetch(`${base}/article/${embId}`)).status, 404, '엠바고 해제 전 기사 비공개');
    // 해제 시각 경과(DB 시각을 과거로) → 공개 기사가 되고, 익명도 그 사진을 볼 수 있어야 한다(깨짐 0)
    dbRun('UPDATE articles SET embargo_at = ? WHERE id = ?', new Date(Date.now() - 60000).toISOString(), embId);
    const anonEmb = await nativeFetch(base + embPath);
    assert.equal(anonEmb.status, 200, '해제된 엠바고 기사의 사진은 익명 200');
    const embPage = await nativeFetch(`${base}/article/${embId}`);
    assert.equal(embPage.status, 200, '엠바고 해제 기사 열람 200');
    const embRow = dbRow('SELECT image FROM articles WHERE id=?', embId);
    assert.ok(!embRow.image.includes('/private-media/') && embRow.image.startsWith('/uploads/'), '열람 시 공개 경로로 승격: ' + embRow.image);
    assert.equal((await nativeFetch(`${base}/uploads/${embRow.image.replace('/uploads/', '')}`)).status, 200);

    // 6) 엠바고 해제 시각이 지난 기사 사진은 목록(API) 조회 때도 승격된다
    const emb2 = await api('POST', '/api/onjo/articles', { json: {
      external_id: 'onjo-' + '6'.repeat(64), title: '엠바고 둘째', body: '본문입니다.', status: 'embargo', embargo_at: future, image_base64: PNG_B64_2,
    } });
    assert.equal(emb2.status, 201);
    dbRun('UPDATE articles SET embargo_at = ? WHERE id = ?', new Date(Date.now() - 60000).toISOString(), emb2.j.id);
    const list = await api('GET', '/api/onjo/articles?status=embargo');
    assert.equal(list.status, 200);
    const row2 = dbRow('SELECT image FROM articles WHERE id=?', emb2.j.id);
    assert.ok(row2.image.startsWith('/uploads/'), '목록 조회 시 승격: ' + row2.image);

    // 7) 등록대기로 되돌리기 — 이미 공개된 사진은 회수하지 않고 그대로 둔다(이미 노출된 주소)
    const backDraft = await api('PATCH', `/api/onjo/articles/${draftId}`, { json: { status: 'draft' } });
    assert.equal(backDraft.status, 200, backDraft.text);
    assert.equal(backDraft.j.article.image, pubUrl, '공개된 사진 주소는 회수하지 않고 유지');
    assert.equal((await nativeFetch(base + '/article/' + draftId)).status, 404, '등록대기로 되돌린 기사는 공개 화면에서 감춤');
    assert.equal((await api('PATCH', `/api/onjo/articles/${draftId}`, { json: { status: 'published' } })).status, 200);

    // 8) 기존 공개 기사 사진(이미 R2·공개 경로에 있는 과거 URL)은 그대로 깨지지 않는다
    const legacyImg = 'https://media.onjo.kr/goodnews365/data/editor/2504/20250408133259_8b322a283a0cad2dfa8f3ea7d2ddf3aa_bogd.webp';
    const legacy = await api('POST', '/api/onjo/articles', { json: {
      external_id: 'onjo-' + '7'.repeat(64), title: '기존 공개 사진 재사용', body: '본문입니다.', status: 'published', image_url: legacyImg,
    } });
    assert.equal(legacy.status, 201, legacy.text);
    assert.equal(legacy.j.article.image, legacyImg, '기존 공개 URL 그대로 유지');
  }

  /* ---- E) v14.58 비공개(등록대기·엠바고) 기사의 사진방 선택·URL 지정 사진 → 비공개 사본 · 공개 승격 ---- */
  {
    mockFetch = 'image'; imageFetchCalls = [];
    const adminSession = await login('gnadmin');
    // ⑤ 사진방(공개 업로드) 사진 한 장 — 이 원본은 다른 공개 기사에서도 쓰므로 계속 보존돼야 한다
    const mediaPost = await api('POST', '/api/media-library', { json: { title: '사진방 원본 사진', category: '기관 전경', image_base64: PNG_B64 } });
    assert.equal(mediaPost.status, 201, mediaPost.text);
    const mediaUrl = mediaPost.j.item.url;
    assert.ok(mediaUrl.startsWith('/uploads/'), '사진방 공개 URL: ' + mediaUrl);
    const mediaFile = path.join(uploadsDir, mediaUrl.replace('/uploads/', ''));
    assert.equal(fs.existsSync(mediaFile), true, '사진방 원본 파일 존재');

    // ① draft 기사 생성 — image_url 로 사진방(같은 고객사 공개) 사진 지정 → 비공개 사본 저장
    const d1 = await api('POST', '/api/onjo/articles', { json: {
      external_id: 'onjo-' + '8'.repeat(64), title: '등록대기 사진방 선택 기사', body: '본문입니다.', status: 'draft', image_url: mediaUrl, image_caption: '설명', image_credit: '기관', image_alt: '대체',
    } });
    assert.equal(d1.status, 201, d1.text);
    const d1Id = d1.j.id;
    const d1Img = d1.j.article.image;
    assert.ok(d1Img.includes('/api/onjo/private-media/'), 'draft 사진방 사진은 비공개 사본 URL: ' + d1Img);
    assert.notEqual(d1Img, mediaUrl, '공개 URL 을 그대로 쓰지 않는다');
    const d1Name = uploads.privateMediaName(d1Img);
    const d1File = path.join(tenantDir, 'private-media', d1Name);
    assert.equal(fs.existsSync(d1File), true, 'private-media 폴더에 비공개 사본 저장');
    assert.equal(fs.existsSync(mediaFile), true, '⑤ 사진방 원본 공개 파일은 그대로 보존');
    assert.equal((await nativeFetch(base + mediaUrl)).status, 200, '⑤ 사진방 원본은 공개 URL 로 계속 200');
    // 익명 401 · X-API-Key 200 · 관리자 세션 200
    const d1Path = privatePathOf(d1Img);
    assert.equal((await nativeFetch(base + d1Path)).status, 401, '비공개 사본 익명 401');
    const d1Key = await nativeFetch(base + d1Path, { headers: { 'x-api-key': API_KEY } });
    assert.equal(d1Key.status, 200, '비공개 사본 X-API-Key 200');
    assert.ok(Buffer.from(await d1Key.arrayBuffer()).length > 100);
    assert.equal((await nativeFetch(base + d1Path, { headers: { cookie: adminSession.cookie } })).status, 200, '관리자 세션 200');
    assert.equal(dbRow('SELECT article_id FROM private_media WHERE name=?', d1Name).article_id, d1Id, 'private_media 등록');
    // ② 공개(published) 전환 → 공개 경로로 승격, 익명 200
    const d1Pub = await api('PATCH', `/api/onjo/articles/${d1Id}`, { json: { status: 'published' } });
    assert.equal(d1Pub.status, 200, d1Pub.text);
    const d1PubUrl = d1Pub.j.article.image;
    assert.ok(d1PubUrl.startsWith('/uploads/') && !d1PubUrl.includes('/private-media/'), '공개 전환 → 공개 경로 승격: ' + d1PubUrl);
    assert.equal((await nativeFetch(base + d1PubUrl)).status, 200, '승격된 공개 사진 200');
    assert.equal(fs.existsSync(d1File), false, '승격 후 비공개 사본 정리');
    assert.equal(fs.existsSync(mediaFile), true, '⑤ 승격 후에도 사진방 원본은 보존');
    const oldAnon = await nativeFetch(base + d1Path, { redirect: 'manual' });
    assert.equal(oldAnon.status, 302, '옛 비공개 주소 → 공개 주소 302');
    assert.equal(oldAnon.headers.get('location'), d1PubUrl);

    // ①-b PATCH — 등록대기 기사에 image_url 로 외부(공개 IP) 사진 지정 → SSRF 검증 통과 후 비공개 사본
    const d2 = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + '9'.repeat(64), title: '등록대기 외부 사진 PATCH', body: '본문입니다.', status: 'draft' } });
    assert.equal(d2.status, 201, d2.text);
    const extUrl = 'https://93.184.216.34/news/photo.png';
    const d2p = await api('PATCH', `/api/onjo/articles/${d2.j.id}`, { json: { image_url: extUrl } });
    assert.equal(d2p.status, 200, d2p.text);
    assert.ok(d2p.j.article.image.includes('/api/onjo/private-media/'), 'PATCH 외부 사진 → 비공개 사본: ' + d2p.j.article.image);
    assert.ok(imageFetchCalls.includes(extUrl), '외부 URL 을 SSRF 검증 후 내려받음');
    assert.equal((await nativeFetch(base + privatePathOf(d2p.j.article.image))).status, 401, '익명 401');
    assert.equal((await nativeFetch(base + privatePathOf(d2p.j.article.image), { headers: { 'x-api-key': API_KEY } })).status, 200, 'X-API-Key 200');
    const d2Pub = await api('PATCH', `/api/onjo/articles/${d2.j.id}`, { json: { status: 'published' } });
    assert.equal(d2Pub.status, 200);
    assert.ok(d2Pub.j.article.image.startsWith('/uploads/'), '② 공개 승격: ' + d2Pub.j.article.image);
    assert.equal((await nativeFetch(base + d2Pub.j.article.image)).status, 200, '공개 사진 200');

    // ①-c 엠바고(embargo) 기사도 같은 비공개 정책 — 사진방 사진 선택 시 비공개 사본
    const embFuture = new Date(Date.now() + 3600 * 1000).toISOString();
    const d3 = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + 'a'.repeat(64), title: '엠바고 사진방 선택', body: '본문입니다.', status: 'embargo', embargo_at: embFuture, image_url: mediaUrl } });
    assert.equal(d3.status, 201, d3.text);
    assert.ok(d3.j.article.image.includes('/api/onjo/private-media/'), '엠바고 사진방 사진도 비공개 사본: ' + d3.j.article.image);
    assert.equal((await nativeFetch(base + privatePathOf(d3.j.article.image))).status, 401, '엠바고 비공개 사본 익명 401');
    assert.equal((await nativeFetch(base + mediaUrl)).status, 200, '⑤ 사진방 원본은 계속 공개');

    // ①-d 관리자 편집창(/admin/articles/save) — 등록대기 기사에서 사진방 사진(image_url) 선택 → 비공개 사본 · 이후 즉시출력 저장 시 공개 승격
    const admSave = await postForm('/admin/articles/save', { _csrf: adminSession.token, id: '', title: '관리자 사진방 선택 등록대기', body: '본문입니다.', status: 'draft', image_url: mediaUrl }, adminSession.cookie);
    assert.equal(admSave.status, 302, admSave.body.slice(0, 200));
    const admRow = dbRow("SELECT id, image, status FROM articles WHERE title='관리자 사진방 선택 등록대기'");
    assert.equal(admRow.status, 'draft');
    assert.ok(String(admRow.image).includes('/api/onjo/private-media/'), '관리자 편집창 사진방 선택 → 비공개 사본: ' + admRow.image);
    const admPrivPath = privatePathOf(admRow.image);
    assert.equal((await nativeFetch(base + admPrivPath)).status, 401, '관리자 편집창 비공개 사본 익명 401');
    assert.equal((await nativeFetch(base + admPrivPath, { headers: { 'x-api-key': API_KEY } })).status, 200, 'X-API-Key 200');
    assert.equal(fs.existsSync(mediaFile), true, '⑤ 사진방 원본 보존(관리자 편집창)');
    const admPub = await postForm('/admin/articles/save', { _csrf: adminSession.token, id: String(admRow.id), title: '관리자 사진방 선택 등록대기', body: '본문입니다.', status: 'published', image_url: admRow.image }, adminSession.cookie);
    assert.equal(admPub.status, 302, admPub.body.slice(0, 200));
    const admPubRow = dbRow('SELECT image, status FROM articles WHERE id=?', admRow.id);
    assert.equal(admPubRow.status, 'published');
    assert.ok(String(admPubRow.image).startsWith('/uploads/') && !String(admPubRow.image).includes('/private-media/'), '관리자 즉시출력 → 공개 승격: ' + admPubRow.image);
    assert.equal((await nativeFetch(base + admPubRow.image)).status, 200, '승격 공개 사진 200');

    // ③ SSRF(사설 IP·루프백) 차단 → 400, 실제 요청 없음 · 기사 생성/변경 없음
    imageFetchCalls = [];
    for (const badUrl of ['http://127.0.0.1/secret.png', 'http://10.0.0.5/a.png', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/a.png', 'http://localhost/a.png', 'http://foo.internal/a.png']) {
      const ssrf = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + 'b'.repeat(64), title: 'SSRF 차단 시험', body: '본문입니다.', status: 'draft', image_url: badUrl } });
      assert.equal(ssrf.status, 400, `SSRF 차단 400: ${badUrl} (${ssrf.text})`);
      assert.equal(ssrf.j.ok, false);
    }
    assert.equal(dbRow("SELECT id FROM articles WHERE title='SSRF 차단 시험'"), undefined, 'SSRF 차단 시 기사 생성 없음');
    const ssrfPatch = await api('PATCH', `/api/onjo/articles/${d3.j.id}`, { json: { image_url: 'http://127.0.0.1/secret.png' } });
    assert.equal(ssrfPatch.status, 400, 'PATCH SSRF 400');
    assert.equal(dbRow('SELECT image FROM articles WHERE id=?', d3.j.id).image, d3.j.article.image, 'PATCH 차단 시 기존 사진 유지');
    const ssrfAdmin = await postForm('/admin/articles/save', { _csrf: adminSession.token, id: String(admRow.id), title: '관리자 사진방 선택 등록대기', body: '본문입니다.', status: 'draft', image_url: 'http://127.0.0.1/secret.png' }, adminSession.cookie);
    assert.equal(ssrfAdmin.status, 302);
    assert.ok(String(ssrfAdmin.location).includes('err=1'), '관리자 편집창 SSRF → 오류로 되돌림');
    assert.ok(!dbRow('SELECT image FROM articles WHERE id=?', admRow.id).image.includes('127.0.0.1'), '관리자 편집창 SSRF — 저장 안 됨');
    assert.equal(imageFetchCalls.length, 0, '차단 주소로 fetch 요청 없음');

    // ④ 타 고객사 tenants/<other>/ 경로 → 403 (draft 생성·PATCH·관리자 편집창 모두)
    const foreign2 = 'https://media.onjo.kr/gn365/tenants/sisapick/uploads/2026/12/other2.webp';
    const fCreateDraft = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + 'c'.repeat(64), title: '타 고객사 사진 draft', body: '본문입니다.', status: 'draft', image_url: foreign2 } });
    assert.equal(fCreateDraft.status, 403, fCreateDraft.text);
    assert.equal(fCreateDraft.j.error, 'forbidden_tenant_media');
    const fPatchDraft = await api('PATCH', `/api/onjo/articles/${d3.j.id}`, { json: { image_url: foreign2 } });
    assert.equal(fPatchDraft.status, 403, 'draft PATCH 타 고객사 사진 403');
    const fAdmin = await postForm('/admin/articles/save', { _csrf: adminSession.token, id: '', title: '타 고객사 사진 관리자', body: '본문입니다.', status: 'draft', image_url: foreign2 }, adminSession.cookie);
    assert.equal(fAdmin.status, 403, '관리자 편집창 타 고객사 사진 403');
    assert.equal(dbRow("SELECT id FROM articles WHERE title='타 고객사 사진 관리자'"), undefined);

    // 공개(published) 기사에서는 기존처럼 공개 URL 그대로 유지(비공개 복사 없음)
    const pubKeep = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + 'd'.repeat(64), title: '공개 기사 사진방 사진', body: '본문입니다.', status: 'published', image_url: mediaUrl } });
    assert.equal(pubKeep.status, 201, pubKeep.text);
    assert.equal(pubKeep.j.article.image, mediaUrl, 'published 기사는 공개 URL 그대로');
    // 과거 이관 기사의 기존 공개 URL(비공개 복사·변경 없음)
    assert.equal((await nativeFetch(base + mediaUrl)).status, 200, '사진방 원본 최종 보존');
    assert.equal(fs.existsSync(mediaFile), true, '⑤ 사진방 원본 최종 파일 보존');
    mockFetch = null;
  }

  /* ---- F) v14.58: 사진 저장·복사 await 뒤 INSERT/UPDATE 직전 작성자 재검증 · 임시 비공개 사진 정리 ---- */
  {
    mockFetch = 'image';
    const nowIso = new Date().toISOString();
    const mkUser = (username, name, email, role = 'reporter', active = 1) => Number(dbRun('INSERT INTO users (username, password_hash, display_name, email, role, created_at, active) VALUES (?,?,?,?,?,?,?)', username, 'x', name, email, role, nowIso, active).lastInsertRowid);
    const privDir = path.join(tenantDir, 'private-media');
    const privCount = () => (fs.existsSync(privDir) ? fs.readdirSync(privDir).length : 0);
    const pmCount = () => Number(dbRow('SELECT COUNT(*) AS n FROM private_media').n);

    // ① 생성: 외부 사진을 내려받는 도중 계정이 비활성화되면 INSERT 직전 재검증 → 400 · 기사 없음 · 임시 비공개 사진·행 정리
    const u1 = mkUser('raceoff', '조유리', 'yuri@goodnews365.net');
    const files1 = privCount(); const rows1 = pmCount();
    imageFetchHook = () => { dbRun('UPDATE users SET active = 0 WHERE id = ?', u1); };
    const race1 = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + '1'.repeat(63) + 'a', title: '레이스 비활성 생성', body: '본문입니다.', status: 'draft', author_user_id: u1, image_url: 'https://93.184.216.34/race/off.png' } });
    imageFetchHook = null;
    assert.equal(race1.status, 400, race1.text);
    assert.equal(race1.j.error, 'invalid_author_user_id');
    assert.equal(dbRow("SELECT id FROM articles WHERE title='레이스 비활성 생성'"), undefined, '비활성화된 계정 — 기사 생성 없음');
    assert.equal(privCount(), files1, '임시 비공개 사진 파일 정리');
    assert.equal(pmCount(), rows1, '임시 private_media 행 정리');

    // ② 생성: 처리 중 역할이 reader 로 바뀌어도 INSERT 직전 재검증 → 400 · 정리
    const u2 = mkUser('raceread', '이민수', 'minsu@goodnews365.net');
    const files2 = privCount(); const rows2 = pmCount();
    imageFetchHook = () => { dbRun("UPDATE users SET role = 'reader' WHERE id = ?", u2); };
    const race2 = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + '2'.repeat(63) + 'a', title: '레이스 역할 변경 생성', body: '본문입니다.', status: 'draft', reporter_id: u2, image_url: 'https://93.184.216.34/race/reader.png' } });
    imageFetchHook = null;
    assert.equal(race2.status, 400, race2.text);
    assert.equal(race2.j.error, 'invalid_author_user_id');
    assert.equal(dbRow("SELECT id FROM articles WHERE title='레이스 역할 변경 생성'"), undefined);
    assert.equal(privCount(), files2, '역할 변경 — 임시 비공개 사진 정리');
    assert.equal(pmCount(), rows2, '역할 변경 — 임시 private_media 행 정리');

    // ③ 생성: reporter 가 계정 이름과 다른 사람이면 사진 복사 뒤라도 400 author_name_mismatch · 정리
    //   (v14.94: ‘기자’가 붙고 안 붙고만 다른 경우는 같은 사람으로 본다 — formatReporterName 기준)
    const u3 = mkUser('racename', '박유진', 'yujin@goodnews365.net');
    const files3 = privCount(); const rows3 = pmCount();
    const race3 = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + '3'.repeat(63) + 'a', title: '레이스 이름 불일치', body: '본문입니다.', status: 'draft', author_user_id: u3, reporter: '이서연 기자', image_url: 'https://93.184.216.34/race/name.png' } });
    assert.equal(race3.status, 400, race3.text);
    assert.equal(race3.j.error, 'author_name_mismatch');
    assert.equal(dbRow("SELECT id FROM articles WHERE title='레이스 이름 불일치'"), undefined);
    assert.equal(privCount(), files3, '이름 불일치 — 임시 비공개 사진 정리');
    assert.equal(pmCount(), rows3, '이름 불일치 — 임시 private_media 행 정리');
    // 같은 이름이면 통과(대조군)
    const okName = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + '4'.repeat(63) + 'a', title: '레이스 이름 일치', body: '본문입니다.', status: 'draft', author_user_id: u3, reporter: '박유진', image_url: 'https://93.184.216.34/race/name-ok.png' } });
    assert.equal(okName.status, 201, okName.text);
    assert.equal(okName.j.article.author_user_id, u3);
    assert.ok(okName.j.article.image.includes('/api/onjo/private-media/'), '이름 일치 — 비공개 사본 정상 저장');

    // ④ PATCH: 대표 사진 교체(비동기 복사) 중 계정이 비활성화되면 UPDATE 직전 재검증 → 400 · 기존 사진·작성자 그대로 · 기존 비공개 사진 유지
    const u4 = mkUser('racepatch', '정하늘', 'haneul@goodnews365.net');
    const seed = await api('POST', '/api/onjo/articles', { json: { external_id: 'onjo-' + '5'.repeat(63) + 'a', title: '레이스 PATCH 대상', body: '본문입니다.', status: 'draft', author_user_id: u4, image_base64: PNG_B64 } });
    assert.equal(seed.status, 201, seed.text);
    const seedImg = seed.j.article.image;
    assert.ok(seedImg.includes('/api/onjo/private-media/'), seedImg);
    const seedPath = privatePathOf(seedImg);
    const files4 = privCount(); const rows4 = pmCount();
    imageFetchHook = () => { dbRun('UPDATE users SET active = 0 WHERE id = ?', u4); };
    const racePatch = await api('PATCH', `/api/onjo/articles/${seed.j.id}`, { json: { author_user_id: u4, image_url: 'https://93.184.216.34/race/patch.png' } });
    imageFetchHook = null;
    assert.equal(racePatch.status, 400, racePatch.text);
    assert.equal(racePatch.j.error, 'invalid_author_user_id');
    const afterRow = dbRow('SELECT image, author_user_id FROM articles WHERE id=?', seed.j.id);
    assert.equal(afterRow.image, seedImg, 'UPDATE 전 중단 — 기존 대표 사진 유지');
    assert.equal(Number(afterRow.author_user_id), u4);
    assert.equal((await nativeFetch(base + seedPath, { headers: { 'x-api-key': API_KEY } })).status, 200, '기존 비공개 사진은 그대로 살아 있다');
    assert.equal(privCount(), files4, '새 임시 비공개 사진 정리');
    assert.equal(pmCount(), rows4, '새 임시 private_media 행 정리');
    // PATCH 이름 불일치 — 기존 사진 유지
    const racePatch2 = await api('PATCH', `/api/onjo/articles/${seed.j.id}`, { json: { reporter_id: u3, reporter: '다른사람', image_url: 'https://93.184.216.34/race/name.png' } });
    assert.equal(racePatch2.status, 400, racePatch2.text);
    assert.equal(racePatch2.j.error, 'author_name_mismatch');
    assert.equal(dbRow('SELECT image FROM articles WHERE id=?', seed.j.id).image, seedImg, '이름 불일치 PATCH — 기존 사진 유지');
    assert.equal((await nativeFetch(base + seedPath, { headers: { 'x-api-key': API_KEY } })).status, 200, '기존 비공개 사진 유지(이름 불일치)');
    mockFetch = null;
  }
} finally {
  globalThis.fetch = nativeFetch;
  await new Promise((r) => server.close(r));
}

// 서버가 연 테넌트 DB 핸들 정리(다음 테스트와 분리)
try { const { closeAllTenants } = await import('../src/tenant.mjs'); closeAllTenants(); } catch { /* ignore */ }
console.log('PASS tenant-security: host guard (403/421) · GET /api/onjo/reporters · tenants/<id> R2 경로 분리·교차 참조/삭제/프록시 403 · 비공개 사진 인증(401/403/200)·공개 승격·엠바고 해제·하위 호환');
