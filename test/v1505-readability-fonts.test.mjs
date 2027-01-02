// v15.05: 양사(굿뉴스365 · 시사픽) 가독성 폰트 전면 확대 + 시사픽 포토·영상 풀 와이드 + 영상 서브면 1,440px 통일
//   ① 상단 GNB 16.5px/700 (1줄 유지) · 최신뉴스 티커 배지 15px·제목 16.5~17px
//   ② 헤드라인 큰 제목 굿뉴스365 → 시사픽(40px) 통일 · 오른쪽 목록 확대(굿뉴스365 4건 · 시사픽 5→4칸)
//   ③ 메인 카드·목록·오피니언·기획·특집·사이드바 글씨 확대 (#475569 요약)
//   ④ 시사픽 포토 슬라이드 풀 와이드(840→100%) · 영상 서브면(/category/video) 양사 1,440px 통일
//   ⑤ video_wide + video_shorts 인접 시 margin-top 0 · 한 판(다크 극장판)으로 연결 (독립 모듈·빼기/끼우기 유지)
//   ⑥ style.css?v=88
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
// D타입(피드) 홈 모듈 체계가 있는 repo(템플릿·굿뉴스365)에서만 feed 모듈 배치를 검증한다.
// 시사픽은 B타입 매거진 홈이라 공용 CSS·캐시버스터·히어로 4칸만 검증한다.
const hasModules = fs.existsSync(new URL('../src/home-modules.mjs', import.meta.url));

/* ============================================================
 * 1) 소스 · CSS 가드 — v15.05 확대 수치와 선택자
 * ============================================================ */
const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=90'), 'layout: style.css?v=88');
assert.ok(!layoutSrc.includes('/assets/style.css?v=78'), 'layout: v78 제거');
const css = read('src/public/style.css');
assert.ok(css.includes('v15.05 — 양사(굿뉴스365 · 시사픽) 가독성 폰트 전면 확대'), 'CSS: v15.05 블록');

// ① GNB
assert.ok(css.includes('.nav-list-feed .nav-item { padding: 0 20px; font-size: 16.5px; font-weight: 700; letter-spacing: -0.02em; }'), 'CSS: 굿뉴스365 GNB 16.5px/700');
assert.ok(css.includes('.nav-list-mag .nav-item { font-size: 16.5px; font-weight: 700; letter-spacing: -0.02em; }'), 'CSS: 시사픽 GNB 16.5px/700');
// ② 최신뉴스 티커
assert.ok(css.includes('.ticker-feed .ticker-in { height: 44px; }'), 'CSS: 굿뉴스365 티커 띠 44px');
assert.ok(css.includes('.ticker-feed .ticker-label { height: 29px; padding: 0 12px; font-size: 15px; }'), 'CSS: 굿뉴스365 티커 배지 15px');
assert.ok(css.includes('.ticker-feed .ticker-v-item .ticker-title { font-size: 17px; line-height: 29px; font-weight: 700; color: #0b1220; }'), 'CSS: 굿뉴스365 티커 제목 17px');
assert.ok(css.includes('.ticker-thin .ticker-in { height: 44px; gap: 14px; }'), 'CSS: 시사픽 티커 띠 44px');
assert.ok(css.includes('.ticker-thin .ticker-label { font-size: 15px; font-weight: 800; }'), 'CSS: 시사픽 티커 배지 15px');
assert.ok(css.includes('.ticker-thin .ticker-item { height: 28px; font-size: 16.5px; font-weight: 600; color: #0b1220; }'), 'CSS: 시사픽 티커 제목 16.5px');
// ③ 헤드라인 통일 + 오른쪽 목록
assert.ok(css.includes('.home-feed .fh-title { font-size: clamp(30px, 2.8vw, 40px); font-weight: 800; line-height: 1.22; letter-spacing: -0.035em; }'), 'CSS: 굿뉴스365 헤드라인 40px(시사픽과 통일)');
assert.ok(css.includes('.home-feed .fh-item-title { font-size: 15px;'), 'CSS: 굿뉴스365 헤드라인 오른쪽 4건 제목 15px');
assert.ok(css.includes('.home-feed .fh-item-sub { font-size: 13.5px;'), 'CSS: 굿뉴스365 헤드라인 오른쪽 4건 요약 13.5px');
assert.ok(css.includes('.roll-tab-title { font-size: 17.5px; line-height: 1.36; color: #0b1220; }'), 'CSS: 시사픽 롤링 탭 제목 17.5px');
assert.ok(css.includes('.roll-tab-sub { font-size: 13.5px; line-height: 1.4; color: #475569; }'), 'CSS: 시사픽 롤링 탭 요약 13.5px');
// ④ 메인 카드·목록
assert.ok(css.includes('.home-magazine .latest-section .card-title { font-size: 19.5px; line-height: 1.4; }'), 'CSS: 시사픽 최신 뉴스 카드 제목 19.5px');
assert.ok(css.includes('.home-magazine .latest-section .card-sum { font-size: 14.5px; line-height: 1.55; color: #475569; }'), 'CSS: 시사픽 최신 뉴스 요약 14.5px #475569');
assert.ok(css.includes('.home-magazine .mag-wide-section .card-title { font-size: 20px; line-height: 1.38; }'), 'CSS: 시사픽 기획·특집 카드 제목 20px');
assert.ok(css.includes('.home-magazine .mag-wide-list a { font-size: 17px; line-height: 1.45; }'), 'CSS: 시사픽 하단 목록 17px');
assert.ok(css.includes('.home-magazine .mag-cat-block .cat-lead h3 { font-size: 18px; line-height: 1.4; }'), 'CSS: 시사픽 기자수첩·칼럼 대표 제목 18px');
assert.ok(css.includes('.home-magazine .mag-cat-block .cat-ul li a { font-size: 15.5px; }'), 'CSS: 시사픽 기자수첩·칼럼 목록 15.5px');
assert.ok(css.includes('.home-magazine .region-title { font-size: 17px; line-height: 1.4; }'), 'CSS: 시사픽 뉴스 4열 대표 제목 17px');
assert.ok(css.includes('.home-magazine .region-li { font-size: 15.5px; line-height: 1.45; }'), 'CSS: 시사픽 뉴스 4열 목록 15.5px');
assert.ok(css.includes('.home-feed .feed-local-lead .feed-card-title,') && css.includes('.home-feed .feed-local-list li a { font-size: 15.5px; line-height: 1.45; }'), 'CSS: 굿뉴스365 뉴스 4열 판 확대');
// ⑤ 사이드바
assert.ok(css.includes('.feed-side-col .feed-side-rank .rank-body a { font-size: 15.5px; line-height: 1.42; }'), 'CSS: 굿뉴스365 많이 본 뉴스 목록 15.5px');
assert.ok(css.includes('.side-mini-title { font-size: 15.5px; line-height: 1.42; }'), 'CSS: 굿뉴스365 기획·특집 목록 15.5px (많이 본 뉴스와 동일)');
assert.ok(css.includes('.home-magazine .mag-side .side-box-head h3 { font-size: 18px; }'), 'CSS: 시사픽 사이드바 헤더 18px');
assert.ok(css.includes('.home-magazine .mag-side .rank-body a { font-size: 15.5px; line-height: 1.42; }'), 'CSS: 시사픽 많이 본 뉴스 목록 15.5px');
assert.ok(css.includes('.home-magazine .mag-side .opinion-list .op-title { font-size: 15.5px; line-height: 1.42; }'), 'CSS: 시사픽 오피니언·칼럼 목록 15.5px');
// ⑥ 시사픽 포토 풀 와이드
assert.ok(css.includes('.home-magazine .photo-section .photo-showcase { max-width: none; margin-left: 0; margin-right: 0; }'), 'CSS: 시사픽 포토 풀 와이드(max-width none)');
assert.ok(css.includes('.home-magazine .photo-section .ps-stage { width: 100%; }'), 'CSS: 시사픽 포토 슬라이드 100%');
// ⑦ 영상 서브면 양사 풀 와이드
assert.ok(css.includes('.vt-theater-head .container.wide,\n  .vt-theater-bar .container.wide { max-width: 1440px; padding-left: 20px; padding-right: 20px; }'), 'CSS: 영상 서브면 헤더·제목 바 1,440px');
assert.ok(css.includes('.vt-theater-stage { width: calc(100% - 40px); max-width: 1400px; }'), 'CSS: 영상 서브면 스크린 1,400px');
// ⑧ video_wide + video_shorts 인접 시 한 판
assert.ok(css.includes('.home-feed .home-modules > .home-module[data-home-module="video_wide"]:has(+ .home-module[data-home-module="video_shorts"]) > .video-wide {\n  padding-bottom: 16px;\n  border-radius: 20px 20px 0 0;\n}'), 'CSS: video_wide 인접 시 아래 모서리 0');
assert.ok(css.includes('.home-feed .home-modules > .home-module[data-home-module="video_wide"] + .home-module[data-home-module="video_shorts"] > .feed-shorts {'), 'CSS: video_shorts 인접 형제 선택자');
assert.ok(css.includes('margin-top: calc(var(--home-band-gap) * -1);'), 'CSS: 인접 시 margin-top 0(간격 상쇄)');
assert.ok(css.includes('border-top: 1px solid rgba(255, 255, 255, .10);') && css.includes('border-radius: 0 0 20px 20px;'), 'CSS: 구분선 1px + 아래 모서리 20px');
assert.ok(css.includes('.home-feed .home-modules > .home-module[data-home-module="video_wide"] + .home-module[data-home-module="video_shorts"] > .feed-shorts .shorts-title { color: #fff; }'), 'CSS: 합쳐진 쇼츠 제목 흰 글씨');
// 독립 배치용 기본 스타일은 그대로 남아 있어야 한다
assert.ok(css.includes('.feed-shorts {\n  padding: 24px 26px 24px;\n  border: 1px solid var(--v15-card-line);\n  border-radius: 28px;\n  background: #fff;\n}'), 'CSS: 독립 쇼츠 카드 스타일 유지');

// 히어로 오른쪽 롤링 탭 4칸 (5칸 제거)
const homeSrc = read('src/views/home.mjs');
assert.ok(homeSrc.includes('const items = (roll || []).slice(0, 4);'), 'home: 롤링 탭 4칸');
assert.ok(!homeSrc.includes('const items = (roll || []).slice(0, 5);'), 'home: 롤링 탭 5칸 제거');

/* ============================================================
 * 2) 실제 서버 E2E — 히어로 4칸 · video_wide+video_shorts 인접 배치 · 서브면
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1505-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1505 시험 언론사' }],
}));
const nowIso = new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const HQ_KEY = 'v1505-hq-key-test';
const MODULES = [
  { id: 'hero', type: 'hero', on: true, opts: { height: 415, count: 4 } },
  { id: 'video_wide', type: 'video_wide', on: true, opts: { title: '굿뉴스TV', count: 3 } },
  { id: 'video_shorts', type: 'video_shorts', on: true, opts: { title: '쇼츠', count: 5 } },
  { id: 'top_news', type: 'top_news', on: true, opts: { count: 8 } },
];
{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1505 시험 언론사');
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
  const add = (id, title, catId, { top = 0, views = 10, image = '/uploads/v1505.webp', type = 'news', videoUrl = '', orientation = '' } = {}) => {
    seq += 1;
    ins.run(id, title, '<p>v1505 시험 기사 본문입니다.</p>', 'published', catId, ago(1000 - seq), nowIso, nowIso, image, top, views, type, videoUrl, orientation);
  };
  // 헤드라인 6건 — 오른쪽 롤링 탭이 4칸으로 줄어도 5번째 이후는 표시되지 않는다
  for (let i = 1; i <= 6; i += 1) add(100 + i, `v1505 헤드라인 ${i}`, 2, { top: 1, views: 300 - i });
  add(201, 'v1505 롱폼 하나', 10, { type: 'video', videoUrl: 'https://www.youtube.com/watch?v=BBBBBBBBB01', image: '' });
  add(202, 'v1505 롱폼 둘', 10, { type: 'video', videoUrl: 'https://www.youtube.com/watch?v=BBBBBBBBB02', image: '' });
  add(203, 'v1505 롱폼 셋', 10, { type: 'video', videoUrl: 'https://www.youtube.com/watch?v=BBBBBBBBB03', image: '' });
  add(301, 'v1505 쇼츠 하나', 10, { type: 'video', videoUrl: 'https://www.youtube.com/shorts/SSSSSSSSS11', orientation: 'shorts', image: '' });
  add(302, 'v1505 쇼츠 둘', 10, { type: 'video', videoUrl: 'https://www.youtube.com/shorts/SSSSSSSSS12', orientation: 'shorts', image: '' });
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
  let r = await getPage('/');
  assert.equal(r.status, 200, 'home 200');
  let html = r.html;
  assert.ok(html.includes('/assets/style.css?v=90'), 'home: style.css?v=88');

  // 홈 모듈 순서 — 래퍼를 닫는 태그 바로 다음에 오는 모듈이 CSS 인접 형제(+) 대상이다
  const moduleSeq = (h) => [...h.matchAll(/<div class="home-module[^"]*" data-home-module="([^"]+)"/g)].map((m) => m[1]);
  const nextOf = (h, type) => { const s = moduleSeq(h); const i = s.indexOf(type); return i >= 0 ? s[i + 1] : null; };
  if (hasModules) {
    // video_wide 바로 아래 video_shorts 가 붙어 렌더된다(인접 형제 CSS가 걸리는 배치)
    assert.equal(nextOf(html, 'video_wide'), 'video_shorts', 'feed home: video_wide 바로 다음 모듈 = video_shorts (인접 배치)');
    const blockW = html.slice(html.indexOf('data-home-module="video_wide"'), html.indexOf('data-home-module="video_shorts"'));
    assert.ok(/<\/section><\/div>\s*<div class="home-module[^"]*"\s*$/.test(blockW), 'feed home: video_wide 래퍼가 닫힌 직후 video_shorts 래퍼가 붙는다');
    assert.ok(html.includes('data-video-module="video_wide"') && html.includes('data-video-module="video_shorts"'), 'feed home: 독립 모듈 2종 렌더 유지');
    // 사이에 다른 모듈을 끼워 떨어뜨리면 인접 선택자가 걸리지 않는 배치가 된다(빼기/끼우기 유지 확인)
    const spaced = [MODULES[0], MODULES[1], MODULES[3], MODULES[2]];
    setDb('home_modules', JSON.stringify(spaced));
    r = await getPage('/');
    assert.equal(r.status, 200);
    html = r.html;
    assert.equal(nextOf(html, 'video_wide'), 'top_news', 'feed home: 모듈 사이에 다른 모듈 끼우기(순서 자유) 유지');
    assert.equal(nextOf(html, 'top_news'), 'video_shorts', 'feed home: 떨어져 배치돼도 쇼츠는 정상 렌더');
    setDb('home_modules', JSON.stringify(MODULES));
  }

  // 히어로 오른쪽 롤링 탭 — 5칸 → 4칸 (양사 공통 · magazine 홈)
  setDb('site_type', 'magazine');
  r = await getPage('/');
  assert.equal(r.status, 200, 'magazine home 200');
  html = r.html;
  const rollStart = html.indexOf('class="mag-roll"');
  assert.ok(rollStart > 0, '시사픽 매거진 히어로 롤');
  const rollHtml = html.slice(rollStart, html.indexOf('</section>', rollStart));
  const tabCount = [...rollHtml.matchAll(/class="roll-tab[ "]/g)].length;
  const slideCount = [...rollHtml.matchAll(/class="roll-slide[ "]/g)].length;
  assert.equal(tabCount, 4, `시사픽 히어로 오른쪽 롤링 탭 4칸 (실측 ${tabCount})`);
  assert.equal(slideCount, 4, `히어로 롤링 슬라이드도 4장 (실측 ${slideCount})`);
  // 최신순 6·5·4·3 이 4칸에 담기고 2·1 은 롤링에서 빠진다
  assert.ok(rollHtml.includes('v1505 헤드라인 6') && rollHtml.includes('v1505 헤드라인 3'), '4칸 — 최신 4건 노출');
  assert.ok(!rollHtml.includes('v1505 헤드라인 2') && !rollHtml.includes('v1505 헤드라인 1'), '5번째 이후 헤드라인은 롤링에서 제외');
  if (hasModules) setDb('site_type', 'feed');

  // 서브면 정상 렌더 — 영상판(1,440px 와이드 규칙은 CSS) · 기사 · 목록
  r = await getPage('/category/video');
  assert.equal(r.status, 200, '영상판 200');
  assert.ok(r.html.includes('vt-theater') || r.html.includes('vt-head-plain'), '영상판 시어터/헤더 렌더');
  assert.ok(r.html.includes('vt-theater-body'), '영상판 본문 그리드 렌더');
  r = await getPage('/article/101');
  assert.equal(r.status, 200, '기사 상세 200');
  r = await getPage('/category/field');
  assert.equal(r.status, 200, '카테고리 목록 200');
  assert.ok(!/TypeError|ReferenceError|Failed to/.test(childLog), '서버 오류 없음: ' + childLog.slice(-300));
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v15.05 양사 가독성 폰트 확대(GNB·티커·헤드라인·카드·목록·사이드바) · 시사픽 히어로 4칸 · 포토 풀 와이드 · 영상 서브면 1,440px · video_wide+shorts 인접 한 판 · style.css?v=88');
