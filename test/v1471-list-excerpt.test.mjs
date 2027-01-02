// v14.71: ① 서브면 기사 목록(전체기사·카테고리·지역 보도자료·검색) 카드 — 사진 옆 본문 앞부분 요약
//             · 부제 있으면 부제 1줄 + 본문 3줄 / 부제 없으면 본문 4줄(발췌 ~360자, substr(body,1,900))
//             · HTML 태그·제호 말머리([굿뉴스365]·[시사픽]) 제거, 메타는 카드 맨 아래(사진 하단선 정렬)
//          ② 카테고리·전체기사 머리말 ‘총 N건의 기사’ 줄 제거 + 제목·칩 바 여백
//          ③ 오피니언·특별기고·칼럼 목록 카드 — 인물 사진 96×96(모바일 76×76) 둥근 사각 프로필(center 15%)
//          ④ 홈 ‘오피니언’ 박스 — opinion_cols 가 꺼져 있으면 오피니언 + 하위 카테고리 전체 최신순
//          ⑤ PC 푸터 하단 — 왼쪽(COPYRIGHT·심의서약 배지)과 오른쪽(POWERED BY 온조) 하단 기준선 정렬
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from '../src/db.mjs';
import { renderCategoryPage, renderAllArticlesPage, renderSearchPage } from '../src/views/pages.mjs';
import { listVisibleArticles, listSearchVisible } from '../src/store.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const layout = read('src/views/layout.mjs');
const pages = read('src/views/pages.mjs');
const storeSrc = read('src/store.mjs');
const reader = read('src/routes/reader.mjs');

/* ---------------------------------- 0) 캐시 버스터 ---------------------------------- */
assert.ok(layout.includes('/assets/style.css?v=90'), 'style.css?v=69');
assert.ok(!layout.includes('/assets/style.css?v=64'), 'old style v64 removed');

/* ---------------------------------- 공통 픽스처 ---------------------------------- */
const settings = { site_name: '굿뉴스365', site_type: 'feed', site_url: 'https://example.com', email: 'a@b.c', enable_translate: '0', donation_enabled: '0' };
const cats = [
  { id: 1, slug: 'opinion', name: '오피니언', parent_id: null, sort: 1 },
  { id: 2, slug: 'column', name: '칼럼', parent_id: 1, sort: 2 },
  { id: 3, slug: 'reporter-note', name: '기자수첩', parent_id: 1, sort: 3 },
  { id: 4, slug: 'guest', name: '특별기고', parent_id: 1, sort: 4 },
  { id: 5, slug: 'local', name: '지역 보도자료', parent_id: null, sort: 5 },
  { id: 6, slug: 'sejong', name: '세종시', parent_id: 5, sort: 6 },
];
const longBody = '[굿뉴스365] ' + '세종시가 내년도 예산안을 편성했다. '.repeat(30);
const artWithSub = { id: 101, title: '부제 있는 기사', subtitle: '한 줄 부제', body: longBody, category_name: '칼럼', article_type: 'news', published_at: '2026-12-30T01:00:00.000Z', image: 'https://example.com/a.jpg' };
const artNoSub = { id: 102, title: '부제 없는 기사', subtitle: '', body: '<p>[시사픽] 첫 문단 <b>굵은</b> 글자 &nbsp;   연속공백</p><p>둘째 문단</p>' + ' 본문 '.repeat(80), category_name: '세종', article_type: 'news', published_at: '2026-12-30T00:00:00.000Z', image: 'https://example.com/b.jpg' };
const artDup = { id: 103, title: '부제와 본문이 같은 기사', subtitle: '같은 문장입니다', body: '[굿뉴스365] 같은 문장입니다', category_name: '칼럼', article_type: 'news', published_at: '2026-12-29T00:00:00.000Z', image: 'https://example.com/c.jpg' };

const renderCat = (cat, extra = {}) => renderCategoryPage({
  settings, categories: cats, category: cat, children: [], parent: null, siblings: [],
  articles: [artWithSub, artNoSub, artDup], total: 3, page: 1, totalPages: 1,
  rankingList: [], sideSections: [], banners: {}, tickerItems: [], lastEdited: '', ...extra,
});
const cardOf = (html, id) => {
  const i = html.indexOf(`href="/article/${id}"`);
  const start = html.lastIndexOf('<li class="list-card">', i);
  const end = html.indexOf('</li>', i);
  return html.slice(start, end);
};

/* ---------------------------------- 1) 목록 카드 본문 요약 ---------------------------------- */
const sejong = cats.find((c) => c.slug === 'sejong');
const local = cats.find((c) => c.slug === 'local');
const catHtml = renderCat(sejong, { parent: local, siblings: [sejong] });

// 부제가 있으면: 부제 1줄 + 본문 요약(is-with-sub · 3줄 클램프)
const c1 = cardOf(catHtml, 101);
assert.ok(c1.includes('<p class="lc-sum">한 줄 부제</p>'), '부제 1줄 노출');
assert.ok(c1.includes('<p class="lc-excerpt is-with-sub">'), '부제 있으면 본문 요약 is-with-sub');
assert.ok(c1.includes('세종시가 내년도 예산안을 편성했다.'), '본문 앞부분 발췌');
assert.ok(!c1.includes('[굿뉴스365]'), '제호 말머리 제거');
assert.ok(!c1.includes('&lt;[굿뉴스365]'), '제호 말머리 제거(escape 전)');
assert.ok(!/lc-excerpt[^>]*>[^<]*\s{2,}/.test(c1), '연속 공백 정리');
const ex1 = /<p class="lc-excerpt[^"]*">([^<]*)<\/p>/.exec(c1)[1];
assert.ok(ex1.endsWith('…') && Array.from(ex1).length <= 361, `발췌 최대 360자(+…) — ${Array.from(ex1).length}`);
assert.ok(Array.from(ex1).length >= 280, '발췌 280자 이상(4줄 분량)');

// 부제가 없으면: 부제 없음 + 본문 요약(4줄 클램프, is-with-sub 없음) + HTML 태그·엔티티 정리
const c2 = cardOf(catHtml, 102);
assert.ok(!c2.includes('lc-sum'), '부제 없는 기사는 lc-sum 없음');
assert.ok(c2.includes('<p class="lc-excerpt">'), '부제 없으면 본문 요약(4줄)');
assert.ok(!/lc-excerpt[^>]*>[^<]*&lt;/.test(c2) && !/lc-excerpt[^>]*>[^<]*<b>/.test(c2), 'HTML 태그 제거');
assert.ok(c2.includes('첫 문단 굵은 글자'), '태그 사이 글자 유지');
assert.ok(c2.includes('연속공백 둘째 문단'), '문단 경계 공백 1칸 + 연속 공백 정리');
assert.ok(!c2.includes('[시사픽]'), '[시사픽] 말머리 제거');
assert.ok(!c2.includes('&amp;nbsp;'), '엔티티 복원');

// 부제와 본문 첫 문장이 같으면 두 번 쓰지 않는다
const c3 = cardOf(catHtml, 103);
assert.ok(c3.includes('<p class="lc-sum">같은 문장입니다</p>'), '부제 유지');
assert.ok(!c3.includes('lc-excerpt'), '같은 문장은 요약으로 중복 노출하지 않음');

// 메타는 카드 맨 아래(lc-meta가 lc-excerpt 뒤)
assert.ok(catHtml.indexOf('lc-excerpt') < catHtml.indexOf('lc-meta'), '메타는 요약 아래');

// 전체기사·검색 목록도 같은 카드
const allHtml = renderAllArticlesPage({ settings, categories: cats, articles: [artWithSub, artNoSub], total: 2, page: 1, totalPages: 1, rankingList: [], sideSections: [], banners: {}, tickerItems: [], lastEdited: '' });
assert.ok(allHtml.includes('lc-excerpt is-with-sub') && allHtml.includes('<p class="lc-excerpt">'), '/articles 카드에도 요약');
const searchHtml = renderSearchPage({ settings, categories: cats, q: '세종', articles: [artWithSub], total: 1, page: 1, totalPages: 1, rankingList: [], sideSections: [], banners: {}, tickerItems: [], lastEdited: '' });
assert.ok(searchHtml.includes('lc-excerpt is-with-sub'), '/search 카드에도 요약');

/* ---------------------------------- 2) 머리말 ‘총 N건의 기사’ 줄 제거 ---------------------------------- */
const headStart = catHtml.indexOf('<header class="page-head">');
const head = catHtml.slice(headStart, catHtml.indexOf('</header>', headStart) + 9);
assert.ok(!head.includes('page-desc'), '카테고리 머리말에 건수 줄(page-desc) 없음');
assert.ok(!head.includes('건의 기사'), '카테고리 머리말에 건수 문구 없음');
assert.ok(/<h1>세종시<\/h1>\s*<nav class="cat-chips"/.test(head), '제목 바로 아래 칩 바');
assert.ok(!allHtml.includes('건의 기사') && !allHtml.includes('page-desc'), '/articles 머리말에 건수 줄 없음');

/* ---------------------------------- 3) 오피니언 목록 프로필 카드 ---------------------------------- */
const opinion = cats.find((c) => c.slug === 'opinion');
const column = cats.find((c) => c.slug === 'column');
const note = cats.find((c) => c.slug === 'reporter-note');
const guest = cats.find((c) => c.slug === 'guest');
assert.ok(renderCat(opinion).includes('class="listing-page is-opinion-list"'), '오피니언 전체 → is-opinion-list');
assert.ok(renderCat(column, { parent: opinion, siblings: [column, note, guest] }).includes('class="listing-page is-opinion-list"'), '칼럼 → is-opinion-list');
assert.ok(renderCat(guest, { parent: opinion, siblings: [column, note, guest] }).includes('class="listing-page is-opinion-list"'), '특별기고 → is-opinion-list');
assert.ok(!renderCat(note, { parent: opinion, siblings: [column, note, guest] }).includes('is-opinion-list'), '기자수첩은 프로필 규칙 제외');
assert.ok(!catHtml.includes('is-opinion-list'), '일반 카테고리는 프로필 규칙 아님');
assert.ok(pages.includes("isNoteCol") && pages.includes("isOpinionCol"), '오피니언 판별 헬퍼');

/* ---------------------------------- 4) 홈 오피니언 박스 범위 ---------------------------------- */
assert.ok(reader.includes('const opinionColsOn = siteType === \'feed\' && feedModules.some((m) => m && m.type === \'opinion_cols\' && m.on !== false);'), 'opinion_cols 실제 렌더 여부 판별');
assert.ok(reader.includes('store.visibleArticles(db, now, (siteType === \'feed\' && opinionColsOn)'), 'opinion_cols 켜졌을 때만 오피니언 자체 기사');
assert.ok(reader.includes('{ categoryIds: categoryScopeIds(ctx.categories, opinionCat), limit: 5 }'), '꺼져 있으면 하위 카테고리까지 최신순');

/* ---------------------------------- 5) CSS 규칙 ---------------------------------- */
for (const rule of [
  '.list-card { align-items: stretch; }',
  '.lc-body { display: flex; flex-direction: column; }',
  '.lc-excerpt { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; margin: 0 0 10px; font-size: 14.5px; line-height: 1.6; color: var(--ink-3); word-break: keep-all; }',
  '.lc-excerpt.is-with-sub { -webkit-line-clamp: 3; }',
  '.list-card .lc-meta { margin-top: auto; padding-top: 2px; }',
  '.listing-page .page-head .cat-chips { margin-top: 12px; }',
  '.listing-page .page-head h1:has(+ .cat-chips) { margin-bottom: 0; }',
  '.is-opinion-list .lc-thumb { width: 96px; height: 96px; aspect-ratio: 1/1; border-radius: 14px; }',
  '.is-opinion-list .lc-thumb img { object-fit: cover; object-position: center 15%; }',
]) assert.ok(css.includes(rule), rule);
const mobile = css.slice(css.indexOf('/* v14.71 모바일(≤680px)'));
assert.ok(mobile.includes('.lc-excerpt, .lc-excerpt.is-with-sub { -webkit-line-clamp: 2;'), '모바일 요약 2줄 클램프');
assert.ok(mobile.includes('.list-card, .type-magazine .list-card, .type-briefing .list-card { align-items: start; }'), '모바일 카드는 사진 늘리지 않음');
const mobile2 = css.slice(css.indexOf('/* v14.71 추가 요청 — 오피니언'));
assert.ok(mobile2.includes('.is-opinion-list .lc-thumb { width: 76px; height: 76px; border-radius: 12px; }'), '모바일 프로필 76×76');
assert.ok(css.includes('.type-magazine .listing-layout { grid-template-columns: minmax(0, 1fr); gap: 32px; }'), 'magazine 좁은 화면 본문 칸 0px 방지');
const footerCss = css.slice(css.indexOf('/* v14.72 — PC 푸터 하단 컴팩트'));
assert.ok(footerCss.length > 0 && footerCss.includes('.footer-bottom-row { align-items: stretch; margin-top: 20px; }'), 'PC 푸터 하단 컴팩트 정렬(v14.72)');
assert.ok(footerCss.includes('.footer-bottom-row .footer-inc-row { margin-top: auto; padding-top: 16px; }'), '심의서약 배지 맨 아래(margin-top auto)');
assert.ok(footerCss.includes('.footer-end .powered-by { grid-column: 1 / -1; justify-self: end; transform: none; }'), 'POWERED BY 하단선 보정');

/* ---------------------------------- 6) 28만 건 안전 목록 쿼리 ---------------------------------- */
assert.ok(storeSrc.includes('substr(a.body, 1, 900) AS body'), '목록 쿼리는 본문 앞 900자만(substr)');
assert.ok(storeSrc.includes('export function listVisibleArticles') && storeSrc.includes('export function listSearchVisible'), '가벼운 목록 조회 함수');

const db = new DatabaseSync(':memory:');
initSchema(db);
const t0 = '2026-01-01T00:00:00.000Z';
db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run('opinion', '오피니언', 1, null, t0);
db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run('column', '칼럼', 2, 1, t0);
db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run('local', '지역 보도자료', 3, null, t0);
const ins = db.prepare(`INSERT INTO articles (title, subtitle, body, status, article_type, category_id, published_at, created_at, updated_at, views, source) VALUES (?,?,?,'published','news',?,?,?,?,0,'admin')`);
const big = '세종시 기사 본문입니다. '.repeat(200); // 2,600자 — substr(900) 확인용
const a1 = Number(ins.run('오피니언 새 글', '', big, 1, '2026-12-30T10:00:00.000Z', '2026-12-30T10:00:00.000Z', '2026-12-30T10:00:00.000Z').lastInsertRowid);
const a2 = Number(ins.run('칼럼 최신 글', '부제', big, 2, '2026-12-31T09:00:00.000Z', '2026-12-31T09:00:00.000Z', '2026-12-31T09:00:00.000Z').lastInsertRowid);
const a3 = Number(ins.run('지역 기사', '', big, 3, '2026-12-29T09:00:00.000Z', '2026-12-29T09:00:00.000Z', '2026-12-29T09:00:00.000Z').lastInsertRowid);
const now = '2026-12-31T12:00:00.000Z';

// 전체 최신순 + 본문은 앞 900자만
const latest = listVisibleArticles(db, now, { limit: 15, offset: 0 });
assert.deepEqual(latest.map((r) => r.id), [a2, a1, a3], '전체 목록은 published_at 내림차순');
assert.ok(latest.every((r) => Array.from(String(r.body)).length === 900), '본문은 substr 900자만 로드');
assert.ok(latest.every((r) => !('image_sha256' in r) && r.title && r.category_name), '카드에 필요한 컬럼만');

// 오피니언 + 하위 카테고리(칼럼) 범위 — 최신순 (하위 카테고리 최신 글 a2가 먼저)
const scope = listVisibleArticles(db, now, { categoryIds: [1, 2], limit: 15, offset: 0 });
assert.deepEqual(scope.map((r) => r.id), [a2, a1], '오피니언 범위(하위 포함) 최신순');
// 오피니언 자체만(opinion_cols 켜짐) — a1만
const onlyOwn = listVisibleArticles(db, now, { categoryIds: [1], limit: 15, offset: 0 });
assert.deepEqual(onlyOwn.map((r) => r.id), [a1], '오피니언 자체만');
// 페이지네이션
assert.deepEqual(listVisibleArticles(db, now, { limit: 1, offset: 1 }).map((r) => r.id), [a1], 'offset 1건');

// 검색 목록(FTS 또는 LIKE) — 본문 앞 900자 로드
const found = listSearchVisible(db, '세종시 기사', now, { limit: 12, offset: 0 });
assert.equal(found.length, 3, '검색 결과 3건');
assert.ok(found.every((r) => Array.from(String(r.body)).length <= 900), '검색 목록도 본문 앞 900자만');

console.log('PASS v1471-list-excerpt');
