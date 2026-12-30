// v14.33: 기사 상세 공통 — 인쇄 버튼은 SNS·링크 복사와 같은 줄(share-actions) · 기자 이름 앞 '/' 제거 · '기자' 자동 붙임
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reporterLabel, cleanReporterName, bodyToHtml } from '../src/util.mjs';
import { shareButtons } from '../src/views/layout.mjs';
import { renderArticlePage } from '../src/views/pages.mjs';
import { DEFAULT_SETTINGS } from '../src/db.mjs';

/* 1) 공통 헬퍼 — 앞쪽 '/' 제거 + 뒤에 '기자' 자동 붙임 (기자·부서/팀명은 중복으로 붙이지 않음) */
assert.equal(reporterLabel('김부원'), '김부원 기자');
assert.equal(reporterLabel('/ 김부원'), '김부원 기자');
assert.equal(reporterLabel('/김부원'), '김부원 기자');
assert.equal(reporterLabel('  김부원  기자 '), '김부원 기자');
assert.equal(reporterLabel('김도윤 기자'), '김도윤 기자');
assert.equal(reporterLabel('송경화'), '송경화 기자');
assert.equal(reporterLabel('편집국'), '편집국');
assert.equal(reporterLabel('취재팀'), '취재팀');
assert.equal(reporterLabel('특별취재팀'), '특별취재팀');
assert.equal(reporterLabel('기자단'), '기자단');
assert.equal(reporterLabel('객원기자'), '객원기자');
assert.equal(reporterLabel('시민기자'), '시민기자');
assert.equal(reporterLabel('논설위원'), '논설위원');
assert.equal(reporterLabel('뉴스룸'), '뉴스룸');
assert.equal(reporterLabel(''), '');
assert.equal(reporterLabel(null), '');
assert.equal(cleanReporterName('/ 김부원'), '김부원');

/* 2) shareButtons — 링크 복사·인쇄가 한 .share-actions 그룹(같은 줄), 줄바꿈용 .share-break 없음 */
const sb = shareButtons({ url: 'https://example.kr/article/1', title: '제목', cls: 'share-bottom' });
assert.ok(sb.includes('<span class="share-actions">'), 'share-actions group');
assert.ok(/<span class="share-actions"><button class="sh-btn sh-copy"[\s\S]*?<\/button>\s*<button class="sh-btn sh-print"[\s\S]*?<\/button>\s*<\/span>/.test(sb), 'copy + print in one group');
assert.ok(!sb.includes('share-break'), 'no line-break element');
assert.ok(sb.includes('>인쇄</span>'));

/* 3) CSS — 세 저장소 공통 같은 줄 배치 · 기자 이름 앞 슬래시(::before) 제거 */
const css = readFileSync(new URL('../src/public/style.css', import.meta.url), 'utf8');
assert.ok(css.includes('.share-actions {') && css.includes('.share-bottom .share-actions'));
assert.ok(!css.includes('.share-break'));
assert.ok(!css.includes('.reporter-all::before'), 'no slash bar before reporter name');
assert.ok(/\.sh-print \{[^}]*height: 38px/.test(css), 'print button same height as SNS buttons');

/* 4) 기사 상세 렌더 — 기자 이름(앞 '/' 제거 · '기자' 자동) 이 메타와 전체기사 링크에 동일하게 */
const settings = { ...DEFAULT_SETTINGS, site_name: '테스트뉴스', site_url: 'https://example.kr', domain: 'example.kr' };
const baseArticle = {
  id: 1, title: '테스트 기사 제목', subtitle: '', body: '본문 첫 문단입니다.\n\n둘째 문단입니다.',
  ai_summary: '', tags: '', category_id: 1, category_name: '사회', category_slug: 'society',
  parent_category_name: '', parent_category_slug: '', reporter: '/ 김부원', reporter_email: '',
  status: 'published', embargo_at: null, published_at: '2026-12-29T06:44:00.000Z', created_at: '2026-12-29T06:44:00.000Z', updated_at: '2026-12-29T06:44:00.000Z',
  image: '', image_caption: '', image_credit: '', image_layout: '', body_layout: '', is_top: 0, is_breaking: 0,
  is_main_photo: 0, is_main_video: 0, body_prefix: 0, article_type: 'news', video_url: '', video_orientation: '', views: 0, source: 'admin',
};
const render = (reporter, overrides = {}) => renderArticlePage({
  settings, categories: [{ id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null }],
  article: { ...baseArticle, reporter, ...overrides }, related: [], rankingList: [], sideSections: [], banners: [], tickerItems: [], lastEdited: '',
  comments: null, captcha: null, viewerIsAdmin: false, viewerCsrf: '', activeSlug: 'society',
});

const html = render('/ 김부원');
assert.ok(html.includes('<span class="art-reporter"><strong>김부원 기자</strong></span>'), 'meta reporter gets 기자');
assert.ok(html.includes('>김부원 기자의 전체기사 보기<'), 'byline link gets 기자');
assert.ok(!html.includes('/ 김부원'), 'leading slash removed');
assert.ok(html.includes('href="/search?q=%EA%B9%80%EB%B6%80%EC%9B%90"'), 'search link without slash');
assert.ok(html.includes('<span class="share-actions">') && html.includes('sh-print'), 'bottom print in same group');

const html2 = render('김도윤 기자');
assert.ok(html2.includes('<strong>김도윤 기자</strong>') && !html2.includes('김도윤 기자 기자'), 'already 기자 → no duplicate');
assert.ok(html2.includes('>김도윤 기자의 전체기사 보기<'));

const html3 = render('특별취재팀');
assert.ok(html3.includes('<strong>특별취재팀</strong>') && html3.includes('>특별취재팀의 전체기사 보기<'), 'team name → no 기자');

const inlineLead='<span class="bl"><span class="lead-prefix">[테스트뉴스]</span> 첫 문장입니다.</span>';
for (const body of ['첫 문장입니다.\n\n두 번째 문단.', '[테스트뉴스] 첫 문장입니다.\n\n두 번째 문단.', '[테스트뉴스]\n\n첫 문장입니다.\n\n두 번째 문단.']) {
  const h=render('송태은',{body,body_prefix:1});
  assert.ok(h.includes(inlineLead),'canonical prefix on same line');
  assert.equal((h.match(/class="lead-prefix"/g)||[]).length,1,'one rendered prefix');
  assert.ok(h.includes('<p><span class="bl">두 번째 문단.</span></p>'),'paragraph remains separate');
}
const off=render('송태은',{body:'첫 문장입니다.',body_prefix:0});
assert.ok(!off.includes('class="lead-prefix"'),'disabled auto prefix respected');
const photoFirst=bodyToHtml('<img src="https://example.kr/photo.jpg">\n\n첫 문장입니다.','[테스트뉴스]');
assert.ok(photoFirst.includes(inlineLead),'prefix follows leading image into first text line');
assert.ok(css.includes('.art-body .lead-prefix { display: inline; font: inherit; color: inherit; }'),'same body font and color');
assert.ok(!css.includes('.art-body .lead-prefix { font-weight: 700;'));
console.log('PASS inline prefix and paragraph preservation');
console.log('PASS article-byline');
