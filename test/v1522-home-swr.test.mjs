// v15.22: 굿뉴스365 홈 콜드 캐시 6.89초(15초 타임아웃) 근본 수리 — stale-while-revalidate + single-flight (3곳 공통)
//   · fresh(<TTL): HIT 즉시
//   · stale(TTL~10분): 첫 요청도 STALE 로 기존 HTML 즉시(0초 대기) + 뒤에서 딱 1회만 비동기 재빌드 → 다음 요청 HIT
//   · 콘텐츠 쓰기 무효화(clearHomeCache)는 즉시 비움 — STALE 로 내보내지 않는다
//   · LIVE TTL 보정·스냅샷처럼 짧은 TTL 을 직접 준 엔트리는 STALE 로 내보내지 않는다
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-home-swr-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({ version: 1, default: 'fixture', tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'SWR 시험 언론사' }] }));
process.env.DATA_DIR = dataDir;
process.env.TENANT = '';
const prevHq = process.env.ONJO_HQ_BOOTSTRAP_TENANT;
delete process.env.ONJO_HQ_BOOTSTRAP_TENANT;

const { initSchema, setSetting } = await import('../src/db.mjs');
const hc = await import('../src/home-cache.mjs');
const { resetHomeCache, homeCacheStats, homeCacheSet, homeCachePeek, homeCacheGet, homeCacheGeneration, clearHomeCache, setHomeCacheTtl, setHomeCacheStaleMs } = hc;
const { createNewsServer } = await import('../server.mjs');
const reader = await import('../src/routes/reader.mjs');

const API_KEY = 'fixture-swr-key';
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'api_key', API_KEY);
  setSetting(db, 'site_name', 'SWR 시험 언론사');
  setSetting(db, 'site_type', 'classic');
  db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run('news', '뉴스', 1, null, new Date().toISOString());
  const catId = db.prepare('SELECT id FROM categories WHERE slug = ?').get('news').id;
  const now = new Date().toISOString();
  const ins = db.prepare(`INSERT INTO articles (title, body, status, category_id, published_at, created_at, updated_at, views, source) VALUES (?, ?, 'published', ?, ?, ?, ?, 0, 'admin')`);
  ins.run('SWR 첫 기사', '본문 첫 기사입니다.', catId, now, now, now);
  ins.run('SWR 둘째 기사', '본문 둘째 기사입니다.', catId, now, now, now);
  db.close();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
resetHomeCache({ ttl: 300, stale: 60_000 });
const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const PC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
async function home(headers = {}) {
  const t0 = Date.now();
  const r = await fetch(`${base}/`, { headers: { 'user-agent': PC_UA, ...headers }, redirect: 'manual' });
  const body = await r.text();
  return { status: r.status, cache: r.headers.get('x-home-cache'), body, ms: Date.now() - t0 };
}
async function api(method, p, payload) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'X-API-Key': API_KEY }, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
  let j = null; try { j = await r.json(); } catch { /* ignore */ }
  return { status: r.status, j };
}
async function waitFor(check, maxMs = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    if (check()) return true;
    await sleep(10);
  }
  return check();
}

try {
  // 1) MISS → HIT
  const first = await home();
  assert.equal(first.cache, 'MISS');
  assert.ok(first.body.includes('SWR 첫 기사'));
  const second = await home();
  assert.equal(second.cache, 'HIT');
  assert.equal(second.body, first.body);

  // 2) TTL 만료 직후 첫 요청도 STALE 로 즉시 + single-flight(동시 4건이어도 재빌드 1회)
  await sleep(360);
  const rev0 = homeCacheStats().revalidations;
  const burst = await Promise.all([home(), home(), home(), home()]);
  for (const r of burst) {
    assert.equal(r.status, 200);
    assert.ok(r.cache === 'STALE' || r.cache === 'HIT', `unexpected cache header ${r.cache}`);
    assert.ok(r.body.includes('SWR 첫 기사'));
  }
  assert.ok(burst.some((r) => r.cache === 'STALE'), 'expired entry first request must be STALE');
  assert.ok(await waitFor(() => homeCacheStats().revalidations > rev0), 'background rebuild must complete');
  await sleep(80);
  assert.equal(homeCacheStats().revalidations, rev0 + 1, 'single-flight: exactly one rebuild for the burst');
  const afterRebuild = await home();
  assert.equal(afterRebuild.cache, 'HIT', 'next request after rebuild is HIT');

  // 3) 콘텐츠 쓰기 무효화는 즉시 비운다 — TTL 이 지난 상태여도 STALE 이 아니라 MISS
  await sleep(360); // 캐시 만료 상태로 만든 뒤 기사 등록(무효화)
  const created = await api('POST', '/api/onjo/articles', { title: 'SWR 무효화 새 기사', body: '새 기사 본문입니다.', category_slug: 'news', status: 'published', reporter: '시험기자' });
  assert.equal(created.status, 201, JSON.stringify(created.j));
  const afterCreate = await home();
  assert.equal(afterCreate.cache, 'MISS', 'invalidated cache must be MISS (not STALE)');
  assert.ok(afterCreate.body.includes('SWR 무효화 새 기사'));
  assert.equal((await home()).cache, 'HIT');

  // 4) STALE 응답은 그 직전 HTML, 재빌드는 최신 DB 내용 — 콘텐츠가 바뀌어도 첫 요청은 옛 HTML 로 즉시
  //   (무효화 훅을 타지 않는 별도 연결로 기사를 넣어 'TTL 만료 + 내용 변경' 상황을 만든다)
  {
    await sleep(360);
    const db2 = new DatabaseSync(path.join(tenantDir, 'site.db'));
    const now = new Date().toISOString();
    db2.prepare(`INSERT INTO articles (title, body, status, category_id, published_at, created_at, updated_at, views, source) VALUES (?, ?, 'published', (SELECT id FROM categories WHERE slug='news'), ?, ?, ?, 0, 'admin')`).run('SWR 재빌드 반영 기사', '새 본문', now, now, now);
    db2.close();
    const rev1 = homeCacheStats().revalidations;
    const stale = await home();
    assert.equal(stale.cache, 'STALE');
    assert.ok(!stale.body.includes('SWR 재빌드 반영 기사'), 'STALE returns the previous cached HTML immediately');
    assert.ok(await waitFor(() => homeCacheStats().revalidations > rev1), 'rebuild finishes');
    const fresh = await home();
    assert.equal(fresh.cache, 'HIT');
    assert.ok(fresh.body.includes('SWR 재빌드 반영 기사'), 'rebuilt cache reflects the latest content');
  }

  // 5) 모바일 키도 따로 SWR (기기별 캐시 분리 유지)
  {
    setHomeCacheTtl(200);
    resetHomeCache({ ttl: 200, stale: 60_000 });
    const m1 = await home({ 'user-agent': MOBILE_UA });
    assert.equal(m1.cache, 'MISS');
    assert.equal((await home({ 'user-agent': MOBILE_UA })).cache, 'HIT');
    await sleep(260);
    const rev = homeCacheStats().revalidations;
    const mStale = await home({ 'user-agent': MOBILE_UA });
    assert.equal(mStale.cache, 'STALE');
    assert.ok(await waitFor(() => homeCacheStats().revalidations > rev), 'mobile rebuild finishes');
    const mAfter = await home({ 'user-agent': MOBILE_UA });
    assert.equal(mAfter.cache, 'HIT');
    assert.equal(mAfter.body, m1.body);
  }

  // 6) 단위 — LIVE TTL 보정(ttlOverride) 엔트리는 STALE 금지 · stale 창过期 · 세대 불일치 저장 거부
  {
    resetHomeCache({ ttl: 60_000, stale: 60_000 });
    homeCacheSet('u|d', '<html>u</html>', null, 40); // ttlOverride(생중계 보정·스냅샷 등)
    await sleep(60);
    assert.equal(homeCachePeek('u|d'), null, 'ttlOverride entries must never be served stale');
    resetHomeCache({ ttl: 40, stale: 60 });
    homeCacheSet('w|d', '<html>w</html>');
    await sleep(60);
    assert.equal(homeCacheGet('w|d'), null, 'expired entry is not fresh');
    const stalePeek = homeCachePeek('w|d');
    assert.equal(stalePeek && stalePeek.state, 'stale');
    assert.equal(homeCacheStats().staleHits, 1, 'staleHits counted');
    await sleep(80);
    assert.equal(homeCachePeek('w|d'), null, 'entry past stale window is evicted');
    resetHomeCache({ ttl: 60_000, stale: 60_000 });
    const gen = homeCacheGeneration();
    clearHomeCache('x');
    assert.equal(homeCacheSet('x|d', '<html>x</html>', null, 0, gen), false, 'stale-generation rebuild result is discarded');
    assert.equal(homeCachePeek('x|d'), null);
    setHomeCacheTtl(60_000);
    setHomeCacheStaleMs(10 * 60_000);
  }
  console.log('PASS: v15.22 홈 SWR + single-flight — STALE 즉시 응답 · 재빌드 1회 · 무효화 MISS · 모바일 분리 · LIVE TTL STALE 금지');
} finally {
  server.close();
  if (prevHq !== undefined) process.env.ONJO_HQ_BOOTSTRAP_TENANT = prevHq;
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
