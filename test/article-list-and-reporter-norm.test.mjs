// v14.69: 기사관리 한 줄 표(6열) · 시간 3종(입력 고정 / 수정 갱신 / 발행 고정) 규칙 · 기자명 '기자' 자동 정규화
//         · 미래 엠바고 해제 전 단건/일괄 출력 및 비공개 사진 승격 차단 · 관리자/기자 희망 embargo_at 보존 일관성
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, listCategories } from '../src/db.mjs';
import { hashPassword, createSession, getSessionUser } from '../src/auth.mjs';
import { articleSave, articlesBulk } from '../src/routes/admin.mjs';
import { articlesPage, editorPage } from '../src/views/admin.mjs';
import { normalizeReporterName } from '../src/util.mjs';

/* ---------- 1) 기자명 정규화 — 이름만 입력하면 ' 기자' 자동, 이미 직함·부서면 그대로 ---------- */
assert.equal(normalizeReporterName('송경화'), '송경화 기자', '이름만 → 기자 자동');
assert.equal(normalizeReporterName('송경화 기자'), '송경화 기자', '이미 기자 → 중복 없음');
assert.equal(normalizeReporterName('  송경화  '), '송경화 기자', '앞뒤 공백 정리');
assert.equal(normalizeReporterName('송경화   기자'), '송경화 기자', '연속 공백 정리');
assert.equal(normalizeReporterName('굿뉴스365 편집국'), '굿뉴스365 편집국', '편집국 유지');
assert.equal(normalizeReporterName('취재팀'), '취재팀', '부서명 유지');
assert.equal(normalizeReporterName('김세종 특파원'), '김세종 특파원', '특파원 유지');
assert.equal(normalizeReporterName('박건호 칼럼니스트'), '박건호 칼럼니스트', '칼럼니스트 유지');
assert.equal(normalizeReporterName('객원기자'), '객원기자', '객원기자 유지');
assert.equal(normalizeReporterName('이현우 데스크'), '이현우 데스크', '데스크 유지');
assert.equal(normalizeReporterName('편집부'), '편집부', '편집부 유지');
assert.equal(normalizeReporterName('사진부'), '사진부', '사진부 유지');
assert.equal(normalizeReporterName('/ 김부원'), '김부원 기자', '앞 슬래시 제거 후 기자');
assert.equal(normalizeReporterName(''), '', '빈 값 그대로');
assert.equal(normalizeReporterName(null), '', 'null → 빈 값');
assert.equal(normalizeReporterName('   '), '', '공백만 → 빈 값');

/* ---------- 공통 DB·서버 ---------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const now = '2026-12-31T00:00:00.000Z';
const catId = Number(db.prepare("INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES ('society','사회',1,NULL,?)").run(now).lastInsertRowid);
const insUser = db.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)');
const adminId = Number(insUser.run('admin', hashPassword('pw-test-123'), '관리자', 'admin@test.kr', 'admin', now).lastInsertRowid);
const repId = Number(insUser.run('reporter1', hashPassword('pw-test-123'), '송경화', 'song@test.kr', 'reporter', now).lastInsertRowid);
const adminToken = createSession(db, adminId);
const repToken = createSession(db, repId);
const tenant = { slug: 'test', db, uploadsDir: path.join(os.tmpdir(), 'onjo-v1469-test-uploads'), dbPath: ':memory:' };
const settings = getAllSettings(db);
const categories = listCategories(db);
const adminUser = { id: adminId, role: 'admin', username: 'admin', displayName: '관리자', email: 'admin@test.kr', token: adminToken };
const repUser = { id: repId, role: 'reporter', username: 'reporter1', displayName: '송경화', email: 'song@test.kr', token: repToken, permissions: '{}' };

const ins = db.prepare(`INSERT INTO articles (title, body, status, article_type, category_id, reporter, created_at, updated_at, published_at, embargo_at, image, views, source, author_user_id)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  req.headers.origin = req.headers.host ? `http://${req.headers.host}` : '';
  const user = getSessionUser(db, { headers: req.headers });
  const ctx = { req, res, db, tenant, user, query: u.searchParams, categories: listCategories(db), now, settings: getAllSettings(db) };
  if (req.method === 'POST' && u.pathname === '/admin/articles/save') return articleSave(ctx);
  if (req.method === 'POST' && u.pathname === '/admin/articles/bulk') return articlesBulk(ctx);
  res.writeHead(404); res.end('nf');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = async (p, fields, token = adminToken) => {
  const r = await fetch(base + p, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `ns_sid=${token}` }, body: new URLSearchParams(fields).toString() });
  return { status: r.status, loc: r.headers.get('location') || '' };
};
const locText = (l) => decodeURIComponent(String(l).replace(/\+/g, ' '));
const row = (id) => db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
const byTitle = (title) => db.prepare('SELECT * FROM articles WHERE title = ? ORDER BY id DESC').get(title);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  /* ---------- 2) 기사관리 한 줄 표 — 6열 헤더 · 1기사 1줄 · 시간 3종 셀 ---------- */
  {
    const rows = [
      { id: 347951, title: '출력된 기사', reporter: '송경화 기자', source: 'admin', article_type: 'news', status: 'published', category_name: '사회', image: '', views: 54321,
        created_at: '2026-12-30T01:00:00.000Z', updated_at: '2026-12-30T02:30:00.000Z', published_at: '2026-12-30T03:00:00.000Z' },
      { id: 347952, title: '등록대기 기사', reporter: '송경화 기자', source: 'admin', article_type: 'news', status: 'draft', category_name: '사회', image: '', views: 0,
        created_at: '2026-12-30T04:00:00.000Z', updated_at: '2026-12-30T04:10:00.000Z', published_at: null, embargo_at: null },
      { id: 347953, title: '희망 엠바고 초안', reporter: '송경화 기자', source: 'admin', article_type: 'news', status: 'draft', category_name: '사회', image: '', views: 0,
        created_at: '2026-12-30T05:00:00.000Z', updated_at: '2026-12-30T05:10:00.000Z', published_at: null, embargo_at: '2027-01-05T00:00:00.000Z' },
      { id: 347954, title: '엠바고 예약 기사', reporter: '송경화 기자', source: 'admin', article_type: 'news', status: 'embargo', category_name: '사회', image: '', views: 0,
        created_at: '2026-12-30T06:00:00.000Z', updated_at: '2026-12-30T06:10:00.000Z', published_at: '2026-12-31T06:00:00.000Z', embargo_at: '2026-12-31T06:00:00.000Z' },
    ];
    const q = new URLSearchParams();
    const html = articlesPage({ settings, user: adminUser, csrf: adminToken, rows, total: 4, page: 1, totalPages: 1, status: '', q: '', categories, query: q, counts: { total: 4, published: 1, draft: 2, embargo: 1 } });
    const thead = html.slice(html.indexOf('<thead>'), html.indexOf('</thead>'));
    // v14.84: 기사관리 표 — [☐] 번호 | 섹션·제목·(출력위치 배지) | 출력 여부 | 기자명 | 입력·수정·발행 | 조회 | 관리 (넷프로 장점 흡수)
    assert.equal((thead.match(/<th\b/g) || []).length, 10, 'v14.84 정확히 10열 헤더(체크·번호·제목·출력 여부·기자명·입력·수정·발행·조회·관리)');
    for (const label of ['번호', '제목', '출력 여부', '기자명', '입력시간', '수정시간', '발행시간', '조회', '관리']) assert.ok(thead.includes(`>${label}</th>`), '헤더 ' + label);
    assert.ok(thead.indexOf('번호') < thead.indexOf('제목') && thead.indexOf('제목') < thead.indexOf('출력 여부') && thead.indexOf('출력 여부') < thead.indexOf('기자명') && thead.indexOf('기자명') < thead.indexOf('입력시간') && thead.indexOf('입력시간') < thead.indexOf('수정시간') && thead.indexOf('수정시간') < thead.indexOf('발행시간') && thead.indexOf('발행시간') < thead.indexOf('조회') && thead.indexOf('조회') < thead.indexOf('관리'), '헤더 순서: 번호→제목→출력 여부→기자명→입력→수정→발행→조회→관리');
    assert.ok(!thead.includes('>카테고리<'), '섹션은 제목 칸 안의 칩으로 표시(별도 카테고리 헤더 없음)');
    assert.ok(thead.includes('id="checkAll"') && thead.includes('전체선택'), '전체선택 체크박스');
    assert.equal((html.match(/class="art-check"/g) || []).length, 4, '행마다 개별 체크박스');
    assert.equal((html.match(/<tr data-id=/g) || []).length, 4, '1기사 = 1행');
    assert.ok(html.includes('id="bulkForm"') && html.includes('action="/admin/articles/bulk"'), '일괄 작업 바 연동');
    // 시간 3종 — KST 표기(전체 날짜) + 좁은 화면용 짧은 표기
    assert.ok(html.includes('td-time td-art-created" title="입력시간 2026-12-30 10:00"') && html.includes('td-time td-art-updated" title="수정시간 2026-12-30 11:30"') && html.includes('td-time td-art-published" title="발행시간 2026-12-30 12:00"'), '입력·수정·발행 KST 시간 셀');
    assert.ok(html.includes('td-time td-art-published is-empty"') && html.includes('<span class="tm-full">-</span>'), '등록대기 발행시간 -');
    assert.ok(html.includes('td-time td-art-published is-embargo') && html.includes('엠바고 2026-12-31 15:00') && html.includes('엠바고 12.31 15:00'), '엠바고는 엠바고 시각 표시');
    assert.ok(html.includes('희망 엠바고 2027-01-05 09:00'), '초안의 희망 엠바고는 툴툴팁(메타)으로만 표시');
    // 관리 버튼은 제목 칸 안에 컴팩트하게
    assert.ok(html.includes('class="td-article"') && html.includes('<div class="td-actions">') && html.includes('art-act-edit') && html.includes('art-act-status') && html.includes('art-act-delete') && !html.includes('art-act-view'), '관리 버튼(수정·출력/출력대기·삭제 · v14.88 보기 버튼 제거)');
    // 기자(출력 권한 없음) — 체크박스·전체선택 없음, 헤더는 그대로 6열
    const repHtml = articlesPage({ settings, user: repUser, csrf: repToken, rows: [rows[1]], total: 1, page: 1, totalPages: 1, status: '', q: '', categories, query: q, counts: { total: 1, published: 0, draft: 1, embargo: 0 } });
    assert.ok(!repHtml.includes('id="checkAll"') && !repHtml.includes('class="art-check"') && !repHtml.includes('id="bulkForm"'), '기자에게 체크박스·일괄 작업 없음');
    assert.equal(((repHtml.slice(repHtml.indexOf('<thead>'), repHtml.indexOf('</thead>'))).match(/<th\b/g) || []).length, 10, '기자도 10열 헤더');
    // 스타일 — 데스크톱 한 줄 표 + 좁은 화면 카드형(입력·수정·발행 3시간 라벨)
    const css = readFileSync(new URL('../src/public/admin.css', import.meta.url), 'utf8');
    assert.ok(css.includes('.articles-table { table-layout: fixed; }'), '한 줄 표 고정 레이아웃');
    for (const k of ['.articles-table td.td-art-created::before { content: "입력시간"; }', '.articles-table td.td-art-updated::before { content: "수정시간"; }', '.articles-table td.td-art-published::before { content: "발행시간"; }', '.articles-table td.td-time { order: 5;', '.articles-table .art-flex-break { display: block; order: 4; flex: 0 0 100%;', '.articles-table .tm-full { display: none; }']) assert.ok(css.includes(k), 'CSS ' + k);
    assert.ok(html.includes('<span class="art-flex-break" aria-hidden="true"></span>'), '모바일 카드 줄바꿈 브레이크');
  }

  /* ---------- 3) 시간 3종 규칙 — 입력 고정 · 수정 자동 갱신 · 발행 고정 ---------- */
  {
    // 새 기사 즉시출력 저장 (기자명 '송경화' → '송경화 기자' 자동)
    let r = await post('/admin/articles/save', { _csrf: adminToken, id: '', title: '시간 규칙 기사', body: '본문', status: 'published', category_primary: String(catId), reporter: '송경화', reporter_email: 'song@test.kr' });
    assert.equal(r.status, 302, r.loc);
    const a = byTitle('시간 규칙 기사');
    assert.equal(a.reporter, '송경화 기자', '이름만 입력 → 송경화 기자 자동');
    assert.ok(a.created_at && a.published_at && a.updated_at, '세 시각 모두 자동 입력');
    assert.equal(a.created_at, a.published_at, '새 기사 즉시출력: 입력=발행=저장 시각');

    // 수정 저장 — 입력·발행 고정, 수정시간만 자동 갱신
    await sleep(25);
    r = await post('/admin/articles/save', { _csrf: adminToken, id: String(a.id), title: '시간 규칙 기사 (제목 수정)', body: '본문 수정', status: 'published', category_primary: String(catId), reporter: '송경화 기자', reporter_email: 'song@test.kr' });
    assert.equal(r.status, 302, r.loc);
    const a2 = row(a.id);
    assert.equal(a2.created_at, a.created_at, '입력시간(created_at) 고정 — 수정 저장에도 안 바뀜');
    assert.equal(a2.published_at, a.published_at, '발행시간(published_at) 고정 — 제목·본문 수정에도 1초도 안 바뀜');
    assert.notEqual(a2.updated_at, a.updated_at, '수정시간(updated_at) 자동 갱신');
    assert.ok(Date.parse(a2.updated_at) > Date.parse(a.updated_at), '수정시간이 뒤로 감');
    assert.equal(a2.reporter, '송경화 기자', '이미 기자 → 중복으로 안 붙음');

    // 기자명 예시 문구·드롭다운 — 고르면 이메일·‘기자’ 자동, 이미 ‘송경화 기자’면 계정 선택 상태
    const editHtml = editorPage({ settings, user: adminUser, csrf: adminToken, article: a2, categories, isNew: false, query: new URLSearchParams(), reporterOptions: ['송경화 기자'], reporterDirectory: [{ name: '송경화', email: 'song@test.kr', role: 'reporter', source: 'user' }], relatedItems: [] });
    assert.ok(editHtml.includes('placeholder="예: 이름만 입력 (\'기자\' 자동)"'), '기자명 placeholder 개선');
    assert.ok(!editHtml.includes('예: 김세종 기자'), '옛 placeholder 제거');
    assert.ok(editHtml.includes('<option value="송경화" data-email="song@test.kr" selected>'), '송경화 기자 기사 → 계정 드롭다운 선택 상태(정규화 비교)');
    assert.ok(editHtml.includes('name="reporter_email" id="reporterEmail" value="song@test.kr"'), '기자 이메일 자동 입력 유지');
    const aj = readFileSync(new URL('../src/public/admin.js', import.meta.url), 'utf8');
    assert.ok(aj.includes('normReporter') && aj.includes("nameEl.value = normReporter(v)"), 'admin.js — 드롭다운 선택 시 이름에 기자 자동 표시');

    // 다른 기자명 표기 — 편집국·특파원은 그대로 저장
    r = await post('/admin/articles/save', { _csrf: adminToken, id: '', title: '편집국 기사', body: '본문', status: 'published', reporter: '굿뉴스365 편집국' });
    assert.equal(byTitle('편집국 기사').reporter, '굿뉴스365 편집국', '편집국은 그대로');
    r = await post('/admin/articles/save', { _csrf: adminToken, id: '', title: '특파원 기사', body: '본문', status: 'published', reporter: '김두한 특파원' });
    assert.equal(byTitle('특파원 기사').reporter, '김두한 특파원', '특파원은 그대로');

    // 관리자 등록대기 저장 — 입력한 희망 엠바고 시각 보존(일관성), 비우면 제거
    r = await post('/admin/articles/save', { _csrf: adminToken, id: '', title: '희망 엠바고 보존 초안', body: '본문', status: 'draft', embargo_at: '2027-02-01T09:00' });
    assert.equal(r.status, 302, r.loc);
    const d1 = byTitle('희망 엠바고 보존 초안');
    assert.equal(d1.status, 'draft');
    assert.equal(d1.embargo_at, '2027-02-01T00:00:00.000Z', '관리자 draft 저장: 입력한 희망 embargo_at 보존');
    r = await post('/admin/articles/save', { _csrf: adminToken, id: String(d1.id), title: '희망 엠바고 보존 초안', body: '본문', status: 'draft', embargo_at: '' });
    assert.equal(row(d1.id).embargo_at, null, '관리자 draft 저장: 비우면 null');

    // 기자(reporter) 희망 엠바고 보존 — 같은 규칙
    r = await post('/admin/articles/save', { _csrf: repToken, id: '', title: '기자 희망 엠바고 초안', body: '본문', status: 'published', embargo_at: '2027-02-03T09:00' }, repToken);
    assert.equal(r.status, 302, r.loc);
    const d2 = byTitle('기자 희망 엠바고 초안');
    assert.equal(d2.status, 'draft', '기자 저장은 등록대기');
    assert.equal(d2.embargo_at, '2027-02-03T00:00:00.000Z', '기자 draft 저장: 희망 embargo_at 보존');
  }

  /* ---------- 4) 미래 엠바고 안전 가드 — 해제 전 출력·사진 승격 차단 ---------- */
  {
    const FUTURE = '2027-06-01T00:00:00.000Z';
    const PRIV = '/api/onjo/private-media/embargo-photo-abc.png';
    // 미래 엠바고 예약 기사 (비공개 사진)
    const idEmb = Number(ins.run('미래 엠바고 기사', '본문', 'embargo', 'news', catId, '송경화 기자', '2026-12-30T01:00:00.000Z', '2026-12-30T01:00:00.000Z', FUTURE, FUTURE, PRIV, 0, 'admin', adminId).lastInsertRowid);
    // 미래 희망 엠바고가 적힌 등록대기 초안
    const idDesired = Number(ins.run('미래 희망 엠바고 초안', '본문', 'draft', 'news', catId, '송경화 기자', '2026-12-30T02:00:00.000Z', '2026-12-30T02:00:00.000Z', null, FUTURE, PRIV, 0, 'admin', repId).lastInsertRowid);
    // 해제 시각이 지난 엠바고 (공개된 상태)
    const idPast = Number(ins.run('지난 엠바고 기사', '본문', 'embargo', 'news', catId, '송경화 기자', '2026-12-28T01:00:00.000Z', '2026-12-28T01:00:00.000Z', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z', '', 0, 'admin', adminId).lastInsertRowid);
    // 평범한 초안
    const idDraft = Number(ins.run('평범한 초안', '본문', 'draft', 'news', catId, '송경화 기자', '2026-12-30T03:00:00.000Z', '2026-12-30T03:00:00.000Z', null, null, '', 0, 'admin', repId).lastInsertRowid);

    // (a) 단건: 미래 엠바고 기사 → published 전환 차단 (상태 유지 · 사진 그대로 · 안내 메시지)
    let r = await post('/admin/articles/save', { _csrf: adminToken, id: String(idEmb), title: '미래 엠바고 기사', body: '본문', status: 'published', embargo_at: '2027-06-01T09:00' });
    assert.equal(r.status, 302);
    assert.ok(r.loc.includes('err=1'), '오류로 반환: ' + r.loc);
    assert.ok(locText(r.loc).includes('엠바고 해제 시각 전에는 출력할 수 없습니다. 해제 시각을 지우거나 엠바고 해제 후 출력하세요.'), '안내 메시지: ' + locText(r.loc));
    assert.equal(row(idEmb).status, 'embargo', '미래 엠바고: 상태 유지');
    assert.equal(row(idEmb).embargo_at, FUTURE);
    assert.equal(row(idEmb).image, PRIV, '미래 엠바고: 비공개 사진 승격 없음');
    assert.equal(row(idEmb).updated_at, '2026-12-30T01:00:00.000Z', '차단 시 수정시간도 안 바뀜');

    // (b) 단건: 희망 엠바고가 미래인 초안 → 그대로 출력 차단
    r = await post('/admin/articles/save', { _csrf: adminToken, id: String(idDesired), title: '미래 희망 엠바고 초안', body: '본문', status: 'published' });
    assert.ok(r.loc.includes('err=1') && locText(r.loc).includes('엠바고 해제 시각 전에는 출력할 수 없습니다'), '희망 엠바고 초안도 차단: ' + locText(r.loc));
    assert.equal(row(idDesired).status, 'draft');
    assert.equal(row(idDesired).image, PRIV, '사진 승격 없음');

    // (c) 단건: 해제 시각 칸을 명시적으로 비우면(해제) 출력 허용 — 초안은 최초 입력 시각으로 발행
    r = await post('/admin/articles/save', { _csrf: adminToken, id: String(idDesired), title: '미래 희망 엠바고 초안', body: '본문', status: 'published', embargo_at: '' });
    assert.equal(r.status, 302);
    assert.ok(!r.loc.includes('err=1'), '해제 시각을 지우면 허용: ' + r.loc);
    assert.equal(row(idDesired).status, 'published');
    assert.equal(row(idDesired).embargo_at, null);
    assert.equal(row(idDesired).published_at, '2026-12-30T02:00:00.000Z', '초안 → 출력: created_at 유지');

    // (d) 단건: 미래 엠바고 예약 기사도 해제 시각을 지우면(명시적 취소) 출력 허용
    r = await post('/admin/articles/save', { _csrf: adminToken, id: String(idEmb), title: '미래 엠바고 기사', body: '본문', status: 'published', embargo_at: '' });
    assert.equal(r.status, 302);
    assert.ok(!r.loc.includes('err=1'), '명시적 취소 후 출력 허용');
    assert.equal(row(idEmb).status, 'published');
    assert.equal(row(idEmb).embargo_at, null);

    // (e) 단건: 해제 시각이 지난 엠바고는 그대로 출력 허용 · 그 시각 유지
    r = await post('/admin/articles/save', { _csrf: adminToken, id: String(idPast), title: '지난 엠바고 기사', body: '본문', status: 'published', embargo_at: '2026-12-29T09:00' });
    assert.equal(r.status, 302);
    assert.ok(!r.loc.includes('err=1'), '해제 시각이 지난 엠바고는 허용: ' + r.loc);
    assert.equal(row(idPast).status, 'published');
    assert.equal(row(idPast).published_at, '2026-12-29T00:00:00.000Z', '엠바고 → published: 해제 시각 유지');
    assert.equal(row(idPast).embargo_at, null);

    // (f) 일괄: 미래 엠바고(예약·희망) 기사는 빼고, 일반 초안만 즉시출력 — 상태 유지 · 사진 승격 없음
    const idEmb2 = Number(ins.run('미래 엠바고 기사2', '본문', 'embargo', 'news', catId, '송경화 기자', '2026-12-30T04:00:00.000Z', '2026-12-30T04:00:00.000Z', FUTURE, FUTURE, PRIV, 0, 'admin', adminId).lastInsertRowid);
    const idDesired2 = Number(ins.run('미래 희망 엠바고 초안2', '본문', 'draft', 'news', catId, '송경화 기자', '2026-12-30T05:00:00.000Z', '2026-12-30T05:00:00.000Z', null, FUTURE, PRIV, 0, 'admin', repId).lastInsertRowid);
    r = await post('/admin/articles/bulk', { _csrf: adminToken, ids: `${idDraft},${idEmb2},${idDesired2}`, action: 'status:published' });
    assert.equal(r.status, 302, r.loc);
    assert.ok(locText(r.loc).includes('엠바고 해제 시각 전인 2건은 출력하지 않았습니다'), '일괄 부분 차단 안내: ' + locText(r.loc));
    assert.equal(row(idDraft).status, 'published', '일반 초안은 즉시출력');
    assert.equal(row(idDraft).created_at, '2026-12-30T03:00:00.000Z', '일괄 전환에도 입력시간 고정');
    assert.equal(row(idDraft).published_at, '2026-12-30T03:00:00.000Z', '일괄 draft → published: created_at 유지');
    assert.equal(row(idEmb2).status, 'embargo', '일괄: 미래 엠바고 예약 유지');
    assert.equal(row(idEmb2).embargo_at, FUTURE, '일괄: 엠바고 해제 시각 유지');
    assert.equal(row(idEmb2).image, PRIV, '일괄: 비공개 사진 승격 없음');
    assert.equal(row(idDesired2).status, 'draft', '일괄: 희망 엠바고 초안 유지');
    assert.equal(row(idDesired2).image, PRIV, '일괄: 희망 엠바고 초안 사진 승격 없음');

    // (g) 일괄: 전부 미래 엠바고면 오류로 반환하고 아무것도 바뀌지 않는다
    r = await post('/admin/articles/bulk', { _csrf: adminToken, ids: `${idEmb2},${idDesired2}`, action: 'status:published' });
    assert.equal(r.status, 302);
    assert.ok(r.loc.includes('err=1') && locText(r.loc).includes('엠바고 해제 시각 전에는 출력할 수 없습니다. 해제 시각을 지우거나 엠바고 해제 후 출력하세요.'), '일괄 전체 차단: ' + locText(r.loc));
    assert.equal(row(idEmb2).status, 'embargo');
    assert.equal(row(idDesired2).status, 'draft');

    // (h) 일괄: 해제 시각이 지난 엠바고는 출력 허용 · 그 시각 유지, 등록대기로 내리면 엠바고 해제 시각 제거
    const idPast2 = Number(ins.run('지난 엠바고 기사2', '본문', 'embargo', 'news', catId, '송경화 기자', '2026-12-28T02:00:00.000Z', '2026-12-28T02:00:00.000Z', '2026-12-29T05:00:00.000Z', '2026-12-29T05:00:00.000Z', '', 0, 'admin', adminId).lastInsertRowid);
    r = await post('/admin/articles/bulk', { _csrf: adminToken, ids: String(idPast2), action: 'status:published' });
    assert.equal(row(idPast2).status, 'published');
    assert.equal(row(idPast2).published_at, '2026-12-29T05:00:00.000Z', '지난 엠바고 일괄 출력: 해제 시각 유지');
    assert.equal(row(idPast2).embargo_at, null);
    r = await post('/admin/articles/bulk', { _csrf: adminToken, ids: String(idEmb2), action: 'status:draft' });
    assert.equal(row(idEmb2).status, 'draft', '일괄 등록대기(명시적 취소)는 허용');
    assert.equal(row(idEmb2).embargo_at, null, '등록대기로 내리면 엠바고 해제 시각 제거');

    // (i) 손대지 않은 파일 확인 — v14.78: 온조 API 에도 미래 엠바고 가드(R23)가 생겨 관리자 전용 helper·문구만 확인한다
    const apiSrc = readFileSync(new URL('../src/routes/api.mjs', import.meta.url), 'utf8');
    assert.ok(!apiSrc.includes('normalizeReporterName') && !apiSrc.includes('해제 시각을 지우거나 엠바고 해제 후 출력하세요'), 'api.mjs 에 관리자 전용 가드 없음');
    const aiSrc = readFileSync(new URL('../src/ai.mjs', import.meta.url), 'utf8');
    assert.ok(!aiSrc.includes('v14.69'), 'ai.mjs 무변경');
  }
} finally {
  server.close();
}
console.log('PASS article-list-and-reporter-norm (v14.69)');
