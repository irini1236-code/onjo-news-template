// v15.29(템플릿 공통): 메인 띠배너(ad-strip) 둥근 모서리 6px 통일 — .ad-item · .ad-link · img
//   · v3 GIF(900×188 · rx=16 → 335×70 표시에서 약 6px)와 같은 곡률 · style.css?v=89 → 90
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const layoutSrc = read('src/views/layout.mjs');

const corners = '.ad-strip .ad-item,\n.ad-strip .ad-link,\n.ad-strip img { border-radius: 6px; overflow: hidden; }';
assert.ok(css.includes(corners), 'v15.29: ad-strip 둥근 모서리 6px(item·link·img)');
assert.ok(css.includes('.ad-item { position: relative; display: inline-flex; border-radius: 6px; overflow: hidden; box-shadow: none; max-width: 100%; }'), '기존 .ad-item 6px 규칙 그대로');
assert.ok(css.lastIndexOf(corners) > css.indexOf('.ad-strip.is-3col .ad-item { width: 100%; }'), 'v15.29 블록이 is-3col 규칙 뒤(덮음)');
// 3열·2열 규칙은 그대로
assert.ok(css.includes('.ad-strip.is-3col { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px 16px; align-items: center; justify-items: stretch; }'), 'is-3col 3열 그리드 유지');
assert.ok(css.includes('.ad-strip.is-2col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 16px; align-items: center; justify-items: stretch; }'), 'is-2col 2열 그리드 유지');

assert.ok(layoutSrc.includes('/assets/style.css?v=90'), 'layout: style.css?v=90');
assert.ok(!layoutSrc.includes('/assets/style.css?v=89'), 'layout: v89 제거');

console.log('PASS v15.29 템플릿 공통 ad-strip 둥근 모서리 6px 통일 · style.css?v=90');
