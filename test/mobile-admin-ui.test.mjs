// v14.62: 모바일(≤720px) 관리자 화면 — 최근 기사·기사 관리 카드형 목록(제목 세로 깨짐 수정) · 터치용 행 바로가기(수정·출력/등록대기·삭제) · AI 기사 작성 패널 · 지역 칸 폭 축소
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings } from '../src/db.mjs';
import { dashboardPage, articlesPage, editorPage } from '../src/views/admin.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const css = read('src/public/admin.css');

const db = new DatabaseSync(':memory:');
initSchema(db);
const st = { ...getAllSettings(db), site_name: '테스트뉴스', plan: '30GB' };
const cats = [
  { id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null, count: 10 },
  { id: 2, slug: 'politics', name: '정치', sort: 2, parent_id: null, count: 5 },
];
const q = new URLSearchParams();
const admin = { id: 2, role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-admin' };
const reporter = { id: 7, role: 'reporter', username: 'rep', displayName: '기자', token: 'csrf-rep', permissions: '{}' };
const stats = { total: 9, visible: 7, published: 7, embargoReleased: 0, draft: 2, embargo: 0, bannersOn: 0, banners: 0, reportsNew: 0 };
const recent = [
  { id: 348006, title: '서산시, 체납관리TF팀 신설', category_name: '서산시', reporter: '박무숙', status: 'draft', created_at: '2026-12-31T00:00:00.000Z', views: 0 },
  { id: 348005, title: '세종시의회, 내년도 예산안 심사 착수', category_name: '세종', reporter: '이명우', status: 'published', published_at: '2026-12-30T00:00:00.000Z', views: 17 },
];
const row = (over = {}) => ({ id: 348006, title: '서산시, 체납관리TF팀 신설', reporter: '박무숙', source: 'admin', article_type: 'news', status: 'draft', created_at: '2026-12-30T15:00:00.000Z', updated_at: '2026-12-30T16:00:00.000Z', views: 0, category_name: '서산시', image: '', ...over });

/* ---------- 1) CSS: 모바일 카드형 레이아웃 · 지역 칸 폭 ---------- */
assert.ok(css.includes('@media (max-width: 720px)'), '모바일 720px 분기');
for (const sel of [
  '.recent-table thead { display: none; }',
  '.recent-table td.td-recent-title { order: 1; flex: 1 1 100%; min-width: 0; }',
  '.recent-table td.td-recent-actions { order: 6; flex: 1 1 100%; display: flex;',
  '.articles-table thead { display: none; }',
  '.articles-table td.td-article { display: contents; }',
  '.articles-table .td-actions { order: 8; flex: 1 1 100%; display: flex;',
  '.articles-table .td-actions > .art-act-status { display: flex; }',
  '.articles-table .art-flex-break { display: block; order: 4; flex: 0 0 100%;',
  '.articles-table td.td-art-created::before { content: "입력시간"; }',
  '.articles-table td.td-art-updated::before { content: "수정시간"; }',
  '.articles-table td.td-art-published::before { content: "발행시간"; }',
  '.dash-mobile-bar { display: flex; margin-bottom: 14px; }',
  '.adm-toolbar .btn-adm-primary { margin-left: 0; width: 100%; min-height: 44px;',
  '.ed-inline-row.ed-category-row { grid-template-columns: repeat(2, minmax(0, 1fr));',
  '.ai-draft-btn { min-height: 44px;',
  '.ai-file-picker .btn-adm { flex: 1 1 140px; min-height: 40px;',
]) assert.ok(css.includes(sel), sel);
assert.ok(css.includes('-webkit-line-clamp: 2'), '제목 최대 2줄');
assert.ok(css.includes('word-break: keep-all'), '한글 단어 단위 줄바꿈');
assert.ok(css.includes('min-width: 38px') || css.includes('min-height: 38px'), '터치용 행 버튼 높이');
// 데스크톱(>720px)에서는 모바일 전용 요소 숨김 — 기존 표 레이아웃 유지
assert.ok(css.includes('.dash-mobile-bar { display: none; }'));
assert.ok(css.includes('.recent-table .td-recent-actions { display: none; }'));
// v14.77: 기사 관리 행의 상태 버튼(출력/출력대기)은 PC 한 줄 표에서도 보인다 — 데스크톱 숨김 규칙 제거
assert.ok(!css.includes('.td-actions > .art-act-status { display: none; }') && !css.includes('.articles-table .td-actions > .art-act-status { display: none; }'), 'PC에서도 상태 버튼 숨김 없음');
// 지역 칸 폭 축소 — 균등 4칸(1fr × 4)이 아니라 지역은 좁게(0.55fr·최소 88px), 하위분류는 ‘없음 (지역만 적용)’이 잘리지 않게 최소 146px
assert.ok(!/\.ed-category-row \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/.test(css), '지역 포함 균등 4칸 아님');
const catRule = (css.match(/^\.ed-category-row \{[^\n]*$/m) || [''])[0];
assert.ok(/minmax\(88px, 0\.55fr\)/.test(catRule) && /minmax\(146px, 1fr\)/.test(catRule), '지역·하위분류 폭 규칙: ' + catRule);
// 모바일 2단 분류 행은 기존 1열 규칙보다 뒤에 선언돼야 이긴다
assert.ok(css.indexOf('.ed-inline-row.ed-category-row {') > css.indexOf('.ed-inline-row, .editor-side .ed-2col, .editor-compact .ed-2col { grid-template-columns: minmax(0, 1fr); }'), '모바일 2열 규칙 우선');

/* ---------- 2) 대시보드 — 최근 기사 카드형 행 + 수정·출력/등록대기·삭제 ---------- */
const dash = dashboardPage({ settings: st, user: admin, csrf: admin.token, stats, storage: null, recent, query: q, aiQuota: { month: '2026-12', limit: 1200, used: 1, remaining: 1199, source: 'local' } });
assert.ok(dash.includes('class="dash-mobile-bar"') && dash.includes('href="/admin/articles/new">＋ 새 기사 작성</a>'), '대시보드 상단 새 기사 작성 버튼');
assert.ok(dash.includes('class="adm-table recent-table"') && dash.includes('recent-table-wrap'), '최근 기사 표에 recent-table 클래스');
assert.ok(dash.includes('class="td-num td-recent-id">348006</td>') && dash.includes('class="td-title td-recent-title"'), '최근 기사 td 클래스');
assert.ok(dash.includes('class="td-num td-recent-views">17</td>'), '조회수 칸');
// 등록대기(draft) 행 → 출력 버튼(기존 일괄 상태 전환 엔드포인트 1건)
assert.ok(dash.includes('action="/admin/articles/bulk"') && dash.includes('name="action" value="status:published" class="btn-adm btn-adm-xs btn-adm-primary">출력</button>'), 'draft → 출력');
assert.ok(dash.includes('<input type="hidden" name="ids" value="348006">') && dash.includes('<input type="hidden" name="back" value="/admin">'), '1건 ids·복귀 경로');
// 출력(published) 행 → 등록대기 버튼
assert.ok(dash.includes('name="action" value="status:draft" class="btn-adm btn-adm-xs btn-adm-ghost">출력대기</button>'), 'published → 출력대기');
// 삭제 — 기존 삭제 엔드포인트 + confirm 문구 + CSRF
assert.ok(dash.includes('action="/admin/articles/348005/delete"') && dash.includes('data-confirm="이 기사를 삭제하시겠습니까? 삭제 후 복구할 수 없습니다."'), '삭제 엔드포인트·확인창');
assert.ok(dash.includes('class="td-recent-actions"') && dash.includes('href="/admin/articles/348006/edit">수정</a>'), '수정 링크');
assert.ok((dash.match(/name="_csrf" value="csrf-admin"/g) || []).length >= 2, 'CSRF 토큰');
assert.ok(dash.includes('data-confirm="이 기사를 출력하시겠습니까? 바로 공개됩니다."'), '출력 확인창');

// 기자(reporter) — 서버가 허용하지 않는 출력/등록대기·삭제 버튼은 숨김
const dashRep = dashboardPage({ settings: st, user: reporter, csrf: reporter.token, stats, storage: null, recent, query: q, aiQuota: { month: '2026-12', limit: 1200, used: 1, remaining: 1199, source: 'local' } });
assert.ok(!dashRep.includes('action="/admin/articles/bulk"'), '기자에게 상태 전환 버튼 없음');
assert.ok(!dashRep.includes('/delete'), '기자에게 삭제 버튼 없음');
assert.ok(dashRep.includes('/admin/articles/348006/edit">수정</a>'), '기자 본인 미출력 기사 수정 링크');

/* ---------- 3) 기사 관리 목록 — 카드형 행 + 출력/등록대기·삭제 ---------- */
const list = articlesPage({
  settings: st, user: admin, csrf: admin.token,
  rows: [row({ id: 348006, status: 'draft' }), row({ id: 348005, status: 'published', published_at: '2026-12-30T00:00:00.000Z', views: 17, title: '세종시의회, 내년도 예산안 심사 착수' })],
  total: 2, page: 2, totalPages: 3, status: 'draft', q: '예산', categories: cats, query: q,
  counts: { total: 2, published: 1, draft: 1, embargo: 0 },
});
assert.ok(list.includes('class="adm-card art-list-card"') && list.includes('articles-table-wrap'), '목록 카드·wrap 클래스');
assert.ok(list.includes('td-time td-art-created') && list.includes('td-time td-art-updated') && list.includes('td-time td-art-published') && list.includes('<td class="td-art-status">'), '목록 td 클래스(입력·수정·발행 3시간)');
assert.ok(list.includes('2026-12-31 00:00') && list.includes('2026-12-30 09:00') && list.includes('2026-12-31 01:00'), 'KST 입력·발행 시간 표기');
assert.ok(list.includes('<td class="td-time td-art-published is-empty"') && list.includes('<span class="tm-full">-</span>'), '등록대기 발행시간 -');
assert.ok(list.includes('class="btn-adm btn-adm-xs btn-adm-ghost art-act-edit"'), '수정 버튼 클래스');
assert.ok(list.includes('class="art-act-status"') && list.includes('name="action" value="status:published"') && list.includes('>출력</button>'), 'draft 행 출력 버튼');
assert.ok(list.includes('name="action" value="status:draft"') && list.includes('>출력대기</button>'), 'published 행 출력대기 버튼');
// 복귀 경로 — 현재 필터·페이지 유지
assert.ok(list.includes('name="back" value="/admin/articles?status=draft&amp;q=%EC%98%88%EC%82%B0&amp;page=2"'), '필터·페이지 유지 복귀 경로');
assert.ok(list.includes('action="/admin/articles/348006/delete"') && list.includes('action="/admin/articles/348005/delete"') && list.includes('data-confirm="이 기사를 삭제하시겠습니까? 삭제 후 복구할 수 없습니다."'), '삭제 엔드포인트·확인창');
assert.ok(list.includes('art-act-edit') && list.includes('class="art-act-delete"') && !list.includes('art-act-view') && !list.includes('>보기</a>'), 'v14.88: 수정·출력·삭제만(보기 버튼 제거)');
// 엠바고 예약 행 → 예약 취소 안내 후 등록대기
const listEmb = articlesPage({
  settings: st, user: admin, csrf: admin.token,
  rows: [row({ id: 348004, status: 'embargo', embargo_at: '2026-12-31T06:00:00.000Z' })],
  total: 1, page: 1, totalPages: 1, status: '', q: '', categories: cats, query: q,
  counts: { total: 1, published: 0, draft: 0, embargo: 1 },
});
assert.ok(listEmb.includes('name="action" value="status:draft"') && listEmb.includes('엠바고 예약을 취소하고 출력대기로 내리시겠습니까?'), '엠바고 행 처리');
assert.ok(listEmb.includes('td-art-published is-embargo') && listEmb.includes('엠바고 2026-12-31 15:00') && listEmb.includes('엠바고 12.31 15:00'), '엠바고 예약 시각 표시');

// 기자(reporter) 목록 — 상태 전환·삭제 버튼 없음, 체크박스 칸 빈 칸
const listRep = articlesPage({
  settings: st, user: reporter, csrf: reporter.token,
  rows: [row({ id: 348006, status: 'draft', author_user_id: 7 })],
  total: 1, page: 1, totalPages: 1, status: '', q: '', categories: cats, query: q,
  counts: { total: 1, published: 0, draft: 1, embargo: 0 },
});
assert.ok(!listRep.includes('art-act-status') && !listRep.includes('action="/admin/articles/348006/delete"'), '기자에게 출력·삭제 없음');
assert.ok(!listRep.includes('class="art-check"'), '기자에게 일괄 선택 체크박스 없음');
assert.ok(listRep.includes('<td class="td-check"></td>'), '빈 체크박스 칸 클래스(모바일에서 숨김)');

/* ---------- 4) 새 기사 작성 — AI 패널 · 분류/지역 줄 · 저장 버튼 마크업 유지 ---------- */
const edNew = editorPage({ settings: st, user: admin, csrf: admin.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [], aiQuota: { month: '2026-12', limit: 1200, used: 1, remaining: 1199, source: 'local' } });
assert.ok(edNew.includes('id="aiDraftPanel"') && edNew.includes('id="aiDraftBtn"') && edNew.includes('>✨ AI 기사 작성</button>'));
assert.ok(edNew.includes('class="ai-file-picker"') && edNew.includes('id="aiDraftSource"'));
assert.ok(edNew.includes('class="ed-inline-row ed-category-row"') && edNew.includes('id="regionPrimary"') && edNew.includes('id="regionSecondary"'));
assert.ok(edNew.includes('class="status-radios status-radios-compact"') && edNew.includes('class="editor-actions"'));

console.log('PASS mobile-admin-ui');
