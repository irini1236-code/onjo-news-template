// Admin CMS (기자·관리자) server-rendered views.

import { esc, fmtDateTime, fmtDateTimeDash, fmtShort, fmtDate, toKstInput, isoToKstInput, formatBytes, palette, mixHex, truncate, composeCaption, parseKstInput, normalizeReporterName, formatReporterName } from '../util.mjs';
import { SITE_TYPES, VIDEO_SECTION_POSITIONS, VIDEO_SECTION_WIDTHS, VIDEO_PAGE_MODES, videoPageMode, BANNER_POSITIONS, SUBMENU_STYLES, CURSOR_PET_TYPES, cursorPetType, topCategories, planLimitBytes, articleStatusView } from '../db.mjs';
import { HOME_MODULE_CATALOG, HOME_MODULE_BY_TYPE, resolveHomeModules, moduleLabel } from '../home-modules.mjs';
import { AI_ARTICLE_MONTHLY_LIMIT, AI_DRAFT_TYPES, AI_EDIT_STYLES, AI_SOURCE_MAX_CHARS, kstMonthKey, settingMonthlyLimit } from '../ai.mjs';
import { MEDIA_CATEGORIES } from '../media.mjs';
import { normalizeRole, hasPerm, canPublishArticle, canManageBanners, canManageUsers, parsePermissions } from '../auth.mjs';
import { REGIONS, findRegion } from '../regions.mjs';
// v14.85: 포털 제휴 — ZUM 검색제휴 피드 설정 · 뉴스랭키 전송 상태(인증키는 환경변수명만 안내)
import { ZUM_SECTIONS, RANKEY_CHANNELS, rankeyConfigured } from '../syndication.mjs';
import { isProtectedAdBanner, ADSENSE_LOCK_BADGE, ADSENSE_DELETE_LOCK_TITLE } from '../ad-guard.mjs'; // v14.87: 애드센스 수익광고 배너 삭제 보호 잠금
import { liveView, parseLiveUrl, normalizeLiveAutoOffHours, normalizeLiveChannelId, liveWavesSvg } from '../live.mjs'; // v14.99: 🔴 LIVE 생중계 카드 · v15.16: ON AIR 전파 물결 아이콘
import { WATERMARK_POSITIONS, WATERMARK_SIZES, WATERMARK_OPACITY, WATERMARK_SITE_LOGO, WATERMARK_LOGO_TONES, watermarkFromSettings, normalizeWatermarkPosition, normalizeWatermarkSize, clampWatermarkOpacity } from '../watermark.mjs'; // v15.12: 사진 워터마크 설정·기사별 체크 · v15.13: 로고 색상 톤
// v15.18: 온조 마스터 스위치(구독 모듈 권한) — onjo.kr 권한이 ON 인 모듈만 사이드바·화면에 나타난다(OFF 는 흔적 0).
import { isModuleOn, entitlementsOf } from '../entitlements.mjs';

export const BRAND_PRESETS = [
  { name: '딥네이비', hex: '#1E3A8A' },
  { name: '레드', hex: '#C8102E' },
  { name: '포레스트', hex: '#0F6B3F' },
  { name: '미드나잇', hex: '#111827' },
  { name: '오렌지', hex: '#C2410C' },
  { name: '퍼플', hex: '#5B21B6' },
  { name: '틸', hex: '#0F766E' },
  { name: '로즈', hex: '#BE185D' },
];

// v14.83: 관리자 CMS 전체 테마 색(선택 설정 `login_bg_color`).
//  · 비어 있으면 '' → 기존 대표색(brand_color) 팔레트 그대로(굿뉴스365·기본 템플릿 100% 그대로).
//  · 있으면 그 색 계열로 관리자 CMS 전체(상단 바·사이드바·버튼·강조 카드·탭·링크·포커스)와 로그인 화면을 칠한다.
export function adminThemeColor(settings) {
  return normalizeHexOr(String((settings && settings.login_bg_color) || '').trim(), '');
}

function relLuminance(hex) {
  const h = normalizeHexOr(hex, '#000000').slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// 흰 글씨 대비 4.5:1 이상이 되는 가장 가까운(밝은) 잉크 농도 — 밝은 테마 색(예: #00ADEF)도 버튼·링크 글씨가 또렷하다.
function themeInkWeight(c, start = 0.28) {
  let w = start;
  while (w < 0.8 && 1.05 / (relLuminance(mixHex(c, '#000000', w)) + 0.05) < 4.5) w += 0.02;
  return w;
}

/**
 * v14.83: 관리자 CMS 전체 테마 팔레트(선택 설정 `login_bg_color`).
 *  · 대표색이 강렬한 사이트(빨강 등)도 관리자 CMS 는 이 색 계열로 통일한다. 비어 있으면 null → 대표색 팔레트 그대로.
 *  · 버튼·링크(--brand): 흰 글씨 대비 4.5:1 이상(예 #00ADEF → #007DAC).
 *  · 상단 바(--brand-night → --brand-deep): 깊은 남청과 섞은 오션/스카이블루 그라데이션(흰 글씨 4.6:1 이상).
 *  · 삭제(위험) 버튼·경고 색은 admin.css 에서 빨강 그대로 둔다.
 */
export function adminThemePalette(settings) {
  const c = adminThemeColor(settings);
  if (!c) return null;
  const inkW = themeInkWeight(c, 0.28);
  return {
    brand: mixHex(c, '#000000', inkW),
    dark: mixHex(c, '#000000', Math.min(1, inkW + 0.12)),
    deep: mixHex(c, '#001E3C', 0.36),
    night: mixHex(c, '#001E3C', 0.55),
    tint: mixHex(c, '#FFFFFF', 0.93),
    soft: mixHex(c, '#FFFFFF', 0.85),
    mid: mixHex(c, '#FFFFFF', 0.42),
    onBrand: '#FFFFFF',
    accent: mixHex(c, '#FF6B00', 0.35),
    pageBg: mixHex(c, '#FFFFFF', 0.95),
  };
}

export function adminPaletteStyle(settings) {
  const p = palette(settings.brand_color);
  const t = adminThemePalette(settings);
  const k = t || p;
  return `--brand:${k.brand};--brand-dark:${k.dark};--brand-deep:${k.deep};--brand-night:${k.night};--brand-tint:${k.tint};--brand-soft:${k.soft};--brand-mid:${k.mid};--on-brand:${k.onBrand};--brand-accent:${k.accent};--accent:${normalizeHexOr(settings.accent_color, '#F97316')};${t ? `--adm-page-bg:${t.pageBg};` : ''}`;
}

/**
 * v14.82: 관리자 로그인·회원가입 화면 전용 테마.
 *  · 설정 `login_bg_color`(선택)가 있으면 대표색(brand_color) 대신 그 색으로
 *    부담 없는 은은한 하늘빛 배경 그라데이션과 버튼·링킬 색을 만든다.
 *  · 비어 있으면 기존처럼 대표색 팔레트(adminPaletteStyle) 그대로.
 *  · v14.83: 같은 색이 관리자 CMS 전체 테마(adminThemePalette)로도 쓰인다.
 */
export function loginPaletteStyle(settings) {
  const base = adminPaletteStyle(settings);
  const c = adminThemeColor(settings);
  if (!c) return base;
  const bg1 = mixHex(c, '#FFFFFF', 0.94);
  const bg2 = mixHex(c, '#FFFFFF', 0.84);
  const bg3 = mixHex(c, '#FFFFFF', 0.62);
  const btn = mixHex(c, '#000000', 0.28);
  const btnDark = mixHex(c, '#000000', 0.40);
  const link = mixHex(c, '#000000', 0.34);
  const copy = mixHex(c, '#000000', 0.52);
  return `${base}--login-bg-1:${bg1};--login-bg-2:${bg2};--login-bg-3:${bg3};--login-btn:${btn};--login-btn-dark:${btnDark};--login-link:${link};--login-copy:${copy};`;
}

export function flashHtml(query) {
  const msg = query && query.get ? query.get('msg') : '';
  if (!msg) return '';
  const isErr = query.get('err') === '1';
  return `<div class="adm-flash ${isErr ? 'is-err' : 'is-ok'}" role="status">${esc(msg)}</div>`;
}

// v14.33: 비밀번호 입력칸 오른쪽 안 ‘눈’ 버튼 — 클릭하면 text↔password 전환(admin.js 이벤트 위임).
const PW_EYE_SVG = '<svg class="pw-eye-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="pw-eye-open" d="M1.8 12s3.7-6.5 10.2-6.5S22.2 12 22.2 12s-3.7 6.5-10.2 6.5S1.8 12 1.8 12z"/><circle class="pw-eye-open" cx="12" cy="12" r="2.8"/><path class="pw-slash" d="M3.5 3.5l17 17"/></svg>';
export function pwEyeButton() {
  return `<button type="button" class="pw-eye" data-pw-toggle aria-label="비밀번호 표시" aria-pressed="false" title="비밀번호 보기">${PW_EYE_SVG}</button>`;
}
export function pwWrap(inputHtml) {
  return `<span class="pw-wrap">${inputHtml}${pwEyeButton()}</span>`;
}

// v14.33: 수량 숫자를 한국어 세 자리 쉼표로(예: 280,522). 기사 번호·페이지 번호 같은 식별 숫자에는 쓰지 않는다.
export function nfmt(n) {
  const num = Number(n);
  return Number.isFinite(num) ? Math.trunc(num).toLocaleString('ko-KR') : String(n ?? '');
}

const NAV = [
  { key: 'dash', href: '/admin', label: '대시보드' },
  { key: 'articles', href: '/admin/articles', label: '기사 관리' },
  { key: 'new', href: '/admin/articles/new', label: '새 기사 작성' },
  // v15.18: 구독 모듈 3종(관리자 admin·본사 hq 전용) — 온조 마스터 스위치 ON 일 때만 메뉴가 출력된다.
  { key: 'desk', href: '/admin/desk', label: '기사 자동 수신 설정', module: 'desk' },
  { key: 'bannerStudio', href: '/admin/banner-studio', label: '배너 제작', module: 'banner' },
  { key: 'cutStudio', href: '/admin/cut-studio', label: '영상(컷) 제작', module: 'cut' },
  { key: 'media', href: '/admin/media', label: '📷 사진방' },
  { key: 'banners', href: '/admin/banners', label: '배너 관리' },
  { key: 'categories', href: '/admin/categories', label: '카테고리' },
  { key: 'reports', href: '/admin/reports', label: '제보 관리' },
  { key: 'comments', href: '/admin/comments', label: '네티즌 의견' },
  { key: 'users', href: '/admin/users', label: '회원관리' }, // v14.55 (admin·hq 전용) · v14.88 사이드바 슬림화를 위해 메뉴명을 '회원관리'로 줄임(페이지 제목은 그대로)
  { key: 'settings', href: '/admin/settings', label: '설정' },
];

// v14.32: 설정(톱니바퀴) 메뉴 아이콘 — 사이드바 ‘설정’과 설정 화면 제목에 함께 표시한다.
const ICON_GEAR = '<svg class="adm-ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.1"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

// v14.32: 사이드바 상단 브랜드 표식 — [시]/[굿] 글자 네모 대신 언론사의 실제 파비콘/심볼 로고 이미지.
function adminBrandIcon(settings) {
  const fav = String((settings && settings.favicon_url) || '').trim();
  if (/^https?:\/\//i.test(fav) || /^\/assets\/[A-Za-z0-9_\-./]+\.(?:svg|png|ico|webp)$/i.test(fav)) return fav;
  const logo = String((settings && settings.logo_url) || '').trim();
  if (/^https?:\/\//i.test(logo) || /^\/(?:uploads|assets)\/[A-Za-z0-9_\-./]+\.(?:svg|png|ico|webp|jpe?g)$/i.test(logo)) return logo;
  return '/favicon.svg';
}

function adminShell({ settings, user, csrf, title, active, body, query, reportsNew = 0, topActions = '' }) {
  const siteName = settings.site_name || '관리자';
  const type = SITE_TYPES[settings.site_type] ? settings.site_type : 'classic';
  const t = SITE_TYPES[type];
  // v14.55: 역할별 사이드바 — 기자(reporter)는 대시보드·기사·새 기사 + (manage_banners ON 일 때만) 배너 관리.
  //   회원·권한 관리 및 설정·카테고리·제보·의견은 admin/hq 전용. 온조 본사(hq)는 사이드바에 ‘온조 본사 관리’ 배지를 표시한다.
  const role = normalizeRole(user && user.role);
  const ent = entitlementsOf(user);
  const navItems = NAV.filter((n) => {
    // v15.18: 구독 모듈 메뉴 — admin·hq 전용, 마스터 스위치 ON 일 때만. OFF 면 <a> 자체를 출력하지 않는다(흔적 0).
    if (n.module) return (role === 'admin' || role === 'hq') && isModuleOn(ent, n.module);
    if (role === 'reporter') {
      if (['dash', 'articles', 'new'].includes(n.key)) return true;
      if (n.key === 'banners') return hasPerm(user, 'manage_banners');
      return false;
    }
    return true;
  });
  // v14.32: role=admin 고객사 관리자도 시사픽(hq)과 같은 8개 메뉴를 모두 본다.
  const nav = navItems.map((n) => `<a class="adm-nav-item${active === n.key ? ' is-active' : ''}" href="${n.href}"><span class="adm-nav-label">${n.key === 'settings' ? ICON_GEAR : ''}${esc(n.label)}</span>${n.key === 'reports' && reportsNew ? `<span class="adm-badge">${nfmt(reportsNew)}</span>` : ''}</a>`).join('');
  const roleSub = role === 'hq' ? '<span class="adm-role-badge is-hq">온조 본사 관리</span>' : (role === 'reporter' ? '<span class="adm-role-badge is-reporter">기자 CMS</span>' : '<span>관리자 CMS</span>');
  return `<!doctype html>
<html lang="ko" style="${adminPaletteStyle(settings)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(title)} · ${esc(siteName)} 관리자</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap">
<link rel="stylesheet" href="/assets/admin.css?v=43">
</head>
<body class="adm-body" data-type="${type}">
<div class="adm-shell">
  <aside class="adm-side">
    <a class="adm-brand" href="/admin">
      <span class="adm-brand-mark"><img src="${esc(adminBrandIcon(settings))}" alt="${esc(siteName)} 로고"></span>
      <span class="adm-brand-text"><strong>${esc(siteName)}</strong>${roleSub}</span>
    </a>
    <nav class="adm-nav" aria-label="관리자 메뉴">${nav}</nav>
  </aside>
  <div class="adm-main">
    <header class="adm-top">
      <h1${active === 'settings' ? ' class="has-ico"' : ''}>${active === 'settings' ? ICON_GEAR : ''}${esc(title)}</h1>
      <div class="adm-top-right">
        <span class="adm-user">${esc(user.displayName || user.username)}</span>
        <a class="btn-adm btn-adm-ghost" href="/" target="_blank" rel="noopener">사이트 보기 ↗</a>
        ${topActions}
        <form method="post" action="/admin/logout" class="adm-logout-form"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-ghost">로그아웃</button></form>
      </div>
    </header>
    <div class="adm-content">
      ${flashHtml(query)}
      ${body}
    </div>
  </div>
</div>
<script src="/assets/admin.js?v=27" defer></script>
</body>
</html>`;
}

/* ------------------------- v15.18 구독 모듈 페이지(연동 준비 중) ------------------------- */

// 온조 마스터 스위치(구독 모듈) 3종 — ON 일 때만 메뉴·페이지가 열린다.
//  · 아직 실행 기능은 연결하지 않았다(가짜 실행 버튼 없음). 추후 엔진·3축 분류 연결 예정임을 정직하게 안내한다.
//  · 권한 ON 확인 배지 · limits(ai_monthly_limit / storage_limit_gb) 실제 값을 그대로 보여 준다.
export const ENTITLEMENT_MODULE_PAGES = {
  desk: {
    key: 'desk', title: '기사 자동 수신 설정', summary: '온조 기사방에서 우리 신문사로 자동으로 받아올 기사 조건(지역 · 기관 유형 · 분야)과 내 신문사 메뉴 · 담당 기자를 짝지어 두는 설정입니다.',
    steps: ['받을 조건 — 지역(광역→하위) · 기관 유형 5종 · 분야 태그 9종 · 산하기관 포함', '내 신문사 꽂을 자리 — 우리 카테고리 · 담당 기자 · 활성 ON/OFF', '매핑 저장 · 조회 · 미리보기(dry-run)'],
  },
  banner: {
    key: 'banner', title: '배너 제작', summary: '시안·로고·문구에서 배너 이미지를 만들어 주는 온조 배너 제작 모듈입니다.',
    steps: ['배너 시안·로고 분석 연결', '문구·디자인 자동 생성 연결', '배너 관리로 바로 올리기'],
  },
  cut: {
    key: 'cut', title: '영상(컷) 제작', summary: '기사·영상을 세로 쇼츠로 만들어 주는 온조 컷 제작 모듈입니다.',
    steps: ['기사·영상 원본 불러오기 연결', '장면·자막·음성 자동 제작 연결', '쇼츠 출력 연결'],
  },
};

// v15.35: 중앙 허브 자동 수신(기본 OFF) — 실연동 토글 · [미리보기 시험 (1회 조회, 저장 0건)] · 마지막 실행/미리보기 결과
const DESK_FEED_ACTION_LABEL = {
  deliver: '저장 예정 (등록대기 예정)',
  delivered: '등록대기 저장 완료',
  skipped_dup: '중복 차단 (확정)',
  duplicate: '중복 차단 (확정)',
  title_dup_candidate: '⚠ 중복 후보 (제목 유사) — 수동 확인',
  skipped_hold: '보류 제외',
  skipped_scan: '첨부·백신 검증 미통과 — 차단 (fail-closed)',
  not_in_feed: '허브 피드에 없음',
  unmatched: '규칙 매칭 없음',
  failed: '실패 — 수동 확인',
  failed_pending_review: '실패 — 수동 확인 대기',
  invalid: '잘못된 기사',
};

function deskFeedSummaryLine(r) {
  if (!r || typeof r !== 'object') return '';
  const when = String(r.ran_at || '').replace('T', ' ').slice(0, 19);
  const bits = [
    `조회 ${nfmt(r.fetched || 0)}건`,
    `규칙 매칭 ${nfmt(r.matched || 0)}건`,
    r.mode === 'live' ? `등록대기 저장 ${nfmt(r.delivered || 0)}건` : `저장 예정 ${nfmt(r.would_deliver || 0)}건`,
    `확정 중복 ${nfmt(r.skipped_dup || 0)}건`,
    `중복 후보 ${nfmt(r.title_dup_candidates || 0)}건`,
    `보류 제외 ${nfmt(r.skipped_hold || 0)}건`,
    `첨부·백신 차단 ${nfmt(r.skipped_scan || 0)}건`,
    `규칙 없음 ${nfmt(r.unmatched || 0)}건`,
    `실패 ${nfmt(r.failed || 0)}건`,
  ];
  if (r.mode === 'preview') bits.push('저장 0건');
  if (r.ack_failed) bits.push(`ack 실패 ${nfmt(r.ack_failed)}건(자동 재전송 안 함 · 수동 확인)`);
  return `<div class="desk-feed-summary"><b>${esc(when)}</b> · ${esc(bits.join(' · '))}</div>`;
}

function deskFeedItemsTable(r, csrf = '') {
  const items = (r && Array.isArray(r.items) ? r.items : []).filter((x) => x && x.action && x.action !== 'unmatched');
  if (!items.length) return '';
  const rows = items.slice(0, 20).map((it) => {
    const label = DESK_FEED_ACTION_LABEL[it.action] || it.action;
    const isWarn = it.action === 'title_dup_candidate' || String(it.action).startsWith('failed') || it.action === 'skipped_scan';
    const meta = [it.dedupe ? '사유: ' + it.dedupe : '', it.score !== undefined ? '유사도 ' + it.score : '', it.existing_article_id ? '기존 기사 #' + it.existing_article_id : '', it.article_id ? '저장 기사 #' + it.article_id : ''].filter(Boolean).join(' · ');
    // v15.39: 저장 예정 행마다 [1건 등록대기 시험] — 선택한 source_uid 딱 1건만 비공개 draft 로 저장(스위치 OFF 유지 · CSRF)
    const testBtn = it.action === 'deliver' && it.source_uid && csrf
      ? `<form method="post" action="/admin/desk/feed/test-one" class="desk-feed-one" onsubmit="return confirm('이 기사 1건만 등록대기(비공개)로 저장할까요?\\n자동 수신 스위치는 OFF 그대로이며 공개되지 않습니다.')"><input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="source_uid" value="${esc(it.source_uid)}"><button type="submit" class="btn-adm btn-adm-ghost btn-adm-sm desk-feed-one-btn" data-test-one="${esc(it.source_uid)}">1건 등록대기 시험</button></form>`
      : '';
    return `<tr data-feed-action="${esc(it.action)}"${it.source_uid ? ` data-source-uid="${esc(it.source_uid)}"` : ''}><td>${esc(String(it.title || '').slice(0, 80))}</td><td><span class="desk-feed-act${isWarn ? ' is-warn' : ''}">${esc(label)}</span>${meta ? `<div class="desk-feed-meta">${esc(meta)}</div>` : ''}${testBtn}</td></tr>`;
  }).join('');
  return `<table class="desk-feed-table" aria-label="자동 수신 미리보기 결과"><thead><tr><th scope="col">기사 제목</th><th scope="col">판정</th></tr></thead><tbody>${rows}</tbody></table>`;
}

// v15.39: 마지막 [1건 등록대기 시험] 결과 한 줄 — 저장 기사 번호·중복 차단·백신 차단 등
function deskFeedTestOneLine(t) {
  if (!t || typeof t !== 'object') return '';
  const when = String(t.ran_at || '').replace('T', ' ').slice(0, 19);
  const label = DESK_FEED_ACTION_LABEL[t.action] || t.action || '-';
  const bits = [];
  if (t.title) bits.push(String(t.title).slice(0, 80));
  bits.push(label);
  if (t.article_id) bits.push('저장 기사 #' + t.article_id + ' (등록대기 · 비공개)');
  if (t.existing_article_id) bits.push('기존 기사 #' + t.existing_article_id);
  if (t.source_uid) bits.push('source_uid ' + t.source_uid);
  if (t.acked) bits.push('허브 보고 완료(시험 플래그)');
  if (t.ack_failed) bits.push('허브 보고 실패(자동 재전송 안 함 · 수동 확인)');
  return `<div class="desk-feed-summary"><b>${esc(when)}</b> · ${esc(bits.join(' · '))}${t.message ? `<div class="desk-feed-meta">${esc(t.message)}</div>` : ''}</div>`;
}

function deskFeedPanel({ csrf, feed }) {
  const f = feed || { enabled: false, dryRun: true, configured: false, slug: '', last: null, preview: null, counts: {} };
  const on = !!f.enabled;
  const c = f.counts || {};
  const linkLine = f.configured
    ? `온조 중앙 허브 연결 설정 확인됨${f.slug ? ` (${esc(f.slug)})` : ''}`
    : '온조 중앙 허브 연결 설정(ONJO_HUB_URL · ONJO_ENTITLEMENTS_TOKEN · ONJO_TENANT_SLUG)이 아직 없습니다.';
  const toggleLabel = on ? '자동 수신 실연동 끄기 (OFF)' : '자동 수신 실연동 켜기 (ON)';
  const toggleConfirm = on ? '' : ' onsubmit="return confirm(\'자동 수신 실연동을 ON으로 켭니다. 매핑 규칙에 맞는 새 기사가 등록대기(draft)로 저장됩니다. 계속할까요?\')"';
  const previewBlock = f.preview ? `
      <div class="desk-feed-result" id="deskFeedPreviewResult">
        <div class="desk-feed-reshead">최근 미리보기 시험 결과 <span class="desk-feed-dry">dry-run · 저장 0건 · ack 0건</span></div>
        ${deskFeedSummaryLine(f.preview)}
        ${Number(f.preview.title_dup_candidates || 0) > 0 ? `<div class="desk-feed-warn">⚠ 중복 후보 ${nfmt(f.preview.title_dup_candidates)}건은 제목만 유사한 건이라 확정 중복이 아닙니다. 자동 저장하지 않았으니 수동으로 확인해 주세요.</div>` : ''}
        ${deskFeedItemsTable(f.preview, csrf)}
      </div>` : '';
  const testOneBlock = f.testOne ? `
      <div class="desk-feed-result" id="deskFeedTestOneResult">
        <div class="desk-feed-reshead">마지막 1건 등록대기 시험 <span class="desk-feed-dry">단건 · 비공개 draft · 자동 수신 스위치 OFF 유지</span></div>
        ${deskFeedTestOneLine(f.testOne)}
      </div>` : '';
  const lastBlock = f.last ? `
      <div class="desk-feed-result" id="deskFeedLastResult">
        <div class="desk-feed-reshead">마지막 자동 수신 실행 기록</div>
        ${deskFeedSummaryLine(f.last)}
        ${f.last.ack_failed ? `<div class="desk-feed-warn">⚠ 허브 보고(ack) ${nfmt(f.last.ack_failed)}건이 실패해 확인 대기 상태입니다. 자동으로 다시 보내지 않습니다.</div>` : ''}
      </div>` : '';
  return `
  <div class="desk-feed" id="deskFeed" data-enabled="${on ? '1' : '0'}" data-dry-run="${on ? '0' : '1'}">
    <div class="desk-feed-head">
      <strong>중앙 허브 자동 수신 <span class="desk-feed-state ${on ? 'is-on' : 'is-off'}">${on ? 'ON — 실연동 (등록대기 저장)' : 'OFF — 미리보기 전용 (기본값)'}</span></strong>
      <p>기본값은 <b>OFF</b>입니다. OFF에서는 아래 <b>[미리보기 시험 (1회 조회, 저장 0건)]</b>만 동작하며 기사를 저장하지 않습니다. ON으로 켜면 onjo.kr 중앙 기사방에서 조건에 맞는 기사를 주기적으로 받아 매칭 규칙의 카테고리·담당 기자로 <b>등록대기(draft)</b>에만 저장합니다(즉시 공개 금지 · 사이트별 개별 스위치).</p>
      <p class="desk-feed-conn">${linkLine}</p>
      <div class="desk-feed-btns">
        <form method="post" action="/admin/desk/feed/preview"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-primary btn-adm-sm" id="deskFeedPreview">미리보기 시험 (1회 조회, 저장 0건)</button></form>
        <form method="post" action="/admin/desk/feed/toggle"${toggleConfirm}><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-ghost btn-adm-sm" id="deskFeedToggle">${esc(toggleLabel)}</button></form>
      </div>
      <div class="desk-feed-counts">누적 기록 — 등록대기 저장 <b>${nfmt(c.delivered || 0)}</b> · 확정 중복 <b>${nfmt(c.skipped_dup || 0)}</b> · 중복 후보 <b>${nfmt(c.candidate || 0)}</b> · 보류 제외 <b>${nfmt(c.skipped_hold || 0)}</b> · 실패 <b>${nfmt(c.failed || 0)}</b> · 허브 보고 완료 <b>${nfmt(c.acked || 0)}</b></div>
      ${lastBlock}
      ${testOneBlock}
      ${previewBlock}
    </div>
  </div>`;
}

// v15.33: ‘기사 자동 수신 설정’ 매핑 UI — 왼쪽(받을 조건) → 오른쪽(내 신문사 카테고리·담당 기자)
function deskSubscriptionsPanel({ csrf, desk, feed }) {
  const d = desk || { rules: [], count: 0, activeCount: 0, categories: [], reporters: [], regions: [], orgTypes: [], topics: [] };
  const rules = d.rules || [];
  const regionOpts = ['<option value="">전 지역</option>'].concat((d.regions || []).map((r) => `<option value="${esc(r)}">${esc(r)}</option>`)).join('');
  const catOpts = ['<option value="">선택 안 함</option>'].concat((d.categories || []).map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`)).join('');
  const repOpts = ['<option value="">선택 안 함</option>'].concat((d.reporters || []).map((u) => `<option value="${esc(u.id)}">${esc(u.label)}</option>`)).join('');
  const orgBoxes = (d.orgTypes || []).map((t) => `<label class="desk-subs-chip"><input type="checkbox" name="org_types" value="${esc(t)}"> <span>${esc(t)}</span></label>`).join('');
  const topicBoxes = (d.topics || []).map((t) => `<label class="desk-subs-chip"><input type="checkbox" name="topic_tags" value="${esc(t)}"> <span>${esc(t)}</span></label>`).join('');

  const rowsHtml = rules.length ? rules.map((r) => {
    const cond = [
      r.region_primary ? (r.region_secondary ? `${r.region_primary} · ${r.region_secondary}` : r.region_primary) : '전 지역',
      (r.org_types && r.org_types.length) ? r.org_types.join(' · ') : '전체 기관 유형',
      (r.topic_tags && r.topic_tags.length) ? r.topic_tags.join(' · ') : '전체 분야',
      r.include_subsidiary ? '산하기관 포함' : '산하기관 제외',
    ];
    const chips = cond.map((c, i) => `<span class="desk-subs-tag${i === 0 ? ' is-region' : ''}">${esc(c)}</span>`).join('');
    return `<tr data-sub-id="${esc(r.id)}">
      <td class="desk-subs-cond"><div class="desk-subs-tags">${chips}</div>
        <div class="desk-subs-preview"><b>미리보기(dry-run)</b> ${esc(r.summary)}</div></td>
      <td>${r.category_label ? esc(r.category_label) : '<span class="desk-subs-none">미지정</span>'}</td>
      <td>${r.reporter_label ? esc(r.reporter_label) : '<span class="desk-subs-none">미지정</span>'}</td>
      <td><span class="desk-subs-state ${r.active ? 'is-on' : 'is-off'}">${r.active ? '활성 ON' : '꺼짐'}</span></td>
      <td class="desk-subs-actions">
        <form method="post" action="/admin/desk/subscriptions/${esc(r.id)}/toggle"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-ghost btn-adm-sm">${r.active ? '끄기' : '켜기'}</button></form>
        <form method="post" action="/admin/desk/subscriptions/${esc(r.id)}/delete" onsubmit="return confirm('이 수신 규칙을 삭제할까요?')"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-ghost btn-adm-sm desk-subs-del">삭제</button></form>
      </td>
    </tr>`;
  }).join('') : `<tr><td colspan="5" class="desk-subs-empty">아직 저장된 수신 규칙이 없습니다. 아래 <b>+ 새 수신 규칙 만들기</b>에서 첫 규칙을 만들어 보세요.<br><small>예: 충남 · 정부·지자체 · 문화·관광 · 산하기관 포함 → 우리 카테고리 ‘문화 &gt; 여행’ · 담당 기자 선택</small></td></tr>`;

  return `
  <style>
    .desk-subs{margin:0 0 14px;display:flex;flex-direction:column;gap:12px}
    .desk-subs-note{padding:13px 16px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc}
    .desk-subs-note strong{display:block;font-size:14.5px;color:#0f172a;margin-bottom:4px}
    .desk-subs-note p{margin:4px 0 0;font-size:12.5px;line-height:1.7;color:#475569;word-break:keep-all}
    .desk-subs-dry{margin-top:6px !important;padding:7px 10px;border-radius:8px;background:#fff7ed;color:#9a3412 !important;border:1px solid #fed7aa}
    .desk-subs-summary{font-size:13px;color:#334155}.desk-subs-summary b{color:#0f172a}
    .desk-subs-table{width:100%;border-collapse:collapse;font-size:13px}
    .desk-subs-table th{text-align:left;padding:9px 10px;background:#f1f5f9;color:#475569;font-weight:700;border-bottom:1px solid #e2e8f0;white-space:nowrap}
    .desk-subs-table td{padding:10px;border-bottom:1px solid #eef2f6;vertical-align:top}
    .desk-subs-tags{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:5px}
    .desk-subs-tag{display:inline-block;padding:2px 8px;border-radius:999px;background:#eaf0fb;color:#1e3a8a;font-size:11.5px;font-weight:700}
    .desk-subs-tag.is-region{background:#10214b;color:#fff}
    .desk-subs-preview{font-size:12px;color:#64748b;line-height:1.55;word-break:keep-all}
    .desk-subs-preview b{color:#b45309;font-weight:700;margin-right:4px}
    .desk-subs-none{color:#94a3b8;font-size:12px}
    .desk-subs-state{display:inline-block;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:800;white-space:nowrap}
    .desk-subs-state.is-on{background:#dcfce7;color:#166534}.desk-subs-state.is-off{background:#f1f5f9;color:#64748b}
    .desk-subs-actions{white-space:nowrap}.desk-subs-actions form{display:inline-block;margin:0 0 0 4px}
    .desk-subs-del{color:#b91c1c !important;border-color:#fecaca !important}
    .desk-subs-empty{text-align:center;color:#64748b;padding:22px 12px !important;line-height:1.7}
    .desk-subs-add{border:1px solid #cbd5e1;border-radius:12px;background:#fff;overflow:hidden}
    .desk-subs-add>summary{cursor:pointer;padding:12px 16px;font-size:14px;font-weight:800;color:#0f172a;background:#f8fafc;list-style:none}
    .desk-subs-add>summary::-webkit-details-marker{display:none}
    .desk-subs-form{padding:14px 16px;display:flex;flex-direction:column;gap:12px}
    .desk-subs-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,0.85fr);gap:16px}
    .desk-subs-col{border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:9px;min-width:0}
    .desk-subs-col h4{margin:0 0 2px;font-size:12.5px;letter-spacing:.04em;color:#64748b}
    .desk-subs-col.is-left h4{color:#10214b}.desk-subs-col.is-right h4{color:#b45309}
    .desk-subs-col label.desk-subs-field{display:flex;flex-direction:column;gap:4px;font-size:12.5px;font-weight:700;color:#334155}
    .desk-subs-col select,.desk-subs-col input[type=text]{width:100%;height:36px;padding:0 9px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;font-size:13.5px;color:#0f172a}
    .desk-subs-col fieldset{border:0;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:5px}
    .desk-subs-col legend{padding:0;margin-bottom:4px;font-size:12.5px;font-weight:700;color:#334155}
    .desk-subs-chip{display:inline-flex;align-items:center;gap:4px;height:30px;padding:0 9px;border:1px solid #cbd5e1;border-radius:999px;background:#fff;font-size:12px;font-weight:700;color:#334155;cursor:pointer;white-space:nowrap}
    .desk-subs-chip input{accent-color:#10214b}
    .desk-subs-check{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:#334155;cursor:pointer}
    .desk-subs-check small{font-weight:500;color:#64748b}
    .desk-subs-check input{accent-color:#10214b;width:15px;height:15px}
    .desk-subs-form-foot{display:flex;justify-content:flex-end;gap:8px}
    .desk-feed{border:1px solid #e2e8f0;border-radius:12px;background:#fff;padding:14px 16px}
    .desk-feed-head strong{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14.5px;color:#0f172a}
    .desk-feed-state{display:inline-block;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:800;white-space:nowrap}
    .desk-feed-state.is-off{background:#fff7ed;color:#9a3412}.desk-feed-state.is-on{background:#dcfce7;color:#166534}
    .desk-feed-head p{margin:6px 0 0;font-size:12.5px;line-height:1.7;color:#475569;word-break:keep-all}
    .desk-feed-conn{margin-top:4px !important;font-size:12px;color:#64748b}
    .desk-feed-btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
    .desk-feed-btns form{display:inline-block;margin:0}
    .desk-feed-counts{margin-top:10px;font-size:12.5px;color:#334155}.desk-feed-counts b{color:#0f172a}
    .desk-feed-result{margin-top:10px;border-top:1px dashed #e2e8f0;padding-top:10px}
    .desk-feed-reshead{font-size:12.5px;font-weight:800;color:#0f172a;margin-bottom:4px}
    .desk-feed-dry{font-weight:700;color:#9a3412;margin-left:4px}
    .desk-feed-summary{font-size:12.5px;color:#334155;line-height:1.6;word-break:keep-all}
    .desk-feed-summary b{color:#0f172a}
    .desk-feed-warn{margin-top:6px;padding:7px 10px;border-radius:8px;background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;font-size:12px;line-height:1.6}
    .desk-feed-table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:8px}
    .desk-feed-table th{text-align:left;padding:6px 8px;background:#f1f5f9;color:#475569;border-bottom:1px solid #e2e8f0}
    .desk-feed-table td{padding:6px 8px;border-bottom:1px solid #eef2f6;vertical-align:top}
    .desk-feed-act{display:inline-block;padding:1px 7px;border-radius:999px;background:#eaf0fb;color:#1e3a8a;font-size:11.5px;font-weight:700}
    .desk-feed-act.is-warn{background:#fef3c7;color:#92400e}
    .desk-feed-meta{font-size:11px;color:#64748b;margin-top:2px}
    .desk-feed-one{margin:6px 0 0}
    .desk-feed-one-btn{font-size:12px !important;padding:5px 10px !important}
    @media(max-width:760px){.desk-subs-grid{grid-template-columns:1fr}.desk-subs-table{display:block;overflow-x:auto}.desk-feed-table{display:block;overflow-x:auto}}
  </style>
  <div class="desk-subs" id="deskSubscriptions" data-dry-run="${feed && feed.enabled ? '0' : '1'}">
    ${deskFeedPanel({ csrf, feed })}
    <div class="desk-subs-note">
      <strong>기사 자동 수신 매핑</strong>
      <p>왼쪽 <b>받을 조건</b>(지역 광역→하위 · 기관 유형 5종 · 분야 태그 · 산하기관 포함)과 오른쪽 <b>내 신문사 꽂을 자리</b>(우리 카테고리 · 담당 기자)를 짝지어 저장해 두면, 조건에 맞는 온조 기사방 기사가 이 신문사 메뉴와 담당 기자로 이어집니다.</p>
      <p class="desk-subs-dry">현재 단계: 매핑 저장 · 조회 · 미리보기(dry-run) 완성. 자동 수신 실연동은 기본 OFF이며, OFF인 동안에는 기존 온조 데스크 자동 송고와 이중으로 겹치지 않습니다. ON으로 켜면 새 기사는 등록대기(draft)로만 저장됩니다.</p>
    </div>
    <div class="desk-subs-summary">저장된 수신 규칙 <b>${nfmt(d.count || rules.length)}</b>개 · 활성 <b>${nfmt(d.activeCount || 0)}</b>개</div>
    <table class="desk-subs-table" aria-label="기사 자동 수신 규칙">
      <thead><tr><th scope="col">받을 조건 (지역 · 기관 유형 · 분야)</th><th scope="col">우리 카테고리</th><th scope="col">담당 기자</th><th scope="col">상태</th><th scope="col">관리</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <details class="desk-subs-add" open>
      <summary>+ 새 수신 규칙 만들기</summary>
      <form class="desk-subs-form" method="post" action="/admin/desk/subscriptions/save" id="deskSubscriptionForm">
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        <div class="desk-subs-grid">
          <div class="desk-subs-col is-left">
            <h4>왼쪽 · 받을 조건</h4>
            <label class="desk-subs-field">지역 (광역)
              <select name="region_primary" id="deskRegionPrimary">${regionOpts}</select>
            </label>
            <label class="desk-subs-field">하위 지역 (선택 · 시·군·구/부처명)
              <input type="text" name="region_secondary" maxlength="80" placeholder="예: 천안시 · 문화체육관광부">
            </label>
            <fieldset><legend>기관 유형 5종 (선택 안 하면 전체)</legend>${orgBoxes}</fieldset>
            <fieldset><legend>분야 태그 (선택 안 하면 전체)</legend>${topicBoxes}</fieldset>
            <label class="desk-subs-check"><input type="checkbox" name="include_subsidiary" value="1" checked> 산하기관 포함 <small>충남도처럼 산하기관 자료까지 묶어 보내는 경우</small></label>
          </div>
          <div class="desk-subs-col is-right">
            <h4>오른쪽 · 내 신문사 꽂을 자리</h4>
            <label class="desk-subs-field">우리 카테고리
              <select name="category_id" id="deskCategoryId">${catOpts}</select>
            </label>
            <label class="desk-subs-field">담당 기자
              <select name="reporter_user_id" id="deskReporterId">${repOpts}</select>
            </label>
            <label class="desk-subs-check"><input type="checkbox" name="active" value="1" checked> 활성 (저장하자마자 켜 둠)</label>
          </div>
        </div>
        <div class="desk-subs-form-foot"><button type="submit" class="btn-adm btn-adm-primary" id="deskSubscriptionSave">규칙 저장</button></div>
      </form>
    </details>
  </div>`;
}

export function modulePage({ settings, user, csrf, query, entitlements, moduleKey, deskSubscriptions, hubFeed }) {
  const info = ENTITLEMENT_MODULE_PAGES[moduleKey];
  if (!info) return '';
  const ent = entitlements || entitlementsOf(user);
  const lim = (ent && ent.limits) || {};
  const fmtLimit = (v, unit) => (v === null || v === undefined ? '확인 중' : `${nfmt(v)}${unit}`);
  const aiLimit = fmtLimit(lim.ai_monthly_limit, '건');
  const storageLimit = fmtLimit(lim.storage_limit_gb, 'GB');
  const entName = ent && ent.name ? String(ent.name) : '';
  const entSlug = ent && ent.slug ? String(ent.slug) : '';
  const isDesk = moduleKey === 'desk';
  const deskHtml = isDesk ? deskSubscriptionsPanel({ csrf, desk: deskSubscriptions, feed: hubFeed }) : `
    <div style="margin:0 0 12px;padding:14px 16px;border:1px dashed #cbd5e1;border-radius:12px;background:#f8fafc">
      <strong style="display:block;font-size:14px;color:#0f172a">연동 준비 중</strong>
      <p class="adm-hint" style="margin:6px 0 0">아직 실행 화면은 연결되지 않았습니다. 추후 온조 엔진·3축 분류와 연결되면 이곳에서 바로 사용할 수 있습니다.</p>
      <ul style="margin:8px 0 0;padding-left:18px;font-size:12.5px;color:#475569;line-height:1.8">${info.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
    </div>`;
  const body = `
  <section class="adm-card" id="moduleStudio" data-module="${esc(info.key)}" data-module-state="on">
    <header class="adm-card-head"><h2>${esc(info.title)}</h2><span class="plan-badge">권한 ON</span></header>
    <p class="adm-hint" style="font-size:13.5px;color:#334155;line-height:1.7;margin:0 0 12px">${esc(info.summary)}</p>
    ${deskHtml}
    <dl class="kv">
      <dt>구독 권한</dt><dd>ON — 온조 본사 마스터 스위치 확인됨</dd>
      <dt>AI 월 한도</dt><dd>${esc(aiLimit)}</dd>
      <dt>저장 용량</dt><dd>${esc(storageLimit)}</dd>
      <dt>고객사</dt><dd>${esc(entName || settings.site_name || '')}${entSlug ? ` (${esc(entSlug)})` : ''}</dd>
    </dl>
  </section>`;
  return adminShell({ settings, user, csrf, title: info.title, active: info.key === 'banner' ? 'bannerStudio' : (info.key === 'cut' ? 'cutStudio' : 'desk'), body, query });
}

// v15.18: 구독 일시정지(suspended) 안내 — admin·reporter 전용 잠금 화면(로그아웃은 허용). hq(본사)는 이 화면을 보지 않는다.
export function suspendedPage({ settings, user, csrf }) {
  const siteName = (settings && settings.site_name) || '관리자';
  const style = adminPaletteStyle(settings || {});
  const who = user && (user.displayName || user.username) ? String(user.displayName || user.username) : '';
  return `<!doctype html>
<html lang="ko" style="${style}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>이용 일시정지 · ${esc(siteName)} 관리자</title>
<link rel="stylesheet" href="/assets/admin.css?v=43">
<style>
  .adm-susp-wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 28px 16px; background: #f1f5f9; }
  .adm-susp-card { width: 100%; max-width: 460px; background: #fff; border: 1px solid #e2e8f0; border-radius: 18px; padding: 34px 28px; text-align: center; box-shadow: 0 18px 40px rgba(15,23,42,.10); }
  .adm-susp-mark { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #fef2f2; color: #b91c1c; font-size: 12px; font-weight: 700; }
  .adm-susp-card h1 { margin: 14px 0 8px; font-size: 21px; line-height: 1.4; color: #0f172a; }
  .adm-susp-card p { margin: 6px 0; font-size: 14px; color: #475569; line-height: 1.7; }
  .adm-susp-card strong { color: #0f172a; }
  .adm-susp-foot { margin-top: 22px; display: flex; flex-direction: column; gap: 10px; align-items: center; }
  .adm-susp-foot .btn-adm { min-width: 140px; }
  .adm-susp-who { font-size: 12px; color: #94a3b8; }
</style>
</head>
<body class="adm-body">
<main class="adm-susp-wrap">
  <div class="adm-susp-card" id="suspendedNotice">
    <span class="adm-susp-mark">일시정지</span>
    <h1>이용 일시정지 — 온조 본사 문의</h1>
    <p><strong>${esc(siteName)}</strong> 관리자 이용이 현재 일시정지 상태입니다.</p>
    <p>자세한 내용은 <strong>온조 본사</strong>에 문의해 주세요.</p>
    <div class="adm-susp-foot">
      <a class="btn-adm btn-adm-ghost" href="/">사이트 보기</a>
      <form method="post" action="/admin/logout"><input type="hidden" name="_csrf" value="${esc(csrf || '')}"><button type="submit" class="btn-adm btn-adm-ghost">로그아웃</button></form>
      ${who ? `<span class="adm-susp-who">${esc(who)}</span>` : ''}
    </div>
  </div>
</main>
</body>
</html>`;
}

/* ---------------------------------- login ---------------------------------- */

export function loginPage({ settings, error = '', username = '' }) {
  const siteName = settings.site_name || '관리자';
  const type = SITE_TYPES[settings.site_type] ? settings.site_type : 'classic';
  return `<!doctype html>
<html lang="ko" style="${loginPaletteStyle(settings)}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>관리자 로그인 · ${esc(siteName)}</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap">
<link rel="stylesheet" href="/assets/admin.css?v=43">
</head>
<body class="adm-login-body" data-type="${type}">
<div class="adm-login-wrap">
  <div class="adm-login-card">
    <div class="adm-login-head">
      ${settings.logo_url ? `<img src="${esc(settings.logo_url)}" alt="${esc(siteName)}" class="adm-login-logo">` : `<span class="adm-login-mark">${esc(Array.from(siteName)[0] || 'A')}</span>`}
      <strong class="adm-login-name">${esc(siteName)}</strong>
      <span class="adm-login-sub">기자 · 관리자 로그인</span>
    </div>
    <form method="post" action="/admin/login" class="adm-login-form">
      ${error ? `<div class="adm-flash is-err">${esc(error)}</div>` : ''}
      <label class="adm-field"><span>아이디</span><input type="text" name="username" value="${esc(username)}" autocomplete="username" required autofocus></label>
      <label class="adm-field"><span>비밀번호</span>${pwWrap('<input type="password" name="password" autocomplete="current-password" required>')}</label>
      <button type="submit" class="btn-adm btn-adm-primary btn-adm-lg btn-adm-block">로그인</button>
    </form>
    <p class="adm-login-foot"><a href="/signup">회원가입 (일반독자) →</a> · <a href="/">← ${esc(siteName)} 홈으로</a></p>
  </div>
  <p class="adm-login-copy">© ${new Date().getUTCFullYear()} ${esc(siteName)} · 관리자 시스템</p>
</div>
<script src="/assets/admin.js?v=27" defer></script>
</body>
</html>`;
}

/* ---------------------------------- v14.55 회원가입 (일반독자) ---------------------------------- */

export function signupPage({ settings, error = '', values = {} }) {
  const siteName = settings.site_name || '관리자';
  const type = SITE_TYPES[settings.site_type] ? settings.site_type : 'classic';
  const v = values || {};
  return `<!doctype html>
<html lang="ko" style="${loginPaletteStyle(settings)}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>회원가입 · ${esc(siteName)}</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap">
<link rel="stylesheet" href="/assets/admin.css?v=43">
</head>
<body class="adm-login-body" data-type="${type}">
<div class="adm-login-wrap">
  <div class="adm-login-card">
    <div class="adm-login-head">
      ${settings.logo_url ? `<img src="${esc(settings.logo_url)}" alt="${esc(siteName)}" class="adm-login-logo">` : `<span class="adm-login-mark">${esc(Array.from(siteName)[0] || 'A')}</span>`}
      <strong class="adm-login-name">${esc(siteName)}</strong>
      <span class="adm-login-sub">일반독자 회원가입</span>
    </div>
    <form method="post" action="/signup" class="adm-login-form" autocomplete="off">
      ${error ? `<div class="adm-flash is-err">${esc(error)}</div>` : ''}
      <input type="text" name="website" value="" tabindex="-1" autocomplete="off" style="display:none" aria-hidden="true">
      <label class="adm-field"><span>아이디 <small>영문 소문자·숫자·밑줄(_) 4~20자</small></span><input type="text" name="username" value="${esc(v.username || '')}" maxlength="20" minlength="4" required autofocus autocomplete="username"></label>
      <label class="adm-field"><span>이름 <small>댓글에 표시됩니다 (2~20자)</small></span><input type="text" name="display_name" value="${esc(v.displayName || '')}" maxlength="20" minlength="2" required autocomplete="nickname"></label>
      <label class="adm-field"><span>이메일 <small>(선택)</small></span><input type="email" name="email" value="${esc(v.email || '')}" maxlength="80" autocomplete="email"></label>
      <label class="adm-field"><span>비밀번호 <small>6자 이상</small></span>${pwWrap('<input type="password" name="password" minlength="6" required autocomplete="new-password">')}</label>
      <label class="adm-field"><span>비밀번호 확인</span>${pwWrap('<input type="password" name="password_confirm" minlength="6" required autocomplete="new-password">')}</label>
      <button type="submit" class="btn-adm btn-adm-primary btn-adm-lg btn-adm-block">회원가입</button>
    </form>
    <p class="adm-login-foot"><a href="/admin/login">이미 계정이 있으면 로그인 →</a> · <a href="/">← ${esc(siteName)} 홈으로</a></p>
  </div>
  <p class="adm-login-copy">© ${new Date().getUTCFullYear()} ${esc(siteName)} · 일반독자 회원가입</p>
</div>
<script src="/assets/admin.js?v=27" defer></script>
</body>
</html>`;
}

/* ---------------------------------- dashboard ---------------------------------- */

export function storageBar(settings, storage) {
  if(!storage)return `<p class="adm-hint">정확한 사용량 조회는 필요한 경우에만 실행합니다.</p>`;
  const limit = planLimitBytes(settings.plan);
  const pct = Math.min(100, (storage.totalBytes / limit) * 100);
  const pctLabel = pct < 0.01 ? '<0.01' : pct.toFixed(2);
  return `<div class="storage">
    <div class="storage-head"><span>저장 용량</span><strong>${esc(formatBytes(storage.totalBytes))} <em>/ ${esc(settings.plan)} (${esc(formatBytes(limit))})</em></strong></div>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct.toFixed(2)}"><i style="width:${Math.max(pct, 0.6).toFixed(2)}%"></i></div>
    <div class="storage-meta"><span>업로드 ${esc(formatBytes(storage.uploadsBytes))} · ${nfmt(storage.uploadFiles)}개 파일</span><span>DB ${esc(formatBytes(storage.dbBytes))}</span><span>사용률 ${pctLabel}%</span></div>
  </div>`;
}

// v14.91: 대시보드 ‘저장 용량 · 요금 플랜’ 카드 안의 슬림 사용량 막대(높이 7px).
//   사용량은 서버가 가볍게 구한 값(DB 파일 크기 statSync · 설정값 storage_used_gb)만 받는다(28만 건/R2 전수 스캔 없음).
//   예: ‘19.8GB / 50GB (40%)’ · 80% 이상이면 주황·빨강 강조 + ‘용량 주의’ 배지.
export function storageMeter(settings, usage) {
  if (!usage) return '';
  const limit = planLimitBytes(settings && settings.plan);
  const total = Math.max(0, Number(usage.totalBytes) || 0);
  const pct = limit > 0 ? Math.min(100, (total / limit) * 100) : 0;
  const sizeText = (n) => {
    if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)}GB`;
    if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(0)}MB`;
    return `${Math.max(0, Math.round(n / 1024))}KB`;
  };
  const limitText = limit % (1024 ** 3) === 0 ? `${limit / 1024 ** 3}GB` : formatBytes(limit);
  const pctLabel = pct >= 10 ? `${pct.toFixed(0)}%` : `${pct.toFixed(1)}%`;
  const high = pct >= 80;
  return `<div class="storage-meter${high ? ' is-high' : ''}" data-used-bytes="${total}" data-limit-bytes="${limit}" data-percent="${pct.toFixed(1)}">
    <div class="storage-meter-head"><span class="storage-meter-num">${esc(sizeText(total))} <em>/ ${esc(limitText)} (${esc(pctLabel)})</em></span>${high ? '<span class="storage-meter-warn">용량 주의</span>' : ''}</div>
    <div class="storage-meter-bar" role="progressbar" aria-label="저장 용량 사용률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct.toFixed(1)}"><i style="width:${Math.max(pct, 0.8).toFixed(1)}%"></i></div>
    ${usage.note ? `<p class="storage-meter-src">${esc(usage.note)}</p>` : ''}
  </div>`;
}

// 대시보드 맨 위 ‘이번 달 AI 기사 사용량 / 월 한도 / 잔여 건수’ 상태 카드.
// 한도·사용량 값은 서버(routes/admin.mjs → ai.mjs getAiQuota)에서만 계산해 숫자만 넘겨 받는다.
export function aiQuotaCard(aiQuota) {
  const used = Math.max(0, Number(aiQuota && aiQuota.used) || 0);
  const month = String((aiQuota && aiQuota.month) || '');
  const mm = /^(\d{4})-(\d{2})$/.exec(month);
  const monthText = mm ? `${mm[1]}년 ${Number(mm[2])}월` : '';
  // v14.42: 본사(무제한) 매체 — 한도·잔여 없이 ‘이번 달 N건 사용 · 본사 무제한’으로 표시한다.
  if (aiQuota && aiQuota.unlimited) {
    return `<section class="adm-card ai-quota-card is-unlimited" id="aiQuotaCard" data-month="${esc(month)}" data-limit="unlimited" data-used="${used}" data-remaining="unlimited" data-unlimited="1">
    <div class="ai-quota-head">
      <h2>✨ AI 기사 작성 · 이번 달 한도</h2>
      <span class="ai-quota-month">${monthText ? `${esc(monthText)} · ` : ''}본사 무제한</span>
    </div>
    <div class="ai-quota-row">
      <div class="ai-quota-used"><strong>${nfmt(used)}</strong><span>건 사용 · 본사 무제한</span></div>
      <span class="ai-quota-pill is-unlimited">무제한</span>
    </div>
    <div class="ai-quota-meta"><span>이번 달 사용 <strong>${nfmt(used)}건</strong></span><span>월 한도 <strong>무제한</strong></span><span>잔여 <strong>무제한</strong></span></div>
    <div class="ai-quota-foot">
      <p class="adm-hint">본사 매체로 <strong>월 한도 없이</strong> AI 기사 작성을 사용할 수 있습니다. 사용한 건수는 이번 달 사용량에 계속 기록됩니다. <span class="ai-quota-source">본사 무제한</span></p>
      <a class="adm-link" href="/admin/articles/new">✨ AI 기사 작성하러 가기 →</a>
    </div>
  </section>`;
  }
  const limit = Math.max(1, Number(aiQuota && aiQuota.limit) || AI_ARTICLE_MONTHLY_LIMIT);
  const remaining = Math.max(0, Number(aiQuota?.remaining ?? (limit-used)));
  const pct = Math.min(100, (used / limit) * 100);
  const barW = used > 0 ? Math.max(pct, 1.5) : 0;
  const state = remaining === 0 ? 'is-empty' : (pct >= 80 ? 'is-low' : '');
  const synced = !!(aiQuota && aiQuota.source === 'license');
  return `<section class="adm-card ai-quota-card ${state}" id="aiQuotaCard" data-month="${esc(month)}" data-limit="${limit}" data-used="${used}" data-remaining="${remaining}">
    <div class="ai-quota-head">
      <h2>✨ AI 기사 작성 · 이번 달 한도</h2>
      <span class="ai-quota-month">${monthText ? `${esc(monthText)} · ` : ''}월 한도 ${nfmt(limit)}건</span>
    </div>
    <div class="ai-quota-row">
      <div class="ai-quota-used"><strong>${nfmt(used)}</strong><span>건 사용 / 월 한도 ${nfmt(limit)}건</span></div>
      <span class="ai-quota-pill">잔여 <strong>${nfmt(remaining)}</strong>건</span>
    </div>
    <div class="bar ai-quota-bar" role="progressbar" aria-label="AI 기사 작성 월 사용량" aria-valuemin="0" aria-valuemax="${limit}" aria-valuenow="${used}"><i style="width:${barW.toFixed(2)}%"></i></div>
    <div class="ai-quota-meta"><span>이번 달 사용 <strong>${nfmt(used)}건</strong></span><span>월 한도 <strong>${nfmt(limit)}건</strong></span><span>잔여 <strong>${nfmt(remaining)}건</strong></span></div>
    <div class="ai-quota-foot">
      <p class="adm-hint">매월 1일에 새로 시작합니다. AI 기사 작성이 <strong>성공한 만큼 1건씩</strong> 차감되고, 실패한 요청은 차감되지 않습니다. <span class="ai-quota-source">${synced ? '라이선스 서버 동기화' : aiQuota?.source==='license_unavailable' ? '라이선스 연결 필요 (AI 작성 중지)' : '서버 자체 집계'}</span></p>
      <a class="adm-link" href="/admin/articles/new">✨ AI 기사 작성하러 가기 →</a>
    </div>
  </section>`;
}

// 새 기사 작성 화면 맨 위 ‘✨ AI 기사 자동 작성’ 패널(접을 수 있는 콤팩트 카드).
// 버튼은 admin.js 가 POST /api/admin/ai-draft 를 호출(세션 + CSRF)해 폼에 자동으로 채운다.
function aiDraftPanel({ csrf, aiQuota, voiceReady = false }) {
  const unlimited = !!(aiQuota && aiQuota.unlimited);
  const used = Math.max(0, Number(aiQuota && aiQuota.used) || 0);
  const limit = Math.max(1, Number(aiQuota && aiQuota.limit) || AI_ARTICLE_MONTHLY_LIMIT);
  const remaining = unlimited ? 0 : Math.max(0, Number(aiQuota && aiQuota.remaining) || 0);
  const chips = AI_DRAFT_TYPES.map((t, i) => `<label class="ai-draft-chip"><input type="radio" name="ai_type" value="${esc(t.key)}"${i === 0 ? ' checked' : ''}><span>${esc(t.label)}</span></label>`).join('');
  return `<details class="adm-card ai-draft-card" id="aiDraftPanel" open data-csrf="${esc(csrf)}" data-endpoint="/api/admin/ai-draft" data-extract-endpoint="/admin/api/ai-extract-text" data-recent-endpoint="/admin/api/related-recent" data-voice-ready="${voiceReady ? '1' : '0'}">
    <summary class="ai-draft-summary">
      <span class="ai-draft-title">✨ AI 기사 자동 작성</span>
      <span class="ai-draft-quota${unlimited ? ' is-unlimited' : (remaining === 0 ? ' is-empty' : '')}" id="aiDraftQuota">${unlimited ? `이번 달 <strong>${nfmt(used)}</strong>건 사용 · 본사 무제한` : `이번 달 잔여 <strong>${nfmt(remaining)}</strong>건 <small>/ 한도 ${nfmt(limit)}건</small>`}</span>
    </summary>
    <div class="ai-draft-body">
      <div class="ai-file-picker" id="aiFilePicker">
        <input type="file" id="aiFileInput" class="ai-file-hidden" multiple accept=".txt,.md,.csv,.hwpx,.hwp,.docx,.pdf,.zip,.mp3,.m4a,.wav,.ogg,.webm,.aac,.flac">
        <input type="file" id="aiFolderInput" class="ai-file-hidden" webkitdirectory directory multiple>
        <button type="button" class="btn-adm btn-adm-ghost btn-adm-sm" id="aiFileBtn">📄 파일 찾기</button>
        <button type="button" class="btn-adm btn-adm-ghost btn-adm-sm" id="aiFolderBtn">📁 폴더 찾기</button>
        <span class="ai-voice-state ${voiceReady ? 'is-ok' : 'is-off'}" id="aiVoiceState" title="${voiceReady ? '녹음파일을 음성 전사 API 로 글로 바꿔 원문에 채웁니다' : '이 서버에는 음성 전사 API 키가 아직 연결되지 않았습니다'}">🎙 녹음파일 전사 ${voiceReady ? '사용 가능' : '미연결'}</span>
      </div>
      <ul class="ai-file-list" id="aiFileList" aria-live="polite"></ul>
      <label class="adm-field"><span>원문 <small>보도자료 · 메모 · 신년사 원문을 그대로 붙여넣으세요 — 파일·폴더를 찾아 불러오면 아래 칸에 채워집니다 (문서: txt·md·csv·hwpx·hwp·docx·pdf·zip · 녹음: mp3·m4a·wav·ogg·webm·aac·flac, 녹음파일 최대 25MB)</small></span>
        <textarea id="aiDraftSource" name="ai_source" rows="3" maxlength="${AI_SOURCE_MAX_CHARS}" placeholder="예: 보도자료 원문을 여기에 붙여넣으세요. 또는 위 [📄 파일 찾기]·[📁 폴더 찾기]로 문서·녹음파일을 불러오세요."></textarea></label>
      <div class="ai-draft-controls">
        <div class="ai-draft-types" role="radiogroup" aria-label="기사 유형">${chips}</div>
        <button type="button" class="btn-adm btn-adm-primary ai-draft-btn" id="aiDraftBtn">✨ AI 기사 작성</button>
      </div>
      <div class="ai-related-box" id="aiRelatedBox">
        <div class="ai-related-head">
          <strong>🔗 자사 최근 연관 기사</strong>
          <label class="ai-related-days"><span>기간</span><select id="aiRelatedDays" aria-label="연관 기사 조회 기간"><option value="90" selected>최근 90일</option><option value="180">최근 180일</option><option value="365">최근 365일</option><option value="all">전체</option></select></label>
          <button type="button" class="btn-adm btn-adm-ghost btn-adm-sm" id="aiRelatedBtn">🔍 자사 최근 연관 기사 찾기</button>
          <span class="ai-related-count" id="aiRelatedCount"></span>
        </div>
        <p class="adm-hint ai-related-hint">원문·제목을 10자 이상 입력하거나 붙여넣으면 약 0.8초 뒤 최근 90일 자사 기사에서 연관 기사를 자동으로 찾아 보여 줍니다. <strong>체크한 기사(최대 5건)</strong>만 AI 작성 맥락으로 넘기고, 저장할 때 하단 ‘관련기사’에도 자동 연결됩니다.</p>
        <p class="ai-related-status" id="aiRelatedStatus" role="status" aria-live="polite"></p>
        <ul class="ai-related-list" id="aiRelatedList" aria-live="polite"></ul>
      </div>
      <p class="adm-hint ai-draft-hint">온조 기본지침(제목 공백 포함 최대 27자 · 부제 1줄 최대 40자 · AI 핵심 한 줄 요약 · 기사체 본문 · 원문 팩트 엄수 · 임의 추정·날조 금지)으로 작성해 제목·부제·AI 요약·본문·태그·사진 설명(캡션)·사진 출처(기관명) 칸에 한 번에 자동으로 채웁니다. <strong>성공한 1건만</strong> 이번 달 한도에서 차감됩니다. · 파일에서 불러온 원문에 내용이 이미 있으면 <strong>확인=뒤에 이어 붙이기 / 취소=새 내용으로 교체</strong>를 묻습니다.</p>
      <p class="ai-draft-status" id="aiDraftStatus" role="status" aria-live="polite"></p>
      <div class="ai-related-refs" id="aiRelatedRefs" hidden></div>
    </div>
  </details>`;
}

export function dashboardPage({ settings, user, csrf, stats, storage, storageUsage = null, recent, query, aiQuota = null }) {
  const t = SITE_TYPES[settings.site_type] || SITE_TYPES.classic;
  // v14.55: 역할별 화면 — 온조 본사(hq)만 본사 전용 카드(저장 용량 측정·레이아웃 타입·자동화 API 키)를 본다.
  const role = normalizeRole(user && user.role);
  const isHq = role === 'hq';
  const isReporter = role === 'reporter';
  const canBan = canManageBanners(user);
  // v14.62: 모바일(≤720px) 대시보드 최근 기사 카드형 행 + 수정·출력/등록대기·삭제 바로가기 — 데스크톱 표는 그대로(버튼 칸은 CSS 로 숨김).
  const canPub = canPublishArticle(user);
  const recentActions = (a) => {
    const canEditRow = canPub || a.status !== 'published' || (role === 'reporter' && hasPerm(user, 'edit_published'));
    const statusForm = a.status === 'draft'
      ? `<form method="post" action="/admin/articles/bulk" data-confirm="이 기사를 출력하시겠습니까? 바로 공개됩니다."><input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="ids" value="${a.id}"><input type="hidden" name="back" value="/admin"><button type="submit" name="action" value="status:published" class="btn-adm btn-adm-xs btn-adm-primary">출력</button></form>`
      : `<form method="post" action="/admin/articles/bulk" data-confirm="${a.status === 'embargo' ? '이 기사의 엠바고 예약을 취소하고 출력대기로 내리시겠습니까?' : '이 기사를 출력대기로 내리시겠습니까? 공개 화면에서 사라집니다.'}"><input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="ids" value="${a.id}"><input type="hidden" name="back" value="/admin"><button type="submit" name="action" value="status:draft" class="btn-adm btn-adm-xs btn-adm-ghost">출력대기</button></form>`;
    const deleteForm = `<form method="post" action="/admin/articles/${a.id}/delete" data-confirm="이 기사를 삭제하시겠습니까? 삭제 후 복구할 수 없습니다."><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-xs btn-adm-danger">삭제</button></form>`;
    return `<td class="td-recent-actions">${canEditRow ? `<a class="btn-adm btn-adm-xs btn-adm-ghost" href="/admin/articles/${a.id}/edit">수정</a>` : ''}${canPub ? statusForm + deleteForm : ''}</td>`;
  };
  // v14.91: 상단 KPI 카드 5장을 누를 수 있는 링크로 — ‘전체 기사’(노출 중 포함) 하나로 합치고 각 목록으로 바로 간다.
  //   · 전체 기사(파란 강조) → /admin/articles · 부제에 ‘출력됨 N · 엠바고 해제 M’
  //   · 출력대기 카드는 기사가 있으면(counts.draft>0) 따로 강조 색·‘확인 필요’ 배지로 눈에 띄게 한다.
  //   · 라벨·숫자·보조문구 마크업은 그대로 두고 카드만 <a> 로 바꿔 기존 화면·테마(굿뉴스365 네이비·시사픽 하늘색)를 유지한다.
  const stat = (label, value, sub = '', cls = '', href = '/admin', badge = '') => `<a class="stat-card ${cls}" href="${esc(href)}"><span class="stat-label">${esc(label)}</span><strong class="stat-num">${value}</strong><span class="stat-sub">${sub}</span>${badge ? `<span class="stat-badge">${esc(badge)}</span>` : ''}</a>`;
  const quota = aiQuota || { month: kstMonthKey(), limit: settingMonthlyLimit(settings), used: 0, remaining: settingMonthlyLimit(settings), source: 'local' };
  const body = `
  ${aiQuotaCard(quota)}
  <div class="dash-mobile-bar"><a class="btn-adm btn-adm-primary" href="/admin/articles/new">＋ 새 기사 작성</a></div>
  <div class="stat-grid">
    ${stat('전체 기사', nfmt(stats.total), `${isReporter ? '내 기사 관리 · ' : ''}출력됨 ${nfmt(stats.published)} · 엠바고 해제 ${nfmt(stats.embargoReleased)}`, 'is-brand', '/admin/articles')}
    ${stat('출력대기', nfmt(stats.draft), '미공개 초안', stats.draft > 0 ? 'is-draft' : '', '/admin/articles?status=draft', stats.draft > 0 ? '확인 필요' : '')}
    ${stat('엠바고 예약', nfmt(stats.embargo), '예약 시각 도래 시 자동 노출', 'is-warn', '/admin/articles?status=embargo')}
    ${isReporter ? '' : stat('활성 배너', nfmt(stats.bannersOn), `전체 ${nfmt(stats.banners)}건`, '', '/admin/banners')}
    ${isReporter ? '' : stat('새 제보', nfmt(stats.reportsNew), '확인 대기 중', stats.reportsNew ? 'is-alert' : '', '/admin/reports')}
  </div>
  <div class="dash-grid">
    <section class="adm-card dash-recent-card">
      <header class="adm-card-head"><h2>최근 기사</h2><a class="adm-link" href="/admin/articles">전체 보기 →</a></header>
      ${recent.length ? `<div class="adm-table-wrap recent-table-wrap"><table class="adm-table recent-table">
        <thead><tr><th>번호</th><th>제목</th><th>상태</th><th>입력/예약</th><th>조회</th></tr></thead>
        <tbody>${recent.map((a) => {
          const sv = articleStatusView(a);
          return `<tr>
            <td class="td-num td-recent-id">${a.id}</td>
            <td class="td-title td-recent-title"><a href="/admin/articles/${a.id}/edit">${esc(truncate(a.title, 46))}</a><span class="td-sub">${esc(a.category_name || '미분류')} · ${esc(formatReporterName(a.reporter) || '기자 미지정')}</span></td>
            <td class="td-recent-status"><span class="badge badge-${sv.cls}">${sv.label}</span></td>
            <td class="td-time td-recent-time">${esc(fmtShort(a.status === 'embargo' ? a.embargo_at : a.published_at || a.created_at))}</td>
            <td class="td-num td-recent-views">${nfmt(a.views)}</td>
            ${recentActions(a)}
          </tr>`;
        }).join('')}</tbody>
      </table></div>` : `<div class="adm-empty">아직 등록된 기사가 없습니다. <a href="/admin/articles/new">첫 기사를 작성해 보세요.</a></div>`}
    </section>
    <aside class="dash-side">
      ${isReporter ? '' : `<section class="adm-card">
        <header class="adm-card-head"><h2>저장 용량 · 요금 플랜</h2><span class="plan-badge">${esc(settings.plan)}</span></header>
        ${isHq ? `${storage ? storageBar(settings, storage) : storageMeter(settings, storageUsage)}<p class="adm-hint"><a href="/admin/settings?measureStorage=1#plan">실제 저장 용량 조회</a></p>` : (storage ? storageBar(settings, storage) : `${storageMeter(settings, storageUsage)}<p class="adm-hint">현재 이용 플랜: ${esc(settings.plan)}</p>`)}
      </section>`}
      ${isHq ? `<section class="adm-card">
        <header class="adm-card-head"><h2>적용 중인 레이아웃</h2><a class="adm-link" href="/admin/settings#type">변경 →</a></header>
        <div class="type-summary"><span class="type-pill">타입 ${t.code}</span><strong>${esc(t.name)}</strong><p>${esc(t.desc)}</p></div>
      </section>` : ''}
      ${isHq ? `<section class="adm-card">
        <header class="adm-card-head"><h2>온조 자동화 API</h2><a class="adm-link" href="/admin/settings#api">키 관리 →</a></header>
        <dl class="kv">
          <dt>기사 송고</dt><dd><code>POST /api/onjo/articles</code></dd>
          <dt>사진·정정 교체</dt><dd><code>PATCH /api/onjo/articles/:id</code></dd>
          <dt>배너 등록</dt><dd><code>POST /api/onjo/banners</code></dd>
          <dt>인증</dt><dd><code>X-API-Key: ${esc((settings.api_key || '').slice(0, 12))}…</code></dd>
        </dl>
      </section>` : ''}
      <section class="adm-card">
        <header class="adm-card-head"><h2>빠른 작업</h2></header>
        <div class="quick-actions">
          <a class="btn-adm btn-adm-primary" href="/admin/articles/new">기사 작성</a>
          ${canBan ? '<a class="btn-adm btn-adm-ghost" href="/admin/banners/new">배너 등록</a>' : ''}
          ${isHq ? '<a class="btn-adm btn-adm-ghost" href="/admin/reports">제보 확인</a>' : ''}
          ${isReporter ? '' : '<a class="btn-adm btn-adm-ghost" href="/admin/settings">설정</a>'}
        </div>
      </section>
    </aside>
  </div>`;
  return adminShell({ settings, user, csrf, title: '대시보드', active: 'dash', body, query, reportsNew: stats.reportsNew });
}

/* ---------------------------------- articles list ---------------------------------- */

export function articlesPage({ settings, user, csrf, rows, total, page, totalPages, status, q, categories, query, counts, type = '', catId = null, fromDate = '', toDate = '' }) {
  // v14.55: 기자(reporter)는 즉시출력·삭제·일괄 작업 불가 — 해당 단추를 숨긴다(서버에서도 403).
  const canPub = canPublishArticle(user);
  // v14.34: 필터 조합 — 상태 탭 · 기사 유형(빠른 필터) · 카테고리 · 등록일 기간 · 검색어를 모두 유지한 링크를 만든다.
  const filterQs = (over = {}) => {
    const p = new URLSearchParams();
    const v = { status, type, cat: catId || '', from: fromDate, to: toDate, q, page: '', ...over };
    if (v.status) p.set('status', v.status);
    if (v.type) p.set('type', v.type);
    if (v.cat) p.set('cat', String(v.cat));
    if (v.from) p.set('from', v.from);
    if (v.to) p.set('to', v.to);
    if (v.q) p.set('q', v.q);
    if (v.page) p.set('page', String(v.page));
    const s = p.toString();
    return s ? `?${s}` : '';
  };
  const tab = (key, label, n) => `<a class="adm-tab${status === key ? ' is-active' : ''}" href="/admin/articles${filterQs({ status: key, page: '' })}">${esc(label)}${n != null ? ` <em>${nfmt(n)}</em>` : ''}</a>`;
  const typeChip = (key, label) => `<a class="adm-type-chip${type === key ? ' is-active' : ''}" href="/admin/articles${filterQs({ type: key, page: '' })}">${esc(label)}</a>`;
  // 카테고리 선택지(1차 메뉴 + 그 아래 2차 하위 메뉴)
  const catOptRows = [];
  for (const c of topCategories(categories || [])) {
    catOptRows.push({ c, depth: 0 });
    for (const k of (categories || []).filter((x) => x.parent_id != null && Number(x.parent_id) === Number(c.id))) catOptRows.push({ c: k, depth: 1 });
  }
  const catOptHtml = (sel) => catOptRows.map(({ c, depth }) => `<option value="${c.id}"${sel && Number(sel) === Number(c.id) ? ' selected' : ''}>${depth ? '└ ' : ''}${esc(c.name)}</option>`).join('');
  const hasFilter = !!(type || catId || fromDate || toDate || q);
  const pageUrl = (n) => `/admin/articles${filterQs({ page: n > 1 ? n : '' })}`;
  const listUrl = pageUrl(page);
  // v14.62: 행 바로가기 상태 전환 — 기존 일괄 작업 엔드포인트(/admin/articles/bulk)를 1건씩 재사용(관리자·본사 전용 가드 그대로).
  const rowStatusForm = (a) => {
    const isDraft = a.status === 'draft';
    const confirmMsg = isDraft ? '이 기사를 출력하시겠습니까? 바로 공개됩니다.' : (a.status === 'embargo' ? '이 기사의 엠바고 예약을 취소하고 출력대기로 내리시겠습니까?' : '이 기사를 출력대기로 내리시겠습니까? 공개 화면에서 사라집니다.');
    return `<form method="post" action="/admin/articles/bulk" class="art-act-status" data-confirm="${confirmMsg}"><input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="ids" value="${a.id}"><input type="hidden" name="back" value="${esc(listUrl)}"><button type="submit" name="action" value="${isDraft ? 'status:published' : 'status:draft'}" class="btn-adm btn-adm-xs ${isDraft ? 'btn-adm-primary' : 'btn-adm-ghost'}">${isDraft ? '출력' : '출력대기'}</button></form>`;
  };
  // v14.69: 기사관리 한 줄 표 — 입력·수정·발행 시간 3종을 한국시간(YYYY-MM-DD HH:mm)으로 고정 표시한다.
  //   데스크톱은 전체 날짜, 좁은 화면(카드형)은 월일 HH:mm 짧은 표기를 쓴다(.tm-full / .tm-short).
  // v14.88: 데스크톱은 2줄 컴팩트(.tm-cmp — 위 `12-31` · 아래 `23:39`)로 좁혀 아낀 폭을 제목 칸에 몰아준다.
  //   전체 연도가 든 시각은 title 툴팁에 그대로 남는다. 좁은 화면(카드형)은 기존 .tm-short 그대로.
  const cmpTime = (full) => {
    const d = full.slice(5, 10); // MM-DD
    const t = full.slice(11, 16); // HH:mm
    return `<span class="tm-cmp"><span class="tm-d">${esc(d)}</span><span class="tm-t">${esc(t)}</span></span>`;
  };
  const timeCell = (cls, label, iso) => {
    const full = iso ? fmtDateTimeDash(iso) : '';
    if (!full) return `<td class="td-time ${cls} is-empty" title="${label} -"><span class="tm-full">-</span><span class="tm-cmp"><span class="tm-d">-</span><span class="tm-t">&nbsp;</span></span><span class="tm-short">-</span></td>`;
    return `<td class="td-time ${cls}" title="${label} ${esc(full)}"><span class="tm-full">${esc(full)}</span>${cmpTime(full)}<span class="tm-short">${esc(fmtShort(iso))}</span></td>`;
  };
  const artMetaOf = (a) => {
    const bits = [`#${a.id}`];
    if (a.category_name) bits.push(a.category_name);
    bits.push(formatReporterName(a.reporter) || '기자 미지정');
    bits.push(`조회 ${nfmt(a.views)}`);
    bits.push(a.source === 'onjo-api' ? '온조 API 송고' : '관리자 작성');
    bits.push(a.article_type === 'video' ? '동영상뉴스' : (a.article_type === 'photo' ? '포토뉴스' : '일반뉴스'));
    if (a.is_top) bits.push('헤드라인');
    if (a.is_top_news) bits.push('탑뉴스');
    if (a.is_breaking) bits.push('속보');
    if (a.is_main_photo) bits.push('메인 포토');
    if (a.is_main_video) bits.push('메인 영상');
    if (a.status === 'draft' && a.embargo_at) bits.push(`희망 엠바고 ${fmtDateTimeDash(a.embargo_at)}`);
    return bits.join(' · ');
  };
  // v14.84: 출력위치 배지 — 기존 노출 위치(is_top 헤드라인 · is_top_news 탑뉴스 · is_breaking 속보 · is_main_photo 포토 · is_main_video 영상)
  const posBadgesOf = (a) => {
    const b = [];
    if (a.is_top) b.push('<span class="apb apb-top" title="헤드라인 노출">헤드라인</span>');
    if (a.is_top_news) b.push('<span class="apb apb-topnews" title="탑뉴스 노출">탑뉴스</span>');
    if (a.is_breaking) b.push('<span class="apb apb-breaking" title="속보 노출">속보</span>');
    if (a.is_main_photo) b.push('<span class="apb apb-photo" title="메인 포토 노출">포토</span>');
    if (a.is_main_video) b.push('<span class="apb apb-video" title="메인 영상 노출">영상</span>');
    return b.length ? `<span class="td-art-pos">${b.join('')}</span>` : '';
  };
  // v14.84: 섹션 칩 — 기사가 속한 섹션 이름을 보여 준다(좁은 칸에서 잘리지 않게 2차 섹션 이름 우선 · 전체 경로 1차 › 2차는 툴툴팁)
  const catChipOf = (a) => {
    const parent = String(a.parent_category_name || '').trim();
    const name = String(a.category_name || '').trim();
    if (!name) return '<span class="td-art-cat is-none" title="섹션 미분류">미분류</span>';
    const full = parent ? `${parent} › ${name}` : name;
    return `<span class="td-art-cat" title="섹션 ${esc(full)}">${esc(name)}</span>`;
  };
  // v14.84: 상·하단 쌍(雙) 일괄 작업 바 — 아래쪽 기사 체크 후 위로 스크롤하지 않고 바로 누른다(넷프로 기사관리 장점 흡수).
  //   · 전체선택 · 삭제(빨강) · 출력 · 출력대기 · 헤드라인 출력/제거(is_top) · 출력위치 · 섹션 변경(1차/2차) · + 새 기사 작성
  // v14.88: 체크하지 않아도 상·하단 바를 항상 보여 준다(옛 넷프로처럼). 선택 0건이면 is-idle 로 버튼이 흐려지고,
  //   누르면 "기사를 먼저 선택해 주세요" 안내(.bulk-need)를 띄우며 제출되지 않는다. 1차 섹션 선택에 따라 2차 섹션 목록을 좁힌다.
  const parentOpts = topCategories(categories || []).map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  const childOpts = catOptRows.filter(({ depth }) => depth === 1).map(({ c }) => `<option value="${c.id}" data-parent="${c.parent_id}">${esc(c.name)}</option>`).join('');
  // v14.91: 일괄 지역 변경 — 표준 17개 시·도 → 시·군·구 드롭다운(하위분류 선택지는 admin.js 가 시·도에 맞춰 좁힌다).
  const regionOpts = REGIONS.map((r) => `<option value="${esc(r.name)}">${esc(r.name)}</option>`).join('');
  const regionChildOpts = REGIONS.flatMap((r) => r.children.map((name) => `<option value="${esc(name)}" data-parent="${esc(r.name)}">${esc(name)}</option>`)).join('');
  const bulkBack = `/admin/articles${filterQs({ page: page > 1 ? page : '' })}`;
  const bulkBar = (where) => {
    const top = where === 'top';
    return `<form method="post" action="/admin/articles/bulk"${top ? ' id="bulkForm" class="bulk-form is-idle"' : ' class="bulk-form bulk-form-bottom is-idle"'}>
    <input type="hidden" name="_csrf" value="${esc(csrf)}">
    <input type="hidden" name="ids"${top ? ' id="bulkIds"' : ''} class="bulk-ids" value="">
    <input type="hidden" name="back" value="${esc(bulkBack)}">
    <label class="bulk-all"><input type="checkbox" class="bulk-checkall" data-checkall aria-label="전체 선택"><span>전체선택</span></label>
    <span class="bulk-count"><strong${top ? ' id="bulkCount"' : ''} class="bulk-count-num">0</strong>건 선택</span>
    <span class="bulk-need" role="status" aria-live="polite" hidden>기사를 먼저 선택해 주세요</span>
    <button type="submit" name="action" value="delete" class="btn-adm btn-adm-xs btn-adm-danger bulk-delete" data-bulk-btn data-confirm="선택한 기사 {n}건을 삭제하시겠습니까? 삭제 후 복구할 수 없습니다." title="선택 기사 일괄 삭제" aria-label="선택 기사 일괄 삭제">삭제</button>
    <button type="submit" name="action" value="status:published" class="btn-adm btn-adm-xs btn-adm-primary" data-bulk-btn data-confirm="선택한 기사 {n}건을 출력하시겠습니까? 바로 공개됩니다.">출력</button>
    <button type="submit" name="action" value="status:draft" class="btn-adm btn-adm-xs btn-adm-ghost" data-bulk-btn data-confirm="선택한 기사 {n}건을 출력대기로 내리시겠습니까? 공개 화면에서 사라집니다.">출력대기</button>
    <span class="bulk-sep" aria-hidden="true"></span>
    <button type="submit" name="action" value="headline:on" class="btn-adm btn-adm-xs btn-adm-ghost" data-bulk-btn title="선택 기사를 홈 헤드라인에 출력합니다">헤드라인 출력</button>
    <button type="submit" name="action" value="headline:off" class="btn-adm btn-adm-xs btn-adm-ghost" data-bulk-btn title="선택 기사의 헤드라인 출력을 해제합니다">헤드라인 제거</button>
    <span class="bulk-sep" aria-hidden="true"></span>
    <span class="bulk-group">
      <select name="position" class="bulk-select" aria-label="출력위치"><option value="">출력위치</option><option value="top">탑뉴스</option><option value="breaking">속보</option><option value="photo">메인 포토</option><option value="video">메인 영상</option><option value="none">출력위치 해제</option></select>
      <button type="submit" name="action" value="position" class="btn-adm btn-adm-xs btn-adm-ghost" data-bulk-btn title="선택 기사의 출력위치(노출 위치)를 적용합니다">적용</button>
    </span>
    <span class="bulk-group bulk-section">
      <span class="bulk-label">섹션 변경</span>
      <select name="category_parent" class="bulk-select bulk-cat-parent" aria-label="1차 섹션"><option value="">1차 섹션</option>${parentOpts}</select>
      <select name="category_id" class="bulk-select bulk-cat-child" aria-label="2차 섹션"><option value="">1차 섹션 그대로</option>${childOpts}</select>
      <button type="submit" name="action" value="move" class="btn-adm btn-adm-xs btn-adm-ghost" data-bulk-btn aria-label="카테고리 이동" title="카테고리 이동(섹션 변경)">섹션 변경</button>
    </span>
    <span class="bulk-group bulk-region">
      <span class="bulk-label">지역 변경</span>
      <select name="region_primary" class="bulk-select bulk-region-primary" aria-label="지역"><option value="">지역</option>${regionOpts}</select>
      <select name="region_secondary" class="bulk-select bulk-region-secondary" aria-label="하위분류" disabled><option value="">하위분류</option>${regionChildOpts}</select>
      <button type="submit" name="action" value="region" class="btn-adm btn-adm-xs btn-adm-ghost" data-bulk-btn aria-label="지역 변경" title="선택 기사의 지역·하위분류를 적용합니다(같은 이름의 지역 카테고리에도 함께 노출)">지역 변경</button>
    </span>
    <a class="btn-adm btn-adm-xs btn-adm-primary bulk-new" href="/admin/articles/new">＋ 새 기사 작성</a>
  </form>`;
  };
  const body = `
  <div class="adm-toolbar">
    <div class="adm-tabs">${tab('', '전체', counts.total)}${tab('published', '출력됨', counts.published)}${tab('draft', '출력대기', counts.draft)}${tab('embargo', '엠바고 예약', counts.embargo)}</div>
    <a class="btn-adm btn-adm-primary" href="/admin/articles/new">＋ 새 기사 작성</a>
  </div>
  <form class="adm-filters" method="get" action="/admin/articles">
    ${status ? `<input type="hidden" name="status" value="${esc(status)}">` : ''}
    ${type ? `<input type="hidden" name="type" value="${esc(type)}">` : ''}
    <input type="search" name="q" value="${esc(q)}" placeholder="제목·본문 검색">
    <select name="cat" aria-label="카테고리 필터"><option value="">전체 카테고리</option>${catOptHtml(catId)}</select>
    <span class="adm-date-range"><span>등록일</span><input type="date" name="from" value="${esc(fromDate)}" aria-label="등록일 시작일"> ~ <input type="date" name="to" value="${esc(toDate)}" aria-label="등록일 종료일"></span>
    <button type="submit" class="btn-adm btn-adm-ghost">검색</button>
    ${hasFilter ? '<a class="btn-adm btn-adm-ghost" href="/admin/articles">초기화</a>' : ''}
  </form>
  <nav class="adm-type-filter" aria-label="기사 유형 빠른 필터"><span class="adm-type-label">기사 유형</span>${typeChip('', '전체')}${typeChip('news', '일반')}${typeChip('photo', '포토')}${typeChip('video', '동영상')}</nav>
  ${canPub ? bulkBar('top') : ''}
  <section class="adm-card art-list-card">
    ${rows.length ? `<div class="adm-table-wrap articles-table-wrap"><table class="adm-table articles-table">
      <thead><tr>${canPub ? '<th class="th-check"><label class="art-checkall"><input type="checkbox" id="checkAll" aria-label="전체 선택"><span>전체선택</span></label></th>' : '<th class="th-check"></th>'}<th class="th-no">번호</th><th class="th-article">제목</th><th class="th-status">출력 여부</th><th class="th-reporter">기자명</th><th class="th-created">입력시간</th><th class="th-updated">수정시간</th><th class="th-published">발행시간</th><th class="th-views">조회</th><th class="th-manage">관리</th></tr></thead>
      <tbody>${rows.map((a) => {
        const sv = articleStatusView(a);
        const canEditRow = canPub || a.status !== 'published' || (normalizeRole(user.role) === 'reporter' && hasPerm(user, 'edit_published'));
        // v14.84: 출력대기·엠바고 기사는 제목 클릭 → 실제 독자 기사 화면 미리보기(/admin/articles/:id/preview).
        //         출력된 기사는 기존대로 수정 화면(관리자) · 공개 기사 화면(그 외).
        const href = !canEditRow ? `/article/${a.id}` : (a.status === 'published' ? `/admin/articles/${a.id}/edit` : `/admin/articles/${a.id}/preview`);
        const meta = artMetaOf(a);
        const titleTip = a.status === 'published' ? meta : `클릭 → 미리보기 · ${meta}`;
        // 발행시간 — 출력된 기사는 고정 출력 시각, 엠바고는 해제 예약 시각(‘엠바고 ’ 표시), 등록대기는 ‘-’
        let pubCell;
        if (a.status === 'embargo') {
          const iso = a.embargo_at || a.published_at || '';
          const stamp = iso ? fmtDateTimeDash(iso) : '';
          const full = stamp ? `엠바고 ${stamp}` : '엠바고';
          const short = iso ? `엠바고 ${fmtShort(iso)}` : '엠바고';
          // v14.88: 데스크톱 2줄 컴팩트에는 상태 배지(‘엠바고’)가 이미 앞 칸에 있으므로 날짜·시각만 호박색으로 보여 준다.
          const cmp = stamp ? cmpTime(stamp) : '<span class="tm-cmp"><span class="tm-d">엠바고</span><span class="tm-t">&nbsp;</span></span>';
          pubCell = `<td class="td-time td-art-published is-embargo" title="발행시간(엠바고 해제 예약) ${esc(stamp)}"><span class="tm-full">${esc(full)}</span>${cmp}<span class="tm-short">${esc(short)}</span></td>`;
        } else if (a.status === 'published') {
          pubCell = timeCell('td-art-published', '발행시간', a.published_at || '');
        } else {
          pubCell = `<td class="td-time td-art-published is-empty" title="발행시간 -${a.embargo_at ? ` · 희망 엠바고 ${esc(fmtDateTimeDash(a.embargo_at))}` : ''}"><span class="tm-full">-</span><span class="tm-cmp"><span class="tm-d">-</span><span class="tm-t">&nbsp;</span></span><span class="tm-short">-</span></td>`;
        }
        return `<tr data-id="${a.id}" data-status="${a.status}">
          ${canPub ? `<td class="td-check"><input type="checkbox" class="art-check" value="${a.id}" aria-label="기사 #${a.id} 선택"></td>` : '<td class="td-check"></td>'}
          <td class="td-art-no td-num">${a.id}</td>
          <td class="td-article">
            <div class="td-article-main">
              ${catChipOf(a)}
              <a class="td-article-title" href="${href}" title="${esc(titleTip)}">${esc(a.title)}</a>
              ${posBadgesOf(a)}
              <span class="td-sub td-art-meta">${esc(meta)}</span>
            </div>
            <span class="art-flex-break" aria-hidden="true"></span>
          </td>
          <td class="td-art-status"><span class="badge badge-${sv.cls}">${sv.label}</span></td>
          <td class="td-art-reporter" title="${esc(formatReporterName(a.reporter) || '기자 미지정')}">${esc(formatReporterName(a.reporter) || '-')}</td>
          ${timeCell('td-art-created', '입력시간', a.created_at || '')}
          ${timeCell('td-art-updated', '수정시간', a.updated_at || '')}
          ${pubCell}
          <td class="td-art-views">${nfmt(a.views || 0)}</td>
          <td class="td-manage">
            <div class="td-actions">
              ${/* v14.88: ‘보기’·‘미리보기’ 버튼 제거 — 제목 클릭으로 바로 공개 기사(/article/:id) 또는 출력대기·엠바고 미리보기(/admin/articles/:id/preview)가 열린다. 관리 열은 [수정] [출력/출력대기] [삭제] 3개만. */ ''}
              ${canEditRow ? `<a class="btn-adm btn-adm-xs btn-adm-ghost art-act-edit" href="/admin/articles/${a.id}/edit">수정</a>` : ''}
              ${canPub ? rowStatusForm(a) : ''}
              ${canPub ? `<form method="post" action="/admin/articles/${a.id}/delete" class="art-act-delete" data-confirm="이 기사를 삭제하시겠습니까? 삭제 후 복구할 수 없습니다.">
                <input type="hidden" name="_csrf" value="${esc(csrf)}">
                <button type="submit" class="btn-adm btn-adm-xs btn-adm-danger">삭제</button>
              </form>` : ''}
            </div>
          </td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>` : `<div class="adm-empty">${hasFilter ? '선택한 조건에 맞는 기사가 없습니다.' : '등록된 기사가 없습니다.'} <a href="/admin/articles/new">새 기사 작성 →</a></div>`}
    ${canPub ? bulkBar('bottom') : ''}
    <div class="adm-pager">
      <span>총 ${nfmt(total)}건 · ${page} / ${Math.max(1, totalPages)} 페이지</span>
      <div class="adm-pager-btns">
        ${page > 1 ? `<a class="btn-adm btn-adm-xs" href="${pageUrl(page - 1)}">← 이전</a>` : ''}
        ${page < totalPages ? `<a class="btn-adm btn-adm-xs" href="${pageUrl(page + 1)}">다음 →</a>` : ''}
      </div>
    </div>
  </section>`;
  return adminShell({ settings, user, csrf, title: '기사 관리', active: 'articles', body, query });
}

/* ---------------------------------- article editor ---------------------------------- */

// 새 기사(또는 엠바고 시각이 빈 기사)의 ‘엠바고 해제 시각’ 기본값:
// 한국시간(Asia/Seoul) 기준 오늘 날짜와 가장 가까운 다음 정각 (예: 20:04 → 2026-12-27T21:00).
function nextFullHourKstInput(nowMs = Date.now()) {
  const nextHourMs = (Math.floor(nowMs / 3600000) + 1) * 3600000;
  return toKstInput(new Date(nextHourMs).toISOString());
}

/* ---------------------------------- v14.43 📷 사진방(미디어 보관함) ---------------------------------- */

// 분류 선택지 — allLabel 이 null 이 아니면 ‘전체 분류’ 항목을 맨 앞에 붙인다.
function mediaCatOptions(selected = '', allLabel = '전체 분류') {
  const opts = [];
  if (allLabel != null) opts.push(`<option value="">${esc(allLabel)}</option>`);
  for (const c of MEDIA_CATEGORIES) opts.push(`<option value="${esc(c)}"${selected === c ? ' selected' : ''}>${esc(c)}</option>`);
  return opts.join('');
}

// 기사 작성·수정 화면 ‘📷 사진방에서 고르기’ 모달 — 검색 결과는 /api/media-library 에서 불러온다(admin.js).
function mediaPickerModal(selected = '') {
  return `<dialog class="ml-modal" id="mediaPickerModal" aria-labelledby="mediaPickerTitle">
    <div class="ml-modal-head">
      <strong id="mediaPickerTitle">📷 사진방에서 고르기</strong>
      <button type="button" class="ml-modal-close" data-ml-close aria-label="닫기">×</button>
    </div>
    <div class="ml-modal-bar">
      <select data-ml-category aria-label="분류">${mediaCatOptions(selected)}</select>
      <input type="search" data-ml-q placeholder="기관명·키워드 검색 (예: 충남도청)" aria-label="사진 검색">
      <button type="button" class="btn-adm btn-adm-primary btn-adm-xs" data-ml-search-btn>검색</button>
    </div>
    <p class="ml-modal-hint">사진 카드의 <strong>대표 이미지로 넣기</strong> 또는 <strong>본문에 사진+캡션 삽입</strong>을 누르면 바로 적용됩니다. · <a href="/admin/media" target="_blank" rel="noopener">사진방 관리(업로드) ↗</a></p>
    <div class="ml-modal-grid" data-ml-results><p class="ml-empty">사진을 불러오는 중…</p></div>
  </dialog>`;
}

// v14.47: 기사 작성·수정 화면 ‘대표 이미지’ 자르기 모달 — 위·아래·왼쪽·오른쪽 % 로 잘라 Canvas 결과를 /admin/image-crop 으로 올린다.
function cropModal() {
  const row = (k, label) => `<label class="crop-row"><span class="crop-row-label">${label}</span><input type="range" data-crop-range="${k}" min="0" max="45" step="1" value="0" aria-label="${label} 자르기 범위"><input type="number" data-crop-num="${k}" min="0" max="45" step="1" value="0" aria-label="${label} 자르기 비율"><em>%</em></label>`;
  return `<dialog class="crop-modal" id="cropModal" aria-labelledby="cropTitle">
    <div class="ml-modal-head">
      <strong id="cropTitle">✂ 대표 이미지 자르기</strong>
      <button type="button" class="ml-modal-close" data-crop-close aria-label="닫기">×</button>
    </div>
    <p class="crop-hint">위·아래·왼쪽·오른쪽 가장자리에서 잘라 낼 비율(%)을 조절하면 오른쪽 미리보기가 바로 바뀝니다. <strong>자르기 적용</strong>을 누르면 잘린 이미지가 대표 이미지로 올라가고, 기사를 저장할 때 반영됩니다.</p>
    <div class="crop-body">
      <div class="crop-stage"><canvas class="crop-canvas" data-crop-canvas width="420" height="300"></canvas><div class="crop-dims" data-crop-dims></div></div>
      <div class="crop-controls">
        ${row('top', '위')}
        ${row('bottom', '아래')}
        ${row('left', '왼쪽')}
        ${row('right', '오른쪽')}
        <div class="crop-presets">
          <button type="button" class="btn-adm btn-adm-ghost btn-adm-xs" data-crop-preset="tb15">위·아래 15%</button>
          <button type="button" class="btn-adm btn-adm-ghost btn-adm-xs" data-crop-preset="lr15">좌우 15%</button>
          <button type="button" class="btn-adm btn-adm-ghost btn-adm-xs" data-crop-preset="square">정사각형(가운데)</button>
          <button type="button" class="btn-adm btn-adm-ghost btn-adm-xs" data-crop-preset="reset">초기화</button>
        </div>
      </div>
    </div>
    <p class="crop-msg" data-crop-msg role="alert" hidden></p>
    <div class="crop-actions">
      <button type="button" class="btn-adm btn-adm-ghost" data-crop-close>취소</button>
      <button type="button" class="btn-adm btn-adm-primary" data-crop-apply>자르기 적용</button>
    </div>
  </dialog>`;
}

export function editorPage({ settings, user, csrf, article, categories, isNew, query, reporterOptions = [], reporterDirectory = [], aiQuota = null, relatedItems = [], voiceReady = false, watermarkApply = null, imageWatermarked = false }) {
  // 새 기사 기본 기자명·이메일: 로그인한 사용자 → 설정값
  const userDisplay = String((user && (user.display_name || user.displayName || user.name)) || '').trim();
  const userEmail = String((user && (user.email || user.email_address)) || '').trim();
  const defaultReporter = userDisplay || String(settings.default_reporter || '').trim() || String((user && user.username) || '').trim();
  const defaultReporterEmail = userEmail || String(settings.email || '').trim();
  const a = article || {
    id: 0, title: '', subtitle: '', body: '', ai_summary: '', tags: '', related_ids: '', category_id: categories[0] ? categories[0].id : '', reporter: defaultReporter, reporter_email: defaultReporterEmail,
    status: 'published', embargo_at: '', published_at: '', created_at: '', updated_at: '',
    image: '', image_caption: '', image_credit: '', image_align: '', image_width: 0, is_top: 0, is_top_news: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, body_align: 'justify',
    article_type: 'news', video_url: '', video_orientation: '', views: 0,
  };
  // v15.12: 기사별 사진 워터마크 — 기본값은 사이트 전체 설정(watermark_enabled) · 저장된 기사 값이 있으면 그것
  const wmCfg = watermarkFromSettings(settings);
  const wmChecked = watermarkApply == null ? wmCfg.enabled : !!watermarkApply;
  const wmSummary = wmCfg.type === 'logo'
    ? (wmCfg.logo ? `로고 이미지 (${WATERMARK_LOGO_TONES[wmCfg.tone].label}${wmCfg.tone === 'white' ? ' · 기본' : ''})` : '로고 미등록 — 설정에서 로고를 올려 주세요')
    : `‘${wmCfg.text}’${wmCfg.logoMissing ? ' (로고가 없어 텍스트로 대체)' : ''}`;
  const status = a.status || 'published';
  const sv = articleStatusView(a);
  // v14.55: 기자(reporter)는 즉시출력·엠바고 발행 불가(등록대기 저장만)·기사 삭제 불가. 관리자·본사만 상태 전환/삭제.
  const canPub = canPublishArticle(user);
  const role = normalizeRole(user && user.role);
  // 저장된 엠바고 시각이 있으면 그대로, 없으면(새 기사 포함) 오늘 날짜·다음 정각 기본값
  // v14.67: 기자(reporter) 화면의 '희망 엠바고 해제 시각'은 저장된 값만 보여 준다(임의 기본값을 채워 저장되지 않게).
  // v14.69: 관리자 화면의 엠바고 칸 기본값 — 등록대기 초안은 저장된 희망 시각이 있을 때만 채우고, 새 초안/출력 기사는 다음 정각을 채운다.
  //   (초안을 그대로 저장해도 원하지 않는 희망 엠바고가 끼어들지 않게 등록대기 초안은 빈 값으로 둔다)
  const embargoValue = canPub ? (isoToKstInput(a.embargo_at) || (a.id && status === 'draft' ? '' : nextFullHourKstInput())) : isoToKstInput(a.embargo_at);
  // v14.67: 입력·출력 일시 — DB published_at 을 한국시간 datetime-local 값(YYYY-MM-DDTHH:mm)으로 채운다.
  //   저장 시 hidden published_at_orig 와 비교해 사용자가 실제로 바꾼 경우에만 반영한다(안 건드리면 초 단위까지 그대로).
  const pubAtValue = isoToKstInput(a.published_at);
  const embargoDesiredNote = (canPub && a.embargo_at && status !== 'embargo')
    ? `<p class="adm-hint embargo-desired-note" id="embargoDesiredNote">저장된 <strong>희망 엠바고 해제 시각: ${esc(fmtDateTime(a.embargo_at))}</strong> — ‘엠바고 예약’을 고르면 이 시각이 그대로 채워집니다.</p>`
    : '';
  // v14.52: 카테고리 1차·2차 분리 — 1차(상위: parent_id 없음)와 그 하위 2차를 각각의 드롭다운으로 고른다.
  //   저장은 기존 category_id 컬럼 하나(2차를 골랐으면 2차 id, 없으면 1차 id) 그대로 → 기존 DB·API·홈·온조 송고 100% 호환.
  const roots = topCategories(categories || []);
  const childrenOf = (pid) => (categories || []).filter((x) => x.parent_id != null && Number(x.parent_id) === Number(pid));
  const curCat = (categories || []).find((c) => Number(c.id) === Number(a.category_id)) || null;
  const curPrimary = curCat ? (curCat.parent_id != null ? Number(curCat.parent_id) : Number(curCat.id)) : '';
  const curSecondary = curCat && curCat.parent_id != null ? Number(curCat.id) : '';
  const primaryOptions = roots.map((c) => `<option value="${c.id}" ${Number(curPrimary) === Number(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const curChildren = curPrimary ? childrenOf(curPrimary) : [];
  const secondaryOptions = `<option value="" ${curSecondary ? '' : 'selected'}>없음 (1차만 적용)</option>` + curChildren.map((k) => `<option value="${k.id}" ${Number(curSecondary) === Number(k.id) ? 'selected' : ''}>${esc(k.name)}</option>`).join('');
  // v15.11: ‘추가 섹션 (선택)’ — 1차·2차 카테고리와 별개로 다른 섹션 목록에도 함께 노출(articles.secondary_category_id).
  //   상위(1차) 전체 + 하위(2차) 전체를 optgroup 으로 나열 · 현재 저장값(지역 자동연동 값 포함)을 그대로 선택 표시한다.
  const curExtraId = a.secondary_category_id != null && a.secondary_category_id !== '' ? Number(a.secondary_category_id) : '';
  const extraOptions = `<option value="" ${curExtraId === '' ? 'selected' : ''}>없음 (추가 노출 안 함)</option>` + roots.map((c) => {
    const kids = childrenOf(c.id);
    const self = `<option value="${c.id}" ${curExtraId === Number(c.id) ? 'selected' : ''}>${esc(c.name)}${kids.length ? ' (1차 전체)' : ''}</option>`;
    if (!kids.length) return self;
    return `<optgroup label="${esc(c.name)}">${self}${kids.map((k) => `<option value="${k.id}" ${curExtraId === Number(k.id) ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</optgroup>`;
  }).join('');
  // v14.61: 지역(17개 시·도) → 하위분류(시·군·구) — 1·2차 카테고리와 무관한 표준 지역 분류.
  //   articles.region_primary / region_secondary 에 시·도·시군구 이름을 저장한다(v14.91: 같은 이름의 지역 카테고리가
  //   있으면 저장 시 secondary_category_id 에 자동 동기화 · 일반 2차 카테고리 값은 덮어쓰지 않고 보존).
  const regPrimaryVal = String(a.region_primary || '').trim();
  const regSecondaryVal = String(a.region_secondary || '').trim();
  const regRegion = findRegion(regPrimaryVal);
  const regChildren = regRegion ? regRegion.children : [];
  const regRoots = REGIONS.map((r) => `<option value="${esc(r.name)}" ${regPrimaryVal === r.name ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
  const regOptions = '<option value="">없음 (지역만 적용)</option>' + regChildren.map((name) => `<option value="${esc(name)}" ${regSecondaryVal === name ? 'selected' : ''}>${esc(name)}</option>`).join('');
  const regionTreeJson = JSON.stringify(REGIONS.map((r) => ({ id: r.name, name: r.name, children: r.children.map((name) => ({ id: name, name })) }))).replace(/</g, '\\u003c');
  const catTreeJson = JSON.stringify(roots.map((c) => ({ id: Number(c.id), name: c.name, children: childrenOf(c.id).map((k) => ({ id: Number(k.id), name: k.name })) }))).replace(/</g, '\\u003c');
  // v14.52: 본문 정렬 4종 · 대표 이미지 배치/크기 프리셋
  const bodyAlignVal = ['justify', 'left', 'center', 'right'].includes(a.body_align) ? a.body_align : 'justify';
  const imgAlignVal = ['left', 'center', 'right'].includes(a.image_align) ? a.image_align : '';
  const imgWidthVal = [160, 200, 320, 450, 550, 600, 100].includes(Number(a.image_width)) ? Number(a.image_width) : 0;
  // v14.52: 관련기사 — 관리자가 직접 붙인 related_ids 만. (비어 있으면 공개 기사에서 관련기사 박스가 나오지 않는다)
  const relIds = String(a.related_ids || '').split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const relMap = new Map((relatedItems || []).map((r) => [Number(r.id), r]));
  const relList = relIds.map((id) => relMap.get(id)).filter(Boolean);
  const relFmtDate = (r) => fmtShort ? fmtShort(r.published_at || r.created_at || '') : '';
  const relMeta = (r) => `#${r.id} · ${esc(relFmtDate(r))}${r.parent_category_name ? ` · ${esc(r.parent_category_name)}` : ''}${r.category_name ? ` › ${esc(r.category_name)}` : ''}${r.status && r.status !== 'published' ? ` · ${r.status === 'draft' ? '출력대기' : r.status === 'embargo' ? '엠바고' : esc(r.status)}` : ''}`;
  // v14.68: 관련기사 — 접힘/펼침 + 좌우 셔틀(추천 후보 ↔ 선택된 관련기사). 오른쪽으로 옮긴 기사만 related_ids 로 저장된다.
  // v14.69: 관련기사 항목은 ‘체크박스 + 제목’만 — ID·메타·키워드 배지는 화면에서 빼고 툴팁(title)으로만 남긴다. 오른쪽은 ↑/↓/빼기만 컴팩트하게.
  const relItemHtml = (r) => `<li class="rel-cur-item" data-id="${Number(r.id)}" data-title="${esc(r.title)}" data-meta="${esc(relMeta(r))}"><label class="rel-check" title="선택"><input type="checkbox" data-rel-sel-check value="${Number(r.id)}" aria-label="${esc(r.title)} 선택"></label><span class="rel-cur-title" title="${esc(r.title)} · ${esc(relMeta(r))}">${esc(r.title)}</span><span class="rel-cur-tools"><button type="button" class="btn-adm btn-adm-xs btn-adm-ghost" data-rel-up title="위로" aria-label="위로">↑</button><button type="button" class="btn-adm btn-adm-xs btn-adm-ghost" data-rel-down title="아래로" aria-label="아래로">↓</button><button type="button" class="btn-adm btn-adm-xs btn-adm-danger" data-rel-remove title="빼기" aria-label="빼기">빼기</button></span></li>`;
  const relCurrentHtml = relList.length ? relList.map(relItemHtml).join('') : '<li class="rel-empty" id="relEmpty">아직 붙인 관련기사가 없습니다. 왼쪽 추천 후보를 체크해 [추가 →]를 누르거나, 위 검색창에서 제목·기사 번호로 찾아 추가하세요.</li>';
  const isFeedHome = String(settings.site_type || 'classic') === 'feed';
  // v14.53: 기자명 선택 드롭다운 — users에 등록된 현직 활성 계정만. 옛 기사에 저장돼 있던 외부 기고자·퇴사자
  //   바이라인은 아래 직접 입력 칸(a.reporter / a.reporter_email)에 그대로 보존하고 드롭다운에는 넣지 않는다.
  const repDir = Array.isArray(reporterDirectory) ? reporterDirectory.filter((d) => d && d.name).map((d) => ({ name: String(d.name), email: String(d.email || ''), role: String(d.role || ''), source: d.source || 'user' })) : [];
  const repOptions = repDir.map((d) => `<option value="${esc(d.name)}" data-email="${esc(d.email)}" ${normalizeReporterName(d.name) === normalizeReporterName(a.reporter) ? 'selected' : ''}>${esc(formatReporterName(d.name))}${d.email ? ` · ${esc(d.email)}` : ''}</option>`).join('');
  const repDirJson = JSON.stringify(repDir).replace(/</g, '\\u003c');
  // v14.32: 새 기사 작성·기사 수정 화면 콤팩트 동선 —
  //   왼쪽: 제목 → 부제 → AI 요약 → 본문 → 태그 → (가로 한 줄) 카테고리·기자명·기자 이메일
  //   오른쪽(위→아래): ① 대표 이미지 ② 발행 설정 → 기사 유형 → 노출 위치(칩) [→ 영상 입력칸(동영상뉴스 선택 시)]
  const body = `
  ${isNew ? aiDraftPanel({ csrf, aiQuota, voiceReady }) : ''}
  <form method="post" action="/admin/articles/save" enctype="multipart/form-data" class="editor-form editor-compact" id="editorForm" data-image-watermarked="${imageWatermarked ? '1' : '0'}" data-image-url="${esc(a.image || '')}">
    <input type="hidden" name="_csrf" value="${esc(csrf)}">
    <input type="hidden" name="id" value="${a.id || ''}">
    <div class="editor-grid">
      <div class="editor-main">
        <section class="adm-card">
          <label class="adm-field"><span>제목 <em>*</em></span><input type="text" name="title" value="${esc(a.title)}" maxlength="140" required placeholder="기사 제목을 입력하세요"></label>
          <label class="adm-field adm-field-subtitle"><span>부제 <small>신규 권장: 최대 2줄 · 줄당 40자</small><span class="sub-counter" id="subtitleCounter" data-max-lines="2" data-max-chars="40" aria-live="polite">0줄/2 · 최장 0자/40</span></span><textarea name="subtitle" rows="2" maxlength="300" placeholder="부제 또는 요약 (선택)">${esc(a.subtitle)}</textarea></label>
          <label class="adm-field"><span>✨ AI 핵심 한 줄 요약 <small>기사 상세 맨 위 ‘AI 핵심 한 줄 요약’ 박스(설정 ON 시)</small></span>
            <textarea name="ai_summary" rows="2" maxlength="1000" placeholder="예: 세종시의회가 내년도 예산안 1조 2천억 원을 편성해 복지·교통·행정수도에 집중한다.">${esc(a.ai_summary || '')}</textarea></label>
          ${isNew ? '' : `<section class="adm-card ai-editor-tools" id="aiEditorTools" data-csrf="${esc(csrf)}" data-article-id="${Number(a.id)}">
            <div class="ai-file-picker"><button type="button" class="btn-adm btn-adm-ghost btn-adm-sm" id="aiEditorSummary">✨ 핵심 한 줄 요약 생성 (0건)</button><button type="button" class="btn-adm btn-adm-ghost btn-adm-sm" id="aiEditorClearSummary">요약 제외</button></div>
            <label class="adm-field"><span>온조 AI 문체·기사 유형</span><select id="aiEditorStyle"><optgroup label="온조 문체">${AI_EDIT_STYLES.map(t=>`<option value="${esc(t.key)}">${esc(t.label)}</option>`).join('')}</optgroup><optgroup label="기사 유형">${AI_DRAFT_TYPES.filter(t=>t.key!=='greeting').map(t=>`<option value="${esc(t.key)}">${esc(t.label)}</option>`).join('')}</optgroup></select></label>
            <button type="button" class="btn-adm btn-adm-primary btn-adm-sm" id="aiEditorRewrite">✨ AI 기사 다시 다듬기 (성공 시 1건)</button>
            <p class="adm-hint">핵심 요약은 월 기사 사용량 0건. 재교정은 성공한 경우만 1건 차감됩니다. 결과를 확인하고 적용한 뒤 따로 저장해야 합니다. 신년사·송년사와 본문 삽입 사진·영상은 보호합니다.</p>
            <p id="aiEditorStatus" role="status" aria-live="polite"></p>
            <div id="aiEditorPreview" hidden><label class="adm-field"><span>AI 결과 미리보기</span><textarea id="aiEditorResult" rows="8" readonly></textarea></label><button type="button" class="btn-adm btn-adm-primary btn-adm-sm" id="aiEditorApply">이 결과 적용</button> <button type="button" class="btn-adm btn-adm-ghost btn-adm-sm" id="aiEditorDiscard">취소</button></div>
          </section>`}
          <div class="ml-body-bar"><button type="button" class="btn-adm btn-adm-primary btn-adm-xs ml-pick-btn" id="bodyPhotoBtn" title="본문 커서가 있는 자리에 사진을 넣습니다 — 여러 장 선택·끌어다 놓기, 자동 WebP">📸 커서 위치에 사진 넣기</button><input type="file" id="bodyPhotoInput" accept="image/jpeg,image/png,image/gif,image/webp" multiple hidden><span class="body-photo-status" id="bodyPhotoStatus" role="status" aria-live="polite"></span><button type="button" class="btn-adm btn-adm-ghost btn-adm-xs ml-pick-btn" data-media-open="body">📷 사진방에서 고르기</button><span class="body-align-field" role="radiogroup" aria-label="본문 정렬"><span class="body-align-label">본문 정렬</span><label class="body-align-opt"><input type="radio" name="body_align" value="justify" ${bodyAlignVal === 'justify' ? 'checked' : ''}><span>양쪽 정렬</span></label><label class="body-align-opt"><input type="radio" name="body_align" value="left" ${bodyAlignVal === 'left' ? 'checked' : ''}><span>왼쪽 정렬</span></label><label class="body-align-opt"><input type="radio" name="body_align" value="center" ${bodyAlignVal === 'center' ? 'checked' : ''}><span>가운데 정렬</span></label><label class="body-align-opt"><input type="radio" name="body_align" value="right" ${bodyAlignVal === 'right' ? 'checked' : ''}><span>오른쪽 정렬</span></label></span><small>본문 커서 자리에 고른 사진과 캡션(<code>설명 / 사진=기관명</code>)을 넣습니다. · 기본 ‘양쪽’, 누르면 편집 본문 미리보기 정렬이 바로 바뀝니다.</small></div>
          <label class="adm-field"><span>본문 <em>*</em> <small>빈 줄로 문단 구분 · 첫 문단 앞 [${esc(settings.site_name || '제호')}] 말머리 자동(아래 옵션)</small></span>
            <textarea name="body" rows="12" required placeholder="본문을 입력하세요.&#10;&#10;문단과 문단 사이는 빈 줄로 구분합니다.">${esc(a.body)}</textarea></label>
          <div class="body-photo-panel" id="bodyPhotoPanel" hidden>
            <div class="body-photo-panel-head"><strong>📸 본문 사진</strong><span id="bodyPhotoCount"></span><small>캡션은 선택 — 비우면 사진만 깔끔하게 표시됩니다. 캡션을 바꾸면 본문에 바로 반영됩니다.</small></div>
            <ul class="body-photo-items" id="bodyPhotoList"></ul>
          </div>
          <label class="adm-field"><span>태그 <small>(선택 · 쉼표 구분 — 기사 분류·검색용 키워드)</small></span><input type="text" name="tags" value="${esc(a.tags || '')}" maxlength="300" placeholder="예: 세종시의회, 예산안, 복지"></label>
          <div class="ed-inline-row ed-category-row" aria-label="분류 · 기자">
            <label class="adm-field"><span>1차 카테고리</span><select name="category_primary" id="catPrimary" data-cat-primary aria-label="1차 카테고리"><option value="">미분류</option>${primaryOptions}</select></label>
            <label class="adm-field"><span>2차 카테고리</span><select name="category_secondary" id="catSecondary" data-cat-secondary aria-label="2차 카테고리"${curChildren.length ? '' : ' disabled'}>${secondaryOptions}</select></label>
            <label class="adm-field"><span>지역</span><select name="region_primary" id="regionPrimary" aria-label="지역"><option value="" ${regPrimaryVal ? '' : 'selected'}>미분류</option>${regRoots}</select></label>
            <label class="adm-field"><span>하위분류</span><select name="region_secondary" id="regionSecondary" aria-label="하위분류"${regChildren.length ? '' : ' disabled'}>${regOptions}</select></label>
            <label class="adm-field" id="catExtraField" style="grid-column: span 2;"><span>추가 섹션 (선택) <small>다른 섹션 목록에도 함께 노출 — 1차·2차와 다른 섹션</small></span><select name="secondary_category_id" id="catExtra" aria-label="추가 섹션 (선택)">${extraOptions}</select></label>
            <input type="hidden" name="category_id" id="categoryIdLegacy" value="">
            <label class="adm-field"><span>기자명 <small>현직 기자 계정만 — 고르면 이메일 자동 · 이름만 입력하면 ‘기자’ 자동</small></span><select id="reporterPick" data-reporter-pick aria-label="기자 선택"><option value="">— 직접 입력 —</option>${repOptions}</select><input type="text" name="reporter" id="reporterName" value="${esc(a.reporter)}" maxlength="40" placeholder="예: 이름만 입력 ('기자' 자동)" list="reporterNameList" autocomplete="off"><datalist id="reporterNameList">${reporterOptions.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist></label>
            <label class="adm-field"><span>기자 이메일</span><input type="email" name="reporter_email" id="reporterEmail" value="${esc(a.reporter_email)}" maxlength="80" placeholder="기사 하단에 표시"></label>
          </div>
        </section>
        <details class="adm-card related-panel" id="relatedCard" data-related-card data-search-endpoint="/admin/api/articles/search" data-suggest-endpoint="/admin/api/articles/related-suggest" data-current-id="${a.id || ''}" data-csrf="${esc(csrf)}">
          <summary class="related-summary" id="relatedSummary">
            <span class="related-summary-title">관련기사</span><span class="related-summary-dot" aria-hidden="true"> · </span><span class="rel-count" id="relCount">${relList.length}건</span>
            <span class="related-summary-hint">클릭하면 펼쳐집니다 — 본문과 비슷한 기사를 자동으로 추천하고, 체크해서 화살표로 옮깁니다</span>
            <span class="related-chev" aria-hidden="true">▾</span>
          </summary>
          <div class="related-body">
            <input type="hidden" name="related_ids" id="relatedIdsInput" value="${relList.map((r) => Number(r.id)).join(',')}">
            <p class="related-desc">기사 하단 ‘관련기사’에 표시할 기사입니다. <strong>오른쪽으로 옮긴 기사만 저장</strong>되고(위·아래로 순서 변경), 비워 두면 관련기사 박스가 나오지 않습니다.</p>
            <div class="rel-shuttle">
              <section class="rel-box rel-box-left" data-rel-box="candidates" aria-label="추천·검색 후보">
                <header class="rel-box-head"><strong>추천·검색 후보</strong><span class="rel-box-count" id="relCandCount"></span></header>
                <div class="rel-search-row">
                  <input type="search" id="relSearchInput" class="rel-search-input" placeholder="제목·키워드·기사 번호(ID)로 찾기 — 예: 아인하우스 / 347951" maxlength="80" autocomplete="off">
                  <button type="button" class="btn-adm btn-adm-primary btn-adm-sm" id="relSearchBtn">검색</button>
                  <button type="button" class="btn-adm btn-adm-ghost btn-adm-sm" id="relSuggestBtn" title="현재 제목·본문 내용으로 다시 추천">추천 다시</button>
                </div>
                <p class="rel-search-status" id="relSearchStatus" role="status" aria-live="polite"></p>
                <ul class="rel-results rel-cand-list" id="relResults"><li class="rel-empty" id="relCandEmpty">‘관련기사’를 펼치면 제목·본문 내용이 비슷한 기사를 자동으로 추천합니다.</li></ul>
              </section>
              <div class="rel-arrows" role="group" aria-label="관련기사 이동">
                <button type="button" class="btn-adm btn-adm-primary btn-adm-sm rel-arrow-btn" id="relAddBtn" data-rel-add-selected title="체크한 후보를 관련기사로 추가" disabled><span class="rel-lbl-desktop">추가 →</span><span class="rel-lbl-mobile">↓ 추가</span></button>
                <button type="button" class="btn-adm btn-adm-ghost btn-adm-sm rel-arrow-btn" id="relRemoveBtn" data-rel-remove-selected title="체크한 관련기사를 빼기" disabled><span class="rel-lbl-desktop">← 삭제</span><span class="rel-lbl-mobile">↑ 삭제</span></button>
              </div>
              <section class="rel-box rel-box-right" data-rel-box="selected" aria-label="선택된 관련기사">
                <header class="rel-box-head"><strong>선택된 관련기사</strong><span class="rel-box-count" id="relSelCount">${relList.length}건</span></header>
                <ul class="rel-cur-list" id="relCurrentList">${relCurrentHtml}</ul>
              </section>
            </div>
            <p class="rel-foot-hint">체크 → [추가 →]로 오른쪽에 옮기고, 오른쪽에서 체크 → [← 삭제]로 뺍니다. 순서는 ↑/↓로 바꿉니다. ‘저장’을 눌러야 기사에 반영됩니다.</p>
          </div>
        </details>
      </div>
      <aside class="editor-side">
        <section class="adm-card" id="imageCard">
          <header class="adm-card-head"><h2>대표 이미지</h2><span class="ml-head-tools"><button type="button" class="btn-adm btn-adm-ghost btn-adm-xs ml-pick-btn" data-media-open="featured">📷 사진방에서 고르기</button>${a.image ? `<label class="adm-check ed-img-remove"><input type="checkbox" name="remove_image" value="1"><span>현재 이미지 삭제</span></label>` : ''}</span></header>
          <div class="img-edit ed-img">
            <div class="ed-img-left"><div class="img-preview" id="imgPreview">${a.image ? `<img src="${esc(a.image)}" alt="대표 이미지">` : '<span>이미지 없음</span>'}</div><button type="button" class="btn-adm btn-adm-ghost btn-adm-xs ed-crop-btn" data-crop-open title="대표 이미지를 위·아래·왼쪽·오른쪽에서 잘라 내기">✂ 자르기</button></div>
            <div class="img-fields">
              <label class="adm-field"><span>파일 업로드</span><input type="file" name="image" accept="image/jpeg,image/png,image/gif,image/webp"></label>
              <label class="adm-field"><span>또는 이미지 URL</span><input type="text" name="image_url" value="${/^https?:\/\//i.test(a.image || '') || /^\/uploads\//.test(a.image || '') ? esc(a.image) : ''}" placeholder="https://... 또는 사진방에서 고르기" autocomplete="off"></label>
            </div>
          </div>
          <div class="adm-row-2 ed-2col">
            <label class="adm-field"><span>사진 설명 (캡션)</span><input type="text" name="image_caption" value="${esc(a.image_caption)}" maxlength="200" placeholder="예: 세종시청 전경"></label>
            <label class="adm-field"><span>사진 출처 (기관명)</span><input type="text" name="image_credit" value="${esc(a.image_credit)}" maxlength="80" placeholder="예: 세종시"></label>
          </div>
          <div class="adm-row-2 ed-2col ed-img-preset">
            <label class="adm-field"><span>사진 배치</span><select name="image_align" id="imageAlign">
              <option value="" ${imgAlignVal === '' ? 'selected' : ''}>기본(자동)</option>
              <option value="left" ${imgAlignVal === 'left' ? 'selected' : ''}>왼쪽 (본문 감싸기)</option>
              <option value="center" ${imgAlignVal === 'center' ? 'selected' : ''}>가운데</option>
              <option value="right" ${imgAlignVal === 'right' ? 'selected' : ''}>오른쪽 (본문 감싸기)</option>
            </select></label>
            <label class="adm-field"><span>사진 크기 (가로폭)</span><select name="image_width" id="imageWidth">
              <option value="" ${imgWidthVal === 0 ? 'selected' : ''}>자동</option>
              <option value="160" ${imgWidthVal === 160 ? 'selected' : ''}>160px</option>
              <option value="200" ${imgWidthVal === 200 ? 'selected' : ''}>200px</option>
              <option value="320" ${imgWidthVal === 320 ? 'selected' : ''}>320px</option>
              <option value="450" ${imgWidthVal === 450 ? 'selected' : ''}>450px</option>
              <option value="550" ${imgWidthVal === 550 ? 'selected' : ''}>550px</option>
              <option value="600" ${imgWidthVal === 600 ? 'selected' : ''}>600px</option>
              <option value="100" ${imgWidthVal === 100 ? 'selected' : ''}>전체 (100%)</option>
            </select></label>
          </div>
          <p class="adm-hint ed-img-preset-hint">왼쪽·오른쪽은 본문 글이 반대쪽으로 감싸 흐르고, 모바일 화면에서는 자동으로 전체 폭으로 펴집니다.</p>
          <label class="adm-check ed-watermark-check" id="watermarkApplyField" title="체크하면 이 기사에 새로 올리는 사진(대표·본문)에 워터마크를 합성합니다.">
            <input type="hidden" name="apply_watermark" value="0">
            <input type="checkbox" name="apply_watermark" value="1" id="applyWatermark" ${wmChecked ? 'checked' : ''}>
            <span><strong>이 기사에 워터마크 적용</strong> <small>${esc(wmSummary)} · 투명도 ${wmCfg.opacity}% · ${esc(WATERMARK_POSITIONS[wmCfg.position])} · 새로 올리는 사진에만 1회 합성 (사이트 기본 ${wmCfg.enabled ? 'ON' : 'OFF'})</small></span>
          </label>
          <input type="hidden" name="image_watermark_applied" id="imageWatermarkApplied" value="">
        </section>
        <section class="adm-card" id="publishCard">
          <header class="adm-card-head"><h2>발행 설정</h2></header>
          ${canPub ? `
          <div class="status-radios status-radios-compact">
            <label class="status-radio"><input type="radio" name="status" value="published" ${status === 'published' ? 'checked' : ''}><span><strong>출력됨</strong></span></label>
            <label class="status-radio"><input type="radio" name="status" value="draft" ${status === 'draft' ? 'checked' : ''}><span><strong>출력대기</strong></span></label>
            <label class="status-radio"><input type="radio" name="status" value="embargo" ${status === 'embargo' ? 'checked' : ''}><span><strong>엠바고 예약</strong></span></label>
          </div>
          <label class="adm-field embargo-field" id="embargoField"><span>엠바고 해제 시각 (한국시간)</span><input type="datetime-local" name="embargo_at" id="embargoAtInput" value="${esc(embargoValue)}"><small class="adm-hint embargo-inline-hint">‘엠바고 예약’일 때만 적용 — 이 시각 전까지 비공개, 시각이 되면 자동 공개·출력됩니다.</small></label>
          ${embargoDesiredNote}` : `
          <p class="adm-hint adm-reporter-lock"><strong>기자 권한</strong> — 새 기사는 <strong>출력대기</strong>로만 저장됩니다. 출력·엠바고 발행은 관리자만 가능합니다.${a.id ? (a.status === 'published' ? ' 이 기사는 이미 출력되어, 수정 저장해도 출력 상태가 유지됩니다.' : '') : ''}</p>
          <label class="adm-field embargo-field embargo-desired-field" id="embargoField"><span>희망 엠바고 해제 시각 (한국시간) <small>선택</small></span><input type="datetime-local" name="embargo_at" id="embargoAtInput" value="${esc(embargoValue)}"><small class="adm-hint embargo-inline-hint">출력대기에 적어 두면 관리자가 엠바고 예약으로 출력할 때 이 시각을 그대로 씁니다.</small></label>`}
          <label class="adm-field pubat-field" id="publishedAtField"><span>입력·출력 일시 (한국시간) <small>${canPub ? '비우면 자동' : '선택 · 희망 시각'}</small></span>
            <input type="datetime-local" name="published_at_input" id="publishedAtInput" value="${esc(pubAtValue)}">
            <input type="hidden" name="published_at_orig" value="${esc(pubAtValue)}">
            <small class="adm-hint pubat-inline-hint">${canPub ? '비워 두면 자동(새 기사는 저장 시각 · 출력대기→출력은 최초 입력 시각 · 이미 출력된 기사는 그대로). 직접 정하면 그 시각으로 저장됩니다.' : '희망 시각을 적어 두면 관리자가 출력할 때 이 시각을 유지합니다. 비워 두면 저장하지 않습니다.'}</small>
          </label>
          ${a.id ? `<dl class="kv kv-sm"><dt>현재 상태</dt><dd><span class="badge badge-${sv.cls}">${sv.label}</span></dd><dt>입력</dt><dd>${esc(fmtDateTime(a.created_at))}</dd><dt>수정</dt><dd>${esc(fmtDateTime(a.updated_at))}</dd><dt>조회수</dt><dd>${nfmt(a.views)}</dd></dl>` : ''}
          <div class="article-type-field" id="articleTypeField">
            <span class="adm-label">기사 유형</span>
            <div class="status-radios article-type-radios" role="radiogroup" aria-label="기사 유형">
              <label class="status-radio"><input type="radio" name="article_type" value="news" ${(a.article_type || 'news') === 'news' ? 'checked' : ''}><span><strong>일반뉴스</strong></span></label>
              <label class="status-radio"><input type="radio" name="article_type" value="photo" ${a.article_type === 'photo' ? 'checked' : ''}><span><strong>포토뉴스</strong></span></label>
              <label class="status-radio"><input type="radio" name="article_type" value="video" ${a.article_type === 'video' ? 'checked' : ''}><span><strong>동영상뉴스</strong></span></label>
            </div>
          </div>
          <div id="videoField" class="video-field"${a.article_type === 'video' ? '' : ' hidden style="display:none"'}>
            <label class="adm-field"><span>동영상 URL · &lt;iframe&gt;</span>
              <textarea name="video_url" rows="2" maxlength="2000" placeholder="https://www.youtube.com/watch?v=... 또는 &lt;iframe …&gt;">${esc(a.video_url)}</textarea>
            </label>
            <label class="adm-field"><span>영상 비율</span><select name="video_orientation">
              <option value="" ${!a.video_orientation ? 'selected' : ''}>자동</option>
              <option value="shorts" ${a.video_orientation === 'shorts' ? 'selected' : ''}>쇼츠 (9:16 세로)</option>
              <option value="wide" ${a.video_orientation === 'wide' ? 'selected' : ''}>가로 (16:9)</option>
            </select></label>
          </div>
          <div class="ed-compact-block" id="expoBlock">
            <span class="adm-label">노출 위치 <small>체크하면 홈 화면의 해당 구획에 바로 반영됩니다</small></span>
            <div class="expo-chips">
              <label class="expo-chip" title="홈 맨 위 헤드라인(커버 스토리·롤링)에 노출"><input type="checkbox" name="is_top" value="1" ${a.is_top ? 'checked' : ''}><span>헤드라인</span></label>
              ${isFeedHome ? `<label class="expo-chip" title="홈 탑뉴스 카드 맨 앞자리에 노출"><input type="checkbox" name="is_top_news" value="1" ${a.is_top_news ? 'checked' : ''}><span>탑뉴스</span></label>` : ''}
              <label class="expo-chip" title="홈 최신뉴스(속보) 티커 맨 앞에 노출"><input type="checkbox" name="is_breaking" value="1" ${a.is_breaking ? 'checked' : ''}><span>속보</span></label>
              <label class="expo-chip" title="홈 포토 섹션 · /photos에 노출"><input type="checkbox" name="is_main_photo" value="1" ${a.is_main_photo ? 'checked' : ''}><span>포토</span></label>
              <label class="expo-chip" title="홈 영상 섹션 · /videos에 노출"><input type="checkbox" name="is_main_video" value="1" ${a.is_main_video ? 'checked' : ''}><span>영상</span></label>
            </div>
            <p class="adm-hint expo-hint">카테고리별 섹션(현장n이슈 · 기획특집 · 지역 등)은 고른 카테고리로 자동 배치됩니다.</p>
          </div>
          <div class="ed-compact-block" id="displayOptBlock">
            <span class="adm-label">표시 옵션</span>
            <div class="expo-chips">
              <label class="expo-chip" title="본문 첫 문단에 [제호] 말머리 자동 표시"><input type="checkbox" name="body_prefix" value="1" ${a.body_prefix ? 'checked' : ''}><span>제호 말머리</span></label>
            </div>
          </div>
        </section>
      </aside>
    </div>
    <div class="editor-actions">
      <a class="btn-adm btn-adm-ghost" href="/admin/articles">취소</a>
      <div class="editor-actions-right">
        ${a.id ? `<a class="btn-adm btn-adm-ghost" href="/article/${a.id}" target="_blank" rel="noopener">기사 보기</a>` : ''}
        <button type="submit" class="btn-adm btn-adm-primary btn-adm-lg">${isNew ? '기사 저장' : '수정 저장'}</button>
      </div>
    </div>
  </form>
  ${a.id && canPub ? `<form method="post" action="/admin/articles/${a.id}/delete" class="editor-delete" data-confirm="이 기사를 삭제하시겠습니까? 삭제 후 복구할 수 없습니다.">
    <input type="hidden" name="_csrf" value="${esc(csrf)}">
    <button type="submit" class="btn-adm btn-adm-danger btn-adm-ghost">이 기사 삭제</button>
  </form>` : ''}
  <script type="application/json" id="catTreeData">${catTreeJson}</script>
  <script type="application/json" id="regionTreeData">${regionTreeJson}</script>
  <script type="application/json" id="reporterDirData">${repDirJson}</script>
  <script>
  (function () {
    var ta = document.querySelector('textarea[name="body"]');
    if (!ta) return;
    var BLOCK = { P: 1, DIV: 1, LI: 1, UL: 1, OL: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, BLOCKQUOTE: 1, TR: 1, TABLE: 1, SECTION: 1, ARTICLE: 1, HEADER: 1, FOOTER: 1, FIGURE: 1, FIGCAPTION: 1, PRE: 1, CENTER: 1 };
    var SKIP = { SCRIPT: 1, STYLE: 1, META: 1, LINK: 1, TITLE: 1, HEAD: 1, XML: 1 };
    function onjoBodyFromHtml(html) {
      var doc;
      try { doc = new DOMParser().parseFromString(html, 'text/html'); } catch (e) { return ''; }
      if (!doc || !doc.body) return '';
      var out = '';
      function walk(node) {
        if (node.nodeType === 3) {
          var t = String(node.nodeValue || '').replace(/[\\u200B\\u200C\\u200D\\u2060\\uFEFF]/g, '').replace(/\\u00A0/g, ' ');
          t = t.replace(/[\\u2018\\u2019]/g, "'").replace(/[\\u201C\\u201D]/g, '"');
          out += t;
          return;
        }
        if (node.nodeType !== 1) return;
        var tag = node.tagName ? node.tagName.toUpperCase() : '';
        if (SKIP[tag] || tag.indexOf(':') >= 0) return;
        if (tag === 'BR') { out += '\\n'; return; }
        if (tag === 'IMG') {
          var src = String(node.getAttribute('src') || '').trim();
          if (/^(https?:|\\/)/i.test(src)) {
            var alt = String(node.getAttribute('alt') || '').replace(/[\\r\\n]+/g, ' ').replace(/"/g, '&quot;');
            out += '\\n\\n<img src="' + src.replace(/"/g, '&quot;') + '"' + (alt ? ' alt="' + alt + '"' : '') + '>\\n\\n';
          }
          return;
        }
        var block = !!BLOCK[tag];
        if (block) out += '\\n';
        var kids = node.childNodes || [];
        for (var i = 0; i < kids.length; i++) walk(kids[i]);
        if (tag === 'TD' || tag === 'TH') out += ' ';
        if (block) out += '\\n';
      }
      walk(doc.body);
      var lines = out.replace(/\\r\\n?/g, '\\n').split('\\n').map(function (l) { return l.replace(/[ \\t]{2,}/g, ' ').trim(); });
      return lines.join('\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
    }
    ta.addEventListener('paste', function (ev) {
      var cd = ev.clipboardData || window.clipboardData;
      if (!cd) return;
      var html = '';
      try { html = cd.getData('text/html') || ''; } catch (e) { html = ''; }
      if (!html || !/<[a-z!\\/]/i.test(html)) return;
      var text = onjoBodyFromHtml(html);
      if (!text) return;
      ev.preventDefault();
      var v = ta.value, s = ta.selectionStart == null ? v.length : ta.selectionStart, e = ta.selectionEnd == null ? v.length : ta.selectionEnd;
      var before = v.slice(0, s), after = v.slice(e);
      var ins = text;
      if (before && !/\\n$/.test(before)) ins = '\\n\\n' + ins;
      if (after && !/^\\n/.test(after)) ins = ins + '\\n\\n';
      ta.value = before + ins + after;
      var pos = before.length + ins.length;
      ta.focus();
      try { ta.setSelectionRange(pos, pos); } catch (e2) {}
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
  })();
  </script>
  ${mediaPickerModal('')}
  ${cropModal()}`;
  // v14.34: 상단 우측 ‘기사 저장’ — 스크롤 없이 바로 저장(아래 고정 저장 단추와 같은 양식 제출)
  const topSave = `<button type="submit" form="editorForm" class="btn-adm btn-adm-primary adm-top-save">기사 저장</button>`;
  return adminShell({ settings, user, csrf, title: isNew ? '새 기사 작성' : `기사 수정 #${a.id}`, active: isNew ? 'new' : 'articles', body, query, topActions: topSave });
}

/* ---------------------------------- banners ---------------------------------- */

function bannerMedia(b, cls = '') {
  // v14.44: 수동 AdSense 단위 배너는 썸네일 대신 단위 정보를 보여 준다.
  if (b && b.ad_type === 'adsense') {
    const sz = b.ad_format === 'auto' ? '반응형(auto)' : `${Number(b.ad_width) || 0}×${Number(b.ad_height) || 0}`;
    return `<div class="banner-adsense-ph"><b>AdSense</b><span>${esc(sz)}</span></div>`;
  }
  if (!b.image) return '';
  if (b.media_type === 'video') return `<video class="${cls}" src="${esc(b.image)}" muted loop autoplay playsinline></video>`;
  return `<img class="${cls}" src="${esc(b.image)}" alt="${esc(b.title || '배너')}">`;
}

// 배너 위치별 노출 자리·권장 제작 크기 안내 (BANNER_POSITIONS + style.css 표시 크기 기준, 10개 자리).
// 권장 제작 크기는 레티나(2×) 화면 기준 — 실제 표시 크기는 같은 행의 ‘실제 표시 크기’ 칸에 적었다.
// key 값은 온조 배너 API의 position 값과 동일하다.
const BANNER_GUIDE_ROWS = [
  { key: 'top', no: 1, zone: '헤드라인 아래 · 본문 상단 (메인은 헤드라인 바로 아래, 기사·목록은 본문 맨 위)', size: '1200×150', badge: '가로 꽉 참', sub: ['비율 8:1', '헤드라인 위 광고 없음'], disp: '가로 꽉 참 (최대 1,152px · 피드 816px)', mobile: '화면 폭에 맞춰 자동 축소' },
  { key: 'header', no: 2, zone: '헤더 우측 띠 — 제호(로고) 옆 같은 줄', size: '320×96', badge: '표시 높이 48px', sub: ['높이 최대 48px · 가로 자동', '로고·검색창과 한 줄'], disp: '높이 최대 48px · 가로 자동', mobile: '모바일에서는 표시 안 됨', mobileOff: true },
  { key: 'side', no: 3, zone: '우측 사이드바 상단 · 많이 본 뉴스 바로 위 (메인·기사·목록)', size: '600×160', badge: '표시 300×80', sub: ['권장 제작 600×160(2배 고해상도)', '여러 장이면 세로로 이어서 노출'], disp: '300×80', mobile: '표시 안 됨 (≤680px)', mobileOff: true },
  { key: 'strip', no: 4, zone: '상단 2열 띠배너 — 헤드라인·섹션 사이 (가로 폭)', size: '1120×160', badge: '2열 각 1칸', sub: ['1개면 가로 전체 1칸(1200×160) 가운데', '2개면 한 줄 2열 나란히', 'PC 2열 / 모바일 1열'], disp: '약 568×80 (2열 · 1칸 568px)', mobile: '1열로 쌓임 · 화면 폭 자동', highlight: true },
  { key: 'section', no: 5, zone: '섹션 아래 띠배너 — 홈 섹션(현장n이슈 등) 바로 아래 2~3열 나란히', size: '746×156', badge: '3열 기준', sub: ['2열이면 같은 이미지가 568×78', '높이 78px 고정 · 원본 비율 유지'], disp: '373×78 고정 (3열) · 568×78 (2열)', mobile: '1열 · 높이 78px 고정', highlight: true },
  { key: 'article_mid', no: 6, zone: '4문단 이상 기사 본문 3문단 뒤 삽입 (본문 폭)', size: '1200×180', badge: '가로 꽉 참', sub: ['본문 폭에 맞춰 비례 축소', '3문단 이하 단신은 넣지 않음'], disp: '가로 꽉 참 (본문 804px)', mobile: '화면 폭에 맞춰 자동 축소' },
  { key: 'article_bottom', no: 7, zone: '기사 본문 아래 · 관련기사 위 (본문 폭)', size: '1200×180', sub: ['본문·관련기사 사이'], disp: '가로 꽉 참 (본문 804px)', mobile: '화면 폭에 맞춰 자동 축소' },
  { key: 'popup', no: 8, zone: '메인 첫 화면 레이어 팝업 (닫기 전까지 화면 위에 표시)', size: '480×600', badge: '권장', sub: ['500×500 정사각형도 가능', '한 화면 최대 2개 나란히', '오늘 하루 보지 않기 · 닫기(×) 버튼'], disp: '폭 480px(2개면 420px) · 높이 최대 640px', mobile: '화면 폭에 맞춰 중앙 정렬', highlight: true },
  { key: 'wing_left', no: 9, zone: 'PC 넓은 화면 왼쪽 고정 (스크롤 따라감)', size: '160×600', sub: ['뷰포트 1580px 이상(와이드형 1800px+)', '좁은 노트북·태블릿·모바일 자동 숨김'], disp: '폭 160px · 높이 자동', mobile: '표시 안 됨 (PC 전용)', mobileOff: true },
  { key: 'wing_right', no: 10, zone: 'PC 넓은 화면 오른쪽 고정 (스크롤 따라감)', size: '160×600', sub: ['뷰포트 1580px 이상(와이드형 1800px+)', '좁은 노트북·태블릿·모바일 자동 숨김'], disp: '폭 160px · 높이 자동', mobile: '표시 안 됨 (PC 전용)', mobileOff: true },
];

function bannerWireMain() {
  return `<figure class="bg-wire">
    <figcaption class="bg-wire-cap">메인 페이지 <span>타입 A 기준 · 넓은 PC(1580px+)</span></figcaption>
    <div class="bg-stage">
      <div class="bg-slot bg-wing"><b>9</b><span class="bg-wing-label">wing_left</span><small>160×600</small></div>
      <div class="bg-page">
        <div class="bg-hdr"><span class="bg-logo">제호</span><span class="bg-nav"><i></i><i></i><i></i><i></i></span><span class="bg-slot bg-slot-hdr"><b>2</b>header</span></div>
        <div class="bg-hero">
          <div class="bg-photo"><span>헤드라인 사진</span></div>
          <div class="bg-hero-col">
            <div class="bg-subnews"><i></i><i></i><i></i><i></i><span>헤드라인 3단</span></div>
          </div>
        </div>
        <div class="bg-bar bg-slot-top"><b>1</b>top<small>1200×150</small></div>
        <div class="bg-lines"><i></i><i></i><i></i><i></i><i></i></div>
        <div class="bg-bar bg-slot-strip"><b>4</b>strip<small>1120×160</small></div>
        <div class="bg-cols">
          <div class="bg-col"><span>최신 뉴스 · 섹션별 뉴스</span></div>
          <div class="bg-col-rank">
            <div class="bg-bar bg-slot-side"><b>3</b>side</div>
            <div class="bg-rankfill"><span>많이 본 뉴스</span></div>
          </div>
        </div>
        <div class="bg-bar bg-slot-strip"><b>5</b>section<small>746×156</small></div>
        <div class="bg-slot bg-popup-float"><b>8</b><span>popup</span><small>레이어 팝업</small></div>
      </div>
      <div class="bg-slot bg-wing"><b>10</b><span class="bg-wing-label">wing_right</span><small>160×600</small></div>
    </div>
  </figure>`;
}

function bannerWireArticle() {
  return `<figure class="bg-wire">
    <figcaption class="bg-wire-cap">기사 페이지 <span>본문 중간 · 하단</span></figcaption>
    <div class="bg-page">
      <div class="bg-hdr"><span class="bg-logo">제호</span><span class="bg-nav"><i></i><i></i><i></i><i></i></span><span class="bg-slot bg-slot-hdr"><b>2</b>header</span></div>
      <div class="bg-bar bg-slot-top"><b>1</b>top<small>1200×150</small></div>
      <div class="bg-art">
        <div class="bg-art-main">
          <span class="bg-art-title">기사 제목</span>
          <div class="bg-photo bg-photo-sm"></div>
          <i class="bg-line"></i><i class="bg-line"></i><i class="bg-line short"></i>
          <div class="bg-bar bg-slot-mid"><b>6</b>article_mid<small>1200×180</small></div>
          <i class="bg-line"></i><i class="bg-line short"></i>
          <div class="bg-bar bg-slot-bottom"><b>7</b>article_bottom<small>1200×180</small></div>
          <div class="bg-related">관련기사</div>
        </div>
        <div class="bg-art-side">
          <div class="bg-bar bg-slot-side"><b>3</b>side</div>
          <div class="bg-rankfill"><span>많이 본 뉴스</span></div>
        </div>
      </div>
    </div>
  </figure>`;
}

/** 「배너 위치·권장 사이즈 안내」 접이식 카드 — /admin/banners 와 배너 등록/수정 화면 공용. */
export function bannerGuideHtml() {
  const rows = BANNER_GUIDE_ROWS.map((r) => {
    const name = (BANNER_POSITIONS[r.key] || {}).name || r.key;
    return `<tr class="bg-row${r.highlight ? ' is-key' : ''}" data-pos="${esc(r.key)}">
      <td><span class="bg-pos"><span class="bg-pos-top"><span class="bg-no">${r.no}</span><strong>${esc(name)}</strong></span><code class="bg-key">${esc(r.key)}</code></span></td>
      <td class="bg-zone">${esc(r.zone)}</td>
      <td class="bg-size-cell"><span class="bg-size">${esc(r.size)}${r.badge ? ` <em>${esc(r.badge)}</em>` : ''}</span>${r.sub.map((s) => `<small class="bg-sub">${esc(s)}</small>`).join('')}</td>
      <td><span class="bg-disp">${esc(r.disp)}</span></td>
      <td><span class="bg-mob${r.mobileOff ? ' is-off' : ''}">${esc(r.mobile)}</span></td>
    </tr>`;
  }).join('');
  return `<details class="adm-card bg-guide" id="bannerGuide" open>
    <summary class="bg-guide-head">
      <span class="bg-guide-badge" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="5" rx="1.2"/><rect x="3" y="11.5" width="10.5" height="8.5" rx="1.2"/><rect x="15.5" y="11.5" width="5.5" height="8.5" rx="1.2"/></svg></span>
      <span class="bg-guide-title"><strong>배너 위치 · 권장 사이즈 안내</strong><em>10개 노출 자리와 권장 제작 크기(레티나 2×)·실제 표시 크기, 온조 배너 API 키를 한눈에 확인하세요.</em></span>
      <span class="bg-chev" aria-hidden="true">▾</span>
    </summary>
    <div class="bg-guide-body">
      <div class="bg-wires">
        ${bannerWireMain()}
        ${bannerWireArticle()}
      </div>
      <div class="bg-table-wrap">
        <table class="bg-table">
          <thead><tr><th>위치</th><th>노출 자리</th><th>권장 제작 크기 <small>(레티나 2×)</small></th><th>실제 표시 크기</th><th>모바일 (자동 반응형)</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <ul class="bg-notes">
        <li><b>권장 제작 크기는 레티나(2×) 기준</b> — 표의 크기는 고해상도 화면에서도 또렷하도록 실제 표시 크기의 <b>두 배 픽셀</b>로 적었습니다. 같은 행의 ‘실제 표시 크기’가 화면에 보이는 크기(px)입니다.</li>
        <li><b>헤더 띠배너(header)</b> 320×96 → 헤더 오른쪽에 <b>높이 최대 48px</b>로 들어갑니다. 모바일에서는 표시되지 않습니다.</li>
        <li><b>상단 2열 띠배너(strip)</b> 1120×160 → 1개면 가로 전체 1칸, 2개 이상이면 PC에서 <b>2열 나란히</b>(각 568×80), 모바일은 1열로 쌓입니다.</li>
        <li><b>섹션 아래 띠배너(section)</b> 746×156 → 홈 섹션 바로 아래 2~3열 자동 배치. 높이 78px 고정이라 3열이면 373×78, 2열이면 568×78로 원본 비율을 지켜 가운데 표시됩니다(피드 D형 홈).</li>
        <li><b>우측 사이드바 배너(side)</b> <b>표시 300×80</b> · 권장 제작 600×160(2배 고해상도)입니다. 여러 장이면 세로로 이어서 노출되고 모바일(≤680px)에서는 숨겨집니다.</li>
        <li><b>기사 본문 배너(article_mid·article_bottom)</b> 1200×180 → 기사 본문 하단에서 본문 폭(804px)에 <b>가로 꽉 차게</b> 비례 축소됩니다. ① <b>article_mid</b>는 4문단 이상 기사의 3문단 뒤에 1칸만 들어가고 3문단 이하 단신에는 들어가지 않습니다. ② 목록 하단(list_bottom)은 카테고리·전체기사·검색 목록 맨 아래에 들어갑니다.</li>
        <li><b>메인 팝업</b>(popup) 480×600·500×500 → 폭 480px(2개 나란히면 420px), 높이 최대 640px. 방문자가 <b>오늘 하루 보지 않기</b>를 누르면 그 팝업의 하루 숨김 기록이 브라우저에 저장됩니다. <b>좌·우 날개 배너</b>(wing_left·wing_right) 160×600 → 넓은 PC 화면(1580px 이상)에서만 본문 양옆에 고정·스크롤 따라감.</li>
        <li><b>Google AdSense 수동 단위</b> — ‘배너 종류’에서 <b>Google AdSense 수동 광고 단위</b>를 고르고 <code>data-ad-slot</code>·크기(px)·노출 기기를 넣으면 그 자리에만 광고가 나옵니다. ⚙ 설정에 게시자 ID(<code>adsense_client_id</code>)가 있어야 하며, 자동 광고는 켜지 않습니다. 새 자리 <code>main_mid</code>(2단 밴드 왼쪽 본문 칼럼 맨 아래·제보 박스 옆 728×90급)·<code>home_bottom</code>(메인 하단 728×90급)도 이제 쓸 수 있습니다.</li>
        <li><b>노출 기기</b> — 배너 정보의 <b>전체 (PC + 모바일) / PC만 표시 / 모바일만 표시</b> 단추로 고릅니다. PC만 표시는 모바일(680px 이하)에서, 모바일만 표시는 PC에서 숨겨지며 이미지·GIF·MP4와 AdSense 수동 단위 모두 같습니다.</li>
        <li><b>파일</b> — JPG·PNG·GIF·WebP·MP4, 20MB 이하. <b>온조 배너 API 연동 키</b> — <code>position</code> 값에 표의 영문 키(<code>top</code>·<code>header</code>·<code>side</code>·<code>strip</code>·<code>section</code>·<code>article_mid</code>·<code>article_bottom</code>·<code>list_bottom</code>·<code>popup</code>·<code>wing_left</code>·<code>wing_right</code>)를 그대로 보내면 됩니다 (<code>POST /api/onjo/banners</code>).</li>
      </ul>
    </div>
  </details>`;
}

export function bannersPage({ settings, user, csrf, banners, query }) {
  const now = Date.now();
  const stateOf = (b) => {
    if (!b.active) return { label: 'OFF', cls: 'muted' };
    if (b.starts_at && Date.parse(b.starts_at) > now) return { label: '게재 예정', cls: 'warn' };
    if (b.ends_at && Date.parse(b.ends_at) < now) return { label: '기간 만료', cls: 'muted' };
    return { label: '게재 중', cls: 'ok' };
  };
  // v14.72: 배너 노출 기기 뱃지 — 전체 / PC / 모바일 (목록에서 한눈에)
  const devKey = (b) => (['pc', 'mobile'].includes(b && b.device) ? b.device : 'all');
  const devBadge = (b) => { const dv = devKey(b); return `<span class="banner-dev-badge is-${dv}" title="노출 기기: ${{ all: 'PC + 모바일 모두', pc: 'PC만 표시', mobile: '모바일만 표시' }[dv]}">${{ all: '전체', pc: 'PC', mobile: '모바일' }[dv]}</span>`; };
  // v14.87: 구글 애드센스 수익광고 보호 잠금 — 제목 옆 🔒 배지 + 삭제 버튼 disabled(서버도 409 거부). 미사용/사용 전환·수정은 그대로 허용.
  const adLocked = (b) => isProtectedAdBanner(b);
  const lockBadge = (b) => (adLocked(b) ? `<span class="badge badge-adlock" title="${esc(ADSENSE_DELETE_LOCK_TITLE)}">${ADSENSE_LOCK_BADGE}</span>` : '');
  // v14.92: 손댈 일 거의 없는 🔒 애드센스 수익광고 보호 배너는 표 맨 아래 별도 구역으로 내리고, 자주 교체하는 일반 배너만 위 메인 목록에 노출
  const normalBanners = banners.filter((b) => !adLocked(b));
  const protectedBanners = banners.filter((b) => adLocked(b));
  const lockCount = protectedBanners.length;
  const bannerRow = (b) => {
    const st = stateOf(b);
    return `<tr>
          <td class="td-num">${b.id}</td>
          <td class="td-banner"><div class="banner-thumb">${bannerMedia(b)}</div><div><strong>${esc(b.title || '(제목 없음)')}</strong>${lockBadge(b)}${devBadge(b)}<span class="td-sub">${b.ad_type === 'adsense' ? esc(`AdSense 수동 단위 · ${b.ad_format === 'auto' ? '반응형' : `${Number(b.ad_width) || 0}×${Number(b.ad_height) || 0}`} · ${{ all: 'PC·모바일', pc: 'PC 전용', mobile: '모바일 전용' }[b.device] || 'PC·모바일'} · slot ${b.ad_slot || ''}`) : `${esc(b.media_type === 'video' ? 'MP4 영상' : (b.media_type === 'gif' ? 'GIF' : '이미지'))}${b.link_url ? ` · ${esc(truncate(b.link_url, 38))}` : (String(b.notice_body || '').trim() || b.notice_image ? ' · 공고 원문 페이지(/banner/' + b.id + ')' : ' · 링크 없음')}`}</span></div></td>
          <td><span class="cat-tag">${esc((BANNER_POSITIONS[b.position] || {}).name || b.position)}</span></td>
          <td class="td-time">${b.starts_at ? esc(fmtShort(b.starts_at)) : '즉시'} ~ ${b.ends_at ? esc(fmtShort(b.ends_at)) : '제한 없음'}</td>
          <td><span class="badge badge-${st.cls}">${st.label}</span></td>
          <td class="td-actions">
            <form method="post" action="/admin/banners/${b.id}/toggle"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-xs ${b.active ? 'btn-adm-ghost' : 'btn-adm-primary'}"${adLocked(b) ? ' title="일시 중단해도 삭제되지 않고 그대로 보관됩니다."' : ''}>${adLocked(b) ? (b.active ? '미사용 전환' : '사용 전환') : (b.active ? 'OFF 전환' : 'ON 전환')}</button></form>
            <a class="btn-adm btn-adm-xs btn-adm-ghost" href="/admin/banners/${b.id}/edit">수정</a>
            <form method="post" action="/admin/banners/${b.id}/delete"${adLocked(b) ? '' : ' data-confirm="이 배너를 삭제하시겠습니까?"'}><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-xs btn-adm-danger${adLocked(b) ? ' is-adlocked' : ''}"${adLocked(b) ? ` disabled aria-disabled="true" title="${esc(ADSENSE_DELETE_LOCK_TITLE)}"` : ''}>삭제</button></form>
          </td>
        </tr>`;
  };
  const bannerTable = (list) => `<div class="adm-table-wrap"><table class="adm-table">
      <thead><tr><th>번호</th><th>배너</th><th>위치</th><th>게재 기간</th><th>상태</th><th>관리</th></tr></thead>
      <tbody>${list.map(bannerRow).join('')}</tbody>
    </table></div>`;
  const body = `
  <div class="adm-toolbar">
    <p class="adm-toolbar-note">배너 슬롯: 헤드라인 아래(top) · 헤더 띠배너(header) · 우측 사이드바(side) · 상단 2열 띠배너(strip) · 섹션 아래 띠배너(section) · 기사 본문 배너(article_mid·article_bottom) · 메인 팝업 · 날개. 이미지·GIF·MP4를 모두 지원합니다.</p>
    <a class="btn-adm btn-adm-primary" href="/admin/banners/new">＋ 새 배너 등록</a>
  </div>
  <section class="adm-card" id="banner-group-normal" data-banner-group="normal">
    ${normalBanners.length ? `<header class="adm-card-head"><h2>배너 목록 <span class="adm-muted">자주 교체하는 일반 배너</span></h2><span class="adm-muted">${normalBanners.length}개</span></header>
    ${bannerTable(normalBanners)}` : `<div class="adm-empty">${lockCount ? '자주 교체하는 일반 배너가 아직 없습니다. <a href="/admin/banners/new">새 배너 등록</a>' : '등록된 배너가 없습니다. <a href="/admin/banners/new">첫 배너를 등록해 보세요.</a>'}</div>`}
  </section>
  ${lockCount ? `<section class="adm-card" id="banner-group-protected" data-banner-group="protected">
    <header class="adm-card-head"><h2>🔒 애드센스 수익광고 보호 <span class="adm-muted">· 손댈 일 거의 없음</span></h2><span class="adm-muted">${lockCount}개</span></header>
    <p class="adm-adlock-note">🔒 <strong>수익광고 보호</strong>(구글 애드센스) 배너 ${lockCount}개는 실수로 지우지 못하게 <strong>삭제가 잠겨</strong> 있습니다. 잠시 끄려면 <strong>‘미사용 전환’</strong>, 문구·크기 변경은 <strong>‘수정’</strong>을 이용하세요.</p>
    ${bannerTable(protectedBanners)}
  </section>` : ''}
  ${bannerGuideHtml()}`;
  return adminShell({ settings, user, csrf, title: '배너 관리', active: 'banners', body, query });
}

export function bannerFormPage({ settings, user, csrf, banner, isNew, query }) {
  const b = banner || { id: 0, title: '', position: 'top', media_type: 'image', image: '', link_url: '', notice_body: '', notice_image: '', ad_type: 'image', ad_slot: '', ad_width: 0, ad_height: 0, ad_format: '', device: 'all', starts_at: '', ends_at: '', active: 1, sort: 0 };
  const isAd = b.ad_type === 'adsense';
  const formAdLocked = !isNew && isProtectedAdBanner(b); // v14.87: 기존 애드센스 수익광고 배너는 삭제가 잠겨 있음 안내
  // v14.72: 노출 기기 선택 단추(전체 / PC만 표시 / 모바일만 표시) — 이미지·AdSense 배너 모두 공통
  const devVal = ['all', 'pc', 'mobile'].includes(b.device) ? b.device : 'all';
  const adsenseClient = String(settings && settings.adsense_client_id || '').trim();
  const posOptions = Object.entries(BANNER_POSITIONS).map(([k, v]) => `<option value="${k}" ${b.position === k ? 'selected' : ''}>${esc(v.name)} — ${esc(v.where)}</option>`).join('');
  const body = `<form method="post" action="/admin/banners/save" enctype="multipart/form-data" class="editor-form">
    <input type="hidden" name="_csrf" value="${esc(csrf)}">
    <input type="hidden" name="id" value="${b.id || ''}">
    ${formAdLocked ? `<p class="adm-adlock-note">🔒 이 배너는 구글 애드센스 수익 광고로 <strong>삭제가 잠겨</strong> 있습니다. 수정 저장과 게재 ON/OFF(미사용 전환)는 그대로 가능합니다.</p>` : ''}
    <div class="editor-grid">
      <div class="editor-main">
        <section class="adm-card">
          <header class="adm-card-head"><h2>배너 정보</h2></header>
          <label class="adm-field"><span>배너 제목 <small>관리용 이름·이미지 대체 텍스트</small></span><input type="text" name="title" value="${esc(b.title)}" maxlength="120" required placeholder="예: 세종시 소상공인 특별금융 지원사업"></label>
          <label class="adm-field"><span>노출 위치</span><select name="position">${posOptions}</select></label>
          <div class="adm-field"><span>노출 기기 <small>전체 → PC·모바일 모두 · PC만 표시 → 모바일 화면(680px 이하)에서 숨김 · 모바일만 표시 → PC에서 숨김</small></span>
            <div class="dev-pick-field" role="radiogroup" aria-label="노출 기기">
              <label class="dev-pick-opt"><input type="radio" name="device" value="all" ${devVal === 'all' ? 'checked' : ''}><span>전체 (PC + 모바일)</span></label>
              <label class="dev-pick-opt"><input type="radio" name="device" value="pc" ${devVal === 'pc' ? 'checked' : ''}><span>PC만 표시</span></label>
              <label class="dev-pick-opt"><input type="radio" name="device" value="mobile" ${devVal === 'mobile' ? 'checked' : ''}><span>모바일만 표시</span></label>
            </div>
          </div>
          <label class="adm-field"><span>클릭 시 이동할 링크 URL <small>(선택, http:// 또는 https:// — 비우고 아래 공고 내용을 넣으면 ‘공고 · 안내 원문 보기’ 페이지로 연결)</small></span><input type="text" name="link_url" value="${esc(b.link_url)}" placeholder="https://example.com"></label>
        </section>
        <section class="adm-card" id="adsenseCard">
          <header class="adm-card-head"><h2>배너 종류 · Google AdSense <span class="adm-muted">수동 광고 단위</span></h2></header>
          <label class="adm-field"><span>배너 종류</span><select name="ad_type" id="bannerAdType">
            <option value="image" ${isAd ? '' : 'selected'}>이미지 · GIF · 영상 배너 (직접 업로드)</option>
            <option value="adsense" ${isAd ? 'selected' : ''}>Google AdSense 수동 광고 단위 (data-ad-slot)</option>
          </select></label>
          <div id="adsenseFields">
            <p class="adm-hint">게시자 ID: <strong>${esc(adsenseClient || '설정 안 됨')}</strong> — ⚙ 설정 &gt; Google AdSense의 <code>adsense_client_id</code>를 사용합니다. 자동 광고가 아니라 <strong>이 자리에만</strong> 광고가 나오는 수동 단위입니다.</p>
            <div class="adm-form-2col">
              <label class="adm-field"><span>광고 단위 번호 <small>data-ad-slot — AdSense 광고 단위의 숫자 ID</small></span><input type="text" name="ad_slot" inputmode="numeric" pattern="[0-9]*" maxlength="20" value="${esc(b.ad_slot || '')}" placeholder="예: 8471887811"></label>
              <label class="adm-field"><span>광고 형식</span><select name="ad_format">
                <option value="" ${b.ad_format === 'auto' || b.ad_format === 'fluid' ? '' : 'selected'}>고정 크기 (가로 × 세로 px)</option>
                <option value="auto" ${b.ad_format === 'auto' ? 'selected' : ''}>반응형 (auto · 영역 가로 꽉 참)</option>
              </select></label>
              <label class="adm-field"><span>가로 px <small>고정 크기일 때 (예: 720 · 970 · 300 · 120 · 160)</small></span><input type="number" name="ad_width" min="0" max="2000" step="1" value="${Number(b.ad_width) || 0}"></label>
              <label class="adm-field"><span>세로 px <small>고정 크기일 때 (예: 90 · 100 · 240 · 600)</small></span><input type="number" name="ad_height" min="0" max="2000" step="1" value="${Number(b.ad_height) || 0}"></label>
            </div>
            <p class="adm-hint">고정 크기는 AdSense에서 만든 단위와 같은 px로 적어 주세요. 노출 기기는 위 ‘배너 정보’의 <b>전체 / PC만 표시 / 모바일만 표시</b> 단추로 고릅니다(PC만 표시는 모바일 680px 이하에서, 모바일만 표시는 PC에서 숨김). 고정 크기 예: 기사 하단 PC 720×90·970×90, 모바일 320×100, 우측 사이드 300×100, 좌측 날개 120×240·160×600.</p>
          </div>
        </section>
        <section class="adm-card" id="noticeFields">
          <header class="adm-card-head"><h2>공고 · 안내 원문 <span class="adm-muted">배너 클릭 시 열리는 페이지 (/banner/${b.id || ':id'})</span></h2></header>
          <p class="adm-hint">연결 URL을 비워 두고 아래 <strong>공고문 내용</strong>이나 <strong>원문 포스터 이미지</strong>를 입력하면, 배너를 누를 때 깔끔한 <strong>‘공고 · 안내 원문 보기’</strong> 페이지가 열립니다. 링크 URL을 넣은 경우에는 링크 URL로 이동합니다.</p>
          <label class="adm-field"><span>공고문 · 안내 내용 <small>(선택 · 빈 줄로 문단 구분, 최대 5000자)</small></span><textarea name="notice_body" rows="6" maxlength="5000" placeholder="예: 신청 기간 2027.1.5~1.31 / 지원 대상 세종시 소상공인 / 문의 044-000-0000">${esc(b.notice_body || '')}</textarea></label>
          <div class="img-edit">
            <div class="img-preview banner-preview" id="noticePreview">${b.notice_image ? `<img src="${esc(b.notice_image)}" alt="공고 원문 포스터">` : '<span>원문 포스터 미리보기</span>'}</div>
            <div class="img-fields">
              <label class="adm-field"><span>원문 포스터 이미지 업로드 <small>JPG·PNG·WebP·GIF, 20MB 이하 — 고화질 WebP로 자동 압축</small></span><input type="file" name="notice_image" accept="image/jpeg,image/png,image/gif,image/webp"></label>
              <label class="adm-field"><span>또는 포스터 이미지 URL</span><input type="url" name="notice_image_url" value="${/^https?:\/\//i.test(b.notice_image || '') ? esc(b.notice_image) : ''}" placeholder="https://..."></label>
              ${b.notice_image ? `<label class="adm-check"><input type="checkbox" name="remove_notice_image" value="1"><span>원문 포스터 이미지 삭제</span></label>` : ''}
            </div>
          </div>
        </section>
        <section class="adm-card" id="imageFields">
          <header class="adm-card-head"><h2>배너 이미지 / 영상</h2></header>
          <div class="img-edit">
            <div class="img-preview banner-preview" id="imgPreview">${b.image ? bannerMedia(b) : '<span>배너 미리보기</span>'}</div>
            <div class="img-fields">
              <label class="adm-field"><span>파일 업로드 <small>JPG·PNG·GIF·WebP·MP4, 20MB 이하</small></span><input type="file" name="image" accept="image/jpeg,image/png,image/gif,image/webp,video/mp4"></label>
              <label class="adm-field"><span>또는 이미지/영상 URL</span><input type="url" name="image_url" value="${/^https?:\/\//i.test(b.image || '') ? esc(b.image) : ''}" placeholder="https://..."></label>
            </div>
          </div>
          <p class="adm-hint">권장 규격(제작 2× 기준) — 헤더 띠배너 320×96(표시 높이 48px), 상단 2열 띠배너 1120×160(표시 568×80), 섹션 아래 띠배너 746×156(3열 표시 373×78 고정), 우측 사이드바(표시 300×80 · 권장 제작 600×160, 2배 고해상도), 기사 본문 배너 1200×180(가로 꽉 참), 상단 리더보드 1200×150, 메인 팝업 480×600. 모바일에서는 화면 폭에 맞춰 자동 축소됩니다. 온조 배너에서 만든 GIF·MP4를 그대로 올릴 수 있습니다.</p>
        </section>
      </div>
      <aside class="editor-side">
        <section class="adm-card">
          <header class="adm-card-head"><h2>게재 설정</h2></header>
          <label class="adm-field"><span>게재 시작 (한국시간)</span><input type="datetime-local" name="starts_at" value="${esc(toKstInput(b.starts_at))}"><small class="adm-hint">비워 두면 즉시 시작</small></label>
          <label class="adm-field"><span>게재 종료 (한국시간)</span><input type="datetime-local" name="ends_at" value="${esc(toKstInput(b.ends_at))}"><small class="adm-hint">비워 두면 기간 제한 없음</small></label>
          <label class="adm-check"><input type="checkbox" name="active" value="1" ${b.active ? 'checked' : ''}><span>배너 게재 ON</span></label>
          <label class="adm-field"><span>정렬 순서 <small>숫자가 작을수록 먼저</small></span><input type="number" name="sort" value="${Number(b.sort) || 0}" min="0" max="999"></label>
        </section>
      </aside>
    </div>
    <div class="editor-actions">
      <a class="btn-adm btn-adm-ghost" href="/admin/banners">취소</a>
      <button type="submit" class="btn-adm btn-adm-primary btn-adm-lg">${isNew ? '배너 등록' : '배너 수정 저장'}</button>
    </div>
  </form>
  <script>
  (function () {
    var sel = document.getElementById('bannerAdType');
    if (!sel) return;
    var af = document.getElementById('adsenseFields'), nf = document.getElementById('noticeFields'), imf = document.getElementById('imageFields');
    function sync() {
      var on = sel.value === 'adsense';
      if (af) af.style.display = on ? '' : 'none';
      if (nf) nf.style.display = on ? 'none' : '';
      if (imf) imf.style.display = on ? 'none' : '';
    }
    sel.addEventListener('change', sync);
    sync();
  })();
  </script>
  ${bannerGuideHtml()}`;
  return adminShell({ settings, user, csrf, title: isNew ? '새 배너 등록' : `배너 수정 #${b.id}`, active: 'banners', body, query });
}

/* ---------------------------------- comments (네티즌 의견) ---------------------------------- */

export function commentsPage({ settings, user, csrf, comments = [], query }) {
  const body = `
  <div class="adm-toolbar">
    <p class="adm-toolbar-note">기사 하단 ‘네티즌 의견’에 독자가 등록한 의견 ${nfmt(comments.length)}건입니다. <a href="/admin/settings#comments-setting">설정</a>에서 네티즌 의견 기능을 켜고 끌 수 있습니다.</p>
  </div>
  <section class="adm-card">
    ${comments.length ? `<div class="adm-table-wrap"><table class="adm-table">
      <thead><tr><th>번호</th><th>기사</th><th>의견</th><th>작성</th><th>관리</th></tr></thead>
      <tbody>${comments.map((c) => `<tr>
        <td class="td-num">${c.id}</td>
        <td class="td-title"><a href="/article/${c.article_id}" target="_blank" rel="noopener">${esc(truncate(c.article_title || '(삭제된 기사)', 34))}</a></td>
        <td><strong class="cm-adm-author">${esc(c.author_name)}</strong><p class="cm-adm-text">${esc(truncate(c.content, 140))}</p></td>
        <td class="td-time">${esc(fmtDateTime(c.created_at))}</td>
        <td class="td-actions"><form method="post" action="/admin/comments/${c.id}/delete" data-confirm="이 의견을 삭제하시겠습니까?"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-xs btn-adm-danger">삭제</button></form></td>
      </tr>`).join('')}</tbody>
    </table></div>` : `<div class="adm-empty">등록된 네티즌 의견이 없습니다.</div>`}
  </section>`;
  return adminShell({ settings, user, csrf, title: '네티즌 의견 관리', active: 'comments', body, query });
}

/* ---------------------------------- categories ---------------------------------- */

export function categoriesPage({ settings, user, csrf, cats = [], parents = [], query }) {
  const preParent = Number(query && query.get ? query.get('parent') : 0) || 0;
  const parentChoices = parents.length ? parents : topCategories(cats);
  const parentSelect = (selected, { excludeId = 0, disable = false } = {}) => {
    const opts = ['<option value="">최상위 카테고리 (1차 메뉴)</option>'];
    for (const p of parentChoices) {
      if (excludeId && Number(p.id) === Number(excludeId)) continue;
      opts.push(`<option value="${p.id}" ${Number(selected) === Number(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`);
    }
    return `<select class="cat-in cat-in-parent" name="parent_id" aria-label="상위 메뉴"${disable ? ' disabled title="하위 메뉴가 있는 카테고리는 다른 카테고리 아래로 옮길 수 없습니다"' : ''}>${opts.join('')}</select>`;
  };
  const rowForm = (c, { childCount = 0, isChild = false } = {}) => `<form method="post" action="/admin/categories/save" class="cat-row-form" id="catForm${c.id}">
          <input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="id" value="${c.id}">
          <input class="cat-in cat-in-sort" type="number" name="sort" value="${c.sort}" min="0" max="999" aria-label="순서">
          <input class="cat-in cat-in-name" type="text" name="name" value="${esc(c.name)}" maxlength="20" required aria-label="이름">
          <input class="cat-in cat-in-slug" type="text" name="slug" value="${esc(c.slug)}" maxlength="40" aria-label="슬러그">
          ${parentSelect(c.parent_id, { excludeId: c.id, disable: !isChild && childCount > 0 })}
          <span class="cat-count">${nfmt(c.count)}건</span>
        </form>`;
  const maxSort = cats.length ? Math.max(...cats.map((c) => Number(c.sort) + 1)) : 0;
  const roots = topCategories(cats);
  const rows = [];
  for (const c of roots) {
    const kids = cats.filter((k) => k.parent_id != null && Number(k.parent_id) === Number(c.id));
    rows.push(`<tr class="cat-row${kids.length ? ' has-children' : ''}" data-cat-slug="${esc(c.slug)}" data-parent-id="" data-row="top">
        <td colspan="5">${rowForm(c, { childCount: kids.length })}</td>
        <td><button type="submit" form="catForm${c.id}" class="btn-adm btn-adm-xs btn-adm-primary">저장</button></td>
        <td class="td-actions">
          <a class="btn-adm btn-adm-xs btn-adm-ghost cat-add-child" href="/admin/categories?parent=${c.id}#addCat">＋ 하위 메뉴</a>
          <a class="btn-adm btn-adm-xs btn-adm-ghost" href="/category/${encodeURIComponent(c.slug)}" target="_blank" rel="noopener">보기</a>
          <form method="post" action="/admin/categories/${c.id}/delete" data-confirm="${esc(c.name)} 카테고리를 삭제하시겠습니까?${kids.length ? ` 하위 카테고리 ${nfmt(kids.length)}개는 1차 메뉴로 옮겨집니다.` : ''} 소속 기사는 '미분류'로 남습니다."><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-xs btn-adm-danger">삭제</button></form>
        </td>
      </tr>`);
    for (const k of kids) {
      rows.push(`<tr class="cat-row is-child" data-cat-slug="${esc(k.slug)}" data-parent-id="${c.id}" data-row="child">
        <td colspan="5"><div class="cat-child-wrap"><span class="cat-branch" aria-hidden="true">↳</span>${rowForm(k, { isChild: true })}</div></td>
        <td><button type="submit" form="catForm${k.id}" class="btn-adm btn-adm-xs btn-adm-primary">저장</button></td>
        <td class="td-actions">
          <a class="btn-adm btn-adm-xs btn-adm-ghost" href="/category/${encodeURIComponent(k.slug)}" target="_blank" rel="noopener">보기</a>
          <form method="post" action="/admin/categories/${k.id}/delete" data-confirm="${esc(k.name)} 하위 카테고리를 삭제하시겠습니까? 소속 기사는 '미분류'로 남습니다."><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-xs btn-adm-danger">삭제</button></form>
        </td>
      </tr>`);
    }
  }
  const topCount = roots.length;
  const childCount = cats.length - topCount;
  const body = `
  <section class="adm-card" id="addCat">
    <header class="adm-card-head"><h2>새 카테고리 추가</h2></header>
    <form method="post" action="/admin/categories/save" class="inline-form">
      <input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="id" value="">
      <label class="adm-field"><span>이름</span><input type="text" name="name" required maxlength="20" placeholder="예: 스포츠 · 세종"></label>
      <label class="adm-field"><span>슬러그 (URL) <small>비우면 자동 생성</small></span><input type="text" name="slug" maxlength="40" placeholder="예: sports · sejong"></label>
      <label class="adm-field"><span>상위 메뉴 <small>고르면 2차 하위 메뉴로 추가</small></span>${parentSelect(preParent)}</label>
      <label class="adm-field field-narrow"><span>순서</span><input type="number" name="sort" value="${maxSort}" min="0" max="999"></label>
      <button type="submit" class="btn-adm btn-adm-primary">추가</button>
    </form>
    <p class="adm-hint">상위 메뉴를 비우면 1차 메뉴(상단 내비)로, 고르면 그 아래 <strong>2차 하위 메뉴</strong>로 추가됩니다. 상단 메뉴에서 하위 메뉴가 있는 카테고리(예: 지역)에 마우스를 올리거나 클릭하면 <strong>설정의 ‘2차 메뉴 펼침 방식’</strong>(가로 한 줄 / 세로 드롭다운)대로 펼쳐집니다. ‘전체’ 메뉴는 자동으로 맨 앞에 붙고 전체기사 목록(/articles)으로 연결됩니다.</p>
  </section>
  <section class="adm-card">
    <header class="adm-card-head"><h2>카테고리 목록</h2><span class="adm-muted">1차 ${nfmt(topCount)}개 · 2차 ${nfmt(childCount)}개</span></header>
    ${cats.length ? `<div class="adm-table-wrap"><table class="adm-table cats-table">
      <thead><tr><th>순서</th><th>이름</th><th>슬러그</th><th>상위 메뉴</th><th>기사 수</th><th>저장</th><th>관리</th></tr></thead>
      <tbody>${rows.join('')}</tbody>
    </table></div>` : `<div class="adm-empty">카테고리가 없습니다.</div>`}
  </section>`;
  return adminShell({ settings, user, csrf, title: '카테고리 관리', active: 'categories', body, query });
}

/* ---------------------------------- reports ---------------------------------- */

export function reportsPage({ settings, user, csrf, reports, query }) {
  const body = `
  <div class="adm-toolbar">
    <p class="adm-toolbar-note">독자 제보 폼(<code>/report</code>)으로 접수된 제보입니다. 확인 후 취재에 활용하세요.</p>
  </div>
  ${reports.length ? `<div class="report-cards">${reports.map((r) => `
    <article class="adm-card report-card${r.status === 'new' ? ' is-new' : ''}">
      <header class="report-head">
        <div><span class="badge badge-${r.status === 'new' ? 'warn' : 'ok'}">${r.status === 'new' ? '확인 대기' : '처리 완료'}</span><strong class="report-no">제보 #${r.id}</strong><span class="td-sub">${esc(fmtDateTime(r.created_at))}</span></div>
        <div class="td-actions">
          ${r.status === 'new'
            ? `<form method="post" action="/admin/reports/${r.id}/status"><input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="status" value="done"><button type="submit" class="btn-adm btn-adm-xs btn-adm-primary">처리 완료</button></form>`
            : `<form method="post" action="/admin/reports/${r.id}/status"><input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="status" value="new"><button type="submit" class="btn-adm btn-adm-xs btn-adm-ghost">다시 열기</button></form>`}
          <form method="post" action="/admin/reports/${r.id}/delete" data-confirm="이 제보를 삭제하시겠습니까?"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-xs btn-adm-danger">삭제</button></form>
        </div>
      </header>
      <h3 class="report-title">${esc(r.title || '(제목 없음)')}</h3>
      <p class="report-body">${esc(r.body).replace(/\n/g, '<br>')}</p>
      <dl class="kv kv-sm report-meta">
        <dt>제보자</dt><dd>${esc(r.name || '익명')}</dd>
        <dt>연락처</dt><dd>${esc(r.contact)}</dd>
        <dt>이메일</dt><dd>${r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : '-'}</dd>
      </dl>
    </article>`).join('')}</div>` : `<section class="adm-card"><div class="adm-empty">아직 접수된 제보가 없습니다.</div></section>`}`;
  return adminShell({ settings, user, csrf, title: '제보 관리', active: 'reports', body, query, reportsNew: reports.filter((r) => r.status === 'new').length });
}

/* ---------------------------------- settings ---------------------------------- */

/* v14.20: D타입 홈 모듈 관리자 행 — 순서 이동(▲/▼) · 노출 ON/OFF · 개수/높이 옵션 */
function homeModuleRow(m, categories, pos) {
  const def = HOME_MODULE_BY_TYPE[m.type] || { label: m.type, desc: '', opts: [] };
  const label = moduleLabel(m, categories);
  const optsHtml = (def.opts || []).map((o) => {
    const v = m.opts && m.opts[o.key] !== undefined ? m.opts[o.key] : o.def;
    if (o.type === 'bool') {
      return `<label class="hm-opt hm-opt-check"><input type="checkbox" data-hm-opt="${esc(o.key)}" ${v ? 'checked' : ''}><span>${esc(o.label)}</span></label>`;
    }
    // v15.04: 모듈 제목 같은 글자 옵션(text) — 예) 롱폼 영상 제목 ‘굿뉴스TV’, 쇼츠 제목 ‘쇼츠’
    if (o.type === 'text') {
      return `<label class="hm-opt hm-opt-text"><span>${esc(o.label)}</span><input type="text" data-hm-opt="${esc(o.key)}" maxlength="${Number(o.max) || 24}" value="${esc(String(v == null ? '' : v))}" placeholder="${esc(o.placeholder || '')}"></label>`;
    }
    return `<label class="hm-opt"><span>${esc(o.label)}</span><input type="number" data-hm-opt="${esc(o.key)}" min="${o.min}" max="${o.max}" step="${o.step || 1}" value="${esc(String(v))}"></label>`;
  }).join('');
  return `<li class="hm-item${m.on === false ? ' is-off' : ''}" data-hm-id="${esc(m.id)}" data-hm-type="${esc(m.type)}"${m.type === 'cat_feed' ? ` data-hm-slug="${esc(m.slug || '')}"` : ''}>
        <span class="hm-pos" data-hm-pos>${pos}</span>
        <div class="hm-info">
          <strong class="hm-name">${esc(label)} <em class="hm-kind">${esc(((m.type === 'cat_feed' && m.opts && m.opts.compact) ? 'side' : (HOME_MODULE_BY_TYPE[m.type] || {}).kind) === 'side' ? '오른쪽 사이드' : ((HOME_MODULE_BY_TYPE[m.type] || {}).kind === 'full' ? '전체 폭' : '본문 칼럼'))}</em></strong>
          <small class="hm-desc">${esc(def.desc || '')}</small>
          ${optsHtml ? `<div class="hm-opts">${optsHtml}</div>` : ''}
        </div>
        <label class="hm-toggle"><input type="checkbox" data-hm-on ${m.on === false ? '' : 'checked'}><span>노출</span></label>
        <span class="hm-move">
          <button type="button" class="hm-btn" data-hm-up aria-label="위로 이동" title="위로 이동">▲</button>
          <button type="button" class="hm-btn" data-hm-down aria-label="아래로 이동" title="아래로 이동">▼</button>
          <button type="button" class="hm-btn hm-del" data-hm-del aria-label="모듈 빼기" title="모듈 빼기">✕</button>
        </span>
      </li>`;
}

// v14.25: 마우스 커서를 따라다니는 캐릭터(온조 친구) 설정 필드 — 고객사(admin)·본사(hq) 설정 화면 공용
function cursorPetFields(s) {
  const cur = cursorPetType(s);
  const on = String(s.cursor_pet_enabled || '') === '1';
  const opts = Object.entries(CURSOR_PET_TYPES).map(([id, p]) => `
        <label class="pet-opt">
          <input type="radio" name="cursor_pet_type" value="${esc(id)}" ${cur === id ? 'checked' : ''}>
          <span class="pet-opt-box">
            <img src="/assets/mascots/${esc(p.file)}" alt="${esc(p.label)}" width="56" height="56" loading="lazy" decoding="async">
            <strong>${esc(p.label)}</strong>
            <small>${esc(p.desc)}</small>
          </span>
        </label>`).join('');
  return `
      <label class="adm-check"><input type="checkbox" name="cursor_pet_enabled" value="1" ${on ? 'checked' : ''}><span><strong>마우스 따라다니는 캐릭터 사용 (ON/OFF)</strong> — 켜면 독자 화면에서 아주 작은 캐릭터(30px)가 마우스 커서를 부드럽게 따라다닙니다. 끄면 표시되지 않습니다 (기본 OFF).</span></label>
      <span class="adm-label">캐릭터 이미지 선택 <small style="font-weight:400;color:var(--ink-4)">— 선택한 캐릭터가 독자 화면 커서에 붙어 30px 크기로 따라다닙니다</small></span>
      <div class="pet-pick-grid">${opts}
      </div>
      <p class="adm-hint">PC(마우스)에서만 보이고, 모바일·터치 기기와 ‘애니메이션 줄이기’ 설정에서는 자동으로 숨겨집니다. 기사 읽기에 방해되지 않도록 <code>pointer-events: none</code> · 아주 작은 크기로 표시합니다.</p>`;
}

/* ---------------------------------- v14.55 회원 · 권한 관리 (/admin/users, admin·hq 전용) ---------------------------------- */

export function usersPage({ settings, user, csrf, users = [], query }) {
  const actorRole = normalizeRole(user && user.role);
  const actorIsHq = actorRole === 'hq';
  const ROLE_KEYS_UI = ['reader', 'reporter', 'admin']; // hq 옵션은 어떤 경우에도 노출하지 않는다
  const labelOf = (r) => ({ reader: '일반독자', reporter: '기자', admin: '관리자', hq: '온조 본사' }[r] || r);
  const list = Array.isArray(users) ? users : [];
  const adminCount = list.filter((u) => normalizeRole(u.role) === 'admin').length;
  const rowHtml = (u) => {
    const role = normalizeRole(u.role);
    const isSelf = !!u.isSelf;
    const locked = isSelf || role === 'hq' || (role === 'admin' && !actorIsHq);
    const perms = parsePermissions(u.permissions || {});
    const uid = Number(u.id) || 0;
    const roleCell = locked
      ? `<span class="role-pill role-${role}">${esc(labelOf(role))}</span><input type="hidden" name="role" value="${role}">`
      : `<select name="role" class="adm-role-select" aria-label="${esc(u.username)} 역할">${ROLE_KEYS_UI.map((r) => `<option value="${r}" ${role === r ? 'selected' : ''}>${esc(labelOf(r))}</option>`).join('')}</select>`;
    const disabled = locked ? ' disabled' : '';
    const note = isSelf ? '<span class="adm-user-note">본인 계정</span>' : (locked ? `<span class="adm-user-note">보호 계정</span>` : '');
    // v15.32: 관리 열 — [비밀번호 재설정](행별 인라인 폼) + [삭제](확인 후 DELETE · 자기 자신·마지막 admin·hq 차단)
    //   역할 변경 보호(locked)와 별개로, 다른 관리자 계정의 비밀번호 재설정·삭제는 관리자(admin)·본사(hq)가 할 수 있다.
    const manageLocked = isSelf || role === 'hq';
    const lastAdminBlock = role === 'admin' && adminCount <= 1;
    const manageCell = manageLocked
      ? `<span class="adm-user-note">${isSelf ? '본인 — 설정에서 변경' : '—'}</span>`
      : `<details class="user-reset-details"><summary class="btn-adm btn-adm-xs btn-adm-ghost">비밀번호 재설정</summary>
          <form method="post" action="/admin/users/${uid}/password" class="user-reset-form" autocomplete="off">
            <input type="hidden" name="_csrf" value="${esc(csrf)}">
            ${pwWrap('<input type="password" name="password" minlength="6" maxlength="200" placeholder="새 비밀번호 (6자 이상)" autocomplete="new-password" required aria-label="' + esc(u.username) + ' 새 비밀번호">')}
            <button type="submit" class="btn-adm btn-adm-xs btn-adm-primary">재설정</button>
          </form>
        </details>
        ${lastAdminBlock ? '<span class="adm-user-note user-del-block">마지막 관리자는 삭제할 수 없습니다</span>' : `<form method="post" action="/admin/users/${uid}/delete" class="user-del-form" onsubmit="return confirm('이 계정을 삭제할까요? 되돌릴 수 없습니다.');"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button type="submit" class="btn-adm btn-adm-xs btn-adm-danger">삭제</button></form>`}`;
    return `<tr data-user-id="${uid}" data-username="${esc(u.username || '')}" data-role="${esc(role)}">
      <td class="td-users-id"><strong>${esc(u.username || '')}</strong>${note}</td>
      <td>${esc(role === 'reporter' ? formatReporterName(u.displayName) : (u.displayName || ''))}</td>
      <td class="td-users-email">${esc(u.email || '—')}</td>
      <td class="td-users-role">
        <form method="post" action="/admin/users/${uid}/save" class="user-perm-form" id="userForm${uid}">
          <input type="hidden" name="_csrf" value="${esc(csrf)}">
          ${roleCell}
        </form>
      </td>
      <td class="td-users-perms">
        <label class="adm-check user-perm-check${disabled ? ' is-locked' : ''}"><input type="checkbox" name="perm_edit_published" value="1" form="userForm${uid}" ${perms.edit_published ? 'checked' : ''}${disabled}><span>출력된 기사 편집 <small>본인 기사 중 출력된 기사도 수정 저장</small></span></label>
        <label class="adm-check user-perm-check${disabled ? ' is-locked' : ''}"><input type="checkbox" name="perm_manage_banners" value="1" form="userForm${uid}" ${perms.manage_banners ? 'checked' : ''}${disabled}><span>배너 등록·수정·삭제 <small>배너 관리 메뉴 표시 · 배너 API 허용</small></span></label>
      </td>
      <td class="td-users-save">${locked ? '<span class="adm-user-note">—</span>' : `<button type="submit" form="userForm${uid}" class="btn-adm btn-adm-xs btn-adm-primary">저장</button>`}</td>
      <td class="td-users-manage">${manageCell}</td>
    </tr>`;
  };
  const body = `
  <div class="adm-toolbar">
    <p class="adm-toolbar-note">회원 ${nfmt(list.length)}명 · 일반독자는 회원가입 시 기본 역할입니다. 역할 분류(일반독자 ↔ 기자 ↔ 관리자)와 <strong>기자에게만 적용되는 추가 권한</strong> 2종(출력된 기사 편집 · 배너 등록·수정·삭제)을 회원별로 켜고 끌 수 있습니다. 출력·기사 삭제·설정·카테고리·제보·회원 관리는 관리자 전용입니다.</p>
    <details class="user-new-details">
      <summary class="btn-adm btn-adm-primary user-new-summary">+ 새 계정 등록</summary>
      <form method="post" action="/admin/users/new" class="user-new-form" autocomplete="off">
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        <h3>새 계정 등록</h3>
        <div class="user-new-grid">
          <label class="adm-field"><span>아이디 <em>*</em> <small>영문 소문자·숫자·._- 3~30자</small></span><input type="text" name="username" required maxlength="30" pattern="[a-z0-9][a-z0-9._\-]{2,29}" placeholder="예: honggd" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
          <label class="adm-field"><span>이름</span><input type="text" name="display_name" maxlength="40" placeholder="예: 홍길동"></label>
          <label class="adm-field"><span>이메일 <small>(선택)</small></span><input type="email" name="email" maxlength="120" placeholder="name@example.com"></label>
          <label class="adm-field"><span>역할</span><select name="role">${ROLE_KEYS_UI.map((r) => `<option value="${r}">${esc(labelOf(r))}</option>`).join('')}</select></label>
          <label class="adm-field"><span>초기 비밀번호 <em>*</em> <small>6자 이상</small></span>${pwWrap('<input type="password" name="password" required minlength="6" maxlength="200" placeholder="초기 비밀번호" autocomplete="new-password">')}</label>
        </div>
        <p class="adm-hint">등록한 계정은 본인이 로그인한 뒤 설정 화면에서 비밀번호를 바꿀 수 있습니다. 비밀번호는 scrypt 해시로만 저장합니다.</p>
        <div class="user-new-actions"><button type="submit" class="btn-adm btn-adm-primary">계정 등록</button></div>
      </form>
    </details>
  </div>
  <section class="adm-card">
    ${list.length ? `<div class="adm-table-wrap"><table class="adm-table users-table">
      <thead><tr><th>아이디</th><th>이름</th><th>이메일</th><th>역할</th><th>기자 추가 권한 (ON/OFF)</th><th>저장</th><th>관리</th></tr></thead>
      <tbody>${list.map(rowHtml).join('')}</tbody>
    </table></div>` : '<div class="adm-empty">등록된 회원이 없습니다.</div>'}
    <p class="adm-hint">· <strong>[비밀번호 재설정]</strong>으로 새 비밀번호를 지정하면 scrypt 해시로 다시 저장되고, 그 계정의 기존 로그인 세션은 모두 로그아웃됩니다. · 본인 비밀번호는 설정 화면에서 바꿉니다. · ${actorIsHq ? '관리자·온조 본사 계정과 본인 계정은' : '관리자·본인 계정은'} 역할을 바꿀 수 없고, 본인 계정과 온조 본사(hq) 계정은 삭제할 수 없습니다. 마지막 관리자 계정도 삭제할 수 없습니다.</p>
    <p class="adm-hint" data-reporter-name-hint>· 기자명 통일 — 이름만 등록해도(“박우숙”) 화면에는 <strong>‘박우숙 기자’</strong>로 자동으로 보입니다. 이미 ‘기자’·‘특파원’·‘편집국’·‘편집장’·‘대표’·‘발행인’ 같은 직함·부서로 끝나는 이름에는 ‘기자’를 또 붙이지 않습니다.</p>
  </section>`;
  return adminShell({ settings, user, csrf, title: '회원 · 권한 관리', active: 'users', body, query });
}

/* ---------------------------------- v14.99: 🔴 LIVE 생중계 카드 ---------------------------------- */

/**
 * /admin/settings 맨 위에 붙는 🔴 LIVE 생중계 카드 —
 *  · 상태 배지(🔴 방송 중 · 자동 종료 17:15  vs  꺼짐) + 큼직한 [🔴 LIVE ON] / [■ LIVE OFF] 원클릭 토글
 *  · 유튜브 라이브 주소 · 채널 ID(선택) · 방송 제목(1줄) · 자동 OFF 안전 타이머(1/2/3시간 · 기본 2시간)
 *  · [유튜브에서 바로 열기] 확인 링크 — 모바일 390px에서도 한 손으로 누르는 큰 버튼(admin.css .live-btn)
 *  · 폼 전송은 POST /admin/api/live (관리자·본사 전용 · CSRF) — JS 없이도 1탭 ON/OFF 동작.
 *  · 방송 중이면 20초마다 /api/live/status 로 자동 종료를 확인해 저절로 ‘꺼짐’으로 바뀜다.
 */
export function liveSettingsCard({ settings: s = {}, csrf = '' }) {
  const lv = liveView(s);
  const enabled = String(s.live_enabled || '') === '1';
  const p = parseLiveUrl(s.live_url);
  const urlVal = p.ok ? p.watchUrl : String(s.live_url || '');
  const hours = normalizeLiveAutoOffHours(s.live_auto_off_hours);
  const channelVal = p.ok && p.kind === 'channel' ? p.channelId : normalizeLiveChannelId(s.live_channel_id);
  // v15.16: ON(방송 중)일 때만 파동 링 + 전파 물결 아이콘이 살아 움직인다. OFF 는 정적 회색 점(애니메이션 0).
  // v15.17: ON 배지는 전파 물결 아이콘 1개(가운데 점 + 파동 링 + 아크)만 — 별도 빨간 도트·🔴 이모지 제거(중복 점 0).
  const badge = lv
    ? `<span class="live-state is-on" data-live-state>${liveWavesSvg()}방송 중 · 자동 종료 ${esc(lv.autoOffLabel || '')}</span>`
    : (enabled
      ? '<span class="live-state is-off" data-live-state><span class="live-dot" aria-hidden="true"></span>꺼짐 · 자동 종료 시간이 지나 홈에서 숨김</span>'
      : '<span class="live-state is-off" data-live-state><span class="live-dot" aria-hidden="true"></span>꺼짐</span>');
  // v15.16: 방송 중이면 큰 버튼 옆에 살아 움직이는 [ON AIR] 배지(파동 링 + 전파 물결) — OFF 면 렌더하지 않는다.
  const onAir = lv ? `<span class="live-onair" data-live-onair aria-label="방송 중 ON AIR">${liveWavesSvg()}ON AIR</span>` : '';
  const timerOpts = [['1', '1시간 후 자동 닫힘'], ['2', '2시간 후 자동 닫힘 (기본)'], ['3', '3시간 후 자동 닫힘']];
  if (hours === '0') timerOpts.unshift(['0', '사용 안 함 (수동 OFF만)']);
  const optionHtml = timerOpts.map(([v, label]) => `<option value="${v}" ${hours === v ? 'selected' : ''}>${label}</option>`).join('');
  const toggleBtn = lv
    ? '<button type="submit" name="action" value="off" class="live-btn live-btn-off" data-live-toggle>■ LIVE OFF</button>'
    : '<button type="submit" name="action" value="on" class="live-btn live-btn-on" data-live-toggle>🔴 LIVE ON</button>';
  const openLink = p.ok ? `<a class="live-open-link" href="${esc(p.watchUrl)}" target="_blank" rel="noopener noreferrer">유튜브에서 바로 열기 ↗</a>` : '';
  const script = '<script>(function(){var c=document.querySelector("[data-live-card]");if(!c||c.getAttribute("data-live-on")!=="1")return;var n=0;var t=setInterval(function(){if(++n>60){clearInterval(t);return;}fetch("/api/live/status",{cache:"no-store"}).then(function(r){return r.json();}).then(function(j){if(j&&j.ok&&j.live===false){clearInterval(t);location.reload();}}).catch(function(){});},20000);})();</script>';
  return `<section class="adm-card live-card" id="live" data-live-card data-live-on="${lv ? '1' : '0'}">
      <header class="adm-card-head live-card-head"><h2>🔴 LIVE 생중계 <span class="adm-muted">홈 맨 위 16:9 생중계 창</span></h2>${badge}</header>
      <form method="post" action="/admin/api/live" class="live-form" id="liveForm">
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        <div class="live-big-row">${toggleBtn}${onAir}${openLink}</div>
        <p class="adm-hint">유튜브 라이브를 먼저 켠 뒤(폰·DJI Mimo 등) 주소를 넣고 <strong>[🔴 LIVE ON]</strong> 한 번만 누르면 홈에 바로 뜰니다. 방송이 끝나면 안전 타이머(자동 OFF)와 유튜브 종료 감지로 <strong>스스로 꺼집니다</strong>.</p>
        <div class="live-fields">
          <label class="adm-field"><span>유튜브 라이브 주소</span><input type="text" name="live_url" value="${esc(urlVal)}" maxlength="300" inputmode="url" autocomplete="off" placeholder="https://www.youtube.com/@채널/live"></label>
          <label class="adm-field"><span>유튜브 채널 ID <small>(선택 — @handle/live 임베드용 · 비우면 저장할 때 자동 확인)</small></span><input type="text" name="live_channel_id" value="${esc(channelVal)}" maxlength="40" autocomplete="off" placeholder="UC…"></label>
          <label class="adm-field"><span>방송 제목 <small>(1줄 · 비우면 ‘현장 생중계’)</small></span><input type="text" name="live_title" value="${esc(String(s.live_title || ''))}" maxlength="60" placeholder="현장 생중계"></label>
          <label class="adm-field"><span>자동 OFF 안전 타이머</span><select name="live_auto_off_hours">${optionHtml}</select></label>
        </div>
        <div class="live-sub-row"><button type="submit" name="action" value="save" class="btn-adm btn-adm-ghost">주소·제목·타이머 저장</button><span class="adm-hint">저장만 하면 방송은 켜지지 않습니다(꺼짐 유지).</span></div>
      </form>
      ${script}
    </section>`;
}

// v15.12: 사진 워터마크 설정 카드 — 사이트 전체 기본 설정(켬/끔 · 텍스트/로고 · 투명도 · 9칸 위치 · 크기) + 실시간 미리보기
// v15.13: 기본 로고(사이트 로고 자동 참조) · 로고 색상 톤(흰색/옅은 회색/원본) · 하단 여백 상향(위·아래 6.5% · 좌·우 4.5%)
function watermarkSettingsCard(s) {
  const wm = watermarkFromSettings(s);
  const rawLogo = String(s.watermark_logo || '').trim();
  const logoMode = (rawLogo === WATERMARK_SITE_LOGO || !rawLogo) ? 'site' : 'custom';
  const logoSrc = wm.logo || '';
  const tone = wm.tone;
  const opacity = clampWatermarkOpacity(s.watermark_opacity);
  const pos = normalizeWatermarkPosition(s.watermark_position);
  const sizeKey = normalizeWatermarkSize(s.watermark_size);
  const posIcon = { tl: '↖', tc: '↑', tr: '↗', ml: '←', mc: '●', mr: '→', bl: '↙', bc: '↓', br: '↘' };
  const posRadios = Object.entries(WATERMARK_POSITIONS).map(([k, label]) => `<label class="wm-pos" title="${esc(label)}"><input type="radio" name="watermark_position" value="${k}" ${pos === k ? 'checked' : ''}><span class="wm-pos-ico" aria-hidden="true">${posIcon[k] || '•'}</span><span class="wm-pos-name">${esc(label)}</span></label>`).join('');
  return `<section class="adm-card" id="watermark">
    <header class="adm-card-head"><h2>사진 워터마크 <span class="adm-muted">전체 기본 설정 · 기사별로 따로 켜고 끄기</span></h2><span class="plan-badge" id="wmStateBadge">${wm.enabled ? '기본 ON' : '기본 OFF'}</span></header>
    <p class="adm-hint">새로 올리는 기사 사진(대표·본문)을 WebP로 저장할 때 <strong>딱 한 번만</strong> 사진 원본에 합성합니다. 이미 올라간 사진과 사진방의 기존 사진은 바뀌지 않습니다. 여기서 ‘기본 켜기’를 켜 두면 기사 작성 화면의 <strong>‘이 기사에 워터마크 적용’</strong>이 기본으로 체크되고, 기사마다 1클릭으로 켜고 끌 수 있습니다.</p>
    <label class="adm-check wm-enable"><input type="checkbox" name="watermark_enabled" value="1" id="wmEnabled" ${wm.enabled ? 'checked' : ''}><span><strong>사진 워터마크 기본 켜기 (전체 설정)</strong> — 끄면 기본은 꺼짐이고 기사별 체크로만 합성합니다 (기본 OFF)</span></label>
    <div class="adm-row-2">
      <label class="adm-field"><span>워터마크 종류 <small>기본은 로고 — 사이트 로고를 그대로 씁니다</small></span>
        <select name="watermark_type" id="wmType">
          <option value="logo" ${wm.typeSetting === 'logo' ? 'selected' : ''}>로고 이미지 — 사이트 로고 자동 (기본)</option>
          <option value="text" ${wm.typeSetting === 'text' ? 'selected' : ''}>텍스트 — ‘© 제호’ 등 글자</option>
        </select>
      </label>
      <label class="adm-field"><span>로고 색상 <small>로고 원본 색을 흰색·옅은 회색으로 바꿉니다</small></span>
        <select name="watermark_logo_tone" id="wmLogoTone">
          ${Object.entries(WATERMARK_LOGO_TONES).map(([k, v]) => `<option value="${k}" ${tone === k ? 'selected' : ''}>${esc(v.label)}${k === 'white' ? ' (기본)' : ''}${v.color ? ` · ${v.color}` : ''}</option>`).join('')}
        </select>
      </label>
    </div>
    <label class="adm-field" id="wmTextRow"${wm.typeSetting === 'text' ? '' : ' hidden'}><span>텍스트 내용 <small>비우면 ‘© ${esc(s.site_name || '제호')}’ 자동</small></span>
      <input type="text" name="watermark_text" id="wmText" value="${esc(s.watermark_text || '')}" maxlength="60" placeholder="© ${esc(s.site_name || '제호')}" autocomplete="off">
    </label>
    <div class="logo-edit wm-logo-edit" id="wmLogoRow"${wm.typeSetting === 'logo' ? '' : ' hidden'}>
      <div class="logo-preview"><span class="wm-logo-preview-tone wm-tone-${tone}">${logoSrc ? `<img src="${esc(logoSrc)}" alt="워터마크 로고">` : '<em>로고 이미지 미등록 — 텍스트로 대체</em>'}</span></div>
      <div class="logo-fields">
        <label class="adm-field"><span>워터마크 로고 업로드 <small>PNG·WebP(투명 배경 권장) — JPEG·GIF도 가능</small></span><input type="file" name="watermark_logo" id="wmLogoFile" accept="image/png,image/jpeg,image/webp,image/gif"></label>
        <label class="adm-field"><span>또는 로고 URL</span><input type="url" name="watermark_logo_url" id="wmLogoUrl" value="${/^https?:\/\//i.test(rawLogo) ? esc(rawLogo) : ''}" placeholder="https://..."></label>
        <label class="adm-check"><input type="checkbox" name="watermark_logo_site" value="1" id="wmLogoSite" ${logoMode === 'site' ? 'checked' : ''}><span>사이트 로고 재사용 (기본) — 언론사 기본 정보의 로고 이미지(${esc(s.logo_url ? '등록됨' : '미등록')})</span></label>
        ${logoMode === 'custom' ? '<label class="adm-check"><input type="checkbox" name="remove_watermark_logo" value="1"><span>워터마크 로고 삭제 (사이트 로고로 되돌림)</span></label>' : ''}
      </div>
    </div>
    <div class="adm-row-2">
      <label class="adm-field"><span>투명도 <small><output id="wmOpacityOut" for="wmOpacity">${opacity}</output>% (${WATERMARK_OPACITY.min}~${WATERMARK_OPACITY.max}% · 기본 ${WATERMARK_OPACITY.def}%)</small></span>
        <input type="range" name="watermark_opacity" id="wmOpacity" min="${WATERMARK_OPACITY.min}" max="${WATERMARK_OPACITY.max}" step="1" value="${opacity}">
      </label>
      <label class="adm-field"><span>크기 <small>사진 가로 폭 대비 워터마크 폭 비율</small></span>
        <select name="watermark_size" id="wmSize">
          ${Object.entries(WATERMARK_SIZES).map(([k, v]) => `<option value="${k}" ${sizeKey === k ? 'selected' : ''}>${esc(v.label)} (${v.pct}%${k === 'md' ? ' · 기본' : ''})</option>`).join('')}
        </select>
      </label>
    </div>
    <div class="wm-position-field">
      <span class="adm-label">위치 (9칸 중 선택) <small>사진의 어느 모서리·가운데에 넣을지</small></span>
      <div class="wm-pos-grid" role="radiogroup" aria-label="워터마크 위치">${posRadios}</div>
    </div>
    <div class="wm-preview-wrap">
      <span class="adm-label">미리보기 <small>실제 합성과 같은 비율·투명도 · 위·아래 여백 6.5% · 좌우 여백 4.5% — 아래 ‘설정 저장’을 눌러야 적용됩니다</small></span>
      <div class="wm-preview" id="wmPreview" data-type="${wm.typeSetting}" data-tone="${tone}" data-pos="${pos}" data-size="${sizeKey}" data-opacity="${opacity}" data-text="${esc(wm.text)}" data-logo="${esc(logoSrc)}" data-site-logo="${esc(s.logo_url || '')}" data-fallback-text="${esc(`© ${s.site_name || '제호'}`)}" data-logo-ratio="${WATERMARK_SIZES[sizeKey].ratio}">
        <div class="wm-preview-photo" aria-hidden="true"><span class="wm-preview-badge">사진 미리보기</span></div>
        <div class="wm-preview-mark is-${pos}" id="wmPreviewMark" aria-hidden="true">
          <span class="wm-preview-text" id="wmPreviewText">${esc(wm.text)}</span>
          <img class="wm-preview-logo" id="wmPreviewLogo" src="${logoSrc ? esc(logoSrc) : ''}" alt=""${logoSrc ? '' : ' hidden'}>
        </div>
      </div>
      <p class="adm-hint wm-preview-hint" id="wmPreviewHint">${wm.logoMissing ? '로고 이미지가 없어 텍스트 워터마크로 대체됩니다.' : (logoMode === 'custom' ? '워터마크 로고: 직접 올린 로고' : '워터마크 로고: 사이트 로고 자동 (위치 여백 위·아래 6.5% · 좌우 4.5%)')}</p>
    </div>
  </section>`;
}

export function settingsPage({ settings, user, csrf, storage, categories = [], query }) {
  const s = settings;
  // v14.32: 고객사(role=admin)·본사(hq) 모두 같은 표준 설정 화면을 본다.
  //   단, 홈페이지 레이아웃 유형(타입 카드)과 홈 모듈 배치는 온조 본사(hq) 전용으로 잠근다(아래 isHq 조건).
  const isHq = user.role === 'hq';
  const passwordCard = `<section class="adm-card adm-pw-card" id="password">
      <header class="adm-card-head"><h2>관리자 비밀번호 변경</h2></header>
      <form method="post" action="/admin/password" class="pw-form">
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        <label class="adm-field"><span>현재 비밀번호</span>${pwWrap('<input type="password" name="current" autocomplete="current-password" required>')}</label>
        <label class="adm-field"><span>새 비밀번호 <small>6자 이상</small></span>${pwWrap('<input type="password" name="next" autocomplete="new-password" minlength="6" required>')}</label>
        <label class="adm-field"><span>새 비밀번호 확인</span>${pwWrap('<input type="password" name="confirm" autocomplete="new-password" minlength="6" required>')}</label>
        <button type="submit" class="btn-adm btn-adm-primary">비밀번호 변경</button>
      </form>
    </section>`;
  const heroCats = topCategories(categories);
  const heroSel = String(s.hero_right_category_slug || 'politics');
  const sideOptions = (sel) => `<option value="">자동 (상위 카테고리 순)</option>` + (categories || []).map((c) => `<option value="${esc(c.slug)}" ${sel === c.slug ? 'selected' : ''}>${c.parent_id != null ? '↳ ' : ''}${esc(c.name)} (${esc(c.slug)})</option>`).join('');
  const heroCatOptions = heroCats.map((c) => `<option value="${esc(c.slug)}" ${heroSel === c.slug ? 'selected' : ''}>${esc(c.name)} (${esc(c.slug)})</option>`).join('') + (heroSel && !heroCats.some((c) => c.slug === heroSel) ? `<option value="${esc(heroSel)}" selected>${esc(heroSel)}</option>` : '');
  const currentType = SITE_TYPES[s.site_type] ? s.site_type : 'classic';
  // v14.85: 포털 제휴 — ZUM 전송 섹션(코드) · 뉴스랭키 인증키 설정 여부
  const zumSection = Object.hasOwn(ZUM_SECTIONS, String(s.zum_feed_section || '')) ? String(s.zum_feed_section) : '01';
  const rankeyOn = rankeyConfigured();
  const typeCards = Object.entries(SITE_TYPES).map(([key, t]) => `
    <button type="submit" name="site_type" value="${key}" class="type-card${currentType === key ? ' is-active' : ''}" aria-pressed="${currentType === key}">
      <span class="type-preview preview-${key}" aria-hidden="true">
        ${key === 'classic' ? '<i class="tp-bar"></i><i class="tp-hero"></i><i class="tp-hero-side"></i><i class="tp-rail"></i><i class="tp-g1"></i><i class="tp-g2"></i><i class="tp-g3"></i>'
          : key === 'magazine' ? '<i class="tp-hero-wide"></i><i class="tp-g1"></i><i class="tp-g2"></i><i class="tp-g3"></i><i class="tp-g4"></i>'
          : key === 'briefing' ? '<i class="tp-bar"></i><i class="tp-main"></i><i class="tp-side"></i>'
          : '<i class="tp-feed-copy"></i><i class="tp-feed-photo"></i><i class="tp-feed-1"></i><i class="tp-feed-2"></i><i class="tp-feed-3"></i>'}
      </span>
      <span class="type-card-body">
        <span class="type-code">타입 ${t.code} · ${esc(t.en)}</span>
        <strong>${esc(t.name)}</strong>
        <span class="type-desc">${esc(t.desc)}</span>
      </span>
      <span class="type-state">${currentType === key ? '현재 적용 중' : '클릭하여 이 타입으로 전환'}</span>
    </button>`).join('');

  const presetSwatches = BRAND_PRESETS.map((p) => `<button type="button" class="swatch${(s.brand_color || '').toUpperCase() === p.hex ? ' is-active' : ''}" data-color="${p.hex}" title="${esc(p.name)} ${p.hex}" style="--sw:${p.hex}"><span></span>${esc(p.name)}</button>`).join('');

  const body = `
  ${liveSettingsCard({ settings: s, csrf })}
  ${passwordCard}
  ${isHq ? `<section class="adm-card" id="type">
    <header class="adm-card-head"><h2>홈페이지 레이아웃 타입 <span class="adm-muted">온조 본사 전용</span></h2><span class="plan-badge">현재: ${esc(SITE_TYPES[currentType].name)} (${SITE_TYPES[currentType].code})</span></header>
    <p class="adm-hint">카드를 클릭하면 즉시 전환되어 독자 화면(메인·헤더)에 반영됩니다. 기사·카테고리·배너 데이터는 그대로 유지됩니다.</p>
    <form method="post" action="/admin/type" class="type-switch">
      <input type="hidden" name="_csrf" value="${esc(csrf)}">
      ${typeCards}
    </form>
  </section>` : ''}

  <form method="post" action="/admin/settings" enctype="multipart/form-data" class="settings-form">
    <input type="hidden" name="_csrf" value="${esc(csrf)}">
    <section class="adm-card">
      <header class="adm-card-head"><h2>언론사 기본 정보</h2></header>
      <div class="adm-row-2">
        <label class="adm-field"><span>제호 <em>*</em></span><input type="text" name="site_name" value="${esc(s.site_name)}" maxlength="30" required></label>
        <label class="adm-field"><span>영문 제호 <small>(선택)</small></span><input type="text" name="site_name_en" value="${esc(s.site_name_en)}" maxlength="60"></label>
      </div>
      <label class="adm-field"><span>한 줄 소개 (태그라인)</span><input type="text" name="tagline" value="${esc(s.tagline)}" maxlength="100" placeholder="예: 세종의 오늘을 가장 먼저 기록하는 지역 언론"></label>
      <label class="adm-field"><span>사이트 소개문 <small>(선택) — 홈 검색 노출 설명(meta description·og:description), 60~150자</small></span><input type="text" name="site_description" value="${esc(s.site_description || '')}" maxlength="220" placeholder="예: 세종·충남·대전 지역 뉴스와 정치·행정·경제·문화 소식을 빠르고 정확하게 전하는 인터넷신문 굿뉴스365입니다."></label>
      <div class="adm-row-2">
        <label class="adm-field"><span>도메인</span><input type="text" name="domain" value="${esc(s.domain)}" placeholder="예: onjodaily.kr"></label>
        <label class="adm-field"><span>사이트 URL <small>비우면 https://도메인</small></span><input type="text" name="site_url" value="${esc(s.site_url)}" placeholder="https://onjodaily.kr"></label>
      </div>
      <div class="logo-edit">
        <div class="logo-preview">${s.logo_url ? `<img src="${esc(s.logo_url)}" alt="로고">` : `<span class="adm-login-mark">${esc(Array.from(s.site_name || 'N')[0])}</span><em>로고 이미지 미등록 — 공식 펜촉 심벌 + 제호로 표시</em>`}</div>
        <div class="logo-fields">
          <label class="adm-field"><span>로고 이미지 업로드 <small>PNG·JPG·WebP (가로형 권장, 높이 80px 이내)</small></span><input type="file" name="logo" accept="image/png,image/jpeg,image/webp,image/gif"></label>
          <label class="adm-field"><span>또는 로고 URL</span><input type="url" name="logo_url" value="${/^https?:\/\//i.test(s.logo_url || '') ? esc(s.logo_url) : ''}" placeholder="https://..."></label>
          <label class="adm-field"><span>푸터(다크 배경) 화이트 로고 URL <small>선택 — 비우면 위 로고를 그대로 씁니다</small></span><input type="text" name="logo_light_url" value="${esc(s.logo_light_url || '')}" maxlength="500" placeholder="/assets/logo-white.svg 또는 https://..."></label>
          ${s.logo_url ? `<label class="adm-check"><input type="checkbox" name="remove_logo" value="1"><span>로고 이미지 삭제 (공식 펜촉 심벌 + 제호로 표시)</span></label>` : ''}
        </div>
      </div>
      <div class="adm-row-2">
        <label class="adm-field" id="header-logo-pos"><span>헤더 로고 위치 <small>D타입(트렌디 피드) — 고객사가 가운데 · 왼쪽 · 오른쪽 중 선택합니다(어느 위치든 위아래 여백은 넉넉하게 유지)</small></span>
          <select name="header_logo_pos">
            <option value="" ${!['center', 'left', 'right'].includes(String(s.header_logo_pos || '')) ? 'selected' : ''}>자동 — 아래 ‘정중앙 큰 로고’ 체크에 따름</option>
            <option value="center" ${String(s.header_logo_pos || '') === 'center' ? 'selected' : ''}>가운데 — 명함식 중앙 로고(위 얇은 유틸리티 바 + 넉넉한 상하 여백)</option>
            <option value="left" ${String(s.header_logo_pos || '') === 'left' ? 'selected' : ''}>왼쪽 — 로고 왼쪽 · 유틸리티 오른쪽</option>
            <option value="right" ${String(s.header_logo_pos || '') === 'right' ? 'selected' : ''}>오른쪽 — 로고 오른쪽 정렬 · 유틸리티 오른쪽</option>
          </select>
        </label>
        <label class="adm-check"><input type="checkbox" name="header_logo_center" value="1" ${String(s.header_logo_center || '') === '1' ? 'checked' : ''}><span>1단 흰 바 정중앙에 큰 로고(명함식) — D타입 (위치 선택이 ‘자동’일 때 적용)</span></label>
        <label class="adm-check"><input type="checkbox" name="logo_has_tagline" value="1" ${String(s.logo_has_tagline || '') === '1' ? 'checked' : ''}><span>로고 이미지에 슬로건이 포함되어 있음 — 상단 슬로건을 따로 표시하지 않음</span></label>
        <label class="adm-check"><input type="checkbox" name="footer_inc_badge" value="1" ${String(s.footer_inc_badge || '') === '1' ? 'checked' : ''}><span>푸터 맨 아래 <strong>인터넷신문윤리위원회(자율심의) 배지</strong> 표시 — 높이 32px 작은 배지 (기본 OFF)</span></label>
      </div>
      <div class="adm-row-3">
        <label class="adm-field"><span>공식 유튜브 주소 <small>(선택) — 최신뉴스 오른쪽 유튜브 단추 · 푸터 아이콘</small></span><input type="url" name="sns_youtube_url" value="${/^https?:\/\//i.test(s.sns_youtube_url || '') ? esc(s.sns_youtube_url) : ''}" maxlength="500" placeholder="https://www.youtube.com/@채널"></label>
        <label class="adm-field"><span>공식 페이스북 주소 <small>(선택) — 푸터 아이콘</small></span><input type="url" name="sns_facebook_url" value="${/^https?:\/\//i.test(s.sns_facebook_url || '') ? esc(s.sns_facebook_url) : ''}" maxlength="500" placeholder="https://www.facebook.com/페이지"></label>
        <label class="adm-field"><span>공식 X(트위터) 주소 <small>(선택) — 푸터 아이콘</small></span><input type="url" name="sns_x_url" value="${/^https?:\/\//i.test(s.sns_x_url || '') ? esc(s.sns_x_url) : ''}" maxlength="500" placeholder="https://x.com/계정"></label>
      </div>
      <div class="color-field">
        <span class="adm-label">대표 색상</span>
        <div class="swatches">${presetSwatches}</div>
        <div class="color-custom">
          <input type="color" id="brandColorPicker" value="${esc(normalizeHexOr(s.brand_color, '#1E3A8A'))}" aria-label="대표 색상 선택">
          <input type="text" name="brand_color" id="brandColorInput" value="${esc(s.brand_color || '#1E3A8A')}" maxlength="7" pattern="#[0-9A-Fa-f]{6}" placeholder="#1E3A8A">
          <span class="color-preview" id="colorPreview">네비게이션·버튼·배지·헤더에 적용됩니다</span>
        </div>
      </div>
      <div class="color-field">
        <span class="adm-label">강조 색상 <small>상단 메뉴 줄 아래 가는 포인트 라인</small></span>
        <div class="color-custom">
          <input type="color" id="accentColorPicker" value="${esc(normalizeHexOr(s.accent_color, '#F97316'))}" aria-label="강조 색상 선택">
          <input type="text" name="accent_color" id="accentColorInput" value="${esc(s.accent_color || '#F97316')}" maxlength="7" pattern="#[0-9A-Fa-f]{6}" placeholder="#F97316">
          <span class="color-preview">메뉴 줄 아래 포인트 라인에 적용됩니다</span>
        </div>
      </div>
      <div class="color-field">
        <span class="adm-label">관리자 CMS 테마 색 <small>(선택) — 비우면 대표 색상. 관리자 상단 바·버튼·강조 카드·로그인 화면에 함께 적용</small></span>
        <div class="color-custom">
          <input type="color" id="loginColorPicker" value="${esc(normalizeHexOr(s.login_bg_color, '#00ADEF'))}" aria-label="관리자 테마 색 선택">
          <input type="text" name="login_bg_color" id="loginColorInput" value="${esc(s.login_bg_color || '')}" maxlength="7" pattern="#[0-9A-Fa-f]{6}" placeholder="비우면 대표 색상">
          <span class="color-preview">관리자 CMS 전체(상단 바·사이드바·버튼·노출 중 카드·탭·링크)와 로그인 화면에 적용됩니다 · 삭제 버튼 등 위험 색은 빨강 유지</span>
        </div>
      </div>
    </section>

    <section class="adm-card">
      <header class="adm-card-head"><h2>법적 표기 정보 <span class="adm-muted">인터넷신문 푸터에 표시</span></h2></header>
      <div class="adm-row-3">
        <label class="adm-field"><span>등록번호</span><input type="text" name="reg_number" value="${esc(s.reg_number)}" placeholder="예: 세종 아00001"></label>
        <label class="adm-field"><span>등록일</span><input type="text" name="reg_date" value="${esc(s.reg_date)}" placeholder="예: 2026-12-20"></label>
        <label class="adm-field"><span>사업자등록번호 <small>(선택)</small></span><input type="text" name="business_number" value="${esc(s.business_number)}" placeholder="000-00-00000"></label>
      </div>
      <div class="adm-row-3">
        <label class="adm-field"><span>발행인</span><input type="text" name="publisher" value="${esc(s.publisher)}"></label>
        <label class="adm-field"><span>편집인</span><input type="text" name="editor" value="${esc(s.editor)}"></label>
        <label class="adm-field"><span>청소년보호책임자</span><input type="text" name="youth_protector" value="${esc(s.youth_protector)}"></label>
      </div>
      <div class="adm-row-2">
        <label class="adm-field"><span>주소 (본사)</span><input type="text" name="address" value="${esc(s.address)}"></label>
        <label class="adm-field"><span>추가 주소 <small>세종본부·지사 등 (선택) — /location 페이지에 표시</small></span><input type="text" name="address_branch" value="${esc(s.address_branch || '')}"></label>
      </div>
      <div class="adm-row-3">
        <label class="adm-field"><span>전화</span><input type="text" name="phone" value="${esc(s.phone)}"></label>
        <label class="adm-field"><span>팩스 <small>(선택)</small></span><input type="text" name="fax" value="${esc(s.fax || '')}"></label>
        <label class="adm-field"><span>이메일</span><input type="email" name="email" value="${esc(s.email)}"></label>
      </div>
      <div class="adm-row-3">
        <label class="adm-field"><span>추가 주소 이름 <small>예: 세종본부</small></span><input type="text" name="address_branch_label" value="${esc(s.address_branch_label || '')}" maxlength="40" placeholder="세종본부"></label>
        <label class="adm-field"><span>제보·취재 이메일 <small>(선택)</small></span><input type="email" name="email_alt" value="${esc(s.email_alt || '')}"></label>
        <label class="adm-field"><span>지도 링크 URL <small>(선택 · 네이버·구글 지도는 주소로 자동 연결)</small></span><input type="url" name="map_url" value="${/^https?:\/\//i.test(s.map_url || '') ? esc(s.map_url) : ''}" placeholder="https://map.naver.com/..."></label>
      </div>
      <div class="adm-row-2">
        <label class="adm-field"><span>고충처리인 <small>성명·연락처 또는 안내 — /ombudsman 페이지에 표시</small></span><input type="text" name="ombudsman" value="${esc(s.ombudsman)}" maxlength="160" placeholder="예: 김도윤 (news@onjodaily.kr)"></label>
        <label class="adm-field"><span>발행인 사진 URL <small>선택 — /about 창간 인사말 왼쪽에 표시</small></span><input type="text" name="publisher_photo_url" value="${esc(s.publisher_photo_url || '')}" maxlength="600" placeholder="/assets/publisher.jpg 또는 https://..."></label>
      </div>
      <label class="adm-field"><span>신문사(매체) 소개 <small>비우면 제호·발행인·지역 기반 기본 소개문 자동 생성 — /about 창간 인사말</small></span><textarea name="about_text" rows="6" maxlength="3000" placeholder="매체 소개문을 입력하세요. 빈 줄로 문단을 나눌 수 있습니다.">${esc(s.about_text)}</textarea></label>
      <label class="adm-field"><span>핵심 가치 3가지 <small>선택 — 한 줄에 하나씩 ‘제목|설명’ (비우면 기본값) — /about 상단 카드</small></span><textarea name="about_values" rows="4" maxlength="1500" placeholder="정확한 보도|사실에 근거해 정확하게 전합니다.&#10;공정한 시각|당사자의 목소리를 함께 담습니다.&#10;지역과 함께|지역의 오늘을 직접 취재합니다.">${esc(s.about_values || '')}</textarea></label>
      <label class="adm-field"><span>기본 공유 이미지(OG) URL <small>선택</small></span><input type="url" name="og_image" value="${/^https?:\/\//i.test(s.og_image || '') ? esc(s.og_image) : ''}" placeholder="https://..."></label>
      <p class="adm-hint">입력한 정보는 모든 페이지 푸터의 <strong>제호 · 등록번호 · 등록일 · 발행인 · 편집인 · 청소년보호책임자 · 고충처리인 · 주소 · 전화 · 이메일</strong> 항목에 그대로 반영되며, <code>/about</code>(매체소개)·<code>/ombudsman</code>(고충처리인)·법적 안내 페이지에도 표시됩니다.</p>
    </section>

    <section class="adm-card">
      <header class="adm-card-head"><h2>포털 검색 등록 · SEO</h2></header>
      <div class="adm-row-2">
        <label class="adm-field"><span>네이버 서치어드바이저 소유확인 코드 <small>naver-site-verification</small></span><input type="text" name="site_verification_naver" value="${esc(s.site_verification_naver)}" placeholder="네이버가 발급한 확인 값"></label>
        <label class="adm-field"><span>구글 서치콘솔 소유확인 코드 <small>google-site-verification</small></span><input type="text" name="site_verification_google" value="${esc(s.site_verification_google)}" placeholder="구글이 발급한 확인 값"></label>
      </div>
      <div class="seo-links">
        <a href="/robots.txt" target="_blank" rel="noopener">/robots.txt</a>
        <a href="/sitemap.xml" target="_blank" rel="noopener">/sitemap.xml</a>
        <a href="/rss.xml" target="_blank" rel="noopener">/rss.xml</a>
        <a href="/ads.txt" target="_blank" rel="noopener">/ads.txt</a>
        <span class="adm-hint">자동 생성됩니다. 검색엔진·포털에 위 주소를 등록하세요.</span>
      </div>
    </section>

    <section class="adm-card" id="adsense">
      <header class="adm-card-head"><h2>Google AdSense <span class="adm-muted">게시자 ID · ads.txt</span></h2></header>
      <label class="adm-field"><span>애드센스 게시자 ID (client) <small>예: ca-pub-1234567890123456 — 입력하면 모든 독자 페이지 &lt;head&gt;에 adsbygoogle 스크립트가 자동 삽입됩니다 (비우면 미삽입)</small></span><input type="text" name="adsense_client_id" value="${esc(s.adsense_client_id || '')}" maxlength="60" placeholder="ca-pub-1234567890123456"></label>
      <label class="adm-field"><span>ads.txt 내용 <small>비우면 /ads.txt 가 꺼집니다(404). 애드센스에서 받은 줄(한 줄 또는 여러 줄)을 그대로 붙여 넣으세요</small></span><textarea name="adsense_txt" rows="4" maxlength="4000" placeholder="google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0">${esc(s.adsense_txt || '')}</textarea></label>
      <p class="adm-hint">설정을 저장하면 <code>/ads.txt</code> 로 즉시 출력되고(Content-Type: text/plain), 게시자 ID가 있으면 모든 독자 페이지 헤드에 Google AdSense 스크립트가 들어갑니다.</p>
    </section>

    <section class="adm-card" id="syndication">
      <header class="adm-card-head"><h2>포털 제휴 <span class="adm-muted">ZUM 검색제휴 · 뉴스랭키 · IndexNow</span></h2></header>
      <label class="adm-check"><input type="checkbox" name="zum_feed_enabled" value="1" ${s.zum_feed_enabled === '1' ? 'checked' : ''}><span><strong>ZUM 검색제휴 사용</strong> — 켜면 ZUM 이 기사를 수집하는 XML 피드(<code>/bbs/zum.php</code>)가 열립니다. ZUM 담당자에게 그 주소를 제휴 URL 로 알려 주세요.</span></label>
      <label class="adm-field"><span>ZUM 전송 섹션 <small>옛 넷프로의 ‘줌(ZUM) 전송 섹션’과 같은 코드 — 기본 ‘01 정치’</small></span>
        <select name="zum_feed_section">
          ${Object.entries(ZUM_SECTIONS).map(([code, name]) => `<option value="${code}" ${zumSection === code ? 'selected' : ''}>${code} — ${esc(name)}</option>`).join('')}
        </select>
      </label>
      <div class="seo-links">
        <a href="/bbs/zum.php" target="_blank" rel="noopener">/bbs/zum.php</a>
        <span class="adm-hint">ZUM 제휴 URL — 공개 기사(출력·해제된 엠바고)를 최신순 XML 로 내보냅니다. ZUM 이 주기적으로 호출(pull)합니다.</span>
      </div>
      <label class="adm-check"><input type="checkbox" name="rankey_enabled" value="1" ${s.rankey_enabled !== '0' ? 'checked' : ''}><span><strong>뉴스랭키 전송 사용</strong> — 서버 환경변수 <code>NEWSRANKEY_KEY</code> 가 설정되어 있을 때만 실제로 전송됩니다(현재: ${rankeyOn ? '설정됨' : '미설정'}). 기사를 공개하면 new, 수정하면 update, 내리거나 삭제하면 delete 를 POST(<code>newsrankey.com/api/index.php</code>)로 보냅니다.</span></label>
      <p class="adm-hint">인증키는 환경변수로만 넣으므로 이 화면·DB에 저장하지 않습니다. 기존 기사를 몰아서 보내지 않고, 새로 공개·수정·삭제되는 기사만 한 번씩 보냅니다. 뉴스랭키 채널: ${Object.entries(RANKEY_CHANNELS).map(([k, v]) => `${esc(k)}=${esc(v)}`).join(' · ')}</p>
      ${(() => {
        // v14.86: IndexNow 실시간 색인 알림 — ON/OFF 스위치 + 자동 발급 키 확인 주소 한 줄
        const ik = String(s.indexnow_key || '').trim();
        const ikOk = /^[A-Za-z0-9-]{32,128}$/.test(ik);
        return `<label class="adm-check"><input type="checkbox" name="indexnow_enabled" value="1" ${s.indexnow_enabled !== '0' ? 'checked' : ''}><span><strong>IndexNow 실시간 색인 알림</strong> — 켜면 새 기사가 공개·수정되거나 공개 기사가 내려지거나 삭제될 때 참여 검색엔진(Bing · 네이버 서치어드바이저 · Yandex · Seznam 등)에 즉시 알립니다. 초안과 미래 엠바고는 보내지 않습니다.</span></label>
      <p class="adm-hint" id="indexnow-key-hint">${ikOk ? `IndexNow 키: <code>${esc(ik)}</code> · 확인 주소 <a href="/${esc(ik)}.txt" target="_blank" rel="noopener">/${esc(ik)}.txt</a> (HTTP 200 이고 본문이 키와 같아야 정상)` : 'IndexNow 키는 설정을 저장하거나 첫 공개 기사가 알림을 보낼 때 32자리 16진수로 자동 발급됩니다.'} — 서버 환경변수 <code>INDEXNOW_KEY</code> 가 있으면 그 값이 우선합니다.</p>`;
      })()}
    </section>

    <section class="adm-card" id="video-position">
      <header class="adm-card-head"><h2>홈 섹션 배치 <span class="adm-muted">영상·포토 섹션 위치</span></h2></header>
      <label class="adm-field" id="video-page-mode"><span>영상판 표시 방식 <small>영상판(영상 카테고리 화면 · /videos)과 홈의 영상 섹션에 롱폼(16:9)과 쇼츠(9:16)를 어떻게 보여 줄지 고릅니다 — 기본은 둘 다(탭으로 구분)</small></span>
        <select name="video_page_mode">
          ${Object.entries(VIDEO_PAGE_MODES).map(([key, m]) => `<option value="${key}" ${videoPageMode(s) === key ? 'selected' : ''}>${esc(m.name)} — ${esc(m.desc)}</option>`).join('')}
        </select>
      </label>
      <label class="adm-field"><span>‘영상’·‘포토’ 섹션을 메인 어디에 둘까요? <small>타입 A·B·C 모두 적용됩니다</small></span>
        <select name="video_section_position">
          ${Object.entries(VIDEO_SECTION_POSITIONS).map(([key, p]) => `<option value="${key}" ${(s.video_section_position || 'after_latest') === key ? 'selected' : ''}>${esc(p.name)} — ${esc(p.desc)}</option>`).join('')}
        </select>
      </label>
      <label class="adm-field" id="video-width"><span>‘영상’ 섹션 폭 <small>본문 칼럼 폭 ↔ 양옆 전체 폭(꽉 차게) — 타입 A·B·C 모두 적용</small></span>
        <select name="video_section_width">
          ${Object.entries(VIDEO_SECTION_WIDTHS).map(([key, w]) => `<option value="${key}" ${(s.video_section_width || 'content') === key ? 'selected' : ''}>${esc(w.name)} — ${esc(w.desc)}</option>`).join('')}
        </select>
      </label>
      <label class="adm-field" id="video-category"><span>영상 카테고리 <small>지정하면 메인 검은 배경 영상 템플릿 섹션의 제목이 그 카테고리명(예: 굿뉴스TV)이 되고, 그 카테고리 화면(/category/{slug})이 온조 영상 템플릿(대표 플레이어 + 영상 카드 그리드)으로 렌더링됩니다</small></span>
        <select name="video_category_slug">
          <option value="">지정 안 함 — /videos 는 영상(article_type=video) 기사만</option>
          ${(categories || []).map((c) => `<option value="${esc(c.slug)}" ${String(s.video_category_slug || '') === c.slug ? 'selected' : ''}>${c.parent_id != null ? '↳ ' : ''}${esc(c.name)} (${esc(c.slug)})</option>`).join('')}
        </select>
      </label>
      <label class="adm-field" id="home-video-section"><span>메인 화면 ‘영상’ 섹션 <small>메인의 검은 배경 영상 템플릿 섹션(노출 위치 [✓] 영상 기사 + 영상 카테고리 기사) 표시 여부</small></span>
        <select name="home_video_section">
          <option value="" ${String(s.home_video_section || '') === '' ? 'selected' : ''}>자동 — 표시 (영상 카테고리를 지정하면 그 카테고리명·링크로) (기본)</option>
          <option value="1" ${String(s.home_video_section || '') === '1' ? 'selected' : ''}>항상 표시</option>
          <option value="0" ${String(s.home_video_section || '') === '0' ? 'selected' : ''}>숨김</option>
        </select>
      </label>
      <p class="adm-hint">선택 후 아래 <strong>설정 저장</strong>을 누르면 홈페이지 메인에 바로 반영됩니다. 영상(쇼츠)과 포토 섹션은 ‘영상 → 포토’ 순서로 나란히 배치되며, 해당 기사가 없으면 섹션은 표시되지 않습니다. <strong>양옆 전체 폭</strong>을 고르면 영상 섹션이 본문·사이드바 아래에서 카테고리별 뉴스·지역 4칸처럼 100% 폭으로 꽉 차게 펼쳐집니다. <strong>영상 카테고리</strong>를 지정하면 메인 영상 템플릿 섹션의 제목·전체보기가 그 카테고리(예: 굿뉴스TV)로 바뀌고, 그 카테고리 화면 <code>/category/{slug}</code> 이 온조 영상 템플릿(유튜브 썸네일·재생 카드)으로 렌더링됩니다. 일반 카테고리 피드에서는 그 카테고리가 빠져 메인에 한 번만 나오고, <code>/videos</code> 는 그 카테고리 화면으로 301 안내됩니다. 맨 위 <strong>영상판 표시 방식</strong>에서 롱폼만·쇼츠만으로 좁히면 영상판과 홈 영상 섹션 모두 그 비율만 보여 줍니다.</p>
      <label class="adm-field" id="hero-right-category"><span>타입 A 헤드라인 3단 — 맨 오른쪽 칼럼 섹션 <small>정통 종합형(타입 A) 3단 히어로의 맨 오른쪽에 그 섹션 최신 기사 5~6건을 보여줍니다</small></span>
        <select name="hero_right_category_slug">${heroCatOptions}</select>
      </label>
      <label class="adm-field" id="top-news-exclude-regions"><span>탑뉴스 제외 지역 <small>쉼표로 구분한 지역 슬러그 또는 지역명(예: seosan,taean,boryeong 또는 서산,태안) — 이 지역 기사는 홈 ‘탑뉴스’ 자동 선정에서 빠집니다. 편집국이 직접 ‘탑뉴스’로 체크한 기사는 그대로 나오고, 지역뉴스 메뉴·기사·/category/ 목록은 바뀌지 않습니다.</small></span>
        <input type="text" name="top_news_exclude_regions" value="${esc(s.top_news_exclude_regions || '')}" placeholder="예: seosan,taean,boryeong" maxlength="400">
      </label>
    </section>

    <section class="adm-card" id="menu-display">
      <header class="adm-card-head"><h2>메뉴 · 다국어 표시</h2></header>
      <label class="adm-field"><span>2차 메뉴 펼침 방식 <small>2차 하위 메뉴가 있는 상위 카테고리(예: 지역)에 마우스를 올리거나 클릭할 때 펼쳐지는 모양</small></span>
        <select name="submenu_style">
          ${Object.entries(SUBMENU_STYLES).map(([key, v]) => `<option value="${key}" ${(s.submenu_style || 'horizontal') === key ? 'selected' : ''}>${esc(v.name)} — ${esc(v.desc)}</option>`).join('')}
        </select>
      </label>
      <label class="adm-check"><input type="checkbox" name="enable_translate" value="1" ${s.enable_translate !== '0' ? 'checked' : ''}><span><strong>다국어 번역 표시 (ON/OFF)</strong> — 상단 유틸 바에 한국(KO)·미국(EN)·일본(JA)·중국(ZH)·베트남(VI)·스페인(ES) 국기 버튼을 표시합니다. 클릭하면 무료 Google Translate 웹사이트 위젯(googtrans 쿠키 + element.js)으로 페이지가 번역됩니다 (AI 번역 원가 0원).</span></label>
      <p class="adm-hint">언어 버튼을 누르면 <code>googtrans</code> 쿠키가 설정되고 Google 번역 위젯이 페이지를 번역합니다. 끄면 버튼과 번역 스크립트가 모두 표시되지 않습니다.</p>
    </section>

    <section class="adm-card">
      <header class="adm-card-head"><h2>기사 표시 옵션</h2></header>
      <label class="adm-check"><input type="checkbox" name="use_name_prefix" value="1" ${s.use_name_prefix !== '0' ? 'checked' : ''}><span>본문 첫 문단에 <strong>[${esc(s.site_name || '제호')}]</strong> 말머리 자동 표시 (기사별로 개별 해제 가능)</span></label>
      <label class="adm-check"><input type="checkbox" name="show_ai_summary" value="1" ${s.show_ai_summary === '1' ? 'checked' : ''}><span><strong>✨ AI 핵심 한 줄 요약 노출 (ON/OFF)</strong> — 기사에 ‘AI 핵심 한 줄 요약’이 있으면 상세 페이지 본문 맨 위에 요약 박스를 표시합니다 (끄면 숨김)</span></label>
      <label class="adm-check" id="comments-setting"><input type="checkbox" name="article_comments_enabled" value="1" ${s.article_comments_enabled !== '0' ? 'checked' : ''}><span><strong>기사 하단 ‘네티즌 의견’ (댓글) ON/OFF</strong> — ON이면 기사 상세 하단에 독자 의견 작성란(스팸방지 그림 문자 포함)과 의견 목록이 표시됩니다. 끄면 섹션이 완전히 숨겨지고 댓글 등록도 막힙니다.</span></label>
      <label class="adm-field" id="ranking-days-setting"><span>많이 본 뉴스 집계 기간 (일) <small>기사 상세 등 서브면의 ‘많이 본 뉴스’에 최근 이 일수 이내 발행 기사만 노출합니다(기본 15일 · 1~365일). 최근 기간에 기사가 부족할 때만 오래된 기사로 부족분을 채웁니다.</small></span>
        <input type="number" name="ranking_days" min="1" max="365" step="1" value="${esc(s.ranking_days || '15')}" style="max-width:140px">
      </label>
      <label class="adm-field" id="list-page-size-setting"><span>목록 페이지당 기사 수 <small>전체기사·카테고리·지역 보도자료 등 서브면 목록 한 페이지에 보여 줄 기사 수(5~30 · 기본 12). 오른쪽 사이드바 높이에 맞춰 조절하면 좌·우 하단 끝선이 비슷해집니다.</small></span>
        <input type="number" name="list_page_size" min="5" max="30" step="1" value="${esc(s.list_page_size || '12')}" style="max-width:140px">
      </label>
      <label class="adm-field" id="initial-views-setting"><span>신규 기사 초기 조회수 <small>앞으로 새로 저장하는 기사의 조회수가 이 숫자에서 시작합니다(0 이상 정수 · 기본 0 · 관리자 화면에만 보이고 독자 화면에는 조회수를 표시하지 않습니다). 이미 올라간 기사의 조회수는 바뀌지 않습니다.</small></span>
        <input type="number" name="initial_views" min="0" max="100000000" step="1" value="${esc(s.initial_views ?? '0')}" style="max-width:140px">
      </label>
    </section>

    <section class="adm-card" id="side-sections">
      <header class="adm-card-head"><h2>서브면 사이드바 카테고리 4개</h2><span class="adm-muted">기사 상세·목록 우측 · 제보하기 아래</span></header>
      <p class="adm-hint">기사 상세와 목록 페이지 오른쪽 ‘많이 본 뉴스 → 제보하기’ 아래에 차례로 들어가는 4개 섹션입니다. 고객사 DB 카테고리를 고르면 그 카테고리 이름과 최신 기사로 자동 구성됩니다. ① 사진 카드 3건+제목만 4건(7건) ② 2열×2줄 카드(4건) ③ 목록형(4건) ④ 2열 포토 썸네일(4건). 비워 두면 상위 카테고리 순서대로 자동으로 채웁니다.</p>
      <label class="adm-field"><span>섹션 1 — 사진 3 + 제목만 4 <small>현장·주요 섹션</small></span><select name="side_cat_1">${sideOptions(String(s.side_cat_1 || ''))}</select></label>
      <label class="adm-field"><span>섹션 2 — 2열×2줄 카드 4건 <small>기획·특집 섹션</small></span><select name="side_cat_2">${sideOptions(String(s.side_cat_2 || ''))}</select></label>
      <label class="adm-field"><span>섹션 3 — 목록형 4건 <small>지역뉴스·지역 보도자료 섹션</small></span><select name="side_cat_3">${sideOptions(String(s.side_cat_3 || ''))}</select></label>
      <label class="adm-field"><span>섹션 4 — 2열 포토 썸네일 4건 <small>포토뉴스 섹션</small></span><select name="side_cat_4">${sideOptions(String(s.side_cat_4 || ''))}</select></label>
    </section>

    <section class="adm-card">
      <header class="adm-card-head"><h2>독자 응원(후원) 카드</h2><span class="adm-muted">기사 상세 하단</span></header>
      <label class="adm-check"><input type="checkbox" name="donation_enabled" value="1" ${s.donation_enabled === '1' ? 'checked' : ''}><span>기사 상세 페이지에 독자 후원 카드 표시 (기본 제공 · 계좌 등록 후 표시, 끄면 숨김)</span></label>
      <div class="adm-row-3">
        <label class="adm-field"><span>은행</span><input type="text" name="donation_bank" value="${esc(s.donation_bank)}" placeholder="예: 세종은행"></label>
        <label class="adm-field"><span>계좌번호</span><input type="text" name="donation_account" value="${esc(s.donation_account)}" placeholder="000-000-000000"></label>
        <label class="adm-field"><span>예금주</span><input type="text" name="donation_holder" value="${esc(s.donation_holder)}"></label>
      </div>
      <label class="adm-field"><span>후원 안내 문구</span><input type="text" name="donation_note" value="${esc(s.donation_note)}" maxlength="140" placeholder="독자 여러분의 응원이 지역 저널리즘을 키웁니다."></label>
    </section>

    <section class="adm-card" id="cursor-pet">
      <header class="adm-card-head"><h2>마우스 따라다니는 캐릭터 <span class="adm-muted">온조 친구 · 고객사 설정</span></h2></header>
      <p class="adm-hint">독자 화면에서 아주 작은 온조 친구가 마우스 커서를 부드럽게 따라다닙니다. 사용 여부와 이미지는 고객사가 직접 고릅니다.</p>
      ${cursorPetFields(s)}
    </section>

    ${watermarkSettingsCard(s)}

    <div class="editor-actions sticky-save">
      <span class="adm-hint">변경 사항은 저장 즉시 독자 화면에 반영됩니다.</span>
      <button type="submit" class="btn-adm btn-adm-primary btn-adm-lg">설정 저장</button>
    </div>
  </form>

  ${isHq ? `<div class="dash-grid settings-bottom">
    <section class="adm-card" id="plan">
      <header class="adm-card-head"><h2>요금 플랜 · 저장 용량</h2><span class="plan-badge">${esc(s.plan)}</span></header>
      ${storageBar(s, storage)}${!storage?'<p><a href="/admin/settings?measureStorage=1#plan">실제 저장 용량 조회</a></p>':''}
      <form method="post" action="/admin/plan" class="inline-form plan-form">
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        <label class="adm-field"><span>저장 용량 플랜</span><select name="plan">
          ${['20GB', '30GB', '50GB'].map((pn) => `<option value="${pn}" ${s.plan === pn ? 'selected' : ''}>${pn} 플랜 — ${pn === '20GB' ? '트래픽 500GB' : (pn === '30GB' ? '트래픽 700GB' : '트래픽 1TB / 올인원')}</option>`).join('')}
        </select></label>
        <button type="submit" class="btn-adm btn-adm-ghost">플랜 변경</button>
      </form>
    </section>

    <section class="adm-card" id="api">
      <header class="adm-card-head"><h2>온조 자동화 API 키</h2></header>
      <label class="adm-field"><span>API Key <small>온조 데스크·온조 배너의 ‘홈페이지 송고’ 설정에 입력</small></span>
        <div class="key-row"><input type="text" id="apiKeyField" value="${esc(s.api_key)}" readonly><button type="button" class="btn-adm btn-adm-ghost" data-copy-field="apiKeyField">복사</button></div>
      </label>
      <dl class="kv kv-sm">
        <dt>기사 송고</dt><dd><code>POST ${esc(s.site_url || 'https://' + (s.domain || 'domain'))}/api/onjo/articles</code></dd>
        <dt>정정·사진 교체</dt><dd><code>PATCH /api/onjo/articles/:id</code></dd>
        <dt>배너 등록</dt><dd><code>POST /api/onjo/banners</code></dd>
        <dt>인증 헤더</dt><dd><code>X-API-Key</code> 또는 <code>Authorization: Bearer</code></dd>
      </dl>
      <form method="post" action="/admin/api-key/regenerate" data-confirm="API 키를 재발급하시겠습니까? 기존 키를 쓰는 온조 자동 송고가 즉시 중단됩니다.">
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        <button type="submit" class="btn-adm btn-adm-danger btn-adm-ghost">API 키 재발급</button>
      </form>
    </section>

  </div>` : ''}`;
  return adminShell({ settings, user, csrf, title: '설정', active: 'settings', body, query });
}

/* v14.20: 온조 본사 전용 — 홈 모듈(섹션) 순서·배치 관리 화면(/admin/layout).
   일반 고객사 관리자(/admin/settings)에서는 보이지 않으며, 본사 마스터 키(ONJO_HQ_KEY)를 입력해야 열린다. */
export function hqLayoutPage({ settings, user, csrf, categories = [], query, unlocked = false, configured = true }) {
  const flash = flashHtml(query);
  if (!unlocked) {
    const body = `<div class="adm-page-head"><h1>홈 모듈 관리 <span class="adm-muted">온조 본사 전용</span></h1></div>
    ${flash}
    <section class="adm-card hq-lock">
      <header class="adm-card-head"><h2>본사 전용 잠금</h2></header>
      <p class="adm-hint">홈 화면 모듈(섹션)의 순서·노출·배치 구조는 <strong>온조 본사(운영자)</strong>만 변경할 수 있습니다. 일반 고객사 관리자 계정으로는 기사·헤드라인·배너·카테고리·매체정보를 운영할 수 있으며, 홈 모듈 배치는 <strong>온조 본사 계정(role=hq)</strong> 또는 아래 본사 마스터 키로 잠금을 풀었을 때만 수정됩니다.</p>
      ${configured
        ? `<form method="post" action="/admin/layout/unlock" class="hq-unlock-form">
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        <label class="adm-field"><span>본사 마스터 키</span>${pwWrap('<input type="password" name="hq_key" autocomplete="off" required placeholder="본사 마스터 키를 입력하세요">')}</label>
        <button type="submit" class="btn-adm btn-adm-primary">잠금 해제</button>
      </form>`
        : '<p class="adm-hint"><strong>본사 마스터 키(환경변수 ONJO_HQ_KEY 또는 설정 hq_key_hash)가 설정되지 않아 잠겨 있습니다.</strong></p>'}
    </section>`;
    return adminShell({ settings, user, csrf, title: '홈 모듈 관리 (본사 전용)', active: 'settings', body, query });
  }
  const homeModules = resolveHomeModules(settings, categories);
  // v15.04: 모듈 빼기/끼우기 — 아직 배치에 없는 모듈을 골라 맨 아래에 추가하고, ▲▼로 원하는 자리에 올린다.
  const presentTypes = new Set(homeModules.map((m) => m.type));
  const addable = HOME_MODULE_CATALOG.filter((def) => !def.perCategory);
  const addOptions = addable.filter((def) => !presentTypes.has(def.type));
  const addSelectHtml = addOptions.length
    ? addOptions.map((def) => `<option value="${esc(def.type)}">${esc(def.label)}</option>`).join('')
    : '<option value="">추가할 수 있는 모듈이 없습니다</option>';
  const tplHtml = addable.map((def) => `<template data-hm-template="${esc(def.type)}">${homeModuleRow({ id: def.type, type: def.type, on: true, opts: {} }, categories, 0)}</template>`).join('\n        ');
  const body = `<div class="adm-page-head"><h1>홈 모듈 관리 <span class="adm-muted">온조 본사 전용 · D타입(트렌디 피드) 홈</span></h1></div>
    ${flash}
    <form method="post" action="/admin/layout" class="adm-form">
      <input type="hidden" name="_csrf" value="${esc(csrf)}">
      <section class="adm-card" id="home-modules">
        <header class="adm-card-head"><h2>홈 모듈 관리 <span class="adm-muted">순서 이동 · 노출 ON/OFF · 개수/높이 · 빼기/끼우기</span></h2></header>
        <p class="adm-hint">홈 화면을 이루는 <strong>독립 모듈</strong>입니다. <strong>▲ ▼</strong>로 순서를 바꾸고, <strong>[노출]</strong> 체크로 보이기/숨기기를 정한 뒤 <strong>저장</strong>을 누르면 홈에 바로 반영됩니다. <strong>✕</strong>로 모듈을 빼고, 아래 <strong>모듈 추가</strong>에서 다시 끼워 넣을 수 있습니다. <strong>롱폼 영상(16:9)</strong>·<strong>쇼츠(9:16 슬림)</strong>는 따로 빼고 끼우고 순서를 바꿀 수 있으며, 해당 영상이 없으면 자동으로 숨겨집니다. <strong>오른쪽 사이드</strong> 모듈(오른쪽 기관 배너 · 많이 본 뉴스 + 제보하기)은 바로 뒤의 <strong>본문 칼럼</strong> 모듈들과 좌우 2단으로 나란히 놓이고, 다음 <strong>전체 폭</strong> 모듈(영상 · 포토뉴스 슬라이더 등)을 만나면 그 위에서 끝납니다.</p>
        <ol class="hm-list" id="homeModulesList" data-home-modules-editor>
          ${homeModules.map((m, i) => homeModuleRow(m, categories, i + 1)).join('\n          ')}
        </ol>
        <div class="hm-add" data-hm-add>
          <label class="hm-add-label" for="homeModuleAddSelect"><strong>모듈 추가</strong><span>빠진 모듈을 골라 맨 아래에 끼우고 ▲로 올리세요</span></label>
          <select id="homeModuleAddSelect" aria-label="추가할 모듈 선택">${addSelectHtml}</select>
          <button type="button" class="btn-adm btn-adm-ghost" id="homeModuleAddBtn">+ 모듈 끼우기</button>
        </div>
        <div id="homeModuleTemplates" hidden>
        ${tplHtml}
        </div>
        <input type="hidden" name="home_modules" id="homeModulesInput" value="">
        <p class="adm-hint">‘커버 스토리’는 신문사가 기사 편집에서 <strong>헤드라인</strong>으로 체크한 기사(is_top)만 보여 줍니다. 바꾼 순서·옵션은 <strong>저장</strong> 시 <code>home_modules</code> 설정으로 저장됩니다. (모듈을 모두 숨기면 홈이 비어 보입니다.)</p>
      </section>
      <div class="editor-actions sticky-save">
        <span class="adm-hint">저장 즉시 고객사 홈 화면에 반영됩니다.</span>
        <button type="submit" class="btn-adm btn-adm-primary btn-adm-lg">모듈 저장</button>
      </div>
    </form>
    <form method="post" action="/admin/layout/lock" class="hq-lock-form">
      <input type="hidden" name="_csrf" value="${esc(csrf)}">
      <button type="submit" class="btn-adm btn-adm-ghost">잠금</button>
    </form>`;
  return adminShell({ settings, user, csrf, title: '홈 모듈 관리 (본사 전용)', active: 'settings', body, query });
}

function normalizeHexOr(v, fb) {
  const m = /^#?[0-9a-fA-F]{6}$/.test(String(v || '').trim()) ? String(v).trim() : '';
  if (!m) return fb;
  return m.startsWith('#') ? m.toUpperCase() : `#${m.toUpperCase()}`;
}

/* ---------------------------------- v14.43 📷 사진방 (관리자 /admin/media) ---------------------------------- */

export function mediaPage({ settings, user, csrf, rows = [], total = 0, allTotal = 0, page = 1, totalPages = 1, category = '', q = '', categories = MEDIA_CATEGORIES, query }) {
  const cats = Array.isArray(categories) && categories.length ? categories : MEDIA_CATEGORIES;
  const filterQs = (over = {}) => {
    const p = new URLSearchParams();
    const v = { category, q, page: '', ...over };
    if (v.category) p.set('category', v.category);
    if (v.q) p.set('q', v.q);
    if (v.page) p.set('page', String(v.page));
    const s = p.toString();
    return s ? `?${s}` : '';
  };
  const pageUrl = (n) => `/admin/media${filterQs({ page: n > 1 ? n : '' })}`;
  const hasFilter = !!(category || q);
  const chip = (key, label) => `<a class="adm-type-chip${category === key ? ' is-active' : ''}" href="/admin/media${filterQs({ category: key, page: '' })}">${esc(label)}</a>`;
  const catOptions = (sel) => `<option value="">분류 선택</option>${cats.map((c) => `<option value="${esc(c)}"${sel === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}`;

  const card = (m) => {
    const dim = m.width && m.height ? `${nfmt(m.width)}×${nfmt(m.height)}` : '';
    const storageLabel = m.storage === 'r2' ? 'R2' : (m.storage === 'local' ? '서버' : '');
    const meta = [dim, storageLabel, fmtShort(m.created_at)].filter(Boolean).join(' · ');
    return `<article class="ml-card" data-media-id="${m.id}">
        <div class="ml-thumb"><a href="${esc(m.url)}" target="_blank" rel="noopener" title="원본 열기"><img src="${esc(m.url)}" alt="${esc(m.title)}" loading="lazy"></a></div>
        <div class="ml-meta">
          <strong class="ml-title">${esc(m.title)}</strong>
          <span class="ml-cat">${esc(m.category)}</span>
          <span class="ml-kw">${esc(m.keywords || '키워드 없음')}</span>
          ${meta ? `<span class="ml-dim">${esc(meta)}</span>` : ''}
        </div>
        <div class="ml-actions">
          <button type="button" class="btn-adm btn-adm-ghost btn-adm-xs" data-copy-text="${esc(m.url)}">URL 복사</button>
          <details class="ml-edit">
            <summary class="btn-adm btn-adm-ghost btn-adm-xs">수정</summary>
            <form method="post" action="/admin/media/${m.id}/update" class="ml-edit-form">
              <input type="hidden" name="_csrf" value="${esc(csrf)}">
              <label class="adm-field"><span>제목</span><input type="text" name="title" value="${esc(m.title)}" maxlength="120" required></label>
              <label class="adm-field"><span>분류</span><select name="category">${catOptions(m.category)}</select></label>
              <label class="adm-field"><span>검색 키워드</span><input type="text" name="keywords" value="${esc(m.keywords || '')}" maxlength="200" placeholder="예: 충남도청, 홍성, 내포"></label>
              <button type="submit" class="btn-adm btn-adm-primary btn-adm-xs">저장</button>
            </form>
          </details>
          <form method="post" action="/admin/media/${m.id}/delete" class="ml-del" data-confirm="사진 ‘${esc(m.title)}’을(를) 사진방에서 삭제하시겠습니까?">
            <input type="hidden" name="_csrf" value="${esc(csrf)}">
            <label class="ml-purge" title="체크하면 R2(또는 서버 uploads)에 저장된 원본 파일도 함께 지웁니다. 기사·배너에서 쓰는 사진이면 체크하지 마세요."><input type="checkbox" name="purge" value="1"><span>원본 파일도 삭제</span></label>
            <button type="submit" class="btn-adm btn-adm-danger btn-adm-xs">삭제</button>
          </form>
        </div>
      </article>`;
  };

  const body = `
  <section class="adm-card" id="uploadCard">
    <header class="adm-card-head"><h2>📷 사진 등록</h2><span class="ml-total">사진방 전체 <strong>${nfmt(allTotal)}</strong>장</span></header>
    <form method="post" action="/admin/media/upload" enctype="multipart/form-data" class="ml-upload-form" id="mediaUploadForm">
      <input type="hidden" name="_csrf" value="${esc(csrf)}">
      <label class="adm-field"><span>사진 파일 <em>*</em> <small>JPG·PNG·WebP·GIF · 여러 장 한 번에 선택(최대 20장 · 요청 80MB 이하)</small></span>
        <input type="file" name="files" accept="image/jpeg,image/png,image/gif,image/webp" multiple required></label>
      <div class="ml-upload-row">
        <label class="adm-field"><span>제목 <small>(사진 이름 · 기관명)</small></span><input type="text" name="title" maxlength="120" placeholder="예: 충남도청 청사 전경"></label>
        <label class="adm-field"><span>분류</span><select name="category">${catOptions('기관 전경')}</select></label>
        <label class="adm-field"><span>검색 키워드 <small>(쉼표 구분)</small></span><input type="text" name="keywords" maxlength="200" placeholder="예: 충남도청, 홍성, 내포"></label>
      </div>
      <p class="adm-hint">여러 장을 올리면 제목을 비워 두었을 때 <strong>파일 이름</strong>이 제목이 되고, 제목을 적으면 <strong>‘제목 1 · 제목 2’</strong>로 등록됩니다. 온조 데스크는 사진이 없는 보도자료에 <strong>기관 전경 → 기관 로고 → 언론사 로고</strong> 순으로 사진방 사진을 자동으로 골라 넣습니다.</p>
      <div class="ml-upload-actions"><button type="submit" class="btn-adm btn-adm-primary">사진방에 등록</button></div>
    </form>
  </section>

  <section class="ml-board">
    <div class="ml-board-head">
      <form class="ml-filter" method="get" action="/admin/media">
        ${category ? `<input type="hidden" name="category" value="${esc(category)}">` : ''}
        <input type="search" name="q" value="${esc(q)}" placeholder="제목·기관명·키워드 검색 (예: 충남도청)" aria-label="사진 검색">
        <button type="submit" class="btn-adm btn-adm-ghost">검색</button>
        ${hasFilter ? '<a class="btn-adm btn-adm-ghost" href="/admin/media">초기화</a>' : ''}
      </form>
      <span class="ml-board-count">${hasFilter ? `조건에 맞는 사진 <strong>${nfmt(total)}</strong>장` : `전체 <strong>${nfmt(total)}</strong>장`}</span>
    </div>
    <nav class="adm-type-filter ml-cats" aria-label="사진 분류 필터"><span class="adm-type-label">분류</span>${chip('', '전체')}${cats.map((c) => chip(c, c)).join('')}</nav>
    ${rows.length ? `<div class="ml-grid">${rows.map(card).join('')}</div>` : `<div class="adm-empty">${hasFilter ? '선택한 조건에 맞는 사진이 없습니다.' : '사진방이 비어 있습니다.'} 위 <a href="#uploadCard">📷 사진 등록</a>에서 첫 사진을 올려 보세요.</div>`}
    <div class="adm-pager">
      <span>총 ${nfmt(total)}장 · ${page} / ${Math.max(1, totalPages)} 페이지</span>
      <div class="adm-pager-btns">
        ${page > 1 ? `<a class="btn-adm btn-adm-xs" href="${pageUrl(page - 1)}">← 이전</a>` : ''}
        ${page < totalPages ? `<a class="btn-adm btn-adm-xs" href="${pageUrl(page + 1)}">다음 →</a>` : ''}
      </div>
    </div>
  </section>`;
  return adminShell({ settings, user, csrf, title: '📷 사진방', active: 'media', body, query });
}
