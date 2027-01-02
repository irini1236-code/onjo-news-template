// v15.36: /llms.txt — 사이트별 설정·DB 동적 생성 · 공개(published) 최신 10건만 · draft/엠바고/삭제 제외
//         · 주요 섹션(카테고리 트리) · rss/sitemap/articles/robots 링크 · robots.txt 무변경 · 보안 헤더
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-llms-'));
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
process.env.HUB_FEED_WORKER_ENABLED = '0';
for (const k of ['RAILWAY_ENVIRONMENT', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_ENVIRONMENT_NAME', 'RAILWAY_PROJECT_ID', 'RAILWAY_PUBLIC_DOMAIN', 'RAILWAY_STATIC_URL', 'RAILWAY_PRIVATE_DOMAIN', 'RAILWAY_SERVICE_NAME', 'SITE_URL', 'ALLOWED_HOSTS', 'ONJO_ALLOWED_HOSTS', 'ONJO_HQ_BOOTSTRAP_TENANT', 'ONJO_LICENSE_URL', 'ONJO_LICENSE_HOST', 'ONJO_LICENSE_KEY', 'ONJO_LICENSE_TENANT_SLUG', 'HUB_INGEST_TOKEN']) delete process.env[k];

const { initSchema, setSetting, getAllSettings } = await import('../src/db.mjs');
const { robotsTxt } = await import('../src/views/seo.mjs');
const { createNewsServer } = await import('../server.mjs');

const NOW = Date.now();
const iso = (msAgo) => new Date(NOW - msAgo).toISOString();
let publishedIds = {};

{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'site_name', '시험 신문');
  setSetting(db, 'tagline', '지역의 오늘을 전하는 시험 언론');
  setSetting(db, 'site_description', '시험 신문은 지역 소식을 빠르게 전하는 인터넷신문입니다.');
  setSetting(db, 'domain', 'fixture.test');
  setSetting(db, 'site_url', 'https://fixture.test');

  const insCat = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)');
  const politicsId = Number(insCat.run('politics', '정치', 1, null, iso(0)).lastInsertRowid);
  insCat.run('sejong', '세종시', 2, politicsId, iso(0));
  const economyId = Number(insCat.run('economy', '경제', 3, null, iso(0)).lastInsertRowid);
  // 이름에 '>' 가 든 비표시(팬텀) 1차 카테고리 — 공개 메뉴·사이트맵과 같이 llms.txt 에서도 빠진다.
  const phantomId = Number(insCat.run('phantom-parent', '지역>세종', 4, null, iso(0)).lastInsertRowid);
  insCat.run('phantom-child', '숨김하위', 5, phantomId, iso(0));

  const insArt = db.prepare(`INSERT INTO articles (external_id, title, subtitle, body, category_id, reporter, status, embargo_at, published_at, created_at, updated_at, source)
    VALUES (NULL, ?, ?, '본문', ?, '시험 기자', ?, ?, ?, ?, ?, 'admin')`);
  // 공개 기사 12건 — 1번이 가장 최신, 12번이 가장 오래됨.
  for (let i = 1; i <= 12; i += 1) {
    const at = iso(i * 3600_000);
    publishedIds[i] = Number(insArt.run(`발행 기사 ${i}`, `부제 ${i}`, i % 2 ? politicsId : economyId, 'published', null, at, at, at).lastInsertRowid);
  }
  // 줄바꿈·대괄호가 든 제목도 한 줄 마크다운 링크로 안전하게 정리된다.
  publishedIds.weird = Number(insArt.run('줄바꿈\n[특집] 제목', '', politicsId, 'published', null, iso(30 * 60_000), iso(30 * 60_000), iso(30 * 60_000)).lastInsertRowid);
  // 비공개·엠바고(미해제)·엠바고(해제 시각 지남)·삭제 — 어느 것도 llms.txt 에 나오면 안 된다.
  publishedIds.draft = Number(insArt.run('등록대기 비공개 기사', '', politicsId, 'draft', null, null, iso(60_000), iso(60_000)).lastInsertRowid);
  publishedIds.embargoFuture = Number(insArt.run('미래 엠바고 기사', '', politicsId, 'embargo', iso(-3600_000), null, iso(60_000), iso(60_000)).lastInsertRowid);
  publishedIds.embargoPast = Number(insArt.run('해제된 엠바고 기사', '', politicsId, 'embargo', iso(3600_000), null, iso(60_000), iso(60_000)).lastInsertRowid);
  db.prepare('DELETE FROM articles WHERE id = ?').run(publishedIds[12]);
  db.close();
}

const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function get(pathname, headers = {}) {
  const r = await fetch(base + pathname, { headers, redirect: 'manual' });
  return { status: r.status, headers: r.headers, body: await r.text() };
}

try {
  /* ---------- 1) 응답 헤더 — 200 · UTF-8 text/plain · 1시간 캐시 · 보안 헤더 ---------- */
  const r = await get('/llms.txt');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=3600');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(r.headers.get('content-security-policy'), "frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
  assert.equal(r.headers.get('strict-transport-security'), null, '평문 HTTP 에서는 HSTS 없음');
  const httpsReq = await get('/llms.txt', { 'x-forwarded-proto': 'https' });
  assert.equal(httpsReq.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains', 'HTTPS 프록시에서 HSTS 포함(보안 헤더 5종)');
  const body = r.body;

  /* ---------- 2) 사이트 정보 — 설정값 그대로(하드코딩 없음) ---------- */
  assert.ok(body.startsWith('# 시험 신문\n\n'), body.slice(0, 60));
  assert.ok(body.includes('> 지역의 오늘을 전하는 시험 언론'));
  assert.ok(body.includes('시험 신문은 지역 소식을 빠르게 전하는 인터넷신문입니다.'));
  assert.ok(body.includes('- 정식 도메인: https://fixture.test'));
  assert.ok(!/굿뉴스365|시사픽|호서/.test(body), '특정 언론사명 하드코딩 없음');

  /* ---------- 3) 주요 섹션 — 공개 카테고리 트리(팬텀 제외) ---------- */
  assert.ok(body.includes('## 주요 섹션'));
  assert.ok(body.includes('- [홈](https://fixture.test/)'));
  assert.ok(body.includes('- [전체 기사](https://fixture.test/articles)'));
  assert.ok(body.includes('- [정치](https://fixture.test/category/politics)'));
  assert.ok(body.includes('  - [세종시](https://fixture.test/category/sejong)'));
  assert.ok(body.includes('- [경제](https://fixture.test/category/economy)'));
  assert.ok(!body.includes('지역>세종') && !body.includes('phantom'), '비표시(팬텀) 카테고리 제외');
  assert.ok(!body.includes('숨김하위'), '팬텀 하위 카테고리 제외');

  /* ---------- 4) 최근 발행 기사 — 공개(published) 최신 10건만 ---------- */
  const recentBlock = body.split('## 최근 발행 기사')[1].split('## 피드 및 색인')[0];
  const items = recentBlock.split('\n').filter((l) => l.startsWith('- ['));
  assert.equal(items.length, 10, '최대 10건');
  assert.ok(items[0].startsWith('- [줄바꿈 (특집) 제목](https://fixture.test/article/'), '줄바꿈·대괄호 제목 한 줄 정리: ' + items[0]);
  assert.ok(body.includes(`[발행 기사 1](https://fixture.test/article/${publishedIds[1]})`));
  assert.ok(body.includes(`[발행 기사 9](https://fixture.test/article/${publishedIds[9]})`));
  assert.ok(!body.includes(`[발행 기사 10](`) && !body.includes(`[발행 기사 11](`) && !body.includes(`[발행 기사 12](`), '11·12번째 오래된 기사·삭제된 기사 제외(최신 10건 상한)');
  assert.ok(!body.includes('등록대기 비공개 기사'), 'draft 미노출');
  assert.ok(!body.includes('미래 엠바고 기사'), '엠바고(미해제) 미노출');
  assert.ok(!body.includes('해제된 엠바고 기사'), '엠바고 기사 미노출');
  assert.ok(/발행 기사 1\]\([^)]+\) — 정치 · \d{4}-\d{2}-\d{2}/.test(body), '카테고리·발행일(YYYY-MM-DD) 표기');

  /* ---------- 5) 피드·색인 링크 ---------- */
  assert.ok(body.includes('## 피드 및 색인'));
  assert.ok(body.includes('- [RSS](https://fixture.test/rss.xml)'));
  assert.ok(body.includes('- [사이트맵](https://fixture.test/sitemap.xml)'));
  assert.ok(body.includes('- [전체 기사 목록](https://fixture.test/articles)'));
  assert.ok(body.includes('- [robots.txt](https://fixture.test/robots.txt)'));

  /* ---------- 6) robots.txt 무변경 ---------- */
  const rob = await get('/robots.txt');
  assert.equal(rob.status, 200);
  const settings = getAllSettings(new DatabaseSync(path.join(tenantDir, 'site.db')));
  assert.equal(rob.body, robotsTxt(settings), 'robots.txt 내용 동일');
  assert.ok(rob.body.includes('Disallow: /admin') && rob.body.includes('Disallow: /api/') && rob.body.includes('Disallow: /search'));
  assert.ok(rob.body.includes('Sitemap: https://fixture.test/sitemap.xml'));
  assert.ok(!rob.body.includes('llms'), 'robots.txt 에 llms.txt 언급 없음(무변경)');

  /* ---------- 7) 동적 생성 — 설정을 바꾸면 다음 요청에 바로 반영 ---------- */
  {
    const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
    setSetting(db, 'site_name', '새 이름 신문');
    setSetting(db, 'tagline', '바뀐 태그라인');
    db.close();
  }
  const r2 = await get('/llms.txt');
  assert.equal(r2.status, 200);
  assert.ok(r2.body.startsWith('# 새 이름 신문\n\n> 바뀐 태그라인'), r2.body.slice(0, 80));
  assert.ok(!r2.body.includes('# 시험 신문'));
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('v1536 llms.txt test OK');
