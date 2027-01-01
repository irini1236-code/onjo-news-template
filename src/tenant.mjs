// Tenant registry + per-tenant database handles (multi-tenant by Host header).

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from './db.mjs';
import { hashPassword } from './auth.mjs';
import { attachHomeCacheInvalidation } from './home-cache.mjs';
import { drawerReady, startMediaDrawerBackfill } from './media-drawer.mjs';

export const ROOT_DIR = path.resolve(import.meta.dirname, '..');
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));
export const TENANTS_DIR = path.join(DATA_DIR, 'tenants');
export const REGISTRY_PATH = path.join(DATA_DIR, 'tenants.json');

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;

export function isValidSlug(slug) {
  return SLUG_RE.test(String(slug || ''));
}

export function tenantDir(slug) {
  return path.join(TENANTS_DIR, slug);
}

export function tenantDbPath(slug) {
  return path.join(tenantDir(slug), 'site.db');
}

export function tenantUploadsDir(slug) {
  return path.join(tenantDir(slug), 'uploads');
}

export function normalizeHost(hostHeader) {
  let host = String(hostHeader || '').trim().toLowerCase();
  if (!host) return '';
  if (host.startsWith('[')) return host; // IPv6 literal
  host = host.split(':')[0];
  host = host.replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  return host;
}

export function normalizeDomain(domain) {
  return normalizeHost(String(domain || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, ''));
}

let registryCache = null;
let registryMtime = 0;

export function loadRegistry() {
  try {
    const st = fs.statSync(REGISTRY_PATH);
    if (registryCache && st.mtimeMs === registryMtime) return registryCache;
    const parsed = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
    registryCache = {
      version: parsed.version || 1,
      default: parsed.default || (parsed.tenants && parsed.tenants[0] && parsed.tenants[0].slug) || null,
      tenants: Array.isArray(parsed.tenants) ? parsed.tenants : [],
    };
    registryMtime = st.mtimeMs;
    return registryCache;
  } catch {
    registryCache = { version: 1, default: null, tenants: [] };
    registryMtime = 0;
    return registryCache;
  }
}

export function saveRegistry(reg) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${REGISTRY_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, default: reg.default || null, tenants: reg.tenants || [] }, null, 2) + '\n');
  fs.renameSync(tmp, REGISTRY_PATH);
  registryCache = null;
  registryMtime = 0;
}

const handles = new Map();

// One-time bootstrap: explicit tenant, unique new identity and secret. No customer account elevation.
export function bootstrapHq(db,slug,env=process.env){
  if(!env.ONJO_HQ_BOOTSTRAP_TENANT||env.ONJO_HQ_BOOTSTRAP_TENANT!==slug)return 'not-configured';
  const username=String(env.ONJO_HQ_BOOTSTRAP_USERNAME||'').trim();
  const password=String(env.ONJO_HQ_BOOTSTRAP_PASSWORD||'');
  if(!/^[A-Za-z0-9_.-]{3,60}$/.test(username)||password.length<14)return 'invalid-config';
  const hash=hashPassword(password);
  db.exec('BEGIN IMMEDIATE');
  try {
    if(db.prepare("SELECT 1 FROM settings WHERE key='hq_bootstrap_completed'").get()||db.prepare("SELECT 1 FROM users WHERE role='hq'").get()){db.exec('ROLLBACK');return 'already-initialized';}
    if(db.prepare('SELECT id FROM users WHERE username=?').get(username)){db.exec('ROLLBACK');return 'username-exists';}
    db.prepare('INSERT INTO users(username,password_hash,display_name,role,created_at)VALUES(?,?,?,?,?)').run(username,hash,'온조 본사 관리자','hq',new Date().toISOString());
    db.prepare("INSERT INTO settings(key,value)VALUES('hq_bootstrap_completed','1')").run();
    db.exec('COMMIT');return 'created';
  } catch(e){try{db.exec('ROLLBACK')}catch{}throw e;}
}


/** Open (and cache) a tenant by slug. Returns null if it does not exist. */
export function getTenant(slug) {
  if (!slug || !isValidSlug(slug)) return null;
  if (handles.has(slug)) return handles.get(slug);
  const dir = tenantDir(slug);
  const dbPath = tenantDbPath(slug);
  if (!fs.existsSync(dbPath)) return null;
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000; PRAGMA cache_size = -65536;');
  initSchema(db);
  // v14.51: 홈 데이터(articles·banners·settings·categories) 쓰기가 일어나면 그 테넌트의 홈 캐시를 즉시 비운다.
  attachHomeCacheInvalidation(db, slug);
  // v15.14: 영상·포토 전용 서랍(media_drawer)이 아직 안 채워졌으면 배치(5,000건)로 나눠 비동기 백필한다(기동 블로킹 없음).
  if (!drawerReady(db)) setImmediate(() => { startMediaDrawerBackfill(db).catch((e) => console.warn('[media-drawer] backfill error:', e && e.message ? e.message : e)); });
  const hqBootstrap=bootstrapHq(db,slug);if(hqBootstrap==='created')console.log('[news-template] HQ account initialized');
  const uploadsDir = tenantUploadsDir(slug);
  fs.mkdirSync(uploadsDir, { recursive: true });
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'tenant.json'), 'utf8')); } catch { /* ignore */ }
  const tenant = { slug, dir, db, dbPath, uploadsDir, meta };
  handles.set(slug, tenant);
  return tenant;
}

/** Pick the tenant for an incoming request (Host header → registry, then TENANT env, then default). */
export function resolveTenant(req) {
  const reg = loadRegistry();
  const host = normalizeHost(req.headers.host);
  if (host && reg.tenants.length) {
    const byHost = reg.tenants.find((t) => normalizeDomain(t.domain) === host);
    if (byHost) {
      const t = getTenant(byHost.slug);
      if (t) return t;
    }
  }
  const envSlug = process.env.TENANT ? String(process.env.TENANT).trim() : '';
  if (envSlug) {
    const t = getTenant(envSlug);
    if (t) return t;
  }
  if (reg.default) {
    const t = getTenant(reg.default);
    if (t) return t;
  }
  for (const entry of reg.tenants) {
    const t = getTenant(entry.slug);
    if (t) return t;
  }
  return null;
}

export function closeAllTenants() {
  for (const t of handles.values()) {
    try { t.db.close(); } catch { /* ignore */ }
  }
  handles.clear();
}
