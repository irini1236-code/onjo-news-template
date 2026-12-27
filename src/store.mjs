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

export function visibleArticles(db, now, { limit = 60, offset = 0, categoryId = null, categoryIds = null, articleType = null, excludeId = null } = {}) {
  const where = [VISIBLE_SQL];
  const params = [now];
  if (categoryId != null) { where.push('a.category_id = ?'); params.push(categoryId); }
  if (Array.isArray(categoryIds) && categoryIds.length) {
    where.push(`a.category_id IN (${categoryIds.map(() => '?').join(',')})`);
    params.push(...categoryIds);
  }
  if (articleType) { where.push('a.article_type = ?'); params.push(articleType); }
  if (excludeId != null) { where.push('a.id != ?'); params.push(excludeId); }
  params.push(limit, offset);
  return db.prepare(`${BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(...params);
}

export function countVisible(db, now, { categoryId = null, categoryIds = null, articleType = null } = {}) {
  const where = [VISIBLE_SQL];
  const params = [now];
  if (categoryId != null) { where.push('a.category_id = ?'); params.push(categoryId); }
  if (Array.isArray(categoryIds) && categoryIds.length) {
    where.push(`a.category_id IN (${categoryIds.map(() => '?').join(',')})`);
    params.push(...categoryIds);
  }
  if (articleType) { where.push('a.article_type = ?'); params.push(articleType); }
  const row = db.prepare(`SELECT COUNT(*) AS n FROM articles a WHERE ${where.join(' AND ')}`).get(...params);
  return row ? Number(row.n) : 0;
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

export function ranking(db, now, limit = 7) {
  return db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} ORDER BY a.views DESC, ${articleOrder()} LIMIT ?`).all(now, limit);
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
  const pat = likePattern(q);
  return db.prepare(`${BASE_SELECT}
    WHERE ${VISIBLE_SQL} AND (a.title LIKE ? ESCAPE '\\' OR a.subtitle LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\' OR a.reporter LIKE ? ESCAPE '\\')
    ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(now, pat, pat, pat, pat, limit, offset);
}

export function countSearch(db, q, now) {
  const pat = likePattern(q);
  const row = db.prepare(`SELECT COUNT(*) AS n FROM articles a
    WHERE ${VISIBLE_SQL} AND (a.title LIKE ? ESCAPE '\\' OR a.subtitle LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\' OR a.reporter LIKE ? ESCAPE '\\')`)
    .get(now, pat, pat, pat, pat);
  return row ? Number(row.n) : 0;
}

export function relatedArticles(db, article, now, limit = 3) {
  const same = article.category_id
    ? db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND a.id != ? AND a.category_id = ? ORDER BY ${articleOrder()} LIMIT ?`).all(now, article.id, article.category_id, limit)
    : [];
  if (same.length >= limit) return same;
  const fill = db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND a.id != ? ORDER BY ${articleOrder()} LIMIT ?`).all(now, article.id, limit + same.length);
  const seen = new Set(same.map((a) => a.id));
  const out = [...same];
  for (const a of fill) {
    if (out.length >= limit) break;
    if (!seen.has(a.id)) { out.push(a); seen.add(a.id); }
  }
  return out;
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
