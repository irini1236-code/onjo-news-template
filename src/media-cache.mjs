// v15.14: 영상·포토 목록/건수 인메모리 캐시 (TTL 60초 · 기사 쓰기 시 즉시 무효화).
//
//  · 대상: store.mjs 의 mediaArticles() · mediaShapeCounts() · countMediaArticles() 가 쓰는
//          '영상·포토 전용 서랍(media_drawer)' 인덱스 스냅샷.
//  · 키: db 핸들(WeakMap) 별 Map → `${flag}|${categoryIds}`.
//  · 무효화: home-cache.mjs 의 attachHomeCacheInvalidation(db, slug) 이 articles·banners·settings·categories
//            쓰기(.run)를 감지하면 clearHomeCache(slug) 와 함께 clearMediaCache(db) 를 호출한다.
//            조회수 증가(UPDATE articles SET views = views + 1)는 무효화하지 않는다.
//  · 테스트: setMediaCacheTtl(ms) · resetMediaCache(db) · mediaCacheStats(db).

const DEFAULT_TTL_MS = 60_000;
const MAX_TTL_MS = 10 * 60_000;
const MAX_ENTRIES_PER_DB = 24;

function initialTtl() {
  const env = Number(process.env.MEDIA_CACHE_TTL_MS);
  if (Number.isFinite(env) && env > 0) return Math.min(env, MAX_TTL_MS);
  return DEFAULT_TTL_MS;
}

let ttlMs = initialTtl();

/** db 핸들 → { entries: Map<key, { value, expiresAt }>, hits, misses, stores } */
const states = new WeakMap();

function stateOf(db) {
  let s = states.get(db);
  if (!s) {
    s = { entries: new Map(), hits: 0, misses: 0, stores: 0 };
    states.set(db, s);
  }
  return s;
}

export function mediaCacheTtl() {
  return ttlMs;
}

/** 테스트·운영 튜닝용 TTL 주입(ms). 1..600000 범위로 자른다. */
export function setMediaCacheTtl(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return ttlMs;
  ttlMs = Math.min(Math.max(1, Math.floor(n)), MAX_TTL_MS);
  return ttlMs;
}

export function mediaCacheGet(db, key) {
  if (!db || !key) return undefined;
  const s = stateOf(db);
  const e = s.entries.get(key);
  if (!e) { s.misses += 1; return undefined; }
  if (Date.now() >= e.expiresAt) {
    s.entries.delete(key);
    s.misses += 1;
    return undefined;
  }
  // LRU: 최근 사용한 키를 맨 뒤로 옮긴다.
  s.entries.delete(key);
  s.entries.set(key, e);
  s.hits += 1;
  return e.value;
}

export function mediaCacheSet(db, key, value) {
  if (!db || !key) return false;
  const s = stateOf(db);
  const now = Date.now();
  s.entries.delete(key);
  s.entries.set(key, { value, expiresAt: now + ttlMs });
  for (const [k, v] of s.entries) {
    if (now >= v.expiresAt) s.entries.delete(k);
  }
  while (s.entries.size > MAX_ENTRIES_PER_DB) {
    const oldest = s.entries.keys().next().value;
    s.entries.delete(oldest);
  }
  s.stores += 1;
  return true;
}

/** db 핸들의 영상·포토 캐시를 비운다(다음 조회에서 서랍으로부터 재구성). */
export function clearMediaCache(db) {
  if (!db) return false;
  if (!states.has(db)) return false;
  states.delete(db);
  return true;
}

export function mediaCacheStats(db) {
  const s = db ? stateOf(db) : { entries: new Map(), hits: 0, misses: 0, stores: 0 };
  return { size: s.entries.size, hits: s.hits, misses: s.misses, stores: s.stores, ttlMs, maxEntries: MAX_ENTRIES_PER_DB };
}

/** 테스트용 초기화 — 엔트리·통계를 모두 비운다. */
export function resetMediaCache(db) {
  if (db) states.delete(db);
}
