// v14.66: 타사 이관 부제 무손실 헬퍼 · og:title 상한 · 관리자 편집창 부제 카운터 — 3곳 공통
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeMigratedSubtitle, articleOgTitle } from '../src/util.mjs';
import { renderArticlePage } from '../src/views/pages.mjs';
import { DEFAULT_SETTINGS } from '../src/db.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

/* 1) 타사 이관 부제 무손실 정규화 헬퍼 */
// 줄바꿈 통일: \r\n · \r → \n
assert.equal(normalizeMigratedSubtitle('첫 줄\r\n둘째 줄\r셋째 줄'), '첫 줄\n둘째 줄\n셋째 줄');
// <br> 계열 · 문단 경계 → \n (개행을 평탄화하지 않는다)
assert.equal(normalizeMigratedSubtitle('첫 줄<br>둘째 줄'), '첫 줄\n둘째 줄');
assert.equal(normalizeMigratedSubtitle('첫 줄<br/>둘째 줄<BR />셋째 줄'), '첫 줄\n둘째 줄\n셋째 줄');
assert.equal(normalizeMigratedSubtitle('첫 줄<br clear="all">둘째 줄'), '첫 줄\n둘째 줄');
assert.equal(normalizeMigratedSubtitle('<p>첫 줄</p><p>둘째 줄</p>'), '첫 줄\n둘째 줄');
assert.equal(normalizeMigratedSubtitle('<p class="a">첫 줄</p>\n<p class="b">둘째 줄</p>'), '첫 줄\n둘째 줄');
// 허용된 HTML 서식 태그만 제거
assert.equal(
  normalizeMigratedSubtitle('<span class="x"><strong>굵은</strong> <b>글</b> <em>기울임</em> <i>i</i> <u>밑줄</u></span>'),
  '굵은 글 기울임 i 밑줄',
);
assert.equal(normalizeMigratedSubtitle('<font color="#f00">빨간</font> <a href="https://a.kr">링크</a>'), '빨간 링크');
// 일반 텍스트 꺾쇠(<>)는 100% 보존
assert.equal(normalizeMigratedSubtitle('<스무살 입사했습니다>'), '<스무살 입사했습니다>');
assert.equal(normalizeMigratedSubtitle('<고마>'), '<고마>');
assert.equal(normalizeMigratedSubtitle('그곳은 <국가정보자원관리원 본원> 이었다'), '그곳은 <국가정보자원관리원 본원> 이었다');
assert.equal(
  normalizeMigratedSubtitle('<strong>환영</strong> <스무살 입사했습니다> <고마>'),
  '환영 <스무살 입사했습니다> <고마>',
);
// HTML 엔티티 복원(꺾쇠도 글자로)
assert.equal(normalizeMigratedSubtitle('&lt;고마&gt; &amp; &quot;인용&quot; &#39;작은따옴표&#39;'), '<고마> & "인용" \'작은따옴표\'');
assert.equal(normalizeMigratedSubtitle('앞&nbsp;뒤'), '앞 뒤');
// 줄 안 연속 공백·탭·NBSP만 한 칸으로, 각 줄 trim, 줄바꿈(빈 줄 포함)은 그대로
assert.equal(normalizeMigratedSubtitle('  첫   줄\t\t둘째\u00a0\u00a0칸  '), '첫 줄 둘째 칸');
assert.equal(normalizeMigratedSubtitle('가\n\n  나  \n\n\n다'), '가\n\n나\n\n\n다');
// 스페이스바로 띄운 한 줄(40자 넘는 이관 부제)은 그대로 둔다 — 강제 분할 없음
const legacy = '박수현 지사, 정부 수도권 공공기관 이전 계획 발표에 “환영” “도민 기대에 충분히 부응하는 결과라고 말씀드리기는 어렵다”';
assert.equal(normalizeMigratedSubtitle(legacy), legacy);
// 문서 예시 · 멱등성
const docExample = '<p>첫 줄<br/>둘째 줄 &lt;고마&gt;</p>';
assert.equal(normalizeMigratedSubtitle(docExample), '첫 줄\n둘째 줄 <고마>');
assert.equal(normalizeMigratedSubtitle(normalizeMigratedSubtitle(docExample)), '첫 줄\n둘째 줄 <고마>');
assert.equal(normalizeMigratedSubtitle(''), '');
assert.equal(normalizeMigratedSubtitle(null), '');

/* 2) og:title 상한 — 첫 줄 최대 40자 · 전체 최대 110자 */
assert.equal(articleOgTitle('제목만'), '제목만');
assert.equal(articleOgTitle('제목', ''), '제목');
assert.equal(articleOgTitle('제목', '부제 한 줄'), '제목 - 부제 한 줄');
assert.equal(articleOgTitle('제목', '첫 줄\n둘째 줄\n셋째 줄'), '제목 - 첫 줄');
const forty = '가'.repeat(40);
assert.equal(articleOgTitle('제목', forty), '제목 - ' + forty);
const fifty = '가'.repeat(50);
const sub40 = articleOgTitle('제목', fifty);
assert.equal(sub40, '제목 - ' + '가'.repeat(39) + '…');
assert.equal(sub40.length, '제목 - '.length + 40);
const longTitle = '나'.repeat(120);
const ogLong = articleOgTitle(longTitle, '부제');
assert.equal(ogLong.length, 110);
assert.ok(ogLong.endsWith('…'));

/* 3) 기사 렌더 — 상세 화면 부제 원문은 절대 자르지 않고, og:title 만 상한 적용 */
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
const escHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const longSub = '박수현 지사, 정부 수도권 공공기관 이전 계획 발표에 “환영”\n“도민 기대에 충분히 부응하는 결과라고 말씀드리기는 어렵다”\n“12개 기관 신속 이전·정착 지원…통합본사 등 추가 유치 사력”';
const longHtml = render({ subtitle: longSub });
// 상세 화면 부제 원문 — 3줄 그대로, 자르지 않음(사이트마다 <br> 변환 또는 pre-line 줄바꿈 렌더)
const subHtmlBr = escHtml(longSub).replace(/\n/g, '<br>');
const subMatch = longHtml.match(/<p class="art-sub" itemprop="description">([\s\S]*?)<\/p>/);
assert.ok(subMatch, '상세 부제 출력');
assert.ok(subMatch[1] === subHtmlBr || subMatch[1] === escHtml(longSub), '상세 부제 원문이 잘리지 않고 그대로 출력');
assert.equal(subMatch[1].replace(/<br>/g, '\n'), escHtml(longSub), '상세 부제 3줄 전문 일치');
// og:title — '제목 - 첫 줄(최대 40자)' 상한
const ogMatch = longHtml.match(/<meta property="og:title" content="([^"]*)">/);
assert.ok(ogMatch, 'og:title 메타 출력');
const ogVal = ogMatch[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
assert.ok(ogVal.length <= 110, 'og:title 110자 이하');
assert.ok(ogVal.startsWith('테스트 기사 제목 - '), 'og:title 은 제목 - 부제 첫 줄');
assert.ok(!ogVal.includes('도민 기대에'), 'og:title 에 둘째 줄 부제가 붙지 않음');
assert.ok(!ogVal.includes('12개 기관'), 'og:title 에 셋째 줄 부제가 붙지 않음');

const noSubHtml = render({});
assert.ok(/<meta property="og:title" content="테스트 기사 제목">/.test(noSubHtml), '부제 없는 기사 og:title 은 제목만');

/* 4) 관리자 편집창 — maxlength 300 유지 + 안내 + 실시간 카운터(저장 막지 않음) */
const adminMjs = read('src/views/admin.mjs');
assert.ok(adminMjs.includes('name="subtitle" rows="2" maxlength="300"'), '부제 textarea maxlength="300" 유지');
assert.ok(adminMjs.includes('신규 권장: 최대 2줄 · 줄당 40자'), '부제 라벨 안내 문구');
assert.ok(adminMjs.includes('id="subtitleCounter" data-max-lines="2" data-max-chars="40"'), '부제 카운터 요소');
assert.ok(adminMjs.includes('/assets/admin.css?v=43') && adminMjs.includes('/assets/admin.js?v=27'), '캐시 버스터 갱신');
assert.ok(!adminMjs.includes('/assets/admin.css?v=20') && !adminMjs.includes('/assets/admin.js?v=14'), '옛 캐시 버스터 제거');

const adminJs = read('src/public/admin.js');
assert.ok(adminJs.includes('function initSubtitleCounter()'), '부제 카운터 스크립트');
assert.ok(adminJs.includes("out.classList.toggle('is-over', over)"), '기준 초과 시 경고 클래스만 토글');
assert.ok(adminJs.includes("out.textContent = lines.length + '줄/' + maxLines + ' · 최장 ' + longest + '자/' + maxChars"), '카운터 문구 M줄/2 · 최장 N자/40');
assert.ok(!/subtitle[^\n]*preventDefault/.test(adminJs), '부제 입력을 막는 코드 없음');

const adminCss = read('src/public/admin.css');
assert.ok(adminCss.includes('/* v14.66: 부제 실시간 카운터'), 'v14.66 관리자 CSS 블록');
assert.ok(adminCss.includes('.adm-field > span .sub-counter.is-over { color: #c2410c; }'), '경고색 스타일');

/* 5) 기존 온조 전용 검증은 그대로 (건드리지 않음) — API 는 이관 부제를 강제 변형·차단하지 않는다 */
const apiMjs = read('src/routes/api.mjs');
assert.ok(!apiMjs.includes('normalizeMigratedSubtitle'), 'API 는 이관 부제를 강제 변하지 않음');
if (apiMjs.includes('onjoSubtitleValid')) assert.ok(apiMjs.includes('function onjoSubtitleValid(text)'), 'API onjoSubtitleValid 유지(온조 external 전용)');
assert.ok(read('src/ai.mjs').includes('clampSubtitle'), 'ai.mjs 유지');
assert.ok(read('src/regions.mjs').length > 0, 'regions.mjs 존재');

console.log('PASS subtitle-migration');
