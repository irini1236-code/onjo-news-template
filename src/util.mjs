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

/** 2026-12-27 01:30 (KST) — 상단 ‘최종편집: YYYY-MM-DD HH:mm’ 표기용 */
export function fmtDateTimeDash(iso) {
  const t = msOf(iso);
  if (t == null) return '';
  const p = shifted(t);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}`;
}

/** 현재 KST 시각 2026-12-27 01:30 — 서버 첫 렌더값(app.js가 실시간으로 갱신) */
export function kstNowStamp(ms = Date.now()) {
  const p = shifted(ms);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}`;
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

/**
 * v14.67: 기사 작성·수정 화면 <input type="datetime-local"> 값(한국시간 YYYY-MM-DDTHH:mm[:ss]) → UTC ISO.
 *  Asia/Seoul(+09:00) 고정 오프셋으로 변환한다(서버 시간대 무관).
 *  빈 값·형식 오류·존재하지 않는 날짜(2/31·24:00 등)는 null.
 */
export function kstInputToIso(value) {
  const raw = String(value ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (!m) return null;
  const [, y, mo, d, h, mi, ss = '00'] = m;
  const t = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${ss}+09:00`);
  if (!Number.isFinite(t)) return null;
  // Date 가 2/31·24:00 같은 값을 다음 달·다음 날로 넘겨 버리므로 KST 로 되돌려 입력값과 같은지 확인한다.
  const back = shifted(t);
  if (back.y !== Number(y) || back.mo !== Number(mo) || back.d !== Number(d) || back.h !== Number(h) || back.mi !== Number(mi) || back.s !== Number(ss)) return null;
  return new Date(t).toISOString();
}

/** v14.67: DB UTC ISO → <input type="datetime-local"> 표시값(한국시간 YYYY-MM-DDTHH:mm · 초 이하 버림) */
export function isoToKstInput(iso) {
  const t = msOf(iso);
  if (t == null) return '';
  const p = shifted(t);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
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

/** v14.20: 한국어 조사 헬퍼 — 마지막 글자의 받침 유무로 ‘이/가’ ‘은/는’ ‘을/를’ 등을 고른다.
 *   한글: (코드-0xAC00)%28 !== 0 이면 받침 있음.
 *   숫자: 0·1·3·6·7·8(영/일/삼/육/칠/팔) 받침 있음 · 2·4·5·9(이/사/오/구) 받침 없음. (예: 굿뉴스365 → 5(오) → 받침 없음 → ‘가’)
 *   영문: L·M·N·R(엘·엠·엔·알)만 받침 있음. 그 밖의 글자·기호는 받침 없음으로 본다.
 *   사용: josa('굿뉴스365', '이/가') → '굿뉴스365가' */
export function josa(word, pair = '이/가') {
  const s = String(word ?? '').trim();
  const parts = String(pair || '이/가').split('/');
  const withB = parts[0] || '';
  const withoutB = parts[1] || '';
  if (!s) return s + withoutB;
  // 끝의 공백·닫는 따옴표/괄호 등을 건너뛰고 마지막 글자를 본다.
  let i = s.length - 1;
  while (i > 0 && /[\s)\]}>」』”"']/.test(s[i])) i -= 1;
  const ch = s[i];
  let hasBatchim = false;
  const code = ch.charCodeAt(0);
  if (code >= 0xAC00 && code <= 0xD7A3) {
    hasBatchim = (code - 0xAC00) % 28 !== 0;
  } else if (ch >= '0' && ch <= '9') {
    hasBatchim = '013678'.includes(ch);
  } else if (/[A-Za-z]/.test(ch)) {
    hasBatchim = 'lmnr'.includes(ch.toLowerCase());
  }
  return s + (hasBatchim ? withB : withoutB);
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
/**
 * v14.48: 기사 본문 공백 정리 —
 *  · 맨 앞 [제호] 말머리 뒤의 공백(스페이스·전각공백·\u00a0·탭)을 정확히 1칸(' ')으로 정규화한다.
 *  · 한 줄 안의 2칸 이상 연속 공백도 1칸으로 줄인다. (줄바꿈·문단 빈 줄은 그대로 유지)
 */
export function normalizeArticleBody(text) {
  let s = String(text ?? '').replace(/\r\n?/g, '\n');
  s = s.replace(/^([ \t\u00a0\u3000]*)(\[[^\]\r\n]{1,40}\])(?:[ \t\u00a0\u3000]+)?/, '$1$2 ');
  s = s.split('\n').map((line) => {
    if (!line.trim()) return '';
    return line.replace(/[\u00a0\u3000]/g, ' ').replace(/[ \t]{2,}/g, ' ');
  }).join('\n');
  return s;
}

/**
 * v14.74: 직선따옴표 공통 정규화 — 굽은따옴표(‘ ’ “ ”)를 연합뉴스 방식 직선따옴표(' ")로 통일한다.
 *  · ‘ · ’ → '      · “ · ” → "
 *  · HTML 태그(<img src="…">, <a href="…"> 등) 안쪽 속성·URL 은 건드리지 않고 태그 바깥 글자만 바꾼다.
 *  · 문자열이 아니면 그대로 돌려준다(호출부의 타입 검증 보호).
 *  예: normalizeQuotes('‘국감 우수의원’') → "'국감 우수의원'"
 *  예: normalizeQuotes('인용 “발언” <img src="/a.jpg" alt="‘사진’">') → '인용 "발언" <img src="/a.jpg" alt="‘사진’">'
 *  v14.78: HTML 태그 스캐너 — 속성값(따옴표 안)의 `>` 에서 태그를 끊지 않는다.
 *  예: normalizeQuotes('<img src="x" alt="A > “B”">본문 “인용”') → '<img src="x" alt="A > “B”">본문 "인용"'
 */
export function normalizeQuotes(str) {
  if (typeof str !== 'string' || !str) return str;
  if (!/[\u2018\u2019\u201C\u201D]/.test(str)) return str;
  const straight = (part) => part.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
  // v14.78: 태그 안쪽을 스캔할 때 따옴표(" · ') 안의 `>` 는 태그 끝으로 보지 않는다 —
  //   HTML 태그/속성은 한 덩이 그대로 보존하고, 태그 바깥 텍스트 노드만 직선따옴표로 바꾼다.
  const atTagStart = (s, i) => s[i] === '<' && (/[A-Za-z]/.test(s[i + 1] || '') || (s[i + 1] === '/' && /[A-Za-z]/.test(s[i + 2] || '')));
  let out = '';
  let last = 0;
  let i = 0;
  while (i < str.length) {
    if (!atTagStart(str, i)) { i++; continue; }
    let j = i + 1;
    let quote = '';
    while (j < str.length) {
      const c = str[j];
      if (quote) { if (c === quote) quote = ''; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j++;
    }
    if (j < str.length && str[j] === '>') {
      out += straight(str.slice(last, i)) + str.slice(i, j + 1);
      last = j + 1;
      i = j + 1;
    } else {
      i++; // 닫는 '>' 가 없는 '<' 는 태그가 아니라 일반 글자로 둔다
    }
  }
  return out + straight(str.slice(last));
}

// v14.74: 신년사·송년사·인사말 원문 보존 기사 판별 —
//   제목에 신년사·송년사·인사말이 있거나 본문 배치가 greeting_box(원문 인사말 상자)면 원문 보존 기사다.
//   원문 보존 기사의 본문은 "원문 그대로" 실어야 하므로 굽은따옴표를 직선으로 바꾸지 않는다(제목·부제·캡션/alt 는 직선 통일).
export function isGreetingPreservedArticle(title, bodyLayout = '') {
  if (String(bodyLayout || '').trim() === 'greeting_box') return true;
  return /신년사|송년사|인사말/.test(String(title || ''));
}

/**
 * v14.66: 타사 이관 부제 무손실 정규화 헬퍼 — 타사 홈페이지·CMS 에서 옮겨 온 부제를 '원 기사 그대로' 보존한다.
 *  원칙: "타사 이전은 그 회사 것 그대로 옮겨줘야 해. 현재 온조 기준에 맞춰서 옮기면 안돼."
 *  · 줄바꿈: \r\n · \r → \n
 *  · <br> · <br/> · <br /> (속성 포함) · </p><p> 문단 경계 → \n  (개행은 절대 평탄화하지 않는다)
 *  · 허용된 HTML 서식 태그(p·span·strong·b·em·i·u·font·a 등)만 제거 —
 *    <스무살 입사했습니다> · <고마> · <국가정보자원관리원 본원> 같은 일반 텍스트 꺾쇠(<>)는 100% 보존
 *  · &nbsp; · &lt; · &gt; · &quot; · &#39; · &amp; 같은 HTML 엔티티만 글자로 복원
 *  · 줄 안의 연속 공백([ \t\u00a0]+)만 ' ' 한 칸으로 줄이고 각 줄 앞뒤만 trim — 줄바꿈(\n)은 그대로 유지
 *  사용: 향후 타사 이관 스크립트가 부제를 DB 에 넣기 직전에 적용한다.
 *  (온조 API 의 onjoSubtitleValid 와 별개 — 이관 데이터를 강제로 변형·차단하지 않는다)
 *  예: normalizeMigratedSubtitle('<p>첫 줄<br/>둘째 줄 &lt;고마&gt;</p>') → '첫 줄\n둘째 줄 <고마>'
 */
const MIGRATED_SUBTITLE_TAGS = 'p|div|span|strong|b|em|i|u|s|font|a|small|big|sup|sub|h[1-6]|blockquote|ul|ol|li|section|article|header|footer|center|mark';
export function normalizeMigratedSubtitle(input) {
  let s = String(input ?? '').replace(/\r\n?/g, '\n');
  s = s.replace(/<br\b[^<>]*\/?>/gi, '\n');
  s = s.replace(/<\/p\s*>\s*<p(?:\s[^<>]*)?\s*>/gi, '\n');
  s = s.replace(new RegExp(`<\\/?(?:${MIGRATED_SUBTITLE_TAGS})(?:\\s[^<>]*)?\\s*\\/?>`, 'gi'), '');
  s = s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
  return s.split('\n').map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim()).join('\n');
}

/**
 * v14.66: 기사 공유용 og:title — 부제가 아무리 길어도 og:title 만 '제목 - 부제 첫 줄(최대 40자)' · 전체 최대 110자로 자른다.
 *  상세 화면의 부제 원문(<p class="art-sub">)은 절대 자르지 않는다.
 */
export function articleOgTitle(title, subtitle = '', { max = 110, subMax = 40 } = {}) {
  const t = String(title ?? '').replace(/\s+/g, ' ').trim();
  const firstLine = String(subtitle ?? '').split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).find(Boolean) || '';
  if (!firstLine) return truncate(t, max);
  const sub = truncate(firstLine, subMax);
  return truncate(`${t} - ${sub}`, max);
}

/**
 * v14.98: 본문 HTML(인라인 사진 figure·img 포함)에서 화면에 보이는 글자만 뽑는다 —
 *  meta description · RSS · 홈 요약에 <figure class="art-inline-photo"> 같은 태그 조각이 새지 않게.
 *  · script·style·iframe 내용은 버린다 · figure 는 figcaption 글자만 남긴다 · 나머지 태그는 벗긴다.
 */
export function bodyPlainText(text) {
  let s = String(text ?? '');
  if (!s) return '';
  if (/<[a-z!/]/i.test(s)) {
    s = s.replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
    s = s.replace(/<figure\b[^>]*>([\s\S]*?)<\/figure>/gi, (m, inner) => {
      const cap = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(inner);
      return cap ? ` ${cap[1].replace(/<[^>]*>/g, ' ')} ` : ' ';
    });
    s = s.replace(/<[^>]*>/g, ' ');
  }
  s = s
    .replace(/&nbsp;/gi, ' ').replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
  // v15.07: '※ 사진 더보기: https://media.onjo.kr/…webp' 생 URL·옛 괄호 파일명 잔여물이 발췌·meta·RSS 에 새지 않게.
  return stripPhotoMorePlainText(s);
}

/* ==========================================================================
 * v15.07: 본문 끝 '※ 사진 더보기: https://media.onjo.kr/…webp …' 생 URL 자동 사진 복원
 *  · DB 원문은 절대 수정하지 않는다 — 렌더 사본(rawBody)과 평문 발췌에서만 변환한다.
 *  · '※ 사진 더보기:' 로 시작하는 줄 안의 media.onjo.kr 이미지 URL 만
 *    <figure class="art-inline-photo"><img src alt loading="lazy"></figure> (캡션 없음 = 회색 칸 0) 로 바꾼다.
 *  · 기존 <img src>·<figure> 는 건드리지 않으며, 대표 사진·이미 나온 URL 은 중복 노출하지 않는다.
 *  · http(s) · media.onjo.kr · 이미지 확장자(.webp/.jpg/.jpeg/.png/.gif)만 허용 — javascript:/data:/외부 호스트 거부.
 * ========================================================================== */
const PHOTO_MORE_LINE_RE = /^[ \t\u00a0\u3000]*※\s*사\s*진\s*더\s*보\s*기\s*:/;
const LEGACY_ATTACH_MARK_RE = /\[\d{1,5}-\d{12,18}\.(?:jpe?g|png|gif|webp)\]/gi;
const PHOTO_MORE_HOSTS = ['media.onjo.kr'];

function photoUrlKey(u) {
  const s = String(u ?? '').trim().replace(/&amp;/g, '&');
  if (!s) return '';
  const abs = s.startsWith('//') ? `https:${s}` : s;
  try {
    const x = new URL(abs, 'https://relative.invalid');
    const host = x.hostname.toLowerCase();
    const proto = PHOTO_MORE_HOSTS.includes(host) ? 'https:' : x.protocol;
    return `${proto}//${host}${x.pathname}${x.search}`;
  } catch { return abs; }
}

/** '※ 사진 더보기:' 줄의 토큰 하나 → 허용된 이미지 URL(없으면 ''). */
export function photoMoreImageUrl(token) {
  let t = String(token ?? '').trim();
  t = t.replace(/^[("'<\[\{]+/, '').replace(/[)"'\]\}>.,;:!?]+$/, '');
  if (!t || t.length > 600) return '';
  if (/[\s<>"'`\\\u0000-\u001f\u007f]/.test(t)) return '';
  if (/^(?:javascript|vbscript|data|file|blob):/i.test(t)) return '';
  if (t.includes('..') || /%2e%2e/i.test(t)) return '';
  let u;
  try { u = new URL(t); } catch { return ''; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  if (u.username || u.password || u.port) return '';
  const host = u.hostname.toLowerCase();
  if (!PHOTO_MORE_HOSTS.includes(host)) return '';
  if (u.pathname.includes('..') || /%2e%2e/i.test(u.pathname)) return '';
  if (!/\.(?:webp|jpe?g|png|gif)$/i.test(u.pathname)) return '';
  return `https://${host}${u.pathname}${u.search}`;
}

/** 옛 첨부 괄호 파일명 잔여물([80-20230420092804.jpg]) 제거 — 렌더·발췌 전용. */
export function stripLegacyAttachmentMarks(text) {
  const s = String(text ?? '');
  if (!/\[\d{1,5}-\d{12,18}\.(?:jpe?g|png|gif|webp)\]/i.test(s)) return s;
  const out = [];
  for (const line of s.split('\n')) {
    if (!/\[\d{1,5}-\d{12,18}\.(?:jpe?g|png|gif|webp)\]/i.test(line)) { out.push(line); continue; }
    const cleaned = line.replace(LEGACY_ATTACH_MARK_RE, '').replace(/[ \t\u00a0\u3000]{2,}/g, ' ').trim();
    if (cleaned) out.push(cleaned);
    else if (!line.trim()) out.push('');
  }
  return out.join('\n');
}

/** '※ 사진 더보기: …' 줄(사진 URL 목록 전용)을 줄 단위로 통째로 지운다 — 평문 발췌·meta·RSS 용. */
export function stripPhotoMoreLines(text) {
  return String(text ?? '').replace(/^[ \t\u00a0\u3000]*※\s*사\s*진\s*더\s*보\s*기\s*:[^\n]*$/gm, ' ');
}

/** 평문(태그 제거·엔티티 복원 뒤)에서 '※ 사진 더보기: URL…' 과 괄호 파일명 잔여물을 지운다. */
export function stripPhotoMorePlainText(text) {
  let s = String(text ?? '');
  if (!s) return '';
  s = stripPhotoMoreLines(s);
  s = s.replace(/※\s*사\s*진\s*더\s*보\s*기\s*:(?:\s*(?:https?:\/\/|\/\/|[a-z][a-z0-9+.-]*:)\S*)+/gi, ' ');
  s = s.replace(LEGACY_ATTACH_MARK_RE, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * v15.07: 본문 렌더 사본에서 '※ 사진 더보기:' 줄의 생 이미지 URL 을 안전한 <figure> 사진으로 복원한다.
 *  · 대표 사진(representativeImage)·본문의 기존 <img src>·앞서 복원한 URL 과 겹치면 건너뛴다.
 *  · 기존 <figure> 블록은 마스킹해 절대 건드리지 않는다(v14.98 인라인 사진 무손상).
 */
export function expandPhotoMoreLinks(body, { alt = '', representativeImage = '' } = {}) {
  let s = String(body ?? '');
  if (!s || !/※\s*사\s*진\s*더\s*보\s*기\s*:/.test(s)) return s;
  const seen = new Set();
  const addSeen = (u) => { const k = photoUrlKey(u); if (k) seen.add(k); };
  addSeen(representativeImage);
  const imgRe = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi;
  let im;
  while ((im = imgRe.exec(s))) addSeen((im[1] || im[2] || im[3] || '').trim());
  // 기존 <figure> 는 통째로 보호(마스킹) — 안쪽 글자는 절대 바꾸지 않는다.
  const figs = [];
  s = s.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi, (m) => { figs.push(m); return `\u0001ONJOFIG${figs.length - 1}\u0001`; });
  const altAttr = esc(String(alt ?? '').replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim());
  const out = [];
  for (const line of s.split('\n')) {
    if (!PHOTO_MORE_LINE_RE.test(line)) { out.push(line); continue; }
    const tokens = line.replace(PHOTO_MORE_LINE_RE, '').split(/\s+/).filter(Boolean);
    const looksLikeUrl = tokens.some((t) => /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(t.replace(/^[("'<\[\{]+/, '')) || /^(?:javascript|vbscript|data):/i.test(t));
    if (!looksLikeUrl) { out.push(line); continue; }
    const figsHtml = [];
    for (const t of tokens) {
      const u = photoMoreImageUrl(t);
      if (!u) continue;
      const k = photoUrlKey(u);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      figsHtml.push(`<figure class="art-inline-photo"><img src="${esc(u)}" alt="${altAttr}" loading="lazy"></figure>`);
    }
    if (figsHtml.length) out.push('', figsHtml.join('\n\n'), '');
  }
  let result = out.join('\n');
  if (figs.length) result = result.replace(/\u0001ONJOFIG(\d+)\u0001/g, (m, i) => figs[Number(i)] ?? '');
  return result;
}

// v14.98: 본문 인라인 사진 figure 하나를 안전하게 다시 그린다 —
//  태그는 고정 형식(<figure class="art-inline-photo"><img src alt> + 선택 figcaption)으로만 출력한다.
//  주소는 http(s) · 사이트 내부 이미지 경로만 · 캡션이 비면 <figcaption> 자체를 만들지 않는다(빈 회색 칸도 없음).
function inlinePhotoFigureHtml(rawHtml) {
  const html = String(rawHtml || '');
  const img = /<img\b[^>]*>/i.exec(html);
  const inner = img ? img[0].replace(/^<img\b/i, '').replace(/>$/, '') : '';
  const attr = (name) => {
    const re = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))', 'i');
    const m = re.exec(inner);
    return m ? (m[1] != null ? m[1] : (m[2] != null ? m[2] : (m[3] || ''))) : '';
  };
  const decode = (v) => String(v).replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/gi, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const capM = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(html);
  const caption = capM ? decode(capM[1].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim() : '';
  let src = decode(attr('src')).trim();
  if (src.startsWith('//')) src = `https:${src}`;
  const okSrc = /^https?:\/\/[^\s<>"']+$/i.test(src) || /^\/(?!\/)[A-Za-z0-9_\-./%]+\.(?:jpe?g|png|gif|webp|avif)(?:\?[^\s<>"']*)?$/i.test(src);
  if (!okSrc || /^(?:javascript|vbscript|data):/i.test(src) || src.includes('..')) {
    return caption ? `<p>${esc(caption)}</p>` : '';
  }
  const alt = decode(attr('alt')).replace(/\s+/g, ' ').trim();
  return `<figure class="art-inline-photo"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy">${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>`;
}

export function bodyToHtml(text, prefixHtml = '') {
  const raw = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!raw) return '';
  // v14.98: 본문 커서 위치에 넣은 인라인 사진 <figure class="art-inline-photo">…</figure> 는
  //   문단(<p>) 밖의 블록으로 떼어 안전하게 렌더한다(태그 재구성 · 주소·캡션 이스케이프 · 캡션 없으면 figcaption 없음).
  const figures = [];
  const masked = raw.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi, (m) => {
    figures.push(m);
    return `\n\n\u0001FIG${figures.length - 1}\u0001\n\n`;
  });
  const paras = masked.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  let pendingPrefix = prefixHtml;
  const out = [];
  for (const p of paras) {
    const parts = p.split(/(\u0001FIG\d+\u0001)/g).map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const fm = /^\u0001FIG(\d+)\u0001$/.exec(part);
      if (fm) {
        const fig = inlinePhotoFigureHtml(figures[Number(fm[1])] || '');
        if (fig) out.push(fig);
        continue;
      }
      const tokens = part.split(/(<img\b[^>]*>)/gi);
      // Keep explicit line/paragraph structure but place the lead inside the first real text line.
      const inner = tokens.map((x) => {
        if (/^<img\b/i.test(x)) {
          const src = firstBodyImage(x);
          return src ? '<img src="' + esc(src) + '" alt="기사 사진" loading="lazy">' : esc(x);
        }
        return esc(x).split('\n').map((line) => {
          if (!line) return '';
          const lead = pendingPrefix && line.trim() ? `<span class="lead-prefix">${pendingPrefix}</span> ` : '';
          if (lead) pendingPrefix = '';
          return `<span class="bl">${lead}${line}</span>`;
        }).join('');
      }).join('');
      out.push(`<p>${inner}</p>`);
    }
  }
  return out.join('\n');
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
  const id = youtubeIdFrom(url);
  return id ? `https://www.youtube.com/embed/${id}` : '';
}

/**
 * 유튜브 영상 ID 추출 — youtube.com/watch?v= · youtu.be/ · /embed/ · /shorts/ · /live/ · youtube-nocookie.com · ID 단독.
 */
function parseYoutubeUrl(value,{legacy=false}={}) {
  const raw=String(value??'').trim().replace(/&amp;/g,'&');
  if (!raw || /[\s<>"'\\]/.test(raw)) return null;
  let u; try {u=new URL(raw);} catch {return null;}
  if ((u.protocol!=='https:'&&!(legacy&&u.protocol==='http:'))||u.username||u.password||u.port) return null;
  const host=u.hostname.toLowerCase();
  const idRe=/^[A-Za-z0-9_-]{11}$/;
  let id='',shorts=false;
  if (host==='youtu.be'||host==='www.youtu.be') id=u.pathname.slice(1).replace(/\/$/,'');
  else if (['youtube.com','www.youtube.com','m.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com'].includes(host)) {
    if (u.pathname==='/watch') id=u.searchParams.get('v')||'';
    else {const m=/^\/(embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/.exec(u.pathname);if(m){id=m[2];shorts=m[1]==='shorts';}}
  }
  return idRe.test(id)?{id,shorts}:null;
}
export function youtubeIdFrom(value) {
  const raw=String(value??'').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  return parseYoutubeUrl(raw,{legacy:true})?.id||'';
}
/** Stored URL first; legacy body embeds/explicit URLs only; no spoofed host. */
export function articleYoutubeId(article) {
  if (!article) return '';
  const direct=youtubeIdFrom(article.video_url);
  if (direct) return direct;
  if (String(article.video_url||'').trim()) return ''; // an explicit local/legacy video must win over a body link
  const body=String(article.body||'');
  const iframe=/<iframe\b[^>]*\s+src\s*=\s*["']([^"']+)["']/gi;
  let m;
  while((m=iframe.exec(body))){const id=youtubeIdFrom(m[1]);if(id)return id;}
  for(const u of body.match(/https?:\/\/[^\s<>"']+/gi)||[]){const id=youtubeIdFrom(u.replace(/[.,;!?)]$/,''));if(id)return id;}
  return '';
}

/** 유튜브 영상 썸네일 URL — hqdefault(480×360).
 *  v14.28: maxresdefault는 HD 영상에만 있고 없는 영상은 404와 함께 120×90 회색 '사용 불가' 그림을 돌려줘 img onerror가 안 뜨고 빈 회색 칸으로 보였다 → 어느 공개 영상에나 있는 hqdefault를 기본 썸네일로 쓴다. */
export function youtubeThumbUrl(id) {
  return id ? `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg` : '';
}

/**
 * v14.14: 동영상 입력값 정리 — 유튜브·쇼츠 URL, 유튜브 ID, /uploads/ mp4, 또는
 * `<iframe … src="…">` HTML 전체를 받아 저장용 video_url 하나로 줄인다(HTML 자체는 저장·출력하지 않는다 → XSS 없음).
 */
export function normalizeVideoInput(value) {
  const raw=String(value??'').trim();
  if (!raw) return '';
  let input=raw;
  if (/^<iframe\b/i.test(raw)) {
    const tag=/^<iframe\b([^>]*)>\s*<\/iframe\s*>\s*$/i.exec(raw);
    if(!tag)return '';
    const attrs=[...tag[1].matchAll(/([^\s=<>/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g)];
    const src=attrs.filter(a=>a[1].toLowerCase()==='src');
    if(src.length!==1)return '';
    input=String(src[0][2]??src[0][3]??src[0][4]??'').trim();
    const yt=parseYoutubeUrl(input);if(!yt)return '';
    return 'https://www.youtube.com/'+(yt.shorts?'shorts/'+yt.id:'watch?v='+yt.id);
  }
  const yt=parseYoutubeUrl(input);
  if(yt)return 'https://www.youtube.com/'+(yt.shorts?'shorts/'+yt.id:'watch?v='+yt.id);
  if(/^\/uploads\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:mp4|webm)$/i.test(input))return input;
  return '';
}

/** 동영상 입력값(iframe width/height · shorts 주소)으로 세로 쇼츠(9:16) 여부를 감지한다. */
export function videoInputOrientation(raw, url = '') {
  const v = String(raw || '');
  const dims = /<iframe[^>]*\bwidth\s*=\s*["']?(\d+)[^>]*\bheight\s*=\s*["']?(\d+)/i.exec(v);
  if (dims && Number(dims[2]) > Number(dims[1])) return 'shorts';
  if (/shorts/i.test(v) || /\/shorts\//i.test(String(url || ''))) return 'shorts';
  return '';
}

/**
 * v14.19: 본문 HTML 안의 첫 번째 유효한 이미지 주소 — 대표 사진(image)이 비어 있을 때 썸네일·OG 이미지로 쓴다.
 *  · `<img src="…">` (작은따옴표·대문자 태그·속성 순서 무관) 중 http(s) 또는 /uploads/·/assets/ 같은 사이트 내부 경로만.
 *  · data: URI(인라인 base64)·빈 값·1×1 추적 픽셀(alt/width 로 알 수 없으면 그냥 첫 주소)은 건너뛴다.
 */
export function firstBodyImage(body) {
  const html = String(body || '');
  if (!html || !/<img/i.test(html)) return '';
  const re = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>"']+))/gi;
  let m;
  while ((m = re.exec(html))) {
    let src = String(m[1] || m[2] || m[3] || '').trim().replace(/&amp;/g, '&');
    if (!src || /^data:/i.test(src)) continue;
    if (src.startsWith('//')) src = `https:${src}`;
    if (/^https?:\/\/[^\s<>"']+$/i.test(src) || /^\/[A-Za-z0-9_\-./%]+\.(?:jpe?g|png|gif|webp|avif)(?:\?[^\s]*)?$/i.test(src)) return src.slice(0, 600);
  }
  return '';
}

/** v14.19: 대표 사진이 비어 있으면 본문 첫 이미지로 채운 기사 사본(원본 객체 불변) — 저장 시 image 자동 지정에도 쓴다. */
export function imageOrBodyFirst(article) {
  if (!article || String(article.image || '').trim()) return article || null;
  const fallback = firstBodyImage(article.body);
  return fallback ? { ...article, image: fallback } : article;
}


// v14.33: 기자 표시 이름 — 앞쪽 '/'(슬래시)·기호를 떼고 뒤에 '기자'를 자동으로 붙인다(공통 헬퍼).
//   이미 '기자'로 끝나거나(객원기자·시민기자 포함) 편집국·취재팀·특별취재팀·기자단 같은 부서/팀명은 그대로 둔다.
const REPORTER_TEAM_ENDINGS = [
  '기자', '기자단', '취재기자단', '편집국', '취재팀', '특별취재팀', '보도국', '보도팀', '편집팀', '편집부',
  '사회부', '정치부', '경제부', '문화부', '사진부', '영상팀', '뉴스룸', '논설위원', '편집위원', '앵커',
  '객원기자', '명예기자', '시민기자', '통신원', '특파원', '홍보팀', '홍보실', '공보관', '대변인', '취재단',
];
export function cleanReporterName(raw) {
  return String(raw ?? '').replace(/^[\s\/／|｜·•]+/, '').replace(/\s+/g, ' ').trim();
}
// v14.94: 기자명 공통 통일 헬퍼 formatReporterName — 기사 관리 목록·대시보드 최근 기사·독자 기사(상세/목록/SEO)
//   · 저장(관리자/온조 API) · 회원(기자) 관리까지 모두 이 함수 하나로 기자명을 맞춘다.
//   · 빈 값 → 빈 값 그대로 · 이미 직함/부서로 끝나면(기자·특파원·논설위원·칼럼니스트·편집국·편집장·대표·발행인·
//     취재팀·뉴스팀·팀장·부장·국장 등) 중복 부착 금지(그대로) · 이름만 있으면 'OOO 기자'.
//   · DB의 기존 기사(28만 건)는 덮어쓰지 않는다 — 보이는 곳과 새로 저장되는 값만 통일한다.
const REPORTER_TITLE_ENDINGS = [
  ...REPORTER_TEAM_ENDINGS, '칼럼니스트', '객원기자', '논설위원', '데스크', '본부', '부장', '국장', '실장', '팀장', '팀', '부', '실', '국',
  '편집장', '편집인', '대표', '대표이사', '발행인', '사장', '부사장', '본부장', '차장', '주필', '고문', '필진', '기고자', '논객', '위원',
];
export function formatReporterName(raw) {
  const name = cleanReporterName(raw);
  if (!name) return '';
  if (REPORTER_TITLE_ENDINGS.some((e) => name === e || name.endsWith(e))) return name;
  return `${name} 기자`;
}
// v14.33 독자 화면 기자 표시 이름 · v14.69 저장 정규화 — 둘 다 formatReporterName 으로 통일(v14.94)
export function reporterLabel(raw) {
  return formatReporterName(raw);
}
export function normalizeReporterName(raw) {
  return formatReporterName(raw);
}

// v14.44: 수동 AdSense 배너의 노출 기기(pc/mobile) 판별 — 휴대폰 UA만 모바일로 본다(태블릿·PC는 PC).
//   Android 태블릿 UA에는 보통 'Mobile'이 없어 PC로 분류된다.
export function isMobileUa(ua) {
  const s = String(ua || '');
  if (/iPad|Tablet/i.test(s)) return false;
  return /iPhone|iPod|Windows Phone|IEMobile|Opera Mini|Android.*Mobile|Mobile.*Android|BlackBerry|webOS/i.test(s);
}
