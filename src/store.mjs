// Read queries shared by reader routes, admin pages and the Onjo API.

import { EFFECTIVE_TIME_SQL, VISIBLE_SQL, listCategories } from './db.mjs';

const BASE_SELECT = `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.parent_id AS category_parent_id,
  cp.name AS parent_category_name, cp.slug AS parent_category_slug, ${EFFECTIVE_TIME_SQL} AS effective_at
  FROM articles a LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories cp ON cp.id = c.parent_id`;

function articleOrder(prefix = 'a') {
  return `COALESCE(CASE WHEN ${prefix}.status = 'embargo' THEN ${prefix}.embargo_at ELSE ${prefix}.published_at END, ${prefix}.published_at, ${prefix}.created_at) DESC, ${prefix}.id DESC`;
}

function likePattern(q) {
  return `%${String(q).replace(/[\\%_]/g, '\\$&')}%`;
}

export function visibleArticles(db, now, { limit = 60, offset = 0, categoryId = null, categoryIds = null, articleType = null, excludeId = null, mainPhoto = false, mainVideo = false } = {}) {
  const where = [VISIBLE_SQL];
  const params = [now];
  if (categoryId != null) { where.push('a.category_id = ?'); params.push(categoryId); }
  if (Array.isArray(categoryIds) && categoryIds.length) {
    where.push(`a.category_id IN (${categoryIds.map(() => '?').join(',')})`);
    params.push(...categoryIds);
  }
  if (articleType) { where.push('a.article_type = ?'); params.push(articleType); }
  if (excludeId != null) { where.push('a.id != ?'); params.push(excludeId); }
  // v14.14: 관리자 ‘노출 위치’에서 포토·영상 각각 체크한 기사(is_main_photo · is_main_video)
  if (mainPhoto) where.push('a.is_main_photo = 1');
  if (mainVideo) where.push('a.is_main_video = 1');
  params.push(limit, offset);
  return db.prepare(`${BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(...params);
}

export function countVisible(db, now, { categoryId = null, categoryIds = null, articleType = null } = {}) {
  // 아카이브(28만 건+)에서도 빠르게: OR 조건 대신 'published' 와 '공개된 embargo' 를 나눠 세면
  // (status, category_id) 인덱스를 그대로 탄다(COVERING INDEX).
  const where = [];
  const params = [];
  if (categoryId != null) { where.push('category_id = ?'); params.push(categoryId); }
  if (Array.isArray(categoryIds) && categoryIds.length) {
    where.push(`category_id IN (${categoryIds.map(() => '?').join(',')})`);
    params.push(...categoryIds);
  }
  if (articleType) { where.push('article_type = ?'); params.push(articleType); }
  const extra = where.length ? ` AND ${where.join(' AND ')}` : '';
  const pub = db.prepare(`SELECT COUNT(*) AS n FROM articles WHERE status = 'published'${extra}`).get(...params);
  // 공개된 엠바고는 행이 드물다 — (status) 인덱스로 status='embargo' 행만 읽어 JS에서 시각·분류를 거른다.
  let embCount = 0;
  try {
    const embRows = db.prepare("SELECT embargo_at, category_id, article_type FROM articles WHERE status = 'embargo'").all();
    for (const r of embRows) {
      if (!r.embargo_at || r.embargo_at > now) continue;
      if (categoryId != null && Number(r.category_id) !== Number(categoryId)) continue;
      if (Array.isArray(categoryIds) && categoryIds.length && !categoryIds.some((id) => Number(id) === Number(r.category_id))) continue;
      if (articleType && r.article_type !== articleType) continue;
      embCount += 1;
    }
  } catch { /* ignore */ }
  return Number(pub ? pub.n : 0) + embCount;
}

// v14.14: 메인 ‘영상’·‘포토’ 템플릿 목록 — 지정 범위(영상 카테고리 또는 article_type) 기사에
// 관리자 ‘노출 위치’에서 체크한 기사(flag=1)를 더하고, 체크한 기사를 맨 위에(우선 노출) 정렬한다.
export function mediaArticles(db, now, { flag = 'is_main_video', articleType = null, categoryIds = null, limit = 12, offset = 0, excludeId = null } = {}) {
  const flagCol = flag === 'is_main_photo' ? 'is_main_photo' : 'is_main_video';
  const cols = `a.*, c.name AS category_name, c.slug AS category_slug, c.parent_id AS category_parent_id,
    cp.name AS parent_category_name, cp.slug AS parent_category_slug, ${EFFECTIVE_TIME_SQL} AS effective_at`;
  const joins = 'FROM articles a LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories cp ON cp.id = c.parent_id';
  const exclude = excludeId != null ? ' AND a.id != ?' : '';
  const exParams = excludeId != null ? [excludeId] : [];
  let scopeSql = '';
  let scopeParams = [];
  if (Array.isArray(categoryIds) && categoryIds.length) {
    scopeSql = `a.category_id IN (${categoryIds.map(() => '?').join(',')})`;
    scopeParams = [...categoryIds];
  } else if (articleType) {
    scopeSql = 'a.article_type = ?';
    scopeParams = [articleType];
  }
  const parts = [`SELECT ${cols}, 1 AS main_rank ${joins} WHERE ${VISIBLE_SQL} AND a.${flagCol} = 1${exclude}`];
  const params = [now, ...exParams];
  if (scopeSql) {
    parts.push(`SELECT ${cols}, 0 AS main_rank ${joins} WHERE ${VISIBLE_SQL} AND ${scopeSql} AND a.${flagCol} = 0${exclude}`);
    params.push(now, ...scopeParams, ...exParams);
  }
  params.push(limit, offset);
  return db.prepare(`SELECT * FROM (${parts.join(' UNION ALL ')}) ORDER BY main_rank DESC, effective_at DESC, id DESC LIMIT ? OFFSET ?`).all(...params);
}

/** v14.14: mediaArticles 와 같은 범위의 공개 기사 수 (published + 공개된 embargo). */
export function countMediaArticles(db, now, { flag = 'is_main_video', articleType = null, categoryIds = null } = {}) {
  const flagName = flag === 'is_main_photo' ? 'is_main_photo' : 'is_main_video';
  const hasCats = Array.isArray(categoryIds) && categoryIds.length;
  let scopeSql = '';
  let scopeParams = [];
  if (hasCats) {
    scopeSql = `category_id IN (${categoryIds.map(() => '?').join(',')})`;
    scopeParams = [...categoryIds];
  } else if (articleType) {
    scopeSql = 'article_type = ?';
    scopeParams = [articleType];
  }
  const countOne = (where, params) => Number(db.prepare(`SELECT COUNT(*) AS n FROM articles WHERE status = 'published' AND ${where}`).get(...params).n || 0);
  let n = countOne(`${flagName} = 1`, []);
  if (scopeSql) n += countOne(`${scopeSql} AND ${flagName} = 0`, scopeParams);
  try {
    const rows = db.prepare(`SELECT embargo_at, category_id, article_type, ${flagName} AS f FROM articles WHERE status = 'embargo'`).all();
    for (const r of rows) {
      if (!r.embargo_at || r.embargo_at > now) continue;
      const inScope = hasCats ? categoryIds.some((id) => Number(id) === Number(r.category_id)) : (articleType ? r.article_type === articleType : false);
      if (Number(r.f) === 1 || inScope) n += 1;
    }
  } catch { /* ignore */ }
  return n;
}

export function getVisibleArticle(db, id, now) {
  return db.prepare(`${BASE_SELECT} WHERE a.id = ? AND ${VISIBLE_SQL}`).get(id, now) || null;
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

export function breakingItems(db, now, limit = 6) {
  return db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} ORDER BY a.is_breaking DESC, ${articleOrder()} LIMIT ?`).all(now, limit);
}

/**
 * 헤드라인 톱기사 묶음 — `헤드라인 톱기사`(is_top)가 여러 개면 최신 발행순으로 1위·2위·3위…로 배치된다.
 * (새 톱기사를 체크하면 기존 톱기사가 최신순으로 뒤로 밀려 내려온다.) 부족하면 최신 기사로 채운다.
 */
export function headlineStories(db, now, limit = 4) {
  const out = db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND a.is_top = 1 ORDER BY ${articleOrder()} LIMIT ?`).all(now, limit);
  if (out.length >= limit) return out;
  const seen = new Set(out.map((a) => a.id));
  const fill = db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} ORDER BY ${articleOrder()} LIMIT ?`).all(now, limit + out.length);
  for (const a of fill) {
    if (out.length >= limit) break;
    if (!seen.has(a.id)) { out.push(a); seen.add(a.id); }
  }
  return out;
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
      return db.prepare(`${BASE_SELECT} JOIN articles_fts ON articles_fts.rowid = a.id
        WHERE ${VISIBLE_SQL} AND articles_fts MATCH ?
        ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(now, fq, limit, offset);
    } catch { /* FTS5 미지원·오류 → LIKE 폴백 */ }
  }
  const pat = likePattern(q);
  return db.prepare(`${BASE_SELECT}
    WHERE ${VISIBLE_SQL} AND (a.title LIKE ? ESCAPE '\\' OR a.subtitle LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\' OR a.reporter LIKE ? ESCAPE '\\')
    ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(now, pat, pat, pat, pat, limit, offset);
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

export function relatedArticles(db, article, now, limit = 4) {
  const tags = parseTags(article.tags);
  const kw = articleKeywords(article.title, article.subtitle);
  const pool = db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND a.id != ? ORDER BY ${articleOrder()} LIMIT 150`).all(now, article.id);
  const scored = [];
  for (const a of pool) {
    const at = parseTags(a.tags);
    let tagHit = 0;
    for (const t of tags) if (at.has(t)) tagHit += 1;
    const akw = articleKeywords(a.title, a.subtitle);
    let kwHit = 0;
    for (const w of akw) if (kw.has(w)) kwHit += 1;
    if (tagHit === 0 && kwHit === 0) continue;
    const sameCat = article.category_id && a.category_id && Number(a.category_id) === Number(article.category_id) ? 0.25 : 0;
    scored.push({ a, score: tagHit * 3 + kwHit + sameCat });
  }
  scored.sort((x, y) => y.score - x.score || (Date.parse(y.a.effective_at || 0) || 0) - (Date.parse(x.a.effective_at || 0) || 0));
  return scored.slice(0, limit).map((s) => s.a);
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

export function addArticleComment(db, articleId, authorName, content, ipHash) {
  const info = db.prepare("INSERT INTO article_comments (article_id, author_name, content, ip_hash, status, created_at) VALUES (?, ?, ?, ?, 'visible', ?)")
    .run(articleId, authorName, content, ipHash, new Date().toISOString());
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
  const counts = db.prepare(`SELECT a.category_id AS id, COUNT(*) AS n FROM articles a WHERE ${VISIBLE_SQL} GROUP BY a.category_id`).all(now);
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

export function adminArticleList(db, { status = '', categoryId = null, q = '', limit = 20, offset = 0 } = {}) {
  const where = ['1=1'];
  const params = [];
  if (status === 'published' || status === 'draft' || status === 'embargo') { where.push('a.status = ?'); params.push(status); }
  if (categoryId != null) { where.push('a.category_id = ?'); params.push(categoryId); }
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

// 기사 편집기 ‘기자명’ 자동완성 후보: 등록된 사용자(users) 이름 + 기존 기사(articles)에 쓰인 기자명(중복 제거).
// 사용자 계정 이름이 먼저, 그다음 최근·자주 쓰인 기자명 순.
export function reporterNameOptions(db) {
  const out = [];
  const seen = new Set();
  const push = (v) => {
    const name = String(v ?? '').trim();
    if (!name || seen.has(name)) return;
    seen.add(name);
    out.push(name);
  };
  for (const u of db.prepare('SELECT display_name, username FROM users ORDER BY id').all()) {
    push(u.display_name || u.username);
  }
  const rows = db.prepare("SELECT reporter, COUNT(*) AS n, MAX(id) AS last FROM articles WHERE TRIM(reporter) != '' GROUP BY reporter ORDER BY n DESC, last DESC").all();
  for (const r of rows) push(r.reporter);
  return out;
}
