// v15.25: 크롤러 깊은 페이지 보호 + SEO 정석 (3곳 공통)
//  ① robots.txt — Disallow: /search 추가(기존 /admin · /api/ 유지). /article/ · /sitemap*.xml · /rss.xml · /category/ 는 절대 차단 금지
//  ② 검색 — <meta name="robots" content="noindex,follow"> · page > 20 은 DB 조회 없이 안내(200 · 짧은 캐시) · 1~20쪽은 정상
//  ③ 목록(/articles · /category/* · /photos · 영상판) — page > 50 noindex,follow + Cache-Control: public, max-age=300
//     · page > 10 HTML 5분 메모리 캐시(X-List-Cache: MISS → HIT) · 1~50쪽은 index,follow + no-cache 그대로
//  ④ 홈 · /article/:id · /sitemap.xml · /rss.xml 은 noindex·차단 없음(기존 기사 색인 무손상)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const seoSrc = read('src/views/seo.mjs');
const readerSrc = read('src/routes/reader.mjs');
const pagesSrc = read('src/views/pages.mjs');

/* ---------------------------------- ① 소스 가드 ---------------------------------- */
const { robotsTxt } = await import('../src/views/seo.mjs');
const robots = robotsTxt({ site_url: 'https://www.goodnews365.net' });
assert.ok(/^Disallow: \/search$/m.test(robots), 'robots: Disallow: /search');
assert.ok(/^Disallow: \/admin$/m.test(robots) && /^Disallow: \/api\/$/m.test(robots), 'robots: 기존 /admin · /api/ 유지');
assert.ok(/^Allow: \/$/m.test(robots), 'robots: Allow: / 유지');
assert.ok(robots.includes('Sitemap: https://www.goodnews365.net/sitemap.xml'), 'robots: sitemap 유지');
for (const must of ['/article', '/sitemap', '/rss', '/category']) {
  assert.ok(!new RegExp(`^Disallow: ${must}`, 'm').test(robots), `robots: ${must} 차단 금지`);
}
assert.ok(seoSrc.includes("'Disallow: /search'"), 'seo.mjs: Disallow: /search 리터럴');
assert.ok(pagesSrc.includes('export const LIST_NOINDEX_PAGE = 50;'), 'pages: LIST_NOINDEX_PAGE = 50');
assert.ok(pagesSrc.includes('noindex: Number(total) === 0 || page > totalPages || Number(page) > LIST_NOINDEX_PAGE'), 'pages: 목록 깊은 페이지 noindex');
assert.ok(pagesSrc.includes('noindex: Number(shownTotal) === 0 || page > totalPages || Number(page) > LIST_NOINDEX_PAGE'), 'pages: 영상판 깊은 페이지 noindex');
assert.ok(pagesSrc.includes('pageLimitNotice'), 'pages: 검색 깊은 페이지 안내');
assert.ok(readerSrc.includes('export const SEARCH_PAGE_MAX = 20;'), 'reader: SEARCH_PAGE_MAX = 20');
assert.ok(readerSrc.includes('export const LIST_PAGE_NOINDEX_MAX = 50;'), 'reader: LIST_PAGE_NOINDEX_MAX = 50');
assert.ok(readerSrc.includes('export const LIST_PAGE_CACHE_MIN = 10;'), 'reader: LIST_PAGE_CACHE_MIN = 10');
assert.ok(readerSrc.includes('const LIST_PAGE_CACHE_TTL_MS = 5 * 60_000;'), 'reader: 목록 HTML 캐시 TTL 5분');
assert.ok(readerSrc.includes('public, max-age=300'), 'reader: 깊은 페이지 Cache-Control 5분');

/* ---------------------------------- ② 서버 픽스처 ---------------------------------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-crawler-guard-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({ version: 1, default: 'fixture', tenants: [{ slug: 'fixture', domain: 'fixture.test', name: '크롤러 시험 언론사' }] }));
process.env.DATA_DIR = dataDir;
process.env.TENANT = '';
const prevHq = process.env.ONJO_HQ_BOOTSTRAP_TENANT;
delete process.env.ONJO_HQ_BOOTSTRAP_TENANT;

const { initSchema, setSetting } = await import('../src/db.mjs');
const { createNewsServer } = await import('../server.mjs');
const reader = await import('../src/routes/reader.mjs');

const API_KEY = 'fixture-v1525-key';
let firstId = 0;
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'api_key', API_KEY);
  setSetting(db, 'site_name', '크롤러 시험 언론사');
  setSetting(db, 'site_type', 'classic');
  const nowIso = new Date().toISOString();
  db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run('news', '뉴스', 1, null, nowIso);
  const catId = db.prepare("SELECT id FROM categories WHERE slug = 'news'").get().id;
  const ins = db.prepare(`INSERT INTO articles (title, body, status, category_id, published_at, created_at, updated_at, views, source) VALUES (?, ?, 'published', ?, ?, ?, ?, 0, 'admin')`);
  // 700건 = 12건/쪽 × 59쪽 → /articles · /category/news 모두 50쪽 초과 페이지가 실제로 존재
  for (let i = 0; i < 700; i += 1) {
    const t = new Date(Date.parse(nowIso) - i * 60000).toISOString();
    const info = ins.run(`시험 기사 ${700 - i}`, `본문 테스트 ${i}`, catId, t, t, t);
    if (i === 0) firstId = Number(info.lastInsertRowid);
  }
  db.close();
}

const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const PC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
async function get(p, headers = {}) {
  const t0 = Date.now();
  const r = await fetch(base + p, { headers: { 'user-agent': PC_UA, ...headers }, redirect: 'manual' });
  const body = await r.text();
  return { status: r.status, headers: r.headers, body, ms: Date.now() - t0 };
}
const robotsOf = (html) => (html.match(/<meta name="robots" content="([^"]*)"/) || [])[1];

try {
  // ① robots.txt (라이브 응답)
  let r = await get('/robots.txt');
  assert.equal(r.status, 200);
  assert.ok(/^Disallow: \/search$/m.test(r.body), 'live robots.txt: Disallow: /search');
  assert.ok(!/^Disallow: \/(article|sitemap|rss|category)/m.test(r.body), 'live robots.txt: 기사·사이트맵·RSS·카테고리 차단 없음');

  // ② /articles — 1쪽·50쪽은 index,follow + no-cache
  r = await get('/articles?page=1');
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'index,follow', 'articles p1: index,follow');
  assert.equal(r.headers.get('cache-control'), 'no-cache', 'articles p1: no-cache');
  assert.equal(r.headers.get('x-list-cache'), null, 'articles p1: 캐시 헤더 없음');
  assert.ok(r.body.includes(`/article/${firstId}`), 'articles p1: 기사 목록 정상');

  r = await get('/articles?page=50');
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'index,follow', 'articles p50: index,follow (1~50쪽 색인 유지)');
  assert.equal(r.headers.get('cache-control'), 'no-cache', 'articles p50: HTTP 캐시 없음(no-cache 유지)');
  assert.equal(r.headers.get('x-list-cache'), 'MISS', 'articles p50: page > 10 메모리 캐시 MISS');
  r = await get('/articles?page=50');
  assert.equal(r.headers.get('x-list-cache'), 'HIT', 'articles p50: 두 번째 요청 HIT');
  assert.equal(robotsOf(r.body), 'index,follow', 'articles p50 HIT: index,follow 유지');

  // ③ /articles — 51쪽은 noindex,follow + Cache-Control 5분 + 반복 요청 HIT
  r = await get('/articles?page=51');
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'noindex,follow', 'articles p51: noindex,follow');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=300', 'articles p51: Cache-Control public max-age=300');
  assert.equal(r.headers.get('x-list-cache'), 'MISS', 'articles p51: 첫 요청 MISS');
  const p51 = r.body;
  assert.ok(p51.includes('/article/'), 'articles p51: 기사 목록 본문 정상');

  r = await get('/articles?page=51');
  assert.equal(r.headers.get('x-list-cache'), 'HIT', 'articles p51: 반복 요청 HIT');
  assert.equal(r.body, p51, 'articles p51: 캐시 본문 동일');
  assert.equal(robotsOf(r.body), 'noindex,follow');
  assert.ok(r.ms < 500, 'articles p51 HIT 응답 즉시: ' + r.ms + 'ms');

  // 모바일 UA 는 별도 캐시 키(배너 분기) — 데스크톱 캐시를 재사용하지 않는다
  r = await get('/articles?page=51', { 'user-agent': MOBILE_UA });
  assert.equal(r.headers.get('x-list-cache'), 'MISS', 'articles p51 mobile: 별도 캐시(MISS)');
  assert.equal(robotsOf(r.body), 'noindex,follow');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=300');

  // ④ 범위 밖 깊은 페이지 — 결과 없음 확정 시 깊은 OFFSET 스캔 생략, 그래도 200 · noindex,follow
  r = await get('/articles?page=99999');
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'noindex,follow', 'articles p99999: noindex,follow');
  assert.ok(r.body.includes('empty-box'), 'articles p99999: 빈 목록 안내');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=300');

  // ⑤ /category/* — 같은 규칙
  r = await get('/category/news?page=1');
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'index,follow', 'category p1: index,follow');
  assert.equal(r.headers.get('cache-control'), 'no-cache');
  r = await get('/category/news?page=50');
  assert.equal(robotsOf(r.body), 'index,follow', 'category p50: index,follow');
  assert.equal(r.headers.get('x-list-cache'), 'MISS', 'category p50: page > 10 캐시 MISS');
  assert.equal((await get('/category/news?page=50')).headers.get('x-list-cache'), 'HIT');
  r = await get('/category/news?page=51');
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'noindex,follow', 'category p51: noindex,follow');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=300', 'category p51: Cache-Control 5분');
  assert.equal(r.headers.get('x-list-cache'), 'MISS');
  const c51 = r.body;
  r = await get('/category/news?page=51');
  assert.equal(r.headers.get('x-list-cache'), 'HIT', 'category p51: 반복 요청 HIT');
  assert.equal(r.body, c51);
  assert.ok(c51.includes('/article/'), 'category p51: 기사 목록 본문 정상');

  // ⑥ /search — noindex,follow · 1~20쪽 정상 · 21쪽 이상은 안내(200 · 짧은 캐시)
  r = await get('/search?q=' + encodeURIComponent('테스트') + '&page=1');
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'noindex,follow', 'search p1: noindex,follow');
  assert.ok(r.body.includes('/article/'), 'search p1: 검색 결과 정상');
  assert.ok(!r.body.includes('20쪽까지만'), 'search p1: 제한 안내 없음');

  r = await get('/search?q=' + encodeURIComponent('테스트') + '&page=20');
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'noindex,follow', 'search p20: noindex,follow');
  assert.ok(!r.body.includes('20쪽까지만'), 'search p20: 실제 사용자 검색 정상(제한 안내 없음)');
  assert.equal(r.headers.get('cache-control'), 'no-cache', 'search p20: 기존 캐시 정책 유지');

  r = await get('/search?q=' + encodeURIComponent('테스트') + '&page=21');
  assert.equal(r.status, 200, 'search p21: 200 (400·리다이렉트 금지)');
  assert.equal(robotsOf(r.body), 'noindex,follow', 'search p21: noindex,follow');
  assert.ok(r.body.includes('20쪽까지만'), 'search p21:깔끔한 상한 안내');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=300', 'search p21: 짧은 캐시');
  r = await get('/search?q=' + encodeURIComponent('테스트') + '&page=422');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('20쪽까지만'), 'search p422: 같은 안내');
  assert.ok(r.ms < 500, 'search p422: DB 조회 없이 즉시: ' + r.ms + 'ms');

  // ⑦ 색인 무손상 — 홈 · 기사 · 사이트맵 · RSS
  r = await get('/');
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'index,follow', 'home: index,follow');
  assert.ok(!r.body.includes('noindex'), 'home: noindex 없음');

  r = await get(`/article/${firstId}`);
  assert.equal(r.status, 200);
  assert.equal(robotsOf(r.body), 'index,follow', 'article: index,follow');
  assert.ok(!r.body.includes('noindex'), 'article: noindex 없음');

  r = await get('/sitemap.xml');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('<sitemapindex') || r.body.includes('<urlset'), 'sitemap: XML 정상');
  r = await get('/rss.xml');
  assert.equal(r.status, 200);

  // ⑧ 캐시 초기화 헬퍼
  reader.clearListPageHtmlCache();
  r = await get('/articles?page=51');
  assert.equal(r.headers.get('x-list-cache'), 'MISS', 'clearListPageHtmlCache 후 MISS');

  console.log('PASS: v15.25 크롤러 깊은 페이지 보호 — robots Disallow /search · 검색 20쪽 상한 안내 · 목록 page>50 noindex+Cache-Control · page>10 5분 캐시 MISS→HIT · 홈/기사/사이트맵 무손상');
} finally {
  server.close();
  if (prevHq !== undefined) process.env.ONJO_HQ_BOOTSTRAP_TENANT = prevHq;
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
