// 스팸방지 그림 문자 캡차 — 숫자/영문 4자리 SVG 이미지 + HMAC 서명 토큰.
// 단일 프로세스 메모리에 10분간 보관(만료 자동 정리)하며, 서명 토큰으로 위조를 막는다.

import crypto from 'node:crypto';

const TTL_MS = 10 * 60 * 1000;
const MAX_TRIES = 6;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const pending = new Map();

function secretKey(secret) {
  return `${String(secret || 'onjo-captcha-default')}:captcha:v1`;
}

function sign(secret, payload) {
  return crypto.createHmac('sha256', secretKey(secret)).update(payload).digest('hex').slice(0, 32);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function prune(now) {
  for (const [id, v] of pending) if (v.exp <= now) pending.delete(id);
  if (pending.size > 5000) {
    for (const k of Array.from(pending.keys()).slice(0, 1000)) pending.delete(k);
  }
}

function hashCode(str) {
  return crypto.createHash('sha256').update(str).digest();
}

/** 그림 문자 SVG (120×44) — 외부 리소스 없이 글자·노이즈 선을 그린다. */
export function captchaSvg(code, id) {
  const h = hashCode(`${id}:${code}`);
  const rnd = (i) => h[((i % h.length) + h.length) % h.length] / 255;
  let glyphs = '';
  for (let i = 0; i < code.length; i++) {
    const x = 16 + i * 26 + Math.round(rnd(i * 3) * 6);
    const y = 30 + Math.round((rnd(i * 3 + 1) - 0.5) * 7);
    const rot = Math.round((rnd(i * 3 + 2) - 0.5) * 30);
    const hsl = 195 + Math.round(rnd(i * 5 + 4) * 70);
    glyphs += `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="'Courier New',Consolas,monospace" font-size="25" font-weight="700" fill="hsl(${hsl},58%,28%)">${code[i]}</text>`;
  }
  let lines = '';
  for (let k = 0; k < 4; k++) {
    const x1 = Math.round(rnd(20 + k * 4) * 16);
    const y1 = 4 + Math.round(rnd(21 + k * 4) * 36);
    const x2 = 104 + Math.round(rnd(22 + k * 4) * 16);
    const y2 = 4 + Math.round(rnd(23 + k * 4) * 36);
    const hsl = 190 + Math.round(rnd(30 + k) * 90);
    lines += `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="hsl(${hsl},50%,55%)" stroke-width="1.3" fill="none" opacity="0.55"/>`;
  }
  let dots = '';
  for (let k = 0; k < 10; k++) {
    const cx = Math.round(rnd(60 + k * 2) * 116) + 2;
    const cy = Math.round(rnd(61 + k * 2) * 40) + 2;
    dots += `<circle cx="${cx}" cy="${cy}" r="1.1" fill="hsl(${200 + Math.round(rnd(80 + k) * 80)},45%,50%)" opacity="0.5"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="44" viewBox="0 0 120 44" role="img" aria-label="스팸방지 그림 문자"><rect width="120" height="44" rx="8" fill="#f3f6fb"/>${lines}${dots}${glyphs}</svg>`;
}

/** 새 캡차 발급 → { id, token, svgUrl } */
export function issueCaptcha(secret) {
  const now = Date.now();
  prune(now);
  const id = crypto.randomBytes(9).toString('hex');
  const buf = crypto.randomBytes(4);
  let code = '';
  for (let i = 0; i < 4; i++) code += ALPHABET[buf[i] % ALPHABET.length];
  const exp = now + TTL_MS;
  pending.set(id, { code, exp, tries: 0 });
  const token = `${id}.${exp}.${sign(secret, `${id}.${exp}`)}`;
  return { id, token, svgUrl: `/captcha/${token}.svg` };
}

function tokenId(secret, token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [id, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!id || !Number.isFinite(exp) || exp <= Date.now()) return null;
  const expected = sign(secret, `${id}.${expStr}`);
  if (!safeEqual(sig, expected)) return null;
  const entry = pending.get(id);
  if (!entry || entry.exp <= Date.now()) return null;
  return id;
}

/** 토큰에 해당하는 그림 문자 SVG (이미지 태그용). 없으면 null. */
export function svgFromToken(secret, token) {
  const id = tokenId(secret, token);
  if (!id) return null;
  const entry = pending.get(id);
  return entry ? captchaSvg(entry.code, id) : null;
}

/** 입력한 문자 검증 — 성공 시 1회용으로 삭제, 오답 횟수가 많으면 폐기. */
export function verifyCaptcha(secret, token, answer) {
  const id = tokenId(secret, token);
  if (!id) return false;
  const entry = pending.get(id);
  if (!entry) return false;
  const given = String(answer || '').toUpperCase().replace(/\s+/g, '');
  if (!given) return false;
  if (safeEqual(given, entry.code)) {
    pending.delete(id);
    return true;
  }
  entry.tries += 1;
  if (entry.tries >= MAX_TRIES) pending.delete(id);
  return false;
}
