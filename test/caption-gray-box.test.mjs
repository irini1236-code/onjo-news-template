// v14.65: 기사 사진 캡션 — 연한 회색 바탕 + 작은 글씨 박스(옛 굿뉴스365식)로 본문과 뚜렷이 구분 · 3곳 공통
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderArticlePage } from '../src/views/pages.mjs';
import { DEFAULT_SETTINGS } from '../src/db.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const layout = read('src/views/layout.mjs');

/* 1) 캐시 버스터 1 올림 */
assert.ok(layout.includes('/assets/style.css?v=89'));
assert.ok(!layout.includes('/assets/style.css?v=62'));

/* 2) v14.65 블록 — 연회색 바탕 · 작은 글씨 · 사진 폭에 맞춘 캡션 바 */
const start = css.indexOf('/* v14.65:');
assert.ok(start > 0, 'v14.65 CSS block missing');
const block = css.slice(start);
assert.ok(block.includes(`.art-figure figcaption,
.art-body figure figcaption,
.art-body figcaption {
  display: block;
  width: 0;
  min-width: 100%;
  margin-top: 0;
  padding: 8px 12px;
  border-left: 0;
  border-radius: 0 0 6px 6px;
  background: #f3f4f6;
  font-size: 12.5px;
  line-height: 1.5;
  font-weight: 400;
  color: #4b5563;
  text-align: left;
}`), '캡션 회색 박스 스타일 누락');
assert.ok(block.includes('.art-figure figcaption:empty,\n.art-body figure figcaption:empty,\n.art-body figcaption:empty { display: none; }'), '빈 캡션 숨김(:empty) 누락');
assert.ok(block.includes('.art-figure .art-zoom-wrap:has(+ figcaption),\n.art-body figure .art-zoom-wrap:has(+ figcaption) { margin-bottom: 0; }'), '사진–캡션 흰 틈 제거 누락');
assert.ok(block.includes('.art-figure:has(> figcaption) img,\n.art-body figure:has(> figcaption) img { border-radius: 6px 6px 0 0; }'), '사진 아래 모서리(한 세트) 누락');
assert.ok(block.includes('.art-figure.art-img-center figcaption { padding: 8px 12px; text-align: center; border-left: 0; }'), '가운데 정렬 프리셋 누락');
assert.ok(block.includes('@media print {') && block.includes('print-color-adjust: exact'), '인쇄 스타일 누락');

/* 3) 기사 렌더 — 캡션이 있는 기사만 <figcaption> · 캡션 없는 기사엔 빈 회색 바 없음 */
const settings = { ...DEFAULT_SETTINGS, site_name: '테스트뉴스', site_url: 'https://example.kr', domain: 'example.kr' };
const baseArticle = {
  id: 1, title: '테스트 기사 제목', subtitle: '', body: '본문 첫 문단입니다.\n\n둘째 문단입니다.',
  ai_summary: '', tags: '', category_id: 1, category_name: '사회', category_slug: 'society',
  parent_category_name: '', parent_category_slug: '', reporter: '김부원', reporter_email: '',
  status: 'published', embargo_at: null, published_at: '2026-12-30T06:44:00.000Z', created_at: '2026-12-30T06:44:00.000Z', updated_at: '2026-12-30T06:44:00.000Z',
  image: '', image_caption: '', image_credit: '', image_layout: '', body_layout: '', is_top: 0, is_breaking: 0,
  is_main_photo: 0, is_main_video: 0, body_prefix: 0, article_type: 'news', video_url: '', video_orientation: '', views: 0, source: 'admin',
};
const render = (extra = {}) => renderArticlePage({
  settings, categories: [{ id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null }],
  article: { ...baseArticle, ...extra }, related: [], rankingList: [], sideSections: [], banners: [], tickerItems: [], lastEdited: '',
  comments: null, captcha: null, viewerIsAdmin: false, viewerCsrf: '',
});

const withCap = render({ image: 'https://example.kr/photo.webp', image_caption: '세종시의회 청사 전경', image_credit: '세종시의회' });
assert.match(withCap, /<figure class="art-figure"[^>]*>\s*<img[^>]+>\s*<figcaption>세종시의회 청사 전경 \/ 사진=세종시의회<\/figcaption>\s*<\/figure>/, '캡션 있는 기사 → figcaption 출력');

const noCap = render({ image: 'https://example.kr/photo.webp' });
assert.match(noCap, /<figure class="art-figure"[^>]*>/, '사진 틀 출력');
assert.ok(!noCap.includes('<figcaption>'), '캡션 없는 기사 → 빈 figcaption 없음(빈 회색 바 없음)');

const creditOnly = render({ image: 'https://example.kr/photo.webp', image_credit: '세종시' });
assert.ok(creditOnly.includes('<figcaption>사진=세종시</figcaption>'), '출처만 있어도 캡션 바 출력');

console.log('PASS caption-gray-box');
