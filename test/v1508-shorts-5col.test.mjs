// v15.08: 통합 다크 영상판(롱폼 video_wide + 바로 아래 쇼츠 video_shorts) 쇼츠 줄 7칸 초슬림 → 5칸 확장
//   ① 데스크톱: repeat(5, minmax(0, 1fr)) · gap 14px · 4:5 썸네일(radius 14) · 재생 44px(아이콘 24) · 제목 13.5px/1.35 · 메타 11.5px/1.3 · 카드 gap 5
//   ② 태블릿(≤1120px): 3칸 · 모바일(≤680px): 3칸 gap 10px 유지
//   ③ 헤더줄 숨김 · 쇼츠 배지 숨김 · 다크 극장판 배경 연결 100% 유지 · 독립 video_shorts 기본 규칙(5열 gap 16 · 3:4) 무변경
//   ④ style.css?v=88
//   ⑤ 실서버 E2E — video_wide 바로 아래 video_shorts 인접 배치 · 쇼츠 카드 렌더 · 홈이 style.css?v=88 사용
//   ⑥ v15.08 함께 — video_wide 에 video_theater 의 ‹ › 3장씩 넘기기(data-vb-nav · data-video-board · data-vb-per) 복원 · 최대 12개(4쪽)
//   ⑦ v15.08 확정 — /category/video 전체 탭 1쪽: 대표 롱폼 1 + 롱폼 4열×2줄(8개) + 쇼츠 큰 1줄 5칸(최대 5개) · v15.24: 전체 탭 하단 페이지 넘김 제거(섹션 '롱폼/쇼츠 전체 보기 ›' 단추로 각 탭 이동 · wide 탭 2쪽부터 ?type=wide&page=N · 12개씩)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setSetting } from '../src/db.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const hasModules = fs.existsSync(new URL('../src/home-modules.mjs', import.meta.url));

/* ============================================================
 * 1) 소스 · CSS 가드
 * ============================================================ */
const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=89'), 'layout: style.css?v=88');
assert.ok(!layoutSrc.includes('/assets/style.css?v=80'), 'layout: v80 제거');
const css = read('src/public/style.css');
assert.ok(css.includes('통합 다크 영상판 — 롱폼 바로 아래 쇼츠 5열 확장 (v15.08'), 'CSS: v15.08 블록 표시');
// ① 데스크톱 5칸 확장
assert.ok(css.includes('> .feed-shorts .shorts-row { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; }'), 'CSS: 통합 영상판 쇼츠 5열 · gap 14px');
assert.ok(!css.includes('> .feed-shorts .shorts-row { grid-template-columns: repeat(7, minmax(0, 1fr));'), 'CSS: 7열 규칙 제거');
assert.ok(css.includes('> .feed-shorts .shorts-card { gap: 5px; }'), 'CSS: 쇼츠 카드 gap 5px');
assert.ok(css.includes('> .feed-shorts .shorts-thumb { aspect-ratio: 4 / 5; border-radius: 14px; }'), 'CSS: 쇼츠 썸네일 4:5 · radius 14');
assert.ok(css.includes('> .feed-shorts .shorts-play { width: 44px; height: 44px; }'), 'CSS: 재생 버튼 44px');
assert.ok(css.includes('> .feed-shorts .shorts-play svg { width: 24px; height: 24px; }'), 'CSS: 재생 아이콘 24px');
assert.ok(css.includes('> .feed-shorts .shorts-title { font-size: 13.5px; line-height: 1.35; }'), 'CSS: 제목 13.5px/1.35');
assert.ok(css.includes('> .feed-shorts .shorts-meta { font-size: 11.5px; line-height: 1.3; }'), 'CSS: 메타 11.5px/1.3');
// ② 태블릿 3칸 · 모바일 3칸 유지
assert.ok(css.includes('@media (max-width: 1120px) {\n  .home-feed .home-modules > .home-module[data-home-module="video_wide"] + .home-module[data-home-module="video_shorts"] > .feed-shorts { padding: 6px 20px 16px; }\n  .home-feed .home-modules > .home-module[data-home-module="video_wide"] + .home-module[data-home-module="video_shorts"] > .feed-shorts .shorts-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }'), 'CSS: 태블릿(≤1120) 3칸');
assert.ok(css.includes('  .home-feed .home-modules > .home-module[data-home-module="video_wide"] + .home-module[data-home-module="video_shorts"] > .feed-shorts .shorts-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }'), 'CSS: 모바일(≤680) 3칸 · gap 10px');
// ③ 유지 항목 — 헤더줄 숨김 · 배지 숨김 · 다크 극장판 연결
assert.ok(css.includes('> .feed-shorts .feed-head { display: none; }'), 'CSS 유지: 쇼츠 헤더줄 숨김');
assert.ok(css.includes('> .feed-shorts .shorts-tag { display: none; }'), 'CSS 유지: 쇼츠 배지 숨김');
assert.ok(css.includes(':has(+ .home-module[data-home-module="video_shorts"]) > .video-wide {'), 'CSS 유지: 롱폼 하단 여백 연결');
assert.ok(css.includes('linear-gradient(135deg, rgba(10, 18, 34, .95) 0%, rgba(36, 48, 70, .90) 48%, rgba(16, 22, 34, .96) 100%)'), 'CSS 유지: 통합 다크 극장판 배경');
// ⑥ v15.08 함께 — video_wide 에 ‹ › 3장씩 넘기기 복원
if (hasModules) {
  const homeSrc = read('src/views/home.mjs');
  const wideCase = homeSrc.slice(homeSrc.indexOf("case 'video_wide':"), homeSrc.indexOf("case 'video_shorts':"));
  assert.ok(wideCase.includes('Math.min(12, count * 4)'), 'home: video_wide 최대 12개(4쪽) 로드');
  assert.ok(wideCase.includes('data-vb-card'), 'home: video_wide 카드 data-vb-card');
  assert.ok(wideCase.includes('data-video-board') && wideCase.includes('data-vb-per="${count}"'), 'home: video_wide 넘기기 보드');
  assert.ok(wideCase.includes('data-vb-nav') && wideCase.includes('data-vb-prev') && wideCase.includes('data-vb-next'), 'home: video_wide ‹ › 단추');
  const readerSrc = read('src/routes/reader.mjs');
  assert.ok(readerSrc.includes("const videosWide = feedModOn('video_wide')\n    ? store.mediaArticles(db, now, { flag: 'is_main_video', categoryIds: videoCatScope, limit: 12, shape: 'wide' })"), 'reader: videosWide limit 12');
  const pagesSrc = read('src/views/pages.mjs');
  assert.ok(pagesSrc.includes("const showShorts = tab === 'shorts' || (isAll && page === 1 && counts.shorts > 0);"), 'pages: 전체 탭 쇼츠 섹션은 1쪽만');
  assert.ok(pagesSrc.includes("${emptyAll ? emptyBox : ''}`.trim()"), 'v15.24: 전체 탭에는 페이지 넘김 없음');
  assert.ok(pagesSrc.includes("const pagQuery = (mode === 'both' && (tab === 'wide' || tab === 'shorts')) ? { type: tab } : {};"), 'pages: 롱폼·쇼츠 탭 넘김 링크 = 각 탭 type');
  assert.ok(pagesSrc.includes("moreLabel: '롱폼 전체 보기'") && pagesSrc.includes("moreLabel: '쇼츠 전체 보기'"), 'pages: 섹션 전체 보기 단추 라벨');
  assert.ok(css.includes('.video-tab-all .vt-grid.vt-grid-shorts { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 18px; }'), 'CSS: 전체 탭 쇼츠 큰 1줄 5칸 · gap 18px');
  assert.ok(css.includes('.vt-card-shorts .vt-thumb { aspect-ratio: 9 / 16; border-radius: 12px; }'), 'CSS: 쇼츠 9:16 세로 비율 유지');
  const appSrc = read('src/public/app.js');
  assert.ok(appSrc.includes("querySelectorAll('[data-video-board]')") && appSrc.includes('data-vb-card') && appSrc.includes('data-vb-per'), 'app.js: 넘기기 보드 스크립트 연동');
}
// 독립 video_shorts 기본 규칙은 그대로
assert.ok(css.includes('.feed-shorts .shorts-row { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px; }'), 'CSS: 독립 쇼츠 기본 5열 유지');
assert.ok(css.includes('.feed-shorts .shorts-thumb { height: auto; aspect-ratio: 3 / 4; border-radius: 16px;'), 'CSS: 독립 쇼츠 3:4 유지');

/* ============================================================
 * 2) 실제 서버 E2E — 인접 모듈 배치에서만 5칸 규칙이 걸리는 구조 확인
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1508-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1508 시험 언론사' }],
}));
const nowIso = new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const HQ_KEY = 'v1508-hq-key-test';
const MODULES = [
  { id: 'hero', type: 'hero', on: true, opts: { height: 415, count: 4 } },
  { id: 'video_wide', type: 'video_wide', on: true, opts: { title: '굿뉴스TV', count: 3 } },
  { id: 'video_shorts', type: 'video_shorts', on: true, opts: { title: '쇼츠', count: 5 } },
  { id: 'top_news', type: 'top_news', on: true, opts: { count: 8 } },
];
{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1508 시험 언론사');
  setSetting(sdb, 'domain', 'fixture.test');
  setSetting(sdb, 'site_type', hasModules ? 'feed' : 'magazine');
  setSetting(sdb, 'video_category_slug', 'video');
  if (hasModules) setSetting(sdb, 'home_modules', JSON.stringify(MODULES));
  const cat = (id, slug, name, sort, parent = null) => sdb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(id, slug, name, sort, parent, nowIso);
  cat(1, 'news', '뉴스', 1);
  cat(2, 'field', '현장n이슈', 2);
  cat(10, 'video', '굿뉴스TV', 6);
  const ins = sdb.prepare(`INSERT INTO articles (id, title, body, status, category_id, published_at, created_at, updated_at, image, is_top, views, article_type, source, video_url, video_orientation)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'admin', ?, ?)`);
  let seq = 0;
  const add = (id, title, catId, { top = 0, views = 10, type = 'news', videoUrl = '', orientation = '' } = {}) => {
    seq += 1;
    ins.run(id, title, '<p>v1508 시험 기사 본문입니다.</p>', 'published', catId, ago(1000 - seq), nowIso, nowIso, '', top, views, type, videoUrl, orientation);
  };
  for (let i = 1; i <= 6; i += 1) add(100 + i, `v1508 헤드라인 ${i}`, 2, { top: 1, views: 300 - i });
  // 롱폼 14건 — 홈 넘기기는 최대 12개(기본 3장 × 4쪽), /category/video 전체 탭은 대표 1 + 그리드 13 → 2쪽
  for (let i = 1; i <= 14; i += 1) {
    add(200 + i, `v1508 롱폼 ${String(i).padStart(2, '0')}`, 10, { type: 'video', videoUrl: i % 2 ? `https://www.youtube.com/watch?v=WWWWWWWWW${String(i).padStart(2, '0')}` : `https://www.youtube.com/embed/WWWWWWWWW${String(i).padStart(2, '0')}` });
  }
  for (let i = 1; i <= 14; i += 1) add(300 + i, `v1508 쇼츠 ${i} #shorts`, 10, { type: 'video', videoUrl: `https://www.youtube.com/embed/SSSSSSSSS${10 + i}` });
  sdb.close();
}
const childEnv = {
  ...process.env, DATA_DIR: dataDir, TENANT: '', PORT: String(freePort), HOST: '127.0.0.1',
  ONJO_WARM_HOME: '0', NODE_NO_WARNINGS: '1', ONJO_HQ_KEY: HQ_KEY,
};
delete childEnv.ONJO_HQ_BOOTSTRAP_TENANT;
delete childEnv.R2_ENDPOINT; delete childEnv.R2_BUCKET; delete childEnv.R2_ACCESS_KEY_ID; delete childEnv.R2_SECRET_ACCESS_KEY; delete childEnv.R2_PUBLIC_BASE_URL; delete childEnv.R2_KEY_PREFIX;
const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.mjs'], { cwd: repoRoot, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
let childLog = '';
child.stdout.on('data', (d) => { childLog += String(d); });
child.stderr.on('data', (d) => { childLog += String(d); });
const base = `http://127.0.0.1:${freePort}`;
let up = false;
for (let i = 0; i < 80; i += 1) {
  try { const hr = await fetch(`${base}/api/health`); if (hr.ok) { up = true; break; } } catch { /* wait */ }
  await new Promise((r) => setTimeout(r, 150));
}
assert.ok(up, 'test server did not start: ' + childLog.slice(-400));
const dbPath = path.join(tenantDir, 'site.db');
const setDb = (key, value) => { const d = new DatabaseSync(dbPath); d.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value)); d.close(); };
let seq = 0;
const getPage = async (urlPath) => {
  seq += 1;
  const sep = urlPath.includes('?') ? '&' : '?';
  const r = await fetch(`${base}${urlPath}${sep}nc=${seq}`, { redirect: 'manual' });
  return { status: r.status, html: await r.text() };
};
try {
  let r = await getPage('/');
  assert.equal(r.status, 200, 'home 200');
  assert.ok(r.html.includes('/assets/style.css?v=89'), 'home: style.css?v=88');
  // 서버가 내보내는 style.css 에도 5칸 확장 규칙이 그대로 실린다
  r = await fetch(`${base}/assets/style.css?v=89`);
  assert.equal(r.status, 200, 'style.css 200');
  const served = await r.text();
  assert.ok(served.includes('> .feed-shorts .shorts-row { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; }'), '서빙 CSS: 5칸 확장 규칙');
  assert.ok(!served.includes('> .feed-shorts .shorts-row { grid-template-columns: repeat(7,'), '서빙 CSS: 7열 규칙 없음');
  r = await getPage('/');
  if (hasModules) {
    const shortsHtml = r.html.slice(r.html.indexOf('data-video-module="video_shorts"'), r.html.indexOf('data-home-module="top_news"'));
    const cards = (shortsHtml.match(/class="shorts-card"/g) || []).length;
    assert.equal(cards, 5, '쇼츠 카드 5장 렌더 (5칸 한 줄)');
    assert.equal(new Set(shortsHtml.match(/v1508 쇼츠 \d+/g) || []).size, 5, '쇼츠 제목 5건 렌더');
    const nextOf = (h, type) => { const s = [...h.matchAll(/<div class="home-module[^"]*" data-home-module="([^"]+)"/g)].map((m) => m[1]); const i = s.indexOf(type); return i >= 0 ? s[i + 1] : null; };
    assert.equal(nextOf(r.html, 'video_wide'), 'video_shorts', 'video_wide 바로 아래 video_shorts 인접 배치');
    // ⑥ v15.08 — 롱폼: 3장 노출 + 9장 hidden(4쪽) · ‹ › 단추 · data-video-board
    const wideHtml = r.html.slice(r.html.indexOf('data-video-module="video_wide"'), r.html.indexOf('data-video-module="video_shorts"'));
    assert.equal((wideHtml.match(/class="fv3-card"/g) || []).length, 12, '롱폼 카드 12장(최대 12개)');
    assert.equal((wideHtml.match(/data-vb-card hidden/g) || []).length, 9, '롱폼 첫 쪽 3장 노출 · 9장 hidden 대기');
    assert.ok(wideHtml.includes('data-video-board') && wideHtml.includes('data-vb-per="3"'), '롱폼 data-video-board · data-vb-per=3');
    assert.ok(wideHtml.includes('data-vb-nav') && wideHtml.includes('data-vb-prev') && wideHtml.includes('data-vb-next'), '롱폼 ‹ › 단추');
    assert.equal((wideHtml.match(/<article class="fv3-card"[^>]*data-vb-card>/g) || []).length, 3, '첫 쪽 보이는 카드 3장(hidden 아님)');
    // 개수 옵션 count=6 이면 6장씩 2쪽 (data-vb-per=6)
    setDb('home_modules', JSON.stringify(MODULES.map((m) => (m.id === 'video_wide' ? { ...m, opts: { ...m.opts, count: 6 } } : m))));
    r = await getPage('/');
    const wide6 = r.html.slice(r.html.indexOf('data-video-module="video_wide"'), r.html.indexOf('data-video-module="video_shorts"'));
    assert.ok(wide6.includes('data-vb-per="6"'), 'count 6 — data-vb-per=6');
    assert.equal((wide6.match(/data-vb-card hidden/g) || []).length, 6, 'count 6 — 6장 노출 · 6장 대기');
    setDb('home_modules', JSON.stringify(MODULES));
  }
  // ⑦ v15.08 확정 — /category/video 전체 탭 1쪽: 대표 1 + 롱폼 4열×2줄(8) + 쇼츠 큰 1줄(5) · v15.24: 전체 탭 하단 페이지 넘김 없음(모든 저장소 공통)
  r = await getPage('/category/video');
  assert.equal(r.status, 200, '/category/video 200');
  assert.ok(r.html.includes('video-tab-all'), 'body: video-tab-all');
  const wideGridP1 = r.html.slice(r.html.indexOf('data-vt-grid="wide"'), r.html.indexOf('data-vt-grid="shorts"'));
  const p1Cards = [...wideGridP1.matchAll(/data-video-card data-video-shape="16:9" data-article-id="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(p1Cards.length, 8, '전체 탭 1쪽 롱폼 그리드 8칸(4열 × 2줄 꽉 채움)');
  assert.deepEqual(p1Cards.slice().sort((a, b) => a - b), [206, 207, 208, 209, 210, 211, 212, 213], '대표 214 제외한 최신 8건');
  const shortsGridP1 = r.html.slice(r.html.indexOf('data-vt-grid="shorts"'));
  const s1Cards = [...shortsGridP1.matchAll(/data-shorts-card data-video-shape="9:16" data-article-id="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(s1Cards.length, 5, '전체 탭 1쪽 쇼츠 섹션 = 최신 5건(큰 1줄 5칸)');
  assert.ok(r.html.includes('class="vt-grid vt-grid-shorts"'), '쇼츠 그리드 클래스');
  // v15.26: 전체 탭 — 롱폼 섹션 바로 아래 롱폼 전용 넘김(?type=wide) · 쇼츠 섹션 바로 아래 쇼츠 전용 넘김(?type=shorts)
  const wideSecStart = r.html.indexOf('data-vt-section-head="wide"');
  const shortsSecStart = r.html.indexOf('data-vt-section-head="shorts"');
  const widePagerPos = r.html.indexOf('data-vt-pager="wide"');
  const shortsPagerPos = r.html.indexOf('data-vt-pager="shorts"');
  assert.ok(wideSecStart >= 0 && wideSecStart < widePagerPos && widePagerPos < shortsSecStart, 'v15.26: 롱폼 섹션 안 그리드 아래에 롱폼 넘김');
  assert.ok(shortsSecStart < shortsPagerPos, 'v15.26: 쇼츠 섹션 아래에 쇼츠 넘김');
  const widePagerHtml = r.html.slice(widePagerPos, r.html.indexOf('</div>', widePagerPos));
  const shortsPagerHtml = r.html.slice(shortsPagerPos, r.html.indexOf('</div>', shortsPagerPos));
  assert.ok(widePagerHtml.includes('<nav class="pagination"') && widePagerHtml.includes('type=wide&amp;page=2'), 'v15.26: 롱폼 넘김 → ?type=wide&page=2');
  assert.ok(shortsPagerHtml.includes('<nav class="pagination"') && shortsPagerHtml.includes('type=shorts&amp;page=2'), 'v15.26: 쇼츠 넘김 → ?type=shorts&page=2');
  assert.ok(/pg-num is-active[^>]*>1</.test(widePagerHtml) && /pg-num is-active[^>]*>1</.test(shortsPagerHtml), 'v15.26: 두 넘김 모두 현재 1 활성');
  assert.equal((r.html.match(/<nav class="pagination"/g) || []).length, 2, 'v15.26: 전체 탭에 독립 넘김 2개(롱폼 2쪽 · 쇼츠 2쪽)');
  assert.ok(r.html.includes('href="/category/video?type=wide"') && r.html.includes('href="/category/video?type=shorts"'), '전체 탭: 섹션 전체 보기 링크');
  assert.ok(r.html.includes('롱폼 전체 보기') && r.html.includes('쇼츠 전체 보기'), '전체 탭: 롱폼/쇼츠 전체 보기 단추 라벨');
  r = await getPage('/category/video?type=wide&page=2');
  assert.equal(r.status, 200, '?type=wide&page=2 200');
  const p2Cards = [...r.html.slice(r.html.indexOf('data-vt-grid="wide"')).matchAll(/data-video-card data-video-shape="16:9" data-article-id="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(p2Cards.length, 1, 'wide 탭 2쪽 = 그리드 나머지 1건(13건 = 대표 1 + 12)');
  assert.ok(!r.html.includes('data-vt-grid="shorts"'), 'wide 탭 2쪽에는 쇼츠 섹션 없음');
  assert.ok(r.html.includes('<nav class="pagination"') && /pg-num is-active[^>]*>2</.test(r.html), '2쪽 페이지 넘김 · 현재 2 표시');
  r = await getPage('/category/video?page=2');
  assert.equal(r.status, 200, '/category/video?page=2 200');
  assert.equal([...r.html.matchAll(/data-video-card data-video-shape="16:9" data-article-id="(\d+)"/g)].length, 1, '전체 탭 2쪽(직접 주소)도 롱폼 이어서 1건');
  assert.ok(!r.html.includes('data-vt-grid="shorts"'), '전체 탭 2쪽에는 쇼츠 섹션 없음');
  assert.ok(r.html.includes('data-vt-pager="wide"') && !r.html.includes('data-vt-pager="shorts"'), 'v15.26: 전체 탭 2쪽(직접 주소)은 롱폼 넘김만(쇼츠 섹션 없음)');
  assert.ok(/pg-num is-active[^>]*>2</.test(r.html), 'v15.26: 전체 탭 2쪽 롱폼 넘김 현재 2 표시');
  r = await getPage('/category/video?type=wide');
  assert.equal([...r.html.matchAll(/data-video-card data-video-shape="16:9" data-article-id="(\d+)"/g)].length, 12, 'wide 탭 1쪽 = 12개(4×3)');
  assert.ok(r.html.includes('href="/category/video?type=wide&amp;page=2"') || r.html.includes('href="/category/video?type=wide&page=2"'), 'wide 탭 1쪽 → 2쪽 링크');
  assert.ok(!/TypeError|ReferenceError|Failed to/.test(childLog), '서버 오류 없음: ' + childLog.slice(-300));
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v15.08 통합 다크 영상판 쇼츠 7칸→5칸 확장 · video_wide ‹ › 3장씩 넘기기 복원(최대 12개=4쪽) · /category/video 전체 탭 1쪽(롱폼 4×2=8 · 쇼츠 1줄 5칸 · v15.24 전체 탭 넘김 없음) · style.css?v=88');
