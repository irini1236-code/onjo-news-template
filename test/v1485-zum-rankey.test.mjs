// v14.85: 포털 제휴 — ZUM 검색제휴 XML 피드(/bbs/zum.php) + 뉴스랭키 HTTP POST 전송
//  · 옛 굿뉴스365 넷프로 bbs/zum.php · news.extend.php rankey_post() 규격을 그대로 옮겼는지 검증한다.
//  · 뉴스랭키는 실제 외부로 보내지 않는다(fetch 가짜 구현). 인증키도 시험용 문자열만 쓴다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const serverSrc = read('server.mjs');
const adminSrc = read('src/routes/admin.mjs');
const apiSrc = read('src/routes/api.mjs');
const adminViewSrc = read('src/views/admin.mjs');
const dbSrc = read('src/db.mjs');
const synSrc = read('src/syndication.mjs');

/* ---------------------------------- 소스 가드 ---------------------------------- */
assert.ok(serverSrc.includes("syndication.zumFeed(ctx, res, query)"), 'server routes /bbs/zum.php to syndication.zumFeed');
assert.ok(serverSrc.includes("decoded === '/bbs/zum.php'"), 'ZUM feed route registered');
assert.ok(serverSrc.includes('syndication.rankeySweepDue(tenant)'), 'embargo due sweep hooked');
assert.ok(synSrc.includes("'Content-Type': 'text/xml;charset=utf-8'"), 'ZUM content-type matches old header');
assert.ok(synSrc.includes("'Cache-Control': 'no-cache, must-revalidate'"), 'ZUM cache header matches old');
assert.ok(synSrc.includes('NEWSRANKEY_KEY'), 'rankey key read from env only');
assert.ok(dbSrc.includes('CREATE TABLE IF NOT EXISTS rankey_log'), 'rankey_log table defined');
assert.ok(dbSrc.includes("zum_feed_enabled: '0'") && dbSrc.includes("zum_feed_section: '01'"), 'ZUM settings defaults');
assert.ok(adminSrc.includes('notifyArticleChanged(ctx, articleId)') && adminSrc.includes('notifyArticleChanged(ctx, id)'), 'admin save/delete hooks');
assert.ok(adminSrc.includes('zum_feed_enabled: f.zum_feed_enabled') && adminSrc.includes('zum_feed_section:'), 'admin settingsPost persists ZUM settings');
assert.ok(apiSrc.includes('notifyArticleChanged(ctx, id)'), 'API create/patch/delete hooks');
assert.ok(adminViewSrc.includes('name="zum_feed_enabled"') && adminViewSrc.includes('id="syndication"'), 'admin settings UI for ZUM/rankey');
assert.ok(!/console\.log\([^)]*payload/.test(synSrc), 'rankey payload (with auth_code) is never logged');

/* ---------------------------------- 공통 준비 ---------------------------------- */
const { initSchema, getAllSettings } = await import('../src/db.mjs');
const syn = await import('../src/syndication.mjs');
const db = new DatabaseSync(':memory:');
initSchema(db);
const created = '2026-12-30T00:00:00.000Z';
const catIns = db.prepare('INSERT INTO categories (slug, name, sort, parent_id, created_at) VALUES (?,?,?,?,?)');
const newsId = Number(catIns.run('news', '뉴스', 1, null, created).lastInsertRowid);
const politicsId = Number(catIns.run('politics', '정치·행정', 2, newsId, created).lastInsertRowid);
const localId = Number(catIns.run('local', '지역 보도자료', 3, null, created).lastInsertRowid);
const chungnamId = Number(catIns.run('chungnam', '충남도', 4, localId, created).lastInsertRowid);
const fieldId = Number(catIns.run('field', '현장n이슈', 5, null, created).lastInsertRowid);
const videoId = Number(catIns.run('video', '굿뉴스TV', 6, null, created).lastInsertRowid);
const cheonanId = Number(catIns.run('cheonan', '천안시', 7, localId, created).lastInsertRowid);

const ins = db.prepare(`INSERT INTO articles (id, title, subtitle, body, category_id, reporter, reporter_email, status, embargo_at, published_at, created_at, updated_at, image, image_caption, image_alt, views, source)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,'admin')`);

const a1Id = 348101;
ins.run(a1Id, '특집 ]]> 기사 테스트', '부제', '첫 문단입니다.\n\n둘째 문단 &nbsp; <b>굵게</b> <img src="https://media.onjo.kr/a.webp" alt="사진"> 끝', politicsId, '송경화', 'goodnews@goodnews365.net', 'published', null, '2027-01-01T00:30:00.000Z', '2027-01-01T00:30:00.000Z', '2027-01-01T00:30:00.000Z', 'https://media.onjo.kr/goodnews365/tenants/goodnews365/uploads/2026/12/a.webp', '사진 설명', '대체 텍스트');
const a1 = db.prepare('SELECT * FROM articles WHERE id=?').get(a1Id);

const a2Id = 348102;
ins.run(a2Id, '수정된 기사', '', '본문 수정됨', chungnamId, '송태은', '', 'published', null, '2026-12-31T09:30:00.000Z', '2026-12-31T09:00:00.000Z', '2026-12-31T11:00:00.000Z', '', '', '');

// 사진 없는 기사(대체 이미지) · 초안(제외) · 미래 엠바고(제외) · 해제된 엠바고(포함) · 오래된 기사(range 제외)
const a3Id = 348103;
ins.run(a3Id, '사진 없는 공개 기사', '', '본문', fieldId, '김춘수', '', 'published', null, '2026-12-31T10:30:00.000Z', '2026-12-31T10:30:00.000Z', '2026-12-31T10:30:00.000Z', '', '', '');
const a4Id = 348104;
ins.run(a4Id, '출력대기 초안', '', '본문', politicsId, '', '', 'draft', null, null, '2026-12-31T12:00:00.000Z', '2026-12-31T12:00:00.000Z', '', '', '');
const a5Id = 348105;
ins.run(a5Id, '미래 엠바고 기사', '', '본문', politicsId, '', '', 'embargo', '2027-01-02T00:00:00.000Z', '2027-01-02T00:00:00.000Z', '2026-12-31T12:00:00.000Z', '2026-12-31T12:00:00.000Z', '', '', '');
const a6Id = 348106;
ins.run(a6Id, '해제된 엠바고 기사', '', '본문', chungnamId, '', '', 'embargo', '2026-12-31T20:00:00.000Z', '2026-12-31T20:00:00.000Z', '2026-12-30T12:00:00.000Z', '2026-12-30T12:00:00.000Z', '', '', '');
const a7Id = 348107;
ins.run(a7Id, '오래된 기사', '', '본문', videoId, '', '', 'published', null, '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z', '', '', '');

const settings = { ...getAllSettings(db), site_name: '굿뉴스365', site_url: 'https://www.goodnews365.net', domain: 'goodnews365.net', zum_feed_enabled: '1', zum_feed_section: '01' };
const nowMs = Date.parse('2027-01-01T01:00:00.000Z'); // 2027-01-01 10:00 KST

/* ---------------------------------- ① ZUM XML 피드 ---------------------------------- */
// 꺼져 있으면 404, 켜면 200 + 옛 헤더
function fakeRes() { return { writableEnded: false, status: 0, headers: {}, body: '', writeHead(s, h) { this.status = s; this.headers = h; }, end(b) { this.body = String(b || ''); this.writableEnded = true; } }; }
const q = (m) => ({ get: (k) => (m[k] == null ? '' : String(m[k])) });
const offRes = fakeRes();
syn.zumFeed({ db, settings: { ...settings, zum_feed_enabled: '0' } }, offRes, q({}));
assert.equal(offRes.status, 404, 'disabled feed returns 404');
const onRes = fakeRes();
syn.zumFeed({ db, settings }, onRes, q({ limit: '100' }));
assert.equal(onRes.status, 200, 'enabled feed returns 200');
assert.equal(onRes.headers['Content-Type'], 'text/xml;charset=utf-8', 'content-type identical to old zum.php');
assert.equal(onRes.headers['Cache-Control'], 'no-cache, must-revalidate', 'cache-control identical');
assert.equal(onRes.headers['Pragma'], 'no-cache', 'pragma identical');
assert.ok(onRes.body.startsWith("<?xml version='1.0' encoding='UTF-8' ?>\n<zum>\n<channel>\n"), 'XML declaration + root matches old');

assert.ok(onRes.body.includes(`<newsId>${a1Id}</newsId>`), 'handler body includes published article');
const xml = syn.buildZumXml(db, settings, { limit: 100, nowMs });
const blocks = xml.split('<news>\n').slice(1).map((b) => b.split('</news>')[0]);
// 공개: 348103(10:30) · 348101(10:00) · 348102(09:30) · 348106(해제된 엠바고 12-31 20:00KST) — 최신순
assert.deepEqual(blocks.map((b) => /<newsId>(\d+)<\/newsId>/.exec(b)[1]), [String(a1Id), String(a6Id), String(a3Id), String(a2Id), String(a7Id)], 'published + due embargo only, newest first');
assert.ok(!xml.includes(String(a4Id)) && !xml.includes(String(a5Id)), 'draft/future embargo excluded');
const b1 = blocks.find((b) => b.includes(`<newsId>${a1Id}</newsId>`));
assert.ok(b1.includes('<status>I</status>'), 'new article status I');
assert.ok(b1.includes('<report_date>2027-01-01 09:30:00</report_date>'), 'report_date KST from published_at');
assert.ok(!b1.includes('<modify_date>'), 'no modify_date for unedited article');
assert.ok(b1.includes('<code>01</code>'), 'code from zum_feed_section');
assert.ok(b1.includes('<title><![CDATA[ 특집 ]]]]><![CDATA[> 기사 테스트 ]]></title>'), 'CDATA safely splits ]]>');
assert.ok(b1.includes('첫 문단입니다.\n\n둘째 문단') && b1.includes('굵게') && !b1.includes('<b>') && !b1.includes('<img') && !b1.includes('&nbsp;'), 'content is tag-stripped plain text');
assert.ok(b1.includes('<image><![CDATA[ https://media.onjo.kr/goodnews365/tenants/goodnews365/uploads/2026/12/a.webp ]]></image>'), 'image absolute URL');
assert.ok(b1.includes('<url><![CDATA[ https://www.goodnews365.net/article/348101 ]]></url>'), 'canonical article URL');
const b2 = blocks.find((b) => b.includes(`<newsId>${a2Id}</newsId>`));
assert.ok(b2.includes('<status>U</status>') && b2.includes('<modify_date>2026-12-31 20:00:00</modify_date>'), 'edited article status U + modify_date');
assert.ok(b2.includes('<report_date>2026-12-31 18:00:00</report_date>'), 'report_date = created_at(wr_datetime) KST like old');
const b3 = blocks.find((b) => b.includes(`<newsId>${a3Id}</newsId>`));
assert.ok(b3.includes('<image><![CDATA[ https://www.goodnews365.net/pwa-icon/512.png ]]></image>'), 'fallback image when none');
assert.ok(xml.trim().endsWith('</zum>') && xml.includes('<name><![CDATA[ 굿뉴스365 ]]></name>') && xml.includes('<url>https://www.goodnews365.net</url>'), 'channel name/url');

// range: 최근 60분(10:00 KST 기준 09:00 KST 이후 날짜) — created_at/updated_at 이 그 이후인 기사만
const rIds60 = syn.buildZumXml(db, settings, { range: 60, nowMs }).split('<news>\n').slice(1).map((b) => /<newsId>(\d+)<\/newsId>/.exec(b)[1]);
assert.deepEqual(rIds60, [String(a1Id)], 'range=60 keeps only today-KST created/updated');
const rIds2d = syn.buildZumXml(db, settings, { range: 2880, nowMs }).split('<news>\n').slice(1).map((b) => /<newsId>(\d+)<\/newsId>/.exec(b)[1]);
assert.ok(rIds2d.includes(String(a1Id)) && rIds2d.includes(String(a3Id)) && rIds2d.includes(String(a2Id)) && rIds2d.includes(String(a6Id)), 'range=2880 keeps recently created/updated');
assert.ok(!rIds2d.includes(String(a7Id)), 'range drops old article');

// page/limit: limit 2 → 2건, page 2 → 다음 2건
const p1 = syn.buildZumXml(db, settings, { limit: 2, page: 1, nowMs });
const p2 = syn.buildZumXml(db, settings, { limit: 2, page: 2, nowMs });
assert.equal(p1.split('<news>\n').length - 1, 2, 'limit=2 returns 2');
assert.deepEqual(p2.split('<news>\n').slice(1).map((b) => /<newsId>(\d+)<\/newsId>/.exec(b)[1]), [String(a3Id), String(a2Id)], 'page=2 offset works');
// 섹션 설정이 다르면 code 반영(비정상 코드는 01)
assert.ok(syn.buildZumXml(db, { ...settings, zum_feed_section: '03' }, { nowMs }).includes('<code>03</code>'), 'section code honored');
assert.ok(syn.buildZumXml(db, { ...settings, zum_feed_section: 'XX' }, { nowMs }).includes('<code>01</code>'), 'unknown code falls back to 01');

/* ---------------------------------- ② 뉴스랭키 규격 ---------------------------------- */
assert.equal(syn.rankeyChannelFor({ categorySlug: 'politics', parentSlug: 'news' }), 'politics');
assert.equal(syn.rankeyChannelFor({ categorySlug: 'chungnam', parentSlug: 'local' }), 'chungcheong');
assert.equal(syn.rankeyChannelFor({ categorySlug: 'cheonan', parentSlug: 'local' }), '', 'unmapped region → empty like old');
assert.equal(syn.rankeyChannelFor({ categorySlug: 'field' }), 'society');
assert.equal(syn.rankeyChannelFor({ categorySlug: 'video' }), 'video');
assert.equal(syn.rankeyChannelFor({ categorySlug: 'column', parentSlug: 'opinion' }), 'column');
assert.equal(syn.rankeyChannelFor({ categorySlug: 'opinion' }), 'contribution');

const payload = syn.buildRankeyPayload({ article: a1, settings, act: 'new', channel: 'politics', authCode: 'TEST_KEY' });
assert.equal(payload.auth_code, 'TEST_KEY');
assert.equal(payload.act, 'new');
assert.equal(payload.org_id, String(a1Id));
assert.equal(payload.channel, 'politics');
assert.equal(payload.org_url, 'https://www.goodnews365.net/article/348101');
assert.match(payload.datetime, /^\d{14}$/, 'datetime is YYYYMMDDHHMMSS');
assert.equal(payload.datetime, '20270101093000', 'datetime KST from published_at');
assert.equal(payload.title, '특집 ]]> 기사 테스트');
assert.ok(!payload.content.includes('<b>') && payload.content.includes('첫 문단입니다.'), 'content plain text');
assert.equal(payload.writer_name, '송경화');
assert.equal(payload.writer_email, 'goodnews@goodnews365.net');
assert.ok(payload.img_url.startsWith('<img src="https://media.onjo.kr/') && payload.img_url.includes('alt="대체 텍스트"'), 'img_url is an <img> tag like old');
assert.equal(payload.img_desc, '사진 설명');
const del = syn.buildRankeyPayload({ article: a1, settings, act: 'delete', authCode: 'TEST_KEY' });
assert.deepEqual(Object.keys(del).sort(), ['act', 'auth_code', 'org_id'], 'delete sends only auth_code/act/org_id like old');

/* ---------------------------------- ③ 전송·중복방지(가짜 fetch) ---------------------------------- */
const calls = [];
const fakeFetch = async (url, opts) => {
  calls.push({ url, opts, body: new URLSearchParams(opts.body) });
  return { ok: true, status: 200, text: async () => '{"result":"success"}' };
};
const ctx = { db, settings };
const envOK = { NEWSRANKEY_KEY: 'TEST_KEY' };

// 키가 없으면 아무것도 보내지 않는다
let r = await syn.rankeySyncArticle(ctx, a1Id, { env: {}, fetchImpl: fakeFetch, nowMs });
assert.equal(r.skipped, 'no_key');
assert.equal(calls.length, 0, 'no fetch without NEWSRANKEY_KEY');

// 첫 공개 기사 → new 1회
r = await syn.rankeySyncArticle(ctx, a1Id, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.ok(r.sent && r.act === 'new' && r.ok, 'first send act=new ok');
assert.equal(calls.length, 1);
assert.equal(calls[0].url, syn.RANKEY_DEFAULT_ENDPOINT, 'endpoint is old newsrankey API URL');
assert.equal(calls[0].opts.method, 'POST');
assert.equal(calls[0].body.get('auth_code'), 'TEST_KEY');
assert.equal(calls[0].body.get('act'), 'new');
assert.equal(calls[0].body.get('org_id'), String(a1Id));
assert.equal(calls[0].body.get('channel'), 'politics');

// 같은 상태로 다시 호출 → 중복 전송 안 함
r = await syn.rankeySyncArticle(ctx, a1Id, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.equal(r.skipped, 'unchanged');
assert.equal(calls.length, 1, 'no duplicate send when unchanged');

// 수정(updated_at 변경) → update
db.prepare("UPDATE articles SET title='고친 제목', updated_at='2026-12-31T23:00:00.000Z' WHERE id=?").run(a1Id);
r = await syn.rankeySyncArticle(ctx, a1Id, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.ok(r.sent && r.act === 'update', 'edited article → update');
assert.equal(calls[1].body.get('act'), 'update');
assert.equal(calls[1].body.get('title'), '고친 제목');

// 출력대기로 내리면 → delete (필수 3필드만)
db.prepare("UPDATE articles SET status='draft', updated_at='2026-12-31T23:30:00.000Z' WHERE id=?").run(a1Id);
r = await syn.rankeySyncArticle(ctx, a1Id, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.ok(r.sent && r.act === 'delete', 'unpublished → delete');
assert.equal([...calls[2].body.keys()].sort().join(','), 'act,auth_code,org_id', 'delete body minimal');
r = await syn.rankeySyncArticle(ctx, a1Id, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.equal(r.skipped, 'not_public', 'draft article with delete logged is skipped');
assert.equal(calls.length, 3);

// 한 번도 보낸 적 없는 초안은 아무것도 보내지 않는다
r = await syn.rankeySyncArticle(ctx, a4Id, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.equal(r.skipped, 'not_public');
assert.equal(calls.length, 3, 'never-sent draft sends nothing');

// 미래 엠바고는 아직 안 보낸다
r = await syn.rankeySyncArticle(ctx, a5Id, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.equal(r.skipped, 'not_public', 'future embargo not sent');
assert.equal(calls.length, 3);

// 해제 시각이 지난 엠바고는 sweep 이 new 로 보낸다(1회만)
let n = await syn.rankeySweepDue({ db }, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.equal(n, 1, 'sweep sends due embargo once');
assert.equal(calls.length, 4);
assert.equal(calls[3].body.get('org_id'), String(a6Id));
assert.equal(calls[3].body.get('channel'), 'chungcheong', 'chungnam → chungcheong like old mapping');
n = await syn.rankeySweepDue({ db }, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.equal(n, 0, 'sweep idempotent');

// 실패 기록은 성공으로 치지 않는다(다음에 다시 시도)
db.prepare('DELETE FROM rankey_log WHERE article_id=?').run(a3Id);
const failFetch = async () => ({ ok: false, status: 500, text: async () => 'err' });
r = await syn.rankeySyncArticle(ctx, a3Id, { env: envOK, fetchImpl: failFetch, nowMs });
assert.ok(r.sent && !r.ok, 'failure recorded as not ok');
const fails = db.prepare('SELECT COUNT(*) n FROM rankey_log WHERE article_id=? AND ok=0').get(a3Id).n;
assert.equal(Number(fails), 1, 'failed attempt logged');
r = await syn.rankeySyncArticle(ctx, a3Id, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.ok(r.sent && r.act === 'new' && r.ok, 'retry after failure sends new again');
const okLogs = db.prepare('SELECT COUNT(*) n FROM rankey_log WHERE article_id=? AND ok=1').get(a3Id).n;
assert.equal(Number(okLogs), 1, 'ok log stored once');
// rankey_log 에는 인증키가 남지 않는다
const logDump = JSON.stringify(db.prepare('SELECT * FROM rankey_log').all());
assert.ok(!logDump.includes('TEST_KEY'), 'auth key never stored in rankey_log');

// settings.rankey_enabled=0 이면 보내지 않는다
db.prepare('DELETE FROM rankey_log WHERE article_id=?').run(a2Id);
r = await syn.rankeySyncArticle({ db, settings: { ...settings, rankey_enabled: '0' } }, a2Id, { env: envOK, fetchImpl: fakeFetch, nowMs });
assert.equal(r.skipped, 'disabled');

console.log('PASS v1485-zum-rankey');
