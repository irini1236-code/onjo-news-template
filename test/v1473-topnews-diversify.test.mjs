// v14.73: ① 홈 탑뉴스 지역 분산·주요뉴스 우선 엔진 — topNewsRegionKey · diversifyTopNews · pickFeedEditorial
//            (천안 6건 연속 → 지역별 1건 분산 / 자리가 남으면 2건 / 후보 부족 시 빈 칸 없이 최신순 폴백 /
//             편집국이 직접 체크한 ‘탑뉴스’ 지정 기사는 맨 앞 + 지역 제한 예외) · /articles 목록은 순수 최신순 그대로
//          ② 헤드라인 자동 폴백(reader)·시사픽 magazine ‘최신 뉴스’ 도 같은 분산 엔진
//          ③ 시사픽 사이드바 칼럼(오피니언) 섹션 — 큰 사진 2×2 반복 대신 맨 위 1건 작은 둥근 프로필(60px) + 아래 3건 제목만
//          ④ 서브면 좌·우 하단 균형 — .listing-side sticky + 목록 페이지당 기사 수(list_page_size, 기본 12)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings } from '../src/db.mjs';
import { topNewsRegionKey, diversifyTopNews, pickFeedEditorial, TOP_NEWS_MAX_PER_REGION } from '../src/views/home.mjs';
import { renderCategoryPage } from '../src/views/pages.mjs';
import { listVisibleArticles } from '../src/store.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const layout = read('src/views/layout.mjs');
const reader = read('src/routes/reader.mjs');
const pages = read('src/views/pages.mjs');
const home = read('src/views/home.mjs');
const adminView = read('src/views/admin.mjs');
const adminRoute = read('src/routes/admin.mjs');

/* ---------------------------------- 0) 캐시 버스터 ---------------------------------- */
assert.ok(layout.includes('/assets/style.css?v=67'), 'style.css?v=67');
assert.ok(!layout.includes('/assets/style.css?v=66'), 'old style v66 removed');

/* ---------------------------------- 1) 지역 키 (topNewsRegionKey) ---------------------------------- */
assert.equal(topNewsRegionKey(null), '');
assert.equal(topNewsRegionKey({ category_slug: 'cheonan', parent_category_slug: 'local' }), 'cheonan', '지역 보도자료(local) 하위 카테고리 = 그 지역');
assert.equal(topNewsRegionKey({ category_slug: 'cheonan', parent_category_name: '지역 보도자료' }), 'cheonan', '부모 이름으로도 지역 판별');
assert.equal(topNewsRegionKey({ region_secondary: '천안시', category_slug: 'politics' }), '천안시', 'region_secondary 가 있으면 그 이름이 우선');
assert.equal(topNewsRegionKey({ region_primary: '충청남도' }), '충청남도', 'region_secondary 가 없으면 region_primary');
assert.equal(topNewsRegionKey({ category_slug: 'politics', parent_category_slug: null }), '', '둘 다 없으면 미지정 버킷 ""');
assert.equal(TOP_NEWS_MAX_PER_REGION, 1, '탑뉴스 지역별 1차 상한 = 1건');

/* ---------------------------------- 2) diversifyTopNews — 천안 6건 연속 → 지역별 1건 분산 ---------------------------------- */
const art = (id, slug, extra = {}) => ({
  id, title: `기사 ${id}`, image: `/img/${id}.webp`, article_type: 'news',
  category_slug: slug, parent_category_slug: slug && !['politics', 'society'].includes(slug) ? 'local' : null,
  ...extra,
});
const cheonan6 = [201, 202, 203, 204, 205, 206].map((id) => art(id, 'cheonan'));
const otherRegions = [
  art(216, 'nonsan'), art(215, 'chungnam'), art(214, 'sejong'),
  art(213, 'asan'), art(212, 'seosan'), art(211, 'boryeong'), art(210, 'hongseong'),
];
const sequential = [...cheonan6, ...otherRegions]; // 최신순: 천안 6건이 먼저 연속으로 몰린 상태
const picked1 = diversifyTopNews(sequential, 8, { maxPerRegion: 1 });
assert.equal(picked1.length, 8, '8건을 채운다');
assert.equal(new Set(picked1.map((a) => a.id)).size, 8, '중복 없음');
assert.equal(picked1.filter((a) => a.category_slug === 'cheonan').length, 1, '천안은 1건만 먼저 들어간다');
assert.equal(picked1[0].id, 201, '가장 최신인 천안 1건은 맨 앞');
assert.deepEqual(picked1.slice(1).map((a) => a.category_slug), ['nonsan', 'chungnam', 'sejong', 'asan', 'seosan', 'boryeong', 'hongseong'], '나머지 자리는 지역이 겹치지 않게 최신순으로');

// maxPerRegion = 2 면 천안 2건까지
const picked2 = diversifyTopNews(sequential, 8, { maxPerRegion: 2 });
assert.equal(picked2.filter((a) => a.category_slug === 'cheonan').length, 2, 'maxPerRegion=2 → 천안 2건');
assert.equal(picked2.length, 8);

// 자리가 남으면 2차(같은 지역 1건 더)로 채운다 — 후보가 두 지역뿐일 때
const twoRegions = [...[201, 202, 203, 204].map((id) => art(id, 'cheonan')), ...[301, 302].map((id) => art(id, 'asan'))];
const pickedTwo = diversifyTopNews(twoRegions, 6, { maxPerRegion: 1 });
assert.equal(pickedTwo.length, 6, '빈 칸 없음');
assert.equal(pickedTwo.filter((a) => a.category_slug === 'cheonan').length, 4, '1차 1건 + 2차 1건 뒤 최신순 폴백으로 나머지');
assert.equal(pickedTwo.filter((a) => a.category_slug === 'asan').length, 2);

// 후보 자체가 한 지역뿐일 때 → 빈 칸 없이 최신순 폴백
const onlyCheonan = [201, 202, 203, 204, 205, 206, 207, 208, 209, 210].map((id) => art(id, 'cheonan'));
const pickedOnly = diversifyTopNews(onlyCheonan, 8, { maxPerRegion: 1 });
assert.equal(pickedOnly.length, 8, '후보가 한 지역뿐이어도 8칸을 빈 칸 없이 채운다');
assert.deepEqual(pickedOnly.map((a) => a.id), [201, 202, 203, 204, 205, 206, 207, 208], '폴백은 최신순 그대로');

// 후보가 limit 보다 적으면 있는 만큼만
assert.equal(diversifyTopNews(cheonan6.slice(0, 3), 8).length, 3);
assert.deepEqual(diversifyTopNews([], 8), []);
assert.deepEqual(diversifyTopNews(sequential, 0), []);

/* ---------------------------------- 3) 편집국 ‘탑뉴스’ 지정 우선 + 지역 제한 예외 (pickFeedEditorial) ---------------------------------- */
const at = (m) => new Date(Date.UTC(2026, 11, 31, 0, 0, 0) + m * 60000).toISOString();
const withTime = (a, m) => ({ ...a, published_at: at(m), created_at: at(m), updated_at: at(m) });

const heroDesignated = [1004, 1003, 1002, 1001].map((id) => withTime(art(id, 'politics'), id - 960)); // 44..41
const feedCheonan = [201, 202, 203, 204, 205, 206].map((id, i) => withTime(art(id, 'cheonan'), 31 + i)); // 31..36
const feedDesignated = [302, 301].map((id) => withTime(art(id, 'cheonan', { is_top_news: 1 }), id - 277)); // 25, 24
const feedOthers = [
  withTime(art(216, 'nonsan'), 16), withTime(art(215, 'chungnam'), 15), withTime(art(214, 'sejong'), 14),
  withTime(art(213, 'asan'), 13), withTime(art(212, 'seosan'), 12), withTime(art(211, 'boryeong'), 11),
  withTime(art(221, 'politics'), 5), withTime(art(222, 'society'), 4),
];
const feedAll = [...heroDesignated, ...feedCheonan, ...feedDesignated, ...feedOthers];
const editorial = pickFeedEditorial({
  top: heroDesignated[0],
  rest: feedAll.filter((a) => a.id !== heroDesignated[0].id),
  hero: heroDesignated,
  all: feedAll,
  topNewsDesignated: feedDesignated,
});

assert.equal(editorial.topNews.length, 8, '탑뉴스 8칸이 빈 칸 없이 찬다');
assert.deepEqual(editorial.topNews.slice(0, 2).map((a) => a.id), [302, 301], '편집국이 직접 체크한 탑뉴스는 맨 앞(지정 순서 그대로)');
const autoFill = editorial.topNews.slice(2);
assert.equal(autoFill.filter((a) => a.category_slug === 'cheonan').length, 1, '자동 채움에서는 천안이 1건만(지정 기사는 제한 예외)');
assert.equal(editorial.topNews.filter((a) => a.category_slug === 'cheonan').length, 3, '지정 2건 + 자동 1건');
assert.equal(new Set(editorial.topNews.map((a) => a.id)).size, 8, '탑뉴스 중복 없음');
assert.equal(new Set(autoFill.map((a) => topNewsRegionKey(a) || '')).size, autoFill.length, '자동 채움 6건은 서로 다른 지역 버킷(미지정 포함)');

// 편집국 지정 기사가 없으면 자동 채움만으로 8칸 — 이때도 지역이 겹치지 않게
const editorialAuto = pickFeedEditorial({
  top: heroDesignated[0],
  rest: feedAll.filter((a) => a.id !== heroDesignated[0].id),
  hero: heroDesignated,
  all: feedAll,
  topNewsDesignated: [],
});
assert.equal(editorialAuto.topNews.length, 8);
assert.equal(editorialAuto.topNews.filter((a) => a.category_slug === 'cheonan').length, 1, '지정이 없어도 천안은 1건');
assert.equal(new Set(editorialAuto.topNews.map((a) => a.id)).size, 8);

/* ---------------------------------- 4) /articles·/category 목록은 순수 최신순 그대로 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const t0 = '2026-01-01T00:00:00.000Z';
const addCat = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)');
const localId = Number(addCat.run('local', '지역 보도자료', 1, null, t0).lastInsertRowid);
const cheonanId = Number(addCat.run('cheonan', '천안시', 1, localId, t0).lastInsertRowid);
const politicsId = Number(addCat.run('politics', '정치·행정', 2, null, t0).lastInsertRowid);
const insArticle = db.prepare(`INSERT INTO articles (title, body, status, article_type, category_id, published_at, created_at, updated_at, views, source) VALUES (?,?, 'published','news',?,?,?,?,0,'admin')`);
const ids = [];
for (let i = 0; i < 6; i += 1) {
  ids.push(Number(insArticle.run(`천안 기사 ${i}`, '<p>본문</p>', cheonanId, `2026-12-31T02:0${i}:00.000Z`, `2026-12-31T02:0${i}:00.000Z`, `2026-12-31T02:0${i}:00.000Z`).lastInsertRowid));
}
for (let i = 0; i < 3; i += 1) {
  ids.push(Number(insArticle.run(`정치 기사 ${i}`, '<p>본문</p>', politicsId, `2026-12-30T0${i}:00:00.000Z`, `2026-12-30T0${i}:00:00.000Z`, `2026-12-30T0${i}:00:00.000Z`).lastInsertRowid));
}
const now = '2026-12-31T12:00:00.000Z';
const listed = listVisibleArticles(db, now, { limit: 9, offset: 0 });
assert.deepEqual(listed.map((a) => a.id).slice(0, 6), ids.slice(0, 6).sort((a, b) => b - a), '/articles 목록은 천안 6건이 그대로 최신순으로 나온다(분산 없음)');
assert.deepEqual(listed.map((a) => a.id), [...ids.slice(0, 6).sort((a, b) => b - a), ...ids.slice(6).sort((a, b) => b - a)], '/articles 목록 순서 = 순수 최신순(published_at DESC, id DESC)');
assert.ok(pages.includes('listCards(articles, settings)'), '전체기사·카테고리 목록 카드 렌더는 그대로');
const allArticlesFn = reader.slice(reader.indexOf('export function allArticles'), reader.indexOf('export function allArticles') + 1400);
assert.ok(allArticlesFn.includes('store.listVisibleArticles(ctx.db, ctx.now, { limit: pageSize, offset: (page - 1) * pageSize })'), 'allArticles 조회는 listVisibleArticles 그대로');
assert.ok(!allArticlesFn.includes('diversifyTopNews'), '/articles 경로에는 분산 없음');
const categoryFn = reader.slice(reader.indexOf('export function category'), reader.indexOf('export function category') + 1800);
assert.ok(!categoryFn.includes('diversifyTopNews'), '/category/* 경로에도 분산 없음');

/* ---------------------------------- 5) 자동 폴백 헤드라인 · magazine ‘최신 뉴스’ 도 분산 엔진 ---------------------------------- */
assert.ok(reader.includes('hero = diversifyTopNews(store.visibleArticles(db, now, { limit: 48 }), 6, { maxPerRegion: TOP_NEWS_MAX_PER_REGION });'), 'is_top 지정이 없을 때의 헤드라인 자동 폴백도 지역 분산');
assert.ok(reader.includes('!hero.some((a) => a && Number(a.is_top) === 1)'), '지정 헤드라인이 없을 때만 폴백 분산');
assert.ok(home.includes('const latest = diversifyTopNews(latestPool, 8, { maxPerRegion: TOP_NEWS_MAX_PER_REGION });'), 'magazine 최신 뉴스도 지역 분산');
assert.ok(home.includes('for (const a of diversifyTopNews(tiered, autoTop, { maxPerRegion: TOP_NEWS_MAX_PER_REGION }))'), 'feed 탑뉴스 자동 채움 = diversifyTopNews');

/* ---------------------------------- 6) 시사픽 사이드바 칼럼(오피니언) 섹션 — 작은 둥근 프로필 1건 + 제목 3건 ---------------------------------- */
const st = getAllSettings(db);
const cats = [
  { id: localId, slug: 'local', name: '지역 보도자료', parent_id: null, sort: 1 },
  { id: cheonanId, slug: 'cheonan', name: '천안시', parent_id: localId, sort: 1 },
  { id: politicsId, slug: 'politics', name: '정치·행정', parent_id: null, sort: 2 },
];
const listSettings = { ...st, site_name: '시사픽', site_type: 'magazine', site_url: 'https://example.com', enable_translate: '0', donation_enabled: '0' };
const card = (id, title) => ({ id, title, image: '/uploads/authors/lee.webp', body: '<p>본문</p>', article_type: 'news' });
const colItems = [
  card(501, '[칼럼] ‘변모한 의회’, 극찬한 공무원 노조'),
  card(502, '[칼럼] 최민호의 단식, ‘태풍은 나비의 날개 짓에서 시작된다’'),
  card(503, '[칼럼] “세종시의원님들, 민생은 말이 아니고 실천입니다.”'),
  card(504, '사형제 부활하나'),
];
const renderWithSide = (sideSections) => renderCategoryPage({
  settings: listSettings, categories: cats, category: cats[0], children: [cats[1]], parent: null, siblings: [],
  articles: [], total: 0, page: 1, totalPages: 1, rankingList: [], sideSections, banners: {}, tickerItems: [], lastEdited: '',
});
const plainSec = { slug: 'field', name: '현장n이슈', items: colItems };
const colHtml = renderWithSide([plainSec, plainSec, plainSec, { slug: 'column', name: '칼럼', items: colItems }]);
assert.ok(colHtml.includes('class="sc-op-list"'), '칼럼 섹션은 sc-op-list 세로 목록');
assert.ok(colHtml.includes('sc-op-lead'), '맨 위 1건은 프로필 + 제목 행');
assert.equal((colHtml.match(/class="sc-op-thumb"/g) || []).length, 1, '프로필 사진은 맨 위 1건에만(같은 필자 사진 4번 반복 없음)');
assert.equal((colHtml.match(/sc-op-title/g) || []).length, 4, '제목 4건');
for (const it of colItems) assert.ok(colHtml.includes(it.title.replace(/&/g, '&amp;')) || colHtml.includes(it.title), `제목 노출: ${it.title.slice(0, 20)}`);
assert.ok(!colHtml.includes('sc-photo-grid'), '칼럼 섹션에는 2×2 포토 그리드(sc-photo-grid)가 없다');
assert.ok(colHtml.includes('/article/501') && colHtml.includes('/article/504'), '링크 유지');

// 오피니언 계열이 아닌 섹션(포토뉴스)은 기존 2×2 포토 그리드 그대로
const photoHtml = renderWithSide([plainSec, plainSec, plainSec, { slug: 'photo', name: '포토뉴스', items: colItems }]);
assert.ok(photoHtml.includes('sc-photo-grid'), '포토뉴스 섹션은 기존 photo-grid 유지');
assert.ok(!photoHtml.includes('class="sc-op-list"'), '포토뉴스는 sc-op-list 아님');

assert.ok(pages.includes("['opinion', 'column', 'reporter-note', 'guest'].includes(String(sec.slug || ''))"), '오피니언·칼럼·기자수첩·특별기고 섹션 판별');
assert.ok(css.includes('.sc-op-list li.sc-op-lead a { display: flex; align-items: flex-start; gap: 12px; padding-top: 8px; }'), 'sc-op-lead 가로 배치');
assert.ok(css.includes('.sc-op-thumb { flex: none; display: block; width: 60px; height: 60px; border-radius: 14px; overflow: hidden; background: var(--bg-soft); }'), '프로필 60px 둥근 사각');
assert.ok(css.includes('.sc-op-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: center 15%; }'), '프로필 object-position center 15%');

/* ---------------------------------- 7) 서브면 좌·우 하단 균형 — sticky + list_page_size(기본 12) ---------------------------------- */
assert.ok(css.includes('@media (min-width: 1025px) {\n  .listing-side { position: sticky; top: 20px; align-self: start; max-height: calc(100vh - 40px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }'), 'PC에서 사이드바 sticky');
assert.ok(reader.includes('function listPageSize(settings)'), 'listPageSize 헬퍼');
assert.ok(reader.includes('Number.isFinite(n) && n >= 5 && n <= 30 ? n : 12'), '기본 12건(5~30)');
assert.equal((reader.match(/const pageSize = listPageSize\(ctx\.settings\);/g) || []).length, 2, '/category/* · /articles 두 목록이 list_page_size 사용');
assert.ok(!reader.includes('const pageSize = 15;'), '고정 15건 제거');
assert.ok(adminView.includes('name="list_page_size"'), '관리자 설정 화면에 목록 페이지당 기사 수');
assert.ok(adminRoute.includes('list_page_size: (() => {'), '설정 저장에 list_page_size');

console.log('PASS v14.73 top news diversify / sidebar column / subpage balance');
