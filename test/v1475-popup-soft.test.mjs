// v14.75: 홈 레이어 팝업 카드 부드럽게 — 24px 둥근 모서리 · 부드러운 그림자 · 딤 블러 · 페이드/스케일 인 · 알약 버튼
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderHomePopup } from '../src/views/home.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const layout = read('src/views/layout.mjs');
const home = read('src/views/home.mjs');
const pages = read('src/views/pages.mjs');

/* 0) 캐시 버스터 — 스타일시트 변경분이 새로 받아지도록 v68 */
assert.ok(layout.includes('/assets/style.css?v=71'), 'style.css?v=69');
assert.ok(!layout.includes('/assets/style.css?v=68'), 'old style v67 removed');

/* 1) 카드 — 24px 둥근 모서리 · overflow hidden · 부드럽고 깊은 2겹 그림자 · 페이드/스케일 인 */
const cardRule = css.match(/\.home-popup-card \{[^}]+\}/);
assert.ok(cardRule, '.home-popup-card rule');
assert.ok(cardRule[0].includes('border-radius: 24px'), 'card radius 24px');
assert.ok(cardRule[0].includes('overflow: hidden'), 'card overflow hidden');
assert.ok(cardRule[0].includes('box-shadow: 0 30px 80px -22px rgba(11, 18, 32, .5), 0 12px 30px -14px rgba(11, 18, 32, .22)'), 'card soft deep shadow');
assert.ok(cardRule[0].includes('animation: home-popup-card-in .38s var(--ease) both'), 'card fade/scale in');

/* 2) 딤 — 반투명 + 가벼운 블러(backdrop-filter 3px) + 페이드 인 */
const dimRule = css.match(/\.home-popup-dim \{[^}]+\}/);
assert.ok(dimRule, '.home-popup-dim rule');
assert.ok(dimRule[0].includes('backdrop-filter: blur(3px)'), 'dim blur');
assert.ok(dimRule[0].includes('-webkit-backdrop-filter: blur(3px)'), 'dim blur webkit');
assert.ok(dimRule[0].includes('animation: home-popup-dim-in .28s ease both'), 'dim fade in');

/* 3) 연하장 이미지 — 10px 여백 + 24px 상단 라운드 + 이미지 16px 라운드 */
const mediaRule = css.match(/\.home-popup-media \{[^}]+\}/);
assert.ok(mediaRule, '.home-popup-media rule');
assert.ok(mediaRule[0].includes('padding: 10px 10px 0'), 'media padding');
assert.ok(mediaRule[0].includes('border-radius: 24px 24px 0 0'), 'media top radius');
const mediaImgRule = css.match(/\.home-popup-media img, \.home-popup-media video \{[^}]+\}/);
assert.ok(mediaImgRule && mediaImgRule[0].includes('border-radius: 16px'), 'image radius 16px');
assert.ok(css.includes('.home-popup-link { display: block; line-height: 0; border-radius: 16px; overflow: hidden; }'), 'link radius');

/* 4) 하단 버튼 — 딱딱한 border-top 제거 · 알약형(999px) */
const footRule = css.match(/\.home-popup-foot \{[^}]+\}/);
assert.ok(footRule, '.home-popup-foot rule');
assert.ok(!footRule[0].includes('border-top'), 'no hard border-top');
const btnRule = css.match(/\.home-popup-foot button \{[^}]+\}/);
assert.ok(btnRule && btnRule[0].includes('border-radius: 999px'), 'pill buttons');
assert.ok(css.includes('.home-popup-foot .home-popup-close { font-weight: 700; color: var(--ink-2); background: #fff; box-shadow: inset 0 0 0 1px var(--line); }'), 'soft close button');

/* 5) 키프레임 — 페이드 인 · 살짝 내려오며 스케일 인 · prefers-reduced-motion 이면 끔 */
assert.ok(css.includes('@keyframes home-popup-dim-in { from { opacity: 0; } to { opacity: 1; } }'), 'dim keyframes');
assert.ok(css.includes('@keyframes home-popup-card-in { from { opacity: 0; transform: translateY(12px) scale(.96); } to { opacity: 1; transform: none; } }'), 'card keyframes');
assert.ok(css.includes('@media (prefers-reduced-motion: reduce) { .home-popup-dim, .home-popup-card { animation: none; } }'), 'reduced motion');

/* 5-1) z-index — iOS PWA 설치 안내(9100)·하단 설치 바(9000)보다 팝업이 위에 */
const popupRule = css.match(/\.home-popup \{[^}]+\}/);
const pwaCss = read('src/public/pwa.css');
assert.ok(popupRule && popupRule[0].includes('z-index: 9300'), 'popup z-index 9300');
assert.ok(pwaCss.includes('z-index: 9100') && pwaCss.includes('z-index: 9000'), 'pwa guide 9100 / bar 9000 below popup');

/* 6) 모바일 — 20px 라운드 · 알약 버튼 유지 */
assert.ok(css.includes('.home-popup-card, .home-popup-cards.is-two .home-popup-card { width: min(360px, 100%); border-radius: 20px; }'), 'mobile radius 20px');
assert.ok(css.includes('.home-popup-media { border-radius: 20px 20px 0 0; }'), 'mobile media radius');
assert.ok(css.includes('.home-popup-foot button { font-size: 14px; padding: 9px 14px; }'), 'mobile button padding');

/* 7) 홈(/)에만 — renderHomePopup 은 홈 렌더에서만 호출, 기사·목록 페이지엔 없음 */
assert.ok(home.includes('export function renderHomePopup(banners)'), 'renderHomePopup export');
assert.ok(home.includes('body += renderHomePopup(banners);'), 'home calls popup');
assert.ok(!pages.includes('renderHomePopup') && !pages.includes('home-popup'), 'no popup on article/list pages');

/* 8) 마크업 — 제목 alt · 오늘 하루 보지 않기 · 닫기(×) */
const html = renderHomePopup({
  popup: [{ id: 901, title: '2027년 새해 인사 (굿뉴스365)', position: 'popup', media_type: 'image', image: 'https://example.com/newyear.png', link_url: '', device: 'all' }],
});
assert.ok(html.includes('class="home-popup-card"') && html.includes('data-popup-id="901"'), 'popup card');
assert.ok(html.includes('alt="2027년 새해 인사 (굿뉴스365)"'), 'alt title');
assert.ok(html.includes('data-popup-today>오늘 하루 보지 않기</button>'), 'today button');
assert.ok(html.includes('data-popup-close') && html.includes('닫기 <span aria-hidden="true">×</span>'), 'close button');
assert.ok(html.includes('id="homePopup" role="dialog" aria-modal="true"') && html.includes(' hidden>'), 'dialog hidden by default');

console.log('v14.75 popup soft test OK');
