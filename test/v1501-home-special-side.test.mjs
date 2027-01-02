// v15.01: D타입(피드) 홈 판 정리 3종
//   ① 기획·특집 등 카테고리 피드를 ‘우측 컴팩트 상자’(cat_feed.opts.compact)로 — 오른쪽 사이드바 ‘많이 본 뉴스’ 위,
//      썸네일 없이 제목 위주 2~3건(1~2줄 말줄임) · 큰 카드 판(feed-cat-grid)은 그 자리에서 사라진다
//   ② 카테고리 피드 compact 는 side 모듈로 묶여 home-band-side 안에 렌더 · 뒤따르는 main 모듈(탑뉴스·현장n이슈)과 2단 밴드
//   ③ 피드 히어로 오른쪽 롤링 카드의 1,2,3(01/02/03) 번호 제거 · 제목 살짝 위로(패딩 20→32px · 모바일 12→22px) · 그라데이션 30→32%
//   ④ style.css?v=88 · 관리자 /admin/layout 저장 경로에서도 compact 옵션 보존
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setSetting } from '../src/db.mjs';
import { hashPassword, SESSION_COOKIE } from '../src/auth.mjs';
import { HOME_MODULE_CATALOG, HOME_MODULE_BY_TYPE, normalizeModuleOpts, normalizeHomeModules, parseHomeModules } from '../src/home-modules.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

/* ============================================================
 * 1) 카탈로그 · 옵션 정규화 — cat_feed.compact (기본 false)
 * ============================================================ */
const catDef = HOME_MODULE_CATALOG.find((d) => d.type === 'cat_feed');
assert.ok(catDef, 'cat_feed 카탈로그 존재');
const compactOpt = catDef.opts.find((o) => o.key === 'compact');
assert.ok(compactOpt && compactOpt.type === 'bool' && compactOpt.def === false, 'cat_feed compact 옵션(bool · 기본 false)');
assert.equal(normalizeModuleOpts('cat_feed', { count: 3 }).compact, false, '기본 compact=false');
assert.equal(normalizeModuleOpts('cat_feed', { count: 3, compact: true }).compact, true, 'compact=true 보존');
assert.equal(normalizeModuleOpts('cat_feed', { count: 5, compact: true }).count, 5, '기존 count 옵션 유지');
const norm = normalizeHomeModules([
  { id: 'cat:special', type: 'cat_feed', slug: 'special', on: true, opts: { count: 3, compact: true } },
  { id: 'cat:field', type: 'cat_feed', slug: 'field', on: true, opts: { count: 5 } },
]);
assert.equal(norm[0].opts.compact, true, 'normalizeHomeModules — compact 보존');
assert.equal(norm[1].opts.compact, false, 'normalizeHomeModules — 기본 false 채움');
assert.equal(norm[0].slug, 'special', 'slug 보존');
const parsed = parseHomeModules(JSON.stringify(norm));
assert.equal(parsed[0].opts.compact, true, 'parseHomeModules — JSON 왕복에서도 compact 보존');
assert.equal(HOME_MODULE_BY_TYPE.cat_feed.kind, 'main', '카탈로그 kind 는 main 그대로(compact 일 때만 side 로 렌더)');

/* ============================================================
 * 2) 소스 · CSS 가드
 * ============================================================ */
const homeSrc = read('src/views/home.mjs');
assert.ok(homeSrc.includes('export function feedSideCatBox'), 'home: feedSideCatBox');
assert.ok(homeSrc.includes("data-side-cat=") && homeSrc.includes('side-mini-list') && homeSrc.includes('side-mini-title'), 'home: 컴팩트 상자 마크업');
assert.ok(homeSrc.includes('fsm-badge') && homeSrc.includes('side-mini-thumb') && homeSrc.includes("i === 0 ? ' is-lead' : ''"), 'v15.02: 시그니처 배지·첫 기사 16:9 썸네일');
assert.ok(homeSrc.includes("kind === 'side'") || homeSrc.includes("? 'side' :"), 'home: compact → side 모듈 kind');
assert.ok(homeSrc.includes("m.type === 'cat_feed' && opts.compact"), 'home: compact 판정');
assert.ok(!homeSrc.includes('fh-item-no') && !homeSrc.includes('fh-item-meta'), 'home: 히어로 오른쪽 번호(01/02/03) 제거');
const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=90'), 'layout: style.css?v=88');
assert.ok(!layoutSrc.includes('/assets/style.css?v=74'), 'layout: v74 제거');
const css = read('src/public/style.css');
assert.ok(/\.fh-copy \{[^}]*padding: 0 28px 32px;/.test(css), '.fh-copy 데스크톱 — 제목 12px 위로(20→32px)');
assert.ok(css.includes('  .fh-copy { padding: 0 16px 22px; }'), '.fh-copy 모바일 — 제목 10px 위로(12→22px)');
assert.ok(/\.fh-shade \{[^}]*height: 32%/.test(css), '.fh-shade 높이 30→32%');
assert.ok(/\.fh-title \{[^}]*font-size: clamp\(28px, 4vw, 32px\)/.test(css), '.fh-title 글자 크기 유지(축소 없음)');
assert.ok(!css.includes('.fh-item-no'), 'style: .fh-item-no 제거');
assert.ok(css.includes('.feed-side-col .feed-side-mini') && css.includes('.side-mini-title') && css.includes('-webkit-line-clamp: 2'), 'style: 우측 컴팩트 상자 CSS');
const adminSrc = read('src/views/admin.mjs');
assert.ok(adminSrc.includes("m.opts.compact") && adminSrc.includes('오른쪽 사이드'), 'admin: compact 모듈은 오른쪽 사이드로 표기');

/* ============================================================
 * 3) 실제 서버 E2E — 피드 홈 모듈 배치 · 우측 컴팩트 · 번호 제거 · 관리자 저장
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1501-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1501 시험 언론사' }],
}));
const realNow = new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const PW = 'pw-test-1501';
const HQ_KEY = 'v1501-hq-key-test';
const HQ_SHA = crypto.createHash('sha256').update(HQ_KEY).digest('hex');

const MODULES = [
  { id: 'hero', type: 'hero', on: true, opts: { height: 415, count: 4 } },
  { id: 'strip_banner', type: 'strip_banner', on: true, opts: {} },
  { id: 'side_banner', type: 'side_banner', on: true, opts: {} },
  { id: 'cat:special', type: 'cat_feed', slug: 'special', on: true, opts: { count: 3, compact: true } },
  { id: 'side_rank', type: 'side_rank', on: true, opts: { count: 7, report: true } },
  { id: 'top_news', type: 'top_news', on: true, opts: { count: 8 } },
  { id: 'cat:field', type: 'cat_feed', slug: 'field', on: true, opts: { count: 5 } },
  { id: 'section_banner', type: 'section_banner', on: true, opts: {} },
  { id: 'video_theater', type: 'video_theater', on: true, opts: { count: 3, height: 260, grid: true } },
  { id: 'four_col_cats', type: 'region_grid', on: true, opts: { count: 5 } },
  { id: 'cat:goodlife', type: 'cat_feed', slug: 'goodlife', on: true, opts: { count: 5 } },
  { id: 'photo_showcase', type: 'photo_showcase', on: true, opts: { count: 10 } },
  { id: 'bottom_widgets', type: 'bottom_widgets', on: false, opts: { count: 7 } },
];

{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1501 시험 언론사');
  setSetting(sdb, 'api_key', 'fixture-v1501-key');
  setSetting(sdb, 'domain', 'fixture.test');
  setSetting(sdb, 'site_type', 'feed');
  setSetting(sdb, 'video_category_slug', 'video');
  setSetting(sdb, 'ranking_days', '15');
  setSetting(sdb, 'feed_news_cols', 'politics,education,scope:local=지역뉴스,scope:opinion=오피니언');
  setSetting(sdb, 'home_modules', JSON.stringify(MODULES));
  const cat = (id, slug, name, sort, parent = null) => sdb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(id, slug, name, sort, parent, realNow);
  cat(1, 'news', '뉴스', 1);
  cat(2, 'politics', '정치·행정', 1, 1);
  cat(3, 'education', '교육', 2, 1);
  cat(4, 'field', '현장n이슈', 2);
  cat(5, 'special', '기획·특집', 3);
  cat(6, 'opinion', '오피니언', 4);
  cat(7, 'reporter-note', '기자수첩', 1, 6);
  cat(8, 'column', '칼럼', 2, 6);
  cat(9, 'goodlife', '굿라이프', 5);
  cat(10, 'video', '굿뉴스TV', 6);
  cat(11, 'local', '지역 보도자료', 7);
  cat(12, 'sejong', '세종시', 1, 11);
  const insUser = sdb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)');
  insUser.run('v1501admin', hashPassword(PW), '관리자', 'admin@fixture.test', 'admin', realNow);
  const ins = sdb.prepare(`INSERT INTO articles (id, title, body, status, category_id, published_at, created_at, updated_at, image, is_top, views, article_type, source)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'admin')`);
  let seq = 0;
  const add = (id, title, catId, { top = 0, views = 10, image = '/uploads/v1501.webp' } = {}) => {
    seq += 1;
    ins.run(id, title, '<p>v1501 시험 기사 본문입니다.</p>', 'published', catId, ago(1000 - seq), realNow, realNow, image, top, views, 'news');
  };
  // 헤드라인(커버) 4건 — is_top=1 · 사진 있음
  add(101, 'v1501 헤드라인 하나', 4, { top: 1, views: 200 });
  add(102, 'v1501 헤드라인 둘', 5, { top: 1, views: 190 });
  add(103, 'v1501 헤드라인 셋', 9, { top: 1, views: 180 });
  add(104, 'v1501 헤드라인 넷', 2, { top: 1, views: 170 });
  // 현장n이슈 5
  for (let i = 0; i < 5; i += 1) add(200 + i, `v1501 현장이슈 ${i + 1}`, 4, { views: 150 - i });
  // 기획·특집 5 — 제목이 짧아 1~2줄 (컴팩트 상자는 이 중 3건만)
  for (let i = 0; i < 5; i += 1) add(300 + i, `[기획 ${i + 1}] 세종, 국가를 다시 그리다`, 5, { views: 120 - i });
  // 굿라이프 5
  for (let i = 0; i < 5; i += 1) add(400 + i, `v1501 굿라이프 ${i + 1}`, 9, { views: 90 - i });
  // 뉴스 4칸(정치·행정 / 교육 / 지역뉴스 / 오피니언) 4건씩
  for (let i = 0; i < 4; i += 1) add(500 + i, `v1501 정치행정 ${i + 1}`, 2, { views: 80 - i });
  for (let i = 0; i < 4; i += 1) add(520 + i, `v1501 교육 ${i + 1}`, 3, { views: 70 - i });
  for (let i = 0; i < 4; i += 1) add(540 + i, `v1501 세종 지역 ${i + 1}`, 12, { views: 60 - i });
  for (let i = 0; i < 4; i += 1) add(560 + i, `[기자수첩] v1501 오피니언 ${i + 1}`, 7, { views: 50 - i });
  add(580, '[칼럼] v1501 오피니언 칼럼', 8, { views: 45 });
  // 포토·영상 후보 (필요 없는 자리는 비어도 됨 — photo_showcase/video_theater 는 빈 목록이면 자동 숨김)
  for (let i = 0; i < 3; i += 1) add(600 + i, `v1501 영상 ${i + 1}`, 10, { views: 40 - i });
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
const getDb = (key) => { const d = new DatabaseSync(dbPath); const r = d.prepare('SELECT value FROM settings WHERE key=?').get(key); d.close(); return r ? r.value : undefined; };
const setDb = (key, value) => { const d = new DatabaseSync(dbPath); d.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value)); d.close(); };
let seq = 0;
const getPage = async (urlPath) => {
  seq += 1;
  const sep = urlPath.includes('?') ? '&' : '?';
  const r = await fetch(`${base}${urlPath}${sep}nc=${seq}`, { redirect: 'manual' });
  return { status: r.status, html: await r.text() };
};

try {
  /* (a) 기본 피드 홈 — 우측 컴팩트 기획·특집 · 번호 제거 · 사이드 순서 */
  let r = await getPage('/');
  assert.equal(r.status, 200, 'feed home 200');
  let html = r.html;
  assert.ok(html.includes('class="home home-feed"'), 'D타입 피드 홈');
  assert.ok(html.includes('/assets/style.css?v=90'), 'style.css?v=88');
  // 2단 밴드: 사이드 = 기관 배너 → 기획·특집(컴팩트) → 많이 본 뉴스(+제보)
  const sideStart = html.indexOf('<aside class="home-band-side');
  assert.ok(sideStart > 0, 'home-band-side 존재');
  const sideEnd = html.indexOf('</aside>', sideStart);
  const side = html.slice(sideStart, sideEnd);
  const atBanner = side.indexOf('data-module-id="side_banner"');
  const atSpecial = side.indexOf('data-module-id="cat_feed:special"');
  const atRank = side.indexOf('data-module-id="side_rank"');
  assert.ok(atSpecial >= 0 && atRank > atSpecial, `사이드 순서: 기획·특집(${atSpecial}) → 많이 본 뉴스(${atRank})`);
  assert.ok(atBanner < 0 || atBanner < atSpecial, `기관배너(${atBanner})는 기획·특집 위(배너 없으면 생략)`);
  assert.ok(side.includes('class="home-module is-side" data-home-module="cat_feed" data-module-id="cat_feed:special"'), '기획·특집은 side 모듈로 렌더');
  // 컴팩트 상자 — 썸네일 없이 제목 3건 · 더보기 링크
  const miniStart = side.indexOf('<section class="side-box feed-side-mini"');
  assert.ok(miniStart >= 0, 'feed-side-mini 상자');
  const mini = side.slice(miniStart, side.indexOf('</section>', miniStart));
  const miniItems = [...mini.matchAll(/<li class="side-mini-item(?: is-lead)?"><a href="\/article\/(\d+)">(?:<span class="side-mini-thumb">[\s\S]*?<\/span>)?<span class="side-mini-title">([^<]+)<\/span><\/a><\/li>/g)];
  assert.equal(miniItems.length, 3, '컴팩트 상자 제목 3건');
  assert.ok(mini.includes('data-side-cat="special"') && mini.includes('aria-label="기획·특집"'), '상자 data-side-cat · 이름');
  assert.ok(mini.includes('href="/category/special"') && mini.includes('더보기'), '상자 머리 제목·더보기 → /category/special');
  assert.ok(mini.includes('<h3><span class="fsm-badge" aria-hidden="true">SPECIAL</span><a href="/category/special">기획·특집</a></h3>'), '상자 제목이 카테고리 링크');
  assert.ok(mini.includes('<li class="side-mini-item is-lead"><a href="/article/304"><span class="side-mini-thumb"><img'), 'v15.02: 첫 기사만 16:9 썸네일');
  assert.equal((mini.match(/<span class="side-mini-thumb">/g) || []).length, 1, 'v15.02: 썸네일은 첫 기사 1장만');
  assert.ok(!mini.includes('feed-card-thumb'), '큰 카드 없음(사이드 컴팩트 상자)');
  assert.ok(miniItems.every((m) => m[2].startsWith('[기획 ')), '기획·특집 기사만');
  // 최신 3건(304, 303, 302) 이 순서대로 — 305(가장 오래)는 빠진다
  assert.deepEqual(miniItems.map((m) => Number(m[1])), [304, 303, 302], '최신 3건만(오래된 305·301 제외)');
  // 큰 카드 판(feed-cat special)은 사라졌다
  assert.ok(!html.includes('data-cat="special"'), '큰 기획·특집 카드 판 없음');
  // 뉴스 4칸 판(region_grid)은 영상 아래 · 굿라이프 위로 올라왔다
  const atVideo = html.indexOf('data-module-id="video_theater"');
  const atNews = html.indexOf('data-module-id="region_grid"');
  const atGood = html.indexOf('data-module-id="cat_feed:goodlife"');
  const atPhoto = html.indexOf('data-module-id="photo_showcase"');
  assert.ok(atVideo >= 0 && atNews > atVideo, '뉴스 판은 영상 아래');
  assert.ok(atGood > atNews, '뉴스 판이 굿라이프보다 위');
  assert.ok(atPhoto < 0 || atPhoto > atGood, '굿라이프 아래 포토(포토 기사 없으면 생략)');
  // 뉴스 4칸 내용 — 정치·행정 | 교육 | 지역뉴스 | 오피니언(기자수첩 포함)
  const newsStart = html.indexOf('data-module-id="region_grid"');
  const news = html.slice(newsStart, html.indexOf('data-module-id="cat_feed:goodlife"', newsStart));
  for (const label of ['뉴스', '정치·행정', '교육', '지역뉴스', '오피니언']) assert.ok(news.includes(`>${label}<`), '뉴스 판 칸: ' + label);
  assert.ok(news.includes('v1501 정치행정') && news.includes('v1501 교육') && news.includes('v1501 세종 지역') && news.includes('v1501 오피니언'), '뉴스 판 — 각 칸 최신 기사');
  // 기존 카테고리 피드(현장n이슈·굿라이프)는 그대로 큰 카드 판
  assert.ok(html.includes('<section class="feed-cat" data-section="feed-cat" data-cat="field">'), '현장n이슈 카드 판 유지');
  assert.ok(html.includes('<section class="feed-cat" data-section="feed-cat" data-cat="goodlife">'), '굿라이프 카드 판 유지');
  // 히어로 — 오른쪽 롤링 카드 4개, 01/02/03 번호 없음
  const heroStart = html.indexOf('<section class="feed-hero');
  const hero = html.slice(heroStart, html.indexOf('</section>', heroStart));
  assert.equal([...hero.matchAll(/class="fh-item[ "]/g)].length, 4, '히어로 오른쪽 롤링 카드 4개');
  assert.ok(!hero.includes('fh-item-no') && !hero.includes('fh-item-meta') && !/>0[1-4]</.test(hero), '히어로 오른쪽 1,2,3(01~04) 번호 없음');
  assert.ok(hero.includes('fh-item-thumb') && hero.includes('fh-item-title') && hero.includes('fh-item-sub'), '카드 사진·제목·부제는 유지');
  assert.ok(hero.includes('class="fh-shade"') && hero.includes('class="fh-copy"'), '헤드라인 그라데이션·제목 층 유지');
  // 서버 오류 로그 없음
  assert.ok(!/TypeError|ReferenceError|Failed to/.test(childLog), '서버 오류 없음: ' + childLog.slice(-300));

  /* (b) compact count 상한 — count 5 로 바꿔도 컴팩트 상자는 3건까지만 */
  const mods5 = MODULES.map((m) => (m.id === 'cat:special' ? { ...m, opts: { ...m.opts, count: 5, compact: true } } : m));
  setDb('home_modules', JSON.stringify(mods5));
  r = await getPage('/');
  assert.equal(r.status, 200);
  assert.equal([...r.html.slice(r.html.indexOf('<section class="side-box feed-side-mini"')).matchAll(/<li class="side-mini-item[ "]/g)].length, 3, 'count 5여도 컴팩트는 최대 3건');

  /* (c) compact=false — 기존 큰 카드 판 그대로(회귀 방지) · 사이드 순서 복원 */
  const modsOff = MODULES.map((m) => (m.id === 'cat:special' ? { ...m, opts: { ...m.opts, compact: false } } : m));
  setDb('home_modules', JSON.stringify(modsOff));
  r = await getPage('/');
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('<section class="feed-cat" data-section="feed-cat" data-cat="special">'), 'compact=false — 기존 카드 판');
  assert.ok(r.html.includes('feed-cat-grid') && r.html.includes('feed-card is-lead'), 'compact=false — 큰 카드 3열 격자');
  assert.ok(!r.html.includes('feed-side-mini'), 'compact=false — 컴팩트 상자 없음');
  setDb('home_modules', JSON.stringify(MODULES));

  /* (d) 관리자 /admin/layout 저장 경로 — 본사 마스터 키 잠금 해제 후 compact 옵션 보존 */
  const login = async () => {
    const lr = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: 'v1501admin', password: PW }), redirect: 'manual' });
    assert.equal(lr.status, 302, 'login 302');
    const sc = lr.headers.get('set-cookie') || '';
    return { cookie: sc.split(';')[0], token: sc.split(';')[0].slice(SESSION_COOKIE.length + 1) };
  };
  const admin = await login();
  let lr = await fetch(`${base}/admin/layout`, { headers: { cookie: admin.cookie } });
  let lhtml = await lr.text();
  assert.equal(lr.status, 200);
  assert.ok(lhtml.includes('/admin/layout/unlock') && !lhtml.includes('homeModulesList'), '잠금 화면(고객사 관리자)');
  // 마스터 키 잠금 해제
  let pr = await fetch(`${base}/admin/layout/unlock`, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: admin.token, hq_key: HQ_KEY }), redirect: 'manual' });
  assert.equal(pr.status, 302, 'unlock 302');
  const hqCookie = (pr.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(hqCookie.startsWith('onjo_hq='), 'onjo_hq 쿠키');
  const adminCookie = `${admin.cookie}; ${hqCookie}`;
  lr = await fetch(`${base}/admin/layout`, { headers: { cookie: adminCookie } });
  lhtml = await lr.text();
  assert.equal(lr.status, 200);
  assert.ok(lhtml.includes('homeModulesList'), '잠금 해제 — 홈 모듈 편집기');
  // cat:special 행 — compact 체크 · 오른쪽 사이드 표기
  const liStart = lhtml.indexOf('data-hm-id="cat:special"');
  assert.ok(liStart > 0, 'cat:special 행');
  const li = lhtml.slice(lhtml.lastIndexOf('<li', liStart), lhtml.indexOf('</li>', liStart));
  assert.ok(/data-hm-opt="compact"[^>]*checked/.test(li), '관리자 화면 — compact 체크됨');
  assert.ok(li.includes('오른쪽 사이드'), '관리자 화면 — 오른쪽 사이드 표기');
  // 저장(POST /admin/layout) — compact:true 가 home_modules JSON 에 보존
  pr = await fetch(`${base}/admin/layout`, { method: 'POST', headers: { cookie: adminCookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: admin.token, home_modules: JSON.stringify(MODULES) }), redirect: 'manual' });
  assert.equal(pr.status, 302, 'layout 저장 302');
  const saved = JSON.parse(getDb('home_modules'));
  const sp = saved.find((m) => m.id === 'cat:special');
  assert.ok(sp && sp.type === 'cat_feed' && sp.slug === 'special' && sp.opts.compact === true && sp.opts.count === 3, '저장된 home_modules — compact·count 보존');
  assert.ok(saved.find((m) => m.id === 'side_rank').opts.compact === undefined, '다른 모듈에는 compact 없음');
  // 저장 후 홈도 컴팩트 상자 유지(캐시 무효화)
  r = await getPage('/');
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('feed-side-mini') && !r.html.includes('data-cat="special"'), '저장 후 홈 — 컴팩트 상자 유지');

  /* (e) 모바일 UA 에서도 같은 구조(사이드바는 본문 아래 세로 흐름) */
  const mr = await fetch(`${base}/?nc=m1`, { headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' } });
  const mhtml = await mr.text();
  assert.equal(mr.status, 200, 'mobile home 200');
  assert.ok(mhtml.includes('feed-side-mini') && mhtml.includes('home-band-side'), '모바일 — 같은 컴팩트 상자 구조');
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v15.01 기획·특집 우측 컴팩트(많이 본 뉴스 위) · 뉴스 판 위로 · 히어로 번호 제거 · 제목 12px 위로 · style.css?v=88');
