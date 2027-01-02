// v15.38: 애드센스 수익 구멍 3곳 일괄 개선 — 공통 템플릿 단위 테스트
//  ① 기사 본문 중간(article_mid) 광고 — 4문단 이상 기사만, 3번째 문단 뒤 딱 1칸 · DB 본문 불변
//  ② 큰 PC 리더보드(970×90) — 컨테이너 폭(광고폭+48px) 이상에서만 노출(좁은 PC·모바일 가로 넘침 0)
//  ③ 목록·카테고리 하단(list_bottom) 모바일 320×100 1칸 — PC에는 PC 전용 배너만
//  ④ 기존 v15.15 반응형/고정 크기 규칙·수익광고 보호(ad-guard) 그대로 보존
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { spliceMidBanner, bannerSlot, adsenseUnitHtml, adsenseWideUnit, adsenseExactSizeClass } from '../src/views/layout.mjs';
import { renderArticlePage, renderCategoryPage } from '../src/views/pages.mjs';
import { DEFAULT_SETTINGS, BANNER_POSITIONS, initSchema } from '../src/db.mjs';
import { isProtectedAdBanner } from '../src/ad-guard.mjs';
import { ADSENSE_STANDARD_VERSION, ADSENSE_STANDARD_RULES, ADSENSE_STANDARD_SLOTS, standardBannerSpecs, syncStandardAdsenseBanners } from '../src/adsense-standard.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const pagesSrc = read('src/views/pages.mjs');
const CLIENT = 'ca-pub-8545285715317791';
const P = (n) => `<p><span class="bl">문단 ${n} 본문입니다.</span></p>`;

/* ---------------- ① spliceMidBanner — 4문단 이상만 3문단 뒤 1칸 ---------------- */
// 4문단: 3번째 </p> 뒤에 정확히 1번, 4번째 문단 앞에
{
  const body = [P(1), P(2), P(3), P(4)].join('\n');
  const out = spliceMidBanner(body, '<div class="ad-slot ad-article_mid">AD</div>');
  assert.equal(out.split('ad-slot ad-article_mid').length - 1, 1, 'mid ad exactly once');
  const adAt = out.indexOf('ad-article_mid');
  const p3 = out.indexOf('문단 3 본문입니다.');
  const p4 = out.indexOf('문단 4 본문입니다.');
  assert.ok(p3 < adAt && adAt < p4, 'mid ad sits after paragraph 3 and before paragraph 4');
  assert.equal((out.match(/<\/p>/g) || []).length, 4, 'all 4 paragraphs preserved');
  assert.ok(out.includes(P(1)) && out.includes(P(2)) && out.includes(P(3)) && out.includes(P(4)), 'paragraph html untouched');
  // 넣은 광고를 도로 빼면 원문 문단 경계와 같다(내용 손실 0)
  assert.equal(out.replace(/\n?<div class="ad-slot ad-article_mid">AD<\/div>/, ''), body, 'removing the ad restores the original body html');
}
// 5문단도 3번째 뒤 1칸
{
  const body = [P(1), P(2), P(3), P(4), P(5)].join('\n');
  const out = spliceMidBanner(body, 'AD');
  assert.equal(out.split('AD').length - 1, 1);
  assert.ok(out.indexOf('문단 3 본문입니다.') < out.indexOf('AD') && out.indexOf('AD') < out.indexOf('문단 4 본문입니다.'));
}
// 1~3문단 단신: 본문 중간 광고 없음(맨 끝에 붙이지도 않는다)
for (const n of [1, 2, 3]) {
  const body = Array.from({ length: n }, (_, i) => P(i + 1)).join('\n');
  assert.equal(spliceMidBanner(body, 'AD'), body, `${n}문단 단신에는 mid 광고 미삽입`);
}
// 광고 html 이 없으면 본문 그대로
assert.equal(spliceMidBanner([P(1), P(2), P(3), P(4)].join('\n'), ''), [P(1), P(2), P(3), P(4)].join('\n'));
// 문단 사이 <figure> 가 있어도 </p> 기준으로만 센다
{
  const body = `${P(1)}\n<figure class="art-inline-photo"><img src="/x.webp"></figure>\n${P(2)}\n${P(3)}\n${P(4)}`;
  const out = spliceMidBanner(body, 'AD');
  assert.ok(out.indexOf('문단 3 본문입니다.') < out.indexOf('AD') && out.indexOf('AD') < out.indexOf('문단 4 본문입니다.'));
}

/* ---------------- ② 기사 렌더 — 긴 기사만 본문 중간 1칸, 헤드라인 위 광고 0, DB 본문 불변 ---------------- */
const settings = { ...DEFAULT_SETTINGS, site_name: '테스트뉴스', site_url: 'https://example.kr', domain: 'example.kr', adsense_client_id: CLIENT };
const cats = [{ id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null }];
const baseArticle = {
  id: 1538, title: '테스트 기사 제목입니다', subtitle: '', body: '',
  ai_summary: '', tags: '', category_id: 1, category_name: '사회', category_slug: 'society',
  parent_category_name: '', parent_category_slug: '', reporter: '김부원', reporter_email: '',
  status: 'published', embargo_at: null, published_at: '2027-01-03T00:00:00.000Z', created_at: '2027-01-03T00:00:00.000Z', updated_at: '2027-01-03T00:00:00.000Z',
  image: '', image_caption: '', image_credit: '', image_layout: '', body_layout: '', is_top: 0, is_breaking: 0,
  is_main_photo: 0, is_main_video: 0, body_prefix: 0, article_type: 'news', video_url: '', video_orientation: '', views: 0, source: 'admin',
};
const midPc = { id: 71, title: 'GN article_mid PC 728×100', position: 'article_mid', ad_type: 'adsense', ad_slot: '6587532873', ad_width: 728, ad_height: 100, ad_format: '', device: 'pc', image: '', media_type: 'image', link_url: '', active: 1, sort: 1 };
const midM = { id: 72, title: 'GN article_mid 모바일 320×150', position: 'article_mid', ad_type: 'adsense', ad_slot: '3266914169', ad_width: 320, ad_height: 150, ad_format: '', device: 'mobile', image: '', media_type: 'image', link_url: '', active: 1, sort: 2 };
const mkBanners = (mobile) => ({ article_mid: [midPc, midM], article_bottom: [], __client: CLIENT, __mobile: mobile });
const render = (body, mobile = false, banners = null) => renderArticlePage({
  settings, categories: cats,
  article: { ...baseArticle, body },
  related: [], rankingList: [], sideSections: [], banners: banners || mkBanners(mobile), tickerItems: [], lastEdited: '',
  comments: null, captcha: null, viewerIsAdmin: false, viewerCsrf: '',
});

const T = (n) => `문단 ${n} 본문입니다.`; // 기사 본문은 평문(빈 줄로 문단 구분) → bodyToHtml 이 <p> 로 감싼다
const longBody = [1, 2, 3, 4, 5].map(T).join('\n\n');
const htmlPc = render(longBody, false);
assert.equal((htmlPc.match(/ad-article_mid/g) || []).length, 1, 'PC: article_mid slot rendered exactly once');
assert.equal((htmlPc.match(/data-ad-slot="6587532873"/g) || []).length, 1, 'PC 긴 기사: article_mid PC 728×100 슬롯 1개');
assert.ok(!htmlPc.includes('3266914169'), 'PC 에서는 모바일 중간 단위 미노출');
assert.ok(htmlPc.includes('style="display:inline-block;width:728px;height:100px"'), 'PC 728×100 고정 크기 그대로');
const artPc = htmlPc.indexOf('class="art-body');
const artHtmlPc = htmlPc.slice(artPc);
assert.ok(htmlPc.indexOf('data-ad-slot="6587532873"') > artPc, 'mid ad is inside the article body');
assert.ok(htmlPc.indexOf('class="art-title"') < htmlPc.indexOf('data-ad-slot="6587532873"'), 'headline comes before any ad (헤드라인 위 광고 0)');
assert.ok(artHtmlPc.indexOf('문단 3 본문입니다.') < artHtmlPc.indexOf('data-ad-slot="6587532873"') && artHtmlPc.indexOf('data-ad-slot="6587532873"') < artHtmlPc.indexOf('문단 4 본문입니다.'), 'PC: 3문단 뒤 · 4문단 앞');
assert.ok(artHtmlPc.includes('문단 4 본문입니다.') && artHtmlPc.includes('문단 5 본문입니다.'), '본문 문단 손상 없음');

const htmlM = render(longBody, true);
assert.equal((htmlM.match(/data-ad-slot="3266914169"/g) || []).length, 1, '모바일 긴 기사: article_mid 모바일 320×150 슬롯 1개');
assert.ok(!htmlM.includes('6587532873'), '모바일에서는 PC 중간 단위 미노출');
assert.ok(htmlM.includes('.onjo_ad_72{width:320px;height:150px}'), '모바일 320×150 exact-size class');
assert.ok(htmlM.includes('@media (min-width:500px){.onjo_ad_72{width:468px;height:60px}}'), 'v15.15 tablet fixed size kept');
assert.ok(!/data-ad-format|data-full-width-responsive/.test(htmlM), 'no auto-grow attributes (v15.15 kept)');

// 3문단 이하 단신에는 중간 광고 없음(PC·모바일)
for (const n of [1, 2, 3]) {
  const shortBody = Array.from({ length: n }, (_, i) => T(i + 1)).join('\n\n');
  const h = render(shortBody, false);
  assert.ok(!h.includes('ad-article_mid') && !h.includes('6587532873'), `PC ${n}문단 단신: mid 광고 없음`);
  const hm = render(shortBody, true);
  assert.ok(!hm.includes('3266914169'), `모바일 ${n}문단 단신: mid 광고 없음`);
}
// DB 본문 불변 — 렌더에 쓴 article.body 가 그대로다
{
  const article = { ...baseArticle, body: longBody };
  renderArticlePage({ settings, categories: cats, article, related: [], rankingList: [], sideSections: [], banners: mkBanners(false), tickerItems: [], lastEdited: '', comments: null, captcha: null, viewerIsAdmin: false, viewerCsrf: '' });
  assert.equal(article.body, longBody, 'render must not mutate stored article body');
}
// 수익광고 보호(v14.87) — 새 광고 배너들도 보호 대상
for (const b of [midPc, midM]) assert.equal(isProtectedAdBanner(b), true, 'new adsense banners remain delete-protected');

/* ---------------- ③ 큰 PC 리더보드 970×90 — 컨테이너 ≥970(뷰포트 1018px+)에서만 ---------------- */
{
  const wide = { id: 30, title: 'GN home_bottom PC 970×90', position: 'home_bottom', ad_type: 'adsense', ad_slot: '9563914538', ad_width: 970, ad_height: 90, ad_format: '', device: 'pc', image: '', media_type: 'image', link_url: '' };
  assert.equal(adsenseWideUnit(wide), true, '970×90 fixed PC is wide unit');
  for (const [w, h] of [[728, 100], [728, 90], [720, 90], [320, 150], [160, 600], [300, 100]]) {
    assert.equal(adsenseWideUnit({ ...wide, ad_width: w, ad_height: h }), false, `${w}×${h} is not wide`);
  }
  assert.equal(adsenseWideUnit({ ...wide, ad_format: 'auto', ad_width: 0, ad_height: 0 }), false, 'auto is not wide unit');
  const u = adsenseUnitHtml(wide, CLIENT);
  assert.ok(u.includes('<style>.ad-item.onjo_ad_30_box{display:none}@media (min-width:1018px){.ad-item.onjo_ad_30_box{display:flex}.onjo_ad_30{display:inline-block;width:970px;height:90px}}</style>'), 'wide 970×90 media-query box: ' + u.slice(0, 260));
  assert.ok(u.includes('<ins class="adsbygoogle onjo_ad_30" data-ad-client="' + CLIENT + '" data-ad-slot="9563914538"></ins>'), 'wide ins markup with slot 9563914538');
  assert.ok(!u.includes('style="display:inline-block;width:970px;height:90px"'), 'no unsized inline 970px box that would overflow narrow windows');
  assert.ok(u.includes('(adsbygoogle = window.adsbygoogle || []).push({});'), 'push script kept');
  // bannerSlot: item 에 wide box 클래스가 붙고 970×90 슬롯이 나온다
  const html = bannerSlot('home_bottom', { home_bottom: [wide], __client: CLIENT, __mobile: false });
  assert.ok(html.includes('class="ad-item ad-adsense ad-dev-pc onjo_ad_30_box"'), 'wide item box class');
  assert.ok(html.includes('data-ad-slot="9563914538"'), '970×90 slot rendered');
  assert.ok(html.includes('@media (min-width:1018px)'), 'breakpoint 1018px = 970 + 좌우 24px×2');
  // 모바일 PC-UA 무관하게 device pc 배너는 모바일 UA 에서 미노출(모바일은 별도 320×150 단위)
  assert.equal(bannerSlot('home_bottom', { home_bottom: [wide], __client: CLIENT, __mobile: true }), '', 'wide PC unit not rendered on mobile');
  // 970×90 모바일 짝(320×150)은 device mobile exact-size class
  const mob = { ...wide, id: 31, ad_slot: '3266914169', ad_width: 320, ad_height: 150, device: 'mobile' };
  const um = adsenseUnitHtml(mob, CLIENT);
  assert.ok(um.includes('.onjo_ad_31{width:320px;height:150px}'), 'mobile home 320×150 exact-size');
  assert.equal(bannerSlot('home_bottom', { home_bottom: [wide, mob], __client: CLIENT, __mobile: true }).includes('3266914169'), true, 'mobile sees its 320×150 unit');
  assert.equal(bannerSlot('home_bottom', { home_bottom: [wide, mob], __client: CLIENT, __mobile: false }).includes('3266914169'), false, 'PC does not see mobile unit');
}

/* ---------------- ④ 목록·카테고리 하단(list_bottom) — 모바일 320×100 1칸 ---------------- */
{
  assert.ok(BANNER_POSITIONS.list_bottom && /목록/.test(BANNER_POSITIONS.list_bottom.name), 'BANNER_POSITIONS.list_bottom registered');
  const pages = pagesSrc.split("bannerSlot('list_bottom'").length - 1;
  assert.ok(pages >= 6, 'list_bottom rendered on category / all / media / video / search list pages: ' + pages);
  const adM = { id: 81, title: '목록 하단 모바일 320×100', position: 'list_bottom', ad_type: 'adsense', ad_slot: '1974867426', ad_width: 320, ad_height: 100, ad_format: '', device: 'mobile', image: '', media_type: 'image', link_url: '', active: 1, sort: 1 };
  const adPc = { ...adM, id: 82, ad_slot: '5204857961', ad_width: 300, ad_height: 100, device: 'pc' };
  const bannersM = { list_bottom: [adM, adPc], top: [], __client: CLIENT, __mobile: true };
  const bannersPc = { ...bannersM, __mobile: false };
  const cat = { id: 1, slug: 'news', name: '뉴스', sort: 1, parent_id: null };
  const art = { ...baseArticle, id: 2, title: '목록 기사', image: '', published_at: '2027-01-03T00:00:00.000Z', created_at: '2027-01-03T00:00:00.000Z' };
  const frame = (banners) => renderCategoryPage({ settings, categories: cats, category: cat, children: [], parent: null, siblings: [], articles: [art], total: 1, page: 1, totalPages: 1, rankingList: [], sideSections: [], banners, tickerItems: [], lastEdited: '' });
  const mHtml = frame(bannersM);
  assert.ok(mHtml.includes('ad-slot ad-list_bottom ad-bottom'), 'category page renders list_bottom slot');
  assert.equal((mHtml.match(/data-ad-slot="1974867426"/g) || []).length, 1, 'mobile list_bottom: 320×100 slot exactly once');
  assert.ok(mHtml.includes('.onjo_ad_81{width:320px;height:100px}'), 'mobile 320×100 exact-size class');
  assert.ok(!mHtml.includes('5204857961'), 'PC banner hidden from mobile');
  const pHtml = frame(bannersPc);
  assert.ok(!pHtml.includes('1974867426'), 'mobile list_bottom not rendered on PC');
  assert.ok(pHtml.includes('5204857961'), 'PC list_bottom banner shown on PC');
  // 목록 하단은 기사 목록·페이지 넘김 뒤에 온다
  assert.ok(mHtml.indexOf('ad-list_bottom') > mHtml.indexOf('class="listing-main"'), 'list_bottom placed after the listing');
}

/* ---------------- ⑤ 기존 v15.15 규칙·보안 자산 보존 ---------------- */
{
  // PC 고정 728×90(8228808252)·300×100(5204857961)는 예전 그대로 인라인 고정 크기
  const plain = { id: 90, title: 'PC 728×90', ad_type: 'adsense', ad_slot: '8228808252', ad_width: 728, ad_height: 90, ad_format: '', device: 'pc', image: '' };
  assert.equal(adsenseUnitHtml(plain, CLIENT), `<ins class="adsbygoogle" style="display:inline-block;width:728px;height:90px" data-ad-client="${CLIENT}" data-ad-slot="8228808252"></ins><script>(adsbygoogle = window.adsbygoogle || []).push({});</script>`);
  // v15.15 반응형 auto: 모바일 320×100 기본 유지
  const auto = { ...plain, id: 91, ad_slot: '6052416060', ad_width: 0, ad_height: 0, ad_format: 'auto', device: 'all' };
  assert.ok(adsenseUnitHtml(auto, CLIENT).includes('.onjo_ad_91{width:320px;height:100px}'));
  // 광고 잘림용 overflow:hidden 규칙은 여전히 없다(정책 준수)
  const css = read('src/public/style.css');
  const adRule = (css.match(/\.ad-item\.ad-adsense\s*\{[^}]*\}/) || [''])[0];
  assert.ok(adRule.includes('overflow: visible'), 'v15.15 overflow:visible preserved');
  // v15.38: 사이드바 AdSense 자리는 사이드바 폭 안에 깔끔히 가둠(폭 초과·잘림 방지 CSS)
  const sideAdRule = (css.match(/\.ad-side \.ad-item\.ad-adsense\s*\{[^}]*\}/) || [''])[0];
  assert.ok(sideAdRule.includes('max-width: 100%') && sideAdRule.includes('overflow: hidden'), 'side adsense contained within sidebar width');
  // 클래스 이름 규칙(영문 시작·영문/숫자/밑줄)
  assert.match(adsenseExactSizeClass({ id: 30 }), /^[A-Za-z][A-Za-z0-9_]*$/);
}

/* ---------------- ⑥ 온조 애드센스 표준 배치 규격 (v15.38 standard v1) ---------------- */
{
  assert.equal(ADSENSE_STANDARD_VERSION, 'v15.38');
  assert.deepEqual(ADSENSE_STANDARD_SLOTS.map((s) => s.key), ['home_mid_wide', 'home_side', 'article_mid', 'article_bottom', 'list_bottom_mobile', 'wing_pc'], '표준 슬롯 6종');
  assert.equal(ADSENSE_STANDARD_RULES.adAboveHeadline, false, '헤드라인 위 광고 금지');
  assert.deepEqual(ADSENSE_STANDARD_RULES.articleMid, { minParagraphs: 4, afterParagraph: 3, maxPerArticle: 1 }, '4문단 이상 · 3문단 뒤 · 1칸');
  assert.equal(ADSENSE_STANDARD_RULES.autoAds, false, '자동 광고 금지');
  assert.equal(ADSENSE_STANDARD_RULES.adsenseDeleteGuard, true, '수익광고 보호 유지');
  assert.equal(ADSENSE_STANDARD_RULES.securityHeaders, 5, '보안 헤더 5종 유지');
  assert.equal(ADSENSE_STANDARD_RULES.createSlots, false, '새 슬롯 임의 생성 금지');
  const sizeOf = (key, dev) => { const s = ADSENSE_STANDARD_SLOTS.find((x) => x.key === key); return [s.devices[dev].width, s.devices[dev].height]; };
  assert.deepEqual(sizeOf('home_mid_wide', 'pc'), [970, 90]);
  assert.deepEqual(sizeOf('home_mid_wide', 'mobile'), [320, 100]);
  assert.deepEqual(sizeOf('home_side', 'pc'), [300, 250]);
  assert.deepEqual(sizeOf('article_mid', 'pc'), [728, 90]);
  assert.deepEqual(sizeOf('article_mid', 'mobile'), [320, 100]);
  assert.deepEqual(sizeOf('article_bottom', 'pc'), [728, 90]);
  assert.deepEqual(sizeOf('article_bottom', 'mobile'), [320, 100]);
  assert.deepEqual(sizeOf('list_bottom_mobile', 'mobile'), [320, 100]);
  assert.deepEqual(sizeOf('wing_pc', 'pc'), [160, 600]);

  // 슬롯 ID만 넣으면 코드 수정 없이 표준 배너 스펙이 나온다
  const slots = {
    home_mid_wide: { pc: '9563914538', mobile: '3266914169', mobile_width: 320, mobile_height: 150 },
    home_side: { pc: '5204857961', pc_width: 300, pc_height: 100 },
    article_mid: { pc: '6587532873', pc_width: 728, pc_height: 100, mobile: '3266914169', mobile_width: 320, mobile_height: 150 },
    article_bottom: { pc: '8228808252', mobile: '1974867426' },
    list_bottom_mobile: { mobile: '1974867426', mobile_width: 320, mobile_height: 100 },
    wing_pc: { left: '8102338250', left_width: 120, left_height: 240 },
  };
  const specs = standardBannerSpecs(slots);
  assert.equal(specs.length, 9, '6종 → PC/모바일 분리 총 9칸(wing 좌측 1)');
  for (const s of specs) {
    assert.ok(s.title.startsWith('[온조 표준] ') && s.ad_type === 'adsense', 'standard title/tag');
    assert.equal(isProtectedAdBanner(s), true, '표준 배너도 수익광고 보호 대상');
  }
  const find = (key, dev, pos) => specs.find((s) => s.key === key && s.device === dev && s.position === pos);
  assert.deepEqual([find('home_mid_wide', 'pc', 'home_bottom').ad_width, find('home_mid_wide', 'pc', 'home_bottom').ad_height, find('home_mid_wide', 'pc', 'home_bottom').ad_slot], [970, 90, '9563914538']);
  assert.deepEqual([find('home_mid_wide', 'mobile', 'home_bottom').ad_width, find('home_mid_wide', 'mobile', 'home_bottom').ad_height, find('home_mid_wide', 'mobile', 'home_bottom').ad_slot], [320, 150, '3266914169']);
  assert.ok(find('home_side', 'pc', 'side') && find('home_side', 'pc', 'side').ad_width === 300 && find('home_side', 'pc', 'side').ad_height === 100);
  assert.ok(find('article_mid', 'pc', 'article_mid') && find('article_mid', 'mobile', 'article_mid'));
  assert.ok(find('article_bottom', 'pc', 'article_bottom') && find('article_bottom', 'mobile', 'article_bottom'));
  assert.ok(find('list_bottom_mobile', 'mobile', 'list_bottom') && !specs.some((s) => s.key === 'list_bottom_mobile' && s.device === 'pc'), '목록 하단은 모바일 전용');
  assert.equal(find('wing_pc', 'pc', 'wing_left').ad_slot, '8102338250');
  assert.equal(ADSENSE_STANDARD_SLOTS.length, 6);
  // 잘못된 슬롯 ID는 거부
  assert.throws(() => standardBannerSpecs({ article_mid: { pc: 'abc' } }), /슬롯 ID/);

  // DB 반영(멱등) — 기존 일반 배너는 건드리지 않는다
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  db.prepare('INSERT INTO banners (title, position, media_type, image, link_url, notice_body, notice_image, ad_type, ad_slot, ad_width, ad_height, ad_format, device, starts_at, ends_at, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run('일반 이미지 배너', 'strip', 'gif', '/uploads/x.gif', 'https://example.com', '', '', 'image', '', 0, 0, '', 'pc', null, null, 1, 99, '2027-01-01T00:00:00.000Z');
  const r1 = syncStandardAdsenseBanners(db, slots, { now: '2027-01-03T00:00:00.000Z' });
  assert.equal(r1.created.length, 9);
  assert.equal(r1.updated.length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM banners').get().c, 10, '기존 1 + 표준 9');
  const rows = db.prepare("SELECT * FROM banners WHERE title LIKE '[온조 표준] %'").all();
  assert.equal(rows.length, 9);
  const homeWide = rows.find((b) => b.title.includes('home_mid_wide · PC'));
  assert.deepEqual([homeWide.position, homeWide.ad_slot, homeWide.ad_width, homeWide.ad_height, homeWide.device], ['home_bottom', '9563914538', 970, 90, 'pc']);
  // 다시 돌리면 unchanged (중복 생성 없음)
  const r2 = syncStandardAdsenseBanners(db, slots);
  assert.equal(r2.created.length, 0);
  assert.equal(r2.unchanged.length, 9);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM banners').get().c, 10);
  // 슬롯 ID를 바꾸면 그 배너만 updated
  const r3 = syncStandardAdsenseBanners(db, { ...slots, list_bottom_mobile: { mobile: '9401826102' } });
  assert.equal(r3.created.length, 0);
  assert.equal(r3.updated.length, 1);
  assert.equal(db.prepare("SELECT ad_slot FROM banners WHERE title LIKE '%list_bottom_mobile%'").get().ad_slot, '9401826102');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM banners WHERE title='일반 이미지 배너'").get().c, 1, '일반 배너 보존');
  db.close();

  // API 라우트·문서 존재
  assert.ok(read('server.mjs').includes('/api/onjo/adsense-standard'), 'API route registered');
  const apiSrc = read('src/routes/api.mjs');
  assert.ok(apiSrc.includes('export function getAdsenseStandard') && apiSrc.includes('export async function applyAdsenseStandard'), 'standard API handlers');
  assert.ok(existsSync(new URL('../docs/ADSENSE_STANDARD.md', import.meta.url)), 'docs/ADSENSE_STANDARD.md exists');
  const doc = read('docs/ADSENSE_STANDARD.md');
  for (const k of ['home_mid_wide', 'home_side', 'article_mid', 'article_bottom', 'list_bottom_mobile', 'wing_pc']) assert.ok(doc.includes(k), 'doc covers ' + k);
  assert.ok(doc.includes('헤드라인 위 광고 금지') && doc.includes('3문단 이하') && doc.includes('보안 헤더 5종') && doc.includes('수익광고 보호'), 'rules documented');
}

console.log('v1538-adsense-gaps.test.mjs OK');
