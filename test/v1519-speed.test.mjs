// v15.19: ⚡ 속도 최적화(무중단 · 0원)
//  ① Google Fonts 렌더 차단 제거 — media=print + onload=this.media='all' + <noscript> 폴백 (폰트·굵기·display=swap 유지)
//  ② /assets/* 장기 캐시(public, max-age=31536000, immutable) + 약한 ETag(W/"size-mtimeMs") + If-None-Match 304
//     · HTML 은 기존 Cache-Control: no-cache 유지
//  ③ 기사 대표 이미지 decoding="async" 보완
//  ④ media.onjo.kr preconnect 추가
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const layoutSrc = read('src/views/layout.mjs');
const pagesSrc = read('src/views/pages.mjs');
const serverSrc = read('server.mjs');

/* ---------------- 정적 소스 확인 ---------------- */
assert.ok(layoutSrc.includes('media="print" onload="this.media=\'all\'"'), 'Google Fonts 를 media=print + onload 로 비차단 로딩');
assert.ok(layoutSrc.includes('<noscript><link rel="stylesheet" href="${fontsHref}"></noscript>'), 'noscript 폴백 링크');
assert.ok(layoutSrc.includes('rel="preconnect" href="https://media.onjo.kr" crossorigin'), 'media.onjo.kr preconnect');
assert.equal((layoutSrc.match(/fonts\.googleapis\.com\/css2\?family=Noto\+Sans\+KR:wght@400;500;700;800&family=Noto\+Serif\+KR:wght@700;900&display=swap/g) || []).length, 1, '폰트 URL(패밀리·굵기·display=swap) 100% 동일 1개');
assert.ok(serverSrc.includes("'public, max-age=31536000, immutable'"), '/assets 장기 캐시 상수');
assert.ok(serverSrc.includes("'ETag': etag") && serverSrc.includes('if-none-match'), 'serveFile ETag + 304');
assert.ok(serverSrc.includes("'Cache-Control': cacheControl, 'ETag': etag") || serverSrc.includes("'Cache-Control': cacheControl, 'ETag': etag,"), '304 응답에 Cache-Control·ETag');
assert.ok(pagesSrc.includes('fetchpriority="high" decoding="async"'), '기사 대표 이미지 decoding="async"');

/* ---------------- 실제 서버 확인 ---------------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-speed-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: '속도 시험 언론사' }],
}));
process.env.DATA_DIR = dataDir;
process.env.TENANT = '';
const prevHq = process.env.ONJO_HQ_BOOTSTRAP_TENANT;
delete process.env.ONJO_HQ_BOOTSTRAP_TENANT;

const { initSchema, setSetting } = await import('../src/db.mjs');
const { createNewsServer } = await import('../server.mjs');

const API_KEY = 'fixture-speed-key';
const now = new Date().toISOString();
{
  const db = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(db);
  setSetting(db, 'api_key', API_KEY);
  setSetting(db, 'site_name', '속도 시험 언론사');
  setSetting(db, 'site_type', 'classic');
  db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run('news', '뉴스', 1, null, now);
  const catId = db.prepare('SELECT id FROM categories WHERE slug = ?').get('news').id;
  db.prepare(`INSERT INTO articles (title, body, status, category_id, published_at, created_at, updated_at, views, source) VALUES (?, ?, 'published', ?, ?, ?, ?, 0, 'admin')`)
    .run('속도 시험 첫 기사', '본문 첫 기사입니다.', catId, now, now, now);
  db.close();
}

const server = createNewsServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const PC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36';

try {
  // ① 홈 HTML — 비차단 폰트 + noscript + preconnect, HTML 은 no-cache 유지
  const home = await fetch(`${base}/`, { headers: { 'user-agent': PC_UA } });
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('cache-control'), 'no-cache', 'HTML 은 기존 no-cache 유지');
  const html = await home.text();
  const fontsTag = 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;800&family=Noto+Serif+KR:wght@700;900&display=swap';
  assert.ok(html.includes(`<link rel="stylesheet" href="${fontsTag}" media="print" onload="this.media='all'">`), '홈 HTML — 비차단 Google Fonts 링크');
  assert.ok(html.includes(`<noscript><link rel="stylesheet" href="${fontsTag}"></noscript>`), '홈 HTML — noscript 폴백');
  assert.equal(html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '').includes(`<link rel="stylesheet" href="${fontsTag}">`), false, '렌더 차단 Google Fonts 링크 0개(noscript 제외)');
  assert.ok(html.includes('<link rel="preconnect" href="https://media.onjo.kr" crossorigin>'), '홈 HTML — media.onjo.kr preconnect');
  assert.ok(/\/assets\/style\.css\?v=\d+/.test(html), 'style.css 버전 쿼리 유지');
  assert.ok(/\/assets\/pwa\.css\?v=1/.test(html), 'pwa.css 유지');

  // ② /assets/* — 1년 immutable + ETag + 304
  const assetPath = (html.match(/\/assets\/(style\.css\?v=\d+)/) || [])[1];
  assert.ok(assetPath, '홈 HTML 에서 style.css?v= 경로 추출');
  const a1 = await fetch(`${base}/assets/${assetPath}`, { headers: { 'user-agent': PC_UA } });
  assert.equal(a1.status, 200);
  assert.equal(a1.headers.get('cache-control'), 'public, max-age=31536000, immutable', '/assets 1년 immutable');
  const etag = a1.headers.get('etag');
  assert.ok(/^W\/"\d+-\d+"$/.test(etag || ''), `약한 ETag 형식 W/"size-mtimeMs" (${etag})`);
  const buf1 = await a1.arrayBuffer();
  assert.ok(buf1.byteLength > 1000, 'style.css 본문 수신');

  const a2 = await fetch(`${base}/assets/${assetPath}`, { headers: { 'user-agent': PC_UA, 'if-none-match': etag } });
  assert.equal(a2.status, 304, 'If-None-Match 일치 → 304');
  assert.equal(a2.headers.get('etag'), etag, '304 에도 ETag');
  assert.equal(a2.headers.get('cache-control'), 'public, max-age=31536000, immutable', '304 에도 Cache-Control');
  assert.equal((await a2.arrayBuffer()).byteLength, 0, '304 본문 0바이트');

  const a3 = await fetch(`${base}/assets/${assetPath}`, { headers: { 'user-agent': PC_UA, 'if-none-match': 'W/"0-0"' } });
  assert.equal(a3.status, 200, '다른 ETag → 200 전체 응답');
  await a3.arrayBuffer();

  const headRes = await fetch(`${base}/assets/${assetPath}`, { method: 'HEAD', headers: { 'user-agent': PC_UA } });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('etag'), etag, 'HEAD 에도 ETag');

  const missing = await fetch(`${base}/assets/__no_such_asset__.css`, { headers: { 'user-agent': PC_UA } });
  assert.equal(missing.status, 404, '없는 자산은 404');

  // ③ 기사 대표 이미지 decoding="async"
  const created = await fetch(`${base}/api/onjo/articles`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-API-Key': API_KEY },
    body: JSON.stringify({ title: '대표 이미지 시험 기사', body: '본문에는 사진 태그가 없습니다.', category_slug: 'news', status: 'published', reporter: '시험기자', image: 'https://media.onjo.kr/test-hero.webp' }),
  });
  assert.equal(created.status, 201, `기사 생성 201 (${created.status})`);
  const artId = (await created.json()).id;
  const art = await fetch(`${base}/article/${artId}`, { headers: { 'user-agent': PC_UA } });
  assert.equal(art.status, 200);
  const artHtml = await art.text();
  assert.ok(artHtml.includes('fetchpriority="high" decoding="async"'), '기사 대표 이미지에 decoding="async"');
  assert.equal(art.headers.get('cache-control'), 'no-cache', '기사 HTML 도 no-cache 유지');
} finally {
  await new Promise((r) => server.close(r));
  if (prevHq === undefined) delete process.env.ONJO_HQ_BOOTSTRAP_TENANT; else process.env.ONJO_HQ_BOOTSTRAP_TENANT = prevHq;
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v15.19 속도 최적화 — 비차단 Google Fonts(media=print+noscript) · media.onjo.kr preconnect · /assets 1년 immutable+ETag 304 · 기사 대표 이미지 decoding=async · HTML no-cache 유지');
