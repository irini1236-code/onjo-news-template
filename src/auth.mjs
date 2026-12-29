// Password hashing (scrypt), admin sessions, API key checks.

import crypto from 'node:crypto';
import { nowIso, addDaysIso } from './util.mjs';
import { parseCookies, serializeCookie, isSecureRequest } from './http.mjs';

export const SESSION_COOKIE = 'ns_sid';
const SESSION_DAYS = 7;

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
    SELECT s.token, s.expires_at, u.id, u.username, u.display_name, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ?`).get(token);
  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return { id: row.id, username: row.username, displayName: row.display_name, role: row.role, token: row.token };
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
