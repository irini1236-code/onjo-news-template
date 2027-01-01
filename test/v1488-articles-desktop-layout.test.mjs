// v14.88: 기사관리 PC 레이아웃 개선 (3곳 공통 — 템플릿 · 굿뉴스365 · 시사픽)
//  ① 왼쪽 관리자 메뉴판 슬림화(250 → 168px) · 메뉴명 '회원 · 권한 관리' → '회원관리' · 모든 메뉴 한 줄
//  ② '조회' ↔ '관리' 겹침('1보기') 해소 — 조회는 숫자만 오른쪽 정렬(우측 여백 10px), 관리는 버튼이 칸을 절대 넘지 않음
//  ③ 입력·수정·발행 시간 3열을 2줄 컴팩트(12-31 / 23:39)로 좁혀(114 → 48px) 아낀 폭을 제목 열에 몰아준다
//  ④ '보기'·'미리보기' 버튼 제거 — 제목 클릭으로 공개 기사(/article/:id) · 출력대기/엠바고 미리보기(/admin/articles/:id/preview)
//     관리 열은 [수정] [출력/출력대기] [삭제] 3개 버튼만
//  ⑤ 상·하단 일괄 작업 바는 체크하지 않아도 항상 표시 — 선택 0건이면 is-idle(흐리게) + 누르면 "기사를 먼저 선택해 주세요" 안내
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { articlesPage } from '../src/views/admin.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const css = read('src/public/admin.css');
const adminJs = read('src/public/admin.js');
const adminViews = read('src/views/admin.mjs');

/* ============================================================
 * 0) 소스 가드 — 사이드바 · 표 폭 · 컴팩트 시간 · 일괄 바
 * ============================================================ */
// ① 사이드바 슬림화 + 메뉴명 축약
assert.ok(css.includes('.adm-shell { display: grid; grid-template-columns: 168px minmax(0, 1fr); min-height: 100vh; }'), '사이드바 168px 그리드');
assert.ok(!css.includes('grid-template-columns: 250px minmax(0, 1fr)'), '옛 250px 사이드바 제거');
assert.ok(adminViews.includes("{ key: 'users', href: '/admin/users', label: '회원관리' }"), "사이드바 메뉴명 '회원관리'");
assert.ok(adminViews.includes("title: '회원 · 권한 관리'"), '회원 관리 페이지 제목은 유지');
assert.ok(css.includes('.adm-nav-label { display: inline-flex; align-items: center; gap: 6px; min-width: 0; white-space: nowrap; }'), '메뉴 라벨 한 줄 고정');
assert.ok(/\.adm-nav-item \{[^}]*white-space: nowrap;[^}]*\}/.test(css), '메뉴 항목 한 줄 고정');
assert.ok(css.includes('.adm-brand-mark { flex: none; display: grid; place-items: center; width: 34px; height: 34px;'), '로고 표식 34px 슬림');
assert.ok(css.includes('.adm-brand-text span { font-size: 11px; color: rgba(255, 255, 255, .55); letter-spacing: .02em; white-space: nowrap; }'), '역할 배지 한 줄');

// ② 조회 ↔ 관리 분리
assert.ok(css.includes('.articles-table th.th-views, .articles-table td.td-art-views { width: 56px; padding-left: 4px; padding-right: 10px; text-align: right; font-size: 12px; color: var(--ink-2); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }'), '조회 셀: 숫자만 우측 정렬 · 우측 여백 10px · 넘침 숨김');
assert.ok(css.includes('.articles-table th.th-views { padding-right: 10px; text-align: right; }'), '조회 헤더도 우측 정렬 + 여백');
assert.ok(css.includes('.articles-table th.th-manage, .articles-table td.td-manage { width: 152px; padding-left: 10px; padding-right: 4px; }'), '관리 칸 152px · 좌측 여백 10px');
assert.ok(css.includes('.articles-table td.td-manage .td-actions { display: flex; justify-content: flex-end; flex-wrap: nowrap; gap: 4px; }'), '관리 버튼 flex · gap 4px · 줄바꿈 없음');
assert.ok(css.includes('.articles-table td.td-art-status { padding-left: 6px; padding-right: 6px; }') && css.includes('.articles-table .td-actions .btn-adm-xs { padding: 4px 5px; }'), '데스크톱 상태·버튼 여백 조정(≥1101px 전용)');
assert.ok(css.indexOf('@media (min-width: 1101px)') > css.indexOf('.articles-table td.td-manage .td-actions { display: flex;'), '버튼 여백 조정은 데스크톱 미디어 안(모바일 카드 규칙 보존)');

// ③ 시간 3열 2줄 컴팩트
assert.ok(css.includes('.articles-table th.th-created, .articles-table th.th-updated, .articles-table th.th-published { width: 48px; padding-left: 4px; padding-right: 4px; font-size: 11px; letter-spacing: -0.02em; }'), '시간 3열 48px(114 → 48)');
assert.ok(css.includes('.articles-table .tm-cmp { display: flex; flex-direction: column; align-items: flex-start; gap: 0; line-height: 1.28; }') && css.includes('.articles-table .tm-cmp .tm-d { color: var(--ink-3); }') && css.includes('.articles-table .tm-cmp .tm-t { color: var(--ink-2); font-weight: 600; }'), '2줄 컴팩트 CSS');
assert.ok(css.includes('.articles-table td.td-time.is-embargo .tm-cmp .tm-d, .articles-table td.td-time.is-embargo .tm-cmp .tm-t { color: #b45309; font-weight: 700; }'), '엠바고 컴팩트 호박색');
assert.ok(css.includes('.articles-table .tm-cmp { display: none; }') && css.includes('.articles-table .tm-short { display: inline; }'), '좁은 화면(카드형)은 tm-short 유지 · tm-cmp 숨김');
assert.ok(css.includes('@media (min-width: 1101px) {\n  .adm-card.art-list-card { padding: 20px 14px 16px; }\n}'), '기사 목록 카드 좌우 여백 축소(+20px)');
// 좁은 데스크톱(1101~1360)
assert.ok(css.includes('@media (max-width: 1360px) and (min-width: 1101px)') && css.includes('.articles-table th.th-manage, .articles-table td.td-manage { width: 146px; padding-left: 8px; }'), '좁은 데스크톱 관리 칸 146px');
assert.ok(!css.includes('.articles-table th.th-created, .articles-table th.th-updated, .articles-table th.th-published { width: 86px; }'), '좁은 데스크톱 옛 86px 시간열 제거');

// ④ 보기·미리보기 버튼 제거
assert.ok(!adminViews.includes('art-act-view'), '보기 버튼 클래스 제거');
assert.ok(!adminViews.includes('art-act-preview'), '미리보기 버튼 클래스 제거');

// ⑤ 일괄 바 항시 표시
assert.ok(adminViews.includes("top ? ' id=\"bulkForm\" class=\"bulk-form is-idle\"' : ' class=\"bulk-form bulk-form-bottom is-idle\"'"), '일괄 바 항시 표시(숨김 없음 · is-idle)');
assert.ok(adminViews.includes('<span class="bulk-need" role="status" aria-live="polite" hidden>기사를 먼저 선택해 주세요</span>'), '일괄 바 안내 문구 요소');
assert.ok(!/id="bulkForm" class="bulk-form" hidden/.test(adminViews), '옛 hidden 일괄 바 제거');
assert.ok(adminJs.includes("f.classList.toggle('is-idle', sel.length === 0);") && !adminJs.includes("if (sel.length > 0) f.removeAttribute('hidden'); else f.setAttribute('hidden', '');"), 'admin.js: 숨김 대신 is-idle 전환');
assert.ok(adminJs.includes('showBulkNeed') && adminJs.includes("need.hidden = false;") && adminJs.includes("bulkNeedTimers[idx] = setTimeout(function () { need.hidden = true; }, 4000);"), 'admin.js: 0건 제출 시 안내 표시');
assert.ok(css.includes('.bulk-form.is-idle { border-color: var(--line); background: #f8fafc; }') && css.includes('.bulk-form.is-idle .btn-adm[data-bulk-btn] { opacity: .5; box-shadow: none; }') && css.includes('.bulk-need[hidden] { display: none; }'), 'is-idle·bulk-need CSS');
assert.ok(adminViews.includes('/assets/admin.css?v=36') && adminViews.includes('/assets/admin.js?v=24'), '캐시 버스터 admin.css v33 · admin.js v22');

/* ============================================================
 * 1) articlesPage 마크업
 * ============================================================ */
const settings = { site_name: '테스트뉴스', plan: '30GB' };
const cats = [
  { id: 1, slug: 'local', name: '지역 보도자료', sort: 1, parent_id: null, count: 10 },
  { id: 2, slug: 'cheonan', name: '천안시', sort: 1, parent_id: 1, count: 5 },
];
const q = new URLSearchParams();
const adminUser = { id: 2, role: 'admin', username: 'admin', displayName: '관리자', token: 'csrf-admin' };
const reporter = { id: 7, role: 'reporter', username: 'rep', displayName: '기자', token: 'csrf-rep', permissions: '{}' };
const mkRow = (over = {}) => ({
  id: 348011, title: '기사 제목', reporter: '송경화 기자', source: 'admin', article_type: 'news', status: 'published',
  created_at: '2026-12-30T15:00:00.000Z', updated_at: '2026-12-30T16:00:00.000Z', published_at: '2026-12-30T16:00:00.000Z',
  views: 0, category_name: '천안시', parent_category_name: '지역 보도자료', image: '', is_top: 0, is_top_news: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, ...over,
});
const rows = [
  mkRow({ id: 348011, status: 'published', views: 12345 }),
  mkRow({ id: 348012, status: 'draft', published_at: null, embargo_at: null }),
  mkRow({ id: 348013, status: 'embargo', published_at: null, embargo_at: '2099-01-01T00:00:00.000Z' }),
];
const counts = { total: 3, published: 1, draft: 1, embargo: 1 };
const html = articlesPage({ settings, user: adminUser, csrf: adminUser.token, rows, total: 3, page: 1, totalPages: 1, status: '', q: '', categories: cats, query: q, counts });

// ⑤ 일괄 바 2개 — hidden 없음 · is-idle · 안내 요소 · 전체선택·버튼 그대로
assert.equal((html.match(/class="bulk-form[^"]*"/g) || []).length, 2, '일괄 바 2개');
assert.ok(html.includes('id="bulkForm" class="bulk-form is-idle"') && html.includes('class="bulk-form bulk-form-bottom is-idle"'), '상·하단 바 항시 표시(is-idle)');
assert.ok(!/class="bulk-form[^"]*"[^>]*\shidden/.test(html), '일괄 바에 hidden 속성 없음');
assert.equal((html.match(/class="bulk-need" role="status" aria-live="polite" hidden>기사를 먼저 선택해 주세요<\/span>/g) || []).length, 2, '상·하단 바 안내 요소 2개');
for (const val of ['delete', 'status:published', 'status:draft', 'headline:on', 'headline:off', 'position', 'move']) {
  assert.ok((html.match(new RegExp(`name="action" value="${val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'g')) || []).length >= 2, `일괄 버튼 ${val} 상·하단`);
}
assert.equal((html.match(/data-checkall/g) || []).length, 2, '전체선택 체크박스 2개');

// ②③④ 행 — 시간은 2줄 컴팩트(12-31 / 00:00), 관리 열은 3개 버튼만
const rowOf = (id) => html.slice(html.indexOf(`<tr data-id="${id}"`), html.indexOf('</tr>', html.indexOf(`<tr data-id="${id}"`)));
const rPub = rowOf(348011);
const rDraft = rowOf(348012);
const rEmb = rowOf(348013);

assert.ok(rPub.includes('<span class="tm-cmp"><span class="tm-d">12-31</span><span class="tm-t">00:00</span></span>'), '입력시간 2줄 컴팩트(12-31 / 00:00 KST)');
assert.ok(rPub.includes('<span class="tm-cmp"><span class="tm-d">12-31</span><span class="tm-t">01:00</span></span>'), '수정·발행시간 2줄 컴팩트(12-31 / 01:00 KST)');
assert.ok(rPub.includes('title="입력시간 2026-12-31 00:00"') && rPub.includes('<span class="tm-full">2026-12-31 00:00</span>'), '전체 시각은 툴툴팁·tm-full 에 그대로');
assert.ok(rPub.includes('<span class="tm-short">12.31 00:00</span>'), '좁은 화면용 tm-short 유지');
assert.equal((rPub.match(/class="tm-cmp"/g) || []).length, 3, '입력·수정·발행 3칸 모두 컴팩트');
assert.ok(rPub.includes('<td class="td-art-views">12,345</td>'), '조회는 숫자만(쉼표)');
// 출력대기 — 발행시간 없음
assert.ok(rDraft.includes('<td class="td-time td-art-published is-empty"') && rDraft.includes('<span class="tm-full">-</span><span class="tm-cmp"><span class="tm-d">-</span><span class="tm-t">&nbsp;</span></span><span class="tm-short">-</span>'), '출력대기 발행시간 - (컴팩트 포함)');
// 엠바고 — 호박색 컴팩트 + 상태 배지 엠바고
assert.ok(rEmb.includes('<td class="td-time td-art-published is-embargo" title="발행시간(엠바고 해제 예약) 2099-01-01 09:00">'), '엠바고 칸 제목·툴툴팁');
assert.ok(rEmb.includes('<span class="tm-full">엠바고 2099-01-01 09:00</span><span class="tm-cmp"><span class="tm-d">01-01</span><span class="tm-t">09:00</span></span><span class="tm-short">엠바고 01.01 09:00</span>'), '엠바고 2줄 컴팩트(날짜·시각만)');
assert.ok(rEmb.includes('<span class="badge badge-warn">엠바고</span>'), '엠바고 상태 배지는 앞 칸에 그대로');

// ④ 관리 열 — [수정] [출력/출력대기] [삭제] 정확히 3개. 보기·미리보기 없음
for (const [label, r] of [['출력됨', rPub], ['출력대기', rDraft], ['엠바고', rEmb]]) {
  assert.ok(!r.includes('art-act-view') && !r.includes('art-act-preview') && !r.includes('>보기</a>') && !r.includes('>미리보기</a>'), `${label} 행: 보기·미리보기 버튼 없음`);
  assert.equal((r.match(/class="btn-adm btn-adm-xs/g) || []).length, 3, `${label} 행: 관리 버튼 3개`);
  assert.ok(r.includes('class="btn-adm btn-adm-xs btn-adm-ghost art-act-edit"') && r.includes('>수정</a>'), `${label} 행: 수정`);
  assert.ok(r.includes('action="/admin/articles/3480'), `${label} 행: 삭제 폼`);
  assert.ok(r.includes('class="btn-adm btn-adm-xs btn-adm-danger">삭제</button>'), `${label} 행: 삭제`);
}
assert.ok(rPub.includes('value="status:draft"') && rPub.includes('>출력대기</button>'), '출력됨 행 → 출력대기 버튼');
assert.ok(rDraft.includes('value="status:published"') && rDraft.includes('>출력</button>'), '출력대기 행 → 출력 버튼');
assert.ok(rEmb.includes('value="status:draft"') && rEmb.includes('>출력대기</button>'), '엠바고 행 → 출력대기 버튼');
// 제목 클릭은 그대로 — 출력됨→수정 화면, 출력대기·엠바고→미리보기
assert.ok(rPub.includes('class="td-article-title" href="/admin/articles/348011/edit"'), '출력됨 제목 → 수정 화면');
assert.ok(rDraft.includes('class="td-article-title" href="/admin/articles/348012/preview"'), '출력대기 제목 → 미리보기');
assert.ok(rEmb.includes('class="td-article-title" href="/admin/articles/348013/preview"'), '엠바고 제목 → 미리보기');

// 10열 헤더 그대로
const thead = html.slice(html.indexOf('<thead>'), html.indexOf('</thead>'));
assert.equal((thead.match(/<th\b/g) || []).length, 10, '10열 헤더 유지');
for (const label of ['번호', '제목', '출력 여부', '기자명', '입력시간', '수정시간', '발행시간', '조회', '관리']) assert.ok(thead.includes(`>${label}</th>`), '헤더 ' + label);

// 기자(reporter) — 일괄 바 없음 · 제목 클릭 미리보기 · 관리 버튼은 수정만(출력/삭제 권한 없음)
const repHtml = articlesPage({ settings, user: reporter, csrf: reporter.token, rows: [rows[1]], total: 1, page: 1, totalPages: 1, status: 'draft', q: '', categories: cats, query: q, counts });
assert.ok(!repHtml.includes('bulk-form') && !repHtml.includes('bulk-need'), '기자에게 일괄 바 없음');
assert.ok(repHtml.includes('class="td-article-title" href="/admin/articles/348012/preview"') && repHtml.includes('>수정</a>') && !repHtml.includes('art-act-status') && !repHtml.includes('>삭제</button>'), '기자: 제목 클릭 미리보기 + 수정만');

console.log('PASS v1488 articles desktop layout: 사이드바 168px(회원관리) · 조회↔관리 분리 · 2줄 컴팩트 시간(48px) + 제목 확대 · 보기/미리보기 버튼 제거(관리 3버튼) · 상하단 일괄 바 항시 표시(is-idle + 안내)');
