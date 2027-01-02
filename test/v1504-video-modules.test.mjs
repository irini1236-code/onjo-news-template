// v15.04: 홈 롱폼(16:9)·쇼츠(9:16 슬림) 독립 모듈 분리 + 기획·특집 틴트 복구/헤더 통일 + 서브면 흰 바탕 정리
//   ① video_wide (롱폼 16:9 · 기본 3장 · 제목 수정) · video_shorts (쇼츠 9:16 슬림 3:4 · 기본 5장 · 없으면 자동 숨김)
//   ② ON/OFF 토글 · 위/아래 순서 자유 교체 · 빼기/끼우기(모듈 추가) — /admin/layout 저장 경로까지
//   ③ 기존 video_theater(구 video_gallery) 모듈은 하위 호환 100% 유지
//   ④ 기획·특집(.feed-side-mini) 브랜드 틴트 복구(흰 카드 규칙에서 제외) · 헤더 글씨 18px/700·높이·목록 14px 통일 · overflow:hidden 클립
//   ⑤ 서브면(기사 상세·목록·전체기사·검색) 흰 바탕 복귀 + 목록 행 호버(#F4F7FB · 제목 브랜드 컬러)
//   ⑥ style.css?v=88 · admin.css?v=42 · admin.js?v=27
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

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

// D타입(피드) 홈 모듈 체계가 있는 repo(템플릿·굿뉴스365)에서만 모듈 카탈로그·E2E 를 검증한다.
// (시사픽은 B타입 매거진 홈이라 홈 모듈 엔진이 없고, 공용 CSS·캐시버스터·서브면 흰 바탕만 검증한다.)
const hasModules = fs.existsSync(new URL('../src/home-modules.mjs', import.meta.url));
const mod = hasModules ? await import('../src/home-modules.mjs') : null;

if (hasModules) {
  const { HOME_MODULE_CATALOG, HOME_MODULE_BY_TYPE, normalizeModuleOpts, normalizeHomeModules, defaultHomeModules } = mod;
/* ============================================================
 * 1) 카탈로그 · 옵션 정규화 — 독립 모듈 2종 + 기존 video_theater 보존
 * ============================================================ */
const wideDef = HOME_MODULE_BY_TYPE.video_wide;
const shortsDef = HOME_MODULE_BY_TYPE.video_shorts;
assert.ok(wideDef && wideDef.kind === 'full', 'video_wide 카탈로그(full)');
assert.ok(shortsDef && shortsDef.kind === 'full', 'video_shorts 카탈로그(full)');
assert.ok(HOME_MODULE_BY_TYPE.video_theater, '기존 video_theater 모듈 유지(하위 호환)');
assert.equal(HOME_MODULE_CATALOG.filter((d) => d.type === 'video_wide').length, 1, 'video_wide 카탈로그 중복 없음');
assert.equal(normalizeModuleOpts('video_wide', {}).count, 3, 'video_wide 기본 3장');
assert.equal(normalizeModuleOpts('video_wide', {}).title, '', 'video_wide 제목 기본 빈값(영상 카테고리 이름 사용)');
assert.equal(normalizeModuleOpts('video_shorts', {}).count, 5, 'video_shorts 기본 5장');
assert.equal(normalizeModuleOpts('video_shorts', {}).title, '쇼츠', 'video_shorts 제목 기본 쇼츠');
assert.equal(normalizeModuleOpts('video_wide', { title: '  굿뉴스TV  ' }).title, '굿뉴스TV', '제목 공백 정리');
assert.equal(normalizeModuleOpts('video_wide', { title: '가'.repeat(60) }).title.length, 24, '제목 24자 제한');
assert.equal(normalizeModuleOpts('video_shorts', { count: 99 }).count, 8, '쇼츠 수 상한 8');
assert.equal(normalizeModuleOpts('video_wide', { count: 1 }).count, 3, '롱폼 수 하한 3');
const norm = normalizeHomeModules([
  { id: 'video_wide', type: 'video_wide', on: true, opts: { title: '굿뉴스TV', count: 3 } },
  { id: 'video_shorts', type: 'video_shorts', on: true, opts: { title: '쇼츠', count: 5 } },
  { id: 'video_theater', type: 'video_theater', on: true, opts: { count: 3, height: 260, grid: true } },
]);
assert.equal(norm.length, 3, '세 영상 모듈 공존');
assert.equal(norm[0].opts.title, '굿뉴스TV', 'video_wide title 보존');
assert.equal(norm[1].opts.count, 5, 'video_shorts count 보존');
const defaults = defaultHomeModules({ settings: { site_type: 'feed' }, categories: [] });
assert.ok(defaults.some((m) => m.type === 'video_theater'), '기본 배치(defaultHomeModules)는 기존 video_theater 그대로');

}

/* ============================================================
 * 2) 소스 · CSS 가드
 * ============================================================ */
const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=88'), 'layout: style.css?v=88');
assert.ok(!layoutSrc.includes('/assets/style.css?v=77'), 'layout: v77 제거');
assert.ok(layoutSrc.includes('export function videoShapeOf'), 'layout: videoShapeOf (SQL 규칙과 같은 비율 판별)');
const css = read('src/public/style.css');
const homeSrc = read('src/views/home.mjs');
const adminSrc = read('src/views/admin.mjs');
const adminJs = read('src/public/admin.js');
if (hasModules) {
  assert.ok(homeSrc.includes("case 'video_wide':") && homeSrc.includes("case 'video_shorts':"), 'home: 독립 영상 모듈 2종 렌더');
  assert.ok(homeSrc.includes('data-video-module="video_wide"') && homeSrc.includes('data-video-module="video_shorts"'), 'home: 모듈 식별자');
  assert.ok(homeSrc.includes('function videoModuleHref'), 'home: 비율별 더보기 링크');
}
// 롱폼 모듈 CSS — 16:9 콤팩트
assert.ok(css.includes('.video-wide .fv3-thumb { height: auto; aspect-ratio: 16 / 9; border-radius: 16px; }'), 'CSS: 롱폼 16:9 콤팩트 카드');
assert.ok(css.includes('.video-wide .feed-video-grid3 { display: grid; grid-template-columns: repeat(var(--vt-cols, 3), minmax(0, 1fr)); gap: 18px 16px; }'), 'CSS: 롱폼 3열 그리드');
// 쇼츠 모듈 CSS — 3:4 슬림(9:16 보다 짧게) + 5열 + 모바일 2열
assert.ok(css.includes('.feed-shorts .shorts-thumb { height: auto; aspect-ratio: 3 / 4; border-radius: 16px;'), 'CSS: 쇼츠 3:4 슬림(9:16 원길이보다 짧게)');
assert.ok(!/\.feed-shorts \.shorts-thumb \{[^}]*aspect-ratio: 9 \/ 16/.test(css), 'CSS: 쇼츠는 9:16 전체 길이가 아님');
assert.ok(css.includes('.feed-shorts .shorts-row { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px; }'), 'CSS: 쇼츠 5장 가로 배열');
assert.ok(css.includes('.feed-shorts .shorts-row { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }'), 'CSS: 모바일 쇼츠 2열');
// 기획·특집 틴트 복구 + 헤더 통일 + overflow 클립
assert.ok(css.includes('.home-feed .home-band-side .side-box:not(.report-cta):not(.feed-side-mini) { padding: 16px 16px 10px; border: 1px solid var(--v15-card-line); border-radius: 20px; background: #fff; }'), 'CSS: 기획·특집은 흰 카드 규칙에서 제외 → 틴트 복구');
assert.ok(css.includes('.feed-side-col .feed-side-mini {\n  position: relative; overflow: hidden;\n  padding: 19px 16px 8px;\n  border: 1px solid var(--brand-soft);\n  border-radius: 20px;\n  background: linear-gradient(180deg, var(--brand-tint) 0%, #ffffff 62%);'), 'CSS: 기획·특집 틴트 + overflow:hidden 클립');
assert.ok(css.includes('.feed-side-col .feed-side-mini .side-box-head h3 { gap: 8px; font-size: 18px; font-weight: 700; line-height: 1.6; letter-spacing: -0.02em; }'), 'CSS: 기획·특집 헤더 18px/700 (많이 본 뉴스와 동일)');
assert.ok(css.includes('.feed-side-col .feed-side-rank .side-box-head h3 { font-size: 18px; }'), 'CSS: 많이 본 뉴스 헤더 18px 기준 유지');
assert.ok(css.includes('.side-mini-title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 14px; font-weight: 500; line-height: 1.42;'), 'CSS: 기획·특집 2·3번째 제목 14px/500 (많이 본 뉴스 14px/500)');
assert.ok(css.includes('.feed-side-col .feed-side-rank .rank-body a { font-size: 14px; line-height: 1.42; }'), 'CSS: 많이 본 뉴스 목록 14px 기준 유지');
// 서브면 흰 바탕 + 호버
assert.ok(css.includes('.page-article main.article-page { padding: 26px 0 72px; background: #fff; }'), 'CSS: 기사 상세 흰 바탕');
assert.ok(css.includes('  padding: 0;\n  border: 0;\n  border-radius: 0;\n  background: transparent;\n  box-shadow: none;\n}'), 'CSS: 기사 상세 감싸는 흰 카드 제거');
assert.ok(css.includes('body.page-search main.listing-page { background: #fff; padding: 24px 0 72px; }'), 'CSS: 목록·전체기사·검색 흰 바탕');
assert.ok(css.includes('.listing-page .list-cards { padding: 0; border: 0; border-radius: 0; background: transparent; }'), 'CSS: 목록 감싸는 흰 카드 제거');
assert.ok(css.includes('.listing-page .list-card:hover { background: #F4F7FB; }'), 'CSS: 목록 행 호버 옅은 회색');
assert.ok(css.includes('.listing-page .list-card:hover .lc-title, .listing-page .list-card:hover .lc-title a { color: var(--brand); }'), 'CSS: 목록 행 호버 제목 브랜드 컬러');
assert.ok(css.includes('.home-feed .feed-local-list li a:hover,\n.home-feed .feed-op-list li a:hover { background: #F4F7FB; color: var(--brand); }'), 'CSS: 메인 목록 행 호버');
// 관리자 편집기 — 모듈 빼기/끼우기 (홈 모듈 편집기가 있는 repo 만)
if (hasModules) {
  assert.ok(adminSrc.includes('data-hm-del') && adminSrc.includes('data-hm-add') && adminSrc.includes('data-hm-template'), 'admin: 모듈 빼기·끼우기 UI');
  assert.ok(adminSrc.includes('/assets/admin.css?v=42') && adminSrc.includes('/assets/admin.js?v=27'), 'admin: 캐시버스터 38/25');
  assert.ok(adminJs.includes('data-hm-del') && adminJs.includes('hmAddOption') && adminJs.includes('homeModuleAddBtn'), 'admin.js: 모듈 빼기·추가 동작');
}

if (hasModules) {
/* ============================================================
 * 3) 실제 서버 E2E — 독립 모듈 렌더 · ON/OFF · 순서 · 자동 숨김 · 관리자 저장
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1504-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1504 시험 언론사' }],
}));
const realNow = new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const PW = 'pw-test-1504';
const HQ_KEY = 'v1504-hq-key-test';

const MODULES = [
  { id: 'hero', type: 'hero', on: true, opts: { height: 415, count: 4 } },
  { id: 'top_news', type: 'top_news', on: true, opts: { count: 8 } },
  { id: 'video_wide', type: 'video_wide', on: true, opts: { title: '굿뉴스TV', count: 3 } },
  { id: 'video_shorts', type: 'video_shorts', on: true, opts: { title: '쇼츠', count: 5 } },
  { id: 'region_grid', type: 'region_grid', on: true, opts: { count: 5 } },
];

{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1504 시험 언론사');
  setSetting(sdb, 'api_key', 'fixture-v1504-key');
  setSetting(sdb, 'domain', 'fixture.test');
  setSetting(sdb, 'site_type', 'feed');
  setSetting(sdb, 'video_category_slug', 'video');
  setSetting(sdb, 'home_modules', JSON.stringify(MODULES));
  const cat = (id, slug, name, sort, parent = null) => sdb.prepare('INSERT INTO categories (id, slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?,?)').run(id, slug, name, sort, parent, realNow);
  cat(1, 'news', '뉴스', 1);
  cat(2, 'field', '현장n이슈', 2);
  cat(10, 'video', '굿뉴스TV', 6);
  cat(11, 'local', '지역 보도자료', 7);
  cat(12, 'sejong', '세종시', 1, 11);
  const insUser = sdb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)');
  insUser.run('v1504admin', hashPassword(PW), '관리자', 'admin@fixture.test', 'admin', realNow);
  const ins = sdb.prepare(`INSERT INTO articles (id, title, body, status, category_id, published_at, created_at, updated_at, image, is_top, views, article_type, source, video_url, video_orientation, is_main_video)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'admin', ?, ?, ?)`);
  let seq = 0;
  const add = (id, title, catId, { top = 0, views = 10, image = '/uploads/v1504.webp', type = 'news', videoUrl = '', orientation = '', mainVideo = 0 } = {}) => {
    seq += 1;
    ins.run(id, title, '<p>v1504 시험 기사 본문입니다.</p>', 'published', catId, ago(1000 - seq), realNow, realNow, image, top, views, type, videoUrl, orientation, mainVideo);
  };
  // 헤드라인 4건
  add(101, 'v1504 헤드라인 하나', 2, { top: 1, views: 200 });
  add(102, 'v1504 헤드라인 둘', 2, { top: 1, views: 190 });
  add(103, 'v1504 헤드라인 셋', 2, { top: 1, views: 180 });
  add(104, 'v1504 헤드라인 넷', 2, { top: 1, views: 170 });
  // 롱폼(16:9) 4건 — 유튜브 watch
  add(201, 'v1504 롱폼 기자회견 하나', 10, { type: 'video', videoUrl: 'https://www.youtube.com/watch?v=AAAAAAAAA01', image: '' });
  add(202, 'v1504 롱폼 기자회견 둘', 10, { type: 'video', videoUrl: 'https://www.youtube.com/watch?v=AAAAAAAAA02', image: '' });
  add(203, 'v1504 롱폼 기자회견 셋', 10, { type: 'video', videoUrl: 'https://www.youtube.com/watch?v=AAAAAAAAA03', image: '' });
  add(204, 'v1504 롱폼 기자회견 넷', 10, { type: 'video', videoUrl: 'https://www.youtube.com/watch?v=AAAAAAAAA04', image: '' });
  // 쇼츠(9:16) 2건 — 가장 최신
  add(301, 'v1504 탑정호 첫 태양 쇼츠', 10, { type: 'video', videoUrl: 'https://www.youtube.com/shorts/SSSSSSSSS01', orientation: 'shorts', image: '' });
  add(302, 'v1504 아침 안개 쇼츠', 10, { type: 'video', videoUrl: 'https://www.youtube.com/shorts/SSSSSSSSS02', orientation: 'shorts', image: '' });
  // 지역 4칸
  for (let i = 0; i < 4; i += 1) add(400 + i, `v1504 세종 지역 ${i + 1}`, 12, { views: 60 - i });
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
const moduleBlock = (html, type) => {
  const start = html.indexOf(`data-home-module="${type}"`);
  if (start < 0) return '';
  const end = html.indexOf('data-home-module="', start + 20);
  return html.slice(start, end > 0 ? end : undefined);
};

try {
  /* (a) 독립 모듈 2종 — 위 롱폼(16:9) / 아래 쇼츠(슬림 9:16) */
  let r = await getPage('/');
  assert.equal(r.status, 200, 'feed home 200');
  let html = r.html;
  assert.ok(html.includes('class="home home-feed"'), 'D타입 피드 홈');
  assert.ok(html.includes('/assets/style.css?v=88'), 'style.css?v=88');
  const atWide = html.indexOf('data-home-module="video_wide"');
  const atShorts = html.indexOf('data-home-module="video_shorts"');
  assert.ok(atWide > 0 && atShorts > atWide, `모듈 순서: 롱폼(${atWide}) → 쇼츠(${atShorts})`);
  const wide = moduleBlock(html, 'video_wide');
  const shorts = moduleBlock(html, 'video_shorts');
  assert.ok(wide.includes('video-theater video-wide') && wide.includes('data-video-module="video_wide"'), '롱폼 모듈 — 어두운 영상 판 스타일 계승');
  assert.ok(wide.includes('<h2>굿뉴스TV</h2>'), '롱폼 모듈 제목(수정값)');
  assert.ok(wide.includes('href="/category/video?type=wide"'), '롱폼 더보기 → 영상판 롱폼 탭');
  assert.ok(wide.includes('v1504 롱폼 기자회견 넷') && wide.includes('v1504 롱폼 기자회견 둘'), '롱폼 최신 3장 노출(204·203·202)');
  // v15.08: video_theater 의 ‹ › 3장씩 넘기기 복원 — 기본 3장 노출 + 나머지는 hidden 으로 대기(최대 12개)
  assert.ok(/<article class="fv3-card" data-article-id="201" data-vb-card hidden>/.test(wide), '롱폼 4번째(201)는 다음 쪽 대기(hidden)');
  assert.ok(!wide.includes('쇼츠'), '롱폼 모듈에는 쇼츠가 섞이지 않음');
  assert.equal([...wide.matchAll(/class="fv3-card"/g)].length, 4, '롱폼 카드 4장(3장 노출 + 1장 대기)');
  assert.equal((wide.match(/data-vb-card hidden/g) || []).length, 1, '첫 쪽 뒤 1장 hidden');
  assert.ok(wide.includes('data-video-board') && wide.includes('data-vb-per="3"'), '롱폼 — 3장씩 넘기기 보드');
  assert.ok(wide.includes('data-vb-nav') && wide.includes('data-vb-prev') && wide.includes('data-vb-next'), '롱폼 — ‹ › 넘기기 단추');
  assert.ok(wide.includes('data-youtube-id="AAAAAAAAA04"') || wide.includes('i.ytimg.com/vi/AAAAAAAAA04/'), '롱폼 유튜브 썸네일');
  assert.ok(shorts.includes('class="feed-section feed-shorts"') && shorts.includes('data-video-module="video_shorts"'), '쇼츠 모듈');
  assert.ok(shorts.includes('<h2>쇼츠</h2>'), '쇼츠 모듈 제목');
  assert.ok(shorts.includes('href="/category/video?type=shorts"'), '쇼츠 더보기 → 영상판 쇼츠 탭');
  assert.ok(shorts.includes('class="shorts-row"') && shorts.includes('class="shorts-card"'), '쇼츠 슬림 줄 카드');
  assert.equal([...shorts.matchAll(/class="shorts-card"/g)].length, 2, '쇼츠 기사 2건');
  assert.ok(shorts.includes('v1504 탑정호 첫 태양 쇼츠') && shorts.includes('v1504 아침 안개 쇼츠'), '쇼츠 제목');
  assert.ok(!shorts.includes(v1504WideTitle()), '쇼츠 모듈에 롱폼이 섞이지 않음');
  assert.ok(html.includes('data-video-board'), 'v15.08 — 롱폼 모듈도 페이지 넘김 보드(data-video-board) 사용');
  assert.ok(!/TypeError|ReferenceError|Failed to/.test(childLog), '서버 오류 없음: ' + childLog.slice(-300));

  /* (b) 순서 교체(쇼츠 → 롱폼) · ON/OFF(쇼츠 끄기) — 저장 즉시 반영 */
  const swapped = [
    MODULES[0], MODULES[1],
    { ...MODULES[3] },
    { ...MODULES[2] },
    MODULES[4],
  ];
  setDb('home_modules', JSON.stringify(swapped));
  r = await getPage('/');
  assert.equal(r.status, 200);
  html = r.html;
  assert.ok(html.indexOf('data-home-module="video_shorts"') < html.indexOf('data-home-module="video_wide"'), '위/아래 순서 교체 — 쇼츠가 롱폼 위로');
  const offShorts = MODULES.map((m) => (m.id === 'video_shorts' ? { ...m, on: false } : m));
  setDb('home_modules', JSON.stringify(offShorts));
  r = await getPage('/');
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('data-home-module="video_wide"') && !r.html.includes('data-home-module="video_shorts"'), '쇼츠 OFF — 롱폼만 남음');
  const offWide = MODULES.map((m) => (m.id === 'video_wide' ? { ...m, on: false } : m));
  setDb('home_modules', JSON.stringify(offWide));
  r = await getPage('/');
  assert.ok(!r.html.includes('data-home-module="video_wide"') && r.html.includes('data-home-module="video_shorts"'), '롱폼 OFF — 쇼츠만 남음');
  setDb('home_modules', JSON.stringify(MODULES));

  /* (c) 제목 수정 · 개수 옵션 · 쇼츠가 없으면 자동 숨김 */
  const retitled = MODULES.map((m) => (m.id === 'video_wide' ? { ...m, opts: { title: '롱폼 영상', count: 4 } } : (m.id === 'video_shorts' ? { ...m, opts: { title: '금방 올라오는 쇼츠', count: 2 } } : m)));
  setDb('home_modules', JSON.stringify(retitled));
  r = await getPage('/');
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('<h2>롱폼 영상</h2>'), '롱폼 모듈 제목 수정 반영');
  assert.equal([...moduleBlock(r.html, 'video_wide').matchAll(/class="fv3-card"/g)].length, 4, '롱폼 count 4');
  assert.ok(r.html.includes('<h2>금방 올라오는 쇼츠</h2>'), '쇼츠 모듈 제목 수정 반영');
  // 쇼츠 기사를 모두 롱폼으로 바꾸면 쇼츠 모듈은 자동으로 사라진다
  { const d = new DatabaseSync(dbPath); d.prepare("UPDATE articles SET video_url='https://www.youtube.com/watch?v=AAAAAAAAA09', video_orientation='wide' WHERE id IN (301,302)").run(); d.close(); }
  r = await getPage('/');
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('data-home-module="video_wide"'), '쇼츠 없어도 롱폼은 그대로');
  assert.ok(!r.html.includes('data-home-module="video_shorts"'), '쇼츠 기사 0건 — 쇼츠 모듈 자동 숨김');
  { const d = new DatabaseSync(dbPath); d.prepare("UPDATE articles SET video_url='https://www.youtube.com/shorts/SSSSSSSSS01', video_orientation='shorts' WHERE id=301").run(); d.prepare("UPDATE articles SET video_url='https://www.youtube.com/shorts/SSSSSSSSS02', video_orientation='shorts' WHERE id=302").run(); d.close(); }
  setDb('home_modules', JSON.stringify(MODULES));

  /* (d) 기존 video_theater 모듈 하위 호환 100% — 예전 배치 그대로 렌더 */
  const legacy = [
    MODULES[0], MODULES[1],
    { id: 'video_theater', type: 'video_theater', on: true, opts: { count: 3, height: 260, grid: true } },
    MODULES[4],
  ];
  setDb('home_modules', JSON.stringify(legacy));
  r = await getPage('/');
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('data-home-module="video_theater"') && r.html.includes('data-video-board'), '기존 video_theater — 3장 넘김 보드 그대로');
  assert.ok(r.html.includes('style="--vt-h:260px;--vt-cols:3"'), '기존 video_theater 옵션 그대로');
  assert.equal([...r.html.matchAll(/class="fv3-card"/g)].length, 6, '기존 보드처럼 count*2 이상(최대 15) 카드 렌더');
  assert.ok(!r.html.includes('data-home-module="video_wide"') && !r.html.includes('data-home-module="video_shorts"'), '독립 모듈 없이도 기존 배치 정상');
  setDb('home_modules', JSON.stringify(MODULES));

  /* (e) 관리자 /admin/layout — 빼기·끼우기 UI · 제목 옵션 · 저장 */
  const login = async () => {
    const lr = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: 'v1504admin', password: PW }), redirect: 'manual' });
    assert.equal(lr.status, 302, 'login 302');
    const sc = lr.headers.get('set-cookie') || '';
    return { cookie: sc.split(';')[0], token: sc.split(';')[0].slice(SESSION_COOKIE.length + 1) };
  };
  const admin = await login();
  let lr = await fetch(`${base}/admin/layout`, { headers: { cookie: admin.cookie } });
  let lhtml = await lr.text();
  assert.equal(lr.status, 200);
  assert.ok(lhtml.includes('/admin/layout/unlock') && !lhtml.includes('homeModulesList'), '잠금 화면');
  let pr = await fetch(`${base}/admin/layout/unlock`, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: admin.token, hq_key: HQ_KEY }), redirect: 'manual' });
  assert.equal(pr.status, 302, 'unlock 302');
  const hqCookie = (pr.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(hqCookie.startsWith('onjo_hq='), 'onjo_hq 쿠키');
  const adminCookie = `${admin.cookie}; ${hqCookie}`;
  lr = await fetch(`${base}/admin/layout`, { headers: { cookie: adminCookie } });
  lhtml = await lr.text();
  assert.equal(lr.status, 200);
  assert.ok(lhtml.includes('homeModulesList'), '잠금 해제 — 홈 모듈 편집기');
  const rowOf = (id) => {
    const at = lhtml.indexOf(`data-hm-id="${id}"`);
    if (at < 0) return '';
    return lhtml.slice(lhtml.lastIndexOf('<li', at), lhtml.indexOf('</li>', at));
  };
  const wrow = rowOf('video_wide');
  const srow = rowOf('video_shorts');
  assert.ok(wrow.includes('data-hm-type="video_wide"') && wrow.includes('data-hm-opt="title"') && wrow.includes('value="굿뉴스TV"'), '관리자 — 롱폼 모듈 제목 입력칸');
  assert.ok(wrow.includes('data-hm-opt="count"') && wrow.includes('value="3"'), '관리자 — 롱폼 카드 수 3');
  assert.ok(wrow.includes('data-hm-up') && wrow.includes('data-hm-down') && wrow.includes('data-hm-del') && wrow.includes('data-hm-on'), '관리자 — 롱폼 위/아래·빼기·노출 토글');
  assert.ok(srow.includes('data-hm-type="video_shorts"') && srow.includes('data-hm-opt="title"') && srow.includes('value="쇼츠"'), '관리자 — 쇼츠 모듈 제목 입력칸');
  assert.ok(srow.includes('data-hm-del') && srow.includes('data-hm-on'), '관리자 — 쇼츠 빼기·노출 토글');
  assert.ok(lhtml.includes('id="homeModuleAddSelect"') && lhtml.includes('id="homeModuleAddBtn"') && lhtml.includes('data-hm-template="video_shorts"') && lhtml.includes('data-hm-template="video_wide"'), '관리자 — 모듈 끼우기(추가) UI·템플릿');
  // 현재 배치에 있는 모듈은 추가 목록에서 빠진다(중복 방지) — video_theater 는 추가 가능
  const sel = lhtml.slice(lhtml.indexOf('id="homeModuleAddSelect"'), lhtml.indexOf('</select>', lhtml.indexOf('id="homeModuleAddSelect"')));
  assert.ok(sel.includes('value="video_theater"'), '추가 목록 — 없는 모듈(video_theater)');
  assert.ok(!sel.includes('value="video_wide"') && !sel.includes('value="video_shorts"'), '추가 목록 — 이미 배치된 모듈은 제외');

  // 저장(POST /admin/layout) — title·count 보존 · video_shorts 를 끄고 video_wide 를 아래로 옮긴 배치
  const nextMods = [
    MODULES[0], MODULES[1],
    { id: 'video_shorts', type: 'video_shorts', on: false, opts: { title: '금방 올라오는 쇼츠', count: 4 } },
    { id: 'video_wide', type: 'video_wide', on: true, opts: { title: '굿뉴스TV 롱폼', count: 3 } },
    MODULES[4],
  ];
  pr = await fetch(`${base}/admin/layout`, { method: 'POST', headers: { cookie: adminCookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: admin.token, home_modules: JSON.stringify(nextMods) }), redirect: 'manual' });
  assert.equal(pr.status, 302, 'layout 저장 302');
  const saved = JSON.parse(getDb('home_modules'));
  const sw = saved.find((m) => m.id === 'video_wide');
  const ss = saved.find((m) => m.id === 'video_shorts');
  assert.ok(sw && sw.type === 'video_wide' && sw.on === true && sw.opts.title === '굿뉴스TV 롱폼' && sw.opts.count === 3, '저장 — video_wide title·count 보존');
  assert.ok(ss && ss.type === 'video_shorts' && ss.on === false && ss.opts.title === '금방 올라오는 쇼츠' && ss.opts.count === 4, '저장 — video_shorts ON/OFF·title·count 보존');
  r = await getPage('/');
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('<h2>굿뉴스TV 롱폼</h2>') && !r.html.includes('data-home-module="video_shorts"'), '저장 후 홈 — 제목 반영 · 꺼진 쇼츠 숨김');
  setDb('home_modules', JSON.stringify(MODULES));

  /* (f) 서브면(기사 상세·카테고리 목록) 정상 렌더 */
  r = await getPage('/article/201');
  assert.equal(r.status, 200, '기사 상세 200');
  assert.ok(r.html.includes('article article-main') && r.html.includes('v1504 롱폼 기자회견 하나'), '기사 상세 렌더');
  r = await getPage('/category/field');
  assert.equal(r.status, 200, '카테고리 목록 200');
  assert.ok(r.html.includes('class="list-cards"'), '카테고리 목록 렌더');
  r = await getPage('/articles');
  assert.equal(r.status, 200, '전체기사 200');
  r = await getPage('/search?q=' + encodeURIComponent('롱폼'));
  assert.equal(r.status, 200, '검색 200');
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

}

function v1504WideTitle() { return 'v1504 롱폼 기자회견 하나'; }

console.log('PASS: v15.04 홈 롱폼·쇼츠 독립 모듈(빼기/끼우기·순서·ON/OFF·자동 숨김·기존 video_theater 호환) · 기획·특집 틴트 복구/헤더 통일 · 서브면 흰 바탕 · style.css?v=88');
