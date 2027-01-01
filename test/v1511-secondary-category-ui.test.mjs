// v15.11: 3곳 공통 — 기사 작성·수정 화면 '추가 섹션 (선택)' 드롭다운(secondary_category_id) 1칸 추가
//   ① 편집 화면: 1차·2차 카테고리 줄에 '추가 섹션 (선택)' select(name=secondary_category_id) — 없음 + 상위/하위 전체 목록 · 현재 값 선택 표시
//   ② 저장: 폼이 보낸 값을 검증·저장(빈 값이면 null) · 사용자가 직접 고른 값은 지역 자동연동이 덮어쓰지 않는다
//   ③ 빈 값이거나 필드를 안 보내는 예전 클라이언트에서만 지역 자동연동(resolveRegionSecondaryCategory)이 보조로 동작
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import * as store from '../src/store.mjs';
import { editorPage } from '../src/views/admin.mjs';
import * as adminRoutes from '../src/routes/admin.mjs';

const now = '2027-01-01T03:00:00.000Z';
const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const adminViews = read('src/views/admin.mjs');

/* ---------------------------------- 1) 편집 화면 마크업 ---------------------------------- */
assert.ok(adminViews.includes('name="secondary_category_id"'), '편집 화면에 secondary_category_id 드롭다운');
assert.ok(adminViews.includes('추가 섹션 (선택)'), '라벨: 추가 섹션 (선택)');
assert.ok(adminViews.includes('없음 (추가 노출 안 함)'), '옵션: 없음 (추가 노출 안 함)');

/* ---------------------------------- 2) DB 준비 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const mkCat = (slug, name, sort, parentId = null) => Number(db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run(slug, name, sort, parentId, now).lastInsertRowid);
const cField = mkCat('field', '현장n이슈', 1);
const cOpinion = mkCat('opinion', '오피니언', 2);
const cColumn = mkCat('column', '칼럼', 1, cOpinion);
const cNote = mkCat('reporter-note', '기자수첩', 2, cOpinion);
const cNews = mkCat('news', '뉴스', 3);
const cPolitics = mkCat('politics', '정치·행정', 1, cNews);
const cLocal = mkCat('local', '지역 보도자료', 10);
const cSejong = mkCat('sejong', '세종시', 1, cLocal);
const cCheonan = mkCat('cheonan', '천안시', 2, cLocal);
const categories = listCategories(db);
const settings = getAllSettings(db);

const adminUser = { id: 1, username: 'admin', display_name: '관리자', displayName: '관리자', role: 'admin', token: 'csrf-token-v1511-1234567890' };
const q = new URLSearchParams();
const edNew = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: null, categories, isNew: true, query: q, reporterOptions: [] });
{
  assert.ok(edNew.includes('id="catExtra"') && edNew.includes('aria-label="추가 섹션 (선택)"'), '추가 섹션 select 1칸');
  assert.ok(edNew.includes('<option value="" selected>없음 (추가 노출 안 함)</option>'), '새 기사 기본값 = 없음');
  assert.ok(edNew.includes(`<option value="${cField}" >현장n이슈</option>`), '상위 카테고리 옵션');
  assert.ok(edNew.includes(`<optgroup label="오피니언"><option value="${cOpinion}" >오피니언 (1차 전체)</option><option value="${cColumn}" >칼럼</option><option value="${cNote}" >기자수첩</option></optgroup>`), '하위 카테고리 optgroup');
  assert.ok(edNew.includes(`<option value="${cSejong}" >세종시</option>`), '지역 카테고리도 전체 목록에 포함');
  assert.equal((edNew.match(/name="secondary_category_id"/g) || []).length, 1, '드롭다운은 1칸만');
  // 1차·2차 카테고리 줄 바로 아래(하위분류 다음)에 온다
  assert.ok(edNew.indexOf('id="catExtra"') > edNew.indexOf('id="regionSecondary"') && edNew.indexOf('id="catExtra"') < edNew.indexOf('id="reporterPick"'), '분류 줄 안, 하위분류 뒤 위치');
}
{
  // 기존 기사: 저장된 추가 섹션 값이 선택 표시된다
  const article = { id: 5, title: '칼럼 기사', subtitle: '', body: '본문', category_id: cField, secondary_category_id: cColumn, reporter: '송경화 기자', reporter_email: '', status: 'published', region_primary: '', region_secondary: '', published_at: now, created_at: now, updated_at: now, image: '', image_caption: '', image_credit: '', image_align: '', image_width: 0, is_top: 0, is_top_news: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, body_align: 'justify', article_type: 'news', video_url: '', video_orientation: '', views: 0 };
  const ed = editorPage({ settings, user: adminUser, csrf: adminUser.token, article, categories, isNew: false, query: q, reporterOptions: [] });
  assert.ok(ed.includes(`<option value="${cColumn}" selected>칼럼</option>`), '저장된 추가 섹션(칼럼)이 선택 표시');
  assert.ok(!ed.includes('<option value="" selected>없음 (추가 노출 안 함)</option>'), '값이 있으면 없음 옵션은 선택되지 않음');
  // 지역 자동연동으로 들어간 지역 카테고리도 현재 값 그대로 선택 표시
  const edRegion = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: { ...article, secondary_category_id: cSejong, region_primary: '세종', region_secondary: '세종시' }, categories, isNew: false, query: q, reporterOptions: [] });
  assert.ok(edRegion.includes(`<option value="${cSejong}" selected>세종시</option>`), '지역 자동연동 값(세종시)이 그대로 선택 표시');
}

/* ---------------------------------- 3) 저장 라우트 (HTTP) ---------------------------------- */
const tenant = { slug: 't1', dataDir: '/tmp', uploadsDir: '/tmp' };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const origin = req.headers.host ? `http://${req.headers.host}` : '';
  req.headers.origin = req.headers['x-test-origin'] || origin;
  const ctx = { req, res, db, settings: getAllSettings(db), categories: listCategories(db), tenant, now, query: u.searchParams, user: adminUser, method: req.method };
  try {
    if (u.pathname === '/admin/articles/save' && req.method === 'POST') return await adminRoutes.articleSave(ctx);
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
  const ins = db.prepare(`INSERT INTO articles (title, body, status, category_id, secondary_category_id, region_primary, region_secondary, created_at, updated_at, published_at, source) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);

  // ① 새 기사 — 1차=현장n이슈 + 추가 섹션=칼럼 → category_id=현장n이슈, secondary_category_id=칼럼 (양쪽 목록에 동시 노출)
  let r = await postForm('/admin/articles/save', { _csrf: adminUser.token, title: '추가 섹션 신규 기사', body: '본문입니다.', status: 'published', category_primary: String(cField), category_secondary: '', secondary_category_id: String(cColumn), region_primary: '', region_secondary: '' });
  assert.equal(r.status, 302, 'save redirect');
  const art1 = db.prepare("SELECT * FROM articles WHERE title='추가 섹션 신규 기사'").get();
  assert.equal(art1.category_id, cField, '1차 카테고리 = 현장n이슈');
  assert.equal(art1.secondary_category_id, cColumn, '추가 섹션 = 칼럼 저장');
  assert.ok(store.listVisibleArticles(db, now, { categoryIds: [cField], limit: 10 }).some((a) => Number(a.id) === Number(art1.id)), '현장n이슈 목록에 노출');
  assert.ok(store.listVisibleArticles(db, now, { categoryIds: [cColumn], limit: 10 }).some((a) => Number(a.id) === Number(art1.id)), '칼럼 목록에도 함께 노출');

  // ② 사용자가 직접 고른 추가 섹션(칼럼)은 지역(세종/세종시)을 함께 저장해도 지역 자동연동이 덮어쓰지 않는다
  const art2 = Number(ins.run('직접 고른 추가 섹션', '본문', 'published', cField, cColumn, '', '', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(art2), title: '직접 고른 추가 섹션', body: '본문', status: 'published', category_primary: String(cField), secondary_category_id: String(cColumn), region_primary: '세종', region_secondary: '세종시' });
  assert.equal(r.status, 302);
  assert.equal(row(art2).region_primary, '세종'); assert.equal(row(art2).region_secondary, '세종시');
  assert.equal(row(art2).secondary_category_id, cColumn, '사용자가 고른 추가 섹션(칼럼)이 지역 연동(세종시)에 덮어쓰이지 않음');

  // ③ '없음' 선택(빈 값) — 지역이 없으면 null 로 비운다
  const art3 = Number(ins.run('추가 섹션 해제', '본문', 'published', cField, cColumn, '', '', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(art3), title: '추가 섹션 해제', body: '본문', status: 'published', category_primary: String(cField), secondary_category_id: '', region_primary: '', region_secondary: '' });
  assert.equal(r.status, 302);
  assert.equal(row(art3).secondary_category_id, null, '없음 선택 → null');

  // ④ '없음' 선택이라도 지역과 맞는 지역 카테고리가 있으면 지역 자동연동이 보조로 다시 채운다
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(art3), title: '추가 섹션 해제', body: '본문', status: 'published', category_primary: String(cField), secondary_category_id: '', region_primary: '세종', region_secondary: '세종시' });
  assert.equal(r.status, 302);
  assert.equal(row(art3).secondary_category_id, cSejong, '빈 값 + 지역(세종/세종시) → 지역 카테고리로 보조 연동');

  // ⑤ 필드를 안 보내는 예전 클라이언트 — 기존 값 보존 + 기존 지역 연동 그대로
  const art4 = Number(ins.run('예전 클라이언트', '본문', 'published', cField, cColumn, '', '', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(art4), title: '예전 클라이언트', body: '본문', status: 'published', category_primary: String(cField) });
  assert.equal(r.status, 302);
  assert.equal(row(art4).secondary_category_id, cColumn, '필드 미전송 → 기존 값 보존');
  const art5 = Number(ins.run('예전 클라이언트 신규', '본문', 'published', cPolitics, null, '', '', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(art5), title: '예전 클라이언트 신규', body: '본문', status: 'published', category_primary: String(cPolitics), region_primary: '세종', region_secondary: '세종시' });
  assert.equal(r.status, 302);
  assert.equal(row(art5).secondary_category_id, cSejong, '필드 미전송 + 지역 → 기존처럼 지역 자동연동');

  // ⑥ 지역만 바꾼 경우 — 화면에 떠 있던 이전 지역 자동연동 값(천안시) 그대로 저장돼도 새 지역(세종시)으로 따라 이동
  const art6 = Number(ins.run('지역 이동', '본문', 'published', cField, cCheonan, '충남', '천안시', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(art6), title: '지역 이동', body: '본문', status: 'published', category_primary: String(cField), secondary_category_id: String(cCheonan), region_primary: '세종', region_secondary: '세종시' });
  assert.equal(r.status, 302);
  assert.equal(row(art6).secondary_category_id, cSejong, '이전 지역 자동연동 값 그대로 + 지역 변경 → 새 지역 카테고리로 이동');

  // ⑦ 없는 카테고리 id → 오류 안내 · 변경 없음
  const art7 = Number(ins.run('잘못된 추가 섹션', '본문', 'published', cField, cColumn, '', '', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(art7), title: '잘못된 추가 섹션', body: '본문', status: 'published', category_primary: String(cField), secondary_category_id: '999999' });
  assert.equal(r.status, 302);
  assert.ok((r.headers.get('location') || '').includes('err=1') && locText(r.headers.get('location')).includes('추가 섹션'), '없는 카테고리 id 오류');
  assert.equal(row(art7).secondary_category_id, cColumn, '오류 시 기존 값 유지');

  // ⑧ 상위 카테고리(오피니언)도 추가 섹션으로 고를 수 있다
  const art8 = Number(ins.run('상위 카테고리 추가', '본문', 'published', cField, null, '', '', now, now, now, 'admin').lastInsertRowid);
  r = await postForm('/admin/articles/save', { _csrf: adminUser.token, id: String(art8), title: '상위 카테고리 추가', body: '본문', status: 'published', category_primary: String(cField), secondary_category_id: String(cOpinion) });
  assert.equal(r.status, 302);
  assert.equal(row(art8).secondary_category_id, cOpinion, '상위 카테고리도 추가 섹션으로 저장');
} finally {
  await new Promise((r) => server.close(r));
}

console.log('v1511-secondary-category-ui: OK');
