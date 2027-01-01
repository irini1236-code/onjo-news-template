// v15.14: 영상·포토 전용 서랍(media_drawer) — 백필·상태·조회.
//
//  · 기사 저장(INSERT/UPDATE/DELETE) 시 db.mjs 의 트리거가 media_drawer 를 즉시 맞춘다.
//  · 기존 28만 건은 최초 1회만 배치(기본 5,000건)씩 나눠 백필한다 — 이벤트 루프를 오래 붙잡지 않는다.
//  · 백필이 끝나기 전(drawerReady=false)에는 store.mjs 가 기존 SQL 경로를 그대로 쓴다(영상 누락 0).
//  · 서랍에는 영상 범위/포토 범위 해당 여부(is_video·is_photo)·비율(shape)·정렬시각만 복사한다.
//    기존 articles 레코드는 읽기만 하며 값은 건드리지 않는다.

import { mediaDrawerCopySql, mediaDrawerScopeExpr } from './db.mjs';

export const MEDIA_DRAWER_VERSION = '1';
export const MEDIA_DRAWER_BATCH_SIZE = 2000;

/** db 핸들별 진행 중인 백필 Promise */
const running = new WeakMap();

export function drawerStateValue(db, key) {
  try {
    const row = db.prepare('SELECT value FROM media_drawer_state WHERE key = ?').get(key);
    return row ? String(row.value ?? '') : null;
  } catch { return null; }
}

export function drawerReady(db) {
  if (!db) return false;
  try {
    if (drawerStateValue(db, 'version') !== MEDIA_DRAWER_VERSION) return false;
    return drawerStateValue(db, 'ready') === '1';
  } catch { return false; }
}

function setState(db, key, value) {
  db.prepare("INSERT INTO media_drawer_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(value ?? ''));
}

function ensureVersion(db) {
  if (drawerStateValue(db, 'version') === MEDIA_DRAWER_VERSION) return false;
  // 서랍 버전이 바뀌면 서랍만 비우고 새로 채운다(articles 데이터는 무변경).
  db.exec('DELETE FROM media_drawer');
  setState(db, 'version', MEDIA_DRAWER_VERSION);
  setState(db, 'cursor', '0');
  setState(db, 'ready', '');
  return true;
}

/**
 * 백필 1배치 — id 범위 (cursor, cursor+batchSize] 의 기사 중 영상·포토 범위 해당 행만 서랍에 복사한다.
 * 반환: { done, from, to, copied, maxId, ready }
 */
export function backfillMediaDrawerStep(db, { batchSize = MEDIA_DRAWER_BATCH_SIZE } = {}) {
  ensureVersion(db);
  if (drawerReady(db)) return { done: true, ready: true, copied: 0 };
  const cur = Number(drawerStateValue(db, 'cursor') || '0') || 0;
  const row = db.prepare('SELECT MAX(id) AS m FROM articles').get();
  const maxId = Number(row && row.m) || 0;
  if (cur >= maxId) {
    setState(db, 'ready', '1');
    return { done: true, ready: true, copied: 0, maxId };
  }
  const hi = Math.min(maxId, cur + Math.max(100, Number(batchSize) || MEDIA_DRAWER_BATCH_SIZE));
  const where = `a.id > ? AND a.id <= ? AND ${mediaDrawerScopeExpr('a')}`;
  const info = db.prepare(mediaDrawerCopySql('a', 'articles a', where)).run(cur, hi);
  setState(db, 'cursor', String(hi));
  const done = hi >= maxId;
  if (done) setState(db, 'ready', '1');
  return { done, ready: done, from: cur + 1, to: hi, copied: Number(info && info.changes) || 0, maxId };
}

/**
 * 비동기 백필 — 배치 사이에 setImmediate 로 이벤트 루프를 양보한다(기동 블로킹 없음).
 * 같은 db 에 대해 중복 시작하지 않고 진행 중 Promise 를 돌려준다.
 */
export function startMediaDrawerBackfill(db, { batchSize = MEDIA_DRAWER_BATCH_SIZE, onReady = null } = {}) {
  if (!db) return Promise.resolve({ done: true, ready: false });
  const prev = running.get(db);
  if (prev) return prev;
  const p = (async () => {
    let idleError = 0;
    try {
      for (;;) {
        let step;
        try { step = backfillMediaDrawerStep(db, { batchSize }); }
        catch (e) { idleError += 1; console.warn('[media-drawer] backfill step failed:', e && e.message ? e.message : e); break; }
        if (step.done) break;
        await new Promise((r) => setImmediate(r));
      }
    } finally {
      running.delete(db);
    }
    const ready = drawerReady(db);
    if (ready && typeof onReady === 'function') { try { onReady(); } catch { /* ignore */ } }
    return { done: true, ready };
  })();
  running.set(db, p);
  return p;
}

/** 백필이 끝나 준비(ready)될 때까지 기다린다. 이미 준비됐으면 즉시 resolve. */
export function whenMediaDrawerReady(db, timeoutMs = 30000) {
  if (!db) return Promise.resolve(false);
  if (drawerReady(db)) return Promise.resolve(true);
  const p = running.get(db) || startMediaDrawerBackfill(db);
  return Promise.race([
    p.then(() => drawerReady(db)),
    new Promise((resolve) => setTimeout(() => resolve(drawerReady(db)), Math.max(100, Number(timeoutMs) || 30000)).unref?.()),
  ]).catch(() => false);
}

/* ---------------------------------- 조회 ---------------------------------- */

const SHORTS_ORIENT = new Set(['shorts', '9:16', '9/16', 'vertical']);
const WIDE_ORIENT = new Set(['wide', '16:9', '16/9', 'horizontal']);

function sqlTrimLower(v) {
  // SQLite LOWER(TRIM(x)) 와 같은 결과(앞뒤 공백 제거 + 소문자).
  return String(v == null ? '' : v).replace(/^ +| +$/g, '').toLowerCase();
}

/** store.mjs VIDEO_SHORTS_SQL 과 같은 규칙(JS). */
export function videoShortsOf(r) {
  const orient = sqlTrimLower(r.video_orientation);
  if (SHORTS_ORIENT.has(orient)) return true;
  if (WIDE_ORIENT.has(orient)) return false;
  const url = String(r.video_url == null ? '' : r.video_url).toLowerCase();
  if (url.includes('/shorts/') || url.includes('youtube.com/shorts') || url.includes('#shorts')) return true;
  const title = String(r.title == null ? '' : r.title).toLowerCase();
  return title.includes('#shorts') || title.includes('#쇼츠');
}

/** store.mjs EFFECTIVE_TIME_SQL 과 같은 식(JS · COALESCE 는 NULL 일 때만 다음 값으로). */
export function effectiveTimeOf(r) {
  let t = r.status === 'embargo' ? r.embargo_at : r.published_at;
  if (t == null) t = r.published_at;
  if (t == null) t = r.created_at;
  return t == null ? '' : String(t);
}

/**
 * 서랍 + (있으면) 영상 카테고리 기사 범위를 합쳐 정렬된 항목 배열로 돌려준다.
 *   항목: { id, shorts, status, embargoAt, sortTime }
 *   · 서랍에서 flag(is_video|is_photo)=1 인 행
 *   · categoryIds 가 있으면 그 카테고리(1·2차)에 속한 기사도 포함(기존 mediaScopeSql 과 같은 범위) —
 *     이 부분은 기존 category_id / secondary_category_id 인덱스를 탄다.
 *   · 정렬: sort_time DESC, id DESC (store.mjs articleOrder 와 동일).
 */
export function drawerMediaEntries(db, flag, categoryIds = null) {
  const isPhoto = flag === 'is_main_photo';
  const col = isPhoto ? 'is_photo' : 'is_video';
  const rows = db.prepare(`SELECT article_id AS id, shape, status, embargo_at, sort_time FROM media_drawer WHERE ${col} = 1`).all();
  const byId = new Map();
  for (const r of rows) {
    const id = Number(r.id);
    byId.set(id, {
      id,
      shorts: r.shape === 'shorts',
      status: String(r.status ?? ''),
      embargoAt: r.embargo_at == null ? null : String(r.embargo_at),
      sortTime: r.sort_time == null ? '' : String(r.sort_time),
    });
  }
  if (Array.isArray(categoryIds) && categoryIds.length) {
    const marks = categoryIds.map(() => '?').join(',');
    let extra = [];
    try {
      // OR 대신 두 인덱스(category_id · secondary_category_id)를 각각 타는 UNION.
      extra = db.prepare(`SELECT a.id, a.status, a.embargo_at, a.published_at, a.created_at, a.video_url, a.video_orientation, a.title
          FROM articles a WHERE a.category_id IN (${marks})
        UNION
        SELECT a.id, a.status, a.embargo_at, a.published_at, a.created_at, a.video_url, a.video_orientation, a.title
          FROM articles a WHERE a.secondary_category_id IN (${marks})`)
        .all(...categoryIds, ...categoryIds);
    } catch { extra = []; }
    for (const r of extra) {
      const id = Number(r.id);
      if (byId.has(id)) continue;
      byId.set(id, {
        id,
        shorts: videoShortsOf(r),
        status: String(r.status ?? ''),
        embargoAt: r.embargo_at == null ? null : String(r.embargo_at),
        sortTime: effectiveTimeOf(r),
      });
    }
  }
  const entries = [...byId.values()];
  entries.sort((a, b) => (a.sortTime < b.sortTime ? 1 : a.sortTime > b.sortTime ? -1 : 0) || (b.id - a.id));
  return entries;
}

/** 테스트용 — 서랍 상태를 초기화(articles 는 무변경). */
export function resetMediaDrawer(db) {
  try {
    db.exec('DELETE FROM media_drawer');
    db.exec('DELETE FROM media_drawer_state');
  } catch { /* ignore */ }
}
