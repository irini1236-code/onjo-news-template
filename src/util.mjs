// Shared helpers: HTML escaping, Korean time formatting, color palette, slugs.

export const KST_OFFSET_MS = 9 * 3600 * 1000;
const DAY_NAMES = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export function truncate(value, max = 80, suffix = '…') {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return text.slice(0, Math.max(1, max - suffix.length)) + suffix;
}

export function nowIso() {
  return new Date().toISOString();
}

export function addDaysIso(iso, days) {
  const t = Date.parse(iso);
  return new Date((Number.isFinite(t) ? t : Date.now()) + days * 86400000).toISOString();
}

function shifted(ms) {
  const d = new Date(ms + KST_OFFSET_MS);
  return {
    y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(),
    h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), dow: d.getUTCDay(),
  };
}

const pad = (n) => String(n).padStart(2, '0');

function msOf(iso) {
  if (iso == null || iso === '') return null;
  const t = typeof iso === 'number' ? iso : Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/** 2026.12.27 01:30 */
export function fmtDateTime(iso) {
  const t = msOf(iso);
  if (t == null) return '';
  const p = shifted(t);
  return `${p.y}.${pad(p.mo)}.${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}`;
}

/** 2026.12.27 */
export function fmtDate(iso) {
  const t = msOf(iso);
  if (t == null) return '';
  const p = shifted(t);
  return `${p.y}.${pad(p.mo)}.${pad(p.d)}`;
}

/** 12.27 01:30 */
export function fmtShort(iso) {
  const t = msOf(iso);
  if (t == null) return '';
  const p = shifted(t);
  return `${pad(p.mo)}.${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}`;
}

/** 01:30 */
export function fmtTime(iso) {
  const t = msOf(iso);
  if (t == null) return '';
  const p = shifted(t);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

/** 2026년 12월 27일 일요일 */
export function fmtLongDate(ms = Date.now()) {
  const p = shifted(ms);
  return `${p.y}년 ${p.mo}월 ${p.d}일 ${DAY_NAMES[p.dow]}`;
}

/** 2026년 12월 27일 (일) */
export function fmtDateWithDay(ms = Date.now()) {
  const p = shifted(ms);
  return `${p.y}년 ${p.mo}월 ${p.d}일 (${DAY_NAMES[p.dow][0]})`;
}

/** RFC 822 date for RSS */
export function fmtRfc822(iso) {
  const t = msOf(iso);
  if (t == null) return '';
  const p = shifted(t);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[p.dow]}, ${pad(p.d)} ${months[p.mo - 1]} ${p.y} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)} +0900`;
}

/** ISO -> value for <input type="datetime-local"> in KST */
export function toKstInput(iso) {
  const t = msOf(iso);
  if (t == null) return '';
  const p = shifted(t);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}

/**
 * Parse KST form/API datetime into ISO-8601 UTC string.
 * Accepts "YYYY-MM-DDTHH:mm", "YYYY-MM-DD HH:mm[:ss]", "YYYY-MM-DD",
 * ISO strings with Z/offset, or epoch millis. Returns null when invalid/empty.
 */
export function parseKstInput(value) {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T00:00:00+09:00`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  let m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (m) {
    const ss = m[6] || '00';
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${ss}+09:00`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const t = Date.parse(raw);
  if (Number.isFinite(t)) return new Date(t).toISOString();
  return null;
}

export function relativeTime(iso, nowMs = Date.now()) {
  const t = msOf(iso);
  if (t == null) return '';
  const diff = Math.max(0, nowMs - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return '방금 전';
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}일 전`;
  return fmtShort(iso);
}

export function slugify(text) {
  return String(text ?? '').trim().toLowerCase()
    .replace(/['"]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function normalizeHex(input, fallback = null) {
  if (input == null) return fallback;
  let s = String(input).trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(s)) s = s.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return fallback;
  return `#${s.toUpperCase()}`;
}

function hexToRgb(hex) {
  const h = normalizeHex(hex, '#1E3A8A').slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHex(r, g, b) {
  const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

/** Mix hex a toward hex b by weight w (0..1). */
export function mixHex(a, b, w) {
  const A = hexToRgb(a); const B = hexToRgb(b);
  return rgbToHex(A[0] + (B[0] - A[0]) * w, A[1] + (B[1] - A[1]) * w, A[2] + (B[2] - A[2]) * w);
}

/** Derive a full palette from one brand color. */
export function palette(brandInput) {
  const brand = normalizeHex(brandInput, '#1E3A8A');
  const [r, g, b] = hexToRgb(brand);
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return {
    brand,
    dark: mixHex(brand, '#000000', 0.16),
    deep: mixHex(brand, '#000000', 0.48),
    night: mixHex(brand, '#050914', 0.78),
    tint: mixHex(brand, '#FFFFFF', 0.93),
    soft: mixHex(brand, '#FFFFFF', 0.85),
    mid: mixHex(brand, '#FFFFFF', 0.55),
    onBrand: lum > 0.62 ? '#111111' : '#FFFFFF',
    accent: mixHex(brand, '#FF6B00', 0.35),
  };
}

export function formatBytes(n) {
  const num = Number(n) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 ** 2) return `${(num / 1024).toFixed(1)} KB`;
  if (num < 1024 ** 3) return `${(num / 1024 ** 2).toFixed(1)} MB`;
  return `${(num / 1024 ** 3).toFixed(2)} GB`;
}

export function parseBool(v, fallback = false) {
  if (v == null || v === '') return fallback;
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (['1', 'true', 'on', 'yes', 'y'].includes(s)) return true;
  if (['0', 'false', 'off', 'no', 'n'].includes(s)) return false;
  return fallback;
}

/** Render plain-text body as paragraphs (blank line separates paragraphs; single newlines become <br>). */
export function bodyToHtml(text, prefixHtml = '') {
  const raw = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!raw) return '';
  const paras = raw.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return paras.map((p, i) => {
    const inner = esc(p).replace(/\n/g, '<br>');
    const lead = i === 0 && prefixHtml ? `<strong class="lead-prefix">${prefixHtml}</strong> ` : '';
    return `<p>${lead}${inner}</p>`;
  }).join('\n');
}

/** Compose "설명 / 사진=기관명" caption text. */
export function composeCaption(caption, credit) {
  const c = String(caption ?? '').trim();
  const s = String(credit ?? '').trim();
  if (c && s) return `${c} / 사진=${s}`;
  if (c) return c;
  if (s) return `사진=${s}`;
  return '';
}

/** Split a combined caption ("설명 / 사진=기관명") into {caption, credit}. */
export function splitCaption(combined) {
  const raw = String(combined ?? '').trim();
  if (!raw) return { caption: '', credit: '' };
  const m = /^(.*?)\s*\/\s*사진\s*=\s*(.+)$/.exec(raw);
  if (m) return { caption: m[1].trim(), credit: m[2].trim() };
  const m2 = /^사진\s*=\s*(.+)$/.exec(raw);
  if (m2) return { caption: '', credit: m2[1].trim() };
  return { caption: raw, credit: '' };
}

/** Parse an AI 3-line summary: JSON array / {lines:[…]} / newline-separated lines (bullets stripped) → string array. */
export function parseAiSummary(raw, limit = 3) {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  let arr = null;
  if (/^[\[{]/.test(s)) {
    try {
      const j = JSON.parse(s);
      if (Array.isArray(j)) arr = j;
      else if (j && Array.isArray(j.lines)) arr = j.lines;
      else if (j && Array.isArray(j.summary)) arr = j.summary;
      else if (j && Array.isArray(j.bullets)) arr = j.bullets;
    } catch { /* not JSON → fall back to line split */ }
  }
  if (!arr) arr = s.split(/\r?\n/);
  const lines = arr
    .map((x) => String(x ?? '').replace(/^\s*(?:[-•·*●▪▶>]+|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  return limit > 0 ? lines.slice(0, limit) : lines;
}

/** Normalize stored AI summary: arrays / JSON arrays become newline-separated bullet lines. */
export function normalizeAiSummary(raw, max = 1000) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const lines = parseAiSummary(s, 0);
  return (lines.length ? lines.join('\n') : s).slice(0, max);
}

export function youtubeEmbed(url) {
  const raw = String(url ?? '').trim();
  if (!raw) return '';
  const m = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/.exec(raw);
  if (m) return `https://www.youtube.com/embed/${m[1]}`;
  return '';
}
