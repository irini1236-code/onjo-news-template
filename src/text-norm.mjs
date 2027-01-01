// v14.93: 기사 본문·제목·부제·캡션 자동 정제 —
//   한글(HWP)·워드(Word) 복붙 HTML 서식 태그·속성, 주석, 오피스 네임스페이스(o:p·w:*·m:*),
//   AI·마크다운 흔적(**굵게** · ## 제목 · --- 구분선), 제로폭 문자, NBSP, 굽은따옴표를
//   온조 표준(평문 본문 + <img> · 유튜브 <iframe>)으로 비파괴 정리한다.
//
//   · sanitizeArticleBody(html)          — 본문(HTML 조각 포함) 정제
//   · sanitizePlainText(text)            — 제목·부제·사진 캡션·대체문구·AI 요약 평문 정제
//   · sanitizePlainFields(obj)           — 요청 폼/JSON 객체의 평문 필드 일괄 정제(제자리 수정)
//
//   지키는 것: 본문 이미지 <img src alt> · 안전한 <a href> · <figure>/<figcaption> ·
//              <p>/<br> · <table>/<tr>/<td>/<th> · 유튜브 <iframe> 과 HTML 속성 따옴표.
//   버리는 것: font · span · o:* · w:* · m:* · meta · link · style · script · 주석 ·
//              style/class/face/size/color/bgcolor/lang/dir/data-hwp*/data-mso*/data-ke* 등 모든 속성.
import { normalizeQuotes } from './util.mjs';

const ZERO_WIDTH_RE = /[\u200B\u200C\u200D\u2060\uFEFF]/g;

// 내용째 버리는 블록(스타일·스크립트·XML·머리말 등)
const BLOCK_DROP_RE = /<(style|script|xml|head|title|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const OFFICE_NS = '(?:o|w|m|v|st1|x)';
const OFFICE_SELF_RE = new RegExp(`<${OFFICE_NS}:[A-Za-z0-9_-]+\\b[^>]*\\/>`, 'gi');
const OFFICE_PAIR_RE = new RegExp(`<${OFFICE_NS}:[A-Za-z0-9_-]+\\b[^>]*>[\\s\\S]*?<\\/${OFFICE_NS}:[A-Za-z0-9_-]+\\s*>`, 'gi');
const OFFICE_ANY_RE = new RegExp(`<\\/?${OFFICE_NS}:[A-Za-z0-9_-]+\\b[^>]*>`, 'gi');

// 본문에서 살리는 콘텐츠 태그(지시된 것만) — 나머지 서식·구조 태그는 안의 글자만 남기고 벗긴다
const ALLOWED_TAGS = new Set([
  'p', 'br', 'figure', 'figcaption', 'img', 'a',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'iframe',
]);
const VOID_TAGS = new Set(['br', 'img']);

// 태그는 벗기고 안의 글자는 남기는 태그(서식 래퍼·구조 태그) + 버리는 태그(빈 태그류)
const UNWRAP_TAGS = new Set([
  'font', 'span', 'div', 'section', 'article', 'center', 'small', 'big', 'mark', 'abbr', 'cite', 'q', 'time',
  'label', 'header', 'footer', 'main', 'nav', 'aside', 'pre', 'code', 'kbd', 'samp', 'var', 'del', 'ins',
  'dl', 'dt', 'dd', 'tt', 'strike', 'acronym', 'bdi', 'bdo', 'data', 'dfn', 'ruby', 'rt', 'rp', 'address',
  'hgroup', 'details', 'summary', 'dialog', 'fieldset', 'legend', 'form', 'button', 'select', 'option',
  'optgroup', 'textarea', 'output', 'progress', 'meter', 'canvas', 'svg', 'math', 'video', 'audio',
  'source', 'track', 'embed', 'object', 'param', 'map', 'area', 'picture', 'html', 'body',
  'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'sub', 'sup', 'hr',
]);
const DROP_TAGS = new Set([
  'meta', 'link', 'base', 'input', 'col', 'colgroup', 'wbr', 'template', 'noscript',
  'style', 'script', 'title', 'head', 'xml',
]);
const KNOWN_TAGS = new Set([...ALLOWED_TAGS, ...UNWRAP_TAGS, ...DROP_TAGS]);

// 허용 속성 — 서체·크기·색·정렬·class·data-* 같은 서식 속성은 어느 태그에도 남기지 않는다.
const ALLOWED_ATTRS = {
  img: new Set(['src', 'alt']),
  figure: new Set(['class']), // v14.98: 본문 삽입 사진 클래스 art-inline-photo 만 허용(값은 아래에서 검증)
  a: new Set(['href', 'title']),
  iframe: new Set(['src', 'width', 'height', 'allowfullscreen', 'allow', 'frameborder', 'title', 'loading', 'referrerpolicy']),
  td: new Set(['colspan', 'rowspan', 'scope']),
  th: new Set(['colspan', 'rowspan', 'scope']),
};

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeBasicEntities(s) {
  return String(s).replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (m, body) => {
    if (body[0] === '#') {
      const cp = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff) return m;
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    const key = body.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : m;
  });
}

/** 글자 노드 정제 — 제로폭 문자 제거 · NBSP→공백 · HTML 엔티티 복원 · 마크다운 흔적 제거 */
function cleanText(value) {
  let s = String(value ?? '');
  s = s.replace(ZERO_WIDTH_RE, '');
  s = s.replace(/[\u00A0\u3000]/g, ' ');
  s = decodeBasicEntities(s);
  return s.split('\n').map((line) => {
    let l = line;
    l = l.replace(/^\s{0,3}#{1,6}\s+/, ''); // ## 제목 흔적
    l = l.replace(/\*\*([^*\n]+?)\*\*/g, '$1'); // **굵게** → 글자
    l = l.replace(/\*\*/g, ''); // 짝 없는 강조 기호
    l = l.replace(/(^|[^\w])__([^_\n]+?)__(?!\w)/g, '$1$2'); // __굵게__
    l = l.replace(/`([^`\n]+?)`/g, '$1'); // `코드`
    l = l.replace(/```[A-Za-z0-9]*/g, ''); // 코드 펜스 흔적
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l)) return ''; // --- 구분선
    return l;
  }).join('\n');
}

function isKnownTag(name) {
  return KNOWN_TAGS.has(name);
}

// HTML 조각을 태그/글자 토큰으로 나눈다(따옴표 안의 `>` 는 태그 끝으로 보지 않는다).
function tokenizeHtml(html) {
  const tokens = [];
  let i = 0;
  let last = 0;
  while (i < html.length) {
    if (html[i] !== '<') { i++; continue; }
    let p = i + 1;
    const closing = html[p] === '/';
    if (closing) p++;
    if (!/[A-Za-z]/.test(html[p] || '')) { i++; continue; }
    let e = p;
    while (e < html.length && /[A-Za-z0-9:-]/.test(html[e])) e++;
    const lname = html.slice(p, e).toLowerCase();
    const boundary = html[e] || '';
    if (!isKnownTag(lname) || !(boundary === '' || boundary === '>' || boundary === '/' || /\s/.test(boundary))) { i++; continue; }
    // 태그 끝 `>` 찾기 — 따옴표 안의 `>` 는 건너뛴다
    let j = e;
    let quote = '';
    while (j < html.length) {
      const c = html[j];
      if (quote) { if (c === quote) quote = ''; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j++;
    }
    if (j >= html.length) { i++; continue; } // 닫히지 않은 `<` 는 글자로 둔다
    if (i > last) tokens.push({ type: 'text', value: html.slice(last, i) });
    tokens.push({ type: 'tag', name: lname, closing, inner: html.slice(e, j) });
    last = j + 1;
    i = j + 1;
  }
  if (last < html.length) tokens.push({ type: 'text', value: html.slice(last) });
  return tokens;
}

function parseAttrs(inner) {
  let s = String(inner || '');
  if (/\/\s*$/.test(s)) s = s.replace(/\/\s*$/, '');
  const attrs = {};
  const re = /([^\s=<>\/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(s))) {
    const name = m[1].toLowerCase();
    if (!name || Object.prototype.hasOwnProperty.call(attrs, name)) continue;
    const val = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] != null ? m[4] : null;
    attrs[name] = val;
  }
  return attrs;
}

function attrLine(v, stripSpace) {
  const s = String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ');
  return stripSpace ? s.replace(/ +/g, ' ').trim() : s.replace(/ +/g, ' ').trim();
}

function escapeAttr(v) {
  return String(v).replace(/"/g, '&quot;');
}

function isSafeHref(v) {
  const raw = String(v || '').replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase();
  if (!raw) return false;
  if (/^(?:javascript|vbscript|data|file):/.test(raw)) return false;
  if (/^(?:https?:|mailto:|tel:|\/|#|\.\.?\/)/.test(raw)) return true;
  return !/^[a-z][a-z0-9+.-]*:/.test(raw); // 스킴 없는 상대 경로만 허용
}

function isYoutubeEmbed(v) {
  const raw = String(v || '').trim();
  if (!raw) return false;
  return /^https?:\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\//i.test(raw);
}

function stripDroppedBlocks(s) {
  let out = String(s);
  out = out.replace(/<!--[\s\S]*?-->/g, ''); // 주석 · 워드 조건부 주석 <!--[if gte mso 9]>…<![endif]-->
  out = out.replace(/<!\[[^\]]*\]>/gi, ''); // 다운레벨 공개형 조건부 주석 마커 <![if …]> <![endif]>
  out = out.replace(/<![^>]*>/g, ''); // DOCTYPE 등 선언
  out = out.replace(/<\?[\s\S]*?\?>/g, ''); // 처리 지시문
  out = out.replace(BLOCK_DROP_RE, ''); // style · script · xml · head · title 등
  out = out.replace(OFFICE_SELF_RE, ''); // 오피스 네임스페이스(o:p · w:* · m:* · v:* · st1:* · x:*)
  out = out.replace(OFFICE_PAIR_RE, '');
  out = out.replace(OFFICE_ANY_RE, '');
  return out;
}

/**
 * v14.93: 본문 자동 정제(비파괴) — 온조 기본 본문 CSS 로만 렌더되도록 서식·태그·AI 흔적을 걷어낸다.
 *  · 인라인 서체·크기·색(style·face·size·color·bgcolor·class·lang·dir·data-*)은 절대 남기지 않는다.
 *  · <font>·<span>·<div> 등 서식 래퍼는 벗기고 글자만 남긴다(빈 래퍼는 사라진다).
 *  · 본문 이미지 <img src alt>, 안전한 <a href>, <figure>/<figcaption>, <p>/<br>, 표, 유튜브 <iframe> 은 보존.
 *  · `**굵게**` · `## 제목` · `---` · 제로폭 문자 · \u00a0 를 정리하고, 굽은따옴표는 직선(' ")으로 통일.
 *  · preserveQuotes:true — 신년사·송년사·인사말 원문 보존 기사는 본문의 굽은따옴표를 그대로 둔다.
 */
export function sanitizeArticleBody(input, { preserveQuotes = false } = {}) {
  if (typeof input !== 'string' || !input) return input;
  const s = stripDroppedBlocks(input.replace(/\r\n?/g, '\n'));
  const tokens = tokenizeHtml(s);
  const droppedClosers = [];
  let out = '';
  for (const tok of tokens) {
    if (tok.type === 'text') { out += cleanText(tok.value); continue; }
    const name = tok.name;
    if (tok.closing) {
      if (droppedClosers.length && droppedClosers[droppedClosers.length - 1] === name) { droppedClosers.pop(); continue; }
      if (ALLOWED_TAGS.has(name) && !VOID_TAGS.has(name) && !droppedClosers.includes(name)) out += `</${name}>`;
      continue;
    }
    if (!ALLOWED_TAGS.has(name)) continue; // 서식·미지원 태그는 태그만 벗기고 내용은 남긴다
    if (name === 'br') { out += '<br>'; continue; }
    if (name === 'img') {
      const a = parseAttrs(tok.inner);
      const src = a.src != null ? attrLine(a.src, true) : '';
      if (!src || /^(?:javascript|vbscript|data):/i.test(src.replace(/[\u0000-\u0020]+/g, ''))) continue;
      const alt = a.alt != null ? attrLine(a.alt, false) : null;
      out += `<img src="${escapeAttr(src)}"${alt != null ? ` alt="${escapeAttr(alt)}"` : ''}>`;
      continue;
    }
    if (name === 'a') {
      const a = parseAttrs(tok.inner);
      const href = a.href != null ? attrLine(a.href, true) : '';
      if (!isSafeHref(href)) { droppedClosers.push('a'); continue; }
      const title = a.title != null ? attrLine(a.title, false) : null;
      out += `<a href="${escapeAttr(href)}"${title != null ? ` title="${escapeAttr(title)}"` : ''}>`;
      continue;
    }
    if (name === 'iframe') {
      const a = parseAttrs(tok.inner);
      const src = a.src != null ? attrLine(a.src, true) : '';
      if (!isYoutubeEmbed(src)) { droppedClosers.push('iframe'); continue; }
      let attrs = ` src="${escapeAttr(src)}"`;
      for (const k of ['width', 'height', 'allowfullscreen', 'allow', 'frameborder', 'title', 'loading', 'referrerpolicy']) {
        if (!Object.prototype.hasOwnProperty.call(a, k)) continue;
        const rawV = a[k];
        if (k === 'allowfullscreen') { attrs += ' allowfullscreen'; continue; }
        const v = attrLine(rawV, false);
        if (!v) continue;
        if ((k === 'width' || k === 'height' || k === 'frameborder') && !/^\d+$/.test(v)) continue;
        attrs += ` ${k}="${escapeAttr(v)}"`;
      }
      out += `<iframe${attrs}></iframe>`;
      droppedClosers.push('iframe'); // 닫는 </iframe> 중복 출력 방지
      continue;
    }
    const allowed = ALLOWED_ATTRS[name];
    if (!allowed) { out += `<${name}>`; continue; }
    const a = parseAttrs(tok.inner);
    let attrs = '';
    for (const k of Object.keys(a)) {
      if (!allowed.has(k)) continue;
      const v = attrLine(a[k], false);
      if (!v) continue;
      if ((k === 'colspan' || k === 'rowspan') && !/^\d+$/.test(v)) continue;
      if (k === 'scope' && !/^(?:row|col|rowgroup|colgroup)$/i.test(v)) continue;
      // v14.98: <figure> 는 art-inline-photo 클래스 하나만 허용 — 임의 class·style·이벤트 속성은 계속 버린다
      if (k === 'class' && !(name === 'figure' && v === 'art-inline-photo')) continue;
      attrs += ` ${k}="${escapeAttr(v)}"`;
    }
    out += `<${name}${attrs}>`;
  }
  out = out.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n');
  for (let i = 0; i < 3; i++) out = out.replace(/<(p|strong|b|em|i|u|s|a)\b[^>]*>\s*<\/\1>/gi, ''); // 빈 서식 래퍼
  out = out.trim();
  if (!preserveQuotes) out = normalizeQuotes(out);
  return out;
}

/**
 * v14.93: 제목·부제·사진 캡션·대체문구·AI 요약용 평문 정제.
 *  · HTML 태그·주석 제거(글자만 남김) · 제로폭 문자 제거 · \u00a0→일반 공백
 *  · 마크다운 흔적(**굵게** · ## 제목 · ---) 제거 · 굽은따옴표 → 직선(' ")
 *  · 줄바꿈(\n)은 보존한다(부제 2줄 등). 문자열이 아니면 그대로 돌려준다.
 */
export function sanitizePlainText(input) {
  if (typeof input !== 'string' || !input) return input;
  const s = stripDroppedBlocks(input.replace(/\r\n?/g, '\n'));
  const tokens = tokenizeHtml(s);
  let out = '';
  for (const tok of tokens) if (tok.type === 'text') out += cleanText(tok.value);
  out = out.split('\n').map((line) => line.trim()).join('\n');
  out = out.replace(/\n{3,}/g, '\n\n').trim();
  return normalizeQuotes(out);
}

// 온조 API·관리자 폼에서 평문으로 저장하는 필드 이름(별칭 포함)
const PLAIN_FIELDS = [
  'title', 'headline', 'subject',
  'subtitle', 'sub_title', 'subhead', 'sub_headline',
  'image_caption', 'caption', 'photo_caption',
  'image_alt',
  'ai_summary', 'aiSummary', 'ai_summary_lines', 'summary3',
];

/** v14.93: 요청 폼/JSON 객체의 평문 필드를 제자리에서 정제한다(배열 줄은 줄마다). */
export function sanitizePlainFields(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  for (const k of PLAIN_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
    const v = obj[k];
    if (typeof v === 'string') obj[k] = sanitizePlainText(v);
    else if (Array.isArray(v)) obj[k] = v.map((x) => (typeof x === 'string' ? sanitizePlainText(x) : x));
  }
  return obj;
}
