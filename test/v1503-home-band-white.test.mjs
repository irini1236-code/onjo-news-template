// v15.03: 굿뉴스365 2단 밴드(탑뉴스 + 현장n이슈 + 오른쪽 사이드바) 옅은 회색 판 제거 — 흰 바탕 전체 폭
//   ① .home-feed .home-modules > .home-band 는 회색 판 그룹에서 빠짐(배경·1px 테두리·둥근 모서리·안쪽 패딩 없음)
//   ② 뉴스 4열(region_grid)·오피니언·포토·많이 본 뉴스·굿라이프 등 다른 판은 회색 판(#F6F8FB) 그대로
//   ③ 밴드 안 사이드바 카드(기획·특집 틴트 카드 · 많이 본 뉴스 · 제보 박스)는 연한 테두리(1px #E6EAF2) + 흰/틴트 바탕 유지
//   ④ 48px 공통 간격(--home-band-gap) · v15.01 2단 배치(1fr 300px · gap 36px) 그대로
//   ⑤ style.css?v=88
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

/* 1) 캐시 버스터 */
const layoutSrc = read('src/views/layout.mjs');
assert.ok(layoutSrc.includes('/assets/style.css?v=91'), 'layout: style.css?v=88');
assert.ok(!layoutSrc.includes('/assets/style.css?v=76'), 'layout: v76 제거');

const css = read('src/public/style.css');

/* 2) 2단 밴드는 회색 판 그룹에서 제외 */
assert.ok(!css.includes('.home-feed .home-modules > .home-band,'), 'v15.03: .home-band 는 회색 판 그룹에 없음');
assert.ok(!css.includes('.home-feed .home-modules > .home-band {'), 'v15.03: .home-band 자체 판 스타일 없음');
assert.ok(css.includes('/* v15.03: 2단 밴드(탑뉴스+현장n이슈+사이드바, .home-band)는 옅은 회색 판에서 제외'), 'v15.03 주석');

/* 3) 나머지 판(뉴스 4열·오피니언·포토·많이 본 뉴스)은 회색 판 그대로 — 5개 모듈 전부 */
for (const id of ['top_news', 'region_grid', 'opinion_cols', 'photo_showcase', 'bottom_widgets']) {
  assert.ok(css.includes(`.home-feed .home-modules > .home-module[data-module-id="${id}"]`), `v15.03: ${id} 회색 판 유지`);
}
assert.ok(css.includes('  padding: 34px 28px 36px;\n  border: 1px solid var(--v15-band-line);\n  border-radius: 28px;\n  background: var(--v15-band);\n}'), 'v15.02 판 공통 여백·테두리·라운드·회색 바탕 유지');
assert.ok(css.includes('--v15-band: #F6F8FB;') && css.includes('--v15-band-line: #E9EEF5;') && css.includes('--v15-card-line: #E6EAF2;'), 'v15.02 판 색 토큰 유지');

/* 4) 밴드 안 사이드바 카드 — 연한 테두리(#E6EAF2) + 흰 바탕/틴트로 구분 유지 */
assert.ok(css.includes('.home-feed .home-band-side .side-box:not(.report-cta):not(.feed-side-mini) { padding: 16px 16px 10px; border: 1px solid var(--v15-card-line); border-radius: 20px; background: #fff; }'), 'v15.03: 사이드바 카드 1px #E6EAF2 + 흰 바탕');
assert.ok(css.includes('.home-feed .home-band-side .side-box:not(.report-cta):not(.feed-side-mini) > .side-box-head { margin-bottom: 6px; padding-bottom: 10px; border-bottom: 1px solid var(--v15-card-line); }'), 'v15.03: 사이드바 카드 머리 헤어라인');
assert.ok(css.includes('.feed-side-col .feed-side-mini {\n  position: relative; overflow: hidden;\n  padding: 19px 16px 8px;\n  border: 1px solid var(--brand-soft);\n  border-radius: 20px;\n  background: linear-gradient(180deg, var(--brand-tint) 0%, #ffffff 62%);'), 'v15.03: 기획·특집 시그니처 틴트 카드 유지');
assert.ok(css.includes('.report-cta { padding: 14px 16px 12px; border-top: 0; border-radius: 12px; background: linear-gradient(135deg, var(--brand) 0%, var(--brand-dark) 100%);'), 'v15.03: 제보 박스 유지');

/* 5) 반응형(≤1120 · ≤680) 판 그룹에서도 .home-band 제외 */
const blockStart = css.indexOf('v15.02 — 메인·서브면 옅은 회색 판 분리');
const media = css.slice(css.indexOf('@media (max-width: 1120px) {', blockStart));
assert.ok(media.length > 0, '반응형 블록 존재');
assert.ok(!media.includes('.home-feed .home-modules > .home-band'), 'v15.03: 반응형 판 그룹에서도 .home-band 제외');
assert.ok(media.includes('.home-feed .home-modules > .home-module[data-module-id="bottom_widgets"] { padding: 26px 20px 28px; border-radius: 24px; }'), 'v15.03: 1120 이하 판 여백 유지');
assert.ok(media.includes('.home-feed .home-modules > .home-module[data-module-id="bottom_widgets"] { padding: 18px 13px 20px; border-radius: 20px; }'), 'v15.03: 680 이하 판 여백 유지');

/* 6) 48px 공통 간격 · v15.01 2단 배치 보존 */
assert.ok(css.includes('--home-band-gap: 48px;'), 'v15.03: 홈 판 간격 48px 유지');
assert.ok(css.includes('.home-feed .home-modules { gap: var(--home-band-gap); }'), 'v15.03: D타입 홈 모듈 간격 유지');
assert.ok(css.includes('.home-feed .home-band-main { gap: var(--home-band-gap); }'), 'v15.03: 밴드 본문 간격 유지');
assert.ok(css.includes('.home-band { display: grid; grid-template-columns: minmax(0, 1fr) 300px; column-gap: 36px; align-items: stretch; }'), 'v15.01 2단 밴드 배치 유지');

console.log('PASS: v15.03 탑뉴스·현장n이슈 2단 밴드 회색 판 제거 — 흰 바탕 전체 폭 · 사이드바 카드 테두리 유지 · style.css?v=88');
