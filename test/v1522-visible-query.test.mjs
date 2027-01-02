// v15.22: 공개 기사 정렬 쿼리 고속화(3곳 공통) — 280,595건 TEMP B-TREE 정렬 제거.
//   visibleArticles · listVisibleArticles · ranking · breakingItems · headlineStories · mediaArticles 폴백 · lastEdited 가
//   기존 SQL 과 결과(행·순서)가 100% 같은지 다양한 상태(발행·발행시각 없음·공개 엠바고·미공개 엠바고·초안·부카테고리·비율)로 대조한다.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, VISIBLE_SQL, EFFECTIVE_TIME_SQL } from '../src/db.mjs';
import * as store from '../src/store.mjs';

const db = new DatabaseSync(':memory:');
initSchema(db);
const T = (s) => `2027-01-${s}T00:00:00.000Z`;
const now = T('02');
const cats = [['news', '뉴스', null], ['politics', '정치', null], ['local', '지역', null], ['sejong', '세종', 'local'], ['small', '작은칸', null], ['big', '큰칸', null], ['empty', '빈칸', null]];
for (const [slug, name] of cats) {
  const parent = cats.find((c) => c[0] === name) ? null : (name === '세종' ? db.prepare("SELECT id FROM categories WHERE slug='local'").get().id : null);
  db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?, ?, ?, ?, ?)').run(slug, name, 1, parent, now);
}
const id = (slug) => db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug).id;

const ins = db.prepare(`INSERT INTO articles (title, subtitle, body, category_id, secondary_category_id, status, embargo_at, published_at, created_at, updated_at, image, views, reporter, article_type, video_url, is_top, is_top_news, is_breaking, is_main_photo, is_main_video, source)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin')`);
let seq = 0;
function add(o = {}) {
  seq += 1;
  ins.run(o.title || `기사 ${seq}`, o.subtitle || '', o.body || `<p>본문 ${seq}</p>`, o.cat ?? id('news'), o.sec ?? null,
    o.status || 'published', o.embargo ?? null, o.pub === undefined ? T(String(1 + (seq % 9)).padStart(2, '0')) : o.pub,
    o.created || T('01'), o.updated || T('01'), o.image || '', o.views ?? 0, o.reporter || '기자',
    o.type || 'news', o.video || '', o.top ?? 0, o.topNews ?? 0, o.breaking ?? 0, o.photo ?? 0, o.mainVideo ?? 0);
}

// ① 기본기사 — 발행시각 있는 published(대부분) · 발행시각 없는 published · 공개 엠바고 · 미공개 엠바고 · 초안
add({ cat: id('news'), views: 5, pub: T('01'), top: 1 });
add({ cat: id('news'), views: 50, pub: T('01') });
add({ cat: id('politics'), views: 30, pub: T('01'), breaking: 1 });
add({ cat: id('small'), views: 10, pub: T('01') });
add({ cat: id('small'), views: 70, pub: null, created: T('01') });               // published_at NULL
add({ cat: id('small'), status: 'embargo', embargo: T('01'), pub: null, views: 99 }); // 공개된 엠바고
add({ cat: id('small'), status: 'embargo', embargo: T('05'), pub: null, views: 999 }); // 미공개 엠바고
add({ cat: id('small'), status: 'draft', pub: T('01'), views: 888 });
add({ cat: id('news'), sec: id('politics'), views: 20, pub: T('01') });            // 부카테고리
add({ cat: id('news'), type: 'video', video: 'https://www.youtube.com/shorts/abcdefghijk', mainVideo: 1, views: 40, pub: T('01') });
add({ cat: id('news'), type: 'photo', photo: 1, views: 15, pub: T('01') });
add({ cat: id('sejong'), views: 12, pub: T('01') });
// 같은 시각·같은 조회수 동점(정렬 tie-break: effective DESC, id DESC)
add({ cat: id('news'), views: 30, pub: T('01') });
add({ cat: id('politics'), views: 30, pub: T('01'), breaking: 1 });
// ② 큰 카테고리(>1500) — 카테고리 인덱스 후보 경로가 아닌 순서 인덱스 경로를 타게 한다
for (let i = 0; i < 1600; i += 1) add({ cat: id('big'), views: i % 13, pub: T(String(1 + (i % 9)).padStart(2, '0')) });
add({ cat: id('big'), status: 'embargo', embargo: T('01'), pub: null, views: 3 });
add({ cat: id('big'), status: 'draft', pub: T('02'), views: 777 });

const ORDER = `ORDER BY ${EFFECTIVE_TIME_SQL} DESC, a.id DESC`;
function legacyVisible(nowStr, { where = [], params = [], limit = 50, offset = 0 } = {}) {
  const cond = [VISIBLE_SQL, ...where].join(' AND ');
  return db.prepare(`SELECT a.id FROM articles a WHERE ${cond} ${ORDER} LIMIT ? OFFSET ?`).all(nowStr, ...params, limit, offset).map((r) => r.id);
}
const idsOf = (rows) => rows.map((r) => r.id);
function check(name, got, want) { assert.deepEqual(idsOf(got), want, name); }

for (const [limit, offset] of [[5, 0], [5, 3], [50, 0], [10, 8]]) {
  check(`visibleArticles all ${limit}/${offset}`, store.visibleArticles(db, now, { limit, offset }), legacyVisible(now, { limit, offset }));
  check(`listVisibleArticles all ${limit}/${offset}`, store.listVisibleArticles(db, now, { limit, offset }), legacyVisible(now, { limit, offset }));
}
for (const limit of [3, 20]) {
  check(`visibleArticles categoryId small(<=1500 후보 경로) ${limit}`, store.visibleArticles(db, now, { categoryId: id('small'), limit }), legacyVisible(now, { where: ['(a.category_id = ? OR a.secondary_category_id = ?)'], params: [id('small'), id('small')], limit }));
  check(`visibleArticles categoryId big(>1500 순서 경로) ${limit}`, store.visibleArticles(db, now, { categoryId: id('big'), limit }), legacyVisible(now, { where: ['(a.category_id = ? OR a.secondary_category_id = ?)'], params: [id('big'), id('big')], limit }));
  check(`listVisibleArticles categoryId big ${limit}`, store.listVisibleArticles(db, now, { categoryIds: [id('big')], limit }), legacyVisible(now, { where: ['(a.category_id IN (?) OR a.secondary_category_id IN (?))'], params: [id('big'), id('big')], limit }));
  check(`visibleArticles categoryIds local+sejong ${limit}`, store.visibleArticles(db, now, { categoryIds: [id('local'), id('sejong')], limit }), legacyVisible(now, { where: ['(a.category_id IN (?,?) OR a.secondary_category_id IN (?,?))'], params: [id('local'), id('sejong'), id('local'), id('sejong')], limit }));
  check(`visibleArticles empty category ${limit}`, store.visibleArticles(db, now, { categoryId: id('empty'), limit }), legacyVisible(now, { where: ['(a.category_id = ? OR a.secondary_category_id = ?)'], params: [id('empty'), id('empty')], limit }));
  check(`visibleArticles articleType video ${limit}`, store.visibleArticles(db, now, { articleType: 'video', limit }), legacyVisible(now, { where: ['a.article_type = ?'], params: ['video'], limit }));
  check(`visibleArticles mainPhoto ${limit}`, store.visibleArticles(db, now, { mainPhoto: true, limit }), legacyVisible(now, { where: ['a.is_main_photo = 1'], limit }));
  check(`visibleArticles mainVideo ${limit}`, store.visibleArticles(db, now, { mainVideo: true, limit }), legacyVisible(now, { where: ['a.is_main_video = 1'], limit }));
  check(`visibleArticles excludeId ${limit}`, store.visibleArticles(db, now, { excludeId: 3, limit }), legacyVisible(now, { where: ['a.id != ?'], params: [3], limit }));
  check(`visibleArticles category+secondary exclude ${limit}`, store.visibleArticles(db, now, { categoryId: id('news'), articleType: 'news', limit }), legacyVisible(now, { where: ['(a.category_id = ? OR a.secondary_category_id = ?)', 'a.article_type = ?'], params: [id('news'), id('news'), 'news'], limit }));
}
// categoryId + categoryIds 둘 다 (교집합)
check('visibleArticles both categoryId & categoryIds', store.visibleArticles(db, now, { categoryId: id('politics'), categoryIds: [id('news'), id('politics'), id('small')], limit: 20 }),
  legacyVisible(now, { where: ['(a.category_id = ? OR a.secondary_category_id = ?)', '(a.category_id IN (?,?,?) OR a.secondary_category_id IN (?,?,?))'], params: [id('politics'), id('politics'), id('news'), id('politics'), id('small'), id('news'), id('politics'), id('small')], limit: 20 }));

// ③ ranking — 최근 N일 views DESC, effective DESC, id DESC (동점 tie-break 포함) + 최근 부족 시 폴백
function legacyRanking(nowStr, limit = 7, days = 15) {
  const cutoff = new Date(Date.parse(nowStr) - days * 86400000).toISOString();
  const out = db.prepare(`SELECT a.id FROM articles a WHERE ${VISIBLE_SQL} AND ${EFFECTIVE_TIME_SQL} >= ? ORDER BY a.views DESC, ${EFFECTIVE_TIME_SQL} DESC, a.id DESC LIMIT ?`).all(nowStr, cutoff, limit).map((r) => r.id);
  if (out.length >= limit) return out;
  const seen = new Set(out);
  const fill = db.prepare(`SELECT a.id FROM articles a WHERE ${VISIBLE_SQL} ORDER BY a.views DESC, ${EFFECTIVE_TIME_SQL} DESC, a.id DESC LIMIT ?`).all(nowStr, limit + out.length).map((r) => r.id);
  for (const x of fill) { if (out.length >= limit) break; if (!seen.has(x)) { out.push(x); seen.add(x); } }
  return out;
}
check('ranking recent 7', store.ranking(db, now, 7, 15), legacyRanking(now, 7, 15));
check('ranking recent 3', store.ranking(db, now, 3, 15), legacyRanking(now, 3, 15));
check('ranking fallback (window empty)', store.ranking(db, T('02'), 7, 0.00001).length ? store.ranking(db, T('02'), 7, 0.00001) : [], legacyRanking(T('02'), 7, 0.00001));
const farNow = '2028-01-01T00:00:00.000Z';
check('ranking fallback far future', store.ranking(db, farNow, 7, 15), legacyRanking(farNow, 7, 15));

// ④ lastEdited — 공개 기사 중 가장 최근 updated_at (인덱스 거꾸로 1건)
add({ cat: id('news'), pub: T('01'), updated: T('02'), views: 1 }); // 가장 최근 공개
add({ cat: id('news'), status: 'draft', pub: T('01'), updated: '2027-01-09T00:00:00.000Z', views: 1 }); // 초안(제외)
add({ cat: id('news'), status: 'embargo', embargo: '2027-12-31T00:00:00.000Z', pub: null, updated: '2027-01-10T00:00:00.000Z', views: 1 }); // 미공개 엠바고(제외)
add({ cat: id('news'), status: 'embargo', embargo: T('01'), pub: null, updated: '2027-01-08T00:00:00.000Z', views: 1 }); // 공개 엠바고(포함 → 최댓값)
const wantEdited = db.prepare(`SELECT MAX(a.updated_at) AS t FROM articles a WHERE ${VISIBLE_SQL}`).get(now).t;
assert.equal(store.lastEdited(db, now), wantEdited, 'lastEdited equals legacy MAX(updated_at)');

// ⑤ breakingItems · headlineStories — 기존 SQL 결과와 동일
const legacyBreaking = (() => {
  const out = []; const seen = new Set();
  const addR = (rows) => { for (const r of rows) { if (out.length >= 8) break; if (seen.has(r.id)) continue; seen.add(r.id); out.push(r.id); } };
  addR(db.prepare(`SELECT a.id FROM articles a WHERE ${VISIBLE_SQL} AND a.is_breaking = 1 ${ORDER} LIMIT ?`).all(now, 8));
  if (out.length < 8) addR(db.prepare(`SELECT a.id FROM articles a WHERE ${VISIBLE_SQL} ${ORDER} LIMIT ?`).all(now, 8 + out.length));
  return out;
})();
assert.deepEqual(idsOf(store.breakingItems(db, now, 8)), legacyBreaking, 'breakingItems equals legacy');
assert.deepEqual(idsOf(store.headlineStories(db, now, 4)), legacyVisible(now, { where: ['a.is_top = 1'], limit: 4 }), 'headlineStories designated equals legacy');
db.prepare('UPDATE articles SET is_top = 0').run(); // 헤드라인 지정이 하나도 없을 때 → 최신 공개 기사 폴백
assert.deepEqual(idsOf(store.headlineStories(db, now, 4)), legacyVisible(now, { limit: 4 }), 'headlineStories fallback equals latest visible');

// ⑥ mediaArticles 서랍 미준비 폴백(SQL 경로) — 기존 미디어 범위 SQL 과 동일
const legacyMedia = (flag, limit, shape = null) => {
  const scope = flag === 'is_main_photo' ? "(a.article_type = 'photo' OR a.is_main_photo = 1)" : "(a.article_type = 'video' OR (a.video_url IS NOT NULL AND TRIM(a.video_url) <> '') OR a.is_main_video = 1)";
  return db.prepare(`SELECT a.id FROM articles a WHERE ${VISIBLE_SQL} AND ${scope} ${ORDER} LIMIT ?`).all(now, limit).map((r) => r.id);
};
assert.deepEqual(idsOf(store.mediaArticles(db, now, { flag: 'is_main_video', limit: 5 })), legacyMedia('is_main_video', 5), 'mediaArticles video fallback equals legacy');
assert.deepEqual(idsOf(store.mediaArticles(db, now, { flag: 'is_main_photo', limit: 5 })), legacyMedia('is_main_photo', 5), 'mediaArticles photo fallback equals legacy');

// ⑥b sitemapArticles — 기존 정렬 SQL 과 id 순서 동일
for (const [lim, off] of [[5, 0], [7, 4], [10, 1590]]) {
  const got = store.sitemapArticles(db, now, { limit: lim, offset: off }).map((r) => r.id);
  assert.deepEqual(got, legacyVisible(now, { limit: lim, offset: off }), `sitemapArticles ${lim}/${off}`);
}

// ⑦ countVisible 은 기존 결과 그대로
const legacyCount = (extra = '', params = []) => db.prepare(`SELECT COUNT(*) AS n FROM articles a WHERE ${VISIBLE_SQL}${extra}`).get(now, ...params).n;
assert.equal(store.countVisible(db, now), legacyCount(), 'countVisible all');
assert.equal(store.countVisible(db, now, { categoryIds: [id('local'), id('sejong')] }), legacyCount(' AND (a.category_id IN (?,?) OR a.secondary_category_id IN (?,?))', [id('local'), id('sejong'), id('local'), id('sejong')]), 'countVisible local+sejong');

db.close();
console.log('PASS: v15.22 공개 기사 정렬 쿼리 고속화 — visibleArticles/listVisibleArticles/ranking/breaking/headline/media/lastEdited/countVisible 이 기존 SQL 과 100% 동일');
