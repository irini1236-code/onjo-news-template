// v15.11: 3곳 공통 — 서브면 사진 박스 폭 확대 (오피니언 계열 · 영상판 제외)
//   ① /articles · /category/* · /photos · /search 목록 카드: 사진 칸 230px → 280px · 16:10
//   ② 시사픽 매거진(type-magazine): 330px → 390px (≤920px 240px → 280px)
//   ③ 오피니언 계열(오피니언·특별기고·칼럼·기자수첩)은 main[data-opinion-series] 로 표시 — 확대 규칙에서 제외(기존 크기 그대로)
//   ④ 모바일(≤680px) 116px 규칙은 그대로 · 영상판(vt-*)은 손대지 않는다
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderCategoryPage, renderAllArticlesPage } from '../src/views/pages.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const pages = read('src/views/pages.mjs');

/* ---------------------------------- 1) CSS 규칙 ---------------------------------- */
assert.ok(css.includes('v15.11 — 서브면 사진 박스 폭 확대'), 'v15.11 블록 존재');
assert.ok(css.includes('body:not(.type-briefing) .listing-page:not(.is-opinion-list):not([data-opinion-series]) .list-card { grid-template-columns: 280px minmax(0, 1fr); gap: 24px; }'), '기본 목록 사진 칸 280px');
assert.ok(css.includes('body:not(.type-briefing) .listing-page:not(.is-opinion-list):not([data-opinion-series]) .lc-thumb { aspect-ratio: 16 / 10; }'), '사진 비율 16:10');
assert.ok(css.includes('body.type-magazine .listing-page:not(.is-opinion-list):not([data-opinion-series]) .list-card { grid-template-columns: 390px minmax(0, 1fr); gap: 28px; }'), '매거진 390px');
assert.ok(css.includes('body.type-magazine .listing-page:not(.is-opinion-list):not([data-opinion-series]) .list-card { grid-template-columns: 280px minmax(0, 1fr); gap: 22px; }'), '매거진 ≤920px 280px');
// 확대 규칙은 v15.09 의 오피니언 프로필(96px)·브리핑(168px) 규칙보다 뒤에 온다
assert.ok(css.indexOf('v15.11 — 서브면 사진 박스 폭 확대') > css.indexOf('.is-opinion-list .lc-thumb { width: 96px; height: 96px;'), 'v15.11 블록은 파일 뒤쪽');
assert.ok(css.includes('.is-opinion-list .lc-thumb { width: 96px; height: 96px; aspect-ratio: 1/1; border-radius: 14px; }'), '오피니언 프로필 96px 그대로');
assert.ok(css.includes('.type-briefing .list-card { grid-template-columns: 168px minmax(0, 1fr); gap: 16px; padding: 16px 0; }'), '브리핑 컴팩트 목록 그대로');
// 모바일 규칙 그대로
assert.ok(css.includes('.list-card, .type-magazine .list-card, .type-briefing .list-card { grid-template-columns: 116px minmax(0, 1fr); gap: 13px; padding: 15px 0; }'), '모바일 116px 유지');
// 영상판(vt-*) 확대 규칙 없음
assert.ok(!/\.vt-[a-z-]+[^{]*grid-template-columns:\s*280px/.test(css), '영상판 카드는 건드리지 않음');

/* ---------------------------------- 2) 오피니언 계열 표시 ---------------------------------- */
const settings = { site_name: '굿뉴스365', site_type: 'feed', site_url: 'https://example.com', email: 'a@b.c', enable_translate: '0', donation_enabled: '0' };
const cats = [
  { id: 1, slug: 'opinion', name: '오피니언', parent_id: null, sort: 1 },
  { id: 2, slug: 'column', name: '칼럼', parent_id: 1, sort: 2 },
  { id: 3, slug: 'reporter-note', name: '기자수첩', parent_id: 1, sort: 3 },
  { id: 4, slug: 'guest', name: '특별기고', parent_id: 1, sort: 4 },
  { id: 5, slug: 'local', name: '지역 보도자료', parent_id: null, sort: 5 },
  { id: 6, slug: 'sejong', name: '세종시', parent_id: 5, sort: 6 },
  { id: 7, slug: 'special', name: '기획·특집', parent_id: null, sort: 7 },
];
const art = { id: 101, title: '기사 제목', subtitle: '', body: '본문입니다.', category_name: '세종시', article_type: 'news', published_at: '2026-12-30T01:00:00.000Z', image: 'https://example.com/a.jpg' };
const renderCat = (cat, extra = {}) => renderCategoryPage({
  settings, categories: cats, category: cat, children: [], parent: null, siblings: [],
  articles: [art], total: 1, page: 1, totalPages: 1, rankingList: [], sideSections: [], banners: {}, tickerItems: [], lastEdited: '', ...extra,
});
const bySlug = (s) => cats.find((c) => c.slug === s);
const opinion = bySlug('opinion'), column = bySlug('column'), note = bySlug('reporter-note'), guest = bySlug('guest');
const local = bySlug('local'), sejong = bySlug('sejong'), special = bySlug('special');

assert.ok(pages.includes('data-opinion-series="1"') && pages.includes('const opinionSeries ='), '오피니언 계열 판별');
assert.ok(renderCat(opinion).includes('<main id="main" class="listing-page is-opinion-list" data-opinion-series="1">'), '오피니언 전체 → 제외 표시');
assert.ok(renderCat(column, { parent: opinion, siblings: [column, note, guest] }).includes('data-opinion-series="1"'), '칼럼 → 제외 표시');
assert.ok(renderCat(guest, { parent: opinion, siblings: [column, note, guest] }).includes('data-opinion-series="1"'), '특별기고 → 제외 표시');
const noteHtml = renderCat(note, { parent: opinion, siblings: [column, note, guest] });
assert.ok(noteHtml.includes('data-opinion-series="1"') && !noteHtml.includes('is-opinion-list'), '기자수첩 → 확대 제외(프로필 규칙은 그대로 아님)');
assert.ok(!renderCat(sejong, { parent: local, siblings: [sejong] }).includes('data-opinion-series'), '지역 카테고리 → 확대 대상');
assert.ok(!renderCat(special).includes('data-opinion-series'), '기획·특집 → 확대 대상');

// 전체기사 목록(/articles) — 확대 대상
const allHtml = renderAllArticlesPage({ settings, categories: cats, articles: [art], total: 1, page: 1, totalPages: 1, rankingList: [], sideSections: [], banners: {}, tickerItems: [], lastEdited: '' });
assert.ok(allHtml.includes('<main id="main" class="listing-page all-articles-page">') && !allHtml.includes('data-opinion-series'), '/articles 확대 대상');

console.log('v1511-list-thumb-widen: OK');
