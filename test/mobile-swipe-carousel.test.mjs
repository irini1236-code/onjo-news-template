// v14.64: 모바일(≤680px) 홈 '굿뉴스TV'(영상) · '기획·특집' 가로 스와이프(캐러셀) — 세로 나열 대신 좌우로 넘기기
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../src/public/style.css', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../src/views/layout.mjs', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/public/app.js', import.meta.url), 'utf8');

// 캐시 버전 1 올림 (CSS · JS)
assert.ok(layout.includes('/assets/style.css?v=66'));
assert.ok(!layout.includes('/assets/style.css?v=61'));
assert.ok(layout.includes('/assets/app.js?v=22'));
assert.ok(!layout.includes('/assets/app.js?v=20'));

// 모바일 블록 안에서만 — PC 그리드 규칙은 그대로 남아 있음
const m = css.indexOf('/* v14.64:');
assert.ok(m > 0, 'v14.64 CSS block missing');
const block = css.slice(m);
assert.ok(block.startsWith('/* v14.64:') && block.trim().includes('@media (max-width: 680px)'));
// PC: 영상 3열 그리드 · 기획·특집 3열 그리드 그대로
assert.ok(css.includes('.product-never') === false);
assert.ok(/\.video-theater \.feed-video-grid3 \{ display: grid; grid-template-columns: repeat\(var\(--vt-cols, 3\), minmax\(0, 1fr\)\); gap: 22px 20px; \}/.test(css));
assert.ok(/\.feed-cat-grid \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); gap: 34px 26px; \}/.test(css));

// 1) 영상(굿뉴스TV): 가로 스와이프 · 스냅 · 스크롤바 숨김 · 카드 85% · 숨김 카드도 스와이프 대상으로 노출
assert.ok(block.includes('.video-theater .feed-video-grid3 { display: flex; flex-wrap: nowrap; grid-template-columns: none; gap: 12px; overflow-x: auto; scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch; scrollbar-width: none; -ms-overflow-style: none; padding: 2px 2px 6px; }'));
assert.ok(block.includes('.video-theater .feed-video-grid3::-webkit-scrollbar { display: none; }'));
assert.ok(block.includes('.video-theater .feed-video-grid3 > [data-vb-card] { flex: 0 0 85%; width: 85%; max-width: 85%; min-width: 0; scroll-snap-align: start; }'));
assert.ok(block.includes('.video-theater .feed-video-grid3 > [data-vb-card][hidden] { display: block !important; }'));

// 2) 기획·특집(data-cat="special"): 가로 스와이프 · 스냅 · 스크롤바 숨김 · 카드 85%
assert.ok(block.includes('.feed-cat[data-cat="special"] .feed-cat-grid { display: flex; flex-wrap: nowrap; grid-template-columns: none; gap: 12px; overflow-x: auto; scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch; scrollbar-width: none; -ms-overflow-style: none; padding: 2px 2px 6px; }'));
assert.ok(block.includes('.feed-cat[data-cat="special"] .feed-cat-grid::-webkit-scrollbar { display: none; }'));
assert.ok(block.includes('.feed-cat[data-cat="special"] .feed-cat-grid > .feed-card { flex: 0 0 85%; width: 85%; max-width: 85%; min-width: 0; scroll-snap-align: start; grid-column: auto; }'));

// 3) app.js: 모바일에서는 ‹ › 단추가 페이지 전환 대신 스크롤 컨테이너를 카드 한 장씩 넘김
assert.ok(app.includes("window.matchMedia('(max-width: 680px)').matches"));
assert.ok(app.includes('board.scrollBy({ left: -cardStep()'));
assert.ok(app.includes('board.scrollBy({ left: cardStep()'));
assert.ok(app.includes('board.addEventListener(\'scroll\', syncNav'));
// PC 페이지 전환 로직은 그대로
assert.ok(app.includes('go(page - 1, -1)'));
assert.ok(app.includes('go(page + 1, 1)'));
console.log('PASS mobile-swipe-carousel');
