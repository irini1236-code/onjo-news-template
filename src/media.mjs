// v14.43: 📷 온조 사진방(미디어 보관함) — 3곳 공통(온조데일리 템플릿 · 굿뉴스365 · 시사픽)
//   기관 전경·기관 로고·언론사 로고·현장·행사·기타 사진을 DB(media_library)에 등록해 두고
//   · 관리자 /admin/media 에서 올리기·검색·분류·URL 복사·삭제
//   · 기사 작성·수정 화면의 ‘📷 사진방에서 고르기’ 모달에서 대표 이미지 또는 본문 사진+캡션으로 넣기
//   · 온조 데스크 API(GET/POST /api/media-library)로 기관명(q) 에 맞는 사진을 우선순위대로 받아 쓰기
//   에 사용한다.

import { composeCaption } from './util.mjs';

// 관리자 화면 분류 선택지 (순서 고정)
export const MEDIA_CATEGORIES = ['기관 전경', '기관 로고', '언론사 로고', '현장·행사', '기타'];

// 온조 데스크가 보도자료에 사진이 없을 때 자동으로 고르는 우선순위
export const MEDIA_AUTO_PRIORITY = ['기관 전경', '기관 로고', '언론사 로고'];

const CATEGORY_ALIASES = {
  // 한글 변형
  '기관전경': '기관 전경', '전경': '기관 전경', '청사': '기관 전경', '청사전경': '기관 전경', '기관청사': '기관 전경', '기관': '기관 전경',
  '기관로고': '기관 로고', '로고': '기관 로고', '기관심볼': '기관 로고', '심볼': '기관 로고', '기관로고마크': '기관 로고',
  '언론사로고': '언론사 로고', '언론사': '언론사 로고', '매체로고': '언론사 로고', '사이트로고': '언론사 로고', '자사로고': '언론사 로고',
  '현장': '현장·행사', '행사': '현장·행사', '현장행사': '현장·행사', '현장·행사사진': '현장·행사', '현장사진': '현장·행사', '행사사진': '현장·행사',
  '기타': '기타', 'etc': '기타', 'other': '기타',
  // 영문 키(API)
  'agency': '기관 전경', 'institution': '기관 전경', 'building': '기관 전경', 'agency_building': '기관 전경', 'panorama': '기관 전경',
  'agency_logo': '기관 로고', 'institution_logo': '기관 로고', 'logo': '기관 로고', 'symbol': '기관 로고',
  'press_logo': '언론사 로고', 'media_logo': '언론사 로고', 'site_logo': '언론사 로고', 'company_logo': '언론사 로고',
  'event': '현장·행사', 'scene': '현장·행사', 'field': '현장·행사', 'photo': '현장·행사', 'onsite': '현장·행사',
};

/** 분류 문자열을 5개 표준 분류 중 하나로 정리한다(모르면 '기타'). */
export function normalizeMediaCategory(v) {
  const s = String(v ?? '').trim();
  if (!s) return '기타';
  if (MEDIA_CATEGORIES.includes(s)) return s;
  const key = s.toLowerCase().replace(/\s+/g, '');
  if (CATEGORY_ALIASES[key]) return CATEGORY_ALIASES[key];
  const compact = s.replace(/\s+/g, '');
  if (MEDIA_CATEGORIES.includes(compact)) return compact;
  for (const c of MEDIA_CATEGORIES) if (c.replace(/\s+/g, '') === compact) return c;
  if (/전경|청사/.test(s)) return '기관 전경';
  if (/언론사|매체/.test(s) && /로고/.test(s)) return '언론사 로고';
  if (/로고|심볼/.test(s)) return '기관 로고';
  if (/현장|행사/.test(s)) return '현장·행사';
  return '기타';
}

/** 검색 키워드 정리 — 쉼표·세미콜론·줄바꿈·공백으로 나눠 중복을 빼고 '충남도청, 홍성, 내포' 처럼 저장한다. */
export function normalizeKeywords(v, max = 200) {
  let raw = v;
  if (Array.isArray(raw)) raw = raw.join(',');
  else if (typeof raw === 'string' && /^\s*\[/.test(raw)) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) raw = arr.join(',');
    } catch { /* JSON 아님 → 일반 문자열로 처리 */ }
  }
  const parts = String(raw ?? '')
    .split(/[,，;；\n\r\t]+/)
    .flatMap((p) => p.trim().split(/\s+/))
    .map((p) => p.trim())
    .filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const p of parts) {
    const k = p.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p.slice(0, 40));
  }
  return out.join(', ').slice(0, max);
}

/** 검색어(q) 또는 키워드 문자열을 검색 토큰 배열로 나눈다. */
export function splitMediaTerms(q, limit = 8) {
  return String(q ?? '')
    .split(/[,，;；\n\r\t\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, limit);
}

function escapeLike(s) {
  return String(s).replace(/[\\%_]/g, (c) => `\\${c}`);
}

function priorityCaseSql() {
  return `CASE category WHEN '기관 전경' THEN 1 WHEN '기관 로고' THEN 2 WHEN '언론사 로고' THEN 3 WHEN '현장·행사' THEN 4 ELSE 5 END`;
}

/**
 * 사진방 목록 조회.
 *  · category: 표준 분류 정확히 일치(빈 값이면 전체)
 *  · q: 제목·키워드·분류 부분 일치(여러 단어는 모두 포함 = AND)
 *  · order: 'priority' (기관 전경 → 기관 로고 → 언론사 로고 → 현장·행사 → 기타 순, 같으면 최신순) |
 *           'recent' (최신 등록순)
 */
export function listMedia(db, { category = '', q = '', order = 'priority', limit = 20, offset = 0 } = {}) {
  const cat = MEDIA_CATEGORIES.includes(String(category || '').trim()) ? String(category).trim() : '';
  const terms = splitMediaTerms(q);
  const where = [];
  const params = [];
  if (cat) { where.push('category = ?'); params.push(cat); }
  for (const t of terms) {
    const like = `%${escapeLike(t)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR keywords LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\')");
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const orderSql = order === 'recent'
    ? 'ORDER BY created_at DESC, id DESC'
    : `ORDER BY ${priorityCaseSql()} ASC, created_at DESC, id DESC`;
  const lim = Math.max(1, Math.min(200, parseInt(limit, 10) || 20));
  const off = Math.max(0, parseInt(offset, 10) || 0);
  const rows = db.prepare(`SELECT * FROM media_library ${whereSql} ${orderSql} LIMIT ? OFFSET ?`).all(...params, lim, off);
  const total = Number((db.prepare(`SELECT COUNT(*) AS n FROM media_library ${whereSql}`).get(...params) || {}).n || 0);
  return { rows, total, limit: lim, offset: off };
}

export function getMedia(db, id) {
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return null;
  return db.prepare('SELECT * FROM media_library WHERE id = ?').get(n) || null;
}

export function insertMedia(db, row) {
  const info = db.prepare(`INSERT INTO media_library (title, category, keywords, url, r2_key, width, height, size, storage, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      String(row.title ?? '').trim().slice(0, 120) || '제목 없음',
      normalizeMediaCategory(row.category),
      normalizeKeywords(row.keywords),
      String(row.url ?? '').slice(0, 600),
      String(row.r2_key ?? '').slice(0, 400),
      Math.max(0, parseInt(row.width, 10) || 0),
      Math.max(0, parseInt(row.height, 10) || 0),
      Math.max(0, parseInt(row.size, 10) || 0),
      String(row.storage ?? '').slice(0, 20),
      String(row.created_at || new Date().toISOString()),
    );
  return getMedia(db, Number(info.lastInsertRowid));
}

export function updateMedia(db, id, { title, category, keywords }) {
  const cur = getMedia(db, id);
  if (!cur) return null;
  db.prepare('UPDATE media_library SET title = ?, category = ?, keywords = ? WHERE id = ?')
    .run(
      String(title ?? cur.title).trim().slice(0, 120) || cur.title,
      normalizeMediaCategory(category ?? cur.category),
      normalizeKeywords(keywords ?? cur.keywords),
      Number(id),
    );
  return getMedia(db, id);
}

export function deleteMedia(db, id) {
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const info = db.prepare('DELETE FROM media_library WHERE id = ?').run(n);
  return Number(info.changes) || 0;
}

/** 사진 설명 뒤 ‘/ 사진=기관명’ 에 쓸 기관명 — 첫 번째 검색 키워드를 쓰고, 없으면 기관 분류일 때 제목을 쓴다. */
export function mediaCredit(row) {
  const first = String((row && row.keywords) || '').split(',')[0].trim();
  if (first) return first.slice(0, 40);
  const cat = String((row && row.category) || '');
  if (cat === '기관 전경' || cat === '기관 로고' || cat === '언론사 로고') return String((row && row.title) || '').trim().slice(0, 40);
  return '';
}

/** ‘설명 / 사진=기관명’ 캡션 문자열 */
export function mediaCaption(row) {
  const title = String((row && row.title) || '').trim();
  return composeCaption(title, mediaCredit(row));
}

function escapeAttr(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 본문 에디터에 끼워 넣는 ‘<img …> + 캡션 한 줄’ 조각 (빈 줄로 문단 구분). */
export function mediaBodySnippet(row) {
  const url = escapeAttr(String((row && row.url) || '').trim());
  const alt = escapeAttr([row && row.title, row && row.keywords].filter(Boolean).join(' ').slice(0, 120));
  return `<img src="${url}" alt="${alt}">\n${mediaCaption(row)}`;
}

/** API·관리자 응답용 사진 정보 */
export function mediaPublic(row) {
  return {
    id: Number(row.id),
    title: row.title || '',
    category: row.category || '기타',
    keywords: row.keywords || '',
    url: row.url || '',
    width: Number(row.width) || 0,
    height: Number(row.height) || 0,
    size: Number(row.size) || 0,
    storage: row.storage || '',
    credit: mediaCredit(row),
    caption: mediaCaption(row),
    snippet: mediaBodySnippet(row),
    created_at: row.created_at || '',
  };
}
