// Home page renderers for the four layout types:
//  classic (A 정통 종합형) / magazine (B 모던 와이드형) / briefing (C 속보 브리핑형) / feed (D 트렌디 피드형)

import { esc, truncate, articleYoutubeId, youtubeThumbUrl, bodyPlainText } from '../util.mjs';
import { VIDEO_SECTION_POSITIONS, VIDEO_SECTION_WIDTHS } from '../db.mjs';
import { HOME_MODULE_BY_TYPE, defaultHomeModules, editorialCounts, moduleOpts } from '../home-modules.mjs';
import {
  ICON, bannerSlot, typeBadge, thumbHtml, summaryOf, deviceAllows, bannerDeviceOf,
  cardGrid, rankList, opinionBox, reportCtaBox, renderDocument, renderHead, absUrl, videoIsWide, videoShapeOf, tickerHtml, categoryHref, tickerSnsHtml, siteDescription,
} from './layout.mjs';
import { liveView, liveWavesSvg } from '../live.mjs'; // v15.16: 🔴 LIVE ON AIR 파동 링 + 전파 물결 아이콘

/* ---------------------------------- v14.99: 🔴 LIVE 생중계 배너 ---------------------------------- */

/**
 * 헤더·티커 바로 아래, 히어로 위 — 16:9 유튜브 생중계 카드.
 *  · isLiveActive(settings) 가 true 일 때만 그린다 · 꺼져 있으면 '' (HTML 0바이트 — 기존 홈 레이아웃 그대로).
 *  · PC: 최대 760px 컴팩트 카드(왼쪽 제목 + 오른쪽 16:9 플레이어) · 접기 버튼
 *  · 모바일: [접기 ✕] → ‘🔴 LIVE 생중계 중 · 보기 ▸’ 슬림 1줄 띠(sessionStorage 기억) — 기사 보기를 방해하지 않는다
 */
export function liveBannerHtml(settings, { wide = false } = {}) {
  const lv = liveView(settings);
  if (!lv) return '';
  const title = esc(lv.title);
  const frame = lv.embedUrl
    ? `<div class="live-frame"><iframe src="${esc(lv.embedUrl)}" title="${title} 생중계 영상" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen loading="lazy"></iframe></div>`
    : `<div class="live-frame live-frame-link"><a href="${esc(lv.watchUrl)}" target="_blank" rel="noopener noreferrer">유튜브에서 생중계 보기 ↗</a></div>`;
  const note = lv.autoOffLabel ? `자동 종료 ${esc(lv.autoOffLabel)} · 방송이 끝나면 자동으로 사라집니다` : '방송이 끝나면 자동으로 사라집니다';
  const script = `<script>(function(){var b=document.querySelector('[data-live-banner]');if(!b)return;var K='onjo_live_collapsed';function set(c){b.classList.toggle('is-collapsed',c);try{if(c)sessionStorage.setItem(K,'1');else sessionStorage.removeItem(K);}catch(e){}}try{if(sessionStorage.getItem(K)==='1')set(true);}catch(e){}b.addEventListener('click',function(ev){var t=ev.target&&ev.target.closest?ev.target.closest('[data-live-collapse],[data-live-expand]'):null;if(!t)return;ev.preventDefault();set(t.hasAttribute('data-live-collapse'));});if(!window.fetch)return;var n=0,t=setInterval(function(){if(++n>40){clearInterval(t);return;}fetch('/api/live/status',{cache:'no-store'}).then(function(r){return r.json();}).then(function(j){if(j&&j.ok&&j.live===false){clearInterval(t);try{sessionStorage.removeItem(K);}catch(e){}location.reload();}}).catch(function(){});},30000);})();</script>`;
  return `<div class="container${wide ? ' wide' : ''} live-wrap"><section class="live-banner" data-live-banner aria-label="🔴 LIVE 생중계">
        <div class="live-bar"><span class="live-badge"><span class="live-dot" aria-hidden="true"></span>${liveWavesSvg()}🔴 LIVE 생중계 중</span><span class="live-bar-title">${title}</span><button type="button" class="live-expand-btn" data-live-expand aria-label="생중계 창 펼치기">보기 ▸</button></div>
        <div class="live-card" data-live-card>
          <div class="live-info">
            <div class="live-head"><span class="live-badge"><span class="live-dot" aria-hidden="true"></span>${liveWavesSvg()}🔴 LIVE 생중계 중</span><button type="button" class="live-collapse-btn" data-live-collapse aria-label="생중계 창 접기">접기 ✕</button></div>
            <h2 class="live-title">${title}</h2>
            <p class="live-note">${note}</p>
            <a class="live-yt-link" href="${esc(lv.watchUrl)}" target="_blank" rel="noopener noreferrer">유튜브에서 보기 ↗</a>
          </div>
          ${frame}
        </div>
        ${script}
      </section></div>\n    `;
}

// v14.22: 헤드라인 오른쪽 1/4 롤링 목록 카드 — 제목 아래에 부제(없으면 본문 1줄 요약)를 작고 연한 회색으로 함께 보여 준다.
//        (큰 3/4 헤드라인 사진 오버레이는 제목만 유지)
function heroSubText(a, max = 70) {
  const raw = String((a && a.subtitle) || '').trim()
    || bodyPlainText(a && a.body);
  if (!raw) return '';
  return raw.length > max ? `${raw.slice(0, max).trim()}…` : raw;
}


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

// v15.04: 독립 영상 모듈(롱폼·쇼츠)의 ‘더보기’ — 영상판의 비율 탭(?type=wide|shorts)으로 바로 간다.
function videoModuleHref(settings, d, type) {
  const base = videoSectionHref(settings, d);
  if (!(d && d.videoCat && d.videoCat.slug)) return base;
  return `${base}?type=${type}`;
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
//        i.ytimg.com 썸네일(v14.28: 어느 공개 영상에나 있는 hqdefault → 없으면 mqdefault 폴백)을 쓰고, 없으면 기사 대표 사진(thumbHtml).
export function videoThumbHtml(a) {
  const yt = articleYoutubeId(a);
  if (yt) return `<img src="${esc(youtubeThumbUrl(yt))}" alt="${esc(a.image_caption || a.title)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${esc(yt)}/mqdefault.jpg'">`;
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

function videoGallery({ videos = [], variant = 'classic', kind = 'video', mode = '' } = {}) {
  // 영상은 16:9 가로 카드(.video-card.is-wide)와 9:16 세로 쇼츠(.shorts-card)를 구분해 렌더링한다.
  // v14.14: 유튜브 ID가 있는 기사(유튜브 iframe 뉴스 포함)는 가로 영상 카드로 보여 준다.
  // v15.00: 영상판 표시 방식이 'shorts'(쇼츠만)면 모두 9:16 세로 쇼츠 카드로, 'wide'(롱폼만)면 모두 16:9 가로 카드로 보여 준다('both' 는 기존 그대로).
  const forceShorts = mode === 'shorts';
  const forceWide = mode === 'wide';
  const cards = videos.map((a) => ((forceWide || (!forceShorts && (videoIsWide(a) || articleYoutubeId(a))) ? videoCard(a) : shortsCard(a)))).join('');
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
  for (const a of (hero||[])) {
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
  // v14.44: 수동 AdSense 배너를 둘 수 있는 메인 중간·하단 자리
  const mainMid = bannerSlot('main_mid', banners);
  const homeBottom = bannerSlot('home_bottom', banners);
  const pos = videoSectionPosition(settings);
  const videoFull = videoSectionWidth(settings) === 'full';
  const videoOn = showHomeVideoSection(settings);

  const videoBlock = (videoOn && videos.length) ? `<section class="section media-section video-section" data-media-section="video" data-video-category="${esc((d.videoCat && d.videoCat.slug) || '')}">
          <header class="sec-head"><div class="sec-title"><h2>${esc(videoSectionTitle(d, '영상'))}</h2></div><a class="sec-more" href="${videoSectionHref(settings, d)}">전체보기 ${ICON.chevron}</a></header>
          ${videoGallery({ videos, variant: 'classic', mode: d.videoMode })}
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
    ${liveBannerHtml(settings)}<div class="container">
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
    ${mainMid ? `<div class="container home-mid-ad">${mainMid}</div>` : ''}
    ${fullVideo}
    ${(catsBlock || regionBlock || bottomMedia) ? `<div class="container full-sections">
      ${catsBlock}
      ${regionBlock}
      ${bottomMedia}
    </div>` : ''}
    ${homeBottom ? `<div class="container home-bottom-ad">${homeBottom}</div>` : ''}
  </main>`;
  return body;
}

/* ---------------------------------- Type B: magazine (wide) ---------------------------------- */

// OTN뉴스식 와이드 롤링 헤드라인 — 왼쪽 큰 사진 1장(하단 제목 오버레이) + 오른쪽 5개 탭 목록.
// app.js가 6초 간격으로 자동 롤링하고, 탭 클릭·호버 시 즉시 해당 기사로 전환한다.
function magazineRoll(roll) {
  // v15.05: 히어로 오른쪽 롤링 탭 5칸 → 4칸 (한 칸이 넓어져 제목·요약을 크게)
  const items = (roll || []).slice(0, 4);
  if (!items.length) return '';
  const slides = items.map((a, i) => `<a class="roll-slide${i === 0 ? ' is-active' : ''}" href="/article/${a.id}" data-roll-slide data-index="${i}" aria-hidden="${i === 0 ? 'false' : 'true'}"${i === 0 ? '' : ' tabindex="-1"'}>
        ${thumbHtml(a, { eager: i === 0 })}
        <span class="roll-shade" aria-hidden="true"></span>
        <span class="roll-copy">
          <span class="roll-title">${esc(a.title)}</span>
        </span>
      </a>`).join('');
  const tabs = items.map((a, i) => `<a class="roll-tab${i === 0 ? ' is-active' : ''}" href="/article/${a.id}" data-roll-tab data-index="${i}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}">
        <span class="roll-tab-body"><span class="roll-tab-title">${esc(a.title)}</span>${heroSubText(a, 72) ? `<span class="roll-tab-sub">${esc(heroSubText(a, 72))}</span>` : ''}</span>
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
  const roll = (hero || []).slice(0, 4); // v15.05: 히어로 롤링 탭 4칸
  const rollIds = new Set(roll.map((a) => a.id));
  // v6: 최신 뉴스는 롤링 헤드라인에 이미 나온 기사를 빼고 채운다(부족분만 fallback).
  // v14.73: ‘최신 뉴스’도 지역 분산 — 같은 지역(세종·충남 등)이 8칸을 도배하지 않게 골라 담는다(부족분은 2건 → 최신순 폴백).
  const latestPool = (d.latestPool && d.latestPool.length) ? d.latestPool : rest.filter((a) => !rollIds.has(a.id));
  const latest = diversifyTopNews(latestPool, 8, { maxPerRegion: TOP_NEWS_MAX_PER_REGION });
  const topBanner = bannerSlot('top', banners, 'ad-wide');
  const strip = bannerSlot('strip', banners);
  const sideBanner = bannerSlot('side', banners);
  const mainMid = bannerSlot('main_mid', banners);
  const homeBottom = bannerSlot('home_bottom', banners);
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
          ${videoGallery({ videos, variant: 'magazine', kind: 'video', mode: d.videoMode })}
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
  const midBlock = mainMid ? `<div class="mag-mid-ad">${mainMid}</div>` : '';
  const mainOrder = pos === 'after_hero'
    ? [galleryBlock, latestBlock, stripBlock, midBlock, catsBlock]
    : (pos === 'bottom' ? [latestBlock, stripBlock, midBlock, catsBlock, galleryBlock] : [latestBlock, galleryBlock, stripBlock, midBlock, catsBlock]);
  const fullVideoBlock = videoFull && videoBlock ? `<div class="container wide full-video-wrap mag-full-video">${videoBlock}</div>` : '';

  // 타입 B 와이드형: 맨 아래 다크 밴드 없이 본문 2단(왼쪽 메인 + 오른쪽 사이드바)로 구성하고,
  // 사이드 광고·많이 본 뉴스(7)·오피니언·제보를 오른쪽 사이드바 맨 위로 올린다. 하단은 신문사 소개(푸터)만.
  const body = `<main id="main" class="home home-magazine">
    ${liveBannerHtml(settings, { wide: true })}${magazineRoll(roll)}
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
    ${homeBottom ? `<div class="container wide mag-bottom-ad">${homeBottom}</div>` : ''}
  </main>`;
  return body;
}

/* ---------------------------------- Type C: briefing ---------------------------------- */

export function briefingHome(d) {
  const { settings, top, rest, rankingList, banners, sections, photos, videos, opinions } = d;
  const headlines = (d.hero||[]).slice(1,6);
  // v5: 속보 타임라인을 없애고 굿뉴스365식 기사형 목록(왼쪽 큰 사진 200px · 오른쪽 제목+3~4줄 요약)으로 교체(v7: 날짜·시간 미표시 · v8: 기자명 미표시).
  const feed = (d.all||rest).filter(a=>!(d.hero||[]).some(h=>h.id===a.id)).slice(0,10);
  const topBanner = bannerSlot('top', banners, 'ad-top');
  const strip = bannerSlot('strip', banners);
  const sideBanner = bannerSlot('side', banners);
  const mainMid = bannerSlot('main_mid', banners);
  const homeBottom = bannerSlot('home_bottom', banners);
  const pos = videoSectionPosition(settings);
  const videoFull = videoSectionWidth(settings) === 'full';
  const videoOn = showHomeVideoSection(settings);
  const videoBlock = (videoOn && videos.length) ? `<section class="brief-media media-section video-section" data-media-section="video" data-video-category="${esc((d.videoCat && d.videoCat.slug) || '')}">
            <header class="brief-sec-head"><div class="sec-title"><h2>${esc(videoSectionTitle(d, '영상'))}</h2></div><a href="${videoSectionHref(settings, d)}">전체보기</a></header>
            ${videoGallery({ videos, variant: 'briefing', kind: 'video', mode: d.videoMode })}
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
    ${liveBannerHtml(settings)}<div class="container">
      <div class="brief-layout">
        <div class="brief-main">
          ${(d.hero||[]).length ? `<section class="brief-top">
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
          </section>` : ''}

          ${topBanner ? `<div class="brief-ad">${topBanner}</div>` : ''}

          ${pos === 'after_hero' ? inMainMedia : ''}

          <section class="brief-feed" data-section="brief-feed">
            <header class="brief-sec-head"><div class="sec-title"><h2>최신 뉴스</h2></div><span class="bsh-desc">사진으로 보는 오늘의 탑뉴스</span></header>
            ${feed.length ? `<div class="brief-feed-list">${feed.map(briefFeedItem).join('')}</div>` : '<p class="empty-note">등록된 기사가 없습니다.</p>'}
          </section>

          ${pos === 'after_latest' ? inMainMedia : ''}

          ${strip ? `<div class="strip-wrap brief-strip">${strip}</div>` : ''}

          ${mainMid ? `<div class="strip-wrap brief-mid-ad">${mainMid}</div>` : ''}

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
      ${homeBottom ? `<div class="home-bottom-ad">${homeBottom}</div>` : ''}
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
function feedHero(leads, opts = {}) {
  const list = (leads || []).filter(Boolean).slice(0, 4);
  if (!list.length) return '';
  const heroH = Math.max(300, Math.min(560, Number(opts && opts.height) || 415));
  const slides = list.map((lead, i) => {
    const sum = cleanHomeSummary(lead, 132);
    const tag = i === 0 ? 'h1' : 'h2';
    return `<div class="fh-box${i === 0 ? ' is-active' : ''}" data-fh-slide="${i}" aria-hidden="${i === 0 ? 'false' : 'true'}">
        <a class="fh-photo" href="/article/${lead.id}" aria-label="${esc(truncate(lead.title, 60))}" draggable="false">${thumbHtml(lead, { eager: i === 0 })}${typeBadge(lead)}</a>
        <span class="fh-shade" aria-hidden="true"></span>
        <div class="fh-copy">
          <${tag} class="fh-title"><a href="/article/${lead.id}">${esc(lead.title)}</a></${tag}>
          ${/* v14.21: 커버 포스터 오버레이에는 제목만 — 요약 한 줄(fh-sum) 제거(시사픽 B타입처럼 깔끔히) */ ''}
        </div>
      </div>`;
  }).join('');
  const cards = list.map((a, i) => { const sub = heroSubText(a, 64); return `<li class="fh-item${i === 0 ? ' is-active' : ''}" data-fh-tab="${i}">
        <a class="fh-item-link" href="/article/${a.id}"${i === 0 ? ' aria-current="true"' : ''}>
          <span class="fh-item-thumb">${thumbHtml(a)}</span>
          <span class="fh-item-body">
            <span class="fh-item-title">${esc(a.title)}</span>${sub ? `
            <span class="fh-item-sub">${esc(sub)}</span>` : ''}
          </span>
          <span class="fh-item-bar" aria-hidden="true"></span>
        </a>
      </li>`; }).join('');
  return `<section class="feed-hero${list.length < 2 ? ' is-single' : ''}" data-section="feed-hero" data-feed-roll data-roll-interval="4800" data-index="0" aria-label="커버 스토리" style="--hero-h:${heroH}px">
      <div class="fh-main">${slides}</div>
      <aside class="fh-roll" aria-label="헤드라인 롤링 목록"><ol class="fh-list">${cards}</ol></aside>
    </section>`;
}

// v14.10 홈 카드 요약 정리 — 사진 캡션(… / 사진=○○)과 사이트 말머리([굿뉴스365]·[시사픽]·[온조데일리])를 떼고 깔끔한 본문 요약만.
function cleanHomeSummary(a, max = 96) {
  const raw = String((a && (a.subtitle || bodyPlainText(a.body))) || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  let text = raw; let cut = false;
  const m = /\[(?:굿뉴스365|시사픽|온조데일리)\]/.exec(text.slice(0, 260));
  if (m) { text = text.slice(m.index + m[0].length).trim(); cut = true; }
  if (!cut) text = text.replace(/^.{0,120}?사진\s*=\s*[^\s\]]+\s*/, '').trim();
  return truncate(text || raw, max);
}

/* ---------------------------------- v14.73 홈 탑뉴스 지역 분산 엔진 ---------------------------------- */

// v14.73: 탑뉴스 ‘지역’ 버킷 키 — 같은 지역 기사가 한 슬롯을 도배하지 않게 묶는 단위.
//   ① 기사에 지역(region_secondary, 없으면 region_primary)이 적혀 있으면 그 지역
//   ② 없으면 지역 보도자료(local)의 하위 카테고리(천안시·세종시·아산시…)면 그 카테고리 slug
//   ③ 둘 다 없으면 미지정 버킷 '' — 시도·정치·사회 기사는 '미지정' 한 버킷으로 묶여 역시 1칸씩만 먼저 들어간다.
export function topNewsRegionKey(a) {
  if (!a) return '';
  const rs = String(a.region_secondary || '').trim();
  if (rs) return rs;
  const slug = String(a.category_slug || '').trim();
  const pslug = String(a.parent_category_slug || '').trim();
  const pname = String(a.parent_category_name || '').trim();
  if (slug && (pslug === 'local' || /지역\s*보도자료/.test(pname))) return slug;
  const rp = String(a.region_primary || '').trim();
  if (rp) return rp;
  return '';
}

// v14.73: 홈 탑뉴스 지역 분산 선택 — 후보(순서 = 우선순위: 편집국 지정 주요뉴스 → 최신순)에서 limit건을 고른다.
//   · 1차: 지역 버킷마다 maxPerRegion(기본 1)건까지만 — 천안 6건이 몰려와도 천안은 1건만 먼저 들어간다.
//   · 2차: 자리가 남으면 버킷마다 maxPerRegion+1(2)건까지 — 후보가 한두 지역뿐일 때의 완충.
//   · 3차: 그래도 남으면 지역 제한 없이 후보 순서대로 — 빈 칸 없이 최신순으로 안전 폴백.
// v14.89: 홈 ‘탑뉴스’ 제외 지역 — 설정 top_news_exclude_regions(쉼표 구분 슬러그·지역명)을 토큰 배열로 바꾼다.
//   예: 'seosan,taean,boryeong' 또는 '서산,태안,보령' · 설정 객체·문자열·배열 모두 받는다.
export function topNewsExcludeTokens(input) {
  const raw = Array.isArray(input) ? input : (input && typeof input === 'object' ? input.top_news_exclude_regions : input);
  const arr = Array.isArray(raw) ? raw : String(raw == null ? '' : raw).split(/[,\n]+/);
  const out = [];
  for (const item of arr) {
    const s = String(item == null ? '' : item).trim().toLowerCase();
    if (s && s.length <= 20 && !out.includes(s)) out.push(s);
  }
  return out.slice(0, 40);
}

// v14.89: 지역 슬러그 ↔ 한글 지역명 대응표 — 설정에 슬러그(seosan)를 적어도 region_primary/secondary 의 한글 이름(서산시)과
//   category_name(서산시)까지 같은 지역으로 본다. (굿뉴스365·시사픽의 충남·세종 지역 슬러그 전부 포함)
export const TOP_NEWS_REGION_ALIASES = {
  seosan: ['서산', '서산시'], taean: ['태안', '태안군'], boryeong: ['보령', '보령시'], dangjin: ['당진', '당진시'],
  gongju: ['공주', '공주시'], yesan: ['예산', '예산군'], cheonan: ['천안', '천안시'], asan: ['아산', '아산시'],
  nonsan: ['논산', '논산시'], gyeryong: ['계룡', '계룡시'], geumsan: ['금산', '금산군'], buyeo: ['부여', '부여군'],
  seocheon: ['서천', '서천군'], cheongyang: ['청양', '청양군'], hongseong: ['홍성', '홍성군'],
  sejong: ['세종', '세종시'], daejeon: ['대전', '대전시'], chungnam: ['충남', '충남도', '충청남도'],
};
// v14.89: 시·군명에는 그 의회(서산시 → 서산시의회 · 태안군 → 태안군의회)도 함께 붙인다 — 6곳 본청과 그 의회를 같이 제외하기 위함.
for (const names of Object.values(TOP_NEWS_REGION_ALIASES)) {
  for (const n of [...names]) if (/[시군]$/.test(n)) names.push(`${n}의회`);
}
const isLatinToken = (s) => /^[a-z0-9_.-]+$/.test(s);
// 제목 앞머리의 [포토]·[영상]·[속보] 같은 꼬리표를 떼고 기관명 접두사를 본다(예: '[포토] 서산시의회 …').
function topNewsTitleCore(title) {
  return String(title == null ? '' : title).trim().toLowerCase().replace(/^(\s*\[[^\]]{1,20}\]\s*)+/, '').trim();
}
// 제목으로 지역을 가려낼 때의 규칙(오탐 방지):
//   · 의회 이름(…)의회)은 제목 어디에 있어도 그 의회 기사로 본다.
//   · 시·군 이름(서산시·예산군…)은 제목 맨 앞에 올 때만 — 단순 지역명(서산·예산)은 붙이지 않는다(‘예산 편성’ 같은 낱말 오탐 방지).
function regionNameMatchesTitle(titleCore, name) {
  const n = String(name == null ? '' : name).trim().toLowerCase();
  if (!n) return false;
  if (n.endsWith('의회')) return titleCore.includes(n);
  if (/[시군]$/.test(n)) return titleCore.startsWith(n);
  return false;
}
function regionFieldMatches(field, token) {
  for (const cand of [token, ...(TOP_NEWS_REGION_ALIASES[token] || [])]) {
    const c = String(cand).trim().toLowerCase();
    if (!c) continue;
    if (field === c) return true;
    // 한글 이름은 서로 포함되면 같은 지역으로 본다(서산 ↔ 서산시 · 충남 ↔ 충남도)
    if (!isLatinToken(c) && c.length >= 2 && field.length >= 2 && (field.includes(c) || c.includes(field))) return true;
  }
  return false;
}

// v14.89: 기사가 탑뉴스 제외 지역에 속하는지 — category_slug · category_name · region_primary · region_secondary 중 하나라도 일치.
//   · 라틴 문자 토큰(슬러그)은 정확히 같거나(seosan = category_slug seosan) 대응표의 한글 이름(서산시)일 때
//   · 한글 토큰은 이름 안에 들어 있으면 일치(서산 ↔ 서산시)
export function isTopNewsExcluded(a, tokens) {
  if (!a || !tokens || !tokens.length) return false;
  const fields = [a.category_slug, a.category_name, a.region_primary, a.region_secondary]
    .map((v) => String(v == null ? '' : v).trim().toLowerCase()).filter(Boolean);
  if (fields.length && tokens.some((t) => fields.some((f) => regionFieldMatches(f, t)))) return true;
  // v14.89: 카테고리·지역 필드가 없거나 중립(정치·행정 등)이어도 제목이 그 지역/의회 기사면 제외한다.
  const titleCore = topNewsTitleCore(a.title);
  if (titleCore) {
    for (const t of tokens) {
      for (const cand of [t, ...(TOP_NEWS_REGION_ALIASES[t] || [])]) {
        if (regionNameMatchesTitle(titleCore, cand)) return true;
      }
    }
  }
  return false;
}

export function diversifyTopNews(candidates, limit, { maxPerRegion = 1, excludeRegions = '' } = {}) {
  const excluded = topNewsExcludeTokens(excludeRegions);
  const list = (Array.isArray(candidates) ? candidates : []).filter((a) => a && !isTopNewsExcluded(a, excluded));
  const n = Math.max(0, Math.floor(Number(limit) || 0));
  const cap = Math.max(1, Math.floor(Number(maxPerRegion) || 1));
  if (!n || !list.length) return [];
  const out = [];
  const used = new Set();
  const counts = new Map();
  const pass = (allowed) => {
    for (const a of list) {
      if (out.length >= n) break;
      if (used.has(a.id)) continue;
      const key = topNewsRegionKey(a) || '__none__';
      if ((counts.get(key) || 0) >= allowed) continue;
      out.push(a); used.add(a.id);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  };
  pass(cap);
  if (out.length < n) pass(cap + 1);
  if (out.length < n) pass(Infinity);
  return out;
}

// v14.73: 탑뉴스 자동 채움의 지역별 1차 상한(1건 → 자리가 남으면 2건 → 최신순 폴백).
export const TOP_NEWS_MAX_PER_REGION = 1;

// v14.90: 홈 섹션 블록(현장n이슈·기획·특집·포토뉴스·지역 보도자료 등) 전용 목록 추리기 —
//   섹션 블록은 1면(헤드라인·탑뉴스)에 노출된 기사라도 자기 카테고리 최신 기사 그대로 보여 준다(리드 제외 없음).
//   블록 안에서 같은 기사가 두 번 나오는 것만 막는다.
export function sectionBlockPick(list, min = 0) {
  const seen = new Set();
  const out = [];
  for (const a of (Array.isArray(list) ? list : [])) {
    if (!a || a.id == null || seen.has(a.id)) continue;
    seen.add(a.id);
    out.push(a);
    if (min && out.length >= min) break;
  }
  return out;
}

// v14.6 D타입 첫 화면 에디토리얼 선정 — 3/4 메인 포스터 + 1/4 롤링 목록(헤드라인 후보 4건)을 맨 앞에,
// v14.10: 그 아래 'THE BRIEF 주요 뉴스 01·02·03' 3단 브리핑을 없애고 탑뉴스 카드 그리드 4건으로 바꾼다.
// 탑뉴스 카드 = 커버에 안 나온 기사 중 사진 있는 최신 일반기사 → 사진 있는 기사 → 최신 기사 순으로 채운다(v14.19: 톱기사 체크 우선 없이 최신 발행순).
// reader.mjs(1면 기사 제외 목록)도 같은 함수를 써서 카테고리 섹션과 겹치지 않게 한다.
export function pickFeedEditorial(d, { heroCount = 4, topCount = 8, excludeRegions } = {}) {
  const { top, rest, hero } = d;
  // v14.89: 탑뉴스 자동 채움 제외 지역 — 옵션 excludeRegions 또는 d.settings.top_news_exclude_regions.
  //   편집국이 직접 ‘탑뉴스’(is_top_news)로 체크한 기사(designated)는 수동 의도이므로 이 제외를 적용하지 않는다.
  const topExclude = topNewsExcludeTokens(excludeRegions !== undefined ? excludeRegions : (d && d.settings ? d.settings : ''));
  const poolAll = d.all && d.all.length ? d.all : [top, ...rest].filter(Boolean);
  // v14.30: 후보 풀도 예외 없이 최신 발행순(발행·엠바고 해제 시각 DESC, id DESC)으로 정렬 — 헤드라인 후보(hero)가 앞에 끼어 구 기사가 먼저 오지 않게.
  const tOf = (a) => Date.parse(a.effective_at || a.published_at || a.created_at || 0) || 0;
  const seen = new Set();
  const collected = [];
  for (const a of [...((hero && hero.length) ? hero : [top, ...rest]), ...poolAll]) {
    if (!a || seen.has(a.id)) continue;
    seen.add(a.id); collected.push(a);
  }
  const ordered = collected.sort((x, y) => tOf(y) - tOf(x) || (Number(y.id) || 0) - (Number(x.id) || 0)).slice(0, Math.max(90, topCount + heroCount + 6));
  if (!ordered.length) return { heroSlides: [], topNews: [] };
  const isNews = (a) => (a.article_type || 'news') === 'news';
  // v14.30: 헤드라인은 최신 발행순(store.headlineStories) — 그 중 사진 있는 기사를 먼저 커버·롤링 목록에 올리고
  //   자리가 남으면 최신 후보 중 사진 있는 기사 → 나머지 최신 기사 순으로 채워 사진 없는 기사(로고 자리표시)를 맨 앞에 두지 않는다.
  const designated = (hero && hero.length) ? hero.filter((a) => a && !a._hlFill) : [];
  const hasImg = (a) => !!(a && (a.image || articleYoutubeId(a)));
  let heroSlides = [];
  for (const a of designated) {
    if (heroSlides.length >= heroCount) break;
    if (hasImg(a)) heroSlides.push(a);
  }
  const heroPicked = new Set(heroSlides.map((a) => a.id));
  const designatedIds = new Set(designated.map((a) => a.id));
  // v14.73: 헤드라인 자동 채움도 지역 분산 — 지정 헤드라인이 모자랄 때 한 지역 기사로 커버가 도배되지 않게.
  if (heroSlides.length < heroCount) {
    const heroPool = ordered.filter((a) => !heroPicked.has(a.id) && !designatedIds.has(a.id) && hasImg(a));
    for (const a of diversifyTopNews(heroPool, heroCount - heroSlides.length, { maxPerRegion: TOP_NEWS_MAX_PER_REGION })) {
      heroSlides.push(a); heroPicked.add(a.id);
    }
  }
  for (const a of designated) {
    if (heroSlides.length >= heroCount) break;
    if (heroPicked.has(a.id)) continue;
    heroSlides.push(a); heroPicked.add(a.id);
  }
  if (!heroSlides.length) {
    // v14.73: 폴백 헤드라인도 지역 분산 — 사진 있는 일반기사 → 사진 있는 기사 → 나머지 순, 각 최신순.
    const fbPool = [
      ...ordered.filter((a) => isNews(a) && !!a.image),
      ...ordered.filter((a) => !(isNews(a) && !!a.image) && !!a.image),
      ...ordered.filter((a) => !a.image),
    ];
    heroSlides = diversifyTopNews(fbPool, heroCount, { maxPerRegion: TOP_NEWS_MAX_PER_REGION });
  }
  const heroTaken = new Set(heroSlides.map((a) => a.id));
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
  // 탑뉴스 카드 — 헤드라인(커버)에 나온 기사와 겹치지 않게, 새로 올라오는 기사들이 최신순으로 자동으로 채운다.
  //   (v14.20 최종 기준: 헤드라인 = 신문사가 체크한 기사 / 탑뉴스 = 최신 발행순 자동)
  // v14.52: 관리자 ‘노출 위치 [✓] 탑뉴스’(is_top_news=1) 기사를 맨 앞자리에 지정 순서대로 먼저 배치하고, 남은 자리는 최신순으로 채운다.
  const TOP_NEWS_N = Math.max(4, Math.min(12, Number(topCount) || 8));
  const topNews = [];
  const topNewsPicked = new Set();
  for (const a of (Array.isArray(d.topNewsDesignated) ? d.topNewsDesignated : [])) {
    if (topNews.length >= TOP_NEWS_N) break;
    if (!a || heroTaken.has(a.id) || topNewsPicked.has(a.id)) continue;
    topNews.push(a); topNewsPicked.add(a.id);
  }
  // v14.73: 탑뉴스 자동 채움 — 편집국이 직접 체크한 ‘탑뉴스’(is_top_news)는 위에서 이미 맨 앞(지역 제한 예외)이고,
  //   나머지 자리는 같은 지역(시·군·구)이 슬롯을 도배하지 않게 지역 분산(diversifyTopNews)으로 고른다.
  //   후보 순서(사진 있는 일반기사 → 사진 있는 기사 → 나머지, 각 최신순)는 그대로 두고 고르기만 분산한다.
  const autoTop = Math.max(0, TOP_NEWS_N - topNews.length);
  if (autoTop > 0) {
    // v14.89: 제외 지역(top_news_exclude_regions) 기사는 탑뉴스 자동 채움 후보에서 뺀다(다른 섹션·지역뉴스·/category/ 는 그대로).
    const pool = restOrdered.filter((a) => !topNewsPicked.has(a.id) && !picked.has(a.id) && !isTopNewsExcluded(a, topExclude));
    const tiered = [
      ...pool.filter((a) => isNews(a) && !!a.image),
      ...pool.filter((a) => !(isNews(a) && !!a.image) && !!a.image),
      ...pool.filter((a) => !a.image),
    ];
    for (const a of diversifyTopNews(tiered, autoTop, { maxPerRegion: TOP_NEWS_MAX_PER_REGION, excludeRegions: topExclude })) {
      topNews.push(a); topNewsPicked.add(a.id);
    }
  }
  return { heroSlides, topNews };
}

// v14.10 D타입 상단 최신뉴스 티커 — 헤더 바로 아래 한 줄 띠. 한 줄씩 위로 부드럽게 슬라이드·페이드되며 롤링한다.
// (전환·일시정지는 app.js [data-ticker-v], 마우스 hover·포커스 시 멈춤. PC·모바일 모두 한 줄 고정)
// v14.17: 오른쪽 끝 빈 공간에 공식 유튜브 채널 단추(.ticker-yt) — 관리자 설정 sns_youtube_url 이 있을 때만 표시(새 창).
function feedTicker(items = [], settings = null) {
  const list = (items || []).filter((a) => a && a.id).slice(0, 10);
  if (!list.length) return '';
  const rows = list.map((a, i) => `<li class="ticker-v-item${i === 0 ? ' is-active' : ''}" data-ticker-v-item><a href="/article/${a.id}"${i === 0 ? '' : ' tabindex="-1"'}><span class="ticker-title">${esc(a.title)}</span></a></li>`).join('');
  // v14.19: 오른쪽 끝에 푸터와 같은 동그란 SNS 아이콘 3종(X · Facebook · YouTube) — 등록된 채널만
  const ytBtn = tickerSnsHtml(settings);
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

// D타입 카테고리 피드 — 3열 그리드에 대표 카드 1장(2열) + 일반 카드.
function feedCatSection(section, settings = null, count = 5) {
  const { cat, articles } = section;
  if (!articles || !articles.length) return '';
  const n = Math.max(3, Math.min(8, Number(count) || 5));
  const list = articles.slice(0, n);
  const href = categoryHref(settings, cat.slug);
  const cards = list.map((a, i) => feedCard(a, { lead: i === 0 && list.length >= 4 })).join('');
  return `<section class="feed-cat" data-section="feed-cat" data-cat="${esc(cat.slug)}">
        <header class="feed-head sm">
          <div><h2><a href="${href}">${esc(cat.name)}</a></h2></div>
          <a class="feed-more" href="${href}">더보기 ${ICON.chevron}</a>
        </header>
        <div class="feed-cat-grid">${cards}</div>
      </section>`;
}

// v15.01: 오른쪽 사이드바용 컴팩트 카테고리 상자 — 기획·특집처럼 1년에 몇 회만 나오는 코너를
//   큰 카드 판(3열) 대신 300px 사이드바에 ‘많이 본 뉴스’ 위 등으로 작게 — 썸네일 없이 제목 위주 2~3건(1~2줄 말줄임).
export function feedSideCatBox(sec, settings = null, count = 3) {
  const { cat, articles } = sec || {};
  if (!cat) return '';
  const list = sectionBlockPick(articles || [], 0).slice(0, Math.max(2, Math.min(3, Number(count) || 3)));
  if (!list.length) return '';
  const href = categoryHref(settings, cat.slug);
  // v15.02: 사이드바 시그니처 '기획·특집' 상자 — SPECIAL 배지 + 1번째 기사만 16:9 썸네일, 나머지는 제목만(2~3건)
  return `<section class="side-box feed-side-mini" data-side-cat="${esc(cat.slug)}" aria-label="${esc(cat.name)}">
        <header class="side-box-head">
          <div class="sb-title"><h3><span class="fsm-badge" aria-hidden="true">SPECIAL</span><a href="${href}">${esc(cat.name)}</a></h3></div>
          <a class="side-mini-more" href="${href}">더보기 ${ICON.chevron}</a>
        </header>
        <ul class="side-mini-list">${list.map((a, i) => `<li class="side-mini-item${i === 0 ? ' is-lead' : ''}"><a href="/article/${a.id}">${i === 0 ? `<span class="side-mini-thumb">${thumbHtml(a)}</span>` : ''}<span class="side-mini-title">${esc(a.title)}</span></a></li>`).join('')}</ul>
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
  // v14.70: '오피니언' 칸(증명사진이 대표 사진인 칼럼)은 is-opinion 으로 표시해 — style.css에서 사진만 80×80으로 줄여 제목 왼쪽에 둔다.
  const isOpinionCol = (cat) => {
    const slug = String((cat && cat.slug) || '');
    const name = String((cat && cat.name) || '');
    return slug === 'opinion' || name.includes('오피니언');
  };
  return blocks.map((block) => {
    const parent = block.cat || {};
    const cols = (block.children || []).map((child) => {
      const list = child.articles || [];
      const lead = list[0];
      const more = list.slice(1, 4);
      const href = categoryHref(settings, child.cat.slug);
      return `<section class="feed-local-col${isOpinionCol(child.cat) ? ' is-opinion' : ''}" data-region="${esc(child.cat.slug)}">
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

/* ---------------------------------- Type D home modules (v14.20) ---------------------------------- */

// 모듈 하나를 HTML 로 만든다. 반환: { kind: 'full'|'main'|'side', html } 또는 null(보여 줄 내용이 없음).
function renderFeedModule(m, d) {
  const { settings, banners, photos, videos, opinions, rankingList } = d;
  const def = HOME_MODULE_BY_TYPE[m.type];
  const opts = m.opts || {};
  // v15.01: 카테고리 피드의 ‘우측 컴팩트’ 옵션 — 큰 카드 판 대신 오른쪽 사이드바의 제목 상자(2~3건)로 그리고, side 모듈로 묶는다.
  const kind = (m.type === 'cat_feed' && opts.compact) ? 'side' : (def ? def.kind : 'main');
  const editorial = d.editorial || pickFeedEditorial(d, editorialCounts(d.modules || []));
  const strip = bannerSlot('strip', banners);
  const sectionBanner = bannerSlot('section', banners);
  const sideBanner = bannerSlot('side', banners);
  const topBanner = bannerSlot('top', banners);
  switch (m.type) {
    case 'hero': {
      const html = feedHero(editorial.heroSlides, opts);
      return html ? { kind, html } : null;
    }
    case 'strip_banner': {
      return strip ? { kind, html: `<div class="strip-wrap feed-strip">${strip}</div>` } : null;
    }
    case 'section_banner': {
      return sectionBanner ? { kind, html: `<div class="strip-wrap feed-strip feed-strip-section">${sectionBanner}</div>` } : null;
    }
    case 'side_banner': {
      return sideBanner ? { kind, html: `<div class="feed-side-ads">${sideBanner}</div>` } : null;
    }
    case 'side_rank': {
      const limit = Math.max(3, Math.min(10, Number(opts.count) || 7));
      const rank = rankingList && rankingList.length ? `<section class="side-box rank-box feed-panel feed-side-rank">
          <header class="side-box-head"><div class="sb-title"><h3>많이 본 뉴스</h3></div></header>
          ${rankList(rankingList, { limit })}
        </section>` : '';
      const report = opts.report !== false ? reportCtaBox(settings) : '';
      const html = `${rank}${report}`;
      return html ? { kind, html } : null;
    }
    case 'top_news': {
      const html = feedTopNews(editorial.topNews);
      return html ? { kind, html } : null;
    }
    case 'top_banner': {
      return topBanner ? { kind, html: `<div class="feed-top-ad">${topBanner}</div>` } : null;
    }
    case 'cat_feed': {
      const slug = m.slug || '';
      const sec = (d.sections || []).find((s) => s.cat && s.cat.slug === slug && !(s.children && s.children.length));
      if (!sec) return null;
      if (d.videoCat && slug === d.videoCat.slug) return null;
      if (opts.compact) {
        const html = feedSideCatBox(sec, settings, Math.max(2, Math.min(3, Number(opts.count) || 3)));
        return html ? { kind, html } : null;
      }
      const html = feedCatSection(sec, settings, opts.count);
      return html ? { kind, html } : null;
    }
    case 'region_grid': {
      const html = feedRegionBlock(d.regionSections || [], settings);
      return html ? { kind, html } : null;
    }
    case 'opinion_cols': {
      const FEED_OPINION_SLUGS = ['reporter-note', 'column'];
      const html = feedOpinionCols((d.sections || []).filter((s) => FEED_OPINION_SLUGS.includes(s.cat && s.cat.slug)), settings);
      return html ? { kind, html } : null;
    }
    case 'video_theater': {
      if (!showHomeVideoSection(settings) || !videos || !videos.length) return null;
      const count = Math.max(3, Math.min(6, Number(opts.count) || 3));
      const h = Math.max(200, Math.min(460, Number(opts.height) || 260));
      // v15.00: 표시 방식이 'shorts'(쇼츠만)면 16:9 3열 그리드 대신 9:16 쇼츠 스트립으로 보여 준다.
      const shortOnly = d.videoMode === 'shorts';
      const grid = opts.grid === true && !shortOnly;
      // v14.30: 메인 영상판 3열 그리드 — 최신 영상을 넉넉히(최대 15개 = 5쪽) 불러와 3개씩 보여 주고 헤더의 ‹ / › 단추로 다음·이전 3개를 페이지 전환한다(app.js [data-video-board]).
      const list = grid ? videos.slice(0, Math.min(15, count * 5)) : videos.slice(0, count);
      let inner;
      if (grid) {
        const cards = list.map((a, i) => `<article class="fv3-card" data-article-id="${a.id}" data-vb-card${i >= count ? ' hidden' : ''}>
        <a class="fv3-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}" draggable="false">${videoThumbHtml(a)}<span class="shorts-play">${ICON.play}</span></a>
        <h3 class="fv3-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
      </article>`).join('');
        inner = `<div class="feed-video-grid3${count <= 3 ? ' is-fixed' : ''}" data-video-board data-vb-per="${count}">${cards}</div>`;
      } else {
        inner = videoGallery({ videos, variant: 'feed', kind: 'video', mode: d.videoMode });
      }
      const boardNav = (grid && list.length > count) ? `<div class="vb-nav" data-vb-nav><button type="button" class="vb-btn" data-vb-prev aria-label="이전 영상 3개"><span class="vb-ico" aria-hidden="true">‹</span></button><button type="button" class="vb-btn" data-vb-next aria-label="다음 영상 3개"><span class="vb-ico" aria-hidden="true">›</span></button></div>` : '';
      const html = `<section class="feed-section feed-media video-section video-theater${grid ? '' : ' is-strip'}" data-media-section="video" data-video-category="${esc((d.videoCat && d.videoCat.slug) || '')}" style="--vt-h:${h}px;--vt-cols:${Math.min(3, count)}">
      <header class="feed-head"><div><h2>${esc(videoSectionTitle(d, '영상 · 쇼츠'))}</h2></div><div class="feed-tools">${boardNav}<a class="feed-more" href="${videoSectionHref(settings, d)}">더보기 ${ICON.chevron}</a></div></header>
      ${inner}
    </section>`;
      return { kind, html };
    }
    // v15.04: 독립 모듈 — 롱폼 영상(16:9) · 어두운 영상 판 스타일 계승, 콤팩트 16:9 그리드(기본 3장). 쇼츠는 제외.
    case 'video_wide': {
      if (!showHomeVideoSection(settings)) return null;
      const count = Math.max(3, Math.min(6, Number(opts.count) || 3));
      const pool = Array.isArray(d.videosWide) ? d.videosWide : (d.videos || []);
      // v15.08: video_theater 와 분리되며 빠졌던 ‹ / › 3장씩 넘기기(data-vb-nav) 복원 — 최대 12개(기본 3장 × 4쪽)까지 넘겨 본다.
      //   routes/reader.mjs 가 videosWide 를 limit 12 로 이미 불러온다. 화면엔 count 장씩, 나머지는 hidden 으로 대기.
      const list = (pool || []).filter((a) => a && videoShapeOf(a) === 'wide').slice(0, Math.min(12, count * 4));
      if (!list.length) return null;
      const title = String(opts.title || '').trim() || videoSectionTitle(d, '영상');
      const cards = list.map((a, i) => `<article class="fv3-card" data-article-id="${a.id}" data-vb-card${i >= count ? ' hidden' : ''}>
        <a class="fv3-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}" draggable="false">${videoThumbHtml(a)}<span class="shorts-play">${ICON.play}</span></a>
        <h3 class="fv3-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
      </article>`).join('');
      const boardNav = list.length > count ? `<div class="vb-nav" data-vb-nav><button type="button" class="vb-btn" data-vb-prev aria-label="이전 영상 3개"><span class="vb-ico" aria-hidden="true">‹</span></button><button type="button" class="vb-btn" data-vb-next aria-label="다음 영상 3개"><span class="vb-ico" aria-hidden="true">›</span></button></div>` : '';
      const html = `<section class="feed-section feed-media video-section video-theater video-wide" data-media-section="video" data-video-module="video_wide" data-video-category="${esc((d.videoCat && d.videoCat.slug) || '')}" style="--vt-cols:${Math.min(3, list.length)}">
      <header class="feed-head"><div><h2>${esc(title)}</h2></div><div class="feed-tools">${boardNav}<a class="feed-more" href="${esc(videoModuleHref(settings, d, 'wide'))}">더보기 ${ICON.chevron}</a></div></header>
      <div class="feed-video-grid3 is-fixed video-wide-grid" data-video-board data-vb-per="${count}">${cards}</div>
    </section>`;
      return { kind, html };
    }
    // v15.04: 독립 모듈 — 쇼츠(9:16) 슬림 줄. 원래 9:16 보다 짧은 3:4 카드(기본 5장 가로 배열 · 모바일 2열) · 쇼츠가 없으면 자동 숨김.
    case 'video_shorts': {
      if (!showHomeVideoSection(settings)) return null;
      const count = Math.max(2, Math.min(8, Number(opts.count) || 5));
      const pool = Array.isArray(d.videosShorts) ? d.videosShorts : (d.videos || []);
      const list = (pool || []).filter((a) => a && videoShapeOf(a) === 'shorts').slice(0, count);
      if (!list.length) return null;
      const title = String(opts.title || '').trim() || '쇼츠';
      const html = `<section class="feed-section feed-shorts" data-media-section="shorts" data-video-module="video_shorts">
      <header class="feed-head"><div><h2>${esc(title)}</h2></div><div class="feed-tools"><a class="feed-more" href="${esc(videoModuleHref(settings, d, 'shorts'))}">더보기 ${ICON.chevron}</a></div></header>
      <div class="shorts-row">${list.map((a) => shortsCard(a)).join('')}</div>
    </section>`;
      return { kind, html };
    }
    case 'photo_showcase': {
      const count = Math.max(3, Math.min(10, Number(opts.count) || 10));
      const list = (photos || []).slice(0, count);
      if (!list.length) return null;
      const html = `<section class="feed-section feed-media feed-photo photo-section" data-media-section="photo">
      <header class="feed-head"><div><h2>포토</h2></div><a class="feed-more" href="/photos">더보기 ${ICON.chevron}</a></header>
      ${photoShowcase(list)}
    </section>`;
      return { kind, html };
    }
    case 'bottom_widgets': {
      const limit = Math.max(3, Math.min(10, Number(opts.count) || 7));
      const html = `<section class="feed-section feed-bottom" data-section="feed-bottom">
      <div class="feed-bottom-grid">
        <section class="side-box rank-box feed-panel">
          <header class="side-box-head"><div class="sb-title"><h3>많이 본 뉴스</h3></div></header>
          ${rankList(rankingList, { limit })}
        </section>
        ${opinions && opinions.length ? opinionBox(opinions, { cls: 'feed-panel' }) : ''}
        ${reportCtaBox(settings)}
      </div>
    </section>`;
      return { kind, html };
    }
    default:
      return null;
  }
}

export function feedHome(d) {
  const { settings } = d;
  const modules = Array.isArray(d.modules) && d.modules.length ? d.modules : defaultHomeModules({ settings, categories: d.categories || [] });
  const built = [];
  for (const m of modules) {
    if (m.on === false) continue;
    const r = renderFeedModule(m, d);
    if (r && r.html) built.push({ m, kind: r.kind, html: r.html });
  }

  // 모듈 배치: full(전체 폭)은 그대로 한 줄, side(오른쪽 칼럼)는 바로 뒤의 main 모듈들과 2단 밴드를 이룬다.
  //   밴드 높이 = max(본문 스택, 사이드 칼럼) → 사이드 칼럼이 길어도 다음 full 모듈(영상·포토 등)이 자동으로 아래로 밀리고
  //   겹치거나 잘리지 않는다(position:sticky 없음 · 일반 흐름).
  const modAttrs = (b) => {
    const label = b.m.type === 'cat_feed' ? `cat_feed:${b.m.slug || ''}` : b.m.type;
    return `class="home-module is-${b.kind}" data-home-module="${esc(b.m.type)}" data-module-id="${esc(label)}"`;
  };
  // v14.46: 수동 AdSense 자리 — main_mid 는 마지막 2단 밴드의 왼쪽 본문 칼럼(.home-band-main) 맨 아래(기사 아래 · 오른쪽 제보 박스 왼쪽 옆)에 넣는다.
  //   밴드(본문 칼럼)가 없는 레이아웃이면 기존처럼 section_banner 모듈 직전, 그것도 없으면 모듈 끝. home_bottom 은 맨 아래 그대로.
  const midAd = bannerSlot('main_mid', d.banners || {});
  const bottomAd = bannerSlot('home_bottom', d.banners || {});
  const midInner = midAd ? `<div class="strip-wrap feed-strip home-mid-ad">${midAd}</div>` : '';
  const midHtmlFull = midAd ? `<div class="home-module is-full" data-home-module="main_mid">${midInner}</div>` : '';
  const midHtmlMain = midAd ? `<div class="home-module is-main home-mid-module" data-home-module="main_mid">${midInner}</div>` : '';
  let midDone = !midAd;
  const out = []; // 문자열(일반 모듈) 또는 밴드 객체 — main_mid 를 마지막 밴드 안에 넣으려고 밴드는 나중에 문자열로 만든다.
  let i = 0;
  while (i < built.length) {
    const cur = built[i];
    if (cur.kind !== 'side') {
      out.push(`<div ${modAttrs(cur)}>${cur.html}</div>`);
      i += 1;
      continue;
    }
    const sideList = [];
    while (i < built.length && built[i].kind === 'side') { sideList.push(built[i]); i += 1; }
    const mainList = [];
    while (i < built.length && built[i].kind === 'main') { mainList.push(built[i]); i += 1; }
    out.push({ band: true, mainList, sideList });
  }
  // ① 마지막 home-band(본문 칼럼이 있는 밴드)의 .home-band-main 맨 아래 — 현장n이슈 기사 바로 아래 · 제보를 기다립니다 왼쪽 옆
  if (!midDone) {
    for (let k = out.length - 1; k >= 0; k -= 1) {
      if (out[k] && out[k].band && out[k].mainList.length) { out[k].mainList.push({ mid: true }); midDone = true; break; }
    }
  }
  const outHtml = out.map((b) => {
    if (!b || !b.band) return b;
    return `<section class="home-band${b.mainList.length ? ' has-main' : ''}" data-home-band>
      <div class="home-band-main">${b.mainList.map((x) => (x.mid ? midHtmlMain : `<div ${modAttrs(x)}>${x.html}</div>`)).join('\n        ')}</div>
      <aside class="home-band-side feed-side-col" aria-label="사이드바">${b.sideList.map((x) => `<div ${modAttrs(x)}>${x.html}</div>`).join('\n        ')}</aside>
    </section>`;
  });
  // ② 폴백: 2단 밴드가 없는 레이아웃이면 section_banner 모듈 직전, 그것도 없으면 모듈 끝.
  if (!midDone) {
    const at = outHtml.findIndex((h) => typeof h === 'string' && h.includes('data-home-module="section_banner"'));
    if (at >= 0) outHtml.splice(at, 0, midHtmlFull); else outHtml.push(midHtmlFull);
    midDone = true;
  }
  const bottomHtml = bottomAd ? `<div class="home-module is-full" data-home-module="home_bottom"><div class="strip-wrap feed-strip home-bottom-ad">${bottomAd}</div></div>` : '';
  return `<main id="main" class="home home-feed">
    ${feedTicker(d.tickerItems, settings)}
    ${liveBannerHtml(settings)}<div class="container">
      <div class="home-modules" data-home-modules>
      ${outHtml.join('\n      ')}
      ${bottomHtml}
      </div>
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
  // v14.72: 팝업 배너도 노출 기기(전체/PC만/모바일만)를 지킨다 — 서버(deviceAllows) + CSS 미디어 쿼리 이중
  const list = ((banners && banners.popup) || []).filter((b) => b && b.image && deviceAllows(b, banners)).slice(0, 2);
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
    const dv = bannerDeviceOf(b);
    return `<article class="home-popup-card${dv === 'all' ? '' : ` ad-dev-${dv}`}" data-popup-id="${Number(b.id) || 0}" data-device="${dv}">
        <div class="home-popup-media">${inner}</div>
        <div class="home-popup-foot">
          <button type="button" class="home-popup-today" data-popup-today>오늘 하루 보지 않기</button>
          <button type="button" class="home-popup-close" data-popup-close aria-label="팝업 닫기">닫기 <span aria-hidden="true">×</span></button>
        </div>
      </article>`;
  }).join('');
  return `<div class="home-popup" id="homePopup" role="dialog" aria-modal="true" aria-label="메인 팝업 안내" data-nosnippet hidden>
    <div class="home-popup-dim" data-popup-close></div>
    <div class="home-popup-cards${list.length > 1 ? ' is-two' : ''}">${cards}</div>
  </div>`;
}

/* ---------------------------------- page assembly ---------------------------------- */

export function renderHomePage({ settings, categories, activeSlug, tickerItems, banners, lastEdited, data, viewer = null }) {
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
    // v14.82: 홈 설명 — 관리자 설정 site_description(사이트 소개문) → 태그라인 → 기본값.
    //        (태그라인 한 줄뿐이면 구글이 첫 기사 문장을 홈 스니펫으로 끌어다 쓴다.)
    description: siteDescription(settings),
    canonicalPath: '/',
    og: { type: 'website', image: settings.og_image || settings.logo_url || (data.top && data.top.image) || '' },
    jsonLd,
  });
  return renderDocument({ settings, categories, activeSlug: '', tickerItems, banners, lastEdited, head, body, bodyClass: 'page-home', viewer });
}
