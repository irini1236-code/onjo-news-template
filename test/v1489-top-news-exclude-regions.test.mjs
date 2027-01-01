// v14.89: 홈 ‘탑뉴스’ 제외 지역 — 설정 top_news_exclude_regions(기본 '')
//  · 홈 탑뉴스 자동 선정·분산(diversifyTopNews · pickFeedEditorial)에서 제외 지역(category_slug·category_name·region_primary·region_secondary) 기사를 뺀다.
//  · 6곳 시·군 본청뿐 아니라 그 의회(서산시의회·태안군의회 …)도 함께 제외 — 지역 슬러그(seosan)는 대응표로 한글 이름까지,
//    카테고리·지역 필드가 중립(정치·행정 등)이어도 제목이 그 지역/의회 기사면 뺀다. (논산시의회·홍성군의회·충남도의회·세종시의회는 통과)
//  · 편집국이 직접 ‘탑뉴스’(is_top_news=1)로 체크한 기사는 수동 의도이므로 그대로 맨 앞에 둔다.
//  · 지역뉴스 메뉴·기사·/category/ 목록, 다른 홈 섹션(최신 뉴스·카테고리 등), 커버(헤드라인) 자동 채움은 건드리지 않는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, DEFAULT_SETTINGS, listCategories } from '../src/db.mjs';
import { diversifyTopNews, pickFeedEditorial, topNewsExcludeTokens, isTopNewsExcluded } from '../src/views/home.mjs';
import { settingsPage } from '../src/views/admin.mjs';
import { settingsPost } from '../src/routes/admin.mjs';
import { hashPassword, createSession } from '../src/auth.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const dbSrc = read('src/db.mjs');
const homeSrc = read('src/views/home.mjs');
const readerSrc = read('src/routes/reader.mjs');
const adminViews = read('src/views/admin.mjs');
const adminRoutes = read('src/routes/admin.mjs');

/* ---------------------------------- 소스 가드 ---------------------------------- */
assert.ok(dbSrc.includes("top_news_exclude_regions: ''"), '설정 기본값 top_news_exclude_regions = 빈 값');
assert.ok(homeSrc.includes('export function topNewsExcludeTokens') && homeSrc.includes('export function isTopNewsExcluded'), '제외 판별 헬퍼');
assert.ok(homeSrc.includes("const pool = restOrdered.filter((a) => !topNewsPicked.has(a.id) && !picked.has(a.id) && !isTopNewsExcluded(a, topExclude));"), 'pickFeedEditorial 탑뉴스 자동 후보에서 제외');
assert.ok(homeSrc.includes('diversifyTopNews(tiered, autoTop, { maxPerRegion: TOP_NEWS_MAX_PER_REGION, excludeRegions: topExclude })'), '탑뉴스 분산 호출에 excludeRegions');
assert.ok(homeSrc.includes("export function diversifyTopNews(candidates, limit, { maxPerRegion = 1, excludeRegions = '' } = {})"), 'diversifyTopNews excludeRegions 옵션');
assert.ok(/pickFeedEditorial\(\{[^}]*settings: ctx\.settings[^}]*\}/.test(readerSrc), 'reader: 설정을 pickFeedEditorial 로 전달');
assert.ok(adminViews.includes('name="top_news_exclude_regions"') && adminViews.includes('id="top-news-exclude-regions"') && adminViews.includes('탑뉴스 제외 지역'), '관리자 설정 입력칸(홈 섹션 배치)');
assert.ok(adminRoutes.includes('top_news_exclude_regions: (() => {') && adminRoutes.includes("if (f.top_news_exclude_regions === undefined) return String(cur.top_news_exclude_regions || '');"), '설정 저장: 입력칸이 없으면 기존 값 유지');

/* ---------------------------------- 토큰·판별 ---------------------------------- */
assert.deepEqual(topNewsExcludeTokens('seosan, taean ,, Boryeong'), ['seosan', 'taean', 'boryeong'], '쉼표 구분 · 소문자 · 공백 제거 · 중복 제거');
assert.deepEqual(topNewsExcludeTokens({ top_news_exclude_regions: 'seosan,taean,boryeong,dangjin,gongju,yesan' }), ['seosan', 'taean', 'boryeong', 'dangjin', 'gongju', 'yesan'], '설정 객체에서 읽기');
assert.deepEqual(topNewsExcludeTokens(''), [], '빈 값 → 제외 없음');
assert.deepEqual(topNewsExcludeTokens(undefined), [], 'undefined → 제외 없음');
assert.deepEqual(topNewsExcludeTokens('서산, 태안'), ['서산', '태안'], '한글 지역명 토큰');

const tokens = topNewsExcludeTokens('seosan,taean,boryeong,dangjin,gongju,yesan');
assert.equal(isTopNewsExcluded({ category_slug: 'seosan', category_name: '서산시' }, tokens), true, 'category_slug 일치');
assert.equal(isTopNewsExcluded({ category_slug: 'taean', category_name: '태안군' }, tokens), true, 'category_slug 일치(태안군 taean)');
assert.equal(isTopNewsExcluded({ region_primary: '충청남도', region_secondary: '보령시' }, tokens), true, 'region_secondary 일치(보령 ↔ 보령시)');
assert.equal(isTopNewsExcluded({ region_primary: '서산시' }, tokens), true, 'region_primary 일치');
assert.equal(isTopNewsExcluded({ category_slug: 'chungnam', category_name: '충남도' }, tokens), false, '충남도는 제외 아님');
assert.equal(isTopNewsExcluded({ category_slug: 'sejong', category_name: '세종시' }, tokens), false, '세종시는 제외 아님');
assert.equal(isTopNewsExcluded({ category_slug: 'politics', category_name: '정치·행정' }, tokens), false, '정치·행정은 제외 아님');
assert.equal(isTopNewsExcluded({ category_slug: 'seosan' }, []), false, '토큰 없으면 제외 없음');
assert.equal(isTopNewsExcluded({ category_name: '서산시' }, topNewsExcludeTokens('서산')), true, '한글 토큰 서산 ↔ 서산시');
assert.equal(isTopNewsExcluded({ category_name: '천안시' }, topNewsExcludeTokens('서산')), false, '다른 지역은 아님');

/* ---------------------------------- 6곳 의회도 함께 제외 · 다른 의회는 통과 ---------------------------------- */
const sixTokens = topNewsExcludeTokens('seosan,taean,boryeong,dangjin,gongju,yesan,서산시의회,태안군의회,보령시의회,당진시의회,공주시의회,예산군의회');
assert.equal(sixTokens.length, 12, '6곳 + 6곳 의회 = 12토큰');
// 본청·의회 — 카테고리/지역 필드로
assert.equal(isTopNewsExcluded({ category_name: '서산시의회' }, tokens), true, '카테고리 서산시의회');
assert.equal(isTopNewsExcluded({ category_name: '태안군의회' }, tokens), true, '카테고리 태안군의회');
assert.equal(isTopNewsExcluded({ region_secondary: '공주시의회' }, tokens), true, '지역 필드 공주시의회');
assert.equal(isTopNewsExcluded({ category_slug: 'seosan' }, sixTokens), true, '슬러그 seosan');
// 제목 접두사·의회 이름 — 카테고리가 중립(정치·행정)이어도
for (const nm of ['서산시의회', '태안군의회', '보령시의회', '당진시의회', '공주시의회', '예산군의회']) assert.equal(isTopNewsExcluded({ category_slug: '', category_name: '', region_primary: '', region_secondary: '', title: `${nm}, 올해 첫 임시회 개최` }, tokens), true, `제목 접두사 ${nm}`);
assert.equal(isTopNewsExcluded({ title: '[포토] 서산시의회 의원들이 본회의장에서', category_name: '포토뉴스', category_slug: 'photo' }, tokens), true, '제목 [포토] 서산시의회');
assert.equal(isTopNewsExcluded({ title: '서산시, 겨울철 도로 제설 돌입', category_name: '정치·행정', category_slug: 'politics' }, tokens), true, '제목 접두사 서산시');
assert.equal(isTopNewsExcluded({ title: '태안군, 관광객 100만 돌파', category_name: '정치·행정', category_slug: 'politics' }, tokens), true, '제목 접두사 태안군');
assert.equal(isTopNewsExcluded({ title: '예산군, 사과 축제 개최', category_name: '정치·행정' }, tokens), true, '제목 접두사 예산군');
// 6곳 의회가 아닌 의회는 반드시 통과
for (const [title, cat] of [
  ['논산시의회, 청년 조례 제정', '정치·행정'], ['홍성군의회, 내년도 예산안 심사', '정치·행정'], ['충남도의회, 행정사무감사 돌입', '정치·행정'], ['세종시의회, 2027년 예산안 처리', '정치·행정'],
]) assert.equal(isTopNewsExcluded({ title, category_name: cat, category_slug: 'politics' }, sixTokens), false, `통과: ${title}`);
for (const nm of ['논산시의회', '홍성군의회', '충남도의회', '세종시의회']) assert.equal(isTopNewsExcluded({ category_name: nm, title: `${nm} 소식` }, sixTokens), false, `카테고리 통과: ${nm}`);
assert.equal(isTopNewsExcluded({ category_slug: 'nonsan', category_name: '논산시의회', title: '논산시의회' }, sixTokens), false, '논산시(시의회 포함) 통과');
assert.equal(isTopNewsExcluded({ category_slug: 'hongseong', category_name: '홍성군', title: '홍성군, 축제' }, sixTokens), false, '홍성군 통과');
assert.equal(isTopNewsExcluded({ category_slug: 'chungnam', category_name: '충남도', title: '충남도, 내년 예산 편성' }, sixTokens), false, '충남도 통과');
// 오탐 방지 — ‘예산 편성’ 같은 낱말·제목 중간의 지역명은 제외하지 않는다
assert.equal(isTopNewsExcluded({ title: '예산 편성안 통과…복지 확대', category_name: '경제', category_slug: 'economy' }, tokens), false, '제목 "예산 편성…" 오탐 없음');
assert.equal(isTopNewsExcluded({ title: '공주 문화재 야행 개막', category_name: '문화', category_slug: 'culture' }, tokens), false, '지역명이 제목 중간에만 있으면 제외 안 함(접두사 규칙)');

/* ---------------------------------- diversifyTopNews ---------------------------------- */
const mk = (id, over = {}) => ({ id, title: `기사 ${id}`, article_type: 'news', image: '/uploads/a.webp', category_slug: 'chungnam', category_name: '충남도', region_primary: '', region_secondary: '', published_at: '2026-12-31T00:00:00.000Z', is_top_news: 0, ...over, region_secondary: over.region_secondary !== undefined ? over.region_secondary : (over.category_name || '충남도') }); // 지역 버킷을 기사마다 다르게(이름) 두어 분산이 지역별 1건씩 고르게 함
const cands = [
  mk(1, { category_slug: 'seosan', category_name: '서산시' }),
  mk(2, { category_slug: 'taean', category_name: '태안군' }),
  mk(3, { category_slug: 'boryeong', category_name: '보령시' }),
  mk(4, { category_slug: 'dangjin', category_name: '당진시' }),
  mk(5, { category_slug: 'gongju', category_name: '공주시' }),
  mk(6, { category_slug: 'yesan', category_name: '예산군' }),
  mk(7, { category_slug: 'cheonan', category_name: '천안시' }),
  mk(8, { category_slug: 'sejong', category_name: '세종시' }),
  mk(9, { category_slug: 'politics', category_name: '정치·행정' }),
  mk(10, { category_slug: 'chungnam', category_name: '충남도' }),
];
const excludedSetting = 'seosan,taean,boryeong,dangjin,gongju,yesan';
const without = diversifyTopNews(cands, 6, { maxPerRegion: 1 });
assert.deepEqual(without.map((a) => a.id), [1, 2, 3, 4, 5, 6], '제외 없을 때는 서산·태안·보령·당진·공주·예산이 먼저 들어간다');
const withEx = diversifyTopNews(cands, 6, { maxPerRegion: 1, excludeRegions: excludedSetting });
assert.deepEqual(withEx.map((a) => a.id), [7, 8, 9, 10], '제외 지역(서산·태안·보령·당진·공주·예산)은 후보에서 빠짐 — 남은 기사만');
assert.ok(withEx.every((a) => !['seosan', 'taean', 'boryeong', 'dangjin', 'gongju', 'yesan'].includes(a.category_slug)), '제외 지역 0건');
// 자리가 남을 때의 폴백(무제한)도 제외 지역을 되살리지 않는다
const tight = [mk(21, { category_slug: 'seosan', category_name: '서산시' }), mk(22, { category_slug: 'taean', category_name: '태안군' }), mk(23, { category_slug: 'sejong', category_name: '세종시' })];
assert.deepEqual(diversifyTopNews(tight, 5, { maxPerRegion: 1, excludeRegions: excludedSetting }).map((a) => a.id), [23], '폴백에서도 제외 지역 미포함');
assert.deepEqual(diversifyTopNews([mk(31, { region_primary: '충청남도', region_secondary: '서산시' }), mk(32)], 5, { excludeRegions: '서산' }).map((a) => a.id), [32], '지역 필드로도 제외');

/* ---------------------------------- pickFeedEditorial — 탑뉴스에서만 제외 ---------------------------------- */
const settings = { top_news_exclude_regions: excludedSetting };
const all = [
  mk(101, { category_slug: 'seosan', category_name: '서산시', published_at: '2026-12-31T09:00:00.000Z' }),
  mk(102, { category_slug: 'taean', category_name: '태안군', published_at: '2026-12-31T08:50:00.000Z' }),
  mk(103, { category_slug: 'politics', category_name: '정치·행정', published_at: '2026-12-31T08:40:00.000Z' }),
  mk(104, { category_slug: 'chungnam', category_name: '충남도', published_at: '2026-12-31T08:30:00.000Z' }),
  mk(105, { category_slug: 'sejong', category_name: '세종시', published_at: '2026-12-31T08:20:00.000Z' }),
  mk(106, { category_slug: 'cheonan', category_name: '천안시', published_at: '2026-12-31T08:10:00.000Z' }),
];
// 커버(헤드라인) 자리는 전용 4건으로 채워 — 커버 자동 채움이 탑뉴스 후보를 먹지 않게 한다(템플릿·시사픽 두 구현 공통).
const heroFix = [
  mk(901, { title: '헤드라인 하나', region_secondary: '서울', published_at: '2026-12-31T10:30:00.000Z' }),
  mk(902, { title: '헤드라인 둘', region_secondary: '경기', published_at: '2026-12-31T10:20:00.000Z' }),
  mk(903, { title: '헤드라인 셋', region_secondary: '부산', published_at: '2026-12-31T10:10:00.000Z' }),
  mk(904, { title: '헤드라인 넷', region_secondary: '대구', published_at: '2026-12-31T10:00:00.000Z' }),
];
const designated = [mk(101, { is_top_news: 1, category_slug: 'seosan', category_name: '서산시', published_at: '2026-12-31T09:00:00.000Z' })]; // 편집국이 직접 체크한 탑뉴스(서산)
const d = { top: all[0], rest: all.slice(1), all, hero: heroFix, topNewsDesignated: designated, settings };
const ed = pickFeedEditorial(d, { heroCount: 4, topCount: 8 });
assert.deepEqual(ed.heroSlides.map((a) => a.id), [901, 902, 903, 904], '커버는 전용 헤드라인 4건');
assert.equal(ed.topNews[0].id, 101, '직접 체크한 탑뉴스(is_top_news)는 제외 지역이어도 그대로 맨 앞');
assert.ok(ed.topNews.some((a) => a.id === 103) && ed.topNews.some((a) => a.id === 104) && ed.topNews.some((a) => a.id === 105), '제외 아닌 기사는 탑뉴스에 들어감');
assert.ok(!ed.topNews.some((a) => a.id === 102), '자동 채움에서 태안(제외 지역) 기사는 빠짐');
assert.equal(ed.topNews.filter((a) => a.id === 101).length, 1, '직접 체크 기사는 한 번만');
// 지정 탑뉴스가 없을 때 — 자동 채움에서 서산(101)·태안(102)이 모두 빠진다
const dNoDes = { top: all[0], rest: all.slice(1), all, hero: heroFix, topNewsDesignated: [], settings };
const ed2 = pickFeedEditorial(dNoDes, { heroCount: 4, topCount: 8 });
assert.ok(!ed2.topNews.some((a) => a.id === 101 || a.id === 102), '탑뉴스 자동 채움에는 제외 지역(서산·태안) 없음');
assert.ok(ed2.topNews.some((a) => a.id === 103) && ed2.topNews.some((a) => a.id === 106), '나머지 기사로 탑뉴스가 채워짐');
// 커버(헤드라인) 자동 채움은 제외 지역 제한 없음 — 설정이 있어도 서산 기사가 커버로 올 수 있다
const dNoHero = { top: all[0], rest: all.slice(1), all, hero: [], topNewsDesignated: [], settings };
const ed3 = pickFeedEditorial(dNoHero, { heroCount: 1, topCount: 8 });
assert.ok(ed3.heroSlides.some((a) => a.id === 101), '커버 자동 채움은 그대로(서산 기사 가능)');
assert.ok(!ed3.topNews.some((a) => a.id === 102), '탑뉴스 자동 채움에는 제외 지역(태안) 없음');
// 설정이 비어 있으면 예전처럼 동작 — 태안 기사가 탑뉴스에 들어간다
const edNone = pickFeedEditorial({ ...dNoDes, settings: {} }, { heroCount: 4, topCount: 8 });
assert.ok(edNone.topNews.some((a) => a.id === 102), '제외 설정 없으면 태안 기사도 탑뉴스 후보');
assert.ok(edNone.topNews.some((a) => a.id === 101), '제외 설정 없으면 서산 기사도 탑뉴스 후보');

// 6곳 의회 기사는 탑뉴스 자동 채움에서 빠지고, 다른 의회 기사는 들어간다
const councilArticles = [
  mk(201, { category_slug: 'politics', category_name: '정치·행정', title: '서산시의회, 청년 조례 제정', region_secondary: '서울A', published_at: '2026-12-31T09:30:00.000Z' }),
  mk(202, { category_slug: 'politics', category_name: '정치·행정', title: '논산시의회, 청년 조례 제정', region_secondary: '서울B', published_at: '2026-12-31T09:20:00.000Z' }),
  mk(203, { category_slug: 'politics', category_name: '정치·행정', title: '세종시의회, 예산안 처리', region_secondary: '서울C', published_at: '2026-12-31T09:10:00.000Z' }),
  mk(204, { category_slug: 'politics', category_name: '정치·행정', title: '홍성군의회, 내년도 예산안 심사', region_secondary: '서울D', published_at: '2026-12-31T09:00:00.000Z' }),
  mk(205, { category_slug: 'politics', category_name: '정치·행정', title: '충남도의회, 행정사무감사 돌입', region_secondary: '서울E', published_at: '2026-12-31T08:50:00.000Z' }),
  mk(206, { category_slug: 'politics', category_name: '정치·행정', title: '예산군의회, 의원 간담회', region_secondary: '서울F', published_at: '2026-12-31T08:40:00.000Z' }),
];
const edC = pickFeedEditorial({ top: councilArticles[0], rest: councilArticles.slice(1), all: councilArticles, hero: heroFix, topNewsDesignated: [], settings: { top_news_exclude_regions: 'seosan,taean,boryeong,dangjin,gongju,yesan,예산군의회' } }, { heroCount: 4, topCount: 8 });
const edCIds = edC.topNews.map((a) => a.id);
assert.ok(!edCIds.includes(201) && !edCIds.includes(206), '탑뉴스 자동: 서산시의회(슬러그 서산 대응)·예산군의회(토큰 직접 지정) 제외');
for (const id of [202, 203, 204, 205]) assert.ok(edCIds.includes(id), `탑뉴스 통과: ${id}`);

/* ---------------------------------- 관리자 설정 저장·화면 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
assert.equal(DEFAULT_SETTINGS.top_news_exclude_regions, '', '템플릿 기본값 빈 값');
const t0 = '2026-12-30T03:00:00.000Z';
const uid = Number(db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, permissions, created_at) VALUES (?,?,?,?,?,?,?)').run('admin', hashPassword('pw-test-123'), '관리자', 'admin@test.kr', 'admin', '{}', t0).lastInsertRowid);
const tok = createSession(db, uid);
db.prepare("INSERT INTO settings (key, value) VALUES ('site_name','테스트뉴스') ON CONFLICT(key) DO UPDATE SET value='테스트뉴스'").run();
const server = http.createServer(async (req, res) => {
  req.headers.origin = req.headers.origin || (req.headers.host ? `http://${req.headers.host}` : '');
  const user = { id: uid, username: 'admin', displayName: '관리자', role: 'admin', permissions: '{}', token: tok };
  const ctx = { req, res, db, tenant: { slug: 'test', db }, user, query: new URLSearchParams(), categories: listCategories(db), now: '2027-01-01T01:00:00.000Z', settings: getAllSettings(db), method: req.method };
  if (req.method === 'POST' && new URL(req.url, 'http://x').pathname === '/admin/settings') return settingsPost(ctx);
  res.writeHead(404); res.end('nf');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = async (fields) => {
  const r = await fetch(base + '/admin/settings', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${tok}` }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: decodeURIComponent((r.headers.get('location') || '').replace(/\+/g, ' ')) };
};
try {
  let r = await post({ _csrf: tok, site_name: '테스트뉴스', top_news_exclude_regions: ' Seosan, taean ,seosan, Boryeong,dangjin,gongju,yesan' });
  assert.equal(r.status, 302); assert.ok(!r.loc.includes('err=1'), r.loc);
  assert.equal(getAllSettings(db).top_news_exclude_regions, 'seosan,taean,boryeong,dangjin,gongju,yesan', '저장: 소문자·공백 제거·중복 제거');
  r = await post({ _csrf: tok, site_name: '테스트뉴스' });
  assert.equal(getAllSettings(db).top_news_exclude_regions, 'seosan,taean,boryeong,dangjin,gongju,yesan', '입력칸 없는 저장은 기존 값 유지');
  r = await post({ _csrf: tok, site_name: '테스트뉴스', top_news_exclude_regions: '' });
  assert.equal(getAllSettings(db).top_news_exclude_regions, '', '빈 값 저장 → 제외 없음');
  await post({ _csrf: tok, site_name: '테스트뉴스', top_news_exclude_regions: '서산,태안' });
  assert.equal(getAllSettings(db).top_news_exclude_regions, '서산,태안', '한글 지역명 저장');
  // 굿뉴스365 적용값 — 6곳 + 6곳 의회
  const gnValue = 'seosan,taean,boryeong,dangjin,gongju,yesan,서산시의회,태안군의회,보령시의회,당진시의회,공주시의회,예산군의회';
  await post({ _csrf: tok, site_name: '테스트뉴스', top_news_exclude_regions: gnValue });
  assert.equal(getAllSettings(db).top_news_exclude_regions, gnValue, '6곳 + 6곳 의회 저장');
  assert.equal(topNewsExcludeTokens(getAllSettings(db)).length, 12, '토큰 12개');
  const page = settingsPage({ settings: { ...getAllSettings(db), site_name: '테스트뉴스' }, user: { role: 'admin', username: 'admin', displayName: '관리자', token: 't' }, csrf: 't', storage: null, categories: listCategories(db), query: new URLSearchParams() });
  assert.ok(page.includes('name="top_news_exclude_regions"') && page.includes(`value="${gnValue}"`), '설정 화면에 저장값 표시');
} finally {
  server.close(); db.close();
}

console.log('PASS v1489 top_news_exclude_regions: 탑뉴스 자동 선정·분산에서 제외 지역(슬러그·이름·지역 필드·제목 접두사)과 6곳 의회 제외 · 논산/홍성/충남도/세종 의회는 통과 · 직접 체크 is_top_news 는 예외 · 커버·다른 섹션·지역 목록 그대로 · 설정 저장 검증');
