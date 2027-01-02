// REST API for automation integration (온조 데스크 · 온조 배너).
// Auth: X-API-Key: <key>  or  Authorization: Bearer <key>.  /api/health is public.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { nowIso, fmtDateTime, parseKstInput, parseBool, slugify, truncate, splitCaption, normalizeAiSummary, normalizeVideoInput, videoInputOrientation, firstBodyImage, normalizeArticleBody, normalizeQuotes, isGreetingPreservedArticle, formatReporterName } from '../util.mjs';
import { sanitizeArticleBody, sanitizePlainText, sanitizePlainFields } from '../text-norm.mjs';
import { parseRequest, sendJson, redirect, clientIp, isSameOrigin } from '../http.mjs';
import { checkApiKey, checkCsrf, getSessionUser, normalizeRole, canAccessAdmin, isAdminRole, canEditArticle, canDeleteComment } from '../auth.mjs';
import { issueCaptcha, verifyCaptcha } from '../captcha.mjs';
import { saveMedia, validatePhotoJpeg, deleteUploadByUrl, decodeBase64, sniffExt, extMime, IMAGE_EXTS, MEDIA_EXTS, registerPrivateMedia, deletePrivateMediaByUrl, deletePrivateMediaByName, promoteArticleImage, sweepDueEmbargoImages, isPrivateMediaUrl, privateMediaName, privateMediaRow, privateMediaFile, foreignTenantId, copyImageToPrivateMedia } from '../uploads.mjs';
import { MEDIA_CATEGORIES, MEDIA_AUTO_PRIORITY, normalizeMediaCategory, normalizeKeywords, listMedia, insertMedia, mediaPublic } from '../media.mjs';
import { BANNER_POSITIONS, EFFECTIVE_TIME_SQL, VISIBLE_SQL, isPhantomRoot, getAllSettings, initialViews } from '../db.mjs'; // v14.89: initialViews(신규 기사 초기 조회수)
import * as store from '../store.mjs';
import { clearHomeCache } from '../home-cache.mjs';
import { ADSENSE_STANDARD_VERSION, ADSENSE_STANDARD_RULES, ADSENSE_STANDARD_SLOTS, syncStandardAdsenseBanners } from '../adsense-standard.mjs'; // v15.38: 애드센스 표준 배치 규격
import { liveView, triggerLiveEndedCheck } from '../live.mjs'; // v14.99: 🔴 LIVE 생중계 상태 API
// v14.85: 포털 제휴 — 기사 공개·수정·삭제 뒤 뉴스랭키 전송(환경변수 NEWSRANKEY_KEY 있을 때만 · 응답은 막지 않음)
import { notifyArticleChanged } from '../syndication.mjs';
import { siteUrlOf } from '../views/layout.mjs';
import { watermarkFromSettings, saveArticleWatermark, getArticleWatermark } from '../watermark.mjs'; // v15.12: 사진 워터마크(API watermark 플래그)
import {
  AI_SOURCE_MIN_CHARS, AI_SOURCE_MAX_CHARS, AI_NOT_CONFIGURED_MESSAGE,
  normalizeDraftType, getAiQuota, publicUsage, recordAiUsage, generateArticleDraft, generateArticleSummary, validateRewrite, AI_EDIT_ALLOWED,
  aiConfigured, licenseConfig, generateLicensedDraft, clearAiQuotaCache,
} from '../ai.mjs';

function str(v, max = 500) {
  if (v == null) return '';
  return String(v).trim().slice(0, max);
}

// video_ratio(16:9 · 9:16) 입력을 article.video_orientation(wide · shorts) 값으로 변환한다.
const RATIO_KEYS = ['video_ratio', 'videoRatio', 'video_aspect', 'aspect_ratio', 'aspectRatio'];
function ratioToOrientation(f) {
  const r = pick(f, RATIO_KEYS, 20).replace(/\s+/g, '').toLowerCase();
  if (['16:9', '16/9', '16x9', 'wide', 'horizontal', 'landscape'].includes(r)) return 'wide';
  if (['9:16', '9/16', '9x16', 'shorts', 'vertical', 'portrait'].includes(r)) return 'shorts';
  return '';
}

function apiError(res, status, code, message, extra = {}) {
  return sendJson(res, status, { ok: false, error: code, message, ...extra });
}

function hasField(f, keys) {
  for (const k of keys) if (Object.prototype.hasOwnProperty.call(f, k) && f[k] !== undefined) return true;
  return false;
}

function pick(f, keys, max = 500) {
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(f, k) && f[k] !== undefined && f[k] !== null) return str(f[k], max);
  }
  return '';
}

// Like pick(), but accepts a JSON array of lines (['줄1','줄2','줄3']) and joins them with newlines.
function onjoSubtitleValid(text){return text.split(/\r?\n/).length<=2&&text.split(/\r?\n/).every(line=>line.length<=40);}
function isOnjoExternal(externalId){return /^onjo-[a-f0-9]{64}$/.test(String(externalId||''));}
function pickLines(f, keys, max = 4000) {
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(f, k) || f[k] === undefined || f[k] === null) continue;
    const v = f[k];
    if (Array.isArray(v)) return v.map((x) => String(x ?? '').trim()).filter(Boolean).join('\n').slice(0, max);
    return String(v).trim().slice(0, max);
  }
  return '';
}

// v14.58: 온조 API 작성자 지정 입력 — author_user_id(정본)와 reporter_id(별칭)를 같은 의미로 받는다.
//   둘 이상이 함께 왔는데 값이 서로 다르면 충돌(conflicting_author_user_id)로 거부한다.
function apiAuthorIdInput(f) {
  const keys = ['author_user_id', 'authorUserId', 'reporter_id', 'reporterId'];
  const vals = [];
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(f, k) && f[k] !== undefined && f[k] !== null) vals.push({ k, v: String(f[k]).trim() });
  }
  if (!vals.length) return { present: false, conflict: false, value: '' };
  const uniq = [...new Set(vals.map((x) => x.v))];
  if (uniq.length > 1) return { present: true, conflict: true, value: '', keys: vals.map((x) => x.k) };
  return { present: true, conflict: false, value: uniq[0] };
}

function apiKeyFromReq(req) {
  const h = req.headers['x-api-key'];
  if (h) return String(h).trim();
  const auth = String(req.headers.authorization || '');
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  return m ? m[1].trim() : '';
}

// v14.58: 요청 처리 중 새로 만든 비공개 사진(사용 전) 정리 — INSERT/UPDATE 직전 재검증 실패 시 사용.
function cleanupNewPrivateMedia(tenant, db, names) {
  for (const n of names || []) { try { deletePrivateMediaByName(tenant, db, n); } catch { /* ignore */ } }
}

function authorized(ctx) {
  return checkApiKey(apiKeyFromReq(ctx.req), ctx.settings.api_key);
}

function articleFullUrl(settings, id) {
  const base = siteUrlOf(settings);
  const path = `/article/${id}`;
  return base ? `${base}${path}` : path;
}

function articlePublic(settings, a) {
  return {
    id: a.id,
    external_id: a.external_id || null,
    title: a.title,
    subtitle: a.subtitle,
    body_prefix: !!a.body_prefix,
    ai_summary: a.ai_summary || '',
    tags: a.tags || '',
    status: a.status,
    category: a.category_slug ? { slug: a.category_slug, name: a.category_name } : null,
    secondary_category: a.secondary_category_slug ? {slug:a.secondary_category_slug,name:a.secondary_category_name} : null,
    reporter: a.reporter,
    author_user_id: a.author_user_id == null || a.author_user_id === '' ? null : Number(a.author_user_id),
    article_type: a.article_type,
    video_url: a.video_url || null, video_orientation: a.video_orientation || '', representative_image: a.image || null,
    image: a.image || null, image_layout: a.image_layout || "", image_align: a.image_align || '', image_width: Number(a.image_width || 0) || 0, body_layout: a.body_layout || "", body_align: ['left','center','right'].includes(a.body_align) ? a.body_align : 'justify',
    is_top: !!a.is_top,
    is_breaking: !!a.is_breaking,
    is_main_photo: !!a.is_main_photo,
    is_main_video: !!a.is_main_video,
    published_at: a.published_at,
    embargo_at: a.embargo_at,
    effective_at: a.effective_at,
    created_at: a.created_at,
    updated_at: a.updated_at,
    legacy_idxno: a.legacy_idxno == null ? null : Number(a.legacy_idxno),
    url: articleFullUrl(settings, a.id),
  };
}

function normStatus(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (['published', 'publish', 'now', '즉시출력', '즉시', '출력', '출력됨'].includes(s)) return 'published';
  if (['draft', 'pending', '등록대기', '출력대기', '대기', 'hold'].includes(s)) return 'draft';
  if (['embargo', 'reserved', 'scheduled', 'schedule', '엠바고', '예약'].includes(s)) return 'embargo';
  return null;
}

function normArticleType(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (['photo', '포토', '포토뉴스', 'image'].includes(s)) return 'photo';
  if (['video', '영상', 'shorts', '쇼츠', 'youtube', '유튜브'].includes(s)) return 'video';
  if (['news', 'article', '기사', '일반'].includes(s)) return 'news';
  return null;
}

// v14.47/14.52: 본문 정렬 — 'justify'(양쪽·기본) | 'left' | 'center' | 'right'. 빈 값은 기본(justify), 그 밖의 값은 'invalid'.
function normBodyAlign(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s || ['justify', 'both', 'full', '양쪽', '양쪽정렬', '양쪽 정렬'].includes(s)) return 'justify';
  if (['left', 'align-left', 'align_left', '왼쪽', '왼쪽정렬', '왼쪽 정렬'].includes(s)) return 'left';
  if (['center', 'centre', 'align-center', 'align_center', '가운데', '가운데정렬', '가운데 정렬'].includes(s)) return 'center';
  if (['right', 'align-right', 'align_right', '오른쪽', '오른쪽정렬', '오른쪽 정렬'].includes(s)) return 'right';
  return 'invalid';
}
// v14.52: 대표 이미지 배치·크기 프리셋 whitelist
const IMAGE_ALIGNS = ['', 'left', 'center', 'right'];
const IMAGE_WIDTHS = [0, 160, 200, 320, 450, 550, 600, 100];
function normImageAlign(v) { const s = String(v ?? '').trim().toLowerCase(); return IMAGE_ALIGNS.includes(s) ? s : (s ? 'invalid' : ''); }
function normImageWidth(v) { const raw = String(v ?? '').trim(); if (!raw) return 0; const n = Number(raw); return IMAGE_WIDTHS.includes(n) ? n : 'invalid'; }

function resolveCategory(db, raw, { create = true } = {}) {
  const v = str(raw, 60);
  if (!v) return { id: null, created: false };
  const row = db.prepare('SELECT * FROM categories WHERE slug = ?').get(v)
    || db.prepare('SELECT * FROM categories WHERE lower(name) = lower(?)').get(v);
  if (row) return { id: row.id, created: false };
  // v14.20: ‘지역보도자료 > 충남도’처럼 ‘상위 > 하위’ 이름이 오면 새 1차 카테고리를 만들지 않고
  //         기존 상위 카테고리(지역 보도자료 등)의 하위 카테고리로 잇는다(메뉴에 ‘ > ’ 1차 카테고리가 생기지 않게).
  const norm = (x) => String(x || '').replace(/\s+/g, '').toLowerCase();
  const parts = v.split(/\s*[>›»]\s*/).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const all = db.prepare('SELECT * FROM categories ORDER BY sort, id').all();
    const parentName = parts[0];
    const childName = parts[parts.length - 1];
    const parent = all.find((c) => c.parent_id == null && norm(c.name) === norm(parentName))
      || all.find((c) => norm(c.name) === norm(parentName))
      || all.find((c) => c.parent_id == null && norm(c.slug) === norm(parentName));
    if (parent) {
      const child = all.find((c) => Number(c.parent_id) === Number(parent.id) && norm(c.name) === norm(childName))
        || all.find((c) => norm(c.name) === norm(childName)); // 다른 상위에 이미 있는 같은 이름의 하위 카테고리
      if (child) return { id: child.id, created: false };
      if (!create) return { id: null, created: false };
      let slug = slugify(`${parent.slug}-${childName}`) || `cat-${Date.now().toString(36)}`;
      if (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)) slug = `${slug}-${Math.floor(Date.now() / 1000) % 1000}`;
      const sortRow = db.prepare('SELECT COALESCE(MAX(sort), -1) AS m FROM categories WHERE parent_id = ?').get(parent.id);
      const info = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run(slug, childName.slice(0, 20) || '기타', Number(sortRow.m) + 1, parent.id, nowIso());
      return { id: Number(info.lastInsertRowid), created: true };
    }
    const byChild = all.find((c) => norm(c.name) === norm(childName));
    if (byChild) return { id: byChild.id, created: false };
    // 상위를 못 찾으면 하위 이름으로 새 카테고리(1차)로 만든다
    const created = (() => {
      const name = childName.slice(0, 20) || '기타';
      let slug = slugify(name) || `cat-${Date.now().toString(36)}`;
      if (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)) slug = `${slug}-${Math.floor(Date.now() / 1000) % 1000}`;
      const sortRow = db.prepare('SELECT COALESCE(MAX(sort), -1) AS m FROM categories').get();
      const info = db.prepare('INSERT INTO categories (slug, name, sort, created_at) VALUES (?, ?, ?, ?)').run(slug, name, Number(sortRow.m) + 1, nowIso());
      return { id: Number(info.lastInsertRowid), created: true };
    })();
    return created;
  }
  if (!create) return { id: null, created: false };
  let name = v.replace(/^[>\s]+/, '').slice(0, 20) || '기타';
  let slug = slugify(name) || `cat-${Date.now().toString(36)}`;
  if (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)) slug = `${slug}-${Math.floor(Date.now() / 1000) % 1000}`;
  const sortRow = db.prepare('SELECT COALESCE(MAX(sort), -1) AS m FROM categories').get();
  const info = db.prepare('INSERT INTO categories (slug, name, sort, created_at) VALUES (?, ?, ?, ?)').run(slug, name, Number(sortRow.m) + 1, nowIso());
  return { id: Number(info.lastInsertRowid), created: true };
}

function parseCaptionCredit(f, existing = {}) {
  let caption = hasField(f, ['image_caption', 'caption', 'photo_caption', 'imageCaption'])
    ? pick(f, ['image_caption', 'caption', 'photo_caption', 'imageCaption'], 200)
    : undefined;
  let credit = hasField(f, ['image_credit', 'credit', 'photo_source', 'photo_credit', 'imageCredit', 'source'])
    ? pick(f, ['image_credit', 'credit', 'photo_source', 'photo_credit', 'imageCredit', 'source'], 80)
    : undefined;
  const out = { caption: existing.image_caption || '', credit: existing.image_credit || '' };
  if (caption !== undefined) {
    const split = splitCaption(caption);
    out.caption = split.caption;
    if (split.credit) out.credit = split.credit;
  }
  if (credit !== undefined) out.credit = credit.replace(/^사진\s*=\s*/, '');
  return out;
}

/** Extract binary media from JSON base64 fields or multipart file fields. */
function extractMediaData(f, files) {
  for (const k of ['image', 'photo', 'banner', 'file']) {
    const file = files && files[k];
    if (file && file.data && file.data.length) return { data: file.data, source: 'multipart' };
  }
  for (const k of ['representative_image_base64', 'image_base64', 'imageBase64', 'photo_base64', 'photoBase64', 'banner_base64', 'bannerBase64', 'image', 'photo', 'banner']) {
    const v = f[k];
    if (typeof v !== 'string' || !v.trim()) continue;
    if (/^https?:\/\//i.test(v.trim())) continue;
    const data = decodeBase64(v);
    if (data && data.length) return { data, source: 'base64' };
  }
  return null;
}

function extractVideoData(f, files) {
  const file = files && files.video;
  if (file && file.data && file.data.length) return { data: file.data };
  for (const k of ['video_base64', 'videoBase64', 'video_file_base64', 'clip_base64']) {
    const v = f[k];
    if (typeof v === 'string' && v.trim() && !/^https?:\/\//i.test(v.trim())) {
      const data = decodeBase64(v);
      if (data && data.length) return { data };
    }
  }
  return null;
}

function cleanVideoUrl(v) {
  // v14.14: 유튜브·쇼츠 URL · /uploads/ mp4 · `<iframe … src="…">` HTML 전체를 video_url 하나로 정리
  return normalizeVideoInput(v).slice(0, 500);
}

function extractMediaUrl(f) {
  for (const k of ['representative_image_url', 'representativeImageUrl', 'image_url', 'imageUrl', 'photo_url', 'photoUrl', 'banner_url', 'bannerUrl', 'image', 'photo', 'banner']) {
    const v = f[k];
    if (typeof v !== 'string') continue;
    const t = v.trim();
    if (/^https?:\/\/[^\s]+$/i.test(t)) return t.slice(0, 600);
    // v14.58: 이 사이트 안의 사진방·업로드 경로(/uploads/…)도 사진 URL 로 받는다.
    if (/^\/uploads\/[A-Za-z0-9_\-./]+$/.test(t)) return t.slice(0, 600);
  }
  return '';
}

// v13: 굿뉴스365 구 CMS 기사번호(legacy_idxno · wr_4 → /news/articleView.html?idxno=N 매핑).
//   값이 없으면 undefined(변경 없음), 빈 값이면 null(매핑 해제), 양의 정수면 그 값.
function parseLegacyIdxno(f, keys = ['legacy_idxno', 'legacyIdxno', 'idxno', 'wr_4']) {
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(f, k)) continue;
    const v = f[k];
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    if (!s) return null;
    const n = Number(s);
    return Number.isInteger(n) && n > 0 ? n : null;
  }
  return undefined;
}

/* ---------------------------------- health ---------------------------------- */

export function health(ctx, res) {
  sendJson(res, 200, {
    ok: true,
    status: 'ok',
    service: 'news-template',
    version: '1.0.0', article_image_layouts: ['left_200','left_420'], article_video_urls: 'https-youtube-or-local-upload', article_video_photo_layout: 'video-body-photo', category_mapping: 'existing-only', secondary_category_mapping: true, headline_assignment: 'manual-only', article_body_layouts: ['greeting_box'], article_body_aligns: ['justify','left','center','right'], article_image_aligns: ['left','center','right'], article_image_widths: [160,200,320,450,550,600,100], article_patch_revision: 'text-v1', article_photo_patch: 'photo-v1', article_photo_empty: 'empty-v1',
    reporters_api: 'v1', private_media: 'auth-v1', tenant_media_path: 'tenants/<tenant_id>/v1', host_guard: 'v1', author_user_id_api: 'v1',
    tenant: { slug: ctx.tenant.slug, name: ctx.settings.site_name, domain: ctx.settings.domain, site_type: ctx.settings.site_type },
    time: nowIso(), last_edited: ctx.lastEd ? fmtDateTime(ctx.lastEd) : "",
  });
}

/* ---------------------------------- articles ---------------------------------- */

export async function createArticle(ctx, res) {
  if (!authorized(ctx)) return apiError(res, 401, 'unauthorized', 'API 키가 필요합니다. X-API-Key 헤더를 확인하세요.');
  let body;
  try { body = await parseRequest(ctx.req, 30 * 1024 * 1024); } catch (e) {
    return apiError(res, e.status || 400, 'bad_request', e.status === 413 ? '요청 본문이 너무 큽니다. (최대 30MB)' : '요청을 읽을 수 없습니다.');
  }
  const f = body.fields || {};
  const files = body.files || {};
  // v14.93: 제목·부제·캡션·대체문구·AI 요약 자동 평문 정제(HTML 태그·주석·제로폭·마크다운 흔적·굽은따옴표)
  sanitizePlainFields(f);
  if (body.json && typeof body.json === 'object') sanitizePlainFields(body.json);

  // v14.74: 직선따옴표 공통 정규화 — 제목·부제·캡션/alt 와 (원문 보존 기사가 아니면) 본문에 적용.
  const title = normalizeQuotes(pick(f, ['title', 'headline', 'subject'], 200));
  if (!title) return apiError(res, 400, 'missing_title', 'title(제목)은 필수입니다.');
  // v14.48: 본문 앞 [제호] 말머리 뒤 공백 1칸 · 줄 안 연속 공백 1칸 정리
  const bodyLayout = pick(f, ['body_layout'], 20);
  // v14.93: 본문 자동 정제 — 한글·워드 태그/서식·AI 흔적 제거(신년사·인사말 원문은 굽은따옴표 보존)
  const bodyGreeting = isGreetingPreservedArticle(title, bodyLayout);
  const bodyTextRaw = normalizeArticleBody(sanitizeArticleBody(normalizeArticleBody(pick(f, ['body', 'content', 'text'], 100000)), { preserveQuotes: bodyGreeting }));
  // v14.74: 신년사·송년사·인사말 원문 보존 기사(제목에 신년사/송년사/인사말 · body_layout=greeting_box)는 본문 원문 유지
  const bodyText = isGreetingPreservedArticle(title, bodyLayout) ? bodyTextRaw : normalizeQuotes(bodyTextRaw);
  if(bodyLayout && bodyLayout !== 'greeting_box')return apiError(res,400,'invalid_body_layout','지원하지 않는 본문 배치입니다.');
  // v14.47: 본문 정렬(선택 필드) — 생략하면 기본 'justify'(양쪽 정렬), 'left'만 왼쪽 정렬
  const bodyAlign = normBodyAlign(pick(f, ['body_align', 'bodyAlign'], 20));
  if (bodyAlign === 'invalid') return apiError(res, 400, 'invalid_body_align', 'body_align 값은 justify(양쪽)·left(왼쪽)·center(가운데)·right(오른쪽)만 허용합니다.');
  if (!bodyText) return apiError(res, 400, 'missing_body', 'body(본문)는 필수입니다.');

  const externalId = pick(f, ['external_id', 'externalId', 'source_id', 'sourceId'], 120) || null;
  if (externalId) {
    const dup = store.getArticleByExternalId(ctx.db, externalId);
    if (dup) return sendJson(res, 200, { ok: true, duplicated: true, id: dup.id, status: dup.status, url: articleFullUrl(ctx.settings, dup.id), article: articlePublic(ctx.settings, dup) });
  }

  // v14.74: 직선따옴표 정규화(부제)
  const subtitle = normalizeQuotes(pickLines({...f,...(body.json||{})}, ['subtitle', 'sub_headline', 'summary'], 300));
  if(isOnjoExternal(externalId)&&!onjoSubtitleValid(subtitle))return apiError(res,400,'invalid_subtitle','부제는 최대 2줄, 줄당 40자까지 입력하세요.');

  const status = hasField(f, ['status']) ? normStatus(f.status) : (ctx.settings.default_status || 'published');
  if (!status) return apiError(res, 400, 'invalid_status', 'status 값은 published / draft / embargo 중 하나여야 합니다.');
  if(bodyLayout==='greeting_box'&&status!=='draft')return apiError(res,400,'greeting_draft_required','신년사·송년사는 출력대기로 등록해 주세요.');
  const embargoRaw = pick(f, ['embargo_at', 'embargoAt', 'publish_at', 'publishAt', 'reserved_at'], 60);
  const embargoAt = parseKstInput(embargoRaw);
  if (status === 'embargo' && !embargoAt) return apiError(res, 400, 'missing_embargo_at', 'status=embargo 일 때 embargo_at(예약 시각)이 필요합니다. 예: "2026-12-28 09:00"');
  // v14.78: 미래 엠바고 안전 가드(R23) — 해제 시각이 아직 오지 않은 엠바고 기사를 published 로 보내면 조기 공개를 막는다(미디어 저장 전).
  if (status === 'published' && embargoAt && Date.parse(embargoAt) > Date.now())
    return apiError(res, 409, 'embargo_not_over', '엠바고 해제 시각 전에는 출력할 수 없습니다. 해제 시각 이후에 출력하거나 status=embargo 로 예약하세요.', { embargo_at: embargoAt });

  const catRaw = pick(f, ['category_slug', 'categorySlug', 'category', 'section'], 120);
  const secRaw=pick(f,['category_secondary','secondary_category','secondary_category_slug'],120);
  let secId=null;if(secRaw&&secRaw.toUpperCase()!=='NONE'){secId=resolveCategory(ctx.db,secRaw).id;if(secId==null)return apiError(res,400,'unknown_secondary_category','2차 카테고리 매핑을 확인하세요.');}
  let catId = null;
  if(catRaw){catId=resolveCategory(ctx.db,catRaw).id;if(catId==null)return apiError(res,400,'unknown_category','카테고리 매핑을 확인하세요.');}

  let articleType = hasField(f, ['article_type', 'articleType', 'kind', 'media_type']) ? (normArticleType(pick(f, ['article_type', 'articleType', 'kind', 'media_type'], 20)) || 'news') : 'news';
  const videoRaw = pick(f, ['video_url', 'videoUrl', 'video', 'video_iframe', 'videoIframe', 'video_embed', 'videoEmbed'], 2000);
  let videoUrl = cleanVideoUrl(videoRaw);
  if(videoRaw&&!videoUrl)return apiError(res,400,'invalid_video_url','HTTPS 유튜브 주소 또는 유튜브 iframe을 입력해 주세요.');

  const { caption: captionRaw, credit } = parseCaptionCredit(f, {});
  // v14.74: 사진 캡션·alt 도 직선따옴표 통일
  const caption = normalizeQuotes(captionRaw);
  const imageAlt = normalizeQuotes(pick(f,['image_alt'],250));
  const imageLayout = pick(f, ['image_layout'], 20);
  if (imageLayout && !['left_200','left_420'].includes(imageLayout)) return apiError(res, 400, 'invalid_image_layout', '지원하지 않는 사진 배치입니다.');
  // v14.52: 대표 이미지 위치·크기 프리셋(선택) — 잘못된 값만 거절
  const imageAlign = normImageAlign(pick(f, ['image_align', 'imageAlign'], 20));
  if (imageAlign === 'invalid') return apiError(res, 400, 'invalid_image_align', 'image_align 값은 left·center·right 만 허용합니다.');
  const imageWidth = normImageWidth(pick(f, ['image_width', 'imageWidth'], 10));
  if (imageWidth === 'invalid') return apiError(res, 400, 'invalid_image_width', 'image_width 값은 160·200·320·450·550·600·100 만 허용합니다.');

  // v14.58: 온조 API 가 author_user_id(정본) 또는 reporter_id(별칭)로 기자 고유 ID를 직접 보내면 사진 저장 전에 먼저 검증한다.
  //   활성 reporter/admin 계정만 허용(reader·hq·미존재·비활성·비정수 → 400 invalid_author_user_id) · 두 값이 다르면 400 conflicting_author_user_id.
  let authorUserId;
  let authorAccount = null;
  const authorInput = apiAuthorIdInput(f);
  if (authorInput.conflict) return apiError(res, 400, 'conflicting_author_user_id', 'author_user_id와 reporter_id 값이 서로 다릅니다.');
  if (authorInput.present) {
    authorAccount = store.findActiveAuthorAccount(ctx.db, str(authorInput.value, 40));
    if (!authorAccount) return apiError(res, 400, 'invalid_author_user_id', 'author_user_id(또는 reporter_id)는 이 고객사의 활성 기자(reporter)·관리자(admin) 계정의 양의 정수 ID여야 합니다.');
    authorUserId = Number(authorAccount.id);
  }

  // media
  // v14.56: 등록대기(draft)·엠바고(embargo) 기사 사진은 비공개 보관(인증 라우트로만) — 공개(published) 기사만 공개 경로에 올린다.
  let image = '', imageSha = '', imageInputSha = '';
  const newPrivateNames = [];
  const media = extractMediaData(f, files);
  const mediaVisibility = status === 'published' ? 'public' : 'private';
  const mediaBaseUrl = siteUrlOf(ctx.settings);
  // v15.12: 워터마크 — watermark(boolean) 선택 플래그 · 생략 시 사이트 전체 기본값(watermark_enabled)
  const apiWmSettings = watermarkFromSettings(ctx.settings);
  const apiWmApply = hasField(f, ['watermark', 'apply_watermark']) ? parseBool(pick(f, ['watermark', 'apply_watermark'], 20), false) : apiWmSettings.enabled;
  const apiWmConfig = apiWmApply ? apiWmSettings : null;
  let mediaWatermarked = false;
  if (media) {
    try {
      const saved = await saveMedia(ctx.tenant, media.data, { allowed: IMAGE_EXTS, maxBytes: 20 * 1024 * 1024, articlePhoto: true, visibility: mediaVisibility, baseUrl: mediaBaseUrl, watermark: apiWmConfig });
      if (saved.privateName) newPrivateNames.push(saved.privateName);
      image = saved.url;
      imageSha = saved.sha256 || ''; imageInputSha = saved.inputSha256 || '';
      mediaWatermarked = saved.watermark === true;
    } catch (e) {
      return apiError(res, e.status || 400, 'invalid_image', e.message);
    }
  } else {
    const refUrl = extractMediaUrl(f);
    if (foreignTenantId(ctx.tenant, refUrl)) return apiError(res, 403, 'forbidden_tenant_media', '다른 고객사의 미디어 경로는 사용할 수 없습니다.');
    if (refUrl && mediaVisibility === 'private' && !isPrivateMediaUrl(refUrl)) {
      // v14.58: 등록대기·엠바고 기사 대표 사진을 URL(사진방 선택·직접 지정·외부)로 받으면 비공개 사본으로 보관한다.
      try {
        const copied = await copyImageToPrivateMedia(ctx.tenant, ctx.db, refUrl, { baseUrl: mediaBaseUrl });
        if (copied.privateName) newPrivateNames.push(copied.privateName);
        image = copied.url;
      } catch (e) {
        return apiError(res, e.status || 400, e.code || 'invalid_image', e.message || '이미지를 비공개 보관하지 못했습니다.');
      }
    } else {
      image = refUrl || firstBodyImage(bodyText);
    }
  }

  if (imageLayout && !image) return apiError(res, 400, 'missing_portrait_image', '좌측 사진 배치에는 이미지가 필요합니다.');
  // video clip (온조 컷 / 쇼츠 MP4)
  const videoMedia = extractVideoData(f, files);
  if (videoMedia) {
    try {
      const saved = await saveMedia(ctx.tenant, videoMedia.data, { allowed: ['mp4'], maxBytes: 28 * 1024 * 1024 });
      videoUrl = saved.url;
      if (!hasField(f, ['article_type', 'articleType', 'kind', 'media_type'])) articleType = 'video';
    } catch (e) {
      return apiError(res, e.status || 400, 'invalid_video', e.message);
    }
  }
  if (articleType === 'news' && videoUrl) articleType = 'video';
  // v14.19: 대표 사진이 비어 있으면 본문 HTML의 첫 <img> 를 대표 사진으로 자동 저장(목록·헤드라인·OG까지 사진 표시)
  if (!image) {
    const autoImg = firstBodyImage(bodyText);
    if (autoImg) image = autoImg;
  }
  let videoOrientation = pick(f, ['video_orientation', 'videoOrientation'], 20).toLowerCase();
  if (!videoOrientation) videoOrientation = ratioToOrientation(f);
  if (articleType === 'video' && !videoOrientation) videoOrientation = videoInputOrientation(videoRaw, videoUrl) || (/shorts/i.test(videoUrl) ? 'shorts' : 'wide');
  if (!['shorts', 'wide'].includes(videoOrientation)) videoOrientation = '';

  const isTop = 0;
  const isBreaking = parseBool(pick(f, ['is_breaking', 'isBreaking', 'breaking', 'urgent'], 10), false) ? 1 : 0;
  // v14.14: 노출 위치 — 포토(메인 포토 섹션) · 영상(메인 영상 섹션·영상 템플릿) 각각 분리
  const isMainPhoto = parseBool(pick(f, ['is_main_photo', 'isMainPhoto', 'main_photo', 'mainPhoto'], 10), false) ? 1 : 0;
  const isMainVideo = parseBool(pick(f, ['is_main_video', 'isMainVideo', 'main_video', 'mainVideo'], 10), false) ? 1 : 0;
  const bodyPrefix = bodyLayout==='greeting_box' ? 0 : hasField(f, ['body_prefix', 'bodyPrefix', 'use_name_prefix', 'useNamePrefix'])
    ? (parseBool(pick(f, ['body_prefix', 'bodyPrefix', 'use_name_prefix', 'useNamePrefix'], 10), true) ? 1 : 0)
    : (ctx.settings.use_name_prefix !== '0' ? 1 : 0);

  const now = nowIso();
  let publishedAt;
  if (status === 'published') publishedAt = parseKstInput(pick(f, ['published_at', 'publishedAt'], 60)) || now;
  else if (status === 'embargo') publishedAt = embargoAt;
  else publishedAt = null;

  const reporterInput = pick(f, ['reporter', 'author', 'byline'], 40);
  // v14.94: 기자명 통일 — 이름만 있으면 'OOO 기자'(이미 기자·특파원·편집국 등 직함·부서로 끝나면 그대로). 빈 값은 빈 값.
  let reporter = formatReporterName(reporterInput);
  let reporterEmail = pick(f, ['reporter_email', 'reporterEmail', 'author_email', 'authorEmail'], 80);
  // v14.58: author_user_id 가 있으면 그 계정을 기록하고, reporter/reporter_email 이 비어 있을 때만 계정 값으로 보조로 채운다
  //   (이미 보낸 값은 그대로 보존 — 데스크가 공용 이메일을 보내도 고유 ID 로 정확히 구분).
  if (authorAccount) {
    if (!reporter && authorAccount.name) reporter = formatReporterName(String(authorAccount.name));
    if (!reporterEmail && authorAccount.email) reporterEmail = String(authorAccount.email).slice(0, 80);
  } else {
    // v14.57: 작성자 계정(author_user_id) — 이름과 이메일이 둘 다 정확히 같은 활성 reporter/admin 계정이 단 1명일 때만 기록한다.
    //   공용 이메일을 함께 쓰는 계정끼리 섞이지 않도록, 모호하거나 맞는 계정이 없으면 NULL(→ 관리자 편집 전용)로 둔다.
    // v14.94: 계정 이름이 '박무숙 기자'로 저장돼 있어도 원래 이름('박무숙') 그대로 보내온 경우까지 찾는다(두 표기 모두 유일 매칭).
    authorUserId = store.resolveUniqueAuthorUserId(ctx.db, reporterInput, reporterEmail) || store.resolveUniqueAuthorUserId(ctx.db, reporter, reporterEmail);
  }

  const aiSummary = normalizeAiSummary(pickLines(f, ['ai_summary', 'aiSummary', 'ai_summary_lines', 'summary3'], 4000));
  const tags = pick(f, ['tags', 'tag', 'keywords'], 300);
  const legacyIdxno = parseLegacyIdxno(f);

  // Certify only an explicitly media-free fresh API creation; never infer from a legacy blank URL.
  const requestedPhoto=['representative_image_base64','image_base64','imageBase64','photo_base64','photoBase64','banner_base64','bannerBase64','representative_image_url','representativeImageUrl','image_url','imageUrl','photo_url','photoUrl','banner_url','bannerUrl','image','photo','banner'].some(k=>f[k]!=null&&String(f[k]).trim()!=='');
  const emptyConfirmed=/^onjo-[a-f0-9]{64}$/.test(externalId||'')&&!image&&!media&&!requestedPhoto&&!Object.keys(files).length&&!/<img\b/i.test(bodyText)&&!firstBodyImage(bodyText)&&articleType==='news'&&!videoUrl?1:0;
  // v14.58: 사진 저장·복사 등 모든 await 뒤 INSERT 직전 작성자 재검증 — 송고 도중 계정 비활성·역할 변경·이름 변경을 차단한다.
  if (authorInput.present) {
    const freshAuthor = store.findActiveAuthorAccount(ctx.db, authorInput.value);
    if (!freshAuthor) {
      cleanupNewPrivateMedia(ctx.tenant, ctx.db, newPrivateNames);
      return apiError(res, 400, 'invalid_author_user_id', 'author_user_id(또는 reporter_id) 계정이 더 이상 이 고객사의 활성 기자·관리자가 아닙니다.');
    }
    // v14.94: 이름 대조 — '기자'가 붙고 안 붙고만 다른 경우는 같은 사람으로 본다( formatReporterName 기준 · 다른 이름은 그대로 거부).
    if (reporterInput && formatReporterName(reporterInput) !== formatReporterName(freshAuthor.name)) {
      cleanupNewPrivateMedia(ctx.tenant, ctx.db, newPrivateNames);
      return apiError(res, 400, 'author_name_mismatch', '전달한 reporter 이름이 author_user_id 계정 이름과 일치하지 않습니다.');
    }
    authorUserId = Number(freshAuthor.id);
    if (!reporter) reporter = formatReporterName(String(freshAuthor.name || ''));
    if (!reporterEmail && freshAuthor.email) reporterEmail = String(freshAuthor.email).slice(0, 80);
  }

  // v14.89: 신규 기사 초기 조회수 — 요청에 views(0 이상 정수)를 명시했으면 그 값, 없으면 설정 initial_views(기본 0).
  const viewsPick = pick(f, ['views', 'view_count', 'viewCount'], 20);
  const viewsStart = (/^\d+$/.test(String(viewsPick).trim()))
    ? Math.min(100000000, parseInt(String(viewsPick).trim(), 10))
    : initialViews(ctx.settings || getAllSettings(ctx.db));
  const info = ctx.db.prepare(`INSERT INTO articles (external_id, title, subtitle, body, ai_summary, tags, category_id, secondary_category_id, reporter, reporter_email, author_user_id, status, embargo_at, published_at, created_at, updated_at, image, image_caption, image_credit, image_alt, image_sha256, image_input_sha256, image_empty_confirmed, image_layout, image_align, image_width, body_layout, body_align, is_top, is_breaking, is_main_photo, is_main_video, body_prefix, article_type, video_url, video_orientation, legacy_idxno, views, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'onjo-api')`)
    .run(externalId, title, subtitle, bodyText, aiSummary, tags, catId, secId, reporter, reporterEmail, authorUserId, status, status === 'embargo' ? embargoAt : null, publishedAt, now, now, image, caption, credit, imageAlt, imageSha, imageInputSha, emptyConfirmed, imageLayout, imageAlign, imageWidth, bodyLayout, bodyAlign, isTop, isBreaking, isMainPhoto, isMainVideo, bodyPrefix, articleType, videoUrl, videoOrientation, legacyIdxno === undefined ? null : legacyIdxno, viewsStart);
  const id = Number(info.lastInsertRowid);
  // v15.12: 기사별 워터마크 플래그·합성 기록 저장(API 송고분도 편집 화면에서 체크 상태를 볼 수 있도록)
  saveArticleWatermark(ctx.db, id, { apply: apiWmApply, applied: mediaWatermarked ? 1 : 0, appliedImage: mediaWatermarked ? image : '', at: now });
  // v14.56: 비공개 사진이면 private_media 에 기사 번호를 등록한다(공개 승격·공개 기사 익명 접근 판정에 사용).
  if (isPrivateMediaUrl(image)) registerPrivateMedia(ctx.db, privateMediaName(image), id);
  // 헤드라인 톱기사는 여러 기사를 동시에 지정할 수 있다(최신순 1→2→3→4위 자동 배치).

  const created = store.getArticle(ctx.db, id);
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 홈 캐시 즉시 무효화
  notifyArticleChanged(ctx, id); // v14.85: 뉴스랭키 new 전송(공개 기사일 때만)
  return sendJson(res, 201, { ok: true, id, status, url: articleFullUrl(ctx.settings, id), article: { ...articlePublic(ctx.settings, created), ...photoReceipt(created) } });
}

function photoRevision(a) {
  if (!a) return '';
  // All editorial values and the exact persisted representative image. Views are intentionally excluded.
  return crypto.createHash('sha256').update(JSON.stringify([
    a.id,a.external_id,a.source,a.title,a.subtitle,a.body,a.ai_summary,a.tags,a.reporter,a.reporter_email,
    a.category_id,a.secondary_category_id,a.status,a.embargo_at,a.published_at,a.created_at,a.updated_at,
    a.image,a.image_caption,a.image_credit,a.image_alt,a.image_sha256,a.image_input_sha256,a.image_layout,a.image_align,a.image_width,a.body_layout,a.body_align,
    a.body_prefix,a.article_type,a.video_url,a.video_orientation,a.legacy_idxno,a.is_top,a.is_breaking,a.is_main_photo,a.is_main_video,...(a.image_empty_confirmed===1?["empty-confirmed-v1"]:[])
  ])).digest('hex');
}
function photoState(a) {
  if(!a||a.source!=='onjo-api'||!/^onjo-[a-f0-9]{64}$/.test(a.external_id||''))return 'unknown';
  if(a.image&&/^[a-f0-9]{64}$/.test(a.image_sha256||'')&&/^[a-f0-9]{64}$/.test(a.image_input_sha256||''))return 'present-confirmed';
  if(a.image_empty_confirmed===1&&!a.image&&!a.image_sha256&&!a.image_input_sha256&&!/<img\b/i.test(a.body||'')&&!firstBodyImage(a.body)&&a.article_type==='news'&&!a.video_url)return 'empty-confirmed';
  return 'unknown';
}
function photoReceipt(a) {
  const state=photoState(a);
  return {body:a.body,photo_revision:photoRevision(a),image_state:state,...(state==='empty-confirmed'?{image:'',representative_image:''}:{}),image_sha256:a.image_sha256||'',image_input_sha256:a.image_input_sha256||'',
    image_caption:a.image_caption||'',image_credit:a.image_credit||'',image_alt:a.image_alt||'',photo_origin_onjo:a.source==='onjo-api'};
}
function validPhotoBaseline(a,j) {
  if(!a||a.source!=='onjo-api'||!/^onjo-[a-f0-9]{64}$/.test(a.external_id||'')||a.external_id!==j.expected_external_id||photoRevision(a)!==j.expected_photo_revision)return false;
  const state=photoState(a);
  if(j.expected_image_state==='empty-confirmed')return state==='empty-confirmed'&&j.expected_image_url===''&&j.expected_image_sha256==='';
  return state==='present-confirmed'&&(!j.expected_image_state||j.expected_image_state==='present-confirmed')&&a.image===j.expected_image_url&&a.image_sha256===j.expected_image_sha256;
}
function jpegSize(b) {
  if(!b||b.length<18||b[0]!==255||b[1]!==216||b.at(-2)!==255||b.at(-1)!==217)return null;
  let i=2,dims=null,scanned=false;
  const sof=new Set([192,193,194,195,197,198,199,201,202,203,205,206,207]);
  while(i<b.length-1) {
    if(b[i++]!==255)return null;
    while(i<b.length&&b[i]===255)i++;
    const marker=b[i++];
    if(marker===217)return i===b.length&&scanned?dims:null;
    if(marker===0||marker===216||(marker>=208&&marker<=215))return null;
    if(i+2>b.length)return null;
    const n=b.readUInt16BE(i);if(n<2||i+n>b.length)return null;
    if(sof.has(marker)){
      if(dims||n<11||n!==8+3*b[i+7])return null;
      dims={height:b.readUInt16BE(i+3),width:b.readUInt16BE(i+5)};
      if(dims.width<1||dims.width>800||dims.height<1||dims.height>1000)return null;
    }
    i+=n;
    if(marker===218){
      if(!dims||n<8)return null;
      let entropy=0;
      while(i<b.length-1){
        if(b[i]!==255){entropy++;i++;continue;}
        if(b[i+1]===0){entropy++;i+=2;continue;}
        if(b[i+1]>=208&&b[i+1]<=215){i+=2;continue;}
        if(b[i+1]===255){i++;continue;}
        break;
      }
      if(!entropy)return null;
      scanned=true;
    }
  }
  return null;
}
// Photo-only CAS: do NOT use generic PATCH; upload before the short transaction, then compare again under the write lock.
async function patchPhotoOnly(ctx,res,id,body) {
  const j=body.json;
  const allowed=['photo_only','expected_photo_revision','expected_external_id','expected_image_url','expected_image_sha256','expected_image_state','image_base64','image_caption','image_credit','image_alt','watermark'];
  const text=(k,max)=>typeof j?.[k]==='string'&&j[k].length<=max&&!/[\u0000-\u001f\u007f]/.test(j[k]);
  if(!j||j.photo_only!==true||Object.keys(j).some(k=>!allowed.includes(k))||Object.keys(body.files||{}).length||
    !/^onjo-[a-f0-9]{64}$/.test(j.expected_external_id||'')||!/^[a-f0-9]{64}$/.test(j.expected_photo_revision||'')||
    !text('expected_image_url',600)||!(j.expected_image_state==='empty-confirmed'?j.expected_image_url===''&&j.expected_image_sha256==='':(j.expected_image_state===undefined||j.expected_image_state==='present-confirmed')&&!!j.expected_image_url&&/^[a-f0-9]{64}$/.test(j.expected_image_sha256||''))||
    !text('image_caption',200)||!text('image_credit',80)||!text('image_alt',250)||!j.image_alt.trim()||
    !text('image_base64',28*1024*1024)||!j.image_base64)
    return apiError(res,400,'invalid_photo_patch','원본 사진 영수증과 사진 전용 수정값을 확인해 주세요.');
  // v14.93: 사진 캡션·대체문구 평문 정제(HTML 태그·제로폭·마크다운 흔적 제거 → 직선따옴표)
  j.image_caption = sanitizePlainText(j.image_caption);
  j.image_alt = sanitizePlainText(j.image_alt);
  // v14.74: 사진 전용 교체의 캡션·alt 도 직선따옴표 통일
  const photoCaption = normalizeQuotes(j.image_caption), photoAlt = normalizeQuotes(j.image_alt);
  if(!validPhotoBaseline(store.getArticle(ctx.db,id),j))return apiError(res,409,'article_changed','기자가 수정했거나 원본 사진 영수증이 달라 교체하지 않습니다.');
  const bytes=decodeBase64(j.image_base64);
  const dims=jpegSize(bytes);
  if(!bytes||sniffExt(bytes)!=='jpg'||!dims||dims.width<1||dims.height<1||dims.width>800||dims.height>1000||!validatePhotoJpeg(bytes))return apiError(res,400,'invalid_image','800×1000 이내 JPEG 사진이 필요합니다.');
  let saved;
  // v14.56: 공개(published) 기사 사진만 공개 경로에, 등록대기·엠바고 기사 사진은 비공개 보관
  const photoVis = (store.getArticle(ctx.db,id)?.status === 'published') ? 'public' : 'private';
  // v14.80: 후착 사진(photo_only) 교체도 일반 업로드와 같은 WebP(quality 85, 800×1000 이내)로 압축 저장한다 — preserveJpeg 우회 제거.
  // v15.12: watermark(boolean) 선택 플래그 — 생략 시 사이트 전체 기본값 · 이미 워터마크가 있는 사진은 마커로 이중 합성 방지
  const patchWmSettings = watermarkFromSettings(ctx.settings);
  const patchWmApply = Object.hasOwn(j, 'watermark') ? parseBool(j.watermark, false) : patchWmSettings.enabled;
  const patchWmConfig = patchWmApply ? patchWmSettings : null;
  try{saved=await saveMedia(ctx.tenant,bytes,{allowed:['jpg'],maxBytes:20*1024*1024,articlePhoto:true,visibility:photoVis,baseUrl:siteUrlOf(ctx.settings),watermark:patchWmConfig});}
  catch{return apiError(res,400,'invalid_image','사진을 저장하지 못했습니다.');}
  if(!saved?.url||!(/^[a-f0-9]{64}$/.test(saved.sha256||''))||!(/^[a-f0-9]{64}$/.test(saved.inputSha256||'')))
    return apiError(res,500,'photo_receipt_unavailable','저장된 사진을 검증하지 못했습니다.');
  // Never remove the previous image. If a user edits during upload, this new unreferenced media is safe to review/clean later.
  ctx.db.exec('BEGIN IMMEDIATE');
  try{
    const current=store.getArticle(ctx.db,id);
    if(!validPhotoBaseline(current,j)){ctx.db.exec('ROLLBACK');return apiError(res,409,'article_changed','사진 저장 중 기사가 변경되어 교체하지 않습니다.');}
    if(ctx.db.prepare('UPDATE articles SET image=?,image_caption=?,image_credit=?,image_alt=?,image_sha256=?,image_input_sha256=?,image_empty_confirmed=0,updated_at=? WHERE id=? AND external_id=? AND source=?').run(saved.url,photoCaption,j.image_credit,photoAlt,saved.sha256,saved.inputSha256,nowIso(),id,j.expected_external_id,'onjo-api').changes!==1)throw new Error('photo changed');
    const fresh=store.getArticle(ctx.db,id);
    ctx.db.exec('COMMIT');
    if (isPrivateMediaUrl(fresh.image)) registerPrivateMedia(ctx.db, privateMediaName(fresh.image), id);
    clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 후착 사진 CAS 교체 → 홈 캐시 즉시 무효화
    notifyArticleChanged(ctx, id); // v14.85: 사진 교체도 뉴스랭키 update
    return sendJson(res,200,{ok:true,id,updated:['image','image_caption','image_credit','image_alt'],article:{...articlePublic(ctx.settings,fresh),...photoReceipt(fresh)}});
  }catch{try{ctx.db.exec('ROLLBACK')}catch{}return apiError(res,500,'photo_patch_failed','사진 교체 결과를 확인할 수 없습니다.');}
}
export async function patchArticle(ctx, res, id) {
  if (!authorized(ctx)) return apiError(res, 401, 'unauthorized', 'API 키가 필요합니다.');
  const existing = store.getArticle(ctx.db, id);
  if (!existing) return apiError(res, 404, 'not_found', `기사 #${id}을(를) 찾을 수 없습니다.`);
  let body;
  try { body = await parseRequest(ctx.req, 30 * 1024 * 1024); } catch (e) {
    return apiError(res, e.status || 400, 'bad_request', e.status === 413 ? '요청 본문이 너무 큽니다. (최대 30MB)' : '요청을 읽을 수 없습니다.');
  }
  const f = body.fields || {};
  const files = body.files || {};
  // v14.93: 제목·부제·캡션·대체문구·AI 요약 자동 평문 정제(HTML 태그·주석·제로폭·마크다운 흔적·굽은따옴표)
  sanitizePlainFields(f);
  if (body.json && typeof body.json === 'object') sanitizePlainFields(body.json);
  if (Object.prototype.hasOwnProperty.call(f,'photo_only') || Object.prototype.hasOwnProperty.call(f,'expected_photo_revision')) return patchPhotoOnly(ctx,res,id,body);
  if (Object.prototype.hasOwnProperty.call(f,'expected_revision') || Object.prototype.hasOwnProperty.call(f,'expected_external_id')) {
    const allowed = ['expected_revision','expected_external_id','title','subtitle','body','ai_summary'];
    if (Object.keys(f).some(k=>!allowed.includes(k)) || Object.keys(files).length || !/^[a-f0-9]{64}$/.test(String(f.expected_revision||'')) || !String(f.expected_external_id||'').startsWith('onjo-'))
      return apiError(res,400,'invalid_revision_patch','원본 영수증과 텍스트 수정항목을 확인해 주세요.');
    const current=store.getArticle(ctx.db,id);
    if(!current || current.source!=='onjo-api' || current.external_id!==f.expected_external_id || withdrawalToken(current)!==f.expected_revision)
      return apiError(res,409,'article_changed','기자가 수정했거나 원본 영수증이 달라 자동 교체하지 않습니다.');
    // v14.74: 자동 텍스트 교체도 직선따옴표 통일(신년사·송년사·인사말 원문 보존 기사의 본문은 유지)
    const greetingRev=isGreetingPreservedArticle(current.title,current.body_layout)||isGreetingPreservedArticle(typeof f.title==='string'?f.title:'');
    const title=typeof f.title==='string'?normalizeQuotes(f.title):f.title, subtitle=typeof f.subtitle==='string'?normalizeQuotes(f.subtitle):(f.subtitle??''), textRaw=normalizeArticleBody(sanitizeArticleBody(normalizeArticleBody(f.body),{preserveQuotes:greetingRev})), text=greetingRev?textRaw:normalizeQuotes(textRaw), summary=f.ai_summary??'';
    if(typeof title!=='string'||!title.trim()||title.length>30||/[\r\n]/.test(title)||typeof subtitle!=='string'||subtitle.split(/\r?\n/).length>2||subtitle.split(/\r?\n/).some(x=>x.length>40)||typeof text!=='string'||!text.trim()||text.length>100000||typeof summary!=='string'||summary.length>60)
      return apiError(res,400,'invalid_article_text','제목·부제·본문 규격을 확인하세요.');
    ctx.db.prepare('UPDATE articles SET title=?,subtitle=?,body=?,ai_summary=?,image_empty_confirmed=0,updated_at=? WHERE id=?').run(title,subtitle,text,summary,nowIso(),id);
    const fresh=store.getArticle(ctx.db,id);
    clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 기사 텍스트 수정 → 홈 캐시 즉시 무효화
    notifyArticleChanged(ctx, id); // v14.85: 텍스트 수정도 뉴스랭키 update
    return sendJson(res,200,{ok:true,id,updated:['title','subtitle','body','ai_summary'],article:{...articlePublic(ctx.settings,fresh),body:fresh.body,revision:withdrawalToken(fresh)}});
  }
  const updated = [];
  const sets = [];
  const params = [];
  const newPrivateNames = [];
  let prevPrivateToDelete = '';
  let authorPatchInput = null;
  let reporterAutoFilled = false;
  let emailAutoFilled = false;
  const setVal = (col, val, key) => { sets.push(`${col} = ?`); params.push(val); updated.push(key || col); };
  const now = nowIso();

  // v14.78: 미래 엠바고 안전 가드(R23) — 사진 저장·공개 승격 등 미디어 처리 전에 먼저 검사한다.
  //   published 로 전환·유지하려는 요청인데 요청의 embargo_at 이 미래이거나, 기존 레코드의 미래 embargo_at 이 해제 전이면 409 로 거부한다.
  //   (요청에서 embargo_at 을 비워 보내도 기존 엠바고 해제 시각을 앞당겨 우회하지 못한다 — 해제 시각 이후에만 출력 가능)
  if (hasField(f, ['status']) ? normStatus(f.status) === 'published' : existing.status === 'published') {
    const reqEmbargoAt = hasField(f, ['embargo_at', 'embargoAt', 'publish_at', 'publishAt', 'reserved_at'])
      ? parseKstInput(pick(f, ['embargo_at', 'embargoAt', 'publish_at', 'publishAt'], 60)) : null;
    const nowMs = Date.now();
    const reqMs = reqEmbargoAt ? Date.parse(reqEmbargoAt) : NaN;
    const storedMs = existing.embargo_at ? Date.parse(String(existing.embargo_at)) : NaN;
    const reqBlocked = Number.isFinite(reqMs) && reqMs > nowMs;
    const storedBlocked = existing.status !== 'published' && Number.isFinite(storedMs) && storedMs > nowMs;
    if (reqBlocked || storedBlocked)
      return apiError(res, 409, 'embargo_not_over', '엠바고 해제 시각 전에는 출력할 수 없습니다. 해제 시각 이후에 출력하세요.', { embargo_at: storedBlocked ? existing.embargo_at : reqEmbargoAt });
  }

  if (hasField(f, ['title', 'headline', 'subject'])) {
    const t = normalizeQuotes(pick(f, ['title', 'headline', 'subject'], 200));
    if (!t) return apiError(res, 400, 'invalid_title', '제목은 비울 수 없습니다.');
    setVal('title', t);
  }
  if (hasField(f, ['subtitle', 'sub_headline', 'summary'])) {const subtitle=normalizeQuotes(pickLines({...f,...(body.json||{})},['subtitle','sub_headline','summary'],300));if(isOnjoExternal(existing.external_id)&&!onjoSubtitleValid(subtitle))return apiError(res,400,'invalid_subtitle','부제는 최대 2줄, 줄당 40자까지 입력하세요.');setVal('subtitle',subtitle);}
  if (hasField(f, ['ai_summary', 'aiSummary', 'ai_summary_lines', 'summary3'])) {
    setVal('ai_summary', normalizeAiSummary(pickLines(f, ['ai_summary', 'aiSummary', 'ai_summary_lines', 'summary3'], 4000)));
  }
  if (hasField(f, ['tags', 'tag', 'keywords'])) setVal('tags', pick(f, ['tags', 'tag', 'keywords'], 300));
  if (hasField(f, ['body', 'content', 'text'])) {
    const b0 = normalizeArticleBody(pick(f, ['body', 'content', 'text'], 100000));
    // v14.74: 직선따옴표 통일 — 신년사·송년사·인사말 원문 보존 기사(기존·새 제목·body_layout)는 본문 원문 유지
    const nextTitle = hasField(f, ['title', 'headline', 'subject']) ? pick(f, ['title', 'headline', 'subject'], 200) : String(existing.title || '');
    const greetingBody = isGreetingPreservedArticle(existing.title, existing.body_layout) || isGreetingPreservedArticle(nextTitle);
    // v14.93: 본문 자동 정제 — 한글·워드 태그/서식·AI 흔적 제거(신년사·인사말 원문은 굽은따옴표 보존)
    const b = normalizeArticleBody(sanitizeArticleBody(b0, { preserveQuotes: greetingBody }));
    if (!b) return apiError(res, 400, 'invalid_body', '본문은 비울 수 없습니다.');
    setVal('body', greetingBody ? b : normalizeQuotes(b));
  }
  // v14.94: 기자명 저장 통일 — 이름만 있으면 'OOO 기자'(직함·부서로 끝나면 그대로)
  if (hasField(f, ['reporter', 'author', 'byline'])) setVal('reporter', formatReporterName(pick(f, ['reporter', 'author', 'byline'], 40)));
  if (hasField(f, ['reporter_email', 'reporterEmail', 'author_email', 'authorEmail'])) setVal('reporter_email', pick(f, ['reporter_email', 'reporterEmail', 'author_email', 'authorEmail'], 80));
  // v14.58: author_user_id/reporter_id 직접 지정(PATCH) — 활성 reporter/admin 계정인지 검증. reporter/reporter_email 이 비어 있을 때만 보조로 채운다.
  {
    const authorInput = apiAuthorIdInput(f);
    if (authorInput.conflict) return apiError(res, 400, 'conflicting_author_user_id', 'author_user_id와 reporter_id 값이 서로 다릅니다.');
    if (authorInput.present) {
      const acct = store.findActiveAuthorAccount(ctx.db, str(authorInput.value, 40));
      if (!acct) return apiError(res, 400, 'invalid_author_user_id', 'author_user_id(또는 reporter_id)는 이 고객사의 활성 기자(reporter)·관리자(admin) 계정의 양의 정수 ID여야 합니다.');
      authorPatchInput = authorInput;
      setVal('author_user_id', Number(acct.id));
      const repIdx = updated.indexOf('reporter');
      if (repIdx >= 0) { if (!String(params[repIdx] || '').trim() && acct.name) { params[repIdx] = formatReporterName(String(acct.name)); reporterAutoFilled = true; } }
      else if (!String(existing.reporter || '').trim() && acct.name) { setVal('reporter', formatReporterName(String(acct.name))); reporterAutoFilled = true; }
      const emIdx = updated.indexOf('reporter_email');
      if (emIdx >= 0) { if (!String(params[emIdx] || '').trim() && acct.email) { params[emIdx] = String(acct.email).slice(0, 80); emailAutoFilled = true; } }
      else if (!String(existing.reporter_email || '').trim() && acct.email) { setVal('reporter_email', String(acct.email).slice(0, 80)); emailAutoFilled = true; }
    }
  }
  if (hasField(f, ['category', 'category_slug', 'categorySlug', 'section'])) {
    const raw = pick(f, ['category_slug', 'categorySlug', 'category', 'section'], 120);
    const cat=raw?resolveCategory(ctx.db,raw).id:null;if(raw&&cat==null)return apiError(res,400,'unknown_category','카테고리 매핑을 확인하세요.');setVal('category_id',cat);
  }
  if(hasField(f,['category_secondary','secondary_category','secondary_category_slug'])){const raw=pick(f,['category_secondary','secondary_category','secondary_category_slug'],120);const sec=raw&&raw.toUpperCase()!=='NONE'?resolveCategory(ctx.db,raw).id:null;if(raw&&raw.toUpperCase()!=='NONE'&&sec==null)return apiError(res,400,'unknown_secondary_category','2차 카테고리 매핑을 확인하세요.');setVal('secondary_category_id',sec);}
  if (hasField(f, ['article_type', 'articleType', 'kind'])) {
    const t = normArticleType(pick(f, ['article_type', 'articleType', 'kind'], 20));
    if (!t) return apiError(res, 400, 'invalid_article_type', 'article_type 값이 올바르지 않습니다.');
    setVal('article_type', t);
  }
  const videoKeys=['video_url','videoUrl','video','video_iframe','videoIframe','video_embed','videoEmbed'];
  if(hasField(f,videoKeys)){
    const raw=pick(f,videoKeys,2000),url=cleanVideoUrl(raw);
    if(raw&&!url)return apiError(res,400,'invalid_video_url','HTTPS 유튜브 주소 또는 유튜브 iframe을 입력해 주세요.');
    setVal('video_url',url);
    if(url&&existing.article_type==='news'&&!hasField(f,['article_type','articleType','kind']))setVal('article_type','video');
    if(!hasField(f,['video_orientation','videoOrientation',...RATIO_KEYS]))setVal('video_orientation',url?(videoInputOrientation(raw,url)||'wide'):'');
  }
  const vmediaPatch = extractVideoData(f, files);
  if (vmediaPatch) {
    try {
      const saved = await saveMedia(ctx.tenant, vmediaPatch.data, { allowed: ['mp4'], maxBytes: 28 * 1024 * 1024 });
      if (existing.video_url && existing.video_url.startsWith('/uploads/')) deleteUploadByUrl(ctx.tenant, existing.video_url);
      setVal('video_url', saved.url);
      if(existing.article_type==='news'&&!updated.includes('article_type'))setVal('article_type','video');
    } catch (e) {
      return apiError(res, e.status || 400, 'invalid_video', e.message);
    }
  }
  if (hasField(f, ['video_orientation', 'videoOrientation', ...RATIO_KEYS])) {
    let o = pick(f, ['video_orientation', 'videoOrientation'], 20).toLowerCase();
    if (!o) o = ratioToOrientation(f);
    setVal('video_orientation', ['shorts', 'wide'].includes(o) ? o : '');
  }
  // Headline is controlled only by the article editor.
  if (hasField(f, ['is_breaking', 'isBreaking', 'breaking', 'urgent'])) setVal('is_breaking', parseBool(pick(f, ['is_breaking', 'isBreaking', 'breaking', 'urgent'], 10), false) ? 1 : 0);
  if (hasField(f, ['is_main_photo', 'isMainPhoto', 'main_photo', 'mainPhoto'])) setVal('is_main_photo', parseBool(pick(f, ['is_main_photo', 'isMainPhoto', 'main_photo', 'mainPhoto'], 10), false) ? 1 : 0);
  if (hasField(f, ['is_main_video', 'isMainVideo', 'main_video', 'mainVideo'])) setVal('is_main_video', parseBool(pick(f, ['is_main_video', 'isMainVideo', 'main_video', 'mainVideo'], 10), false) ? 1 : 0);
  if (hasField(f, ['body_prefix', 'bodyPrefix', 'use_name_prefix', 'useNamePrefix'])) setVal('body_prefix', existing.body_layout==='greeting_box' ? 0 : parseBool(pick(f, ['body_prefix', 'bodyPrefix', 'use_name_prefix', 'useNamePrefix'], 10), true) ? 1 : 0);
  // v14.47/14.52: 본문 정렬 변경(선택) — 'justify' | 'left' | 'center' | 'right' 외 값은 400
  if (hasField(f, ['body_align', 'bodyAlign'])) {
    const ba = normBodyAlign(pick(f, ['body_align', 'bodyAlign'], 20));
    if (ba === 'invalid') return apiError(res, 400, 'invalid_body_align', 'body_align 값은 justify(양쪽)·left(왼쪽)·center(가운데)·right(오른쪽)만 허용합니다.');
    setVal('body_align', ba);
  }
  // v14.52: 대표 이미지 배치·크기 프리셋 변경(선택)
  if (hasField(f, ['image_align', 'imageAlign'])) {
    const ia = normImageAlign(pick(f, ['image_align', 'imageAlign'], 20));
    if (ia === 'invalid') return apiError(res, 400, 'invalid_image_align', 'image_align 값은 left·center·right 만 허용합니다.');
    setVal('image_align', ia);
  }
  if (hasField(f, ['image_width', 'imageWidth'])) {
    const iw = normImageWidth(pick(f, ['image_width', 'imageWidth'], 10));
    if (iw === 'invalid') return apiError(res, 400, 'invalid_image_width', 'image_width 값은 160·200·320·450·550·600·100 만 허용합니다.');
    setVal('image_width', iw);
  }
  if (hasField(f, ['legacy_idxno', 'legacyIdxno', 'idxno', 'wr_4'])) {
    const lv = parseLegacyIdxno(f);
    setVal('legacy_idxno', lv === undefined ? null : lv);
  }

  if (hasField(f, ['image_caption', 'caption', 'photo_caption', 'imageCaption', 'image_credit', 'credit', 'photo_source', 'photo_credit', 'imageCredit'])) {
    const cc = parseCaptionCredit(f, existing);
    setVal('image_caption', normalizeQuotes(cc.caption));
    setVal('image_credit', cc.credit);
  }
  // v14.78: image_alt 갱신(R57) — 일반 PATCH 에도 alt 를 받아 트림·직선따옴표 정규화 후 저장한다.
  //   (신년사·송년사·인사말 원문 보존 기사도 캡션·alt 는 직선 통일 — 본문만 원문 유지)
  if (hasField(f, ['image_alt'])) {
    setVal('image_alt', normalizeQuotes(pick(f, ['image_alt'], 250)));
  }

  // image replacement / removal
  // v14.56: 이번 수정으로 공개(published)가 되는 기사만 공개 경로에 올리고, 등록대기·엠바고 기사 사진은 비공개 보관한다.
  const nextStatusForMedia = hasField(f, ['status']) ? (normStatus(f.status) || existing.status) : existing.status;
  const patchMediaVisibility = nextStatusForMedia === 'published' ? 'public' : 'private';
  const clearImage = parseBool(pick(f, ['remove_image', 'removeImage', 'clear_image'], 10), false);
  if (clearImage) {
    if (existing.image && existing.image.startsWith('/uploads/')) deleteUploadByUrl(ctx.tenant, existing.image);
    if (isPrivateMediaUrl(existing.image)) prevPrivateToDelete = existing.image;
    setVal('image', '');
  }
  const media = extractMediaData(f, files);
  // v15.12: PATCH 사진 교체에도 watermark 선택 플래그 — 생략 시 사이트 전체 기본값
  const patchArtWmSettings = watermarkFromSettings(ctx.settings);
  const patchArtWmProvided = hasField(f, ['watermark', 'apply_watermark']);
  const patchArtWmApply = patchArtWmProvided ? parseBool(pick(f, ['watermark', 'apply_watermark'], 20), false) : patchArtWmSettings.enabled;
  const patchArtWmConfig = patchArtWmApply ? patchArtWmSettings : null;
  let patchArtWatermarked = false;
  let patchArtWmUsed = null;
  if (media) {
    try {
      const saved = await saveMedia(ctx.tenant, media.data, { allowed: IMAGE_EXTS, maxBytes: 20 * 1024 * 1024, articlePhoto: true, visibility: patchMediaVisibility, baseUrl: siteUrlOf(ctx.settings), watermark: patchArtWmConfig });
      if (saved.privateName) newPrivateNames.push(saved.privateName);
      if (existing.image && existing.image.startsWith('/uploads/')) deleteUploadByUrl(ctx.tenant, existing.image);
      if (isPrivateMediaUrl(existing.image) && existing.image !== saved.url) prevPrivateToDelete = existing.image;
      setVal('image', saved.url);
      patchArtWatermarked = saved.watermark === true;
      patchArtWmUsed = patchArtWmApply;
    } catch (e) {
      return apiError(res, e.status || 400, 'invalid_image', e.message);
    }
  } else {
    const url = extractMediaUrl(f);
    if (url) {
      if (foreignTenantId(ctx.tenant, url)) return apiError(res, 403, 'forbidden_tenant_media', '다른 고객사의 미디어 경로는 사용할 수 없습니다.');
      const prevImage = existing.image || '';
      let nextImageUrl = url;
      if (nextStatusForMedia !== 'published' && url !== prevImage && !isPrivateMediaUrl(url)) {
        // v14.58: 등록대기·엠바고 기사의 대표 사진을 URL(사진방 선택·직접 지정·외부)로 바꾸면 비공개 사본으로 보관한다.
        try {
          const copied = await copyImageToPrivateMedia(ctx.tenant, ctx.db, url, { baseUrl: siteUrlOf(ctx.settings) });
          if (copied.privateName) newPrivateNames.push(copied.privateName);
          nextImageUrl = copied.url;
        } catch (e) {
          return apiError(res, e.status || 400, e.code || 'invalid_image', e.message || '이미지를 비공개 보관하지 못했습니다.');
        }
      }
      if (isPrivateMediaUrl(prevImage) && prevImage !== nextImageUrl) prevPrivateToDelete = prevImage;
      setVal('image', nextImageUrl);
    }
  }
  // v14.19: 수정 뒤 대표 사진이 비어 있으면(지운 경우 포함) 본문 첫 <img> 를 대표 사진으로 자동 저장
  {
    const bodyProbe = hasField(f, ['body', 'content', 'text']) ? pick(f, ['body', 'content', 'text'], 100000) : String(existing.body || '');
    const imgIdx = sets.findIndex((x) => x.startsWith('image = '));
    const finalImage = imgIdx >= 0 ? params[imgIdx] : String(existing.image || '');
    if (!String(finalImage || '').trim()) {
      const autoImg = firstBodyImage(bodyProbe);
      if (autoImg) setVal('image', autoImg);
    }
  }

  // status / schedule
  let status = existing.status;
  if (hasField(f, ['status'])) {
    const s = normStatus(f.status);
    if (!s) return apiError(res, 400, 'invalid_status', 'status 값은 published / draft / embargo 중 하나여야 합니다.');
    status = s;
  }
  let embargoAt = existing.embargo_at || null;
  if (hasField(f, ['embargo_at', 'embargoAt', 'publish_at', 'publishAt', 'reserved_at'])) {
    embargoAt = parseKstInput(pick(f, ['embargo_at', 'embargoAt', 'publish_at', 'publishAt', 'reserved_at'], 60));
  }
  if (status !== existing.status || hasField(f, ['embargo_at', 'embargoAt', 'publish_at', 'publishAt'])) {
    if (status === 'embargo') {
      if (!embargoAt) return apiError(res, 400, 'missing_embargo_at', 'status=embargo 일 때 embargo_at(예약 시각)이 필요합니다.');
      setVal('status', 'embargo');
      setVal('embargo_at', embargoAt);
      setVal('published_at', embargoAt);
    } else if (status === 'published') {
      setVal('status', 'published');
      setVal('embargo_at', null);
      if (existing.status !== 'published' || !existing.published_at) setVal('published_at', parseKstInput(pick(f, ['published_at', 'publishedAt'], 60)) || now);
    } else {
      setVal('status', 'draft');
      setVal('embargo_at', null);
    }
  }
  if (hasField(f, ['published_at', 'publishedAt']) && status === 'published' && !updated.includes('published_at')) {
    const p = parseKstInput(pick(f, ['published_at', 'publishedAt'], 60));
    if (p) setVal('published_at', p);
  }

  // v14.58: 사진 저장·복사 등 모든 await 뒤 UPDATE 직전 작성자 재검증 — 처리 중 계정 비활성·역할 변경·이름 변경을 차단한다.
  if (authorPatchInput) {
    const freshAuthor = store.findActiveAuthorAccount(ctx.db, authorPatchInput.value);
    if (!freshAuthor) {
      cleanupNewPrivateMedia(ctx.tenant, ctx.db, newPrivateNames);
      return apiError(res, 400, 'invalid_author_user_id', 'author_user_id(또는 reporter_id) 계정이 더 이상 이 고객사의 활성 기자·관리자가 아닙니다.');
    }
    const providedName = hasField(f, ['reporter', 'author', 'byline']) ? pick(f, ['reporter', 'author', 'byline'], 40) : '';
    // v14.94: '기자' 부착 여부만 다른 이름은 같은 사람으로 본다(formatReporterName 기준 · 다른 이름은 그대로 거부).
    if (providedName && formatReporterName(providedName) !== formatReporterName(freshAuthor.name)) {
      cleanupNewPrivateMedia(ctx.tenant, ctx.db, newPrivateNames);
      return apiError(res, 400, 'author_name_mismatch', '전달한 reporter 이름이 author_user_id 계정 이름과 일치하지 않습니다.');
    }
    const repIdx = updated.indexOf('reporter');
    if (repIdx >= 0 && reporterAutoFilled) params[repIdx] = formatReporterName(String(freshAuthor.name || ''));
    const emIdx = updated.indexOf('reporter_email');
    if (emIdx >= 0 && emailAutoFilled) params[emIdx] = String(freshAuthor.email || '').slice(0, 80);
  }
  if (updated.includes('image')) { if (!updated.includes('image_alt')) setVal('image_alt',''); setVal('image_sha256',''); setVal('image_input_sha256',''); }
  if (!sets.length) return sendJson(res, 200, { ok: true, id, updated: [], article: articlePublic(ctx.settings, existing) });
  sets.push('image_empty_confirmed=0');
  setVal('updated_at', now, 'updated_at');
  params.push(id);
  ctx.db.prepare(`UPDATE articles SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  // v15.12: PATCH 사진 교체 시 기사별 워터마크 기록 갱신(새 사진 업로드·URL 교체 포함)
  if (updated.includes('image')) {
    const curWm = getArticleWatermark(ctx.db, id);
    const applyNow = patchArtWmUsed != null ? patchArtWmUsed : (curWm ? !!curWm.apply : watermarkFromSettings(ctx.settings).enabled);
    const newImg = String((store.getArticle(ctx.db, id) || {}).image || '');
    saveArticleWatermark(ctx.db, id, { apply: applyNow, applied: patchArtWatermarked ? 1 : 0, appliedImage: patchArtWatermarked ? newImg : '', at: now });
  }
  // v14.58: UPDATE 성공 뒤 이전 비공개 사진 정리(실패·중단 시 기존 사진이 깨지지 않도록 UPDATE 전에는 지우지 않는다)
  if (prevPrivateToDelete) {
    const curImg = String((store.getArticle(ctx.db, id) || {}).image || '');
    if (prevPrivateToDelete !== curImg) deletePrivateMediaByUrl(ctx.tenant, ctx.db, prevPrivateToDelete);
  }
  // v14.56: 비공개 사진 등록 · 공개 전환(또는 이미 해제된 엠바고) 시 공개 경로로 승격
  {
    let cur = store.getArticle(ctx.db, id);
    if (cur && isPrivateMediaUrl(cur.image)) {
      registerPrivateMedia(ctx.db, privateMediaName(cur.image), id);
      const visibleNow = cur.status === 'published' || (cur.status === 'embargo' && cur.embargo_at && Date.parse(cur.embargo_at) <= Date.now());
      if (visibleNow) {
        try { const promoted = await promoteArticleImage(ctx.tenant, ctx.db, cur, { baseUrl: siteUrlOf(ctx.settings) }); if (promoted) cur = store.getArticle(ctx.db, id); } catch { /* ignore */ }
      }
    }
  }
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 기사 수정 → 홈 캐시 즉시 무효화
  notifyArticleChanged(ctx, id); // v14.85: 뉴스랭키 new/update/delete(상태 변화 반영)
  const fresh = store.getArticle(ctx.db, id);
  return sendJson(res, 200, { ok: true, id, updated, url: articleFullUrl(ctx.settings, id), article: articlePublic(ctx.settings, fresh) });
}

export async function listArticles(ctx, res) {
  if (!authorized(ctx)) return apiError(res, 401, 'unauthorized', 'API 키가 필요합니다.');
  // v14.56: 엠바고 해제 시각이 지난 기사의 비공개 사진을 공개로 승격
  try { await sweepDueEmbargoImages(ctx.tenant, ctx.db); } catch { /* ignore */ }
  const status = ctx.query.get('status') || '';
  const limit = Math.min(100, Math.max(1, parseInt(ctx.query.get('limit') || '20', 10) || 20));
  const page = Math.max(1, parseInt(ctx.query.get('page') || '1', 10) || 1);
  const { rows, total } = store.adminArticleList(ctx.db, { status: ['published', 'draft', 'embargo'].includes(status) ? status : '', limit, offset: (page - 1) * limit });
  sendJson(res, 200, { ok: true, total, page, limit, articles: rows.map((a) => articlePublic(ctx.settings, a)) });
}

function withdrawalToken(a) {
  return crypto.createHash('sha256').update(JSON.stringify([a.id,a.external_id,a.title,a.subtitle,a.body,a.reporter,a.status,a.image,a.image_caption,a.image_credit,a.updated_at])).digest('hex');
}
export async function deleteOnjoArticle(ctx,res,id){
  if(!authorized(ctx))return apiError(res,401,'unauthorized','API 키가 필요합니다.');
  let request;try{request=await parseRequest(ctx.req,8192);}catch{return apiError(res,400,'bad_request','삭제 검증 정보를 읽을 수 없습니다.');}
  const f=request.fields||{};
  if(typeof f.external_id!=='string'||!/^onjo-[a-f0-9]{64}$/.test(f.external_id)||typeof f.title!=='string'||typeof f.reporter!=='string'||typeof f.withdrawal_token!=='string'||!/^\w{64}$/.test(f.withdrawal_token)||request.json?.confirm_withdrawal!==true)
    return apiError(res,400,'withdrawal_proof_required','온조 원본 식별자와 삭제 확인 정보가 필요합니다.');
  ctx.db.exec('BEGIN IMMEDIATE');
  try {
    const a=store.getArticle(ctx.db,id);
    if(!a){ctx.db.exec('ROLLBACK');return apiError(res,404,'not_found','기사를 찾을 수 없습니다.');}
    if(a.external_id!==f.external_id||a.title!==f.title||a.reporter!==f.reporter||a.status!=='draft'||withdrawalToken(a)!==f.withdrawal_token){ctx.db.exec('ROLLBACK');return apiError(res,409,'withdrawal_identity_mismatch','원 기사 또는 비공개 상태가 일치하지 않습니다.');}
    ctx.db.prepare('DELETE FROM article_comments WHERE article_id = ?').run(id);
    if(ctx.db.prepare("DELETE FROM articles WHERE id = ? AND external_id = ? AND status = 'draft'").run(id,a.external_id).changes!==1)throw Error('article changed');
    if(store.getArticle(ctx.db,id))throw Error('article remained');
    if(isPrivateMediaUrl(a.image))deletePrivateMediaByUrl(ctx.tenant,ctx.db,a.image);
    ctx.db.exec('COMMIT');
    clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 기사 삭제 → 홈 캐시 즉시 무효화
    notifyArticleChanged(ctx, id); // v14.85: 뉴스랭키에 보낸 적 있으면 delete
    return sendJson(res,200,{ok:true,deleted:true,id,external_id:a.external_id});
  }catch(e){try{ctx.db.exec('ROLLBACK');}catch{}return apiError(res,409,'withdrawal_not_verified','안전한 삭제를 확인할 수 없습니다.');}
}
export async function getArticleApi(ctx, res, id) {
  if (!authorized(ctx)) return apiError(res, 401, 'unauthorized', 'API 키가 필요합니다.');
  let a = store.getArticle(ctx.db, id);
  if (!a) return apiError(res, 404, 'not_found', `기사 #${id}을(를) 찾을 수 없습니다.`);
  // v14.56: 이미 공개된 기사인데 비공개 사진이 남아 있으면 공개 경로로 승격한다.
  if (isPrivateMediaUrl(a.image)) {
    const visibleNow = a.status === 'published' || (a.status === 'embargo' && a.embargo_at && Date.parse(a.embargo_at) <= Date.now());
    if (visibleNow) { try { await promoteArticleImage(ctx.tenant, ctx.db, a, { baseUrl: siteUrlOf(ctx.settings) }); a = store.getArticle(ctx.db, id); clearHomeCache(ctx.tenant && ctx.tenant.slug); } catch { /* ignore */ } }
  }
  sendJson(res, 200, { ok: true, article: {...articlePublic(ctx.settings, a),...photoReceipt(a),revision:withdrawalToken(a),withdrawal_token:withdrawalToken(a)} });
}

/* ---------------------------------- banners ---------------------------------- */

function normPosition(v) {
  const s = String(v ?? '').trim().toLowerCase();
  const map = {
    top: 'top', '상단': 'top', leaderboard: 'top', main: 'top',
    header: 'header', '헤더': 'header', '헤더우측': 'header',
    side: 'side', sidebar: 'side', '사이드': 'side', '사이드바': 'side',
    strip: 'strip', '띠': 'strip', '띠배너': 'strip',
    section: 'section', '섹션': 'section', '섹션아래': 'section', // v14.36: 섹션 아래 2열 띠배너
    main_mid: 'main_mid', mid_banner: 'main_mid', '메인중간': 'main_mid', '섹션위': 'main_mid', // v14.44
    home_bottom: 'home_bottom', main_bottom: 'home_bottom', '메인하단': 'home_bottom', // v14.44
    article_mid: 'article_mid', mid: 'article_mid', '본문중간': 'article_mid',
    article_bottom: 'article_bottom', bottom: 'article_bottom', '기사하단': 'article_bottom',
    list_bottom: 'list_bottom', listbottom: 'list_bottom', '목록하단': 'list_bottom',
    popup: 'popup', '팝업': 'popup', '메인팝업': 'popup', '메인 팝업': 'popup', modal: 'popup',
    wing_left: 'wing_left', left_wing: 'wing_left', '좌측날개': 'wing_left', '좌측 날개': 'wing_left',
    wing_right: 'wing_right', right_wing: 'wing_right', '우측날개': 'wing_right', '우측 날개': 'wing_right',
  };
  return map[s] || null;
}

export async function createBanner(ctx, res) {
  if (!authorized(ctx)) return apiError(res, 401, 'unauthorized', 'API 키가 필요합니다.');
  let body;
  try { body = await parseRequest(ctx.req, 30 * 1024 * 1024); } catch (e) {
    return apiError(res, e.status || 400, 'bad_request', e.status === 413 ? '요청 본문이 너무 큽니다. (최대 30MB)' : '요청을 읽을 수 없습니다.');
  }
  const f = body.fields || {};
  const files = body.files || {};

  const position = normPosition(pick(f, ['position', 'slot', 'placement'], 30));
  if (!position) return apiError(res, 400, 'invalid_position', `position 값이 올바르지 않습니다. (${Object.keys(BANNER_POSITIONS).join(' / ')})`);
  const title = pick(f, ['title', 'name', 'headline'], 120) || `${BANNER_POSITIONS[position].name} 배너`;
  let linkUrl = pick(f, ['link_url', 'linkUrl', 'link', 'url'], 600);
  if (linkUrl && !/^https?:\/\//i.test(linkUrl) && !linkUrl.startsWith('/')) return apiError(res, 400, 'invalid_link_url', 'link_url은 http:// 또는 https://로 시작해야 합니다.');
  const startsAt = parseKstInput(pick(f, ['starts_at', 'startsAt', 'start_at', 'startAt', 'from'], 60));
  const endsAt = parseKstInput(pick(f, ['ends_at', 'endsAt', 'end_at', 'endAt', 'to'], 60));
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) return apiError(res, 400, 'invalid_period', 'ends_at은 starts_at 이후여야 합니다.');

  // v14.44: 수동 Google AdSense 단위 배너 — ad_type 'adsense' 면 이미지 없이 data-ad-slot·크기·기기만으로 등록한다.
  const adType = String(pick(f, ['ad_type', 'adType', 'type'], 12) || '').toLowerCase() === 'adsense' ? 'adsense' : 'image';
  let adSlot = '', adWidth = 0, adHeight = 0, adFormat = '', device = 'all';
  if (adType === 'adsense') {
    adSlot = String(pick(f, ['ad_slot', 'adSlot', 'slot_id', 'slotId'], 20) || '').replace(/[^0-9]/g, '').slice(0, 20);
    if (!/^\d{6,20}$/.test(adSlot)) return apiError(res, 400, 'invalid_ad_slot', 'ad_slot(AdSense 광고 단위 숫자 번호)이 필요합니다.');
    adFormat = ['auto', 'fluid'].includes(String(pick(f, ['ad_format', 'adFormat', 'format'], 12) || '').toLowerCase()) ? String(pick(f, ['ad_format', 'adFormat', 'format'], 12)).toLowerCase() : '';
    const px = (v) => Math.max(0, Math.min(2000, parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10) || 0));
    adWidth = adFormat ? 0 : px(pick(f, ['ad_width', 'adWidth', 'width'], 8));
    adHeight = adFormat ? 0 : px(pick(f, ['ad_height', 'adHeight', 'height'], 8));
    if (!adFormat && !(adWidth > 0 && adHeight > 0)) return apiError(res, 400, 'missing_ad_size', '고정 크기 AdSense 광고는 ad_width·ad_height(px)가 필요합니다. (반응형은 ad_format=auto)');
    device = ['all', 'pc', 'mobile'].includes(String(pick(f, ['device'], 10) || '').toLowerCase()) ? String(pick(f, ['device'], 10)).toLowerCase() : 'all';
  }

  let image = '';
  let mediaType = 'image';
  const media = extractMediaData(f, files);
  if (media) {
    try {
      const saved = await saveMedia(ctx.tenant, media.data, { allowed: MEDIA_EXTS, maxBytes: 20 * 1024 * 1024 });
      image = saved.url;
      mediaType = saved.mediaType;
    } catch (e) {
      return apiError(res, e.status || 400, 'invalid_image', e.message);
    }
  } else {
    image = extractMediaUrl(f);
    if (!image && adType !== 'adsense') return apiError(res, 400, 'missing_image', 'image_base64 / 이미지 파일(multipart image) / image_url 중 하나가 필요합니다.');
    if (image) mediaType = /\.mp4(\?|$)/i.test(image) ? 'video' : (/\.gif(\?|$)/i.test(image) ? 'gif' : 'image');
  }

  const active = hasField(f, ['active', 'enabled']) ? (parseBool(pick(f, ['active', 'enabled'], 10), true) ? 1 : 0) : 1;
  const sort = Math.max(0, Math.min(999, parseInt(pick(f, ['sort', 'order'], 10) || '0', 10) || 0));

  // v5: 공고·안내 원문 (선택) — link_url이 없으면 배너 클릭 시 /banner/:id 원문 페이지로 연결된다.
  const noticeBody = pick(f, ['notice_body', 'noticeBody'], 5000);
  let noticeImage = '';
  let noticeData = null;
  const nf = files && files.notice_image;
  if (nf && nf.data && nf.data.length) noticeData = nf.data;
  else {
    for (const k of ['notice_image_base64', 'noticeImageBase64']) {
      const v = f[k];
      if (typeof v === 'string' && v.trim() && !/^https?:\/\//i.test(v.trim())) {
        const d = decodeBase64(v);
        if (d && d.length) { noticeData = d; break; }
      }
    }
  }
  if (noticeData) {
    try {
      const saved = await saveMedia(ctx.tenant, noticeData, { allowed: IMAGE_EXTS, maxBytes: 20 * 1024 * 1024 });
      noticeImage = saved.url;
    } catch (e) {
      return apiError(res, e.status || 400, 'invalid_image', e.message);
    }
  } else {
    const nu = pick(f, ['notice_image_url', 'noticeImageUrl'], 600);
    if (nu && (/^https?:\/\//i.test(nu) || /^\/uploads\/[A-Za-z0-9_\-./]+$/.test(nu))) noticeImage = nu;
  }

  const info = ctx.db.prepare('INSERT INTO banners (title, position, media_type, image, link_url, notice_body, notice_image, ad_type, ad_slot, ad_width, ad_height, ad_format, device, starts_at, ends_at, active, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(title, position, mediaType, image, linkUrl, noticeBody, noticeImage, adType, adSlot, adWidth, adHeight, adFormat, device, startsAt, endsAt, active, sort, nowIso());
  const id = Number(info.lastInsertRowid);
  const hasNotice = !!(noticeBody || noticeImage);
  clearHomeCache(ctx.tenant && ctx.tenant.slug); // v14.51: 배너 등록 → 홈 캐시 즉시 무효화
  return sendJson(res, 201, { ok: true, id, position, media_type: mediaType, ad_type: adType, ad_slot: adSlot, ad_width: adWidth, ad_height: adHeight, ad_format: adFormat, device, image, link_url: linkUrl, notice_body: noticeBody, notice_image: noticeImage, notice_url: hasNotice && !linkUrl ? `/banner/${id}` : null, active: !!active, starts_at: startsAt, ends_at: endsAt });
}

export function listBanners(ctx, res) {
  if (!authorized(ctx)) return apiError(res, 401, 'unauthorized', 'API 키가 필요합니다.');
  const rows = store.allBanners(ctx.db);
  sendJson(res, 200, { ok: true, banners: rows.map((b) => ({ id: b.id, title: b.title, position: b.position, media_type: b.media_type, ad_type: b.ad_type || 'image', ad_slot: b.ad_slot || '', ad_width: Number(b.ad_width) || 0, ad_height: Number(b.ad_height) || 0, ad_format: b.ad_format || '', device: b.device || 'all', image: b.image, link_url: b.link_url, notice_body: b.notice_body || '', notice_image: b.notice_image || '', notice_url: (!b.link_url && (String(b.notice_body || '').trim() || b.notice_image)) ? `/banner/${b.id}` : null, starts_at: b.starts_at, ends_at: b.ends_at, active: !!b.active, sort: b.sort })) });
}

/* ---------------------------------- v15.38: 애드센스 표준 배치 규격 ---------------------------------- */

/** GET /api/onjo/adsense-standard — 표준 슬롯 6종 규격과 이 사이트에 적용된 표준 배치 현황 */
export function getAdsenseStandard(ctx, res) {
  if (!authorized(ctx)) return apiError(res, 401, 'unauthorized', 'API 키가 필요합니다.');
  const applied = store.allBanners(ctx.db).filter((b) => String(b.title || '').startsWith('[온조 표준] '));
  sendJson(res, 200, {
    ok: true, version: ADSENSE_STANDARD_VERSION, rules: ADSENSE_STANDARD_RULES, slots: ADSENSE_STANDARD_SLOTS,
    applied: applied.map((b) => ({ id: b.id, title: b.title, position: b.position, ad_slot: b.ad_slot, ad_width: Number(b.ad_width) || 0, ad_height: Number(b.ad_height) || 0, device: b.device || 'all', active: !!b.active, sort: b.sort })),
  });
}

/** POST /api/onjo/adsense-standard — { slots: { home_mid_wide:{pc,mobile}, … } } 로 표준 배치 자동 반영(멱등) */
export async function applyAdsenseStandard(ctx, res) {
  if (!authorized(ctx)) return apiError(res, 401, 'unauthorized', 'API 키가 필요합니다.');
  let body;
  try { body = await parseRequest(ctx.req, 64 * 1024); } catch (e) { return apiError(res, e.status || 400, 'bad_request', '요청 본문을 읽을 수 없습니다.'); }
  let slots = null;
  if (body.json && body.json.slots && typeof body.json.slots === 'object') slots = body.json.slots;
  else if (body.fields && body.fields.slots) { try { slots = JSON.parse(body.fields.slots); } catch { slots = null; } }
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) return apiError(res, 400, 'invalid_slots', 'slots(JSON 객체)가 필요합니다. 예: {"slots":{"article_mid":{"pc":"1111111111","mobile":"2222222222"}}}');
  let r;
  try { r = syncStandardAdsenseBanners(ctx.db, slots); } catch (e) { return apiError(res, 400, 'invalid_adsense_standard', e.message); }
  clearHomeCache(ctx.tenant && ctx.tenant.slug);
  sendJson(res, 200, { ok: true, version: r.version, count: r.count, created: r.created, updated: r.updated, unchanged: r.unchanged });
}

/* ---------------------------------- 네티즌 의견 (article comments) ---------------------------------- */

/** 스팸방지 그림 문자 새 발급 — GET /api/captcha → { ok, token, svg_url } */
export function getCaptcha(ctx, res) {
  const c = issueCaptcha(ctx.settings.api_key || 'onjo-captcha');
  sendJson(res, 200, { ok: true, token: c.token, svg_url: c.svgUrl });
}

/** POST /api/articles/:id/comments — article_comments_enabled === '1'일 때만 허용 (+ 스팸방지 캡차 검증) */
export async function createComment(ctx, res, articleId) {
  if (String(ctx.settings.article_comments_enabled ?? '1') === '0') {
    return apiError(res, 403, 'comments_disabled', '이 언론사는 네티즌 의견(댓글) 기능을 사용하지 않습니다.');
  }
  const article = store.getVisibleArticle(ctx.db, Number(articleId), ctx.now);
  if (!article) return apiError(res, 404, 'not_found', '기사를 찾을 수 없습니다.');
  let body;
  try { body = await parseRequest(ctx.req, 32 * 1024); } catch (e) {
    return apiError(res, e.status || 400, 'bad_request', e.status === 413 ? '요청 본문이 너무 큽니다.' : '요청을 읽을 수 없습니다.');
  }
  const f = body.fields || {};
  // v14.55: 로그인한 회원(일반독자·기자·관리자·본사)은 계정 이름으로 작성(그림 문자 생략), 비로그인 댓글은 기존 캡차 방식을 그대로 유지한다.
  const sessionUser = getSessionUser(ctx.db, ctx.req);
  let authorName = String(f.author_name ?? f.authorName ?? f.name ?? '').trim();
  const content = String(f.content ?? f.body ?? '').trim();
  const token = String(f.captcha_token ?? f.captchaToken ?? '').trim();
  const answer = String(f.captcha_answer ?? f.captchaAnswer ?? f.captcha ?? '').trim();
  if (sessionUser) {
    authorName = String(sessionUser.displayName || sessionUser.username || '').trim();
  } else {
    if (authorName.length < 2 || authorName.length > 20) return apiError(res, 400, 'invalid_author', '작성자명은 2~20자로 입력해 주세요.');
  }
  if (!content) return apiError(res, 400, 'missing_content', '의견 내용을 입력해 주세요.');
  if (content.length > 300) return apiError(res, 400, 'content_too_long', '의견은 최대 300자까지 입력할 수 있습니다.');
  if (!sessionUser) {
    if (!token || !answer) return apiError(res, 400, 'missing_captcha', '스팸방지 그림 문자를 입력해 주세요.');
    if (!verifyCaptcha(ctx.settings.api_key || 'onjo-captcha', token, answer)) {
      return apiError(res, 400, 'invalid_captcha', '스팸방지 그림 문자가 올바르지 않습니다. 새 문자로 다시 시도해 주세요.');
    }
  }
  const ip = clientIp(ctx.req) || '';
  const ipHash = crypto.createHash('sha256').update(`${ctx.settings.api_key || 'onjo'}:${ip}`).digest('hex').slice(0, 32);
  const saved = store.addArticleComment(ctx.db, article.id, authorName.slice(0, 20), content.slice(0, 300), ipHash, sessionUser ? sessionUser.id : null);
  const count = store.countArticleComments(ctx.db, article.id);
  const canDelete = !!sessionUser && canDeleteComment(sessionUser, saved);
  return sendJson(res, 201, { ok: true, id: saved.id, count, can_delete: canDelete, comment: { id: saved.id, article_id: saved.article_id, author_name: saved.author_name, content: saved.content, created_at: saved.created_at, user_id: saved.user_id || null, can_delete: canDelete } });
}

/** DELETE /api/comments/:id — 로그인한 본인 댓글(또는 관리자·본사) 삭제. CSRF: X-CSRF-Token 헤더 또는 _csrf */
export async function deleteOwnComment(ctx, res, commentId) {
  const user = getSessionUser(ctx.db, ctx.req);
  if (!user) return apiError(res, 401, 'unauthorized', '로그인이 필요합니다.');
  if (!isSameOrigin(ctx.req)) return apiError(res, 403, 'forbidden', '허용되지 않은 요청입니다.');
  let csrf = String((ctx.req.headers && ctx.req.headers['x-csrf-token']) || '').trim();
  if (!csrf) {
    try { const body = await parseRequest(ctx.req, 16 * 1024); csrf = String((body.fields && body.fields._csrf) || '').trim(); } catch { /* ignore */ }
  }
  if (!checkCsrf(user, { _csrf: csrf })) return apiError(res, 403, 'csrf', '보안 토큰이 확인되지 않았습니다.');
  const comment = ctx.db.prepare('SELECT * FROM article_comments WHERE id = ?').get(Number(commentId) || 0);
  if (!comment) return apiError(res, 404, 'not_found', '의견을 찾을 수 없습니다.');
  if (!canDeleteComment(user, comment)) return apiError(res, 403, 'forbidden', '본인이 작성한 의견만 삭제할 수 있습니다.');
  ctx.db.prepare('DELETE FROM article_comments WHERE id = ?').run(comment.id);
  const count = store.countArticleComments(ctx.db, comment.article_id);
  return sendJson(res, 200, { ok: true, id: comment.id, article_id: comment.article_id, count });
}

/* ---------------------------------- v14.33: 관리자 AI 기사 자동 작성 (로그인 세션 + CSRF) ---------------------------------- */

/**
 * POST /api/admin/ai-draft  { source, type, _csrf }
 *  · 로그인 세션 + CSRF 토큰(헤더 X-CSRF-Token 또는 본문 _csrf) 필수 — AI API 키는 서버 환경변수만 사용한다.
 *  · 서버에서 월 한도(기본 300건)를 먼저 검사하고, 생성이 성공한 경우에만 +1건 기록한다.
 */
export async function adminAiUsage(ctx,res){
 const {req,db}=ctx;
 const u=getSessionUser(db,req);
 if(!u)return sendJson(res,401,{ok:false,error:'unauthorized'});
 if(!canAccessAdmin(u))return sendJson(res,403,{ok:false,error:'forbidden'});
 if(!isSameOrigin(req))return sendJson(res,403,{ok:false,error:'forbidden'});
 const q=await getAiQuota(db,getAllSettings(db),{tenantSlug:ctx.tenant?.slug||'',useCache:false});
 return sendJson(res,q.source==='license_unavailable'?503:200,{ok:q.source!=='license_unavailable',usage:publicUsage(q)});
}
// Free summary requests are separate from the article counter. Limit repeated calls per tenant.
const summaryStates = new WeakMap();
async function freeEditorSummary(db,source){
  let state=summaryStates.get(db);
  if(!state){state={cache:new Map(),busy:new Set(),times:[]};summaryStates.set(db,state);}
  const id=crypto.createHash('sha256').update(source).digest('hex'), now=Date.now();
  const cached=state.cache.get(id);if(cached&&now-cached.time<600000)return {status:200,summary:cached.summary};
  state.times=state.times.filter(t=>now-t<60000);
  if(state.busy.has(id)||state.times.length>=6||state.busy.size>=2)return {status:429,error:'summary_rate_limit'};
  state.times.push(now);state.busy.add(id);
  try{
    const result=await generateArticleSummary({source});
    if(!result.ok)return {status:502,error:result.error};
    if(state.cache.size>=200)state.cache.delete(state.cache.keys().next().value);
    state.cache.set(id,{summary:result.summary,time:now});
    return {status:200,summary:result.summary};
  }finally{state.busy.delete(id);}
}
export async function adminAiDraft(ctx, res) {
  const { req, db } = ctx;
  const user = getSessionUser(db, req);
  if (!user) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: '로그인이 필요합니다. 다시 로그인한 뒤 시도해 주세요.' });
  if (!canAccessAdmin(user)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: '접근 권한이 없습니다.' });
  if (!isSameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'forbidden', message: '허용되지 않은 요청입니다.' });
  let body;
  try { body = await parseRequest(req, 64 * 1024); } catch (e) {
    return sendJson(res, e && e.status === 413 ? 413 : 400, { ok: false, error: 'bad_request', message: '요청을 읽을 수 없습니다.' });
  }
  const f = body.fields || {};
  const csrf = String((req.headers && req.headers['x-csrf-token']) || f._csrf || '').trim();
  if (!checkCsrf(user, { _csrf: csrf })) return sendJson(res, 403, { ok: false, error: 'csrf', message: '보안 토큰이 확인되지 않았습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.' });

  const mode = String(f.mode || 'draft');
  if (!['draft','rewrite','summary'].includes(mode)) return sendJson(res,400,{ok:false,error:'invalid_mode'});
  let source = String(f.source ?? f.text ?? f.prompt ?? '').trim();
  let type = normalizeDraftType(f.type ?? f.draft_type ?? f.article_type ?? '');
  if(mode!=='draft'){
    const article=store.getArticle(db,Number(f.article_id)||0);
    if(!article)return sendJson(res,404,{ok:false,error:'article_not_found',message:'수정할 기사를 찾을 수 없습니다.'});
    if(!canEditArticle(user,article))return sendJson(res,403,{ok:false,error:'forbidden',message:'이 기사를 편집할 권한이 없습니다.'});
    const title=String(f.title||'').trim(), subtitle=String(f.subtitle||'').trim(), text=String(f.article_body||'').trim();
    if(text.length<AI_SOURCE_MIN_CHARS)return sendJson(res,400,{ok:false,error:'missing_source',message:'본문을 먼저 입력해 주세요.'});
    if(mode==='rewrite'){
      if(!AI_EDIT_ALLOWED.has(String(f.type||''))||!AI_EDIT_ALLOWED.has(type))return sendJson(res,400,{ok:false,error:'unsupported_style',message:'지원하는 기사 유형을 선택해 주세요.'});
      if(article.body_layout==='greeting_box'||/^(?:\[)?(?:신년사|송년사|인사말)/.test(article.title)||/^(?:\[)?(?:신년사|송년사|인사말)/.test(title))return sendJson(res,400,{ok:false,error:'greeting_protected',message:'신년사·송년사·인사말은 원문 보존 기사이므로 AI 재작성하지 않습니다.'});
      if(/<\/?[a-z][^>]*>/i.test(text))return sendJson(res,400,{ok:false,error:'embedded_media_protected',message:'본문 사진·영상 또는 HTML이 있는 기사는 자동 재교정 대신 직접 편집해 주세요. 사진과 영상 보호를 위한 제한입니다.'});
    }
    // HTML may contain internal image URLs. Do not send them to the AI summary service.
    const cleanText=mode==='summary'?text.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi,'').replace(/<[^>]+>/g,' '):text;
    source=[title,subtitle,cleanText].filter(Boolean).join('\n\n');
  }
  if (source.length < AI_SOURCE_MIN_CHARS) return sendJson(res, 400, { ok: false, error: 'missing_source', message: '보도자료나 메모 원문을 입력해 주세요.' });
  if (source.length > AI_SOURCE_MAX_CHARS) return sendJson(res, 400, { ok: false, error: 'source_too_long', message: `원문은 최대 ${AI_SOURCE_MAX_CHARS.toLocaleString('ko-KR')}자까지 입력할 수 있습니다.` });

  // v14.95: 선택한 자사 최근 연관 기사(최대 5건) — 서버가 자기 테넌트 DB에서 published 기사만 직접 읽어 AI 맥락으로 넘긴다(클라이언트 본문 신뢰 금지).
  //  · JSON 배열·JSON 문자열·쉼표 구분 모두 허용(parseRequest 가 배열을 JSON 문자열로 넘긴다).
  let relRaw = f.related_article_ids ?? f.related_ids ?? '';
  if (Array.isArray(relRaw)) relRaw = relRaw.join(',');
  relRaw = String(relRaw).trim();
  if (relRaw.startsWith('[')) { try { const arr = JSON.parse(relRaw); if (Array.isArray(arr)) relRaw = arr.join(','); } catch { /* 쉼표 구분으로 처리 */ } }
  const relIds = store.parseIdList(relRaw).slice(0, store.RECENT_RELATED_MAX_SELECT);
  const relatedContext = mode === 'draft' && relIds.length
    ? store.relatedContextArticles(db, relIds, { excludeId: Number(f.id || f.article_id || 0) || null })
    : [];
  const relatedContextPublic = relatedContext.map((r) => ({ id: r.id, title: r.title, url: r.url, published_at: r.published_at }));

  // 1) 월 한도 — 서버에서만 조회·검증한다. (초과 시 429, 생성·기록 없음)
  const settings = getAllSettings(db);
  const tenantSlug = (ctx.tenant && ctx.tenant.slug) || '';
  const quota = await getAiQuota(db, settings, { tenantSlug });
  const cfg = licenseConfig(process.env, tenantSlug);
  const usage = publicUsage(quota);
  // v14.42: 본사 무제한(ONJO_AI_UNLIMITED=1·한도 0/unlimited) — 한도 차단·라이선스 게이트 없이 작성하고 사용 건수만 기록한다.
  const unlimited = !!quota.unlimited;
  if(mode==='summary'){
    if(quota.source==='license_unavailable')return sendJson(res,503,{ok:false,error:'license_not_configured',message:'온조 라이선스 연결을 확인해 주세요.',usage});
    if(!aiConfigured(process.env))return sendJson(res,503,{ok:false,error:'ai_not_configured',message:AI_NOT_CONFIGURED_MESSAGE,usage});
    const r=await freeEditorSummary(db,source);
    if(r.status!==200)return sendJson(res,r.status,{ok:false,error:r.error,message:r.status===429?'잠시 후 다시 요약해 주세요.':'AI 요약 생성에 실패했습니다.',usage});
    return sendJson(res,200,{ok:true,ai_summary:r.summary,usage,charged:0});
  }
  const generate = async args=>{
    const gen=await generateArticleDraft({...args,rewrite:mode==='rewrite',oneCall:mode==='rewrite'||!!args.oneCall, relatedArticles: mode==='draft' ? relatedContext : []});
    if(mode==='rewrite'&&gen.ok&&!validateRewrite(source,gen.draft))return {ok:false,error:'rewrite_validation',message:'수치·인용·단서가 일치하지 않아 재교정을 취소했습니다.'};
    return gen;
  };
  if(cfg.configured && !unlimited){
    if(!aiConfigured(process.env))return sendJson(res,503,{ok:false,error:'ai_not_configured',message:AI_NOT_CONFIGURED_MESSAGE,usage});
    if(!cfg.writeReady)return sendJson(res,503,{ok:false,error:'license_not_configured',message:'온조 상용 라이선스 연결을 확인해 주세요.',usage});
    const result=await generateLicensedDraft(db,cfg,{source,type,siteName:settings.site_name||'',purpose:mode==='rewrite'?'rewrite':'article',relatedArticles: mode==='draft' ? relatedContext : [],generate});
    if(result.status!==200)return sendJson(res,result.status,{ok:false,error:result.error,message:'온조 AI 사용량 또는 작성 상태를 확인해 주세요.',usage});
    const gen=result.gen;
    if(mode==='rewrite')return sendJson(res,200,{ok:true,draft:{title:gen.draft.title,subtitle:gen.draft.subtitle,body:gen.draft.body},usage:result.usage,charged:result.reused?0:1});
    return sendJson(res,200,{ok:true,...gen.draft,draft:gen.draft,usage:result.usage,provider:gen.provider,model:gen.model,type:gen.type,related_context:relatedContextPublic,related_article_ids:relatedContextPublic.map(r=>r.id)});
  }
  if (!unlimited && quota.used >= quota.limit) {
    return sendJson(res, 429, { ok: false, error: 'quota_exceeded', message: `이번 달 AI 기사 작성 한도(${quota.limit}건)를 모두 사용했습니다. 다음 달에 다시 이용해 주세요.`, usage });
  }

  // 2) AI API 키(서버 환경변수 OPENAI_API_KEY 우선 · GEMINI_API_KEY 폴백) — 미설정이면 503, 0건 차감
  if (!aiConfigured(process.env)) {
    return sendJson(res, 503, { ok: false, error: 'ai_not_configured', message: AI_NOT_CONFIGURED_MESSAGE, usage });
  }

  // 3) 온조 기본지침으로 기사 초안 생성 (키는 응답·로그에 남기지 않는다)
  const gen = await generate({ source, type, siteName: settings.site_name || '', env: process.env });
  if (!gen.ok) {
    if (gen.error === 'ai_not_configured') return sendJson(res, 503, { ok: false, error: 'ai_not_configured', message: gen.message || AI_NOT_CONFIGURED_MESSAGE, usage });
    console.warn('[ai-draft] 생성 실패:', gen.detail || gen.error || gen.message);
    return sendJson(res, 502, { ok: false, error: 'ai_failed', message: gen.message || 'AI 기사 작성에 실패했습니다. 잠시 후 다시 시도해 주세요.', usage });
  }

  // 4) 성공한 경우에만 +1건 기록(재검증 포함 — 동시 요청으로 한도를 넘지 않게)
  const rec = recordAiUsage(db, {
    month: quota.month, limit: quota.limit ?? 0, usedBase: quota.used, unlimited,
    provider: gen.provider, model: gen.model, userId: user.id, username: user.username,
    inputChars: source.length, title: gen.draft.title,
  });
  if (!rec.ok && !unlimited) {
    return sendJson(res, 429, { ok: false, error: 'quota_exceeded', message: `이번 달 AI 기사 작성 한도(${rec.limit}건)를 모두 사용했습니다. 다음 달에 다시 이용해 주세요.`, usage: { month: quota.month, limit: rec.limit, used: rec.used, remaining: rec.remaining, source: quota.source } });
  }
  clearAiQuotaCache();
  const nextUsage = unlimited
    ? { month: quota.month, limit: null, used: rec.used, remaining: null, source: 'unlimited', unlimited: true }
    : { month: quota.month, limit: rec.limit, used: rec.used, remaining: rec.remaining, source: quota.source };
  if(mode==='rewrite')return sendJson(res,200,{ok:true,draft:{title:gen.draft.title,subtitle:gen.draft.subtitle,body:gen.draft.body},usage:nextUsage,charged:1});
  return sendJson(res, 200, {
    ok: true,
    title: gen.draft.title, subtitle: gen.draft.subtitle, ai_summary: gen.draft.ai_summary, body: gen.draft.body, tags: gen.draft.tags,
    image_caption: gen.draft.image_caption, image_credit: gen.draft.image_credit,
    draft: gen.draft,
    usage: nextUsage,
    provider: gen.provider, model: gen.model, type: gen.type,
    related_context: relatedContextPublic, related_article_ids: relatedContextPublic.map(r=>r.id),
  });
}

/* ---------------------------------- v14.43 📷 온조 사진방(미디어 보관함) API ---------------------------------- */
//  GET  /api/media-library?category=&q=&limit=&offset=&order=   — X-API-Key 또는 관리자 세션
//       기본 정렬(priority): 기관 전경 → 기관 로고 → 언론사 로고 → 현장·행사 → 기타, 같으면 최신순
//  POST /api/media-library   { title, category, keywords, image|photo|file(base64 또는 multipart) } 또는 { … image_url }
function uploadBaseName(filename) {
  const base = String(filename || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim();
  return base.slice(0, 100);
}
function mediaUrlField(v) {
  const s = String(v || '').trim();
  if (/^https?:\/\/[^\s]+$/i.test(s)) return s.slice(0, 600);
  if (/^\/uploads\/[A-Za-z0-9_\-./]+$/.test(s)) return s;
  return '';
}
function mediaAuth(ctx) {
  if (authorized(ctx)) return { ok: true, via: 'api_key' };
  const user = getSessionUser(ctx.db, ctx.req);
  // v14.55: 관리자 세션은 직원(기자·관리자·본사)만 — 일반독자(reader)는 사진방 API 접근 불가
  if (user && canAccessAdmin(user)) return { ok: true, via: 'session', user };
  return { ok: false };
}

export async function listMediaLibrary(ctx, res) {
  const auth = mediaAuth(ctx);
  if (!auth.ok) return apiError(res, 401, 'unauthorized', 'API 키(X-API-Key) 또는 관리자 로그인이 필요합니다.');
  const catRaw = pick({ category: ctx.query.get('category') ?? ctx.query.get('cat') ?? '' }, ['category'], 30);
  let category = '';
  if (catRaw) {
    const n = normalizeMediaCategory(catRaw);
    category = (n === '기타' && !/기타|etc|other/i.test(catRaw)) ? '' : n;
  }
  const q = pick({ q: ctx.query.get('q') ?? ctx.query.get('query') ?? ctx.query.get('keyword') ?? ctx.query.get('title') ?? '' }, ['q'], 100);
  const order = String(ctx.query.get('order') || ctx.query.get('sort') || '').toLowerCase() === 'recent' ? 'recent' : 'priority';
  const limitRaw = parseInt(ctx.query.get('limit') || '20', 10);
  const limit = Math.max(1, Math.min(100, Number.isFinite(limitRaw) ? limitRaw : 20));
  const offsetRaw = parseInt(ctx.query.get('offset') || '0', 10);
  const offset = Math.max(0, Number.isFinite(offsetRaw) ? offsetRaw : 0);
  const { rows, total } = listMedia(ctx.db, { category, q, order, limit, offset });
  return sendJson(res, 200, {
    ok: true,
    count: rows.length,
    total,
    query: { category: category || null, q, order, limit, offset },
    priority: MEDIA_AUTO_PRIORITY,
    items: rows.map(mediaPublic),
  });
}

export async function createMediaLibraryItem(ctx, res) {
  const { req } = ctx;
  const auth = mediaAuth(ctx);
  if (!auth.ok) return apiError(res, 401, 'unauthorized', 'API 키(X-API-Key) 또는 관리자 로그인이 필요합니다.');
  // v14.55: 사진방 업로드(POST)는 관리자·본사만 (기자 세션은 조회만)
  if (auth.via === 'session' && !isAdminRole(auth.user)) return apiError(res, 403, 'forbidden', '사진방 업로드는 관리자만 할 수 있습니다.');
  let body;
  try { body = await parseRequest(req, 40 * 1024 * 1024); } catch (e) {
    return apiError(res, e.status || 400, 'bad_request', e.status === 413 ? '요청 본문이 너무 큽니다. (최대 40MB)' : '요청을 읽을 수 없습니다.');
  }
  const f = body.fields || {};
  if (auth.via === 'session') {
    if (!isSameOrigin(req)) return apiError(res, 403, 'forbidden', '허용되지 않은 요청입니다.');
    const csrf = String((req.headers && req.headers['x-csrf-token']) || f._csrf || '').trim();
    if (!checkCsrf(auth.user, { _csrf: csrf })) return apiError(res, 403, 'csrf', '보안 토큰이 확인되지 않았습니다.');
  }
  const files = body.files || {};
  const fileList = (body.fileList || []).filter((x) => x && x.data && x.data.length);
  const firstFile = fileList.find((x) => ['file', 'image', 'photo', 'files'].includes(x.name)) || fileList[0] || null;
  const media = firstFile ? { data: firstFile.data, filename: firstFile.filename || '' } : (extractMediaData(f, files) || null);
  const imageUrl = media ? '' : (extractMediaUrl(f) || mediaUrlField(pick(f, ['url', 'image_url', 'imageUrl'], 600)));
  if (!media && !imageUrl) return apiError(res, 400, 'missing_image', 'image(사진 파일 base64 또는 multipart file) 또는 image_url 이 필요합니다.');
  // v14.56: 다른 고객사의 media 경로(tenants/<other>/…)는 사진방에 참조할 수 없다.
  if (imageUrl && foreignTenantId(ctx.tenant, imageUrl)) return apiError(res, 403, 'forbidden_tenant_media', '다른 고객사의 미디어 경로는 사용할 수 없습니다.');

  let title = pick(f, ['title', 'name', 'subject', 'caption', 'label'], 120);
  if (!title && media && media.filename) title = uploadBaseName(media.filename);
  if (!title && imageUrl) title = uploadBaseName(String(imageUrl).split('?')[0].split('/').pop() || '');
  if (!title) return apiError(res, 400, 'missing_title', 'title(사진 이름·기관명)을 입력해 주세요.');
  const category = normalizeMediaCategory(pick(f, ['category', 'type', 'group'], 30));
  const keywords = normalizeKeywords(f.keywords ?? f.tags ?? f.query ?? '');
  const now = nowIso();

  if (media) {
    try {
      const saved = await saveMedia(ctx.tenant, media.data, { allowed: IMAGE_EXTS });
      const row = insertMedia(ctx.db, {
        title, category, keywords, url: saved.url, r2_key: saved.r2Key || '',
        width: saved.width || 0, height: saved.height || 0, size: saved.size || 0, storage: saved.storage || '', created_at: now,
      });
      return sendJson(res, 201, { ok: true, item: mediaPublic(row) });
    } catch (e) {
      return apiError(res, e.status || 400, 'invalid_image', e.message || '사진을 저장할 수 없습니다.');
    }
  }
  const row = insertMedia(ctx.db, { title, category, keywords, url: imageUrl, r2_key: '', width: 0, height: 0, size: 0, storage: '', created_at: now });
  return sendJson(res, 201, { ok: true, item: mediaPublic(row) });
}

/* ---------------------------------- v14.56 온조 본사 동기화 · 비공개(등록대기·엠바고) 사진 ---------------------------------- */

// GET /api/onjo/reporters — 고객사 전용 현직 기자 동기화 API (X-API-Key 필요)
// 응답: { tenant_id, reporters: [ { id, name, email, role } ] } · reporter(id 오름차순) → admin(id 오름차순)
//   · 일반독자(reader) · 온조 본사(hq) · 비활성 계정은 절대 포함하지 않는다.
//   · id·이름·이메일·역할만 반환(비밀번호 해시·세션·권한 내부 값 없음).
export function listReporters(ctx, res) {
  if (!authorized(ctx)) return apiError(res, 401, 'unauthorized', 'API 키가 필요합니다. X-API-Key 헤더를 확인하세요.');
  const reporters = store.activeReporterAccounts(ctx.db).map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: normalizeRole(r.role),
  }));
  return sendJson(res, 200, { tenant_id: ctx.tenant.slug, reporters });
}

// GET /api/onjo/private-media/<name> — 비공개(등록대기·엠바고) 기사 사진. (GET/HEAD)
//   접근 허용: ① 유효한 X-API-Key ② 직원 세션(기자·관리자·본사) ③ 이미 공개된 기사(출력 · 엠바고 해제 시각 경과)의 사진
//   그 밖에는 401(인증 없음) / 403(잘못된 키 · 권한 없는 계정)
//   · 이미 공개 경로로 승격된 사진은 공개 주소로 302 이전한다(캐시된 HTML의 옛 주소도 깨지지 않게).
export async function privateMedia(ctx, res, name) {
  const { db, tenant, req } = ctx;
  const cleanName = privateMediaName('/api/onjo/private-media/' + String(name || ''));
  if (!cleanName) return apiError(res, 404, 'not_found', '사진을 찾을 수 없습니다.');
  const row = privateMediaRow(db, cleanName);
  // 이미 공개로 승격된 사진 — 옛 비공개 주소로 들어와도 공개 주소로 보낸다.
  if (row && row.promoted_url) return redirect(res, row.promoted_url, 302, { 'Cache-Control': 'no-store' });
  const providedKey = apiKeyFromReq(req);
  const apiOk = authorized(ctx);
  let user = null;
  try { user = getSessionUser(db, req); } catch { user = null; }
  const sessionOk = !!user && canAccessAdmin(user);
  const file = privateMediaFile(tenant, cleanName);
  const exists = !!file && fs.existsSync(file);
  let allowed = apiOk || sessionOk;
  if (!allowed) {
    // 이미 공개된 기사(출력 · 엠바고 해제 경과)에 걸린 사진이면 로그인 없이도 볼 수 있다.
    let publiclyVisible = false;
    if (row && row.article_id && exists) {
      try { publiclyVisible = !!db.prepare(`SELECT 1 AS ok FROM articles a WHERE a.id = ? AND ${VISIBLE_SQL}`).get(row.article_id, ctx.now); } catch { publiclyVisible = false; }
    }
    if (publiclyVisible) allowed = true;
  }
  if (!allowed) {
    if (providedKey) return apiError(res, 403, 'forbidden', 'API 키가 올바르지 않습니다.');
    if (user) return apiError(res, 403, 'forbidden', '이 사진에 접근할 권한이 없습니다.');
    return apiError(res, 401, 'unauthorized', '인증이 필요합니다. (관리자 로그인 또는 X-API-Key)');
  }
  if (!exists) return apiError(res, 404, 'not_found', '사진을 찾을 수 없습니다.');
  let st; try { st = fs.statSync(file); } catch { return apiError(res, 404, 'not_found', '사진을 찾을 수 없습니다.'); }
  const type = extMime(path.extname(file).slice(1));
  res.writeHead(200, {
    'Content-Type': type, 'Content-Length': String(st.size),
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Cookie, X-API-Key',
  });
  if ((req.method || 'GET').toUpperCase() === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

/* ---------------------------------- simple HTML fallback ---------------------------------- */

/* ---------------------------------- v14.99: 🔴 LIVE 생중계 상태 API (공개) ---------------------------------- */

/**
 * GET /api/live/status — 홈에 뜬 생중계 창이 스스로 사라질 수 있게 상태를 알려 준다(가법게 · 즉시).
 *  · live_enabled==='1' 일 때만 유튜브 종료 감지를 비동기로 건다(꺼져 있으면 유튜브 요청 0건).
 *  · 응답: { ok:true, live:boolean, title?, autoOffAt?, autoOffLabel?, watchUrl?, embedUrl? }
 */
export function liveStatus(ctx, res) {
  let s = ctx.settings || {};
  try { s = getAllSettings(ctx.db); } catch { /* ignore */ }
  try { triggerLiveEndedCheck({ db: ctx.db, settings: s, tenantSlug: (ctx.tenant && ctx.tenant.slug) || '' }); } catch { /* ignore */ }
  const lv = liveView(s);
  if (!lv) return sendJson(res, 200, { ok: true, live: false });
  return sendJson(res, 200, {
    ok: true, live: true, title: lv.title, kind: lv.kind, startedAt: lv.startedAt, autoOffAt: lv.autoOffAt, autoOffLabel: lv.autoOffLabel,
    watchUrl: lv.watchUrl, embedUrl: lv.embedUrl,
  });
}

export function apiNotFound(ctx, res) {
  sendJson(res, 404, { ok: false, error: 'not_found', message: '존재하지 않는 API 경로입니다.' });
}
