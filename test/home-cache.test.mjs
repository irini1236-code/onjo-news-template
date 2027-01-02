// v14.51: 공개 홈 메모리 캐시 — MISS→HIT 동일 HTML · 관리자/미리보기 바이패스 · 기사·배너 변경 시 즉시 무효화 · TTL 만료.
// 실제 서버(createNewsServer)를 임시 DATA_DIR 로 띄워 HTTP 로 검증한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-home-cache-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: '캐시 시험 언론사' }],
}));
process.env.DATA_DIR = dataDir;
process.env.TENANT = '';
const prevHq = process.env.ONJO_HQ_BOOTSTRAP_TENANT;
delete process.env.ONJO_HQ_BOOTSTRAP_TENANT;

const { initSchema, setSetting } = await import('../src/db.mjs');
const { hashPassword, SESSION_COOKIE } = await import('../src/auth.mjs');
const { clearHomeCache, resetHomeCache, setHomeCacheTtl, homeCacheStats, homeCacheKey, homeCacheGet, homeCacheSet, affectsHomeData, attachHomeCacheInvalidation } = await import('../src/home-cache.mjs');
const { createNewsServer } = await import('../server.mjs');

const API_KEY = 'fixture-home-cache-key';
const ADMIN_PW = 'fixture-admin-pw-1234';

// --- 테넌트 DB 준비(서버 기동 전) ---
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'api_key', API_KEY);
  setSetting(db, 'site_name', '캐시 시험 언론사');
  setSetting(db, 'site_type', 'classic');
  db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run('news', '뉴스', 1, null, new Date().toISOString());
  const catId = db.prepare('SELECT id FROM categories WHERE slug = ?').get('news').id;
  const now = new Date().toISOString();
  const ins = db.prepare(`INSERT INTO articles (title, body, status, category_id, published_at, created_at, updated_at, views, source) VALUES (?, ?, 'published', ?, ?, ?, ?, 0, 'admin')`);
  ins.run('캐시 시험 첫 기사', '본문 첫 기사입니다.', catId, now, now, now);
  ins.run('캐시 시험 둘째 기사', '본문 둘째 기사입니다.', catId, now, now, now);
  db.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)').run('editor', hashPassword(ADMIN_PW), '시험 관리자', 'admin', now);
  db.close();
}

resetHomeCache({ ttl: 60_000 });
const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const PC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';

async function home(headers = {}) {
  const r = await fetch(`${base}/`, { headers: { 'user-agent': PC_UA, ...headers }, redirect: 'manual' });
  const body = await r.text();
  return { status: r.status, cache: r.headers.get('x-home-cache'), cacheControl: r.headers.get('cache-control'), body };
}
async function api(method, p, payload, headers = { 'X-API-Key': API_KEY }) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
  let j = null; try { j = await r.json(); } catch { /* ignore */ }
  return { status: r.status, j };
}

try {
  // 1) MISS → HIT : 두 번째 요청은 캐시에서 같은 HTML 을 즉시 돌려준다.
  const first = await home();
  assert.equal(first.status, 200);
  assert.equal(first.cache, 'MISS', 'first public home request must be MISS');
  assert.equal(first.cacheControl, 'no-cache');
  assert.ok(first.body.includes('캐시 시험 첫 기사'));
  const second = await home();
  assert.equal(second.status, 200);
  assert.equal(second.cache, 'HIT', 'second request must be HIT');
  assert.equal(second.cacheControl, 'no-cache');
  assert.equal(second.body, first.body, 'HIT must return identical HTML');
  // 안전한 추적 파라미터(?utm_source=)만 붙으면 같은 캐시를 쓴다.
  const utm = await home();
  const viaUtm = await fetch(`${base}/?utm_source=newsletter&utm_medium=email`, { headers: { 'user-agent': PC_UA } });
  assert.equal(viaUtm.headers.get('x-home-cache'), 'HIT', 'safe tracking params share the cached home');
  assert.equal(await viaUtm.text(), utm.body);

  // 2) 기기 분리 — 모바일 UA 는 별도 키(첫 요청 MISS → HIT)
  const mobile1 = await home({ 'user-agent': MOBILE_UA });
  assert.equal(mobile1.cache, 'MISS', 'mobile home has its own cache key');
  const mobile2 = await home({ 'user-agent': MOBILE_UA });
  assert.equal(mobile2.cache, 'HIT');
  assert.equal(mobile2.body, mobile1.body);
  const pcAgain = await home();
  assert.equal(pcAgain.cache, 'HIT');

  // 3) 미리보기·임의 쿼리스트링 바이패스 — 캐시를 읽지도 쓰지도 않는다.
  for (const q of ['?preview=1', '?draft=1', '?page=2', '?foo=bar']) {
    const r = await fetch(`${base}/${q}`, { headers: { 'user-agent': PC_UA } });
    assert.equal(r.status, 200, q);
    assert.equal(r.headers.get('x-home-cache'), 'BYPASS', `${q} must bypass home cache`);
  }
  assert.equal((await home()).cache, 'HIT', 'bypass requests must not disturb the cached home');

  // 4) 관리자 로그인(세션 쿠키) 상태 바이패스 + 로그인 화면 상단 '관리자' 노출
  const loginRes = await fetch(`${base}/admin/login`, {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'editor', password: ADMIN_PW }).toString(),
  });
  assert.equal(loginRes.status, 302);
  const setCookie = loginRes.headers.get('set-cookie') || '';
  const sid = (new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(setCookie) || [])[1];
  assert.ok(sid, 'admin login must set session cookie');
  const adminHome = await home({ cookie: `${SESSION_COOKIE}=${decodeURIComponent(sid)}` });
  assert.equal(adminHome.status, 200);
  assert.equal(adminHome.cache, 'BYPASS', 'admin session must bypass home cache');
  assert.notEqual(adminHome.body, first.body, 'admin view renders the viewer-only admin link');
  const afterAdmin = await home();
  assert.equal(afterAdmin.cache, 'HIT');
  assert.equal(afterAdmin.body, first.body, 'admin request must not leak into the public cache');

  // 5) API 기사 등록 → 즉시 무효화(MISS), 다시 HIT
  const created = await api('POST', '/api/onjo/articles', { title: '캐시 무효화 새 기사', body: '새 기사 본문입니다.', category_slug: 'news', status: 'published', reporter: '시험기자' });
  assert.equal(created.status, 201, JSON.stringify(created.j));
  const afterCreate = await home();
  assert.equal(afterCreate.cache, 'MISS', 'article create must invalidate home cache');
  assert.ok(afterCreate.body.includes('캐시 무효화 새 기사'));
  assert.equal((await home()).cache, 'HIT');

  // 6) API 기사 수정(PATCH) → 즉시 무효화
  const newId = created.j.id;
  const patched = await api('PATCH', `/api/onjo/articles/${newId}`, { title: '캐시 무효화 수정 기사', body: '수정된 본문입니다.' });
  assert.equal(patched.status, 200, JSON.stringify(patched.j));
  const afterPatch = await home();
  assert.equal(afterPatch.cache, 'MISS', 'article patch must invalidate home cache');
  assert.ok(afterPatch.body.includes('캐시 무효화 수정 기사'));
  assert.equal((await home()).cache, 'HIT');

  // 6b) 후착 사진 CAS 교체(photo_only) → 즉시 무효화
  {
    const photoFixture = fs.readFileSync(new URL('./fixture-photo-cas.b64', import.meta.url), 'utf8').trim();
    const photoExternal = 'onjo-' + 'b'.repeat(64);
    const photoDraft = await api('POST', '/api/onjo/articles', {
      title: '사진 교체 시험 기사', subtitle: '사진 교체 부제', body: '사진 교체 본문입니다.', reporter: '시험기자',
      category_slug: 'news', status: 'published', external_id: photoExternal,
      image_base64: photoFixture, image_caption: '기존 사진', image_credit: '시험', image_alt: '기존 대체문구',
    });
    assert.equal(photoDraft.status, 201, JSON.stringify(photoDraft.j));
    const a = photoDraft.j.article;
    assert.ok(a.photo_revision, 'photo_revision receipt present');
    assert.equal((await home()).cache, 'MISS');
    assert.equal((await home()).cache, 'HIT');
    const photoRes = await api('PATCH', `/api/onjo/articles/${photoDraft.j.id}`, {
      photo_only: true, expected_external_id: a.external_id, expected_photo_revision: a.photo_revision,
      expected_image_url: a.image, expected_image_sha256: a.image_sha256, image_base64: photoFixture,
      image_caption: '후착 사진', image_credit: '시험', image_alt: '후착 사진 대체문구',
    });
    assert.equal(photoRes.status, 200, JSON.stringify(photoRes.j));
    assert.equal((await home()).cache, 'MISS', 'photo-only CAS patch must invalidate home cache');
    assert.equal((await home()).cache, 'HIT');
  }

  // 7) API 기사 삭제(DELETE, 온조 원본 draft) → 즉시 무효화
  const delExternal = 'onjo-' + 'a'.repeat(64);
  const delDraft = await api('POST', '/api/onjo/articles', { title: '삭제 무효화 시험', body: '삭제 시험 본문입니다.', category_slug: 'news', status: 'draft', external_id: delExternal, reporter: '시험기자' });
  assert.equal(delDraft.status, 201, JSON.stringify(delDraft.j));
  const delGet = await api('GET', `/api/onjo/articles/${delDraft.j.id}`);
  assert.equal(delGet.status, 200);
  const token = delGet.j.withdrawal_token || delGet.j.article.withdrawal_token || delGet.j.article.revision;
  assert.ok(token, 'withdrawal token present');
  assert.equal((await home()).cache, 'MISS');
  assert.equal((await home()).cache, 'HIT');
  const delRes = await api('DELETE', `/api/onjo/articles/${delDraft.j.id}`, {
    external_id: delExternal, title: '삭제 무효화 시험', reporter: '시험기자', withdrawal_token: token, confirm_withdrawal: true,
  });
  assert.equal(delRes.status, 200, JSON.stringify(delRes.j));
  assert.equal((await home()).cache, 'MISS', 'article delete must invalidate home cache');
  assert.equal((await home()).cache, 'HIT');

  // 8) API 배너 등록 → 즉시 무효화
  const banner = await api('POST', '/api/onjo/banners', { title: '캐시 시험 배너', position: 'top', image_url: 'https://news.example.kr/banner.png', link_url: 'https://news.example.kr/', active: true });
  assert.equal(banner.status, 201, JSON.stringify(banner.j));
  assert.equal((await home()).cache, 'MISS', 'banner create must invalidate home cache');
  assert.equal((await home()).cache, 'HIT');

  // 9) 관리자 배너 저장(추가) → 즉시 무효화
  const cookieHeader = `${SESSION_COOKIE}=${decodeURIComponent(sid)}`;
  const adminSave = await fetch(`${base}/admin/banners/save`, {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: cookieHeader },
    body: new URLSearchParams({ _csrf: decodeURIComponent(sid), title: '관리자 등록 배너', position: 'top', image_url: 'https://news.example.kr/admin-banner.png', link_url: 'https://news.example.kr/', active: '1', sort: '1' }).toString(),
  });
  assert.equal(adminSave.status, 302, 'admin banner save redirects back');
  assert.ok(!String(adminSave.headers.get('location') || '').includes('err=1'), 'admin banner save must succeed: ' + adminSave.headers.get('location'));
  assert.equal((await home()).cache, 'MISS', 'admin banner save must invalidate home cache');
  assert.equal((await home()).cache, 'HIT');

  // 10) 관리자 배너 게재 ON/OFF(toggle) → 즉시 무효화
  const bId = banner.j.id;
  const toggle = await fetch(`${base}/admin/banners/${bId}/toggle`, {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: cookieHeader },
    body: new URLSearchParams({ _csrf: decodeURIComponent(sid) }).toString(),
  });
  assert.equal(toggle.status, 302);
  assert.equal((await home()).cache, 'MISS', 'admin banner toggle must invalidate home cache');
  assert.equal((await home()).cache, 'HIT');

  // 11) 관리자 배너 삭제 → 즉시 무효화
  const delBanner = await fetch(`${base}/admin/banners/${bId}/delete`, {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: cookieHeader },
    body: new URLSearchParams({ _csrf: decodeURIComponent(sid) }).toString(),
  });
  assert.equal(delBanner.status, 302);
  assert.equal((await home()).cache, 'MISS', 'admin banner delete must invalidate home cache');
  assert.equal((await home()).cache, 'HIT');

  // 12) 조회수 증가는 캐시를 비우지 않는다 — 기사 페이지 열람 후에도 홈은 HIT
  {
    const list = await api('GET', '/api/onjo/articles?status=published&limit=1');
    const aid = list.j.articles[0].id;
    const articleView = await fetch(`${base}/article/${aid}`, { headers: { 'user-agent': PC_UA } });
    assert.equal(articleView.status, 200);
    assert.equal((await home()).cache, 'HIT', 'view counter update must not invalidate the home cache');
  }

  // 13) TTL 만료 — v15.22 SWR: 만료된 엔트리는 첫 요청에 STALE(기존 HTML 즉시) → 뒤에서 1회 재빌드 → 다음 요청 HIT
  const beforeReset = homeCacheStats();
  assert.ok(beforeReset.hits > 5 && beforeReset.misses > 5 && beforeReset.stores > 5 && beforeReset.invalidations > 5, JSON.stringify(beforeReset));
  resetHomeCache({ ttl: 400 });
  assert.equal((await home()).cache, 'MISS');
  const freshHome = await home();
  assert.equal(freshHome.cache, 'HIT');
  await new Promise((r) => setTimeout(r, 500));
  const revalBefore = homeCacheStats().revalidations;
  const staleHome = await home();
  assert.equal(staleHome.cache, 'STALE', 'expired entry must be served immediately as STALE');
  assert.equal(staleHome.body, freshHome.body, 'STALE must return the previous HTML');
  for (let i = 0; i < 100 && homeCacheStats().revalidations <= revalBefore; i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.equal(homeCacheStats().revalidations, revalBefore + 1, 'STALE must trigger exactly one background rebuild');
  const afterRebuild = await home();
  assert.equal(afterRebuild.cache, 'HIT', 'after background rebuild the next request is HIT');
  resetHomeCache({ ttl: 60_000 });
  assert.equal((await home()).cache, 'MISS');
  assert.equal((await home()).cache, 'HIT');
  assert.equal((await home()).cache, 'HIT');

  // 14) 단위 검증: affectsHomeData / homeCacheKey / 통계
  assert.equal(affectsHomeData('UPDATE articles SET views = views + 1 WHERE id = ?'), false);
  assert.equal(affectsHomeData('UPDATE articles SET title = ? WHERE id = ?'), true);
  assert.equal(affectsHomeData('INSERT INTO banners (title) VALUES (?)'), true);
  assert.equal(affectsHomeData('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'), true);
  assert.equal(affectsHomeData('DELETE FROM categories WHERE id = ?'), true);
  assert.equal(affectsHomeData('INSERT INTO article_comments (article_id) VALUES (?)'), false);
  assert.equal(affectsHomeData('DELETE FROM sessions WHERE token = ?'), false);
  assert.equal(homeCacheKey({ req: { headers: {} }, tenant: { slug: 'x' }, method: 'POST', path: '/', url: new URL('http://h/') }), null);
  assert.equal(homeCacheKey({ req: { headers: {} }, tenant: { slug: 'x' }, method: 'GET', path: '/category/news', url: new URL('http://h/category/news') }), null);
  assert.equal(homeCacheKey({ req: { headers: { cookie: 'foo=1; ns_sid=abc' } }, tenant: { slug: 'x' }, method: 'GET', path: '/', url: new URL('http://h/') }), null);
  assert.equal(homeCacheKey({ req: { headers: {} }, tenant: { slug: 'x' }, method: 'GET', path: '/', url: new URL('http://h/?preview=1') }), null);
  const stats = homeCacheStats();
  assert.ok(stats.hits >= 2 && stats.misses >= 1 && stats.stores >= 1, JSON.stringify(stats));

  // 15) clearHomeCache(slug) 는 그 테넌트 엔트리만 비운다
  clearHomeCache('other');
  assert.equal((await home()).cache, 'HIT');
  clearHomeCache('fixture');
  assert.equal((await home()).cache, 'MISS');

  // 16) DB 핸들 래퍼 안전망 — 홈 데이터 테이블 쓰기만 무효화(조회수 증가 제외)
  {
    const mdb = new DatabaseSync(':memory:'); initSchema(mdb);
    attachHomeCacheInvalidation(mdb, 'hooktest');
    resetHomeCache({ ttl: 60_000 });
    homeCacheSet('hooktest|d', '<html>hook</html>');
    assert.ok(homeCacheGet('hooktest|d'));
    mdb.prepare('UPDATE articles SET views = views + 1').run();
    assert.ok(homeCacheGet('hooktest|d'), 'views update keeps cache');
    mdb.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('site_name', '훅 시험');
    assert.equal(homeCacheGet('hooktest|d'), null, 'settings write invalidates via db hook');
    homeCacheSet('hooktest|d', '<html>hook</html>');
    mdb.prepare('INSERT INTO banners (title, created_at) VALUES (?, ?)').run('훅 배너', new Date().toISOString());
    assert.equal(homeCacheGet('hooktest|d'), null, 'banner write invalidates via db hook');
    mdb.prepare('DELETE FROM categories WHERE id = ?').run(99999);
    mdb.close();
  }

  console.log('PASS home memory cache: MISS→HIT identical HTML, mobile key split, admin/preview bypass, article create/patch/photo/delete + banner create/save/toggle/delete invalidate, views no-invalidate, TTL expiry');
} finally {
  server.close();
  if (prevHq !== undefined) process.env.ONJO_HQ_BOOTSTRAP_TENANT = prevHq;
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
