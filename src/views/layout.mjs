// Reader-side layout: document head (SEO/OG/Twitter/JSON-LD), header per site type,
// ticker, footer (legal notices) and shared UI components.

import {
  esc, truncate, fmtDateTime, fmtDateTimeDash, kstNowStamp, fmtLongDate, fmtDateWithDay, palette, normalizeHex, composeCaption, articleYoutubeId, youtubeThumbUrl, firstBodyImage, reporterLabel, bodyPlainText,
} from '../util.mjs';

import { publicRootCategories, CURSOR_PET_TYPES, cursorPetType } from '../db.mjs';

export const ICON = {
  search: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>',
  x: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M18.9 2H22l-6.8 7.8L23.3 22h-6.3l-4.9-6.5L6.5 22H3.4l7.3-8.3L1.2 2h6.4l4.4 5.9L18.9 2zm-1.1 18h1.7L7.1 3.9H5.3L17.8 20z"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M13.5 22v-8.2h2.8l.4-3.2h-3.2V8.5c0-.9.3-1.6 1.6-1.6h1.7V4c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.4H7.3v3.2h2.8V22h3.4z"/></svg>',
  // v14.17: 유튜브 공식 로고 글리프(재생 삼각형은 뚫린 모양) — 최신뉴스 오른쪽 ‘유튜브’ 단추 · 푸터 SNS 아이콘
  youtube: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.2 31.2 0 0 0 0 12a31.2 31.2 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.2 31.2 0 0 0 24 12a31.2 31.2 0 0 0-.5-5.8zM9.6 15.6V8.4L15.8 12l-6.2 3.6z"/></svg>',
  // v12: 네이버 버튼 — ‘N’ 글리프 대신 시사픽처럼 초록 원 안에 흰색 ‘blog’ 글자(네이버 블로그 공유)
  naver: '<span class="sh-nv-mark" aria-hidden="true">blog</span>',
  link: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.1 0l2.8-2.8a5 5 0 0 0-7.1-7.1L11.4 4.5" stroke="#2563EB"></path><path d="M14 11a5 5 0 0 0-7.1 0L4.1 13.8a5 5 0 0 0 7.1 7.1l1.4-1.4" stroke="#111827"></path></svg>',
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
  // SNS 공유용 브랜드 글리프(v5 — 컬러 원형 아이콘 버튼)
  kakao: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 3.4C6.9 3.4 2.8 6.6 2.8 10.6c0 2.6 1.6 4.8 4.1 6.3l-1 3.5c-.1.4.3.7.7.5l4.2-2.8c.4.1.8.1 1.2.1 5.1 0 9.2-3.2 9.2-7.2S17.1 3.4 12 3.4z"/></svg>',
  // v11: 시사픽처럼 BAND 테두리 로고 글자(짙은 회색 원 위 흰 테두리 pill) — B 한 글자로는 밴드인지 블로그인지 헷갈림
  band: '<span class="sh-band-mark" aria-hidden="true">BAND</span>',
  // v12: 스레드 공유 — 흰색 Threads 공식 심볼(검정 원 위)
  threads: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.783 3.631 2.698 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.75-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.734 7.847c.98-1.454 2.568-2.256 4.478-2.256h.044c3.194.02 5.097 1.975 5.287 5.388.108.046.216.094.321.142 1.49.7 2.58 1.761 3.154 3.07.797 1.82.871 4.79-1.548 7.158-1.85 1.81-4.094 2.628-7.277 2.65Zm1.003-11.69c-.242 0-.487.007-.739.021-1.836.103-2.98.946-2.916 2.143.067 1.256 1.452 1.839 2.784 1.767 1.224-.065 2.818-.543 3.086-3.71a10.5 10.5 0 0 0-2.215-.221z"/></svg>',
};

export function siteUrlOf(settings) {
  const raw = String(settings.site_url || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(raw)) return raw;
  const dom = String(settings.domain || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  return dom ? `https://${dom}` : '';
}

/** v14.14: 영상 카테고리 — 관리자 설정 `video_category_slug`(예: 굿뉴스TV → 'video')
 *  이 카테고리의 메뉴·링크는 /category/{slug} 대신 온조 영상 템플릿(/videos)으로 연결된다. */
export function videoCategorySlug(settings) {
  return String((settings && settings.video_category_slug) || '').trim();
}

export function isVideoCategory(settings, slug) {
  const vs = videoCategorySlug(settings);
  return !!vs && !!slug && String(slug) === vs;
}

/** 카테고리 링크 — 영상 카테고리(video_category_slug)도 같은 주소(/category/{slug})를 쓰고, 그 화면이 온조 영상 템플릿으로 렌더링된다. */
export function categoryHref(settings, slug) {
  return `/category/${encodeURIComponent(slug)}`;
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

/**
 * v13: Google AdSense 게시자 ID 정규화 — 'ca-pub-1234567890123456' 형식으로 돌려준다.
 * 숫자만 입력하면 'ca-pub-' 를 붙이고, 형식이 맞지 않으면 빈 문자열(스크립트 미삽입).
 */
export function normalizeAdsenseClientId(raw) {
  let s = String(raw ?? '').trim().replace(/\s+/g, '').toLowerCase();
  if (!s) return '';
  if (/^\d{6,20}$/.test(s)) s = `ca-pub-${s}`;
  else if (/^pub-\d{6,20}$/.test(s)) s = `ca-${s}`;
  if (!/^ca-pub-\d{6,20}$/.test(s)) return '';
  return s;
}

/**
 * v14.82: 검색 노출용 사이트 소개문 — 홈 <meta name="description">·og:description 에 쓴다.
 *  ① 관리자 설정 site_description(사이트 소개문) ② 태그라인 ③ 기본값 순.
 *  (이전에는 태그라인 한 줄뿐이라 구글이 첫 기사 문장을 홈 설명으로 끌어다 썼다.)
 */
export function siteDescription(settings) {
  const s = settings || {};
  const intro = String(s.site_description || '').replace(/\s+/g, ' ').trim();
  if (intro) return intro;
  const name = String(s.site_name || '').trim() || '뉴스';
  const tag = String(s.tagline || '').replace(/\s+/g, ' ').trim();
  return tag ? `${name} — ${tag}` : `${name} 최신 뉴스`;
}

/** Build <head> inner HTML for a reader page. */
export function renderHead({ settings, title, description, canonicalPath = '/', og = {}, jsonLd = [], noindex = false, nofollow = false, noCanonical = false }) {
  const siteName = settings.site_name || '뉴스';
  const siteUrl = siteUrlOf(settings);
  // v14.21: 홈 탭 제목은 파비콘 옆에 매체명만 깔끔하게(슬로건·부제 접미사 없음)
  const fullTitle = title ? `${title} : ${siteName}` : siteName;
  const desc = truncate(description || settings.tagline || `${siteName} 최신 뉴스`, 200);
  const canonical = siteUrl ? absUrl(settings, canonicalPath) : '';
  const ogImage = absUrl(settings, og.image || settings.og_image || settings.logo_url || '');
  const ogType = og.type || 'website';
  const parts = [];
  parts.push(`<meta charset="utf-8">`);
  parts.push(`<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`);
  parts.push(`<title>${esc(fullTitle)}</title>`);
  parts.push(`<meta name="description" content="${esc(desc)}">`);
  // v14.84: 관리자 미리보기 화면은 noindex,nofollow(+ canonical 없음) — 색인·링크 평가에서 제외한다. 기본값은 기존과 byte 단위로 같다.
  parts.push(`<meta name="robots" content="${noindex ? 'noindex' : 'index'},${nofollow ? 'nofollow' : 'follow'}">`);
  if (canonical && !noCanonical) parts.push(`<link rel="canonical" href="${esc(canonical)}">`);
  if (settings.site_verification_naver) parts.push(`<meta name="naver-site-verification" content="${esc(settings.site_verification_naver.trim())}">`);
  if (settings.site_verification_google) parts.push(`<meta name="google-site-verification" content="${esc(settings.site_verification_google.trim())}">`);
  // v13: Google AdSense — 게시자 ID(adsense_client_id)가 설정되면 <head>에 adsbygoogle 스크립트를 넣는다.
  const adsenseClient = normalizeAdsenseClientId(settings.adsense_client_id);
  if (adsenseClient) {
    parts.push(`<meta name="google-adsense-account" content="${esc(adsenseClient)}">`);
    parts.push(`<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(adsenseClient)}" crossorigin="anonymous"></script>`);
  }
  parts.push(`<meta name="theme-color" content="${esc(settings.brand_color || '#1E3A8A')}">`);
  parts.push(`<meta name="format-detection" content="telephone=no">`);
  // Open Graph
  parts.push(`<meta property="og:locale" content="ko_KR">`);
  parts.push(`<meta property="og:site_name" content="${esc(siteName)}">`);
  parts.push(`<meta property="og:type" content="${esc(ogType)}">`);
  parts.push(`<meta property="og:title" content="${esc(og.title || fullTitle)}">`);
  parts.push(`<meta property="og:description" content="${esc(desc)}">`);
  if (canonical && !noCanonical) parts.push(`<meta property="og:url" content="${esc(canonical)}">`);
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
  // v14.21: 사이트별 커스텀 파비콘(설정 favicon_url, /assets/*.svg 또는 http 주소) — 없으면 생성형 /favicon.svg
  const favHref = (() => { const v = String((settings && settings.favicon_url) || '').trim(); return /^https?:\/\/[^\s]+$/i.test(v) || /^\/assets\/[A-Za-z0-9_\-./]+\.(?:svg|png|ico|webp)$/i.test(v) ? v : '/favicon.svg'; })();
  parts.push(`<link rel="icon" type="image/svg+xml" href="${esc(favHref)}${favHref === '/favicon.svg' ? '' : '?v=3'}">`);
  // v14.40: PWA(웹앱) — 홈 화면에 추가하면 앱처럼 열린다(매니페스트 · 앱 아이콘 · 설치 UI 스타일)
  parts.push(`<link rel="manifest" href="/manifest.webmanifest">`);
  parts.push(`<meta name="mobile-web-app-capable" content="yes">`);
  parts.push(`<meta name="apple-mobile-web-app-capable" content="yes">`);
  parts.push(`<meta name="apple-mobile-web-app-title" content="${esc(siteName)}">`);
  parts.push(`<meta name="apple-mobile-web-app-status-bar-style" content="default">`);
  parts.push(`<link rel="apple-touch-icon" href="/pwa-icon/apple-touch-icon.png?v=2">`);
  parts.push(`<link rel="stylesheet" href="/assets/pwa.css?v=1">`);
  parts.push(`<link rel="preconnect" href="https://fonts.googleapis.com">`);
  parts.push(`<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`);
  // v15.19: 미디어 CDN(media.onjo.kr) 연결을 미리 열어 히어로·썸네일 첫 요청 지연을 줄인다.
  parts.push(`<link rel="preconnect" href="https://media.onjo.kr" crossorigin>`);
  // v15.19: Google Fonts 스타일시트를 렌더 차단에서 뺀다 — media=print 로 받고 로드 후 all 로 전환(같은 폰트·굵기·display=swap 100% 유지).
  //   JS 꺼진 환경은 <noscript> 로 기존과 동일한 렌더 차단 스타일시트를 적용한다.
  const fontsHref = 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;800&family=Noto+Serif+KR:wght@700;900&display=swap';
  parts.push(`<link rel="stylesheet" href="${fontsHref}" media="print" onload="this.media='all'">`);
  parts.push(`<noscript><link rel="stylesheet" href="${fontsHref}"></noscript>`);
  parts.push(`<link rel="stylesheet" href="/assets/style.css?v=91">`);
  for (const ld of jsonLd) if (ld) parts.push(jsonLdScript(ld));
  return parts.join('\n');
}

// v14.21: 메뉴 줄 아래 입체 포인트 테두리 색 온조 공통 규격 —
//   메뉴 배경이 빨강·주황·따뜻한 계열이면 온조 네이비(#10214B), 파랑·네이비·청록·기타 계열이면 온조 오렌지(#F97316).
export function navAccentFor(brandColor) {
  const hex = normalizeHex(brandColor, '#1E3A8A').replace('#', '');
  const r = parseInt(hex.slice(0, 2), 16) / 255; const g = parseInt(hex.slice(2, 4), 16) / 255; const b = parseInt(hex.slice(4, 6), 16) / 255;
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  const warm = mx === mn ? false : (h <= 55 || h >= 330);
  return warm ? '#10214B' : '#F97316';
}

export function paletteStyle(settings) {
  const p = palette(settings.brand_color);
  // v14.15: 강조 색(accent_color) — 메뉴 줄 아래 가는 포인트 라인 등에 쓴다. 비어 있으면 온조 오렌지 기본값.
  const accent = normalizeHex(settings.accent_color, '#F97316');
  const navAccent = navAccentFor(settings.brand_color);
  return `--brand:${p.brand};--brand-dark:${p.dark};--brand-deep:${p.deep};--brand-night:${p.night};--brand-tint:${p.tint};--brand-soft:${p.soft};--brand-mid:${p.mid};--on-brand:${p.onBrand};--brand-contrast:${p.onBrand};--brand-accent:${p.accent};--accent:${accent};--nav-accent:${navAccent};`;
}

// v7: 제호 바로 앞에 붙는 기본 심벌 — 공식 온조 펜촉 로고(딥네이비 둥근 배지 + 오렌지 펜촉, 순수 벡터)
export const ONJO_PEN_MARK = '/assets/onjo-logo.svg';

export function logoHtml(settings, { light = false } = {}) {
  const name = settings.site_name || '뉴스';
  // v14.15: 다크 푸터(light)용 화이트 로고 설정 logo_light_url — 있으면 푸터에서 화이트 로고를 쓴다(없으면 logo_url 그대로).
  if (light && String(settings.logo_light_url || '').trim()) {
    return `<img class="logo-img logo-img-light" src="${esc(settings.logo_light_url)}" alt="${esc(name)}" />`;
  }
  if (settings.logo_url) {
    return `<img class="logo-img" src="${esc(settings.logo_url)}" alt="${esc(name)}" />`;
  }
  // v7: 언론사 로고(logo_url)가 없으면 제호 텍스트만 두지 않고, 글자 바로 앞에 펜촉 심벌을 나란히 표시한다.
  //     심벌(logo_mark_url)을 따로 지정한 언론사는 그 심벌을, 지정이 없으면 공식 온조 펜촉 로고를 기본으로 쓴다.
  const mark = String(settings.logo_mark_url || '').trim() || ONJO_PEN_MARK;
  return `<span class="logo-symbol${light ? ' is-light' : ''}"><img src="${esc(mark)}" alt="" aria-hidden="true"></span><span class="logo-text">${esc(name)}</span>`;
}

function searchForm(className = 'search-form', q = '') {
  return `<form class="${className}" action="/search" method="get" role="search">
    <input type="search" name="q" value="${esc(q)}" placeholder="검색어를 입력하세요" aria-label="기사 검색" autocomplete="off">
    <button type="submit" aria-label="검색">${ICON.search}</button>
  </form>`;
}

/* ---------------------------------- language switcher (Google Translate, 무료) ---------------------------------- */

// 국기 버튼 6종 — 인라인 SVG(외부 이미지 요청 없음, 모든 OS에서 동일하게 보임).
const LANG_FLAGS = {
  ko: '<svg viewBox="0 0 24 16" width="20" height="14"><rect width="24" height="16" rx="2" fill="#fff"/><circle cx="12" cy="8" r="3.6" fill="#cd2e3a"/><path d="M12 4.4a3.6 3.6 0 0 0 0 7.2 1.8 1.8 0 0 0 0-3.6 1.8 1.8 0 0 1 0-3.6z" fill="#0047a0"/><g stroke="#111" stroke-width="0.9" stroke-linecap="round"><path d="M4.2 3.6l2 1.2M3.4 5l2 1.2M16.4 9.2l2 1.2M15.6 10.6l2 1.2M4.2 12.4l2-1.2M3.4 11l2-1.2M16.4 6.8l2-1.2M15.6 5.4l2-1.2"/></g></svg>',
  en: '<svg viewBox="0 0 24 16" width="20" height="14"><rect width="24" height="16" rx="2" fill="#fff"/><g fill="#b22234"><rect y="0" width="24" height="1.23"/><rect y="2.46" width="24" height="1.23"/><rect y="4.92" width="24" height="1.23"/><rect y="7.38" width="24" height="1.23"/><rect y="9.85" width="24" height="1.23"/><rect y="12.31" width="24" height="1.23"/><rect y="14.77" width="24" height="1.23"/></g><rect width="10" height="8.62" fill="#3c3b6e"/><g fill="#fff"><circle cx="2" cy="2" r="0.55"/><circle cx="5" cy="2" r="0.55"/><circle cx="8" cy="2" r="0.55"/><circle cx="3.5" cy="4.3" r="0.55"/><circle cx="6.5" cy="4.3" r="0.55"/><circle cx="2" cy="6.6" r="0.55"/><circle cx="5" cy="6.6" r="0.55"/><circle cx="8" cy="6.6" r="0.55"/></g></svg>',
  ja: '<svg viewBox="0 0 24 16" width="20" height="14"><rect width="24" height="16" rx="2" fill="#fff"/><circle cx="12" cy="8" r="4.1" fill="#bc002d"/></svg>',
  'zh-CN': '<svg viewBox="0 0 24 16" width="20" height="14"><rect width="24" height="16" rx="2" fill="#de2910"/><path d="M4.8 2.4l0.95 2.35 2.5 0.12-1.95 1.55 0.68 2.42-2.18-1.32-2.18 1.32 0.68-2.42-1.95-1.55 2.5-0.12z" fill="#ffde00"/><g fill="#ffde00"><circle cx="9.4" cy="2.4" r="0.55"/><circle cx="10.8" cy="4.4" r="0.55"/><circle cx="10.8" cy="6.8" r="0.55"/><circle cx="9.4" cy="8.8" r="0.55"/></g></svg>',
  vi: '<svg viewBox="0 0 24 16" width="20" height="14"><rect width="24" height="16" rx="2" fill="#da251d"/><polygon points="12,3.8 12.56,6.29 14.47,4.6 13.46,6.94 15.99,6.7 13.8,8 15.99,9.3 13.46,9.06 14.47,11.4 12.56,9.71 12,12.2 11.44,9.71 9.53,11.4 10.54,9.06 8.01,9.3 10.2,8 8.01,6.7 10.54,6.94 9.53,4.6 11.44,6.29" fill="#ffde00"/></svg>',
  es: '<svg viewBox="0 0 24 16" width="20" height="14"><rect width="24" height="16" rx="2" fill="#fff"/><rect width="24" height="16" rx="2" fill="#aa151b"/><rect y="4" width="24" height="8" fill="#f1bf00"/><rect x="4.5" y="6.2" width="2.6" height="3.6" rx="0.6" fill="#aa151b"/><rect x="5.2" y="5.4" width="1.2" height="1" fill="#f1bf00"/></svg>',
  th: '<svg viewBox="0 0 24 16" width="20" height="14"><rect width="24" height="16" rx="2" fill="#f4f5f8"/><rect y="0" width="24" height="2.67" fill="#a51931"/><rect y="5.34" width="24" height="5.33" fill="#2d2a4a"/><rect y="13.34" width="24" height="2.66" fill="#a51931"/></svg>',
  ru: '<svg viewBox="0 0 24 16" width="20" height="14"><rect width="24" height="16" rx="2" fill="#fff"/><rect y="5.33" width="24" height="5.34" fill="#0039a6"/><rect y="10.67" width="24" height="5.33" fill="#d52b1e"/></svg>',
};

export const LANGS = [
  { code: 'ko', short: 'KO', label: '한국어' },
  { code: 'en', short: 'EN', label: 'English' },
  { code: 'zh-CN', short: 'ZH', label: '中文' },
  { code: 'vi', short: 'VI', label: 'Tiếng Việt' },
  { code: 'th', short: 'TH', label: 'ไทย' },
  { code: 'ja', short: 'JA', label: '日本語' },
  { code: 'ru', short: 'RU', label: 'Русский' },
];

/** 상단 유틸 바 국기 버튼 6종 — 관리자 설정 `enable_translate`가 ON(기본 1)일 때만 표시. */
export function langSwitchHtml(settings) {
  if (String(settings && settings.enable_translate != null ? settings.enable_translate : '1') === '0') return '';
  const btns = LANGS.map((l) => `<button type="button" class="lang-btn" data-lang-btn data-lang="${esc(l.code)}" lang="${esc(l.code)}" title="${esc(l.label)}로 보기" aria-label="${esc(l.label)}로 보기" aria-pressed="false"><span class="lang-flag" aria-hidden="true">${LANG_FLAGS[l.code] || ''}</span><span class="lang-code">${esc(l.short)}</span></button>`).join('');
  return `<div class="lang-switch" data-lang-switch role="group" aria-label="언어 선택(다국어 번역)">${btns}</div>`;
}

/* ---------------------------------- official SNS (footer) ---------------------------------- */

// v14.19: 최신뉴스 티커 오른쪽 끝 공식 SNS — 푸터와 같은 동그란 아이콘 3종(X · Facebook · YouTube · 24px).
//         관리자 설정 sns_x_url · sns_facebook_url · sns_youtube_url 중 등록된 채널만 표시한다(새 창).
export function tickerSnsHtml(settings) {
  const items = [
    { key: 'x', label: 'X (트위터)', icon: ICON.x, url: snsUrlOf(settings && settings.sns_x_url) },
    { key: 'facebook', label: '페이스북', icon: ICON.facebook, url: snsUrlOf(settings && settings.sns_facebook_url) },
    { key: 'youtube', label: '유튜브', icon: ICON.youtube, url: snsUrlOf(settings && settings.sns_youtube_url) },
  ].filter((it) => it.url);
  if (!items.length) return '';
  return `<div class="ticker-sns" aria-label="공식 SNS">${items.map((it) => `<a class="ticker-sns-link ticker-sns-${it.key}" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(it.label)} 공식 채널 (새 창)" title="${esc(it.label)}">${it.icon}</a>`).join('')}</div>`;
}

/** v14.17: 관리자 설정 sns_youtube_url · sns_facebook_url · sns_x_url — http(s) 주소가 등록된 채널만 표시한다. */
function snsUrlOf(v) {
  const s = String(v || '').trim();
  return /^https?:\/\/[^\s]+$/i.test(s) ? s : '';
}

/** v14.17: 푸터 공식 SNS 원형 아이콘 3종(X · Facebook · YouTube) — 주소가 비어 있는 채널은 그리지 않는다(새 창). */
export function footerSnsHtml(settings) {
  const items = [
    { key: 'x', label: 'X (트위터)', icon: ICON.x, url: snsUrlOf(settings && settings.sns_x_url) },
    { key: 'facebook', label: '페이스북', icon: ICON.facebook, url: snsUrlOf(settings && settings.sns_facebook_url) },
    { key: 'youtube', label: '유튜브', icon: ICON.youtube, url: snsUrlOf(settings && settings.sns_youtube_url) },
  ].filter((it) => it.url);
  if (!items.length) return '';
  return `<div class="footer-sns" aria-label="공식 SNS">
        ${items.map((it) => `<a class="footer-sns-link footer-sns-${it.key}" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(it.label)} 공식 채널 (새 창)" title="${esc(it.label)}">${it.icon}</a>`).join('')}
      </div>`;
}

/* ---------------------------------- ticker (marquee) ---------------------------------- */

// v14.16: 상단 ‘최종편집: YYYY-MM-DD HH:mm’ — 서버가 현재 KST 시각을 초기 렌더하고,
//         app.js가 1초마다 Asia/Seoul 기준으로 다시 써서 시계처럼 흐르게 한다([data-kst-now]).
// v14.20: 번역 시 시계 깜빡임 수정 — '최종편집:' 라벨(번역 대상)과 시각 숫자(notranslate)를 분리한다.
//         시각 숫자는 번역기가 건드리지 않고, app.js는 분(HH:MM)이 바뀔 때만 숫자를 갱신한다.
export function editedHtml(className = 'topbar-edit') {
  return `<span class="${esc(className)}"><span class="kst-label">최종편집: </span><span class="kst-time notranslate" translate="no" data-kst-now>${esc(kstNowStamp())}</span></span>`;
}

// 최신 뉴스 라벨 오른쪽에서 기사 제목들이 왼쪽으로 끊김 없이 흘러간다.
// 같은 목록을 두 번(원본 + 복제) 이어 붙이고 translateX(-50%)까지 선형 반복해 이음새 없는 마퀴를 만든다.
export function tickerHtml(items, { label = '최신 뉴스', variant = 'bar', limit = 8 } = {}) {
  const list = (items || []).slice(0, limit);
  if (!list.length) return '';
  const item = (a, clone) => `<a class="ticker-item${clone ? ' is-clone' : ''}" href="/article/${a.id}" data-ticker-item${clone ? ' aria-hidden="true" tabindex="-1"' : ''}><span class="ticker-title">${esc(truncate(a.title, 70))}</span></a>`;
  const once = list.map((a) => item(a, false)).join('');
  const clone = list.map((a) => item(a, true)).join('');
  const totalLen = list.reduce((n, a) => n + String(a.title || '').length + 12, 0);
  const duration = Math.max(28, Math.min(80, Math.round(totalLen / 4)));
  return `<div class="ticker ticker-${variant}" aria-label="${esc(label)}">
    <div class="container ticker-in">
      <span class="ticker-label"><span class="live-dot" aria-hidden="true"></span>${esc(label)}</span>
      <div class="ticker-viewport">
        <div class="ticker-track" data-ticker-marquee style="--ticker-duration:${duration}s">${once}${clone}</div>
      </div>
    </div>
  </div>`;
}

/* ---------------------------------- category nav + 2차 submenu ---------------------------------- */

/** 1차 카테고리 메뉴 + 2차 하위 메뉴 패널(가로 한 줄 펼침 / 세로 드롭다운). */
function navBlock(categories, activeSlug, extraClass, settings) {
  const allCats = categories || [];
  const style = settings && settings.submenu_style === 'dropdown' ? 'dropdown' : 'horizontal';
  const roots = publicRootCategories(allCats);
  const kidsOf = (id) => allCats.filter((c) => c.parent_id != null && Number(c.parent_id) === Number(id));
  const activeCat = activeSlug && activeSlug !== 'articles' ? allCats.find((c) => c.slug === activeSlug) || null : null;
  let activeRootSlug = '';
  if (activeCat) {
    activeRootSlug = activeCat.parent_id == null
      ? activeCat.slug
      : ((allCats.find((c) => Number(c.id) === Number(activeCat.parent_id)) || {}).slug || '');
  }
  // /articles 첫 메뉴 표기 — 설정 nav_all_label(비어 있으면 '전체'). 굿뉴스365는 '전체기사'.
  const allLabel = String((settings && settings.nav_all_label) || '').trim() || '전체';
  const items = [`<a class="nav-item${activeSlug === 'articles' ? ' is-active' : ''}" href="/articles">${esc(allLabel)}</a>`];
  const panels = [];
  // 상단 메뉴에서만 숨길 카테고리 slug (설정 nav_hidden_slugs, 쉼표 구분) — 카테고리·홈 섹션·푸터에는 그대로 노출된다.
  const hiddenNav = new Set(String((settings && settings.nav_hidden_slugs) || '').split(/[\s,]+/).filter(Boolean));
  for (const c of roots) {
    if (hiddenNav.has(c.slug)) continue;
    const kids = kidsOf(c.id);
    const active = activeRootSlug === c.slug;
    if (!kids.length) {
      items.push(`<a class="nav-item${active ? ' is-active' : ''}" href="${categoryHref(settings, c.slug)}">${esc(c.name)}</a>`);
      continue;
    }
    items.push(`<div class="nav-li has-sub${active ? ' is-active' : ''}" data-submenu-item="${esc(c.slug)}"><a class="nav-item has-sub-link${active ? ' is-active' : ''}" href="${categoryHref(settings, c.slug)}" data-submenu-trigger="${esc(c.slug)}" aria-haspopup="true" aria-expanded="false" aria-controls="submenu-${esc(c.slug)}">${esc(c.name)}<span class="nav-sub-ind" aria-hidden="true">▾</span></a></div>`);
    const links = kids.map((k) => `<a class="submenu-link${activeSlug === k.slug ? ' is-active' : ''}" href="${categoryHref(settings, k.slug)}" data-submenu-link>${esc(k.name)}</a>`).join('');
    panels.push(`<div class="submenu submenu-${style}" id="submenu-${esc(c.slug)}" data-submenu-panel="${esc(c.slug)}" data-submenu-parent="${esc(c.slug)}" hidden><div class="submenu-in">${links}</div></div>`);
  }
  return `<div class="nav-wrap" data-submenu-style="${style}">
      <nav class="${extraClass}" aria-label="카테고리">${items.join('')}</nav>
      ${panels.join('\n      ')}
    </div>`;
}

/**
 * Site header for all three layout types.
 */
// v14.34: 독자 화면 상단 바 인증 단추 — 관리자 로그인 세션이 살아 있으면 ‘관리자’·(기사 상세에선 ‘기사수정’)·‘로그아웃’을,
//         아니면 기존처럼 ‘로그인’만 보여 준다. 로그아웃은 관리자 화면과 같은 서버 세션(ns_sid)을 파기한다.
export function authNavHtml(viewer, articleId = 0, variant = 'topbar') {
  const feed = variant === 'feed';
  const cls = feed ? 'feed-util-link ' : '';
  if (!viewer) return feed ? '<a class="feed-util-link feed-login" href="/admin/login">로그인</a>' : '<a href="/admin/login">로그인</a>';
  // v14.55: 일반독자(reader)는 관리자·기사수정 단추 없이 이름과 로그아웃만 표시한다.
  const role = String(viewer.role || '').trim().toLowerCase();
  if (role === 'reader') {
    const nm = String(viewer.displayName || viewer.username || '회원');
    const safe = esc(nm);
    return feed
      ? `<span class="feed-util-link rd-reader-name">${safe}님</span><form method="post" action="/logout" class="rd-logout-form"><input type="hidden" name="_csrf" value="${esc(viewer.token || '')}"><input type="hidden" name="back" value="/"><button type="submit" class="${cls}rd-logout-btn">로그아웃</button></form>`
      : `<span class="rd-reader-name">${safe}님</span><form method="post" action="/logout" class="rd-logout-form"><input type="hidden" name="_csrf" value="${esc(viewer.token || '')}"><input type="hidden" name="back" value="/"><button type="submit" class="${cls}rd-logout-btn">로그아웃</button></form>`;
  }
  const edit = Number(articleId) > 0 ? `<a class="${cls}rd-edit-btn" href="/admin/articles/${Number(articleId)}/edit" title="보고 있는 기사 수정">기사수정</a>` : '';
  return `<a class="${cls}rd-admin-btn" href="/admin" title="관리자 페이지로 이동">관리자</a>${edit}<form method="post" action="/admin/logout" class="rd-logout-form"><input type="hidden" name="_csrf" value="${esc(viewer.token || '')}"><input type="hidden" name="back" value="/"><button type="submit" class="${cls}rd-logout-btn">로그아웃</button></form>`;
}

export function renderSiteHeader({ settings, categories, activeSlug = '', tickerItems = [], banners = {}, lastEdited = '', todayLabel = '', viewer = null, articleId = 0 }) {
  const type = settings.site_type || 'classic';
  const dateLabel = todayLabel || fmtDateWithDay();
  const headerBanner = bannerSlot('header', banners, 'ad-header');

  if (type === 'magazine') {
    // v5: 타입 B 헤더·메뉴 줄을 밝고 산뜻한 화이트/라이트 톤으로 — 깜깜한 남색을 없앤다.
    return `<header class="site-header hdr-magazine">
      <div class="topbar">
        <div class="container topbar-in">
          <div class="topbar-left"><span class="topbar-date">${esc(dateLabel)}</span>${editedHtml()}</div>
          <div class="topbar-right">
            ${langSwitchHtml(settings)}<a href="/report" class="topbar-report">제보하기</a><a href="/location#contact" class="topbar-ad">광고문의</a>${authNavHtml(viewer, articleId, 'topbar')}
          </div>
        </div>
      </div>
      <div class="mast-mag container">
        <a class="brand brand-mag" href="/">${logoHtml(settings)}</a>
        <div class="mast-mag-right">${searchForm('search-form')}</div>
      </div>
      <div class="nav-mag">
        <div class="container">${navBlock(categories, activeSlug, 'nav-list nav-list-mag', settings)}</div>
      </div>
      ${tickerHtml(tickerItems, { label: '최신 뉴스', variant: 'thin' })}
    </header>`;
  }

  if (type === 'briefing') {
    return `<header class="site-header hdr-briefing">
      ${tickerHtml(tickerItems, { label: '최신 뉴스', variant: 'top' })}
      <div class="topbar">
        <div class="container topbar-in">
          <div class="topbar-left"><span class="topbar-date">${esc(dateLabel)}</span>${editedHtml()}</div>
          <div class="topbar-right">${langSwitchHtml(settings)}<a href="/report" class="topbar-report">제보</a><a href="/location#contact" class="topbar-ad">광고문의</a>${authNavHtml(viewer, articleId, 'topbar')}</div>
        </div>
      </div>
      <div class="mast-brief container">
        <a class="brand brand-brief" href="/">${logoHtml(settings)}</a>
        ${searchForm('search-form')}
        ${headerBanner}
      </div>
      <div class="nav-brief">
        <div class="container">${navBlock(categories, activeSlug, 'nav-list nav-list-brief', settings)}</div>
      </div>
    </header>`;
  }

  if (type === 'feed') {
    // v14.1 타입 D(해외 매거진형): 유틸바·티커 없이 슬림 헤더.
    // v14.15: 흰 로고·유틸 바(.feed-top)와 브랜드 색 메뉴 줄 띠(.nav-feed) 두 줄로 나눔 —
    //        로고 바는 흰색 유지, 메뉴 줄만 언론사 대표색(primary_color) 배경 + 흰 글씨, 활성 메뉴는 알약 배경 없이 밑줄·굵기 강조.
    // v14.15: header_logo_center='1' — 명함식 브랜드 배치: 1단 흰 바 정중앙에 큰 로고, 로고 바로 위에 작은 슬로건(꺾쇠 위), 유틸은 좌·우 균형.
    // v14.16: 왼쪽에 ‘최종편집: YYYY-MM-DD HH:mm’(KST 실시간). logo_has_tagline='1'이면 슬로건이 로고 안에 들어가 있어 따로 그리지 않는다.
    // v14.21: 고객사가 고르는 헤더 로고 위치 — 설정 header_logo_pos(center|left|right), 비어 있으면 기존 header_logo_center 체크 따름.
    const logoPos = ['center', 'left', 'right'].includes(String(settings.header_logo_pos || ''))
      ? String(settings.header_logo_pos)
      : (String(settings.header_logo_center || '') === '1' ? 'center' : 'left');
    const centerLogo = logoPos === 'center';
    const showTaglineTop = !!settings.tagline && String(settings.logo_has_tagline || '') !== '1';
    // v14.17: 우측 상단 유틸 한 줄 — 검색 · 제보 · 광고문의 · 로그인
    const utilHtml = `<div class="feed-util">
            ${langSwitchHtml(settings)}
            <a class="feed-util-link feed-search" href="/search" aria-label="기사 검색" title="기사 검색">${ICON.search}</a>
            <a class="feed-util-link feed-report" href="/report">제보</a>
            <a class="feed-util-link feed-ad" href="/location#contact">광고문의</a>
            ${authNavHtml(viewer, articleId, 'feed')}
          </div>`;
    // v14.17: PC 왼쪽은 위쪽에 국기 7개, 아래쪽에 ‘최종편집: YYYY-MM-DD HH:mm’(둘 사이 10px 간격). 모바일은 grid-area로 배치.
    // v14.21: 중앙 로고형(D) — B타입(시사픽)처럼 맨 위에 연한 회색 유틸리티 바(국기·최종편집 | 검색·제보·광고문의·로그인)를
    //         따로 두고, 그 아래 중앙 로고 영역은 상하 여백을 넉넉·균형 있게 잡는다(규격화된 공통 헤더 모듈).
    const utilBar = `<div class="feed-utilbar">
        <div class="container feed-utilbar-in">
          <div class="feed-utilbar-left">${langSwitchHtml(settings)}${editedHtml('feed-edited')}</div>
          ${utilHtml.replace(langSwitchHtml(settings), '')}
        </div>
      </div>`;
    const barInner = centerLogo
      ? `<div class="feed-brand-center">
            ${showTaglineTop ? `<span class="feed-tagline-top">${esc(settings.tagline)}</span>` : ''}
            <a class="brand brand-feed" href="/">${logoHtml(settings)}</a>
          </div>`
      : logoPos === 'right'
        ? `<span class="feed-bar-spacer" aria-hidden="true"></span>
          <a class="brand brand-feed" href="/">${logoHtml(settings)}</a>
          <div class="feed-bar-right">${editedHtml('feed-edited')}${utilHtml}</div>`
        : `<a class="brand brand-feed" href="/">${logoHtml(settings)}</a>
          ${settings.tagline ? `<span class="feed-tagline">${esc(settings.tagline)}</span>` : ''}
          <div class="feed-bar-right">${editedHtml('feed-edited')}${utilHtml}</div>`;
    return `<header class="site-header hdr-feed">
      ${centerLogo ? utilBar : ''}
      <div class="feed-top${centerLogo ? ' feed-top-center' : ''}">
        <div class="container feed-bar${centerLogo ? ' feed-bar-center' : ''}${logoPos === 'right' ? ' feed-bar-logo-right' : ''}" data-logo-pos="${esc(logoPos)}">
          ${barInner}
        </div>
      </div>
      <div class="nav-feed">
        <div class="container">${navBlock(categories, activeSlug, 'nav-list nav-list-feed', settings)}</div>
      </div>
    </header>`;
  }

  // classic (type A)
  return `<header class="site-header hdr-classic">
    <div class="topbar">
      <div class="container topbar-in">
        <div class="topbar-left"><span class="topbar-date">${esc(dateLabel)}</span>${editedHtml()}</div>
        <div class="topbar-right">${langSwitchHtml(settings)}<a href="/report" class="topbar-report">제보</a>${authNavHtml(viewer, articleId, 'topbar')}</div>
      </div>
    </div>
    <div class="mast-classic container">
      <div class="mast-left">${headerBanner || `<span class="mast-tagline">${esc(settings.tagline || '')}</span>`}</div>
      <a class="brand brand-classic" href="/">${logoHtml(settings)}</a>
      <div class="mast-right">${searchForm('search-form')}</div>
    </div>
    <div class="nav-classic">
      <div class="container">${navBlock(categories, activeSlug, 'nav-list', settings)}</div>
    </div>
    ${tickerHtml(tickerItems, { label: '최신 뉴스', variant: 'bar' })}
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
  // v14.20: 푸터 정리 — 상단(로고 옆·SNS 단추 왼쪽)에 매체 안내 링크 줄(매체소개·찾아오시는 길·이용약관 …),
  //         하단에는 법적 표기 · 열린보도원칙 · 저작권 줄만 남긴다(카테고리 메뉴·하단 중복 링크 줄 제거).
  const policyLinks = `<nav class="fl-links footer-links" aria-label="매체 안내"><a href="/about">매체소개</a><a href="/location">찾아오시는 길</a><a href="/terms">이용약관</a><a href="/privacy">개인정보처리방침</a><a href="/youth">청소년보호정책</a><a href="/ombudsman">고충처리인</a><a href="/ethics">윤리강령</a><a href="/copyright">저작권보호정책</a><a href="/email-policy">이메일무단수집거부</a><a href="/report">기사제보</a></nav>`;
  return `<footer class="site-footer" data-nosnippet>
    <div class="container footer-top">
      <div class="footer-brand">
        <a class="brand brand-footer" href="/">${logoHtml(settings, { light: true })}</a>
        ${settings.tagline ? `<p class="footer-tagline">${esc(settings.tagline)}</p>` : ''}
      </div>
      ${policyLinks}
      ${footerSnsHtml(settings)}
    </div>
    <div class="container footer-legal">
      ${items1.length ? `<p class="fl-row">${items1.join('')}</p>` : ''}
      ${items2.length ? `<p class="fl-row">${items2.join('')}</p>` : ''}
      ${items3.length ? `<p class="fl-row">${items3.join('')}</p>` : ''}
      ${settings.open_reporting ? `<p class="fl-open">${esc(settings.open_reporting)}</p>` : ''}
      <div class="footer-bottom-row">
        <div class="footer-bottom-left">
        <p class="copyright">COPYRIGHT © ${esc(settings.copyright_year || year)} ${esc(name)}. ALL RIGHTS RESERVED. 무단 전재 및 재배포 금지</p>
      ${String(settings.footer_inc_badge || '') === '1' ? `<div class="footer-inc-row"><a class="footer-inc-badge" href="https://inc.or.kr/main/" target="_blank" rel="noopener noreferrer" title="인터넷신문윤리위원회 자율심의 준수서약사 (새 창)"><img src="/assets/inc-badge.gif" alt="인터넷신문윤리위원회 자율심의 준수서약사" height="32" loading="lazy"></a></div>` : ''}
        </div>
        <div class="footer-end">
          <button type="button" class="footer-pwa-install" data-pwa-install title="홈 화면에 앱으로 설치">📱 앱 설치</button>
          <button type="button" class="to-top" aria-label="맨 위로" title="맨 위로"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 14.5 12 8l6.5 6.5"/></svg></button>
          <a class="powered-by" href="https://onjo.kr" target="_blank" rel="noopener noreferrer" title="온조 | AI 통합 솔루션" aria-label="POWERED BY ONJO · 온조 | AI 통합 솔루션"><span class="pb-label">POWERED BY</span><img class="pb-logo-full" src="/assets/onjo-calli-basic-white.svg" alt="온조(Onjo)" width="52" height="21"></a>
        </div>
      </div>
    </div>
  </footer>`;
}

/** Full reader document. */
export function renderDocument({ settings, categories, activeSlug = '', tickerItems = [], banners = {}, lastEdited = '', head, body, bodyClass = '', mainId = 'main', viewer = null, articleId = 0 }) {
  const type = settings.site_type || 'classic';
  const translateOn = String(settings.enable_translate != null ? settings.enable_translate : '1') !== '0';
  return `<!doctype html>
<html lang="ko" style="${paletteStyle(settings)}" data-translate="${translateOn ? 'on' : 'off'}">
<head>
${head}
</head>
<body class="site type-${type} ${bodyClass}" data-type="${type}">
<a class="skip-link" href="#${mainId}">본문 바로가기</a>
${renderSiteHeader({ settings, categories, activeSlug, tickerItems, banners, lastEdited, viewer, articleId })}
${body}
${renderWingBanners(banners)}
${renderSiteFooter({ settings, categories })}
${translateOn ? '<div id="google_translate_element" class="gt-hidden" aria-hidden="true"></div>' : ''}
<div id="toast" class="toast" role="status" aria-live="polite" hidden></div>
<script src="/assets/app.js?v=23" defer></script>
<script src="/assets/pwa.js?v=1" defer></script>
${String(settings.donation_enabled ?? '1') === '1' && settings.donation_account ? '<script src="/assets/donation.js?v=1" defer></script>' : ''}
${String(settings.cursor_pet_enabled ?? '0') === '1' ? `<img class="cursor-pet" id="cursorPet" src="/assets/mascots/${esc(CURSOR_PET_TYPES[cursorPetType(settings)].file)}" alt="" aria-hidden="true" width="30" height="30" decoding="async" hidden>
<script src="/assets/cursor-pet.js?v=1" defer></script>` : ''}
</body>
</html>`;
}

/* ---------------------------------- components ---------------------------------- */

// 배너에 공고문/포스터 원문(notice_body · notice_image)이 있으면 전용 페이지(/banner/:id)로 연결한다.
export function bannerHasNotice(b) {
  return !!(b && (String(b.notice_body || '').trim() || String(b.notice_image || '').trim()));
}

/** 배너 클릭 대상 — ① 외부/내부 link_url ② 없으면 공고 원문 페이지(/banner/:id) ③ 둘 다 없으면 링크 없음. */
export function bannerLink(b) {
  if (!b) return null;
  const url = String(b.link_url || '').trim();
  if (url) return { href: url, external: true, notice: false };
  if (bannerHasNotice(b)) return { href: `/banner/${Number(b.id) || 0}`, external: false, notice: true };
  return null;
}

/* ---------------------------------- v14.44: 수동 Google AdSense 배너 ---------------------------------- */

/** AdSense 배너에 고를 수 있는 노출 기기 — 설정값 그대로 관리자 선택지에도 쓴다. */
export const AD_DEVICE_LABELS = { all: 'PC · 모바일 모두', pc: 'PC 전용', mobile: '모바일 전용' };

/** 배너 노출 기기 값 정규화 — all | pc | mobile (없거나 이상하면 all) */
export function bannerDeviceOf(b) {
  return ['all', 'pc', 'mobile'].includes(b && b.device) ? b.device : 'all';
}

/** 요청 기기(banners.__mobile)와 device 설정이 맞지 않으면 false. __mobile 이 없으면 PC 로 본다. */
export function deviceAllows(b, banners) {
  const dv = bannerDeviceOf(b);
  if (dv === 'all') return true;
  const mobile = !!(banners && banners.__mobile);
  return dv === 'mobile' ? mobile : !mobile;
}

export function bannerIsAdsense(b) {
  return !!(b && b.ad_type === 'adsense');
}

/**
 * v15.15: 공식 CSS 미디어쿼리 고정 크기 방식에서 쓸 고유 클래스 이름.
 *  · Google 애드센스 고객센터 안내: 영문자로 시작, 영문자·숫자·밑줄만 사용.
 *  · 같은 슬롯 번호라도 배너마다 클래스가 달라야 크기 규칙이 섞이지 않는다(배너 id 우선).
 */
export function adsenseExactSizeClass(b) {
  const id = Number(b && b.id) || 0;
  const slot = String((b && b.ad_slot) || '').replace(/[^0-9]/g, '').slice(0, 20);
  return `onjo_ad_${id || ('s' + slot)}`;
}

/** v15.38: 728px 을 넘는 큰 고정 크기(예 970×90) 광고 — 컨테이너 폭(광고폭 + 좌우 24px 여백)이 넉넉한 화면에서만 노출한다. */
export function adsenseWideUnit(b) {
  const fmt = String((b && b.ad_format) || '').trim().toLowerCase();
  if (fmt === 'auto' || fmt === 'fluid') return false;
  const w = Math.max(0, Math.min(2000, parseInt(b && b.ad_width, 10) || 0));
  const h = Math.max(0, Math.min(2000, parseInt(b && b.ad_height, 10) || 0));
  return w > 728 && h > 0;
}

/**
 * v14.44: AdSense 수동 단위 <ins> + push 스크립트.
 *  · 게시자 ID(banners.__client ← 설정 adsense_client_id)와 data-ad-slot(숫자 6~20자리)이 모두 있어야 그린다.
 *  · PC·공통 고정 크기(장치 pc/all + 가로×세로 지정): style="display:inline-block;width:Wpx;height:Hpx" (기존 그대로)
 *  · v15.15: 모바일 전용(device 'mobile') · 반응형(ad_format 'auto'/'fluid'·크기 미지정)은
 *    Google 애드센스 고객센터 '반응형 광고 코드 수정 방법 → 화면 폭에 따른 정확한 광고 단위 크기 지정'
 *    (support.google.com/adsense/answer/9183363) 공식 방식으로 그린다.
 *    - 광고 코드 바로 앞 인라인 <style> 의 고유 클래스가 화면 폭별 크기를 정한다:
 *      모바일(≤499px) 320×100(모바일 라지 배너 · 높이 100px 이하 가로 띠) · 500~799px 468×60 · 800px+ 728×90
 *      (모바일 전용 배너에 관리자가 정한 크기가 있으면 그 크기를 모바일 기준으로 쓴다)
 *    - data-ad-format="auto" / data-full-width-responsive="true" 는 넣지 않는다 — 구글이 <ins> 높이를
 *      auto 로 늘려 기사 화면을 통째로 덮는 세로형 카드가 뜨고 오른쪽이 잘리던 원인.
 *    - overflow:hidden 등으로 광고를 강제로 자르지 않는다(애드센스 정책 위반 방지).
 *    - 외부 스타일시트는 구글이 공식 지원하지 않아 인라인 <style> 로 넣는다.
 */
export function adsenseUnitHtml(b, client) {
  const c = normalizeAdsenseClientId(client || '');
  const slot = String((b && b.ad_slot) || '').replace(/[^0-9]/g, '').slice(0, 20);
  if (!c || !/^\d{6,20}$/.test(slot)) return '';
  const fmt = String((b && b.ad_format) || '').trim().toLowerCase();
  const w = Math.max(0, Math.min(2000, parseInt(b && b.ad_width, 10) || 0));
  const h = Math.max(0, Math.min(2000, parseInt(b && b.ad_height, 10) || 0));
  const push = `<script>(adsbygoogle = window.adsbygoogle || []).push({});</script>`;
  if (fmt === 'auto' || fmt === 'fluid' || bannerDeviceOf(b) === 'mobile' || !(w && h)) {
    const cls = adsenseExactSizeClass(b);
    const responsiveFmt = fmt === 'auto' || fmt === 'fluid';
    // 반응형(auto/fluid)은 관리자 폼에 남은 가로·세로 값과 무관하게 항상 320×100 기본(모바일 띠배너).
    const mw = (!responsiveFmt && w) ? w : 320;
    const mh = (!responsiveFmt && h) ? h : 100;
    const css = `.${cls}{width:${mw}px;height:${mh}px}`
      + `@media (min-width:500px){.${cls}{width:468px;height:60px}}`
      + `@media (min-width:800px){.${cls}{width:728px;height:90px}}`;
    return `<style>${css}</style><ins class="adsbygoogle ${cls}" style="display:block" data-ad-client="${esc(c)}" data-ad-slot="${slot}"></ins>${push}`;
  }
  // v15.38: 970×90 같은 큰 PC 리더보드 — .container 좌우 여백 24px×2 를 뺀 컨테이너 폭이 광고폭 이상인 화면에서만 보인다.
  //   좁은 PC 창·태블릿에서 970px 광고가 가로로 넘치지 않게 그 화면 폭부터만 display 를 켠다.
  if (adsenseWideUnit(b)) {
    const cls = adsenseExactSizeClass(b);
    const box = `${cls}_box`;
    const bp = w + 48;
    const css = `.ad-item.${box}{display:none}@media (min-width:${bp}px){.ad-item.${box}{display:flex}.${cls}{display:inline-block;width:${w}px;height:${h}px}}`;
    return `<style>${css}</style><ins class="adsbygoogle ${cls}" data-ad-client="${esc(c)}" data-ad-slot="${slot}"></ins>${push}`;
  }
  return `<ins class="adsbygoogle" style="display:inline-block;width:${w}px;height:${h}px" data-ad-client="${esc(c)}" data-ad-slot="${slot}"></ins>${push}`;
}

/** 배너 한 칸의 안쪽 HTML — 이미지·GIF·MP4 링크 또는 AdSense 단위 (bannerSlot·날개 공용) */
function bannerInner(b, banners) {
  if (bannerIsAdsense(b)) return adsenseUnitHtml(b, banners && banners.__client);
  const isVideo = b.media_type === 'video';
  // v14.82: 배너 이미지 alt 는 장식용으로 비운다(alt="") — "하단뉴스 상단 배너" 같은 내부 위치·운영 라벨이
  //        구글 스니펫에 긁히지 않게. 링크의 접근성 이름은 aria-label(광고주명)으로 남긴다.
  const media = isVideo
    ? `<video src="${esc(b.image)}" autoplay muted loop playsinline preload="metadata"></video>`
    : `<img src="${esc(b.image)}" alt="" aria-hidden="true" loading="lazy">`;
  const link = bannerLink(b);
  return link
    ? `<a class="ad-link${link.notice ? ' ad-link-notice' : ''}" href="${esc(link.href)}"${link.external ? ' target="_blank" rel="noopener sponsored"' : ''} aria-label="${esc(String(b.title || '').trim() || '광고 배너')}">${media}</a>`
    : media;
}

/** 배너 한 칸의 바깥 <div class="ad-item ..."> */
function bannerItemHtml(b, banners) {
  const ad = bannerIsAdsense(b);
  // v14.72: 노출 기기(전체/PC만/모바일만)를 이미지·GIF·MP4 배너에도 — CSS 미디어 쿼리용 ad-dev-* 클래스 + data-device
  const dv = bannerDeviceOf(b);
  const dev = dv === 'all' ? '' : ` ad-dev-${dv}`;
  const link = ad ? null : bannerLink(b);
  const wideBox = ad && adsenseWideUnit(b) ? ` ${adsenseExactSizeClass(b)}_box` : '';
  const cls = ad
    ? `ad-item ad-adsense${dev}${b.ad_format === 'auto' ? ' ad-adsense-auto' : ''}${wideBox}`
    : `ad-item${dev}${b.media_type === 'video' ? ' ad-video' : ''}${link && link.notice ? ' ad-notice' : ''}`;
  return `<div class="${cls}" data-banner-id="${Number(b.id) || 0}" data-device="${dv}"${ad ? ' data-ad-type="adsense"' : ''}>${bannerInner(b, banners)}</div>`;
}

/** 슬롯에 실제로 그릴 수 있는 배너만 남긴다 — 기기 설정 + (AdSense: 게시자 ID·슬롯 / 이미지: 주소) */
function usableBanners(position, banners) {
  return ((banners && banners[position]) || []).filter((b) => {
    if (!b || !deviceAllows(b, banners)) return false;
    if (bannerIsAdsense(b)) return !!adsenseUnitHtml(b, banners && banners.__client);
    return !!b.image;
  });
}

/** 사이드바(side) 배너는 최대 15개까지 세로로 노출한다. (v14.15: 굿뉴스365 이전 배너 11개 전부 노출되도록 3→15) */
export const BANNER_SLOT_MAX = { side: 15 };

export function bannerSlot(position, banners, extraClass = '') {
  let list = usableBanners(position, banners);
  const max = BANNER_SLOT_MAX[position];
  if (max) list = list.slice(0, max);
  if (!list.length) return '';
  const items = list.map((b) => bannerItemHtml(b, banners)).join('');
  // 섹션 사이 띠배너(strip/section)는 2개면 PC 2열(.is-2col), 3개 이상이면 3열(.is-3col)로 나란히 배치한다.
  // v14.38: section 배너는 등록 개수에 따라 1~3열 자동(2개=2열, 3번째 추가=3열).
  const isStrip = position === 'strip' || position === 'section';
  const isTwoCol = isStrip && list.length === 2;
  const isThreeCol = isStrip && list.length >= 3;
  return `<div class="ad-slot ad-${esc(position)}${position === 'section' ? ' ad-strip' : ''}${extraClass ? ' ' + extraClass : ''}${isTwoCol ? ' is-2col' : ''}${isThreeCol ? ' is-3col' : ''}" aria-label="광고" data-nosnippet>${items}</div>`;
}

/**
 * PC 넓은 화면(1580px+, 매거진 와이드 타입은 1800px+) 좌·우 고정 날개 배너(160×600).
 * 좁은 노트북·태블릿·모바일에서는 style.css 미디어 쿼리로 자동 숨김.
 * v14.44: AdSense 수동 단위(예: 120×240 · 160×600)도 같은 자리에 그린다.
 */
export function renderWingBanners(banners) {
  const one = (position, side) => {
    const b = usableBanners(position, banners)[0];
    if (!b) return '';
    const ad = bannerIsAdsense(b);
    const dv = bannerDeviceOf(b);
    const dev = dv === 'all' ? '' : ` ad-dev-${dv}`;
    return `<aside class="wing-banner wing-${side}${dev}" data-device="${dv}" aria-label="광고" data-nosnippet><div class="ad-item${ad ? ' ad-adsense' : (b.media_type === 'video' ? ' ad-video' : '')}${dev}" data-banner-id="${Number(b.id) || 0}" data-device="${dv}"${ad ? ' data-ad-type="adsense"' : ''}>${bannerInner(b, banners)}</div></aside>`;
  };
  return `${one('wing_left', 'left')}${one('wing_right', 'right')}`;
}

export function categoryChip(article, { cls = '', settings = null } = {}) {
  if (!article.category_name || !article.category_slug) return '';
  return `<a class="chip ${cls}" href="${categoryHref(settings, article.category_slug)}">${esc(article.category_name)}</a>`;
}

/**
 * 영상 기사가 가로(16:9)인지 판별한다.
 * 우선순위: video_ratio(16:9 / 9:16) → video_orientation(wide / shorts) → video_url(/shorts/ 여부).
 * 어디에도 해당하지 않으면 세로 쇼츠(9:16)로 본다.
 */
export function videoIsWide(article) {
  if (!article) return false;
  const ratio = String(article.video_ratio || article.videoRatio || '').replace(/\s+/g, '').toLowerCase();
  if (['16:9', '16/9', '16x9', 'wide', 'horizontal', 'landscape'].includes(ratio)) return true;
  if (['9:16', '9/16', '9x16', 'shorts', 'vertical', 'portrait'].includes(ratio)) return false;
  const o = String(article.video_orientation || '').toLowerCase();
  if (['wide', '16:9', '16/9', 'horizontal'].includes(o)) return true;
  if (['shorts', '9:16', '9/16', 'vertical'].includes(o)) return false;
  const title = String(article.title || '');
  if (/#shorts|#쇼츠/i.test(title)) return false; // v15.06: 제목 #shorts 태그
  const url = String(article.video_url || '');
  if (/\/shorts\/|youtube\.com\/shorts|#shorts/i.test(url)) return false;
  if (/(?:youtube\.com\/(?:watch\?v=|embed\/|live\/)|youtu\.be\/)/i.test(url)) return true;
  if (/wide|landscape|16x9/i.test(url)) return true;
  return false;
}

// v15.04: 홈 독립 영상 모듈(video_wide · video_shorts)용 비율 분류 — store.mjs 의 SQL 분류(VIDEO_SHORTS_SQL)와 같은 규칙.
//   쇼츠 = ① video_orientation 이 shorts 계열  또는 ② video_orientation 이 wide 계열이 아니면서 video_url 이 /shorts/ · youtube.com/shorts · #shorts
//   나머지(롱폼·mp4·영상 주소 없는 옛 영상 기사)는 모두 롱폼(wide)으로 본다.
export function videoShapeOf(article) {
  if (!article) return 'wide';
  const o = String(article.video_orientation || '').trim().toLowerCase();
  if (['shorts', '9:16', '9/16', 'vertical'].includes(o)) return 'shorts';
  const wideO = ['wide', '16:9', '16/9', 'horizontal'].includes(o);
  const url = String(article.video_url || '').toLowerCase();
  const shortsUrl = url.includes('/shorts/') || url.includes('youtube.com/shorts') || url.includes('#shorts');
  const title = String((article && article.title) || '').toLowerCase();
  const shortsTitle = title.includes('#shorts') || title.includes('#쇼츠'); // v15.06: 제목 #shorts 태그
  if (!wideO && (shortsUrl || shortsTitle)) return 'shorts';
  return 'wide';
}
export function videoIsShorts(article) { return videoShapeOf(article) === 'shorts'; }

// v14.14: 온조 영상 템플릿 카드 — 유튜브 썸네일(없으면 기사 사진·언론사 로고) + 재생 버튼 + 제목.
//   홈의 영상 카테고리(굿뉴스TV) 섹션과 /videos 영상 템플릿 페이지에서 같이 쓴다.
export function videoTemplateBadge(article, ytId) {
  if (article.article_type === 'video') return videoIsWide(article) ? '영상' : '쇼츠';
  return ytId ? '영상' : '';
}

// v15.00: shape='shorts' 는 9:16 세로 쇼츠 카드(쇼츠 섹션 · 배지 ‘쇼츠’ · 시어터 ‹ › 전환 대상에서 제외하도록 data-video-card 대신 data-shorts-card),
//         shape='wide' 는 16:9 가로 롱폼 카드(롱폼 섹션 · 배지 ‘영상’). shape 가 비면 v14.14 와 완전히 같다.
export function videoTemplateCard(article, { metaHtml = '', summary = '', summaryMax = 84, showSummary = false, eager = false, cls = '', shape = '' } = {}) {
  const a = article;
  const yt = articleYoutubeId(a);
  const isShorts = shape === 'shorts';
  const isWide = shape === 'wide';
  const thumb = yt
    ? `<img class="vt-img" src="${esc(youtubeThumbUrl(yt))}" alt="${esc(a.image_caption || a.title)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${esc(yt)}/mqdefault.jpg'">`
    : thumbHtml(a, { cls: 'vt-img', eager });
  const badge = isShorts ? '쇼츠' : isWide ? ((a.article_type === 'video' || yt) ? '영상' : '') : videoTemplateBadge(a, yt);
  const sum = showSummary && summary ? `<p class="vt-card-sum">${esc(truncate(summary, summaryMax))}</p>` : '';
  const shapeAttr = isShorts ? 'data-shorts-card data-video-shape="9:16"' : 'data-video-card data-video-shape="16:9"';
  return `<article class="vt-card${isShorts ? ' vt-card-shorts' : ''}${yt ? ' has-video' : ''}${cls ? ' ' + cls : ''}" ${shapeAttr} data-article-id="${Number(a.id) || 0}"${yt ? ` data-youtube-id="${esc(yt)}"` : ''}>
      <a class="vt-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 50))}">${thumb}
        <span class="vt-play" aria-hidden="true">${ICON.play}</span>${badge ? `<span class="vt-badge">${esc(badge)}</span>` : ''}
      </a>
      <div class="vt-card-body">
        <h3 class="vt-card-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
        ${sum}${metaHtml || ''}
      </div>
    </article>`;
}

export function typeBadge(article) {
  if (article.article_type === 'photo') return '<span class="tb tb-photo">포토</span>';
  if (article.article_type === 'video') return `<span class="tb tb-video">${videoIsWide(article) ? '영상' : '쇼츠'}</span>`;
  return '';
}

// v10: 사진 없는 기사의 썸네일 폴백 — 카테고리 첫 글자(지·오) 박스 대신 '해당 언론사 로고' 카드로 표시한다.
//      목록·카드의 썸네일 자리에서만 보이며, 기사 상세 본문에는 넣지 않는다.
//      렌더링은 요청 단위로 동기 실행되므로 server.mjs가 요청 시작 시 setThumbBrand(settings)로 현재 언론사 로고를 지정한다.
let thumbBrand = { name: '뉴스', logoUrl: '', markUrl: '/assets/onjo-logo.svg' };

export function setThumbBrand(settings) {
  const s = settings || {};
  thumbBrand = {
    name: String(s.site_name || '뉴스').trim() || '뉴스',
    logoUrl: String(s.logo_url || '').trim(),
    markUrl: String(s.logo_mark_url || '').trim() || '/assets/onjo-logo.svg',
  };
  return thumbBrand;
}

export function thumbHtml(article, { cls = '', eager = false, alt = '' } = {}) {
  const altText = alt || article.image_caption || article.title || '';
  if (article.image || firstBodyImage(article.body)) {
    return `<img class="${cls}" src="${esc(article.image || firstBodyImage(article.body))}" alt="${esc(altText)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
  }
  // v14.28: 대표 사진·본문 사진이 모두 없는 영상 기사는 video_url·본문 유튜브 iframe/링크에서 뽑은 ID의 유튜브 썸네일(hqdefault)로 채운다.
  const ytId = articleYoutubeId(article);
  if (ytId) {
    return `<img class="${cls}" src="${esc(youtubeThumbUrl(ytId))}" alt="${esc(altText)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${esc(ytId)}/mqdefault.jpg'">`;
  }
  const b = thumbBrand;
  const label = `${b.name} 로고`;
  const loadAttr = `${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"`;
  // ① 언론사 로고 이미지(logo_url)가 있으면 그 로고를 카드 가운데에 담는다.
  if (b.logoUrl) {
    return `<span class="thumb-ph thumb-brand thumb-brand-img ${cls}" role="img" aria-label="${esc(label)}"><img class="thumb-brand-logo" src="${esc(b.logoUrl)}" alt="" aria-hidden="true" ${loadAttr}></span>`;
  }
  // ② 없으면 공식 심벌(logo_mark_url → 기본 온조 펜촉) + 제호를 나란히 세운 로고 락업으로 표시한다.
  return `<span class="thumb-ph thumb-brand ${cls}" role="img" aria-label="${esc(label)}"><img class="thumb-brand-mark" src="${esc(b.markUrl)}" alt="" aria-hidden="true" ${loadAttr}><span class="thumb-brand-name" aria-hidden="true">${esc(b.name)}</span></span>`;
}

export function summaryOf(article, max = 90) {
  if (article.subtitle) return truncate(article.subtitle, max);
  return truncate(bodyPlainText(article.body), max);
}

export function byline(article) {
  return article.reporter ? `${esc(reporterLabel(article.reporter))}` : '';
}

// v7: 공개 카드·목록의 메타줄에는 날짜·시간을 표시하지 않는다(구분점 없음).
// v8: 홈(타입 A·B·C)에서는 기자명도 표시하지 않는다(호출하지 않음).
//     기자명 메타줄은 카테고리·전체기사·검색 같은 목록 페이지(listCards)에만 남겨 두고,
//     공식 발행 일시는 기사 상세 상단 바이라인('입력 …')과 관리자 화면에만 그대로 둔다.
export function metaLine(article, { showReporter = true } = {}) {
  const reporter = showReporter && article && article.reporter ? `<span>${esc(reporterLabel(article.reporter))}</span>` : '';
  return reporter ? `<div class="meta">${reporter}</div>` : '';
}

// v9: 카드 위 둥근 카테고리 칩을 뺀다 — 굵은 제목(2줄) + 한 줄 요약(1~2줄)만 깔끔하게(시사픽 ‘주요뉴스’식 피드)
export function cardGrid(articles, { cols = 4, cls = '', showSummary = true } = {}) {
  if (!articles.length) return '';
  return `<div class="card-grid cols-${cols} ${cls}">${articles.map((a) => `
    <article class="card${a.article_type !== 'news' ? ' card-media' : ''}${!a.image ? ' card-noimg' : ''}">
      <a class="card-thumb" href="/article/${a.id}" aria-label="${esc(truncate(a.title, 40))}">${thumbHtml(a)}${typeBadge(a)}</a>
      <div class="card-body">
        <h3 class="card-title"><a href="/article/${a.id}">${esc(a.title)}</a></h3>
        ${showSummary ? `<p class="card-sum">${esc(summaryOf(a, 78))}</p>` : ''}
      </div>
    </article>`).join('')}</div>`;
}

export function rankList(articles, { limit = 7, cls = '' } = {}) {
  const list = articles.slice(0, limit);
  if (!list.length) return '';
  return `<ol class="rank-list ${cls}">${list.map((a, i) => `
    <li class="rank-item">
      <span class="rank-num${i < 3 ? ' top' : ''}">${i + 1}</span>
      <div class="rank-body"><a href="/article/${a.id}">${esc(a.title)}</a></div>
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
  const eb = encodeURIComponent(`${title} ${url}`);
  // v11: 밴드 공유 route 파라미터는 기사 전체 URL이 아니라 서비스 도메인(host)이어야 한다(공식 문서)
  let bandHost = '';
  try { bandHost = new URL(url).host; } catch (e) { bandHost = ''; }
  const bandRoute = bandHost ? `&route=${encodeURIComponent(bandHost)}` : '';
  return `<div class="share ${cls}">
    <a class="sh-btn sh-fb" href="https://www.facebook.com/sharer/sharer.php?u=${eu}" target="_blank" rel="noopener" aria-label="페이스북 공유" title="페이스북에 공유">${ICON.facebook}</a>
    <a class="sh-btn sh-x" href="https://twitter.com/intent/tweet?text=${et}&url=${eu}" target="_blank" rel="noopener" aria-label="X 공유" title="X에 공유">${ICON.x}</a>
    <button class="sh-btn sh-kakao" type="button" data-share-kakao data-share-url="${esc(url)}" data-share-title="${esc(title)}" aria-label="카카오톡 공유" title="카카오톡에 공유">${ICON.kakao}</button>
    <a class="sh-btn sh-nv" href="https://share.naver.com/web/shareView?url=${eu}&title=${et}" target="_blank" rel="noopener" aria-label="네이버 블로그 공유" title="네이버 블로그에 공유">${ICON.naver}</a>
    <a class="sh-btn sh-band" href="https://band.us/plugin/share?body=${eb}${bandRoute}" target="_blank" rel="noopener" aria-label="밴드 공유" title="밴드에 공유">${ICON.band}</a>
    <a class="sh-btn sh-threads" href="https://www.threads.net/intent/post?text=${eb}" target="_blank" rel="noopener" aria-label="스레드 공유" title="스레드에 공유">${ICON.threads}</a>
    <span class="share-actions"><button class="sh-btn sh-copy" type="button" data-copy-url="${esc(url)}" aria-label="링크 복사" title="링크 복사">${ICON.link}<span class="sh-label">링크 복사</span></button>
    ${includePrint ? `<button class="sh-btn sh-print" type="button" data-print aria-label="인쇄" title="인쇄">${ICON.print}<span>인쇄</span></button>` : ''}
    </span>
  </div>`;
}

export function reportCtaBox(settings) {
  const email = settings.email || '';
  return `<section class="side-box report-cta">
    <div class="report-cta-head">
      <span class="side-box-kicker">${ICON.pen}</span>
      <h3>제보를 기다립니다</h3>
    </div>
    <p>지역의 소식, 제보할 내용이 있으면 언제든 알려주세요. 제보자 신원은 철저히 보호됩니다.</p>
    <div class="report-cta-foot">
      <a class="btn btn-brand" href="/report">기사 제보하기</a>
      ${email ? `<a class="cta-mail" href="mailto:${esc(email)}">${ICON.mail} ${esc(email)}</a>` : ''}
    </div>
  </section>`;
}

export function opinionBox(articles, { title = '오피니언 · 칼럼', cls = '' } = {}) {
  if (!articles || !articles.length) return '';
  // v14.22: 위젯 첫 기사만 [왼쪽 사진 + 오른쪽 제목], 아래 2~5번째는 제목만 — 매체명/작성자 빨간 라벨(op-author)은 표시하지 않는다.
  //        사진 있는 기사를 맨 위로(사진이 없으면 글자만).
  const sorted = [...articles.filter((a) => a && a.image), ...articles.filter((a) => a && !a.image)];
  const list = sorted.slice(0, 5);
  const lead = list[0];
  const rest = list.slice(1);
  return `<section class="side-box opinion-box ${cls}">
    <header class="side-box-head"><div class="sb-title"><h3>${esc(title)}</h3></div></header>
    <ul class="opinion-list">${lead ? `
      <li class="op-lead"><a href="/article/${lead.id}">${lead.image ? `<span class="op-thumb">${thumbHtml(lead)}</span>` : ''}<span class="op-title">${esc(lead.title)}</span></a></li>` : ''}${rest.map((a) => `
      <li><a href="/article/${a.id}"><span class="op-title">${esc(a.title)}</span></a></li>`).join('')}</ul>
  </section>`;
}

/** Only recognized, explicitly configured bank names may populate a Toss URI. */
export function donationTossBank(bank) {
  const key = String(bank || '').replace(/\s+/g, '').toLowerCase();
  const aliases = { 'nh농협':'농협','nh농협은행':'농협','농협은행':'농협','농협':'농협',
    'kb국민은행':'국민','국민은행':'국민','국민':'국민','신한은행':'신한','신한':'신한',
    '우리은행':'우리','우리':'우리','하나은행':'하나','하나':'하나',
    'ibk기업은행':'기업','기업은행':'기업','기업':'기업','카카오뱅크':'카카오뱅크',
    '토스뱅크':'토스뱅크','케이뱅크':'케이뱅크','우체국':'우체국' };
  return Object.hasOwn(aliases, key) ? aliases[key] : '';
}
export function donationCard(settings) {
  if (String(settings.donation_enabled ?? '1') !== '1' || !settings.donation_account) return '';
  const bank = settings.donation_bank || '';
  const account = String(settings.donation_account || '').trim();
  const holder = settings.donation_holder || settings.site_name || '';
  const digits = /^[0-9\s-]+$/.test(account) ? account.replace(/[^0-9]/g, '') : '';
  const tossBank = donationTossBank(bank);
  const toss = !!tossBank && /^\d{8,18}$/.test(digits);
  const amounts = [[3000,'3천원'],[5000,'5천원'],[10000,'1만원'],[30000,'3만원'],[50000,'5만원']];
  return `<section class="donate-card" aria-label="독자 후원"${toss ? ` data-toss-bank="${esc(tossBank)}" data-toss-account="${esc(digits)}"` : ''}>
    <div class="donate-heading">
      <div class="donate-icon" aria-hidden="true">${ICON.heart}</div>
      <div class="donate-body">
        <span class="donate-kicker">독자 후원</span>
        <h3>독자 여러분의 응원을 기다립니다</h3>
        <p>${esc(settings.donation_note || '좋은 지역 저널리즘을 이어가는 데 독자 여러분의 후원이 큰 힘이 됩니다.')}</p>
      </div>
    </div>
    <div class="donate-account">
      <div class="donate-account-info"><span class="da-bank">${esc(bank)}</span><strong class="da-num">${esc(account)}</strong>
        <span class="da-holder">예금주 ${esc(holder)}</span></div>
      <button type="button" class="btn btn-outline btn-sm donate-copy" data-copy-text="${esc(digits || account)}">계좌번호 복사</button>
    </div>
    ${toss ? `<div class="donate-transfer">
      <div class="donate-transfer-label"><span>토스 간편송금</span></div>
      <div class="donate-amounts" role="group" aria-label="후원 금액 선택">
        ${amounts.map(([amount, label]) => `<button type="button" class="donate-amount${amount === 10000 ? ' is-featured' : ''}" data-donation-amount="${amount}" aria-label="토스로 ${label} 후원">${label}</button>`).join('')}
        <button type="button" class="donate-amount donate-custom-toggle" data-donation-custom aria-expanded="false" aria-controls="donation-custom">직접입력</button>
      </div>
      <div id="donation-custom" class="donate-custom" hidden>
        <label class="donate-custom-field"><span class="sr-only">직접 입력할 후원 금액</span><input type="text" inputmode="numeric" autocomplete="off" maxlength="11" placeholder="금액 입력 (예: 20,000)" data-donation-input><span>원</span></label>
        <button type="button" class="donate-send" data-donation-send>토스로 송금</button>
        <p class="donate-custom-error" data-donation-error role="alert"></p>
      </div>
      <p class="donate-transfer-note" data-donation-status role="status" aria-live="polite"></p>
      <dialog class="donate-qr" data-donation-qr aria-labelledby="donation-qr-title">
        <button type="button" class="donate-qr-x" data-donation-close aria-label="닫기">×</button>
        <div class="donate-kicker">토스 간편송금</div><h3 id="donation-qr-title" data-donation-qr-amount></h3>
        <div class="donate-qr-frame"><canvas width="270" height="270" data-donation-canvas aria-label="토스 송금 QR 코드"></canvas></div>
        <p data-donation-qr-status>스마트폰 카메라로 QR을 찍어 토스 송금 화면을 열어 주세요.</p>
        <div class="donate-qr-bank">${esc(bank)} ${esc(account)} · ${esc(holder)}</div>
        <div class="donate-qr-actions"><button type="button" class="btn btn-outline btn-sm" data-copy-text="${esc(digits)}">계좌번호 복사</button><button type="button" class="donate-send" data-donation-close>닫기</button></div>
      </dialog>
    </div>` : ''}
  </section>`;
}
/**
 * v15.38: Insert a mid-article banner after the 3rd paragraph — only for articles with 4+ paragraphs.
 *  · 문단 수는 본문 HTML 의 </p> 개수로 센다(bodyToHtml 이 문단마다 <p>…</p> 하나를 만든다).
 *  · 짧은 단신(1~3문단)은 본문 중간에 광고를 넣지 않는다(읽기 방해 최소화).
 *  · 서버 렌더 사본에만 끼워 넣는다 — DB 에 저장된 본문(a.body)은 그대로 둔다.
 */
export function spliceMidBanner(bodyHtml, midBannerHtml) {
  if (!midBannerHtml) return bodyHtml;
  const html = String(bodyHtml ?? '');
  if ((html.match(/<\/p>/g) || []).length < 4) return html;
  let pos = -1;
  for (let n = 0; n < 3; n += 1) {
    pos = html.indexOf('</p>', pos + 1);
    if (pos < 0) return html;
  }
  const at = pos + '</p>'.length;
  const head = html.slice(0, at);
  const tail = html.slice(at).replace(/^\s+/, '');
  return `${head}\n${midBannerHtml}${tail ? `\n${tail}` : ''}`;
}

export { composeCaption };
