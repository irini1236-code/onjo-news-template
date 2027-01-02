// v15.00: 🎬 영상판 롱폼(16:9) · 쇼츠(9:16) 분리 + 언론사별 영상판 표시 방식(video_page_mode)
//   ① videoPageMode — 'both'(기본 · 탭) | 'wide'(롱폼만) | 'shorts'(쇼츠만), 알 수 없는 값은 'both'
//   ② 비율 판별(SQL) — 명시적 쇼츠 신호(shorts 계열 orientation · /shorts/ · youtube.com/shorts · #shorts)만 쇼츠, 나머지 영상 기사는 모두 롱폼(16:9)
//   ③ store.mediaShapeCounts / mediaArticles(shape) / countMediaArticles(shape) — 한 번 집계로 전체·롱폼·쇼츠 건수
//   ④ videoTemplateCard shape — wide 카드(data-video-card · 16:9 · 배지 ‘영상’) / shorts 카드(data-shorts-card · 9:16 · 배지 ‘쇼츠’)
//   ⑤ E2E /category/video · /videos(301): both 모드 탭 [전체] [롱폼 (16:9)] [쇼츠 (9:16)] + 건수 배지 · ?type=all|wide|shorts 필터
//      · 전체 탭은 비율별 섹션(롱폼 → 쇼츠)으로 나눠 섞지 않는다 · 쇼츠 탭은 시어터 없이 9:16 세로 그리드 · 페이지 넘김에 type 유지
//      · wide/shorts 모드: 탭 숨김 · 그 비율만 · ?type 무시 · 홈 영상 섹션도 같은 비율만
//   ⑥ 관리자 /admin/settings ‘영상판 표시 방식’ select 저장(둘 다/롱폼만/쇼츠만) · 기본값 both · 잘못된 값은 기존 값 유지
//   ⑦ 4스킨(classic · magazine · briefing · feed) 모두 영상판 렌더 · style.css?v=88
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setSetting, getAllSettings, DEFAULT_SETTINGS, VIDEO_PAGE_MODES, videoPageMode } from '../src/db.mjs';
import { hashPassword, SESSION_COOKIE } from '../src/auth.mjs';
import * as store from '../src/store.mjs';
import { videoIsWide, videoTemplateCard } from '../src/views/layout.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

/* ============================================================
 * 1) videoPageMode — 기본 'both' · wide · shorts · 잘못된 값 → both
 * ============================================================ */
assert.deepEqual(Object.keys(VIDEO_PAGE_MODES), ['both', 'wide', 'shorts'], '표시 방식 3종');
assert.equal(DEFAULT_SETTINGS.video_page_mode, 'both', '기본값 both');
assert.equal(getAllSettings.toString().length > 0, true);
assert.equal(videoPageMode(undefined), 'both');
assert.equal(videoPageMode({}), 'both');
assert.equal(videoPageMode({ video_page_mode: '' }), 'both');
assert.equal(videoPageMode({ video_page_mode: 'both' }), 'both');
assert.equal(videoPageMode({ video_page_mode: 'wide' }), 'wide');
assert.equal(videoPageMode({ video_page_mode: 'shorts' }), 'shorts');
assert.equal(videoPageMode({ video_page_mode: '  WIDE ' }), 'wide', '대소문자·공백 허용');
assert.equal(videoPageMode({ video_page_mode: 'evil' }), 'both', '알 수 없는 값은 기본 both');

/* ============================================================
 * 2) 비율 판별 — SQL(store) 과 JS(layout.videoIsWide) 이 같은 기사 집합을 고른다
 * ============================================================ */
const tplZero = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1500-unit-'));
const udb = new DatabaseSync(path.join(tplZero, 'u.db'));
initSchema(udb);
const U_NOW = '2027-01-01T12:00:00.000Z';
const insU = udb.prepare(`INSERT INTO articles (id, title, body, status, category_id, published_at, created_at, updated_at, article_type, video_url, video_orientation, is_main_video)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
const SHORT_CASES = [
  // [id, article_type, video_url, video_orientation]
  [1, 'video', 'https://www.youtube.com/watch?v=AAAAAAAAAAA', ''],       // watch → wide
  [2, 'video', 'https://youtu.be/BBBBBBBBBBB', 'wide'],                    // 명시 wide
  [3, 'news', 'https://www.youtube.com/watch?v=CCCCCCCCCCC', ''],          // news + video_url → wide
  [4, 'video', 'https://www.youtube.com/live/DDDDDDDDDDD', '16:9'],        // live + 16:9 → wide
  [5, 'video', 'https://www.youtube.com/embed/EEEEEEEEEEE', 'horizontal'], // embed + horizontal → wide
  [6, 'video', 'https://cdn.example/clip-wide.mp4', ''],                   // url 에 wide → wide
  [7, 'video', 'https://www.youtube.com/shorts/FFFFFFFFFFF', ''],          // /shorts/ → shorts
  [8, 'video', 'https://www.youtube.com/watch?v=GGGGGGGGGGG', 'shorts'],   // 명시 shorts(URL 보다 우선)
  [9, 'video', 'https://www.youtube.com/watch?v=HHHHHHHHHHH', '9:16'],     // 9:16 → shorts
  [10, 'video', 'https://www.youtube.com/embed/IIIIIIIIIII', 'vertical'],  // vertical → shorts
  [11, 'news', 'https://cdn.example/reel.mp4#shorts', ''],                 // #shorts → shorts
  [12, 'video', '', ''],                                                   // 영상 주소 없는 옛 ‘video’ 기사 → 롱폼(16:9) 기본값(쇼츠로 몰지 않는다)
  [13, 'video', 'https://www.youtube.com/shorts/JJJJJJJJJJJ', 'wide'],     // orientation wide 가 URL 보다 우선 → wide
  [14, 'video', 'https://example.com/16x9-clip', ''],                      // 16x9 in url → wide
  [15, 'news', '', ''],                                                    // 영상 아님(범위 밖)
];
SHORT_CASES.forEach(([id, type, url, orient], i) => {
  insU.run(id, `비율 시험 ${id}`, '<p>본문</p>', 'published', null, `2027-01-01T00:${String(i).padStart(2, '0')}:00.000Z`, U_NOW, U_NOW, type, url, orient, 0);
});
// 명시적 쇼츠 신호 기준 기대 집합 — SQL(store) 결과와 같아야 한다
const inScope = SHORT_CASES.filter(([, type, url]) => type === 'video' || String(url).trim() !== '');
const EXPW = new Set(['wide', '16:9', '16/9', 'horizontal']);
const EXPS = new Set(['shorts', '9:16', '9/16', 'vertical']);
const isShortsByRule = (o, u) => {
  const oo = String(o || '').trim().toLowerCase();
  const uu = String(u || '');
  if (EXPS.has(oo)) return true;
  if (EXPW.has(oo)) return false;
  return /\/shorts\/|youtube\.com\/shorts|#shorts/i.test(uu);
};
const expectedShorts = inScope.filter(([id, type, url, orient]) => isShortsByRule(orient, url)).map(([id]) => id).sort((a, b) => a - b);
const expectedWide = inScope.filter(([id, type, url, orient]) => !isShortsByRule(orient, url)).map(([id]) => id).sort((a, b) => a - b);
assert.deepEqual(expectedShorts, [7, 8, 9, 10, 11], '명시 쇼츠 신호만 쇼츠');
assert.deepEqual(expectedWide, [1, 2, 3, 4, 5, 6, 12, 13, 14], '나머지 영상 기사는 모두 롱폼(16:9) — 영상 주소 없는 옛 video 기사·mp4 포함');
assert.equal(videoIsWide({ article_type: 'video', video_url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA', video_orientation: '' }), true, 'layout.videoIsWide 기존 헬퍼는 그대로 보존');
assert.deepEqual([...expectedWide, ...expectedShorts].sort((a, b) => a - b), inScope.map(([id]) => id).sort((a, b) => a - b), 'wide ↔ shorts 빠짐없이 이분법');

const sc = store.mediaShapeCounts(udb, U_NOW);
assert.equal(sc.total, inScope.length, 'mediaShapeCounts.total');
assert.equal(sc.wide, expectedWide.length, 'mediaShapeCounts.wide');
assert.equal(sc.shorts, expectedShorts.length, 'mediaShapeCounts.shorts');
assert.equal(sc.wide + sc.shorts, sc.total, 'wide + shorts = total');
const idsOf = (rows) => rows.map((r) => Number(r.id)).sort((a, b) => a - b);
assert.deepEqual(idsOf(store.mediaArticles(udb, U_NOW, { shape: 'wide', limit: 50 })), expectedWide, 'mediaArticles wide == 명시 쇼츠가 아닌 모든 영상 기사');
assert.deepEqual(idsOf(store.mediaArticles(udb, U_NOW, { shape: 'shorts', limit: 50 })), expectedShorts, 'mediaArticles shorts == 명시 쇼츠 신호');
assert.equal(store.countMediaArticles(udb, U_NOW, { shape: 'wide' }), expectedWide.length, 'countMediaArticles wide');
assert.equal(store.countMediaArticles(udb, U_NOW, { shape: 'shorts' }), expectedShorts.length, 'countMediaArticles shorts');
assert.equal(store.countMediaArticles(udb, U_NOW), inScope.length, 'shape 없으면 기존 전체');
assert.equal(store.mediaArticles(udb, U_NOW, { limit: 50 }).length, inScope.length, 'shape 없으면 기존 전체 목록');
// 순서는 언제나 최신 발행순(published_at DESC · id DESC) 그대로
const wideOrder = store.mediaArticles(udb, U_NOW, { shape: 'wide', limit: 50 }).map((r) => Number(r.id));
assert.deepEqual(wideOrder, [...wideOrder].sort((a, b) => b - a), 'wide 목록도 최신순 유지');
udb.close();
fs.rmSync(tplZero, { recursive: true, force: true });

/* ============================================================
 * 3) videoTemplateCard shape — wide(16:9 · 영상) / shorts(9:16 · 쇼츠) 마크업 · XSS 차단
 * ============================================================ */
const wideArt = { id: 11, title: '롱폼 시험', article_type: 'video', video_url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA', video_orientation: '' };
const shortsArt = { id: 22, title: '쇼츠 <script>alert(1)</script>', article_type: 'video', video_url: 'https://www.youtube.com/shorts/FFFFFFFFFFF' };
const wideCard = videoTemplateCard(wideArt, { metaHtml: '', shape: 'wide' });
assert.ok(wideCard.includes('data-video-card') && wideCard.includes('data-video-shape="16:9"'), 'wide 카드 = data-video-card · 16:9');
assert.ok(!wideCard.includes('data-shorts-card') && !wideCard.includes('vt-card-shorts'), 'wide 카드에 쇼츠 흔적 없음');
assert.ok(wideCard.includes('<span class="vt-badge">영상</span>'), 'wide 배지 = 영상');
const shortsCardHtml = videoTemplateCard(shortsArt, { metaHtml: '', shape: 'shorts' });
assert.ok(shortsCardHtml.includes('vt-card-shorts') && shortsCardHtml.includes('data-shorts-card') && shortsCardHtml.includes('data-video-shape="9:16"'), 'shorts 카드 = vt-card-shorts · 9:16');
assert.ok(!shortsCardHtml.includes('data-video-card'), 'shorts 카드는 시어터 전환([data-video-card]) 대상이 아니다');
assert.ok(shortsCardHtml.includes('<span class="vt-badge">쇼츠</span>'), 'shorts 배지 = 쇼츠');
assert.ok(!shortsCardHtml.includes('<script>alert(1)</script>') && shortsCardHtml.includes('&lt;script&gt;'), '제목 XSS 이스케이프');
const plainCard = videoTemplateCard(wideArt, { metaHtml: '' });
assert.ok(plainCard.includes('data-video-card') && !plainCard.includes('data-shorts-card') && !plainCard.includes('vt-card-shorts'), 'shape 없으면 기존 마크업 그대로');
const plainShorts = videoTemplateCard(shortsArt, { metaHtml: '' });
assert.ok(plainShorts.includes('data-video-card') && plainShorts.includes('<span class="vt-badge">쇼츠</span>'), 'shape 없으면 기존처럼 videoIsWide 기준 배지(쇼츠)');

/* ============================================================
 * 4) 소스 · CSS 가드
 * ============================================================ */
const dbSrc = read('src/db.mjs');
assert.ok(dbSrc.includes('VIDEO_PAGE_MODES') && dbSrc.includes('export function videoPageMode') && dbSrc.includes("video_page_mode: 'both'"), 'db: 표시 방식 설정 키·헬퍼');
const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=91'), 'style.css?v=88');
assert.ok(layoutSrc.includes("shape = ''") && layoutSrc.includes('data-shorts-card') && layoutSrc.includes('vt-card-shorts'), 'layout: 카드 shape');
const pagesSrc = read('src/views/pages.mjs');
for (const m of ['data-video-tabs', '롱폼 (16:9)', '쇼츠 (9:16)', 'vt-grid-shorts', 'data-vt-section-head', 'video-mode-', 'data-vt-grid="wide"', 'data-vt-grid="shorts"']) assert.ok(pagesSrc.includes(m), 'pages: ' + m);
const readerSrc = read('src/routes/reader.mjs');
for (const m of ['videoPageMode', 'mediaShapeCounts', "shape: 'wide'", "shape: 'shorts'", 'videoListQuery', 'videoMode']) assert.ok(readerSrc.includes(m), 'reader: ' + m);
const homeSrc = read('src/views/home.mjs');
assert.ok(homeSrc.includes("mode === 'shorts'") && homeSrc.includes('d.videoMode'), 'home: 영상 섹션 표시 방식 반영');
const storeSrc = read('src/store.mjs');
assert.ok(storeSrc.includes('mediaShapeCounts') && storeSrc.includes('VIDEO_SHORTS_SQL') && storeSrc.includes('VIDEO_WIDE_SQL') && storeSrc.includes('videoShapeSql'), 'store: 비율 필터');
const admViewSrc = read('src/views/admin.mjs');
assert.ok(admViewSrc.includes('name="video_page_mode"') && admViewSrc.includes('VIDEO_PAGE_MODES') && admViewSrc.includes('영상판 표시 방식'), 'admin view: 영상판 표시 방식 select');
const admRouteSrc = read('src/routes/admin.mjs');
assert.ok(admRouteSrc.includes('video_page_mode: Object.hasOwn(VIDEO_PAGE_MODES'), 'admin route: video_page_mode 저장·검증');
const styleCss = read('src/public/style.css');
for (const m of ['.vt-tabs', '.vt-tab.is-active', '.vt-grid.vt-grid-shorts', '.vt-card-shorts .vt-thumb', 'aspect-ratio: 9 / 16', '.vt-theater .vt-tabs', '.vt-sec-head', '@media (max-width: 680px)']) assert.ok(styleCss.includes(m), 'style.css: ' + m);

/* ============================================================
 * 5) 실제 서버 E2E — 표시 방식 3종 · ?type= 필터 · 비율별 섹션 · 홈 영상 섹션 · 관리자 저장
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1500-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1500 시험 언론사' }],
}));
const realNow = new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const PW = 'pw-test-1500';
const IDS = {
  W1: 101, W2: 102, W3: 103, W4: 104, W5: 105, W6: 106, E1: 107,
  S1: 201, S15: 215, N1: 301, WX: 401, FUT: 402,
};
{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1500 시험 언론사');
  setSetting(sdb, 'api_key', 'fixture-v1500-key');
  setSetting(sdb, 'video_category_slug', 'video');
  setSetting(sdb, 'domain', 'fixture.test');
  sdb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(1, 'video', '굿뉴스TV', 1, null, realNow);
  sdb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(2, 'news', '뉴스', 2, null, realNow);
  sdb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(3, 'politics', '정치', 3, null, realNow);
  const insUser = sdb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)');
  insUser.run('v1500admin', hashPassword(PW), '관리자', 'admin@fixture.test', 'admin', realNow);
  const ins = sdb.prepare(`INSERT INTO articles (id, title, body, status, embargo_at, category_id, published_at, created_at, updated_at, article_type, video_url, video_orientation, is_main_video, source)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'admin')`);
  const add = (id, title, { cat = 1, type = 'video', url = '', orient = '', main = 0, min = 600, status = 'published', embargo = null } = {}) =>
    ins.run(id, title, '<p>영상 기사 본문입니다.</p>', status, embargo, cat, ago(min), realNow, realNow, type, url, orient, main);
  // 롱폼(16:9) 6 + 공개된 엠바고 롱폼 1 = 7
  add(IDS.W1, 'v1500 롱폼 영상 하나', { url: 'https://www.youtube.com/watch?v=WIDE0000001', min: 600 });
  add(IDS.W2, 'v1500 롱폼 영상 둘', { url: 'https://youtu.be/WIDE0000002', orient: 'wide', min: 599 });
  add(IDS.W3, 'v1500 롱폼 영상 셋', { type: 'news', url: 'https://www.youtube.com/watch?v=WIDE0000003', main: 1, min: 598 });
  add(IDS.W4, 'v1500 롱폼 영상 넷', { url: 'https://www.youtube.com/live/WIDE0000004', orient: '16:9', min: 597 });
  add(IDS.W5, 'v1500 롱폼 영상 다섯', { url: 'https://www.youtube.com/embed/WIDE0000005', min: 596 });
  add(IDS.W6, 'v1500 롱폼 영상 여섯', { url: 'https://cdn.example/v1500-wide-clip.mp4', min: 595 });
  add(IDS.E1, 'v1500 롱폼 엠바고 해제', { url: 'https://www.youtube.com/watch?v=WIDE0000007', min: 590, status: 'embargo', embargo: ago(580) });
  // 쇼츠(9:16) 15 — S1 이 가장 최신, S15 가 가장 오래됐다(쇼츠가 롱폼보다 앞에 온다)
  // 쇼츠 14 — S1 이 가장 최신, S15 가 가장 오래됐다(205 는 제목만 video 이고 영상 주소가 없어 롱폼으로 분류)
  add(IDS.S1, 'v1500 쇼츠 원', { url: 'https://www.youtube.com/shorts/SHORT000001', min: 500 });
  add(202, 'v1500 쇼츠 둘', { url: 'https://www.youtube.com/watch?v=SHORT000002', orient: 'shorts', min: 501 });
  add(203, 'v1500 쇼츠 셋', { url: 'https://www.youtube.com/watch?v=SHORT000003', orient: '9:16', min: 502 });
  add(204, 'v1500 쇼츠 넷', { type: 'news', url: 'https://cdn.example/v1500-reel.mp4#shorts', main: 1, min: 503 });
  add(205, 'v1500 옛 video 기사 — 영상 주소 없음(롱폼으로 분류)', { min: 504 });
  add(206, 'v1500 쇼츠 여섯', { url: 'https://www.youtube.com/embed/SHORT000006', orient: 'vertical', min: 505 });
  for (let i = 7; i <= 15; i += 1) add(200 + i, `v1500 쇼츠 ${i}`, { url: `https://www.youtube.com/shorts/SHORT0000${String(i).padStart(2, '0')}`, min: 500 + (i - 1) });
  // 영상 아님 · 다른 카테고리 롱폼(가장 오래됨) · 미래 엠바고
  add(IDS.N1, 'v1500 영상 아닌 일반 기사', { cat: 2, type: 'news', min: 400 });
  add(IDS.WX, 'v1500 다른 카테고리 롱폼', { cat: 2, url: 'https://www.youtube.com/watch?v=WIDE0000099', min: 700 });
  add(IDS.FUT, 'v1500 미래 엠바고 롱폼', { url: 'https://www.youtube.com/watch?v=WIDE0000098', min: 100, status: 'embargo', embargo: new Date(Date.now() + 86400_000).toISOString() });
  sdb.close();
}

const childEnv = {
  ...process.env, DATA_DIR: dataDir, TENANT: '', PORT: String(freePort), HOST: '127.0.0.1',
  ONJO_WARM_HOME: '0', NODE_NO_WARNINGS: '1',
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
const getDb = (key, dflt = undefined) => { const d = new DatabaseSync(dbPath); const r = d.prepare('SELECT value FROM settings WHERE key=?').get(key); d.close(); return r ? r.value : dflt; };
const setDb = (key, value) => { const d = new DatabaseSync(dbPath); d.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value)); d.close(); };

let seq = 0;
const getPage = async (urlPath) => {
  seq += 1;
  // ?nc= 로 홈 캐시를 건너뛴다(안전 파라미터가 아닌 쿼리는 캐시하지 않음)
  const sep = urlPath.includes('?') ? '&' : '?';
  const r = await fetch(`${base}${urlPath}${sep}nc=${seq}`, { redirect: 'manual' });
  return { status: r.status, html: await r.text(), location: r.headers.get('location') || '' };
};
// 목록 페이지는 캐시 없음 — 쿼리를 그대로 보낸다(테스트용 nc 를 붙이지 않는다)
const getRaw = async (urlPath) => {
  const r = await fetch(`${base}${urlPath}`, { redirect: 'manual' });
  return { status: r.status, html: await r.text(), location: r.headers.get('location') || '' };
};

try {
  async function login(username) {
    const lr = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username, password: PW }), redirect: 'manual' });
    assert.equal(lr.status, 302, 'login ' + username);
    const cookie = (lr.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie.startsWith(SESSION_COOKIE + '='), 'cookie');
    return { cookie, token: cookie.slice(SESSION_COOKIE.length + 1), csrfCookie: cookie };
  }
  const admin = await login('v1500admin');
  // 설정 저장(POST /admin/settings) — 기존 화면이 보내는 값들을 함께 넣어 다른 설정이 지워지지 않게 한다
  const saveSettings = async (extra = {}) => {
    const form = {
      _csrf: admin.token, site_name: 'v1500 시험 언론사', domain: 'fixture.test', video_category_slug: 'video', home_video_section: '', video_section_position: 'after_latest', video_section_width: 'content', ...extra,
    };
    const r = await fetch(`${base}/admin/settings`, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), redirect: 'manual' });
    assert.equal(r.status, 302, 'settings POST 302: ' + (r.headers.get('location') || ''));
    assert.ok(!/err=1/.test(r.headers.get('location') || ''), 'settings 저장 오류 없음: ' + decodeURIComponent(r.headers.get('location') || ''));
    return r;
  };

  const TAB_ALL = 'data-vt-tab="all"', TAB_WIDE = 'data-vt-tab="wide"', TAB_SHORTS = 'data-vt-tab="shorts"';
  const desc = (html) => (html.match(/<p class="page-desc">([\s\S]*?)<\/p>/) || ['', ''])[1].replace(/<[^>]+>/g, '');
  const cardIds = (segment, re) => [...segment.matchAll(re)].map((m) => Number(m[1]));
  const sectionBetween = (html, key) => { // data-vt-section-head="key" 부터 다음 섹션 머리글/주석 끝까지
    const i = html.indexOf(`data-vt-section-head="${key}"`);
    if (i < 0) return '';
    const rest = html.slice(i);
    const j = rest.indexOf('data-vt-section-head="', 10);
    return j > 0 ? rest.slice(0, j) : rest;
  };
  const gridOf = (html, key) => { // data-vt-grid="key" 첫 그리드 통째
    const i = html.indexOf(`data-vt-grid="${key}"`);
    assert.ok(i >= 0, `data-vt-grid="${key}" 가 있어야 한다`);
    const start = html.lastIndexOf('<div class="vt-grid', i);
    const end = html.indexOf('</div>\n', i);
    // 카드가 여러 겹이라 다음 섹션 머리/주석/페이지 넘김 전까지로 자른다
    const stops = ['data-vt-section-head', '<nav class="pagination"', '</main>'].map((s) => html.indexOf(s, i)).filter((x) => x > i);
    const stop = Math.min(...(stops.length ? stops : [html.length]));
    return html.slice(start, stop);
  };

  /* (a) 기본(both) — /category/video: 탭 3개 + 건수 · 전체 탭 = 비율별 섹션(섞이지 않음) */
  let r = await getRaw('/category/video');
  assert.equal(r.status, 200, '/category/video 200');
  assert.ok(r.html.includes('data-video-tabs'), 'both 기본 — 탭 노출');
  assert.ok(r.html.includes(TAB_ALL) && r.html.includes(TAB_WIDE) && r.html.includes(TAB_SHORTS), '탭 3개: 전체 · 롱폼 · 쇼츠');
  assert.ok(r.html.includes('롱폼 (16:9)') && r.html.includes('쇼츠 (9:16)'), '탭 이름 롱폼 (16:9) / 쇼츠 (9:16)');
  const tabsHtml = r.html.slice(r.html.indexOf('<nav class="vt-tabs"'), r.html.indexOf('</nav>', r.html.indexOf('<nav class="vt-tabs"')));
  assert.ok(tabsHtml.includes('data-vt-tab="all"') && /data-vt-tab="all"[^>]*>전체 <span class="vt-tab-count">23<\/span>/.test(tabsHtml), '전체 탭 건수 23');
  assert.ok(/data-vt-tab="wide"[^>]*>롱폼 \(16:9\) <span class="vt-tab-count">9<\/span>/.test(tabsHtml), '롱폼 탭 건수 9');
  assert.ok(/data-vt-tab="shorts"[^>]*>쇼츠 \(9:16\) <span class="vt-tab-count">14<\/span>/.test(tabsHtml), '쇼츠 탭 건수 14');
  assert.ok(/aria-current="page"[^>]*data-vt-tab="all"|data-vt-tab="all"[^>]*aria-current="page"/.test(tabsHtml) && tabsHtml.includes('vt-tab is-active'), '전체 탭 활성');
  assert.ok(r.html.includes('video-mode-both') && r.html.includes('video-tab-all'), 'body class 표시 방식·탭');
  assert.ok(desc(r.html).includes('23') && desc(r.html).includes('영상 뉴스'), '전체 건수 안내: ' + desc(r.html));
  // 전체 탭 = 비율별 섹션 2개 (롱폼 섹션 → 쇼츠 섹션 순서)
  assert.ok(r.html.includes('data-vt-section-head="wide"') && r.html.includes('data-vt-section-head="shorts"'), '전체 탭 — 롱폼·쇼츠 섹션 머리글');
  assert.ok(r.html.indexOf('data-vt-section-head="wide"') < r.html.indexOf('data-vt-section-head="shorts"'), '롱폼 섹션 아래 쇼츠 섹션');
  assert.ok(r.html.includes('href="/category/video?type=wide"') && r.html.includes('href="/category/video?type=shorts"'), '섹션 전체보기 → ?type=wide|shorts');
  const wideGridHtml = gridOf(r.html, 'wide');
  const shortsGridHtml = gridOf(r.html, 'shorts');
  const wideCardIds = cardIds(wideGridHtml, /data-video-card data-video-shape="16:9" data-article-id="(\d+)"/g);
  const shortsCardIds = cardIds(shortsGridHtml, /data-shorts-card data-video-shape="9:16" data-article-id="(\d+)"/g);
  assert.ok(wideGridHtml.includes('data-video-card') && !wideGridHtml.includes('data-shorts-card') && !wideGridHtml.includes('vt-card-shorts'), '롱폼 그리드에는 롱폼 카드만(쇼츠 0)');
  assert.ok(shortsGridHtml.includes('data-shorts-card') && !shortsGridHtml.includes('data-video-card'), '쇼츠 그리드에는 쇼츠 카드만(롱폼 0)');
  assert.ok(!wideGridHtml.includes('>쇼츠<') && shortsGridHtml.includes('>쇼츠<'), '배지도 섞이지 않는다');
  // 전체 탭의 롱폼: 대표 1(최신 롱폼 = 엠바고 해제 E1, 쇼츠가 아님) + 나머지 롱폼 6장
  const featId = Number((r.html.match(/<section class="vt-feature" data-video-feature data-article-id="(\d+)"/) || [])[1]);
  assert.equal(featId, IDS.E1, '대표 플레이어 = 최신 롱폼(E1) — 쇼츠를 16:9 시어터에 넣지 않는다');
  assert.ok(!r.html.includes('video-embed is-shorts'), '대표 플레이어에 쇼츠(is-shorts) 없음');
  assert.deepEqual([...wideCardIds].sort((a, b) => a - b), [101, 102, 103, 104, 105, 106, 205, IDS.WX], '롱폼 그리드 = W1~W6 + 옛 video 기사 205 + WX (대표 E1 제외)');
  assert.equal(shortsCardIds.length, 5, '전체 탭 쇼츠 섹션 = 최신 5건(v15.08 큰 1줄 5칸)');
  assert.equal(shortsCardIds[0], IDS.S1, '쇼츠 섹션 맨 앞 = 최신 쇼츠(S1)');
  assert.ok(shortsCardIds.includes(202) && shortsCardIds.includes(206) && !shortsCardIds.includes(205), '쇼츠 섹션 = 명시 쇼츠 신호 기사만(옛 video 기사 205 제외)');
  assert.ok(shortsGridHtml.includes('vt-card-shorts') && shortsGridHtml.includes('data-video-shape="9:16"'), '쇼츠 = 9:16 세로 카드');
  // v15.26: 전체 탭도 섹션별 독립 넘김 — 이 픽스처는 롱폼 9건(대표 1 + 그리드 8 → 1쪽뿐, 넘김 없음) · 쇼츠 14건(2쪽, 넘김 있음)
  assert.ok(!r.html.includes('data-vt-pager="wide"'), 'v15.26: 롱폼이 1쪽뿐이면 전체 탭에 롱폼 넘김 없음');
  const allShortsPager = (r.html.match(/<div class="vt-sec-pager" data-vt-pager="shorts">[\s\S]*?<\/div>/) || [''])[0];
  assert.ok(allShortsPager.includes('<nav class="pagination"') && allShortsPager.includes('type=shorts&amp;page=2'), 'v15.26: 전체 탭 쇼츠 섹션 아래 ?type=shorts&page=2 전용 넘김');
  assert.ok(/pg-num is-active[^>]*>1</.test(allShortsPager), 'v15.26: 쇼츠 넘김 현재 1 활성');
  assert.equal((r.html.match(/<nav class="pagination"/g) || []).length, 1, 'v15.26: 전체 탭 넘김은 쇼츠 1개만');
  assert.ok(!r.html.includes('class="vt-theater"'), 'classic 스킨에는 시어터 없음(대표 플레이어 vt-feature)');

  /* (b) ?type=wide — 롱폼만 · 탭 활성 · 대표 플레이어 + 16:9 그리드 */
  r = await getRaw('/category/video?type=wide');
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('data-video-tabs') && r.html.includes('video-tab-wide'), 'wide 탭 — 탭은 그대로 보이고 wide 활성');
  assert.ok(/data-vt-tab="wide"[^>]*aria-current="page"|aria-current="page"[^>]*data-vt-tab="wide"/.test(r.html), 'wide 탭 aria-current');
  assert.ok(r.html.includes('data-vt-grid="wide"') && !r.html.includes('data-vt-grid="shorts"'), 'wide 탭 — 롱폼 그리드만');
  assert.ok(!r.html.includes('data-shorts-card') && !r.html.includes('data-vt-section-head'), 'wide 탭 — 쇼츠 카드·섹션 머리글 없음');
  assert.ok(desc(r.html).includes('9') && desc(r.html).includes('롱폼'), 'wide 탭 건수 안내: ' + desc(r.html));
  assert.equal(Number((r.html.match(/data-video-feature data-article-id="(\d+)"/) || [])[1]), IDS.E1, 'wide 탭 대표 = E1(재생 가능한 롱폼)');
  assert.deepEqual(cardIds(r.html, /data-video-card data-video-shape="16:9" data-article-id="(\d+)"/g).sort((a, b) => a - b), [101, 102, 103, 104, 105, 106, 205, IDS.WX], 'wide 탭 그리드 = W1~W6 + 205 + WX');
  const canonWide = (r.html.match(/rel="canonical" href="([^"]+)"/) || [])[1] || '';
  assert.ok(canonWide.endsWith('/category/video?type=wide'), 'canonical 에 type=wide 유지: ' + canonWide);

  /* (c) ?type=shorts — 쇼츠만 · 시어터 없음 · 9:16 세로 그리드 · 페이지 2 (type 유지) */
  r = await getRaw('/category/video?type=shorts');
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('video-tab-shorts') && r.html.includes('data-video-tabs'), 'shorts 탭 활성 · 탭 노출');
  assert.ok(!r.html.includes('data-vt-grid="wide"') && !r.html.includes('data-video-card') && !r.html.includes('vt-feature"') && !r.html.includes('class="vt-theater"'), 'shorts 탭 — 롱폼·시어터 없음');
  assert.ok(r.html.includes('data-vt-grid="shorts"') && r.html.includes('vt-card-shorts'), 'shorts 탭 — 9:16 세로 그리드');
  assert.ok(desc(r.html).includes('14') && desc(r.html).includes('쇼츠'), 'shorts 탭 건수 안내: ' + desc(r.html));
  let ids = cardIds(r.html, /data-shorts-card data-video-shape="9:16" data-article-id="(\d+)"/g);
  assert.equal(ids.length, 12, 'shorts 1페이지 = 12장');
  assert.equal(ids[0], IDS.S1, 'shorts 최신순 맨 앞 S1');
  assert.ok(!ids.includes(205), '영상 주소 없는 옛 video 기사는 쇼츠에 없다');
  assert.ok(r.html.includes('href="/category/video?type=shorts&amp;page=2"') || r.html.includes('href="/category/video?type=shorts&page=2"'), '페이지 넘김 링크에 type=shorts 유지');
  assert.ok(r.html.includes('video-mode-both') && r.html.includes('video-tab-shorts'), 'body class');
  const canonShorts = (r.html.match(/rel="canonical" href="([^"]+)"/) || [])[1] || '';
  assert.ok(canonShorts.endsWith('/category/video?type=shorts'), 'canonical 에 type=shorts 유지: ' + canonShorts);
  r = await getRaw('/category/video?type=shorts&page=2');
  ids = cardIds(r.html, /data-shorts-card data-video-shape="9:16" data-article-id="(\d+)"/g);
  assert.deepEqual(ids.slice().sort((a, b) => a - b), [214, 215], 'shorts 2페이지 = S14~S15 (2장)');
  assert.ok(r.html.includes('video-tab-shorts'), '2페이지에서도 shorts 탭 활성');

  /* (d) ?type=all · 알 수 없는 type → 전체(비율별 섹션) 로 폴백 */
  for (const q of ['?type=all', '?type=xyz', '?type=']) {
    r = await getRaw('/category/video' + q);
    assert.equal(r.status, 200, q);
    assert.ok(r.html.includes('data-vt-section-head="wide"') && r.html.includes('data-vt-section-head="shorts"'), q + ' → 전체 섹션');
    assert.ok(r.html.includes('video-tab-all'), q + ' → 전체 탭 활성');
  }

  /* (e) /videos(카테고리 미지정) — 영상 템플릿 그대로 + ?type= 탭 필터 */
  setDb('video_category_slug', '');
  try {
    r = await getRaw('/videos');
    assert.equal(r.status, 200, '카테고리 미지정 /videos 200');
    assert.ok(r.html.includes('data-video-tabs') && r.html.includes('href="/videos?type=wide"') && r.html.includes('href="/videos?type=shorts"'), '/videos 기본 주소로 탭');
    assert.ok(r.html.includes('data-vt-section-head="wide"') && r.html.includes('data-vt-section-head="shorts"'), '/videos 전체 = 비율별 섹션');
    // 카테고리 미지정이면 범위가 넓어 다른 카테고리 롱폼(WX)까지 포함된다(wide 8 · shorts 15 · 전체 23)
    assert.ok(/data-vt-tab="wide"[^>]*>롱폼 \(16:9\) <span class="vt-tab-count">9<\/span>/.test(r.html), '/videos wide 9 (WX 포함)');
    assert.ok(/data-vt-tab="shorts"[^>]*>쇼츠 \(9:16\) <span class="vt-tab-count">14<\/span>/.test(r.html), '/videos shorts 14');
    assert.ok(/data-vt-tab="all"[^>]*>전체 <span class="vt-tab-count">23<\/span>/.test(r.html), '/videos 전체 23');
    r = await getRaw('/videos?type=shorts');
    assert.ok(r.html.includes('video-tab-shorts') && r.html.includes('data-vt-grid="shorts"') && !r.html.includes('data-video-card'), '/videos?type=shorts');
  } finally {
    setDb('video_category_slug', 'video');
  }
  /* /videos → /category/video 301 — ?type=·?page= 도 함께 넘긴다 */
  r = await getRaw('/videos');
  assert.equal(r.status, 301); assert.equal(r.location, '/category/video', '/videos → /category/video');
  r = await getRaw('/videos?type=shorts');
  assert.equal(r.status, 301); assert.equal(r.location, '/category/video?type=shorts', '/videos?type=shorts → type 유지');
  r = await getRaw('/videos?type=wide&page=2');
  assert.equal(r.status, 301); assert.equal(r.location, '/category/video?type=wide&page=2', '/videos?type=wide&page=2 → type·page 유지');
  r = await getRaw('/videos?type=all');
  assert.equal(r.status, 301); assert.equal(r.location, '/category/video', '전체(all)는 기본값이라 주소에 넣지 않는다');

  /* (f) 4스킨(classic · magazine · briefing · feed) — 영상판이 스킨과 무관하게 같은 규칙으로 렌더된다 */
  for (const skin of ['classic', 'magazine', 'briefing', 'feed']) {
    setDb('site_type', skin);
    try {
      r = await getRaw('/category/video');
      assert.equal(r.status, 200, skin + ' 전체 200');
      assert.ok(r.html.includes(`data-type="${skin}"`), skin + ' skin');
      assert.ok(r.html.includes('data-video-tabs') && r.html.includes('data-vt-section-head="wide"') && r.html.includes('data-vt-section-head="shorts"'), skin + ' 전체 = 탭 + 두 섹션');
      if (skin === 'magazine' || skin === 'feed') {
        assert.ok(r.html.includes('class="vt-theater"') || r.html.includes('vt-theater '), skin + ' 시어터 — 대표 스크린은 롱폼');
        assert.ok(!r.html.includes('video-embed is-shorts'), skin + ' 시어터 대표에 쇼츠 없음');
        assert.ok(r.html.indexOf('data-vt-section-head="wide"') > r.html.indexOf('class="vt-theater"'), skin + ' 시어터 아래 롱폼 섹션');
      }
      r = await getRaw('/category/video?type=shorts');
      assert.ok(r.html.includes('data-vt-grid="shorts"') && !r.html.includes('data-video-card') && !r.html.includes('class="vt-theater"'), skin + ' 쇼츠 탭 — 시어터 없이 9:16 그리드');
      r = await getRaw('/category/video?type=wide');
      assert.ok(r.html.includes('data-vt-grid="wide"') && !r.html.includes('data-shorts-card'), skin + ' wide 탭 — 롱폼만');
      if (skin === 'magazine' || skin === 'feed') assert.ok(r.html.includes('vt-theater'), skin + ' wide 탭 시어터 유지');
    } finally {
      setDb('site_type', 'classic');
    }
  }

  /* (g) 관리자 설정 — 영상판 표시 방식 select · 기본 both · 저장(POST /admin/settings) */
  r = await fetch(`${base}/admin/settings`, { headers: { cookie: admin.cookie } });
  let admHtml = await r.text();
  assert.equal(r.status, 200, 'admin settings 200');
  assert.ok(admHtml.includes('영상판 표시 방식') && admHtml.includes('name="video_page_mode"'), '관리자 — 영상판 표시 방식 select');
  for (const k of ['both', 'wide', 'shorts']) assert.ok(admHtml.includes(`<option value="${k}"`), 'option ' + k);
  assert.ok(admHtml.includes('롱폼 + 쇼츠 둘 다') && admHtml.includes('롱폼 (16:9)만') && admHtml.includes('쇼츠 (9:16)만'), '선택 이름');
  assert.ok(/<option value="both" selected>/.test(admHtml), '기본값 both 선택됨');

  // 저장 — wide
  await saveSettings({ video_page_mode: 'wide' });
  assert.equal(getDb('video_page_mode'), 'wide', '설정 저장 → wide');
  assert.equal(getDb('video_category_slug'), 'video', '다른 설정 보존');
  r = await getRaw('/category/video');
  assert.ok(r.html.includes('video-mode-wide'), 'wide 모드 body class');
  assert.ok(!r.html.includes('data-video-tabs') && !r.html.includes('data-shorts-card') && !r.html.includes('data-vt-section-head'), 'wide 모드 — 탭 숨김 · 쇼츠 0');
  assert.ok(desc(r.html).includes('9') && desc(r.html).includes('롱폼'), 'wide 모드 — 롱폼만 9건: ' + desc(r.html));
  assert.ok(r.html.includes('data-vt-grid="wide"') && r.html.includes('data-video-feature'), 'wide 모드 — 롱폼 대표+그리드');
  // ?type=shorts 도 무시하고 롱폼만
  r = await getRaw('/category/video?type=shorts');
  assert.ok(r.html.includes('data-vt-grid="wide"') && !r.html.includes('data-shorts-card') && !r.html.includes('data-video-tabs'), 'wide 모드에서는 ?type=shorts 도 무시');
  // 관리자 화면에도 wide 선택 반영
  r = await fetch(`${base}/admin/settings`, { headers: { cookie: admin.cookie } });
  admHtml = await r.text();
  assert.ok(/<option value="wide" selected>/.test(admHtml), '관리자 화면 wide 선택');
  // 홈 영상 섹션 — wide 모드: 롱폼만 (video-card is-wide) · 쇼츠 카드 0
  let home = await getPage('/');
  assert.equal(home.status, 200);
  assert.ok(home.html.includes('data-media-section="video"'), '홈 영상 섹션');
  assert.ok(home.html.includes('video-card is-wide') && !home.html.includes('class="shorts-card"'), 'wide 모드 홈 — 롱폼 카드만');
  assert.ok(home.html.includes('/assets/style.css?v=91'), 'style.css?v=88');
  // 홈에 쇼츠 기사 제목(S1)은 영상 카드로 나오지 않는다(다른 섹션 일반 기사로는 나올 수 있어 카드 클래스로만 확인)
  assert.ok(!home.html.includes(`data-video-shape="9:16"`), 'wide 모드 홈 — 9:16 쇼츠 카드 0');

  // 저장 — shorts
  await saveSettings({ video_page_mode: 'shorts' });
  assert.equal(getDb('video_page_mode'), 'shorts', '설정 저장 → shorts');
  r = await getRaw('/category/video');
  assert.ok(r.html.includes('video-mode-shorts') && r.html.includes('video-tab-shorts'), 'shorts 모드 body class');
  assert.ok(!r.html.includes('data-video-tabs') && !r.html.includes('data-video-card') && !r.html.includes('vt-feature"') && !r.html.includes('class="vt-theater"'), 'shorts 모드 — 탭·롱폼·시어터 없음');
  assert.ok(r.html.includes('data-vt-grid="shorts"') && r.html.includes('vt-card-shorts') && !r.html.includes('data-vt-section-head'), 'shorts 모드 — 9:16 세로 그리드만(섹션 머리글 없음)');
  assert.ok(desc(r.html).includes('14') && desc(r.html).includes('쇼츠'), 'shorts 모드 — 쇼츠 14건: ' + desc(r.html));
  assert.equal(cardIds(r.html, /data-shorts-card data-video-shape="9:16" data-article-id="(\d+)"/g).length, 12, 'shorts 모드 1페이지 12장');
  assert.ok(r.html.includes('href="/category/video?page=2"'), 'shorts 모드 페이지 넘김(탭 없음 → type 없이 page)');
  r = await getRaw('/category/video?page=2');
  assert.deepEqual(cardIds(r.html, /data-shorts-card data-video-shape="9:16" data-article-id="(\d+)"/g).sort((a, b) => a - b), [214, 215], 'shorts 모드 2페이지 = S14~S15');
  r = await getRaw('/category/video?type=wide');
  assert.ok(r.html.includes('video-mode-shorts') && r.html.includes('data-vt-grid="shorts"') && !r.html.includes('data-video-card'), 'shorts 모드에서는 ?type=wide 도 무시');
  // 홈 영상 섹션 — shorts 모드: 유튜브 ID가 있어도 9:16 쇼츠 카드로만
  home = await getPage('/');
  assert.ok(home.html.includes('data-media-section="video"'), '홈 영상 섹션(shorts 모드)');
  assert.ok(home.html.includes('class="shorts-card"') && home.html.includes('data-video-shape="9:16"'), 'shorts 모드 홈 — 쇼츠 카드');
  assert.ok(!home.html.includes('video-card is-wide'), 'shorts 모드 홈 — 가로 롱폼 카드 0');
  assert.ok(home.html.includes('data-video-shape="9:16"') && !home.html.includes('data-video-shape="16:9"'), 'shorts 모드 홈 — 16:9 카드 0');

  // 잘못된 값('evil') → 기존 값(shorts) 유지
  await saveSettings({ video_page_mode: 'evil' });
  assert.equal(getDb('video_page_mode'), 'shorts', '잘못된 값은 기존 값 유지');

  // 저장 — both 로 복귀(탭 다시 노출 · 홈도 기존 모습)
  await saveSettings({ video_page_mode: 'both' });
  assert.equal(getDb('video_page_mode'), 'both', '설정 저장 → both');
  r = await getRaw('/category/video');
  assert.ok(r.html.includes('data-video-tabs') && r.html.includes('data-vt-section-head="wide"') && r.html.includes('data-vt-section-head="shorts"'), 'both 복귀 — 탭·두 섹션');
  home = await getPage('/');
  assert.ok(home.html.includes('data-media-section="video"') && (home.html.includes('class="shorts-card"') || home.html.includes('video-card is-wide')), 'both 복귀 — 홈 영상 섹션 정상');

  /* (h) feed 스킨 홈 shorts 모드 — 영상 모듈이 16:9 그리드(fv3-card) 대신 쇼츠 스트립 */
  setDb('site_type', 'feed');
  try {
    await saveSettings({ video_page_mode: 'shorts' });
    home = await getPage('/');
    assert.equal(home.status, 200, 'feed home shorts 200');
    assert.ok(home.html.includes('data-media-section="video"') && home.html.includes('class="shorts-card"') && !home.html.includes('fv3-card') && !home.html.includes('video-card is-wide'), 'feed 홈 shorts 모드 — 쇼츠 스트립만');
    await saveSettings({ video_page_mode: 'wide' });
    home = await getPage('/');
    assert.ok(home.html.includes('data-media-section="video"') && !home.html.includes('class="shorts-card"'), 'feed 홈 wide 모드 — 쇼츠 카드 0');
  } finally {
    setDb('site_type', 'classic');
    await saveSettings({ video_page_mode: 'both' });
  }

  /* (i) CSS 제공 */
  r = await fetch(`${base}/assets/style.css?v=91`);
  const css = await r.text();
  assert.equal(r.status, 200, 'style.css?v=88 200');
  assert.ok(css.includes('.vt-tabs') && css.includes('.vt-grid.vt-grid-shorts') && css.includes('aspect-ratio: 9 / 16') && css.includes('.vt-theater .vt-tabs'), 'v15.00 CSS 제공');
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v15.00 🎬 영상판 롱폼(16:9)·쇼츠(9:16) 분리 · 탭 [전체]·[롱폼]·[쇼츠] 건수 배지 · ?type= 필터 · 비율별 섹션(섞임 0) · 표시 방식 both/wide/shorts · 홈 영상 섹션 연동 · 관리자 저장');
