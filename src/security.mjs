// v15.14: 보안 패치 5종의 공용 도구 — 보안 응답 헤더 · 관리자 로그인 무차별 대입 잠금 · 공개 폼 레이트리밋.
//
//  ① 보안 응답 헤더 4종 + 최소 CSP
//     · Strict-Transport-Security: HTTPS(프록시 X-Forwarded-Proto: https 포함)일 때만
//     · X-Frame-Options: SAMEORIGIN · X-Content-Type-Options: nosniff
//     · Referrer-Policy: strict-origin-when-cross-origin
//     · Content-Security-Policy: frame-ancestors 'self'; object-src 'none'; base-uri 'self'
//       (인라인 스타일/스크립트·외부 유튜브 iframe·AdSense·media.onjo.kr 이미지를 막지 않는 최소 지시어만)
//  ② 관리자 로그인(/admin/login POST) 무차별 대입 잠금 — IP+계정 기준 5회 연속 실패 → 15분 잠금(429).
//  ③ 공개 /signup · /report 레이트리밋 — IP당 슬라이딩 윈도우(정상 사용자 영향 없게 넉넉히).
//  모두 프로세스 메모리(Map) 기준 — DB·기존 레코드 무변경. 재시작하면 초기화된다.

import { isSecureRequest } from './http.mjs';

/* ---------------------------------- ① 보안 응답 헤더 ---------------------------------- */

export const CSP_MINIMAL = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'";

/** 요청에 붙일 보안 헤더 객체. HTTPS(또는 TLS 종단 프록시)일 때만 HSTS 를 넣는다. */
export function securityHeaders(req) {
  const headers = {
    'X-Frame-Options': 'SAMEORIGIN',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': CSP_MINIMAL,
  };
  try {
    if (isSecureRequest(req)) headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  } catch { /* ignore */ }
  return headers;
}

/** 모든 응답(정적 파일·리다이렉트·오류 포함)에 보안 헤더를 미리 심는다. */
export function applySecurityHeaders(req, res) {
  if (!res || typeof res.setHeader !== 'function') return;
  try {
    if (res.headersSent) return;
    for (const [k, v] of Object.entries(securityHeaders(req))) res.setHeader(k, v);
  } catch { /* ignore */ }
}

/* ---------------------------------- ② 관리자 로그인 잠금 ---------------------------------- */

export const LOGIN_MAX_FAILS = 5;
export const LOGIN_LOCK_MS = 15 * 60_000;
export const LOGIN_FAIL_WINDOW_MS = 15 * 60_000;
export const LOGIN_LOCK_MESSAGE = '비밀번호를 5회 연속 잘못 입력하여 15분간 로그인이 잠깁니다. 잠시 후 다시 시도해 주세요.';

const loginFails = new Map(); // key -> { count, firstAt, lockedUntil }

export function loginLockKey(ip, username) {
  return `${String(ip || '').trim()}|${String(username || '').trim().toLowerCase()}`;
}

function pruneLoginFails(now) {
  if (loginFails.size < 2000) return;
  for (const [k, e] of loginFails) {
    const expiredLock = !e.lockedUntil || e.lockedUntil <= now;
    const stale = now - e.firstAt > LOGIN_FAIL_WINDOW_MS && expiredLock;
    if (stale) loginFails.delete(k);
  }
}

/** 현재 잠금 상태 — { locked, remaining, retryAfterSec }. */
export function loginLockStatus(ip, username, now = Date.now()) {
  pruneLoginFails(now);
  const key = loginLockKey(ip, username);
  const e = loginFails.get(key);
  if (!e) return { locked: false, remaining: LOGIN_MAX_FAILS, retryAfterSec: 0 };
  if (e.lockedUntil && e.lockedUntil > now) {
    return { locked: true, remaining: 0, retryAfterSec: Math.ceil((e.lockedUntil - now) / 1000) };
  }
  if (e.lockedUntil && e.lockedUntil <= now) {
    loginFails.delete(key);
    return { locked: false, remaining: LOGIN_MAX_FAILS, retryAfterSec: 0 };
  }
  if (now - e.firstAt > LOGIN_FAIL_WINDOW_MS) {
    loginFails.delete(key);
    return { locked: false, remaining: LOGIN_MAX_FAILS, retryAfterSec: 0 };
  }
  return { locked: false, remaining: Math.max(0, LOGIN_MAX_FAILS - e.count), retryAfterSec: 0 };
}

/** 실패 1회 기록 — 5회 연속이면 15분 잠금. 반환: { locked, remaining, retryAfterSec }. */
export function recordLoginFailure(ip, username, now = Date.now()) {
  pruneLoginFails(now);
  const key = loginLockKey(ip, username);
  let e = loginFails.get(key);
  if (!e || (!e.lockedUntil && now - e.firstAt > LOGIN_FAIL_WINDOW_MS)) {
    e = { count: 0, firstAt: now, lockedUntil: 0 };
  }
  e.count += 1;
  if (e.count >= LOGIN_MAX_FAILS) {
    e.lockedUntil = now + LOGIN_LOCK_MS;
    loginFails.set(key, e);
    return { locked: true, remaining: 0, retryAfterSec: Math.ceil(LOGIN_LOCK_MS / 1000) };
  }
  loginFails.set(key, e);
  return { locked: false, remaining: Math.max(0, LOGIN_MAX_FAILS - e.count), retryAfterSec: 0 };
}

/** 로그인 성공 — 그 IP+계정의 실패 횟수를 초기화한다. */
export function clearLoginFailures(ip, username) {
  loginFails.delete(loginLockKey(ip, username));
}

/** 테스트용 — 잠금 기록 전체 초기화. */
export function resetLoginGuard() {
  loginFails.clear();
}

/* ---------------------------------- ③ 공개 폼 레이트리밋 ---------------------------------- */

/**
 * IP 단위 슬라이딩 윈도우 레이트리밋을 만든다.
 *   · windowMs 안에 max 번까지 허용. 초과하면 { allowed:false, retryAfterSec }.
 *   · 정상 사용자는 영향이 없도록 넉넉하게(가입 5회/10분 · 제보 10회/10분).
 */
export function createRateLimiter({ name = 'limiter', max = 5, windowMs = 10 * 60_000 } = {}) {
  const hits = new Map(); // key -> number[] (요청 시각, 오래된 것 앞)
  let rejects = 0;
  function prune(now) {
    if (hits.size < 3000) return;
    for (const [k, arr] of hits) {
      if (!arr.length || now - arr[arr.length - 1] > windowMs) hits.delete(k);
    }
  }
  return {
    name,
    max,
    windowMs,
    /** 시도 1건 기록 + 허용 여부 판정. */
    take(key, now = Date.now()) {
      prune(now);
      const k = String(key || '');
      let arr = hits.get(k);
      if (!arr) { arr = []; hits.set(k, arr); }
      while (arr.length && now - arr[0] >= windowMs) arr.shift();
      if (arr.length >= max) {
        rejects += 1;
        const retryAfterSec = Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000));
        return { allowed: false, retryAfterSec, remaining: 0 };
      }
      arr.push(now);
      return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, max - arr.length) };
    },
    stats() { return { size: hits.size, rejects }; },
    reset() { hits.clear(); rejects = 0; },
  };
}

export const SIGNUP_RATE_LIMIT = { name: 'signup', max: 5, windowMs: 10 * 60_000 };
export const REPORT_RATE_LIMIT = { name: 'report', max: 10, windowMs: 10 * 60_000 };

export const signupLimiter = createRateLimiter(SIGNUP_RATE_LIMIT);
export const reportLimiter = createRateLimiter(REPORT_RATE_LIMIT);

export function resetRateLimiters() {
  signupLimiter.reset();
  reportLimiter.reset();
}
