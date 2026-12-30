// v14.51: 공개 홈(/) 인메모리 캐시 — TTL 60초 + 콘텐츠·배너·설정 변경 시 즉시 무효화.
//
//  · 대상: GET/HEAD `/` 의 공개 HTML 만. 쿼리스트링이 없거나 안전 파라미터(utm_*·fbclid·gclid·_ga)만 있을 때.
//  · 제외: 관리자 세션 쿠키(ns_sid)·미리보기/드래프트 쿠키·그 밖의 쿼리스트링(?preview= 등)·GET/HEAD 외 메서드.
//  · 키: `${tenant.slug}|${mobile ? 'm' : 'd'}` — 테넌트별·기기별로 분리(수동 AdSense 배너 기기 분기).
//  · 엔트리 수(32개)·크기(4MB) 상한을 두고 오래된 것부터 LRU 로 밀어낸다.
//  · 응답 헤더: X-Home-Cache: HIT | MISS | BYPASS (Cache-Control: no-cache 는 그대로).
//  · 무효화: API/관리자 쓰기 핸들러에서 clearHomeCache(slug) 를 직접 호출하고,
//            db.prepare 래퍼(attachHomeCacheInvalidation)가 articles·banners·settings·categories 쓰기를 자동 감지해 한 번 더 비운다.

import { parseCookies } from './http.mjs';
import { isMobileUa } from './util.mjs';

const DEFAULT_TTL_MS = 60_000;
const MAX_ENTRIES = 32;
const MAX_ENTRY_BYTES = 4 * 1024 * 1024;
const MAX_TTL_MS = 10 * 60_000;

// 홈 HTML 이 아닌 다른 것을 그리는 쿼리 파라미터가 붙으면 캐시하지 않는다 — 안전한 추적 파라미터만 통과.
const SAFE_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'fbclid', 'gclid', 'gbraid', 'wbraid', 'msclkid', 'yclid', '_ga', '_gl', 'igshid', 'naver',
]);
const UNSAFE_COOKIE_RE = /^(ns_sid|sid|session|preview|draft|admin)/i;

// 홈 렌더에 영향을 주는 테이블 — 이 테이블에 쓰기가 일어나면 캐시를 비운다.
const HOME_TABLES = new Set(['articles', 'banners', 'settings', 'categories']);
const VIEWS_ONLY_RE = /^\s*UPDATE\s+["`[]?articles["`\]]?\s+SET\s+["`[]?views["`\]]?\s*=\s*["`[]?views["`\]]?\s*\+\s*1\b/i;

function initialTtl() {
  const env = Number(process.env.HOME_CACHE_TTL_MS);
  if (Number.isFinite(env) && env > 0) return Math.min(env, MAX_TTL_MS);
  return DEFAULT_TTL_MS;
}

let ttlMs = initialTtl();
let hits = 0;
let misses = 0;
let stores = 0;
let evictions = 0;
let invalidations = 0;

/** key -> { html, bytes, expiresAt } (Map 순서 = LRU 순서, 오래된 것이 앞) */
const entries = new Map();

export function homeCacheTtl() {
  return ttlMs;
}

/** 테스트·운영 튜닝용 TTL 주입(ms). 1..600000 범위로 자른다. */
export function setHomeCacheTtl(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return ttlMs;
  ttlMs = Math.min(Math.max(1, Math.floor(n)), MAX_TTL_MS);
  return ttlMs;
}

/** 캐시 키 계산 — 캐시 대상이 아니면 null. */
export function homeCacheKey(ctx) {
  if (!ctx || !ctx.req || !ctx.tenant) return null;
  const req = ctx.req;
  const method = String(ctx.method || req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return null;
  let path = ctx.path;
  let url = ctx.url;
  if (path == null || !url) {
    try { url = url || new URL(req.url || '/', 'http://localhost'); } catch { return null; }
    if (path == null) {
      path = url.pathname || '/';
      if (path.length > 1 && path.endsWith('/')) path = path.replace(/\/+$/, '');
    }
  }
  if (path !== '/') return null;
  // 안전 파라미터 외의 쿼리스트링(?preview= · ?draft= · ?page= …)은 절대 캐시하지 않는다.
  if (url.searchParams) {
    for (const k of url.searchParams.keys()) {
      if (!SAFE_PARAMS.has(String(k).toLowerCase())) return null;
    }
  } else if (url.search && url.search !== '?') {
    return null;
  }
  // 관리자 세션·미리보기 쿠키가 있으면 캐시를 쓰지도, 채우지도 않는다.
  const cookies = parseCookies(req);
  for (const name of Object.keys(cookies)) {
    if (UNSAFE_COOKIE_RE.test(name)) return null;
  }
  const ua = req.headers && req.headers['user-agent'];
  const mobile = isMobileUa(ua);
  return `${ctx.tenant.slug || 'default'}|${mobile ? 'm' : 'd'}`;
}

export function homeCacheGet(key) {
  if (!key) return null;
  const e = entries.get(key);
  if (!e) { misses += 1; return null; }
  if (Date.now() >= e.expiresAt) {
    entries.delete(key);
    misses += 1;
    return null;
  }
  // LRU: 최근 사용한 키를 맨 뒤로 옮긴다.
  entries.delete(key);
  entries.set(key, e);
  hits += 1;
  return e.html;
}

export function homeCacheSet(key, html) {
  if (!key || typeof html !== 'string' || !html) return false;
  const bytes = Buffer.byteLength(html, 'utf8');
  if (bytes > MAX_ENTRY_BYTES) return false;
  const now = Date.now();
  entries.delete(key);
  entries.set(key, { html, bytes, expiresAt: now + ttlMs });
  // 만료된 엔트리 정리
  for (const [k, v] of entries) {
    if (now >= v.expiresAt) entries.delete(k);
  }
  // 상한 초과 시 가장 오래된 것부터 LRU 제거
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    entries.delete(oldest);
    evictions += 1;
  }
  stores += 1;
  return true;
}

/** 테넌트( slug )의 홈 캐시를 비운다. 인자 없으면 전체. */
export function clearHomeCache(tenantSlug) {
  if (!tenantSlug) {
    const n = entries.size;
    entries.clear();
    invalidations += 1;
    return n;
  }
  const prefix = `${String(tenantSlug)}|`;
  let removed = 0;
  for (const k of Array.from(entries.keys())) {
    if (k.startsWith(prefix)) { entries.delete(k); removed += 1; }
  }
  invalidations += 1;
  return removed;
}

export function homeCacheStats() {
  return { size: entries.size, hits, misses, stores, evictions, invalidations, ttlMs, maxEntries: MAX_ENTRIES, maxEntryBytes: MAX_ENTRY_BYTES };
}

/** 테스트용 초기화 — 엔트리·통계를 모두 비운다. */
export function resetHomeCache({ ttl } = {}) {
  entries.clear();
  hits = 0; misses = 0; stores = 0; evictions = 0; invalidations = 0;
  if (ttl != null) setHomeCacheTtl(ttl);
}

/** SQL 이 홈 렌더 데이터(articles·banners·settings·categories)를 바꾸는 쓰기인가. */
export function affectsHomeData(sql) {
  const s = String(sql || '');
  const m = /^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["`[]?([A-Za-z_][A-Za-z0-9_]*)/i.exec(s);
  if (!m) {
    // 테이블을 알아볼 수 없는 쓰기(CTE 등)는 보수적으로 무효화한다.
    return /^\s*(?:INSERT|UPDATE|DELETE|REPLACE|WITH)\b/i.test(s);
  }
  const table = m[1].toLowerCase();
  if (!HOME_TABLES.has(table)) return false;
  // 조회수 증가(UPDATE articles SET views = views + 1)는 홈을 바꾸지 않는다 — 매 기사 열람마다 캐시를 비우지 않도록 제외.
  if (table === 'articles' && VIEWS_ONLY_RE.test(s)) return false;
  return true;
}

/**
 * 테넌트 DB 핸들의 prepare 를 감싸, 홈 데이터를 바꾸는 쓰기(.run)가 일어나면 그 테넌트 홈 캐시를 즉시 비운다.
 * (핸들러의 명시적 clearHomeCache 호출을 빠뜨린 경로를 위한 안전망.)
 */
export function attachHomeCacheInvalidation(db, tenantSlug) {
  if (!db || typeof db.prepare !== 'function' || db.__homeCacheHook) return db;
  const origPrepare = db.prepare.bind(db);
  const slug = tenantSlug || 'default';
  db.prepare = function prepareWithHomeCache(sql) {
    const stmt = origPrepare(sql);
    if (!affectsHomeData(sql)) return stmt;
    return new Proxy(stmt, {
      get(target, prop) {
        if (prop === 'run') {
          return (...args) => {
            const result = target.run(...args);
            clearHomeCache(slug);
            return result;
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  };
  try { Object.defineProperty(db, '__homeCacheHook', { value: true, enumerable: false }); } catch { db.__homeCacheHook = true; }
  return db;
}
