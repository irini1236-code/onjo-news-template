#!/usr/bin/env node
// News template server: multi-tenant white-label internet newspaper host.
//   Host header → tenant (data/tenants.json) → per-tenant SQLite DB + uploads dir.
// Usage: PORT=3000 node server.mjs   (TENANT=slug optional; DATA_DIR optional)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTenant,getTenant, closeAllTenants, ROOT_DIR, DATA_DIR, loadRegistry } from './src/tenant.mjs';
import { getAllSettings, listCategories } from './src/db.mjs';
import * as store from './src/store.mjs';
import * as reader from './src/routes/reader.mjs';
import * as admin from './src/routes/admin.mjs';
import * as api from './src/routes/api.mjs';
import { getSessionUser, normalizeRole, canAccessAdmin, canManageBanners, canManageUsers, canManageSettings } from './src/auth.mjs';
import { send, sendHtml, sendText, sendJson, redirect } from './src/http.mjs';
import { renderErrorPage } from './src/views/pages.mjs';
import { setThumbBrand, normalizeAdsenseClientId } from './src/views/layout.mjs';
import { nowIso, isMobileUa } from './src/util.mjs';
import { handleLegacyRedirect } from './src/legacy.mjs';
import * as pwa from './src/pwa.mjs';
// v14.85: 포털 제휴 — ZUM 검색제휴 피드(/bbs/zum.php) · 뉴스랭키 전송
import * as syndication from './src/syndication.mjs';
// v14.86: IndexNow 실시간 검색엔진 색인 알림 — 키 검증 파일(/{key}.txt) · 공개/수정/삭제 통보 · 엠바고 해제 스윕
import * as indexnow from './src/indexnow.mjs';
import { homeCacheKey, homeCacheGet, homeCachePeek, clearHomeCache } from './src/home-cache.mjs';
import { checkHostAllowed } from './src/host-guard.mjs';
import { sweepDueEmbargoImages } from './src/uploads.mjs';
// v15.14: 보안 응답 헤더(HSTS·X-Frame-Options·nosniff·Referrer-Policy·CSP) · 영상·포토 서랍 준비 대기
import { applySecurityHeaders } from './src/security.mjs';
import { whenMediaDrawerReady } from './src/media-drawer.mjs';
// v15.18: 온조 마스터 스위치(구독 모듈 권한) — onjo.kr /api/tenants/:slug/entitlements 실시간 연동(30초 캐시)
import { getEntitlements, attachEntitlements } from './src/entitlements.mjs';
import { suspendedPage } from './src/views/admin.mjs';
// v15.27: 매일 새벽 04:00 KST R2 비공개 자동 백업(BACKUP_R2_* 설정 시에만 동작 · 워커 자식 프로세스)
import { startBackupScheduler, defaultTenantDbFiles } from './src/backup.mjs';
// v15.35: 중앙 허브 자동 수신 워커(기본 OFF) — 설정이 ON 인 테넌트만 주기 조회 · 매칭 규칙 → 등록대기(draft)
import { startHubFeedWorker } from './src/hub-feed.mjs';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(ROOT_DIR, 'src', 'public');

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
};

function serveFile(req, res, baseDir, relPath, cacheControl) {
  const root = path.resolve(baseDir);
  const abs = path.resolve(root, relPath);
  if (!abs.startsWith(root + path.sep)) return false;
  let st;
  try { st = fs.statSync(abs); } catch { return false; }
  if (!st.isFile()) return false;
  const ext = path.extname(abs).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  // v15.19: 가벼운 약한 ETag(W/"<size>-<mtimeMs>") — If-None-Match 가 같으면 304 로 본문 재전송을 막는다.
  const etag = `W/"${st.size}-${Math.trunc(st.mtimeMs)}"`;
  const inm = req.headers['if-none-match'];
  if (inm && String(inm).split(',').some((t) => t.trim() === etag || t.trim() === '*')) {
    res.writeHead(304, { 'Cache-Control': cacheControl, 'ETag': etag, 'X-Content-Type-Options': 'nosniff' });
    res.end();
    return true;
  }
  const range = req.headers.range;
  if (range && /^bytes=/.test(range)) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.split(',')[0].trim());
    if (m) {
      let start = m[1] === '' ? null : parseInt(m[1], 10);
      let end = m[2] === '' ? null : parseInt(m[2], 10);
      if (start == null && end != null) { start = Math.max(0, st.size - end); end = st.size - 1; }
      else { if (start == null) start = 0; if (end == null) end = st.size - 1; }
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= st.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        res.end();
        return true;
      }
      end = Math.min(end, st.size - 1);
      res.writeHead(206, {
        'Content-Type': type, 'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes',
        'Cache-Control': cacheControl, 'ETag': etag, 'X-Content-Type-Options': 'nosniff',
      });
      fs.createReadStream(abs, { start, end }).pipe(res);
      return true;
    }
  }
  res.writeHead(200, {
    'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl, 'ETag': etag, 'X-Content-Type-Options': 'nosniff',
  });
  if ((req.method || 'GET').toUpperCase() === 'HEAD') { res.end(); return true; }
  fs.createReadStream(abs).pipe(res);
  return true;
}

// v14.56: 엠바고 해제로 공개된 기사의 비공개 사진 승격 — 테넌트당 30초에 한 번만 백그라운드로 돈다.
const lastMediaSweep = new Map();
function maybeSweepEmbargoMedia(tenant) {
  try {
    const t = Date.now();
    if (t - (lastMediaSweep.get(tenant.slug) || 0) < 30000) return;
    lastMediaSweep.set(tenant.slug, t);
    sweepDueEmbargoImages(tenant, tenant.db).then((n) => { if (n) clearHomeCache(tenant.slug); }).catch(() => { /* ignore */ });
    // v14.85: 해제 시각이 지난 엠바고 기사 중 뉴스랭키로 아직 안 보낸 기사(new)를 보낸다. NEWSRANKEY_KEY 없으면 무동작.
    syndication.rankeySweepDue(tenant).catch(() => { /* ignore */ });
    // v14.86: 해제 시각이 지난 엠바고 기사 중 IndexNow 로 아직 알리지 않은 기사 — 이 프로세스 부팅 뒤 해제분만(백필 없음)
    indexnow.indexNowSweepDue(tenant).catch(() => { /* ignore */ });
  } catch { /* ignore */ }
}

export function createNewsServer() {
  const server = http.createServer(async (req, res) => {
    // v14.81: 1초 이상 걸린 요청은 [slow] 로그로 남긴다(Railway 로그에서 이벤트 루프 정체 원인 추적용).
    const startedAt = Date.now();
    if (typeof res.on === 'function') {
      res.on('finish', () => {
        const ms = Date.now() - startedAt;
        if (ms >= 1000) console.warn(`[slow] ${req.method} ${req.url} ${ms}ms`);
      });
    }
    try {
      await handle(req, res);
    } catch (err) {
      console.error('[error]', req.method, req.url, err && err.stack ? err.stack : err);
      if (!res.headersSent) {
        const isApi = String(req.url || '').startsWith('/api/');
        if (isApi) sendJson(res, 500, { ok: false, error: 'server_error', message: '서버 오류가 발생했습니다.' });
        else sendHtml(res, 500, renderErrorPage('서버 오류', '잠시 후 다시 시도해 주세요. 문제가 계속되면 관리자에게 문의해 주세요.'));
      } else {
        try { res.end(); } catch { /* ignore */ }
      }
    }
  });
  return server;
}

async function handle(req, res) {
  // v15.14: 모든 응답(정적 자산·리다이렉트·오류 포함)에 보안 헤더를 먼저 심는다.
  applySecurityHeaders(req, res);
  const method = (req.method || 'GET').toUpperCase();
  const hostHeader = req.headers.host || '';
  let url;
  try { url = new URL(req.url || '/', `http://${hostHeader || 'localhost'}`); } catch { return sendText(res, 400, 'Bad Request'); }
  let pathname = url.pathname || '/';
  if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.replace(/\/+$/, '');
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { decoded = pathname; }
  const query = url.searchParams;

  const tenant = resolveTenant(req);
  if (!tenant) {
    return sendHtml(res, 503, renderErrorPage('사이트 준비 중', '아직 개설된 사이트가 없습니다. <code>node provision.mjs --name "제호" --domain "example.kr"</code> 로 첫 인스턴스를 개설하세요.'));
  }

  // v14.56: 미등록 도메인(Host) 접속 차단 — 등록 도메인·ALLOWED_HOSTS·Railway·내부 헬스체크 외에는 403.
  {
    const reg = loadRegistry();
    let hostCheck = checkHostAllowed({ hostHeader, path: decoded, tenant, registry: reg });
    if (!hostCheck.allowed) {
      // registry · 환경변수에 없는 도메인도 DB 설정(domain · site_url)에 등록돼 있으면 허용한다(드문 경로).
      try {
        const st = getAllSettings(tenant.db);
        hostCheck = checkHostAllowed({ hostHeader, path: decoded, tenant, registry: reg, extraHosts: [st.domain, st.site_url] });
      } catch { /* ignore */ }
    }
    if (!hostCheck.allowed) {
      if (decoded.startsWith('/api/')) return sendJson(res, 403, { ok: false, error: 'host_not_allowed', message: '등록되지 않은 도메인으로 접속할 수 없습니다.' });
      return sendHtml(res, 403, renderErrorPage('접속이 차단되었습니다', '등록되지 않은 도메인으로는 이 사이트에 접속할 수 없습니다.'));
    }
  }

  // v14.56: 엠바고 해제로 공개된 기사의 비공개 사진을 공개 경로로 승격 — 테넌트당 30초에 한 번만(백그라운드).
  maybeSweepEmbargoMedia(tenant);

  // Static assets & uploads (fast path, no DB)
  if (method === 'GET' || method === 'HEAD') {
    if (decoded.startsWith('/assets/')) {
      // v15.19: /assets/* 는 ?v= 버전 쿼리로 관리하므로 1년 immutable 캐시(HTML 은 기존 no-cache 유지).
      const ok = serveFile(req, res, PUBLIC_DIR, decoded.slice('/assets/'.length), 'public, max-age=31536000, immutable');
      if (ok) return;
      return sendText(res, 404, 'Not found');
    }
    if (decoded.startsWith('/uploads/')) {
      const ok = serveFile(req, res, tenant.uploadsDir, decoded.slice('/uploads/'.length), 'public, max-age=86400');
      if (ok) return;
      return sendText(res, 404, 'Not found');
    }
  }

  // v14.51: 공개 홈 메모리 캐시 — 적중하면 DB 조회·렌더를 건너뛰고 즉시 응답한다.
  //        관리자 세션·미리보기·임의 쿼리스트링·GET/HEAD 외 메서드는 homeCacheKey 가 null 을 돌려줘 바이패스된다.
  // v15.22: TTL 이 지난 엔트리는 STALE 로 즉시 응답하고 single-flight 백그라운드 재빌드(1회)로 교체한다.
  let homeKey = null;
  if ((method === 'GET' || method === 'HEAD') && decoded === '/') {
    homeKey = homeCacheKey({ req, tenant, method, path: decoded, url });
    if (homeKey) {
      const peek = homeCachePeek(homeKey);
      if (peek && peek.state === 'fresh') return sendHtml(res, 200, peek.html, { 'X-Home-Cache': 'HIT' });
      if (peek && peek.state === 'stale') {
        sendHtml(res, 200, peek.html, { 'X-Home-Cache': 'STALE' });
        try { reader.scheduleHomeRebuild(tenant, homeKey); } catch { /* ignore */ }
        return;
      }
    }
  }

  const db = tenant.db;
  const now = nowIso();
  const settings = getAllSettings(db);
  // v10: 사진 없는 기사 썸네일 폴백에 쓸 '현재 언론사 로고'를 요청 시작 시 지정
  setThumbBrand(settings);
  const categories = listCategories(db);
  // v14.44: 수동 AdSense 배너 렌더용 — 게시자 ID(설정)와 요청 기기(휴대폰 UA)를 banners 에 붙여 넘긴다.
  const banners = store.activeBanners(db, now);
  banners.__client = normalizeAdsenseClientId(settings.adsense_client_id);
  banners.__mobile = isMobileUa(req.headers && req.headers['user-agent']);
  const ctx = {
    req, res, url, query, method, path: decoded,
    tenant, db, settings, categories, now,
    banners,
    lastEd: store.lastEdited(db, now),
    ticker: store.breakingItems(db, now, 8),
    user: null,
    homeCacheKey: homeKey,
  };

  /* ----------------------- v13: GoodNews365 옛 주소 301 리다이렉트 ----------------------- */
  if (method === 'GET' || method === 'HEAD') {
    if (handleLegacyRedirect(ctx)) return;
  }

  /* ----------------- v14.85: ZUM 검색제휴 XML 피드 — 옛 넷프로 /bbs/zum.php 호환 ----------------- */
  if (decoded === '/bbs/zum.php' && (method === 'GET' || method === 'HEAD')) {
    return syndication.zumFeed(ctx, res, query);
  }

  /* ----------------- v14.86: IndexNow 키 검증 파일 — GET/HEAD /{INDEXNOW_KEY}.txt (32~128자 영숫자·하이픈만) ----------------- */
  if ((method === 'GET' || method === 'HEAD') && indexnow.isIndexNowKeyPath(decoded)) {
    return indexnow.indexNowKeyFile(ctx, res, decoded);
  }

  /* ---------------------------------- API ---------------------------------- */
  if (decoded === '/api/health' && (method === 'GET' || method === 'HEAD')) return api.health(ctx, res);
  // v14.99: 🔴 LIVE 생중계 상태 API(공개) — 홈 생중계 창 자동 숨김·관리자 카드가 가법게 확인한다.
  if (decoded === '/api/live/status' && (method === 'GET' || method === 'HEAD')) return api.liveStatus(ctx, res);
  if (decoded === '/api/onjo/articles') {
    if (method === 'POST') return api.createArticle(ctx, res);
    if (method === 'GET') return api.listArticles(ctx, res);
    return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
  }
  let m = /^\/api\/onjo\/articles\/(\d+)$/.exec(decoded);
  if (m) {
    if (method === 'GET') return api.getArticleApi(ctx, res, Number(m[1]));
    if (method === 'PATCH' || method === 'PUT') return api.patchArticle(ctx, res, Number(m[1]));
    if (method === 'DELETE') return api.deleteOnjoArticle(ctx, res, Number(m[1]));
    return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
  }
  if (decoded === '/api/onjo/banners') {
    if (method === 'POST') return api.createBanner(ctx, res);
    if (method === 'GET') return api.listBanners(ctx, res);
    return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
  }
  // v15.38: 애드센스 표준 배치 규격 — 고객사 pub-id·슬롯 ID만으로 표준 6종 자동 배치
  if (decoded === '/api/onjo/adsense-standard') {
    if (method === 'POST') return api.applyAdsenseStandard(ctx, res);
    if (method === 'GET') return api.getAdsenseStandard(ctx, res);
    return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
  }
  // v14.56: 온조 본사 동기화 — 현직 기자·관리자 계정 목록(X-API-Key 필수)
  if (decoded === '/api/onjo/reporters') {
    if (method === 'GET' || method === 'HEAD') return api.listReporters(ctx, res);
    return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
  }
  // v14.56: 비공개(등록대기·엠바고) 사진 — X-API-Key 또는 직원 세션, 그리고 이미 공개된 기사의 사진
  {
    const pmApi = /^\/api\/onjo\/private-media\/([A-Za-z0-9.-]+)$/.exec(decoded);
    if (pmApi) {
      if (method === 'GET' || method === 'HEAD') return api.privateMedia(ctx, res, pmApi[1]);
      return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    }
  }
  // v5: 네티즌 의견(댓글) — 스팸방지 캡차 발급 + 댓글 등록 API
  if (decoded === '/api/captcha' && (method === 'GET' || method === 'HEAD')) return api.getCaptcha(ctx, res);
  let cmApi = /^\/api\/articles\/(\d+)\/comments$/.exec(decoded);
  if (cmApi) {
    if (method === 'POST') return api.createComment(ctx, res, Number(cmApi[1]));
    return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
  }
  // v14.55: 본인 댓글 삭제 API (로그인 세션 + CSRF)
  let cmDelApi = /^\/api\/comments\/(\d+)$/.exec(decoded);
  if (cmDelApi) {
    if (method === 'DELETE') return api.deleteOwnComment(ctx, res, Number(cmDelApi[1]));
    return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
  }
  // v14.33: 관리자 AI 기사 자동 작성 — 로그인 세션 + CSRF 는 핸들러(api.adminAiDraft)에서 확인한다.
  if(decoded === '/api/admin/ai-usage'){
    if(method==='GET')return api.adminAiUsage(ctx,res);
    return sendJson(res,405,{ok:false,error:'method_not_allowed'});
  }
  if (decoded === '/api/admin/ai-draft') {
    if (method === 'POST') return api.adminAiDraft(ctx, res);
    return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
  }
  // v14.43: 📷 온조 사진방(미디어 보관함) API — X-API-Key 또는 관리자 세션
  if (decoded === '/api/media-library') {
    if (method === 'GET' || method === 'HEAD') return api.listMediaLibrary(ctx, res);
    if (method === 'POST') return api.createMediaLibraryItem(ctx, res);
    return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
  }
  if (decoded === '/api/onjo' || decoded.startsWith('/api/')) return api.apiNotFound(ctx, res);

  /* ---------------------------------- Admin auth ---------------------------------- */
  if (decoded === '/admin/login') {
    if (method === 'GET') return admin.loginGet(ctx);
    if (method === 'POST') return admin.loginPost(ctx);
    return sendText(res, 405, 'Method Not Allowed');
  }
  if (decoded === '/admin/logout' && method === 'POST') {
    ctx.user = getSessionUser(db, req);
    return admin.logoutPost(ctx);
  }
  // v14.55: 일반독자 화면 로그아웃(관리자 경로를 거치지 않는 공개 로그아웃)
  if (decoded === '/logout' && method === 'POST') {
    ctx.user = getSessionUser(db, req);
    return admin.logoutPost(ctx);
  }
  /* ----------------------- v14.55 공개 회원가입(일반독자) ----------------------- */
  if (decoded === '/signup') {
    if (method === 'GET' || method === 'HEAD') return reader.signupGet(ctx, res);
    if (method === 'POST') return reader.signupPost(ctx, res);
    return sendText(res, 405, 'Method Not Allowed');
  }

  if (decoded === '/admin' || decoded.startsWith('/admin/')) {
    const user = getSessionUser(db, req);
    if (!user) {
      // v14.95: 자사 최근 연관 기사 찾기 API 는 비로그인 시 HTML 로그인 대신 401 JSON(열린 fetch 가 리다이렉트에 걸리지 않게).
      if (decoded === '/admin/api/related-recent') return sendJson(res, 401, { ok: false, error: 'unauthorized', message: '로그인이 필요합니다.' });
      // v14.98: 본문 사진 업로드 API — 비로그인 401 JSON(로그인 리다이렉트 아님)
      if (decoded === '/admin/api/body-image') return sendJson(res, 401, { ok: false, error: 'unauthorized', message: '로그인이 필요합니다.' });
      // v14.99: 🔴 LIVE 생중계 ON/OFF API — 비로그인 401 JSON
      if (decoded === '/admin/api/live') return sendJson(res, 401, { ok: false, error: 'unauthorized', message: '로그인이 필요합니다.' });
      if (method === 'GET') return redirect(res, '/admin/login');
      return redirect(res, '/admin/login');
    }
    ctx.user = user;
    // v15.18: 온조 마스터 스위치(구독 모듈 권한) — onjo.kr 고객사·권한을 30초 캐시로 읽어
    //   구독 모듈(출입처 수신·배너 제작·영상(컷) 제작) 메뉴·접근을 켜고 끈다. 값은 user 객체에 비열거로 붙인다.
    ctx.entitlements = await getEntitlements(ctx);
    attachEntitlements(user, ctx.entitlements);
    // v14.55: 역할별 관리자 접근 제어 — 일반독자(reader)는 /admin/* 전체 403.
    //   · reporter(기자): 대시보드·본인 기사 작성/편집(등록대기 저장만)·사진 자르기/대리·AI 원문 추출 + manage_banners ON 일 때만 배너 경로.
    //   · admin(고객사 관리자): 표준 관리자 메뉴(기사·배너·카테고리·제보·의견·설정·회원 권한) + layout 잠금 화면. 타입/플랜/API키 재발급은 hq 전용.
    //   · hq(온조 본사): 전체.
    const role = normalizeRole(user.role);
    // v15.18: 이용 일시정지(suspended) 고객사 — admin·reporter 관리 화면을 잠근다(로그아웃은 위에서 허용).
    //   hq(온조 본사)는 일시정지 상태에서도 모든 관리 화면을 정상 이용한다(마스터 권한 보존).
    if (ctx.entitlements.status === 'suspended' && (role === 'admin' || role === 'reporter')) {
      return sendHtml(res, 403, suspendedPage({ settings: ctx.settings, user, csrf: user.token }));
    }
    if (role === 'reader') {
      if (decoded === '/admin/api/body-image') return sendJson(res, 403, { ok: false, error: 'forbidden', message: '권한이 없습니다.' }); // v14.98
      if (decoded === '/admin/api/live') return sendJson(res, 403, { ok: false, error: 'forbidden', message: '권한이 없습니다.' }); // v14.99
      return sendHtml(res, 403, 'Forbidden');
    }
    if (role === 'reporter') {
      const reporterOk = /^\/admin(?:$|\/(?:articles(?:\/(?:new|save|\d+\/(?:edit|preview)))?|image-crop|image-proxy|api\/(?:articles\/related-suggest|related-recent|ai-extract-text|body-image)|private-media\/[A-Za-z0-9.-]+))$/.test(decoded);
      const bannerOk = canManageBanners(user) && /^\/admin\/banners(?:\/(?:new|save|\d+\/(?:edit|delete|toggle)))?$/.test(decoded);
      if (decoded === '/admin/api/live') return sendJson(res, 403, { ok: false, error: 'forbidden', message: '권한이 없습니다.' }); // v14.99: LIVE 생중계는 관리자·본사 전용
      if (!reporterOk && !bannerOk) return sendHtml(res, 403, 'Forbidden');
    } else if (role === 'admin') {
      // v14.21: /admin/layout(온조 본사 전용 홈 모듈 관리)은 고객사도 열어 볼 수는 있으나(마스터 키 잠금 화면), 본사(hq) 계정이나 본사 마스터 키로 풀지 않으면 편집 불가.
      // v14.32: role=admin 고객사 관리자도 표준 관리자 메뉴(기사·배너·카테고리·제보·네티즌 의견·설정·비밀번호)와
      //   본사 전용 잠금 화면(/admin/layout)까지 모두 접근한다. 레이아웃 타입 전환(/admin/type)·플랜(/admin/plan)·
      //   API 키 재발급은 온조 본사(hq) 전용으로 계속 잠근다.
      if (!/^\/admin(?:$|\/(?:articles(?:\/(?:new|save|bulk|\d+\/(?:edit|delete|preview)))?|image-crop|image-proxy|media(?:\/upload|\/\d+\/(?:delete|update))?|banners(?:\/(?:new|save|\d+\/(?:edit|delete|toggle)))?|categories(?:\/(?:save|\d+\/delete))?|reports(?:\/\d+\/(?:status|delete))?|comments(?:\/\d+\/delete)?|desk(?:\/(?:subscriptions\/(?:save|\d+\/(?:toggle|delete))|feed\/(?:toggle|preview|test-one)))?|banner-studio|cut-studio|users(?:\/new|\/\d+\/(?:save|password|delete))?|api(?:\/articles\/search|\/articles\/related-suggest|\/related-recent|\/ai-extract-text|\/body-image|\/live)|settings|password|layout(?:\/(?:unlock|lock))?|private-media\/[A-Za-z0-9.-]+))$/.test(decoded)) return sendHtml(res, 403, 'Forbidden');
    }

    if (method === 'GET') {
      if (decoded === '/admin') return admin.dashboard(ctx);
      // v15.18: 구독 모듈(출입처 수신·배너 제작·영상(컷) 제작) — admin·hq 전용 · 마스터 스위치 ON 일 때만(핸들러에서 403 게이팅)
      if (decoded === '/admin/desk') return admin.moduleGet(ctx, 'desk');
      if (decoded === '/admin/banner-studio') return admin.moduleGet(ctx, 'banner');
      if (decoded === '/admin/cut-studio') return admin.moduleGet(ctx, 'cut');
      if (decoded === '/admin/articles') return admin.articlesGet(ctx);
      if (decoded === '/admin/articles/new') return admin.editorNew(ctx);
      m = /^\/admin\/articles\/(\d+)\/edit$/.exec(decoded);
      if (m) return admin.editorEdit(ctx, Number(m[1]));
      // v14.84: 출력대기·엠바고 기사 미리보기 — 관리자 세션에서 실제 독자 기사 화면 그대로(상단 고정 미리보기 바).
      m = /^\/admin\/articles\/(\d+)\/preview$/.exec(decoded);
      if (m) return admin.articlePreview(ctx, Number(m[1]));
      if (decoded === '/admin/banners') return admin.bannersGet(ctx);
      if (decoded === '/admin/banners/new') return admin.bannerNew(ctx);
      m = /^\/admin\/banners\/(\d+)\/edit$/.exec(decoded);
      if (m) return admin.bannerEdit(ctx, Number(m[1]));
      if (decoded === '/admin/comments') return admin.commentsGet(ctx);
      if (decoded === '/admin/media') return admin.mediaGet(ctx);
      if (decoded === '/admin/image-proxy') return admin.imageProxy(ctx); // v14.47 자르기용 외부·R2 이미지 서버 대리 요청(GET)
      {
        const pmAdm = /^\/admin\/private-media\/([A-Za-z0-9.-]+)$/.exec(decoded); // v14.56 비공개(등록대기·엠바고) 사진(직원 세션)
        if (pmAdm) return api.privateMedia(ctx, res, pmAdm[1]);
      }
      if (decoded === '/admin/api/articles/search') return admin.adminArticleSearch(ctx); // v14.52 관련기사 찾기(관리자 전용 JSON)
      if (decoded === '/admin/api/related-recent') return admin.adminRelatedRecent(ctx); // v14.95 AI 기사 작성용 자사 최근 연관 기사 찾기
      if (decoded === '/admin/categories') return admin.categoriesGet(ctx);
      if (decoded === '/admin/reports') return admin.reportsGet(ctx);
      if (decoded === '/admin/settings') return admin.settingsGet(ctx);
      if (decoded === '/admin/users') return admin.usersGet(ctx); // v14.55 회원 · 권한 관리(admin/hq)
      if (decoded === '/admin/layout') return admin.hqLayoutGet(ctx); // v14.20 본사 전용 홈 모듈 관리
      return sendHtml(res, 404, renderErrorPage('페이지를 찾을 수 없습니다', '요청하신 관리자 페이지가 없습니다.'));
    }
    if (method === 'POST') {
      if (decoded === '/admin/api/articles/related-suggest') return admin.adminArticleSuggest(ctx); // v14.68 관련기사 자동 추천(POST JSON · CSRF)
      if (decoded === '/admin/api/ai-extract-text') return admin.adminAiExtract(ctx); // v14.52 AI 원문 파일·녹음 추출
      if (decoded === '/admin/articles/save') return admin.articleSave(ctx);
      if (decoded === '/admin/articles/bulk') return admin.articlesBulk(ctx);
      if (decoded === '/admin/media/upload') return admin.mediaUpload(ctx);
      if (decoded === '/admin/image-crop') return admin.imageCropUpload(ctx); // v14.47 대표 이미지 자르기 결과 업로드
      if (decoded === '/admin/api/body-image') return admin.bodyImageUpload(ctx); // v14.98 본문 커서 위치 사진 업로드(여러 장·WebP)
      if (decoded === '/admin/api/live') return admin.liveApi(ctx); // v14.99 🔴 LIVE 생중계 원클릭 ON/OFF
      m = /^\/admin\/media\/(\d+)\/(delete|update)$/.exec(decoded);
      if (m) return m[2] === 'delete' ? admin.mediaDelete(ctx, Number(m[1])) : admin.mediaUpdate(ctx, Number(m[1]));
      m = /^\/admin\/articles\/(\d+)\/delete$/.exec(decoded);
      if (m) return admin.articleDelete(ctx, Number(m[1]));
      if (decoded === '/admin/banners/save') return admin.bannerSave(ctx);
      m = /^\/admin\/banners\/(\d+)\/delete$/.exec(decoded);
      if (m) return admin.bannerDelete(ctx, Number(m[1]));
      m = /^\/admin\/banners\/(\d+)\/toggle$/.exec(decoded);
      if (m) return admin.bannerToggle(ctx, Number(m[1]));
      m = /^\/admin\/comments\/(\d+)\/delete$/.exec(decoded);
      if (m) return admin.commentDelete(ctx, Number(m[1]));
      if (decoded === '/admin/categories/save') return admin.categorySave(ctx);
      m = /^\/admin\/categories\/(\d+)\/delete$/.exec(decoded);
      if (m) return admin.categoryDelete(ctx, Number(m[1]));
      m = /^\/admin\/reports\/(\d+)\/status$/.exec(decoded);
      if (m) return admin.reportStatus(ctx, Number(m[1]));
      m = /^\/admin\/reports\/(\d+)\/delete$/.exec(decoded);
      if (m) return admin.reportDelete(ctx, Number(m[1]));
      if (decoded === '/admin/settings') return admin.settingsPost(ctx);
      if (decoded === '/admin/desk/subscriptions/save') return admin.deskSubscriptionSave(ctx); // v15.33 기사 자동 수신 규칙 저장(admin/hq · _csrf)
      if (decoded === '/admin/desk/feed/toggle') return admin.deskFeedToggle(ctx); // v15.35 자동 수신 실연동 토글(기본 OFF)
      if (decoded === '/admin/desk/feed/preview') return admin.deskFeedPreview(ctx); // v15.35 미리보기 시험(1회 조회 · 저장 0건)
      if (decoded === '/admin/desk/feed/test-one') return admin.deskFeedTestOne(ctx); // v15.39 1건 등록대기 시험(선택 source_uid 1건만 · 스위치 OFF 유지)
      m = /^\/admin\/desk\/subscriptions\/(\d+)\/(toggle|delete)$/.exec(decoded);
      if (m) return m[2] === 'toggle' ? admin.deskSubscriptionToggle(ctx, Number(m[1])) : admin.deskSubscriptionDelete(ctx, Number(m[1])); // v15.33 활성 토글·삭제
      if (decoded === '/admin/users/new') return admin.userCreate(ctx); // v15.32 새 계정 등록(admin/hq)
      m = /^\/admin\/users\/(\d+)\/password$/.exec(decoded);
      if (m) return admin.userPasswordReset(ctx, Number(m[1])); // v15.32 비밀번호 재설정(admin/hq · 기존 세션 정리)
      m = /^\/admin\/users\/(\d+)\/delete$/.exec(decoded);
      if (m) return admin.userDelete(ctx, Number(m[1])); // v15.32 계정 삭제(자기 자신·마지막 admin·hq 차단)
      m = /^\/admin\/users\/(\d+)\/save$/.exec(decoded);
      if (m) return admin.userSave(ctx, Number(m[1])); // v14.55 회원 역할·권한 저장(admin/hq)
      if (decoded === '/admin/layout') return admin.hqLayoutPost(ctx);
      if (decoded === '/admin/layout/unlock') return admin.hqLayoutUnlock(ctx);
      if (decoded === '/admin/layout/lock') return admin.hqLayoutLock(ctx);
      if (decoded === '/admin/type') return admin.typePost(ctx);
      if (decoded === '/admin/plan') return admin.planPost(ctx);
      if (decoded === '/admin/api-key/regenerate') return admin.apiKeyRegenerate(ctx);
      if (decoded === '/admin/password') return admin.passwordPost(ctx);
      return sendText(res, 404, 'Not found');
    }
    return sendText(res, 405, 'Method Not Allowed');
  }

  /* ---------------------------------- Reader ---------------------------------- */
  if (method === 'GET' || method === 'HEAD') {
    if (decoded === '/') return reader.home(ctx, res);
    if (decoded === '/articles') return reader.allArticles(ctx, res, query);
    if (decoded === '/search') return reader.search(ctx, res, query);
    if (decoded === '/videos') return reader.mediaList(ctx, res, 'video', query);
    if (decoded === '/photos') return reader.mediaList(ctx, res, 'photo', query);
    if (decoded === '/report') return reader.reportGet(ctx, res, query);
    if (decoded === '/privacy' || decoded === '/terms' || decoded === '/youth' || decoded === '/about' || decoded === '/location' || decoded === '/ombudsman' || decoded === '/ethics' || decoded === '/copyright' || decoded === '/email-policy') return reader.policy(ctx, res, decoded.slice(1));
    if (decoded === '/robots.txt') return reader.robots(ctx, res);
    if (decoded === '/llms.txt') return reader.llms(ctx, res); // v15.36: LLM·AI 검색 안내문(사이트별 동적 생성)
    if (decoded === '/sitemap.xml') return reader.sitemap(ctx, res);
    if (decoded === '/sitemap-pages.xml') return reader.sitemapPages(ctx, res);
    let sm = /^\/sitemap-(\d+)\.xml$/.exec(decoded);
    if (sm) return reader.sitemapChunk(ctx, res, Number(sm[1]));
    if (decoded === '/ads.txt') return reader.adsTxt(ctx, res);
    if (decoded === '/rss.xml') return reader.rss(ctx, res);
    if (decoded === '/favicon.svg' || decoded === '/favicon.ico') return reader.favicon(ctx, res);
    // v14.40: PWA(웹앱) — 동적 매니페스트 · 서비스 워커 · 앱 아이콘
    if (decoded === '/manifest.webmanifest' || decoded === '/manifest.json') return pwa.manifest(ctx, res);
    if (decoded === '/sw.js') return pwa.serviceWorker(ctx, res);
    let pwaM = /^\/pwa-icon\/([a-z0-9.-]+\.png)$/.exec(decoded);
    if (pwaM) return pwa.pwaIcon(ctx, res, pwaM[1]);
    let capM = /^\/captcha\/([A-Za-z0-9.]+)\.svg$/.exec(decoded);
    if (capM) return reader.captchaImage(ctx, res, capM[1]);
    let m2 = /^\/article\/(\d+)$/.exec(decoded);
    if (m2) return reader.article(ctx, res, Number(m2[1]));
    m2 = /^\/banner\/(\d+)$/.exec(decoded);
    if (m2) return reader.bannerNotice(ctx, res, Number(m2[1]));
    m2 = /^\/category\/([^/]+)$/.exec(decoded);
    if (m2) return reader.category(ctx, res, m2[1], query);
    return reader.notFound(ctx, res);
  }
  if (method === 'POST' && decoded === '/report') return reader.reportPost(ctx, res);
  // v14.55: 본인 댓글 삭제(폼 POST · 로그인 세션 + CSRF)
  let cmDelForm = /^\/comments\/(\d+)\/delete$/.exec(decoded);
  if (cmDelForm && method === 'POST') { ctx.user = getSessionUser(db, req); return reader.commentDelete(ctx, res, Number(cmDelForm[1])); }

  return sendText(res, 405, 'Method Not Allowed');
}

/* ---------------------------------- main ---------------------------------- */

// v14.81: 부팅 워밍업 — (1) 기본 테넌트 DB 를 미리 연다(첫 요청 지연 제거)
//   (2) 홈 HTML 캐시(데스크톱·모바일)를 미리 렌더해 둔다(재시작 직후 cold 홈 렌더 블로킹 방지). ONJO_WARM_HOME=0 이면 홈 렌더 생략.
function warmUpBoot(reg) {
  const slug = process.env.TENANT || reg.default || (reg.tenants[0] && reg.tenants[0].slug);
  const t = slug ? getTenant(slug) : null;
  if (!t) return;
  if (String(process.env.ONJO_WARM_HOME || '') === '0') return;
  // v14.81: HTTP 왕복 대신 같은 프로세스에서 홈 HTML(데스크톱·모바일)을 미리 렌더해 캐시·스냅샷을 채운다.
  //   (운영 host-guard 는 loopback 호스트를 /api/health 에서만 허용해 http 워밍은 403 이었다)
  try {
    const ms = reader.warmHome(t, { devices: [false] });
    console.log(`[news-template] boot warm-up desktop ${ms}ms`);
    // v15.22: 모바일 워밍은 다음 틱으로 분리 — 기동 직후 한 번에 10초 이상 이벤트 루프가 막히지 않게 한다.
    const mobileWarmTimer = setTimeout(() => {
      try {
        const msM = reader.warmHome(t, { devices: [true] });
        console.log(`[news-template] boot warm-up mobile ${msM}ms`);
      } catch (e) { console.warn('[news-template] boot warm-up mobile failed:', e && e.message ? e.message : e); }
    }, 200);
    if (mobileWarmTimer && typeof mobileWarmTimer.unref === 'function') mobileWarmTimer.unref();
  } catch (e) { console.warn('[news-template] boot warm-up failed:', e && e.message ? e.message : e); }
  // v15.14: 영상·포토 서랍 백필이 끝나면 인메모리 캐시(영상판·홈 영상/포토)를 예열한다 — 첫 요청부터 캐시 적중.
  whenMediaDrawerReady(t.db, 120000).then((ok) => {
    if (!ok) return;
    try {
      const ms2 = reader.warmMedia(t);
      console.log(`[news-template] media warm-up ${ms2}ms`);
    } catch (e) { console.warn('[news-template] media warm-up failed:', e && e.message ? e.message : e); }
  }).catch(() => { /* ignore */ });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const server = createNewsServer();
  server.listen(PORT, HOST, () => {
    const reg = loadRegistry();
    const target=process.env.ONJO_HQ_BOOTSTRAP_TENANT;if(target&&reg.tenants.some(t=>t.slug===target))getTenant(target);
    let def = reg.default || '-';
    if (process.env.TENANT) def = `${process.env.TENANT} (TENANT env)`;
    console.log(`[news-template] listening on http://${HOST}:${PORT}`);
    console.log(`[news-template] data dir: ${DATA_DIR}`);
    console.log(`[news-template] default tenant: ${def} · tenants: ${reg.tenants.map((t) => `${t.slug}(${t.domain})`).join(', ') || 'none'}`);
    // v14.81: 첫 사용자 요청이 아니라 여기서 테넌트 DB 를 열고 홈 캐시·스냅샷을 채운다.
    setImmediate(() => { try { warmUpBoot(reg); } catch (e) { console.warn('[news-template] boot warm-up failed:', e && e.message ? e.message : e); } });
    // v15.27: 매일 04:00 KST R2 비공개 자동 백업 시작(BACKUP_R2_* 없으면 조용히 꺼짐)
    try {
      startBackupScheduler({
        dataDir: DATA_DIR,
        site: process.env.BACKUP_SITE || process.env.TENANT || reg.default || 'site',
        dbFiles: () => defaultTenantDbFiles(DATA_DIR),
      });
    } catch (e) { console.warn('[backup] scheduler start failed:', e && e.message ? e.message : e); }
    // v15.35: 중앙 허브 자동 수신 워커 — 기본 OFF(설정 hub_feed_enabled='1' 인 테넌트만 주기 조회)
    try {
      const worker = startHubFeedWorker({
        tenants: (reg.tenants || []).map((t) => t.slug),
        getDb: (slug) => { const t = getTenant(slug); return t ? t.db : null; },
      });
      if (worker) console.log(`[hub-feed] worker started · every ${worker.intervalMs} ms · first in ${worker.firstDelayMs} ms (per-tenant OFF until toggled ON)`);
    } catch (e) { console.warn('[hub-feed] worker start failed:', e && e.message ? e.message : e); }
  });
  const shutdown = (sig) => {
    console.log(`[news-template] ${sig} received, shutting down…`);
    server.close(() => { closeAllTenants(); process.exit(0); });
    setTimeout(() => { closeAllTenants(); process.exit(0); }, 2000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
