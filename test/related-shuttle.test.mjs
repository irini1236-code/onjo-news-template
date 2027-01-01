// v14.68: 관련기사 접힘/펼침 + 좌우 셔틀 박스(자동 추천 ↔ 선택) — 본문 내용 유사도(FTS5 bm25) 추천 · 지명 불용어 제외
//        · POST JSON + CSRF · 기존 수동 related_ids 저장 호환 · 모바일/마크업/캐시버스터
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import * as store from '../src/store.mjs';
import { editorPage } from '../src/views/admin.mjs';
import * as adminRoutes from '../src/routes/admin.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const now = '2026-12-31T01:00:00.000Z';

/* ---------------------------------- 1) 핵심어 추출 — 지명·상투어 제외 · 조사 제거 ---------------------------------- */
{
  const kws = store.extractSuggestKeywords({
    title: '세종시, 아인하우스 기능보강사업 완료',
    subtitle: '충남·세종시가 함께한 복권기금 사업',
    tags: '세종시, 아인하우스',
    body: '<p>세종시가 복권기금을 활용해 아인하우스 기능보강사업을 완료했다. 굿뉴스365 기자가 밝혔다. 이번 사업은 세종시가 추진한 것이다.</p>',
  });
  const terms = kws.map((k) => k.term);
  for (const good of ['아인하우스', '기능보강사업', '복권기금']) assert.ok(terms.includes(good), '본문 핵심어 유지: ' + good + ' / ' + terms.join(','));
  for (const bad of ['세종', '세종시', '충남', '굿뉴스365', '기자', '밝혔다', '사업', '추진', '이번', '활용해', '투입됐다']) assert.ok(!terms.includes(bad), '지명·상투어 제외: ' + bad);
  assert.ok(!kws.some((k) => /(시청|시의회|교육청)$/.test(k.term)), '기관명 제외');
  assert.ok(kws[0].term === '아인하우스' && kws[0].weight >= 10, '제목·태그 가중치가 가장 큼: ' + JSON.stringify(kws.slice(0, 3)));
  // 지명뿐인 제목·본문 → 핵심어 없음(엉뚱한 추천 방지)
  const empty = store.extractSuggestKeywords({ title: '세종시 충남', body: '세종시가 밝혔다. 아산시도 추진한다.' });
  assert.equal(empty.length, 0, '지명·상투어만 있으면 핵심어 0개');
}

/* ---------------------------------- 2) 추천 — 본문 내용이 비슷한 기사가 세종시 일반 기사보다 위 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const mkCat = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)');
const cNews = Number(mkCat.run('news', '뉴스', 1, null, now).lastInsertRowid);
const cSoc = Number(mkCat.run('society', '사회', 2, cNews, now).lastInsertRowid);
const ins = db.prepare(`INSERT INTO articles (title, subtitle, body, tags, category_id, reporter, reporter_email, status, published_at, created_at, updated_at, source)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,'admin')`);
let seq = 0;
const addArt = (title, body, extra = {}) => {
  seq += 1;
  const dt = extra.published_at ?? `2026-12-${String((seq % 28) + 1).padStart(2, '0')}T0${seq % 9}:00:00.000Z`;
  const info = ins.run(title, extra.subtitle ?? '', body, extra.tags ?? '', extra.category_id ?? cSoc, '홍길동', 'hong@example.kr', extra.status ?? 'published', dt, dt, dt);
  return Number(info.lastInsertRowid);
};
const target = addArt('세종시, 아인하우스 기능보강사업 완료',
  '세종시가 복권기금을 활용해 아인하우스 기능보강사업을 완료했다. 장애인 거주시설 기능보강사업에 복권기금 3억 원이 투입됐다.',
  { tags: '세종시, 아인하우스' });
const rA = addArt('아인하우스 기능보강사업 준공식 열려', '아인하우스에서 기능보강사업 준공식이 열렸다. 복권기금이 지원됐다.', { published_at: '2026-12-20T01:00:00.000Z' });
const rB = addArt('복권기금으로 장애인 거주시설 개선', '복권기금을 활용한 기능보강사업이 아인하우스에서 진행됐다.', { published_at: '2026-12-21T01:00:00.000Z' });
const rWeak = addArt('아인하우스 자원봉사 활동', '아인하우스에서 자원봉사 활동이 있었다. 세종시 봉사자들이 참여했다.', { published_at: '2026-12-22T01:00:00.000Z' });
const rDraft = addArt('아인하우스 기능보강사업 초안', '아인하우스 기능보강사업 복권기금 초안 본문이다.', { status: 'draft' });
const rSel = addArt('아인하우스 기능보강사업 복권기금 집행', '아인하우스 기능보강사업에 복권기금이 집행됐다.', { published_at: '2026-12-23T01:00:00.000Z' });
const filler = [];
for (let i = 0; i < 60; i += 1) filler.push(addArt(`세종시, ${i + 1}번째 일반 소식`, `세종시가 추진하는 일반 사업 ${i + 1}번 안내입니다. 세종시 시민 여러분의 참여를 바랍니다.`));

const targetRow = store.getArticle(db, target);
const t0 = performance.now();
const res = store.suggestRelatedArticles(db, {
  excludeId: target, title: targetRow.title, subtitle: targetRow.subtitle, tags: targetRow.tags, body: targetRow.body, limit: 15,
});
const elapsed = performance.now() - t0;
assert.ok(elapsed < 200, '추천 응답 200ms 미만: ' + elapsed.toFixed(1) + 'ms');
// 같은 기사·핵심어 반복 요청은 20초 캐시로 즉시 응답
{
  const tc = performance.now();
  const again = store.suggestRelatedArticles(db, { excludeId: target, title: targetRow.title, subtitle: targetRow.subtitle, tags: targetRow.tags, body: targetRow.body, limit: 15 });
  const cachedMs = performance.now() - tc;
  assert.deepEqual(again.items.map((x) => x.id), res.items.map((x) => x.id), '같은 입력 반복 → 같은 결과');
  assert.ok(cachedMs < 20, '반복 요청 캐시 즉시 응답: ' + cachedMs.toFixed(1) + 'ms');
}
assert.ok(res.keywords.length >= 2, '핵심어 2개 이상: ' + res.keywords.join(','));
for (const good of ['아인하우스', '기능보강사업', '복권기금']) assert.ok(res.keywords.includes(good), '추천 핵심어: ' + good);
assert.ok(!res.keywords.includes('세종시') && !res.keywords.includes('세종'), '세종시는 추천 핵심어에서 제외');
const ids = res.items.map((x) => x.id);
assert.ok(!ids.includes(target), '현재 기사 자신 제외');
assert.ok(!ids.includes(rDraft), '발행(published) 기사만 — 초안 제외');
for (const f of filler) assert.ok(!ids.includes(f), '세종시만 겹치는 일반 기사는 추천에 없음');
assert.ok(ids.includes(rA) && ids.includes(rB), '본문 핵심어가 겹치는 기사 포함');
// v14.69: 추천 목록은 최신순(published_at DESC, id DESC) — rSel(12-23) → rWeak(12-22) → rB(12-21) → rA(12-20)
assert.deepEqual(ids.slice(0, 4), [rSel, rWeak, rB, rA], '최신순 정렬: ' + ids.join(','));
assert.ok(res.items.every((x, i) => i === 0 || String(res.items[i - 1].published_at) >= String(x.published_at)), 'published_at 내림차순');
assert.ok(res.items[0].matched.length >= 1 && res.items.some((x) => x.matched.length >= 2), '겹친 핵심어 정보 유지');
// 이미 선택된 기사(excludeIds)·limit
const resSel = store.suggestRelatedArticles(db, { excludeId: target, excludeIds: [rA], title: targetRow.title, tags: targetRow.tags, body: targetRow.body, limit: 15 });
assert.ok(!resSel.items.some((x) => x.id === rA) && resSel.items.some((x) => x.id === rB), '이미 선택된 기사 제외');
assert.ok(store.suggestRelatedArticles(db, { excludeId: target, title: targetRow.title, body: targetRow.body, limit: 1 }).items.length <= 1, 'limit 적용');
assert.ok(store.suggestRelatedArticles(db, { excludeId: target, title: targetRow.title, body: targetRow.body, limit: 999 }).items.length <= 20, '최대 20건');
// 흔한 단어(발행 기사의 0.2% 초과)는 핵심어에서 제외 — ‘일반’은 60개 넘는 기사에 있어 빠진다
const resCommon = store.suggestRelatedArticles(db, { excludeId: target, title: '일반 아인하우스 기능보강사업 완료', tags: '세종시 일반', body: targetRow.body });
assert.ok(resCommon.keywords.includes('아인하우스') && !resCommon.keywords.includes('일반'), '흔한 단어 제외: ' + resCommon.keywords.join(','));
assert.equal(store.suggestRelatedArticles(db, { excludeId: target, title: '', tags: '', body: '' }).items.length, 0, '입력이 비면 빈 추천');

// FTS5 가 없으면 LIKE 폴백으로도 핵심어 겹치는 기사를 찾는다
{
  const db2 = new DatabaseSync(':memory:');
  initSchema(db2);
  db2.exec('DROP TRIGGER IF EXISTS articles_fts_ai; DROP TRIGGER IF EXISTS articles_fts_ad; DROP TRIGGER IF EXISTS articles_fts_au; DROP TABLE IF EXISTS articles_fts;');
  const ins2 = db2.prepare("INSERT INTO articles (title, body, tags, status, published_at, created_at, updated_at, source) VALUES (?,?,?,'published',?,?,?,'admin')");
  const t2 = Number(ins2.run('세종시, 아인하우스 기능보강사업 완료', '복권기금으로 아인하우스 기능보강사업을 완료했다.', '세종시', now, now, now).lastInsertRowid);
  const r2 = Number(ins2.run('아인하우스 기능보강사업 준공', '아인하우스 기능보강사업에 복권기금이 지원됐다.', '', now, now, now).lastInsertRowid);
  ins2.run('세종시 일반 소식', '세종시 일반 사업 안내이다.', '', now, now, now);
  const fb = store.suggestRelatedArticles(db2, { excludeId: t2, title: '세종시, 아인하우스 기능보강사업 완료', tags: '세종시', body: '복권기금으로 아인하우스 기능보강사업을 완료했다.' });
  assert.ok(fb.items.some((x) => x.id === r2), 'FTS5 미지원 LIKE 폴백');
  db2.close();
}

/* ---------------------------------- 3) API — 권한 · CSRF · POST JSON ---------------------------------- */
const settings = getAllSettings(db);
const cats = listCategories(db);
const adminUser = { id: 1, username: 'admin', display_name: '관리자', role: 'hq', token: 'csrf-token-1234567890' };
const readerUser = { id: 2, username: 'reader', display_name: '독자', role: 'reader', token: 'csrf-reader-1234567890' };
const tenant = { slug: 't1', dataDir: '/tmp', uploadsDir: '/tmp' };
let currentUser = adminUser;
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const ctx = { req, res, db, settings: getAllSettings(db), categories: cats, tenant, now, query: u.searchParams, user: currentUser, method: req.method };
  try {
    if (p === '/admin/articles/save' && req.method === 'POST') return await adminRoutes.articleSave(ctx);
    if (p === '/admin/api/articles/search' && req.method === 'GET') return adminRoutes.adminArticleSearch(ctx);
    if (p === '/admin/api/articles/related-suggest' && req.method === 'POST') return await adminRoutes.adminArticleSuggest(ctx);
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
try {
  const postSuggest = (payload, headers = {}) => fetch(base + '/admin/api/articles/related-suggest', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload),
  });
  // CSRF 없음 → 403 csrf
  let r = await postSuggest({ exclude: target, title: targetRow.title, body: targetRow.body });
  assert.equal(r.status, 403); assert.equal((await r.json()).error, 'csrf', 'CSRF 필수');
  // 틀린 CSRF → 403
  r = await postSuggest({ exclude: target, title: targetRow.title }, { 'X-CSRF-Token': 'wrong-token' });
  assert.equal(r.status, 403);
  // 일반독자/비로그인 → 403 forbidden
  currentUser = readerUser;
  r = await postSuggest({ exclude: target, title: targetRow.title }, { 'X-CSRF-Token': readerUser.token });
  assert.equal(r.status, 403); assert.equal((await r.json()).error, 'forbidden', '일반독자 차단');
  currentUser = { id: 0, role: 'reader', token: '' };
  r = await postSuggest({ exclude: target, title: targetRow.title }, { 'X-CSRF-Token': 'x' });
  assert.equal(r.status, 403);
  currentUser = adminUser;
  // 정상 POST JSON + CSRF
  const t1 = performance.now();
  r = await postSuggest({ exclude: target, selected: String(rSel), title: targetRow.title, subtitle: targetRow.subtitle, tags: targetRow.tags, body: targetRow.body }, { 'X-CSRF-Token': adminUser.token });
  const apiMs = performance.now() - t1;
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.ok(j.ok && Array.isArray(j.items) && j.items.length >= 2, '추천 반환: ' + JSON.stringify(j).slice(0, 200));
  assert.ok(j.keywords.includes('아인하우스'), '응답 핵심어');
  assert.ok(!j.items.some((x) => x.id === target || x.id === rSel || x.id === rDraft || filler.includes(x.id)), '자신·선택·초안·무관 기사 제외');
  assert.ok(j.items.some((x) => x.id === rA && x.matched.includes('아인하우스')), '겹친 핵심어 정보 유지');
  assert.deepEqual(j.items.map((x) => x.id).slice(0, 3), [rWeak, rB, rA], 'API 응답도 최신순');
  assert.ok(apiMs < 500, 'API 응답 빠름: ' + apiMs.toFixed(1) + 'ms');
  // 기존 수동 related_ids 저장 호환 — 오른쪽으로 옮긴 id 순서 그대로 저장
  const save = await fetch(base + '/admin/articles/save', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({
      _csrf: adminUser.token, id: String(target), title: targetRow.title, body: targetRow.body, status: 'published', category_primary: String(cNews), related_ids: `${rB},${rA}`,
    }).toString(), redirect: 'manual',
  });
  assert.equal(save.status, 302);
  assert.equal(db.prepare('SELECT related_ids FROM articles WHERE id = ?').get(target).related_ids, `${rB},${rA}`, '수동 related_ids 순서 저장 유지');
} finally {
  await new Promise((r) => server.close(r));
}

/* ---------------------------------- 4) 편집 화면 마크업 — 접힘 + 좌우 셔틀 박스 ---------------------------------- */
{
  const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const relMetaOf = (id) => {
    const a = store.getArticle(db, id);
    const d = String(a.published_at || a.created_at || '').slice(0, 10);
    const dt = new Date(a.published_at || a.created_at);
    const p = new Date(dt.getTime() + 9 * 3600000);
    const pad = (n) => String(n).padStart(2, '0');
    return `#${id} · ${pad(p.getUTCMonth() + 1)}.${pad(p.getUTCDate())} ${pad(p.getUTCHours())}:${pad(p.getUTCMinutes())}`
      + (a.parent_category_name ? ` · ${a.parent_category_name}` : '') + (a.category_name ? ` › ${a.category_name}` : '');
  };
  const art = { ...store.getArticle(db, target), related_ids: `${rA},${rB}` };
  const relatedItems = [rA, rB].map((id) => {
    const a = store.getArticle(db, id);
    return { id: a.id, title: a.title, status: a.status, published_at: a.published_at, created_at: a.created_at, category_name: a.category_name, parent_category_name: a.parent_category_name };
  });
  const html = editorPage({ settings: { ...settings, site_name: '굿뉴스365' }, user: adminUser, csrf: adminUser.token, article: art, categories: cats, isNew: false, query: new URLSearchParams(), reporterOptions: store.reporterNameOptions(db), reporterDirectory: [], relatedItems });
  // 접힘 상태(details — open 속성 없음) + 뱃지 ‘관련기사 · 2건’
  const dStart = html.indexOf('<details class="adm-card related-panel" id="relatedCard"');
  assert.ok(dStart > 0, 'details 관련기사 패널');
  const dOpenTag = html.slice(dStart, html.indexOf('>', dStart));
  assert.ok(!/\sopen(\s|=|$)/.test(dOpenTag), '평상시 접힌 상태(open 없음)');
  assert.ok(html.includes('id="relatedCount"') === false && html.includes('id="relCount">2건<'), '연결 건수 뱃지 2건');
  assert.ok(html.includes('class="related-summary-title">관련기사</span>') && html.includes('related-summary-dot" aria-hidden="true"> · </span>'), '요약: 관련기사 · N건');
  // 데이터 속성
  assert.ok(html.includes('data-suggest-endpoint="/admin/api/articles/related-suggest"'), '추천 엔드포인트');
  assert.ok(html.includes(`data-csrf="${adminUser.token}"`), 'CSRF 토큰(추천 POST 용)');
  assert.ok(html.includes(`data-current-id="${target}"`), '현재 기사 id');
  assert.ok(html.includes('name="related_ids" id="relatedIdsInput" value="' + `${rA},${rB}` + '"'), 'hidden related_ids 동기화 초기값');
  // 좌우 박스 · 검색 · 추천 다시 · 화살표 버튼
  assert.ok(html.includes('rel-box rel-box-left') && html.includes('추천·검색 후보'), '왼쪽 후보 박스');
  assert.ok(html.includes('rel-box rel-box-right') && html.includes('선택된 관련기사'), '오른쪽 선택 박스');
  assert.ok(html.includes('id="relSearchInput"') && html.includes('id="relSearchBtn">검색</button>') && html.includes('id="relSuggestBtn"'), '검색창 + 검색 + 추천 다시');
  assert.ok(html.includes('id="relAddBtn"') && html.includes('추가 →') && html.includes('id="relRemoveBtn"') && html.includes('← 삭제'), '추가 → / ← 삭제 버튼');
  assert.ok(html.includes('↓ 추가') && html.includes('↑ 삭제'), '모바일용 ↓ 추가 / ↑ 삭제 라벨');
  assert.ok(html.includes('data-rel-add-selected') && html.includes('data-rel-remove-selected'), '셔틀 버튼 훅');
  // 오른쪽 항목: 체크박스 + 제목만 — ID·메타·키워드 배지 없음, 툴툴팁(title)만 · ↑/↓/빼기 컴팩트
  const cbCount = (html.match(/data-rel-sel-check/g) || []).length;
  assert.equal(cbCount, 2, '선택된 관련기사 체크박스 2개');
  assert.ok(html.includes(`data-rel-sel-check value="${rA}"`) && html.includes('data-rel-up') && html.includes('data-rel-down') && html.includes('data-rel-remove'), '오른쪽 항목 체크박스·순서 이동');
  assert.ok(html.indexOf(`data-id="${rA}"`) < html.indexOf(`data-id="${rB}"`), '초기 순서 유지');
  assert.ok(!html.includes('rel-cur-num') && !html.includes('rel-cur-meta') && !html.includes('rel-match') && !html.includes('rel-keywords'), '제목만 표시 — ID 뱃지·메타 줄·키워드 뱃지 없음');
  assert.ok(html.includes(`<span class="rel-cur-title" title="${escAttr(store.getArticle(db, rA).title + ' · ' + relMetaOf(rA))}">`), '제목 + title 툴툴팁(잘린 제목은 툴팁으로 전체 확인)');
  // 관련기사 0건일 때 뱃지 0건 · 빈 안내
  const html0 = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: { ...art, related_ids: '' }, categories: cats, isNew: false, query: new URLSearchParams(), relatedItems: [] });
  assert.ok(html0.includes('id="relCount">0건<') && html0.includes('id="relEmpty"'), '0건 뱃지·빈 안내');
  // 새 기사 화면에도 같은 패널
  const htmlNew = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: null, categories: cats, isNew: true, query: new URLSearchParams(), relatedItems: [] });
  assert.ok(htmlNew.includes('id="relatedCard"') && htmlNew.includes('data-current-id=""'), '새 기사 화면에도 관련기사 패널');
}

/* ---------------------------------- 5) 스크립트·스타일·라우트 배선 ---------------------------------- */
{
  const js = read('src/public/admin.js');
  for (const k of ['initRelatedManager', 'related-suggest', 'data-rel-cand-check', 'data-rel-sel-check', 'X-CSRF-Token', "addEventListener('toggle'", 'checkedCandIds', 'checkedSelIds', '건을 관련기사에 추가했습니다', '건을 관련기사에서 뺐습니다']) assert.ok(js.includes(k), 'admin.js ' + k);
  assert.ok(!js.includes('rel-match') && !js.includes('rel-cur-num') && !js.includes('rel-cur-meta') && !js.includes('relKeywords'), 'admin.js — ID·메타·키워드 배지 렌더링 제거(제목만)');
  assert.ok(js.includes('<span class="rel-cur-title" title="'), '후보/선택 항목 제목 + 툴툴팁');
  const css = read('src/public/admin.css');
  assert.ok(css.includes('.related-panel > summary.related-summary') && css.includes('.related-panel[open] .related-chev'), '접힘/펼침 스타일');
  assert.ok(/\.rel-shuttle \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\)/.test(css), '좌/우 셔틀 그리드');
  assert.ok(css.includes('.rel-result-item, .rel-cur-item { flex-wrap: nowrap; align-items: flex-start; gap: 6px; padding: 4px 8px;'), 'v14.69 간결 목록 스타일');
  assert.ok(css.includes('.rel-cur-item .rel-cur-tools .btn-adm { padding: 2px 6px; min-height: 24px;'), '컴팩트 ↑/↓/빼기 버튼');
  // v14.70: 맨 뒤에 관련기사 셔틀용 @media (max-width: 680px) 블록이 추가되어 전체 css에서 확인한다
  assert.ok(/\.rel-shuttle \{ grid-template-columns: minmax\(0, 1fr\); \}/.test(css), '모바일 세로 스택');
  assert.ok(css.includes('.rel-lbl-mobile { display: inline; }') && css.includes('.rel-arrows { flex-direction: row'), '모바일 화살표 행');
  assert.ok(!/\.rel-(?:box|shuttle)[^{]*\{[^}]*(?:min-width: *[1-9]\d{2}px|width: *[1-9]\d{2}px)/.test(css), '고정 폭으로 가로 넘침 없음');
  const srv = read('server.mjs');
  assert.ok(srv.includes("'/admin/api/articles/related-suggest'") && srv.includes('admin.adminArticleSuggest(ctx)'), 'server.mjs 라우트 등록');
  assert.ok(srv.includes('articles\\/related-suggest'), '역할별 접근 정규식에 추천 경로 포함(기자·관리자)');
  const viewSrc = read('src/views/admin.mjs');
  assert.ok(viewSrc.includes('/assets/admin.css?v=39') && viewSrc.includes('/assets/admin.js?v=26'), '캐시 버스터 v23/v16');
  // 손대지 않은 파일
  const apiSrc = read('src/routes/api.mjs');
  assert.ok(!apiSrc.includes('related-suggest') && !apiSrc.includes('suggestRelatedArticles'), 'api.mjs 무변경');
}

db.close();
console.log('PASS: v14.68 관련기사 접힘/펼침·좌우 셔틀·본문 유사도 자동 추천(bm25·지명 불용어 제외)·CSRF/권한·수동 related_ids 호환·모바일 스택');
