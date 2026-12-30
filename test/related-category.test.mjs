// v14.52: 관련기사 수동 관리(찾기·붙이기·빼기·미지정 시 숨김) · 카테고리 1차/2차 분리 · 노출 위치(탑뉴스/속보)
//        · 본문 정렬 4종 · 대표 이미지 배치/크기 프리셋 · AI 파일·폴더·녹음 원문 추출 · 기자명→이메일 자동 입력
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, getAllSettings, DEFAULT_SETTINGS } from '../src/db.mjs';
import { createSession } from '../src/auth.mjs';
import * as store from '../src/store.mjs';
import { renderArticlePage } from '../src/views/pages.mjs';
import { editorPage } from '../src/views/admin.mjs';
import * as adminRoutes from '../src/routes/admin.mjs';
import { extractDocument, extractZipDocuments } from '../src/doc-extract.mjs';
import { transcriptionConfigured, transcribeAudio, VOICE_NOT_CONFIGURED_MESSAGE, generateArticleDraft } from '../src/ai.mjs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const now = '2026-12-30T06:00:00.000Z';

/* ---------------------------------- 0) 미니 ZIP 생성기(method 0 stored) + CRC32 ---------------------------------- */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(entries) {
  const parts = []; const cd = []; let off = 0;
  for (const { name, data } of entries) {
    const nm = Buffer.from(name, 'utf8'); const d = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(crc32(d), 14); lh.writeUInt32LE(d.length, 18); lh.writeUInt32LE(d.length, 22); lh.writeUInt16LE(nm.length, 26);
    parts.push(lh, nm, d);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt32LE(crc32(d), 16); ch.writeUInt32LE(d.length, 20); ch.writeUInt32LE(d.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    cd.push(ch, nm);
    off += 30 + nm.length + d.length;
  }
  const cdBuf = Buffer.concat(cd); const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10); eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cdBuf, eocd]);
}

/* ---------------------------------- 1) DB 마이그레이션 (기존 DB 안전) ---------------------------------- */
{
  const legacy = new DatabaseSync(':memory:');
  legacy.exec(`CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT, title TEXT NOT NULL, subtitle TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', ai_summary TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '', category_id INTEGER, reporter TEXT NOT NULL DEFAULT '', reporter_email TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'published', embargo_at TEXT, published_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, image TEXT NOT NULL DEFAULT '', image_caption TEXT NOT NULL DEFAULT '', image_credit TEXT NOT NULL DEFAULT '', image_layout TEXT NOT NULL DEFAULT '', body_layout TEXT NOT NULL DEFAULT '', is_top INTEGER NOT NULL DEFAULT 0, is_breaking INTEGER NOT NULL DEFAULT 0, is_main_photo INTEGER NOT NULL DEFAULT 0, is_main_video INTEGER NOT NULL DEFAULT 0, body_prefix INTEGER NOT NULL DEFAULT 1, article_type TEXT NOT NULL DEFAULT 'news', video_url TEXT NOT NULL DEFAULT '', video_orientation TEXT NOT NULL DEFAULT '', views INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'admin', legacy_idxno INTEGER DEFAULT NULL)`);
  legacy.exec(`CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`);
  legacy.prepare("INSERT INTO articles (title, body, created_at, updated_at) VALUES ('옛 기사','옛 본문',?,?)").run(now, now);
  initSchema(legacy);
  const cols = new Set(legacy.prepare('PRAGMA table_info(articles)').all().map((c) => c.name));
  for (const c of ['related_ids', 'is_top_news', 'image_align', 'image_width', 'body_align']) assert.ok(cols.has(c), '기존 DB에 ' + c + ' 자동 추가');
  const row = legacy.prepare("SELECT related_ids, is_top_news, image_align, image_width, body_align FROM articles WHERE title='옛 기사'").get();
  assert.deepEqual({ ...row }, { related_ids: '', is_top_news: 0, image_align: '', image_width: 0, body_align: 'justify' });
  legacy.close();
}

/* ---------------------------------- 2) 관련기사 — 수동 지정만 · 없으면 숨김 ---------------------------------- */
const db = new DatabaseSync(':memory:');
initSchema(db);
const mkCat = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)');
const cNews = Number(mkCat.run('news', '뉴스', 1, null, now).lastInsertRowid);
const cPol = Number(mkCat.run('politics', '정치', 2, cNews, now).lastInsertRowid);
const cSoc = Number(mkCat.run('society', '사회', 3, cNews, now).lastInsertRowid);
const cLife = Number(mkCat.run('life', '생활', 4, null, now).lastInsertRowid);
const mkArt = (title, extra = {}) => {
  const t = extra.title ?? title;
  const info = db.prepare(`INSERT INTO articles (title, subtitle, body, tags, category_id, reporter, reporter_email, status, published_at, created_at, updated_at, related_ids, body_align, image_align, image_width, is_top_news, is_breaking, source)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'admin')`).run(
    t, extra.subtitle ?? '', extra.body ?? '본문입니다.', extra.tags ?? '', extra.category_id ?? cPol, extra.reporter ?? '홍길동', extra.reporter_email ?? 'hong@example.kr', extra.status ?? 'published',
    extra.published_at ?? now, now, now, extra.related_ids ?? '', extra.body_align ?? 'justify', extra.image_align ?? '', extra.image_width ?? 0, extra.is_top_news ?? 0, extra.is_breaking ?? 0);
  return Number(info.lastInsertRowid);
};
const a1 = mkArt('세종시의회 예산안 심사 착수');
const a2 = mkArt('세종시 예산안 공방', { tags: '세종시의회, 예산안' });
const a3 = mkArt('아산시 이웃돕기 성금', { tags: '세종시의회, 예산안' });
const aDraft = mkArt('등록대기 기사', { status: 'draft' });

// 태그가 같아도 수동 지정 related_ids 가 없으면 관련기사 0건(자동 노출 폐기)
assert.equal(store.relatedArticles(db, store.getArticle(db, a1), now).length, 0, '수동 지정 없으면 관련기사 없음');

// 수동 지정 — 지정한 순서 그대로
db.prepare('UPDATE articles SET related_ids = ? WHERE id = ?').run(`${a3},${a2},${a1},${aDraft},999999`, a1);
const rel = store.relatedArticles(db, store.getArticle(db, a1), now);
assert.deepEqual(rel.map((r) => r.id), [a3, a2], '지정 순서 유지 · 자기 자신·등록대기·없는 기사 제외');

// 렌더 — related 없으면 관련기사 박스 없음, 있으면 그 순서대로
const settings = { ...DEFAULT_SETTINGS, site_name: '테스트뉴스', site_url: 'https://example.kr', domain: 'example.kr' };
const cats = [{ id: cNews, slug: 'news', name: '뉴스', sort: 1, parent_id: null }, { id: cPol, slug: 'politics', name: '정치', sort: 2, parent_id: cNews }, { id: cSoc, slug: 'society', name: '사회', sort: 3, parent_id: cNews }, { id: cLife, slug: 'life', name: '생활', sort: 4, parent_id: null }];
const render = (art, related) => renderArticlePage({ settings, categories: cats, article: art, related, rankingList: [], sideSections: [], banners: [], tickerItems: [], lastEdited: '', comments: null, captcha: null, viewerIsAdmin: false, viewerCsrf: '' });
const art1 = store.getArticle(db, a1);
// 태그가 겹치는 다른 기사(a2)는 related_ids 가 비어 있으니 관련기사 박스가 나오지 않는다
const artNoRel = store.getArticle(db, a2);
assert.ok(!render(artNoRel, store.relatedArticles(db, artNoRel, now)).includes('related-section'), '관련기사 없으면 박스 숨김');
const htmlRel = render(art1, rel);
assert.ok(htmlRel.includes('class="related-section"'));
assert.ok(htmlRel.indexOf(`/article/${a3}`) < htmlRel.indexOf(`/article/${a2}`), '지정 순서대로 렌더');
assert.ok(!htmlRel.includes(`/article/${aDraft}`), '비공개 기사 제외');

// 관리자 찾기 — 제목·ID 검색 + 자기 자신 제외
const found = store.searchAdminArticles(db, '예산', { excludeId: a1, limit: 20 });
assert.ok(found.some((r) => r.id === a2) && !found.some((r) => r.id === a1), '제목 검색 + exclude');
const byId = store.searchAdminArticles(db, String(aDraft), { limit: 20 });
assert.equal(byId[0].id, aDraft, 'ID 직접 검색(등록대기 포함)');

/* ---------------------------------- 3) 노출 위치 — 탑뉴스 · 속보 티커 반영 ---------------------------------- */
{
  const db2 = new DatabaseSync(':memory:'); initSchema(db2);
  const ins = db2.prepare(`INSERT INTO articles (title, body, status, published_at, created_at, updated_at, is_top_news, is_breaking, source) VALUES (?,?,?,?,?,?,?,?,'admin')`);
  const old = ins.run('오래된 일반', '본문', 'published', '2026-12-29T00:00:00.000Z', now, now, 0, 0).lastInsertRowid;
  const topNew = ins.run('어제 탑뉴스 지정', '본문', 'published', '2026-12-28T00:00:00.000Z', now, now, 1, 0).lastInsertRowid;
  const brk = ins.run('그제 속보 지정', '본문', 'published', '2026-12-27T00:00:00.000Z', now, now, 0, 1).lastInsertRowid;
  const newest = ins.run('오늘 최신', '본문', 'published', '2026-12-30T00:00:00.000Z', now, now, 0, 0).lastInsertRowid;
  assert.equal(store.topNewsStories(db2, now, 12)[0].id, Number(topNew), '탑뉴스 지정 기사 반환');
  const ticker = store.breakingItems(db2, now, 4).map((r) => r.id);
  assert.equal(ticker[0], Number(brk), '속보 지정 기사가 티커 맨 앞');
  assert.ok(ticker.includes(Number(newest)), '나머지는 최신순으로 채움');
  db2.close();
}

/* ---------------------------------- 4) 관리자 라우트 — 저장(카테고리 1·2차 · 관련기사 · 정렬 · 이미지 프리셋) ---------------------------------- */
const user = { id: 1, username: 'admin', display_name: '관리자', role: 'hq', token: 'csrf-token-1234567890' };
const tenant = { slug: 't1', dataDir: '/tmp', uploadsDir: '/tmp' };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  const ctx = { req, res, db, settings: getAllSettings(db), categories: cats, tenant, now, query: u.searchParams, user, method: req.method };
  try {
    if (p === '/admin/articles/save' && req.method === 'POST') return await adminRoutes.articleSave(ctx);
    if (p === '/admin/api/articles/search' && req.method === 'GET') return adminRoutes.adminArticleSearch(ctx);
    if (p === '/admin/api/ai-extract-text' && req.method === 'POST') return await adminRoutes.adminAiExtract(ctx);
    res.writeHead(404); res.end('nf');
  } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
try {
  const postForm = (fields) => fetch(base + '/admin/articles/save', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(), redirect: 'manual',
  });
  // 2차 카테고리 선택 → category_id = 2차
  let r = await postForm({ _csrf: user.token, title: '2차 카테고리 기사', body: '본문입니다.', status: 'published', category_primary: String(cNews), category_secondary: String(cPol), body_align: 'right', image_align: 'left', image_width: '320', is_top_news: '1', related_ids: `${a2},${a2},${a1},abc` });
  assert.equal(r.status, 302);
  const saved = db.prepare("SELECT * FROM articles WHERE title = '2차 카테고리 기사'").get();
  assert.equal(saved.category_id, cPol, '2차 선택 → category_id = 2차');
  assert.equal(saved.body_align, 'right', '본문 정렬 right 저장');
  assert.equal(saved.image_align, 'left'); assert.equal(saved.image_width, 320);
  assert.equal(saved.is_top_news, 1);
  assert.equal(saved.related_ids, `${a2},${a1}`, '중복·비정상 제거 후 순서 유지');
  // 2차 없음 → category_id = 1차
  r = await postForm({ _csrf: user.token, title: '1차만 카테고리 기사', body: '본문입니다.', status: 'published', category_primary: String(cLife), category_secondary: '', body_align: 'bogus', image_width: '999' });
  assert.equal(r.status, 302);
  const saved2 = db.prepare("SELECT * FROM articles WHERE title = '1차만 카테고리 기사'").get();
  assert.equal(saved2.category_id, cLife, '2차 없으면 category_id = 1차');
  assert.equal(saved2.body_align, 'justify', '허용 밖 정렬은 기본 justify');
  assert.equal(saved2.image_width, 0, '허용 밖 크기는 자동(0)');
  // 1차와 맞지 않는 2차 → 1차만 적용
  r = await postForm({ _csrf: user.token, title: '불일치 카테고리 기사', body: '본문입니다.', status: 'published', category_primary: String(cNews), category_secondary: String(cLife) });
  const saved3 = db.prepare("SELECT * FROM articles WHERE title = '불일치 카테고리 기사'").get();
  assert.equal(saved3.category_id, cNews, '2차가 1차의 하위가 아니면 1차만');
  // 자기 자신은 관련기사에서 자동 제거
  const selfId = saved3.id;
  r = await postForm({ _csrf: user.token, id: String(selfId), title: '불일치 카테고리 기사', body: '본문입니다.', status: 'published', category_primary: String(cNews), related_ids: `${selfId},${a2}` });
  assert.equal(db.prepare('SELECT related_ids FROM articles WHERE id = ?').get(selfId).related_ids, String(a2), '자기 자신 제외');

  // Four dropdowns: 1·2차 카테고리와 지역(17개 시·도 → 시·군·구)은 서로 독립.
  // v14.61: 지역은 categories 가 아니라 표준 지역 분류(상수)를 쓰고 articles.region_primary / region_secondary 에 저장한다.
  const regionRoot = Number(mkCat.run('local', '지역 보도자료', 5, null, now).lastInsertRowid);
  const regionChild = Number(mkCat.run('hongseong', '홍성군', 6, regionRoot, now).lastInsertRowid);
  const fourCats = [...cats, {id:regionRoot, name:'지역 보도자료', parent_id:null}, {id:regionChild, name:'홍성군', parent_id:regionRoot}];
  const fields = {_csrf:user.token, title:'지역 분류 검증', body:'본문입니다.', status:'draft', category_primary:String(cNews), category_secondary:String(cPol), region_primary:'충남', region_secondary:'홍성군'};
  r=await postForm(fields);
  assert.equal(r.status,302);
  const dual=db.prepare("SELECT * FROM articles WHERE title='지역 분류 검증'").get();
  assert.equal(dual.category_id,cPol);
  assert.equal(dual.secondary_category_id,null,'지역 저장은 secondary_category_id 를 쓰지 않는다');
  assert.equal(dual.region_primary,'충남'); assert.equal(dual.region_secondary,'홍성군');
  assert.equal(dual.status,'draft');
  const htmlDual=editorPage({settings:getAllSettings(db),user,csrf:user.token,article:store.getArticle(db,dual.id),categories:fourCats,isNew:false,query:new URLSearchParams()});
  for(const [sel, value] of [['catPrimary',String(cNews)],['catSecondary',String(cPol)],['regionPrimary','충남'],['regionSecondary','홍성군']]) {
    const start=htmlDual.indexOf('id="'+sel+'"');
    assert.ok(start>0,sel+' present');
    assert.ok(htmlDual.slice(start,htmlDual.indexOf('</select>',start)).includes('value="'+value+'" selected'),sel+' preselected');
  }
  const regSelHtml=htmlDual.slice(htmlDual.indexOf('id="regionPrimary"'),htmlDual.indexOf('</select>',htmlDual.indexOf('id="regionPrimary"')));
  assert.ok(!regSelHtml.includes('>뉴스<') && !regSelHtml.includes('>정치<') && !regSelHtml.includes('지역 보도자료'),'지역 드롭다운에 일반 카테고리가 섞이지 않는다');
  // 기존 2차 카테고리(secondary_category_id) 값은 지역 저장·해제로 절대 덮어쓰지 않는다.
  db.prepare('UPDATE articles SET secondary_category_id = ? WHERE id = ?').run(regionChild, dual.id);
  await postForm({...fields,id:String(dual.id),region_secondary:'천안시'});
  let after=store.getArticle(db,dual.id);
  assert.equal(after.region_primary,'충남'); assert.equal(after.region_secondary,'천안시');
  assert.equal(after.secondary_category_id,regionChild,'기존 2차 카테고리 값 보존');
  const oldClient={...fields,id:String(dual.id)};
  delete oldClient.region_primary; delete oldClient.region_secondary;
  await postForm(oldClient);
  after=store.getArticle(db,dual.id);
  assert.equal(after.region_primary,'충남'); assert.equal(after.region_secondary,'천안시','legacy save preserves region');
  assert.equal(after.secondary_category_id,regionChild);
  await postForm({...fields,id:String(dual.id),region_primary:'충남',region_secondary:'종로구'});
  after=store.getArticle(db,dual.id);
  assert.equal(after.region_secondary,'천안시','다른 시·도의 시군구는 저장하지 않는다');
  await postForm({...fields,id:String(dual.id),region_primary:'충남',region_secondary:''});
  after=store.getArticle(db,dual.id);
  assert.equal(after.region_primary,'충남'); assert.equal(after.region_secondary,'','root-only selection');
  await postForm({...fields,id:String(dual.id),region_primary:'',region_secondary:'홍성군'});
  after=store.getArticle(db,dual.id);
  assert.equal(after.region_primary,'충남'); assert.equal(after.region_secondary,'','하위분류만 보내면 거부');
  await postForm({...fields,id:String(dual.id),region_primary:'',region_secondary:''});
  after=store.getArticle(db,dual.id);
  assert.equal(after.region_primary,''); assert.equal(after.region_secondary,'','explicit clear');
  assert.equal(after.secondary_category_id,regionChild,'지역 해제도 secondary_category_id 를 건드리지 않는다');
  assert.equal(after.category_id,cPol,'primary unaffected');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM categories').get().n,6,'no categories created by form');
  console.log('PASS: independent region dropdown / save / reopen / legacy preservation / invalid pair / clear');

  // 관리자 찾기 API
  const sr = await fetch(base + '/admin/api/articles/search?q=' + encodeURIComponent('아산시') + '&exclude=' + a1);
  const sj = await sr.json();
  assert.equal(sr.status, 200); assert.ok(sj.ok && sj.items.some((x) => x.id === a3 && x.title.includes('아산시')) && sj.items.every((x) => x.id !== a1));
} finally {
  await new Promise((r) => server.close(r));
}

/* ---------------------------------- 4-b) v14.53 기자 선택 목록 — users 현직 활성 계정만 ---------------------------------- */
db.exec('ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
db.exec('ALTER TABLE users ADD COLUMN resigned_at TEXT');
db.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
const insUser = db.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at, email, active, resigned_at, status) VALUES (?,?,?,?,?,?,?,?,?)');
insUser.run('han', 'x', '한현직', 'reporter', now, 'han@example.kr', 1, null, 'active');
insUser.run('kang', 'x', '강관리', 'admin', now, 'kang@example.kr', 1, null, 'active');
insUser.run('park', 'x', '박비활성', 'reporter', now, 'park@example.kr', 0, null, 'active');
insUser.run('choi', 'x', '최퇴사', 'reporter', now, 'choi@example.kr', 1, '2026-11-30T00:00:00.000Z', 'active');
insUser.run('jung', 'x', '정삭제', 'reporter', now, 'jung@example.kr', 1, null, 'retired');

/* ---------------------------------- 4-c) v14.55 기자 선택 정렬 — 고객사 reporter(id 오름차순) → admin 만 · reader·hq 제외 · users.email 기본 컬럼 ---------------------------------- */
{
  const odb = new DatabaseSync(':memory:');
  initSchema(odb);
  const ucols = new Set(odb.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  assert.ok(ucols.has('email'), '새 DB users.email 컬럼 기본 포함');
  const ins = odb.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at, email) VALUES (?,?,?,?,?,?)');
  ins.run('admin', 'x', '굿뉴스365 편집국', 'admin', now, 'goodnews@goodnews365.net');
  ins.run('onjo-hq', 'x', '온조 본사 관리자', 'hq', now, null);
  ins.run('songkh', 'x', '송경화', 'reporter', now, 'irini1236@goodnews365.net');
  ins.run('songte', 'x', '송태은', 'reporter', now, 'kte3255@goodnews365.net');
  ins.run('parkms', 'x', '박무숙', 'reporter', now, 'goodnews@goodnews365.net');
  ins.run('kimcs', 'x', '김춘수', 'reporter', now, 'airbong365@goodnews365.net');
  ins.run('reader1', 'x', '일반독자', 'reader', now, 'reader@example.kr');
  ins.run('etc', 'x', '기타 역할', 'editor', now, '');
  assert.deepEqual(store.reporterNameOptions(odb), ['송경화', '송태은', '박무숙', '김춘수', '굿뉴스365 편집국'], '고객사 reporter(id 오름차순) → admin 만 — reader·hq·기타 역할은 제외');
  const d = store.reporterDirectory(odb);
  assert.deepEqual(d.map((x) => x.role), ['reporter', 'reporter', 'reporter', 'reporter', 'admin'], '역할 순서');
  assert.ok(!d.some((x) => x.role === 'hq' || x.role === 'reader'), 'hq·reader 절대 미포함');
  assert.equal(d[0].email, 'irini1236@goodnews365.net', '이메일');
  odb.close();
  // 옛 DB(users 테이블에 email 컬럼 없음) → initSchema 가 email 컬럼을 자동 추가하고 기존 행은 NULL 유지
  const old = new DatabaseSync(':memory:');
  old.exec("CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, display_name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'admin', created_at TEXT NOT NULL)");
  old.prepare("INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES ('songte','x','송태은','reporter',?)").run(now);
  initSchema(old);
  const ocols = new Set(old.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  assert.ok(ocols.has('email'), '기존 DB users.email 자동 추가');
  assert.equal(old.prepare("SELECT email FROM users WHERE username='songte'").get().email, null, '기존 행 email NULL 유지');
  assert.deepEqual(store.reporterNameOptions(old), ['송태은']);
  old.close();
}

/* ---------------------------------- 5) 편집 화면 HTML — 1·2차 드롭다운 · 관련기사 영역 · 노출 위치 · 이미지 프리셋 · 기자 선택 ---------------------------------- */
{
  const st = getAllSettings(db); st.site_name = '굿뉴스365'; st.site_type = 'feed';
  const dir = store.reporterDirectory(db);
  assert.deepEqual(dir.map((d) => d.name), ['한현직', '강관리'], '등록된 현직 활성 사용자만 — reporter 역할이 맨 위(id 오름차순), 그다음 admin (비활성·퇴사·삭제 제외)');
  assert.ok(dir.every((d) => d.source === 'user'), '옛 기사(reporter) 바이라인은 목록에 넣지 않음');
  assert.ok(dir.some((d) => d.name === '한현직' && d.email === 'han@example.kr' && d.role === 'reporter'), '계정 이메일·역할');
  assert.ok(!dir.some((d) => d.name === '홍길동'), '기사에만 쓰인 이름(홍길동)은 제외');
  assert.deepEqual(store.reporterNameOptions(db), ['한현직', '강관리'], '자동완성(datalist)도 현직 계정만 · 같은 정렬');
  const art = store.getArticle(db, a1);
  art.category_id = cPol; art.image_align = 'right'; art.image_width = 200; art.body_align = 'center';
  const html = editorPage({ settings: st, user, csrf: user.token, article: art, categories: cats, isNew: false, query: new URLSearchParams(), reporterOptions: store.reporterNameOptions(db), reporterDirectory: dir, relatedItems: [art], aiQuota: { unlimited: true, used: 0 } });
  assert.ok(html.includes('1차 카테고리') && html.includes('name="category_primary"'), '1차 드롭다운');
  assert.ok(html.includes('2차 카테고리') && html.includes('name="category_secondary"'), '2차 드롭다운');
  assert.ok(html.includes(`<option value="${cNews}" selected>뉴스</option>`), '저장된 2차(politics) → 부모 뉴스가 1차에 선택');
  assert.ok(html.includes(`<option value="${cPol}" selected>정치</option>`), '저장된 2차가 2차 드롭다운에 선택');
  assert.ok(html.includes('name="related_ids"') && html.includes('id="relatedCard"') && html.includes('/admin/api/articles/search'), '관련기사 수동 관리 영역·찾기');
  assert.ok(html.includes('찾기') && html.includes('data-related-card'));
  assert.ok(!html.includes('태그가 겹치는 기사를 하단'), '태그 안내 문구 교체');
  assert.ok(html.includes('기사 분류·검색용 키워드'));
  for (const v of ['justify', 'left', 'center', 'right']) assert.ok(html.includes(`name="body_align" value="${v}"`), '본문 정렬 ' + v);
  assert.ok(html.includes('양쪽 정렬') && html.includes('왼쪽 정렬') && html.includes('가운데 정렬') && html.includes('오른쪽 정렬'));
  assert.ok(html.includes('name="image_align"') && html.includes('name="image_width"') && html.includes('전체 (100%)'), '대표 이미지 배치·크기 프리셋');
  assert.ok(html.includes(`value="right" selected`) && html.includes(`value="200" selected`), '저장된 이미지 프리셋 선택');
  assert.ok(html.includes('name="is_top_news"') && html.includes('탑뉴스'), 'feed 홈 → 탑뉴스 노출 위치');
  assert.ok(html.indexOf('표시 옵션') < html.indexOf('name="body_prefix"') && html.indexOf('노출 위치') < html.indexOf('표시 옵션'), '제호 말머리는 표시 옵션으로 분리');
  assert.ok(html.includes('data-reporter-pick') && html.includes('data-email="han@example.kr"'), '기자 선택 드롭다운 + 이메일 데이터');
  assert.ok(html.includes('기자명') && html.includes('name="reporter"') && html.includes('name="reporter_email"'));
  assert.ok(html.includes('현직 기자 계정만'), '드롭다운 안내 문구');
  // 옛 기사 바이라인(홍길동)은 드롭다운에 넣지 않고 직접 입력 칸 값으로 보존
  const pickStart = html.indexOf('<select id="reporterPick"');
  const pickHtml = html.slice(pickStart, html.indexOf('</select>', pickStart));
  assert.ok(!pickHtml.includes('홍길동'), '기사 바이라인은 드롭다운에 없음');
  assert.ok(pickHtml.includes('value="한현직"') && pickHtml.includes('value="강관리"'), '활성 계정만 옵션');
  assert.ok(html.includes('id="reporterName" value="홍길동"') && html.includes('id="reporterEmail" value="hong@example.kr"'), '옛 기사 기자명·이메일 직접 입력 칸 보존');
  const artUser = { ...art, reporter: '한현직', reporter_email: 'han@example.kr' };
  const htmlUser = editorPage({ settings: st, user, csrf: user.token, article: artUser, categories: cats, isNew: false, query: new URLSearchParams(), reporterOptions: store.reporterNameOptions(db), reporterDirectory: dir });
  assert.ok(htmlUser.includes('<option value="한현직" data-email="han@example.kr" selected>'), '현직 계정이면 드롭다운에 선택 표시');
  // magazine 홈(탑뉴스 없음) → 탑뉴스 체크박스 숨김
  const htmlMag = editorPage({ settings: { ...st, site_type: 'magazine' }, user, csrf: user.token, article: art, categories: cats, isNew: false, query: new URLSearchParams(), reporterDirectory: dir });
  assert.ok(!htmlMag.includes('name="is_top_news"'), 'magazine 홈에는 탑뉴스 체크박스 없음');
  // 신규 작성 화면 — AI 파일·폴더·녹음 버튼
  const htmlNew = editorPage({ settings: st, user, csrf: user.token, article: null, categories: cats, isNew: true, query: new URLSearchParams(), reporterDirectory: dir, aiQuota: { unlimited: true, used: 0 }, voiceReady: false });
  assert.ok(htmlNew.includes('id="aiFileBtn"') && htmlNew.includes('📄 파일 찾기') && htmlNew.includes('📁 폴더 찾기'), 'AI 파일·폴더 버튼');
  assert.ok(htmlNew.includes('id="aiFolderInput"') && htmlNew.includes('webkitdirectory'), '폴더 선택 input');
  assert.ok(htmlNew.includes('.mp3,.m4a,.wav,.ogg,.webm,.aac,.flac'), '오디오 accept');
  assert.ok(htmlNew.includes('녹음파일 전사 미연결'), '전사 키 미연결 안내');
  // admin.js — 연동 스크립트 존재
  const js = read('src/public/admin.js');
  for (const k of ['initCategoryCascade', 'initRelatedManager', 'initReporterPick', 'ai-extract-text', 'aiFileBtn', 'data-email', 'textAlignLast']) assert.ok(js.includes(k), 'admin.js ' + k);
  // 서버 경로
  const srv = read('server.mjs');
  assert.ok(srv.includes("'/admin/api/articles/search'") && srv.includes("'/admin/api/ai-extract-text'"));
}

/* ---------------------------------- 6) 공개 기사 — 정렬 4종 · 이미지 프리셋 렌더 ---------------------------------- */
{
  const art = { ...store.getArticle(db, a1), body_align: 'center', image: 'https://img.example.kr/a.jpg', image_align: 'right', image_width: 450, body: '<p>x</p>', image_caption: '캡션', image_credit: '기관' };
  const h = render(art, []);
  assert.ok(h.includes('class="art-body align-center"'), 'center → .align-center');
  assert.ok(h.includes('art-custom art-img-right art-img-fixed') && h.includes('style="width:450px"'), '이미지 오른쪽·450px 프리셋');
  const hR = render({ ...art, body_align: 'right', image_align: 'left', image_width: 100 }, []);
  assert.ok(hR.includes('class="art-body align-right"') && hR.includes('art-img-left art-img-full'), 'right 정렬 · 전체 폭');
  const hDef = render({ ...art, body_align: 'justify', image_align: '', image_width: 0 }, []);
  assert.ok(hDef.includes('class="art-body"') && !hDef.includes('art-custom'), '기본값은 기존 동작 그대로');
  const css = read('src/public/style.css');
  assert.ok(css.includes('.art-body.align-center') && css.includes('.art-body.align-right') && css.includes('.art-figure.art-img-right') && css.includes('float: none; width: 100% !important'), 'CSS 4종·프리셋·모바일 대응');
  assert.ok(/\.art-body \{[^}]*text-align: justify;[^}]*text-justify: auto;[^}]*word-break: normal;[^}]*overflow-wrap: break-word;[^}]*text-align-last: left;/.test(css), '양쪽 정렬 — 마지막 줄 왼쪽 고정 · keep-all 아님');
  assert.ok(css.includes('.art-body .bl { display: block; text-align-last: left; }'), '줄바꿈 줄은 block span — 짧은 줄 벌어짐 방지');
  // 실제 본문 변환: 문단 안 줄바꿈은 <br> 대신 block span
  const util = read('src/util.mjs');
  assert.ok(util.includes('class="bl"') && !util.includes(".replace(/\\n/g,'<br>')"), 'bodyToHtml 줄바꿈 처리');
}

/* ---------------------------------- 7) AI 원문 추출 — 문서(hwpx·docx·zip) · 녹음파일 미연결 정직 안내 ---------------------------------- */
{
  // txt (UTF-8 · EUC-KR)
  const utf = extractDocument({ name: '보도자료.txt', data: Buffer.from('세종시가 새 정책을 발표했다.\n둘째 줄', 'utf8') });
  assert.ok(utf.ok && utf.text.includes('새 정책을 발표했다'));
  const euc = extractDocument({ name: 'euc.txt', data: Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xb9, 0xae, 0xc7, 0xd1]) }); // '한글 문' EUC-KR
  assert.ok(euc.ok && euc.text.includes('한글 문'), 'EUC-KR 자동 폴백: ' + (euc.ok ? euc.text : euc.code));
  // hwpx (ZIP + section xml)
  const hwpx = makeZip([{ name: 'mimetype', data: 'application/hwp+zip' }, { name: 'Contents/section0.xml', data: '<?xml version="1.0"?><hs:sec xmlns:hs="a" xmlns:hp="b"><hp:p><hp:run><hp:t>세종시의회가 예산안을 의결했다.</hp:t></hp:run></hp:p><hp:p><hp:run><hp:t>둘째 문단입니다.</hp:t></hp:run></hp:p></hs:sec>' }]);
  const rH = extractDocument({ name: '보도자료.hwpx', data: hwpx });
  assert.ok(rH.ok && rH.text.includes('세종시의회가 예산안을 의결했다.') && rH.text.includes('둘째 문단입니다.'), 'hwpx 추출: ' + JSON.stringify(rH));
  // docx
  const docx = makeZip([{ name: 'word/document.xml', data: '<w:document><w:body><w:p><w:r><w:t>보도자료 첫 줄</w:t></w:r></w:p><w:p><w:r><w:t>둘째 줄 &amp; 끝</w:t></w:r></w:p></w:body></w:document>' }]);
  const rD = extractDocument({ name: '보도자료.docx', data: docx });
  assert.ok(rD.ok && rD.text.includes('보도자료 첫 줄') && rD.text.includes('둘째 줄 & 끝'), 'docx 추출');
  // zip (안의 문서들)
  const inner = makeZip([{ name: 'a.txt', data: '압축 안 문서 하나' }]);
  const zipped = makeZip([{ name: '폴더/a.txt', data: '압축 안 문서 하나' }]);
  const rZ = extractZipDocuments({ name: '묶음.zip', data: zipped });
  assert.equal(rZ.length, 1); assert.ok(rZ[0].ok && rZ[0].text.includes('압축 안 문서 하나'));
  assert.ok(inner.length > 0);
  // pdf (간단한 텍스트 PDF — 무압축)
  const pdfContent = 'BT /F1 12 Tf 72 720 Td (Hello Onjo PDF) Tj ET\n';
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ' + Buffer.byteLength(pdfContent) + '>>stream\n' + pdfContent + 'endstream\nendobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n%%EOF', 'latin1');
  const rP = extractDocument({ name: 'sample.pdf', data: pdf });
  assert.ok(rP.ok && rP.text.includes('Hello Onjo PDF'), 'pdf 추출: ' + JSON.stringify(rP));
  // 녹음파일 — extractDocument 는 audio 표시, 서버 키 없으면 정직 안내
  const rA = extractDocument({ name: '녹음.m4a', data: Buffer.from('xxxx') });
  assert.ok(!rA.ok && rA.audio === true);
  assert.equal(transcriptionConfigured({}), false);
  assert.equal(transcriptionConfigured({ OPENAI_API_KEY: 'k' }), true);
  const tr0 = await transcribeAudio({ data: Buffer.from('x'), filename: 'a.mp3', ext: 'mp3', env: {} });
  assert.equal(tr0.ok, false); assert.equal(tr0.error, 'voice_not_configured'); assert.equal(tr0.message, VOICE_NOT_CONFIGURED_MESSAGE);
  const trMsg = await transcribeAudio({ data: Buffer.alloc(30 * 1024 * 1024), filename: 'big.mp3', ext: 'mp3', env: { OPENAI_API_KEY: 'k' } });
  assert.equal(trMsg.ok, false); assert.equal(trMsg.error, 'audio_too_large');
  // 전사 키가 있으면(모의 fetch) 실제 API 경로로 호출돼 텍스트를 돌려준다
  let calledUrl = '';
  const trOk = await transcribeAudio({ data: Buffer.from('ID3xxxx'), filename: 'voice.mp3', ext: 'mp3', env: { OPENAI_API_KEY: 'sk-test' }, fetchImpl: async (url) => { calledUrl = String(url); return new Response(JSON.stringify({ text: '안녕하세요 전사 결과입니다.' }), { status: 200, headers: { 'content-type': 'application/json' } }); } });
  assert.ok(trOk.ok && calledUrl.endsWith('/audio/transcriptions') && trOk.text.includes('전사 결과'), 'OpenAI 전사 경로');
  // 실제 전사 키가 없는 현재 환경에서는 AI 기사 작성도 키 없음(정직)
  const gen = await generateArticleDraft({ source: '세종시가 정책을 발표했다는 보도자료입니다.', env: {} });
  assert.equal(gen.ok, false); assert.equal(gen.error, 'ai_not_configured');

  // 서버 엔드포인트 — 전사 키 없는 상태에서 녹음파일은 200 + 정직한 안내(가짜 성공 금지)
  const srv2 = http.createServer(async (req, res) => {
    const ctx = { req, res, db, settings: { ...getAllSettings(db) }, tenant, now, query: new URLSearchParams(), user, method: 'POST' };
    try { return await adminRoutes.adminAiExtract(ctx); } catch (e) { res.writeHead(500); res.end(String(e && e.stack)); }
  });
  await new Promise((r) => srv2.listen(0, '127.0.0.1', r));
  const savedOpenAi = process.env.OPENAI_API_KEY, savedGemini = process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY; delete process.env.GEMINI_API_KEY; // 전사 키 없는 서버를 가정
  try {
    const b2 = `http://127.0.0.1:${srv2.address().port}/admin/api/ai-extract-text`;
    const fd = new FormData();
    fd.append('files', new Blob([Buffer.from('ID3audio')], { type: 'audio/mpeg' }), '인터뷰녹음.mp3');
    fd.append('files', new Blob([Buffer.from('세종시가 새 정책을 발표했다.','utf8')], { type: 'text/plain' }), '보도자료.txt');
    const rr = await fetch(b2, { method: 'POST', headers: { 'X-CSRF-Token': user.token }, body: fd });
    const jj = await rr.json();
    assert.equal(rr.status, 200, JSON.stringify(jj));
    const audio = jj.items.find((x) => x.kind === 'audio');
    const txt = jj.items.find((x) => x.kind === 'txt');
    assert.ok(audio && !audio.ok && audio.message.includes('음성 전사 API 키가 아직 연결되지 않아'), '녹음파일 미연결 정직 안내: ' + JSON.stringify(audio));
    assert.ok(txt && txt.ok && txt.text.includes('새 정책을 발표했다'), '문서는 서버에서 추출');
    assert.equal(jj.voiceReady, false);
    // CSRF 없으면 403
    const bad = await fetch(b2, { method: 'POST', body: new FormData() });
    assert.equal(bad.status, 403);
    assert.equal((await bad.json()).error, 'csrf');
  } finally {
    await new Promise((r) => srv2.close(r));
    if (savedOpenAi !== undefined) process.env.OPENAI_API_KEY = savedOpenAi; else delete process.env.OPENAI_API_KEY;
    if (savedGemini !== undefined) process.env.GEMINI_API_KEY = savedGemini; else delete process.env.GEMINI_API_KEY;
  }
}
{
  // 전사 키가 있는 서버에서는 adminAiExtract 가 전사 API 로 넘겨 원문을 채운다 (모의 fetch — 실제 키 아님)
  const prevFetch = globalThis.fetch; const prevEnv = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-fixture-test';
  let transcriptionHit = false;
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith('/audio/transcriptions')) { transcriptionHit = true; return new Response(JSON.stringify({ text: '녹음 전사 원문입니다.' }), { status: 200, headers: { 'content-type': 'application/json' } }); }
    return prevFetch(url, opts);
  };
  const srv3 = http.createServer(async (req, res) => {
    const ctx = { req, res, db, settings: { ...getAllSettings(db) }, tenant, now, query: new URLSearchParams(), user, method: 'POST' };
    try { return await adminRoutes.adminAiExtract(ctx); } catch (e) { res.writeHead(500); res.end(String(e && e.stack)); }
  });
  await new Promise((r) => srv3.listen(0, '127.0.0.1', r));
  try {
    const fd = new FormData();
    fd.append('files', new Blob([Buffer.from('ID3audio')], { type: 'audio/mpeg' }), '인터뷰.m4a');
    const rr = await prevFetch(`http://127.0.0.1:${srv3.address().port}/admin/api/ai-extract-text`, { method: 'POST', headers: { 'X-CSRF-Token': user.token }, body: fd });
    const jj = await rr.json();
    assert.ok(transcriptionHit, '전사 API 호출됨');
    assert.ok(jj.ok && jj.voiceReady === true && jj.items[0].ok && jj.items[0].text.includes('녹음 전사 원문'), JSON.stringify(jj));
  } finally {
    await new Promise((r) => srv3.close(r));
    globalThis.fetch = prevFetch;
    if (prevEnv === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevEnv;
  }
}

db.close();
console.log('PASS: v14.52 관련기사 수동관리·1·2차 카테고리·노출 위치(탑뉴스·속보)·정렬 4종·이미지 프리셋·AI 파일/녹음 추출·기자 자동입력');
