// v14.70: ① 지역 보도자료 등 하위 카테고리 칩 바 — PC(1280~1440) 한 줄 · 좁은 화면 가로 스와이프
//          ② D타입 홈 '오피니언' 박스 — 박스는 그대로, 증명사진만 80×80으로 줄여 제목 왼쪽에
//          ③ 관련기사 셔틀 — 좌·우 박스 높이 통일 + 후보·선택 줄 균일화 (admin.css v25)
//          ④ 공개 에셋(app.js·style.css) 3곳 동기화 — 기사 사진 라이트박스 · 모바일 영상 스와이프
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderCategoryPage } from '../src/views/pages.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const adminCss = read('src/public/admin.css');
const layout = read('src/views/layout.mjs');
const adminViews = read('src/views/admin.mjs');
const home = read('src/views/home.mjs');
const app = read('src/public/app.js');
const adminJs = read('src/public/admin.js');

/* ---------------------------------- 0) 캐시 버스터 ---------------------------------- */
assert.ok(layout.includes('/assets/style.css?v=79'), 'style.css?v=69');
assert.ok(!layout.includes('/assets/style.css?v=64'), 'old style v64 removed');
assert.ok(layout.includes('/assets/app.js?v=22'), 'app.js?v=22');
assert.ok(!layout.includes('/assets/app.js?v=21'), 'old app v21 removed');
assert.ok(adminViews.includes('/assets/admin.css?v=38'), 'admin.css?v=38');
assert.ok(!adminViews.includes('/assets/admin.css?v=24'), 'old admin.css v24 removed');
assert.ok(adminViews.includes('/assets/admin.js?v=25'), 'admin.js?v=25 (tooltip 갱신)');

/* ---------------------------------- 1) 카테고리 칩 한 줄 정렬 ---------------------------------- */
const settings = { site_name: '테스트', site_type: 'feed', site_url: 'https://example.com', email: 'a@b.c', enable_translate: '0', donation_enabled: '0' };
const names = ['대전시', '세종시', '충남도', '계룡시', '공주시', '금산군', '논산시', '당진시', '보령시', '부여군', '서산시', '서천군', '아산시', '예산군', '천안시', '청양군', '태안군', '홍성군'];
const localParent = { id: 1, slug: 'local', name: '지역 보도자료', parent_id: null, sort: 1 };
const localKids = names.map((nm, i) => ({ id: 10 + i, slug: 'r' + i, name: nm, parent_id: 1, sort: i + 1 }));
const cats = [localParent, ...localKids];
const renderCat = (p) => renderCategoryPage({ settings, categories: cats, ...p, articles: [], total: 0, page: 1, totalPages: 1, rankingList: [], sideSections: [], banners: {}, tickerItems: [], lastEdited: '' });

// 하위 카테고리(세종시) 페이지 — 같은 상위 메뉴의 칩 19개(전체 + 18개 시·군): 첫 칩 '전체' + aria-label에 전체 이름, 세종시 활성 유지, URL 그대로
const childNav = renderCat({ category: localKids[1], children: [], parent: localParent, siblings: localKids }).match(/<nav class="cat-chips"[\s\S]*?<\/nav>/)[0];
assert.ok(childNav.includes('aria-label="지역 보도자료 하위 메뉴"'), 'nav aria-label kept');
assert.ok(childNav.includes('<a class="cat-chip" href="/category/local" aria-label="지역 보도자료 전체">전체</a>'), 'first chip short label with aria-label');
assert.ok(childNav.includes('<a class="cat-chip is-active" href="/category/r1">세종시</a>'), 'active state + URL kept');
assert.equal((childNav.match(/<a class="cat-chip/g) || []).length, 19, '19 chips');
assert.ok(!childNav.includes('지역 보도자료 전체</a>'), 'long first-chip label shortened');
assert.ok(childNav.includes('href="/category/r17">홍성군</a>') && childNav.includes('href="/category/r0">대전시</a>'), 'all sibling URLs kept');

// 상위 카테고리(지역 보도자료) 페이지 — children 18개: 첫 칩은 활성(.is-active) + '전체'
const parentNav = renderCat({ category: localParent, children: localKids, parent: null, siblings: [] }).match(/<nav class="cat-chips"[\s\S]*?<\/nav>/)[0];
assert.ok(parentNav.includes('<a class="cat-chip is-active" href="/category/local" aria-label="지역 보도자료 전체">전체</a>'), 'parent page first chip active + short label');

// 칩이 적은 바(뉴스 7개)는 매체명이 드러나는 '뉴스 전체' 그대로
const news = { id: 2, slug: 'news', name: '뉴스', parent_id: null, sort: 2 };
const newsKids = ['정치·행정', '교육', '사회', '지역뉴스', '인터뷰', '문화'].map((nm, i) => ({ id: 30 + i, slug: 'n' + i, name: nm, parent_id: 2, sort: i }));
const smallNav = renderCategoryPage({ settings, categories: [...cats, news, ...newsKids], category: news, children: newsKids, parent: null, siblings: [], articles: [], total: 0, page: 1, totalPages: 1, rankingList: [], sideSections: [], banners: {}, tickerItems: [], lastEdited: '' }).match(/<nav class="cat-chips"[\s\S]*?<\/nav>/)[0];
assert.ok(smallNav.includes('<a class="cat-chip is-active" href="/category/news">뉴스 전체</a>'), 'small chip bar keeps name + 전체');

// CSS: 1줄 고정 + 가로 스와이프(스크롤바 숨김) + 칩 간격·좌우 패딩·글자 크기 정돈
assert.ok(css.includes('.cat-chips { flex-wrap: nowrap; gap: 4px; padding: 2px 0; overflow-x: auto; scrollbar-width: none; -ms-overflow-style: none; -webkit-overflow-scrolling: touch; }'));
assert.ok(css.includes('.cat-chips::-webkit-scrollbar { display: none; }'));
assert.ok(css.includes('.cat-chip { flex: 0 0 auto; padding: 5px 9px; font-size: 13px; line-height: 1.25; letter-spacing: -.02em; }'));

/* ---------------------------------- 2) 오피니언 홈 카드 — 증명사진 80×80 ---------------------------------- */
assert.ok(home.includes("return slug === 'opinion' || name.includes('오피니언');"), 'isOpinionCol slug/name 판별');
assert.ok(home.includes('class="feed-local-col${isOpinionCol(child.cat) ? \' is-opinion\' : \'\'}" data-region="${esc(child.cat.slug)}"'), 'is-opinion class on opinion column');
const v1470Css = css.slice(css.indexOf('   v14.70 ①'));
assert.ok(v1470Css.length > 0, 'v14.70 CSS block present');
for (const rule of [
  '.feed-local-col[data-region="opinion"] .feed-local-lead,',
  '.feed-local-col.is-opinion .feed-local-lead { display: flex; flex-direction: row; align-items: flex-start; gap: 12px; }',
  '.feed-local-col[data-region="opinion"] .feed-local-lead .feed-card-thumb,',
  '.feed-local-col.is-opinion .feed-local-lead .feed-card-thumb { flex: 0 0 80px; width: 80px; height: 80px; aspect-ratio: 1/1; border-radius: 14px; }',
  '.feed-local-col[data-region="opinion"] .feed-local-lead .feed-card-thumb img,',
  '.feed-local-col.is-opinion .feed-local-lead .feed-card-thumb img { object-fit: cover; object-position: center 20%; }',
  '.feed-local-col[data-region="opinion"] .feed-local-lead .feed-card-body,',
  '.feed-local-col.is-opinion .feed-local-lead .feed-card-body { flex: 1 1 auto; min-width: 0; padding-top: 0; }',
  '.feed-local-col[data-region="opinion"] .feed-local-lead .feed-card-title,',
  '.feed-local-col.is-opinion .feed-local-lead .feed-card-title { min-height: 0; font-size: 15.5px; line-height: 1.38; }',
  '.feed-op-lead { display: flex; flex-direction: row; align-items: flex-start; gap: 12px; }',
  '.feed-op-thumb { flex: 0 0 80px; width: 80px; height: 80px; aspect-ratio: 1/1; border-radius: 14px; }',
  '.feed-op-thumb img { object-position: center 20%; }',
  '.feed-op-title { flex: 1 1 auto; min-width: 0; margin: 0; font-size: 17px; line-height: 1.38; }',
]) assert.ok(v1470Css.includes(rule), rule);
// 박스 틀 구조(그리드·배경·2열)는 그대로 유지
assert.ok(css.includes('.feed-local-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 24px 22px; align-items: stretch; }'));
assert.ok(css.includes('.feed-local-col { display: flex; flex-direction: column; min-width: 0; padding: 18px 18px 14px; border-radius: 22px; background: var(--bg-soft); }'));
assert.ok(css.includes('.feed-op-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 36px; }'));

/* ---------------------------------- 3) 관련기사 셔틀 — 좌·우 박스 높이 통일 + 줄 균일화 ---------------------------------- */
assert.ok(adminCss.includes('/* ---------------------------------- v14.70: 관련기사 셔틀 — 좌·우 박스 높이 통일 + 후보·선택 줄 균일화 ---------------------------------- */'));
assert.ok(adminCss.includes('.rel-shuttle { align-items: stretch; }'), 'shuttle stretch');
assert.ok(adminCss.includes('.rel-box .rel-results { height: 360px; max-height: 360px; overflow-y: auto; }'), 'left list fixed 360');
assert.ok(adminCss.includes('.rel-box .rel-cur-list { flex: 1 1 0; min-height: 360px; height: auto; max-height: none; overflow-y: auto; }'), 'right list fills box');
assert.ok(adminCss.includes('.rel-box .rel-empty { flex: 1 1 auto; display: flex; align-items: center; justify-content: center; margin: 0; text-align: center; }'), 'empty state fills');
assert.ok(adminCss.includes('.rel-box .rel-results > li, .rel-box .rel-cur-list > li { flex: none; }'), 'items do not shrink');
assert.ok(adminCss.includes('.rel-result-item, .rel-cur-item { min-height: 44px; padding: 4px 8px; }'), 'uniform min-height');
assert.ok(adminCss.includes('.rel-result-item { align-items: center; }') && adminCss.includes('.rel-cur-item { min-height: 72px; }'), 'candidate centered · selected 2-line height');
assert.ok(adminCss.includes('.rel-result-item .rel-cur-title, .rel-cur-item .rel-cur-title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }'), '2-line clamp');
// 잘린 제목은 툴팁(title)으로 전체 확인 — 서버 렌더·스크립트 모두 제목 + 메타
assert.ok(adminJs.includes("escHtml(it.title + (it.meta ? ' · ' + it.meta : ''))") && adminJs.includes("escHtml(x.title + (x.meta ? ' · ' + x.meta : ''))"), 'candidate/selected title tooltip');
assert.ok(adminViews.includes('title="${esc(r.title)} · ${esc(relMeta(r))}"'), 'server rendered selected title tooltip');
// 모바일에서는 가로 스크롤 없이 세로 스택 — 고정 높이 해제
assert.ok(adminCss.includes('.rel-box .rel-results { height: 280px; max-height: 280px; }'));
assert.ok(adminCss.includes('.rel-box .rel-cur-list { flex: 0 0 auto; min-height: 0; height: auto; max-height: 280px; }'));

/* ---------------------------------- 4) 공개 에셋 동기화 — 사진 라이트박스·모바일 영상 스와이프 ---------------------------------- */
assert.ok(app.includes("/* ---------------------------------- v14.20 기사 상세 — 사진 돋보기·라이트박스"), 'app lightbox init present');
assert.ok(app.includes("btn.className = 'art-zoom-btn';") && app.includes("lb.className = 'art-lightbox';"), 'zoom button + lightbox created');
assert.ok(app.includes("window.matchMedia('(max-width: 680px)').matches"), 'mobile video swipe in app');
assert.ok(app.includes('board.scrollBy({ left: -cardStep()') && app.includes('board.scrollBy({ left: cardStep()'), 'swipe scrollBy');
assert.ok(css.includes('.art-zoom-btn { position: absolute; right: 0; bottom: 0; width: 46px; height: 46px;'), 'zoom button css');
assert.ok(css.includes('.art-lightbox[hidden] { display: none !important; }') && css.includes('.art-lb-img { display: block; max-width: 90vw; max-height: 82vh;'), 'lightbox css');
assert.ok(css.includes('html.lb-open, html.lb-open body { overflow: hidden; }'), 'lightbox scroll lock css');
console.log('PASS v1470-polish');
