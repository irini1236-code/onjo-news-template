// v14.95: AI 기사 작성 — 자사 최근 연관 기사 찾기 + AI 맥락 주입 + 하단 ‘관련기사’ 자동 연결 (3곳 공통)
//   · GET /admin/api/related-recent — 관리자·기자 인증(비로그인 401 · 일반독자 403)
//   · published + 기간(90일 기본 · 180 · 365 · all) · 제목·부제만 키워드 매칭(본문 LIKE 스캔 없음) · 최대 8건 · exclude_id 자기 제외
//   · 성능 가드레일: 500건 청크 스캔 + 1.5초 시간 예산(28만 건에서도 본문 스캔 금지)
//   · POST /api/admin/ai-draft related_article_ids(최대 5) → ai.mjs 프롬프트 ‘참고할 자사 최근 기사 맥락’ 주입 + related_context 응답
//   · 자동 조회는 0.8초 디바운스 · 10자 이상 · 동일 키워드 중복 호출 방지 · AbortController · 결과는 기본 체크 해제(선택 대기)
//   · 저장된 related_ids → 독자 기사 하단 ‘관련기사’ 렌더 (관리자 참고 출처 박스는 관리자 화면에만)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, setSetting } from '../src/db.mjs';
import * as store from '../src/store.mjs';
import { hashPassword, createSession, SESSION_COOKIE } from '../src/auth.mjs';
import { buildArticlePrompt, generateArticleDraft, relatedContextPrompt } from '../src/ai.mjs';
import { adminRelatedRecent } from '../src/routes/admin.mjs';
import { adminAiDraft } from '../src/routes/api.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const DAY = 86400000;
const NOW = '2027-01-01T13:00:00.000Z';
const isoAgo = (days) => new Date(Date.parse(NOW) - days * DAY).toISOString();

/* ============================================================
 * 1) 키워드 추출 · 기간 정규화 · 평문 발췌 헬퍼
 * ============================================================ */
{
  assert.equal(store.RECENT_RELATED_DAYS, 90, '기본 기간 90일');
  assert.equal(store.RECENT_RELATED_LIMIT, 8, '결과 최대 8건');
  assert.equal(store.RECENT_RELATED_MAX_SELECT, 5, '선택 최대 5건');
  assert.equal(store.RECENT_RELATED_EXCERPT_CHARS, 220, '발췌 220자');
  assert.equal(store.RECENT_RELATED_BUDGET_MS, 1500, '시간 예산 1.5초');

  assert.equal(store.normalizeRecentDays(undefined), 90);
  assert.equal(store.normalizeRecentDays(''), 90);
  assert.equal(store.normalizeRecentDays('90'), 90);
  assert.equal(store.normalizeRecentDays('180'), 180);
  assert.equal(store.normalizeRecentDays('365'), 365);
  assert.equal(store.normalizeRecentDays('all'), 'all');
  assert.equal(store.normalizeRecentDays('전체'), 'all');
  assert.equal(store.normalizeRecentDays('77'), 90, '허용되지 않는 기간은 기본 90일');

  const kws = store.extractRecentKeywords('세종시가 내년도 보통교부세 1조 원을 교부받아 지역 현안 사업에 투입한다. 보통교부세는 지방재정의 핵심이다.');
  assert.ok(kws.includes('보통교부세'), '핵심 명사 추출: ' + kws.join(','));
  assert.ok(kws.length <= 5, '키워드 최대 5개');
  assert.ok(!kws.includes('세종시') && !kws.includes('투입한다'), '지명·서술어 제외');
  assert.deepEqual(store.extractRecentKeywords('세종'), ['세종'], '지명뿐이면 입력 낱말 그대로');
  assert.deepEqual(store.extractRecentKeywords('교부세'), ['교부세']);
  assert.deepEqual(store.extractRecentKeywords(''), []);
  assert.deepEqual(store.extractRecentKeywords('   '), []);

  const ex = store.plainTextExcerpt('<p>세종시가 <b>보통교부세</b>를 확보했다.</p><script>alert(1)</script>', 220);
  assert.equal(ex, '세종시가 보통교부세를 확보했다.', 'HTML 태그·스크립트 제거 평문');
  const long = store.plainTextExcerpt('가'.repeat(400), 220);
  assert.equal(Array.from(long).length, 220, '발췌 최대 220자');
}

/* ============================================================
 * 2) 최근 연관 기사 조회 — published · 기간(90/180/365/all) · 제목/부제만 · 자기 제외 · 최대 8건
 * ============================================================ */
const db = new DatabaseSync(':memory:');
initSchema(db);
const mkCat = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)');
const cRoot = Number(mkCat.run('news', '뉴스', 1, null, NOW).lastInsertRowid);
const cSoc = Number(mkCat.run('society', '사회', 2, cRoot, NOW).lastInsertRowid);
const insArt = db.prepare(`INSERT INTO articles (title, subtitle, body, tags, category_id, reporter, reporter_email, status, published_at, created_at, updated_at, source)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,'admin')`);
const addArt = (title, { subtitle = '', body = '<p>본문입니다.</p>', status = 'published', published_at = isoAgo(10), category_id = cSoc } = {}) => {
  const t = published_at;
  return Number(insArt.run(title, subtitle, body, '', category_id, '홍길동 기자', 'hong@example.kr', status, t, t, t).lastInsertRowid);
};
const a10 = addArt('세종시 보통교부세 1조 원 확보', { published_at: isoAgo(10), body: '<p>세종시가 내년도 보통교부세 1조 원을 확보했다. 자체 세입은 늘었다.</p>' });
const aSub = addArt('지방재정 지원 확대', { subtitle: '보통교부세 배분 기준 개편', published_at: isoAgo(6) });
const a120 = addArt('세종시 보통교부세 증액 요구', { published_at: isoAgo(120) });
const a200 = addArt('세종시 보통교부세 배분 설명회', { published_at: isoAgo(200) });
const a400 = addArt('세종시 보통교부세 옛 기사', { published_at: isoAgo(400) });
const aDraft = addArt('세종시 보통교부세 초안', { status: 'draft', published_at: isoAgo(5) });
const aEmbargo = addArt('세종시 보통교부세 엠바고', { status: 'embargo', published_at: isoAgo(2) });
const aBodyOnly = addArt('세종시 일반 소식', { body: '<p>보통교부세 본문에만 있는 낱말이다.</p>', published_at: isoAgo(5) });
const aSelf = addArt('세종시 보통교부세 자기 기사', { published_at: isoAgo(2) });

{
  const r = store.recentRelatedArticles(db, { q: '교부세', now: NOW, excludeId: aSelf });
  const ids = r.items.map((x) => x.id);
  assert.deepEqual(r.days, 90, '기본 90일');
  assert.deepEqual(ids, [aSub, a10], '최근 90일 published · 최신순 · 자기 자신 제외 · 본문만 매칭은 제외');
  assert.ok(!ids.includes(aDraft) && !ids.includes(aEmbargo), '초안·엠바고 제외');
  assert.ok(!ids.includes(aBodyOnly), '제목·부제에 없는 본문 낱말은 매칭하지 않는다(본문 스캔 금지)');
  assert.ok(!ids.includes(a120) && !ids.includes(a200) && !ids.includes(a400), '90일 밖 기사 제외');
  const first = r.items[0];
  assert.equal(first.url, `/article/${aSub}`);
  assert.equal(first.category_name, '뉴스 › 사회');
  assert.equal(first.excerpt, '본문입니다.');
  assert.equal(first.published_at, isoAgo(6));
  assert.equal(first.subtitle, '보통교부세 배분 기준 개편');

  assert.deepEqual(store.recentRelatedArticles(db, { q: '교부세', now: NOW, days: 180, excludeId: aSelf }).items.map((x) => x.id), [aSub, a10, a120]);
  assert.deepEqual(store.recentRelatedArticles(db, { q: '교부세', now: NOW, days: 365, excludeId: aSelf }).items.map((x) => x.id), [aSub, a10, a120, a200]);
  assert.deepEqual(store.recentRelatedArticles(db, { q: '교부세', now: NOW, days: 'all', excludeId: aSelf }).items.map((x) => x.id), [aSub, a10, a120, a200, a400]);

  // 지명 하나로 검색 — 제목/부제 매칭 그대로
  const sejong = store.recentRelatedArticles(db, { q: '세종', now: NOW, excludeId: aSelf }).items.map((x) => x.id);
  assert.ok(sejong.includes(a10) && sejong.includes(aBodyOnly), '세종 제목 기사 매칭');
  assert.ok(!sejong.includes(aSelf), 'exclude_id 제외');
  assert.ok(!sejong.includes(aSub), '제목·부제에 없는 기사는 제외');

  // text 입력도 동일하게 추출
  const byText = store.recentRelatedArticles(db, { text: '세종시 보통교부세 배분 발표가 있었다.', now: NOW, excludeId: aSelf });
  assert.ok(byText.keywords.length >= 1 && byText.items.length >= 1, 'text 입력에서 키워드 추출');

  // 최대 8건 제한
  for (let i = 0; i < 12; i += 1) addArt(`충청권 광역철도 ${i + 1}차 착공`, { published_at: isoAgo(1 + i * 0.5) });
  const lim = store.recentRelatedArticles(db, { q: '광역철도', now: NOW });
  assert.equal(lim.items.length, 8, '아무리 많아도 최대 8건');
  assert.equal(lim.scanned > 0, true, '스캔 건수 기록');
  assert.ok(typeof lim.ms === 'number' && lim.ms >= 0);

  // 시간 예산: 아주 짧은 예산이면 잘린 표시(truncated) 또는 즉시 반환 — 예외 없이 안전
  const budget = store.recentRelatedArticles(db, { q: '광역철도', now: NOW, days: 'all', budgetMs: 1 });
  assert.ok(Array.isArray(budget.items) && budget.items.length <= 8, '시간 예산 내 안전 반환');
  assert.equal(typeof budget.truncated, 'boolean');

  // 결과에 status/id 외 민감 정보 없음
  const safe = store.recentRelatedArticles(db, { q: '교부세', now: NOW, excludeId: aSelf });
  assert.deepEqual(Object.keys(safe.items[0]).sort(), ['category_name', 'excerpt', 'id', 'parent_category_name', 'published_at', 'subtitle', 'title', 'url'].sort());
}

/* ============================================================
 * 3) AI 맥락용 자사 기사 — published 만 · 최대 5건 · 자기 제외 · 발췌 220자
 * ============================================================ */
{
  const ctx = store.relatedContextArticles(db, [a10, aDraft, aEmbargo, aSelf, aSub, a120, a200, a400], { excludeId: aSelf });
  assert.equal(ctx.length, 5, '최대 5건');
  assert.deepEqual(ctx.map((x) => x.id), [a10, aSub, a120, a200, a400], 'published 만 · 자기 제외 · 입력 순서 유지');
  assert.ok(ctx.every((x) => typeof x.excerpt === 'string' && Array.from(x.excerpt).length <= 220));
  assert.equal(store.relatedContextArticles(db, [aDraft, aEmbargo]).length, 0, '비공개 기사는 맥락에서 제외');
  assert.deepEqual(store.relatedContextArticles(db, []), []);
  // 중복 id 정리
  assert.deepEqual(store.relatedContextArticles(db, [a10, a10, aSub]).map((x) => x.id), [a10, aSub]);
}

/* ============================================================
 * 4) AI 프롬프트 주입 — ‘참고할 자사 최근 기사 맥락’ · 사실 확인된 자사 보도만 · 과장·허위 창작 금지
 * ============================================================ */
{
  const relatedArticles = [
    { id: a10, title: '세종시 보통교부세 1조 원 확보', subtitle: '자체 세입 확대', published_at: isoAgo(10), excerpt: '세종시가 내년도 보통교부세 1조 원을 확보했다.' },
    { id: aSub, title: '지방재정 지원 확대', subtitle: '', published_at: isoAgo(6), excerpt: '보통교부세 배분 기준이 개편된다.' },
  ];
  assert.equal(relatedContextPrompt([]), '', '관련 기사 없으면 빈 블록');
  assert.ok(relatedContextPrompt(relatedArticles).includes('[참고할 자사 최근 기사 맥락]'));
  const src = '세종시는 1월 2일 보통교부세 편성 방안을 발표했다. 시는 지역 현안 사업에 투입한다고 밝혔다.';
  const withRel = buildArticlePrompt({ source: src, type: 'straight', siteName: '굿뉴스365', relatedArticles });
  assert.ok(withRel.system.includes('[참고할 자사 최근 기사 맥락]'), '프롬프트에 자사 기사 맥락 섹션');
  assert.ok(withRel.system.includes('세종시 보통교부세 1조 원 확보'), '기사 제목 주입');
  assert.ok(withRel.system.includes('세종시가 내년도 보통교부세 1조 원을 확보했다.'), '본문 발췌 주입');
  assert.ok(withRel.system.includes('과장·허위·추측을 창작하지 않는다'), '과장·허위 금지 지침');
  assert.ok(withRel.system.includes('사실 확인') && withRel.system.includes('자사'), '사실 확인된 자사 보도만 연결');
  assert.ok(withRel.system.includes('<자사기사>') && withRel.system.includes('</자사기사>'), '자료 경계 표시');
  assert.ok(withRel.user.includes('참고할 자사 최근 기사 맥락 2건'), 'user 프롬프트에도 참고 건수');
  const noRel = buildArticlePrompt({ source: src, type: 'straight', siteName: '굿뉴스365' });
  assert.ok(!noRel.system.includes('[참고할 자사 최근 기사 맥락]'), '관련 기사 없으면 맥락 블록 없음');
  // 5건 초과는 프롬프트에서도 자른다
  const many = Array.from({ length: 8 }, (_, i) => ({ id: 100 + i, title: '자사 기사 ' + i, excerpt: '내용' }));
  const pMany = relatedContextPrompt(many);
  assert.ok(pMany.includes('자사 기사 4') && !pMany.includes('자사 기사 5'), '프롬프트에도 최대 5건');
  // 태그 문자 정리(프롬프트 경계 깨짐 방지)
  const dirty = relatedContextPrompt([{ id: 1, title: '제목 <자사기사> </자사기사>', excerpt: '<b>요약</b>' }]);
  assert.ok(!dirty.includes('<b>') && dirty.includes('\n<자사기사>\n1. ') && dirty.endsWith('</자사기사>'), '기사 내용의 태그 꺾쇠 정리(경계 보존)');

  // generateArticleDraft 가 실제 호출 본문에 맥락을 싣는다
  let captured = null;
  const fake = async (url, opts) => {
    captured = JSON.parse(opts.body);
    const content = JSON.stringify({ title: '세종시, 보통교부세 편성 발표', subtitle: '', ai_summary: '요약', body: '세종시가 1월 2일 보통교부세 편성 방안을 발표했다.', tags: '세종시', image_caption: '세종시청', image_credit: '세종시' });
    return { ok: true, status: 200, json: async () => ({ model: 'gpt-6-luna', choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 200, total_tokens: 300 } }) };
  };
  const gen = await generateArticleDraft({ source: src, type: 'straight', siteName: '굿뉴스365', env: { OPENAI_API_KEY: 'sk-test' }, fetchImpl: fake, relatedArticles });
  assert.equal(gen.ok, true);
  assert.ok(captured.messages[0].content.includes('[참고할 자사 최근 기사 맥락]') && captured.messages[0].content.includes('세종시 보통교부세 1조 원 확보'), 'AI 요청에 자사 기사 맥락 주입');
  assert.ok(captured.messages[1].content.includes('참고할 자사 최근 기사 맥락 2건'), 'user 메시지에도 참고 안내');
}

/* ============================================================
 * 5) POST /api/admin/ai-draft — related_article_ids(최대 5) → 서버가 테넌트 DB에서 직접 읽어 주입 + related_context 응답
 * ============================================================ */
function mockRes() {
  const res = { status: 0, headers: {}, body: Buffer.alloc(0), writableEnded: false, writeHead(s, h) { this.status = s; this.headers = h || {}; }, end(b) { this.body = b ? Buffer.from(b) : Buffer.alloc(0); this.writableEnded = true; } };
  res.json = () => JSON.parse(res.body.toString('utf8'));
  return res;
}
function mockReq({ headers = {}, body = '', method = 'POST' } = {}) {
  const req = Readable.from(body ? [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))] : []);
  req.method = method;
  req.url = '/api/admin/ai-draft';
  req.headers = headers;
  req.socket = { remoteAddress: '127.0.0.1' };
  return req;
}
{
  const tdb = new DatabaseSync(':memory:');
  initSchema(tdb);
  const uid = Number(tdb.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?,?,?,?,?)').run('admin', hashPassword('pw123456'), '관리자', 'admin', NOW).lastInsertRowid);
  const token = createSession(tdb, uid);
  const nowIso = new Date().toISOString();
  const mk = (title, extra = {}) => {
    const p = extra.published_at ?? new Date(Date.now() - 3 * DAY).toISOString();
    return Number(tdb.prepare(`INSERT INTO articles (title, subtitle, body, status, published_at, created_at, updated_at, source) VALUES (?,?,?,?,?,?,?,'admin')`)
      .run(title, extra.subtitle ?? '', extra.body ?? '<p>본문 내용</p>', extra.status ?? 'published', extra.status === 'published' ? p : (extra.published_at ?? null), nowIso, nowIso).lastInsertRowid);
  };
  const r1 = mk('세종시 보통교부세 1조 원 확보', { body: '<p>세종시가 내년도 보통교부세 1조 원을 확보했다.</p>' });
  const r2 = mk('세종시 보통교부세 배분 설명회', { body: '<p>세종시가 보통교부세 배분 설명회를 열었다.</p>' });
  const r3 = mk('세종시 보통교부세 3번째 기사', { body: '<p>3번째 기사 본문이다.</p>' });
  const r4 = mk('세종시 보통교부세 4번째 기사', { body: '<p>4번째 기사 본문이다.</p>' });
  const r5 = mk('세종시 보통교부세 5번째 기사', { body: '<p>5번째 기사 본문이다.</p>' });
  const r6 = mk('세종시 보통교부세 6번째 기사', { body: '<p>6번째 기사 본문이다.</p>' });
  const rDraft = mk('세종시 보통교부세 초안', { status: 'draft' });

  const source = '세종시는 1월 2일 보통교부세 편성 방안을 발표했다. 시는 지역 현안 사업에 투입한다고 밝혔다.';
  const saveEnv = { ...process.env };
  const saveFetch = globalThis.fetch;
  const baseHeaders = () => ({ host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json', cookie: `ns_sid=${token}`, 'x-csrf-token': token });
  async function call(headers, body) {
    const req = mockReq({ headers, body });
    const res = mockRes();
    await adminAiDraft({ req, res, db: tdb, tenant: { slug: 'test-tenant' }, settings: getAllSettings(tdb), now: nowIso }, res);
    return res;
  }
  for (const k of ['GEMINI_API_KEY', 'ONJO_LICENSE_URL', 'ONJO_LICENSE_KEY', 'ONJO_LICENSE_SITE_ID', 'ONJO_LICENSE_HOST', 'ONJO_LICENSE_MACHINE_ID']) delete process.env[k];
  process.env.OPENAI_API_KEY = 'sk-test-v1495';
  let aiBodies = [];
  globalThis.fetch = async (url, opts) => {
    aiBodies.push(JSON.parse(opts.body));
    const content = JSON.stringify({ title: '세종시, 보통교부세 편성 발표', subtitle: '', ai_summary: '요약', body: '세종시가 1월 2일 보통교부세 편성 방안을 발표했다.', tags: '세종시', image_caption: '세종시청', image_credit: '' });
    return { ok: true, status: 200, json: async () => ({ model: 'gpt-6-luna', choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 200, total_tokens: 300 } }) };
  };

  // (a) 관련 기사 없이 호출 → 맥락 블록 없음 · related_context 빈 배열
  let res = await call(baseHeaders(), JSON.stringify({ source, type: 'straight' }));
  assert.equal(res.status, 200, JSON.stringify(res.json()));
  assert.ok(!aiBodies[0].messages[0].content.includes('[참고할 자사 최근 기사 맥락]'));
  assert.deepEqual(res.json().related_context, []);

  // (b) related_article_ids 6건 + 초안 1건 → published 최대 5건만 맥락 주입 + 응답 related_context
  aiBodies = [];
  res = await call(baseHeaders(), JSON.stringify({ source, type: 'straight', related_article_ids: [r1, r2, r3, r4, r5, r6, rDraft] }));
  assert.equal(res.status, 200, JSON.stringify(res.json()));
  const j = res.json();
  assert.equal(j.related_context.length, 5, 'published 최대 5건만');
  assert.deepEqual(j.related_context.map((x) => x.id), [r1, r2, r3, r4, r5], '입력 순서 · 초안 제외');
  assert.equal(j.related_context[0].url, `/article/${r1}`);
  assert.ok(!j.related_context.some((x) => x.id === rDraft), '초안은 맥락에서 제외');
  assert.ok(!('excerpt' in j.related_context[0]) || typeof j.related_context[0].excerpt === 'string');
  const sys = aiBodies[0].messages[0].content;
  assert.ok(sys.includes('[참고할 자사 최근 기사 맥락]'), 'AI 프롬프트에 맥락 주입');
  assert.ok(sys.includes('세종시 보통교부세 1조 원 확보') && sys.includes('세종시가 내년도 보통교부세 1조 원을 확보했다.'), 'DB의 제목·발췌가 주입됨');
  assert.ok(sys.includes('과장·허위·추측을 창작하지 않는다'));
  assert.ok(!sys.includes('세종시 보통교부세 6번째 기사'), '6번째는 잘려 주입되지 않음');
  assert.deepEqual(j.related_context.map((x) => x.id), j.related_article_ids);

  // (c) 문자열(쉼표)로 보내도 동일
  aiBodies = [];
  res = await call(baseHeaders(), JSON.stringify({ source, type: 'straight', related_article_ids: `${r2},${r1}` }));
  assert.equal(res.status, 200);
  assert.deepEqual(res.json().related_context.map((x) => x.id), [r2, r1]);
  assert.ok(aiBodies[0].messages[0].content.indexOf('세종시 보통교부세 배분 설명회') < aiBodies[0].messages[0].content.indexOf('세종시 보통교부세 1조 원 확보'), '보낸 순서 유지');

  // (d) 없는 기사 id 는 무시
  res = await call(baseHeaders(), JSON.stringify({ source, type: 'straight', related_article_ids: '999999' }));
  assert.equal(res.status, 200);
  assert.deepEqual(res.json().related_context, []);

  // (e) 테넌트 격리 — 다른 DB(다른 사이트)의 기사 id 는 조회되지 않는다
  const other = new DatabaseSync(':memory:');
  initSchema(other);
  const otherId = 424242;
  other.prepare(`INSERT INTO articles (id, title, body, status, published_at, created_at, updated_at, source) VALUES (?, '세종시 보통교부세 다른 사이트 전용 기사','<p>다른 사이트 본문</p>','published',?,?,?,'admin')`).run(otherId, nowIso, nowIso, nowIso);
  res = await call(baseHeaders(), JSON.stringify({ source, type: 'straight', related_article_ids: [otherId] }));
  assert.deepEqual(res.json().related_context, [], '다른 테넌트 DB 기사는 절대 섞이지 않는다');
  // 같은 제목의 다른 테넌트 기사도 이 테넌트 검색 결과에 나오지 않는다
  const otherHits = store.recentRelatedArticles(tdb, { q: '보통교부세', days: 'all' }).items;
  assert.ok(!otherHits.some((x) => x.id === otherId), '테넌트 DB 범위 밖 기사 미노출');
  other.close();

  globalThis.fetch = saveFetch;
  for (const k of Object.keys(process.env)) if (!(k in saveEnv)) delete process.env[k];
  Object.assign(process.env, saveEnv);
  tdb.close();
}

/* ============================================================
 * 6) 저장(related_ids) → 독자 기사 하단 ‘관련기사’ 렌더 + 관리자 참고 출처 박스는 관리자 화면 전용
 * ============================================================ */
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onjo-v1495-'));
  const dataDir = path.join(tmp, 'data');
  const tenantDir = path.join(dataDir, 'tenants', 'fixture');
  fs.mkdirSync(tenantDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'tenants.json'), JSON.stringify({
    version: 1, default: 'fixture',
    tenants: [{ slug: 'fixture', domain: 'fixture.test', name: 'v1495 시험 언론사' }],
  }));
  const realNow = new Date().toISOString();
  const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
  const PW = 'pw-test-1234';
  let relatedId1, relatedId2, targetId;
  {
    const sdb = new DatabaseSync(path.join(tenantDir, 'site.db'));
    initSchema(sdb);
    setSetting(sdb, 'site_name', 'v1495 시험 언론사');
    setSetting(sdb, 'api_key', 'fixture-v1495-key');
    sdb.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)').run('news', '뉴스', 1, null, realNow);
    const catId = Number(sdb.prepare("SELECT id FROM categories WHERE slug='news'").get().id);
    const insUser = sdb.prepare('INSERT INTO users (username, password_hash, display_name, email, role, created_at) VALUES (?,?,?,?,?,?)');
    insUser.run('v1495admin', hashPassword(PW), '관리자', 'admin@fixture.test', 'admin', realNow);
    insUser.run('v1495rep', hashPassword(PW), '기자', 'rep@fixture.test', 'reporter', realNow);
    insUser.run('v1495reader', hashPassword(PW), '독자', 'reader@fixture.test', 'reader', realNow);
    const insArtRow = sdb.prepare(`INSERT INTO articles (title, subtitle, body, status, category_id, published_at, created_at, updated_at, source) VALUES (?,?,?,?,?,?,?,?, 'admin')`);
    relatedId1 = Number(insArtRow.run('fixture 세종시 보통교부세 확보', '교부세 배분', '<p>세종시가 보통교부세를 확보했다.</p>', 'published', catId, ago(4), ago(4), ago(4)).lastInsertRowid);
    relatedId2 = Number(insArtRow.run('fixture 세종시 보통교부세 설명회', '', '<p>세종시가 설명회를 열었다.</p>', 'published', catId, ago(8), ago(8), ago(8)).lastInsertRowid);
    targetId = Number(insArtRow.run('fixture 오늘 새 기사', '', '<p>오늘 새 기사 본문이다.</p>', 'published', catId, ago(0), ago(0), ago(0)).lastInsertRowid);
    sdb.close();
  }
  // 별도 프로세스로 서버를 띄운다(모듈 로드 시점의 DATA_DIR 고정 문제를 피하고 실제 server.mjs 라우팅·인증을 그대로 시험).
  const freePort = await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
  const repoRoot = fileURLToPath(new URL('../', import.meta.url));
  const childEnv = { ...process.env, DATA_DIR: dataDir, TENANT: '', PORT: String(freePort), HOST: '127.0.0.1', ONJO_WARM_HOME: '0', NODE_NO_WARNINGS: '1' };
  delete childEnv.ONJO_HQ_BOOTSTRAP_TENANT;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.mjs'], { cwd: repoRoot, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let childLog = '';
  child.stdout.on('data', (d) => { childLog += String(d); });
  child.stderr.on('data', (d) => { childLog += String(d); });
  const base = `http://127.0.0.1:${freePort}`;
  let up = false;
  for (let i = 0; i < 80; i += 1) {
    try { const hr = await fetch(`${base}/api/health`); if (hr.ok) { up = true; break; } } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.ok(up, 'test server did not start: ' + childLog.slice(-400));
  try {
    // (a) 비로그인 → 401 JSON (302/로그인 HTML 아님)
    let r = await fetch(`${base}/admin/api/related-recent?q=${encodeURIComponent('세종 교부세')}`, { redirect: 'manual' });
    assert.equal(r.status, 401, '비로그인 401');
    let j = await r.json();
    assert.equal(j.ok, false);

    async function login(username) {
      const lr = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username, password: PW }), redirect: 'manual' });
      assert.equal(lr.status, 302, 'login ' + username);
      const cookie = (lr.headers.get('set-cookie') || '').split(';')[0];
      assert.ok(cookie.startsWith(SESSION_COOKIE + '='), 'cookie');
      return { cookie, token: cookie.slice(SESSION_COOKIE.length + 1) };
    }
    const admin = await login('v1495admin');
    const rep = await login('v1495rep');
    const reader = await login('v1495reader');
    // (b) 일반독자 → 403
    r = await fetch(`${base}/admin/api/related-recent?q=${encodeURIComponent('교부세')}`, { headers: { cookie: reader.cookie }, redirect: 'manual' });
    assert.equal(r.status, 403, '일반독자 403');
    // (c) 기자 → 200 (관리자·기자 모두 허용)
    r = await fetch(`${base}/admin/api/related-recent?q=${encodeURIComponent('교부세')}`, { headers: { cookie: rep.cookie } });
    assert.equal(r.status, 200, '기자 허용');
    j = await r.json();
    assert.equal(j.ok, true);
    assert.deepEqual(j.days, 90);
    assert.ok(j.items.some((x) => x.id === relatedId1) && j.items.some((x) => x.id === relatedId2));
    // (d) 관리자 · 기간별
    r = await fetch(`${base}/admin/api/related-recent?q=${encodeURIComponent('교부세')}&days=all&exclude_id=${targetId}`, { headers: { cookie: admin.cookie } });
    j = await r.json();
    assert.equal(r.status, 200);
    assert.equal(j.days, 'all');
    assert.ok(j.items.every((x) => x.id !== targetId), 'exclude_id 제외');
    assert.ok(j.items.every((x) => x.status === undefined), '상태 등 내부 필드 미노출');

    // (e) 관리자 화면(새 기사) UI — 버튼·기간 선택·자동 조회 안내·관리자 참고 출처 박스
    r = await fetch(`${base}/admin/articles/new`, { headers: { cookie: admin.cookie } });
    const editorHtml = await r.text();
    assert.equal(r.status, 200);
    assert.ok(editorHtml.includes('id="aiDraftPanel"') && editorHtml.includes('data-recent-endpoint="/admin/api/related-recent"'));
    assert.ok(editorHtml.includes('id="aiRelatedBtn"') && editorHtml.includes('🔍 자사 최근 연관 기사 찾기'), '수동 버튼');
    assert.ok(editorHtml.includes('id="aiRelatedDays"'));
    for (const opt of ['value="90" selected', 'value="180"', 'value="365"', 'value="all"']) assert.ok(editorHtml.includes(opt), '기간 선택 ' + opt);
    assert.ok(editorHtml.includes('id="aiRelatedList"') && editorHtml.includes('id="aiRelatedRefs"'));

    // (f) 관련기사 저장 → 독자 기사 하단 ‘관련기사’ 렌더
    const saveBody = new URLSearchParams({
      _csrf: admin.token, id: String(targetId), title: 'fixture 오늘 새 기사', body: '<p>오늘 새 기사 본문이다.</p>',
      status: 'published', category_primary: '1', related_ids: `${relatedId1},${relatedId2}`,
    });
    r = await fetch(`${base}/admin/articles/save`, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: saveBody, redirect: 'manual' });
    assert.ok(r.status === 302 || r.status === 200, 'save status ' + r.status);
    const sdb2 = new DatabaseSync(path.join(tenantDir, 'site.db'));
    const saved = sdb2.prepare('SELECT related_ids FROM articles WHERE id = ?').get(targetId);
    sdb2.close();
    assert.equal(saved.related_ids, `${relatedId1},${relatedId2}`, '선택한 자사 기사가 related_ids 로 저장');
    r = await fetch(`${base}/article/${targetId}`);
    const artHtml = await r.text();
    assert.equal(r.status, 200);
    assert.ok(artHtml.includes('related-section') && artHtml.includes('관련기사'), '독자 기사 하단 관련기사 박스');
    assert.ok(artHtml.includes('fixture 세종시 보통교부세 확보') && artHtml.includes('fixture 세종시 보통교부세 설명회'), '연결한 기사 제목 렌더');
    assert.ok(!artHtml.includes('관리자 화면에만 표시'), '관리자 참고 출처 안내는 독자 화면에 나오지 않는다');
  } finally {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
    await new Promise((r) => { if (child.exitCode != null) return r(); child.once('exit', r); setTimeout(r, 2000); });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/* ============================================================
 * 7) 소스 가드레일 — 본문 LIKE 스캔 금지 · 청크/시간 예산 · 자동 조회 UX(0.8초·10자·AbortController·체크 해제·최대 5)
 * ============================================================ */
{
  const storeSrc = read('src/store.mjs');
  const recentFn = storeSrc.slice(storeSrc.indexOf('export function recentRelatedArticles'), storeSrc.indexOf('export function relatedContextArticles'));
  assert.ok(recentFn.length > 100, 'recentRelatedArticles 구현 존재');
  assert.ok(!/body\s+LIKE/i.test(recentFn), '본문(body) LIKE 스캔 절대 금지');
  assert.ok(!/a\.body\s+LIKE/i.test(recentFn) && !/WHERE[^`]*a\.body/i.test(recentFn), '본문 컬럼을 매칭 조건에 쓰지 않는다');
  assert.ok(recentFn.includes('substr(a.body, 1, 1200)'), '발췌는 매칭된 기사 id 로만 따로 조회(본문 스캔 아님)');
  assert.ok(recentFn.includes("a.status = 'published'"), "status='published' 고정");
  assert.ok(recentFn.includes('RECENT_RELATED_CHUNK') && recentFn.includes('LIMIT ?'), '청크 스캔 LIMIT');
  assert.ok(recentFn.includes('(a.published_at, a.id) < (?, ?)'), '행 값 커서 — 인덱스 범위 탐색(OR 커서 금지)');
  assert.ok(recentFn.includes('firstStmt') && recentFn.includes('cursorStmt') && recentFn.indexOf('db.prepare') < recentFn.indexOf('while ('), '문장은 루프 밖에서 한 번만 준비');
  assert.ok(recentFn.includes('deadline') && recentFn.includes('truncated'), '시간 예산(1.5초) 장치');
  assert.ok(recentFn.includes('a.published_at >= ?'), '기간(90/180/365일) 인덱스 범위');
  assert.ok(recentFn.includes("r.title || ''") && recentFn.includes("r.subtitle || ''"), '제목·부제만 매칭');

  const adminSrc = read('src/routes/admin.mjs');
  assert.ok(adminSrc.includes('export function adminRelatedRecent'), 'adminRelatedRecent 핸들러');
  assert.ok(adminSrc.includes("ctx.query.get('days')") && adminSrc.includes('exclude_id'), 'days·exclude_id 파라미터');

  const serverSrc = read('server.mjs');
  assert.ok(serverSrc.includes("decoded === '/admin/api/related-recent'"), 'GET 라우트 등록');
  assert.ok(serverSrc.includes("admin.adminRelatedRecent(ctx)"), '핸들러 연결');
  assert.ok(serverSrc.includes('related-recent') && serverSrc.includes("sendJson(res, 401"), '비로그인 401 JSON + 역할 화이트리스트');

  const apiSrc = read('src/routes/api.mjs');
  assert.ok(apiSrc.includes('related_article_ids') && apiSrc.includes('relatedContextArticles') && apiSrc.includes('related_context'), 'AI 작성 요청·응답 연결');

  const js = read('src/public/admin.js');
  assert.ok(js.includes('AI_RELATED_DEBOUNCE_MS = 800'), '0.8초 디바운스');
  assert.ok(js.includes('AI_RELATED_AUTO_MIN = 10'), '최소 10자 이상 자동 조회');
  assert.ok(js.includes('AI_RELATED_MAX = 5'), '최대 5건 선택');
  assert.ok(js.includes('AbortController') && js.includes('.abort()'), '이전 요청 취소');
  assert.ok(js.includes('aiRelatedLastKey') && js.includes('aiRelatedLastKey = key'), '동일 키워드 중복 호출 방지');
  assert.ok(js.includes('aiRelatedChecked = {}; aiRelatedCheckedOrder = [];'), '조회 결과 기본 체크 해제(선택 대기)');
  assert.ok(js.includes('data-ai-related-check') && js.includes('related_article_ids') && js.includes('relatedAddHook'), '체크 → AI 맥락·관련기사 반영');
  assert.ok(js.includes('aiRelatedDays') && js.includes("&days="), '기간(days) 전달');
  assert.ok(js.includes('data-recent-endpoint') || js.includes('data-recent-endpoint'), '엔드포인트 연결');

  const css = read('src/public/admin.css');
  assert.ok(css.includes('.ai-related-box') && css.includes('.ai-related-item.is-checked') && css.includes('.ai-related-refs'), 'v14.95 스타일');
}

console.log('PASS: v14.95 자사 최근 연관 기사 찾기(90/180/365/all·제목/부제·최대 8건·본문 스캔 금지·1.5초 예산) + AI 맥락 주입 + 관련기사 자동 연결');
