// v14.47: 기사 본문 정렬 — 기본 양쪽 정렬(justify) · 기자 선택(왼쪽 정렬 left) 저장·렌더 · 온조 API 호환
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, DEFAULT_SETTINGS } from '../src/db.mjs';
import { renderArticlePage } from '../src/views/pages.mjs';
import { editorPage } from '../src/views/admin.mjs';
import { normalizeArticleBody } from '../src/util.mjs';
import { createArticle, patchArticle, getArticleApi, health } from '../src/routes/api.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

/* 1) DB — body_align 기본값 'justify' + 기존 DB 자동 ALTER TABLE 마이그레이션 */
const db = new DatabaseSync(':memory:');
initSchema(db);
const now = '2026-12-30T00:00:00.000Z';
db.prepare(`INSERT INTO articles (title, body, status, published_at, created_at, updated_at, source) VALUES (?,?,?,?,?,?,?)`)
  .run('제목', '본문', 'published', now, now, now, 'admin');
assert.equal(db.prepare('SELECT body_align FROM articles').get().body_align, 'justify', '새 기사 기본값 justify');

const legacy = new DatabaseSync(':memory:');
legacy.exec(`CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT, title TEXT NOT NULL, subtitle TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', ai_summary TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '', category_id INTEGER, secondary_category_id INTEGER, reporter TEXT NOT NULL DEFAULT '', reporter_email TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'published', embargo_at TEXT, published_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, image TEXT NOT NULL DEFAULT '', image_caption TEXT NOT NULL DEFAULT '', image_credit TEXT NOT NULL DEFAULT '', image_layout TEXT NOT NULL DEFAULT '', body_layout TEXT NOT NULL DEFAULT '', is_top INTEGER NOT NULL DEFAULT 0, is_breaking INTEGER NOT NULL DEFAULT 0, is_main_photo INTEGER NOT NULL DEFAULT 0, is_main_video INTEGER NOT NULL DEFAULT 0, body_prefix INTEGER NOT NULL DEFAULT 1, article_type TEXT NOT NULL DEFAULT 'news', video_url TEXT NOT NULL DEFAULT '', video_orientation TEXT NOT NULL DEFAULT '', views INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'admin', legacy_idxno INTEGER DEFAULT NULL)`);
legacy.exec(`INSERT INTO articles (title, body, created_at, updated_at) VALUES ('옛 기사', '옛 본문', '${now}', '${now}')`);
initSchema(legacy);
assert.ok(legacy.prepare('PRAGMA table_info(articles)').all().some((c) => c.name === 'body_align'), '옛 DB에 body_align 컬럼 자동 추가');
assert.equal(legacy.prepare('SELECT body_align FROM articles WHERE title = ?').get('옛 기사').body_align, 'justify', '옛 기사는 기본 justify');

/* 2) 공개 기사 렌더 — body_align 없음/justify → 기본(양쪽), left → .align-left */
const settings = { ...DEFAULT_SETTINGS, site_name: '테스트뉴스', site_url: 'https://example.kr', domain: 'example.kr' };
const baseArticle = {
  id: 1, title: '테스트 기사 제목', subtitle: '', body: '본문 첫 문단입니다.\n\n둘째 문단입니다.',
  ai_summary: '', tags: '', category_id: 1, category_name: '사회', category_slug: 'society',
  parent_category_name: '', parent_category_slug: '', reporter: '김부원', reporter_email: '',
  status: 'published', embargo_at: null, published_at: '2026-12-30T06:44:00.000Z', created_at: '2026-12-30T06:44:00.000Z', updated_at: '2026-12-30T06:44:00.000Z',
  image: '', image_caption: '', image_credit: '', image_layout: '', body_layout: '', is_top: 0, is_breaking: 0,
  is_main_photo: 0, is_main_video: 0, body_prefix: 0, article_type: 'news', video_url: '', video_orientation: '', views: 0, source: 'admin',
};
const render = (extra = {}) => renderArticlePage({
  settings, categories: [{ id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null }],
  article: { ...baseArticle, ...extra }, related: [], rankingList: [], sideSections: [], banners: [], tickerItems: [], lastEdited: '',
  comments: null, captcha: null, viewerIsAdmin: false, viewerCsrf: '',
});
const hDefault = render();
assert.ok(hDefault.includes('<div class="art-body" itemprop="articleBody">'), '기본(값 없음) → art-body (양쪽 정렬 기본)');
assert.ok(!hDefault.includes('art-body align-left'));
const hNull = render({ body_align: null });
assert.ok(hNull.includes('<div class="art-body" itemprop="articleBody">'), 'null → 기본');
const hJustify = render({ body_align: 'justify' });
assert.ok(hJustify.includes('<div class="art-body" itemprop="articleBody">'), 'justify → 기본');
const hLeft = render({ body_align: 'left' });
assert.ok(hLeft.includes('<div class="art-body align-left" itemprop="articleBody">'), 'left → .align-left');
const hGreetingLeft = render({ body_layout: 'greeting_box', body_align: 'left' });
assert.ok(hGreetingLeft.includes('class="art-body art-greeting align-left"'), '신년사 + left');

/* 2b) v14.48 본문 말머리·연속 공백 정규화 — [제호] 뒤 정확히 1칸 · 줄 안 연속 공백 1칸 · 줄바꿈 유지 */
assert.equal(normalizeArticleBody('[굿뉴스365]    (재)섬비엔날레조직위원회가'), '[굿뉴스365] (재)섬비엔날레조직위원회가');
assert.equal(normalizeArticleBody('[굿뉴스365]\u00a0\u3000\t(재)섬비'), '[굿뉴스365] (재)섬비');
assert.equal(normalizeArticleBody('[시사픽]첫 문장'), '[시사픽] 첫 문장', '공백 없어도 1칸');
assert.equal(normalizeArticleBody('첫 문단  문장입니다.\n\n둘째  문단입니다.'), '첫 문단 문장입니다.\n\n둘째 문단입니다.', '줄 안 연속 공백 정리 · 문단 빈 줄 유지');
assert.equal(normalizeArticleBody('그림 설명\n캡션  두번째'), '그림 설명\n캡션 두번째', '줄바꿈 유지');
assert.equal(normalizeArticleBody('일반 본문은 그대로.'), '일반 본문은 그대로.');
// 렌더 시에도 정리 — 저장된 본문에 공백이 여러 칸이어도 공개 기사엔 [굿뉴스365] 정확히 1칸
const hSpace = render({ body: '[굿뉴스365]\u00a0\u00a0\u00a0(재)섬비엔날레조직위원회가' });
assert.ok(hSpace.includes('[굿뉴스365] (재)섬비엔날레조직위원회가'), '렌더 시 말머리 1칸 정규화');
assert.ok(!/\[굿뉴스365\][ \u00a0]{2,}/.test(hSpace), '렌더 결과 2칸 이상 공백 없음');
// 관리자 저장 라우트·API에서도 같은 정규화
assert.ok(read('src/routes/admin.mjs').includes('normalizeArticleBody(String(f.body'), '관리자 저장 시 정규화');
assert.ok(read('src/routes/api.mjs').includes('normalizeArticleBody(pick(f, [\'body\''), 'API 저장 시 정규화');

/* 3) CSS — 기본 양쪽 정렬 · left 클래스 · 한국어 가독성 · 캡션/사진 틀 보호 */
const css = read('src/public/style.css');
assert.match(css, /\.art-body \{[^}]*text-align: justify;/, '기본 justify');
assert.match(css, /\.art-body \{[^}]*text-align-last: left;/, '마지막 줄 왼쪽');
assert.match(css, /\.art-body \{[^}]*word-break: normal;/, 'keep-all 덮어쓰기(word-break: normal) — 단어 사이 간격이 넓어지지 않게');
assert.ok(!/\.art-body \{[^}]*word-break: keep-all;/.test(css), 'keep-all 제거');
assert.match(css, /\.art-body \{[^}]*overflow-wrap: break-word;/, '긴 낱말 넘침 방지');
// v14.48: 세로형 대표 이미지(포스터) 왼쪽 float → 본문이 오른쪽으로 감싸 흐름 · 모바일은 float:none
assert.match(css, /\.art-figure:not\(\.art-portrait\):not\(\.art-poster\):has\(> \.art-zoom-wrap\.is-portrait\) \{ float: left; width: auto; max-width: min\(420px, 50%\); margin: 4px 24px 16px 0; \}/, '세로형 대표 이미지 float:left');
assert.match(css, /@media \(max-width: 720px\) \{\s*\.art-figure:not\(\.art-portrait\):not\(\.art-poster\):has\(> \.art-zoom-wrap\.is-portrait\) \{ float: none; width: 100%; max-width: 100%; margin: 6px 0 22px; \}/, '모바일 float:none');
assert.match(css, /\.art-body\.align-left \{ text-align: left; \}/, 'align-left → 왼쪽');
assert.match(css, /\.art-body figure, \.art-body figcaption \{ text-align: left; \}/, '본문 안 사진·캡션 보호');
if (css.includes('.art-figure.art-portrait')) assert.match(css, /\.art-figure\.art-portrait \{[^}]*text-align: left;/, '세로 사진 틀 왼쪽 유지');
if (css.includes('.art-figure.art-poster')) assert.match(css, /\.art-figure\.art-poster\{[^}]*text-align:left/, '포스터 틀 왼쪽 유지');

/* 3b) v14.49 푸터 하단 컴팩트 — COPYRIGHT·배지가 열린보도원칙 바로 아래(위끝 정렬), 오른쪽 POWERED BY 묶음 유지 */
assert.ok(css.includes('.footer-bottom-row { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 8px 18px; margin-top: 18px; }'), '푸터 하단 위끝 정렬');
assert.ok(css.includes('.footer-bottom-left { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }'), '푸터 왼쪽 칸');
const layoutSrcFooter = read('src/views/layout.mjs');
if (layoutSrcFooter.includes('footer-inc-row')) {
  assert.ok(layoutSrcFooter.includes('class="footer-bottom-left"'), '배지·COPYRIGHT 왼쪽 칸 묶음');
  assert.ok(layoutSrcFooter.indexOf('footer-bottom-left') < layoutSrcFooter.indexOf('footer-inc-row') && layoutSrcFooter.indexOf('footer-bottom-left') < layoutSrcFooter.indexOf('footer-end'), '배지는 COPYRIGHT 아래·오른쪽 묶음과 분리');
}

/* 4) 기자 선택 버튼 — 새 기사·수정 화면 본문 위 툴 바(양쪽 정렬 기본 / 왼쪽 정렬) */
const st = getAllSettings(db);
const cats = [{ id: 1, slug: 'society', name: '사회', sort: 1, parent_id: null }];
const ua = { role: 'admin', username: 'admin', displayName: '관리자', token: 't' };
const q = new URLSearchParams();
const edNew = editorPage({ settings: st, user: ua, csrf: 'c', article: null, categories: cats, isNew: true, query: q, reporterOptions: [] });
assert.ok(edNew.includes('name="body_align" value="justify" checked'), '새 기사 기본 양쪽 정렬 선택');
assert.ok(edNew.includes('name="body_align" value="left"'), '왼쪽 정렬 버튼 존재');
assert.ok(edNew.includes('양쪽 정렬') && edNew.includes('왼쪽 정렬'), '버튼 이름');
assert.ok(edNew.indexOf('name="body_align"') < edNew.indexOf('<textarea name="body"'), '본문 칸 위(사진방에서 고르기 옆)');
assert.ok(edNew.indexOf('data-media-open="body"') < edNew.indexOf('name="body_align"'), '사진방에서 고르기 바로 옆');
const edLeft = editorPage({ settings: st, user: ua, csrf: 'c', article: { ...baseArticle, body_align: 'left' }, categories: cats, isNew: false, query: q, reporterOptions: [] });
assert.ok(edLeft.includes('name="body_align" value="left" checked'), '저장된 left → 왼쪽 정렬 선택');
assert.ok(!edLeft.includes('name="body_align" value="justify" checked'));
const edJustify = editorPage({ settings: st, user: ua, csrf: 'c', article: { ...baseArticle, body_align: 'justify' }, categories: cats, isNew: false, query: q, reporterOptions: [] });
assert.ok(edJustify.includes('name="body_align" value="justify" checked'));

/* 5) 관리자 JS — 버튼 클릭 시 본문 textarea 미리보기 정렬 즉시 반영 · 저장 라우트 */
const adminJs = read('src/public/admin.js');
assert.ok(adminJs.includes('initBodyAlign'));
assert.ok(adminJs.includes('input[name="body_align"]'));
assert.ok(adminJs.includes("ta.style.textAlign = v;") && adminJs.includes("ta.style.textAlignLast = v === 'justify' ? 'left' : v;"), 'textarea 정렬 즉시 반영(4종 · 양쪽은 마지막 줄 왼쪽)');
assert.ok(adminJs.includes("r.addEventListener('change', sync)"));
const adminCss = read('src/public/admin.css');
assert.ok(adminCss.includes('.body-align-field') && adminCss.includes('.body-align-opt:has(input:checked)'));
const adminSrc = read('src/routes/admin.mjs');
assert.ok(adminSrc.includes("['justify', 'left', 'center', 'right'].includes(bodyAlignRaw)"), '저장 시 허용값 4종 검증');
assert.ok(/body_prefix=\?, body_align=\?, article_type=\?/.test(adminSrc), 'UPDATE에 body_align');
assert.ok(/body_prefix, body_align, article_type/.test(adminSrc), 'INSERT에 body_align');

/* 6) 온조 API — 생략 시 기본 justify · left 저장 · 잘못된 값 400 · PATCH */
const hdb = new DatabaseSync(':memory:');
initSchema(hdb);
const hs = getAllSettings(hdb);
hs.site_name = '온조데일리';
hs.api_key = 'fixture-align-key';
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const ctx = { db: hdb, settings: hs, tenant: { slug: 'test' }, categories: [], now, req, res, query: u.searchParams, method: req.method, user: null };
  try {
    if (p === '/api/health' && req.method === 'GET') return health(ctx, res);
    if (p === '/api/onjo/articles' && req.method === 'POST') return await createArticle(ctx, res);
    const m = /^\/api\/onjo\/articles\/(\d+)$/.exec(p);
    if (m && req.method === 'GET') return getArticleApi(ctx, res, Number(m[1]));
    if (m && req.method === 'PATCH') return await patchArticle(ctx, res, Number(m[1]));
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const H = { 'Content-Type': 'application/json', 'X-API-Key': 'fixture-align-key' };
const req = async (method, p, body, headers = H) => {
  const r = await fetch(base + p, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, j: await r.json().catch(() => null) };
};
try {
  // 키 없음 401
  assert.equal((await req('POST', '/api/onjo/articles', { title: 'x', body: 'b' }, { 'Content-Type': 'application/json' })).status, 401);
  // body_align 생략 → 기본 justify · 본문 말머리·연속 공백 정규화
  const c1 = await req('POST', '/api/onjo/articles', { title: '정렬 기본 기사', body: '[굿뉴스365]\u00a0\u00a0  첫 문단.  두번째 문장.\n\n둘째 문단.' });
  assert.equal(c1.status, 201, JSON.stringify(c1.j));
  assert.equal(c1.j.article.body_align, 'justify');
  assert.equal(hdb.prepare('SELECT body_align FROM articles WHERE id = ?').get(c1.j.id).body_align, 'justify');
  assert.equal(hdb.prepare('SELECT body FROM articles WHERE id = ?').get(c1.j.id).body, '[굿뉴스365] 첫 문단. 두번째 문장.\n\n둘째 문단.', 'API 저장 시 말머리 1칸·연속 공백 1칸');
  // body_align left → 저장 + 응답
  const c2 = await req('POST', '/api/onjo/articles', { title: '정렬 왼쪽 기사', body: '첫 문단.', body_align: 'left' });
  assert.equal(c2.status, 201, JSON.stringify(c2.j));
  assert.equal(c2.j.article.body_align, 'left');
  assert.equal(hdb.prepare('SELECT body_align FROM articles WHERE id = ?').get(c2.j.id).body_align, 'left');
  // 'both'/'양쪽' 별칭 → justify
  const c3 = await req('POST', '/api/onjo/articles', { title: '정렬 별칭 기사', body: '본문.', body_align: '양쪽' });
  assert.equal(c3.status, 201, JSON.stringify(c3.j));
  assert.equal(c3.j.article.body_align, 'justify');
  // 허용값 밖 → 400 invalid_body_align (저장 안 됨)
  const before = hdb.prepare('SELECT COUNT(*) AS n FROM articles').get().n;
  const bad = await req('POST', '/api/onjo/articles', { title: '정렬 오류 기사', body: '본문.', body_align: 'diagonal' });
  assert.equal(bad.status, 400);
  assert.equal(bad.j.error, 'invalid_body_align');
  assert.equal(hdb.prepare('SELECT COUNT(*) AS n FROM articles').get().n, before);
  // v14.52: center · right 도 허용된다
  const cCenter = await req('POST', '/api/onjo/articles', { title: '정렬 가운데 기사', body: '본문.', body_align: 'center' });
  assert.equal(cCenter.status, 201, JSON.stringify(cCenter.j));
  assert.equal(cCenter.j.article.body_align, 'center');
  const cRight = await req('POST', '/api/onjo/articles', { title: '정렬 오른쪽 기사', body: '본문.', body_align: 'right' });
  assert.equal(cRight.status, 201, JSON.stringify(cRight.j));
  assert.equal(cRight.j.article.body_align, 'right');
  // GET 응답에도 body_align
  const g1 = await req('GET', `/api/onjo/articles/${c1.j.id}`);
  assert.equal(g1.status, 200);
  assert.equal(g1.j.article.body_align, 'justify');
  // PATCH left → 저장, PATCH justify → 되돌림, PATCH 잘못된 값 → 400
  const p1 = await req('PATCH', `/api/onjo/articles/${c1.j.id}`, { body_align: 'left' });
  assert.equal(p1.status, 200, JSON.stringify(p1.j));
  assert.ok(p1.j.updated.includes('body_align'));
  assert.equal(p1.j.article.body_align, 'left');
  assert.equal(hdb.prepare('SELECT body_align FROM articles WHERE id = ?').get(c1.j.id).body_align, 'left');
  const p2 = await req('PATCH', `/api/onjo/articles/${c1.j.id}`, { body_align: 'justify' });
  assert.equal(p2.status, 200);
  assert.equal(p2.j.article.body_align, 'justify');
  const p3 = await req('PATCH', `/api/onjo/articles/${c1.j.id}`, { body_align: 'sideways' });
  assert.equal(p3.status, 400);
  assert.equal(p3.j.error, 'invalid_body_align');
  const p4 = await req('PATCH', `/api/onjo/articles/${c1.j.id}`, { body_align: 'center' });
  assert.equal(p4.status, 200);
  assert.equal(p4.j.article.body_align, 'center');
  assert.equal(hdb.prepare('SELECT body_align FROM articles WHERE id = ?').get(c1.j.id).body_align, 'center');
  // PATCH에 body_align 없으면 기존 값 유지
  await req('PATCH', `/api/onjo/articles/${c2.j.id}`, { title: '정렬 왼쪽 기사(수정)' });
  assert.equal(hdb.prepare('SELECT body_align FROM articles WHERE id = ?').get(c2.j.id).body_align, 'left', '다른 필드 수정은 정렬 유지');
  // health 기능 목록
  const hh = await req('GET', '/api/health', undefined, {});
  assert.equal(hh.status, 200);
  assert.deepEqual(hh.j.article_body_aligns, ['justify', 'left', 'center', 'right']);
} finally {
  await new Promise((r) => server.close(r));
}

console.log('PASS body-align');
