// v15.02: 메인·서브면 옅은 회색 판 분리 + 3px 브랜드 포인트 바 (고급 뉴스룸 통일)
//   ① 섹션 머리글 왼쪽 3px 브랜드 포인트 바 (.feed-head/.mag-head/.sec-head/.side-box-head)
//   ② D타입 홈 옅은 회색 판(#F6F8FB) ↔ 흰 판 교차 · 사이드바 흰 카드 · 뉴스 4칸 흰 카드
//   ③ 시그니처 '기획·특집' 컴팩트 상자 — 브랜드 틴트 + 상단 3px 선 + SPECIAL 배지 + 첫 기사 16:9 썸네일
//   ④ 홈 섹션 판 사이 공통 간격 변수(--home-band-gap 48px / 모바일 30px) — 4스킨·굿뉴스365·시사픽 동일 리듬
//   ⑤ 서브면 통일 — 기사 상세 흰 카드 · 목록·검색·영상 옅은 회색 바탕 + 흰 카드 + 포인트 바
//   ⑥ '뉴스' 4열 판 칼각 정렬 — 대표 사진 16/10 + 1px #E5E7EB 테두리 · 제목 2줄 고정 · 목록 행 min-height
//   ⑦ style.css?v=77
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

/* 1) 캐시 버스터 */
const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=77'), 'layout: style.css?v=77');
assert.ok(!layoutSrc.includes('/assets/style.css?v=75'), 'layout: v75 제거');

/* 2) CSS — 토큰 · 판 분리 · 포인트 바 */
const css = read('src/public/style.css');
assert.ok(css.includes('--v15-band: #F6F8FB;') && css.includes('--v15-band-line: #E9EEF5;') && css.includes('--v15-card-line: #E6EAF2;'), 'v15.02 판 색 토큰');
assert.ok(css.includes('--home-band-gap: 48px;'), 'v15.02 홈 판 간격 공통 변수 48px');
assert.ok(css.includes('@media (max-width: 680px) {\n  :root { --home-band-gap: 30px; }\n}'), 'v15.02 모바일 판 간격 30px');
assert.ok(/\.sec-head h2::before \{ width: 3px; height: 20px; border-radius: 2px; background: var\(--brand\); transform: none; \}/.test(css), 'sec-head 3px 곧은 포인트 바');
assert.ok(/\.side-box-head h3::before \{ width: 3px; height: 15px; border-radius: 2px; background: var\(--brand\); transform: none; \}/.test(css), 'side-box-head 3px 포인트 바');
assert.ok(css.includes('.feed-head h2::before,') && css.includes('.mag-head h2::before,') && css.includes("content: ''; flex: none; width: 3px;"), 'feed/mag 섹션 머리 3px 포인트 바');

/* 3) 홈 판 분리 · 간격 통일 */
assert.ok(!css.includes('.home-feed .home-modules > .home-band,'), 'v15.03: 2단 밴드는 회색 판 제외(흰 바탕 전체 폭)');
assert.ok(css.includes('.home-feed .home-modules > .home-module[data-module-id="top_news"],') && css.includes('.home-feed .home-modules > .home-module[data-module-id="region_grid"],'), 'v15.03: 뉴스 4열 등 다른 판은 회색 판 유지');
assert.ok(css.includes('padding: 34px 28px 36px;') && css.includes('border-radius: 28px;') && css.includes('background: var(--v15-band);'), '판 공통 여백·둥근 모서리·회색 바탕');
assert.ok(css.includes('.home-feed .home-modules { gap: var(--home-band-gap); }'), 'D타입 홈 모듈 간격 = 공통 변수');
assert.ok(css.includes('.home-feed .home-band-main { gap: var(--home-band-gap); }'), 'D타입 밴드 본문 간격 = 공통 변수');
assert.ok(css.includes('.home-feed .home-bottom-ad { padding-top: 0; }'), '포토↔광고 간격을 공통 리듬에 맞춤');
assert.ok(css.includes('.home-magazine .mag-shell { margin-top: var(--home-band-gap); }'), 'B타입 홈 간격 = 공통 변수');
assert.ok(css.includes('.home-magazine .home-main { display: flex; flex-direction: column; gap: var(--home-band-gap); }'), 'B타입 home-main 판 간격 = 공통 변수');
assert.ok(css.includes('.home-magazine .mag-full-sections { display: flex; flex-direction: column; gap: var(--home-band-gap); margin-top: var(--home-band-gap); }'), 'B타입 전체 폭 판 간격 = 공통 변수');
assert.ok(css.includes('.section { margin-top: var(--home-band-gap); }'), 'A·C타입 .section 간격 = 공통 변수');
assert.ok(css.includes('.home-magazine .mag-side .side-box:not(.report-cta) { padding: 16px 16px 10px; border: 1px solid var(--v15-card-line); border-radius: 20px; background: #fff; }'), 'B타입 사이드바 흰 카드');
assert.ok(css.includes('.home-magazine .mag-side .side-box.opinion-box { position: relative; overflow: hidden; padding: 19px 16px 10px; border: 1px solid #DCE4EE; border-radius: 10px; background: #F6F9FC; }'), '시사픽 오피니언 판 카드(#F6F9FC · 1px #DCE4EE · radius 10px)');
assert.ok(css.includes('.home-magazine .mag-side .side-box.opinion-box::before { content: \'\'; position: absolute; left: 0; right: 0; top: 0; height: 3px; background: var(--brand); }'), '오피니언 판 상단 3px 브랜드 포인트 바');
assert.ok(css.includes('.home-feed .home-band-side .side-box:not(.report-cta) { padding: 16px 16px 10px; border: 1px solid var(--v15-card-line); border-radius: 20px; background: #fff; }'), '사이드바 흰 카드');

/* 4) 시그니처 기획·특집 컴팩트 상자 */
assert.ok(css.includes('.feed-side-col .feed-side-mini::before { content: \'\'; position: absolute; left: 0; right: 0; top: 0; height: 3px; background: var(--brand); }'), '컴팩트 상자 상단 3px 브랜드 선');
assert.ok(css.includes('background: linear-gradient(180deg, var(--brand-tint) 0%, #ffffff 62%);'), '컴팩트 상자 브랜드 틴트 배경');
assert.ok(/\.fsm-badge \{[^}]*background: var\(--brand\); color: var\(--on-brand\);/.test(css), 'SPECIAL 포인트 배지');
assert.ok(css.includes('.side-mini-thumb { position: relative; display: block; aspect-ratio: 16 / 9;'), '첫 기사 16:9 썸네일');
assert.ok(css.includes('.side-mini-item.is-lead .side-mini-title { font-size: 15px; font-weight: 700;'), '첫 기사 제목 강조');

/* 5) 서브면 */
assert.ok(css.includes('.page-article main.article-page { padding: 26px 0 72px; background: var(--v15-band); }'), '기사 상세 옅은 회색 바탕');
assert.ok(/\.page-article \.article-main \{\n  width: 100%; max-width: none;\n  padding: 30px 36px 34px;\n  border: 1px solid var\(--v15-card-line\);\n  border-radius: 22px;\n  background: #fff;/.test(css), '기사 상세 흰 기사 카드');
assert.ok(css.includes('body.page-category main.listing-page,') && css.includes('background: var(--v15-band); padding: 24px 0 72px; }'), '목록·검색·미디어 옅은 회색 바탕');
assert.ok(css.includes('.listing-page .page-head { margin: 0 0 20px; padding: 24px 28px 22px; border: 1px solid var(--v15-card-line); border-radius: 22px; background: #fff; }'), '목록 헤더 흰 카드');
assert.ok(css.includes('.listing-page .page-head h1::before { content: \'\'; flex: none; width: 3px;'), '목록 헤더 3px 포인트 바');
assert.ok(css.includes('.listing-page .list-cards { padding: 6px 26px 8px; border: 1px solid var(--v15-card-line); border-radius: 22px; background: #fff; }'), '목록 흰 카드');
assert.ok(css.includes('.vt-theater .page-head { padding: 10px 0 8px; border: 0; border-radius: 0; background: transparent; }'), '영상 시어터 헤더는 어두운 판 그대로');
assert.ok(css.includes('.video-list-page .vt-card .vt-thumb { border-radius: 16px; box-shadow:'), '영상판 카드 그림자·여백');

/* 6) 뉴스 4열 칼각 정렬 */
assert.ok(css.includes('.home-feed .feed-local-lead .feed-card-thumb,\n.region-thumb { border: 1px solid #E5E7EB;'), '대표 사진 1px #E5E7EB 테두리');
assert.ok(css.includes('.home-feed .feed-local-lead .feed-card-title { min-height: 2.72em; }'), '대표 제목 2줄 고정');
assert.ok(css.includes('.home-feed .feed-local-title { min-height: 2.88em; }'), '목록 행 min-height 통일');
assert.ok(css.includes('.region-li a { min-height: 2.84em; }'), '지역 4열 목록 행 min-height 통일');
assert.ok(css.includes('.home-feed .feed-local-col.is-opinion .feed-local-lead,\n.home-feed .feed-local-col[data-region="opinion"] .feed-local-lead { display: block; }'), '오피니언 열도 같은 세로 카드 규격');

/* 7) 컴팩트 상자 마크업 — home.mjs (D타입 홈이 있는 사이트만) */
const homeSrc = read('src/views/home.mjs');
if (homeSrc.includes('export function feedSideCatBox')) {
  assert.ok(homeSrc.includes('<span class="fsm-badge" aria-hidden="true">SPECIAL</span>'), 'home: SPECIAL 배지 마크업');
  assert.ok(homeSrc.includes('side-mini-item${i === 0 ? \' is-lead\' : \'\'}'), 'home: 첫 기사 is-lead');
  assert.ok(homeSrc.includes('<span class="side-mini-thumb">${thumbHtml(a)}</span>'), 'home: 첫 기사 썸네일');
  const { feedSideCatBox } = await import('../src/views/home.mjs');
  const html = feedSideCatBox({
    cat: { slug: 'special', name: '기획·특집' },
    articles: [
      { id: 3, title: '[기획 ③] 세종, 국가를 다시 그리다', image: '/uploads/a.webp' },
      { id: 2, title: '[기획 ②] 세종, 국가를 다시 그리다', image: '/uploads/b.webp' },
      { id: 1, title: '[기획 ①] 세종, 국가를 다시 그리다', image: '/uploads/c.webp' },
    ],
  }, null, 3);
  assert.ok(html.includes('<h3><span class="fsm-badge" aria-hidden="true">SPECIAL</span><a href="/category/special">기획·특집</a></h3>'), '상자 머리 — SPECIAL 배지 + 카테고리 링크');
  assert.ok(/<li class="side-mini-item is-lead"><a href="\/article\/3"><span class="side-mini-thumb"><img [^>]*src="\/uploads\/a\.webp"/.test(html), '첫 기사 16:9 썸네일 1장');
  assert.equal((html.match(/<span class="side-mini-thumb">/g) || []).length, 1, '썸네일은 첫 기사만');
  assert.ok(html.includes('<li class="side-mini-item"><a href="/article/2"><span class="side-mini-title">[기획 ②] 세종, 국가를 다시 그리다</span></a></li>'), '2번째는 제목만');
  assert.ok(!html.includes('feed-card-thumb'), '큰 카드 판 아님');
}

console.log('PASS: v15.02 옅은 회색 판 분리 · 3px 포인트 바 · 시그니처 기획·특집(SPECIAL+16:9) · 판 간격 통일 · 서브면 통일 · 뉴스 4열 칼각 · style.css?v=77');
