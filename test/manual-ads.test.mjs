// v14.44: 수동 Google AdSense 배너 — DB 컬럼 · 렌더(bannerSlot·wing) · 기기 필터 · 관리자 폼/목록 단위 테스트
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, BANNER_POSITIONS } from '../src/db.mjs';
import { bannerSlot, renderWingBanners, adsenseUnitHtml, renderHead, normalizeAdsenseClientId } from '../src/views/layout.mjs';
import { bannersPage, bannerFormPage } from '../src/views/admin.mjs';

const db = new DatabaseSync(':memory:');
initSchema(db);
const cols = db.prepare('PRAGMA table_info(banners)').all().map((c) => c.name);
for (const c of ['ad_type', 'ad_slot', 'ad_width', 'ad_height', 'ad_format', 'device']) assert.ok(cols.includes(c), 'banners.' + c);
assert.ok(BANNER_POSITIONS.main_mid && BANNER_POSITIONS.home_bottom, 'new home positions');

const st = getAllSettings(db);
assert.equal(st.adsense_client_id, '');
assert.equal(normalizeAdsenseClientId('8545285715317791'), 'ca-pub-8545285715317791');

// 공통 계정 · 시사픽 PC 기사 하단 720×90
const ad = { id: 501, title: 'AdSense 기사 하단 PC', position: 'article_bottom', ad_type: 'adsense', ad_slot: '3219561135', ad_width: 720, ad_height: 90, ad_format: '', device: 'pc', image: '' };
const adM = { id: 502, title: 'AdSense 기사 하단 모바일', position: 'article_bottom', ad_type: 'adsense', ad_slot: '9401826102', ad_width: 320, ad_height: 100, ad_format: '', device: 'mobile', image: '' };
const img = { id: 503, title: '기관 배너', position: 'section', media_type: 'gif', image: '/uploads/x.gif', link_url: 'https://example.com', device: 'all' };

// 1) adsenseUnitHtml — 고정 크기
let u = adsenseUnitHtml(ad, 'ca-pub-8545285715317791');
assert.ok(u.includes('<ins class="adsbygoogle" style="display:inline-block;width:720px;height:90px" data-ad-client="ca-pub-8545285715317791" data-ad-slot="3219561135"></ins>'));
assert.ok(u.includes('<script>(adsbygoogle = window.adsbygoogle || []).push({});</script>'));
// 게시자 ID 없음 · 슬롯 이상 → 빈 문자열(그리지 않음)
assert.equal(adsenseUnitHtml(ad, ''), '');
assert.equal(adsenseUnitHtml({ ...ad, ad_slot: 'abc' }, 'ca-pub-8545285715317791'), '');
// 반응형(v15.15): 공식 CSS 미디어쿼리 고정 크기 — 모바일 320×100 · 태블릿 468×60 · 데스크톱 728×90
u = adsenseUnitHtml({ ...ad, ad_format: 'auto' }, 'ca-pub-8545285715317791');
assert.ok(u.includes('style="display:block"') && u.includes('class="adsbygoogle onjo_ad_501"') && u.includes('.onjo_ad_501{width:320px;height:100px}'));
assert.ok(!u.includes('data-ad-format') && !u.includes('data-full-width-responsive'), 'v15.15: no auto/full-width-responsive (height auto growth fix)');
assert.ok(!u.includes('width:720px'));
// 슬롯은 숫자만 남기고 이스케이프되어 안전하다
u = adsenseUnitHtml({ ...ad, ad_slot: '3219561135"><x' }, 'ca-pub-8545285715317791');
assert.ok(u.includes('data-ad-slot="3219561135"') && !u.includes('<x'));

// 2) bannerSlot — PC 요청: pc 전용만, 모바일 전용은 빠진다
const pc = { article_bottom: [ad, adM], section: [img], __client: 'ca-pub-8545285715317791', __mobile: false };
let html = bannerSlot('article_bottom', pc);
assert.ok(html.includes('data-banner-id="501"') && html.includes('ad-dev-pc') && html.includes('data-ad-type="adsense"') && html.includes('data-ad-slot="3219561135"'));
assert.ok(!html.includes('data-banner-id="502"') && !html.includes('9401826102'));
// 게시자 ID 없으면 AdSense 슬롯은 비어 있다(이미지 배너는 그대로)
let noClient = bannerSlot('article_bottom', { ...pc, __client: '' });
assert.equal(noClient, '');
assert.ok(bannerSlot('section', { ...pc, __client: '' }).includes('data-banner-id="503"'));
// 모바일 요청: 모바일 전용만
const mob = { ...pc, __mobile: true };
html = bannerSlot('article_bottom', mob);
assert.ok(html.includes('data-banner-id="502"') && html.includes('ad-dev-mobile') && html.includes('width:320px;height:100px'));
assert.ok(!html.includes('data-banner-id="501"'));
// 섞여 있는 슬롯: 이미지 + AdSense
const mix = { section: [img, { ...ad, id: 504, device: 'all' }], __client: 'ca-pub-8545285715317791', __mobile: false };
html = bannerSlot('section', mix);
assert.ok(html.includes('data-banner-id="503"') && html.includes('data-banner-id="504"') && html.includes('ad-item ad-adsense'));

// 3) 날개 — PC 넓은 화면 고정 자리에도 AdSense(120×240 등)
const wing = { wing_left: [{ ...ad, id: 601, position: 'wing_left', ad_slot: '8102338250', ad_width: 120, ad_height: 240 }], __client: 'ca-pub-8545285715317791', __mobile: false };
html = renderWingBanners(wing);
assert.ok(html.includes('wing-banner wing-left') && html.includes('width:120px;height:240px') && html.includes('data-ad-slot="8102338250"'));
assert.equal(renderWingBanners({ ...wing, __mobile: true }), '');

// 4) <head> adsbygoogle 로더 — 설정에 게시자 ID가 있을 때만
const head = renderHead({ settings: { ...st, site_name: '테스트', site_url: 'https://example.com', adsense_client_id: 'ca-pub-8545285715317791' }, title: 't', description: 'd' });
assert.ok(head.includes('adsbygoogle.js?client=ca-pub-8545285715317791'));
const headOff = renderHead({ settings: { ...st, site_name: '테스트', site_url: 'https://example.com' }, title: 't', description: 'd' });
assert.ok(!headOff.includes('adsbygoogle.js'));

// 5) 관리자 폼·목록
const ua = { id: 1, username: 'admin', display_name: '관리자', role: 'admin' };
const form = bannerFormPage({ settings: { ...st, adsense_client_id: 'ca-pub-8545285715317791' }, user: ua, csrf: 'c', banner: ad, isNew: false, query: new URLSearchParams() });
assert.ok(form.includes('name="ad_type"') && form.includes('name="ad_slot"') && form.includes('name="ad_width"') && form.includes('name="ad_height"') && form.includes('name="ad_format"') && form.includes('name="device"'));
assert.ok(form.includes('value="3219561135"') && form.includes('value="720"') && form.includes('value="90"'));
assert.ok(form.includes('type="radio" name="device" value="pc" checked)') || form.includes('type="radio" name="device" value="pc" checked>'), '기기 선택 단추(PC만 표시)');
assert.ok(form.includes('type="radio" name="device" value="all"') && form.includes('type="radio" name="device" value="mobile"'), '기기 선택 단추 3종');
assert.ok(form.indexOf('id="adsenseFields"') > 0 && form.indexOf('id="imageFields"') > 0);
const list = bannersPage({ settings: st, user: ua, csrf: 'c', banners: [ad, img], query: new URLSearchParams() });
assert.ok(list.includes('AdSense 수동 단위') && list.includes('slot 3219561135') && list.includes('PC 전용') && list.includes('banner-adsense-ph'));

console.log('manual-ads.test.mjs OK');
