// v14.33: 최신뉴스 티커 — ‘● 최신뉴스’ 라벨·롤링 제목·SNS 단추 중심선 정렬 · SNS 단추 30→34px 확대
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../src/public/style.css', import.meta.url), 'utf8');
const home = readFileSync(new URL('../src/views/home.mjs', import.meta.url), 'utf8');

// 티커 바 40px · 가운데 정렬
assert.ok(/\.ticker-feed \.ticker-in \{[^}]*height: 40px[^}]*align-items: center/.test(css));
// 라벨 알약 26px · 안쪽 글자 상하 가운데(inline-flex + align-items center)
assert.ok(/\.ticker-feed \.ticker-label \{[^}]*height: 26px[^}]*font-size: 13px/.test(css));
assert.ok(/\.ticker-label \{[^}]*display: inline-flex; align-items: center;/.test(css));
// 제목 — line-height 26px + 잉크 중심 보정(top: -1.25px)으로 라벨 알약 중심선과 일치
assert.ok(/\.ticker-feed \.ticker-v-item \.ticker-title \{[^}]*position: relative; top: -1\.25px;[^}]*line-height: 26px/.test(css));
// SNS 원형 단추 34px · 아이콘 17px · 유튜브 19px · 상하 가운데
assert.ok(/\.ticker-feed \.ticker-sns \{ flex: none; display: flex; align-items: center;/.test(css));
assert.ok(/\.ticker-feed \.ticker-sns-link \{[^}]*width: 34px; height: 34px/.test(css));
assert.ok(/\.ticker-feed \.ticker-sns-link svg \{[^}]*width: 17px; height: 17px/.test(css));
assert.ok(/\.ticker-feed \.ticker-sns-youtube svg \{ width: 19px; height: 19px; \}/.test(css));
assert.ok(!/\.ticker-feed \.ticker-sns-link \{[^}]*width: 30px/.test(css));
// 마크업 — 최신뉴스 라벨 · 롤링 제목 · SNS 3종
assert.ok(home.includes('<span class="ticker-label"><span class="live-dot" aria-hidden="true"></span>최신뉴스</span>'));
assert.ok(home.includes('tickerSnsHtml(settings)') && home.includes('ticker-v-list'));
console.log('PASS ticker-align');
