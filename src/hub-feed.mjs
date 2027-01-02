// v15.35: 중앙 허브(onjo.kr) 자동 수신 워커 — 기본 OFF(dry-run 미리보기) 안전 스위치
//
//  · 기본값 OFF — 설정(hub_feed_enabled)이 '1' 일 때만 onjo.kr /api/hub/feed 를 주기 조회한다.
//  · OFF(미리보기)에서는 [미리보기 시험] 버튼으로 1회만 조회해 매칭·중복 차단 예상만 보여 주고
//    기사 저장 0건 · 배달 기록 0건 · ack 0건.
//  · ON 이면 활성 매핑 규칙(hub_subscriptions)으로 지역/기관유형/분야를 매칭해
//    그 규칙의 카테고리 + 담당 기자로 **등록대기(draft)** 에만 저장한다(즉시 공개 금지 · 공개 API 로 안 나감).
//  · 이중 중복 가드 — ① hub_feed_deliveries.source_uid UNIQUE(테넌트 DB 기록) · articles.external_id='hub:<uid>' = 확정 중복
//    ② 제목 유사/동일은 **확정 중복으로 단정하지 않고** `title_dup_candidate`(중복 후보 · dry-run 경고) 로만 표시해 자동 저장하지 않는다.
//  · 배달 결과는 onjo.kr POST /api/hub/feed/ack 로 보고한다(delivered / skipped_dup / skipped_hold / failed).
//  · 원격 보고(ack) 실패·반영 불명확 시 **자동 재전송(POST) 금지** — acked=0 으로 남겨 수동 확인을 기다린다.
//  · hold · blocked_virus/unscanned/dangerous_attachment · archived · 엠바고 미해제 기사는 절대 받지 않는다(서버 제외 + 클라이언트 재확인).

import { listCategories, initialViews } from './db.mjs';
import { listHubSubscriptions } from './subscriptions.mjs';
import { normalizeHubOrgTypes, normalizeHubTopicTags } from './taxonomy.mjs';
import { normalizeQuotes, normalizeArticleBody, formatReporterName } from './util.mjs';
import { sanitizeArticleBody } from './text-norm.mjs';
import { validateRegion } from './regions.mjs';

export const HUB_FEED_ENABLED_KEY = 'hub_feed_enabled';
export const HUB_FEED_LAST_KEY = 'hub_feed_last';
export const HUB_FEED_PREVIEW_KEY = 'hub_feed_preview';
export const HUB_FEED_FETCH_TIMEOUT_MS = 8000;
export const HUB_FEED_RECENT_TITLES_MAX = 2000;
export const HUB_FEED_TITLE_SIMILARITY_THRESHOLD = 0.75;
export const HUB_FEED_DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
export const HUB_FEED_DEFAULT_FIRST_DELAY_MS = 20 * 1000;
export const HUB_FEED_ACK_STATUSES = ['delivered', 'skipped_dup', 'skipped_hold', 'failed'];

function str(v, max = 400) {
  return String(v ?? '').trim().slice(0, max);
}

function nowIso(now) {
  if (typeof now === 'function') now = now();
  if (now instanceof Date) return now.toISOString();
  return typeof now === 'string' && now ? now : new Date().toISOString();
}

function settingGet(db, key) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row && row.value != null ? String(row.value) : '';
  } catch {
    return '';
  }
}

function settingSet(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value == null ? '' : String(value));
}

function parseJsonSafe(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export function ensureHubFeedSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hub_feed_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_slug TEXT NOT NULL DEFAULT '',
      source_uid TEXT NOT NULL UNIQUE,
      hub_article_id INTEGER,
      status TEXT NOT NULL DEFAULT 'delivered' CHECK (status IN ('delivered','skipped_dup','skipped_hold','failed','candidate')),
      article_id INTEGER,
      remote_article_id TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      acked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_hub_feed_deliveries_status ON hub_feed_deliveries(status)'); } catch { /* ignore */ }
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_hub_feed_deliveries_article ON hub_feed_deliveries(article_id)'); } catch { /* ignore */ }
}

/* ------------------------------ 설정 · 상태 ------------------------------ */

export function isHubFeedEnabled(db) {
  return settingGet(db, HUB_FEED_ENABLED_KEY) === '1';
}

export function setHubFeedEnabled(db, on) {
  settingSet(db, HUB_FEED_ENABLED_KEY, on ? '1' : '0');
  return isHubFeedEnabled(db);
}

export function hubFeedConfig(env = process.env, tenant = null) {
  const hubUrl = String(env.ONJO_HUB_URL || '').trim().replace(/\/+$/, '');
  const token = String(env.ONJO_ENTITLEMENTS_TOKEN || '').trim();
  const slug = String(env.ONJO_TENANT_SLUG || (tenant && tenant.slug) || '').trim().toLowerCase();
  return { hubUrl, token, slug, configured: Boolean(hubUrl && token && slug) };
}

/** 관리자 화면(/admin/desk)용 자동 수신 상태 — 토큰 값은 절대 내보내지 않는다. */
export function hubFeedPageData(db) {
  ensureHubFeedSchema(db);
  const cfg = hubFeedConfig(process.env);
  const enabled = isHubFeedEnabled(db);
  const counts = { delivered: 0, skipped_dup: 0, skipped_hold: 0, failed: 0, candidate: 0, acked: 0 };
  try {
    for (const r of db.prepare('SELECT status, COUNT(*) AS c FROM hub_feed_deliveries GROUP BY status').all()) {
      if (Object.prototype.hasOwnProperty.call(counts, r.status)) counts[r.status] = Number(r.c) || 0;
    }
    counts.acked = Number(db.prepare('SELECT COUNT(*) AS c FROM hub_feed_deliveries WHERE acked = 1').get().c) || 0;
  } catch { /* ignore */ }
  return {
    enabled,
    dryRun: !enabled,
    configured: cfg.configured,
    slug: cfg.slug,
    last: parseJsonSafe(settingGet(db, HUB_FEED_LAST_KEY)),
    preview: parseJsonSafe(settingGet(db, HUB_FEED_PREVIEW_KEY)),
    counts,
    intervalMs: hubFeedIntervalMs(process.env),
  };
}

/* ------------------------------ 매칭 규칙 ------------------------------ */

/** 기사 1건이 수신 규칙 1개에 맞는지(지역 · 하위지역 · 기관 유형 · 분야 태그 · 산하기관 포함). */
export function articleMatchesRule(rule, article) {
  if (!rule || !article) return false;
  if (rule.active === false || Number(rule.active) === 0) return false;
  const region = str(rule.region_primary);
  if (region && region !== str(article.region_primary)) return false;
  const sec = str(rule.region_secondary);
  if (sec) {
    const asec = str(article.region_secondary);
    if (!asec) return false;
    if (!(asec === sec || asec.includes(sec))) return false;
  }
  const orgTypes = normalizeHubOrgTypes(Array.isArray(rule.org_types) ? rule.org_types : parseJsonSafe(rule.org_types) || []);
  if (orgTypes.length && !orgTypes.includes(str(article.org_type))) return false;
  const topics = normalizeHubTopicTags(Array.isArray(rule.topic_tags) ? rule.topic_tags : parseJsonSafe(rule.topic_tags) || []);
  if (topics.length) {
    const at = Array.isArray(article.topic_tags) ? article.topic_tags : parseJsonSafe(article.topic_tags) || [];
    if (!topics.some((t) => at.includes(t))) return false;
  }
  const includeSub = rule.include_subsidiary === true || Number(rule.include_subsidiary) === 1;
  if (!includeSub && article.is_subsidiary) return false;
  return true;
}

export function findMatchingRule(rules, article) {
  for (const rule of rules || []) {
    if (articleMatchesRule(rule, article)) return rule;
  }
  return null;
}

/* ------------------------------ 제목 유사/동일 중복 가드 ------------------------------ */

const TITLE_STRIP_RE = /[\s\u00a0\u200b]+|[\[\](){}<>〈〉《》「」『』【】"'`´“”‘’·…,.!?:;~\-_/\\|*]/g;

export function normalizeTitleForCompare(title) {
  return String(title || '').toLowerCase().replace(TITLE_STRIP_RE, '');
}

function bigrams(s) {
  const out = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

function tokenizeTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[\[\](){}<>〈〉《》「」『』【】"'`´“”‘’·…,.!?:;~\-_/\\|*]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/…/g, '').trim())
    .filter((t) => t.length >= 2);
}

/** 제목 유사도 점수(0~1) — 정규화 일치 1, 토큰 포함률·바이그램 Dice 중 큰 값. */
export function titleSimilarityScore(a, b) {
  const na = normalizeTitleForCompare(a);
  const nb = normalizeTitleForCompare(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  // 토큰 포함률(짧은 쪽 토큰이 긴 쪽 정규화 문자열에 모두/대부분 들어 있는지)
  const ta = tokenizeTitle(a);
  const tb = tokenizeTitle(b);
  let contain = 0;
  if (ta.length && tb.length) {
    const shorter = ta.length <= tb.length ? ta : tb;
    const longerNorm = ta.length <= tb.length ? nb : na;
    const hits = shorter.filter((tok) => longerNorm.includes(tok)).length;
    contain = hits / shorter.length;
    // 토큰이 2개 미만이면 포함률만으로 판단하지 않는다(오탐 방지)
    if (shorter.length < 2) contain = 0;
  }
  // 바이그램 Dice 계수
  const ba = bigrams(na);
  const bb = bigrams(nb);
  let dice = 0;
  if (ba.length && bb.length) {
    const map = new Map();
    for (const g of ba) map.set(g, (map.get(g) || 0) + 1);
    let common = 0;
    for (const g of bb) {
      const c = map.get(g) || 0;
      if (c > 0) { common += 1; map.set(g, c - 1); }
    }
    dice = (2 * common) / (ba.length + bb.length);
  }
  // 짧은 제목이 긴 제목 안에 그대로 들어 있는 경우(예: 10자 이상)
  let inside = 0;
  if (Math.min(na.length, nb.length) >= 10 && (na.includes(nb) || nb.includes(na))) inside = 0.9;
  return Math.max(contain, dice, inside);
}

export function titlesSimilar(a, b, threshold = HUB_FEED_TITLE_SIMILARITY_THRESHOLD) {
  return titleSimilarityScore(a, b) >= threshold;
}

/* ------------------------------ 기사 저장(draft) ------------------------------ */

function plainBodyOf(article) {
  let text = String(article.body_text || '');
  if (!text && article.body_html) {
    text = String(article.body_html)
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|br|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
  }
  return text;
}

/** 매칭된 허브 기사를 고객사 등록대기(draft) 기사로 저장한다. 절대 published 로 저장하지 않는다. */
export function createDraftArticleFromHub(db, tenant, article, rule, { now, settings } = {}) {
  const ts = nowIso(now);
  ensureHubFeedSchema(db);
  let categoryId = null;
  if (rule && rule.category_id != null) {
    try {
      const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(Number(rule.category_id));
      if (cat) categoryId = Number(cat.id);
    } catch { categoryId = null; }
  }
  let reporter = '';
  let reporterEmail = '';
  let authorUserId = null;
  if (rule && rule.reporter_user_id != null) {
    const u = db.prepare('SELECT id, display_name, username, email FROM users WHERE id = ?').get(Number(rule.reporter_user_id));
    if (u) {
      reporter = formatReporterName(str(u.display_name || u.username || '', 40));
      reporterEmail = str(u.email || '', 80);
      authorUserId = Number(u.id) || null;
    }
  }
  const title = normalizeQuotes(str(article.title, 200));
  const subtitle = normalizeQuotes(str(article.subtitle, 300));
  const rawBody = normalizeArticleBody(plainBodyOf(article));
  const body = normalizeQuotes(normalizeArticleBody(sanitizeArticleBody(rawBody)).trim());
  if (!title || !body) throw new Error('허브 기사에 제목 또는 본문이 없어 등록대기로 저장할 수 없습니다.');
  // 지역은 템플릿 표준(17개 시·도 + 시·군·구)에 맞는 값만 저장한다(중앙·전남광주 등은 빈 값 유지).
  const vr = validateRegion(str(article.region_primary, 20), str(article.region_secondary, 80));
  const regionPrimary = vr.ok ? vr.regionPrimary : '';
  const regionSecondary = vr.ok ? vr.regionSecondary : '';
  const externalId = 'hub:' + str(article.source_uid, 300);
  const views = initialViews(settings || {});
  const info = db
    .prepare(
      `INSERT INTO articles (external_id, title, subtitle, body, ai_summary, tags, category_id, secondary_category_id,
         region_primary, region_secondary, reporter, reporter_email, author_user_id, status, embargo_at, published_at,
         created_at, updated_at, image, image_caption, image_credit, image_align, image_width, is_top, is_top_news,
         is_breaking, is_main_photo, is_main_video, body_prefix, body_align, article_type, video_url, video_orientation,
         views, source)
       VALUES (?, ?, ?, ?, '', '', ?, NULL, ?, ?, ?, ?, ?, 'draft', NULL, NULL, ?, ?, '', '', '', '', 0, 0, 0, 0, 0, 0, 1, 'justify', 'news', '', '', ?, 'hub')`,
    )
    .run(
      externalId,
      title,
      subtitle,
      body,
      categoryId,
      regionPrimary,
      regionSecondary,
      reporter,
      reporterEmail,
      authorUserId,
      ts,
      ts,
      views,
    );
  return { id: Number(info.lastInsertRowid), title, category_id: categoryId, reporter, status: 'draft', external_id: externalId };
}

/* ------------------------------ 허브 호출 ------------------------------ */

async function fetchHubFeed(cfg, { fetchImpl = fetch, limit = 100 } = {}) {
  const url = `${cfg.hubUrl}/api/hub/feed?limit=${encodeURIComponent(String(limit))}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { authorization: `Bearer ${cfg.token}`, accept: 'application/json' },
    signal: AbortSignal.timeout(HUB_FEED_FETCH_TIMEOUT_MS),
  });
  if (!res || !res.ok) {
    const err = new Error(`hub_feed_http_${res ? res.status : 'no_response'}`);
    err.status = res ? res.status : 0;
    throw err;
  }
  const data = await res.json();
  if (!data || data.ok === false || !Array.isArray(data.articles)) {
    const err = new Error('hub_feed_bad_payload');
    err.status = 502;
    throw err;
  }
  return data;
}

async function ackHubFeedRemote(cfg, items, { fetchImpl = fetch } = {}) {
  const url = `${cfg.hubUrl}/api/hub/feed/ack`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ tenant: cfg.slug, items }),
    signal: AbortSignal.timeout(HUB_FEED_FETCH_TIMEOUT_MS),
  });
  if (!res || !res.ok) {
    const err = new Error(`hub_ack_http_${res ? res.status : 'no_response'}`);
    err.status = res ? res.status : 0;
    throw err;
  }
  return res.json().catch(() => ({ ok: true }));
}

function loadRecentTitles(db) {
  try {
    return db.prepare(`SELECT id, title, external_id FROM articles ORDER BY id DESC LIMIT ?`).all(HUB_FEED_RECENT_TITLES_MAX);
  } catch {
    return [];
  }
}

function isHoldOrBlockedArticle(article, nowMs) {
  const status = str(article.status);
  if (status === 'hold' || status === 'archived') return true;
  if (str(article.hold_reason).startsWith('blocked_')) return true;
  if (status === 'embargo') {
    const t = article.embargo_at ? Date.parse(String(article.embargo_at)) : NaN;
    if (!Number.isFinite(t) || t > nowMs) return true;
  }
  return false;
}

/* ------------------------------ 실행(미리보기 · 실수신) ------------------------------ */

/**
 * 중앙 허브 피드를 1회 조회해 매칭·중복가드 결과를 계산하고(미리보기) 또는 실제로 등록대기 저장·ack(실수신) 한다.
 * @param {object} opts { db, tenant, mode: 'preview'|'live', now, fetchImpl, env, settings }
 */
export async function runHubFeed({ db, tenant = null, mode = 'preview', now = null, fetchImpl = fetch, env = process.env, settings = null } = {}) {
  const ts = nowIso(now);
  ensureHubFeedSchema(db);
  const cfg = hubFeedConfig(env, tenant);
  const base = {
    ran_at: ts,
    mode: mode === 'live' ? 'live' : 'preview',
    fetched: 0,
    matched: 0,
    delivered: 0,
    would_deliver: 0,
    skipped_dup: 0,
    title_dup_candidates: 0,
    skipped_hold: 0,
    unmatched: 0,
    failed: 0,
    acked: 0,
    items: [],
  };
  if (!cfg.configured) {
    return { ok: false, error: 'hub_not_configured', message: '온조 중앙 허브 연결 설정(ONJO_HUB_URL · ONJO_ENTITLEMENTS_TOKEN · ONJO_TENANT_SLUG)이 없습니다.', ...base };
  }
  const live = mode === 'live';
  // 실수신은 설정이 ON 일 때만 — 작업 도중 꺼졌다면 아무것도 하지 않는다.
  if (live && !isHubFeedEnabled(db)) {
    return { ok: false, skipped: true, error: 'hub_feed_off', message: '자동 수신 실연동이 OFF 상태입니다.', ...base };
  }

  let feed;
  try {
    feed = await fetchHubFeed(cfg, { fetchImpl });
  } catch (err) {
    const msg = err && err.status === 401 ? '허브 토큰 인증에 실패했습니다.' : err && err.status === 403 ? '허브 피드 접근 권한이 없습니다.' : '허브 피드를 불러오지 못했습니다.';
    const out = { ok: false, error: str(err && err.message ? err.message : err, 120), message: msg, ...base };
    if (live) settingSet(db, HUB_FEED_LAST_KEY, JSON.stringify(out));
    return out;
  }

  const rules = listHubSubscriptions(db).filter((r) => r.active);
  const recent = loadRecentTitles(db);
  const externalIds = new Set(recent.map((r) => String(r.external_id || '')).filter(Boolean));
  const nowMs = Date.parse(ts) || Date.now();
  const pendingAcks = [];

  for (const article of feed.articles || []) {
    base.fetched += 1;
    const articleId = Number(article.id) || null;
    const sourceUid = str(article.source_uid, 300);
    const title = str(article.title, 200);
    const entry = { hub_article_id: articleId, source_uid: sourceUid, title, action: '', rule_id: null };
    if (!sourceUid) { entry.action = 'invalid'; base.failed += 1; base.items.push(entry); continue; }

    // 0) hold · blocked_* · archived · 엠바고 미해제 → 절대 받지 않는다
    if (isHoldOrBlockedArticle(article, nowMs)) {
      entry.action = 'skipped_hold';
      base.skipped_hold += 1;
      if (live) recordSkipped(db, cfg, article, 'skipped_hold', ts, pendingAcks);
      base.items.push(entry);
      continue;
    }

    // 1) 활성 매핑 규칙 매칭
    const rule = findMatchingRule(rules, article);
    if (!rule) { entry.action = 'unmatched'; base.unmatched += 1; base.items.push(entry); continue; }
    base.matched += 1;
    entry.rule_id = rule.id;

    // 2) 중복 가드 — source_uid 기록(exact) · external_id = 확정 중복 / 최근 기사 제목 유사·동일 = 중복 후보(수동 확인)
    const ledger = db.prepare('SELECT * FROM hub_feed_deliveries WHERE source_uid = ?').get(sourceUid);
    if (ledger) {
      // 이미 이 source_uid 로 처리한 적이 있으면 자동으로 다시 처리·재전송하지 않는다(수동 확인 대기).
      entry.dedupe = 'source_uid';
      if (ledger.status === 'delivered') {
        entry.action = 'skipped_dup';
        entry.existing_article_id = ledger.article_id || null;
        base.skipped_dup += 1;
      } else if (ledger.status === 'skipped_hold') {
        entry.action = 'skipped_hold';
        base.skipped_hold += 1;
      } else if (ledger.status === 'skipped_dup') {
        entry.action = 'skipped_dup';
        entry.dedupe = 'source_uid:' + (ledger.remote_article_id || 'confirmed');
        base.skipped_dup += 1;
      } else if (ledger.status === 'candidate') {
        entry.action = 'title_dup_candidate';
        entry.dedupe = 'title_similar';
        entry.existing_article_id = null;
        entry.note = ledger.remote_article_id || 'manual_review';
        base.title_dup_candidates += 1;
      } else {
        // failed — 원격/로컬 실패 기록은 자동 재시도하지 않고 수동 확인 대기
        entry.action = 'failed_pending_review';
        entry.note = ledger.remote_article_id || 'manual_review';
        base.failed += 1;
      }
      base.items.push(entry);
      continue;
    }
    if (externalIds.has('hub:' + sourceUid)) {
      entry.action = 'skipped_dup';
      entry.dedupe = 'external_id';
      base.skipped_dup += 1;
      if (live) recordSkipped(db, cfg, article, 'skipped_dup', ts, pendingAcks, 'external_id', ledger);
      base.items.push(entry);
      continue;
    }
    let similar = null;
    let simScore = 0;
    for (const r of recent) {
      const s = titleSimilarityScore(title, r.title);
      if (s > simScore) { simScore = s; similar = r; }
    }
    if (similar && simScore >= HUB_FEED_TITLE_SIMILARITY_THRESHOLD) {
      // 제목 대조만으로 확정 중복 처리하지 않는다 — 중복 후보(경고)로 표시하고 자동 저장·ack 0건, 수동 확인 대기.
      entry.action = 'title_dup_candidate';
      entry.dedupe = 'title_similar';
      entry.existing_article_id = Number(similar.id) || null;
      entry.score = Number(simScore.toFixed(3));
      base.title_dup_candidates += 1;
      if (live) {
        try {
          db.prepare(
            `INSERT INTO hub_feed_deliveries (tenant_slug, source_uid, hub_article_id, status, article_id, remote_article_id, title, acked, created_at, updated_at)
             VALUES (?, ?, ?, 'candidate', NULL, ?, ?, 0, ?, ?)`,
          ).run(cfg.slug, sourceUid, articleId, `title_similar:${similar.id}:${simScore.toFixed(3)}`, title, ts, ts);
        } catch { /* 이미 있으면 무시 */ }
      }
      base.items.push(entry);
      continue;
    }

    // 3) 매칭 + 중복 없음 — 미리보기는 저장 0건, 실수신만 등록대기(draft) 저장
    if (!live) {
      entry.action = 'deliver';
      base.would_deliver += 1;
      base.items.push(entry);
      continue;
    }
    try {
      const draft = createDraftArticleFromHub(db, tenant, article, rule, { now: ts, settings: settings || {} });
      let ledgerId;
      if (ledger) {
        db.prepare(
          `UPDATE hub_feed_deliveries SET hub_article_id = ?, status = 'delivered', article_id = ?, remote_article_id = ?, title = ?, acked = 0, updated_at = ? WHERE id = ?`,
        ).run(articleId, draft.id, String(draft.id), title, ts, ledger.id);
        ledgerId = Number(ledger.id);
      } else {
        const res = db
          .prepare(
            `INSERT INTO hub_feed_deliveries (tenant_slug, source_uid, hub_article_id, status, article_id, remote_article_id, title, acked, created_at, updated_at)
             VALUES (?, ?, ?, 'delivered', ?, ?, ?, 0, ?, ?)`,
          )
          .run(cfg.slug, sourceUid, articleId, draft.id, String(draft.id), title, ts, ts);
        ledgerId = Number(res.lastInsertRowid);
      }
      entry.action = 'delivered';
      entry.article_id = draft.id;
      base.delivered += 1;
      pendingAcks.push({ source_uid: sourceUid, hub_article_id: articleId, status: 'delivered', ledger_id: ledgerId, remote_article_id: String(draft.id), source_sha256: str(article.source_sha256, 64).toLowerCase(), message_id: str(article.message_id, 512) });
    } catch (err) {
      entry.action = 'failed';
      entry.error = str(err && err.message ? err.message : err, 160);
      base.failed += 1;
      if (live) {
        try {
          if (ledger) {
            db.prepare(`UPDATE hub_feed_deliveries SET status = 'failed', title = ?, acked = 0, updated_at = ? WHERE id = ?`).run(title, ts, ledger.id);
          } else {
            db.prepare(
              `INSERT OR IGNORE INTO hub_feed_deliveries (tenant_slug, source_uid, hub_article_id, status, article_id, remote_article_id, title, acked, created_at, updated_at)
               VALUES (?, ?, ?, 'failed', NULL, '', ?, 0, ?, ?)`,
            ).run(cfg.slug, sourceUid, articleId, title, ts, ts);
          }
        } catch { /* ignore */ }
      }
    }
    base.items.push(entry);
  }

  // 4) 배달 결과 ack 보고(실수신만) — 실패·불명확 시 자동 재전송 금지: acked=0 으로 남겨 수동 확인 대기
  if (live && pendingAcks.length) {
    try {
      await ackHubFeedRemote(
        cfg,
        pendingAcks.map((a) => ({
          source_uid: a.source_uid,
          hub_article_id: a.hub_article_id,
          status: a.status,
          ...(a.remote_article_id ? { remote_article_id: a.remote_article_id } : {}),
          ...(a.source_sha256 ? { source_sha256: a.source_sha256 } : {}),
          ...(a.message_id ? { message_id: a.message_id } : {}),
        })),
        { fetchImpl },
      );
      const mark = db.prepare('UPDATE hub_feed_deliveries SET acked = 1, updated_at = ? WHERE id = ?');
      for (const a of pendingAcks) mark.run(ts, a.ledger_id);
      base.acked = pendingAcks.length;
    } catch (err) {
      // 자동 재POST 금지 — acked=0 그대로 두고 기록만 남긴다.
      base.ack_failed = pendingAcks.length;
      base.ack_error = str(err && err.message ? err.message : err, 120);
    }
  }

  base.ok = true;
  base.rules_active = rules.length;
  if (base.items.length > 40) base.items = base.items.slice(0, 40);
  if (live) settingSet(db, HUB_FEED_LAST_KEY, JSON.stringify(base));
  else settingSet(db, HUB_FEED_PREVIEW_KEY, JSON.stringify(base));
  return base;
}

function recordSkipped(db, cfg, article, status, ts, pendingAcks, note = '', ledger = null) {
  const sourceUid = str(article.source_uid, 300);
  const articleId = Number(article.id) || null;
  const title = str(article.title, 200);
  try {
    let ledgerId;
    if (ledger) {
      db.prepare(`UPDATE hub_feed_deliveries SET status = ?, remote_article_id = ?, title = ?, acked = 0, updated_at = ? WHERE id = ?`).run(status, note, title, ts, ledger.id);
      ledgerId = Number(ledger.id);
    } else {
      const res = db
        .prepare(
          `INSERT INTO hub_feed_deliveries (tenant_slug, source_uid, hub_article_id, status, article_id, remote_article_id, title, acked, created_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, ?, ?, 0, ?, ?)`,
        )
        .run(cfg.slug, sourceUid, articleId, status, note, title, ts, ts);
      ledgerId = Number(res.lastInsertRowid);
    }
    pendingAcks.push({ source_uid: sourceUid, hub_article_id: articleId, status, ledger_id: ledgerId, remote_article_id: '', source_sha256: str(article.source_sha256, 64).toLowerCase(), message_id: str(article.message_id, 512) });
  } catch (err) {
    // 이미 기록돼 있으면(UNIQUE) 새로 만들지 않는다
    if (err && /UNIQUE/i.test(String(err.message || ''))) return;
    throw err;
  }
}

/* ------------------------------ 주기 워커 ------------------------------ */

export function hubFeedIntervalMs(env = process.env) {
  const n = Number.parseInt(String(env.HUB_FEED_INTERVAL_MS ?? ''), 10);
  return Number.isFinite(n) && n >= 1000 ? n : HUB_FEED_DEFAULT_INTERVAL_MS;
}

function hubFeedFirstDelayMs(env = process.env) {
  const n = Number.parseInt(String(env.HUB_FEED_FIRST_DELAY_MS ?? ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : HUB_FEED_DEFAULT_FIRST_DELAY_MS;
}

/**
 * 주기 자동 수신 워커 — 설정(hub_feed_enabled)이 '1' 인 테넌트만 조회한다(기본 OFF → 아무 요청도 하지 않음).
 * 반환된 tick() 을 테스트에서 직접 호출할 수 있다.
 */
export function startHubFeedWorker({ tenants = [], getDb = null, env = process.env, fetchImpl = fetch, nowFn = null, log = (m) => console.log(m) } = {}) {
  if (String(env.HUB_FEED_WORKER_ENABLED ?? '1').trim() === '0') {
    log('[hub-feed] worker off (HUB_FEED_WORKER_ENABLED=0)');
    return null;
  }
  const intervalMs = hubFeedIntervalMs(env);
  const firstDelayMs = hubFeedFirstDelayMs(env);
  let timer = null;
  let interval = null;
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (const entry of tenants) {
        const slug = typeof entry === 'string' ? entry : entry && entry.slug;
        if (!slug) continue;
        let db = null;
        try {
          db = getDb ? getDb(slug) : null;
          if (!db) continue;
          ensureHubFeedSchema(db);
          if (!isHubFeedEnabled(db)) continue; // 기본 OFF — 토글 ON 일 때만 조회
          const summary = await runHubFeed({ db, tenant: { slug }, mode: 'live', fetchImpl, env, now: nowFn });
          log(`[hub-feed] ${slug} live fetched=${summary.fetched ?? 0} delivered=${summary.delivered ?? 0} dup=${summary.skipped_dup ?? 0} hold=${summary.skipped_hold ?? 0} failed=${summary.failed ?? 0}${summary.ok ? '' : ' err=' + (summary.error || '')}`);
        } catch (err) {
          log(`[hub-feed] ${slug} tick error: ${err && err.message ? err.message : err}`);
        }
      }
    } finally {
      running = false;
    }
  };

  timer = setTimeout(() => {
    tick();
    interval = setInterval(tick, intervalMs);
    if (interval.unref) interval.unref();
  }, firstDelayMs);
  if (timer.unref) timer.unref();

  return {
    intervalMs,
    firstDelayMs,
    tick,
    stop() {
      if (timer) clearTimeout(timer);
      if (interval) clearInterval(interval);
      timer = null;
      interval = null;
    },
  };
}
