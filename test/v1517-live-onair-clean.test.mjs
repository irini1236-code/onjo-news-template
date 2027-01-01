// v15.17: 📡 LIVE ON AIR 중복 점 제거 · 간격 정리 (양사 공통)
//  · v15.16 검수에서 “빨간 점이 파동 점 · 와이파이 가운데 점 · 앞의 🔴 이모지로 3개 겹쳐 보인다”고 한 문제를 고친다.
//  · 유지: 파동 링(@keyframes live-ring) + 전파 물결(@keyframes live-wave) 애니메이션.
//  · 수정: 점은 딱 1개(전파 물결 SVG 가운데 점) — 파동 링 2겹이 바로 그 가운데 점 중심에서 퍼져 나간다(1세트).
//          별도 빨간 도트(.live-dot)와 배지 글씨 앞 🔴 이모지를 없앤다. 글씨와 아이콘 사이 gap 12px.
//  · OFF 상태의 정적 회색 점(관리자)은 애니메이션이 없는 별개 표시라 그대로 둔다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveWavesSvg } from '../src/live.mjs';
import { liveBannerHtml } from '../src/views/home.mjs';
import { liveSettingsCard } from '../src/views/admin.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const acss = read('src/public/admin.css');

const onSettings = {
  live_enabled: '1',
  live_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  live_title: '현장 생중계',
  live_started_at: new Date().toISOString(),
  live_auto_off_hours: '2',
};
const homeOn = liveBannerHtml(onSettings);
const adminOn = liveSettingsCard({ settings: onSettings, csrf: 't' });

/* ---------------- ① 아이콘 1세트 = 점 1개 + 링 2겹 + 아크 3겹 ---------------- */
const svg = liveWavesSvg();
assert.equal((svg.match(/<circle /g) || []).length, 3, '원은 딱 3개 — 링 2겹 + 가운데 점 1개');
assert.equal((svg.match(/class="live-wave-core"/g) || []).length, 1, '가운데 점은 1개만');
assert.equal((svg.match(/live-wave-ring-\d/g) || []).length, 2, '파동 링 2겹');
assert.ok(svg.indexOf('live-wave-ring-1') < svg.indexOf('live-wave-core') && svg.indexOf('live-wave-ring-2') < svg.indexOf('live-wave-core'), '링은 가운데 점 뒤에 그려져 점을 가리지 않는다');
const radii = [...svg.matchAll(/<circle [^>]*r="([\d.]+)"/g)].map((m) => Number(m[1]));
assert.deepEqual(radii, [2.6, 2.6, 2.6], '링·가운데 점 모두 같은 반지름(같은 중심에서 시작)');
assert.ok(svg.includes('cx="12" cy="12"') && (svg.match(/cx="12" cy="12"/g) || []).length === 3, '세 원 모두 중심 (12,12) — 한 세트로 겹쳐 보인다');

/* ---------------- ② 중복 점 0 — 별도 도트·🔴 이모지 없음 ---------------- */
assert.equal((homeOn.match(/class="live-dot"/g) || []).length, 0, '홈 LIVE 배너 — 별도 빨간 도트(.live-dot) 0개');
assert.equal(homeOn.includes('🔴'), false, '홈 LIVE 배너 — 🔴 이모지 없음');
assert.equal((homeOn.match(/class="live-waves"/g) || []).length, 2, '홈 — 슬림 띠 + 카드 헤드 아이콘 각 1개(총 2)');
assert.equal((homeOn.match(/>LIVE 생중계 중</g) || []).length, 2, '홈 — 배지 글씨 2곳');
assert.equal((adminOn.match(/class="live-dot"/g) || []).length, 0, '관리자 ON — 별도 빨간 도트 0개');
const onBadge = (adminOn.match(/<span class="live-state is-on"[^>]*>[\s\S]*?<\/span>/) || [''])[0];
assert.ok(onBadge && onBadge.includes('방송 중 · 자동 종료') && !onBadge.includes('🔴'), '관리자 ON 상태 배지 — 🔴 없이 아이콘 + 글씨');
const onAir = (adminOn.match(/<span class="live-onair"[^>]*>[\s\S]*?<\/span>/) || [''])[0];
assert.ok(onAir && onAir.includes('ON AIR') && !onAir.includes('🔴') && (onAir.match(/<circle /g) || []).length === 3, '관리자 [ON AIR] — 점 1개 + 링 2겹 + 아크, 이모지 없음');

/* ---------------- ③ 링 확산 반경 — 아이콘 밖(글씨·아크 바깥)으로 나가지 않는다 ---------------- */
const ringKf = (css.match(/@keyframes live-ring\s*\{[^}]*\}[^}]*\}/) || [''])[0];
const maxScale = Number((ringKf.match(/transform: scale\(([\d.]+)\); opacity: 0/) || [])[1]);
assert.ok(maxScale > 1 && maxScale <= 2, `링 최대 배율 1~2 (${maxScale})`);
assert.ok(2.6 * maxScale < 5.1, '링 최대 반지름(2.6×배율) < 안쪽 호 반지름 5.1 — 두 번째 아크·글씨를 건드리지 않는다');
assert.ok(css.includes('.live-waves .live-wave-ring { fill: currentColor; transform-box: fill-box; transform-origin: center;'), '공개 — 링 변환 기준이 SVG 가운데 점 중심');
assert.ok(acss.includes('.live-waves .live-wave-ring { fill: currentColor; transform-box: fill-box; transform-origin: center;'), '관리자 — 링 변환 기준이 SVG 가운데 점 중심');
assert.equal((css.match(/@keyframes live-ring/g) || []).length, 1, '공개 @keyframes live-ring 1개');
assert.equal((acss.match(/@keyframes live-ring/g) || []).length, 1, '관리자 @keyframes live-ring 1개');

/* ---------------- ④ 간격 — 아이콘과 글씨 사이 넉넉한 gap 12px ---------------- */
const badgeRule = (css.match(/^\.live-badge\s*\{[^}]*\}/m) || [''])[0];
assert.ok(badgeRule.includes('gap: 12px') && badgeRule.includes('display: inline-flex') && badgeRule.includes('align-items: center'), '공개 배지 — gap 12px');
const stateRule = (acss.match(/^\.live-state\s*\{[^}]*\}/m) || [''])[0];
assert.ok(stateRule.includes('gap: 12px') && stateRule.includes('display: inline-flex'), '관리자 상태 배지 — gap 12px');
const onairRule = (acss.match(/^\.live-onair\s*\{[^}]*\}/m) || [''])[0];
assert.ok(onairRule.includes('gap: 12px'), '관리자 [ON AIR] — gap 12px');
assert.ok(css.includes('.live-waves { display: inline-block; flex: none; width: 18px; height: 18px;'), '공개 아이콘 18px(한 세트라 16→18 확대)');
assert.ok(acss.includes('.live-waves { display: inline-block; flex: none; width: 18px; height: 18px;'), '관리자 아이콘 18px');

/* ---------------- ⑤ 남은 중복 규칙 없음 · 애니메이션 유지 · reduced-motion ---------------- */
assert.equal(css.includes('.live-badge .live-dot'), false, '공개 CSS — .live-badge .live-dot 잔여 규칙 없음');
assert.ok(!/\.live-(?:state\.is-on|onair) \.live-dot/.test(acss), '관리자 CSS — ON·ON AIR 에 .live-dot 연동 규칙 없음');
assert.ok(css.includes('.live-waves .live-wave-ring-2 { animation-delay: .8s; }') && acss.includes('.live-waves .live-wave-ring-2 { animation-delay: .8s; }'), '링 2겹 엇박자(.8s) 유지');
assert.ok(css.includes('@keyframes live-wave { 0%, 55%, 100% { opacity: .22; } 18%, 36% { opacity: 1; } }'), '전파 물결 @keyframes live-wave 유지(공개)');
assert.ok(acss.includes('@keyframes live-wave { 0%, 55%, 100% { opacity: .22; } 18%, 36% { opacity: 1; } }'), '전파 물결 @keyframes live-wave 유지(관리자)');
assert.ok(css.includes('@media (prefers-reduced-motion: reduce) {\n  .live-waves .live-wave-ring { animation: none; opacity: 0; }\n  .live-waves .live-wave { animation: none; opacity: 1; }\n}'), '공개 reduced-motion — 링 정지(투명)·아크 정지');
assert.ok(acss.includes('@media (prefers-reduced-motion: reduce) {\n  .live-waves .live-wave-ring { animation: none; opacity: 0; }\n  .live-waves .live-wave { animation: none; opacity: 1; }\n}'), '관리자 reduced-motion — 링 정지(투명)·아크 정지');

console.log('PASS: v15.17 LIVE ON AIR 중복 점 제거 — 전파 물결 아이콘 1세트(점 1 + 링 2겹 + 아크 3겹) · 🔴 이모지·별도 도트 0 · gap 12px · reduced-motion');
