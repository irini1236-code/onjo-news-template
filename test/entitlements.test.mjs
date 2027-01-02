// v15.18: 🔐 온조 마스터 스위치(구독 모듈 권한) 실시간 연동 — onjo.kr /api/tenants/:slug/entitlements
//   · ON  : 구독 모듈 3종(출입처 수신 /admin/desk · 배너 제작 /admin/banner-studio · 영상(컷) 제작 /admin/cut-studio)
//           사이드바 노출 + 세 URL 200 (admin·hq 전용) · '연동 준비 중' 정직한 상태 화면 + limits 실제 값
//   · OFF : 사이드바 HTML 에 메뉴·흔적 0 (문자열 부재) + 세 URL 403 Forbidden
//   · suspended : admin·reporter 차단(깔끔한 '이용 일시정지 — 온조 본사 문의' 안내) + hq 정상 통과 · 로그아웃 허용
//   · 미설정/장애 : 기존 /admin 핵심 기능 정상 · 신규 모듈 fail-closed OFF · 직전 성공 캐시 유지
//   · 토큰 값은 화면·로그 어디에도 출력하지 않는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

/* ------------------------------ 0) 단위 시험 ------------------------------ */
const ent = await import('../src/entitlements.mjs');
assert.equal(ent.ENTITLEMENT_CACHE_TTL_MS, 30000, '캐시 TTL 30초');
assert.equal(ent.ENTITLEMENT_FETCH_TIMEOUT_MS, 3000, 'hub 타임아웃 3초');
for (const key of ['home', 'desk', 'banner', 'cut']) assert.ok(ent.ENTITLEMENT_MODULES.includes(key), key);
{
  const off = ent.defaultEntitlements();
  assert.equal(off.connected, false);
  assert.equal(off.status, 'active', '기본 상태 active — 핵심 기능을 막지 않는다');
  assert.deepEqual(off.modules, { home: true, desk: false, banner: false, cut: false }, 'fail-closed: 신규 모듈 OFF');
  assert.equal(ent.isModuleOn(off, 'desk'), false);
  assert.equal(ent.isSuspended(off), false);

  // 응답 검증 — ok:false·modules 누락·비객체는 실패
  assert.equal(ent.normalizeEntitlementsPayload(null, 'x'), null);
  assert.equal(ent.normalizeEntitlementsPayload({ ok: false, modules: { desk: true } }, 'x'), null);
  assert.equal(ent.normalizeEntitlementsPayload({ ok: true }, 'x'), null);
  assert.equal(ent.normalizeEntitlementsPayload({ ok: true, modules: [] }, 'x'), null);
  // true 일 때만 ON (문자열·숫자 등은 OFF)
  const p = ent.normalizeEntitlementsPayload({ ok: true, slug: 'fixture', name: '시험', status: 'active', modules: { home: true, desk: 'true', banner: 1, cut: true }, limits: { ai_monthly_limit: '300', storage_limit_gb: 25 } }, 'fixture');
  assert.equal(p.connected, true);
  assert.deepEqual(p.modules, { home: true, desk: false, banner: false, cut: true });
  assert.deepEqual(p.limits, { ai_monthly_limit: 300, storage_limit_gb: 25 });
  // 알 수 없는 status 는 active 로만 본다
  assert.equal(ent.normalizeEntitlementsPayload({ ok: true, status: 'weird', modules: {} }, 'fixture').status, 'active');
  assert.equal(ent.normalizeEntitlementsPayload({ ok: true, status: 'suspended', modules: {} }, 'fixture').status, 'suspended');

  // 요청 user 객체 부착 — 비열거(JSON 직렬화에 안 샌다)
  const u = { role: 'admin', username: 'a' };
  ent.attachEntitlements(u, { ...p });
  assert.equal(ent.isModuleOn(ent.entitlementsOf(u), 'cut'), true);
  assert.ok(!JSON.stringify(u).includes('entitlements'), '직렬화에 권한 객체가 새지 않음');
  assert.equal(ent.isModuleOn(ent.entitlementsOf({ role: 'admin' }), 'desk'), false, '부착 안 된 user 는 fail-closed');
}

/* ------------------------------ 1) 서버 fixture ------------------------------ */
const HUB_TOKEN = 'fixture-hub-token-v1518-xyz';
let hubState = {
  ok: true, slug: 'fixture', name: '시험 언론사', domain: 'fixture.test', status: 'active',
  modules: { home: true, desk: true, banner: true, cut: true },
  limits: { ai_monthly_limit: 300, storage_limit_gb: 25 },
  updated_at: '2027-01-01T00:00:00.000Z',
};
let hubFail = false;
let hubCalls = [];
const hub = http.createServer((req, res) => {
  hubCalls.push({ url: req.url, auth: String(req.headers.authorization || '') });
  if (hubFail) { res.writeHead(503, { 'content-type': 'application/json' }); res.end('{"ok":false}'); return; }
  if (String(req.headers.authorization || '') !== `Bearer ${HUB_TOKEN}`) {
    res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"ok":false,"error":"unauthorized"}'); return;
  }
  const m = /^\/api\/tenants\/([^/]+)\/entitlements$/.exec(String(req.url || '').split('?')[0]);
  if (!m) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"ok":false}'); return; }
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ...hubState, slug: decodeURIComponent(m[1]), updated_at: new Date().toISOString() }));
});
await new Promise((r) => hub.listen(0, '127.0.0.1', r));
const hubBase = `http://127.0.0.1:${hub.address().port}`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-entitlements-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: '시험 언론사' }],
}));
process.env.DATA_DIR = dataDir;
process.env.TENANT = '';
process.env.NODE_ENV = 'test';
for (const k of ['RAILWAY_ENVIRONMENT', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_ENVIRONMENT_NAME', 'RAILWAY_PROJECT_ID', 'RAILWAY_PUBLIC_DOMAIN', 'RAILWAY_STATIC_URL', 'RAILWAY_PRIVATE_DOMAIN', 'RAILWAY_SERVICE_NAME', 'SITE_URL', 'ALLOWED_HOSTS', 'ONJO_ALLOWED_HOSTS', 'ONJO_HQ_BOOTSTRAP_TENANT', 'ONJO_LICENSE_URL', 'ONJO_LICENSE_HOST', 'ONJO_LICENSE_KEY', 'ONJO_LICENSE_TENANT_SLUG', 'ONJO_HUB_URL', 'ONJO_TENANT_SLUG', 'ONJO_ENTITLEMENTS_TOKEN', 'HUB_INGEST_TOKEN']) delete process.env[k];

const { initSchema, setSetting } = await import('../src/db.mjs');
const { hashPassword, SESSION_COOKIE } = await import('../src/auth.mjs');
const { createNewsServer } = await import('../server.mjs');

const PW = 'pw-test-1518';
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'api_key', 'fixture-tenant-key');
  setSetting(db, 'site_name', '시험 언론사');
  setSetting(db, 'site_type', 'classic');
  setSetting(db, 'domain', 'fixture.test');
  db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run('news', '뉴스', 1, null, new Date().toISOString());
  const ins = db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  const now = new Date().toISOString();
  ins.run('admin1', hashPassword(PW), '관리자', 'admin@fixture.test', 'admin', now);
  ins.run('reporter1', hashPassword(PW), '기자', 'rep@fixture.test', 'reporter', now);
  ins.run('hq1', hashPassword(PW), '온조 본사 관리자', 'hq@onjo.kr', 'hq', now);
  ins.run('reader1', hashPassword(PW), '일반독자', 'reader@example.kr', 'reader', now);
  db.close();
}

const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function login(username, password = PW) {
  const r = await fetch(`${base}/admin/login`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }), redirect: 'manual',
  });
  assert.equal(r.status, 302, `login ${username}`);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.startsWith(SESSION_COOKIE + '='), 'session cookie');
  return cookie;
}
async function get(p, cookie) {
  const headers = cookie ? { cookie } : {};
  const r = await fetch(base + p, { headers, redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location') || '', body: await r.text() };
}
const MODULE_PATHS = ['/admin/desk', '/admin/banner-studio', '/admin/cut-studio'];
const MODULE_TRACES = ['/admin/desk', '/admin/banner-studio', '/admin/cut-studio', '기사 자동 수신 설정', '배너 제작', '영상(컷) 제작', '자물쇠', 'data-module'];
function assertNoModuleTrace(html, label) {
  for (const t of MODULE_TRACES) assert.ok(!html.includes(t), `${label}: '${t}' 흔적 0`);
}
function navCount(html) { return (html.match(/class="adm-nav-item/g) || []).length; }

function setHub(partial) { hubState = { ...hubState, ...partial }; }
function setModules(desk, banner, cut) { setHub({ modules: { home: true, desk, banner, cut } }); }

const adminCookie = await login('admin1');
const reporterCookie = await login('reporter1');
const hqCookie = await login('hq1');
const readerCookie = await login('reader1');

try {
  /* ------------------------------ 2) ON — 세 메뉴 노출 · 세 URL 200 ------------------------------ */
  process.env.ONJO_HUB_URL = hubBase;
  process.env.ONJO_TENANT_SLUG = 'fixture';
  process.env.ONJO_ENTITLEMENTS_TOKEN = HUB_TOKEN;
  ent.clearEntitlementsCache();
  hubCalls = [];

  {
    const r = await get('/admin?refresh=1', adminCookie);
    assert.equal(r.status, 200, 'ON: /admin 200');
    assert.equal(navCount(r.body), 13, 'ON: 사이드바 13개(기존 10 + 구독 모듈 3)');
    for (const [href, label] of [['/admin/desk', '기사 자동 수신 설정'], ['/admin/banner-studio', '배너 제작'], ['/admin/cut-studio', '영상(컷) 제작']]) {
      assert.ok(r.body.includes(`class="adm-nav-item" href="${href}"`), `ON: 메뉴 ${href}`);
      assert.ok(r.body.includes(label + '</span>'), `ON: 메뉴명 ${label}`);
    }
    assert.ok(!r.body.includes(HUB_TOKEN), '토큰은 화면에 절대 출력하지 않는다');
    assert.ok(!r.body.includes('fixture-hub-token'), '토큰 조각도 출력하지 않는다');
    // hub 호출 — 경로·Bearer 인증 확인
    assert.ok(hubCalls.length >= 1, 'hub 호출됨');
    assert.equal(hubCalls[0].url, '/api/tenants/fixture/entitlements', 'hub 경로');
    assert.equal(hubCalls[0].auth, `Bearer ${HUB_TOKEN}`, 'Bearer 인증');

    // v15.33: /admin/desk = ‘기사 자동 수신 설정’ 매핑 UI(dry-run) — 권한 ON 배지·limits 실제 값
    const desk = await get('/admin/desk?refresh=1', adminCookie);
    assert.equal(desk.status, 200, 'ON: /admin/desk 200');
    assert.ok(desk.body.includes('id="moduleStudio"') && desk.body.includes('data-module="desk"') && desk.body.includes('data-module-state="on"'));
    assert.ok(desk.body.includes('기사 자동 수신 설정'), '기사 자동 수신 설정 메뉴·제목');
    assert.ok(desk.body.includes('id="deskSubscriptions"') && desk.body.includes('dry-run'), '수신 매핑 UI(dry-run)');
    assert.ok(desk.body.includes('action="/admin/desk/subscriptions/save"'), '수신 규칙 저장 폼');
    assert.ok(desk.body.includes('권한 ON'), '권한 ON 확인 배지');
    assert.ok(desk.body.includes('300건'), 'limits.ai_monthly_limit 실제 값');
    assert.ok(desk.body.includes('25GB'), 'limits.storage_limit_gb 실제 값');
    assert.ok(desk.body.includes('관리자 CMS') || desk.body.includes('기사 자동 수신 설정'), 'adminShell 디자인');
    assert.ok(desk.body.includes('class="adm-nav-item is-active" href="/admin/desk"'), '현재 메뉴 활성');
    const deskSection = (desk.body.match(/<section class="adm-card" id="moduleStudio"[\s\S]*?<\/section>/) || [''])[0];
    assert.ok(deskSection.length > 0 && !deskSection.includes('연동 준비 중'), '기사 수신 설정은 실제 매핑 화면(연동 준비 중 아님)');
    assert.ok(!desk.body.includes(HUB_TOKEN), '토큰 미출력(모듈 페이지)');

    const banner = await get('/admin/banner-studio?refresh=1', adminCookie);
    assert.equal(banner.status, 200, 'ON: /admin/banner-studio 200');
    assert.ok(banner.body.includes('id="moduleStudio"') && banner.body.includes('data-module="banner"') && banner.body.includes('연동 준비 중'));
    const cut = await get('/admin/cut-studio?refresh=1', adminCookie);
    assert.equal(cut.status, 200, 'ON: /admin/cut-studio 200');
    assert.ok(cut.body.includes('id="moduleStudio"') && cut.body.includes('data-module="cut"') && cut.body.includes('연동 준비 중') && cut.body.includes('영상(컷) 제작'));

    // hq(본사)도 ON 이면 세 페이지 200
    for (const p of MODULE_PATHS) assert.equal((await get(p, hqCookie)).status, 200, `hq ${p}`);
    assert.ok((await get('/admin', hqCookie)).body.includes('/admin/desk'), 'hq 사이드바에 모듈 메뉴');

    // admin·hq 전용 — reporter 는 메뉴도 403 도
    const repDash = await get('/admin', reporterCookie);
    assert.equal(repDash.status, 200);
    for (const t of MODULE_TRACES) assert.ok(!repDash.body.includes(t), `reporter 메뉴에 '${t}' 없음`);
    for (const p of MODULE_PATHS) {
      const rr = await get(p, reporterCookie);
      assert.equal(rr.status, 403, `reporter ${p} 403`);
    }
    // reader 403 · 비인증은 로그인 리다이렉트
    for (const p of MODULE_PATHS) {
      assert.equal((await get(p, readerCookie)).status, 403, `reader ${p} 403`);
      const anon = await get(p, null);
      assert.equal(anon.status, 302, `비인증 ${p} 302`);
      assert.equal(anon.location, '/admin/login', `비인증 ${p} → 로그인 화면`);
    }
  }

  /* ------------------------------ 3) 캐시 30초 · ?refresh=1 즉시 재조회 · OFF ------------------------------ */
  {
    // hub 를 OFF 로 바꿔도 refresh 없이 곧바로 부르면 직전 ON 캐시를 쓴다(30초 TTL)
    setModules(false, false, false);
    const cached = await get('/admin', adminCookie);
    assert.equal(cached.status, 200);
    assert.ok(cached.body.includes('href="/admin/desk"'), 'TTL 내에는 직전 ON 캐시 유지');

    // ?refresh=1 → 즉시 재조회 → OFF
    const off = await get('/admin?refresh=1', adminCookie);
    assert.equal(off.status, 200, 'OFF: /admin 200');
    assert.equal(navCount(off.body), 10, 'OFF: 사이드바 기존 10개만');
    assertNoModuleTrace(off.body, 'OFF /admin');
    for (const p of MODULE_PATHS) {
      const r = await get(p + '?refresh=1', adminCookie);
      assert.equal(r.status, 403, `OFF: ${p} 403`);
      assert.ok(r.body.includes('403'), '403 안내');
      for (const t of ['기사 자동 수신 설정', '배너 제작', '영상(컷) 제작', '연동 준비 중']) assert.ok(!r.body.includes(t), `OFF 403 본문에 '${t}' 없음`);
    }
    // OFF 는 hq 에게도 동일
    for (const p of MODULE_PATHS) assert.equal((await get(p + '?refresh=1', hqCookie)).status, 403, `OFF hq ${p} 403`);
    // 기존 핵심 기능은 그대로 200 — 기사·설정·회원·배너·사진방
    for (const p of ['/admin', '/admin/articles', '/admin/articles/new', '/admin/settings', '/admin/banners', '/admin/users', '/admin/media', '/admin/categories', '/admin/reports', '/admin/comments']) {
      assert.equal((await get(p + '?refresh=1', adminCookie)).status, 200, `OFF 핵심 ${p} 200`);
    }
    assert.equal((await get('/admin', reporterCookie)).status, 200, 'OFF 기자 대시보드 200');
    assert.equal((await get('/', null)).status, 200, 'OFF 공개 홈 200');
  }

  /* ------------------------------ 4) 부분 ON — 구독한 모듈만 '짠하고' ------------------------------ */
  {
    setHub({ status: 'active', modules: { home: true, desk: true, banner: false, cut: false }, limits: { ai_monthly_limit: 500, storage_limit_gb: 50 } });
    const partial = await get('/admin?refresh=1', adminCookie);
    assert.equal(partial.status, 200);
    assert.equal(navCount(partial.body), 11, '부분 ON: 10 + 기사 자동 수신 설정 1개');
    assert.ok(partial.body.includes('href="/admin/desk"') && partial.body.includes('기사 자동 수신 설정'));
    assert.ok(!partial.body.includes('/admin/banner-studio') && !partial.body.includes('배너 제작'));
    assert.ok(!partial.body.includes('/admin/cut-studio') && !partial.body.includes('영상(컷) 제작'));
    assert.equal((await get('/admin/desk?refresh=1', adminCookie)).status, 200, '부분 ON: desk 200');
    assert.equal((await get('/admin/banner-studio?refresh=1', adminCookie)).status, 403, '부분 ON: banner 403');
    assert.equal((await get('/admin/cut-studio?refresh=1', adminCookie)).status, 403, '부분 ON: cut 403');
    const deskPage = await get('/admin/desk?refresh=1', adminCookie);
    assert.ok(deskPage.body.includes('500건') && deskPage.body.includes('50GB'), '바뀐 limits 실제 값 표시');
  }

  /* ------------------------------ 5) suspended — admin·reporter 차단 · hq 통과 · 로그아웃 허용 ------------------------------ */
  {
    setHub({ status: 'suspended', modules: { home: true, desk: true, banner: true, cut: true } });
    for (const p of ['/admin', '/admin/articles', '/admin/settings', '/admin/desk']) {
      const r = await get(p + '?refresh=1', adminCookie);
      assert.equal(r.status, 403, `suspended admin ${p} 403`);
      assert.ok(r.body.includes('이용 일시정지') && r.body.includes('온조 본사 문의'), `suspended 안내 문구 (${p})`);
      assert.ok(r.body.includes('action="/admin/logout"'), '로그아웃 버튼 제공');
      assert.ok(!r.body.includes(HUB_TOKEN), '토큰 미출력(suspended)');
    }
    for (const p of ['/admin', '/admin/articles', '/admin/desk']) {
      const r = await get(p + '?refresh=1', reporterCookie);
      assert.equal(r.status, 403, `suspended reporter ${p} 403`);
      assert.ok(r.body.includes('이용 일시정지') && r.body.includes('온조 본사 문의'));
    }
    // hq(본사)는 suspended 여도 모든 관리 화면 정상
    const hqDash = await get('/admin?refresh=1', hqCookie);
    assert.equal(hqDash.status, 200, 'suspended hq /admin 200');
    assert.ok(hqDash.body.includes('온조 본사 관리') && hqDash.body.includes('href="/admin/desk"'), 'hq 대시보드·모듈 메뉴 정상');
    for (const p of ['/admin/articles', '/admin/settings', '/admin/users', '/admin/desk', '/admin/banner-studio', '/admin/cut-studio']) {
      assert.equal((await get(p + '?refresh=1', hqCookie)).status, 200, `suspended hq ${p} 200`);
    }
    // reader 는 기존대로 403 Forbidden
    assert.equal((await get('/admin', readerCookie)).status, 403);

    // 로그아웃은 허용 — 세션이 파기되고 다시 로그인 화면으로
    const lr = await fetch(`${base}/admin/logout`, { method: 'POST', headers: { cookie: adminCookie }, redirect: 'manual' });
    assert.equal(lr.status, 302, 'suspended: 로그아웃 허용');
    assert.equal((await get('/admin', adminCookie)).status, 302, '로그아웃 후 /admin → 로그인 리다이렉트');
    // 로그인 자체도 정상(302 → /admin, 이후 suspended 안내)
    const fresh = await login('admin1');
    assert.equal((await get('/admin', fresh)).status, 403, 'suspended: 새 세션도 관리 화면은 잠김');
    // 로그인 화면은 열린다
    assert.equal((await get('/admin/login', null)).status, 200, 'suspended: 로그인 화면 200');
  }

  /* ------------------------------ 6) hub 장애 — 직전 성공 캐시 유지 · 캐시 없으면 fail-closed ------------------------------ */
  {
    setHub({ status: 'active', modules: { home: true, desk: true, banner: true, cut: true } });
    // 허브 정상 복귀 후 새 세션으로 ON 캐시 채우기
    const c2 = await login('admin1');
    assert.equal((await get('/admin?refresh=1', c2)).status, 200);
    hubFail = true;
    // 장애 중이라도 직전 성공 캐시 유지 → ON 메뉴·페이지 그대로
    const keep = await get('/admin?refresh=1', c2);
    assert.equal(keep.status, 200, '장애 중 /admin 200');
    assert.ok(keep.body.includes('href="/admin/desk"'), '장애 중 직전 성공 캐시 유지(메뉴)');
    assert.equal((await get('/admin/desk?refresh=1', c2)).status, 200, '장애 중 직전 성공 캐시 유지(모듈 200)');

    // 캐시를 지우고 장애 상태 → 캐시 없음 → fail-closed 기본값(핵심은 살아 있음)
    ent.clearEntitlementsCache();
    const logs = [];
    const origErr = console.error, origWarn = console.warn, origLog = console.log;
    console.error = (...a) => logs.push(a.join(' '));
    console.warn = (...a) => logs.push(a.join(' '));
    console.log = (...a) => logs.push(a.join(' '));
    let degraded;
    try {
      degraded = await get('/admin?refresh=1', c2);
      assert.equal((await get('/admin/articles?refresh=1', c2)).status, 200, '장애 fail-closed: 기사 관리 정상');
      assert.equal((await get('/admin/settings?refresh=1', c2)).status, 200, '장애 fail-closed: 설정 정상');
      for (const p of MODULE_PATHS) assert.equal((await get(p + '?refresh=1', c2)).status, 403, `장애 fail-closed: ${p} 403`);
    } finally {
      console.error = origErr; console.warn = origWarn; console.log = origLog;
    }
    assert.equal(degraded.status, 200, '장애 fail-closed: /admin 200');
    assert.equal(navCount(degraded.body), 10, '장애 fail-closed: 메뉴 기존 10개');
    assertNoModuleTrace(degraded.body, '장애 fail-closed /admin');
    assert.ok(!logs.join('\n').includes(HUB_TOKEN), '로그에 토큰 값이 남지 않는다');
    hubFail = false;
  }

  /* ------------------------------ 7) 잘못된 토큰(401) · 환경변수 미설정 → fail-closed ------------------------------ */
  {
    process.env.ONJO_ENTITLEMENTS_TOKEN = 'wrong-token-value';
    ent.clearEntitlementsCache();
    const wrong = await get('/admin?refresh=1', adminCookie);
    // adminCookie 는 위에서 로그아웃됨 → 새 세션
    const c3 = await login('admin1');
    const wrong2 = await get('/admin?refresh=1', c3);
    assert.equal(wrong2.status, 200, '틀린 토큰: 핵심 /admin 200');
    assert.equal(navCount(wrong2.body), 10);
    assertNoModuleTrace(wrong2.body, '틀린 토큰 /admin');
    for (const p of MODULE_PATHS) assert.equal((await get(p + '?refresh=1', c3)).status, 403, `틀린 토큰 ${p} 403`);
    assert.ok(wrong.status === 302 || wrong.status === 403 || wrong.status === 200);

    // 환경변수 미설정 — hub 호출 자체를 하지 않고 기본값
    delete process.env.ONJO_HUB_URL;
    delete process.env.ONJO_ENTITLEMENTS_TOKEN;
    delete process.env.ONJO_TENANT_SLUG;
    ent.clearEntitlementsCache();
    hubCalls = [];
    const unset = await get('/admin?refresh=1', c3);
    assert.equal(unset.status, 200, '미설정: /admin 200(기존 기능 유지)');
    assert.equal(navCount(unset.body), 10);
    assertNoModuleTrace(unset.body, '미설정 /admin');
    for (const p of MODULE_PATHS) assert.equal((await get(p + '?refresh=1', c3)).status, 403, `미설정 ${p} 403`);
    assert.equal(hubCalls.length, 0, '미설정: hub 호출 없음');
    assert.equal((await get('/', null)).status, 200, '미설정: 공개 홈 200');
  }

  /* ------------------------------ 8) ONJO_TENANT_SLUG 없으면 ctx.tenant.slug 사용 ------------------------------ */
  {
    process.env.ONJO_HUB_URL = hubBase;
    process.env.ONJO_ENTITLEMENTS_TOKEN = HUB_TOKEN;
    delete process.env.ONJO_TENANT_SLUG;
    setHub({ status: 'active', modules: { home: true, desk: true, banner: true, cut: true }, limits: { ai_monthly_limit: 300, storage_limit_gb: 25 } });
    ent.clearEntitlementsCache();
    hubCalls = [];
    const c4 = await login('admin1');
    const r = await get('/admin?refresh=1', c4);
    assert.equal(r.status, 200);
    assert.equal(hubCalls[0].url, '/api/tenants/fixture/entitlements', 'tenant.slug 폴백');
    assert.ok(r.body.includes('href="/admin/desk"'));
  }

  console.log('PASS v15.18 entitlements: ON 3메뉴·3URL 200 · OFF 흔적 0·403 · 부분 ON · suspended(admin/reporter 403·hq 200·로그아웃 허용) · 장애 fail-closed/직전 캐시 유지 · 미설정 fail-closed · 토큰 비노출');
} finally {
  await new Promise((r) => server.close(r));
  await new Promise((r) => hub.close(r));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
