// v15.24 — ① /category/video 전체 탭 정리(하단 페이지 번호 제거 + 섹션 '롱폼/쇼츠 전체 보기 ›' 단추) — 3곳 공통
//   ② 굿뉴스365(D타입) 홈 '| 현장n이슈' 대표 큰 카드 — 사진 높이 축소(16:9) · 제목 한 줄 말줄임
//   ① 전체 탭 하단 1 2 3 … 163 넘김이 ?type=wide&page=N 전용 링크라 2→1 하면 쇼츠가 사라지던 문제
//      → 전체 탭에서 페이지 넘김 제거, 섹션 머리글 오른쪽 '롱폼 전체 보기 ›'(?type=wide) · '쇼츠 전체 보기 ›'(?type=shorts)
//      → 롱폼 탭(?type=wide) · 쇼츠 탭(?type=shorts)은 각자 전용 페이지 넘김 유지
//   ② .home-feed .home-band-main .feed-cat-grid .feed-card.is-lead .feed-card-thumb { aspect-ratio: 16 / 9 }
//      .home-feed .home-band-main .feed-cat-grid .feed-card.is-lead .feed-card-title { 한 줄(nowrap + ellipsis) }
//   ③ style.css?v= +1 (템플릿·굿뉴스365 87→88, 시사픽 90→91)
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

/* ============================================================
 * 1) 소스 · CSS 가드
 * ============================================================ */
const layout = read('src/views/layout.mjs');
const sv = Number((/\/assets\/style\.css\?v=(\d+)/.exec(layout) || [])[1] || 0);
assert.ok(sv >= 88, 'layout: style.css?v=88 이상 (현재 ' + sv + ')');
const pagesSrc = read('src/views/pages.mjs');
assert.ok(pagesSrc.includes("moreLabel: '롱폼 전체 보기'"), 'pages: 롱폼 전체 보기 단추 라벨');
assert.ok(pagesSrc.includes("moreLabel: '쇼츠 전체 보기'"), 'pages: 쇼츠 전체 보기 단추 라벨');
assert.ok(pagesSrc.includes('videoSectionHead({ key, title, count, href, moreLabel ='), 'pages: 섹션 머리글 moreLabel 인자');
assert.ok(pagesSrc.includes("const pagQuery = (mode === 'both' && (tab === 'wide' || tab === 'shorts')) ? { type: tab } : {};"), 'pages: 페이지 넘김은 wide/shorts 탭만 · 각 탭 type 유지');
const allBranch = pagesSrc.slice(pagesSrc.indexOf('const listBody = (theaterGridClass, withSummary) => (isAll'), pagesSrc.indexOf(": tab === 'wide'"));
assert.ok(allBranch.includes("${emptyAll ? emptyBox : ''}`.trim()"), 'pages: 전체 탭 분리 종결 유지');
assert.ok(!allBranch.includes('${pager}'), 'pages: 전체 탭은 공용 ${pager} 대신 섹션별 넘김 사용');
assert.ok(allBranch.includes('${wideGrid(theaterGridClass, withSummary)}${widePager}') && allBranch.includes('${shortsGrid()}${shortsPager}'), 'pages: v15.26 섹션 그리드 바로 아래 각 전용 넘김');
const wideBranch = pagesSrc.slice(pagesSrc.indexOf(": tab === 'wide'"), pagesSrc.indexOf('const wideFeature ='));
assert.equal((wideBranch.match(/\$\{pager\}/g) || []).length, 2, 'pages: wide·shorts 탭 분기에는 ${pager} 유지');
const css = read('src/public/style.css');
assert.ok(css.includes('v15.24 — ① /category/video 전체 탭 정리'), 'CSS: v15.24 블록 표시');
assert.ok(css.includes('.video-list-page .vt-sec-more { padding: 6px 12px 6px 15px; border: 1px solid var(--v15-card-line, var(--line)); border-radius: 999px;'), 'CSS: 섹션 전체 보기 둥근 단추');
assert.ok(css.includes('.home-feed .home-band-main .feed-cat-grid .feed-card.is-lead .feed-card-thumb { aspect-ratio: 16 / 9; }'), 'CSS: 현장n이슈 대표 사진 16:9');
assert.ok(css.includes('.home-feed .home-band-main .feed-cat-grid .feed-card.is-lead .feed-card-title { display: block; -webkit-line-clamp: unset; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }'), 'CSS: 현장n이슈 대표 제목 한 줄 말줄임');

/* ============================================================
 * 2) 실제 서버 E2E — 전체 탭 넘김 없음 · 섹션 전체 보기 단추 · wide/shorts 탭 전용 넘김
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1524-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1524 시험 언론사' }],
}));
const nowIso = new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1524 시험 언론사');
  setSetting(sdb, 'domain', 'fixture.test');
  setSetting(sdb, 'site_type', 'feed');
  setSetting(sdb, 'video_category_slug', 'video');
  setSetting(sdb, 'home_modules', JSON.stringify([
    { id: 'hero', type: 'hero', on: true, opts: { height: 415, count: 4 } },
    { id: 'cat_feed:field', type: 'cat_feed', slug: 'field', on: true, opts: { count: 4 } },
    { id: 'top_news', type: 'top_news', on: true, opts: { count: 8 } },
  ]));
  const cat = (id, slug, name, sort) => sdb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(id, slug, name, sort, null, nowIso);
  cat(1, 'field', '현장n이슈', 1);
  cat(10, 'video', '굿뉴스TV', 2);
  const ins = sdb.prepare(`INSERT INTO articles (id, title, body, status, category_id, published_at, created_at, updated_at, image, is_top, views, article_type, source, video_url, video_orientation)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'admin', ?, ?)`);
  let seq = 0;
  const add = (id, title, catId, { top = 0, views = 10, type = 'news', videoUrl = '', orientation = '', image = '' } = {}) => {
    seq += 1;
    ins.run(id, title, '<p>v1524 시험 기사 본문입니다.</p>', 'published', catId, ago(1000 - seq), nowIso, nowIso, image, top, views, type, videoUrl, orientation);
  };
  for (let i = 1; i <= 6; i += 1) add(100 + i, `v1524 현장n이슈 대표 ${i}`, 1, { top: 1, views: 300 - i, image: 'https://media.example/field.jpg' });
  for (let i = 1; i <= 14; i += 1) {
    add(200 + i, `v1524 롱폼 ${String(i).padStart(2, '0')}`, 10, { type: 'video', videoUrl: i % 2 ? `https://www.youtube.com/watch?v=WWWWWWWWW${String(i).padStart(2, '0')}` : `https://www.youtube.com/embed/WWWWWWWWW${String(i).padStart(2, '0')}` });
  }
  for (let i = 1; i <= 14; i += 1) add(300 + i, `v1524 쇼츠 ${i} #shorts`, 10, { type: 'video', videoUrl: `https://www.youtube.com/embed/SSSSSSSSS${10 + i}` });
  sdb.close();
}
const childEnv = {
  ...process.env, DATA_DIR: dataDir, TENANT: '', PORT: String(freePort), HOST: '127.0.0.1',
  ONJO_WARM_HOME: '0', NODE_NO_WARNINGS: '1',
};
delete childEnv.ONJO_HQ_BOOTSTRAP_TENANT;
delete childEnv.ONJO_HQ_KEY;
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
let seq = 0;
const getPage = async (urlPath) => {
  seq += 1;
  const sep = urlPath.includes('?') ? '&' : '?';
  const r = await fetch(`${base}${urlPath}${sep}nc=${seq}`, { redirect: 'manual' });
  return { status: r.status, html: await r.text() };
};
try {
  // 홈 — 현장n이슈 대표 카드 마크업(feed-card is-lead) 렌더 · style.css 최신 버전
  let r = await getPage('/');
  assert.equal(r.status, 200, 'home 200');
  assert.ok(r.html.includes(`/assets/style.css?v=${sv}`), 'home: style.css 최신 버전');
  assert.ok(r.html.includes('data-cat="field"') && r.html.includes('feed-card is-lead'), 'home: 현장n이슈 대표 카드');
  r = await fetch(`${base}/assets/style.css?v=${sv}`);
  assert.equal(r.status, 200, 'style.css 200');
  const served = await r.text();
  assert.ok(served.includes('v15.24 — ① /category/video 전체 탭 정리'), '서빙 CSS: v15.24 블록');
  assert.ok(served.includes('.home-feed .home-band-main .feed-cat-grid .feed-card.is-lead .feed-card-thumb { aspect-ratio: 16 / 9; }'), '서빙 CSS: 대표 사진 16:9');
  assert.ok(served.includes('.feed-card.is-lead .feed-card-title { display: block; -webkit-line-clamp: unset; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }'), '서빙 CSS: 대표 제목 한 줄');

  // 전체 탭 — 하단 페이지 넘김 없음 · 섹션 머리글 '롱폼 전체 보기 ›' / '쇼츠 전체 보기 ›'
  r = await getPage('/category/video');
  assert.equal(r.status, 200, '/category/video 200');
  assert.ok(r.html.includes('video-tab-all'), 'body: video-tab-all');
  // v15.26: 전체 탭 — 섹션별 독립 페이지 넘김 2개(롱폼 ?type=wide&page=N · 쇼츠 ?type=shorts&page=N)
  assert.equal((r.html.match(/<nav class="pagination"/g) || []).length, 2, 'v15.26: 전체 탭에 롱폼·쇼츠 독립 넘김 2개');
  assert.ok(r.html.includes('data-vt-pager="wide"') && r.html.includes('data-vt-pager="shorts"'), 'v15.26: data-vt-pager wide·shorts');
  const wideHeadStart = r.html.indexOf('data-vt-section-head="wide"');
  const wideHeadHtml = r.html.slice(wideHeadStart, r.html.indexOf('</header>', wideHeadStart));
  assert.ok(wideHeadHtml.includes('롱폼 전체 보기') && !wideHeadHtml.includes('쇼츠 전체 보기'), '롱폼 섹션 머리글: 롱폼 전체 보기');
  assert.ok(wideHeadHtml.includes(`href="/category/video?type=wide"`), '롱폼 전체 보기 → ?type=wide');
  const shortsHeadStart = r.html.indexOf('data-vt-section-head="shorts"');
  const shortsHeadHtml = r.html.slice(shortsHeadStart, r.html.indexOf('</header>', shortsHeadStart));
  assert.ok(shortsHeadHtml.includes('쇼츠 전체 보기') && !shortsHeadHtml.includes('롱폼 전체 보기'), '쇼츠 섹션 머리글: 쇼츠 전체 보기');
  assert.ok(shortsHeadHtml.includes(`href="/category/video?type=shorts"`), '쇼츠 전체 보기 → ?type=shorts');
  assert.ok(r.html.includes('data-vt-grid="wide"') && r.html.includes('data-vt-grid="shorts"'), '전체 탭: 롱폼·쇼츠 두 섹션');
  // v15.26: 전체 탭에도 각 섹션 전용 ?type=wide&page=2 · ?type=shorts&page=2 링크가 붙는다
  assert.ok(r.html.includes('type=wide&amp;page=2') || r.html.includes('type=wide&page=2'), '전체 탭: 롱폼 전용 ?type=wide&page=2 링크');
  assert.ok(r.html.includes('type=shorts&amp;page=2') || r.html.includes('type=shorts&page=2'), '전체 탭: 쇼츠 전용 ?type=shorts&page=2 링크');

  // 롱폼 탭 — 전용 페이지 넘김 유지 · 2쪽 넘겨도 쇼츠 없음
  r = await getPage('/category/video?type=wide');
  assert.equal(r.status, 200, 'wide 탭 200');
  assert.ok(r.html.includes('video-tab-wide'), 'wide 탭 활성');
  assert.ok(r.html.includes('<nav class="pagination"'), 'v15.24: wide 탭 전용 페이지 넘김 유지');
  assert.ok(r.html.includes('href="/category/video?type=wide&amp;page=2"') || r.html.includes('href="/category/video?type=wide&page=2"'), 'wide 탭 2쪽 링크');
  assert.ok(!r.html.includes('data-vt-section-head'), 'wide 탭에는 섹션 머리글 없음');
  r = await getPage('/category/video?type=wide&page=2');
  assert.equal(r.status, 200, 'wide 탭 2쪽 200');
  assert.ok(r.html.includes('<nav class="pagination"') && /pg-num is-active[^>]*>2</.test(r.html), 'wide 탭 2쪽 현재 2 표시');
  assert.ok(!r.html.includes('data-vt-grid="shorts"') && !r.html.includes('data-shorts-card'), 'wide 탭 2쪽에 쇼츠 없음');

  // 쇼츠 탭 — 전용 페이지 넘김 유지 · 2쪽 넘겨도 롱폼 없음
  r = await getPage('/category/video?type=shorts');
  assert.equal(r.status, 200, 'shorts 탭 200');
  assert.ok(r.html.includes('video-tab-shorts'), 'shorts 탭 활성');
  assert.ok(r.html.includes('<nav class="pagination"'), 'v15.24: shorts 탭 전용 페이지 넘김 유지');
  assert.ok(r.html.includes('href="/category/video?type=shorts&amp;page=2"') || r.html.includes('href="/category/video?type=shorts&page=2"'), 'shorts 탭 2쪽 링크');
  assert.ok(!r.html.includes('data-vt-grid="wide"') && !r.html.includes('data-video-card'), 'shorts 탭에 롱폼 없음');
  r = await getPage('/category/video?type=shorts&page=2');
  assert.equal(r.status, 200, 'shorts 탭 2쪽 200');
  assert.ok(r.html.includes('<nav class="pagination"') && /pg-num is-active[^>]*>2</.test(r.html), 'shorts 탭 2쪽 현재 2 표시');
  assert.ok(!r.html.includes('data-vt-grid="wide"'), 'shorts 탭 2쪽에 롱폼 없음');

  assert.ok(!/TypeError|ReferenceError|Failed to/.test(childLog), '서버 오류 없음: ' + childLog.slice(-300));
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v15.24 영상 전체 탭 페이지 넘김 제거 + 롱폼/쇼츠 전체 보기 단추 + wide·shorts 전용 넘김 + 현장n이슈 대표 16:9·제목 한 줄');
