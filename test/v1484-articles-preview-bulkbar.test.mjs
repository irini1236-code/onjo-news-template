// v14.84: 기사관리 — 넷프로 장점 흡수 + 출력대기(엠바고) 기사 미리보기 (3곳 공통)
//  ① 상·하단 쌍(雙) 일괄 작업 바 — 전체선택 · 삭제(빨강) · 출력 · 출력대기 · 헤드라인 출력/제거(is_top) · 출력위치 · 섹션 변경(1차/2차) · + 새 기사 작성
//  ② 행 정보 보강 — 번호 | 섹션 칩·제목·출력위치 배지 | 출력 여부 | 기자명 | 입력·수정·발행 | 조회 | 관리(미리보기/보기·수정·출력·삭제)
//  ③ 출력대기(draft)·엠바고(embargo) 제목 클릭 → /admin/articles/:id/preview — 실제 독자 기사 화면 그대로 + 상단 고정 관리자 바
//     ([출력대기 · 미리보기] 배지 · 수정 · 바로 출력(확인 후 published) · 목록) · noindex,nofollow · no-store · 조회수 증가 없음
//  ④ 보안 — 비로그인·일반독자·타인 기사(기자)는 미리보기 불가, 공개 /article/:id 는 404 유지
//  ⑤ 서버 일괄 작업 — headline:on/off · position(탑뉴스·속보·메인 포토·메인 영상·해제) · move(1차 category_parent · 2차 category_id)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import { articlesPage } from '../src/views/admin.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { articlesGet, articlesBulk, articlePreview } from '../src/routes/admin.mjs';
import * as reader from '../src/routes/reader.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/admin.css');
const adminJs = read('src/public/admin.js');
const adminViews = read('src/views/admin.mjs');
const layoutSrc = read('src/views/layout.mjs');
const serverSrc = read('server.mjs');
const adminRoutes = read('src/routes/admin.mjs');

const FUTURE = '2099-01-01T00:00:00.000Z';
const PAST = '2020-01-01T00:00:00.000Z';
const NOW = '2026-12-31T06:00:00.000Z';

/* ============================================================
 * 0) 소스 가드 — 라우트·권한 정규식·캐시 버스터·CSS/JS
 * ============================================================ */
assert.ok(adminViews.includes('/assets/admin.css?v=39') && adminViews.includes('/assets/admin.js?v=26'), '캐시 버스터: admin.css v31 · admin.js v21');
assert.ok(serverSrc.includes('m = /^\\/admin\\/articles\\/(\\d+)\\/preview$/.exec(decoded);') && serverSrc.includes('admin.articlePreview(ctx, Number(m[1]))'), '미리보기 라우트 연결');
assert.ok(serverSrc.includes('articles(?:\\/(?:new|save|\\d+\\/(?:edit|preview)))?'), '기자 역할 정규식에 preview 허용');
assert.ok(serverSrc.includes('articles(?:\\/(?:new|save|bulk|\\d+\\/(?:edit|delete|preview)))?'), '관리자 역할 정규식에 preview 허용');
assert.ok(serverSrc.indexOf('articles\\/(\\d+)\\/preview') > serverSrc.indexOf("if (decoded === '/admin' || decoded.startsWith('/admin/'))"), '미리보기는 관리자 인증 블록 안에서만 처리');
assert.ok(layoutSrc.includes('nofollow = false, noCanonical = false') && layoutSrc.includes("${noindex ? 'noindex' : 'index'},${nofollow ? 'nofollow' : 'follow'}"), 'renderHead: noindex,nofollow + canonical 생략 옵션');
assert.ok(adminRoutes.includes("if (action === 'headline:on' || action === 'headline:off')") && adminRoutes.includes("if (action === 'position')"), '일괄 헤드라인·출력위치 액션');
assert.ok(adminRoutes.includes("const rawParent = String(f.category_parent ?? '').trim();"), '섹션 변경 1차(category_parent) 지원');
assert.ok(css.includes('.bulk-form-bottom') && css.includes('.bulk-all') && css.includes('.articles-table .td-art-cat') && css.includes('.articles-table .apb-top'), 'v14.84 CSS 규칙');
assert.ok(css.includes('.articles-table td.td-manage { display: contents; }'), '좁은 화면에서 관리 버튼은 행 아래 한 줄(카드)');
assert.ok(css.includes('@media (max-width: 1360px) and (min-width: 1101px)') && css.includes('@media (max-width: 680px)'), '좁은 데스크톱·모바일 고밀도 분기');
assert.ok(css.includes('.btn-adm-danger { background: #fff; border-color: #fecaca; color: #b91c1c; }'), '삭제(위험) 버튼 빨강 유지');
assert.ok(adminJs.includes('bulk-ids') && adminJs.includes('[data-checkall]') && adminJs.includes('bulk-cat-parent') && adminJs.includes('bulk-cat-child') && adminJs.includes('syncCats'), 'admin.js: 상·하단 바·전체선택·1/2차 섹션 연동');

/* ============================================================
 * 1) articlesPage 마크업 — 상·하단 일괄 작업 바 + 10열 표 + 출력대기 미리보기 링크
 * ============================================================ */
const settings = { site_name: '테스트뉴스', plan: '30GB' };
const cats = [
  { id: 1, slug: 'local', name: '지역 보도자료', sort: 1, parent_id: null, count: 10 },
  { id: 2, slug: 'cheonan', name: '천안시', sort: 1, parent_id: 1, count: 5 },
  { id: 3, slug: 'society', name: '사회', sort: 2, parent_id: null, count: 5 },
];
const q = new URLSearchParams();
const adminUser = { id: 2, role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-admin' };
const reporter = { id: 7, role: 'reporter', username: 'rep', displayName: '기자', token: 'csrf-rep', permissions: '{}' };
const mkRow = (over = {}) => ({
  id: 348011, title: '기사 제목', reporter: '송태은 기자', source: 'admin', article_type: 'news', status: 'published',
  created_at: '2026-12-30T15:00:00.000Z', updated_at: '2026-12-30T16:00:00.000Z', published_at: '2026-12-30T16:00:00.000Z',
  views: 0, category_name: '사회', image: '', is_top: 0, is_top_news: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, ...over,
});
const rowsAll = [
  mkRow({ id: 348011, title: '출력된 기사 A', status: 'published', views: 1015, category_name: '천안시', parent_category_name: '지역 보도자료', is_top: 1, is_breaking: 1 }),
  mkRow({ id: 348012, title: '출력대기 기사 B', status: 'draft', reporter: '송경화 기자', published_at: null, embargo_at: null, category_name: '사회' }),
  mkRow({ id: 348013, title: '엠바고 기사 C', status: 'embargo', published_at: null, embargo_at: FUTURE, category_name: '사회' }),
];
const counts = { total: 3, published: 1, draft: 1, embargo: 1 };
const listAll = articlesPage({ settings, user: adminUser, csrf: adminUser.token, rows: rowsAll, total: 3, page: 1, totalPages: 1, status: '', q: '', categories: cats, query: q, counts });

// 상·하단 쌍 일괄 작업 바
// v14.88: 체크하지 않아도 항상 보인다(hidden 없음 · is-idle 로 흐리게)
assert.ok(listAll.includes('id="bulkForm" class="bulk-form is-idle"'), '상단 일괄 작업 바(항시 표시 · is-idle)');
assert.ok(listAll.includes('class="bulk-form bulk-form-bottom is-idle"'), '하단 일괄 작업 바(표 아래 · 페이지 버튼 위 · 항시 표시)');
assert.ok(!/class="bulk-form[^"]*"[^>]*\shidden/.test(listAll), '일괄 작업 바에 hidden 없음');
assert.equal((listAll.match(/class="bulk-form/g) || []).length, 2, '일괄 작업 바 정확히 2개(상·하단)');
assert.ok(listAll.indexOf('class="bulk-form bulk-form-bottom') > listAll.indexOf('</table>') && listAll.indexOf('class="bulk-form bulk-form-bottom') < listAll.indexOf('adm-pager'), '하단 바는 표 바로 아래·페이지 버튼 위');
for (const [val, label] of [['delete', '삭제'], ['status:published', '출력'], ['status:draft', '출력대기'], ['headline:on', '헤드라인 출력'], ['headline:off', '헤드라인 제거'], ['position', '적용'], ['move', '섹션 변경']]) {
  const n = (listAll.match(new RegExp(`name="action" value="${val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'g')) || []).length;
  assert.ok(n >= 2, `상·하단 바에 ${label} 버튼이 양쪽에 있음(${n})`);
}
assert.equal((listAll.match(/data-bulk-btn data-confirm="선택한 기사 \{n\}건을 삭제하시겠습니까\? 삭제 후 복구할 수 없습니다\."/g) || []).length, 2, '삭제 버튼 danger + 확인창(상·하단)');
assert.equal((listAll.match(/class="btn-adm btn-adm-xs btn-adm-danger bulk-delete"/g) || []).length, 2, '삭제 버튼 빨강(danger)');
assert.equal((listAll.match(/data-checkall/g) || []).length, 2, '바의 전체선택 체크박스(상·하단)');
assert.equal((listAll.match(/class="bulk-ids"/g) || []).length, 2, '바마다 선택 ids hidden');
assert.equal((listAll.match(/class="bulk-count-num"/g) || []).length, 2, '바마다 선택 건수');
assert.equal((listAll.match(/value="delete"[^>]*aria-label="선택 기사 일괄 삭제"/g) || []).length, 2, '삭제 버튼 접근성 라벨 유지(기존 테스트 호환)');
assert.equal((listAll.match(/value="move"[^>]*aria-label="카테고리 이동"/g) || []).length, 2, '섹션 변경 버튼 접근성 라벨 유지');
assert.ok(listAll.includes('name="position" class="bulk-select" aria-label="출력위치"') && listAll.includes('<option value="top">탑뉴스</option>') && listAll.includes('<option value="breaking">속보</option>') && listAll.includes('<option value="photo">메인 포토</option>') && listAll.includes('<option value="video">메인 영상</option>') && listAll.includes('<option value="none">출력위치 해제</option>'), '출력위치 선택지');
assert.ok(listAll.includes('name="category_parent" class="bulk-select bulk-cat-parent" aria-label="1차 섹션"') && listAll.includes('name="category_id" class="bulk-select bulk-cat-child" aria-label="2차 섹션"'), '섹션 변경 1차/2차 선택');
assert.ok(listAll.includes('data-parent="1">천안시</option>'), '2차 섹션 선택지에 상위(1차) 번호');
assert.equal((listAll.match(/class="btn-adm btn-adm-xs btn-adm-primary bulk-new" href="\/admin\/articles\/new">＋ 새 기사 작성<\/a>/g) || []).length, 2, '+ 새 기사 작성(상·하단)');

// 표 — 10열 헤더
const thead = listAll.slice(listAll.indexOf('<thead>'), listAll.indexOf('</thead>'));
assert.equal((thead.match(/<th\b/g) || []).length, 10, '10열 헤더');
for (const label of ['번호', '제목', '출력 여부', '기자명', '입력시간', '수정시간', '발행시간', '조회', '관리']) assert.ok(thead.includes(`>${label}</th>`), '헤더 ' + label);
assert.ok(thead.includes('class="th-no"') && thead.includes('class="th-reporter"') && thead.includes('class="th-views"') && thead.includes('class="th-manage"'), '새 헤더 클래스');

const rowOf = (html, id) => html.slice(html.indexOf(`<tr data-id="${id}"`), html.indexOf('</tr>', html.indexOf(`<tr data-id="${id}"`)));
const rowPub = rowOf(listAll, 348011);
const rowDraft = rowOf(listAll, 348012);
const rowEmb = rowOf(listAll, 348013);

// 출력대기·엠바고 — 제목 클릭 → 미리보기. 출력됨 — 제목 클릭 → 기존 수정 화면.
assert.ok(rowDraft.includes(`<a class="td-article-title" href="/admin/articles/348012/preview"`), '출력대기 제목 클릭 → 미리보기');
assert.ok(rowEmb.includes(`<a class="td-article-title" href="/admin/articles/348013/preview"`), '엠바고 제목 클릭 → 미리보기');
assert.ok(rowPub.includes(`<a class="td-article-title" href="/admin/articles/348011/edit"`), '출력됨 제목 클릭 → 기존 수정 화면 유지');
// 관리 열 — 미리보기/보기 · 수정 · 출력 토글 · 삭제
// v14.88: ‘보기’·‘미리보기’ 버튼 제거 — 제목 클릭으로 공개 기사(/article/:id) 또는 미리보기(/admin/articles/:id/preview)가 바로 열린다.
//   관리 열은 [수정] [출력/출력대기] [삭제] 3개 버튼만.
assert.ok(!rowDraft.includes('art-act-preview') && !rowDraft.includes('art-act-view') && !rowDraft.includes('>미리보기</a>') && !rowDraft.includes('>보기</a>'), '출력대기 행 — 보기·미리보기 버튼 없음(제목 클릭이 미리보기)');
assert.ok(!rowPub.includes('art-act-view') && !rowPub.includes('>보기</a>') && !rowPub.includes('art-act-preview'), '출력됨 행 — 보기 버튼 없음(제목 클릭이 공개 기사)');
assert.ok(!rowEmb.includes('art-act-preview') && !rowEmb.includes('art-act-view'), '엠바고 행 — 보기·미리보기 버튼 없음');
for (const r of [rowPub, rowDraft, rowEmb]) assert.equal((r.match(/class="btn-adm btn-adm-xs/g) || []).length, 3, '관리 열 버튼 정확히 3개(수정·출력/출력대기·삭제)');
assert.ok(rowDraft.includes('class="td-manage"') && rowDraft.includes('<div class="td-actions">'), '관리 열 td-manage');
assert.ok(rowDraft.includes('href="/admin/articles/348012/edit">수정</a>') && rowDraft.includes('action="/admin/articles/348012/delete"') && rowDraft.includes('>삭제</button>'), '관리 열 수정·삭제 버튼');
// 행 정보 — 번호 · 섹션 칩 · 출력위치 배지 · 기자명 · 조회
assert.ok(rowPub.includes('<td class="td-art-no td-num">348011</td>'), '기사번호 칸');
assert.ok(rowPub.includes('<span class="td-art-cat" title="섹션 지역 보도자료 › 천안시">천안시</span>'), '섹션 칩 = 2차 섹션 이름 · 툴툴팁에 1차 › 2차 전체 경로');
assert.ok(rowDraft.includes('<span class="td-art-cat" title="섹션 사회">사회</span>'), '1차 섹션 칩');
assert.ok(rowPub.includes('<span class="apb apb-top" title="헤드라인 노출">헤드라인</span>') && rowPub.includes('<span class="apb apb-breaking" title="속보 노출">속보</span>'), '출력위치 배지(헤드라인·속보)');
assert.ok(!rowDraft.includes('class="apb '), '출력위치 없는 기사는 배지 없음');
assert.ok(rowPub.includes('<td class="td-art-reporter" title="송태은 기자">송태은 기자</td>'), '기자명 칸');
assert.ok(rowDraft.includes('<td class="td-art-reporter" title="송경화 기자">송경화 기자</td>'), '기자명 칸(출력대기)');
assert.ok(rowPub.includes('<td class="td-art-views">1,015</td>'), '조회수 칸(쉼표)');
assert.ok(rowDraft.includes('<td class="td-art-views">0</td>'), '조회수 칸(0)');
// 상태 배지·토글 유지
assert.ok(rowDraft.includes('<td class="td-art-status"><span class="badge badge-muted">출력대기</span></td>'), '출력대기 배지 유지');
assert.ok(rowDraft.includes('class="art-act-status"') && rowDraft.includes('value="status:published"') && rowDraft.includes('>출력</button>'), '행 출력 토글 유지');
assert.ok(rowPub.includes('value="status:draft"') && rowPub.includes('>출력대기</button>'), '행 출력대기 토글 유지');
// 출력위치 배지 전 종류
const rowPos = articlesPage({ settings, user: adminUser, csrf: adminUser.token, rows: [mkRow({ id: 348099, is_top_news: 1, is_main_photo: 1, is_main_video: 1 })], total: 1, page: 1, totalPages: 1, status: '', q: '', categories: cats, query: q, counts });
assert.ok(rowPos.includes('apb apb-topnews') && rowPos.includes('apb apb-photo') && rowPos.includes('apb apb-video'), '탑뉴스·포토·영상 배지');

// 기자(reporter) — 일괄 작업 바·체크박스·출력/삭제 없음, 본인 출력대기는 미리보기 가능
const listRep = articlesPage({ settings, user: reporter, csrf: reporter.token, rows: [rowsAll[1]], total: 1, page: 1, totalPages: 1, status: 'draft', q: '', categories: cats, query: q, counts });
assert.ok(!listRep.includes('bulk-form') && !listRep.includes('data-checkall') && !listRep.includes('id="checkAll"') && !listRep.includes('class="art-check"') && !listRep.includes('art-act-status'), '기자에게 일괄 작업 바·체크박스·출력 없음');
assert.ok(!listRep.includes('>미리보기</a>') && !listRep.includes('art-act-preview'), '기자 화면에도 미리보기 버튼 없음(제목 클릭 미리보기)');
assert.ok(listRep.includes('href="/admin/articles/348012/edit">수정</a>') && listRep.includes('<a class="td-article-title" href="/admin/articles/348012/preview"'), '기자 본인 출력대기 글 수정 버튼 + 제목 클릭 미리보기');
assert.equal(((listRep.slice(listRep.indexOf('<thead>'), listRep.indexOf('</thead>'))).match(/<th\b/g) || []).length, 10, '기자도 10열 헤더');

/* ============================================================
 * 2) 관리자 HTTP — 목록·미리보기·일괄 작업
 * ============================================================ */
const adb = new DatabaseSync(':memory:');
initSchema(adb);
const t0 = '2026-12-30T03:00:00.000Z';
const catTop = Number(adb.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('local','지역 보도자료',1,NULL,?)").run(t0).lastInsertRowid);
const catChild = Number(adb.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('cheonan','천안시',1,?,?)").run(catTop, t0).lastInsertRowid);
const insU = adb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)');
const uidAdmin = Number(insU.run('admin', hashPassword('pw-test-123'), '관리자', 'admin@test.kr', 'admin', t0).lastInsertRowid);
const uidRep1 = Number(insU.run('rep1', hashPassword('pw-test-123'), '송경화', 'rep1@test.kr', 'reporter', t0).lastInsertRowid);
const uidRep2 = Number(insU.run('rep2', hashPassword('pw-test-123'), '박무숙', 'rep2@test.kr', 'reporter', t0).lastInsertRowid);
const uidReader = Number(insU.run('reader1', hashPassword('pw-test-123'), '독자', 'r@test.kr', 'reader', t0).lastInsertRowid);
const tokAdmin = createSession(adb, uidAdmin);
const tokRep1 = createSession(adb, uidRep1);
const tokRep2 = createSession(adb, uidRep2);
const tokReader = createSession(adb, uidReader);
const ins = adb.prepare(`INSERT INTO articles (title, subtitle, body, status, article_type, category_id, reporter, author_user_id, created_at, updated_at, published_at, embargo_at, views, source, is_top, is_top_news, is_breaking, is_main_photo, is_main_video)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const idPub = Number(ins.run('출력된 기사 하나', '', '본문', 'published', 'news', catChild, '송태은 기자', uidAdmin, '2026-12-30T01:00:00.000Z', '2026-12-30T01:00:00.000Z', '2026-12-30T01:00:00.000Z', null, 3, 'admin', 0, 0, 0, 0, 0).lastInsertRowid);
const idDraft = Number(ins.run('출력대기 미리보기 기사', '부제 문장입니다', '첫 문단입니다.\n\n둘째 문단입니다.', 'draft', 'news', catChild, '송경화 기자', uidRep1, '2026-12-30T02:00:00.000Z', '2026-12-30T02:00:00.000Z', null, null, 0, 'admin', 0, 0, 0, 0, 0).lastInsertRowid);
const idEmb = Number(ins.run('엠바고 예약 기사', '', '엠바고 본문', 'embargo', 'news', catTop, '송태은 기자', uidAdmin, '2026-12-30T03:00:00.000Z', '2026-12-30T03:00:00.000Z', null, FUTURE, 0, 'admin', 0, 0, 0, 0, 0).lastInsertRowid);
const idDraftOther = Number(ins.run('남의 출력대기 기사', '', '남의 본문', 'draft', 'news', catTop, '박무숙 기자', uidRep2, '2026-12-30T04:00:00.000Z', '2026-12-30T04:00:00.000Z', null, null, 0, 'admin', 0, 0, 0, 0, 0).lastInsertRowid);
const tenant = { slug: 'test', db: adb, uploadsDir: path.join(os.tmpdir(), 'onjo-v1484-uploads'), dbPath: ':memory:' };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const origin = req.headers.host ? `http://${req.headers.host}` : '';
  req.headers.origin = req.headers.origin || origin;
  const user = getSessionUser(adb, { headers: req.headers });
  const ctx = { req, res, db: adb, tenant, user, query: u.searchParams, categories: listCategories(adb), now: NOW, settings: { ...getAllSettings(adb), site_name: '테스트뉴스' }, method: req.method };
  let m;
  if (req.method === 'GET' && u.pathname === '/admin/articles') {
    if (!user || user.role === 'reader') { res.writeHead(user ? 403 : 302, user ? {} : { Location: '/admin/login' }); return res.end(); }
    return articlesGet(ctx);
  }
  if (req.method === 'POST' && u.pathname === '/admin/articles/bulk') return articlesBulk(ctx);
  m = /^\/admin\/articles\/(\d+)\/preview$/.exec(u.pathname);
  if (req.method === 'GET' && m) {
    // server.mjs 와 같은 순서: 관리자 경로는 로그인 필수 → 일반독자 403
    if (!user) { res.writeHead(302, { Location: '/admin/login' }); return res.end(); }
    if (user.role === 'reader') { res.writeHead(403); return res.end('Forbidden'); }
    return articlePreview(ctx, Number(m[1]));
  }
  res.writeHead(404); res.end('nf');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const get = async (p, tok) => {
  const r = await fetch(base + p, { redirect: 'manual', headers: tok ? { cookie: `ns_sid=${tok}` } : {} });
  return { status: r.status, headers: r.headers, body: await r.text(), loc: r.headers.get('location') || '' };
};
const post = async (fields, tok = tokAdmin) => {
  const r = await fetch(base + '/admin/articles/bulk', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${tok}` }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: decodeURIComponent((r.headers.get('location') || '').replace(/\+/g, ' ')) };
};
const rowDb = (id) => adb.prepare('SELECT * FROM articles WHERE id = ?').get(id);

try {
  /* ---------- ③ 출력대기 미리보기 — 실제 독자 기사 화면 + 상단 고정 관리자 바 ---------- */
  const pvDraft = await get(`/admin/articles/${idDraft}/preview`, tokAdmin);
  assert.equal(pvDraft.status, 200, '관리자 출력대기 미리보기 200');
  assert.equal(pvDraft.headers.get('x-robots-tag'), 'noindex, nofollow', '미리보기 X-Robots-Tag noindex,nofollow');
  assert.ok((pvDraft.headers.get('cache-control') || '').includes('no-store'), '미리보기 no-store');
  assert.ok(pvDraft.body.includes('<meta name="robots" content="noindex,nofollow">'), '미리보기 robots noindex,nofollow');
  assert.ok(!pvDraft.body.includes('rel="canonical"'), '미리보기 canonical 없음');
  assert.ok(!pvDraft.body.includes('application/ld+json'), '미리보기 JSON-LD 없음');
  assert.ok(pvDraft.body.includes('<title>[미리보기] 출력대기 미리보기 기사 : 테스트뉴스</title>'), '미리보기 탭 제목');
  // 상단 고정 관리자 바 — [출력대기 · 미리보기] 배지 + 수정 + 바로 출력 + 목록
  assert.ok(pvDraft.body.includes('class="pv-bar is-draft"') && pvDraft.body.includes('<span class="pv-badge">출력대기 · 미리보기</span>'), '미리보기 바 · [출력대기 · 미리보기] 배지');
  assert.ok(pvDraft.body.includes(`<a class="pv-btn pv-edit" href="/admin/articles/${idDraft}/edit">수정</a>`), '바 — 수정 버튼');
  assert.ok(pvDraft.body.includes(`action="/admin/articles/bulk" class="pv-pub-form" onsubmit="return confirm('이 기사를 바로 출력하시겠습니까? 바로 공개됩니다.');"`) && pvDraft.body.includes(`name="ids" value="${idDraft}"`) && pvDraft.body.includes('type="submit" name="action" value="status:published" class="pv-btn pv-pub">바로 출력</button>'), '바 — 바로 출력(확인 후 published)');
  assert.ok(pvDraft.body.includes(`<input type="hidden" name="_csrf" value="${tokAdmin}">`), '바 — CSRF');
  assert.ok(pvDraft.body.includes('<a class="pv-btn pv-list" href="/admin/articles">목록</a>'), '바 — 목록 버튼');
  assert.ok(pvDraft.body.includes('.pv-bar { position: fixed; top: 0;'), '바 — 상단 고정(fixed)');
  // 실제 독자 기사 화면 그대로 — 레이아웃·제목·부제·본문·캡션·사이드바
  assert.ok(pvDraft.body.includes('class="article-page"') && pvDraft.body.includes('class="article-layout"') && pvDraft.body.includes('class="article article-main"'), '독자 기사 레이아웃');
  assert.ok(pvDraft.body.includes('<h1 class="art-title" itemprop="headline">출력대기 미리보기 기사</h1>'), '기사 제목');
  assert.ok(pvDraft.body.includes('<p class="art-sub" itemprop="description">부제 문장입니다</p>'), '기사 부제');
  assert.ok(pvDraft.body.includes('첫 문단입니다.') && pvDraft.body.includes('둘째 문단입니다.'), '본문 문단');
  assert.ok(pvDraft.body.includes('<aside class="article-side">') && pvDraft.body.includes('<header class="side-box-head"><h3>많이 본 뉴스</h3></header>'), '우측 사이드바');
  assert.ok(pvDraft.body.includes('page-article is-preview" data-type='), 'body.is-preview');
  assert.equal(rowDb(idDraft).views, 0, '미리보기는 조회수를 올리지 않는다');

  // 엠바고(미래) — 바로 출력 잠금 안내 + 엠바고 배지
  const pvEmb = await get(`/admin/articles/${idEmb}/preview`, tokAdmin);
  assert.equal(pvEmb.status, 200);
  assert.ok(pvEmb.body.includes('class="pv-bar is-embargo"') && pvEmb.body.includes('<span class="pv-badge">엠바고 · 미리보기</span>'), '엠바고 · 미리보기 배지');
  assert.ok(pvEmb.body.includes('class="pv-btn pv-pub is-disabled" aria-disabled="true" title="엠바고 해제 시각 전에는 출력할 수 없습니다">바로 출력</span>'), '미래 엠바고 바로 출력 잠금');
  assert.ok(!pvEmb.body.includes('type="submit" name="action" value="status:published" class="pv-btn pv-pub"'), '미래 엠바고는 바로 출력 버튼 없음');
  assert.ok(pvEmb.body.includes('엠바고 예약 기사') && pvEmb.body.includes('엠바고 본문'), '엠바고 기사 내용 렌더');

  // 출력됨 — 이미 출력된 기사 미리보기(바로 출력 없음)
  const pvPub = await get(`/admin/articles/${idPub}/preview`, tokAdmin);
  assert.equal(pvPub.status, 200);
  assert.ok(pvPub.body.includes('<span class="pv-badge">출력됨 · 미리보기</span>') && !pvPub.body.includes('class="pv-pub-form"') && !pvPub.body.includes('class="pv-btn pv-pub">'), '출력됨 미리보기는 바로 출력 없음');
  assert.equal(rowDb(idPub).views, 3, '출력됨 미리보기도 조회수 유지');

  // 기자(reporter) — 본인 출력대기는 미리보기 가능(바로 출력 없음), 남의 기사는 403
  const pvRepOwn = await get(`/admin/articles/${idDraft}/preview`, tokRep1);
  assert.equal(pvRepOwn.status, 200, '기자 본인 출력대기 미리보기 200');
  assert.ok(pvRepOwn.body.includes('출력대기 · 미리보기') && pvRepOwn.body.includes('>수정</a>') && pvRepOwn.body.includes('>목록</a>'), '기자 미리보기 바');
  assert.ok(!pvRepOwn.body.includes('class="pv-pub-form"') && !pvRepOwn.body.includes('class="pv-btn pv-pub">'), '기자에게 바로 출력 없음');
  const pvRepOther = await get(`/admin/articles/${idDraftOther}/preview`, tokRep1);
  assert.equal(pvRepOther.status, 403, '기자 타인 기사 미리보기 403');
  assert.ok(!pvRepOther.body.includes('남의 출력대기 기사'), '타인 기사 내용 비노출');

  // 보안 — 비로그인은 로그인으로(내용 비노출) · 일반독자는 403
  const pvAnon = await get(`/admin/articles/${idDraft}/preview`);
  assert.equal(pvAnon.status, 302, '비로그인 미리보기 → 로그인 이동');
  assert.ok(pvAnon.loc.includes('/admin/login') && !pvAnon.body.includes('출력대기 미리보기 기사'), '비로그인 내용 비노출');
  const pvReader = await get(`/admin/articles/${idDraft}/preview`, tokReader);
  assert.equal(pvReader.status, 403, '일반독자 미리보기 403');
  assert.ok(!pvReader.body.includes('출력대기 미리보기 기사'), '일반독자 내용 비노출');

  // 공개 /article/:id — 출력대기·미래 엠바고는 404 유지(noindex)
  const mockRes = () => ({ status: 0, headers: {}, body: '', writableEnded: false, headersSent: false, writeHead(s, h = {}) { this.status = s; Object.assign(this.headers, h); this.headersSent = true; return this; }, setHeader(k, v) { this.headers[k] = v; }, getHeader(k) { return this.headers[k]; }, end(b) { if (b) this.body += Buffer.isBuffer(b) ? b.toString('utf8') : String(b); this.writableEnded = true; } });
  const pubCtx = (id) => ({ req: { headers: {}, socket: {}, url: `/article/${id}` }, res: null, db: adb, tenant, settings: { ...getAllSettings(adb), site_name: '테스트뉴스' }, categories: listCategories(adb), now: NOW, query: new URLSearchParams(), ticker: [], lastEd: '', banners: {}, url: new URL(`http://x/article/${id}`), path: `/article/${id}`, method: 'GET' });
  {
    const res = mockRes();
    const ctx = pubCtx(idDraft); ctx.res = res;
    await reader.article(ctx, res, idDraft);
    assert.equal(res.status, 404, '공개 /article/:id — 출력대기 404 유지');
    assert.ok(res.body.includes('noindex'), '404 noindex');
    assert.ok(!res.body.includes('출력대기 미리보기 기사') && !res.body.includes('첫 문단입니다.'), '공개 경로는 출력대기 내용 비노출');
  }
  {
    const res = mockRes();
    const ctx = pubCtx(idEmb); ctx.res = res;
    await reader.article(ctx, res, idEmb);
    assert.equal(res.status, 404, '공개 /article/:id — 미래 엠바고 404 유지');
    assert.ok(!res.body.includes('엠바고 본문'), '공개 경로는 미래 엠바고 내용 비노출');
  }

  // 관리자 목록 HTTP — 상·하단 바 + 출력대기 제목 미리보기 링크
  const listRes = await get('/admin/articles', tokAdmin);
  assert.equal(listRes.status, 200);
  assert.ok(listRes.body.includes('id="bulkForm" class="bulk-form is-idle"') && listRes.body.includes('class="bulk-form bulk-form-bottom is-idle"'), '목록 HTTP: 상·하단 바(항시 표시 · is-idle)');
  assert.ok(listRes.body.includes(`<a class="td-article-title" href="/admin/articles/${idDraft}/preview"`), '목록 HTTP: 출력대기 제목 → 미리보기 링크');
  assert.ok(listRes.body.includes(`<a class="td-article-title" href="/admin/articles/${idPub}/edit"`), '목록 HTTP: 출력됨 제목 → 수정 링크');

  /* ---------- ⑤ 일괄 작업 — 헤드라인·출력위치·섹션(1차/2차) ---------- */
  // 헤드라인 출력 / 제거 (기존 is_top)
  let r = await post({ _csrf: tokAdmin, ids: `${idPub},${idDraft}`, action: 'headline:on', back: '/admin/articles' });
  assert.equal(r.status, 302);
  assert.ok(r.loc.includes('헤드라인으로 출력했습니다'), '헤드라인 출력 플래시: ' + r.loc);
  assert.equal(rowDb(idPub).is_top, 1, 'is_top=1 (출력됨)');
  assert.equal(rowDb(idDraft).is_top, 1, 'is_top=1 (출력대기)');
  r = await post({ _csrf: tokAdmin, ids: `${idPub},${idDraft}`, action: 'headline:off', back: '/admin/articles' });
  assert.ok(r.loc.includes('헤드라인 출력을 해제했습니다'), '헤드라인 제거 플래시: ' + r.loc);
  assert.equal(rowDb(idPub).is_top, 0, 'is_top=0');
  assert.equal(rowDb(idDraft).is_top, 0, 'is_top=0 (draft)');

  // 출력위치 — 탑뉴스 / 속보 / 메인 포토 / 메인 영상 / 해제
  r = await post({ _csrf: tokAdmin, ids: String(idPub), action: 'position', position: 'top', back: '/admin/articles' });
  assert.ok(r.loc.includes('‘탑뉴스’'), '출력위치 탑뉴스 플래시: ' + r.loc);
  assert.deepEqual([rowDb(idPub).is_top_news, rowDb(idPub).is_breaking, rowDb(idPub).is_main_photo, rowDb(idPub).is_main_video], [1, 0, 0, 0], '출력위치=탑뉴스');
  r = await post({ _csrf: tokAdmin, ids: String(idPub), action: 'position', position: 'video', back: '/admin/articles' });
  assert.deepEqual([rowDb(idPub).is_top_news, rowDb(idPub).is_breaking, rowDb(idPub).is_main_photo, rowDb(idPub).is_main_video], [0, 0, 0, 1], '출력위치=메인 영상(다른 위치 해제)');
  r = await post({ _csrf: tokAdmin, ids: String(idPub), action: 'position', position: 'photo', back: '/admin/articles' });
  assert.deepEqual([rowDb(idPub).is_top_news, rowDb(idPub).is_breaking, rowDb(idPub).is_main_photo, rowDb(idPub).is_main_video], [0, 0, 1, 0], '출력위치=메인 포토');
  r = await post({ _csrf: tokAdmin, ids: String(idPub), action: 'position', position: 'breaking', back: '/admin/articles' });
  assert.deepEqual([rowDb(idPub).is_top_news, rowDb(idPub).is_breaking, rowDb(idPub).is_main_photo, rowDb(idPub).is_main_video], [0, 1, 0, 0], '출력위치=속보');
  r = await post({ _csrf: tokAdmin, ids: String(idPub), action: 'position', position: 'none', back: '/admin/articles' });
  assert.ok(r.loc.includes('출력위치 해제'), '출력위치 해제 플래시: ' + r.loc);
  assert.deepEqual([rowDb(idPub).is_top_news, rowDb(idPub).is_breaking, rowDb(idPub).is_main_photo, rowDb(idPub).is_main_video], [0, 0, 0, 0], '출력위치 해제');
  r = await post({ _csrf: tokAdmin, ids: String(idPub), action: 'position', position: 'bogus', back: '/admin/articles' });
  assert.ok(r.loc.includes('err=1') && r.loc.includes('출력위치를 선택해 주세요'), '알 수 없는 출력위치 차단');

  // 섹션 변경 — 1차만 고르면 1차 섹션으로, 2차를 고르면 그 하위 섹션으로
  r = await post({ _csrf: tokAdmin, ids: String(idPub), action: 'move', category_parent: String(catTop), category_id: '', back: '/admin/articles' });
  assert.ok(r.loc.includes('지역 보도자료'), '섹션 이동(1차) 플래시: ' + r.loc);
  assert.equal(rowDb(idPub).category_id, catTop, '1차 섹션 그대로 이동');
  r = await post({ _csrf: tokAdmin, ids: String(idPub), action: 'move', category_parent: String(catTop), category_id: String(catChild), back: '/admin/articles' });
  assert.ok(r.loc.includes('천안시'), '섹션 이동(2차) 플래시: ' + r.loc);
  assert.equal(rowDb(idPub).category_id, catChild, '2차 섹션으로 이동');
  r = await post({ _csrf: tokAdmin, ids: String(idPub), action: 'move', category_parent: '9999', category_id: '', back: '/admin/articles' });
  assert.ok(r.loc.includes('err=1'), '없는 섹션 차단');

  // 권한 — 기자는 일괄 작업 403
  r = await post({ _csrf: tokRep1, ids: String(idDraft), action: 'headline:on', back: '/admin/articles' }, tokRep1);
  assert.equal(r.status, 403, '기자 일괄 작업 403');
  assert.equal(rowDb(idDraft).is_top, 0, '기자 요청은 반영되지 않음');
} finally {
  server.close();
  adb.close();
}

console.log('PASS v1484 articles preview + bulk bar: 상·하단 일괄 작업 바(전체선택·삭제·출력·출력대기·헤드라인 출력/제거·출력위치·섹션 1차/2차·새 기사) · 10열 표(번호·섹션 칩·출력위치 배지·기자명·조회·관리) · 출력대기/엠바고 미리보기(독자 화면 + 고정 바·수정·바로 출력·목록 · noindex,nofollow · 조회수 유지) · 비로그인/독자/타인 403 · 공개 /article 404 유지');
