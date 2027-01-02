// v15.26 — /category/video '전체' 탭: 롱폼·쇼츠 섹션 각각의 독립 페이지 넘김 (3곳 공통)
//   ① 전체 탭에서 기존 '롱폼 전체 보기 ›'(?type=wide) · '쇼츠 전체 보기 ›'(?type=shorts) 알약 단추는 그대로 유지
//   ② 롱폼 그리드 바로 아래 롱폼 전용 페이지 넘김(1 2 3 … → ?type=wide&page=N, 현재 1 활성) · wideTotalPages > 1 일 때만
//   ③ 쇼츠 그리드 바로 아래 쇼츠 전용 페이지 넘김(1 2 3 … → ?type=shorts&page=N, 현재 1 활성) · shortsTotalPages > 1 일 때만
//   ④ ?type=wide · ?type=shorts 탭의 기존 독립 페이지 넘김은 그대로(전체 탭 전용 data-vt-pager 래퍼 없음)
//   ⑤ 쇼츠가 0건(시사픽) 또는 1쪽뿐이면 롱폼 넘김만 깔끔하게 표시
//   ⑥ style.css?v= +1 (템플릿·굿뉴스365 88→89, 시사픽 91→92)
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
assert.ok(sv >= 89, 'layout: style.css?v=90 이상 (현재 ' + sv + ')');
const pagesSrc = read('src/views/pages.mjs');
const readerSrc = read('src/routes/reader.mjs');
assert.ok(pagesSrc.includes('data-vt-pager="wide"') && pagesSrc.includes('data-vt-pager="shorts"'), 'pages: 섹션별 넘김 래퍼 data-vt-pager');
assert.ok(pagesSrc.includes("pagination({ basePath, query: { type: 'wide' }, page, totalPages: widePagerTotal })"), 'pages: 롱폼 넘김 → ?type=wide&page=N');
assert.ok(pagesSrc.includes("pagination({ basePath, query: { type: 'shorts' }, page: 1, totalPages: shortsPagerTotal })"), 'pages: 쇼츠 넘김 → ?type=shorts&page=N');
assert.ok(pagesSrc.includes('const widePagerTotal = Number(wideTotalPages) || (isAll ? totalPages : 1);'), 'pages: wideTotalPages 사용');
assert.ok(pagesSrc.includes('const widePager = (isAll && widePagerTotal > 1)'), 'pages: wideTotalPages > 1 일 때만 롱폼 넘김');
assert.ok(pagesSrc.includes('const shortsPager = (isAll && shortsPagerTotal > 1)'), 'pages: shortsTotalPages > 1 일 때만 쇼츠 넘김');
assert.ok(pagesSrc.includes("moreLabel: '롱폼 전체 보기'") && pagesSrc.includes("moreLabel: '쇼츠 전체 보기'"), 'pages: 알약 단추 라벨 유지');
assert.ok(pagesSrc.includes('${wideGrid(theaterGridClass, withSummary)}${widePager}'), 'pages: 롱폼 그리드 바로 아래 롱폼 넘김');
assert.ok(pagesSrc.includes('${shortsGrid()}${shortsPager}'), 'pages: 쇼츠 그리드 바로 아래 쇼츠 넘김');
assert.ok(readerSrc.includes('wideTotalPages: totalPages, shortsTotalPages'), 'reader: wideTotalPages·shortsTotalPages 전달');
assert.ok(readerSrc.includes('const shortsTotalPages = Math.max(1, Math.ceil(counts.shorts / pageSize));'), 'reader: shortsTotalPages = ceil(shorts/12)');
const css = read('src/public/style.css');
assert.ok(css.includes('v15.26 — /category/video'), 'CSS: v15.26 블록 표시');
assert.ok(css.includes('.video-list-page .vt-sec-pager { margin-top: 28px; }'), 'CSS: 섹션 넘김 간격');
assert.ok(css.includes('.video-list-page .vt-sec-pager .pagination { margin-top: 0; }'), 'CSS: 섹션 넘김 내부 pagination 여백 0');
assert.ok(css.includes('.video-list-page .vt-sec-pager + .vt-sec-head { margin-top: 40px; }'), 'CSS: 넘김 아래 다음 섹션 머리글 간격');

/* ============================================================
 * 2) 실제 서버 E2E 헬퍼 — 픽스처별 서버 1대
 * ============================================================ */
const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const seedSite = (sdb, { wideCount = 14, shortsCount = 14, skin = 'feed' } = {}) => {
  const nowIso = new Date().toISOString();
  let seq = 0;
  const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1526 시험 언론사');
  setSetting(sdb, 'domain', 'fixture.test');
  setSetting(sdb, 'site_type', skin);
  setSetting(sdb, 'video_category_slug', 'video');
  sdb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(10, 'video', '굿뉴스TV', 1, null, nowIso);
  const ins = sdb.prepare(`INSERT INTO articles (id, title, body, status, category_id, published_at, created_at, updated_at, image, is_top, views, article_type, source, video_url, video_orientation)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'admin', ?, ?)`);
  const add = (id, title, catId, { type = 'video', videoUrl = '' } = {}) => {
    seq += 1;
    ins.run(id, title, '<p>v1526 시험 기사 본문입니다.</p>', 'published', catId, ago(1000 - seq), nowIso, nowIso, '', 0, 10, type, videoUrl, '');
  };
  for (let i = 1; i <= wideCount; i += 1) {
    const pad = String(i).padStart(2, '0');
    add(200 + i, `v1526 롱폼 ${pad}`, 10, { videoUrl: i % 2 ? `https://www.youtube.com/watch?v=WWWWWWWWW${pad}` : `https://www.youtube.com/embed/WWWWWWWWW${pad}` });
  }
  for (let i = 1; i <= shortsCount; i += 1) {
    add(300 + i, `v1526 쇼츠 ${i} #shorts`, 10, { videoUrl: `https://www.youtube.com/embed/SSSSSSSSS${10 + i}` });
  }
};
const mkServer = async (tag, opts) => {
  const port = await freePort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `onjo-v1526-${tag}-`));
  const dataDir = path.join(tmp, 'data');
  const tenantDir = path.join(dataDir, 'tenants', 'fixture');
  fs.mkdirSync(tenantDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
    version: 1, default: 'fixture',
    tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1526 시험 언론사' }],
  }));
  {
    const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
    seedSite(sdb, opts);
    sdb.close();
  }
  const childEnv = {
    ...process.env, DATA_DIR: dataDir, TENANT: '', PORT: String(port), HOST: '127.0.0.1',
    ONJO_WARM_HOME: '0', NODE_NO_WARNINGS: '1',
  };
  delete childEnv.ONJO_HQ_BOOTSTRAP_TENANT;
  delete childEnv.ONJO_HQ_KEY;
  delete childEnv.R2_ENDPOINT; delete childEnv.R2_BUCKET; delete childEnv.R2_ACCESS_KEY_ID; delete childEnv.R2_SECRET_ACCESS_KEY; delete childEnv.R2_PUBLIC_BASE_URL; delete childEnv.R2_KEY_PREFIX;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.mjs'], { cwd: repoRoot, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let childLog = '';
  child.stdout.on('data', (d) => { childLog += String(d); });
  child.stderr.on('data', (d) => { childLog += String(d); });
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 80; i += 1) {
    try { const hr = await fetch(`${base}/api/health`); if (hr.ok) { up = true; break; } } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(up, `test server(${tag}) did not start: ` + childLog.slice(-400));
  let seq = 0;
  const getPage = async (urlPath) => {
    seq += 1;
    const sep = urlPath.includes('?') ? '&' : '?';
    const r = await fetch(`${base}${urlPath}${sep}nc=${seq}`, { redirect: 'manual' });
    return { status: r.status, html: await r.text() };
  };
  const stop = async () => {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
    await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
    fs.rmSync(tmp, { recursive: true, force: true });
    assert.ok(!/TypeError|ReferenceError|Failed to/.test(childLog), `서버(${tag}) 오류 없음: ` + childLog.slice(-300));
  };
  return { getPage, stop };
};
const pagerDivAt = (html, key) => {
  const i = html.indexOf(`data-vt-pager="${key}"`);
  if (i < 0) return '';
  const start = html.lastIndexOf('<div', i);
  const end = html.indexOf('</div>', i);
  return html.slice(start, end + 6);
};
const count = (html, re) => (html.match(re) || []).length;

/* ============================================================
 * 3) 픽스처 A — 롱폼 14(대표 1 + 그리드 13 → 2쪽) · 쇼츠 14(2쪽) · 피드(시어터) 스킨
 * ============================================================ */
{
  const S = await mkServer('a', { wideCount: 14, shortsCount: 14, skin: 'feed' });
  try {
    let r = await S.getPage('/category/video');
    assert.equal(r.status, 200, '/category/video 200');
    assert.ok(r.html.includes('video-tab-all'), 'body: video-tab-all');
    assert.ok(/data-vt-tab="all"[^>]*>전체 <span class="vt-tab-count">28<\/span>/.test(r.html), '전체 탭 건수 28');
    assert.ok(/data-vt-tab="wide"[^>]*>롱폼 \(16:9\) <span class="vt-tab-count">14<\/span>/.test(r.html), '롱폼 탭 건수 14');
    assert.ok(/data-vt-tab="shorts"[^>]*>쇼츠 \(9:16\) <span class="vt-tab-count">14<\/span>/.test(r.html), '쇼츠 탭 건수 14');
    // ① 알약 단추 2개 유지
    const wideHeadStart = r.html.indexOf('data-vt-section-head="wide"');
    const wideHead = r.html.slice(wideHeadStart, r.html.indexOf('</header>', wideHeadStart));
    assert.ok(wideHead.includes('롱폼 전체 보기') && wideHead.includes('href="/category/video?type=wide"'), '롱폼 섹션 머리글: 롱폼 전체 보기 › (?type=wide)');
    const shortsHeadStart = r.html.indexOf('data-vt-section-head="shorts"');
    const shortsHead = r.html.slice(shortsHeadStart, r.html.indexOf('</header>', shortsHeadStart));
    assert.ok(shortsHead.includes('쇼츠 전체 보기') && shortsHead.includes('href="/category/video?type=shorts"'), '쇼츠 섹션 머리글: 쇼츠 전체 보기 › (?type=shorts)');
    // ②③ 위치: 롱폼 머리 → 롱폼 그리드 → 롱폼 넘김 → 쇼츠 머리 → 쇼츠 그리드 → 쇼츠 넘김
    const iWideHead = wideHeadStart;
    const iWideGrid = r.html.indexOf('data-vt-grid="wide"');
    const iPagerWide = r.html.indexOf('data-vt-pager="wide"');
    const iPagerWideDiv = r.html.lastIndexOf('<div class="vt-sec-pager"', iPagerWide);
    const iShortsHead = shortsHeadStart;
    const iShortsGrid = r.html.indexOf('data-vt-grid="shorts"');
    const iPagerShorts = r.html.indexOf('data-vt-pager="shorts"');
    const iPagerShortsDiv = r.html.lastIndexOf('<div class="vt-sec-pager"', iPagerShorts);
    assert.ok(iWideHead >= 0 && iWideGrid > iWideHead && iPagerWideDiv > iWideGrid, '롱폼 그리드 바로 아래 롱폼 넘김');
    assert.ok(iPagerWideDiv < iShortsHead && iShortsHead < iShortsGrid && iPagerShortsDiv > iShortsGrid, '쇼츠 그리드 바로 아래 쇼츠 넘김');
    const widePager = pagerDivAt(r.html, 'wide');
    const shortsPager = pagerDivAt(r.html, 'shorts');
    assert.ok(widePager.startsWith('<div class="vt-sec-pager" data-vt-pager="wide"><nav class="pagination" aria-label="페이지">'), '롱폼 넘김: 래퍼 + pagination');
    assert.ok(shortsPager.startsWith('<div class="vt-sec-pager" data-vt-pager="shorts"><nav class="pagination" aria-label="페이지">'), '쇼츠 넘김: 래퍼 + pagination');
    // 롱폼 넘김 — ?type=wide&page=N · 현재 1 활성 · 2쪽(마지막) 링크
    assert.ok(widePager.includes('href="/category/video?type=wide"'), '롱폼 넘김 1쪽 링크 → ?type=wide');
    assert.ok(widePager.includes('href="/category/video?type=wide&amp;page=2"'), '롱폼 넘김 2쪽 링크 → ?type=wide&page=2');
    assert.ok(!widePager.includes('type=shorts'), '롱폼 넘김에 쇼츠 링크 없음');
    assert.ok(/class="pg-num is-active" href="\/category\/video\?type=wide" aria-current="page">1</.test(widePager), '롱폼 넘김 현재 1 활성');
    assert.ok(widePager.includes('<a class="pg-next" href="/category/video?type=wide&amp;page=2">다음</a>'), '롱폼 넘김 다음 → 2쪽');
    assert.ok(widePager.includes('<span class="pg-prev is-disabled">이전</span>'), '롱폼 넘김 1쪽 이전 비활성');
    assert.ok(!/>3<\/a>/.test(widePager), '롱폼 넘김은 2쪽까지(3 없음)');
    // 쇼츠 넘김 — ?type=shorts&page=N · 현재 1 활성 · 2쪽(마지막) 링크
    assert.ok(shortsPager.includes('href="/category/video?type=shorts"'), '쇼츠 넘김 1쪽 링크 → ?type=shorts');
    assert.ok(shortsPager.includes('href="/category/video?type=shorts&amp;page=2"'), '쇼츠 넘김 2쪽 링크 → ?type=shorts&page=2');
    assert.ok(!shortsPager.includes('type=wide'), '쇼츠 넘김에 롱폼 링크 없음');
    assert.ok(/class="pg-num is-active" href="\/category\/video\?type=shorts" aria-current="page">1</.test(shortsPager), '쇼츠 넘김 현재 1 활성');
    assert.ok(shortsPager.includes('<a class="pg-next" href="/category/video?type=shorts&amp;page=2">다음</a>'), '쇼츠 넘김 다음 → 2쪽');
    assert.ok(!/>3<\/a>/.test(shortsPager), '쇼츠 넘김은 2쪽까지(3 없음)');
    assert.equal(count(r.html, /<nav class="pagination"/g), 2, '전체 탭에 독립 넘김 2개');
    assert.equal(count(r.html, /data-vt-pager="/g), 2, 'data-vt-pager 래퍼 2개');

    // ④ 롱폼 탭 · 쇼츠 탭의 기존 독립 넘김은 그대로 (전체 탭 래퍼 없음)
    r = await S.getPage('/category/video?type=wide');
    assert.equal(r.status, 200, 'wide 탭 200');
    assert.ok(r.html.includes('video-tab-wide') && r.html.includes('<nav class="pagination"'), 'wide 탭 전용 넘김 유지');
    assert.ok(!r.html.includes('data-vt-pager'), 'wide 탭에는 전체 탭 래퍼 없음');
    assert.ok(r.html.includes('href="/category/video?type=wide&amp;page=2"'), 'wide 탭 2쪽 링크');
    assert.ok(/pg-num is-active[^>]*>1</.test(r.html), 'wide 탭 현재 1');
    r = await S.getPage('/category/video?type=wide&page=2');
    assert.equal(r.status, 200, 'wide 탭 2쪽 200');
    assert.ok(r.html.includes('<nav class="pagination"') && /pg-num is-active[^>]*>2</.test(r.html), 'wide 탭 2쪽 현재 2 표시');
    assert.equal(count(r.html, /data-video-card data-video-shape="16:9"/g), 1, 'wide 탭 2쪽 그리드 1건');
    assert.ok(!r.html.includes('data-vt-grid="shorts"') && !r.html.includes('data-vt-pager'), 'wide 탭 2쪽에 쇼츠·전체 탭 래퍼 없음');
    r = await S.getPage('/category/video?type=shorts');
    assert.equal(r.status, 200, 'shorts 탭 200');
    assert.ok(r.html.includes('video-tab-shorts') && r.html.includes('<nav class="pagination"'), 'shorts 탭 전용 넘김 유지');
    assert.ok(!r.html.includes('data-vt-pager'), 'shorts 탭에는 전체 탭 래퍼 없음');
    assert.ok(r.html.includes('href="/category/video?type=shorts&amp;page=2"'), 'shorts 탭 2쪽 링크');
    r = await S.getPage('/category/video?type=shorts&page=2');
    assert.equal(r.status, 200, 'shorts 탭 2쪽 200');
    assert.ok(r.html.includes('<nav class="pagination"') && /pg-num is-active[^>]*>2</.test(r.html), 'shorts 탭 2쪽 현재 2 표시');
    assert.equal(count(r.html, /data-shorts-card data-video-shape="9:16"/g), 2, 'shorts 탭 2쪽 카드 2건');
    assert.ok(!r.html.includes('data-video-card') && !r.html.includes('data-vt-pager'), 'shorts 탭 2쪽에 롱폼·전체 탭 래퍼 없음');

    // ⑤ 전체 탭 2쪽 직접 주소 — 롱폼 이어보기 + 롱폼 넘김만(현재 2), 쇼츠 섹션·쇼츠 넘김 없음
    r = await S.getPage('/category/video?page=2');
    assert.equal(r.status, 200, '전체 탭 2쪽 200');
    assert.ok(r.html.includes('data-vt-pager="wide"') && !r.html.includes('data-vt-pager="shorts"'), '전체 탭 2쪽: 롱폼 넘김만');
    assert.ok(/pg-num is-active[^>]*>2</.test(pagerDivAt(r.html, 'wide')), '전체 탭 2쪽 롱폼 넘김 현재 2 표시');
    assert.ok(!r.html.includes('data-vt-grid="shorts"'), '전체 탭 2쪽에 쇼츠 섹션 없음');
  } finally {
    await S.stop();
  }
}

/* ============================================================
 * 4) 픽스처 B — 쇼츠 0건(시사픽과 같은 상태): 롱폼 넘김만 표시
 * ============================================================ */
{
  const S = await mkServer('b', { wideCount: 14, shortsCount: 0, skin: 'classic' });
  try {
    const r = await S.getPage('/category/video');
    assert.equal(r.status, 200, '쇼츠 0건 전체 탭 200');
    assert.ok(r.html.includes('video-tab-all') && r.html.includes('data-type="classic"'), 'classic 스킨 전체 탭');
    assert.ok(/data-vt-tab="shorts"[^>]*>쇼츠 \(9:16\) <span class="vt-tab-count">0<\/span>/.test(r.html), '쇼츠 탭 건수 0');
    assert.ok(r.html.includes('data-vt-pager="wide"') && r.html.includes('type=wide&amp;page=2'), '롱폼 넘김은 표시(?type=wide&page=2)');
    assert.ok(!r.html.includes('data-vt-pager="shorts"'), '쇼츠 0건 — 쇼츠 넘김 없음');
    assert.ok(!r.html.includes('data-vt-section-head="shorts"'), '쇼츠 0건 — 쇼츠 섹션 없음');
    assert.equal(count(r.html, /<nav class="pagination"/g), 1, '쇼츠 0건 — 전체 탭 넘김은 롱폼 1개만');
    assert.ok(r.html.includes('롱폼 전체 보기'), '알약 단추 유지');
    // 롱폼 탭은 그대로
    const w = await S.getPage('/category/video?type=wide');
    assert.equal(w.status, 200, 'wide 탭 200');
    assert.ok(w.html.includes('<nav class="pagination"') && !w.html.includes('data-vt-pager'), 'wide 탭 기존 넘김 그대로');
  } finally {
    await S.stop();
  }
}

/* ============================================================
 * 5) 픽스처 C — 쇼츠 5건(1쪽뿐): 쇼츠 섹션은 보이되 쇼츠 넘김은 없음(wideTotalPages > 1 만)
 * ============================================================ */
{
  const S = await mkServer('c', { wideCount: 14, shortsCount: 5, skin: 'classic' });
  try {
    const r = await S.getPage('/category/video');
    assert.equal(r.status, 200, '쇼츠 5건 전체 탭 200');
    assert.ok(r.html.includes('data-vt-section-head="shorts"') && r.html.includes('data-vt-grid="shorts"'), '쇼츠 섹션(5건) 표시');
    assert.equal(count(r.html, /data-shorts-card data-video-shape="9:16"/g), 5, '쇼츠 카드 5건');
    assert.ok(r.html.includes('data-vt-pager="wide"') && r.html.includes('type=wide&amp;page=2'), '롱폼 넘김 표시');
    assert.ok(!r.html.includes('data-vt-pager="shorts"'), '쇼츠 1쪽뿐 — 쇼츠 넘김 없음(shortsTotalPages <= 1)');
    assert.equal(count(r.html, /<nav class="pagination"/g), 1, '전체 탭 넘김은 롱폼 1개만');
    assert.ok(r.html.includes('쇼츠 전체 보기'), '쇼츠 전체 보기 알약 단추는 그대로');
  } finally {
    await S.stop();
  }
}

console.log('PASS: v15.26 /category/video 전체 탭 롱폼·쇼츠 섹션별 독립 페이지 넘김(?type=wide|shorts&page=N · 현재 1 활성) + 알약 단추·wide/shorts 탭 넘김 유지 + 쇼츠 0건·1쪽 사이트에선 롱폼만 + style.css?v=' + sv);
