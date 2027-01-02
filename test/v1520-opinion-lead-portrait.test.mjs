// v15.20: 홈 '| 오피니언' 대표 인물 사진 — 사진 틀 크기는 그대로 · 세로·정사각형이면 은은한 블러 배경 + 원본 비율(contain) (3곳 공통 템플릿 원본)
//   굿뉴스365 홈 '| 오피니언' 기자수첩 대표 증명사진(450×600)이 16:10 틀에 cover 로 잘려 턱·어깨가 잘리던 문제.
//   v15.11 시사픽 '| 오피니언'(이명우 칼럼)과 같은 방식(app.js .is-portrait + --op-bg · ::before blur · img contain)을
//   onjo-news-template 원본에 심어 굿뉴스365 · 시사픽 모두 어떤 인물/증명사진이 올라와도 얼굴·어깨가 다 보이게 한다.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const appJs = read('src/public/app.js');
const layout = read('src/views/layout.mjs');

/* 1) 캐시 버스터 — style.css(?v=87 이상) · app.js ?v=23 (immutable 장기 캐시라 반드시 올린다) */
assert.ok(layout.includes('/assets/app.js?v=23'), 'layout: app.js?v=23');
const sv = /\/assets\/style\.css\?v=(\d+)/.exec(layout);
assert.ok(sv && Number(sv[1]) >= 87, 'layout: style.css?v=87 이상 (현재 ' + (sv && sv[1]) + ')');
assert.ok(!layout.includes('/assets/app.js?v=22'), 'layout: app.js?v=22 제거');

/* 2) CSS ① 굿뉴스365(D타입) 홈 '| 오피니언' 칸 대표 사진 — 16:10 틀 유지 */
assert.ok(css.includes('.feed-local-col.is-opinion .feed-local-lead .feed-card-thumb,\n.feed-local-col[data-region="opinion"] .feed-local-lead .feed-card-thumb { position: relative; overflow: hidden; background: #F1F5F9; }'), '오피니언 칸 대표 사진 상자 #F1F5F9');
assert.ok(css.includes(".feed-local-col.is-opinion .feed-local-lead .feed-card-thumb.is-portrait::before,\n.feed-local-col[data-region=\"opinion\"] .feed-local-lead .feed-card-thumb.is-portrait::before { content: ''; position: absolute; inset: 0; background-image: var(--op-bg, none); background-position: center; background-size: cover; background-repeat: no-repeat; filter: blur(20px) brightness(.72); transform: scale(1.14); pointer-events: none; }"), '은은한 블러 배경');
assert.ok(css.includes('.feed-local-col.is-opinion .feed-local-lead .feed-card-thumb.is-portrait > img,\n.feed-local-col[data-region="opinion"] .feed-local-lead .feed-card-thumb.is-portrait > img { object-fit: contain; object-position: center; }'), '원본 비율 contain + 가운데');
// 기존 규칙(가로 사진은 cover 그대로 · 틀 크기 그대로) 유지
assert.ok(css.includes('.feed-local-lead .feed-card-thumb { width: 100%; height: auto; aspect-ratio: 16/10; border-radius: 14px; }'), '16:10 틀 그대로');
assert.ok(css.includes('.home-feed .feed-local-col.is-opinion .feed-local-lead .feed-card-thumb,\n.home-feed .feed-local-col[data-region="opinion"] .feed-local-lead .feed-card-thumb { flex: none; width: 100%; height: auto; aspect-ratio: 16 / 10; border-radius: 14px; }'), '홈 4열 16:10 틀 그대로');
assert.ok(css.includes('object-fit: cover; object-position: center 20%; }'), '가로 사진은 기존 cover 그대로');
assert.ok(css.indexOf('.feed-card-thumb.is-portrait::before') > css.indexOf('.feed-local-lead .feed-card-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%; }'), 'v15.20 규칙은 기존 대표 사진 규칙 뒤에 온다');

/* 3) CSS ② 시사픽(B타입) 홈 '| 오피니언' 판 대표 필자 사진 — v15.11 규칙을 템플릿 원본에도 포함 */
assert.ok(css.includes('.home-magazine .mag-side .opinion-panel .op-thumb { position: relative; overflow: hidden; background: #F1F5F9; }'), '시사픽 오피니언 판 사진 상자');
assert.ok(css.includes(".home-magazine .mag-side .opinion-panel .op-thumb.is-portrait::before { content: ''; position: absolute; inset: 0; background-image: var(--op-bg, none); background-position: center; background-size: cover; background-repeat: no-repeat; filter: blur(20px) brightness(.72); transform: scale(1.14); pointer-events: none; }"), '시사픽 은은한 블러 배경');
assert.ok(css.includes('.home-magazine .mag-side .opinion-panel .op-thumb.is-portrait > img { position: relative; z-index: 1; object-fit: contain; object-position: center; }'), '시사픽 원본 비율 contain + 가운데');
assert.ok(css.includes('.home-magazine .mag-side .opinion-panel .op-thumb.is-portrait::before'), '시사픽 규칙 존재');

/* 4) JS — 대표 사진이 세로·정사각형(naturalHeight > naturalWidth * 0.9)이면 사진 상자에 .is-portrait + --op-bg */
assert.ok(appJs.includes('initOpinionLeadPortrait'), '대표 사진 비율 감지 스크립트');
assert.ok(appJs.includes(".feed-local-col.is-opinion .feed-local-lead .feed-card-thumb > img"), '대상 ① 굿뉴스365 오피니언 칸 대표 사진');
assert.ok(appJs.includes(".feed-local-col[data-region=\"opinion\"] .feed-local-lead .feed-card-thumb > img"), '대상 ① data-region="opinion" 변형');
assert.ok(appJs.includes(".home-magazine .mag-side .opinion-panel .op-thumb > img"), '대상 ② 시사픽 오피니언 판 대표 사진');
assert.ok(appJs.includes("img.closest('.feed-card-thumb, .op-thumb')"), '사진 상자 찾기');
assert.ok(appJs.includes("box.classList.toggle('is-portrait', portrait)"), '.is-portrait 토글');
assert.ok(appJs.includes("box.style.setProperty('--op-bg', 'url(\"' + url + '\")')"), '같은 사진을 블러 배경으로');
assert.ok(appJs.includes('img.naturalHeight > img.naturalWidth * 0.9'), '세로·정사각형 판별 기준(v15.10 히어로와 동일)');

/* 5) 마크업 — 감지 대상 클래스가 실제 HTML 에 있다 */
const homePath = new URL('../src/views/home.mjs', import.meta.url);
if (existsSync(homePath)) {
  const home = readFileSync(homePath, 'utf8');
  if (home.includes('feed-local-col')) {
    assert.ok(home.includes("feed-local-col${isOpinionCol(child.cat) ? ' is-opinion' : ''}"), 'home: 오피니언 칸 is-opinion');
    assert.ok(home.includes('<a class="feed-card-thumb" href="/article/${lead.id}" aria-label="${esc(truncate(lead.title, 40))}">${thumbHtml(lead)}${typeBadge(lead)}</a>'), 'home: 대표 사진은 .feed-card-thumb > img');
  }
}
if (layout.includes('opinion-panel')) {
  assert.ok(layout.includes('<span class="op-thumb">${thumbHtml(lead)}</span>'), 'layout: 시사픽 오피니언 판 대표 사진 .op-thumb > img');
}

console.log('PASS: v15.20 홈 | 오피니언 대표 인물 사진 — 틀 유지 · 블러 배경 + object-fit: contain (3곳 공통)');
