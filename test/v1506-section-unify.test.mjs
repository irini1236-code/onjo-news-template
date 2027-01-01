// v15.06: 시사픽 전 섹션 글씨 크기 '기획·특집' 기준 통일 + 굿뉴스365 섹션 리듬 통일 + 통합 다크 영상판 초슬림 7열 쇼츠
//   ① 시사픽 기자수첩·칼럼 / 뉴스 4열 / 지역 보도자료 / 최신 뉴스 → 기획·특집(.mag-wide-section) 실측 기준과 동일
//   ② 굿뉴스365 섹션 제목(h2) · 4열 뉴스 판(열 제목·대표 제목·불릿) 같은 리듬 (40px 헤드라인·4열 칼각·다크 영상판 유지)
//   ③ 통합 다크 영상판(롱폼+쇼츠 인접): '| 쇼츠' 헤더줄 숨김 + 쇼츠 7열 초슬림 카드(4:5 · 12.5px 제목)
//   ④ 제목의 #shorts 태그도 쇼츠로 감지(videoShapeOf · VIDEO_SHORTS_SQL)
//   ⑤ style.css?v=86
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, setSetting } from '../src/db.mjs';
import { videoShapeOf, videoIsWide } from '../src/views/layout.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const hasModules = fs.existsSync(new URL('../src/home-modules.mjs', import.meta.url));

/* ============================================================
 * 1) 소스 · CSS 가드
 * ============================================================ */
const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=86'), 'layout: style.css?v=86');
assert.ok(!layoutSrc.includes('/assets/style.css?v=79'), 'layout: v79 제거');
const css = read('src/public/style.css');
assert.ok(css.includes('v15.06 — 시사픽 전 섹션 글씨 크기 \'기획·특집\' 기준 통일'), 'CSS: v15.06 블록');
// ① 시사픽 — 기획·특집 기준
assert.ok(css.includes('.home-magazine .mag-cat-block .mag-head h2 { font-size: clamp(23px, 2vw, 30px); font-weight: 700; line-height: 1.2; letter-spacing: -0.03em; }'), 'CSS: 시사픽 기자수첩·칼럼 헤더 = 기획·특집(clamp 23~30/700/1.2)');
assert.ok(css.includes('.home-magazine .mag-cat-block .mag-more { font-size: 14px; font-weight: 500; }'), 'CSS: 시사픽 기자수첩·칼럼 더보기 14px/500');
assert.ok(css.includes('.home-magazine .mag-cat-block .cat-lead h3 { font-size: 18px; line-height: 1.42; }'), 'CSS: 시사픽 기자수첩·칼럼 대표 제목 모바일 18px/1.42');
assert.ok(css.includes('.home-magazine .mag-cat-block .cat-lead h3 { font-size: 20px; line-height: 1.38; }'), 'CSS: 시사픽 기자수첩·칼럼 대표 제목 데스크톱 20px/1.38');
assert.ok(css.includes('.home-magazine .mag-cat-block .cat-lead p { font-size: 14.5px; line-height: 1.55; color: #475569; }'), 'CSS: 시사픽 기자수첩·칼럼 요약 14.5px #475569');
assert.ok(css.includes('.home-magazine .mag-cat-block .cat-ul li a { font-size: 17px; line-height: 1.45; }'), 'CSS: 시사픽 기자수첩·칼럼 목록 17px/1.45');
assert.ok(css.includes('.home-magazine .region-section .sec-head h2 { font-size: clamp(23px, 2vw, 30px); font-weight: 700; line-height: 1.2; letter-spacing: -0.03em; }'), 'CSS: 시사픽 뉴스·지역 보도자료 헤더 = 기획·특집');
assert.ok(css.includes('.home-magazine .region-section .sec-more { font-size: 14px; font-weight: 500; }'), 'CSS: 시사픽 뉴스·지역 보도자료 더보기 14px/500');
assert.ok(css.includes('.home-magazine .region-section .region-head h3 { font-size: 20px; line-height: 1.38; }'), 'CSS: 시사픽 4열 열 제목 20px/1.38');
assert.ok(css.includes('.home-magazine .region-section .region-title { font-size: 20px; line-height: 1.38; }'), 'CSS: 시사픽 4열 대표 제목 20px/1.38');
assert.ok(css.includes('.home-magazine .region-section .region-li { font-size: 17px; line-height: 1.45; }'), 'CSS: 시사픽 4열 하단 목록 17px/1.45');
assert.ok(css.includes('.home-magazine .region-section .region-more { font-size: 14px; font-weight: 500; }'), 'CSS: 시사픽 4열 더보기 14px/500');
assert.ok(css.includes('.home-magazine .latest-section .card-title { font-size: 20px; line-height: 1.38; }'), 'CSS: 시사픽 최신 뉴스 카드 제목 20px/1.38');
// ② 굿뉴스365 — 같은 리듬
assert.ok(css.includes('.home-feed .feed-topnews .feed-head h2,\n.home-feed .feed-cat .feed-head h2,\n.home-feed .feed-local > .feed-head h2,\n.home-feed .feed-photo .feed-head h2,\n.home-feed .feed-media.video-section .feed-head h2,\n.home-feed .video-theater .feed-head h2,\n.home-feed .feed-shorts .feed-head h2 { font-size: clamp(23px, 2vw, 30px); font-weight: 800; line-height: 1.2; letter-spacing: -0.03em; }'), 'CSS: 굿뉴스365 6개 섹션 대제목 하나의 크기(clamp 23~30/800/1.2)');
assert.ok(css.includes('.home-feed .feed-head .feed-more { font-size: 14px; font-weight: 500; }'), 'CSS: 굿뉴스365 더보기 14px/500');
assert.ok(css.includes('.home-feed .feed-local-head h3 { font-size: 20px; line-height: 1.38; }'), 'CSS: 굿뉴스365 4열 열 제목 20px/1.38');
assert.ok(css.includes('.home-feed .feed-local-lead .feed-card-title { min-height: 2.76em; font-size: 20px; line-height: 1.38; }'), 'CSS: 굿뉴스365 4열 대표 제목 20px/1.38 + 2줄 고정');
assert.ok(css.includes('.home-feed .feed-local-list li a { font-size: 17px; line-height: 1.45; }'), 'CSS: 굿뉴스365 4열 불릿 17px/1.45');
// ③ 통합 다크 영상판 — 헤더 숨김 + 7열 초슬림
assert.ok(css.includes('> .feed-shorts .feed-head { display: none; }'), 'CSS: 통합 영상판 쇼츠 헤더줄 숨김');
assert.ok(css.includes('> .feed-shorts .shorts-row { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; }'), 'CSS: 통합 영상판 쇼츠 5열 (v15.08 확장)');
assert.ok(css.includes('> .feed-shorts .shorts-thumb { aspect-ratio: 4 / 5; border-radius: 14px; }'), 'CSS: 통합 영상판 쇼츠 썸네일 4:5');
assert.ok(css.includes('> .feed-shorts .shorts-title { font-size: 13.5px; line-height: 1.35; }'), 'CSS: 통합 영상판 쇼츠 제목 13.5px/1.35 (v15.08)');
assert.ok(css.includes('> .feed-shorts .shorts-tag { display: none; }'), 'CSS: 통합 영상판 쇼츠 배지 숨김');
// 독립 쇼츠 모듈 기본 스타일은 그대로 남아 있다
assert.ok(css.includes('.feed-shorts .shorts-row { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px; }'), 'CSS: 독립 쇼츠 5열 기본 유지');

// ④ #shorts 제목 감지
assert.equal(videoShapeOf({ title: '강태욱 대회 제패 #shorts', video_url: 'https://www.youtube.com/embed/CP9su-PqCvk', video_orientation: '' }), 'shorts', '제목 #shorts → 쇼츠');
assert.equal(videoShapeOf({ title: '가로 영상', video_url: 'https://www.youtube.com/watch?v=x', video_orientation: '' }), 'wide', '일반 유튜브 = 롱폼');
assert.equal(videoShapeOf({ title: '강제 가로 #shorts', video_url: 'https://www.youtube.com/embed/x', video_orientation: 'wide' }), 'wide', '명시 wide 우선');
assert.equal(videoIsWide({ title: '태그 #shorts', video_url: 'https://www.youtube.com/embed/x', video_orientation: '' }), false, 'videoIsWide: 제목 #shorts → 세로');

/* ============================================================
 * 2) 실제 서버 E2E — 제목 #shorts 분류 · 롱폼/쇼츠 칸 분리
 * ============================================================ */
const freePort = await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1506-'));
const dataDir = path.join(tmp, 'data');
const tenantDir = path.join(dataDir, 'tenants', 'fixture');
fs.mkdirSync(tenantDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
  version: 1, default: 'fixture',
  tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1506 시험 언론사' }],
}));
const nowIso = new Date().toISOString();
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const HQ_KEY = 'v1506-hq-key-test';
const MODULES = [
  { id: 'hero', type: 'hero', on: true, opts: { height: 415, count: 4 } },
  { id: 'video_wide', type: 'video_wide', on: true, opts: { title: '굿뉴스TV', count: 3 } },
  { id: 'video_shorts', type: 'video_shorts', on: true, opts: { title: '쇼츠', count: 5 } },
  { id: 'top_news', type: 'top_news', on: true, opts: { count: 8 } },
];
{
  const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
  initSchema(sdb);
  setSetting(sdb, 'site_name', 'v1506 시험 언론사');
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
    ins.run(id, title, '<p>v1506 시험 기사 본문입니다.</p>', 'published', catId, ago(1000 - seq), nowIso, nowIso, '', top, views, type, videoUrl, orientation);
  };
  for (let i = 1; i <= 6; i += 1) add(100 + i, `v1506 헤드라인 ${i}`, 2, { top: 1, views: 300 - i });
  // 진짜 16:9 롱폼 3건
  add(201, 'v1506 롱폼 하나', 10, { type: 'video', videoUrl: 'https://www.youtube.com/watch?v=WWWWWWWWW01' });
  add(202, 'v1506 롱폼 둘', 10, { type: 'video', videoUrl: 'https://www.youtube.com/embed/WWWWWWWWW02' });
  add(203, 'v1506 롱폼 셋', 10, { type: 'video', videoUrl: 'https://www.youtube.com/watch?v=WWWWWWWWW03' });
  // 제목에 #shorts 태그가 있는 세로 영상 (video_url 은 embed → 제목 태그로 감지돼야 함)
  add(301, 'v1506 세로 대회 제패 #shorts', 10, { type: 'video', videoUrl: 'https://www.youtube.com/embed/SSSSSSSSS99' });
  // 명시적 쇼츠 1건
  add(302, 'v1506 쇼츠 명시', 10, { type: 'video', videoUrl: 'https://www.youtube.com/shorts/SSSSSSSSS12', orientation: 'shorts' });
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
  assert.ok(r.html.includes('/assets/style.css?v=86'), 'home: style.css?v=86');
  if (hasModules) {
    const wideHtml = r.html.slice(r.html.indexOf('data-video-module="video_wide"'), r.html.indexOf('data-video-module="video_shorts"'));
    const shortsHtml = r.html.slice(r.html.indexOf('data-video-module="video_shorts"'), r.html.indexOf('data-home-module="top_news"'));
    assert.ok(wideHtml.includes('v1506 롱폼 하나') && wideHtml.includes('v1506 롱폼 둘') && wideHtml.includes('v1506 롱폼 셋'), '롱폼 칸: 16:9 영상 3건');
    assert.ok(!wideHtml.includes('v1506 세로 대회 제패'), '롱폼 칸: 제목 #shorts 세로 영상은 빠짐');
    assert.ok(!wideHtml.includes('v1506 쇼츠 명시'), '롱폼 칸: 명시 쇼츠 빠짐');
    assert.ok(shortsHtml.includes('v1506 세로 대회 제패') && shortsHtml.includes('v1506 쇼츠 명시'), '쇼츠 칸: #shorts 세로 + 명시 쇼츠 2건');
    assert.ok(!shortsHtml.includes('v1506 롱폼'), '쇼츠 칸: 롱폼 없음');
    // 인접 배치 — 통합 다크 영상판 CSS 대상
    const nextOf = (h, type) => { const s = [...h.matchAll(/<div class="home-module[^"]*" data-home-module="([^"]+)"/g)].map((m) => m[1]); const i = s.indexOf(type); return i >= 0 ? s[i + 1] : null; };
    assert.equal(nextOf(r.html, 'video_wide'), 'video_shorts', 'video_wide 바로 아래 video_shorts 인접 배치');
  }
  // 매거진 홈도 정상 렌더
  setDb('site_type', 'magazine');
  r = await getPage('/');
  assert.equal(r.status, 200, 'magazine home 200');
  assert.ok(r.html.includes('home-magazine') || r.html.includes('mag-roll') || r.html.includes('mag-shell'), '매거진 홈 렌더');
  assert.ok(!/TypeError|ReferenceError|Failed to/.test(childLog), '서버 오류 없음: ' + childLog.slice(-300));
} finally {
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((res) => { if (child.exitCode != null) return res(); child.once('exit', res); setTimeout(res, 2000); });
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('PASS: v15.06 시사픽 전 섹션 기획·특집 기준 통일 · 굿뉴스365 섹션 리듬 · 통합 영상판 7열 초슬림 쇼츠 · #shorts 제목 감지 · style.css?v=86');
