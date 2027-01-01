// v14.96: 홈 헤드라인 검은 그라데이션 '적당히' 완화 — 전체 덮개를 폐기하고 아래쪽 구간에만 그라데이션을 남긴 첫 회차.
//   (v14.97에서 높이 28~30% · 하단 알파 .60~.66으로 더 낮고 더 밝게 조정 — 아래 단언은 v14.97 값 기준)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const layout = read('src/views/layout.mjs');
const home = read('src/views/home.mjs');

const rule = (sel) => {
  const m = css.match(new RegExp('\\' + sel + ' \\{[^}]+\\}'));
  assert.ok(m, sel + ' rule exists');
  return m[0];
};

/* 0) 캐시 버스터 — 스타일시트가 새로 받아지도록 v71 */
assert.ok(layout.includes('/assets/style.css?v=76'), 'layout: style.css?v=76');
assert.ok(!layout.includes('/assets/style.css?v=70'), 'layout: old v70 removed');
for (const sel of ['roll-shade', 'brief-lead-shade', 'fh-shade', 'hc-bodies']) {
  assert.ok(home.includes(`class="${sel}"`), `home.mjs uses .${sel}`);
}

/* 1) Type B 매거진 롤링(.roll-shade) — 전체 덮개(inset:0) 폐기 · 아래 30%만 · 위쪽 70% 완전 투명 */
const roll = rule('.roll-shade');
assert.ok(!roll.includes('inset: 0'), 'roll-shade no longer covers the whole photo');
assert.ok(roll.includes('height: 30%'), 'roll-shade height 30%');
assert.ok(roll.includes('bottom: 0'), 'roll-shade anchored to bottom');
assert.ok(roll.includes('linear-gradient(to top, rgba(8, 12, 28, .64) 0%, rgba(8, 12, 28, .50) 30%, rgba(8, 12, 28, .36) 55%, rgba(8, 12, 28, .16) 80%, rgba(8, 12, 28, 0) 100%)'), 'roll-shade gradient');
assert.ok(!roll.includes('.84)'), 'roll-shade bottom no longer .84');

/* 2) Type C 브리핑(.brief-lead-shade) — 아래 30%만 · 하단 .66 · 모바일은 34% */
const brief = rule('.brief-lead-shade');
assert.ok(!brief.includes('inset: 0'), 'brief-lead-shade no longer covers whole photo');
assert.ok(brief.includes('height: 30%'), 'brief-lead-shade height 30%');
assert.ok(brief.includes('linear-gradient(to top, rgba(8, 12, 28, .66) 0%, rgba(8, 12, 28, .52) 30%, rgba(8, 12, 28, .38) 55%, rgba(8, 12, 28, .17) 80%, rgba(8, 12, 28, 0) 100%)'), 'brief-lead-shade gradient');
assert.ok(css.includes('.brief-lead-shade { height: 34%; }'), 'brief-lead-shade mobile 34%');

/* 3) Type D 피드(.fh-shade, 굿뉴스365) — 아래 30%만 · 하단 .64 · 위쪽 완전 투명 */
const fh = rule('.fh-shade');
assert.ok(fh.includes('height: 32%'), 'fh-shade height 32% (v15.01: 제목 12px 위로 → 30→32%)');
assert.ok(fh.includes('linear-gradient(to top, rgba(10, 18, 36, 0.64) 0%, rgba(10, 18, 36, 0.50) 30%, rgba(10, 18, 36, 0.36) 55%, rgba(10, 18, 36, 0.16) 80%, rgba(10, 18, 36, 0) 100%)'), 'fh-shade gradient');
assert.ok(!fh.includes('0.72)'), 'fh-shade bottom no longer 0.72');

/* 4) Type A 클래식(.hc-bodies) — 맨 아래 123px(히어로의 30%)만 · 하단 .64 */
const hc = rule('.hc-bodies');
assert.ok(hc.includes('linear-gradient(to top, rgba(8, 12, 28, .64) 0, rgba(8, 12, 28, .50) 37px, rgba(8, 12, 28, .36) 68px, rgba(8, 12, 28, .16) 98px, rgba(8, 12, 28, 0) 123px)'), 'hc-bodies gradient');

/* 5) 제목 그림자 — 밝은 사진 위에서도 흰 제목(2줄 윗줄까지)이 또렷하도록 촘촘한 4px + 12px 번짐 그림자 */
assert.ok(rule('.hero-main-title').includes('text-shadow: 0 2px 16px rgba(0, 0, 0, .45), 0 1px 4px rgba(0, 0, 0, .70), 0 0 12px rgba(0, 0, 0, .35);'), 'hero-main-title shadow');
assert.ok(rule('.roll-title').includes('text-shadow: 0 2px 22px rgba(0, 0, 0, .45), 0 1px 4px rgba(0, 0, 0, .70), 0 0 12px rgba(0, 0, 0, .35);'), 'roll-title shadow');
assert.ok(rule('.brief-lead-title').includes('text-shadow: 0 2px 18px rgba(0, 0, 0, .45), 0 1px 4px rgba(0, 0, 0, .70), 0 0 12px rgba(0, 0, 0, .35);'), 'brief-lead-title shadow');
assert.ok(rule('.fh-title').includes('text-shadow: 0 2px 14px rgba(0, 0, 0, .55), 0 1px 4px rgba(0, 0, 0, .70), 0 0 12px rgba(0, 0, 0, .35);'), 'fh-title shadow');

console.log('v1496 hero gradient soften PASS');
