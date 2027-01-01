// v14.28: 2차 드롭다운 반투명 슬림 글래스 · B타입 컨테이너 1320px · 영상 썸네일 hqdefault 단위 테스트
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { youtubeThumbUrl, articleYoutubeId } from '../src/util.mjs';
import { videoTemplateCard, thumbHtml } from '../src/views/layout.mjs';

const css = readFileSync(new URL('../src/public/style.css', import.meta.url), 'utf8');
const layoutSrc = readFileSync(new URL('../src/views/layout.mjs', import.meta.url), 'utf8');

// 1) 드롭다운 — 반투명 연회색 글래스 + blur + 얇은 반투명 테두리 + 슬림 간격
assert.match(css, /\.submenu-dropdown \{[^}]*padding: 4px 6px;[^}]*background: rgba\(246, 248, 251, \.88\);/);
assert.match(css, /\.submenu-dropdown \{[^}]*backdrop-filter: blur\(10px\)/);
assert.match(css, /\.submenu-dropdown \{[^}]*border: 1px solid rgba\(15, 23, 42, \.08\);/);
assert.match(css, /\.submenu-dropdown \.submenu-link \{[^}]*padding: 6px 14px;[^}]*line-height: 1\.35;/);
assert.match(css, /\.submenu-dropdown \.submenu-link:hover[^{]*\{ background: rgba\(15, 23, 42, \.06\); color: var\(--brand\); \}/);
// 꽉 찬 흰색 배경은 없어졌다
assert.doesNotMatch(css, /\.submenu-dropdown \{[^}]*background: #fff;/);

// 2) B타입 컨테이너 1440px 정중앙 (v15.01: 1320→1440)
assert.match(css, /\.type-magazine \.container:not\(\.wide\):not\(\.topbar-in\), \.type-magazine \.container\.wide, \.type-magazine \.topbar-in \{ max-width: 1440px;/);
assert.match(css, /\.type-magazine \.listing-page \.container \{ max-width: 1440px;/);
assert.match(css, /\.type-magazine \.article-page \.container \{ max-width: 1440px;/);
// D타입(굿뉴스365)이 쓰는 .container.wide 기본값은 그대로 1440px
assert.match(css, /\.container\.wide \{ max-width: 1440px;/);

// 3) 유튜브 썸네일 — hqdefault 기본
assert.equal(youtubeThumbUrl('dyaSHoljQjY'), 'https://i.ytimg.com/vi/dyaSHoljQjY/hqdefault.jpg');
assert.equal(youtubeThumbUrl(''), '');
// 스타일시트 캐시 버전 +1
assert.ok(layoutSrc.includes('/assets/style.css?v=78'));
assert.ok(!layoutSrc.includes('/assets/style.css?v=60'));

// 본문 iframe만 있는 옛 영상 기사도 ID를 뽑는다
const bodyOnly = { id: 1, title: '본문 iframe 영상', body: '<p>소개</p><iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>', image: '' };
assert.equal(articleYoutubeId(bodyOnly), 'abcdefghijk');

// 4) 영상 카드 — image_url이 비어도 hqdefault로 채운다
const card = videoTemplateCard({ id: 2, title: '영상 카드', video_url: 'https://youtu.be/ABCDEFGHIJK', image: '', body: '' });
assert.ok(card.includes('https://i.ytimg.com/vi/ABCDEFGHIJK/hqdefault.jpg'));
assert.ok(!card.includes('maxresdefault'));

// 사진도 없고 유튜브 ID도 없으면 언론사 로고 카드(기존 폴백 유지)
const plainCard = videoTemplateCard({ id: 3, title: '일반 기사', image: '', body: '<p>본문</p>' });
assert.ok(plainCard.includes('thumb-ph'));

// 5) thumbHtml — 대표 사진·본문 사진이 모두 없는 영상 기사는 유튜브 썸네일
const thumb = thumbHtml({ id: 4, title: '사진 없는 영상', video_url: 'https://www.youtube.com/watch?v=ZZZZZZZZZZZ', image: '', body: '<p>본문</p>' });
assert.ok(thumb.includes('https://i.ytimg.com/vi/ZZZZZZZZZZZ/hqdefault.jpg'));
// 대표 사진이 있으면 그 사진 우선
const photoThumb = thumbHtml({ id: 5, title: '사진 있는 영상', video_url: 'https://youtu.be/ZZZZZZZZZZZ', image: '/uploads/a.jpg', body: '' });
assert.ok(photoThumb.includes('/uploads/a.jpg') && !photoThumb.includes('ytimg.com'));

// 6) D타입 중앙 로고 패딩(위 22·아래 28 — 로고를 6px 위로), 최신뉴스 티커 40px·SNS 단추 30px
assert.match(css, /\.feed-bar\.feed-bar-center \{[^}]*min-height: 156px; padding: 24px 0 30px;/);
assert.match(css, /\.ticker-feed \.ticker-in \{ height: 40px;/);
assert.match(css, /\.ticker-feed \.ticker-sns-link \{[^}]*width: 34px; height: 34px;/);
assert.match(css, /\.ticker-feed \.ticker-sns-link svg \{[^}]*width: 17px; height: 17px;/);
assert.match(css, /\.ticker-feed \.ticker-sns-youtube svg \{ width: 19px; height: 19px; \}/);

console.log('menu-dropdown.test.mjs: all assertions passed');
