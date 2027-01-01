// v14.72: ① 배너 등록·수정판 '노출 기기' 선택 단추(전체 all / PC만 pc / 모바일만 mobile)
//             · 이미지·GIF·MP4 배너도 device 저장(이전 all 강제 해제) · 렌더 data-device + ad-dev-* + CSS 미디어 쿼리(680/681)
//             · 관리자 목록 기기 뱃지(전체 / PC / 모바일) · 홈 레이어 팝업도 기기 설정 준수
//          ② 홈 오피니언 박스 + /category/opinion 이 1차(category_id) + 2차(secondary_category_id) 모두 최신순 조회
//             (현장n이슈에 둔 [기자수첩]·[칼럼] 이 2차 카테고리 '오피니언'으로도 잡히게)
//          ③ PC 푸터 하단 컴팩트 — COPYRIGHT 줄을 위 글 바로 아래로 붙이고 배지·POWERED BY 하단선 유지
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, categoryScopeIds } from '../src/db.mjs';
import { bannerSlot, renderWingBanners, bannerDeviceOf, deviceAllows } from '../src/views/layout.mjs';
import { renderHomePopup } from '../src/views/home.mjs';
import { bannersPage, bannerFormPage } from '../src/views/admin.mjs';
import { renderCategoryPage } from '../src/views/pages.mjs';
import { visibleArticles, listVisibleArticles, listSearchVisible, countVisible } from '../src/store.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const adminCss = read('src/public/admin.css');
const layout = read('src/views/layout.mjs');
const adminView = read('src/views/admin.mjs');
const adminRoute = read('src/routes/admin.mjs');
const reader = read('src/routes/reader.mjs');
const storeSrc = read('src/store.mjs');
const pages = read('src/views/pages.mjs');
const home = read('src/views/home.mjs');

/* ---------------------------------- 0) 캐시 버스터 ---------------------------------- */
assert.ok(layout.includes('/assets/style.css?v=82'), 'style.css?v=69');
assert.ok(!layout.includes('/assets/style.css?v=68'), 'old style v66 removed');
assert.ok(adminView.includes('admin.css?v=38'), 'admin.css?v=38');
assert.ok(!adminView.includes('admin.css?v=25'), 'old admin.css v25 removed');

/* ---------------------------------- 1) 배너 노출 기기 선택 단추 ---------------------------------- */
// 라우트: 이미지 배너 device='all' 강제 해제
assert.ok(!adminRoute.includes("adHeight = 0; device = 'all';"), '이미지 배너 device=all 강제 제거');
assert.ok(adminRoute.includes("let device = ['all', 'pc', 'mobile'].includes(String(f.device || '')) ? String(f.device) : 'all';"), 'device 값 검증 유지');
assert.ok(adminRoute.includes('device=?,') && adminRoute.includes('device, starts_at, ends_at'), 'device 저장 유지');

// 폼: 3개 라디오 단추(단추를 눈에 보이게) + 기존 select 제거
assert.ok(!adminView.includes('<select name="device">'), '기존 select 제거');
for (const frag of [
  'class="dev-pick-field" role="radiogroup" aria-label="노출 기기"',
  'type="radio" name="device" value="all"',
  'type="radio" name="device" value="pc"',
  'type="radio" name="device" value="mobile"',
  '<span>전체 (PC + 모바일)</span>',
  '<span>PC만 표시</span>',
  '<span>모바일만 표시</span>',
]) assert.ok(adminView.includes(frag), frag);

// 목록 기기 뱃지
assert.ok(adminView.includes('banner-dev-badge is-') && adminView.includes("{{ all: '전체', pc: 'PC', mobile: '모바일' }[dv]}"), '목록 기기 뱃지');
assert.ok(adminCss.includes('.banner-dev-badge') && adminCss.includes('.dev-pick-field') && adminCss.includes('.dev-pick-opt:has(input:checked)'), 'admin.css 기기 단추·뱃지 스타일');

// 렌더: data-device + ad-dev-* 클래스 (이미지 배너 포함)
const pcImg = { id: 801, title: 'PC 이미지', position: 'section', media_type: 'gif', image: '/uploads/pc.gif', link_url: 'https://example.com', device: 'pc' };
const mobImg = { id: 802, title: '모바일 이미지', position: 'section', media_type: 'gif', image: '/uploads/mob.gif', link_url: 'https://example.com', device: 'mobile' };
const allImg = { id: 803, title: '공통 이미지', position: 'section', media_type: 'gif', image: '/uploads/all.gif', link_url: 'https://example.com', device: 'all' };

assert.equal(bannerDeviceOf(pcImg), 'pc');
assert.equal(bannerDeviceOf({}), 'all');
assert.equal(deviceAllows(pcImg, { __mobile: false }), true);
assert.equal(deviceAllows(pcImg, { __mobile: true }), false);
assert.equal(deviceAllows(mobImg, { __mobile: true }), true);
assert.equal(deviceAllows(mobImg, { __mobile: false }), false);
assert.equal(deviceAllows(allImg, { __mobile: true }), true);

const devMix = { section: [pcImg, mobImg, allImg], __client: '', __mobile: false };
let h = bannerSlot('section', devMix);
assert.ok(h.includes('data-banner-id="801"') && h.includes('data-device="pc"') && h.includes('ad-item ad-dev-pc'), 'PC 배너: ad-dev-pc + data-device');
assert.ok(!h.includes('data-banner-id="802"') && !h.includes('ad-dev-mobile'), 'PC 요청에서 모바일 배너 빠짐');
assert.ok(h.includes('data-banner-id="803"') && h.includes('data-device="all"'), '전체 배너는 PC에도');
assert.ok(!/ad-item ad-dev-all/.test(h), 'all 배너에는 ad-dev-* 없음');

const hMob = bannerSlot('section', { ...devMix, __mobile: true });
assert.ok(hMob.includes('data-banner-id="802"') && hMob.includes('data-device="mobile"') && hMob.includes('ad-item ad-dev-mobile'), '모바일 배너: ad-dev-mobile');
assert.ok(!hMob.includes('data-banner-id="801"') && !hMob.includes('ad-dev-pc'), '모바일 요청에서 PC 배너 빠짐');
assert.ok(hMob.includes('data-banner-id="803"'), '전체 배너는 모바일에도');

// 날개 배너도 같은 규칙
const wingPc = { wing_left: [{ ...pcImg, id: 901, position: 'wing_left' }], wing_right: [{ ...allImg, id: 902, position: 'wing_right' }], __client: '', __mobile: false };
const w = renderWingBanners(wingPc);
assert.ok(w.includes('wing-banner wing-left ad-dev-pc') && w.includes('data-device="pc"'), '날개 PC 배너 클래스·속성');
assert.ok(w.includes('wing-banner wing-right" data-device="all"'), '날개 전체 배너 data-device all');
assert.ok(!renderWingBanners({ ...wingPc, __mobile: true }).includes('wing-left'), '모바일 요청에서 PC 날개 숨김');

// CSS 미디어 쿼리 — pc 배너는 ≤680 숨김 · mobile 배너는 ≥681 숨김 (이미지·팝업 포함)
assert.ok(css.includes('@media (max-width: 680px) {\n  .ad-item.ad-dev-pc, .wing-banner.ad-dev-pc { display: none !important; }\n}'), '≤680 PC 배너 숨김');
assert.ok(css.includes('@media (min-width: 681px) {\n  .ad-item.ad-dev-mobile, .wing-banner.ad-dev-mobile { display: none !important; }\n}'), '≥681 모바일 배너 숨김');
assert.ok(css.includes('.home-popup-card.ad-dev-pc { display: none !important; }') && css.includes('.home-popup-card.ad-dev-mobile { display: none !important; }'), '팝업 카드 기기 규칙');

// 홈 레이어 팝업도 기기 설정 준수
const popupPc = { id: 701, title: '팝업 PC', position: 'popup', media_type: 'image', image: '/uploads/p1.png', device: 'pc' };
const popupMob = { id: 702, title: '팝업 모바일', position: 'popup', media_type: 'image', image: '/uploads/p2.png', device: 'mobile' };
const popupAll = { id: 703, title: '팝업 전체', position: 'popup', media_type: 'image', image: '/uploads/p3.png', device: 'all' };
const pDesk = renderHomePopup({ popup: [popupPc, popupMob, popupAll], __mobile: false });
assert.ok(pDesk.includes('data-popup-id="701"') && pDesk.includes('home-popup-card ad-dev-pc') && pDesk.includes('data-device="pc"'), 'PC 팝업 카드');
assert.ok(!pDesk.includes('data-popup-id="702"'), 'PC에서 모바일 팝업 빠짐');
assert.ok(pDesk.includes('data-popup-id="703"'), '전체 팝업은 PC에도');
const pMob = renderHomePopup({ popup: [popupPc, popupMob, popupAll], __mobile: true });
assert.ok(pMob.includes('data-popup-id="702"') && pMob.includes('home-popup-card ad-dev-mobile'), '모바일 팝업 카드');
assert.ok(!pMob.includes('data-popup-id="701"'), '모바일에서 PC 팝업 빠짐');
assert.ok(home.includes('deviceAllows(b, banners)'), '팝업 기기 필터 사용');
assert.ok(layout.includes('export function deviceAllows') && layout.includes('export function bannerDeviceOf'), 'deviceAllows·bannerDeviceOf 공개');

/* ---------------------------------- 2) 관리자 화면 렌더 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const st = getAllSettings(db);
const ua = { id: 1, username: 'admin', display_name: '관리자', role: 'admin' };
const imgBanner = { id: 803, title: '기관 배너', position: 'section', media_type: 'gif', image: '/uploads/x.gif', link_url: 'https://example.com', device: 'pc', ad_type: 'image', ad_slot: '', ad_width: 0, ad_height: 0, ad_format: '', starts_at: '', ends_at: '', active: 1, sort: 0 };
const adBanner = { id: 504, title: 'AdSense 기사 하단 PC', position: 'article_bottom', ad_type: 'adsense', ad_slot: '3219561135', ad_width: 720, ad_height: 90, ad_format: '', device: 'pc', image: '', media_type: 'image', link_url: '', starts_at: '', ends_at: '', active: 1, sort: 0 };

const formImg = bannerFormPage({ settings: st, user: ua, csrf: 'c', banner: imgBanner, isNew: false, query: new URLSearchParams() });
assert.ok(formImg.includes('class="dev-pick-field"'), '이미지 배너 수정판에도 노출 기기 단추');
assert.ok(formImg.includes('name="device" value="all"') && formImg.includes('name="device" value="pc" checked>') && formImg.includes('name="device" value="mobile"'), 'PC만 표시 단추 선택 상태');
assert.ok(formImg.includes('전체 (PC + 모바일)') && formImg.includes('PC만 표시') && formImg.includes('모바일만 표시'), '기기 단추 3종 라벨');
assert.ok(!formImg.includes('<select name="device">'), '기기 select 없음');
const formNew = bannerFormPage({ settings: st, user: ua, csrf: 'c', banner: null, isNew: true, query: new URLSearchParams() });
assert.ok(formNew.includes('name="device" value="all" checked>'), '새 배너 기본값 전체');
const formAd = bannerFormPage({ settings: { ...st, adsense_client_id: 'ca-pub-8545285715317791' }, user: ua, csrf: 'c', banner: adBanner, isNew: false, query: new URLSearchParams() });
assert.ok(formAd.includes('name="device" value="pc" checked>'), 'AdSense 배너도 같은 단추');

const listHtml = bannersPage({ settings: st, user: ua, csrf: 'c', banners: [imgBanner, adBanner, { ...imgBanner, id: 804, device: 'mobile', title: '모바일 배너' }, { ...imgBanner, id: 805, device: 'all', title: '전체 배너' }], query: new URLSearchParams() });
assert.ok(listHtml.includes('banner-dev-badge is-pc"') && listHtml.includes('>PC</span>'), '목록 PC 뱃지');
assert.ok(listHtml.includes('banner-dev-badge is-mobile"') && listHtml.includes('>모바일</span>'), '목록 모바일 뱃지');
assert.ok(listHtml.includes('banner-dev-badge is-all"') && listHtml.includes('>전체</span>'), '목록 전체 뱃지');

/* ---------------------------------- 3) 홈 오피니언·/category/opinion 1차 + 2차 조회 ---------------------------------- */
assert.ok(storeSrc.includes('(a.category_id IN (${categoryIds.map(() => \'?\').join(\',\')}) OR a.secondary_category_id IN (${categoryIds.map(() => \'?\').join(\',\')}))'), 'visibleArticles·listVisibleArticles 1차+2차 OR');
assert.ok(storeSrc.includes('(category_id IN (${categoryIds.map(() => \'?\').join(\',\')}) OR secondary_category_id IN (${categoryIds.map(() => \'?\').join(\',\')}))'), 'countVisible 1차+2차 OR');
assert.ok(reader.includes('categoryScopeIds(ctx.categories, opinionCat)'), '홈 오피니언 범위 = 오피니언 + 하위');
assert.ok(reader.includes('categoryScopeIds(ctx.categories, cat)'), '/category/* 범위 = 카테고리 + 하위');
assert.ok(reader.includes('store.listVisibleArticles(ctx.db, ctx.now, { categoryIds: scopeIds, limit: pageSize, offset: (page - 1) * pageSize })'), '/category 목록은 1·2차 범위 조회');
assert.ok(reader.includes('Number(a.secondary_category_id) !== Number(opinionCat.id)'), 'classic 최신 목록에서 2차 오피니언 중복 제외');

// 기능: 현장n이슈(1차) + 오피니언(2차) 기사가 오피니언 범위(1차+2차)에 최신순으로 잡힌다
const t0 = '2026-01-01T00:00:00.000Z';
const addCat = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)');
const fieldId = Number(addCat.run('field', '현장n이슈', 2, null, t0).lastInsertRowid);
const opinionId = Number(addCat.run('opinion', '오피니언', 5, null, t0).lastInsertRowid);
const columnId = Number(addCat.run('column', '칼럼', 2, opinionId, t0).lastInsertRowid);
const noteId = Number(addCat.run('reporter-note', '기자수첩', 1, opinionId, t0).lastInsertRowid);
const ins = db.prepare(`INSERT INTO articles (title, subtitle, body, status, article_type, category_id, secondary_category_id, published_at, created_at, updated_at, views, source) VALUES (?,?,?,'published','news',?,?,?,?,?,0,'admin')`);
const aFieldOpinion = Number(ins.run('[기자수첩] 현장n이슈+오피니언(2차)', '', '본문', fieldId, opinionId, '2026-12-09T09:32:00.000Z', '2026-12-09T09:32:00.000Z', '2026-12-09T09:40:00.000Z').lastInsertRowid);
const aColumn = Number(ins.run('[칼럼] 오피니언 하위 칼럼(1차)', '', '본문', columnId, null, '2025-04-08T04:00:00.000Z', '2025-04-08T04:00:00.000Z', '2025-04-08T04:00:00.000Z').lastInsertRowid);
const aFieldOnly = Number(ins.run('현장n이슈 일반 기사', '', '본문', fieldId, null, '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z').lastInsertRowid);
const now = '2026-12-31T12:00:00.000Z';
const cats = [
  { id: fieldId, slug: 'field', name: '현장n이슈', parent_id: null, sort: 2 },
  { id: opinionId, slug: 'opinion', name: '오피니언', parent_id: null, sort: 5 },
  { id: columnId, slug: 'column', name: '칼럼', parent_id: opinionId, sort: 2 },
  { id: noteId, slug: 'reporter-note', name: '기자수첩', parent_id: opinionId, sort: 1 },
];
const opinionScope = categoryScopeIds(cats, cats[1]);
assert.deepEqual(opinionScope, [opinionId, columnId, noteId], '오피니언 범위 = 오피니언 + 칼럼 + 기자수첩');

// 홈 오피니언 박스 (visibleArticles)
const homeOpinion = visibleArticles(db, now, { categoryIds: opinionScope, limit: 5 });
assert.deepEqual(homeOpinion.map((a) => a.id), [aFieldOpinion, aColumn], '홈 오피니언: 2차 카테고리(오피니언) 기사 + 하위 칼럼, 최신순');
assert.equal(homeOpinion[0].secondary_category_slug, 'opinion', '2차 카테고리 이름 조인');
assert.ok(!homeOpinion.some((a) => a.id === aFieldOnly), '2차가 없는 일반 현장n이슈 기사는 빠짐');

// /category/opinion 목록 (listVisibleArticles)
const opinionList = listVisibleArticles(db, now, { categoryIds: opinionScope, limit: 15, offset: 0 });
assert.deepEqual(opinionList.map((a) => a.id), [aFieldOpinion, aColumn], '/category/opinion: 1차+2차 최신순');
// 1차 카테고리(현장n이슈)는 그대로 2건
const fieldList = listVisibleArticles(db, now, { categoryIds: categoryScopeIds(cats, cats[0]), limit: 15, offset: 0 });
assert.deepEqual(fieldList.map((a) => a.id), [aFieldOnly, aFieldOpinion], '현장n이슈 목록 유지(최신순)');
// 건수도 2건 (1차+2차)
assert.equal(countVisible(db, now, { categoryIds: opinionScope }), 2, 'countVisible 1차+2차 합산');
assert.equal(countVisible(db, now, { categoryIds: categoryScopeIds(cats, cats[0]) }), 2, '현장n이슈 건수 유지');

/* ---------------------------------- 4) PC 푸터 하단 컴팩트 ---------------------------------- */
const footerCss = css.slice(css.indexOf('/* v14.72 — PC 푸터 하단 컴팩트'));
assert.ok(footerCss.length > 0, 'v14.72 푸터 규칙 블록');
for (const rule of [
  '.footer-bottom-row { align-items: stretch; margin-top: 20px; }',
  '.footer-bottom-row .footer-inc-row { margin-top: auto; padding-top: 16px; }',
  '.footer-end { display: grid; grid-template-columns: auto auto; align-content: space-between; align-items: center; justify-items: end; gap: 10px 8px; }',
  '.footer-end .powered-by { grid-column: 1 / -1; justify-self: end; transform: none; }',
]) assert.ok(footerCss.includes(rule), rule);
assert.ok(!css.includes('/* v14.71 추가 요청 — PC 푸터 하단'), '이전 v14.71 푸터 블록 제거');

/* ---------------------------------- 5) 목록 발췌·첫 사진 회귀 (지니 12:02 리뷰 — substr(body,1,900) 경계) ---------------------------------- */
assert.ok(storeSrc.includes('AS body_img_tag'), '목록 조회에 본문 첫 <img> 앞부분(body_img_tag) 컬럼');
assert.ok(storeSrc.includes('function fillListImages'), '목록 첫 사진 폴백 헬퍼');
assert.ok(storeSrc.includes("delete a.body_img_tag"), '헬퍼 컬럼은 응답 행에서 제거');
assert.ok(pages.includes("text = text.replace(/<[^>]*$/, ' ');"), '잘린 미완성 태그 꼬리 제거');
assert.ok(pages.includes('data:image'), 'data:image 조각 정리');

const listSettings = { ...st, site_name: '굿뉴스365', site_type: 'feed', site_url: 'https://example.com', enable_translate: '0', donation_enabled: '0' };
const renderList = (articles) => renderCategoryPage({ settings: listSettings, categories: cats, category: cats[0], children: [], parent: null, siblings: [], articles, total: articles.length, page: 1, totalPages: 1, rankingList: [], sideSections: [], banners: {}, tickerItems: [], lastEdited: '' });

// 5-1) 긴 data:image 태그가 substr 900자에서 중간 잘림 → 발췌에 &lt;img·data:image 가 새지 않는다
const dataImgBody = '[굿뉴스365] 첫 문단 문장입니다. '.repeat(22) + '<img src="data:image/png;base64,' + 'B'.repeat(3000) + '" alt="데이터 사진">' + ' 마지막 문장.';
const aCut = Number(ins.run('긴 data 이미지 태그 중간 잘림', '', dataImgBody, fieldId, null, '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z').lastInsertRowid);
const cutRow = listVisibleArticles(db, now, { limit: 60, offset: 0 }).find((r) => r.id === aCut);
assert.ok(cutRow, '잘린 기사 행');
assert.equal(Array.from(String(cutRow.body)).length, 900, '목록 본문은 substr 900자');
assert.ok(!String(cutRow.body).includes('>'), '회귀 조건: 900자 끝이 미완성 <img 태그 중간에서 잘림');
const cutHtml = renderList([cutRow]);
const cutEx = /<p class="lc-excerpt[^"]*">([\s\S]*?)<\/p>/.exec(cutHtml);
assert.ok(cutEx && cutEx[1].length > 20, '잘린 본문도 발췌를 그린다');
assert.ok(!/&lt;img|&lt;\/?img|<img|data:image/i.test(cutEx[1]), '발췌에 잘린 img 태그·data:image 없음: ' + cutEx[1].slice(-60));
assert.ok(cutEx[1].includes('첫 문단 문장입니다'), '본문 앞 글자는 그대로');

// 5-2) 대표 이미지가 비어 있고 본문 첫 사진이 900자 뒤 → 목록 첫 사진 폴백(이전엔 사라졌음)
const lateBody = '현장 취재 소개 문장입니다. '.repeat(70) + '<img src="https://media.example.com/late-photo.jpg" alt="뒤쪽 사진">' + ' 마무리 문장.';
const aLate = Number(ins.run('본문 뒤쪽 첫 사진 폴백', '', lateBody, fieldId, null, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z').lastInsertRowid);
const lateRow = listVisibleArticles(db, now, { limit: 60, offset: 0 }).find((r) => r.id === aLate);
assert.ok(lateRow, '늦은 사진 기사 행');
assert.ok(!String(lateRow.body).includes('<img'), '회귀 조건: 900자 본문에는 첫 사진이 없음');
assert.equal(lateRow.image, 'https://media.example.com/late-photo.jpg', '900자 뒤 첫 <img> 를 대표 사진으로 폴백');
assert.ok(!Object.prototype.hasOwnProperty.call(lateRow, 'body_img_tag'), '헬퍼 컬럼은 응답에서 제거');
const lateHtml = renderList([lateRow]);
assert.ok(lateHtml.includes('src="https://media.example.com/late-photo.jpg"'), '목록 썸네일에 900자 뒤 사진 사용');
// 검색 목록도 같은 폴백
const foundLate = listSearchVisible(db, '본문 뒤쪽 첫 사진 폴백', now, { limit: 10, offset: 0 }).find((r) => r.id === aLate);
assert.equal(foundLate && foundLate.image, 'https://media.example.com/late-photo.jpg', '검색 목록도 같은 첫 사진 폴백');
// 대표 이미지가 있으면 본문 첫 사진으로 덮지 않는다
const aOwn = Number(ins.run('대표 이미지 있음', '', lateBody, fieldId, null, '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z').lastInsertRowid);
db.prepare('UPDATE articles SET image = ? WHERE id = ?').run('https://media.example.com/own.jpg', aOwn);
const ownRow = listVisibleArticles(db, now, { limit: 60, offset: 0 }).find((r) => r.id === aOwn);
assert.equal(ownRow.image, 'https://media.example.com/own.jpg', '대표 이미지 우선');

console.log('PASS v1472-banner-device-and-opinion-secondary');
