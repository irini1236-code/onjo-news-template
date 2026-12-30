// v14.61: 3곳 공통 — 기사 편집창 ‘지역 / 하위분류’ 표준 지역 분류(대한민국 17개 시·도 → 시·군·구).
//   · 지역 드롭다운에는 일반 카테고리(뉴스·오피니언 등)가 절대 섞이지 않는다.
//   · 하위분류는 선택한 시·도의 시·군·구만 동적으로 채워진다.
//   · 저장은 articles.region_primary / region_secondary 전용 컬럼(자동 마이그레이션) — 기존 카테고리·secondary_category_id 비파괴.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings } from '../src/db.mjs';
import * as store from '../src/store.mjs';
import { editorPage } from '../src/views/admin.mjs';
import * as adminRoutes from '../src/routes/admin.mjs';
import { REGIONS, REGION_NAMES, findRegion, regionChildren, validateRegion } from '../src/regions.mjs';

const now = '2026-12-31T03:00:00.000Z';
const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

/* ---------------------------------- 1) 지역 상수 — 17개 시·도 + 시·군·구 ---------------------------------- */
{
  const expected = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
  assert.equal(REGIONS.length, 17, '17개 시·도');
  assert.deepEqual(REGION_NAMES, expected, '17개 시·도 이름·순서');
  for (const r of REGIONS) {
    assert.ok(Array.isArray(r.children) && r.children.length >= 1, r.name + ' 하위 시·군·구');
    assert.equal(new Set(r.children).size, r.children.length, r.name + ' 중복 없음');
  }
  assert.deepEqual(regionChildren('충남'), ['천안시', '공주시', '보령시', '아산시', '서산시', '논산시', '계룡시', '당진시', '금산군', '부여군', '서천군', '청양군', '홍성군', '예산군', '태안군'], '충남 15개 시·군');
  assert.equal(regionChildren('충남').length, 15);
  assert.deepEqual(regionChildren('대전'), ['동구', '중구', '서구', '유성구', '대덕구'], '대전 5개 구');
  assert.equal(regionChildren('서울').length, 25, '서울 25개 구');
  assert.equal(regionChildren('부산').length, 16, '부산 16개 구·군');
  assert.equal(regionChildren('경기').length, 31, '경기 31개 시·군');
  assert.equal(regionChildren('강원').length, 18, '강원 18개 시·군');
  assert.equal(regionChildren('충북').length, 11, '충북 11개 시·군');
  assert.equal(regionChildren('전북').length, 14, '전북 14개 시·군');
  assert.equal(regionChildren('전남').length, 22, '전남 22개 시·군');
  assert.equal(regionChildren('경북').length, 22, '경북 22개 시·군');
  assert.equal(regionChildren('경남').length, 18, '경남 18개 시·군');
  assert.equal(regionChildren('제주').length, 2, '제주 2개 시');
  assert.deepEqual(regionChildren('세종'), ['세종시'], '세종 단일');
  assert.ok(regionChildren('대구').includes('군위군'), '군위군은 대구 소속');
  assert.ok(!regionChildren('경북').includes('군위군'), '경북에 군위군 없음');
  assert.equal(findRegion('없는지역'), null);
  assert.deepEqual(validateRegion('충남', '천안시'), { ok: true, regionPrimary: '충남', regionSecondary: '천안시' });
  assert.deepEqual(validateRegion('충남', ''), { ok: true, regionPrimary: '충남', regionSecondary: '' });
  assert.deepEqual(validateRegion('', ''), { ok: true, regionPrimary: '', regionSecondary: '' });
  assert.equal(validateRegion('충남', '종로구').ok, false, '다른 시·도 하위분류 거부');
  assert.equal(validateRegion('', '천안시').ok, false, '지역 없이 하위분류 거부');
  assert.equal(validateRegion('뉴스', '').ok, false, '일반 카테고리는 지역이 아님');
  assert.equal(validateRegion('1', '').ok, false, '카테고리 id 는 지역이 아님');
}

/* ---------------------------------- 2) DB 마이그레이션 — 기존 기사는 빈 문자열 유지 ---------------------------------- */
{
  const legacy = new DatabaseSync(':memory:');
  legacy.exec(`CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT, title TEXT NOT NULL, subtitle TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', category_id INTEGER, reporter TEXT NOT NULL DEFAULT '', reporter_email TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'published', published_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'admin');
    CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);`);
  legacy.prepare("INSERT INTO articles (title, body, created_at, updated_at) VALUES ('옛 기사','옛 본문',?,?)").run(now, now);
  initSchema(legacy);
  const cols = new Set(legacy.prepare('PRAGMA table_info(articles)').all().map((c) => c.name));
  assert.ok(cols.has('region_primary') && cols.has('region_secondary'), '기존 DB에 지역 컬럼 자동 추가');
  const row = legacy.prepare("SELECT region_primary, region_secondary FROM articles WHERE title='옛 기사'").get();
  assert.equal(row.region_primary, ''); assert.equal(row.region_secondary, '');
  legacy.close();
}

/* ---------------------------------- 3) 편집 화면 — 지역 17개 시·도 · 일반 카테고리 미혼입 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const mkCat = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)');
const cNews = Number(mkCat.run('news', '뉴스', 1, null, now).lastInsertRowid);
const cIssue = Number(mkCat.run('issue', '이슈픽', 2, null, now).lastInsertRowid);
const cPlan = Number(mkCat.run('plan', '기획·특집', 3, null, now).lastInsertRowid);
const cOpinion = Number(mkCat.run('opinion', '오피니언', 4, null, now).lastInsertRowid);
const cLocal = Number(mkCat.run('local', '지역 보도자료', 5, null, now).lastInsertRowid);
const cCheonan = Number(mkCat.run('cheonan', '천안', 1, cLocal, now).lastInsertRowid);
const cHongseong = Number(mkCat.run('hongseong', '홍성군', 2, cLocal, now).lastInsertRowid);
const cats = [
  { id: cNews, slug: 'news', name: '뉴스', sort: 1, parent_id: null },
  { id: cIssue, slug: 'issue', name: '이슈픽', sort: 2, parent_id: null },
  { id: cPlan, slug: 'plan', name: '기획·특집', sort: 3, parent_id: null },
  { id: cOpinion, slug: 'opinion', name: '오피니언', sort: 4, parent_id: null },
  { id: cLocal, slug: 'local', name: '지역 보도자료', sort: 5, parent_id: null },
  { id: cCheonan, slug: 'cheonan', name: '천안', sort: 1, parent_id: cLocal },
  { id: cHongseong, slug: 'hongseong', name: '홍성군', sort: 2, parent_id: cLocal },
];
const settings = getAllSettings(db);
const adminUser = { id: 1, username: 'admin', display_name: '관리자', role: 'hq', token: 'csrf-token-region-1234567890' };
const q = new URLSearchParams();
const selectHtml = (html, id) => {
  const start = html.indexOf('id="' + id + '"');
  assert.ok(start > 0, id + ' present');
  return html.slice(start, html.indexOf('</select>', start));
};
const optionValues = (sel) => [...sel.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);

// 새 기사 — 지역 드롭다운은 17개 시·도 + 미분류, 하위분류는 비활성(전체 시·도 선택 전)
{
  const html = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: null, categories: cats, isNew: true, query: q });
  const reg = selectHtml(html, 'regionPrimary');
  const vals = optionValues(reg);
  assert.deepEqual(vals, ['', ...REGION_NAMES], '지역 드롭다운 = 미분류 + 17개 시·도');
  for (const bad of ['뉴스', '이슈픽', '기획·특집', '오피니언', '지역 보도자료', '천안', '홍성군']) {
    assert.ok(!reg.includes('>' + bad + '<'), '지역 드롭다운에 일반 카테고리 ' + bad + ' 미포함');
  }
  assert.ok(html.includes('id="regionTreeData"'), '지역 연동 데이터 존재');
  assert.ok(html.includes('id="regionSecondary"'));
  assert.ok(selectHtml(html, 'regionSecondary').includes('disabled'), '지역 미선택 시 하위분류 비활성');
  const tree = JSON.parse(html.slice(html.indexOf('id="regionTreeData"')).match(/>([^<]+)<\/script>/)[1]);
  assert.equal(tree.length, 17);
  assert.equal(tree.find((r) => r.id === '충남').children.length, 15);
  // 1·2차 카테고리는 그대로 일반 카테고리 트리
  const cat1 = selectHtml(html, 'catPrimary');
  assert.ok(cat1.includes('>뉴스<') && cat1.includes('>오피니언<') && !cat1.includes('>충남<'));
}

// 저장된 기사 재조회 — 선택한 시·도·하위분류가 그대로 선택되고 하위분류 목록도 그 시·도 것
{
  const html = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: { id: 9, title: 't', body: 'b', status: 'draft', category_id: cNews, secondary_category_id: cIssue, region_primary: '충남', region_secondary: '홍성군' }, categories: cats, isNew: false, query: q });
  const reg = selectHtml(html, 'regionPrimary');
  assert.ok(reg.includes('value="충남" selected'), '충남 선택 유지');
  assert.equal((reg.match(/selected/g) || []).length, 1, '시·도 하나만 선택');
  const sec = selectHtml(html, 'regionSecondary');
  assert.ok(sec.includes('value="홍성군" selected'), '홍성군 선택 유지');
  assert.ok(sec.includes('value="천안시"') && sec.includes('value="계룡시"'), '충남 시·군 목록');
  assert.ok(!sec.includes('value="유성구"'), '다른 시·도 하위분류 미포함');
  assert.ok(!sec.includes('disabled'), '하위분류 활성');
}

// 기존 secondary_category_id 가 일반 카테고리(이슈픽)여도 지역 드롭다운에 잘못 선택되지 않는다
{
  const html = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: { id: 10, title: 't', body: 'b', status: 'draft', category_id: cNews, secondary_category_id: cIssue }, categories: cats, isNew: false, query: q });
  const reg = selectHtml(html, 'regionPrimary');
  assert.ok(reg.includes('value="" selected') || /<option value=""[^>]*selected/.test(reg), '지역은 미분류로 표시');
  assert.ok(!reg.includes('>이슈픽<') && !reg.includes('>뉴스<'), '일반 카테고리가 지역으로 표시되지 않음');
  assert.ok(selectHtml(html, 'regionSecondary').includes('disabled'));
}

// 클라이언트 연동 스크립트 — 지역 전용 데이터로 하위분류를 동적으로 채운다
{
  const js = read('src/public/admin.js');
  assert.ok(js.includes("readTree('regionTreeData')"), '지역 전용 트리 사용');
  assert.ok(js.includes("readTree('catTreeData')"), '카테고리 트리 유지');
  assert.ok(js.includes('없음 (지역만 적용)'), '하위 없음 선택지');
  const css = read('src/public/admin.css');
  assert.ok(css.includes('.ed-category-row'), '4칸 분류 행 유지');
}

/* ---------------------------------- 4) 저장 · 재조회 왕복 (관리자 라우트) ---------------------------------- */
const tenant = { slug: 't1', dataDir: '/tmp', uploadsDir: '/tmp' };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const ctx = { req, res, db, settings: getAllSettings(db), categories: cats, tenant, now, query: u.searchParams, user: adminUser, method: req.method };
  try {
    if (u.pathname === '/admin/articles/save' && req.method === 'POST') return await adminRoutes.articleSave(ctx);
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
try {
  const postForm = (fields) => fetch(base + '/admin/articles/save', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(), redirect: 'manual',
  });
  // 새 기사 저장 — 충남 / 천안시
  let r = await postForm({ _csrf: adminUser.token, title: '지역 왕복 검증', body: '본문입니다.', status: 'draft', category_primary: String(cNews), category_secondary: '', region_primary: '충남', region_secondary: '천안시' });
  assert.equal(r.status, 302);
  const saved = db.prepare("SELECT * FROM articles WHERE title='지역 왕복 검증'").get();
  assert.equal(saved.region_primary, '충남'); assert.equal(saved.region_secondary, '천안시');
  assert.equal(saved.category_id, cNews, '1차 카테고리 그대로');
  assert.equal(saved.secondary_category_id, null, 'secondary_category_id 미사용');
  // 저장 후 다시 편집 화면 열기 — 선택 유지
  const reopened = editorPage({ settings: getAllSettings(db), user: adminUser, csrf: adminUser.token, article: store.getArticle(db, saved.id), categories: cats, isNew: false, query: q });
  assert.ok(selectHtml(reopened, 'regionPrimary').includes('value="충남" selected'));
  assert.ok(selectHtml(reopened, 'regionSecondary').includes('value="천안시" selected'));
  // 수정 — 대전 / 유성구
  r = await postForm({ _csrf: adminUser.token, id: String(saved.id), title: '지역 왕복 검증', body: '본문입니다.', status: 'draft', category_primary: String(cNews), category_secondary: '', region_primary: '대전', region_secondary: '유성구' });
  assert.equal(r.status, 302);
  let row = store.getArticle(db, saved.id);
  assert.equal(row.region_primary, '대전'); assert.equal(row.region_secondary, '유성구');
  // 세종 — 하위 '세종시' 선택 저장
  await postForm({ _csrf: adminUser.token, id: String(saved.id), title: '지역 왕복 검증', body: '본문입니다.', status: 'draft', category_primary: String(cNews), region_primary: '세종', region_secondary: '세종시' });
  row = store.getArticle(db, saved.id);
  assert.equal(row.region_primary, '세종'); assert.equal(row.region_secondary, '세종시');
  // 세종 — 하위 없음(지역만)도 저장 가능
  await postForm({ _csrf: adminUser.token, id: String(saved.id), title: '지역 왕복 검증', body: '본문입니다.', status: 'draft', category_primary: String(cNews), region_primary: '세종', region_secondary: '' });
  row = store.getArticle(db, saved.id);
  assert.equal(row.region_primary, '세종'); assert.equal(row.region_secondary, '');
  // 잘못된 시·도/하위분류는 저장 거부(기존 값 유지)
  await postForm({ _csrf: adminUser.token, id: String(saved.id), title: '지역 왕복 검증', body: '본문입니다.', status: 'draft', category_primary: String(cNews), region_primary: '뉴스', region_secondary: '' });
  assert.equal(store.getArticle(db, saved.id).region_primary, '세종', '일반 카테고리명은 지역으로 저장 불가');
  await postForm({ _csrf: adminUser.token, id: String(saved.id), title: '지역 왕복 검증', body: '본문입니다.', status: 'draft', category_primary: String(cNews), region_primary: '충남', region_secondary: '유성구' });
  row = store.getArticle(db, saved.id);
  assert.equal(row.region_primary, '세종'); assert.equal(row.region_secondary, '', '다른 시·도의 하위분류 거부');
  // 기존 secondary_category_id 값은 지역 저장으로 덮어쓰지 않는다
  db.prepare('UPDATE articles SET secondary_category_id = ? WHERE id = ?').run(cIssue, saved.id);
  await postForm({ _csrf: adminUser.token, id: String(saved.id), title: '지역 왕복 검증', body: '본문입니다.', status: 'draft', category_primary: String(cNews), region_primary: '충남', region_secondary: '홍성군' });
  row = store.getArticle(db, saved.id);
  assert.equal(row.region_primary, '충남'); assert.equal(row.region_secondary, '홍성군');
  assert.equal(row.secondary_category_id, cIssue, '기존 2차 카테고리 값 보존');
  // 배포 직전 옛 편집 화면(카테고리 id 를 지역으로 전송)은 조용히 무시하고 저장된 지역 값을 보존한다
  await postForm({ _csrf: adminUser.token, id: String(saved.id), title: '지역 왕복 검증', body: '본문입니다.', status: 'draft', category_primary: String(cNews), region_primary: '1', region_secondary: '2' });
  row = store.getArticle(db, saved.id);
  assert.equal(row.region_primary, '충남'); assert.equal(row.region_secondary, '홍성군', '옛 화면의 카테고리 id 는 지역으로 저장되지 않는다');
  // 지역 없는 기존 기사가 secondary_category_id 를 갖고 있어도 지역 드롭다운은 미분류로 열리고, 저장해도 지역 값은 비어 있다
  db.prepare("INSERT INTO articles (title, body, status, category_id, secondary_category_id, created_at, updated_at, source) VALUES ('기존 일반 기사','본문','draft',?,?,?,?,'admin')").run(cNews, cCheonan, now, now);
  const oldArt = db.prepare("SELECT * FROM articles WHERE title='기존 일반 기사'").get();
  assert.equal(oldArt.region_primary, '');
  const html = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: store.getArticle(db, oldArt.id), categories: cats, isNew: false, query: q });
  assert.ok(selectHtml(html, 'regionPrimary').includes('value="" selected'), '지역 미분류로 표시');
  await postForm({ _csrf: adminUser.token, id: String(oldArt.id), title: '기존 일반 기사', body: '본문', status: 'draft', category_primary: String(cNews), region_primary: '', region_secondary: '' });
  assert.equal(store.getArticle(db, oldArt.id).secondary_category_id, cCheonan, '지역 미선택 저장도 기존 secondary_category_id 보존');
  // 홈·목록 조회가 지역 컬럼 추가 후에도 그대로 동작한다
  const list = store.adminArticleList(db, { limit: 20 });
  assert.ok(list.total >= 2 && list.rows.some((a) => a.title === '지역 왕복 검증'));
  console.log('PASS: region classification (17 시·도 · 충남 15 · 대전 5 · 일반 카테고리 미혼입 · 저장/재조회 왕복)');
} finally {
  server.close();
}
