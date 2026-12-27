// Reader-side layout: document head (SEO/OG/Twitter/JSON-LD), header per site type,
// ticker, footer (legal notices) and shared UI components.

import {
  esc, truncate, fmtShort, fmtDateTime, fmtLongDate, fmtDateWithDay, relativeTime, palette, composeCaption,
} from '../util.mjs';

export const ICON = {
  search: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>',
  x: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M18.9 2H22l-6.8 7.8L23.3 22h-6.3l-4.9-6.5L6.5 22H3.4l7.3-8.3L1.2 2h6.4l4.4 5.9L18.9 2zm-1.1 18h1.7L7.1 3.9H5.3L17.8 20z"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M13.5 22v-8.2h2.8l.4-3.2h-3.2V8.5c0-.9.3-1.6 1.6-1.6h1.7V4c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.4H7.3v3.2h2.8V22h3.4z"/></svg>',
  naver: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M4 4h5.3l5.4 8.2V4H20v16h-5.3l-5.4-8.2V20H4V4z"/></svg>',
  link: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.1 0l2.8-2.8a5 5 0 0 0-7.1-7.1L11.4 4.5"></path><path d="M14 11a5 5 0 0 0-7.1 0L4.1 13.8a5 5 0 0 0 7.1 7.1l1.4-1.4"></path></svg>',
  print: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"></path><rect x="3" y="9" width="18" height="8" rx="2"></rect><path d="M6 14h12v7H6z"></path></svg>',
  heart: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 21s-7.6-4.6-10-9.2C.3 8.3 2.5 4.5 6.2 4.5c2.2 0 3.9 1.2 4.8 2.8.9-1.6 2.6-2.8 4.8-2.8 3.7 0 5.9 3.8 4.2 7.3C19.6 16.4 12 21 12 21z"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>',
  mail: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="M3.5 6.5L12 13l8.5-6.5"></path></svg>',
  phone: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"></path></svg>',
  pen: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>',
  clock: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>',
  eye: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"></path><circle cx="12" cy="12" r="3"></circle></svg>',
  arrow: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"></path></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"></path></svg>',
};

export function siteUrlOf(settings) {
  const raw = String(settings.site_url || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(raw)) return raw;
  const dom = String(settings.domain || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  return dom ? `https://${dom}` : '';
}

export function absUrl(settings, pathOrUrl) {
  const v = String(pathOrUrl || '');
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  const base = siteUrlOf(settings);
  return base ? `${base}${v.startsWith('/') ? '' : '/'}${v}` : v;
}

export function jsonLdScript(obj) {
  return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
}

/** Build <head> inner HTML for a reader page. */
export function renderHead({ settings, title, description, canonicalPath = '/', og = {}, jsonLd = [], noindex = false }) {
  const siteName = settings.site_name || '뉴스';
  const siteUrl = siteUrlOf(settings);
  const fullTitle = title ? `${title} : ${siteName}` : `${siteName}${settings.tagline ? ` - ${settings.tagline}` : ''}`;
  const desc = truncate(description || settings.tagline || `${siteName} 최신 뉴스`, 200);
  const canonical = siteUrl ? absUrl(settings, canonicalPath) : '';
  const ogImage = absUrl(settings, og.image || settings.og_image || settings.logo_url || '');
  const ogType = og.type || 'website';
  const parts = [];
  parts.push(`<meta charset="utf-8">`);
  parts.push(`<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`);
  parts.push(`<title>${esc(fullTitle)}</title>`);
  parts.push(`<meta name="description" content="${esc(desc)}">`);
  parts.push(`<meta name="robots" content="${noindex ? 'noindex,follow' : 'index,follow'}">`);
  if (canonical) parts.push(`<link rel="canonical" href="${esc(canonical)}">`);
  if (settings.site_verification_naver) parts.push(`<meta name="naver-site-verification" content="${esc(settings.site_verification_naver.trim())}">`);
  if (settings.site_verification_google) parts.push(`<meta name="google-site-verification" content="${esc(settings.site_verification_google.trim())}">`);
  parts.push(`<meta name="theme-color" content="${esc(settings.brand_color || '#1E3A8A')}">`);
  parts.push(`<meta name="format-detection" content="telephone=no">`);
  // Open Graph
  parts.push(`<meta property="og:locale" content="ko_KR">`);
  parts.push(`<meta property="og:site_name" content="${esc(siteName)}">`);
  parts.push(`<meta property="og:type" content="${esc(ogType)}">`);
  parts.push(`<meta property="og:title" content="${esc(og.title || fullTitle)}">`);
  parts.push(`<meta property="og:description" content="${esc(desc)}">`);
  if (canonical) parts.push(`<meta property="og:url" content="${esc(canonical)}">`);
  if (ogImage) parts.push(`<meta property="og:image" content="${esc(ogImage)}">`);
  if (og.imageAlt) parts.push(`<meta property="og:image:alt" content="${esc(og.imageAlt)}">`);
  // Twitter
  parts.push(`<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">`);
  parts.push(`<meta name="twitter:title" content="${esc(og.title || fullTitle)}">`);
  parts.push(`<meta name="twitter:description" content="${esc(desc)}">`);
  if (ogImage) parts.push(`<meta name="twitter:image" content="${esc(ogImage)}">`);
  // Article (Google News / portal friendly)
  if (og.type === 'article') {
    if (og.publishedTime) parts.push(`<meta property="article:published_time" content="${esc(og.publishedTime)}">`);
    if (og.modifiedTime) parts.push(`<meta property="article:modified_time" content="${esc(og.modifiedTime)}">`);
    if (og.section) parts.push(`<meta property="article:section" content="${esc(og.section)}">`);
    if (og.author) parts.push(`<meta property="article:author" content="${esc(og.author)}">`);
    parts.push(`<meta name="twitter:label1" content="작성자">`);
    if (og.author) parts.push(`<meta name="twitter:data1" content="${esc(og.author)}">`);
  }
  parts.push(`<link rel="alternate" type="application/rss+xml" title="${esc(siteName)} RSS" href="/rss.xml">`);
  parts.push(`<link rel="icon" type="image/svg+xml" href="/favicon.svg">`);
  parts.push(`<link rel="preconnect" href="https://fonts.googleapis.com">`);
  parts.push(`<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`);
  parts.push(`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&family=Noto+Serif+KR:wght@700&display=swap">`);
  parts.push(`<link rel="stylesheet" href="/assets/style.css?v=5">`);
  for (const ld of jsonLd) if (ld) parts.push(jsonLdScript(ld));
  return parts.join('\n');
}

export function paletteStyle(settings) {
  const p = palette(settings.brand_color);
  return `--brand:${p.brand};--brand-dark:${p.dark};--brand-deep:${p.deep};--brand-night:${p.night};--brand-tint:${p.tint};--brand-soft:${p.soft};--brand-mid:${p.mid};--on-brand:${p.onBrand};--brand-accent:${p.accent};`;
}

function logoHtml(settings, { light = false } = {}) {
  const name = settings.site_name || '뉴스';
  if (settings.logo_url) {
    return `<img class="logo-img" src="${esc(settings.logo_url)}" alt="${esc(name)}" />`;
  }
  const mark = esc(Array.from(name)[0] || 'N');
  return `<span class="logo-mark" aria-hidden="true">${mark}</span><span class="logo-text">${esc(name)}</span>`;
}

function searchForm(className = 'search-form', q = '') {
  return `<form class="${className}" action="/search" method="get" role="search">
    <input type="search" name="q" value="${esc(q)}" placeholder="검색어를 입력하세요" aria-label="기사 검색" autocomplete="off">
    <button type="submit" aria-label="검색">${ICON.search}</button>
  </form>`;
}

function tickerHtml(items, { label = '속보', variant = 'bar' } = {}) {
  if (!items || !items.length) return '';
  const lis = items.map((a, i) => {
    const time = a.effective_at ? relativeTime(a.effective_at) : '';
    return `<a class="ticker-item${i === 0 ? ' is-on' : ''}" href="/article/${a.id}" data-ticker-item>
      <span class="ticker-title">${esc(truncate(a.title, 70))}</span>${time ? `<span class="ticker-time">${esc(time)}</span>` : ''}
    </a>`;
  }).join('');
  return `<div class="ticker ticker-${variant}" aria-label="${esc(label)}">
    <div class="container ticker-in">
      <span class="ticker-label"><span class="live-dot" aria-hidden="true"></span>${esc(label)}</span>
      <div class="ticker-track" data-ticker>${lis}</div>
    </div>
  </div>`;
}

function navLinks(categories, activeSlug, extraClass = 'nav-list') {
  const items = [`<a class="nav-item${activeSlug === '' ? ' is-active' : ''}" href="/">전체</a>`];
  for (const c of categories) {
    items.push(`<a class="nav-item${activeSlug === c.slug ? ' is-active' : ''}" href="/category/${encodeURIComponent(c.slug)}">${esc(c.name)}</a>`);
  }
  return `<nav class="${extraClass}" aria-label="카테고리">${items.join('')}</nav>`;
}

/**
 * Site header for all three layout types.
 */
export function renderSiteHeader({ settings, categories, activeSlug = '', tickerItems = [], banners = {}, lastEdited = '', todayLabel = '' }) {
  const type = settings.site_type || 'classic';
  const dateLabel = todayLabel || fmtDateWithDay();
  const edited = lastEdited ? `최종편집 ${fmtDateTime(lastEdited)}` : '';
  const headerBanner = bannerSlot('header', banners, 'ad-header');

  if (type === 'magazine') {
    return `<header class="site-header hdr-magazine">
      <div class="topbar topbar-dark">
        <div class="container topbar-in">
          <div class="topbar-left"><span class="topbar-date">${esc(dateLabel)}</span>${edited ? `<span class="topbar-edit">${esc(edited)}</span>` : ''}</div>
          <div class="topbar-right">
            <a href="/search">검색</a><a href="/report" class="topbar-report">제보하기</a><a href="/admin/login">로그인</a>
          </div>
        </div>
      </div>
      <div class="mast-mag container">
        <a class="brand brand-mag" href="/">${logoHtml(settings)}</a>
        ${navLinks(categories, activeSlug, 'nav-list nav-list-mag')}
        <div class="mast-mag-right">${searchForm('search-form search-form-dark')}</div>
      </div>
      ${tickerHtml(tickerItems, { label: '실시간 속보', variant: 'thin' })}
    </header>`;
  }

  if (type === 'briefing') {
    return `<header class="site-header hdr-briefing">
      ${tickerHtml(tickerItems, { label: '실시간 속보', variant: 'top' })}
      <div class="topbar">
        <div class="container topbar-in">
          <div class="topbar-left"><span class="topbar-date">${esc(dateLabel)}</span>${edited ? `<span class="topbar-edit">${esc(edited)}</span>` : ''}</div>
          <div class="topbar-right"><a href="/search">검색</a><a href="/report" class="topbar-report">제보</a><a href="/admin/login">로그인</a></div>
        </div>
      </div>
      <div class="mast-brief container">
        <a class="brand brand-brief" href="/">${logoHtml(settings)}</a>
        ${searchForm('search-form')}
        ${headerBanner}
      </div>
      <div class="nav-brief">
        <div class="container">${navLinks(categories, activeSlug, 'nav-list nav-list-brief')}</div>
      </div>
    </header>`;
  }

  // classic (type A)
  return `<header class="site-header hdr-classic">
    <div class="topbar">
      <div class="container topbar-in">
        <div class="topbar-left"><span class="topbar-date">${esc(dateLabel)}</span>${edited ? `<span class="topbar-edit">${esc(edited)}</span>` : ''}</div>
        <div class="topbar-right"><a href="/search">검색</a><a href="/report" class="topbar-report">제보</a><a href="/admin/login">로그인</a></div>
      </div>
    </div>
    <div class="mast-classic container">
      <div class="mast-left">${headerBanner || `<span class="mast-tagline">${esc(settings.tagline || '')}</span>`}</div>
      <a class="brand brand-classic" href="/">${logoHtml(settings)}</a>
      <div class="mast-right">${searchForm('search-form')}</div>
    </div>
    <div class="nav-classic">
      <div class="container">${navLinks(categories, activeSlug)}</div>
    </div>
    ${tickerHtml(tickerItems, { label: '속보', variant: 'bar' })}
  </header>`;
}

/** Footer with internet-newspaper legal notices. */
export function renderSiteFooter({ settings, categories }) {
  const name = settings.site_name || '';
  const year = new Date(Date.now() + 9 * 3600 * 1000).getUTCFullYear();
  const items1 = [];
  if (name) items1.push(`<span class="fl-item"><b>제호</b> ${esc(name)}</span>`);
  if (settings.reg_number) items1.push(`<span class="fl-item"><b>등록번호</b> ${esc(settings.reg_number)}</span>`);
  if (settings.reg_date) items1.push(`<span class="fl-item"><b>등록일</b> ${esc(settings.reg_date)}</span>`);
  if (settings.business_number) items1.push(`<span class="fl-item"><b>사업자등록번호</b> ${esc(settings.business_number)}</span>`);
  const items2 = [];
  if (settings.publisher) items2.push(`<span class="fl-item"><b>발행인</b> ${esc(settings.publisher)}</span>`);
  if (settings.editor) items2.push(`<span class="fl-item"><b>편집인</b> ${esc(settings.editor)}</span>`);
  if (settings.youth_protector) items2.push(`<span class="fl-item"><b>청소년보호책임자</b> ${esc(settings.youth_protector)}</span>`);
  if (settings.ombudsman) items2.push(`<span class="fl-item"><b>고충처리인</b> ${esc(settings.ombudsman)}</span>`);
  const items3 = [];
  if (settings.address) items3.push(`<span class="fl-item"><b>주소</b> ${esc(settings.address)}</span>`);
  if (settings.phone) items3.push(`<span class="fl-item"><b>전화</b> <a href="tel:${esc(settings.phone.replace(/[^0-9+]/g, ''))}">${esc(settings.phone)}</a></span>`);
  if (settings.email) items3.push(`<span class="fl-item"><b>이메일</b> <a href="mailto:${esc(settings.email)}">${esc(settings.email)}</a></span>`);
  const catLinks = categories.map((c) => `<a href="/category/${encodeURIComponent(c.slug)}">${esc(c.name)}</a>`).join('');
  return `<footer class="site-footer">
    <div class="container footer-top">
      <div class="footer-brand">
        <a class="brand brand-footer" href="/">${logoHtml(settings, { light: true })}</a>
        ${settings.tagline ? `<p class="footer-tagline">${esc(settings.tagline)}</p>` : ''}
      </div>
      <nav class="footer-nav" aria-label="푸터 메뉴">
        ${catLinks}
        <a href="/report">제보</a>
        <a href="/rss.xml">RSS</a>
      </nav>
    </div>
    <div class="container footer-legal">
      ${items1.length ? `<p class="fl-row">${items1.join('')}</p>` : ''}
      ${items2.length ? `<p class="fl-row">${items2.join('')}</p>` : ''}
      ${items3.length ? `<p class="fl-row">${items3.join('')}</p>` : ''}
      <p class="fl-links"><a href="/about">매체소개</a><a href="/terms">이용약관</a><a href="/privacy">개인정보처리방침</a><a href="/youth">청소년보호정책</a><a href="/ombudsman">고충처리인</a><a href="/ethics">윤리강령</a><a href="/copyright">저작권보호정책</a><a href="/email-policy">이메일무단수집거부</a><a href="/report">기사제보</a></p>
      <p class="copyright">COPYRIGHT © ${year} ${esc(name)}. ALL RIGHTS RESERVED. 무단 전재 및 재배포 금지</p>
    </div>
  </footer>`;
}

/** Full reader document. */
export function renderDocument({ settings, categories, activeSlug = '', tickerItems = [], banners = {}, lastEdited = '', head, body, bodyClass = '', mainId = 'main' }) {
  const type = settings.site_type || 'classic';
  return `<!doctype html>
<html lang="ko" style="${paletteStyle(settings)}">
<head>
${head}
</head>
<body class="site type-${type} ${bodyClass}" data-type="${type}">
<a class="skip-link" href="#${mainId}">본문 바로가기</a>
${renderSiteHeader({ settings, categories, activeSlug, tickerItems, banners, lastEdited })}
${body}
${renderWingBanners(banners)}
${renderSiteFooter({ settings, categories })}
<div id="toast" class="toast" role="status" aria-live="polite" hidden></div>
<script src="/assets/app.js?v=4" defer></script>
</body>
</html>`;
}

/* ---------------------------------- components ---------------------------------- */

export function bannerSlot(position, banners, extraClass = '') {
  const list = (banners && banners[position]) || [];
  if (!list.length) return '';
  const items = list.map((b) => {
    const isVideo = b.media_type === 'video';
    const media = isVideo
      ? `<video src="${esc(b.image)}" autoplay muted loop playsinline preload="metadata"></video>`
      : `<img src="${esc(b.image)}" alt="${esc(b.title || '광고 배너')}" loading="lazy">`;
    const inner = b.link_url
      ? `<a class="ad-link" href="${esc(b.link_url)}" target="_blank" rel="noopener sponsored">${media}</a>`
      : media;
    return `<div class="ad-item${isVideo ? ' ad-video' : ''}"><span class="ad-tag">광고</span>${inner}</div>`;
  }).join('');
  // 섹션 사이 띠배너(strip)는 2개 이상이면 PC에서 2열 나란히 배치한다(.ad-strip.is-2col).
  const isTwoCol = position === 'strip' && list.length > 1;
  return `<div class="ad-slot ad-${esc(position)}${extraClass ? ' ' + extraClass : ''}${isTwoCol ? ' is-2col' : ''}" aria-label="광고">${items}</div>`;
}

/**
 * PC 넓은 화면(1580px+, 매거진 와이드 타입은 1800px+) 좌·우 고정 날개 배너(160×600).
 * 좁은 노트북·태블릿·모바일에서는 style.css 미디어 쿼리로 자동 숨김.
 */
export function renderWingBanners(banners) {
  const one = (position, side) => {
    const b = ((banners && banners[position]) || [])[0];
    if (!b || !b.image) return '';
    const isVideo = b.media_type === 'video';
    const media = isVideo
      ? `<video src="${esc(b.image)}" autoplay muted loop playsinline preload="metadata"></video>`
      : `<img src="${esc(b.image)}" alt="${esc(b.title || '광고 배너')}" loading="lazy">`;
    const inner = b.link_url
      ? `<a class="ad-link" href="${esc(b.link_url)}" target="_blank" rel="noopener sponsored">${media}</a>`
      : media;
    return `<aside class="wing-banner wing-${side}" aria-label="광고"><div class="ad-item${isVideo ? ' ad-video' : ''}"><span class="ad-tag">광고</span>${inner}</div></aside>`;
  };
  return `${one('wing_left', 'left')}${one('wing_right', 'right')}`;
}

export function categoryChip(article, { cls = '' } = {}) {
  if (!article.category_name || !article.category_slug) return '';
  return `<a class="chip ${cls}" href="/category/${encodeURIComponent(article.category_slug)}">${esc(article.category_name)}</a>`;
}

export function typeBadge(article) {
  if (article.article_type === 'photo') return '<span class="tb tb-photo">포토</span>';
  if (article.article_type === 'video') return `<span class="tb tb-video">${article.video_orientation === 'shorts' ? '쇼츠' : '영상'}</span>`;
  return '';
}

export function thumbHtml(article, { cls = '', eager = false, alt = '' } = {}) {
  const altText = alt || article.image_caption || article.title || '';
  if (article.image) {
    return `<img class="${cls}" src="${esc(article.image)}" alt="${esc(altText)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
  }
  const ch = esc(Array.from(String(article.category_name || 'N'))[0] || 'N');
  return `<span class="thumb-ph ${cls}" aria-hidden="true"><i>${ch}</i></span>`;
}

export function summaryOf(article, max = 90) {
  if (article.subtitle) return truncate(article.subtitle, max);
  return truncate(String(article.body || '').replace(/\s+/g, ' '), max);
}

export function byline(article) {
  return article.reporter ? `${esc(article.reporter)}` : '';
}

export function metaLine(article, { showReporter = true } = {}) {
  const bits = [];
  if (showReporter && article.reporter) bits.push(`<span>${esc(article.reporter)}</span>`);
  bits.push(`<time datetime="${esc(article.effective_at || '')}">${esc(fmtShort(article.effective_at))}</time>`);
  return `<div class="meta">${bits.join('<span class="dot">·</span>')}</div>`;
}

export function cardGrid(articles, { cols = 4, cls = '', showSummary = true, showChip = true } = {}) {
  if (!articles.length) return '';
  return `<div class="card-grid cols-${cols} ${cls}">${articles.map((a) => `
    <article class="card${a.article_type !== 'news' ? ' card-media' : ''}${!a.image ? ' card-noimg' : ''}">
      <a class="card-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}">${thumbHtml(a)}${typeBadge(a)}</a>
      <div class="card-body">
        ${showChip ? categoryChip(a) : ''}
        <h3 class="card-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
        ${showSummary ? `<p class="card-sum">${esc(summaryOf(a, 78))}</p>` : ''}
        ${metaLine(a, { showReporter: false })}
      </div>
    </article>`).join('')}</div>`;
}

export function rankList(articles, { limit = 10, cls = '' } = {}) {
  const list = articles.slice(0, limit);
  if (!list.length) return '';
  return `<ol class="rank-list ${cls}">${list.map((a, i) => `
    <li class="rank-item">
      <span class="rank-num${i < 3 ? ' top' : ''}">${i + 1}</span>
      <div class="rank-body"><a href="/article/${a.id}">${esc(a.title)}</a><span class="rank-meta">${esc(a.category_name || '')}${a.category_name ? ' · ' : ''}${esc(fmtShort(a.effective_at))}</span></div>
    </li>`).join('')}</ol>`;
}

export function pagination({ basePath, query = {}, page, totalPages }) {
  if (!totalPages || totalPages <= 1) return '';
  const href = (p) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== '' && v != null) sp.set(k, String(v));
    if (p > 1) sp.set('page', String(p));
    const qs = sp.toString();
    return `${basePath}${qs ? `?${qs}` : ''}`;
  };
  const nums = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(totalPages, page + 2);
  if (start > 1) nums.push(`<a class="pg-num" href="${esc(href(1))}">1</a>`, start > 2 ? '<span class="pg-gap">…</span>' : '');
  for (let i = start; i <= end; i++) nums.push(`<a class="pg-num${i === page ? ' is-active' : ''}" href="${esc(href(i))}" ${i === page ? 'aria-current="page"' : ''}>${i}</a>`);
  if (end < totalPages) nums.push(end < totalPages - 1 ? '<span class="pg-gap">…</span>' : '', `<a class="pg-num" href="${esc(href(totalPages))}">${totalPages}</a>`);
  return `<nav class="pagination" aria-label="페이지">${page > 1 ? `<a class="pg-prev" href="${esc(href(page - 1))}">이전</a>` : '<span class="pg-prev is-disabled">이전</span>'}${nums.join('')}${page < totalPages ? `<a class="pg-next" href="${esc(href(page + 1))}">다음</a>` : '<span class="pg-next is-disabled">다음</span>'}</nav>`;
}

export function shareButtons({ url, title, cls = '', includePrint = true }) {
  const eu = encodeURIComponent(url);
  const et = encodeURIComponent(title);
  return `<div class="share ${cls}">
    <a class="sh-btn sh-x" href="https://twitter.com/intent/tweet?text=${et}&url=${eu}" target="_blank" rel="noopener" aria-label="X 공유">${ICON.x}<span>X</span></a>
    <a class="sh-btn sh-fb" href="https://www.facebook.com/sharer/sharer.php?u=${eu}" target="_blank" rel="noopener" aria-label="페이스북 공유">${ICON.facebook}<span>페이스북</span></a>
    <a class="sh-btn sh-nv" href="https://share.naver.com/webhare?title=${et}&url=${eu}" target="_blank" rel="noopener" aria-label="네이버 공유">${ICON.naver}<span>네이버</span></a>
    <button class="sh-btn sh-copy" type="button" data-copy-url="${esc(url)}">${ICON.link}<span>링크 복사</span></button>
    ${includePrint ? `<button class="sh-btn sh-print" type="button" data-print>${ICON.print}<span>인쇄</span></button>` : ''}
  </div>`;
}

export function reportCtaBox(settings) {
  const email = settings.email || '';
  return `<section class="side-box report-cta">
    <span class="side-box-kicker">${ICON.pen}</span>
    <h3>제보를 기다립니다</h3>
    <p>지역의 소식, 제보할 내용이 있으면 언제든 알려주세요. 제보자 신원은 철저히 보호됩니다.</p>
    <a class="btn btn-brand btn-block" href="/report">기사 제보하기</a>
    ${email ? `<a class="cta-mail" href="mailto:${esc(email)}">${ICON.mail} ${esc(email)}</a>` : ''}
  </section>`;
}

export function opinionBox(articles, { title = '오피니언 · 칼럼', cls = '' } = {}) {
  if (!articles || !articles.length) return '';
  return `<section class="side-box opinion-box ${cls}">
    <header class="side-box-head"><h3>${esc(title)}</h3></header>
    <ul class="opinion-list">${articles.slice(0, 5).map((a) => `
      <li><a href="/article/${a.id}">
        <span class="op-author">${esc(a.reporter || '칼럼')}</span>
        <span class="op-title">${esc(a.title)}</span>
      </a></li>`).join('')}</ul>
  </section>`;
}

export function donationCard(settings) {
  if (settings.donation_enabled !== '1' || !settings.donation_account) return '';
  const bank = settings.donation_bank || '';
  const account = settings.donation_account || '';
  const holder = settings.donation_holder || settings.site_name || '';
  return `<section class="donate-card" aria-label="독자 후원">
    <div class="donate-icon">${ICON.heart}</div>
    <div class="donate-body">
      <h3>독자 여러분의 응원을 기다립니다</h3>
      <p>${esc(settings.donation_note || '좋은 지역 저널리즘을 이어가는 데 독자 여러분의 후원이 큰 힘이 됩니다.')}</p>
      <div class="donate-account">
        <span class="da-bank">${esc(bank)}</span>
        <strong class="da-num">${esc(account)}</strong>
        <span class="da-holder">예금주 ${esc(holder)}</span>
        <button type="button" class="btn btn-outline btn-sm" data-copy-text="${esc(account)}">계좌번호 복사</button>
      </div>
    </div>
  </section>`;
}

/** Insert a mid-article banner after the 2nd paragraph. */
export function spliceMidBanner(bodyHtml, midBannerHtml) {
  if (!midBannerHtml) return bodyHtml;
  const parts = bodyHtml.split('</p>');
  if (parts.length <= 2) return bodyHtml + midBannerHtml;
  const head = parts.slice(0, 2).join('</p>') + '</p>';
  const tail = parts.slice(2).join('</p>');
  return `${head}${midBannerHtml}${tail}`;
}

export { composeCaption };
