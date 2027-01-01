// v15.15: 모바일 구글 애드센스 거대 광고·잘림 수정 — 공식 CSS 미디어쿼리 고정 크기 방식
//  · 원인: 모바일 기사 하단 etc. AdSense 슬롯이 고정 크기 인라인 스타일(320×100)·data-ad-format="auto"
//    + data-full-width-responsive="true" 로 나가 구글이 <ins> 높이를 auto 로 늘려 세로형 카드(수백 px)가
//    뜨고 오른쪽이 잘림.
//  · 수정: Google 애드센스 고객센터 9183363 '화면 폭에 따른 정확한 광고 단위 크기 지정' 공식 방식.
//    - 모바일 전용·반응형(auto/fluid·크기 없음) 배너 → 인라인 <style> 고유 클래스가
//      모바일 320×100 / 태블릿 468×60 / 데스크톱 728×90 으로 고정.
//    - data-ad-format="auto" · data-full-width-responsive 는 넣지 않는다.
//    - overflow:hidden 강제 크롭 없음(정책 위반 방지) · PC 고정 크기 배너는 기존 그대로.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bannerSlot, adsenseUnitHtml, adsenseExactSizeClass } from '../src/views/layout.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/style.css');
const layoutSrc = read('src/views/layout.mjs');
const CLIENT = 'ca-pub-8545285715317791';

/* ---------------- ① 실제 운영 모바일 기사 하단 배너(320×100 · device mobile) ---------------- */
const gnMobile = { id: 21, title: '굿뉴스365 모바일 기사 하단', position: 'article_bottom', ad_type: 'adsense', ad_slot: '1974867426', ad_width: 320, ad_height: 100, ad_format: '', device: 'mobile', image: '', media_type: 'image', link_url: '' };
let u = adsenseUnitHtml(gnMobile, CLIENT);
assert.equal(adsenseExactSizeClass(gnMobile), 'onjo_ad_21', 'unique safe class name per banner id');
assert.ok(u.startsWith('<style>.onjo_ad_21{width:320px;height:100px}@media (min-width:500px){.onjo_ad_21{width:468px;height:60px}}@media (min-width:800px){.onjo_ad_21{width:728px;height:90px}}</style>'), 'official inline <style> exact size per screen width: ' + u.slice(0, 220));
assert.ok(u.includes('<ins class="adsbygoogle onjo_ad_21" style="display:block" data-ad-client="' + CLIENT + '" data-ad-slot="1974867426"></ins>'), 'official ins markup (block + class, no inline fixed width)');
assert.ok(u.includes('<script>(adsbygoogle = window.adsbygoogle || []).push({});</script>'), 'adsbygoogle push preserved');
assert.ok(!u.includes('data-ad-format'), 'no data-ad-format (auto/fluid removed → Google cannot auto-grow height)');
assert.ok(!u.includes('data-full-width-responsive'), 'no data-full-width-responsive');
assert.ok(!u.includes('display:inline-block;width:320px'), 'old inline fixed-size markup no longer used for mobile units');
assert.ok(!/position\s*:\s*absolute|clip|overflow/i.test(u), 'no clipping/cropping tricks in ad markup');

/* ---------------- ② 반응형(ad_format auto/fluid) — 모바일 320×100 기본 고정 ---------------- */
for (const fmt of ['auto', 'fluid']) {
  const r = adsenseUnitHtml({ ...gnMobile, id: 0, device: 'all', ad_width: 0, ad_height: 0, ad_format: fmt, ad_slot: '9401826102' }, CLIENT);
  assert.ok(r.includes('.onjo_ad_s9401826102{width:320px;height:100px}'), fmt + ': mobile default 320×100');
  assert.ok(r.includes('@media (min-width:500px){.onjo_ad_s9401826102{width:468px;height:60px}}') && r.includes('@media (min-width:800px){.onjo_ad_s9401826102{width:728px;height:90px}}'), fmt + ': tablet/desktop exact sizes');
  assert.ok(r.includes('class="adsbygoogle onjo_ad_s9401826102" style="display:block"'), fmt + ': block ins with unique class');
  assert.ok(!r.includes('data-ad-format') && !r.includes('data-full-width-responsive="true"'), fmt + ': removed auto sizing attributes');
}
// 크기 미지정(고정 크기 없음)도 같은 공식 방식으로 320×100 보장
const noSize = adsenseUnitHtml({ ...gnMobile, id: 77, ad_width: 0, ad_height: 0, device: 'all', ad_format: '' }, CLIENT);
assert.ok(noSize.includes('.onjo_ad_77{width:320px;height:100px}'), 'missing size → 320×100 default');
// 이상한 슬롯 값은 그대로 차단·이스케이프
assert.equal(adsenseUnitHtml({ ...gnMobile, ad_slot: 'abc' }, CLIENT), '');
assert.ok(!adsenseUnitHtml({ ...gnMobile, ad_slot: '1974867426"><x' }, CLIENT).includes('<x'), 'slot escaped');

/* ---------------- ③ PC 고정 크기 배너는 100% 기존 그대로 ---------------- */
for (const [w, h, slot, dev] of [[728, 90, '8228808252', 'pc'], [120, 240, '8102338250', 'pc'], [720, 90, '3219561135', 'pc'], [300, 100, '5204857961', 'all']]) {
  const p = adsenseUnitHtml({ ...gnMobile, id: 20, ad_width: w, ad_height: h, ad_format: '', device: dev, ad_slot: slot }, CLIENT);
  assert.equal(p, `<ins class="adsbygoogle" style="display:inline-block;width:${w}px;height:${h}px" data-ad-client="${CLIENT}" data-ad-slot="${slot}"></ins><script>(adsbygoogle = window.adsbygoogle || []).push({});</script>`, 'PC fixed banner unchanged ' + w + '×' + h);
  assert.ok(!p.includes('<style>') && !p.includes('onjo_ad_'), 'PC fixed banner has no CSS class override');
}

/* ---------------- ④ 같은 슬롯 번호를 쓰는 두 배너도 클래스·크기가 섞이지 않는다 ---------------- */
const a = adsenseUnitHtml({ ...gnMobile, id: 30, device: 'pc', ad_width: 720, ad_height: 90, ad_format: '', ad_slot: '6052416060' }, CLIENT);
const b = adsenseUnitHtml({ ...gnMobile, id: 31, device: 'mobile', ad_width: 320, ad_height: 100, ad_format: '', ad_slot: '6052416060' }, CLIENT);
assert.ok(a.includes('width:720px;height:90px') && b.includes('.onjo_ad_31{width:320px;height:100px}'), 'same ad slot, different banner ids keep their own sizes');
assert.notEqual(adsenseExactSizeClass({ id: 30 }), adsenseExactSizeClass({ id: 31 }));
// 클래스 이름 규칙: 영문 시작 · 영문/숫자/밑줄만
assert.match(adsenseExactSizeClass(gnMobile), /^[A-Za-z][A-Za-z0-9_]*$/);

/* ---------------- ⑤ 슬롯 렌더(bannerSlot) — 모바일 기사 하단 슬롯에 그대로 실린다 ---------------- */
const banners = { article_bottom: [gnMobile], __client: CLIENT, __mobile: true };
const slotHtml = bannerSlot('article_bottom', banners);
assert.ok(slotHtml.includes('class="ad-slot ad-article_bottom"'), 'slot wrapper kept');
assert.ok(slotHtml.includes('class="ad-item ad-adsense ad-dev-mobile"') && slotHtml.includes('data-banner-id="21"') && slotHtml.includes('data-ad-type="adsense"'), 'banner item classes/data preserved');
assert.ok(slotHtml.includes('<style>.onjo_ad_21{width:320px;height:100px}') && slotHtml.includes('onjo_ad_21" style="display:block"'), 'exact-size style rendered inside slot');
assert.ok(!slotHtml.includes('data-ad-format') && !slotHtml.includes('data-full-width-responsive'), 'no auto/full-width-responsive in slot');

/* ---------------- ⑥ CSS — 강제 크롭(overflow:hidden) 제거 · 중앙 정렬 컨테이너 ---------------- */
const adRule = (css.match(/\.ad-item\.ad-adsense\s*\{[^}]*\}/) || [''])[0];
assert.ok(adRule.length > 0, '.ad-item.ad-adsense rule exists');
assert.ok(adRule.includes('overflow: visible'), 'AdSense container no longer clips creatives with overflow:hidden');
assert.ok(adRule.includes('max-width: 100%') && adRule.includes('box-sizing: border-box') && adRule.includes('text-align: center') && adRule.includes('margin: 0 auto'), 'centered, box-sizing container prevents left/right cut');
const slotRule = (css.match(/^\.ad-slot\s*\{[^}]*\}/m) || [''])[0];
assert.ok(slotRule.includes('max-width: 100%') && slotRule.includes('box-sizing: border-box') && slotRule.includes('text-align: center'), '.ad-slot container max-width/box-sizing/text-align');
const insRule = (css.match(/\.ad-item\.ad-adsense \.adsbygoogle\s*\{[^}]*\}/) || [''])[0];
assert.ok(insRule.includes('flex: none'), 'exact-size ins (320px) must not shrink inside flex wrapper (360px phones keep 320×100)');
assert.ok(css.includes('@media (max-width: 680px) {\n  .ad-slot .ad-item.ad-adsense { margin: 16px auto; }\n}'), 'mobile ad container margin 16px auto');
assert.ok(!/extra\s*=\s*`[^`]*data-ad-format/.test(layoutSrc) && !/data-ad-format="\$\{esc\(fmt\)\}"/.test(layoutSrc), 'auto/full-width-responsive emission removed from renderer');
assert.ok(!/data-full-width-responsive="true"/.test(layoutSrc.replace(/\/\*[\s\S]*?\*\//g, '')), 'no data-full-width-responsive="true" left in layout code');

/* ---------------- ⑦ 헤드 스크립트·게시자 ID·슬롯 보존 ---------------- */
assert.ok(layoutSrc.includes('adsbygoogle.js?client=${esc(adsenseClient)}'), 'adsbygoogle loader in head preserved');
assert.ok(layoutSrc.includes('normalizeAdsenseClientId'), 'publisher id normalization preserved');

console.log('v1515-mobile-adsense.test.mjs OK');
