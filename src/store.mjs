// Read queries shared by reader routes, admin pages and the Onjo API.

import { EFFECTIVE_TIME_SQL, VISIBLE_SQL, listCategories } from './db.mjs';
import { firstBodyImage } from './util.mjs';
import { mediaCacheGet, mediaCacheSet, clearMediaCache, mediaCacheStats, mediaCacheTtl, setMediaCacheTtl, resetMediaCache } from './media-cache.mjs';
import { drawerReady, drawerMediaEntries } from './media-drawer.mjs';

// v15.14: 영상·포토 캐시 통계/제어 재수출 — 라우터·테스트가 media-cache 를 직접 import 하지 않아도 되게.
export { clearMediaCache, mediaCacheStats, mediaCacheTtl, setMediaCacheTtl, resetMediaCache };

function baseSelectSql(hint = '') {
  return `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.parent_id AS category_parent_id,
  cp.name AS parent_category_name, cp.slug AS parent_category_slug, sc.name AS secondary_category_name, sc.slug AS secondary_category_slug, ${EFFECTIVE_TIME_SQL} AS effective_at
  FROM articles a${hint ? ` INDEXED BY ${hint}` : ''} LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories cp ON cp.id = c.parent_id LEFT JOIN categories sc ON sc.id=a.secondary_category_id`;
}
const BASE_SELECT = baseSelectSql();

// v15.22: 홈 콜드 6.89초(15초 타임아웃)의 근본 원인 — 공개 기사 정렬 `ORDER BY COALESCE(CASE ...)` 이
//   idx_articles_status(status, published_at) 를 쓰지 못해 280,595건을 매 쿼리 TEMP B-TREE 로 통째 정렬했다.
//   공개 기사는 ① published_at 있는 published ② published_at 없는 published ③ 해제된 embargo 세 갈래뿐이므로,
//   갈래마다 idx_articles_status 를 순서대로 LIMIT 만큼만 읽고 JS 에서 같은 기준(effective_at DESC, id DESC)으로 합친다(기존 SQL 과 결과 100% 동일).
//   카테고리 필터는 후보 수(인덱스만으로 세는 값, 최대 1501)가 적으면 idx_articles_category/idx_articles_secondary_category 로 후보만 읽어 정렬하고,
//   많으면(또는 필터 없음) 위 세 갈래 순서 스캔을 쓴다.
const VISIBLE_CATEGORY_SMALL_MAX = 1500;
// v15.22: 페이지 offset 이 깊으면(카테고리 안에서 뒤쪽 페이지) 순서 스캔이 아카이브 전체를 훑게 되므로 후보 수 3만 이하까지 후보 인덱스 경로를 쓴다.
const VISIBLE_CATEGORY_DEEP_MAX = 30000;
function useCategoryCandidatePath(db, n, offset, limit = 60) {
  if (n <= VISIBLE_CATEGORY_SMALL_MAX) return true;
  if (!(Number(offset) > 0) || n > VISIBLE_CATEGORY_DEEP_MAX || !Number.isFinite(n)) return false;
  // 깊은 offset: 순서 스캔이 훑을 행 수(≈ (offset+limit)·전체/후보수)보다 후보 수가 적을 때만 후보 인덱스 경로.
  try {
    const m = db.prepare('SELECT MAX(id) AS m FROM articles').get();
    const maxId = Number(m && m.m) || 0;
    if (maxId > 0 && n * n <= (Number(offset) + Number(limit)) * maxId) return true;
  } catch { /* ignore */ }
  return false;
}

function compareEffectiveDesc(a, b) {
  const ta = String(a.effective_at || '');
  const tb = String(b.effective_at || '');
  if (ta !== tb) return ta < tb ? 1 : -1;
  return Number(b.id) - Number(a.id);
}

function pickOrderedEntries(lists, limit, offset) {
  const seen = new Set();
  const merged = [];
  for (const rows of lists) {
    for (const r of rows || []) {
      const id = Number(r.id);
      if (seen.has(id)) continue;
      seen.add(id);
      merged.push({ id, effective_at: String(r.effective_at || '') });
    }
  }
  merged.sort(compareEffectiveDesc);
  const off = Math.max(0, Math.floor(Number(offset) || 0));
  const lim = Math.max(0, Math.floor(Number(limit) || 0));
  return merged.slice(off, off + lim).map((e) => e.id);
}

// 선택된 순서(id 배열)대로 본문 행을 한 번씩만 읽는다(깊은 페이지에서도 조인·정렬을 반복하지 않는다).
function fetchVisibleRowsByIds(db, makeSelect, ids) {
  if (!ids.length) return [];
  const marks = ids.map(() => '?').join(',');
  const rows = db.prepare(`${makeSelect('')} WHERE a.id IN (${marks})`).all(...ids);
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  return ids.map((id) => byId.get(Number(id))).filter(Boolean);
}

function selectVisibleByBranches(db, now, makeSelect, { extraWhere = [], extraParams = [], limit = 60, offset = 0 } = {}) {
  const cap = Math.max(1, Math.floor(Number(limit) || 0) + Math.max(0, Math.floor(Number(offset) || 0)));
  const extra = extraWhere.length ? ` AND ${extraWhere.join(' AND ')}` : '';
  // 1단계: 조인 없이 정렬 인덱스(idx_articles_status)만으로 id + 정렬시각 만 읽는다(깊은 offset 도 조인 없이).
  const idA = db.prepare(`SELECT a.id AS id, a.published_at AS effective_at FROM articles a INDEXED BY idx_articles_status WHERE a.status = 'published' AND a.published_at IS NOT NULL${extra} ORDER BY a.published_at DESC, a.id DESC LIMIT ?`).all(...extraParams, cap);
  const idB = db.prepare(`SELECT a.id AS id, a.created_at AS effective_at FROM articles a INDEXED BY idx_articles_status WHERE a.status = 'published' AND a.published_at IS NULL${extra} ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(...extraParams, cap);
  const idC = db.prepare(`SELECT a.id AS id, a.embargo_at AS effective_at FROM articles a INDEXED BY idx_articles_status WHERE a.status = 'embargo' AND a.embargo_at IS NOT NULL AND a.embargo_at <= ?${extra} ORDER BY a.embargo_at DESC, a.id DESC LIMIT ?`).all(now, ...extraParams, cap);
  const ids = pickOrderedEntries([idA, idB, idC], limit, offset);
  return fetchVisibleRowsByIds(db, makeSelect, ids);
}

function countCategoryCandidates(db, cats, cap = VISIBLE_CATEGORY_SMALL_MAX) {
  const marks = cats.map(() => '?').join(',');
  const lim = Math.max(1, Math.min(Number(cap) || VISIBLE_CATEGORY_SMALL_MAX, VISIBLE_CATEGORY_DEEP_MAX));
  const probe = (idx, col) => Number(db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM articles INDEXED BY ${idx} WHERE ${col} IN (${marks}) LIMIT ?)`).get(...cats, lim + 1).n) || 0;
  try {
    const a = probe('idx_articles_category', 'category_id');
    if (a > lim) return a;
    return a + probe('idx_articles_secondary_category', 'secondary_category_id');
  } catch { return Infinity; }
}

function selectVisibleByCategoryIndex(db, now, cats, makeSelect, { extraWhere = [], extraParams = [], limit = 60, offset = 0 } = {}) {
  const cap = Math.max(1, Math.floor(Number(limit) || 0) + Math.max(0, Math.floor(Number(offset) || 0)));
  const marks = cats.map(() => '?').join(',');
  const extra = extraWhere.length ? ` AND ${extraWhere.join(' AND ')}` : '';
  // 1단계: 후보 카테고리 인덱스로 id + 정렬시각만 읽어 정렬(조인 없음).
  const id1 = db.prepare(`SELECT a.id AS id, ${EFFECTIVE_TIME_SQL} AS effective_at FROM articles a INDEXED BY idx_articles_category WHERE a.category_id IN (${marks}) AND ${VISIBLE_SQL}${extra} ORDER BY ${EFFECTIVE_TIME_SQL} DESC, a.id DESC LIMIT ?`).all(...cats, now, ...extraParams, cap);
  const id2 = db.prepare(`SELECT a.id AS id, ${EFFECTIVE_TIME_SQL} AS effective_at FROM articles a INDEXED BY idx_articles_secondary_category WHERE a.secondary_category_id IN (${marks}) AND (a.category_id IS NULL OR a.category_id NOT IN (${marks})) AND ${VISIBLE_SQL}${extra} ORDER BY ${EFFECTIVE_TIME_SQL} DESC, a.id DESC LIMIT ?`).all(...cats, ...cats, now, ...extraParams, cap);
  const ids = pickOrderedEntries([id1, id2], limit, offset);
  return fetchVisibleRowsByIds(db, makeSelect, ids);
}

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

// v14.81 (12-31 P0 장애): 짧은 검색어(3글자 미만 토큰)의 LIKE 폴백은 28만 건 전체를 훑지 않는다.
//   `body LIKE '%…%'` 전수 스캔이 동기 SQLite 로 이벤트 루프를 통째로 얼려, 컨테이너 재시작 직후
//   /search 1건이 서버 전체를 167초 멈추게 했다(2.4GB DB cold 읽기).
//   → 제목·부제·본문·기자명을 최근 SHORT_SEARCH_WINDOW 건(id 기준) 안에서만 찾는다. 3글자 이상은 기존 FTS5(trigram).
export const SHORT_SEARCH_WINDOW = 5000;
function shortSearchSql() {
  return "(a.title LIKE ? ESCAPE '\\' OR a.subtitle LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\' OR a.reporter LIKE ? ESCAPE '\\') AND a.id > (SELECT COALESCE(MAX(id), 0) - ? FROM articles)";
}

export function visibleArticles(db, now, { limit = 60, offset = 0, categoryId = null, categoryIds = null, articleType = null, excludeId = null, mainPhoto = false, mainVideo = false } = {}) {
  const extraWhere = [];
  const extraParams = [];
  let cats = null;
  let bothCats = false;
  if (categoryId != null) cats = [Number(categoryId)];
  if (Array.isArray(categoryIds) && categoryIds.length) {
    const ids = categoryIds.map(Number);
    if (cats) bothCats = true; else cats = ids;
  }
  if (articleType) { extraWhere.push('a.article_type = ?'); extraParams.push(articleType); }
  if (excludeId != null) { extraWhere.push('a.id != ?'); extraParams.push(excludeId); }
  // v14.14: 관리자 ‘노출 위치’에서 포토·영상 각각 체크한 기사(is_main_photo · is_main_video)
  if (mainPhoto) extraWhere.push('a.is_main_photo = 1');
  if (mainVideo) extraWhere.push('a.is_main_video = 1');
  if (bothCats) {
    // categoryId 와 categoryIds 가 함께 온 드문 경우 — 기존 조건(AND) 그대로.
    const where = [VISIBLE_SQL, '(a.category_id = ? OR a.secondary_category_id = ?)', `(a.category_id IN (${categoryIds.map(() => '?').join(',')}) OR a.secondary_category_id IN (${categoryIds.map(() => '?').join(',')}))`, ...extraWhere];
    const params = [now, categoryId, categoryId, ...categoryIds.map(Number), ...categoryIds.map(Number), ...extraParams, limit, offset];
    return fillBodyImages(db.prepare(`${BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(...params));
  }
  const opts = { extraWhere, extraParams, limit, offset };
  if (cats) {
    if (useCategoryCandidatePath(db, countCategoryCandidates(db, cats, offset > 0 ? VISIBLE_CATEGORY_DEEP_MAX : VISIBLE_CATEGORY_SMALL_MAX), offset, limit)) {
      return fillBodyImages(selectVisibleByCategoryIndex(db, now, cats, (h) => baseSelectSql(h), opts));
    }
    if (categoryId != null) {
      extraWhere.unshift('(a.category_id = ? OR a.secondary_category_id = ?)');
      extraParams.unshift(categoryId, categoryId);
    } else {
      extraWhere.unshift(`(a.category_id IN (${categoryIds.map(() => '?').join(',')}) OR a.secondary_category_id IN (${categoryIds.map(() => '?').join(',')}))`);
      extraParams.unshift(...categoryIds.map(Number), ...categoryIds.map(Number));
    }
  }
  return fillBodyImages(selectVisibleByBranches(db, now, (h) => baseSelectSql(h), opts));
}

// v14.81: 사이트맵 전용 경량 조회 — 본문(body)을 읽지 않는다.
//   40,000건 청크가 SELECT a.* 로 본문까지 메모리에 올려 1GB·2초 블로킹을 만들었다.
export function sitemapArticles(db, now, { limit = 1000, offset = 0 } = {}) {
  // v15.22: 40,000건 청크가 28만 건을 TEMP B-TREE 로 정렬하던 것을(실측 16초 이벤트 루프 블로킹)
  //   idx_articles_status 순서 스캔(커버링, id+정렬시각) → 해당 구간만 본문 없는 경량 컬럼으로 읽도록 바꿨다.
  const cap = Math.max(1, Math.floor(Number(limit) || 0) + Math.max(0, Math.floor(Number(offset) || 0)));
  const idA = db.prepare(`SELECT a.id AS id, a.published_at AS effective_at FROM articles a INDEXED BY idx_articles_status WHERE a.status = 'published' AND a.published_at IS NOT NULL ORDER BY a.published_at DESC, a.id DESC LIMIT ?`).all(cap);
  const idB = db.prepare(`SELECT a.id AS id, a.created_at AS effective_at FROM articles a INDEXED BY idx_articles_status WHERE a.status = 'published' AND a.published_at IS NULL ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(cap);
  const idC = db.prepare(`SELECT a.id AS id, a.embargo_at AS effective_at FROM articles a INDEXED BY idx_articles_status WHERE a.status = 'embargo' AND a.embargo_at IS NOT NULL AND a.embargo_at <= ? ORDER BY a.embargo_at DESC, a.id DESC LIMIT ?`).all(now, cap);
  const ids = pickOrderedEntries([idA, idB, idC], limit, offset);
  if (!ids.length) return [];
  let catNames = null;
  try { catNames = new Map(listCategories(db).map((c) => [Number(c.id), c.name])); } catch { catNames = null; }
  const byId = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const marks = chunk.map(() => '?').join(',');
    const rows = db.prepare(`SELECT a.id, a.title, a.image, a.status, a.embargo_at, a.published_at, a.created_at, a.updated_at, a.category_id,
        ${EFFECTIVE_TIME_SQL} AS effective_at
      FROM articles a WHERE a.id IN (${marks})`).all(...chunk);
    for (const r of rows) {
      r.category_name = catNames ? (catNames.get(Number(r.category_id)) ?? null) : null;
      delete r.category_id;
      byId.set(Number(r.id), r);
    }
  }
  return ids.map((id) => byId.get(Number(id))).filter(Boolean);
}

// v14.71: 서브면 목록(전체기사·카테고리·지역 보도자료·검색) 카드 전용 조회 — 28만 건 아카이브에서도 가볍게.
//  · 카드에 필요한 컬럼만 고르고 본문은 앞 900자(substr)만 읽는다(전체 본문 로드 안 함).
//  · 조건·정렬·인덱스 사용은 visibleArticles 와 같고, 홈·API·관리자는 기존 visibleArticles 를 그대로 쓴다.
function listSelectSql(hint = '') {
  return `SELECT a.id, a.title, a.subtitle, substr(a.body, 1, 900) AS body, a.image, a.image_caption, a.image_alt,
  CASE WHEN instr(lower(a.body), '<img') > 0 THEN substr(a.body, instr(lower(a.body), '<img'), 1200) ELSE '' END AS body_img_tag,
  a.article_type, a.video_url, a.video_orientation, a.status, a.embargo_at, a.published_at, a.created_at,
  c.name AS category_name, c.slug AS category_slug, c.parent_id AS category_parent_id,
  cp.name AS parent_category_name, cp.slug AS parent_category_slug, sc.name AS secondary_category_name, sc.slug AS secondary_category_slug,
  ${EFFECTIVE_TIME_SQL} AS effective_at
  FROM articles a${hint ? ` INDEXED BY ${hint}` : ''} LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories cp ON cp.id = c.parent_id LEFT JOIN categories sc ON sc.id=a.secondary_category_id`;
}
const LIST_SELECT = listSelectSql();

// v14.72: 목록 전용 행의 첫 사진 폴백(지니 12:02 리뷰 회귀) — 대표 사진(image)이 비어 있는 기사는
//   substr(body,1,900) 밖(900자 뒤)에 첫 <img> 가 있어도 앞 1200자(body_img_tag)에서 첫 사진을 찾아 채운다.
//   원문 body·DB 값은 그대로이고 목록 응답 객체에만 image 를 보충한다.
function fillListImages(rows) {
  for (const a of rows || []) {
    if (!a || !Object.prototype.hasOwnProperty.call(a, 'body_img_tag')) continue;
    const tag = a.body_img_tag;
    delete a.body_img_tag;
    if (!String(a.image || '').trim() && tag) a.image = firstBodyImage(tag);
  }
  return rows;
}

export function listVisibleArticles(db, now, { limit = 15, offset = 0, categoryIds = null } = {}) {
  const extraWhere = [];
  const extraParams = [];
  let cats = null;
  if (Array.isArray(categoryIds) && categoryIds.length) cats = categoryIds.map(Number);
  const opts = { extraWhere, extraParams, limit, offset };
  if (cats) {
    if (useCategoryCandidatePath(db, countCategoryCandidates(db, cats, offset > 0 ? VISIBLE_CATEGORY_DEEP_MAX : VISIBLE_CATEGORY_SMALL_MAX), offset, limit)) {
      return fillListImages(selectVisibleByCategoryIndex(db, now, cats, (h) => listSelectSql(h), opts));
    }
    extraWhere.unshift(`(a.category_id IN (${categoryIds.map(() => '?').join(',')}) OR a.secondary_category_id IN (${categoryIds.map(() => '?').join(',')}))`);
    extraParams.unshift(...categoryIds.map(Number), ...categoryIds.map(Number));
  }
  return fillListImages(selectVisibleByBranches(db, now, (h) => listSelectSql(h), opts));
}

export function listSearchVisible(db, q, now, { limit = 12, offset = 0 } = {}) {
  const fq = ftsQuery(q);
  if (fq) {
    try {
      return fillListImages(db.prepare(`${LIST_SELECT} JOIN articles_fts ON articles_fts.rowid = a.id
        WHERE ${VISIBLE_SQL} AND articles_fts MATCH ?
        ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(now, fq, limit, offset));
    } catch { /* FTS5 미지원·오류 → LIKE 폴백 */ }
  }
  const pat = likePattern(q);
  return fillListImages(db.prepare(`${LIST_SELECT}
    WHERE ${VISIBLE_SQL} AND ${shortSearchSql()}
    ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(now, pat, pat, pat, pat, SHORT_SEARCH_WINDOW, limit, offset));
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

// v15.00: 영상 비율(롱폼 16:9 ↔ 쇼츠 9:16) 구분 — 명시적 쇼츠 신호가 있을 때만 쇼츠, 나머지 영상 기사는 모두 롱폼.
//   쇼츠 = ① video_orientation 이 shorts 계열(shorts·9:16·9/16·vertical)  또는
//          ② video_orientation 이 wide 계열(wide·16:9·16/9·horizontal)이 아니면서 video_url 이 /shorts/ · youtube.com/shorts · #shorts.
//   그 밖(롱폼 orientation · youtube watch/embed/live · youtu.be · mp4 · 영상 주소 없는 옛 영상 기사)은 롱폼(16:9)으로 본다.
//   기존 컬럼만 읽는다(스키마·인덱스 변경 0 · mediaArticles 와 같은 범위 위에 조건만 더한다).
const VIDEO_ORIENT_WIDE_SQL = "LOWER(TRIM(COALESCE(a.video_orientation,''))) IN ('wide','16:9','16/9','horizontal')";
const VIDEO_ORIENT_SHORTS_SQL = "LOWER(TRIM(COALESCE(a.video_orientation,''))) IN ('shorts','9:16','9/16','vertical')";
const VIDEO_URL_SHORTS_SQL = "(LOWER(COALESCE(a.video_url,'')) LIKE '%/shorts/%' OR LOWER(COALESCE(a.video_url,'')) LIKE '%youtube.com/shorts%' OR LOWER(COALESCE(a.video_url,'')) LIKE '%#shorts%')";
// v15.06: 제목에 #shorts · #쇼츠 태그가 있으면(비율을 명시하지 않은 경우) 쇼츠로 감지
const VIDEO_TITLE_SHORTS_SQL = "(LOWER(COALESCE(a.title,'')) LIKE '%#shorts%' OR LOWER(COALESCE(a.title,'')) LIKE '%#쇼츠%')";
const VIDEO_SHORTS_SQL = `((${VIDEO_ORIENT_SHORTS_SQL}) OR (NOT ${VIDEO_ORIENT_WIDE_SQL} AND (${VIDEO_URL_SHORTS_SQL} OR ${VIDEO_TITLE_SHORTS_SQL})))`;
const VIDEO_WIDE_SQL = `(NOT ${VIDEO_SHORTS_SQL})`;
function videoShapeSql(shape) {
  if (shape === 'wide') return ` AND ${VIDEO_WIDE_SQL}`;
  if (shape === 'shorts') return ` AND ${VIDEO_SHORTS_SQL}`;
  return '';
}

// v15.14: 영상·포토 목록/건수 — '전용 서랍(media_drawer)' 인덱스(메모리 캐시 TTL 60초)에서 바로 뽑는다.
//   · 서랍이 준비(ready)되면 280,594건 articles 를 다시 훑지 않고 서랍(영상·포토 소수 행) + 영상 카테고리 인덱스만 읽는다.
//   · 건수(전체·롱폼·쇼츠)도 같은 서랍 스냅샷에서 JS 로 세므로 평시 COUNT(*) 전수 스캔 0회.
//   · 기사 INSERT/UPDATE/DELETE/일괄 변경 시 home-cache 훅이 clearMediaCache(db) 로 즉시 무효화한다.
//   · 서랍이 아직 준비되지 않았으면(최초 기동 백필 중·직접 만든 단위시험 DB) 기존 SQL 경로를 그대로 쓴다(결과 100% 동일).
function mediaCatKey(categoryIds) {
  return Array.isArray(categoryIds) && categoryIds.length ? categoryIds.map(Number).sort((a, b) => a - b).join(',') : '-';
}
function mediaIndex(db, flag, categoryIds) {
  const key = `idx|${flag}|${mediaCatKey(categoryIds)}`;
  const hit = mediaCacheGet(db, key);
  if (hit !== undefined) return hit;
  if (!drawerReady(db)) return null;
  let entries = null;
  try { entries = drawerMediaEntries(db, flag, categoryIds); } catch { entries = null; }
  if (!entries) return null;
  mediaCacheSet(db, key, entries);
  return entries;
}
function mediaEntryVisibleAt(e, now) {
  // VISIBLE_SQL 과 같은 규칙: published 이거나, embargo 이고 embargo_at(문자열) <= now.
  if (e.status === 'published') return true;
  if (e.status === 'embargo') return e.embargoAt !== null && e.embargoAt <= String(now);
  return false;
}
function mediaShapeFilterOf(flag, shape) {
  if (flag === 'is_main_photo') return ''; // 포토 범위는 비율 구분 없음(기존과 동일)
  return shape === 'wide' || shape === 'shorts' ? shape : '';
}
function mediaEntryMatchesShape(e, shapeFilter) {
  if (shapeFilter === 'wide') return !e.shorts;
  if (shapeFilter === 'shorts') return e.shorts;
  return true;
}
function mediaRowsByIds(db, ids) {
  if (!ids.length) return [];
  const marks = ids.map(() => '?').join(',');
  const rows = db.prepare(`${BASE_SELECT} WHERE a.id IN (${marks})`).all(...ids);
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  const out = ids.map((id) => byId.get(Number(id))).filter(Boolean);
  return fillBodyImages(out);
}

// v15.14 이전 SQL 경로(서랍 준비 전 폴백 · 결과 검증 기준) — 조건·정렬·결과가 이전과 100% 같다.
function mediaArticlesSql(db, now, { flag = 'is_main_video', categoryIds = null, limit = 12, offset = 0, excludeId = null, shape = null } = {}) {
  const scope = mediaScopeSql(flag, categoryIds);
  const shapeSql = flag === 'is_main_photo' ? '' : videoShapeSql(shape);
  const exclude = excludeId != null ? ' AND a.id != ?' : '';
  const exParams = excludeId != null ? [excludeId] : [];
  const extraWhere = [`${scope.sql}${shapeSql}${exclude}`];
  const rows = selectVisibleByBranches(db, now, (h) => baseSelectSql(h), { extraWhere, extraParams: [...scope.params, ...exParams], limit, offset });
  return fillBodyImages(rows);
}

export function mediaArticles(db, now, { flag = 'is_main_video', categoryIds = null, limit = 12, offset = 0, excludeId = null, shape = null } = {}) {
  const idx = mediaIndex(db, flag, categoryIds);
  if (!idx) return mediaArticlesSql(db, now, { flag, categoryIds, limit, offset, excludeId, shape });
  const lim = Number(limit);
  const off = Number(offset) > 0 ? Math.floor(Number(offset)) : 0;
  if (!Number.isFinite(lim) || lim <= 0) return [];
  const shapeFilter = mediaShapeFilterOf(flag, shape);
  const ex = excludeId != null ? Number(excludeId) : null;
  const ids = [];
  let skipped = 0;
  for (const e of idx) {
    if (!mediaEntryVisibleAt(e, now)) continue;
    if (!mediaEntryMatchesShape(e, shapeFilter)) continue;
    if (ex !== null && e.id === ex) continue;
    if (skipped < off) { skipped += 1; continue; }
    ids.push(e.id);
    if (ids.length >= lim) break;
  }
  return mediaRowsByIds(db, ids);
}

// v15.14 이전 SQL 경로(서랍 준비 전 폴백 · 결과 검증 기준).
function countMediaArticlesSql(db, now, { flag = 'is_main_video', categoryIds = null, shape = null } = {}) {
  const scope = mediaScopeSql(flag, categoryIds);
  const shapeSql = flag === 'is_main_photo' ? '' : videoShapeSql(shape);
  const pub = db.prepare(`SELECT COUNT(*) AS n FROM articles a WHERE a.status = 'published' AND ${scope.sql}${shapeSql}`).get(...scope.params);
  let n = Number(pub ? pub.n : 0);
  try {
    const emb = db.prepare(`SELECT COUNT(*) AS n FROM articles a WHERE a.status = 'embargo' AND a.embargo_at IS NOT NULL AND a.embargo_at <= ? AND ${scope.sql}${shapeSql}`).get(now, ...scope.params);
    n += Number(emb ? emb.n : 0);
  } catch { /* ignore */ }
  return n;
}

/** v14.19: mediaArticles 와 같은 범위의 공개 기사 수 (published + 공개된 embargo). */
export function countMediaArticles(db, now, { flag = 'is_main_video', categoryIds = null, shape = null } = {}) {
  const idx = mediaIndex(db, flag, categoryIds);
  if (!idx) return countMediaArticlesSql(db, now, { flag, categoryIds, shape });
  const shapeFilter = mediaShapeFilterOf(flag, shape);
  let n = 0;
  for (const e of idx) {
    if (mediaEntryVisibleAt(e, now) && mediaEntryMatchesShape(e, shapeFilter)) n += 1;
  }
  return n;
}

// v15.14 이전 SQL 경로(서랍 준비 전 폴백 · 결과 검증 기준).
function mediaShapeCountsSql(db, now, { flag = 'is_main_video', categoryIds = null } = {}) {
  const scope = mediaScopeSql(flag, categoryIds);
  const row = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN ${VIDEO_WIDE_SQL} THEN 1 ELSE 0 END), 0) AS w
    FROM articles a WHERE ${VISIBLE_SQL} AND ${scope.sql}`).get(now, ...scope.params);
  const total = Number(row && row.n) || 0;
  const wide = Math.max(0, Math.min(total, Number(row && row.w) || 0));
  return { total, wide, shorts: total - wide };
}

/**
 * v15.00: 영상 범위 공개 기사 수를 비율별로 한 번에 — { total, wide, shorts }.
 *   mediaArticles·countMediaArticles 와 같은 범위(VIDEO scope ∪ 영상 카테고리 · published + 공개된 embargo)를
 *   한 번만 훑어 SUM 으로 나눈다(영상판 탭 건수 배지 · 전체 보기용).
 * v15.14: 서랍 스냅샷에서 JS 로 센다(평시 articles COUNT(*) 0회 · 서랍은 쓰기 시 무효화).
 */
export function mediaShapeCounts(db, now, { flag = 'is_main_video', categoryIds = null } = {}) {
  const idx = mediaIndex(db, flag, categoryIds);
  if (!idx) return mediaShapeCountsSql(db, now, { flag, categoryIds });
  let total = 0;
  let wide = 0;
  for (const e of idx) {
    if (!mediaEntryVisibleAt(e, now)) continue;
    total += 1;
    if (!e.shorts) wide += 1;
  }
  return { total, wide, shorts: total - wide };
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
  // v15.22: 최근 N일 공개 기사만 발행순 인덱스로 훑어(보통 수백~수천 건) views 순으로 고른다 — 280,595건 전수 정렬 제거.
  //   최근 후보가 상한(8000)을 넘거나 부족분 폴백이 필요할 때만 기존 전수 쿼리를 그대로 쓴다.
  const RECENT_CAP = 8000;
  let out = [];
  try {
    const sel = baseSelectSql('idx_articles_status');
    const rA = db.prepare(`${sel} WHERE a.status = 'published' AND a.published_at IS NOT NULL AND a.published_at >= ? ORDER BY a.published_at DESC, a.id DESC LIMIT ?`).all(cutoff, RECENT_CAP + 1);
    const rB = db.prepare(`${sel} WHERE a.status = 'published' AND a.published_at IS NULL AND a.created_at >= ? ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(cutoff, RECENT_CAP + 1);
    const rC = db.prepare(`${sel} WHERE a.status = 'embargo' AND a.embargo_at IS NOT NULL AND a.embargo_at <= ? AND a.embargo_at >= ? ORDER BY a.embargo_at DESC, a.id DESC LIMIT ?`).all(now, cutoff, RECENT_CAP + 1);
    if (rA.length <= RECENT_CAP && rB.length <= RECENT_CAP && rC.length <= RECENT_CAP) {
      const seen = new Set();
      const recent = [];
      for (const rows of [rA, rB, rC]) for (const r of rows) { const id = Number(r.id); if (!seen.has(id)) { seen.add(id); recent.push(r); } }
      recent.sort((x, y) => (Number(y.views) - Number(x.views)) || compareEffectiveDesc(x, y));
      out = recent.slice(0, limit);
    }
  } catch { out = []; }
  if (!out.length) out = db.prepare(`${BASE_SELECT} WHERE ${VISIBLE_SQL} AND ${EFFECTIVE_TIME_SQL} >= ? ORDER BY a.views DESC, ${articleOrder()} LIMIT ?`).all(now, cutoff, limit);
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
  if (out.length < limit) add(visibleArticles(db, now, { limit: limit + out.length }));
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
  return visibleArticles(db, now, { limit });
}

export function lastEdited(db, now) {
  // v15.22: 전체 28만 행 MAX(updated_at) 스캔 제거 — updated_at 인덱스를 거꾸로 훑어 첫 공개 기사 1건만 읽는다.
  try {
    const row = db.prepare(`SELECT updated_at AS t FROM articles a INDEXED BY idx_articles_updated_at WHERE ${VISIBLE_SQL} ORDER BY updated_at DESC LIMIT 1`).get(now);
    return (row && row.t) || '';
  } catch { /* 인덱스가 없는 아주 오래된 DB → 기존 쿼리 */ }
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
    WHERE ${VISIBLE_SQL} AND ${shortSearchSql()}
    ORDER BY ${articleOrder()} LIMIT ? OFFSET ?`).all(now, pat, pat, pat, pat, SHORT_SEARCH_WINDOW, limit, offset));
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
    WHERE ${VISIBLE_SQL} AND ${shortSearchSql()}`)
    .get(now, pat, pat, pat, pat, SHORT_SEARCH_WINDOW);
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

/* ---------------------------------- v14.68: 관련기사 자동 추천 — 본문 내용 유사도(FTS5 bm25) ---------------------------------- */

// 지명·기관·보도자료 상투어 — ‘세종시’처럼 넓은 지명만 겹치는 기사가 쏟아지지 않게 추천 핵심어에서 제외한다.
const SUGGEST_STOP_WORDS = new Set(`세종 세종시 세종특별자치시 충남 충청남도 충북 충청북도 대전 대전시 아산 아산시 천안 천안시 서산 서산시 홍성 홍성군 예산 예산군 논산 논산시 공주 공주시 보령 보령시 청양 청양군 당진 당진시 태안 태안군 부여 부여군 서천 서천군 금산 금산군 계룡 계룡시 충남도 충북도 전남도 전북도 경남도 경북도 충청권 호남 영남 수도권
서울 서울시 부산 부산시 대구 대구시 인천 인천시 광주 광산구 울산 울산시 경기 경기도 강원 강원도 강원특별자치도 전남 전라남도 전북 전라북도 전북특별자치도 경북 경상북도 경남 경상남도 제주 제주도 제주시 청주 청주시 충주 충주시 제천 제천시
시청 군청 도청 구청 시의회 군의회 도의회 국회 정부 행정복지센터 주민센터 읍사무소 면사무소 교육청 경찰청 경찰서 소방서 소방청 보건소 복지관 문화원 체육회
굿뉴스365 굿뉴스 시사픽 기자 뉴스 신문 보도자료 편집국 취재 사진 자료 제공 배포
밝혔다 말했다 전했다 설명했다 강조했다 당부했다 덧붙였다 밝히며 말하며 전하며
진행 개최 추진 지원 사업 관련 통해 위해 위한 대한 이번 올해 지난 내년 작년 오는 오늘 어제 내일 예정 최근 현재 향후 앞으로 함께 각각 모든 다시 본격
완료 착수 계획 발표 운영 마련 실시 확대 강화 개선 구축 조성 설치 보수 공사 행사 프로그램 상담 홍보 캠페인 점검 대상 지역 주민 시민 도민 국민
관계자 담당자 책임자 기관 단체 기업 회사 대표 의원 시장 군수 도지사 구청장 장관 차관 위원장 회장
있다 한다 된다 이다 했다 하는 되고 되어 이며 하며 그리고 하지만 등을 등이 에서 으로 까지 부터 보다 처럼 같은 있도록 하도록 되도록
회의 간담회 설명회 브리핑 기념 촬영 참석 축사 격려 방문 현장`.split(/\s+/).filter(Boolean));

const SUGGEST_PARTICLES = ['으로부터', '에서는', '에서도', '에게서', '이라고', '이라는', '이라도', '이지만', '입니다', '했습니다', '하겠습니다', '에서', '에게', '한테', '까지', '부터', '보다', '처럼', '같이', '밖에', '마저', '조차', '이나', '이란', '인데', '이며', '이고', '이라', '라는', '라고', '하고', '에도', '으로', '로는', '로도', '하면', '했다', '한다', '된다', '이다', '은', '는', '이', '가', '을', '를', '의', '에', '도', '만', '와', '과', '란', '로'].sort((a, b) => b.length - a.length);

function suggestTokens(text) {
  const clean = String(text || '').replace(/<[^>]*>/g, ' ').replace(/&[a-zA-Z#0-9]+;/g, ' ').replace(/\[[^\]]*\]/g, ' ').toLowerCase();
  const out = [];
  const re = /[가-힣a-z][가-힣a-z0-9]{1,}/g;
  let m;
  while ((m = re.exec(clean))) {
    let w = m[0];
    if (/^[가-힣]+$/.test(w)) {
      for (const p of SUGGEST_PARTICLES) {
        if (w.length - p.length >= 2 && w.endsWith(p)) { w = w.slice(0, -p.length); break; }
      }
    }
    if (w.length < 2 || w.length > 20 || /^\d+$/.test(w)) continue;
    if (/(다|요|며)$/.test(w)) continue; // 서술어 어미(‘투입됐다’ 등)
    if (w.length >= 3 && /(해|돼|되어|되고|받아|받는|하며|되며)$/.test(w)) continue; // 활용해·증가해 같은 동사 활용형
    if (SUGGEST_STOP_WORDS.has(w)) continue;
    if (/(?:시청|군청|도청|구청|시의회|군의회|도의회|교육청|주민센터|행정복지센터|읍사무소|면사무소)$/.test(w)) continue;
    out.push(w);
  }
  return out;
}

/** v14.68: 관련기사 추천용 핵심어 — 제목(6) · 태그(5) · 부제(3) · 본문 앞부분(1) 가중 빈도, 지명·상투어·조사 제외. */
export function extractSuggestKeywords({ title = '', subtitle = '', tags = '', body = '' } = {}) {
  const counts = new Map();
  const add = (text, weight) => { for (const w of suggestTokens(text)) counts.set(w, (counts.get(w) || 0) + weight); };
  add(title, 6);
  add(String(tags || '').split(/[,\n#]+/).join(' '), 5);
  add(subtitle, 3);
  add(String(body || '').slice(0, 6000), 1);
  return [...counts.entries()].map(([term, weight]) => ({ term, weight })).sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term));
}

function suggestOccurrences(hay, term) {
  let n = 0; let i = 0;
  while ((i = hay.indexOf(term, i)) !== -1) { n += 1; i += term.length; }
  return n;
}

/**
 * v14.68: 관련기사 자동 추천 — 현재 기사의 제목·태그·부제·본문에서 희귀 핵심어를 뽑고 FTS5 로
 * 발행(published) 기사 중 핵심어가 겹치는 후보를 최대 limit(기본 15·최대 20)건 돌려준다.
 *  · 넓은 지명·기관명·보도자료 상투어는 핵심어에서 빼고, 너무 흔한 단어(문서 빈도 상한)도 뺀다.
 *  · v14.69: 뽑힌 관련 기사 목록은 최신순(published_at DESC, id DESC)으로 정렬해 돌려준다.
 *  · 현재 기사 자신과 이미 선택된 기사(excludeIds)는 제외. FTS5 를 못 쓰면 LIKE 로 안전 폴백.
 */
const suggestTotalCache = new WeakMap(); // db 별 발행 기사 수(30초 캐시)
const suggestResultCache = new WeakMap(); // db 별 추천 결과(같은 기사·핵심어·제외 목록 → 20초 캐시, ‘추천 다시’ 즉시 응답)
export function suggestRelatedArticles(db, { excludeId = null, excludeIds = [], title = '', subtitle = '', tags = '', body = '', limit = 15 } = {}) {
  const lim = Math.max(1, Math.min(20, Number(limit) || 15));
  const skip = new Set((Array.isArray(excludeIds) ? excludeIds : parseIdList(excludeIds)).map(Number).filter((n) => n > 0));
  if (Number(excludeId) > 0) skip.add(Number(excludeId));
  const ranked = extractSuggestKeywords({ title, subtitle, tags, body });
  if (!ranked.length) return { keywords: [], count: 0, items: [] };
  let rcache = suggestResultCache.get(db);
  if (!rcache) { rcache = new Map(); suggestResultCache.set(db, rcache); }
  const cacheKey = `${Number(excludeId) || 0}|${[...skip].sort((a, b) => a - b).join(',')}|${lim}|${ranked.slice(0, 10).map((k) => k.term + ':' + k.weight).join(',')}`;
  const cached = rcache.get(cacheKey);
  if (cached && Date.now() - cached.at < 20000) return cached.value;
  const picks = ranked.slice(0, 16);
  let total = 0;
  const tc = suggestTotalCache.get(db);
  if (tc && Date.now() - tc.at < 30000) total = tc.n;
  else {
    try { total = Number(db.prepare("SELECT COUNT(*) AS n FROM articles WHERE status = 'published'").get().n || 0); } catch { total = 0; }
    suggestTotalCache.set(db, { at: Date.now(), n: total });
  }
  // 문서 빈도 상한 — 발행 기사의 0.2%(최소 30건). 너무 흔한 지명·일반명사는 핵심어에서 뺀다.
  const commonCap = Math.max(30, Math.ceil(total * 0.002));

  let ftsOk = true;
  const scored = [];
  const commons = [];
  let dfStmt = null;
  try { dfStmt = db.prepare(`SELECT COUNT(*) AS n FROM (SELECT articles_fts.rowid AS rid FROM articles_fts JOIN articles a ON a.id = articles_fts.rowid WHERE articles_fts MATCH ? AND a.status = 'published' LIMIT ?)`); } catch { dfStmt = null; }
  for (const k of picks) {
    if (Array.from(k.term).length < 3) continue; // trigram FTS 는 3글자 이상만 색인 매칭
    if (!dfStmt) { ftsOk = false; break; }
    let df;
    try { df = Number(dfStmt.get(`"${k.term}"`, commonCap + 1).n || 0); } catch { ftsOk = false; break; }
    if (df <= 0) continue;
    if (df > commonCap) commons.push({ term: k.term, weight: k.weight, df });
    else scored.push({ term: k.term, weight: k.weight, df });
    if (scored.length >= 6) break; // 희귀 핵심어 6개를 찾으면 더 세지 않는다(속도)
  }
  if (!scored.length && commons.length) scored.push(...commons.slice(0, 4)); // 고유어가 거의 없어 흔한 말만 남은 극단적 경우 — bm25 상위만
  if (!scored.length) ftsOk = false; // 2글자 핵심어만 있거나 발행 기사에 없음 → LIKE 폴백
  let kwTerms = [];
  let items = [];
  if (ftsOk) {
    scored.sort((a, b) => (b.weight / Math.log2(2 + b.df)) - (a.weight / Math.log2(2 + a.df)));
    kwTerms = scored.slice(0, 6).map((k) => k.term);
    const matchExpr = kwTerms.map((t) => `"${t}"`).join(' OR ');
    let rows = null;
    try {
      // v14.69: bm25 관련도 순이 아니라 ‘최신순’으로 후보를 뽑는다 — 최근에 나간 관련 기사가 위로.
      rows = db.prepare(`SELECT a.id, a.title, a.subtitle, a.tags, a.status, a.published_at, a.created_at,
          c.name AS category_name, cp.name AS parent_category_name,
          bm25(articles_fts, 6.0, 2.0, 1.0, 0.2) AS rank, substr(a.body, 1, 4000) AS body_head
        FROM articles_fts JOIN articles a ON a.id = articles_fts.rowid
        LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories cp ON cp.id = c.parent_id
        WHERE articles_fts MATCH ? AND a.status = 'published' ORDER BY a.published_at DESC, a.id DESC LIMIT ?`).all(matchExpr, Math.min(120, lim * 8 + 20));
    } catch { rows = null; }
    if (Array.isArray(rows)) items = scoreSuggestRows(rows, kwTerms, skip, lim, true);
    else { ftsOk = false; kwTerms = []; }
  }
  if (!ftsOk) {
    // LIKE 폴백 — FTS5 미지원·오류 또는 2글자 핵심어만 있을 때
    kwTerms = picks.map((k) => k.term).slice(0, 6);
    const clause = `(a.title LIKE ? ESCAPE '\\' OR a.subtitle LIKE ? ESCAPE '\\' OR a.tags LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\')`;
    const likes = kwTerms.map(() => clause).join(' OR ');
    const pats = [];
    for (const t of kwTerms) { const p = likePattern(t); pats.push(p, p, p, p); }
    try {
      const rows = db.prepare(`SELECT a.id, a.title, a.subtitle, a.tags, a.status, a.published_at, a.created_at,
          c.name AS category_name, cp.name AS parent_category_name, 0 AS rank, substr(a.body, 1, 4000) AS body_head
        FROM articles a LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories cp ON cp.id = c.parent_id
        WHERE a.status = 'published' AND (${likes}) ORDER BY a.published_at DESC, a.id DESC LIMIT ?`).all(...pats, Math.min(200, lim * 10 + 30));
      items = scoreSuggestRows(rows, kwTerms, skip, lim, false);
    } catch { items = []; }
  }
  const out = { keywords: kwTerms, count: items.length, items };
  if (rcache.size >= 60) rcache.clear();
  rcache.set(cacheKey, { at: Date.now(), value: out });
  return out;
}

function scoreSuggestRows(rows, kwTerms, skip, lim, useRank) {
  const kws = kwTerms.map((t) => ({ raw: t, low: t.toLowerCase() }));
  const list = [];
  for (const r of rows || []) {
    const id = Number(r.id);
    if (skip.has(id)) continue;
    const hay = `${r.title || ''} ${r.subtitle || ''} ${r.tags || ''} ${r.body_head || ''}`.toLowerCase();
    const matched = [];
    let occ = 0;
    for (const k of kws) { if (hay.includes(k.low)) { matched.push(k.raw); occ += suggestOccurrences(hay, k.low); } }
    if (!matched.length) continue;
    list.push({ r, id, matched, overlap: matched.length, occ, rank: Number(r.rank) || 0 });
  }
  // v14.69: 화면은 ‘제목만 · 최신순’ — 관련 핵심어가 겹치는 후보를 발행 시각 최신순(published_at DESC, id DESC)으로 돌려준다.
  list.sort((a, b) => {
    const at = String(a.r.published_at || a.r.created_at || ''); const bt = String(b.r.published_at || b.r.created_at || '');
    if (at !== bt) return bt < at ? -1 : 1;
    return b.id - a.id;
  });
  return list.slice(0, lim).map((x) => ({
    id: x.id, title: x.r.title, status: x.r.status,
    published_at: x.r.published_at || x.r.created_at || '',
    category_name: x.r.category_name || '', parent_category_name: x.r.parent_category_name || '',
    matched: x.matched, score: x.occ,
    rank: useRank ? Math.round(x.rank * 1000) / 1000 : null,
  }));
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

/* ---------------------------------- v14.95: AI 기사 작성용 자사 최근 연관 기사 찾기 ---------------------------------- */
// 몽실님 지시: AI 기사 작성 때 자사 기존 기사 DB(1순위 · 무료 · 저작권 안전)에서 최근 연관 기사를 찾는다.
//  · 성능 가드레일 (v14.81 28만 건 먹통 재발 금지):
//    - 절대 body LIKE 스캔 금지 — status='published' + (status, published_at) 인덱스 범위에서 제목·부제만 키워드 매칭한다.
//    - 기간(days): 90일(기본) · 180일 · 365일 · all — 인덱스 순서(발행 최신순)로 500건씩 청크 스캔, 매칭 8건이면 즉시 종료(청크를 잘게 나눠 시간 예산 1.5초를 넘기지 않게).
//    - all 이라도 1.5초 시간 예산(budgetMs)을 넘으면 그때까지 찾은 것만 돌려준다(truncated:true).
//    - 결과 LIMIT 8 · 자기 자신(exclude_id) 제외 · 자기 테넌트 DB(호출자가 ctx.db 전달)만 조회.
export const RECENT_RELATED_DAYS = 90;
export const RECENT_RELATED_DAY_OPTIONS = [90, 180, 365, 'all'];
export const RECENT_RELATED_LIMIT = 8;
export const RECENT_RELATED_MAX_SELECT = 5;
export const RECENT_RELATED_EXCERPT_CHARS = 220;
export const RECENT_RELATED_BUDGET_MS = 1500;
const RECENT_RELATED_CHUNK = 500;

export function normalizeRecentDays(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return RECENT_RELATED_DAYS;
  if (s === 'all' || s === '전체') return 'all';
  const n = parseInt(s, 10);
  if (n === 180 || n === 365) return n;
  return RECENT_RELATED_DAYS;
}

/** 본문 HTML → 앞 220자 평문 요약(AI 맥락 전달용 · 태그·스크립트·공백 정리). */
export function plainTextExcerpt(body, max = RECENT_RELATED_EXCERPT_CHARS) {
  const s = String(body ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max).join('').trim() : s;
}

// 원문·제목·메모에서 핵심 키워드(2자 이상 한글·영문) 최대 5개 추출 — 조사 제거 · 지명·상투어(SUGGEST_STOP_WORDS) 제외.
//  · 지명·상투어만 남으면(예: 검색어가 ‘세종’ 하나) 입력 낱말을 그대로 쓴다.
export function extractRecentKeywords(text, max = 5) {
  const clean = String(text ?? '').replace(/<[^>]*>/g, ' ').replace(/&[a-zA-Z#0-9]+;/g, ' ').replace(/\[[^\]]*\]/g, ' ').toLowerCase();
  const counts = new Map();
  const order = new Map();
  const re = /[가-힣a-z][가-힣a-z0-9]{1,}/g;
  let m; let idx = 0;
  while ((m = re.exec(clean))) {
    let w = m[0];
    if (/^[가-힣]+$/.test(w)) {
      for (const p of SUGGEST_PARTICLES) {
        if (w.length - p.length >= 2 && w.endsWith(p)) { w = w.slice(0, -p.length); break; }
      }
    }
    if (w.length < 2 || w.length > 20 || /^\d+$/.test(w)) continue;
    if (/(다|요|며)$/.test(w)) continue;
    if (w.length >= 3 && /(해|돼|되어|되고|받아|받는|하며|되며)$/.test(w)) continue;
    if (!counts.has(w)) { counts.set(w, 0); order.set(w, idx++); }
    counts.set(w, counts.get(w) + 1);
  }
  const all = [...counts.keys()];
  if (!all.length) return [];
  const rare = all.filter((w) => !SUGGEST_STOP_WORDS.has(w));
  return (rare.length ? rare : all)
    .sort((a, b) => (counts.get(b) - counts.get(a)) || (b.length - a.length) || (order.get(a) - order.get(b)))
    .slice(0, Math.max(1, max));
}

/**
 * v14.95: 자사 최근 연관 기사 찾기 — published(발행) 기사만, 최근 days(90/180/365/all) 범위.
 *  · 매칭은 제목·부제 키워드만(본문 스캔 없음) · 최신 발행순 · 최대 8건 · exclude_id 자기 자신 제외.
 *  · 500건 청크 스캔 + 시간 예산(기본 1.5초) — 28만 건에서도 이벤트 루프를 붙잡지 않는다.
 */
export function recentRelatedArticles(db, { q = '', text = '', excludeId = null, days = 90, now = new Date().toISOString(), limit = RECENT_RELATED_LIMIT, budgetMs = RECENT_RELATED_BUDGET_MS } = {}) {
  const dayOpt = normalizeRecentDays(days);
  const raw = String(q || text || '').trim();
  const keywords = extractRecentKeywords(raw, 5);
  const lim = Math.max(1, Math.min(RECENT_RELATED_LIMIT, Number(limit) || RECENT_RELATED_LIMIT));
  const started = Date.now();
  if (!keywords.length) return { keywords: [], days: dayOpt, items: [], scanned: 0, truncated: false, ms: 0 };
  const nowMs = new Date(now).getTime();
  const baseMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const since = dayOpt === 'all' ? null : new Date(baseMs - Number(dayOpt) * 86400000).toISOString();
  const ex = Number(excludeId) > 0 ? Number(excludeId) : null;
  const lows = keywords.map((k) => k.toLowerCase());
  const deadline = started + Math.max(100, Number(budgetMs) || RECENT_RELATED_BUDGET_MS);
  const matched = [];
  let scanned = 0;
  let truncated = false;
  let cursorPub = null; let cursorId = null;
  try {
    //  · 문장은 루프 밖에서 한 번만 준비(매 청크 prepare 하면 청크당 수십 ms 가 든다).
    //  · 커서는 행 값 비교 (published_at, id) < (?, ?) — 인덱스 (status, published_at) 범위 탐색을 그대로 타서
    //    OR 조건보다 수십 배 빠르다(청크마다 처음부터 다시 훑지 않음).
    const sel = 'SELECT a.id, a.title, a.subtitle, a.published_at, a.created_at FROM articles a';
    const baseWhere = `WHERE a.status = 'published' AND a.published_at IS NOT NULL${since ? ' AND a.published_at >= ?' : ''}`;
    const tailOrder = 'ORDER BY a.published_at DESC, a.id DESC LIMIT ?';
    const firstStmt = db.prepare(`${sel} ${baseWhere} ${tailOrder}`);
    const cursorStmt = db.prepare(`${sel} ${baseWhere} AND (a.published_at, a.id) < (?, ?) ${tailOrder}`);
    while (matched.length < lim) {
      if (Date.now() > deadline) { truncated = true; break; }
      let rows;
      if (cursorPub == null) {
        rows = since ? firstStmt.all(since, RECENT_RELATED_CHUNK) : firstStmt.all(RECENT_RELATED_CHUNK);
      } else {
        rows = since
          ? cursorStmt.all(since, cursorPub, cursorId, RECENT_RELATED_CHUNK)
          : cursorStmt.all(cursorPub, cursorId, RECENT_RELATED_CHUNK);
      }
      if (!rows || !rows.length) break;
      for (const r of rows) {
        scanned += 1;
        const id = Number(r.id);
        if (ex != null && id === ex) continue;
        const hay = `${r.title || ''} ${r.subtitle || ''}`.toLowerCase();
        if (lows.some((k) => hay.includes(k))) {
          matched.push(r);
          if (matched.length >= lim) break;
        }
      }
      const last = rows[rows.length - 1];
      cursorPub = last.published_at; cursorId = Number(last.id);
      if (rows.length < RECENT_RELATED_CHUNK) break;
    }
  } catch { /* 조회 오류는 빈 결과로 안전 처리 */ }
  let items = [];
  if (matched.length) {
    const ids = matched.map((r) => Number(r.id));
    const marks = ids.map(() => '?').join(',');
    let extraRows = [];
    try {
      extraRows = db.prepare(`SELECT a.id, c.name AS category_name, cp.name AS parent_category_name, substr(a.body, 1, 1200) AS body_head
        FROM articles a LEFT JOIN categories c ON c.id = a.category_id LEFT JOIN categories cp ON cp.id = c.parent_id
        WHERE a.id IN (${marks})`).all(...ids);
    } catch { extraRows = []; }
    const byId = new Map(extraRows.map((r) => [Number(r.id), r]));
    items = matched.map((r) => {
      const x = byId.get(Number(r.id)) || {};
      return {
        id: Number(r.id),
        title: r.title || '',
        subtitle: r.subtitle || '',
        category_name: [x.parent_category_name, x.category_name].filter(Boolean).join(' › '),
        parent_category_name: x.parent_category_name || '',
        published_at: r.published_at || r.created_at || '',
        url: `/article/${Number(r.id)}`,
        excerpt: plainTextExcerpt(x.body_head || '', RECENT_RELATED_EXCERPT_CHARS),
      };
    });
  }
  return { keywords, days: dayOpt, items, scanned, truncated, ms: Date.now() - started };
}

/**
 * v14.95: AI 기사 작성 맥락(프롬프트)으로 넘길 자사 기사 — 서버가 자기 테넌트 DB에서 published 기사만 직접 읽는다.
 *  · 클라이언트가 보낸 요약 문구는 신뢰하지 않는다. 최대 5건 · 자기 자신(excludeId) 제외.
 */
export function relatedContextArticles(db, ids, { excludeId = null, limit = RECENT_RELATED_MAX_SELECT } = {}) {
  const list = [...new Set((Array.isArray(ids) ? ids : parseIdList(ids)).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const ex = Number(excludeId) > 0 ? Number(excludeId) : null;
  const max = Math.max(1, Math.min(RECENT_RELATED_MAX_SELECT, Number(limit) || RECENT_RELATED_MAX_SELECT));
  const wanted = list.filter((id) => id !== ex).slice(0, 50);
  if (!wanted.length) return [];
  const marks = wanted.map(() => '?').join(',');
  let rows = [];
  try {
    rows = db.prepare(`SELECT a.id, a.title, a.subtitle, a.published_at, a.created_at, substr(a.body, 1, 1500) AS body_head
      FROM articles a WHERE a.id IN (${marks}) AND a.status = 'published'`).all(...wanted);
  } catch { return []; }
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  return wanted.map((id) => byId.get(id)).filter(Boolean).slice(0, max).map((r) => ({
    id: Number(r.id),
    title: r.title || '',
    subtitle: r.subtitle || '',
    published_at: r.published_at || r.created_at || '',
    url: `/article/${Number(r.id)}`,
    excerpt: plainTextExcerpt(r.body_head || '', RECENT_RELATED_EXCERPT_CHARS),
  }));
}
