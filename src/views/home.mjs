// Home page renderers for the three layout types:
//  classic (A 정통 종합형) / magazine (B 모던 와이드형) / briefing (C 속보 브리핑형)

import { esc, truncate, fmtShort, fmtDateTime, fmtTime, relativeTime } from '../util.mjs';
import { VIDEO_SECTION_POSITIONS } from '../db.mjs';
import {
  ICON, bannerSlot, categoryChip, typeBadge, thumbHtml, summaryOf, metaLine,
  cardGrid, rankList, opinionBox, reportCtaBox, renderDocument, renderHead, absUrl,
} from './layout.mjs';

// Where the photo·video section sits on the home page (admin setting, shared by types A·B·C).
// after_hero (헤드라인 바로 아래) · after_latest (최신 뉴스 아래, 기본) · bottom (카테고리 아래)
export function videoSectionPosition(settings) {
  const p = String((settings && settings.video_section_position) || '');
  return Object.hasOwn(VIDEO_SECTION_POSITIONS, p) ? p : 'after_latest';
}

function timestamps(a) {
  return fmtDateTime(a.effective_at) || fmtShort(a.effective_at);
}

function shortNewsList(articles, { numbered = false, cls = '' } = {}) {
  if (!articles.length) return '';
  return `<ol class="news-list${cls ? ' ' + cls : ''}">${articles.map((a, i) => `
    <li class="news-list-item">
      ${numbered ? `<span class="nl-num${i < 3 ? ' top' : ''}">${i + 1}</span>` : '<span class="nl-dot" aria-hidden="true"></span>'}
      <a class="nl-link" href="/article/${a.id}">
        <span class="nl-title">${esc(a.title)}</span>
        <span class="nl-meta">${a.category_name ? `<em>${esc(a.category_name)}</em>` : ''}<time>${esc(fmtShort(a.effective_at))}</time></span>
      </a>
    </li>`).join('')}</ol>`;
}

export function shortsCard(a) {
  return `<a class="shorts-card" href="/article/${a.id}">
    <span class="shorts-thumb">${thumbHtml(a)}<span class="shorts-play">${ICON.play}</span><span class="shorts-tag">SHORTS</span></span>
    <span class="shorts-title">${esc(a.title)}</span>
    <span class="shorts-meta">${a.category_name ? esc(a.category_name) : ''}${a.category_name ? ' · ' : ''}${esc(fmtShort(a.effective_at))}</span>
  </a>`;
}

export function photoCard(a, { tall = false } = {}) {
  return `<a class="photo-card${tall ? ' is-tall' : ''}" href="/article/${a.id}">
    <span class="photo-thumb">${thumbHtml(a)}<span class="photo-tag">PHOTO</span></span>
    <span class="photo-title">${esc(a.title)}</span>
    <span class="photo-meta">${a.category_name ? esc(a.category_name) + ' · ' : ''}${esc(fmtShort(a.effective_at))}</span>
  </a>`;
}

function mediaGallery({ videos = [], photos = [], variant = 'classic' } = {}) {
  const cards = [
    ...videos.map((a) => shortsCard(a)),
    ...photos.map((a) => photoCard(a)),
  ].join('');
  if (!cards) return '';
  return `<div class="media-strip" data-media-strip>
      <div class="media-track media-${variant}" data-drag-scroll data-media-track>${cards}</div>
      <button type="button" class="media-nav media-prev" data-media-prev aria-label="이전" disabled>${ICON.chevron}</button>
      <button type="button" class="media-nav media-next" data-media-next aria-label="다음">${ICON.chevron}</button>
    </div>`;
}

function catBlockClassic(section) {
  const { cat, articles } = section;
  const lead = articles[0];
  const rest = articles.slice(1, 5);
  return `<section class="cat-block">
    <header class="sec-head sm">
      <h2><a href="/category/${encodeURIComponent(cat.slug)}">${esc(cat.name)}</a></h2>
      <a class="sec-more" href="/category/${encodeURIComponent(cat.slug)}">더보기 ${ICON.chevron}</a>
    </header>
    <article class="cat-lead">
      <a class="cat-lead-thumb" href="/article/${lead.id}">${thumbHtml(lead)}${typeBadge(lead)}</a>
      <div class="cat-lead-body">
        <h3><a href="/article/${lead.id}">${esc(lead.title)}</a></h3>
        <p>${esc(summaryOf(lead, 84))}</p>
        ${metaLine(lead)}
      </div>
    </article>
    ${rest.length ? `<ul class="cat-ul">${rest.map((a) => `<li><a href="/article/${a.id}"><span>${esc(a.title)}</span><time>${esc(fmtShort(a.effective_at))}</time></a></li>`).join('')}</ul>` : ''}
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
  const remaining = poolAll.filter((a) => !heroUsed.has(a.id));
  const grid = remaining.slice(0, 9);
  // 헤드라인 위 광고 없음 — `top` 배너는 헤드라인(히어로) 아래 본문 상단으로 내려간다.
  const topBanner = bannerSlot('top', banners, 'ad-top');
  const strip = bannerSlot('strip', banners);
  const sideBanner = bannerSlot('side', banners);
  const pos = videoSectionPosition(settings);

  const videoBlock = videos.length ? `<section class="section media-section video-section" data-media-section="video">
          <header class="sec-head"><h2>영상</h2><a class="sec-more" href="/videos">전체보기 ${ICON.chevron}</a></header>
          ${mediaGallery({ videos, variant: 'classic' })}
        </section>` : '';
  const photoBlock = photos.length ? `<section class="section media-section photo-section" data-media-section="photo">
          <header class="sec-head"><h2>포토</h2><a class="sec-more" href="/photos">전체보기 ${ICON.chevron}</a></header>
          ${mediaGallery({ photos, variant: 'classic' })}
        </section>` : '';
  const mediaBlock = `${videoBlock}${photoBlock}`;
  const latestBlock = grid.length ? `<section class="section latest-section">
          <header class="sec-head"><h2>최신 뉴스</h2><a class="sec-more" href="/articles">전체보기 ${ICON.chevron}</a></header>
          ${cardGrid(grid, { cols: 3, cls: 'latest-grid' })}
        </section>` : '';
  const catsBlock = sections.length ? `<section class="section cats-section">
          <header class="sec-head"><h2>카테고리별 뉴스</h2></header>
          <div class="cat2col">${sections.slice(0, 6).map(catBlockClassic).join('')}</div>
        </section>` : '';
  const mainOrder = pos === 'after_hero' ? ['latest', 'cats'] : (pos === 'bottom' ? ['latest', 'cats', 'media'] : ['latest', 'media', 'cats']);
  const mainBlocks = { media: mediaBlock, latest: latestBlock, cats: catsBlock };

  const heroCarousel = carousel.length ? `<div class="hero-main hero-carousel" data-hero-carousel data-carousel-interval="5500">
          <div class="hc-viewport">
            <div class="hc-track" data-hc-track>
              ${carousel.map((a, i) => `<a class="hc-slide${i === 0 ? ' is-active' : ''}" href="/article/${a.id}" data-hc-slide data-index="${i}"${i === 0 ? '' : ' tabindex="-1" aria-hidden="true"'} aria-label="${esc(truncate(a.title, 60))}" draggable="false">${thumbHtml(a, { eager: i === 0 })}${typeBadge(a)}</a>`).join('\n              ')}
            </div>
            <button type="button" class="hc-arrow hc-prev" data-hc-prev aria-label="이전 헤드라인">${ICON.chevron}</button>
            <button type="button" class="hc-arrow hc-next" data-hc-next aria-label="다음 헤드라인">${ICON.chevron}</button>
            <div class="hc-dots" role="tablist" aria-label="헤드라인 순위">
              ${carousel.map((a, i) => `<button type="button" class="hc-dot${i === 0 ? ' is-active' : ''}" data-hc-dot data-index="${i}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}" aria-label="${i + 1}위 헤드라인 보기"></button>`).join('')}
            </div>
          </div>
          <div class="hc-bodies">
            ${carousel.map((a, i) => `<div class="hc-copy${i === 0 ? ' is-active' : ''}" data-hc-copy data-index="${i}"${i === 0 ? '' : ' hidden'}>
              ${categoryChip(a)}
              <h2 class="hero-main-title"><a href="/article/${a.id}">${esc(a.title)}</a></h2>
              <p class="hero-main-sum">${esc(summaryOf(a, 120))}</p>
              ${metaLine(a)}
            </div>`).join('\n            ')}
          </div>
        </div>` : '';
  const heroSubsBlock = `<div class="hero-subs" aria-label="헤드라인 4~6위">
          ${heroSubs.map((a, i) => `<article class="hero-sub" data-hero-rank="${i + 4}">
            <a class="hero-sub-thumb" href="/article/${a.id}">${thumbHtml(a)}</a>
            <div class="hero-sub-body">
              <span class="hero-rank">${i + 4}</span>
              ${categoryChip(a)}
              <h3><a href="/article/${a.id}">${esc(a.title)}</a></h3>
              ${metaLine(a, { showReporter: false })}
            </div>
          </article>`).join('')}
        </div>`;
  const railCat = heroSection.cat;
  const railLabel = railCat ? railCat.name : '주요 뉴스';
  const heroRailBlock = `<aside class="hero-rail hero-section-rail" aria-label="${esc(railLabel)} 최신 기사" data-hero-section="${esc(railCat ? railCat.slug : '')}">
          <header class="rail-head"><h3>${esc(railLabel)}</h3>${railCat ? `<a class="sec-more" href="/category/${encodeURIComponent(railCat.slug)}">더보기 ${ICON.chevron}</a>` : ''}</header>
          ${heroSection.articles.length ? `<ol class="rail-list major-list">${heroSection.articles.map((a) => `<li class="rail-item">
            <a class="rail-link" href="/article/${a.id}">
              <span class="rail-body"><span class="rail-title">${esc(a.title)}</span><span class="rail-meta">${a.category_name ? `<em>${esc(a.category_name)}</em>` : ''}<time datetime="${esc(a.effective_at || '')}">${esc(fmtShort(a.effective_at))}</time></span></span>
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
      ${pos === 'after_hero' ? mediaBlock : ''}
    </div>
    ${strip ? `<div class="container strip-wrap">${strip}</div>` : ''}
    <div class="container home-shell">
      <div class="home-main">
        ${mainOrder.map((k) => mainBlocks[k]).join('\n        ')}
      </div>
      <aside class="home-side">
        ${sideBanner}
        <section class="side-box rank-box">
          <header class="side-box-head"><h3>많이 본 뉴스</h3></header>
          ${rankList(rankingList, { limit: 7 })}
        </section>
        ${opinionBox(opinions)}
        ${reportCtaBox(settings)}
      </aside>
    </div>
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
          <span class="roll-tags">${a.category_name ? `<span class="chip chip-invert">${esc(a.category_name)}</span>` : ''}${typeBadge(a)}<span class="roll-kicker">TOP STORY</span></span>
          <span class="roll-title">${esc(a.title)}</span>
          <span class="roll-sum">${esc(summaryOf(a, 120))}</span>
          <span class="roll-meta">${a.reporter ? esc(a.reporter) + ' · ' : ''}${esc(timestamps(a))}</span>
        </span>
      </a>`).join('');
  const tabs = items.map((a, i) => `<a class="roll-tab${i === 0 ? ' is-active' : ''}" href="/article/${a.id}" data-roll-tab data-index="${i}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}">
        <span class="roll-num">${String(i + 1).padStart(2, '0')}</span>
        <span class="roll-tab-body"><span class="roll-cat">${esc(a.category_name || '뉴스')}</span><span class="roll-tab-title">${esc(a.title)}</span></span>
      </a>`).join('');
  return `<section class="mag-roll" data-hero-roll data-roll-interval="6000" aria-label="헤드라인 롤링">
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
  const latest = rest.filter((a) => !rollIds.has(a.id)).slice(0, 8);
  const topBanner = bannerSlot('top', banners, 'ad-wide');
  const strip = bannerSlot('strip', banners);
  const sideBanner = bannerSlot('side', banners);
  const pos = videoSectionPosition(settings);

  const catBlocks = sections.slice(0, 6).map((s) => {
    const lead = s.articles[0];
    const more = s.articles.slice(1, 5);
    return `<section class="mag-cat">
      <header class="mag-head">
        <div><span class="mag-kicker">${esc(s.cat.slug.toUpperCase())}</span><h2>${esc(s.cat.name)}</h2></div>
        <a href="/category/${encodeURIComponent(s.cat.slug)}" class="mag-more">더보기 ${ICON.arrow}</a>
      </header>
      <div class="mag-cat-grid">
        <article class="mag-lead">
          <a class="mag-lead-thumb" href="/article/${lead.id}">${thumbHtml(lead)}${typeBadge(lead)}</a>
          <div class="mag-lead-body">
            ${categoryChip(lead)}
            <h3><a href="/article/${lead.id}">${esc(lead.title)}</a></h3>
            <p>${esc(summaryOf(lead, 120))}</p>
            ${metaLine(lead)}
          </div>
        </article>
        ${more.map((a) => `<article class="card${a.article_type !== 'news' ? ' card-media' : ''}">
          <a class="card-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}">${thumbHtml(a)}${typeBadge(a)}</a>
          <div class="card-body">
            ${categoryChip(a)}
            <h3 class="card-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
            ${metaLine(a, { showReporter: false })}
          </div>
        </article>`).join('')}
      </div>
    </section>`;
  }).join('');

  const latestWrap = `<div class="container wide mag-wrap">
      ${topBanner}
      ${latest.length ? `<section class="mag-section latest-section">
        <header class="mag-head">
          <div><span class="mag-kicker">LATEST</span><h2>최신 뉴스</h2></div>
          <a class="mag-more" href="/articles">전체 기사 ${ICON.arrow}</a>
        </header>
        ${cardGrid(latest, { cols: 4, cls: 'mag-cards' })}
      </section>` : ''}
    </div>`;
  const galleryBlock = (videos.length || photos.length) ? `<section class="mag-gallery media-section" data-media-section>
      <div class="container wide">
        ${videos.length ? `<div class="mag-gallery-block video-section" data-media-section="video">
          <header class="mag-head">
            <div><span class="mag-kicker">VIDEO</span><h2>영상</h2></div>
            <a class="mag-more" href="/videos">전체보기 ${ICON.arrow}</a>
          </header>
          ${mediaGallery({ videos, variant: 'magazine' })}
        </div>` : ''}
        ${photos.length ? `<div class="mag-gallery-block" data-media-section="photo">
          <header class="mag-head">
            <div><span class="mag-kicker">PHOTO</span><h2>포토</h2></div>
            <a class="mag-more" href="/photos">전체보기 ${ICON.arrow}</a>
          </header>
          ${mediaGallery({ photos, variant: 'magazine' })}
        </div>` : ''}
      </div>
    </section>` : '';
  const stripBlock = strip ? `<div class="container wide strip-wrap">${strip}</div>` : '';
  const catsWrap = `<div class="container wide mag-wrap cats-wrap">
      ${catBlocks}
    </div>`;
  const midSections = pos === 'after_hero'
    ? [galleryBlock, latestWrap, stripBlock, catsWrap]
    : (pos === 'bottom' ? [latestWrap, stripBlock, catsWrap, galleryBlock] : [latestWrap, galleryBlock, stripBlock, catsWrap]);

  const body = `<main id="main" class="home home-magazine">
    ${magazineRoll(roll)}
    ${midSections.filter(Boolean).join('\n    ')}
    <section class="mag-band">
      <div class="container wide mag-band-grid">
        <div class="mag-band-rank">
          <header class="mag-head light">
            <div><span class="mag-kicker">MOST READ</span><h2>많이 본 뉴스</h2></div>
          </header>
          ${rankList(rankingList, { limit: 7, cls: 'rank-cols' })}
        </div>
        <aside class="mag-band-side">
          ${sideBanner}
          ${opinionBox(opinions, { cls: 'side-box-dark' })}
          ${reportCtaBox(settings)}
        </aside>
      </div>
    </section>
  </main>`;
  return body;
}

/* ---------------------------------- Type C: briefing ---------------------------------- */

export function briefingHome(d) {
  const { settings, top, rest, rankingList, breaking, banners, sections, photos, videos, opinions } = d;
  const headlines = rest.slice(0, 5);
  const timeline = breaking.slice(0, 8);
  const topBanner = bannerSlot('top', banners, 'ad-top');
  const strip = bannerSlot('strip', banners);
  const sideBanner = bannerSlot('side', banners);
  const pos = videoSectionPosition(settings);
  const videoBlock = videos.length ? `<section class="brief-media media-section video-section" data-media-section="video">
            <header class="brief-sec-head"><h2>영상</h2><a href="/videos">전체보기</a></header>
            ${mediaGallery({ videos, variant: 'briefing' })}
          </section>` : '';
  const photoBlock = photos.length ? `<section class="brief-media media-section photo-section" data-media-section="photo">
            <header class="brief-sec-head"><h2>포토</h2><a href="/photos">전체보기</a></header>
            ${mediaGallery({ photos, variant: 'briefing' })}
          </section>` : '';
  const mediaBlock = `${videoBlock}${photoBlock}`;

  const body = `<main id="main" class="home home-briefing">
    <div class="container">
      <div class="brief-layout">
        <div class="brief-main">
          <section class="brief-top">
            <header class="brief-sec-head"><h2>헤드라인</h2><span class="bsh-desc">오늘의 핵심 이슈</span></header>
            <article class="brief-lead">
              <div class="brief-lead-body">
                ${categoryChip(top)}
                <h2 class="brief-lead-title"><a href="/article/${top.id}">${esc(top.title)}</a></h2>
                ${top.subtitle ? `<p class="brief-lead-sub">${esc(top.subtitle)}</p>` : `<p class="brief-lead-sub">${esc(summaryOf(top, 140))}</p>`}
                ${metaLine(top)}
              </div>
              ${top.image ? `<a class="brief-lead-thumb" href="/article/${top.id}">${thumbHtml(top, { eager: true })}</a>` : ''}
            </article>
            ${headlines.length ? `<ul class="brief-headlines">${headlines.map((a) => `
              <li><a href="/article/${a.id}">
                <span class="bh-cat">${esc(a.category_name || '뉴스')}</span>
                <span class="bh-title">${esc(a.title)}</span>
                <time class="bh-time">${esc(fmtShort(a.effective_at))}</time>
              </a></li>`).join('')}</ul>` : ''}
          </section>

          ${topBanner ? `<div class="brief-ad">${topBanner}</div>` : ''}

          ${pos === 'after_hero' ? mediaBlock : ''}

          <section class="brief-timeline">
            <header class="brief-sec-head"><h2><span class="live-dot" aria-hidden="true"></span>속보 타임라인</h2><span class="bsh-desc">최신 등록 순</span></header>
            ${timeline.length ? `<ol class="timeline">${timeline.map((a, i) => `
              <li class="tl-item${i === 0 ? ' is-latest' : ''}">
                <time class="tl-time" datetime="${esc(a.effective_at || '')}">${esc(fmtTime(a.effective_at))}</time>
                <span class="tl-dot" aria-hidden="true"></span>
                <a class="tl-body" href="/article/${a.id}">
                  <span class="tl-title">${esc(a.title)}</span>
                  <span class="tl-meta">${esc(a.category_name || '')}${a.category_name ? ' · ' : ''}${esc(relativeTime(a.effective_at))}${a.is_breaking ? ' · <b>속보</b>' : ''}</span>
                </a>
              </li>`).join('')}</ol>` : '<p class="empty-note">등록된 속보가 없습니다.</p>'}
          </section>

          ${pos === 'after_latest' ? mediaBlock : ''}

          ${strip ? `<div class="strip-wrap brief-strip">${strip}</div>` : ''}

          ${sections.length ? `<section class="brief-cats">
            <div class="brief-cat-grid">
              ${sections.slice(0, 6).map((s) => `<div class="brief-cat">
                <header class="brief-sec-head sm"><h2>${esc(s.cat.name)}</h2><a href="/category/${encodeURIComponent(s.cat.slug)}">더보기</a></header>
                <ul class="brief-cat-list">${s.articles.slice(0, 5).map((a) => `<li><a href="/article/${a.id}"><span>${esc(a.title)}</span><time>${esc(fmtShort(a.effective_at))}</time></a></li>`).join('')}</ul>
              </div>`).join('')}
            </div>
          </section>` : ''}

          ${pos === 'bottom' ? mediaBlock : ''}
        </div>

        <aside class="brief-side">
          ${sideBanner}
          ${opinionBox(opinions, { cls: 'brief-opinion' })}
          <section class="side-box rank-box">
            <header class="side-box-head"><h3>인기 기사</h3><span class="sb-sub">많이 본 뉴스 TOP 7</span></header>
            ${rankList(rankingList, { limit: 7 })}
          </section>
          ${reportCtaBox(settings)}
        </aside>
      </div>
    </div>
  </main>`;
  return body;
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
  const cards = list.map((b) => {
    const isVideo = b.media_type === 'video';
    const media = isVideo
      ? `<video src="${esc(b.image)}" autoplay muted loop playsinline preload="metadata"></video>`
      : `<img src="${esc(b.image)}" alt="${esc(b.title || '팝업 안내')}">`;
    const inner = b.link_url
      ? `<a class="home-popup-link" href="${esc(b.link_url)}" target="_blank" rel="noopener sponsored">${media}</a>`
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
  const type = ['classic', 'magazine', 'briefing'].includes(settings.site_type) ? settings.site_type : 'classic';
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
