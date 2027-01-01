// v14.82: 구글 검색 노출(사이트링크 '10'·설명글·스니펫) 공통 SEO 수리 — 3곳 공통
//  ① 홈 meta description·og:description = 관리자 설정 site_description(사이트 소개문)
//  ② 섹션(카테고리)·전체기사·포토·영상 목록마다 고유한 60~90자 설명문 + 빈 섹션·범위 밖 페이지 noindex
//  ③ 배너 공고 페이지 noindex · 푸터·광고 슬롯 data-nosnippet · 배너 이미지 alt=""(내부 위치 라벨 노출 차단)
//  ④ 관리자 로그인 화면 전용 테마(login_bg_color) — 대표색이 강렬한 사이트도 부드러운 하늘빛 배경 사용(선택)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderCategoryPage, renderAllArticlesPage, renderBannerNoticePage } from '../src/views/pages.mjs';
import { renderHead, siteDescription, bannerSlot, renderWingBanners } from '../src/views/layout.mjs';
import { loginPage } from '../src/views/admin.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const layoutSrc = read('src/views/layout.mjs');
const homeSrc = read('src/views/home.mjs');
const pagesSrc = read('src/views/pages.mjs');
const dbSrc = read('src/db.mjs');
const adminRoutes = read('src/routes/admin.mjs');
const adminViews = read('src/views/admin.mjs');
const adminCss = read('src/public/admin.css');
const adminJs = read('src/public/admin.js');

/* ---------------------------------- ⓪ 소스 가드 ---------------------------------- */
assert.ok(dbSrc.includes("site_description: ''") && dbSrc.includes("login_bg_color: ''"), 'DEFAULT_SETTINGS: site_description · login_bg_color');
assert.ok(adminRoutes.includes('site_description: str(f.site_description, 220)'), 'settingsPost saves site_description');
assert.ok(adminRoutes.includes("login_bg_color: normalizeHex(f.login_bg_color, '')"), 'settingsPost saves login_bg_color');
assert.ok(adminViews.includes('name="site_description"') && adminViews.includes('name="login_bg_color"'), 'settings form has both fields');
assert.ok(adminJs.includes("getElementById('loginColorPicker')"), 'login color picker sync');
assert.ok(layoutSrc.includes('export function siteDescription('), 'siteDescription helper');
assert.ok(homeSrc.includes('description: siteDescription(settings)'), 'home uses siteDescription');
assert.ok(layoutSrc.includes('<footer class="site-footer" data-nosnippet>'), 'footer data-nosnippet');
assert.ok(layoutSrc.includes('aria-label="광고" data-nosnippet>'), 'ad slot data-nosnippet');
assert.ok(layoutSrc.includes('aria-label="광고" data-nosnippet><div class="ad-item'), 'wing banner data-nosnippet');
assert.ok(layoutSrc.includes('alt="" aria-hidden="true" loading="lazy"'), 'banner img alt empty');
assert.ok(!layoutSrc.includes("alt=\"${esc(b.title || '광고 배너')}\""), 'banner title no longer in alt');
assert.ok(homeSrc.includes('id="homePopup"') && homeSrc.includes('data-nosnippet hidden>'), 'popup data-nosnippet');
assert.ok(pagesSrc.includes('function sectionMetaDescription(') && pagesSrc.includes('function listMetaDescription('), 'meta description helpers');
assert.ok(pagesSrc.includes('noindex: Number(total) === 0 || page > totalPages'), 'empty / out-of-range listing noindex');
assert.ok(adminViews.includes('export function loginPaletteStyle('), 'loginPaletteStyle');
assert.ok(adminViews.includes('style="${loginPaletteStyle(settings)}"'), 'login page uses loginPaletteStyle');
assert.ok(adminCss.includes('var(--login-bg-1, var(--brand-night))'), 'login bg gradient vars');
assert.ok(adminCss.includes('var(--login-btn, var(--brand))'), 'login button var');
assert.ok(adminCss.includes('var(--login-link, var(--brand))') && adminCss.includes('var(--login-copy, rgba(255, 255, 255, .55))'), 'login link/copy vars');
assert.ok(adminCss.includes('.adm-login-form .adm-field input:focus { border-color: var(--login-btn, var(--brand));'), 'login focus ring follows login theme');
assert.ok(pagesSrc.includes('포토 뉴스 모음입니다') && pagesSrc.includes('영상 뉴스 모음입니다'), 'photo/video list descriptions');
assert.ok(adminViews.includes('/assets/admin.css?v=37') && adminViews.includes('/assets/admin.js?v=24'), 'cache busters bumped');

/* ---------------------------------- ① 홈 소개문 ---------------------------------- */
assert.equal(siteDescription({ site_name: '굿뉴스365', tagline: '바른시각 곧은소리', site_description: '  세종·충남·대전 지역 뉴스와 정치·행정·경제·문화 소식을 빠르고 정확하게 전하는 인터넷신문 굿뉴스365입니다.  ' }),
  '세종·충남·대전 지역 뉴스와 정치·행정·경제·문화 소식을 빠르고 정확하게 전하는 인터넷신문 굿뉴스365입니다.');
assert.equal(siteDescription({ site_name: '굿뉴스365', tagline: '바른시각 곧은소리', site_description: '' }), '굿뉴스365 — 바른시각 곧은소리');
assert.equal(siteDescription({ site_name: '온조데일리' }), '온조데일리 최신 뉴스');
const homeHead = renderHead({ settings: { site_name: '굿뉴스365', site_url: 'https://www.goodnews365.net', tagline: '바른시각 곧은소리', site_description: '세종·충남·대전 지역 뉴스와 정치·행정·경제·문화 소식을 빠르고 정확하게 전하는 인터넷신문 굿뉴스365입니다.' }, title: '', description: siteDescription({ site_name: '굿뉴스365', site_description: '세종·충남·대전 지역 뉴스와 정치·행정·경제·문화 소식을 빠르고 정확하게 전하는 인터넷신문 굿뉴스365입니다.' }) });
assert.ok(homeHead.includes('<meta name="description" content="세종·충남·대전 지역 뉴스와 정치·행정·경제·문화 소식을 빠르고 정확하게 전하는 인터넷신문 굿뉴스365입니다.">'), 'home meta description');
assert.ok(homeHead.includes('<meta property="og:description" content="세종·충남·대전 지역 뉴스와 정치·행정·경제·문화 소식을 빠르고 정확하게 전하는 인터넷신문 굿뉴스365입니다.">'), 'og:description follows');
assert.ok(!homeHead.includes('강승규 의원'), 'no first-article sentence pulled in');

/* ---------------------------------- ② 섹션·목록 설명문 · noindex ---------------------------------- */
const settings = { site_name: '굿뉴스365', site_type: 'classic', site_url: 'https://www.goodnews365.net', tagline: '바른시각 곧은소리', site_description: '세종·충남·대전 지역 뉴스와 정치·행정·경제·문화 소식을 빠르고 정확하게 전하는 인터넷신문 굿뉴스365입니다.', enable_translate: '0', donation_enabled: '0', reg_number: '충남 아00001', address: '충청남도 천안시', publisher: '송경화' };
const news = { id: 1, slug: 'news', name: '뉴스', parent_id: null, sort: 1 };
const newsKids = ['정치·행정', '경제', '사회', '교육', '인터뷰'].map((nm, i) => ({ id: 10 + i, slug: 'k' + i, name: nm, parent_id: 1, sort: i }));
const opinion = { id: 2, slug: 'opinion', name: '오피니언', parent_id: null, sort: 2 };
const column = { id: 21, slug: 'column', name: '칼럼', parent_id: 2, sort: 1 };
const special = { id: 3, slug: 'special', name: '기획·특집', parent_id: null, sort: 3 };
const cats = [news, ...newsKids, opinion, column, special];
const art = { id: 101, title: '시험 기사', subtitle: '부제', body: '본문', image: '', category_name: '뉴스', category_slug: 'news', reporter: '송경화' };
const base = { settings, categories: cats, articles: [art], total: 1, page: 1, totalPages: 1, rankingList: [], sideSections: [], banners: {}, tickerItems: [], lastEdited: '' };
const headOf = (html) => ({ desc: (html.match(/<meta name="description" content="([^"]*)"/) || [])[1], robots: (html.match(/<meta name="robots" content="([^"]*)"/) || [])[1], title: (html.match(/<title>([^<]*)<\/title>/) || [])[1] });

const catHtml = renderCategoryPage({ ...base, category: news, children: newsKids, parent: null, siblings: [] });
const catHead = headOf(catHtml);
assert.equal(catHead.title, '뉴스 : 굿뉴스365', 'category title has no duplicated 뉴스');
assert.ok(catHead.desc.includes('굿뉴스365 뉴스 섹션의 최신 기사 모음입니다.'), 'category description natural');
assert.ok(catHead.desc.includes('정치·행정, 경제, 사회, 교육, 인터뷰'), 'category description lists children');
assert.ok(catHead.desc.length >= 55 && catHead.desc.length <= 110, 'category description 60~90자 수준: ' + catHead.desc.length);
assert.equal(catHead.robots, 'index,follow');

const colHtml = renderCategoryPage({ ...base, category: column, children: [], parent: opinion, siblings: [column] });
const colHead = headOf(colHtml);
assert.ok(colHead.desc.includes('굿뉴스365 칼럼 섹션의 최신 기사 목록입니다.') && colHead.desc.includes('오피니언 코너'), 'child category description mentions parent');
assert.ok(colHead.desc.length >= 55 && colHead.desc.length <= 110, 'child desc length: ' + colHead.desc.length);

const leafHtml = renderCategoryPage({ ...base, category: special, children: [], parent: null, siblings: [] });
const leafHead = headOf(leafHtml);
assert.ok(leafHead.desc.includes('굿뉴스365 기획·특집 섹션의 최신 기사 목록입니다.'), 'leaf category description');
assert.ok(leafHead.desc.length >= 55 && leafHead.desc.length <= 110, 'leaf desc length: ' + leafHead.desc.length);

const emptyHtml = renderCategoryPage({ ...base, articles: [], total: 0, totalPages: 1, category: special, children: [], parent: null, siblings: [] });
assert.equal(headOf(emptyHtml).robots, 'noindex,follow', 'empty category noindex');
const overHtml = renderCategoryPage({ ...base, page: 99, totalPages: 3, category: special, children: [], parent: null, siblings: [] });
assert.equal(headOf(overHtml).robots, 'noindex,follow', 'out-of-range page noindex');

const allHtml = renderAllArticlesPage({ ...base, total: 500, totalPages: 40 });
const allHead = headOf(allHtml);
assert.ok(allHead.desc.includes('굿뉴스365 전체 기사 목록입니다.') && allHead.desc.includes('뉴스') && allHead.desc.includes('기획·특집'), 'all-articles description lists top sections');
assert.ok(allHead.desc.length >= 50 && allHead.desc.length <= 110, 'all desc length: ' + allHead.desc.length);
assert.equal(allHead.robots, 'index,follow');
assert.equal(headOf(renderAllArticlesPage({ ...base, page: 999, total: 500, totalPages: 40 })).robots, 'noindex,follow', 'all-articles out-of-range noindex');

/* ---------------------------------- ③ 푸터·광고 스니펫 차단 ---------------------------------- */
assert.ok(catHtml.includes('<footer class="site-footer" data-nosnippet>'), 'footer carries data-nosnippet in rendered page');
const banners = {
  top: [{ id: 7, title: '하단뉴스 상단 배너', image: 'https://media.example.com/b.webp', link_url: 'https://ad.example.com', starts_at: '2020-01-01T00:00:00.000Z', ends_at: '2099-01-01T00:00:00.000Z' }],
  wing_left: [{ id: 8, title: '날개 배너 위치', image: 'https://media.example.com/w.webp', link_url: 'https://ad.example.com' }],
};
const slot = bannerSlot('top', banners, 'ad-top');
assert.ok(slot.includes('data-nosnippet'), 'banner slot data-nosnippet');
assert.ok(slot.includes('<img src="https://media.example.com/b.webp" alt="" aria-hidden="true" loading="lazy">'), 'banner img alt empty · decorative');
assert.ok(slot.includes('aria-label="하단뉴스 상단 배너"'), 'link keeps advertiser label as aria-label');
assert.ok(!slot.includes('alt="하단뉴스 상단 배너"'), 'internal position label is not an alt text');
const wing = renderWingBanners(banners);
assert.ok(wing.includes('data-nosnippet') && wing.includes('alt=""'), 'wing banner nosnippet + empty alt');

/* ---------------------------------- ④ 배너 공고 페이지 noindex ---------------------------------- */
const notice = renderBannerNoticePage({ ...base, banner: { id: 16, title: 'AdSense 수동 테스트', image: 'https://media.example.com/n.webp', media_type: 'image', notice_body: '', notice_image: '', link_url: '' } });
assert.equal(headOf(notice).robots, 'noindex,follow', 'banner notice page noindex');

/* ---------------------------------- ⑤ 로그인 테마(선택 설정) ---------------------------------- */
const plainLogin = loginPage({ settings: { site_name: '굿뉴스365', brand_color: '#1E3A8A', accent_color: '#F97316', site_type: 'classic', logo_url: '' } });
assert.ok(!plainLogin.includes('--login-bg-1'), 'no login theme when login_bg_color empty (brand palette kept)');
assert.ok(plainLogin.includes('--brand:#1E3A8A'), 'brand palette intact');
const skyLogin = loginPage({ settings: { site_name: '시사픽', brand_color: '#E81828', accent_color: '#00ADEF', site_type: 'magazine', logo_url: '', login_bg_color: '#00ADEF' } });
assert.ok(skyLogin.includes('--login-bg-1:#F0FAFE'), 'soft sky gradient start from logo sky blue');
assert.ok(skyLogin.includes('--login-bg-3:#9EE0F9') && skyLogin.includes('--login-btn:#007DAC'), 'sky tint gradient + readable deep-sky button');
assert.ok(skyLogin.includes('--login-link:#00729E') && skyLogin.includes('--login-copy:#005373'), 'readable link/copy colors');
assert.ok(!skyLogin.includes('--login-bg-1:#37') && skyLogin.includes('--login-bg-1:#F0FAFE'), 'login background vars come from the sky-blue login color, not the red brand');
assert.ok(skyLogin.includes('/assets/admin.css?v=37'), 'login page css v29');

console.log('PASS v1482-seo-snippet');
