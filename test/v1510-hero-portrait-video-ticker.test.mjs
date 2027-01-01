// v15.10: 3곳 공통(시사픽 · 템플릿 · 굿뉴스365) —
//   ① 홈 히어로 세로·정사각형 사진 자동 감지 → 은은한 블러 배경(--hero-bg) + 원본 비율(object-fit: contain) · 가로 사진은 기존 cover
//   ② 통합 다크 영상판 롱폼 제목 1줄 말줄임(text-overflow: ellipsis) + video_wide↔video_shorts 사이 숨통(padding-bottom 18px · padding-top 16px)
//   ③ 최신 뉴스 티커 기사 제목 글씨 굵기 400 · 색 #334155 ('최신 뉴스' 브랜드 배지 유지)
//   ④ style.css?v=83
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { feedHome } from '../src/views/home.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const layoutSrc = read('src/views/layout.mjs');
const homeSrc = read('src/views/home.mjs');
const css = read('src/public/style.css');
const appJs = read('src/public/app.js');

/* ============================================================
 * 1) 버전 · CSS 가드
 * ============================================================ */
assert.ok(layoutSrc.includes('/assets/style.css?v=83'), 'layout: style.css?v=83');
assert.ok(!layoutSrc.includes('/assets/style.css?v=81'), 'layout: v81 제거');
assert.ok(css.includes('v15.10 — ① 홈 히어로 세로·정사각형 사진 자동 감지'), 'CSS: v15.10 블록');

// ① 히어로 세로·정사각형 — 4종 히어로 공통 블러 배경 + contain
for (const rule of [
  '.roll-slide.is-portrait::before,',
  '.fh-box.is-portrait .fh-photo::before,',
  '.hc-slide.is-portrait::before,',
  '.brief-lead-thumb.is-portrait::before {',
  'background-image: var(--hero-bg, none);',
  'background-size: cover;',
  'filter: blur(24px) brightness(.55);',
  'transform: scale(1.1);',
  '.roll-slide.is-portrait > img,',
  '.fh-box.is-portrait .fh-photo > img,',
  '.hc-slide.is-portrait > img,',
  '.brief-lead-thumb.is-portrait > img {',
  'object-fit: contain;',
  'object-position: center;',
]) assert.ok(css.includes(rule), 'CSS(히어로 세로 사진): ' + rule);
// 가로 사진은 기존 cover 그대로 — override 규칙이 원래 cover 규칙보다 뒤에 온다
assert.ok(css.includes('.roll-slide img { width: 100%; height: 100%; object-fit: cover; }'), 'CSS: 롤링 가로 cover 유지');
assert.ok(css.includes('.fh-photo img { width: 100%; height: 100%; object-fit: cover; transition: transform .9s var(--ease); }'), 'CSS: 피드 커버 가로 cover 유지');
assert.ok(css.includes('.hc-slide img { width: 100%; height: 100%; object-fit: cover; }'), 'CSS: 캐러셀 가로 cover 유지');
assert.ok(css.includes('.brief-lead-thumb img { width: 100%; height: 100%; object-fit: cover; transition: transform .6s var(--ease); }'), 'CSS: 브리핑 리드 가로 cover 유지');
assert.ok(css.lastIndexOf('.roll-slide.is-portrait::before,') > css.indexOf('.roll-slide img { width: 100%; height: 100%; object-fit: cover; }'), 'CSS: 세로 규칙이 롤링 cover 뒤');
assert.ok(css.lastIndexOf('.fh-box.is-portrait .fh-photo::before,') > css.indexOf('.fh-photo img { width: 100%; height: 100%; object-fit: cover; transition: transform .9s var(--ease); }'), 'CSS: 세로 규칙이 피드 cover 뒤');
assert.ok(css.lastIndexOf('.hc-slide.is-portrait::before,') > css.indexOf('.hc-slide img { width: 100%; height: 100%; object-fit: cover; }'), 'CSS: 세로 규칙이 캐러셀 cover 뒤');
assert.ok(css.lastIndexOf('.brief-lead-thumb.is-portrait::before {') > css.indexOf('.brief-lead-thumb img { width: 100%; height: 100%; object-fit: cover; transition: transform .6s var(--ease); }'), 'CSS: 세로 규칙이 브리핑 cover 뒤');

// ② 통합 다크 영상판 — 롱폼 제목 1줄 + … 말줄임 · 롱폼↔쇼츠 간격
assert.ok(css.includes('.home-feed .home-modules > .home-module[data-home-module="video_wide"] .video-wide .fv3-title {\n  display: block;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}'), 'CSS: 롱폼 제목 1줄 말줄임');
assert.ok(css.lastIndexOf('.home-feed .home-modules > .home-module[data-home-module="video_wide"] .video-wide .fv3-title {') > css.indexOf('.fv3-title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;'), 'CSS: 1줄 규칙이 2줄 clamp 규칙 뒤(덮음)');
assert.ok(css.includes('.home-feed .home-modules > .home-module[data-home-module="video_wide"]:has(+ .home-module[data-home-module="video_shorts"]) > .video-wide {\n  padding-bottom: 18px;\n}'), 'CSS: video_wide padding-bottom 18px');
assert.ok(css.includes('.home-feed .home-modules > .home-module[data-home-module="video_wide"] + .home-module[data-home-module="video_shorts"] > .feed-shorts {\n  padding-top: 16px;\n}'), 'CSS: video_shorts padding-top 16px');
assert.ok(css.lastIndexOf('padding-bottom: 18px;\n}') > css.indexOf('padding-bottom: 10px;\n}'), 'CSS: 18px 규칙이 v15.08 10px 뒤');
assert.ok(css.lastIndexOf('padding-top: 16px;\n}') > css.indexOf('padding: 4px 26px 16px;'), 'CSS: 16px 규칙이 v15.08 4px 뒤');

// ③ 최신 뉴스 티커 — 기사 제목 굵기 400 · #334155 · 브랜드 배지 유지
assert.ok(css.includes("사용자 지시 \"최신뉴스 글씨를 굵게 하지 마. 눈이 그곳으로만 가\""), 'CSS: v15.10 티커 주석');
assert.ok(css.includes('.ticker-thin .ticker-item { font-weight: 400; color: #334155; }'), 'CSS(티커): 시사픽 마퀴 400 · #334155');
assert.ok(css.includes('.ticker-thin .ticker-item .ticker-title { font-weight: 400; }'), 'CSS(티커): 시사픽 제목 400');
assert.ok(css.includes('.ticker-feed .ticker-v-item .ticker-title { font-weight: 400; color: #334155; }'), 'CSS(티커): 굿뉴스365 롤링 제목 400 · #334155');
assert.ok(css.lastIndexOf('.ticker-thin .ticker-item { font-weight: 400; color: #334155; }') > css.indexOf('.ticker-thin .ticker-item { height: 28px; font-size: 16.5px; font-weight: 600; color: #0b1220; }'), 'CSS(티커): 시사픽 400 규칙이 v15.05 600 뒤');
assert.ok(css.lastIndexOf('.ticker-feed .ticker-v-item .ticker-title { font-weight: 400; color: #334155; }') > css.indexOf('.ticker-feed .ticker-v-item .ticker-title { font-size: 17px; line-height: 29px; font-weight: 700; color: #0b1220; }'), 'CSS(티커): 굿뉴스365 400 규칙이 v15.05 700 뒤');
assert.ok(css.includes('.ticker-feed .ticker-label { height: 29px; padding: 0 12px; font-size: 15px; }') && css.includes('.ticker-thin .ticker-label { font-size: 15px; font-weight: 800; }'), 'CSS: 최신 뉴스 배지 강조 유지');

/* ============================================================
 * 2) app.js — 히어로 세로·정사각형 자동 감지
 * ============================================================ */
assert.ok(appJs.includes('initHeroPortrait'), 'app.js: 히어로 세로 감지 초기화');
assert.ok(appJs.includes("var HERO_IMG = '.mag-roll .roll-slide > img, .feed-hero .fh-box .fh-photo > img, .hero-carousel .hc-slide > img, .brief-lead-thumb > img';"), 'app.js: 4종 히어로 선택자');
assert.ok(appJs.includes('img.naturalHeight > img.naturalWidth * 0.9'), 'app.js: 세로·정사각형 판정(0.9)');
assert.ok(appJs.includes("slide.classList.toggle('is-portrait', portrait)"), 'app.js: is-portrait 클래스');
assert.ok(appJs.includes("slide.style.setProperty('--hero-bg', 'url(\"' + url + '\")')"), 'app.js: --hero-bg 블러 배경');
assert.ok(appJs.includes("img.complete && img.naturalWidth") && appJs.includes("img.addEventListener('load'"), 'app.js: 캐시·지연 로드 모두 처리');
assert.ok(appJs.includes("slide.style.removeProperty('--hero-bg')"), 'app.js: 가로 사진은 배경 변수 제거');

// app.js 선택자가 실제 홈 마크업(4종 히어로)과 맞는다 — 이미지가 컨테이너의 직접 자식
assert.ok(/class="roll-slide[^"]*"[\s\S]{0,220}?\$\{thumbHtml\(a, \{ eager: i === 0 \}\)\}/.test(homeSrc), '마크업: roll-slide > img (직접 자식)');
assert.ok(/class="hc-slide[^"]*"[\s\S]{0,220}?\$\{thumbHtml\(a, \{ eager: i === 0 \}\)\}/.test(homeSrc), '마크업: hc-slide > img (직접 자식)');
assert.ok(/class="fh-photo"[^>]*>\$\{thumbHtml\(lead, \{ eager: i === 0 \}\)\}/.test(homeSrc), '마크업: .fh-box .fh-photo > img (직접 자식)');
assert.ok(/class="brief-lead-thumb"[^>]*>\s*\$\{thumbHtml\(top, \{ eager: true \}\)\}/.test(homeSrc), '마크업: brief-lead-thumb > img (직접 자식)');

/* ============================================================
 * 3) feedHome 렌더 — video_wide(롱폼 1줄 제목) 바로 아래 video_shorts 인접 배치
 * ============================================================ */
const settings = { site_name: '테스트', site_url: 'https://example.com', email: 'news@example.com', home_video_section: '1' };
const wideVid = (id, title) => ({ id, title, article_type: 'video', video_orientation: 'wide', video_url: `https://www.youtube.com/watch?v=vid${id}`, image: '/uploads/x.jpg', category_name: '영상', published_at: '2026-12-30T00:00:00Z' });
const shortsVid = (id, title) => ({ id, title, article_type: 'video', video_orientation: 'shorts', video_url: `https://www.youtube.com/shorts/s${id}`, image: '/uploads/y.jpg', category_name: '영상', published_at: '2026-12-30T00:00:00Z' });
const d = {
  settings, banners: {}, tickerItems: [],
  editorial: { heroSlides: [], topNews: [] }, rankingList: [], photos: [], opinions: [], sections: [], regionSections: [],
  videosWide: [
    wideVid(11, '상유십이로 ‘대한민국 최고 충남’ 만들 것'),
    wideVid(12, '“행정수도특별법 즉각 제정하라”…충청권 민·관·정 한목소리'),
    wideVid(13, '조상호 세종시장 “한은 본점 온다면 준비 박차”'),
  ],
  videosShorts: [shortsVid(21, '쇼츠 하나'), shortsVid(22, '쇼츠 둘')],
  modules: [
    { type: 'video_wide', id: 'video_wide', on: true, opts: { count: 3 } },
    { type: 'video_shorts', id: 'video_shorts', on: true, opts: { count: 5 } },
  ],
};
const html = feedHome(d);
const iWide = html.indexOf('data-home-module="video_wide"');
const iShorts = html.indexOf('data-home-module="video_shorts"');
assert.ok(iWide >= 0 && iShorts > iWide, 'feedHome: video_wide 바로 아래 video_shorts 모듈');
assert.equal((html.match(/class="fv3-title"/g) || []).length, 3, 'feedHome: 롱폼 제목 3장 모두 .fv3-title (1줄 말줄임 대상)');
assert.ok(html.includes('<h3 class="fv3-title"><a href="/article/12">“행정수도특별법 즉각 제정하라”…충청권 민·관·정 한목소리</a></h3>'), 'feedHome: 긴 제목도 그대로 렌더(말줄임은 CSS)');
assert.ok(html.includes('class="feed-section feed-media video-section video-theater video-wide"'), 'feedHome: 통합 다크 영상판 클래스(.video-wide)');
assert.ok(html.includes('class="feed-section feed-shorts"'), 'feedHome: 쇼츠 판(.feed-shorts)');

console.log('PASS: v15.10 히어로 세로 사진 블러 배경+contain · 통합 다크 영상판 롱폼 1줄 말줄임 + 쇼츠 간격(18/16px) · 최신뉴스 티커 400 · style.css?v=83');
