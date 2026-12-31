// v14.81: 12-31 P0 장애(굿뉴스365 먹통) 근본 수리 가드
//  ① 짧은 검색어(3글자 미만) LIKE 폴백은 body 전수 스캔 대신 최근 SHORT_SEARCH_WINDOW 건(id 윈도우) 안에서만 찾는다
//  ② 사이트맵은 본문(body) 컬럼을 읽지 않는 경량 조회 + 청크 XML 5분 메모리 캐시
//  ③ 홈 캐시: 디스크 스냅샷(재시작 직후 1회) · 부팅 워밍업(/?_warm=1) · 1초 느린 요청 [slow] 로그 · 검색 HTML 캐시
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const storeSrc = read('src/store.mjs');
const seoSrc = read('src/views/seo.mjs');
const readerSrc = read('src/routes/reader.mjs');
const serverSrc = read('server.mjs');
const hcSrc = read('src/home-cache.mjs');

/* ---------------------------------- ① 소스 가드 ---------------------------------- */
assert.ok(storeSrc.includes('export const SHORT_SEARCH_WINDOW = 5000;'), 'short search window constant');
assert.ok(storeSrc.includes('a.id > (SELECT COALESCE(MAX(id), 0) - ? FROM articles)'), 'short search id window');
assert.ok(storeSrc.includes('WHERE ${VISIBLE_SQL} AND ${shortSearchSql()}'), 'LIKE fallback uses shortSearchSql');
assert.ok(!/WHERE \$\{VISIBLE_SQL\} AND \(a\.title LIKE \? ESCAPE/.test(storeSrc), 'no full-table LIKE fallback left');
assert.ok(storeSrc.includes('export function sitemapArticles('), 'light sitemap query exists');
assert.ok(seoSrc.includes('sitemapArticles(tenant.db, now, { limit, offset })'), 'sitemap uses light query (no body)');
assert.ok(seoSrc.includes('SITEMAP_CHUNK_TTL_MS'), 'sitemap chunk cache');
assert.ok(hcSrc.includes('readHomeSnapshot') && hcSrc.includes('writeHomeSnapshot') && hcSrc.includes('homeSnapshotUsable'), 'home snapshot helpers');
assert.ok(readerSrc.includes("query.get('_warm') === '1'"), 'boot warm marker');
assert.ok(readerSrc.includes('homeSnapshotUsable()'), 'snapshot only before first render');
assert.ok(readerSrc.includes('searchHtmlCache'), 'search html cache');
assert.ok(serverSrc.includes('[slow]') && serverSrc.includes('warmUpBoot'), 'slow log + boot warm-up');

/* ---------------------------------- ② 검색 윈도우 동작 ---------------------------------- */
const { initSchema } = await import('../src/db.mjs');
const store = await import('../src/store.mjs');
const db = new DatabaseSync(':memory:');
initSchema(db);
const now = '2026-12-31T12:00:00.000Z';
db.prepare('INSERT INTO categories (slug, name, sort, created_at) VALUES (?,?,?,?)').run('news', '뉴스', 1, now);
const ins = db.prepare(`INSERT INTO articles (title, subtitle, body, status, category_id, published_at, created_at, updated_at, views, source)
  VALUES (?,?,?,'published',1,?,?,?,0,'admin')`);
const old = '2020-01-01T00:00:00.000Z';
const oldId = Number(ins.run('옛날 소식', '', '아주 오래된 본문 옛날이야기 세종', old, old, old).lastInsertRowid);
for (let i = 0; i < store.SHORT_SEARCH_WINDOW + 5; i += 1) ins.run(`일반 기사 ${i}`, '', '평범한 본문', now, now, now);
const newId = Number(ins.run('세종 새 소식', '', '최근 본문 세종', now, now, now).lastInsertRowid);

// 짧은 검색어(2글자) — 윈도우(최근 5,000건) 안의 기사만 찾는다(윈도우 밖 옛 기사 제외 → 전수 스캔 없음)
const shortHits = store.listSearchVisible(db, '세종', now, { limit: 12, offset: 0 });
assert.deepEqual(shortHits.map((r) => r.id), [newId], 'short query only scans recent window');
assert.equal(store.countSearch(db, '세종', now), 1, 'short query count matches window');
assert.ok(!shortHits.some((r) => r.id === oldId), 'old article outside window excluded');
// 3글자 이상 — 기존 FTS5(trigram) 로 전체 기간 검색 그대로
const ftsHits = store.listSearchVisible(db, '옛날이야기', now, { limit: 12, offset: 0 });
assert.deepEqual(ftsHits.map((r) => r.id), [oldId], '3+ char query still searches all history via FTS');

/* ---------------------------------- ③ 사이트맵 경량 조회 ---------------------------------- */
const smRows = store.sitemapArticles(db, now, { limit: 5, offset: 0 });
assert.ok(smRows.length === 5 && smRows[0].id === newId, 'sitemap rows ordered newest first');
assert.ok(!('body' in smRows[0]), 'sitemap query does not load body column');
assert.ok(smRows[0].title && 'effective_at' in smRows[0], 'sitemap columns present');

/* ---------------------------------- ④ 홈 스냅샷 ---------------------------------- */
const hc = await import('../src/home-cache.mjs');
const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'onjo-snap-'));
try {
  hc.resetHomeCache({ ttl: 60_000 });
  const tenant = { slug: 'fixture', dir: tmpDir };
  assert.equal(hc.homeSnapshotUsable(), true, 'snapshot usable right after boot');
  assert.equal(hc.readHomeSnapshot(tenant, 'fixture|d'), null, 'no snapshot yet');
  const html = '<html><body>스냅샷 홈</body></html>';
  hc.homeCacheSet('fixture|d', html, tenant);
  assert.equal(hc.homeSnapshotUsable(), false, 'after first render snapshot no longer served');
  assert.equal(hc.readHomeSnapshot(tenant, 'fixture|d'), html, 'snapshot written to tenant dir');
  assert.equal(hc.readHomeSnapshot(tenant, 'fixture|m'), null, 'desktop/mobile snapshots separate');
  // 스냅샷 응답 뒤 정상 렌더로 넘어가기 위한 짧은 TTL 오버라이드
  hc.resetHomeCache({ ttl: 60_000 });
  hc.homeCacheSet('fixture|d', html, null, 15_000);
  assert.ok(hc.homeCacheGet('fixture|d') === html, 'cache holds snapshot html');
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}

console.log('PASS v1481-slow-search-guard');
