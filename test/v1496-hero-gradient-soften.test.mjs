// v14.96: 홈 헤드라인 검은 그라데이션 '적당히' 완화 — 높이를 낮춰(위쪽 ~60% 완전 투명, 아래 ~35~40%만) 사진을 환하게 살리고
//   하단 알파는 10% 안팎만 낮춰 흰 제목 가독성은 단단히 유지한다. 4가지 홈 스킨(classic·magazine·briefing·feed) 공통.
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

/* 0) 캐시 버스터 — 스타일시트가 새로 받아지도록 v70 */
assert.ok(layout.includes('/assets/style.css?v=70'), 'layout: style.css?v=70');
assert.ok(!layout.includes('/assets/style.css?v=69'), 'layout: old v69 removed');
for (const sel of ['roll-shade', 'brief-lead-shade', 'fh-shade', 'hc-bodies']) {
  assert.ok(home.includes(`class="${sel}"`), `home.mjs uses .${sel}`);
}

/* 1) Type B 매거진 롤링(.roll-shade) — 전체 덮개(inset:0) 폐기 · 아래 38%만 · 위쪽은 완전 투명 */
const roll = rule('.roll-shade');
assert.ok(!roll.includes('inset: 0'), 'roll-shade no longer covers the whole photo');
assert.ok(roll.includes('height: 38%'), 'roll-shade height 38%');
assert.ok(roll.includes('bottom: 0'), 'roll-shade anchored to bottom');
assert.ok(roll.includes('linear-gradient(to top, rgba(8, 12, 28, .84) 0%, rgba(8, 12, 28, .72) 45%, rgba(8, 12, 28, .42) 72%, rgba(8, 12, 28, 0) 100%)'), 'roll-shade gradient: bottom .84 (was .90), title band .72, fully transparent at top');
assert.ok(!roll.includes('.9)'), 'roll-shade bottom no longer .90');

/* 2) Type C 브리핑(.brief-lead-shade) — 아래 38%만 · 하단 .92→.86 · 모바일은 제목 높이에 맞춰 44% */
const brief = rule('.brief-lead-shade');
assert.ok(!brief.includes('inset: 0'), 'brief-lead-shade no longer covers whole photo');
assert.ok(brief.includes('height: 38%'), 'brief-lead-shade height 38%');
assert.ok(brief.includes('linear-gradient(to top, rgba(8, 12, 28, .86) 0%, rgba(8, 12, 28, .74) 45%, rgba(8, 12, 28, .44) 72%, rgba(8, 12, 28, 0) 100%)'), 'brief-lead-shade gradient');
assert.ok(css.includes('.brief-lead-shade { height: 44%; }'), 'brief-lead-shade mobile 44%');

/* 3) Type D 피드(.fh-shade, 굿뉴스365) — 높이 36% 유지 · 하단 .80→.72 · 위쪽 완전 투명 */
const fh = rule('.fh-shade');
assert.ok(fh.includes('height: 36%'), 'fh-shade height 36%');
assert.ok(fh.includes('linear-gradient(to top, rgba(10, 18, 36, 0.72) 0%, rgba(10, 18, 36, 0.64) 45%, rgba(10, 18, 36, 0.32) 72%, rgba(10, 18, 36, 0) 100%)'), 'fh-shade gradient: bottom .72 (was .80), title band .64, transparent at top');
assert.ok(!fh.includes('0.80)'), 'fh-shade bottom no longer 0.80');

/* 4) Type A 클래식(.hc-bodies) — 위쪽 20%는 완전 투명(히어로 위 ~60%가 밝게) · 하단 .90→.82 */
const hc = rule('.hc-bodies');
assert.ok(hc.includes('linear-gradient(180deg, rgba(8, 12, 28, 0) 0%, rgba(8, 12, 28, 0) 20%, rgba(8, 12, 28, .40) 30%, rgba(8, 12, 28, .70) 55%, rgba(8, 12, 28, .82) 100%)'), 'hc-bodies gradient: transparent top 20%, bottom .82 (was .90)');

/* 5) 제목 그림자 — 밝은 사진 위에서도 흰 제목이 또렷하도록 3px 촘촘한 그림자 한 겹 보강 */
assert.ok(rule('.hero-main-title').includes('text-shadow: 0 2px 16px rgba(0, 0, 0, .45), 0 1px 3px rgba(0, 0, 0, .55);'), 'hero-main-title shadow');
assert.ok(rule('.roll-title').includes('text-shadow: 0 2px 22px rgba(0, 0, 0, .45), 0 1px 3px rgba(0, 0, 0, .55);'), 'roll-title shadow');
assert.ok(rule('.brief-lead-title').includes('text-shadow: 0 2px 18px rgba(0, 0, 0, .45), 0 1px 3px rgba(0, 0, 0, .55);'), 'brief-lead-title shadow');
assert.ok(rule('.fh-title').includes('text-shadow: 0 2px 14px rgba(0, 0, 0, .55), 0 1px 3px rgba(0, 0, 0, .55);'), 'fh-title shadow');

console.log('v1496 hero gradient soften PASS');
