// v15.16: 📡 🔴 LIVE ON AIR — 방송 중 파동 링 + 와이파이/전파 물결 애니메이션 (양사 공통)
//  · 홈 독자용 LIVE 배너(펼친 카드 + 모바일 슬림 1줄 띠)의 빨간 도트에 바깥으로 퍼지는 파동 링(1.6s infinite)
//    + 인라인 SVG 방송 전파 아이콘(안쪽 호 → 바깥 호 순차 점멸 @keyframes live-wave).
//  · 관리자 LIVE 카드: live_enabled==='1'(ON)일 때만 같은 파동 링 + 전파 물결 + [ON AIR] 배지가 살아 움직이고,
//    OFF 일 때는 정적 회색 점 · 애니메이션 0.
//  · prefers-reduced-motion: reduce 에서 정지 · transform/opacity GPU 속성만 사용 · 글씨와 아이콘 사이 gap 10px.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveWavesSvg, liveView } from '../src/live.mjs';
import { liveBannerHtml } from '../src/views/home.mjs';
import { liveSettingsCard } from '../src/views/admin.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const liveSrc = read('src/live.mjs');
const homeSrc = read('src/views/home.mjs');
const adminSrc = read('src/views/admin.mjs');
const css = read('src/public/style.css');
const acss = read('src/public/admin.css');
const layoutSrc = read('src/views/layout.mjs');

/* ---------------- ① 전파 물결 SVG 헬퍼 ---------------- */
const svg = liveWavesSvg();
assert.ok(svg.startsWith('<svg class="live-waves" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'), 'inline SVG · 장식(aria-hidden)');
assert.ok(svg.includes('class="live-wave-core"') && svg.includes('cx="12" cy="12"'), '가운데 점');
for (const k of ['live-wave-1', 'live-wave-2', 'live-wave-3']) assert.ok(svg.includes(k), '아크 3겹 ' + k);
assert.equal((svg.match(/<path /g) || []).length, 3, '좌우 아크 3쌍(안쪽·중간·바깥쪽)');
assert.equal((svg.match(/M[\d.]+ [\d.]+a/g) || []).length, 6, '좌우 대칭 6개 호');
assert.ok(liveWavesSvg('big').includes('class="live-waves big"'), '추가 클래스 지원');
assert.ok(liveSrc.includes('export function liveWavesSvg'), 'live.mjs 공용 헬퍼');

/* ---------------- ② 홈 LIVE 배너(ON) — 펼친 카드 + 모바일 슬림 띠 모두 ---------------- */
assert.ok(homeSrc.includes("import { liveView, liveWavesSvg } from '../live.mjs'"), 'home.mjs 헬퍼 import');
const onSettings = {
  live_enabled: '1',
  live_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  live_title: '현장 생중계',
  live_started_at: new Date().toISOString(),
  live_auto_off_hours: '2',
};
assert.ok(liveView(onSettings), 'ON 상태 liveView');
const homeOn = liveBannerHtml(onSettings);
// 슬림 띠 + 펼친 카드 헤드, 두 배지 모두 도트 → 전파 아이콘 → 글씨 순서
const badgeRe = /<span class="live-badge"><span class="live-dot" aria-hidden="true"><\/span><svg class="live-waves"[\s\S]*?<\/svg>🔴 LIVE 생중계 중<\/span>/g;
assert.equal((homeOn.match(badgeRe) || []).length, 2, '배지 2곳(슬림 띠 + 카드 헤드) 모두 도트 + 전파 아이콘 + 글씨');
assert.ok(homeOn.includes('data-live-banner') && homeOn.includes('live-bar') && homeOn.includes('live-head'), '기존 배너 구조 보존');
// OFF — 홈 HTML 0바이트(흔적 0) · 애니메이션 마크업 없음
assert.equal(liveBannerHtml({ ...onSettings, live_enabled: '0' }), '', 'OFF → 홈 배너 0바이트');
assert.equal(liveBannerHtml({ ...onSettings, live_started_at: new Date(Date.now() - 3 * 3600_000).toISOString() }), '', '타이머 만료 → 0바이트');

/* ---------------- ③ 관리자 LIVE 카드 — ON 만 애니메이션, OFF 는 정적 회색 점 ---------------- */
const adminOn = liveSettingsCard({ settings: onSettings, csrf: 't' });
assert.ok(adminOn.includes('data-live-on="1"'), 'ON 카드');
assert.ok(adminOn.includes('<span class="live-state is-on" data-live-state><span class="live-dot" aria-hidden="true"></span><svg class="live-waves"'), 'ON 배지 — 도트 + 전파 아이콘');
assert.ok(adminOn.includes('🔴 방송 중 · 자동 종료'), 'ON 배지 문구 보존');
assert.ok(adminOn.includes('class="live-onair" data-live-onair') && adminOn.includes('ON AIR'), '버튼 옆 [ON AIR] 배지');
assert.ok(adminOn.includes('<span class="live-dot" aria-hidden="true"></span><svg class="live-waves"') && adminOn.includes('live-onair'), 'ON AIR 배지에도 파동 링 도트 + 전파 아이콘');
assert.equal((adminOn.match(/class="live-waves"/g) || []).length, 2, 'ON 상태 — 배지 + ON AIR 2곳');
assert.ok(adminOn.includes('live-btn-off') && adminOn.includes('LIVE OFF'), 'OFF 버튼 보존');
assert.equal((adminOn.match(/class="live-onair"/g) || []).length, 1, 'ON AIR 배지는 1개');

const adminOff = liveSettingsCard({ settings: { ...onSettings, live_enabled: '0' }, csrf: 't' });
assert.ok(adminOff.includes('data-live-on="0"'), 'OFF 카드');
assert.ok(adminOff.includes('<span class="live-state is-off" data-live-state><span class="live-dot" aria-hidden="true"></span>꺼짐</span>'), 'OFF — 정적 회색 점 + 꺼짐');
assert.ok(!adminOff.includes('live-onair') && !adminOff.includes('live-waves'), 'OFF — ON AIR·전파 아이콘 렌더 안 함(애니메이션 0)');
assert.ok(adminOff.includes('live-btn-on') && adminOff.includes('🔴 LIVE ON'), 'LIVE ON 버튼 보존');
const adminExpired = liveSettingsCard({ settings: { ...onSettings, live_enabled: '1', live_started_at: new Date(Date.now() - 3 * 3600_000).toISOString() }, csrf: 't' });
assert.ok(adminExpired.includes('data-live-on="0"') && adminExpired.includes('자동 종료 시간이 지나 홈에서 숨김') && adminExpired.includes('is-off'), '만료 — OFF(정적) 표시');
assert.ok(!adminExpired.includes('live-onair') && !adminExpired.includes('live-waves'), '만료 — 애니메이션 없음');

/* ---------------- ④ 공개 CSS — 파동 링 · 전파 물결 · reduced-motion · 간격 ---------------- */
const badgeRule = (css.match(/^\.live-badge\s*\{[^}]*\}/m) || [''])[0];
assert.ok(badgeRule.includes('gap: 10px'), '배지 글씨·아이콘 사이 gap 10px');
assert.ok(css.includes('.live-badge .live-dot::before, .live-badge .live-dot::after'), '파동 링 의사요소 2겹');
assert.ok(/\.live-badge \.live-dot::before, \.live-badge \.live-dot::after \{[^}]*animation: live-ring 1\.6s[^}]*infinite/.test(css), '파동 링 1.6s infinite');
assert.ok(css.includes('.live-badge .live-dot::before { animation-delay: .8s; }'), '링 2겹 엇박자');
const ringKf = (css.match(/@keyframes live-ring\s*\{[^}]*\}[^}]*\}/) || [''])[0];
assert.ok(ringKf.length > 0, '@keyframes live-ring');
assert.ok(ringKf.includes('transform: scale(1)') && ringKf.includes('transform: scale(3)') && ringKf.includes('opacity: 0'), '링 — scale/opacity 확산');
assert.ok(!/left:|top:|width:|height:/.test(ringKf), 'GPU 속성(transform/opacity)만 사용');
assert.ok(css.includes('.live-waves .live-wave-1 { animation: live-wave 1.6s ease-in-out infinite; }'), '안쪽 호');
assert.ok(css.includes('.live-waves .live-wave-2 { animation: live-wave 1.6s ease-in-out -1.38s infinite; }') && css.includes('.live-waves .live-wave-3 { animation: live-wave 1.6s ease-in-out -1.16s infinite; }'), '중간·바깥 호 순차 점멸');
assert.ok(css.includes('@keyframes live-wave { 0%, 55%, 100% { opacity: .22; } 18%, 36% { opacity: 1; } }'), '@keyframes live-wave — opacity만');
assert.ok(/@media \(prefers-reduced-motion: reduce\) \{\n  \.live-badge \.live-dot::before, \.live-badge \.live-dot::after \{ animation: none; opacity: 0; \}\n  \.live-waves \.live-wave \{ animation: none; opacity: 1; \}\n\}/.test(css), 'reduced-motion 정지(공개)');
assert.ok(css.includes('.live-banner.is-collapsed .live-bar .live-waves { width: 14px; height: 14px; }'), '슬림 띠 아이콘 크기');
assert.ok(css.includes('.live-badge .live-dot { position: relative;'), '링 기준 position: relative');

/* ---------------- ⑤ 관리자 CSS — ON 만 링·물결, OFF 는 회색 정적 점 ---------------- */
const stateRule = (acss.match(/^\.live-state\s*\{[^}]*\}/m) || [''])[0];
assert.ok(stateRule.includes('gap: 10px'), '관리자 배지 gap 10px');
assert.ok(acss.includes('.live-state.is-off .live-dot { background: #94a3b8; box-shadow: none; animation: none; }'), 'OFF — 정적 회색 점 · 애니메이션 0');
assert.ok(/\.live-state\.is-on \.live-dot::before, \.live-state\.is-on \.live-dot::after, \.live-onair \.live-dot::before, \.live-onair \.live-dot::after \{[^}]*animation: live-ring 1\.6s/.test(acss), 'ON — 파동 링 1.6s');
assert.ok(acss.includes('@keyframes live-ring { 0% { transform: scale(1); opacity: .9; } 70%, 100% { transform: scale(3); opacity: 0; } }'), '관리자 @keyframes live-ring');
assert.ok(acss.includes('.live-waves .live-wave-1 { animation: live-wave 1.6s ease-in-out infinite; }') && acss.includes('@keyframes live-wave'), '관리자 전파 물결');
const onairRule = (acss.match(/^\.live-onair\s*\{[^}]*\}/m) || [''])[0];
assert.ok(onairRule.includes('gap: 10px') && onairRule.includes('display: inline-flex'), 'ON AIR 배지 gap 10px');
assert.ok(acss.includes('@media (prefers-reduced-motion: reduce) {\n  .live-state.is-on .live-dot::before, .live-state.is-on .live-dot::after, .live-onair .live-dot::before, .live-onair .live-dot::after { animation: none; opacity: 0; }\n  .live-waves .live-wave { animation: none; opacity: 1; }\n}'), 'reduced-motion 정지(관리자)');

/* ---------------- ⑥ 기존 v14.99 자동 OFF/접기 · 캐시 버스터 1단계 증가 ---------------- */
assert.ok(layoutSrc.includes('/assets/style.css?v=85'), 'style.css?v=85');
assert.ok(adminSrc.includes('admin.css?v=41'), 'admin.css?v=41');
assert.ok(homeSrc.includes('접기 ✕') && homeSrc.includes('보기 ▸') && homeSrc.includes("onjo_live_collapsed"), 'v14.99 접기·슬림 띠 보존');
assert.ok(adminSrc.includes('live_enabled') && liveSrc.includes("live_enabled"), 'v14.99 LIVE 설정 보존');

console.log('PASS: v15.16 🔴 LIVE ON AIR — 파동 링 + 전파 물결 SVG 애니메이션(홈 배너·슬림 띠 · 관리자 ON) · OFF 정적 회색 점 · reduced-motion · gap 10px');
