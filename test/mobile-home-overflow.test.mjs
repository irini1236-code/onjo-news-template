// v14.63: 모바일(≤680px) 공개 홈 오른쪽 잘림 수정 — 상단 유틸 바 2줄(국기 줄 / 제보·광고문의·로그인 줄) · 헤드라인 아래 목록 카드 2열 그리드(가로 스크롤 제거) · 피드 유틸 바 줄바꿈
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../src/public/style.css', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../src/views/layout.mjs', import.meta.url), 'utf8');

// 캐시 버전 1 올림
assert.ok(layout.includes('/assets/style.css?v=76'));
assert.ok(!layout.includes('/assets/style.css?v=60'));

// 1) 상단 유틸 바(타입 A·B·C 공통 .topbar) — 모바일에서 높이 고정 해제 + 오른쪽 묶음이 줄바꿈하며 전체 폭 차지
assert.ok(/\.topbar-in \{ height: auto; min-height: 30px; gap: 0 8px; flex-wrap: wrap;/.test(css));
assert.ok(/\.hdr-magazine \.topbar-in \{ height: auto; \}/.test(css));
assert.ok(/\.topbar-right \{ flex: 1 1 100%; flex-wrap: wrap; justify-content: flex-end; gap: 0 12px; white-space: normal; min-width: 0; \}/.test(css));
// 국기 묶음은 자기 줄 전체(넓이가 모자라면 국기끼리도 줄바꿈), 링크는 잘리지 않게 nowrap + 최소 높이
assert.ok(/\.topbar-right > \.lang-switch \{ flex: 1 1 100%; flex-wrap: wrap; justify-content: flex-start; margin-right: 0; padding-right: 0; border-right: 0; \}/.test(css));
assert.ok(/\.topbar-right > a \{ display: inline-flex; align-items: center; min-height: 24px; white-space: nowrap; \}/.test(css));
// 기존 한 줄 고정(높이 30px) 규칙이 남아 있지 않음
assert.ok(!/  \.topbar-in \{ height: 30px; gap: 8px; \}/.test(css));

// 2) 헤드라인 아래 목록 카드(.roll-tabs, 타입 B) — 가로 스크롤 대신 2열 그리드 + min-width: 0 + 줄바꿈
assert.ok(/\.roll-tabs \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); height: auto; overflow: visible; gap: 6px; padding-bottom: 0; \}/.test(css));
assert.ok(/\.roll-tab \{ flex: none; min-width: 0;/.test(css));
assert.ok(/\.roll-tab:last-child:nth-child\(odd\) \{ grid-column: 1 \/ -1; \}/.test(css));
assert.ok(/\.roll-tab-body \{ min-width: 0; \}/.test(css));
assert.ok(/\.roll-tab-title \{ font-size: 13px; overflow-wrap: anywhere; word-break: keep-all; \}/.test(css));
assert.ok(/\.roll-tab-sub \{ overflow-wrap: anywhere; word-break: keep-all; \}/.test(css));
// 가로 스크롤(오른쪽 카드 잘림) 규칙 제거
assert.ok(!/\.roll-tabs \{[^}]*overflow-x: auto/.test(css));
assert.ok(!/\.roll-tab \{ flex: 0 0 200px/.test(css));

// 3) 타입 D 피드 유틸 바(.feed-utilbar) — 국기·최종편집 줄과 검색·제보·광고문의·로그인 줄을 각각 전체 폭으로 줄바꿈 허용
if (css.includes('.feed-utilbar-in')) {
  assert.ok(/\.feed-utilbar-left \{ flex: 1 1 100%; flex-wrap: wrap; gap: 2px 10px; \}/.test(css));
  assert.ok(/\.feed-utilbar-in \.feed-util \{ flex: 1 1 100%; flex-wrap: wrap; justify-content: flex-end; gap: 4px 7px; margin-left: 0; min-width: 0; \}/.test(css));
  assert.ok(/\.feed-utilbar-left \.lang-switch \{ flex-wrap: wrap; \}/.test(css));
}

// 4) 하단 제보 CTA 이메일 주소 — 좁은 폭에서 줄바꿈 허용(가로 넘침 방지)
if (css.includes('.home-band-side .report-cta-foot { justify-content: flex-start; }')) {
  assert.fail('report-cta-foot 모바일 규칙이 줄바꿈으로 갱신되지 않음');
}
if (css.includes('.home-band-side .report-cta-foot')) {
  assert.ok(/\.home-band-side \.report-cta-foot \{ justify-content: flex-start; flex-wrap: wrap; \}/.test(css));
  assert.ok(/\.home-band-side \.report-cta \.cta-mail \{ white-space: normal; overflow-wrap: anywhere; \}/.test(css));
}
console.log('PASS mobile-home-overflow');
