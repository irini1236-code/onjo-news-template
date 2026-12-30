// v14.56: 미등록 도메인(Host) 접속 차단 — 요청 Host 헤더를 사이트별 허용 목록과 대조한다.
//
// 허용 기준(요청 1건마다):
//   1) 테넌트에 등록된 도메인 — registry(tenants.json) 의 domain·domains, tenant.meta 의 domain/site_url,
//      라우트가 넘겨준 DB 설정(settings.domain · settings.site_url)
//   2) 환경변수 허용 목록 — ALLOWED_HOSTS(쉼표·공백 구분 · '*.example.com' 와일드카드 · 하위 도메인 허용)
//      · SITE_URL
//   3) Railway — RAILWAY_PUBLIC_DOMAIN · RAILWAY_STATIC_URL · RAILWAY_PRIVATE_DOMAIN · RAILWAY_SERVICE_*_URL
//   4) 이 서비스의 Railway 기본 공개 주소 — <RAILWAY_SERVICE_NAME>.up.railway.app / <서비스>-*.up.railway.app
//   5) 내부 헬스체크 — loopback(127.0.0.1 · localhost · ::1 · 0.0.0.0) · 사설 IP · *.railway.internal ·
//      *.railway.app 는 /api/health 에서만 허용. 로컬 개발(비배포) 환경에서는 loopback 을 모든 경로에서 허용한다.
//   6) ALLOWED_HOSTS · SITE_URL 등에 적힌 호스트의 하위 도메인도 허용한다.
//
// 차단 시 403. (API 경로는 JSON, 그 밖은 오류 화면)

/** Host 헤더 값 → 비교용 호스트. 포트·대괄호·끝 점·앞 www. 를 벗긴다. */
export function normalizeHostValue(hostHeader) {
  let host = String(hostHeader || '').trim().toLowerCase();
  if (!host) return '';
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end > 0) host = host.slice(1, end);
  } else {
    host = host.split(':')[0];
  }
  host = host.replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  return host;
}

/** 허용 목록 항목 정규화 — URL·포트·앞 www. 를 벗기고 '*.example.com' 와일드카드를 유지한다. */
export function normalizeAllowedEntry(entry) {
  let e = String(entry || '').trim().toLowerCase();
  if (!e) return '';
  e = e.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  let wildcard = false;
  if (e.startsWith('*.')) { wildcard = true; e = e.slice(2); }
  else if (e.startsWith('.')) { wildcard = true; e = e.slice(1); }
  if (e.startsWith('[')) {
    const end = e.indexOf(']');
    if (end > 0) e = e.slice(1, end);
  } else {
    e = e.split(':')[0];
  }
  e = e.replace(/\.$/, '').replace(/^www\./, '');
  if (!e) return '';
  return (wildcard ? '*.' : '') + e;
}

function isLoopbackHost(host) {
  return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1';
}

function isPrivateIpHost(host) {
  const h = String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h.includes(':')) {
    if (h === '::1' || h === '::') return true;
    if (/^f[cd]/.test(h)) return true; // fc00::/7
    if (/^fe[89ab]/.test(h)) return true; // fe80::/10
    if (h.startsWith('::ffff:')) return isPrivateIpHost(h.slice(7));
    return false;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const a = Number(m[1]); const b = Number(m[2]);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isRailwayInternal(host) {
  return host.endsWith('.railway.internal') || host === 'railway.internal';
}

function isRailwayApp(host) {
  return host.endsWith('.railway.app') || host === 'railway.app';
}

/** 배포(Railway · 운영 NODE_ENV=production) 환경인가 — 로컬 개발·단위 시험에서는 loopback 을 열어 둔다. */
export function isDeployedEnv(env = process.env) {
  if (env.RAILWAY_ENVIRONMENT || env.RAILWAY_ENVIRONMENT_ID || env.RAILWAY_PROJECT_ID || env.RAILWAY_ENVIRONMENT_NAME) return true;
  return String(env.NODE_ENV || '').toLowerCase() === 'production';
}

/** 이 서비스 몫의 Railway 기본 주소(<서비스>.up.railway.app · <서비스>-production.up.railway.app 등)인가. */
function isOwnRailwayAppHost(host, env = process.env) {
  if (!host.endsWith('.up.railway.app')) return false;
  const svc = String(env.RAILWAY_SERVICE_NAME || '').trim().toLowerCase();
  if (!svc) return false;
  const sub = host.slice(0, -'.up.railway.app'.length);
  return sub === svc || sub.startsWith(`${svc}-`);
}

/** 이 테넌트(사이트)에 허용된 호스트 항목 집합(정규화 전 문자열). */
export function allowedHostEntries({ tenant = null, registry = null, env = process.env, extraHosts = [] } = {}) {
  const out = new Set();
  const add = (v) => { const n = normalizeAllowedEntry(v); if (n) out.add(n); };
  for (const v of String(env.ALLOWED_HOSTS || env.ONJO_ALLOWED_HOSTS || '').split(/[,;\s]+/)) add(v);
  add(env.SITE_URL);
  add(env.RAILWAY_PUBLIC_DOMAIN);
  add(env.RAILWAY_STATIC_URL);
  add(env.RAILWAY_PRIVATE_DOMAIN);
  for (const [k, v] of Object.entries(env)) if (/^RAILWAY_SERVICE_.+_URL$/.test(k)) add(v);
  const slug = tenant && tenant.slug;
  const entry = registry && Array.isArray(registry.tenants) ? registry.tenants.find((t) => t.slug === slug) : null;
  if (entry) {
    add(entry.domain);
    for (const d of Array.isArray(entry.domains) ? entry.domains : []) add(d);
  }
  const meta = (tenant && tenant.meta) || {};
  add(meta.domain);
  add(meta.site_url);
  for (const d of Array.isArray(meta.domains) ? meta.domains : []) add(d);
  for (const d of Array.isArray(meta.allowed_hosts) ? meta.allowed_hosts : []) add(d);
  for (const v of extraHosts || []) add(v);
  return out;
}

function matchesEntry(host, entry) {
  if (entry.startsWith('*.')) {
    const base = entry.slice(2);
    return host === base || host.endsWith('.' + base);
  }
  return host === entry || host.endsWith('.' + entry);
}

/**
 * 요청 Host 가 허용 목록에 있는지 판정한다.
 * @returns {{ allowed: boolean, reason: string, host: string }}
 */
export function checkHostAllowed({ hostHeader, path: reqPath = '/', tenant = null, registry = null, env = process.env, extraHosts = [], deployed } = {}) {
  const host = normalizeHostValue(hostHeader);
  if (!host) return { allowed: true, reason: 'no-host', host };
  const isHealth = String(reqPath || '') === '/api/health';
  const prod = deployed == null ? isDeployedEnv(env) : !!deployed;

  // 내부(loopback · 사설 IP · Railway 내부망) — 헬스체크와 로컬 개발에서만 허용
  if (isLoopbackHost(host) || isPrivateIpHost(host)) {
    if (isHealth || !prod) return { allowed: true, reason: 'loopback', host };
    return { allowed: false, reason: 'loopback-in-production', host };
  }
  if (isRailwayInternal(host)) {
    if (isHealth || !prod) return { allowed: true, reason: 'railway-internal', host };
    return { allowed: false, reason: 'railway-internal-not-health', host };
  }
  if (isRailwayApp(host)) {
    if (isHealth || !prod || isOwnRailwayAppHost(host, env)) return { allowed: true, reason: 'railway-app', host };
    return { allowed: false, reason: 'railway-app-not-own-service', host };
  }

  for (const entry of allowedHostEntries({ tenant, registry, env, extraHosts })) {
    if (entry && matchesEntry(host, entry)) return { allowed: true, reason: 'registered-host', host };
  }
  return { allowed: false, reason: 'unregistered-host', host };
}
