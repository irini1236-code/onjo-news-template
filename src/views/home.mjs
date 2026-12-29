// Home page renderers for the four layout types:
//  classic (A 정통 종합형) / magazine (B 모던 와이드형) / briefing (C 속보 브리핑형) / feed (D 트렌디 피드형)

import { esc, truncate, articleYoutubeId, youtubeThumbUrl } from '../util.mjs';
import { VIDEO_SECTION_POSITIONS, VIDEO_SECTION_WIDTHS } from '../db.mjs';
import {
  ICON, bannerSlot, typeBadge, thumbHtml, summaryOf,
  cardGrid, rankList, opinionBox, reportCtaBox, renderDocument, renderHead, absUrl, videoIsWide, tickerHtml, categoryHref,
} from './layout.mjs';

// v14.14: 메인 화면 ‘영상’ 섹션(검은 배경 영상 템플릿) 표시 여부 — 설정 `home_video_section`
//   '0' 숨김 · 그 외(''/ '1') 표시(기본). 영상 카테고리(video_category_slug, 예: 굿뉴스TV)를 지정하면
//   이 섹션의 제목이 그 카테고리명이 되고, 더보기·카테고리 링크는 그 카테고리(온조 영상 템플릿) 화면으로 연결된다.
export function showHomeVideoSection(settings) {
  return String((settings && settings.home_video_section) ?? '').trim() !== '0';
}

// 홈 영상 섹션 제목 — 영상 카테고리를 지정했으면 고객사 카테고리명(굿뉴스TV 등), 아니면 ‘영상’.
function videoSectionTitle(d, fallback = '영상') {
  return d && d.videoCat && d.videoCat.name ? d.videoCat.name : fallback;
}

// 홈 영상 섹션 ‘전체보기/더보기’ 링크 — 영상 카테고리 화면(온조 영상 템플릿) 또는 /videos.
function videoSectionHref(settings, d) {
  if (d && d.videoCat && d.videoCat.slug) return categoryHref(settings, d.videoCat.slug);
  return '/videos';
}

// Where the photo·video section sits on the home page (admin setting, shared by types A·B·C).
// after_hero (헤드라인 바로 아래) · after_latest (최신 뉴스 아래, 기본) · bottom (카테고리 아래)
export function videoSectionPosition(settings) {
  const p = String((settings && settings.video_section_position) || '');
  return Object.hasOwn(VIDEO_SECTION_POSITIONS, p) ? p : 'after_latest';
}

// ‘영상’ 섹션 폭 — content(본문 칼럼 폭, 기본) / full(양옆 전체 폭 100%)
export function videoSectionWidth(settings) {
  const w = String((settings && settings.video_section_width) || '');
  return Object.hasOwn(VIDEO_SECTION_WIDTHS, w) ? w : 'content';
}

// v7: 공개 홈의 모든 카드·목록은 날짜·시간을 표시하지 않는다(카테고리만).
// v8: 메인 화면(타입 A·B·C) 카드·목록에서는 기자명·포토팀·영상팀 표시도 모두 뺀다.
//     기자명은 기사 상세 상단 바이라인·하단 '전체기사 보기'와 관리자 화면에만 남긴다.

function shortNewsList(articles, { numbered = false, cls = '' } = {}) {
  if (!articles.length) return '';
  return `<ol class="news-list${cls ? ' ' + cls : ''}">${articles.map((a, i) => `
    <li class="news-list-item">
      ${numbered ? `<span class="nl-num${i < 3 ? ' top' : ''}">${i + 1}</span>` : '<span class="nl-dot" aria-hidden="true"></span>'}
      <a class="nl-link" href="/article/${a.id}">
        <span class="nl-title">${esc(a.title)}</span>
        ${a.category_name ? `<span class="nl-meta"><em>${esc(a.category_name)}</em></span>` : ''}
      </a>
    </li>`).join('')}</ol>`;
}

// v14.14: 영상 카드 썸네일 — article.video_url 또는 본문 유튜브 <iframe> 에서 뽑은 유튜브 ID가 있으면
//        i.ytimg.com 썸네일(maxresdefault → hqdefault 폴백)을 쓰고, 없으면 기사 대표 사진(thumbHtml).
export function videoThumbHtml(a) {
  const yt = articleYoutubeId(a);
  if (yt) return `<img src="${esc(youtubeThumbUrl(yt))}" alt="${esc(a.image_caption || a.title)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${esc(yt)}/hqdefault.jpg'">`;
  return thumbHtml(a);
}

// 세로 쇼츠(9:16) 카드 — 짧은 세로 영상 전용.
export function shortsCard(a) {
  return `<a class="shorts-card" href="/article/${a.id}" data-video-shape="9:16"${articleYoutubeId(a) ? ` data-youtube-id="${esc(articleYoutubeId(a))}"` : ''}>
    <span class="shorts-thumb">${videoThumbHtml(a)}<span class="shorts-play">${ICON.play}</span><span class="shorts-tag">쇼츠</span></span>
    <span class="shorts-title">${esc(a.title)}</span>
    <span class="shorts-meta">${a.category_name ? esc(a.category_name) : ''}</span>
  </a>`;
}

// 가로 영상(16:9) 카드 — 일반 유튜브·와이드 영상 전용. 쇼츠 카드와 썸네일 높이를 맞춘다.
export function videoCard(a) {
  return `<a class="video-card is-wide" href="/article/${a.id}" data-video-shape="16:9"${articleYoutubeId(a) ? ` data-youtube-id="${esc(articleYoutubeId(a))}"` : ''}>
    <span class="shorts-thumb video-thumb">${videoThumbHtml(a)}<span class="shorts-play">${ICON.play}</span><span class="shorts-tag video-tag">영상</span></span>
    <span class="shorts-title">${esc(a.title)}</span>
    <span class="shorts-meta">${a.category_name ? esc(a.category_name) : ''}</span>
  </a>`;
}

export function photoCard(a, { tall = false } = {}) {
  return `<a class="photo-card${tall ? ' is-tall' : ''}" href="/article/${a.id}">
    <span class="photo-thumb">${thumbHtml(a)}<span class="photo-tag">포토</span></span>
    <span class="photo-title">${esc(a.title)}</span>
    <span class="photo-meta">${a.category_name ? esc(a.category_name) : ''}</span>
  </a>`;
}

function videoGallery({ videos = [], variant = 'classic', kind = 'video' } = {}) {
  // 영상은 16:9 가로 카드(.video-card.is-wide)와 9:16 세로 쇼츠(.shorts-card)를 구분해 렌더링한다.
  // v14.14: 유튜브 ID가 있는 기사(유튜브 iframe 뉴스 포함)는 가로 영상 카드로 보여 준다.
  const cards = videos.map((a) => (videoIsWide(a) || articleYoutubeId(a) ? videoCard(a) : shortsCard(a))).join('');
  if (!cards) return '';
  return `<div class="media-strip" data-media-strip data-media-kind="${esc(kind)}">
      <div class="media-track media-${variant}" data-drag-scroll data-media-track>${cards}</div>
      <button type="button" class="media-nav media-prev" data-media-prev aria-label="이전" disabled>${ICON.chevron}</button>
      <button type="button" class="media-nav media-next" data-media-next aria-label="다음">${ICON.chevron}</button>
    </div>`;
}

/**
 * v5 포토 섹션 — 한 칸에 큰 사진 1장(width 100% · 16:9 · 높이 약 380~440px)이 꽉 차고
 * 사진 아래에 제목·카테고리가 깔끔히 뜨는 1장 쇼케이스(v8: 기자명·포토팀 없음). ‹ › 화살표와 4.5초 자동 롤링(호버·포커스·터치 시 정지).
 */
function photoShowcase(photos) {
  const list = photos || [];
  if (!list.length) return '';
  const slides = list.map((a, i) => `<div class="ps-slide${i === 0 ? ' is-active' : ''}" data-ps-slide data-index="${i}" aria-hidden="${i === 0 ? 'false' : 'true'}">
        <a class="ps-link" href="/article/${a.id}"${i === 0 ? '' : ' tabindex="-1"'} draggable="false" aria-label="${esc(truncate(a.title, 60))}">${thumbHtml(a, { eager: i === 0 })}${typeBadge(a)}</a>
      </div>`).join('');
  const copies = list.map((a, i) => `<div class="ps-copy${i === 0 ? ' is-active' : ''}" data-ps-copy data-index="${i}"${i === 0 ? '' : ' hidden'}>
        <h3 class="ps-title"><a href="/article/${a.id}"${i === 0 ? '' : ' tabindex="-1"'}>${esc(a.title)}</a></h3>
        ${a.category_name ? `<p class="ps-meta"><span class="ps-cat">${esc(a.category_name)}</span></p>` : ''}
      </div>`).join('');
  return `<div class="photo-showcase" data-photo-showcase data-autoroll="4500" data-index="0">
      <div class="ps-stage">
        <div class="ps-track" data-ps-track>${slides}</div>
        <button type="button" class="ps-arrow ps-prev" data-ps-prev aria-label="이전 포토">${ICON.chevron}</button>
        <button type="button" class="ps-arrow ps-next" data-ps-next aria-label="다음 포토">${ICON.chevron}</button>
        <span class="photo-tag ps-tag">포토</span>
        <span class="ps-count" data-ps-count>1 / ${list.length}</span>
      </div>
      <div class="ps-copies">${copies}</div>
    </div>`;
}

/**
 * v5 지역 멀티 칼럼 — 하위 카테고리가 있는 상위 카테고리(예: 지역 ▸ 세종·천안·아산·충남)를
 * 가로 4칸(태블릿 2칸·모바일 1칸)으로 배치. 각 칸: 위 2개 [작은 사진 + 제목], 아래 최대 3개 [• 제목].
 */
function regionSections(blocks, settings = null) {
  if (!blocks || !blocks.length) return '';
  return blocks.map((block) => {
    const parent = block.cat || {};
    const cols = (block.children || []).map((child) => {
      const list = child.articles || [];
      const leads = list.slice(0, 2);
      const rest = list.slice(2, 5);
      const href = categoryHref(settings, child.cat.slug);
      return `<section class="region-col" data-region="${esc(child.cat.slug)}">
          <header class="region-head">
            <h3><a href="${href}">${esc(child.cat.name)}</a></h3>
            <a class="region-more" href="${href}" aria-label="${esc(child.cat.name)} 더보기">더보기 ${ICON.chevron}</a>
          </header>
          <div class="region-leads">${leads.map((a) => `<article class="region-lead">
            <a class="region-thumb" href="/article/${a.id}">${thumbHtml(a)}${typeBadge(a)}</a>
            <h4 class="region-title"><a href="/article/${a.id}">${esc(a.title)}</a></h4>
          </article>`).join('')}</div>
          ${rest.length ? `<ul class="region-list">${rest.map((a) => `<li class="region-li"><span class="rg-dot" aria-hidden="true"></span><a href="/article/${a.id}">${esc(a.title)}</a></li>`).join('')}</ul>` : ''}
        </section>`;
    }).join('');
    const parentHref = categoryHref(settings, parent.slug || '');
    return `<section class="section region-section" data-section="region-columns" data-parent="${esc(parent.slug || '')}">
      <header class="sec-head"><div class="sec-title"><h2>${esc(parent.name || '지역')}</h2></div><a class="sec-more" href="${parentHref}">더보기 ${ICON.chevron}</a></header>
      <div class="region-grid">${cols}</div>
    </section>`;
  }).join('');
}

/** v5 타입 C 기사형 목록 — [왼쪽 큼직한 사진(약 200px · 16:9) + 오른쪽 굵은 제목(2줄)·한 줄 요약(최대 2줄)]
 *  v7: 날짜 없음 · v8: 기자명 없음 · v9: 카테고리 칩 제거, 시사픽 ‘주요뉴스’처럼 제목+요약만 */
function briefFeedItem(a) {
  const sum = summaryOf(a, 120);
  return `<article class="bf-item">
      <a class="bf-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}">${thumbHtml(a)}${typeBadge(a)}</a>
      <div class="bf-body">
        <h3 class="bf-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
        ${sum ? `<p class="bf-sum">${esc(sum)}</p>` : ''}
      </div>
    </article>`;
}

function catBlockClassic(section, settings = null) {
  const { cat, articles } = section;
  const lead = articles[0];
  const rest = articles.slice(1, 5);
  const catHref = categoryHref(settings, cat.slug);
  return `<section class="cat-block">
    <header class="sec-head sm">
      <div class="sec-title"><h2><a href="${catHref}">${esc(cat.name)}</a></h2></div>
      <a class="sec-more" href="${catHref}">더보기 ${ICON.chevron}</a>
    </header>
    <article class="cat-lead">
      <a class="cat-lead-thumb" href="/article/${lead.id}">${thumbHtml(lead)}${typeBadge(lead)}</a>
      <div class="cat-lead-body">
        <h3><a href="/article/${lead.id}">${esc(lead.title)}</a></h3>
        <p>${esc(summaryOf(lead, 84))}</p>
      </div>
    </article>
    ${rest.length ? `<ul class="cat-ul">${rest.map((a) => `<li><a href="/article/${a.id}"><span>${esc(a.title)}</span></a></li>`).join('')}</ul>` : ''}
  </section>`;
}

/* ---------------------------------- Type A: classic ---------------------------------- */

export function classicHome(d) {
  const { settings, top, all, rest, hero, rankingList, banners, sections, photos, videos, opinions } = d;
  const heroSection = d.heroSection || { cat: null, articles: [] };
  // 굿뉴스365식 3단 헤드라인 — ①왼쪽 1~3위 톱기사 슬라이드 캐러셀 ②가운데 밀려난 4~6위 카드 3장
  // ③맨 오른쪽 관리자가 지정한 섹션(기본 정치)의 최신 기사 5~6건. `헤드라인 톱기사`(is_top)가 여러 개면 최신순 1~6위로 자동 배치된다.
  const poolAll = all && all.length ? all : [top, ...rest];
  const orderedHero = [];
  const seenHero = new Set();
  for (const a of [...((hero && hero.length) ? hero : [top, ...rest]), ...poolAll]) {
    if (!a || orderedHero.length >= 6) break;
    if (!seenHero.has(a.id)) { orderedHero.push(a); seenHero.add(a.id); }
  }
  const carousel = orderedHero.slice(0, 3);
  const heroSubs = orderedHero.slice(3, 6);
  const heroUsed = new Set(orderedHero.map((a) => a.id));
  // v6: 최신 뉴스는 1면 헤드라인(캐러셀·4~6위·지정 섹션)에 이미 나온 기사를 빼고 채운다(부족분만 fallback).
  const remaining = (d.latestPool && d.latestPool.length) ? d.latestPool : poolAll.filter((a) => !heroUsed.has(a.id));
  const grid = remaining.slice(0, 9);
  // 헤드라인 위 광고 없음 — `top` 배너는 헤드라인(히어로) 아래 본문 상단으로 내려간다.
  const topBanner = bannerSlot('top', banners, 'ad-top');
  const strip = bannerSlot('strip', banners);
  const sideBanner = bannerSlot('side', banners);
  const pos = videoSectionPosition(settings);
  const videoFull = videoSectionWidth(settings) === 'full';
  const videoOn = showHomeVideoSection(settings);

  const videoBlock = (videoOn && videos.length) ? `<section class="section media-section video-section" data-media-section="video" data-video-category="${esc((d.videoCat && d.videoCat.slug) || '')}">
          <header class="sec-head"><div class="sec-title"><h2>${esc(videoSectionTitle(d, '영상'))}</h2></div><a class="sec-more" href="${videoSectionHref(settings, d)}">전체보기 ${ICON.chevron}</a></header>
          ${videoGallery({ videos, variant: 'classic' })}
        </section>` : '';
  const photoBlock = photos.length ? `<section class="section media-section photo-section" data-media-section="photo">
          <header class="sec-head"><div class="sec-title"><h2>포토</h2></div><a class="sec-more" href="/photos">전체보기 ${ICON.chevron}</a></header>
          ${photoShowcase(photos)}
        </section>` : '';
  const mediaBlock = `${videoBlock}${photoBlock}`;
  const latestBlock = grid.length ? `<section class="section latest-section">
          <header class="sec-head"><div class="sec-title"><h2>최신 뉴스</h2></div><a class="sec-more" href="/articles">전체보기 ${ICON.chevron}</a></header>
          ${cardGrid(grid, { cols: 3, cls: 'latest-grid' })}
        </section>` : '';
  // v5: 카테고리별 뉴스는 .home-shell 왼쪽 칼럼에 가두지 않고 본문 아래 전체 폭 3열로 뺀다.
  //     하위 카테고리가 있는 상위 카테고리(예: 지역)는 별도의 4칸 멀티 칼럼 섹션으로 배치한다.
  // v14.14: 영상 카테고리(굿뉴스TV 등)는 위의 검은 배경 영상 템플릿 섹션이 맡으므로 일반 카테고리 목록에서 뺀다(중복 방지).
  const catSections = (sections || []).filter((s) => !(s.children && s.children.length) && !(d.videoCat && s.cat.slug === d.videoCat.slug));
  const catsBlock = catSections.length ? `<section class="section cats-section">
          <header class="sec-head"><div class="sec-title"><h2>카테고리별 뉴스</h2></div></header>
          <div class="cat3col">${catSections.slice(0, 9).map((s) => catBlockClassic(s, settings)).join('')}</div>
        </section>` : '';
  const regionBlock = regionSections(d.regionSections || [], settings);
  // 본문 칼럼(.home-main) 안 + 전체 폭 본문 아래(.full-sections) 배치
  const topMedia = pos === 'after_hero' ? (videoFull ? `${videoBlock}${photoBlock}` : mediaBlock) : '';
  const mainInner = pos === 'after_latest' ? `${latestBlock}${videoFull ? photoBlock : mediaBlock}` : latestBlock;
  const fullVideo = pos === 'after_latest' && videoFull && videoBlock ? `<div class="container full-video-wrap">${videoBlock}</div>` : '';
  const bottomMedia = pos === 'bottom' ? (videoFull ? `${videoBlock}${photoBlock}` : mediaBlock) : '';

  const heroCarousel = carousel.length ? `<div class="hero-main hero-carousel" data-hero-carousel data-carousel-interval="4500">
          <div class="hc-viewport">
            <div class="hc-track" data-hc-track>
              ${carousel.map((a, i) => `<a class="hc-slide${i === 0 ? ' is-active' : ''}" href="/article/${a.id}" data-hc-slide data-index="${i}"${i === 0 ? '' : ' tabindex="-1" aria-hidden="true"'} aria-label="${esc(truncate(a.title, 60))}" draggable="false">${thumbHtml(a, { eager: i === 0 })}${typeBadge(a)}</a>`).join('\n              ')}
            </div>
            <button type="button" class="hc-arrow hc-prev" data-hc-prev aria-label="이전 헤드라인">${ICON.chevron}</button>
            <button type="button" class="hc-arrow hc-next" data-hc-next aria-label="다음 헤드라인">${ICON.chevron}</button>
            <div class="hc-dots" role="tablist" aria-label="헤드라인 순위">
              ${carousel.map((a, i) => `<button type="button" class="hc-dot${i === 0 ? ' is-active' : ''}" data-hc-dot data-index="${i}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}" aria-label="${i + 1}위 헤드라인 보기"></button>`).join('')}
            </div>
            <div class="hc-bodies">
              ${carousel.map((a, i) => `<div class="hc-copy${i === 0 ? ' is-active' : ''}" data-hc-copy data-index="${i}"${i === 0 ? '' : ' hidden'}>
                <h2 class="hero-main-title"><a href="/article/${a.id}">${esc(a.title)}</a></h2>
              </div>`).join('\n              ')}
            </div>
          </div>
        </div>` : '';
  // 가운데 3개 카드: 사진(위) + 제목(아래 2줄) 세로 스택 — 좌우 여백을 줄여 슬림하게.
  const heroSubsBlock = `<div class="hero-subs" aria-label="헤드라인 4~6위">
          ${heroSubs.map((a, i) => `<article class="hero-sub" data-hero-rank="${i + 4}">
            <a class="hero-sub-thumb" href="/article/${a.id}">${thumbHtml(a)}${typeBadge(a)}</a>
            <h3><a href="/article/${a.id}">${esc(a.title)}</a></h3>
          </article>`).join('')}
        </div>`;
  const railCat = heroSection.cat;
  // v14.10 규격화: 고정 이름 대신 고객사 DB 카테고리명을 쓰고, 카테고리가 없을 때의 기본 라벨은 표준 섹션명 '탑뉴스'.
  const railLabel = railCat ? railCat.name : '탑뉴스';
  const heroRailBlock = `<aside class="hero-rail hero-section-rail" aria-label="${esc(railLabel)} 최신 기사" data-hero-section="${esc(railCat ? railCat.slug : '')}">
          <header class="rail-head"><h3>${esc(railLabel)}</h3>${railCat ? `<a class="sec-more" href="${categoryHref(settings, railCat.slug)}">더보기 ${ICON.chevron}</a>` : ''}</header>
          ${heroSection.articles.length ? `<ol class="rail-list major-list">${heroSection.articles.map((a) => `<li class="rail-item">
            <a class="rail-link" href="/article/${a.id}">
              <span class="rail-body"><span class="rail-title">${esc(a.title)}</span></span>
              <span class="rail-thumb">${thumbHtml(a)}</span>
            </a>
          </li>`).join('')}</ol>` : '<p class="empty-note">이 섹션에 표시할 기사가 없습니다.</p>'}
        </aside>`;

  const body = `<main id="main" class="home home-classic">
    <div class="container">
      <section class="hero3" aria-label="헤드라인">
        ${heroCarousel}
        ${heroSubsBlock}
        ${heroRailBlock}
      </section>
      ${topBanner ? `<div class="hero-ad">${topBanner}</div>` : ''}
      ${topMedia}
    </div>
    ${strip ? `<div class="container strip-wrap">${strip}</div>` : ''}
    <div class="container home-shell">
      <div class="home-main">
        ${mainInner}
      </div>
      <aside class="home-side" data-home-side>
        ${sideBanner}
        <section class="side-box rank-box">
          <header class="side-box-head"><div class="sb-title"><h3>많이 본 뉴스</h3></div></header>
          ${rankList(rankingList, { limit: 7 })}
        </section>
        ${opinionBox(opinions)}
        ${reportCtaBox(settings)}
      </aside>
    </div>
    ${fullVideo}
    ${(catsBlock || regionBlock || bottomMedia) ? `<div class="container full-sections">
      ${catsBlock}
      ${regionBlock}
      ${bottomMedia}
    </div>` : ''}
  </main>`;
  return body;
}

/* ---------------------------------- Type B: magazine (wide) ---------------------------------- */

// OTN뉴스식 와이드 롤링 헤드라인 — 왼쪽 큰 사진 1장(하단 제목 오버레이) + 오른쪽 5개 탭 목록.
// app.js가 6초 간격으로 자동 롤링하고, 탭 클릭·호버 시 즉시 해당 기사로 전환한다.
function magazineRoll(roll) {
  const items = (roll || []).slice(0, 5);
  if (!items.length) return '';
  const slides = items.map((a, i) => `<a class="roll-slide${i === 0 ? ' is-active' : ''}" href="/article/${a.id}" data-roll-slide data-index="${i}" aria-hidden="${i === 0 ? 'false' : 'true'}"${i === 0 ? '' : ' tabindex="-1"'}>
        ${thumbHtml(a, { eager: i === 0 })}
        <span class="roll-shade" aria-hidden="true"></span>
        <span class="roll-copy">
          <span class="roll-title">${esc(a.title)}</span>
        </span>
      </a>`).join('');
  const tabs = items.map((a, i) => `<a class="roll-tab${i === 0 ? ' is-active' : ''}" href="/article/${a.id}" data-roll-tab data-index="${i}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}">
        <span class="roll-tab-body"><span class="roll-tab-title">${esc(a.title)}</span></span>
      </a>`).join('');
  return `<section class="mag-roll" data-hero-roll data-roll-interval="5000" aria-label="헤드라인 롤링">
    <div class="container wide mag-roll-in">
      <div class="roll-stage">${slides}</div>
      <div class="roll-tabs" role="tablist" aria-label="헤드라인 목록">${tabs}</div>
    </div>
  </section>`;
}

export function magazineHome(d) {
  const { settings, top, rest, hero, rankingList, banners, sections, photos, videos, opinions } = d;
  const roll = (hero && hero.length ? hero : [top, ...rest]).slice(0, 5);
  const rollIds = new Set(roll.map((a) => a.id));
  // v6: 최신 뉴스는 롤링 헤드라인에 이미 나온 기사를 빼고 채운다(부족분만 fallback).
  const latest = ((d.latestPool && d.latestPool.length) ? d.latestPool : rest.filter((a) => !rollIds.has(a.id))).slice(0, 8);
  const topBanner = bannerSlot('top', banners, 'ad-wide');
  const strip = bannerSlot('strip', banners);
  const sideBanner = bannerSlot('side', banners);
  const pos = videoSectionPosition(settings);
  const videoFull = videoSectionWidth(settings) === 'full';
  const videoOn = showHomeVideoSection(settings);

  // 타입 B 카테고리 섹션: 타입 A처럼 2열 그리드로 촘촘하게(대표사진 1장 + 제목 리스트 3건).
  // 하위 카테고리가 있는 상위 카테고리(예: 지역)는 아래의 별도 4칸 멀티 칼럼 섹션으로 배치한다.
  // v14.14: 영상 카테고리(굿뉴스TV 등)는 영상 템플릿 섹션이 맡으므로 일반 카테고리 목록에서 뺀다(중복 방지).
  const catSections = (sections || []).filter((s) => !(s.children && s.children.length) && !(d.videoCat && s.cat.slug === d.videoCat.slug));
  const catBlocks = catSections.slice(0, 8).map((s) => {
    const lead = s.articles[0];
    const more = s.articles.slice(1, 4);
    return `<section class="cat-block mag-cat-block">
      <header class="mag-head sm">
        <div><h2>${esc(s.cat.name)}</h2></div>
        <a href="${categoryHref(settings, s.cat.slug)}" class="mag-more">더보기 ${ICON.arrow}</a>
      </header>
      <article class="cat-lead">
        <a class="cat-lead-thumb" href="/article/${lead.id}">${thumbHtml(lead)}${typeBadge(lead)}</a>
        <div class="cat-lead-body">
          <h3><a href="/article/${lead.id}">${esc(lead.title)}</a></h3>
          <p>${esc(summaryOf(lead, 84))}</p>
        </div>
      </article>
      ${more.length ? `<ul class="cat-ul">${more.map((a) => `<li><a href="/article/${a.id}"><span>${esc(a.title)}</span></a></li>`).join('')}</ul>` : ''}
    </section>`;
  }).join('');

  const latestBlock = latest.length ? `<section class="mag-section latest-section">
        <header class="mag-head">
          <div><h2>최신 뉴스</h2></div>
          <a class="mag-more" href="/articles">전체 기사 ${ICON.arrow}</a>
        </header>
        ${cardGrid(latest, { cols: 4, cls: 'mag-cards' })}
      </section>` : '';
  const videoBlock = (videoOn && videos.length) ? `<div class="mag-gallery-block video-section" data-media-section="video" data-video-category="${esc((d.videoCat && d.videoCat.slug) || '')}">
          <header class="mag-head">
            <div><h2>${esc(videoSectionTitle(d, '영상'))}</h2></div>
            <a class="mag-more" href="${videoSectionHref(settings, d)}">전체보기 ${ICON.arrow}</a>
          </header>
          ${videoGallery({ videos, variant: 'magazine', kind: 'video' })}
        </div>` : '';
  const photoBlock = photos.length ? `<div class="mag-gallery-block photo-section" data-media-section="photo">
          <header class="mag-head">
            <div><h2>포토</h2></div>
            <a class="mag-more" href="/photos">전체보기 ${ICON.arrow}</a>
          </header>
          ${photoShowcase(photos)}
        </div>` : '';
  const inMainVideo = videoFull ? '' : videoBlock;
  const galleryBlock = (inMainVideo || photoBlock) ? `<div class="mag-gallery media-section" data-media-section>
      ${inMainVideo}
      ${photoBlock}
    </div>` : '';
  const stripBlock = strip ? `<div class="strip-wrap mag-strip">${strip}</div>` : '';
  const catsBlock = catBlocks ? `<div class="cats-wrap mag-cats"><div class="cat2col mag-cat2col">${catBlocks}</div></div>` : '';
  const regionBlock = regionSections(d.regionSections || [], settings);
  const mainOrder = pos === 'after_hero'
    ? [galleryBlock, latestBlock, stripBlock, catsBlock]
    : (pos === 'bottom' ? [latestBlock, stripBlock, catsBlock, galleryBlock] : [latestBlock, galleryBlock, stripBlock, catsBlock]);
  const fullVideoBlock = videoFull && videoBlock ? `<div class="container wide full-video-wrap mag-full-video">${videoBlock}</div>` : '';

  // 타입 B 와이드형: 맨 아래 다크 밴드 없이 본문 2단(왼쪽 메인 + 오른쪽 사이드바)로 구성하고,
  // 사이드 광고·많이 본 뉴스(7)·오피니언·제보를 오른쪽 사이드바 맨 위로 올린다. 하단은 신문사 소개(푸터)만.
  const body = `<main id="main" class="home home-magazine">
    ${magazineRoll(roll)}
    ${topBanner ? `<div class="container wide mag-top-ad">${topBanner}</div>` : ''}
    ${videoFull && pos === 'after_hero' ? fullVideoBlock : ''}
    <div class="container wide home-shell mag-shell">
      <div class="home-main">
        ${mainOrder.filter(Boolean).join('\n        ')}
      </div>
      <aside class="home-side mag-side" data-home-side>
        ${sideBanner}
        <section class="side-box rank-box">
          <header class="side-box-head"><div class="sb-title"><h3>많이 본 뉴스</h3></div></header>
          ${rankList(rankingList, { limit: 7 })}
        </section>
        ${opinionBox(opinions)}
        ${reportCtaBox(settings)}
      </aside>
    </div>
    ${videoFull && pos === 'after_latest' ? fullVideoBlock : ''}
    ${(regionBlock || (videoFull && pos === 'bottom')) ? `<div class="container wide mag-full-sections">
      ${regionBlock}
      ${videoFull && pos === 'bottom' ? fullVideoBlock : ''}
    </div>` : ''}
  </main>`;
  return body;
}

/* ---------------------------------- Type C: briefing ---------------------------------- */

export function briefingHome(d) {
  const { settings, top, rest, rankingList, banners, sections, photos, videos, opinions } = d;
  const headlines = rest.slice(0, 5);
  // v5: 속보 타임라인을 없애고 굿뉴스365식 기사형 목록(왼쪽 큰 사진 200px · 오른쪽 제목+3~4줄 요약)으로 교체(v7: 날짜·시간 미표시 · v8: 기자명 미표시).
  const feed = rest.slice(headlines.length, headlines.length + 10);
  const topBanner = bannerSlot('top', banners, 'ad-top');
  const strip = bannerSlot('strip', banners);
  const sideBanner = bannerSlot('side', banners);
  const pos = videoSectionPosition(settings);
  const videoFull = videoSectionWidth(settings) === 'full';
  const videoOn = showHomeVideoSection(settings);
  const videoBlock = (videoOn && videos.length) ? `<section class="brief-media media-section video-section" data-media-section="video" data-video-category="${esc((d.videoCat && d.videoCat.slug) || '')}">
            <header class="brief-sec-head"><div class="sec-title"><h2>${esc(videoSectionTitle(d, '영상'))}</h2></div><a href="${videoSectionHref(settings, d)}">전체보기</a></header>
            ${videoGallery({ videos, variant: 'briefing', kind: 'video' })}
          </section>` : '';
  const photoBlock = photos.length ? `<section class="brief-media media-section photo-section" data-media-section="photo">
            <header class="brief-sec-head"><div class="sec-title"><h2>포토</h2></div><a href="/photos">전체보기</a></header>
            ${photoShowcase(photos)}
          </section>` : '';
  const mediaBlock = `${videoBlock}${photoBlock}`;
  const inMainVideo = videoFull ? '' : videoBlock;
  const inMainMedia = `${inMainVideo}${photoBlock}`;
  // 하위 카테고리가 있는 상위 카테고리(예: 지역)는 별도 4칸 멀티 칼럼으로, 나머지는 컴팩트 2열로
  // v14.14: 영상 카테고리(굿뉴스TV 등)는 영상 템플릿 섹션이 맡으므로 일반 카테고리 목록에서 뺀다(중복 방지).
  const catSections = (sections || []).filter((s) => !(s.children && s.children.length) && !(d.videoCat && s.cat.slug === d.videoCat.slug));
  const regionBlock = regionSections(d.regionSections || [], settings);
  const fullVideoBlock = videoFull && videoBlock ? `<div class="brief-full-video full-video-wrap">${videoBlock}</div>` : '';

  const body = `<main id="main" class="home home-briefing">
    <div class="container">
      <div class="brief-layout">
        <div class="brief-main">
          <section class="brief-top">
            <header class="brief-sec-head"><div class="sec-title"><h2>헤드라인</h2></div><span class="bsh-desc">오늘의 핵심 이슈</span></header>
            <article class="brief-lead">
              <a class="brief-lead-thumb" href="/article/${top.id}" draggable="false">
                ${thumbHtml(top, { eager: true })}${typeBadge(top)}
                <span class="brief-lead-shade" aria-hidden="true"></span>
                <h2 class="brief-lead-title">${esc(top.title)}</h2>
              </a>
            </article>
            ${headlines.length ? `<ul class="brief-headlines">${headlines.map((a) => `
              <li><a href="/article/${a.id}">
                <span class="bh-title">${esc(a.title)}</span>
              </a></li>`).join('')}</ul>` : ''}
          </section>

          ${topBanner ? `<div class="brief-ad">${topBanner}</div>` : ''}

          ${pos === 'after_hero' ? inMainMedia : ''}

          <section class="brief-feed" data-section="brief-feed">
            <header class="brief-sec-head"><div class="sec-title"><h2>최신 뉴스</h2></div><span class="bsh-desc">사진으로 보는 오늘의 탑뉴스</span></header>
            ${feed.length ? `<div class="brief-feed-list">${feed.map(briefFeedItem).join('')}</div>` : '<p class="empty-note">등록된 기사가 없습니다.</p>'}
          </section>

          ${pos === 'after_latest' ? inMainMedia : ''}

          ${strip ? `<div class="strip-wrap brief-strip">${strip}</div>` : ''}

          ${catSections.length ? `<section class="brief-cats">
            <div class="brief-cat-grid">
              ${catSections.slice(0, 8).map((s) => `<div class="brief-cat">
                <header class="brief-sec-head sm"><div class="sec-title"><h2>${esc(s.cat.name)}</h2></div><a href="${categoryHref(settings, s.cat.slug)}">더보기</a></header>
                <ul class="brief-cat-list">${s.articles.slice(0, 5).map((a) => `<li><a href="/article/${a.id}"><span>${esc(a.title)}</span></a></li>`).join('')}</ul>
              </div>`).join('')}
            </div>
          </section>` : ''}

          ${pos === 'bottom' ? inMainMedia : ''}
        </div>

        <aside class="brief-side" data-home-side>
          ${sideBanner}
          ${opinionBox(opinions, { cls: 'brief-opinion' })}
          <section class="side-box rank-box">
            <header class="side-box-head"><div class="sb-title"><h3>인기 기사</h3></div><span class="sb-sub">많이 본 뉴스 7</span></header>
            ${rankList(rankingList, { limit: 7 })}
          </section>
          ${reportCtaBox(settings)}
        </aside>
      </div>
      ${fullVideoBlock}
      ${regionBlock}
    </div>
  </main>`;
  return body;
}

/* ---------------------------------- Type D: feed (트렌디 스크롤 피드형) ---------------------------------- */

// D타입 피드 카드 — 둥근 큰 사진 + 굵은 제목 + 한 줄 요약. feature(2열)·lead(카테고리 대표)는 더 크게.
function feedCard(a, { feature = false, lead = false } = {}) {
  const cls = `feed-card${feature ? ' is-feature' : ''}${lead ? ' is-lead' : ''}${a.article_type !== 'news' ? ' feed-card-media' : ''}`;
  const sum = cleanHomeSummary(a, feature || lead ? 116 : 82);
  return `<article class="${cls}">
      <a class="feed-card-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}">${thumbHtml(a)}${typeBadge(a)}</a>
      <div class="feed-card-body">
        <h3 class="feed-card-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
        ${sum ? `<p class="feed-card-sum">${esc(sum)}</p>` : ''}
      </div>
    </article>`;
}

// v14.6 D타입 첫 화면 커버 — 아래 3단(.feed-briefs)과 양옆 끝선을 맞춘 '3/4 메인 포스터 + 1/4 실시간 롤링 목록'.
// 왼쪽 3/4(.fh-main)에는 헤드라인 후보 4건의 포스터(.fh-box)가 겹쳐 있고 활성 1장만 보인다(PC 4.8초 자동 롤링 · 작은 카드 클릭 시 즉시 전환).
// 포스터 하단에는 제목만 — v14.6에서 COVER STORY·카테고리 배지를 빼고 PC는 흰 굵은 제목 + 한 줄 요약, 모바일은 제목만 사진 안 하단에 올린다.
// v14.15: 우측 하단 '기사 읽기 →' 버튼 제거 — 카드(사진·제목) 어디를 눌러도 기사로 이동한다.
// 오른쪽 1/4(.fh-roll)에는 같은 4건이 사진 + 제목 카드로 세로로 꽉 차게 들어가고, 지금 큰 화면에 뜬 카드에만
// 브랜드색 테두리 · 왼쪽 강조선 · 은은한 배경 · 하단 4.8초 진행 띠가 켜진다(v14.15: '▶ 노출중' 글자 배지는 뺀다).
function feedHero(leads) {
  const list = (leads || []).filter(Boolean).slice(0, 4);
  if (!list.length) return '';
  const slides = list.map((lead, i) => {
    const sum = cleanHomeSummary(lead, 132);
    const tag = i === 0 ? 'h1' : 'h2';
    return `<div class="fh-box${i === 0 ? ' is-active' : ''}" data-fh-slide="${i}" aria-hidden="${i === 0 ? 'false' : 'true'}">
        <a class="fh-photo" href="/article/${lead.id}" aria-label="${esc(truncate(lead.title, 60))}" draggable="false">${thumbHtml(lead, { eager: i === 0 })}${typeBadge(lead)}</a>
        <span class="fh-shade" aria-hidden="true"></span>
        <div class="fh-copy">
          <${tag} class="fh-title"><a href="/article/${lead.id}">${esc(lead.title)}</a></${tag}>
          ${sum ? `<p class="fh-sum">${esc(sum)}</p>` : ''}
        </div>
      </div>`;
  }).join('');
  const cards = list.map((a, i) => `<li class="fh-item${i === 0 ? ' is-active' : ''}" data-fh-tab="${i}">
        <a class="fh-item-link" href="/article/${a.id}"${i === 0 ? ' aria-current="true"' : ''}>
          <span class="fh-item-thumb">${thumbHtml(a)}</span>
          <span class="fh-item-body">
            <span class="fh-item-meta"><span class="fh-item-no">${String(i + 1).padStart(2, '0')}</span></span>
            <span class="fh-item-title">${esc(a.title)}</span>
          </span>
          <span class="fh-item-bar" aria-hidden="true"></span>
        </a>
      </li>`).join('');
  return `<section class="feed-hero${list.length < 2 ? ' is-single' : ''}" data-section="feed-hero" data-feed-roll data-roll-interval="4800" data-index="0" aria-label="커버 스토리">
      <div class="fh-main">${slides}</div>
      <aside class="fh-roll" aria-label="헤드라인 롤링 목록"><ol class="fh-list">${cards}</ol></aside>
    </section>`;
}

// v14.10 홈 카드 요약 정리 — 사진 캡션(… / 사진=○○)과 사이트 말머리([굿뉴스365]·[시사픽]·[온조데일리])를 떼고 깔끔한 본문 요약만.
function cleanHomeSummary(a, max = 96) {
  const raw = String((a && (a.subtitle || a.body)) || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  let text = raw; let cut = false;
  const m = /\[(?:굿뉴스365|시사픽|온조데일리)\]/.exec(text.slice(0, 260));
  if (m) { text = text.slice(m.index + m[0].length).trim(); cut = true; }
  if (!cut) text = text.replace(/^.{0,120}?사진\s*=\s*[^\s\]]+\s*/, '').trim();
  return truncate(text || raw, max);
}

// v14.6 D타입 첫 화면 에디토리얼 선정 — 3/4 메인 포스터 + 1/4 롤링 목록(헤드라인 후보 4건)을 맨 앞에,
// v14.10: 그 아래 'THE BRIEF 주요 뉴스 01·02·03' 3단 브리핑을 없애고 탑뉴스 카드 그리드 4건으로 바꾼다.
// 탑뉴스 카드 = 톱기사(is_top) 중 아직 커버에 안 나온 기사 → 사진 있는 최신 일반기사 → 사진 있는 기사 → 최신 기사 순으로 채운다.
// reader.mjs(1면 기사 제외 목록)도 같은 함수를 써서 카테고리 섹션과 겹치지 않게 한다.
export function pickFeedEditorial(d) {
  const { top, rest, hero } = d;
  const poolAll = d.all && d.all.length ? d.all : [top, ...rest].filter(Boolean);
  const ordered = [];
  const seen = new Set();
  for (const a of [...((hero && hero.length) ? hero : [top, ...rest]), ...poolAll]) {
    if (!a) continue;
    if (!seen.has(a.id)) { ordered.push(a); seen.add(a.id); }
    if (ordered.length >= 90) break; // v14.15: 탑뉴스 4×2=8장 + 커버 4장이 사진 있는 카드를 찾을 수 있게 후보 풀 90건
  }
  if (!ordered.length) return { heroSlides: [], topNews: [] };
  const isNews = (a) => (a.article_type || 'news') === 'news';
  const heroSlides = [ordered[0]];
  const heroTaken = new Set([ordered[0].id]);
  const takeHero = (pred, need) => {
    for (const a of ordered) {
      if (heroSlides.length >= 4 || need <= 0) break;
      if (heroTaken.has(a.id) || !pred(a)) continue;
      heroSlides.push(a); heroTaken.add(a.id); need -= 1;
    }
  };
  takeHero((a) => isNews(a) && !!a.image, 3);
  takeHero((a) => !!a.image, 4 - heroSlides.length);
  takeHero(() => true, 4 - heroSlides.length);
  const restOrdered = ordered.filter((a) => !heroTaken.has(a.id));
  const picked = new Set();
  const takeNext = (pred, n) => {
    const out = [];
    for (const a of restOrdered) {
      if (out.length >= n) break;
      if (picked.has(a.id) || !pred(a)) continue;
      out.push(a); picked.add(a.id);
    }
    return out;
  };
  // v14.15 탑뉴스 4열×2줄 = 8장 — 톱기사(is_top, 노출 위치 '헤드라인') 우선(커버 4건과 겹치지 않게), 부족분은 새로 올라오는 최신 기사로 자동으로 채운다.
  const TOP_NEWS_N = 8;
  const topNews = [...takeNext((a) => !!a.is_top && isNews(a), TOP_NEWS_N)];
  if (topNews.length < TOP_NEWS_N) topNews.push(...takeNext((a) => !!a.is_top, TOP_NEWS_N - topNews.length));
  if (topNews.length < TOP_NEWS_N) topNews.push(...takeNext((a) => isNews(a) && !!a.image, TOP_NEWS_N - topNews.length));
  if (topNews.length < TOP_NEWS_N) topNews.push(...takeNext((a) => !!a.image, TOP_NEWS_N - topNews.length));
  if (topNews.length < TOP_NEWS_N) topNews.push(...takeNext(() => true, TOP_NEWS_N - topNews.length));
  return { heroSlides, topNews };
}

// v14.10 D타입 상단 최신뉴스 티커 — 헤더 바로 아래 한 줄 띠. 한 줄씩 위로 부드럽게 슬라이드·페이드되며 롤링한다.
// (전환·일시정지는 app.js [data-ticker-v], 마우스 hover·포커스 시 멈춤. PC·모바일 모두 한 줄 고정)
// v14.17: 오른쪽 끝 빈 공간에 공식 유튜브 채널 단추(.ticker-yt) — 관리자 설정 sns_youtube_url 이 있을 때만 표시(새 창).
function feedTicker(items = [], settings = null) {
  const list = (items || []).filter((a) => a && a.id).slice(0, 10);
  if (!list.length) return '';
  const rows = list.map((a, i) => `<li class="ticker-v-item${i === 0 ? ' is-active' : ''}" data-ticker-v-item><a href="/article/${a.id}"${i === 0 ? '' : ' tabindex="-1"'}><span class="ticker-title">${esc(a.title)}</span></a></li>`).join('');
  const yt = String((settings && settings.sns_youtube_url) || '').trim();
  const ytBtn = /^https?:\/\/[^\s]+$/i.test(yt)
    ? `<a class="ticker-yt" href="${esc(yt)}" target="_blank" rel="noopener noreferrer" aria-label="유튜브 공식 채널 바로가기 (새 창)" title="유튜브 공식 채널"><span class="ticker-yt-ic" aria-hidden="true">${ICON.youtube}</span><span class="ticker-yt-tx">유튜브</span></a>`
    : '';
  return `<div class="ticker ticker-feed" data-ticker-v aria-label="최신뉴스">
      <div class="container ticker-in">
        <span class="ticker-label"><span class="live-dot" aria-hidden="true"></span>최신뉴스</span>
        <div class="ticker-viewport"><ol class="ticker-v-list">${rows}</ol></div>
        ${ytBtn}
      </div>
    </div>`;
}

// v14.10 D타입 탑뉴스 카드 그리드 — 4열 카드(사진 16:10 · 카테고리 · 제목 2줄). v14.15: 요약 리드·영어 라벨 제거.
// v14.1~v14.5의 THE BRIEF 주요 뉴스 01·02·03 번호 목록/서브 스토리 3단 브리핑을 대신한다.
function feedTopNews(items = []) {
  const list = (items || []).filter(Boolean).slice(0, 8);
  if (!list.length) return '';
  // v14.15: 카드 아래 본문 요약(회색 리드)과 상단 영어 라벨(TOP NEWS)은 뺀다 — 사진 + 카테고리 + 제목만 깔끔하게.
  const cards = list.map((a) => `<article class="tn-card">
        <a class="tn-card-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}">${thumbHtml(a)}${typeBadge(a)}</a>
        <div class="tn-card-body">
          ${a.category_name ? `<span class="tn-card-cat">${esc(a.category_name)}</span>` : ''}
          <h3 class="tn-card-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
        </div>
      </article>`).join('');
  return `<section class="feed-topnews" data-section="feed-topnews" aria-label="탑뉴스">
        <header class="feed-head sm"><div><h2>탑뉴스</h2></div></header>
        <div class="tn-grid">${cards}</div>
      </section>`;
}

// D타입 카테고리 피드 — 3열 그리드에 대표 카드 1장(2열) + 일반 카드 4장.
function feedCatSection(section, settings = null) {
  const { cat, articles } = section;
  if (!articles || !articles.length) return '';
  const href = categoryHref(settings, cat.slug);
  const cards = articles.slice(0, 5).map((a, i) => feedCard(a, { lead: i === 0 && articles.length >= 4 })).join('');
  return `<section class="feed-cat" data-section="feed-cat" data-cat="${esc(cat.slug)}">
        <header class="feed-head sm">
          <div><h2><a href="${href}">${esc(cat.name)}</a></h2></div>
          <a class="feed-more" href="${href}">더보기 ${ICON.chevron}</a>
        </header>
        <div class="feed-cat-grid">${cards}</div>
      </section>`;
}

// v14.15 D타입 기자수첩·칼럼 2열 블록 — PC 2열 나란히(모바일 1열). 각 칸: 첫 기사 1건만 사진+제목, 아래 제목만 5건(총 6건).
function feedOpinionCols(sections, settings = null) {
  const cols = (sections || []).filter((s) => s.articles && s.articles.length).slice(0, 2);
  if (!cols.length) return '';
  const html = cols.map((s) => {
    const list = s.articles.slice(0, 6);
    const lead = list[0];
    const rest = list.slice(1, 6);
    const href = categoryHref(settings, s.cat.slug);
    return `<section class="feed-op-col" data-cat="${esc(s.cat.slug)}">
        <header class="feed-head sm"><div><h2><a href="${href}">${esc(s.cat.name)}</a></h2></div><a class="feed-more" href="${href}">더보기 ${ICON.chevron}</a></header>
        <article class="feed-op-lead">
          <a class="feed-op-thumb" href="/article/${lead.id}" aria-label="${esc(truncate(lead.title, 40))}">${thumbHtml(lead)}${typeBadge(lead)}</a>
          <h3 class="feed-op-title"><a href="/article/${lead.id}">${esc(lead.title)}</a></h3>
        </article>
        ${rest.length ? `<ul class="feed-op-list">${rest.map((a) => `<li><a href="/article/${a.id}"><span class="feed-dot" aria-hidden="true"></span><span class="feed-op-list-title">${esc(a.title)}</span></a></li>`).join('')}</ul>` : ''}
      </section>`;
  }).join('');
  return `<section class="feed-op-cols" data-section="feed-op-cols">${html}</section>`;
}

// D타입 지역 블록 — 하위 카테고리(세종·천안·아산·충남)를 4칸 둥근 카드 칼럼으로.
function feedRegionBlock(blocks, settings = null) {
  if (!blocks || !blocks.length) return '';
  return blocks.map((block) => {
    const parent = block.cat || {};
    const cols = (block.children || []).map((child) => {
      const list = child.articles || [];
      const lead = list[0];
      const more = list.slice(1, 4);
      const href = categoryHref(settings, child.cat.slug);
      return `<section class="feed-local-col" data-region="${esc(child.cat.slug)}">
          <header class="feed-local-head">
            <h3><a href="${href}">${esc(child.cat.name)}</a></h3>
            <a class="feed-local-more" href="${href}" aria-label="${esc(child.cat.name)} 더보기">더보기 ${ICON.chevron}</a>
          </header>
          ${lead ? `<article class="feed-card feed-local-lead">
            <a class="feed-card-thumb" href="/article/${lead.id}" aria-label="${esc(truncate(lead.title, 40))}">${thumbHtml(lead)}${typeBadge(lead)}</a>
            <div class="feed-card-body"><h3 class="feed-card-title"><a href="/article/${lead.id}">${esc(lead.title)}</a></h3></div>
          </article>` : ''}
          ${more.length ? `<ul class="feed-local-list">${more.map((a) => `<li><a href="/article/${a.id}"><span class="feed-dot" aria-hidden="true"></span><span class="feed-local-title">${esc(a.title)}</span></a></li>`).join('')}</ul>` : ''}
        </section>`;
    }).join('');
    const parentHref = categoryHref(settings, parent.slug || '');
    return `<section class="feed-section feed-local" data-section="feed-local" data-parent="${esc(parent.slug || '')}">
      <header class="feed-head"><div><h2>${esc(parent.name || '지역')}</h2></div><a class="feed-more" href="${parentHref}">더보기 ${ICON.chevron}</a></header>
      <div class="feed-local-grid">${cols}</div>
    </section>`;
  }).join('');
}

export function feedHome(d) {
  const { settings, rankingList, banners, sections, photos, videos, opinions } = d;
  // v14.10 첫 화면 에디토리얼 8건 — 롤링 헤드라인 4건(3/4 포스터 + 1/4 목록) + 탑뉴스 카드 4건.
  // 거대한 LATEST 최신 뉴스 카드 그리드는 없애고, 헤더 바로 아래 한 줄 최신뉴스 롤링 티커로 대신한다.
  const editorial = pickFeedEditorial(d);
  const topBanner = bannerSlot('top', banners);
  const strip = bannerSlot('strip', banners);
  const sideBanner = bannerSlot('side', banners);
  const pos = videoSectionPosition(settings);
  const videoOn = showHomeVideoSection(settings);

  // v14.14: 영상 카테고리(굿뉴스TV 등)는 검은 배경 영상 템플릿 섹션이 맡으므로 일반 카테고리 피드에서 뺀다(메인에 한 번만).
  // v14.15: 기자수첩·칼럼은 catsBlock에서 빼고 아래 2열 블록(feedOpinionCols)으로 따로 보여 준다(중복 없음).
  const FEED_OPINION_SLUGS = ['reporter-note', 'column'];
  // v14.15 설정 feed_opinion_cols='0' → 기자수첩·칼럼 2열 블록을 메인에서 뺀다(4칸의 '오피니언' 칼럼이 대신).
  const opinionCols = String(settings.feed_opinion_cols ?? '1') === '0'
    ? ''
    : feedOpinionCols((sections || []).filter((s) => FEED_OPINION_SLUGS.includes(s.cat && s.cat.slug)), settings);
  const catSections = (sections || []).filter((s) => !FEED_OPINION_SLUGS.includes(s.cat && s.cat.slug) && !(s.children && s.children.length) && !(d.videoCat && s.cat.slug === d.videoCat.slug));
  const regionBlock = feedRegionBlock(d.regionSections || [], settings);
  // v14.15 설정: video_section_layout='grid3' → 영상 섹션에 영상 3개를 3열 그리드로(기본은 가로 스트립).
  //             video_before_slug='special' → 그 카테고리 섹션 바로 위에 영상 섹션 배치(메인 칼럼 안).
  const videoGrid3 = String(settings.video_section_layout || '').trim() === 'grid3';
  const videoBeforeSlug = String(settings.video_before_slug || '').trim();
  const videoInner = videoGrid3
    ? `<div class="feed-video-grid3">${videos.slice(0, 3).map((a) => `<article class="fv3-card" data-article-id="${a.id}">
        <a class="fv3-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}" draggable="false">${videoThumbHtml(a)}<span class="shorts-play">${ICON.play}</span></a>
        <h3 class="fv3-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
      </article>`).join('')}</div>`
    : videoGallery({ videos, variant: 'feed', kind: 'video' });
  const videoBlock = (videoOn && videos.length) ? `<section class="feed-section feed-media video-section" data-media-section="video" data-video-category="${esc((d.videoCat && d.videoCat.slug) || '')}">
      <header class="feed-head"><div><h2>${esc(videoSectionTitle(d, videoGrid3 ? '굿뉴스TV' : '영상 · 쇼츠'))}</h2></div><a class="feed-more" href="${videoSectionHref(settings, d)}">전체보기 ${ICON.chevron}</a></header>
      ${videoInner}
    </section>` : '';
  const catChunks = catSections.slice(0, 8).map((s) => feedCatSection(s, settings));
  const vIdx = videoBeforeSlug ? catSections.findIndex((s) => s.cat.slug === videoBeforeSlug) : -1;
  const videoInMain = !!(videoBlock && vIdx >= 0);
  if (videoInMain) catChunks.splice(vIdx, 0, `<div class="feed-cats-video">${videoBlock}</div>`);
  const catsBlock = catChunks.length ? `<div class="feed-cats" data-section="feed-cats">${catChunks.join('')}</div>` : '';
  const photoBlock = photos.length ? `<section class="feed-section feed-media feed-photo photo-section" data-media-section="photo">
      <header class="feed-head"><div><h2>포토</h2></div><a class="feed-more" href="/photos">전체보기 ${ICON.chevron}</a></header>
      ${photoShowcase(photos)}
    </section>` : '';
  const mediaBlock = `${videoInMain ? '' : videoBlock}${photoBlock}`;
  // v14.15 설정 feed_side_rank='1' — 많이 본 뉴스·제보하기를 오른쪽 사이드바(기관 배너 아래)로 올리고 하단 밴드는 뺀다(중복 제거·컴팩트).
  const sideRank = String(settings.feed_side_rank || '').trim() === '1';
  const bottomBand = sideRank ? '' : `<section class="feed-section feed-bottom" data-section="feed-bottom">
      <div class="feed-bottom-grid">
        <section class="side-box rank-box feed-panel">
          <header class="side-box-head"><div class="sb-title"><h3>많이 본 뉴스</h3></div></header>
          ${rankList(rankingList, { limit: 7 })}
        </section>
        ${opinions.length ? opinionBox(opinions, { cls: 'feed-panel' }) : ''}
        ${reportCtaBox(settings)}
      </div>
    </section>`;

  // v14.15: 띠배너(strip)는 헤드라인(feedHero) 바로 아래. 그 바로 아래부터 좌우 2단(feed-layout) —
  //         왼쪽 메인 칼럼: 탑뉴스(4열×2줄 = 8개) → top 배너 → 카테고리 → 기자수첩·칼럼 2열 → 지역,
  //         오른쪽 300px 사이드바: side 배너 세로 1열 스택(탑뉴스 옆 맨 위부터).
  //         굿뉴스TV·포토(미디어)는 2단 아래 전체 폭(row 2). 모바일은 메인 → 미디어 → 사이드 배너 순 1열.
  const sideRankHtml = sideRank ? `<section class="side-box rank-box feed-panel feed-side-rank">
          <header class="side-box-head"><div class="sb-title"><h3>많이 본 뉴스</h3></div></header>
          ${rankList(rankingList, { limit: 7 })}
        </section>
        ${reportCtaBox(settings)}` : '';
  const sideCol = (sideBanner || sideRankHtml) ? `<aside class="feed-side-col" aria-label="사이드바">${sideBanner ? `<div class="feed-side-ads">${sideBanner}</div>` : ''}${sideRankHtml}</aside>` : '';
  const mainInner = [
    feedTopNews(editorial.topNews),
    topBanner ? `<div class="feed-top-ad">${topBanner}</div>` : '',
    catsBlock,
    opinionCols,
    regionBlock,
  ].filter(Boolean).join('\n      ');
  const layout = (mainInner || sideCol || mediaBlock) ? `<div class="feed-layout${sideCol ? ' has-side' : ''}">
      <div class="feed-layout-main">${mainInner}</div>
      ${sideCol}
      ${mediaBlock ? `<div class="feed-layout-media">${mediaBlock}</div>` : ''}
    </div>` : '';

  const parts = [
    feedHero(editorial.heroSlides),
    strip ? `<div class="strip-wrap feed-strip">${strip}</div>` : '',
    layout,
    bottomBand,
  ];
  return `<main id="main" class="home home-feed">
    ${feedTicker(d.tickerItems, settings)}
    <div class="container">
      ${parts.filter(Boolean).join('\n      ')}
    </div>
  </main>`;
}

/* ---------------------------------- home layer popup ---------------------------------- */

/**
 * 메인 첫 화면 레이어 팝업 — popup 위치의 활성 배너(최대 2개, PC 2열 나란히 · 모바일 1열 중앙).
 * 각 카드 하단에 ‘오늘 하루 보지 않기’ + ‘닫기(×)’ 버튼을 둔다(동작은 app.js, localStorage 사용).
 * 서버에서는 hidden 상태로 그리고, app.js가 ‘오늘 하루 숨김’ 기록을 확인해 표시한다.
 */
export function renderHomePopup(banners) {
  const list = ((banners && banners.popup) || []).filter((b) => b && b.image).slice(0, 2);
  if (!list.length) return '';
  const opLink = (b) => {
    const url = String(b.link_url || '').trim();
    if (url) return { href: url, external: true };
    if (String(b.notice_body || '').trim() || String(b.notice_image || '').trim()) return { href: `/banner/${Number(b.id) || 0}`, external: false };
    return null;
  };
  const cards = list.map((b) => {
    const isVideo = b.media_type === 'video';
    const media = isVideo
      ? `<video src="${esc(b.image)}" autoplay muted loop playsinline preload="metadata"></video>`
      : `<img src="${esc(b.image)}" alt="${esc(b.title || '팝업 안내')}">`;
    const lnk = opLink(b);
    const inner = lnk
      ? `<a class="home-popup-link" href="${esc(lnk.href)}"${lnk.external ? ' target="_blank" rel="noopener sponsored"' : ''}>${media}</a>`
      : media;
    return `<article class="home-popup-card" data-popup-id="${Number(b.id) || 0}">
        <div class="home-popup-media">${inner}</div>
        <div class="home-popup-foot">
          <button type="button" class="home-popup-today" data-popup-today>오늘 하루 보지 않기</button>
          <button type="button" class="home-popup-close" data-popup-close aria-label="팝업 닫기">닫기 <span aria-hidden="true">×</span></button>
        </div>
      </article>`;
  }).join('');
  return `<div class="home-popup" id="homePopup" role="dialog" aria-modal="true" aria-label="메인 팝업 안내" hidden>
    <div class="home-popup-dim" data-popup-close></div>
    <div class="home-popup-cards${list.length > 1 ? ' is-two' : ''}">${cards}</div>
  </div>`;
}

/* ---------------------------------- page assembly ---------------------------------- */

export function renderHomePage({ settings, categories, activeSlug, tickerItems, banners, lastEdited, data }) {
  const type = ['classic', 'magazine', 'briefing', 'feed'].includes(settings.site_type) ? settings.site_type : 'classic';
  data = { ...data, banners: banners || {}, lastEdited: lastEdited || '', tickerItems: tickerItems || [] };
  const empty = !data.top;
  let body;
  if (empty) {
    body = `<main id="main" class="home home-empty">
      <div class="container">
        <section class="empty-home">
          <span class="empty-mark">${esc(Array.from(settings.site_name || 'N')[0])}</span>
          <h1>${esc(settings.site_name || '뉴스')}의 첫 기사를 기다립니다</h1>
          <p>아직 등록된 기사가 없습니다. 관리자 CMS(<a href="/admin">/admin</a>) 또는 기사 자동화 API로 기사를 송고하면 바로 이 화면에 노출됩니다.</p>
        </section>
        ${bannerSlot('top', banners, 'ad-top')}
      </div>
    </main>`;
  } else if (type === 'magazine') {
    body = magazineHome(data);
  } else if (type === 'briefing') {
    body = briefingHome(data);
  } else if (type === 'feed') {
    body = feedHome(data);
  } else {
    body = classicHome(data);
  }
  body += renderHomePopup(banners);

  const siteUrl = absUrl(settings, '/');
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: settings.site_name,
      url: siteUrl,
      inLanguage: 'ko',
      potentialAction: {
        '@type': 'SearchAction',
        target: `${siteUrl}?q={search_term_string}`.replace(/\/\/\?/, '/search?'),
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'NewsMediaOrganization',
      name: settings.site_name,
      url: siteUrl,
      ...(settings.logo_url ? { logo: { '@type': 'ImageObject', url: absUrl(settings, settings.logo_url) } } : {}),
      ...(settings.email ? { email: settings.email } : {}),
      ...(settings.phone ? { telephone: settings.phone } : {}),
      ...(settings.address ? { address: settings.address } : {}),
    },
  ];
  const head = renderHead({
    settings,
    title: '',
    description: settings.tagline || `${settings.site_name} 최신 뉴스`,
    canonicalPath: '/',
    og: { type: 'website', image: settings.og_image || settings.logo_url || (data.top && data.top.image) || '' },
    jsonLd,
  });
  return renderDocument({ settings, categories, activeSlug: '', tickerItems, banners, lastEdited, head, body, bodyClass: 'page-home' });
}
