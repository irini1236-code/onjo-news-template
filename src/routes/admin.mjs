// Admin CMS route handlers (session cookie auth + CSRF token).

import { nowIso, normalizeHex, slugify, parseKstInput, kstInputToIso, composeCaption, normalizeAiSummary, normalizeVideoInput, videoInputOrientation, firstBodyImage, normalizeArticleBody, normalizeReporterName, formatReporterName, normalizeQuotes, isGreetingPreservedArticle } from '../util.mjs';
import { sanitizeArticleBody, sanitizePlainText, sanitizePlainFields } from '../text-norm.mjs';
import { getAllSettings, setSetting, setSettings, planLimitBytes, SITE_TYPES, VIDEO_SECTION_POSITIONS, VIDEO_SECTION_WIDTHS, VIDEO_PAGE_MODES, BANNER_POSITIONS, CATEGORY_SLUG_HINTS, SUBMENU_STYLES, CURSOR_PET_TYPES, cursorPetType, topCategories, articleStatusView, initialViews } from '../db.mjs'; // v14.89: initialViews(신규 기사 초기 조회수) · v15.00: VIDEO_PAGE_MODES
import { stringifyHomeModules } from '../home-modules.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import * as store from '../store.mjs';
import {
  sendHtml, redirect, parseRequest, isSameOrigin, withQuery, clientIp, sendJson,
} from '../http.mjs';
import {
  hashPassword, verifyPassword, createSession, setSessionCookie, clearSessionCookie, destroySession,
  checkCsrf, generateApiKey, getSessionUser,
  normalizeRole, parsePermissions, serializePermissions, roleLabel, hasPerm,
  canAccessAdmin, canCreateArticle, canEditArticle, canPublishArticle, canDeleteArticle,
  canManageBanners, canManageUsers, canManageSettings, isAdminRole, isHq, isArticleOwner, ROLES as ROLE_KEYS,
} from '../auth.mjs';
import { saveMedia, deleteUploadByUrl, tenantStorage, IMAGE_EXTS, MEDIA_EXTS, r2Config, r2DeleteObject, registerPrivateMedia, deletePrivateMediaByUrl, promoteArticleImage, isPrivateMediaUrl, privateMediaName, foreignTenantId, tenantOwnsR2Key, isPrivateIp, hostLooksBlocked, hostResolvesPublic, copyImageToPrivateMedia } from '../uploads.mjs';
import { MEDIA_CATEGORIES, normalizeMediaCategory, normalizeKeywords, listMedia, getMedia, insertMedia, updateMedia, deleteMedia, mediaPublic } from '../media.mjs';
import { loginPage, signupPage, dashboardPage, articlesPage, editorPage, bannersPage, bannerFormPage, categoriesPage, reportsPage, commentsPage, settingsPage, hqLayoutPage, mediaPage, usersPage, modulePage } from '../views/admin.mjs';
// v15.18: 온조 마스터 스위치(구독 모듈 권한) — 출입처 수신·배너 제작·영상(컷) 제작 게이팅
import { isModuleOn, entitlementsOf } from '../entitlements.mjs';
// v15.33: 고객사 ‘기사 자동 수신 설정’ — 수신 조건 ↔ 우리 카테고리·담당 기자 매핑 규칙 저장소
import { hubSubscriptionPageData, saveHubSubscription, toggleHubSubscription, deleteHubSubscription } from '../subscriptions.mjs';
// v15.35: 중앙 허브 자동 수신 워커(기본 OFF) — 상태·미리보기 시험·실연동 토글
import { hubFeedPageData, runHubFeed, runHubFeedTestOne, isHubFeedEnabled, setHubFeedEnabled } from '../hub-feed.mjs';
// v14.84: 출력대기·엠바고 기사 미리보기 — 실제 독자 기사 화면(renderArticlePage)을 관리자 세션에서 그대로 렌더한다.
import { renderArticlePage } from '../views/pages.mjs';
import { docProps as readerDocProps, sideSectionsFor } from './reader.mjs';
import { getAiQuota, transcriptionConfigured, transcribeAudio, AUDIO_TRANSCRIBE_MAX_BYTES } from '../ai.mjs';
import { extractDocument, extractZipDocuments, AUDIO_EXTS, DOC_EXTS, extOf, baseName as docBaseName, readZip } from '../doc-extract.mjs';
import { normalizeAdsenseClientId, siteUrlOf } from '../views/layout.mjs';
import { validateRegion, findRegionCategoryId, isRegionCategoryName, isRegionCategory, resolveRegionSecondaryCategory } from '../regions.mjs';
import { clearHomeCache } from '../home-cache.mjs';
// v14.85: 포털 제휴 — 기사 저장·수정·삭제 뒤 뉴스랭키 전송(환경변수 NEWSRANKEY_KEY 있을 때만) · ZUM 섹션 설정
import { notifyArticleChanged, ZUM_SECTIONS } from '../syndication.mjs';
// v14.86: IndexNow — 설정 화면에 키를 보여 주려고 유효 키를 미리 발급·확인한다
import { ensureIndexNowKey } from '../indexnow.mjs';
import { isProtectedAdBanner, adsenseProtectedPayload } from '../ad-guard.mjs'; // v14.87: 애드센스 수익광고 배너 삭제 보호 잠금
import { liveView, parseLiveUrl, normalizeLiveAutoOffHours, normalizeLiveChannelId, resolveChannelIdFromHandle, resetLiveProbeState } from '../live.mjs'; // v14.99: 🔴 LIVE 생중계 원클릭 ON/OFF
import { WATERMARK_POSITIONS, WATERMARK_SIZES, watermarkFromSettings, getArticleWatermark, saveArticleWatermark, deleteArticleWatermark, clampWatermarkOpacity, normalizeWatermarkPosition, normalizeWatermarkSize, normalizeWatermarkLogoTone } from '../watermark.mjs'; // v15.12: 사진 워터마크 · v15.13: 로고 색상 톤
// v15.14: 관리자 로그인 무차별 대입 잠금(IP+계정 5회 연속 실패 → 15분 · 429)
import { loginLockStatus, recordLoginFailure, clearLoginFailures, LOGIN_LOCK_MESSAGE } from '../security.mjs';

function str(v, max = 500) {
  return String(v ?? '').trim().slice(0, max);
}

function back(res, path, msg, isErr = false) {
  // v14.34: 필터 쿼리가 붙은 경로(예: /admin/articles?type=photo)로도 되돌아갈 수 있게 기존 쿼리를 보존하고 msg·err 를 덧붙인다.
  const s = String(path || '');
  const i = s.indexOf('?');
  const base = i >= 0 ? s.slice(0, i) : s;
  const sp = new URLSearchParams(i >= 0 ? s.slice(i + 1) : '');
  if (msg) sp.set('msg', msg);
  if (isErr) sp.set('err', '1');
  const qs = sp.toString();
  return redirect(res, qs ? `${base}?${qs}` : base);
}

function safeLocal(v) {
  const s = String(v || '');
  return s.startsWith('/') && !s.startsWith('//') ? s : null;
}

function validMediaUrl(v) {
  const s = String(v || '').trim();
  if (/^https?:\/\/[^\s]+$/i.test(s)) return s.slice(0, 600);
  if (/^\/uploads\/[A-Za-z0-9_\-./]+$/.test(s)) return s;
  return '';
}

// v14.16: 관리자 사진 URL — 외부 http(s) 또는 사이트 내장 /assets/·/uploads/ 경로 허용(발행인 사진 등).
function validImageUrl(v) {
  const s = String(v || '').trim();
  if (/^https?:\/\/[^\s]+$/i.test(s)) return s.slice(0, 600);
  if (/^\/(?:uploads|assets)\/[A-Za-z0-9_\-./]+$/.test(s)) return s;
  return '';
}

// v14.55: 서버 측 권한 검증 실패 — 화면 숨김과 별개로 모든 라우트에서 403.
function forbidden(res) {
  return sendHtml(res, 403, '<!doctype html><html lang="ko"><meta charset="utf-8"><title>403 Forbidden</title><body style="font-family:sans-serif;padding:40px"><h1>403 · 접근 권한이 없습니다</h1><p>이 작업에 필요한 권한이 없습니다.</p><p><a href="/">홈으로 돌아가기</a></p></body></html>');
}

async function readForm(ctx, maxBytes = 25 * 1024 * 1024) {
  try { return await parseRequest(ctx.req, maxBytes); } catch (e) { return { error: e, fields: {}, files: {} }; }
}

/* ---------------------------------- auth ---------------------------------- */

export function loginGet(ctx) {
  const current = ctx.user || getSessionUser(ctx.db, ctx.req);
  if (current) return redirect(ctx.res, normalizeRole(current.role) === 'reader' ? '/' : '/admin');
  sendHtml(ctx.res, 200, loginPage({ settings: ctx.settings }));
}

export async function loginPost(ctx) {
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  const username = str(f.username, 60);
  const password = String(f.password || '');
  // v15.14: IP+계정 기준 5회 연속 실패 → 15분 잠금(429 · Retry-After). 기존 정상 세션에는 영향 없음.
  const ip = clientIp(ctx.req);
  const lock = loginLockStatus(ip, username);
  if (lock.locked) {
    ctx.res.setHeader('Retry-After', String(lock.retryAfterSec));
    return sendHtml(ctx.res, 429, loginPage({ settings: ctx.settings, error: LOGIN_LOCK_MESSAGE, username }));
  }
  const row = ctx.db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!row || !verifyPassword(password, row.password_hash)) {
    const failed = recordLoginFailure(ip, username);
    if (failed.locked) {
      ctx.res.setHeader('Retry-After', String(failed.retryAfterSec));
      return sendHtml(ctx.res, 429, loginPage({ settings: ctx.settings, error: LOGIN_LOCK_MESSAGE, username }));
    }
    return sendHtml(ctx.res, 401, loginPage({ settings: ctx.settings, error: '아이디 또는 비밀번호가 올바르지 않습니다.', username }));
  }
  clearLoginFailures(ip, username);
  const token = createSession(ctx.db, row.id);
  setSessionCookie(ctx.req, ctx.res, token);
  // v14.55: 일반독자는 관리자 화면에 들어갈 수 없으므로 홈으로, 기자·관리자·본사는 관리자 화면으로 이동한다.
  return redirect(ctx.res, normalizeRole(row.role) === 'reader' ? '/' : '/admin');
}

export async function logoutPost(ctx) {
  // v14.34: 독자 화면·관리자 화면 어느 쪽에서 로그아웃하든 같은 세션(ns_sid)과 쿠키를 즉시 파기한다.
  if (ctx.user) destroySession(ctx.db, ctx.user.token);
  clearSessionCookie(ctx.req, ctx.res);
  let back = '';
  try {
    const body = await parseRequest(ctx.req, 64 * 1024);
    back = String((body.fields && body.fields.back) || '');
  } catch { /* ignore */ }
  const isReader = normalizeRole(ctx.user && ctx.user.role) === 'reader';
  const fallback = isReader ? '/' : '/admin/login';
  const dest = back.startsWith('/') && !back.startsWith('//') && !back.startsWith('/admin') ? back : fallback;
  return redirect(ctx.res, dest);
}

/* ------------------- v15.18 구독 모듈(출입처 수신·배너 제작·영상(컷) 제작) ------------------- */

// admin·hq 전용 · 온조 마스터 스위치(entitlements)에서 해당 모듈이 ON 일 때만 페이지를 보여 준다.
// OFF 거나 권한이 없으면 서버에서 403 Forbidden 으로 차단한다(직접 URL 접근 포함).
export function moduleGet(ctx, key) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  const role = normalizeRole(ctx.user.role);
  if (role !== 'admin' && role !== 'hq') return forbidden(ctx.res);
  const ent = ctx.entitlements || entitlementsOf(ctx.user);
  if (!isModuleOn(ent, key)) return forbidden(ctx.res);
  // v15.33: ‘기사 자동 수신 설정’(/admin/desk) — 매핑 규칙 목록 · 우리 카테고리 · 담당 기자 후보를 서버에서 그린다
  const deskSubscriptions = key === 'desk' ? hubSubscriptionPageData(ctx.db) : null;
  // v15.35: 자동 수신 실연동 상태(기본 OFF) · 마지막 실행 · 미리보기 결과
  const hubFeed = key === 'desk' ? hubFeedPageData(ctx.db) : null;
  const html = modulePage({ settings: ctx.settings, user: ctx.user, csrf: ctx.user.token, query: ctx.query, entitlements: ent, moduleKey: key, deskSubscriptions, hubFeed });
  sendHtml(ctx.res, 200, html);
}

// v15.33: 기사 자동 수신 설정 — admin·hq 전용 · 구독 모듈(desk) ON · sameOrigin + _csrf
function deskSubsGate(ctx) {
  if (!canAccessAdmin(ctx.user)) { forbidden(ctx.res); return false; }
  const role = normalizeRole(ctx.user.role);
  if (role !== 'admin' && role !== 'hq') { forbidden(ctx.res); return false; }
  const ent = ctx.entitlements || entitlementsOf(ctx.user);
  if (!isModuleOn(ent, 'desk')) { forbidden(ctx.res); return false; }
  return true;
}

function formList(v) {
  if (Array.isArray(v)) return v;
  if (v === undefined || v === null || v === '') return [];
  return [v];
}

export async function deskSubscriptionSave(ctx) {
  if (!deskSubsGate(ctx)) return;
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 128 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/desk', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  try {
    const res = saveHubSubscription(ctx.db, {
      id: f.id,
      region_primary: str(f.region_primary, 20),
      region_secondary: str(f.region_secondary, 80),
      org_types: formList(f.org_types),
      topic_tags: formList(f.topic_tags),
      include_subsidiary: f.include_subsidiary !== undefined,
      category_id: f.category_id,
      reporter_user_id: f.reporter_user_id,
      active: f.active !== undefined,
    }, { now: ctx.now });
    return back(ctx.res, '/admin/desk', res.created ? '기사 자동 수신 규칙을 저장했습니다.' : '기사 자동 수신 규칙을 수정했습니다.');
  } catch (err) {
    return back(ctx.res, '/admin/desk', err && err.message ? err.message : '수신 규칙을 저장하지 못했습니다.', true);
  }
}

export async function deskSubscriptionToggle(ctx, id) {
  if (!deskSubsGate(ctx)) return;
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 16 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/desk', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const updated = toggleHubSubscription(ctx.db, id, { now: ctx.now });
  if (!updated) return back(ctx.res, '/admin/desk', '수신 규칙을 찾을 수 없습니다.', true);
  return back(ctx.res, '/admin/desk', updated.active ? '수신 규칙을 활성(ON)으로 바꿨습니다.' : '수신 규칙을 꺼 두었습니다(OFF).');
}

export async function deskSubscriptionDelete(ctx, id) {
  if (!deskSubsGate(ctx)) return;
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 16 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/desk', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const ok = deleteHubSubscription(ctx.db, id);
  if (!ok) return back(ctx.res, '/admin/desk', '수신 규칙을 찾을 수 없습니다.', true);
  return back(ctx.res, '/admin/desk', '수신 규칙을 삭제했습니다.');
}

// v15.35: 자동 수신 실연동 토글(기본 OFF) — admin/hq 전용 · sameOrigin + _csrf
//   OFF(기본) = 미리보기(dry-run)만. ON 일 때만 주기 조회 → 매칭 규칙으로 등록대기(draft) 저장.
export async function deskFeedToggle(ctx) {
  if (!deskSubsGate(ctx)) return;
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 16 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/desk', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const next = !isHubFeedEnabled(ctx.db);
  setHubFeedEnabled(ctx.db, next);
  if (next) {
    const active = hubSubscriptionPageData(ctx.db).activeCount || 0;
    return back(ctx.res, '/admin/desk', `자동 수신 실연동을 ON으로 바꿨습니다. 활성 매핑 규칙 ${active}개 기준으로 주기 조회해 새 기사를 등록대기(draft)로만 저장합니다. (즉시 공개 0건)`);
  }
  return back(ctx.res, '/admin/desk', '자동 수신 실연동을 OFF로 바꿨습니다. 이제 미리보기(dry-run)만 동작하며 기사를 저장하지 않습니다.');
}

// v15.35: [미리보기 시험 (1회 조회, 저장 0건)] — 실연동 토글과 무관하게 1회 조회만 하고 기사·배달 기록·ack 0건
export async function deskFeedPreview(ctx) {
  if (!deskSubsGate(ctx)) return;
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 16 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/desk', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  try {
    const res = await runHubFeed({ db: ctx.db, tenant: ctx.tenant, mode: 'preview', now: ctx.now });
    if (!res || res.ok === false) {
      return back(ctx.res, '/admin/desk', `미리보기 실패 — ${res && res.message ? res.message : '허브 피드를 불러오지 못했습니다.'}`, true);
    }
    return back(
      ctx.res,
      '/admin/desk',
      `미리보기 완료 — 조회 ${res.fetched}건 · 규칙 매칭 ${res.matched}건 · 저장 예정 ${res.would_deliver}건 · 확정 중복 ${res.skipped_dup}건 · 중복 후보 ${res.title_dup_candidates || 0}건 · 보류 ${res.skipped_hold}건 · 첨부·백신 차단 ${res.skipped_scan || 0}건 · 저장 0건`,
    );
  } catch (err) {
    return back(ctx.res, '/admin/desk', `미리보기 오류 — ${err && err.message ? err.message : '알 수 없는 오류'}`, true);
  }
}

// v15.39: [1건 등록대기 시험] — 미리보기의 source_uid 딱 1건만 검증·저장(비공개 draft).
//   · admin/hq 전용 · sameOrigin + _csrf · 자동 수신 스위치(hub_feed_enabled)는 OFF 그대로(변경하지 않는다)
//   · runHubFeed 와 같은 가드(보류 · 첨부·백신 fail-closed · 규칙 매칭 · 중복)를 그대로 통과한 1건만 저장한다.
export async function deskFeedTestOne(ctx) {
  if (!deskSubsGate(ctx)) return;
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 16 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/desk', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const sourceUid = str(Array.isArray(f.source_uid) ? f.source_uid[0] : f.source_uid, 300);
  if (!sourceUid) return back(ctx.res, '/admin/desk', '시험할 기사(source_uid)가 없습니다.', true);
  try {
    const res = await runHubFeedTestOne({ db: ctx.db, tenant: ctx.tenant, sourceUid, now: ctx.now });
    const label = `「${String(res.title || sourceUid).slice(0, 60)}」`;
    if (res.action === 'delivered') {
      const ack = res.acked ? '허브 보고 완료(시험 플래그)' : res.ack_failed ? '허브 보고 실패(자동 재전송 안 함 · 수동 확인)' : '허브 보고 없음';
      return back(ctx.res, '/admin/desk', `1건 등록대기 시험 완료 — ${label} → 등록대기(비공개) 기사 #${res.article_id} 저장 · ${ack} · 자동 수신 스위치는 OFF 그대로입니다.`);
    }
    const tag =
      res.action === 'duplicate' ? '중복 차단' :
      res.action === 'title_dup_candidate' ? '중복 후보 차단' :
      res.action === 'skipped_scan' ? '백신 검증 미통과 차단(fail-closed)' :
      res.action === 'skipped_hold' ? '보류 제외' :
      res.action === 'unmatched' ? '규칙 매칭 없음' :
      res.action === 'not_in_feed' ? '허브 피드에 없음' :
      res.action === 'failed_pending_review' ? '이전 실패 기록 — 수동 확인' :
      '시험 실패';
    return back(ctx.res, '/admin/desk', `1건 등록대기 시험 — ${label} ${tag}: ${res.message || ''} (저장 0건)`, true);
  } catch (err) {
    return back(ctx.res, '/admin/desk', `1건 등록대기 시험 오류 — ${err && err.message ? err.message : '알 수 없는 오류'}`, true);
  }
}

/* ---------------------------------- dashboard ---------------------------------- */

// v14.91: 대시보드 저장 용량 막대용 가벼운 사용량 — 28만 건/R2 전수 스캔 없이:
//   · DB 파일(본·-wal·-shm) 크기는 statSync 로 즉시 구한다(상수 시간).
//   · 사진 업로드 용량이 설정값 storage_used_gb 에 있으면 그 값을 쓴다(수동·캐시 값).
//   · 없으면 DB 파일 크기만 실제 측정값으로 표시하고note 에 ‘업로드 별도 집계 안 함’을 밝힌다(없는 수치를 지어내지 않음).
export function lightStorageUsage(ctx) {
  const settings = ctx.settings || {};
  let dbBytes = 0;
  const dbPath = ctx.tenant && ctx.tenant.dbPath ? String(ctx.tenant.dbPath) : '';
  if (dbPath && dbPath !== ':memory:') {
    for (const suffix of ['', '-wal', '-shm']) {
      try { dbBytes += fs.statSync(dbPath + suffix).size; } catch { /* ignore */ }
    }
  }
  const rawGb = String(settings.storage_used_gb ?? '').trim();
  const gb = rawGb === '' ? NaN : Number(rawGb);
  if (Number.isFinite(gb) && gb >= 0) {
    return { totalBytes: Math.round(gb * 1024 ** 3), dbBytes, source: 'setting', note: `설정에 기록된 사용량(${gb}GB) 기준` };
  }
  return {
    totalBytes: dbBytes,
    dbBytes,
    source: 'db-file',
    note: dbBytes > 0 ? 'DB 파일 크기 기준 · 업로드(사진) 용량은 별도 집계하지 않음' : '사용량을 집계할 수 없습니다',
  };
}

export async function dashboard(ctx) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  const settings = getAllSettings(ctx.db);
  const stats = store.adminStats(ctx.db, ctx.now);
  const storage = null; // No recursive archive scan on dashboard requests.
  // v14.91: 슬림 저장 용량 막대용 가벼운 사용량(DB statSync + 설정값) — 무거운 전수 스캔 없음.
  const storageUsage = lightStorageUsage({ ...ctx, settings });
  const role = normalizeRole(ctx.user.role);
  // v14.55: 기자(reporter) 대시보드에는 본인 기사 최근 6건만 보여 준다.
  const recent = role === 'reporter'
    ? store.adminArticleList(ctx.db, { ...authorScope(ctx.user), limit: 6 }).rows
    : store.recentAdminArticles(ctx.db, 6);
  // v14.33: AI 기사 작성 월 한도 — 서버에서만 계산한다(사용 기록은 테넌트 DB의 ai_usage_logs, 라이선스 연동 시 동기화).
  const aiQuota = await getAiQuota(ctx.db, settings, { tenantSlug: (ctx.tenant && ctx.tenant.slug) || '', now: new Date(ctx.now) });
  const html = dashboardPage({ settings, user: ctx.user, csrf: ctx.user.token, stats, storage, storageUsage, recent, query: ctx.query, aiQuota });
  sendHtml(ctx.res, 200, html);
}

/* ---------------------------------- articles ---------------------------------- */

// v14.57: 기자 본인 기사 필터 — author_user_id 가 정확히 자기 계정인 기사만(기자명·이메일 폴백 없음)
function authorScope(user) {
  return { authorUserId: Number(user.id || 0) || null };
}

export function articlesGet(ctx) {
  const settings = getAllSettings(ctx.db);
  const status = ['published', 'draft', 'embargo'].includes(ctx.query.get('status')) ? ctx.query.get('status') : '';
  const q = str(ctx.query.get('q'), 80);
  // v14.34: 기사 관리 필터 보강 — 기사 유형(빠른 필터) · 카테고리 · 등록일 기간(시작일~종료일, KST 하루 경계)
  const articleType = ['news', 'photo', 'video'].includes(ctx.query.get('type')) ? ctx.query.get('type') : '';
  const catRaw = Number(ctx.query.get('cat') || 0);
  const catId = catRaw > 0 && (ctx.categories || []).some((c) => Number(c.id) === catRaw) ? catRaw : null;
  const dateOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
  const fromDate = dateOf(ctx.query.get('from'));
  const toDate = dateOf(ctx.query.get('to'));
  const createdFrom = fromDate ? parseKstInput(fromDate) : '';
  const createdTo = toDate ? new Date(Date.parse(parseKstInput(toDate)) + 86400000).toISOString() : '';
  const page = Math.max(1, parseInt(ctx.query.get('page') || '1', 10) || 1);
  const limit = 15;
  // v14.55: 기자는 본인 기사만 (타인 기사 목록 비노출)
  const scope = normalizeRole(ctx.user.role) === 'reporter' ? authorScope(ctx.user) : {};
  const { rows, total } = store.adminArticleList(ctx.db, { status, categoryId: catId, q, articleType, createdFrom, createdTo, ...scope, limit, offset: (page - 1) * limit });
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const counts = store.adminStats(ctx.db, ctx.now);
  const html = articlesPage({
    settings, user: ctx.user, csrf: ctx.user.token, rows, total, page, totalPages, status, q,
    type: articleType, catId, fromDate, toDate,
    categories: ctx.categories, query: ctx.query, counts,
  });
  sendHtml(ctx.res, 200, html);
}

/** v14.52: 기사에 연결된 수동 관련기사(related_ids) 를 편집 화면 목록용으로 읽는다(상태 무관 — 발행일·카테고리 표시용). */
function relatedItemsFor(db, article) {
  if (!article) return [];
  const ids = store.parseIdList(article.related_ids);
  if (!ids.length) return [];
  const marks = ids.map(() => '?').join(',');
  const rows = db.prepare(`SELECT a.id, a.title, a.status, a.published_at, a.created_at, c.name AS category_name, cp.name AS parent_category_name
    FROM articles a LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories cp ON cp.id = c.parent_id WHERE a.id IN (${marks})`).all(...ids);
  const map = new Map(rows.map((r) => [Number(r.id), r]));
  return ids.map((id) => map.get(id)).filter(Boolean);
}

export async function editorNew(ctx) {
  if (!canCreateArticle(ctx.user)) return forbidden(ctx.res);
  const settings = getAllSettings(ctx.db);
  // v14.33: 새 기사 작성 상단 ‘✨ AI 기사 자동 작성’ 패널에 이번 달 잔여 한도를 서버에서 계산해 보여 준다.
  const aiQuota = await getAiQuota(ctx.db, settings, { tenantSlug: (ctx.tenant && ctx.tenant.slug) || '', now: new Date(ctx.now) });
  const html = editorPage({ settings, user: ctx.user, csrf: ctx.user.token, article: null, categories: ctx.categories, isNew: true, query: ctx.query, reporterOptions: store.reporterNameOptions(ctx.db), reporterDirectory: store.reporterDirectory(ctx.db), aiQuota, relatedItems: [], voiceReady: transcriptionConfigured(process.env) });
  sendHtml(ctx.res, 200, html);
}

export function editorEdit(ctx, id) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  const article = store.getArticle(ctx.db, id);
  if (!article) return back(ctx.res, '/admin/articles', '기사를 찾을 수 없습니다.', true);
  // v14.55: 기자는 본인 기사만. 출력(published)된 본인 기사는 edit_published ON 일 때만 편집 가능.
  if (!canEditArticle(ctx.user, article)) {
    return sendHtml(ctx.res, 403, '<!doctype html><html lang="ko"><meta charset="utf-8"><title>403 Forbidden</title><body style="font-family:sans-serif;padding:40px"><h1>403 · 편집 권한이 없습니다</h1><p>본인 기사가 아니거나, 출력된 기사 편집 권한(관리자 부여)이 없는 기사입니다.</p><p><a href="/admin/articles">기사 관리로 돌아가기</a></p></body></html>');
  }
  const settings = getAllSettings(ctx.db);
  // v15.12: 기사별 워터마크 체크 상태 · 현재 대표 사진이 이미 워터마크 합성된 사진인지(자르기 이중 합성 방지용)
  const wmRow = getArticleWatermark(ctx.db, article.id);
  const imageWatermarked = !!(wmRow && Number(wmRow.applied) === 1 && wmRow.applied_image && wmRow.applied_image === article.image);
  const html = editorPage({ settings, user: ctx.user, csrf: ctx.user.token, article, categories: ctx.categories, isNew: false, query: ctx.query, reporterOptions: store.reporterNameOptions(ctx.db), reporterDirectory: store.reporterDirectory(ctx.db), relatedItems: relatedItemsFor(ctx.db, article), voiceReady: transcriptionConfigured(process.env), watermarkApply: wmRow ? !!wmRow.apply : null, imageWatermarked });
  sendHtml(ctx.res, 200, html);
}

// v14.84: 기사 미리보기 — 출력대기(draft)·엠바고(embargo) 기사를 ‘기사출력했을 때 독자가 보는 화면’ 그대로 보여 준다.
//   · /admin/articles 목록의 제목(출력대기·엠바고) 클릭 → 이 화면. 상단 고정 바에 [상태 · 미리보기] 배지 · 수정 · 바로 출력 · 목록.
//   · 관리자 세션 전용: 비로그인은 /admin/login 으로, 일반독자(reader)·타인 기사(기자)는 403.
//   · 공개 경로 /article/:id 는 그대로다(출력대기·미래 엠바고는 404, noindex). 이 화면은 noindex,nofollow + no-store.
//   · 조회수는 올리지 않는다(독자 열람이 아님).
export function articlePreview(ctx, id) {
  const { res, db, user } = ctx;
  if (!canAccessAdmin(user)) return forbidden(res);
  const a = store.getArticle(db, Number(id) || 0);
  if (!a) return back(res, '/admin/articles', '기사를 찾을 수 없습니다.', true);
  // 기자(reporter)는 본인 기사만 미리보기할 수 있다(타인 기사는 403).
  if (normalizeRole(user.role) === 'reporter' && !isArticleOwner(user, a)) return forbidden(res);
  const nowMs = Date.parse(ctx.now) || Date.now();
  const sv = articleStatusView(a, nowMs);
  const embargoBlocked = a.status === 'embargo' && !!a.embargo_at && Date.parse(a.embargo_at) > nowMs;
  const html = renderArticlePage({
    ...readerDocProps(ctx),
    activeSlug: a.category_slug || '',
    article: a,
    related: store.relatedArticles(db, a, ctx.now, 20),
    rankingList: store.ranking(db, ctx.now, 7, ctx.settings.ranking_days),
    sideSections: sideSectionsFor(ctx),
    comments: null,
    captcha: null,
    viewerIsAdmin: false,
    viewerCsrf: '',
    viewer: user,
    preview: {
      statusLabel: sv.label, statusKey: sv.key,
      canPublish: canPublishArticle(user),
      csrf: user.token,
      backUrl: '/admin/articles',
      embargoBlocked,
    },
  });
  sendHtml(res, 200, html, { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' });
}

export async function articleSave(ctx) {
  const { req, res, tenant, db, user } = ctx;
  if (!canAccessAdmin(user)) return forbidden(res);
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 25 * 1024 * 1024);
  if (body.error) return back(res, '/admin/articles', body.error.status === 413 ? '파일 용량이 너무 큽니다. (최대 20MB)' : '요청을 처리할 수 없습니다.', true);
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return back(res, '/admin/articles', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  // v14.93: 제목·부제·사진 캡션·대체문구·AI 요약 평문 자동 정제(HTML 태그·주석·제로폭 문자·마크다운 흔적·굽은따옴표)
  sanitizePlainFields(f);

  const id = Number(f.id || 0) || 0;
  const existing = id ? store.getArticle(db, id) : null;
  if (id && !existing) return back(res, '/admin/articles', '수정할 기사를 찾을 수 없습니다.', true);
  const backPath = id ? `/admin/articles/${id}/edit` : '/admin/articles/new';
  // v14.55: 새 기사는 기자·관리자·본사, 기존 기사는 canEditArticle(기자: 본인 기사 + 출력 전 / edit_published ON)
  if (existing ? !canEditArticle(user, existing) : !canCreateArticle(user)) return forbidden(res);

  // v14.74: 직선따옴표 공통 정규화 — 제목·부제·캡션/alt 와 (원문 보존 기사가 아니면) 본문에 적용.
  const title = normalizeQuotes(str(f.title, 200));
  const subtitle = normalizeQuotes(str(f.subtitle, 300));
  // v14.48: 저장 시 본문 앞 [제호] 말머리 뒤 공백을 정확히 1칸으로, 줄 안 연속 공백도 1칸으로 정리
  // v14.93: 본문 자동 정제 — 한글·워드 태그/서식·AI 흔적 제거 후 온조 본문 형식으로 정리(신년사·인사말 원문은 굽은따옴표까지 보존)
  const bodyGreeting = isGreetingPreservedArticle(title, existing && existing.body_layout) || isGreetingPreservedArticle(existing ? existing.title : '');
  const bodyTextRaw = normalizeArticleBody(sanitizeArticleBody(normalizeArticleBody(String(f.body || '')), { preserveQuotes: bodyGreeting })).trim();
  // v14.74: 신년사·송년사·인사말 원문 보존 기사(제목 · body_layout=greeting_box)는 본문 원문 유지
  const bodyText = bodyGreeting ? bodyTextRaw : normalizeQuotes(bodyTextRaw);
  if (!title) return back(res, backPath, '제목을 입력해 주세요.', true);
  if (!bodyText) return back(res, backPath, '본문을 입력해 주세요.', true);

  let status = ['published', 'draft', 'embargo'].includes(f.status) ? f.status : 'published';
  let embargoAt = existing ? (existing.embargo_at || null) : null;
  if (canPublishArticle(user)) {
    if (status === 'embargo') {
      embargoAt = kstInputToIso(f.embargo_at);
      if (!embargoAt) return back(res, backPath, '엠바고 예약 시각을 입력해 주세요.', true);
    } else if (status === 'draft') {
      // v14.69: 등록대기 초안 — 관리자·기자 모두 입력한 '희망 엠바고 해제 시각'(embargo_at)을 일관되게 보존한다(공개되지 않음).
      //   입력칸을 명시적으로 비우면 null, 새로 입력한 시각은 저장(형식 오류면 기존 값 보존 · 신규는 null).
      if (Object.hasOwn(f, 'embargo_at')) {
        const rawEmb = str(f.embargo_at, 32);
        if (!rawEmb) embargoAt = null;
        else {
          const parsedEmb = kstInputToIso(rawEmb);
          if (parsedEmb) embargoAt = parsedEmb;
          else embargoAt = existing ? (existing.embargo_at || null) : null;
        }
      } else {
        embargoAt = existing ? (existing.embargo_at || null) : null;
      }
    } else {
      embargoAt = null;
    }
  } else {
    // v14.55: 기자(reporter)는 즉시출력·엠바고 발행 불가 — 새 기사는 항상 등록대기, 기존 기사는 상태를 바꿀 수 없다.
    // v14.67: 다만 등록대기(draft) 초안에는 '희망 엠바고 해제 시각'(embargo_at)을 적어 저장할 수 있다(상태는 draft 유지 → 공개되지 않음).
    status = existing ? existing.status : 'draft';
    if (status === 'draft' && Object.hasOwn(f, 'embargo_at')) {
      const rawEmb = str(f.embargo_at, 32);
      if (!rawEmb) embargoAt = null;
      else {
        const parsedEmb = kstInputToIso(rawEmb);
        if (parsedEmb) embargoAt = parsedEmb; // 형식 오류면 기존 값 보존(신규는 null)
      }
    } else {
      embargoAt = existing ? (existing.embargo_at || null) : null;
    }
  }

  // v14.69: 미래 엠바고 안전 가드 (지니 이슈 #5 지적) — 엠바고 해제 시각이 아직 오지 않은 기사를
  //   published 로 전환하려 하면 차단한다(상태 유지 · 비공개 사진 승격 없음).
  //   '엠바고 해제 시각' 칸을 명시적으로 비워 저장한 경우에만 해제(취소)로 보고 허용한다.
  if (status === 'published' && existing && existing.status !== 'published') {
    const storedEmbargoMs = existing.embargo_at ? Date.parse(String(existing.embargo_at)) : NaN;
    const embargoCleared = Object.hasOwn(f, 'embargo_at') && !str(f.embargo_at, 32);
    if (Number.isFinite(storedEmbargoMs) && storedEmbargoMs > Date.now() && !embargoCleared) {
      return back(res, backPath, '엠바고 해제 시각 전에는 출력할 수 없습니다. 해제 시각을 지우거나 엠바고 해제 후 출력하세요.', true);
    }
  }

  // v14.52: 1차·2차 카테고리 분리 드롭다운 — 2차가 골라져 있으면 category_id = 2차, 없으면 1차(둘 다 없으면 미분류).
  //   (기존 category_id 폼 필드만 보내는 예전 클라이언트도 그대로 호환)
  const priRaw = f.category_primary !== undefined ? String(f.category_primary ?? '').trim() : '';
  const secRaw = f.category_secondary !== undefined ? String(f.category_secondary ?? '').trim() : '';
  const legacyRaw = String(f.category_id ?? '').trim();
  let categoryId = Number(secRaw || priRaw || legacyRaw || 0) || null;
  if (categoryId) {
    const chosen = db.prepare('SELECT id, parent_id FROM categories WHERE id = ?').get(categoryId);
    if (!chosen) categoryId = null;
    else if (secRaw && priRaw && chosen.parent_id != null && Number(chosen.parent_id) !== Number(priRaw)) {
      // 2차가 고른 1차의 하위가 아니면 1차만 적용
      categoryId = Number(priRaw) || null;
    } else if (secRaw && priRaw && chosen.parent_id == null) {
      categoryId = Number(priRaw) || null;
    }
  }

  // v14.61: 지역/하위분류 — 대한민국 17개 시·도 → 시·군·구 표준 지역 분류(articles.region_primary / region_secondary).
  //   기존 2차 카테고리(secondary_category_id)는 이 폼으로 바꾸지 않고 그대로 보존한다(비파괴).
  //   지역 필드를 보내지 않는 예전 클라이언트는 저장된 지역 값을 그대로 유지한다.
  let secondaryCategoryId = existing ? (existing.secondary_category_id ?? null) : null;
  let regionPrimary = existing ? String(existing.region_primary || '') : '';
  let regionSecondary = existing ? String(existing.region_secondary || '') : '';
  // v15.11: ‘추가 섹션 (선택)’ 드롭다운(secondary_category_id) — 사용자가 명시적으로 고른 값은 검증 후 그대로 저장하고
  //   지역 자동연동이 덮어쓰지 않는다. 빈 값(‘없음’)이면 비운 뒤 지역 자동연동만 보조로 동작 · 필드를 안 보내는 예전 클라이언트는 기존 값 보존.
  const hasExtraCategoryField = Object.hasOwn(f, 'secondary_category_id');
  let extraCategoryPicked; // undefined = 폼이 안 보냄 · null = ‘없음’ · number = 사용자가 고른 카테고리 id
  if (hasExtraCategoryField) {
    const extraRaw = String(f.secondary_category_id ?? '').trim();
    if (!extraRaw) extraCategoryPicked = null;
    else {
      const extraId = Number(extraRaw);
      const extraRow = Number.isInteger(extraId) && extraId > 0 ? db.prepare('SELECT id FROM categories WHERE id = ?').get(extraId) : null;
      if (!extraRow) return back(res, backPath, '추가 섹션(추가 노출 카테고리)을 확인해 주세요.', true);
      extraCategoryPicked = Number(extraRow.id);
    }
  }
  if (Object.hasOwn(f, 'region_primary') || Object.hasOwn(f, 'region_secondary')) {
    // 배포 직전 옛 편집 화면(카테고리 id 를 region_primary 로 보내던 폼)은 조용히 무시하고 저장된 지역 값을 보존한다.
    const legacyForm = /^\d+$/.test(String(f.region_primary ?? '').trim());
    if (!legacyForm) {
      const checked = validateRegion(f.region_primary, f.region_secondary);
      if (!checked.ok) return back(res, backPath, checked.error, true);
      regionPrimary = checked.regionPrimary;
      regionSecondary = checked.regionSecondary;
    }
  }
  // v14.91: 지역 → 지역 카테고리 자동 연동 — 지역/하위분류와 정확히 맞는 지역 카테고리(지역 보도자료 › 세종시 등)가
  //   있으면 secondary_category_id 에 동기화한다(목록 조회는 기존 secondary_category_id 인덱스를 그대로 타므로 28만 건 성능 영향 0).
  //   이미 들어 있는 지역과 무관한 2차 카테고리는 절대 덮어쓰지 않고, 지역을 바꾸면 이전 동기화 값만 따라 이동/해제한다.
  // v15.11: 폼이 secondary_category_id 를 명시 전송한 경우 — 고른 값은 지역 연동이 절대 덮어쓰지 않는다.
  //   · 빈 값(‘없음’) → 비운 뒤 지역 자동연동(지역과 맞는 지역 카테고리가 있을 때만)이 보조로 채운다.
  //   · 필드를 안 보낸 예전 클라이언트 → 기존 값 보존 + 기존처럼 지역 자동연동.
  {
    const cats = ctx.categories || [];
    const prevRegPrimary = existing ? String(existing.region_primary || '') : '';
    const prevRegSecondary = existing ? String(existing.region_secondary || '') : '';
    if (extraCategoryPicked != null) {
      // 화면에 떠 있던 값이 ‘이전 지역의 자동연동 값’ 그대로이고 이번 저장에서 지역만 바뀐 경우에만 새 지역으로 따라 이동
      const prevLinked = findRegionCategoryId(cats, prevRegPrimary, prevRegSecondary);
      const regionChanged = prevRegPrimary !== regionPrimary || prevRegSecondary !== regionSecondary;
      if (regionChanged && prevLinked != null && Number(prevLinked) === Number(extraCategoryPicked) && isRegionCategory(cats, extraCategoryPicked)) {
        secondaryCategoryId = resolveRegionSecondaryCategory(cats, {
          regionPrimary, regionSecondary, currentSecondaryId: extraCategoryPicked, prevRegionPrimary: prevRegPrimary, prevRegionSecondary: prevRegSecondary,
        });
      } else {
        secondaryCategoryId = extraCategoryPicked;
      }
    } else if (hasExtraCategoryField) {
      secondaryCategoryId = resolveRegionSecondaryCategory(cats, {
        regionPrimary, regionSecondary, currentSecondaryId: null, prevRegionPrimary: prevRegPrimary, prevRegionSecondary: prevRegSecondary,
      });
    } else {
      secondaryCategoryId = resolveRegionSecondaryCategory(cats, {
        regionPrimary, regionSecondary, currentSecondaryId: secondaryCategoryId, prevRegionPrimary: prevRegPrimary, prevRegionSecondary: prevRegSecondary,
      });
    }
  }

  const articleType = ['news', 'photo', 'video'].includes(f.article_type) ? f.article_type : 'news';
  let videoOrientation = ['shorts', 'wide'].includes(f.video_orientation) ? f.video_orientation : '';

  const videoRaw = String(f.video_url || '').trim();
  let videoUrl = normalizeVideoInput(videoRaw);
  if(!videoUrl&&videoRaw&&existing&&videoRaw===String(existing.video_url||''))videoUrl=existing.video_url;
  if(videoRaw&&!videoUrl)return back(res,backPath,'HTTPS YouTube URL 또는 YouTube iframe을 입력해 주세요.',true);

  // Image handling
  let image = existing ? existing.image : '';
  if (f.remove_image === '1' && image) {
    if (image.startsWith('/uploads/')) deleteUploadByUrl(tenant, image);
    if (isPrivateMediaUrl(image)) deletePrivateMediaByUrl(tenant, db, image);
    image = '';
  }
  const imageUrl = validMediaUrl(f.image_url);
  // v14.56: 다른 고객사의 media 경로(tenants/<other>/…)는 참조할 수 없다.
  if (imageUrl && foreignTenantId(tenant, imageUrl)) return forbidden(res);
  const prevImage = image;
  let urlImageChanged = false;
  if (imageUrl && imageUrl !== image) {
    image = imageUrl;
    urlImageChanged = true;
  }
  let uploadedNewImage = false;
  let uploadedWatermark = false;
  // v15.12: 기사별 사진 워터마크 — 폼의 apply_watermark(체크 1 / 해제 0) · 값이 없으면 저장된 기사 값 → 사이트 전체 기본값
  const siteWm = watermarkFromSettings(ctx.settings || getAllSettings(db));
  const prevWmRow = existing ? getArticleWatermark(db, existing.id) : null;
  const wmApply = Object.hasOwn(f, 'apply_watermark') ? String(f.apply_watermark) === '1' : (prevWmRow ? !!prevWmRow.apply : siteWm.enabled);
  const wmConfig = wmApply ? siteWm : null;
  const file = body.files && body.files.image;
  if (file && file.data && file.data.length) {
    try {
      // v14.56: 출력(published) 기사 사진만 공개 경로에 올리고, 등록대기·엠바고 기사 사진은 비공개 보관
      // v15.12: 원본 사진을 저장할 때 체크 상태에 따라 워터마크를 딱 1회 합성한다.
      const saved = await saveMedia(tenant, file.data, { allowed: IMAGE_EXTS, articlePhoto: true, visibility: status === 'published' ? 'public' : 'private', baseUrl: siteUrlOf(ctx.settings || {}), watermark: wmConfig });
      image = saved.url;
      uploadedNewImage = true;
      uploadedWatermark = saved.watermark === true;
    } catch (e) {
      return back(res, backPath, `이미지 업로드 실패: ${e.message}`, true);
    }
  } else if (urlImageChanged && status !== 'published' && image) {
    // v14.58: 등록대기·엠바고 기사 대표 사진 — 파일 업로드뿐 아니라 사진방에서 고른 URL·직접 지정한 URL 도
    //         비공개 사본으로 보관한다(원본 공개 파일은 그대로 보존). SSRF·타 고객사 차단 검증 포함.
    try {
      const copied = await copyImageToPrivateMedia(tenant, db, image, { baseUrl: siteUrlOf(ctx.settings || {}) });
      image = copied.url;
    } catch (e) {
      return back(res, backPath, `이미지 비공개 보관 실패: ${e.message}`, true);
    }
  }
  // 이전 사진 정리 — 비공개 사진은 새 사진이 정해진 뒤에만 지운다. 로컬 /uploads/ 는 새 파일을 올렸을 때만 정리(원본 보존).
  if (isPrivateMediaUrl(prevImage) && prevImage !== image) deletePrivateMediaByUrl(tenant, db, prevImage);
  if (uploadedNewImage && prevImage && prevImage.startsWith('/uploads/') && prevImage !== image) deleteUploadByUrl(tenant, prevImage);

  // v14.19: 대표 사진 칸을 비워 두어도 본문 HTML의 첫 이미지를 대표 사진으로 자동 저장(목록·헤드라인·OG까지 사진 표시)
  if (!image) {
    const autoImg = firstBodyImage(bodyText);
    if (autoImg) image = autoImg;
  }

  const now = nowIso();
  let publishedAt = existing ? existing.published_at : null;
  // v14.67: 기사 작성·수정 화면의 '입력·출력 일시'(published_at_input, 한국시간 datetime-local) 직접 설정.
  //   hidden published_at_orig 와 비교해 사용자가 실제로 바꾼 경우에만 반영한다(건드리지 않으면 초 단위까지 그대로).
  //   빈 값으로 바꾼 것은 '자동' — 아래 v14.66 자동 규칙에 맡긴다. 미래·과거 시각 모두 허용.
  let pubDesignated; // undefined = 이번 저장에서 손대지 않음 · null = 자동(비움) · ISO = 직접 지정
  if (Object.hasOwn(f, 'published_at_input')) {
    const pubAtRaw = str(f.published_at_input, 32);
    const pubAtOrig = str(f.published_at_orig, 32);
    if (pubAtRaw !== pubAtOrig) {
      if (!pubAtRaw) {
        pubDesignated = null;
      } else {
        const parsedPub = kstInputToIso(pubAtRaw);
        if (!parsedPub) return back(res, backPath, '입력·출력 일시 형식이 올바르지 않습니다. (예: 2026-12-31 09:00)', true);
        pubDesignated = parsedPub;
      }
    }
  }
  if (status === 'published') {
    if (pubDesignated) {
      // 직접 지정한 시각이 있으면 그 시각을 출력·입력 시각으로 저장한다.
      publishedAt = pubDesignated;
    } else if (existing && existing.status === 'draft') {
      // v14.66: 등록대기(draft) → 즉시출력 전환은 '최초 입력 시각'(created_at)을 출력 시각으로 쓴다.
      //   v14.67 보완: 초안에 '희망 입력·출력 일시'로 직접 지정해 둔 published_at 이 있으면 그 시각을 존중한다.
      publishedAt = str(existing.published_at, 40) || str(existing.created_at, 40) || now;
    } else if (!publishedAt) {
      publishedAt = now;
    }
    // 그 밖에는 이미 출력(published)된 기사·엠바고 해제 기사의 기존 published_at 유지
  } else if (status === 'embargo') {
    // 엠바고 예약: 해제 시각(embargo_at)이 공개·출력 시각이 된다(v14.66 규칙 유지).
    publishedAt = embargoAt;
  } else if (status === 'draft') {
    // v14.67: 초안은 직접 지정한 희망 시각만 저장한다. 없으면 null(출력 기사에서 내린 경우 기존 출력 시각 비움).
    if (pubDesignated !== undefined) publishedAt = pubDesignated;
    else if (existing && existing.status === 'draft') publishedAt = existing.published_at || null;
    else publishedAt = null;
  } else if (!existing) {
    publishedAt = null;
  }

  // v14.69: 이름만 입력해도 저장 시 '기자'를 자동으로 붙인다(이미 직함·부서로 끝나면 그대로).
  // v14.94: 기자명 저장 통일 — 이름만 입력하면 ' 기자' 자동, 이미 직함/부서로 끝나면 그대로(formatReporterName).
  const reporter = formatReporterName(str(f.reporter, 40));
  const reporterEmail = str(f.reporter_email, 80);
  const aiSummary = normalizeAiSummary(f.ai_summary, 1000);
  const tags = str(f.tags, 300);
  const imageCaption = normalizeQuotes(str(f.image_caption, 200));
  const imageCredit = str(f.image_credit, 80);
  // v14.14: 동영상뉴스 전용 칸 — 유튜브·쇼츠 URL 또는 `<iframe … src="…">` HTML 전체를 받아
  //        저장용 video_url 하나로 정리한다(HTML 태그 자체는 저장·출력하지 않아 XSS 없음).
  const videoFile = body.files && body.files.video;
  if (videoFile && videoFile.data && videoFile.data.length) {
    try {
      const saved = await saveMedia(tenant, videoFile.data, { allowed: ['mp4'] });
      if (existing && existing.video_url && existing.video_url.startsWith('/uploads/')) deleteUploadByUrl(tenant, existing.video_url);
      videoUrl = saved.url;
    } catch (e) {
      return back(res, backPath, `영상 업로드 실패: ${e.message}`, true);
    }
  }
  // 동영상뉴스인데 비율을 고르지 않았으면 입력값(iframe 크기·shorts 주소)으로 자동 판별
  if (articleType === 'video' && videoUrl && !videoOrientation) videoOrientation = videoInputOrientation(videoRaw, videoUrl) || 'wide';
  const isTop = f.is_top === '1' ? 1 : 0;
  const isBreaking = f.is_breaking === '1' ? 1 : 0;
  // v14.14: 노출 위치 — 포토(메인 포토 섹션) · 영상(메인 영상 섹션) 각각 분리 저장
  const isMainPhoto = f.is_main_photo === '1' ? 1 : 0;
  const isMainVideo = f.is_main_video === '1' ? 1 : 0;
  // v14.52: 노출 위치 [✓] 탑뉴스(홈 탑뉴스 카드 앞자리) · 표시 옵션 [✓] 제호 말머리
  const isTopNews = f.is_top_news === '1' ? 1 : 0;
  const bodyPrefix = f.body_prefix === '1' ? 1 : 0;
  // v14.47/14.52: 본문 정렬 4종 — 기본 양쪽(justify) · left · center · right
  const bodyAlignRaw = String(f.body_align ?? '').trim().toLowerCase();
  const bodyAlign = ['justify', 'left', 'center', 'right'].includes(bodyAlignRaw) ? bodyAlignRaw : 'justify';
  // v14.52: 대표 이미지 배치·크기 프리셋 — 빈 값이면 기존 동작 그대로
  const imgAlignRaw = String(f.image_align ?? '').trim().toLowerCase();
  const imageAlign = ['left', 'center', 'right'].includes(imgAlignRaw) ? imgAlignRaw : '';
  const imgWidthRaw = Number(String(f.image_width ?? '').trim() || 0);
  const imageWidth = [160, 200, 320, 450, 550, 600, 100].includes(imgWidthRaw) ? imgWidthRaw : 0;

  let articleId;
  if (existing) {
    db.prepare(`UPDATE articles SET title=?, subtitle=?, body=?, ai_summary=?, tags=?, category_id=?, secondary_category_id=?, region_primary=?, region_secondary=?, reporter=?,  reporter_email=?, status=?, embargo_at=?, published_at=?, updated_at=?, image=?, image_caption=?, image_credit=?, image_align=?, image_width=?, image_alt=?, image_sha256=?, image_input_sha256=?, image_empty_confirmed=0, is_top=?, is_top_news=?, is_breaking=?, is_main_photo=?, is_main_video=?, body_prefix=?, body_align=?, article_type=?, video_url=?, video_orientation=? WHERE id=?`)
      .run(title, subtitle, bodyText, aiSummary, tags, categoryId, secondaryCategoryId, regionPrimary, regionSecondary, reporter, reporterEmail, status, embargoAt, publishedAt, now, image, imageCaption, imageCredit, imageAlign, imageWidth, image===existing.image ? sanitizePlainText(normalizeQuotes(existing.image_alt || '')) : '', image===existing.image ? existing.image_sha256 : '', image===existing.image ? existing.image_input_sha256 : '', isTop, isTopNews, isBreaking, isMainPhoto, isMainVideo, bodyPrefix, bodyAlign, articleType, videoUrl, videoOrientation, id);
    articleId = id;
  } else {
    const info = db.prepare(`INSERT INTO articles (external_id, title, subtitle, body, ai_summary, tags, category_id, secondary_category_id, region_primary, region_secondary, reporter, reporter_email, author_user_id, status, embargo_at, published_at, created_at, updated_at, image, image_caption, image_credit, image_align, image_width, is_top, is_top_news, is_breaking, is_main_photo, is_main_video, body_prefix, body_align, article_type, video_url, video_orientation, views, source)
      VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin')`)
      .run(title, subtitle, bodyText, aiSummary, tags, categoryId, secondaryCategoryId, regionPrimary, regionSecondary, reporter, reporterEmail, Number(user.id) || null, status, embargoAt, publishedAt, now, now, image, imageCaption, imageCredit, imageAlign, imageWidth, isTop, isTopNews, isBreaking, isMainPhoto, isMainVideo, bodyPrefix, bodyAlign, articleType, videoUrl, videoOrientation, initialViews(ctx.settings || getAllSettings(db))); // v14.89: 신규 기사 조회수 시작값(설정 initial_views · 기본 0)
    articleId = Number(info.lastInsertRowid);
  }
  // v15.12: 기사별 워터마크 체크 상태·마지막 합성 기록 저장(article_watermarks)
  {
    let wmApplied = 0;
    let wmAppliedImage = '';
    if (uploadedNewImage) {
      wmApplied = uploadedWatermark ? 1 : 0;
      wmAppliedImage = uploadedWatermark ? image : '';
    } else if (image && existing && image !== existing.image) {
      // 자르기(crop) 결과 등 URL 이 바뀐 경우 — 화면이 알려 준 합성 여부(있으면)를 따르고 없으면 미합성
      wmApplied = String(f.image_watermark_applied ?? '').trim() === '1' ? 1 : 0;
      wmAppliedImage = wmApplied ? image : '';
    } else if (image && existing && image === existing.image) {
      // 대표 사진 그대로 — 이전 기록 유지(같은 사진이 합성본일 때만)
      wmApplied = prevWmRow && Number(prevWmRow.applied) === 1 && prevWmRow.applied_image === image ? 1 : 0;
      wmAppliedImage = wmApplied ? image : '';
    }
    saveArticleWatermark(db, articleId, { apply: wmApply, applied: wmApplied, appliedImage: wmAppliedImage, at: now });
  }
  // v14.57: 기존 기사(author_user_id 없음)는 기자가 편집할 수 없다(관리자 전용) — 작성자 계정 기록 코드 없음.
  // v14.56: 비공개 사진 등록 · 출력(published)이면 공개 경로로 승격한다.
  if (isPrivateMediaUrl(image)) {
    registerPrivateMedia(db, privateMediaName(image), articleId);
    if (status === 'published') {
      try {
        const cur = store.getArticle(db, articleId);
        const promoted = await promoteArticleImage(tenant, db, cur, { baseUrl: siteUrlOf(ctx.settings || {}) });
        if (promoted) image = promoted;
      } catch { /* 승격 실패 시 비공개 주소 유지 — 공개된 기사면 익명 접근도 허용된다 */ }
    }
  }
  // v14.52: 수동 관련기사(related_ids) — 정수 id 만, 중복·자기 자신·없는 기사 제거 후 고른 순서 그대로 저장
  {
    const wanted = store.parseIdList(f.related_ids).filter((rid) => rid !== Number(articleId));
    let clean = [];
    if (wanted.length) {
      const marks = wanted.map(() => '?').join(',');
      const exist = new Set(db.prepare(`SELECT id FROM articles WHERE id IN (${marks})`).all(...wanted).map((r) => Number(r.id)));
      clean = wanted.filter((rid) => exist.has(rid)).slice(0, 30);
    }
    db.prepare('UPDATE articles SET related_ids = ? WHERE id = ?').run(clean.join(','), articleId);
  }
  // `헤드라인 톱기사`는 여러 기사를 동시에 체크할 수 있다 — 체크된 기사들이 최신순으로 1→2→3→4위로 자동 배치된다.
  // (새 톱기사를 체크하면 기존 톱기사가 최신순으로 가운데 카드로 밀려 내려온다.)

  // v14.51: 기사 저장 → 홈 캐시 즉시 무효화
  clearHomeCache(tenant && tenant.slug);
  // v14.85: 뉴스랭키 전송 — 공개 기사면 new/update, 비공개로 내려졌으면 delete(응답은 막지 않음)
  notifyArticleChanged(ctx, articleId);
  const msg = existing ? '기사가 수정 저장되었습니다.' : (status === 'embargo' ? '엠바고 예약 기사가 저장되었습니다. 지정한 시각에 자동 공개됩니다.' : status === 'draft' ? '기사가 출력대기로 저장되었습니다.' : '기사가 출력되었습니다.');
  // v14.89: 저장하면 등록·수정 화면에 머물지 않고 결과 화면으로 보낸다(바로 확인).
  //   · 출력된 기사(published)      → 독자가 보는 기사 화면 /article/:id
  //   · 출력대기·미래 엠바고 기사     → 독자 화면 그대로의 미리보기 /admin/articles/:id/preview (상단 [수정] [바로 출력] [목록] 바)
  //   · 검증 오류는 위에서 back(res, backPath, …, true)로 편집 화면에 그대로 머문다.
  const landedPath = status === 'published' ? `/article/${articleId}` : `/admin/articles/${articleId}/preview`;
  return redirect(res, landedPath);
}

export async function articleDelete(ctx, id) {
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  if (!checkCsrf(ctx.user, body.fields)) return back(ctx.res, '/admin/articles', '보안 토큰이 확인되지 않았습니다.', true);
  // v14.55: 기사 삭제는 출력 여부와 무관하게 관리자·본사 전용 (기자·일반독자 403)
  if (!canDeleteArticle(ctx.user)) return forbidden(ctx.res);
  const a = store.getArticle(ctx.db, id);
  if (!a) return back(ctx.res, '/admin/articles', '기사를 찾을 수 없습니다.', true);
  ctx.db.prepare('DELETE FROM articles WHERE id = ?').run(id);
  if (a.image && a.image.startsWith('/uploads/')) deleteUploadByUrl(ctx.tenant, a.image);
  if (isPrivateMediaUrl(a.image)) deletePrivateMediaByUrl(ctx.tenant, ctx.db, a.image);
  deleteArticleWatermark(ctx.db, id); // v15.12: 기사 삭제 → 워터마크 기록도 정리
  if (a.video_url && a.video_url.startsWith('/uploads/')) deleteUploadByUrl(ctx.tenant, a.video_url);
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 기사 삭제 → 홈 캐시 즉시 무효화
  // v14.85: 뉴스랭키에 보낸 적 있는 기사면 delete 전송
  notifyArticleChanged(ctx, id);
  return back(ctx.res, '/admin/articles', `기사 #${id}을(를) 삭제했습니다.`);
}

// v14.34: 기사 관리 일괄 작업 — 선택 기사 일괄 삭제 · 카테고리 이동 · 상태 전환(즉시출력/등록대기)
export async function articlesBulk(ctx) {
  const { req, res, tenant, db, user } = ctx;
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 256 * 1024);
  if (body.error) return back(res, '/admin/articles', '요청을 처리할 수 없습니다.', true);
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return back(res, '/admin/articles', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  // v14.55: 일괄 삭제·이동·상태 전환(즉시출력 포함)은 관리자·본사 전용
  if (!canPublishArticle(user)) return forbidden(res);
  const backRaw = String(f.back || '');
  const dest = backRaw.startsWith('/admin/articles') ? backRaw : '/admin/articles';
  const action = str(f.action, 30);
  const ids = [...new Set(String(f.ids || '').split(',').map((s) => Number(String(s).trim())).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 2000);
  if (!ids.length) return back(res, dest, '일괄 작업할 기사를 먼저 선택해 주세요.', true);
  const marks = ids.map(() => '?').join(',');
  const now = nowIso();
  if (action === 'delete') {
    const rows = db.prepare(`SELECT id, image, video_url FROM articles WHERE id IN (${marks})`).all(...ids);
    if (!rows.length) return back(res, dest, '선택한 기사를 찾을 수 없습니다.', true);
    db.prepare(`DELETE FROM articles WHERE id IN (${marks})`).run(...ids);
    for (const a of rows) {
      if (a.image && a.image.startsWith('/uploads/')) deleteUploadByUrl(tenant, a.image);
      if (isPrivateMediaUrl(a.image)) deletePrivateMediaByUrl(tenant, db, a.image);
      deleteArticleWatermark(db, a.id); // v15.12
      if (a.video_url && a.video_url.startsWith('/uploads/')) deleteUploadByUrl(tenant, a.video_url);
    }
    clearHomeCache(tenant && tenant.slug); // v14.51: 일괄 삭제 → 홈 캐시 즉시 무효화
    // v14.85: 뉴스랭키에 보낸 적 있는 기사들은 delete 전송
    for (const a of rows) notifyArticleChanged(ctx, a.id);
    return back(res, dest, `선택한 기사 ${rows.length}건을 삭제했습니다.`);
  }
  if (action === 'move') {
    // v14.84: 섹션 변경(1차/2차) — 2차 섹션(category_id)을 골랐으면 그 섹션으로, 비우고 1차 섹션(category_parent)만 골랐으면 1차 섹션으로 이동한다.
    const rawCat = String(f.category_id ?? '').trim();
    const rawParent = String(f.category_parent ?? '').trim();
    const rawPick = rawCat || rawParent;
    let categoryId = rawPick ? Number(rawPick) : null;
    if (categoryId && !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) categoryId = null;
    if (rawPick && !categoryId) return back(res, dest, '이동할 카테고리를 찾을 수 없습니다.', true);
    const info = db.prepare(`UPDATE articles SET category_id = ?, image_empty_confirmed=0, updated_at = ? WHERE id IN (${marks})`).run(categoryId, now, ...ids);
    const catName = categoryId ? (db.prepare('SELECT name FROM categories WHERE id = ?').get(categoryId) || {}).name : '미분류';
    clearHomeCache(tenant && tenant.slug); // v14.51: 일괄 카테고리 이동 → 홈 캐시 즉시 무효화
    return back(res, dest, `선택한 기사 ${Number(info.changes) || 0}건을 ‘${catName}’(으)로 이동했습니다.`);
  }
  // v14.84: 헤드라인 출력/제거 — 기존 is_top (넷프로 기사관리 장점 흡수)
  // v14.91: 지역 변경 — 선택 기사의 지역/하위분류를 일괄 적용하고, 같은 이름의 지역 카테고리가 있으면
  //   secondary_category_id 에도 동기화한다(비어 있거나 지역 카테고리였던 값만 교체 · 일반 2차 카테고리는 보존).
  if (action === 'region') {
    const checked = validateRegion(f.region_primary, f.region_secondary);
    if (!checked.ok) return back(res, dest, checked.error, true);
    if (!checked.regionPrimary) return back(res, dest, '변경할 지역을 선택해 주세요.', true);
    const categories = Array.isArray(ctx.categories) ? ctx.categories : [];
    const target = findRegionCategoryId(categories, checked.regionPrimary, checked.regionSecondary);
    const label = checked.regionSecondary ? `${checked.regionPrimary} › ${checked.regionSecondary}` : checked.regionPrimary;
    let info;
    if (target != null) {
      // 덮어써도 되는 기존 값 = 비어 있음(NULL) 또는 지역 카테고리(지역 자동연동으로 들어갔던 값).
      const regionCatIds = [...new Set(categories.filter((c) => c && isRegionCategoryName(c.name)).map((c) => Number(c.id)).filter((n) => Number.isInteger(n) && n > 0))];
      const inRegionCats = regionCatIds.length ? ` OR secondary_category_id IN (${regionCatIds.map(() => '?').join(',')})` : '';
      info = db.prepare(`UPDATE articles SET region_primary = ?, region_secondary = ?, secondary_category_id = CASE WHEN secondary_category_id IS NULL${inRegionCats} THEN ? ELSE secondary_category_id END, updated_at = ? WHERE id IN (${marks})`)
        .run(checked.regionPrimary, checked.regionSecondary, ...regionCatIds, target, now, ...ids);
    } else {
      info = db.prepare(`UPDATE articles SET region_primary = ?, region_secondary = ?, updated_at = ? WHERE id IN (${marks})`)
        .run(checked.regionPrimary, checked.regionSecondary, now, ...ids);
    }
    const catName = target != null ? (db.prepare('SELECT name FROM categories WHERE id = ?').get(target) || {}).name : '';
    clearHomeCache(tenant && tenant.slug);
    const done = Number(info.changes) || 0;
    return back(res, dest, catName
      ? `선택한 기사 ${done}건을 ‘${label}’(으)로 변경하고 지역 카테고리 ‘${catName}’에도 함께 노출했습니다.`
      : `선택한 기사 ${done}건을 ‘${label}’(으)로 변경했습니다.`);
  }
  if (action === 'headline:on' || action === 'headline:off') {
    const on = action === 'headline:on' ? 1 : 0;
    const info = db.prepare(`UPDATE articles SET is_top = ?, updated_at = ? WHERE id IN (${marks})`).run(on, now, ...ids);
    clearHomeCache(tenant && tenant.slug);
    return back(res, dest, on
      ? `선택한 기사 ${Number(info.changes) || 0}건을 헤드라인으로 출력했습니다.`
      : `선택한 기사 ${Number(info.changes) || 0}건의 헤드라인 출력을 해제했습니다.`);
  }
  // v14.84: 출력위치 — 탑뉴스·속보·메인 포토·메인 영상 중 하나로 지정하거나 ‘출력위치 해제(none)’로 모두 해제한다. 헤드라인(is_top)은 별도 버튼.
  if (action === 'position') {
    const pos = str(f.position, 20);
    const POS_COLS = { top: '탑뉴스', breaking: '속보', photo: '메인 포토', video: '메인 영상', none: '출력위치 해제' };
    if (!Object.prototype.hasOwnProperty.call(POS_COLS, pos)) return back(res, dest, '출력위치를 선택해 주세요.', true);
    const setSql = `is_top_news=${pos === 'top' ? 1 : 0}, is_breaking=${pos === 'breaking' ? 1 : 0}, is_main_photo=${pos === 'photo' ? 1 : 0}, is_main_video=${pos === 'video' ? 1 : 0}`;
    const info = db.prepare(`UPDATE articles SET ${setSql}, updated_at = ? WHERE id IN (${marks})`).run(now, ...ids);
    clearHomeCache(tenant && tenant.slug);
    return back(res, dest, `선택한 기사 ${Number(info.changes) || 0}건의 출력위치를 ‘${POS_COLS[pos]}’(으)로 설정했습니다.`);
  }
  if (action === 'status:published' || action === 'status:draft') {
    const target = action === 'status:published' ? 'published' : 'draft';
    let changes = 0;
    if (target === 'published') {
      // v14.69: 미래 엠바고 안전 가드 — 엠바고 해제 시각이 아직 오지 않은 기사(초안의 희망 엠바고 포함)는
      //   일괄 즉시출력에서 제외한다(상태 유지 · 비공개 사진 승격 없음). 해제 시각이 지난 기사와 초안은 그대로 출력한다.
      const nowMs = Date.now();
      const cand = db.prepare(`SELECT id, status, embargo_at FROM articles WHERE id IN (${marks})`).all(...ids);
      const blocked = new Set(cand.filter((r) => r.status !== 'published' && r.embargo_at && Number.isFinite(Date.parse(String(r.embargo_at))) && Date.parse(String(r.embargo_at)) > nowMs).map((r) => Number(r.id)));
      const allowed = ids.filter((aid) => !blocked.has(aid));
      if (!allowed.length) return back(res, dest, '엠바고 해제 시각 전에는 출력할 수 없습니다. 해제 시각을 지우거나 엠바고 해제 후 출력하세요.', true);
      const amarks = allowed.map(() => '?').join(',');
      // v14.66: 일괄 즉시출력 — 엠바고 해제는 embargo_at 유지 · 등록대기는 '최초 입력 시각'(created_at)으로 출력 · 이미 출력된 기사는 published_at 유지
      // v14.67: 초안에 '희망 입력·출력 일시'로 직접 지정해 둔 published_at 이 있으면 그 시각을 그대로 존중한다.
      changes = Number(db.prepare(`UPDATE articles SET status='published', image_empty_confirmed=0, embargo_at=NULL, published_at = CASE WHEN status = 'embargo' AND embargo_at IS NOT NULL THEN embargo_at WHEN published_at IS NULL OR published_at = '' THEN COALESCE(NULLIF(created_at,''), ?) ELSE published_at END, updated_at = ? WHERE id IN (${amarks})`).run(now, now, ...allowed).changes) || 0;
      // v14.56: 즉시출력으로 바뀐 기사에 비공개 사진이 남아 있으면 공개 경로로 승격한다.
      try {
        const rows = db.prepare(`SELECT id, image FROM articles WHERE id IN (${amarks})`).all(...allowed);
        for (const r of rows) if (isPrivateMediaUrl(r.image)) await promoteArticleImage(tenant, db, r, { baseUrl: siteUrlOf(ctx.settings || {}) });
      } catch { /* ignore */ }
      clearHomeCache(tenant && tenant.slug); // v14.51: 일괄 상태 전환 → 홈 캐시 즉시 무효화
      // v14.85: 뉴스랭키 전송 — 공개된 기사 new/update
      for (const aid of allowed) notifyArticleChanged(ctx, aid);
      if (blocked.size) return back(res, dest, `선택한 기사 ${changes}건을 출력했습니다. 엠바고 해제 시각 전인 ${blocked.size}건은 출력하지 않았습니다.`);
      return back(res, dest, `선택한 기사 ${changes}건을 출력했습니다.`);
    } else {
      // v14.67: 일괄 등록대기 — 내려도 기존 출력 시각(published_at)은 비운다(다시 출력하면 '최초 입력 시각' 또는 새 지정 시각).
      changes = Number(db.prepare(`UPDATE articles SET status='draft', image_empty_confirmed=0, embargo_at=NULL, published_at=NULL, updated_at = ? WHERE id IN (${marks})`).run(now, ...ids).changes) || 0;
      clearHomeCache(tenant && tenant.slug); // v14.51: 일괄 상태 전환 → 홈 캐시 즉시 무효화
      // v14.85: 뉴스랭키에 보낸 적 있는 기사들은 delete 전송
      for (const aid of ids) notifyArticleChanged(ctx, aid);
      return back(res, dest, `선택한 기사 ${changes}건을 출력대기로 전환했습니다.`);
    }
  }
  return back(res, dest, '알 수 없는 일괄 작업입니다.', true);
}

/* ---------------------------------- v14.52: 관리자 API — 관련기사 찾기 · AI 원문 파일 추출 -------------------------------- */

/** GET /admin/api/articles/search?q=제목 또는 ID&exclude=현재기사id — 관련기사 붙이기용 전체 상태 기사 검색(최대 20건) */
export function adminArticleSearch(ctx) {
  if (!canAccessAdmin(ctx.user)) return sendJson(ctx.res, 403, { ok: false, error: 'forbidden' });
  if (!isSameOrigin(ctx.req) && ctx.req.headers && ctx.req.headers['sec-fetch-site'] === 'cross-site') return sendJson(ctx.res, 403, { ok: false, error: 'forbidden' });
  const q = str(ctx.query.get('q'), 80);
  const ex = Number(ctx.query.get('exclude') || 0) || null;
  const rows = q ? store.searchAdminArticles(ctx.db, q, { excludeId: ex, limit: 20 }) : [];
  return sendJson(ctx.res, 200, {
    ok: true, q, count: rows.length,
    items: rows.map((r) => ({
      id: Number(r.id), title: r.title, status: r.status,
      published_at: r.published_at || r.created_at || '',
      category_name: r.category_name || '', parent_category_name: r.parent_category_name || '',
      reporter: r.reporter || '',
    })),
  });
}

/**
 * GET /admin/api/related-recent — v14.95 AI 기사 작성용 ‘자사 최근 연관 기사 찾기’ (관리자·기자 전용 JSON).
 *  · q(또는 text): 원문·제목·메모에서 핵심 키워드(2자 이상 한글·영문 · 최대 5개) 자동 추출 · exclude_id 자기 자신 제외.
 *  · days: 90(기본) · 180 · 365 · all — all 도 제목·부제 매칭 + 발행 최신순 + 1.5초 시간 예산(본문 스캔 없음) · 최대 8건.
 */
export function adminRelatedRecent(ctx) {
  const { res, user, db } = ctx;
  if (!user || !canAccessAdmin(user)) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: '로그인이 필요합니다.' });
  if (!isSameOrigin(ctx.req) && ctx.req.headers && ctx.req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'forbidden' });
  const q = String(ctx.query.get('q') || ctx.query.get('text') || '').slice(0, 4000);
  const excludeId = Number(ctx.query.get('exclude_id') || ctx.query.get('exclude') || 0) || null;
  const days = store.normalizeRecentDays(ctx.query.get('days'));
  const r = store.recentRelatedArticles(db, { q, excludeId, days, now: ctx.now });
  return sendJson(res, 200, {
    ok: true, days: r.days, keywords: r.keywords, count: r.items.length,
    items: r.items, scanned: r.scanned, truncated: r.truncated, ms: r.ms,
  });
}

/**
 * POST /admin/api/articles/related-suggest — v14.68 관련기사 자동 추천(관리자 전용 JSON).
 *  · JSON 본문 { exclude, title, subtitle, tags, body, selected } · 헤더 X-CSRF-Token 또는 _csrf 필수.
 *  · 지명·기관·상투어를 뺀 본문 핵심어로 FTS5 bm25 랭킹 → 발행(published) 기사 후보 최대 15건(최대 20).
 */
export async function adminArticleSuggest(ctx) {
  const { req, res, user, db } = ctx;
  if (!canAccessAdmin(user)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: '접근 권한이 없습니다.' });
  if (!isSameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: '허용되지 않은 요청입니다.' });
  let parsed;
  try { parsed = await parseRequest(req, 512 * 1024); } catch (e) { return sendJson(res, (e && e.status) === 413 ? 413 : 400, { ok: false, error: 'bad_request', message: '요청을 읽을 수 없습니다.' }); }
  const f = (parsed && parsed.fields) || {};
  const csrf = String((req.headers && req.headers['x-csrf-token']) || f._csrf || '').trim();
  if (!checkCsrf(user, { _csrf: csrf })) return sendJson(res, 403, { ok: false, error: 'csrf', message: '보안 토큰이 확인되지 않았습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.' });
  const excludeId = Number(f.exclude || 0) || null;
  const selected = store.parseIdList(f.selected || '');
  const limit = Math.max(1, Math.min(20, parseInt(f.limit || '15', 10) || 15));
  const r = store.suggestRelatedArticles(db, {
    excludeId, excludeIds: selected, limit,
    title: str(f.title, 300), subtitle: str(f.subtitle, 400), tags: str(f.tags, 300), body: String(f.body || '').slice(0, 20000),
  });
  return sendJson(res, 200, { ok: true, keywords: r.keywords, count: r.items.length, items: r.items });
}

const AI_EXTRACT_MAX_TOTAL = 60 * 1024 * 1024;

/**
 * POST /admin/api/ai-extract-text — 관리자 ‘AI 기사 자동 작성’ 파일·폴더 불러오기.
 *  · multipart/form-data (files[] 여러 개 — 폴더 선택 시 상대경로가 filename 에 들어온다) · 헤더 X-CSRF-Token 또는 _csrf.
 *  · 문서(txt·md·csv·hwpx·hwp·docx·pdf·zip)는 서버에서 텍스트를 뽑고, 녹음파일은 설정된 전사 API(OPENAI/GEMINI 키)가 있을 때만 전사한다.
 *  · 전사 키가 없으면 가짜로 성공시키지 않고 정직한 안내 메시지를 돌려준다. AI 기사 작성 한도는 차감하지 않는다.
 */
export async function adminAiExtract(ctx) {
  const { req, res, user } = ctx;
  if (!user) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: '로그인이 필요합니다. 다시 로그인한 뒤 시도해 주세요.' });
  if (!canAccessAdmin(user)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: '접근 권한이 없습니다.' });
  if (!isSameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: '허용되지 않은 요청입니다.' });
  const body = await readForm(ctx, AI_EXTRACT_MAX_TOTAL + 1024 * 1024);
  if (body.error) {
    const tooBig = body.error && body.error.status === 413;
    return sendJson(res, tooBig ? 413 : 400, { ok: false, error: tooBig ? 'too_large' : 'bad_request', message: tooBig ? '한 번에 불러오는 파일이 너무 큽니다. (최대 60MB)' : '파일을 읽을 수 없습니다.' });
  }
  const f = body.fields || {};
  const csrf = String((req.headers && req.headers['x-csrf-token']) || f._csrf || '').trim();
  if (!checkCsrf(user, { _csrf: csrf })) return sendJson(res, 403, { ok: false, error: 'csrf', message: '보안 토큰이 확인되지 않았습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.' });

  const files = (body.fileList || []).filter((x) => x && x.data && x.data.length != null).slice(0, 60);
  if (!files.length) return sendJson(res, 400, { ok: false, error: 'no_files', message: '불러올 파일을 선택해 주세요.' });

  const voiceReady = transcriptionConfigured(process.env);
  const items = [];
  let totalChars = 0;
  let skippedImages = 0;
  for (const fl of files) {
    const rel = String(fl.filename || fl.name || '').replace(/\\/g, '/').slice(0, 300);
    const base = docBaseName(rel) || rel || '파일';
    const ext = extOf(rel);
    const size = fl.data.length;
    if (size === 0) { items.push({ name: rel || base, base, size, kind: 'empty', ok: false, message: `${base}: 빈 파일입니다.` }); continue; }
    if (/^image\//i.test(fl.contentType || '') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tif', 'tiff'].includes(ext)) {
      skippedImages += 1;
      items.push({ name: rel || base, base, size, kind: 'image', ok: false, skipped: true, message: `${base}: 이미지 파일은 건너뜁니다. (대표 사진·사진방에서 따로 고르세요)` });
      continue;
    }
    if (AUDIO_EXTS.has(ext) || /^audio\//i.test(fl.contentType || '')) {
      if (!voiceReady) {
        items.push({ name: rel || base, base, size, kind: 'audio', ok: false, audio: true, message: `${base}: 이 사이트 서버에는 음성 전사 API 키가 아직 연결되지 않아 녹음파일 자동 전사를 사용할 수 없습니다.` });
        continue;
      }
      if (size > AUDIO_TRANSCRIBE_MAX_BYTES) {
        items.push({ name: rel || base, base, size, kind: 'audio', ok: false, audio: true, message: `${base}: 녹음파일은 최대 ${Math.floor(AUDIO_TRANSCRIBE_MAX_BYTES / (1024 * 1024))}MB까지 전사할 수 있습니다.` });
        continue;
      }
      const tr = await transcribeAudio({ data: fl.data, filename: base, ext, env: process.env });
      if (!tr.ok) {
        items.push({ name: rel || base, base, size, kind: 'audio', ok: false, audio: true, message: `${base}: ${tr.message || '녹음파일 전사에 실패했습니다.'}` });
        continue;
      }
      const text = String(tr.text || '').trim();
      totalChars += text.length;
      items.push({ name: rel || base, base, size, kind: 'audio', ok: true, chars: text.length, text, provider: tr.provider, model: tr.model, message: `${base}: 🎙 녹음파일 전사 완료 (${tr.provider})` });
      continue;
    }
    if (ext === 'zip') {
      try {
        const list = extractZipDocuments({ name: base, data: fl.data });
        let got = 0;
        for (const z of list.slice(0, 15)) {
          if (z.ok) { got += 1; totalChars += z.chars || 0; items.push({ name: `${base} › ${z.name}`, base: z.name, size: 0, kind: z.kind || extOf(z.name), ok: true, chars: z.chars, text: z.text, message: `${base} › ${z.name}: ${(z.chars || 0).toLocaleString('ko-KR')}자 추출됨` }); }
          else items.push({ name: `${base} › ${z.name}`, base: z.name, size: 0, kind: z.kind || extOf(z.name), ok: false, message: `${base} › ${z.message || z.name + ': 추출 실패'}` });
        }
        if (!list.length) items.push({ name: rel || base, base, size, kind: 'zip', ok: false, message: `${base}: 압축 안에 지원 문서(txt·hwpx·hwp·docx·pdf)가 없습니다.` });
      } catch (e) {
        items.push({ name: rel || base, base, size, kind: 'zip', ok: false, message: `${base}: ZIP 압축을 읽지 못했습니다.` });
      }
      continue;
    }
    if (!DOC_EXTS.has(ext)) {
      items.push({ name: rel || base, base, size, kind: ext || 'unknown', ok: false, message: `${base}: 지원하지 않는 형식(${ext ? '.' + ext : '확장자 없음'})입니다.` });
      continue;
    }
    if (size > 25 * 1024 * 1024) {
      items.push({ name: rel || base, base, size, kind: ext, ok: false, message: `${base}: 파일이 너무 큽니다. (문서 최대 25MB)` });
      continue;
    }
    const r = extractDocument({ name: rel, data: fl.data, contentType: fl.contentType || '' });
    if (r.ok) {
      totalChars += r.chars || 0;
      items.push({ name: rel || base, base, size, kind: r.kind, ok: true, chars: r.chars, text: r.text, message: `${base} · ${(r.chars || 0).toLocaleString('ko-KR')}자 추출됨` });
    } else {
      items.push({ name: rel || base, base, size, kind: r.kind || ext, ok: false, message: r.message || `${base}: 텍스트를 추출하지 못했습니다.` });
    }
  }
  const okCount = items.filter((x) => x.ok).length;
  return sendJson(res, 200, {
    ok: okCount > 0, count: items.length, okCount, failCount: items.length - okCount, skippedImages, totalChars,
    voiceReady, sourceMaxChars: 20000,
    items: items.map((x) => ({ ...x, name: x.name })),
    message: okCount ? undefined : '선택한 파일에서 원문 텍스트를 얻지 못했습니다.',
  });
}

/* ---------------------------------- v14.43 📷 사진방(미디어 보관함) ---------------------------------- */

const MEDIA_PAGE_SIZE = 24;

function uploadBaseName(filename) {
  const base = String(filename || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim();
  return base.slice(0, 100);
}

/** GET /admin/media — 사진방 목록(분류 필터 + 검색 + 최신순 카드) */
export function mediaGet(ctx) {
  if (!isAdminRole(ctx.user)) return forbidden(ctx.res);
  const settings = getAllSettings(ctx.db);
  const categoryRaw = str(ctx.query.get('category'), 30);
  const category = MEDIA_CATEGORIES.includes(categoryRaw) ? categoryRaw : '';
  const q = str(ctx.query.get('q'), 80);
  const page = Math.max(1, parseInt(ctx.query.get('page') || '1', 10) || 1);
  const { rows, total } = listMedia(ctx.db, { category, q, order: 'recent', limit: MEDIA_PAGE_SIZE, offset: (page - 1) * MEDIA_PAGE_SIZE });
  const totalPages = Math.max(1, Math.ceil(total / MEDIA_PAGE_SIZE));
  const allTotal = Number((ctx.db.prepare('SELECT COUNT(*) AS n FROM media_library').get() || {}).n || 0);
  const html = mediaPage({
    settings, user: ctx.user, csrf: ctx.user.token, rows, total, allTotal, page, totalPages,
    category, q, categories: MEDIA_CATEGORIES, query: ctx.query,
  });
  sendHtml(ctx.res, 200, html);
}

/** v14.47: GET /admin/image-proxy?url=… — 관리자 전용 same-origin 이미지 프록시.
 *  자르기 모달이 R2(media.onjo.kr) 등 외부 이미지를 CORS 없이 불러오도록 서버가 대신 받아 준다.
 *  보안: 관리자 세션 필수 · http/https만 · 사설/루프백/링크로컬/.internal 차단(DNS 포함) · 리다이렉트 재검사 · image/* 만 · 최대 15MB. */
// v14.58: isPrivateIp · hostLooksBlocked · hostResolvesPublic 은 src/uploads.mjs 로 합쳐 비공개 사진 복사와 같은 SSRF 검증을 쓴다.
export async function imageProxy(ctx) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  const { res, query } = ctx;
  if (!ctx.user) return sendJson(res, 401, { ok: false, message: '로그인이 필요합니다.' });
  const raw = String((query && query.get && query.get('url')) || '').trim();
  let current = null;
  try { current = new URL(raw); } catch { return sendJson(res, 400, { ok: false, message: '이미지 주소가 올바르지 않습니다.' }); }
  if (!/^https?:$/.test(current.protocol)) return sendJson(res, 403, { ok: false, message: '허용되지 않은 주소입니다.' });
  // v14.56: 다른 고객사의 media 경로(tenants/<other>/…)는 대리 요청할 수 없다.
  if (foreignTenantId(ctx.tenant, current.href)) return sendJson(res, 403, { ok: false, message: '다른 고객사의 미디어는 불러올 수 없습니다.' });
  const MAX_BYTES = 15 * 1024 * 1024;
  try {
    for (let hop = 0; hop <= 3; hop += 1) {
      if (!(await hostResolvesPublic(current))) return sendJson(res, 403, { ok: false, message: '이 주소의 이미지는 보안상 불러올 수 없습니다.' });
      const r = await fetch(current.href, { redirect: 'manual', headers: { 'User-Agent': 'onjo-cms-image-proxy' } });
      if ([301, 302, 303, 307, 308].includes(r.status)) {
        const loc = r.headers.get('location');
        if (!loc || hop === 3) return sendJson(res, 502, { ok: false, message: '이미지를 불러오지 못했습니다.' });
        let next = null;
        try { next = new URL(loc, current); } catch { return sendJson(res, 403, { ok: false, message: '허용되지 않은 주소입니다.' }); }
        if (!/^https?:$/.test(next.protocol)) return sendJson(res, 403, { ok: false, message: '허용되지 않은 주소입니다.' });
        current = next;
        continue;
      }
      if (!r.ok) return sendJson(res, 502, { ok: false, message: '이미지를 불러오지 못했습니다.' });
      const ct = String(r.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) return sendJson(res, 415, { ok: false, message: '이미지 파일이 아닙니다.' });
      const len = Number(r.headers.get('content-length') || 0);
      if (len && len > MAX_BYTES) return sendJson(res, 413, { ok: false, message: '이미지가 너무 큽니다. (최대 15MB)' });
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_BYTES) return sendJson(res, 413, { ok: false, message: '이미지가 너무 큽니다. (최대 15MB)' });
      res.writeHead(200, { 'Content-Type': ct, 'Content-Length': String(buf.length), 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' });
      res.end(buf);
      return;
    }
    return sendJson(res, 502, { ok: false, message: '이미지를 불러오지 못했습니다.' });
  } catch {
    return sendJson(res, 502, { ok: false, message: '이미지를 불러오지 못했습니다.' });
  }
}

/** v14.47: POST /admin/image-crop — 기사 대표 이미지 ‘위·아래·왼쪽·오른쪽 자르기’ 결과를 기존 업로드(R2/WebP) 파이프라인으로 저장하고 URL을 돌려준다. */
export async function imageCropUpload(ctx) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  const { req, res, tenant, user } = ctx;
  if (!isSameOrigin(req)) return sendJson(res, 403, { ok: false, message: 'Forbidden' });
  const body = await readForm(ctx, 25 * 1024 * 1024);
  if (body.error) return sendJson(res, body.error.status === 413 ? 413 : 400, { ok: false, message: body.error.status === 413 ? '이미지가 너무 큽니다. (최대 20MB)' : '요청을 처리할 수 없습니다.' });
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return sendJson(res, 403, { ok: false, message: '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.' });
  const file = (body.files && (body.files.image || body.files.file)) || (body.fileList || []).find((x) => x.name === 'image' || x.name === 'file');
  if (!file || !file.data || !file.data.length) return sendJson(res, 400, { ok: false, message: '자른 이미지가 없습니다.' });
  // v15.12: 자른 사진에도 기사별 체크(apply_watermark)에 따라 워터마크 합성 — 이미 워터마크가 있는 원본을 다시 자른 경우는 제외(이중 합성 방지)
  const cropSiteWm = watermarkFromSettings(ctx.settings || getAllSettings(ctx.db));
  const cropWmApply = Object.hasOwn(f, 'apply_watermark') ? String(f.apply_watermark) === '1' : cropSiteWm.enabled;
  let cropSkipWm = String(f.skip_watermark || '') === '1';
  if (!cropSkipWm && cropWmApply && f.article_id) {
    const wmRow = getArticleWatermark(ctx.db, f.article_id);
    const srcUrl = String(f.source_url || '').trim();
    if (wmRow && Number(wmRow.applied) === 1 && wmRow.applied_image && srcUrl && wmRow.applied_image === srcUrl) cropSkipWm = true;
  }
  const cropWmConfig = cropWmApply && !cropSkipWm ? cropSiteWm : null;
  try {
    // v14.56: 자르기 결과는 편집 중인 기사의 사진 — 상태 값이 등록대기·엠바고면 비공개로 보관하고(저장 시 출력이면 공개로 승격),
    //         상태 값이 없거나 출력이면 기존처럼 공개 경로에 올린다.
    const cropStatus = String(f.status || '').trim().toLowerCase();
    const cropVisibility = ['draft', 'embargo'].includes(cropStatus) ? 'private' : 'public';
    const saved = await saveMedia(tenant, file.data, { allowed: IMAGE_EXTS, articlePhoto: true, visibility: cropVisibility, baseUrl: siteUrlOf(ctx.settings || {}), watermark: cropWmConfig });
    if (saved.visibility === 'private' && saved.privateName) registerPrivateMedia(ctx.db, saved.privateName, null);
    return sendJson(res, 200, { ok: true, url: saved.url, width: saved.width || 0, height: saved.height || 0, storage: saved.storage || '', visibility: saved.visibility || 'public', watermark: saved.watermark === true });
  } catch (e) {
    return sendJson(res, e.status || 400, { ok: false, message: e && e.message ? e.message : '이미지를 저장하지 못했습니다.' });
  }
}

/** v14.98: POST /admin/api/body-image — 본문 커서 위치에 넣을 사진 여러 장 업로드(기자·관리자·본사).
 *  · multipart 파일 이름 files(여러 장)·file·image(한 장) · 허용 JPG/PNG/GIF/WebP · 최대 20장(한 번에 80MB)
 *  · 기사 사진과 같은 기준(articlePhoto) — EXIF 정방향 + 가로 800px·세로 1000px 이내 WebP 자동 압축
 *  · 저장: 테넌트 R2(tenants/<slug>/uploads/YYYY/MM/) 또는 로컬 uploads/ — 응답 items: [{url, width, height, sha256}]
 *  · 비로그인 401 · 일반독자 403 · CSRF 확인(server.mjs 라우팅 가드 + 여기서도 재확인). */
export async function bodyImageUpload(ctx) {
  const { req, res, tenant, user } = ctx;
  if (!user) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: '로그인이 필요합니다.' });
  if (!canCreateArticle(user)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: '권한이 없습니다.' });
  if (!isSameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: 'Forbidden' });
  const body = await readForm(ctx, 80 * 1024 * 1024);
  if (body.error) return sendJson(res, body.error.status === 413 ? 413 : 400, { ok: false, message: body.error.status === 413 ? '사진 용량이 너무 큽니다. (한 번에 최대 80MB)' : '요청을 처리할 수 없습니다.' });
  const f = body.fields || {};
  const csrfGiven = String(f._csrf || (req.headers && (req.headers['x-csrf-token'] || req.headers['x-csrf_token'])) || '');
  if (!checkCsrf(user, { _csrf: csrfGiven })) return sendJson(res, 403, { ok: false, error: 'csrf', message: '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.' });
  let list = (body.fileList || []).filter((x) => ['files', 'file', 'image'].includes(x.name) && x.data && x.data.length);
  if (!list.length) {
    const single = body.files && (body.files.files || body.files.file || body.files.image);
    if (single && single.data && single.data.length) list.push(single);
  }
  list = list.slice(0, 20);
  if (!list.length) return sendJson(res, 400, { ok: false, message: '올릴 사진 파일을 선택해 주세요.' });
  // v15.12: 본문 사진도 기사별 체크(apply_watermark)에 따라 워터마크 합성 — 값이 없으면 사이트 전체 기본 설정
  const bodyWm = watermarkFromSettings(ctx.settings || getAllSettings(ctx.db));
  const bodyWmApply = Object.hasOwn(f, 'apply_watermark') ? String(f.apply_watermark) === '1' : bodyWm.enabled;
  const bodyWmConfig = bodyWmApply ? bodyWm : null;
  const items = [];
  const failed = [];
  for (const file of list) {
    try {
      const saved = await saveMedia(tenant, file.data, { allowed: IMAGE_EXTS, articlePhoto: true, watermark: bodyWmConfig });
      items.push({ url: saved.url, width: Number(saved.width) || 0, height: Number(saved.height) || 0, sha256: saved.sha256 || '', watermark: saved.watermark === true });
    } catch (e) {
      failed.push({ name: String(file.filename || '').slice(0, 120), message: e && e.message ? e.message : '업로드 실패' });
    }
  }
  if (!items.length) return sendJson(res, 400, { ok: false, message: failed[0] ? `사진 업로드 실패: ${failed[0].message}` : '사진 업로드 실패', failed });
  return sendJson(res, 200, { ok: true, items, failed });
}

/** POST /admin/media/upload — 파일 여러 장(또는 한 장)을 기존 R2/WebP 업로드 파이프라인으로 저장하고 사진방에 등록 */
export async function mediaUpload(ctx) {
  if (!isAdminRole(ctx.user)) return forbidden(ctx.res);
  const { req, res, tenant, db, user } = ctx;
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 80 * 1024 * 1024);
  if (body.error) return back(res, '/admin/media', body.error.status === 413 ? '파일 용량이 너무 큽니다. (한 번에 최대 80MB)' : '요청을 처리할 수 없습니다.', true);
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return back(res, '/admin/media', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);

  const list = (body.fileList || []).filter((x) => (x.name === 'files' || x.name === 'file' || x.name === 'image') && x.data && x.data.length).slice(0, 20);
  if (!list.length) {
    const single = body.files && (body.files.files || body.files.file || body.files.image);
    if (single && single.data && single.data.length) list.push(single);
  }
  if (!list.length) return back(res, '/admin/media', '올릴 사진 파일을 선택해 주세요.', true);

  const category = normalizeMediaCategory(f.category);
  const keywords = normalizeKeywords(f.keywords);
  const titleRaw = str(f.title, 120);
  const now = nowIso();
  let ok = 0;
  let fail = 0;
  let lastErr = '';
  for (let i = 0; i < list.length; i += 1) {
    const file = list[i];
    try {
      const saved = await saveMedia(tenant, file.data, { allowed: IMAGE_EXTS });
      const base = uploadBaseName(file.filename);
      let title;
      if (list.length === 1) title = titleRaw || base || category;
      else title = titleRaw ? `${titleRaw} ${i + 1}` : (base || `${category || '사진'} ${i + 1}`);
      insertMedia(db, {
        title: title || '제목 없음', category, keywords, url: saved.url, r2_key: saved.r2Key || '',
        width: saved.width || 0, height: saved.height || 0, size: saved.size || 0, storage: saved.storage || '', created_at: now,
      });
      ok += 1;
    } catch (e) {
      fail += 1;
      lastErr = e && e.message ? e.message : String(e);
    }
  }
  if (!ok) return back(res, '/admin/media', `사진 등록 실패: ${lastErr || '지원하지 않는 파일 형식입니다.'}`, true);
  const msg = fail
    ? `사진 ${ok}장을 사진방에 등록했습니다. (${fail}장 실패${lastErr ? `: ${lastErr}` : ''})`
    : `사진 ${ok}장을 사진방에 등록했습니다.`;
  return back(res, '/admin/media', msg);
}

/** POST /admin/media/:id/update — 제목·분류·검색 키워드 수정 */
export async function mediaUpdate(ctx, id) {
  if (!isAdminRole(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/media', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const cur = getMedia(ctx.db, id);
  if (!cur) return back(ctx.res, '/admin/media', '사진을 찾을 수 없습니다.', true);
  const title = str(f.title, 120) || cur.title;
  updateMedia(ctx.db, id, { title, category: f.category, keywords: f.keywords });
  return back(ctx.res, '/admin/media', `사진 #${id} 정보를 수정했습니다.`);
}

/** POST /admin/media/:id/delete — DB 삭제(안전). purge=1 이면 R2 객체(또는 로컬 uploads 파일)도 정리 */
export async function mediaDelete(ctx, id) {
  if (!isAdminRole(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/media', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const row = getMedia(ctx.db, id);
  if (!row) return back(ctx.res, '/admin/media', '사진을 찾을 수 없습니다.', true);
  let purged = false;
  let purgeErr = '';
  if (f.purge === '1' || f.purge === 'on') {
    try {
      if (row.r2_key) {
        const cfg = r2Config();
        if (!cfg) purgeErr = 'R2 설정이 없어 원본 파일은 그대로 두었습니다.';
        // v14.56: 다른 고객사의 경로(tenants/<other>/…)·소유하지 않은 키는 삭제하지 않고 차단한다.
        else if (!tenantOwnsR2Key(ctx.tenant, row.r2_key, cfg)) return forbidden(ctx.res);
        else { await r2DeleteObject(cfg, row.r2_key); purged = true; }
      } else if (String(row.url || '').startsWith('/uploads/')) {
        deleteUploadByUrl(ctx.tenant, row.url);
        purged = true;
      } else {
        purgeErr = '외부 주소의 사진이라 원본 파일은 정리하지 않았습니다.';
      }
    } catch (e) {
      purgeErr = e && e.message ? e.message : String(e);
      console.warn('[media] purge failed:', purgeErr);
    }
  }
  deleteMedia(ctx.db, id);
  if (purged) return back(ctx.res, '/admin/media', '사진을 사진방에서 삭제하고 저장된 원본 파일도 정리했습니다.');
  if (purgeErr) return back(ctx.res, '/admin/media', `사진을 사진방에서 삭제했습니다. (원본 파일 정리는 못 했습니다: ${purgeErr})`);
  return back(ctx.res, '/admin/media', '사진을 사진방에서 삭제했습니다. (저장된 원본 파일은 유지)');
}

/* ---------------------------------- banners ---------------------------------- */

export function bannersGet(ctx) {
  if (!canManageBanners(ctx.user)) return forbidden(ctx.res);
  const settings = getAllSettings(ctx.db);
  const html = bannersPage({ settings, user: ctx.user, csrf: ctx.user.token, banners: store.allBanners(ctx.db), query: ctx.query });
  sendHtml(ctx.res, 200, html);
}

export function bannerNew(ctx) {
  if (!canManageBanners(ctx.user)) return forbidden(ctx.res);
  const settings = getAllSettings(ctx.db);
  const html = bannerFormPage({ settings, user: ctx.user, csrf: ctx.user.token, banner: null, isNew: true, query: ctx.query });
  sendHtml(ctx.res, 200, html);
}

export function bannerEdit(ctx, id) {
  if (!canManageBanners(ctx.user)) return forbidden(ctx.res);
  const b = store.bannerById(ctx.db, id);
  if (!b) return back(ctx.res, '/admin/banners', '배너를 찾을 수 없습니다.', true);
  const settings = getAllSettings(ctx.db);
  const html = bannerFormPage({ settings, user: ctx.user, csrf: ctx.user.token, banner: b, isNew: false, query: ctx.query });
  sendHtml(ctx.res, 200, html);
}

export async function bannerSave(ctx) {
  if (!canManageBanners(ctx.user)) return forbidden(ctx.res);
  const { req, res, tenant, db, user } = ctx;
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 25 * 1024 * 1024);
  if (body.error) return back(res, '/admin/banners', body.error.status === 413 ? '파일 용량이 너무 큽니다. (최대 20MB)' : '요청을 처리할 수 없습니다.', true);
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return back(res, '/admin/banners', '보안 토큰이 확인되지 않았습니다.', true);

  const id = Number(f.id || 0) || 0;
  const existing = id ? store.bannerById(db, id) : null;
  if (id && !existing) return back(res, '/admin/banners', '수정할 배너를 찾을 수 없습니다.', true);
  const backPath = id ? `/admin/banners/${id}/edit` : '/admin/banners/new';

  const title = str(f.title, 120);
  if (!title) return back(res, backPath, '배너 제목을 입력해 주세요.', true);
  const position = BANNER_POSITIONS[f.position] ? f.position : 'top';
  let linkUrl = str(f.link_url, 600);
  if (linkUrl && !/^https?:\/\//i.test(linkUrl) && !linkUrl.startsWith('/')) return back(res, backPath, '링크 URL은 http:// 또는 https://로 시작해야 합니다.', true);
  const startsAt = parseKstInput(f.starts_at);
  const endsAt = parseKstInput(f.ends_at);
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) return back(res, backPath, '게재 종료 시각은 시작 시각 이후여야 합니다.', true);

  // v14.44: 수동 Google AdSense 배너 — ad_type 'image'(기본 이미지·GIF·MP4) | 'adsense'(data-ad-slot 단위)
  const adType = f.ad_type === 'adsense' ? 'adsense' : 'image';
  // v14.72: 노출 기기(전체 all / PC만 pc / 모바일만 mobile) — 이미지·GIF·MP4 배너도 등록판 단추에서 고른 값을 그대로 저장한다(이전에는 이미지 배너는 all 로 고정).
  let device = ['all', 'pc', 'mobile'].includes(String(f.device || '')) ? String(f.device) : 'all';
  let adFormat = ['auto', 'fluid'].includes(String(f.ad_format || '')) ? String(f.ad_format) : '';
  let adSlot = String(f.ad_slot || '').replace(/[^0-9]/g, '').slice(0, 20);
  const clampPx = (v) => { const n = Math.max(0, Math.min(2000, parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10) || 0)); return n; };
  let adWidth = adFormat ? 0 : clampPx(f.ad_width);
  let adHeight = adFormat ? 0 : clampPx(f.ad_height);
  if (adType === 'adsense') {
    const client = normalizeAdsenseClientId(ctx.settings.adsense_client_id);
    if (!client) return back(res, backPath, 'AdSense 게시자 ID가 비어 있습니다. ⚙ 설정 > Google AdSense에서 먼저 입력해 주세요.', true);
    if (!/^\d{6,20}$/.test(adSlot)) return back(res, backPath, 'AdSense 광고 단위 번호(data-ad-slot 숫자)를 입력해 주세요.', true);
    if (!adFormat && !(adWidth > 0 && adHeight > 0)) return back(res, backPath, '고정 크기 AdSense 광고는 가로·세로 크기(px)를 입력해 주세요. (반응형은 형식에서 반응형 선택)', true);
  } else {
    adSlot = ''; adFormat = ''; adWidth = 0; adHeight = 0;
  }

  let image = existing ? existing.image : '';
  let mediaType = existing ? existing.media_type : 'image';
  const imageUrl = validMediaUrl(f.image_url);
  if (imageUrl && imageUrl !== image) {
    image = imageUrl;
    mediaType = /\.mp4(\?|$)/i.test(imageUrl) ? 'video' : (/\.gif(\?|$)/i.test(imageUrl) ? 'gif' : 'image');
  }
  const file = body.files && body.files.image;
  if (file && file.data && file.data.length) {
    try {
      const saved = await saveMedia(tenant, file.data, { allowed: MEDIA_EXTS });
      if (image && image.startsWith('/uploads/')) deleteUploadByUrl(tenant, image);
      image = saved.url;
      mediaType = saved.mediaType;
    } catch (e) {
      return back(res, backPath, `배너 파일 업로드 실패: ${e.message}`, true);
    }
  }
  if (adType !== 'adsense' && !image) return back(res, backPath, '배너 이미지(또는 영상)를 업로드하거나 URL을 입력해 주세요.', true);

  // v5: 공고·안내 원문 보기(/banner/:id) — 공고문 내용(notice_body) · 원문 포스터 이미지(notice_image)
  const noticeBody = String(f.notice_body || '').trim().slice(0, 5000);
  let noticeImage = existing ? String(existing.notice_image || '') : '';
  if (f.remove_notice_image === '1' && noticeImage) {
    if (noticeImage.startsWith('/uploads/')) deleteUploadByUrl(tenant, noticeImage);
    noticeImage = '';
  }
  const noticeUrl = validMediaUrl(f.notice_image_url);
  if (noticeUrl && noticeUrl !== noticeImage) noticeImage = noticeUrl;
  const noticeFile = body.files && body.files.notice_image;
  if (noticeFile && noticeFile.data && noticeFile.data.length) {
    try {
      const saved = await saveMedia(tenant, noticeFile.data, { allowed: IMAGE_EXTS });
      if (noticeImage && noticeImage.startsWith('/uploads/')) deleteUploadByUrl(tenant, noticeImage);
      noticeImage = saved.url;
    } catch (e) {
      return back(res, backPath, `공고 포스터 업로드 실패: ${e.message}`, true);
    }
  }

  const active = f.active === '1' ? 1 : 0;
  const sort = Math.max(0, Math.min(999, parseInt(f.sort || '0', 10) || 0));

  if (existing) {
    db.prepare('UPDATE banners SET title=?, position=?, media_type=?, image=?, link_url=?, notice_body=?, notice_image=?, ad_type=?, ad_slot=?, ad_width=?, ad_height=?, ad_format=?, device=?, starts_at=?, ends_at=?, active=?, sort=? WHERE id=?')
      .run(title, position, mediaType, image, linkUrl, noticeBody, noticeImage, adType, adSlot, adWidth, adHeight, adFormat, device, startsAt, endsAt, active, sort, id);
    clearHomeCache(tenant && tenant.slug); // v14.51: 배너 수정 → 홈 캐시 즉시 무효화
    return back(res, '/admin/banners', '배너가 수정되었습니다.');
  }
  db.prepare('INSERT INTO banners (title, position, media_type, image, link_url, notice_body, notice_image, ad_type, ad_slot, ad_width, ad_height, ad_format, device, starts_at, ends_at, active, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(title, position, mediaType, image, linkUrl, noticeBody, noticeImage, adType, adSlot, adWidth, adHeight, adFormat, device, startsAt, endsAt, active, sort, nowIso());
  clearHomeCache(tenant && tenant.slug); // v14.51: 배너 등록 → 홈 캐시 즉시 무효화
  return back(res, '/admin/banners', '배너가 등록되었습니다.');
}

export async function bannerDelete(ctx, id) {
  if (!canManageBanners(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  if (!checkCsrf(ctx.user, body.fields)) return back(ctx.res, '/admin/banners', '보안 토큰이 확인되지 않았습니다.', true);
  const b = store.bannerById(ctx.db, id);
  if (!b) return back(ctx.res, '/admin/banners', '배너를 찾을 수 없습니다.', true);
  // v14.87: 구글 애드센스 수익광고 배너는 실수로 지워지지 않도록 서버에서도 409 adsense_protected 로 거부한다.
  //          (일시 중단은 배너 게재 ON/OFF = 미사용/사용 전환, 내용 변경은 수정 저장으로 그대로 가능)
  if (isProtectedAdBanner(b)) return sendJson(ctx.res, 409, adsenseProtectedPayload());
  ctx.db.prepare('DELETE FROM banners WHERE id = ?').run(id);
  if (b.image && b.image.startsWith('/uploads/')) deleteUploadByUrl(ctx.tenant, b.image);
  if (b.notice_image && b.notice_image.startsWith('/uploads/')) deleteUploadByUrl(ctx.tenant, b.notice_image);
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 배너 삭제 → 홈 캐시 즉시 무효화
  return back(ctx.res, '/admin/banners', `배너 #${id}을(를) 삭제했습니다.`);
}

export async function bannerToggle(ctx, id) {
  if (!canManageBanners(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  if (!checkCsrf(ctx.user, body.fields)) return back(ctx.res, '/admin/banners', '보안 토큰이 확인되지 않았습니다.', true);
  const b = store.bannerById(ctx.db, id);
  if (!b) return back(ctx.res, '/admin/banners', '배너를 찾을 수 없습니다.', true);
  const next = b.active ? 0 : 1;
  ctx.db.prepare('UPDATE banners SET active = ? WHERE id = ?').run(next, id);
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 배너 게재 ON/OFF → 홈 캐시 즉시 무효화
  return back(ctx.res, '/admin/banners', `배너 #${id} ${next ? '게재 ON' : '게재 OFF'} 처리했습니다.`);
}

/* ---------------------------------- categories ---------------------------------- */

export function categoriesGet(ctx) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  const settings = getAllSettings(ctx.db);
  const cats = store.categoriesWithCounts(ctx.db, ctx.now);
  const parents = topCategories(cats);
  const html = categoriesPage({ settings, user: ctx.user, csrf: ctx.user.token, cats, parents, query: ctx.query });
  sendHtml(ctx.res, 200, html);
}

export async function categorySave(ctx) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 128 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/categories', '보안 토큰이 확인되지 않았습니다.', true);
  const id = Number(f.id || 0) || 0;
  const name = str(f.name, 20);
  if (!name) return back(ctx.res, '/admin/categories', '카테고리 이름을 입력해 주세요.', true);
  let slug = str(f.slug, 40) || CATEGORY_SLUG_HINTS[name] || slugify(name) || `cat-${Date.now().toString(36)}`;
  slug = slugify(slug) || `cat-${Date.now().toString(36)}`;
  const sort = Math.max(0, Math.min(999, parseInt(f.sort || '0', 10) || 0));
  const clash = ctx.db.prepare('SELECT id FROM categories WHERE slug = ? AND id != ?').get(slug, id);
  if (clash) slug = `${slug}-${Math.floor(Date.now() / 1000) % 10000}`;
  // 2차 하위 카테고리: parent_id가 있으면 1차(최상위) 카테고리 아래로 붙는다. (2단계까지만 허용)
  let parentId = f.parent_id ? Number(f.parent_id) || null : null;
  if (parentId) {
    const parent = ctx.db.prepare('SELECT * FROM categories WHERE id = ?').get(parentId);
    if (!parent || parent.parent_id != null) return back(ctx.res, '/admin/categories', '상위 카테고리를 찾을 수 없습니다. (2차 하위 메뉴까지만 지원합니다)', true);
    if (id && parentId === id) return back(ctx.res, '/admin/categories', '자기 자신을 상위 카테고리로 지정할 수 없습니다.', true);
    if (id) {
      const kids = Number(ctx.db.prepare('SELECT COUNT(*) AS n FROM categories WHERE parent_id = ?').get(id).n || 0);
      if (kids > 0) return back(ctx.res, '/admin/categories', '하위 메뉴가 있는 카테고리는 다른 카테고리 아래로 옮길 수 없습니다.', true);
    }
  }
  if (id) {
    const exists = ctx.db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!exists) return back(ctx.res, '/admin/categories', '카테고리를 찾을 수 없습니다.', true);
    ctx.db.prepare('UPDATE categories SET name = ?, slug = ?, sort = ?, parent_id = ? WHERE id = ?').run(name, slug, sort, parentId, id);
    clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 카테고리(메뉴) 변경 → 홈 캐시 즉시 무효화
    return back(ctx.res, '/admin/categories', `‘${name}’ 카테고리를 저장했습니다.`);
  }
  ctx.db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run(slug, name, sort, parentId, nowIso());
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 카테고리(메뉴) 추가 → 홈 캐시 즉시 무효화
  return back(ctx.res, '/admin/categories', parentId ? `‘${name}’ 하위 카테고리를 추가했습니다.` : `‘${name}’ 카테고리를 추가했습니다.`);
}

export async function categoryDelete(ctx, id) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  if (!checkCsrf(ctx.user, body.fields)) return back(ctx.res, '/admin/categories', '보안 토큰이 확인되지 않았습니다.', true);
  const cat = ctx.db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!cat) return back(ctx.res, '/admin/categories', '카테고리를 찾을 수 없습니다.', true);
  const kids = Number(ctx.db.prepare('SELECT COUNT(*) AS n FROM categories WHERE parent_id = ?').get(id).n || 0);
  // 하위 메뉴가 있으면 삭제 전에 1차 메뉴로 올려 데이터를 잃지 않게 한다.
  if (kids > 0) ctx.db.prepare('UPDATE categories SET parent_id = NULL WHERE parent_id = ?').run(id);
  ctx.db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 카테고리(메뉴) 삭제 → 홈 캐시 즉시 무효화
  return back(ctx.res, '/admin/categories', `‘${cat.name}’ 카테고리를 삭제했습니다.${kids ? ` 하위 카테고리 ${kids}개는 1차 메뉴로 옮겼습니다.` : ''} 소속 기사는 미분류로 남습니다.`);
}

/* ---------------------------------- reports ---------------------------------- */

export function reportsGet(ctx) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  const settings = getAllSettings(ctx.db);
  const reports = store.listReports(ctx.db, { limit: 200 });
  const html = reportsPage({ settings, user: ctx.user, csrf: ctx.user.token, reports, query: ctx.query });
  sendHtml(ctx.res, 200, html);
}

export async function reportStatus(ctx, id) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/reports', '보안 토큰이 확인되지 않았습니다.', true);
  const st = f.status === 'new' ? 'new' : 'done';
  ctx.db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(st, id);
  return back(ctx.res, '/admin/reports', `제보 #${id} ${st === 'done' ? '처리 완료' : '확인 대기'}로 변경했습니다.`);
}

export async function reportDelete(ctx, id) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  if (!checkCsrf(ctx.user, body.fields)) return back(ctx.res, '/admin/reports', '보안 토큰이 확인되지 않았습니다.', true);
  ctx.db.prepare('DELETE FROM reports WHERE id = ?').run(id);
  return back(ctx.res, '/admin/reports', `제보 #${id}을(를) 삭제했습니다.`);
}

/* ---------------------------------- comments (네티즌 의견) ---------------------------------- */

export function commentsGet(ctx) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  const settings = getAllSettings(ctx.db);
  const comments = store.allComments(ctx.db, { limit: 300 });
  const html = commentsPage({ settings, user: ctx.user, csrf: ctx.user.token, comments, query: ctx.query });
  sendHtml(ctx.res, 200, html);
}

export async function commentDelete(ctx, id) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/comments', '보안 토큰이 확인되지 않았습니다.', true);
  const removed = store.deleteComment(ctx.db, id);
  const backTarget = safeLocal(String(f.back || '').split('#')[0]);
  if (!removed) return back(ctx.res, backTarget || '/admin/comments', '의견을 찾을 수 없습니다.', true);
  return back(ctx.res, backTarget || '/admin/comments', `의견 #${id}을(를) 삭제했습니다.`);
}

/* ---------------------------------- v14.55 회원 · 권한 관리 (/admin/users) ---------------------------------- */

/**
 * GET /admin/users — 회원 목록(역할 분류 + 기자별 추가 권한 체크박스).
 *  · admin / hq 전용 (기자·일반독자 403)
 *  · 고객사 admin 에게는 온조 본사(hq) 계정을 절대 노출하지 않는다.
 */
export function usersGet(ctx) {
  if (!canManageUsers(ctx.user)) return forbidden(ctx.res);
  const actor = normalizeRole(ctx.user.role);
  const all = ctx.db.prepare('SELECT id, username, display_name, email, role, permissions, created_at FROM users ORDER BY id ASC').all();
  const users = all
    .filter((u) => actor === 'hq' || normalizeRole(u.role) !== 'hq')
    .map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.display_name || '',
      email: u.email || '',
      role: normalizeRole(u.role),
      rawRole: u.role,
      permissions: parsePermissions(u.permissions),
      createdAt: u.created_at || '',
      isSelf: Number(u.id) === Number(ctx.user.id),
    }));
  const settings = getAllSettings(ctx.db);
  const html = usersPage({ settings, user: ctx.user, csrf: ctx.user.token, users, query: ctx.query });
  sendHtml(ctx.res, 200, html);
}

/**
 * POST /admin/users/:id/save — 역할(reader/reporter/admin) 분류 + 기자별 추가 권한 저장.
 *  · 보호 규칙: 자기 자신 역할 변경 금지 · hq 계정 역할 변경 금지 · admin 은 hq 계정 수정 불가 · hq 선택 불가(admin)
 *  · 비밀번호는 절대 변경하지 않는다.
 */
export async function userSave(ctx, id) {
  const { req, res, db, user } = ctx;
  if (!canManageUsers(user)) return forbidden(res);
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return back(res, '/admin/users', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const actor = normalizeRole(user.role);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id) || 0);
  if (!target) return back(res, '/admin/users', '회원을 찾을 수 없습니다.', true);
  const curRole = normalizeRole(target.role);
  // 고객사 admin 은 온조 본사(hq) 계정에 접근·수정할 수 없다 (직접 URL 호출도 403).
  if (actor !== 'hq' && curRole === 'hq') return forbidden(res);
  const isSelf = Number(target.id) === Number(user.id);
  const requestedRaw = String(f.role ?? curRole).trim().toLowerCase();
  const requested = ROLE_KEYS.includes(requestedRaw) ? requestedRaw : null;
  if (!requested) return back(res, '/admin/users', '선택할 수 없는 역할입니다.', true);
  let nextRole = curRole;
  if (requested !== curRole) {
    if (requested === 'hq' && actor !== 'hq') return forbidden(res);
    if (isSelf) return back(res, '/admin/users', '자기 자신의 역할은 변경할 수 없습니다.', true);
    if (curRole === 'hq') return back(res, '/admin/users', '온조 본사(hq) 계정의 역할은 변경할 수 없습니다.', true);
    if (actor !== 'hq' && curRole === 'admin') return back(res, '/admin/users', '관리자 계정의 역할은 온조 본사만 변경할 수 있습니다.', true);
    nextRole = requested;
  }
  const perms = parsePermissions({ edit_published: f.perm_edit_published, manage_banners: f.perm_manage_banners });
  // 기자에게만 추가 권한을 저장한다. 다른 역할은 기존 permissions 값을 그대로 보존(비파괴).
  const nextPerm = nextRole === 'reporter' ? serializePermissions(perms) : String(target.permissions || '{}');
  // v14.94: 기자 역할로 저장(등록)할 때 이름만 있으면 'OOO 기자'로 통일한다 — 이미 기자·특파원·편집국 같은 직함/부서로 끝나면 그대로.
  const curName = String(target.display_name || '');
  const nextName = nextRole === 'reporter' ? formatReporterName(curName) : curName;
  if (nextName && nextName !== curName) db.prepare('UPDATE users SET role = ?, permissions = ?, display_name = ? WHERE id = ?').run(nextRole, nextPerm, nextName, target.id);
  else db.prepare('UPDATE users SET role = ?, permissions = ? WHERE id = ?').run(nextRole, nextPerm, target.id);
  const nm = String(nextName || target.username || '').trim();
  return back(res, '/admin/users', `${nm} 회원을 ‘${roleLabel(nextRole)}’(으)로 저장했습니다.`);
}

/* ---------------------------------- v15.32 회원 계정 등록 · 비밀번호 재설정 · 삭제 (admin/hq 전용) ---------------------------------- */

/**
 * POST /admin/users/new — 새 계정 등록(아이디·이름·이메일·역할 reader/reporter/admin·초기 비밀번호).
 *  · admin / hq 전용 · sameOrigin + CSRF · hq 역할은 만들 수 없다.
 *  · 비밀번호는 scrypt$salt$hash(hashPassword)로만 저장하고 응답·로그에 원문을 남기지 않는다.
 */
export async function userCreate(ctx) {
  const { req, res, db, user } = ctx;
  if (!canManageUsers(user)) return forbidden(res);
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return back(res, '/admin/users', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const username = String(f.username || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) return back(res, '/admin/users', '아이디는 영문 소문자·숫자·._- 로 3~30자여야 합니다.', true);
  const exists = db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username);
  if (exists) return back(res, '/admin/users', '이미 사용 중인 아이디입니다.', true);
  const role = String(f.role || 'reader').trim().toLowerCase();
  if (!['reader', 'reporter', 'admin'].includes(role)) return back(res, '/admin/users', '선택할 수 없는 역할입니다.', true);
  const password = String(f.password || '');
  if (password.length < 6) return back(res, '/admin/users', '초기 비밀번호는 6자 이상이어야 합니다.', true);
  if (password.length > 200) return back(res, '/admin/users', '초기 비밀번호는 200자 이하로 입력해 주세요.', true);
  const email = String(f.email || '').trim().slice(0, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return back(res, '/admin/users', '이메일 형식이 올바르지 않습니다.', true);
  const rawName = String(f.display_name || '').trim().slice(0, 40) || username;
  const displayName = role === 'reporter' ? formatReporterName(rawName) : rawName;
  db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, permissions, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(username, hashPassword(password), displayName, email || null, role, '{}', nowIso());
  return back(res, '/admin/users', `${displayName} 계정을 ‘${roleLabel(role)}’(으)로 등록했습니다.`);
}

/**
 * POST /admin/users/:id/password — 비밀번호 재설정(관리자가 새 비밀번호 지정 → scrypt$ 재해시).
 *  · 재설정 즉시 그 계정의 sessions 행을 모두 지워 기존 로그인 세션을 정리한다.
 *  · 자기 자신·hq 계정·(고객사 admin 에게는) admin 계정은 보호한다.
 */
export async function userPasswordReset(ctx, id) {
  const { req, res, db, user } = ctx;
  if (!canManageUsers(user)) return forbidden(res);
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return back(res, '/admin/users', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const actor = normalizeRole(user.role);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id) || 0);
  if (!target) return back(res, '/admin/users', '회원을 찾을 수 없습니다.', true);
  const curRole = normalizeRole(target.role);
  if (Number(target.id) === Number(user.id)) return back(res, '/admin/users', '본인 비밀번호는 설정 화면에서 바꿔 주세요.', true);
  if (curRole === 'hq') return back(res, '/admin/users', '온조 본사(hq) 계정의 비밀번호는 재설정할 수 없습니다.', true);
  const password = String(f.password || '');
  if (password.length < 6) return back(res, '/admin/users', '새 비밀번호는 6자 이상이어야 합니다.', true);
  if (password.length > 200) return back(res, '/admin/users', '새 비밀번호는 200자 이하로 입력해 주세요.', true);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), target.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  const nm = String(target.display_name || target.username || '').trim();
  return back(res, '/admin/users', `${nm} 계정의 비밀번호를 재설정했습니다. 기존 로그인 세션은 모두 로그아웃되었습니다.`);
}

/**
 * POST /admin/users/:id/delete — 계정 삭제(확인 후 · sessions 먼저 정리).
 *  · 자기 자신·hq 계정·마지막 admin 계정·(고객사 admin 에게는) admin 계정 삭제 차단.
 */
export async function userDelete(ctx, id) {
  const { req, res, db, user } = ctx;
  if (!canManageUsers(user)) return forbidden(res);
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return back(res, '/admin/users', '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.', true);
  const actor = normalizeRole(user.role);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id) || 0);
  if (!target) return back(res, '/admin/users', '회원을 찾을 수 없습니다.', true);
  const curRole = normalizeRole(target.role);
  if (Number(target.id) === Number(user.id)) return back(res, '/admin/users', '본인 계정은 삭제할 수 없습니다.', true);
  if (curRole === 'hq') return back(res, '/admin/users', '온조 본사(hq) 계정은 삭제할 수 없습니다.', true);
  if (curRole === 'admin') {
    const others = Number(db.prepare("SELECT COUNT(*) AS c FROM users WHERE lower(role) = 'admin' AND id != ?").get(target.id).c || 0);
    if (others < 1) return back(res, '/admin/users', '마지막 관리자 계정은 삭제할 수 없습니다.', true);
  }
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
  const nm = String(target.display_name || target.username || '').trim();
  return back(res, '/admin/users', `${nm} 계정을 삭제했습니다.`);
}

/* ---------------------------------- settings ---------------------------------- */

export function settingsGet(ctx) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  const settings = getAllSettings(ctx.db);
  // v14.86: IndexNow 키가 없으면 지금 발급해 DB 에 저장하고 설정 화면에 확인 주소를 보여 준다.
  try { ensureIndexNowKey(ctx.db, settings); } catch { /* ignore */ }
  const storage = ctx.user.role==='hq'&&ctx.query.get('measureStorage')==='1'?tenantStorage(ctx.tenant):null;
  const html = settingsPage({ settings, user: ctx.user, csrf: ctx.user.token, storage, categories: ctx.categories, query: ctx.query });
  sendHtml(ctx.res, 200, html);
}

export async function settingsPost(ctx) {
  if (!canManageSettings(ctx.user)) return forbidden(ctx.res);
  const { req, res, tenant, db, user } = ctx;
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 25 * 1024 * 1024);
  if (body.error) return back(res, '/admin/settings', body.error.status === 413 ? '파일 용량이 너무 큽니다. (최대 20MB)' : '요청을 처리할 수 없습니다.', true);
  const f = body.fields || {};
  if (!checkCsrf(user, f)) return back(res, '/admin/settings', '보안 토큰이 확인되지 않았습니다.', true);

  const cur = getAllSettings(db);
  // v14.32: 고객사(role=admin)·본사(hq) 모두 같은 표준 설정 화면에서 저장한다.
  //   레이아웃 타입(site_type)은 이 저장 경로로 바뀌지 않고 /admin/type(본사 전용)에서만 전환한다.
  const siteName = str(f.site_name, 30);
  if (!siteName) return back(res, '/admin/settings', '제호를 입력해 주세요.', true);

  let domain = str(f.domain, 100).replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  let siteUrl = str(f.site_url, 200).replace(/\/+$/, '');
  if (siteUrl && !/^https?:\/\//i.test(siteUrl)) siteUrl = `https://${siteUrl}`;
  if (!siteUrl && domain) siteUrl = `https://${domain}`;

  let logoUrl = cur.logo_url || '';
  if (f.remove_logo === '1') {
    if (logoUrl.startsWith('/uploads/')) deleteUploadByUrl(tenant, logoUrl);
    logoUrl = '';
  }
  const logoInput = validMediaUrl(f.logo_url);
  if (logoInput && logoInput !== logoUrl) logoUrl = logoInput;
  const logoFile = body.files && body.files.logo;
  if (logoFile && logoFile.data && logoFile.data.length) {
    try {
      const saved = await saveMedia(tenant, logoFile.data, { allowed: IMAGE_EXTS });
      if (logoUrl && logoUrl.startsWith('/uploads/')) deleteUploadByUrl(tenant, logoUrl);
      logoUrl = saved.url;
    } catch (e) {
      return back(res, '/admin/settings', `로고 업로드 실패: ${e.message}`, true);
    }
  }

  const ogInput = validMediaUrl(f.og_image);
  // v15.12: 사진 워터마크 로고 이미지 — 업로드·URL·사이트 로고 재사용·삭제
  let wmLogo = String(cur.watermark_logo || '');
  if (f.remove_watermark_logo === '1') {
    if (wmLogo && wmLogo !== '__site_logo__' && wmLogo.startsWith('/uploads/')) deleteUploadByUrl(tenant, wmLogo);
    wmLogo = '';
  }
  if (f.watermark_logo_site === '1') wmLogo = '__site_logo__';
  const wmLogoInput = validMediaUrl(f.watermark_logo_url);
  if (wmLogoInput && wmLogoInput !== wmLogo) {
    if (wmLogo && wmLogo !== '__site_logo__' && wmLogo.startsWith('/uploads/')) deleteUploadByUrl(tenant, wmLogo);
    wmLogo = wmLogoInput;
  }
  const wmLogoFile = body.files && body.files.watermark_logo;
  if (wmLogoFile && wmLogoFile.data && wmLogoFile.data.length) {
    try {
      const saved = await saveMedia(tenant, wmLogoFile.data, { allowed: IMAGE_EXTS });
      if (wmLogo && wmLogo !== '__site_logo__' && wmLogo.startsWith('/uploads/')) deleteUploadByUrl(tenant, wmLogo);
      wmLogo = saved.url;
    } catch (e) {
      return back(res, '/admin/settings', `워터마크 로고 업로드 실패: ${e.message}`, true);
    }
  }
  const update = {
    site_name: siteName,
    site_name_en: str(f.site_name_en, 60),
    tagline: str(f.tagline, 100),
    // v14.82: 홈 검색 노출 설명문(사이트 소개문) · 로그인 화면 배경 테마 색(선택)
    site_description: str(f.site_description, 220),
    login_bg_color: normalizeHex(f.login_bg_color, '') || '',
    domain,
    site_url: siteUrl,
    logo_url: logoUrl,
    logo_light_url: str(f.logo_light_url, 500),
    brand_color: normalizeHex(f.brand_color, cur.brand_color || '#1E3A8A'),
    accent_color: normalizeHex(f.accent_color, cur.accent_color || '#F97316'),
    reg_number: str(f.reg_number, 60),
    reg_date: str(f.reg_date, 30),
    business_number: str(f.business_number, 40),
    publisher: str(f.publisher, 40),
    editor: str(f.editor, 40),
    youth_protector: str(f.youth_protector, 40),
    ombudsman: str(f.ombudsman, 160),
    about_text: str(f.about_text, 3000),
    about_values: str(f.about_values, 1500),
    publisher_photo_url: validImageUrl(str(f.publisher_photo_url, 600)),
    address: str(f.address, 200),
    address_branch: str(f.address_branch, 200),
    address_branch_label: str(f.address_branch_label, 40),
    phone: str(f.phone, 40),
    fax: str(f.fax, 40),
    email: str(f.email, 80),
    email_alt: str(f.email_alt, 80),
    map_url: /^https?:\/\/[^\s]+$/i.test(str(f.map_url, 500)) ? str(f.map_url, 500) : '',
    // v14.17: 공식 SNS 주소 — http(s) 주소가 있을 때만 푸터 아이콘/최신뉴스 유튜브 단추를 그린다.
    sns_x_url: /^https?:\/\/[^\s]+$/i.test(str(f.sns_x_url, 500)) ? str(f.sns_x_url, 500) : '',
    sns_facebook_url: /^https?:\/\/[^\s]+$/i.test(str(f.sns_facebook_url, 500)) ? str(f.sns_facebook_url, 500) : '',
    sns_youtube_url: /^https?:\/\/[^\s]+$/i.test(str(f.sns_youtube_url, 500)) ? str(f.sns_youtube_url, 500) : '',
    header_logo_center: f.header_logo_center === '1' ? '1' : '0',
    header_logo_pos: ['center', 'left', 'right'].includes(String(f.header_logo_pos || '')) ? String(f.header_logo_pos) : '',
    logo_has_tagline: f.logo_has_tagline === '1' ? '1' : '0',
    footer_inc_badge: f.footer_inc_badge === '1' ? '1' : '0',
    og_image: ogInput,
    site_verification_naver: str(f.site_verification_naver, 120),
    site_verification_google: str(f.site_verification_google, 120),
    adsense_client_id: str(f.adsense_client_id, 60),
    adsense_txt: String(f.adsense_txt || '').replace(/\r\n/g, '\n').trim().slice(0, 4000),
    use_name_prefix: f.use_name_prefix === '1' ? '1' : '0',
    show_ai_summary: f.show_ai_summary === '1' ? '1' : '0',
    article_comments_enabled: f.article_comments_enabled === '1' ? '1' : '0',
    video_section_position: Object.hasOwn(VIDEO_SECTION_POSITIONS, String(f.video_section_position || ''))
      ? String(f.video_section_position)
      : (Object.hasOwn(VIDEO_SECTION_POSITIONS, String(cur.video_section_position || '')) ? cur.video_section_position : 'after_latest'),
    video_section_width: Object.hasOwn(VIDEO_SECTION_WIDTHS, String(f.video_section_width || ''))
      ? String(f.video_section_width)
      : (Object.hasOwn(VIDEO_SECTION_WIDTHS, String(cur.video_section_width || '')) ? cur.video_section_width : 'content'),
    // v14.14: 영상 카테고리(카테고리 slug) · 메인 별도 ‘영상’ 섹션 표시(자동/표시/숨김)
    video_category_slug: (() => {
      const want = str(f.video_category_slug, 60);
      if (!want) return '';
      return ctx.db.prepare('SELECT id FROM categories WHERE slug = ?').get(want) ? want : '';
    })(),
    home_video_section: ['0', '1'].includes(String(f.home_video_section || '')) ? String(f.home_video_section) : '',
    // v15.00: 영상판 표시 방식 — both(롱폼+쇼츠 탭 · 기본) | wide(롱폼 16:9만) | shorts(쇼츠 9:16만)
    video_page_mode: Object.hasOwn(VIDEO_PAGE_MODES, String(f.video_page_mode || ''))
      ? String(f.video_page_mode)
      : (Object.hasOwn(VIDEO_PAGE_MODES, String(cur.video_page_mode || '')) ? cur.video_page_mode : 'both'),
    submenu_style: Object.hasOwn(SUBMENU_STYLES, String(f.submenu_style || ''))
      ? String(f.submenu_style)
      : (Object.hasOwn(SUBMENU_STYLES, String(cur.submenu_style || '')) ? cur.submenu_style : 'horizontal'),
    enable_translate: f.enable_translate === '1' ? '1' : '0',
    ranking_days: (() => {
      const n = parseInt(String(f.ranking_days || '').trim(), 10);
      if (Number.isFinite(n) && n >= 1 && n <= 365) return String(n);
      const cn = parseInt(String(cur.ranking_days || '15'), 10);
      return Number.isFinite(cn) && cn >= 1 && cn <= 365 ? String(cn) : '15';
    })(),
    // v14.73: 서브면 목록 페이지당 기사 수(5~30 · 기본 12) — 디폴트 12건(기존 15건에서 3건 축소).
    list_page_size: (() => {
      const n = parseInt(String(f.list_page_size || '').trim(), 10);
      if (Number.isFinite(n) && n >= 5 && n <= 30) return String(n);
      const cn = parseInt(String(cur.list_page_size || '12'), 10);
      return Number.isFinite(cn) && cn >= 5 && cn <= 30 ? String(cn) : '12';
    })(),
    // v14.89: 홈 ‘탑뉴스’ 제외 지역 — 쉼표·공백으로 나눈 슬러그/지역명 토큰(소문자·중복 제거 · 최대 30개).
    top_news_exclude_regions: (() => {
      if (f.top_news_exclude_regions === undefined) return String(cur.top_news_exclude_regions || '');
      const raw = Array.isArray(f.top_news_exclude_regions) ? f.top_news_exclude_regions.join(',') : String(f.top_news_exclude_regions);
      const toks = raw.split(/[,\s]+/).map((t) => t.trim().toLowerCase()).filter((t) => t && t.length <= 20);
      return [...new Set(toks)].slice(0, 30).join(',');
    })(),
    // v14.89: 신규 기사 초기 조회수(0 이상 정수 · 기본 0) — 새 기사 INSERT 때 views 시작값(기존 기사 불변).
    initial_views: (() => {
      const raw = f.initial_views === undefined ? '' : String(f.initial_views).trim();
      if (raw !== '' && /^\d+$/.test(raw)) return String(Math.min(100000000, parseInt(raw, 10)));
      const cn = parseInt(String(cur.initial_views ?? '0').trim(), 10);
      return Number.isFinite(cn) && cn >= 0 ? String(cn) : '0';
    })(),
    side_cat_1: (() => { const w = str(f.side_cat_1, 60); return w && ctx.db.prepare('SELECT id FROM categories WHERE slug = ?').get(w) ? w : ''; })(),
    side_cat_2: (() => { const w = str(f.side_cat_2, 60); return w && ctx.db.prepare('SELECT id FROM categories WHERE slug = ?').get(w) ? w : ''; })(),
    side_cat_3: (() => { const w = str(f.side_cat_3, 60); return w && ctx.db.prepare('SELECT id FROM categories WHERE slug = ?').get(w) ? w : ''; })(),
    side_cat_4: (() => { const w = str(f.side_cat_4, 60); return w && ctx.db.prepare('SELECT id FROM categories WHERE slug = ?').get(w) ? w : ''; })(),
    hero_right_category_slug: (() => {
      const want = str(f.hero_right_category_slug, 40);
      const okSlug = want && ctx.db.prepare('SELECT id FROM categories WHERE slug = ?').get(want);
      if (okSlug) return want;
      const curSlug = String(cur.hero_right_category_slug || '');
      return curSlug && ctx.db.prepare('SELECT id FROM categories WHERE slug = ?').get(curSlug) ? curSlug : 'politics';
    })(),
    donation_enabled: f.donation_enabled === '1' ? '1' : '0',
    donation_bank: str(f.donation_bank, 40),
    donation_account: str(f.donation_account, 60),
    donation_holder: str(f.donation_holder, 40),
    donation_note: str(f.donation_note, 140),
    // v14.25: 마우스 커서를 따라다니는 캐릭터(온조 친구) — 기본 OFF · 4종 중 선택
    cursor_pet_enabled: f.cursor_pet_enabled === '1' ? '1' : '0',
    cursor_pet_type: Object.hasOwn(CURSOR_PET_TYPES, String(f.cursor_pet_type || '')) ? String(f.cursor_pet_type) : cursorPetType(cur),
    // v14.85: 포털 제휴 — ZUM 검색제휴 피드 사용 여부·전송 섹션, 뉴스랭키 전송 스위치
    zum_feed_enabled: f.zum_feed_enabled === '1' ? '1' : '0',
    zum_feed_section: Object.hasOwn(ZUM_SECTIONS, String(f.zum_feed_section || '')) ? String(f.zum_feed_section) : (Object.hasOwn(ZUM_SECTIONS, String(cur.zum_feed_section || '')) ? String(cur.zum_feed_section) : '01'),
    rankey_enabled: f.rankey_enabled === '1' ? '1' : '0',
    // v14.86: IndexNow 실시간 색인 알림 스위치(기본 켬) — 키(indexnow_key)는 자동 발급 값 보존
    indexnow_enabled: f.indexnow_enabled === '1' ? '1' : '0',
    // v15.13: 사진 워터마크 전체 기본 설정 — 기본 OFF · 기본 종류는 로고(사이트 로고 자동 참조) · 로고 색상 흰색/옅은 회색/원본
    watermark_enabled: f.watermark_enabled === '1' ? '1' : '0',
    watermark_type: ['text', 'logo'].includes(String(f.watermark_type || '')) ? String(f.watermark_type) : (['text', 'logo'].includes(String(cur.watermark_type || '')) ? String(cur.watermark_type) : 'logo'),
    watermark_text: str(f.watermark_text, 60),
    watermark_logo: wmLogo,
    watermark_logo_tone: ['white', 'gray', 'original'].includes(String(f.watermark_logo_tone || '')) ? String(f.watermark_logo_tone) : normalizeWatermarkLogoTone(cur.watermark_logo_tone),
    watermark_opacity: String(f.watermark_opacity === undefined ? clampWatermarkOpacity(cur.watermark_opacity) : clampWatermarkOpacity(f.watermark_opacity)),
    watermark_position: Object.hasOwn(WATERMARK_POSITIONS, String(f.watermark_position || '')) ? String(f.watermark_position) : normalizeWatermarkPosition(cur.watermark_position),
    watermark_size: Object.hasOwn(WATERMARK_SIZES, String(f.watermark_size || '')) ? String(f.watermark_size) : normalizeWatermarkSize(cur.watermark_size),
  };
  // v14.20: 홈 모듈(home_modules)은 일반 고객사 설정 저장으로는 바꿀 수 없다 — 온조 본사 전용 /admin/layout 에서만 수정한다.
  setSettings(db, update);
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 설정(테마·메뉴·배너 등) 변경 → 홈 캐시 즉시 무효화
  return back(res, '/admin/settings', '설정이 저장되었습니다.');
}

export async function typePost(ctx) {
  if (!isHq(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/settings', '보안 토큰이 확인되지 않았습니다.', true);
  const t = str(f.site_type, 20);
  if (!SITE_TYPES[t]) return back(ctx.res, '/admin/settings', '알 수 없는 레이아웃 타입입니다.', true);
  setSetting(ctx.db, 'site_type', t);
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 레이아웃 타입 전환 → 홈 캐시 즉시 무효화
  return back(ctx.res, '/admin/settings', `홈페이지 레이아웃이 ‘${SITE_TYPES[t].name} (타입 ${SITE_TYPES[t].code})’으로 전환되었습니다.`);
}

export async function planPost(ctx) {
  if (!isHq(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/settings', '보안 토큰이 확인되지 않았습니다.', true);
  const plan = str(f.plan, 10).toUpperCase();
  if (!['20GB', '30GB', '50GB'].includes(plan)) return back(ctx.res, '/admin/settings', '지원하지 않는 플랜입니다.', true);
  setSetting(ctx.db, 'plan', plan);
  return back(ctx.res, '/admin/settings', `요금 플랜이 ${plan}으로 변경되었습니다.`);
}

export async function apiKeyRegenerate(ctx) {
  if (!isHq(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/settings', '보안 토큰이 확인되지 않았습니다.', true);
  setSetting(ctx.db, 'api_key', generateApiKey());
  return back(ctx.res, '/admin/settings', 'API 키가 재발급되었습니다. 온조 데스크·온조 배너 설정에 새 키를 반영해 주세요.');
}

/* ---------------------------------- v14.99: 🔴 LIVE 생중계 — 원클릭 ON/OFF · 설정 저장 API ---------------------------------- */

function liveApiReply(ctx, { status = 200, payload, message = '', isErr = false }) {
  const accept = String((ctx.req && ctx.req.headers && ctx.req.headers.accept) || '');
  // 브라우저 폼 전송(HTML 허용)은 설정 화면으로 되돌아가고, fetch 등은 JSON 으로 답한다.
  if (/text\/html/i.test(accept) && !/application\/json/i.test(accept)) return back(ctx.res, '/admin/settings', message, isErr);
  return sendJson(ctx.res, status, payload);
}

/** POST /admin/api/live — 🔴 LIVE ON / ■ LIVE OFF / 설정 저장(action=save). 관리자·본사 전용 · CSRF · 홈 캐시 즉시 무효화 */
export async function liveApi(ctx) {
  const { req, res, db, user } = ctx;
  if (!user) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: '로그인이 필요합니다.' });
  if (!canManageSettings(user)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: '권한이 없습니다.' });
  if (!isSameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: 'Forbidden' });
  const body = await readForm(ctx, 64 * 1024);
  if (body.error) return sendJson(res, 400, { ok: false, message: '요청을 처리할 수 없습니다.' });
  const f = body.fields || {};
  const csrfGiven = String(f._csrf || (req.headers && (req.headers['x-csrf-token'] || req.headers['x-csrf_token'])) || '');
  if (!checkCsrf(user, { _csrf: csrfGiven })) return sendJson(res, 403, { ok: false, error: 'csrf', message: '보안 토큰이 확인되지 않았습니다. 다시 시도해 주세요.' });
  const action = String(f.action || 'save').trim().toLowerCase();
  if (!['on', 'off', 'save'].includes(action)) return sendJson(res, 400, { ok: false, error: 'bad_action', message: '알 수 없는 요청입니다.' });

  const cur = getAllSettings(db);
  const now = nowIso();
  const slug = (ctx.tenant && ctx.tenant.slug) || '';
  const update = {};

  // 주소 · 채널 ID · 제목 · 타이머 — 보낸 항목만 검증해 저장한다.
  if (f.live_url !== undefined) {
    const raw = str(f.live_url, 300);
    const parsed = parseLiveUrl(raw);
    if (raw && !parsed.ok) {
      return liveApiReply(ctx, { status: 400, payload: { ok: false, error: 'invalid_url', message: '유튜브 라이브 주소가 올바르지 않습니다. 예: https://www.youtube.com/@채널/live' }, message: '유튜브 라이브 주소가 올바르지 않습니다. 예: https://www.youtube.com/@채널/live', isErr: true });
    }
    update.live_url = parsed.ok ? parsed.watchUrl : '';
    const curParsed = parseLiveUrl(cur.live_url);
    const formCid = f.live_channel_id !== undefined ? normalizeLiveChannelId(f.live_channel_id) : '';
    if (parsed.ok && parsed.kind === 'channel') update.live_channel_id = parsed.channelId;
    else if (formCid) update.live_channel_id = formCid;
    else if (f.live_channel_id !== undefined) update.live_channel_id = '';
    if (parsed.ok && parsed.kind === 'handle' && !formCid) {
      const sameHandle = curParsed.ok && curParsed.kind === 'handle' && curParsed.handle === parsed.handle;
      const haveCid = normalizeLiveChannelId(update.live_channel_id !== undefined ? update.live_channel_id : cur.live_channel_id);
      if (!sameHandle || !haveCid) {
        // @handle/live 인데 채널 ID 가 없거나 핸들이 바뀜 — 지금 한 번 확인(2.5초 타임아웃 · 실패해도 저장은 계속)
        try {
          const resolved = await resolveChannelIdFromHandle(parsed.handle);
          if (resolved) update.live_channel_id = resolved;
        } catch { /* ignore */ }
      }
    }
  } else if (f.live_channel_id !== undefined) {
    update.live_channel_id = normalizeLiveChannelId(f.live_channel_id);
  }
  if (f.live_title !== undefined) {
    update.live_title = String(f.live_title ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 60);
  }
  if (f.live_auto_off_hours !== undefined) update.live_auto_off_hours = normalizeLiveAutoOffHours(f.live_auto_off_hours);

  const nextUrl = update.live_url !== undefined ? update.live_url : String(cur.live_url || '');
  const parsedNext = parseLiveUrl(nextUrl);

  if (action === 'on') {
    if (!parsedNext.ok) {
      return liveApiReply(ctx, { status: 400, payload: { ok: false, error: 'invalid_url', message: '유튜브 라이브 주소를 먼저 넣어 주세요. 예: https://www.youtube.com/@채널/live' }, message: '유튜브 라이브 주소를 먼저 넣어 주세요. 예: https://www.youtube.com/@채널/live', isErr: true });
    }
    update.live_enabled = '1';
    update.live_started_at = now; // ON 누른 순간 — 서버가 기록(자동 OFF 타이머 기준)
  } else if (action === 'off') {
    update.live_enabled = '0';
  } else if (action === 'save' && String(cur.live_enabled || '') === '1' && !parsedNext.ok) {
    return liveApiReply(ctx, { status: 400, payload: { ok: false, error: 'invalid_url', message: '방송 중에는 라이브 주소를 비울 수 없습니다.' }, message: '방송 중에는 라이브 주소를 비울 수 없습니다.', isErr: true });
  }

  setSettings(db, update);
  resetLiveProbeState(slug); // 방송 시작·종료 — 생중계 종료 감지 캐시를 비운다(켜자마자 이전 캐시로 OFF 되지 않게)
  clearHomeCache(slug);       // 홈 캐시 즉시 무효화 — 누르는 즉시 홈에 반영

  const next = getAllSettings(db);
  const lv = liveView(next);
  const payload = {
    ok: true, action,
    live: !!lv,
    live_enabled: String(next.live_enabled || '0'),
    ...(lv ? { title: lv.title, startedAt: lv.startedAt, autoOffAt: lv.autoOffAt, autoOffLabel: lv.autoOffLabel, watchUrl: lv.watchUrl, embedUrl: lv.embedUrl } : {}),
    live_url: String(next.live_url || ''),
    live_title: String(next.live_title || ''),
    live_auto_off_hours: normalizeLiveAutoOffHours(next.live_auto_off_hours),
    live_channel_id: String(next.live_channel_id || ''),
  };
  const message = action === 'on'
    ? `🔴 LIVE 생중계를 켰습니다.${lv && lv.autoOffLabel ? ` (자동 종료 ${lv.autoOffLabel})` : ''}`
    : (action === 'off' ? '■ LIVE 생중계를 껐습니다.' : 'LIVE 생중계 설정이 저장되었습니다.');
  return liveApiReply(ctx, { status: 200, payload, message });
}

export async function passwordPost(ctx) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  if (!isSameOrigin(ctx.req)) return sendHtml(ctx.res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(ctx.res, '/admin/settings', '보안 토큰이 확인되지 않았습니다.', true);
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(ctx.user.id);
  if (!row || !verifyPassword(String(f.current || ''), row.password_hash)) return back(ctx.res, '/admin/settings', '현재 비밀번호가 올바르지 않습니다.', true);
  const next = String(f.next || '');
  if (next.length < 6) return back(ctx.res, '/admin/settings', '새 비밀번호는 6자 이상이어야 합니다.', true);
  if (next !== String(f.confirm || '')) return back(ctx.res, '/admin/settings', '새 비밀번호 확인이 일치하지 않습니다.', true);
  ctx.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), row.id);
  return back(ctx.res, '/admin/settings', '관리자 비밀번호가 변경되었습니다.');
}


/* ---------------------------------- v14.20 HQ-only home module layout (/admin/layout) ---------------------------------- */

function sha256Hex(v) {
  return crypto.createHash('sha256').update(String(v)).digest('hex');
}

// 본사 마스터 키 — 환경변수 ONJO_HQ_KEY(원문) 또는 설정 hq_key_hash(sha256) 중 하나로 설정한다.
function hqExpectedToken(settings) {
  const envKey = String(process.env.ONJO_HQ_KEY || '').trim();
  if (envKey) return sha256Hex(envKey);
  const hash = String((settings && settings.hq_key_hash) || '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(hash) ? hash : '';
}

function hqCookie(ctx) {
  const raw = String(ctx.req.headers.cookie || '');
  const m = /(?:^|;\s*)onjo_hq=([0-9a-f]{64})/.exec(raw);
  return m ? m[1] : '';
}

function isHqUnlocked(ctx) {
  // v14.21: 온조 본사 계정(role='hq', create-hq.mjs / 원격 부트스트랩으로만 생성)으로 로그인했거나,
  //         본사 마스터 키(ONJO_HQ_KEY / hq_key_hash)로 잠금을 풀었을 때만 홈 모듈 관리 허용.
  if (ctx.user && ctx.user.role === 'hq') return true;
  const want = hqExpectedToken(ctx.settings);
  return !!want && hqCookie(ctx) === want;
}

export function hqLayoutGet(ctx) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  const configured = !!hqExpectedToken(ctx.settings);
  const unlocked = isHqUnlocked(ctx);
  const html = hqLayoutPage({ settings: ctx.settings, user: ctx.user, csrf: ctx.user.token, categories: ctx.categories, query: ctx.query, unlocked, configured });
  sendHtml(ctx.res, 200, html);
}

export async function hqLayoutUnlock(ctx) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  const { req, res } = ctx;
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(res, '/admin/layout', '보안 토큰이 확인되지 않았습니다.', true);
  const want = hqExpectedToken(ctx.settings);
  if (!want) return back(res, '/admin/layout', '본사 마스터 키가 설정되지 않았습니다.', true);
  if (sha256Hex(String(f.hq_key || '').trim()) !== want) return back(res, '/admin/layout', '본사 마스터 키가 올바르지 않습니다.', true);
  res.setHeader('Set-Cookie', `onjo_hq=${want}; Path=/admin; HttpOnly; SameSite=Lax; Max-Age=43200`);
  return redirect(res, '/admin/layout');
}

export async function hqLayoutLock(ctx) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  const { req, res } = ctx;
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 64 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(res, '/admin/layout', '보안 토큰이 확인되지 않았습니다.', true);
  res.setHeader('Set-Cookie', 'onjo_hq=; Path=/admin; HttpOnly; SameSite=Lax; Max-Age=0');
  return redirect(res, '/admin/layout');
}

export async function hqLayoutPost(ctx) {
  if (!canAccessAdmin(ctx.user)) return forbidden(ctx.res);
  const { req, res, db } = ctx;
  if (!isSameOrigin(req)) return sendHtml(res, 403, 'Forbidden');
  const body = await readForm(ctx, 256 * 1024);
  const f = body.fields || {};
  if (!checkCsrf(ctx.user, f)) return back(res, '/admin/layout', '보안 토큰이 확인되지 않았습니다.', true);
  if (!isHqUnlocked(ctx)) return back(res, '/admin/layout', '본사 전용입니다. 마스터 키로 잠금을 해제해 주세요.', true);
  let parsed = null;
  try { parsed = JSON.parse(String(f.home_modules || '')); } catch { parsed = null; }
  const json = stringifyHomeModules(parsed);
  if (!json) return back(res, '/admin/layout', '모듈 목록이 비어 있거나 형식이 올바르지 않습니다.', true);
  setSetting(db, 'home_modules', json);
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 홈 모듈 변경 → 홈 캐시 즉시 무효화
  return back(res, '/admin/layout', '홈 모듈이 저장되었습니다. 고객사 홈 화면에 바로 반영됩니다.');
}
