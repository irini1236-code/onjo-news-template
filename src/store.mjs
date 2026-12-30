// Read queries shared by reader routes, admin pages and the Onjo API.

import { EFFECTIVE_TIME_SQL, VISIBLE_SQL, listCategories } from './db.mjs';
import { firstBodyImage } from './util.mjs';

const BASE_SELECT = `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.parent_id AS category_parent_id,
  cp.name AS parent_category_name, cp.slug AS parent_category_slug, sc.name AS secondary_category_name, sc.slug AS secondary_category_slug, ${EFFECTIVE_TIME_SQL} AS effective_at
  FROM articles a LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories cp ON cp.id = c.parent_id LEFT JOIN categories sc ON sc.id=a.secondary_category_id`;

function articleOrder(prefix = 'a') {
  return `COALESCE(CASE WHEN ${prefix}.status = 'embargo' THEN ${prefix}.embargo_at ELSE ${prefix}.published_at END, ${prefix}.published_at, ${prefix}.created_at) DESC, ${prefix}.id DESC`;
}

// v14.19: 대표 사진(image)이 비어 있으면 본문 HTML의 첫 <img> 주소를 대표 사진으로 자동 사용(읽기 시 폴백).
//         저장 시에도 같은 규칙으로 image 를 채워 두므로(admin·onjo API) 기존 기사도 카드·헤드라인·OG 에서 사진이 보인다.
function fillBodyImages(rows) {
  for (const a of rows || []) {
    if (a && !String(a.image || '').trim()) {
      const found = firstBodyImage(a.body);
      if (found) a.image = found;
    }
  }
  return rows;
}

function likePattern(q) {
  return `%${String(q).replace(/[\\%_]/g, '\\$&')}%`;
}

export function visibleArticles(db, now, { limit = 60, offset = 0, categoryId = null, categoryIds = null, articleType = null, excludeId = null, mainPhoto = false, mainVideo = false } = {}) {
  const where = [VISIBLE_SQL];
  const params = [now];
  if (categoryId != null) { where.push('(a.category_id = ? OR a.secondary_category_id = ?)'); params.push(categoryId,categoryId); }
  if (Array.isArray(categoryIds) && categoryIds.length) {
    where.push(`(a.category_id IN (${categoryIds.map(() => '?').join(',')}) OR a.secondary_category_id IN (${categoryIds.map(() => '?').join(',')}))`);
    params.push(...categoryIds,...categoryIds);
  }
  if (articleType) { where.push('a.article_type = ?'); params.push(articleType); }
  if (excludeId != null) { where.push('a.id != ?'); params.push(excludeId); }
  // v14.14: 관리자 ‘노출 위치’에서 포토·영상 각각 체크한 기사(is_main_photo · is_main_video)
  if (mainPhoto) where.push('a.is_main_photo = 1');
  if (mainVideo) where.push('a.is_main_video = 1');
  params.push(limit, offset);
  return fillBodyImages(db.prepare(`${BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(...params));
}

export function countVisible(db, now, { categoryId = null, categoryIds = null, articleType = null } = {}) {
  // 아카이브(28만 건+)에서도 빠르게: OR 조건 대신 'published' 와 '공개된 embargo' 를 나눠 세면
  // (status, category_id) 인덱스를 그대로 탄다(COVERING INDEX).
  const where = [];
  const params = [];
  if (categoryId != null) { where.push('(category_id = ? OR secondary_category_id = ?)'); params.push(categoryId,categoryId); }
  if (Array.isArray(categoryIds) && categoryIds.length) {
    where.push(`(category_id IN (${categoryIds.map(() => '?').join(',')}) OR secondary_category_id IN (${categoryIds.map(() => '?').join(',')}))`);
    params.push(...categoryIds,...categoryIds);
  }
  if (articleType) { where.push('article_type = ?'); params.push(articleType); }
  const extra = where.length ? ` AND ${where.join(' AND ')}` : '';
  const pub = db.prepare(`SELECT COUNT(*) AS n FROM articles WHERE status = 'published'${extra}`).get(...params);
  // 공개된 엠바고는 행이 드물다 — (status) 인덱스로 status='embargo' 행만 읽어 JS에서 시각·분류를 거른다.
  let embCount = 0;
  try {
    const embRows = db.prepare("SELECT embargo_at, category_id, secondary_category_id, article_type FROM articles WHERE status = 'embargo'").all();
    for (const r of embRows) {
      if (!r.embargo_at || r.embargo_at > now) continue;
      if (categoryId != null && Number(r.category_id) !== Number(categoryId) && Number(r.secondary_category_id) !== Number(categoryId)) continue;
      if (Array.isArray(categoryIds) && categoryIds.length && !categoryIds.some((id) => Number(id) === Number(r.category_id) || Number(id) === Number(r.secondary_category_id))) continue;
      if (articleType && r.article_type !== articleType) continue;
      embCount += 1;
    }
  } catch { /* ignore */ }
  return Number(pub ? pub.n : 0) + embCount;
}

// v14.19: 영상 범위 — 영상 카테고리(굿뉴스TV 등) 기사 ∪ 동영상뉴스(article_type='video') ∪
//         video_url(유튜브·mp4) 보유 기사 ∪ 노출 위치 [✓] 영상(is_main_video).
//         굿뉴스365처럼 새 영상 뉴스가 주제 카테고리(현장n이슈·정치 등)에 article_type='video' 로 올라와도
//         굿뉴스TV 화면과 메인 영상 섹션에 모두 모여 최신순으로 보이게 한다.
const VIDEO_URL_SQL = "(a.video_url IS NOT NULL AND TRIM(a.video_url) <> '')";
function videoScope() {
  return { ors: ["a.article_type = 'video'", VIDEO_URL_SQL, 'a.is_main_video = 1'], params: [] };
}
function photoScope() {
  return { ors: ["a.article_type = 'photo'", 'a.is_main_photo = 1'], params: [] };
}
function mediaScopeSql(flag, categoryIds) {
  const sc = flag === 'is_main_photo' ? photoScope() : videoScope();
  const ors = [...sc.ors];
  const params = [...sc.params];
  if (Array.isArray(categoryIds) && categoryIds.length) {
    ors.unshift(`a.category_id IN (${categoryIds.map(() => '?').join(',')})`,`a.secondary_category_id IN (${categoryIds.map(() => '?').join(',')})`);
    params.unshift(...categoryIds,...categoryIds);
  }
  return { sql: `(${ors.join(' OR ')})`, params };
}

// v14.19: 메인 ‘영상’·‘포토’ 템플릿 목록 — 범위 안의 모든 기사를 언제나 최신 발행순(published_at DESC, id DESC)으로 보여 준다.
//         (이전에는 노출 위치 [✓] 영상·포토를 체크한 기사를 main_rank 로 맨 위에 고정했으나,
//          최신 자료가 뒤로 밀리므로 체크 기사도 자기 발행 시각 자리에 그대로 둔다 — 기사 목록은 최신순 하나뿐.)
export function mediaArticles(db, now, { flag = 'is_main_video', categoryIds = null, limit = 12, offset = 0, excludeId = null } = {}) {
  const scope = mediaScopeSql(flag, categoryIds);
  const exclude = excludeId != null ? ' AND a.id != ?' : '';
  const exParams = excludeId != null ? [excludeId] : [];
  return fillBodyImages(db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND ${scope.sql}${exclude} ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`)
    .all(now, ...scope.params, ...exParams, limit, offset));
}

/** v14.19: mediaArticles 와 같은 범위의 공개 기사 수 (published + 공개된 embargo). */
export function countMediaArticles(db, now, { flag = 'is_main_video', categoryIds = null } = {}) {
  const scope = mediaScopeSql(flag, categoryIds);
  const pub = db.prepare(`SELECT COUNT(*) AS n FROM articles a WHERE a.status = 'published' AND ${scope.sql}`).get(...scope.params);
  let n = Number(pub ? pub.n : 0);
  try {
    const emb = db.prepare(`SELECT COUNT(*) AS n FROM articles a WHERE a.status = 'embargo' AND a.embargo_at IS NOT NULL AND a.embargo_at <= ? AND ${scope.sql}`).get(now, ...scope.params);
    n += Number(emb ? emb.n : 0);
  } catch { /* ignore */ }
  return n;
}

export function getVisibleArticle(db, id, now) {
  const row = db.prepare(`${BASE_SELECT} WHERE a.id = ? AND ${VISIBLE_SQL}`).get(id, now) || null;
  if (row) fillBodyImages([row]);
  return row;
}

export function getArticle(db, id) {
  return db.prepare(`${BASE_SELECT} WHERE a.id = ?`).get(id) || null;
}

export function getArticleByExternalId(db, externalId) {
  if (!externalId) return null;
  return db.prepare(`${BASE_SELECT} WHERE a.external_id = ? ORDER BY a.id ASC LIMIT 1`).get(String(externalId)) || null;
}

// v14.11 ‘많이 본 뉴스’ 집계 기간 — 최근 N일(기본 15일) 이내 기사만 조회한다.
// 최근 N일 기사가 limit 건보다 적을 때만 오래된 기사로 부족분을 폴백으로 채운다.
export function ranking(db, now, limit = 7, days = 15) {
  const n = Number(days);
  const windowDays = Number.isFinite(n) && n > 0 ? n : 15;
  const cutoff = new Date(Date.parse(now) - windowDays * 86400000).toISOString();
  const out = db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND ${EFFECTIVE_TIME_SQL} >= ? ORDER BY a.views DESC, ${articleOrder()} LIMIT ?`).all(now, cutoff, limit);
  if (out.length >= limit) return out;
  const seen = new Set(out.map((a) => a.id));
  const fill = db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} ORDER BY a.views DESC, ${articleOrder()} LIMIT ?`).all(now, limit + out.length);
  for (const a of fill) {
    if (out.length >= limit) break;
    if (!seen.has(a.id)) { out.push(a); seen.add(a.id); }
  }
  return out;
}

// v14.52: 최신뉴스(속보) 티커 — 관리자 ‘노출 위치 [✓] 속보’(is_breaking=1) 기사를 맨 앞에(최신순) 두고,
//        나머지는 최신 발행순으로 채운다. [✓] 속보 체크가 실제 홈 티커에 반영된다.
//        (25만 건 아카이브에서도 빠르게: 부분 인덱스(is_breaking=1)로 체크 기사만 먼저 뽑고, 부족분은 최신순 인덱스로 채운다.)
export function breakingItems(db, now, limit = 6) {
  const out = [];
  const seen = new Set();
  const add = (rows) => {
    for (const r of rows || []) {
      if (out.length >= limit) break;
      if (seen.has(Number(r.id))) continue;
      seen.add(Number(r.id)); out.push(r);
    }
  };
  try { add(db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND a.is_breaking = 1 ORDER BY ${articleOrder()} LIMIT ?`).all(now, limit)); } catch { /* ignore */ }
  if (out.length < limit) add(db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} ORDER BY ${articleOrder()} LIMIT ?`).all(now, limit + out.length));
  return fillBodyImages(out);
}

// v14.52: ‘노출 위치 [✓] 탑뉴스’(is_top_news=1) 기사 — 홈 탑뉴스 카드(is_top_news) 앞자리에 최신순으로 먼저 배치한다.
export function topNewsStories(db, now, limit = 12) {
  return fillBodyImages(db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND a.is_top_news = 1 ORDER BY ${articleOrder()} LIMIT ?`).all(now, limit));
}

// v14.20: 헤드라인 묶음 = 신문사가 관리자에서 ‘헤드라인’으로 직접 체크한 기사(is_top=1)만 최신 발행순으로.
//   D타입 커버 스토리는 지정 기사만 쓰고(pickFeedEditorial), 타입 A·B·C 처럼 1~6순위가 필요한 곳의 부족분은
//   ‘지역 보도자료(local 및 하위)’가 아닌 주요 기사로만 뒤에 채운다(_hlFill 표시). 지정 기사가 하나도 없을 때만 최신 기사로 폴백.
export function headlineStories(db, now, limit = 4) {
  // v14.32: 헤드라인(커버)은 신문사가 관리자에서 ‘헤드라인’으로 직접 체크한 기사(is_top=1)만 발행순으로 노출한다.
  //   지정 기사가 하나도 없을 때만 최신 공개 기사로 폴백한다. ‘최신 뉴스’·‘탑뉴스’는 전체 기사 최신순(visibleArticles) 그대로.
  const designated = fillBodyImages(db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND a.is_top = 1 ORDER BY ${articleOrder()} LIMIT ?`).all(now, limit));
  if (designated.length) return designated;
  return fillBodyImages(db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} ORDER BY ${articleOrder()} LIMIT ?`).all(now, limit));
}

export function lastEdited(db, now) {
  const row = db.prepare(`SELECT MAX(a.updated_at) AS t FROM articles a WHERE ${VISIBLE_SQL}`).get(now);
  return (row && row.t) || '';
}

export function searchVisible(db, q, now, { limit = 100, offset = 0 } = {}) {
  const fq = ftsQuery(q);
  if (fq) {
    try {
      // FTS 색인에서 먼저 매칭되는 rowid 를 훑고 기사를 기본키로 붙인다(28만 건 실측: JOIN 이 IN 서브쿼리보다 4배 빠름).
      return fillBodyImages(db.prepare(`${BASE_SELECT} JOIN articles_fts ON articles_fts.rowid = a.id
        WHERE ${VISIBLE_SQL} AND articles_fts MATCH ?
        ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(now, fq, limit, offset));
    } catch { /* FTS5 미지원·오류 → LIKE 폴백 */ }
  }
  const pat = likePattern(q);
  return fillBodyImages(db.prepare(`${BASE_SELECT}
    WHERE ${VISIBLE_SQL} AND (a.title LIKE ? ESCAPE '\\' OR a.subtitle LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\' OR a.reporter LIKE ? ESCAPE '\\')
    ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(now, pat, pat, pat, pat, limit, offset));
}

export function countSearch(db, q, now) {
  const fq = ftsQuery(q);
  if (fq) {
    try {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM articles_fts JOIN articles a ON a.id = articles_fts.rowid
        WHERE ${VISIBLE_SQL} AND articles_fts MATCH ?`).get(now, fq);
      return row ? Number(row.n) : 0;
    } catch { /* FTS5 미지원·오류 → LIKE 폴백 */ }
  }
  const pat = likePattern(q);
  const row = db.prepare(`SELECT COUNT(*) AS n FROM articles a
    WHERE ${VISIBLE_SQL} AND (a.title LIKE ? ESCAPE '\\' OR a.subtitle LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\' OR a.reporter LIKE ? ESCAPE '\\')`)
    .get(now, pat, pat, pat, pat);
  return row ? Number(row.n) : 0;
}

/**
 * v13: FTS5 검색식 — trigram 토크나이저는 3글자 이상 토큰만 색인 매칭하므로
 * 모든 토큰이 3글자 이상일 때만 FTS MATCH 를 쓴다(그 외는 LIKE 폴백).
 * 각 토큰은 큰따옴표로 감싸 FTS 문법 오류를 막고 AND 로 묶는다.
 */
export function ftsQuery(q) {
  const tokens = String(q ?? '').trim().split(/\s+/).filter(Boolean);
  if (!tokens.length || tokens.length > 8) return '';
  for (const t of tokens) {
    const len = Array.from(t).length;
    if (len < 3 || len > 80) return '';
  }
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"`).join(' AND ');
}

/**
 * v5 관련 기사 — 같은 카테고리를 무조건 뽑지 않고, 같은 태그(tags)가 겹치거나
 * 제목·부제의 핵심 키워드가 실제로 겹치는 기사만 점수순으로 최대 limit건 돌려준다.
 * 관련 기사가 1건도 없으면 빈 배열 → 기사 상세에서 관련기사 섹션을 아예 출력하지 않는다.
 */
export function parseTags(raw) {
  return new Set(String(raw ?? '').split(/[,\n#]+/).map((s) => s.trim().toLowerCase()).filter((s) => s.length >= 1));
}

const KW_STOP = new Set(['기자', '뉴스', '포토', '영상', '쇼츠', '칼럼', '기고', '내년', '올해', '오늘', '관련', '대한', '위한', '밝혔다', '말했다', '있다', '한다', '된다', '이다', '그리고', '하지만', '등을', '등이', '에서', '으로', '까지', '부터', '보다', '처럼', '같은', '모든', '다시', '이번', '지난', '오는', '본격', '추진']);

export function articleKeywords(title, subtitle = '') {
  const text = `${title || ''} ${subtitle || ''}`.replace(/\[[^\]]*\]/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ');
  return new Set(text.split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 2 && !KW_STOP.has(w)));
}

// v14.52: 관련기사는 관리자가 기사 작성·수정판에서 직접 붙인 related_ids 만 표시한다(자동 태그·키워드 추출 폐기).
//  · related_ids 가 비어 있으면 빈 배열 → 기사 상세에서 관련기사 박스 자체를 숨긴다.
//  · 지정한 순서 그대로, 삭제·비공개(미공개 엠바고 포함)·자기 자신은 제외한다.
export function parseIdList(raw) {
  const out = [];
  const seen = new Set();
  for (const part of String(raw ?? '').split(/[,\s]+/)) {
    const n = Number(part);
    if (!Number.isInteger(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

export function relatedArticles(db, article, now, limit = 20) {
  const selfId = Number(article && article.id) || 0;
  const ids = parseIdList(article && article.related_ids).filter((id) => id !== selfId).slice(0, Math.max(1, limit));
  if (!ids.length) return [];
  const marks = ids.map(() => '?').join(',');
  const rows = db.prepare(`${BASE_SELECT} WHERE a.id IN (${marks}) AND ${VISIBLE_SQL} AND a.id != ?`).all(...ids, now, selfId);
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  return fillBodyImages(ids.map((id) => byId.get(id)).filter(Boolean));
}

/** v14.52: 관리자 관련기사 찾기 — 제목·ID 로 전체 상태(published/draft/embargo) 기사를 빠르게 검색(최대 limit건). */
export function searchAdminArticles(db, q, { excludeId = null, limit = 20 } = {}) {
  const term = String(q ?? '').trim();
  if (!term) return [];
  const lim = Math.max(1, Math.min(50, Number(limit) || 20));
  const out = [];
  const seen = new Set();
  const add = (rows) => {
    for (const r of rows || []) {
      if (out.length >= lim) break;
      const id = Number(r.id);
      if (seen.has(id)) continue;
      if (excludeId != null && id === Number(excludeId)) continue;
      seen.add(id); out.push(r);
    }
  };
  if (/^\d+$/.test(term)) {
    add([db.prepare(`${BASE_SELECT} WHERE a.id = ?`).get(Number(term))].filter(Boolean));
  }
  if (out.length < lim) {
    const fq = ftsQuery(term);
    if (fq) {
      try {
        add(db.prepare(`${BASE_SELECT} JOIN articles_fts ON articles_fts.rowid = a.id
          WHERE articles_fts MATCH ? ORDER BY ${articleOrder()} LIMIT ?`).all(fq, lim + out.length));
      } catch { /* FTS5 미지원·오류 → LIKE 폴백 */ }
    }
  }
  if (out.length < lim) {
    const pat = likePattern(term);
    add(db.prepare(`${BASE_SELECT} WHERE (a.title LIKE ? ESCAPE '\\' OR a.subtitle LIKE ? ESCAPE '\\')
      ORDER BY ${articleOrder()} LIMIT ?`).all(pat, pat, lim + out.length));
  }
  return fillBodyImages(out);
}

export function activeBanners(db, now) {
  const rows = db.prepare(`SELECT * FROM banners
    WHERE active = 1
      AND (starts_at IS NULL OR starts_at = '' OR starts_at <= ?)
      AND (ends_at IS NULL OR ends_at = '' OR ends_at >= ?)
    ORDER BY sort ASC, id DESC`).all(now, now);
  const byPos = {};
  for (const b of rows) {
    if (!byPos[b.position]) byPos[b.position] = [];
    byPos[b.position].push(b);
  }
  return byPos;
}

export function allBanners(db) {
  return db.prepare('SELECT * FROM banners ORDER BY sort ASC, id DESC').all();
}

/* ---------------------------------- 네티즌 의견 (article_comments) ---------------------------------- */

export function listArticleComments(db, articleId, { limit = 100 } = {}) {
  return db.prepare("SELECT * FROM article_comments WHERE article_id = ? AND status = 'visible' ORDER BY id DESC LIMIT ?").all(articleId, limit);
}

export function countArticleComments(db, articleId) {
  const row = db.prepare("SELECT COUNT(*) AS n FROM article_comments WHERE article_id = ? AND status = 'visible'").get(articleId);
  return row ? Number(row.n || 0) : 0;
}

export function addArticleComment(db, articleId, authorName, content, ipHash, userId = null) {
  const info = db.prepare("INSERT INTO article_comments (article_id, author_name, content, ip_hash, user_id, status, created_at) VALUES (?, ?, ?, ?, ?, 'visible', ?)")
    .run(articleId, authorName, content, ipHash, userId == null ? null : Number(userId), new Date().toISOString());
  return db.prepare('SELECT * FROM article_comments WHERE id = ?').get(Number(info.lastInsertRowid));
}

export function allComments(db, { limit = 300 } = {}) {
  return db.prepare(`SELECT c.*, a.title AS article_title FROM article_comments c LEFT JOIN articles a ON a.id = c.article_id ORDER BY c.id DESC LIMIT ?`).all(limit);
}

export function countAllComments(db) {
  const row = db.prepare('SELECT COUNT(*) AS n FROM article_comments').get();
  return row ? Number(row.n || 0) : 0;
}

export function deleteComment(db, id) {
  const c = db.prepare('SELECT * FROM article_comments WHERE id = ?').get(id);
  if (!c) return null;
  db.prepare('DELETE FROM article_comments WHERE id = ?').run(id);
  return c;
}

export function bannerById(db, id) {
  return db.prepare('SELECT * FROM banners WHERE id = ?').get(id) || null;
}

export function categoryBySlug(db, slug) {
  return db.prepare('SELECT * FROM categories WHERE slug = ?').get(slug) || null;
}

export function categoriesWithCounts(db, now) {
  const cats = listCategories(db);
  const counts = db.prepare(`SELECT id,COUNT(*) n FROM (SELECT a.category_id AS id,a.id article_id FROM articles a WHERE ${VISIBLE_SQL} UNION SELECT a.secondary_category_id AS id,a.id article_id FROM articles a WHERE ${VISIBLE_SQL}) GROUP BY id`).all(now,now);
  const map = new Map(counts.map((r) => [Number(r.id), Number(r.n)]));
  return cats.map((c) => ({ ...c, count: map.get(Number(c.id)) || 0 }));
}

export function listReports(db, { limit = 100 } = {}) {
  return db.prepare('SELECT * FROM reports ORDER BY id DESC LIMIT ?').all(limit);
}

export function reportCounts(db) {
  const row = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS fresh FROM reports").get();
  return { total: Number(row.total || 0), fresh: Number(row.fresh || 0) };
}

export function recentAdminArticles(db,limit=6){return db.prepare(`${BASE_SELECT} ORDER BY a.id DESC LIMIT ?`).all(limit);}
export function adminArticleList(db, { status = '', categoryId = null, q = '', articleType = '', createdFrom = '', createdTo = '', authorUserId = null, limit = 20, offset = 0 } = {}) {
  const where = ['1=1'];
  const params = [];
  // v14.57: 기자(reporter)는 author_user_id 가 정확히 자기 계정인 기사만 목록에 보인다.
  //   author_user_id 가 NULL 인 과거 기사는 기자명·이메일만으로 본인 기사라 추정하지 않는다(관리자 목록 전용).
  if (authorUserId) {
    where.push('a.author_user_id = ?');
    params.push(Number(authorUserId));
  }
  if (status === 'published' || status === 'draft' || status === 'embargo') { where.push('a.status = ?'); params.push(status); }
  if (categoryId != null) { where.push('(a.category_id = ? OR a.secondary_category_id = ?)'); params.push(categoryId,categoryId); }
  // v14.34: 기사 유형 빠른 필터 — 일반(news·미지정 포함) / 포토(photo) / 동영상(video)
  if (articleType === 'news') where.push("(a.article_type IS NULL OR a.article_type = '' OR a.article_type = 'news')");
  else if (articleType === 'photo' || articleType === 'video') { where.push('a.article_type = ?'); params.push(articleType); }
  // v14.34: 등록일 기간 검색 — createdFrom 이상(포함), createdTo 미만(다음 날 0시 KST)
  if (createdFrom) { where.push('a.created_at >= ?'); params.push(createdFrom); }
  if (createdTo) { where.push('a.created_at < ?'); params.push(createdTo); }
  if (q) {
    const pat = likePattern(q);
    where.push("(a.title LIKE ? ESCAPE '\\' OR a.subtitle LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\')");
    params.push(pat, pat, pat);
  }
  const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM articles a WHERE ${where.join(' AND ')}`).get(...params).n);
  const rows = db.prepare(`${BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
  return { rows, total };
}

export function adminStats(db, now) {
  const one = (sql, ...p) => Number(db.prepare(sql).get(...p).n || 0);
  return {
    total: one('SELECT COUNT(*) AS n FROM articles'),
    published: one("SELECT COUNT(*) AS n FROM articles WHERE status = 'published'"),
    draft: one("SELECT COUNT(*) AS n FROM articles WHERE status = 'draft'"),
    embargo: one("SELECT COUNT(*) AS n FROM articles WHERE status = 'embargo' AND (embargo_at IS NULL OR embargo_at > ?)", now),
    embargoReleased: one("SELECT COUNT(*) AS n FROM articles WHERE status = 'embargo' AND embargo_at <= ?", now),
    visible: one(`SELECT COUNT(*) AS n FROM articles a WHERE ${VISIBLE_SQL}`, now),
    bannersOn: one('SELECT COUNT(*) AS n FROM banners WHERE active = 1'),
    banners: one('SELECT COUNT(*) AS n FROM banners'),
    reportsNew: one("SELECT COUNT(*) AS n FROM reports WHERE status = 'new'"),
  };
}

// v14.53: 기자명·기자 이메일 디렉터리 — 관리자 기사 작성판의 기자 선택 드롭다운·자동완성용.
//   users 테이블에 등록된 현직 활성 사용자(기자·관리자) 계정만. 옛 기사(reporter/reporter_email)의
//   과거 바이라인은 넣지 않는다 — 외부 기고자·퇴사자는 아래 직접 입력 칸에 저장값 그대로 보존한다.
//   비활성·삭제·퇴사 플래그 컬럼(active/is_active/deleted/is_deleted/disabled/resigned/status/…_at)이 있으면 제외.
//   이메일은 users.email(또는 email_address·reporter_email) 컬럼이 있을 때만 채운다.
//   정렬(v14.54): reporter(기자) 역할을 맨 위에 두고 그 안에서 id 오름차순(등록 순서) → admin → hq → 그 밖의 역할(각각 id 오름차순).
//     (예: 굿뉴스365 — 송경화 → 송태은 → 김춘수 → 박무숙 → 김두한 → 박희숙 → 굿뉴스365 편집국(admin) → 온조 본사 관리자(hq))
export function activeReporterUsers(db) {
  const out = [];
  let cols;
  try { cols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name)); } catch { return out; }
  const has = (n) => cols.has(n);
  if (!has('username') && !has('display_name')) return out;
  const nameExpr = has('display_name') ? "COALESCE(NULLIF(TRIM(display_name), ''), TRIM(username))" : 'TRIM(username)';
  const emailCol = ['email', 'email_address', 'reporter_email'].find((c) => has(c)) || '';
  const emailExpr = emailCol ? `COALESCE(TRIM(${emailCol}), '')` : "''";
  const roleExpr = has('role') ? "COALESCE(TRIM(role), '')" : "''";
  const where = [];
  for (const c of ['active', 'is_active']) if (has(c)) where.push(`COALESCE(${c}, 1) IN (1, '1', 'true', 't', 'y', 'Y', 'TRUE')`);
  for (const c of ['deleted', 'is_deleted', 'disabled', 'is_disabled', 'resigned']) if (has(c)) where.push(`COALESCE(${c}, 0) IN (0, '0', 'false', 'f', 'n', 'N', 'FALSE', '')`);
  for (const c of ['deleted_at', 'resigned_at', 'disabled_at', 'left_at']) if (has(c)) where.push(`(${c} IS NULL OR TRIM(${c}) = '')`);
  if (has('status')) where.push("LOWER(COALESCE(status, '')) NOT IN ('inactive', 'disabled', 'deleted', 'resigned', 'left', 'retired')");
  // v14.55: 기자 선택 드롭다운에는 고객사 현직 reporter(id 오름차순) → 고객사 admin 만.
  //        일반독자(reader)와 온조 본사(hq) 계정은 절대 포함하지 않는다.
  if (has('role')) where.push("LOWER(TRIM(COALESCE(role, ''))) IN ('reporter', 'admin')");
  let rows = [];
  try {
    const rankExpr = has('role') ? "CASE LOWER(TRIM(COALESCE(role, ''))) WHEN 'reporter' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END" : '1';
    rows = db.prepare(`SELECT ${nameExpr} AS name, ${emailExpr} AS email, ${roleExpr} AS role FROM users${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY ${rankExpr}, id ASC`).all();
  } catch { return out; }
  const seen = new Map();
  for (const r of rows) {
    const name = String(r.name ?? '').trim();
    if (!name) continue;
    const email = String(r.email ?? '').trim();
    if (seen.has(name)) {
      const cur = seen.get(name);
      if (!cur.email && email) cur.email = email;
      continue;
    }
    const item = { name, email, role: String(r.role ?? '').trim(), source: 'user' };
    seen.set(name, item); out.push(item);
  }
  return out;
}

// v14.56: 현직 기자·관리자 계정 동기화 API(GET /api/onjo/reporters) 용 — id 포함, 같은 이름의 계정도 각각 포함한다.
//   · 역할은 reporter / admin 만 (일반독자 reader · 온조 본사 hq 절대 제외), 비활성·삭제·퇴사 계정 제외.
//   · 정렬: reporter(id 오름차순) → admin(id 오름차순)
//   · 비밀번호 해시·세션·권한 내부 값은 넣지 않는다(id·이름·이메일·역할만).
export function activeReporterAccounts(db) {
  const out = [];
  let cols;
  try { cols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name)); } catch { return out; }
  const has = (n) => cols.has(n);
  if (!has('username') && !has('display_name')) return out;
  if (!has('role')) return out;
  const nameExpr = has('display_name') ? "COALESCE(NULLIF(TRIM(display_name), ''), TRIM(username))" : 'TRIM(username)';
  const emailCol = ['email', 'email_address', 'reporter_email'].find((c) => has(c)) || '';
  const emailExpr = emailCol ? `COALESCE(TRIM(${emailCol}), '')` : "''";
  const roleExpr = "LOWER(TRIM(COALESCE(role, '')))";
  const where = [];
  for (const c of ['active', 'is_active']) if (has(c)) where.push(`COALESCE(${c}, 1) IN (1, '1', 'true', 't', 'y', 'Y', 'TRUE')`);
  for (const c of ['deleted', 'is_deleted', 'disabled', 'is_disabled', 'resigned']) if (has(c)) where.push(`COALESCE(${c}, 0) IN (0, '0', 'false', 'f', 'n', 'N', 'FALSE', '')`);
  for (const c of ['deleted_at', 'resigned_at', 'disabled_at', 'left_at']) if (has(c)) where.push(`(${c} IS NULL OR TRIM(${c}) = '')`);
  if (has('status')) where.push("LOWER(COALESCE(status, '')) NOT IN ('inactive', 'disabled', 'deleted', 'resigned', 'left', 'retired')");
  where.push("LOWER(TRIM(COALESCE(role, ''))) IN ('reporter', 'admin')");
  try {
    const rows = db.prepare(`SELECT id, ${nameExpr} AS name, ${emailExpr} AS email, ${roleExpr} AS role FROM users WHERE ${where.join(' AND ')} ORDER BY CASE ${roleExpr} WHEN 'reporter' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, id ASC`).all();
    for (const r of rows) {
      out.push({ id: Number(r.id), name: String(r.name ?? '').trim(), email: String(r.email ?? '').trim(), role: String(r.role ?? '').trim() });
    }
  } catch { return out; }
  return out;
}

export function reporterDirectory(db) {
  return activeReporterUsers(db);
}

// v14.58: 온조 API 가 author_user_id(기자 고유 ID)를 직접 지정할 때의 검증 — 활성 reporter/admin 계정만 허용한다.
//   · 양의 정수(10진수 문자열/숫자)만 인정 · reader · hq · 비활성 · 미존재 ID → null.
export function findActiveAuthorAccount(db, raw) {
  const s = String(raw ?? '').trim();
  if (!/^[1-9]\d{0,15}$/.test(s)) return null;
  const id = Number(s);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const found = activeReporterAccounts(db).find((a) => Number(a.id) === id);
  return found || null;
}

// v14.57: 온조 API 로 새 기사가 들어올 때 작성자 계정(author_user_id)을 확정하는 유일 매칭.
//   · 활성 reporter/admin 계정 중 이름(display_name)과 이메일이 **둘 다 정확히 같은** 계정이 단 1명일 때만 그 id 를 돌려준다.
//   · 공용 이메일을 여러 계정이 함께 쓰더라도 이름이 다르면 각각 1명으로 확인된다.
//   · 이름·이메일이 비었거나, 같은 이름+이메일 계정이 2명 이상이거나, 맞는 계정이 없으면 null(→ author_user_id NULL · 관리자 편집 전용).
export function resolveUniqueAuthorUserId(db, name, email) {
  const n = String(name || '').trim();
  const em = String(email || '').trim().toLowerCase();
  if (!n || !em) return null;
  const matched = activeReporterAccounts(db).filter((a) => String(a.name || '').trim() === n && String(a.email || '').trim().toLowerCase() === em);
  return matched.length === 1 ? Number(matched[0].id) || null : null;
}

export function reporterNameOptions(db) {
  return activeReporterUsers(db).map((u) => u.name);
}
