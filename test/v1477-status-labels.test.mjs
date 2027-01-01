// v14.77: 기사관리 상태 표시 라벨 통일 (3곳 공통) — published → 출력됨 · draft → 출력대기 · embargo → 엠바고 / 탭은 엠바고 예약
//   · DB enum(published·draft·embargo)은 그대로(API 호환) · /admin/articles 탭 필터(전체/출력됨/출력대기/엠바고 예약)
//   · PC 한 줄 표·모바일 카드 모두에서 수정·출력·삭제 버튼과 체크박스 일괄 ‘선택 출력’ 표시·동작
//   · 대시보드 통계·최근 기사 배지 · 편집창 상태 라디오/현재 상태 배지 통일
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories, articleStatusView } from '../src/db.mjs';
import { adminArticleList } from '../src/store.mjs';
import { dashboardPage, articlesPage, editorPage } from '../src/views/admin.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { articlesGet, articlesBulk } from '../src/routes/admin.mjs';
import { createArticle } from '../src/routes/api.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/admin.css');
const adminJs = read('src/public/admin.js');

/* ============================================================
 * 1) articleStatusView — 표시 라벨만 통일, 상태 키(enum)는 그대로
 * ============================================================ */
const FUTURE = '2099-01-01T00:00:00.000Z';
const PAST = '2020-01-01T00:00:00.000Z';
const nowMs = Date.parse('2026-12-31T06:00:00.000Z');
{
  const pub = articleStatusView({ status: 'published' }, nowMs);
  assert.equal(pub.key, 'published', 'published 키 유지');
  assert.equal(pub.label, '출력됨', 'published 라벨 = 출력됨');
  assert.equal(pub.cls, 'ok');
  const dr = articleStatusView({ status: 'draft' }, nowMs);
  assert.equal(dr.key, 'draft', 'draft 키 유지');
  assert.equal(dr.label, '출력대기', 'draft 라벨 = 출력대기');
  assert.equal(dr.cls, 'muted');
  const embWait = articleStatusView({ status: 'embargo', embargo_at: FUTURE }, nowMs);
  assert.equal(embWait.key, 'embargo', 'embargo 키 유지');
  assert.equal(embWait.label, '엠바고', 'embargo 배지 라벨 = 엠바고(예약 전)');
  assert.equal(embWait.cls, 'warn', '예약 전은 경고색');
  const embDue = articleStatusView({ status: 'embargo', embargo_at: PAST }, nowMs);
  assert.equal(embDue.label, '엠바고', 'embargo 배지 라벨 = 엠바고(해제 후)');
  assert.equal(embDue.cls, 'ok', '해제 후는 정상색');
}

/* ============================================================
 * 2) 기사 관리 목록 — 탭·배지·행 버튼·일괄 ‘선택 출력’
 * ============================================================ */
const db = new DatabaseSync(':memory:');
initSchema(db);
const settings = { ...getAllSettings(db), site_name: '테스트뉴스', plan: '30GB' };
const cats = [
  { id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null, count: 10 },
  { id: 2, slug: 'politics', name: '정치', sort: 2, parent_id: null, count: 5 },
];
const q = new URLSearchParams();
const adminUser = { id: 2, role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-admin' };
const reporter = { id: 7, role: 'reporter', username: 'rep', displayName: '기자', token: 'csrf-rep', permissions: '{}' };
const mkRow = (over = {}) => ({
  id: 348006, title: '기사 제목', reporter: '박무숙 기자', source: 'admin', article_type: 'news', status: 'published',
  created_at: '2026-12-30T15:00:00.000Z', updated_at: '2026-12-30T16:00:00.000Z', published_at: '2026-12-30T16:00:00.000Z',
  views: 0, category_name: '사회', image: '', ...over,
});
const rowsAll = [
  mkRow({ id: 348011, title: '출력된 기사 A', status: 'published' }),
  mkRow({ id: 348012, title: '출력대기 기사 B', status: 'draft', published_at: null, embargo_at: null }),
  mkRow({ id: 348013, title: '엠바고 기사 C', status: 'embargo', published_at: null, embargo_at: FUTURE }),
];
const counts = { total: 3, published: 1, draft: 1, embargo: 1 };
const listAll = articlesPage({ settings, user: adminUser, csrf: adminUser.token, rows: rowsAll, total: 3, page: 1, totalPages: 1, status: '', q: '', categories: cats, query: q, counts });
const tabs = [
  ['전체', '/admin/articles"'],
  ['출력됨', '/admin/articles?status=published"'],
  ['출력대기', '/admin/articles?status=draft"'],
  ['엠바고 예약', '/admin/articles?status=embargo"'],
];
for (const [label, href] of tabs) {
  assert.ok(listAll.includes(`href="${href}`) && listAll.includes(`>${label}`), `상태 탭 ${label} → ${href}`);
}
assert.ok(listAll.includes('class="adm-tab is-active" href="/admin/articles"'), '전체 탭 활성');
// 배지 — 상태별로 명확히 구분
assert.ok(listAll.includes('<span class="badge badge-ok">출력됨</span>'), '출력됨 배지');
assert.ok(listAll.includes('<span class="badge badge-muted">출력대기</span>'), '출력대기 배지');
assert.ok(listAll.includes('<span class="badge badge-warn">엠바고</span>'), '엠바고 배지');
assert.ok(!listAll.includes('>즉시출력<') && !listAll.includes('>등록대기<') && !listAll.includes('>엠바고 해제<'), '옛 라벨(즉시출력·등록대기·엠바고 해제) 없음');
// 전체 목록에 세 상태가 모두 표시(행마다 data-status)
assert.ok(listAll.includes('<tr data-id="348011" data-status="published">'), '출력됨 행');
assert.ok(listAll.includes('<tr data-id="348012" data-status="draft">'), '출력대기 행');
assert.ok(listAll.includes('<tr data-id="348013" data-status="embargo">'), '엠바고 행');
// 출력대기 행 — 체크박스 · 수정 · 출력 · 삭제 버튼(PC 한 줄 표·모바일 카드 공통 마크업)
const draftRow = listAll.slice(listAll.indexOf('<tr data-id="348012"'), listAll.indexOf('</tr>', listAll.indexOf('<tr data-id="348012"')));
assert.ok(draftRow.includes('class="art-check" value="348012"'), '출력대기 행 체크박스');
assert.ok(draftRow.includes('href="/admin/articles/348012/edit">수정</a>'), '출력대기 행 수정 버튼');
assert.ok(draftRow.includes('class="art-act-status"') && draftRow.includes('name="action" value="status:published"') && draftRow.includes('>출력</button>'), '출력대기 행 출력 버튼');
assert.ok(draftRow.includes('action="/admin/articles/348012/delete"') && draftRow.includes('>삭제</button>'), '출력대기 행 삭제 버튼');
assert.ok(draftRow.includes('data-confirm="이 기사를 출력하시겠습니까? 바로 공개됩니다."'), '출력 확인창');
// 출력됨·엠바고 행 — 상태 되돌리기 버튼은 ‘출력대기’
assert.ok(listAll.includes('value="status:draft" class="btn-adm btn-adm-xs btn-adm-ghost">출력대기</button>'), '출력됨·엠바고 행 → 출력대기 버튼');
assert.ok(listAll.includes('이 기사의 엠바고 예약을 취소하고 출력대기로 내리시겠습니까?'), '엠바고 취소 확인창');
// 일괄 선택 — 선택 출력 / 선택 출력대기
// v14.84: 상·하단 쌍 일괄 작업 바 — 버튼 이름은 넷프로식 짧은 라벨(출력·출력대기), 확인창 유지
assert.ok(listAll.includes('value="status:published" class="btn-adm btn-adm-xs btn-adm-primary" data-bulk-btn data-confirm="선택한 기사 {n}건을 출력하시겠습니까? 바로 공개됩니다.">출력</button>'), '일괄 출력 버튼');
assert.ok(listAll.includes('value="status:draft" class="btn-adm btn-adm-xs btn-adm-ghost" data-bulk-btn data-confirm="선택한 기사 {n}건을 출력대기로 내리시겠습니까? 공개 화면에서 사라집니다.">출력대기</button>'), '일괄 출력대기 버튼');
assert.ok(listAll.includes('id="bulkForm"') && listAll.includes('class="bulk-form bulk-form-bottom is-idle"'), '상·하단 쌍 일괄 작업 바(항시 표시)');
assert.ok(listAll.includes('id="checkAll"') && listAll.includes('전체선택'), '전체선택 체크박스');

// 출력대기 탭 — draft 만 활성, 그 밖 탭은 비활성
const listDraft = articlesPage({ settings, user: adminUser, csrf: adminUser.token, rows: [rowsAll[1]], total: 1, page: 1, totalPages: 1, status: 'draft', q: '', categories: cats, query: q, counts });
assert.ok(listDraft.includes('class="adm-tab is-active" href="/admin/articles?status=draft"'), '출력대기 탭 활성');
assert.ok(listDraft.includes('총 1건'), '출력대기 1건');
assert.ok(!listDraft.includes('data-id="348011"') && !listDraft.includes('data-id="348013"'), '출력대기 탭에는 draft 만');

// 기자(reporter) — 출력·삭제·체크박스 없음(상태 탭·배지 라벨은 동일)
const listRep = articlesPage({ settings, user: reporter, csrf: reporter.token, rows: [rowsAll[1]], total: 1, page: 1, totalPages: 1, status: 'draft', q: '', categories: cats, query: q, counts });
assert.ok(!listRep.includes('art-act-status') && !listRep.includes('class="art-check"') && !listRep.includes('bulkForm'), '기자에게 출력·삭제·일괄선택 없음');
assert.ok(listRep.includes('<span class="badge badge-muted">출력대기</span>'), '기자 화면도 출력대기 배지');

/* ============================================================
 * 3) PC 한 줄 표 & 모바일 카드 — 상태 버튼 CSS
 * ============================================================ */
assert.ok(!css.includes('.td-actions > .art-act-status { display: none; }') && !css.includes('.articles-table .td-actions > .art-act-status { display: none; }'), '데스크톱에서 상태 버튼 숨김 규칙 없음');
assert.ok(css.includes('.articles-table .td-actions > * { display: inline-flex; margin: 0; }'), 'PC 한 줄 표에서 상태 버튼 inline-flex 표시');
assert.ok(css.includes('@media (max-width: 1100px)') && css.includes('.articles-table .td-actions > .art-act-status { display: flex; }'), '좁은 화면 카드형에서 상태 버튼 표시');
assert.ok(css.includes('.articles-table .td-actions .art-act-edit { order: 1; }') && css.includes('.articles-table .td-actions .art-act-status { order: 2; }') && css.includes('.articles-table .td-actions .art-act-delete { order: 4; }'), '카드형 버튼 순서: 수정 → 출력/출력대기 → 보기 → 삭제');

/* ============================================================
 * 4) 대시보드 — 통계 카드 · 최근 기사 배지
 * ============================================================ */
const stats = { total: 3, visible: 1, published: 1, embargoReleased: 0, draft: 1, embargo: 1, bannersOn: 0, banners: 0, reportsNew: 0 };
const dash = dashboardPage({ settings, user: adminUser, csrf: adminUser.token, stats, storage: null, recent: rowsAll, query: q, aiQuota: { month: '2026-12', limit: 1200, used: 1, remaining: 1199, source: 'local' } });
assert.ok(dash.includes('출력됨 1 · 엠바고 해제 0'), '대시보드 노출 중 보조문구 = 출력됨 N · 엠바고 해제 N');
assert.ok(dash.includes('<span class="stat-label">출력대기</span><strong class="stat-num">1</strong>'), '대시보드 출력대기 통계 카드');
assert.ok(!dash.includes('>등록대기<') && !dash.includes('즉시출력'), '대시보드 옛 라벨 없음');
assert.ok(dash.includes('<span class="badge badge-ok">출력됨</span>') && dash.includes('<span class="badge badge-muted">출력대기</span>') && dash.includes('<span class="badge badge-warn">엠바고</span>'), '최근 기사 배지 출력됨·출력대기·엠바고');
assert.ok(dash.includes('value="status:draft" class="btn-adm btn-adm-xs btn-adm-ghost">출력대기</button>'), '최근 기사 행 바로가기 출력대기');
assert.ok(dash.includes('data-confirm="이 기사를 출력하시겠습니까? 바로 공개됩니다."'), '최근 기사 행 출력 확인창');

/* ============================================================
 * 5) 편집창 — 상태 라디오 라벨(값 published·draft·embargo 유지) · 현재 상태 배지 · 기자 안내
 * ============================================================ */
const edPub = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: { ...rowsAll[0], body: '본문', subtitle: '', ai_summary: '', tags: '', category_id: 1, reporter_email: '', image_caption: '', image_credit: '', is_top: 0, is_top_news: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, article_type: 'news', video_url: '', video_orientation: '', image_align: '', image_width: 0, body_align: 'justify', related_ids: '' }, categories: cats, isNew: false, query: q, reporterOptions: [] });
assert.ok(edPub.includes('name="status" value="published" checked><span><strong>출력됨</strong></span>'), '라디오 출력됨 (value=published)');
assert.ok(edPub.includes('name="status" value="draft" ><span><strong>출력대기</strong></span>'), '라디오 출력대기 (value=draft)');
assert.ok(edPub.includes('name="status" value="embargo" ><span><strong>엠바고 예약</strong></span>'), '라디오 엠바고 예약 (value=embargo)');
assert.ok(edPub.includes('현재 상태</dt><dd><span class="badge badge-ok">출력됨</span>'), '현재 상태 배지 = 출력됨');
const edDraft = editorPage({ settings, user: adminUser, csrf: adminUser.token, article: { ...rowsAll[1], body: '본문', subtitle: '', ai_summary: '', tags: '', category_id: 1, reporter_email: '', image_caption: '', image_credit: '', is_top: 0, is_top_news: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, article_type: 'news', video_url: '', video_orientation: '', image_align: '', image_width: 0, body_align: 'justify', related_ids: '' }, categories: cats, isNew: false, query: q, reporterOptions: [] });
assert.ok(edDraft.includes('현재 상태</dt><dd><span class="badge badge-muted">출력대기</span>'), '현재 상태 배지 = 출력대기');
const edRep = editorPage({ settings, user: reporter, csrf: reporter.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [] });
assert.ok(edRep.includes('새 기사는 <strong>출력대기</strong>로만 저장됩니다. 출력·엠바고 발행은 관리자만 가능합니다.'), '기자 안내문 출력대기');
assert.ok(!edRep.includes('name="status" value="published"'), '기자에게 출력됨 라디오 없음');

/* ============================================================
 * 6) admin.js — 관련기사 후보 메타 라벨 출력대기
 * ============================================================ */
assert.ok(adminJs.includes("it.status === 'draft' ? '출력대기' : it.status === 'embargo' ? '엠바고' : it.status"), 'admin.js 관련기사 메타 출력대기');
assert.ok(!adminJs.includes("it.status === 'draft' ? '등록대기'"), 'admin.js 옛 라벨 없음');

/* ============================================================
 * 7) 온조 API — 상태 별칭에 출력됨·출력대기 추가(enum 호환 유지)
 * ============================================================ */
{
  const apiSrc = read('src/routes/api.mjs');
  assert.ok(apiSrc.includes("if (['published', 'publish', 'now', '즉시출력', '즉시', '출력', '출력됨'].includes(s)) return 'published';"), 'API published 별칭에 출력됨');
  assert.ok(apiSrc.includes("if (['draft', 'pending', '등록대기', '출력대기', '대기', 'hold'].includes(s)) return 'draft';"), 'API draft 별칭에 출력대기');
  const hdb = new DatabaseSync(':memory:');
  initSchema(hdb);
  const hs = getAllSettings(hdb);
  hs.site_name = '온조데일리';
  hs.api_key = 'fixture-v1477-key';
  const apiServer = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const ctx = { db: hdb, settings: hs, tenant: { slug: 'test' }, categories: [], now: '2026-12-31T00:00:00.000Z', req, res, query: u.searchParams, method: req.method, user: null };
    try {
      if (u.pathname === '/api/onjo/articles' && req.method === 'POST') return await createArticle(ctx, res);
      res.writeHead(404); res.end('nf');
    } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
  });
  await new Promise((r) => apiServer.listen(0, '127.0.0.1', r));
  const apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  const apiPost = async (body) => {
    const r = await fetch(apiBase + '/api/onjo/articles', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': 'fixture-v1477-key' }, body: JSON.stringify(body) });
    return { status: r.status, j: await r.json().catch(() => null) };
  };
  try {
    const a = await apiPost({ title: '상태 별칭 출력됨', body: '본문입니다.', status: '출력됨' });
    assert.equal(a.status, 201, JSON.stringify(a.j));
    assert.equal(hdb.prepare('SELECT status FROM articles WHERE id = ?').get(a.j.id).status, 'published', 'API status=출력됨 → published');
    const b = await apiPost({ title: '상태 별칭 출력대기', body: '본문입니다.', status: '출력대기' });
    assert.equal(b.status, 201, JSON.stringify(b.j));
    assert.equal(hdb.prepare('SELECT status FROM articles WHERE id = ?').get(b.j.id).status, 'draft', 'API status=출력대기 → draft');
    const c = await apiPost({ title: '상태 별칭 엠바고', body: '본문입니다.', status: '엠바고', embargo_at: FUTURE });
    assert.equal(c.status, 201, JSON.stringify(c.j));
    assert.equal(hdb.prepare('SELECT status FROM articles WHERE id = ?').get(c.j.id).status, 'embargo', 'API status=엠바고 → embargo');
    const g = await apiPost({ title: '[신년사] 테스트시장', body: '본문입니다.', status: '출력됨', body_layout: 'greeting_box' });
    assert.equal(g.status, 400, '신년사는 출력대기(초안)만');
    assert.ok(g.j && g.j.message && g.j.message.includes('출력대기로 등록해 주세요'), '안내문 출력대기: ' + JSON.stringify(g.j));
  } finally {
    apiServer.close();
    hdb.close();
  }
}

/* ============================================================
 * 8) 관리자 HTTP — 탭 필터(?status=draft) · 일괄 선택 출력/출력대기 · 플래시 문구
 * ============================================================ */
{
  const adb = new DatabaseSync(':memory:');
  initSchema(adb);
  const t0 = '2026-12-30T03:00:00.000Z';
  adb.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('society','사회',1,NULL,?)").run(t0);
  const ins = adb.prepare(`INSERT INTO articles (title, body, status, article_type, category_id, created_at, updated_at, published_at, embargo_at, views, source)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const idPub = Number(ins.run('출력된 기사 하나', '본문', 'published', 'news', 1, '2026-12-30T01:00:00.000Z', '2026-12-30T01:00:00.000Z', '2026-12-30T01:00:00.000Z', null, 1, 'admin').lastInsertRowid);
  const idDraft = Number(ins.run('출력대기 기사 둘', '본문', 'draft', 'news', 1, '2026-12-30T02:00:00.000Z', '2026-12-30T02:00:00.000Z', null, null, 0, 'admin').lastInsertRowid);
  const idEmb = Number(ins.run('엠바고 기사 셋', '본문', 'embargo', 'news', 1, '2026-12-30T03:00:00.000Z', '2026-12-30T03:00:00.000Z', null, FUTURE, 0, 'admin').lastInsertRowid);
  adb.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)').run('admin', hashPassword('pw-test-123'), '관리자', 'admin', t0);
  const uid = adb.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
  const tok = createSession(adb, uid);
  const tenant = { slug: 'test', db: adb, uploadsDir: path.join(os.tmpdir(), 'onjo-v1477-uploads'), dbPath: ':memory:' };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const origin = req.headers.host ? `http://${req.headers.host}` : '';
    req.headers.origin = req.headers.origin || origin;
    const user = getSessionUser(adb, { headers: req.headers });
    const ctx = { req, res, db: adb, tenant, user, query: u.searchParams, categories: listCategories(adb), now: t0, settings: getAllSettings(adb) };
    if (req.method === 'GET' && u.pathname === '/admin/articles') return articlesGet(ctx);
    if (req.method === 'POST' && u.pathname === '/admin/articles/bulk') return articlesBulk(ctx);
    res.writeHead(404); res.end('nf');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const getList = async (qs = '') => {
    const r = await fetch(base + '/admin/articles' + qs, { redirect: 'manual', headers: { cookie: `ns_sid=${tok}` } });
    return { status: r.status, body: await r.text() };
  };
  const post = async (fields) => {
    const r = await fetch(base + '/admin/articles/bulk', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${tok}` }, body: new URLSearchParams(fields).toString() });
    return { status: r.status, loc: decodeURIComponent((r.headers.get('location') || '').replace(/\+/g, ' ')) };
  };
  const rowOf = (id) => adb.prepare('SELECT * FROM articles WHERE id = ?').get(id);
  try {
    // 전체 탭 — 세 상태 모두 표시 + 배지 구분
    const all = await getList('');
    assert.equal(all.status, 200);
    assert.ok(all.body.includes('출력된 기사 하나') && all.body.includes('출력대기 기사 둘') && all.body.includes('엠바고 기사 셋'), '전체 탭은 출력됨·출력대기·엠바고 모두 표시');
    assert.ok(all.body.includes('<span class="badge badge-ok">출력됨</span>') && all.body.includes('<span class="badge badge-muted">출력대기</span>') && all.body.includes('<span class="badge badge-warn">엠바고</span>'), '전체 탭 배지 구분');
    assert.ok(all.body.includes('전체 <em>3</em>') && all.body.includes('출력됨 <em>1</em>') && all.body.includes('출력대기 <em>1</em>') && all.body.includes('엠바고 예약 <em>1</em>'), '탭 건수(전체 3 · 출력됨 1 · 출력대기 1 · 엠바고 예약 1)');
    // 출력대기 탭 — draft 만 필터
    const dr = await getList('?status=draft');
    assert.equal(dr.status, 200);
    assert.ok(dr.body.includes('출력대기 기사 둘') && !dr.body.includes('출력된 기사 하나') && !dr.body.includes('엠바고 기사 셋'), '?status=draft 는 draft 만');
    assert.ok(dr.body.includes('class="adm-tab is-active" href="/admin/articles?status=draft"'), '출력대기 탭 활성');
    assert.ok(adminArticleList(adb, { status: 'draft' }).rows.map((r) => Number(r.id)).join(',') === String(idDraft), 'store 필터도 draft 만');
    // 출력대기 탭 행에서 출력 버튼 → published + 플래시 ‘출력했습니다’
    assert.ok(dr.body.includes(`action="/admin/articles/bulk" class="art-act-status"`) && dr.body.includes('>출력</button>'), '출력대기 행 출력 버튼 존재');
    let r = await post({ _csrf: tok, ids: String(idDraft), action: 'status:published', back: '/admin/articles?status=draft' });
    assert.equal(r.status, 302);
    assert.ok(r.loc.includes('선택한 기사 1건을 출력했습니다'), '일괄 출력 플래시: ' + r.loc);
    assert.equal(rowOf(idDraft).status, 'published', '출력대기 → 출력됨');
    // 출력됨 → 출력대기 되돌리기 + 플래시 ‘출력대기로 전환했습니다’
    r = await post({ _csrf: tok, ids: String(idDraft), action: 'status:draft', back: '/admin/articles' });
    assert.ok(r.loc.includes('선택한 기사 1건을 출력대기로 전환했습니다'), '일괄 출력대기 플래시: ' + r.loc);
    assert.equal(rowOf(idDraft).status, 'draft', '출력됨 → 출력대기');
    // 전체 탭에서 체크박스 일괄 ‘선택 출력’ 버튼 마크업
    const all2 = await getList('');
    assert.ok(all2.body.includes('data-bulk-btn data-confirm="선택한 기사 {n}건을 출력하시겠습니까? 바로 공개됩니다.">출력</button>') && all2.body.includes('data-bulk-btn data-confirm="선택한 기사 {n}건을 출력대기로 내리시겠습니까? 공개 화면에서 사라집니다.">출력대기</button>'), '일괄 출력·출력대기 버튼(상·하단 바)');
    assert.ok(all2.body.includes('class="art-check" value="' + idDraft + '"'), '출력대기 행 체크박스');
    // 엠바고 기사는 미래 해제 시각이라 일괄 출력 차단(기존 안전 가드 유지)
    r = await post({ _csrf: tok, ids: String(idEmb), action: 'status:published', back: '/admin/articles' });
    assert.ok(r.loc.includes('err=1') && r.loc.includes('엠바고 해제 시각 전에는 출력할 수 없습니다'), '미래 엠바고 일괄 출력 차단 유지');
    assert.equal(rowOf(idEmb).status, 'embargo', '엠바고 유지');
    // 선택이 비어 있으면 안내(기존 동작 유지)
    r = await post({ _csrf: tok, ids: '', action: 'status:published' });
    assert.ok(r.loc.includes('err=1'), '빈 선택 차단');
  } finally {
    server.close();
    adb.close();
  }
}

/* ============================================================
 * 9) 관리자 저장 플래시 — 출력됨/출력대기 문구
 * ============================================================ */
{
  const adminRoutes = read('src/routes/admin.mjs');
  assert.ok(adminRoutes.includes("status === 'draft' ? '기사가 출력대기로 저장되었습니다.' : '기사가 출력되었습니다.'"), '저장 플래시 출력대기/출력');
  assert.ok(!adminRoutes.includes('기사가 즉시출력되었습니다.') && !adminRoutes.includes('기사가 등록대기로 저장되었습니다.'), '옛 저장 플래시 없음');
}

console.log('PASS v1477 status labels: 출력됨/출력대기/엠바고 배지·탭·대시보드·편집창 · ?status=draft 필터 · PC·모바일 수정/출력/삭제·일괄 선택 출력 · API 상태 별칭 · DB enum 유지');
