// v14.46: main_mid(수동 AdSense) 자리 — 2단 밴드의 왼쪽 본문 칼럼(.home-band-main) 맨 아래(기사 아래 · 제보 박스 옆)에 들어가고,
//         밴드가 없는 레이아웃에서만 section_banner 직전(그것도 없으면 끝) 폴백. home_bottom 은 맨 아래 그대로.
import assert from 'node:assert/strict';
import { feedHome } from '../src/views/home.mjs';

const settings = {
  site_name: '테스트', site_url: 'https://example.com', email: 'news@example.com',
  adsense_client_id: 'ca-pub-8545285715317791', feed_opinion_cols: '1',
};
const ad = { id: 17, title: 'main_mid 728×90', position: 'main_mid', ad_type: 'adsense', ad_slot: '8228808252', ad_width: 728, ad_height: 90, ad_format: '', device: 'pc', active: 1, sort: 1 };
const bottomAd = { id: 18, title: 'home_bottom 728×90', position: 'home_bottom', ad_type: 'adsense', ad_slot: '8228808252', ad_width: 728, ad_height: 90, ad_format: '', device: 'pc', active: 1, sort: 1 };
const banners = {
  main_mid: [ad], home_bottom: [bottomAd],
  section: [{ id: 11, title: '기관 배너', position: 'section', image: '/uploads/a.gif', active: 1, sort: 1 }],
  side: [{ id: 3, title: '사이드 배너', position: 'side', image: '/uploads/b.gif', active: 1, sort: 1 }],
  __client: 'ca-pub-8545285715317791', __mobile: false,
};
const art = (id) => ({ id, title: `기사 제목 ${id}`, image: '/uploads/x.webp', summary: '', article_type: 'news', reporter: '기자', published_at: '2026-12-30T00:00:00Z' });
const base = () => ({
  settings, banners, tickerItems: [],
  editorial: { heroSlides: [], topNews: [art(1)] },
  rankingList: [art(2)],
  photos: [], videos: [], opinions: [],
  sections: [{ cat: { slug: 'field', name: '현장n이슈' }, articles: [art(3), art(4), art(5), art(6)] }],
  regionSections: [],
});

const mods = {
  side_banner: { type: 'side_banner', id: 'side_banner', on: true, opts: {} },
  side_rank: { type: 'side_rank', id: 'side_rank', on: true, opts: { count: 5, report: true } },
  top_news: { type: 'top_news', id: 'top_news', on: true, opts: { count: 4 } },
  cat_field: { type: 'cat_feed', id: 'cat:field', slug: 'field', on: true, opts: { count: 5 } },
  section_banner: { type: 'section_banner', id: 'section_banner', on: true, opts: {} },
};

// 1) 밴드(사이드 + 본문 칼럼)가 있으면 main_mid 는 밴드 바깥이 아니라 .home-band-main 맨 아래 — 마지막 본문 모듈(현장n이슈) 뒤, </aside> 앞
{
  const html = feedHome({ ...base(), modules: [mods.side_banner, mods.side_rank, mods.top_news, mods.cat_field, mods.section_banner] });
  assert.equal((html.match(/data-home-module="main_mid"/g) || []).length, 1, 'main_mid exactly once');
  const bandStart = html.indexOf('<section class="home-band');
  const bandEnd = html.indexOf('</section>', html.indexOf('</aside>', bandStart));
  const band = html.slice(bandStart, bandEnd);
  const mainPart = band.slice(0, band.indexOf('<aside'));
  const midAt = mainPart.indexOf('data-home-module="main_mid"');
  const catAt = mainPart.indexOf('data-home-module="cat_feed"');
  const topAt = mainPart.indexOf('data-home-module="top_news"');
  assert.ok(midAt > catAt && catAt > topAt && topAt > 0, 'main_mid is last inside .home-band-main after cat_feed');
  assert.ok(mainPart.includes('home-mid-module') && mainPart.includes('home-mid-ad'), 'in-band mid module classes');
  assert.ok(mainPart.includes('width:728px;height:90px'), '728×90 ins');
  // 밴드 바깥(전체 폭)에는 main_mid 모듈이 없다
  const afterBand = html.slice(bandEnd);
  assert.ok(!afterBand.includes('data-home-module="main_mid"'), 'no full-width main_mid outside band');
  // section_banner 는 밴드 다음, home_bottom 은 맨 끝
  assert.ok(html.indexOf('data-home-module="section_banner"') > bandEnd, 'section_banner after band');
  assert.ok(html.indexOf('data-home-module="home_bottom"') > html.indexOf('data-home-module="section_banner"'), 'home_bottom at bottom');
}

// 2) 여러 밴드가 있으면 마지막 밴드(본문 칼럼이 있는)에 들어간다
{
  const band1 = [mods.side_banner, mods.top_news];
  const band2 = [mods.side_rank, mods.cat_field];
  const html = feedHome({ ...base(), modules: [...band1, mods.section_banner, ...band2] });
  const bands = html.split('<section class="home-band').slice(1);
  const mainOf = (b) => b.slice(0, b.indexOf('<aside'));
  assert.equal(bands.length, 2, 'two bands');
  assert.ok(mainOf(bands[1]).includes('data-home-module="main_mid"'), 'main_mid in the last band main column');
  assert.ok(!mainOf(bands[0]).includes('data-home-module="main_mid"'), 'not in the earlier band');
}

// 3) 밴드가 전혀 없으면 폴백 — section_banner 모듈 직전
{
  const html = feedHome({ ...base(), modules: [mods.top_news, mods.section_banner] });
  assert.ok(!html.includes('data-home-band'), 'no band');
  const midAt = html.indexOf('data-home-module="main_mid"');
  const secAt = html.indexOf('data-home-module="section_banner"');
  assert.ok(midAt > 0 && midAt < secAt, 'fallback before section_banner');
  assert.ok(html.slice(midAt, secAt).includes('home-module is-full'), 'fallback uses full-width module');
}

// 4) 밴드도 section_banner 도 없으면 모듈 끝
{
  const html = feedHome({ ...base(), modules: [mods.top_news] });
  const midAt = html.indexOf('data-home-module="main_mid"');
  const bottomAt = html.indexOf('data-home-module="home_bottom"');
  assert.ok(midAt > html.indexOf('data-home-module="top_news"') && midAt < bottomAt, 'fallback at end before home_bottom');
}

// 5) 사이드 모듈만 있는 밴드(본문 칼럼 없음)에는 넣지 않고 section_banner 폴백
{
  const html = feedHome({ ...base(), modules: [mods.side_banner, mods.side_rank, mods.section_banner] });
  const bandStart = html.indexOf('<section class="home-band');
  const bandMain = html.slice(bandStart, html.indexOf('<aside', bandStart));
  assert.ok(bandMain.includes('has-main"') === false || !bandMain.includes('<div class="home-module is-main'), 'main-less band renders empty main column (hidden by CSS)');
  assert.ok(!bandMain.includes('data-home-module="main_mid"'), 'not inside a main-less band');
  assert.ok(html.indexOf('data-home-module="main_mid"') > 0 && html.indexOf('data-home-module="main_mid"') < html.indexOf('data-home-module="section_banner"'), 'falls back before section_banner');
}

console.log('home-mid-ad.test.mjs OK');
