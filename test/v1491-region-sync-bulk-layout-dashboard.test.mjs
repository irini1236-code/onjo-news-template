// v14.91: 3곳 공통 —
//  ① 지역/하위분류 → 지역 카테고리 자동 연동 (저장·일괄변경 시 secondary_category_id 동기화 · 기존 일반 2차 카테고리 보존 · 28만 건 성능 영향 0)
//  ② 기사 관리 상·하단 일괄 작업 바에 ‘지역 · 하위분류’ 드롭다운 + ‘지역 변경’ 버튼
//  ③ 기사 관리 PC 표 — 제목 열 과다 폭 축소, 출력 여부 이하 열을 왼쪽으로 당김
//  ④ 대시보드 상단 KPI 5장 클릭 링크(전체 기사 = 노출 중 통합 · 출력대기 → /admin/articles?status=draft · draft>0 강조·‘확인 필요’ 배지)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import * as store from '../src/store.mjs';
import { dashboardPage, articlesPage, storageMeter } from '../src/views/admin.mjs';
import * as adminRoutes from '../src/routes/admin.mjs';
import {
  isRegionName, regionNameMatchesCategory, isRegionCategoryName,
  findRegionCategoryId, isRegionCategory, resolveRegionSecondaryCategory,
} from '../src/regions.mjs';

const now = '2027-01-01T03:00:00.000Z';
const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/admin.css');
const adminJs = read('src/public/admin.js');
const adminViews = read('src/views/admin.mjs');

/* ---------------------------------- 1) 지역 카테고리 매칭 헬퍼 ---------------------------------- */
{
  assert.ok(isRegionName('세종') && isRegionName('세종시') && isRegionName('천안시') && isRegionName('홍성군'), '표준 지역 이름');
  assert.ok(!isRegionName('현장n이슈') && !isRegionName('천안') && !isRegionName('충남도'), '지역이 아닌 이름');
  assert.ok(regionNameMatchesCategory('세종시', '세종시'), '하위분류 정확 일치');
  assert.ok(regionNameMatchesCategory('대전', '대전시') && regionNameMatchesCategory('충남', '충남도'), '시·도 공식 명칭(대전시·충남도)');
  assert.ok(!regionNameMatchesCategory('천안시', '천안') && !regionNameMatchesCategory('충남', '충남군'), '임의 축약·추측 금지');
  assert.ok(isRegionCategoryName('세종시') && isRegionCategoryName('대전시') && isRegionCategoryName('충남도'), '지역 카테고리 이름');
  assert.ok(!isRegionCategoryName('이슈픽') && !isRegionCategoryName('정치·행정'), '일반 카테고리는 지역 카테고리 아님');
}

/* ---------------------------------- 2) DB 준비 (지역 보도자료 › 지역 카테고리) ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const mkCat = (slug, name, sort, parentId = null) => Number(db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run(slug, name, sort, parentId, now).lastInsertRowid);
const cField = mkCat('field', '현장n이슈', 1);
const cPolitics = mkCat('politics', '정치·행정', 2);
const cIssue = mkCat('issue', '이슈픽', 3);
const cLocal = mkCat('local', '지역 보도자료', 10);
const cSejong = mkCat('sejong', '세종시', 1, cLocal);
const cCheonan = mkCat('cheonan', '천안시', 2, cLocal);
const cDaejeon = mkCat('daejeon', '대전시', 3, cLocal);
const cChungnam = mkCat('chungnam', '충남도', 4, cLocal);
const categories = listCategories(db);

// 헬퍼 단위 — 하위분류 우선, 없으면 시·도(대전→대전시 · 충남→충남도)
assert.equal(findRegionCategoryId(categories, '세종', '세종시'), cSejong, '세종 / 세종시 → 세종시 카테고리');
assert.equal(findRegionCategoryId(categories, '충남', '천안시'), cCheonan, '충남 / 천안시 → 천안시 카테고리');
assert.equal(findRegionCategoryId(categories, '대전', '유성구'), cDaejeon, '하위분류에 맞는 카테고리가 없으면 대전 → 대전시');
assert.equal(findRegionCategoryId(categories, '충남', ''), cChungnam, '충남 → 충남도');
assert.equal(findRegionCategoryId(categories, '서울', '강남구'), null, '대응하는 지역 카테고리가 없으면 null');
assert.equal(findRegionCategoryId(categories, '', ''), null, '지역 없음 → null');
assert.ok(isRegionCategory(categories, cSejong) && isRegionCategory(categories, cDaejeon), '지역 카테고리 id 판별');
assert.ok(!isRegionCategory(categories, cIssue) && !isRegionCategory(categories, cField), '일반 카테고리는 지역 카테고리 아님');

// 저장 시 secondary_category_id 결정 규칙
assert.equal(resolveRegionSecondaryCategory(categories, { regionPrimary: '세종', regionSecondary: '세종시', currentSecondaryId: null }), cSejong, '비어 있으면 지역 카테고리로 채움');
assert.equal(resolveRegionSecondaryCategory(categories, { regionPrimary: '세종', regionSecondary: '세종시', currentSecondaryId: cIssue }), cIssue, '지역과 무관한 기존 2차 카테고리(이슈픽) 보존');
assert.equal(resolveRegionSecondaryCategory(categories, { regionPrimary: '세종', regionSecondary: '세종시', currentSecondaryId: cCheonan }), cSejong, '지역 카테고리였던 값은 새 지역으로 이동');
assert.equal(resolveRegionSecondaryCategory(categories, { regionPrimary: '서울', regionSecondary: '강남구', currentSecondaryId: cCheonan, prevRegionPrimary: '충남', prevRegionSecondary: '천안시' }), null, '이전 지역으로 동기화됐던 값은 지역 변경 시 해제');
assert.equal(resolveRegionSecondaryCategory(categories, { regionPrimary: '', regionSecondary: '', currentSecondaryId: cSejong, prevRegionPrimary: '세종', prevRegionSecondary: '세종시' }), null, '지역을 비우면 동기화 값 해제');
assert.equal(resolveRegionSecondaryCategory(categories, { regionPrimary: '', regionSecondary: '', currentSecondaryId: cSejong, prevRegionPrimary: '', prevRegionSecondary: '' }), cSejong, '지역 값 변화가 없으면 기존 값 유지(비파괴)');
assert.equal(resolveRegionSecondaryCategory(categories, { regionPrimary: '', regionSecondary: '', currentSecondaryId: cIssue, prevRegionPrimary: '', prevRegionSecondary: '' }), cIssue, '일반 2차 카테고리 보존');

/* ---------------------------------- 3) 저장 · 일괄변경 라우트 (HTTP) ---------------------------------- */
const tenant = { slug: 't1', dataDir: '/tmp', uploadsDir: '/tmp' };
const adminUser = { id: 1, username: 'admin', display_name: '관리자', displayName: '관리자', role: 'admin', token: 'csrf-token-v1491-1234567890' };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const origin = req.headers.host ? `http://${req.headers.host}` : '';
  req.headers.origin = req.headers['x-test-origin'] || origin;
  const ctx = { req, res, db, settings: getAllSettings(db), categories: listCategories(db), tenant, now, query: u.searchParams, user: adminUser, method: req.method };
  try {
    if (u.pathname === '/admin/articles/save' && req.method === 'POST') return await adminRoutes.articleSave(ctx);
    if (u.pathname === '/admin/articles/bulk' && req.method === 'POST') return await adminRoutes.articlesBulk(ctx);
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
try {
  const postForm = (path, fields) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(), redirect: 'manual',
  });
  const locText = (l) => decodeURIComponent(String(l || '').replace(/\+/g, ' '));
  const row = (id) => db.prepare('SELECT * FROM articles WHERE id = ?').get(id);

  // ① 새 기사 저장 — 현장n이슈 + 지역 세종/세종시 → secondary_category_id = 세종시
  let r = await postForm('/admin/articles/save', { _csrf: adminUser.token, title: '지역 자동연동 기사', body: '본문입니다.', status: 'published', category_primary: String(cField), category_secondary: '', region_primary: '세종', region_secondary: '세종시' });
  assert.equal(r.status, 302, 'save redirect');
  const art1 = db.prepare("SELECT * FROM articles WHERE title='지역 자동연동 기사'").get();
  assert.equal(art1.category_id, cField, '1차 카테고리(현장n이슈) 유지');
  assert.equal(art1.region_primary, '세종'); assert.equal(art1.region_secondary, '세종시');
  assert.equal(art1.secondary_category_id, cSejong, '저장 시 secondary_category_id 에 세종시 자동 동기화');

  // 독자 카테고리 목록 — /category/sejong 이 secondary_category_id 인덱스로 이 기사를 바로 보여 준다
  const listed = store.listVisibleArticles(db, now, { categoryIds: [cSejong], limit: 10 });
  assert.ok(listed.some((a) => Number(a.id) === Number(art1.id)), '세종시 카테고리 목록에 노출');
  assert.equal(store.countVisible(db, now, { categoryIds: [cSejong] }), 1, '세종시 카테고리 카운트 1');
  assert.equal(store.listVisibleArticles(db, now, { categoryIds: [cField], limit: 10 }).filter((a) => Number(a.id) === Number(art1.id)).length, 1, '현장n이슈 목록에도 그대로 유지');
  assert.ok(db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='index' AND name='idx_articles_secondary_category'").get(), '기존 secondary_category_id 인덱스 사용(추가 스캔 없음)');

  // ② 일반 2차 카테고리(이슈픽)가 들어 있는 기사 — 지역을 저장해도 덮어쓰지 않는다
  const ins = db.prepare(`INSERT INTO articles (title, body, status, category_id, secondary_category_id, region_primary, region_secondary, created_at, updated_at, published_at, source) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const artIssue = Number(ins.run('이슈픽 기사', '본문', 'published', cField, cIssue, '충남', '천안시', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(artIssue), title: '이슈픽 기사', body: '본문', status: 'published', category_primary: String(cField), region_primary: '충남', region_secondary: '천안시' });
  assert.equal(r.status, 302);
  assert.equal(row(artIssue).secondary_category_id, cIssue, '기존 일반 2차 카테고리(이슈픽) 보존');

  // ③ 지역 카테고리였던 값은 지역을 바꾸면 따라 이동 — 충남/천안시(천안시) → 세종/세종시(세종시)
  const artMove = Number(ins.run('지역 이동 기사', '본문', 'published', cField, cCheonan, '충남', '천안시', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(artMove), title: '지역 이동 기사', body: '본문', status: 'published', category_primary: String(cField), region_primary: '세종', region_secondary: '세종시' });
  assert.equal(r.status, 302);
  assert.equal(row(artMove).secondary_category_id, cSejong, '지역 변경 → 세종시 카테고리로 이동');
  // 지역을 비우면 동기화 값 해제
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(artMove), title: '지역 이동 기사', body: '본문', status: 'published', category_primary: String(cField), region_primary: '', region_secondary: '' });
  assert.equal(r.status, 302);
  assert.equal(row(artMove).region_primary, '', '지역 비움'); assert.equal(row(artMove).secondary_category_id, null, '지역 비우면 동기화 값 해제');

  // ④ 일괄 지역 변경 — 비어 있음·지역 카테고리는 교체, 일반 2차 카테고리는 보존
  const bulkA = Number(ins.run('일괄A', '본문', 'published', cPolitics, null, '', '', now, now, now, 'admin').lastInsertRowid);
  const bulkB = Number(ins.run('일괄B', '본문', 'published', cPolitics, cCheonan, '충남', '천안시', now, now, now, 'admin').lastInsertRowid);
  const bulkC = Number(ins.run('일괄C', '본문', 'published', cPolitics, cIssue, '', '', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/bulk', { _csrf: adminUser.token, ids: [bulkA, bulkB, bulkC].join(','), action: 'region', region_primary: '세종', region_secondary: '세종시' });
  assert.equal(r.status, 302);
  const loc = locText(r.headers.get('location') || '');
  assert.ok(loc.includes('세종 › 세종시') && loc.includes('세종시'), '일괄 지역 변경 안내: ' + loc);
  for (const id of [bulkA, bulkB, bulkC]) { assert.equal(row(id).region_primary, '세종'); assert.equal(row(id).region_secondary, '세종시'); }
  assert.equal(row(bulkA).secondary_category_id, cSejong, '비어 있던 기사 → 세종시');
  assert.equal(row(bulkB).secondary_category_id, cSejong, '지역 카테고리였던 기사 → 세종시');
  assert.equal(row(bulkC).secondary_category_id, cIssue, '일반 2차 카테고리(이슈픽) 보존');
  // 지역 미선택 → 오류 안내, 변경 없음
  r = await postForm('/admin/articles/bulk', { _csrf: adminUser.token, ids: String(bulkA), action: 'region', region_primary: '', region_secondary: '' });
  assert.ok((r.headers.get('location') || '').includes('err=1') && locText(r.headers.get('location')).includes('지역'), '지역 미선택 오류');
  assert.equal(row(bulkA).region_primary, '세종', '오류 시 지역 유지');
  // 맞는 지역 카테고리가 없는 지역(서울) — 지역 값만 바뀌고 secondary_category_id 인덱스 결과 유지(성능·비파괴)
  r = await postForm('/admin/articles/bulk', { _csrf: adminUser.token, ids: String(bulkA), action: 'region', region_primary: '서울', region_secondary: '강남구' });
  assert.equal(r.status, 302);
  assert.equal(row(bulkA).region_primary, '서울'); assert.equal(row(bulkA).secondary_category_id, cSejong, '대응 카테고리 없는 지역 변경은 기존 값 유지');

  /* ---------------------------------- 4) 일괄 바 마크업 · JS · CSS ---------------------------------- */
  const q = new URLSearchParams();
  const pageHtml = articlesPage({
    settings: { site_name: '테스트뉴스', plan: '30GB' }, user: adminUser, csrf: adminUser.token,
    rows: [{ id: 348041, title: '세종시 교부세', reporter: '송경화 기자', source: 'admin', article_type: 'news', status: 'published', created_at: now, updated_at: now, published_at: now, views: 1, category_name: '현장n이슈', image: '' }],
    total: 1, page: 1, totalPages: 1, status: '', q: '', categories, query: q, counts: { total: 1, published: 1, draft: 0, embargo: 0 },
  });
  assert.equal((pageHtml.match(/name="region_primary"/g) || []).length, 2, '상·하단 일괄 바에 지역 드롭다운');
  assert.equal((pageHtml.match(/name="region_secondary"/g) || []).length, 2, '상·하단 일괄 바에 하위분류 드롭다운');
  assert.equal((pageHtml.match(/name="action" value="region"/g) || []).length, 2, '상·하단 지역 변경 버튼');
  assert.ok(pageHtml.includes('class="bulk-group bulk-region"') && pageHtml.includes('지역 변경'), '지역 변경 묶음');
  assert.ok(pageHtml.includes('<option value="세종">세종</option>') && pageHtml.includes('<option value="세종시" data-parent="세종">세종시</option>'), '17개 시·도 → 시·군·구 연동 옵션');
  assert.ok(adminJs.includes('bulk-region-primary') && adminJs.includes('bulk-region-secondary') && adminJs.includes('syncRegion'), 'admin.js 지역 연동 스크립트');

  // ③ 표 폭 축소 CSS — 제목 칸 clamp + 표 폭 고정(출력 여부 이하 왼쪽으로 당김)
  assert.ok(css.includes('@media (min-width: 1361px) {\n  .articles-table { width: calc(clamp(420px, 30vw, 480px) + 600px); max-width: 100%; }\n  .articles-table th.th-article { width: clamp(420px, 30vw, 480px); }\n}'), '데스크톱 표 폭 축소 규칙');
  assert.ok(css.includes('@media (min-width: 1240px) and (max-width: 1360px) {\n  .articles-table { width: calc(clamp(380px, 30vw, 420px) + 580px); max-width: 100%; }\n  .articles-table th.th-article { width: clamp(380px, 30vw, 420px); }\n}'), '좁은 데스크톱 표 폭 축소 규칙');
  assert.ok(adminViews.includes('/assets/admin.css?v=40') && adminViews.includes('/assets/admin.js?v=27'), '캐시 버스터 admin.css v34 · admin.js v23');
  // 카테고리 관리 ‘상위 메뉴’ select 글씨 잘림 수정 — .cat-in(36px) × .adm-field select(padding 10px) 겹침 해소
  assert.ok(css.includes('.adm-field select.cat-in { height: auto; min-height: 42px; padding: 9px 12px; line-height: 1.4; font-size: 14px; }'), '카테고리 상위 메뉴 select 높이·패딩 수정');

  /* ---------------------------------- 5) 대시보드 KPI 카드 링크 · 출력대기 강조 ---------------------------------- */
  const stats = { total: 10, visible: 6, published: 5, embargoReleased: 1, draft: 3, embargo: 1, bannersOn: 2, banners: 4, reportsNew: 0 };
  const dash = dashboardPage({ settings: { site_name: '테스트뉴스', plan: '30GB' }, user: adminUser, csrf: adminUser.token, stats, storage: null, recent: [], query: q, aiQuota: { month: '2027-01', limit: 300, used: 0, remaining: 300, source: 'local' } });
  assert.ok(!dash.includes('<div class="stat-card'), 'KPI 카드는 <div> 가 아니라 링크');
  const linkOf = (label) => {
    const m = new RegExp('<a class="stat-card[^"]*" href="([^"]+)"><span class="stat-label">' + label + '</span>').exec(dash);
    return m ? m[1] : null;
  };
  assert.equal(linkOf('전체 기사'), '/admin/articles', '전체 기사 링크');
  assert.equal(linkOf('출력대기'), '/admin/articles?status=draft', '출력대기 → 출력대기 기사 목록');
  assert.equal(linkOf('엠바고 예약'), '/admin/articles?status=embargo', '엠바고 예약 링크');
  assert.equal(linkOf('활성 배너'), '/admin/banners', '활성 배너 링크');
  assert.equal(linkOf('새 제보'), '/admin/reports', '새 제보 링크');
  assert.equal((dash.match(/<a class="stat-card/g) || []).length, 5, 'KPI 카드 5장(전체 기사·출력대기·엠바고 예약·활성 배너·새 제보)');
  assert.ok(!dash.includes('<span class="stat-label">노출 중</span>'), '별도 ‘노출 중’ 카드 제거(전체 기사로 통합)');
  assert.ok(dash.includes('<a class="stat-card is-brand" href="/admin/articles"><span class="stat-label">전체 기사</span><strong class="stat-num">10</strong><span class="stat-sub">출력됨 5 · 엠바고 해제 1</span>'), '전체 기사 = 파란 강조 + 부제 출력됨·엠바고 해제');
  assert.ok(dash.includes('<a class="stat-card is-draft" href="/admin/articles?status=draft">'), '출력대기 > 0 → 강조 카드');
  assert.ok(dash.includes('<span class="stat-badge">확인 필요</span>'), '출력대기 > 0 → 확인 필요 배지');
  // 출력대기 0건이면 강조·배지 없이 링크만
  const dash0 = dashboardPage({ settings: { site_name: '테스트뉴스', plan: '30GB' }, user: adminUser, csrf: adminUser.token, stats: { ...stats, draft: 0 }, storage: null, recent: [], query: q, aiQuota: { month: '2027-01', limit: 300, used: 0, remaining: 300, source: 'local' } });
  assert.ok(dash0.includes('<a class="stat-card " href="/admin/articles?status=draft">') && !dash0.includes('is-draft') && !dash0.includes('stat-badge'), '출력대기 0건 → 강조·배지 없음');
  // CSS — hover 피드백 · 출력대기 강조 · 배지
  assert.ok(css.includes('a.stat-card:hover { transform: translateY(-2px); box-shadow: 0 8px 20px rgba(15, 23, 42, .10); border-color: var(--brand-mid); }'), 'KPI 카드 hover 피드백');
  assert.ok(css.includes('.stat-card.is-draft { background: #fff7ed; border-color: #fdba74; }') && css.includes('.stat-card.is-draft .stat-num { color: #c2410c; }'), '출력대기 강조 색');
  assert.ok(css.includes('.stat-card .stat-badge { position: absolute;'), '확인 필요 배지 CSS');
  // 기자 대시보드 — 배너·제보 카드 없음, 기사 관련 링크는 그대로
  const reporter = { id: 7, role: 'reporter', username: 'rep', displayName: '기자', token: 'csrf-rep', permissions: '{}' };
  const dashRep = dashboardPage({ settings: { site_name: '테스트뉴스', plan: '30GB' }, user: reporter, csrf: reporter.token, stats, storage: null, recent: [], query: q, aiQuota: { month: '2027-01', limit: 300, used: 0, remaining: 300, source: 'local' } });
  assert.ok(dashRep.includes('href="/admin/articles?status=draft"') && !dashRep.includes('href="/admin/banners"') && !dashRep.includes('href="/admin/reports"'), '기자 대시보드 링크');
  assert.equal((dashRep.match(/<a class="stat-card/g) || []).length, 3, '기자 대시보드 KPI 카드 3장');

  /* ---------------------------------- 6) 대시보드 저장 용량 슬림 막대(v14.91) ---------------------------------- */
  const gbBytes = (g) => Math.round(g * 1024 ** 3);
  const meter50 = storageMeter({ plan: '50GB' }, { totalBytes: gbBytes(19.8), note: 'DB 파일 크기 기준' });
  assert.ok(meter50.includes('19.8GB') && meter50.includes('/ 50GB') && meter50.includes('(40%)'), '예: 19.8GB / 50GB (40%)');
  assert.ok(meter50.includes('class="storage-meter"') && meter50.includes('role="progressbar"') && !meter50.includes('is-high'), '일반 사용률(80% 미만)');
  assert.ok(meter50.includes('height') === false && css.includes('.storage-meter-bar { height: 7px;'), '슬림 막대 높이 7px(CSS)');
  const meterHigh = storageMeter({ plan: '50GB' }, { totalBytes: gbBytes(42), note: '설정값 기준' });
  assert.ok(meterHigh.includes('class="storage-meter is-high"') && meterHigh.includes('용량 주의') && meterHigh.includes('(84%)'), '80% 이상 → 강조 + 용량 주의');
  assert.ok(css.includes('.storage-meter.is-high .storage-meter-bar i { background: linear-gradient(90deg, #f59e0b 0%, #ef4444 100%); }'), '80% 이상 막대 색 강조');
  assert.equal(storageMeter({ plan: '50GB' }, null), '', '사용량 정보 없으면 미표시');

  // 대시보드 카드에 막대가 들어가고 — 사용량은 가볍게(DB statSync + 설정값) 구한다
  const dashUsage = { totalBytes: gbBytes(19.8), dbBytes: gbBytes(2.4), source: 'db-file', note: 'DB 파일 크기 기준 · 업로드(사진) 용량은 별도 집계하지 않음' };
  const dashMeter = dashboardPage({ settings: { site_name: '테스트뉴스', plan: '50GB' }, user: adminUser, csrf: adminUser.token, stats, storage: null, storageUsage: dashUsage, recent: [], query: q, aiQuota: { month: '2027-01', limit: 300, used: 0, remaining: 300, source: 'local' } });
  assert.ok(dashMeter.includes('저장 용량 · 요금 플랜') && dashMeter.includes('class="storage-meter"') && dashMeter.includes('19.8GB') && dashMeter.includes('(40%)'), '대시보드 저장 용량 카드에 슬림 막대');
  assert.ok(dashMeter.includes('DB 파일 크기 기준 · 업로드(사진) 용량은 별도 집계하지 않음'), '추정·미집계 사실을 숨기지 않음');

  // lightStorageUsage — DB 파일 크기(statSync) 실측 + 설정값 storage_used_gb 우선
  const tmpDb = path.join(os.tmpdir(), `v1491-db-${process.pid}.sqlite`);
  fs.writeFileSync(tmpDb, Buffer.alloc(4096));
  try {
    const fromDb = adminRoutes.lightStorageUsage({ tenant: { dbPath: tmpDb }, settings: {} });
    assert.equal(fromDb.totalBytes, 4096, 'DB 파일 크기 statSync 실측');
    assert.equal(fromDb.source, 'db-file');
    assert.ok(fromDb.note.includes('DB 파일 크기 기준') && fromDb.note.includes('업로드(사진) 용량은 별도 집계하지 않음'), '미집계 항목 밝힘');
    const fromSetting = adminRoutes.lightStorageUsage({ tenant: { dbPath: tmpDb }, settings: { storage_used_gb: '19.8' } });
    assert.equal(fromSetting.totalBytes, gbBytes(19.8), '설정값 storage_used_gb 우선');
    assert.equal(fromSetting.source, 'setting');
    assert.ok(fromSetting.note.includes('19.8GB'), '설정값 기준 안내');
  } finally { try { fs.unlinkSync(tmpDb); } catch { /* ignore */ } }
  const routesSrc = read('src/routes/admin.mjs');
  assert.ok(routesSrc.includes('export function lightStorageUsage(ctx)') && routesSrc.includes("fs.statSync(dbPath + suffix).size"), '대시보드는 가벼운 statSync 사용(전수 스캔 없음)');
  assert.ok(routesSrc.includes('const storageUsage = lightStorageUsage(') && routesSrc.includes('storageUsage, recent, query: ctx.query, aiQuota'), '대시보드 라우트가 가벼운 storageUsage 전달(전수 스캔 없음)');

  console.log('PASS v1491: 지역 카테고리 자동연동(저장·일괄변경·비파괴) · 일괄 바 지역/하위분류 · 표 제목 폭 축소 · 대시보드 KPI 링크·출력대기 강조');
} finally {
  server.close();
}
