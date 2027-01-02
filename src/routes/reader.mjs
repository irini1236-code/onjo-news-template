// Reader-facing route handlers.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { nowIso, fmtDateTime, fmtLongDate, articleYoutubeId, firstBodyImage, isMobileUa } from '../util.mjs';
import { getAllSettings, listCategories, topCategories, publicRootCategories, isPhantomRoot, childCategories, categoryScopeIds, videoPageMode } from '../db.mjs';
import * as store from '../store.mjs';
import { issueCaptcha, svgFromToken } from '../captcha.mjs';
import { getSessionUser, hashPassword, createSession, setSessionCookie, checkCsrf, normalizeRole, isAdminRole, canDeleteComment } from '../auth.mjs';
import { renderHomePage, pickFeedEditorial, diversifyTopNews, TOP_NEWS_MAX_PER_REGION, sectionBlockPick } from '../views/home.mjs';
import { resolveHomeModules, editorialCounts, moduleOpts } from '../home-modules.mjs';
import {
  renderCategoryPage, renderAllArticlesPage, renderSearchPage, renderMediaListPage, renderVideoListPage, renderArticlePage, renderReportPage, renderPolicyPage, renderNotFoundPage,
  renderBannerNoticePage,
} from '../views/pages.mjs';
import { robotsTxt, sitemapXml, sitemapPagesXml, sitemapChunkXml, rssXml, llmsTxt, faviconSvg } from '../views/seo.mjs';
import { sendHtml, sendText, redirect, parseRequest, clientIp, isSameOrigin } from '../http.mjs';
import { signupPage } from '../views/admin.mjs';
import { setThumbBrand, isVideoCategory, videoCategorySlug, normalizeAdsenseClientId, siteUrlOf } from '../views/layout.mjs';
import { homeCacheKey, homeCacheGet, homeCachePeek, homeCacheSet, clearHomeCache, readHomeSnapshot, homeSnapshotUsable, homeCacheGeneration } from '../home-cache.mjs';
import { triggerLiveEndedCheck, liveHomeCacheTtlMs } from '../live.mjs'; // v14.99: 🔴 LIVE 생중계 자동 OFF(종료 감지)
// v15.14: 공개 /signup · /report 레이트리밋(IP당 슬라이딩 윈도우)
import { signupLimiter, reportLimiter } from '../security.mjs';

// v14.81: 스냅샷 응답 뒤 정상 렌더까지의 유예(15초)
const HOME_SNAPSHOT_TTL_MS = 15_000;
import { promoteArticleImage, isPrivateMediaUrl } from '../uploads.mjs';

// v14.22: 홈 카드(4단 카테고리 박스·카테고리 섹션)의 대표(썸네일) 자리에 사진이 없는 기사가 올라 로고 자리표시가 뜨지 않도록,
//        대표 사진(image — 비어 있으면 저장소에서 본문 첫 <img> 로 채워진 값)이 있는 기사를 앞으로 올린다.
//        사진 없는 기사는 지워지지 않고 아래 텍스트 목록 줄로 내려간다.
function hasPhoto(a) {
  return !!(a && (String(a.image || '').trim() || firstBodyImage(a.body)));
}
function leadWithPhoto(list, leadCount = 1) {
  const arr = Array.isArray(list) ? list.slice() : [];
  if (arr.length < 2) return arr;
  const n = Math.max(1, Math.min(leadCount, arr.length));
  for (let k = 0; k < n; k += 1) {
    if (hasPhoto(arr[k])) continue;
    const i = arr.findIndex((a, idx) => idx > k && hasPhoto(a));
    if (i < 0) break;
    const pick = arr.splice(i, 1)[0];
    arr.splice(k, 0, pick);
  }
  return arr;
}

// v14.73: 서브면 목록 기본 페이지당 기사 수 — 설정 list_page_size(5~30, 기본 12).
//   왼쪽 목록과 오른쪽 사이드바의 하단 끝선이 비슷해지도록 고객사별로 조절할 수 있다(비어 있으면 12건).
function listPageSize(settings) {
  const n = parseInt(String((settings && settings.list_page_size) || ''), 10);
  return Number.isFinite(n) && n >= 5 && n <= 30 ? n : 12;
}

// v14.14: 영상 카테고리 — 설정 `video_category_slug` 에 해당하는 카테고리(없거나 비었으면 null).
function videoCategoryOf(settings, categories) {
  const slug = videoCategorySlug(settings);
  if (!slug) return null;
  return (categories || []).find((c) => c.slug === slug) || null;
}

// 재생 가능한 영상(유튜브 ID 또는 video_url)을 가진 기사인가 — 영상 템플릿 대표 플레이어 선정용.
function isPlayableVideo(a) {
  return !!(a && (articleYoutubeId(a) || String(a.video_url || '').trim()));
}

// v14.14: 메인 ‘포토’·‘영상’ 섹션 목록 — 관리자가 노출 위치에서 각각 체크한 기사(flagged)를 앞에 두고,
//        부족한 자리는 기존 방식(article_type · 영상 카테고리)의 최신 기사로 채운다.
// v14.19: 노출 위치 체크 기사도 자리 고정 없이 발행 시각 순서 그대로 — 모든 미디어 목록은 최신순 하나뿐이다.
//        (store.mediaArticles 가 영상 카테고리 ∪ 동영상뉴스 ∪ video_url ∪ [✓] 영상 / 포토 기사 ∪ [✓] 포토를 최신순으로 돌려준다.)

export function baseCtx(tenant) {
  const db = tenant.db;
  const settings = getAllSettings(db);
  setThumbBrand(settings);
  const now = nowIso();
  const categories = listCategories(db);
  const banners = store.activeBanners(db, now);
  banners.__client = normalizeAdsenseClientId(settings.adsense_client_id);
  banners.__mobile = false;
  const lastEd = store.lastEdited(db, now);
  const ticker = store.breakingItems(db, now, 10);
  return { tenant, db, settings, now, categories, banners, lastEd, ticker };
}

// v14.12 서브면 우측 사이드바 카테고리 섹션 4개 — 관리자 설정 side_cat_1~4(카테고리 slug),
// 비어 있으면 고객사 DB의 상위 카테고리를 정렬 순서대로 자동으로 채운다.
export function sideSectionsFor(ctx) { // v14.84: 관리자 미리보기(articlePreview)에서도 같은 사이드바를 쓴다
  const cats = ctx.categories || [];
  const topCats = publicRootCategories(cats)
    .sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || Number(a.id) - Number(b.id));
  const picked = [];
  const used = new Set();
  for (let i = 1; i <= 4; i += 1) {
    const slug = String(ctx.settings['side_cat_' + i] || '').trim();
    if (!slug) continue;
    const c = cats.find((x) => x.slug === slug);
    if (c && !isPhantomRoot(c) && !used.has(c.slug)) { used.add(c.slug); picked.push(c); }
  }
  for (const c of topCats) {
    if (picked.length >= 4) break;
    if (!used.has(c.slug)) { used.add(c.slug); picked.push(c); }
  }
  return picked.slice(0, 4).map((cat, idx) => {
    const scopeIds = categoryScopeIds(cats, cat);
    // v14.22: 사진 있는 기사를 앞에 세울 여유분까지 넉넉히 뽑는다(표시 개수는 뷰에서 5·4건).
    const items = store.visibleArticles(ctx.db, ctx.now, { categoryIds: scopeIds, limit: idx === 0 ? 12 : 8 });
    return { slug: cat.slug, name: cat.name, items, idx };
  });
}

export function docProps(ctx) { // v14.84: 관리자 미리보기(articlePreview)에서도 같은 독자 레이아웃 속성을 쓴다
  return {
    settings: ctx.settings, categories: ctx.categories, tickerItems: ctx.ticker,
    banners: ctx.banners, lastEdited: ctx.lastEd,
    // v14.34: 독자 화면 상단 바 ‘관리자’ 단추 — 관리자 세션(ns_sid)이 살아 있을 때만 값이 들어온다.
    viewer: ctx.req ? getSessionUser(ctx.db, ctx.req) : null,
  };
}

export function notFound(ctx, res, message = '') {
  const html = renderNotFoundPage({ ...docProps(ctx), message });
  sendHtml(res, 404, html);
}

// v14.81: 부팅 워밍업 — HTTP 왕복 없이(운영 host-guard 가 loopback 을 /api/health 에서만 허용) 같은 프로세스에서
//   홈 HTML(데스크톱·모바일)을 미리 렌더해 메모리 캐시·디스크 스냅샷을 채운다. server.listen 직후 1회 호출.
export function warmHome(tenant, { devices = [false, true] } = {}) {
  if (!tenant) return 0;
  const t0 = Date.now();
  for (const mobile of devices) {
    try {
      const ctx = baseCtx(tenant);
      ctx.banners.__mobile = mobile; // v15.22: 모바일 워밍 렌더에도 기기별 배너 분기 반영
      ctx.query = new URLSearchParams('_warm=1');
      ctx.method = 'GET';
      ctx.path = '/';
      ctx.url = new URL('http://localhost/?_warm=1');
      ctx.req = { headers: { 'user-agent': mobile
        ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
        : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' } };
      ctx.user = null;
      const res = { headersSent: false, writableEnded: false, writeHead() { this.headersSent = true; return this; }, setHeader() {}, getHeader() { return undefined; }, end() { this.writableEnded = true; }, write() {} };
      home(ctx, res);
    } catch (e) { console.warn('[news-template] warmHome failed:', e && e.message ? e.message : e); }
  }
  return Date.now() - t0;
}

// v15.14: 영상·포토 인메모리 캐시 예열 — 서랍 백필이 끝난 뒤 1회 호출(server.mjs warmUpBoot).
//   · 영상판(/category/video)이 쓰는 범위(영상 카테고리 · 카테고리 없음)와 포토(/photos)를 미리 채운다.
//   · 서랍이 아직 준비되지 않았으면 아무것도 하지 않는다(기존 SQL 경로 유지).
export function warmMedia(tenant) {
  if (!tenant || !tenant.db) return 0;
  const t0 = Date.now();
  try {
    const db = tenant.db;
    const settings = getAllSettings(db);
    const cats = listCategories(db);
    const vcat = videoCategoryOf(settings, cats);
    const now = nowIso();
    const scopes = [];
    if (vcat) scopes.push(categoryScopeIds(cats, vcat));
    scopes.push(null);
    for (const categoryIds of scopes) {
      try { store.mediaShapeCounts(db, now, { flag: 'is_main_video', categoryIds }); } catch { /* ignore */ }
      try { store.mediaArticles(db, now, { flag: 'is_main_video', categoryIds, shape: 'wide', limit: 24 }); } catch { /* ignore */ }
      try { store.mediaArticles(db, now, { flag: 'is_main_video', categoryIds, shape: 'shorts', limit: 5 }); } catch { /* ignore */ }
    }
    try { store.mediaArticles(db, now, { flag: 'is_main_photo', limit: 12 }); } catch { /* ignore */ }
  } catch { /* ignore */ }
  return Date.now() - t0;
}

// v15.22: 홈 SWR(single-flight) 재빌더 — STALE 응답을 보낸 뒤 이 함수가 키당 딱 1개만 백그라운드로 홈을 다시 렌더해 캐시를 교체한다.
//   · 같은 키로 재빌드가 진행 중이면 새로 시작하지 않는다(한꺼번에 몰린 요청도 재빌드 1회).
//   · 재빌드 도중 콘텐츠 무효화(세대 증가)가 일어나면 결과를 저장하지 않고 한 번 더 시도한다.
const HOME_REBUILDING = new Map();
const HOME_REBUILD_PC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HOME_REBUILD_MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

export function homeRebuildInFlight(cacheKey) {
  return cacheKey ? HOME_REBUILDING.has(cacheKey) : HOME_REBUILDING.size > 0;
}

export function scheduleHomeRebuild(tenant, cacheKey) {
  if (!tenant || !cacheKey) return false;
  if (HOME_REBUILDING.has(cacheKey)) return false;
  const mobile = /\|m$/.test(cacheKey);
  const token = { startedAt: Date.now(), attempts: 0 };
  HOME_REBUILDING.set(cacheKey, token);
  // STALE 응답 본문이 소켓으로 빠져나간 뒤에 재빌드를 시작한다(재빌드 동기 쿼리가 응답 전송을 붙잡지 않게 25ms 양보).
  const kick = setTimeout(() => {
    let retry = false;
    let retryDelay = 0;
    try {
      token.attempts += 1;
      const gen = homeCacheGeneration();
      const ctx = baseCtx(tenant);
      ctx.banners.__mobile = mobile;
      ctx.query = new URLSearchParams('');
      ctx.method = 'GET';
      ctx.path = '/';
      ctx.url = new URL('http://localhost/');
      ctx.req = { method: 'GET', url: '/', headers: { host: (tenant.meta && tenant.meta.domain) || 'localhost', 'user-agent': mobile ? HOME_REBUILD_MOBILE_UA : HOME_REBUILD_PC_UA } };
      ctx.user = null;
      ctx.homeCacheKey = cacheKey;
      ctx.homeRebuildGen = gen;
      const res = { headersSent: false, writableEnded: false, writeHead() { this.headersSent = true; return this; }, setHeader() {}, getHeader() { return undefined; }, end() { this.writableEnded = true; }, write() {} };
      const t0 = Date.now();
      home(ctx, res);
      const ms = Date.now() - t0;
      if (homeCacheGeneration() !== gen) {
        console.warn(`[news-template] home SWR rebuild ${cacheKey} discarded (invalidated during rebuild, ${ms}ms)`);
        if (token.attempts < 2) { retry = true; retryDelay = 20; }
      } else {
        console.log(`[news-template] home SWR rebuild ${cacheKey} ${ms}ms`);
      }
    } catch (e) {
      console.warn('[news-template] home SWR rebuild failed:', e && e.message ? e.message : e);
      if (token.attempts < 2) { retry = true; retryDelay = 1000; }
    } finally {
      HOME_REBUILDING.delete(cacheKey);
      if (retry) {
        const t = setTimeout(() => { try { scheduleHomeRebuild(tenant, cacheKey); } catch { /* ignore */ } }, retryDelay);
        if (t && typeof t.unref === 'function') t.unref();
      }
    }
  }, 25);
  if (kick && typeof kick.unref === 'function') kick.unref();
  return true;
}

export function home(ctx, res) {
  // v14.51: 공개 홈 메모리 캐시(TTL 60초) — 쓰기 시 즉시 무효화. 캐시 대상이 아니면(관리자·미리보기 등) BYPASS.
  // v14.81: 부팅 워밍업(/?_warm=1)은 캐시를 건너뛰고 새로 렌더해 캐시·디스크 스냅샷을 채운다.
  const warm = !!(ctx.query && typeof ctx.query.get === 'function' && ctx.query.get('_warm') === '1');
  let cacheKey = ctx.homeCacheKey !== undefined ? ctx.homeCacheKey : homeCacheKey(ctx);
  if (warm && !cacheKey && ctx.tenant) {
    const ua = ctx.req && ctx.req.headers && ctx.req.headers['user-agent'];
    cacheKey = `${ctx.tenant.slug || 'default'}|${isMobileUa(ua) ? 'm' : 'd'}`;
  }
  if (!warm && ctx.homeCacheKey === undefined && cacheKey) {
    const peek = homeCachePeek(cacheKey);
    if (peek && peek.state === 'fresh') { sendHtml(res, 200, peek.html, { 'X-Home-Cache': 'HIT' }); return; }
    if (peek && peek.state === 'stale') {
      // v15.22: TTL 이 지났어도 기존 HTML 을 즉시 응답(STALE)하고 뒤에서 1회만 비동기 재빌드한다.
      sendHtml(res, 200, peek.html, { 'X-Home-Cache': 'STALE' });
      try { scheduleHomeRebuild(ctx.tenant, cacheKey); } catch { /* ignore */ }
      return;
    }
  }
  // v14.81: 컨테이너 재시작 직후(cold DB)에는 홈 렌더가 5~12초 이벤트 루프를 막는다 — 마지막 정상 홈 스냅샷을 즉시 응답하고
  //   15초 뒤 정상 렌더로 넘긴다. 스냅샷이 없으면 그냥 렌더한다.
  if (!warm && ctx.homeRebuildGen === undefined && cacheKey && homeSnapshotUsable()) {
    const snap = readHomeSnapshot(ctx.tenant, cacheKey);
    if (snap) { homeCacheSet(cacheKey, snap, null, HOME_SNAPSHOT_TTL_MS); sendHtml(res, 200, snap, { 'X-Home-Cache': 'SNAPSHOT' }); return; }
  }
  const { db, now } = ctx;
  const all = store.visibleArticles(db, now, { limit: 120 });
  // 헤드라인 톱기사 묶음(최신순) — 타입 A: 1~3위 슬라이드 캐러셀 + 4~6위 가운데 카드 3장. 타입 B: 1~5위 롤링.
  let hero = store.headlineStories(db, now, 6);
  // v14.73: 편집국이 ‘헤드라인’(is_top)으로 직접 지정한 기사가 하나도 없을 때 headlineStories 가 돌려주는
  //        최신 6건 자동 폴백도 지역이 한쪽으로 쏠리지 않게 — 최신 48건 후보에서 지역 분산(1건→2건→최신순)으로 다시 고른다.
  if (hero.length && !hero.some((a) => a && Number(a.is_top) === 1)) {
    hero = diversifyTopNews(store.visibleArticles(db, now, { limit: 48 }), 6, { maxPerRegion: TOP_NEWS_MAX_PER_REGION });
  }
  // v14.52: 관리자 ‘노출 위치 [✓] 탑뉴스’(is_top_news=1) 기사 — 탑뉴스 카드 앞자리에 먼저 배치한다.
  const topNewsDesignated = store.topNewsStories(db, now, 12);
  const top = hero[0] || all[0] || null;
  const rest = all.filter((a) => !top || a.id !== top.id);
  // 타입 A 히어로 3단 맨 오른쪽 칼럼 — 관리자가 지정한 섹션(기본 politics)의 최신 기사 5~6건.
  const wantedSection = String(ctx.settings.hero_right_category_slug || 'politics');
  const heroSectionCat = ctx.categories.find((c) => c.slug === wantedSection && c.parent_id == null)
    || ctx.categories.find((c) => c.slug === wantedSection)
    || ctx.categories.find((c) => c.slug === 'politics') || null;
  let heroSectionArticles = [];
  if (heroSectionCat) {
    const scope = new Set(categoryScopeIds(ctx.categories, heroSectionCat));
    const secAll = all.filter((a) => scope.has(Number(a.category_id))||scope.has(Number(a.secondary_category_id)));
    const heroIds = new Set(hero.map((a) => a.id));
    const merged = secAll.filter((a) => !heroIds.has(a.id));
    if (merged.length < 5) {
      for (const a of secAll) {
        if (merged.length >= 6) break;
        if (!merged.some((x) => x.id === a.id)) merged.push(a);
      }
    }
    heroSectionArticles = merged.slice(0, 6);
  }
  // 1차 카테고리별 섹션 — 상위 카테고리 섹션에는 2차 하위 카테고리 기사까지 모아 보여준다.
  // v14.8: '오피니언' 카테고리를 먼저 slug 'opinion' 으로 찾는다. (하위 메뉴 '칼럼' 이 오피니언보다 앞 sort 가 되어
  //        이름에 '칼럼'이 들어간 카테고리를 먼저 집어가면 하위 칼럼을 오피니언으로 잘못 잡으므로 단계적으로 찾는다.)
  const opinionCat = ctx.categories.find((c) => c.slug === 'opinion')
    || ctx.categories.find((c) => c.name === '오피니언' || (c.name.includes('오피니언') && c.parent_id == null))
    || ctx.categories.find((c) => c.name.includes('오피니언'))
    || ctx.categories.find((c) => c.name.includes('칼럼') && c.parent_id == null)
    || ctx.categories.find((c) => c.name.includes('칼럼'));
  const siteType = ['classic', 'magazine', 'briefing', 'feed'].includes(ctx.settings.site_type) ? ctx.settings.site_type : 'classic';
  // v14.20: D타입 홈 모듈(home_modules) — 모듈 순서·노출·개수 옵션은 reader 데이터 양(양)에도 반영한다.
  const feedModules = siteType === 'feed' ? resolveHomeModules(ctx.settings, ctx.categories) : [];
  // v14.71: D타입 홈 ‘오피니언’ 박스의 범위 — opinion_cols(기자수첩·칼럼 2열) 모듈이 실제로 켜져 렌더될 때만 오피니언 자체 기사로 제한한다.
  const opinionColsOn = siteType === 'feed' && feedModules.some((m) => m && m.type === 'opinion_cols' && m.on !== false);
  const feedOpt = (type) => moduleOpts(feedModules, type) || {};
  const feedCatCount = (slug) => {
    const m = feedModules.find((x) => x.type === 'cat_feed' && x.slug === slug);
    if (!m) return 5;
    return Math.max(3, Math.min(8, Number(m.opts && m.opts.count) || 5));
  };
  const feedEdCounts = editorialCounts(feedModules);
  let feedEditorial = null;
  // v6: 1면 상단 헤드라인(타입 A 3단 히어로 · 타입 B 롤링 · 타입 C 리드+헤드라인 목록 · 타입 D 커버스토리 2장)에 이미 노출된 기사 ID.
  //     바로 아래 최신 뉴스·카테고리별 뉴스에서는 빠지고, 기사가 모자라 빈 칸이 생길 때만 부족분을 되채운다.
  let leadIds;
  let backOrder;
  if (siteType === 'magazine') {
    leadIds = new Set(hero.slice(0, 5).map((a) => a.id));
    backOrder = hero.slice(0, 5).slice().reverse();
  } else if (siteType === 'briefing') {
    const leadList = [top, ...rest.slice(0, 5)].filter(Boolean);
    leadIds = new Set(leadList.map((a) => a.id));
    backOrder = leadList.slice().reverse();
  } else if (siteType === 'feed') {
    // v14.10 타입 D — 첫 화면 에디토리얼 8건(롤링 헤드라인 4건 + 탑뉴스 카드 4건)에
    // 노출된 기사는 아래 카테고리·지역 섹션에서 뺀다(1면 중복 제외).
    // feedHome()과 같은 pickFeedEditorial()로 뽑아야 순서·구성이 어긋나지 않는다.
    const ed = pickFeedEditorial({ hero, top, rest, all, topNewsDesignated, settings: ctx.settings }, feedEdCounts); // v14.89: 탑뉴스 제외 지역(top_news_exclude_regions) 반영
    feedEditorial = ed;
    const coverList = [...ed.heroSlides, ...ed.topNews];
    leadIds = new Set(coverList.map((a) => a.id));
    backOrder = coverList.slice().reverse();
  } else {
    leadIds = new Set([...hero.map((a) => a.id), ...heroSectionArticles.map((a) => a.id)]);
    // 부족분을 되채울 때는 덜 눈에 띄는 지정 섹션(오른쪽 목록) → 가운데 카드 → 큰 사진 순으로 채운다.
    backOrder = [...heroSectionArticles, ...hero.slice().reverse()];
  }
  // v14.90: 홈 섹션 블록(현장n이슈·기획·특집·포토뉴스·지역 보도자료 등)은 1면(헤드라인·탑뉴스)에 노출된 기사라도
  //        자기 카테고리 최신 기사 그대로 보여 준다 — 리드(leadIds) 제외 없이 블록 안의 같은 기사만 한 번만(sectionBlockPick).
  //        dedupe(리드 제외)는 아래 ‘최신 뉴스’ 목록(latestPool)에만 남긴다.
  const dedupe = (list, min = 0) => {
    const fresh = list.filter((a) => !leadIds.has(a.id));
    if (fresh.length >= min) return fresh;
    const inList = new Set(list.map((a) => a.id));
    const back = [];
    const seen = new Set();
    for (const a of [...backOrder, ...list]) {
      if (!inList.has(a.id) || seen.has(a.id) || !leadIds.has(a.id)) continue;
      seen.add(a.id);
      back.push(a);
    }
    return fresh.concat(back).slice(0, min);
  };
  const sectionMin = siteType === 'magazine' ? 4 : 5;
  // v14.7: 홈 카테고리 섹션은 전역 최신 120건 풀이 아니라 카테고리별 최신 기사에서 직접 뽑는다.
  //        (오래된 코너 기사가 많은 아카이브형 언론사에서도 현장N이슈·기획특집·칼럼·기자수첩·굿뉴스TV 같은 코너 섹션이 빠지지 않고 노출된다.)
  //        하위 카테고리가 있는 상위 카테고리(뉴스▸정치·사회…, 지역 보도자료▸시군)는 아래 멀티 칼럼 블록(regionSections)이 맡으므로 섹션 풀을 조회하지 않는다.
  // v14.8: 오피니언 카테고리에 하위 카테고리(기자수첩·칼럼 등)가 있어도 홈 코너 섹션으로 각각 이어지도록
  //        오피니언 자리는 그 하위 카테고리들이 대신한다(오피니언 자체는 아래 하단 오피니언 박스가 맡고,
  //        박스·오피니언 목록은 categoryScopeIds 로 하위 카테고리 기사까지 함께 보여 준다). 하위가 없으면 예전처럼 오피니언만 제외.
  const sectionSources = publicRootCategories(ctx.categories)
    .flatMap((c) => (opinionCat && c.id === opinionCat.id ? childCategories(ctx.categories, c.id) : [c]));
  const sections = sectionSources
    .map((c) => {
      const children = childCategories(ctx.categories, c.id);
      if (children.length) return { cat: c, children, articles: [] };
      const pool = store.visibleArticles(db, now, { categoryId: c.id, limit: 40 });
      // v14.15: D타입의 오피니언 하위(기자수첩·칼럼)는 2열 블록(첫 기사 사진+제목, 아래 제목만 5개)이라 최신 6건을 뽑는다.
      // v14.20: D타입 카테고리 피드 모듈의 '기사 수' 옵션만큼 뽑는다.
      let need = (siteType === 'feed' && opinionCat && Number(c.parent_id) === Number(opinionCat.id)) ? 6 : sectionMin;
      if (siteType === 'feed' && !(opinionCat && Number(c.parent_id) === Number(opinionCat.id))) need = Math.max(3, feedCatCount(c.slug));
      return { cat: c, children, articles: leadWithPhoto(sectionBlockPick(pool, need), 1) };
    })
    .filter((s) => s.articles.length || (s.children && s.children.length));
  // 하위 카테고리가 있는 상위 카테고리(예: 지역 ▸ 세종·천안·아산·충남) — 메인의 4칸 멀티 칼럼용.
  // 각 하위 지역별 최신 기사 5건(위 2건 사진+제목, 아래 3건 목록)을 뽑는다.
  const regionSections = sections
    .filter((s) => s.children && s.children.length)
    .map((s) => ({
      cat: s.cat,
      children: s.children.map((ch) => ({
        cat: ch,
        articles: leadWithPhoto(sectionBlockPick(store.visibleArticles(db, now, { categoryId: ch.id, limit: 60 }), 5), 2),
      })),
    }))
    .filter((r) => r.children.some((ch) => ch.articles.length));
  const feedRegionCount = Math.max(3, Math.min(5, Number(feedOpt('region_grid').count) || 5));
  // v14.15: D타입 홈 4칸 멀티 칼럼 설정 —
  //   feed_news_cols: '뉴스' 블록 4칸의 칼럼 구성을 쉼표로 지정(예: 'politics,education,scope:local=지역뉴스,interview').
  //                   'scope:<slug>' 는 그 카테고리+하위 전체에서 최신순, '=표시명' 으로 칼럼 제목을 바꿀 수 있다.
  //   home_region_block: '0' 이면 지역 보도자료(local) 칼럼 블록을 메인에서 뺀다(4칸에 지역뉴스가 이미 들어갈 때).
  let regionView = regionSections;
  if (siteType === 'feed') {
    const colsSpec = String(ctx.settings.feed_news_cols || '').trim();
    const hideLocalBlock = String(ctx.settings.home_region_block ?? '1') === '0';
    if (colsSpec) {
      const tokens = colsSpec.split(',').map((t) => t.trim()).filter(Boolean);
      const cols = tokens.map((tok) => {
        let slug = tok; let label = '';
        const m = tok.match(/^scope:([^=]+)(?:=(.+))?$/);
        if (m) { slug = m[1]; label = m[2] || ''; }
        const c = ctx.categories.find((x) => x.slug === slug);
        if (!c) return null;
        const pool = m
          ? store.visibleArticles(db, now, { categoryIds: categoryScopeIds(ctx.categories, c), limit: 60 })
          : store.visibleArticles(db, now, { categoryId: c.id, limit: 60 });
        return { cat: label ? { ...c, name: label } : c, articles: leadWithPhoto(sectionBlockPick(pool, feedRegionCount), 1) };
      }).filter(Boolean);
      if (cols.length) {
        const newsCat = ctx.categories.find((x) => x.slug === 'news') || { slug: 'news', name: '뉴스' };
        regionView = [
          { cat: newsCat, children: cols },
          ...regionSections.filter((b) => b.cat.slug !== 'news' && !(hideLocalBlock && b.cat.slug === 'local')),
        ];
      }
    } else if (hideLocalBlock) {
      regionView = regionSections.filter((b) => b.cat.slug !== 'local');
    }
  }
  // 최신 뉴스 목록 — 헤드라인에 이미 나온 기사를 빼고 채운다(부족분만 fallback). 오피니언·칼럼은 오른쪽 칼럼 상자에 따로 보여 준다.
  // (v14.90부터 이 리드 제외는 섹션 블록에는 적용하지 않고 이 최신 뉴스 목록에만 적용한다.)
  const latestSource = (siteType === 'classic' && opinionCat) ? all.filter((a) => Number(a.category_id) !== Number(opinionCat.id) && Number(a.secondary_category_id) !== Number(opinionCat.id)) : all;
  const latestPool = dedupe(latestSource, (siteType === 'magazine' || siteType === 'feed') ? 8 : 9);
  const videoCat = videoCategoryOf(ctx.settings, ctx.categories);
  // v15.00: 영상판 표시 방식 — 홈 영상 섹션도 'wide'(롱폼만)·'shorts'(쇼츠만) 모드면 그 비율만 노출한다('both' 기본은 기존 그대로).
  const videoMode = videoPageMode(ctx.settings);
  const homeVideoShape = videoMode === 'both' ? null : videoMode;
  // v14.20: D타입 모듈 옵션(개수)에 맞춰 영상·포토·많이 본 뉴스 양을 조정한다.
  // v14.30: D타입 메인 영상판 3개씩 넘기기(최대 15개 = 5쪽)를 위해 최신 영상을 15건까지 불러온다.
  const videoLimit = siteType === 'feed' ? 15 : Math.max(10, Math.min(6, Number(feedOpt('video_theater').count) || 3) + 6);
  const photoLimit = siteType === 'feed' ? Math.max(3, Math.min(10, Number(feedOpt('photo_showcase').count) || 10)) : 10;
  // v15.04: 홈 독립 영상 모듈(video_wide · video_shorts) — 비율별로 따로 불러온다(쇼츠가 오래돼도 최신 15건 밖으로 밀려나지 않게).
  //   해당 모듈이 켜져 있는 D타입(피드) 사이트에서만 추가 조회한다.
  const videoCatScope = videoCat ? categoryScopeIds(ctx.categories, videoCat) : null;
  const feedModOn = (type) => siteType === 'feed' && feedModules.some((m) => m && m.type === type && m.on !== false);
  const videosWide = feedModOn('video_wide')
    ? store.mediaArticles(db, now, { flag: 'is_main_video', categoryIds: videoCatScope, limit: 12, shape: 'wide' })
    : null;
  const videosShorts = feedModOn('video_shorts')
    ? store.mediaArticles(db, now, { flag: 'is_main_video', categoryIds: videoCatScope, limit: 12, shape: 'shorts' })
    : null;
  const rankLimit = siteType === 'feed'
    ? Math.max(3, Math.min(10, Math.max(Number(feedOpt('side_rank').count) || 7, Number(feedOpt('bottom_widgets').count) || 7)))
    : 7;
  const data = {
    settings: ctx.settings,
    all, top, rest, hero, topNewsDesignated,
    // v14.14: 홈 영상 템플릿 섹션의 제목·링크 기준 — 영상 카테고리(굿뉴스TV 등) { slug, name } 또는 null
    videoCat: videoCat ? { slug: videoCat.slug, name: videoCat.name } : null,
    heroSection: { cat: heroSectionCat, articles: heroSectionArticles },
    rankingList: store.ranking(db, now, rankLimit, ctx.settings.ranking_days),
    breaking: ctx.ticker,
    sections,
    regionSections: regionView,
    latestPool,
    photos: store.mediaArticles(db, now, { flag: 'is_main_photo', limit: photoLimit }),
    // v14.20: D타입 홈 모듈 배열 + 미리 뽑은 에디토리얼(커버·탑뉴스) — feedHome()이 그대로 렌더한다.
    modules: feedModules,
    editorial: feedEditorial,
    // v14.14: 메인 검은 배경 영상 템플릿 섹션 목록 —
    //        ‘노출 위치 [✓] 영상’ 체크 기사(is_main_video)를 맨 앞에 두고, 영상 카테고리(굿뉴스TV 등) 기사
    //        (카테고리 미지정이면 article_type='video')로 채운다. 유튜브 iframe 뉴스도 썸네일을 뽑아 카드로 보여 준다.
    // v14.19: 모든 영상 기사(영상 카테고리 ∪ 동영상뉴스 article_type='video' ∪ video_url 보유 ∪ [✓] 영상)를
    //        최신 발행순으로 보여 준다 — 굿뉴스365처럼 새 영상이 주제 카테고리에 올라와도 굿뉴스TV 맨 앞에 온다.
    videos: store.mediaArticles(db, now, { flag: 'is_main_video', categoryIds: videoCat ? categoryScopeIds(ctx.categories, videoCat) : null, limit: videoLimit, shape: homeVideoShape }),
    // v15.04: 독립 영상 모듈용 비율별 목록(모듈이 꺼져 있으면 null → home.mjs 가 d.videos 로 대체/숨김)
    videosWide,
    videosShorts,
    // v15.00: 영상판 표시 방식 — 홈 영상 섹션 렌더(videoGallery·feed 그리드)가 쇼츠만 모드에서 9:16 세로 카드로 그리게 넘긴다.
    videoMode,
    // v14.71: D타입 홈 ‘오피니언’ 박스 — opinion_cols(기자수첩·칼럼 2열) 모듈이 실제로 켜져 렌더될 때만 중복 방지를 위해
    //   오피니언 자체 기사만(opinionColsOn), 꺼져 있으면(현재 굿뉴스365) 오피니언 + 하위 카테고리(기자수첩·칼럼·특별기고 등)
    //   전체를 최신 발행순(published_at DESC, id DESC)으로 뽑는다.
    opinions: opinionCat
      ? store.visibleArticles(db, now, (siteType === 'feed' && opinionColsOn)
        ? { categoryId: opinionCat.id, limit: 5 }
        : { categoryIds: categoryScopeIds(ctx.categories, opinionCat), limit: 5 })
      : [],
  };
  const html = renderHomePage({ ...docProps(ctx), activeSlug: '', data });
  // v14.99: 🔴 LIVE 생중계 — 켜져 있을 때만 유튜브 종료 여부를 가법게 확인(60초 캐시·2초 타임아웃·비동기·비차단)
  //        꺼져 있으면 유튜브 요청 0건. 자동 종료 시각이 가까우면 홈 캐시 TTL 도 그 시각에 맞춘다.
  try { triggerLiveEndedCheck({ db, settings: ctx.settings, tenantSlug: (ctx.tenant && ctx.tenant.slug) || '' }); } catch { /* ignore */ }
  if (cacheKey) homeCacheSet(cacheKey, html, ctx.tenant, liveHomeCacheTtlMs(ctx.settings), ctx.homeRebuildGen !== undefined ? ctx.homeRebuildGen : null);
  sendHtml(res, 200, html, { 'X-Home-Cache': cacheKey ? (ctx.homeRebuildGen !== undefined ? 'REBUILT' : 'MISS') : 'BYPASS' });
}

// v15.25: 깊은 목록·검색 페이지 보호(크롤러·봇 부하 차단 · SEO 정석 · 3곳 공통)
//   · /articles · /category/* · /photos · /videos(영상판) 에서 page > 50:
//       <meta name="robots" content="noindex,follow">(pages.mjs) + Cache-Control: public, max-age=300
//     — 기사는 sitemap.xml + 1~50쪽 목록으로 이미 모두 연결돼 있어 기존 기사 색인은 그대로다.
//   · page > 10: HTML 인메모리 캐시(5분) — 크롤러가 같은 깊은 페이지를 반복 타격해도
//     깊은 OFFSET 스캔을 다시 돌리지 않고 즉시 응답한다(X-List-Cache: MISS → HIT).
//   · 1~50쪽 목록 · /article/* · /sitemap*.xml · /rss.xml · 홈은 절대 건드리지 않는다.
export const LIST_PAGE_NOINDEX_MAX = 50;
export const LIST_PAGE_CACHE_MIN = 10;
const LIST_PAGE_CACHE_TTL_MS = 5 * 60_000;
const listPageHtmlCache = new Map();
export function clearListPageHtmlCache() { listPageHtmlCache.clear(); }
// 깊은 검색 페이지 상한 — 이보다 깊은 page 는 DB 조회 없이 안내만(200) + 짧은 캐시. 1~20쪽 사용자 검색은 100% 정상.
export const SEARCH_PAGE_MAX = 20;

function isAnonymousVisitor(ctx) {
  try { return !(ctx.req && getSessionUser(ctx.db, ctx.req)); } catch { return true; }
}
function listPageCacheKey(ctx, kind, page) {
  const device = isMobileUa(ctx.req && ctx.req.headers && ctx.req.headers['user-agent']) ? 'm' : 'd';
  return `${(ctx.tenant && ctx.tenant.slug) || ''}|${kind}|${device}|${page}`;
}
function listPageHeaders(page, anonymous, cacheHit) {
  const headers = {};
  if (page > LIST_PAGE_NOINDEX_MAX && anonymous) {
    headers['Cache-Control'] = 'public, max-age=300';
    headers['Vary'] = 'User-Agent'; // 배너 분기(모바일 UA)가 있으므로 공유 캐시는 UA 별로 나눈다
  }
  if (page > LIST_PAGE_CACHE_MIN) headers['X-List-Cache'] = anonymous ? (cacheHit ? 'HIT' : 'MISS') : 'BYPASS';
  return headers;
}
// 깊은 목록 페이지(page > 10)는 5분 메모리 캐시로 즉시 응답한다. build() 는 캐시 MISS 일 때만 실행된다.
function sendListPageHtml(ctx, res, kind, page, build) {
  const anonymous = isAnonymousVisitor(ctx);
  const useCache = anonymous && page > LIST_PAGE_CACHE_MIN;
  const key = listPageCacheKey(ctx, kind, page);
  if (useCache) {
    const hit = listPageHtmlCache.get(key);
    if (hit && Date.now() - hit.at < LIST_PAGE_CACHE_TTL_MS) return sendHtml(res, 200, hit.html, listPageHeaders(page, anonymous, true));
  }
  const html = build();
  if (useCache) {
    if (listPageHtmlCache.size >= 200) listPageHtmlCache.clear();
    listPageHtmlCache.set(key, { at: Date.now(), html });
  }
  return sendHtml(res, 200, html, listPageHeaders(page, anonymous, false));
}

export function category(ctx, res, slug, query) {
  const cat = store.categoryBySlug(ctx.db, slug);
  if (!cat) return notFound(ctx, res, '요청하신 카테고리를 찾을 수 없습니다.');
  const page = Math.max(1, parseInt(query.get('page') || '1', 10) || 1);
  // v14.14: 영상 카테고리(굿뉴스TV 등)는 일반 목록이 아니라 온조 영상 템플릿 화면으로 렌더링한다.
  // v15.00: 영상판 롱폼·쇼츠 분리 — ?type= 탭 필터(query)도 그대로 넘긴다.
  if (isVideoCategory(ctx.settings, cat.slug)) return renderVideoTemplate(ctx, res, { vcat: cat, page, query });
  // v15.25: 깊은 목록 페이지 보호 — page > 10 HTML 5분 메모리 캐시 · page > 50 noindex + Cache-Control(5분)
  return sendListPageHtml(ctx, res, `category:${cat.slug}`, page, () => {
    // v14.12 카테고리 목록도 전체기사와 같은 페이지당 15건 — 우측 사이드바 높이와 좌우 균형.
    const pageSize = listPageSize(ctx.settings);
    const children = childCategories(ctx.categories, cat.id);
    const parent = cat.parent_id != null ? (ctx.categories.find((c) => Number(c.id) === Number(cat.parent_id)) || null) : null;
    const siblings = parent ? childCategories(ctx.categories, parent.id) : [];
    // 상위 카테고리(/category/local)는 하위 카테고리 기사까지 모두 모아 보여준다.
    const scopeIds = categoryScopeIds(ctx.categories, cat);
    const total = store.countVisible(ctx.db, ctx.now, { categoryIds: scopeIds });
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    // v15.25: 범위 밖 페이지는 결과가 비어 있음이 이미 확정 — 깊은 OFFSET 스캔을 건너뛴다.
    // v14.71: 목록 카드 전용 가벼운 조회(본문 앞 900자 발췌) — 카테고리·지역 보도자료 목록
    const articles = page > totalPages ? [] : store.listVisibleArticles(ctx.db, ctx.now, { categoryIds: scopeIds, limit: pageSize, offset: (page - 1) * pageSize });
    return renderCategoryPage({
      ...docProps(ctx), activeSlug: cat.slug, category: cat, children, parent, siblings, articles, total, page, totalPages,
      rankingList: store.ranking(ctx.db, ctx.now, 7, ctx.settings.ranking_days),
      sideSections: sideSectionsFor(ctx),
    });
  });
}

// 전체기사 목록(/articles) — 상단 메뉴 ‘전체’. 최신 발행순 + 페이지네이션 + 사이드바.
export function allArticles(ctx, res, query) {
  const page = Math.max(1, parseInt(query.get('page') || '1', 10) || 1);
  // v15.25: 깊은 목록 페이지 보호 — page > 10 HTML 5분 메모리 캐시 · page > 50 noindex + Cache-Control(5분)
  return sendListPageHtml(ctx, res, 'articles', page, () => {
    const pageSize = listPageSize(ctx.settings);
    const total = store.countVisible(ctx.db, ctx.now);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    // v15.25: 범위 밖 페이지는 결과가 비어 있음이 이미 확정 — 깊은 OFFSET 스캔을 건너뛴다.
    // v14.71: 목록 카드 전용 가벼운 조회(본문 앞 900자 발췌)
    const articles = page > totalPages ? [] : store.listVisibleArticles(ctx.db, ctx.now, { limit: pageSize, offset: (page - 1) * pageSize });
    return renderAllArticlesPage({
      ...docProps(ctx), activeSlug: 'articles', articles, total, page, totalPages,
      rankingList: store.ranking(ctx.db, ctx.now, 7, ctx.settings.ranking_days),
      sideSections: sideSectionsFor(ctx),
    });
  });
}

// v14.14: 온조 영상 템플릿 화면 — 영상 카테고리(/category/{videoSlug}, 예: 굿뉴스TV 922건)와 /videos 가 함께 쓴다.
//  · 범위: 영상 카테고리가 있으면 그 카테고리 기사 ∪ 모든 동영상뉴스(article_type='video')·video_url 보유·[✓] 영상 기사,
//          없으면 동영상뉴스·video_url 보유·[✓] 영상 기사.
//  · 정렬은 언제나 최신 발행순(published_at DESC, id DESC) — [✓] 영상·featured 고정 없음.
//  · 1페이지에는 최신 재생 가능 영상 1건을 대표 플레이어로 올리고 나머지는 16:9 영상 카드 그리드(페이지당 12건).
// v15.00: 영상판 롱폼(16:9) / 쇼츠(9:16) 분리 — 표시 방식(settings.video_page_mode)과 탭(?type=all|wide|shorts)을 해석한다.
//  · 'both'(기본): 탭 [전체] [롱폼 (16:9)] [쇼츠 (9:16)] · ?type= 이 없거나 all 이면 전체(비율별 섹션), wide/shorts 면 그 비율만.
//  · 'wide'/'shorts': 탭 없이 그 비율 기사만 (?type 은 무시).
function videoListQuery(settings, query) {
  const mode = videoPageMode(settings);
  const raw = String((query && typeof query.get === 'function' && query.get('type')) || '').trim().toLowerCase();
  const req = ['all', 'wide', 'shorts'].includes(raw) ? raw : 'all';
  return { mode, tab: mode === 'both' ? req : mode };
}

function renderVideoTemplate(ctx, res, { vcat = null, page = 1, query = null } = {}) {
  const scope = vcat ? { categoryIds: categoryScopeIds(ctx.categories, vcat) } : {};
  const pageSize = 12;
  const { mode, tab } = videoListQuery(ctx.settings, query);
  // v15.25: 깊은 영상판 페이지(page > 10) HTML 5분 메모리 캐시 — 같은 깊은 페이지 반복 타격은 즉시 응답
  const anonymous = isAnonymousVisitor(ctx);
  const useVideoCache = anonymous && page > LIST_PAGE_CACHE_MIN;
  const videoCacheKey = listPageCacheKey(ctx, `video:${vcat ? vcat.slug : '-'}:${mode}:${tab}`, page);
  if (useVideoCache) {
    const hit = listPageHtmlCache.get(videoCacheKey);
    if (hit && Date.now() - hit.at < LIST_PAGE_CACHE_TTL_MS) {
      res.setHeader('X-Media-Cache', 'HIT');
      return sendHtml(res, 200, hit.html, listPageHeaders(page, anonymous, true));
    }
  }
  // v15.14: 이번 요청에서 영상·포토 캐시를 새로 만들었는지(MISS) 아니면 캐시 히트인지(HIT) 응답 헤더로 알린다.
  const mediaStoresBefore = (store.mediaCacheStats(ctx.db) || {}).stores || 0;
  // 건수 — 전체 · 롱폼(16:9) · 쇼츠(9:16) (한 번의 집계 쿼리 · mediaArticles 와 같은 범위)
  const sc = store.mediaShapeCounts(ctx.db, ctx.now, { flag: 'is_main_video', ...scope });
  const counts = { all: sc.total, wide: sc.wide, shorts: sc.shorts };
  const view = {
    ...docProps(ctx), activeSlug: vcat ? vcat.slug : '', category: vcat, mode, tab, counts,
    rankingList: store.ranking(ctx.db, ctx.now, 7, ctx.settings.ranking_days),
    sideSections: sideSectionsFor(ctx),
  };
  let p;
  if (mode === 'both' && tab === 'all') {
    // 전체 — 롱폼(16:9) 섹션과 쇼츠(9:16) 섹션을 나눠 보여 준다.
    // v15.08(확정): ① 1쪽 = 대표 롱폼 1 + 롱폼 4열 × 2줄(8개, wideSlots = 8 → 빈 칸 0) + 쇼츠 큰 1줄 5칸(최대 5개).
    // v15.26: ② 섹션마다 독립 페이지 넘김 — 롱폼 그리드 아래 ?type=wide&page=N · 쇼츠 그리드 아래 ?type=shorts&page=N.
    //        · wideTotalPages(대표 1 제외 그리드 12건/쪽) · shortsTotalPages(쇼츠 12건/쪽)를 각 섹션 넘김에 넘긴다(2쪽 이상일 때만 표시).
    const wideTotal = counts.wide;
    const wideSlots = 8;
    const wideFeaturedCandidate = wideTotal > 0 ? (store.mediaArticles(ctx.db, ctx.now, { flag: 'is_main_video', ...scope, shape: 'wide', limit: pageSize + 6 }).find(isPlayableVideo) || null) : null;
    const gridTotal = Math.max(0, wideTotal - (wideFeaturedCandidate ? 1 : 0));
    const totalPages = Math.max(1, Math.ceil(gridTotal / pageSize));
    const onFirst = page <= 1;
    let wideFeatured = null;
    let wideArticles;
    if (onFirst) {
      wideFeatured = wideFeaturedCandidate;
      wideArticles = wideFeaturedCandidate
        ? store.mediaArticles(ctx.db, ctx.now, { flag: 'is_main_video', ...scope, shape: 'wide', limit: wideSlots, excludeId: wideFeaturedCandidate.id })
        : store.mediaArticles(ctx.db, ctx.now, { flag: 'is_main_video', ...scope, shape: 'wide', limit: wideSlots });
    } else {
      // 2쪽 이상(주소로 직접 온 경우) — 롱폼 그리드의 그 쪽을 그대로 보여 준다.
      wideArticles = gridTotal > 0 ? store.mediaArticles(ctx.db, ctx.now, {
        flag: 'is_main_video', ...scope, shape: 'wide', limit: pageSize, offset: (page - 1) * pageSize, excludeId: wideFeaturedCandidate ? wideFeaturedCandidate.id : null,
      }) : [];
    }
    const shortsArticles = (onFirst && counts.shorts > 0) ? store.mediaArticles(ctx.db, ctx.now, { flag: 'is_main_video', ...scope, shape: 'shorts', limit: 5 }) : [];
    const shortsTotalPages = Math.max(1, Math.ceil(counts.shorts / pageSize));
    p = { ...view, wideFeatured, wideArticles, shortsArticles, total: counts.all, page, totalPages, wideTotalPages: totalPages, shortsTotalPages };
  } else if (tab === 'wide') {
    // 롱폼(16:9)만 — 기존과 같은 구성(대표 플레이어 1 + 16:9 카드 그리드 페이지당 12건), 범위만 롱폼으로 좁힌다.
    const total = counts.wide;
    let wideFeatured = null;
    if (total > 0) {
      const probe = store.mediaArticles(ctx.db, ctx.now, { flag: 'is_main_video', ...scope, shape: 'wide', limit: 20 });
      wideFeatured = probe.find(isPlayableVideo) || null;
    }
    const gridTotal = Math.max(0, total - (wideFeatured ? 1 : 0));
    const totalPages = Math.max(1, Math.ceil(gridTotal / pageSize));
    const wideArticles = store.mediaArticles(ctx.db, ctx.now, {
      flag: 'is_main_video', ...scope, shape: 'wide', limit: pageSize, offset: (page - 1) * pageSize, excludeId: wideFeatured ? wideFeatured.id : null,
    });
    p = { ...view, wideFeatured: page === 1 ? wideFeatured : null, wideArticles, shortsArticles: [], total, page, totalPages };
  } else {
    // 쇼츠(9:16)만 — 시어터 없이 9:16 세로 카드 그리드(페이지당 12건)
    const total = counts.shorts;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const shortsArticles = store.mediaArticles(ctx.db, ctx.now, { flag: 'is_main_video', ...scope, shape: 'shorts', limit: pageSize, offset: (page - 1) * pageSize });
    p = { ...view, wideFeatured: null, wideArticles: [], shortsArticles, total, page, totalPages };
  }
  const html = renderVideoListPage(p);
  res.setHeader('X-Media-Cache', ((store.mediaCacheStats(ctx.db) || {}).stores || 0) > mediaStoresBefore ? 'MISS' : 'HIT');
  // v15.25: 깊은 영상판 페이지(page > 10) — 5분 메모리 캐시 · page > 50 은 noindex + Cache-Control(public, max-age=300)
  if (useVideoCache) {
    if (listPageHtmlCache.size >= 200) listPageHtmlCache.clear();
    listPageHtmlCache.set(videoCacheKey, { at: Date.now(), html });
  }
  sendHtml(res, 200, html, listPageHeaders(page, anonymous, false));
}

// 영상(/videos — 온조 영상 템플릿) · 포토(/photos) 전체 목록.
//  · 영상: `video_category_slug` 가 지정돼 있으면 /videos 는 그 카테고리 화면(/category/{slug})으로 301 안내한다.
export function mediaList(ctx, res, type, query) {
  const page = Math.max(1, parseInt(query.get('page') || '1', 10) || 1);
  if (type === 'video') {
    const vcat = videoCategoryOf(ctx.settings, ctx.categories);
    if (vcat) {
      // v15.00: ?type=wide|shorts 탭 필터도 영상 카테고리 주소로 그대로 넘겨준다(전체는 기본값이라 뺀다)
      const sp = new URLSearchParams();
      const t = String(query.get('type') || '').trim().toLowerCase();
      if (t === 'wide' || t === 'shorts') sp.set('type', t);
      if (page > 1) sp.set('page', String(page));
      const qs = sp.toString();
      return redirect(res, `/category/${encodeURIComponent(vcat.slug)}${qs ? `?${qs}` : ''}`, 301);
    }
    return renderVideoTemplate(ctx, res, { vcat: null, page, query });
  }
  // 포토(/photos) — 포토뉴스(article_type='photo')와 노출 위치 [✓] 포토 기사를 최신순으로 모아 보여 준다.
  // v15.25: 깊은 목록 페이지 보호 — page > 10 HTML 5분 메모리 캐시 · page > 50 noindex + Cache-Control(5분)
  return sendListPageHtml(ctx, res, 'photos', page, () => {
    const pageSize = 12;
    const total = store.countMediaArticles(ctx.db, ctx.now, { flag: 'is_main_photo', articleType: type });
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const articles = store.mediaArticles(ctx.db, ctx.now, { flag: 'is_main_photo', articleType: type, limit: pageSize, offset: (page - 1) * pageSize });
    return renderMediaListPage({
      ...docProps(ctx), type, articles, total, page, totalPages,
      rankingList: store.ranking(ctx.db, ctx.now, 7, ctx.settings.ranking_days),
      sideSections: sideSectionsFor(ctx),
    });
  });
}

// v14.81: 검색 결과 HTML 메모리 캐시(5분) — 같은 검색어 반복 요청(크롤러·새로고침)이 FTS(수 초)를 다시 돌리지 않게.
const searchHtmlCache = new Map();
const SEARCH_HTML_TTL_MS = 5 * 60_000;
export function clearSearchHtmlCache() { searchHtmlCache.clear(); }

export function search(ctx, res, query) {
  const q = String(query.get('q') || '').trim().slice(0, 80);
  const page = Math.max(1, parseInt(query.get('page') || '1', 10) || 1);
  // v15.25: 깊은 검색 페이지(page > 20) — 검색은 20쪽까지만 정상 제공하고, 그 이상은 DB 조회(FTS) 없이
  //   깔끔한 안내(200) + 짧은 캐시로 즉시 응답한다(400·리다이렉트 아님 · 1~20쪽 실제 사용자 검색은 기존과 100% 동일).
  if (page > SEARCH_PAGE_MAX) {
    const anonymous = isAnonymousVisitor(ctx);
    const html = renderSearchPage({
      ...docProps(ctx), activeSlug: '', q, articles: [], total: 0, page: SEARCH_PAGE_MAX, totalPages: SEARCH_PAGE_MAX,
      rankingList: [], sideSections: [], pageLimitNotice: true, pageLimit: SEARCH_PAGE_MAX,
    });
    return sendHtml(res, 200, html, anonymous ? { 'Cache-Control': 'public, max-age=300', 'Vary': 'User-Agent' } : {});
  }
  const pageSize = 12;
  const cacheKey = q ? `${(ctx.tenant && ctx.tenant.slug) || ''}|${q}|${page}` : '';
  if (cacheKey) {
    const hit = searchHtmlCache.get(cacheKey);
    if (hit && Date.now() - hit.at < SEARCH_HTML_TTL_MS) { sendHtml(res, 200, hit.html); return; }
  }
  let articles = []; let total = 0; let totalPages = 1;
  if (q) {
    total = store.countSearch(ctx.db, q, ctx.now);
    totalPages = Math.max(1, Math.ceil(total / pageSize));
    articles = store.listSearchVisible(ctx.db, q, ctx.now, { limit: pageSize, offset: (page - 1) * pageSize });
  }
  const html = renderSearchPage({
    ...docProps(ctx), activeSlug: '', q, articles, total, page, totalPages,
    rankingList: store.ranking(ctx.db, ctx.now, 7, ctx.settings.ranking_days),
    sideSections: sideSectionsFor(ctx),
  });
  if (cacheKey) {
    if (searchHtmlCache.size > 100) searchHtmlCache.clear();
    searchHtmlCache.set(cacheKey, { at: Date.now(), html });
  }
  sendHtml(res, 200, html);
}

export async function article(ctx, res, id) {
  const a = store.getVisibleArticle(ctx.db, Number(id), ctx.now);
  if (!a) {
    const exists = store.getArticle(ctx.db, Number(id));
    return notFound(ctx, res, exists ? '아직 공개되지 않았거나 공개 예약 시각 전인 기사입니다.' : '요청하신 기사를 찾을 수 없습니다.');
  }
  // v14.56: 엠바고 해제 등으로 공개된 기사에 비공개 사진이 남아 있으면 이 시점에 공개 경로로 승격한다.
  if (isPrivateMediaUrl(a.image)) {
    try {
      const promoted = await promoteArticleImage(ctx.tenant, ctx.db, a, { baseUrl: siteUrlOf(ctx.settings) });
      if (promoted) { a.image = promoted; clearHomeCache(ctx.tenant && ctx.tenant.slug); }
    } catch { /* 승격 실패 시에도 비공개 라우트가 공개된 기사의 사진을 익명에게 제공한다 */ }
  }
  try { ctx.db.prepare('UPDATE articles SET views = views + 1 WHERE id = ?').run(a.id); } catch { /* ignore */ }
  a.views = Number(a.views || 0) + 1;
  const related = store.relatedArticles(ctx.db, a, ctx.now, 20); // v14.52: 관리자가 직접 붙인 관련기사(related_ids)만 그 순서대로
  // v5: ‘네티즌 의견’ (article_comments_enabled !== '0') — 댓글 목록·스팸방지 캡차·관리자 로그인 시 삭제 버튼
  const commentsEnabled = String(ctx.settings.article_comments_enabled ?? '1') !== '0';
  const comments = commentsEnabled ? store.listArticleComments(ctx.db, a.id, { limit: 100 }) : [];
  const captchaIssue = commentsEnabled ? issueCaptcha(ctx.settings.api_key || 'onjo-captcha') : null;
  const sessionUser = getSessionUser(ctx.db, ctx.req);
  const html = renderArticlePage({
    ...docProps(ctx), activeSlug: a.category_slug || '', article: a, related,
    rankingList: store.ranking(ctx.db, ctx.now, 7, ctx.settings.ranking_days),
    sideSections: sideSectionsFor(ctx),
    comments: commentsEnabled ? comments : null,
    captcha: captchaIssue ? { token: captchaIssue.token, svgUrl: captchaIssue.svgUrl } : null,
    // v14.55: 관리자·본사만 모든 댓글 삭제, 일반독자·기자는 본인 댓글만 삭제(댓글 아이템별 판정)
    viewerIsAdmin: !!sessionUser && isAdminRole(sessionUser), viewerCsrf: sessionUser ? sessionUser.token : '',
    viewerUser: sessionUser || null,
  });
  sendHtml(res, 200, html);
}

export function bannerNotice(ctx, res, id) {
  const b = store.bannerById(ctx.db, Number(id));
  if (!b) return notFound(ctx, res, '요청하신 공고·안내 원문을 찾을 수 없습니다.');
  const html = renderBannerNoticePage({ ...docProps(ctx), activeSlug: '', banner: b });
  sendHtml(res, 200, html);
}

/** 스팸방지 그림 문자 SVG — GET /captcha/:token.svg */
export function captchaImage(ctx, res, token) {
  const svg = svgFromToken(ctx.settings.api_key || 'onjo-captcha', token);
  if (!svg) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  return send(res, 200, svg, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
}

export async function reportGet(ctx, res, query) {
  const done = query.get('done') ? String(query.get('done')).replace(/[^0-9]/g, '') : null;
  const html = renderReportPage({ ...docProps(ctx), activeSlug: '', done: done || null });
  sendHtml(res, 200, html);
}

export async function reportPost(ctx, res) {
  // v15.14: IP당 제보 제출 레이트리밋(10회/10분) — 과도한 연속 제출만 막는다(정상 사용자 영향 없음).
  const rl = reportLimiter.take(`${(ctx.tenant && ctx.tenant.slug) || ''}|${clientIp(ctx.req)}`);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    const html = renderReportPage({ ...docProps(ctx), activeSlug: '', error: '제보 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
    return sendHtml(res, 429, html);
  }
  let body = { fields: {} };
  try { body = await parseRequest(ctx.req, 200 * 1024); } catch { body = { fields: {} }; }
  const f = body.fields || {};
  const values = {
    name: String(f.name || '').trim().slice(0, 40),
    contact: String(f.contact || '').trim().slice(0, 60),
    email: String(f.email || '').trim().slice(0, 80),
    title: String(f.title || '').trim().slice(0, 100),
    body: String(f.body || '').trim().slice(0, 5000),
  };
  const fail = (error) => {
    const html = renderReportPage({ ...docProps(ctx), activeSlug: '', error, values });
    sendHtml(res, 400, html);
  };
  if (String(f.website || '').trim() !== '') return redirect(res, '/report?done=0'); // honeypot
  if (!values.contact) return fail('연락처를 입력해 주세요.');
  if (!values.body || values.body.length < 5) return fail('제보 내용을 5자 이상 입력해 주세요.');
  if (String(f.consent || '') !== '1') return fail('개인정보 수집·이용 동의에 체크해 주세요.');
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return fail('이메일 형식이 올바르지 않습니다.');
  const info = ctx.db.prepare(`INSERT INTO reports (name, contact, email, title, body, status, created_at, ip) VALUES (?, ?, ?, ?, ?, 'new', ?, ?)`)
    .run(values.name, values.contact, values.email, values.title, values.body, nowIso(), clientIp(ctx.req).slice(0, 60));
  return redirect(res, `/report?done=${info.lastInsertRowid}`);
}

export function policy(ctx, res, kind) {
  const html = renderPolicyPage({ ...docProps(ctx), activeSlug: '', kind });
  sendHtml(res, 200, html);
}

export function robots(ctx, res) {
  sendText(res, 200, robotsTxt(ctx.settings), 'text/plain; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
}

export function sitemap(ctx, res) {
  sendText(res, 200, sitemapXml(ctx.tenant, ctx.settings, ctx.now), 'application/xml; charset=utf-8', { 'Cache-Control': 'public, max-age=600' });
}

/** v13: 분할 사이트맵 — 정적 페이지(/sitemap-pages.xml) · 기사 페이지(/sitemap-1.xml …) */
export function sitemapPages(ctx, res) {
  sendText(res, 200, sitemapPagesXml(ctx.tenant, ctx.settings, ctx.now), 'application/xml; charset=utf-8', { 'Cache-Control': 'public, max-age=600' });
}

export function sitemapChunk(ctx, res, page) {
  const xml = sitemapChunkXml(ctx.tenant, ctx.settings, ctx.now, page);
  if (xml == null) return sendText(res, 404, 'Not found');
  sendText(res, 200, xml, 'application/xml; charset=utf-8', { 'Cache-Control': 'public, max-age=600' });
}

/** v13: Google AdSense ads.txt — 사이트 설정 adsense_txt 가 있을 때만 출력(없으면 404). */
export function adsTxt(ctx, res) {
  const txt = String(ctx.settings.adsense_txt || '').trim();
  if (!txt) return sendText(res, 404, 'Not found');
  const body = txt.endsWith('\n') ? txt : `${txt}\n`;
  sendText(res, 200, body, 'text/plain; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
}

export function rss(ctx, res) {
  sendText(res, 200, rssXml(ctx.tenant, ctx.settings, ctx.now), 'application/rss+xml; charset=utf-8', { 'Cache-Control': 'public, max-age=600' });
}

// v15.36: LLM·AI 검색 안내문 /llms.txt — 사이트 설정·DB 에서 항상 새로 만든다(1시간 공개 캐시).
export function llms(ctx, res) {
  sendText(res, 200, llmsTxt(ctx.tenant, ctx.settings, ctx.now), 'text/plain; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
}

export function favicon(ctx, res) {
  // v14.21: 커스텀 파비콘(설정 favicon_url) — /assets/*.svg|png|ico 파일이면 그 파일을 그대로 보낸다(없으면 생성형 SVG).
  const fav = String((ctx.settings && ctx.settings.favicon_url) || '').trim();
  const m = /^\/assets\/([A-Za-z0-9_\-./]+\.(?:svg|png|ico|webp))$/i.exec(fav);
  if (m) {
    try {
      const base = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
      const fp = path.resolve(base, m[1]);
      if (fp.startsWith(path.resolve(base) + path.sep) && fs.existsSync(fp)) {
        const ext = path.extname(fp).slice(1).toLowerCase();
        const mime = ext === 'svg' ? 'image/svg+xml; charset=utf-8' : (ext === 'png' ? 'image/png' : (ext === 'webp' ? 'image/webp' : 'image/x-icon'));
        return send(res, 200, fs.readFileSync(fp), { 'Content-Type': mime, 'Cache-Control': 'public, max-age=3600' });
      }
    } catch { /* ignore → fallback */ }
  }
  send(res, 200, faviconSvg(ctx.settings), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
}


/* ---------------------------------- v14.55 회원가입 (일반독자) · 본인 댓글 삭제 ---------------------------------- */

/** GET /signup — 공개 회원가입 페이지(일반독자 기본 역할 reader) */
export function signupGet(ctx, res) {
  const current = getSessionUser(ctx.db, ctx.req);
  if (current) return redirect(res, '/');
  sendHtml(res, 200, signupPage({ settings: ctx.settings }));
}

/** POST /signup — 기본 역할 reader·permissions '{}' 로 생성 후 로그인 세션을 만든다 */
export async function signupPost(ctx, res) {
  if (!isSameOrigin(ctx.req)) return sendHtml(res, 403, 'Forbidden');
  // v15.14: IP당 가입 요청 레이트리밋(5회/10분) — 과도한 연속 제출만 막는다.
  const rl = signupLimiter.take(`${(ctx.tenant && ctx.tenant.slug) || ''}|${clientIp(ctx.req)}`);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    return sendHtml(res, 429, signupPage({ settings: ctx.settings, error: '가입 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' }));
  }
  let body = { fields: {} };
  try { body = await parseRequest(ctx.req, 64 * 1024); } catch { body = { fields: {} }; }
  const f = body.fields || {};
  const values = {
    username: String(f.username || '').trim().toLowerCase(),
    displayName: String(f.display_name || '').trim(),
    email: String(f.email || '').trim(),
  };
  const fail = (error) => sendHtml(res, 400, signupPage({ settings: ctx.settings, error, values }));
  if (String(f.website || '').trim() !== '') return redirect(res, '/'); // honeypot
  if (!/^[a-z0-9_]{4,20}$/.test(values.username)) return fail('아이디는 영문 소문자·숫자·밑줄(_) 4~20자로 입력해 주세요.');
  if (values.displayName.length < 2 || values.displayName.length > 20) return fail('이름(댓글에 표시)은 2~20자로 입력해 주세요.');
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return fail('이메일 형식이 올바르지 않습니다.');
  const password = String(f.password || '');
  if (password.length < 6) return fail('비밀번호는 6자 이상이어야 합니다.');
  if (password !== String(f.password_confirm ?? '')) return fail('비밀번호 확인이 일치하지 않습니다.');
  if (ctx.db.prepare('SELECT id FROM users WHERE username = ?').get(values.username)) return fail('이미 사용 중인 아이디입니다.');
  const now = nowIso();
  const info = ctx.db.prepare("INSERT INTO users (username, password_hash, display_name, email, role, permissions, created_at) VALUES (?, ?, ?, ?, 'reader', '{}', ?)")
    .run(values.username, hashPassword(password), values.displayName, values.email || null, now);
  const token = createSession(ctx.db, Number(info.lastInsertRowid));
  setSessionCookie(ctx.req, res, token);
  return redirect(res, '/');
}

/** POST /comments/:id/delete — 로그인한 회원의 본인 댓글 삭제(관리자·본사는 모든 댓글) */
export async function commentDelete(ctx, res, id) {
  const user = ctx.user || getSessionUser(ctx.db, ctx.req);
  if (!user) return redirect(res, '/admin/login');
  let body = { fields: {} };
  try { body = await parseRequest(ctx.req, 32 * 1024); } catch { body = { fields: {} }; }
  const f = body.fields || {};
  if (!isSameOrigin(ctx.req) || !checkCsrf(user, f)) return sendHtml(res, 403, 'Forbidden');
  const comment = ctx.db.prepare('SELECT * FROM article_comments WHERE id = ?').get(Number(id) || 0);
  if (!comment) return redirect(res, '/');
  const backTo = `/article/${Number(comment.article_id)}#comments`;
  if (!canDeleteComment(user, comment)) return sendHtml(res, 403, 'Forbidden');
  ctx.db.prepare('DELETE FROM article_comments WHERE id = ?').run(comment.id);
  return redirect(res, backTo);
}

import { send } from '../http.mjs';
