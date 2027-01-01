// v15.18: 온조 마스터 스위치(구독 모듈 권한) 실시간 연동 — onjo.kr 고객사·권한 API.
//   · onjo.kr  GET /api/tenants/:slug/entitlements  (Authorization: Bearer ONJO_ENTITLEMENTS_TOKEN)
//   · 고객사 사이트 /admin 이 이 값을 30초 캐시로 읽어 구독 모듈(출입처 수신·배너 제작·영상(컷) 제작) 메뉴·접근을 켜고 끈다.
//   · 화면·로그·응답 어디에도 토큰 값을 남기지 않는다(환경변수로만 읽는다).
//   · 기본값은 fail-closed — 신규 모듈은 OFF, 기존 기사·설정·회원·배너 관리(핵심 기능)는 절대 막지 않는다.
//   · hub 장애 시 직전 성공 캐시가 있으면 유지(일시 장애로 정상 고객사가 잠기지 않게).

export const ENTITLEMENT_MODULES = ['home', 'desk', 'banner', 'cut'];
export const ENTITLEMENT_CACHE_TTL_MS = 30 * 1000;
export const ENTITLEMENT_FAILURE_TTL_MS = 5 * 1000;
export const ENTITLEMENT_FETCH_TIMEOUT_MS = 3000;

// 환경변수 미설정 · hub 장애(캐시 없음) 시 기본값: 핵심 기능만 열고 신규 3개 모듈은 닫는다(fail-closed).
export function defaultEntitlements() {
  return {
    connected: false,
    status: 'active',
    slug: '',
    name: '',
    modules: { home: true, desk: false, banner: false, cut: false },
    limits: { ai_monthly_limit: null, storage_limit_gb: null },
    updated_at: '',
  };
}

function cloneEntitlements(ent) {
  return {
    connected: !!(ent && ent.connected),
    status: ent && ent.status === 'suspended' ? 'suspended' : 'active',
    slug: String((ent && ent.slug) || ''),
    name: String((ent && ent.name) || ''),
    modules: {
      home: !!(ent && ent.modules && ent.modules.home),
      desk: !!(ent && ent.modules && ent.modules.desk),
      banner: !!(ent && ent.modules && ent.modules.banner),
      cut: !!(ent && ent.modules && ent.modules.cut),
    },
    limits: {
      ai_monthly_limit: numOrNull(ent && ent.limits && ent.limits.ai_monthly_limit),
      storage_limit_gb: numOrNull(ent && ent.limits && ent.limits.storage_limit_gb),
    },
    updated_at: String((ent && ent.updated_at) || ''),
  };
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// hub 응답 검증 — ok:false·modules 누락·비정상 형식은 실패로 본다. 모듈 값은 true 일 때만 ON(그 외 OFF).
export function normalizeEntitlementsPayload(raw, slug) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.ok === false) return null;
  const m = raw.modules;
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const modules = {};
  for (const key of ENTITLEMENT_MODULES) modules[key] = m[key] === true;
  const lim = raw.limits && typeof raw.limits === 'object' ? raw.limits : {};
  return {
    connected: true,
    status: raw.status === 'suspended' ? 'suspended' : 'active',
    slug: String(raw.slug || slug || ''),
    name: String(raw.name || ''),
    modules,
    limits: {
      ai_monthly_limit: numOrNull(lim.ai_monthly_limit),
      storage_limit_gb: numOrNull(lim.storage_limit_gb),
    },
    updated_at: raw.updated_at ? String(raw.updated_at) : '',
  };
}

function envConfig() {
  return {
    hubUrl: String(process.env.ONJO_HUB_URL || '').trim().replace(/\/+$/, ''),
    token: String(process.env.ONJO_ENTITLEMENTS_TOKEN || '').trim(),
    slugEnv: String(process.env.ONJO_TENANT_SLUG || '').trim().toLowerCase(),
  };
}

export function tenantSlugFor(ctx) {
  const { slugEnv } = envConfig();
  if (slugEnv) return slugEnv;
  const slug = ctx && ctx.tenant && ctx.tenant.slug ? String(ctx.tenant.slug) : '';
  return slug.trim().toLowerCase();
}

// key: `${hubUrl}|${slug}` → { payload, at, ok }
const cache = new Map();

export function clearEntitlementsCache() {
  cache.clear();
}

function wantsRefresh(ctx, force) {
  if (force) return true;
  try {
    const q = ctx && ctx.query;
    if (q && typeof q.get === 'function' && q.get('refresh') === '1') return true;
  } catch { /* ignore */ }
  return false;
}

/**
 * 고객사 구독 권한 읽기.
 *  · ONJO_HUB_URL · ONJO_ENTITLEMENTS_TOKEN · slug 가 모두 있을 때만 hub 를 호출한다(타임아웃 3초).
 *  · 30초 인메모리 캐시. ?refresh=1 또는 { force: true } 면 즉시 재조회.
 *  · 실패 시 직전 성공 캐시 유지 → 없으면 fail-closed 기본값(신규 모듈 OFF · 핵심 기능 보존).
 */
export async function getEntitlements(ctx, { force = false } = {}) {
  const { hubUrl, token, slugEnv } = envConfig();
  const slug = tenantSlugFor(ctx);
  if (!hubUrl || !token || !slug) return defaultEntitlements();

  const key = `${hubUrl}|${slug}`;
  const now = Date.now();
  const prev = cache.get(key);
  const hard = wantsRefresh(ctx, force);
  if (prev && !hard) {
    const ttl = prev.ok ? ENTITLEMENT_CACHE_TTL_MS : ENTITLEMENT_FAILURE_TTL_MS;
    if (now - prev.at < ttl) return cloneEntitlements(prev.payload);
  }

  try {
    const url = `${hubUrl}/api/tenants/${encodeURIComponent(slug)}/entitlements`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(ENTITLEMENT_FETCH_TIMEOUT_MS),
    });
    if (!res || !res.ok) throw new Error('hub_unavailable');
    const data = await res.json();
    const payload = normalizeEntitlementsPayload(data, slug);
    if (!payload) throw new Error('hub_bad_payload');
    cache.set(key, { payload, at: Date.now(), ok: true });
    return cloneEntitlements(payload);
  } catch {
    // 직전 성공 캐시가 있으면 그대로 유지한다(일시적 장애로 정상 고객사가 잠기지 않게).
    if (prev && prev.ok) return cloneEntitlements(prev.payload);
    cache.set(key, { payload: defaultEntitlements(), at: Date.now(), ok: false });
    return defaultEntitlements();
  }
}

// 구독 모듈 ON 여부 — true 일 때만 허용(문자열 'true'·1 등은 OFF 로 본다).
export function isModuleOn(entitlements, key) {
  return !!(entitlements && entitlements.modules && entitlements.modules[key] === true);
}

// 일시정지(suspended) — hub 에서 실제로 받아 온 상태일 때만(기본값은 active).
export function isSuspended(entitlements) {
  return !!(entitlements && entitlements.connected === true && entitlements.status === 'suspended');
}

// 요청의 user 객체에 권한을 비열거(non-enumerable) 속성으로 붙인다 — JSON 직렬화·템플릿 출력에 새지 않는다.
const ENT_KEY = Symbol('onjo.entitlements');

export function attachEntitlements(user, entitlements) {
  if (!user || typeof user !== 'object') return user;
  try {
    Object.defineProperty(user, ENT_KEY, {
      value: entitlements || defaultEntitlements(),
      enumerable: false,
      configurable: true,
      writable: true,
    });
  } catch { /* ignore */ }
  return user;
}

export function entitlementsOf(user) {
  return (user && user[ENT_KEY]) || defaultEntitlements();
}
