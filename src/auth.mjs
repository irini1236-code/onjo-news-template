// Password hashing (scrypt), admin sessions, API key checks, role/permission helpers.

import crypto from 'node:crypto';
import { nowIso, addDaysIso } from './util.mjs';
import { parseCookies, serializeCookie, isSecureRequest } from './http.mjs';

export const SESSION_COOKIE = 'ns_sid';
const SESSION_DAYS = 7;

/* ---------------------------------- v14.55 권한 체계 (일반독자·기자·관리자·온조 본사) ---------------------------------- */

export const ROLES = ['reader', 'reporter', 'admin', 'hq'];
export const ROLE_LABELS = { reader: '일반독자', reporter: '기자', admin: '관리자', hq: '온조 본사' };
export const PERMISSION_KEYS = ['edit_published', 'manage_banners'];
export const PERMISSION_LABELS = {
  edit_published: '출력된 기사 편집',
  manage_banners: '배너 등록·수정·삭제',
};

/** 역할 값 정규화 — reader(일반독자) · reporter(기자) · admin(고객사 관리자) · hq(온조 본사). 알 수 없는 값은 가장 낮은 권한(reader). */
export function normalizeRole(role) {
  const r = String(role ?? '').trim().toLowerCase();
  if (ROLES.includes(r)) return r;
  if (['member', 'user', 'subscriber', 'guest', '독자', '일반독자'].includes(r)) return 'reader';
  if (['journalist', 'writer', 'editor', '기자'].includes(r)) return 'reporter';
  if (['administrator', 'manager', '관리자'].includes(r)) return 'admin';
  return 'reader';
}

export function roleLabel(role) {
  return ROLE_LABELS[normalizeRole(role)] || ROLE_LABELS.reader;
}

function bool(v) {
  if (v === true || v === 1) return true;
  const s = String(v ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'on';
}

/** 기자별 추가 권한(JSON) 파싱 — {"edit_published":bool,"manage_banners":bool}. 잘못된 값이면 모두 false. */
export function parsePermissions(raw) {
  let src = raw;
  if (typeof raw === 'string') {
    try { src = raw.trim() ? JSON.parse(raw) : {}; } catch { src = {}; }
  }
  if (!src || typeof src !== 'object' || Array.isArray(src)) src = {};
  const out = {};
  for (const k of PERMISSION_KEYS) out[k] = bool(src[k]);
  return out;
}

export function serializePermissions(obj) {
  const p = parsePermissions(obj);
  return JSON.stringify(p);
}

/**
 * 사용자가 특정 추가 권한을 갖는지.
 *  · admin / hq 는 모든 권한 보유
 *  · reporter 는 users.permissions JSON 의 개별 ON/OFF 값
 *  · reader 는 아무 추가 권한 없음
 */
export function hasPerm(user, perm) {
  if (!user) return false;
  const role = normalizeRole(user.role);
  if (role === 'admin' || role === 'hq') return true;
  if (role !== 'reporter') return false;
  if (!PERMISSION_KEYS.includes(perm)) return false;
  return !!parsePermissions(user.permissions)[perm];
}

export function isAdminRole(user) {
  const role = normalizeRole(user && user.role);
  return role === 'admin' || role === 'hq';
}

export function isHq(user) {
  return normalizeRole(user && user.role) === 'hq';
}

/** 관리자 화면(/admin) 접근 가능 — 기자·관리자·본사. 일반독자는 불가. */
export function canAccessAdmin(user) {
  const role = normalizeRole(user && user.role);
  return role === 'reporter' || role === 'admin' || role === 'hq';
}

/** 새 기사 작성 — 기자(등록대기 저장만)·관리자·본사 */
export function canCreateArticle(user) {
  return canAccessAdmin(user);
}

/** 즉시출력·엠바고 발행(상태 전환) — 관리자·본사만 */
export function canPublishArticle(user) {
  return isAdminRole(user);
}

/** 기존 기사(legacy 포함)의 본인 기사 여부 — author_user_id 우선, 없으면 reporter/reporter_email 호환 판별 */
export function isArticleOwner(user, article) {
  if (!user || !article) return false;
  const uid = Number(user.id || 0);
  const author = article.author_user_id == null || article.author_user_id === '' ? 0 : Number(article.author_user_id);
  if (author > 0) return uid > 0 && author === uid;
  // author_user_id 가 없는 기존 기사: 기자명(reporter) 또는 기자 이메일(reporter_email)이 계정과 일치하면 본인 기사
  const rep = String(article.reporter || '').trim();
  const repEmail = String(article.reporter_email || '').trim().toLowerCase();
  const names = [user.displayName, user.display_name, user.name, user.username]
    .map((v) => String(v || '').trim()).filter(Boolean);
  if (rep && names.includes(rep)) return true;
  const emails = [user.email, user.email_address].map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
  if (repEmail && emails.includes(repEmail)) return true;
  return false;
}

/**
 * 기사 편집 권한.
 *  · admin / hq: 모든 기사
 *  · reporter: 본인 기사만. 출력 전(draft·embargo)은 항상, 출력(published)된 기사는 edit_published ON 일 때만
 *  · reader: 불가
 */
export function canEditArticle(user, article) {
  if (!user || !article) return false;
  const role = normalizeRole(user.role);
  if (role === 'admin' || role === 'hq') return true;
  if (role !== 'reporter') return false;
  if (!isArticleOwner(user, article)) return false;
  if (String(article.status || '') !== 'published') return true;
  return hasPerm(user, 'edit_published');
}

/** 기사 삭제 — 관리자·본사 전용 (기자·일반독자 불가) */
export function canDeleteArticle(user) {
  return isAdminRole(user);
}

/** 배너 등록·수정·삭제 — 관리자·본사 또는 manage_banners ON 인 기자 */
export function canManageBanners(user) {
  const role = normalizeRole(user && user.role);
  if (role === 'admin' || role === 'hq') return true;
  if (role === 'reporter') return hasPerm(user, 'manage_banners');
  return false;
}

/** 회원·권한 관리 — 관리자·본사 */
export function canManageUsers(user) {
  return isAdminRole(user);
}

/** 사이트 설정·카테고리·제보·의견 관리 — 관리자·본사 */
export function canManageSettings(user) {
  return isAdminRole(user);
}

/** 댓글 삭제 — 관리자·본사는 모두, 그 외에는 본인이 작성(user_id 일치)한 댓글만 */
export function canDeleteComment(user, comment) {
  if (!user || !comment) return false;
  if (isAdminRole(user)) return true;
  const cid = Number(comment.user_id || 0);
  return cid > 0 && Number(user.id || 0) === cid;
}

/* ---------------------------------- 비밀번호·세션 ---------------------------------- */

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(String(password), salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateApiKey() {
  return `onjo_live_${crypto.randomBytes(24).toString('hex')}`;
}

export function generatePassword(length = 12) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const buf = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[buf[i] % alphabet.length];
  return out;
}

export function createSession(db, userId) {
  const token = randomToken(32);
  const now = nowIso();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, userId, now, addDaysIso(now, SESSION_DAYS));
  return token;
}

export function setSessionCookie(req, res, token) {
  const secure = isSecureRequest(req);
  res.setHeader('Set-Cookie', serializeCookie(SESSION_COOKIE, token, { maxAge: SESSION_DAYS * 86400, secure }));
}

export function clearSessionCookie(req, res) {
  // v14.34: 로그아웃 쿠키 완전 삭제 — Max-Age=0 + 만료일(1970)을 함께 내려 어떤 브라우저에서도 즉시 지워진다.
  const secure = isSecureRequest(req);
  res.setHeader('Set-Cookie', serializeCookie(SESSION_COOKIE, '', { maxAge: 0, expires: 'Thu, 01 Jan 1970 00:00:00 GMT', secure }));
}

export function getSessionUser(db, req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const row = db.prepare(`
    SELECT s.token, s.expires_at, u.id, u.username, u.display_name, u.role, u.permissions, u.email
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ?`).get(token);
  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: normalizeRole(row.role),
    rawRole: row.role,
    permissions: parsePermissions(row.permissions),
    email: row.email || '',
    token: row.token,
  };
}

export function destroySession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function checkCsrf(user, fields) {
  if (!user || !user.token) return false;
  const given = String((fields && fields._csrf) || '');
  const a = Buffer.from(given);
  const b = Buffer.from(user.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function checkApiKey(given, expected) {
  if (!given || !expected) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
