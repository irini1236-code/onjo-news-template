// v14.97: 홈 헤드라인 검은 그라데이션을 '더 밝게(.60~.66) · 더 낮게(28~30%, 모바일 34%)' — 위 70% 이상 완전 투명.
//   제목 글자 크기·줄바꿈은 그대로 두고(폰트 축소·1줄 강제 없음), 촘촘한 text-shadow로 2줄 제목 윗줄까지 또렷하게 유지한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const layout = read('src/views/layout.mjs');

const rule = (sel) => {
  const m = css.match(new RegExp('\\' + sel + ' \\{[^}]+\\}'));
  assert.ok(m, sel + ' rule exists');
  return m[0];
};
const alpha = (s) => parseFloat(s);

/* 0) 캐시 버스터 v71 */
assert.ok(layout.includes('/assets/style.css?v=86'), 'layout: style.css?v=86');
assert.ok(!layout.includes('/assets/style.css?v=70'), 'layout: old v70 removed');

/* 1) 4개 스킨 그라데이션 — 높이 28~30% · 하단 알파 .60~.66 */
const roll = rule('.roll-shade');
assert.ok(roll.includes('height: 30%'), 'roll-shade height 30% (28~30% range)');
assert.ok(roll.includes('linear-gradient(to top, rgba(8, 12, 28, .64) 0%, rgba(8, 12, 28, .50) 30%, rgba(8, 12, 28, .36) 55%, rgba(8, 12, 28, .16) 80%, rgba(8, 12, 28, 0) 100%)'), 'roll-shade gradient brighter/lower');
const rollStops = [...roll.matchAll(/rgba\([^)]*,\s*([\d.]+)\)\s+(\d+)%/g)].map((m) => [alpha(m[1]), +m[2]]);
assert.ok(rollStops.length === 5, 'roll-shade 5 stops');
assert.ok(rollStops[0][0] >= 0.60 && rollStops[0][0] <= 0.66, 'roll-shade bottom alpha within .60~.66');
assert.ok(rollStops[rollStops.length - 1][0] === 0 && rollStops[rollStops.length - 1][1] === 100, 'roll-shade transparent at top');
// 중간(50%) 알파는 .35~.42 사이
const mid = (stops) => { for (let i = 0; i < stops.length - 1; i++) { const [a1, p1] = stops[i], [a2, p2] = stops[i + 1]; if (p1 <= 50 && p2 >= 50) return a1 + (a2 - a1) * ((50 - p1) / (p2 - p1)); } return NaN; };
assert.ok(mid(rollStops) >= 0.35 && mid(rollStops) <= 0.42, `roll-shade mid(50%) alpha ${mid(rollStops)} within .35~.42`);

const hc = rule('.hc-bodies');
assert.ok(hc.includes('background: linear-gradient(to top, rgba(8, 12, 28, .64) 0, rgba(8, 12, 28, .50) 37px, rgba(8, 12, 28, .36) 68px, rgba(8, 12, 28, .16) 98px, rgba(8, 12, 28, 0) 123px)'), 'hc-bodies bottom-anchored 123px gradient');
assert.ok(hc.includes('padding: 88px 24px 20px'), 'hc-bodies padding unchanged');

const brief = rule('.brief-lead-shade');
assert.ok(brief.includes('height: 30%'), 'brief-lead-shade height 30%');
assert.ok(brief.includes('linear-gradient(to top, rgba(8, 12, 28, .66) 0%, rgba(8, 12, 28, .52) 30%, rgba(8, 12, 28, .38) 55%, rgba(8, 12, 28, .17) 80%, rgba(8, 12, 28, 0) 100%)'), 'brief-lead-shade gradient');
const briefStops = [...brief.matchAll(/rgba\([^)]*,\s*([\d.]+)\)\s+(\d+)%/g)].map((m) => [alpha(m[1]), +m[2]]);
assert.ok(briefStops[0][0] >= 0.60 && briefStops[0][0] <= 0.66, 'brief bottom alpha within .60~.66');
assert.ok(mid(briefStops) >= 0.35 && mid(briefStops) <= 0.42, 'brief mid(50%) alpha within .35~.42');

const fh = rule('.fh-shade');
assert.ok(fh.includes('height: 32%'), 'fh-shade height 32% (v15.01: 제목 12px 위로 → 30→32%)');
assert.ok(fh.includes('linear-gradient(to top, rgba(10, 18, 36, 0.64) 0%, rgba(10, 18, 36, 0.50) 30%, rgba(10, 18, 36, 0.36) 55%, rgba(10, 18, 36, 0.16) 80%, rgba(10, 18, 36, 0) 100%)'), 'fh-shade gradient');
const fhStops = [...fh.matchAll(/rgba\([^)]*,\s*([\d.]+)\)\s+(\d+)%/g)].map((m) => [alpha(m[1]), +m[2]]);
assert.ok(fhStops[0][0] >= 0.60 && fhStops[0][0] <= 0.66, 'fh bottom alpha within .60~.66');
assert.ok(mid(fhStops) >= 0.35 && mid(fhStops) <= 0.42, 'fh mid(50%) alpha within .35~.42');

/* 2) 모바일 ≤680 — 그라데이션 높이만 34% (brief·roll·fh), 클래식은 91px */
// 모바일 블록은 `.brief-lead-title … font-size: 21px`(≤680) 바로 아래에 온다 — 그 위치부터 슬라이스해 확인
const mobStart = css.indexOf('  .brief-lead-shade { height: 34%; }');
assert.ok(mobStart > 0, 'mobile brief-lead-shade 34% exists');
const mobile = css.slice(css.lastIndexOf('@media (max-width: 680px) {', mobStart));
assert.ok(mobile.includes('.brief-lead-shade { height: 34%; }'), 'mobile brief-lead-shade 34%');
assert.ok(mobile.includes('.roll-shade { height: 34%; }'), 'mobile roll-shade 34%');
assert.ok(mobile.includes('.fh-shade { height: 34%; }'), 'mobile fh-shade 34%');
assert.ok(mobile.includes('.hc-bodies { background: linear-gradient(to top, rgba(8, 12, 28, .64) 0, rgba(8, 12, 28, .50) 27px, rgba(8, 12, 28, .36) 50px, rgba(8, 12, 28, .16) 73px, rgba(8, 12, 28, 0) 91px); }'), 'mobile hc-bodies 91px gradient');
assert.ok(!css.includes('.brief-lead-shade { height: 44%; }'), 'old 44% mobile shade removed');
// 모바일 규칙은 데스크톱 규칙 뒤(같은 선택자 뒤에 와야 덮어쓴다)
assert.ok(mobStart > css.indexOf('.roll-shade { position: absolute; left: 0; right: 0; bottom: 0; height: 30%;'), 'mobile override comes after desktop rules');

/* 3) 제목 글자 크기·줄 제한은 그대로 — 폰트 축소·1줄 강제 없음 */
assert.ok(rule('.roll-title').includes('font-size: clamp(28px, 2.8vw, 40px)'), 'roll-title font-size unchanged');
assert.ok(rule('.roll-title').includes('-webkit-line-clamp: 2'), 'roll-title keeps 2-line clamp');
assert.ok(rule('.fh-title').includes('font-size: clamp(28px, 4vw, 32px)'), 'fh-title font-size unchanged');
assert.ok(rule('.hero-main-title').includes('font-size: clamp(25px, 2.5vw, 34px)'), 'hero-main-title font-size unchanged');
assert.ok(rule('.brief-lead-title').includes('font-size: clamp(25px, 2.3vw, 32px)'), 'brief-lead-title font-size unchanged');
assert.ok(rule('.roll-copy').includes('padding: 26px 30px'), 'roll-copy padding unchanged');
assert.ok(!rule('.roll-title').includes('nowrap') && !rule('.fh-title').includes('nowrap'), 'no single-line nowrap forcing');

/* 4) 2줄 제목 가독성 — 밝은 사진 위에서도 또렷하도록 촘촘한 4px(.70) + 번짐 12px(.35) 그림자 */
for (const [sel, base] of [
  ['.hero-main-title', '0 2px 16px rgba(0, 0, 0, .45)'],
  ['.roll-title', '0 2px 22px rgba(0, 0, 0, .45)'],
  ['.brief-lead-title', '0 2px 18px rgba(0, 0, 0, .45)'],
  ['.fh-title', '0 2px 14px rgba(0, 0, 0, .55)'],
]) {
  const r = rule(sel);
  assert.ok(r.includes(`text-shadow: ${base}, 0 1px 4px rgba(0, 0, 0, .70), 0 0 12px rgba(0, 0, 0, .35);`), `${sel} crisp 2-line shadow`);
}
assert.ok(rule('.fh-sum').includes('text-shadow: 0 1px 4px rgba(0, 0, 0, .70), 0 0 10px rgba(0, 0, 0, .35);'), 'fh-sum shadow');

console.log('v1497 hero gradient brighter/lower PASS');
