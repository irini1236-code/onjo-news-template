// v14.33: 관리자 대시보드·통계 화면 공통 — 수량 숫자 세 자리 쉼표(식별 번호 제외) · 번호 열 한 줄 고정 · 본사(hq) 전용 카드 숨김
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initSchema, getAllSettings } from '../src/db.mjs';
import { DatabaseSync } from 'node:sqlite';
import { dashboardPage, articlesPage, aiQuotaCard, editorPage, nfmt, categoriesPage, commentsPage } from '../src/views/admin.mjs';

const db = new DatabaseSync(':memory:');
initSchema(db);
const st = { ...getAllSettings(db), site_name: '테스트뉴스', plan: '30GB' };
const cats = [
  { id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null, count: 12345 },
  { id: 2, slug: 'politics', name: '정치', sort: 2, parent_id: null, count: 7 },
];
const storage = { totalBytes: 12345678900, uploadsBytes: 9876543210, uploadFiles: 173944, dbBytes: 2469135690 };
const q = new URLSearchParams();

const adminUser = { id: 2, role: 'admin', username: 'admin', displayName: '고객사 관리자', token: 'csrf-admin' };
const hqUser = { id: 1, role: 'hq', username: 'hq', displayName: '본사 관리자', token: 'csrf-hq' };

const stats = { total: 280522, visible: 280498, published: 280000, embargoReleased: 498, draft: 12, embargo: 3, bannersOn: 1234, banners: 1234, reportsNew: 1234 };
const recent = [
  { id: 347951, title: '최근 기사 제목', category_name: '사회', reporter: '김부원', status: 'published', published_at: '2026-12-30T01:00:00.000Z', created_at: '2026-12-30T01:00:00.000Z', views: 12345 },
];
const quota = { month: '2026-12', limit: 1200, used: 1200, remaining: 0, source: 'local' };

// 1) nfmt — 수량 숫자만 세 자리 쉼표
assert.equal(nfmt(280522), '280,522');
assert.equal(nfmt(1234), '1,234');
assert.equal(nfmt(0), '0');
assert.equal(nfmt('9876543'), '9,876,543');

// 2) 대시보드 통계 카드 — 모든 수량에 쉼표
const dashAdmin = dashboardPage({ settings: st, user: adminUser, csrf: adminUser.token, stats, storage, recent, query: q, aiQuota: quota });
for (const s of ['280,522', '280,498', '즉시출력 280,000 · 엠바고 해제 498', '활성 배너', '전체 1,234건', '새 제보', '1,234']) assert.ok(dashAdmin.includes(s), s);
// 최근 기사 표 — 기사 번호(ID)는 쉼표 없이 한 줄(nowrap), 조회수는 쉼표
assert.ok(dashAdmin.includes('<td class="td-num td-recent-id">347951</td>'), 'article id without comma');
assert.ok(!dashAdmin.includes('347,951'), 'article id must not be comma-formatted');
assert.ok(dashAdmin.includes('<td class="td-num td-recent-views">12,345</td>'), 'views with comma');
// AI 한도 카드 — 1,200 / 잔여 0
assert.ok(dashAdmin.includes('월 한도 1,200건'));
assert.ok(dashAdmin.includes('잔여 <strong>0</strong>건'));
assert.ok(aiQuotaCard({ month: '2026-12', limit: 1200, used: 1100, remaining: 100, source: 'local' }).includes('이번 달 사용 <strong>1,100건</strong>'));
assert.ok(aiQuotaCard({ month: '2026-12', limit: 1200, used: 1100, remaining: 100, source: 'local' }).includes('월 한도 <strong>1,200건</strong>'));
assert.ok(aiQuotaCard({ month: '2026-12', limit: 1200, used: 1100, remaining: 100, source: 'local' }).includes('잔여 <strong>100</strong>건'));
// 저장 용량 파일 수
assert.ok(dashAdmin.includes('173,944개 파일'));

// 3) 고객사(admin) 대시보드에는 ‘적용 중인 레이아웃’·‘온조 자동화 API’ 카드가 없다 (본사 hq 전용)
assert.ok(!dashAdmin.includes('적용 중인 레이아웃'), 'layout card hidden for customer admin');
assert.ok(!dashAdmin.includes('온조 자동화 API'), 'onjo api card hidden for customer admin');
assert.ok(!dashAdmin.includes('type-summary'));
// 고객사에게 남는 카드 — AI 한도·저장 용량/구독 상태·빠른 작업
for (const s of ['id="aiQuotaCard"', '저장 용량 · 요금 플랜', '빠른 작업']) assert.ok(dashAdmin.includes(s), s);

const dashHq = dashboardPage({ settings: st, user: hqUser, csrf: hqUser.token, stats, storage, recent, query: q, aiQuota: quota });
assert.ok(dashHq.includes('적용 중인 레이아웃'), 'layout card shown for hq');
assert.ok(dashHq.includes('온조 자동화 API'), 'onjo api card shown for hq');

// 4) 기사 관리 목록 — 탭 건수·총 건수·조회수 쉼표, 기사 번호는 그대로(메타·툴팁에 쉼표 없이)
const listHtml = articlesPage({
  settings: st, user: adminUser, csrf: adminUser.token,
  rows: [{ id: 347951, title: '목록 기사', reporter: '김부원', source: 'admin', article_type: 'news', status: 'published', created_at: '2026-12-30T01:00:00.000Z', updated_at: '2026-12-30T02:30:00.000Z', published_at: '2026-12-30T01:00:00.000Z', views: 54321, category_name: '사회', image: '' }],
  total: 280522, page: 2, totalPages: 18702, status: '', q: '', categories: cats, query: q,
  counts: { total: 280522, published: 280000, draft: 12, embargo: 3 },
});
assert.ok(listHtml.includes('<em>280,522</em>') && listHtml.includes('<em>280,000</em>') && listHtml.includes('<em>12</em>') && listHtml.includes('<em>3</em>'));
assert.ok(listHtml.includes('총 280,522건 · 2 / 18,702 페이지') || listHtml.includes('총 280,522건 · 2 / 18702 페이지'));
// v14.69 한 줄 표: 메타(#번호·카테고리·기자·조회)는 제목 툴툴팁/보조줌으로 — 번호에 쉼표 없음, 조회수는 쉼표
assert.ok(listHtml.includes('#347951') && listHtml.includes('조회 54,321') && !listHtml.includes('347,951'));
assert.ok(listHtml.includes('class="td-time td-art-created"') && listHtml.includes('2026-12-30 10:00') && listHtml.includes('2026-12-30 11:30'), '입력·수정 시간 셀(KST)');

// 5) 기사 수정 화면 조회수 쉼표
const ed = editorPage({
  settings: st, user: adminUser, csrf: adminUser.token, article: { id: 347951, title: '기존', subtitle: '', body: '본문', ai_summary: '', tags: '', category_id: 1, reporter: '', reporter_email: '', status: 'published', published_at: '2026-12-30T01:00:00.000Z', created_at: '2026-12-30T01:00:00.000Z', updated_at: '2026-12-30T01:00:00.000Z', image: '', image_caption: '', image_credit: '', is_top: 0, is_breaking: 0, is_main_photo: 0, is_main_video: 0, body_prefix: 1, article_type: 'news', video_url: '', video_orientation: '', views: 1234567 },
  categories: cats, isNew: false, query: q, reporterOptions: [],
});
assert.ok(ed.includes('<dt>조회수</dt><dd>1,234,567</dd>'));
assert.ok(ed.includes('기사 수정 #347951'));

// 6) 새 기사 AI 패널 잔여 한도도 쉼표
const edNew = editorPage({ settings: st, user: adminUser, csrf: adminUser.token, article: null, categories: cats, isNew: true, query: q, reporterOptions: [], aiQuota: { month: '2026-12', limit: 1200, used: 1000, remaining: 200, source: 'local' } });
assert.ok(edNew.includes('이번 달 잔여 <strong>200</strong>건 <small>/ 한도 1,200건</small>'));

// 7) 카테고리·의견 수
const catHtml = categoriesPage({ settings: st, user: adminUser, csrf: adminUser.token, cats, parents: [cats[0], cats[1]], query: q });
assert.ok(catHtml.includes('12,345건') && catHtml.includes('>7건<'));
const cmHtml = commentsPage({ settings: st, user: adminUser, csrf: adminUser.token, comments: new Array(1234).fill({ id: 1, article_id: 1, article_title: 't', author_name: 'a', content: 'c', created_at: '2026-12-30T01:00:00.000Z' }), query: q });
assert.ok(cmHtml.includes('의견 1,234건입니다'));

// 8) 번호 열 한 줄 고정 CSS · admin.js 한도 숫자 쉼표
const css = readFileSync(new URL('../src/public/admin.css', import.meta.url), 'utf8');
assert.ok(/\.td-num \{[^}]*white-space: nowrap/.test(css));
assert.ok(/\.td-num \{[^}]*min-width: 48px/.test(css));
const js = readFileSync(new URL('../src/public/admin.js', import.meta.url), 'utf8');
assert.ok(js.includes("remaining.toLocaleString('ko-KR')") && js.includes("limit.toLocaleString('ko-KR')"));

console.log('PASS admin-ui');
