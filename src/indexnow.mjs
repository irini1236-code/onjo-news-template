// v14.86: IndexNow 실시간 검색엔진 색인 알림 — 표준 IndexNow 프로토콜(https://www.indexnow.org/documentation).
//
//  · 키: 설정 `indexnow_key`(테넌트별 32자리 16진수 자동 발급 후 DB settings 에 저장) · 환경변수 INDEXNOW_KEY 가 있으면 우선.
//  · 검증 파일: GET /{key}.txt → 200 text/plain; charset=utf-8, 본문 = 키 그대로.
//    (다른 경로와 충돌하지 않도록 정확히 32~128자 영숫자/하이픈 키일 때만 라우트가 매칭된다.)
//  · 통보: POST https://api.indexnow.org/IndexNow
//      { host, key, keyLocation: "https://{host}/{key}.txt", urlList: [기사 주소] }
//    한 번 보내면 참여 검색엔진(Bing · Naver Search Advisor · Yandex · Seznam 등)에 자동 공유된다.
//  · 발송 조건(안전 규칙):
//      - 공개된 기사(published · 해제 시각이 지난 embargo)를 저장·수정·공개 전환할 때만 'upsert' 통보.
//      - 공개는 됐던 기사(이 기능으로 통보한 적 있는 기사)가 내려가거나 삭제될 때만 'delete' 통보.
//      - 초안(draft) · 미래 엠바고는 절대 보내지 않는다.
//      - 과거 기사 일괄 백필 없음: 통보 기록(indexnow_log)이 없는 비공개 기사는 건드리지 않고,
//        엠바고 자동 해제 스윕은 서버가 켜진 뒤(이 프로세스 부팅 이후) 해제된 기사만 처리한다.
//      - 실패해도 [indexnow] 로그만 남기고 앱 응답·저장을 막지 않는다(fire-and-forget).
//  · 설정 스위치: indexnow_enabled (기본 '1' · '0' 이면 통보와 스윕 정지, 키 파일은 계속 제공).

import crypto from 'node:crypto';
import { setSetting, getAllSettings } from './db.mjs';
import { siteUrlOf, absUrl } from './views/layout.mjs';
import { nowIso } from './util.mjs';

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/IndexNow';
/** 표준 IndexNow 키 형식 중 이 서비스가 라우트로 받는 범위(32~128자 영숫자·하이픈). */
export const INDEXNOW_KEY_RE = /^[A-Za-z0-9-]{32,128}$/;
const INDEXNOW_PATH_RE = /^\/([A-Za-z0-9-]{32,128})\.txt$/;

// 이 프로세스가 켜진 시각 — 엠바고 스윕이 배치 이전의 오래된 엠바고를 건드리지 않게 하는 경계.
const BOOT_MS = Date.now();

export function isValidIndexNowKey(key) {
  return INDEXNOW_KEY_RE.test(String(key == null ? '' : key));
}

/** GET /{key}.txt 로 들어온 경로가 IndexNow 키 파일 형식인지(다른 경로와 충돌 없음). */
export function isIndexNowKeyPath(pathname) {
  return INDEXNOW_PATH_RE.test(String(pathname || ''));
}

/** IndexNow 알림 사용 여부 — 기본 켬, 설정값이 '0' 일 때만 끔. */
export function indexNowEnabled(settings) {
  return String((settings && settings.indexnow_enabled != null ? settings.indexnow_enabled : '1')) !== '0';
}

/**
 * 이 테넌트의 IndexNow 키를 돌려준다.
 *  1) 환경변수 INDEXNOW_KEY 가 유효한 형식이면 그 값(최우선, DB 에 저장하지 않음)
 *  2) settings.indexnow_key 또는 DB settings 값이 유효하면 그 값
 *  3) 없으면 32자리 16진수 난수를 만들어 DB settings 에 저장(테넌트별 고유 키)
 */
export function ensureIndexNowKey(db, settings = null, env = process.env) {
  const envKey = String((env && env.INDEXNOW_KEY) || '').trim();
  if (envKey) {
    if (isValidIndexNowKey(envKey)) {
      if (settings && typeof settings === 'object') settings.indexnow_key = envKey;
      return envKey;
    }
    console.warn('[indexnow] INDEXNOW_KEY 형식이 올바르지 않아 무시합니다(32~128자 영숫자·하이픈).');
  }
  let key = String((settings && settings.indexnow_key) || '').trim();
  if (!isValidIndexNowKey(key) && db) {
    try {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'indexnow_key'").get();
      key = String((row && row.value) || '').trim();
    } catch { /* ignore */ }
  }
  if (!isValidIndexNowKey(key)) {
    key = crypto.randomBytes(16).toString('hex');
    if (db) {
      try { setSetting(db, 'indexnow_key', key); } catch (e) {
        console.warn('[indexnow] key save failed:', e && e.message ? e.message : e);
      }
    }
  }
  if (settings && typeof settings === 'object') settings.indexnow_key = key;
  return key;
}

/** GET/HEAD /{key}.txt — 현재 테넌트의 키와 정확히 같을 때만 키를 그대로 반환한다. */
export function indexNowKeyFile(ctx, res, pathname) {
  const m = INDEXNOW_PATH_RE.exec(String(pathname || ''));
  if (!m) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return undefined;
  }
  const requested = m[1];
  let key = '';
  try {
    key = ensureIndexNowKey(ctx.db, ctx.settings || {});
  } catch (e) {
    console.warn('[indexnow] key file failed:', e && e.message ? e.message : e);
  }
  if (!key || requested !== key) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return undefined;
  }
  const body = key;
  const headers = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-cache, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
  };
  res.writeHead(200, headers);
  const isHead = String(ctx.method || '').toUpperCase() === 'HEAD';
  res.end(isHead ? undefined : body);
  return undefined;
}

/** 지금 독자에게 공개된 기사인가 — published 또는 해제 시각이 지난 embargo. 초안·미래 엠바고는 false. */
export function isArticlePublicNow(article, nowMs = Date.now()) {
  if (!article) return false;
  if (article.status === 'published') return true;
  if (article.status === 'embargo' && article.embargo_at) {
    const t = Date.parse(String(article.embargo_at));
    if (Number.isFinite(t) && t <= nowMs) return true;
  }
  return false;
}

/** IndexNow POST 본문 — host · key · keyLocation · urlList. 사이트 주소가 없으면 null. */
export function buildIndexNowPayload({ settings, key, articleId } = {}) {
  const base = siteUrlOf(settings || {});
  if (!base) return null;
  let u;
  try { u = new URL(base); } catch { return null; }
  const host = u.hostname;
  if (!host) return null;
  const url = absUrl(settings || {}, `/article/${Number(articleId) || 0}`);
  if (!/^https?:\/\//i.test(url)) return null;
  return {
    host,
    key: String(key),
    keyLocation: `https://${host}/${key}.txt`,
    urlList: [url],
  };
}

export function indexNowEndpoint(env = process.env) {
  const v = String((env && env.INDEXNOW_ENDPOINT) || '').trim();
  return v || INDEXNOW_ENDPOINT;
}

function getIndexNowLog(db, id) {
  try {
    return db.prepare('SELECT * FROM indexnow_log WHERE article_id = ?').get(Number(id)) || null;
  } catch {
    return null;
  }
}

function saveIndexNowLog(db, entry) {
  try {
    db.prepare(`INSERT INTO indexnow_log (article_id, visible, act, ok, http_status, response, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(article_id) DO UPDATE SET
        visible = excluded.visible, act = excluded.act, ok = excluded.ok,
        http_status = excluded.http_status, response = excluded.response, sent_at = excluded.sent_at`)
      .run(
        Number(entry.article_id) || 0, entry.visible ? 1 : 0, String(entry.act || ''),
        entry.ok ? 1 : 0, Number(entry.http_status) || 0, String(entry.response || '').slice(0, 300),
        entry.sent_at || nowIso(),
      );
  } catch (e) {
    console.warn('[indexnow] log failed:', e && e.message ? e.message : e);
  }
}

/**
 * 기사 1건을 IndexNow 로 알린다.
 *  · 공개 기사 → upsert 통보(URL 추가·갱신)
 *  · 공개였던 기사(indexnow_log.visible=1)가 비공개로 내려갔거나 삭제됐으면 → delete 통보(URL 제거)
 *  · 한 번도 공개 통보된 적 없는 초안·미래 엠바고·기존 과거 기사 → 아무것도 보내지 않는다.
 * 실패해도 예외를 던지지 않고 로그만 남긴다.
 */
export async function indexNowSyncArticle(ctx, articleId, opts = {}) {
  try {
    const db = ctx && ctx.db;
    if (!db) return { skipped: 'no_db' };
    const env = opts.env || process.env;
    const settings = (ctx && ctx.settings) || getAllSettings(db);
    if (!indexNowEnabled(settings)) return { skipped: 'disabled' };
    const id = Number(articleId) || 0;
    if (!id) return { skipped: 'no_id' };
    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();

    let article = null;
    try {
      article = db.prepare('SELECT id, status, embargo_at, updated_at FROM articles WHERE id = ?').get(id) || null;
    } catch { article = null; }
    const prev = getIndexNowLog(db, id);
    const visible = isArticlePublicNow(article, nowMs);

    let act = '';
    if (visible) act = 'upsert';
    else if (prev && Number(prev.visible) === 1) act = 'delete';
    else return { skipped: article ? 'not_public' : 'not_tracked' };

    const key = ensureIndexNowKey(db, settings, env);
    if (!isValidIndexNowKey(key)) return { skipped: 'no_key' };
    const payload = buildIndexNowPayload({ settings, key, articleId: id });
    if (!payload) return { skipped: 'no_host' };

    const fetchImpl = opts.fetchImpl || globalThis.fetch;
    let httpStatus = 0;
    let ok = false;
    let responseText = '';
    try {
      if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable');
      const res = await fetchImpl(indexNowEndpoint(env), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
      });
      httpStatus = Number(res && res.status) || 0;
      ok = !!res && res.ok;
      try { responseText = String(await res.text()); } catch { responseText = ''; }
    } catch (e) {
      responseText = String((e && e.message) || e || 'fetch_error');
    }
    saveIndexNowLog(db, {
      article_id: id, visible, act, ok, http_status: httpStatus, response: responseText, sent_at: nowIso(),
    });
    console.log(`[indexnow] #${id} act=${act} ok=${ok} status=${httpStatus} host=${payload.host}`);
    return { sent: true, act, ok, httpStatus };
  } catch (e) {
    console.warn('[indexnow] sync failed:', e && e.message ? e.message : e);
    return { skipped: 'error' };
  }
}

/** 기사 저장·수정·삭제 응답을 막지 않도록 다음 틱에 IndexNow 로 보낸다(fire-and-forget). */
export function notifyIndexNow(ctx, articleId) {
  try {
    Promise.resolve().then(() => indexNowSyncArticle(ctx, articleId)).catch((e) => {
      console.warn('[indexnow] notify failed:', e && e.message ? e.message : e);
    });
  } catch { /* ignore */ }
}

/**
 * 해제 시각이 지난 엠바고 기사 중 IndexNow 로 아직 알리지 않은 것을 알린다(자동 공개분).
 * 서버의 30초 미디어 스윕과 함께 호출된다.
 *  · 이 프로세스가 부팅된 뒤 해제된 기사(embargo_at > sinceMs)만 대상 — 배포 전의 오래된 기사 백필 없음.
 */
export async function indexNowSweepDue(tenant, opts = {}) {
  try {
    if (!tenant || !tenant.db) return 0;
    const db = tenant.db;
    const settings = opts.settings || getAllSettings(db);
    if (!indexNowEnabled(settings)) return 0;
    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
    const sinceMs = Number.isFinite(opts.sinceMs) ? opts.sinceMs : BOOT_MS;
    const nowIsoStr = new Date(nowMs).toISOString();
    const sinceIsoStr = new Date(sinceMs).toISOString();
    const rows = db.prepare(`SELECT a.id FROM articles a
      WHERE a.status = 'embargo' AND a.embargo_at IS NOT NULL AND a.embargo_at <= ? AND a.embargo_at > ?
        AND NOT EXISTS (SELECT 1 FROM indexnow_log l WHERE l.article_id = a.id AND l.visible = 1)
      ORDER BY a.embargo_at ASC LIMIT 20`).all(nowIsoStr, sinceIsoStr);
    let n = 0;
    for (const r of rows) {
      const out = await indexNowSyncArticle({ db, settings, tenant }, r.id, { ...opts, nowMs });
      if (out && out.sent) n += 1;
    }
    return n;
  } catch (e) {
    console.warn('[indexnow] sweep failed:', e && e.message ? e.message : e);
    return 0;
  }
}
